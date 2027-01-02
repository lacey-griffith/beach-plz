// The order of a day, with and without times.
//
// Only a few things need a time: a flight, a reservation, checking in. The rest
// of a day is a list in the order the family means to do it. So a stop comes in
// two kinds, and each is stored as what it is:
//
//   with a time      record.placed[day][half-hour slot], as it always was
//   without a time   record.anytime[id] = { day, pos, actId, span, who, attendees, ... }
//
// `pos` is only a place in the day's order. A thing with a time stands at its
// own time, in minutes; a stop without one stands just after whatever it was put
// behind, so the two kinds sort together. It is never shown, never fills a slot,
// and nothing may read it as a time.
//
// `anytime` is a key of its own, not part of `placed`, because a page from
// before this rebuilds `placed` from its slots and would drop anything else in
// there. A key it has never heard of it hands back untouched.
//
// Loaded by the planner, the guest page and (through assets/stops.js) the merge
// with a plain <script>, and by tools/dayorder.test.mjs under node.
(function (root) {
  'use strict';
  const NOON = 720, EVENING = 17 * 60, DAY_START = 480, SLOT = 30;
  // Ids end up inside buttons, and anyone with the trip can write one.
  const ID = /^[A-Za-z0-9_.:-]{1,80}$/;
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const num = v => typeof v === 'number' && isFinite(v);

  // Every stop without a time that can be shown: [{ id, e }], on one day or on all.
  function loose(anytime, day) {
    if (!isObj(anytime)) return [];
    return Object.keys(anytime).filter(id => ID.test(id) && isObj(anytime[id]) && anytime[id].actId && typeof anytime[id].day === 'string' && (day === undefined || anytime[id].day === day))
      .map(id => ({ id, e: anytime[id] }));
  }
  const minutes = slot => DAY_START + Number(slot) * SLOT;

  // One day in order. `more` is anything else with a time of its own (flights):
  // [{ key, pos, timed: true, ... }]. `at` is a slot number, or an id.
  function line(slots, anytime, day, more) {
    const out = (more || []).slice();
    Object.keys(slots || {}).forEach(s => {
      const e = slots[s];
      if (e && e.isStart) out.push({ key: `s:${Number(s)}`, at: Number(s), timed: true, pos: minutes(s), entry: e });
    });
    loose(anytime, day).forEach(({ id, e }) => out.push({ key: `a:${id}`, at: id, timed: false, pos: num(e.pos) ? e.pos : NOON, entry: e }));
    return out.sort((a, b) => a.pos - b.pos || (a.timed ? 0 : 1) - (b.timed ? 0 : 1) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }

  // The places to give so that a day reads in the order it is handed here. Things
  // with a time never move, so those must already be in time order. As few stops
  // as possible get a new place, which leaves less for two phones to disagree on.
  // An item whose `pos` is null is always given one. Returns Map(at -> pos).
  function settle(items) {
    const out = new Map();
    let lo = null, i = 0;
    while (i < items.length) {
      if (items[i].timed) { lo = lo === null ? items[i].pos : Math.max(lo, items[i].pos); i++; continue; }
      let j = i;
      while (j < items.length && !items[j].timed) j++;
      fill(items.slice(i, j), lo, j < items.length ? items[j].pos : null, out);
      i = j;
    }
    return out;
  }
  function fill(group, lo, hi, out, again) {
    let last = lo === null ? -Infinity : lo, first = true;
    const fits = group.map(x => {
      const ok = !again && num(x.pos) && (first && lo !== null ? x.pos >= last : x.pos > last) && (hi === null || x.pos < hi);
      if (ok) { last = x.pos; first = false; }
      return ok;
    });
    let i = 0;
    while (i < group.length) {
      if (fits[i]) { i++; continue; }
      let j = i;
      while (j < group.length && !fits[j]) j++;
      const a = i ? (out.has(group[i - 1].at) ? out.get(group[i - 1].at) : group[i - 1].pos) : lo, b = j < group.length ? group[j].pos : hi, n = j - i;
      const step = a === null || b === null ? 1 : Math.min(1, (b - a) / (n + 1));
      // Halved so often that there is no room left between two: space them all again.
      if (step < 1e-6 && !again && fits.some(Boolean)) { group.forEach(x => out.delete(x.at)); fill(group, lo, hi, out, true); return; }
      const from = a !== null ? a : b !== null ? b - step * (n + 1) : NOON - step;
      for (let k = 0; k < n; k++) out.set(group[i + k].at, from + step * (k + 1));
      i = j;
    }
  }

  // Where something new goes when nobody has said: after the day's list so far,
  // but ahead of dinner and of a flight later that day.
  function nextIndex(items) {
    for (let i = items.length - 1; i >= 0; i--) {
      const x = items[i];
      if (!x.timed || x.pos < (x.flight ? NOON : EVENING)) return i + 1;
    }
    return 0;
  }

  // A page from before this, left open, can put a stop's old time back beside the
  // stop that lost it. `was` is where the stop stood when it had one, and every
  // stop this page puts on a time has an id, so one with no id there is a copy.
  function copies(placed, anytime) {
    return loose(anytime).filter(({ e }) => isObj(e.was)).map(({ id, e }) => {
      const there = ((placed || {})[e.was.day] || {})[e.was.slot];
      return there && there.isStart && there.actId === e.actId && !there.sid ? { id, day: e.was.day, slot: Number(e.was.slot), entry: there } : null;
    }).filter(Boolean);
  }

  // A first guess at which plans need their time: getting there, checking in, and
  // anything somebody booked. `words` are people's own, never the built-in notes,
  // which talk about booking ahead whether or not anyone has.
  const NEEDS = /(^|-)(fly|checkin|checkout|car|luau)(-|$)/;
  const BOOKED = /\b(reserv\w*|booked|booking|tickets?|ticketed|confirmation|confirmed|appointment|flight|check[ -]?(in|out))\b/i;
  const NOT_BOOKED = /\b(no|without|don['’]?t need|not) (a |any )?(reserv\w*|booking|tickets?)\b/ig;
  const needsTime = actId => NEEDS.test(String(actId || '')) && !/^custom-/.test(String(actId || ''));
  const keepsTime = (actId, words) => needsTime(actId) || BOOKED.test(String(words || '').replace(NOT_BOOKED, ' '));

  // What a stop is on its day: one answer, from the marks saved on it.
  //   'done'    it happened
  //   'skip'    it isn't happening: it stays on the day and off the route
  //   'backup'  it might: on the day, and nothing is worked out with it
  //   'plan'    none of these
  // They are kept apart so that taking one off brings back what was under it: a
  // backup that is skipped after all is a backup again. Two people can also set
  // two at once, and then the first of these it is, counts.
  function status(e) {
    return !e ? 'plan' : e.done === true ? 'done' : e.skip === true ? 'skip' : e.backup === true ? 'backup' : 'plan';
  }

  const newId = () => 'st-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

  const api = { loose, line, settle, nextIndex, copies, needsTime, keepsTime, minutes, status, newId, ID, NOON };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BeachOrder = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
