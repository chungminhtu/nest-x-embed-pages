import { fetchXPost, parseXPostId } from './x-embed.js';
import { emptyContent, loadPublishedContent, renderBlock } from './render.js';

// Save = commit site/content.json to this repo through the GitHub REST API
// with the user's own fine-grained PAT. The token lives only in this
// browser's localStorage; it is never written to the repo or sent elsewhere.
// Publish = the Pages workflow that runs on every push to main.

const TOKEN_KEY = 'xembed.githubToken';
const CONTENT_PATH = 'site/content.json';

const repoFromLocation = () => {
  const host = location.hostname;
  const first = location.pathname.split('/').filter(Boolean)[0];
  if (host.endsWith('.github.io') && first) {
    return { owner: host.replace(/\.github\.io$/, ''), repo: first };
  }
  return { owner: 'chungminhtu', repo: 'nest-x-embed-pages' };
};
const { owner, repo } = repoFromLocation();
const API = `https://api.github.com/repos/${owner}/${repo}/contents/${CONTENT_PATH}`;

const $ = (id) => document.getElementById(id);
const statusEl = $('status');
const setStatus = (text, error = false) => {
  statusEl.textContent = text;
  statusEl.classList.toggle('err', error);
};

const readToken = () => {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
};
const writeToken = (value) => {
  try {
    if (value) localStorage.setItem(TOKEN_KEY, value);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* private mode: token lives only in the field */ }
};
const currentToken = () => $('token').value.trim() || readToken();
const showTokenState = () => {
  const has = Boolean(readToken());
  $('tokenSummary').textContent = has ? 'GitHub token: đã ghi nhớ trong trình duyệt này' : 'GitHub token: chưa có (cần để Lưu)';
  $('tokenBox').open = !has;
};

let content = emptyContent();
const newId = () => Math.random().toString(36).slice(2, 10);

const ghHeaders = (token) => ({
  Accept: 'application/vnd.github+json',
  Authorization: `Bearer ${token}`,
  'X-GitHub-Api-Version': '2022-11-28',
});

const decodeBase64Utf8 = (b64) => {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};
const encodeBase64Utf8 = (text) => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
};

// Newest copy: from the repo when a token is there (Pages may still be
// deploying the last save), else the published file.
const loadContent = async () => {
  const token = readToken();
  if (token) {
    try {
      const res = await fetch(`${API}?ref=main&t=${Date.now()}`, { headers: ghHeaders(token), cache: 'no-store' });
      if (res.ok) {
        const file = await res.json();
        return JSON.parse(decodeBase64Utf8(file.content));
      }
    } catch { /* fall back to the published copy */ }
  }
  return loadPublishedContent();
};

