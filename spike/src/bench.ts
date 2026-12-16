// Phase 1 latency spike harness. Runs inside a page; driven by run.mjs.
import { pipeline, env } from '@huggingface/transformers';
import { createModel } from 'vosk-browser';
import { compileBlocklist } from '../../src/muter/match';
import { DEFAULT_WORDS } from '../../src/shared/blocked-words';

env.allowLocalModels = false;
(env.backends.onnx as any).wasm.wasmPaths = '/ort/';

const SR = 16000;
const isBlocked = compileBlocklist(DEFAULT_WORDS);
/** Blocked words spoken in the test clip. */
const clipWords = (): string[] => [...new Set<string>(truth.sentences.flatMap((s: any) => s.words.map((x: any) => x.w)))].filter(isBlocked);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9'*\s]/g, ' ').split(/\s+/).filter(Boolean);
const maskedOf = (t: string, p: string) => t.includes('*') && t[0] === p[0];
const censorLike = /\*|\[\s*_+\s*\]|bleep/i;

interface Tok { w: string; start?: number; end?: number }
interface Ev { t: number; audioEnd: number; winStart: number; text: string; toks: Tok[] }

let truth: any; let clips: Record<string, Float32Array> = {};
let engine = ''; let loadMs = 0;
let transcribe: ((a: Float32Array) => Promise<{ text: string; words?: Tok[] }>) | null = null;
let voskModel: any = null; let chromeNote = '';

async function loadClip(name: string): Promise<Float32Array> {
  if (clips[name]) return clips[name]!;
  const buf = await (await fetch(`/clips/clip_${name}.wav`)).arrayBuffer();
  const ctx = new AudioContext({ sampleRate: SR });
  const ab = await ctx.decodeAudioData(buf); await ctx.close();
  return (clips[name] = ab.getChannelData(0));
}

function wer(ref: string[], hyp: string[]): number {
  const d = Array.from({ length: ref.length + 1 }, (_, i) => [i, ...Array(hyp.length).fill(0)]);
  for (let j = 0; j <= hyp.length; j++) d[0]![j] = j;
  for (let i = 1; i <= ref.length; i++) for (let j = 1; j <= hyp.length; j++)
    d[i]![j] = Math.min(d[i-1]![j]! + 1, d[i]![j-1]! + 1, d[i-1]![j-1]! + (ref[i-1] === hyp[j-1] ? 0 : 1));
  return d[ref.length]![hyp.length]! / ref.length;
}

function score(events: Ev[]) {
  const prof: any[] = [];
  const allWords = truth.sentences.flatMap((s: any) => s.words);
  for (const p of clipWords()) {
    const tw = allWords.find((w: any) => w.w === p); if (!tw) continue;
    let det: any = null;
    for (const ev of events) {
      if (ev.audioEnd < tw.end - 0.2 || ev.winStart > tw.start + 0.1) continue;
      const hit = ev.toks.find((t) => t.w === p || maskedOf(t.w, p));
      if (hit) { det = { ev, hit }; break; }
    }
    prof.push({ w: p, trueStart: tw.start, trueEnd: tw.end,
      detected: !!det, masked: det ? det.hit.w !== p : null,
      latencyS: det ? +(det.ev.t - tw.end).toFixed(3) : null,
      tsStartErr: det?.hit.start != null ? +(det.hit.start - tw.start).toFixed(3) : null,
      tsEndErr: det?.hit.end != null ? +(det.hit.end - tw.end).toFixed(3) : null });
  }
  const extra = new Set<string>(); const censor = new Set<string>();
  for (const ev of events) {
    for (const t of ev.toks) { if (isBlocked(t.w) && !clipWords().includes(t.w)) extra.add(t.w); if (censorLike.test(t.w)) censor.add(t.w); }
    for (const m of ev.text.match(/\[[^\]]*\]|\([^)]*\)/g) ?? []) if (censorLike.test(m)) censor.add(m);
  }
  const lat = prof.filter((x) => x.latencyS != null).map((x) => x.latencyS).sort((a, b) => a - b);
  return { profane: prof, recall: `${lat.length}/${prof.length}`, latencyMedian: lat[Math.floor(lat.length / 2)] ?? null,
    latencyMax: lat[lat.length - 1] ?? null, extraFlagged: [...extra], censorSeen: [...censor] };
}

