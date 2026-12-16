import { createModel, type KaldiRecognizer, type Model } from 'vosk-browser';
import type { RecEvent, Recognizer } from './types';

export const VOSK_RATE = 16000;

export class VoskRecognizer implements Recognizer {
  readonly name = 'vosk-small-en-us';
  private model: Model | null = null;
  private rec: KaldiRecognizer | null = null;
  private cb: (e: RecEvent) => void = () => {};
  /** Capture-clock time of Vosk's stream time 0. */
  private t0: number | null = null;

  constructor(private modelUrl: string) {}

  async init(): Promise<void> {
    const model = await createModel(this.modelUrl);
    const rec = new model.KaldiRecognizer(VOSK_RATE);
    this.model = model;
    this.rec = rec;
    rec.setWords(true);
    rec.on('result', (m) => {
      if (m.event !== 'result') return;
      const t0 = this.t0 ?? 0;
      // Typed as always present, but Vosk leaves it out when it heard nothing.
      const words = (m.result.result ?? []).map((x) => ({ text: x.word, start: x.start + t0, end: x.end + t0 }));
      if (words.length) this.cb({ kind: 'final', words });
    });
    rec.on('partialresult', (m) => {
      if (m.event !== 'partialresult') return;
      const text = m.result.partial;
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
