import type { Settings } from './settings';
import type { Cue } from '../prime/ttml';

/** Sent by the Prime Video content script, relayed to the offscreen document for the captured tab. */
type SubtitlePayload =
  | { type: 'subs'; id: string; cues: Cue[] }
  | { type: 'caption'; text: string; mediaTime: number } // new text in the on-screen captions
  | { type: 'subs-note'; text: string }
  | { type: 'clock'; mediaTime: number; epochMs: number; rate: number; paused: boolean };

// Messages passed over chrome.runtime between the service worker,
// the offscreen document and the UI. `target` routes them. 'meter' means every open
// UI page: the toolbar popup and the full window.

export type ToOffscreen =
  | ({ target: 'offscreen' } & SubtitlePayload)
  | { target: 'offscreen'; type: 'start'; streamId: string; tabTitle: string; settings: Settings }
  | { target: 'offscreen'; type: 'settings'; settings: Settings }
  | { target: 'offscreen'; type: 'stop' }
  | { target: 'offscreen'; type: 'hello' }; // a UI page opened and asks for a snapshot

export interface CaptureInfo {
  sampleRate: number;
  baseLatency: number;
  outputLatency: number;
  channelCount: number | undefined;
  trackLabel: string;
  tabTitle: string;
}

export interface MutedWord {
  word: string;
  late: boolean;
  timed: boolean;
  source: 'live' | 'subtitles';
  windowMs: number;
  /** Epoch ms when the mute started to play. */
  at: number;
}

export interface SubsStatus {
  /** How words are being muted right now: from subtitle timing, or live recognition with delayed audio. */
  mode: 'subtitles' | 'delay' | 'off';
  /** The audio delay in use. */
  delaySec: number;
  /** Why, in words. */
  text: string;
}

/** What a UI page needs to catch up, since it can open or close at any point in a session. */
export interface Snapshot {
  info: CaptureInfo | null;
  status: string;
  subs: SubsStatus | null;
  /** Why capture is not working, if it is not. */
  problem: string | null;
  /** Any non-zero audio has arrived since capture started. */
  heard: boolean;
  /** Newest first, capped. */
  mutes: MutedWord[];
  muteCount: number;
}

export type ToMeter =
  | { target: 'meter'; type: 'snapshot'; snapshot: Snapshot }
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
  | ({ target: 'meter'; type: 'subs-status' } & SubsStatus)
  | ({ target: 'meter'; type: 'muted' } & MutedWord)
  | { target: 'meter'; type: 'error'; message: string };

export type ToBackground =
  | { target: 'background'; type: 'start'; tabId: number; tabTitle: string } // answered with a StartResult
  | { target: 'background'; type: 'stop' }
  | ({ target: 'background' } & SubtitlePayload);

/** `error` is null when capture started. */
export interface StartResult {
  error: string | null;
}

export type ToContent = { target: 'content'; type: 'resend' };

export type Message = ToOffscreen | ToMeter | ToBackground | ToContent;
