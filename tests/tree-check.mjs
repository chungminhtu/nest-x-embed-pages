// Live check of the page tree + collaboration on the public Pages site.
// Headless, every page recorded in real time into artifacts/videos/.
// GH_TOKEN (env) = a token that can write this repo; never printed or saved.
// PLAYWRIGHT = path to a playwright package (default: resolve "playwright").
//
// Steps: build a 3-level tree (+ drag and drop) and save; two sessions save at
// the same moment with disjoint edits (auto merge); two sessions rename the
// same page (conflict dialog, keep mine); phone: move a page with the buttons
// and save; wait for Pages; open the deep link #/<id> on the live site.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PLAYWRIGHT || 'playwright');

const BASE = process.env.BASE || 'https://chungminhtu.github.io/nest-x-embed-pages/';
const TOKEN = process.env.GH_TOKEN;
if (!TOKEN) throw new Error('GH_TOKEN missing');
const API = 'https://api.github.com/repos/chungminhtu/nest-x-embed-pages/contents/site/content.json';

const outDir = resolve('artifacts/videos');
mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().slice(11, 19);
const T = { l2: `Cấp 2 ${stamp}`, l3: `Cấp 3 ${stamp}`, br: `Nhánh ${stamp}` };
const started = Date.now();
const log = (msg) => console.log(`[${((Date.now() - started) / 1000).toFixed(1)}s] ${msg}`);
const expect = (cond, msg) => { if (!cond) throw new Error(msg); log(`OK ${msg}`); };

const repoContent = async () => {
  const res = await fetch(`${API}?ref=main&t=${Date.now()}`, {
    headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/vnd.github+json' }, cache: 'no-store',
  });
  const file = await res.json();
  return JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
};
const find = (tree, pred, parent = null) => {
  for (const n of tree) {
    if (pred(n)) return { node: n, parent };
    const hit = find(n.children, pred, n);
    if (hit) return hit;
  }
  return null;
};

const browser = await chromium.launch({ headless: true });
const desk = { width: 1280, height: 800 };
const deskCtx = await browser.newContext({
  viewport: desk, recordVideo: { dir: outDir, size: desk }, permissions: ['clipboard-read', 'clipboard-write'],
});
const phone = devices['iPhone 13'];
const phoneSize = phone.viewport;
const phoneCtx = await browser.newContext({ ...phone, recordVideo: { dir: outDir, size: phoneSize } });
const pages = [];
const named = async (ctx, name) => {
  const p = await ctx.newPage();
  p.on('dialog', (d) => d.accept()); // delete confirm, leave-page prompt
  p.on('pageerror', (e) => log(`[${name}] pageerror ${e.message}`));
  pages.push({ p, name });
  return p;
};
const openEditor = async (p, hash = '') => {
  await p.goto(BASE + 'edit.html' + hash, { waitUntil: 'load' });
  await p.evaluate((t) => localStorage.setItem('xembed.githubToken', t), TOKEN);
  await p.reload({ waitUntil: 'load' });
  await p.waitForSelector('body[data-ready="1"]');
};
const row = (p, title) => p.locator('#tree .tree-row', { has: p.locator('.tree-pick', { hasText: title }) });
const depthOf = async (p, title) => Number(await row(p, title).evaluate((el) => el.style.getPropertyValue('--depth')));
const saveAndWait = async (p) => {
  await p.evaluate(() => { delete document.body.dataset.saved; });
  await p.click('#save');
  await p.waitForSelector('body[data-saved]', { timeout: 60000 });
  return p.locator('#status').innerText();
};

