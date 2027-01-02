// The outdoor places the map can offer (assets/nature.js). node tools/nature.test.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const N = require('../assets/nature.js'), P = require('../assets/places.js');
let n = 0;
const ok = (name, f) => { f(); n++; console.log(`  ok  ${name}`); };
const at = (name, lat, lng) => ({ name, lat, lng });
const HILO = at('Hilo Coffee Corner', 19.7173, -155.0766), KAILUA = at('Bookends', 21.3946, -157.7411), NORTH = at('HI Pie', 21.5925, -158.1030);
const names = r => r.spots.map(s => s.name);

ok('every place is whole: a kind, who runs it, a spot on Oahu or Hawaii Island, and its own id', () => {
  const ids = new Set();
  N.SPOTS.forEach(s => {
    assert.ok(N.KINDS[s.kind] && N.BY[s.by], s.name);
    assert.ok((s.lat > 21.24 && s.lat < 21.72 && s.lng > -158.29 && s.lng < -157.64) || (s.lat > 19.1 && s.lat < 20.05 && s.lng > -155.6 && s.lng < -154.8), s.name);
    assert.match(s.id, /^nat-[a-z0-9-]+$/);
    assert.ok(!ids.has(s.id), `twice: ${s.id}`); ids.add(s.id);
    assert.ok(!/[<>"\\]/.test(s.name + (s.note || '') + (s.first || '')), s.name);
  });
});
ok('nothing left out is also offered', () => {
  const offered = new Set(N.SPOTS.map(s => s.name));
  N.OUT.forEach(o => assert.ok(o.why && !offered.has(o.name), o.name));
  ['Sacred Falls', 'Kēalia Trail', 'Keawaʻula Beach'].forEach(x => assert.ok(N.OUT.some(o => o.name === x), x));
});
ok('no beach, trail or fresh water goes without a caution', () => {
  N.SPOTS.filter(s => s.kind !== 'look' || s.fresh).forEach(s => assert.ok(N.care(s).length, s.name));
  N.SPOTS.filter(s => s.kind === 'falls' && !s.swim).forEach(s => assert.match(N.care(s).join(' '), /not to swim/, s.name));
  N.SPOTS.filter(s => s.kind === 'beach' && !s.guard).forEach(s => assert.ok(N.facts(s).includes('No lifeguard listed'), s.name));
});
ok('links go to official pages only', () => Object.values(N.BY).forEach(b => assert.match(b.url, /^https:\/\/(dlnr\.hawaii\.gov|oceansafety\.hawaii\.gov|www\.parks\.hawaiicounty\.gov|home\.nps\.gov|www\.waimeavalley\.net)\//)));
ok('near Hilo: beaches, falls and sights, the nearest first, none further than it says', () => {
  const r = N.near([HILO], []);
  assert.ok(['Rainbow Falls', 'Richardson Ocean Park', 'Kaūmana Caves'].every(x => names(r).includes(x)), names(r).join());
  r.spots.forEach((s, i, l) => assert.ok(s.far <= N.NEAR && (!i || l[i - 1].far <= s.far)));
  assert.ok(r.out.some(o => /waterfalls above Hilo/.test(o.name)));
});
ok('somewhere it does not cover, and a day with nothing on it: nothing', () => {
  assert.deepEqual(N.near([at('Bass Pro', 27.83, -97.06)], []), { spots: [], out: [] });
  assert.deepEqual(N.near([at('Kona cafe', 19.64, -155.99)], []).spots, []);
  assert.deepEqual(N.near([], []), { spots: [], out: [] });
  assert.deepEqual(N.near([{ name: 'No pin' }, null], []).spots, []);
});
ok('what the trip has already is not offered again, whatever it is called there', () => {
  const have = [at('Carlsmith Beach', 19.7340, -155.0265), { name: 'Rainbow Falls, Hilo' }, at("Richardson's Beach", 19.7352, -155.0128), { id: 'nat-reeds-bay-beach-park', name: 'Renamed' }];
  const got = names(N.near([HILO], have));
  ['Carlsmith Beach Park', 'Rainbow Falls', 'Richardson Ocean Park', 'Reeds Bay Beach Park'].forEach(x => assert.ok(!got.includes(x), x));
  assert.ok(!names(N.near([NORTH], [at("Shark's Cove", 21.6499, -158.0630)])).includes('Pūpūkea Beach Park'));
  assert.ok(!names(N.near([NORTH], [{ name: 'Waimea Valley Botanical Gardens' }])).includes('Waimea Falls'));
});
ok('a cafe next to a beach, or a place with a common word, hides nothing', () => {
  const have = [at('Ponds', 19.7262, -155.0628), at('Hilo Bay Cafe', 19.7268, -155.0680), at('Kailua Town Pub', 21.3960, -157.7300), at('Beach Bar', 21.3964, -157.7260)];
  assert.ok(names(N.near([HILO], have)).includes('Reeds Bay Beach Park'));
  assert.ok(names(N.near([KAILUA], have)).includes('Kailua Beach Park'));
});
ok('the big winter surf is said where it comes in', () => {
  const b = x => N.care(N.SPOTS.find(s => s.name === x)).join(' ');
  assert.match(b('Waimea Bay Beach Park'), /Winter surf/);
  assert.doesNotMatch(b('Kailua Beach Park'), /Winter surf/);
});
ok('as an idea it carries its cautions, a map spot and where to go', () => {
  N.SPOTS.forEach(s => {
    const a = N.toAct(s);
    assert.equal(a.id, s.id); assert.equal(a.type, 'nature'); assert.ok(a.isCustom && a.dur >= 1 && a.dur <= 24, `${s.name} ${a.dur}`);
    assert.match(a.addr, /, HI$/); assert.match(a.n, /Closures last checked/); assert.ok(!a.n.includes("'"));
    if (s.first) assert.match(a.n, /^Check first/);
  });
  assert.deepEqual(N.toAct(N.SPOTS.find(s => s.name === 'Hanauma Bay')).cl, ['mon', 'tue']);
});
ok('its pin on the map is its own, not another place the app knows by that name', () => {
  N.SPOTS.forEach(s => {
    const a = N.toAct(s), got = P.locate(a, { actsKey: 'hawaii', location: 'Oahu, HI' });
    assert.ok(got.lat !== undefined && P.metres(got, s) < 1500, `${s.name}: ${got.lat === undefined ? got.why : Math.round(P.metres(got, s))}`);
  });
});
ok('an old list says it is old', () => {
  const day = Date.parse(`${N.CHECKED}T12:00:00-10:00`);
  assert.equal(N.stale(day + 5 * 86400000), false);
  assert.equal(N.stale(day + 30 * 86400000), true);
});
console.log(`\n${n} passed`);
