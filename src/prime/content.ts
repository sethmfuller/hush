// Isolated-world script on Prime Video: parses subtitle files found by hook-main.ts and
// reports the video's clock, so the audio engine can schedule mutes ahead of time.
import type { Message } from '../shared/messages';
import { compileBlocklist } from '../muter/match';
import { loadSettings, SETTINGS_KEY } from '../shared/settings';
import { cleanCaption, isCurrentCue } from './captions';
import { parseTtml, type Cue } from './ttml';

const sets: { id: string; cues: Cue[] }[] = [];
let note = '';

function send(msg: Message): void {
  // Throws once the extension has been reloaded and this copy is orphaned.
  try {
    void chrome.runtime.sendMessage(msg).catch(() => {});
  } catch {
    clearInterval(timer);
  }
}

window.addEventListener('message', (e: MessageEvent) => {
  if (e.source !== window || e.data?.source !== 'profanity-muter') return;
  if (e.data.type === 'note') {
    note = String(e.data.text).slice(0, 200);
    send({ target: 'background', type: 'subs-note', text: note });
  } else if (e.data.type === 'subtitle' && typeof e.data.text === 'string') {
    const set = { id: String(e.data.id), cues: parseTtml(e.data.text) };
    if (!set.cues.length) {
      note = 'Subtitle file loaded but no lines could be read';
      send({ target: 'background', type: 'subs-note', text: note });
      return;
    }
    sets.push(set);
    if (sets.length > 6) sets.shift();
    send({ target: 'background', type: 'subs', ...set });
    cleanTree(document); // a caption may already be showing
  }
});

// Capture may start after the subtitles were found, so the service worker can ask again.
chrome.runtime.onMessage.addListener((m: Message) => {
  if (m.target !== 'content' || m.type !== 'resend') return;
  if (note) send({ target: 'background', type: 'subs-note', text: note });
  for (const s of sets) send({ target: 'background', type: 'subs', ...s });
  tick();
});

/** The main player: prefer one that is playing, then the largest. */
function mainVideo(): HTMLVideoElement | null {
  let best: HTMLVideoElement | null = null;
  let score = -1;
  for (const v of document.querySelectorAll('video')) {
    if (v.readyState === 0) continue;
    const s = (v.paused ? 0 : 1e9) + v.clientWidth * v.clientHeight;
    if (s > score) [best, score] = [v, s];
  }
  return best;
}

let wasIdle = false;
function tick(): void {
  const v = mainVideo();
  const paused = !v || v.paused || v.seeking || v.readyState < 3;
  if (paused && wasIdle) return; // one message is enough while stopped
  wasIdle = paused;
  send({
    target: 'background',
    type: 'clock',
    mediaTime: v?.currentTime ?? 0,
    epochMs: performance.timeOrigin + performance.now(),
    rate: v?.playbackRate ?? 1,
    paused,
  });
}
const timer = setInterval(tick, 250);
for (const ev of ['play', 'playing', 'pause', 'seeking', 'seeked', 'ratechange', 'waiting']) document.addEventListener(ev, tick, true);

// ---- caption cleaning ----
// The class name is not documented by Amazon, so text that matches the current subtitle
// line is also treated as a caption. Observer callbacks run before the browser paints.
const CAPTION = '[class*="atvwebplayersdk-captions"]';
let isBlocked: ((word: string) => boolean) | null = null;

function cleanNode(node: Text): void {
  if (!isBlocked) return;
  const cleaned = cleanCaption(node.data, isBlocked);
  if (cleaned === node.data) return;
  const el = node.parentElement;
  if (!el || el.closest('script,style,textarea,[contenteditable]')) return;
  if (!el.closest(CAPTION)) {
    const t = mainVideo()?.currentTime ?? 0;
    if (!sets.some((s) => isCurrentCue(node.data, s.cues, t))) return;
  }
  node.data = cleaned;
}

function cleanTree(root: Node): void {
  if (root instanceof Text) return cleanNode(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) cleanNode(walker.currentNode as Text);
}

new MutationObserver((records) => {
  if (!isBlocked) return;
  for (const r of records) {
    if (r.type === 'characterData') cleanNode(r.target as Text);
    else r.addedNodes.forEach(cleanTree);
  }
}).observe(document, { childList: true, characterData: true, subtree: true });

// A caption can be drawn before the video reports its position.
for (const ev of ['loadeddata', 'seeked', 'playing']) document.addEventListener(ev, () => cleanTree(document), true);

async function applyCaptionSettings(): Promise<void> {
  const s = await loadSettings();
  isBlocked = s.enabled && s.cleanCaptions ? compileBlocklist(s.words) : null;
  if (isBlocked) cleanTree(document);
}
void applyCaptionSettings();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[SETTINGS_KEY]) void applyCaptionSettings();
});
