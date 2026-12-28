// Signs people in and stands between the pages and the new trip storage.
//
// The pages ask one address for a trip and send the whole trip back to it when
// something changes. With accounts on, this answers those requests itself:
// a read becomes one call for the trip's rows, a save becomes only the rows
// that changed (assets/beach-data.js). The pages do not know the difference,
// and with accounts off this file does nothing at all.
//
// Load after merge3.js, tripkeys.js, accounts-config.js and beach-data.js, and
// before a page's own script.
(function () {
  'use strict';
  const cfg = window.BEACH_ACCOUNTS || {}, D = window.BeachData;
  const TRY_KEY = 'bp_accounts_try', AUTH_KEY = 'bp-auth', TRIPS_KEY = 'bp_acct_trips', OPEN_KEY = 'bp_acct_open';
  const MANIFEST = 'beachplz_trips', ACTIVE = 'beachplz_activeTrip', OLD_MANIFEST = 'bp_before_accounts', DIRTY = 'beachplz_tripDirty';
  const OLD_SERVER = /^https:\/\/beach-plz-proxy\.[^/]+\/data\/([^?#]+)/;
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const put = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } };
  const json = k => { try { return JSON.parse(get(k) || 'null'); } catch (e) { return null; } };

  const asked = new URLSearchParams(location.search).get('accounts');
  if (cfg.url && asked === 'try') put(TRY_KEY, '1');
  if (asked === 'stop') put(TRY_KEY, null);
  const active = !!(cfg.url && cfg.key && (cfg.on || get(TRY_KEY) === '1'));
  const A = window.BeachAccounts = { active };
  if (!active) {
    // Trying it swaps this phone's trip list for the account's. Put it back.
    const old = json(OLD_MANIFEST);
    if (old) { put(MANIFEST, old.trips); put(ACTIVE, old.active); put(OLD_MANIFEST, null); put(TRIPS_KEY, null); }
    return;
  }

  // Pages that work without being signed in say so before loading this.
  const open = !!window.BEACH_OPEN_PAGE;
  const here = location.pathname.split('/').pop() || 'index.html';
  const realFetch = window.fetch.bind(window);
  let leaving = false;
  function go(to) { if (!leaving) { leaving = true; location.replace(to); } }
  function toSignIn() { go('account.html?next=' + encodeURIComponent(here + location.search.replace(/[?&]accounts=[^&]*/, '') + location.hash)); }

  // ── The sign-in client ───────────────────────────────────────────────────
  A.ready = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'assets/vendor/supabase-2.121.0.js';
    s.onload = () => resolve(window.supabase.createClient(cfg.url, cfg.key, {
      auth: { storageKey: AUTH_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'implicit' },
      global: { fetch: realFetch },
    }));
    s.onerror = () => reject(new TypeError('Failed to fetch'));
    document.head.appendChild(s);
  });
  A.ready.catch(() => {});

  class Refused extends Error { constructor(why, status) { super(why); this.why = why; this.status = status; } }
  A.Refused = Refused;
  // Calls one of the functions in supabase/migrations. A lost connection throws
  // TypeError, as fetch does; a refusal throws Refused with a word for why.
  A.rpc = async function (name, args, { anon = false } = {}) {
    const client = await A.ready;
    let token = cfg.key;
    if (!anon || get(AUTH_KEY)) {
      const { data } = await client.auth.getSession();
      if (data.session) token = data.session.access_token;
      else if (!anon) {
        // No session in hand. If the phone still holds one it is only waiting
        // for signal to renew it; if it does not, the person is signed out.
        if (get(AUTH_KEY)) throw new TypeError('Failed to fetch');
        if (!open) toSignIn();
        throw new Refused('sign_in', 401);
      }
    }
    const r = await realFetch(`${cfg.url}/rest/v1/rpc/${name}`, { method: 'POST', cache: 'no-store', headers: { apikey: cfg.key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args || {}) });
    if (r.status === 204) return null;
    const body = await r.text(); let data = null; try { data = JSON.parse(body); } catch (e) { /* not ours */ }
    if (r.ok) return data;
    if (r.status >= 500 || r.status === 429) throw new TypeError('Server busy');
    if (r.status === 401 && !anon) { if (!open) toSignIn(); throw new Refused('sign_in', 401); }
    throw new Refused((data && data.code === 'P0001' && data.message) || (data && data.code === '42501' ? 'not_allowed' : 'bad_value'), r.status);
  };

  const WORDS = {
    sign_in: 'Please sign in again.', not_on_trip: 'You are not on this trip any more.', not_allowed: 'You can’t do that on this trip.',
    read_only: 'You can look at this trip, but not change it.', only_admin: 'Only a Trip Admin can change the trip itself.',
    only_admin_adds_people: 'Only a Trip Admin can add people.', only_admin_changes_roles: 'Only a Trip Admin can change roles.',
    not_your_row: 'Only they can change that about themselves.', last_admin: 'A trip needs a Trip Admin. Make someone else one first.',
    not_yourself: 'You can’t do that to yourself.', bad_value: 'Something in it couldn’t be saved. Check it and try again.',
    no_such_link: 'This link isn’t complete. Ask for a new one.', link_off: 'This link was turned off. Ask for a new one.', link_expired: 'This link has expired. Ask for a new one.',
    link_used: 'This link has already been used. If that was you, sign in below.', seat_taken: 'Someone has just taken that name. Ask for your own link.',
    name_needed: 'Type your name first.', already_joined: 'They have already joined.', no_such_person: 'That person isn’t on the trip.', admin_needs_personal_link: 'Someone who runs the trip needs their own link.',
    password_short: 'Use at least 8 characters.', password_long: 'That password is too long.', too_many_people: 'That is more people than a trip can hold.', too_many_trips: 'You have reached the limit of 50 trips.',
    only_system_admin: 'Only the System Admin can do that.',
  };
  A.words = e => (e instanceof Refused ? WORDS[e.why] || 'That didn’t work. Try again.' : 'No connection. Try again in a moment.');

  // ── The trips this account can open ──────────────────────────────────────
  function toManifest(t) {
    return { id: D.tripId(t), name: D.clean(t.name), emoji: D.clean(t.emoji), theme: t.theme, startDate: t.start_date, endDate: t.end_date, location: D.clean(t.location), address: D.clean(t.address),
      crew: t.crew.map(c => D.clean(c.name)), actsKey: t.acts_key || null, dataPath: `${t.slug}.json`, createdAt: Date.parse(t.created_at) || 1, days: D.daysOf(t), datesAt: Number((t.extra || {}).datesAt) || undefined };
  }
  function lay(trips) {
    if (!json(OLD_MANIFEST) && get(MANIFEST)) put(OLD_MANIFEST, JSON.stringify({ trips: get(MANIFEST), active: get(ACTIVE) }));
    // A change made in Trip Settings waits on this phone until the next save
    // sends it, so it is not overwritten with what the account last knew.
    const dirty = get(DIRTY), had = json(MANIFEST) || [];
    put(MANIFEST, JSON.stringify(trips.map(t => (dirty === `${t.slug}.json` && had.find(x => x.dataPath === dirty)) || toManifest(t))));
    const today = new Date().toISOString().slice(0, 10), wanted = get(OPEN_KEY);
    const pick = trips.find(t => t.slug === wanted) || trips.find(t => D.tripId(t) === get(ACTIVE))
      || trips.filter(t => t.end_date >= today).sort((a, b) => (a.start_date < b.start_date ? -1 : 1))[0] || trips[0];
    put(OPEN_KEY, null);
    if (pick) put(ACTIVE, D.tripId(pick));
    trips.forEach(t => {
      if (t.me) TripKeys.set('who', t.me, D.tripId(t)); else TripKeys.remove('who', D.tripId(t));
      TripKeys.set('onboarded', 'true', D.tripId(t));
    });
  }
  A.trips = () => json(TRIPS_KEY) || [];
  A.refreshTrips = async function () {
    const t = await A.rpc('my_trips'), gone = A.trips().filter(x => !t.some(y => y.id === x.id));
    put(TRIPS_KEY, JSON.stringify(t));
    // A trip they were taken off leaves nothing behind on the phone.
    if (gone.length) put(MANIFEST, JSON.stringify((json(MANIFEST) || []).filter(m => !gone.some(g => `${g.slug}.json` === m.dataPath))));
    gone.forEach(g => { try { Object.keys(localStorage).filter(k => k.startsWith('bp_unsent:') && (k.includes(`${g.slug}.json`) || k.includes(`${g.slug}--private-`))).forEach(k => localStorage.removeItem(k)); } catch (e) { /* nothing kept */ } });
    return t;
  };
  A.openAfter = slug => put(OPEN_KEY, slug);
  A.openTrip = function (slug) { put(OPEN_KEY, slug); location.href = 'index.html'; };
  A.signOut = async function () {
    // What this phone kept for offline use goes with the account.
    try { const c = await A.ready; await c.auth.signOut({ scope: 'local' }); } catch (e) { /* offline: still signed out here */ }
    [AUTH_KEY, TRIPS_KEY, MANIFEST, ACTIVE, OLD_MANIFEST].forEach(k => put(k, null));
    try { Object.keys(localStorage).filter(k => /^bp_unsent:/.test(k)).forEach(k => localStorage.removeItem(k)); } catch (e) { /* nothing kept */ }
  };
  A.unsent = () => { try { return Object.keys(localStorage).some(k => /^bp_unsent:/.test(k)); } catch (e) { return false; } };

  if (open) return;
  if (!get(AUTH_KEY)) { window.fetch = () => new Promise(() => {}); toSignIn(); return; }
  if (!A.trips().length) { window.fetch = () => new Promise(() => {}); go('trips.html'); return; }
  lay(A.trips());
  if (here === 'home.html' || here === 'join.html') { go('index.html'); return; }

  // ── Standing in for the old server ───────────────────────────────────────
  const served = new Map();       // `${slug} ${rev}` -> what the page was given
  const stale = new Set();        // trips where the page is showing something that was refused
  const role = new Map();
  const reply = (status, body, headers) => new Response(body === null ? null : JSON.stringify(body), { status, headers: Object.assign({ 'Content-Type': 'application/json' }, headers) });
  const tripFor = slug => A.trips().find(t => t.slug === slug);

  async function read(slug, known) {
    const t = tripFor(slug);
    if (!t) return reply(404, { error: 'No such trip' });
    const rev = known && known.startsWith(`"${slug} `) && !stale.has(slug) ? Number(known.slice(slug.length + 2, -1)) : null;
    const snap = await A.rpc('trip_snapshot', { p_trip: t.id, p_known_rev: rev });
    role.set(slug, snap.role); dress();
    if (snap.unchanged) return new Response(null, { status: 304 });
    remember(t, snap);
    stale.delete(slug);
    const record = D.toRecord(snap), sha = String(snap.rev);
    served.set(`${slug} ${sha}`, { snap, base: JSON.stringify(record) });
    if (served.size > 12) served.delete(served.keys().next().value);
    served.set(`${slug} latest`, served.get(`${slug} ${sha}`));
    return reply(200, { record, sha }, { ETag: `"${slug} ${sha}"` });
  }
  // Keeps the list of trips in step with the trip just read, so a page that
  // reloads for new dates finds the new dates.
  function remember(t, snap) {
    const next = Object.assign({}, t, { role: snap.role, crew: (snap.members || []).filter(m => !m.removed_at).map(m => ({ key: m.key, name: m.name, color: m.color })) });
    Object.keys(snap.trip).forEach(k => { if (k !== 'rev') next[k] = snap.trip[k]; });
    put(TRIPS_KEY, JSON.stringify(A.trips().map(x => (x.id === t.id ? next : x))));
  }
  async function send(tripId, ops) {
    let refused = [];
    for (let i = 0; i < ops.length; i += 400) {
      const part = ops.slice(i, i + 400), out = await A.rpc('apply_changes', { p_trip: tripId, p_ops: part });
      refused = refused.concat(out.results.map((r, n) => (r.ok ? null : Object.assign({ op: part[n] }, r))).filter(Boolean));
    }
    return refused;
  }
  async function write(slug, sent) {
    const t = tripFor(slug);
    if (!t) return reply(404, { error: 'No such trip' });
    let from = served.get(`${slug} ${sent._sha}`) || served.get(`${slug} latest`);
    if (!from) { await read(slug); from = served.get(`${slug} latest`); }
    delete sent._sha;
    const ops = D.changes({ base: JSON.parse(from.base), sent, snap: from.snap, me: t.me, nameOf: id => { try { const a = window.getAct && window.getAct(id); return a ? a.name : ''; } catch (e) { return ''; } } });
    if (!ops.length) return reply(200, { ok: true });
    const refused = await send(t.id, ops);
    if (refused.length) { stale.add(slug); tell(refused); }
    return reply(200, { ok: true });
  }
  async function own(slug, key, sent) {
    const t = tripFor(slug);
    if (!t || !t.me || t.me !== key) return reply(403, { error: 'Not your list' });
    const items = await A.rpc('my_private_items', { p_trip: t.id });
    const base = D.toPrivate(items), name = `${slug} own`, sha = hashOf(JSON.stringify(items));
    if (!sent) { served.set(`${name} ${sha}`, { base: JSON.stringify(base), items }); return reply(200, { record: base, sha }); }
    const from = served.get(`${name} ${sent._sha}`) || { base: JSON.stringify(base), items };
    delete sent._sha;
    const refused = await send(t.id, D.privateChanges({ base: JSON.parse(from.base), sent, items: from.items }));
    if (refused.length) tell(refused);
    return reply(200, { ok: true });
  }
  async function create(slug, sent) {
    const m = sent.trip || {};
    const made = await A.rpc('create_trip', { p: { slug, name: m.name, emoji: m.emoji || '', theme: m.theme || 'ocean', location: m.location || '', address: m.address || '', start_date: m.startDate, end_date: m.endDate, acts_key: m.actsKey || null, crew: m.crew || [] } });
    await A.refreshTrips();
    put(OPEN_KEY, made.slug);
    return reply(200, { ok: true });
  }
  function hashOf(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); }

  window.fetch = async function (input, init) {
    const url = typeof input === 'string' ? input : input && input.url, m = OLD_SERVER.exec(url || '');
    // Party plans and page look-ups still live where they did.
    if (!m || /^party-/.test(m[1])) return realFetch(input, init);
    const path = decodeURIComponent(m[1]).replace(/\.json$/, ''), method = ((init && init.method) || 'GET').toUpperCase();
    const mine = /^(.+?)--private-([\w-]+)$/.exec(path);
    try {
      if (method === 'GET') return mine ? await own(mine[1], mine[2]) : await read(path, new Headers((init && init.headers) || {}).get('If-None-Match'));
      const sent = JSON.parse(init.body);
      if (mine) return await own(mine[1], mine[2], sent);
      return method === 'POST' ? await create(path, sent) : await write(path, sent);
    } catch (e) {
      if (!(e instanceof Refused)) throw e;        // no connection: the page keeps the change and tries again
      if (e.why === 'not_on_trip') { tell([{ why: e.why }]); setTimeout(() => go('trips.html'), 2500); }
      return reply(e.status || 400, { error: e.why });
    }
  };

  // ── Saying what was not saved, and why ───────────────────────────────────
  function tell(refused) {
    const why = [...new Set(refused.map(r => r.why))].map(w => WORDS[w] || WORDS.bad_value).join(' ');
    let bar = document.getElementById('bpNotice');
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'bpNotice'; bar.setAttribute('role', 'alert');
      bar.style.cssText = 'position:fixed;left:12px;right:12px;top:calc(12px + env(safe-area-inset-top));z-index:10000;max-width:440px;margin:0 auto;display:flex;gap:10px;align-items:center;padding:10px 10px 10px 16px;border-radius:14px;background:#7c2d3b;color:#fff;font:700 14px/1.4 Nunito,system-ui,sans-serif;box-shadow:0 10px 30px rgba(15,90,106,.35)';
      const p = document.createElement('span'); p.style.flex = '1';
      const b = document.createElement('button'); b.type = 'button'; b.textContent = 'OK'; b.style.cssText = 'min-height:44px;min-width:52px;border:0;border-radius:10px;background:#fff;color:#7c2d3b;font:inherit';
      b.onclick = () => bar.remove(); bar.append(p, b); document.body.appendChild(bar);
    }
    bar.firstChild.textContent = `Not saved. ${why}`;
  }

  // ── The few things on the pages that accounts change ─────────────────────
  function dress() {
    const t = A.trips().find(x => D.tripId(x) === get(ACTIVE)), r = (t && (role.get(t.slug) || t.role)) || '';
    document.documentElement.classList.toggle('bp-look', r === 'read_only');
    document.documentElement.classList.toggle('bp-crew', r === 'crew' || r === 'read_only');
  }
  const css = document.createElement('style');
  css.textContent = '.bp-look .cb-row:has(input[id$="_doorCode"]),.bp-look .cb-row:has(input[id$="_wifi"]),.bp-look .cb-row:has(input[id$="_wifiPw"]),.bp-look .cb-addstay,.bp-look .cb-stay-drop,.bp-look .ac-add,.bp-look .ac-del,.bp-look #fab,.bp-look .cc-add,.bp-look .tw-add,.bp-look .dinner-add,.bp-look #condoAddStay{display:none!important}.bp-look .cb-row input,.bp-look .cb-stay-name{pointer-events:none}';
  document.head.appendChild(css);
  dress();
  document.addEventListener('DOMContentLoaded', () => {
    if (typeof window.showTripsHome === 'function') window.showTripsHome = () => { location.href = 'trips.html'; };
    ['saveBin', 'saveRecord'].forEach(name => {
      const save = window[name];
      if (typeof save === 'function') window[name] = function (patch) { try { D.tidy(name === 'saveBin' ? state : patch); } catch (e) { /* save it as it is */ } return save.apply(this, arguments); };
    });
    // Invites are made on the trips page now, one per person.
    const box = document.getElementById('tsInviteState');
    if (box) {
      const a = document.createElement('a'); a.href = 'trips.html#people'; a.textContent = 'People and invites'; a.style.cssText = 'display:inline-flex;align-items:center;min-height:44px;font-weight:800';
      box.replaceWith(a);
      ['tsInviteWrap', 'tsInviteMake', 'tsInviteOff'].forEach(id => { const e = document.getElementById(id); if (e) e.style.cssText = 'display:none!important'; });
      window.renderInviteRow = () => {};
      const share = document.getElementById('tsShareLink'), row = share && share.closest('.nt-field, .ts-field, .form-row, div');
      if (row) row.style.display = 'none';
    }
  });
})();
