import { describe, expect, it } from 'vitest';
import { compileBlocklist } from '../src/muter/match';
import { buildMediaWindows } from '../src/muter/subtitles';
import { captionRequest, chooseCaptions, pageVideoId, parseTimedText } from '../src/youtube/timedtext';

const blocked = compileBlocklist(['heck']);
const file = (events: unknown[]): string => JSON.stringify({ wireMagic: 'pb3', events });
const auto = file([
  { tStartMs: 0, dDurationMs: 60000, id: 1, wpWinPosId: 1 }, // window setup, no text
  { tStartMs: 1000, dDurationMs: 5000, segs: [{ utf8: 'what' }, { utf8: ' the', tOffsetMs: 300 }, { utf8: ' heck', tOffsetMs: 500 }, { utf8: ' man', tOffsetMs: 2000 }] },
  { tStartMs: 3500, dDurationMs: 2500, aAppend: 1, segs: [{ utf8: '\n' }] },
  { tStartMs: 3510, dDurationMs: 4000, segs: [{ utf8: 'oh' }, { utf8: ' [ __ ]', tOffsetMs: 400 }, { utf8: ' [Music]', tOffsetMs: 900 }] },
]);

describe('parseTimedText', () => {
  it('keeps word times from auto-generated captions and ends lines where the next begins', () => {
    const cues = parseTimedText(auto);
    expect(cues.map((c) => c.text)).toEqual(['what the heck man', 'oh [__]']);
    expect(cues[0]!.starts).toEqual([1, 1.3, 1.5, 3]);
    expect(cues[0]!.end).toBe(3.51);
  });
  it('reads written captions', () => {
    const cues = parseTimedText(file([{ tStartMs: 2000, dDurationMs: 3000, segs: [{ utf8: '>> What the\nheck?' }] }]));
    expect(cues).toEqual([{ begin: 2, end: 5, text: 'What the heck?' }]);
  });
  it('spots censored words but not other uses of asterisks', () => {
    const text = (utf8: string) => parseTimedText(file([{ tStartMs: 0, dDurationMs: 1000, segs: [{ utf8 }] }]))[0]?.text;
    expect(text('oh [ __ ] no')).toBe('oh [__] no');
    expect(text('h*** no, h*ck, "****!"')).toBe('[__] no, [__] [__]');
    expect(text('*laughs* ok')).toBe('*laughs* ok');
  });
  it('gives no cues for other JSON, and throws on an empty file', () => {
    expect(parseTimedText('{}')).toEqual([]);
    expect(() => parseTimedText('')).toThrow();
  });
});

describe('mute windows from YouTube captions', () => {
  it('follows word times and always mutes censored words', () => {
    const w = buildMediaWindows(parseTimedText(auto), blocked, 0.2);
    expect(w.map((x) => x.word)).toEqual(['heck', '[__]']);
    expect(w[0]!.from).toBeCloseTo(1.3);
    expect(w[0]!.to).toBeCloseTo(2.1); // not until the next word at 3 s
    expect(w[1]!.from).toBeCloseTo(3.71);
  });
  it('mutes censored words in captions without word times', () => {
    const cues = parseTimedText(file([{ tStartMs: 0, dDurationMs: 2000, segs: [{ utf8: 'what the [ __ ] is that' }] }]));
    expect(buildMediaWindows(cues, blocked, 0.2)).toHaveLength(1);
  });
});

describe('captionRequest', () => {
  const at = (q: string) => captionRequest(`/api/timedtext?${q}`, 'https://www.youtube.com/watch?v=abc');
  it('identifies the video and the file', () => {
    expect(at('v=abc&lang=en&kind=asr&pot=x&fmt=json3')).toEqual({ videoId: 'abc', id: 'abc/en/asr/' });
    expect(at('v=abc&lang=en-GB')?.videoId).toBe('abc');
  });
  it('rejects other languages, translations and other requests', () => {
    expect(at('v=abc&lang=de')).toBeNull();
    expect(at('v=abc&lang=de&tlang=en')).toBeNull();
    expect(at('v=abc&lang=en&tlang=fr')).toBeNull();
    expect(captionRequest('/api/stats?v=abc&lang=en', 'https://www.youtube.com/')).toBeNull();
  });
});

describe('chooseCaptions', () => {
  const t = (languageCode: string, kind?: string) => ({ languageCode, kind });
  it('prefers written English captions, then auto-generated ones', () => {
    expect(chooseCaptions([t('de'), t('en', 'asr'), t('en-GB')])).toEqual(t('en-GB'));
    expect(chooseCaptions([t('de'), t('en', 'asr')])).toEqual(t('en', 'asr'));
    expect(chooseCaptions([t('de')])).toBeNull();
  });
});

describe('pageVideoId', () => {
  it('reads watch and Shorts addresses only', () => {
    expect(pageVideoId('https://www.youtube.com/watch?t=3&v=a-b_c')).toBe('a-b_c');
    expect(pageVideoId('https://www.youtube.com/shorts/a-b_c?x=1')).toBe('a-b_c');
    expect(pageVideoId('https://www.youtube.com/')).toBeNull();
  });
});
