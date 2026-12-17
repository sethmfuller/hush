// Notices when the Prime Video player moves on to another title, such as the next episode. Pure.

export interface PlayingVideo {
  /** The <video> element, compared by identity. */
  el: object;
  /** Seconds. */
  duration: number;
}

/** Shorter videos are ads, trailers and previews, which have no subtitle file of their own. */
const MIN_TITLE_SEC = 300;

/**
 * Follows the main video while it plays. `next` returns the title now playing and whether it
 * differs from the last one: another element, or the same element with another duration.
 * Ads and other short videos are skipped, so a title that resumes after an ad is the same title.
 */
export function followTitle(prev: PlayingVideo | null, cur: PlayingVideo): { title: PlayingVideo | null; changed: boolean } {
  if (!Number.isFinite(cur.duration) || cur.duration < MIN_TITLE_SEC) return { title: prev, changed: false };
  const changed = prev !== null && (cur.el !== prev.el || Math.abs(cur.duration - prev.duration) > 5);
  return { title: cur, changed };
}
