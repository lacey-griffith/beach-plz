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
const stop = (name, hour, hours, x = {}) => ({ key: `${name}@${hour}`, name, slot: (hour - 8) * 2, span: hours * 2, at: x.nopin ? null : spot(name), held: false, ...x });
const HOUSE = { lat: 21.2680, lng: -157.8170, priv: true };   // a public park, standing in for a house
const day = (stops, x = {}) => ({ stops, flights: [], homes: [HOUSE], dayStart: 480, ...x });
const LOOP = () => [stop('Hanauma Bay', 8.5, 2, { held: true }), stop('Lanikai Beach', 11, 2), stop('Makapuu Lookout', 13.5, 1), stop('Halona Blowhole', 14.5, .5), stop('Kailua Beach', 15.5, 1)];
const names = order => order.flat().map(s => s.name);

check('a loop that doubles back is put in order, and what is booked stays put', () => {
  const p = R.plan(day(LOOP()), {});
  assert.deepEqual(names(p.better.order), ['Hanauma Bay', 'Halona Blowhole', 'Makapuu Lookout', 'Lanikai Beach', 'Kailua Beach']);
  assert.ok(p.better.saves >= 20 && p.better.min < p.min, JSON.stringify([p.min, p.better.min]));
  assert.ok(!p.better.moves.some(m => m.key.startsWith('Hanauma')));
});
check('the new times never overlap, and the day starts and ends when it did', () => {
  const p = R.plan(day(LOOP()), {}), o = p.better.order.flat();
  o.forEach((s, i) => { if (i) assert.ok(s.slot >= o[i - 1].slot + o[i - 1].span, names([o]).join()); });
  assert.equal(o[0].slot, 1);
  assert.ok(o.at(-1).slot + o.at(-1).span <= 17);
});
check('an order that is already good is left alone', () => {
  assert.equal(R.plan(day([stop('Hanauma Bay', 8.5, 2), stop('Halona Blowhole', 11, .5), stop('Makapuu Lookout', 12, 1), stop('Lanikai Beach', 14, 2)]), {}).better, null);
});
check('nothing is suggested when everything is held, or there is one stop', () => {
  assert.equal(R.plan(day(LOOP().map(s => ({ ...s, held: true }))), {}).better, null);
  assert.equal(R.plan(day([stop('Lanikai Beach', 9, 2)]), {}).better, null);
  assert.deepEqual(R.plan(day([]), {}).parts, []);
});
check('a stop with no pin keeps its time and the drive passes it by', () => {
  const s = LOOP(); s.splice(2, 0, stop('Lunch somewhere', 13, .5, { nopin: true }));
  const p = R.plan(day(s), {}), was = s.find(x => !x.at).slot;
  assert.ok(!p.legs.flat().some(l => l.to && l.to.startsWith('Lunch')));
  if (p.better) assert.equal(p.better.order.flat().find(x => !x.at).slot, was);
});
check('a booking in the middle of the day holds, and the rest fits around it', () => {
  const s = [stop('Lanikai Beach', 8, 1), stop('Hanauma Bay', 9.5, 1), stop('Makapuu Lookout', 12, 1, { held: true }), stop('Kailua Beach', 14, 1), stop('Halona Blowhole', 15.5, 1)];
  const p = R.plan(day(s), {});
  assert.ok(p.better);
  const o = p.better.order.flat(), held = o.find(x => x.name === 'Makapuu Lookout');
  assert.equal(held.slot, 8);
  o.forEach((x, i) => { if (i) assert.ok(x.slot >= o[i - 1].slot + o[i - 1].span); });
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
check('twelve loose stops are quick, thirteen are not tried', () => {
  const all = ['Hanauma Bay', 'Waimea Bay', 'Lanikai Beach', 'Haleiwa', 'Makapuu Lookout', 'Sunset Beach', 'Halona Blowhole', 'Dole Plantation', 'Kailua Beach', 'Kualoa Ranch', 'Byodo-In Temple', 'Laie Point', 'Pali Lookout'];
  const s = all.map((n, i) => stop(n, 8 + i, .5));
  const t = Date.now(), p = R.plan(day(s.slice(0, 12)), {});
  assert.ok(p.better && Date.now() - t < 1500, `${Date.now() - t} ms`);
  assert.equal(R.plan(day(s), {}).better, null);
});
check('the best order is the best: it agrees with trying every one', () => {
  const s = ['Waimea Bay', 'Lanikai Beach', 'Dole Plantation', 'Makapuu Lookout', 'Haleiwa', 'Kualoa Ranch'].map((n, i) => stop(n, 8 + i * 1.5, 1));
  const p = R.plan(day(s), {});
  const all = a => (a.length < 2 ? [a] : a.flatMap((x, i) => all([...a.slice(0, i), ...a.slice(i + 1)]).map(r => [x, ...r])));
  const cost = o => { const ps = [HOUSE, ...o.map(x => x.at), HOUSE]; return ps.slice(1).reduce((n, x, i) => n + R.rough(ps[i], x), 0) + o.reduce((n, x, i) => n + Math.abs(s[i].slot - x.slot) / 2, 0); };
  const least = Math.min(...all(s).map(cost));
  const mine = p.better.order.flat().map(x => s.find(y => y.name === x.name));
  assert.ok(Math.abs(cost(mine) - least) < 1e-6, `${cost(mine)} against ${least}`);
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
const any = (name, pos, x = {}) => ({ key: `${name}@id`, name, slot: null, pos, span: 2, at: x.nopin ? null : spot(name), held: false, ...x });
const LOOSE = () => [any('Hanauma Bay', 720), any('Lanikai Beach', 721), any('Makapuu Lookout', 722), any('Halona Blowhole', 723), any('Kailua Beach', 724)];
const reads = p => p.better.all.map(s => s.name).join(', ');

check('a day with no times is driven in its order, and offered a shorter one', () => {
  const s = LOOSE(), p = R.plan(day(s), {});
  assert.deepEqual(names(p.parts.map(x => x.stops)), s.map(x => x.name));
  assert.equal(p.legs[0].length, 6);
  assert.ok(p.legs.flat().every(l => l.gap === null), 'it does not know when anything is, so nothing is late');
  assert.ok(p.better.saves >= 20 && p.better.moves.length === 0 && p.better.places.length > 0);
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
  if (p.better) { assert.equal(p.better.moves.length, 0); assert.equal(p.better.all.find(x => x.name === 'Hanauma Bay').slot, 2); assert.equal(p.better.all.find(x => x.name === 'Lunch somewhere').slot, 10); }
});
check('one that is held keeps its place', () => {
  const s = LOOSE(); s[4].held = true; s[0].held = true;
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
  const s = LOOP(); s[1] = { ...s[1], at: null, held: true };   // as the map hands over one that is done
  const p = R.plan(day(s), {}), driven = p.legs.flat().map(l => l.to);
  assert.ok(!driven.some(k => k && k.startsWith('Lanikai')), driven.join());
  assert.equal(driven.filter(Boolean).length, 4);
  if (p.better) assert.ok(!p.better.moves.some(m => m.key.startsWith('Lanikai')));
});
check('mixed days: whatever is offered, nothing is lost and times stay in order', () => {
  let seed = 11; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
  const NAMES = ['Hanauma Bay', 'Lanikai Beach', 'Makapuu Lookout', 'Halona Blowhole', 'Kailua Beach', 'Sunset Beach', 'Kualoa Ranch', 'Waimea Bay'];
  let offered = 0;
  for (let t = 0; t < 150; t++) {
    const s = NAMES.filter(() => rnd(3)).map((n, i) => (rnd(2) ? any(n, 480 + rnd(800), { held: !rnd(4) }) : stop(n, 8 + i * 1.5, 1, { held: !rnd(4) })));
    const p = R.plan(day(s), {});
    if (!p.better) continue;
    offered++;
    assert.deepEqual(p.better.all.map(x => x.key).sort(), s.map(x => x.key).sort());
    const timed = p.better.all.filter(x => x.slot !== null);
    timed.forEach((x, i) => { if (i) assert.ok(x.slot >= timed[i - 1].slot + timed[i - 1].span, `try ${t}`); });
    s.filter(x => x.held && x.slot !== null).forEach(x => assert.equal(p.better.all.find(y => y.key === x.key).slot, x.slot));
    p.better.all.forEach((x, i, a) => { if (i) { const m = y => (y.slot === null ? y.pos : 480 + y.slot * 30); assert.ok(m(x) >= m(a[i - 1]), `try ${t}`); } });
  }
  assert.ok(offered > 30, `only ${offered} offers`);
});

for (const [name, fn] of waits) {
  try { await fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { console.log('  FAIL ' + name + ': ' + e.message); process.exitCode = 1; }
}
console.log(`\n${pass} of ${waits.length} passed`);
