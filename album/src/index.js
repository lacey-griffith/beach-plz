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
//   POST   /zip/<trip>           many full-size files as one download
//   DELETE /photo/<trip>/<id>    for good
//
// It is a Worker of its own, not part of worker/, so nothing here can stop the
// planner, and the planner's deploy does not depend on the bucket being there.

const MB = 1024 * 1024;
const MOST = { full: 40 * MB, view: 4 * MB, thumb: 1 * MB };
const PASS_MINUTES = 30;
const ZIP_FILES = 500, ZIP_BYTES = 2000 * MB;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', HEX = '[0-9a-f]{32}';
const ROUTES = [
  ['POST', new RegExp(`^/open/(${UUID})$`), open],
  ['POST', new RegExp(`^/add/(${UUID})/(${HEX})$`), add],
  ['GET', new RegExp(`^/see/(${UUID})/(${HEX}-${HEX})/([tv])$`), see],
  ['GET', new RegExp(`^/full/(${UUID})/(${HEX})$`), full],
  ['POST', new RegExp(`^/zip/(${UUID})$`), zip],
  ['DELETE', new RegExp(`^/photo/(${UUID})/(${HEX})$`), remove],
];

class No extends Error { constructor(status, why) { super(why); this.status = status; this.why = why; } }

export default {
  async fetch(req, env, ctx) {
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
      out = await r[2](req, env, r[1].exec(url.pathname).slice(1), url, ctx, known);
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
  throw new No(data && data.code === '42501' ? 403 : 400, (data && data.code === 'P0001' && data.message) || (data && data.code === '42501' ? 'not_allowed' : 'bad_value'));
}

// ── The pass ────────────────────────────────────────────────────────────────
// A page of the album is dozens of small pictures. Asking the storage about
// each would be slow, so opening the album gives a pass for that one trip's
// small copies, good for half an hour. It travels in a header, never in an
// address, so an address copied out of the page opens nothing.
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
  const until = Date.now() + PASS_MINUTES * 60000;
  return json({ ...out, pass: `${until}.${await (await seal(env, `see ${trip} ${until}`)).sign()}`, until });
}
async function see(req, env, [trip, file, size]) {
  const m = /^Bearer (\d{13})\.([0-9a-f]{64})$/.exec(req.headers.get('Authorization') || '');
  if (!m || Number(m[1]) < Date.now() || !(await (await seal(env, `see ${trip} ${m[1]}`)).check(m[2]))) throw new No(401, 'pass');
  return send(await env.PHOTOS.get(`${trip}/${file}/${size}`));
}
function send(object, name) {
  if (!object) throw new No(404, 'gone');
  return new Response(object.body, { headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(object.size), ...(name ? { 'Content-Disposition': `attachment; filename="${name}"` } : {}) } });
}

// ── Adding ──────────────────────────────────────────────────────────────────
async function add(req, env, [trip, id], url) {
  const who = signIn(req), q = url.searchParams;
  const total = Number(req.headers.get('Content-Length')), [t, v] = (req.headers.get('X-Parts') || '').split(',').map(Number), key = req.headers.get('X-Key') || '';
  const whole = n => Number.isInteger(n) && n > 0;
  if (!whole(total) || !whole(t) || !whole(v) || !whole(total - t - v) || !new RegExp(`^${HEX}$`).test(key)) throw new No(400, 'bad_value');
  if (t > MOST.thumb || v > MOST.view || total - t - v > MOST.full) throw new No(413, 'too_big');
  // Asked before the photo itself is read, so a no costs nobody their data.
  if (await rpc(env, who, 'album_may_add', { p_trip: trip, p_id: id, p_stored: total }) === 'already') return json({ added: false });

  const all = await req.arrayBuffer();
  if (all.byteLength !== total) throw new No(400, 'cut_short');
  const parts = { t: new Uint8Array(all, 0, t), v: new Uint8Array(all, t, v), f: new Uint8Array(all, t + v) };
  if (!Object.values(parts).every(plainJpeg)) throw new No(400, 'not_clean');
  // The page makes the key once per photo, so trying again after a lost answer
  // writes the same three files, not three more.
  const path = `${trip}/${id}-${key}`;
  await Promise.all(Object.entries(parts).map(([k, b]) => env.PHOTOS.put(`${path}/${k}`, b, { httpMetadata: { contentType: 'image/jpeg' } })));
  let added;
  try {
    added = await rpc(env, who, 'album_add', { p_trip: trip, p_id: id, p: { key, day: q.get('day'), taken: q.get('taken') || null, w: q.get('w'), h: q.get('h'), crc: q.get('crc'), bytes: parts.f.length, stored: total } });
  } catch (e) {
    // A clear no: the files have no photo to belong to. When there was no
    // answer they stay, because the photo may well have been added.
    if (e instanceof No && e.status < 500) await erase(env, path);
    throw e;
  }
  if (!added) {
    // Somebody added the same one in the meantime. If that was this very
    // request, sent twice, these files are the ones in use.
    const [now] = await rpc(env, who, 'album_files', { p_trip: trip, p_ids: [id] });
    if (now && now.path !== path) await erase(env, path);
  }
  return json({ added });
}
const erase = (env, path) => env.PHOTOS.delete(['t', 'v', 'f'].map(k => `${path}/${k}`));

