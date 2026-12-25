import type { Message, RecentMute, ToPopup } from '../shared/messages';
import { DEFAULTS, mutedEntries, type Settings } from '../shared/settings';
import { compileBlocklist, WordMatcher, type RecWord } from '../muter/match';
import { DEFAULT_PLAN, planMuteWindow, unclippedMuteWindow, type MuteWindow } from '../muter/plan';
import { buildBleepAutomation, buildGainAutomation, type AutoEvent } from '../muter/automation';
import { SubtitleSync } from '../muter/calibrate';
import { ctxToMedia, heardMediaTime, mediaPosition, planFromMedia, toCtxSample, type ClockSample } from '../muter/mediaclock';
import { applyToSnapshot, emptySnapshot, isMutingAt, planDelayChange, subsStatus, subtitlesActive as subsActive, wantedDelay } from '../muter/session';
import { findLeaks, formatLeak } from '../muter/leaks';
import { StartedMutes } from '../muter/started';
import { buildMediaWindows, type MediaWindow } from '../muter/subtitles';
import { cueFromCaption } from '../prime/captions';
import { LinearResampler } from '../recognizer/resample';
import { SherpaRecognizer, SPEECH_RATE } from '../recognizer/sherpa';
import type { Recognizer } from '../recognizer/types';

// Graph:
//   tab stream -> source -> DelayNode -> GainNode -> destination   (what you hear)
//                      \-> AnalyserNode                            (silence check)
//                      \-> tap worklet -> resample 16 kHz -> Recognizer -> matcher -> mute windows -> GainNode automation
//   oscillator -> GainNode -> destination                          (the bleep, if switched on: opposite automation)

declare const __TEST__: boolean;
const dbg = { blocks: 0, fed: 0, events: 0, last: '' };
if (__TEST__) setInterval(() => console.log('[dbg]', JSON.stringify(dbg)), 2000);

const LEVEL_INTERVAL_MS = 50;
const BLEEP_HZ = 1000;

let ctx: AudioContext | null = null;
let stream: MediaStream | null = null;
let delay: DelayNode | null = null;
let gain: GainNode | null = null;
let bleepGain: GainNode | null = null;
let tap: AudioWorkletNode | null = null;
let timer: number | undefined;
let zeroRunMs = 0;

// Kept here because the popup comes and goes during a session.
let snapshot = emptySnapshot(Date.now());

let settings: Settings = DEFAULTS;
let matcher = new WordMatcher(compileBlocklist(mutedEntries(DEFAULTS)));
/**
 * `reported` is set once the popup has been told that the window started to play.
 * `word` is what the popup lists as muted.
 * `replay` marks audio muted because it plays a second time, not because of a blocked word.
 */
let windows: (MuteWindow & { word?: string; reported?: boolean; replay?: boolean })[] = [];
let recognizer: Recognizer | null = null;
let recognizerReady = false;
let recognizerGen = 0;
let resampler: LinearResampler | null = null;

// Subtitle mode: windows known ahead of time, so no audio delay is needed.
const HORIZON_SEC = 8;
const sync = new SubtitleSync();
let clock: ClockSample | null = null;
let mediaWindows: MediaWindow[] = [];
let subWindows: MuteWindow[] = [];
const startedMutes = new StartedMutes();
let subsNote = '';
let lastSubsStatus = '';
let currentDelay = 0;

const subtitlesActive = (): boolean => subsActive(clock !== null, sync.state);

function refreshDelay(): void {
  if (!ctx || !delay) return;
  const now = ctx.currentTime;
  const change = planDelayChange(currentDelay, wantedDelay(subtitlesActive(), settings.delaySec), now);
  if (!change) return;
  windows = change.windows.map((w) => ({ ...w, reported: true, replay: true })); // muting a replay is not a muted word
  currentDelay = change.delaySec;
  delay.delayTime.setValueAtTime(currentDelay, now);
}

function reportSubs(): void {
  const st = subsStatus(
    { state: sync.state, fromScreen: sync.fromScreen, note: subsNote, hasClock: clock !== null, cueCount: sync.cues.length, wordCount: mediaWindows.length, estimate: sync.estimate },
    currentDelay,
  );
  const key = `${st.mode} ${st.delaySec} ${st.text}`;
  if (key === lastSubsStatus) return;
  lastSubsStatus = key;
  emit({ target: 'popup', type: 'subs-status', ...st });
}

