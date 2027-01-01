// node tools/saves.test.mjs: assets/saves.js on its own. Two whole phones on
// one trip are in tools/browser/saves.test.mjs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const box = new Map();
globalThis.localStorage = { getItem: k => (box.has(k) ? box.get(k) : null), setItem: (k, v) => { box.set(k, String(v)); }, removeItem: k => { box.delete(k); }, key: i => [...box.keys()][i] ?? null, get length() { return box.size; } };
let now = 1e12; Date.now = () => now;
globalThis.setTimeout = () => 0;
require('../assets/merge3.js'); require('../assets/pending.js'); require('../assets/saves.js');
const { begin, look, done, relay } = globalThis.BeachSaves, P = 'made-up.json';
let n = 0; const test = (name, fn) => { box.clear(); now += 1e7; fn(); n++; console.log(`  ✓ ${name}`); };
const save = (base, change) => { const s = begin(P, base), r = structuredClone(base); change(r); s.stamp(r); s.sent(r); return r; };
const B = () => ({ stars: { a: 1 }, _saves: { n: 7, ids: ['x7', 'x6'] } });

test('a save signs the trip in front of the codes already there, and counts on', () => {
  const r = save(B(), x => { x.stars.b = 1; });
  assert.equal(r._saves.n, 8); assert.deepEqual(r._saves.ids.slice(1), ['x7', 'x6']); assert.ok(r._saves.ids[0].length >= 6);
  assert.equal(save({ stars: {} }, x => { x.stars.a = 1; })._saves.n, 1);
});
test('the list of codes does not grow for ever', () => {
  let r = {}; for (let i = 0; i < 100; i++) r = save(r, x => { x.i = i; });
  assert.equal(r._saves.ids.length, 60); assert.equal(r._saves.n, 100);
});
test('a copy that has my save, or one built on it, is fine', () => {
  const r = save(B(), x => { x.stars.b = 1; });
  now += 5000; assert.deepEqual(look(P, r), { lost: [], early: false });
  const later = save(r, x => { x.stars.c = 1; }); now += 5000;
  assert.deepEqual(look(P, later), { lost: [], early: false });
});
test('a copy without it, soon after: look again later', () => {
  save(B(), x => { x.stars.b = 1; }); now += 500;
  assert.equal(look(P, { ...B(), other: 1 }).early, true);
});
test('exactly the copy from before my save is a slow read, for a while', () => {
  save(B(), x => { x.stars.b = 1; }); now += 6000;
  assert.equal(look(P, B()).early, true);
  now += 20000; assert.equal(look(P, B()).lost.length, 1);
});
test('a save that ran over mine is noticed, and mine goes back on top of it', () => {
  save(B(), x => { x.stars.b = 1; }); now += 5000;
  const theirs = { stars: { a: 1, z: 1 }, _saves: { n: 8, ids: ['q8', 'x7', 'x6'] } };
  const { lost } = look(P, theirs);
  assert.equal(lost.length, 1); assert.deepEqual(relay(lost, theirs).stars, { a: 1, z: 1, b: 1 });
  done(P, lost); assert.equal(box.size, 0); assert.equal(look(P, theirs).lost.length, 0);
});
test('something I deleted stays deleted', () => {
  save({ list: [{ id: 1 }, { id: 2 }] }, x => { x.list.shift(); }); now += 5000;
  const theirs = { list: [{ id: 1 }, { id: 2 }, { id: 3 }] };
  assert.deepEqual(relay(look(P, theirs).lost, theirs).list, [{ id: 2 }, { id: 3 }]);
});
test('a save that lands late on top of one already seen is still noticed', () => {
  const r = save(B(), x => { x.stars.b = 1; }); now += 4000;
  assert.equal(look(P, r).lost.length, 0); now += 20000;
  assert.equal(look(P, { ...B(), late: 1 }).lost.length, 1);
});
test('seen after a minute: no longer watched', () => {
  const r = save(B(), x => { x.stars.b = 1; }); now += 61000;
  look(P, r); assert.equal(box.size, 0);
});
test('a code that has simply left the list is not a lost save', () => {
  save(B(), x => { x.stars.b = 1; }); now += 864e5;
  const ids = Array.from({ length: 60 }, (_, i) => `y${i}`);
  assert.deepEqual(look(P, { stars: {}, _saves: { n: 90, ids } }), { lost: [], early: false }); assert.equal(box.size, 0);
});
test('the part only the planner can lay down waits for the planner', () => {
  const s = begin(P, B()), r = { ...B(), placed: { d: { 2: 1 } }, flights: [1] }; s.stamp(r);
  s.sent(r, { planner: { base: { placed: {} }, mine: { placed: { d: { 2: 1 } } } }, skip: ['placed'] }); now += 5000;
  const theirs = { ...B(), other: 1 }; let l = look(P, theirs).lost;
  assert.deepEqual(relay(l, theirs).flights, [1]); assert.equal(relay(l, theirs).placed, undefined); done(P, l);
  assert.equal(look(P, theirs).lost.length, 0);
  l = look(P, theirs, { parts: ['planner', 'raw'] }).lost; assert.equal(l.length, 1); assert.ok(l[0].parts.planner && !l[0].parts.raw);
});
test('with no room to store it, the open page still looks after its own', () => {
  const set = localStorage.setItem; localStorage.setItem = () => { throw new Error('full'); };
  save(B(), x => { x.stars.b = 1; }); localStorage.setItem = set; now += 5000;
  const l = look(P, { ...B(), other: 1 }).lost; assert.equal(l.length, 1); done(P, l);
});
test('accounts on: no signing, no looking', () => {
  globalThis.BeachAccounts = { active: true };
  const r = save(B(), x => { x.stars.b = 1; }); assert.deepEqual(r._saves, B()._saves); assert.equal(box.size, 0);
  assert.deepEqual(look(P, {}), { lost: [], early: false }); delete globalThis.BeachAccounts;
});
console.log(`\n${n} passed`);
