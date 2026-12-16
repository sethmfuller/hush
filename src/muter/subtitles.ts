// Where a blocked word falls inside a subtitle cue. Pure.
import { findBlocked, normalizeToken, type Blocklist } from './match';
import type { Cue } from '../prime/ttml';

export interface MediaWindow {
  word: string;
  /** Media-clock seconds (video.currentTime scale), before any sync offset. */
  from: number;
  to: number;
}

/** Stands for a word the captions censor. It is always muted, since the real word is unknown. */
export const MASKED = '[__]';
const MASKED_LETTERS = 5;
const letterCount = (raw: string): number => (raw.includes(MASKED) ? MASKED_LETTERS : raw.replace(/[^\p{L}\p{N}]/gu, '').length);
const wordOf = (raw: string): string => (raw.includes(MASKED) ? MASKED : normalizeToken(raw));

const PAUSE: Record<string, number> = { ',': 2, ';': 3, ':': 3, '.': 4, '!': 4, '?': 4, '…': 4, '—': 3, '-': 0 };

/** Slowest speech assumed, in seconds per weight unit (normal speech is about 0.06). */
const MAX_SEC_PER_UNIT = 0.1;

/** How far ahead of the estimate a word can be, as a fraction of its position in the line. */
const LINGER_FRACTION = 0.2;

interface Tok {
  raw: string;
  weight: number;
}

/** Relative speaking time of each token: letters, plus a pause after punctuation. */
function tokens(text: string): Tok[] {
  return text
    .replace(/^[-–—]\s*/, '')
    // "heck—no" and "darn...it" are two spoken words.
    .replace(/(-+|[–—…]|\.{2,})(?=[\p{L}\p{N}])/gu, '$1 ')
    .split(/\s+/)
    .filter(Boolean)
    .map((raw) => {
      const letters = letterCount(raw);
      const last = raw.slice(-1);
      return { raw, weight: Math.max(2, letters) + 1 + (PAUSE[last] ?? 0) };
    });
}

export interface WordTime {
  word: string;
  start: number;
  end: number;
}

/** Longest a word is assumed to last when the next one starts much later. */
const maxWordSec = (raw: string): number => Math.max(0.4, letterCount(raw) * MAX_SEC_PER_UNIT);

/** Use the file's word times, or spread the cue's duration over its words in proportion to their weights. */
export function estimateWordTimes(cue: Cue): WordTime[] {
  const { starts } = cue;
  if (starts) {
    return cue.text.split(' ').map((raw, i) => {
      const start = starts[i]!;
      return { word: wordOf(raw), start, end: Math.min(Math.max(starts[i + 1] ?? cue.end, start + 0.1), start + maxWordSec(raw)) };
    });
  }
  const toks = tokens(cue.text);
  const total = toks.reduce((s, t) => s + t.weight, 0);
  if (!total) return [];
  // Lines often stay on screen after the speech ends, so cap the assumed speaking time.
  const dur = Math.min(cue.end - cue.begin, total * MAX_SEC_PER_UNIT);
  let acc = 0;
  return toks.map((t) => {
    const start = cue.begin + (acc / total) * dur;
    acc += t.weight;
    // The pause weight belongs after the word, so the spoken part is shorter than its slot.
    const letters = Math.max(2, letterCount(t.raw));
    const end = start + (t.weight / total) * dur * Math.min(1, letters / t.weight + 0.15);
    return { word: wordOf(t.raw), start, end };
  });
}

/**
 * Windows to mute for blocked words in one cue. The position inside the cue is only an
 * estimate, so each window is widened by `marginSec` and kept near the cue's own span.
 */
export function blockedWindows(cue: Cue, list: Blocklist, marginSec: number, slackSec = 0.25): MediaWindow[] {
  const times = estimateWordTimes(cue);
  // A phrase is muted as one span, from its first word to its last.
  const spans: WordTime[] = findBlocked(times.map((t) => t.word), list).map(({ first, last }) => ({
    word: times.slice(first, last + 1).map((t) => t.word).filter(Boolean).join(' '),
    start: times[first]!.start,
    end: times[last]!.end,
  }));
  spans.push(...times.filter((t) => t.word === MASKED));
  spans.sort((a, b) => a.start - b.start);
  const out: MediaWindow[] = [];
  for (const w of spans) {
    if (cue.starts) {
      out.push({ word: w.word, from: w.start - marginSec, to: w.end + marginSec });
      continue;
    }
    // On-screen time usually outlasts the speech, so real words run ahead of the estimate,
    // more so late in the line. Start earlier in proportion.
    const early = LINGER_FRACTION * (w.start - cue.begin);
    const from = Math.max(w.start - marginSec - early, cue.begin - slackSec);
    const to = Math.min(w.end + marginSec, cue.end + slackSec);
    if (to > from) out.push({ word: w.word, from, to });
  }
  return out;
}

export function buildMediaWindows(cues: Cue[], list: Blocklist, marginSec: number): MediaWindow[] {
  return cues.flatMap((c) => blockedWindows(c, list, marginSec));
}
