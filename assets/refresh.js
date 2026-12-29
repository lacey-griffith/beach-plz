// assets/refresh.js: the Refresh button at the top of the planner, Lists and
// profile pages.
//
// Opened from a Home Screen icon there may be no browser bar, so no way to
// reload. assets/fresh.js brings in a new version on its own, but only every
// few minutes; this is for "I want the newest now".
//
// A tap: puts away the keyboard, lets a save that is still on its way finish,
// fetches the newest page with its scripts and styles past the browser's
// saved copies (GitHub Pages lets those live for ten minutes), and only then
// reloads. If any of that cannot be done it says why and leaves the page as it
// is: reloading with no signal would swap a working page for an error screen,
// and reloading over an unsaved change could lose it.
//
// Each page describes itself in window.beachRefresh:
//   holding()       'draft'  something is half typed or half done
//                   'saving' a change has not reached the server
//                   ''       nothing would be lost
//   finishSaving()  a promise for the save under way, trying again if it failed
//   place()         what to hand back after the reload (the day on screen)
// and calls BeachRefresh.loaded(ok) once its trip has, or has not, loaded.
(function () {
  'use strict';
  var KEY = 'bp_refresh';
  var SAVE_MS = 12000, FETCH_MS = 15000;
  var SAY = {
    saving: 'Saving your last change first…',
    unsaved: 'Your last change hasn’t saved yet, so I didn’t refresh. Check your signal and try again.',
    draft: 'You have something half done. Add it or clear it, then refresh.',
    offline: 'Couldn’t reach Beach Please. Check your signal and try again.',
    done: 'You’re up to date.',
    noPlans: 'The newest plans didn’t load. Check your signal and try again.'
  };
  var running = false, msgEl = null, msgTimer = null;

  function page() { return window.beachRefresh || {}; }
  // A page that cannot say is treated as holding a change.
  function holding() { try { return page().holding ? page().holding() : ''; } catch (e) { return 'saving'; } }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function atMost(ms, promise) { return Promise.race([promise, wait(ms)]); }

  function messageBox() {
    if (!msgEl && document.body) {
      // On the page before it says anything, or a screen reader stays silent.
      msgEl = document.createElement('div');
      msgEl.className = 'refresh-msg';
      msgEl.setAttribute('role', 'status');
      document.body.appendChild(msgEl);
    }
    return msgEl;
  }
  function say(text, ms) {
    var el = messageBox();
    if (!el) return;
    clearTimeout(msgTimer);
    el.textContent = text;
    el.classList.toggle('on', !!text);
    if (ms) msgTimer = setTimeout(function () { say(''); }, ms);
  }
  function spin(on) {
    running = on;
    document.querySelectorAll('.refresh-btn').forEach(function (b) {
      b.classList.toggle('busy', on);
      b.setAttribute('aria-busy', String(on));
    });
  }

  // Leaving a box is what saves a note or an edited item, and a tap on a
  // button does not leave it on an iPhone.
  function leaveField() {
    var el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) el.blur();
  }

  // '' when it is safe to go on, or which message to stop with.
  async function settle() {
    for (var i = 0; i < 3; i++) {
      var why = holding();
      if (!why) return '';
      if (why !== 'saving') return why;
      say(SAY.saving);
      try { await atMost(SAVE_MS, page().finishSaving()); } catch (e) { /* asked again below */ }
      if (holding() === 'saving') return 'unsaved';
    }
    return holding() ? 'unsaved' : '';
  }

  async function newest(url, stop) {
    var res = await fetch(url, { cache: 'reload', signal: stop });
    if (!res.ok) throw new Error(url + ' ' + res.status);
    return res.text();
  }
  // The list of scripts and styles is read from the NEW page, which may ask
  // for files this one has never heard of.
  async function fetchNewest() {
    var stop = new AbortController();
    var timer = setTimeout(function () { stop.abort(); }, FETCH_MS);
    try {
      var html = await newest(location.pathname + location.search, stop.signal);
      var urls = [];
      new DOMParser().parseFromString(html, 'text/html')
        .querySelectorAll('script[src], link[rel="stylesheet"][href]').forEach(function (el) {
          var u = new URL(el.getAttribute('src') || el.getAttribute('href'), location.href);
          if (u.origin === location.origin && urls.indexOf(u.href) === -1) urls.push(u.href);
        });
      await Promise.all(urls.map(function (u) { return newest(u, stop.signal); }));
    } finally { clearTimeout(timer); }
  }

  async function refresh() {
    if (running) return;
    spin(true);
    say('');
    var why;
    try {
      leaveField();
      await wait(0);
      why = await settle();
      if (!why) {
        say('');
        try { await fetchNewest(); } catch (e) { why = 'offline'; }
      }
      // Something may have been tapped while that was downloading.
      if (!why) why = await settle();
    } catch (e) { why = 'offline'; }
    if (why) { spin(false); say(SAY[why], 6000); return; }
    try {
      sessionStorage.setItem(KEY, JSON.stringify({
        at: Date.now(), path: location.pathname, place: page().place ? page().place() : null
      }));
    } catch (e) { /* storage blocked: it opens on today instead */ }
    location.reload();
  }

  // Set only on the load that a tap here caused.
  var came = null;
  try {
    came = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    sessionStorage.removeItem(KEY);
    if (came && (came.path !== location.pathname || Date.now() - came.at > 60000)) came = null;
  } catch (e) { came = null; }

  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('.refresh-btn')) refresh();
  });
  if (document.body) messageBox();
  else document.addEventListener('DOMContentLoaded', messageBox);

  window.BeachRefresh = {
    refresh: refresh,
    place: function () { return came && came.place; },
    loaded: function (ok) { if (came) say(ok ? SAY.done : SAY.noPlans, ok ? 2500 : 6000); }
  };
})();
