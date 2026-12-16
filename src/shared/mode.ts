import type { SubsStatus } from './messages';

/** Fills the #mode indicator and the #subs detail line, which the popup and the full window share. */
export function showMode(s: SubsStatus | null): void {
  const mode = document.getElementById('mode')!;
  const subs = document.getElementById('subs')!;
  mode.hidden = subs.hidden = s === null;
  if (!s) return;
  mode.dataset.mode = s.mode;
  mode.textContent = {
    subtitles: 'Using subtitles, no delay',
    delay: `Using ${s.delaySec.toFixed(1)} s audio delay`,
    off: 'Muting is off, no delay',
  }[s.mode];
  subs.textContent = s.text;
}
