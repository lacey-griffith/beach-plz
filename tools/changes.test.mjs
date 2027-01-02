// Tests for assets/changes.js: who changed what on the days, and putting it back.
// Run: node tools/changes.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../assets/changes.js'), S = require('../assets/stops.js'), { clone } = require('../assets/merge3.js');

let pass = 0, fail = 0;
const check = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log(`  ✗ ${name}\n    ${e.message}`); } };
const TOTAL = 30, MIN = 60000, DAYS = ['thu31', 'fri1', 'sat2'];
const at = (actId, slot, span = 2, x = {}) => Object.fromEntries(Array.from({ length: span }, (_, i) => [slot + i, { actId, isStart: i === 0, span, who: 'ann', attendees: ['ann'], sid: `st-${actId}`, ...x }]));
const any = (actId, day, pos, x = {}) => ({ [`st-${actId}`]: { day, pos, actId, span: 2, who: 'ann', attendees: ['ann'], ...x } });
const names = { tea: 'Tea room', books: 'Bookstore', falls: 'Falls', cafe: 'Cafe' };
const acts = Object.keys(names).map(id => ({ id, name: names[id] }));
const say = { day: d => ({ thu31: 'Thu', fri1: 'Fri', sat2: 'Sat' }[d] || 'another day'), time: s => `slot ${s}`, length: n => `${n / 2}hr`, person: k => ({ ann: 'Ann', bob: 'Bob' }[k] || 'Someone') };
const said = c => C.words(c, say).map(w => w.b || w).join('');
// A trip, and what one person does to it.
function trip(placed, anytime) {
  const t = { placed: { thu31: {}, fri1: {}, sat2: {}, ...placed }, anytime: anytime || {}, acts, shelf: [], log: {}, now: 1700000000000 };
  t.does = (who, fn, wait = 60) => {
    const before = C.snap(t.placed, t.anytime, t.acts);
    t.now += wait * MIN; fn(t);
    t.log = C.note(t.log, C.between(before, C.snap(t.placed, t.anytime, t.acts), st => names[st.actId]), { who, now: t.now, undoes: t.undoes || null });
    return C.list(t.log)[0];
  };
  t.set = (day, slot, x) => { const e = t.placed[day][slot]; for (let i = slot; i < slot + e.span; i++) t.placed[day][i] = { ...t.placed[day][i], ...x }; };
  t.back = c => C.undo(c, { placed: t.placed, anytime: t.anytime, days: DAYS, total: TOTAL, aside: (act, day, slot) => t.shelf.find(x => x.act === act && x.day === day && x.slot === slot) || null });
  t.undo = (who, c) => { const r = t.back(c); assert.ok(r, 'can be undone'); t.undoes = c.who; const e = t.does(who, () => { t.placed = r.placed; t.anytime = r.anytime; }); t.undoes = null; return { r, e }; };
  return t;
}
const show = t => S.read(t.placed, t.anytime).map(s => `${s.actId}@${s.day}${s.slot === null ? '' : `:${s.slot}`}`).sort().join(' ');

