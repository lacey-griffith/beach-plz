// Opens the app with no signal. This is the only thing it is for: with a
// signal every page, script and style still comes from the network, every time,
// so what has just been published is what people get.
//
// What it keeps: the pages below and the app's own scripts, styles and
// pictures, as they last arrived. What it never touches: the trip (that is
// assets/kept.js), sign-ins, and anything that is sent rather than fetched.
//
// To be rid of it: publish this file with one line, self.registration.unregister().
'use strict';
const CACHE = 'beach-app-1';
const PAGES = ['index.html', 'lists.html', 'profile.html', 'home.html'];
const SLOW_MS = 6000;        // a page this long in coming is shown from the phone instead
const HOME = new URL('./', self.location.href);
const fromPhone = new Set(); // open pages that were shown from the phone: their scripts come from there too, so the two match

// The name something is kept under. Never with what follows the "?", which can
// be an invite. Null for what is not kept.
function nameOf(url) {
  const u = new URL(url);
  if (u.origin !== HOME.origin || !u.pathname.startsWith(HOME.pathname)) return null;
  const file = u.pathname.slice(HOME.pathname.length) || 'index.html';
  return PAGES.includes(file) || (/^assets\/[\w./-]+\.(js|css|png|svg|jpg|webp|woff2)$/.test(file) && !file.includes('..')) ? new URL(file, HOME).href : null;
}
async function put(name, res) {
  if (!res || res.status !== 200 || res.type === 'opaque' || res.redirected) return;
  try { await (await caches.open(CACHE)).put(name, res); } catch (e) { /* no room: it just will not open with no signal */ }
}
const kept = async name => (await caches.open(CACHE)).match(name);

// All four pages with everything they ask for, so Lists opens with no signal
// even if it has not been looked at yet.
async function stock() {
  const wanted = new Set();
  await Promise.all(PAGES.map(async p => {
    const url = new URL(p, HOME).href;
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) return;
      const html = await res.clone().text();
      await put(url, res);
      for (const m of html.matchAll(/(?:src|href)="(assets\/[^"?#]+)"/g)) { const n = nameOf(new URL(m[1], HOME).href); if (n) wanted.add(n); }
    } catch (e) { /* no signal just now: kept as they are opened */ }
  }));
  await Promise.all([...wanted].map(async n => { try { await put(n, await fetch(n, { cache: 'no-cache' })); } catch (e) { /* the same */ } }));
}

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(stock()); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('beach-app-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const q = e.request, name = q.method === 'GET' ? nameOf(q.url) : null;
  if (!name) return;
  const network = fetch(q);
  e.waitUntil(network.then(res => put(name, res.clone()), () => {}));
  // Asked for the newest and nothing else (the Refresh button, and the check
  // for a newer version): an older copy would be a wrong answer.
  if (q.cache === 'reload' || q.cache === 'no-store') { e.respondWith(network); return; }
  const page = q.mode === 'navigate';
  e.respondWith((async () => {
    if (!page && fromPhone.has(e.clientId)) { const had = await kept(name); if (had) { network.catch(() => {}); return had; } }
    let timer;
    const slow = new Promise(r => { timer = setTimeout(r, SLOW_MS, null); });
    const first = await Promise.race([network.catch(() => null), slow]);
    clearTimeout(timer);
    if (first) return first;
    const had = await kept(name);
    if (!had) return network;
    network.catch(() => {});
    if (page && e.resultingClientId) fromPhone.add(e.resultingClientId);
    return had;
  })());
});
