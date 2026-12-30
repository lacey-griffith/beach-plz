// assets/album-add.js: getting photos from the phone into the album.
//
// Each photo picked is first made ready and set aside on the phone, then sent.
// So a lost signal, a closed page or an empty battery costs nothing that was
// set aside: the next time the album opens, it goes on from there. A photo is
// only let go of once the server has said it has it.
(function () {
  'use strict';
  const A = window.BeachAccounts, F = window.PhotoFile, N = window.AlbumNet;
  if (!N) return;
  const Q = window.AlbumAdd = { items: [], left: 0, paused: false, waiting: false, onchange() {}, onadded() {} };
  const MB = 1048576, AT_ONCE = 2, GIVE_UP_MS = 10 * 60000;

  // ── Set aside on the phone ───────────────────────────────────────────────
  let db = null;
  const open = () => db || (db = new Promise((yes, no) => {
    const r = indexedDB.open('bp-album', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('queue', { keyPath: 'k' });
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); db = null; }; yes(r.result); };
    r.onerror = () => no(r.error); r.onblocked = () => no(new Error('blocked'));
  }).catch(e => { db = null; throw e; }));
  const ask = async (mode, fn) => { const d = await open(); return new Promise((yes, no) => { const t = d.transaction('queue', mode), r = fn(t.objectStore('queue')); t.oncomplete = () => yes(r.result); t.onerror = t.onabort = () => no(t.error); }); };

  // ── Making one ready ─────────────────────────────────────────────────────
  // Draws a picture smaller. The browser turns it the right way up by itself.
  Q.look = async function (blob) {
    const url = URL.createObjectURL(blob), img = new Image();
    try { img.src = url; await img.decode(); } catch (e) { URL.revokeObjectURL(url); throw new A.Refused('not_clean'); }
    const w = img.naturalWidth, h = img.naturalHeight;
    return { w, h, done: () => { URL.revokeObjectURL(url); img.src = ''; }, draw: async (longest, quality) => {
      const by = Math.min(1, longest / Math.max(w, h)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * by)); c.height = Math.max(1, Math.round(h * by));
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
      const b = await new Promise(r => c.toBlob(r, 'image/jpeg', quality)); c.width = c.height = 0;      // iPhones are slow to let go of these
      if (!b) throw new A.Refused('not_clean');
      return new Uint8Array(await b.arrayBuffer());
    } };
  };
  const two = n => String(n).padStart(2, '0');
  Q.ready = async function (file) {
    if (/^video\//.test(file.type)) throw new A.Refused('video');
    if (file.size > 60 * MB) throw new A.Refused('too_big');
    let full = F.clean(new Uint8Array(await file.arrayBuffer())), pic;
    if (!full) {
      // A screenshot or another kind of picture: drawn once as a JPEG. 4000 on
      // the long side is as much as every iPhone can draw.
      pic = await Q.look(file); const drawn = F.clean(await pic.draw(4000, .92)); pic.done();
      if (!drawn) throw new A.Refused('not_clean');
      full = { bytes: drawn.bytes, taken: null };
    }
    if (full.bytes.length > 40 * MB) throw new A.Refused('too_big');
    pic = await Q.look(new Blob([full.bytes], { type: 'image/jpeg' }));
    const small = async (n, q) => { const c = F.clean(await pic.draw(n, q)); if (!c) throw new A.Refused('not_clean'); return c.bytes; };
    let v, t; try { v = await small(1600, .8); t = await small(420, .72); } finally { pic.done(); }
    // No date in the photo: the day the file was made is the best there is.
    const d = new Date(Math.min(file.lastModified || Date.now(), Date.now()));
    const all = new Uint8Array(t.length + v.length + full.bytes.length); all.set(t); all.set(v, t.length); all.set(full.bytes, t.length + v.length);
    return {
      id: F.hex(new Uint8Array(await crypto.subtle.digest('SHA-256', full.bytes))).slice(0, 32),
      key: F.hex(crypto.getRandomValues(new Uint8Array(16))), all: all.buffer, parts: [t.length, v.length],
      day: full.taken ? full.taken.slice(0, 10) : `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`,
      taken: full.taken, w: pic.w, h: pic.h, crc: F.crc(full.bytes),
    };
  };

  // What the page shows of one photo. `state`: ready-ing, waiting, sending, done, failed.
  function show(it, row) {
    it.k = row.k; it.id = row.id; it.trip = row.trip; it.url = URL.createObjectURL(new Blob([new Uint8Array(row.all, 0, row.parts[0])], { type: 'image/jpeg' })); it.state = 'waiting';
  }
  Q.add = async function (trip, files) {
    const { uid } = await A.token(), fresh = [...files].map(file => ({ file, trip, state: 'readying' }));
    if (!Q.left) clear();
    Q.items.push(...fresh); changed();
    for (const it of fresh) {
      const file = it.file; it.file = null;
      try {
        const row = await Q.ready(file); row.trip = trip; row.uid = uid; row.k = `${trip}/${row.id}`; row.at = Date.now();
        // Picked twice, or still waiting from before.
        const same = Q.items.find(x => x !== it && x.k === row.k && x.state !== 'failed');
        if (same) { Q.items.splice(Q.items.indexOf(it), 1); changed(); continue; }
        try { await ask('readwrite', s => s.put(row)); } catch (e) { it.row = row; }        // no room or no storage: held in memory
        show(it, row);
      } catch (e) { it.state = 'failed'; it.why = e instanceof A.Refused ? e.why : 'not_clean'; it.name = file.name; }
      changed(); run();
    }
  };
  // Photos still here from an earlier visit.
  Q.resume = async function () {
    let rows = []; try { rows = await ask('readonly', s => s.getAllKeys()); } catch (e) { return; }
    if (!rows.length) return;
    const { uid } = await A.token(), mine = new Set(A.trips().map(t => t.id));
    for (const k of rows) {
      const row = await ask('readonly', s => s.get(k)).catch(() => null);
      if (!row || Q.items.some(x => x.k === k)) continue;
      // Somebody else's, or for a trip this person has left.
      if (row.uid !== uid || !mine.has(row.trip)) { await ask('readwrite', s => s.delete(k)).catch(() => {}); continue; }
      const it = {}; show(it, row); Q.items.push(it);
    }
    changed(); run();
  };

  // ── Sending ──────────────────────────────────────────────────────────────
  let going = 0, misses = 0, timer = null, awake = null;
  function changed() {
    Q.left = Q.items.filter(x => /^(readying|waiting|sending)$/.test(x.state)).length;
    stayAwake(); Q.onchange();
  }
  function clear() { Q.items.forEach(x => x.url && URL.revokeObjectURL(x.url)); Q.items = []; }
  // Keeps the screen on while photos are going: a dark iPhone stops sending.
  async function stayAwake() {
    const want = Q.left > 0 && !Q.paused && document.visibilityState === 'visible';
    if (want && !awake && navigator.wakeLock) { awake = 'asking'; try { awake = await navigator.wakeLock.request('screen'); awake.addEventListener('release', () => { awake = null; }); } catch (e) { awake = null; } }
    else if (!want && awake && awake.release) { const a = awake; awake = null; a.release().catch(() => {}); }
  }
  function run() {
    if (Q.paused || timer) return;
    while (going < AT_ONCE) { const it = Q.items.find(x => x.state === 'waiting'); if (!it) return; going++; it.state = 'sending'; send(it).finally(() => { going--; changed(); run(); }); }
  }
  async function send(it) {
    const stop = new AbortController(), late = setTimeout(() => stop.abort(), GIVE_UP_MS); it.stop = stop;
    try {
      const row = it.row || await ask('readonly', s => s.get(it.k));
      if (!row) { it.state = 'failed'; it.why = 'lost'; return; }
      const q = new URLSearchParams({ day: row.day, w: row.w, h: row.h, crc: row.crc }); if (row.taken) q.set('taken', row.taken);
      const out = await (await N.call('POST', `/add/${row.trip}/${row.id}?${q}`, { signal: stop.signal, headers: { 'Content-Type': 'image/jpeg', 'X-Parts': row.parts.join(','), 'X-Key': row.key }, body: row.all })).json();
      it.state = 'done'; it.new = out.added; misses = 0; Q.waiting = false;
      await drop(it); Q.onadded();
    } catch (e) {
      if (e instanceof A.Refused && e.why !== 'cut_short') {
        if (e.why === 'sign_in') { it.state = 'waiting'; Q.paused = true; return; }     // on the way to signing in; it is still set aside
        it.state = 'failed'; it.why = e.why; await drop(it);
        // The rest would only be told the same, after sending it all.
        if (/^(album_full|read_only|need_seat|not_on_trip)$/.test(e.why)) for (const x of Q.items.filter(x => x.state === 'waiting' && x.trip === it.trip)) { x.state = 'failed'; x.why = e.why; await drop(x); }
        return;
      }
      it.state = 'waiting';
      if (Q.paused) return;
      Q.waiting = true;
      if (!timer) timer = setTimeout(again, [2000, 5000, 15000, 30000][Math.min(misses++, 3)]);
    } finally { clearTimeout(late); it.stop = null; }
  }
  async function drop(it) { it.row = null; if (it.k) await ask('readwrite', s => s.delete(it.k)).catch(() => {}); }
  function again() { clearTimeout(timer); timer = null; run(); changed(); }
  Q.pause = () => { Q.paused = true; Q.items.forEach(x => x.stop && x.stop.abort()); changed(); };
  Q.go = () => { Q.paused = false; misses = 0; again(); };
  Q.forget = () => { Q.items = Q.items.filter(x => { if (!/^(done|failed)$/.test(x.state)) return true; if (x.url) URL.revokeObjectURL(x.url); return false; }); changed(); };
  addEventListener('online', () => { if (!Q.paused) { misses = 0; again(); } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !Q.paused && Q.left) { misses = 0; again(); } });
})();
