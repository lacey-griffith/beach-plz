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
  const isle = p => (P.isleOf ? P.isleOf(p) : undefined);   // missing from an older places.js, which a phone can hold just after an update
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
  const guess = (a, b) => 3 + P.metres(a, b) / 1000 * 1.6;
  const rough = (a, b) => Math.round(guess(a, b));
  // `min` is what the map says. `exact` is what orders are compared by: a zigzag
  // in town is made of three minute hops, and rounding each of them hides it.
  function leg(a, b, known) {
    const far = P.metres(a, b), is = (exact, walk, isRough) => ({ min: Math.max(1, Math.round(exact)), exact, walk, rough: isRough });
    if (far < WALK) return is(far * 1.3 / 75, true, false);
    const got = a.priv || b.priv ? undefined : known && known[pair(a, b)];
    return got === undefined ? is(guess(a, b), false, true) : is(got, false, false);
  }

  // ── A day, cut at its flights ────────────────────────────────────────
  // stops:   { key, slot, span, at: {lat, lng, priv} or null, still, lock, open }
  //   slot   the half hour it starts in, or null for one with no time. That one
  //          has `pos`: its place among the rest, in minutes only so that it sorts
  //          with them (assets/dayorder.js). The order is all that is known of it.
  //   still  done, or already behind us: nobody drives to it and it is not moved
  //   off    a backup, or skipped: also `still`, and its time is free time
  //   lock   'here' keeps its place in the day's order, and a part of the day
  //          ('am', 'pm', 'eve', 'breakfast', 'lunch', 'dinner') keeps it there.
  //          A stop with a time needs none: it keeps its time.
  //   open   when the place is open that day, [[from, to], ...] in minutes: [] is
  //          closed all day, null is not known
  //   unsure it has opening hours, but what they are that day isn't known, or the
  //          day is a holiday: never moved, as nobody can say it would be open
  // flights: { at, landsAt (minutes in the day), from, to, done }. One that is done
  //          still cuts the day in two, but nobody drives from or to its airport.
  // homes:   where the family is staying, when it is marked
  // now:     minutes in the day, only when the day is today
  // Returns { driven, all }: every part, and those with somewhere to drive to. A
  // part is { stops, start, end, landed, leaves, from }: each part is driven on
  // its own, so there is never a line over the sea. `landed` and `leaves` are the
  // flights at either end of it, and `from` is when it sets off.
  const SET_OFF = 9 * 60, EARLY = 8 * 60;
  const AHEAD = 90;           // minutes at the airport before a flight, when nobody has said
  function parts(day) {
    const { dayStart, homes = [] } = day, now = typeof day.now === 'number' ? day.now : null;
    const min = s => (loose(s) ? s.pos : dayStart + s.slot * SLOT);
    const list = day.stops.slice().sort((a, b) => min(a) - min(b) || loose(a) - loose(b));
    const cuts = (day.flights || []).filter(f => typeof f.at === 'number').sort((a, b) => a.at - b.at);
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
      // The nearest stay they could drive from: near by, or anywhere on the same
      // island, since a beach two hours off is still a day out from there.
      const home = s => homes.map(h => [P.metres(h, s.at), h]).filter(x => x[0] < 60000 || (isle(s.at) && isle(x[1]) === isle(s.at))).sort((a, b) => a[0] - b[0]).map(x => x[1])[0] || null;
      // Landing somewhere, or flying out of it, only counts when it is near the stops.
      const near = (x, s) => (x && P.metres(x, s.at) < 200000 ? x : null);
      const first = pinned[0], last = pinned[pinned.length - 1];
      p.start = p.landed ? near(p.start, first) : home(first);
      p.end = p.leaves ? near(p.end, last) : home(last);
      // Part way through today, the drive goes on from the last stop ticked off.
      const been = now === null ? [] : p.stops.filter(s => s.done && s.spot);
      if (been.length) { const s = been[been.length - 1]; p.start = Object.assign({}, s.spot, { been: s.key }); }
      p.from = setsOff(p, dayStart, now);
      return p;
    });
    return { driven, all: out };
  }
  // Around nine, unless something says otherwise: a flight that lands later, or a
  // stop with an earlier time. On the day itself it is the clock, from eight on.
  function setsOff(p, dayStart, now) {
    let t = SET_OFF;
    if (p.landed && !p.landed.done) t = (typeof p.landed.landsAt === 'number' && p.landed.landsAt > p.landed.at ? p.landed.landsAt : p.landed.at + 60) + 30;
    else if (p.landed) t = p.landed.at + 60;
    else {
      const ahead = p.stops.filter(s => !s.still), i = ahead.findIndex(s => !loose(s));
      if (i !== -1) {
        // A full morning before lunch is no reason to get a family up at dawn. Only
        // a day that begins with its time is.
        const lead = ahead.slice(0, i).reduce((n, s) => n + s.span * SLOT + 15, 45);
        t = Math.max(i ? EARLY : 0, Math.min(t, dayStart + ahead[i].slot * SLOT - lead));
      }
    }
    return now === null ? t : Math.max(now, p.landed ? t : Math.min(t, EARLY));
  }

  // The drives of one part, in the order given. A stop with no pin is passed
  // over: `before` is the next pinned stop, and `gap` the free time ahead of it,
  // null when either end of it has no time.
  function legs(part, order, known) {
    const out = [];
    let at = part.start, end = null;
    order.forEach(s => {
      if (s.off) return;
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
  const driving = ls => ls.reduce((n, l) => n + (l.walk ? 0 : l.exact), 0);
  const moving = ls => ls.reduce((n, l) => n + l.exact, 0);

  // ── Going through a day ──────────────────────────────────────────────
  // Most stops have no time, so this works one out from the drives and how long
  // each stop takes. It is a guess, used to keep a market from being reached
  // after it has closed, and it is never saved or shown as the plan's time.
  // When a stop may begin: not before `from`, and by `last`.
  const WHEN = {
    breakfast: { from: 0, last: 10 * 60 + 30 }, am: { from: 0, last: 11 * 60 + 30 }, lunch: { from: 11 * 60, last: 14 * 60 },
    pm: { from: 12 * 60, last: 16 * 60 + 30 }, dinner: { from: 17 * 60, last: 20 * 60 }, eve: { from: 17 * 60, last: 24 * 60 },
  };
  // What each thing is worth in minutes of driving when orders are compared.
  const WORTH = { wait: .5, short: 1, cut: 200, late: 3, shut: 600, maybe: 20, missed: 1200, swap: .1, pass: 3 };
  // One stop: when it starts and ends, what it costs, and what is wrong with it.
  //   'shut' it has closed by then   'closed' not open at all that day
  //   'missed' too late for the part of the day it is locked to
  //   'late' after its own time      'short' closes before the visit is over
  //   'early' its own time is before it opens
  //   'maybe' it has usually closed by then, on a holiday nobody has posted hours
  //   for. Those hours are a hint: worth a little driving, and never a promise.
  // `until` is the hour that is in the way, and `own` says that the stop is
  // reached in time for the time somebody gave it, so the trouble is that time.
  // One with a time starts then, or when they get there if that is later. It can't
  // be moved, so its hours only count against an order that makes it late.
  function timedVisit(s, arrive, at, out) {
    const lasts = s.span * SLOT, need = Math.min(lasts, SLOT), late = Math.max(0, arrive - at), open = Array.isArray(s.open) ? s.open : null;
    const fit = t => open.find(([, to]) => t + need <= to);
    let begin = at + late;
    Object.assign(out, { cost: late * WORTH.late, wrong: late > 5 ? 'late' : '', own: late <= 5, at });
    if (open && !open.length) out.wrong = out.wrong || 'closed';
    else if (open && !fit(begin)) {
      out.wrong = s.maybe ? 'maybe' : 'shut';
      out.until = open[open.length - 1][1];
      if (fit(at)) out.cost += s.maybe ? WORTH.maybe : WORTH.shut;
    } else if (open) {
      const [from, to] = fit(begin);
      if (from - begin > 5) { out.wrong = 'early'; out.until = from; }
      begin = Math.max(begin, from);
      if (begin + lasts - to > 10 && out.wrong !== 'early') { out.wrong = out.wrong || 'short'; out.until = to; }
    }
    return Object.assign(out, { begin, end: begin + lasts });
  }
  function visit(s, arrive, dayStart) {
    const lasts = s.span * SLOT, out = { key: s.key, arrive, cost: 0, wait: 0, over: 0, wrong: '', until: null };
    if (s.still) return Object.assign(out, { begin: arrive, end: arrive });
    if (!loose(s)) {
      return timedVisit(s, arrive, dayStart + s.slot * SLOT, out);
    }
    const w = WHEN[s.lock];
    let begin = Math.max(arrive, w ? w.from : 0);   // waiting for dinner time is no waste
    if (w && begin > w.last) { out.cost += WORTH.missed + (begin - w.last) * 2; out.wrong = 'missed'; }
    if (Array.isArray(s.open)) {
      const need = Math.min(lasts, SLOT), fits = s.open.find(([, to]) => begin + need <= to);
      if (!s.open.length) { out.cost += WORTH.shut; out.wrong = 'closed'; } else if (!fits) {
        const over = begin - s.open[s.open.length - 1][1] + need;
        out.cost += s.maybe ? Math.min(WORTH.maybe, over) : WORTH.shut + Math.min(600, over);
        if (!out.wrong) out.wrong = s.maybe ? 'maybe' : 'shut';
        out.until = s.open[s.open.length - 1][1];
      } else {
        out.wait = Math.max(0, fits[0] - begin);
        out.cost += out.wait * WORTH.wait;
        begin = Math.max(begin, fits[0]);
        const over = Math.max(0, begin + lasts - fits[1]);
        out.over = over;
        out.cost += over * WORTH.short + (over && !s.maybe ? WORTH.cut : 0);
        if (over > 10 && !out.wrong) { out.wrong = 'short'; out.until = fits[1]; }
        // The whole visit is counted even when it is cut short, or arriving just
        // before closing would look like a way to save time.
        return Object.assign(out, { begin, end: begin + lasts });
      }
    }
    return Object.assign(out, { begin, end: begin + lasts });
  }
  const minutes = (a, b, known) => (a && b ? leg(a, b, known).exact : 0);
  // A whole part in one order: every visit, and what it comes to.
  function walk(part, order, known, dayStart) {
    let t = part.from, at = part.start, cost = 0;
    const visits = order.map((s, i) => {
      const go = s.at ? minutes(at, s.at, known) : 0, v = visit(s, t + go, dayStart);
      const over = order.slice(i + 1).filter(x => part.stops.indexOf(x) < part.stops.indexOf(s));
      cost += go + v.cost + over.reduce((n, x) => n + (loose(x) && loose(s) ? WORTH.swap : WORTH.pass), 0);
      if (s.at) at = s.at;
      t = v.end;
      return v;
    });
    const go = part.end ? minutes(at, part.end, known) : 0;
    return { visits, back: t + go, late: flightCost(part, t + go), cost: cost + go };
  }
  // When to be at the airport: `ahead` minutes before the flight when the crew has
  // set a time for it, and an hour and a half otherwise.
  const isSet = f => typeof f.ahead === 'number' && f.ahead > 0;
  const beThere = f => f.at - (isSet(f) ? f.ahead : AHEAD);
  const flightCost = (part, t) => (part.leaves && !part.leaves.done && part.end ? Math.max(0, t - beThere(part.leaves)) * WORTH.late : 0);
  // The flights the day drives to: when it would get to the airport, how late that
  // is, and when to leave the last stop, { stop, by }, to be there in time.
  // `there` is when that stop would begin: past `by`, and the day is one too long.
  // `ready` is the time the crew set for being at the airport, or null.
  function catches(parts, order, ls, ws) {
    return parts.map((p, i) => {
      if (!p.leaves || p.leaves.done || !p.end || !p.end.code) return null;
      const go = ls[i].find(l => !l.to), last = order[i].filter(s => s.at).pop();
      return { at: p.leaves.at, name: p.end.name, back: ws[i].back, late: ws[i].back - beThere(p.leaves), ready: isSet(p.leaves) ? beThere(p.leaves) : null, stop: last && last.key, there: last ? ws[i].visits.find(v => v.key === last.key).begin : null, by: beThere(p.leaves) - (go ? go.exact : 0) };
    }).filter(Boolean);
  }
  const WRONG = ['shut', 'missed', 'late'];
  const wrongs = w => w.visits.filter(v => WRONG.includes(v.wrong)).length;

  // ── A better order ───────────────────────────────────────────────────
  // Every order that keeps what has to be kept: a stop with a time stays at it,
  // one locked 'here', done, or with no pin keeps its place in the count, and the
  // rest go anywhere. Least cost wins, where cost is minutes on the move plus
  // what WORTH says: a place that has closed, a morning stop that is not in the
  // morning, waiting for a door to open. Putting two stops the other way round
  // costs a little, so of two equal routes the one nearer to the plan wins.
  // `held` are keys that also keep their place in the count.
  function best(part, known, dayStart, held = []) {
    const all = part.stops, n = all.length;
    const fixed = all.map(s => s.still || held.includes(s.key) || (loose(s) && (!s.at || s.lock === 'here')));
    const free = all.filter((s, i) => loose(s) && !fixed[i]).length;
    if (!free || n < 2) return null;
    if (free > MOST || n > 20) return undefined;
    const spots = all.map(s => s.at).concat(part.start || null), from = n;
    const drive = spots.map(a => all.map(s => (s.at && a ? minutes(a, s.at, known) : 0))), home = spots.map(a => (part.end && a ? minutes(a, part.end, known) : 0));
    const earlier = all.map((s, j) => all.map((x, i) => (i < j ? (loose(x) && loose(s) ? WORTH.swap : WORTH.pass) : 0)));
    const timed = all.map((s, i) => i).filter(i => !loose(all[i]) && !fixed[i]);
    // `level` holds every way of having made the first r stops that could still
    // win: which ones, where that leaves us, how late it is and what it has cost.
    let level = new Map([[`0|${from}`, [{ t: part.from, c: 0, j: -1, at: from, mask: 0, back: null }]]]);
    for (let r = 0; r < n; r++) {
      const next = new Map();
      level.forEach(ways => ways.forEach(w => {
        const due = timed.find(i => !(w.mask >> i & 1));
        for (let j = 0; j < n; j++) {
          if (w.mask >> j & 1 || (fixed[r] ? j !== r : fixed[j]) || (!loose(all[j]) && !fixed[j] && j !== due)) continue;
          const s = all[j], go = drive[w.at][j], v = visit(s, w.t + go, dayStart);
          let c = w.c + go + v.cost;
          for (let i = 0; i < j; i++) if (!(w.mask >> i & 1)) c += earlier[j][i];
          const mask = w.mask | 1 << j, at = s.at ? j : w.at, k = `${mask}|${at}`, there = next.get(k);
          // Being there sooner is worth having unless it cost more: an early start
          // can at most be spent waiting.
          const beats = (a, b) => a.t <= b.t && a.c + (b.t - a.t) * WORTH.wait <= b.c + 1e-9;
          const way = { t: v.end, c, j, at, mask, back: w };
          if (!there) next.set(k, [way]);
          else if (!there.some(x => beats(x, way))) { const left = there.filter(x => !beats(way, x)); left.push(way); next.set(k, left); }
        }
      }));
      level = next;
    }
    let end = null;
    level.forEach(ways => ways.forEach(w => { const go = home[w.at], c = w.c + go + flightCost(part, w.t + go); if (!end || c < end.c - 1e-9) end = { c, w }; }));
    if (!end) return null;
    const order = [];
    for (let w = end.w; w.back; w = w.back) order.unshift(all[w.j]);
    return order;
  }

  // The whole day: what it is now and, when there is one, a better order. The
  // day's own order is the one that counts; this is only ever a suggestion, and
  // one is made only when
  //   - every stop it moves is open for the whole of its visit. A stop whose hours
  //     aren't known, or that is closed all day, keeps its place. So does one that
  //     the best order would move to where it doesn't fit.
  //   - it keeps a stop from being missed, or comes out at least WORTHWHILE
  //     minutes ahead once driving, waiting at a closed door and the rest are added
  //     up. Less than that is within the guesswork. The bar is the same for every
  //     day: it used to rise with the day's driving, and one long drive then hid
  //     every zigzag at the other end of it.
  // Saving is only claimed when it is sure. With the drive from or to where they
  // are staying not known, an order that starts or ends far away looks shorter
  // than it is, so the first or last stop is held and the rest goes round it.
  const WORTHWHILE = 5;
  const fits = v => !v.over && !['shut', 'closed', 'maybe'].includes(v.wrong);
  function better(p, was, known, dayStart) {
    const pinned = p.stops.filter(s => s.at && !s.still), ends = [!p.start && pinned[0], !p.end && pinned[pinned.length - 1]].filter(Boolean).map(s => s.key);
    const before = new Map(was.visits.map(v => [v.key, v]));
    const held = p.stops.filter(s => loose(s) && (s.unsure || (Array.isArray(s.open) && !s.open.length))).map(s => s.key);
    // One that is where it was is fine when it was no better off before.
    const wont = (o, w) => o.filter((s, i) => loose(s) && !s.still && !fits(w.visits[i]) && (p.stops[i] !== s || fits(before.get(s.key)))).map(s => s.key);
    function within(more) {
      const keep = held.concat(more);
      for (;;) {
        const o = best(p, known, dayStart, keep);
        if (!o) return o;
        const w = walk(p, o, known, dayStart), bad = wont(o, w).filter(k => !keep.includes(k));
        if (!bad.length) return wont(o, w).some(k => !held.includes(k)) ? null : { o, w };
        keep.push(...bad);
      }
    }
    const any = within([]);
    if (!any) return any;
    if (wrongs(any.w) < wrongs(was)) return any.o;
    const x = ends.length ? within(ends) : any;
    if (!x) return null;
    // A minute sooner at the airport counts for three when orders are made, so it
    // is weighed by itself here: three minutes are still only three.
    const gains = was.cost - x.w.cost >= WORTHWHILE || (was.late - x.w.late) / WORTH.late >= 2 * WORTHWHILE;
    return wrongs(x.w) === wrongs(was) && gains ? x.o : null;
  }
  function plan(day, known) {
    const { driven: ps, all } = parts(day), dayStart = day.dayStart;
    const now = ps.map(p => legs(p, p.stops, known)), walks = ps.map(p => walk(p, p.stops, known, dayStart));
    const waiting = m => [...m.values()].reduce((n, v) => n + v.wait, 0);
    const seen = ws => new Map(ws.flatMap(w => w.visits.map(v => [v.key, v])));
    const out = { parts: ps, legs: now, min: Math.round(now.reduce((m, l) => m + driving(l), 0)), rough: now.some(l => l.some(x => x.rough)), visits: seen(walks), many: false, unsure: ps.some(p => !p.start || !p.end), flights: catches(ps, ps.map(p => p.stops), now, walks), better: null };
    if (day.asIs) return out;   // only how the day's own order goes: nobody is asking for another
    const order = ps.map((p, i) => {
      const o = better(p, walks[i], known, dayStart);
      if (o === undefined) out.many = true;
      return o || p.stops;
    });
    if (order.every((o, i) => o.every((s, j) => s === ps[i].stops[j]))) return out;
    const then = ps.map((p, i) => legs(p, order[i], known)), walked = ps.map((p, i) => walk(p, order[i], known, dayStart)), after = seen(walked);
    const sum = (f, x) => x.reduce((m, l) => m + f(l), 0);
    const was = new Map(day.stops.map(s => [s.key, s]));
    // The day as one list again, flights and all, so the stops with no time can
    // be given places that read in the new order.
    const whole = [];
    all.forEach(p => {
      const i = ps.indexOf(p);
      (i === -1 ? p.stops : order[i]).forEach(s => whole.push(loose(s) ? { at: s.key, pos: s.pos, s } : { timed: true, pos: dayStart + s.slot * SLOT, s }));
      if (p.leaves) whole.push({ timed: true, pos: p.leaves.at });
    });
    const places = O.settle(whole);
    whole.forEach(x => { if (places.has(x.at)) x.s = Object.assign({}, x.s, { pos: places.get(x.at) }); });
    if (!places.size) return out;
    out.better = {
      order, legs: then, min: Math.round(sum(driving, then)), saves: Math.round(sum(moving, now) - sum(moving, then)), waits: Math.round(waiting(out.visits) - waiting(after)), all: whole.filter(x => x.s).map(x => x.s), visits: after, flights: catches(ps, order, then, walked),
      // What the day's own order would get wrong and this one does not.
      fixes: [...out.visits.values()].filter(v => WRONG.includes(v.wrong) && !WRONG.includes(after.get(v.key).wrong)).map(v => ({ key: v.key, wrong: v.wrong })),
      places: [...places].map(([key, to]) => ({ key, from: was.get(key).pos, to })),
    };
    return out;
  }

  // ── The route server ─────────────────────────────────────────────────
  // Kept on the phone: minutes by pair, and lines by the stops they join.
  // Lines are kept whole. The short form is drawn for a screen that shows all of
  // the way: on a day with one long drive it cuts every corner in town.
  const STORE = 'bp_roads', LINES = 12, PAIRS = 1500;
  let kept = null, last = 0, line = Promise.resolve();
  function memory() {
    if (kept) return kept;
    try { root.localStorage.removeItem('bp_routes'); } catch (e) { /* the old short lines, and it may be blocked */ }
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

  // Whether the phone has the minutes between every two of these places. Ones that
  // are never sent have none to wait for.
  function knows(places) {
    const m = memory().min, ps = unique(places.filter(open));
    return ps.every(a => ps.every(b => a === b || P.metres(a, b) < WALK || m[pair(a, b)] !== undefined));
  }
  // Asks for them. True when all of it is known.
  async function learn(places, still) {
    const m = memory().min, ps = unique(places.filter(open));
    const all = () => knows(places);
    if (all()) return true;
    const d = await ask(`${HOST}/table/v1/driving/${ps.map(spot).join(';')}?annotations=duration`, still);
    ps.forEach((a, i) => ps.forEach((b, j) => {
      const s = d.durations && d.durations[i] && d.durations[i][j];
      if (i !== j && typeof s === 'number') m[pair(a, b)] = Math.max(1, Math.round(s / 6) / 10);   // to a tenth: see `exact`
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
    const d = await ask(`${HOST}/route/v1/driving/${k}?overview=full&geometries=polyline`, still);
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

  const api = { plan, best, walk, runs, learn, knows, trace, drawn, known: () => memory().min, airport, rough, unpack, SLOT, forget() { kept = null; last = 0; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BeachRoute = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
