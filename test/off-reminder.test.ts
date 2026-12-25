import { describe, expect, it } from 'vitest';
import { OffReminder, SETTLE_MS } from '../src/shared/off-reminder';

/** Calls update every 250 ms from `from` to `to` and returns what it reported. */
function run(r: OffReminder, playing: boolean, from: number, to: number): boolean[] {
  const out: boolean[] = [];
  for (let t = from; t < to; t += 250) {
    const v = r.update(playing, t);
    if (v !== null) out.push(v);
  }
  return out;
}

describe('OffReminder', () => {
  it('reports playback once, after it has lasted a moment', () => {
    const r = new OffReminder();
    expect(run(r, true, 10_000, 10_000 + SETTLE_MS)).toEqual([]);
    expect(run(r, true, 10_000 + SETTLE_MS, 20_000)).toEqual([true]);
  });
  it('says nothing on a page where nothing plays', () => {
    expect(run(new OffReminder(), false, 10_000, 20_000)).toEqual([]);
  });
  it('ignores a short stop such as a seek, and reports a longer one', () => {
    const r = new OffReminder();
    run(r, true, 10_000, 15_000);
    expect(run(r, false, 15_000, 15_000 + SETTLE_MS)).toEqual([]);
    expect(run(r, true, 15_000 + SETTLE_MS, 20_000)).toEqual([]);
    expect(run(r, false, 20_000, 25_000)).toEqual([false]);
  });
  it('reports again after a reset, but only if the video is still playing', () => {
    const r = new OffReminder();
    run(r, true, 10_000, 15_000);
    r.reset();
    expect(r.update(true, 15_000)).toBe(true);
    run(r, false, 15_250, 20_000);
    r.reset();
    expect(run(r, false, 20_000, 25_000)).toEqual([]);
  });
});
