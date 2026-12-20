import { describe, expect, it } from 'vitest';
import { PAUSE_SEC, PHRASE_SEC, speechLevel } from '../src/guide/demo-speech';

describe('guide banner speech', () => {
  it('stays between 0 and 1', () => {
    for (let t = 0; t < 30; t += 0.01) {
      const level = speechLevel(t);
      expect(level).toBeGreaterThanOrEqual(0);
      expect(level).toBeLessThanOrEqual(1);
    }
  });

  it('is silent between phrases and loud within them', () => {
    expect(speechLevel(PHRASE_SEC + PAUSE_SEC / 2)).toBe(0);
    const peak = Math.max(...Array.from({ length: 200 }, (_, i) => speechLevel(0.5 + (i / 200) * (PHRASE_SEC - 1))));
    expect(peak).toBeGreaterThan(0.7);
  });
});
