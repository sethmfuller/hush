import type { Message, StartResult } from '../shared/messages';
import { pct, toDb } from '../shared/level';
import { showMode } from '../shared/mode';
import { watchSession, type Session } from '../shared/session';
import { DEFAULT_WORDS } from '../shared/blocked-words';
import { SETTINGS_KEY, loadSettings, saveSettings, type Settings } from '../shared/settings';
import { parseNewWords } from '../muter/match';

// Chrome closes the popup whenever it loses focus, so it holds no state of its own:
// each time it opens it reads the session and asks the offscreen document for a snapshot.

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const SILENT_MS = 3000;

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
}

function renderCount(): void {
  $('count').textContent = muteCount === 0 ? 'Nothing muted yet' : `${muteCount} ${muteCount === 1 ? 'word' : 'words'} muted`;
}

chrome.runtime.onMessage.addListener((msg: Message) => {
  if (msg.target !== 'popup' || !session) return;
  switch (msg.type) {
    case 'snapshot':
      ({ status, problem, muteCount } = msg.snapshot);
      showMode(msg.snapshot.subs);
      renderCount();
      break;
    case 'level':
      $('out').style.width = `${pct(toDb(msg.outPeak))}%`;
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

// ---- word list ----
// Every change is saved at once, because the popup can close at any moment.

let words: string[] = [];

const WORD_HINT = 'Use * for any letters: word* also matches longer words.';

function note(text = WORD_HINT, warn = false): void {
  $('wordNote').textContent = text;
  $('wordNote').classList.toggle('warn', warn);
}

function armReset(armed: boolean): void {
  $('resetWords').classList.toggle('confirm', armed);
  $('resetWords').textContent = armed ? 'Discard your changes? Click again to reset' : 'Reset to defaults';
}

function renderWords(next: string[]): void {
  if (next.join('\n') !== words.join('\n')) {
    words = next;
    $('wordList').replaceChildren(
      ...words.map((word) => {
        const li = document.createElement('li');
        const text = document.createElement('span');
        text.textContent = word;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = '×';
        remove.title = 'Remove';
        remove.setAttribute('aria-label', `Remove ${word}`);
        remove.addEventListener('click', () => removeWord(word));
        li.append(text, remove);
        return li;
      }),
    );
  }
  $('wordCount').textContent = String(words.length);
  $('wordList').hidden = words.length === 0;
  $('resetWords').hidden = words.join('\n') === DEFAULT_WORDS.join('\n');
  armReset(false);
}

function setWords(next: string[]): void {
  renderWords(next);
  void saveSettings({ words: next }).catch(() => note('Could not save. Try again.', true));
}

function removeWord(word: string): void {
  const index = words.indexOf(word);
  const scroll = $('wordList').scrollTop;
  setWords(words.filter((w) => w !== word));
  note(`Removed ${word}`);
  // The list was rebuilt, so put the scroll position and keyboard focus back.
  $('wordList').scrollTop = scroll;
  const buttons = $('wordList').querySelectorAll('button');
  (buttons[Math.min(index, buttons.length - 1)] ?? $('newWord')).focus({ preventScroll: true });
}

$('addWord').addEventListener('submit', (e) => {
  e.preventDefault();
  const field = $<HTMLInputElement>('newWord');
  const typed = parseNewWords(field.value);
  if (!typed) return note('Single words only, using letters, numbers, \' and *. Separate several with commas.', true);
  if (typed.length === 0) return;
  const existing = new Set(words.map((w) => w.toLowerCase()));
  const added = typed.filter((w) => !existing.has(w));
  field.value = '';
  if (added.length === 0) return note('Already on the list');
  setWords([...added, ...words]); // newest first, so the new word is visible
  $('wordList').scrollTop = 0;
  note(`Added ${added.join(', ')}`);
});

$('resetWords').addEventListener('click', () => {
  if (!$('resetWords').classList.contains('confirm')) return armReset(true);
  setWords(DEFAULT_WORDS);
  note('Back to the default words');
  $('newWord').focus();
});
$('resetWords').addEventListener('blur', () => armReset(false));

const showSettings = (s: Settings): void => renderWords(s.words);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[SETTINGS_KEY]) void loadSettings().then(showSettings);
});
note();
void loadSettings().then(showSettings);

[tab] = await chrome.tabs.query({ active: true, currentWindow: true });
await watchSession((s) => {
  session = s;
  status = 'Starting…';
  problem = null;
  silent = blocked = muting = false;
  muteCount = 0;
  $('out').style.width = '0';
  showMode(null);
  renderCount();
  render();
  if (s) void send({ target: 'offscreen', type: 'hello' });
});
