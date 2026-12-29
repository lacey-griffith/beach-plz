// Tests for assets/places.js — which ideas get a pin on the map, and where.
// Run: node tools/places.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { locate, areas, metres, street } = createRequire(import.meta.url)('../assets/places.js');

let pass = 0, fail = 0;
const check = (name, fn) => {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + ' — ' + e.message); process.exitCode = 1; }
};
const HI = { actsKey: 'hawaii', location: 'Oahu, HI' }, TX = { actsKey: 'port-a', location: 'Port Aransas, TX' };
const at = (name, addr, trip = HI, x = {}) => locate({ name, addr, ...x }, trip);
const near = (got, lat, lng) => assert.ok(got.lat !== undefined && metres(got, { lat, lng }) < 300, JSON.stringify(got));

check('a name matches however the okina and vowels are typed', () => {
  for (const n of ['Makapuʻu Lookout', "Makapu'u Lookout", 'MAKAPUU LOOKOUT', 'Makapu‘u Lookout']) near(at(n), 21.3094, -157.6569);
  near(at('Hāleʻiwa'), 21.5936, -158.1045);
});
check('the first part of an address without a number counts as the name', () => near(at('Tide pools', "Shark's Cove, Pupukea, Haleiwa, HI 96712"), 21.6513, -158.0624));
check('a numbered address matches on its street, long or short', () => {
  near(at('Lunch', '56-505 Kamehameha Highway, Kahuku, HI'), 21.6772, -157.9484);
  near(at('Dinner', '57 Arizona Memorial Dr #108, Honolulu, HI 96818'), 21.3703, -157.9367);
  near(at('Beer', '1945 Kalākaua Ave, Honolulu, HI 96815'), 21.2859, -157.8335);
});
check('two branches of one name go to their own address', () => {
  near(at("Giovanni's", '66-472 Kamehameha Hwy, Haleiwa'), 21.5807, -158.1046);
  assert.equal(at("Giovanni's Shrimp Truck").why, 'none');
});
check('a numbered address nobody has checked is not pinned by its name', () => assert.equal(at('Dole Plantation', '12 Elsewhere Rd, Hilo, HI').why, 'unsure'));
check('a vague address is not a pin', () => assert.equal(at('Luau', 'Oahu, HI').why, 'unsure'));
check('no address and no known name is not a pin', () => {
  assert.equal(at('Beach day').why, 'none');
  assert.equal(at('Drive to Haleiwa').why, 'none');
});
check('Hawaii places are only for a trip to Hawaii', () => assert.equal(at('Sunset Beach', '', TX).why, 'none'));
check('saved coordinates are used on any trip', () => near(at('Pier', '1 Beach Rd', TX, { lat: 27.8279, lng: -97.053 }), 27.8279, -97.053));
check('saved coordinates known to be only near are not', () => assert.equal(at('Shop', '85-1 Any Hwy', TX, { lat: 21, lng: -158, approx: true }).why, 'unsure'));
check('broken coordinates are not a pin', () => {
  for (const x of [{ lat: NaN, lng: 1 }, { lat: 0, lng: 0 }, { lat: '21', lng: '-157' }, { lat: null, lng: null }, { lat: 200, lng: 5 }]) assert.ok(at('X', '', TX, x).why);
});
check('street reads the first line only', () => assert.equal(street('91-1780 Midway Street, Kapolei, HI'), '91-1780 midway st'));
check('one area per island, biggest first', () => {
  const pins = [['Volcano', 19.43, -155.26], ['Waimea', 21.64, -158.06], ['Makapuu', 21.31, -157.66], ['Kapolei', 21.33, -158.06]].map(([name, lat, lng]) => ({ name, lat, lng }));
  assert.deepEqual(areas(pins).map(a => `${a.name} ${a.pins.length}`), ['Oahu 3', 'Big Island 1']);
  assert.deepEqual(areas([]), []);
});
console.log(`${pass} passed, ${fail} failed`);
