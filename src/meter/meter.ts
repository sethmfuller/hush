import type { CaptureInfo, Message, MutedWord } from '../shared/messages';
import { DEFAULT_WORDS } from '../shared/blocked-words';
import { FLOOR_DB, pct, toDb } from '../shared/level';
import { showMode } from '../shared/mode';
import { watchSession } from '../shared/session';
import { loadSettings, saveSettings } from '../shared/settings';
import { bindSettingsControls } from '../shared/settings-controls';
import { parseWordList } from '../muter/match';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const fmtDb = (db: number): string => (db === -Infinity ? '-∞ dB' : `${db.toFixed(1)} dB`);

let holdDb = FLOOR_DB;
let holdUntil = 0;
let everNonZero = false;
let running = false;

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

function showInfo(i: CaptureInfo): void {
  $('tab').textContent = i.tabTitle;
  $('sr').textContent = `${i.sampleRate} Hz`;
  $('bl').textContent = `${(i.baseLatency * 1000).toFixed(1)} ms`;
  $('ol').textContent = `${(i.outputLatency * 1000).toFixed(1)} ms`;
  $('ch').textContent = String(i.channelCount ?? '?');
  $('track').textContent = i.trackLabel || '(no label)';
}

function logItem(m: MutedWord): HTMLLIElement {
  const li = document.createElement('li');
  li.textContent = `${new Date(m.at).toLocaleTimeString()}  muted "${m.word}" ${m.windowMs} ms${m.source === 'subtitles' ? ' (subtitles)' : m.timed ? '' : ' (estimated)'}${m.late ? '  LATE: delay too small' : ''}`;
  return li;
}

chrome.runtime.onMessage.addListener((msg: Message) => {
  if (msg.target !== 'meter' || !running) return;
  switch (msg.type) {
    case 'snapshot': {
      const { info, status, subs, problem, heard, mutes } = msg.snapshot;
      everNonZero ||= heard;
      if (info) showInfo(info);
      $('status').textContent = status;
      showMode(subs);
      $('log').replaceChildren(...mutes.map(logItem));
      if (problem) setVerdict('bad', problem);
      break;
    }
    case 'info':
      showInfo(msg.info);
      break;
    case 'level':
      onLevel(msg.rms, msg.peak, msg.outPeak, msg.zeroRunMs, msg.ctxState, msg.muting);
      break;
    case 'status':
      $('status').textContent = msg.text;
      break;
    case 'subs-status':
      showMode(msg);
      break;
    case 'muted':
      $('log').prepend(logItem(msg));
      while ($('log').children.length > 30) $('log').lastChild!.remove();
      break;
    case 'error':
      setVerdict('bad', msg.message);
      break;
  }
});

$('stop').addEventListener('click', () => {
  void chrome.runtime.sendMessage({ target: 'background', type: 'stop' } satisfies Message);
});

// Capture can start and stop while this window stays open.
void watchSession((s) => {
  running = s !== null;
  $('stop').hidden = !running;
  $('log').replaceChildren();
  showMode(null);
  holdDb = FLOOR_DB;
  everNonZero = false;
  if (s) {
    $('tab').textContent = s.tabTitle;
    $('status').textContent = 'Starting…';
    setVerdict('', 'no data yet');
    void chrome.runtime.sendMessage({ target: 'offscreen', type: 'hello' } satisfies Message).catch(() => {});
    return;
  }
  $('tab').textContent = 'No tab is being captured';
  $('status').textContent = 'Stopped';
  $('muteLamp').classList.remove('on');
  for (const id of ['rms', 'peak', 'out']) $(id).style.width = '0';
  for (const id of ['rmsDb', 'peakDb', 'outDb', 'state', 'sr', 'bl', 'ol', 'ch', 'track']) $(id).textContent = '–';
  $('hold').style.left = '0';
  setVerdict('', 'Not running. Open Hush from the toolbar on the tab you want to mute.');
});

// ---- settings controls ----
const words = $<HTMLTextAreaElement>('words');
void bindSettingsControls();
void loadSettings().then((s) => (words.value = s.words.join('\n')));
$('saveWords').addEventListener('click', () => void saveSettings({ words: parseWordList(words.value) }));
$('resetWords').addEventListener('click', () => {
  words.value = DEFAULT_WORDS.join('\n');
  void saveSettings({ words: DEFAULT_WORDS });
});