// The page takes the location and everything else about the camera out of a
// photo before it leaves the phone (assets/photo-file.js). This makes sure: a
// JPEG whose header holds only what a picture needs, and at most a short note
// with the date in it.
export function plainJpeg(b) {
  const n = b.length;
  if (n < 100 || b[0] !== 0xff || b[1] !== 0xd8 || b[n - 2] !== 0xff || b[n - 1] !== 0xd9) return false;
  for (let i = 2; i + 4 <= n;) {
    if (b[i] !== 0xff) return false;
    const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3], text = (at, s) => [...s].every((c, k) => b[i + 4 + at + k] === c.charCodeAt(0));
    if (m === 0xda) return true;
    if (len < 2) return false;
    if (m === 0xe1) {
      if (len > 200 || !text(0, 'Exif\0\0')) return false;
      for (let k = i + 4; k < i + 2 + len; k++) if ((b[k] === 0x25 && b[k + 1] === 0x88) || (b[k] === 0x88 && b[k + 1] === 0x25)) return false;   // the tag for a place
    } else if (m === 0xe2 ? !text(0, 'ICC_PROFILE\0') : m === 0xe0 ? !text(0, 'JFIF\0') : !((m >= 0xc0 && m <= 0xcf && m !== 0xc8) || m === 0xdb || m === 0xdd || m === 0xee)) return false;
    i += 2 + len;
  }
  return false;
}

// ── Saving ──────────────────────────────────────────────────────────────────
async function full(req, env, [trip, id]) {
  const [p] = await rpc(env, signIn(req), 'album_files', { p_trip: trip, p_ids: [id] });
  if (!p) throw new No(404, 'gone');
  return send(await env.PHOTOS.get(`${p.path}/f`), fileName(p));
}
export function fileName(p, n) {
  const when = p.taken ? p.taken.replace('T', ' ').replace(/:/g, '.') : p.day;
  const who = (p.name || '').normalize('NFKD').replace(/[^A-Za-z0-9 -]/g, '').trim().slice(0, 40);
  return `${when}${who ? ' ' + who : ''}${n ? ` ${n}` : ''}.jpg`;
}

// One file with everything in it, put together while it downloads: nothing is
// held here, and photos are already as small as they get, so nothing is packed.
// A form post, because only that lets the browser save as it arrives. A no is
// answered with "no content", which leaves the page where it is.
async function zip(req, env, [trip], url, ctx, known) {
  if (!known) throw new No(403, 'not_allowed');
  try {
    const f = await req.formData(), ids = String(f.get('ids') || '').split(',').filter(Boolean);
    if (!ids.length || ids.length > ZIP_FILES) throw new No(400, 'bad_value');
    const files = await rpc(env, signIn(new Request(url, { headers: { Authorization: `Bearer ${f.get('token')}` } })), 'album_files', { p_trip: trip, p_ids: ids });
    if (!files.length || files.reduce((n, p) => n + p.bytes, 0) > ZIP_BYTES) throw new No(400, 'bad_value');
    const { readable, writable } = new TransformStream();
    ctx.waitUntil(pack(files, k => env.PHOTOS.get(k), writable).catch(e => { console.error('album zip', e && e.message); return writable.abort(e).catch(() => {}); }));
    const name = String(f.get('name') || 'Crew album').replace(/[^A-Za-z0-9 ._-]/g, '').trim().slice(0, 80) || 'Crew album';
    return new Response(readable, { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${name}.zip"` } });
  } catch (e) {
    if (!(e instanceof No)) console.error('album zip', e && e.message);
    return new Response(null, { status: 204 });
  }
}
export async function pack(files, get, writable) {
  const u16 = n => [n & 255, (n >>> 8) & 255], u32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  const write = async bytes => { const w = writable.getWriter(); try { await w.write(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)); } finally { w.releaseLock(); } };
  const used = new Set(), list = []; let at = 0;
  for (const p of files) {
    const o = await get(`${p.path}/f`); if (!o) continue;       // deleted a moment ago
    let name = fileName(p); for (let n = 2; used.has(name); n++) name = fileName(p, n); used.add(name);
    const nm = [...enc.encode(name)], d = (p.taken || `${p.day}T12:00:00`).split(/[-T:]/).map(Number);
    const time = u16((d[3] << 11) | (d[4] << 5) | (d[5] >> 1)), day = u16((Math.max(0, d[0] - 1980) << 9) | (d[1] << 5) | d[2]);
    const about = [...u16(20), ...u16(0x800), ...u16(0), ...time, ...day, ...u32(p.crc), ...u32(o.size), ...u32(o.size), ...u16(nm.length), ...u16(0)];
    const head = [...u32(0x04034b50), ...about, ...nm];
    await write(head);
    await o.body.pipeTo(writable, { preventClose: true });
    list.push([...u32(0x02014b50), ...u16(20), ...about, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(at), ...nm]);
    at += head.length + o.size;
  }
  const dir = list.flat();
  await write([...dir, ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(list.length), ...u16(list.length), ...u32(dir.length), ...u32(at), ...u16(0)]);
  await writable.close();
}

// ── Deleting ────────────────────────────────────────────────────────────────
async function remove(req, env, [trip, id]) {
  const who = signIn(req), path = await rpc(env, who, 'album_delete', { p_trip: trip, p_id: id });
  await erase(env, path);
  await rpc(env, who, 'album_erased', { p_trip: trip, p_id: id, p_path: path });
  return json({ ok: true });
}