/** Re-plan from the current cues, word list, clock and offset. Cheap enough to run on every clock sample. */
function planSubtitles(rebuild: boolean): void {
  if (rebuild) mediaWindows = buildMediaWindows(sync.cues, compileBlocklist(mutedEntries(settings)), settings.subMarginSec);
  refreshDelay();
  if (ctx) {
    subWindows = subtitlesActive() && clock ? planFromMedia(mediaWindows, clock, sync.estimate.offset, ctx.currentTime, HORIZON_SEC, currentDelay) : [];
    applyAutomation();
  }
  reportSubs();
}

function onClock(m: { mediaTime: number; epochMs: number; rate: number; paused: boolean }): void {
  if (!ctx) return;
  clock = toCtxSample(m, ctx.currentTime, performance.timeOrigin + performance.now());
  planSubtitles(false);
}

function reportMute(mute: Omit<RecentMute, 'id' | 'at'>): void {
  emit({ target: 'popup', type: 'muted', mute: { ...mute, id: snapshot.muteCount + 1, at: Date.now() } });
}

/** The user says a word got through. Notes where the video is, since they click soon after hearing it. */
function markMissed(): void {
  const mediaTime = ctx ? heardMediaTime(clock, ctx.currentTime, currentDelay) : null;
  emit({ target: 'popup', type: 'missed-marked', at: Date.now(), mediaTime, mode: subtitlesActive() ? 'subtitles' : 'delay' });
}

/** Tell the popup about each muted word when its mute starts to play, not when it is planned. */
function reportStartedMutes(now: number): void {
  for (const w of windows) {
    if (w.reported || w.from > now) continue;
    reportMute({ word: w.word ?? '', mediaTime: heardMediaTime(clock, now, currentDelay), mode: 'delay', lengthSec: w.to - w.from });
    w.reported = true;
  }
  const pos = subtitlesActive() ? mediaPosition(clock, now) : null;
  if (!clock || pos === null) return;
  for (const w of startedMutes.update(mediaWindows, pos - sync.estimate.offset)) {
    reportMute({ word: w.word, mediaTime: pos, mode: 'subtitles', lengthSec: (w.to - w.from) / clock.rate });
  }
}

/** Compare recognized speech with the subtitle text to confirm or correct their timing. */
function checkSync(words: { text: string; start?: number }[]): void {
  const c = clock;
  if (!c || c.paused || sync.state === 'none') return;
  const cuesBefore = sync.cues;
  sync.hear(words.filter((w) => w.start !== undefined).map((w) => ({ text: w.text, start: ctxToMedia(w.start!, c) })));
  planSubtitles(sync.cues !== cuesBefore);
}

/** Log blocked words heard in subtitle mode that no window covered, without the words themselves. */
function logLeaks(heard: RecWord[]): void {
  const c = clock;
  if (!c || c.paused) return;
  const offset = sync.estimate.offset;
  const timed = heard.flatMap((w) =>
    w.start !== undefined && w.end !== undefined ? [{ text: w.text, start: ctxToMedia(w.start, c) - offset, end: ctxToMedia(w.end, c) - offset }] : [],
  );
  if (!timed.length) return;
  for (const leak of findLeaks(timed, mediaWindows, sync.cues, compileBlocklist(mutedEntries(settings)))) log(formatLeak(leak, offset));
}

function emit(msg: ToPopup): void {
  snapshot = applyToSnapshot(snapshot, msg, Date.now());
  chrome.runtime.sendMessage(msg).catch(() => {});
}
const status = (text: string): void => emit({ target: 'popup', type: 'status', text });
const log = (text: string): void => emit({ target: 'popup', type: 'log', text });

// Unexpected errors go into the diagnostics log rather than the popup's status line.
window.addEventListener('error', (e) => log(`uncaught: ${e.message}`));
window.addEventListener('unhandledrejection', (e) => log(`unhandled: ${String(e.reason)}`));

function applyAutomation(): void {
  if (!ctx || !gain || !bleepGain) return;
  const now = ctx.currentTime;
  schedule(gain.gain, buildGainAutomation([...windows, ...subWindows], now), now);
  const bleeped = settings.bleep ? [...windows.filter((w) => !w.replay), ...subWindows] : [];
  schedule(bleepGain.gain, buildBleepAutomation(bleeped, now), now);
}

