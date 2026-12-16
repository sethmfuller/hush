// Reports each subtitle-predicted mute once, when playback reaches it. Pure.
import type { MediaWindow } from './subtitles';

/** Clock corrections move the position back and forth slightly; only a bigger move counts as leaving a window. */
const LEAVE_SEC = 1;

export class StartedMutes {
  private reported = new Map<string, MediaWindow>();

  clear(): void {
    this.reported.clear();
  }

  /** Windows that contain `pos` (media seconds, sync offset removed) and were not reported yet. Replaying a scene reports them again. */
  update(windows: MediaWindow[], pos: number): MediaWindow[] {
    for (const [key, w] of this.reported) {
      if (pos < w.from - LEAVE_SEC || pos > w.to + LEAVE_SEC) this.reported.delete(key);
    }
    const started: MediaWindow[] = [];
    for (const w of windows) {
      if (pos < w.from || pos >= w.to) continue;
      const key = `${w.word}@${w.from}`;
      if (this.reported.has(key)) continue;
      this.reported.set(key, w);
      started.push(w);
    }
    return started;
  }
}
