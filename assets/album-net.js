// assets/album-net.js: the album page's talk with the album's Worker, and the
// small pictures it keeps on the phone.
//
// Pictures are fetched with the person's pass and shown from memory, never by
// address, so nothing on the page is a link that works for somebody else. The
// small ones are kept on the phone for the next visit, and go when the photo
// goes, when the person leaves the trip, or when they sign out.
(function () {
  'use strict';
  const A = window.BeachAccounts;
  if (!A || !A.album) return;
  const N = window.AlbumNet = {}, SHELF = 'bp-album';
  let pass = null, renewing = null;                  // { trip, pass, until, mark }

  // A lost connection throws TypeError, a no throws A.Refused: as A.rpc does.
  N.call = async function (method, path, { headers, body, signal, own } = {}, again) {
    const who = own ? own : `Bearer ${(await A.token(!!again)).token}`;
    const r = await fetch(A.album + path, { method, cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit', signal, headers: Object.assign({ Authorization: who }, headers), body });
    if (r.ok) return r;
    const why = ((await r.json().catch(() => null)) || {}).error || '';
    if (r.status >= 500 || r.status === 429) throw new TypeError('Server busy');
    if (r.status === 401 && !own && !again) return N.call(method, path, { headers, body, signal }, true);
    throw new A.Refused(why || 'bad_value', r.status);
  };
  N.open = async function (trip, known) {
    const out = await (await N.call('POST', `/open/${trip}`, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ known: known || null }) })).json();
    pass = { trip, pass: out.pass, until: out.until, mark: out.mark };
    return out;
  };
  // Many pictures can find the pass has run out at once. One of them asks.
  const renew = trip => renewing || (renewing = N.open(trip, pass && pass.trip === trip ? pass.mark : null).finally(() => { renewing = null; }));

  // ── Pictures ─────────────────────────────────────────────────────────────
  const shown = new Map(), asking = new Map(), line = []; let busy = 0;
  const shelf = () => (window.caches ? caches.open(SHELF).catch(() => null) : Promise.resolve(null));
  const place = (trip, file, size) => `${A.album}/kept/${trip}/${file}/${size}`;
  const turn = () => new Promise(go => { if (busy < 6) { busy++; go(); } else line.push(go); });
  const done = () => { const next = line.shift(); if (next) next(); else busy--; };
  async function bring(trip, file, size) {
    const box = await shelf(), at = place(trip, file, size), have = box && await box.match(at).catch(() => null);
    if (have) return have.blob();
    await turn();
    try {
      for (let again = false; ; again = true) {
        if (!pass || pass.trip !== trip || pass.until < Date.now() + 60000 || again) await renew(trip);
        try {
          const r = await N.call('GET', `/see/${trip}/${file}/${size}`, { own: `Bearer ${pass.pass}` }), blob = await r.blob();
          if (box) await box.put(at, new Response(blob, { headers: { 'Content-Type': 'image/jpeg' } })).catch(() => {});
          return blob;
        } catch (e) { if (again || !(e instanceof A.Refused) || e.why !== 'pass') throw e; }
      }
    } finally { done(); }
  }
  // An address that only works on this page, for as long as it is open.
  N.picture = function (trip, p, size) {
    const file = `${p.id}-${p.key}`, k = `${file}/${size}`;
    if (shown.has(k)) return Promise.resolve(shown.get(k));
    if (!asking.has(k)) asking.set(k, bring(trip, file, size).then(b => { const u = URL.createObjectURL(b); shown.set(k, u); trim(); return u; }).finally(() => asking.delete(k)));
    return asking.get(k);
  };
  // Medium copies are heavy, so only the last few stay in memory.
  function trim() { const v = [...shown.keys()].filter(k => k.endsWith('/v')); while (v.length > 12) { const k = v.shift(); URL.revokeObjectURL(shown.get(k)); shown.delete(k); } }
  N.keepOnly = async function (trip, photos) {
    const live = new Set(photos.map(p => `${p.id}-${p.key}`)), box = await shelf();
    [...shown.keys()].forEach(k => { if (!live.has(k.split('/')[0])) { URL.revokeObjectURL(shown.get(k)); shown.delete(k); } });
    if (!box) return;
    const mine = new Set(A.trips().map(t => t.id));
    for (const q of await box.keys()) { const m = /\/kept\/([^/]+)\/([^/]+)/.exec(q.url); if (m && (!mine.has(m[1]) || (m[1] === trip && m[2] !== 'list' && !live.has(m[2])))) await box.delete(q); }
  };
  // The list itself, so the album opens with no signal too.
  N.keepList = async (trip, out) => { const box = await shelf(); if (box) await box.put(place(trip, 'list', '0'), new Response(JSON.stringify(out))).catch(() => {}); };
  N.lastList = async trip => { const box = await shelf(), r = box && await box.match(place(trip, 'list', '0')).catch(() => null); return r ? r.json().catch(() => null) : null; };
})();
