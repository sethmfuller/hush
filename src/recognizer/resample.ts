// Streaming linear resampler (mono). Pure.
export class LinearResampler {
  private pos = 0; // position of the next output sample, in input-sample coordinates
  private last = 0;
  private readonly step: number;

  constructor(fromRate: number, toRate: number) {
    this.step = fromRate / toRate;
  }

  process(input: Float32Array): Float32Array {
    const n = input.length;
    if (n === 0) return new Float32Array(0);
    const out: number[] = [];
    while (Math.floor(this.pos) + 1 <= n - 1) {
      const i = Math.floor(this.pos);
      const frac = this.pos - i;
      const a = i < 0 ? this.last : input[i]!;
      out.push(a + (input[i + 1]! - a) * frac);
      this.pos += this.step;
    }
    this.pos -= n;
    this.last = input[n - 1]!;
    return Float32Array.from(out);
  }
}
