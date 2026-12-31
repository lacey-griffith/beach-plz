// Tests for assets/scores.js: which ideas get a review score.
// Run: node tools/scores.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { find } = createRequire(import.meta.url)('../assets/scores.js');

let pass = 0, fail = 0;
const check = (name, fn) => {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); process.exitCode = 1; }
};
const HI = { actsKey: 'hawaii', location: 'Oahu, HI' }, TX = { actsKey: 'port-a', location: 'Port Aransas, TX' };
const at = (name, addr, trip = HI) => find({ name, addr }, trip);

// Names and addresses as the ideas have them.
const IDEAS = [
  ['Kona Coffee Purveyors', '2330 Kalākaua Ave, Honolulu, HI 96815'], ['Da Shop', '3565 Harding Ave, Honolulu, HI 96816'],
  ['Maui Brewing Co. Waikiki', '2300 Kalākaua Ave, Honolulu, HI 96815'], ['Waikiki Brewing Company', '1945 Kalākaua Ave, Honolulu, HI 96815'],
  ['Restaurant 604', '57 Arizona Memorial Dr #108, Honolulu, HI 96818'], ['Electric Beach', 'Kahe Point Beach Park, Kapolei, HI 96707'],
  ['Pearl Harbor (USS Arizona Memorial)', '1 Arizona Memorial Pl, Honolulu, HI 96818'], ['Kailua Beach Park', '526 Kawailoa Rd, Kailua, HI 96734'],
  ['Makapuʻu Lighthouse Trail', 'Makapuʻu Point Lighthouse Trail, Waimanalo, HI 96795'], ['Byodo-In Temple', '47-200 Kahekili Hwy, Kaneohe, HI 96744'],
  ['Lāʻie Point', 'End of Naupaka St, Laie, HI 96762'], ['Ko Olina Lagoon 4 (Ulua Lagoon)', 'Ko Olina Lagoon 4 (Ulua Lagoon), Kapolei, HI 96707'],
  ['Matsumoto Shave Ice', '66-111 Kamehameha Hwy #605, Haleiwa, HI 96712'], ["Leonard's Bakery", '933 Kapahulu Ave, Honolulu, HI 96816'],
  ['Liliha Bakery, Waikiki', '2330 Kalākaua Ave, Honolulu, HI 96815'], ["KCC Farmers' Market", '4303 Diamond Head Rd, Honolulu, HI 96816'],
  ['Tantalus Lookout (Puʻu ʻUalakaʻa)', '2760 Round Top Dr, Honolulu, HI 96822'], ['Nuʻuanu Pali Lookout', 'Nuuanu Pali Dr, Kaneohe, HI 96744'],
  ['Bookends', '600 Kailua Rd #126, Kailua, HI 96734'], ['Kailua Crystals', '131 Hekili St #108, Kailua, HI 96734'],
  ["The Bird's Nest - Craft Coffee", '66-532 Kamehameha Hwy, Haleiwa, HI 96712'], ['Laʻakea Healing & Apothecary', '518 Holokahana Ln, Honolulu, HI 96817'],
  ['Kalapawai Cafe & Deli', '711 Kamokila Blvd, Kapolei, HI 96707'], ['Native Books at Arts & Letters', '1164 Nuuanu Ave, Honolulu, HI 96817'],
  ['Skull-Face Books & Vinyl', '1148 Bethel St, Honolulu, HI 96813'], ['Plantoem Cafe', '3457 Waialae Ave Unit 203, Honolulu, HI 96816'],
  ['BE.', '1077 Manawai St, Kapolei, HI 96707'], ['Aloha Brew Coffee Bar', '91-1129 Kahiuka St, Ewa Beach, HI 96706'],
  ['Hawaii Star Bakery', '94-732 Haʻakoa Pl B, Waipahu, HI 96797'], ['Oni Onoz Restaurant & Bakery', '87-1650 Farrington Hwy, Waianae, HI 96792'],
  ['Snorkeling at Richardson Ocean Park', 'Richardson Ocean Park, Hilo, HI 96720'], ['Rainbow Falls, Hilo', 'Rainbow Falls, Hilo, HI 96720'],
  ['ʻAkaka Falls State Park', '875 Akaka Falls Rd, Honomu, HI 96728'], ['Liliʻuokalani Gardens', '189 Lihiwai St, Hilo, HI 96720'],
  ['Basically Books', '334 Kilauea Ave, Hilo, HI 96720'], ['Big Island Coffee Roasters', '76 Kalanianaole St, Hilo, HI 96720'],
  ['Perfect Harmony Boutique & Tea Room', '276 Keawe St, Hilo, HI 96720'],
  ['Toe Beans & Dreams Adoption Cafe', '98-199 Kamehameha Hwy E8, Aiea, HI 96701'], ['Hawaii Cat Cafe', '415 Kapahulu Ave, Honolulu, HI 96815'],
  ['Cat Café MOFF', 'International Market Place, 2330 Kalākaua Ave, 2nd floor, Honolulu, HI 96815'],
];
check('all 40 ideas get a score as the trip writes them', () => {
  assert.equal(IDEAS.length, 40);
  for (const [n, a] of IDEAS) assert.ok(at(n, a), n);
});
check('every score is out of 5 with a real count, a site and a date', () => {
  for (const [n, a] of IDEAS) {
    const r = at(n, a);
    assert.match(r.checked, /^\d{4}-\d\d-\d\d$/);
    assert.ok(r.sites.length >= 1 && new Set(r.sites.map(x => x.site)).size === r.sites.length, n);
    for (const x of r.sites) assert.ok(x.site && x.score >= 1 && x.score <= 5 && x.outOf === 5 && Number.isInteger(x.count) && x.count > 0, n);
  }
});
check('another branch never borrows a score', () => {
  assert.equal(at('Kalapawai Cafe & Deli', '750 Kailua Rd, Kailua, HI 96734'), null);
  assert.equal(at('Kalapawai Cafe & Deli'), null);
  assert.equal(at("Leonard's Bakery"), null);
  assert.equal(at('Waikiki Brewing Company', '831 Queen St, Honolulu, HI'), null);
  assert.equal(at('Cat Café MOFF', '1450 Ala Moana Blvd, Honolulu, HI'), null);
  assert.equal(at('Cat Café MOFF'), null);
  assert.equal(at('Liliha Bakery, Waikiki', '580 N Nimitz Hwy, Honolulu, HI'), null);
});
check('things that are not a place, or have no score anybody could read, show none', () => {
  for (const n of ['Beach day', 'Check in', 'Game Night', 'Vietnamese Spot', 'Pho Vietnamese', 'Waikiki w/ Gabe', 'BE.', '',
    'Hideaway Coffeeshop', 'Schofield Barracks Cemetery', 'Wild Crafted Hawaii', 'Taste and See Bookstore Cafe']) assert.equal(at(n), null, n);
  assert.equal(find(undefined, HI), null);
});
check('Hawaii scores are only for a trip to Hawaii', () => assert.equal(at('Rainbow Falls', '', TX), null));
console.log(`${pass} passed, ${fail} failed`);
