import { describe, expect, it } from 'vitest';
import { mergeWindows, planMuteWindow, unclippedMuteWindow, wordDurationEstimate, type PlanConfig } from '../src/muter/plan';

const cfg: PlanConfig = { delaySec: 1.5, padSec: 0.1, timedSlackSec: 0, latencyMinSec: 0.2, latencyMaxSec: 0.9 };

describe('wordDurationEstimate', () => {
  it('grows with length and is clamped', () => {
    expect(wordDurationEstimate('a')).toBe(0.25);
    expect(wordDurationEstimate('darn')).toBeCloseTo(0.38, 5);
    expect(wordDurationEstimate('x'.repeat(50))).toBe(0.8);
  });
  it('adds up the words of a phrase', () => {
    expect(wordDurationEstimate('darn darn')).toBeCloseTo(0.76, 5);
    expect(wordDurationEstimate('')).toBe(0.25);
  });
});

describe('planMuteWindow, timed words', () => {
  it('shifts capture-clock times by the delay and pads both sides', () => {
    const w = planMuteWindow({ text: 'darn', start: 10, end: 10.4 }, 10.8, cfg)!;
    expect(w.from).toBeCloseTo(11.4, 5);
    expect(w.to).toBeCloseTo(12.0, 5);
    expect(w.late).toBe(false);
    expect(w.lateSec).toBe(0);
  });

  it('clamps a start in the past to now and flags it late', () => {
    const w = planMuteWindow({ text: 'darn', start: 10, end: 10.4 }, 11.7, cfg)!;
    expect(w.from).toBe(11.7);
    expect(w.to).toBeCloseTo(12.0, 5);
    expect(w.late).toBe(true);
    // The unclipped window started at 10 + 1.5 - 0.1 = 11.4.
    expect(w.lateSec).toBeCloseTo(0.3, 5);
  });

  it('is not late when the window starts exactly now', () => {
    const w = planMuteWindow({ text: 'darn', start: 10, end: 10.4 }, 11.4, cfg)!;
    expect(w.late).toBe(false);
    expect(w.lateSec).toBe(0);
  });

  it('returns null when the whole window is already past', () => {
    expect(planMuteWindow({ text: 'darn', start: 10, end: 10.4 }, 12.5, cfg)).toBeNull();
  });

  it('adds the timing slack to both sides', () => {
    const w = planMuteWindow({ text: 'darn', start: 10, end: 10.4 }, 10.8, { ...cfg, timedSlackSec: 0.15 })!;
    expect(w.from).toBeCloseTo(11.25, 5);
    expect(w.to).toBeCloseTo(12.15, 5);
  });
});

describe('planMuteWindow, untimed (partial) words', () => {
  it('covers the earliest possible start to the latest possible end', () => {
    const now = 100;
    const dur = wordDurationEstimate('darn'); // 0.38
    const w = planMuteWindow({ text: 'darn' }, now, cfg)!;
    expect(w.from).toBeCloseTo(now - 0.9 - dur + 1.5 - 0.1, 5);
    expect(w.to).toBeCloseTo(now - 0.2 + 1.5 + 0.1, 5);
    expect(w.late).toBe(false);
  });

  it('flags late when the delay is too small for the assumed latency', () => {
    const w = planMuteWindow({ text: 'darn' }, 100, { ...cfg, delaySec: 0.5 })!;
    expect(w.late).toBe(true);
    expect(w.from).toBe(100);
    expect(w.lateSec).toBeCloseTo(0.9 + wordDurationEstimate('darn') - 0.5 + 0.1, 5);
  });

  it('is skipped when delay is smaller than latency and nothing is left to mute', () => {
    expect(planMuteWindow({ text: 'darn' }, 100, { ...cfg, delaySec: 0, padSec: 0 })).toBeNull();
  });

  it('a larger delay moves the window later', () => {
    const a = planMuteWindow({ text: 'darn' }, 100, cfg)!;
    const b = planMuteWindow({ text: 'darn' }, 100, { ...cfg, delaySec: 2 })!;
    expect(b.from - a.from).toBeCloseTo(0.5, 5);
  });
});

describe('unclippedMuteWindow', () => {
  it('keeps a start in the past, for a window planMuteWindow would clip', () => {
    const w = unclippedMuteWindow({ text: 'darn', start: 10, end: 10.4 }, 11.7, cfg);
    expect(w.from).toBeCloseTo(11.4, 5);
    expect(w.to).toBeCloseTo(12.0, 5);
  });

  it('gives how late a window that is wholly past would have been', () => {
    const now = 12.5;
    expect(planMuteWindow({ text: 'darn', start: 10, end: 10.4 }, now, cfg)).toBeNull();
    expect(now - unclippedMuteWindow({ text: 'darn', start: 10, end: 10.4 }, now, cfg).from).toBeCloseTo(1.1, 5);
  });
});

describe('mergeWindows', () => {
  it('merges overlapping windows and sorts them', () => {
    expect(mergeWindows([{ from: 5, to: 6 }, { from: 1, to: 2 }, { from: 1.5, to: 3 }])).toEqual([
      { from: 1, to: 3 },
      { from: 5, to: 6 },
    ]);
  });
  it('merges windows closer than the gap', () => {
    expect(mergeWindows([{ from: 1, to: 2 }, { from: 2.01, to: 3 }], 0.02)).toEqual([{ from: 1, to: 3 }]);
    expect(mergeWindows([{ from: 1, to: 2 }, { from: 2.5, to: 3 }], 0.02)).toHaveLength(2);
  });
  it('does not mutate its input and handles empty', () => {
    const input = [{ from: 3, to: 4 }, { from: 1, to: 2 }];
    mergeWindows(input);
    expect(input[0]).toEqual({ from: 3, to: 4 });
    expect(mergeWindows([])).toEqual([]);
  });
});
