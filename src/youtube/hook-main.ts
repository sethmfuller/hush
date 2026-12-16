// Runs in the page's own world on YouTube. Hands the caption files that the player loads to
// content.ts. It cannot load them itself: YouTube answers with an empty file unless the request
// carries a token that only the player has. It only reads responses and passes nothing else along.
import { captionRequest } from './timedtext';

const post = (m: Record<string, unknown>): void => window.postMessage({ source: 'hush', ...m }, window.location.origin);

/** A live stream's captions arrive in pieces, too late to plan mutes from. */
function isLive(videoId: string): boolean {
  const player = document.getElementById('movie_player') as (HTMLElement & { getVideoData?: () => { video_id?: string; isLive?: boolean } }) | null;
  const data = player?.getVideoData?.();
  return data?.video_id === videoId && data.isLive === true;
}

function handle(url: string, text: string): void {
  const req = captionRequest(url, window.location.href);
  if (req && text && !isLive(req.videoId)) post({ type: 'timedtext', ...req, text });
}
const wanted = (url: string): boolean => captionRequest(url, window.location.href) !== null;

const origFetch = window.fetch;
window.fetch = async function (this: unknown, ...args: Parameters<typeof fetch>): Promise<Response> {
  const res = await origFetch.apply(window, args);
  try {
    const a = args[0];
    const url = a instanceof Request ? a.url : String(a);
    if (wanted(url)) res.clone().text().then((t) => handle(url, t)).catch(() => {});
  } catch {
    /* never disturb the page */
  }
  return res;
};

const origOpen = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: unknown[]): void {
  try {
    const url = String(args[1]);
    if (wanted(url)) {
      this.addEventListener(
        'load',
        () => {
          try {
            const r: unknown = this.responseType === '' || this.responseType === 'text' ? this.responseText : this.response;
            if (typeof r === 'string') handle(url, r);
            else if (r instanceof ArrayBuffer) handle(url, new TextDecoder().decode(r));
            else if (r && typeof r === 'object' && !(r instanceof Blob)) handle(url, JSON.stringify(r));
          } catch {
            /* never disturb the page */
          }
        },
        { once: true },
      );
    }
  } catch {
    /* never disturb the page */
  }
  return (origOpen as (...a: unknown[]) => void).apply(this, args);
};
