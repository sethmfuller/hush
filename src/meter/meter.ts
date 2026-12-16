import type { Message } from '../shared/messages';
import { DEFAULT_WORDS } from '../shared/blocked-words';
import { loadSettings, saveSettings } from '../shared/settings';
import { parseWordList } from '../muter/match';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const FLOOR_DB = -60;
const toDb = (v: number): number => (v <= 0 ? -Infinity : 20 * Math.log10(v));
const pct = (db: number): number =>
  Math.max(0, Math.min(100, ((db - FLOOR_DB) / -FLOOR_DB) * 100));
const fmtDb = (db: number): string => (db === -Infinity ? '-∞ dB' : `${db.toFixed(1)} dB`);

let holdDb = FLOOR_DB;
let holdUntil = 0;
let everNonZero = false;
let sinceStartMs = 0;
let lastLevelAt = 0;

function setVerdict(cls: string, text: string): void {
  const el = $('verdict');
  el.className = cls;
  el.textContent = text;
}

function onLevel(rms: number, peak: number, outPeak: number, zeroRunMs: number, state: AudioContextState, muting: boolean): void {
  $('out').style.width = `${pct(toDb(outPeak))}%`;
  $('outDb').textContent = fmtDb(toDb(outPeak));
  $('muteLamp').classList.toggle('on', muting);
  const now = performance.now();
  sinceStartMs += lastLevelAt ? now - lastLevelAt : 0;
  lastLevelAt = now;

  const rmsDb = toDb(rms);
  const peakDb = toDb(peak);
  $('rms').style.width = `${pct(rmsDb)}%`;
  $('peak').style.width = `${pct(peakDb)}%`;
  $('rmsDb').textContent = fmtDb(rmsDb);
  $('peakDb').textContent = fmtDb(peakDb);

  if (peakDb >= holdDb || now > holdUntil) {
    holdDb = Math.max(peakDb, FLOOR_DB);
    holdUntil = now + 1500;
  }
  $('hold').style.left = `${pct(holdDb)}%`;
  $('state').textContent = state;

  if (peak > 0) everNonZero = true;

  if (state !== 'running') {
    setVerdict('warn', `AudioContext is "${state}". Playback may be blocked.`);
  } else if (zeroRunMs >= 3000 && !everNonZero) {
    setVerdict(
      'bad',
      'Digital silence (exact zeros) since capture started. Either nothing is playing, or the audio is being blanked (e.g. DRM).',
    );
  } else if (zeroRunMs >= 3000) {
    setVerdict('warn', `Exact zeros for ${(zeroRunMs / 1000).toFixed(0)} s. Paused, or the source went silent.`);
  } else if (peak > 0) {
    setVerdict('ok', 'Receiving non-zero audio samples. Capture works for this tab.');
  }
}

chrome.runtime.onMessage.addListener((msg: Message) => {
  if (msg.target !== 'meter') return;
  switch (msg.type) {
    case 'info': {
      const i = msg.info;
      $('tab').textContent = i.tabTitle;
      $('sr').textContent = `${i.sampleRate} Hz`;
      $('bl').textContent = `${(i.baseLatency * 1000).toFixed(1)} ms`;
      $('ol').textContent = `${(i.outputLatency * 1000).toFixed(1)} ms`;
      $('ch').textContent = String(i.channelCount ?? '?');
      $('track').textContent = i.trackLabel || '(no label)';
      break;
    }
    case 'level':
      onLevel(msg.rms, msg.peak, msg.outPeak, msg.zeroRunMs, msg.ctxState, msg.muting);
      break;
    case 'status':
      $('status').textContent = msg.text;
      break;
    case 'subs-status':
      $('subs').textContent = msg.text;
      break;
    case 'muted': {
      const li = document.createElement('li');
      li.textContent = `${new Date().toLocaleTimeString()}  muted "${msg.word}" ${msg.windowMs} ms${msg.source === 'subtitles' ? ' (subtitles)' : msg.timed ? '' : ' (estimated)'}${msg.late ? '  LATE: delay too small' : ''}`;
      $('log').prepend(li);
      while ($('log').children.length > 30) $('log').lastChild!.remove();
      break;
    }
    case 'error':
      setVerdict('bad', msg.message);
      break;
    case 'ended':
      setVerdict('bad', 'The captured track ended (tab navigated away from audio, or capture was revoked).');
      break;
  }
});

$('stop').addEventListener('click', () => {
  void chrome.runtime.sendMessage({ target: 'background', type: 'stop' } satisfies Message);
});

// Ask the offscreen document to replay its info in case we opened after it sent.
void chrome.runtime
  .sendMessage({ target: 'offscreen', type: 'hello' } satisfies Message)
  .catch(() => {});

// ---- settings controls ----
const enabled = $<HTMLInputElement>('enabled');
const delay = $<HTMLInputElement>('delay');
const pad = $<HTMLInputElement>('pad');
const words = $<HTMLTextAreaElement>('words');
const useSubs = $<HTMLInputElement>('useSubs');
const cleanCaps = $<HTMLInputElement>('cleanCaps');
const margin = $<HTMLInputElement>('margin');
const showVals = (): void => {
  $('delayVal').textContent = `${Number(delay.value).toFixed(1)} s`;
  $('marginVal').textContent = `${Math.round(Number(margin.value) * 1000)} ms`;
  $('padVal').textContent = `${Math.round(Number(pad.value) * 1000)} ms`;
};
void loadSettings().then((s) => {
  enabled.checked = s.enabled;
  useSubs.checked = s.useSubtitles;
  cleanCaps.checked = s.cleanCaptions;
  margin.value = String(s.subMarginSec);
  delay.value = String(s.delaySec);
  pad.value = String(s.padSec);
  words.value = s.words.join('\n');
  showVals();
});
enabled.addEventListener('change', () => void saveSettings({ enabled: enabled.checked }));
useSubs.addEventListener('change', () => void saveSettings({ useSubtitles: useSubs.checked }));
cleanCaps.addEventListener('change', () => void saveSettings({ cleanCaptions: cleanCaps.checked }));
margin.addEventListener('input', showVals);
margin.addEventListener('change', () => void saveSettings({ subMarginSec: Number(margin.value) }));
delay.addEventListener('input', showVals);
delay.addEventListener('change', () => void saveSettings({ delaySec: Number(delay.value) }));
pad.addEventListener('input', showVals);
pad.addEventListener('change', () => void saveSettings({ padSec: Number(pad.value) }));
$('saveWords').addEventListener('click', () => void saveSettings({ words: parseWordList(words.value) }));
$('resetWords').addEventListener('click', () => {
  words.value = DEFAULT_WORDS.join('\n');
  void saveSettings({ words: DEFAULT_WORDS });
});
