import type { Message, StartResult, ToOffscreen } from '../shared/messages';
import { getSession, setSession } from '../shared/session';
import { SETTINGS_KEY, loadSettings, migrateSettings } from '../shared/settings';
import { matchesPattern } from '../shared/match-pattern';

async function hasOffscreen(): Promise<boolean> {
  const ctxs = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
  });
  return ctxs.length > 0;
}

async function ensureOffscreen(): Promise<void> {
  if (await hasOffscreen()) return;
  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    // USER_MEDIA only. AUDIO_PLAYBACK docs are closed after 30 s of silence
    // (e.g. a paused video), which would silently end the capture.
    reasons: [chrome.offscreen.Reason.USER_MEDIA],
    justification: 'Capture tab audio with getUserMedia and play it back via Web Audio.',
  });
}

// A freshly created offscreen document registers its listener a moment after
// createDocument resolves, so retry until it acknowledges the message. A send that
// merely succeeds proves nothing: the open popup receives every message too.
async function sendToOffscreen(msg: ToOffscreen, attempts = 40): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      if ((await chrome.runtime.sendMessage(msg)) === true) return;
      throw new Error('The audio page did not respond.');
    } catch (err) {
      if (i >= attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}

// "ON" rather than something like "REC": Hush never records, and the badge should not suggest it does.
async function setBadge(text: string, color = '#2fb5ad', textColor = '#06201f'): Promise<void> {
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setBadgeTextColor({ color: textColor });
}

function getStreamId(targetTabId: number): Promise<string> {
  // Typings only declare the callback form.
  return new Promise((resolve, reject) => {
    chrome.tabCapture.getMediaStreamId({ targetTabId }, (id) => {
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message));
      else resolve(id);
    });
  });
}

/** Prime Video or YouTube, where Hush has content scripts that read the subtitles. */
function hasSubtitleScripts(url: string | undefined): boolean {
  if (!url) return false;
  const matches = chrome.runtime.getManifest().content_scripts?.flatMap((c) => c.matches ?? []) ?? [];
  return matches.some((m) => matchesPattern(m, url));
}

/**
 * A page opened before Hush was last installed, updated or reloaded keeps scripts that can no
 * longer reach it, and the subtitle file it already loaded is lost with them. Reloading the page
 * brings fresh scripts that find the file again. Capture carries on through the reload.
 */
async function refreshStalePage(tabId: number): Promise<void> {
  const tab = await chrome.tabs.get(tabId);
  if (!hasSubtitleScripts(tab.url) || tab.status !== 'complete') return;
  await chrome.tabs.reload(tabId);
  await sendToOffscreen({ target: 'offscreen', type: 'subs-note', text: 'Hush refreshed this page so it could read its subtitles.' }, 1).catch(() => {});
}

