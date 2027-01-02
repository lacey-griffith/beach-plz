// Tests for assets/places.js — which ideas get a pin on the map, and where,
// and which get a website, a menu or a social page.
// Run: node tools/places.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { locate, areas, metres, street, links, menuFound, hoursLines, socialLink, socialName } = createRequire(import.meta.url)('../assets/places.js');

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
check('the places added on Dec 29 are pinned as the trip writes them', () => {
  for (const [n, a, lat, lng] of [
    ['Electric Beach', 'Kahe Point Beach Park, Kapolei, HI 96707', 21.3531, -158.1304],
    ['Snorkeling at Richardson Ocean Park', 'Richardson Ocean Park, Hilo, HI 96720', 19.7358, -155.0133],
    ['Schofield Barracks Cemetery', 'Schofield Barracks, HI 96857', 21.4844, -158.0587],
    ['Pearl Harbor (USS Arizona Memorial)', '1 Arizona Memorial Pl, Honolulu, HI 96818', 21.3676, -157.9389],
    ['Kailua Beach Park', '526 Kawailoa Rd, Kailua, HI 96734', 21.3974, -157.7272],
    ['Makapuʻu Lighthouse Trail', 'Makapuʻu Point Lighthouse Trail, Waimanalo, HI 96795', 21.3049, -157.6548],
    ['Byodo-In Temple', '47-200 Kahekili Hwy, Kaneohe, HI 96744', 21.4307, -157.8322],
    ['Lāʻie Point', 'End of Naupaka St, Laie, HI 96762', 21.6485, -157.9144],
    ['Ko Olina Lagoon 4 (Ulua Lagoon)', 'Ko Olina Lagoon 4 (Ulua Lagoon), Kapolei, HI 96707', 21.3283, -158.1220],
    ['Matsumoto Shave Ice', '66-111 Kamehameha Hwy #605, Haleiwa, HI 96712', 21.5911, -158.1029],
    ["Leonard's Bakery", '933 Kapahulu Ave, Honolulu, HI 96816', 21.2849, -157.8133],
    ["KCC Farmers' Market", '4303 Diamond Head Rd, Honolulu, HI 96816', 21.2702, -157.8025],
    ['Tantalus Lookout (Puʻu ʻUalakaʻa)', '2760 Round Top Dr, Honolulu, HI 96822', 21.3125, -157.8249],
    ['Nuʻuanu Pali Lookout', 'Nuuanu Pali Dr, Kaneohe, HI 96744', 21.3671, -157.7931],
    ['Bookends', '600 Kailua Rd #126, Kailua, HI 96734', 21.3940, -157.7406],
    ['Kailua Crystals', '131 Hekili St #108, Kailua, HI 96734', 21.3921, -157.7424],
    ["The Bird's Nest - Craft Coffee", '66-532 Kamehameha Hwy, Haleiwa, HI 96712', 21.5790, -158.1050],
    ['Hideaway Coffeeshop', '177 S Kamehameha Hwy, Wahiawa, HI 96786', 21.4934, -158.0290],
    ['Laʻakea Healing & Apothecary', '518 Holokahana Ln, Honolulu, HI 96817', 21.3227, -157.8596],
    ['ʻAkaka Falls State Park', '875 Akaka Falls Rd, Honomu, HI 96728', 19.8532, -155.1550],
    ['Liliʻuokalani Gardens', '189 Lihiwai St, Hilo, HI 96720', 19.7264, -155.0681],
    ['Basically Books', '334 Kilauea Ave, Hilo, HI 96720', 19.7207, -155.0837],
    ['Big Island Coffee Roasters', '76 Kalanianaole St, Hilo, HI 96720', 19.7230, -155.0626],
    ['Wild Crafted Hawaii', 'Mamo St & Kamehameha Ave, Hilo, HI 96720', 19.7236, -155.0845],
    ['Perfect Harmony Boutique & Tea Room', '276 Keawe St, Hilo, HI 96720', 19.7235, -155.0865],
    ['Taste and See Bookstore Cafe', '15-2945 Pahoa Village Rd B, Pahoa, HI 96778', 19.4940, -154.9452],
  ]) near(at(n, a), lat, lng);
});
check('the west side coffee and bakery stops are pinned', () => {
  for (const [n, a, lat, lng] of [
    ['Kalapawai Cafe & Deli', '711 Kamokila Blvd, Kapolei, HI 96707', 21.3319, -158.0836],
    ['BE.', '1077 Manawai St, Kapolei, HI 96707', 21.3340, -158.0788],
    ['Aloha Brew Coffee Bar', '91-1129 Kahiuka St, Ewa Beach, HI 96706', 21.3332, -158.0286],
    ['Aloha Brew', 'Near 91-1129 Kahiuka St, Ewa Beach, HI 96706', 21.3332, -158.0286],
    ['Hawaii Star Bakery', '94-732 Haʻakoa Pl B, Waipahu, HI 96797', 21.3817, -158.0050],
    ['Hawaii Star Bakery', '94-732 Haakoa Place, Waipahu, HI 96797', 21.3817, -158.0050],
    ['Oni Onoz Restaurant & Bakery', '87-1650 Farrington Hwy, Waianae, HI 96792', 21.3948, -158.1595],
  ]) near(at(n, a), lat, lng);
});
check('the Honolulu book shops and plant cafe are pinned', () => {
  for (const [n, a, lat, lng] of [
    ['Native Books at Arts & Letters', '1164 Nuuanu Ave, Honolulu, HI 96817', 21.3118, -157.8610],
    ['Skull-Face Books & Vinyl', '1148 Bethel St, Honolulu, HI 96813', 21.3112, -157.8607],
    ['Plantoem Cafe', '3457 Waialae Ave Unit 203, Honolulu, HI 96816', 21.2841, -157.8019],
  ]) { near(at(n, a), lat, lng); near(at(n), lat, lng); }
});
check('the cat cafes are pinned, each at its own spot', () => {
  for (const [n, a, lat, lng] of [
    ['Toe Beans & Dreams Adoption Cafe', '98-199 Kamehameha Hwy E8, Aiea, HI 96701', 21.3808, -157.9437],
    ['Hawaii Cat Cafe', '415 Kapahulu Ave, Honolulu, HI 96815', 21.2744, -157.8159],
    ['Cat Café MOFF', 'International Market Place, 2330 Kalākaua Ave, 2nd floor, Honolulu, HI 96815', 21.2783, -157.8266],
  ]) near(at(n, a), lat, lng);
  // The other places in the same mall keep the pin they had.
  assert.equal(at('Kona Coffee Purveyors', '2330 Kalākaua Ave, Honolulu, HI 96815').lat, 21.2788224);
});
check('the Hilo market, its coffee stop and the black sand beach are pinned', () => {
  for (const [n, a, lat, lng] of [
    ['Hilo Farmers Market', 'Kamehameha Ave and Mamo St, Hilo, HI 96720', 19.7230, -155.0848],
    ["Hilo Farmer's Market", '', 19.7230, -155.0848],
    ['Hilo Coffee Corner', '101 Aupuni St Ste 227b, Hilo, HI 96720', 19.7174, -155.0766],
    ['Hilo Coffee Corner', '101 Aupuni Street #227b, Hilo, HI 96720', 19.7174, -155.0766],
    ['Punaluʻu Black Sand Beach', 'Ninole Loop Rd, Naalehu, HI 96772', 19.1358, -155.5048],
    ['Punaluu Black Sand Beach', '', 19.1358, -155.5048],
  ]) near(at(n, a), lat, lng);
  // Oahu has a beach of the same short name, 300 km away.
  assert.ok(at('Punaluʻu Beach', 'Punaluu Beach, Hauula, HI 96717').why);
});
check('BE. is known by its address only, so its short name never matches', () => {
  for (const n of ['BE.', 'Be', 'Beach day']) assert.equal(at(n).why, 'none');
});
check('Kalapawai in Kailua is not pinned in Kapolei', () => {
  assert.equal(at('Kalapawai Cafe & Deli').why, 'none');
  assert.equal(at('Kalapawai Market', '306 S Kalaheo Ave, Kailua, HI 96734').why, 'unsure');
});
check("a bakery with branches is not pinned by its name", () => assert.equal(at("Leonard's Bakery").why, 'none'));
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
  // Hilo to the black sand beach is 65 km or so, on one island: one area.
  const big = [['Market', 19.7231, -155.0846], ['Falls', 19.7195, -155.1096], ['Beach', 19.1363, -155.5047]].map(([name, lat, lng]) => ({ name, lat, lng }));
  assert.ok(metres(big[0], big[2]) > 60000);
  assert.deepEqual(areas([...big, pins[1]]).map(a => `${a.name} ${a.pins.length}`), ['Big Island 3', 'Oahu 1']);
  assert.deepEqual(areas([]), []);
});

