import { describe, expect, it } from 'vitest';
import { LinearResampler } from '../src/recognizer/resample';

const run = (r: LinearResampler, x: Float32Array, chunk: number) => {
  const out: number[] = [];
  for (let i = 0; i < x.length; i += chunk) out.push(...r.process(x.slice(i, i + chunk)));
  return Float32Array.from(out);
};

describe('LinearResampler', () => {
  it('produces about len*to/from samples', () => {
    const out = new LinearResampler(48000, 16000).process(new Float32Array(4800).fill(0.5));
    expect(Math.abs(out.length - 1600)).toBeLessThanOrEqual(1);
  });

  it('preserves a constant signal', () => {
    const out = new LinearResampler(48000, 16000).process(new Float32Array(960).fill(0.25));
    for (const v of out) expect(v).toBeCloseTo(0.25, 6);
  });

  it('gives the same result regardless of chunking', () => {
    const x = Float32Array.from({ length: 4800 }, (_, i) => Math.sin(i / 7));
    const a = run(new LinearResampler(48000, 16000), x, 4800);
    const b = run(new LinearResampler(48000, 16000), x, 128);
    expect(b.length).toBe(a.length);
    for (let i = 0; i < a.length; i++) expect(b[i]).toBeCloseTo(a[i]!, 5);
  });

  it('keeps a low-frequency sine on shape', () => {
    const f = 200;
    const x = Float32Array.from({ length: 4800 }, (_, i) => Math.sin((2 * Math.PI * f * i) / 48000));
    const y = run(new LinearResampler(48000, 16000), x, 1000);
    for (let j = 1; j < y.length - 1; j++) expect(y[j]).toBeCloseTo(Math.sin((2 * Math.PI * f * j) / 16000), 2);
  });

  it('handles non-integer ratios and empty input', () => {
    const r = new LinearResampler(44100, 16000);
    expect(r.process(new Float32Array(0)).length).toBe(0);
    const out = r.process(new Float32Array(4410).fill(1));
    expect(Math.abs(out.length - 1600)).toBeLessThanOrEqual(1);
  });
});
