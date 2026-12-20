// Finds blocked words heard in subtitle mode that no planned window covered. Pure.
import { findBlocked, type Blocklist } from './match';
import { mergeWindows } from './plan';
import { estimateWordTimes, MASKED, type MediaWindow } from './subtitles';
import type { Cue } from '../prime/ttml';

/** A blocked word or phrase the recognizer heard, its words joined by spaces as WordMatcher gives them. */
export interface HeardBlocked {
  text: string;
  /** Media seconds with the sync offset removed, the same scale as cues and MediaWindows. */
  start: number;
  end: number;
}

export interface Leak {
  /** Where the word started, on the file's scale (sync offset removed). */
  at: number;
  /** Whether a subtitle line near that moment holds the word, or a word the captions censor. */
  inFile: boolean;
  /**
   * The window for that word closest to covering it, when the file holds it: how much later it
   * would have had to end (`early`) or how much sooner it would have had to start (`late`).
   */
  nearest?: { side: 'early' | 'late'; sec: number };
}

/**
 * Recognizer word times are estimates (see sherpa-words.ts), so this much of the word at either
 * end may lie outside a window before it counts as a leak.
 */
export const TIMING_TOLERANCE_SEC = 0.15;

/** How far from the heard word a subtitle line may be and still count as holding it. */
const CUE_NEAR_SEC = 2;

/** How far a window may be from the word and still be named as the one meant for it. */
const WINDOW_NEAR_SEC = 5;

/** The part of the word that must be muted: its span less the tolerance, or its midpoint if it is shorter. */
function core(w: HeardBlocked): { from: number; to: number } {
  const from = w.start + TIMING_TOLERANCE_SEC;
  const to = w.end - TIMING_TOLERANCE_SEC;
  if (from <= to) return { from, to };
  const mid = (w.start + w.end) / 2;
  return { from: mid, to: mid };
}

/** Words of the lines near `w`, in order, so a phrase split across two lines is found too. */
function inFile(w: HeardBlocked, cues: Cue[], list: Blocklist): boolean {
  const words = cues
    .filter((c) => c.end >= w.start - CUE_NEAR_SEC && c.begin <= w.end + CUE_NEAR_SEC)
    .sort((a, b) => a.begin - b.begin)
    .flatMap((c) => estimateWordTimes(c).map((t) => t.word));
  if (words.includes(MASKED)) return true;
  return findBlocked(words, list).some(({ first, last }) => words.slice(first, last + 1).filter(Boolean).join(' ') === w.text);
}

function nearestWindow(w: HeardBlocked, windows: MediaWindow[]): Leak['nearest'] {
  const c = core(w);
  let best: Leak['nearest'];
  for (const win of windows) {
    if (win.word !== w.text && win.word !== MASKED) continue;
    if (win.to < w.start - WINDOW_NEAR_SEC || win.from > w.end + WINDOW_NEAR_SEC) continue;
    // A window that misses both ends is longer than neither side alone says; name the larger miss.
    const early = c.to - win.to;
    const late = win.from - c.from;
    const miss: NonNullable<Leak['nearest']> = early >= late ? { side: 'early', sec: early } : { side: 'late', sec: late };
    if (miss.sec > 0 && (!best || miss.sec < best.sec)) best = miss;
  }
  return best;
}

/** Heard blocked words that no window covers. `list` is the blocklist the windows were built from. */
export function findLeaks(heard: HeardBlocked[], windows: MediaWindow[], cues: Cue[], list: Blocklist): Leak[] {
  const merged = mergeWindows(windows);
  const leaks: Leak[] = [];
  for (const w of heard) {
    const c = core(w);
    if (merged.some((m) => m.from <= c.from && m.to >= c.to)) continue;
    const found = inFile(w, cues, list);
    const leak: Leak = { at: w.start, inFile: found };
    if (found) {
      const nearest = nearestWindow(w, windows);
      if (nearest) leak.nearest = nearest;
    }
    leaks.push(leak);
  }
  return leaks;
}

/**
 * A diagnostics line for a leak. It never names the word, since diagnostics promise to hold none.
 * `offsetSec` is the sync offset, added back so the time matches the video's own clock.
 */
export function formatLeak(leak: Leak, offsetSec: number): string {
  const at = `possible leak at media ${(leak.at + offsetSec).toFixed(1)} s`;
  if (!leak.inFile) return `${at} (in file: no)`;
  if (!leak.nearest) return `${at} (in file: yes, no window near)`;
  const { side, sec } = leak.nearest;
  return `${at} (in file: yes, nearest window ${side === 'early' ? 'ends' : 'starts'} ${sec.toFixed(1)} s ${side})`;
}
