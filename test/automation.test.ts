import { describe, expect, it } from 'vitest';
import { BLEEP_LEVEL, buildBleepAutomation, buildGainAutomation } from '../src/muter/automation';

describe('buildGainAutomation', () => {
  it('schedules ramp down at the start and ramp up after the end for a future window', () => {
    const ev = buildGainAutomation([{ from: 10, to: 11 }], 5, 0.01);
    expect(ev).toEqual([
      { op: 'ramp', time: 5.01, value: 1 },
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

  it('drops windows that are over, and returns to full volume', () => {
    const up = [{ op: 'ramp', time: 5.01, value: 1 }];
    expect(buildGainAutomation([{ from: 1, to: 2 }], 5, 0.01)).toEqual(up);
    expect(buildGainAutomation([], 5, 0.01)).toEqual(up);
  });

  it('returns to full volume when rebuilt partway through the ramp up after a window', () => {
    // The gain is held wherever the ramp had got to, so it must be ramped up again.
    const ev = buildGainAutomation([{ from: 4, to: 5 }], 5.004, 0.01);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ op: 'ramp', value: 1 });
    expect(ev[0]?.time).toBeCloseTo(5.014);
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

describe('buildBleepAutomation', () => {
  const windows = [{ from: 4, to: 6 }, { from: 10, to: 11 }];

  it('sounds exactly while the audio is muted', () => {
    const mute = buildGainAutomation(windows, 5);
    const bleep = buildBleepAutomation(windows, 5);
    expect(bleep.map(({ op, time }) => ({ op, time }))).toEqual(mute.map(({ op, time }) => ({ op, time })));
    expect(bleep.map((e) => e.value)).toEqual(mute.map((e) => (e.value === 0 ? BLEEP_LEVEL : 0)));
  });

  it('ramps back to silence when no window is left', () => {
    expect(buildBleepAutomation([], 5, 0.01)).toEqual([{ op: 'ramp', time: 5.01, value: 0 }]);
  });
});
