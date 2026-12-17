import { describe, expect, it } from 'vitest';
import { mayBeEnglishTtml, parseTtml, parseTtmlTime } from '../src/prime/ttml';

const tb = { tickRate: 10_000_000, frameRate: 24 };

describe('parseTtmlTime', () => {
  it('reads clock, frame, tick and offset times', () => {
    expect(parseTtmlTime('01:02:03.500', tb)).toBeCloseTo(3723.5, 6);
    expect(parseTtmlTime('00:00:10:12', tb)).toBeCloseTo(10.5, 6);
    expect(parseTtmlTime('235000000t', tb)).toBeCloseTo(23.5, 6);
    expect(parseTtmlTime('1500ms', tb)).toBe(1.5);
    expect(parseTtmlTime('2.25s', tb)).toBe(2.25);
    expect(parseTtmlTime('48f', tb)).toBe(2);
    expect(parseTtmlTime('soon', tb)).toBeNull();
  });
});

describe('parseTtml', () => {
  it('parses ticks, entities, line breaks and nested tags', () => {
    const xml = `<?xml version="1.0"?><tt xmlns="http://www.w3.org/ns/ttml" ttp:tickRate="10000000"><body><div>
      <!-- <p begin="0t" end="1t">comment</p> -->
      <p begin="100000000t" end="125000000t" region="r1"><span tts:color="white">Well, darn &amp; blast.</span><br/>That&apos;s <i>it</i>.</p>
    </div></body></tt>`;
    expect(parseTtml(xml)).toEqual([{ begin: 10, end: 12.5, text: "Well, darn & blast. That's it." }]);
  });

  it('uses dur when end is missing and sorts by begin', () => {
    const xml = `<tt><p begin="00:00:05.000" dur="2s">b</p><p begin="1s" end="2s">a</p></tt>`;
    expect(parseTtml(xml)).toEqual([
      { begin: 1, end: 2, text: 'a' },
      { begin: 5, end: 7, text: 'b' },
    ]);
  });

  it('splits spans that carry their own timing', () => {
    const xml = `<tt><p begin="10s" end="14s"><span begin="0s" end="1s">Oh</span><span begin="1s" end="2.5s">heck no</span></p></tt>`;
    expect(parseTtml(xml)).toEqual([
      { begin: 10, end: 11, text: 'Oh' },
      { begin: 11, end: 12.5, text: 'heck no' },
    ]);
  });

  it('accepts absolute span times', () => {
    const xml = `<tt><p begin="10s" end="14s"><span begin="11s" end="12s">heck</span></p></tt>`;
    expect(parseTtml(xml)).toEqual([{ begin: 11, end: 12, text: 'heck' }]);
  });

  it('skips empty, self-closing and invalid paragraphs', () => {
    const xml = `<tt><p begin="1s" end="2s"/><p begin="1s" end="2s">  </p><p begin="3s" end="2s">bad</p><p>untimed</p><p begin="4s" end="5s">ok</p></tt>`;
    expect(parseTtml(xml)).toEqual([{ begin: 4, end: 5, text: 'ok' }]);
  });
});

describe('mayBeEnglishTtml', () => {
  const tt = (attrs: string) => `<?xml version="1.0"?><tt xmlns="http://www.w3.org/ns/ttml"${attrs}><body/></tt>`;
  it('accepts English, in any case or region', () => {
    expect(mayBeEnglishTtml(tt(' xml:lang="en"'))).toBe(true);
    expect(mayBeEnglishTtml(tt(" xml:lang='EN-us'"))).toBe(true);
  });
  it('accepts a file that names no language', () => {
    expect(mayBeEnglishTtml(tt(''))).toBe(true);
  });
  it('rejects other languages, including ones that start with the same letters', () => {
    expect(mayBeEnglishTtml(tt(' xml:lang="de-DE"'))).toBe(false);
    expect(mayBeEnglishTtml(tt(' xml:lang="enx"'))).toBe(false);
  });
  it('rejects text that is not TTML', () => {
    expect(mayBeEnglishTtml('{"subtitles": []}')).toBe(false);
  });
});
