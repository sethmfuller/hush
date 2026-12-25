import { describe, expect, it } from 'vitest';
import type { RecentMute } from '../src/shared/messages';
import { LOG_LINES, MAX_MARKS, RECENT_MUTES, applyToSnapshot, emptySnapshot, isMutingAt, planDelayChange, subsStatus, subtitlesActive, wantedDelay, type SubsInfo } from '../src/muter/session';

describe('subtitlesActive', () => {
  it('needs a clock and a subtitle source that has not failed', () => {
    expect(subtitlesActive(true, 'assumed')).toBe(true);
    expect(subtitlesActive(true, 'locked')).toBe(true);
    expect(subtitlesActive(true, 'none')).toBe(false);
    expect(subtitlesActive(true, 'failed')).toBe(false);
    expect(subtitlesActive(false, 'locked')).toBe(false);
  });
});

describe('wantedDelay', () => {
  it('uses no delay with subtitles and the setting otherwise', () => {
    expect(wantedDelay(true, 1.5)).toBe(0);
    expect(wantedDelay(false, 1.5)).toBe(1.5);
  });
});

describe('planDelayChange', () => {
  it('does nothing when the delay is unchanged', () => {
    expect(planDelayChange(1.5, 1.5, 10)).toBeNull();
  });
  it('mutes the replayed stretch when the delay grows', () => {
    expect(planDelayChange(0, 1.5, 10)).toEqual({ delaySec: 1.5, windows: [{ from: 10, to: 11.5 }] });
  });
  it('drops the old windows when the delay shrinks', () => {
    expect(planDelayChange(1.5, 0, 10)).toEqual({ delaySec: 0, windows: [] });
  });
});

describe('isMutingAt', () => {
  const w = [{ from: 10, to: 11 }];
  it('is true inside a window, edges included', () => {
    expect(isMutingAt(w, 10)).toBe(true);
    expect(isMutingAt(w, 10.5)).toBe(true);
    expect(isMutingAt(w, 11)).toBe(true);
  });
  it('is false outside every window', () => {
    expect(isMutingAt(w, 9.9)).toBe(false);
    expect(isMutingAt([], 10)).toBe(false);
  });
});

describe('subsStatus', () => {
  const base: SubsInfo = {
    state: 'assumed', fromScreen: false, note: '', hasClock: true, cueCount: 120, wordCount: 3,
    estimate: { offset: 0.25, matches: 1, locked: false },
  };
  it('reports when nothing was found, preferring the content script note', () => {
    expect(subsStatus({ ...base, state: 'none' }, 1.5)).toEqual({ mode: 'delay', delaySec: 1.5, text: 'No subtitles found on this page.' });
    expect(subsStatus({ ...base, state: 'none', note: 'Captions are off.' }, 1.5).text).toBe('Captions are off.');
  });
  it('names the source when it does not match', () => {
    expect(subsStatus({ ...base, state: 'failed' }, 1.5).text).toBe('Subtitle file does not match the audio.');
    expect(subsStatus({ ...base, state: 'failed', fromScreen: true }, 1.5).text).toBe('On-screen caption text does not match the audio.');
  });
  it('waits for the video clock', () => {
    const st = subsStatus({ ...base, hasClock: false }, 1.5);
    expect(st.mode).toBe('delay');
    expect(st.text).toBe('Subtitle file: 120 lines, 3 blocked words. Waiting for the video to play.');
  });
  it('shows sync progress, then the confirmed offset', () => {
    expect(subsStatus(base, 0)).toEqual({ mode: 'subtitles', delaySec: 0, text: 'Subtitle file: 120 lines, 3 blocked words. Checking sync (1 of 3 lines matched).' });
    const locked = subsStatus({ ...base, state: 'locked', estimate: { offset: -0.5, matches: 4, locked: true } }, 0);
    expect(locked.text).toBe('Subtitle file: 120 lines, 3 blocked words. Sync confirmed, offset -0.50 s (4 matches).');
  });
});

const mute = (id: number, more: Partial<RecentMute> = {}): RecentMute => ({ id, word: 'banana', at: 1000 * id, mediaTime: 60 + id, mode: 'subtitles', lengthSec: 0.84, ...more });

