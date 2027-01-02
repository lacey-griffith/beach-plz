// Two things: opens the app with no signal, and makes sure a page and its
// files always come from the same version of the app.
//
// The second is because GitHub Pages lets a browser keep each file for ten
// minutes, counted from when that file was fetched. So for ten minutes after
// something was published a phone could get the new page with an older script,
// and whatever needed both did not work.
//
// So the app is kept as a whole set: the pages below with every script, style
// and picture they ask for. Opening one of them asks the network whether there
// is a newer one. If not, the set we have is shown. If so, everything that goes
// with it is fetched first and then they all change over together. If that
// cannot be done in a few seconds the set we have is shown, complete, and the
// new one is used the next time a page is opened.
//
// What it never touches: the trip (that is assets/kept.js), sign-ins, and
// anything that is sent rather than fetched.
//
// To be rid of it: publish this file with one line, self.registration.unregister().
'use strict';
const PAGES = ['index.html', 'lists.html', 'profile.html', 'home.html'];
const SLOW_MS = 6000;         // the newest this long in coming, page and files together: what we have is shown
const GIVE_UP_MS = 60000;     // and after this long it is not coming
const LOOK_MS = 10 * 60000;   // how often to look whether a file changed when its page did not
const JUST_MS = 60000;        // a set checked this recently is the newest there is
const SET = 'beach-app-', NOTES = 'beach-sets';
const HOME = new URL('./', self.location.href);
const at = file => new URL(file, HOME).href;
const OURS = new Set(PAGES.map(at));

// The name something is kept under. Never with what follows the "?", which can
// be an invite. Null for what is not kept.
function nameOf(url) {
  const u = new URL(url);
  if (u.origin !== HOME.origin || !u.pathname.startsWith(HOME.pathname)) return null;
  const file = u.pathname.slice(HOME.pathname.length) || 'index.html';
  return PAGES.includes(file) || (/^assets\/[\w./-]+\.(js|css|png|svg|jpg|webp|woff2)$/.test(file) && !file.includes('..')) ? at(file) : null;
}
const stamp = res => Date.parse(res.headers.get('last-modified') || '') || 0;
const within = (ms, promise) => new Promise(r => { const t = setTimeout(r, Math.max(0, ms), null); promise.then(v => { clearTimeout(t); r(v); }, () => { clearTimeout(t); r(null); }); });

// ── Which set is in use ───────────────────────────────────────────────────
// `now` is the one pages are shown from. `next` is a newer one, complete, that
// takes over when a page is opened and never while one is loading.
async function note(key, value) {
  const c = await caches.open(NOTES), k = at(key);
  if (value === undefined) { const r = await c.match(k); return r ? r.text() : null; }
  if (value === null) await c.delete(k); else await c.put(k, new Response(String(value)));
  return value;
}
async function from(set, name) { return set && await caches.has(set) ? (await caches.open(set)).match(name) : undefined; }
const kept = async name => from(await note('now'), name);
async function newest(name) { return (await from(await note('next'), name)) || kept(name); }
let taking = true;   // false from being fetched until taking over: the worker before this one may still be showing pages, from a set of its own
async function tidy() {
  if (!taking) return;
  const used = [await note('now'), await note('next')];
  for (const k of await caches.keys()) if (k.startsWith(SET) && !used.includes(k)) await caches.delete(k);
}
async function change() {
  const next = await note('next'); if (!next) return;
  if (await caches.has(next)) await note('now', next);
  await note('next', null); await tidy();
}

