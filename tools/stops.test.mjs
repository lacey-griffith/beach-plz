// Tests for assets/stops.js — merging the calendar one stop at a time.
// Run: node tools/stops.test.mjs (tools/merge3.test.mjs runs it too)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { merge, read } = require('../assets/stops.js');

let pass = 0, fail = 0;
const check = (name, fn) => {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + ' — ' + e.message); process.exitCode = 1; }
};

const TOTAL = 30;
const stop = (actId, slot, span, x = {}) => Object.fromEntries(Array.from({ length: span }, (_, i) =>
  [slot + i, { actId, isStart: i === 0, span, who: 'ann', attendees: ['ann'], ...x }]));
const cal = (mon = {}, tue = {}) => ({ mon28: mon, tue29: tue });
const show = p => read(p).map(s => `${s.day}@${s.slot}+${s.span}:${s.actId}${s.data.meal ? '=' + s.data.meal : ''}`);
const go = (b, m, t) => merge(b, m, t, TOTAL);

console.log('stops');

check('one moves a stop while the other marks it lunch: one stop, moved and marked', () => {
  const b = cal(stop('gio', 7, 2)), moved = cal(stop('gio', 12, 2)), marked = cal(stop('gio', 7, 2, { meal: 'lunch' }));
  assert.deepEqual(show(go(b, marked, moved).placed), ['mon28@12+2:gio=lunch']);
  assert.deepEqual(show(go(b, moved, marked).placed), ['mon28@12+2:gio=lunch']);
});
check('moved to another day while marked: follows it there', () => {
  const r = go(cal(stop('gio', 7, 2)), cal(stop('gio', 7, 2, { meal: 'lunch' })), cal({}, stop('gio', 4, 2)));
  assert.deepEqual(show(r.placed), ['tue29@4+2:gio=lunch']);
});
check('both add stops at overlapping times: both kept, the server\'s keeps its time', () => {
  const r = go(cal(), cal(stop('drive', 4, 4)), cal(stop('gio', 6, 2)));
  assert.deepEqual(show(r.placed), ['mon28@6+2:gio', 'mon28@8+4:drive']);
  assert.deepEqual(r.bumped.map(x => [x.stop.actId, x.from, x.stop.slot]), [['drive', 4, 8]]);
});
check('no later time free: the latest earlier one', () => {
  const r = go(cal(), cal(stop('drive', 27, 3)), cal(stop('gio', 26, 4)));
  assert.deepEqual(show(r.placed), ['mon28@23+3:drive', 'mon28@26+4:gio']);
});
check('no room all day: handed back rather than dropped', () => {
  const r = go(cal(), cal(stop('drive', 0, 4)), cal(stop('all', 0, 30)));
  assert.deepEqual(show(r.placed), ['mon28@0+30:all']);
  assert.deepEqual(r.homeless.map(x => x.stop.actId), ['drive']);
});
check('taken off by one, untouched by the other: gone', () => {
  const b = cal(stop('gio', 7, 2));
  assert.deepEqual(show(go(b, cal(), b).placed), []);
  assert.deepEqual(show(go(b, b, cal()).placed), []);
});
check('taken off by one, changed by the other: kept, and reported', () => {
  const r = go(cal(stop('gio', 7, 2)), cal(stop('gio', 7, 2, { meal: 'dinner' })), cal());
  assert.deepEqual(show(r.placed), ['mon28@7+2:gio=dinner']);
  assert.deepEqual(r.kept, [{ actId: 'gio', day: 'mon28', slot: 7 }]);
});
check('the same stop added at the same time on both: one stop', () => {
  assert.deepEqual(show(go(cal(), cal(stop('gio', 7, 2)), cal(stop('gio', 7, 2))).placed), ['mon28@7+2:gio']);
});
check('the same activity twice on a day stays two stops', () => {
  const b = cal({ ...stop('beach', 4, 2), ...stop('beach', 20, 2) });
  const m = cal({ ...stop('beach', 4, 2, { meal: 'lunch' }), ...stop('beach', 20, 2) });
  const t = cal({ ...stop('beach', 4, 2), ...stop('beach', 22, 2) });
  assert.deepEqual(show(go(b, m, t).placed), ['mon28@4+2:beach=lunch', 'mon28@22+2:beach']);
});
check('made longer into a time just taken: the new stop keeps its time', () => {
  const r = go(cal(stop('gio', 7, 2)), cal(stop('gio', 7, 6)), cal({ ...stop('gio', 7, 2), ...stop('look', 10, 1) }));
  assert.deepEqual(show(r.placed), ['mon28@7+2:gio', 'mon28@10+1:look']);
});
check('people added by each side are both kept', () => {
  const r = go(cal(stop('gio', 7, 2)), cal(stop('gio', 7, 2, { attendees: ['ann', 'bob'] })), cal(stop('gio', 7, 2, { attendees: ['ann', 'cy'] })));
  assert.deepEqual([...r.placed.mon28[7].attendees].sort(), ['ann', 'bob', 'cy']);
});
check('fields this version has never heard of survive a move', () => {
  const r = go(cal(stop('gio', 7, 2)), cal(stop('gio', 12, 2)), cal(stop('gio', 7, 2, { someday: { a: 1 } })));
  assert.deepEqual(r.placed.mon28[12].someday, { a: 1 });
});
check('days only one copy has are carried', () => {
  const r = go(cal(), { mon28: {} }, { mon28: {}, fri8: stop('gio', 7, 2) });
  assert.deepEqual(show(r.placed), ['fri8@7+2:gio']);
});
check('nothing changed: the calendar comes back exactly as it was', () => {
  const b = cal({ ...stop('gio', 7, 2, { meal: 'lunch', drive: true }), ...stop('look', 10, 1) }, stop('gio', 3, 2));
  assert.equal(JSON.stringify(go(b, b, b).placed), JSON.stringify(b));
});

