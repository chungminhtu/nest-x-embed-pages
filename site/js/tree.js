// Page tree model + 3-way merge. Pure: no DOM, runs in the browser and in node.
//
// content.json v2 = { version: 2, title, updatedAt, tree: [node] }
// node = { id, title, children: [node], blocks: [block] }
// Node ids are random and never change, so #/<id> links survive renames.

export const newId = () => Math.random().toString(36).slice(2, 10);

const cleanNode = (n) => ({
  id: String(n.id || newId()),
  title: typeof n.title === 'string' ? n.title : '',
  children: Array.isArray(n.children) ? n.children.map(cleanNode) : [],
  blocks: Array.isArray(n.blocks) ? n.blocks : [],
});

// Old flat file { title, blocks } becomes one root node "home".
export const normalizeContent = (raw) => {
  raw = raw && typeof raw === 'object' ? raw : {};
  const title = typeof raw.title === 'string' && raw.title ? raw.title : 'Bài X đã lưu';
  if (Array.isArray(raw.tree)) {
    return { version: 2, title, updatedAt: raw.updatedAt ?? null, tree: raw.tree.map(cleanNode) };
  }
  const tree = Array.isArray(raw.blocks)
    ? [{ id: 'home', title: 'Trang chủ', children: [], blocks: raw.blocks }]
    : [];
  return { version: 2, title, updatedAt: raw.updatedAt ?? null, tree };
};

export const emptyContent = () => normalizeContent({});

export const walk = (tree, fn, parent = null, depth = 0) => {
  tree.forEach((node, index) => {
    fn(node, parent, index, depth);
    walk(node.children, fn, node, depth + 1);
  });
};

export const findNode = (tree, id) => {
  let hit = null;
  walk(tree, (n, parent, index) => { if (!hit && n.id === id) hit = { node: n, parent, index, siblings: parent ? parent.children : tree }; });
  return hit;
};

export const pathTo = (tree, id) => {
  const trail = [];
  const visit = (nodes) => nodes.some((n) => {
    trail.push(n);
    if (n.id === id || visit(n.children)) return true;
    trail.pop();
    return false;
  });
  return visit(tree) ? trail : [];
};

export const isInside = (node, id) => node.id === id || node.children.some((c) => isInside(c, id));

export const countNodes = (tree) => {
  let n = 0;
  walk(tree, () => { n += 1; });
  return n;
};

// ---- 3-way merge -------------------------------------------------------

const flatten = (content) => {
  const nodes = new Map();
  const order = new Map(); // parent id ('' = root) -> [child ids]
  const visit = (list, parentId) => {
    order.set(parentId, list.map((n) => n.id));
    for (const n of list) {
      nodes.set(n.id, { title: n.title, blocks: JSON.stringify(n.blocks), parent: parentId });
      visit(n.children, n.id);
    }
  };
  visit(content.tree, '');
  return { nodes, order };
};

const FIELDS = ['title', 'blocks', 'parent'];
const sameNode = (a, b) => FIELDS.every((f) => a[f] === b[f]);
const sameList = (a = [], b = []) => a.length === b.length && a.every((x, i) => x === b[i]);

