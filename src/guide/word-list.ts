// The guide page's copy of the built-in list, rendered at build time by build.mjs. Pure: no browser APIs.
import type { WordGroup } from '../shared/blocked-words';

/** Where build.mjs puts the list in guide.html. */
export const WORD_LIST_MARKER = '<!-- built-in word list -->';

const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * One collapsed section per group: its title and entry count, then its words. Each word can take
 * focus, so keyboard users can show it the way a pointer does.
 */
export function wordListHtml(groups: WordGroup[]): string {
  return groups
    .map((g) => {
      const items = g.words.map((w) => `<li tabindex="0">${escapeHtml(w)}</li>`).join('');
      const count = `<span class="count">${g.words.length}</span>`;
      return `<details class="wordgroup"><summary>${escapeHtml(g.title)} ${count}</summary><ul class="wordlist">${items}</ul></details>`;
    })
    .join('\n');
}

/** guide.html with the list in place of its marker. Throws if the marker is missing or repeated. */
export function fillGuide(html: string, groups: WordGroup[]): string {
  const parts = html.split(WORD_LIST_MARKER);
  if (parts.length !== 2) throw new Error(`guide.html must contain ${WORD_LIST_MARKER} exactly once`);
  return parts.join(wordListHtml(groups));
}
