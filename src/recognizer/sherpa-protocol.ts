// Messages between SherpaRecognizer (offscreen document) and its worker.
import type { RecEvent } from './types';

export type ToWorker =
  /** `base` is the extension's root URL; `hotwords` comes from hotwords(). */
  | { type: 'init'; base: string; hotwords: string }
  | { type: 'hotwords'; hotwords: string }
  /** Mono 16 kHz samples. `endTime` is the capture-clock time just after the last one. */
  | { type: 'audio'; samples: Float32Array; endTime: number };

export type FromWorker = { type: 'ready' } | { type: 'error'; message: string } | { type: 'event'; event: RecEvent };

/** Files the worker loads, relative to the extension root. build.mjs puts them there. */
export const SPEECH_FILES = {
  encoder: 'speech/encoder.onnx',
  decoder: 'speech/decoder.onnx',
  joiner: 'speech/joiner.onnx',
  tokens: 'speech/tokens.txt',
  bpeVocab: 'speech/bpe.vocab',
} as const;

/** How much hotwords raise a word's score. Measured: 2 catches most blocked words over music with few false matches. */
export const HOTWORDS_SCORE = 2;
