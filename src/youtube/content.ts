// Isolated-world script on YouTube: parses the caption files found by hook-main.ts and reports
// the video's clock, so the audio engine can schedule mutes ahead of time.
import type { Message } from '../shared/messages';
import { compileBlocklist } from '../muter/match';
import { cleanCaption } from '../prime/captions';
import type { Cue } from '../prime/ttml';
import { loadSettings, SETTINGS_KEY } from '../shared/settings';
import { pageVideoId, parseTimedText } from './timedtext';

const NOTE = 'No English captions loaded for this video. Turn on captions (CC) in the player to mute from those.';

/** Files for recent videos. An ad's captions, or the next video's, can arrive while another video is on the page. */
let files: { videoId: string; id: string; cues: Cue[] }[] = [];
let videoId: string | null = null;

function send(msg: Message): void {
  // Throws once the extension has been reloaded and this copy is orphaned.
  try {
    void chrome.runtime.sendMessage(msg).catch(() => {});
  } catch {
    clearInterval(timer);
  }
}

function sendFiles(): void {
  send({ target: 'background', type: 'subs-note', text: NOTE });
  for (const f of files) if (f.videoId === videoId) send({ target: 'background', type: 'subs', id: f.id, cues: f.cues });
}

window.addEventListener('message', (e: MessageEvent) => {
  if (e.source !== window || e.data?.source !== 'hush' || e.data.type !== 'timedtext' || typeof e.data.text !== 'string') return;
  const file = { videoId: String(e.data.videoId), id: String(e.data.id), cues: [] as Cue[] };
  if (files.some((f) => f.id === file.id)) return;
  try {
    file.cues = parseTimedText(e.data.text);
  } catch {
    /* not the format expected; handled as an empty file */
  }
  if (!file.cues.length) return;
  files = [...files, file].slice(-10);
  if (file.videoId === videoId) send({ target: 'background', type: 'subs', id: file.id, cues: file.cues });
});

// Capture may start after the captions were loaded, so the service worker can ask again.
chrome.runtime.onMessage.addListener((m: Message) => {
  if (m.target !== 'content' || m.type !== 'resend') return;
  sendFiles();
  last = ''; // report the clock even if the video is paused
  tick();
});

const findPlayer = (): HTMLElement | null => document.getElementById(location.pathname.startsWith('/shorts/') ? 'shorts-player' : 'movie_player');

let last = '';
function tick(): void {
  const id = pageVideoId(location.href);
  if (id !== videoId) {
    // YouTube changes videos without loading a new page.
    videoId = id;
    last = '';
    send({ target: 'background', type: 'subs-reset' });
    sendFiles();
  }
  const player = findPlayer();
  watchCaptions(player);
  const v = player?.querySelector('video');
  // Ads play in the same video element but have their own clock and speech.
  const usable = id !== null && v && !player!.classList.contains('ad-showing');
  const state = !usable ? 'none' : v.paused || v.seeking || v.readyState < 3 ? 'paused' : 'playing';
  if (state !== 'playing' && state === last) return; // one message is enough while stopped
  last = state;
  if (!usable) return send({ target: 'background', type: 'clock-lost' });
  send({
    target: 'background',
    type: 'clock',
    mediaTime: v.currentTime,
    epochMs: performance.timeOrigin + performance.now(),
    rate: v.playbackRate,
    paused: state === 'paused',
  });
}
const timer = setInterval(tick, 250);
for (const ev of ['loadstart', 'play', 'playing', 'pause', 'seeking', 'seeked', 'ratechange', 'waiting']) document.addEventListener(ev, tick, true);

// ---- caption cleaning ----
let isBlocked: ((word: string) => boolean) | null = null;

function cleanTree(root: Node): void {
  if (!isBlocked) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n: Node | null = root instanceof Text ? root : walker.nextNode(); n; n = walker.nextNode()) {
    const node = n as Text;
    if (!node.parentElement?.closest('.ytp-caption-window-container')) continue;
    const cleaned = cleanCaption(node.data, isBlocked);
    if (cleaned !== node.data) node.data = cleaned;
  }
}

// Observer callbacks run before the browser paints.
const observer = new MutationObserver((records) => {
  for (const r of records) {
    if (r.type === 'characterData') cleanTree(r.target);
    else r.addedNodes.forEach(cleanTree);
  }
});
let watched: HTMLElement | null = null;
function watchCaptions(player: HTMLElement | null): void {
  if (player === watched) return;
  observer.disconnect();
  watched = player;
  if (!player) return;
  observer.observe(player, { childList: true, characterData: true, subtree: true });
  cleanTree(player);
}

// Captions are always cleaned, even when the tab is not captured.
async function applyCaptionSettings(): Promise<void> {
  isBlocked = compileBlocklist((await loadSettings()).words);
  if (watched) cleanTree(watched);
}
void applyCaptionSettings();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[SETTINGS_KEY]) void applyCaptionSettings();
});
