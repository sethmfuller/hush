import { hotwords } from './sherpa-words';
import type { FromWorker, ToWorker } from './sherpa-protocol';
import type { RecEvent, Recognizer } from './types';

export const SPEECH_RATE = 16000;

/** sherpa-onnx's streaming Zipformer, run in a worker (sherpa-worker.ts). */
export class SherpaRecognizer implements Recognizer {
  readonly name = 'sherpa-onnx-zipformer-en';
  private worker: Worker | null = null;
  private cb: (e: RecEvent) => void = () => {};

  /** `entries` are the words and phrases to boost, usually the muted list. */
  constructor(private entries: string[]) {}

  init(): Promise<void> {
    const worker = new Worker(chrome.runtime.getURL('sherpa-worker.js'), { type: 'module' });
    this.worker = worker;
    return new Promise((resolve, reject) => {
      worker.onerror = (e) => reject(new Error(e.message || 'the speech worker failed to start'));
      worker.onmessage = (e: MessageEvent<FromWorker>) => {
        const msg = e.data;
        if (msg.type === 'ready') resolve();
        else if (msg.type === 'error') reject(new Error(msg.message));
        else this.cb(msg.event);
      };
      this.post({ type: 'init', base: chrome.runtime.getURL('/'), hotwords: hotwords(this.entries) });
    });
  }

  feed(samples: Float32Array, endTime: number): void {
    this.post({ type: 'audio', samples, endTime }, [samples.buffer]);
  }

  setWords(entries: string[]): void {
    if (entries.join('\n') === this.entries.join('\n')) return;
    this.entries = entries;
    this.post({ type: 'hotwords', hotwords: hotwords(entries) });
  }

  onEvent(cb: (e: RecEvent) => void): void {
    this.cb = cb;
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
  }

  private post(msg: ToWorker, transfer: Transferable[] = []): void {
    this.worker?.postMessage(msg, transfer);
  }
}
