// The running capture. Lives in storage.session because the service worker can be
// suspended at any time; the popup and the full window read it from there too.
export interface Session {
  tabId: number;
  tabTitle: string;
}

const KEY = 'session';

export async function getSession(): Promise<Session | null> {
  const r = await chrome.storage.session.get(KEY);
  return (r[KEY] as Session | undefined) ?? null;
}

export async function setSession(s: Session | null): Promise<void> {
  if (s) await chrome.storage.session.set({ [KEY]: s });
  else await chrome.storage.session.remove(KEY);
}

/** Calls back with the current session, then again whenever it changes. */
export async function watchSession(cb: (s: Session | null) => void): Promise<void> {
  chrome.storage.session.onChanged.addListener((changes) => {
    if (changes[KEY]) cb((changes[KEY].newValue as Session | undefined) ?? null);
  });
  cb(await getSession());
}
