// Blanks out blocked words in on-screen caption text. Pure.
import { findBlocked, type Blocklist } from '../muter/match';
import type { Cue } from './ttml';

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’*]*/gu;

const BLANK = '___';

/** Text with each blocked word or phrase replaced by a blank. */
export function cleanCaption(text: string, list: Blocklist): string {
  const words = [...text.matchAll(WORD)];
  let out = '';
  let at = 0;
  for (const { first, last } of findBlocked(words.map((m) => m[0]), list)) {
    const from = words[first]!.index;
    const lastWord = words[last]!;
    out += text.slice(at, from) + BLANK;
    at = lastWord.index + lastWord[0].length;
  }
  return out + text.slice(at);
}

const flat = (t: string): string => (t.toLowerCase().match(WORD) ?? []).join(' ');

/** True when `text` is all or part of a subtitle line playing near `mediaTime`. */
export function isCurrentCue(text: string, cues: Cue[], mediaTime: number, slackSec = 45): boolean {
  const t = flat(text);
  if (!t) return false;
  return cues.some((c) => c.begin <= mediaTime + slackSec && c.end >= mediaTime - slackSec && ` ${flat(c.text)} `.includes(` ${t} `));
}

/** What `next` adds to the caption already shown, since some captions build up line by line. */
export function addedText(prev: string, next: string): string {
  return (prev && next.startsWith(prev) ? next.slice(prev.length) : next).trim();
}

/** Seconds of speech per character, on the slow side of normal so that late words are covered. */
const SEC_PER_CHAR = 0.08;

/** A cue for a caption that has just appeared. Its end is not known yet, so it is estimated from the length. */
export function cueFromCaption(text: string, begin: number): Cue {
  return { begin, end: begin + Math.max(1, text.length * SEC_PER_CHAR), text };
}