const toToks = (text: string, words?: Tok[]): Tok[] => words?.length ? words.map((w) => ({ ...w, w: norm(w.w).join('') })) : norm(text).map((w) => ({ w }));

async function runWindowed(clip: Float32Array, WIN = 6, HOP = 1) {
  const events: Ev[] = []; const inf: number[] = [];
  const dur = truth.duration; const t0 = performance.now(); let next = HOP;
  const now = () => (performance.now() - t0) / 1000;
  while (now() < dur + 3) {
    if (now() < next) await sleep((next - now()) * 1000);
    const t = now(); const end = Math.min(t, dur); const start = Math.max(0, end - WIN);
    const s = performance.now();
    const out = await transcribe!(clip.subarray(Math.floor(start * SR), Math.floor(end * SR)));
    inf.push(performance.now() - s);
    const words = out.words?.map((w) => ({ ...w, start: w.start != null ? w.start + start : undefined, end: w.end != null ? w.end + start : undefined }));
    events.push({ t: now(), audioEnd: end, winStart: start, text: out.text, toks: toToks(out.text, words) });
    next = Math.max(next + HOP, 0);  // if inference > HOP we simply run back to back
    if (now() > next) next = now();
  }
  // accuracy: transcribe each ground-truth sentence span separately
  const wers: number[] = []; const texts: string[] = []; const segMs: number[] = [];
  for (const sent of truth.sentences) {
    const a = Math.max(0, sent.words[0].start - 0.2), b = Math.min(dur, sent.words.at(-1).end + 0.3);
    const s = performance.now(); const out = await transcribe!(clip.subarray(Math.floor(a * SR), Math.floor(b * SR)));
    segMs.push(performance.now() - s); texts.push(out.text.trim());
    wers.push(wer(sent.words.map((w: any) => w.w), norm(out.text)));
  }
  inf.sort((a, b) => a - b);
  return { events, extra: { windowS: WIN, hopS: HOP, calls: inf.length, infMsMean: mean(inf), infMsP95: inf[Math.floor(inf.length * 0.95)], infMsMax: inf.at(-1),
    segmentMsMean: mean(segMs), segmentWER: +mean(wers).toFixed(3), segmentTexts: texts } };
}
const mean = (a: number[]) => +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1);

async function runVosk(clip: Float32Array) {
  const rec = new voskModel.KaldiRecognizer(SR); rec.setWords(true);
  const events: Ev[] = []; const finals: string[] = []; const t0 = performance.now(); const now = () => (performance.now() - t0) / 1000;
  rec.on('result', (m: any) => { const r = m.result; finals.push(r.text); events.push({ t: now(), audioEnd: now(), winStart: 0, text: r.text,
    toks: toToks(r.text, (r.result ?? []).map((x: any) => ({ w: x.word, start: x.start, end: x.end }))) }); });
  rec.on('partialresult', (m: any) => events.push({ t: now(), audioEnd: now(), winStart: 0, text: m.result.partial, toks: toToks(m.result.partial) }));
  const CH = 1600; // 100 ms
  for (let i = 0; i * CH < clip.length; i++) {
    const due = (i * CH) / SR + CH / SR; const wait = due - now(); if (wait > 0) await sleep(wait * 1000);
    rec.acceptWaveformFloat(clip.slice(i * CH, (i + 1) * CH), SR);
  }
  rec.retrieveFinalResult(); await sleep(1500); rec.remove();
  const ref = truth.sentences.flatMap((s: any) => s.words.map((w: any) => w.w));
  return { events, extra: { segmentWER: +wer(ref, norm(finals.join(' '))).toFixed(3), stitched: finals.join(' | ') } };
}

