import type { Message, RecentMute, Snapshot, StartResult } from '../shared/messages';
import { formatDiagnostics } from '../shared/diagnostics';
import { applyToSnapshot } from '../muter/session';
import { pct, toDb } from '../shared/level';
import { formatMediaTime } from '../shared/media-time';
import { showMode } from '../shared/mode';
import { watchSession, type Session } from '../shared/session';
import { DEFAULT_WORDS } from '../shared/blocked-words';
import { SETTINGS_KEY, loadSettings, saveSettings, type Settings } from '../shared/settings';
import { MAX_PHRASE_WORDS, parseNewWords } from '../muter/match';
import { MASKED } from '../muter/subtitles';
import { createTerrain } from './terrain';

// Chrome closes the popup whenever it loses focus, so it holds no state of its own:
// each time it opens it reads the session and asks the offscreen document for a snapshot.

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const SILENT_MS = 3000;

const terrain = createTerrain($<HTMLCanvasElement>('terrain'));

let tab: chrome.tabs.Tab | undefined;
let session: Session | null = null;
let busy = false;
let startError: string | null = null;

// Live state of the running session.
let status = '';
let problem: string | null = null;
let silent = false;
let blocked = false;
let muting = false;
let muteCount = 0;
/** The offscreen document's snapshot, kept up to date from later messages, for the diagnostics. */
let snap: Snapshot | null = null;

const send = (msg: Message): Promise<unknown> => chrome.runtime.sendMessage(msg).catch(() => undefined);

function stateText(): [text: string, warn: boolean] {
  if (startError) return [startError, true];
  if (busy) return ['Starting…', false];
  if (!session) return ['Not listening to this tab', false];
  if (problem) return [problem, true];
  if (blocked) return ['Chrome paused audio playback', true];
  if (muting) return ['Muting', false];
  if (silent) return ['No sound from the tab right now', false];
  return [status, false];
}

function render(): void {
  const elsewhere = session !== null && session.tabId !== tab?.id;
  $('title').textContent = (session ? session.tabTitle : tab?.title) || 'This tab';
  const [text, warn] = stateText();
  // Levels arrive 20 times a second; only touch the live region when its text changes.
  if ($('state').textContent !== text) $('state').textContent = text;
  $('state').classList.toggle('warn', warn);
  $('toggle').textContent = session ? 'Stop' : 'Start';
  $('toggle').classList.toggle('stop', session !== null);
  $<HTMLButtonElement>('toggle').disabled = busy || (!session && tab?.id === undefined);
  $('switchTab').hidden = !elsewhere || busy || tab?.id === undefined;
  $('live').hidden = session === null;
  $('card').classList.toggle('muting', session !== null && muting);
  $('recent').hidden = session === null;
}

function renderCount(): void {
  $('count').textContent = muteCount === 0 ? 'Nothing muted yet' : `${muteCount} ${muteCount === 1 ? 'word' : 'words'} muted`;
}

// ---- recent mutes ----

const recentList = $('recent').querySelector<HTMLElement>('.items')!;
const rows = new Map<number, HTMLLIElement>();

/** The video's own time, or the time of day when it is not known. */
const timeLabel = (mediaTime: number | null, at: number): string => (mediaTime === null ? new Date(at).toLocaleTimeString() : formatMediaTime(mediaTime));

function recentRow(m: RecentMute): HTMLLIElement {
  const li = document.createElement('li');
  const about = document.createElement('div');
  const word = document.createElement('div');
  word.className = 'word';
  word.textContent = m.word === MASKED ? 'censored caption' : m.word;
  const when = document.createElement('div');
  when.className = 'when';
  const time = timeLabel(m.mediaTime, m.at);
  when.textContent = `${time} · ${m.mode === 'subtitles' ? 'subtitles' : 'live'} · ${m.lengthSec.toFixed(1)} s`;
  about.append(word, when);
  const wrong = document.createElement('button');
  wrong.type = 'button';
  wrong.className = 'small';
  wrong.setAttribute('aria-label', `The mute at ${time} was wrong`);
  wrong.addEventListener('click', () => {
    void send({ target: 'offscreen', type: 'mark-mute', id: m.id, wrong: wrong.getAttribute('aria-pressed') !== 'true' });
  });
  li.append(about, wrong);
  return li;
}

/** Newest first. New rows wait while the pointer is on the list, so a button never moves from under it. */
function renderRecent(): void {
  const recent = snap?.recent ?? [];
  if (!recentList.matches(':hover') || recent.length === 0) {
    const ids = new Set(recent.map((m) => m.id));
    for (const [id, li] of rows) {
      if (ids.has(id)) continue;
      li.remove();
      rows.delete(id);
    }
    for (const m of recent) {
      if (rows.has(m.id)) continue;
      const li = recentRow(m);
      rows.set(m.id, li);
      recentList.prepend(li);
    }
  }
  const marked = new Set(snap?.marks.map((m) => m.muteId));
  for (const [id, li] of rows) {
    const button = li.querySelector('button')!;
    button.setAttribute('aria-pressed', String(marked.has(id)));
    button.textContent = marked.has(id) ? 'Marked wrong' : 'This was wrong';
  }
  recentList.hidden = rows.size === 0;
  $('recent').querySelector('.count')!.textContent = recent.length ? String(recent.length) : 'None yet';
}
recentList.addEventListener('pointerleave', renderRecent);

