import { describe, expect, it } from 'vitest';
import { compileBlocklist } from '../src/muter/match';
import { blockedWindows, buildMediaWindows, estimateWordTimes, MAX_LINE_GAP_SEC, splitPhraseWindows } from '../src/muter/subtitles';

const blocked = compileBlocklist(['darn*', 'heck']);

describe('estimateWordTimes', () => {
  it('fills the cue in order, longer words taking longer', () => {
    const t = estimateWordTimes({ begin: 10, end: 14, text: 'I absolutely know' });
    expect(t.map((x) => x.word)).toEqual(['i', 'absolutely', 'know']);
    expect(t[0]!.start).toBe(10);
    for (let i = 1; i < t.length; i++) expect(t[i]!.start).toBeGreaterThanOrEqual(t[i - 1]!.start);
    expect(t[1]!.end - t[1]!.start).toBeGreaterThan(t[0]!.end - t[0]!.start);
    expect(t.at(-1)!.end).toBeLessThanOrEqual(14 + 1e-9);
  });
  it('does not stretch a short line over a long on-screen time', () => {
    const t = estimateWordTimes({ begin: 0, end: 6, text: 'Oh, heck.' });
    expect(t.at(-1)!.end).toBeLessThan(2);
  });
  it('returns nothing for empty text', () => {
    expect(estimateWordTimes({ begin: 0, end: 1, text: '' })).toEqual([]);
  });
});

describe('blockedWindows', () => {
  it('places a late word late in the cue, widened by the margin', () => {
    const [w] = blockedWindows({ begin: 100, end: 104, text: 'What in the world were you thinking, darn it' }, blocked, 0.3);
    expect(w!.word).toBe('darn');
    expect(w!.from).toBeGreaterThan(101.5);
    expect(w!.to).toBeLessThanOrEqual(104.25);
  });
  it('starts earlier for words late in the line, which lingering lines push back', () => {
    const cue = { begin: 0, end: 4, text: 'heck of a long and winding line of talk, heck' };
    const times = estimateWordTimes(cue);
    const [first, last] = blockedWindows(cue, blocked, 0.3);
    expect(first!.from).toBeCloseTo(-0.25, 6);
    expect(times.at(-1)!.start - last!.from).toBeGreaterThan(0.6);
  });
  it('never strays more than the slack outside the cue', () => {
    const [w] = blockedWindows({ begin: 50, end: 51, text: 'Heck!' }, blocked, 5);
    expect(w!.from).toBe(49.75);
    expect(w!.to).toBe(51.25);
  });
  it('finds every blocked word, and none in clean text', () => {
    expect(blockedWindows({ begin: 0, end: 5, text: 'Darn, what the heck?' }, blocked, 0.2)).toHaveLength(2);
    expect(blockedWindows({ begin: 0, end: 5, text: 'Heckle there, heckler.' }, blocked, 0.2)).toEqual([]);
  });
  it('finds words joined by dashes or ellipses', () => {
    for (const text of ['Oh heck—no way', 'darn...it all', 'go to heck-hole']) {
      expect(blockedWindows({ begin: 0, end: 3, text }, blocked, 0.2)).toHaveLength(1);
    }
  });
  it('mutes a phrase as one window from its first word to its last', () => {
    const cue = { begin: 10, end: 14, text: 'And the winner is the Red Team, at last' };
    const [w, ...rest] = blockedWindows(cue, compileBlocklist(['red team', 'winner is']), 0.2);
    expect(rest).toHaveLength(1);
    expect(w!.word).toBe('winner is');
    expect(rest[0]!.word).toBe('red team');
    const times = estimateWordTimes(cue);
    const red = times.findIndex((t) => t.word === 'red');
    expect(rest[0]!.to).toBeGreaterThan(times[red + 1]!.end - 0.01);
  });
  it('uses real word times for phrases when the file has them', () => {
    const cue = { begin: 0, end: 3, text: 'who wins it', starts: [0, 0.5, 1] };
    const [w] = blockedWindows(cue, compileBlocklist(['who wins']), 0.1);
    expect(w!.from).toBeCloseTo(-0.1, 6);
    expect(w!.to).toBeCloseTo(1.0, 6); // "wins" is capped at 0.4 s, then the margin
  });
  it('flattens a list of cues', () => {
    const cues = [{ begin: 0, end: 2, text: 'heck' }, { begin: 3, end: 4, text: 'fine' }, { begin: 5, end: 6, text: 'darned' }];
    expect(buildMediaWindows(cues, blocked, 0.1).map((w) => w.word)).toEqual(['heck', 'darned']);
  });
});