describe('recent mutes and marks', () => {
  const muted = (n: number) => {
    let s = emptySnapshot();
    for (let id = 1; id <= n; id++) s = applyToSnapshot(s, { target: 'popup', type: 'muted', mute: mute(id) });
    return s;
  };
  it('keeps the latest mutes, oldest first, and counts them all', () => {
    const s = muted(RECENT_MUTES + 3);
    expect(s.recent).toHaveLength(RECENT_MUTES);
    expect(s.recent[0]!.id).toBe(4);
    expect(s.muteCount).toBe(RECENT_MUTES + 3);
  });
  it('marks a mute as wrong once, without its word, and unmarks it', () => {
    let s = muted(2);
    s = applyToSnapshot(s, { target: 'popup', type: 'mute-marked', id: 2, wrong: true });
    s = applyToSnapshot(s, { target: 'popup', type: 'mute-marked', id: 2, wrong: true });
    expect(s.marks).toEqual([{ muteId: 2, at: 2000, text: 'wrong mute at media 62.0 s (subtitles, 0.8 s long)' }]);
    expect(applyToSnapshot(s, { target: 'popup', type: 'mute-marked', id: 2, wrong: false }).marks).toEqual([]);
  });
  it('keeps a mark after its mute has left the list, and ignores an unknown mute', () => {
    let s = applyToSnapshot(muted(1), { target: 'popup', type: 'mute-marked', id: 1, wrong: true });
    for (let id = 2; id < RECENT_MUTES + 5; id++) s = applyToSnapshot(s, { target: 'popup', type: 'muted', mute: mute(id) });
    expect(s.marks).toHaveLength(1);
    expect(applyToSnapshot(muted(1), { target: 'popup', type: 'mute-marked', id: 9, wrong: true }).marks).toEqual([]);
  });
  it('marks missed words with the place, the method and the mute before', () => {
    let s = applyToSnapshot(emptySnapshot(), { target: 'popup', type: 'missed-marked', at: 500, mediaTime: null, mode: 'delay' });
    s = applyToSnapshot(s, { target: 'popup', type: 'muted', mute: mute(1) });
    s = applyToSnapshot(s, { target: 'popup', type: 'missed-marked', at: 3500, mediaTime: 63.46, mode: 'subtitles' });
    expect(s.marks.map((m) => m.text)).toEqual([
      'missed word, marked (live, nothing muted before it)',
      'missed word, marked at media 63.5 s (subtitles, last mute 2.5 s earlier)',
    ]);
    for (let i = 0; i < MAX_MARKS; i++) s = applyToSnapshot(s, { target: 'popup', type: 'missed-marked', at: 4000, mediaTime: null, mode: 'delay' });
    expect(s.marks).toHaveLength(MAX_MARKS);
  });
});

describe('applyToSnapshot', () => {
  it('keeps the latest status, subtitle status and error, and counts mutes', () => {
    let s = emptySnapshot();
    s = applyToSnapshot(s, { target: 'popup', type: 'status', text: 'Listening' });
    s = applyToSnapshot(s, { target: 'popup', type: 'subs-status', mode: 'delay', delaySec: 1.5, text: 'none' });
    s = applyToSnapshot(s, { target: 'popup', type: 'muted', mute: mute(1) });
    s = applyToSnapshot(s, { target: 'popup', type: 'muted', mute: mute(1) });
    s = applyToSnapshot(s, { target: 'popup', type: 'error', message: 'oops' });
    expect(s).toMatchObject({ status: 'Listening', subs: { mode: 'delay', delaySec: 1.5, text: 'none' }, problem: 'oops', muteCount: 2 });
  });
  it('logs status changes and errors with the time since the start, but not mutes', () => {
    let s = emptySnapshot(1000);
    s = applyToSnapshot(s, { target: 'popup', type: 'status', text: 'Listening' }, 1500);
    s = applyToSnapshot(s, { target: 'popup', type: 'muted', mute: mute(1) }, 2000);
    s = applyToSnapshot(s, { target: 'popup', type: 'subs-status', mode: 'subtitles', delaySec: 0, text: 'Sync confirmed' }, 3000);
    s = applyToSnapshot(s, { target: 'popup', type: 'log', text: 'recognizer is behind' }, 4250);
    expect(s.log).toEqual(['+0.5s status: Listening', '+2.0s subtitles (delay 0 s): Sync confirmed', '+3.3s recognizer is behind']);
  });
  it('counts live mutes and logs only the late and missed ones, with their lateness', () => {
    let s = emptySnapshot(1000);
    s = applyToSnapshot(s, { target: 'popup', type: 'live-mute', lateSec: 0, missed: false }, 1500);
    s = applyToSnapshot(s, { target: 'popup', type: 'live-mute', lateSec: 0.214, missed: false }, 2000);
    s = applyToSnapshot(s, { target: 'popup', type: 'live-mute', lateSec: 1.3, missed: true }, 3000);
    expect(s.live).toEqual({ words: 3, late: 1, missed: 1 });
    expect(s.log).toEqual(['+1.0s live mute 0.21 s late', '+2.0s live mute missed, word ended before it was heard (1.30 s late)']);
  });
  it('keeps only the latest log lines', () => {
    let s = emptySnapshot();
    for (let i = 0; i < LOG_LINES + 5; i++) s = applyToSnapshot(s, { target: 'popup', type: 'log', text: String(i) });
    expect(s.log).toHaveLength(LOG_LINES);
    expect(s.log.at(-1)).toBe(`+0.0s ${LOG_LINES + 4}`);
  });
  it('ignores level updates and does not change the old snapshot', () => {
    const s = emptySnapshot();
    expect(applyToSnapshot(s, { target: 'popup', type: 'level', outPeak: 0.5, zeroRunMs: 0, ctxState: 'running', muting: false })).toBe(s);
    applyToSnapshot(s, { target: 'popup', type: 'muted', mute: mute(1) });
    expect(s.muteCount).toBe(0);
  });
});
