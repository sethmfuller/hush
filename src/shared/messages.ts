import type { Settings } from './settings';
import type { Cue } from '../prime/ttml';

/** Sent by the content scripts (Prime Video, YouTube, and the text-track script injected elsewhere), relayed to the offscreen document for the captured tab. */
type SubtitlePayload =
  | { type: 'subs'; id: string; cues: Cue[] }
  | { type: 'caption'; text: string; mediaTime: number } // new text in the on-screen captions
  | { type: 'subs-note'; text: string }
  | { type: 'clock'; mediaTime: number; epochMs: number; rate: number; paused: boolean }
  | { type: 'clock-lost' } // what is playing is not the video the subtitles are for, such as an ad
  | { type: 'subs-reset' } // the page moved on to another video
  | { type: 'new-title' }; // Prime Video: the player moved on to another title, keeping the files it has seen

// Messages passed over chrome.runtime between the service worker,
// the offscreen document and the UI. `target` routes them.

export type ToOffscreen =
  | ({ target: 'offscreen' } & SubtitlePayload)
  | { target: 'offscreen'; type: 'start'; streamId: string; settings: Settings }
  | { target: 'offscreen'; type: 'settings'; settings: Settings }
  | { target: 'offscreen'; type: 'stop' }
  | { target: 'offscreen'; type: 'hello' } // the popup opened and asks for a snapshot
  | { target: 'offscreen'; type: 'log'; text: string }; // from the service worker, for the diagnostics log

export interface SubsStatus {
  /** How words are being muted right now: from subtitle timing, or live recognition with delayed audio. */
  mode: 'subtitles' | 'delay';
  /** The audio delay in use. */
  delaySec: number;
  /** Why, in words. */
  text: string;
}

/** What the popup needs to catch up, since it can open or close at any point in a session. */
export interface Snapshot {
  status: string;
  subs: SubsStatus | null;
  /** Why capture is not working, if it is not. */
  problem: string | null;
  muteCount: number;
  /** Blocked words recognized in live mode, and how many of them the delay was too short for. */
  live: LiveMuteCounts;
  /** Epoch ms when the session started. */
  startedAt: number;
  /** Recent status changes and errors, oldest first, for the popup's diagnostics. No words heard or muted. */
  log: string[];
}

export interface LiveMuteCounts {
  /** Blocked words the recognizer reported in live mode. */
  words: number;
  /** Their mute had to start late, so the start of the word may have played. */
  late: number;
  /** The whole word had played before it was reported, so it was not muted. */
  missed: number;
}

export type ToPopup =
  | { target: 'popup'; type: 'snapshot'; snapshot: Snapshot }
  | {
      target: 'popup';
      type: 'level';
      /** Peak of what is actually played, after delay and muting. Linear 0..1. */
      outPeak: number;
      /** ms the signal has been exactly 0.0 (digital silence). */
      zeroRunMs: number;
      ctxState: AudioContextState;
      /** A mute window is active right now. */
      muting: boolean;
    }
  | { target: 'popup'; type: 'status'; text: string }
  | ({ target: 'popup'; type: 'subs-status' } & SubsStatus)
  | { target: 'popup'; type: 'muted' } // a muted word started to play
  | { target: 'popup'; type: 'live-mute'; lateSec: number; missed: boolean } // a live mute was planned (or missed); lateSec is 0 when it was on time
  | { target: 'popup'; type: 'error'; message: string }
  | { target: 'popup'; type: 'log'; text: string }; // goes only into the diagnostics log

export type ToBackground =
  | { target: 'background'; type: 'start'; tabId: number; tabTitle: string } // answered with a StartResult
  | { target: 'background'; type: 'stop' }
  | { target: 'background'; type: 'page-fullscreen'; on: boolean; pageHeight: number; screenHeight: number } // from a content script: the page entered or left fullscreen
  | { target: 'background'; type: 'playing'; on: boolean } // from a content script: a video started or stopped playing with sound, for the reminder that Hush is off
  | { target: 'background'; type: 'page-log'; text: string } // from a content script, for the diagnostics log of the captured tab
  | ({ target: 'background' } & SubtitlePayload);

/** `error` is null when capture started. */
export interface StartResult {
  error: string | null;
}

export type ToContent =
  | { target: 'content'; type: 'resend' } // the tab is being captured: send what is known about its subtitles
  | { target: 'content'; type: 'stopped' }; // the tab is not being captured (any more): say again if a video is playing

export type Message = ToOffscreen | ToPopup | ToBackground | ToContent;
