import { DEFAULT_WORDS } from './blocked-words';

export interface Settings {
  enabled: boolean;
  /** Audio delay in seconds. Gives the recognizer time to hear a word before it plays. */
  delaySec: number;
  /** Extra mute before and after each word. */
  padSec: number;
  /** One entry per line in the UI. `*` is a wildcard. */
  words: string[];
  /** Use subtitle timing (and no audio delay) where a site adapter provides it. */
  useSubtitles: boolean;
  /** Extra mute around a word whose position in a subtitle line is estimated. */
  subMarginSec: number;
  /** Replace blocked words with ___ in on-screen captions where a site adapter supports it. */
  cleanCaptions: boolean;
}

export const SETTINGS_KEY = 'settings';

export const DEFAULTS: Settings = { enabled: true, delaySec: 1.5, padSec: 0.1, words: DEFAULT_WORDS, useSubtitles: true, subMarginSec: 0.35, cleanCaptions: true };

export async function loadSettings(): Promise<Settings> {
  const r = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULTS, ...(r[SETTINGS_KEY] as Partial<Settings> | undefined) };
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await loadSettings()), ...patch };
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}
