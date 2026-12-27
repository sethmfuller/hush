// Isolated-world script on YouTube: parses the caption files found by hook-main.ts and reports
// the video's clock, so the audio engine can schedule mutes ahead of time.
import type { Message } from '../shared/messages';
import { OffReminder } from '../shared/off-reminder';
import { pageData } from '../shared/page-message';
import { compileBlocklist, type Blocklist } from '../muter/match';
import { cleanCaption } from '../prime/captions';
import type { Cue } from '../prime/ttml';
import { loadSettings, mutedEntries, SETTINGS_KEY } from '../shared/settings';
import { pageVideoId, parseTimedText } from './timedtext';

const NOTE_WAITING = 'No English captions loaded for this video yet.';
const NOTE_NONE = 'This video has no English captions.';
const NOTE_FAILED = 'Captions could not be loaded. Turn on English captions (CC) in the player to mute from those.';
const MAX_TRIES = 3;
const RETRY_MS = 6000;
/** A player that has just started reports captions as off until it has applied the viewer's choice. */
const SETTLE_MS = 3000;

/** Files for recent videos. An ad's captions, or the next video's, can arrive while another video is on the page. */
let files: { videoId: string; id: string; cues: Cue[] }[] = [];
let videoId: string | null = null;
/** Whether Hush is running on this tab. Captions are only switched on if it is. */
let active = false;
let tries = 0;
let lastTry = 0;
/** When the current video started to play, or went on after an ad. 0 if it is not on yet. */
let playingSince = 0;
let note = NOTE_WAITING;

function send(msg: Message): void {
  // Throws once the extension has been reloaded and this copy is orphaned.
  try {
    void chrome.runtime.sendMessage(msg).catch(() => {});
  } catch {
    clearInterval(timer);
  }
}

function sendFiles(): void {
  send({ target: 'background', type: 'subs-note', text: note });
  for (const f of files) if (f.videoId === videoId) send({ target: 'background', type: 'subs', id: f.id, cues: f.cues });
}

function setNote(text: string): void {
  note = text;
  send({ target: 'background', type: 'subs-note', text });
}

/** Have the player load the captions if it has not done so because they are off. */
function requestCaptions(): void {
  if (!active || Date.now() - playingSince < SETTLE_MS || tries > MAX_TRIES || Date.now() - lastTry < RETRY_MS || files.some((f) => f.videoId === videoId)) return;
  lastTry = Date.now();
  if (tries++ === MAX_TRIES) return setNote(NOTE_FAILED);
  window.postMessage({ source: 'hush-content', type: 'load-captions', videoId, firstTry: tries === 1 }, window.location.origin);
}

window.addEventListener('message', (e: MessageEvent<unknown>) => {
  const d = pageData(e, 'hush');
  if (!d) return;
  if (d.type === 'no-captions' && d.videoId === videoId) {
    tries = MAX_TRIES + 1;
    setNote(NOTE_NONE);
  }
  if (d.type !== 'timedtext' || typeof d.text !== 'string') return;
  const text = d.text;
  const file = { videoId: String(d.videoId), id: String(d.id), cues: [] as Cue[] };
  if (files.some((f) => f.id === file.id)) return;
  try {
    file.cues = parseTimedText(text);
  } catch {
    /* not the format expected; handled as an empty file */
  }
  if (!file.cues.length) return;
  files = [...files, file].slice(-10);
  if (file.videoId === videoId) send({ target: 'background', type: 'subs', id: file.id, cues: file.cues });
});

// Capture may start after the captions were loaded, so the service worker can ask again.
chrome.runtime.onMessage.addListener((m: Message) => {
  if (m.target !== 'content') return;
  active = m.type === 'resend';
  if (!active) return offReminder.reset();
  sendFiles();
  last = ''; // report the clock even if the video is paused
  tick();
});

const findPlayer = (): HTMLElement | null => document.getElementById(location.pathname.startsWith('/shorts/') ? 'shorts-player' : 'movie_player');

const offReminder = new OffReminder();
let last = '';
function tick(): void {
  const id = pageVideoId(location.href);
  if (id !== videoId) {
    // YouTube changes videos without loading a new page.
    videoId = id;
    last = '';
    tries = lastTry = playingSince = 0;
    note = NOTE_WAITING;
    send({ target: 'background', type: 'subs-reset' });
    sendFiles();
  }
  const player = findPlayer();
  watchCaptions(player);
  const v = player?.querySelector('video');
  // Ads count as playing here, so the icon does not change around them.
  const audible = offReminder.update(id !== null && !!v && !v.paused && !v.seeking && v.readyState >= 3 && !v.muted && v.volume > 0, Date.now());
  if (audible !== null) send({ target: 'background', type: 'playing', on: audible });
  // Ads play in the same video element but have their own clock and speech.
  const usable = id !== null && v && !player!.classList.contains('ad-showing');
  const state = !usable ? 'none' : v.paused || v.seeking || v.readyState < 3 ? 'paused' : 'playing';
  if (state !== 'playing' && state === last) return; // one message is enough while stopped
  last = state;
  if (!usable) {
    playingSince = 0;
    return send({ target: 'background', type: 'clock-lost' });
  }
  if (state === 'playing') playingSince ||= Date.now();
  send({
    target: 'background',
    type: 'clock',
    mediaTime: v.currentTime,
    epochMs: performance.timeOrigin + performance.now(),
    rate: v.playbackRate,
    paused: state === 'paused',
  });
  if (state === 'playing') requestCaptions();
}
const timer = setInterval(tick, 250);

// The icon loses its mark when the page is left, even if the page comes back from the back/forward cache.
window.addEventListener('pageshow', (e) => {
  if (e.persisted) offReminder.reset();
});

// Chrome does not always tell the extension when a captured tab goes fullscreen, so report it from
// the page. The service worker ignores this unless the tab is being captured.
document.addEventListener('fullscreenchange', () => {
  const el = document.fullscreenElement;
  send({ target: 'background', type: 'page-fullscreen', on: el !== null, pageHeight: innerHeight, screenHeight: screen.height });
  send({ target: 'background', type: 'page-log', text: `fullscreen element ${el ? el.tagName.toLowerCase() : 'none'}, page ${innerWidth}x${innerHeight}, screen ${screen.width}x${screen.height}` });
});
document.addEventListener('fullscreenerror', () => send({ target: 'background', type: 'page-log', text: 'fullscreen request refused' }));
for (const ev of ['loadstart', 'play', 'playing', 'pause', 'seeking', 'seeked', 'ratechange', 'waiting']) document.addEventListener(ev, tick, true);

// ---- caption cleaning ----
let isBlocked: Blocklist | null = null;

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
  isBlocked = compileBlocklist(mutedEntries(await loadSettings()));
  if (watched) cleanTree(watched);
}
void applyCaptionSettings();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[SETTINGS_KEY]) void applyCaptionSettings();
});
