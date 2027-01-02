// The map: every idea and every planned event that has a place, in one view,
// with a list of them in a panel over the lower part. Opened from the map
// button in Ideas.
//
// The panel has three positions on a phone: low (mostly map), half (both; the
// list is what is in view, and follows the map) and up (the whole list). On a
// wide or sideways screen it is a column beside the map instead. A pin and its
// row carry the same number, and numbers run from each place to the nearest
// one not yet counted, so neighbours sit together in the list.
//
// Picking a day shows that day alone, as a drive from where the family is staying
// (or the airport they land at) and back. It follows the day's own order, unless
// another one is faster or gets to a place before it closes, and then it shows
// that one (assets/dayroute.js works it out, assets/hours.js knows the hours).
// Nothing in the plan moves until someone taps to save the order, and a day shown
// in its own order instead stays that way on this phone until the day changes.
//
// The planner hands over plain data (BeachMap.setup, at the end of index.html)
// and this file only reads it. What it can change, it changes through the
// planner: where the stay is marked (host.placeStay), which day an idea is on
// (host.addToDay), adding an outdoor place nobody had yet (host.addPlace), whether the person using it has starred it (host.star), a
// day's order (host.reorder), which stops are locked (host.keep) and when a place
// is open (host.setHours).
//
// What leaves the phone: the background is pictures from OpenStreetMap, so its
// server sees the phone's internet address, this site's address, and which part
// of the world is on screen. Names, dates, people, notes and addresses are
// drawn on the phone and never sent. Nothing is asked for until the map opens.
// Outdoor places near a day (assets/nature.js) come from a list in the app, so
// offering them sends nothing either.
// Opening a day also asks a route server about that day's stops: see the top of
// assets/dayroute.js for what it is and is not sent.
//
// Where the family is staying has its own marker. Its address is never looked
// up: someone on the trip moves the map until the house is under the marker, or
// uses their own phone's location while they are there.
//
// Leaflet 1.9.4 (assets/vendor) is loaded on first open, so the planner itself
// is no slower for having a map.
(function () {
  'use strict';
  const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const LEAFLET = { js: 'assets/vendor/leaflet-1.9.4.js', css: 'assets/vendor/leaflet-1.9.4.css' };
  const CREDIT = 'Routes: <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener">OSRM, FOSSGIS</a> · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Fix the map</a>';
  const PIN = 44;            // a thumb's width
  const APART = 42;          // closer than this on screen, pins cover each other
  const P = window.BeachPlaces, R = window.BeachRoute, H = window.BeachHours, N = window.BeachNature;

  let host = null;           // { items, trip, flights, directions, openEvent }
  let root, els, map, layer, lines, tiles, opener = null;
  let show = 'all', picked = null, crowd = null, leftOpen = false, fitted = false;
  let stays = [], placing = null, finding = false, findNote = '';   // placing: the stay being marked
  let adding = null;         // { id, day }: the idea being put on a day
  let items = [], drawn = '', listed = '', tilesFailed = false;
  let pos = 'half', cover = 0;   // the panel's position, and how much of the map it hides
  // The day being looked at, or null for the whole trip.
  let day = null, today = null;  // its id, and what the planner says is on it
  let every = [];                // the whole trip's items, while the day's are on the map
  let route = null;              // BeachRoute.plan for it
  let ports = [];                // the airports it starts or ends at
  let trying = false;            // looking at the suggested order, not the day's own
  let locking = null;            // the stop whose lock is being set
  let timing = null;             // { id, open, close, closed }: hours being filled in
  let view = 'all', clumps = []; // what of the day the map was last fitted to, and its stops that stand close together
  let arrows, pointed = '';      // which way the road goes
  let nearby = false, near = []; // ideas close to the day's stops
  let wild = false, wilds = [], without = [], sort = 'any';   // outdoor places close to them, what was left out, and the kind picked
  let asked = '', asking = 0, busy = false, trouble = false, lined = '', credited = false;

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;   // names are people's own words, never markup
    if (tag === 'button') n.type = 'button';
    return n;
  };
  const isPlanned = it => it.on.length > 0;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const still = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function whenLine(o) { return `${o.day}, ${o.date}${o.time ? ` at ${o.time}` : ''}${o.done ? ' · Done' : ''}`; }

  // Beside the map, not over it (the same rule is in tripmap.css).
  const WIDE = '(min-width: 768px), (orientation: landscape) and (max-height: 500px)';
  const wide = () => !!(window.matchMedia && window.matchMedia(WIDE).matches);

  // ── What is on the map, and what is not ──────────────────────────────
  function places() {
    const trip = host.trip(), ok = v => typeof v === 'number' && isFinite(v);
    const all = host.items().map(it => {
      const at = P.locate(it, trip);
      return Object.assign({}, it, at, { pinned: at.lat !== undefined });
    });
    // A saved spot thousands of miles from everything else is a bad look-up.
    const pins = all.filter(x => x.pinned);
    if (pins.length > 2) {
      const mid = k => pins.map(x => x[k]).sort((a, b) => a - b)[Math.floor(pins.length / 2)];
      const centre = { lat: mid('lat'), lng: mid('lng') };
      pins.forEach(x => { if (P.metres(centre, x) > 1500000) { x.pinned = false; x.why = 'unsure'; } });
    }
    return { items: all, stays: host.stays().map(x => Object.assign({}, x, { stay: true, on: [], pinned: ok(x.lat) && ok(x.lng) })) };
  }
  function read() {
    ({ items, stays } = places());
    if (placing && !stays.some(x => x.id === placing)) { placing = null; pos = 'half'; }
    if (day) readDay(); else number();
  }

  // ── One day ──────────────────────────────────────────────────────────
  const marked = (all = stays) => all.filter(x => x.pinned);
  // Gives each stop of a day its place on the map.
  function pinStops(d, all, homes) {
    const byAct = new Map(all.map(x => [x.id, x])), seen = new Set();
    d.stops.forEach(s => {
      const it = byAct.get(s.act);
      s.key = `${s.act}@${s.ref}`;   // ref: its half hour, or its id when it has no time
      s.id = seen.has(s.act) ? s.key : s.act;   // the same place twice in a day
      seen.add(s.act);
      s.it = it;
      // Anything at the house is as private as the house.
      s.spot = it && it.pinned ? { lat: it.lat, lng: it.lng, priv: !!it.atStay || marked(homes).some(h => P.metres(h, it) < 150) } : null;
      // Nobody drives back to a stop that is done: it keeps its pin, ticked, and
      // the route passes it over like a stop with no pin.
      s.at = s.done ? null : s.spot;
    });
  }
  const dayFor = (d, homes) => ({ stops: d.stops, flights: d.flights, homes: marked(homes).map(h => ({ lat: h.lat, lng: h.lng, priv: true })), dayStart: d.dayStart, now: d.now });
  function readDay() {
    today = host.day(day);
    ports = [];
    if (!today) { day = route = null; trying = false; number(); return; }
    every = items;
    pinStops(today, every, stays);
    think();
    listDay();
    want();
  }
  function think() {
    route = R.plan(dayFor(today, stays), R.known());
    if (today.past) route.better = null;
    // With only rough times, the best order would change again as the roads came
    // in, so nothing is suggested before they do.
    const sure = trouble || route.parts.every(x => R.knows(ends(x)));
    if (!sure) route.better = null;
    // The day's own order is what opens. Another one shows only when asked for.
    trying = trying && !!route.better;
  }
  const ends = x => [x.start, ...x.stops.map(s => s.at), x.end].filter(Boolean);
  // Each part of the day in the order on screen: as planned, or the other one.
  const orders = () => (trying ? route.better.order : route.parts.map(x => x.stops));
  // `was`: its number in the day's own order, for the stops that changed places.
  function inOrder() {
    if (!trying) return today.stops.map(s => Object.assign({}, s, { was: 0 }));
    const moved = new Set(route.better.places.map(x => x.key));
    return route.better.all.map(s => Object.assign({}, s, { pos: s.slot === null ? s.pos : today.dayStart + s.slot * 30, was: moved.has(s.key) && s.at ? numberOf(s) : 0 }));
  }
  const numberOf = s => today.stops.filter(x => x.at).findIndex(x => x.key === s.key) + 1;
  // The day's pins take the place of the trip's, numbered in the order driven.
  function listDay() {
    let n = 0;
    listPorts();
    items = inOrder().filter(s => s.at).map(s => Object.assign({}, s.it, {
      id: s.id, act: s.act, n: ++n, stop: s,
      on: s.it.on.filter(o => o.dayId === day && o.slot === s.ref),
    }));
    const pins = items.slice();
    const ticked = inOrder().filter(s => s.done && s.spot).map((s, i) => Object.assign({}, s.it, {
      id: s.id, act: s.act, n: 500 + i, tag: '✓', ticked: true, stop: s,
      on: s.it.on.filter(o => o.dayId === day && o.slot === s.ref),
    }));
    items = items.concat(ticked);
    near = !pins.length ? [] : every.filter(x => x.pinned && !isPlanned(x))
      .map(x => [Math.min(...pins.map(s => P.metres(s, x))), x]).filter(x => x[0] < 3000)
      .sort((a, b) => a[0] - b[0]).map(([, x], i) => Object.assign({}, x, { n: 1000 + i, tag: '+' }));
    findClumps();
    listWild(pins.concat(ticked));
    if (nearby) items = items.concat(near);
    if (wild) items = items.concat(ofSort());
    // An idea that is open on its card stays, even with the others put away.
    if (picked && !items.some(x => x.id === picked)) { const x = near.find(v => v.id === picked); if (x) items.push(x); }
  }
  // Outdoors, near what is public on the day: never near the house.
  function listWild(stops) {
    const from = stops.filter(x => !x.stop.spot.priv), found = N ? N.near(from, every) : { spots: [], out: [] };
    wilds = found.spots.map((x, i) => ({ id: x.id, n: 2000 + i, tag: 'N', nature: x, pinned: true, on: [], name: x.name, lat: x.lat, lng: x.lng, addr: N.toAct(x).addr }));
    without = found.out;
    if (!wilds.length) wild = false;
    if (sort !== 'any' && !wilds.some(x => x.nature.kind === sort)) sort = 'any';
  }
  const ofSort = () => wilds.filter(x => sort === 'any' || x.nature.kind === sort);
  function pickDay(id) {
    day = id;
    picked = crowd = placing = adding = locking = timing = null;
    trying = nearby = wild = trouble = false;
    sort = 'any';
    asked = '';
    if (pos === 'up') pos = 'half';
    read();
    els.body.scrollTop = 0;
    firstView();
    draw(true);
    fitDay();
  }
  function tryOther(on) {
    trying = on;
    wild = false;
    picked = crowd = locking = null;
    if (pos === 'up') pos = 'half';
    listDay();
    els.body.scrollTop = 0;
    draw(true);
    want();
  }
  function useOther() {
    const of = m => today.stops.find(s => s.key === m.key);
    const places = route.better.places.map(m => ({ act: of(m).act, id: of(m).ref, from: m.from, to: m.to }));
    locking = null;
    host.reorder(day, places);   // it says what happened, and offers to undo it
    read();
    els.body.scrollTop = 0;
    draw(true);
  }

  // The airports this day's driving starts or ends at, once each. `says` is what
  // happens there, in the order it happens.
  function listPorts() {
    const at = new Map();
    const put = (p, tag, says) => {
      if (!p || !p.code) return;
      if (!at.has(p.code)) at.set(p.code, { id: `port-${p.code}`, port: true, pinned: true, on: [], code: p.code, name: p.name, lat: p.lat, lng: p.lng, tags: [], says: [] });
      const x = at.get(p.code);
      x.tags.push(tag);
      x.says.push(says);
    };
    route.parts.forEach((x, i) => {
      put(x.start, i ? 'Land' : 'Start', x.landed && x.landed.lands);
      put(x.end, 'Fly out', x.leaves && x.leaves.takesOff);
    });
    ports = [...at.values()];
  }
  // Where the family is staying, when a part of the day sets off from there or ends there.
  const stayAt = p => (p && !p.code && !p.been ? stays.find(x => x.pinned && x.lat === p.lat && x.lng === p.lng) : null);
  const startsAt = it => !!day && !!route && route.parts.some(x => stayAt(x.start) === it);
  const portName = x => x.tags.join(' and ').replace(/ (Fly|Land)/g, s => s.toLowerCase());

  // Asks for what is not on the phone yet: the minutes between the day's stops,
  // then the line for the order on screen. The day is already drawn by then,
  // with rough times, so a slow answer or none leaves something to look at.
  function want() {
    const parts = route.parts;
    const key = JSON.stringify([day, orders().map((o, i) => [parts[i].start, o.map(s => s.at), parts[i].end])]);
    if (key === asked) return;
    asked = key;
    const turn = ++asking, still = () => turn === asking && !!day && isOpen();
    const again = () => { think(); listDay(); draw(true); };
    busy = true; trouble = false;
    (async () => {
      try {
        for (const x of parts) await R.learn(ends(x), still);
        if (!still()) return;
        const before = JSON.stringify(orders().map(o => o.map(s => s.key)));
        again();
        if (JSON.stringify(orders().map(o => o.map(s => s.key))) !== before) { asked = ''; want(); return; }
        const list = orders();
        for (let i = 0; i < route.parts.length; i++) for (const run of R.runs(route.parts[i], list[i])) if (run.road) await R.trace(run.ps, still);
      } catch (e) {
        if (still()) trouble = true;
      }
      if (!still()) return;
      busy = false;
      again();
    })();
  }

  // The road, in the trip's own colour; dashes where it is only a rough line.
  function drawLines() {
    const L = window.L;
    const list = day && route ? route.parts.flatMap((x, i) => R.runs(x, orders()[i]).map(run => ({ run, road: run.road ? R.drawn(run.ps) : null }))) : [];
    const sig = JSON.stringify([!!day, list]);
    if (sig === lined) return;
    lined = sig;
    lines.clearLayers();
    if (!!day !== credited) { credited = !!day; map.attributionControl[credited ? 'addAttribution' : 'removeAttribution'](CREDIT); }
    const put = (at, cls, weight, dash) => L.polyline(at, { className: cls, weight, dashArray: dash || null, interactive: false, lineCap: dash ? 'butt' : 'round', lineJoin: 'round' }).addTo(lines);
    list.forEach(x => {
      const at = x.road || x.run.ps.map(p => [p.lat, p.lng]);
      put(at, 'tline edge', 9);
      put(at, 'tline', 5, x.road ? null : '10 7');
    });
  }
  // Arrows along the road, so the way round can be followed without the list. Each
  // is a little to the right of it, like a car: where a road is driven both ways,
  // one row goes up and the other comes back.
  function drawArrows() {
    const L = window.L, paths = !day || !route ? [] : route.parts.flatMap((x, i) => R.runs(x, orders()[i]).map(run => (run.road && R.drawn(run.ps)) || run.ps.map(p => [p.lat, p.lng])));
    const sig = JSON.stringify([lined, map.getBounds().toBBoxString(), map.getZoom()]);
    if (sig === pointed) return;
    pointed = sig;
    arrows.clearLayers();
    const size = map.getSize(), pins = shown().concat(always()).map(x => map.latLngToContainerPoint([x.lat, x.lng])), put = [];
    paths.forEach(path => {
      const px = path.map(p => map.latLngToContainerPoint(p));
      let next = 46;
      for (let i = 1; i < px.length; i++) {
        const a = px[i - 1], b = px[i], long = a.distanceTo(b);
        if (long > 1e5) continue;
        for (; next <= long; next += 92) {
          const right = 6 / long, at = L.point(a.x + (b.x - a.x) * next / long - (b.y - a.y) * right, a.y + (b.y - a.y) * next / long + (b.x - a.x) * right);
          if (at.x < 0 || at.y < 0 || at.x > size.x || at.y > size.y || put.length > 60) continue;
          if (pins.some(p => p.distanceTo(at) < 26) || put.some(p => p.distanceTo(at) < 30)) continue;
          put.push(at);
          const turn = Math.round(Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI);
          const m = L.marker(map.containerPointToLatLng(at), { interactive: false, keyboard: false, zIndexOffset: -5000, icon: L.divIcon({ className: 'tarrow', iconSize: [18, 18], iconAnchor: [9, 9], html: `<svg viewBox="0 0 18 18"><path d="M4 2.500L15.500 9L4 15.500L6.500 9z"/></svg>` }) }).addTo(arrows);
          m.getElement().setAttribute('aria-hidden', 'true');
          m.getElement().firstChild.style.transform = `rotate(${turn}deg)`;
        }
        next -= long;
      }
    });
  }
  // ── A day with a stop far from the rest ──────────────────────────────
  // Fitted to all of it, the stops in town would sit in one pile. So the ones
  // that stand close together get a button of their own, and the day opens on
  // them when they are most of it. "Close" is measured against the whole day:
  // near enough to touch when all of it is on a phone's screen.
  function findClumps() {
    clumps = [];
    if (!day) return;
    P.areas(items.filter(x => x.pinned && x.stop)).forEach(({ pins }) => {
      const span = Math.max(...pins.map(a => Math.max(...pins.map(b => P.metres(a, b))))), left = pins.slice(), out = [];
      if (span < 15000) return;
      while (left.length) {
        const g = [left.shift()];
        for (let i = 0; i < g.length; i++) for (let j = left.length - 1; j >= 0; j--) if (P.metres(g[i], left[j]) < span / 7) g.push(...left.splice(j, 1));
        out.push(g);
      }
      // One that is ticked off is part of how far the day goes, and has no number
      // to be named by.
      if (out.length > 1) out.map(g => g.filter(x => !x.ticked)).filter(g => g.length > 1).forEach(g => clumps.push(g.sort((a, b) => a.n - b.n)));
    });
    clumps.sort((a, b) => b.length - a.length);
  }
  const keyOf = g => g.map(x => x.id).sort().join(' ');
  // 1, 3, 4, 5 reads "1, 3 to 5".
  function spell(ns) {
    const out = [];
    ns.slice().sort((a, b) => a - b).forEach(n => { const r = out[out.length - 1]; if (r && n === r[1] + 1) r[1] = n; else out.push([n, n]); });
    return out.map(([a, b]) => (a === b ? a : b === a + 1 ? `${a}, ${b}` : `${a} to ${b}`)).join(', ');
  }
  // What a day opens on.
  function firstView() {
    const stops = items.filter(x => x.pinned && x.stop && !x.ticked).length;
    view = clumps.length && clumps[0].length > stops / 2 ? keyOf(clumps[0]) : 'all';
  }
  function fitDay() {
    const g = clumps.find(x => keyOf(x) === view);
    if (!g) { view = 'all'; fit(); return; }
    // A start or an airport in town belongs in the picture, one across the island doesn't.
    fit(g, 12000);
  }
  const byId = id => items.find(x => x.id === id) || stays.find(x => x.id === id) || airports().find(x => x.id === id);
  const homes = () => stays.filter(x => x.pinned && x.id !== placing);
  const airports = () => (day ? ports : []);
  const always = () => homes().concat(airports());   // on the map whatever else is, and never folded into a bubble
  // From the northernmost pin, always on to the nearest one left, island by island.
  function number() {
    let n = 0;
    P.areas(items.filter(x => x.pinned)).forEach(a => {
      const left = a.pins.slice().sort((x, y) => y.lat - x.lat || (x.id < y.id ? -1 : 1));
      let at = left.shift();
      while (at) {
        at.n = ++n;
        if (!left.length) break;
        const next = left.reduce((best, x) => (P.metres(at, x) < P.metres(at, best) ? x : best));
        left.splice(left.indexOf(next), 1);
        at = next;
      }
    });
  }
  const wanted = x => !!day || show === 'all' || (show === 'planned') === isPlanned(x);
  const shown = () => items.filter(x => x.pinned && wanted(x)).sort((a, b) => a.n - b.n);
  const unpinned = () => (day ? [] : items.filter(x => !x.pinned && wanted(x)));

  // ── The page ─────────────────────────────────────────────────────────
  const WILD = {
    beach: '<svg class="wild" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 15c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/></svg>',
    trail: '<svg class="wild" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3L6 11h3l-4 6h14l-4-6h3zM12 17v4"/></svg>',
    look: '<svg class="wild" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.500 12C5 7.500 8.300 5.500 12 5.500s7 2 9.500 6.500c-2.500 4.500-5.800 6.500-9.500 6.500S5 16.500 2.500 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"/></svg>',
    falls: '<svg class="wild" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c4 5 6 7.800 6 11a6 6 0 0 1-12 0c0-3.200 2-6 6-11z"/></svg>',
  };
  const HOUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2L2.8 11h2.7v9h5v-5.6h3V20h5v-9h2.7z"/></svg>';
  function build() {
    root = el('div', 'tmap');
    root.id = 'mapView';
    root.style.display = 'none';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'mapTitle');

    const bar = el('div', 'tmap-bar');
    const title = el('h2', '', 'Map');
    title.id = 'mapTitle';
    const shut = el('button', 'tmap-x', '✕');
    shut.setAttribute('aria-label', 'Close the map');
    shut.addEventListener('click', close);
    const jump = el('div', 'tmap-jump');
    bar.append(title, jump, shut);

    const pick = el('div', 'tmap-pick');
    pick.setAttribute('role', 'group');
    pick.setAttribute('aria-label', 'What to show');
    const tabs = [['all', 'All'], ['planned', 'Planned'], ['ideas', 'Ideas']].map(([key, label]) => {
      const b = el('button', `tmap-tab ${key}`);
      b.dataset.show = key;
      b.innerHTML = '<i aria-hidden="true"></i><span></span>';
      b.dataset.label = label;
      b.addEventListener('click', () => { show = key; if (placing) pos = 'half'; picked = crowd = placing = null; draw(true); fit(); els.body.scrollTop = 0; });
      return b;
    });
    pick.append(...tabs);

    const dates = el('div', 'tmap-days tmap-dates');
    dates.setAttribute('role', 'group');
    dates.setAttribute('aria-label', 'Which day to show');

    const stage = el('div', 'tmap-stage');
    const note = el('div', 'tmap-note');
    note.setAttribute('role', 'status');
    note.hidden = true;
    const box = el('div', 'tmap-box');
    const sheet = el('section', 'tmap-sheet'), head = el('div', 'tmap-head'), body = el('div', 'tmap-body');
    sheet.setAttribute('aria-label', 'List of places');
    sheet.append(head, body);
    // Marks the middle of the open part of the map while a stay is being placed.
    const aim = el('div', 'tmap-aim');
    aim.setAttribute('aria-hidden', 'true');
    aim.innerHTML = `<span class="tpin stay">${HOUSE}</span>`;
    aim.hidden = true;
    const by = el('button', 'tmap-near');
    by.innerHTML = '<i aria-hidden="true"></i><span></span>';
    by.hidden = true;
    by.addEventListener('click', () => { nearby = !nearby; picked = crowd = null; read(); draw(true); });
    const out = el('button', 'tmap-near tmap-wild');
    out.innerHTML = WILD.trail;
    out.appendChild(el('span'));
    out.hidden = true;
    out.addEventListener('click', () => {
      wild = !wild; sort = 'any'; picked = crowd = null;
      if (pos === 'up') pos = 'half';
      read();
      els.body.scrollTop = 0;
      draw(true);
      if (wild) fit(shown()); else fitDay();
    });
    stage.append(box, aim, out, by, note, sheet);
    root.append(bar, dates, pick, stage);
    document.body.appendChild(root);
    els = { shut, tabs, jump, dates, pick, by, out, stage, box, aim, note, sheet, head, body };
    dragging(head);
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && isOpen()) close();
      if (e.key === 'Tab' && isOpen()) keepFocus(e);
    });
    window.addEventListener('resize', () => {
      if (!isOpen()) return;
      place();
      if (map) map.invalidateSize();
      listed = '';
      drawList();
    });
  }
  function keepFocus(e) {
    const stops = [...root.querySelectorAll('button, a[href], [tabindex="0"]')].filter(n => n.offsetParent !== null);
    if (!stops.length) return;
    const first = stops[0], last = stops[stops.length - 1];
    if (!root.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  let loading = null;
  function loadLeaflet() {
    if (window.L && window.L.map) return Promise.resolve();
    if (loading) return loading;
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = LEAFLET.css;
    // Ahead of the page's own styles, which set the map's fonts and buttons.
    document.head.insertBefore(css, document.head.firstChild);
    const styled = new Promise(done => { css.onload = css.onerror = done; });
    loading = new Promise((done, failed) => {
      const s = document.createElement('script');
      s.src = LEAFLET.js;
      s.onload = done;
      s.onerror = () => { s.remove(); css.remove(); failed(new Error('map code')); };
      document.head.appendChild(s);
    }).then(() => styled);
    loading.catch(() => { loading = null; });   // so opening it again tries again
    return loading;
  }

  function startMap() {
    const L = window.L;
    const calm = still();
    map = L.map(els.box, { zoomControl: false, minZoom: 3, maxZoom: 19, zoomSnap: 0.5, zoomAnimation: !calm, fadeAnimation: !calm, markerZoomAnimation: !calm, inertia: !calm });
    L.control.zoom({ position: 'bottomleft' }).addTo(map);
    map.attributionControl.setPrefix(false);
    tiles = L.tileLayer(TILES, {
      maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    }).addTo(map);
    // No signal: the pins are still right, so say so rather than look broken.
    let ok = 0, bad = 0;
    tiles.on('loading', () => { ok = bad = 0; });
    tiles.on('tileload', () => { ok++; if (tilesFailed) { tilesFailed = false; say(); } });
    tiles.on('tileerror', () => { bad++; if (!ok && bad > 2 && !tilesFailed) { tilesFailed = true; say(); } });
    lines = L.layerGroup().addTo(map);
    arrows = L.layerGroup().addTo(map);
    map.on('dragstart', () => { if (day && view) { view = ''; drawJump(); } });
    layer = L.layerGroup().addTo(map);
    map.on('click', () => { if (picked || crowd) unpick(); });
  }

  function say() {
    const n = shown().length;
    const text = tilesFailed ? 'The background needs signal. Pins are in the right place.'
      : n ? '' : day ? 'Nothing on this day has a place yet.' : show === 'all' ? 'Nothing here has a place yet.' : show === 'planned' ? 'No planned events with a place yet.' : 'No ideas with a place yet.';
    els.note.textContent = text;
    els.note.hidden = !text;
  }

  // ── Drawing ──────────────────────────────────────────────────────────
  // Pins that would sit on top of each other at this zoom become one bubble
  // with a count. Tapping it zooms in until they come apart.
  // An outdoor place never joins a stop's bubble, which would hide the stop's
  // number. It waits for a closer look, and is in the list all the while.
  function group(pins) {
    const out = [];
    pins.forEach(pin => {
      const at = map.project([pin.lat, pin.lng]);
      const g = out.find(x => x.at.distanceTo(at) < APART);
      if (pin.nature && pin.id !== picked && g && !g.pins[0].nature) return;
      if (pin.nature && pin.id === picked) { out.push({ at, pins: [pin] }); return; }
      if (g) g.pins.push(pin); else out.push({ at, pins: [pin] });
    });
    return out;
  }
  // A planned pin is a filled teardrop, an idea a white circle.
  function pinHtml(it) {
    if (it.stay) return `<span class="tpin stay">${HOUSE}</span>`;
    if (it.port) return `<span class="tpin port">${PLANE}</span>`;
    if (it.nature) {
      const WILD_ONE = WILD[it.nature.kind];
      return `<span class="tpin nature${it.nature.first ? ' first' : ''}">${WILD_ONE}</span>`;
    }
    const kind = isPlanned(it) ? `planned${it.on.every(o => o.done) ? ' done' : ''}` : 'idea';
    return `<span class="tpin ${kind}"><i>${escHtml(it.tag || it.n)}</i></span>`;
  }
  function pinLabel(it) {
    if (it.stay) return `${it.name}. Where you're staying${startsAt(it) ? ', and where the day starts' : ''}`;
    if (it.port) return `${it.name}. ${portName(it)}. ${it.says.join('. ')}`;
    if (it.ticked) return `${it.name}. Done, so the route passes it`;
    if (it.nature) return `${it.name}. ${N.KINDS[it.nature.kind].one}, not on the trip yet${it.nature.first ? '. Check first' : ''}`;
    if (it.tag) return `${it.name}. Idea near this day's stops`;
    return `${it.n}. ${it.name}. ${isPlanned(it) ? `Planned, ${it.on.map(whenLine).join('; ')}` : 'Idea, not on a day yet'}`;
  }

  // Names go beside their pins wherever there is room, so more of them show the
  // closer you zoom. One that would cover a pin or another name is left off;
  // it is in the list either way.
  let pen;
  function textWidth(s) {
    if (pen === undefined) {
      try { pen = document.createElement('canvas').getContext('2d'); } catch (e) { pen = null; }
    }
    if (!pen) return s.length * 7;
    pen.font = `800 12px ${getComputedStyle(root).fontFamily}`;
    return pen.measureText(s).width;
  }
  function twoLines(s) {
    if (textWidth(s) <= 110 || !/ /.test(s)) return [s];
    let best = null;
    s.split(' ').forEach((w, i, all) => {
      if (!i) return;
      const pair = [all.slice(0, i).join(' '), all.slice(i).join(' ')], long = Math.max(...pair.map(textWidth));
      if (!best || long < best.long) best = { pair, long };
    });
    return best.pair;
  }
  function names(groups) {
    const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const mid = g => map.latLngToContainerPoint(g.spot);
    const width = map.getSize().x, taken = groups.map(g => {
      const c = mid(g), up = g.one && isPlanned(g.one) ? PIN / 2 : 0;
      return { x: c.x - 18, y: c.y - 18 - up, w: 36, h: 36 };
    });
    groups.filter(g => g.one).sort((a, b) => (b.one.id === picked) - (a.one.id === picked) || (b.one.stay || b.one.port ? 1 : 0) - (a.one.stay || a.one.port ? 1 : 0) || a.one.n - b.one.n).forEach(g => {
      const lines = g.one.port ? [portName(g.one), g.one.name] : startsAt(g.one) ? ['Start', g.one.name] : twoLines(g.one.name), w = Math.ceil(Math.max(...lines.map(textWidth))) + 12, h = lines.length * 15 + 4;
      const c = mid(g), y = c.y - (isPlanned(g.one) ? PIN / 2 : 0);
      const spots = [['right', c.x + 20, y - h / 2], ['left', c.x - 20 - w, y - h / 2], ['under', c.x - w / 2, y + 21]]
        .map(([side, x, top]) => ({ side, x, y: top, w, h }))
        .filter(b => !taken.some(t => hit(t, b)));
      if (!spots.length) return;
      const best = spots.find(b => b.x >= 0 && b.x + b.w <= width) || spots[0];
      taken.push(best);
      g.name = { side: best.side, lines };
    });
  }

  // On a day, the numbers in a bubble, when they are short enough to be read.
  function nums(g) {
    const text = day && g.pins.every(x => !x.tag) ? spell(g.pins.map(x => x.n)) : '';
    return text.length < 8 ? text : '';
  }
  function draw(force) {
    drawDates(); drawNear();
    if (!map) { drawTabs(); drawJump(); drawList(); return; }
    drawLines(); drawArrows();
    const L = window.L, pins = shown();
    if (picked && !(byId(picked) || {}).pinned) picked = null;
    if (crowd && !crowd.every(id => pins.some(x => x.id === id))) crowd = null;
    // Redrawing under a finger would drop the tap, so only when something changed.
    const sig = JSON.stringify([map.getZoom(), show, picked, day, always(), pins.map(x => [x.id, x.n, x.name, x.lat, x.lng, x.on])]);
    if (force || sig !== drawn) {
      drawn = sig;
      const had = document.activeElement && els.box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      layer.clearLayers();
      const groups = group(pins).concat(always().map(x => ({ pins: [x] })));
      groups.forEach(g => {
        g.one = g.pins.length === 1 ? g.pins[0] : null;
        g.spot = ['lat', 'lng'].map(k => g.pins.reduce((n, x) => n + x[k], 0) / g.pins.length);
      });
      names(groups);
      groups.forEach(g => {
        const one = g.one;
        const on = g.pins.some(x => x.id === picked);
        const planned = g.pins.filter(isPlanned).length;
        const mix = g.pins.every(x => x.nature) ? 'nature' : !planned ? 'ideas' : planned === g.pins.length ? 'planned' : 'both';
        const teardrop = one && isPlanned(one);
        const m = L.marker(g.spot, {
          keyboard: true, riseOnHover: true, zIndexOffset: on ? 1000 : day && !one ? 600 : one && (one.stay || one.port) ? 500 : 0,
          icon: L.divIcon({
            className: `tpin-wrap${on ? ' on' : ''}`,
            iconSize: [PIN, PIN], iconAnchor: [PIN / 2, teardrop ? PIN : PIN / 2],
            // On a day the numbers are the order, so a bubble says which they are.
            html: one ? pinHtml(one) : nums(g)
              ? `<span class="tpin many ${mix} nums"><i>${escHtml(nums(g))}</i></span>`
              : `<span class="tpin many ${mix}"><i>${g.pins.length}<small>${day && g.pins.every(x => x.stop) ? 'stops' : 'spots'}</small></i></span>`,
          }),
        });
        const act = () => (one ? choose(one.id) : openGroup(g.pins));
        m.on('click', act);
        m.addTo(layer);
        const node = m.getElement();
        if (g.name) {
          const tag = el('span', `tpin-name ${g.name.side}`);
          tag.setAttribute('aria-hidden', 'true');   // the pin's own label says it
          g.name.lines.forEach(t => tag.appendChild(el('span', '', t)));
          node.appendChild(tag);
        }
        node.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } });
        node.dataset.key = g.pins.map(x => x.id).join(' ');
        node.setAttribute('aria-label', one ? pinLabel(one)
          : `${g.pins.length} places close together: ${g.pins.map(x => x.name).join(', ')}. Zoom in.`);
        if (had && had === node.dataset.key) node.focus({ preventScroll: true });
      });
    }
    drawTabs(); drawJump(); drawList(); say();
  }

  let dated = '';
  function drawDates() {
    els.pick.hidden = !!day;
    const days = host.days(), sig = JSON.stringify([days, day]);
    if (sig === dated) return;
    dated = sig;
    const had = els.dates.contains(document.activeElement);
    els.dates.textContent = '';
    [{ id: null, name: 'Whole', date: 'trip' }].concat(days).forEach(d => {
      const b = el('button');
      b.append(el('b', '', d.name), el('span', '', d.date));
      b.dataset.day = d.id || '';
      b.setAttribute('aria-pressed', String(d.id === day));
      b.addEventListener('click', () => { if (d.id !== day) pickDay(d.id); });
      els.dates.appendChild(b);
    });
    const on = els.dates.querySelector('[aria-pressed="true"]');
    if (on) {
      els.dates.scrollLeft = on.offsetLeft - els.dates.offsetLeft - (els.dates.clientWidth - on.offsetWidth) / 2;
      if (had) on.focus({ preventScroll: true });
    }
  }
  function drawNear() {
    els.by.hidden = !day || !near.length || !!placing || trying;
    els.by.setAttribute('aria-pressed', String(nearby));
    els.by.querySelector('span').textContent = `${plural(near.length, 'idea', 'ideas')} nearby`;
    els.out.hidden = !day || !wilds.length || !!placing || trying;
    els.out.setAttribute('aria-pressed', String(wild));
    els.out.querySelector('span').textContent = `Nature ${wilds.length}`;
    els.out.setAttribute('aria-label', `Nature: ${plural(wilds.length, 'outdoor place', 'outdoor places')} near this day`);
  }
  function drawTabs() {
    const pins = items.filter(x => x.pinned), n = { all: pins.length, planned: pins.filter(isPlanned).length };
    n.ideas = n.all - n.planned;
    els.tabs.forEach(b => {
      b.querySelector('span').textContent = `${b.dataset.label} ${n[b.dataset.show]}`;
      b.setAttribute('aria-pressed', String(b.dataset.show === show));
    });
  }
  function drawJump() {
    const parts = P.areas(shown());
    els.jump.textContent = '';
    if (day && clumps.length && !placing) {
      els.jump.hidden = false;
      const had = els.jump.contains(document.activeElement);
      const put = (text, key, label) => {
        const b = el('button', '', text);
        b.dataset.view = key;
        b.setAttribute('aria-pressed', String(view === key));
        if (label) b.setAttribute('aria-label', label);
        b.addEventListener('click', () => {
          view = key; picked = crowd = null;
          if (pos === 'up') pos = 'half';
          draw(true); fitDay();
          const again = [...els.jump.children].find(x => x.dataset.view === key);
          if (again) again.focus({ preventScroll: true });
        });
        els.jump.append(b);
      };
      if (parts.length < 2) put('Whole day', 'all');
      clumps.forEach(g => { const n = spell(g.map(x => x.n)); put(n.length < 12 ? `Stops ${n}` : `${g.length} close stops`, keyOf(g), `Zoom to stops ${n}`); });
      if (parts.length < 2) return;
    }
    els.jump.hidden = parts.length < 2;
    if (parts.length < 2) return;
    parts.forEach(a => {
      const b = el('button', '', `${a.name} · ${a.pins.length}`);
      b.addEventListener('click', () => { picked = crowd = null; if (placing) { fit(a.pins); return; } if (pos === 'up') pos = 'half'; draw(true); fit(a.pins); });
      els.jump.appendChild(b);
    });
  }

  // ── The panel ────────────────────────────────────────────────────────
  const ORDER = ['low', 'half', 'up'];
  const inView = (all = shown()) => {
    if (!map) return all;
    const size = map.getSize();
    return all.filter(x => {
      const p = map.latLngToContainerPoint([x.lat, x.lng]);
      return p.x >= 0 && p.x <= size.x && p.y >= 0 && p.y <= size.y - cover;
    });
  };
  function heightOf(which) {
    const all = els.stage.clientHeight;
    if (which === 'up') return Math.max(0, all - 8);
    if (which === 'half') return Math.round(all * 0.46);
    // Low still shows the whole of what was tapped, but not its neighbours.
    const card = els.body.querySelector('.tmap-card');
    return Math.min(Math.round(all * 0.7), els.head.offsetHeight + (card ? card.offsetHeight : 0));
  }
  function place(px) {
    if (wide()) { cover = 0; els.sheet.style.height = ''; els.stage.style.setProperty('--cover', '0px'); }
    else {
      const h = px === undefined ? heightOf(pos) : px;
      if (px === undefined) cover = h;
      els.sheet.style.height = `${h}px`;
      els.sheet.dataset.pos = pos;
      els.stage.style.setProperty('--cover', `${Math.min(h, Math.round(els.stage.clientHeight * 0.7))}px`);
    }
  }
  function setPos(to) {
    pos = to;
    place();
    listed = '';
    drawList();
  }
  // Only the panel's top strip drags it: the list under it scrolls, and the map
  // is a separate layer, so a finger on one never moves the other.
  function dragging(head) {
    let from = null, moved = false;
    head.addEventListener('pointerdown', e => {
      moved = false;
      if (wide() || placing || e.button > 0 || from) return;
      from = { id: e.pointerId, y: e.clientY, h: els.sheet.offsetHeight, last: e.clientY, at: e.timeStamp, speed: 0 };
    });
    head.addEventListener('pointermove', e => {
      if (!from || e.pointerId !== from.id) return;
      if (!moved) {
        if (Math.abs(e.clientY - from.y) < 6) return;
        moved = true;
        els.sheet.classList.add('drag');
        try { head.setPointerCapture(e.pointerId); } catch (err) { /* the finger has already gone */ }
      }
      const gap = Math.max(1, e.timeStamp - from.at);
      from.speed = (from.last - e.clientY) / gap;
      from.last = e.clientY; from.at = e.timeStamp;
      place(Math.max(heightOf('low'), Math.min(heightOf('up'), from.h + from.y - e.clientY)));
    });
    const end = e => {
      if (!from || e.pointerId !== from.id) return;
      const was = from;
      from = null;
      els.sheet.classList.remove('drag');
      if (!moved) return;
      setTimeout(() => { moved = false; }, 50);   // long enough to swallow the click that ends a drag
      const h = was.h + was.y - was.last, flick = e.timeStamp - was.at < 80 ? was.speed : 0;
      const near = ORDER.slice().sort((a, b) => Math.abs(heightOf(a) - h) - Math.abs(heightOf(b) - h))[0];
      const on = ORDER.filter(p => (flick > 0 ? heightOf(p) > h : heightOf(p) < h));
      setPos(Math.abs(flick) > 0.4 && on.length ? (flick > 0 ? on[0] : on[on.length - 1]) : near);
    };
    head.addEventListener('pointerup', end);
    head.addEventListener('pointercancel', end);
    // A drag that ends on a button is not a press of it.
    head.addEventListener('click', e => { if (moved) { moved = false; e.stopPropagation(); e.preventDefault(); } }, true);
    head.addEventListener('click', e => { if (!wide() && !placing && !e.target.closest('button')) setPos(pos === 'half' ? 'up' : 'half'); });
  }

  function mark(it) {
    if (it.stay) {
      const m = el('i', `tmap-mark stay${it.pinned ? '' : ' off'}`);
      m.innerHTML = HOUSE;
      m.setAttribute('aria-hidden', 'true');
      return m;
    }
    if (it.port) {
      const m = el('i', 'tmap-mark port');
      m.innerHTML = PLANE;
      m.setAttribute('aria-hidden', 'true');
      return m;
    }
    if (it.nature) {
      const m = el('i', `tmap-mark nature${it.nature.first ? ' first' : ''}`);
      m.innerHTML = WILD[it.nature.kind];
      m.setAttribute('aria-hidden', 'true');
      return m;
    }
    const m = el('i', `tmap-mark ${it.pinned ? (isPlanned(it) ? 'planned' : 'idea') : 'off'}${isPlanned(it) && it.on.every(o => o.done) ? ' done' : ''}`);
    m.appendChild(el('span', '', it.pinned ? String(it.tag || it.n) : ''));
    m.setAttribute('aria-hidden', 'true');
    return m;
  }
  function stayRow(it, far) {
    const b = el('button', 'tmap-row'), words = el('span', 'tmap-words');
    words.append(el('b', '', it.name), el('span', '', it.pinned ? 'Where you\'re staying' : 'Not on the map yet. Tap to place it'));
    b.append(mark(it), words);
    if (far !== undefined) b.appendChild(el('span', 'tmap-far', miles(far)));
    b.dataset.row = it.id;
    b.addEventListener('click', () => (it.pinned ? goTo(it.id) : startPlacing(it.id)));
    return b;
  }
  function portRow(it, says, tag, far) {
    const box = el('div', 'tmap-stoprow tmap-port'), b = el('button', 'tmap-row'), words = el('span', 'tmap-words');
    words.append(el('b', '', it.name), el('span', '', says));
    b.append(mark(it), words);
    if (far !== undefined) b.appendChild(el('span', 'tmap-far', miles(far)));
    b.dataset.row = it.id;
    b.addEventListener('click', () => goTo(it.id));
    box.append(b);
    if (far === undefined) box.append(el('span', 'tmap-tag', tag));
    return box;
  }
  function row(it, far) {
    if (it.stay) return stayRow(it, far);
    if (it.port) return portRow(it, it.says.join('. '), portName(it), far);
    const b = el(it.pinned ? 'button' : 'div', 'tmap-row'), words = el('span', 'tmap-words');
    words.appendChild(el('b', '', it.name));
    words.appendChild(el('span', '', it.nature ? [N.KINDS[it.nature.kind].one].concat(N.facts(it.nature)).join(' · ') : isPlanned(it) ? it.on.map(whenLine).join('; ') : 'Idea'));
    if (it.nature && it.nature.first) words.appendChild(el('span', 'tmap-first', 'Check first'));
    if (it.starredBy) words.appendChild(el('span', 'tmap-starred', it.starredBy));
    if (!it.pinned) words.appendChild(el('span', 'tmap-why', `Not on the map: ${WHY[it.why] || WHY.unsure}`));
    b.append(mark(it), words);
    if (far !== undefined) b.appendChild(el('span', 'tmap-far', miles(far)));
    if (it.pinned) { b.dataset.row = it.id; b.addEventListener('click', () => goTo(it.id)); }
    return b;
  }
  const WHY = { none: 'no address', unsure: 'not sure where this is' };
  const miles = m => { const n = m / 1609.344; return n < 0.1 ? 'Next door' : `${n < 10 ? n.toFixed(1) : Math.round(n)} mi`; };

  function drawList() {
    if (!els) return;
    const spot = placing && stays.find(x => x.id === placing);
    const it = !spot && picked && byId(picked), full = !wide() && pos === 'up';
    const some = full ? shown() : inView(), near0 = full ? homes() : inView(homes());
    // The map settles many times a minute; the list is rebuilt only when it would read differently.
    if (adding && (!it || adding.id !== it.id)) adding = null;
    if (timing && (!it || timing.id !== it.id)) timing = null;
    const plan = adding && host.dayPlan(adding.id, adding.day);
    const sig = JSON.stringify([day && [day, trying, busy, trouble, nearby, near.length, wild, sort, wilds.map(x => x.id), today, route, ports], picked, crowd, adding, plan, locking, timing, full, wide(), leftOpen, show, some.map(x => x.id), near0.map(x => x.id), stays, placing, finding, findNote, spot && map ? map.getZoom() >= CLOSE : 0, items, host.flights()]);
    if (sig === listed) { place(); return; }
    listed = sig;
    const had = document.activeElement, was = had && els.sheet.contains(had) ? had.dataset.row || had.dataset.act : null;
    const top = els.body.scrollTop;
    els.head.textContent = els.body.textContent = '';

    const title = el('h3');
    if (spot) title.append(mark(spot), el('span', '', stays.length > 1 ? `Mark ${spot.name}` : "Mark where you're staying"));
    else if (it) title.append(mark(it), el('span', '', it.name));
    else if (day && wild && !crowd) title.append(el('span', '', `Outdoors near ${today.name}`));
    else if (day && !crowd) {
      const n = today.stops.length, min = trying ? route.better.min : route.min;
      title.append(el('span', '', `${today.name}, ${plural(n, 'stop', 'stops')}`));
      if (min >= 1) title.append(el('small', '', `About ${lasts(min)} driving`));
      title.classList.add('tmap-day');
    }
    else title.textContent = crowd ? `${crowd.length} in the same spot` : full ? `${plural(some.length, 'place', 'places')} on the map` : `${some.length} in view`;
    const b = el('button', 'tmap-x small');
    if (spot) {
      b.textContent = '✕';
      b.dataset.act = 'shut';
      b.setAttribute('aria-label', 'Cancel');
      b.addEventListener('click', () => { placing = null; pos = 'half'; draw(true); els.shut.focus({ preventScroll: true }); });
    } else if (adding) {
      b.textContent = '✕';
      b.dataset.act = 'shut';
      b.setAttribute('aria-label', `Back to ${it.name}`);
      b.addEventListener('click', () => { stopAdding(); focusAct('add'); });
    } else if (timing) {
      b.textContent = '✕';
      b.dataset.act = 'shut';
      b.setAttribute('aria-label', `Back to ${it.name}`);
      b.addEventListener('click', () => stopTiming());
    } else if (it || crowd) {
      b.textContent = '✕';
      b.dataset.act = 'shut';
      b.setAttribute('aria-label', it ? `Close ${it.name}, back to the list` : 'Back to the list');
      b.addEventListener('click', () => { const id = picked; unpick(); (els.body.querySelector(`[data-row="${CSS.escape(id || '')}"]`) || els.shut).focus({ preventScroll: true }); });
    } else {
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${full ? 'M6 9l6 6 6-6' : 'M6 15l6-6 6 6'}"/></svg>`;
      b.dataset.act = 'size';
      b.classList.add('tmap-size');
      b.setAttribute('aria-label', full ? 'Show the map' : 'Make the list bigger');
      b.addEventListener('click', () => setPos(pos === 'half' ? 'up' : 'half'));
    }
    els.head.append(title);
    if (it && !it.stay && !it.port && !it.nature && !adding && !timing) els.head.append(starButton(it));
    els.head.append(b);

    els.aim.hidden = !spot;
    if (spot) els.body.append(placeCard(spot));
    else if (adding) els.body.append(dayCard(it, plan));
    else if (timing) els.body.append(hoursCard(it));
    else if (it) {
      els.body.append(it.nature ? wildCard(it) : card(it));
      const near = always().concat(shown()).filter(x => x !== it && x.id !== it.id).map(x => [x, P.metres(it, x)]).filter(x => x[1] < 60000).sort((a, c) => a[1] - c[1]);
      if (near.length) {
        els.body.append(el('h4', '', 'Nearest first, in a straight line'));
        near.forEach(([x, far]) => els.body.append(row(x, far)));
      }
    } else if (crowd) {
      crowd.map(id => items.find(x => x.id === id)).forEach(x => els.body.append(row(x)));
    } else if (day && wild) wildList();
    else if (day) dayList();
    else {
      near0.concat(stays.filter(x => !x.pinned)).forEach(x => els.body.append(row(x)));
      some.forEach(x => els.body.append(row(x)));
      if (!some.length && shown().length) {
        const back = el('button', 'tmap-back', 'No pins here. Back to them');
        back.addEventListener('click', () => { fit(); });
        els.body.append(back);
      }
      leftOut(full);
    }
    els.body.scrollTop = top;
    if (was) {
      const again = [...els.sheet.querySelectorAll('button')].find(x => (x.dataset.row || x.dataset.act) === was);
      if (again) again.focus({ preventScroll: true });
    }
    place();
  }
  // ── Outdoors near a day ──────────────────────────────────────────────
  function wildList() {
    const out = els.body, kinds = Object.keys(N.KINDS).filter(k => wilds.some(x => x.nature.kind === k));
    if (kinds.length > 1) {
      const pick = el('div', 'tmap-days tmap-sorts');
      pick.setAttribute('role', 'group');
      pick.setAttribute('aria-label', 'Kind of place');
      [['any', `All ${wilds.length}`]].concat(kinds.map(k => [k, `${N.KINDS[k].many} ${wilds.filter(x => x.nature.kind === k).length}`])).forEach(([k, says]) => {
        const b = el('button', '', says);
        b.dataset.act = `sort-${k}`;
        b.setAttribute('aria-pressed', String(sort === k));
        b.addEventListener('click', () => { sort = k; read(); draw(true); fit(shown()); });
        pick.append(b);
      });
      out.append(pick);
    }
    if (N.stale()) out.append(el('p', 'tmap-hint', `Closures were last checked ${N.checked}, a while ago. Look at the notices before you go.`));
    ofSort().forEach(x => out.append(row(x, x.nature.far)));
    if (without.length) {
      const d = el('details', 'tmap-without'), s = el('summary', '', 'Left out: closed, private or no public way in'), l = el('ul');
      without.forEach(x => { const li = el('li'); li.append(el('b', '', x.name), `: ${x.why}`); l.append(li); });
      d.append(s, l);
      out.append(d);
    }
    out.append(el('p', 'tmap-hint', `Miles are in a straight line from the nearest stop. Closures checked ${N.checked}.`));
  }
  function wildCard(it) {
    const s = it.nature, by = N.BY[s.by], box = el('div', 'tmap-card');
    box.append(el('p', 'tmap-when', `${N.KINDS[s.kind].one} · ${by.says}`));
    if (s.first) { const t = el('p', 'tmap-warn'); t.append(el('b', '', 'Check first: '), s.first); box.append(t); }
    const line = el('p', 'tmap-facts');
    N.facts(s).forEach(f => line.append(el('span', '', f)));
    if (line.children.length) box.append(line);
    N.care(s).forEach(c => box.append(el('p', 'tmap-info', c)));
    const acts = el('div', 'tmap-acts many'), add = (to, says, main, act) => {
      const b = el('button', main ? 'main' : '', says);
      b.dataset.act = act;
      // Once it is the trip's own it is no longer an offer: it opens as what it has become.
      b.addEventListener('click', () => {
        if (!host.addPlace(N.toAct(s), to)) return;
        picked = null;
        read();
        const now = items.concat(near).find(x => (x.act || x.id) === s.id);
        if (now && !items.includes(now)) items.push(now);
        picked = now ? now.id : null;
        els.body.scrollTop = 0;
        draw(true);
        // An idea too far off for the day's own list goes back to this one.
        if (now) focusAct(to ? 'open' : 'add'); else els.out.focus({ preventScroll: true });
      });
      acts.append(b);
    };
    const shut = (s.closed || []).includes(today.name.slice(0, 3).toLowerCase());
    if (shut) box.append(el('p', 'tmap-when tmap-stop', `Closed on ${today.name}.`));
    else add(day, `Add to ${today.name}`, true, 'add-wild');
    add(null, 'Save to ideas', shut, 'keep-wild');
    [[host.directions(it), 'Directions'], [by.url, by.page]].forEach(([to, says]) => {
      const a = el('a', '', says);
      a.href = to;
      a.target = '_blank';
      a.rel = 'noopener';
      acts.append(a);
    });
    box.append(acts, el('p', 'tmap-hint', `Closures checked ${N.checked}.`));
    return box;
  }
  // ── A day's list ─────────────────────────────────────────────────────
  // To five minutes: closer than that would promise more than it knows.
  function lasts(min) {
    const m = min < 20 ? Math.round(min) : Math.round(min / 5) * 5, h = Math.floor(m / 60);
    return !h ? `${m} min` : `${h} hr${m % 60 ? ` ${m % 60} min` : ''}`;
  }
  const LOCK = shut => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${shut ? 'M8 10.500V7.500a4 4 0 0 1 8 0v3' : 'M8 10.500V7a4 4 0 0 1 7.600-1.700'}" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"/><rect x="5" y="10.500" width="14" height="10" rx="2.500" fill="${shut ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2.200"/></svg>`;
  function legRow(l, home) {
    const row = el('div', 'tmap-leg');
    const how = l.walk ? `${l.min} min walk` : `${l.rough ? 'About ' : ''}${lasts(l.min)} drive`;
    const tight = l.gap !== null && l.min > l.gap + 4;
    row.append(el('i'), el('span', '', `${how}${home || ''}`));
    if (tight) row.append(el('b', '', l.gap > 0 ? `only ${l.gap} min for it` : 'no time left for it'));
    return row;
  }
  // How a stop's lock reads, on its row and on its buttons.
  const PARTS = [['am', 'Morning', 'Stays in the morning'], ['pm', 'Afternoon', 'Stays in the afternoon'], ['eve', 'Evening', 'Stays in the evening']];
  const MEALS = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' };
  function lockWords(s) {
    if (s.lock === 'here') return `Stays as stop ${numberOf(s)}`;
    if (MEALS[s.lock]) return `Stays at ${s.lock}`;
    return (PARTS.find(x => x[0] === s.lock) || [])[2] || '';
  }
  function lockMenu(s) {
    const box = el('div', 'tmap-locks');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', `Where ${s.name} stays`);
    const set = MEALS[s.lock] ? 'meal' : s.lock;
    [[null, 'No lock'], ['here', `Stop ${numberOf(s)}`]].concat(PARTS, s.meal ? [['meal', MEALS[s.meal]]] : []).forEach(([to, says]) => {
      const b = el('button', '', says);
      b.dataset.act = `lock-${to}`;
      b.setAttribute('aria-pressed', String(set === to));
      b.addEventListener('click', () => { locking = null; host.keep(day, s.ref, s.act, to); drawList(); focusAct(`keep-${s.key}`); });
      box.append(b);
    });
    return box;
  }
  const and = a => (a.length > 3 ? `${a.length} stops` : a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
  const near15 = m => H.say(Math.round(m / 15) * 15);
  // What is wrong with getting there when this order would, if anything.
  function problem(s, v) {
    if (!v || s.still) return '';
    const there = v.own ? `it's planned for ${H.say(v.begin)}` : `you'd get there around ${near15(v.begin)}`, closes = s.maybe ? 'Usually closes' : 'Closes';
    if (v.wrong === 'shut') return `Closes at ${H.say(v.until)}, and ${there}`;
    if (v.wrong === 'maybe') return `Usually closes at ${H.say(v.until)}, and ${there}`;
    if (v.wrong === 'early') return `${s.maybe ? 'Usually opens' : 'Opens'} at ${H.say(v.until)}, and ${v.own ? `it's planned for ${H.say(v.at)}` : `you'd get there around ${near15(v.arrive)}`}`;
    if (v.wrong === 'short') return `${closes} at ${H.say(v.until)}, so it would be a short stop`;
    if (v.wrong === 'missed') return `You'd get there around ${near15(v.begin)}`;
    if (v.wrong === 'late') return `You'd get there around ${near15(v.arrive)}${v.until ? `, and it ${s.maybe ? 'usually ' : ''}closes at ${H.say(v.until)}` : ''}`;
    return '';
  }
  // The flight the day gets to too late, in two parts, or null.
  function flightWords(flights, d) {
    // (Just after an update a phone can hold an older dayroute.js, which has no `flights`.)
    const x = d.past ? null : (flights || []).find(f => f.late > 10);
    if (!x) return null;
    const last = d.stops.find(s => s.key === x.stop), by = Math.floor(x.by / 15) * 15, gone = d.now !== null && d.now >= by;
    // With a time of their own for being there, that is what the day is held to.
    const own = typeof x.ready === 'number' && x.back <= x.at - 30;
    return [own ? `This day gets you to the airport after ${H.say(x.ready)}` : `This day ${x.back > x.at - 30 ? 'misses' : 'is tight for'} your ${H.say(x.at)} flight`,
      `You'd reach ${x.name} around ${near15(x.back)}${own ? `, for your ${H.say(x.at)} flight` : ''}${!gone && x.there >= by ? ', so drop a stop to make it.' : `. ${gone ? 'Head to the airport now.' : `Leave ${last ? last.name : 'your last stop'} by ${H.say(by)}, or drop a stop.`}`}`];
  }
  function stopRow(s, v) {
    const it = items.find(x => x.stop && x.stop.key === s.key);
    const box = el('div', 'tmap-stoprow'), b = el(it ? 'button' : 'div', 'tmap-row'), words = el('span', 'tmap-words');
    const ahead = !s.done && !s.past, shut = ahead && !!s.open && !s.open.length;
    const line = el('span', '', s.slot === null ? `About ${s.takes}` : `${host.clock(s.slot)}, ${s.takes}`);
    if (ahead && !shut) line.append(` · ${s.hours.says}`);
    words.append(el('b', '', s.name), line);
    if (shut) words.append(el('span', 'tmap-warn', s.hours.says));
    const bad = problem(s, v);
    if (bad && !shut) words.append(el('span', 'tmap-warn', bad));
    const kept = ahead && it ? lockWords(s) : '', was = s.was ? `Was stop ${s.was}` : '';
    if (kept || was) words.append(el('span', 'tmap-kept', [was, kept].filter(Boolean).join(' · ')));
    if (!it) words.append(el('span', 'tmap-why', 'No pin, so the route skips it'));
    b.append(mark(it || { on: [] }), words);
    if (it) { b.dataset.row = it.id; b.addEventListener('click', () => goTo(it.id)); }
    box.append(b);
    if (s.done) box.append(el('span', 'tmap-tag', 'Done'));
    else if (it && ahead) {
      // A time is a lock of its own, so that one only says so.
      const fixed = s.slot !== null, k = el(fixed ? 'span' : 'button', 'tmap-x small tmap-keep');
      k.innerHTML = LOCK(fixed || !!s.lock);
      if (fixed) { k.setAttribute('role', 'img'); k.setAttribute('aria-label', `Stays at ${host.clock(s.slot)}`); } else {
        k.dataset.act = `keep-${s.key}`;
        k.classList.toggle('on', !!s.lock);
        k.setAttribute('aria-expanded', String(locking === s.key));
        k.setAttribute('aria-label', `Lock ${s.name}. ${kept || 'Not locked'}`);
        k.addEventListener('click', () => { locking = locking === s.key ? null : s.key; drawList(); });
      }
      box.append(k);
    }
    if (locking !== s.key || !it || !ahead) return box;
    const both = el('div', 'tmap-locking');
    both.append(box, lockMenu(s));
    return both;
  }
  // Where the day sets off from and comes back to.
  function homeRow(it, tag) {
    const box = el('div', 'tmap-stoprow tmap-port');
    box.append(stayRow(it), el('span', 'tmap-tag', tag));
    return box;
  }
  // The better order in a few words: what it puts right, or what it saves.
  function betterWords(x) {
    const first = x.fixes[0], s = first && today.stops.find(v => v.key === first.key);
    // With nothing to put right it is the driving it saves, or the waiting at a
    // closed door, or it is the hours that suit it better.
    if (!s && x.saves >= 3) return [`${trying ? 'Faster order: saves' : 'A faster order would save'} about ${lasts(x.saves)}`, ''];
    if (!s) return [`${trying ? 'This' : 'Another'} order ${x.waits >= 3 ? `means about ${lasts(x.waits)} less waiting for places to open` : 'fits the opening hours better'}`, x.saves <= -3 ? `It adds about ${lasts(-x.saves)} of travel.` : ''];
    const lead = trying ? 'This order' : 'Another order', part = MEALS[s.lock] ? s.lock : { am: 'the morning', pm: 'the afternoon', eve: 'the evening' }[s.lock];
    return [first.wrong === 'shut' ? `${lead} gets you to ${s.name} before it closes` : first.wrong === 'missed' ? `${lead} keeps ${s.name} in time for ${part}` : `${lead} gets you to ${s.name} on time`,
      x.saves >= 5 ? `It saves about ${lasts(x.saves)} too.` : x.saves <= -5 ? `It adds about ${lasts(-x.saves)} of travel.` : ''];
  }
  function dayList() {
    const out = els.body, stops = inOrder(), better = route.better, visits = trying ? better.visits : route.visits;
    const tip = (says, more, cls) => { const t = el('div', `tmap-tip${cls ? ` ${cls}` : ''}`); t.append(el('b', '', says)); if (more) t.append(el('span', '', more)); out.append(t); return t; };
    // A day that gets to the airport too late says so before anything else.
    const close = flightWords((trying ? better : route).flights, today);
    if (close) tip(close[0], close[1], 'tmap-late');
    const off = today.past ? [] : stops.filter(s => !s.spot && !s.done && !s.past);
    // One the route can't count is said out loud: the day is longer than it looks.
    if (off.length) tip(`${and(off.map(s => s.name))} ${off.length === 1 ? "isn't" : "aren't"} counted`, `No pin yet. Add ${off.length === 1 ? 'its address' : 'their addresses'} to put ${off.length === 1 ? 'it' : 'them'} on the route.`, 'tmap-nopin');
    if (better) {
      const [says, more] = betterWords(better), stuck = today.stops.filter(s => s.at && s.slot === null && !s.still && s.unsure);
      const t = tip(says, [more, 'Every stop it moves is open for the whole visit.', stuck.length ? `${and(stuck.map(s => s.name))} ${stuck.length === 1 ? 'stays' : 'stay'} put, as ${today.holiday ? 'holiday hours' : 'the hours'} aren't known.` : '',
        trying ? "Your plan hasn't changed yet." : ''].filter(Boolean).join(' '), 'tmap-better');
      const acts = el('div', 'tmap-acts');
      const add = (text, act, main, fn) => { const b = el('button', main ? 'main' : '', text); b.dataset.act = act; b.addEventListener('click', fn); acts.append(b); };
      if (trying) { add('Use this order', 'use', true, useOther); add('Keep my order', 'mine', false, () => { tryOther(false); focusAct('try'); }); }
      else add('See it on the map', 'try', true, () => { tryOther(true); focusAct('use'); });
      t.append(acts);
    }
    // On a holiday the usual hours can't be trusted, so the day says so.
    if (today.holiday && !today.past && stops.some(s => !s.done && !s.past && (s.maybe || (!s.open && s.hours.from !== 'outdoors')))) {
      tip(`${today.name} is ${today.holiday}`, 'Places may be closed or open fewer hours, so call before you go.', 'tmap-holiday');
    }
    if (!stops.length && !today.flights.length) out.append(el('p', 'tmap-empty', `Nothing on ${today.name} yet.`));

    const all = (trying ? better.legs : route.legs).flat(), to = new Map(all.filter(l => l.to).map(l => [l.to, l]));
    // What stands at either end of each part: an airport, where they are staying,
    // or the stop they were last at. An airport row says what its flight does, so
    // that flight has no row as well.
    const set = new Map(), over = new Map(), first = new Map(), final = new Map(), told = new Set(), lost = [];
    route.parts.forEach((x, i) => {
      const order = orders()[i], head = order[0].key, tail = order[order.length - 1].key;
      const port = p => (p && p.code ? ports.find(v => v.code === p.code) : null), a = port(x.start), b = port(x.end), from = stayAt(x.start), back = stayAt(x.end);
      if (a) { first.set(head, portRow(a, x.landed.lands, i ? 'Land' : 'Start')); told.add(x.landed); } else if (from) first.set(head, homeRow(from, 'Start'));
      else if (x.start && x.start.been) set.set((order.find(s => s.at) || {}).key, ` from ${today.stops.find(s => s.key === x.start.been).name}`);
      else if (!x.landed && !today.past) lost.push(x);
      const last = (trying ? better.legs : route.legs)[i].find(l => !l.to);
      if (last) over.set(tail, last);
      if (b) { final.set(tail, portRow(b, x.leaves.takesOff, 'Fly out')); told.add(x.leaves); } else if (back) final.set(tail, homeRow(back, 'End'));
    });
    const unmarked = stays.filter(x => !x.pinned);
    if (lost.length && unmarked.length) { unmarked.forEach(x => out.append(stayRow(x))); out.append(el('p', 'tmap-hint', "Mark where you're staying, and the route starts and ends there. Until then your first and last stops hold.")); }
    const flights = today.flights.filter(f => !told.has(f));
    const fly = until => { while (flights.length && (flights[0].at === null ? -1 : flights[0].at) < until) out.append(flightRow(flights.shift())); };
    stops.forEach(s => {
      fly(s.pos + 0.001);
      if (first.has(s.key)) out.append(first.get(s.key));
      if (to.has(s.key)) out.append(legRow(to.get(s.key), set.get(s.key)));
      out.append(stopRow(s, visits.get(s.key)));
      if (over.has(s.key)) out.append(legRow(over.get(s.key)));
      if (final.has(s.key)) out.append(final.get(s.key));
    });
    fly(Infinity);

    const left = stops.filter(s => !s.done && !s.past && s.it);
    // Google is only handed what it can find: a stop with no address and no pin
    // would be searched for by its name, and end up anywhere.
    const findable = left.filter(s => s.spot || s.it.addr), go = findable.slice(0, 4);
    if (go.length > 1) {
      const a = el('a', 'tmap-drive', findable.length > go.length ? `Next ${go.length} stops in Google Maps` : 'This route in Google Maps');
      a.href = host.driveThrough(go.map(s => s.act));
      a.target = '_blank';
      a.rel = 'noopener';
      out.append(a);
    }
    const hints = [], movable = stops.filter(s => s.at && !s.done && !s.past && s.slot === null).length > 1;
    if (busy) hints.push('Getting the roads…');
    else if (trouble) hints.push("Couldn't get the roads, so the drives are a rough guess.");
    if (route.many) hints.push('Too many stops to try every order, so this is your own.');
    if (lost.length && !unmarked.length) hints.push("Where you're staying isn't marked near these stops, so the route starts at the first one.");
    if (!today.past && left.length) {
      const dark = left.filter(s => !s.open && s.hours.from !== 'outdoors').length;
      if (left.some(s => s.open)) hints.push(`Worked out as if you set off around ${near15(route.parts.length ? route.parts[0].from : 540)}.`);
      if (dark) hints.push(`Check the hours for ${dark === 1 ? 'the stop' : `the ${dark} stops`} where they aren't known.`);
    }
    if (movable) hints.push('Tap a lock to hold a stop in its place or part of the day.');
    if (all.some(l => !l.walk)) hints.push("Times don't count traffic.");
    if (hints.length) { const h = el('p', 'tmap-hint', hints.join(' ')); h.setAttribute('role', 'status'); out.append(h); }
    if (trouble && !busy) {
      const b = el('button', 'tmap-back', 'Try the roads again');
      b.dataset.act = 'roads';
      b.addEventListener('click', () => { asked = ''; want(); drawList(); });
      out.append(b);
    }
    if (!lost.length) unmarked.forEach(x => out.append(row(x)));
    if (nearby && near.length) {
      out.append(el('h4', '', "Ideas near this day's stops"));
      near.forEach(x => out.append(row(x)));
    }
  }
  function flightRow(f) {
    const b = el('div', 'tmap-row tmap-fly'), words = el('span', 'tmap-words'), m = el('i', 'tmap-mark fly');
    m.innerHTML = PLANE;
    m.setAttribute('aria-hidden', 'true');
    words.append(el('b', '', f.title), el('span', '', f.time));
    b.append(m, words);
    if (f.done) b.append(el('span', 'tmap-tag', 'Done'));
    return b;
  }
  const PLANE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15.500v-2l-7.500-4.700V3.700a1.500 1.500 0 0 0-3 0v5.100L3 13.500v2l7.500-2.300v4.600L8.500 19.300V21l3.500-1 3.500 1v-1.700l-2-1.500v-4.600z"/></svg>';
  function placeCard(it) {
    const box = el('div', 'tmap-card'), near = !!map && map.getZoom() >= CLOSE;
    box.appendChild(el('p', 'tmap-when', near ? 'Move the map until the house is under the marker.' : 'Move the map to the right area, then zoom in.'));
    const acts = el('div', 'tmap-acts');
    const put = el('button', 'main', near ? 'Put it here' : 'Zoom in');
    put.dataset.act = 'put';
    put.addEventListener('click', () => {
      if (!map) return;
      const at = map.containerPointToLatLng(aimAt());
      if (map.getZoom() < CLOSE) { aimMap(at, Math.min(CLOSE, map.getZoom() + 3)); return; }
      const id = it.id;
      placing = null;
      pos = 'half';
      host.placeStay(it.i, Number(at.lat.toFixed(6)), Number(at.lng.toFixed(6)));
      read();
      choose(id);
    });
    acts.appendChild(put);
    if (navigator.geolocation) {
      const me = el('button', '', finding ? 'Finding you…' : 'I\'m there now');
      me.dataset.act = 'me';
      me.disabled = finding;
      me.addEventListener('click', () => findMe(it.id));
      acts.appendChild(me);
    }
    box.appendChild(acts);
    const say = el('p', 'tmap-hint', findNote || 'The address isn\'t sent anywhere. Everyone on the trip sees the marker.');
    say.setAttribute('role', 'status');
    box.appendChild(say);
    return box;
  }
  // Your own star on an idea, beside its name.
  function starButton(it) {
    const b = el('button', 'tmap-x small tmap-star');
    b.innerHTML = host.starIcon(it.starredByMe);
    b.dataset.act = 'star';
    b.setAttribute('aria-pressed', String(it.starredByMe));
    b.setAttribute('aria-label', `Star ${it.name}`);
    b.addEventListener('click', () => host.star(it.act || it.id, !it.starredByMe));
    return b;
  }
  function card(it) {
    const box = el('div', 'tmap-card');
    if (it.stay) box.appendChild(el('p', 'tmap-when', 'Where you\'re staying'));
    else if (it.port) it.says.forEach((t, i) => box.appendChild(el('p', 'tmap-when', `${it.tags[i]}: ${t}`)));
    else if (isPlanned(it)) it.on.forEach(o => box.appendChild(el('p', 'tmap-when', whenLine(o))));
    else box.appendChild(el('p', 'tmap-when', 'Idea, not on a day yet'));
    if (!it.stay && !it.port) about(it).forEach(x => box.appendChild(x));
    if (it.stop) box.appendChild(hoursLine(it));
    const acts = el('div', 'tmap-acts'), idea = !it.stay && !it.port && !isPlanned(it);
    if (idea) {
      const add = el('button', 'main', 'Add to a day');
      add.dataset.act = 'add';
      add.addEventListener('click', () => startAdding(it.id));
      acts.appendChild(add);
    }
    const go = el('a', idea ? '' : 'main', 'Directions');
    go.href = host.directions(it);
    go.target = '_blank';
    go.rel = 'noopener';
    acts.appendChild(go);
    if (it.stay) {
      const b = el('button', '', 'Move marker');
      b.addEventListener('click', () => startPlacing(it.id));
      acts.appendChild(b);
    }
    if (isPlanned(it)) {
      const o = it.on.find(v => !v.done) || it.on[0];
      const b = el('button', '', `Open on ${o.day}`);
      b.dataset.act = 'open';
      b.addEventListener('click', () => { close({ keepFocus: true }); host.openEvent(it.act || it.id, o); });
      acts.appendChild(b);
    }
    if (/^tel:\+\d/.test(it.tel || '')) {
      const a = el('a', '', 'Call');
      a.href = it.tel;
      a.setAttribute('aria-label', `Call ${it.name}`);
      acts.appendChild(a);
    }
    // The place's own pages, each named for where it goes.
    [[it.url, 'Website'], [it.menuUrl, 'Menu'], [it.socialUrl, it.socialUrl && P.socialName(it.socialUrl)]].forEach(([to, says]) => {
      if (!/^https?:\/\//i.test(to || '')) return;
      const a = el('a', '', says);
      a.href = to;
      a.target = '_blank';
      a.rel = 'noopener';
      acts.appendChild(a);
    });
    acts.classList.toggle('many', acts.children.length > 3);
    box.append(acts);
    if (it.addr) box.appendChild(el('p', 'tmap-addr', it.addr));
    return box;
  }
  // What the trip already knows about a place. Nothing is looked up.
  function about(it) {
    const facts = [], out = [];
    if (it.stars) {
      const s = el('span', 'tmap-stars');
      const star = el('i', '', '★');
      star.setAttribute('aria-hidden', 'true');
      s.append(star, el('b', '', it.stars.avg), el('span', '', it.stars.total ? ` (${it.stars.total.toLocaleString('en-US')} reviews)` : ' out of 5'));
      facts.push(s);
    }
    facts.push(el('span', '', `About ${it.takes}`));
    if (it.cost) facts.push(el('span', '', `$${it.cost} a person`));
    if (it.closed && !it.stop) facts.push(el('span', '', `Closed ${it.closed}`));
    const line = el('p', 'tmap-facts');
    line.append(...facts);
    out.push(line);
    if (it.starredBy) out.push(el('p', 'tmap-starred', it.starredBy));
    if (it.note) {
      const p = el('p', 'tmap-info', it.note);
      if (window.BeachSafe && BeachSafe.linked) p.innerHTML = BeachSafe.linked(it.note);
      out.push(p);
    }
    return out;
  }

  // ── When a place is open ─────────────────────────────────────────────
  const dayNames = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
  const stamp = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  // On a stop's card: its hours that day, how sure they are, and a way to fix them.
  function hoursLine(it) {
    const h = it.stop.hours, own = host.hours(it.act), box = el('div', 'tmap-hours'), says = el('p', 'tmap-info');
    says.append(el('b', '', `${today.name}: `), h.says);
    const why = h.holiday ? `${h.holiday} may be different, so check first.` : h.about ? "This one isn't certain, so check first." : '';
    box.append(says);
    if (why) box.append(el('p', 'tmap-hint', why));
    const b = el('button', 'tmap-more', h.open || own ? 'Change hours' : 'Add hours');
    b.dataset.act = 'hours';
    b.addEventListener('click', () => {
      const t = h.open && h.open.length ? h.open[0] : [540, 1020];
      timing = { id: it.id, open: own ? own.open : stamp(t[0]), close: own ? own.close : stamp(t[1] > 1440 ? t[1] - 1440 : t[1]), closed: own ? (own.closed || []).slice() : [] };
      els.body.scrollTop = 0;
      drawList();
      focusAct('opens');
    });
    box.append(b);
    return box;
  }
  function stopTiming() {
    timing = null;
    els.body.scrollTop = 0;
    drawList();
    focusAct('hours');
  }
  function hoursCard(it) {
    const box = el('div', 'tmap-card'), row = el('div', 'tmap-open');
    const pick = (key, label, from, to) => {
      const wrap = el('label', '', label), sel = el('select');
      const at = [];
      for (let m = from; m <= to; m += 30) at.push(stamp(m));
      if (!at.includes(timing[key])) at.push(timing[key]);
      at.sort().forEach(v => { const o = el('option', '', H.say(H.clock(v))); o.value = v; sel.append(o); });
      sel.value = timing[key];
      sel.dataset.act = key === 'open' ? 'opens' : 'closes';
      sel.addEventListener('change', () => { timing[key] = sel.value; });
      wrap.append(sel);
      return wrap;
    };
    row.append(pick('open', 'Opens', 0, 1410), pick('close', 'Closes', 30, 1440));
    const shut = el('div', 'tmap-locks');
    shut.setAttribute('role', 'group');
    shut.setAttribute('aria-label', 'Closed on');
    H.WEEK.forEach(d => {
      const b = el('button', '', dayNames[d]);
      b.dataset.act = `shut-${d}`;
      b.setAttribute('aria-pressed', String(timing.closed.includes(d)));
      b.addEventListener('click', () => { timing.closed = timing.closed.includes(d) ? timing.closed.filter(x => x !== d) : timing.closed.concat(d); drawList(); });
      shut.append(b);
    });
    const acts = el('div', 'tmap-acts'), save = el('button', 'main', 'Save hours');
    save.dataset.act = 'save-hours';
    save.addEventListener('click', () => { const t = timing; host.setHours(it.act, { open: t.open, close: t.close, closed: t.closed }); stopTiming(); });
    acts.append(save);
    if (host.hours(it.act)) {
      const no = el('button', '', 'Remove these hours');
      no.dataset.act = 'drop-hours';
      no.addEventListener('click', () => { host.setHours(it.act, null); stopTiming(); });
      acts.append(no);
    }
    box.append(row, el('h4', '', 'Closed on'), shut, acts, el('p', 'tmap-hint', 'Everyone on the trip sees these, and the route keeps to them.'));
    return box;
  }

  // ── Putting an idea on a day ─────────────────────────────────────────
  function focusAct(act) {
    const b = els.sheet.querySelector(`[data-act="${act}"]`);
    if (b) b.focus({ preventScroll: true });
  }
  function startAdding(id) {
    adding = { id, day: day || host.today() };
    pos = 'up';   // a day's worth of times needs the room
    els.body.scrollTop = 0;
    drawList();
    showDay();
    focusAct(`day-${adding.day}`);
  }
  function stopAdding() {
    adding = null;
    pos = 'half';
    els.body.scrollTop = 0;
    draw(true);
  }
  // The chosen day in the middle of the row of days.
  function showDay() {
    const row = els.body.querySelector('.tmap-days'), on = row && row.querySelector('[aria-pressed="true"]');
    if (on) row.scrollLeft = on.offsetLeft - row.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
  }
  function dayCard(it, plan) {
    const box = el('div', 'tmap-card tmap-add');
    const days = el('div', 'tmap-days');
    days.setAttribute('role', 'group');
    days.setAttribute('aria-label', 'Day');
    host.days().forEach(d => {
      const b = el('button');
      b.append(el('b', '', d.name), el('span', '', d.date));
      b.dataset.act = `day-${d.id}`;
      b.setAttribute('aria-pressed', String(d.id === adding.day));
      b.addEventListener('click', () => { adding = { id: it.id, day: d.id, times: adding.times }; drawList(); showDay(); });
      days.appendChild(b);
    });
    box.appendChild(days);
    if (!plan) return box;
    const has = el('p', 'tmap-info');
    if (plan.stops.length) has.append(el('b', '', `Already on ${plan.day}: `), plan.stops.join(', '));
    else has.textContent = `Nothing on ${plan.day} yet.`;
    box.appendChild(has);
    if (plan.closed) {
      box.appendChild(el('p', 'tmap-when tmap-stop', `Closed on ${plan.day}. Pick another day.`));
      return box;
    }
    const acts = el('div', 'tmap-acts'), put = el('button', 'main', `Add to ${plan.day}`);
    put.dataset.act = 'put-on';
    put.addEventListener('click', () => addAt(it.id, adding.day, null));
    acts.appendChild(put);
    const room = plan.times.some(t => t.free);
    if (room && !adding.times) {
      const when = el('button', '', 'Pick a time');
      when.dataset.act = 'times';
      when.addEventListener('click', () => { adding.times = true; drawList(); showDay(); focusAct('times-on'); });
      acts.appendChild(when);
    }
    box.appendChild(acts);
    const who = plan.going.length ? `Going: ${plan.going.join(', ')}. You can change that once it's on the day.` : '';
    if (who) box.appendChild(el('p', 'tmap-hint', who));
    if (!room || !adding.times) return box;
    const pick = el('h4', '', `Pick a start time. It takes about ${it.takes}`);
    pick.dataset.act = 'times-on';
    pick.tabIndex = -1;
    box.appendChild(pick);
    const grid = el('div', 'tmap-times');
    plan.times.forEach(t => {
      const b = el('button', '', t.label);
      b.dataset.act = `at-${t.slot}`;
      b.disabled = !t.free;
      if (!t.free) b.setAttribute('aria-label', `${t.label}, not free`);
      else if (t.shut) { b.className = 'shut'; b.setAttribute('aria-label', `${t.label}, closed then`); }   // a tap says why
      b.addEventListener('click', () => addAt(it.id, adding.day, t.slot));
      grid.appendChild(b);
    });
    box.appendChild(grid);
    box.appendChild(el('p', 'tmap-hint', plan.times.some(t => t.free && t.shut) ? `${plan.hours.says}. Crossed-out times are closed or don't fit.` : "Crossed-out times don't fit."));
    return box;
  }
  function addAt(id, day, slot) {
    if (!host.addToDay(id, day, slot)) {   // the planner has said why
      read();
      drawList();
      return;
    }
    read();
    if (show === 'ideas') show = 'all';   // it is planned now, and its pin should not vanish
    stopAdding();
    focusAct('open');
  }
  // The ones with no pin: spelled out in the full list, one line otherwise.
  function leftOut(full) {
    const out = unpinned(), planes = show === 'ideas' ? 0 : host.flights(), n = out.length + planes;
    if (!n) return;
    if (full) els.body.append(el('h4', 'tmap-off', 'Not on the map'));
    else {
      const b = el('button', 'tmap-more', `${n} not on the map`);
      b.dataset.act = 'more';
      b.setAttribute('aria-expanded', String(leftOpen));
      b.addEventListener('click', () => {
        if (wide()) { leftOpen = !leftOpen; drawList(); return; }
        setPos('up');
        const h = els.body.querySelector('.tmap-off');
        if (h) els.body.scrollTop = h.offsetTop - els.body.offsetTop;
      });
      els.body.append(b);
      if (!leftOpen || !wide()) return;
    }
    out.forEach(it => els.body.append(row(it)));
    if (planes) {
      const r = el('div', 'tmap-row'), words = el('span', 'tmap-words');
      words.append(el('b', '', plural(planes, 'flight', 'flights')), el('span', 'tmap-why', 'Flights are on Lists'));
      r.append(mark({ on: [] }), words);
      els.body.append(r);
    }
  }

  // ── Moving around ────────────────────────────────────────────────────
  const TOP = 52;   // a teardrop stands above its place
  // `reach`: how far off, in metres, a stay or an airport still joins the picture.
  function fit(pins, reach) {
    if (!map) return;
    if (!pins) { const a = P.areas(shown()); pins = a.length ? a[0].pins : []; }
    if (!pins.length) return;
    if (pos === 'up' && !wide()) pos = 'half';
    place();
    pins = pins.concat(always().filter(h => pins.some(p => P.metres(h, p) < (reach || (h.port ? 100000 : 60000)))));
    map.fitBounds(pins.map(p => [p.lat, p.lng]), { paddingTopLeft: [26, TOP + (els.by.hidden && els.out.hidden ? 0 : 40)], paddingBottomRight: [26, cover + 30], maxZoom: 15 });
  }
  function unpick() {
    picked = crowd = adding = timing = null;
    els.body.scrollTop = 0;
    draw(true);
    drawList();   // a low panel is shorter now, so more of the map is in view
  }
  // A pin was tapped: it is already on screen, so the map moves only if the
  // panel would cover it.
  function choose(id) {
    if (placing) return;   // a pin under a finger that is moving the map
    picked = id; crowd = adding = timing = null;
    els.body.scrollTop = 0;
    draw(true);
    const it = byId(id);
    map.panInside([it.lat, it.lng], { paddingTopLeft: [40, TOP + 12], paddingBottomRight: [40, cover + 24] });
  }
  // A name was tapped: bring its pin to the middle of what is left of the map,
  // zooming in only as far as it takes for the pin to stand on its own.
  function goTo(id) {
    const it = byId(id);
    if (pos === 'up') pos = 'half';
    picked = id; crowd = adding = timing = null;
    els.body.scrollTop = 0;
    draw(true);
    if (!map) return;
    const alone = z => { const at = map.project([it.lat, it.lng], z); return shown().concat(always()).every(x => x.id === id || map.project([x.lat, x.lng], z).distanceTo(at) > APART * 1.3); };
    let zoom = map.getZoom();
    while (zoom < 17 && !alone(zoom)) zoom += 0.5;
    if (!alone(zoom)) zoom = map.getZoom();   // the same building: closer does not help
    const size = map.getSize(), middle = (TOP + size.y - cover) / 2;
    const at = map.project([it.lat, it.lng], zoom).add([0, size.y / 2 - middle]);
    map.setView(map.unproject(at, zoom), zoom);
  }

  // ── Placing a stay ───────────────────────────────────────────────────
  const CLOSE = 16;   // near enough to tell one house from the next
  const aimAt = () => { const size = map.getSize(); return [size.x / 2, (size.y - cover) / 2]; };
  function aimMap(at, zoom) {
    map.setView(map.unproject(map.project(at, zoom).add([0, cover / 2]), zoom), zoom);
  }
  function startPlacing(id) {
    if (!map) return;
    const it = byId(id);
    trying = false;
    placing = id; picked = crowd = null; findNote = ''; finding = false;
    pos = 'low';   // just the buttons, so there is more map to aim with
    els.body.scrollTop = 0;
    draw(true);
    if (it.pinned) aimMap([it.lat, it.lng], Math.max(17, map.getZoom()));
  }
  // The phone's own location, asked for only on this tap. It moves the map; the
  // marker is saved only by "Put it here".
  function findMe(id) {
    finding = true; findNote = '';
    drawList();
    const done = note => {
      finding = false;
      if (placing !== id) return;
      findNote = note;
      drawList();
    };
    navigator.geolocation.getCurrentPosition(at => {
      done('Check the house is under the marker, then tap Put it here.');
      if (placing === id && isOpen()) aimMap([at.coords.latitude, at.coords.longitude], 18);
    }, err => done(err && err.code === 1 ? 'Your phone didn\'t allow it. Move the map instead.' : 'Your phone couldn\'t find you. Move the map instead.'),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }

  function openGroup(pins) {
    if (placing) return;
    const spread = pins.some(p => P.metres(p, pins[0]) > 25);
    if (spread && map.getZoom() < map.getMaxZoom()) {
      picked = crowd = null;
      const b = window.L.latLngBounds(pins.map(p => [p.lat, p.lng]));
      const want = map.getBoundsZoom(b, false, window.L.point(PIN * 2, PIN * 2 + cover));
      const zoom = Math.min(map.getMaxZoom(), Math.max(want, map.getZoom() + 1));
      map.setView(map.unproject(map.project(b.getCenter(), zoom).add([0, cover / 2]), zoom), zoom);
      return;
    }
    crowd = pins.map(p => p.id); picked = null;
    if (pos === 'low') pos = 'half';
    els.body.scrollTop = 0;
    draw(true);
  }

  // ── Open, close, keep up ─────────────────────────────────────────────
  function isOpen() { return !!root && root.style.display !== 'none'; }
  // With a day's id it opens on that day, otherwise on the whole trip.
  const begin = () => { if (day) { firstView(); drawJump(); fitDay(); } else fit(); };
  function open(on) {
    if (!host) return;
    if (!root) build();
    opener = document.activeElement;
    root.style.display = 'flex';
    document.documentElement.classList.add('tmap-on');
    if (pos === 'up') pos = 'half';
    listed = '';
    if (placing) { placing = null; pos = 'half'; }
    adding = locking = timing = null;
    const was = day;
    day = typeof on === 'string' && host.days().some(d => d.id === on) ? on : null;
    if (day !== was) { fitted = false; picked = crowd = null; }
    trying = nearby = false;
    asked = '';
    read();
    drawDates(); drawNear(); drawTabs(); drawList();
    els.shut.focus({ preventScroll: true });
    if (map) { map.invalidateSize({ pan: false }); draw(true); if (!fitted) { begin(); fitted = shown().length > 0; } return; }
    els.note.textContent = 'Opening the map…';
    els.note.hidden = false;
    loadLeaflet().then(() => {
      if (!isOpen() || map) return;
      drawJump();
      startMap();
      map.setView([21.45, -157.95], 9, { animate: false });   // anywhere: the fit below replaces it before it is seen
      begin(); fitted = shown().length > 0;
      map.on('zoomend', () => draw());   // only now: a marker has no element until the map has a view
      map.on('moveend', () => { drawArrows(); drawList(); });
      draw(true);
    }).catch(err => {
      console.error('map', err);
      if (!isOpen()) return;
      els.note.textContent = "The map couldn't load. Check your signal, then close it and open it again.";
      els.note.hidden = false;
    });
  }
  function close(opt) {
    if (!isOpen()) return;
    root.style.display = 'none';
    asking++;   // nobody is waiting for the roads any more
    busy = false;
    document.documentElement.classList.remove('tmap-on');
    if (!(opt && opt.keepFocus) && opener && opener.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  }
  // The trip changed (someone else's save, usually) while the map is up.
  function refresh() {
    if (!isOpen()) return;
    read();
    draw();
  }

  // ── The same warnings, on the day page ───────────────────────────────
  // What would go wrong with a day in its own order, without opening the map and
  // without touching one that is open: { flight: [what, more] or null, stops: Map
  // of ref to words, from, today }. `sure` is false while the phone doesn't have
  // the roads; learn() asks for them, and sends what the map sends: places
  // anyone can visit, and never where they are staying.
  function warnings(id) {
    const d = host && host.day(id);
    if (!d || d.past) return null;
    const all = places();
    pinStops(d, all.items, all.stays);
    const r = R.plan(Object.assign(dayFor(d, all.stays), { asIs: true }), R.known()), parts = r.parts.map(ends), stops = new Map();
    d.stops.filter(s => !s.still).forEach(s => {
      const says = s.open && !s.open.length ? s.hours.says : problem(s, r.visits.get(s.key));
      if (says) stops.set(String(s.ref), says);
    });
    return {
      flight: flightWords(r.flights, d), stops, today: d.now !== null, from: near15(r.parts.length ? r.parts[0].from : 540),
      sure: parts.every(x => R.knows(x)),
      async learn(still) { let all = true; for (const x of parts) all = await R.learn(x, still) && all; return all; },
    };
  }

  window.BeachMap = { setup(h) { host = h; }, open, close, refresh, isOpen, warnings };
})();
