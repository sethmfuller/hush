import { describe, expect, it } from 'vitest';
import { ctxToMedia, heardMediaTime, mediaPosition, mediaToCtx, planFromMedia, toCtxSample, type ClockSample } from '../src/muter/mediaclock';

const s: ClockSample = { mediaTime: 60, ctxTime: 10, rate: 1, paused: false };
const win = (from: number, to: number) => ({ word: 'x', from, to });

describe('mediaToCtx', () => {
  it('maps media time to context time and respects playback rate', () => {
    expect(mediaToCtx(62, s)).toBe(12);
    expect(mediaToCtx(62, { ...s, rate: 2 })).toBe(11);
  });
});

describe('heardMediaTime', () => {
  it('is behind the capture by the delay, in media seconds', () => {
    expect(heardMediaTime(s, 12, 0)).toBe(62);
    expect(heardMediaTime(s, 12, 1.5)).toBe(60.5);
    expect(heardMediaTime({ ...s, rate: 2 }, 12, 1.5)).toBe(61);
  });
  it('stays put while paused, and is unknown without a clock', () => {
    expect(heardMediaTime({ ...s, paused: true }, 99, 1.5)).toBe(60);
    expect(heardMediaTime(null, 12, 0)).toBeNull();
  });
});

describe('ctxToMedia', () => {
  it('is the inverse of mediaToCtx', () => {
    expect(ctxToMedia(12, s)).toBe(62);
    expect(ctxToMedia(mediaToCtx(62, { ...s, rate: 2 }), { ...s, rate: 2 })).toBe(62);
  });
});

describe('mediaPosition', () => {
  it('is null without a clock or while paused', () => {
    expect(mediaPosition(null, 12)).toBeNull();
    expect(mediaPosition({ ...s, paused: true }, 12)).toBeNull();
  });
  it('advances from the sample at the playback rate', () => {
    expect(mediaPosition(s, 12)).toBe(62);
    expect(mediaPosition({ ...s, rate: 1.5 }, 12)).toBe(63);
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
