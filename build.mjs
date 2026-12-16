// Bundles each entry point to dist/ and copies static files. No framework.
import { build, context } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';

const OUT = process.env.OUT ?? 'dist';
const watch = process.argv.includes('--watch');

// The speech model is too big to keep in git. It is downloaded once into .cache/ and checked against its hash.
// To change models, upload the new file to a release and update all three fields.
const MODEL = {
  file: 'vosk-model-small-en-us-0.15.tar.gz',
  url: process.env.MODEL_URL ?? 'https://github.com/sethmfuller/hush/releases/download/vosk-model-small-en-us-0.15/vosk-model-small-en-us-0.15.tar.gz',
  sha256: '07fec58158dfb33456d9f903f115a2d2ed21ff22ba33a4d1c9e795009adcbad9',
};
const MODEL_CACHE = `.cache/${MODEL.file}`;

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

async function ensureModel() {
  const cached = await readFile(MODEL_CACHE).catch(() => null);
  if (cached && sha256(cached) === MODEL.sha256) return;
  console.log(`Downloading ${MODEL.file} (about 40 MB) to .cache/…`);
  const fail = (why) => new Error(`Could not download the speech model: ${why}. You can download ${MODEL.url} yourself and save it as ${MODEL_CACHE}.`);
  let res;
  try {
    res = await fetch(MODEL.url);
  } catch (err) {
    throw fail(err.cause?.message ?? err.message);
  }
  if (!res.ok) throw fail(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha256(buf) !== MODEL.sha256) throw fail(`its SHA-256 is ${sha256(buf)}, expected ${MODEL.sha256}`);
  await mkdir('.cache', { recursive: true });
  await writeFile(`${MODEL_CACHE}.tmp`, buf);
  await rename(`${MODEL_CACHE}.tmp`, MODEL_CACHE);
}

const entries = {
  'service-worker': 'src/background/service-worker.ts',
  offscreen: 'src/offscreen/offscreen.ts',
  popup: 'src/popup/popup.ts',
  'tap-worklet': 'src/offscreen/tap-worklet.ts',
};

// vosk-browser builds its worker from an inline Blob, which an extension page's
// CSP blocks. Pull the worker source out into dist/vosk-worker.js and load it by URL.
const CRAFT_INVOKER = `function craftInvokerFunction(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc){var argCount=argTypes.length;if(argCount<2){throwBindingError("argTypes array size mismatch! Must at least get return value and 'this' types!");}var isClassMethodFunc=argTypes[1]!==null&&classType!==null;var needsDestructorStack=false;for(var i=1;i<argTypes.length;++i){if(argTypes[i]!==null&&argTypes[i].destructorFunction===undefined){needsDestructorStack=true;break}}var returns=argTypes[0].name!=="void";var nargs=argCount-2;var retType=argTypes[0];var classParam=argTypes[1];var invokerFunction=function(){if(arguments.length!==nargs){throwBindingError("function "+humanName+" called with "+arguments.length+" arguments, expected "+nargs+" args!");}var destructors=needsDestructorStack?[]:null;var wired=[];var thisWired;if(isClassMethodFunc){thisWired=classParam.toWireType(destructors,this);wired.push(thisWired);}var argWired=[];for(var i=0;i<nargs;++i){var w=argTypes[i+2].toWireType(destructors,arguments[i]);argWired.push(w);wired.push(w);}var rv=cppInvokerFunc.apply(null,[cppTargetFunc].concat(wired));if(needsDestructorStack){runDestructors(destructors);}else{for(var i=isClassMethodFunc?1:2;i<argTypes.length;++i){var v=i===1?thisWired:argWired[i-2];if(argTypes[i].destructorFunction!==null){argTypes[i].destructorFunction(v);}}}if(returns){return retType.fromWireType(rv);}};try{Object.defineProperty(invokerFunction,"name",{value:makeLegalFunctionName(humanName)})}catch(e){}return invokerFunction}`;
const EMVAL_METHOD_CALLER = `function __emval_get_method_caller(argCount,argTypes){var types=__emval_lookupTypes(argCount,argTypes);var retType=types[0];var invokerFunction=function(handle,name,destructors,args){var offset=0;var vals=[];for(var i=0;i<argCount-1;++i){vals.push(types[1+i].readValueFromPointer(args+offset));offset+=types[i+1]["argPackAdvance"];}var rv=handle[name].apply(handle,vals);for(var i=0;i<argCount-1;++i){if(types[i+1]["deleteObject"]){types[i+1].deleteObject(vals[i]);}}if(!retType.isVoid){return retType.toWireType(destructors,rv);}};return __emval_addMethodCaller(invokerFunction)}`;

