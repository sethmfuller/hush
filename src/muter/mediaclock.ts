// Maps media-clock windows onto the AudioContext timeline. Pure.
import type { MediaWindow } from './subtitles';
import type { MuteWindow } from './plan';

export interface ClockSample {
  /** video.currentTime when the sample was taken. */
  mediaTime: number;
  /** AudioContext time of that same instant. */
  ctxTime: number;
  rate: number;
  paused: boolean;
}

/** AudioContext time at which media time `m` passes the capture point. */
export const mediaToCtx = (m: number, s: ClockSample): number => s.ctxTime + (m - s.mediaTime) / s.rate;

/** Media time at AudioContext time `t`. */
export const ctxToMedia = (t: number, s: ClockSample): number => s.mediaTime + (t - s.ctxTime) * s.rate;

/** Media time now, or null while there is no clock or it is paused. */
export const mediaPosition = (s: ClockSample | null, ctxNow: number): number | null => (s && !s.paused ? ctxToMedia(ctxNow, s) : null);

/** Media time being heard now, `delaySec` behind the capture, or null without a clock. While paused, where it paused. */
export function heardMediaTime(s: ClockSample | null, ctxNow: number, delaySec: number): number | null {
  if (!s) return null;
  return s.paused ? s.mediaTime : Math.max(0, ctxToMedia(ctxNow - delaySec, s));
}

/**
 * Mute windows (ctx time, as seen at the GainNode: add `delaySec`) for subtitle-predicted words
 * that fall within the next `horizonSec`. `offsetSec` is how much later than the subtitle's
 * timestamps the audio really plays. Nothing is planned while paused.
 */
export function planFromMedia(
  windows: MediaWindow[],
  s: ClockSample,
  offsetSec: number,
  now: number,
  horizonSec: number,
  delaySec: number,
): MuteWindow[] {
  if (s.paused || s.rate <= 0) return [];
  const out: MuteWindow[] = [];
  for (const w of windows) {
    const from = mediaToCtx(w.from + offsetSec, s) + delaySec;
    const to = mediaToCtx(w.to + offsetSec, s) + delaySec;
    if (to > now && from < now + horizonSec) out.push({ from, to });
  }
  return out;
}

/** Turn a sample taken at wall-clock `epochMs` in another context into an AudioContext-time sample. */
export function toCtxSample(
  media: { mediaTime: number; epochMs: number; rate: number; paused: boolean },
  ctxNow: number,
  epochNowMs: number,
): ClockSample {
  return { mediaTime: media.mediaTime, ctxTime: ctxNow + (media.epochMs - epochNowMs) / 1000, rate: media.rate, paused: media.paused };
}
