// Live check of the public Pages site, headless, recorded in real time.
// GH_TOKEN (env) = a token that can write this repo; never printed or saved.
// PLAYWRIGHT = path to a playwright package (default: resolve "playwright").
// POST = X post URL to embed.
import { createRequire } from 'node:module';
import { mkdirSync, renameSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const BASE = process.env.BASE || 'https://chungminhtu.github.io/nest-x-embed-pages/';
const POST = process.env.POST || 'https://x.com/ronykax/status/2127845561516876247';
const TOKEN = process.env.GH_TOKEN;
if (!TOKEN) throw new Error('GH_TOKEN missing');

const outDir = resolve('artifacts/videos');
mkdirSync(outDir, { recursive: true });
const marker = `Kiểm thử Pages ${new Date().toISOString()}`;
const started = Date.now();
const log = (msg) => console.log(`[${((Date.now() - started) / 1000).toFixed(1)}s] ${msg}`);

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  recordVideo: { dir: outDir, size: { width: 1280, height: 800 } },
});
const page = await context.newPage();
let ok = false;
try {
  await page.goto(BASE + 'edit.html', { waitUntil: 'load' });
  await page.evaluate((t) => localStorage.setItem('xembed.githubToken', t), TOKEN);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('body[data-ready="1"]');
  log('editor ready');

  if (process.env.CLEANUP) {
    // Reopen saved content, delete every block, re-add the post by a real paste.
    const loaded = await page.locator('.edit-block').count();
    log(`reopened editor: ${loaded} saved block(s) loaded from the repo`);
    if (!loaded) throw new Error('saved blocks did not load');
    while (await page.locator('.edit-block').count()) {
      await page.locator('.edit-block button[title="Xoá khối"]').first().click();
    }
    log('deleted all blocks');
    await page.locator('#xUrl').focus();
    await page.evaluate((url) => {
      const data = new DataTransfer();
      data.setData('text/plain', url);
      document.getElementById('xUrl').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, POST);
    await page.locator('.edit-block .colanode-embed-post').waitFor({ timeout: 20000 });
    log('pasted post: card shown');
    await page.click('#save');
    await page.waitForSelector('body[data-saved]', { timeout: 30000 });
    log(`saved: ${await page.locator('#status').innerText()}`);
    await page.waitForSelector('body[data-published]', { timeout: 7 * 60 * 1000 });
    log(`published: ${await page.locator('#status').innerText()}`);
    await page.goto(BASE + `?t=${Date.now()}`, { waitUntil: 'load' });
    await page.waitForSelector('body[data-ready="1"]');
    const blocks = await page.locator('.block').count();
    const cards = await page.locator('.colanode-embed-post').count();
    if (blocks !== 1 || cards !== 1) throw new Error(`public page has ${blocks} blocks, ${cards} cards`);
    log('public page: only the X card');
    await page.waitForTimeout(3000);
    ok = true;
    throw null;
  }

  await page.fill('#xUrl', POST);
  await page.click('#addX');
  const card = page.locator('.edit-block .colanode-embed-post').last();
  await card.waitFor({ timeout: 20000 });
  const handle = await card.locator('.x-post-top').innerText();
  log(`card: ${handle.split('\n').slice(0, 2).join(' | ')}`);
  const vi = await card.locator('[data-embed-translated-from]').count();
  log(`Vietnamese label: ${vi ? await card.locator('[data-embed-translated-from]').innerText() : 'none'}`);

  await page.click('#addText');
  await page.locator('.edit-block textarea').last().fill(marker);
  // move the new text block to the top
  let count = await page.locator('.edit-block').count();
  for (let i = count - 1; i > 0; i--) {
    await page.locator(`.edit-block[data-index="${i}"] button[title="Lên"]`).click();
  }
  await page.fill('#pageTitle', 'Bài X đã lưu');
  log('edited: text block moved to top');

  await page.click('#save');
  await page.waitForSelector('body[data-saved]', { timeout: 30000 });
  log(`saved: ${await page.locator('#status').innerText()}`);
  await page.waitForSelector('body[data-published]', { timeout: 7 * 60 * 1000 });
  log(`published: ${await page.locator('#status').innerText()}`);

  await page.goto(BASE + `?t=${Date.now()}`, { waitUntil: 'load' });
  await page.waitForSelector('body[data-ready="1"]');
  const first = await page.locator('.block').first().innerText();
  if (!first.includes(marker)) throw new Error(`public page top block is not the marker: ${first.slice(0, 80)}`);
  const cards = await page.locator('.colanode-embed-post').count();
  log(`public page: marker on top, ${cards} card(s)`);
  const v = page.locator('video[data-embed-video]').first();
  if (await v.count()) {
    await v.scrollIntoViewIfNeeded();
    const state = await v.evaluate(async (el) => {
      await new Promise((r) => setTimeout(r, 4000));
      return { readyState: el.readyState, error: el.error?.code ?? null, src: el.currentSrc.slice(0, 60) };
    });
    log(`video: ${JSON.stringify(state)}`);
  } else {
    log(`video element: ${await page.locator('.video-fallback').count() ? 'fallback link shown' : 'none'}`);
  }
  await page.waitForTimeout(3000);
  ok = true;
} catch (error) {
  if (error) log(`FAIL ${error.message}`);
} finally {
  const video = page.video();
  await context.close();
  await browser.close();
  if (video) {
    const tmp = await video.path();
    const final = resolve(outDir, `pages-check-${new Date().toISOString().replace(/[:.]/g, '-')}.webm`);
    renameSync(tmp, final);
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    console.log(`video: ${final} (${(statSync(final).size / 1048576).toFixed(2)} MB, ~${secs}s wall)`);
  }
  process.exit(ok ? 0 : 1);
}
