import { describe, expect, it } from 'vitest';
import { mediaToCtx, planFromMedia, toCtxSample, type ClockSample } from '../src/muter/mediaclock';

const s: ClockSample = { mediaTime: 60, ctxTime: 10, rate: 1, paused: false };
const win = (from: number, to: number) => ({ word: 'x', from, to });

describe('mediaToCtx', () => {
  it('maps media time to context time and respects playback rate', () => {
    expect(mediaToCtx(62, s)).toBe(12);
    expect(mediaToCtx(62, { ...s, rate: 2 })).toBe(11);
  });
});

describe('planFromMedia', () => {
  it('plans windows inside the horizon, with offset and delay applied', () => {
    expect(planFromMedia([win(63, 64)], s, 0, 10, 8, 0)).toEqual([{ from: 13, to: 14 }]);
    expect(planFromMedia([win(63, 64)], s, 0.5, 10, 8, 1)).toEqual([{ from: 14.5, to: 15.5 }]);
  });
  it('skips past windows and ones beyond the horizon', () => {
    expect(planFromMedia([win(50, 51), win(90, 91)], s, 0, 10, 8, 0)).toEqual([]);
  });
  it('keeps a window already under way', () => {
    expect(planFromMedia([win(59, 61)], s, 0, 10, 8, 0)).toEqual([{ from: 9, to: 11 }]);
  });
  it('plans nothing while paused', () => {
    expect(planFromMedia([win(61, 62)], { ...s, paused: true }, 0, 10, 8, 0)).toEqual([]);
  });
});

describe('toCtxSample', () => {
  it('moves a sample taken 200 ms ago back on the context clock', () => {
    const r = toCtxSample({ mediaTime: 5, epochMs: 1000, rate: 1, paused: false }, 3, 1200);
    expect(r.ctxTime).toBeCloseTo(2.8, 6);
    expect(r.mediaTime).toBe(5);
  });
});
