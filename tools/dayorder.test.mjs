// Tests for assets/dayorder.js: a day whose stops may or may not have a time.
// Run: node tools/dayorder.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const O = createRequire(import.meta.url)('../assets/dayorder.js');

let pass = 0, all = 0;
const check = (name, fn) => { all++; try { fn(); pass++; } catch (e) { console.log(`  FAIL ${name}: ${e.message}`); process.exitCode = 1; } };
const at = (slot, actId, x = {}) => ({ [slot]: { actId, isStart: true, span: 1, who: 'ann', attendees: ['ann'], ...x } });
const any = (o, day = 'fri1') => Object.fromEntries(Object.entries(o).map(([id, pos]) => [id, { day, pos, actId: id, span: 2 }]));
const flight = (pos, key = 'f:1') => ({ key, flight: {}, timed: true, pos });
const read = line => line.map(x => (x.flight ? 'flight' : x.entry.actId)).join(' ');
// Applies the places given out and reads the day again.
const apply = (slots, anytime, order, more) => {
  const next = structuredClone(anytime);
  O.settle(order).forEach((pos, id) => { next[id].pos = pos; });
  return read(O.line(slots, next, 'fri1', more));
};
const pick = (line, names) => names.split(' ').map(n => line.find(x => (x.flight ? 'flight' : x.entry.actId) === n));

