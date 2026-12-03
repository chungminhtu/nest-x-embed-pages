// node --test tests/tree-merge.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeContent, normalizeContent, findNode } from '../site/js/tree.js';

const n = (id, title, children = [], blocks = []) => ({ id, title, children, blocks });
const doc = (tree, title = 'Site') => ({ version: 2, title, updatedAt: null, tree });
const clone = (x) => structuredClone(x);
const shape = (tree) => tree.map((x) => (x.children.length ? `${x.id}(${shape(x.children)})` : x.id)).join(',');
const base = () => doc([n('a', 'A', [n('a1', 'A1'), n('a2', 'A2')]), n('b', 'B', [n('b1', 'B1')]), n('c', 'C')]);

test('old flat file becomes one root node', () => {
  const c = normalizeContent({ title: 'T', blocks: [{ id: 'x', type: 'text', text: 'hi' }] });
  assert.equal(c.tree.length, 1);
  assert.equal(c.tree[0].id, 'home');
  assert.equal(c.tree[0].blocks[0].text, 'hi');
});

test('disjoint edits merge without conflict', () => {
  const B = base(), L = clone(B), R = clone(B);
  L.tree[0].title = 'A mine';
  R.tree[1].blocks.push({ id: 't', type: 'text', text: 'theirs' });
  const { content, conflicts } = mergeContent(B, L, R);
  assert.equal(conflicts.length, 0);
  assert.equal(findNode(content.tree, 'a').node.title, 'A mine');
  assert.equal(findNode(content.tree, 'b').node.blocks[0].text, 'theirs');
});

test('identical edits are not a conflict', () => {
  const B = base(), L = clone(B), R = clone(B);
  L.tree[0].title = R.tree[0].title = 'Same';
  assert.equal(mergeContent(B, L, R).conflicts.length, 0);
});

test('same node renamed differently is a conflict; choice decides', () => {
  const B = base(), L = clone(B), R = clone(B);
  L.tree[2].title = 'C mine';
  R.tree[2].title = 'C theirs';
  const first = mergeContent(B, L, R);
  assert.deepEqual(first.conflicts.map((c) => c.key), ['c']);
  assert.equal(findNode(mergeContent(B, L, R, { c: 'local' }).content.tree, 'c').node.title, 'C mine');
  assert.equal(findNode(mergeContent(B, L, R, { c: 'remote' }).content.tree, 'c').node.title, 'C theirs');
});

test('delete vs edit is a conflict', () => {
  const B = base(), L = clone(B), R = clone(B);
  L.tree.splice(2, 1); // I delete C
  R.tree[2].title = 'C edited';
  const r = mergeContent(B, L, R);
  assert.equal(r.conflicts[0].kind, 'delete');
  assert.equal(findNode(mergeContent(B, L, R, { c: 'local' }).content.tree, 'c'), null);
  assert.equal(findNode(mergeContent(B, L, R, { c: 'remote' }).content.tree, 'c').node.title, 'C edited');
});

test('delete of an untouched node merges', () => {
  const B = base(), L = clone(B), R = clone(B);
  L.tree.splice(2, 1);
  R.tree[0].title = 'A2x';
  const r = mergeContent(B, L, R);
  assert.equal(r.conflicts.length, 0);
  assert.equal(findNode(r.content.tree, 'c'), null);
});

test('same node moved to two places is a conflict', () => {
  const B = base(), L = clone(B), R = clone(B);
  const [c1] = L.tree.splice(2, 1); L.tree[0].children.push(c1);
  const [c2] = R.tree.splice(2, 1); R.tree[1].children.push(c2);
  const r = mergeContent(B, L, R);
  assert.equal(r.conflicts[0].key, 'c');
  assert.deepEqual(r.conflicts[0].fields, ['parent']);
  assert.equal(findNode(mergeContent(B, L, R, { c: 'local' }).content.tree, 'c').parent.id, 'a');
  assert.equal(findNode(mergeContent(B, L, R, { c: 'remote' }).content.tree, 'c').parent.id, 'b');
});

