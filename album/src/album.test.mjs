// The album's Worker with a pretend bucket and pretend trip storage. Who may do
// what is the storage's to say (supabase/tests/album.test.mjs); this is about
// asking it every time, and leaving no files behind.
// Run: node album/src/album.test.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import worker from './index.js';
const P = createRequire(import.meta.url)('../../assets/photo-file.js');
let passed = 0, failed = 0;
const ok = (c, n, d) => { if (c) passed++; else { failed++; console.log('✗ ' + n + (d === undefined ? '' : ' ' + JSON.stringify(d))); } };

const SITE = 'https://site.example', TRIP = '11111111-2222-3333-4444-555555555555', OTHER = '99999999-2222-3333-4444-555555555555', ID = 'a'.repeat(32), KEY = 'b'.repeat(32), JWT = 'Bearer aa.bb.cc';
const files = new Map(), asked = [];
const PHOTOS = {
  put: async (k, b) => { files.set(k, new Uint8Array(b)); }, delete: async ks => { [].concat(ks).forEach(k => files.delete(k)); },
  get: async k => (files.has(k) ? { size: files.get(k).length, body: new Blob([files.get(k)]).stream() } : null),
};
const env = { PHOTOS, SITE, SUPABASE_URL: 'https://db.example', SUPABASE_KEY: 'public', PASS_SECRET: 's'.repeat(32) };
let answer = {};                       // function name -> value, or [status, body]
globalThis.fetch = async (url, o) => {
  const fn = url.split('/').pop(); asked.push([fn, o.headers.Authorization, JSON.parse(o.body)]);
  const a = answer[fn]; if (a === 'lost') throw new TypeError('x');
  return Array.isArray(a) && typeof a[0] === 'number' ? new Response(JSON.stringify(a[1]), { status: a[0] }) : new Response(JSON.stringify(a ?? null));
};
const waits = [], ctx = { waitUntil: p => waits.push(p) };
const go = (method, path, headers = {}, body) => worker.fetch(new Request('https://album.example' + path, { method, headers: { Origin: SITE, Authorization: JWT, ...headers }, body }), env, ctx);
const why = async r => (await r.json()).error;

const jpg = P.clean(new Uint8Array(readFileSync(new URL('../../tools/photos/phone.jpg', import.meta.url)))).bytes, small = new Uint8Array(readFileSync(new URL('../../tools/photos/plain.jpg', import.meta.url)));
const body = full => { const b = new Uint8Array(small.length * 2 + full.length); b.set(small); b.set(small, small.length); b.set(full, small.length * 2); return b; };
const add = (full = jpg, h = {}) => { const b = body(full); return go('POST', `/add/${TRIP}/${ID}?day=2026-12-28&w=1&h=1&crc=1`, { 'Content-Length': String(b.length), 'X-Parts': `${small.length},${small.length}`, 'X-Key': KEY, ...h }, b); };

// Looking
answer = { album_open: { mark: 'm', photos: [] } };
const { pass } = await (await go('POST', `/open/${TRIP}`, {}, '{}')).json();
ok(asked[0][0] === 'album_open' && asked[0][1] === JWT && asked[0][2].p_trip === TRIP, 'asks as the person who is asking', asked[0]);
files.set(`${TRIP}/${ID}-${KEY}/t`, small);
const see = (p, trip = TRIP) => go('GET', `/see/${trip}/${ID}-${KEY}/t`, { Authorization: `Bearer ${p}` });
{ const r = await see(pass); ok(r.status === 200 && r.headers.get('Cache-Control') === 'private, no-store' && r.headers.get('Access-Control-Allow-Origin') === SITE, 'a pass shows a small copy, and nothing keeps it'); }
ok((await see(pass, OTHER)).status === 401 && (await see(pass.replace(/.$/, c => (c === '0' ? '1' : '0')))).status === 401 && (await see(`${Date.now() - 1}.${pass.split('.')[1]}`)).status === 401, 'not for another trip, not changed, not after its time');
ok((await go('GET', `/see/${TRIP}/${ID}-${KEY}/f`, { Authorization: `Bearer ${pass}` })).status === 404, 'a pass never opens the full size');
answer = { album_open: [400, { code: 'P0001', message: 'not_on_trip' }] }; ok(await why(await go('POST', `/open/${TRIP}`, {}, '{}')) === 'not_on_trip', 'passes a no on');
answer = { album_files: [] }; ok((await go('GET', `/full/${TRIP}/${ID}`)).status === 404, 'full size: only what the storage names');
{ const n = asked.length; ok((await go('GET', `/full/${TRIP}/${ID}`, { Authorization: 'Bearer nope' })).status === 401 && asked.length === n, 'no sign-in, no question asked'); }
ok((await worker.fetch(new Request(`https://album.example/open/${TRIP}`, { method: 'POST', headers: { Origin: 'https://evil.example', Authorization: JWT }, body: '{}' }), env, ctx)).headers.get('Access-Control-Allow-Origin') === null, 'another site cannot read the answer');
files.clear();

