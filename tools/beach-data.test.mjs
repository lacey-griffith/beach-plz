// Rows to the record the pages know, and back to only the rows that changed.
// Run: node tools/beach-data.test.mjs
import { createRequire } from 'node:module';
const D = createRequire(import.meta.url)('../assets/beach-data.js');
let passed = 0, failed = 0;
const ok = (c, n, d) => { if (c) passed++; else { failed++; console.log('✗ ' + n + (d === undefined ? '' : ' ' + JSON.stringify(d))); } };
const stop = (id, day, start, len = 60, more = {}) => ({ id, day, start_min: start, length_min: len, act_id: 'hi-' + id, title: id, who: 'ana', people: ['ana'], override: {}, extra: {}, done: false, meal: null, drive: null, ...more });
const snap = more => ({ rev: 7, trip: { slug: 't', name: 'T', emoji: '', theme: 'ocean', location: '', address: '', start_date: '2027-03-01', end_date: '2027-03-03', extra: {} },
  members: [{ key: 'ana', name: 'Ana', role: 'trip_admin', extra: {} }, { key: 'ben', name: 'Ben', role: 'crew', extra: {} }], stops: [stop('a', '2027-03-01', 600)], ...more });
const copy = x => JSON.parse(JSON.stringify(x));
const diff = (s, edit) => { const base = copy(D.toRecord(s)), sent = copy(base); edit(sent); return D.changes({ base, sent, snap: s, me: 'ana' }); };
const at = (rec, day) => Object.entries(rec.placed[day]).filter(([, e]) => e.isStart).map(([k, e]) => `${e.sid}@${k}`).join(' ');

ok(diff(snap(), () => {}).length === 0, 'nothing changed, nothing sent');
let ops = diff(snap(), r => { const e = r.placed.mon1[4], f = r.placed.mon1[5]; r.placed.mon1 = {}; r.placed.tue2[6] = e; r.placed.tue2[7] = f; });
ok(ops.length === 1 && ops[0].id === 'a' && ops[0].set.day === '2027-03-02' && ops[0].set.start_min === 660 && Object.keys(ops[0].set).length === 2, 'a move is one change to one row', ops);
ops = diff(snap(), r => { r.placed.mon1 = {}; }); ok(ops.length === 1 && ops[0].del, 'taking off the only stop is sent', ops);
ops = diff(snap(), r => { delete r.placed.mon1; }); ok(ops.length === 0, 'a day the page never had says nothing about it', ops);
ops = diff(snap(), r => { r.placed.wed3[0] = { ...r.placed.mon1[4] }; r.placed.wed3[1] = { ...r.placed.mon1[5] }; });
ok(ops.length === 1 && ops[0].id === 'a' && ops[0].set.day === '2027-03-03', 'one id in two places is one stop, where it was moved to', ops);
ops = diff(snap(), r => { r.placed.mon1[4].attendees = ['ana', 'ben']; }); ok(ops[0].people_add.join() === 'ben' && !ops[0].people_del && !ops[0].set, 'one more person is only that person', ops);

const stars = snap({ idea_stars: [{ idea: 'hi-a', who: 'ana', on: true }, { idea: 'hi-a', who: 'ben', on: true }, { idea: 'hi-b', who: 'ben', on: false }] });
ok(JSON.stringify(D.toRecord(stars).starred) === '{"hi-a":{"ana":true,"ben":true},"hi-b":{}}' && diff(stars, () => {}).length === 0, 'stars come and go unchanged');
ops = diff(stars, r => { delete r.starred['hi-a'].ana; delete r.starred['hi-a'].ben; r.starred['hi-c'] = { ana: true }; });
ok(JSON.stringify(ops) === '[{"t":"star","id":"hi-a","who":"ana","on":false},{"t":"star","id":"hi-c","who":"ana","on":true}]', 'only your own stars are ever sent', ops);

