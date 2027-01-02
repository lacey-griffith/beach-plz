// Tests for assets/dayroute.js: one day as a drive, and a better order for it.
// Run: node tools/dayroute.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../assets/places.js'), R = require('../assets/dayroute.js');

let pass = 0;
const waits = [];
const check = (name, fn) => waits.push([name, fn]);
const spot = name => { const at = P.locate({ name }, { actsKey: 'hawaii' }); assert.ok(at.lat, name); return { lat: at.lat, lng: at.lng }; };
const stop = (name, hour, hours, x = {}) => ({ key: `${name}@${hour}`, name, slot: (hour - 8) * 2, span: hours * 2, at: x.nopin ? null : spot(name), ...x });
const HOUSE = { lat: 21.2680, lng: -157.8170, priv: true };   // a public park, standing in for a house
const day = (stops, x = {}) => ({ stops, flights: [], homes: [HOUSE], dayStart: 480, ...x });
const LOOP = () => [stop('Hanauma Bay', 8.5, 2, { held: true }), stop('Lanikai Beach', 11, 2), stop('Makapuu Lookout', 13.5, 1), stop('Halona Blowhole', 14.5, .5), stop('Kailua Beach', 15.5, 1)];
const names = order => order.flat().map(s => s.name);
const any = (name, pos, x = {}) => ({ key: `${name}@id`, name, slot: null, pos, span: 2, at: x.nopin ? null : spot(name), ...x });
const LOOSE = () => [any('Hanauma Bay', 720), any('Lanikai Beach', 721), any('Makapuu Lookout', 722), any('Halona Blowhole', 723), any('Kailua Beach', 724)];
const list = (...a) => a.map((n, i) => (typeof n === 'string' ? any(n, 720 + i) : any(n[0], 720 + i, n[1])));

