// Web Worker that runs sherpa-onnx (hush-asr.js/.wasm, built by wasm/build.sh). Audio in,
// partial and final results out, so decoding never blocks the offscreen document.
import { HOTWORDS_SCORE, SPEECH_FILES, type FromWorker, type ToWorker } from './sherpa-protocol';
import { resultWords, type SherpaResult } from './sherpa-words';

const RATE = 16000;

/** The parts of the Emscripten module that are used. Numbers are pointers into its memory. */
interface HushAsr {
  FS: { mkdir(path: string): void; writeFile(path: string, data: Uint8Array): void; unlink(path: string): void };
  HEAPF32: Float32Array;
  UTF8ToString(ptr: number): string;
  stringToNewUTF8(s: string): number;
  _malloc(bytes: number): number;
  _free(ptr: number): void;
  _HushCreateRecognizer(encoder: number, decoder: number, joiner: number, tokens: number, bpeVocab: number, hotwordsScore: number): number;
  _SherpaOnnxDestroyOnlineRecognizer(rec: number): void;
  _SherpaOnnxCreateOnlineStreamWithHotwords(rec: number, hotwords: number): number;
  _SherpaOnnxDestroyOnlineStream(stream: number): void;
  _SherpaOnnxOnlineStreamAcceptWaveform(stream: number, rate: number, samples: number, n: number): void;
  _SherpaOnnxIsOnlineStreamReady(rec: number, stream: number): number;
  _SherpaOnnxDecodeOnlineStream(rec: number, stream: number): void;
  _SherpaOnnxOnlineStreamIsEndpoint(rec: number, stream: number): number;
  _SherpaOnnxOnlineStreamReset(rec: number, stream: number): void;
  _SherpaOnnxGetOnlineStreamResultAsJson(rec: number, stream: number): number;
  _SherpaOnnxDestroyOnlineStreamResultJson(json: number): void;
}

let asr: HushAsr | null = null;
let rec = 0;
let stream = 0;
/** Capture time of the current stream's first sample. */
let streamStart: number | null = null;
let lastText = '';

/** The worker's global scope. The project's TypeScript lib is DOM, whose postMessage is the window's. */
const scope = self as unknown as { postMessage(msg: FromWorker): void; onmessage: ((e: MessageEvent<ToWorker>) => void) | null };
const post = (msg: FromWorker): void => scope.postMessage(msg);

function withString<T>(s: string, f: (ptr: number) => T): T {
  const ptr = asr!.stringToNewUTF8(s);
  try {
    return f(ptr);
  } finally {
    asr!._free(ptr);
  }
}

function result(): SherpaResult {
  const ptr = asr!._SherpaOnnxGetOnlineStreamResultAsJson(rec, stream);
  try {
    return JSON.parse(asr!.UTF8ToString(ptr)) as SherpaResult;
  } finally {
    asr!._SherpaOnnxDestroyOnlineStreamResultJson(ptr);
  }
}

/** Reports what the stream has heard since the last endpoint as a final result. */
function finish(): void {
  if (!stream || streamStart === null) return;
  const words = resultWords(result(), streamStart);
  if (words.length) post({ type: 'event', event: { kind: 'final', words } });
  lastText = '';
}

/** Starts a new stream with these hotwords. What the old one heard is reported first. */
function openStream(hotwords: string): void {
  if (stream) {
    finish();
    asr!._SherpaOnnxDestroyOnlineStream(stream);
  }
  stream = withString(hotwords, (p) => asr!._SherpaOnnxCreateOnlineStreamWithHotwords(rec, p));
  streamStart = null;
}

async function init(base: string, hotwords: string): Promise<void> {
  // A non-literal import, so the bundler leaves hush-asr.js as its own file next to this one.
  const url = new URL('hush-asr.js', base).href;
  const mod = (await import(url)) as unknown as { default: () => Promise<HushAsr> };
  const m = await mod.default();
  m.FS.mkdir('/speech');
  const paths = await Promise.all(
    Object.values(SPEECH_FILES).map(async (file) => {
      const res = await fetch(new URL(file, base));
      if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
      const path = '/' + file;
      m.FS.writeFile(path, new Uint8Array(await res.arrayBuffer()));
      return path;
    }),
  );
  asr = m;
  const ptrs = paths.map((p) => m.stringToNewUTF8(p));
  rec = m._HushCreateRecognizer(ptrs[0]!, ptrs[1]!, ptrs[2]!, ptrs[3]!, ptrs[4]!, HOTWORDS_SCORE);
  ptrs.forEach((p) => m._free(p));
  // The model is loaded into the recognizer now; free the copies in the filesystem.
  paths.forEach((p) => m.FS.unlink(p));
  if (!rec) throw new Error('the speech model did not load');
  openStream(hotwords);
}

function feed(samples: Float32Array, endTime: number): void {
  if (!asr || !stream) return;
  const m = asr;
  streamStart ??= endTime - samples.length / RATE;
  const ptr = m._malloc(samples.length * 4);
  m.HEAPF32.set(samples, ptr >> 2);
  m._SherpaOnnxOnlineStreamAcceptWaveform(stream, RATE, ptr, samples.length);
  m._free(ptr);
  while (m._SherpaOnnxIsOnlineStreamReady(rec, stream)) m._SherpaOnnxDecodeOnlineStream(rec, stream);
  if (m._SherpaOnnxOnlineStreamIsEndpoint(rec, stream)) {
    finish();
    m._SherpaOnnxOnlineStreamReset(rec, stream);
    return;
  }
  const r = result();
  if (r.text && r.text !== lastText) {
    lastText = r.text;
    post({ type: 'event', event: { kind: 'partial', words: resultWords(r, streamStart) } });
  }
}

scope.onmessage = (e) => {
  const msg = e.data;
  if (msg.type === 'init') {
    init(msg.base, msg.hotwords).then(
      () => post({ type: 'ready' }),
      (err: unknown) => post({ type: 'error', message: err instanceof Error ? err.message : String(err) }),
    );
  } else if (msg.type === 'hotwords') {
    if (asr) openStream(msg.hotwords);
  } else feed(msg.samples, msg.endTime);
};
