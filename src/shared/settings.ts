import { DEFAULT_WORDS } from './blocked-words';

export interface Settings {
  /** Audio delay in seconds. Gives the recognizer time to hear a word before it plays. */
  delaySec: number;
  /** Extra mute before and after each word. */
  padSec: number;
  /** Whole words or phrases. `*` is a wildcard. */
  words: string[];
  /** Spoilers to mute while catching up, such as names or "who wins". Same format as `words`. */
  spoilerWords: string[];
  /** Mute `spoilerWords` too. Kept apart from the list so the list survives being switched off. */
  spoilersOn: boolean;
  /** Extra mute around a word whose position in a subtitle line is estimated. */
  subMarginSec: number;
}

export const SETTINGS_KEY = 'settings';

export const DEFAULTS: Settings = { delaySec: 1.5, padSec: 0.1, words: DEFAULT_WORDS, spoilerWords: [], spoilersOn: false, subMarginSec: 0.35 };

/** Everything to mute right now: the blocked words, plus the spoilers while they are on. */
export const mutedEntries = (s: Settings): string[] => (s.spoilersOn ? [...s.words, ...s.spoilerWords] : s.words);

export async function loadSettings(): Promise<Settings> {
  const r = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULTS, ...(r[SETTINGS_KEY] as Partial<Settings> | undefined) };
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await loadSettings()), ...patch };
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}