// Conflict keys: node id, 'site-title', 'order:<parent>'. choices[key] = 'local' | 'remote'.
export const mergeContent = (baseRaw, localRaw, remoteRaw, choices = {}) => {
  const base = flatten(normalizeContent(baseRaw));
  const local = flatten(normalizeContent(localRaw));
  const remote = flatten(normalizeContent(remoteRaw));
  const L = normalizeContent(localRaw);
  const R = normalizeContent(remoteRaw);
  const conflicts = [];
  const conflictKeys = new Set();
  const addConflict = (c) => {
    if (conflictKeys.has(c.key)) return;
    conflictKeys.add(c.key);
    conflicts.push(c);
  };
  const pick = (key, fallback = 'remote') => choices[key] || fallback;

  // Site title.
  const B = normalizeContent(baseRaw);
  let title = R.title;
  if (L.title !== B.title && R.title !== B.title && L.title !== R.title) {
    addConflict({ key: 'site-title', kind: 'edit', local: L.title, remote: R.title, message: 'Tiêu đề trang web bị sửa khác nhau.' });
    title = pick('site-title') === 'local' ? L.title : R.title;
  } else if (L.title !== B.title) title = L.title;

  // Per node fields and existence.
  const final = new Map();
  const deletedBy = new Map(); // id -> 'local' | 'remote' (side that deleted it)
  const ids = new Set([...base.nodes.keys(), ...local.nodes.keys(), ...remote.nodes.keys()]);
  for (const id of ids) {
    const b = base.nodes.get(id);
    const l = local.nodes.get(id);
    const r = remote.nodes.get(id);
    if (l && r) {
      const out = {};
      const clash = [];
      for (const f of FIELDS) {
        const bv = b?.[f];
        if (l[f] === r[f] || l[f] === bv) out[f] = r[f];
        else if (r[f] === bv) out[f] = l[f];
        else clash.push(f);
      }
      if (clash.length) {
        addConflict({ key: id, kind: 'edit', nodeId: id, fields: clash, local: l.title, remote: r.title,
          message: `Mục "${l.title || r.title}" bị hai người sửa khác nhau (${clash.map((f) => ({ title: 'tên', blocks: 'nội dung', parent: 'vị trí' })[f]).join(', ')}).` });
        const side = pick(id) === 'local' ? l : r;
        for (const f of clash) out[f] = side[f];
      }
      final.set(id, out);
    } else if (l || r) {
      const kept = l || r;
      const keptSide = l ? 'local' : 'remote';
      const delSide = l ? 'remote' : 'local';
      if (!b) { final.set(id, { ...kept }); continue; } // added on one side
      if (sameNode(kept, b)) { deletedBy.set(id, delSide); continue; } // deleted, other side untouched
      // Deleted on one side, changed on the other.
      addConflict({ key: id, kind: 'delete', nodeId: id, deletedBy: delSide, local: l ? l.title : null, remote: r ? r.title : null,
        message: `Mục "${kept.title}" bị ${delSide === 'local' ? 'bạn xoá' : 'người khác xoá'} nhưng ${keptSide === 'local' ? 'bạn' : 'người khác'} vừa sửa.` });
      if (pick(id) === keptSide) final.set(id, { ...kept });
      else deletedBy.set(id, delSide);
    } else {
      deletedBy.set(id, 'both');
    }
  }

  // Keeping a node the other side deleted keeps its subtree as the keeper sees it.
  const restoreUnder = (id, keeper) => {
    const src = keeper === 'local' ? local : remote;
    for (const child of src.order.get(id) || []) {
      if (!final.has(child) && deletedBy.has(child) && deletedBy.get(child) !== keeper) {
        final.set(child, { ...src.nodes.get(child) });
        deletedBy.delete(child);
      }
      restoreUnder(child, keeper);
    }
  };
  for (const c of conflicts) {
    if (c.kind === 'delete' && final.has(c.nodeId)) restoreUnder(c.nodeId, c.deletedBy === 'local' ? 'remote' : 'local');
  }

  // Orphans: a node added/moved under a parent the other side deleted.
  const removed = new Set();
  for (let guard = 0; guard < 1000; guard += 1) {
    let changed = false;
    for (const [id, n] of final) {
      if (removed.has(id) || !n.parent || (final.has(n.parent) && !removed.has(n.parent))) continue;
      const p = n.parent;
      if (removed.has(p)) { removed.add(id); changed = true; continue; } // goes with its parent
      const who = deletedBy.get(p);
      if (!who || who === 'both') { // parent gone on both sides or never existed: nothing to keep it under
        const pTitle = base.nodes.get(p)?.title ?? p;
        addConflict({ key: p, kind: 'orphan', nodeId: p, deletedBy: 'both', local: null, remote: null,
          message: `Mục cha "${pTitle}" đã bị xoá; mục con "${n.title}" sẽ bị xoá theo.` });
        removed.add(id); changed = true; continue;
      }
      const keeper = who === 'local' ? 'remote' : 'local';
      const src = (keeper === 'local' ? local : remote).nodes.get(p) || base.nodes.get(p);
      addConflict({ key: p, kind: 'delete', nodeId: p, deletedBy: who, local: who === 'local' ? null : src.title, remote: who === 'remote' ? null : src.title,
        message: `Mục "${src.title}" bị ${who === 'local' ? 'bạn xoá' : 'người khác xoá'} nhưng ${keeper === 'local' ? 'bạn' : 'người khác'} vừa thêm/chuyển mục con "${n.title}" vào đó.` });
      if (pick(p) === keeper) {
        final.set(p, { ...src });
        deletedBy.delete(p);
        restoreUnder(p, keeper);
      } else {
        // The deleting side may still have this node elsewhere: put it back there.
        const there = (who === 'local' ? local : remote).nodes.get(id);
        if (there && there.parent !== p) n.parent = there.parent;
        else removed.add(id);
      }
      changed = true;
    }
    if (!changed) break;
  }
  for (const id of removed) final.delete(id);

  // Cycles from cross moves: each side moved one node under the other.
  const cycleOf = (id) => {
    const seen = [];
    let cur = id;
    while (cur) {
      if (seen.includes(cur)) return seen.slice(seen.indexOf(cur));
      seen.push(cur);
      cur = final.get(cur)?.parent || '';
    }
    return null;
  };
  for (let guard = 0; guard < 100; guard += 1) {
    let cycle = null;
    for (const id of final.keys()) { cycle = cycleOf(id); if (cycle) break; }
    if (!cycle) break;
    const key = `cycle:${[...cycle].sort().join(',')}`;
    addConflict({ key, kind: 'cycle', nodeIds: cycle, local: null, remote: null,
      message: `Hai người chuyển chéo các mục ${cycle.map((id) => `"${final.get(id).title}"`).join(', ')} vào nhau.` });
    const side = pick(key) === 'local' ? local : remote;
    for (const id of cycle) final.get(id).parent = side.nodes.get(id)?.parent ?? '';
    if (cycleOf(cycle[0])) { // still a loop: lift to root so nothing is lost
      for (const id of cycle) final.get(id).parent = '';
    }
  }

  // Child order per parent.
  const parents = new Set(['', ...final.keys()]);
  const order = new Map();
  for (const p of parents) {
    const members = [...final.keys()].filter((id) => (final.get(id).parent || '') === p);
    if (!members.length) continue;
    const bL = base.order.get(p) || [];
    const lL = local.order.get(p) || [];
    const rL = remote.order.get(p) || [];
    const common = (list) => list.filter((id) => bL.includes(id) && lL.includes(id) && rL.includes(id));
    const lc = common(lL), rc = common(rL), bc = common(bL);
    let start = rL;
    if (!sameList(lc, bc) && !sameList(rc, bc) && !sameList(lc, rc)) {
      const key = `order:${p}`;
      const pTitle = p ? final.get(p)?.title : 'cấp gốc';
      addConflict({ key, kind: 'order', parent: p, message: `Thứ tự các mục trong "${pTitle}" bị hai người đổi khác nhau.` });
      start = pick(key) === 'local' ? lL : rL;
    } else if (!sameList(lc, bc)) start = lL;
    const merged = start.filter((id) => members.includes(id));
    for (const list of [lL, rL]) {
      list.forEach((id, i) => {
        if (!members.includes(id) || merged.includes(id)) return;
        let at = 0;
        for (let j = i - 1; j >= 0; j -= 1) {
          const k = merged.indexOf(list[j]);
          if (k >= 0) { at = k + 1; break; }
        }
        merged.splice(at, 0, id);
      });
    }
    for (const id of members) if (!merged.includes(id)) merged.push(id);
    order.set(p, merged);
  }

  // Rebuild, then check the invariants.
  const build = (p) => (order.get(p) || []).map((id) => {
    const f = final.get(id);
    return { id, title: f.title, children: build(id), blocks: JSON.parse(f.blocks) };
  });
  const tree = build('');
  const seen = new Set();
  walk(tree, (n) => {
    if (seen.has(n.id)) throw new Error(`merge: duplicate id ${n.id}`);
    seen.add(n.id);
  });
  if (seen.size !== final.size) throw new Error(`merge: ${final.size - seen.size} node(s) unreachable`);

  return { content: { version: 2, title, updatedAt: L.updatedAt, tree }, conflicts };
};
