// Turns mute windows into GainNode automation events. Pure.
import { mergeWindows, type MuteWindow } from './plan';

export interface AutoEvent {
  op: 'set' | 'ramp';
  time: number;
  value: number;
}

/**
 * Events to apply after cancelling automation at `now` (hold the current value).
 * Short linear ramps avoid clicks. Windows already over are dropped; a window
 * that has already begun ramps down immediately.
 */
export function buildGainAutomation(windows: MuteWindow[], now: number, rampSec = 0.01): AutoEvent[] {
  const events: AutoEvent[] = [];
  for (const w of mergeWindows(windows.filter((x) => x.to > now), rampSec * 2)) {
    if (w.from <= now + rampSec) {
      events.push({ op: 'ramp', time: Math.min(now + rampSec, w.to), value: 0 });
    } else {
      events.push({ op: 'set', time: Math.max(now, w.from - rampSec), value: 1 });
      events.push({ op: 'ramp', time: w.from, value: 0 });
    }
    events.push({ op: 'set', time: w.to, value: 0 });
    events.push({ op: 'ramp', time: w.to + rampSec, value: 1 });
  }
  return events;
}
