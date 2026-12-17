import type { RecWord } from '../muter/match';

export type { RecWord };

export interface RecEvent {
  /** partial: words so far in the current utterance, usually untimed. final: utterance complete, words timed. */
  kind: 'partial' | 'final';
  words: RecWord[];
}

/** Engines are swappable behind this. Audio in, words out, times on the capture clock. */
export interface Recognizer {
  readonly name: string;
  init(): Promise<void>;
  /** Mono 16 kHz samples. `endTime` is the capture-clock time just after the last sample. */
  feed(samples: Float32Array, endTime: number): void;
  /** Words and phrases to listen for especially, such as the muted list. */
  setWords(entries: string[]): void;
  onEvent(cb: (e: RecEvent) => void): void;
  dispose(): void;
}