check('each thing a person can do is said in a few words', () => {
  const t = trip({ thu31: { ...at('tea', 4), ...at('books', 8) } }, { ...any('falls', 'thu31', 700), ...any('cafe', 'thu31', 800) });
  const go = (fn, want) => assert.equal(said(t.does('bob', fn)), want);
  go(() => t.set('thu31', 4, { done: true }), 'marked Tea room done');
  go(() => t.set('thu31', 4, { done: false }), 'marked Tea room not done');
  go(() => t.set('thu31', 4, { skip: true }), 'skipped Tea room');
  go(() => t.set('thu31', 4, { skip: undefined }), 'put Tea room back in the plan');
  go(() => { t.anytime['st-cafe'].backup = true; }, 'made Cafe a backup');
  go(() => { delete t.anytime['st-cafe'].backup; }, 'made Cafe part of the plan');
  go(() => { t.placed.thu31 = { ...at('tea', 6), ...at('books', 8) }; }, 'set Tea room for slot 6');
  go(() => { t.placed.thu31 = at('tea', 6); t.placed.fri1 = at('books', 8); }, 'moved Bookstore from Thu to Fri');
  go(() => { t.anytime['st-falls'].pos = 900; }, 'changed the order on Thu');
  go(() => { t.anytime['st-falls'].attendees = ['ann', 'bob']; }, 'changed who’s going to Falls');
  go(() => { t.anytime['st-falls'].span = 4; }, 'made Falls 2hr long');
  go(() => { t.anytime['st-falls'].override = { name: 'Falls', n: 'the code is 1234' }; }, 'edited Falls');
  go(() => { delete t.anytime['st-falls']; }, 'moved Falls from Thu to ideas');
  go(() => { Object.assign(t.anytime, any('falls', 'sat2', 700)); t.anytime['st-new'] = t.anytime['st-falls']; delete t.anytime['st-falls']; }, 'added Falls to Sat');
  go(() => { t.acts = acts.filter(a => a.id !== 'cafe'); delete t.anytime['st-cafe']; }, 'deleted the idea Cafe');
  assert.ok(!JSON.stringify(t.log).includes('1234'), 'what was typed is never kept here');
});
check('doing nothing says nothing', () => {
  const t = trip({ thu31: at('tea', 4) });
  t.does('bob', () => {}); t.does('bob', () => t.set('thu31', 4, { done: false })); t.does('bob', () => t.set('thu31', 4, { attendees: ['ann'] }));
  assert.deepEqual(t.log, {});
});
check('making room in the order for a stop is not news of its own', () => {
  const t = trip({}, { ...any('tea', 'thu31', 700), ...any('falls', 'thu31', 701) });
  const c = t.does('bob', () => { t.anytime['st-tea'] = { ...t.anytime['st-tea'], day: 'fri1' }; t.anytime['st-falls'].pos = 720; });
  assert.equal(c.i.length, 1); assert.equal(said(c), 'moved Tea room from Thu to Fri');
});
check('many at once are one change', () => {
  const t = trip({ thu31: { ...at('tea', 4), ...at('books', 8) } });
  const c = t.does('bob', () => { t.placed.thu31 = {}; Object.assign(t.anytime, any('tea', 'thu31', 600), any('books', 'thu31', 720)); });
  assert.equal(said(c), 'took the time off 2 plans');
  t.undo('ann', c); assert.equal(show(t), 'books@thu31:8 tea@thu31:4');
});
check('a change of mind soon after is one change, and back again is none', () => {
  const t = trip({ thu31: at('tea', 4) });
  t.does('bob', () => { t.placed.thu31 = at('tea', 6); }); t.does('bob', () => { t.placed.thu31 = at('tea', 9); }, 1);
  assert.equal(C.list(t.log).length, 1); assert.equal(said(C.list(t.log)[0]), 'set Tea room for slot 9');
  assert.equal(C.list(t.log)[0].i[0].b.slot, 4, 'from where it first was');
  t.does('bob', () => { t.placed.thu31 = at('tea', 4); }, 1); assert.deepEqual(t.log, {});
  t.does('bob', () => t.set('thu31', 4, { skip: true })); t.does('ann', () => t.set('thu31', 4, { skip: undefined }), 1);
  assert.equal(C.list(t.log).length, 2, 'two people are two changes');
  t.does('bob', () => t.set('thu31', 4, { skip: true })); t.does('bob', () => t.set('thu31', 4, { skip: undefined }), 30);
  assert.equal(C.list(t.log).length, 4, 'and so is half an hour later');
});
check('put on a day, then changed: still new, and off again is nothing', () => {
  const t = trip();
  t.does('bob', () => { Object.assign(t.anytime, any('tea', 'thu31', 700)); }); t.does('bob', () => { t.anytime['st-tea'].backup = true; t.anytime['st-tea'].override = { n: 'x' }; }, 1);
  const c = C.list(t.log)[0]; assert.equal(said(c), 'added Tea room to Thu');
  const r = t.back(c); assert.equal(r.gave.length, 1); assert.ok(r.gave[0].data.override, 'to ideas with its edits');
  t.does('bob', () => { t.anytime = {}; }, 1); assert.deepEqual(t.log, {});
});
check('changed, then to ideas: it goes back as it first was', () => {
  const t = trip({}, any('tea', 'thu31', 700));
  t.does('bob', () => { t.anytime['st-tea'].pos = 800; }); t.does('bob', () => { t.shelf.push({ act: 'tea', day: 'thu31', slot: undefined, data: { who: 'ann', attendees: ['ann'] }, set: {} }); t.anytime = {}; }, 1);
  assert.equal(C.list(t.log).length, 1); t.undo('ann', C.list(t.log)[0]); assert.equal(t.anytime['st-tea'].pos, 700);
});