$('missed').addEventListener('click', () => void send({ target: 'offscreen', type: 'mark-missed' }));

chrome.runtime.onMessage.addListener((msg: Message) => {
  if (msg.target !== 'popup' || !session) return;
  if (msg.type === 'snapshot') snap = msg.snapshot;
  else if (snap) snap = applyToSnapshot(snap, msg, Date.now());
  switch (msg.type) {
    case 'snapshot':
      ({ status, problem, muteCount } = msg.snapshot);
      showMode(msg.snapshot.subs);
      renderCount();
      rows.clear(); // a new session numbers its mutes from 1 again
      recentList.replaceChildren();
      renderRecent();
      break;
    case 'level':
      $('out').style.width = `${pct(toDb(msg.outPeak))}%`;
      terrain?.setLevel(pct(toDb(msg.outPeak)) / 100);
      muting = msg.muting;
      silent = msg.zeroRunMs >= SILENT_MS;
      blocked = msg.ctxState !== 'running';
      break;
    case 'status':
      status = msg.text;
      break;
    case 'subs-status':
      showMode(msg);
      break;
    case 'muted':
      muteCount++;
      renderCount();
      renderRecent();
      terrain?.pulse();
      break;
    case 'mute-marked':
      renderRecent();
      break;
    case 'missed-marked':
      $('missedNote').textContent = `Marked at ${timeLabel(msg.mediaTime, msg.at)}. To report it, click Copy diagnostics before you stop Hush.`;
      break;
    case 'error':
      problem = msg.message;
      break;
  }
  render();
});

async function start(): Promise<void> {
  if (tab?.id === undefined) return;
  busy = true;
  startError = null;
  render();
  const result = (await send({ target: 'background', type: 'start', tabId: tab.id, tabTitle: tab.title ?? 'This tab' })) as StartResult | undefined;
  busy = false;
  const error = result ? result.error : 'Hush did not respond. Try again.';
  // Chrome's own message for its internal pages and the Web Store talks about activeTab.
  startError = error && /cannot be captured|not been invoked/i.test(error) ? 'Chrome does not allow capturing this page' : error;
  render();
}

$('toggle').addEventListener('click', () => {
  if (session) void send({ target: 'background', type: 'stop' });
  else void start();
});
$('switchTab').addEventListener('click', () => void start());
$('diag').addEventListener('click', () => {
  void (async () => {
    let pageHost: string | null = null;
    try {
      if (tab?.url) pageHost = new URL(tab.url).hostname || null;
    } catch {
      /* not a URL with a host */
    }
    const text = formatDiagnostics({
      version: chrome.runtime.getManifest().version,
      userAgent: navigator.userAgent,
      pageHost,
      running: !session ? 'no' : session.tabId === tab?.id ? 'this tab' : 'another tab',
      startError,
      snapshot: session ? snap : null,
      settings: await loadSettings(),
      defaultWords: DEFAULT_WORDS,
    });
    try {
      await navigator.clipboard.writeText(text);
      $('diag').textContent = 'Copied to clipboard';
    } catch {
      $('diag').textContent = 'Could not copy';
    }
    setTimeout(() => ($('diag').textContent = 'Copy diagnostics'), 3000);
  })();
});
$('guide').addEventListener('click', () => {
  void chrome.tabs.create({ url: chrome.runtime.getURL('guide.html') });
  window.close();
});

// ---- word lists ----
// Every change is saved at once, because the popup can close at any moment.

interface ListOptions {
  key: 'words' | 'spoilerWords';
  /** What "Reset" restores: the built-in words, or nothing for a list that starts empty. */
  defaults: string[];
  resetLabel: string;
  resetConfirm: string;
  hint: string;
  /** More settings to save along with added entries, in the same write, and what to tell the user. */
  onAdd?: (before: Settings) => { patch: Partial<Settings>; note: string } | null;
}

interface ListEditor {
  render: (s: Settings) => void;
  note: (text?: string, warn?: boolean) => void;
}

