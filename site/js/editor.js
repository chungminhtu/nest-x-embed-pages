import { fetchXPost, parseXPostId } from './x-embed.js';
import { loadPublishedContent, renderBlock } from './render.js';
import { countNodes, emptyContent, findNode, isInside, mergeContent, newId, normalizeContent } from './tree.js';

// Save = commit site/content.json to this repo through the GitHub REST API
// with the user's own token. The token lives only in this browser's
// localStorage; it is never written to the repo or sent elsewhere.
// Publish = the Pages workflow that runs on every push to main.
//
// Collaboration: every save sends the SHA the editor loaded. If someone else
// saved meanwhile, GitHub refuses (409 stale SHA / 422 no SHA); the editor
// then loads their copy, merges node by node (tree.js) and saves again. Edits
// that clash are shown in a dialog; nothing is overwritten silently.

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
const REPO_API = `https://api.github.com/repos/${owner}/${repo}`;
const API = `${REPO_API}/contents/${CONTENT_PATH}`;
const REPO_URL = `https://github.com/${owner}/${repo}`;

const $ = (id) => document.getElementById(id);
const statusEl = $('status');
const setStatus = (text, error = false, html = false) => {
  if (html) statusEl.innerHTML = text; else statusEl.textContent = text;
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

const clone = (x) => structuredClone(x);
let content = emptyContent();
let base = emptyContent(); // copy the SHA below points to; merge base
let baseSha = null;
let selectedId = null;
let titleShows = null; // node id whose name is in #nodeTitle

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

// The repo copy and its SHA, from one response.
const fetchRepoContent = async (token) => {
  const res = await fetch(`${API}?ref=main&t=${Date.now()}`, { headers: ghHeaders(token), cache: 'no-store' });
  if (res.status === 404) return { sha: null, content: emptyContent() };
  if (!res.ok) throw new Error(`GitHub ${res.status} khi tải bản mới: ${(await res.text()).slice(0, 160)}`);
  const file = await res.json();
  return { sha: file.sha, content: normalizeContent(JSON.parse(decodeBase64Utf8(file.content))) };
};

// Newest copy: from the repo when a token is there (Pages may still be
// deploying the last save), else the published file.
const loadContent = async () => {
  const token = readToken();
  if (token) {
    try { return await fetchRepoContent(token); } catch { /* fall back to the published copy */ }
  }
  return { sha: null, content: await loadPublishedContent() };
};

const selected = () => (selectedId ? findNode(content.tree, selectedId) : null);
const select = (id) => {
  selectedId = id;
  history.replaceState(null, '', id ? `#/${encodeURIComponent(id)}` : location.pathname);
  render();
};

// ---- tree editing --------------------------------------------------------

const detach = (id) => {
  const hit = findNode(content.tree, id);
  hit.siblings.splice(hit.index, 1);
  return hit.node;
};
// zone: 'before' | 'after' | 'inside' (last child)
const moveNode = (id, targetId, zone) => {
  if (id === targetId) return;
  const moving = findNode(content.tree, id).node;
  if (isInside(moving, targetId)) return; // no dropping a branch into itself
  detach(id);
  const target = findNode(content.tree, targetId);
  if (zone === 'inside') target.node.children.push(moving);
  else target.siblings.splice(target.index + (zone === 'after' ? 1 : 0), 0, moving);
  select(id);
};

const newNode = () => ({ id: newId(), title: 'Trang mới', children: [], blocks: [] });
const focusTitle = () => { $('nodeTitle').focus(); $('nodeTitle').select(); };

const addRoot = () => {
  const n = newNode();
  content.tree.push(n);
  select(n.id);
  focusTitle();
};
const addChild = () => {
  const hit = selected();
  if (!hit) return addRoot();
  const n = newNode();
  hit.node.children.push(n);
  select(n.id);
  focusTitle();
};
const addSibling = () => {
  const hit = selected();
  if (!hit) return addRoot();
  const n = newNode();
  hit.siblings.splice(hit.index + 1, 0, n);
  select(n.id);
  focusTitle();
};
const moveBy = (delta) => {
  const hit = selected();
  if (!hit) return;
  const to = hit.index + delta;
  if (to < 0 || to >= hit.siblings.length) return;
  hit.siblings.splice(hit.index, 1);
  hit.siblings.splice(to, 0, hit.node);
  render();
};
const indent = () => {
  const hit = selected();
  if (!hit || hit.index === 0) return;
  moveNode(hit.node.id, hit.siblings[hit.index - 1].id, 'inside');
};
const outdent = () => {
  const hit = selected();
  if (!hit || !hit.parent) return;
  moveNode(hit.node.id, hit.parent.id, 'after');
};
const deleteNode = () => {
  const hit = selected();
  if (!hit) return;
  const inner = countNodes(hit.node.children);
  const msg = `Xoá trang "${hit.node.title || '(không tên)'}"${inner ? ` và ${inner} trang con` : ''}?`;
  if (!window.confirm(msg)) return;
  hit.siblings.splice(hit.index, 1);
  const next = hit.siblings[hit.index] || hit.siblings[hit.index - 1] || hit.parent || content.tree[0];
  select(next ? next.id : null);
};

let dragId = null;
const zoneOf = (row, event) => {
  const r = row.getBoundingClientRect();
  const y = (event.clientY - r.top) / r.height;
  return y < 0.25 ? 'before' : y > 0.75 ? 'after' : 'inside';
};
const clearDrop = () => document.querySelectorAll('.drop-before,.drop-after,.drop-inside')
  .forEach((el) => el.classList.remove('drop-before', 'drop-after', 'drop-inside'));

const drawTree = () => {
  const box = $('tree');
  box.replaceChildren();
  const list = (nodes, depth) => {
    const ul = document.createElement('ul');
    for (const node of nodes) {
      const li = document.createElement('li');
      const row = document.createElement('div');
      row.className = 'tree-row' + (node.id === selectedId ? ' active' : '');
      row.style.setProperty('--depth', depth);
      row.dataset.nodeId = node.id;
      row.draggable = true;
      const grip = document.createElement('span');
      grip.className = 'grip';
      grip.textContent = '⋮⋮';
      grip.setAttribute('aria-hidden', 'true');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tree-pick';
      btn.textContent = node.title || '(không tên)';
      btn.addEventListener('click', () => select(node.id));
      row.append(grip, btn);
      row.addEventListener('dragstart', (e) => {
        dragId = node.id;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', node.id);
        row.classList.add('dragging');
      });
      row.addEventListener('dragend', () => { dragId = null; row.classList.remove('dragging'); clearDrop(); });
      row.addEventListener('dragover', (e) => {
        const from = dragId || e.dataTransfer.getData('text/plain');
        if (!from || from === node.id || isInside(findNode(content.tree, from).node, node.id)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        clearDrop();
        row.classList.add(`drop-${zoneOf(row, e)}`);
      });
      row.addEventListener('dragleave', () => row.classList.remove('drop-before', 'drop-after', 'drop-inside'));
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        const from = dragId || e.dataTransfer.getData('text/plain');
        const zone = zoneOf(row, e);
        clearDrop();
        if (from) moveNode(from, node.id, zone);
      });
      li.appendChild(row);
      if (node.children.length) li.appendChild(list(node.children, depth + 1));
      ul.appendChild(li);
    }
    return ul;
  };
  if (content.tree.length) box.appendChild(list(content.tree, 0));
  else box.innerHTML = '<p class="muted">Chưa có trang nào.</p>';
};

