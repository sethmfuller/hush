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
async function setBadge(text: string): Promise<void> {
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
  await chrome.action.setBadgeTextColor({ color: BADGE_TEXT_COLOR });
}
const BADGE_COLOR = '#2fb5ad';
const BADGE_TEXT_COLOR = '#06201f';

/**
 * Marks the icon on one tab only, over the badge the other tabs show, or with null takes the mark
 * off. Chrome cannot unset a tab's colors, so they go back to the usual ones. It drops the mark by
 * itself when the tab loads another page.
 */
async function markTab(tabId: number, mark: { text: string; title: string } | null): Promise<void> {
  await chrome.action.setBadgeBackgroundColor({ tabId, color: mark ? '#f0c264' : BADGE_COLOR });
  await chrome.action.setBadgeTextColor({ tabId, color: BADGE_TEXT_COLOR });
  await chrome.action.setTitle({ tabId, title: mark?.title ?? 'Hush' });
  await chrome.action.setBadgeText(mark ? { tabId, text: mark.text } : { tabId }); // without text, the tab shows the shared badge again
}

/** Chrome only lets Hush start when the user asks, so while a video plays without it, the icon says so. */
async function remindOff(tabId: number, playing: boolean): Promise<void> {
  if ((await getSession())?.tabId === tabId) return;
  await markTab(tabId, playing ? { text: 'OFF', title: 'Hush is off for this video. Click, then press Start.' } : null);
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

/**
 * On a site without its own scripts, read the video's HTML5 text track instead. The script is
 * injected under the activeTab grant that starting Hush gives, so it needs no host permission,
 * and lasts until the page loads again. Pages Chrome keeps extensions out of are skipped.
 */
async function injectTextTracks(tabId: number): Promise<void> {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['texttrack-content.js'] });
  } catch (err) {
    diagLog(`could not look for subtitle tracks: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Has the page send what it knows about its subtitles: its own scripts are asked, other pages get the text-track script. */
async function askForSubtitles(tabId: number): Promise<void> {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) return;
  if (!hasSubtitleScripts(tab.url)) return injectTextTracks(tabId);
  // Fails on pages whose scripts are stale, which are refreshed.
  await chrome.tabs.sendMessage(tabId, { target: 'content', type: 'resend' } satisfies Message).catch(() => refreshStalePage(tabId).catch(() => {}));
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
    await markTab(tabId, null).catch(() => {}); // the tab may have closed
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (tab) diagLog(`window at start: ${await windowState(tab.windowId)}`);
    void askForSubtitles(tabId);
    return { error: null };
  } catch (err) {
    console.error('start failed', err);
    await stop();
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

function tellStopped(tabId: number): void {
  chrome.tabs.sendMessage(tabId, { target: 'content', type: 'stopped' } satisfies Message).catch(() => {});
}

async function stop(): Promise<void> {
  const s = await getSession();
  await setSession(null);
  // After the session is cleared, because the page answers at once if its video is still playing.
  if (s) tellStopped(s.tabId);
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
    await markTab(tabId, { text: '!', title: `Hush could not start: ${error}` });
    setTimeout(() => {
      void (async () => {
        if ((await getSession())?.tabId === tabId) return; // started since, which took the mark off
        await markTab(tabId, null);
        tellStopped(tabId); // brings back the reminder that Hush is off
      })().catch(() => {}); // the tab may be gone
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
// scripts that do not know the tab is captured, so tell them. An injected text-track script is
// gone with the old page, so inject it again; Chrome refuses if the activeTab grant has lapsed.
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status !== 'complete') return;
  void (async () => {
    const s = await getSession();
    if (!s || s.tabId !== tabId) return;
    if (hasSubtitleScripts(tab.url)) chrome.tabs.sendMessage(tabId, { target: 'content', type: 'resend' } satisfies Message).catch(() => {});
    else await injectTextTracks(tabId);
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
//
// A window that is already fullscreen is not always enough. On macOS with "Always Show Toolbar in
// Full Screen" on, Chrome keeps the tab strip and toolbar above the page, and a captured tab's
// fullscreen does not hide them, so the video stays below them. Fullscreen that an extension asks
// for hides them, so when the page reports that it is smaller than the screen, the window leaves
// fullscreen and enters it again at the extension's request ("re-entered").
const FULLSCREEN_KEY = 'fullscreenWindow';
interface SavedWindow {
  windowId: number;
  state: `${chrome.windows.WindowState}`;
  /** The window was already fullscreen and was re-entered. It is left fullscreen afterwards. */
  reentered?: boolean;
}

/**
 * Waits up to `ms` for the window to leave the size `from` and then stop changing: on macOS the
 * state reads fullscreen before the resize animation has even started.
 */
async function waitForSize(windowId: number, from: string, ms = 2500): Promise<void> {
  let last = '';
  for (let waited = 0; waited < ms; waited += 150) {
    const w = await chrome.windows.get(windowId).catch(() => null);
    const size = w ? `${w.width}x${w.height}` : '';
    if (!w || (size !== from && size === last)) return;
    last = size;
    await new Promise((r) => setTimeout(r, 150));
  }
}

/** Page and screen heights from a content script, in CSS pixels. */
interface PageSize {
  pageHeight: number;
  screenHeight: number;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Waits up to `ms` for the window's state to satisfy `ok`; macOS animates fullscreen changes. */
async function waitForState(windowId: number, ok: (state: string | undefined) => boolean, ms = 2000): Promise<void> {
  for (let waited = 0; waited < ms; waited += 100) {
    const w = await chrome.windows.get(windowId).catch(() => null);
    if (!w || ok(w.state)) return;
    await sleep(100);
  }
}

/** Adds a line to the diagnostics log, which the offscreen document keeps. */
function diagLog(text: string): void {
  void sendToOffscreen({ target: 'offscreen', type: 'log', text }, 1).catch(() => {});
}

async function windowState(windowId: number): Promise<string> {
  const w = await chrome.windows.get(windowId, { populate: true }).catch(() => null);
  return w ? `#${windowId} ${w.state ?? '?'} ${w.width ?? '?'}x${w.height ?? '?'}, ${w.tabs?.length ?? '?'} tabs` : `#${windowId} gone`;
}

async function followFullscreen(tabId: number, fullscreen: boolean, source: string, size?: PageSize): Promise<void> {
  const s = await getSession();
  const saved = (await chrome.storage.session.get(FULLSCREEN_KEY))[FULLSCREEN_KEY] as SavedWindow | undefined;
  const wanted = fullscreen && s?.tabId === tabId;
  if (s) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    diagLog(`${source}: fullscreen ${fullscreen}${s.tabId === tabId ? '' : ' (another tab)'}, window ${tab ? await windowState(tab.windowId) : 'unknown'}`);
  }
  if (wanted && !saved) {
    const win = await chrome.windows.get((await chrome.tabs.get(tabId)).windowId);
    if (win.id === undefined || !win.state) return diagLog('window unknown, left as is');
    if (win.state === 'fullscreen') {
      // Only the content scripts can say whether the page fills the screen.
      if (!size) return diagLog('window already fullscreen; waiting for the page to report its size');
      if (size.pageHeight >= size.screenHeight - 2) return diagLog('window already fullscreen and the page fills the screen');
      await chrome.storage.session.set({ [FULLSCREEN_KEY]: { windowId: win.id, state: win.state, reentered: true } satisfies SavedWindow });
      diagLog(`page ${size.pageHeight} px high on a ${size.screenHeight} px screen: re-entering fullscreen`);
      await chrome.windows.update(win.id, { state: 'normal' });
      await waitForState(win.id, (st) => st !== 'fullscreen');
      await sleep(300); // macOS ignores a new fullscreen request while the last change is still animating
      const before = await chrome.windows.get(win.id).catch(() => null);
      await chrome.windows.update(win.id, { state: 'fullscreen' });
      await waitForState(win.id, (st) => st === 'fullscreen');
      await waitForSize(win.id, before ? `${before.width}x${before.height}` : '');
      return diagLog(`window re-entered fullscreen, now ${await windowState(win.id)}`);
    }
    await chrome.storage.session.set({ [FULLSCREEN_KEY]: { windowId: win.id, state: win.state } satisfies SavedWindow });
    await chrome.windows.update(win.id, { state: 'fullscreen' });
    diagLog(`window ${win.state} -> fullscreen requested, now ${await windowState(win.id)}`);
  } else if (!wanted && saved) {
    await restoreWindow(saved);
  }
}

