// The last copy of a trip this phone was given, for when there is no signal.
//
// With no signal the planner used to open on empty days, which looks exactly
// like a trip somebody has deleted. Now the last copy is put by each time one
// arrives, shown at once the next time the page opens, and, when the newest
// cannot be reached, said to be from the time it is from.
//
// It is the record as the server sent it, nothing more: when a door code is
// taken off the trip, the next copy that arrives replaces the one that had it.
// A trip the server will not show this phone any more is dropped.
//
// A change made on top of a kept copy is saved like any other: it is laid over
// whatever the server has by then (assets/merge3.js).
(function (root) {
  'use strict';
  const KEY = 'bp_kept:', SEEN = 'bp_kept_at:';
  const MAX_AGE = 60 * 864e5;
  const last = {};             // what is stored now, so the same copy is not written every 20 seconds

  function put(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function seen(path) { put(SEEN + path, String(Date.now())); }
  function keep(path, record) {
    if (!record || typeof record !== 'object') return;
    const text = JSON.stringify(record);
    // No room for the new one: better none than one that says it is newer than it is.
    if (last[path] !== text && !put(KEY + path, text)) { forget(path); return; }
    last[path] = text;
    seen(path);
  }
  function read(path) {
    try {
      const at = Number(localStorage.getItem(SEEN + path)), record = JSON.parse(localStorage.getItem(KEY + path) || 'null');
      if (!at || !record || typeof record !== 'object') return null;
      if (Date.now() - at > MAX_AGE) { forget(path); return null; }
      return { at, record };
    } catch (e) { return null; }
  }
  function forget(path) { delete last[path]; put(KEY + path, null); put(SEEN + path, null); }
  // What the server's answer says about keeping one at all.
  function refused(path, status) { if (status === 401 || status === 403 || status === 404) forget(path); }

  // "3:12 PM", "Thu 3:12 PM", "Dec 3, 3:12 PM": as much as it takes to be clear.
  function when(at, now = Date.now()) {
    const d = new Date(at), n = new Date(now), time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    if (d.toDateString() === n.toDateString()) return time;
    if (now - at < 6 * 864e5) return `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${time}`;
    return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${time}`;
  }

  // ── The page's side: is what is on screen the newest? ────────────────────
  // `show(text)` puts one line on the page, or takes it away with ''.
  const SLOW_MS = 3000;        // loading for longer than this is worth a word
  const OLD_MS = 45000;        // one missed look in the middle of a good day is not
  // `these`: how a sentence about it starts, "This is the plan".
  function watch({ what, these, show }) {
    let at = null, bad = false, got = false, timer = null;
    const say = () => {
      if (got && !(bad && Date.now() - at > OLD_MS)) show('');
      else if (at) show(bad ? `No connection. ${these} as of ${when(at)}.` : `Still loading. ${these} as of ${when(at)}.`);
      else show(bad ? `Couldn’t load ${what}. Check your signal.` : `Loading ${what}…`);
    };
    timer = setTimeout(() => { if (!got) say(); }, SLOW_MS);
    return {
      from(time) { at = time; },
      ok() { clearTimeout(timer); at = Date.now(); got = true; bad = false; say(); },
      failed() { clearTimeout(timer); bad = true; say(); },
      get bad() { return bad && (!got || Date.now() - at > OLD_MS); },
    };
  }
  // A request on a bad signal can hang for minutes. Nobody waits that long.
  function atMost(ms) {
    const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal;
  }

  // The pages themselves, so the app opens at all with no signal: see sw.js.
  if (root.navigator && navigator.serviceWorker && root.document && location.protocol !== 'file:') {
    root.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => { /* private window, or blocked: it needs a signal, as before */ }); });
  }

  root.BeachKept = { keep, seen, read, forget, refused, when, watch, atMost };
})(typeof globalThis !== 'undefined' ? globalThis : this);
