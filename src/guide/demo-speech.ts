// Made-up speech for the guide's banner: a level that rises and falls like someone talking.
// Pure: no browser APIs.

/** A phrase of speech followed by a pause, in seconds. */
export const PHRASE_SEC = 2.6;
export const PAUSE_SEC = 0.9;
const CYCLE_SEC = PHRASE_SEC + PAUSE_SEC;

/** The output level at `t` seconds, 0 to 1: syllables about four a second, silent between phrases. */
export function speechLevel(t: number): number {
  const into = ((t % CYCLE_SEC) + CYCLE_SEC) % CYCLE_SEC;
  if (into >= PHRASE_SEC) return 0;
  // Fade each phrase in and out so it does not start or stop on a jump.
  const edge = Math.min(1, into / 0.25, (PHRASE_SEC - into) / 0.25);
  const syllable = Math.abs(Math.sin(Math.PI * 4.1 * t)) ** 1.5;
  const stress = 0.75 + 0.25 * Math.sin(1.7 * t);
  return Math.min(1, edge * (0.3 + 0.7 * syllable * stress));
}
