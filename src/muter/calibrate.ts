// Checks how subtitle timestamps line up with the audio actually heard. Pure.
import { normalizeToken } from './match';
import type { Cue } from '../prime/ttml';

export interface HeardWord {
  text: string;
  /** Media-clock seconds. */
  start: number;
}

/**
 * Find a cue inside the heard speech and return (audio time - subtitle time).
 * The first word must line up, since a cue's begin is its most reliable time, and at least
 * 3 words and 70% of the cue must match in place, so chatter cannot move the offset.
 */
export function matchOffset(cues: Cue[], heard: HeardWord[], searchSec = 45): number | null {
  if (heard.length < 3) return null;
  const hw = heard.map((w) => normalizeToken(w.text));
  const lo = heard[0]!.start - searchSec;
  const hi = heard[heard.length - 1]!.start + searchSec;
  let best: { score: number; n: number; offset: number } | null = null;
  for (const c of cues) {
    if (c.begin < lo || c.begin > hi) continue;
    const cw = c.text.split(/\s+/).map(normalizeToken).filter(Boolean);
    if (cw.length < 3) continue;
    for (let i = 0; i < hw.length; i++) {
      if (hw[i] !== cw[0]) continue;
      let hits = 0;
      // Allow one word of slip either way for inserted or dropped words.
      for (let k = 0; k < cw.length; k++) if (hw[i + k] === cw[k] || hw[i + k + 1] === cw[k] || (k > 0 && hw[i + k - 1] === cw[k])) hits++;
      const score = hits / cw.length;
      if (hits < 3 || score < 0.7) continue;
      const offset = heard[i]!.start - c.begin;
      const better = !best || hits > best.n || (hits === best.n && Math.abs(offset) < Math.abs(best.offset));
      if (better) best = { score, n: hits, offset };
    }
  }
  return best ? best.offset : null;
}

/** Short words turn up in any dialogue, so they say nothing about whether a file fits. */
const TELLING_LETTERS = 4;

/**
 * Whether the speech fits the subtitles showing at that moment. Much looser than matchOffset:
 * in a noisy scene the recognizer gets too few words right to match a whole line, but a couple
 * of longer words in the right place still show that the file is the right one.
 */
export function fitsCues(cues: Cue[], heard: HeardWord[], offset: number, slackSec = 1.5): boolean {
  const telling = heard.map((w) => ({ text: normalizeToken(w.text), at: w.start - offset })).filter((w) => w.text.length >= TELLING_LETTERS);
  if (!telling.length) return false;
  const lo = Math.min(...telling.map((w) => w.at)) - slackSec;
  const hi = Math.max(...telling.map((w) => w.at)) + slackSec;
  const near = cues.filter((c) => c.end >= lo && c.begin <= hi).map((c) => ({ begin: c.begin, end: c.end, words: new Set(c.text.split(/\s+/).map(normalizeToken)) }));
  const hits = new Set<string>();
  for (const w of telling) {
    if (near.some((c) => w.at >= c.begin - slackSec && w.at <= c.end + slackSec && c.words.has(w.text))) hits.add(w.text);
  }
  return hits.size >= 2 && hits.size / new Set(telling.map((w) => w.text)).size >= 0.2;
}

export interface OffsetEstimate {
  offset: number;
  matches: number;
  locked: boolean;
}

/**
 * Locks when 3 samples agree. The newest 3 win if they agree with each other, so an ad
 * break that shifts the timeline is picked up after three lines.
 */
export class OffsetEstimator {
  private samples: number[] = [];

  constructor(private tol = 0.4, private keep = 12) {}

  add(offset: number): void {
    this.samples.push(offset);
    if (this.samples.length > this.keep) this.samples.shift();
  }

  get estimate(): OffsetEstimate {
    const s = this.samples;
    if (!s.length) return { offset: 0, matches: 0, locked: false };
    const med = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!;
    const near = (c: number): number[] => s.filter((x) => Math.abs(x - c) <= this.tol);
    const recent = s.slice(-3);
    const rc = med(recent);
    const centre = recent.length === 3 && recent.every((x) => Math.abs(x - rc) <= this.tol) ? rc : med(s);
    const inliers = near(centre);
    const locked = inliers.length >= 3;
    return { offset: locked ? med(inliers) : 0, matches: inliers.length, locked };
  }
}