check('timed and untimed make one list, flights included', () => {
  const slots = { ...at(4, 'market'), ...at(20, 'dinner') };
  assert.equal(read(O.line(slots, any({ books: 601, tea: 602 }), 'fri1', [flight(535)])), 'flight market books tea dinner');
});
check('at the same place, the one with the time comes first', () => {
  assert.equal(read(O.line(at(4, 'market'), any({ books: 600 }), 'fri1')), 'market books');
});
check('another day, a spoiled entry or an odd id is not shown, and does no harm', () => {
  const bad = { ...any({ x: 1 }, 'sat2'), y: null, z: 'text', w: { day: 'fri1' }, "a');alert(1)//": { day: 'fri1', actId: 'evil', pos: 1 }, ok: { day: 'fri1', actId: 'ok', pos: 'later' } };
  assert.equal(read(O.line({}, bad, 'fri1')), 'ok');
  assert.deepEqual(O.line(undefined, undefined, 'fri1'), []);
  assert.deepEqual(O.line({}, [1, 2], 'fri1'), []);
});
check('nothing to change when the day already reads right', () => {
  const line = O.line(at(4, 'market'), any({ a: 601, b: 602, c: 603 }), 'fri1');
  assert.equal(O.settle(line).size, 0);
});
check('moving one gives only that one a new place', () => {
  const a = any({ a: 601, b: 602, c: 603, d: 604 }), line = O.line(at(4, 'market'), a, 'fri1');
  const order = pick(line, 'market d a b c').map(x => (x.at === 'd' ? { at: 'd', pos: null } : x));
  assert.deepEqual([...O.settle(order).keys()], ['d']);
  assert.equal(apply(at(4, 'market'), a, order), 'market d a b c');
});
check('to the top, ahead of everything with a time', () => {
  const s = at(0, 'early'), a = any({ a: 481 });
  assert.equal(apply(s, a, [{ at: 'a', pos: null }, O.line(s, a, 'fri1')[0]]), 'a early');
});
check('a time dragged past untimed ones takes them to its other side', () => {
  const s = { ...at(4, 'market'), ...at(8, 'tour') }, a = any({ a: 601, b: 602 }), line = O.line(s, a, 'fri1');
  assert.equal(read(line), 'market a b tour');
  assert.equal(apply(s, a, pick(line, 'market a tour b')), 'market a tour b');
  assert.equal(apply(s, a, pick(line, 'market tour a b')), 'market tour a b');
  assert.equal(apply(s, a, pick(line, 'a b market tour')), 'a b market tour');
});
check('between two that are half an hour apart, over and over, never out of order', () => {
  const s = { ...at(4, 'x'), ...at(5, 'y') }, a = {};
  let want = [];
  for (let i = 0; i < 200; i++) {
    const id = `n${i}`; a[id] = { day: 'fri1', actId: id, pos: null, span: 1 };
    want.splice(i % 2, 0, id);
    const line = O.line(s, a, 'fri1');
    const order = [line.find(z => z.at === 4), ...want.map(w => (w === id ? { at: id, pos: null } : line.find(z => z.at === w))), line.find(z => z.at === 5)];
    O.settle(order).forEach((pos, k) => { a[k].pos = pos; });
    assert.equal(read(O.line(s, a, 'fri1')), ['x', ...want, 'y'].join(' '), `after ${i + 1}`);
  }
});
check('any order asked for is the order it reads in', () => {
  let seed = 7; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let t = 0; t < 400; t++) {
    const s = {}, a = {}, names = [];
    for (let i = 0; i < rnd(5); i++) Object.assign(s, at(i * 3 + rnd(3), `t${i}`));
    for (let i = 0; i < 1 + rnd(7); i++) { a[`u${i}`] = { day: 'fri1', actId: `u${i}`, span: 1, pos: 400 + rnd(900) / (1 + rnd(3)) }; names.push(`u${i}`); }
    const fl = rnd(2) ? [flight(400 + rnd(800) + 0.5)] : [];
    const line = O.line(s, a, 'fri1', fl), timed = line.filter(x => x.timed), order = timed.slice();
    names.forEach(n => order.splice(rnd(order.length + 1), 0, line.find(x => x.at === n)));
    assert.equal(apply(s, a, order, fl), read(order), `try ${t}`);
  }
});
check('new ones go after the list, ahead of dinner and an afternoon flight', () => {
  const next = (s, a, more) => O.nextIndex(O.line(s, any(a), 'fri1', more));
  assert.equal(next({}, {}), 0);
  assert.equal(next({ ...at(2, 'market'), ...at(22, 'dinner') }, {}), 1);
  assert.equal(next({ ...at(2, 'market'), ...at(22, 'dinner') }, { a: 541, b: 542 }), 3);
  assert.equal(next(at(22, 'dinner'), { late: 1141 }), 2);
  assert.equal(next({}, {}, [flight(535)]), 1);
  assert.equal(next({}, {}, [flight(1135)]), 0);
});
check('an old time that came back beside its stop is found, and only that', () => {
  const a = { s1: { day: 'fri1', actId: 'market', pos: 1, was: { day: 'fri1', slot: 4 } }, s2: { day: 'fri1', actId: 'tea', pos: 2 } };
  const one = p => O.copies({ fri1: p }, a).map(c => `${c.id}@${c.slot}`).join();
  assert.equal(one(at(4, 'market')), 's1@4');
  assert.equal(one(at(4, 'market', { sid: 's9' })), '', 'put there on purpose by this version');
  assert.equal(one({ ...at(4, 'other'), ...at(8, 'market'), ...at(9, 'tea') }), '');
  assert.deepEqual(O.copies(undefined, a), []);
});
check('what keeps its time: flights, check-ins and bookings', () => {
  ['hi-fly-out', 'hi-fly-home', 'hi-checkin', 'checkout', 'hi-car-pickup', 'hi-luau'].forEach(id => assert.ok(O.keepsTime(id, ''), id));
  ['Dinner, reserved for 7', 'Booked with Ann', 'We have tickets', 'Check in at the hotel', 'Confirmation is in the email'].forEach(w => assert.ok(O.keepsTime('custom-1', w), w));
  ['Farmers market', 'No reservation needed', "Don't need tickets", 'Book shop', 'Drive to the beach', 'Notebook store', ''].forEach(w => assert.ok(!O.keepsTime('custom-1', w), w));
  assert.ok(!O.needsTime('custom-fly-1') && !O.needsTime('hi-volcano') && !O.needsTime('butterfly'));
});
check('what a stop is: one answer, whatever is marked on it', () => {
  assert.deepEqual([{}, { backup: true }, { skip: true }, { done: true }, { backup: true, skip: true }, { backup: true, skip: true, done: true }, { skip: false, done: false, backup: 'yes' }, undefined].map(O.status),
    ['plan', 'backup', 'skip', 'done', 'skip', 'done', 'plan', 'plan']);
});
console.log(`${pass} of ${all} passed`);
