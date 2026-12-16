import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { serve } from './serve.mjs';

const EXE = fs.readdirSync(`${os.homedir()}/Library/Caches/ms-playwright`).filter(d => d.startsWith('chromium-')).sort().map(d =>
  `${os.homedir()}/Library/Caches/ms-playwright/${d}/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`).find(fs.existsSync);
const engines = (process.argv[2] ?? 'vosk-small').split(',');
const clips = (process.argv[3] ?? 'clean,snr10,snr0').split(',');
const PORT = 8766; await serve(PORT);

// CPU seconds per process category, from cumulative `ps time`.
const parseTime = (s) => { const [d, r] = s.includes('-') ? s.split('-') : [0, s]; const p = r.split(':').map(Number); while (p.length < 3) p.unshift(0); return +d * 86400 + p[0] * 3600 + p[1] * 60 + p[2]; };
function cpuSnap() {
  const out = execFileSync('ps', ['-axo', 'pid=,time=,command='], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const cat = { renderer: 0, gpu: 0, utility: 0, browser: 0 }; const seen = {};
  for (const line of out.split('\n')) {
    if (!line.includes('Google Chrome for Testing')) continue;
    const m = line.trim().match(/^(\d+)\s+(\S+)\s+(.*)$/); if (!m) continue;
    const t = parseTime(m[2]); const c = m[3].includes('--type=gpu-process') ? 'gpu' : m[3].includes('--type=renderer') ? 'renderer' : m[3].includes('--type=utility') ? 'utility' : m[3].includes('--type=') ? 'utility' : 'browser';
    cat[c] += t; seen[m[1]] = [c, t];
  }
  return cat;
}

fs.mkdirSync('results', { recursive: true });
const ctx = await chromium.launchPersistentContext('.profile', { headless: false, executablePath: EXE,
  args: ['--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'] });
for (const engine of engines) {
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.log('  [console.error]', m.text().slice(0, 200)); });
  page.on('pageerror', (e) => console.log('  [pageerror]', String(e).slice(0, 300)));
  await page.goto(`http://localhost:${PORT}/bench.html`); await page.waitForFunction(() => window.bench);
  const info = await page.evaluate(() => window.bench.info()); console.log('info', JSON.stringify(info));
  console.log(`== ${engine}: loading…`);
  let load; try { load = await page.evaluate((e) => window.bench.load(e), engine); } catch (e) { console.log('  LOAD FAILED', String(e).slice(0, 400)); fs.writeFileSync(`results/${engine}-LOADFAIL.json`, JSON.stringify({ engine, error: String(e) })); await page.close(); continue; }
  console.log('  loaded', JSON.stringify(load));
  for (const clip of clips) {
    const a = cpuSnap(); const w0 = Date.now();
    let res; try { res = await page.evaluate((c) => window.bench.run(c), clip); } catch (e) { console.log(`  ${clip} FAILED`, String(e).slice(0, 400)); fs.writeFileSync(`results/${engine}-${clip}-FAIL.json`, JSON.stringify({ engine, clip, error: String(e) })); continue; }
    const b = cpuSnap(); const wall = (Date.now() - w0) / 1000;
    res.cpuCores = Object.fromEntries(Object.keys(a).map((k) => [k, +((b[k] - a[k]) / wall).toFixed(2)]));
    res.info = info; res.chromeNote = load.chromeNote;
    fs.writeFileSync(`results/${engine}-${clip}.json`, JSON.stringify(res, null, 1));
    console.log(`  ${clip}: recall ${res.recall} median ${res.latencyMedian}s max ${res.latencyMax}s WER ${res.segmentWER} cpu ${JSON.stringify(res.cpuCores)} extra=${JSON.stringify(res.extraFlagged)} censor=${JSON.stringify(res.censorSeen)}`);
  }
  await page.close();
}
await ctx.close(); process.exit(0);
