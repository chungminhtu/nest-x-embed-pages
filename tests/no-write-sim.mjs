// SIMULATED (route-mocked) check of the "no write access" path: GitHub answers
// PUT with 403 and the repo with permissions.push=false. Runs against a local
// server of site/ (BASE, default http://localhost:8765/). Headless, recorded.
import { createRequire } from 'node:module';
import { mkdirSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const BASE = process.env.BASE || 'http://localhost:8765/';
const outDir = resolve('artifacts/videos');
mkdirSync(outDir, { recursive: true });

const doc = { version: 2, title: 'Mô phỏng', updatedAt: null, tree: [{ id: 'home', title: 'Trang chủ', children: [], blocks: [] }] };
const browser = await chromium.launch({ headless: true });
const size = { width: 1280, height: 800 };
const ctx = await browser.newContext({ viewport: size, recordVideo: { dir: outDir, size } });
const page = await ctx.newPage();
let ok = false;
try {
  await page.route('https://api.github.com/**', (route) => {
    const req = route.request();
    if (req.url().includes('/contents/') && req.method() === 'GET') {
      return route.fulfill({ json: { sha: 'abc', content: Buffer.from(JSON.stringify(doc)).toString('base64') } });
    }
    if (req.method() === 'PUT') return route.fulfill({ status: 403, json: { message: 'Resource not accessible by personal access token' } });
    return route.fulfill({ json: { permissions: { push: false, pull: true } } });
  });
  await page.goto(BASE + 'edit.html');
  await page.evaluate(() => localStorage.setItem('xembed.githubToken', 'fake-token-for-simulation'));
  await page.reload();
  await page.waitForSelector('body[data-ready="1"]');
  await page.fill('#nodeTitle', 'Sửa bởi người không có quyền');
  await page.click('#save');
  await page.waitForSelector('body[data-save-error="403"]');
  const status = await page.locator('#status').innerText();
  console.log('status:', status);
  const link = await page.locator('#status a').getAttribute('href');
  if (!status.includes('không có quyền ghi') || !link.endsWith('/edit/main/site/content.json')) throw new Error('no-write message missing');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#download')]);
  console.log('download:', dl.suggestedFilename());
  await page.waitForTimeout(2000);
  ok = true;
} catch (e) {
  console.log('FAIL', e.message);
} finally {
  const v = page.video();
  await ctx.close(); await browser.close();
  const final = resolve(outDir, `no-write-sim-${new Date().toISOString().replace(/[:.]/g, '-')}.webm`);
  renameSync(await v.path(), final);
  console.log('video:', final);
  process.exit(ok ? 0 : 1);
}