describe('splitPhraseWindows', () => {
  const spoilers = compileBlocklist(['who wins', 'the red team']);
  it('mutes a phrase that starts on one line and ends on the next', () => {
    const a = { begin: 10, end: 12, text: 'I wonder who' };
    const b = { begin: 12.2, end: 14, text: 'wins tonight.' };
    const [w, ...rest] = splitPhraseWindows(a, b, spoilers, 0.2);
    expect(rest).toEqual([]);
    expect(w!.word).toBe('who wins');
    const who = estimateWordTimes(a).at(-1)!;
    const wins = estimateWordTimes(b)[0]!;
    expect(w!.from).toBeLessThanOrEqual(who.start - 0.2);
    expect(w!.from).toBeGreaterThanOrEqual(a.begin - 0.25);
    expect(w!.to).toBeCloseTo(wins.end + 0.2, 6);
  });
  it('handles phrases of three words split either way', () => {
    const one = splitPhraseWindows({ begin: 0, end: 2, text: 'Go the' }, { begin: 2, end: 4, text: 'red team!' }, spoilers, 0.1);
    const two = splitPhraseWindows({ begin: 0, end: 2, text: 'Go the red' }, { begin: 2, end: 4, text: 'team!' }, spoilers, 0.1);
    expect(one.map((w) => w.word)).toEqual(['the red team']);
    expect(two.map((w) => w.word)).toEqual(['the red team']);
  });
  it('leaves phrases inside one line and single words to blockedWindows', () => {
    const list = compileBlocklist(['who wins', 'heck']);
    expect(splitPhraseWindows({ begin: 0, end: 2, text: 'who wins, heck' }, { begin: 2, end: 4, text: 'heck who wins' }, list, 0.1)).toEqual([]);
  });
  it('does not join lines far apart, overlapping or out of order', () => {
    const a = { begin: 10, end: 12, text: 'who' };
    expect(splitPhraseWindows(a, { begin: 12 + MAX_LINE_GAP_SEC + 0.1, end: 15, text: 'wins' }, spoilers, 0.1)).toEqual([]);
    expect(splitPhraseWindows(a, { begin: 10, end: 12, text: 'wins' }, spoilers, 0.1)).toEqual([]);
    expect(splitPhraseWindows(a, { begin: 9, end: 9.5, text: 'wins' }, spoilers, 0.1)).toEqual([]);
  });
  it('uses real word times when the file has them', () => {
    const a = { begin: 0, end: 1, text: 'so who', starts: [0, 0.5] };
    const b = { begin: 1, end: 2, text: 'wins', starts: [1.1] };
    const [w] = splitPhraseWindows(a, b, spoilers, 0.1);
    expect(w!.from).toBeCloseTo(0.4, 6);
    expect(w!.to).toBeCloseTo(1.6, 6); // "wins" lasts 0.4 s, then the margin
  });
});

describe('buildMediaWindows', () => {
  it('adds phrases split across lines, in time order, even if the cues are not sorted', () => {
    const list = compileBlocklist(['heck', 'who wins']);
    const cues = [{ begin: 5, end: 6, text: 'heck' }, { begin: 2.1, end: 4, text: 'wins it all' }, { begin: 0, end: 2, text: 'and who' }];
    expect(buildMediaWindows(cues, list, 0.1).map((w) => w.word)).toEqual(['who wins', 'heck']);
  });
});
