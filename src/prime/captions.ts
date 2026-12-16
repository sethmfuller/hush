// Blanks out blocked words in on-screen caption text. Pure.
import type { Cue } from './ttml';

type IsBlocked = (word: string) => boolean;
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’*]*/gu;

const BLANK = '___';

/** Text with each blocked word replaced by a blank. */
export function cleanCaption(text: string, isBlocked: IsBlocked): string {
  return text.replace(WORD, (w) => (isBlocked(w) ? BLANK : w));
}

const flat = (t: string): string => (t.toLowerCase().match(WORD) ?? []).join(' ');

/** True when `text` is all or part of a subtitle line playing near `mediaTime`. */
export function isCurrentCue(text: string, cues: Cue[], mediaTime: number, slackSec = 45): boolean {
  const t = flat(text);
  if (!t) return false;
  return cues.some((c) => c.begin <= mediaTime + slackSec && c.end >= mediaTime - slackSec && ` ${flat(c.text)} `.includes(` ${t} `));
}
