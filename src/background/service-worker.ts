import type { Message, ToOffscreen } from '../shared/messages';
import { SETTINGS_KEY, loadSettings, type Settings } from '../shared/settings';

// Session state lives in storage.session because the service worker can be
// suspended at any time.
interface Session {
  tabId: number;
  meterWindowId: number;
}

const KEY = 'session';

async function getSession(): Promise<Session | null> {
  const r = await chrome.storage.session.get(KEY);
  return (r[KEY] as Session | undefined) ?? null;
}

async function setSession(s: Session | null): Promise<void> {
  if (s) await chrome.storage.session.set({ [KEY]: s });
  else await chrome.storage.session.remove(KEY);
}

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
// createDocument resolves, so retry until someone receives the message.
async function sendToOffscreen(msg: ToOffscreen, attempts = 40): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      await chrome.runtime.sendMessage(msg);
      return;
    } catch (err) {
      if (i >= attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}

async function setBadge(text: string, color = '#d33'): Promise<void> {
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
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

async function start(tab: chrome.tabs.Tab): Promise<void> {
  if (tab.id === undefined) return;
  try {
    // Must be called in response to the user gesture (toolbar click) so that
    // activeTab-style permission applies to this tab.
    const streamId = await getStreamId(tab.id);
    await ensureOffscreen();

    const win = await chrome.windows.create({
      url: 'meter.html',
      type: 'popup',
      width: 380,
      height: 720,
    });
    await setSession({ tabId: tab.id, meterWindowId: win.id! });

    await sendToOffscreen({
      target: 'offscreen',
      type: 'start',
      streamId,
      tabTitle: tab.title ?? `tab ${tab.id}`,
      settings: await loadSettings(),
    });
    await setBadge('REC');
    // Ask the page for subtitles it already found. Fails on sites without an adapter.
    chrome.tabs.sendMessage(tab.id, { target: 'content', type: 'resend' } satisfies Message).catch(() => {});
  } catch (err) {
    console.error('start failed', err);
    await setBadge('ERR');
    await stop();
  }
}

async function stop(): Promise<void> {
  const s = await getSession();
  await setSession(null);
  if (await hasOffscreen()) {
    try {
      await sendToOffscreen({ target: 'offscreen', type: 'stop' }, 1);
    } catch {
      /* offscreen already gone */
    }
    await chrome.offscreen.closeDocument();
  }
  if (s) {
    try {
      await chrome.windows.remove(s.meterWindowId);
    } catch {
      /* already closed */
    }
  }
  const badge = await chrome.action.getBadgeText({});
  if (badge === 'REC') await setBadge('');
}

async function onClick(tab: chrome.tabs.Tab): Promise<void> {
  if (await getSession()) await stop();
  else await start(tab);
}
chrome.action.onClicked.addListener(onClick);

// Test builds only (TEST_BUILD=1): lets the e2e harness invoke the real click handler.
declare const __TEST__: boolean;
if (__TEST__) (globalThis as unknown as { __onClick: typeof onClick }).__onClick = onClick;

// The offscreen document cannot use chrome.storage, so relay setting changes.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !changes[SETTINGS_KEY] || !(await getSession())) return;
  const settings = await loadSettings();
  void sendToOffscreen({ target: 'offscreen', type: 'settings', settings }, 1).catch(() => {});
});

chrome.windows.onRemoved.addListener(async (windowId) => {
  const s = await getSession();
  if (s && s.meterWindowId === windowId) await stop();
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const s = await getSession();
  if (s && s.tabId === tabId) await stop();
});

async function relayFromPage(msg: ToOffscreen, tabId: number | undefined): Promise<void> {
  const s = await getSession();
  if (s && s.tabId === tabId) await sendToOffscreen(msg, 1).catch(() => {});
}

chrome.runtime.onMessage.addListener((msg: Message, sender) => {
  if (msg.target !== 'background') return;
  if (msg.type === 'stop') void stop();
  else void relayFromPage({ ...msg, target: 'offscreen' }, sender.tab?.id);
  // No async response; return undefined so the channel closes.
});