const voskWorker = {
  name: 'vosk-worker-file',
  setup(build) {
    build.onLoad({ filter: /vosk-browser[\\/]dist[\\/]vosk\.js$/ }, async (args) => {
      const src = await readFile(args.path, 'utf8');
      const re = /var WorkerFactory = createBase64WorkerFactory\('([^']+)'[^)]*\);/;
      const m = src.match(re);
      if (!m) throw new Error('vosk-browser: worker factory not found; its build changed');
      const decoded = Buffer.from(m[1], 'base64').toString('latin1');
      let worker = decoded.substring(decoded.indexOf('\n', 10) + 1);
      // Extension CSP forbids eval. The only use is Emscripten's embind naming wrapper functions
      // with `new Function`; return the body unchanged and just set its name.
      const evalRe = /return new Function\("body","return function "\+name\+"\(\) \{\\n"\+' {4}"use strict";'\+" {4}return body\.apply\(this, arguments\);\\n"\+"\};\\n"\)\(body\)/;
      if (!evalRe.test(worker)) throw new Error('vosk worker: createNamedFunction pattern not found; its build changed');
      worker = worker.replace(evalRe, 'try{Object.defineProperty(body,"name",{value:name})}catch(e){}return body');
      // Embind also builds invoker functions from strings. Replace both generators with closures that do the same work.
      const swap = (startMarker, endMarker, replacement) => {
        const i = worker.indexOf(startMarker);
        const j = worker.indexOf(endMarker, i);
        if (i < 0 || j < 0) throw new Error(`vosk worker: ${startMarker} not found; its build changed`);
        worker = worker.slice(0, i) + replacement + worker.slice(j);
      };
      swap('function craftInvokerFunction(', 'function heap32VectorToArray(', CRAFT_INVOKER);
      swap('function __emval_get_method_caller(', 'function __emval_incref(', EMVAL_METHOD_CALLER);
      if (/\bnew Function\(|\beval\(|new_\(Function/.test(worker)) throw new Error('vosk worker still uses eval/new Function');
      await writeFile(`${OUT}/vosk-worker.js`, worker, 'utf8');
      return { contents: src.replace(re, "var WorkerFactory = function (options) { return new Worker('vosk-worker.js', options); };"), loader: 'js' };
    });
  },
};

const options = {
  plugins: [voskWorker],
  entryPoints: entries,
  outdir: OUT,
  define: { __TEST__: process.env.TEST_BUILD ? 'true' : 'false', __MODEL_FILE__: JSON.stringify(MODEL.file) },
  bundle: true,
  format: 'esm',
  target: 'chrome116',
  sourcemap: true,
  logLevel: 'info',
};

// Content scripts are classic scripts, so bundle them as IIFEs.
const contentOptions = {
  ...options,
  plugins: [],
  format: 'iife',
  entryPoints: { 'prime-hook': 'src/prime/hook-main.ts', 'prime-content': 'src/prime/content.ts', 'youtube-hook': 'src/youtube/hook-main.ts', 'youtube-content': 'src/youtube/content.ts' },
};

async function copyStatic() {
  await cp('public', OUT, { recursive: true });
  await cp(MODEL_CACHE, `${OUT}/${MODEL.file}`);
  await cp('src/offscreen/offscreen.html', `${OUT}/offscreen.html`);
  await cp('src/popup/popup.html', `${OUT}/popup.html`);
  // Apache 2.0 (Vosk) requires its license text to ship with the build.
  for (const f of ['LICENSE', 'THIRD_PARTY_NOTICES.txt']) await cp(f, `${OUT}/${f}`);
  // package.json holds the only version number; bump it with `npm version`.
  const { version } = JSON.parse(await readFile('package.json', 'utf8'));
  const manifest = JSON.parse(await readFile('public/manifest.json', 'utf8'));
  if (manifest.version) throw new Error('public/manifest.json must not set "version"; it comes from package.json');
  await writeFile(`${OUT}/manifest.json`, JSON.stringify({ manifest_version: manifest.manifest_version, name: manifest.name, version, ...manifest }, null, 2) + '\n', 'utf8');
}

try {
  await ensureModel();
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
