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

  // ── The trip a plain link opens ──────────────────────────────────────────
  // The trip list lives in each browser, so a phone only knows the trips it was
  // handed a link for. Everyone else — a plain bookmark, a typed address, a
  // second browser on the same phone — got the one trip the planner builds for
  // itself, Port Aransas, long after it was over, and no way to reach the trip
  // actually happening short of being sent another link.
  //
  // So the current trip is offered here, to every page, once per browser: added
  // to the list if it is missing and opened, because being missing is what made
  // it unreachable. A browser that already has it is left exactly as it is, and
  // after the one offer the choice of trip is the person's again.
  //
  // Only what is needed to draw the first screen is written down. The crew,
  // and anything that changes, arrive from the trip's own record. Its days are
  // derived from the dates by the planner, as they are for a share link.
  //
  // To move on to the next trip, replace this entry.
  var CURRENT_TRIP = {
    id: 'trip-1798244629237',
    name: 'Hawaii 2026',
    emoji: '\uD83C\uDF3A',
    theme: 'ocean',
    startDate: '2026-12-26',
    endDate: '2027-01-08',
    location: 'Oahu, HI',
    address: '',
    crew: [],
    actsKey: 'hawaii',
    dataPath: 'trip-hawaii-2026.json',
    createdAt: 1798244629237,
    days: null,
  };
  var OFFERED_KEY = 'beachplz_offered';

  function offerCurrentTrip() {
    try {
      var offered = JSON.parse(localStorage.getItem(OFFERED_KEY) || '[]');
      if (!Array.isArray(offered)) offered = [];
      if (offered.indexOf(CURRENT_TRIP.id) !== -1) return false;
      var trips = readTrips();
      // A browser with no list at all is left for the planner, which builds
      // the first trip and then calls back in, so the two arrive together.
      if (!trips.length) return false;
      var has = trips.some(function (t) {
        return t && (t.id === CURRENT_TRIP.id || t.dataPath === CURRENT_TRIP.dataPath);
      });
      if (!has) {
        trips.push(CURRENT_TRIP);
        localStorage.setItem(TRIPS_KEY, JSON.stringify(trips));
        // Not over a trip that a link opened a moment ago: that is the one asked for.
        if (!global.bpOpenedByLink) localStorage.setItem(ACTIVE_KEY, CURRENT_TRIP.id);
      }
      localStorage.setItem(OFFERED_KEY, JSON.stringify(offered.concat(CURRENT_TRIP.id)));
      return !has;
    } catch (e) { noteError('offer', TRIPS_KEY, e); return false; }
  }

  migrate();
  offerCurrentTrip();
  logVisit();

  global.TripKeys = {
    key: key,
    get: get,
    set: set,
    remove: remove,
    activeTripId: activeTripId,
    tripIdForDataPath: tripIdForDataPath,
    offerCurrentTrip: offerCurrentTrip,
    errors: errors,
  };
})(window);
