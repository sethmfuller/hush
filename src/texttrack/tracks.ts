// Picks a page's HTML5 text track and turns its cues into subtitle cues. Pure.
import type { Cue } from '../prime/ttml';

/** What the page script reads from each of `video.textTracks`. */
export interface TrackInfo {
  kind: string;
  language: string;
  label: string;
  mode: string;
}

/** What the page script reads from each cue. */
export interface RawCue {
  startTime: number;
  endTime: number;
  text: string;
}

const isEnglish = (t: TrackInfo): boolean => /^en(-|_|$)/i.test(t.language) || /\benglish\b/i.test(t.label);
/** A track that names no language may still be English; the sync check rejects it if it is not. */
const isUnnamed = (t: TrackInfo): boolean => !t.language && !t.label;

/**
 * The track to mute from, or -1: subtitles or captions in English, else one that names no language.
 * A track the viewer is already showing wins a tie, then the first.
 */
export function chooseTrack(tracks: TrackInfo[]): number {
  let best = -1;
  let score = 0;
  tracks.forEach((t, i) => {
    if (t.kind !== 'subtitles' && t.kind !== 'captions') return;
    const s = (isEnglish(t) ? 4 : isUnnamed(t) ? 2 : 0) + (t.mode === 'showing' ? 1 : 0);
    if (s > score) [best, score] = [i, s];
  });
  return best;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', lrm: '', rlm: '' };

/** A cue's text without WebVTT markup (<v Bob>, <i>, <00:01.000>), entities decoded, on one line. */
export function cueText(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** Subtitle cues in time order, leaving out empty or malformed ones. */
export function cuesFromTrack(raw: RawCue[]): Cue[] {
  return raw
    .filter((c) => Number.isFinite(c.startTime) && Number.isFinite(c.endTime) && c.endTime > c.startTime)
    .map((c) => ({ begin: c.startTime, end: c.endTime, text: cueText(c.text) }))
    .filter((c) => /[\p{L}\p{N}]/u.test(c.text))
    .sort((a, b) => a.begin - b.begin);
}

/** Names a track for `subs` messages. Stays the same while its cues load, so the file grows in place. */
export const trackId = (index: number, t: TrackInfo): string => `track:${index}:${t.language}:${t.label}`;
