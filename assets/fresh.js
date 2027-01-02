// assets/fresh.js — keeps an open page from running old code.
//
// A phone that leaves the planner open in a tab keeps running whatever version
// it loaded, for days. That is worse than stale buttons: an old page saves the
// trip in the shape it knows, and so strips anything a newer page added to it.
// Nothing told the phone there was a newer page to load.
//
// So, whenever the page comes back into view (and every few minutes while it
// stays there), ask the server when this page was last published and compare
// that with when the copy on screen was. If the server's is newer, reload —
// but only at a moment that costs the person nothing: not while they are
// typing, have a pop-up open, or have a change that has not been saved yet.
//
// A page can say it is busy by defining window.beachBusy() → true.
(function () {
  'use strict';
  var EVERY_MS = 5 * 60 * 1000;   // while the page stays in view
  var MIN_GAP_MS = 30 * 1000;     // coming back into view can fire in bursts
  var RETRY_MS = 4000;            // while the person is busy
  var DONE_KEY = 'bp_fresh_reloaded_for';
  var lastCheck = 0;
  var checking = false;
  var wanted = null;              // the published stamp we mean to reload for

  // When the copy on screen was published. The browser fills this in from the
  // same Last-Modified header the check below reads, and keeps it across a
  // tab being restored from memory, which is exactly the stale case.
  function pageStamp() {
    var t = Date.parse(document.lastModified);
    return isNaN(t) ? null : t;
  }

  function typing() {
    var el = document.activeElement;
    if (!el) return false;
    var tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
  }

  function busy() {
    if (document.hidden || typing()) return true;
    try { return typeof window.beachBusy === 'function' && !!window.beachBusy(); }
    catch (e) { return true; }   // a page that cannot say is treated as busy
  }

  function alreadyReloadedFor(stamp) {
    try { return sessionStorage.getItem(DONE_KEY) === String(stamp); }
    catch (e) { return true; }   // cannot remember, so never risk a reload loop
  }

  function reloadWhenFree() {
    if (wanted === null) return;
    if (busy()) { setTimeout(reloadWhenFree, RETRY_MS); return; }
    // One reload per published version, whatever the cache then hands back.
    try { sessionStorage.setItem(DONE_KEY, String(wanted)); } catch (e) { wanted = null; return; }
    // Fetch the page, its scripts and its styles past the cache first, so the reload that
    // follows gets the new copies rather than the ones it already has.
    var urls = [location.href];
    document.querySelectorAll('script[src], link[rel="stylesheet"][href]').forEach(function (s) {
      var u = s.src || s.href;
      if (u && u.indexOf(location.origin) === 0) urls.push(u);
    });
    // If they cannot be had, this page stays and a later check tries again: a
    // reload now would only bring the same one back.
    Promise.all(urls.map(function (u) {
      return fetch(u, { cache: 'reload' });
    })).then(function () { location.reload(); }, function () {
      wanted = null;
      try { sessionStorage.removeItem(DONE_KEY); } catch (e) { /* then it was never set */ }
    });
  }

  function check() {
    var now = Date.now();
    if (checking || wanted !== null || document.hidden) return;
    if (now - lastCheck < MIN_GAP_MS) return;
    var mine = pageStamp();
    if (mine === null) return;
    lastCheck = now;
    checking = true;
    fetch(location.pathname, { method: 'HEAD', cache: 'no-store' })
      .then(function (res) {
        var published = res.ok ? Date.parse(res.headers.get('Last-Modified') || '') : NaN;
        // A second of slack: the two stamps are the same header read two ways.
        if (isNaN(published) || published <= mine + 1000) return;
        if (alreadyReloadedFor(published)) return;
        wanted = published;
        reloadWhenFree();
      })
      .catch(function () {})     // offline: try again next time
      .then(function () { checking = false; });
  }

  document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
  window.addEventListener('pageshow', check);   // Safari restoring a tab from memory
  window.addEventListener('focus', check);
  window.addEventListener('online', check);
  setInterval(check, EVERY_MS);

  window.BeachFresh = { check: check };
})();
