// Runs on the audio thread: mixes input to mono and posts ~50 ms blocks to the
// main thread together with the capture-clock time of the block's end.
declare const currentTime: number;
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

class Tap extends AudioWorkletProcessor {
  private readonly size = Math.round(sampleRate / 20);
  private buf = new Float32Array(this.size);
  private n = 0;

  process(inputs: Float32Array[][]): boolean {
    const ch = inputs[0];
    if (!ch || ch.length === 0 || !ch[0]) return true;
    const frames = ch[0].length;
    for (let i = 0; i < frames; i++) {
      let sum = 0;
      for (const c of ch) sum += c[i]!;
      this.buf[this.n++] = sum / ch.length;
      if (this.n === this.size) {
        const endTime = currentTime + (i + 1) / sampleRate;
        this.port.postMessage({ samples: this.buf, endTime }, [this.buf.buffer]);
        this.buf = new Float32Array(this.size); // buf.length is 0 once transferred
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('tap', Tap as unknown as new () => AudioWorkletProcessor);