function listEditor(root: HTMLElement, o: ListOptions): ListEditor {
  const q = <T extends HTMLElement>(sel: string): T => root.querySelector(sel) as T;
  const list = q<HTMLUListElement>('.items');
  const field = q<HTMLInputElement>('.add input');
  const reset = q<HTMLButtonElement>('.reset');
  const noteEl = q('.note');
  const noteId = `${root.id}-note`;
  noteEl.id = noteId;
  field.setAttribute('aria-describedby', noteId);
  let entries: string[] = [];
  let settings: Settings | null = null;

  function note(text = o.hint, warn = false): void {
    noteEl.textContent = text;
    noteEl.classList.toggle('warn', warn);
  }

  function armReset(armed: boolean): void {
    reset.classList.toggle('confirm', armed);
    reset.textContent = armed ? o.resetConfirm : o.resetLabel;
  }

  function show(next: string[]): void {
    if (next.join('\n') !== entries.join('\n')) {
      entries = next;
      list.replaceChildren(
        ...entries.map((entry) => {
          const li = document.createElement('li');
          const text = document.createElement('span');
          text.textContent = entry;
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.textContent = '×';
          remove.title = 'Remove';
          remove.setAttribute('aria-label', `Remove ${entry}`);
          remove.addEventListener('click', () => removeEntry(entry));
          li.append(text, remove);
          return li;
        }),
      );
    }
    list.hidden = entries.length === 0;
    reset.hidden = entries.join('\n') === o.defaults.join('\n');
    armReset(false);
  }

  // One write per change: saveSettings reads before it writes, so two at once could lose one.
  function save(next: string[], extra: Partial<Settings> = {}): void {
    show(next);
    void saveSettings({ ...extra, [o.key]: next }).catch(() => note('Could not save. Try again.', true));
  }

  function removeEntry(entry: string): void {
    const index = entries.indexOf(entry);
    const scroll = list.scrollTop;
    save(entries.filter((e) => e !== entry));
    note(`Removed ${entry}`);
    // The list was rebuilt, so put the scroll position and keyboard focus back.
    list.scrollTop = scroll;
    const buttons = list.querySelectorAll('button');
    (buttons[Math.min(index, buttons.length - 1)] ?? field).focus({ preventScroll: true });
  }

  q('.add').addEventListener('submit', (e) => {
    e.preventDefault();
    const typed = parseNewWords(field.value);
    if (!typed) return note(`Words or phrases of up to ${MAX_PHRASE_WORDS} words, using letters, numbers, ' and *. Separate several with commas.`, true);
    if (typed.length === 0) return;
    const existing = new Set(entries);
    const added = typed.filter((w) => !existing.has(w));
    field.value = '';
    if (added.length === 0) return note('Already on the list');
    const extra = settings && o.onAdd ? o.onAdd(settings) : null;
    save([...added, ...entries], extra?.patch); // newest first, so the new entry is visible
    list.scrollTop = 0;
    note(`Added ${added.join(', ')}${extra ? `. ${extra.note}` : ''}`);
  });

  reset.addEventListener('click', () => {
    if (!reset.classList.contains('confirm')) return armReset(true);
    save(o.defaults);
    note(o.defaults.length ? 'Back to the default words' : 'List cleared');
    field.focus();
  });
  reset.addEventListener('blur', () => armReset(false));

  note();
  return {
    render: (s) => {
      settings = s;
      show(s[o.key]);
    },
    note,
  };
}

const wordsBox = $('words');
const spoilersBox = $('spoilers');
const spoilersOn = $<HTMLInputElement>('spoilersOn');

const wordEditor = listEditor(wordsBox, {
  key: 'words',
  defaults: DEFAULT_WORDS,
  resetLabel: 'Reset to defaults',
  resetConfirm: 'Discard your changes? Click again to reset',
  hint: 'Use * for any letters: word* also matches longer words.',
});

const spoilerEditor = listEditor(spoilersBox, {
  key: 'spoilerWords',
  defaults: [],
  resetLabel: 'Clear list',
  resetConfirm: 'Remove every spoiler? Click again to clear',
  hint: 'Separate several with commas.',
  // Adding a spoiler means you want it muted, so switch spoilers on if they were off.
  onAdd: (before) => (before.spoilersOn ? null : { patch: { spoilersOn: true }, note: 'Spoiler muting is now on.' }),
});

spoilersOn.addEventListener('change', () => {
  void saveSettings({ spoilersOn: spoilersOn.checked }).catch(() => spoilerEditor.note('Could not save. Try again.', true));
});

const bleep = $<HTMLInputElement>('bleep');
bleep.addEventListener('change', () => {
  // On failure, go back to showing what is saved.
  void saveSettings({ bleep: bleep.checked }).catch(() => loadSettings().then(showSettings));
});

function showSettings(s: Settings): void {
  wordEditor.render(s);
  spoilerEditor.render(s);
  wordsBox.querySelector('.count')!.textContent = String(s.words.length);
  const count = spoilersBox.querySelector('.count')!;
  count.textContent = s.spoilersOn ? `On${s.spoilerWords.length ? ` · ${s.spoilerWords.length}` : ''}` : 'Off';
  count.classList.toggle('on', s.spoilersOn);
  spoilersOn.checked = s.spoilersOn;
  bleep.checked = s.bleep;
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[SETTINGS_KEY]) void loadSettings().then(showSettings);
});
void loadSettings().then(showSettings);

[tab] = await chrome.tabs.query({ active: true, currentWindow: true });
await watchSession((s) => {
  session = s;
  terrain?.setRunning(s !== null);
  status = 'Starting…';
  problem = null;
  silent = blocked = muting = false;
  muteCount = 0;
  snap = null;
  $('out').style.width = '0';
  showMode(null);
  renderCount();
  renderRecent();
  $('missedNote').textContent = '';
  render();
  if (s) void send({ target: 'offscreen', type: 'hello' });
});
