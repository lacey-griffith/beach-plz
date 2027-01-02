// The trip as rows, and the trip as the pages know it.
//
// With accounts on, a trip is kept as rows: one per stop, idea, flight, list
// item, note (supabase/migrations). The planner, Lists and the other pages
// still work with one record per trip, as they always have. This turns rows
// into that record, and turns a record a page wants to save back into the few
// rows it actually changed:
//
//   toRecord(snap)                    rows    -> the record a page is given
//   changes({ base, sent, snap })     records -> [ { t, id, set | del, ... } ]
//   toPrivate(items) / privateChanges the same for a person's own lists
//
// `base` is the record exactly as it was handed out. Whatever is the same in
// `sent` was not touched by this page, so it is not sent at all: two people
// saving at once change different rows, and a page that has never heard of
// something cannot wipe it.
//
// No browser and no network in here, so tools/beach-data.test.mjs can run it
// under node.
(function (root) {
  'use strict';
  const M = root.BeachMerge || (typeof require === 'function' ? require('./merge3.js') : null);

  const DAY_START = 8 * 60, SLOT = 30, SLOTS = 30;      // the planner's grid: 8 AM, half hours, to 11 PM
  const MEALS = ['breakfast', 'lunch', 'dinner'];
  const PALETTE = ['#C9798A', '#6FCFC4', '#E8A33D', '#7C9D5C', '#8B7BC7', '#4FA8C9', '#D97D5A', '#5FB89C', '#C77DA8', '#A8935C', '#5C8FC7', '#B85C6B'];
  const KEY_OK = /^[A-Za-z0-9_.:-]{1,80}$/;
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k);
  const eq = (a, b) => M.deepEqual(a === undefined ? null : a, b === undefined ? null : b);
  const text = v => (v === null || v === undefined ? '' : String(v));

  // ── Making text safe to show ─────────────────────────────────────────────
  // Several places in the pages put names and notes straight into markup. That
  // was one family's own typing; with accounts it is other people's, so text
  // is made harmless here, on the way in, for every page at once.
  // A < could open a tag, and a straight " could end the attribute a value sits
  // in. Both become the look-alike that can do neither.
  const clean = s => (typeof s === 'string' ? s.replace(/</g, '\u2039').replace(/"/g, '\u201d') : s);
  // List items may carry the few tags the built-in packing list uses.
  const TAG = /(<\/?(?:strong|b|em|i)>|<span class="note">|<\/span>)/;
  // The links a place or an event can carry.
  const LINKS = ['url', 'socialUrl', 'menuUrl'];
  const cleanItem = s => (typeof s === 'string' ? s.split(TAG).map((x, i) => (i % 2 ? x : clean(x))).join('') : s);
  // Never shown as markup, and a door code or a password has to stay exactly
  // what was typed.
  const EXACT = /^(doorCode|wifi|wifiPw|notes)(_[234])?$/;
  const NOT_KEYS = ['__proto__', 'constructor', 'prototype'];
  const link = s => { const t = text(s).trim(); return /^https?:\/\/[^\s"'<>`]+$/i.test(t) ? t : ''; };
  function cleanDeep(v, k) {
    if (typeof v === 'string') return /url|link|href/i.test(k || '') ? link(v) : clean(v);
    if (Array.isArray(v)) return v.map(x => cleanDeep(x, k));
    if (isObj(v)) { const o = {}; Object.keys(v).forEach(x => { if (!NOT_KEYS.includes(x)) o[clean(x).replace(/["'>]/g, '')] = cleanDeep(v[x], x); }); return o; }
    return v;
  }
  // The same on the way out, on the page's own copy. Otherwise the page and the
  // storage would hold slightly different words for one thing, and the page
  // would take the difference for somebody else's edit.
  function tidy(o, k, lists) {
    if (Array.isArray(o)) o.forEach((v, i) => { if (typeof v === 'string') o[i] = lists ? cleanItem(v) : clean(v); else tidy(v, k, lists); });
    else if (isObj(o)) Object.keys(o).forEach(x => {
      const v = o[x];
      if (typeof v !== 'string') return tidy(v, x, lists || x === 'masterChecklist');
      if (EXACT.test(x)) return;
      const t = /url|link|href/i.test(x) ? linkToSave(v) : lists ? cleanItem(v) : clean(v);
      if (t !== v) o[x] = t;
    });
    return o;
  }
  // What the tables accept as a link: people type "example.com" too.
  function linkToSave(s) {
    const t = text(s).trim();
    if (!t) return '';
    return /^https?:\/\//i.test(t) ? t.replace(/[\s"'<>`]/g, encodeURIComponent) : 'https://' + t.replace(/^\/+/, '').replace(/[\s"'<>`]/g, encodeURIComponent);
  }

  // ── Days ─────────────────────────────────────────────────────────────────
  const WD = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const parse = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text(iso)); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null; };
  const isoOf = d => d.toISOString().slice(0, 10);
  const plus = (iso, n) => { const d = parse(iso); d.setUTCDate(d.getUTCDate() + n); return isoOf(d); };
  const gap = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
  // 'mon28', as the planner names a day. The first trip used 'wed', 'thu'.
  function dayId(iso, trip) {
    const n = gap(trip.start_date, iso);
    if (Array.isArray(trip.day_ids) && n >= 0 && n < trip.day_ids.length) return String(trip.day_ids[n]);
    const d = parse(iso);
    return WD[d.getUTCDay()] + d.getUTCDate();
  }
  // The other way. A phone may still be on older dates, so days just outside
  // the trip are found as well, nearest first.
  function dayIso(id, trip) {
    const len = gap(trip.start_date, trip.end_date);
    for (let i = 0; i <= len; i++) { const iso = plus(trip.start_date, i); if (dayId(iso, trip) === id) return iso; }
    if (!/^(sun|mon|tue|wed|thu|fri|sat)\d{1,2}$/.test(id)) return null;
    for (let i = 1; i <= 200; i++) {
      for (const iso of [plus(trip.end_date, i), plus(trip.start_date, -i)]) if (dayId(iso, { start_date: iso }) === id) return iso;
    }
    return null;
  }
  function daysOf(trip) {
    const len = gap(trip.start_date, trip.end_date), out = [];
    for (let i = 0; i <= len; i++) {
      const iso = plus(trip.start_date, i), d = parse(iso), w = WD[d.getUTCDay()];
      out.push({ id: dayId(iso, trip), name: w[0].toUpperCase() + w.slice(1), date: `${MO[d.getUTCMonth()]} ${d.getUTCDate()}`,
        label: i === 0 ? 'Arrival' : i === len ? 'Checkout' : `Day ${i + 1}` });
    }
    return out;
  }

  // ── Rows -> record ───────────────────────────────────────────────────────
  const STAY = [['name', 'stay', 'name'], ['address', 'stay', 'address'], ['link', 'stay', 'link'], ['checkIn', 'stay', 'check_in'], ['checkOut', 'stay', 'check_out'],
    ['lat', 'stay', 'lat'], ['lng', 'stay', 'lng'], ['pinLat', 'stay', 'pin_lat'], ['pinLng', 'stay', 'pin_lng'], ['doorCode', 'secret', 'door_code'], ['wifi', 'secret', 'wifi'], ['wifiPw', 'secret', 'wifi_pw'], ['notes', 'secret', 'notes']];
  const stayKey = (i, f) => (i === 1 ? f : `${f}_${i}`);
  const tripId = t => t.legacy_id || t.slug;

  // `exact` leaves people as they are stored, for copying rather than showing.
  function toRecord(snap, exact) {
    const trip = snap.trip, days = daysOf(trip), rec = {};
    // Keys that have no table of their own come first, so none can stand in
    // for one that does.
    Object.keys(snap.page_data || {}).forEach(k => { if (!HANDLED.includes(k) && !NOT_KEYS.includes(k)) rec[k] = cleanDeep(snap.page_data[k], k); });

    // Who changed what (assets/changes.js). Always there, so that the first lines of
    // two phones are laid side by side and neither takes the other's place.
    if (!exact && !isObj(rec.changes)) rec.changes = {};

    const members = snap.members || [];
    rec.trip = Object.assign({}, cleanDeep(trip.extra || {}), {
      id: tripId(trip), name: clean(trip.name), emoji: clean(trip.emoji), theme: trip.theme, location: clean(trip.location), address: clean(trip.address),
      startDate: trip.start_date, endDate: trip.end_date, crew: members.map(m => clean(m.name)), actsKey: trip.acts_key || null, days,
    });
    const color = (m, i) => m.color || PALETTE[i % PALETTE.length];
    rec.people = members.map((m, i) => Object.assign(cleanDeep(m.extra || {}), { id: m.key, name: clean(m.name), color: color(m, i) }, m.phone ? { phone: m.phone } : {}));
    rec.members = members.map((m, i) => Object.assign({ id: m.key, name: clean(m.name), color: color(m, i), role: m.role },
      m.phone ? { phone: m.phone } : {}, m.join_date ? { joinDate: m.join_date } : {}, m.leave_date ? { leaveDate: m.leave_date } : {}, m.joined ? { claimedAt: Date.parse(m.claimed_at) || 1 } : {}));

    // Ideas, plus a stand-in for any stop whose idea has been deleted since:
    // without one the stop would hold its time and show nowhere.
    rec.customActs = (snap.ideas || []).map(i => {
      const a = Object.assign(cleanDeep(i.extra || {}), { id: i.id, e: clean(i.emoji), name: clean(i.name), type: i.kind, dur: Math.max(1, Math.round(i.length_min / SLOT)),
        cost: Number(i.cost) || 0, cl: i.closed_days || [], n: clean(i.note), createdBy: i.added_by || null, isCustom: true });
      if (i.address) a.addr = clean(i.address);
      if (i.url) a.url = link(i.url);
      if (i.lat !== null && i.lat !== undefined) a.lat = i.lat;
      if (i.lng !== null && i.lng !== undefined) a.lng = i.lng;
      return a;
    });
    const known = new Set(rec.customActs.map(a => a.id));

    rec.placed = {}; days.forEach(d => { rec.placed[d.id] = {}; });
    // Two people can put different stops on the same time. Both are rows and both
    // are shown. Every stop that fits at its own time gets it first, so one
    // clash never pushes the rest of the day along; only then do the others take
    // the next free time. Nothing is written, and `_shifted` says which moved.
    const shifted = [], here = new Set(members.map(m => m.key)), everyone = members.map(m => m.key), waiting = [];
    rec.anytime = {};
    (snap.stops || []).forEach(s => {
      if (/^custom-/.test(s.act_id) && !known.has(s.act_id)) {
        known.add(s.act_id);
        rec.customActs.push({ id: s.act_id, e: '', name: clean(s.title || (s.override || {}).name || 'Activity'), type: 'custom', dur: Math.max(1, Math.round(s.length_min / SLOT)), cost: 0, cl: [], n: '', createdBy: s.who || null, isCustom: true });
      }
      const loose = s.start_min === null || s.start_min === undefined;   // no time: a place in the day's list instead
      const id = dayId(s.day, trip), day = rec.placed[id] || (rec.placed[id] = {});
      let span = Math.max(1, Math.min(SLOTS, Math.round(s.length_min / SLOT)));
      const want = Math.max(0, Math.min(SLOTS - 1, Math.floor((s.start_min - DAY_START) / SLOT)));
      const whole = span;
      span = Math.min(span, SLOTS - want);   // what runs past 11 PM is kept, and drawn as far as the calendar goes
      // A stop whose people have all left the trip still shows, for everyone.
      let people = s.people || [], who = s.who || null;
      if (!exact && here.size && !people.some(k => here.has(k))) people = everyone;
      if (!exact && who && !here.has(who)) who = people.find(k => here.has(k)) || who;
      const entry = { actId: s.act_id, isStart: false, span, who, attendees: people };
      Object.assign(entry, cleanDeep(s.extra || {}), { sid: s.id });
      if (s.meal) entry.meal = s.meal;
      if (typeof s.drive === 'boolean') entry.drive = s.drive;
      if (s.done) entry.done = true;
      if (isObj(s.override) && Object.keys(s.override).length) {
        entry.override = cleanDeep(s.override);
        if (has(entry.override, 'cost')) entry.override.cost = Number(entry.override.cost) || 0;
      }
      if (loose) {
        const { isStart: _start, sid: _sid, ...plain } = entry;
        rec.anytime[s.id] = Object.assign(plain, { day: id, pos: Number(s.pos) || 0, span: Math.max(1, Math.round(s.length_min / SLOT)) });
        return;
      }
      const put = at => { for (let i = at.slot; i < at.slot + at.span; i++) day[i] = Object.assign({}, entry, { span: exact && at.span === span ? whole : at.span, isStart: i === at.slot }); };
      const free = room(day, want, span, true);
      if (free) put(free); else waiting.push({ s, id, day, want, span, put });
    });
    waiting.forEach(({ s, id, day, want, span, put }) => {
      const at = room(day, want, span);
      if (at) put(at);
      shifted.push({ id: s.id, day: id, want, slot: at ? at.slot : null, name: clean((s.override || {}).name || s.title || '') || 'A stop' });
    });

    rec.hiddenBase = []; rec.enrichment = {}; rec.ratings = {}; rec.shelved = {};
    (snap.idea_state || []).forEach(s => {
      if (s.hidden) rec.hiddenBase.push(s.id);
      if (s.lookup) rec.enrichment[s.id] = cleanDeep(s.lookup);
      if (s.ratings) rec.ratings[s.id] = cleanDeep(s.ratings);
      if (s.set_aside) rec.shelved[s.id] = cleanDeep(s.set_aside);
    });

    // Kept when nobody has it starred any more, as the planner does: a missing
    // idea would read as one this phone had never heard of.
    rec.starred = {};
    (snap.idea_stars || []).forEach(s => { const by = rec.starred[s.idea] || (rec.starred[s.idea] = {}); if (s.on) by[s.who] = true; });

    rec.meals = {}; days.forEach(d => { rec.meals[d.id] = {}; MEALS.forEach(m => { rec.meals[d.id][m] = { items: [] }; }); });
    rec.takeWith = {}; rec.masterChecklist = [];
    (snap.list_items || []).forEach(it => {
      const x = cleanDeep(it.extra || {});
      if (it.list === 'shopping') { rec.masterChecklist.push(Object.assign(x, { id: it.id, text: cleanItem(it.body), column: it.for_whom || 'all', checked: !!it.checked }, it.section ? { section: clean(it.section)} : {})); return; }
      const d = dayId(it.day, trip);
      if (it.list === 'take_with') (rec.takeWith[d] || (rec.takeWith[d] = [])).push(Object.assign(x, { id: it.id, text: clean(it.body), done: !!it.checked }));
      else {
        const day = rec.meals[d] || (rec.meals[d] = Object.fromEntries(MEALS.map(m => [m, { items: [] }])));
        day[it.meal].items.push(Object.assign(x, { id: it.id, text: clean(it.body) }));
      }
    });

    rec.condoInfo = Object.assign({ address: '', doorCode: '', wifi: '', wifiPw: '', checkIn: '', checkOut: '', notes: '', lat: null, lng: null }, cleanDeep((snap.page_data || {}).condo || {}));
    const rows = { stay: {}, secret: {} };
    (snap.stays || []).forEach(s => { rows.stay[s.id] = s; });
    (snap.stay_secrets || []).forEach(s => { rows.secret[s.id] = s; });
    // Every field of all four places is always there, empty when it is empty.
    // The planner only ever adds what it is given, so a field that was cleared
    // has to arrive as cleared or another phone would hold on to the old one.
    const count = Math.max(1, ...Object.keys(rows.stay).concat(Object.keys(rows.secret)).map(Number));
    for (let i = 1; i <= 4; i++) STAY.forEach(([f, kind, col]) => {
      const v = (rows[kind][i] || {})[col], none = f === 'lat' || f === 'lng' ? null : '';
      rec.condoInfo[stayKey(i, f)] = v === undefined || v === null ? none : f === 'link' ? link(v) : EXACT.test(f) ? v : clean(v);
    });
    rec.condoInfo.stayCount = count;

    // A day with no note says so: the planner takes a day that is missing for
    // one nobody else has touched, and would drop what was typed on this phone.
    rec.dayNotes = {}; days.forEach(d => { rec.dayNotes[d.id] = ''; });
    // Two dates can share a name when a trip has moved: the one on the trip is it.
    const inTrip = d => d >= trip.start_date && d <= trip.end_date, notes = snap.day_notes || [];
    notes.filter(n => !inTrip(n.day)).concat(notes.filter(n => inTrip(n.day))).forEach(n => { const id = dayId(n.day, trip); if (n.body || !rec.dayNotes[id]) rec.dayNotes[id] = clean(n.body); });
    rec.flights = (snap.flights || []).map(f => Object.assign(cleanDeep(f.extra || {}), { id: f.id, date: f.flight_date || '', from: clean(f.from_place), to: clean(f.to_place), num: clean(f.num),
      dep: f.departs, arr: f.arrives, nextDay: !!f.next_day, who: f.people || [], note: clean(f.note) }));
    rec.chat = (snap.chat || []).map(c => ({ who: c.who, text: clean(c.body), ts: Date.parse(c.sent_at) }));
    Object.defineProperty(rec, '_shifted', { value: shifted, enumerable: false });   // for the notice, not for saving
    return rec;
  }
  function room(day, want, span, exact) {
    const free = (s, n) => { if (s < 0 || s + n > SLOTS) return false; for (let i = s; i < s + n; i++) if (day[i]) return false; return true; };
    if (exact) return free(want, span) ? { slot: want, span } : null;
    for (let n = span; n >= 1; n--) {
      for (let s = want; s + n <= SLOTS; s++) if (free(s, n)) return { slot: s, span: n };
      for (let s = want - 1; s >= 0; s--) if (free(s, n)) return { slot: s, span: n };
    }
    return null;
  }

  // ── Record -> changed rows ───────────────────────────────────────────────
  // What differs between two small objects, as a patch: null takes a key out.
  function patch(b, s) {
    const out = {};
    new Set([...Object.keys(b || {}), ...Object.keys(s || {})]).forEach(k => {
      if (k[0] === '_' || eq((b || {})[k], (s || {})[k])) return;
      out[k] = (s || {})[k] === undefined ? null : s[k];
    });
    return out;
  }
  const without = (o, keys) => { const x = {}; Object.keys(o || {}).forEach(k => { if (!keys.includes(k)) x[k] = o[k]; }); return x; };
  function pick(b, s, map) {        // [recordKey, column, convert]
    const set = {};
    map.forEach(([k, col, conv]) => {
      if (b && eq(b[k], s[k])) return;
      if (!b && s[k] === undefined) return;
      set[col] = conv ? conv(s[k]) : s[k] === undefined ? null : s[k];
    });
    return set;
  }
  const withExtra = (set, b, s, known) => { const p = patch(without(b || {}, known), without(s, known)); if (Object.keys(p).length) set.extra = p; return set; };
  const byId = arr => new Map((Array.isArray(arr) ? arr : []).filter(x => x && x.id !== undefined).map(x => [String(x.id), x]));
  // New rows land between their neighbours, so a copied item stays by the original.
  function placer(rows) {
    const pos = new Map((rows || []).map(r => [r.id, Number(r.position) || 0]));
    let max = Math.max(0, ...pos.values());
    return (arr, i) => {
      const before = i > 0 ? pos.get(String(arr[i - 1].id)) : undefined;
      let after; for (let j = i + 1; j < arr.length && after === undefined; j++) after = pos.get(String(arr[j].id));
      const p = after === undefined ? ++max : before === undefined ? after - 1 : (before + after) / 2;
      max = Math.max(max, p); pos.set(String(arr[i].id), p);
      return p;
    };
  }

  const ENTRY = ['actId', 'isStart', 'span', 'who', 'attendees', 'sid', 'meal', 'drive', 'done', 'override'];
  // `anytime`: the stops with no time (assets/dayorder.js). They come out with a
  // null slot and a `pos`, and are otherwise the same row.
  function starts(placed, anytime) {
    const out = [];
    Object.keys(isObj(anytime) ? anytime : {}).forEach(sid => {
      const e = anytime[sid];
      if (!isObj(e) || !e.actId || !KEY_OK.test(sid)) return;
      const { day, pos, ...rest } = e;
      out.push({ day, slot: null, pos: isFinite(pos) && pos !== null ? Number(pos) : 720, e: Object.assign(rest, { sid }) });
    });
    Object.keys(placed || {}).forEach(day => Object.keys(placed[day] || {}).map(Number).sort((a, b) => a - b).forEach(slot => {
      const e = placed[day][slot];
      if (e && e.isStart && e.actId) out.push({ day, slot, e });
    }));
    return out;
  }

  // One id is one stop. If it shows up twice, the save landed but its answer got
  // lost, and the stop was moved before the page heard back: the one still where
  // the storage has it is the old one.
  function once(now, was) {
    const n = new Map(); now.forEach(x => { if (x.e.sid) n.set(x.e.sid, (n.get(x.e.sid) || 0) + 1); });
    return now.filter(x => {
      if (!(n.get(x.e.sid) > 1)) return true;
      const w = was.find(y => y.e.sid === x.e.sid);
      if (!w || w.day !== x.day || w.slot !== x.slot || w.pos !== x.pos) return true;
      n.set(x.e.sid, 1); return false;
    });
  }

  function changes({ base, sent, snap, nameOf, me, newId }) {
    const ops = [], trip = snap.trip;
    // The same new stop sent twice, because the first answer got lost on the way,
    // has to land on the same row. So its id comes from what it is and which
    // copy of the trip it was added to.
    const id = newId || ((p, day, slot, act) => `${p}${snap.rev}-${day}-${slot}-${hash(act)}`);

    // Trip details. New dates first: the days below are read against them.
    if (isObj(sent.trip) && !eq(base.trip, sent.trip)) {
      const b = base.trip || {}, s = sent.trip, set = {};
      [['name', 'name'], ['emoji', 'emoji'], ['theme', 'theme'], ['location', 'location'], ['address', 'address'], ['startDate', 'start_date'], ['endDate', 'end_date'], ['actsKey', 'acts_key']]
        .forEach(([k, col]) => { if (has(s, k) && !eq(b[k], s[k])) set[col] = s[k] === null || s[k] === undefined ? (col === 'acts_key' ? null : '') : s[k]; });
      const x = patch(without(b, ['id', 'name', 'emoji', 'theme', 'location', 'address', 'startDate', 'endDate', 'actsKey', 'crew', 'days']),
        without(s, ['id', 'name', 'emoji', 'theme', 'location', 'address', 'startDate', 'endDate', 'actsKey', 'crew', 'days']));
      // Only what this page set: a page that lacks a key has not removed it.
      Object.keys(x).forEach(k => { if (x[k] === null) delete x[k]; });
      if (Object.keys(x).length) set.extra = x;
      if (Object.keys(set).length) ops.push({ t: 'trip', set });
    }

    // People. The pages keep them under two names; a change in either counts.
    const seen = new Map();
    [['people', byId(base.people), byId(sent.people)], ['members', byId(base.members), byId(sent.members)]].forEach(([, b, s]) => s.forEach((p, k) => {
      const was = b.get(k), set = seen.get(k) || {};
      if (!was) { if (!byId(base.people).has(k) && !byId(base.members).has(k) && p.name) Object.assign(set, { name: text(p.name), color: p.color || null }); }
      else [['name', 'name'], ['color', 'color'], ['phone', 'phone'], ['joinDate', 'join_date'], ['leaveDate', 'leave_date']].forEach(([f, col]) => { if (!eq(was[f], p[f])) set[col] = p[f] || null; });
      if (Object.keys(set).length) seen.set(k, set);
    }));
    seen.forEach((set, k) => ops.push({ t: 'member', id: k, set }));

    // Ideas before the stops that use them.
    if (Array.isArray(sent.customActs)) {
      const b = byId(base.customActs), s = byId(sent.customActs), at = placer(snap.ideas), real = byId(snap.ideas);
      const F = [['name', 'name', v => text(v).trim().slice(0, 200) || 'Activity'], ['type', 'kind', v => (/^[a-z-]{1,30}$/.test(v) ? v : 'custom')], ['e', 'emoji', text], ['dur', 'length_min', v => Math.max(1, Math.round(Number(v)) || 2) * SLOT],
        ['cost', 'cost', v => Number(v) || 0], ['cl', 'closed_days', v => (Array.isArray(v) ? v.filter(x => /^[a-z0-9]+$/.test(x)) : [])], ['n', 'note', text], ['addr', 'address', v => text(v) || null], ['url', 'url', v => linkToSave(v) || null],
        ['lat', 'lat', v => (isFinite(v) && v !== null ? Number(v) : null)], ['lng', 'lng', v => (isFinite(v) && v !== null ? Number(v) : null)], ['createdBy', 'added_by', v => (KEY_OK.test(v || '') ? v : null)]];
      const known = F.map(f => f[0]).concat(['id', 'isCustom']);
      sent.customActs.forEach((a, i) => {
        if (!a || !KEY_OK.test(a.id)) return;
        const was = b.get(a.id), set = withExtra(pick(was, a, F), was, a, known);
        if (!was || (!real.has(a.id) && Object.keys(set).length)) set.position = at(sent.customActs, i);
        if (Object.keys(set).length) ops.push({ t: 'idea', id: a.id, set });
      });
      b.forEach((a, k) => { if (!s.has(k) && real.has(k)) ops.push({ t: 'idea', id: k, del: true }); });
    }

    // Stops.
    if (isObj(sent.placed)) {
      // A page from before stops could go without a time sends none and has not
      // taken any off, so theirs are left out of it altogether.
      const any = isObj(sent.anytime);
      const was = starts(base.placed, any && base.anytime), now = once(starts(sent.placed, any && sent.anytime), was);
      const bySid = new Map(was.map(x => [x.e.sid, x])), used = new Set(), pairs = [];
      const take = (n, w) => { used.add(w.e.sid); pairs.push([n, w]); };
      const left = now.filter(n => {
        const w = n.e.sid && bySid.get(n.e.sid);
        if (!w || used.has(n.e.sid)) return true;
        take(n, w); return false;
      });
      // An older page drops the id. Same idea at the same time is the same
      // stop; failing that, the one of its kind that went missing has moved.
      [(n, w) => n.day === w.day && n.slot === w.slot, () => true].forEach(same => {
        for (let i = 0; i < left.length; i++) {
          const n = left[i]; if (!n) continue;
          const w = was.find(x => !used.has(x.e.sid) && x.e.actId === n.e.actId && same(n, x));
          if (w) { take(n, w); left[i] = null; }
        }
      });
      const after = tripAfter(trip, sent.trip), rowDay = new Map((snap.stops || []).map(x => [x.id, x.day]));
      const min = s => DAY_START + s * SLOT, who = v => (KEY_OK.test(v || '') ? v : null);
      const people = e => [...new Set((Array.isArray(e.attendees) ? e.attendees : []).filter(k => KEY_OK.test(k || '')))];
      const own = o => { if (!isObj(o)) return {}; const x = Object.assign({}, o); LINKS.forEach(k => { if (has(x, k)) x[k] = linkToSave(x[k]); }); return x; };
      pairs.forEach(([n, w]) => {
        const set = {}, a = n.e, b = w.e;
        if (n.day !== w.day) { const d = dayIso(n.day, tripAfter(trip, sent.trip)); if (d) set.day = d; }
        // New dates can give a day's name to another date: the plan goes with it.
        else if (after !== trip) { const d = dayIso(n.day, after), row = rowDay.get(w.e.sid); if (d && row && d !== row && !(row >= after.start_date && row <= after.end_date)) set.day = d; }
        if (n.slot === null) { if (w.slot !== null) set.start_min = null; if (n.pos !== w.pos) set.pos = n.pos; }
        else if (n.day !== w.day || n.slot !== w.slot) { set.start_min = min(n.slot); if (w.slot === null) set.pos = null; }
        if (a.span !== b.span) set.length_min = Math.max(1, a.span) * SLOT;
        if (a.actId !== b.actId) set.act_id = a.actId;
        if (!eq(a.who, b.who)) set.who = who(a.who);
        if (!eq(a.meal, b.meal)) set.meal = a.meal || null;
        if (!eq(a.drive, b.drive)) set.drive = typeof a.drive === 'boolean' ? a.drive : null;
        if (!!a.done !== !!b.done) set.done = !!a.done;
        const o = patch(own(b.override), own(a.override)); if (Object.keys(o).length) set.override = o;
        withExtra(set, b, a, ENTRY);
        const pb = people(b), pa = people(a), add = pa.filter(k => !pb.includes(k)), del = pb.filter(k => !pa.includes(k));
        if (Object.keys(set).length || add.length || del.length) ops.push(Object.assign({ t: 'stop', id: b.sid }, Object.keys(set).length ? { set } : {}, add.length ? { people_add: add } : {}, del.length ? { people_del: del } : {}));
      });
      left.filter(Boolean).forEach(n => {
        const e = n.e, day = dayIso(n.day, tripAfter(trip, sent.trip));
        if (!day || !KEY_OK.test(e.actId)) return;
        const taken = e.sid && (bySid.has(e.sid) || used.has(e.sid));
        const sid = e.sid && KEY_OK.test(e.sid) && !taken ? e.sid : id('st-', day, n.slot === null ? 'any' : n.slot, e.actId);
        used.add(sid);
        const set = { day, ...(n.slot === null ? { start_min: null, pos: n.pos } : { start_min: min(n.slot) }), length_min: Math.max(1, Number(e.span) || 1) * SLOT, act_id: e.actId, title: text(nameOf && nameOf(e.actId)).slice(0, 200), who: who(e.who),
          meal: MEALS.concat('none').includes(e.meal) ? e.meal : null, drive: typeof e.drive === 'boolean' ? e.drive : null, done: !!e.done };
        const o = own(e.override); if (Object.keys(o).length) set.override = o;
        withExtra(set, {}, e, ENTRY);
        ops.push({ t: 'stop', id: sid, set, people_add: people(e) });
      });
      // Gone from a day this page was showing means taken off. A day the page
      // does not have at all says nothing about what is on it.
      const gone = was.filter(w => !used.has(w.e.sid) && (w.slot === null || isObj(sent.placed[w.day])));
      gone.forEach(w => ops.push({ t: 'stop', id: w.e.sid, del: true }));
    }

    // What the trip knows about each idea.
    const state = new Map(), note = (k, col, v) => { if (KEY_OK.test(k)) state.set(k, Object.assign(state.get(k) || {}, { [col]: v })); };
    if (Array.isArray(sent.hiddenBase)) {
      const b = base.hiddenBase || [];
      sent.hiddenBase.forEach(k => { if (!b.includes(k)) note(k, 'hidden', true); });
      b.forEach(k => { if (!sent.hiddenBase.includes(k)) note(k, 'hidden', false); });
    }
    [['enrichment', 'lookup'], ['ratings', 'ratings'], ['shelved', 'set_aside']].forEach(([k, col]) => {
      if (!isObj(sent[k])) return;
      const p = patch(base[k], sent[k]); Object.keys(p).forEach(x => note(x, col, p[x]));
    });
    state.forEach((set, k) => ops.push({ t: 'idea_state', id: k, set }));

    // Stars. Each person's is their own, so only theirs is ever sent.
    if (isObj(sent.starred)) Object.keys(sent.starred).forEach(k => {
      const b = (base.starred || {})[k] || {}, n = isObj(sent.starred[k]) ? sent.starred[k] : {};
      if (KEY_OK.test(k)) new Set([...Object.keys(b), ...Object.keys(n)]).forEach(who => { if (KEY_OK.test(who) && (!me || who === me) && (b[who] === true) !== (n[who] === true)) ops.push({ t: 'star', id: k, who, on: n[who] === true }); });
    });

    // Shared lists, all three kinds together: an item can only be in one.
    const flat = rec => {
      const out = [];
      if (Array.isArray(rec.masterChecklist)) rec.masterChecklist.forEach((x, i, all) => out.push({ x, i, all, list: 'shopping', where: '', set: { list: 'shopping', for_whom: x && x.column === 'buythere' ? 'all' : (x && x.column) || 'all', section: text(x && x.section), body: text(x && x.text), checked: !!(x && x.checked) }, known: ['id', 'text', 'column', 'checked', 'section'] }));
      if (isObj(rec.takeWith)) Object.keys(rec.takeWith).forEach(d => (rec.takeWith[d] || []).forEach((x, i, all) => out.push({ x, i, all, list: 'take_with', where: d, set: { list: 'take_with', day: d, body: text(x && x.text), checked: !!(x && x.done) }, known: ['id', 'text', 'done'] })));
      if (isObj(rec.meals)) Object.keys(rec.meals).forEach(d => MEALS.forEach(m => (((rec.meals[d] || {})[m] || {}).items || []).forEach((x, i, all) => out.push({ x, i, all, list: 'meal', where: d, set: { list: 'meal', day: d, meal: m, body: text(x && x.text) }, known: ['id', 'text'] }))));
      return out.filter(o => o.x && KEY_OK.test(o.x.id || ''));
    };
    {
      const b = new Map(flat(base).map(o => [o.x.id, o])), sNow = flat(sent), s = new Map(sNow.map(o => [o.x.id, o])), at = placer(snap.list_items);
      const conv = (set, day) => { if (day) { const d = dayIso(day, tripAfter(trip, sent.trip)); if (!d) return null; set.day = d; } return set; };
      s.forEach((o, k) => {
        const was = b.get(k);
        if (!o.set.body.trim()) return;
        let set = {};
        Object.keys(o.set).forEach(f => { if (!was || !eq(was.set[f], o.set[f])) set[f] = o.set[f]; });
        withExtra(set, was && was.x, o.x, o.known);
        if (!was) set.position = at(o.all, o.i);
        if (Object.keys(set).length && (set = conv(set, set.day))) ops.push({ t: 'item', id: k, set });
      });
      const there = o => (o.list === 'shopping' ? Array.isArray(sent.masterChecklist) : o.list === 'take_with' ? isObj(sent.takeWith) && Array.isArray(sent.takeWith[o.where]) : isObj(sent.meals) && isObj(sent.meals[o.where]) && isObj(sent.meals[o.where][o.set.meal]));
      b.forEach((o, k) => { if (!s.has(k) && there(o)) ops.push({ t: 'item', id: k, del: true }); });
    }

    // The house card.
    if (isObj(sent.condoInfo)) {
      const b = base.condoInfo || {}, s = sent.condoInfo, rows = {}, other = {};
      const put = (kind, i, col, v) => { const k = kind + i; (rows[k] || (rows[k] = { t: kind, id: String(i), set: {} })).set[col] = v; };
      new Set([...Object.keys(b), ...Object.keys(s)]).forEach(k => {
        if (k === 'stayCount' || eq(b[k], s[k]) || (!text(b[k]) && !text(s[k]))) return;
        const m = /^([A-Za-z]+)(?:_([234]))?$/.exec(k), f = m && STAY.find(x => x[0] === m[1]);
        if (!f) { other[k] = s[k] === undefined ? null : s[k]; return; }
        const num = /^(lat|lng|pinLat|pinLng)$/.test(f[0]);
        put(f[1], Number(m[2] || 1), f[2], num ? (isFinite(s[k]) && s[k] !== null && s[k] !== '' ? Number(s[k]) : null) : f[0] === 'link' ? linkToSave(s[k]) : text(s[k]));
      });
      const nb = Number(b.stayCount) || 1, ns = Math.min(4, Number(s.stayCount) || 1);
      for (let i = nb + 1; i <= ns; i++) if (!rows['stay' + i]) put('stay', i, 'name', '');
      if (has(s, 'stayCount') || nb > 1) for (let i = ns + 1; i <= nb; i++) { ops.push({ t: 'stay', id: String(i), del: true }, { t: 'secret', id: String(i), del: true }); delete rows['stay' + i]; delete rows['secret' + i]; }
      Object.values(rows).forEach(r => ops.push(r));
      if (Object.keys(other).length) ops.push({ t: 'page', id: 'condo', patch: other });
    }

    if (isObj(sent.dayNotes)) Object.keys(sent.dayNotes).forEach(d => {
      const b = text((base.dayNotes || {})[d]), s = text(sent.dayNotes[d]), day = b === s ? null : dayIso(d, tripAfter(trip, sent.trip));
      if (day) ops.push({ t: 'note', id: day, text: s, base: b });
    });

    // New dates that give a day's name to another date: its note, dishes and
    // things to take go with it, as its plans do.
    const next = tripAfter(trip, sent.trip);
    if (next !== trip) {
      const to = day => { const d = dayIso(dayId(day, trip), next); return d && d !== day && d >= next.start_date && d <= next.end_date && !(day >= next.start_date && day <= next.end_date) ? d : null; };
      (snap.day_notes || []).forEach(n => {
        const d = n.body && to(n.day); if (!d) return;
        const typed = ops.find(o => o.t === 'note' && o.id === d); if (!typed) ops.push({ t: 'note', id: d, text: n.body, base: '' });
        ops.push({ t: 'note', id: n.day, text: '', base: n.body });
      });
      (snap.list_items || []).forEach(i => {
        const d = i.day && to(i.day); if (!d) return;
        const have = ops.find(o => o.t === 'item' && o.id === i.id); if (have && have.del) return;
        if (have) { if (!has(have.set, 'day')) have.set.day = d; } else ops.push({ t: 'item', id: i.id, set: { day: d } });
      });
    }

    if (Array.isArray(sent.flights)) {
      const b = byId(base.flights), s = byId(sent.flights), at = placer(snap.flights);
      const time = v => (/^\d{1,2}:\d{2}$/.test(text(v)) ? v : '');
      const F = [['date', 'flight_date', v => v || null], ['from', 'from_place', text], ['to', 'to_place', text], ['num', 'num', text], ['dep', 'departs', time], ['arr', 'arrives', time], ['nextDay', 'next_day', v => !!v], ['note', 'note', text]];
      sent.flights.forEach((f, i) => {
        if (!f || !KEY_OK.test(f.id || '')) return;
        const was = b.get(f.id), set = withExtra(pick(was, f, F), was, f, F.map(x => x[0]).concat(['id', 'who']));
        if (!was) set.position = at(sent.flights, i);
        const pb = (was && was.who) || [], pa = Array.isArray(f.who) ? f.who : [], add = pa.filter(k => !pb.includes(k)), del = pb.filter(k => !pa.includes(k));
        if (Object.keys(set).length || add.length || del.length) ops.push(Object.assign({ t: 'flight', id: f.id }, Object.keys(set).length ? { set } : {}, add.length ? { people_add: add } : {}, del.length ? { people_del: del } : {}));
      });
      b.forEach((f, k) => { if (!s.has(k)) ops.push({ t: 'flight', id: k, del: true }); });
    }

    if (Array.isArray(sent.chat)) {
      const sig = c => `${c.who}|${c.ts}|${c.text}`, b = new Set((base.chat || []).map(sig));
      sent.chat.forEach(c => { if (c && text(c.text).trim() && !b.has(sig(c))) ops.push({ t: 'chat', id: `c${Number(c.ts) || 0}-${hash(sig(c))}`, set: { who: me || c.who, body: text(c.text).slice(0, 5000), sent_at: new Date(Number(c.ts) || Date.now()).toISOString() } }); });
    }

    // Anything else a page keeps on the trip. The invite and the old shared
    // packing lists are the two things that must not come back this way.
    Object.keys(sent).forEach(k => {
      if (HANDLED.includes(k) || k[0] === '_' || !KEY_OK.test(k) || eq(base[k], sent[k]) || sent[k] === undefined) return;
      if (isObj(base[k]) && isObj(sent[k])) ops.push({ t: 'page', id: k, patch: patch(base[k], sent[k]) });
      else ops.push({ t: 'page', id: k, value: sent[k] });
    });
    return ops.map(fit);
  }
  // Cut to what the tables take, so one long value never costs the rest.
  const MOST = { stop: { title: 200 }, idea: { name: 200, emoji: 40, note: 20000, address: 400 }, item: { section: 200, body: 5000 }, flight: { from_place: 100, to_place: 100, num: 40, note: 5000 },
    stay: { name: 200, address: 400, check_in: 200, check_out: 200 }, secret: { door_code: 200, wifi: 200, wifi_pw: 200, notes: 20000 }, trip: { name: 120, emoji: 16, location: 200, address: 400 }, member: { name: 60 } };
  function fit(op) {
    const most = MOST[op.t], x = op.set;
    if (op.t === 'note') op.text = text(op.text).slice(0, 40000);
    if (!x || !most) return op;
    Object.keys(most).forEach(k => { if (typeof x[k] === 'string') x[k] = x[k].slice(0, most[k]); });
    ['url', 'link'].forEach(k => { if (typeof x[k] === 'string') x[k] = goodLink(x[k]); });
    if (isObj(x.override)) LINKS.forEach(k => { if (typeof x.override[k] === 'string') x.override[k] = goodLink(x.override[k]); });
    if (isObj(x.extra)) ['socialUrl', 'menuUrl'].forEach(k => { if (typeof x.extra[k] === 'string') x.extra[k] = goodLink(x.extra[k]); });
    ['cost'].forEach(k => { if (typeof x[k] === 'number') x[k] = Math.max(-9999999, Math.min(9999999, x[k])); });
    if (typeof x.length_min === 'number') x.length_min = Math.max(5, Math.min(1440, x.length_min));
    return op;
  }
  const goodLink = u => (u.length <= 2000 && /^https?:\/\/[^\s"'<>`]+$/i.test(u) ? u : '');
  const HANDLED = ['trip', 'people', 'members', 'placed', 'anytime', 'customActs', 'hiddenBase', 'enrichment', 'ratings', 'shelved', 'starred', 'masterChecklist', 'takeWith', 'meals', 'condoInfo', 'dayNotes', 'flights', 'chat',
    'inviteToken', 'inviteEnabled', 'tokenVersion', 'personalLists', 'condo'];
  // Dates this very save is changing decide what its days mean.
  function tripAfter(trip, meta) {
    if (!isObj(meta) || !parse(meta.startDate) || !parse(meta.endDate) || (meta.startDate === trip.start_date && meta.endDate === trip.end_date)) return trip;
    return { start_date: meta.startDate, end_date: meta.endDate, day_ids: null };
  }
  function hash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); }

  // ── A person's own lists ─────────────────────────────────────────────────
  const OWN = [['items', 'shopping'], ['souvenirs', 'souvenirs'], ['packing', 'packing']];
  function toPrivate(items) {
    const rec = { items: [], souvenirs: [], packing: [] };
    (items || []).forEach(i => {
      const [k] = OWN.find(o => o[1] === i.list);
      rec[k].push(Object.assign(cleanDeep(i.extra || {}), { id: i.id }, i.section !== null && i.section !== undefined ? { section: clean(i.section).replace(/["]/g, '\u201d') } : k === 'packing' ? { section: null } : {}, { html: cleanItem(i.body), checked: !!i.checked }));
    });
    return rec;
  }
  function privateChanges({ base, sent, items }) {
    const ops = [];
    OWN.forEach(([k, list]) => {
      if (!Array.isArray(sent[k])) return;
      const b = byId(base[k]), s = byId(sent[k]), at = placer((items || []).filter(i => i.list === list));
      sent[k].forEach((x, i) => {
        if (!x || !KEY_OK.test(x.id || '') || !text(x.html).trim()) return;
        const was = b.get(x.id), set = withExtra(pick(was, x, [['section', 'section', v => (v === undefined || v === null ? null : text(v).slice(0, 200))], ['html', 'body', text], ['checked', 'checked', v => !!v]]), was, x, ['id', 'section', 'html', 'checked']);
        if (!was) set.position = at(sent[k], i);
        if (Object.keys(set).length) ops.push({ t: 'mine', list, id: x.id, set });
      });
      b.forEach((x, id) => { if (!s.has(id)) ops.push({ t: 'mine', list, id, del: true }); });
    });
    return ops;
  }

  const api = { EXACT, tidy, toRecord, changes, toPrivate, privateChanges, dayId, dayIso, daysOf, tripId, clean, cleanItem, linkToSave, PALETTE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BeachData = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
