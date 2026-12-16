// Word matching: pure, no browser APIs.

export interface RecWord {
  text: string;
  /** Seconds on the capture clock (AudioContext time), when known. */
  start?: number;
  end?: number;
}

export const normalizeToken = (t: string): string => t.toLowerCase().replace(/[^a-z0-9'*]/g, '');

/** Parse the editable word list: one entry per line, `#` comments, blanks ignored, deduped. */
export function parseWordList(text: string): string[] {
  const out = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const w = line.replace(/#.*/, '').trim().toLowerCase();
    if (w) out.add(w);
  }
  return [...out];
}

const escapeRe = (s: string): string => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/**
 * Entries are whole words, matched case-insensitively. `*` is a wildcard for
 * any run of letters: `frick*` matches fricking, `*crud` matches mudcrud.
 */
export function compileBlocklist(entries: string[]): (token: string) => boolean {
  const exact = new Set<string>();
  const patterns: RegExp[] = [];
  for (const raw of entries) {
    const e = raw.trim().toLowerCase();
    if (!e) continue;
    if (e.includes('*')) patterns.push(new RegExp(`^${e.split('*').map(escapeRe).join("[a-z']*")}$`));
    else exact.add(e);
  }
  return (token) => {
    const t = normalizeToken(token);
    if (!t) return false;
    return exact.has(t) || patterns.some((p) => p.test(t));
  };
}

/**
 * Partial recognition results repeat earlier words and grow as speech goes on.
 * The matcher reports each blocked occurrence once per utterance, even if it
 * shows up in many consecutive results. Call reset() when the utterance ends.
 */
export class WordMatcher {
  private handled = new Map<string, number>();

  constructor(private isBlocked: (token: string) => boolean) {}

  setPredicate(isBlocked: (token: string) => boolean): void {
    this.isBlocked = isBlocked;
  }

  reset(): void {
    this.handled.clear();
  }

  /** Returns blocked words seen for the first time. Timing is copied from the matching entry. */
  process(words: RecWord[]): RecWord[] {
    const seen = new Map<string, number>();
    const fresh: RecWord[] = [];
    for (const w of words) {
      const key = normalizeToken(w.text);
      if (!key || !this.isBlocked(key)) continue;
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      if (n > (this.handled.get(key) ?? 0)) {
        this.handled.set(key, n);
        fresh.push({ ...w, text: key });
      }
    }
    return fresh;
  }
}
