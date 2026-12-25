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
 *
 * Cancelling holds whatever value the gain had, which can be partway through a
 * ramp, so unless a window covers `now` the events start by ramping back to full
 * volume. Without that, a rebuild during a ramp left the audio quiet until the
 * next mute.
 */
export function buildGainAutomation(windows: MuteWindow[], now: number, rampSec = 0.01): AutoEvent[] {
  const events: AutoEvent[] = [];
  const merged = mergeWindows(windows.filter((x) => x.to > now), rampSec * 2);
  const first = merged[0];
  if (!first || first.from > now + rampSec) events.push({ op: 'ramp', time: now + rampSec, value: 1 });
  for (const w of merged) {
    if (w.from <= now + rampSec) {
      events.push({ op: 'ramp', time: Math.min(now + rampSec, w.to), value: 0 });
    } else {
      events.push({ op: 'set', time: Math.max(now + rampSec, w.from - rampSec), value: 1 });
      events.push({ op: 'ramp', time: w.from, value: 0 });
    }
    events.push({ op: 'set', time: w.to, value: 0 });
    events.push({ op: 'ramp', time: w.to + rampSec, value: 1 });
  }
  return events;
}

/** The bleep's gain while a word is muted: about 20 dB below full scale, easy to hear without being loud. */
export const BLEEP_LEVEL = 0.1;

/** Events for the bleep's gain: the inverse of the mute, so it sounds exactly while the audio is silent. */
export function buildBleepAutomation(windows: MuteWindow[], now: number, rampSec = 0.01): AutoEvent[] {
  return buildGainAutomation(windows, now, rampSec).map((e) => ({ ...e, value: (1 - e.value) * BLEEP_LEVEL }));
}
