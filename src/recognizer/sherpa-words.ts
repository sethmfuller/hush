// Pure helpers for the sherpa-onnx recognizer: the hotword list and timed words.
import type { RecWord } from '../muter/match';

/** The part of sherpa-onnx's result JSON that is used. */
export interface SherpaResult {
  text: string;
  /** Word pieces; a leading space starts a new word. */
  tokens: string[];
  /** When each piece was emitted, in seconds from `start_time`. */
  timestamps: number[];
  /** Start of the current segment (since the last endpoint), in seconds from the start of the stream. */
  start_time: number;
}

/**
 * The model emits a word's last piece just after the word ends: 0.04 to 0.25 s after it
 * (5th to 95th percentile, measured on synthetic speech with and without music). Words
 * are placed to end this long before that piece, the median.
 */
export const LAST_PIECE_LAG_SEC = 0.15;

/**
 * The model emits a word's first piece some time after the word starts: 0.20 to 0.50 s after it
 * (5th to 95th percentile, measured on film audio, speech over music and effects, against
 * forced-aligned word times), for words of one piece or several. Words are placed to start this
 * long before that piece, the median. That is closer than a length guessed from the letters: in
 * the same measurement it left 0.5% of word starts outside their mute window instead of 1.6%,
 * with the worst miss 50 ms instead of 333 ms, and windows began on average 0.11 s nearer the word.
 */
export const FIRST_PIECE_LAG_SEC = 0.33;

/**
 * Words and phrases to boost, in sherpa-onnx's per-stream format: separated by `/`, in
 * capitals like the model's vocabulary. A `*` wildcard is dropped, so its stem is boosted.
 * Characters the model cannot output are removed.
 */
export function hotwords(entries: string[]): string {
  const out = new Set<string>();
  for (const e of entries) {
    const w = e
      .toUpperCase()
      .replace(/[^A-Z' ]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (/[A-Z]/.test(w)) out.add(w);
  }
  return [...out].join('/');
}

/** Words of a result, lower-cased, timed on the capture clock. `streamStart` is the capture time of the stream's first sample. */
export function resultWords(r: SherpaResult, streamStart: number): RecWord[] {
  const words: { text: string; first: number; last: number }[] = [];
  r.tokens.forEach((piece, i) => {
    const t = r.timestamps[i] ?? 0;
    const prev = words[words.length - 1];
    if (piece.startsWith(' ') || !prev) words.push({ text: piece.trim(), first: t, last: t });
    else {
      prev.text += piece;
      prev.last = t;
    }
  });
  const base = streamStart + r.start_time;
  return words
    .filter((w) => w.text)
    // The first lag is the longer, so even a one-piece word starts before it ends.
    .map((w) => ({ text: w.text.toLowerCase(), start: base + w.first - FIRST_PIECE_LAG_SEC, end: base + w.last - LAST_PIECE_LAG_SEC }));
}
