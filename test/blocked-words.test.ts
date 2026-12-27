import { describe, expect, it } from 'vitest';
import { compileBlocklist, findBlocked } from '../src/muter/match';
import { DEFAULT_WORDS } from '../src/shared/blocked-words';

describe('built-in word list', () => {
  const blocked = compileBlocklist(DEFAULT_WORDS);
  it('matches every entry', () => {
    expect(DEFAULT_WORDS.length).toBeGreaterThan(0);
    for (const entry of DEFAULT_WORDS) {
      const words = entry.replaceAll('*', '').split(' ');
      expect(findBlocked(words, blocked), entry).toEqual([{ first: 0, last: words.length - 1 }]);
    }
  });
  it('mutes phrase words only together', () => {
    for (const w of ['suck', 'screw', 'bite', 'blow', 'jerk', 'yours']) expect(blocked(w)).toBe(false);
    expect(findBlocked(['well', 'you', 'suck', 'at', 'this'], blocked)).toEqual([{ first: 1, last: 2 }]);
  });
  it('leaves everyday lookalikes alone', () => {
    for (const w of ['class', 'assume', 'pass', 'hello', 'shell', 'scrape', 'grape', 'drape', 'draped', 'therapist', 'rapid', 'screws', 'Dickens', 'shirt', 'pimple', 'suckle', 'suckling', 'booby', 'suck', 'sucking', 'sucker', 'puberty', 'analysis', 'canal', 'vague', 'tests', 'testing', 'popcorn', 'racing', 'race', 'Gayle', 'Gaye']) expect(blocked(w)).toBe(false);
  });
});
