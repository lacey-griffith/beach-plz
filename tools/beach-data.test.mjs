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

// The time to be at the airport has no column of its own: it goes with the rest
// that has none, and comes back as it was.
const fly = snap({ flights: [{ id: 'f1', flight_date: '2027-03-03', from_place: 'AAA', to_place: 'BBB', num: 'X1', departs: '18:55', arrives: '20:00', next_day: false, note: '', position: 1, people: ['ana'], extra: { beThere: '17:30' } }] });
ok(D.toRecord(fly).flights[0].beThere === '17:30' && diff(fly, () => {}).length === 0, 'an airport time comes back, and is not sent for nothing');
ops = diff(fly, r => { r.flights[0].beThere = '17:15'; }); ok(JSON.stringify(ops) === '[{"t":"flight","id":"f1","set":{"extra":{"beThere":"17:15"}}}]', 'a new airport time is that and no more', ops);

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
// Stops with no time: the same rows, with a place in the list where the time was.
const free = (id, day, pos, more = {}) => stop(id, day, null, 60, { pos, ...more }), mixed = snap({ stops: [stop('a', '2027-03-01', 600), free('f', '2027-03-01', 601), free('g', '2027-03-02', 720)] });
rec = D.toRecord(mixed);
ok(Object.keys(rec.anytime).join() === 'f,g' && rec.anytime.f.day === 'mon1' && rec.anytime.f.pos === 601 && rec.anytime.f.span === 2 && !('sid' in rec.anytime.f) && at(rec, 'mon1') === 'a@4', 'a stop with no time is not on the calendar', rec.anytime);
ok(diff(mixed, () => {}).length === 0, 'and nothing changed is nothing sent');
ops = diff(mixed, r => { r.anytime.f.pos = 599; }); ok(JSON.stringify(ops) === '[{"t":"stop","id":"f","set":{"pos":599}}]', 'moved in the list is one number', ops);
ops = diff(mixed, r => { r.anytime.f.day = 'wed3'; r.anytime.f.pos = 720; r.anytime.f.done = true; }); ok(ops.length === 1 && ops[0].set.day === '2027-03-03' && ops[0].set.done && !('start_min' in ops[0].set), 'to another day, and done', ops);
ops = diff(mixed, r => { const { day, pos, ...e } = r.anytime.f; delete r.anytime.f; r.placed.mon1[8] = { ...e, isStart: true, sid: 'f' }; r.placed.mon1[9] = { ...e, isStart: false, sid: 'f' }; });
ok(ops.length === 1 && ops[0].id === 'f' && ops[0].set.start_min === 720 && ops[0].set.pos === null, 'given a time: the same row', ops);
ops = diff(mixed, r => { const { isStart, sid, ...e } = r.placed.mon1[4]; r.placed.mon1 = {}; r.anytime.a = { ...e, day: 'mon1', pos: 600.5, was: { day: 'mon1', slot: 4 } }; });
ok(ops.length === 1 && ops[0].id === 'a' && ops[0].set.start_min === null && ops[0].set.pos === 600.5 && ops[0].set.extra.was.slot === 4, 'its time taken off: the same row', ops);
ops = diff(mixed, r => { r.anytime['st-new'] = { day: 'tue2', pos: 721, actId: 'hi-pcc', span: 2, who: 'ana', attendees: ['ana'] }; }); ok(ops.length === 1 && ops[0].id === 'st-new' && ops[0].set.start_min === null && ops[0].set.pos === 721 && ops[0].people_add.join() === 'ana', 'a new one', ops);
ops = diff(mixed, r => { delete r.anytime.g; }); ok(ops.length === 1 && ops[0].id === 'g' && ops[0].del, 'taken off', ops);
ops = diff(mixed, r => { delete r.anytime; }); ok(ops.length === 0, 'a page that has never heard of them takes none off', ops);

