// Headless check: Lexend Deca everywhere + framed X card / Article on the viewer.
// BASE = site root (default live Pages). PAGE = node id. Video in artifacts/videos/.
import { createRequire } from 'node:module';
import { mkdirSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const BASE = process.env.BASE || 'https://chungminhtu.github.io/nest-x-embed-pages/';
const PAGE = process.env.PAGE || 'ay2i5axy';
const out = resolve('artifacts/videos');
mkdirSync(out, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');

const measure = (page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    const ff = (sel) => {
      const n = document.querySelector(sel);
      return n ? getComputedStyle(n).fontFamily : null;
    };
    const box = (sel) => {
      const n = document.querySelector(sel);
      if (!n) return null;
      const s = getComputedStyle(n);
      return { border: `${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}`, radius: s.borderTopLeftRadius, width: n.getBoundingClientRect().width };
    };
    return {
      check: document.fonts.check('1em "Lexend Deca"'),
      checkVi: document.fonts.check('1em "Lexend Deca"', 'Tiếng Việt có dấu ẳẵặ'),
      loaded: [...document.fonts].filter((f) => f.family.includes('Lexend') && f.status === 'loaded').length,
      body: ff('body'),
      card: ff('.colanode-embed-card'),
      articleText: ff('.article-frame .text-block'),
      button: ff('button'),
      cardBox: box('.colanode-embed-card'),
      frameBox: box('.article-frame'),
      frameBlocks: document.querySelectorAll('.article-frame .block-text').length,
      overflowX: document.documentElement.scrollWidth > innerWidth,
    };
  });

const browser = await chromium.launch({ headless: true });
const results = {};
for (const [name, vp] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport: vp, recordVideo: { dir: out, size: vp } });
  const page = await ctx.newPage();
  const t0 = Date.now();
  await page.goto(`${BASE}?t=${Date.now()}#/${PAGE}`);
  await page.waitForSelector('body[data-ready="1"] .colanode-embed-card');
  await page.waitForTimeout(1500);
  results[name] = await measure(page);
  await page.screenshot({ path: `${out}/font-frame-${stamp}-${name}-top.png` });
  await page.locator('.article-frame').scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/font-frame-${stamp}-${name}-article.png` });
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 500); await page.waitForTimeout(500); }
  if (name === 'desktop') {
    await page.goto(`${BASE}edit.html`);
    await page.waitForTimeout(2000);
    results.editBody = await page.evaluate(async () => { await document.fonts.ready; return { body: getComputedStyle(document.body).fontFamily, input: getComputedStyle(document.querySelector('input')).fontFamily, check: document.fonts.check('1em "Lexend Deca"') }; });
  }
  const seconds = ((Date.now() - t0) / 1000).toFixed(1);
  const video = page.video();
  await ctx.close();
  const file = `${out}/font-frame-${stamp}-${name}.webm`;
  renameSync(await video.path(), file);
  results[name].video = { file, seconds, size: `${vp.width}x${vp.height}` };
}
await browser.close();
console.log(JSON.stringify(results, null, 2));
