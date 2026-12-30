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
  const A = window.BeachAccounts, N = window.AlbumNet;
  if (!N) return;
  const S = window.AlbumSave = {}, MB = 1048576;
  S.iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

  S.groups = function (photos, most, bytes) {
    const out = []; let size = 0;
    photos.forEach(p => { const g = out[out.length - 1]; if (!g || g.length >= most || size + p.bytes > bytes) { out.push([p]); size = p.bytes; } else { g.push(p); size += p.bytes; } });
    return out;
  };
  S.shareGroups = photos => S.groups(photos, 10, 45 * MB);
  S.zipParts = photos => S.groups(photos, 400, 1500 * MB);
  S.canShare = () => { try { return !!(navigator.canShare && navigator.canShare({ files: [new File([new Uint8Array(1)], 'a.jpg', { type: 'image/jpeg' })] })); } catch (e) { return false; } };

  const names = new Set();
  function nameFor(p, who) {
    const base = `${(p.taken || p.day).replace('T', ' ').replace(/:/g, '.')}${who ? ' ' + who.replace(/[^\p{L}\p{N} -]/gu, '').slice(0, 40) : ''}`;
    let n = `${base}.jpg`; for (let i = 2; names.has(n); i++) n = `${base} ${i}.jpg`; names.add(n); return n;
  }
  // Fetches one group, two at a time, and says how far it is.
  S.bring = async function (trip, group, nameOf, step, signal) {
    names.clear();
    const out = new Array(group.length), todo = group.map((p, i) => [p, i, nameFor(p, nameOf(p))]); let n = 0;
    const one = async () => { for (let t; (t = todo.shift());) {
      const [p, i, name] = t;
      try { const b = await (await N.call('GET', `/full/${trip}/${p.id}`, { signal })).blob(); out[i] = new File([b], name, { type: 'image/jpeg', lastModified: p.taken ? new Date(p.taken).getTime() : Date.now() }); }
      catch (e) { if (!(e instanceof A.Refused) || e.why !== 'gone') throw e; }      // deleted a moment ago
      step(++n);
    } };
    await Promise.all([one(), one()]);
    return out.filter(Boolean);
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
  // The Worker puts it together while it downloads, so it goes through a form:
  // the browser saves it as it comes, and this page never has to hold it.
  S.zip = async function (trip, part, name) {
    const there = await A.rpc('album_files', { p_trip: trip, p_ids: part.map(p => p.id) });   // a no is said here, not by an empty download
    if (!there.length) throw new A.Refused('gone');
    const { token } = await A.token(), f = document.createElement('form'); f.method = 'post'; f.action = `${A.album}/zip/${trip}`; f.hidden = true;
    Object.entries({ token, name, ids: part.map(p => p.id).join(',') }).forEach(([k, v]) => { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.appendChild(i); });
    document.body.appendChild(f); f.submit(); f.remove();
  };
})();
