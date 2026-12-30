// assets/album-save.js: getting photos out of the album, to wherever each
// person keeps theirs.
//
// A web page cannot put photos into Photos, Google Photos or Drive by itself.
// What it can do is hand them to the phone's own share sheet, and there the
// person picks. Two limits shape this: a phone takes only so many at once
// (Android stops at 10 photos or 50 MB), and the sheet only opens straight from
// a tap. So photos go in groups, each fetched first and then sent with a tap.
(function () {
  'use strict';
  const A = window.BeachAccounts, N = window.AlbumNet, F = window.PhotoFile;
  if (!N) return;
  const S = window.AlbumSave = {}, MB = 1048576;
  S.iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

  S.groups = function (photos, most, bytes) {
    const out = []; let size = 0;
    photos.forEach(p => { const g = out[out.length - 1]; if (!g || g.length >= most || size + p.bytes > bytes) { out.push([p]); size = p.bytes; } else { g.push(p); size += p.bytes; } });
    return out;
  };
  S.shareGroups = photos => S.groups(photos, 10, 45 * MB);
  // One file on a computer that lets the page write it as it goes. Anywhere else
  // each file is put together in memory first, so it comes in parts.
  S.streams = () => typeof window.showSaveFilePicker === 'function';
  S.zipParts = photos => S.groups(photos, 5000, S.streams() ? 3500 * MB : S.iphone ? 200 * MB : 400 * MB);
  S.canShare = () => { try { return !!(navigator.canShare && navigator.canShare({ files: [new File([new Uint8Array(1)], 'a.jpg', { type: 'image/jpeg' })] })); } catch (e) { return false; } };

  // '2026-12-28 17.42.10 Dee.jpg', and never the same name twice in one go.
  function namer(nameOf) {
    const names = new Set();
    return p => {
      const who = nameOf(p), base = `${(p.taken || p.day).replace('T', ' ').replace(/:/g, '.')}${who ? ' ' + who.replace(/[^\p{L}\p{N} -]/gu, '').slice(0, 40).trim() : ''}`;
      let n = `${base}.jpg`; for (let i = 2; names.has(n); i++) n = `${base} ${i}.jpg`; names.add(n); return n;
    };
  }
  const full = async (trip, p, signal) => (await N.call('GET', `/full/${trip}/${p.id}`, { signal })).blob();
  // Fetches one group, two at a time, and says how far it is. What arrived is in
  // `have`, so trying again after a lost signal fetches only the rest.
  S.bring = async function (trip, group, nameOf, step, signal, have) {
    const name = namer(nameOf), todo = group.map(p => [p, name(p)]).filter(([p]) => !have.has(p.id)), stop = new AbortController(), end = () => stop.abort();
    signal.addEventListener('abort', end); step(have.size);
    const one = async () => { for (let t; !stop.signal.aborted && (t = todo.shift());) {
      const [p, n] = t;
      try { have.set(p.id, new File([await full(trip, p, stop.signal)], n, { type: 'image/jpeg', lastModified: p.taken ? new Date(p.taken).getTime() : Date.now() })); }
      catch (e) { if (!(e instanceof A.Refused) || e.why !== 'gone') throw e; have.set(p.id, null); }      // deleted a moment ago
      step(have.size);
    } };
    try { await Promise.all([one(), one()]); } catch (e) { end(); throw e; } finally { signal.removeEventListener('abort', end); }
    return group.map(p => have.get(p.id)).filter(Boolean);
  };
  // Straight from a tap. True when they went, false when the person closed the sheet.
  S.share = files => navigator.share({ files }).then(() => true, e => { if (e && e.name === 'AbortError') return false; throw e; });
  // Browsers that save files one by one. Too close together and some are dropped.
  S.download = async function (files) {
    for (const f of files) {
      const u = URL.createObjectURL(f), a = document.createElement('a'); a.href = u; a.download = f.name; a.hidden = true; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 60000);
      await new Promise(r => setTimeout(r, 400));
    }
  };

  // ── One big file ─────────────────────────────────────────────────────────
  // A zip, with the photos put in as they are: they are already as small as
  // they get. `write` takes each piece in turn.
  const enc = new TextEncoder(), u16 = n => [n & 255, (n >>> 8) & 255], u32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  S.pack = async function (photos, nameOf, get, write) {
    const name = namer(nameOf), list = []; let at = 0;
    for (const p of photos) {
      const n = name(p), blob = await get(p); if (!blob) continue;
      const nm = [...enc.encode(n)], d = (p.taken || `${p.day}T12:00:00`).split(/[-T:]/).map(Number);
      const about = [...u16(20), ...u16(0x800), ...u16(0), ...u16((d[3] << 11) | (d[4] << 5) | (d[5] >> 1)), ...u16((Math.max(0, d[0] - 1980) << 9) | (d[1] << 5) | d[2]),
        ...u32(F.crc(new Uint8Array(await blob.arrayBuffer()))), ...u32(blob.size), ...u32(blob.size), ...u16(nm.length), ...u16(0)];
      const head = [...u32(0x04034b50), ...about, ...nm];
      await write(new Uint8Array(head)); await write(blob);
      list.push([...u32(0x02014b50), ...u16(20), ...about, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(at), ...nm]); at += head.length + blob.size;
    }
    const dir = list.flat();
    await write(new Uint8Array([...dir, ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(list.length), ...u16(list.length), ...u32(dir.length), ...u32(at), ...u16(0)]));
    return list.length;
  };
  // Straight from a tap. Answers how many photos are in it, or null when the
  // person closed the window that asks where to put it.
  S.zip = async function (trip, photos, nameOf, name, step, signal, have) {
    const file = `${name.replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 80) || 'Crew album'}.zip`; let n = 0, out = null;
    // A big download runs into a lost signal sooner or later: each photo gets a few tries.
    const get = async p => {
      let b = have.get(p.id);
      for (let i = 0; !b; i++) {
        try { b = await full(trip, p, signal); } catch (e) {
          if (e instanceof A.Refused && e.why === 'gone') break;
          if (signal.aborted || e instanceof A.Refused || i === 4) throw e;
          await new Promise(r => setTimeout(r, 1000 * 2 ** i));
        }
      }
      if (b && !out) have.set(p.id, b);
      step(++n); return b;
    };
    if (S.streams()) {
      let to; try { to = await window.showSaveFilePicker({ suggestedName: file, types: [{ description: 'Zip file', accept: { 'application/zip': ['.zip'] } }] }); } catch (e) { if (e && e.name === 'AbortError') return null; throw e; }
      out = await to.createWritable();
      try { const c = await S.pack(photos, nameOf, get, x => out.write(x)); await out.close(); return c; } catch (e) { await out.abort().catch(() => {}); throw e; }
    }
    const pieces = [], c = await S.pack(photos, nameOf, get, x => { pieces.push(x); });
    await S.download([new File(pieces, file, { type: 'application/zip' })]); have.clear();
    return c;
  };
})();
