// Decides when a page has been playing sound, or has stopped, for long enough to say so. The
// service worker marks the icon OFF while it plays in a tab that Hush is not running on. Pure.

/** How long playback must last, or stay stopped, first. Seeking and buffering would make the icon flicker. */
export const SETTLE_MS = 1500;

export class OffReminder {
  private playing = false;
  private since = 0;
  private reported = false;

  /** Whether the video is playing with sound, asked often. Returns what to report, or null if nothing changed. */
  update(playing: boolean, now: number): boolean | null {
    if (playing !== this.playing) {
      this.playing = playing;
      this.since = now;
    }
    if (playing === this.reported || now - this.since < SETTLE_MS) return null;
    return (this.reported = playing);
  }

  /** The icon no longer shows what was reported, so report again if the video is playing. */
  reset(): void {
    this.reported = false;
  }
}
