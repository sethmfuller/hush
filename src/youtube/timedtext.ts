// Reads YouTube's caption files (the "json3" format) and the addresses they come from. Pure.
import { MASKED } from '../muter/subtitles';
import type { Cue } from '../prime/ttml';

interface Seg {
  utf8?: string;
  /** Start within the event. Only auto-generated captions have it, one word per segment. */
  tOffsetMs?: number;
}
interface Event {
  tStartMs?: number;
  dDurationMs?: number;
  segs?: Seg[];
}

/** YouTube writes "[ __ ]" for words it censors; people who write captions use "f***" or "f*ck". */
const YT_MASK = /\[\s*_{2,}\s*\]/g;
const STARRED = /^(?:[a-z]*\*{2,}[a-z]*|[a-z]+\*[a-z]+)$/i;
/** Sound descriptions such as [Music], and the ">>" that marks a new speaker. */
const NOT_SPEECH = /\[(?!__\])[^\]]*\]|>>+/g;

const words = (text: string): string[] =>
  text
    .replace(/[\u200b\u200e\u200f\ufeff]/g, '')
    .replace(YT_MASK, ` ${MASKED} `)
    .replace(NOT_SPEECH, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      const bare = w.replace(/^[^\p{L}\p{N}*]+|[^\p{L}\p{N}*]+$/gu, '');
      return STARRED.test(bare) ? MASKED : w;
    });

/** Cues from a json3 caption file. Throws if the text is not JSON. */
export function parseTimedText(json: string): Cue[] {
  const events = (JSON.parse(json) as { events?: Event[] } | null)?.events;
  if (!Array.isArray(events)) return [];
  const cues: Cue[] = [];
  for (const e of events) {
    if (typeof e.tStartMs !== 'number' || !e.dDurationMs || !Array.isArray(e.segs)) continue;
    const begin = e.tStartMs / 1000;
    const end = begin + e.dDurationMs / 1000;
    const segs = e.segs;
    if (!segs.some((s) => s.tOffsetMs !== undefined)) {
      const text = words(segs.map((s) => s.utf8 ?? '').join('')).join(' ');
      if (text) cues.push({ begin, end, text });
      continue;
    }
    const text: string[] = [];
    const starts: number[] = [];
    segs.forEach((s, i) => {
      const ws = words(s.utf8 ?? '');
      const from = begin + (s.tOffsetMs ?? 0) / 1000;
      const next = segs[i + 1];
      const to = next ? begin + (next.tOffsetMs ?? 0) / 1000 : end;
      ws.forEach((w, k) => {
        text.push(w);
        starts.push(from + (k / ws.length) * Math.max(0, to - from));
      });
    });
    if (text.length) cues.push({ begin, end, text: text.join(' '), starts });
  }
  cues.sort((a, b) => a.begin - b.begin);
  // Auto-generated lines stay up while the next one is spoken, so end each where the next begins.
  return cues.map((c, i) => {
    const next = cues[i + 1];
    return c.starts && next && next.begin > c.begin && next.begin < c.end ? { ...c, end: next.begin } : c;
  });
}

/**
 * Which video a caption request is for, and an ID for the file. Null if it is not a caption
 * file, or is not in the language spoken: only untranslated English is of use.
 */
export function captionRequest(url: string, base: string): { videoId: string; id: string } | null {
  let u: URL;
  try {
    u = new URL(url, base);
  } catch {
    return null;
  }
  if (u.pathname !== '/api/timedtext') return null;
  const q = u.searchParams;
  const videoId = q.get('v');
  const lang = q.get('lang') ?? '';
  if (!videoId || !/^en\b/i.test(lang) || q.get('tlang')) return null;
  return { videoId, id: [videoId, lang, q.get('kind') ?? '', q.get('name') ?? ''].join('/') };
}

export interface CaptionTrack {
  languageCode: string;
  /** 'asr' for auto-generated captions. */
  kind?: string;
  translationLanguage?: unknown;
}

export const isEnglish = (t: Partial<CaptionTrack>): boolean => /^en\b/i.test(t.languageCode ?? '') && !t.translationLanguage;

/** The English captions to load: written ones before auto-generated ones. */
export function chooseCaptions(tracks: CaptionTrack[]): CaptionTrack | null {
  const english = tracks.filter(isEnglish);
  return english.find((t) => t.kind !== 'asr') ?? english[0] ?? null;
}

/** The video a page address is for, or null on pages such as the home page. */
export function pageVideoId(url: string): string | null {
  const u = new URL(url);
  if (u.pathname === '/watch') return u.searchParams.get('v');
  return u.pathname.match(/^\/shorts\/([\w-]+)/)?.[1] ?? null;
}
