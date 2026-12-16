import type { Settings } from './settings';
import type { Cue } from '../prime/ttml';

/** Sent by the Prime Video content script, relayed to the offscreen document for the captured tab. */
type SubtitlePayload =
  | { type: 'subs'; id: string; cues: Cue[] }
  | { type: 'subs-note'; text: string }
  | { type: 'clock'; mediaTime: number; epochMs: number; rate: number; paused: boolean };

// Messages passed over chrome.runtime between the service worker,
// the offscreen document and the meter window. `target` routes them.

export type ToOffscreen =
  | ({ target: 'offscreen' } & SubtitlePayload)
  | { target: 'offscreen'; type: 'start'; streamId: string; tabTitle: string; settings: Settings }
  | { target: 'offscreen'; type: 'settings'; settings: Settings }
  | { target: 'offscreen'; type: 'stop' }
  | { target: 'offscreen'; type: 'hello' }; // meter asks for a state replay

export interface CaptureInfo {
  sampleRate: number;
  baseLatency: number;
  outputLatency: number;
  channelCount: number | undefined;
  trackLabel: string;
  tabTitle: string;
}

export type ToMeter =
  | { target: 'meter'; type: 'info'; info: CaptureInfo }
  | {
      target: 'meter';
      type: 'level';
      rms: number; // linear 0..1
      peak: number; // linear 0..1
      /** Peak of what is actually played, after delay and muting. */
      outPeak: number;
      /** ms the signal has been exactly 0.0 (digital silence). */
      zeroRunMs: number;
      ctxState: AudioContextState;
      /** A mute window is active right now. */
      muting: boolean;
    }
  | { target: 'meter'; type: 'status'; text: string }
  | { target: 'meter'; type: 'subs-status'; text: string }
  | { target: 'meter'; type: 'muted'; word: string; late: boolean; timed: boolean; source: 'live' | 'subtitles'; windowMs: number }
  | { target: 'meter'; type: 'error'; message: string }
  | { target: 'meter'; type: 'ended' };

export type ToBackground = { target: 'background'; type: 'stop' } | ({ target: 'background' } & SubtitlePayload);

export type ToContent = { target: 'content'; type: 'resend' };

export type Message = ToOffscreen | ToMeter | ToBackground | ToContent;
