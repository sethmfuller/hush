import { describe, expect, it } from 'vitest';
import { compileBlocklist } from '../src/muter/match';
import { addedText, cleanCaption, cueFromCaption, isCurrentCue } from '../src/prime/captions';

const blocked = compileBlocklist(['darn*', 'heck', 'rat', 'bozo*', '*crud']);
const clean = (t: string) => cleanCaption(t, blocked);

describe('cleanCaption', () => {
  it('replaces the word and keeps everything around it', () => {
    expect(clean('What the heck?')).toBe('What the ___?');
    expect(clean('- Darn, run!')).toBe('- ___, run!');
    expect(clean('HECK no—darn you')).toBe('___ no—___ you');
    expect(clean('That is MUDCRUD')).toBe('That is ___');
    expect(clean('Darn!')).toBe('___!');
  });
  it('blanks a whole phrase as one gap, across punctuation', () => {
    const spoilers = compileBlocklist(['who wins', 'red team']);
    expect(cleanCaption('So, who wins? The Red Team!', spoilers)).toBe('So, ___? The ___!');
    expect(cleanCaption('Who—wins', spoilers)).toBe('___');
    expect(cleanCaption('who won', spoilers)).toBe('who won');
  });
  it('leaves clean text exactly as it was', () => {
    for (const t of ['Heckle,  heckler  crate .', '', '♪ la la ♪', 'one\ntwo']) expect(clean(t)).toBe(t);
  });
  it('has nothing more to do on a second pass', () => {
    const once = clean('What the heck, darn it?');
    expect(clean(once)).toBe(once);
  });
});

describe('isCurrentCue', () => {
  const cues = [{ begin: 100, end: 103, text: 'What the heck are you doing here?' }];
  it('matches a whole or partial line near its time', () => {
    expect(isCurrentCue('What the heck', cues, 101)).toBe(true);
  });
  it('rejects other text, other times and partial words', () => {
    expect(isCurrentCue('Highway to Heck', cues, 101)).toBe(false);
    expect(isCurrentCue('What the heck', cues, 300)).toBe(false);
    expect(isCurrentCue('hat the heck', cues, 101)).toBe(false);
  });
});

describe('addedText', () => {
  it('returns only the line added to a caption that builds up', () => {
    expect(addedText('What the ___', 'What the ___ are you doing')).toBe('are you doing');
  });
  it('returns the whole text of a new caption', () => {
    expect(addedText('What the ___', 'Nothing.')).toBe('Nothing.');
    expect(addedText('', 'Nothing.')).toBe('Nothing.');
    expect(addedText('Nothing.', '')).toBe('');
  });
});

describe('cueFromCaption', () => {
  it('estimates the end from the length', () => {
    expect(cueFromCaption('No!', 10)).toEqual({ begin: 10, end: 11, text: 'No!' });
    expect(cueFromCaption('x'.repeat(50), 10).end).toBeCloseTo(14, 6);
  });
});
