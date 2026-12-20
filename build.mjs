// Bundles each entry point to dist/ and copies static files. No framework.
import { build, context } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';

const OUT = process.env.OUT ?? 'dist';
const watch = process.argv.includes('--watch');

// The speech recognizer (built by wasm/build.sh) and its model are too big to keep in git. The
// recognizer-assets workflow publishes them as a release; they are downloaded once into .cache/
// and checked against these hashes. To change them, run that workflow and update this list.
const SPEECH_URL = process.env.SPEECH_URL ?? 'https://github.com/sethmfuller/hush/releases/download/speech-zipformer-en-2023-06-26';
const SPEECH = [
  // [file in the release, path in dist/, SHA-256]
  ['hush-asr.js', 'hush-asr.js', '6e6bdea60f8702c1d011aa15a87ac555a73e8292750dfb19c3e8ba21878fe9ca'],
  ['hush-asr.wasm', 'hush-asr.wasm', '7445fd7a200e926260732c67763618471810480f6964ac455443c74289c2ca40'],
  ['encoder.onnx', 'speech/encoder.onnx', '5022b2eca5b19d1bc104fcf33e26bc32604b7df553cd2e1f62e31dc7b05e9c87'],
  ['decoder.onnx', 'speech/decoder.onnx', '85914f840b71110487ece7a30ebd0bd4b8fb5c2623215bba3aa5ab4c138fc591'],
  ['joiner.onnx', 'speech/joiner.onnx', 'abd5e30f3f16fc510605c6029dba33f10e4386bd75c5bdc30cf94076864db10d'],
  ['tokens.txt', 'speech/tokens.txt', '49e3c2646595fd907228b3c6787069658f67b17377c60aeb8619c4551b2316fb'],
  ['bpe.vocab', 'speech/bpe.vocab', 'f191a4935f668fa8cd8e607bcd378404f948321cd3134a5ea13d324ba921673d'],
];
const cached = (sha) => `.cache/speech/${sha}`;

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

async function ensureSpeech() {
  for (const [file, , hash] of SPEECH) {
    const have = await readFile(cached(hash)).catch(() => null);
    if (have && sha256(have) === hash) continue;
    const url = `${SPEECH_URL}/${file}`;
    console.log(`Downloading ${file} to .cache/speech/…`);
    const fail = (why) => new Error(`Could not download ${url}: ${why}. You can download it yourself and save it as ${cached(hash)}.`);
    let res;
    try {
      res = await fetch(url);
    } catch (err) {
      throw fail(err.cause?.message ?? err.message);
    }
    if (!res.ok) throw fail(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (sha256(buf) !== hash) throw fail(`its SHA-256 is ${sha256(buf)}, expected ${hash}`);
    await mkdir('.cache/speech', { recursive: true });
    await writeFile(`${cached(hash)}.tmp`, buf);
    await rename(`${cached(hash)}.tmp`, cached(hash));
  }
}

const entries = {
  'service-worker': 'src/background/service-worker.ts',
  offscreen: 'src/offscreen/offscreen.ts',
  popup: 'src/popup/popup.ts',
  guide: 'src/guide/guide.ts',
  'tap-worklet': 'src/offscreen/tap-worklet.ts',
  'sherpa-worker': 'src/recognizer/sherpa-worker.ts',
};

const options = {
  entryPoints: entries,
  outdir: OUT,
  define: { __TEST__: process.env.TEST_BUILD ? 'true' : 'false' },
  bundle: true,
  format: 'esm',
  target: 'chrome116',
  sourcemap: true,
  logLevel: 'info',
};

// Content scripts are classic scripts, so bundle them as IIFEs.
const contentOptions = {
  ...options,
  format: 'iife',
  entryPoints: { 'prime-hook': 'src/prime/hook-main.ts', 'prime-content': 'src/prime/content.ts', 'youtube-hook': 'src/youtube/hook-main.ts', 'youtube-content': 'src/youtube/content.ts', 'texttrack-content': 'src/texttrack/content.ts' },
};

// The guide shows the built-in word list, which lives only in src/shared/blocked-words.ts: bundle
// the renderer in memory and run it here.
async function guideHtml() {
  const { outputFiles } = await build({
    stdin: { contents: "export { fillGuide } from './src/guide/word-list.ts'; export { DEFAULT_WORD_GROUPS } from './src/shared/blocked-words.ts';", resolveDir: '.', loader: 'ts' },
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
  });
  const { fillGuide, DEFAULT_WORD_GROUPS } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
  return fillGuide(await readFile('src/guide/guide.html', 'utf8'), DEFAULT_WORD_GROUPS);
}

async function copyStatic() {
  await cp('public', OUT, { recursive: true });
  await mkdir(`${OUT}/speech`, { recursive: true });
  for (const [, to, hash] of SPEECH) await cp(cached(hash), `${OUT}/${to}`);
  await cp('src/offscreen/offscreen.html', `${OUT}/offscreen.html`);
  await cp('src/popup/popup.html', `${OUT}/popup.html`);
  await writeFile(`${OUT}/guide.html`, await guideHtml(), 'utf8');
  // The recognizer's licenses (Apache 2.0, MIT) require their text to ship with the build.
  for (const f of ['LICENSE', 'THIRD_PARTY_NOTICES.txt']) await cp(f, `${OUT}/${f}`);
  // package.json holds the only version number; bump it with `npm version`.
  const { version } = JSON.parse(await readFile('package.json', 'utf8'));
  const manifest = JSON.parse(await readFile('public/manifest.json', 'utf8'));
  if (manifest.version) throw new Error('public/manifest.json must not set "version"; it comes from package.json');
  await writeFile(`${OUT}/manifest.json`, JSON.stringify({ manifest_version: manifest.manifest_version, name: manifest.name, version, ...manifest }, null, 2) + '\n', 'utf8');
}

try {
  await ensureSpeech();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await copyStatic();

if (watch) {
  const ctx = await context(options);
  await ctx.watch();
  await (await context(contentOptions)).watch();
  console.log('watching… (static files are copied once; rerun build if you edit them)');
} else {
  await build(options);
  await build(contentOptions);
}