// ---- blocks of the selected node ----------------------------------------

const drawBlocks = (node) => {
  const main = $('blocks');
  main.replaceChildren();
  if (!node) return;
  if (!node.blocks.length) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'Chưa có khối nào.';
    main.appendChild(p);
  }
  node.blocks.forEach((block, index) => {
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
    const moveBlock = (delta) => {
      const [b] = node.blocks.splice(index, 1);
      node.blocks.splice(index + delta, 0, b);
      render();
    };
    tool('↑', 'Lên', () => moveBlock(-1), index === 0);
    tool('↓', 'Xuống', () => moveBlock(1), index === node.blocks.length - 1);
    tool('Xoá', 'Xoá khối', () => { node.blocks.splice(index, 1); render(); }, false, 'danger');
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

const render = () => {
  if (selectedId && !findNode(content.tree, selectedId)) selectedId = null;
  if (!selectedId && content.tree[0]) selectedId = content.tree[0].id;
  $('siteTitle').value = content.title || '';
  drawTree();
  const hit = selected();
  $('nodePanel').hidden = !hit;
  $('viewLink').href = hit ? `./#/${encodeURIComponent(hit.node.id)}` : './';
  if (hit) {
    if (titleShows !== hit.node.id || document.activeElement !== $('nodeTitle')) $('nodeTitle').value = hit.node.title;
    titleShows = hit.node.id;
    $('moveUp').disabled = hit.index === 0;
    $('moveDown').disabled = hit.index === hit.siblings.length - 1;
    $('indent').disabled = hit.index === 0;
    $('outdent').disabled = !hit.parent;
  }
  drawBlocks(hit?.node);
};

const addX = async (url) => {
  const node = selected()?.node;
  if (!node) return;
  url = url.trim();
  if (!parseXPostId(url)) {
    setStatus('Không phải link bài X hợp lệ.', true);
    return;
  }
  setStatus('Đang lấy bài X…');
  try {
    const post = await fetchXPost(url);
    node.blocks.push({ id: newId(), type: 'x', url: post.url, post });
    setStatus(`Đã thêm bài của @${post.author.screenName}. Bấm Lưu để đăng.`);
  } catch (error) {
    node.blocks.push({ id: newId(), type: 'x', url, post: null });
    setStatus(`${error.message} Đã thêm dạng link.`, true);
  }
  $('xUrl').value = '';
  render();
};

// ---- save + merge ----------------------------------------------------------

// Wait until the public content.json carries this save or a later one.
const waitForPublish = async (updatedAt) => {
  const until = Date.now() + 6 * 60 * 1000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 8000));
    try {
      const live = await loadPublishedContent();
      if (live.updatedAt && live.updatedAt >= updatedAt) {
        setStatus('Đã đăng: trang công khai đã cập nhật.');
        document.body.dataset.published = updatedAt;
        return;
      }
    } catch { /* keep waiting */ }
  }
  setStatus('Đã lưu, nhưng sau 6 phút trang công khai chưa đổi. Xem tab Actions của repo.', true);
};

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Show the clashes; resolve with { key: 'local' | 'remote' } or null (cancel).
const askConflicts = (conflicts) => new Promise((resolve) => {
  const dlg = $('conflict');
  const list = $('conflictList');
  list.replaceChildren();
  conflicts.forEach((c, i) => {
    const li = document.createElement('li');
    li.dataset.key = c.key;
    const side = (who, label) => {
      const shown = who === 'local' ? c.local : c.remote;
      const extra = c.kind === 'delete' && shown == null ? ' (xoá)' : shown != null && c.kind === 'edit' ? `: "${escapeHtml(shown)}"` : '';
      return `<label><input type="radio" name="c${i}" value="${who}" required> ${label}${extra}</label>`;
    };
    li.innerHTML = `<p>${escapeHtml(c.message)}</p>${side('local', 'Giữ bản của tôi')}${side('remote', 'Giữ bản trên GitHub')}`;
    list.appendChild(li);
  });
  const setAll = (who) => list.querySelectorAll(`input[value="${who}"]`).forEach((r) => { r.checked = true; });
  $('allMine').onclick = () => setAll('local');
  $('allTheirs').onclick = () => setAll('remote');
  dlg.onclose = () => {
    if (dlg.returnValue !== 'apply') return resolve(null);
    const choices = {};
    list.querySelectorAll('li').forEach((li) => {
      const r = li.querySelector('input:checked');
      choices[li.dataset.key] = r ? r.value : 'remote';
    });
    resolve(choices);
  };
  dlg.returnValue = '';
  dlg.showModal();
});

