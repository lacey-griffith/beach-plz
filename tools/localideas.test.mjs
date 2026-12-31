// node tools/localideas.test.mjs. Plain node, nothing to install, no network:
// both services are stand-ins, with a made-up town and made-up places.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const L = createRequire(import.meta.url)('../assets/localideas.js');
let n = 0;
const test = async (name, f) => { await f(); n++; console.log('ok', name); };

const TOWNS = {
  'shell cove, or': { name: 'Shell Cove', addresstype: 'town', class: 'boundary', lat: '45.0', lon: '-123.9', boundingbox: ['44.9', '45.1', '-124', '-123.8'], address: { state: 'Oregon', country: 'United States' } },
  'pine hollow, or': { name: 'Pine Hollow', addresstype: 'city', class: 'boundary', lat: '44.0', lon: '-121.3', boundingbox: ['43.9', '44.1', '-121.4', '-121.2'], address: { state: 'Oregon', country: 'United States' } },
  'big isle': { name: 'Big Isle', addresstype: 'island', class: 'place', lat: '21.4', lon: '-158', boundingbox: ['21.25', '21.71', '-158.28', '-157.64'], address: { state: 'Hawaii' } },
  'small isle': { name: 'Small Isle', addresstype: 'island', class: 'place', lat: '45.86', lon: '-84.6', boundingbox: ['45.84', '45.89', '-84.66', '-84.58'], address: { state: 'Michigan' } },
  'sand and spray': { name: 'Sand and Spray Islands', addresstype: 'village', class: 'place', lat: '21.8', lon: '-72', boundingbox: ['21.7', '21.9', '-72.1', '-71.9'], address: { country: 'Somewhere' } },
  'grand hotel': { name: 'Grand Hotel', addresstype: 'tourism', class: 'tourism', lat: '1', lon: '1', boundingbox: ['1', '1.001', '1', '1.001'], address: {} },
};
const el = (id, tags, x = {}) => ({ type: 'node', id, lat: 45.0 + (x.dy || 0), lon: -123.9, tags });
const PLACES = [
  el(1, { shop: 'books', name: 'Driftwood Books', website: 'https://driftwood.example', opening_hours: 'Tu-Sa 10:00-18:00' }),
  el(2, { shop: 'books', name: 'Plain Books' }), el(3, { shop: 'books', name: 'Second Story', website: 'secondstory.example' }), el(4, { shop: 'books', name: 'Far Books' }, { dy: 0.1 }),
  el(5, { amenity: 'cafe', name: 'Tidepool Coffee', cuisine: 'coffee_shop', website: 'https://tide.example' }), el(6, { amenity: 'cafe', name: 'Starbucks', website: 'https://x.example' }),
  el(7, { amenity: 'marketplace', name: 'Shell Cove Farmers Market' }), el(8, { shop: 'gift', name: 'Crystal Cavern' }), el(9, { shop: 'herbalist', name: 'Moss Apothecary' }),
  el(10, { tourism: 'museum', name: 'Lantern Museum', wikidata: 'Q1' }), el(11, { craft: 'coffee_roaster', name: 'Foghorn Roasters' }), el(12, { landuse: 'farmland', name: 'Cloud Coffee Farm' }),
  el(13, { craft: 'brewery', name: 'Kelp Brewing' }), el(14, { tourism: 'gallery', name: 'Sandbar Gallery' }), el(15, { craft: 'distillery', name: 'Salt Still' }),
  el(16, { amenity: 'cafe', name: 'Bean Chain' }), el(17, { amenity: 'cafe', name: 'Bean Chain' }), el(18, { amenity: 'cafe', name: 'Bean Chain' }),
  { type: 'way', id: 19, center: { lat: 45, lon: -123.9 }, tags: { shop: 'books', name: 'Driftwood Books' } },
  el(20, { shop: 'art', name: '<img src=x onerror=alert(1)>"Art"', website: 'javascript:alert(1)' }),
  el(21, { shop: 'gift' }), el(22, { shop: 'hardware', name: 'Nuts and Bolts' }),
];
function net(over = {}) {
  const sent = [];
  const fetch = async (u, o = {}) => {
    sent.push({ u, o });
    if (u.startsWith('https://nominatim')) {
      if (over.town) return over.town(u);
      const q = new URL(u).searchParams.get('q').toLowerCase(), hit = TOWNS[q];
      return new Response(JSON.stringify(hit ? [hit] : []));
    }
    if (over.places) return over.places(u, o);
    return new Response(JSON.stringify({ elements: PLACES }));
  };
  return { sent, fetch, wait: async () => {}, places: () => sent.filter(x => !x.u.startsWith('https://nominatim')) };
}
const find = (text, w, x = {}) => L.find(text, { fetch: w.fetch, wait: w.wait, ...x });