let ok = false;
try {
  // 1. Build a 3-level tree, drag and drop, save.
  const a = await named(deskCtx, 'A');
  await openEditor(a);
  log(`editor A ready, ${await a.locator('#tree .tree-row').count()} page(s) loaded`);
  // Remove pages left by earlier runs (delete asks for confirmation; accepted).
  const old = /^(Cấp 2|Cấp 3|Nhánh) \d\d:\d\d:\d\d/;
  for (let i = 0; i < 50; i += 1) {
    const stale = a.locator('#tree .tree-pick').filter({ hasText: old }).first();
    if (!(await stale.count())) break;
    log(`delete old test page "${await stale.innerText()}"`);
    await stale.click();
    await a.click('#deleteNode');
    await a.waitForTimeout(300);
  }
  await a.locator('#tree .tree-row').first().locator('.tree-pick').click();
  await a.click('#addChild'); await a.fill('#nodeTitle', T.l2);
  await a.click('#addChild'); await a.fill('#nodeTitle', T.l3);
  await a.click('#addText'); await a.locator('.edit-block textarea').last().fill(`Trang cấp 3 tạo lúc ${stamp}`);
  await a.click('#addRoot'); await a.fill('#nodeTitle', T.br);
  await a.waitForTimeout(800);
  expect(await depthOf(a, T.l3) === 2, 'built 3 levels (Trang chủ › Cấp 2 › Cấp 3)');
  await row(a, T.br).dragTo(row(a, T.l2)); // middle of the row = drop inside
  await a.waitForTimeout(800);
  expect(await depthOf(a, T.br) === 2, 'drag and drop: Nhánh moved inside Cấp 2');
  log(`saved: ${await saveAndWait(a)}`);

  // 2. Two sessions, disjoint edits, save at the same moment -> merge.
  const p1 = await named(deskCtx, 'P1');
  const p2 = await named(deskCtx, 'P2');
  await Promise.all([openEditor(p1), openEditor(p2)]);
  await row(p1, T.l2).locator('.tree-pick').click();
  await p1.fill('#nodeTitle', `${T.l2} (P1)`);
  await row(p2, T.l3).locator('.tree-pick').click();
  await p2.click('#addText'); await p2.locator('.edit-block textarea').last().fill('Thêm bởi P2');
  log('P1 renames Cấp 2, P2 adds a block to Cấp 3; both click Lưu together');
  const [s1, s2] = await Promise.all([saveAndWait(p1), saveAndWait(p2)]);
  log(`P1: ${s1}`); log(`P2: ${s2}`);
  const m = [await p1.evaluate(() => document.body.dataset.merged), await p2.evaluate(() => document.body.dataset.merged)];
  expect(m.includes('1') || m.includes('2'), `one session merged after a stale SHA (merged=${m.join('/')})`);
  let repo = await repoContent();
  expect(find(repo.tree, (n) => n.title === `${T.l2} (P1)`), 'repo has P1 rename');
  const l3 = find(repo.tree, (n) => n.title === T.l3);
  expect(l3 && l3.node.blocks.some((b) => b.text === 'Thêm bởi P2'), 'repo has P2 block (nothing overwritten)');
  T.l2 = `${T.l2} (P1)`;

  // 3. Same page renamed by both -> conflict dialog, P2 keeps its own.
  await Promise.all([openEditor(p1), openEditor(p2)]);
  await row(p1, T.br).locator('.tree-pick').click(); await p1.fill('#nodeTitle', `${T.br} P1`);
  await row(p2, T.br).locator('.tree-pick').click(); await p2.fill('#nodeTitle', `${T.br} P2`);
  await row(p2, T.l3).locator('.tree-pick').click(); await p2.click('#addText');
  await p2.locator('.edit-block textarea').last().fill('P2 sửa thêm, không xung đột');
  log(`P1 saved: ${await saveAndWait(p1)}`);
  await p2.click('#save');
  await p2.waitForSelector('dialog#conflict[open]', { timeout: 30000 });
  await p2.waitForTimeout(1500);
  await p2.getByRole('button', { name: 'Huỷ (chưa lưu)' }).click();
  await p2.waitForSelector('body[data-cancelled]');
  expect(!(await p2.locator('dialog#conflict[open]').count()), 'Huỷ closes the dialog without saving');
  repo = await repoContent();
  expect(find(repo.tree, (n) => n.title === `${T.br} P1`), 'after Huỷ the repo still has P1 title');
  await p2.waitForTimeout(800);
  await p2.click('#save');
  await p2.waitForSelector('dialog#conflict[open]', { timeout: 30000 });
  log(`P2 conflict dialog: ${(await p2.locator('#conflictList').innerText()).replace(/\n/g, ' | ')}`);
  await p2.waitForTimeout(1500);
  await p2.locator('#conflictList input[value="local"]').first().check();
  await p2.waitForTimeout(800);
  await p2.click('#conflictApply');
  await p2.waitForSelector('body[data-saved]', { timeout: 60000 });
  log(`P2: ${await p2.locator('#status').innerText()}`);
  repo = await repoContent();
  expect(find(repo.tree, (n) => n.title === `${T.br} P2`), 'conflict resolved: repo keeps P2 title (chosen)');
  expect(!find(repo.tree, (n) => n.title === `${T.br} P1`), 'P1 title replaced only by explicit choice');
  expect(find(repo.tree, (n) => n.title === T.l3).node.blocks.some((b) => b.text === 'P2 sửa thêm, không xung đột'), 'P2 non-conflicting edit kept');
  T.br = `${T.br} P2`;

  // 4. Phone: move the branch with the buttons, save.
  const ph = await named(phoneCtx, 'phone');
  await openEditor(ph);
  await row(ph, T.br).locator('.tree-pick').tap();
  await ph.locator('#outdent').tap();
  await ph.waitForTimeout(500);
  expect(await depthOf(ph, T.br) === 1, 'phone: ← lùi ra moves Nhánh to level 2');
  await ph.locator('#moveUp').tap();
  await ph.waitForTimeout(500);
  const order = await ph.locator('#tree .tree-row').evaluateAll((rs) => rs.map((r) => r.textContent));
  expect(order.findIndex((t) => t.includes(T.br)) < order.findIndex((t) => t.includes(T.l2)), 'phone: ↑ moves Nhánh above Cấp 2');
  log(`phone saved: ${await saveAndWait(ph)}`);
  const savedAt = await ph.evaluate(() => document.body.dataset.saved);
  await ph.waitForSelector('body[data-published]', { timeout: 8 * 60 * 1000 });
  log(`published: ${await ph.locator('#status').innerText()}`);

  // 5. Live viewer: deep link, tree, copy link, folded state remembered.
  repo = await repoContent();
  const l3id = find(repo.tree, (n) => n.title === T.l3).node.id;
  const v = await named(deskCtx, 'viewer');
  const deep = `${BASE}#/${l3id}`;
  await v.goto(deep, { waitUntil: 'load' });
  await v.waitForSelector('body[data-ready="1"]');
  expect(await v.locator('#pageTitle').innerText() === T.l3, `deep link ${deep} opens "${T.l3}"`);
  expect((await v.locator('#crumbs').innerText()).includes(T.l2), 'breadcrumb shows parent');
  const live = await v.evaluate(() => document.getElementById('updated').textContent);
  log(`live page ${live}; saved ${savedAt}`);
  await v.click('#copyLink');
  expect(await v.evaluate(() => navigator.clipboard.readText()) === deep, 'Sao chép link copies the deep link');
  await v.waitForTimeout(1500);
  const home = repo.tree[0].id;
  await v.goto(`${BASE}#/${home}`); await v.waitForSelector('body[data-ready="1"]');
  await v.locator(`#tree li[data-node-id="${home}"] > .tree-row .twisty`).click();
  await v.reload(); await v.waitForSelector('body[data-ready="1"]');
  expect(!(await v.locator('#tree .tree-row', { hasText: T.l2 }).count()), 'folded branch stays folded after reload');
  await v.locator(`#tree li[data-node-id="${home}"] > .tree-row .twisty`).click();
  await v.waitForTimeout(1500);

  const pv = await named(phoneCtx, 'phone-viewer');
  await pv.goto(deep, { waitUntil: 'load' }); await pv.waitForSelector('body[data-ready="1"]');
  expect(await pv.locator('#pageTitle').innerText() === T.l3, 'phone: deep link opens the page');
  await pv.locator('#menuToggle').tap();
  await pv.waitForTimeout(800);
  expect(await pv.locator('#tree').isVisible(), 'phone: ☰ shows the tree');
  await pv.locator('#tree a', { hasText: T.l2 }).tap();
  await pv.waitForTimeout(1500);
  expect(await pv.locator('#pageTitle').innerText() === T.l2, 'phone: tap in tree opens Cấp 2');
  ok = true;
} catch (error) {
  log(`FAIL ${error.message}`);
} finally {
  const videos = pages.map(({ p, name }) => ({ name, video: p.video() }));
  await deskCtx.close();
  await phoneCtx.close();
  await browser.close();
  const tag = new Date().toISOString().replace(/[:.]/g, '-');
  for (const { name, video } of videos) {
    if (!video) continue;
    const final = resolve(outDir, `tree-check-${tag}-${name}.webm`);
    renameSync(await video.path(), final);
    let info = '';
    try {
      info = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
        '-show_entries', 'format=duration', '-of', 'csv=p=0:s=x', final]).toString().trim().replace(/\n/g, ', ');
    } catch { info = 'ffprobe failed'; }
    console.log(`video ${name}: ${final} (${info})`);
  }
  process.exit(ok ? 0 : 1);
}
