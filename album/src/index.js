// The album's front door: a Cloudflare Worker in front of a private bucket.
//
// It decides nothing itself. Every request comes with the person's own sign-in,
// and this asks the trip storage (supabase/migrations/20261230000001_album.sql)
// as that person: may they see this trip, add to it, delete that photo. There
// is no address that shows a photo to somebody who is not signed in.
//
//   POST   /open/<trip>          the list of photos, and a pass for the small ones
//   POST   /add/<trip>/<id>      one photo: small, medium and full size in one body
//   GET    /see/<trip>/<file>/<t|v>   a small or medium copy, with the pass
//   GET    /full/<trip>/<id>     the full-size file
//   DELETE /photo/<trip>/<id>    for good
//   DELETE /left/<trip>/<file>   files of a deleted photo that may still be there
//
// It is a Worker of its own, not part of worker/, so nothing here can stop the
// planner, and the planner's deploy does not depend on the bucket being there.

const MB = 1024 * 1024;
const MOST = { full: 40 * MB, view: 4 * MB, thumb: 1 * MB };
const PASS_MINUTES = 10, HEAD = 512 * 1024;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', HEX = '[0-9a-f]{32}';
const ROUTES = [
  ['POST', new RegExp(`^/open/(${UUID})$`), open],
  ['POST', new RegExp(`^/add/(${UUID})/(${HEX})$`), add],
  ['GET', new RegExp(`^/see/(${UUID})/(${HEX}-${HEX})/([tv])$`), see],
  ['GET', new RegExp(`^/full/(${UUID})/(${HEX})$`), full],
  ['DELETE', new RegExp(`^/photo/(${UUID})/(${HEX})$`), remove],
  ['DELETE', new RegExp(`^/left/(${UUID})/(${HEX}-${HEX})$`), left],
];

class No extends Error { constructor(status, why) { super(why); this.status = status; this.why = why; } }

export default {
  async fetch(req, env) {
    const url = new URL(req.url), from = req.headers.get('Origin') || '';
    const known = (env.SITE || '').split(',').map(s => s.trim()).filter(Boolean).includes(from);
    const cors = Object.assign({ Vary: 'Origin' }, known ? { 'Access-Control-Allow-Origin': from } : {});
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET,POST,DELETE', 'Access-Control-Allow-Headers': 'authorization,content-type,x-parts,x-key', 'Access-Control-Max-Age': '86400' } });
    }
    let out;
    try {
      const r = ROUTES.find(([m, re]) => m === req.method && re.test(url.pathname));
      if (!r) throw new No(404, 'nothing_here');
      out = await r[2](req, env, r[1].exec(url.pathname).slice(1), url);
    } catch (e) {
      if (!(e instanceof No)) console.error('album', req.method, e && e.message);   // never the address: it names a trip
      out = e instanceof No ? json({ error: e.why }, e.status) : json({ error: 'busy' }, 503);
    }
    const h = new Headers(out.headers);
    Object.entries(cors).forEach(([k, v]) => h.set(k, v));
    h.set('X-Content-Type-Options', 'nosniff'); h.set('Referrer-Policy', 'no-referrer');
    // Nothing private is left in a cache that outlives the sign-in. The page
    // keeps the small copies itself, and drops them when somebody signs out.
    h.set('Cache-Control', 'private, no-store');
    return new Response(out.body, { status: out.status, headers: h });
  },
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// ── Asking the trip storage, as the person asking ───────────────────────────
function signIn(req) {
  const h = req.headers.get('Authorization') || '';
  if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(h)) throw new No(401, 'sign_in');
  return h;
}
async function rpc(env, who, fn, args) {
  let r;
  try {
    r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: env.SUPABASE_KEY, Authorization: who, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  } catch (e) { throw new No(503, 'busy'); }
  const text = await r.text(); let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { if (r.ok) throw new No(503, 'busy'); }
  if (r.ok) return data;
  if (r.status === 401) throw new No(401, 'sign_in');
  if (r.status >= 500 || r.status === 429) throw new No(503, 'busy');
  // Set up wrong, which is no reason for a phone to give up on its photos.
  if (data && data.message === 'not_the_worker') throw new Error('ALBUM_KEY is not the one in the trip storage');
  throw new No(data && data.code === '42501' ? 403 : 400, (data && data.code === 'P0001' && data.message) || (data && data.code === '42501' ? 'not_allowed' : 'bad_value'));
}