check('a loop that doubles back is put in order', () => {
  const p = R.plan(day(LOOSE()), {});
  assert.ok(p.better.saves >= 20 && p.better.min < p.min, JSON.stringify([p.min, p.better.min]));
  assert.equal(names(p.better.order)[1], 'Halona Blowhole');
});
check('a stop with a time is never moved, however long the way round', () => {
  assert.equal(R.plan(day(LOOP().map(s => ({ ...s, held: false }))), {}).better, null);
});
check('an order that is already good is left alone', () => {
  assert.equal(R.plan(day([stop('Hanauma Bay', 8.5, 2), stop('Halona Blowhole', 11, .5), stop('Makapuu Lookout', 12, 1), stop('Lanikai Beach', 14, 2)]), {}).better, null);
});
check('nothing is suggested when everything is locked, or there is one stop', () => {
  assert.equal(R.plan(day(LOOSE().map(s => ({ ...s, lock: 'here' }))), {}).better, null);
  assert.equal(R.plan(day([any('Lanikai Beach', 720)]), {}).better, null);
  assert.deepEqual(R.plan(day([]), {}).parts, []);
});
check('a stop with no pin keeps its time and the drive passes it by', () => {
  const s = LOOP(); s.splice(2, 0, stop('Lunch somewhere', 13, .5, { nopin: true }));
  const p = R.plan(day(s), {}), was = s.find(x => !x.at).slot;
  assert.ok(!p.legs.flat().some(l => l.to && l.to.startsWith('Lunch')));
  if (p.better) assert.equal(p.better.order.flat().find(x => !x.at).slot, was);
});
check('a booking in the middle of the day holds, and the rest fits around it', () => {
  const s = [any('Kailua Beach', 500), any('Hanauma Bay', 501), stop('Makapuu Lookout', 13, 1), any('Lanikai Beach', 781), any('Halona Blowhole', 782)];
  const p = R.plan(day(s), {});
  assert.ok(p.better);
  const held = p.better.all.find(x => x.name === 'Makapuu Lookout');
  assert.equal(held.slot, 10);
  p.better.all.forEach((x, i, a) => { const at = y => (y.slot === null ? y.pos : 480 + y.slot * 30); if (i) assert.ok(at(x) >= at(a[i - 1]), reads(p)); });
});
check('a flight splits the day: no drive over the sea, and nothing crosses it', () => {
  const s = [stop('Hanauma Bay', 8, 1), stop('Rainbow Falls', 14, 1), stop('Volcano National Park', 16, 2)];
  const p = R.plan(day(s, { flights: [{ at: 690, from: 'HNL', to: 'ITO' }] }), {});
  assert.equal(p.parts.length, 2);
  assert.equal(p.parts[0].end.code, 'HNL');
  assert.equal(p.parts[1].start.code, 'ITO');
  assert.equal(p.parts[1].start.name, 'Hilo airport');
  assert.ok(p.parts[0].leaves === p.parts[1].landed && p.parts[1].landed.to === 'ITO' && p.parts[1].leaves === null);   // the map says which flight
  assert.equal(p.parts[1].end, null);   // the house is on the other island
  assert.ok(p.legs.flat().every(l => l.min < 90), JSON.stringify(p.legs));
});
check('an airport it does not know is no reason to fail', () => {
  const p = R.plan(day([stop('Hanauma Bay', 10, 1)], { flights: [{ at: 540, from: 'AUS', to: 'XYZ' }, { at: null, from: 'HNL', to: 'ITO' }] }), {});
  assert.equal(p.parts[0].start, null);
});
check('next door is a walk', () => {
  const p = R.plan(day([stop('Kona Coffee Purveyors', 9, 1), stop('Cat Cafe MOFF', 10, 1)], { homes: [] }), {});
  assert.ok(p.legs[0][0].walk && p.legs[0][0].min < 6 && p.min === 0);
});
check('the gap between two stops is known, so a tight one can be marked', () => {
  const p = R.plan(day([stop('Hanauma Bay', 9, 1), stop('Lanikai Beach', 10.5, 1)]), {});
  assert.equal(p.legs[0].find(l => l.to.startsWith('Lanikai')).gap, 30);
});
check('known minutes are used, and only the house is guessed', () => {
  const s = [stop('Hanauma Bay', 9, 1), stop('Lanikai Beach', 11, 1)], f = p => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`;
  const p = R.plan(day(s), { [`${f(s[0].at)}>${f(s[1].at)}`]: 33, [`${f(HOUSE)}>${f(s[0].at)}`]: 1 });
  assert.deepEqual(p.legs[0].map(l => l.rough), [true, false, true]);
  assert.equal(p.legs[0][1].min, 33);
  assert.notEqual(p.legs[0][0].min, 1);
});
check('twelve loose stops are quick, thirteen are not tried, and the map is told', () => {
  const all = ['Hanauma Bay', 'Waimea Bay', 'Lanikai Beach', 'Haleiwa', 'Makapuu Lookout', 'Sunset Beach', 'Halona Blowhole', 'Dole Plantation', 'Kailua Beach', 'Kualoa Ranch', 'Byodo-In Temple', 'Laie Point', 'Pali Lookout'];
  const s = all.map((n, i) => any(n, 720 + i, { span: 1, open: i % 3 ? null : [[600, 900]] }));
  const t = Date.now(), p = R.plan(day(s.slice(0, 12)), {});
  assert.ok(p.better && !p.many && Date.now() - t < 2500, `${Date.now() - t} ms`);
  console.log(`     (${Date.now() - t} ms)`);
  const q = R.plan(day(s), {});
  assert.ok(q.better === null && q.many);
});
check('the best order is the best: it agrees with trying every one, hours, locks and a booking included', () => {
  const all = a => (a.length < 2 ? [a] : a.flatMap((x, i) => all([...a.slice(0, i), ...a.slice(i + 1)]).map(r => [x, ...r])));
  const places = ['Waimea Bay', 'Lanikai Beach', 'Dole Plantation', 'Makapuu Lookout', 'Haleiwa', 'Kualoa Ranch', 'Hanauma Bay', 'Kailua Beach'];
  let seed = 7, tried = 0, found = 0;
  const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); };
  for (let k = 0; k < 120; k++) {
    const s = all(places.slice(0, 6 + rnd(2)))[rnd(700)].slice(0, 6).map((n, i) => {
      const open = [null, null, [[480, 660]], [[600, 1020]], [[660, 840], [1020, 1260]], []][rnd(6)], lock = [undefined, undefined, undefined, 'am', 'pm', 'here', 'lunch', 'eve'][rnd(8)];
      return any(n, 500 + i, { span: 1 + rnd(4), open, lock });
    });
    if (rnd(2)) { const i = rnd(6), x = s[i]; s[i] = { ...stop(x.name, 8 + 4 * .5 + i, 1) }; s.forEach((y, j) => { if (y.slot === null) y.pos = j < i ? 480 + j : 1300 + j; }); }
    const d = day(s), p = R.plan(d, {}), part = p.parts[0], W = o => R.walk(part, o, {}, 480);
    const least = Math.min(...all(part.stops).filter(o => o.every((x, i) => x.lock !== 'here' || part.stops[i] === x)).map(o => W(o).cost));
    const got = R.best(part, {}, 480) || part.stops;
    assert.ok(Math.abs(W(got).cost - least) < 1e-6, `${k}: ${W(got).cost} against ${least}: ${got.map(x => x.name)}`);
    tried++; if (p.better) found++;
  }
  assert.ok(tried === 120 && found > 20, `${found} of ${tried}`);
});

// ── what is sent ──
const sent = [];
const store = {};
globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
let answer = null;
globalThis.fetch = async url => { sent.push([Date.now(), String(url)]); return answer(String(url)); };
const good = url => {
  const n = url.split('/driving/')[1].split('?')[0].split(';').length;
  return { ok: true, status: 200, json: async () => (url.includes('/table/') ? { code: 'Ok', durations: Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : 600))) } : { code: 'Ok', routes: [{ geometry: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' }] }) };
};
check("Google's own example of a packed line unpacks", () => assert.deepEqual(R.unpack('_p~iF~ps|U_ulLnnqC_mqNvxq`@'), [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]));
check('the house is never sent, answers are kept, and requests are a second apart', async () => {
  answer = good;
  const p = R.plan(day(LOOP()), {}), part = p.parts[0];
  await R.learn([part.start, ...part.stops.map(s => s.at), part.end]);
  const runs = R.runs(part, part.stops);
  assert.deepEqual(runs.map(r => r.road), [false, true, false]);
  await R.trace(runs[1].ps);
  assert.equal(sent.length, 2);
  assert.ok(sent.every(([, u]) => !u.includes('-157.817') && !u.includes('21.268')), sent.join());
  assert.ok(sent.every(([, u]) => u.startsWith('https://router.project-osrm.org/')));
  assert.ok(sent[1][0] - sent[0][0] >= 1000, String(sent[1][0] - sent[0][0]));
  assert.equal(R.drawn(runs[1].ps).length, 3);
  await R.learn(part.stops.map(s => s.at)); await R.trace(runs[1].ps);
  assert.equal(sent.length, 2, 'asked again');
  R.forget();
  assert.equal(R.drawn(runs[1].ps).length, 3, 'not kept on the phone');
});
check('no answer is an error the map can catch, and the next one still goes', async () => {
  answer = async () => ({ ok: false, status: 429, json: async () => ({}) });
  await assert.rejects(R.learn([spot('Haleiwa'), spot('Laie Point')]));
  answer = good;
  await R.learn([spot('Haleiwa'), spot('Laie Point')]);
});
check('nobody waiting, nothing asked', async () => {
  const n = sent.length;
  await assert.rejects(R.learn([spot('Sunset Beach'), spot('Kualoa Ranch')], () => false));
  assert.equal(sent.length, n);
});

// ── Stops with no time ──
const reads = p => p.better.all.map(s => s.name).join(', ');

check('a day with no times is driven in its order, and offered a shorter one', () => {
  const s = LOOSE(), p = R.plan(day(s), {});
  assert.deepEqual(names(p.parts.map(x => x.stops)), s.map(x => x.name));
  assert.equal(p.legs[0].length, 6);
  assert.ok(p.legs.flat().every(l => l.gap === null), 'it does not know when anything is, so nothing is late');
  assert.ok(p.better.saves >= 20 && p.better.places.length > 0);
  assert.deepEqual(names(p.better.order), p.better.all.map(x => x.name));
});
check('the places it gives read in the order it offered, and today\'s are left alone', () => {
  const s = LOOSE(), p = R.plan(day(s), {});
  p.better.all.forEach((x, i, a) => { if (i) assert.ok(x.pos > a[i - 1].pos); });
  assert.deepEqual(s.map(x => x.pos), [720, 721, 722, 723, 724]);
  p.better.places.forEach(m => assert.equal(m.from, s.find(x => x.key === m.key).pos));
});
check('times are kept while the ones without go round them', () => {
  const s = [any('Lanikai Beach', 481), stop('Hanauma Bay', 9, 2), any('Kailua Beach', 541), any('Halona Blowhole', 542), stop('Lunch somewhere', 13, 1, { nopin: true })];
  const p = R.plan(day(s), {});
  if (p.better) { assert.equal(p.better.all.find(x => x.name === 'Hanauma Bay').slot, 2); assert.equal(p.better.all.find(x => x.name === 'Lunch somewhere').slot, 10); }
});
check('one that is held keeps its place', () => {
  const s = LOOSE(); s[4].lock = 'here'; s[0].lock = 'here';
  const p = R.plan(day(s), {});
  assert.ok(p.better);
  assert.equal(p.better.all[0].name, 'Hanauma Bay'); assert.equal(p.better.all[4].name, 'Kailua Beach');
});
check('nothing is sent past dinner, or past a place with no pin, just because it costs no driving', () => {
  const s = LOOSE().concat(any('Shell shop somewhere', 725, { nopin: true }), stop('Dinner somewhere', 19, 1.5, { held: true, nopin: true }));
  assert.equal(reads(R.plan(day(s), {})).split(', ').slice(-2).join(), 'Shell shop somewhere,Dinner somewhere');
});
check('a flight still splits the day, and the far side of it is put back whole', () => {
  const s = [any('Rainbow Falls', 536), any('Volcano National Park', 537), any('Somewhere', 538, { nopin: true })];
  const p = R.plan(day(s, { flights: [{ at: 535, from: 'HNL', to: 'ITO' }] }), {});
  assert.equal(p.parts.length, 1); assert.equal(p.parts[0].start.code, 'ITO');
  assert.equal(p.parts[0].stops.length, 3);
});
check('a flight that is done still splits the day, but nobody drives from or to its airport', () => {
  const s = [stop('Hanauma Bay', 8, 1), stop('Rainbow Falls', 14, 1), stop('Volcano National Park', 16, 2)];
  const was = R.plan(day(s, { flights: [{ at: 690, from: 'HNL', to: 'ITO' }] }), {});
  const p = R.plan(day(s, { flights: [{ at: 690, from: 'HNL', to: 'ITO', done: true }] }), {});
  assert.equal(p.parts.length, 2);                                     // still no line over the sea
  assert.equal(p.parts[0].end, null); assert.equal(p.parts[1].start, null);
  assert.ok(p.parts[0].start && p.parts[0].start.priv);                // the morning still sets off from the house
  assert.deepEqual(p.legs[1].map(l => l.to), ['Volcano National Park@16']);   // one drive: falls to volcano
  assert.ok(p.min < was.min, JSON.stringify([p.min, was.min]));
});
check('a stop that is done has no pin for the drive, so the route passes it', () => {
  const s = LOOP(); s[1] = { ...s[1], at: null, done: true, still: true };   // as the map hands over one that is done
  const p = R.plan(day(s), {}), driven = p.legs.flat().map(l => l.to);
  assert.ok(!driven.some(k => k && k.startsWith('Lanikai')), driven.join());
  assert.equal(driven.filter(Boolean).length, 4);
  if (p.better) assert.equal(p.better.all.find(x => x.name === 'Lanikai Beach').slot, 6);
});
check('mixed days: whatever is offered, nothing is lost and times stay in order', () => {
  let seed = 11; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
  const NAMES = ['Hanauma Bay', 'Lanikai Beach', 'Makapuu Lookout', 'Halona Blowhole', 'Kailua Beach', 'Sunset Beach', 'Kualoa Ranch', 'Waimea Bay'];
  let offered = 0;
  for (let t = 0; t < 150; t++) {
    const s = NAMES.filter(() => rnd(3)).map((n, i) => (rnd(2) ? any(n, 480 + rnd(800), { lock: [undefined, 'here', 'am', 'eve'][rnd(4)], open: [null, [[540, 900]], [[600, 1080]]][rnd(3)] }) : stop(n, 8 + i * 1.5, 1)));
    const p = R.plan(day(s), {});
    if (!p.better) continue;
    offered++;
    assert.deepEqual(p.better.all.map(x => x.key).sort(), s.map(x => x.key).sort());
    const timed = p.better.all.filter(x => x.slot !== null);
    timed.forEach((x, i) => { if (i) assert.ok(x.slot >= timed[i - 1].slot + timed[i - 1].span, `try ${t}`); });
    s.filter(x => x.slot !== null).forEach(x => assert.equal(p.better.all.find(y => y.key === x.key).slot, x.slot));
    p.better.all.forEach((x, i, a) => { if (i) { const m = y => (y.slot === null ? y.pos : 480 + y.slot * 30); assert.ok(m(x) >= m(a[i - 1]), `try ${t}`); } });
  }
  assert.ok(offered > 30, `only ${offered} offers`);
});

// ── Hours, locks and where the day starts ──
const seen = (p, n) => p.visits.get(`${n}@id`), got = (p, n) => p.better.visits.get(`${n}@id`);
check('a day at home starts and ends where they are staying, in the order of the list', () => {
  const p = R.plan(day(list('Hanauma Bay', 'Halona Blowhole', 'Makapuu Lookout')), {});
  assert.equal(p.parts[0].start, HOUSE); assert.equal(p.parts[0].end, HOUSE);
  assert.deepEqual(p.legs[0].map(l => l.to), ['Hanauma Bay@id', 'Halona Blowhole@id', 'Makapuu Lookout@id', null]);
  assert.equal(p.better, null);
});
check('with the order changed, it is worked out again', () => {
  const a = R.plan(day(list('Hanauma Bay', 'Halona Blowhole', 'Makapuu Lookout', 'Lanikai Beach', 'Kailua Beach')), {});
  const b = R.plan(day(list('Hanauma Bay', 'Kailua Beach', 'Halona Blowhole', 'Lanikai Beach', 'Makapuu Lookout')), {});
  assert.equal(a.better, null);
  assert.deepEqual(names(b.better.order), ['Hanauma Bay', 'Halona Blowhole', 'Makapuu Lookout', 'Lanikai Beach', 'Kailua Beach']);
});
check('a market that closes at 11 is reached before it does, even when that is no shorter', () => {
  const s = list('Hanauma Bay', 'Halona Blowhole', 'Makapuu Lookout', ['KCC Farmers Market', { open: [[450, 660]] }]);
  const p = R.plan(day(s), {});
  assert.equal(seen(p, 'KCC Farmers Market').wrong, 'shut');
  assert.equal(names(p.better.order)[0], 'KCC Farmers Market');
  assert.equal(got(p, 'KCC Farmers Market').wrong, '');
  assert.deepEqual(p.better.fixes, [{ key: 'KCC Farmers Market@id', wrong: 'shut' }]);
});
check('a shorter way is not taken when it gets somewhere after it closes', () => {
  const s = open => list(['Makapuu Lookout', { open }], 'Hanauma Bay', 'Lanikai Beach', 'Halona Blowhole', 'Kailua Beach');
  const loose = R.plan(day(s(null)), {}), kept = R.plan(day(s([[420, 615]])), {});
  assert.ok(names(loose.better.order).indexOf('Makapuu Lookout') > 0);
  assert.equal(names(kept.better ? kept.better.order : kept.parts.map(x => x.stops))[0], 'Makapuu Lookout');
});
check('closed all day is said, and moves nothing', () => {
  const p = R.plan(day(list('Hanauma Bay', ['Halona Blowhole', { open: [] }], 'Makapuu Lookout')), {});
  assert.equal(seen(p, 'Halona Blowhole').wrong, 'closed'); assert.equal(p.better, null);
});
check('hours that are not known change nothing', () => {
  const p = R.plan(day(LOOSE()), {}), q = R.plan(day(LOOSE().map(s => ({ ...s, open: null }))), {});
  assert.deepEqual(names(p.better.order), names(q.better.order));
});
check('coffee locked to the morning stays in the morning; unlocked, the shorter way puts it last', () => {
  const s = lock => list(['Lanikai Beach', { lock }], 'Hanauma Bay', 'Waimea Bay', 'Sunset Beach', 'Makapuu Lookout', 'Kailua Beach');
  const off = R.plan(day(s()), {}), on = R.plan(day(s('am')), {});
  assert.ok(names(off.better.order).indexOf('Lanikai Beach') > 1, names(off.better.order).join());
  const order = on.better ? names(on.better.order) : names(on.parts.map(x => x.stops)), v = (on.better || on).visits.get('Lanikai Beach@id');
  assert.ok(v.begin < 720 && v.wrong === '', order.join());
});
check('a morning stop that is listed last is brought forward', () => {
  const p = R.plan(day(list('Hanauma Bay', 'Halona Blowhole', 'Makapuu Lookout', ['Lanikai Beach', { lock: 'am' }])), {});
  assert.ok(got(p, 'Lanikai Beach').begin < 720);
});
check('locked where it is means nothing gets ahead of it', () => {
  const s = list(['Kailua Beach', { lock: 'here' }], 'Hanauma Bay', 'Lanikai Beach', 'Halona Blowhole', 'Makapuu Lookout'), p = R.plan(day(s), {});
  assert.ok(p.better); assert.equal(names(p.better.order)[0], 'Kailua Beach');
});
check('dinner waits for the evening, and that wait is no reason to move it', () => {
  const p = R.plan(day(list('Hanauma Bay', 'Halona Blowhole', ['Kailua Beach', { lock: 'dinner' }])), {});
  assert.equal(p.better, null); assert.equal(seen(p, 'Kailua Beach').begin, 1020);
});
check('no saving is claimed on a day whose end is not known', () => {
  const s = list('Volcano National Park', 'Rainbow Falls', 'Akaka Falls', 'Liliuokalani Gardens'), f = { flights: [{ at: 535, landsAt: 595, from: 'HNL', to: 'ITO' }] };
  const p = R.plan(day(s, f), {}), HOTEL = { lat: 19.7280, lng: -155.0660, priv: true }, q = R.plan(day(s, { ...f, homes: [HOUSE, HOTEL] }), {});
  assert.ok(p.unsure && p.better === null);
  assert.ok(!q.unsure && q.parts[0].end === HOTEL && q.parts[0].from === 625);
  if (q.better) assert.equal(q.better.saves, [q.legs, q.better.legs].map(x => x.flat().reduce((n, l) => n + l.min, 0)).reduce((a, b) => a - b), 'the drive back counts');
});
// A day in Hilo with the black sand beach at the far end of it, and a flight out.
const HILO = { lat: 19.7282, lng: -155.0655, priv: true };   // a public street, standing in for a hotel
const at = (name, addr) => { const a = P.locate({ name, addr }, { actsKey: 'hawaii' }); assert.ok(a.lat, name); return { lat: a.lat, lng: a.lng }; };
const FAR = (...skip) => [['Hilo Farmers Market'], ['Rainbow Falls'], ['Hilo Coffee Corner'], ['Perfect Harmony', '276 Keawe St, Hilo, HI'], ['Wild Crafted Hawaii'], ['Punaluu Black Sand Beach']]
  .filter(x => !skip.includes(x[0])).map(([name, addr], i) => ({ key: name, name, slot: null, pos: 720 + i, span: 1, at: at(name, addr), open: null }));
const OUT = { homes: [HILO], flights: [{ at: 1135, from: 'ITO', to: 'HNL' }] };
const again = o => o.flat().map((s, i) => ({ ...s, pos: 720 + i }));
const far = o => { let n = 0, x = HILO; o.forEach(s => { n += P.metres(x, s.at); x = s.at; }); return n; };
check('one long drive does not hide a zigzag at the other end of the day', () => {
  const p = R.plan(day(FAR(), OUT), {});
  assert.ok(p.better && p.better.saves >= 5 && p.better.saves < p.min * .1, JSON.stringify([p.min, p.better && p.better.saves]));
  assert.equal(names(p.better.order).at(-1), 'Punaluu Black Sand Beach');
});
check('whatever order the day starts in, what is shown is within a few minutes of the best', () => {
  const perms = a => (a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map(q => [x, ...q])));
  const shown = perms(FAR('Wild Crafted Hawaii')).map(o => { const p = R.plan(day(again(o), OUT), {}); const x = p.better ? p.better : p; return x.legs.flat().reduce((n, l) => n + l.exact, 0); });
  assert.equal(shown.length, 120);
  assert.ok(Math.max(...shown) - Math.min(...shown) < 6.5, String([Math.min(...shown), Math.max(...shown)]));
});
check('a few minutes are not worth shuffling a day for, with a flight at the end of it or not', () => {
  const perms = a => (a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map(q => [x, ...q])));
  [OUT, { homes: [HILO] }].forEach(x => {
    const all = perms(FAR('Wild Crafted Hawaii')).map(o => R.plan(day(again(o), x), {}).better);
    assert.ok(all.some(b => !b) && all.every(b => !b || b.saves >= 5), String(all.map(b => b && b.saves)));
  });
});
check('getting to a place just before it closes is no way to save time for a flight', () => {
  const o = FAR('Wild Crafted Hawaii', 'Perfect Harmony').map(x => ({ ...x, span: 3, open: x.name === 'Hilo Coffee Corner' ? [[420, 720]] : null }));
  const p = R.plan(day(o, OUT), {}), was = p.visits.get('Hilo Coffee Corner').wrong;
  if (p.better && !was) assert.equal(p.better.visits.get('Hilo Coffee Corner').wrong, '');
});
check('once the better order is saved, nothing more is suggested', () => {
  const p = R.plan(day(FAR(), OUT), {});
  assert.equal(R.plan(day(again(p.better.order), OUT), {}).better, null);
});
check('a beach across the island is still driven to from where they are staying', () => {
  const p = R.plan(day(FAR().slice(-1).concat(FAR().slice(0, 1)), { homes: [HILO] }), {});
  assert.ok(p.parts[0].start && p.parts[0].start.priv);
  assert.equal(R.plan(day(FAR(), {}), {}).parts[0].start, null);   // the house is on another island
});
check('with no place to start from, the first and last stops hold and the middle is put right', () => {
  const s = FAR(), p = R.plan(day(again([s[1], s[4], s[0], s[3], s[2], s[5]]), { homes: [] }), {});
  if (p.better) { const o = names(p.better.order); assert.equal(o[0], 'Rainbow Falls'); assert.equal(o.at(-1), 'Punaluu Black Sand Beach'); }
  const z = [spot('Hanauma Bay'), spot('Kailua Beach'), spot('Halona Blowhole'), spot('Makapuu Lookout'), spot('Lanikai Beach')].map((q, i) => ({ key: String(i), name: String(i), slot: null, pos: 720 + i, span: 1, at: q, open: null }));
  const b = R.plan(day(z, { homes: [] }), {}).better;
  assert.ok(b && b.saves >= 10); assert.deepEqual(names(b.order), ['0', '2', '3', '1', '4']);
});
check('locks hold on a long day, and the rest is still put right', () => {
  const s = FAR().map(x => (x.name === 'Rainbow Falls' ? { ...x, lock: 'here' } : x)), p = R.plan(day(s, OUT), {});
  assert.equal((p.better ? names(p.better.order) : s.map(x => x.name))[1], 'Rainbow Falls');
});
check('on a holiday the usual hours are a hint: nothing is promised, and no long way round for them', () => {
  const two = maybe => [any('Hanauma Bay', 720), any('Halona Blowhole', 721), any('Lanikai Beach', 722, { open: [[420, 660]], maybe })];
  const sure = R.plan(day(two(false)), {}), not = R.plan(day(two(true)), {});
  assert.equal(sure.better.fixes[0].wrong, 'shut');
  assert.equal(not.visits.get('Lanikai Beach@id').wrong, 'maybe');
  assert.ok(!not.better || !not.better.fixes.length);
});
check('waiting at a closed door counts, and the map is told it is that', () => {
  const s = [any('Lanikai Beach', 720, { open: [[780, 1020]] }), any('Kailua Beach', 721), any('Halona Blowhole', 722)];
  const p = R.plan(day(s), {});
  assert.ok(p.better && p.better.waits >= 60 && !p.better.fixes.length, JSON.stringify(p.better && [p.better.waits, p.better.saves]));
});
// ── What may be suggested ──
const oahu = (open, x = {}) => [any('Hanauma Bay', 720), any('Halona Blowhole', 721), any('Lanikai Beach', 722), any('Makapuu Lookout', 723, { open, ...x }), any('Kailua Beach', 724)];
check('a stop is never moved to where it would close before the visit is over', () => {
  const free = R.plan(day(oahu(null)), {}).better;
  const then = free.visits.get('Makapuu Lookout@id'), own = R.plan(day(oahu(null)), {}).visits.get('Makapuu Lookout@id');
  assert.ok(then.begin < own.begin - 30);
  // It opens too late for the earlier visit to be the whole one, or closes half way through it.
  const closes = R.plan(day(oahu([[then.begin - 5, then.begin + 30], [own.begin - 5, own.begin + 90]])), {});
  assert.equal(closes.visits.get('Makapuu Lookout@id').over, 0);
  if (closes.better) closes.better.visits.forEach(v => assert.equal(v.over, 0, v.key));
  assert.notDeepEqual(closes.better && names(closes.better.order), names(free.order));
});
check('every stop a suggestion moves is open for all of its visit, whatever the day', () => {
  let seed = 7, offered = 0;
  const r = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const all = ['Hanauma Bay', 'Lanikai Beach', 'Makapuu Lookout', 'Halona Blowhole', 'Kailua Beach', 'KCC Farmers Market', 'Hawaii Cat Cafe'];
  for (let k = 0; k < 300; k++) {
    const s = all.slice().sort(() => r(3) - 1).slice(0, 4 + r(4)).map((n, i) => { const from = 420 + r(8) * 30; return any(n, 720 + i, { open: r(4) ? [[from, from + 60 + r(14) * 30]] : null, unsure: !r(5) }); });
    const p = R.plan(day(s), {});
    if (!p.better) continue;
    offered++;
    names(p.better.order).forEach((n, i) => {
      const x = s.find(y => y.name === n), v = p.better.visits.get(x.key);
      if (x.unsure) assert.equal(s[i], x, `${k}: ${n} moved with its hours not known`);
      if (s[i] !== x) { assert.equal(v.over, 0, `${k}: ${n} cut short`); assert.ok(!['shut', 'closed', 'maybe', 'short'].includes(v.wrong), `${k}: ${n} ${v.wrong}`); }
    });
  }
  assert.ok(offered > 30, String(offered));
});
check('hours not known, or a holiday: the stop keeps its place and the rest goes round it', () => {
  const p = R.plan(day(LOOSE().map(s => (s.name === 'Lanikai Beach' ? { ...s, unsure: true } : s))), {});
  if (p.better) assert.equal(names(p.better.order)[1], 'Lanikai Beach');
  assert.equal(R.plan(day(LOOSE().map(s => ({ ...s, unsure: true, open: [[420, 1200]], maybe: true }))), {}).better, null);
  // A beach or a lookout has no hours, which is not the same as not known.
  assert.ok(R.plan(day(LOOSE().map(s => ({ ...s, open: null, unsure: false }))), {}).better);
});
check('closed all day: it keeps its place, and the rest can still be put right', () => {
  const p = R.plan(day(LOOSE().map((s, i) => (i === 4 ? { ...s, open: [] } : s))), {});
  assert.ok(p.better); assert.equal(names(p.better.order)[4], 'Kailua Beach');
});
check('on the day itself it goes from the time it is, not from nine', () => {
  const from = now => R.plan(day(LOOSE(), { now }), {}).parts[0].from;
  assert.deepEqual([from(null), from(390), from(495), from(630), from(900)], [540, 480, 495, 630, 900]);
});
check('the airport by the time the crew set, and an hour and a half ahead without one', () => {
  const on = (x = {}) => R.plan(day(FAR(), { homes: [HILO], flights: [{ at: 1135, from: 'ITO', to: 'HNL', ...x }] }), {}).flights[0];
  const none = on(), said = on({ ahead: 85 }), early = on({ ahead: 180 });   // 5:30 PM for 6:55 PM
  assert.equal(none.ready, null); assert.equal(said.ready, 17 * 60 + 30);
  assert.ok(Math.abs(said.by - none.by - 5) < .01 && Math.abs(early.late - none.late - 90) < .01, JSON.stringify([none, said, early]));
  for (const ahead of [null, 0, undefined, '85']) assert.equal(on({ ahead }).ready, null);
});
check('a stop with a time is held against its hours too', () => {
  const v = (x, before = []) => { const s = [...before, stop('Kailua Beach', x.hour, x.long || 1, { open: x.open, maybe: x.maybe })]; return R.plan(day(s, { asIs: true }), {}).visits.get(`Kailua Beach@${x.hour}`); };
  const is = (x, want) => { const got = v(x); assert.deepEqual([got.wrong, got.until, got.own], want, JSON.stringify([x, got])); };
  is({ hour: 14, open: [[600, 1200]] }, ['', null, true]);
  is({ hour: 15, open: [[600, 900]] }, ['shut', 900, true]);
  is({ hour: 15, open: [[600, 900]], maybe: true }, ['maybe', 900, true]);
  is({ hour: 14, open: [[600, 900]], long: 2 }, ['short', 900, true]);
  is({ hour: 9, open: [[600, 900]] }, ['early', 600, true]);
  is({ hour: 9, open: [] }, ['closed', null, true]);
  is({ hour: 9, open: null }, ['', null, true]);
  is({ hour: 16, open: [[420, 600], [960, 1200]] }, ['', null, true]);   // open twice in a day
  // Held up by the stop before it until the door is shut, though its own time was fine.
  const late = v({ hour: 12, open: [[600, 840]] }, [stop('Waimea Bay', 10, 4)]);
  assert.equal(late.wrong, 'shut'); assert.equal(late.own, false); assert.ok(late.begin > 14 * 60);
});
check('a stop reached late ends late, and the one after it is later for it', () => {
  const p = R.plan(day([stop('Waimea Bay', 10, 4), stop('Kailua Beach', 12, 1), any('Lanikai Beach', 800)], { asIs: true }), {}), v = k => p.visits.get(k);
  const kai = v('Kailua Beach@12');
  assert.equal(kai.wrong, 'late'); assert.equal(kai.begin, kai.arrive); assert.equal(kai.end, kai.arrive + 60);
  assert.ok(v('Lanikai Beach@id').begin >= kai.end);
});
check('asked only how the day goes, no other order is looked for', () => {
  assert.ok(R.plan(day(LOOSE()), {}).better); assert.equal(R.plan(day(LOOSE(), { asIs: true }), {}).better, null);
});
check('a flight the day would miss is known, with when to leave the last stop', () => {
  const on = (at, now = null) => R.plan(day(FAR(), { homes: [HILO], flights: [{ at, from: 'ITO', to: 'HNL' }], now }), {}).flights[0];
  const ok = on(1135), bad = on(900), today = on(1135, 780);
  assert.ok(ok.late <= 90 && bad.late > 200 && today.late > 100, JSON.stringify([ok, bad, today]));
  assert.equal(bad.stop, 'Punaluu Black Sand Beach'); assert.ok(bad.by < 900 - 90 - 60);
  assert.ok(ok.there < ok.by && bad.there >= bad.by, JSON.stringify([ok, bad]));   // no leaving the last stop in time when it isn't reached by then
  assert.deepEqual(R.plan(day(FAR(), { homes: [HILO] }), {}).flights, []);
});
check('part way through today it goes on from the last stop ticked off, and the clock counts', () => {
  const s = list(['Hanauma Bay', { done: true }], 'Halona Blowhole', ['Makapuu Lookout', { open: [[540, 800]] }]).map(x => (x.done ? { ...x, spot: x.at, at: null, still: true } : x));
  const p = R.plan(day(s, { now: 840 }), {});
  assert.equal(p.parts[0].start.been, 'Hanauma Bay@id'); assert.equal(p.parts[0].from, 840);
  assert.equal(seen(p, 'Makapuu Lookout').wrong, 'shut');
  assert.equal(R.plan(day(s), {}).parts[0].start, HOUSE);
});

