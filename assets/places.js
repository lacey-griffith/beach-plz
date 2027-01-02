// Where an idea or an event is, for the map (assets/tripmap.js), and its website,
// menu and social page for the buttons on its card.
//
// Most ideas carry an address and no coordinates. Asking a look-up service on
// every phone would send the family's own list to a stranger each time, and a
// look-up that misses a house number quietly answers with a different building
// on the same road. So the public places a trip to Hawaii is likely to use are
// listed here, checked by hand against OpenStreetMap on Dec 28 to 31, 2026,
// and a place that is not certain gets no pin: it is listed under the map instead.
//
// This file is public. Public places only: never where anyone is staying.
//
// A place is matched in one of two ways:
//   streets  the street part of the address, when the address has a number
//   names    the whole name, or the first part of an address without a number
// Somewhere with several branches has streets and no names, because its name
// alone does not say which branch.
//
// Coordinates © OpenStreetMap contributors, ODbL.
(function (root) {
  'use strict';

  const HAWAII = [
    // Oahu
    { names: ['makapuu lookout', 'makapuu point lookout'], lat: 21.3094082, lng: -157.6568693 },
    { names: ['makapuu beach', 'makapuu beach park'], lat: 21.3113151, lng: -157.6602188 },
    { names: ['halona blowhole', 'halona blowhole lookout'], lat: 21.2822906, lng: -157.6767605 },
    { names: ['hanauma bay'], lat: 21.2696208, lng: -157.6938065 },
    { names: ['diamond head tide pools', 'diamond head beach park'], streets: ['3300 diamond head rd'], lat: 21.2558544, lng: -157.8049447 },
    { names: ['kona coffee purveyors'], streets: ['2330 kalakaua ave'], lat: 21.2788224, lng: -157.8257634 },
    { streets: ['2300 kalakaua ave'], lat: 21.2779819, lng: -157.8273866 },   // Maui Brewing Co., Waikiki
    { streets: ['1945 kalakaua ave'], lat: 21.2858970, lng: -157.8335144 },   // Waikiki Brewing Company
    { names: ['pearl harbor', 'pearl harbor visitor center', 'uss arizona memorial'], streets: ['1 arizona memorial pl'], lat: 21.3674843, lng: -157.9384488 },
    { names: ['restaurant 604'], streets: ['57 arizona memorial dr', '57 arizona memorial dr 108'], lat: 21.3703020, lng: -157.9366540 },
    { names: ['mauka luau', 'coral crater', 'coral crater adventure park'], streets: ['91-1780 midway st'], lat: 21.3254397, lng: -158.0646876 },
    { names: ['lanikai', 'lanikai beach'], lat: 21.3917342, lng: -157.7148121 },
    { names: ['kualoa ranch'], streets: ['49-560 kamehameha hwy'], lat: 21.5208318, lng: -157.8372577 },
    { names: ['dole plantation'], streets: ['64-1550 kamehameha hwy'], lat: 21.5259081, lng: -158.0378039 },
    { names: ['haleiwa', 'haleiwa town'], lat: 21.5935975, lng: -158.1044697 },
    { streets: ['66-472 kamehameha hwy'], lat: 21.5807046, lng: -158.1045858 },   // Giovanni's, Haleiwa
    { names: ['waimea bay', 'waimea bay beach', 'waimea bay beach park'], lat: 21.6402540, lng: -158.0632567 },
    { names: ['waimea valley', 'waimea valley botanical gardens'], streets: ['59-864 kamehameha hwy'], lat: 21.6363740, lng: -158.0548000 },
    { names: ['sharks cove'], lat: 21.6513213, lng: -158.0623710 },
    { names: ['sunset beach'], lat: 21.6708463, lng: -158.0456707 },
    { streets: ['56-505 kamehameha hwy'], lat: 21.6771980, lng: -157.9484211 },   // Giovanni's, Kahuku
    { names: ['polynesian cultural center'], streets: ['55-370 kamehameha hwy'], lat: 21.6402480, lng: -157.9204432 },
    { names: ['electric beach', 'kahe point', 'kahe point beach park'], lat: 21.3529060, lng: -158.1302520 },
    { names: ['ko olina lagoon 4', 'ko olina lagoon 4 ulua lagoon', 'ulua lagoon'], lat: 21.3281180, lng: -158.1224510 },
    { names: ['schofield barracks cemetery'], lat: 21.4837960, lng: -158.0587330 },
    { names: ['hideaway coffeeshop'], streets: ['177 s kamehameha hwy'], lat: 21.4933830, lng: -158.0290010 },
    { names: ['matsumoto shave ice'], streets: ['66-111 kamehameha hwy', '66-111 kamehameha hwy 605'], lat: 21.5911030, lng: -158.1029440 },
    { names: ['birds nest - craft coffee', 'birds nest coffee'], streets: ['66-532 kamehameha hwy'], lat: 21.5790700, lng: -158.1051910 },
    { names: ['laie point', 'laie point state wayside'], lat: 21.6483440, lng: -157.9137290 },
    { names: ['byodo-in temple'], streets: ['47-200 kahekili hwy'], lat: 21.4307470, lng: -157.8322070 },
    { names: ['nuuanu pali lookout', 'pali lookout'], lat: 21.3670100, lng: -157.7930170 },
    { names: ['kailua beach', 'kailua beach park'], streets: ['526 kawailoa rd'], lat: 21.3966010, lng: -157.7261280 },
    { streets: ['600 kailua rd 126'], lat: 21.3940040, lng: -157.7405960 },   // Bookends, Kailua
    { streets: ['131 hekili st 108'], lat: 21.3922020, lng: -157.7426510 },   // Kailua Crystals
    { names: ['makapuu lighthouse trail', 'makapuu point lighthouse trail'], lat: 21.3051200, lng: -157.6550340 },   // where the trail starts
    { names: ['tantalus lookout'], streets: ['2760 round top dr'], lat: 21.3134250, lng: -157.8228640 },
    { names: ['kcc farmers market'], streets: ['4303 diamond head rd'], lat: 21.2701650, lng: -157.8025520 },
    { streets: ['933 kapahulu ave'], lat: 21.2849110, lng: -157.8132820 },   // Leonard's Bakery, Honolulu
    { streets: ['518 holokahana ln'], lat: 21.3226800, lng: -157.8596060 },   // Laʻakea Healing & Apothecary
    { streets: ['711 kamokila blvd'], lat: 21.3319300, lng: -158.0835700 },   // Kalapawai Cafe, Kapolei
    { streets: ['1077 manawai st'], lat: 21.3340200, lng: -158.0788300 },   // BE., Kapolei: "be" is too short to match on
    { names: ['aloha brew', 'aloha brew coffee', 'aloha brew coffee bar'], streets: ['91-1129 kahiuka st'], lat: 21.3332100, lng: -158.0285600 },   // a van beside Geiger Park
    { names: ['hawaii star bakery'], streets: ['94-732 haakoa pl', '94-732 haakoa pl b'], lat: 21.3817130, lng: -158.0049700 },
    { names: ['oni onoz', 'oni onoz restaurant and bakery'], streets: ['87-1650 farrington hwy'], lat: 21.3948650, lng: -158.1593630 },
    { names: ['native books', 'native books at arts and letters'], streets: ['1164 nuuanu ave'], lat: 21.3117720, lng: -157.8610090 },
    { names: ['skull-face books and vinyl'], streets: ['1148 bethel st'], lat: 21.3112350, lng: -157.8606610 },
    { names: ['plantoem', 'plantoem cafe'], streets: ['3457 waialae ave', '3457 waialae ave unit 203'], lat: 21.2840680, lng: -157.8018760 },
    { names: ['toe beans and dreams', 'toe beans and dreams adoption cafe'], streets: ['98-199 kamehameha hwy', '98-199 kamehameha hwy e8'], lat: 21.3808100, lng: -157.9436400 },
    { names: ['hawaii cat cafe'], streets: ['415 kapahulu ave'], lat: 21.2743500, lng: -157.8159000 },
    { names: ['cat cafe moff'], lat: 21.2783500, lng: -157.8266000 },   // inside International Market Place, which has other places too
    // Big Island
    { names: ['richardson ocean park', 'richardson beach park'], lat: 19.7355970, lng: -155.0133900 },
    { names: ['liliuokalani gardens'], streets: ['189 lihiwai st'], lat: 19.7264370, lng: -155.0683940 },
    { streets: ['76 kalanianaole st'], lat: 19.7228800, lng: -155.0625330 },   // Big Island Coffee Roasters
    { names: ['basically books'], streets: ['334 kilauea ave'], lat: 19.7206280, lng: -155.0837450 },
    { names: ['wild crafted hawaii'], lat: 19.7236110, lng: -155.0844330 },   // the corner of Mamo St and Kamehameha Ave
    { streets: ['276 keawe st'], lat: 19.7233890, lng: -155.0865460 },   // Perfect Harmony
    { streets: ['15-2945 pahoa village rd', '15-2945 pahoa village rd b'], lat: 19.4940660, lng: -154.9452270 },   // Taste and See
    { names: ['volcano national park', 'hawaii volcanoes national park', 'kilauea visitor center'], lat: 19.4295820, lng: -155.2570550 },
    { names: ['rainbow falls'], lat: 19.7194808, lng: -155.1095939 },
    { names: ['hilo farmers market'], streets: ['20 mamo st'], lat: 19.7231318, lng: -155.0846254 },
    { names: ['hilo coffee corner'], streets: ['101 aupuni st', '101 aupuni st ste 227b', '101 aupuni st 227b'], lat: 19.7173052, lng: -155.0765869 },   // in the Hilo Lagoon Centre
    { names: ['punaluu black sand beach', 'punaluu black sand beach park', 'punaluu beach park'], lat: 19.1363468, lng: -155.5047435 },   // its parking lot; Oahu has a Punaluu Beach too
    { names: ['puuloa petroglyphs', 'puu loa petroglyphs', 'puuloa petroglyphs trail', 'puu loa petroglyphs trail'], lat: 19.2888667, lng: -155.1297932 },   // its parking lot on Chain of Craters Rd
    { names: ['countryside cafe keaau', 'countryside cafe - keaau'], streets: ['16-586 old volcano rd'], lat: 19.6224874, lng: -155.0406796 },   // not the one in Waianae, so its name alone is not enough
    { names: ['akaka falls', 'akaka falls state park'], streets: ['875 akaka falls rd'], lat: 19.8547195, lng: -155.1535558 },
  ];

  // ── Websites ───────────────────────────────────────────────────────────────
  // An idea that was saved without a website gets the place's own one from
  // here. Nothing is written to the trip: a website typed on an event still
  // wins, and clearing it there leaves the button off.
  //
  // A website belongs to a business, not to a building. One address on
  // Kalākaua Ave holds a coffee shop, a bakery and a cat cafe, so these are
  // matched on the idea's name and never on its street alone. A name that other
  // places share ("Poke Market") also has to be at its street.
  //
  // Each address is the one on the place's own listing, read on Dec 31, 2026.
  // A place with no website of its own is left out rather than given a review
  // or ordering page.
  //   [website, [names], street when the name alone is not enough]
  const SITES = [
    // Oahu
    ['https://maukawarriorsluau.com/', ['Mauka Luau', 'Mauka Warriors Luau']],
    ['http://konacoffeepurveyors.com/', ['Kona Coffee Purveyors']],
    ['https://www.mbcrestaurants.com/waikiki/', ['Maui Brewing Co. Waikiki', 'Maui Brewing Company Waikiki']],
    ['https://www.waikikibrewing.com/', ['Waikiki Brewing Company']],
    ['https://www.restaurant604.com/', ['Restaurant 604']],
    ['https://www.beachhouse604.com/', ['The Beach House on 604', 'The Beach House by 604']],
    ['https://byodo-in.com/', ['Byodo-In Temple']],
    ['http://matsumotoshaveice.com/', ['Matsumoto Shave Ice']],
    ['http://www.leonardshawaii.com/', ["Leonard's Bakery"]],
    ['http://lilihabakery.com/', ['Liliha Bakery', 'Liliha Bakery, Waikiki']],
    ['https://hfbf.org/farmers-markets/kcc/', ["KCC Farmers' Market"]],
    ['https://www.bookendskailua.com/', ['Bookends'], '600 kailua rd 126'],
    ['http://www.kailuacrystals.com/', ['Kailua Crystals']],
    ['https://www.thebirdsnestcoffee.com/', ["The Bird's Nest - Craft Coffee", "The Bird's Nest Coffee"]],
    ['https://laakeahealing.com/', ['Laʻakea Healing & Apothecary', 'Laʻakea Healing']],
    ['https://kalapawaimarket.com/', ['Kalapawai Cafe & Deli', 'Kalapawai Cafe']],
    ['https://www.nativebookshawaii.org/', ['Native Books at Arts & Letters', 'Native Books']],
    ['https://plantoem.com/', ['Plantoem Cafe', 'Plantoem']],
    ['http://www.bekakou.com/', ['BE.'], '1077 manawai st'],
    ['http://toebeanshi.com/', ['Toe Beans & Dreams Adoption Cafe', 'Toe Beans & Dreams']],
    ['http://hawaiicatcafe.org/', ['Hawaii Cat Cafe']],
    ['https://moff-usa.com/', ['Cat Café MOFF']],
    ['https://www.polynesia.com/', ['Polynesian Cultural Center']],
    ['https://www.waimeavalley.net/', ['Waimea Valley', 'Waimea Valley Botanical Gardens']],
    ['https://www.nps.gov/perl/uss-arizona-memorial-programs.htm', ['Pearl Harbor', 'Pearl Harbor (USS Arizona Memorial)', 'USS Arizona Memorial', 'Pearl Harbor National Memorial']],
    ['https://dlnr.hawaii.gov/dsp/hiking/oahu/makapuu-point-lighthouse-trail/', ['Makapuʻu Lighthouse Trail', 'Makapuʻu Point Lighthouse Trail']],
    ['https://dlnr.hawaii.gov/dsp/parks/oahu/nuuanu-pali-state-wayside/', ['Nuʻuanu Pali Lookout', 'Pali Lookout']],
    ['https://dlnr.hawaii.gov/dsp/parks/oahu/puu-ualakaa-state-wayside/', ['Tantalus Lookout', 'Tantalus Lookout (Puʻu ʻUalakaʻa)', 'Puʻu ʻUalakaʻa State Wayside']],
    // Big Island
    ['https://www.kenshouseofpancakes.com/', ["Ken's House of Pancakes"]],
    ['https://www.kulakaicavern.com/', ['Kula Kai Cavern', 'Kula Kai Caverns']],
    ['http://www.basicallybooks.com/', ['Basically Books']],
    ['https://bigislandcoffeeroasters.com/', ['Big Island Coffee Roasters']],
    ['https://wildcraftedhawaii.com/', ['Wild Crafted Hawaii']],
    ['http://perfectharmonyhawaii.com/', ['Perfect Harmony Boutique & Tea Room', 'Perfect Harmony']],
    ['https://hilocoffeecorner.com/', ['Hilo Coffee Corner']],
    ['http://hilofarmersmarket.com/', ['Hilo Farmers Market', "Hilo Farmer's Market"]],
    ['https://www.wildheartisthawaii.com/', ['Wild HeArtist']],
    ['https://theboochbarhilo.com/', ['The Booch Bar']],
    ['https://punachocolate.com/pages/hilos-puna-chocolate-cafe-and-cocktails', ['Puna Chocolate Company', 'Puna Chocolate Company & Cafe']],
    ['http://hilopizzacompany.com/', ['Hilo Pizza Company']],
    ['http://ksdrivein.com/', ["K's Drive-In"]],
    ['http://cococantinahawaii.com/', ['Coco Cantina']],
    ['http://hiloburgerjoint.com/', ['Hilo Burger Joint']],
    ['http://www.tacosjalis.co/', ['Tacos Jalisco'], '277 kekuanaoa st'],
    ['http://donsgrillhilo.com/', ["Don's Grill"], '485 hinano st'],
    ['https://momshilo.com/', ['Moms Hilo']],
    ['http://www.wailoagrill.com/', ['Wailoa Grill']],
    ['http://www.pokemarkethilo.com/', ['Poke Market'], '41 waianuenue ave'],
    ['https://www.sweetcanecafe.com/', ['Sweet Cane Cafe']],
    ['http://mountainthunder.com/', ['Mountain Thunder Coffee Plantation']],
    ['https://www.liliuokalanigardens.org/', ['Liliʻuokalani Gardens']],
    ['https://www.nps.gov/havo/index.htm', ['Volcano National Park', 'Hawaiʻi Volcanoes National Park']],
    ['https://dlnr.hawaii.gov/dsp/parks/hawaii/akaka-falls-state-park/', ['ʻAkaka Falls State Park', 'ʻAkaka Falls']],
    ['https://dlnr.hawaii.gov/dsp/parks/hawaii/wailuku-river-state-park/', ['Rainbow Falls', 'Rainbow Falls, Hilo']],
  ];
  // ── Menus ──────────────────────────────────────────────────────────────────
  // The same for what a place serves. Each page was opened on Dec 31, 2026, and
  // is that place's own menu for that branch: a page or file on its own website,
  // or the ordering page it runs or links to when that is where its menu is.
  // Never a review site's copy. Somewhere with branches that differ also has to
  // be at its street.
  const MENUS = [
    // Oahu
    ['https://maukawarriorsluau.com/dinner-menu/', ['Mauka Luau', 'Mauka Warriors Luau']],
    ['https://konacoffeepurveyors.square.site/?location=AM2EY3R1692ZE', ['Kona Coffee Purveyors']],   // the pastries; it lists no drinks
    ['https://menus.mbcrestaurants.com/menu/mbcrestaurants-waikiki', ['Maui Brewing Co. Waikiki', 'Maui Brewing Company Waikiki']],
    ['https://www.waikikibrewing.com/waikiki-menu/', ['Waikiki Brewing Company'], '1945 kalakaua ave'],
    ['https://restaurant604.com/menu', ['Restaurant 604']],
    ['https://beachhouse604.com/food-menu/', ['The Beach House on 604', 'The Beach House by 604']],
    ['https://giovannisshrimptruck.com/menu/', ["Giovanni's Shrimp Truck"]],
    ['https://matsumotoshaveice.com/menu', ['Matsumoto Shave Ice']],
    ['https://leonardshawaii.com/menu/', ["Leonard's Bakery"]],
    ['https://www.lilihabakery.com/_files/ugd/eac7c2_435fe2f828754da6ae949e10d9c62c64.pdf', ['Liliha Bakery', 'Liliha Bakery, Waikiki'], '2330 kalakaua ave'],   // International Market Place
    ['https://www.thebirdsnestcoffee.com/menu', ["The Bird's Nest - Craft Coffee", "The Bird's Nest Coffee"]],
    ['https://kalapawaimarket.com/kapolei/#menu', ['Kalapawai Cafe & Deli', 'Kalapawai Cafe'], '711 kamokila blvd'],
    ['https://be-kapolei.cloveronline.com/menu/all', ['BE.'], '1077 manawai st'],
    ['https://www.toebeanshi.com/menu', ['Toe Beans & Dreams Adoption Cafe', 'Toe Beans & Dreams']],
    // Big Island
    ['https://www.kenshouseofpancakes.com/index.php/menu', ["Ken's House of Pancakes"]],
    ['https://www.canva.com/design/DAGv6sINNYs/TgbZn0S4mlA9_IEWQDpOhA/view', ['Big Island Coffee Roasters']],   // the "Menu" link on its Hilo cafe page
    ['https://www.perfectharmonyhawaii.com/tea-room', ['Perfect Harmony Boutique & Tea Room', 'Perfect Harmony']],
    ['https://hilo-coffee-corner-hilo.cloveronline.com/menu/all', ['Hilo Coffee Corner']],
    ['https://theboochbarhilo.com/menu/', ['The Booch Bar']],
    ['https://www.hilopizzacompany.com/menu', ['Hilo Pizza Company']],
    ['https://ksdrivein.com/food-menu', ["K's Drive-In"]],
    ['https://cococantinahawaii.com/#menu', ['Coco Cantina']],
    ['https://hiloburgerjoint.com/food-menu', ['Hilo Burger Joint']],
    ['https://tacosjalis.co/menu.html', ['Tacos Jalisco'], '277 kekuanaoa st'],
    ['https://www.donsgrillhilo.com/lunch-menu', ["Don's Grill"], '485 hinano st'],   // breakfast and lunch; dinner is a link on the page
    ['https://www.toasttab.com/local/order/hawaiianstylecafe', ['Hawaiian Style Cafe'], '681 manono st'],   // Hilo, not Waimea
    ['https://momshilo.com/menu.html', ['Moms Hilo']],
    ['https://www.sweetcanecafe.com/s/MENU-2025-5.pdf', ['Sweet Cane Cafe']],
  ];
  // Somebody on the trip found this one's menu online out of date, so the look-up
  // doesn't bring it back. A menu typed on the place still counts.
  const OLD_MENU = item => /^lanikai brewing\b/.test(plain(item.name)) && /\bvolcano\b/.test(plain(`${item.name} ${item.addr || ''}`));
  // The same for a place's social page, its Instagram where it has one. Each is the
  // one the place's own website gives, read on Dec 31, 2026, or for a place with no
  // website, the one on its listing. A place whose website names none is left out.
  const SOCIALS = [
    // Oahu
    ['https://www.instagram.com/hawaiistarbakery/', ['Hawaii Star Bakery']],
    ['https://www.instagram.com/maukawarriorsluau/', ['Mauka Luau', 'Mauka Warriors Luau']],
    ['https://www.instagram.com/waikikibrewco/', ['Waikiki Brewing Company']],
    ['https://www.instagram.com/beach604house/', ['The Beach House on 604', 'The Beach House by 604']],
    ['https://www.facebook.com/byodointemple/', ['Byodo-In Temple']],
    ['https://www.instagram.com/lilihabakery/', ['Liliha Bakery', 'Liliha Bakery, Waikiki']],
    ['https://www.instagram.com/kailua_crystals/', ['Kailua Crystals']],
    ['https://www.instagram.com/laakeahealing/', ['Laʻakea Healing & Apothecary', 'Laʻakea Healing']],
    ['https://www.instagram.com/kalapawai_hawaii/', ['Kalapawai Cafe & Deli', 'Kalapawai Cafe']],
    ['https://www.instagram.com/BE.kakou/', ['BE.'], '1077 manawai st'],
    ['https://www.instagram.com/catcafemoffwaikiki/', ['Cat Café MOFF']],
    ['https://www.instagram.com/polynesianculturalctr/', ['Polynesian Cultural Center']],
    // Big Island
    ['https://www.instagram.com/theboochbar/', ['The Booch Bar']],
    ['https://www.instagram.com/ks_drive_in/', ["K's Drive-In"]],
    ['https://www.instagram.com/perfectharmonyhawaii/', ['Perfect Harmony Boutique & Tea Room', 'Perfect Harmony']],
    ['https://www.instagram.com/hilopizzacompany/', ['Hilo Pizza Company']],
    ['https://www.instagram.com/cococantinahawaii/', ['Coco Cantina']],
    ['https://www.instagram.com/hiloburgerjoint/', ['Hilo Burger Joint']],
    ['https://www.instagram.com/momshilo808/', ['Moms Hilo']],
    ['https://www.instagram.com/wildheartisthawaii/', ['Wild HeArtist']],
    ['https://www.facebook.com/p/Wailoa-Grill-61555631354374/', ['Wailoa Grill']],
  ];

  const ISLANDS = [
    { name: 'Oahu', s: 21.2, n: 21.75, w: -158.35, e: -157.6 },
    { name: 'Big Island', s: 18.85, n: 20.3, w: -156.15, e: -154.75 },
    { name: 'Maui', s: 20.5, n: 21.05, w: -156.75, e: -155.95 },
    { name: 'Kauai', s: 21.8, n: 22.3, w: -159.85, e: -159.25 },
    { name: 'Molokai', s: 21.03, n: 21.23, w: -157.33, e: -156.7 },
    { name: 'Lanai', s: 20.72, n: 20.94, w: -157.08, e: -156.79 },
  ];

  // "Makapuʻu Lookout" and "Makapuu lookout" are one place, however the ʻokina
  // was typed and whether or not the vowels carry a macron.
  function plain(s) {
    return String(s || '').normalize('NFD')
      .replace(/[\u0300-\u036f'"`\u00b4\u2018\u2019\u201b\u02bb\u02bc\u02bd]/g, '')
      .toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9-]+/g, ' ').trim().replace(/^the /, '');
  }
  const SHORT = { highway: 'hwy', avenue: 'ave', street: 'st', road: 'rd', drive: 'dr', boulevard: 'blvd', place: 'pl', lane: 'ln' };
  // The first line of an address: "56-505 Kamehameha Highway, Kahuku" → "56-505 kamehameha hwy"
  function street(addr) {
    return plain(String(addr || '').split(',')[0]).split(' ').map(w => SHORT[w] || w).join(' ');
  }
  function houseNumber(addr) {
    const m = /^(\d+(?:-\d+)*)[a-z]?\b/.exec(street(addr));
    return m ? m[1] : null;
  }
  function inHawaii(trip) {
    return !!trip && (trip.actsKey === 'hawaii' || /\b(HI|Hawai.?i|Oahu|Maui|Kauai|Kona|Hilo|Honolulu)\b/i.test(plain(trip.location)));
  }

  // { url, menuUrl, socialUrl }: what is known of a place the trip has no link for.
  const byName = rows => { const m = new Map(); rows.forEach(([url, names, at]) => names.forEach(n => m.set(plain(n), { url, at }))); return m; };
  const SITE_OF = byName(SITES), MENU_OF = byName(MENUS), SOCIAL_OF = byName(SOCIALS);
  function links(item, trip) {
    const out = {};
    if (!item || !inHawaii(trip)) return out;
    const name = plain(item.name), line = street(item.addr);
    // "681 Manono St Ste 101" is at 681 Manono St.
    const known = of => { const hit = of.get(name); return hit && (!hit.at || hit.at === line || line.startsWith(hit.at + ' ')) ? hit.url : ''; };
    const url = known(SITE_OF), menuUrl = known(MENU_OF), socialUrl = known(SOCIAL_OF);
    if (url) out.url = url;
    if (menuUrl) out.menuUrl = menuUrl;
    if (socialUrl) out.socialUrl = socialUrl;
    if (OLD_MENU(item)) out.noMenu = true;
    return out;
  }

  // The look-up on an event's details reads the place's website for a link that
  // says "menu". A site's own three-line Menu button says that too, so what it
  // brings back counts only when the address itself is a menu's.
  function menuFound(link) {
    let u;
    try { u = new URL(link); } catch (e) { return ''; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    let path = u.pathname + u.hash;
    try { path = decodeURIComponent(path); } catch (e) { /* as it came */ }
    return /(^|[^a-z])menus?([^a-z]|$)/i.test(path) || /^menus?\./i.test(u.hostname) ? u.href : '';
  }

  // ── Opening hours ──────────────────────────────────────────────────────────
  // What the look-up found, as lines to read: "Mon to Fri: 8:00am to 5:00pm".
  // Websites write it two ways, as "Mo-Fr 08:00-17:00" or as a list with days,
  // opens and closes. Anything else gives no lines rather than a wrong one.
  const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const dayNo = d => WEEK.findIndex(w => w.slice(0, 2).toLowerCase() === String(d || '').replace(/^.*\//, '').slice(0, 2).toLowerCase());
  function clock(t) {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
    if (!m || +m[1] > 24 || +m[2] > 59) return '';
    return `${+m[1] % 12 || 12}:${m[2]}${+m[1] % 24 < 12 ? 'am' : 'pm'}`;
  }
  function hoursLines(found) {
    const by = WEEK.map(() => []);
    for (const x of [].concat(found || [])) {
      let days, from, to;
      if (typeof x === 'string') {
        const m = /^([a-z, -]+?)\s+(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/i.exec(x.trim());
        if (!m) return [];
        days = m[1].split(',').flatMap(part => {
          const [a, b] = part.trim().split(/\s*-\s*/).map(dayNo);
          return b === undefined ? [a] : a < 0 || b < 0 ? [-1] : Array.from({ length: (b - a + 7) % 7 + 1 }, (_, i) => (a + i) % 7);
        });
        [from, to] = [m[2], m[3]];
      } else if (x && typeof x === 'object') {
        if (x.validFrom || x.validThrough) continue;   // a holiday, or a season
        days = [].concat(x.dayOfWeek || []).map(d => dayNo(d && d['@id'] || d));
        [from, to] = [x.opens, x.closes];
      } else return [];
      if (!days.length || days.includes(-1)) return [];
      const shut = !from && !to || from === to && /^00:00/.test(from);
      if (!shut && !(clock(from) && clock(to))) return [];
      days.forEach(d => { if (!shut) by[d].push(`${clock(from)} to ${clock(to)}`); });
    }
    const said = by.map(h => h.join(' and '));
    if (!said.some(Boolean)) return [];
    const out = [];
    for (let i = 0; i < 7;) {
      let j = i;
      while (j < 6 && said[j + 1] === said[i]) j++;
      out.push(`${i === 0 && j === 6 ? 'Every day' : i === j ? WEEK[i] : j === i + 1 ? `${WEEK[i]} and ${WEEK[j]}` : `${WEEK[i]} to ${WEEK[j]}`}: ${said[i] || 'closed'}`);
      i = j + 1;
    }
    return out;
  }

  // ── Social pages ───────────────────────────────────────────────────────────
  // People know a place's Instagram as "@name", so that is taken as well as a
  // whole address. Anything else is left for the page to finish as a link.
  function socialLink(v) {
    const t = String(v === null || v === undefined ? '' : v).trim();
    const at = /^@([A-Za-z0-9._]{1,30})$/.exec(t);
    return at ? `https://www.instagram.com/${at[1]}/` : t;
  }
  // What its button says: the name of the site it opens, when that is known.
  const SOCIAL_SITES = [['Instagram', 'instagram.com'], ['Facebook', 'facebook.com', 'fb.com', 'fb.me'], ['TikTok', 'tiktok.com'], ['YouTube', 'youtube.com', 'youtu.be'], ['X', 'x.com', 'twitter.com']];
  function socialName(url) {
    const m = /^https?:\/\/([^/?#\s]+)/i.exec(String(url || '').trim());
    if (!m) return 'Social';
    const host = m[1].replace(/^[^@]*@/, '').replace(/:\d+$/, '').toLowerCase();
    const hit = SOCIAL_SITES.find(([, ...domains]) => domains.some(d => host === d || host.endsWith('.' + d)));
    return hit ? hit[0] : 'Social';
  }

  const real = (v, max) => typeof v === 'number' && isFinite(v) && Math.abs(v) <= max;

  // { lat, lng } when it is certain, otherwise { why }.
  function locate(item, trip) {
    const addr = String(item.addr || '').trim();
    if (inHawaii(trip)) {
      const line = street(addr);
      const numbered = !!houseNumber(addr);
      const hit = HAWAII.find(p => numbered
        ? (p.streets || []).includes(line)
        : (p.names || []).includes(plain(addr.split(',')[0])))
        // A numbered address nobody has checked beats a name that looks right:
        // the name may be another branch.
        || (!numbered && HAWAII.find(p => (p.names || []).includes(plain(item.name))));
      if (hit) return { lat: hit.lat, lng: hit.lng };
    }
    if (real(item.lat, 90) && real(item.lng, 180) && (item.lat || item.lng)) {
      return item.approx ? { why: 'unsure' } : { lat: item.lat, lng: item.lng };
    }
    return { why: addr ? 'unsure' : 'none' };
  }

  // Metres between two points.
  function metres(a, b) {
    const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // Pins far apart make a map of mostly sea, so they are split into areas,
  // biggest first: here, one per island. A pin joins an area when it is within
  // 60 km of any pin already in it, or on the same island: Hilo to the far side
  // of the Big Island is further than that, and is still one drive.
  const isleOf = p => ISLANDS.find(x => p.lat > x.s && p.lat < x.n && p.lng > x.w && p.lng < x.e);
  function areas(pins) {
    const left = pins.slice(), out = [];
    while (left.length) {
      const group = [left.shift()];
      for (let i = 0; i < group.length; i++) {
        for (let j = left.length - 1; j >= 0; j--) {
          const isle = isleOf(group[i]);
          if (metres(group[i], left[j]) < 60000 || (isle && isle === isleOf(left[j]))) group.push(left.splice(j, 1)[0]);
        }
      }
      const isle = isleOf(group[0]) && group.every(p => isleOf(p) === isleOf(group[0])) ? isleOf(group[0]) : null;
      out.push({ name: isle ? isle.name : `Near ${group[0].name}`, pins: group });
    }
    return out.sort((a, b) => b.pins.length - a.pins.length);
  }

  const api = { locate, areas, isleOf, metres, plain, street, houseNumber, inHawaii, links, menuFound, hoursLines, socialLink, socialName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BeachPlaces = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
