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
  /** Play a bleep over each muted word instead of silence. */
  bleep: boolean;
}

export const SETTINGS_KEY = 'settings';

/**
 * The format of what is saved under SETTINGS_KEY. Raise it when that format changes, and teach
 * `fromStored` to read the old one.
 *
 * 1 (no `schemaVersion` field): the Settings object as is, with the whole word list copied in.
 * 2: `words` is replaced by the user's changes to the built-in list, so fixes to that list still
 *    reach people who have edited theirs.
 */
export const SCHEMA_VERSION = 2;

export interface StoredSettings extends Partial<Omit<Settings, 'words'>> {
  schemaVersion: number;
  /** Words the user added that are not built in, newest first. */
  addedWords: string[];
  /** Built-in words the user removed. */
  removedWords: string[];
}

export const DEFAULTS: Settings = { delaySec: 1.5, padSec: 0.1, words: DEFAULT_WORDS, spoilerWords: [], spoilersOn: false, subMarginSec: 0.35, bleep: false };

/** Everything to mute right now: the blocked words, plus the spoilers while they are on. */
export const mutedEntries = (s: Settings): string[] => (s.spoilersOn ? [...s.words, ...s.spoilerWords] : s.words);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined);
const num = (v: unknown, min: number, max: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined);

/** The word list: the user's own words first, then the built-in ones they kept. */
export function resolveWords(defaults: string[], added: string[], removed: string[]): string[] {
  const gone = new Set(removed);
  return [...new Set([...added, ...defaults.filter((w) => !gone.has(w))])];
}

/** Reads what storage holds, in any format it was saved in, over `defaults`. Bad values are dropped. */
export function fromStored(raw: unknown, defaults: Settings = DEFAULTS): Settings {
  if (!isRecord(raw)) return { ...defaults };
  let words = defaults.words;
  if (typeof raw.schemaVersion === 'number') {
    words = resolveWords(defaults.words, strings(raw.addedWords) ?? [], strings(raw.removedWords) ?? []);
  } else {
    // Version 1 saved the whole list. Read it as changes to today's built-in list.
    const old = strings(raw.words);
    if (old) words = resolveWords(defaults.words, old.filter((w) => !defaults.words.includes(w)), defaults.words.filter((w) => !old.includes(w)));
  }
  return {
    delaySec: num(raw.delaySec, 0, 5) ?? defaults.delaySec,
    padSec: num(raw.padSec, 0, 2) ?? defaults.padSec,
    subMarginSec: num(raw.subMarginSec, 0, 2) ?? defaults.subMarginSec,
    words,
    spoilerWords: strings(raw.spoilerWords) ?? defaults.spoilerWords,
    spoilersOn: typeof raw.spoilersOn === 'boolean' ? raw.spoilersOn : defaults.spoilersOn,
    bleep: typeof raw.bleep === 'boolean' ? raw.bleep : defaults.bleep,
  };
}

/** What to save for `s`: only how its word list differs from the built-in one. */
export function toStored(s: Settings, defaults: Settings = DEFAULTS): StoredSettings {
  const { words, ...rest } = s;
  const builtIn = new Set(defaults.words);
  const kept = new Set(words);
  return {
    ...rest,
    schemaVersion: SCHEMA_VERSION,
    addedWords: words.filter((w) => !builtIn.has(w)),
    removedWords: defaults.words.filter((w) => !kept.has(w)),
  };
}

export async function loadSettings(): Promise<Settings> {
  const r = await chrome.storage.local.get(SETTINGS_KEY);
  return fromStored(r[SETTINGS_KEY]);
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await loadSettings()), ...patch };
  await chrome.storage.local.set({ [SETTINGS_KEY]: toStored(next) });
  return next;
}

/** Rewrites stored settings in the current format, so an update moves everyone onto it. */
export async function migrateSettings(): Promise<void> {
  const r = await chrome.storage.local.get(SETTINGS_KEY);
  const raw: unknown = r[SETTINGS_KEY];
  // A newer format, left by a later version before a downgrade, is read as well as it can be but not rewritten.
  if (raw === undefined || (isRecord(raw) && typeof raw.schemaVersion === 'number' && raw.schemaVersion >= SCHEMA_VERSION)) return;
  await chrome.storage.local.set({ [SETTINGS_KEY]: toStored(fromStored(raw)) });
}
