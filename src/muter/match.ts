// Word matching: pure, no browser APIs.

export interface RecWord {
  text: string;
  /** Seconds on the capture clock (AudioContext time), when known. */
  start?: number;
  end?: number;
}

export const normalizeToken = (t: string): string => t.toLowerCase().replace(/[^a-z0-9'*]/g, '');

/** Longest phrase accepted, in words. */
export const MAX_PHRASE_WORDS = 6;

/**
 * Entries typed into the popup's word field, separated by commas. An entry can be a phrase of
 * several words. Returns null if any entry could never match, would match everything (a bare `*`)
 * or is longer than MAX_PHRASE_WORDS.
 */
export function parseNewWords(text: string): string[] | null {
  const entries = text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .split(',')
    // Sentence punctuation around a word, as in `who wins?`, is not part of it.
    .map((e) => e.trim().split(/\s+/).map((w) => w.replace(/^["“”(]+|[.,!?;:"“”)]+$/g, '')).filter(Boolean))
    .filter((words) => words.length > 0);
  const valid = (w: string): boolean => normalizeToken(w) === w && /[a-z0-9]/.test(w);
  if (entries.some((words) => words.length > MAX_PHRASE_WORDS || !words.every(valid))) return null;
  return [...new Set(entries.map((words) => words.join(' ')))];
}

const escapeRe = (s: string): string => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

type TokenTest = (normalized: string) => boolean;

function compileWord(word: string): TokenTest {
  if (!word.includes('*')) return (t) => t === word;
  const re = new RegExp(`^${word.split('*').map(escapeRe).join("[a-z']*")}$`);
  return (t) => re.test(t);
}

/** Tests one word against the single-word entries. `phrases` holds the entries of several words. */
export interface Blocklist {
  (token: string): boolean;
  /** One test per word, longest phrase first. */
  phrases: TokenTest[][];
}

/**
 * Entries are whole words or phrases, matched case-insensitively. `*` is a wildcard for
 * any run of letters: `frick*` matches fricking, `*crud` matches mudcrud.
 */
export function compileBlocklist(entries: string[]): Blocklist {
  const exact = new Set<string>();
  const patterns: TokenTest[] = [];
  const phrases: TokenTest[][] = [];
  for (const raw of entries) {
    const words = raw.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length > 1) phrases.push(words.map(compileWord));
    else if (words[0]?.includes('*')) patterns.push(compileWord(words[0]));
    else if (words[0]) exact.add(words[0]);
  }
  phrases.sort((a, b) => b.length - a.length);
  const single = (token: string): boolean => {
    const t = normalizeToken(token);
    if (!t) return false;
    return exact.has(t) || patterns.some((p) => p(t));
  };
  return Object.assign(single, { phrases });
}

/** A blocked word or phrase found in a run of words: indices of its first and last word. */
export interface Found {
  first: number;
  last: number;
}

/**
 * Blocked words and phrases in `words`, in order and without overlaps. Words that are only
 * punctuation are skipped, so a phrase can run across them.
 */
export function findBlocked(words: string[], list: Blocklist): Found[] {
  const idx: number[] = [];
  const norm: string[] = [];
  words.forEach((w, i) => {
    const t = normalizeToken(w);
    if (t) {
      idx.push(i);
      norm.push(t);
    }
  });
  const out: Found[] = [];
  for (let k = 0; k < norm.length; ) {
    const phrase = list.phrases.find((p) => p.length <= norm.length - k && p.every((test, j) => test(norm[k + j]!)));
    const len = phrase?.length ?? (list(norm[k]!) ? 1 : 0);
    if (len === 0) {
      k++;
      continue;
    }
    out.push({ first: idx[k]!, last: idx[k + len - 1]! });
    k += len;
  }
  return out;
}

/**
 * Partial recognition results repeat earlier words and grow as speech goes on.
 * The matcher reports each blocked occurrence once per utterance, even if it
 * shows up in many consecutive results. Call reset() when the utterance ends.
 */
export class WordMatcher {
  private handled = new Map<string, number>();

  constructor(private list: Blocklist) {}

  setList(list: Blocklist): void {
    this.list = list;
  }

  reset(): void {
    this.handled.clear();
  }

  /**
   * Returns blocked words and phrases seen for the first time, a phrase as one entry with its
   * words joined by spaces. Timing is copied from the matching words.
   */
  process(words: RecWord[]): RecWord[] {
    const seen = new Map<string, number>();
    const fresh: RecWord[] = [];
    for (const { first, last } of findBlocked(words.map((w) => w.text), this.list)) {
      const span = words.slice(first, last + 1);
      const key = span.map((w) => normalizeToken(w.text)).filter(Boolean).join(' ');
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      if (n > (this.handled.get(key) ?? 0)) {
        this.handled.set(key, n);
        const start = words[first]!.start;
        const end = words[last]!.end;
        fresh.push(start !== undefined && end !== undefined ? { text: key, start, end } : { text: key });
      }
    }
    return fresh;
  }
}
