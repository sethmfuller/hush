// Runs in the page's own world on Prime Video. Watches the player's responses for the subtitle
// list (or a subtitle file), loads the English file, and hands its text to content.ts.
// It only reads responses the page already receives, plus that one subtitle file. It never
// touches video, audio, licences or keys, and passes nothing else along.
import { chooseTrack, extractSubtitleTracks } from './tracks';

const PLAYBACK = /PlaybackResources/i;
const SUB_FILE = /\.(dfxp|ttml2?)(\?|#|$)/i;
const origFetch = window.fetch;
const seen = new Set<string>();

const key = (url: string): string => url.split(/[?#]/)[0]!;
const post = (m: Record<string, unknown>): void => window.postMessage({ source: 'hush', ...m }, window.location.origin);

/** Without this file the extension has to delay the audio, so a failed request is worth repeating. */
async function loadFile(url: string): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await origFetch.call(window, url, { credentials: 'omit' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      if (attempt === 4) throw err;
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
}

async function loadList(text: string): Promise<void> {
  const tracks = extractSubtitleTracks(JSON.parse(text));
  const track = chooseTrack(tracks, ['en']);
  if (!track) {
    post({ type: 'note', text: `Playback info seen, ${tracks.length} subtitle tracks, none in English` });
    return;
  }
  if (seen.has(key(track.url))) return;
  seen.add(key(track.url));
  try {
    post({ type: 'subtitle', id: key(track.url), text: await loadFile(track.url) });
  } catch (err) {
    seen.delete(key(track.url));
    post({ type: 'note', text: `Subtitle file failed to load: ${String(err)}` });
  }
}

function handle(url: string, text: string): void {
  if (PLAYBACK.test(url)) {
    loadList(text).catch((err) => post({ type: 'note', text: `Playback info not understood: ${String(err)}` }));
  } else if (SUB_FILE.test(url) && !seen.has(key(url))) {
    // The player loaded a subtitle file itself. Only use it if it says it is English.
    if (!/<tt\b[^>]*xml:lang=["']en/i.test(text.slice(0, 4000))) return;
    seen.add(key(url));
    post({ type: 'subtitle', id: key(url), text });
  }
}
const wanted = (url: string): boolean => PLAYBACK.test(url) || SUB_FILE.test(url);

window.fetch = async function (this: unknown, ...args: Parameters<typeof fetch>): Promise<Response> {
  const res = await origFetch.apply(window, args);
  try {
    const a = args[0];
    const url = a instanceof Request ? a.url : String(a);
    if (wanted(url)) res.clone().text().then((t) => handle(url, t)).catch((err) => post({ type: 'note', text: `Playback info could not be read: ${String(err)}` }));
  } catch {
    /* never disturb the page */
  }
  return res;
};

// However subtitles reach the player, it parses them here.
const origParse = DOMParser.prototype.parseFromString;
DOMParser.prototype.parseFromString = function (this: DOMParser, ...args: Parameters<DOMParser['parseFromString']>): Document {
  try {
    const text = args[0] as unknown;
    if (typeof text === 'string' && text.length > 2000) {
      const root = text.slice(0, 4000).match(/<tt\b[^>]*>/i)?.[0];
      const lang = root?.match(/xml:lang=["']([^"']*)/i)?.[1];
      if (root && (!lang || /^en/i.test(lang))) post({ type: 'subtitle', id: `parsed:${text.length}`, text, parsed: true });
    }
  } catch {
    /* never disturb the page */
  }
  return origParse.apply(this, args);
};

const origOpen = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: unknown[]): void {
  const url = String(args[1]);
  if (wanted(url)) {
    this.addEventListener('load', () => {
      try {
        const r: unknown = this.responseType === '' || this.responseType === 'text' ? this.responseText : this.response;
        if (typeof r === 'string') handle(url, r);
        else if (r instanceof ArrayBuffer) handle(url, new TextDecoder().decode(r));
        else if (r instanceof Blob) void r.text().then((t) => handle(url, t));
        else if (r && typeof r === 'object') handle(url, JSON.stringify(r));
      } catch {
        /* never disturb the page */
      }
    });
  }
  return (origOpen as (...a: unknown[]) => void).apply(this, args);
};
