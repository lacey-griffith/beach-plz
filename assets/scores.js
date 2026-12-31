// What review sites say about a place, for the ideas list and the map.
//
// A trip can hold scores of its own (`ratings` in its record), and those win.
// This list fills in for ideas the trip has none for, on this trip and the next
// one. Every score and count was read on the page named beside it on the date
// below. Nothing is guessed: a place with no score anybody could read is left
// out, and its card shows none.
//
// This file is public. Public places only: never where anyone is staying.
//
// A place is matched by its whole name. When the idea has a street number as
// well, that has to agree with `streets`, so one branch never shows another
// branch's score. `address: true` means the name alone is not enough: the first
// line of the idea's address has to be one of `streets`.
//
// "A via B" is site A's score as shown on site B.
(function (root) {
  'use strict';
  const P = root.BeachPlaces || (typeof require === 'function' ? require('./places.js') : null);

  const CHECKED = '2026-12-30';
  const G = 'Google via Wanderlog', T = 'Tripadvisor via Wanderlog', Y = 'Yelp via MapQuest', TA = 'Tripadvisor';

  // scores: [site, score out of 5, number of reviews]
  const HAWAII = [
    // Oahu
    { names: ['kona coffee purveyors'], streets: ['2330 kalakaua ave'], scores: [[G, 4.4, 4222], [T, 4.6, 492]] },
    { names: ['da shop', 'da shop books and curiosities'], scores: [[Y, 4.5, 47]] },
    { names: ['maui brewing co waikiki'], streets: ['2300 kalakaua ave'], scores: [[G, 4.1, 4804], [T, 3.9, 1352]] },
    { names: ['waikiki brewing company'], streets: ['1945 kalakaua ave'], address: true, scores: [[G, 4.2, 4286], [T, 4.0, 541]] },
    { names: ['restaurant 604'], streets: ['57 arizona memorial dr', '57 arizona memorial dr 108'], scores: [[Y, 4.0, 3926], ['OpenTable', 4.3, 98]] },
    { names: ['electric beach', 'kahe point', 'kahe point beach park'], scores: [[G, 4.6, 1420], [T, 4.4, 121]] },
    { names: ['pearl harbor uss arizona memorial', 'uss arizona memorial'], scores: [[G, 4.9, 4800]] },
    { names: ['kailua beach', 'kailua beach park'], scores: [[G, 4.8, 13477], [T, 4.7, 3084]] },
    { names: ['makapuu lighthouse trail', 'makapuu point lighthouse trail'], scores: [[G, 4.8, 5189], [TA, 4.6, 2710]] },
    { names: ['byodo-in temple'], scores: [[TA, 4.5, 2020], [Y, 4.5, 927]] },
    { names: ['laie point', 'laie point state wayside'], scores: [[G, 4.8, 2606], [T, 4.5, 343]] },
    { names: ['ko olina lagoon 4', 'ko olina lagoon 4 ulua lagoon', 'ulua lagoon'], scores: [[G, 4.6, 1152], [Y, 4.5, 119]] },
    { names: ['matsumoto shave ice'], streets: ['66-111 kamehameha hwy', '66-111 kamehameha hwy 605'], scores: [[G, 4.6, 7005], [T, 4.3, 2872]] },
    { names: ['leonards bakery'], streets: ['933 kapahulu ave'], address: true, scores: [[TA, 4.6, 8055], [G, 4.6, 13600]] },
    { names: ['liliha bakery waikiki'], streets: ['2330 kalakaua ave'], address: true, scores: [[TA, 4.2, 40], [Y, 4.0, 1479]] },   // International Market Place
    { names: ['kcc farmers market'], scores: [[G, 4.4, 3203], [T, 4.1, 838]] },
    { names: ['tantalus lookout', 'tantalus lookout puu ualakaa', 'puu ualakaa state wayside'], scores: [['Tripadvisor via MapQuest', 4.5, 1048], [G, 4.8, 322]] },
    { names: ['nuuanu pali lookout', 'pali lookout'], scores: [[G, 4.7, 5706], [T, 4.5, 954]] },
    { names: ['bookends'], streets: ['600 kailua rd 126', '600 kailua rd'], address: true, scores: [[Y, 4.0, 145], [TA, 4.6, 10]] },
    { names: ['kailua crystals'], scores: [[Y, 4.5, 107]] },
    { names: ['birds nest - craft coffee', 'birds nest coffee'], streets: ['66-532 kamehameha hwy'], scores: [[G, 4.8, 291], [Y, 4.5, 91]] },
    { names: ['laakea healing and apothecary'], scores: [[G, 5.0, 19]] },
    { names: ['kalapawai cafe and deli', 'kalapawai cafe'], streets: ['711 kamokila blvd'], address: true, scores: [[G, 4.4, 1759], [Y, 4.0, 1043]] },   // Kapolei
    { names: ['native books', 'native books at arts and letters'], scores: [['Touché Books', 4.9, 57], [Y, 5.0, 15]] },
    { names: ['skull-face books and vinyl'], scores: [['Touché Books', 4.8, 102]] },
    { names: ['plantoem', 'plantoem cafe'], scores: [[G, 4.7, 111], [Y, 4.5, 146]] },
    { names: ['be'], streets: ['1077 manawai st'], address: true, scores: [['Google via a Kapolei coffee list', 4.9, 26], [Y, 5.0, 38]] },
    { names: ['aloha brew', 'aloha brew coffee', 'aloha brew coffee bar'], scores: [[Y, 4.5, 135], ['Google via Restaurant Guru', 4.7, 41]] },
    { names: ['hawaii star bakery'], scores: [['Google via Restaurant Guru', 4.7, 9], [Y, 4.5, 9]] },
    { names: ['oni onoz', 'oni onoz restaurant and bakery'], streets: ['87-1650 farrington hwy'], scores: [[G, 4.9, 66]] },
    { names: ['toe beans and dreams', 'toe beans and dreams adoption cafe'], streets: ['98-199 kamehameha hwy', '98-199 kamehameha hwy e8'], scores: [[G, 4.8, 104], [Y, 4.5, 63]] },
    { names: ['hawaii cat cafe'], streets: ['415 kapahulu ave'], scores: [[G, 4.7, 757], [Y, 4.0, 247]] },
    { names: ['cat cafe moff'], streets: ['international market pl', '2330 kalakaua ave'], address: true, scores: [[Y, 3.5, 69]] },   // not Ala Moana or Pearlridge
    // Big Island
    { names: ['richardson ocean park', 'richardson beach park', 'snorkeling at richardson ocean park'], scores: [[G, 4.7, 3203], [T, 4.4, 613]] },
    { names: ['rainbow falls', 'rainbow falls hilo'], scores: [[G, 4.5, 1748], [T, 4.2, 4016]] },
    { names: ['akaka falls', 'akaka falls state park'], scores: [[G, 4.6, 8785], [T, 4.5, 6459]] },
    { names: ['liliuokalani gardens'], scores: [[G, 4.7, 3841], [T, 4.4, 1223]] },
    { names: ['basically books'], scores: [[G, 4.6, 232], [Y, 4.5, 31]] },
    { names: ['big island coffee roasters'], streets: ['76 kalanianaole st'], address: true, scores: [['Google via Spinach', 4.6, 412], [Y, 4.5, 87]] },   // Hilo, not the farm
    { names: ['perfect harmony', 'perfect harmony boutique and tea room'], streets: ['276 keawe st'], scores: [[G, 4.6, 60], [Y, 4.5, 12]] },
  ];

  // The same shape a trip's own `ratings` entry has, or null.
  function find(item, trip) {
    if (!item || !P.inHawaii(trip)) return null;
    const name = P.plain(item.name);
    const hit = name && HAWAII.find(p => p.names.includes(name));
    if (!hit) return null;
    const agrees = hit.streets && hit.streets.includes(P.street(item.addr));
    if (hit.address && !agrees) return null;
    if (P.houseNumber(item.addr) && hit.streets && !agrees) return null;
    return { checked: CHECKED, sites: hit.scores.map(([site, score, count]) => ({ site, score, outOf: 5, count })) };
  }

  const api = { find };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BeachScores = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
