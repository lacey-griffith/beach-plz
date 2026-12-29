// Where an idea or an event is, for the map (assets/tripmap.js).
//
// Most ideas carry an address and no coordinates. Asking a look-up service on
// every phone would send the family's own list to a stranger each time, and a
// look-up that misses a house number quietly answers with a different building
// on the same road. So the public places a trip to Hawaii is likely to use are
// listed here, checked by hand against OpenStreetMap on Dec 28, 2026, and a
// place that is not certain gets no pin: it is listed under the map instead.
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
    { names: ['pearl harbor', 'pearl harbor visitor center'], lat: 21.3674843, lng: -157.9384488 },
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
    // Big Island
    { names: ['volcano national park', 'hawaii volcanoes national park', 'kilauea visitor center'], lat: 19.4295820, lng: -155.2570550 },
    { names: ['rainbow falls'], lat: 19.7194808, lng: -155.1095939 },
    { names: ['akaka falls', 'akaka falls state park'], lat: 19.8547195, lng: -155.1535558 },
  ];

  const ISLANDS = [
    { name: 'Oahu', s: 21.2, n: 21.75, w: -158.35, e: -157.6 },
    { name: 'Big Island', s: 18.85, n: 20.3, w: -156.15, e: -154.75 },
    { name: 'Maui', s: 20.5, n: 21.05, w: -156.75, e: -155.95 },
    { name: 'Kauai', s: 21.8, n: 22.3, w: -159.85, e: -159.25 },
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
  // 60 km of any pin already in it.
  function areas(pins) {
    const left = pins.slice(), out = [];
    while (left.length) {
      const group = [left.shift()];
      for (let i = 0; i < group.length; i++) {
        for (let j = left.length - 1; j >= 0; j--) {
          if (metres(group[i], left[j]) < 60000) group.push(left.splice(j, 1)[0]);
        }
      }
      const isle = ISLANDS.find(x => group.every(p => p.lat > x.s && p.lat < x.n && p.lng > x.w && p.lng < x.e));
      out.push({ name: isle ? isle.name : `Near ${group[0].name}`, pins: group });
    }
    return out.sort((a, b) => b.pins.length - a.pins.length);
  }

  const api = { locate, areas, metres, plain, street, houseNumber, inHawaii };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BeachPlaces = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
