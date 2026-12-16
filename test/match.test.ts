import { describe, expect, it } from 'vitest';
import { compileBlocklist, normalizeToken, parseNewWords, WordMatcher } from '../src/muter/match';

describe('parseNewWords', () => {
  it('splits on commas, trims, lowercases, dedupes', () => {
    expect(parseNewWords(' Darn, heck ,,darn, Frick*')).toEqual(['darn', 'heck', 'frick*']);
    expect(parseNewWords('  ')).toEqual([]);
  });
  it('accepts curly apostrophes', () => {
    expect(parseNewWords('dang\u2019s')).toEqual(["dang's"]);
  });
  it('rejects entries that could never match, or match everything', () => {
    for (const t of ['darn it', 'da-rn', 'heck, oh no', '*', "'"]) expect(parseNewWords(t)).toBeNull();
  });
});

describe('normalizeToken', () => {
  it('lowercases and strips punctuation', () => {
    expect(normalizeToken('Crud!')).toBe('crud');
    expect(normalizeToken("Don't,")).toBe("don't");
  });
});

describe('compileBlocklist', () => {
  const blocked = compileBlocklist(['darn', 'frick*', '*crud', 'rat']);
  it('matches exact words case-insensitively', () => {
    expect(blocked('darn')).toBe(true);
    expect(blocked('DARN,')).toBe(true);
  });
  it('does not match substrings of other words', () => {
    expect(blocked('crate')).toBe(false);
    expect(blocked('ration')).toBe(false);
    expect(blocked('heckle')).toBe(false);
    expect(blocked('darnation')).toBe(false);
  });
  it('supports suffix and prefix wildcards', () => {
    expect(blocked('fricking')).toBe(true);
    expect(blocked('frick')).toBe(true);
    expect(blocked('mudcrud')).toBe(true);
    expect(blocked('crud')).toBe(true);
    expect(blocked('cruddy')).toBe(false);
  });
  it('ignores empty tokens and entries', () => {
    expect(compileBlocklist(['', '  '])('anything')).toBe(false);
    expect(blocked('')).toBe(false);
    expect(blocked('...')).toBe(false);
  });
});

describe('WordMatcher', () => {
  const mk = () => new WordMatcher(compileBlocklist(['darn', 'heck']));
  const w = (...t: string[]) => t.map((text) => ({ text }));

  it('reports a blocked word once while partial results grow', () => {
    const m = mk();
    expect(m.process(w('well'))).toEqual([]);
    expect(m.process(w('well', 'darn')).map((x) => x.text)).toEqual(['darn']);
    expect(m.process(w('well', 'darn', 'that'))).toEqual([]);
    expect(m.process(w('well', 'darn', 'that', 'was'))).toEqual([]);
  });

  it('reports a second occurrence of the same word', () => {
    const m = mk();
    m.process(w('darn'));
    expect(m.process(w('darn', 'darn')).map((x) => x.text)).toEqual(['darn']);
    expect(m.process(w('darn', 'darn'))).toEqual([]);
  });

  it('reports different blocked words independently', () => {
    const m = mk();
    expect(m.process(w('darn', 'heck')).map((x) => x.text)).toEqual(['darn', 'heck']);
  });

  it('keeps timing from the matched entry', () => {
    const m = mk();
    const out = m.process([{ text: 'Well' }, { text: 'Darn,', start: 1.2, end: 1.5 }]);
    expect(out).toEqual([{ text: 'darn', start: 1.2, end: 1.5 }]);
  });

  it('forgets handled words after reset (new utterance)', () => {
    const m = mk();
    m.process(w('darn'));
    m.reset();
    expect(m.process(w('darn')).map((x) => x.text)).toEqual(['darn']);
  });

  it('does not re-report when a revised partial drops and re-adds the word', () => {
    const m = mk();
    m.process(w('darn'));
    m.process(w('dam'));
    expect(m.process(w('darn'))).toEqual([]);
  });

  it('picks up a word that only appears in the final result', () => {
    const m = mk();
    m.process(w('oh'));
    const out = m.process([{ text: 'oh' }, { text: 'heck', start: 2, end: 2.3 }]);
    expect(out).toEqual([{ text: 'heck', start: 2, end: 2.3 }]);
  });

  it('applies a new blocklist via setPredicate', () => {
    const m = mk();
    m.setPredicate(compileBlocklist(['dang']));
    expect(m.process(w('darn', 'dang')).map((x) => x.text)).toEqual(['dang']);
  });
});