async function restoreWindow(saved: SavedWindow): Promise<void> {
  await chrome.storage.session.remove(FULLSCREEN_KEY);
  // It was fullscreen before and still is. Leaving and re-entering would only animate twice.
  if (saved.reentered) return diagLog(`window left fullscreen as it was, now ${await windowState(saved.windowId)}`);
  await chrome.windows.update(saved.windowId, { state: saved.state }).catch(() => {}); // the window may be gone
  diagLog(`window restored to ${saved.state}, now ${await windowState(saved.windowId)}`);
}

// One change at a time, so two signals for the same change cannot both save the window state.
let fullscreenQueue = Promise.resolve();
function queueFullscreen(tabId: number, fullscreen: boolean, source: string, size?: PageSize): void {
  fullscreenQueue = fullscreenQueue
    .then(() => followFullscreen(tabId, fullscreen, source, size))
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
  else if (msg.type === 'playing') {
    if (sender.tab?.id !== undefined) void remindOff(sender.tab.id, msg.on).catch(() => {}); // the tab may be gone
  }
  else if (msg.type === 'page-fullscreen') {
    if (sender.tab?.id !== undefined) queueFullscreen(sender.tab.id, msg.on, 'page', { pageHeight: msg.pageHeight, screenHeight: msg.screenHeight });
  } else if (msg.type === 'page-log') {
    void getSession().then((s) => {
      if (s && s.tabId === sender.tab?.id) diagLog(`page: ${msg.text.slice(0, 200)}`);
    });
  } else void relayFromPage({ ...msg, target: 'offscreen' }, sender.tab?.id);
  // No async response; return undefined so the channel closes.
});
