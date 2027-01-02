// When a place is open, for the map's day route (assets/tripmap.js).
//
// The first of these that says anything about the day wins:
//   typed  somebody on the trip filled in the hours on the map
//   known  the list below
//   found  the place's own website, if somebody had the app look it up
// Closed days set on the idea itself always count. Anything else is "not
// known", and the app says that instead of guessing.
//
// The list is public businesses only, read on Dec 31, 2026 and Jan 1, 2027 from each
// place's own website. `about` marks one that is less certain: no hours on its own site but
// two listings that agree, or two of its own pages that differ, in which case the
// hours here are the ones both allow. Times are 24-hour. A day that is left out
// is not known. `on` is what a place has posted for one date.
//
// Loaded by the planner with a plain <script> after places.js, and by
// tools/hours.test.mjs under node.
(function (root) {
  'use strict';
  const P = root.BeachPlaces || (typeof require === 'function' ? require('./places.js') : null);
  const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const DAY = 24 * 60;

  const KEAAU = 'Mon 07:00-19:30; Tue-Wed 07:00-13:00; Thu-Sun 07:00-19:30';

  // [names, hours, { at: street when the name alone is not enough, about, on }]
  const KNOWN = [
    // Oahu
    [["KCC Farmers' Market"], 'Mon-Fri closed; Sat 07:30-11:00; Sun closed'],
    [["Leonard's Bakery"], 'Mon-Sun 05:30-19:00', { at: '933 kapahulu ave', on: { '2026-12-31': '05:30-17:00', '2027-01-01': '09:00-17:00' } }],
    [['Kona Coffee Purveyors'], 'Mon-Sun 07:00-16:00', { about: true }],
    [['Maui Brewing Co. Waikiki', 'Maui Brewing Company Waikiki'], 'Mon-Sun 11:00-23:00'],
    [['Waikiki Brewing Company'], 'Mon-Thu 10:30-23:00; Fri 10:30-24:00; Sat 09:00-24:00; Sun 10:30-23:00', { at: '1945 kalakaua ave' }],
    [['Liliha Bakery', 'Liliha Bakery, Waikiki'], 'Mon-Sun 07:00-22:00', { at: '2330 kalakaua ave' }],
    [['Skull-Face Books & Vinyl'], 'Mon closed; Tue-Thu 11:00-18:00; Fri-Sat 11:00-22:00; Sun closed', { about: true }],
    [['Plantoem Cafe', 'Plantoem'], 'Mon-Fri 10:00-17:00; Sat 10:00-18:00; Sun 10:00-17:00', { about: true }],
    [['Hawaii Cat Cafe'], 'Mon-Fri 10:00-19:00; Sat 10:00-20:00; Sun 10:00-17:00', { at: '415 kapahulu ave' }],
    [['Restaurant 604'], 'Mon-Thu 10:30-22:00; Fri 10:30-23:00; Sat 07:00-23:00; Sun 07:00-22:00', { about: true }],
    [['Matsumoto Shave Ice'], 'Mon-Sun 10:00-18:00', { on: { '2027-01-01': 'closed' } }],
    [["The Bird's Nest - Craft Coffee", "The Bird's Nest Coffee"], 'Mon-Wed 07:00-15:00; Fri-Sun 07:00-15:00', { about: true }],
    [['Kalapawai Cafe & Deli', 'Kalapawai Cafe'], 'Mon-Thu 07:00-20:30; Fri-Sat 07:00-21:00; Sun 07:00-20:30', { at: '711 kamokila blvd' }],
    [['Toe Beans & Dreams Adoption Cafe', 'Toe Beans & Dreams'], 'Mon closed; Tue-Thu 09:00-18:00; Fri-Sat 09:00-20:00; Sun 09:00-18:00'],
    [['Bookends'], 'Mon-Sat 09:00-20:00; Sun 09:00-17:00', { at: '600 kailua rd 126' }],
    [['Native Books at Arts & Letters', 'Native Books'], 'Tue-Sat 09:30-17:30; Sun 11:00-16:00'],
    [['Byodo-In Temple'], 'Mon-Sun 08:30-16:30', { on: { '2026-12-31': '08:30-12:00', '2027-01-01': '10:00-16:00' } }],
    [['Polynesian Cultural Center'], 'Mon-Tue 12:00-21:00; Wed closed; Thu-Sat 12:00-21:00; Sun closed', { on: { '2027-01-01': 'closed' } }],
    [['Pearl Harbor', 'Pearl Harbor (USS Arizona Memorial)', 'USS Arizona Memorial', 'Pearl Harbor National Memorial'], 'Mon-Sun 07:00-17:00', { on: { '2027-01-01': 'closed' } }],
    // Big Island
    [['Big Island Coffee Roasters'], 'Mon-Sun 06:30-17:00', { at: '76 kalanianaole st', about: true }],
    [['Perfect Harmony Boutique & Tea Room', 'Perfect Harmony'], 'Mon-Sat 10:30-17:30; Sun closed', { about: true }],
    [['Hilo Coffee Corner'], 'Mon-Wed 06:00-16:00; Thu-Fri 07:00-12:00; Sat-Sun 09:00-14:00', { about: true }],
    [['Hilo Farmers Market', "Hilo Farmer's Market"], 'Mon-Sun 07:00-15:00', { about: true }],
    [['Rainbow Falls', 'Rainbow Falls, Hilo'], 'Mon-Sun 07:00-17:30'],
    [['Puʻuloa Petroglyphs', 'Puʻu Loa Petroglyphs'], 'Mon-Sun 00:00-24:00', { always: true }],   // inside the national park
    [['Countryside Cafe Keaʻau', 'Countryside Cafe - Keaʻau'], KEAAU],
    [['Countryside Cafe'], KEAAU, { at: '16-586 old volcano rd' }],   // not the one in Waiʻanae
    [['Wild Crafted Hawaii', 'Wild Crafted'], 'Wed 07:00-13:30; Sat 07:00-13:30', { about: true }],   // its stall at Hilo Farmers Market
    [["Ken's House of Pancakes"], 'Mon-Sun 06:00-21:00'],
    [['The Booch Bar'], 'Mon-Thu 08:00-21:00; Fri-Sat 08:00-22:00; Sun 08:00-20:00'],
    [['Basically Books'], 'Mon-Sat 10:00-17:00; Sun closed'],
    [['Hilo Burger Joint'], 'Mon-Sun 11:00-22:00'],
    [['Hilo Pizza Company'], 'Mon-Sun 11:00-21:00'],
    [['Coco Cantina'], 'Mon-Thu 11:00-20:00; Fri-Sat 11:00-20:30; Sun closed'],
    [['Moms Hilo'], 'Mon closed; Tue-Sat 16:30-20:30; Sun closed'],
    [['Puna Chocolate Company', 'Puna Chocolate Company & Cafe'], 'Mon-Sat 07:00-22:00; Sun 08:00-22:00'],
    [['Sweet Cane Cafe'], 'Mon-Sun 09:00-16:00', { at: '48 kamana st' }],
    [["K's Drive-In"], 'Mon-Sun 06:30-20:30'],
    [['Hawaiian Style Cafe'], 'Mon 08:00-13:30; Tue-Thu 08:00-13:30, 17:00-20:00; Fri-Sat 07:00-13:30, 17:00-20:30; Sun 07:00-13:30', { at: '681 manono st' }],
    [['ʻAkaka Falls State Park', 'ʻAkaka Falls'], 'Mon-Sun 08:30-17:00'],
    [['Volcano National Park', 'Hawaiʻi Volcanoes National Park'], 'Mon-Sun 00:00-24:00', { always: true }],   // the park itself, holidays too
  ];

  // Beaches, lookouts and the like with nothing to open. They get no hours, and
  // nobody is told to check them. One with a gate that shuts is not here.
  const OUTDOORS = new Set(['Lanikai Beach', 'Lanikai', 'Kailua Beach', 'Kailua Beach Park', 'Waimea Bay', 'Waimea Bay Beach Park', 'Sunset Beach', "Shark's Cove", 'Makapuʻu Beach', 'Makapuʻu Beach Park',
    'Makapuʻu Lookout', 'Halona Blowhole', 'Halona Blowhole Lookout', 'Diamond Head tide pools', 'Diamond Head Beach Park', 'Electric Beach', 'Lāʻie Point', 'Haleiwa', 'Haleiwa Town', 'Liliʻuokalani Gardens',
    'Punaluʻu Black Sand Beach', 'Punaluʻu Black Sand Beach Park', 'Punaluʻu Beach', 'Punaluʻu Beach Park'].map(P.plain));

  // ── Reading hours ────────────────────────────────────────────────────────
  // A week is seven lists of [opens, closes] in minutes, Monday first: [] is
  // closed, null is not known. Past midnight runs on past 24:00.
  const blank = () => WEEK.map(() => null);
  const dayNo = d => WEEK.indexOf(String(d || '').replace(/^.*[/#]/, '').trim().slice(0, 3).toLowerCase());
  const two = d => WEEK.findIndex(w => w.slice(0, 2) === String(d || '').trim().slice(0, 2).toLowerCase());
  function clock(t) {
    const m = /^T?(\d{1,2}):(\d{2})/.exec(String(t || '').trim());
    return m && +m[1] <= 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null;
  }
  function span(a, b) {
    const from = clock(a), to = clock(b);
    if (from === null || to === null) return null;
    return [from, to > from ? to : to + DAY];
  }
  const run = (a, b) => Array.from({ length: (b - a + 7) % 7 + 1 }, (_, i) => (a + i) % 7);
  function times(s) {
    if (/^closed$/i.test(s.trim())) return [];
    return s.split(',').map(x => span(...x.split('-')));
  }
  function week(text) {
    const out = blank();
    text.split(';').forEach(part => {
      const m = /^\s*([A-Za-z]{3})(?:-([A-Za-z]{3}))?\s+(.+)$/.exec(part);
      run(dayNo(m[1]), dayNo(m[2] || m[1])).forEach(d => { out[d] = times(m[3]); });
    });
    return out;
  }
  // What a website says about itself, in either of the two ways they write it:
  // "Mo-Fr 08:00-17:00", or a list with days, opens and closes. Null when any
  // of it can't be read, rather than half a week that looks whole.
  function fromSite(found) {
    const out = blank(), list = [].concat(found || []);
    let any = false;
    for (const x of list) {
      let days, t;
      if (typeof x === 'string') {
        const m = /^([a-z, -]+?)\s+(\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2})$/i.exec(x.trim());
        if (!m) return null;
        days = m[1].split(',').flatMap(p => { const [a, b] = p.split('-').map(two); return b === undefined ? [a] : a < 0 || b < 0 ? [-1] : run(a, b); });
        t = span(...m[2].split('-'));
      } else if (x && typeof x === 'object') {
        if (x.validFrom || x.validThrough) continue;   // a holiday, or a season
        days = [].concat(x.dayOfWeek || []).map(d => dayNo((d && d['@id']) || d));
        t = !x.opens && !x.closes ? [] : /^T?00:00/.test(x.opens || '') && /^T?00:00/.test(x.closes || '') ? [] : span(x.opens, x.closes);
      } else return null;
      if (!t || !days.length || days.includes(-1)) return null;
      days.forEach(d => { out[d] = out[d] || []; if (t.length) out[d].push(t); });
      any = true;
    }
    if (!any) return null;
    // A day nobody mentions is a day it does not open.
    return out.map(d => (d || []).sort((a, b) => a[0] - b[0]));
  }
  const typedOk = t => !!t && typeof t === 'object' && clock(t.open) !== null && clock(t.close) !== null;
  function fromTyped(t) {
    const shut = Array.isArray(t.closed) ? t.closed : [];
    return WEEK.map(d => (shut.includes(d) ? [] : [span(t.open, t.close)]));
  }

  const BY = new Map();
  KNOWN.forEach(([names, text, x = {}]) => names.forEach(n => BY.set(P.plain(n), { week: week(text), ...x })));
  function known(place, trip) {
    if (!P.inHawaii(trip)) return null;
    const hit = BY.get(P.plain(place.name)), line = P.street(place.addr);
    return hit && (!hit.at || line === hit.at || line.startsWith(hit.at + ' ')) ? hit : null;
  }

  // Days when a place that is usually open may well not be.
  function holiday(iso) {
    const [y, m, d] = iso.split('-').map(Number), md = m * 100 + d;
    if (md === 101) return "New Year's Day";
    if (md === 704) return 'July 4th';
    if (md === 1225) return 'Christmas Day';
    if (m === 11 && new Date(Date.UTC(y, 10, d)).getUTCDay() === 4 && d > 21 && d < 29) return 'Thanksgiving';
    return '';
  }

  // One place on one date: { open, about, holiday, from }.
  //   open     [[from, to], ...] in minutes, [] when closed, null when not known
  //   about    true when it is worth a call first
  //   holiday  the holiday it falls on, when nobody has posted hours for it
  // place: { name, addr, closed: weekday ids, typed, found }
  function on(place, iso, trip) {
    const d = (new Date(iso + 'T12:00:00Z').getUTCDay() + 6) % 7, fest = holiday(iso);
    const shut = (place.closed || []).some(c => String(c).slice(0, 3).toLowerCase() === WEEK[d]);
    if (shut) return { open: [], about: false, holiday: '', from: 'typed' };
    if (typedOk(place.typed)) return { open: fromTyped(place.typed)[d], about: false, holiday: fest, from: 'typed' };
    const k = known(place, trip);
    if (k && k.on && k.on[iso]) return { open: times(k.on[iso]), about: false, holiday: '', from: 'known' };
    if (k && k.week[d]) return { open: k.week[d], about: !!k.about, holiday: k.always ? '' : fest, from: 'known' };
    const site = k ? null : fromSite(place.found);
    if (site) return { open: site[d], about: false, holiday: fest, from: 'found' };
    return { open: null, about: false, holiday: '', from: P.inHawaii(trip) && OUTDOORS.has(P.plain(place.name)) ? 'outdoors' : '' };
  }

  // ── In words ─────────────────────────────────────────────────────────────
  function say(min) {
    const m = ((min % DAY) + DAY) % DAY, h = Math.floor(m / 60);
    if (m === 0) return 'midnight';
    return `${h % 12 || 12}${m % 60 ? `:${String(m % 60).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
  }
  function words(h, dayName) {
    if (!h || !h.open) return h && h.from === 'outdoors' ? 'Outdoors' : 'Hours not known';
    if (!h.open.length) return `Closed ${dayName || 'that day'}`;
    if (h.open.some(([a, b]) => b - a >= DAY)) return 'Open all day';
    const t = h.open.map(([a, b]) => `${say(a)} to ${say(b)}`).join(', ');
    return h.holiday ? `Usually ${t}` : h.about ? `About ${t}` : `Open ${t}`;
  }

  // The time zone the trip is in, or '' when it isn't known. A trip's record has
  // no zone of its own. Hawaii has one, and for anywhere else it is looked up
  // from a stop, once, and kept on the phone (learnZone in index.html).
  const ZONES = 'bp_zones';
  const zoneKey = trip => `${(trip || {}).id || ''} ${P.plain((trip || {}).location)}`;
  const zones = () => { try { return JSON.parse(root.localStorage.getItem(ZONES)) || {}; } catch (e) { return {}; } };
  const clockIn = zone => new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  function zoneOf(trip) {
    return P.inHawaii(trip) ? 'Pacific/Honolulu' : String(zones()[zoneKey(trip)] || '');
  }
  function keepZone(trip, zone) {
    try { clockIn(zone); root.localStorage.setItem(ZONES, JSON.stringify(Object.assign(zones(), { [zoneKey(trip)]: zone }))); return true; } catch (e) { return false; }   // not a zone this phone knows, or storage is blocked
  }
  // The date and the minute where the trip is, so somebody following along from
  // home reads the same answer as the people on it. With no zone known, it is the
  // phone's own clock.
  function nowAt(trip, date) {
    const n = date || new Date(), zone = zoneOf(trip);
    if (zone) {
      try {
        const t = Object.fromEntries(clockIn(zone).formatToParts(n).map(p => [p.type, p.value]));
        return { iso: `${t.year}-${t.month}-${t.day}`, min: Number(t.hour) * 60 + Number(t.minute) };
      } catch (e) { /* a phone without that zone: its own clock */ }
    }
    const t = new Date(n.getTime() - n.getTimezoneOffset() * 60000);
    return { iso: t.toISOString().slice(0, 10), min: t.getUTCHours() * 60 + t.getUTCMinutes() };
  }
  // Open or closed at this minute of the day `h` is for: { open, says }, or null
  // when its hours that day are not known.
  function status(h, min) {
    if (!h || !h.open) return null;
    const now = h.open.find(([a, b]) => min >= a && min < b), next = h.open.find(([a]) => a > min);
    if (now) return { open: true, says: now[1] - now[0] >= DAY ? 'Open now' : `Open now, until ${say(now[1])}` };
    if (next) return { open: false, says: `Closed now, opens at ${say(next[0])}` };
    return { open: false, says: h.open.length ? 'Closed for the day' : 'Closed today' };
  }

  const api = { on, words, status, nowAt, zoneOf, keepZone, say, week, fromSite, typedOk, clock, holiday, WEEK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BeachHours = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