// A place's social page is kept with the idea, and with one event's own edits.
const idea = more => ({ id: 'custom-9', name: 'Bakery', kind: 'custom', emoji: '', length_min: 60, cost: 0, note: '', address: null, url: null, lat: null, lng: null, closed_days: [], added_by: 'ana', position: 1, extra: {}, ...more });
ops = diff(snap(), r => { r.customActs.push({ id: 'custom-9', name: 'Bakery', dur: 2, n: '', socialUrl: 'https://www.instagram.com/bakery/' }); });
ok(ops.length === 1 && ops[0].t === 'idea' && ops[0].set.extra.socialUrl === 'https://www.instagram.com/bakery/', 'a social page is saved with its idea', ops);
rec = D.toRecord(snap({ ideas: [idea({ extra: { socialUrl: 'https://www.instagram.com/bakery/' } })] }));
ok(rec.customActs[0].socialUrl === 'https://www.instagram.com/bakery/' && diff(snap({ ideas: [idea({ extra: { socialUrl: 'https://www.instagram.com/bakery/' } })] }), () => {}).length === 0, 'and comes back as it went');
rec = D.toRecord(snap({ ideas: [idea({ extra: { socialUrl: 'javascript:alert(1)' } })], stops: [stop('a', '2027-03-01', 600, 60, { override: { socialUrl: 'x" onclick="1' } })] }));
ok(rec.customActs[0].socialUrl === '' && rec.placed.mon1[4].override.socialUrl === '', 'a social page that is not a web address is dropped on the way in', [rec.customActs[0].socialUrl, rec.placed.mon1[4].override.socialUrl]);
ops = diff(snap(), r => { r.placed.mon1[4].override = { socialUrl: 'instagram.com/bakery' }; r.placed.mon1[5].override = { socialUrl: 'instagram.com/bakery' }; });
ok(ops.length === 1 && ops[0].set.override.socialUrl === 'https://instagram.com/bakery', 'one typed on an event is saved as a whole address', ops);
ops = diff(snap(), r => { r.customActs.push({ id: 'custom-9', name: 'Bakery', dur: 2, n: '', socialUrl: 'https://e.com/' + 'x'.repeat(3000) }); });
ok(ops[0].set.extra.socialUrl === '' && ops[0].set.name === 'Bakery', 'and one too long to be real does not cost the rest', ops);
// So is its menu.
ops = diff(snap(), r => { r.customActs.push({ id: 'custom-9', name: 'Bakery', dur: 2, n: '', menuUrl: 'https://e.com/menu' }); r.placed.mon1[4].override = { menuUrl: 'e.com/lunch' }; r.placed.mon1[5].override = { menuUrl: 'e.com/lunch' }; });
ok(ops.find(o => o.t === 'idea').set.extra.menuUrl === 'https://e.com/menu' && ops.find(o => o.t === 'stop').set.override.menuUrl === 'https://e.com/lunch', 'a menu is saved with its idea and with an event', ops);
rec = D.toRecord(snap({ ideas: [idea({ extra: { menuUrl: 'https://e.com/menu' } })], stops: [stop('a', '2027-03-01', 600, 60, { override: { menuUrl: 'javascript:alert(1)' } })] }));
ok(rec.customActs[0].menuUrl === 'https://e.com/menu' && rec.placed.mon1[4].override.menuUrl === '', 'it comes back, and one that is not a web address does not', [rec.customActs[0].menuUrl, rec.placed.mon1[4].override]);
ops = diff(snap(), r => { r.customActs.push({ id: 'custom-9', name: 'Bakery', dur: 2, n: '', menuUrl: 'https://e.com/' + 'x'.repeat(3000) }); });
ok(ops[0].set.extra.menuUrl === '' && ops[0].set.name === 'Bakery', 'a menu link too long to be real does not cost the rest', ops);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// A backup, a skip and the list of changes need no table of their own.
ops = diff(snap(), r => { [4, 5].forEach(i => { r.placed.mon1[i].skip = true; }); r.changes = { 'ch-aaaa1': { t: 5, who: 'ana', i: [{ id: 'a', act: 'hi-a', n: 'A "b"', d: 'mon1', s: 4, b: {}, a: { skip: true } }] } }; });
ok(ops.length === 2 && eq(ops[0].set, { extra: { skip: true } }) && ops[1].t === 'page' && ops[1].id === 'changes' && !!ops[1].patch, 'a skip goes with its stop, and its line in the list beside it', ops);
const held = snap({ stops: [stop('a', '2027-03-01', 600, 60, { extra: { skip: true, backup: true } })], page_data: { changes: ops[1].patch } });
rec = D.toRecord(held); ok(rec.placed.mon1[4].skip === true && rec.changes['ch-aaaa1'].i[0].a.skip === true && diff(held, () => {}).length === 0, 'both come back as they went', rec.changes);
ops = diff(held, r => { [4, 5].forEach(i => { delete r.placed.mon1[i].skip; }); r.changes['ch-bbbb2'] = { t: 6, who: 'ben', i: [] }; delete r.changes['ch-aaaa1']; });
ok(eq(ops[0].set, { extra: { skip: null } }) && ops[1].patch['ch-aaaa1'] === null && Object.keys(ops[1].patch).length === 2, 'taken off again, and only the lines that differ are sent', ops);
// And its phone number, in the words it was typed in. No change to the database: it travels with the extras.
ops = diff(snap(), r => { r.customActs.push({ id: 'custom-9', name: 'Bakery', dur: 2, n: '', phone: '(808) 555-0123 x4' }); [4, 5].forEach(i => { r.placed.mon1[i].override = { phone: '' }; }); });
ok(ops.find(o => o.t === 'idea').set.extra.phone === '(808) 555-0123 x4' && ops.find(o => o.t === 'stop').set.override.phone === '', 'a phone number is saved with its idea, and one taken off an event stays off', ops);
const called = snap({ ideas: [idea({ extra: { phone: '(808) 555-0123 x4' } })], stops: [stop('a', '2027-03-01', null, 60, { pos: 600.5, override: { phone: '808-555-0199' } })] });
rec = D.toRecord(called);
ok(rec.customActs[0].phone === '(808) 555-0123 x4' && rec.anytime.a.override.phone === '808-555-0199' && diff(called, () => {}).length === 0, 'it comes back as it went, for a plan with no time too', rec);
ops = diff(called, r => { r.customActs[0].phone = '808-555-0111'; });
ok(ops.length === 1 && ops[0].set.extra.phone === '808-555-0111', 'and can be changed', ops);
console.log(`${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
