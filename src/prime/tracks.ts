// Finds subtitle tracks in a playback-resources JSON response and picks one. Pure.
export interface SubTrack {
  url: string;
  lang: string;
  name: string;
}

const LANG_KEYS = ['languageCode', 'language', 'locale', 'languageTag'];
const NAME_KEYS = ['displayName', 'name', 'label', 'trackName'];
const pick = (o: Record<string, unknown>, keys: string[]): string => {
  for (const k of keys) if (typeof o[k] === 'string' && o[k]) return o[k] as string;
  return '';
};

/**
 * Walks the JSON looking for arrays of {url, languageCode...} objects that sit under a key
 * mentioning subtitles, timed text or captions (so audio and video tracks are ignored).
 */
export function extractSubtitleTracks(json: unknown): SubTrack[] {
  const out = new Map<string, SubTrack>();
  const walk = (v: unknown, underSubs: boolean, depth: number): void => {
    if (depth > 12 || v === null || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      for (const item of v) {
        if (underSubs && item && typeof item === 'object') {
          const o = item as Record<string, unknown>;
          const url = typeof o.url === 'string' ? o.url : '';
          const lang = pick(o, LANG_KEYS);
          if (/^https?:\/\//i.test(url) && lang) out.set(url, { url, lang, name: pick(o, NAME_KEYS) });
        }
        walk(item, underSubs, depth + 1);
      }
      return;
    }
    for (const [k, child] of Object.entries(v as Record<string, unknown>)) walk(child, underSubs || /subtitle|timedtext|caption/i.test(k), depth + 1);
  };
  walk(json, false, 0);
  return [...out.values()];
}

const SDH = /sdh|\bcc\b|\[cc\]|hearing|caption/i;
const FORCED = /forced|narrat|signs?\b/i;

/** First matching language in `prefs` order; plain subtitles before SDH/CC; forced-only tracks last. */
export function chooseTrack(tracks: SubTrack[], prefs: string[]): SubTrack | null {
  for (const p of prefs.map((x) => x.toLowerCase())) {
    const m = tracks.filter((t) => t.lang.toLowerCase().replace('_', '-').startsWith(p));
    if (!m.length) continue;
    const rank = (t: SubTrack): number => (FORCED.test(t.name) ? 2 : SDH.test(t.name) ? 1 : 0);
    return [...m].sort((a, b) => rank(a) - rank(b))[0]!;
  }
  return null;
}