// ── The pass ────────────────────────────────────────────────────────────────
// A page of the album is dozens of small pictures. Asking the storage about
// each would be slow, so opening the album gives a pass for that one trip's
// small copies, good for ten minutes. It travels in a header, never in an
// address, so an address copied out of the page opens nothing. Photos that this
// person may not see are named in it, by the start of their id: a phone that saw
// one before it was taken down still knows where its small copy was.
const enc = new TextEncoder();
async function seal(env, text) {
  if (!env.PASS_SECRET || env.PASS_SECRET.length < 32) throw new Error('PASS_SECRET is not set');
  const key = await crypto.subtle.importKey('raw', enc.encode(env.PASS_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  return { sign: async () => hex(await crypto.subtle.sign('HMAC', key, enc.encode(text))), check: sig => crypto.subtle.verify('HMAC', key, unhex(sig), enc.encode(text)) };
}
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = s => new Uint8Array(s.match(/../g).map(x => parseInt(x, 16)));

async function open(req, env, [trip]) {
  const who = signIn(req), body = await req.json().catch(() => ({}));
  const out = await rpc(env, who, 'album_open', { p_trip: trip, p_known: typeof body.known === 'string' ? body.known.slice(0, 64) : null });
  const { closed, ...rest } = out, until = Date.now() + PASS_MINUTES * 60000, not = (closed || []).map(id => id.slice(0, 8)).join('');
  return json({ ...rest, pass: `${until}.${not}.${await (await seal(env, `see ${trip} ${until} ${not}`)).sign()}`, until });
}
async function see(req, env, [trip, file, size]) {
  const m = /^Bearer (\d{13})\.((?:[0-9a-f]{8})*)\.([0-9a-f]{64})$/.exec(req.headers.get('Authorization') || '');
  if (!m || Number(m[1]) < Date.now() || !(await (await seal(env, `see ${trip} ${m[1]} ${m[2]}`)).check(m[3]))) throw new No(401, 'pass');
  if ((m[2].match(/.{8}/g) || []).includes(file.slice(0, 8))) throw new No(404, 'gone');
  return send(await env.PHOTOS.get(`${trip}/${file}/${size}`));
}
function send(object) {
  if (!object) throw new No(404, 'gone');
  return new Response(object.body, { headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(object.size) } });
}

// ── Adding ──────────────────────────────────────────────────────────────────
async function add(req, env, [trip, id], url) {
  const who = signIn(req), q = url.searchParams;
  const total = Number(req.headers.get('Content-Length')), [t, v] = (req.headers.get('X-Parts') || '').split(',').map(Number), key = req.headers.get('X-Key') || '';
  const whole = n => Number.isInteger(n) && n > 0;
  if (!whole(total) || !whole(t) || !whole(v) || !whole(total - t - v) || !new RegExp(`^${HEX}$`).test(key)) throw new No(400, 'bad_value');
  if (t > MOST.thumb || v > MOST.view || total - t - v > MOST.full) throw new No(413, 'too_big');
  // Asked before the photo itself is read, so a no costs nobody their data.
  const asks = { p_trip: trip, p_id: id, p_key: key, p_stored: total };
  if (await rpc(env, who, 'album_may_add', asks)) return json({ added: false });

  // The two small copies and the header of the full one are read and looked at.
  // The rest goes straight on to the bucket: two photos at once would not fit
  // in what a Worker may hold.
  const body = reader(req.body), size = total - t - v, front = await body.exactly(t + v + Math.min(size, HEAD));
  const small = { t: front.subarray(0, t), v: front.subarray(t, t + v) }, head = front.subarray(t + v);
  if (!plainJpeg(small.t) || !plainJpeg(small.v) || !plainHead(head)) throw new No(400, 'not_clean');
  // The page makes the key once per photo, so trying again after a lost answer
  // writes the same three files, not three more. The full one goes first: if it
  // stops half way the bucket keeps nothing.
  const path = `${trip}/${id}-${key}`, put = (k, b) => env.PHOTOS.put(`${path}/${k}`, b, { httpMetadata: { contentType: 'image/jpeg' } });
  await through(body, head, size, s => put('f', s));
  await Promise.all([put('t', small.t), put('v', small.v)]);
  let there;
  try {
    there = await rpc(env, who, 'album_add', { p_trip: trip, p_id: id, p_secret: env.ALBUM_KEY, p: { key, day: q.get('day'), taken: q.get('taken') || null, w: q.get('w'), h: q.get('h'), bytes: size, stored: total } });
  } catch (e) {
    // A clear no: the files have no photo to belong to. When there was no answer
    // they stay, because the photo may well have been added, and when the
    // sign-in ran out on the way the page sends it all again.
    if (e instanceof No && e.status < 500 && e.status !== 401) await undo(env, who, path);
    throw e;
  }
  // Somebody else was first. If "somebody" is this very request, sent twice,
  // the files are the ones in use.
  if (there && there !== key) await undo(env, who, path);
  return json({ added: !there });
}
const erase = (env, path) => env.PHOTOS.delete(['t', 'v', 'f'].map(k => `${path}/${k}`));
const undo = async (env, who, path) => { if (await rpc(env, who, 'album_unused', { p_path: path, p_secret: env.ALBUM_KEY }).catch(() => false)) await erase(env, path); };

function reader(stream) {
  const r = stream.getReader(); let rest = null;
  const next = async () => {
    if (rest) { const x = rest; rest = null; return x; }
    let x; try { x = await r.read(); } catch (e) { throw new No(400, 'cut_short'); }
    return x.done ? null : x.value;
  };
  return { next, exactly: async n => {
    const out = new Uint8Array(n);
    for (let at = 0; at < n;) {
      const x = await next(); if (!x) throw new No(400, 'cut_short');
      const take = Math.min(x.length, n - at); out.set(x.subarray(0, take), at); at += take;
      if (take < x.length) rest = x.subarray(take);
    }
    return out;
  } };
}
// Hands the full size to the bucket as it arrives. It must be as long as was
// said, and end where a JPEG ends.
async function through(body, head, size, put) {
  const { readable, writable } = new FixedLengthStream(size), w = writable.getWriter();
  const stored = put(readable).then(() => null, e => e || new Error('bucket'));
  let at = 0, end = [0, 0];
  const pass = async x => {
    at += x.length; if (at > size) throw new No(400, 'bad_value');
    end = x.length > 1 ? [x[x.length - 2], x[x.length - 1]] : [end[1], x[0]];
    if (at === size && (end[0] !== 0xff || end[1] !== 0xd9)) throw new No(400, 'not_clean');
    await w.write(x);
  };
  try {
    await pass(head);
    while (at < size) { const x = await body.next(); if (!x) throw new No(400, 'cut_short'); if (x.length) await pass(x); }
    await w.close();
  } catch (e) {
    w.abort(e).catch(() => {});
    const not = await stored;
    throw e instanceof No ? e : not || e;
  }
  const not = await stored; if (not) throw not;
}

// The page takes the location and everything else about the camera out of a
// photo before it leaves the phone (assets/photo-file.js). This makes sure the
// page did: it looks at the header, where a phone writes such things, and lets
// through only what a picture needs and at most a short note with the date in
// it. It does not read the picture itself, so somebody who builds a file by
// hand can still hide words in their own photo.
export const plainJpeg = b => b.length >= 100 && b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9 && plainHead(b);
export function plainHead(b) {
  const n = b.length;
  if (n < 100 || b[0] !== 0xff || b[1] !== 0xd8) return false;
  for (let i = 2; i + 4 <= n;) {
    if (b[i] !== 0xff) return false;
    const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3], text = s => [...s].every((c, k) => b[i + 4 + k] === c.charCodeAt(0));
    if (m === 0xda) return true;
    if (len < 2 || i + 2 + len > n) return false;
    if (m === 0xe1) {
      if (len > 200 || !text('Exif\0\0')) return false;
      for (let k = i + 4; k < i + 2 + len; k++) if ((b[k] === 0x25 && b[k + 1] === 0x88) || (b[k] === 0x88 && b[k + 1] === 0x25)) return false;   // the tag for a place
    } else if (m === 0xe0) { if (len !== 16 || !text('JFIF\0') || b[i + 16] || b[i + 17]) return false; }                                          // no small picture inside
    else if (m === 0xee) { if (len !== 14 || !text('Adobe')) return false; }
    else if (m === 0xe2 ? !text('ICC_PROFILE\0') : !((m >= 0xc0 && m <= 0xcf && m !== 0xc8) || m === 0xdb || m === 0xdd)) return false;
    i += 2 + len;
  }
  return false;
}

// ── Saving ──────────────────────────────────────────────────────────────────
async function full(req, env, [trip, id]) {
  const p = await rpc(env, signIn(req), 'album_file', { p_trip: trip, p_id: id });
  if (!p) throw new No(404, 'gone');
  return send(await env.PHOTOS.get(`${p.path}/f`));
}

// ── Deleting ────────────────────────────────────────────────────────────────
async function remove(req, env, [trip, id]) {
  const who = signIn(req);
  return gone(env, who, trip, await rpc(env, who, 'album_delete', { p_trip: trip, p_id: id }));
}
// The second try goes by file, not by photo: the same photo may have been added
// again since, with files of its own.
async function left(req, env, [trip, file]) {
  const who = signIn(req), path = await rpc(env, who, 'album_left', { p_trip: trip, p_file: file });
  return path ? gone(env, who, trip, path) : json({ ok: true });
}
async function gone(env, who, trip, path) {
  await erase(env, path);
  await rpc(env, who, 'album_erased', { p_trip: trip, p_path: path, p_secret: env.ALBUM_KEY });
  return json({ ok: true });
}
