// Tests for assets/merge3.js — the merge that stops one person's save from
// undoing another's. Run: node tools/merge3.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { merge3, deepEqual, clone } = require('../assets/merge3.js');

let pass = 0, fail = 0;
const check = (name, fn) => {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + ' — ' + e.message); process.exitCode = 1; }
};

const base = () => ({
  placed: { sat26: {}, sun27: { 4: { actId: 'luau', isStart: true, span: 2 }, 5: { actId: 'luau', isStart: false, span: 2 } } },
  masterChecklist: [{ id: 'a', text: 'Sunscreen', checked: false }, { id: 'b', text: 'Towels', checked: false }],
  dayNotes: { sat26: 'Land 2pm' },
  chat: [{ who: 'lacey', text: 'hi', ts: 1 }],
  hiddenBase: ['x'],
  people: [{ id: 'lacey', name: 'Lacey' }, { id: 'mom', name: 'Mom' }],
  inviteToken: 'abc', inviteEnabled: true,
});

console.log('merge3');

check('the reported bug: a day note saved from a stale page keeps the flight and the shopping item', () => {
  const b = base();
  const theirs = base();                                    // Lacey, already on the server
  theirs.placed.sat26[2] = { actId: 'flight', isStart: true, span: 1 };
  theirs.masterChecklist.push({ id: 'c', text: 'Reef-safe sunscreen', checked: false });
  const mine = base();                                      // Mom, page not refreshed
  mine.dayNotes.sun27 = 'Snorkel gear';
  const out = merge3(b, mine, theirs);
  assert.equal(out.placed.sat26[2].actId, 'flight');
  assert.ok(out.masterChecklist.some(i => i.id === 'c'));
  assert.equal(out.dayNotes.sun27, 'Snorkel gear');
  assert.equal(out.dayNotes.sat26, 'Land 2pm');
});

check('nothing changed here: the result is exactly theirs', () => {
  const theirs = base(); theirs.dayNotes.sat26 = 'Land 3pm'; delete theirs.inviteToken;
  assert.deepEqual(merge3(base(), base(), theirs), theirs);
});

check('nothing changed there: the result is exactly mine', () => {
  const mine = base(); mine.masterChecklist[0].checked = true; mine.hiddenBase = [];
  assert.deepEqual(merge3(base(), mine, base()), mine);
});

check('two people add to the same list at once: both items kept, nothing doubled', () => {
  const mine = base(); mine.masterChecklist.push({ id: 'm', text: 'Spam musubi', checked: false });
  const theirs = base(); theirs.masterChecklist.push({ id: 't', text: 'Dramamine', checked: false });
  const ids = merge3(base(), mine, theirs).masterChecklist.map(i => i.id);
  assert.deepEqual(ids.slice().sort(), ['a', 'b', 'm', 't']);
});

check('one ticks an item while another renames a different one', () => {
  const mine = base(); mine.masterChecklist[0].checked = true;
  const theirs = base(); theirs.masterChecklist[1].text = 'Beach towels';
  const out = merge3(base(), mine, theirs).masterChecklist;
  assert.equal(out.find(i => i.id === 'a').checked, true);
  assert.equal(out.find(i => i.id === 'b').text, 'Beach towels');
});

check('two edits to one item, different fields: both land', () => {
  const mine = base(); mine.masterChecklist[0].checked = true;
  const theirs = base(); theirs.masterChecklist[0].text = 'SPF 50';
  const a = merge3(base(), mine, theirs).masterChecklist.find(i => i.id === 'a');
  assert.deepEqual(a, { id: 'a', text: 'SPF 50', checked: true });
});

check('the same plain value changed on both sides: mine, as the newer', () => {
  const mine = base(); mine.dayNotes.sat26 = 'Land 2:15';
  const theirs = base(); theirs.dayNotes.sat26 = 'Land 2:30';
  assert.equal(merge3(base(), mine, theirs).dayNotes.sat26, 'Land 2:15');
});

check('I remove an item they left alone: it goes', () => {
  const mine = base(); mine.masterChecklist = mine.masterChecklist.filter(i => i.id !== 'b');
  const theirs = base(); theirs.masterChecklist.push({ id: 't', text: 'Dramamine', checked: false });
  assert.deepEqual(merge3(base(), mine, theirs).masterChecklist.map(i => i.id), ['a', 't']);
});

check('they remove an item I left alone: it goes', () => {
  const mine = base(); mine.dayNotes.sun27 = 'x';
  const theirs = base(); theirs.masterChecklist = theirs.masterChecklist.filter(i => i.id !== 'a');
  assert.deepEqual(merge3(base(), mine, theirs).masterChecklist.map(i => i.id), ['b']);
});