async function start(tabId: number, tabTitle: string): Promise<StartResult> {
  try {
    if (await getSession()) await stop();
    // Allowed because opening the popup counts as invoking the extension on this tab.
    const streamId = await getStreamId(tabId);
    await ensureOffscreen();
    await setSession({ tabId, tabTitle });
    await sendToOffscreen({
      target: 'offscreen',
      type: 'start',
      streamId,
      settings: await loadSettings(),
    });
    await setBadge('ON');
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (tab) diagLog(`window at start: ${await windowState(tab.windowId)}`);
    // Ask the page for subtitles it already found. Fails on sites without an adapter, and on
    // pages whose scripts are stale, which are refreshed.
    chrome.tabs.sendMessage(tabId, { target: 'content', type: 'resend' } satisfies Message).catch(() => void refreshStalePage(tabId).catch(() => {}));
    return { error: null };
  } catch (err) {
    console.error('start failed', err);
    await stop();
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

async function stop(): Promise<void> {
  const s = await getSession();
  if (s) chrome.tabs.sendMessage(s.tabId, { target: 'content', type: 'stopped' } satisfies Message).catch(() => {});
  await setSession(null);
  // Leaving the window fullscreen after Hush stops would strand it there.
  const savedWindow = (await chrome.storage.session.get(FULLSCREEN_KEY))[FULLSCREEN_KEY] as SavedWindow | undefined;
  if (savedWindow) await restoreWindow(savedWindow).catch(() => {});
  if (await hasOffscreen()) {
    try {
      await sendToOffscreen({ target: 'offscreen', type: 'stop' }, 1);
    } catch {
      /* offscreen already gone */
    }
    await chrome.offscreen.closeDocument();
  }
  await setBadge('');
}

// Test builds only (TEST_BUILD=1): lets an e2e harness start or stop capture without the popup.
declare const __TEST__: boolean;
if (__TEST__) {
  const onClick = async (tab: chrome.tabs.Tab): Promise<void> => {
    if (await getSession()) await stop();
    else if (tab.id !== undefined) await start(tab.id, tab.title ?? '');
  };
  (globalThis as unknown as { __onClick: typeof onClick }).__onClick = onClick;
}

// Show the guide once, on a fresh install (not on updates). Test builds skip it so automated
// runs are not handed an extra tab. On an update, move saved settings to the current format.
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install' && !__TEST__) void chrome.tabs.create({ url: chrome.runtime.getURL('guide.html') });
  if (reason === 'update') void migrateSettings().catch((err: unknown) => console.error('settings migration', err));
});

// The keyboard shortcut (Alt+Shift+H unless the user changed it). Like a click on the toolbar icon,
// it lets Hush capture the current tab. It stops Hush on the captured tab and starts it anywhere
// else, moving it from another tab if need be.
let shortcutBusy = false;
chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== 'toggle-hush' || tab?.id === undefined || shortcutBusy) return;
  const tabId = tab.id;
  shortcutBusy = true;
  void (async () => {
    const s = await getSession();
    if (s?.tabId === tabId) return stop();
    const { error } = await start(tabId, tab.title ?? '');
    if (!error) return;
    // There is no popup to show the error in, so flag it on the icon for a moment.
    await chrome.action.setTitle({ title: `Hush could not start: ${error}` });
    await setBadge('!', '#f0c264');
    setTimeout(() => {
      void chrome.action.setTitle({ title: 'Hush' });
      void getSession().then((now) => (now ? undefined : setBadge('')));
    }, 4000);
  })()
    .catch((err: unknown) => console.error('shortcut', err))
    .finally(() => (shortcutBusy = false));
});

// The offscreen document cannot use chrome.storage, so relay setting changes.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes[SETTINGS_KEY]) return;
  void (async () => {
    if (!(await getSession())) return;
    const settings = await loadSettings();
    await sendToOffscreen({ target: 'offscreen', type: 'settings', settings }, 1);
  })().catch(() => {});
});

// A captured page that loads again (a refresh, or opening another page in the tab) has new
// scripts that do not know the tab is captured, so tell them.
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status !== 'complete') return;
  void (async () => {
    const s = await getSession();
    if (s && s.tabId === tabId) chrome.tabs.sendMessage(tabId, { target: 'content', type: 'resend' } satisfies Message).catch(() => {});
  })();
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void (async () => {
    const s = await getSession();
    if (s && s.tabId === tabId) await stop();
  })();
});

// Chrome keeps a captured tab's fullscreen inside the tab instead of filling the screen. So while
// the captured tab has something in fullscreen, make its window fullscreen too, and put the
// window back afterwards. The window's earlier state is kept in storage.session, like the session.
//
// Two signals say the tab entered or left fullscreen: tabCapture.onStatusChanged and, as a
// backup, the Prime Video and YouTube content scripts, which watch the page's fullscreenchange.
// Either may arrive first, so changes are queued.
const FULLSCREEN_KEY = 'fullscreenWindow';
interface SavedWindow {
  windowId: number;
  state: `${chrome.windows.WindowState}`;
}

