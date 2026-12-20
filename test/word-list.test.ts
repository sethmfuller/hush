/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import guide from '../src/guide/guide.html?raw';
import { fillGuide, WORD_LIST_MARKER, wordListHtml } from '../src/guide/word-list';
import { DEFAULT_WORD_GROUPS, DEFAULT_WORDS } from '../src/shared/blocked-words';

describe('guide word list', () => {
  it('renders each group under its title, words escaped', () => {
    const html = wordListHtml([
      { title: 'Fruit & veg', words: ['apple*', "pear's"] },
      { title: 'Other', words: ['<b>'] },
    ]);
    expect(html).toBe(
      '<details class="wordgroup"><summary>Fruit &amp; veg <span class="count">2</span></summary><ul class="wordlist"><li tabindex="0">apple*</li><li tabindex="0">pear&#39;s</li></ul></details>\n' +
        '<details class="wordgroup"><summary>Other <span class="count">1</span></summary><ul class="wordlist"><li tabindex="0">&lt;b&gt;</li></ul></details>',
    );
  });

  it('fills the marker in the real guide', () => {
    const filled = fillGuide(guide, DEFAULT_WORD_GROUPS);
    expect(filled).not.toContain(WORD_LIST_MARKER);
    expect(filled.match(/<li tabindex="0">/g)).toHaveLength(DEFAULT_WORDS.length);
  });

  it('refuses a page without exactly one marker', () => {
    expect(() => fillGuide('<p></p>', [])).toThrow();
    expect(() => fillGuide(WORD_LIST_MARKER + WORD_LIST_MARKER, [])).toThrow();
  });

  it('gives every group a title and words', () => {
    for (const g of DEFAULT_WORD_GROUPS) {
      expect(g.title.trim()).not.toBe('');
      expect(g.words.length).toBeGreaterThan(0);
    }
  });
});