// A backup and a skipped stop come in `off` and `still`, with no place of their own.
const aside = s => ({ ...s, off: 'Backup', still: true, at: null });
check('a second dinner that is only a backup does not miss the flight', () => {
  const fly = { at: 18 * 60 + 55, landsAt: null, from: 'HNL', to: 'AUS' };
  const go = second => R.plan(day([stop('Hanauma Bay', 9, 2), any('Lanikai Beach', 900, { span: 5 }), second(any('Kailua Beach', 901, { span: 5 }))].map((s, i) => (i ? s : { ...s })), { flights: [fly] }), {});
  const both = go(s => s), one = go(aside);
  assert.ok(both.flights[0].late > one.flights[0].late + 120, JSON.stringify([both.flights[0].late, one.flights[0].late]));
  assert.ok(!one.legs.flat().some(l => String(l.to).startsWith('Kailua'))); assert.equal(one.visits.get('Kailua Beach@id').wrong, '');
});
check('a skipped stop leaves its time free, and is not moved', () => {
  const s = [stop('Hanauma Bay', 8.5, 1), stop('Kailua Beach', 10, 2), stop('Lanikai Beach', 13, 1)], gap = x => R.plan(day(x), {}).legs.flat().find(l => l.to && l.to.startsWith('Lanikai')).gap;
  assert.equal(gap(s), 60); assert.equal(gap([s[0], aside(s[1]), s[2]]), 210);
  const l = LOOSE(); l[1] = aside(l[1]);
  const p = R.plan(day(l), {}); assert.ok(p.better); assert.equal(p.better.order.flat().findIndex(x => x.off), 1); assert.ok(!p.better.places.some(x => x.key === l[1].key));
});
for (const [name, fn] of waits) {
  try { await fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { console.log('  FAIL ' + name + ': ' + e.message); process.exitCode = 1; }
}
console.log(`\n${pass} of ${waits.length} passed`);
