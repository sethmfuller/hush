import type { Message, MutedWord, Snapshot, ToMeter } from '../shared/messages';
import { DEFAULTS, type Settings } from '../shared/settings';
import { compileBlocklist, WordMatcher } from '../muter/match';
import { DEFAULT_PLAN, planMuteWindow, type MuteWindow } from '../muter/plan';
import { buildGainAutomation } from '../muter/automation';
import { SubtitleSync } from '../muter/calibrate';
import { planFromMedia, toCtxSample, type ClockSample } from '../muter/mediaclock';
import { StartedMutes } from '../muter/started';
import { buildMediaWindows, type MediaWindow } from '../muter/subtitles';
import { cueFromCaption } from '../prime/captions';
import { LinearResampler } from '../recognizer/resample';
import { VoskRecognizer, VOSK_RATE } from '../recognizer/vosk';
import type { Recognizer } from '../recognizer/types';

// Graph:
//   tab stream -> source -> DelayNode -> GainNode -> destination   (what you hear)
//                      \-> AnalyserNode                            (health meter)
//                      \-> tap worklet -> resample 16 kHz -> Recognizer -> matcher -> mute windows -> GainNode automation

declare const __TEST__: boolean;
const dbg = { blocks: 0, fed: 0, events: 0, last: '' };
if (__TEST__) setInterval(() => console.log('[dbg]', JSON.stringify(dbg)), 2000);

const METER_INTERVAL_MS = 50;
const MODEL_FILE = 'vosk-model-small-en-us-0.15.tar.gz';

let ctx: AudioContext | null = null;
let stream: MediaStream | null = null;
let delay: DelayNode | null = null;
let gain: GainNode | null = null;
let tap: AudioWorkletNode | null = null;
let timer: number | undefined;
let zeroRunMs = 0;

// Kept here because the popup and the full window come and go during a session.
const MAX_MUTES = 30;
const emptySnapshot = (): Snapshot => ({ info: null, status: 'Starting…', subs: null, problem: null, heard: false, mutes: [], muteCount: 0 });
let snapshot = emptySnapshot();

let settings: Settings = DEFAULTS;
let matcher = new WordMatcher(compileBlocklist(DEFAULTS.words));
/** `mute` is what to report when the window starts to play; cleared once reported. */
let windows: (MuteWindow & { mute?: Omit<MutedWord, 'at'> })[] = [];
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

const subtitlesActive = (): boolean => settings.enabled && clock !== null && (sync.state === 'assumed' || sync.state === 'locked');
const mediaNow = (): number | null => (ctx && clock && !clock.paused ? clock.mediaTime + (ctx.currentTime - clock.ctxTime) * clock.rate : null);

function refreshDelay(): void {
  if (!ctx || !delay) return;
  const want = !settings.enabled || subtitlesActive() ? 0 : settings.delaySec;
  if (want === currentDelay) return;
  currentDelay = want;
  windows = []; // planned for the old delay
  delay.delayTime.setValueAtTime(want, ctx.currentTime);
}

function reportSubs(): void {
  const e = sync.estimate;
  const off = `${e.offset >= 0 ? '+' : ''}${e.offset.toFixed(2)} s`;
  const n = `${sync.cues.length} lines, ${mediaWindows.length} blocked words`;
  const name = sync.fromScreen ? 'On-screen caption text' : 'Subtitle file';
  const text =
    sync.state === 'none'
      ? subsNote || 'No subtitles found on this page.'
      : sync.state === 'failed'
        ? `${name} does not match the audio.`
        : !clock
          ? `${name}: ${n}. Waiting for the video to play.`
          : sync.state === 'locked'
            ? `${name}: ${n}. Sync confirmed, offset ${off} (${e.matches} matches).`
            : `${name}: ${n}. Checking sync (${e.matches} of 3 lines matched).`;
  const mode = !settings.enabled ? 'off' : subtitlesActive() ? 'subtitles' : 'delay';
  const key = `${mode} ${currentDelay} ${text}`;
  if (key === lastSubsStatus) return;
  lastSubsStatus = key;
  emit({ target: 'meter', type: 'subs-status', mode, delaySec: currentDelay, text });
}