let rec = D.toRecord(snap({ stops: [stop('x', '2027-03-01', 480), stop('y', '2027-03-01', 480), stop('a', '2027-03-01', 540), stop('b', '2027-03-01', 600)] }));
ok(at(rec, 'mon1') === 'x@0 a@2 b@4 y@6', 'a clash moves only the one that clashes', at(rec, 'mon1')); ok(rec._shifted.length === 1 && rec._shifted[0].id === 'y', 'and says which');
rec = D.toRecord(snap({ stops: Array.from({ length: 20 }, (_, i) => stop('s' + i, '2027-03-01', 480 + (i % 15) * 60)) }));
ok(rec._shifted.filter(s => s.slot === null).length === 5, 'stops with no room at all are named');

const nasty = '1" onfocus="x" <img src=x onerror=1>';
rec = D.toRecord(snap({ stops: [stop('a', '2027-03-01', 600, 60, { override: { name: nasty, cost: nasty, url: 'javascript:1' }, extra: { note: nasty } })], stays: [{ id: '1', name: nasty }], stay_secrets: [{ id: '1', door_code: 'a<b"c' }], page_data: JSON.parse('{"__proto__": {"bad": 1}, "more": {"x\\"": "<"}}') }));
const { condoInfo, ...rest } = copy(rec), all = JSON.stringify(rest) + condoInfo.name;
ok(!/<|onfocus=\\"/.test(all) && rec.placed.mon1[4].override.cost === 0 && rec.placed.mon1[4].override.url === '', 'text cannot turn into markup or leave its attribute', all.slice(0, 300));
ok(condoInfo.doorCode === 'a<b"c', 'a door code is exactly what was typed'); ok({}.bad === undefined && rec.bad === undefined, 'no odd keys');
ok(condoInfo.doorCode_2 === '' && condoInfo.stayCount === 1, 'a house that is not there arrives as empty, not missing');

ops = diff(snap(), r => { r.customActs.push({ id: 'custom-1', name: 'n'.repeat(500), url: 'https://e.com/' + 'x'.repeat(3000), n: 'keep', dur: 2 }); });
ok(ops[0].set.name.length === 200 && !ops[0].set.url && ops[0].set.note === 'keep', 'too much of one thing does not cost the rest', ops[0].set.url);
const feb = snap({ trip: { ...snap().trip, start_date: '2027-02-01', end_date: '2027-02-03' }, stops: [stop('a', '2027-02-01', 600)] });
ops = diff(feb, r => { r.trip.startDate = '2027-03-01'; r.trip.endDate = '2027-03-03'; }); ok(ops.some(o => o.t === 'stop' && o.set.day === '2027-03-01'), 'plans go along when a trip moves to dates with the same day names', ops);
const more = { ...feb, day_notes: [{ day: '2027-02-01', body: 'Note' }], list_items: [{ id: 'i1', list: 'take_with', day: '2027-02-02', body: 'Hat', position: 1 }] };
ops = diff(more, r => { r.trip.startDate = '2027-03-01'; r.trip.endDate = '2027-03-03'; });
ok(ops.some(o => o.t === 'note' && o.id === '2027-03-01' && o.text === 'Note') && ops.some(o => o.t === 'note' && o.id === '2027-02-01' && o.text === '') && ops.some(o => o.t === 'item' && o.set.day === '2027-03-02'), 'and so do notes and things to take', ops);
ok(D.toRecord(snap({ day_notes: [{ day: '2027-11-01', body: 'Stray' }, { day: '2027-03-01', body: 'Right' }] })).dayNotes.mon1 === 'Right', 'a stray note from other dates does not hide the real one');
rec = D.toRecord(snap({ stops: [stop('a', '2027-03-01', 600, 60, { people: ['gone'], who: 'gone' })] })); ok(rec.placed.mon1[4].attendees.includes('ana'), 'a plan of someone who left still shows');
ok(D.toRecord(snap({ stops: [stop('a', '2027-03-01', 600, 60, { people: ['gone'], who: 'gone' })] }), true).placed.mon1[4].attendees.join() === 'gone', 'and is copied as it is');
console.log(`${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