const noWriteHelp = (why) => `${escapeHtml(why)} Nhờ chủ repo mời bạn làm Collaborator (Settings → Collaborators), `
  + `hoặc gửi Pull Request: <a href="${REPO_URL}/edit/main/${CONTENT_PATH}" target="_blank" rel="noreferrer">sửa ${CONTENT_PATH} trên GitHub</a> `
  + `(GitHub tự fork) rồi dán nội dung từ nút “Tải content.json”.`;

const explainWriteError = async (res, token) => {
  const detail = (await res.text()).slice(0, 160);
  if (res.status === 401) return { text: `Token sai hoặc đã hết hạn (401). ${detail}` };
  if (res.status === 403 || res.status === 404) {
    let push = null;
    try {
      const r = await fetch(REPO_API, { headers: ghHeaders(token), cache: 'no-store' });
      if (r.ok) push = (await r.json()).permissions?.push ?? null;
    } catch { /* unknown */ }
    const why = push === false
      ? 'Tài khoản của token này không có quyền ghi vào repo.'
      : `Token không ghi được repo (${res.status}): tài khoản chưa có quyền ghi, hoặc token thiếu quyền ghi repo ${owner}/${repo} (fine-grained: Contents: Read and write; classic: public_repo).`;
    return { html: noWriteHelp(why) };
  }
  return { text: `GitHub ${res.status}: ${detail}` };
};

const putContent = (token, sha, doc) => fetch(API, {
  method: 'PUT',
  headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
  body: JSON.stringify({
    message: `content: ${countNodes(doc.tree)} trang (${doc.updatedAt})`,
    content: encodeBase64Utf8(JSON.stringify(doc, null, 2) + '\n'),
    branch: 'main',
    ...(sha && { sha }),
  }),
});

