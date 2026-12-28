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
    try { localStorage.setItem(key(name, tripId), value); } catch (e) {}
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
      } catch (e) {}
    });
  }

  migrate();

  global.TripKeys = {
    key: key,
    get: get,
    set: set,
    remove: remove,
    activeTripId: activeTripId,
    tripIdForDataPath: tripIdForDataPath,
  };
})(window);
