// Minimal TTML/DFXP reader for subtitle cues. Pure (no DOM), so it runs anywhere.
export interface Cue {
  begin: number;
  end: number;
  text: string;
  /** When each word of `text` (split at spaces) starts, if the file says so. Otherwise it is estimated. */
  starts?: number[];
}

interface TimeBase {
  tickRate: number;
  frameRate: number;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });

/** Clock time (hh:mm:ss.fff), frames (hh:mm:ss:ff) or offset time (12.5s, 300ms, 3t, 10f). */
export function parseTtmlTime(v: string, tb: TimeBase = { tickRate: 1, frameRate: 30 }): number | null {
  const s = v.trim();
  let m = s.match(/^(\d+):(\d{2}):(\d{2})(?:[.,](\d+))?$/);
  if (m) return +m[1]! * 3600 + +m[2]! * 60 + +m[3]! + (m[4] ? +`0.${m[4]}` : 0);
  m = s.match(/^(\d+):(\d{2}):(\d{2}):(\d+)(?:\.\d+)?$/);
  if (m) return +m[1]! * 3600 + +m[2]! * 60 + +m[3]! + +m[4]! / tb.frameRate;
  m = s.match(/^(\d+(?:\.\d+)?)(h|ms|m|s|f|t)$/);
  if (m) {
    const n = +m[1]!;
    switch (m[2]) {
      case 'h': return n * 3600;
      case 'm': return n * 60;
      case 's': return n;
      case 'ms': return n / 1000;
      case 'f': return n / tb.frameRate;
      case 't': return n / tb.tickRate;
    }
  }
  return null;
}

const attrs = (s: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1]!.replace(/^.*:/, '')] = m[2] ?? m[3] ?? '';
  return out;
};

const plainText = (inner: string): string =>
  decode(inner.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

export function parseTtml(xml: string): Cue[] {
  const src = xml.replace(/<!--[\s\S]*?-->/g, '');
  const root = attrs(src.match(/<tt\b([^>]*)>/i)?.[1] ?? '');
  const tb: TimeBase = { tickRate: Number(root.tickRate) || 1, frameRate: Number(root.frameRate) || 30 };
  const cues: Cue[] = [];

  for (const pm of src.matchAll(/<p\b([^>]*?)(?<!\/)>([\s\S]*?)<\/p>/gi)) {
    const a = attrs(pm[1]!);
    const begin = a.begin !== undefined ? parseTtmlTime(a.begin, tb) : null;
    let end = a.end !== undefined ? parseTtmlTime(a.end, tb) : null;
    if (end === null && begin !== null && a.dur !== undefined) {
      const d = parseTtmlTime(a.dur, tb);
      if (d !== null) end = begin + d;
    }
    if (begin === null || end === null || end <= begin) continue;
    const inner = pm[2]!;

    // Spans with their own timing become separate cues. Times are relative to the paragraph
    // per spec; some files write absolute times instead, which show as a begin past the paragraph's.
    const timed: Cue[] = [];
    for (const sm of inner.matchAll(/<span\b([^>]*?)(?<!\/)>([\s\S]*?)<\/span>/gi)) {
      const sa = attrs(sm[1]!);
      if (sa.begin === undefined) continue;
      const sb = parseTtmlTime(sa.begin, tb);
      const se = sa.end !== undefined ? parseTtmlTime(sa.end, tb) : null;
      const text = plainText(sm[2]!);
      if (sb === null || !text) continue;
      const base = begin > 0 && sb >= begin - 0.001 ? 0 : begin;
      timed.push({ begin: base + sb, end: se !== null ? base + se : end, text });
    }
    if (timed.length) {
      cues.push(...timed);
      continue;
    }
    const text = plainText(inner);
    if (text) cues.push({ begin, end, text });
  }
  return cues.sort((x, y) => x.begin - y.begin);
}

/**
 * Whether text is a TTML document that may be English: its root names English, or names no
 * language at all. Only the start is read, since the root element comes first.
 */
export function mayBeEnglishTtml(text: string): boolean {
  const root = text.slice(0, 4000).match(/<tt\b[^>]*>/i)?.[0];
  if (!root) return false;
  const lang = root.match(/xml:lang=["']([^"']*)/i)?.[1];
  return !lang || /^en\b/i.test(lang);
}