interface SubSet {
  id: string;
  cues: Cue[];
  est: OffsetEstimator;
  misses: number;
}

export type SyncState = 'none' | 'assumed' | 'locked' | 'failed';

/**
 * Holds the subtitle files seen on the page and decides which one is playing.
 * A page can load several (trailers, the next episode), so the one that matches
 * the heard speech wins; until then the newest is assumed to be right.
 */
export class SubtitleSync {
  private sets: SubSet[] = [];
  private active: SubSet | null = null;
  /** Lines read off the screen as they appear. Used when no file fits. */
  private screen: SubSet | null = null;
  /** A new title started before its file arrived, so the next file to arrive is taken as its own. */
  private takeNext = false;

  constructor(private maxSets = 6, private maxMisses = 8) {}

  add(id: string, cues: Cue[]): void {
    if (this.sets.some((s) => s.id === id)) return;
    const set: SubSet = { id, cues, est: new OffsetEstimator(), misses: 0 };
    this.sets.push(set);
    if (this.sets.length > this.maxSets) this.sets.splice(this.sets.findIndex((s) => s !== this.active), 1);
    // A confirmed file stays active until another one matches the audio.
    if (this.takeNext || !this.active || !this.active.est.estimate.locked || this.active.misses >= this.maxMisses) this.active = set;
    this.takeNext = false;
  }

  /**
   * The page started playing another title, such as the next episode. The active file belonged
   * to the old one, so the newest file that arrived after it takes over (a prefetched next
   * episode), or else the next file to arrive does. Matching speech still corrects a wrong guess.
   */
  newTitle(): void {
    const newer = this.sets.slice(this.active ? this.sets.indexOf(this.active) + 1 : 0);
    if (this.active) this.active.misses = this.maxMisses;
    const next = newer.at(-1);
    if (next) {
      this.active = next;
      next.misses = 0;
    }
    this.takeNext = !next;
    this.screen = null; // its lines were timed on the old title's clock
  }

  /** Add a line that has just appeared on screen. */
  addCaption(cue: Cue): void {
    this.screen ??= { id: 'screen', cues: [], est: new OffsetEstimator(), misses: 0 };
    const c = this.screen.cues;
    if (c.some((x) => x.text === cue.text && Math.abs(x.begin - cue.begin) < 3)) return;
    c.push(cue);
    if (c.length > 500) c.shift();
  }

  private ok(s: SubSet | null): s is SubSet {
    return s !== null && s.misses < this.maxMisses;
  }

  /** A file knows words ahead of time, so it is preferred as long as it fits the speech. */
  private get current(): SubSet | null {
    if (this.ok(this.active)) return this.active;
    if (this.ok(this.screen)) return this.screen;
    return this.active ?? this.screen;
  }

  get fromScreen(): boolean {
    return this.screen !== null && this.current === this.screen;
  }

  /** Feed one recognized utterance. Utterances under 4 words say nothing either way. */
  hear(words: HeardWord[]): void {
    if (words.length < 4) return;
    for (const s of this.screen ? [...this.sets, this.screen] : this.sets) {
      const o = matchOffset(s.cues, words);
      if (o !== null) s.est.add(o);
      if (o !== null || fitsCues(s.cues, words, s.est.estimate.offset)) s.misses = 0;
      else s.misses++;
    }
    // The file in use fits the speech after all, so the title did not change.
    if (this.active?.misses === 0) this.takeNext = false;
    if (this.active && this.active.misses >= 3) {
      const better = this.sets.find((s) => s !== this.active && s.misses === 0 && s.est.estimate.locked);
      if (better) this.active = better;
    }
  }

  clear(): void {
    this.sets = [];
    this.active = null;
    this.screen = null;
    this.takeNext = false;
  }

  get cues(): Cue[] {
    return this.current?.cues ?? [];
  }

  get estimate(): OffsetEstimate {
    return this.current?.est.estimate ?? { offset: 0, matches: 0, locked: false };
  }

  get state(): SyncState {
    const s = this.current;
    if (!s) return 'none';
    if (!this.ok(s)) return 'failed';
    return s.est.estimate.locked ? 'locked' : 'assumed';
  }
}