test('cross moves forming a cycle are a conflict, nothing lost', () => {
  const B = base(), L = clone(B), R = clone(B);
  const [lb] = L.tree.splice(1, 1); L.tree[0].children.push(lb); // b under a
  const [ra] = R.tree.splice(0, 1); R.tree[0].children.push(ra); // a under b
  const r = mergeContent(B, L, R);
  assert.equal(r.conflicts.length, 1);
  assert.equal(r.conflicts[0].kind, 'cycle');
  for (const side of ['local', 'remote']) {
    const out = mergeContent(B, L, R, { [r.conflicts[0].key]: side }).content;
    for (const id of ['a', 'a1', 'a2', 'b', 'b1', 'c']) assert.ok(findNode(out.tree, id), `${side} keeps ${id}`);
  }
  const loc = mergeContent(B, L, R, { [r.conflicts[0].key]: 'local' }).content;
  assert.equal(findNode(loc.tree, 'b').parent.id, 'a');
});

test('child added under a parent the other side deleted is a conflict', () => {
  const B = base(), L = clone(B), R = clone(B);
  L.tree[1].children.push(n('new', 'New')); // I add under B
  R.tree.splice(1, 1); // they delete B
  const r = mergeContent(B, L, R);
  assert.equal(r.conflicts.length, 1);
  assert.equal(r.conflicts[0].key, 'b');
  const keep = mergeContent(B, L, R, { b: 'local' }).content;
  assert.equal(findNode(keep.tree, 'new').parent.id, 'b');
  assert.ok(findNode(keep.tree, 'b1'), 'b1 kept with b (not changed by me)');
  const drop = mergeContent(B, L, R, { b: 'remote' }).content;
  assert.equal(findNode(drop.tree, 'b'), null);
  assert.equal(findNode(drop.tree, 'new'), null);
});

test('node I moved under a page they deleted: choosing their copy keeps it where they have it', () => {
  const B = base(), L = clone(B), R = clone(B);
  const [c] = L.tree.splice(2, 1); L.tree[1].children.push(c); // I move c under b
  R.tree.splice(1, 1); // they delete b
  const r = mergeContent(B, L, R);
  assert.deepEqual(r.conflicts.map((x) => x.key), ['b']);
  const out = mergeContent(B, L, R, { b: 'remote' }).content;
  assert.equal(findNode(out.tree, 'b'), null);
  assert.equal(findNode(out.tree, 'c').parent, null, 'c stays at root');
});

test('both sides add under the same parent: both kept, in order', () => {
  const B = base(), L = clone(B), R = clone(B);
  L.tree[0].children.push(n('l', 'Mine'));
  R.tree[0].children.splice(1, 0, n('r', 'Theirs'));
  const r = mergeContent(B, L, R);
  assert.equal(r.conflicts.length, 0);
  assert.equal(shape(r.content.tree[0].children), 'a1,r,a2,l');
});

test('one side reorders, other edits: reorder kept', () => {
  const B = base(), L = clone(B), R = clone(B);
  L.tree.reverse();
  R.tree[0].title = 'A!';
  const r = mergeContent(B, L, R);
  assert.equal(r.conflicts.length, 0);
  assert.equal(shape(r.content.tree.map((x) => ({ ...x, children: [] }))), 'c,b,a');
  assert.equal(findNode(r.content.tree, 'a').node.title, 'A!');
});

test('both reorder the same list differently is a conflict', () => {
  const B = base(), L = clone(B), R = clone(B);
  L.tree.reverse();
  [R.tree[0], R.tree[1]] = [R.tree[1], R.tree[0]];
  const r = mergeContent(B, L, R);
  assert.equal(r.conflicts[0].kind, 'order');
});

test('site title conflict', () => {
  const B = base(), L = clone(B), R = clone(B);
  L.title = 'X'; R.title = 'Y';
  assert.equal(mergeContent(B, L, R).conflicts[0].key, 'site-title');
});

test('keeping a renamed child of a deleted parent asks about the parent too, and keeps both', () => {
  const B = base(), L = clone(B), R = clone(B);
  L.tree[1].children[0].title = 'B1 renamed'; // I rename b1
  R.tree.splice(1, 1); // they delete b (and b1)
  const first = mergeContent(B, L, R);
  assert.deepEqual(first.conflicts.map((c) => c.key), ['b1']);
  const second = mergeContent(B, L, R, { b1: 'local' });
  assert.ok(second.conflicts.some((c) => c.key === 'b'), 'parent clash surfaced');
  const out = mergeContent(B, L, R, { b1: 'local', b: 'local' }).content;
  assert.equal(findNode(out.tree, 'b1').node.title, 'B1 renamed');
  assert.equal(findNode(out.tree, 'b1').parent.id, 'b');
});
