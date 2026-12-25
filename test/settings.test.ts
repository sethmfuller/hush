import { describe, expect, it } from 'vitest';
import { DEFAULTS, SCHEMA_VERSION, fromStored, resolveWords, toStored, type Settings } from '../src/shared/settings';

// Harmless stand-ins for the built-in list.
const defaults: Settings = { ...DEFAULTS, words: ['apple', 'banana', 'cherry'] };

describe('resolveWords', () => {
  it('puts added words first and drops removed ones', () => {
    expect(resolveWords(['apple', 'banana'], ['kiwi'], ['banana'])).toEqual(['kiwi', 'apple']);
  });
  it('lists a word once when it is added and also built in', () => {
    expect(resolveWords(['apple'], ['apple'], [])).toEqual(['apple']);
  });
});

describe('fromStored', () => {
  it('gives the defaults when nothing is saved', () => {
    expect(fromStored(undefined, defaults)).toEqual(defaults);
    expect(fromStored('junk', defaults)).toEqual(defaults);
  });

  it('applies saved changes to the built-in list', () => {
    const s = fromStored({ schemaVersion: 2, addedWords: ['kiwi'], removedWords: ['banana'] }, defaults);
    expect(s.words).toEqual(['kiwi', 'apple', 'cherry']);
  });

  it('picks up words added to the built-in list after the user edited theirs', () => {
    const saved = toStored({ ...defaults, words: ['kiwi', 'apple', 'cherry'] }, defaults);
    const later = { ...defaults, words: [...defaults.words, 'damson'] };
    expect(fromStored(saved, later).words).toEqual(['kiwi', 'apple', 'cherry', 'damson']);
  });

  it('reads the first format, which saved the whole list', () => {
    const s = fromStored({ words: ['kiwi', 'apple', 'cherry'], spoilersOn: true, delaySec: 2 }, defaults);
    expect(s.words).toEqual(['kiwi', 'apple', 'cherry']);
    expect(s.spoilersOn).toBe(true);
    expect(s.delaySec).toBe(2);
  });

  it('drops values of the wrong type or out of range', () => {
    const s = fromStored({ schemaVersion: 2, delaySec: 'slow', padSec: -1, spoilersOn: 'yes', bleep: 1, spoilerWords: ['ok', 3], addedWords: 'kiwi' }, defaults);
    expect(s).toEqual({ ...defaults, spoilerWords: ['ok'] });
  });
});

describe('toStored', () => {
  it('saves only the changes, under the current format', () => {
    expect(toStored({ ...defaults, words: ['kiwi', 'apple'], spoilerWords: ['who wins'] }, defaults)).toEqual({
      schemaVersion: SCHEMA_VERSION,
      delaySec: defaults.delaySec,
      padSec: defaults.padSec,
      subMarginSec: defaults.subMarginSec,
      spoilerWords: ['who wins'],
      spoilersOn: false,
      bleep: false,
      addedWords: ['kiwi'],
      removedWords: ['banana', 'cherry'],
    });
  });

  it('round-trips', () => {
    const s: Settings = { ...defaults, words: ['kiwi', 'cherry'], spoilersOn: true, bleep: true };
    expect(fromStored(toStored(s, defaults), defaults)).toEqual(s);
  });
});
