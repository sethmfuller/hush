import { createModel } from 'vosk-browser';
import type { RecEvent, Recognizer } from './types';

export const VOSK_RATE = 16000;

export class VoskRecognizer implements Recognizer {
  readonly name = 'vosk-small-en-us';
  private model: any;
  private rec: any;
  private cb: (e: RecEvent) => void = () => {};
  /** Capture-clock time of Vosk's stream time 0. */
  private t0: number | null = null;

  constructor(private modelUrl: string) {}

  async init(): Promise<void> {
    this.model = await createModel(this.modelUrl);
    this.rec = new this.model.KaldiRecognizer(VOSK_RATE);
    this.rec.setWords(true);
    this.rec.on('result', (m: any) => {
      const t0 = this.t0 ?? 0;
      const words = (m.result.result ?? []).map((x: any) => ({ text: x.word, start: x.start + t0, end: x.end + t0 }));
      if (words.length) this.cb({ kind: 'final', words });
    });
    this.rec.on('partialresult', (m: any) => {
      const text: string = m.result.partial;
      if (text) this.cb({ kind: 'partial', words: text.split(/\s+/).filter(Boolean).map((w) => ({ text: w })) });
    });
  }

  feed(samples: Float32Array, endTime: number): void {
    if (!this.rec) return;
    if (this.t0 === null) this.t0 = endTime - samples.length / VOSK_RATE;
    this.rec.acceptWaveformFloat(samples, VOSK_RATE);
  }

  onEvent(cb: (e: RecEvent) => void): void {
    this.cb = cb;
  }

  dispose(): void {
    try {
      this.rec?.remove();
      this.model?.terminate();
    } catch {
      /* already gone */
    }
    this.rec = null;
    this.model = null;
  }
}
