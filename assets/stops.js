// Merging the calendar, one stop at a time.
//
// The calendar is stored as day -> half-hour slot -> what is in it, and a stop
// has no id of its own. Merged slot by slot, like the rest of the record
// (assets/merge3.js), two ordinary things went wrong when two phones saved
// close together:
//   - one moved Giovanni's while the other marked it as lunch, and it ended up
//     on the calendar twice, once in each place;
//   - each added a stop and the times overlapped, and one was thrown away.
//
// So the slots are read back into whole stops, each stop is matched to itself
// across the three copies, and what each side changed about it is applied to
// that one stop. Two different stops that want the same time are both kept:
// the one already on the server keeps its time, the other takes the next free
// time that day.
//
//   merge(base, mine, theirs, total) -> { placed, bumped, homeless, kept }
//     bumped    stops moved to another time: { stop, from }
//     homeless  stops there was no room for all day: { stop }
//     kept      where a stop was, that one side took off while the other
//               changed it: { actId, day, slot }
//
// Loaded by the planner with a plain <script> after merge3.js, and by
// tools/stops.test.mjs under node.
(function (root) {
  'use strict';
  const M = root.BeachMerge || (typeof require === 'function' ? require('./merge3.js') : null);

  function read(placed) {
    const out = [];
    Object.keys(placed || {}).forEach(day => {
      const slots = placed[day] || {};
      Object.keys(slots).map(Number).sort((a, b) => a - b).forEach(slot => {
        const e = slots[slot];
        if (!e || !e.isStart) return;
        const data = M.clone(e);
        delete data.actId; delete data.isStart; delete data.span;
        out.push({ day, slot, actId: e.actId, span: Math.max(1, Math.round(Number(e.span)) || 1), data });
      });
    });
    return out;
  }

  // Matches each stop in `from` to the same stop in `to`: at the same time
  // first, then elsewhere on the same day, then on another day.
  function pair(from, to) {
    const found = new Map(), used = new Set();
    const pass = same => from.forEach(f => {
      if (found.has(f)) return;
      const t = to.find(x => !used.has(x) && x.actId === f.actId && same(f, x));
      if (t) { found.set(f, t); used.add(t); }
    });
    pass((f, x) => !!f.data.sid && f.data.sid === x.data.sid);   // with accounts on, a stop has an id
    pass((f, x) => f.day === x.day && f.slot === x.slot);
    pass((f, x) => f.day === x.day);
    pass(() => true);
    return { found, fresh: to.filter(x => !used.has(x)) };
  }

  const sameTime = (a, b) => a.day === b.day && a.slot === b.slot;
  const same = (a, b) => sameTime(a, b) && a.span === b.span && M.deepEqual(a.data, b.data);

  function mergeOne(b, m, t) {
    const at = sameTime(m, b) ? t : m;
    const data = M.merge3(b.data, m.data, t.data);
    if (Array.isArray(data.attendees) && data.attendees.length && !data.attendees.includes(data.who)) data.who = data.attendees[0];
    return { day: at.day, slot: at.slot, actId: b.actId, span: m.span === b.span ? t.span : m.span, data };
  }

  function free(day, slot, span, total) {
    if (slot < 0 || slot + span > total) return false;
    for (let i = slot; i < slot + span; i++) if (day[i]) return false;
    return true;
  }
  // The next free time that day, or failing that the latest one before it.
  function nextFree(day, slot, span, total) {
    for (let s = slot; s + span <= total; s++) if (free(day, s, span, total)) return s;
    for (let s = Math.min(slot, total - span); s >= 0; s--) if (free(day, s, span, total)) return s;
    return null;
  }
  function write(day, slot, stop) {
    const { who, attendees, ...rest } = stop.data;
    for (let i = slot; i < slot + stop.span; i++) {
      day[i] = { actId: stop.actId, isStart: i === slot, span: stop.span, who, attendees, ...rest };
    }
  }

  function merge(base, mine, theirs, total) {
    const b = read(base), m = read(mine), t = read(theirs);
    const pm = pair(b, m), pt = pair(b, t);
    const stops = [], kept = [];
    b.forEach(x => {
      const mx = pm.found.get(x), tx = pt.found.get(x);
      if (mx && tx) { stops.push({ stop: mergeOne(x, mx, tx), was: tx }); return; }
      const left = mx || tx;
      // One side took it off. That stands unless the other changed it.
      if (!left || same(left, x)) return;
      stops.push({ stop: left, was: tx || null });
      kept.push({ actId: x.actId, day: x.day, slot: x.slot });
    });
    const mineNew = pm.fresh.slice();
    pt.fresh.forEach(tx => {
      // The same stop added at the same time on both: one stop, not two.
      const i = mineNew.findIndex(mx => mx.actId === tx.actId && ((!!mx.data.sid && mx.data.sid === tx.data.sid) || sameTime(mx, tx)));
      if (i === -1) { stops.push({ stop: tx, was: tx }); return; }
      const mx = mineNew.splice(i, 1)[0];
      stops.push({ stop: mergeOne({ ...tx, data: {} }, mx, tx), was: tx });
    });
    mineNew.forEach(mx => stops.push({ stop: mx, was: null }));

    const placed = {}, bumped = [], homeless = [];
    [mine, theirs].forEach(p => Object.keys(p || {}).forEach(d => { placed[d] = {}; }));
    // Whatever is where the server has it goes down first, so it keeps its time.
    const settled = ({ stop, was }) => !!was && sameTime(stop, was) && stop.span <= was.span;
    const order = stops.filter(settled).concat(stops.filter(s => !settled(s)));
    order.forEach(({ stop, was }) => {
      const day = placed[stop.day] || (placed[stop.day] = {});
      if (free(day, stop.slot, stop.span, total)) { write(day, stop.slot, stop); return; }
      // Made longer into a time that has since been taken: keep the old length.
      if (was && sameTime(stop, was) && free(day, stop.slot, was.span, total)) {
        write(day, stop.slot, { ...stop, span: was.span }); return;
      }
      const s = nextFree(day, stop.slot, stop.span, total);
      if (s === null) { homeless.push({ stop }); return; }
      write(day, s, stop);
      bumped.push({ stop: { ...stop, slot: s }, from: stop.slot });
    });
    return { placed, bumped, homeless, kept };
  }

  const api = { read, merge, free, nextFree, write };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BeachStops = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