// Adding
answer = { album_may_add: 'yes', album_add: true }; ok((await (await add()).json()).added === true && files.size === 3, 'adds three files');
answer = { album_may_add: 'already' }; files.clear(); ok((await (await add()).json()).added === false && !files.size, 'one that is in already is not stored again');
answer = { album_may_add: [400, { code: 'P0001', message: 'album_full' }] }; ok(await why(await add()) === 'album_full' && !files.size, 'full: nothing stored');
answer = { album_may_add: 'yes', album_add: [400, { code: 'P0001', message: 'album_full' }] }; ok(await why(await add()) === 'album_full' && !files.size, 'refused at the end: the files go again');
answer = { album_may_add: 'yes', album_add: 'lost' }; ok((await add()).status === 503 && files.size === 3, 'no answer: the files stay, because the photo may be in');
answer = { album_may_add: 'yes', album_add: false, album_files: [{ path: `${TRIP}/${ID}-${KEY}` }] }; await add(); ok(files.size === 3, 'the same request twice keeps its files');
answer = { album_may_add: 'yes', album_add: false, album_files: [{ path: `${TRIP}/${ID}-${'c'.repeat(32)}` }] }; await add(); ok(!files.size, 'somebody else was first: ours go');
answer = { album_may_add: 'yes', album_add: true };
ok(await why(await add(new Uint8Array(readFileSync(new URL('../../tools/photos/phone.jpg', import.meta.url))))) === 'not_clean' && !files.size, 'a photo that still says where it was taken is refused');
ok((await add(jpg, { 'X-Key': '../x' })).status === 400 && (await add(jpg, { 'X-Parts': '5' })).status === 400 && (await add(jpg, { 'Content-Length': '99999999' })).status === 413, 'and so is anything odd');

// Deleting
answer = { album_may_add: 'yes', album_add: true }; await add();
answer = { album_delete: [400, { code: 'P0001', message: 'not_your_photo' }] }; ok(await why(await go('DELETE', `/photo/${TRIP}/${ID}`)) === 'not_your_photo' && files.size === 3, 'a no removes nothing');
answer = { album_delete: `${TRIP}/${ID}-${KEY}` }; ok((await go('DELETE', `/photo/${TRIP}/${ID}`)).ok && !files.size && asked.at(-1)[0] === 'album_erased', 'a yes removes the files, then says so');

// Everything in one
files.set('a/f', jpg); files.set('b/f', small);
answer = { album_files: [{ path: 'a', bytes: 1, crc: P.crc(jpg), day: '2026-12-28', taken: '2026-12-28T17:42:10', name: 'Dee' }, { path: 'b', bytes: 1, crc: P.crc(small), day: '2026-12-28', taken: '2026-12-28T17:42:10', name: 'Dee' }, { path: 'gone', bytes: 1, crc: 0, day: '2026-12-28', name: null }] };
const zip = (h, f) => go('POST', `/zip/${TRIP}`, { 'Content-Type': 'application/x-www-form-urlencoded', ...h }, new URLSearchParams(f).toString());
{ const b = Buffer.from(await (await zip({}, { token: 'aa.bb.cc', ids: ID, name: 'x' })).arrayBuffer());
  ok(b.readUInt32LE(b.length - 22) === 0x06054b50 && b.readUInt16LE(b.length - 12) === 2 && b.includes('2026-12-28 17.42.10 Dee.jpg') && b.includes('2026-12-28 17.42.10 Dee 2.jpg'), 'a zip of what is there, each with its own name'); }
ok((await zip({}, { ids: ID })).status === 204 && (await zip({}, { token: 'aa.bb.cc', ids: '' })).status === 204, 'a no leaves the page where it is');
ok((await zip({ Origin: 'https://evil.example' }, { token: 'aa.bb.cc', ids: ID })).status === 403, 'another site cannot start one');
await Promise.all(waits); console.log(`${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
