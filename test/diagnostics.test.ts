import { describe, expect, it } from 'vitest';
import { formatDiagnostics, type DiagnosticsInfo } from '../src/shared/diagnostics';
import { DEFAULTS } from '../src/shared/settings';
import { emptySnapshot } from '../src/muter/session';

const base: DiagnosticsInfo = {
  version: '1.2.3',
  userAgent: 'TestBrowser/1',
  pageHost: 'www.example.com',
  running: 'this tab',
  startError: null,
  snapshot: { ...emptySnapshot(), status: 'Listening', muteCount: 4, subs: { mode: 'delay', delaySec: 1.5, text: 'No subtitles found on this page.' }, log: ['+0.1s status: Listening'] },
  settings: { ...DEFAULTS, words: ['kiwi', 'apple'], spoilerWords: ['who wins'], spoilersOn: true },
  defaultWords: ['apple', 'banana'],
};

describe('formatDiagnostics', () => {
  it('reports the version, page, state, settings and recent events', () => {
    const text = formatDiagnostics(base);
    expect(text).toContain('Version: 1.2.3');
    expect(text).toContain('Page: www.example.com');
    expect(text).toContain('Running: this tab');
    expect(text).toContain('Mode: delay, delay 1.5 s. No subtitles found on this page.');
    expect(text).toContain('Muted so far: 4');
    expect(text).toContain('Blocked words: 2 (1 added, 1 built-in removed)');
    expect(text).toContain('Spoilers: on, 1 listed');
    expect(text).toContain('+0.1s status: Listening');
  });

  it('never lists the words themselves', () => {
    const text = formatDiagnostics(base);
    for (const w of ['kiwi', 'apple', 'banana', 'who wins']) expect(text).not.toContain(w);
  });

  it('lists what the user marked, without the words of recent mutes', () => {
    expect(formatDiagnostics(base)).not.toContain('Marked in the popup');
    const text = formatDiagnostics({
      ...base,
      snapshot: {
        ...base.snapshot!,
        startedAt: 1000,
        recent: [{ id: 1, word: 'kiwi', at: 3000, mediaTime: 62, mode: 'subtitles', lengthSec: 0.8 }],
        marks: [{ muteId: 1, at: 3000, text: 'wrong mute at media 62.0 s (subtitles, 0.8 s long)' }],
      },
    });
    expect(text).toContain('Marked in the popup:\n+2.0s wrong mute at media 62.0 s (subtitles, 0.8 s long)');
    expect(text).not.toContain('kiwi');
  });

  it('works when nothing is running', () => {
    const text = formatDiagnostics({ ...base, running: 'no', snapshot: null, startError: 'Chrome does not allow capturing this page', pageHost: null });
    expect(text).toContain('Start error: Chrome does not allow capturing this page');
    expect(text).toContain('Page: unknown');
    expect(text).not.toContain('Recent events');
  });

  it('counts late live mutes, and leaves the line out when live mode heard nothing', () => {
    expect(formatDiagnostics(base)).not.toContain('Live mode:');
    const snapshot = { ...base.snapshot!, live: { words: 9, late: 2, missed: 1 } };
    expect(formatDiagnostics({ ...base, snapshot })).toContain('Live mode: 9 blocked words heard, 2 muted late, 1 too late to mute');
    const one = { ...base.snapshot!, live: { words: 1, late: 0, missed: 0 } };
    expect(formatDiagnostics({ ...base, snapshot: one })).toContain('Live mode: 1 blocked word heard,');
  });
});
