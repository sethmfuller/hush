const { chromium } = require('playwright');
// Usage: node store/screenshots/make.cjs <built extension with shot.html and shot.js added> <output folder>
// Draws each screenshot from the real popup, fed the messages a running session would send.
const ext = process.argv[2], out = process.argv[3];
const subsText = 'Subtitle file: 24 lines, 9 blocked words. Sync confirmed, offset -0.07 s (4 matches).';
const plan = {
  1: { title: 'The Long Road Home · Episode 3', subs: { mode: 'subtitles', delaySec: 0, text: subsText }, spoilers: [], on: false, file: 'screenshot-1-subtitles.png' },
  2: { title: 'Movie night', subs: { mode: 'delay', delaySec: 1.5, text: 'No subtitles found on this page.' }, spoilers: ['final score', 'who wins', 'dragons'], on: true, file: 'screenshot-2-any-site.png' },
  3: { title: 'The Long Road Home · Episode 3', subs: { mode: 'subtitles', delaySec: 0, text: subsText.replace('4 matches', '5 matches') }, spoilers: ['final score', 'who wins', 'dragons'], on: true, open: true, file: 'screenshot-3-spoilers.png' },
};
(async () => {
  const ctx = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  for (const [n, p] of Object.entries(plan)) {
    await sw.evaluate(async (p) => {
      await chrome.storage.session.clear();
      await chrome.storage.local.set({ settings: { schemaVersion: 2, addedWords: [], removedWords: [], spoilerWords: p.spoilers, spoilersOn: p.on } });
    }, p);
    const page = await ctx.newPage();
    await page.goto(`chrome-extension://${id}/shot.html?scene=${n}`);
    await page.waitForTimeout(500);
    // A running session on this tab, then the messages the offscreen document would send.
    await sw.evaluate(async (p) => {
      const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      await chrome.storage.session.set({ session: { tabId: t.id, tabTitle: p.title } });
      await new Promise((r) => setTimeout(r, 300));
      const send = (m) => chrome.runtime.sendMessage({ target: 'popup', ...m }).catch(() => {});
      await send({ type: 'snapshot', snapshot: { status: 'Listening for blocked words', subs: p.subs, problem: null, muteCount: 7, startedAt: Date.now(), log: [] } });
      await send({ type: 'level', outPeak: 0.35, zeroRunMs: 0, ctxState: 'running', muting: false });
    }, p);
    await page.waitForTimeout(300);
    const frame = page.frames().find((f) => f.url().endsWith('popup.html'));
    if (p.open) await frame.click('#spoilers summary');
    await page.waitForTimeout(200);
    console.log(n, 'popup height', await page.evaluate(() => window.fitPopup()));
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${out}/${p.file}` });
    await page.close();
  }
  await ctx.close();
})().catch((e) => { console.error(e); process.exit(1); });
