import { describe, expect, it } from 'vitest';
import { compileBlocklist, findBlocked, MAX_UTTERANCE_GAP_SEC, normalizeToken, parseNewWords, WordMatcher } from '../src/muter/match';

describe('parseNewWords', () => {
  it('splits on commas, trims, lowercases, dedupes', () => {
    expect(parseNewWords(' Darn, heck ,,darn, Frick*')).toEqual(['darn', 'heck', 'frick*']);
    expect(parseNewWords('  ')).toEqual([]);
    expect(parseNewWords(' ?! ')).toEqual([]);
  });
  it('accepts curly apostrophes', () => {
    expect(parseNewWords('dang\u2019s')).toEqual(["dang's"]);
  });
  it('accepts phrases and tidies their spacing', () => {
    expect(parseNewWords('Who  Wins, darn it')).toEqual(['who wins', 'darn it']);
    expect(parseNewWords('"Who wins?" (red team)')).toEqual(['who wins red team']);
  });
  it('rejects entries that could never match, match everything or are too long', () => {
    for (const t of ['da-rn', 'heck, oh n!o', '*', "'", 'who *', 'a b c d e f g']) expect(parseNewWords(t)).toBeNull();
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

describe('findBlocked', () => {
  const list = compileBlocklist(['darn', 'who wins', 'the final sc*', 'wins']);
  const find = (text: string) => findBlocked(text.split(' '), list);

  it('finds single words and phrases by word index', () => {
    expect(find('so who wins this')).toEqual([{ first: 1, last: 2 }]);
    expect(find('darn , the final score')).toEqual([{ first: 0, last: 0 }, { first: 2, last: 4 }]);
  });
  it('prefers a phrase over a single word inside it, and falls back to the word', () => {
    expect(find('who wins')).toEqual([{ first: 0, last: 1 }]);
    expect(find('she wins')).toEqual([{ first: 1, last: 1 }]);
  });
  it('matches phrases across punctuation and case', () => {
    expect(findBlocked(['Who', '—', 'WINS?'], list)).toEqual([{ first: 0, last: 2 }]);
  });
  it('needs the whole phrase', () => {
    expect(find('who won')).toEqual([]);
    expect(find('the final')).toEqual([]);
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

  it('applies a new blocklist via setList', () => {
    const m = mk();
    m.setList(compileBlocklist(['dang']));
    expect(m.process(w('darn', 'dang')).map((x) => x.text)).toEqual(['dang']);
  });

  it('reports a phrase once, as one entry spanning its words', () => {
    const m = new WordMatcher(compileBlocklist(['who wins']));
    expect(m.process(w('so', 'who'))).toEqual([]);
    expect(m.process(w('so', 'who', 'wins'))).toEqual([{ text: 'who wins' }]);
    expect(m.process(w('so', 'who', 'wins', 'now'))).toEqual([]);
    const timed = new WordMatcher(compileBlocklist(['who wins']));
    const words = [{ text: 'who', start: 1, end: 1.2 }, { text: 'wins', start: 1.3, end: 1.6 }];
    expect(timed.process(words)).toEqual([{ text: 'who wins', start: 1, end: 1.6 }]);
  });
});

describe('WordMatcher across utterances', () => {
  // Words said 0.4 s apart from `at`, each lasting 0.3 s.
  const said = (at: number, ...t: string[]) => t.map((text, i) => ({ text, start: at + i * 0.4, end: at + i * 0.4 + 0.3 }));
  const mk = () => new WordMatcher(compileBlocklist(['the winner is', 'heck']));

  it('finds a phrase split across two utterances, spanning its words', () => {
    const m = mk();
    const first = said(10, 'and', 'the', 'winner');
    expect(m.process(first)).toEqual([]);
    m.endUtterance(first);
    // The next utterance starts 1 s after "winner" ended.
    expect(m.process(said(11.1 + 1, 'is', 'bob'))).toEqual([{ text: 'the winner is', start: 10.4, end: 12.4 }]);
  });

  it('reports it once while the next utterance grows', () => {
    const m = mk();
    const first = said(10, 'the', 'winner');
    m.endUtterance(first);
    expect(m.process(said(11.5, 'is'))).toHaveLength(1);
    expect(m.process(said(11.5, 'is', 'bob'))).toEqual([]);
    expect(m.process(said(11.5, 'is', 'bob', 'smith'))).toEqual([]);
  });

  it('waits for enough words of the next utterance', () => {
    const m = mk();
    m.endUtterance(said(10, 'and', 'the'));
    expect(m.process(said(11, 'winner'))).toEqual([]);
    expect(m.process(said(11, 'winner', 'is')).map((x) => x.text)).toEqual(['the winner is']);
  });

  it('ignores a gap longer than the limit', () => {
    const m = mk();
    const first = said(10, 'the', 'winner');
    m.endUtterance(first);
    const lastEnd = first.at(-1)!.end;
    expect(m.process(said(lastEnd + MAX_UTTERANCE_GAP_SEC + 0.1, 'is', 'bob'))).toEqual([]);
    const again = mk();
    again.endUtterance(first);
    expect(again.process(said(lastEnd + MAX_UTTERANCE_GAP_SEC - 0.1, 'is', 'bob'))).toHaveLength(1);
  });

  it('does not report again a phrase that was wholly in the previous utterance', () => {
    const m = mk();
    const first = said(10, 'the', 'winner', 'is');
    expect(m.process(first)).toHaveLength(1);
    m.endUtterance(first);
    expect(m.process(said(12, 'bob', 'smith'))).toEqual([]);
  });

  it('keeps reporting words within the new utterance as before', () => {
    const m = mk();
    m.endUtterance(said(10, 'oh'));
    expect(m.process(said(11, 'oh', 'heck')).map((x) => x.text)).toEqual(['heck']);
  });

  it('needs times to judge the gap', () => {
    const m = mk();
    m.endUtterance([{ text: 'the' }, { text: 'winner' }]);
    expect(m.process([{ text: 'is' }])).toEqual([]);
  });

  it('forgets the previous utterance on reset', () => {
    const m = mk();
    m.endUtterance(said(10, 'the', 'winner'));
    m.reset();
    expect(m.process(said(11, 'is'))).toEqual([]);
  });

  it('looks only at the last words of a long utterance', () => {
    const m = mk();
    const long = said(0, 'the', 'winner', 'a', 'b', 'c', 'd', 'e', 'f');
    m.endUtterance(long);
    expect(m.process(said(long.at(-1)!.end + 1, 'is'))).toEqual([]);
  });
});
