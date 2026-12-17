import { describe, expect, it } from 'vitest';
import { wordDurationEstimate } from '../src/muter/plan';
import { hotwords, LAST_PIECE_LAG_SEC, resultWords, type SherpaResult } from '../src/recognizer/sherpa-words';

describe('hotwords', () => {
  it('capitalizes, drops wildcards and joins with slashes', () => {
    expect(hotwords(['gosh*', 'Heck', '*crud'])).toBe('GOSH/HECK/CRUD');
  });

  it('keeps phrases and apostrophes, and removes other characters', () => {
    expect(hotwords(["who  wins", "it's", 'r2-d2'])).toBe("WHO WINS/IT'S/RD");
  });

  it('skips duplicates and entries with no letters', () => {
    expect(hotwords(['heck', 'HECK*', '***', '42', ''])).toBe('HECK');
  });
});

describe('resultWords', () => {
  const r = (tokens: string[], timestamps: number[], start_time = 0): SherpaResult => ({ text: '', tokens, timestamps, start_time });

  it('joins word pieces and times each word from its last piece', () => {
    const words = resultWords(r([' HE', 'LLO', ' THERE'], [0.5, 0.6, 1.2]), 100);
    expect(words.map((w) => w.text)).toEqual(['hello', 'there']);
    expect(words[0]!.end).toBeCloseTo(100.6 - LAST_PIECE_LAG_SEC, 5);
    expect(words[0]!.start).toBeCloseTo(words[0]!.end! - wordDurationEstimate('hello'), 5);
    expect(words[1]!.end).toBeCloseTo(101.2 - LAST_PIECE_LAG_SEC, 5);
  });

  it('counts from the start of the segment after an endpoint', () => {
    const [w] = resultWords(r([' YES'], [0.4], 5.44), 10);
    expect(w!.end).toBeCloseTo(10 + 5.44 + 0.4 - LAST_PIECE_LAG_SEC, 5);
  });

  it('treats a first piece without a space as a word start', () => {
    expect(resultWords(r(['OK', ' GO'], [0.1, 0.3]), 0).map((w) => w.text)).toEqual(['ok', 'go']);
  });

  it('returns nothing for an empty result', () => {
    expect(resultWords(r([], []), 0)).toEqual([]);
  });
});
