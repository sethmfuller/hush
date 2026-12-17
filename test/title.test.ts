import { describe, expect, it } from 'vitest';
import { followTitle } from '../src/prime/title';

describe('followTitle', () => {
  const player = {};
  const episode1 = { el: player, duration: 2700 };

  it('takes the first title without calling it a change', () => {
    expect(followTitle(null, episode1)).toEqual({ title: episode1, changed: false });
  });
  it('keeps the same title while it plays', () => {
    expect(followTitle(episode1, { el: player, duration: 2700.2 }).changed).toBe(false);
  });
  it('notices the next episode in the same player', () => {
    const next = { el: player, duration: 2580 };
    expect(followTitle(episode1, next)).toEqual({ title: next, changed: true });
  });
  it('notices a title in a new player', () => {
    expect(followTitle(episode1, { el: {}, duration: 2700 }).changed).toBe(true);
  });
  it('skips ads, so the title after them is the same one', () => {
    const ad = followTitle(episode1, { el: player, duration: 30 });
    expect(ad).toEqual({ title: episode1, changed: false });
    expect(followTitle(ad.title, episode1).changed).toBe(false);
  });
  it('skips videos without a known length', () => {
    expect(followTitle(episode1, { el: {}, duration: Number.POSITIVE_INFINITY })).toEqual({ title: episode1, changed: false });
    expect(followTitle(null, { el: {}, duration: Number.NaN }).title).toBeNull();
  });
});
