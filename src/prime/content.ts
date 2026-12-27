// Isolated-world script on Prime Video: parses subtitle files found by hook-main.ts and
// reports the video's clock, so the audio engine can schedule mutes ahead of time.
import type { Message } from '../shared/messages';
import { OffReminder } from '../shared/off-reminder';
import { mainVideo } from '../shared/main-video';
import { pageData } from '../shared/page-message';
import { compileBlocklist, type Blocklist } from '../muter/match';
import { loadSettings, mutedEntries, SETTINGS_KEY } from '../shared/settings';
import { addedText, cleanCaption, isCurrentCue } from './captions';
import { parseTtml, type Cue } from './ttml';
import { followTitle, type PlayingVideo } from './title';

const sets: { id: string; cues: Cue[] }[] = [];
let note = 'No subtitle file seen yet. Turn on captions in the player to mute from those.';

function send(msg: Message): void {
  // Throws once the extension has been reloaded and this copy is orphaned.
  try {
    void chrome.runtime.sendMessage(msg).catch(() => {});
  } catch {
    clearInterval(timer);
  }
}

window.addEventListener('message', (e: MessageEvent<unknown>) => {
  const d = pageData(e, 'hush');
  if (!d) return;
  if (d.type === 'fs-call') {
    send({ target: 'background', type: 'page-log', text: `player called ${String(d.text).slice(0, 120)}` });
  } else if (d.type === 'note') {
    note = String(d.text).slice(0, 200);
    send({ target: 'background', type: 'subs-note', text: note });
  } else if (d.type === 'subtitle' && typeof d.text === 'string') {
    const set = { id: String(d.id), cues: parseTtml(d.text) };
    if (d.parsed) {
      // Text the player was parsing. Pieces of a stream may use their own clock, so only take whole files.
      const last = set.cues[set.cues.length - 1];
      if (!last || last.end - set.cues[0]!.begin < 300) return;
      if (sets.some((s) => s.cues.length === set.cues.length && s.cues[0]!.text === set.cues[0]!.text)) return;
    }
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
  if (m.target !== 'content') return;
  if (m.type === 'stopped') return offReminder.reset();
  send({ target: 'background', type: 'subs-note', text: note });
  for (const s of sets) send({ target: 'background', type: 'subs', ...s });
  wasIdle = false; // report the clock even if the video is paused
  tick();
});

const offReminder = new OffReminder();
let wasIdle = false;
let title: PlayingVideo | null = null;
function tick(): void {
  const v = mainVideo();
  const paused = !v || v.paused || v.seeking || v.readyState < 3;
  if (v && !paused) {
    // The next episode often plays in the same page, so say when the title changes.
    const t = followTitle(title, { el: v, duration: v.duration });
    title = t.title;
    if (t.changed) send({ target: 'background', type: 'new-title' });
  }
  const audible = offReminder.update(!paused && !v.muted && v.volume > 0, Date.now());
  if (audible !== null) send({ target: 'background', type: 'playing', on: audible });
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
for (const ev of ['play', 'playing', 'pause', 'seeking', 'seeked', 'ratechange', 'waiting']) document.addEventListener(ev, tick, true);

// ---- caption cleaning ----
// The class name is not documented by Amazon, so text that matches the current subtitle
// line is also treated as a caption. Observer callbacks run before the browser paints.
const CAPTION = '[class*="atvwebplayersdk-captions"]';
let isBlocked: Blocklist | null = null;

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

// The player's caption text element. Its words are sent on before they are cleaned.
const captionText = document.getElementsByClassName('atvwebplayersdk-captions-text');
let shown = '';

function readCaption(): void {
  const parts: string[] = [];
  for (const el of captionText) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) parts.push((walker.currentNode as Text).data);
  }
  const text = parts.join(' ');
  if (text === shown) return;
  const fresh = addedText(shown, text);
  shown = isBlocked ? cleanCaption(text, isBlocked) : text; // what the element will hold once cleaned
  const v = mainVideo();
  if (v && /\p{L}/u.test(fresh)) send({ target: 'background', type: 'caption', text: fresh, mediaTime: v.currentTime });
}

new MutationObserver((records) => {
  readCaption();
  if (!isBlocked) return;
  for (const r of records) {
    if (r.type === 'characterData') cleanNode(r.target as Text);
    else r.addedNodes.forEach(cleanTree);
  }
}).observe(document, { childList: true, characterData: true, subtree: true });

// A caption can be drawn before the video reports its position.
for (const ev of ['loadeddata', 'seeked', 'playing']) document.addEventListener(ev, () => cleanTree(document), true);

// Captions are always cleaned, even when the tab is not captured.
async function applyCaptionSettings(): Promise<void> {
  const s = await loadSettings();
  isBlocked = compileBlocklist(mutedEntries(s));
  cleanTree(document);
}
void applyCaptionSettings();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[SETTINGS_KEY]) void applyCaptionSettings();
});