/** Adds a line to the diagnostics log, which the offscreen document keeps. */
function diagLog(text: string): void {
  void sendToOffscreen({ target: 'offscreen', type: 'log', text }, 1).catch(() => {});
}

async function windowState(windowId: number): Promise<string> {
  const w = await chrome.windows.get(windowId).catch(() => null);
  return w ? `${w.state ?? '?'} ${w.width ?? '?'}x${w.height ?? '?'}` : 'gone';
}

async function followFullscreen(tabId: number, fullscreen: boolean, source: string): Promise<void> {
  const s = await getSession();
  const saved = (await chrome.storage.session.get(FULLSCREEN_KEY))[FULLSCREEN_KEY] as SavedWindow | undefined;
  const wanted = fullscreen && s?.tabId === tabId;
  if (s) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    diagLog(`${source}: fullscreen ${fullscreen}${s.tabId === tabId ? '' : ' (another tab)'}, window ${tab ? await windowState(tab.windowId) : 'unknown'}`);
  }
  if (wanted && !saved) {
    const win = await chrome.windows.get((await chrome.tabs.get(tabId)).windowId);
    if (win.id === undefined || win.state === 'fullscreen' || !win.state) return diagLog(`window already ${win.state ?? 'unknown'}, left as is`);
    await chrome.storage.session.set({ [FULLSCREEN_KEY]: { windowId: win.id, state: win.state } satisfies SavedWindow });
    await chrome.windows.update(win.id, { state: 'fullscreen' });
    diagLog(`window ${win.state} -> fullscreen requested, now ${await windowState(win.id)}`);
  } else if (!wanted && saved) {
    await restoreWindow(saved);
  }
}

async function restoreWindow(saved: SavedWindow): Promise<void> {
  await chrome.storage.session.remove(FULLSCREEN_KEY);
  await chrome.windows.update(saved.windowId, { state: saved.state }).catch(() => {}); // the window may be gone
  diagLog(`window restored to ${saved.state}, now ${await windowState(saved.windowId)}`);
}

// One change at a time, so two signals for the same change cannot both save the window state.
let fullscreenQueue = Promise.resolve();
function queueFullscreen(tabId: number, fullscreen: boolean, source: string): void {
  fullscreenQueue = fullscreenQueue
    .then(() => followFullscreen(tabId, fullscreen, source))
    .catch((err: unknown) => {
      console.error('fullscreen', err);
      diagLog(`fullscreen error: ${err instanceof Error ? err.message : String(err)}`);
    });
}

chrome.tabCapture.onStatusChanged.addListener((info) => {
  queueFullscreen(info.tabId, info.fullscreen && info.status === 'active', `capture ${info.status}`);
});

async function relayFromPage(msg: ToOffscreen, tabId: number | undefined): Promise<void> {
  const s = await getSession();
  if (!s || s.tabId !== tabId) return;
  await sendToOffscreen(msg, 1).catch(() => {});
  // A page that has just loaded does not know that its tab is being captured.
  if (msg.type === 'subs-reset') chrome.tabs.sendMessage(s.tabId, { target: 'content', type: 'resend' } satisfies Message).catch(() => {});
}

chrome.runtime.onMessage.addListener((msg: Message, sender, sendResponse) => {
  if (msg.target !== 'background') return;
  if (msg.type === 'start') {
    void start(msg.tabId, msg.tabTitle).then(sendResponse);
    return true; // answered asynchronously
  }
  if (msg.type === 'stop') void stop();
  else if (msg.type === 'page-fullscreen') {
    if (sender.tab?.id !== undefined) queueFullscreen(sender.tab.id, msg.on, 'page');
  } else if (msg.type === 'page-log') {
    void getSession().then((s) => {
      if (s && s.tabId === sender.tab?.id) diagLog(`page: ${msg.text.slice(0, 200)}`);
    });
  } else void relayFromPage({ ...msg, target: 'offscreen' }, sender.tab?.id);
  // No async response; return undefined so the channel closes.
});