// ── Getting a whole set ───────────────────────────────────────────────────
// Every file checked with the server, whatever the browser has of it. Throws
// when any of it cannot be had: part of a set is no use.
async function gather(signal) {
  const got = new Map(), files = new Set();
  const get = async (name, ask = name) => {
    const res = await fetch(ask, { cache: 'no-cache', signal });
    if (res.status === 404) { got.delete(name); return; }   // named somewhere but not there: not for this to settle
    if (res.status !== 200 || res.redirected) throw new Error(`${res.status} ${name}`);
    got.set(name, { stamp: stamp(res), headers: Object.fromEntries(['content-type', 'last-modified'].filter(h => res.headers.has(h)).map(h => [h, res.headers.get(h)])), body: await res.arrayBuffer() });
  };
  const more = () => {   // what the pages ask for that is not on the list yet
    const fresh = [];
    for (const p of OURS) for (const m of (got.has(p) ? new TextDecoder().decode(got.get(p).body) : '').matchAll(/(?:src|href)="(assets\/[^"?#]+)"/g)) {
      const n = nameOf(at(m[1])); if (n && !files.has(n)) { files.add(n); fresh.push(n); }
    }
    return fresh;
  };
  await Promise.all([...OURS].map(n => get(n)));
  more();
  // And what was only asked for later on, like the map's own files.
  const now = await note('now');
  if (now && await caches.has(now)) for (const q of await (await caches.open(now)).keys()) if (!OURS.has(q.url)) files.add(q.url);
  await Promise.all([...files].map(n => get(n)));
  // What is published together carries the same time. One with an earlier time
  // may be a copy still going round on the way here, so that is asked about
  // once more, at an address no copy can answer for.
  const last = Math.max(...[...got.values()].map(f => f.stamp));
  await Promise.all([...got].map(async ([n, f]) => {
    if (!f.stamp || f.stamp >= last) return;
    const ask = `${n}?at=${last}`, res = await fetch(ask, { method: 'HEAD', cache: 'no-store', signal });
    if (res.status === 200 && stamp(res) > f.stamp) await get(n, ask);
  }));
  await Promise.all(more().map(n => get(n, `${n}?at=${last}`)));
  if (!got.has(at('index.html'))) throw new Error('no app there');
  return got;
}
let gathering = null;
function whole() {
  if (!gathering) {
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), GIVE_UP_MS);
    gathering = gather(stop.signal).finally(() => { clearTimeout(t); gathering = null; });
  }
  return gathering;
}
async function differs(got) {
  for (const [n, f] of got) {
    const had = await newest(n); if (!had || stamp(had) !== f.stamp) return true;
    const a = new Uint8Array(await had.arrayBuffer()), b = new Uint8Array(f.body);
    if (a.length !== b.length || a.some((x, i) => x !== b[i])) return true;
  }
  return false;
}
// Put by under a name of its own, and only when all of it is there, pointed at.
async function store(got, as) {
  const name = `${SET}${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  try {
    const c = await caches.open(name);
    for (const [n, f] of got) await c.put(n, new Response(f.body, { headers: f.headers }));
    await note(as, name); if (as === 'now') await note('next', null);
    await note('looked', Date.now());
  } catch (e) {
    // No room. Nothing kept, and everything from the network, is better than
    // staying on an old set for good.
    await caches.delete(name); await note('now', null).catch(() => {}); await note('next', null).catch(() => {});
  }
  await tidy();
}
// The newest set, ready for the next page that is opened.
async function look() {
  const got = await whole();
  if (await differs(got)) await store(got, await note('now') ? 'next' : 'now'); else await note('looked', Date.now());
}

// ── Answering ─────────────────────────────────────────────────────────────
const ask = url => fetch(url, { cache: 'no-cache', credentials: 'same-origin' });

async function openPage(name, url, later) {
  const began = Date.now(), left = () => SLOW_MS - (Date.now() - began);
  await change();
  const had = await kept(name), asked = ask(url);
  if (!had) { later(asked.then(look)); return asked; }
  const newer = res => res.status === 200 && (!stamp(res) || stamp(res) > stamp(had));   // an earlier one is a copy still going round
  const res = await within(left(), asked);
  if (!res) { later(asked.then(r => (newer(r) ? look() : null))); return had; }
  if (!newer(res)) {
    if (Date.now() - Number(await note('looked')) > LOOK_MS) later(look());
    return had;
  }
  const got = await within(left(), whole());
  if (!got) { later(look()); return had; }
  await store(got, 'now');
  return (await kept(name)) || res;
}
// Asked for the newest and nothing else, by the Refresh button or by a page
// that has found out there is a newer one. Both open the page again when they
// have it, so the answer waits until the whole set is here. What we had would
// be a wrong answer.
async function newestPage(name, q) {
  await look();
  return (await newest(name)) || fetch(q);
}
async function file(name, q, clientId, later) {
  if (q.cache === 'reload' || q.cache === 'no-store') return (Date.now() - Number(await note('looked')) < JUST_MS && await newest(name)) || fetch(q);
  // Only the pages that are kept get kept files. The others come from the
  // network, and so do theirs.
  const c = clientId ? await self.clients.get(clientId) : null, ours = !c || OURS.has(nameOf(c.url));
  const had = ours ? await kept(name) : null; if (had) return had;
  const res = await ask(q.url), now = ours && res.status === 200 && !res.redirected ? await note('now') : null;
  if (now) { const copy = res.clone(); later(caches.open(now).then(x => x.put(name, copy))); }
  return res;
}

self.addEventListener('install', e => { taking = false; self.skipWaiting(); e.waitUntil(look()); });   // not there until it has a whole set; tried again on the next opening
self.addEventListener('activate', e => { taking = true; e.waitUntil(tidy().then(() => self.clients.claim())); });

self.addEventListener('fetch', e => {
  const q = e.request; if (q.method !== 'GET') return;
  const name = nameOf(q.url), rest = [], later = p => rest.push(p.catch(() => { /* no signal, or no room: the next opening tries again */ }));
  let answer;
  if (q.mode === 'navigate') {
    if (name && OURS.has(name)) answer = openPage(name, q.url, later);
    else if (/^[\w-]+\.html$/.test(q.url.startsWith(HOME.href) ? new URL(q.url).pathname.slice(HOME.pathname.length) : '')) answer = ask(q.url);
    else return;
  } else if (!name) return;
  else if (OURS.has(name)) { if (q.cache !== 'reload' && q.cache !== 'no-store') return; answer = newestPage(name, q); }
  else answer = file(name, q, e.clientId, later);
  e.respondWith(answer);
  e.waitUntil(answer.then(() => Promise.all(rest), () => Promise.all(rest)));
});
