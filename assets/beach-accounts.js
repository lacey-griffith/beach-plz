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
  const MANIFEST = 'beachplz_trips', ACTIVE = 'beachplz_activeTrip', OLD_MANIFEST = 'bp_before_accounts', DIRTY = 'beachplz_tripDirty', SEEN = 'bp_acct_on';
  const OLD_SERVER = /^https:\/\/beach-plz-proxy\.[^/]+\/data\/([^?#]+)/;
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const put = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } };
  const json = k => { try { return JSON.parse(get(k) || 'null'); } catch (e) { return null; } };

  // `ok` is what the pages look for before they talk to the old server: see the
  // few lines after this file's tag. Without the switch or the translator, this
  // phone must not guess which storage it belongs to.
  if (!window.BEACH_ACCOUNTS || !D) { window.BeachAccounts = { active: false, ok: false }; return; }
  const asked = new URLSearchParams(location.search).get('accounts');
  if (cfg.url && asked === 'try') put(TRY_KEY, '1');
  if (asked === 'stop') put(TRY_KEY, null);
  const active = !!(cfg.url && cfg.key && (cfg.on || get(TRY_KEY) === '1'));
  const A = window.BeachAccounts = { active, ok: true };
  put(SEEN, active ? '1' : null);
  const trying = active && !cfg.on, UNSENT = /^bp_unsent:/;
  const unsentKeys = () => { try { return Object.keys(localStorage).filter(k => UNSENT.test(k)); } catch (e) { return []; } };
  if (!active) {
    // Trying it swaps this phone's trip list for the account's. Put it back.
    const old = json(OLD_MANIFEST);
    if (old) { unsentKeys().forEach(k => put(k, null)); Object.keys(old.unsent || {}).forEach(k => put(k, old.unsent[k])); put(AUTH_KEY, null); put(MANIFEST, old.trips); put(ACTIVE, old.active); put(OLD_MANIFEST, null); put(TRIPS_KEY, null); }
    return;
  }

  // The crew album: a page of its own, and only for people who are signed in.
  const album = cfg.album || {}, ALBUM_TRY = 'bp_album_try', askedAlbum = new URLSearchParams(location.search).get('album');
  if (askedAlbum === 'try' || askedAlbum === 'stop') put(ALBUM_TRY, askedAlbum === 'try' ? '1' : null);
  A.album = album.url && (album.on || get(ALBUM_TRY) === '1') ? album.url.replace(/\/$/, '') : null;
  // Pictures kept for looking at without signal, and photos still on their way.
  // Waited for, though not for long: the page that asks is about to go.
  const ALBUM_UNSENT = 'bp_album_unsent', soon = p => Promise.race([p.catch(() => {}), new Promise(r => setTimeout(r, 1500))]);
  A.forgetAlbum = () => soon((async () => {
    put(ALBUM_UNSENT, null);
    await Promise.all([window.caches && caches.delete('bp-album'), window.indexedDB && new Promise(r => { const q = indexedDB.deleteDatabase('bp-album'); q.onsuccess = q.onerror = r; })]);
  })());
  A.forgetAlbumOf = ids => soon((async () => {
    if (!window.caches || !await caches.has('bp-album')) return;
    const box = await caches.open('bp-album');
    for (const q of await box.keys()) if (ids.some(id => q.url.includes(`/kept/${id}/`))) await box.delete(q);
  })());
  A.uid = () => ((json(AUTH_KEY) || {}).user || {}).id || null;

  // Pages that work without being signed in say so before loading this.
  const open = !!window.BEACH_OPEN_PAGE;
  const here = location.pathname.split('/').pop() || 'index.html';
  const realFetch = window.fetch.bind(window);
  let leaving = false;
  function go(to) { if (!leaving) { leaving = true; location.replace(to); } }
  function toSignIn() { go('account.html?next=' + encodeURIComponent(here + location.search.replace(/[?&]accounts=[^&]*/, '') + location.hash)); }

  // ── The sign-in client ───────────────────────────────────────────────────
  let client = null;
  function load() {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'assets/vendor/supabase-2.121.0.js';
      s.onload = () => (window.supabase ? resolve(window.supabase.createClient(cfg.url, cfg.key, {
        auth: { storageKey: AUTH_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'implicit' },
        global: { fetch: realFetch },
      })) : reject(new TypeError('Failed to fetch')));
      s.onerror = () => { s.remove(); reject(new TypeError('Failed to fetch')); };
      document.head.appendChild(s);
    });
  }
  // Asked for again if it did not arrive the first time.
  Object.defineProperty(A, 'ready', { get: () => client || (client = load().catch(e => { client = null; throw e; })) });
  A.ready.catch(() => {});

  // Who is signed in, and the token that says so. `fresh` asks for a new one.
  A.token = async function (fresh) {
    const c = await A.ready;
    if (fresh) { const { error } = await c.auth.refreshSession(); if (error && !(error.status >= 400 && error.status < 500)) throw new TypeError('Failed to fetch'); }
    const { data } = await c.auth.getSession();
    if (data.session) return { token: data.session.access_token, uid: data.session.user.id };
    if (get(AUTH_KEY) && !fresh) throw new TypeError('Failed to fetch');     // waiting for signal to renew it
    put(AUTH_KEY, null); if (!open) toSignIn();
    throw new Refused('sign_in', 401);
  };

  class Refused extends Error { constructor(why, status) { super(why); this.why = why; this.status = status; } }
  A.Refused = Refused;
  // Calls one of the functions in supabase/migrations. A lost connection throws
  // TypeError, as fetch does; a refusal throws Refused with a word for why.
  A.rpc = async function (name, args, { anon = false, again = false } = {}) {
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
    if (r.status === 401 && !anon) {
      // Once more with a fresh session. If that is refused too, the phone only
      // thinks it is signed in: let go of it, or the pages send it in circles.
      if (!again) {
        const { data: n, error: no } = await client.auth.refreshSession();
        if (no && !(no.status >= 400 && no.status < 500)) throw new TypeError('Failed to fetch');   // no signal, not a no
        if (n && n.session) return A.rpc(name, args, { again: true });
      }
      put(AUTH_KEY, null); if (!open) toSignIn(); throw new Refused('sign_in', 401);
    }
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
    name_needed: 'Type your name first.', already_joined: 'They have already joined.', lists_waiting: 'Private lists are waiting for them, so only the System Admin can make this link.', no_such_person: 'That person isn’t on the trip.', admin_needs_personal_link: 'Someone who runs the trip needs their own link.',
    trip_dates: 'A trip can be up to 60 days, and one that runs from February into March up to four weeks.', password_short: 'Use at least 8 characters.', password_long: 'That password is too long.', too_many_people: 'That is more people than a trip can hold.', too_many_trips: 'You have reached the limit of 50 trips.',
    only_system_admin: 'Only the System Admin can do that.',
    need_seat: 'You need a place on this trip to add photos. Add yourself under People and invites.', not_your_photo: 'Only the person who added it, or a Trip Admin, can do that.',
    taken_down: 'Someone asked for this photo to be taken down, so it can’t be added again.', album_full: 'The album is full, so nothing more can be added for now.',
    too_big: 'This one is too big for the album.', video: 'Videos can’t go in the album yet.', lost: 'This one didn’t stay on the phone. Pick it again.', not_clean: 'This photo couldn’t be read.', gone: 'This photo isn’t in the album any more.',
  };
  A.words = e => (e instanceof Refused ? WORDS[e.why] || 'That didn’t work. Try again.' : 'No connection. Try again in a moment.');

  // ── The trips this account can open ──────────────────────────────────────
  function toManifest(t) {
    return { id: D.tripId(t), name: D.clean(t.name), emoji: D.clean(t.emoji), theme: t.theme, startDate: t.start_date, endDate: t.end_date, location: D.clean(t.location), address: D.clean(t.address),
      crew: t.crew.map(c => D.clean(c.name)), actsKey: t.acts_key || null, dataPath: `${t.slug}.json`, createdAt: Date.parse(t.created_at) || 1, days: D.daysOf(t), datesAt: Number((t.extra || {}).datesAt) || undefined };
  }
  function lay(trips) {
    if (!json(OLD_MANIFEST) && get(MANIFEST)) {
      const unsent = {};
      // Only trying it out: what is still waiting for the old server stays with it.
      if (trying) unsentKeys().forEach(k => { unsent[k] = get(k); put(k, null); });
      put(OLD_MANIFEST, JSON.stringify({ trips: get(MANIFEST), active: get(ACTIVE), unsent }));
    }
    // It was only trying, and now it is on for everyone: what was waiting then
    // is sent after all.
    const old = trying ? null : json(OLD_MANIFEST);
    if (old && old.unsent && Object.keys(old.unsent).length) { Object.keys(old.unsent).forEach(k => { if (!get(k)) put(k, old.unsent[k]); }); old.unsent = {}; put(OLD_MANIFEST, JSON.stringify(old)); }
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
    if (gone.length) await A.forgetAlbumOf(gone.map(g => g.id));
    return t;
  };
  A.openAfter = slug => put(OPEN_KEY, slug);
  A.openTrip = function (slug) { put(OPEN_KEY, slug); location.href = 'index.html'; };
  A.signOut = async function ({ keep = false } = {}) {
    try { const c = await A.ready; await c.auth.signOut({ scope: 'local' }); } catch (e) { /* offline: still signed out here */ }
    // What this phone kept for offline use goes with the account. The trips it
    // had before accounts are not the account's, and stay put by.
    [AUTH_KEY, TRIPS_KEY, MANIFEST, ACTIVE].forEach(k => put(k, null));
    if (!keep) { unsentKeys().forEach(k => put(k, null)); await A.forgetAlbum(); }
  };
  A.unsent = () => unsentKeys().length > 0 || get(ALBUM_UNSENT) === '1';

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
    crowded(record._shifted);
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
  async function send(tripId, ops, rev) {
    let refused = [];
    send.rev = rev;
    for (let i = 0; i < ops.length; i += 400) {
      const part = ops.slice(i, i + 400), out = await A.rpc('apply_changes', Object.assign({ p_trip: tripId, p_ops: part }, rev !== undefined && !i ? { p_rev: rev } : {}));
      if (out.moved) return null;
      send.rev = out.rev;
      refused = refused.concat(out.results.map((r, n) => (r.ok ? null : Object.assign({ op: part[n] }, r))).filter(Boolean));
    }
    return refused;
  }
  // One value the tables won't take should cost that value, not the rest of
  // what was typed with it: try again without each part in turn.
  async function salvage(tripId, refused) {
    const left = [], lost = [];
    for (const r of refused) {
      const keys = r.why === 'bad_value' && r.op.set && r.op.t !== 'trip' ? Object.keys(r.op.set) : [];
      if (keys.length < 2) { left.push(r); continue; }
      const out = await A.rpc('apply_changes', { p_trip: tripId, p_ops: keys.map(k => { const set = Object.assign({}, r.op.set); delete set[k]; return Object.assign({}, r.op, { set }); }) });
      const k = keys.filter((k, i) => out.results[i].ok);
      if (k.length) lost.push(...k); else left.push(r);
    }
    return { left, lost };
  }
  async function write(slug, sent) {
    const t = tripFor(slug);
    if (!t) return reply(404, { error: 'No such trip' });
    let from = served.get(`${slug} ${sent._sha}`) || served.get(`${slug} latest`);
    if (!from) { await read(slug); from = served.get(`${slug} latest`); }
    delete sent._sha;
    const work = () => D.changes({ base: JSON.parse(from.base), sent, snap: from.snap, me: t.me, nameOf: id => { try { const a = window.getAct && window.getAct(id); return a ? a.name : ''; } catch (e) { return ''; } } });
    let ops = work(), refused = [], rev = from.snap.rev, noTrip = [];
    if (!ops.length) return reply(200, { ok: true });
    // The trip itself first, and alone: every day in the rest is read against
    // its dates, so if those are refused, the rest is worked out without them.
    const first = ops.filter(o => o.t === 'trip');
    if (first.length) {
      refused = await send(t.id, first, rev); rev = send.rev;
      if (refused && refused.length) { noTrip = refused; refused = []; delete sent.trip; ops = work(); }
      else ops = ops.filter(o => o.t !== 'trip');
    }
    if (refused && ops.length) refused = await send(t.id, ops, rev);
    if (refused === null) {
      // Somebody saved first. The page takes theirs, keeps its own on top, and
      // sends again: what it has always done.
      await read(slug); const now = served.get(`${slug} latest`);
      return reply(409, { error: 'Someone saved first', record: JSON.parse(now.base), sha: String(now.snap.rev) });
    }
    refused = noTrip.concat(refused);
    if (refused.length) {
      const { left, lost } = await salvage(t.id, refused);
      stale.add(slug); refused = left;
      if (left.length) tell(left);
      else if (lost.length) say(`Saved, but this part couldn’t be: ${[...new Set(lost.map(k => PART[k] || k.replace(/_/g, ' ')))].join(', ')}.`);
      // Dates they may not change: put the page back on the trip's own.
      if (noTrip.length) { put(DIRTY, null); await A.refreshTrips().catch(() => {}); setTimeout(() => { if (!window.beachBusy || !window.beachBusy()) location.reload(); }, 5000); }
      // The Me page has a line of its own for this, and would say "Saved".
      if (left.length && here === 'profile.html') return reply(422, { error: left[0].why });
    }
    return reply(200, { ok: true });
  }
  const PART = { url: 'the link', link: 'the link', override: 'the edits to its details', cost: 'the cost', note: 'the note', body: 'the text', lat: 'the place on the map', lng: 'the place on the map', extra: 'some details' };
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
    say(`Not saved. ${[...new Set(refused.map(r => (r.why === 'bad_value' && r.op && r.op.t === 'trip' ? 'trip_dates' : r.why)))].map(w => WORDS[w] || WORDS.bad_value).join(' ')}`);
  }
  // Stops the calendar cannot show at their own time, said once each.
  const told = new Set();
  function crowded(list) {
    const news = (list || []).filter(x => !told.has(`${x.id} ${x.want} ${x.slot}`)); if (!news.length) return;
    news.forEach(x => told.add(`${x.id} ${x.want} ${x.slot}`));
    const time = s => { const m = 480 + s * 30, h = Math.floor(m / 60); return `${h % 12 || 12}:${m % 60 ? '30' : '00'}`; };
    const day = d => d[0].toUpperCase() + d.slice(1, 3);
    say(news.slice(0, 3).map(x => (x.slot === null ? `${day(x.day)} is full, so ${x.name} at ${time(x.want)} doesn’t show. Move something off that day to see it.` : `Two plans are at ${time(x.want)} on ${day(x.day)}, so ${x.name} shows at ${time(x.slot)}.`)).join(' '));
  }
  function say(words) {
    if (!document.body) { document.addEventListener('DOMContentLoaded', () => say(words)); return; }
    let bar = document.getElementById('bpNotice');
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'bpNotice'; bar.setAttribute('role', 'alert');
      bar.style.cssText = 'position:fixed;left:12px;right:12px;top:calc(12px + env(safe-area-inset-top));z-index:10000;max-width:440px;margin:0 auto;display:flex;gap:10px;align-items:center;padding:10px 10px 10px 16px;border-radius:14px;background:#7c2d3b;color:#fff;font:700 14px/1.4 Nunito,system-ui,sans-serif;box-shadow:0 10px 30px rgba(15,90,106,.35)';
      const p = document.createElement('span'); p.style.flex = '1';
      const b = document.createElement('button'); b.type = 'button'; b.textContent = 'OK'; b.style.cssText = 'min-height:44px;min-width:52px;border:0;border-radius:10px;background:#fff;color:#7c2d3b;font:inherit';
      b.onclick = () => bar.remove(); bar.append(p, b); document.body.appendChild(bar);
    }
    bar.firstChild.textContent = words;
  }

  // ── The few things on the pages that accounts change ─────────────────────
  function dress() {
    const t = A.trips().find(x => D.tripId(x) === get(ACTIVE)), r = (t && (role.get(t.slug) || t.role)) || '';
    document.documentElement.classList.toggle('bp-look', r === 'read_only');
    document.documentElement.classList.toggle('bp-crew', r === 'crew' || r === 'read_only');
  }
  const css = document.createElement('style');
  css.textContent = '.bp-crew [onclick="openTripSettings()"]{display:none!important}.bp-look .st-chip:has([id$="_doorCode"]),.bp-look .st-chip:has([id$="_wifi"]),.bp-look .st-chip:has([id$="_wifiPw"]),.bp-look [data-drop-stay],.bp-look [data-add-link],.bp-look .jelly-add-all,.bp-look .ac-star,.bp-look .tmap-star,.bp-look .bar-add,.bp-look .cv-add,.bp-look .ac-add,.bp-look .ac-del,.bp-look #fab,.bp-look .cc-add,.bp-look .tw-add,.bp-look .dinner-add,.bp-look #condoAddStay{display:none!important}.bp-look .cb-stay textarea{pointer-events:none}.bp-look .bar{grid-template-columns:repeat(3,1fr)}';
  document.head.appendChild(css);
  dress();
  document.addEventListener('DOMContentLoaded', () => {
    if (typeof window.showTripsHome === 'function') window.showTripsHome = () => { location.href = 'trips.html'; };
    // A stop gets its id the moment it is added, before anything is sent, so
    // however often it is sent, and wherever it is moved meanwhile, it is one stop.
    const name = placed => { Object.values(placed || {}).forEach(day => { let id = null; Object.keys(day || {}).map(Number).sort((a, b) => a - b).forEach(s => { const e = day[s]; if (!e) return; if (e.isStart) id = e.sid || newId(); if (!e.sid && id) e.sid = id; }); }); };
    const newId = () => 'st-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    // The crew list on the phone is only a copy: the trip says who is on it.
    if (here === 'index.html' && typeof window.crewToPeople === 'function') { const was = window.crewToPeople; window.crewToPeople = (crew, have) => (have && have.length ? have : was(crew, have)); }
    // New dates need one reload. If the phone can't keep them, not a second.
    if (typeof window.reloadForNewDates === 'function') { const was = window.reloadForNewDates; window.reloadForNewDates = () => { try { const t = A.trips().find(x => D.tripId(x) === get(ACTIVE)), k = 'bp_dates ' + (t ? t.slug + t.start_date + t.end_date : ''); if (sessionStorage.getItem(k) > Date.now() - 60000) return; sessionStorage.setItem(k, Date.now()); } catch (e) { return; } was(); }; }
    ['saveBin', 'saveRecord'].forEach(fn => {
      const save = window[fn];
      if (typeof save === 'function') window[fn] = function (patch) { try { if (fn === 'saveBin') { name(state.placed); Object.values(state.shelved || {}).forEach(x => { if (x) [x].concat(Array.isArray(x.earlier) ? x.earlier : []).forEach(y => { if (y) delete y.sid; }); }); } D.tidy(fn === 'saveBin' ? state : patch); } catch (e) { /* save it as it is */ } return save.apply(this, arguments); };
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