check('undo: where it was, who was going, what it was', () => {
  const t = trip({ thu31: { ...at('tea', 4, 2, { override: { name: 'High tea' }, done: true }), ...at('books', 8) } });
  const c = t.does('bob', () => { t.placed.sat2 = at('tea', 10, 4, { override: { name: 'High tea' }, attendees: ['bob'], backup: true }); delete t.placed.thu31[4]; delete t.placed.thu31[5]; });
  const { e } = t.undo('ann', c), s = t.placed.thu31[4];
  assert.deepEqual([s.span, s.attendees, s.done, s.backup, s.override.name, s.sid], [2, ['ann'], true, undefined, 'High tea', 'st-tea']);
  assert.equal(said(e), 'undid Bob’s change to Tea room'); assert.equal(t.back(c), null, 'and only once');
  assert.ok(t.back(e), 'the undo can be undone too');
});
check('undo of a stop sent to ideas needs what the idea kept', () => {
  const t = trip({ thu31: at('tea', 4, 2, { meal: 'lunch', skip: true }) });
  const c = t.does('bob', () => { t.placed.thu31 = {}; }); assert.equal(t.back(c), null);
  t.shelf.push({ act: 'tea', day: 'thu31', slot: 4, data: { who: 'ann', attendees: ['ann'], meal: 'lunch', override: { n: 'kept' } }, set: 'that one' });
  const { r } = t.undo('ann', c), s = t.placed.thu31[4];
  assert.deepEqual([s.meal, s.skip, s.override.n, s.sid, r.took[0].set], ['lunch', true, 'kept', 'st-tea', 'that one']);
});
check('no undo when it was changed since, its time is taken, its day is gone, or it was an edit', () => {
  const t = trip({ thu31: at('tea', 4) }), c = t.does('bob', () => { t.placed.thu31 = at('tea', 9); });
  t.placed.thu31 = { ...at('tea', 9), ...at('books', 5) }; assert.equal(t.back(c), null, 'taken');
  t.placed.thu31 = at('tea', 11); assert.equal(t.back(c), null, 'changed since');
  t.placed.thu31 = at('tea', 9, 2, { done: true }); assert.ok(t.back(c), 'something else about it may have changed');
  const far = trip({ thu31: at('tea', 4) }), x = far.does('bob', () => { far.placed.thu31 = {}; far.placed.sat2 = at('tea', 4); });
  assert.equal(C.undo(x, { placed: far.placed, anytime: {}, days: ['fri1', 'sat2'], total: TOTAL, aside: () => null }), null, 'its day is gone');
  const e = far.does('bob', () => far.set('sat2', 4, { override: { cost: 5 } })); assert.equal(far.back(e), null, 'an edit');
});
check('all of it or none of it', () => {
  const t = trip({}, { ...any('tea', 'thu31', 700), ...any('books', 'thu31', 701), ...any('falls', 'thu31', 702) });
  const c = t.does('bob', () => { t.anytime['st-tea'].pos = 710; t.anytime['st-books'].pos = 709; });
  t.anytime['st-books'].pos = 720; assert.equal(t.back(c), null); t.anytime['st-books'].pos = 709;
  const before = clone(t.anytime), r = t.back(c); assert.deepEqual(t.anytime, before, 'nothing moves until it is used'); assert.equal(r.anytime['st-tea'].pos, 700);
});