// ── Websites and social pages ───────────────────────────────────────────────
const link = (name, addr, trip = HI) => links({ name, addr }, trip);
check('an idea saved without a website gets the place\'s own', () => {
  assert.equal(link("Ken's House of Pancakes", '1730 Kamehameha Ave, Hilo, HI 96720').url, 'https://www.kenshouseofpancakes.com/');
  assert.equal(link('KEN’S HOUSE OF PANCAKES').url, 'https://www.kenshouseofpancakes.com/');
  assert.equal(link('Laʻakea Healing & Apothecary').url, 'https://laakeahealing.com/');
  assert.equal(link('Kula Kai Caverns', '92-8864 Lauhala Dr, Ocean View, HI 96704').url, 'https://www.kulakaicavern.com/');
  assert.equal(link('Volcano National Park', 'Hawaiʻi Volcanoes National Park, HI').url, 'https://www.nps.gov/havo/index.htm');
});
check('three businesses at one address each get their own website', () => {
  assert.equal(link('Kona Coffee Purveyors', '2330 Kalākaua Ave, Honolulu, HI 96815').url, 'http://konacoffeepurveyors.com/');
  assert.equal(link('Liliha Bakery, Waikiki', '2330 Kalākaua Ave, Level 3, Honolulu, HI 96815').url, 'http://lilihabakery.com/');
  assert.equal(link('Cat Café MOFF', 'International Market Place, 2330 Kalākaua Ave, 2nd floor, Honolulu, HI').url, 'https://moff-usa.com/');
  assert.deepEqual(link('Lunch', '2330 Kalākaua Ave, Honolulu, HI 96815'), {});
});
check('a name other places share needs its street as well', () => {
  assert.equal(link('Poke Market', '41 Waianuenue Ave, Hilo, HI 96720').url, 'http://www.pokemarkethilo.com/');
  assert.deepEqual(link('Poke Market', '75-100 Alii Dr, Kailua-Kona, HI'), {});
  assert.deepEqual(link('Poke Market'), {});
  assert.equal(link('BE.', '1077 Manawai St, Kapolei, HI 96707').url, 'http://www.bekakou.com/');
  assert.deepEqual(link('Be'), {});
});
check('a place with only a social page gets that, and no website', () => assert.deepEqual(link('Hawaii Star Bakery', '94-732 Haakoa Pl B, Waipahu, HI 96797'), { socialUrl: 'https://www.instagram.com/hawaiistarbakery/' }));
check('a place gets the social page its own website names', () => {
  const social = (...x) => link(...x).socialUrl;
  assert.equal(social('The Booch Bar', '110 Keawe St, Hilo, HI 96720'), 'https://www.instagram.com/theboochbar/');
  assert.equal(social("K's Drive-In"), 'https://www.instagram.com/ks_drive_in/');
  assert.equal(social('Byodo-In Temple'), 'https://www.facebook.com/byodointemple/');
  assert.equal(social('BE.', '1077 Manawai St, Kapolei, HI 96707'), 'https://www.instagram.com/BE.kakou/');
  assert.equal(social("Ken's House of Pancakes"), undefined);   // its website names none
  assert.equal(social('The Booch Bar', '', TX), undefined);
});
check('nothing is made up for a place that is not listed, or a trip elsewhere', () => {
  assert.deepEqual(link('Grocery Shopping'), {});
  assert.deepEqual(link('Hideaway Coffeeshop', '177 S Kamehameha Hwy, Wahiawa, HI 96786'), {});
  assert.deepEqual(link('Restaurant 604', '', TX), {});
  assert.deepEqual(links(null, HI), {});
});
check('every listed website and social page is a plain web address', () => {
  for (const [n, a] of [["Ken's House of Pancakes"], ['Bookends', '600 Kailua Rd #126, Kailua, HI 96734'], ['Tacos Jalisco', '277 Kekuanaoa St, Hilo, HI 96720'], ["Don's Grill", '485 Hinano St, Hilo, HI 96720'], ['Hawaii Star Bakery'],
    ['Mauka Luau'], ['Maui Brewing Co. Waikiki'], ['The Beach House on 604'], ["KCC Farmers' Market"], ["The Bird's Nest - Craft Coffee"], ['Native Books at Arts & Letters'], ['Plantoem Cafe'], ['Toe Beans & Dreams Adoption Cafe'],
    ['Pearl Harbor (USS Arizona Memorial)'], ['Makapuʻu Lighthouse Trail'], ['Nuʻuanu Pali Lookout'], ['Tantalus Lookout (Puʻu ʻUalakaʻa)'], ['Perfect Harmony Boutique & Tea Room'], ['Hilo Farmers Market'], ['Wild HeArtist'], ['The Booch Bar'],
    ['Puna Chocolate Company'], ["K's Drive-In"], ['ʻAkaka Falls State Park'], ['Rainbow Falls, Hilo'], ['Liliʻuokalani Gardens'], ['Polynesian Cultural Center'], ['Waimea Valley Botanical Gardens']]) {
    const got = link(n, a), to = got.url || got.socialUrl;
    assert.ok(/^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s"'<>`]*)?$/.test(to || ''), `${n}: ${to}`);
  }
});
check('a food spot gets its own menu, and a place that serves nothing gets none', () => {
  assert.equal(link("Ken's House of Pancakes").menuUrl, 'https://www.kenshouseofpancakes.com/index.php/menu');
  assert.equal(link("Giovanni's Shrimp Truck", '56-505 Kamehameha Hwy, Kahuku, HI 96731').menuUrl, 'https://giovannisshrimptruck.com/menu/');
  assert.equal(link('Big Island Coffee Roasters', '76 Kalanianaʻole St, Hilo, HI 96720').menuUrl, 'https://www.canva.com/design/DAGv6sINNYs/TgbZn0S4mlA9_IEWQDpOhA/view');
  for (const n of ['Volcano National Park', 'Basically Books', 'Hawaii Cat Cafe', 'Da Shop']) assert.equal(link(n).menuUrl, undefined);
  assert.equal(link("Ken's House of Pancakes", '', TX).menuUrl, undefined);
});
check('a menu that differs by branch needs that branch\'s street', () => {
  assert.ok(link('Liliha Bakery, Waikiki', '2330 Kalākaua Ave, Level 3, Honolulu, HI 96815').menuUrl.endsWith('435fe2f828754da6ae949e10d9c62c64.pdf'));
  assert.equal(link('Liliha Bakery', '515 N Kuakini St, Honolulu, HI 96817').menuUrl, undefined);
  assert.equal(link('Kalapawai Cafe & Deli', '711 Kamokila Blvd #105, Kapolei, HI 96707').menuUrl, 'https://kalapawaimarket.com/kapolei/#menu');
  assert.equal(link('Kalapawai Cafe & Deli', '750 Kailua Rd, Kailua, HI 96734').menuUrl, undefined);
  assert.equal(link('Hawaiian Style Cafe', '681 Manono St Ste 101, Hilo, HI 96720').menuUrl, 'https://www.toasttab.com/local/order/hawaiianstylecafe');
  assert.equal(link('Hawaiian Style Cafe', '65-1290 Kawaihae Rd, Waimea, HI 96743').menuUrl, undefined);
  assert.equal(link('Hawaiian Style Cafe', '6810 Manono St, Hilo, HI').menuUrl, undefined);
});
check('a menu known to be out of date is not offered', () => {
  for (const [n, a] of [['Lanikai Brewing (Volcano taproom)'], ['Lanikai Brewing Company', '19-3972 Old Volcano Rd, Volcano, HI 96785']]) { assert.equal(link(n, a).noMenu, true); assert.equal(link(n, a).menuUrl, undefined); }
  for (const [n, a] of [['Lanikai Brewing Company', '167 Hamakua Dr, Kailua, HI 96734'], ['Lanikai Beach'], ['Volcano National Park']]) assert.equal(link(n, a).noMenu, undefined);
});
check('every listed menu is a plain web address, over https', () => {
  const src = readFileSync(new URL('../assets/places.js', import.meta.url), 'utf8'), rows = [...src.match(/const MENUS = \[([\s\S]*?)\n {2}\];/)[1].matchAll(/^ {4}\['([^']+)'/gm)].map(m => m[1]);
  assert.ok(rows.length >= 25);
  for (const to of rows) assert.ok(/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/[^\s"'<>`]*$/.test(to), to);
  assert.equal(new Set(rows).size, rows.length);
});
check('the look-up\'s menu counts only when its address is a menu\'s', () => {
  for (const u of ['https://a.com/menu', 'https://a.com/food-menu/', 'https://a.com/files/Dinner%20Menu.pdf', 'https://a.com/x#menu', 'https://menus.a.com/waikiki', 'https://a.com/MENU_2026.pdf', 'https://a.com/menus/lunch']) assert.equal(menuFound(u), u);
  for (const u of ['https://a.com/', 'https://a.com/about', 'https://a.com/menuiserie', 'https://menuhin.com/', 'https://a.com/?ref=menu', 'javascript:alert("menu")', 'menu', '', null, undefined]) assert.equal(menuFound(u), '');
});
check('two Big Island places, and the cafe only where it is known which one', () => {
  const at = (name, addr = '') => locate({ name, addr }, { actsKey: 'hawaii' });
  assert.equal(at('Pu’uloa Petroglyphs', 'Chain of Craters Rd').lat, 19.2888667);
  assert.equal(at('Puʻu Loa Petroglyphs').lat, 19.2888667);
  assert.equal(at('Countryside Cafe', '16-586 Old Volcano Road, Keaau').lat, 19.6224874);
  assert.equal(at('Countryside Cafe - Keaʻau').lat, 19.6224874);
  assert.equal(at('Countryside Cafe').lat, undefined);
});
check('opening hours are read however a website writes them', () => {
  assert.deepEqual(hoursLines(['Mo-Fr 08:00-17:00', 'Sa 9:00-12:30']), ['Mon to Fri: 8:00am to 5:00pm', 'Sat: 9:00am to 12:30pm', 'Sun: closed']);
  assert.deepEqual(hoursLines('Mo,Tu,We,Th,Fr,Sa,Su 06:30-19:00'), ['Every day: 6:30am to 7:00pm']);
  assert.deepEqual(hoursLines('Sa-Mo 10:00-24:00'), ['Mon: 10:00am to 12:00am', 'Tue to Fri: closed', 'Sat and Sun: 10:00am to 12:00am']);
  assert.deepEqual(hoursLines([{ dayOfWeek: ['https://schema.org/Monday', 'Tuesday'], opens: '11:00', closes: '14:00' }, { dayOfWeek: 'Monday', opens: '17:00:00', closes: '21:00:00' }, { dayOfWeek: 'Friday', opens: '00:00', closes: '00:00' }, { dayOfWeek: 'Monday', opens: '01:00', closes: '02:00', validFrom: '2026-12-25' }]),
    ['Mon: 11:00am to 2:00pm and 5:00pm to 9:00pm', 'Tue: 11:00am to 2:00pm', 'Wed to Sun: closed']);
});
check('hours it cannot read give nothing, not a guess', () => {
  for (const h of [null, '', [], 'By appointment', 'Mo-Fr', ['Mo 08:00-17:00', 'call us'], { opens: '08:00', closes: '17:00' }, { dayOfWeek: 'Someday', opens: '08:00', closes: '17:00' }, { dayOfWeek: 'Monday', opens: 'dawn', closes: 'dusk' }, [5], 'Mo <b>8</b>']) assert.deepEqual(hoursLines(h), []);
});
check('@name is an Instagram page, and a link is left as typed', () => {
  assert.equal(socialLink(' @kens.pancakes '), 'https://www.instagram.com/kens.pancakes/');
  assert.equal(socialLink('facebook.com/kenshouseofpancakes'), 'facebook.com/kenshouseofpancakes');
  assert.equal(socialLink('@not a name'), '@not a name');
  assert.equal(socialLink(null), '');
});
check('the button is named for the site it opens, and only that site', () => {
  for (const [to, says] of [['https://www.instagram.com/x/', 'Instagram'], ['https://m.facebook.com/x', 'Facebook'], ['https://fb.me/x', 'Facebook'], ['https://vm.tiktok.com/x', 'TikTok'], ['https://youtu.be/x', 'YouTube'], ['http://twitter.com/x', 'X'],
    ['https://linktr.ee/x', 'Social'], ['https://notinstagram.com/x', 'Social'], ['https://instagram.com@evil.example/', 'Social'], ['https://evil.example/instagram.com', 'Social'], ['javascript:alert(1)', 'Social'], ['', 'Social']]) assert.equal(socialName(to), says, to);
});
console.log(`${pass} passed, ${fail} failed`);
