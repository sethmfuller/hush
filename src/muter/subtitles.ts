// Where a blocked word falls inside a subtitle cue. Pure.
import { findBlocked, MAX_PHRASE_WORDS, normalizeToken, type Blocklist } from './match';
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

/** Earliest a window for a word starting at `start` may begin, given the cue it is in. */
function windowFrom(cue: Cue, start: number, marginSec: number, slackSec: number): number {
  if (cue.starts) return start - marginSec;
  // On-screen time usually outlasts the speech, so real words run ahead of the estimate,
  // more so late in the line. Start earlier in proportion.
  const early = LINGER_FRACTION * (start - cue.begin);
  return Math.max(start - marginSec - early, cue.begin - slackSec);
}

/** Latest a window for a word ending at `end` may stop, given the cue it is in. */
function windowTo(cue: Cue, end: number, marginSec: number, slackSec: number): number {
  return cue.starts ? end + marginSec : Math.min(end + marginSec, cue.end + slackSec);
}

const DEFAULT_SLACK_SEC = 0.25;

/**
 * Windows to mute for blocked words in one cue. The position inside the cue is only an
 * estimate, so each window is widened by `marginSec` and kept near the cue's own span.
 */
export function blockedWindows(cue: Cue, list: Blocklist, marginSec: number, slackSec = DEFAULT_SLACK_SEC): MediaWindow[] {
  const times = estimateWordTimes(cue);
  // A phrase is muted as one span, from its first word to its last.
  const spans: WordTime[] = findBlocked(times.map((t) => t.word), list).map(({ first, last }) => ({
    word: joinWords(times.slice(first, last + 1)),
    start: times[first]!.start,
    end: times[last]!.end,
  }));
  spans.push(...times.filter((t) => t.word === MASKED));
  spans.sort((a, b) => a.start - b.start);
  const out: MediaWindow[] = [];
  for (const w of spans) {
    const from = windowFrom(cue, w.start, marginSec, slackSec);
    const to = windowTo(cue, w.end, marginSec, slackSec);
    if (to > from) out.push({ word: w.word, from, to });
  }
  return out;
}

const joinWords = (times: WordTime[]): string => times.map((t) => t.word).filter(Boolean).join(' ');

/** Longest silence between two lines that a phrase is still assumed to run across. */
export const MAX_LINE_GAP_SEC = 1;

/**
 * Windows for phrases that start in `a` and end in `b`, the line after it. Each window runs
 * from the phrase's first word, placed within `a`, to its last, placed within `b`.
 */
export function splitPhraseWindows(a: Cue, b: Cue, list: Blocklist, marginSec: number, slackSec = DEFAULT_SLACK_SEC): MediaWindow[] {
  if (!list.phrases.length || b.begin <= a.begin || b.begin - a.end > MAX_LINE_GAP_SEC) return [];
  // A phrase that crosses the break has at most MAX_PHRASE_WORDS - 1 words on either side.
  const tail = estimateWordTimes(a).slice(1 - MAX_PHRASE_WORDS);
  const head = estimateWordTimes(b).slice(0, MAX_PHRASE_WORDS - 1);
  const times = [...tail, ...head];
  const out: MediaWindow[] = [];
  for (const { first, last } of findBlocked(times.map((t) => t.word), list)) {
    if (first >= tail.length || last < tail.length) continue;
    const from = windowFrom(a, times[first]!.start, marginSec, slackSec);
    const to = windowTo(b, times[last]!.end, marginSec, slackSec);
    if (to > from) out.push({ word: joinWords(times.slice(first, last + 1)), from, to });
  }
  return out;
}

export function buildMediaWindows(cues: Cue[], list: Blocklist, marginSec: number): MediaWindow[] {
  const sorted = [...cues].sort((x, y) => x.begin - y.begin);
  const out = sorted.flatMap((c) => blockedWindows(c, list, marginSec));
  for (let i = 1; i < sorted.length; i++) out.push(...splitPhraseWindows(sorted[i - 1]!, sorted[i]!, list, marginSec));
  return out.sort((x, y) => x.from - y.from);
}
