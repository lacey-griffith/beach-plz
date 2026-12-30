// assets/album-add.js: getting photos from the phone into the album.
//
// Each photo picked is first put by on the phone, as it is. Then it is made
// ready, put by again in the shape it is sent in, and sent. So a lost signal, a
// closed page or an empty battery costs nothing: the next time the album page
// opens, it goes on from there. A photo is only let go of once the server has
// said it has it.
(function () {
  'use strict';
  const A = window.BeachAccounts, F = window.PhotoFile, N = window.AlbumNet;
  if (!N) return;
  const Q = window.AlbumAdd = { items: [], left: 0, paused: false, waiting: false, onchange() {}, onadded() {} };
  const MB = 1048576, AT_ONCE = 2, HELD = 3, SLOWEST = 8192;        // bytes a second: slower than this counts as stopped
  const FLAG = 'bp_album_unsent';                                   // read by A.unsent, for the question before signing out

  // ── Put by on the phone ──────────────────────────────────────────────────
  let db = null;
  const open = () => db || (db = new Promise((yes, no) => {
    const r = indexedDB.open('bp-album', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('raw', { keyPath: 'k' }); r.result.createObjectStore('queue', { keyPath: 'k' }); };
    r.onsuccess = () => { const d = r.result; d.onversionchange = () => { d.close(); db = null; }; d.onclose = () => { db = null; }; yes(d); };
    r.onerror = () => no(r.error); r.onblocked = () => no(new Error('blocked'));
  }).catch(e => { db = null; throw e; }));
  // An iPhone can drop the connection to its own storage while a page sleeps,
  // and then every use of it fails until it is opened anew.
  async function ask(mode, fn, again) {
    try {
      const d = await open();
      return await new Promise((yes, no) => { const t = d.transaction(['raw', 'queue'], mode), r = fn(t.objectStore('raw'), t.objectStore('queue')); t.oncomplete = () => yes(r && r.result); t.onerror = t.onabort = () => no(t.error || new Error('storage')); });
    } catch (e) {
      if (again || (e && e.name === 'QuotaExceededError')) throw e;
      const was = db; db = null; if (was) was.then(d => d.close()).catch(() => {});
      return ask(mode, fn, true);
    }
  }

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
  const never = file => (/^video\//.test(file.type) ? 'video' : file.size > 60 * MB ? 'too_big' : null);
  Q.ready = async function (file, bytes) {
    let full = F.clean(bytes), pic;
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
      taken: full.taken, w: pic.w, h: pic.h,
    };
  };

  // One photo on the page. `state`: readying, waiting, sending, done, failed.
  // `safe`: it is put by on this phone, so closing the page does not lose it.
  const code = () => F.hex(crypto.getRandomValues(new Uint8Array(12)));
  function show(it, row) {
    it.id = row.id; it.trip = row.trip; it.uid = row.uid; it.ready = row.k; it.size = row.all.byteLength;
    it.url = URL.createObjectURL(new Blob([new Uint8Array(row.all, 0, row.parts[0])], { type: 'image/jpeg' })); it.state = 'waiting';
  }
  function fail(it, why) { it.state = 'failed'; it.why = why; return drop(it); }
  // Everything up to the first await happens at once: whatever goes wrong after
  // it, the photos that were picked are on the page.
  Q.add = async function (trip, files) {
    const uid = A.uid(); if (!uid) throw new A.Refused('sign_in');
    if (!Q.left) clear();
    const fresh = [...files].map(file => { const why = never(file); return { file: why ? null : file, name: file.name, trip, uid, raw: code(), state: why ? 'failed' : 'readying', why, tries: 0 }; });
    Q.items.push(...fresh); changed(); run();
    for (const it of fresh) {
      const { file } = it; if (it.state !== 'readying' || !file) continue;
      try {
        await ask('readwrite', raw => raw.put({ k: it.raw, trip, uid, file, name: it.name }));
        if (/^(readying|waiting|sending)$/.test(it.state)) it.safe = true; else await ask('readwrite', raw => raw.delete(it.raw)).catch(() => {});
      } catch (e) { /* no room or no storage: held in memory, and the page says to stay open */ }
      changed();
    }
  };
  // Photos still here from an earlier visit. Needs no signal. Asked again until
  // it has worked once.
  let resumed = false, resuming = false;
  Q.resume = async function () {
    const uid = A.uid(); if (resumed || resuming || !uid) return;
    resuming = true;
    try {
      const mine = new Set(A.trips().map(t => t.id)), keys = { raw: [], queue: [] };
      await ask('readonly', (raw, queue) => { raw.getAllKeys().onsuccess = e => { keys.raw = e.target.result; }; queue.getAllKeys().onsuccess = e => { keys.queue = e.target.result; }; });
      for (const k of keys.queue) {
        if (Q.items.some(x => x.ready === k)) continue;
        const row = await ask('readonly', (raw, queue) => queue.get(k)); if (!row || Q.items.some(x => x.ready === k)) continue;
        // Somebody else's, or for a trip this person has left.
        if (row.uid !== uid || !mine.has(row.trip)) { await ask('readwrite', (raw, queue) => queue.delete(k)); continue; }
        const it = { tries: 0, safe: true }; show(it, row); Q.items.push(it);
      }
      for (const k of keys.raw) {
        if (Q.items.some(x => x.raw === k)) continue;
        const row = await ask('readonly', raw => raw.get(k)); if (!row || Q.items.some(x => x.raw === k)) continue;
        if (row.uid !== uid || !mine.has(row.trip)) { await ask('readwrite', raw => raw.delete(k)); continue; }
        Q.items.push({ raw: k, trip: row.trip, uid, name: row.name, state: 'readying', tries: 0, safe: true });
      }
      resumed = true;
    } catch (e) { /* asked again when the page is looked at */ } finally { resuming = false; }
    changed(); run();
  };

  // Makes them ready one by one: each takes a lot of memory while it is drawn.
  let making = false;
  async function make() {
    if (making) return;
    making = true;
    try {
      while (Q.items.filter(x => x.row).length < HELD) {
        const it = Q.items.find(x => x.state === 'readying' && !x.stuck); if (!it) break;
        await one(it); changed(); send();
      }
    } finally { making = false; }
  }
  async function one(it) {
    let file = it.file, bytes;
    try {
      if (!file) { const kept = await ask('readonly', raw => raw.get(it.raw)); if (!kept) return fail(it, 'lost'); file = kept.file; it.name = kept.name; }
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch (e) {
      if (++it.tries > 3) return fail(it, 'lost');
      it.stuck = true; it.file = it.safe ? null : it.file; later(); return;
    }
    let row;
    // Short of memory, a phone now and then cannot draw a photo that is fine.
    for (let again = false; !row; again = true) {
      try { row = await Q.ready(file, bytes); } catch (e) {
        if (again || (e instanceof A.Refused && e.why !== 'not_clean')) return fail(it, e instanceof A.Refused ? e.why : 'not_clean');
        await new Promise(go => setTimeout(go, 400));
      }
    }
    bytes = null; row.trip = it.trip; row.uid = it.uid; row.k = `${it.trip}/${row.id}`;
    // Picked twice, or still waiting from before.
    if (Q.items.some(x => x !== it && x.ready === row.k && !/^(failed|done)$/.test(x.state))) { Q.items.splice(Q.items.indexOf(it), 1); it.state = 'twice'; return drop(it); }
    try { await ask('readwrite', (raw, queue) => { raw.delete(it.raw); return queue.put(row); }); it.safe = true; } catch (e) { it.row = row; }        // the picked file, if it was put by, still is
    it.file = null; it.tries = 0; show(it, row);
  }

  // ── Sending ──────────────────────────────────────────────────────────────
  let going = 0, misses = 0, timer = null, awake = null, asking = false;
  function changed() {
    const left = Q.items.filter(x => /^(readying|waiting|sending)$/.test(x.state)); Q.left = left.length;
    Q.safe = left.every(x => x.safe);
    try { if (left.length) localStorage.setItem(FLAG, '1'); else if (resumed) localStorage.removeItem(FLAG); } catch (e) { /* private window */ }
    stayAwake(); Q.onchange();
  }
  function clear() { Q.items.forEach(x => x.url && URL.revokeObjectURL(x.url)); Q.items = []; }
  // Keeps the screen on while photos are going: a dark iPhone stops sending.
  async function stayAwake() {
    const want = () => Q.left > 0 && !Q.paused && document.visibilityState === 'visible';
    if (want() && !awake && !asking && navigator.wakeLock) {
      asking = true;
      try { const l = await navigator.wakeLock.request('screen'); awake = l; l.addEventListener('release', () => { if (awake === l) awake = null; }); } catch (e) { /* battery saver */ }
      asking = false;
    }
    if (!want() && awake) { const l = awake; awake = null; l.release().catch(() => {}); }
  }
  function run() { make(); send(); }
  // After a miss one at a time, and the one that was tried least first: a photo
  // that cannot get through does not hold up the others.
  function send() {
    if (Q.paused || timer) return;
    while (going < (misses ? 1 : AT_ONCE)) {
      const it = Q.items.filter(x => x.state === 'waiting').sort((a, b) => a.tries - b.tries)[0]; if (!it) return;
      going++; it.state = 'sending'; post(it).finally(() => { going--; changed(); run(); });
    }
  }
  function later() { Q.waiting = true; if (!timer) timer = setTimeout(again, [2000, 5000, 15000, 30000][Math.min(misses++, 3)]); }
  async function post(it) {
    const stop = new AbortController(); it.stop = stop; let late = null;
    try {
      const row = it.row || await ask('readonly', (raw, queue) => queue.get(it.ready));
      if (!row) { await fail(it, 'lost'); return; }
      // Somebody else signed in on this phone in the meantime. Not in their name.
      if (row.uid !== A.uid()) { it.state = 'waiting'; Q.paused = true; return; }
      late = setTimeout(() => stop.abort(), Math.max(5 * 60000, row.all.byteLength / SLOWEST * 1000) * (it.tries + 1));
      const q = new URLSearchParams({ day: row.day, w: row.w, h: row.h }); if (row.taken) q.set('taken', row.taken);
      const out = await (await N.call('POST', `/add/${row.trip}/${row.id}?${q}`, { signal: stop.signal, headers: { 'Content-Type': 'image/jpeg', 'X-Parts': row.parts.join(','), 'X-Key': row.key }, body: row.all })).json();
      it.state = 'done'; it.new = out.added; misses = 0; Q.waiting = false;
      await drop(it); Q.onadded();
    } catch (e) {
      if (e instanceof A.Refused && e.why !== 'cut_short') {
        if (e.why === 'sign_in') { it.state = 'waiting'; Q.paused = true; return; }     // on the way to signing in; it is still put by
        await fail(it, e.why);
        // The rest would only be told the same, after sending it all.
        if (/^(album_full|read_only|need_seat|not_on_trip)$/.test(e.why)) for (const x of Q.items.filter(x => /^(waiting|readying)$/.test(x.state) && x.trip === it.trip)) await fail(x, e.why);
        return;
      }
      it.state = 'waiting';
      if (Q.paused) return;
      it.tries++; later();
    } finally { clearTimeout(late); it.stop = null; }
  }
  async function drop(it) { it.row = it.file = null; it.safe = false; await ask('readwrite', (raw, queue) => { if (it.raw) raw.delete(it.raw); if (it.ready) queue.delete(it.ready); }).catch(() => {}); }
  function again() { clearTimeout(timer); timer = null; Q.items.forEach(x => { x.stuck = false; }); run(); changed(); }
  Q.pause = () => { Q.paused = true; Q.items.forEach(x => x.stop && x.stop.abort()); changed(); };
  Q.go = () => { Q.paused = false; misses = 0; again(); };
  Q.forget = () => { Q.items = Q.items.filter(x => { if (!/^(done|failed)$/.test(x.state)) return true; if (x.url) URL.revokeObjectURL(x.url); return false; }); changed(); };
  const wake = () => { if (!resumed) Q.resume(); if (!Q.paused && Q.left) { misses = 0; again(); } };
  addEventListener('online', wake);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); });
  // Only for photos that the phone had no room to put by.
  addEventListener('beforeunload', e => { if (Q.left && !Q.safe) { e.preventDefault(); e.returnValue = ''; } });
})();
