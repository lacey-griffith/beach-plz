// Tests for assets/ideafind.js: which island an idea is on, and what a search finds.
// Run: node tools/ideafind.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { areaOf, areas, match } = createRequire(import.meta.url)('../assets/ideafind.js');

let pass = 0, fail = 0;
const check = (name, fn) => {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + ' — ' + e.message); process.exitCode = 1; }
};
const HI = { actsKey: 'hawaii', location: 'Oahu, HI' }, TX = { actsKey: 'port-a', location: 'Port Aransas, TX' };
const all = (rows, trip = HI) => rows.forEach(([want, name, addr, x]) => assert.equal(areaOf({ name, addr, ...x }, trip), want, `${name} | ${addr || ''}`));

check('a place with a pin goes by the pin', () => all([
  ['Oahu', 'Makapuʻu Lookout'], ['Oahu', 'Waimea Valley Botanical Gardens', 'Waimea Valley, Haleiwa, HI'],
  ['Big Island', 'Rainbow Falls'], ['Big Island', 'Volcano National Park', 'Hawaiʻi Volcanoes National Park, HI'],
  ['Big Island', 'Punaluʻu Black Sand Beach'], ['Maui', 'A lookout', '', { lat: 20.71, lng: -156.25 }],
  ['Kauai', 'A beach', '', { lat: 22.2, lng: -159.5 }], ['Molokai', 'A beach', '', { lat: 21.09, lng: -157.02 }], ['Lanai', 'A beach', '', { lat: 20.83, lng: -156.92 }],
  ['Maui', 'Somewhere near here', '', { lat: 20.89, lng: -156.47, approx: true }],   // not sure enough for a pin, sure enough for an island
]));
check('no pin: the zip code says it', () => all([
  ['Big Island', 'Hilo Pizza Company', '421 Kalanikoa St, Hilo, HI 96720'], ['Oahu', 'Da Shop', '3565 Harding Ave, Honolulu, HI 96816'],
  ['Big Island', 'A lava tube', '92-8864 Lauhala Dr, Ocean View, HI 96737'], ['Kauai', 'Lunch', '1 Main St, Waimea, HI 96796'],
  ['Big Island', 'Lunch', '65-1290 Kawaihae Rd, Waimea, HI 96743'], ['Maui', 'Pie', '8 Lower Main St, Wailuku, HI 96793-1234, USA'],
  ['Big Island', 'Taproom', '19-4084 Old Volcano Rd, Volcano, HI 96785'],
]));
check('no zip: the town does, and it beats the street and the name', () => all([
  ['Oahu', 'Dinner', '12 Kona St, Honolulu'], ['Oahu', 'Hilo Burger stand', '5 Any St, Kailua, HI'], ['Big Island', 'Coffee', '75 Alii Dr, Kailua-Kona, HI'],
  ['Big Island', 'Brewery', 'Volcano, HI'], ['Maui', 'Beach', 'Hana, HI'], ['Oahu', 'Luau', 'Oahu, HI'],
]));
check('no address: the name, then the note', () => all([
  ['Oahu', 'Waikiki with friends'], ['Big Island', 'Night market in Hilo'], ['Oahu', 'Kona Coffee tasting in Waikiki'],
  ['Big Island', 'Lava walk', '', { n: 'Big Island · bring a torch' }], ['Oahu', 'Hike', '', { n: 'Custom activity Near Mākaha' }],
]));
check('nothing is guessed: no place, two islands, or a name that is on two', () => all([
  ['', 'Beach day'], ['', 'Rental car pick up'], ['', 'Inter-island flight', '', { n: 'Hopping between islands' }], ['', 'Game night', '', { n: 'On the lanai' }],
  ['', 'Flight from Honolulu to Hilo'], ['', 'Waimea'], ['', 'Kona coffee'], ['', 'Tacos', 'HI'],
]));
check('outside Hawaii it is the town in the address', () => all([
  ['Port Aransas', "Moby Dick's", '517 S Alister St, Port Aransas, TX 78373'], ['Corpus Christi', 'Nueces Brewing', '401 S Water St, Corpus Christi, TX 78401'],
  ['Hilo', 'A cafe', '', { near: 'Hilo' }], ['', 'Kona'], ['', 'Somewhere', '12 Main St, TX 78373'],
], TX));

const list = (rows, trip) => areas(rows.map(([name, addr], i) => ({ id: 'i' + i, name, addr })), trip);
check('buttons: biggest island first, the unplaced last', () => {
  const a = list([['Hilo market'], ['Waikiki'], ['Honolulu walk'], ['Beach day']], HI);
  assert.deepEqual(a.names, ['Oahu', 'Big Island', 'No island']);
  assert.equal(a.of.get('i0'), 'Big Island'); assert.equal(a.of.get('i3'), 'No island');
});
check('one island is nothing to choose from', () => assert.deepEqual(list([['Waikiki'], ['Honolulu walk'], ['Beach day']], HI).names, []));
check('many towns: five, and the rest together', () => {
  const rows = ['A', 'A', 'A', 'B', 'B', 'C', 'C', 'D', 'D', 'E', 'E', 'F', 'G', 'a'].map(t => ['x', `1 Main St, ${t}ville, TX 78373`]);
  const a = list(rows, TX);
  assert.deepEqual(a.names, ['Aville', 'Bville', 'Cville', 'Dville', 'Eville', 'Other towns']);
  assert.equal(a.of.get('i12'), 'Other towns'); assert.equal(a.of.get('i13'), 'Aville');
});

const hit = (q, x, more) => match({ name: 'X', ...x }, q, more);
check('a search takes the starts of words, in any order', () => {
  const ken = { name: "Ken's House of Pancakes", addr: '1730 Kamehameha Ave, Hilo, HI 96720' };
  for (const q of ['ken', "ken's", 'kens', 'KEN’S PAN', 'pancakes house', '  house  ']) assert.equal(hit(q, ken), 2, q);
  for (const q of ['hilo', 'ken hilo', '96720']) assert.equal(hit(q, ken), 1, q);
  for (const q of ['ancakes', 'ken volcano']) assert.equal(hit(q, ken), 0, q);
});
check('a search doesn’t mind okinas, hyphens or a leading "the"', () => {
  assert.equal(hit("la'ie", { name: 'Lāʻie Point' }), 2); assert.equal(hit('byodo in', { name: 'Byodo-In Temple' }), 2);
  assert.equal(hit('the booch', { name: 'The Booch Bar' }), 2); assert.equal(hit('the', { name: 'The Booch Bar' }), 2);
});
check('a search reads the note, the kind and the island, and not the built-in note', () => {
  assert.equal(hit('sunset', { n: 'Best sunset' }), 1); assert.equal(hit('food', { type: 'food' }), 1); assert.equal(hit('big island', {}, { area: 'Big Island' }), 1);
  assert.equal(hit('custom', { type: 'custom', n: 'Custom activity' }), 0);
  assert.equal(hit('shrimp', { name: 'Lunch' }, { name: 'Shrimp truck' }), 2);
});
check('nothing typed, or only signs, leaves everything', () => { assert.equal(hit('', {}), 1); assert.equal(hit(' !? ', {}), 1); });

console.log(`\n${pass} passed, ${fail} failed`);
