// Lets the game open with no signal. With a signal, every file still comes from
// the network, so what was last published is what people get. It never touches
// the game itself: marks made with no signal are kept by app.js.
'use strict';
const CACHE = 'family-bingo-2';
const FILES = ['./', 'style.css', 'app.js', 'config.js', 'vendor/qrcode.js', 'icon.svg', 'fonts/fredoka-latin-standard-normal.woff2', 'fonts/fredoka-latin-ext-standard-normal.woff2', 'fonts/permanent-marker-latin-400-normal.woff2'];
const NAMES = new Set(FILES.map(f => new URL(f, self.location).href));
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(new URL(f, self.location), { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith('family-bingo-') && k !== CACHE).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = e.request.url.split(/[?#]/)[0].replace(/index\.html$/, '');
  if (e.request.method !== 'GET' || !NAMES.has(url)) return;
  // Past the browser's own ten-minute copy, so a fix reaches a phone the next time it opens the game.
  const fresh = fetch(e.request.url, { cache: 'no-cache' });
  // Kept even when it arrives too late to be shown this time.
  e.waitUntil(fresh.then(async r => { if (r.ok) { const copy = r.clone(); await (await caches.open(CACHE)).put(url, copy); } }).catch(() => {}));
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), had = await cache.match(url);
    if (!had) return fresh;
    return Promise.race([fresh.catch(() => had), new Promise(r => setTimeout(r, 4000, had))]);
  })());
});
