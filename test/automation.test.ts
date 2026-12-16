import { describe, expect, it } from 'vitest';
import { buildGainAutomation } from '../src/muter/automation';

describe('buildGainAutomation', () => {
  it('schedules ramp down at the start and ramp up after the end for a future window', () => {
    const ev = buildGainAutomation([{ from: 10, to: 11 }], 5, 0.01);
    expect(ev).toEqual([
      { op: 'set', time: 9.99, value: 1 },
      { op: 'ramp', time: 10, value: 0 },
      { op: 'set', time: 11, value: 0 },
      { op: 'ramp', time: 11.01, value: 1 },
    ]);
  });

  it('ramps down immediately when the window has already started', () => {
    const ev = buildGainAutomation([{ from: 4, to: 6 }], 5, 0.01);
    expect(ev[0]).toEqual({ op: 'ramp', time: 5.01, value: 0 });
    expect(ev.at(-1)).toEqual({ op: 'ramp', time: 6.01, value: 1 });
  });

  it('drops windows that are over', () => {
    expect(buildGainAutomation([{ from: 1, to: 2 }], 5)).toEqual([]);
    expect(buildGainAutomation([], 5)).toEqual([]);
  });

  it('merges windows too close for the ramps to fit', () => {
    const ev = buildGainAutomation([{ from: 10, to: 11 }, { from: 11.005, to: 12 }], 5, 0.01);
    expect(ev.filter((e) => e.op === 'ramp' && e.value === 0)).toHaveLength(1);
    expect(ev.at(-1)).toEqual({ op: 'ramp', time: 12.01, value: 1 });
  });

  it('keeps separate windows separate and events in time order', () => {
    const ev = buildGainAutomation([{ from: 20, to: 21 }, { from: 10, to: 11 }], 5, 0.01);
    const times = ev.map((e) => e.time);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(ev.filter((e) => e.op === 'ramp' && e.value === 0)).toHaveLength(2);
  });

  it('never schedules an event in the past', () => {
    const now = 5;
    for (const e of buildGainAutomation([{ from: 5.001, to: 5.5 }, { from: 7, to: 8 }], now)) {
      expect(e.time).toBeGreaterThanOrEqual(now);
    }
  });
});