check('with ids: added here, answer lost, then moved here: one stop, where it was moved to', () => {
  const r = go(cal(), cal({}, stop('gio', 4, 2, { sid: 'st-1' })), cal(stop('gio', 7, 2, { sid: 'st-1' })));
  assert.deepEqual(show(r.placed), ['tue29@4+2:gio']);
});
check('with ids: the same idea twice, one moved and one marked, stay told apart', () => {
  const b = cal({ ...stop('gio', 2, 2, { sid: 'a' }), ...stop('gio', 8, 2, { sid: 'b' }) });
  const r = go(b, cal({ ...stop('gio', 8, 2, { sid: 'a' }), ...stop('gio', 12, 2, { sid: 'b' }) }), cal({ ...stop('gio', 2, 2, { sid: 'a', meal: 'lunch' }), ...stop('gio', 8, 2, { sid: 'b' }) }));
  assert.deepEqual(show(r.placed).sort(), ['mon28@12+2:gio', 'mon28@8+2:gio=lunch']);
});

// ── Stops with no time (assets/dayorder.js) ──
const free = (id, day, pos, x = {}) => ({ [id]: { day, pos, actId: 'gio', span: 2, who: 'ann', attendees: ['ann'], ...x } });
const both = (b, m, t) => merge(b[0], m[0], t[0], TOTAL, { base: b[1], mine: m[1], theirs: t[1] });
const list = r => read(r.placed, r.anytime).map(s => `${s.day}@${s.slot ?? `~${s.pos}`}:${s.actId}${s.data.meal ? '=' + s.data.meal : ''}${s.data.done ? ' done' : ''}`).sort();

check('no time: moved in the list by one, ticked by the other: one stop, both changes', () => {
  const b = [cal(), free('s1', 'mon28', 601)];
  assert.deepEqual(list(both(b, [cal(), free('s1', 'mon28', 700)], [cal(), free('s1', 'mon28', 601, { done: true })])), ['mon28@~700:gio done']);
  assert.deepEqual(list(both(b, [cal(), free('s1', 'mon28', 601, { done: true })], [cal(), free('s1', 'tue29', 700)])), ['tue29@~700:gio done']);
});
check('given a time by one, ticked by the other: one stop, at that time', () => {
  const b = [cal(), free('s1', 'mon28', 601)], timed = [cal(stop('gio', 7, 2, { sid: 's1' })), {}], ticked = [cal(), free('s1', 'mon28', 601, { done: true })];
  assert.deepEqual(list(both(b, timed, ticked)), ['mon28@7:gio done']);
  assert.deepEqual(list(both(b, ticked, timed)), ['mon28@7:gio done']);
});
check('its time taken off by one, marked lunch by the other on a page that gave it no id', () => {
  const b = [cal(stop('gio', 7, 2)), {}], off = [cal(), free('s1', 'mon28', 601)], lunch = [cal(stop('gio', 7, 2, { meal: 'lunch' })), {}];
  assert.deepEqual(list(both(b, off, lunch)), ['mon28@~601:gio=lunch']);
  assert.deepEqual(list(both(b, lunch, off)), ['mon28@~601:gio=lunch']);
});
check('both take the time off at once: still one stop, with the id the server has', () => {
  const r = both([cal(stop('gio', 7, 2)), {}], [cal(), free('mine', 'mon28', 601)], [cal(), free('theirs', 'mon28', 601)]);
  assert.deepEqual(Object.keys(r.anytime), ['theirs']);
});
check('both add the same place to the same day: one stop; to other days: two', () => {
  assert.equal(list(both([cal(), {}], [cal(), free('a', 'mon28', 720)], [cal(), free('b', 'mon28', 721)])).length, 1);
  assert.equal(list(both([cal(), {}], [cal(), free('a', 'mon28', 720)], [cal(), free('b', 'tue29', 721)])).length, 2);
});
check('taken off by one: gone, unless the other changed it, and then it is reported', () => {
  const b = [cal(), free('s1', 'mon28', 601)];
  assert.deepEqual(list(both(b, [cal(), {}], b)), []);
  const r = both(b, [cal(), {}], [cal(), free('s1', 'mon28', 601, { meal: 'dinner' })]);
  assert.deepEqual(list(r), ['mon28@~601:gio=dinner']);
  assert.deepEqual(r.kept, [{ actId: 'gio', day: 'mon28', slot: null }]);
});
check('it never takes a time from anything', () => {
  const r = both([cal(), {}], [cal(), free('s1', 'mon28', 600)], [cal(stop('drive', 4, 4)), {}]);
  assert.deepEqual(list(r), ['mon28@4:drive', 'mon28@~600:gio']);
  assert.equal(r.bumped.length, 0);
});
check('what a later version adds to one is carried along', () => {
  const b = [cal(), free('s1', 'mon28', 601)], x = [cal(), free('s1', 'mon28', 601, { later: { a: 1 } })];
  assert.deepEqual(both(b, [cal(), free('s1', 'mon28', 650)], x).anytime.s1.later, { a: 1 });
});

console.log(`\n${pass} passed, ${fail} failed`);
