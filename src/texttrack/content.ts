// Injected by the service worker when Hush starts on a site that has no script of its own. Reads
// the main video's HTML5 text track (a WebVTT <track>, or cues a player adds from script) and
// reports its cues and the video's clock, so the audio engine can schedule mutes ahead of time.
// If the cues do not fit the speech, the offscreen document falls back to live mode as usual.
import type { Message } from '../shared/messages';
import { mainVideo } from '../shared/main-video';
import { chooseTrack, cuesFromTrack, trackId, type TrackInfo } from './tracks';

/** A copy injected earlier into this page (Hush stopped, then started again) is restarted instead of loaded twice. */
interface Injected {
  start(): void;
}
const page = globalThis as { __hushTextTracks?: Injected };

const NOTE_NONE = "This page's video has no English subtitle track.";
const NOTE_EMPTY = 'Subtitle track found, waiting for its lines to load.';
/** A track still loading grows often; sending it whole each time would be wasteful. */
const RESEND_MS = 2000;

if (page.__hushTextTracks) page.__hushTextTracks.start();
else page.__hushTextTracks = setUp();

function setUp(): Injected {
  let timer: ReturnType<typeof setInterval> | undefined;
  let active = false;
  let video: HTMLVideoElement | null = null;
  let src = '';
  let sentId = '';
  let sentCount = -1;
  let sentAt = 0;
  let note = '';
  let wasIdle = false;
  /** Tracks this script switched from disabled to hidden, to switch back when Hush stops. */
  const changed = new Set<TextTrack>();

  function send(msg: Message): void {
    // Throws once the extension has been reloaded and this copy is orphaned.
    try {
      void chrome.runtime.sendMessage(msg).catch(() => {});
    } catch {
      stop();
    }
  }

  function setNote(text: string): void {
    if (text === note) return;
    note = text;
    send({ target: 'background', type: 'subs-note', text });
  }

  function readTrack(v: HTMLVideoElement): void {
    const tracks = [...v.textTracks];
    const infos: TrackInfo[] = tracks.map((t) => ({ kind: t.kind, language: t.language, label: t.label, mode: t.mode }));
    const i = chooseTrack(infos);
    if (i < 0) return setNote(NOTE_NONE);
    const track = tracks[i]!;
    // A disabled track loads no cues. Hidden loads them without drawing them.
    if (track.mode === 'disabled') {
      track.mode = 'hidden';
      changed.add(track);
    }
    const id = trackId(i, infos[i]!);
    const count = track.cues?.length ?? 0;
    if (!count) return setNote(NOTE_EMPTY);
    if (id === sentId && count === sentCount) return;
    if (id === sentId && Date.now() - sentAt < RESEND_MS) return;
    const cues = cuesFromTrack([...track.cues!].map((c) => ({ startTime: c.startTime, endTime: c.endTime, text: 'text' in c ? String(c.text) : '' })));
    if (!cues.length) return;
    sentId = id;
    sentCount = count;
    sentAt = Date.now();
    setNote(`Reading the page's subtitle track${infos[i]!.label ? ` "${infos[i]!.label.slice(0, 40)}"` : ''}.`);
    send({ target: 'background', type: 'subs', id, cues });
  }

  function tick(): void {
    if (!active) return;
    const v = mainVideo();
    // Another video, or the same player moving on to another one: its cues are not this one's.
    const nowSrc = v?.currentSrc ?? '';
    if (v && video && (v !== video || nowSrc !== src)) {
      send({ target: 'background', type: 'subs-reset' });
      sentId = '';
      sentCount = -1;
      note = '';
    }
    if (v) [video, src] = [v, nowSrc];
    if (v) readTrack(v);
    else setNote(NOTE_NONE);
    const paused = !v || v.paused || v.seeking || v.readyState < 3;
    if (paused && wasIdle) return; // one message is enough while stopped
    wasIdle = paused;
    send({
      target: 'background',
      type: 'clock',
      mediaTime: v?.currentTime ?? 0,
      epochMs: performance.timeOrigin + performance.now(),
      rate: v?.playbackRate ?? 1,
      paused,
    });
  }

  function onFullscreen(): void {
    const el = document.fullscreenElement;
    send({ target: 'background', type: 'page-fullscreen', on: el !== null, pageHeight: innerHeight, screenHeight: screen.height });
  }

  const EVENTS = ['play', 'playing', 'pause', 'seeking', 'seeked', 'ratechange', 'waiting', 'loadedmetadata'];

  function start(): void {
    if (active) return;
    active = true;
    [video, src, sentId, sentCount, note, wasIdle] = [null, '', '', -1, '', false];
    timer = setInterval(tick, 250);
    for (const ev of EVENTS) document.addEventListener(ev, tick, true);
    document.addEventListener('fullscreenchange', onFullscreen);
    tick();
  }

  function stop(): void {
    active = false;
    clearInterval(timer);
    for (const ev of EVENTS) document.removeEventListener(ev, tick, true);
    document.removeEventListener('fullscreenchange', onFullscreen);
    for (const t of changed) if (t.mode === 'hidden') t.mode = 'disabled';
    changed.clear();
  }

  chrome.runtime.onMessage.addListener((m: Message) => {
    if (m.target !== 'content') return;
    if (m.type === 'stopped') stop();
    else if (m.type === 'resend' && active) {
      // Send everything again: the offscreen document may have started after this script.
      [sentId, sentCount, note, wasIdle] = ['', -1, '', false];
      tick();
    }
  });

  start();
  return { start };
}
