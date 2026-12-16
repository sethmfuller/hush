import { describe, expect, it } from 'vitest';
import { compileBlocklist } from '../src/muter/match';
import { DEFAULT_WORDS } from '../src/shared/blocked-words';

describe('built-in word list', () => {
  const blocked = compileBlocklist(DEFAULT_WORDS);
  it('matches every entry', () => {
    expect(DEFAULT_WORDS.length).toBeGreaterThan(0);
    for (const w of DEFAULT_WORDS) expect(blocked(w.replaceAll('*', ''))).toBe(true);
  });
  it('leaves everyday lookalikes alone', () => {
    for (const w of ['class', 'assume', 'pass', 'hello', 'shell', 'scrape', 'Dickens', 'shirt']) expect(blocked(w)).toBe(false);
  });
});
