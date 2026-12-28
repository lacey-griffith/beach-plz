// Per-trip local settings.
//
// Everything a device remembers about *you* on a trip — who you signed in as,
// whether you have been through the login gate, which people you have hidden
// from the calendar, which calendar view you prefer — used to live under one
// global name each ('portA_who' and friends). One name meant one value for
// every trip, so the choices crossed over: Port Aransas greeted you by name on
// Hawaii, and Port A's hidden people hid Hawaii's crew. The trip list, the
// active trip and every trip's own data were already separate; only these were
// not.
//
// So each value is stored under the trip it belongs to: bp_<tripId>_<name>.
// Switching trips no longer carries them along, and a trip you have not
// signed in on asks who you are once, which is the right question.
//
// Pages that can be opened against a trip other than the active one (Lists,
// with ?trip=) pass the trip id explicitly rather than taking the active one.
(function (global) {
  'use strict';

  var TRIPS_KEY  = 'beachplz_trips';
  var ACTIVE_KEY = 'beachplz_activeTrip';
  // Port Aransas is the original trip and the one every old value was written
  // by, so it is both the fallback id and where the migration below puts them.
  var FIRST_TRIP = 'port-a-2026';

  var LEGACY = {
    who:        'portA_who',
    onboarded:  'portA_onboarded',
    calView:    'portA_calView',
    visibleIds: 'portA_visibleIds',
  };

  function readTrips() {
    try { return JSON.parse(localStorage.getItem(TRIPS_KEY) || 'null') || []; }
    catch (e) { return []; }
  }

  // The same resolution the planner uses: the stored id, or the first trip when
  // that id names a trip this device no longer has.
  function activeTripId() {
    var list = readTrips();
    var id = null;
    try { id = localStorage.getItem(ACTIVE_KEY); } catch (e) {}
    if (id && (!list.length || list.some(function (t) { return t && t.id === id; }))) return id;
    return (list[0] && list[0].id) || FIRST_TRIP;
  }

  // Lists is opened with a trip's data file, not its id.
  function tripIdForDataPath(path) {
    var row = readTrips().find(function (t) { return t && t.dataPath === path; });
    return (row && row.id) || activeTripId();
  }

  function key(name, tripId) {
    return 'bp_' + (tripId || activeTripId()) + '_' + name;
  }

  function get(name, tripId) {
    try { return localStorage.getItem(key(name, tripId)); } catch (e) { return null; }
  }
  function set(name, value, tripId) {
    try { localStorage.setItem(key(name, tripId), value); }
    catch (e) { noteError('set', key(name, tripId), e); }
  }
  function remove(name, tripId) {
    try { localStorage.removeItem(key(name, tripId)); } catch (e) {}
  }

  // Move the old global values onto Port Aransas once, so nothing already
  // chosen there has to be chosen again. Runs on every page load and does
  // nothing after the first, because it clears the old names as it goes.
  function migrate() {
    Object.keys(LEGACY).forEach(function (name) {
      var old = null;
      try { old = localStorage.getItem(LEGACY[name]); } catch (e) { return; }
      if (old === null) return;
      try {
        if (localStorage.getItem(key(name, FIRST_TRIP)) === null) {
          localStorage.setItem(key(name, FIRST_TRIP), old);
        }
        localStorage.removeItem(LEGACY[name]);
      } catch (e) { noteError('migrate', LEGACY[name], e); }
    });
  }

  // ── What this browser is actually keeping ────────────────────────────────
  // A sign-in that will not stick is invisible from in here: every write above
  // swallows its error, and a browser that has thrown its storage away looks
  // exactly like a first visit. So each page load leaves one line — which page,
  // which trip it resolved to, whether a sign-in was there to be read, and how
  // many keys the browser was holding *before* the page wrote anything. A
  // write that fails leaves a line too. diag.html reads them back.
  // Bounded, local to the device, and never sent anywhere.
  var LOG_KEY = 'bp_diag_log';
  var LOG_MAX = 40;
  var errors = [];

  function appendLog(entry) {
    try {
      var log = JSON.parse(localStorage.getItem(LOG_KEY) || '[]');
      if (!Array.isArray(log)) log = [];
      log.push(entry);
      localStorage.setItem(LOG_KEY, JSON.stringify(log.slice(-LOG_MAX)));
    } catch (e) { /* storage is the thing in question; nothing to do */ }
  }
  function noteError(op, k, e) {
    var row = { t: Date.now(), err: (e && e.name) || String(e), op: op, key: k };
    errors.push(row);
    appendLog(row);
  }
  function logVisit() {
    var row = { t: Date.now() };
    try {
      var held = localStorage.length;            // before this page adds its own
      // The log itself is not part of what the app was keeping.
      if (localStorage.getItem(LOG_KEY) !== null) held--;
      var id = activeTripId();
      var params = [];
      new URLSearchParams(location.search).forEach(function (v, k) { params.push(k); });
      row.page = location.pathname.split('/').pop() || 'index.html';
      if (params.length) row.q = params.join(',');   // names only, never values
      row.held = held;
      row.stored = localStorage.getItem(ACTIVE_KEY);
      row.trip = id;
      row.trips = readTrips().map(function (t) { return t && t.id; });
      row.who = get('who', id);
      row.onb = get('onboarded', id) !== null;
      row.app = global.navigator.standalone === true ||
        !!(global.matchMedia && global.matchMedia('(display-mode: standalone)').matches);
    } catch (e) { row.err = (e && e.name) || String(e); row.op = 'read'; }
    appendLog(row);
  }

  migrate();
  logVisit();

  global.TripKeys = {
    key: key,
    get: get,
    set: set,
    remove: remove,
    activeTripId: activeTripId,
    tripIdForDataPath: tripIdForDataPath,
    errors: errors,
  };
})(window);