const render = () => {
  $('pageTitle').value = content.title || '';
  const main = $('blocks');
  main.replaceChildren();
  if (!content.blocks.length) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'Chưa có khối nào.';
    main.appendChild(p);
  }
  content.blocks.forEach((block, index) => {
    const box = document.createElement('div');
    box.className = 'edit-block';
    box.dataset.index = String(index);
    const tools = document.createElement('div');
    tools.className = 'edit-tools';
    const tool = (label, title, onClick, disabled = false, cls = '') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn ${cls}`.trim();
      b.textContent = label;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.disabled = disabled;
      b.addEventListener('click', onClick);
      tools.appendChild(b);
    };
    tool('↑', 'Lên', () => move(index, -1), index === 0);
    tool('↓', 'Xuống', () => move(index, 1), index === content.blocks.length - 1);
    tool('Xoá', 'Xoá khối', () => { content.blocks.splice(index, 1); render(); }, false, 'danger');
    box.appendChild(tools);
    if (block.type === 'text') {
      const area = document.createElement('textarea');
      area.value = block.text;
      area.addEventListener('input', () => { block.text = area.value; });
      box.appendChild(area);
    } else {
      box.appendChild(renderBlock(block));
    }
    main.appendChild(box);
  });
};

const move = (index, delta) => {
  const [block] = content.blocks.splice(index, 1);
  content.blocks.splice(index + delta, 0, block);
  render();
};

const addX = async (url) => {
  url = url.trim();
  if (!parseXPostId(url)) {
    setStatus('Không phải link bài X hợp lệ.', true);
    return;
  }
  setStatus('Đang lấy bài X…');
  try {
    const post = await fetchXPost(url);
    content.blocks.push({ id: newId(), type: 'x', url: post.url, post });
    setStatus(`Đã thêm bài của @${post.author.screenName}. Bấm Lưu để đăng.`);
  } catch (error) {
    content.blocks.push({ id: newId(), type: 'x', url, post: null });
    setStatus(`${error.message} Đã thêm dạng link.`, true);
  }
  $('xUrl').value = '';
  render();
};

// Wait until the public content.json carries this save (Pages deploy done).
const waitForPublish = async (updatedAt) => {
  const until = Date.now() + 6 * 60 * 1000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 8000));
    try {
      const live = await loadPublishedContent();
      if (live.updatedAt === updatedAt) {
        setStatus('Đã đăng: trang công khai đã cập nhật.');
        document.body.dataset.published = updatedAt;
        return;
      }
    } catch { /* keep waiting */ }
  }
  setStatus('Đã lưu, nhưng sau 6 phút trang công khai chưa đổi. Xem tab Actions của repo.', true);
};

const save = async () => {
  const token = currentToken();
  if (!token) {
    $('tokenBox').open = true;
    setStatus('Cần GitHub token để Lưu.', true);
    return;
  }
  if ($('token').value.trim()) {
    writeToken($('token').value.trim());
    $('token').value = '';
    showTokenState();
  }
  $('save').disabled = true;
  setStatus('Đang lưu…');
  try {
    content.title = $('pageTitle').value.trim() || 'Bài X đã lưu';
    content.updatedAt = new Date().toISOString();
    let sha;
    const head = await fetch(`${API}?ref=main&t=${Date.now()}`, { headers: ghHeaders(token), cache: 'no-store' });
    if (head.ok) sha = (await head.json()).sha;
    else if (head.status !== 404) throw new Error(`GitHub ${head.status}: ${(await head.text()).slice(0, 200)}`);
    const res = await fetch(API, {
      method: 'PUT',
      headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `content: ${content.blocks.length} khối (${content.updatedAt})`,
        content: encodeBase64Utf8(JSON.stringify(content, null, 2) + '\n'),
        branch: 'main',
        ...(sha && { sha }),
      }),
    });
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 200);
      throw new Error(res.status === 401 || res.status === 403
        ? `Token không có quyền ghi (${res.status}). ${detail}`
        : `GitHub ${res.status}: ${detail}`);
    }
    const commit = (await res.json()).commit?.sha?.slice(0, 7) ?? '';
    document.body.dataset.saved = content.updatedAt;
    setStatus(`Đã lưu (commit ${commit}). Đang đăng lên trang công khai…`);
    waitForPublish(content.updatedAt);
  } catch (error) {
    setStatus(`Lưu thất bại: ${error.message}`, true);
  } finally {
    $('save').disabled = false;
  }
};

$('addX').addEventListener('click', () => addX($('xUrl').value));
$('xUrl').addEventListener('keydown', (e) => { if (e.key === 'Enter') addX($('xUrl').value); });
$('xUrl').addEventListener('paste', (e) => {
  const text = e.clipboardData?.getData('text') ?? '';
  if (parseXPostId(text.trim())) {
    e.preventDefault();
    addX(text);
  }
});
$('addText').addEventListener('click', () => {
  content.blocks.push({ id: newId(), type: 'text', text: '' });
  render();
  const areas = document.querySelectorAll('.edit-block textarea');
  areas[areas.length - 1]?.focus();
});
$('pageTitle').addEventListener('input', () => { content.title = $('pageTitle').value; });
$('save').addEventListener('click', save);
$('tokenSave').addEventListener('click', () => {
  writeToken($('token').value.trim());
  $('token').value = '';
  showTokenState();
  setStatus(readToken() ? 'Đã ghi nhớ token trong trình duyệt này.' : '');
});
$('tokenClear').addEventListener('click', () => {
  writeToken('');
  $('token').value = '';
  showTokenState();
  setStatus('Đã xoá token khỏi trình duyệt này.');
});

showTokenState();
content = await loadContent();
render();
document.body.dataset.ready = '1';
