// Finds a page's main video. Uses the DOM, so only content scripts import it.

/** The main player: prefer one that is playing, then the largest. */
export function mainVideo(): HTMLVideoElement | null {
  let best: HTMLVideoElement | null = null;
  let score = -1;
  for (const v of document.querySelectorAll('video')) {
    if (v.readyState === 0) continue;
    const s = (v.paused ? 0 : 1e9) + v.clientWidth * v.clientHeight;
    if (s > score) [best, score] = [v, s];
  }
  return best;
}
