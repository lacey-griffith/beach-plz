// Who changed what on the trip's days, and putting one change back.
//
// The days belong to everybody, so a stop could move, or leave its day, with
// nothing to say who did it. Now each change a person makes is written down as it
// is saved, in a key of its own on the trip:
//
//   record.changes[id] = { t, who, i: [item, …], u?, gone? }
//     t      when, in ms. Never earlier than the newest one there, so two phones
//            whose clocks disagree still agree on which came last
//     who    the person the page is used as. Until there are sign-ins that is a
//            name somebody picked, so this is a help and not proof
//     u      whose change this one put back
//     gone   ideas deleted with it: [{ n, d: [day, …] }]
//   item = { id, act, n, d, s?, b?, a?, e? }
//     id     the stop's own id, when it has one; n is its name as it was shown
//     d, s   the day it is on now (or was last), and its time slot if it has one
//     b, a   only what changed, before and after. No b: it is new on the day. No
//            a: it went to ideas. A field that isn't there had no value
//     e      its name, notes, cost or links were edited. Only that it was, never
//            what it said: somebody may have taken a code out of a note
//
// A page from before this hands the key back untouched, so nothing in it is lost,
// but what such a page changes isn't written down.
//
// It is worked out by comparing the days before and after, not by each button
// saying what it does, so nothing that changes a day can forget to.
//
// Loaded by the planner with a plain <script> after stops.js, and by
// tools/changes.test.mjs under node.
(function (root) {
  'use strict';
  const M = root.BeachMerge || (typeof require === 'function' ? require('./merge3.js') : null);
  const O = root.BeachOrder || (typeof require === 'function' ? require('./dayorder.js') : null);
  const S = root.BeachStops || (typeof require === 'function' ? require('./stops.js') : null);

  const MOST = 40, ROOM = 50000;      // changes kept, and how long they may be as text
  const SAME_MS = 10 * 60000;         // changing your mind about one stop this soon is one change
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const ID = /^ch-[a-z0-9]{4,40}$/;

  // ── A stop in the few words that are compared ────────────────────────
  const KEPT = ['attendees', 'meal', 'drive', 'keep'], MARKS = ['done', 'skip', 'backup'];
  const FIELDS = ['day', 'slot', 'pos', 'span', ...MARKS, ...KEPT];
  const QUIET = ['who', 'sid', 'was', 'isStart', 'actId', ...MARKS, ...KEPT];   // not an edit when these differ
  function flat(st) {
    const f = { day: st.day, span: st.span };
    if (st.slot === null) f.pos = st.pos; else f.slot = st.slot;
    MARKS.forEach(k => { if (st.data[k] === true) f[k] = true; });
    KEPT.forEach(k => { const v = st.data[k]; if (v !== undefined && v !== null) f[k] = v; });
    return f;
  }
  const sorted = v => (Array.isArray(v) ? v.slice().sort() : v);
  const same = (k, x, y) => M.deepEqual(k === 'attendees' ? sorted(x) : x, k === 'attendees' ? sorted(y) : y);
  const rest = st => { const o = {}; Object.keys(st.data).forEach(k => { if (!QUIET.includes(k) && st.data[k] !== undefined) o[k] = st.data[k]; }); return o; };
  const only = (f, ks) => { const o = {}; ks.forEach(k => { if (f[k] !== undefined) o[k] = M.clone(f[k]); }); return o; };

  // The days as they are, to compare with later.
  function snap(placed, anytime, acts) {
    return { stops: M.clone(S.read(placed, anytime)), acts: new Map((acts || []).filter(a => a && a.id).map(a => [a.id, a.name])) };
  }

  // What was done between two of those: { i, gone }, or null for nothing.
  function between(before, after, nameOf) {
    const { found, fresh } = S.pair(before.stops, after.stops), items = [], gone = new Map();
    const item = (st, x) => {
      const it = { act: st.actId, n: String(nameOf(st) || 'A plan').slice(0, 60), d: st.day };
      if (st.data.sid) it.id = st.data.sid;
      if (st.slot !== null) it.s = st.slot;
      return Object.assign(it, x);
    };
    before.acts.forEach((name, id) => { if (!after.acts.has(id)) gone.set(id, { n: String(name || 'An idea').slice(0, 60), d: [] }); });
    before.stops.forEach(b => {
      const a = found.get(b), fb = flat(b);
      if (!a) {
        if (gone.has(b.actId)) { const d = gone.get(b.actId).d; if (!d.includes(b.day)) d.push(b.day); } else items.push(item(b, { b: fb }));
        return;
      }
      const fa = flat(a), ks = FIELDS.filter(k => !same(k, fb[k], fa[k])), edited = !M.deepEqual(rest(b), rest(a));
      if (ks.length || edited) items.push(item(a, { b: only(fb, ks), a: only(fa, ks), ...(edited ? { e: 1 } : {}) }));
    });
    fresh.forEach(a => items.push(item(a, { a: flat(a) })));
    // Room made in the day's order for a stop that moved is not news of its own.
    const real = items.filter(x => kind(x) !== 'order');
    const i = real.length ? real : items;
    return i.length || gone.size ? { i, ...(gone.size ? { gone: [...gone.values()] } : {}) } : null;
  }

  // ── Writing it down ──────────────────────────────────────────────────
  const ok = (k, c) => ID.test(k) && isObj(c) && typeof c.t === 'number' && isFinite(c.t) && Array.isArray(c.i) && c.i.every(x => isObj(x) && typeof x.d === 'string' && (x.a === undefined || isObj(x.a)) && (x.b === undefined || isObj(x.b)));
  // Newest first. Anything that isn't a change is passed over.
  function list(log) {
    return Object.keys(isObj(log) ? log : {}).filter(k => ok(k, log[k])).map(k => ({ key: k, ...log[k] })).sort((x, y) => y.t - x.t || (x.key < y.key ? 1 : -1));
  }
  const newKey = now => `ch-${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const isStop = (x, y) => x.act === y.act && (x.id ? x.id === y.id : !y.id && x.d === y.d);

  // The log with one more in it. The same person changing the same stop again
  // soon after is the same change, and back to how it was is none at all.
  function note(log, what, { who, now = Date.now(), undoes = null } = {}) {
    if (!what) return log || {};
    const out = Object.assign({}, log), all = list(log), t = Math.max(now, all.length ? all[0].t + 1 : 0);
    const add = Object.assign({ t, who: who || '', i: what.i }, what.gone ? { gone: what.gone } : {}, undoes ? { u: undoes } : {});
    const x = what.i.length === 1 && !what.gone ? what.i[0] : null;
    const last = x && all.find(c => c.i.some(y => isStop(y, x)));
    if (last && last.who === add.who && last.i.length === 1 && !last.gone && !last.u && now - last.t < SAME_MS) {
      const one = join(last.i[0], x);
      if (one) out[last.key] = { t, who: add.who, i: [one] }; else delete out[last.key];
      return trim(out);
    }
    out[newKey(now)] = add;
    return trim(out);
  }
  function join(x, y) {
    const it = { ...y }, e = x.e || y.e;
    if (!x.b && !y.a) return null;                       // put on the day and taken off again
    if (!x.b) { delete it.b; it.a = { ...x.a }; upd(it.a, y); }
    else if (!y.a) { it.b = { ...y.b }; Object.keys({ ...x.b, ...x.a }).forEach(k => { if (k in x.b) it.b[k] = x.b[k]; else delete it.b[k]; }); delete it.a; }
    else {
      const ks = FIELDS.filter(k => [x.b, x.a, y.b, y.a].some(o => o[k] !== undefined));
      const was = {}, is = {};
      ks.forEach(k => {
        const inX = k in x.b || k in x.a, inY = k in y.b || k in y.a, b = (inX ? x.b : y.b)[k], a = (inY ? y.a : x.a)[k];
        if (same(k, b, a)) return;
        if (b !== undefined) was[k] = b;
        if (a !== undefined) is[k] = a;
      });
      if (!e && !Object.keys(was).length && !Object.keys(is).length) return null;
      it.b = was; it.a = is;
    }
    if (e && it.a && it.b) it.e = 1; else delete it.e;   // new or gone, it has its edits with it
    return it;
  }
  const upd = (f, y) => { Object.keys({ ...y.b, ...y.a }).forEach(k => { if (k in y.a) f[k] = y.a[k]; else delete f[k]; }); };
  function trim(log) {
    const all = list(log);
    let n = 0;
    all.forEach((c, i) => { n += JSON.stringify(log[c.key]).length; if (i && (i >= MOST || n > ROOM)) delete log[c.key]; });
    return log;
  }

  // ── Saying it ────────────────────────────────────────────────────────
  function kind(x) {
    if (!x.b) return 'add';
    if (!x.a) return 'ideas';
    const { a, b } = x, on = k => a[k] === true && b[k] !== true, off = k => b[k] === true && a[k] !== true;
    if (a.day !== b.day) return 'day';
    if (on('done')) return 'done';
    if (on('skip')) return 'skip';
    if (on('backup')) return 'backup';
    if (off('done')) return 'undone';
    if (off('skip')) return 'unskip';
    if (off('backup')) return 'unbackup';
    if (a.slot !== b.slot) return a.slot === undefined ? 'untime' : 'time';
    if (x.e) return 'edit';
    if (a.attendees || b.attendees) return 'people';
    if (a.span !== b.span) return 'length';
    if (a.pos !== b.pos && !KEPT.some(k => k in a || k in b)) return 'order';
    return 'edit';
  }
  // Said as pieces, { b: true } for a name to stand out: ['moved ', {b}, ' to ideas'].
  // say: { day(id), time(slot), length(span), person(id) }
  function words(c, say) {
    const B = s => ({ b: s });
    if (c.gone && c.gone.length) return c.gone.length > 1 ? [`deleted ${c.gone.length} ideas`] : ['deleted the idea ', B(c.gone[0].n)];
    const x = c.i[0];
    if (!x) return ['changed the plan'];
    const kinds = new Set(c.i.map(kind)), k = kinds.size === 1 ? kind(x) : '', many = c.i.length, name = B(x.n);
    const days = new Set(c.i.map(y => y.d)), on = days.size === 1 ? say.day(x.d) : '';
    if (k === 'order') return [`changed the order${on ? ` on ${on}` : ''}`];
    if (c.u !== undefined) { const by = c.u && c.u !== c.who ? `${say.person(c.u)}’s change` : 'a change'; return many > 1 ? [`undid ${by} to ${many} plans`] : [`undid ${by} to `, name]; }
    if (many > 1) return [k === 'ideas' ? `moved ${many} plans to ideas` : k === 'untime' ? `took the time off ${many} plans` : k === 'add' ? `added ${many} plans${on ? ` to ${on}` : ''}` : `changed ${many} plans`];
    switch (k) {
      case 'add': return ['added ', name, ` to ${say.day(x.d)}`];
      case 'ideas': return ['moved ', name, ` from ${say.day(x.d)} to ideas`];
      case 'day': return ['moved ', name, ` from ${say.day(x.b.day)} to ${say.day(x.a.day)}`];
      case 'done': return ['marked ', name, ' done'];
      case 'undone': return ['marked ', name, ' not done'];
      case 'skip': return ['skipped ', name];
      case 'unskip': return ['put ', name, ' back in the plan'];
      case 'backup': return ['made ', name, ' a backup'];
      case 'unbackup': return ['made ', name, ' part of the plan'];
      case 'time': return ['set ', name, ` for ${say.time(x.a.slot)}`];
      case 'untime': return ['took the time off ', name];
      case 'people': return ['changed who’s going to ', name];
      case 'length': return ['made ', name, ` ${say.length(x.a.span)} long`];
      default: return ['edited ', name];
    }
  }
  // The day to name under it, when its words don't.
  const dayOf = c => { const d = new Set(c.i.map(x => x.d)); return d.size === 1 && !['add', 'ideas', 'day', 'order'].includes(kind(c.i[0])) ? c.i[0].d : ''; };
  // Whether it has anything to do with a day.
  const about = (c, day) => c.i.some(x => x.d === day || (x.b && x.b.day === day)) || (c.gone || []).some(g => (g.d || []).includes(day));

  // ── Putting one back ─────────────────────────────────────────────────
  const find = (stops, x) => stops.find(s => s.actId === x.act && (x.id && s.data.sid ? s.data.sid === x.id : s.day === x.d && (s.slot === null ? x.s === undefined : s.slot === x.s)));
  // Everything it changed, as it was. All of it or nothing, and nothing when any
  // of it has been changed since: then it isn't this change any more that would
  // be put back. Returns null, or the days as they would be, with what goes to
  // ideas and what comes from there.
  //   days   the days there are     total   half hours in one
  //   aside(act, day, slot)   { data, set } an idea kept when it came off that day, or null
  function undo(c, { placed, anytime, days, total, aside }) {
    if (!c || (c.gone && c.gone.length) || !c.i.length || c.i.some(x => x.e && x.a && x.b)) return null;
    const stops = S.read(placed, anytime), plan = [];
    for (const x of c.i) {
      const now = find(stops, x);
      if (!x.a) {
        const kept = now ? null : aside(x.act, x.b.day, x.b.slot);
        if (!kept) return null;
        const data = Object.assign({}, kept.data, x.id ? { sid: x.id } : {});
        MARKS.concat(KEPT).forEach(k => { if (x.b[k] !== undefined) data[k] = x.b[k]; });
        plan.push({ from: null, to: { day: x.b.day, slot: x.b.slot ?? null, pos: x.b.pos ?? O.NOON, actId: x.act, span: x.b.span || 1, data }, took: kept.set });
        continue;
      }
      if (!now) return null;
      const f = flat(now), ks = FIELDS.filter(k => k in x.a || (x.b && k in x.b));
      if (ks.some(k => !same(k, f[k], x.a[k]))) return null;
      if (!x.b) { plan.push({ from: now, to: null }); continue; }
      const to = M.clone(now);
      if (ks.includes('day')) to.day = x.b.day;
      if (ks.includes('span')) to.span = x.b.span || 1;
      if (ks.includes('slot') || ks.includes('pos')) { to.slot = x.b.slot ?? null; to.pos = x.b.pos ?? O.NOON; }
      // assets/dayorder.js: where a stop with no time stood when it had one.
      if (to.slot !== null) delete to.data.was; else if (now.slot !== null) to.data.was = { day: now.day, slot: now.slot };
      MARKS.concat(KEPT).filter(k => ks.includes(k)).forEach(k => { if (x.b[k] === undefined) delete to.data[k]; else to.data[k] = x.b[k]; });
      if (Array.isArray(to.data.attendees) && to.data.attendees.length && !to.data.attendees.includes(to.data.who)) to.data.who = to.data.attendees[0];
      plan.push({ from: now, to });
    }
    const p = M.clone(placed || {}), any = M.clone(anytime || {}), took = [], gave = [];
    plan.forEach(({ from }) => {
      if (!from) return;
      if (from.slot === null) delete any[from.data.sid];
      else for (let i = from.slot; i < from.slot + from.span; i++) delete (p[from.day] || {})[i];
    });
    for (const { from, to, took: set } of plan) {
      if (!to) { gave.push(from); continue; }
      if (!days.includes(to.day)) return null;
      if (to.slot === null) S.writeLoose(any, to);
      else {
        const day = p[to.day] || (p[to.day] = {});
        if (!S.free(day, to.slot, to.span, total)) return null;   // something else is there now
        S.write(day, to.slot, to);
      }
      if (set) took.push({ act: to.actId, set });
    }
    return { placed: p, anytime: any, took, gave };
  }

  // ── When a very old page saves over it ───────────────────────────────
  // A page from Dec 28, 2026 or before drops what it doesn't know from a stop with
  // a time, its id included. It hands this list back whole, so what the list says
  // was the last word is put back on the stop. Later pages keep what they don't
  // know, so there only skip and backup are looked at: they can't change those,
  // but they can take a tick off. Returns [{ stop, set }].
  function lost(log, stops) {
    const last = new Map();
    list(log).reverse().forEach(c => c.i.forEach(x => {
      if (!x.id) return;
      if (!x.a) { last.delete(x.id); return; }
      const t = last.get(x.id) || {};
      MARKS.forEach(k => { if (k in x.a || (x.b && k in x.b)) t[k] = x.a[k] === true; });
      last.set(x.id, Object.assign(t, { act: x.act, d: x.d, s: x.s }));
    }));
    const out = [];
    last.forEach((t, id) => {
      const on = MARKS.filter(k => t[k]);
      if (!on.length) return;
      let st = stops.find(s => s.data.sid === id);
      const bare = !st;
      if (bare) st = t.s === undefined ? null : stops.find(s => !s.data.sid && s.actId === t.act && s.day === t.d && s.slot === t.s);
      if (!st) return;
      const set = bare ? { sid: id } : {};
      on.forEach(k => { if (st.data[k] !== true && (bare || k !== 'done')) set[k] = true; });
      if (Object.keys(set).some(k => k !== 'sid')) out.push({ stop: st, set });
    });
    return out;
  }

  const api = { snap, between, note, list, kind, words, dayOf, about, undo, lost, MOST };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BeachChanges = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