let saving = false;
const save = async () => {
  if (saving) return;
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
  saving = true;
  $('save').disabled = true;
  setStatus('Đang lưu…');
  let merged = 0;
  try {
    content.title = $('siteTitle').value.trim() || 'Bài X đã lưu';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      content.updatedAt = new Date().toISOString();
      // Send a snapshot: typing during the request stays unsaved, not lost.
      const sent = clone(content);
      const res = await putContent(token, baseSha, sent);
      if (res.ok) {
        const out = await res.json();
        baseSha = out.content.sha;
        base = sent;
        const commit = out.commit?.sha?.slice(0, 7) ?? '';
        document.body.dataset.saved = sent.updatedAt;
        document.body.dataset.merged = String(merged);
        setStatus(`Đã lưu (commit ${commit})${merged ? ', đã gộp với thay đổi của người khác' : ''}. Đang đăng lên trang công khai…`);
        waitForPublish(sent.updatedAt);
        return;
      }
      const stale = res.status === 409 || (res.status === 422 && /sha/i.test(await res.clone().text()));
      if (!stale) {
        const err = await explainWriteError(res, token);
        if (err.html) setStatus(`Lưu thất bại: ${err.html}`, true, true);
        else setStatus(`Lưu thất bại: ${err.text}`, true);
        document.body.dataset.saveError = String(res.status);
        return;
      }
      // Someone saved first: load theirs, merge node by node, try again.
      setStatus('Có người vừa lưu trước — đang tải bản mới và gộp…');
      let remote = await fetchRepoContent(token);
      for (let wait = 0; remote.sha === baseSha && wait < 5; wait += 1) {
        // GitHub can serve the old file for a moment right after a write.
        await new Promise((r) => setTimeout(r, 1500));
        remote = await fetchRepoContent(token);
      }
      const choices = {};
      let result = mergeContent(base, content, remote.content, choices);
      // A choice can uncover a further clash (e.g. keeping a page whose parent
      // was deleted): ask until every clash has an answer.
      for (let open = result.conflicts.filter((c) => !(c.key in choices)); open.length;
        open = result.conflicts.filter((c) => !(c.key in choices))) {
        document.body.dataset.conflicts = String(result.conflicts.length);
        const picked = await askConflicts(open);
        if (!picked) {
          document.body.dataset.cancelled = String(Date.now());
          setStatus('Chưa lưu: bạn đã huỷ. Bản của bạn vẫn ở trên màn hình; bấm Lưu để thử lại.', true);
          return;
        }
        Object.assign(choices, picked);
        result = mergeContent(base, content, remote.content, choices);
      }
      content = result.content;
      base = remote.content;
      baseSha = remote.sha;
      merged += 1;
      render();
    }
    setStatus('Lưu thất bại: nhiều người đang lưu liên tục, hãy thử lại.', true);
  } catch (error) {
    setStatus(`Lưu thất bại: ${error.message}`, true);
  } finally {
    saving = false;
    $('save').disabled = false;
  }
};

const download = () => {
  content.title = $('siteTitle').value.trim() || content.title;
  const blob = new Blob([JSON.stringify(content, null, 2) + '\n'], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'content.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

// ---- wiring -----------------------------------------------------------------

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
  const node = selected()?.node;
  if (!node) return;
  node.blocks.push({ id: newId(), type: 'text', text: '' });
  render();
  const areas = document.querySelectorAll('.edit-block textarea');
  areas[areas.length - 1]?.focus();
});
$('siteTitle').addEventListener('input', () => { content.title = $('siteTitle').value; });
$('nodeTitle').addEventListener('input', () => {
  const node = selected()?.node;
  if (!node) return;
  node.title = $('nodeTitle').value;
  const pick = document.querySelector(`.tree-row[data-node-id="${CSS.escape(node.id)}"] .tree-pick`);
  if (pick) pick.textContent = node.title || '(không tên)';
});
$('addRoot').addEventListener('click', addRoot);
$('addChild').addEventListener('click', addChild);
$('addSibling').addEventListener('click', addSibling);
$('moveUp').addEventListener('click', () => moveBy(-1));
$('moveDown').addEventListener('click', () => moveBy(1));
$('indent').addEventListener('click', indent);
$('outdent').addEventListener('click', outdent);
$('deleteNode').addEventListener('click', deleteNode);
$('save').addEventListener('click', save);
$('download').addEventListener('click', download);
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
window.addEventListener('beforeunload', (e) => {
  if (JSON.stringify({ ...content, updatedAt: null }) !== JSON.stringify({ ...base, updatedAt: null })) e.preventDefault();
});

showTokenState();
const loaded = await loadContent();
content = loaded.content;
base = clone(loaded.content);
baseSha = loaded.sha;
selectedId = decodeURIComponent(location.hash.replace(/^#\/?/, '')) || null;
render();
document.body.dataset.ready = '1';
