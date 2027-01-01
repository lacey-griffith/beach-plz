// One day of the trip as a drive: how long it is between stops, the line to
// draw, and whether another order would mean less driving. Used by the map
// (assets/tripmap.js); nothing here touches the page or the trip.
//
// Where the times come from: OSRM's public server, run by FOSSGIS on
// OpenStreetMap data. Free, no key, no traffic. Their rules are one request a
// second and no heavy use, so requests are spaced out and every answer is kept
// on the phone. They also ask for credit and a link to fix the map, which the
// map shows while a day is open.
//
// What it is sent: the coordinates of that day's stops, never a name, a date or
// who is going. A place marked `priv` (where the family is staying, or anything
// at that address) is never sent: its drives are worked out here from the
// straight line, and drawn dashed so nobody takes them for a real road.
//
// Loaded by the planner with a plain <script>, and by tools/dayroute.test.mjs.
(function (root) {
  'use strict';
  const P = root.BeachPlaces || (typeof require === 'function' ? require('./places.js') : null);
  const O = root.BeachOrder || (typeof require === 'function' ? require('./dayorder.js') : null);
  const HOST = 'https://router.project-osrm.org';
  const SLOT = 30;            // minutes
  const WALK = 450;           // metres in a straight line: nobody moves the car for this
  const MOST = 12;            // more loose stops than this and the search gets slow

  // Public airports, so a day with a flight starts and ends in the right place.
  const AIRPORTS = {
    HNL: { name: 'Honolulu airport', lat: 21.33270, lng: -157.92050 }, ITO: { name: 'Hilo airport', lat: 19.71430, lng: -155.03890 },
    KOA: { name: 'Kona airport', lat: 19.73830, lng: -156.03830 }, OGG: { name: 'Kahului airport', lat: 20.89290, lng: -156.43880 },
    LIH: { name: 'Līhuʻe airport', lat: 21.97830, lng: -159.34290 },
  };
  const loose = s => s.slot === null || s.slot === undefined;
  const airport = code => {
    const k = String(code || '').trim().toUpperCase();
    return AIRPORTS[k] ? Object.assign({ code: k }, AIRPORTS[k]) : null;
  };

  // ── Minutes between two places ───────────────────────────────────────
  const spot = p => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`;
  const pair = (a, b) => `${spot(a)}>${spot(b)}`;
  // Compared with OSRM on a few drives around Oahu: it can be 5 minutes out, so it is always shown as "About".
  const rough = (a, b) => Math.round(3 + P.metres(a, b) / 1000 * 1.6);
  function leg(a, b, known) {
    const far = P.metres(a, b);
    if (far < WALK) return { min: Math.max(1, Math.round(far * 1.3 / 75)), walk: true, rough: false };
    const got = a.priv || b.priv ? undefined : known && known[pair(a, b)];
    return got === undefined ? { min: rough(a, b), walk: false, rough: true } : { min: got, walk: false, rough: false };
  }

  // ── A day, cut at its flights ────────────────────────────────────────
  // stops:   { key, slot, span, at: {lat, lng, priv} or null, held }. One with no
  //          time has a null slot, and `pos`: its place among the rest, in minutes
  //          only so that it sorts with them (assets/dayorder.js). For those the
  //          order is all that is known, and all that is ever changed.
  // flights: { at, until (minutes in the day), from, to, done }. One that is done
  //          still cuts the day in two, but nobody drives from or to its airport.
  // homes:   where the family is staying, when it is marked
  // Returns { driven, all }: every part, and those with somewhere to drive to. A
  // part is { stops, start, end, landed, leaves }: each part is driven on its
  // own, so there is never a line over the sea. `landed` and `leaves` are the
  // flights at either end of it.
  function parts(stops, flights, homes, dayStart) {
    const min = s => (loose(s) ? s.pos : dayStart + s.slot * SLOT);
    const list = stops.slice().sort((a, b) => min(a) - min(b) || loose(a) - loose(b));
    const cuts = flights.filter(f => typeof f.at === 'number').sort((a, b) => a.at - b.at);
    const out = [];
    let from = null, landed = null;
    cuts.concat(null).forEach(f => {
      const mine = [];
      while (list.length && (!f || min(list[0]) < f.at)) mine.push(list.shift());
      const to = f && !f.done ? airport(f.from) : null;
      out.push({ stops: mine, start: from, end: to, landed, leaves: f });
      landed = f;
      from = f && !f.done ? airport(f.to) : null;
    });
    const driven = out.filter(p => p.stops.some(s => s.at)).map(p => {
      const pinned = p.stops.filter(s => s.at);
      const home = s => homes.map(h => [P.metres(h, s.at), h]).filter(x => x[0] < 60000).sort((a, b) => a[0] - b[0]).map(x => x[1])[0] || null;
      // Landing somewhere, or flying out of it, only counts when it is near the stops.
      const near = (x, s) => (x && P.metres(x, s.at) < 200000 ? x : null);
      const first = pinned[0], last = pinned[pinned.length - 1];
      p.start = p.landed ? near(p.start, first) : home(first);
      p.end = p.leaves ? near(p.end, last) : home(last);
      return p;
    });
    return { driven, all: out };
  }

  // The drives of one part, in the order given. A stop with no pin is passed
  // over: `before` is the next pinned stop, and `gap` the free time ahead of it,
  // null when either end of it has no time.
  function legs(part, order, known) {
    const out = [];
    let at = part.start, end = null;
    order.forEach(s => {
      if (s.at) {
        if (at) out.push(Object.assign(leg(at, s.at, known), { to: s.key, gap: end === null || loose(s) ? null : (s.slot - end) * SLOT }));
        at = s.at;
        end = loose(s) ? null : s.slot + s.span;
      } else if (loose(s)) end = null;
      else if (end !== null) end += s.span;
    });
    if (part.end && at && at !== part.start) out.push(Object.assign(leg(at, part.end, known), { to: null, gap: null }));
    return out;
  }
  const driving = ls => ls.reduce((n, l) => n + (l.walk ? 0 : l.min), 0);
  const moving = ls => ls.reduce((n, l) => n + l.min, 0);
  const squeeze = ls => ls.reduce((n, l) => n + (l.gap === null ? 0 : Math.max(0, l.min - l.gap)), 0);

  // ── A better order ───────────────────────────────────────────────────
  // Stops that are `held` stay exactly where they are. The rest are put in
  // every order that fits around them, and the least driving wins. Each hour a
  // stop is moved by counts as a minute of driving, so breakfast does not end
  // up at night to save a minute, and of two equal routes the one nearer to the
  // plan is offered. The day keeps its first start and its last finish.
  // A stop with no time takes up none, so it can go anywhere between the others.
  function best(part, known) {
    const all = part.stops, free = all.filter(s => !s.held && s.at), n = free.length;
    if (n < 2 || n > MOST) return null;
    const timed = all.filter(s => !loose(s)), fixed = all.filter(s => !free.includes(s));
    const start = timed.length ? Math.min(...timed.map(s => s.slot)) : 0, finish = timed.length ? Math.max(...timed.map(s => s.slot + s.span)) : 0;
    // One that stays put with no time splits the day where the next timed one starts.
    const from0 = s => { if (!loose(s)) return s.slot; const next = all.slice(all.indexOf(s) + 1).find(x => !loose(x)); return next ? next.slot : finish; };
    const size = s => (loose(s) ? 0 : s.span);
    // The free stretches: before, between and after what stays put.
    const wins = [];
    let from = start;
    fixed.forEach(f => { wins.push({ from, to: from0(f), then: f }); from = from0(f) + size(f); });
    wins.push({ from, to: finish, then: null });
    const cap = wins.map(w => w.to - w.from), want = free.map(s => (loose(s) ? s.pos / SLOT : (O.minutes(s.slot)) / SLOT));
    // One with no time may pass others, but each it passes has to be worth it, and
    // passing something with a time (dinner, a booking) has to be worth more.
    const past = fixed.map(f => (loose(f) ? 1 : 5)), from1 = free.map(s => all.slice(0, all.indexOf(s)).filter(x => fixed.includes(x)).length);
    const passing = (j, w) => { let c = 0; if (loose(free[j])) for (let i = Math.min(w, from1[j]); i < Math.max(w, from1[j]); i++) c += past[i]; return c; };
    const usual = free.filter(s => !loose(s)).map(s => s.slot);   // the times there are to give out, in order

    const nodes = free.map(s => s.at).concat(fixed.map(f => f.at));
    const cost = new Map();
    const go = (a, b) => {   // a, b: a node's number, -1 for the start, -2 for the end
      const k = a * 64 + b;
      if (!cost.has(k)) {
        const p = a === -1 ? part.start : nodes[a], q = b === -2 ? part.end : nodes[b];
        cost.set(k, p && q ? leg(p, q, known).min : 0);
      }
      return cost.get(k);
    };
    // Every way to have got this far that could still win: which window, which
    // stops are used, where we are, and how much of the window is taken.
    let level = new Map([['0|0|-1|0', { w: 0, mask: 0, at: -1, used: 0, c: 0, back: null }]]);
    const keep = (map, s) => { const k = `${s.w}|${s.mask}|${s.at}|${s.used}`, old = map.get(k); if (!old || s.c < old.c - 1e-9) map.set(k, s); };
    let rank = 0, end = null;
    for (;;) {
      // Moving on past what stays put, one at a time, without using a stop.
      for (let w = 0; w < wins.length - 1; w++) {
        [...level.values()].filter(s => s.w === w).forEach(s => {
          const f = wins[w].then, i = f.at ? n + fixed.indexOf(f) : s.at;
          keep(level, { w: w + 1, mask: s.mask, at: i, used: 0, c: s.c + (f.at ? go(s.at, i) : 0), back: s, pick: null });
        });
      }
      if (rank === n) {
        [...level.values()].filter(s => s.w === wins.length - 1).forEach(s => { const c = s.c + (part.end ? go(s.at, -2) : 0); if (!end || c < end.c - 1e-9) end = Object.assign({}, s, { c }); });
        break;
      }
      const next = new Map();
      level.forEach(s => free.forEach((x, j) => {
        if (s.mask >> j & 1 || s.used + size(x) > cap[s.w]) return;
        keep(next, { w: s.w, mask: s.mask | 1 << j, at: j, used: s.used + size(x), c: s.c + go(s.at, j) + Math.abs(want[rank] - want[j]) * SLOT / 60 + passing(j, s.w), back: s, pick: j });
      }));
      level = next;
      rank++;
    }
    if (!end) return null;
    const groups = wins.map(() => []);
    for (let s = end; s; s = s.back) if (s.pick !== null && s.pick !== undefined) groups[s.w].unshift(free[s.pick]);

    // Times. The first stop starts when the first one did, and so on, but each
    // drive gets the half hours it needs first. When a stretch is too full for
    // that, the longest drives get theirs.
    const placed = [];
    let k = 0, at = part.start;
    groups.forEach((g, w) => {
      const then = wins[w].then && wins[w].then.at;
      const stops = g.map(s => s.at).concat(then || []);
      let spare = cap[w] - g.reduce((m, s) => m + size(s), 0);
      const need = stops.map((p, i) => {
        const from = i ? stops[i - 1] : at, drive = from && !(w === 0 && i === 0) ? leg(from, p, known).min : 0;
        return { drive, slots: drive > 5 ? Math.ceil((drive - 5) / SLOT) : 0 };
      });
      need.slice().sort((a, b) => b.drive - a.drive).forEach(x => { x.slots = Math.min(x.slots, spare); spare -= x.slots; });
      let t = wins[w].from;
      g.forEach((s, i) => {
        // Waiting for its usual time uses up only what nobody needs.
        const soonest = t + need[i].slots;
        if (loose(s)) { placed.push(Object.assign({}, s)); t = soonest; return; }
        const slot = Math.max(soonest, Math.min(usual[k], soonest + spare));
        spare -= slot - soonest;
        placed.push(Object.assign({}, s, { slot }));
        t = slot + s.span;
        k++;
      });
      if (wins[w].then) placed.push(Object.assign({}, wins[w].then));
      if (stops.length) at = stops[stops.length - 1];
    });
    return placed;
  }

  // The whole day: what it is now and, when it is worth the trouble, what it could be.
  function plan(day, known) {
    const { driven: ps, all } = parts(day.stops, day.flights || [], day.homes || [], day.dayStart);
    const now = ps.map(p => legs(p, p.stops, known));
    const out = { parts: ps, legs: now, min: now.reduce((m, l) => m + driving(l), 0), rough: now.some(l => l.some(x => x.rough)), better: null };
    const order = ps.map(p => best(p, known) || p.stops);
    const then = ps.map((p, i) => legs(p, order[i], known));
    const sum = (f, x) => x.reduce((m, l) => m + f(l), 0);
    const saves = sum(moving, now) - sum(moving, then);
    if (saves >= 10 && saves >= sum(moving, now) * 0.1 && sum(squeeze, then) <= sum(squeeze, now) + 10) {
      const was = new Map(day.stops.map(s => [s.key, s]));
      // The day as one list again, flights and all, so the stops with no time can
      // be given places that read in the new order.
      const whole = [];
      all.forEach(p => {
        const i = ps.indexOf(p);
        (i === -1 ? p.stops : order[i]).forEach(s => whole.push(loose(s) ? { at: s.key, pos: s.pos, s } : { timed: true, pos: day.dayStart + s.slot * SLOT, s }));
        if (p.leaves) whole.push({ timed: true, pos: p.leaves.at });
      });
      const places = O.settle(whole);
      whole.forEach(x => { if (places.has(x.at)) x.s = Object.assign({}, x.s, { pos: places.get(x.at) }); });
      out.better = {
        order, legs: then, min: sum(driving, then), saves, all: whole.filter(x => x.s).map(x => x.s),
        moves: order.flat().filter(s => !loose(s) && was.get(s.key).slot !== s.slot).map(s => ({ key: s.key, from: was.get(s.key).slot, to: s.slot })),
        places: [...places].map(([key, to]) => ({ key, from: was.get(key).pos, to })),
      };
      if (!out.better.moves.length && !out.better.places.length) out.better = null;
    }
    return out;
  }

  // ── The route server ─────────────────────────────────────────────────
  // Kept on the phone: minutes by pair, and lines by the stops they join.
  const STORE = 'bp_routes', LINES = 30, PAIRS = 1500;
  let kept = null, last = 0, line = Promise.resolve();
  function memory() {
    if (kept) return kept;
    try { kept = JSON.parse(root.localStorage.getItem(STORE)); } catch (e) { /* blocked or spoiled: start again */ }
    if (!kept || typeof kept !== 'object' || !kept.min || !kept.line) kept = { min: {}, line: {} };
    return kept;
  }
  function remember() {
    const trim = (o, most) => { const k = Object.keys(o); k.slice(0, Math.max(0, k.length - most)).forEach(x => { delete o[x]; }); };
    trim(kept.min, PAIRS); trim(kept.line, LINES);
    try { root.localStorage.setItem(STORE, JSON.stringify(kept)); } catch (e) { /* full: it will be asked again */ }
  }
  // One at a time, at least a second apart. `still` says whether anyone is waiting.
  function ask(url, still) {
    const job = line.then(async () => {
      const wait = last + 1100 - Date.now();
      if (wait > 0) await new Promise(done => setTimeout(done, wait));
      if (still && !still()) throw new Error('not needed');
      last = Date.now();
      const stop = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = setTimeout(() => stop && stop.abort(), 9000);
      try {
        const r = await root.fetch(url, stop ? { signal: stop.signal } : {});
        const d = r.ok ? await r.json() : null;
        if (!d || d.code !== 'Ok') throw new Error(`route server: ${r.status}`);
        return d;
      } finally { clearTimeout(timer); }
    });
    line = job.catch(() => {});
    return job;
  }
  const unique = ps => [...new Map(ps.map(p => [spot(p), p])).values()];
  const open = p => p && !p.priv;

  // Minutes between every two of these places. True when all of it is known.
  async function learn(places, still) {
    const m = memory().min, ps = unique(places.filter(open));
    const all = () => ps.every(a => ps.every(b => a === b || P.metres(a, b) < WALK || m[pair(a, b)] !== undefined));
    if (all()) return true;
    const d = await ask(`${HOST}/table/v1/driving/${ps.map(spot).join(';')}?annotations=duration`, still);
    ps.forEach((a, i) => ps.forEach((b, j) => {
      const s = d.durations && d.durations[i] && d.durations[i][j];
      if (i !== j && typeof s === 'number') m[pair(a, b)] = Math.max(1, Math.round(s / 60));
    }));
    remember();
    return all();
  }

  // What to draw: runs of road between places that may be sent, and straight
  // dashes for the rest. Without an answer, everything is dashes.
  function runs(part, order) {
    const ps = [part.start].concat(order.map(s => s.at), part.end).filter(Boolean);
    const out = [];
    ps.forEach((p, i) => {
      if (!i) return;
      const road = open(ps[i - 1]) && open(p), prev = out[out.length - 1];
      if (road && prev && prev.road) prev.ps.push(p); else out.push({ road, ps: [ps[i - 1], p] });
    });
    return out;
  }
  const lineKey = ps => ps.map(spot).join(';');
  const drawn = ps => { const s = memory().line[lineKey(ps)]; return s ? unpack(s) : null; };
  async function trace(ps, still) {
    const k = lineKey(ps);
    if (memory().line[k]) return;
    const d = await ask(`${HOST}/route/v1/driving/${k}?overview=simplified&geometries=polyline`, still);
    if (!d.routes || !d.routes[0] || typeof d.routes[0].geometry !== 'string') throw new Error('route server: no line');
    memory().line[k] = d.routes[0].geometry;
    remember();
  }
  // Google's polyline format, which OSRM answers in.
  function unpack(s) {
    const out = [];
    let i = 0, lat = 0, lng = 0;
    const step = () => { let r = 0, shift = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << shift; shift += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
    while (i < s.length) { lat += step(); lng += step(); out.push([lat / 1e5, lng / 1e5]); }
    return out;
  }

  const api = { plan, runs, learn, trace, drawn, known: () => memory().min, airport, rough, unpack, SLOT, forget() { kept = null; last = 0; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BeachRoute = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
