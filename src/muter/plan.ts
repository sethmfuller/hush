// Mute planning: pure functions. All times are AudioContext seconds.
// The delayed (audible) copy of a sample captured at time t reaches the
// GainNode at t + delay, so gain automation uses capture time + delay.
import type { RecWord } from './match';

export interface MuteWindow {
  from: number;
  to: number;
}

export interface PlanConfig {
  delaySec: number;
  /** Extra mute before and after each word. */
  padSec: number;
  /** Untimed (partial) results: the word ended between latencyMin and latencyMax seconds ago. Measured on Vosk: ~0.2 to 0.9 s. */
  latencyMinSec: number;
  latencyMaxSec: number;
}

export const DEFAULT_PLAN: Omit<PlanConfig, 'delaySec' | 'padSec'> = { latencyMinSec: 0.2, latencyMaxSec: 0.9 };

/** Rough spoken length of a word, or of a phrase's words added up, from their letter counts. */
export function wordDurationEstimate(text: string): number {
  const words = text.split(' ').filter(Boolean);
  return words.reduce((sum, w) => sum + Math.min(0.8, Math.max(0.25, 0.12 + 0.065 * w.length)), 0) || 0.25;
}

export interface PlannedWindow extends MuteWindow {
  /** The window had to be shortened because it would have started in the past. The delay is too small for this word. */
  late: boolean;
}

/** Returns null when the whole window is already in the past. */
export function planMuteWindow(word: RecWord, now: number, cfg: PlanConfig): PlannedWindow | null {
  let from: number;
  let to: number;
  if (word.start !== undefined && word.end !== undefined) {
    from = word.start + cfg.delaySec - cfg.padSec;
    to = word.end + cfg.delaySec + cfg.padSec;
  } else {
    const dur = wordDurationEstimate(word.text);
    from = now - cfg.latencyMaxSec - dur + cfg.delaySec - cfg.padSec;
    to = now - cfg.latencyMinSec + cfg.delaySec + cfg.padSec;
  }
  if (to <= now) return null;
  const late = from < now;
  return { from: Math.max(from, now), to, late };
}

/** Sort and merge windows that overlap or sit closer than `gap` seconds. */
export function mergeWindows(windows: MuteWindow[], gap = 0): MuteWindow[] {
  const sorted = windows.map((w) => ({ ...w })).sort((a, b) => a.from - b.from);
  const out: MuteWindow[] = [];
  for (const w of sorted) {
    const last = out[out.length - 1];
    if (last && w.from <= last.to + gap) last.to = Math.max(last.to, w.to);
    else out.push(w);
  }
  return out;
}
