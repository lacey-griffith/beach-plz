// Local ideas for a new trip: book stores, farmers markets, metaphysical and
// herb shops, coffee, roasters and coffee farms, breweries, distilleries,
// museums and art, near the town typed in as the trip's location.
//
// Where they come from: OpenStreetMap, which is free, needs no key, and lets
// a trip keep what it finds as long as OpenStreetMap is credited. It has no
// review scores and does not know which places are popular.
//
// What leaves the phone, once per town:
//   1. the town as it was typed ("Asheville, NC") to nominatim.openstreetmap.org,
//      the look-up the planner already uses, to find where it is;
//   2. the middle of that town to overpass.private.coffee, for the places near
//      it. That service is open to any project. The main Overpass server
//      (overpass-api.de) is for people editing the map, so it is not used, and
//      Nominatim's rules do not allow asking it for every place in an area.
// Never where anyone is staying. Anything that reads like a street address is
// not sent at all, even when it was typed into the location box.
//
// Both are run by volunteers. Each town is one request, one at a time, never
// repeated by itself after a failure (see `mayTry`).
//
// Loaded by the planner with a plain <script>, and by tools/localideas.test.mjs.
(function (root) {
  'use strict';

  const TOWN_URL = 'https://nominatim.openstreetmap.org/search';
  const PLACES_URL = 'https://overpass.private.coffee/api/interpreter';
  const MAX_TOWNS = 4;

  // Anyone can edit the map, and these names end up in the page and in the
  // trip everybody shares, so nothing that could be read as markup gets in.
  function clean(v, max) {
    return String(v === undefined || v === null ? '' : v)
      .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
      .replace(/[<>`\\{}]/g, '').replace(/"/g, '\u201d').replace(/'/g, '\u2019')
      .replace(/&(?=[a-z#])/gi, ' and ').replace(/\s+/g, ' ').trim().slice(0, max || 80).trim();
  }
  function link(v) {
    let u = String(v || '').split(';')[0].trim();
    if (u && !/^[a-z][a-z0-9+.-]*:/i.test(u)) u = `https://${u}`;
    return u.length <= 300 && /^https?:\/\/[^\s"'<>`\\]+\.[^\s"'<>`\\]+$/i.test(u) ? u : '';
  }
  const plain = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f\u2018\u2019\u02bb'`]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  // ── The towns ────────────────────────────────────────────────────────
  const isStreet = s => /^\s*#?\d+[a-z]?(-\d+)?\s+[a-z]/i.test(s) || /\b(unit|apt|apartment|suite|condo)s?\s*#?\s*\d/i.test(s);
  // "Kona & Hilo, HI" is two stops, and Kona is in HI too.
  function split(text, joiners) {
    let parts = String(text || '').split(joiners).map(s => s.trim().replace(/^,|,$/g, '').trim()).filter(Boolean);
    // "Asheville, NC, Nashville, TN"
    if (parts.length === 1 && (parts[0].match(/,\s*[A-Z]{2}(?=\s*(,|$))/g) || []).length > 1)
      parts = parts[0].split(/(?<=,\s*[A-Z]{2})\s*,\s*/).map(s => s.trim()).filter(Boolean);
    const last = parts[parts.length - 1] || '', region = last.includes(',') ? last.slice(last.indexOf(',')) : '';
    return parts.map(p => (region && !p.includes(',') ? p + region : p));
  }
  const ALWAYS = /\s*(?:[;\/|+\n\u2192]|->|\bthen\b)\s*/i;      // never part of one town's name
  const MAYBE = /\s*(?:&|\band\b|\bto\b)\s*/i;                   // "Turks and Caicos" is one place
  const nearKey = text => plain(text);

  const TOWN = ['city', 'town', 'village', 'hamlet', 'suburb', 'neighbourhood', 'quarter', 'borough', 'city_district', 'district', 'municipality', 'locality', 'postcode'];
  const AREA_MAX = 45000;   // an island or park this small is still one place to look around
  function metres(aLat, aLng, bLat, bLng) {
    const r = Math.PI / 180, dLat = (bLat - aLat) * r, dLng = (bLng - aLng) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLng / 2) ** 2;
    return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  // { town } to look around in, { big } for somewhere too large to, or null.
  function readTown(hit) {
    if (!hit) return null;
    const lat = Number(hit.lat), lng = Number(hit.lon), box = (hit.boundingbox || []).map(Number);
    if (!isFinite(lat) || !isFinite(lng)) return null;
    const a = hit.address || {}, name = clean(hit.name || String(hit.display_name || '').split(',')[0], 60);
    if (!name) return null;
    const type = String(hit.addresstype || hit.type || '');
    const across = box.length === 4 && box.every(isFinite) ? metres(box[0], box[2], box[1], box[3]) : Infinity;
    const area = ['place', 'boundary', 'natural', 'leisure'].includes(hit.class || hit.category);
    if (!TOWN.includes(type) && !(area && across <= AREA_MAX)) return { big: name };
    const wider = clean(a.state && plain(a.state) !== plain(name) ? a.state : a.country, 60);
    return { town: { name, wider: plain(wider) === plain(name) ? '' : wider, lat, lng } };
  }

  // ── The kinds ────────────────────────────────────────────────────────
  // `ask` goes to the map, with how far out to look: a coffee shop has to be
  // close, a coffee farm is worth the drive. `slots` is a half-hour count.
  // Only plain [key=value] questions: anything looser makes the map read every
  // object for miles, and it then gives no answer at all.
  const each = (key, values, rest, km) => values.map(v => [`[${key}=${v}]${rest}`, km]);
  const ODD = '[name~"crystal|metaphysic|apothecar|mystic|witch|tarot|occult|botanica",i]', GROWN = '[name~"coffee",i]';
  const KINDS = [
    { key: 'books', label: 'Book store', type: 'other', slots: 2, ask: [['[shop=books]', 15]] },
    { key: 'coffee', label: 'Coffee shop', type: 'food', slots: 2, ask: [['[amenity=cafe][website]', 8], ['[amenity=cafe][opening_hours]', 8], ['[shop=coffee]', 8]] },
    { key: 'market', label: 'Market', type: 'food', slots: 3, ask: [['[amenity=marketplace]', 25], ['[shop=farm]', 25]] },
    { key: 'magic', label: 'Metaphysical shop', type: 'other', slots: 2,
      // Few are marked as what they are, so their names are looked at too.
      ask: [...each('shop', ['esoteric', 'new_age', 'psychic', 'herbalist'], '', 25), ...each('shop', ['gift', 'jewelry', 'variety_store', 'health_food', 'nutrition_supplements', 'cosmetics', 'yes'], ODD, 25)] },
    { key: 'museum', label: 'Museum', type: 'other', slots: 4, ask: [['[tourism=museum]', 20]] },
    { key: 'roaster', label: 'Coffee roaster', type: 'food', slots: 2,
      ask: [['[craft=coffee_roaster]', 30], ['[shop=coffee]', 20], ...each('landuse', ['orchard', 'farmland', 'farmyard'], GROWN, 40), ['[tourism=attraction]' + GROWN, 40]] },
    { key: 'beer', label: 'Brewery', type: 'bar', slots: 3, ask: [['[craft=brewery]', 20], ['[microbrewery=yes]', 20]] },
    { key: 'art', label: 'Art', type: 'other', slots: 2, ask: [['[tourism=gallery]', 15], ['[shop=art]', 15], ['[amenity=arts_centre]', 15]] },
    { key: 'spirits', label: 'Distillery', type: 'bar', slots: 3, ask: [['[craft=distillery]', 35]] },
  ];
  // `brand` marks a chain. Closed and private places are left out in pick().
  const SKIP = '[name][!brand]';
  const BOX = (town, km) => {   // a square is far quicker for the map to look in than a circle
    const up = km / 111, over = km / (111 * Math.max(0.2, Math.cos(town.lat * Math.PI / 180)));
    return [town.lat - up, town.lng - over, town.lat + up, town.lng + over].map(n => n.toFixed(3)).join(',');
  };
  const FAR = {};
  KINDS.forEach(k => { FAR[k.key] = Math.max(...k.ask.map(a => a[1])); });
  function query(town) {
    const lines = KINDS.map(k => `(${k.ask.map(([f, km]) => `nwr${f}${SKIP}(${BOX(town, km)});`).join('')});out tags center 150;`);
    return `[out:json][timeout:25];${lines.join('')}`;
  }

  const CHAIN = /\b(starbucks|dunkin|peet'?s|caribou coffee|tim hortons|costa coffee|barnes|books a million|half price books|panera|krispy kreme|mcdonald'?s|einstein bros|hobby lobby|michaels|total wine|whole foods|walmart|target|costco|scooter'?s coffee|dutch bros|7 ?brew|black rifle|bj'?s (restaurant|brewhouse)|gordon biersch|rock bottom)\b/i;
  const WEED = /hemp|cbd|cannabis|dispensary|farmacy|kratom|vape|smoke/i;   // often marked as herb shops
  const NOT_COFFEE = /gelato|ice ?cream|kava|\bboba\b|bubble tea|\btea\b|juice|smoothie|board ?game/i;
  function kindOf(t) {
    const name = String(t.name || '');
    if (t.shop === 'books') return 'books';
    if (t.amenity === 'marketplace' || t.shop === 'farm') return 'market';
    if (/^(esoteric|new_age|psychic|herbalist)$/.test(t.shop || '')) return WEED.test(name) ? null : 'magic';
    if (t.craft === 'distillery') return 'spirits';
    if (t.craft === 'brewery' || t.microbrewery === 'yes') return 'beer';
    if (t.craft === 'coffee_roaster' || /coffee.*(farm|plantation|estate|mill)|kona coffee/i.test(name)
      || ((t.shop === 'coffee' || t.amenity === 'cafe') && /roast/i.test(name))) return 'roaster';
    if (t.tourism === 'museum') return 'museum';
    if (t.tourism === 'gallery' || t.shop === 'art' || t.amenity === 'arts_centre') return 'art';
    // Ice cream, tea and kava bars are marked as cafes too.
    if (t.shop === 'coffee' || (t.amenity === 'cafe' && !NOT_COFFEE.test(name) && (/coffee/i.test(t.cuisine || '') || !/tea|ice_cream|kava|juice/i.test(t.cuisine || '')))) return 'coffee';
    if (t.shop && !WEED.test(name) && /crystal|metaphysic|apothecar|mystic|witch|tarot|occult|botanica/i.test(name)) return 'magic';
    return null;
  }
  function labelOf(key, t) {
    const name = String(t.name || '');
    if (key === 'market') return /farm/i.test(name) || t.shop === 'farm' ? (t.shop === 'farm' ? 'Farm stand' : 'Farmers market') : 'Market';
    if (key === 'magic') return t.shop === 'herbalist' || /apothecar/i.test(name) ? 'Herb shop' : 'Metaphysical shop';
    if (key === 'roaster') return /farm|plantation|estate|mill/i.test(name) ? 'Coffee farm' : 'Coffee roaster';
    if (key === 'art') return t.amenity === 'arts_centre' ? 'Arts center' : t.shop === 'art' ? 'Art shop' : 'Art gallery';
    return KINDS.find(k => k.key === key).label;
  }
  // "Mo-Fr 08:00-17:00; Su off" as people write it.
  function hours(v) {
    const s = String(v || '').trim();
    if (!s || s.length > 90) return '';
    if (/^24\/7$/.test(s)) return 'always open';
    const day = { Mo: 'Mon', Tu: 'Tue', We: 'Wed', Th: 'Thu', Fr: 'Fri', Sa: 'Sat', Su: 'Sun', PH: 'holidays' };
    return clean(s.replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b/g, d => day[d]).replace(/\boff\b/g, 'closed')
      .replace(/\b(\d{1,2}):(\d{2})\b/g, (_, h, m) => { const n = Number(h) % 24; return `${n % 12 || 12}${m === '00' ? '' : ':' + m}${n < 12 ? 'am' : 'pm'}`; })
      .replace(/\s*;\s*/g, ', ').replace(/,(?=\S)/g, ', '), 140);
  }

  const stem = name => plain(String(name).split(/\s[-\u2013]\s/)[0]);
  // The best few of each kind. The map has no scores, so "best" is the places
  // somebody has written most about (a site, hours, an address) and the nearer
  // ones. A name that turns up three times is a chain, whatever its tags say.
  function pick(elements, town, each) {
    const seen = new Set(), found = [], times = {};
    (Array.isArray(elements) ? elements : []).forEach(e => {
      const t = (e && e.tags) || {}, at = e && (e.center || e), id = e && `osm-${String(e.type || '')[0]}${e.id}`;
      const name = clean(t.name), key = kindOf(t);
      if (!key || !name || !/^osm-[nwr]\d+$/.test(id) || seen.has(id)) return;
      seen.add(id);
      times[plain(name)] = (times[plain(name)] || 0) + 1;
      if (!isFinite(at.lat) || !isFinite(at.lon) || CHAIN.test(name.replace(/\u2019/g, "'"))) return;
      if (/^(closed|off)$/i.test(t.opening_hours || '') || t.end_date) return;
      if (t['brand:wikidata'] || (t.disused && t.disused !== 'no') || /^(private|no)$/.test(t.access || '')) return;
      const km = metres(town.lat, town.lng, at.lat, at.lon) / 1000;
      if (km > FAR[key]) return;
      const url = link(t.website || t['contact:website'] || t.url), open = hours(t.opening_hours);
      const street = t['addr:street'] && t['addr:housenumber'] ? clean(`${String(t['addr:housenumber']).split(';')[0]} ${String(t['addr:street']).split(';')[0]}`, 90) : '';
      const score = (url ? 3 : 0) + (open ? 2 : 0) + (street ? 1 : 0) + (t.wikidata || t.wikipedia ? 2 : 0)
        + (key === 'market' && /farm/i.test(name) ? 2 : 0) + (key === 'coffee' && (/coffee/i.test(t.cuisine || '') || /coffee|espresso|java/i.test(name)) ? 2 : 0)
        + (key === 'magic' && /^(esoteric|new_age|herbalist)$/.test(t.shop || '') ? 2 : 0) - km * 0.15;
      found.push({ id, key, name, lat: at.lat, lng: at.lon, url, open, score, km,
        label: labelOf(key, t), addr: `${street || name}, ${clean(t['addr:city'], 60) || town.name}${town.wider ? `, ${town.wider}` : ''}` });
    });
    const out = {};
    found.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1)).forEach(p => {
      const list = out[p.key] || (out[p.key] = []);
      if (list.length >= each || times[plain(p.name)] > 2) return;
      // One place is often drawn twice, as a dot and as a building, or in
      // parts: "Town Market - Food" and "Town Market - Crafts".
      if (Object.values(out).some(l => l.some(q => stem(q.name) === stem(p.name)))) return;
      list.push(p);
    });
    return out;
  }

  // As ideas for the trip, one of each kind first, so the short list on a
  // phone is not five book stores.
  function toActs(town, byKind) {
    const out = [];
    for (let i = 0; ; i++) {
      const row = KINDS.map(k => (byKind[k.key] || [])[i]).filter(Boolean);
      if (!row.length) return out;
      row.forEach(p => {
        const k = KINDS.find(x => x.key === p.key);
        const act = { id: p.id, e: '', name: p.name, type: k.type, dur: k.slots, cost: 0, cl: [],
          n: `${p.label} in or near ${town.name}.${p.open ? ` Hours listed: ${p.open}.` : ''} Check it's open before you go.`.replace(/'/g, '\u2019'),
          isCustom: true, addr: p.addr, lat: p.lat, lng: p.lng, local: p.label, near: town.name };
        if (p.url) act.url = p.url;
        out.push(act);
      });
    }
  }

  // ── Asking ───────────────────────────────────────────────────────────
  async function ask(url, opts, ms, get) {
    const stop = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = stop && setTimeout(() => stop.abort(), ms);
    try {
      const r = await get(url, Object.assign({}, opts, stop ? { signal: stop.signal } : {}));
      if (!r.ok) throw Object.assign(new Error(`answer ${r.status}`), { status: r.status });
      return await r.json();
    } finally { clearTimeout(timer); }
  }
  const wait = ms => new Promise(done => setTimeout(done, ms));

  // { acts, towns } when it worked; { ask: why, name } when a person has to
  // say which town; { busy: true } when a service did not answer.
  // `opts`: { fetch, wait, private: text => true for the family's own address }
  async function find(text, opts) {
    const o = opts || {}, get = o.fetch || ((u, x) => fetch(u, x)), pause = o.wait || wait;
    const no = s => isStreet(s) || !!(o.private && o.private(s));
    let asked = 0;
    const lookUp = async q => {
      if (asked++) await pause(1100);   // one a second is the most Nominatim allows
      const hits = await ask(`${TOWN_URL}?format=json&limit=1&addressdetails=1&q=${encodeURIComponent(q)}`, { headers: { 'Accept-Language': 'en' } }, 15000, get);
      return readTown(Array.isArray(hits) ? hits[0] : null);
    };
    try {
      if (!plain(text)) return { ask: 'none' };
      let parts = split(text, ALWAYS);
      if (no(text) || parts.some(no)) return { ask: 'street' };
      const towns = [];
      for (const part of parts.slice(0, MAX_TOWNS)) {
        const two = split(part, MAYBE);
        let hit = await lookUp(part);
        // One name with "and" in it, or two stops? It is one when the map
        // knows a place whose own name holds both halves.
        const whole = hit && plain(hit.big || hit.town.name);
        if (two.length > 1 && !(whole && two.every(x => whole.includes(plain(x.split(',')[0]))))) {
          for (const x of two) {
            const h = await lookUp(x);
            if (!h) return { ask: 'lost', name: clean(x, 60) };
            if (h.big) return { ask: 'big', name: h.big };
            towns.push(h.town);
          }
          continue;
        }
        if (!hit) return { ask: 'lost', name: clean(part, 60) };
        if (hit.big) return { ask: 'big', name: hit.big };
        towns.push(hit.town);
      }
      // Two stops a few streets apart would only find the same places twice.
      const apart = towns.filter((t, i) => !towns.slice(0, i).some(x => metres(x.lat, x.lng, t.lat, t.lng) < 3000)).slice(0, MAX_TOWNS);
      const each = apart.length > 2 ? 1 : apart.length > 1 ? 2 : 3, lists = [];
      for (const t of apart) {
        // Asked in the address, as that is what got through when this was tried
        // on real towns. "Too busy, wait 10 seconds" is common and passes, so it
        // is asked once more after twice that, as a form, which the service may
        // hand to another machine. Being told to stop (429) is not asked again.
        const data = `data=${encodeURIComponent(query(t))}`;
        const got = await ask(`${PLACES_URL}?${data}`, {}, 45000, get).catch(async e => {
          if (e.status !== 504) throw e;
          await pause(20000);
          return ask(PLACES_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: data }, 45000, get);
        });
        // A server that gave up half way still answers "200", with a remark.
        if (!got || !Array.isArray(got.elements) || /error|timed out/i.test(got.remark || '')) return { busy: true };
        lists.push(toActs(t, pick(got.elements, t, each)));
      }
      const acts = [], ids = new Set();
      for (let i = 0; lists.some(l => i < l.length); i++) lists.forEach(l => { const a = l[i]; if (a && !ids.has(a.id)) { ids.add(a.id); acts.push(a); } });
      return { acts, towns: apart.map(t => t.name) };
    } catch (e) { return { busy: true }; }
  }

  // After a failure: by itself not for an hour, and by hand not for a minute.
  // Asking again straight away is what gets a phone shut out for half a day.
  function mayTry(failedAt, byHand, now) {
    return !failedAt || (now || Date.now()) - failedAt >= (byHand ? 60000 : 3600000);
  }

  const api = { find, mayTry, nearKey, split, isStreet, readTown, query, pick, toActs, hours, clean, link, kindOf, KINDS, ALWAYS, MAYBE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BeachLocal = api;
})(typeof window !== 'undefined' ? window : globalThis);
