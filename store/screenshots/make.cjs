const { chromium } = require('playwright');
// Usage: node store/screenshots/make.cjs <built extension with shot.html, shot.js, marquee.html and marquee.js added> <output folder>
// Draws each screenshot from the real popup, fed the messages a running session would send.
const ext = process.argv[2], out = process.argv[3];
const subsText = 'Subtitle file: 24 lines, 9 blocked words. Sync confirmed, offset -0.07 s (4 matches).';
const plan = {
  1: { title: 'The Long Road Home · Episode 3', subs: { mode: 'subtitles', delaySec: 0, text: subsText }, spoilers: [], on: false, file: 'screenshot-1-subtitles.png' },
  2: { title: 'Movie night', subs: { mode: 'delay', delaySec: 1.5, text: 'No subtitles found on this page.' }, spoilers: ['final score', 'who wins', 'dragons'], on: true, file: 'screenshot-2-any-site.png' },
  3: { title: 'The Long Road Home · Episode 3', subs: { mode: 'subtitles', delaySec: 0, text: subsText.replace('4 matches', '5 matches') }, spoilers: ['final score', 'who wins', 'dragons'], on: true, open: '#spoilers', file: 'screenshot-3-spoilers.png' },
  // The popup smears blocked words until pointed at; the harmless added ones are shown as on hover.
  4: { title: 'Weekend Getaway', subs: { mode: 'subtitles', delaySec: 0, text: subsText }, spoilers: [], on: false, added: ['darn it', 'heck', 'oh my gosh'], open: '#words', reveal: 3, file: 'screenshot-4-word-list.png' },
  5: { title: 'Movie night', subs: { mode: 'delay', delaySec: 1.5, text: 'No subtitles found on this page.' }, spoilers: [], on: false, file: 'screenshot-5-private.png' },
  marquee: { title: 'The Long Road Home · Episode 3', subs: { mode: 'subtitles', delaySec: 0, text: subsText }, spoilers: [], on: false, page: 'marquee.html', size: { width: 1400, height: 560 }, file: 'promo-marquee-1400x560.png' },
  // Upload by hand in the repository's Settings → General → Social preview.
  social: { title: 'The Long Road Home · Episode 3', subs: { mode: 'subtitles', delaySec: 0, text: subsText }, spoilers: [], on: false, page: 'marquee.html', size: { width: 1280, height: 640 }, file: 'social-preview-1280x640.png' },
};
(async () => {
  const ctx = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  for (const [n, p] of Object.entries(plan)) {
    await sw.evaluate(async (p) => {
      await chrome.storage.session.clear();
      await chrome.storage.local.set({ settings: { schemaVersion: 2, addedWords: p.added ?? [], removedWords: [], spoilerWords: p.spoilers, spoilersOn: p.on } });
    }, p);
    const page = await ctx.newPage();
    if (p.size) await page.setViewportSize(p.size);
    await page.goto(`chrome-extension://${id}/${p.page ?? 'shot.html'}?scene=${n}`);
    await page.waitForTimeout(500);
    // A running session on this tab, then the messages the offscreen document would send.
    await sw.evaluate(async (p) => {
      const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      await chrome.storage.session.set({ session: { tabId: t.id, tabTitle: p.title } });
      await new Promise((r) => setTimeout(r, 300));
      const send = (m) => chrome.runtime.sendMessage({ target: 'popup', ...m }).catch(() => {});
      await send({ type: 'snapshot', snapshot: { status: 'Listening for blocked words', subs: p.subs, problem: null, muteCount: 7, live: { words: 0, late: 0, missed: 0 }, startedAt: Date.now(), recent: [], marks: [], log: [] } });
      await send({ type: 'level', outPeak: 0.35, zeroRunMs: 0, ctxState: 'running', muting: false });
    }, p);
    await page.waitForTimeout(300);
    const frame = page.frames().find((f) => f.url().endsWith('popup.html'));
    if (p.open) await frame.click(`${p.open} summary`);
    if (p.reveal) await frame.addStyleTag({ content: `#words .items li:nth-child(-n+${p.reveal}) span { filter: none; }` });
    await page.waitForTimeout(200);
    console.log(n, 'popup height', await page.evaluate(() => window.fitPopup()));
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${out}/${p.file}` });
    await page.close();
  }
  await ctx.close();
})().catch((e) => { console.error(e); process.exit(1); });