check('the newest stays newest when two phones disagree about the time', () => {
  const t = trip({ thu31: at('tea', 4) });
  t.does('bob', () => t.set('thu31', 4, { skip: true })); t.now -= 300 * MIN; t.does('ann', () => t.set('thu31', 4, { skip: undefined }));
  assert.equal(said(C.list(t.log)[0]), 'put Tea room back in the plan'); assert.deepEqual(C.lost(t.log, S.read(t.placed)), []);
});
check('it stays short', () => {
  const t = trip({ thu31: at('tea', 4) });
  for (let i = 0; i < 70; i++) t.does('bob', () => t.set('thu31', 4, { done: i % 2 === 0 }));
  assert.equal(C.list(t.log).length, C.MOST); assert.equal(C.list(t.log)[0].t, t.now);
});
check('anything in there that is not a change is passed over', () => {
  const bad = JSON.parse('{"__proto__":{"t":1,"i":[]},"x":{"t":1,"i":[]},"ch-aaaa":5,"ch-bbbb":{"t":"1","i":[]},"ch-cccc":{"t":1,"i":[{"d":3}]},"ch-dddd":{"t":1,"who":"x","i":[{"act":"tea","n":"<b>","d":"thu31","a":"no"}]}}');
  assert.deepEqual(C.list(bad), []); assert.deepEqual(C.list(null), []); assert.deepEqual(C.list([1]), []);
});
check('which days it is about', () => {
  const t = trip({ thu31: at('tea', 4) }), c = t.does('bob', () => { t.placed.thu31 = {}; t.placed.sat2 = at('tea', 4); });
  assert.deepEqual(DAYS.map(d => C.about(c, d)), [true, false, true]);
});

const marks = (t, e) => C.lost(t.log, S.read(t.placed, t.anytime)).map(({ stop, set }) => [stop.actId, set]);
check('marks a very old page took off are put back, with its id', () => {
  const t = trip({ thu31: { ...at('tea', 4), ...at('books', 8) } });
  t.does('bob', () => t.set('thu31', 4, { skip: true })); t.does('bob', () => t.set('thu31', 8, { done: true, backup: true })); assert.deepEqual(marks(t), []);
  t.placed.thu31 = { ...at('tea', 4, 2, { sid: undefined }), ...at('books', 8, 2, { sid: undefined }) };
  assert.deepEqual(marks(t), [['tea', { sid: 'st-tea', skip: true }], ['books', { sid: 'st-books', done: true, backup: true }]]);
});
check('a tick taken off by a page that knows ticks stays off, and a skip it can’t know comes back', () => {
  const t = trip({ thu31: at('tea', 4) });
  t.does('bob', () => t.set('thu31', 4, { done: true, backup: true })); t.placed.thu31 = at('tea', 4, 2, { backup: true }); assert.deepEqual(marks(t), []);
  t.placed.thu31 = at('tea', 4); assert.deepEqual(marks(t), [['tea', { backup: true }]]);
});
check('and one somebody took off is not put back, nor one on a stop that is gone', () => {
  const t = trip({ thu31: at('tea', 4) });
  t.does('bob', () => t.set('thu31', 4, { skip: true })); t.does('ann', () => t.set('thu31', 4, { skip: undefined })); assert.deepEqual(marks(t), []);
  t.does('bob', () => t.set('thu31', 4, { skip: true })); t.does('ann', () => { t.placed.thu31 = {}; }); t.placed.thu31 = at('tea', 4, 2, { sid: undefined }); assert.deepEqual(marks(t), []);
});

console.log(`${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
