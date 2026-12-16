import { build } from 'esbuild';
await build({ entryPoints: ['src/bench.ts'], outfile: 'dist/bench.js', bundle: true, format: 'esm', platform: 'browser', target: 'chrome120', logLevel: 'info', loader: { '.wasm': 'file' } });