/** Replace what is scheduled on `p` from `now` on. */
function schedule(p: AudioParam, events: AutoEvent[], now: number): void {
  if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(now);
  else {
    p.cancelScheduledValues(now);
    p.setValueAtTime(p.value, now);
  }
  for (const e of events) {
    if (e.op === 'set') p.setValueAtTime(e.value, e.time);
    else p.linearRampToValueAtTime(e.value, e.time);
  }
}

function onRecognizerEvent(kind: 'partial' | 'final', words: { text: string; start?: number; end?: number }[]): void {
  dbg.events++;
  dbg.last = kind + ':' + words.map((w) => w.text).join(' ');
  if (!ctx) return;
  if (kind === 'final') checkSync(words);
  if (subtitlesActive()) {
    // Without a delay, live results come too late to mute, but they show what the subtitles missed.
    matcher.reset();
    if (kind === 'final') logLeaks(matcher.process(words));
    matcher.reset();
    return;
  }
  const now = ctx.currentTime;
  let changed = false;
  const cfg = { ...DEFAULT_PLAN, delaySec: settings.delaySec, padSec: settings.padSec };
  for (const w of matcher.process(words)) {
    const win = planMuteWindow(w, now, cfg);
    // Tells the diagnostics whether the delay was long enough for this word, never which word it was.
    if (!win) {
      emit({ target: 'popup', type: 'live-mute', lateSec: now - unclippedMuteWindow(w, now, cfg).from, missed: true });
      continue;
    }
    emit({ target: 'popup', type: 'live-mute', lateSec: win.lateSec, missed: false });
    windows.push({ from: win.from, to: win.to, word: w.text });
    changed = true;
  }
  if (changed) applyAutomation();
  if (kind === 'final') matcher.endUtterance(words);
}

async function startRecognizer(): Promise<void> {
  if (recognizer || !ctx) return;
  const gen = ++recognizerGen;
  status('Loading speech model…');
  const loadStart = performance.now();
  const r = new SherpaRecognizer(mutedEntries(settings));
  recognizer = r;
  recognizerReady = false;
  r.onEvent((e) => onRecognizerEvent(e.kind, e.words));
  try {
    await r.init();
  } catch (err) {
    if (gen === recognizerGen) status(`Speech model failed: ${String(err)}`);
    return;
  }
  if (gen !== recognizerGen) return r.dispose();
  recognizerReady = true;
  log(`speech model loaded in ${((performance.now() - loadStart) / 1000).toFixed(1)} s`);
  matcher.reset();
  status('Listening for blocked words');
}

function stopRecognizer(): void {
  recognizerGen++;
  recognizer?.dispose();
  recognizer = null;
  recognizerReady = false;
}

function applySettings(next: Settings): void {
  settings = next;
  matcher.setList(compileBlocklist(mutedEntries(next)));
  recognizer?.setWords(mutedEntries(next));
  if (!ctx || !delay) return;
  planSubtitles(true);
}

