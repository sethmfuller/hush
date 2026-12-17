import { describe, expect, it } from 'vitest';
import { fitsCues, matchOffset, OffsetEstimator, SubtitleSync } from '../src/muter/calibrate';

const say = (text: string, start: number) => text.split(' ').map((t, i) => ({ text: t, start: start + i * 0.3 }));
const cues = [
  { begin: 10, end: 12, text: 'Where were you last night?' },
  { begin: 13, end: 15, text: 'I was at the theater, alone.' },
  { begin: 40, end: 42, text: 'We have to leave right now.' },
  { begin: 50, end: 52, text: 'Nobody told me about the train.' },
];

describe('matchOffset', () => {
  it('returns audio minus subtitle time', () => {
    expect(matchOffset(cues, say('where were you last night', 10.4))).toBeCloseTo(0.4, 6);
  });
  it('finds a cue in the middle of a longer utterance', () => {
    expect(matchOffset(cues, say('um okay so where were you last night buddy', 9.3))).toBeCloseTo(0.2, 6);
  });
  it('tolerates a dropped word', () => {
    expect(matchOffset(cues, say('we have to leave now', 40.1))).toBeCloseTo(0.1, 6);
  });
  it('finds large offsets within the search range only', () => {
    expect(matchOffset(cues, say('we have to leave right now', 70))).toBeCloseTo(30, 6);
    expect(matchOffset(cues, say('we have to leave right now', 300))).toBeNull();
  });
  it('rejects weak overlap and short phrases', () => {
    expect(matchOffset(cues, say('where is the blue cat', 10))).toBeNull();
    expect(matchOffset(cues, say('where were', 10))).toBeNull();
  });
});

describe('fitsCues', () => {
  it('accepts badly recognized speech with a few longer words in the right place', () => {
    const heard = say('when were blue last night', 10.2);
    expect(matchOffset(cues, heard)).toBeNull();
    expect(fitsCues(cues, heard, 0)).toBe(true);
  });
  it('rejects the same words at another time, unless the offset explains it', () => {
    const heard = say('when were blue last night', 25.2);
    expect(fitsCues(cues, heard, 0)).toBe(false);
    expect(fitsCues(cues, heard, 15)).toBe(true);
  });
  it('rejects one shared word and short common words', () => {
    expect(fitsCues(cues, say('the night is so big', 10), 0)).toBe(false);
    expect(fitsCues(cues, say('i was at the car', 13), 0)).toBe(false);
  });
});

describe('OffsetEstimator', () => {
  it('locks once three samples agree, ignoring an outlier', () => {
    const e = new OffsetEstimator();
    e.add(0.1);
    e.add(0.2);
    expect(e.estimate).toMatchObject({ locked: false, offset: 0 });
    e.add(12);
    e.add(0.15);
    expect(e.estimate.locked).toBe(true);
    expect(e.estimate.offset).toBeCloseTo(0.15, 6);
  });
  it('does not lock on scattered samples', () => {
    const e = new OffsetEstimator();
    [0, 3, 9].forEach((x) => e.add(x));
    expect(e.estimate.locked).toBe(false);
  });
  it('moves to a new offset after three lines (ad break)', () => {
    const e = new OffsetEstimator();
    for (let i = 0; i < 12; i++) e.add(0.1);
    [30.1, 30.2, 30.1].forEach((x) => e.add(x));
    expect(e.estimate.offset).toBeCloseTo(30.1, 6);
  });
});

describe('SubtitleSync', () => {
  const other = [{ begin: 10, end: 12, text: 'Completely different words are here.' }];
  const hearAll = (s: SubtitleSync) => cues.forEach((c) => s.hear(say(c.text.toLowerCase(), c.begin + 0.2)));

  it('assumes the newest file, then locks with an offset', () => {
    const s = new SubtitleSync();
    expect(s.state).toBe('none');
    s.add('a', cues);
    expect(s.state).toBe('assumed');
    hearAll(s);
    expect(s.state).toBe('locked');
    expect(s.estimate.offset).toBeCloseTo(0.2, 6);
  });
  it('keeps a confirmed file when another one is prefetched', () => {
    const s = new SubtitleSync();
    s.add('a', cues);
    hearAll(s);
    s.add('next-episode', other);
    expect(s.cues).toBe(cues);
  });
  it('switches to the file that matches the audio', () => {
    const s = new SubtitleSync();
    s.add('film', cues);
    s.add('trailer', other);
    expect(s.cues).toBe(other);
    hearAll(s);
    expect(s.cues).toBe(cues);
  });
  it('keeps the right file through a long badly recognized stretch', () => {
    const s = new SubtitleSync();
    s.add('a', cues);
    for (let i = 0; i < 20; i++) s.hear(say('when were blue last night', 10.2));
    expect(s.state).toBe('assumed');
  });
  it('uses on-screen captions when there is no file, and prefers a file that fits', () => {
    const s = new SubtitleSync();
    s.addCaption(cues[0]!);
    expect(s.state).toBe('assumed');
    expect(s.fromScreen).toBe(true);
    s.add('a', cues);
    expect(s.fromScreen).toBe(false);
  });
  it('turns to on-screen captions when the file does not fit', () => {
    const s = new SubtitleSync();
    s.add('wrong', other);
    cues.forEach((c) => s.addCaption(c));
    for (let i = 0; i < 2; i++) hearAll(s);
    expect(s.fromScreen).toBe(true);
    expect(s.state).toBe('locked');
  });
  it('fails once captions stop appearing', () => {
    const s = new SubtitleSync();
    s.addCaption(cues[0]!);
    for (let i = 0; i < 8; i++) s.hear(say('nobody told them about trains', 100 + i * 5));
    expect(s.state).toBe('failed');
  });
  it('reports failure when speech never matches', () => {
    const s = new SubtitleSync();
    s.add('a', cues);
    for (let i = 0; i < 8; i++) s.hear(say('this is not in the subtitles', 20 + i));
    expect(s.state).toBe('failed');
  });

  describe('when a new title starts', () => {
    it('switches to a file prefetched for it', () => {
      const s = new SubtitleSync();
      s.add('a', cues);
      hearAll(s);
      s.add('next-episode', other);
      s.newTitle();
      expect(s.cues).toBe(other);
      expect(s.state).toBe('assumed');
    });
    it('stops using the old file and takes the next one to arrive', () => {
      const s = new SubtitleSync();
      s.add('a', cues);
      hearAll(s);
      s.newTitle();
      expect(s.state).toBe('failed'); // live recognition until the new file arrives
      s.add('next-episode', other);
      expect(s.cues).toBe(other);
      expect(s.state).toBe('assumed');
    });
    it('returns to the old file if speech shows the title did not change', () => {
      const s = new SubtitleSync();
      s.add('a', cues);
      hearAll(s);
      s.add('next-episode', other);
      s.newTitle();
      hearAll(s);
      expect(s.cues).toBe(cues);
    });
    it('keeps the old file if speech shows the title did not change before a new file arrives', () => {
      const s = new SubtitleSync();
      s.add('a', cues);
      hearAll(s);
      s.newTitle();
      hearAll(s);
      expect(s.state).toBe('locked');
      s.add('next-episode', other);
      expect(s.cues).toBe(cues);
    });
    it('drops lines read off the screen for the old title', () => {
      const s = new SubtitleSync();
      s.addCaption(cues[0]!);
      s.newTitle();
      expect(s.state).toBe('none');
    });
  });
});
