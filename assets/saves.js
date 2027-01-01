// Makes sure a save stays saved.
//
// A page saves by reading the trip, laying its own change on top and sending
// the whole trip back. A server that checks which copy a save was built on
// refuses one built on an older copy. One that does not check lets two phones
// saving in the same few seconds both "succeed", and the second puts back a
// trip without the first one's change. Nothing on either screen says so.
//
// So every save signs the trip: a short code for this save, in front of the
// codes already there.
//
//   record._saves = { n: 212, ids: ['k3f9a2', 'zz01pq', …] }   newest first
//
// A save built on mine carries my code along. One that ran over mine cannot,
// because it never saw it. The page that saved looks again a few seconds
// later, and for a minute after; if its code is missing, its change is laid
// over whatever is there by then and saved again. Pages that have never heard
// of `_saves` pass it along untouched, so this also holds against a phone
// still showing an older version.
//
// What was sent is kept on the phone too, so a page closed straight after a
// save has the check done by whichever page is opened next.
//
//   const s = BeachSaves.begin(path, asRead)   before changing anything
//   s.stamp(record)                            just before sending it
//   s.sent(record)                             the server said yes
//   BeachSaves.look(path, record)              on every copy that is read:
//     .early   too soon after a save to trust it: leave it and look again
//     .lost    saves of ours that this copy is without, oldest first
//   BeachSaves.done(path, lost)                once those are on their way again
//
// With accounts on, the database does all this, and everything here stands back.
(function (root) {
  'use strict';
  const M = root.BeachMerge;
  const KEY = 'bp_sent:';
  const KEEP = 60;             // codes carried in the trip
  const SETTLE_MS = 2500;      // a read this soon may be from just before the save
  const SAME_MS = 20000;       // a copy exactly as it was before the save: a slow read, until this long after
  const WATCH_MS = 60000;      // a save held up on a weak signal can still land on top this much later
  const MAX_AGE = 7 * 864e5;
  const CHECKS = [3000, 10000, 25000];
  const full = new Map();      // code -> the copies behind a save made by this page
  const jobs = {};             // path -> what to run to look again
  let timers = [];

  function off() { return !!(root.BeachAccounts && root.BeachAccounts.active); }
  function stampOf(rec) {
    const s = rec && rec._saves;
    const ids = s && Array.isArray(s.ids) ? s.ids.filter(x => typeof x === 'string') : [];
    return { n: s && Number.isFinite(s.n) ? s.n : ids.length, ids };
  }
  function newCode() {
    const a = new Uint32Array(2);
    try { root.crypto.getRandomValues(a); } catch (e) { a[0] = Math.random() * 4294967296; a[1] = Math.random() * 4294967296; }
    return (a[0].toString(36) + a[1].toString(36)).slice(0, 9);
  }

  // Only the keys that differ, the way assets/pending.js keeps them.
  function diff(base, mine, skip) {
    const b = {}, m = {};
    new Set([...Object.keys(base || {}), ...Object.keys(mine || {})]).forEach(k => {
      if (k[0] === '_' || (skip || []).includes(k) || M.deepEqual((base || {})[k], (mine || {})[k])) return;
      if ((base || {})[k] !== undefined) b[k] = base[k];
      if ((mine || {})[k] !== undefined) m[k] = mine[k];
    });
    return Object.keys(b).length || Object.keys(m).length ? M.clone({ base: b, mine: m }) : null;
  }

  function write(path, e) { try { localStorage.setItem(`${KEY}${path}:${e.id}`, JSON.stringify(e)); } catch (x) { memory.set(`${path}:${e.id}`, e); } }
  function drop(path, id) { full.delete(id); memory.delete(`${path}:${id}`); try { localStorage.removeItem(`${KEY}${path}:${id}`); } catch (x) { /* nothing kept */ } }
  const memory = new Map();    // storage full or blocked: this page still looks after its own
  function kept(path) {
    const out = [], start = `${KEY}${path}:`;
    memory.forEach((e, k) => { if (k.indexOf(`${path}:`) === 0) out.push(e); });
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || k.indexOf(start) !== 0) continue;
        let e = null; try { e = JSON.parse(localStorage.getItem(k)); } catch (x) { /* not ours */ }
        if (e && e.id && e.parts) out.push(e);
      }
    } catch (x) { /* storage blocked */ }
    return out.sort((a, b) => a.at - b.at || a.n - b.n);
  }

  function begin(path, asRead) {
    const base = M.clone(asRead || {});
    let id = null, n = 0;
    return {
      stamp(rec) {
        if (off()) return rec;
        const s = stampOf(base);
        id = newCode(); n = s.n + 1;
        rec._saves = { n, ids: [id, ...s.ids].slice(0, KEEP) };
        return rec;
      },
      // `planner` is the same change in the shape the planner keeps it in,
      // which only the planner can lay down again (two stops at one time).
      sent(rec, { planner = null, skip = [], own = null } = {}) {
        if (!id) return;
        const parts = {};
        const raw = diff(base, rec, skip), plan = planner && diff(planner.base, planner.mine, ['trip']);
        if (raw) parts.raw = raw;
        if (plan) parts.planner = plan;
        if (!raw && !plan) return;
        full.set(id, Object.assign({ raw: base }, own));
        write(path, { id, n, at: Date.now(), parts });
        soon(path);
      },
    };
  }

  // `must`: the caller is about to build on this copy whatever it holds.
  function look(path, rec, { must = false, parts = ['raw'] } = {}) {
    const lost = [];
    if (off()) return { lost, early: false };
    const s = stampOf(rec), now = Date.now();
    let early = false;
    kept(path).forEach(e => {
      const age = now - e.at;
      if (age > MAX_AGE) { drop(path, e.id); return; }
      if (s.ids.includes(e.id)) { if (age > WATCH_MS) drop(path, e.id); return; }
      if (e.n <= s.n - s.ids.length) { drop(path, e.id); return; }   // so long ago that its code has left the list
      if (!parts.some(p => e.parts[p])) return;
      const f = full.get(e.id) || null;
      if (!must && (age < SETTLE_MS || (f && age < SAME_MS && M.deepEqual(rec, f.raw)))) { early = true; return; }
      lost.push(Object.assign({}, e, { full: f }));
    });
    return early ? { lost: [], early } : { lost, early };
  }
  function done(path, lost, parts = ['raw']) {
    lost.forEach(e => {
      const rest = Object.assign({}, e.parts);
      parts.forEach(p => { delete rest[p]; });
      if (Object.keys(rest).length) { full.delete(e.id); write(path, { id: e.id, n: e.n, at: e.at, parts: rest }); }
      else drop(path, e.id);
    });
  }

  // The `raw` part of lost saves laid over a copy, oldest first.
  function relay(lost, rec) {
    return lost.reduce((r, e) => (e.parts.raw ? root.BeachPending.apply(e.parts.raw, r) : r), M.clone(rec || {}));
  }

  // A little apart from each other, so two phones that both lost something do
  // not put it back at the same moment.
  function soon(path) {
    timers.forEach(clearTimeout);
    timers = CHECKS.map(ms => setTimeout(() => { if (jobs[path]) jobs[path](); }, ms + Math.random() * ms * 0.4));
  }
  function check(path, fn) { jobs[path] = fn; }

  // For a page that saves one small thing and has no copy of the trip to keep
  // up to date: look again, and put it back if it is gone.
  function mind(path, url, headers) {
    let busy = false;
    check(path, async () => {
      if (busy) return;
      busy = true;
      try {
        for (let i = 0; i < 4; i++) {
          const r = await fetch(url, { cache: 'no-store', headers: headers() });
          if (!r.ok) return;
          const { record, sha } = await r.json();
          const { lost } = look(path, record || {});
          if (!lost.length) return;
          const next = relay(lost, record || {});
          if (M.deepEqual(next, record)) { done(path, lost); return; }
          const s = begin(path, record);
          const put = await fetch(url, { method: 'PUT', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify(Object.assign({}, s.stamp(next), sha ? { _sha: sha } : {})) });
          if (put.ok) { done(path, lost); s.sent(next); return; }
          if (put.status !== 409) return;
        }
      } catch (e) { /* no connection: it is still kept, for the next page opened */ }
      finally { busy = false; }
    });
  }

  if (off()) { try { Object.keys(localStorage).filter(k => k.indexOf(KEY) === 0).forEach(k => localStorage.removeItem(k)); } catch (e) { /* nothing kept */ } }
  root.BeachSaves = { begin, look, done, relay, check, mind };
})(typeof globalThis !== 'undefined' ? globalThis : this);