async function startCapture(streamId: string, initial: Settings): Promise<void> {
  await stopCapture();
  snapshot = emptySnapshot(Date.now());
  // A popup that asked for the snapshot before this start is holding the old one.
  emit({ target: 'popup', type: 'snapshot', snapshot });
  settings = { ...DEFAULTS, ...initial };
  sync.clear();
  clock = null;
  mediaWindows = [];
  subWindows = [];
  startedMutes.clear();
  subsNote = '';
  lastSubsStatus = '';
  matcher = new WordMatcher(compileBlocklist(mutedEntries(settings)));
  windows = [];
  try {
    const constraints = {
      audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } },
      video: false,
    } as unknown as MediaStreamConstraints;
    stream = await navigator.mediaDevices.getUserMedia(constraints);
  } catch (err) {
    emit({ target: 'popup', type: 'error', message: `getUserMedia failed: ${String(err)}` });
    return;
  }
  const track = stream.getAudioTracks()[0];
  if (!track) {
    emit({ target: 'popup', type: 'error', message: 'Stream has no audio track.' });
    return;
  }
  track.addEventListener('ended', () => emit({ target: 'popup', type: 'error', message: 'The captured audio ended. Stop and start again.' }));

  ctx = new AudioContext();
  const source = ctx.createMediaStreamSource(stream);
  delay = ctx.createDelay(5);
  currentDelay = settings.delaySec;
  delay.delayTime.value = currentDelay;
  gain = ctx.createGain();
  source.connect(delay).connect(gain).connect(ctx.destination);
  // Runs all the time, silent between words, so a bleep starts exactly on time.
  const oscillator = ctx.createOscillator();
  oscillator.frequency.value = BLEEP_HZ;
  bleepGain = ctx.createGain();
  bleepGain.gain.value = 0;
  oscillator.connect(bleepGain).connect(ctx.destination);
  oscillator.start();

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  source.connect(analyser);
  const outAnalyser = ctx.createAnalyser();
  outAnalyser.fftSize = 2048;
  gain.connect(outAnalyser);
  const outBuf = new Float32Array(outAnalyser.fftSize);

  await ctx.audioWorklet.addModule('tap-worklet.js');
  // A worklet with no outputs is not pulled by the graph, so give it one and mute it.
  tap = new AudioWorkletNode(ctx, 'tap', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
  const tapSink = ctx.createGain();
  tapSink.gain.value = 0;
  tap.connect(tapSink).connect(ctx.destination);
  resampler = new LinearResampler(ctx.sampleRate, SPEECH_RATE);
  log(`capture started at ${ctx.sampleRate} Hz`);
  tap.port.onmessage = (ev: MessageEvent<{ samples: Float32Array; endTime: number }>) => {
    dbg.blocks++;
    if (!recognizer || !recognizerReady || !resampler) return;
    const s16 = resampler.process(ev.data.samples);
    dbg.fed += s16.length;
    recognizer.feed(s16, ev.data.endTime);
  };
  source.connect(tap);

  const buf = new Float32Array(analyser.fftSize);
  zeroRunMs = 0;
  timer = window.setInterval(() => {
    if (!ctx) return;
    analyser.getFloatTimeDomainData(buf);
    const isSilent = buf.every((v) => v === 0);
    outAnalyser.getFloatTimeDomainData(outBuf);
    let outPeak = 0;
    for (const v of outBuf) outPeak = Math.max(outPeak, Math.abs(v));
    zeroRunMs = isSilent ? zeroRunMs + LEVEL_INTERVAL_MS : 0;
    const now = ctx.currentTime;
    reportStartedMutes(now);
    windows = windows.filter((w) => w.to > now - 1);
    emit({
      target: 'popup', type: 'level', outPeak, zeroRunMs, ctxState: ctx.state,
      muting: isMutingAt([...windows, ...subWindows], now),
    });
  }, LEVEL_INTERVAL_MS);

  planSubtitles(true);
  void startRecognizer();
}

async function stopCapture(): Promise<void> {
  if (timer !== undefined) clearInterval(timer);
  timer = undefined;
  stopRecognizer();
  tap?.port.close();
  tap = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  if (ctx) await ctx.close();
  ctx = null;
  delay = null;
  gain = null;
  bleepGain = null;
  resampler = null;
  windows = [];
}

// Offscreen documents only get chrome.runtime: settings arrive from the service worker.

chrome.runtime.onMessage.addListener((msg: Message, _sender, sendResponse) => {
  if (msg.target !== 'offscreen') return;
  sendResponse(true); // the service worker retries until it sees this
  switch (msg.type) {
    case 'start':
      void startCapture(msg.streamId, msg.settings);
      break;
    case 'settings':
      applySettings({ ...DEFAULTS, ...msg.settings });
      break;
    case 'stop':
      void stopCapture();
      break;
    case 'subs':
      sync.add(msg.id, msg.cues);
      planSubtitles(true);
      break;
    case 'caption':
      sync.addCaption(cueFromCaption(msg.text, msg.mediaTime));
      planSubtitles(true);
      break;
    case 'subs-note':
      subsNote = msg.text;
      reportSubs();
      break;
    case 'clock':
      onClock(msg);
      break;
    case 'clock-lost':
      clock = null;
      planSubtitles(false);
      break;
    case 'new-title':
      sync.newTitle();
      startedMutes.clear();
      planSubtitles(true);
      break;
    case 'subs-reset':
      sync.clear();
      clock = null;
      startedMutes.clear();
      planSubtitles(true);
      break;
    case 'hello':
      emit({ target: 'popup', type: 'snapshot', snapshot });
      break;
    case 'mark-mute':
      emit({ target: 'popup', type: 'mute-marked', id: msg.id, wrong: msg.wrong });
      break;
    case 'mark-missed':
      markMissed();
      break;
    case 'log':
      log(msg.text);
      break;
  }
});