check('an edit beats a delete, whichever side made it', () => {
  const mine = base(); mine.masterChecklist = mine.masterChecklist.filter(i => i.id !== 'a');
  const theirs = base(); theirs.masterChecklist[0].checked = true;
  assert.ok(merge3(base(), mine, theirs).masterChecklist.some(i => i.id === 'a' && i.checked));
  const mine2 = base(); mine2.masterChecklist[1].text = 'Big towels';
  const theirs2 = base(); theirs2.masterChecklist = theirs2.masterChecklist.filter(i => i.id !== 'b');
  assert.ok(merge3(base(), mine2, theirs2).masterChecklist.some(i => i.text === 'Big towels'));
});

check('I take an event off the calendar while they add one elsewhere', () => {
  const mine = base(); mine.placed.sun27 = {};
  const theirs = base(); theirs.placed.sat26[8] = { actId: 'dinner', isStart: true, span: 1 };
  const out = merge3(base(), mine, theirs).placed;
  assert.deepEqual(out.sun27, {});
  assert.equal(out.sat26[8].actId, 'dinner');
});

check('chat with no ids: messages from both sides, in order, none repeated', () => {
  const mine = base(); mine.chat.push({ who: 'mom', text: 'landed!', ts: 3 });
  const theirs = base(); theirs.chat.push({ who: 'tyler', text: 'hungry', ts: 2 });
  const out = merge3(base(), mine, theirs).chat;
  assert.deepEqual(out.map(m => m.text), ['hi', 'hungry', 'landed!']);
});

check('plain lists: one side adds, the other removes', () => {
  const mine = base(); mine.hiddenBase = ['x', 'y'];
  const theirs = base(); theirs.hiddenBase = [];
  assert.deepEqual(merge3(base(), mine, theirs).hiddenBase, ['y']);
});

check('someone claims their name while a stale page saves: the claim is kept', () => {
  const mine = base(); mine.dayNotes.sat26 = 'Land 2pm, gate B';
  const theirs = base(); theirs.people[1].claimedAt = 1234;
  assert.equal(merge3(base(), mine, theirs).people.find(p => p.id === 'mom').claimedAt, 1234);
});

check('a new invite link made here survives someone else saving', () => {
  const mine = base(); mine.inviteToken = 'new';
  const theirs = base(); theirs.dayNotes.sun27 = 'x';
  const out = merge3(base(), mine, theirs);
  assert.equal(out.inviteToken, 'new');
  assert.equal(out.dayNotes.sun27, 'x');
});

check('a key only they have is kept; a key I deleted that they did not touch is dropped', () => {
  const mine = base(); delete mine.inviteEnabled;
  const theirs = base(); theirs.tokenVersion = 2;
  const out = merge3(base(), mine, theirs);
  assert.equal(out.tokenVersion, 2);
  assert.equal('inviteEnabled' in out, false);
});

check('no base at all (first save of a field): both sides are kept where they can be', () => {
  const out = merge3(undefined, { a: [{ id: 1 }], n: { x: 1 } }, { a: [{ id: 2 }], n: { y: 2 } });
  assert.deepEqual(out.a.map(i => i.id).sort(), [1, 2]);
  assert.deepEqual(out.n, { x: 1, y: 2 });
});

check('repeated plain values cannot be paired up, so mine stands', () => {
  assert.deepEqual(merge3(['a', 'a'], ['a', 'a', 'b'], ['a', 'a', 'c']), ['a', 'a', 'b']);
});

check('the inputs are never modified, and the result shares nothing with them', () => {
  const b = base(), mine = base(), theirs = base();
  mine.dayNotes.sun27 = 'x'; theirs.masterChecklist.push({ id: 't', text: 'T', checked: false });
  const snap = [clone(b), clone(mine), clone(theirs)];
  const out = merge3(b, mine, theirs);
  out.masterChecklist[0].text = 'changed'; out.placed.sun27[4].span = 9;
  assert.deepEqual([b, mine, theirs], snap);
});

check('deepEqual: key order and undefined keys do not count as differences', () => {
  assert.ok(deepEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 }));
  assert.ok(deepEqual({ a: 1, b: undefined }, { a: 1 }));
  assert.ok(!deepEqual({ a: 1 }, { a: '1' }));
  assert.ok(!deepEqual([1, 2], [2, 1]));
});

console.log(`\n${pass} passed, ${fail} failed`);

// The calendar merge that builds on this one, so one command runs both.
await import('./stops.test.mjs');