/** Re-plan from the current cues, word list, clock and offset. Cheap enough to run on every clock sample. */
function planSubtitles(rebuild: boolean): void {
  if (rebuild) mediaWindows = buildMediaWindows(sync.cues, compileBlocklist(settings.words), settings.subMarginSec);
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

/** Tell the UI about each muted word when its mute starts to play, not when it is planned. */
function reportStartedMutes(now: number): void {
  for (const w of windows) {
    if (!w.mute || w.from > now) continue;
    emit({ target: 'meter', type: 'muted', ...w.mute, at: Date.now() });
    w.mute = undefined;
  }
  const pos = subtitlesActive() ? mediaNow() : null;
  if (pos === null) return;
  for (const w of startedMutes.update(mediaWindows, pos - sync.estimate.offset)) {
    emit({ target: 'meter', type: 'muted', word: w.word, late: false, timed: false, source: 'subtitles', windowMs: Math.round((w.to - w.from) * 1000), at: Date.now() });
  }
}

/** Compare recognized speech with the subtitle text to confirm or correct their timing. */
function checkSync(words: { text: string; start?: number }[]): void {
  const c = clock;
  if (!c || c.paused || sync.state === 'none') return;
  const cuesBefore = sync.cues;
  sync.hear(words.filter((w) => w.start !== undefined).map((w) => ({ text: w.text, start: c.mediaTime + (w.start! - c.ctxTime) * c.rate })));
  planSubtitles(sync.cues !== cuesBefore);
}

function remember(msg: ToMeter): void {
  switch (msg.type) {
    case 'info':
      snapshot.info = msg.info;
      break;
    case 'status':
      snapshot.status = msg.text;
      break;
    case 'subs-status':
      snapshot.subs = { mode: msg.mode, delaySec: msg.delaySec, text: msg.text };
      break;
    case 'level':
      if (msg.peak > 0) snapshot.heard = true;
      break;
    case 'error':
      snapshot.problem = msg.message;
      break;
    case 'muted': {
      const { target: _target, type: _type, ...mute } = msg;
      snapshot.mutes = [mute, ...snapshot.mutes].slice(0, MAX_MUTES);
      snapshot.muteCount++;
      break;
    }
  }
}

function emit(msg: ToMeter): void {
  remember(msg);
  chrome.runtime.sendMessage(msg).catch(() => {});
}
const status = (text: string): void => emit({ target: 'meter', type: 'status', text });

function applyAutomation(): void {
  if (!ctx || !gain) return;
  const now = ctx.currentTime;
  const p = gain.gain;
  if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(now);
  else {
    p.cancelScheduledValues(now);
    p.setValueAtTime(p.value, now);
  }
  for (const e of buildGainAutomation([...windows, ...subWindows], now)) {
    if (e.op === 'set') p.setValueAtTime(e.value, e.time);
    else p.linearRampToValueAtTime(e.value, e.time);
  }
}

function onRecognizerEvent(kind: 'partial' | 'final', words: { text: string; start?: number; end?: number }[]): void {
  dbg.events++;
  dbg.last = kind + ':' + words.map((w) => w.text).join(' ');
  if (!ctx || !settings.enabled) return;
  if (kind === 'final') checkSync(words);
  if (subtitlesActive()) {
    matcher.reset();
    return; // without a delay, live results come too late to mute
  }
  const now = ctx.currentTime;
  let changed = false;
  for (const w of matcher.process(words)) {
    const win = planMuteWindow(w, now, { ...DEFAULT_PLAN, delaySec: settings.delaySec, padSec: settings.padSec });
    if (!win) continue;
    windows.push({
      from: win.from, to: win.to,
      mute: { word: w.text, late: win.late, timed: w.start !== undefined, source: 'live', windowMs: Math.round((win.to - win.from) * 1000) },
    });
    changed = true;
  }
  if (changed) applyAutomation();
  if (kind === 'final') matcher.reset();
}

async function startRecognizer(): Promise<void> {
  if (recognizer || !ctx) return;
  const gen = ++recognizerGen;
  status('Loading speech model…');
  const r = new VoskRecognizer(chrome.runtime.getURL(MODEL_FILE));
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
  const prev = settings;
  settings = next;
  matcher.setPredicate(compileBlocklist(next.words));
  if (!ctx || !delay) return;
  planSubtitles(true);
  if (!next.enabled) {
    windows = [];
    applyAutomation();
    stopRecognizer();
    status('Muting is off (no delay, no recognition)');
  } else if (!prev.enabled) {
    void startRecognizer();
  }
}

async function startCapture(streamId: string, tabTitle: string, initial: Settings): Promise<void> {
  await stopCapture();
  snapshot = emptySnapshot();
  settings = { ...DEFAULTS, ...initial };
  sync.clear();
  clock = null;
  mediaWindows = [];
  subWindows = [];
  startedMutes.clear();
  subsNote = '';
  lastSubsStatus = '';
  matcher = new WordMatcher(compileBlocklist(settings.words));
  windows = [];
  try {
    const constraints = {
      audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } },
      video: false,
    } as unknown as MediaStreamConstraints;
    stream = await navigator.mediaDevices.getUserMedia(constraints);
  } catch (err) {
    emit({ target: 'meter', type: 'error', message: `getUserMedia failed: ${String(err)}` });
    return;
  }
  const track = stream.getAudioTracks()[0];
  if (!track) {
    emit({ target: 'meter', type: 'error', message: 'Stream has no audio track.' });
    return;
  }
  track.addEventListener('ended', () => emit({ target: 'meter', type: 'error', message: 'The captured audio ended. Stop and start again.' }));

  ctx = new AudioContext();
  const source = ctx.createMediaStreamSource(stream);
  delay = ctx.createDelay(5);
  currentDelay = settings.enabled ? settings.delaySec : 0;
  delay.delayTime.value = currentDelay;
  gain = ctx.createGain();
  source.connect(delay).connect(gain).connect(ctx.destination);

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
  resampler = new LinearResampler(ctx.sampleRate, VOSK_RATE);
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
    let sumSq = 0;
    let peak = 0;
    for (const v of buf) {
      sumSq += v * v;
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
    outAnalyser.getFloatTimeDomainData(outBuf);
    let outPeak = 0;
    for (const v of outBuf) outPeak = Math.max(outPeak, Math.abs(v));
    zeroRunMs = peak === 0 ? zeroRunMs + METER_INTERVAL_MS : 0;
    const now = ctx.currentTime;
    reportStartedMutes(now);
    windows = windows.filter((w) => w.to > now - 1);
    emit({
      target: 'meter', type: 'level', rms: Math.sqrt(sumSq / buf.length), peak, outPeak, zeroRunMs, ctxState: ctx.state,
      muting: [...windows, ...subWindows].some((w) => w.from <= now && now <= w.to),
    });
  }, METER_INTERVAL_MS);

  emit({
    target: 'meter', type: 'info', info: {
      sampleRate: ctx.sampleRate, baseLatency: ctx.baseLatency, outputLatency: ctx.outputLatency,
      channelCount: track.getSettings().channelCount, trackLabel: track.label, tabTitle,
    },
  });
  planSubtitles(true);
  if (settings.enabled) void startRecognizer();
  else status('Muting is off (no delay, no recognition)');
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
  resampler = null;
  windows = [];
}

// Offscreen documents only get chrome.runtime: settings arrive from the service worker.

chrome.runtime.onMessage.addListener((msg: Message, _sender, sendResponse) => {
  if (msg.target !== 'offscreen') return;
  sendResponse(true); // the service worker retries until it sees this
  switch (msg.type) {
    case 'start':
      void startCapture(msg.streamId, msg.tabTitle, msg.settings);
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
    case 'hello':
      emit({ target: 'meter', type: 'snapshot', snapshot });
      break;
  }
});
