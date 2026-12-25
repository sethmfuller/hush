// Decisions the offscreen document makes during a session, kept free of browser APIs. Pure.
import type { Mark, RecentMute, Snapshot, SubsStatus, ToPopup } from '../shared/messages';
import type { OffsetEstimate, SyncState } from './calibrate';
import type { MuteWindow } from './plan';

/** Subtitle mode needs a video clock and a subtitle source that has not been ruled out. */
export const subtitlesActive = (hasClock: boolean, state: SyncState): boolean => hasClock && (state === 'assumed' || state === 'locked');

/** The audio delay each mode needs: none with subtitles, `delaySec` for live recognition. */
export const wantedDelay = (subtitles: boolean, delaySec: number): number => (subtitles ? 0 : delaySec);

export interface DelayChange {
  delaySec: number;
  /** Replaces the live windows, which were planned for the old delay. */
  windows: MuteWindow[];
}

/**
 * Switch the delay from `current` to `want` at GainNode time `now`, or null if it is unchanged.
 * Lengthening the delay plays the last `want - current` seconds again, without the mutes they had,
 * so that stretch is muted.
 */
export function planDelayChange(current: number, want: number, now: number): DelayChange | null {
  if (want === current) return null;
  const repeat = want - current;
  return { delaySec: want, windows: repeat > 0 ? [{ from: now, to: now + repeat }] : [] };
}

/** A window covers GainNode time `now`. */
export const isMutingAt = (windows: MuteWindow[], now: number): boolean => windows.some((w) => w.from <= now && now <= w.to);

export interface SubsInfo {
  state: SyncState;
  /** The lines come from the on-screen captions, not a file. */
  fromScreen: boolean;
  /** Why no subtitles were found, from the content script. */
  note: string;
  hasClock: boolean;
  cueCount: number;
  wordCount: number;
  estimate: OffsetEstimate;
}

/** The popup's subtitle indicator. */
export function subsStatus(info: SubsInfo, delaySec: number): SubsStatus {
  const e = info.estimate;
  const off = `${e.offset >= 0 ? '+' : ''}${e.offset.toFixed(2)} s`;
  const n = `${info.cueCount} lines, ${info.wordCount} blocked words`;
  const name = info.fromScreen ? 'On-screen caption text' : 'Subtitle file';
  const text =
    info.state === 'none'
      ? info.note || 'No subtitles found on this page.'
      : info.state === 'failed'
        ? `${name} does not match the audio.`
        : !info.hasClock
          ? `${name}: ${n}. Waiting for the video to play.`
          : info.state === 'locked'
            ? `${name}: ${n}. Sync confirmed, offset ${off} (${e.matches} matches).`
            : `${name}: ${n}. Checking sync (${e.matches} of 3 lines matched).`;
  return { mode: subtitlesActive(info.hasClock, info.state) ? 'subtitles' : 'delay', delaySec, text };
}

export const emptySnapshot = (nowMs = 0): Snapshot => ({ status: 'Starting…', subs: null, problem: null, muteCount: 0, live: { words: 0, late: 0, missed: 0 }, startedAt: nowMs, recent: [], marks: [], log: [] });

export const LOG_LINES = 40;
export const RECENT_MUTES = 20;
export const MAX_MARKS = 20;

const place = (mediaTime: number | null, mode: SubsStatus['mode']): string =>
  `${mediaTime === null ? '' : ` at media ${mediaTime.toFixed(1)} s`} (${mode === 'subtitles' ? 'subtitles' : 'live'}`;

/** A diagnostics line for a mute the user marked as wrong. It never names the word. */
const wrongMark = (m: RecentMute): Mark => ({ muteId: m.id, at: m.at, text: `wrong mute${place(m.mediaTime, m.mode)}, ${m.lengthSec.toFixed(1)} s long)` });

/** A diagnostics line for a word the user says got through. They click a moment after hearing it. */
function missedMark(msg: Extract<ToPopup, { type: 'missed-marked' }>, last: RecentMute | undefined): Mark {
  const before = last ? `last mute ${((msg.at - last.at) / 1000).toFixed(1)} s earlier` : 'nothing muted before it';
  return { muteId: null, at: msg.at, text: `missed word, marked${place(msg.mediaTime, msg.mode)}, ${before})` };
}

function logLine(msg: ToPopup): string | null {
  switch (msg.type) {
    case 'status':
      return `status: ${msg.text}`;
    case 'subs-status':
      return `${msg.mode} (delay ${msg.delaySec} s): ${msg.text}`;
    case 'error':
      return `error: ${msg.message}`;
    case 'log':
      return msg.text;
    case 'live-mute':
      if (msg.missed) return `live mute missed, word ended before it was heard (${msg.lateSec.toFixed(2)} s late)`;
      return msg.lateSec > 0 ? `live mute ${msg.lateSec.toFixed(2)} s late` : null;
    default:
      return null;
  }
}

/** The snapshot after `msg` was sent to the popup at `nowMs`, so a popup that opens later can catch up. */
export function applyToSnapshot(s: Snapshot, msg: ToPopup, nowMs = s.startedAt): Snapshot {
  const line = logLine(msg);
  if (line !== null) s = { ...s, log: [...s.log, `+${((nowMs - s.startedAt) / 1000).toFixed(1)}s ${line}`].slice(-LOG_LINES) };
  switch (msg.type) {
    case 'status':
      return { ...s, status: msg.text };
    case 'subs-status':
      return { ...s, subs: { mode: msg.mode, delaySec: msg.delaySec, text: msg.text } };
    case 'error':
      return { ...s, problem: msg.message };
    case 'muted':
      return { ...s, muteCount: s.muteCount + 1, recent: [...s.recent, msg.mute].slice(-RECENT_MUTES) };
    case 'mute-marked': {
      const mute = s.recent.find((m) => m.id === msg.id);
      const others = s.marks.filter((m) => m.muteId !== msg.id);
      return { ...s, marks: msg.wrong && mute ? [...others, wrongMark(mute)].slice(-MAX_MARKS) : others };
    }
    case 'missed-marked':
      return { ...s, marks: [...s.marks, missedMark(msg, s.recent.at(-1))].slice(-MAX_MARKS) };
    case 'live-mute': {
      const { words, late, missed } = s.live;
      return { ...s, live: { words: words + 1, late: late + (!msg.missed && msg.lateSec > 0 ? 1 : 0), missed: missed + (msg.missed ? 1 : 0) } };
    }
    default:
      return s;
  }
}
