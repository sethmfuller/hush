import type { Message, StartResult } from '../shared/messages';
import { pct, toDb } from '../shared/level';
import { showMode } from '../shared/mode';
import { watchSession, type Session } from '../shared/session';
import { bindSettingsControls } from '../shared/settings-controls';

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
  if (msg.target !== 'meter' || !session) return;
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

/** Focuses the full window if it is already open. */
async function openFull(hash = ''): Promise<void> {
  const url = chrome.runtime.getURL('meter.html');
  const pages = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.TAB] });
  const open = pages.find((p) => p.documentUrl?.startsWith(url));
  if (open) await chrome.windows.update(open.windowId, { focused: true });
  else await chrome.windows.create({ url: `meter.html${hash}`, type: 'popup', width: 380, height: 720 });
  window.close();
}
$('openFull').addEventListener('click', () => void openFull());
$('openWords').addEventListener('click', () => void openFull('#words'));

void bindSettingsControls((s) => {
  $('wordCount').textContent = String(s.words.filter((w) => w.trim() && !w.trim().startsWith('#')).length);
});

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
