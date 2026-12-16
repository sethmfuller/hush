// Runs in the page's own world on YouTube. Hands the caption files that the player loads to
// content.ts. It cannot load them itself: YouTube answers with an empty file unless the request
// carries a token that only the player has. So when content.ts asks for captions that are not on,
// it switches them on, unseen, until the player has loaded the file.
import { pageData } from '../shared/page-message';
import { captionRequest, chooseCaptions, isEnglish, type CaptionTrack } from './timedtext';

/** The parts of YouTube's undocumented player API used here. */
interface Player extends HTMLElement {
  getVideoData?: () => { video_id?: string; isLive?: boolean };
  getPlayerResponse?: () => { captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: CaptionTrack[] } } } | null;
  getOption?: (module: 'captions', option: 'track') => Partial<CaptionTrack> | undefined;
  setOption?: (module: 'captions', option: 'track', value: object) => void;
}

const post = (m: Record<string, unknown>): void => window.postMessage({ source: 'hush', ...m }, window.location.origin);

const LOAD_TIMEOUT_MS = 5000;
let loading: { videoId: string; done: () => void } | null = null;

/** YouTube's saved caption choices, which switching captions would otherwise change. */
function savedChoices(): () => void {
  const isChoice = (k: string): boolean => /^yt-player-.*caption/.test(k);
  const stores = [localStorage, sessionStorage].map((store) => ({ store, entries: Object.entries(store).filter(([k]) => isChoice(k)) as [string, string][] }));
  return () => {
    for (const { store, entries } of stores) {
      for (const k of Object.keys(store)) if (isChoice(k)) store.removeItem(k);
      for (const [k, v] of entries) store.setItem(k, v);
    }
  };
}

/** Whether the viewer last turned captions off. If not, the player may still be about to turn them on itself. */
function savedAsOff(): boolean {
  try {
    return (JSON.parse(localStorage.getItem('yt-player-caption-persistence') ?? '{}') as { data?: string }).data === 'false';
  } catch {
    return false;
  }
}

async function loadCaptions(videoId: string, firstTry: boolean): Promise<void> {
  if (loading) return;
  const player = [...document.querySelectorAll<Player>('#movie_player, #shorts-player')].find((p) => p.getVideoData?.().video_id === videoId);
  if (!player?.getOption || !player.setOption || player.classList.contains('ad-showing') || isLive(videoId)) return;
  const tracks = player.getPlayerResponse?.()?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  const track = chooseCaptions(tracks);
  if (!track) return post({ type: 'no-captions', videoId });
  const before = player.getOption('captions', 'track') ?? {};
  if (isEnglish(before)) return; // already on, so the player is loading the file itself

  if (firstTry && before.languageCode === undefined && !savedAsOff()) return;

  const restoreChoices = savedChoices();
  const hide = document.createElement('style');
  hide.textContent = '.ytp-caption-window-container { visibility: hidden !important; }';
  document.documentElement.append(hide);
  try {
    await new Promise<void>((resolve) => {
      loading = { videoId, done: resolve };
      setTimeout(resolve, LOAD_TIMEOUT_MS);
      player.setOption!('captions', 'track', { languageCode: track.languageCode, ...(track.kind ? { kind: track.kind } : {}) });
    });
  } finally {
    loading = null;
    try {
      player.setOption('captions', 'track', before);
      restoreChoices();
    } finally {
      // The player draws the line it has just loaded a moment later.
      setTimeout(() => hide.remove(), 300);
    }
  }
}

window.addEventListener('message', (e: MessageEvent<unknown>) => {
  const d = pageData(e, 'hush-content');
  if (!d || d.type !== 'load-captions') return;
  loadCaptions(String(d.videoId), d.firstTry === true).catch(() => {});
});

/** A live stream's captions arrive in pieces, too late to plan mutes from. */
function isLive(videoId: string): boolean {
  const data = document.querySelector<Player>('#movie_player')?.getVideoData?.();
  return data?.video_id === videoId && data.isLive === true;
}

function handle(url: string, text: string): void {
  const req = captionRequest(url, window.location.href);
  if (!req || !text) return;
  if (!isLive(req.videoId)) post({ type: 'timedtext', ...req, text });
  if (loading?.videoId === req.videoId) loading.done();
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
