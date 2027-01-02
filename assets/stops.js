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
// A stop with no time (assets/dayorder.js) is merged with the rest, so one person
// can give it a time while another marks it done and it is still one stop. It
// holds no slot, so it never gets in anything's way.
//
//   merge(base, mine, theirs, total, any) -> { placed, anytime, bumped, homeless, kept }
//     any       the three copies' stops with no time: { base, mine, theirs }
//     bumped    stops moved to another time: { stop, from }
//     homeless  stops there was no room for all day: { stop }
//     kept      where a stop was, that one side took off while the other
//               changed it: { actId, day, slot }, slot null for one with no time
//
// Loaded by the planner with a plain <script> after merge3.js and dayorder.js, and by
// tools/stops.test.mjs under node.
(function (root) {
  'use strict';
  const M = root.BeachMerge || (typeof require === 'function' ? require('./merge3.js') : null);

  const O = root.BeachOrder || (typeof require === 'function' ? require('./dayorder.js') : null);

  function read(placed, anytime) {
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
    if (anytime) O.loose(anytime).forEach(({ id, e }) => {
      const data = M.clone(e);
      ['actId', 'span', 'day', 'pos'].forEach(k => { delete data[k]; });
      data.sid = id;
      out.push({ day: e.day, slot: null, pos: typeof e.pos === 'number' ? e.pos : O.NOON, actId: e.actId, span: Math.max(1, Math.round(Number(e.span)) || 1), data });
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
    pass((f, x) => !!f.data.sid && f.data.sid === x.data.sid);   // one put on by a page from before ids has none
    pass((f, x) => f.day === x.day && f.slot === x.slot);
    pass((f, x) => f.day === x.day);
    pass(() => true);
    return { found, fresh: to.filter(x => !used.has(x)) };
  }

  const sameTime = (a, b) => a.day === b.day && a.slot === b.slot && (a.slot !== null || a.pos === b.pos);
  const same = (a, b) => sameTime(a, b) && a.span === b.span && M.deepEqual(a.data, b.data);

  function mergeOne(b, m, t) {
    const at = sameTime(m, b) ? t : m;
    const data = M.merge3(b.data, m.data, t.data);
    if (Array.isArray(data.attendees) && data.attendees.length && !data.attendees.includes(data.who)) data.who = data.attendees[0];
    // Both gave it an id at once: the server's is the one other phones know.
    if (t.data.sid && t.data.sid !== b.data.sid) data.sid = t.data.sid;
    return { day: at.day, slot: at.slot, pos: at.pos, actId: b.actId, span: m.span === b.span ? t.span : m.span, data };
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

  // The same for a stop with no time.
  function writeLoose(anytime, stop) {
    const { sid, ...rest } = stop.data;
    anytime[sid || O.newId()] = { day: stop.day, pos: stop.pos, actId: stop.actId, span: stop.span, ...rest };
  }

  function merge(base, mine, theirs, total, any) {
    const { base: ab, mine: am, theirs: at } = any || {};
    const b = read(base, ab), m = read(mine, am), t = read(theirs, at);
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
      // The same stop added at the same time on both, or to the same day with no
      // time on both: one stop, not two.
      const i = mineNew.findIndex(mx => mx.actId === tx.actId && ((!!mx.data.sid && mx.data.sid === tx.data.sid) || sameTime(mx, tx) || (mx.slot === null && tx.slot === null && mx.day === tx.day)));
      if (i === -1) { stops.push({ stop: tx, was: tx }); return; }
      const mx = mineNew.splice(i, 1)[0];
      stops.push({ stop: mergeOne({ ...tx, data: {} }, mx, tx), was: tx });
    });
    mineNew.forEach(mx => stops.push({ stop: mx, was: null }));

    const placed = {}, anytime = {}, bumped = [], homeless = [];
    [mine, theirs].forEach(p => Object.keys(p || {}).forEach(d => { placed[d] = {}; }));
    // Whatever is where the server has it goes down first, so it keeps its time.
    const settled = ({ stop, was }) => !!was && sameTime(stop, was) && stop.span <= was.span;
    const order = stops.filter(settled).concat(stops.filter(s => !settled(s)));
    order.forEach(({ stop, was }) => {
      if (stop.slot === null) { writeLoose(anytime, stop); return; }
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
    return { placed, anytime, bumped, homeless, kept };
  }

  const api = { read, pair, merge, free, nextFree, write, writeLoose };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BeachStops = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