await test('a town fills in every kind, one of each first', async () => {
  const w = net(), got = await find('Shell Cove, OR', w);
  assert.deepEqual(got.towns, ['Shell Cove']);
  assert.equal(new Set(got.acts.slice(0, 9).map(a => a.local)).size, 9);
  const names = got.acts.map(a => a.name);
  ['Driftwood Books', 'Tidepool Coffee', 'Shell Cove Farmers Market', 'Crystal Cavern', 'Moss Apothecary', 'Lantern Museum', 'Foghorn Roasters', 'Cloud Coffee Farm', 'Kelp Brewing', 'Sandbar Gallery', 'Salt Still'].forEach(x => assert.ok(names.includes(x), x));
  assert.ok(got.acts.filter(a => a.local === 'Book store').length <= 3);
});
await test('chains, shops with no name, and other shops are left out', async () => {
  const names = (await find('Shell Cove, OR', net())).acts.map(a => a.name);
  ['Starbucks', 'Bean Chain', 'Nuts and Bolts', ''].forEach(x => assert.ok(!names.includes(x), x));
});
await test('a place drawn twice is added once, and ids are the same every time', async () => {
  const a = (await find('Shell Cove, OR', net())).acts, b = (await find('Shell Cove, OR', net())).acts;
  assert.equal(a.filter(x => x.name === 'Driftwood Books').length, 1);
  assert.deepEqual(a.map(x => x.id), b.map(x => x.id));
  a.forEach(x => assert.match(x.id, /^osm-[nwr]\d+$/));
});
await test('nothing that could be markup or a script link gets in', async () => {
  const s = JSON.stringify((await find('Shell Cove, OR', net())).acts);
  assert.ok(!/[<>`]|javascript:/i.test(s), s.match(/.{20}[<>`].{20}/));
  assert.equal(L.link('data:text/html,x'), ''); assert.equal(L.link('a.example/x'), 'https://a.example/x');
  assert.ok(!/['"]/.test(L.clean(`O'Neil "x"`))); assert.ok(!/&\w/.test(L.clean('a&lt;b')));
});
await test('only the town and its middle are sent', async () => {
  const w = net(); await find('Shell Cove, OR', w);
  assert.equal(w.sent.length, 2);
  assert.equal(new URL(w.sent[0].u).searchParams.get('q'), 'Shell Cove, OR');
  const [to, asked] = w.sent[1].u.split('?data=');
  assert.equal(to, 'https://overpass.private.coffee/api/interpreter');
  const body = decodeURIComponent(asked);
  assert.ok(body.includes('(44.865,-124.091,45.135,-123.709)') && !/Shell|45\.0,|OR/.test(body), body.slice(0, 200));
});
await test('every question to the map names one exact kind of place', () => {
  // A key matched by pattern, or "every shop", made the real map give no answer in 50 seconds.
  const q = L.query({ lat: 45, lng: -123.9 }), asks = q.match(/nwr[^;]*/g);
  assert.ok(asks.length > 20 && asks.every(a => /^nwr\[\w+=\w+\]/.test(a) && !a.includes('[~"') && !a.includes('around')), q);
});
await test('what the real map calls things is read for what it is', () => {
  const kind = t => L.kindOf(t);
  assert.equal(kind({ shop: 'herbalist', name: 'Green Leaf Hemp Co.' }), null);
  assert.equal(kind({ shop: 'herbalist', name: 'Moss Herbs' }), 'magic');
  assert.equal(kind({ shop: 'coffee', name: 'Corner Cup' }), 'coffee');
  assert.equal(kind({ shop: 'coffee', name: 'Harbor Coffee Roasters' }), 'roaster');
  assert.equal(kind({ amenity: 'cafe', name: 'Dune Roasters' }), 'roaster');
  for (const name of ['Sunny Gelato', 'Reef Kava Bar', 'Lotus Tea']) assert.equal(kind({ amenity: 'cafe', name }), null, name);
  assert.equal(kind({ amenity: 'cafe', name: 'Pearl Bar', cuisine: 'bubble_tea' }), null);
  const parts = L.pick(['Food', 'Crafts'].map((x, i) => el(40 + i, { amenity: 'marketplace', name: `Cove Market - ${x}` })), { lat: 45, lng: -123.9, name: 'Shell Cove' }, 3);
  assert.equal(parts.market.length, 1);
  const far = L.pick([el(30, { shop: 'books', name: 'Next County Books' }, { dy: 0.2 }), el(31, { shop: 'books', name: 'Shut Books', disused: 'yes' }), el(32, { shop: 'books', name: 'Members Books', access: 'private' })], { lat: 45, lng: -123.9, name: 'Shell Cove' }, 3);
  assert.deepEqual(far, {});
});
await test('a street address is never sent', async () => {
  for (const t of ['91-123 Example St, Kapolei', '12 Ocean Ave', 'Unit 14, Beachcomber', 'Shell Cove, OR / 5 Main St']) {
    const w = net(); assert.equal((await find(t, w)).ask, 'street', t); assert.equal(w.sent.length, 0, t);
  }
  const w = net(); assert.equal((await find('Casa Azul', w, { private: t => t === 'Casa Azul' })).ask, 'street'); assert.equal(w.sent.length, 0);
});
await test('an island or region asks which town, and no places are asked for', async () => {
  const w = net(); assert.deepEqual(await find('Big Isle', w), { ask: 'big', name: 'Big Isle' }); assert.equal(w.places().length, 0);
  assert.deepEqual((await find('Small Isle', net())).towns, ['Small Isle']);
  assert.equal((await find('Grand Hotel', net())).ask, 'big');
});
await test('blank and unknown places ask too', async () => {
  const w = net(); assert.equal((await find('  ', w)).ask, 'none'); assert.equal(w.sent.length, 0);
  assert.deepEqual(await find('Nowhereville', net()), { ask: 'lost', name: 'Nowhereville' });
});
await test('two stops are looked up as two, sharing the state', async () => {
  for (const t of ['Shell Cove & Pine Hollow, OR', 'Shell Cove, OR / Pine Hollow, OR', 'Shell Cove, OR, Pine Hollow, OR', 'Shell Cove and Pine Hollow, OR']) {
    const w = net(), got = await find(t, w);
    assert.deepEqual(got.towns, ['Shell Cove', 'Pine Hollow'], t); assert.equal(w.places().length, 2, t);
  }
  assert.deepEqual((await find('Sand and Spray', net())).towns, ['Sand and Spray Islands']);
});
await test('no answer, an error and a half answer all read as busy, asked once', async () => {
  for (const places of [async () => { throw new TypeError('Failed to fetch'); }, async () => new Response('x', { status: 429 }), async () => new Response('<html>'), async () => new Response(JSON.stringify({ elements: [], remark: 'runtime error: Query timed out' }))]) {
    const w = net({ places }); assert.deepEqual(await find('Shell Cove, OR', w), { busy: true }); assert.equal(w.places().length, 1);
  }
  assert.deepEqual(await find('Shell Cove, OR', net({ town: async () => new Response('', { status: 503 }) })), { busy: true });
});
await test('a busy map is asked once more, after a wait, and no more than that', async () => {
  const waits = [], wait = async ms => { waits.push(ms); }; let n = 0;
  const w = net({ places: async () => (n++ ? new Response(JSON.stringify({ elements: PLACES })) : new Response('busy', { status: 504 })) });
  assert.ok((await find('Shell Cove, OR', w, { wait })).acts.length > 9); assert.equal(w.places().length, 2); assert.deepEqual(waits, [20000]);
  const [first, again] = w.places(); assert.equal(first.u.split('?')[1], again.o.body); assert.equal(again.o.method, 'POST');
  const b = net({ places: async () => new Response('busy', { status: 504 }) });
  assert.deepEqual(await find('Shell Cove, OR', b), { busy: true }); assert.equal(b.places().length, 2);
});
await test('after a failure it waits: an hour by itself, a minute by hand', () => {
  assert.ok(L.mayTry(0, false)); assert.ok(!L.mayTry(1000, false, 1000 + 3599000)); assert.ok(L.mayTry(1000, false, 1000 + 3600000));
  assert.ok(!L.mayTry(1000, true, 60000)); assert.ok(L.mayTry(1000, true, 61000));
});
await test('hours read the way people write them', () => {
  assert.equal(L.hours('Mo-Fr 08:00-17:30; Su off'), 'Mon-Fri 8am-5:30pm, Sun closed');
  assert.equal(L.hours('24/7'), 'always open'); assert.equal(L.hours('x'.repeat(200)), '');
});
console.log(`${n} passed`);
