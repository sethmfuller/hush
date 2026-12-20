import { describe, expect, it } from 'vitest';
import { findLeaks, formatLeak, type Leak } from '../src/muter/leaks';
import { compileBlocklist } from '../src/muter/match';
import { buildMediaWindows, MASKED } from '../src/muter/subtitles';
import type { Cue } from '../src/prime/ttml';

const list = compileBlocklist(['banana', 'mango', 'who wins']);

// Word times from the file, so the windows are exactly where the test says.
const cue: Cue = { begin: 10, end: 12, text: 'eat the banana now', starts: [10, 10.4, 10.8, 11.4] };
const windows = buildMediaWindows([cue], list, 0.35); // banana: 10.45 to 11.75

describe('findLeaks', () => {
  it('finds nothing when a window covers the heard word', () => {
    expect(findLeaks([{ text: 'banana', start: 10.8, end: 11.3 }], windows, [cue], list)).toEqual([]);
  });

  it('tolerates heard times a little outside the window', () => {
    expect(findLeaks([{ text: 'banana', start: 10.35, end: 11.65 }], windows, [cue], list)).toEqual([]);
  });

  it('reports a word the file leaves out', () => {
    expect(findLeaks([{ text: 'mango', start: 12.5, end: 12.9 }], windows, [cue], list)).toEqual([{ at: 12.5, inFile: false }]);
  });

  it('does not report a word that another word\'s window happened to mute', () => {
    expect(findLeaks([{ text: 'mango', start: 11, end: 11.4 }], windows, [cue], list)).toEqual([]);
  });

  it('reports how early the window ended for a word heard after it', () => {
    const [leak] = findLeaks([{ text: 'banana', start: 11.8, end: 12.2 }], windows, [cue], list);
    expect(leak?.inFile).toBe(true);
    expect(leak?.nearest?.side).toBe('early');
    expect(leak?.nearest?.sec).toBeCloseTo(12.05 - 11.75);
  });

  it('reports how late the window started for a word heard before it', () => {
    const [leak] = findLeaks([{ text: 'banana', start: 9.8, end: 10.4 }], windows, [cue], list);
    expect(leak?.nearest?.side).toBe('late');
    expect(leak?.nearest?.sec).toBeCloseTo(10.45 - 9.95);
  });

  it('says no window is near when the word is in the file but its window is far off', () => {
    const far: Cue = { begin: 10, end: 20, text: 'banana and then a long line', starts: [10, 10.6, 11, 11.5, 11.7, 12] };
    const w = buildMediaWindows([far], list, 0.35);
    expect(findLeaks([{ text: 'banana', start: 18, end: 18.5 }], w, [far], list)).toEqual([{ at: 18, inFile: true }]);
  });

  it('counts a word the captions censor as in the file', () => {
    const masked: Cue = { begin: 10, end: 12, text: `eat the ${MASKED} now`, starts: [10, 10.4, 10.8, 11.4] };
    const w = buildMediaWindows([masked], list, 0.35);
    const [leak] = findLeaks([{ text: 'mango', start: 11.6, end: 12.2 }], w, [masked], list);
    expect(leak).toMatchObject({ inFile: true, nearest: { side: 'early' } });
  });

  it('finds a phrase split across two lines in the file', () => {
    const a: Cue = { begin: 10, end: 11, text: 'guess who', starts: [10, 10.5] };
    const b: Cue = { begin: 11.2, end: 12, text: 'wins today', starts: [11.2, 11.6] };
    const [leak] = findLeaks([{ text: 'who wins', start: 20, end: 20.6 }], [], [a, b], list);
    expect(leak?.inFile).toBe(false); // too far from the lines
    const [near] = findLeaks([{ text: 'who wins', start: 12.5, end: 13 }], buildMediaWindows([a, b], list, 0.35), [a, b], list);
    expect(near?.inFile).toBe(true);
  });

  it('counts a word covered by two windows that meet', () => {
    const w = [
      { word: 'banana', from: 10, to: 10.5 },
      { word: 'banana', from: 10.5, to: 11 },
    ];
    expect(findLeaks([{ text: 'banana', start: 10, end: 11 }], w, [cue], list)).toEqual([]);
  });

  it('checks the midpoint of a word shorter than twice the tolerance', () => {
    const w = [{ word: 'banana', from: 10, to: 10.1 }];
    expect(findLeaks([{ text: 'banana', start: 10, end: 10.2 }], w, [cue], list)).toEqual([]);
    expect(findLeaks([{ text: 'banana', start: 10.05, end: 10.25 }], w, [cue], list)).toHaveLength(1);
  });
});

describe('formatLeak', () => {
  it('gives video time and never the word', () => {
    const leaks: Leak[] = [
      { at: 1233.5, inFile: false },
      { at: 1300, inFile: true, nearest: { side: 'early', sec: 0.62 } },
      { at: 1300, inFile: true, nearest: { side: 'late', sec: 0.4 } },
      { at: 1300, inFile: true },
    ];
    expect(leaks.map((l) => formatLeak(l, 1.2))).toEqual([
      'possible leak at media 1234.7 s (in file: no)',
      'possible leak at media 1301.2 s (in file: yes, nearest window ends 0.6 s early)',
      'possible leak at media 1301.2 s (in file: yes, nearest window starts 0.4 s late)',
      'possible leak at media 1301.2 s (in file: yes, no window near)',
    ]);
  });
});