async function runChrome(clip: Float32Array) {
  const SRc: any = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
  if (!SRc) throw new Error('no SpeechRecognition');
  const ctx = new AudioContext(); const ab = ctx.createBuffer(1, clip.length, SR); ab.copyToChannel(clip, 0);
  const src = ctx.createBufferSource(); src.buffer = ab; const dest = ctx.createMediaStreamDestination(); src.connect(dest);
  const rec = new SRc(); rec.lang = 'en-US'; rec.continuous = true; rec.interimResults = true;
  if ('processLocally' in rec) rec.processLocally = true; else throw new Error('processLocally not supported');
  const events: Ev[] = []; const finals: string[] = []; let err = ''; let t0 = 0; const now = () => (performance.now() - t0) / 1000;
  rec.onerror = (e: any) => { err = e.error + ' ' + (e.message ?? ''); };
  rec.onresult = (e: any) => { const t = now();
    for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; const text = r[0].transcript;
      if (r.isFinal) finals.push(text);
      events.push({ t, audioEnd: t, winStart: 0, text, toks: toToks(text) }); } };
  const ended = new Promise<void>((r) => (rec.onend = () => r()));
  t0 = performance.now(); rec.start(dest.stream.getAudioTracks()[0]); src.start();
  await Promise.race([ended, sleep((truth.duration + 5) * 1000)]); try { rec.stop(); } catch {}
  await sleep(500); await ctx.close();
  if (!events.length) throw new Error('no results. error=' + err);
  const ref = truth.sentences.flatMap((s: any) => s.words.map((w: any) => w.w));
  return { events, extra: { segmentWER: +wer(ref, norm(finals.join(' '))).toFixed(3), stitched: finals.join(' | '), err } };
}

(window as any).bench = {
  async info() {
    const a: any = await (navigator as any).gpu?.requestAdapter?.();
    return { ua: navigator.userAgent, webgpu: a ? { vendor: a.info?.vendor, arch: a.info?.architecture, desc: a.info?.description } : null,
      isolated: (self as any).crossOriginIsolated, cores: navigator.hardwareConcurrency };
  },
  async load(name: string) {
    engine = name; truth = await (await fetch('/clips/truth.json')).json(); const t = performance.now();
    if (name.startsWith('whisper-') || name.startsWith('moonshine-')) {
      const device = name.endsWith('webgpu') ? 'webgpu' : 'wasm';
      const isW = name.startsWith('whisper-');
      const model = isW ? 'onnx-community/whisper-tiny.en_timestamped' : 'onnx-community/moonshine-tiny-ONNX';
      const dtype: any = device === 'webgpu' ? (isW ? 'fp32' : 'fp32') : 'q8';
      const asr: any = await pipeline('automatic-speech-recognition', model, { device, dtype } as any);
      transcribe = async (a) => {
        const out: any = await asr(a, isW ? { return_timestamps: 'word' } : {});
        const words = isW ? (out.chunks ?? []).map((c: any) => ({ w: c.text, start: c.timestamp[0], end: c.timestamp[1] })) : undefined;
        return { text: out.text ?? '', words };
      };
      await transcribe(new Float32Array(SR * 2).map((_, i) => Math.sin(i / 20) * 0.1)); // warm-up (shader compile etc.)
    } else if (name === 'vosk-small') {
      voskModel = await createModel('/models/vosk-model-small-en-us-0.15.tar.gz');
    } else if (name === 'chrome-speech') {
      const S: any = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
      if (S?.available) {
        const to = (p: Promise<any>) => Promise.race([p, sleep(20000).then(() => 'TIMEOUT-20s')]);
        chromeNote = 'available=' + (await to(S.available({ langs: ['en-US'], processLocally: true })));
        if (S.install && !chromeNote.endsWith('available')) chromeNote += ' install=' + (await to(S.install({ langs: ['en-US'], processLocally: true })));
      } else chromeNote = 'no SpeechRecognition.available';
    }
    loadMs = Math.round(performance.now() - t); return { engine, loadMs, chromeNote };
  },
  async run(clipName: string) {
    const clip = await loadClip(clipName); const t = performance.now();
    const r = engine.startsWith('whisper-') || engine.startsWith('moonshine-') ? await runWindowed(clip)
      : engine === 'vosk-small' ? await runVosk(clip) : await runChrome(clip);
    return { engine, clip: clipName, loadMs, wallS: +((performance.now() - t) / 1000).toFixed(1), ...score(r.events), ...r.extra };
  },
};
