// The guide page's script: draws the banner's sound terrain and marks the sidebar link of the
// section being read.
import { createTerrain } from '../popup/terrain';
import { speechLevel } from './demo-speech';

// The rating link goes to the Chrome Web Store. Microsoft's policies don't allow references to other
// browsers, so leave it out in Edge.
if (navigator.userAgent.includes('Edg/')) document.getElementById('rate')?.remove();

// The banner plays made-up speech through the popup's terrain. Clicking it mutes a word.
const canvas = document.getElementById('hero-terrain');
const terrain = canvas instanceof HTMLCanvasElement ? createTerrain(canvas) : null;
if (canvas && terrain) {
  const start = performance.now();
  let frame = 0;
  const tick = (): void => {
    terrain.setLevel(speechLevel((performance.now() - start) / 1000));
    frame = still.matches ? 0 : requestAnimationFrame(tick);
  };
  terrain.setLevel(0.5); // shapes the still frame drawn with reduced motion
  terrain.setRunning(true);
  // Only animate while the banner is on screen, and not at all with reduced motion: the terrain
  // then draws one still frame.
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  new IntersectionObserver(([entry]) => {
    const visible = entry?.isIntersecting ?? false;
    terrain.setPaused(!visible);
    cancelAnimationFrame(frame);
    if (visible && !still.matches) frame = requestAnimationFrame(tick);
  }).observe(canvas);
  canvas.parentElement?.addEventListener('click', () => terrain.pulse());
}

const links = [...document.querySelectorAll<HTMLAnchorElement>('.toc ol a')];
const sections = links.flatMap((a) => {
  const h = document.getElementById(a.hash.slice(1));
  return h ? [{ link: a, heading: h }] : [];
});

/** A link just clicked, shown until the scroll it started ends. */
let pinned: HTMLAnchorElement | undefined;

/** The section being read: the last whose heading is above a line a third of the way down the window. */
function current(): HTMLAnchorElement | undefined {
  if (pinned) return pinned;
  const doc = document.documentElement;
  // At the bottom, the last sections may be too short to reach the line.
  if (window.scrollY + window.innerHeight >= doc.scrollHeight - 2) return sections.at(-1)?.link;
  const line = window.innerHeight / 3;
  let found: HTMLAnchorElement | undefined;
  for (const { link, heading } of sections) if (heading.getBoundingClientRect().top <= line) found = link;
  return found;
}

const list = document.querySelector<HTMLElement>('.toc ol');

let shown: HTMLAnchorElement | undefined;
function update(): void {
  const next = current();
  if (next !== shown) {
    shown?.removeAttribute('aria-current');
    next?.setAttribute('aria-current', 'location');
    shown = next;
  }
  // The rail ends at the bottom of the current link. Measured each time: the sidebar reflows on resize.
  const rail = next ? next.getBoundingClientRect().bottom - (list?.getBoundingClientRect().top ?? 0) : 0;
  list?.style.setProperty('--rail', `${Math.max(0, rail)}px`);
}

let queued = false;
function schedule(): void {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    update();
  });
}

// A clicked link is marked at once and kept while the page glides to its section, so the rail
// makes one move instead of following the smooth scroll through every section on the way.
for (const { link } of sections)
  link.addEventListener('click', () => {
    pinned = link;
    update();
  });
const unpin = (): void => {
  if (!pinned) return;
  pinned = undefined;
  schedule();
};
window.addEventListener('scrollend', unpin);
// Scrolling by hand takes over even if the glide had not ended (or never started).
for (const type of ['wheel', 'touchstart', 'keydown']) window.addEventListener(type, unpin, { passive: true });

window.addEventListener('scroll', schedule, { passive: true });
window.addEventListener('resize', schedule);
// Opening or closing a word-list section moves the headings below it.
document.addEventListener('toggle', schedule, true);
update();
