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
const files = new Map(), asked = []; let bucketDown = false;
// Cloudflare has this one built in: a stream that knows how long it will be.
globalThis.FixedLengthStream ||= class extends TransformStream { constructor(n) { let at = 0; super({ transform(x, c) { at += x.length; c.enqueue(x); }, flush() { if (at !== n) throw new TypeError('length'); } }); } };
const PHOTOS = {
  put: async (k, b) => { const x = new Uint8Array(await new Response(b).arrayBuffer()); if (bucketDown) throw new Error('x'); files.set(k, x); }, delete: async ks => { [].concat(ks).forEach(k => files.delete(k)); },
  get: async k => (files.has(k) ? { size: files.get(k).length, body: new Blob([files.get(k)]).stream() } : null),
};
const env = { PHOTOS, SITE, SUPABASE_URL: 'https://db.example', SUPABASE_KEY: 'public', PASS_SECRET: 's'.repeat(32), ALBUM_KEY: 'k' };
let answer = {};                       // function name -> value, or [status, body]
globalThis.fetch = async (url, o) => {
  const fn = url.split('/').pop(); asked.push([fn, o.headers.Authorization, JSON.parse(o.body)]);
  const a = answer[fn]; if (a === 'lost') throw new TypeError('x');
  return Array.isArray(a) && typeof a[0] === 'number' ? new Response(JSON.stringify(a[1]), { status: a[0] }) : new Response(JSON.stringify(a ?? null));
};
const go = (method, path, headers = {}, body) => worker.fetch(new Request('https://album.example' + path, { method, headers: { Origin: SITE, Authorization: JWT, ...headers }, body, duplex: 'half' }), env);
const why = async r => (await r.json()).error;

const jpg = P.clean(new Uint8Array(readFileSync(new URL('../../tools/photos/phone.jpg', import.meta.url)))).bytes, small = new Uint8Array(readFileSync(new URL('../../tools/photos/plain.jpg', import.meta.url)));
const body = full => { const b = new Uint8Array(small.length * 2 + full.length); b.set(small); b.set(small, small.length); b.set(full, small.length * 2); return b; };
const add = (full = jpg, h = {}) => { const b = body(full); return go('POST', `/add/${TRIP}/${ID}?day=2026-12-28&w=1&h=1`, { 'Content-Length': String(b.length), 'X-Parts': `${small.length},${small.length}`, 'X-Key': KEY, ...h }, b); };

// Looking
answer = { album_open: { mark: 'm', photos: [], closed: ['c'.repeat(32)] } };
const first = await (await go('POST', `/open/${TRIP}`, {}, '{}')).json(), { pass } = first;
ok(asked[0][0] === 'album_open' && asked[0][1] === JWT && asked[0][2].p_trip === TRIP, 'asks as the person who is asking', asked[0]);
files.set(`${TRIP}/${ID}-${KEY}/t`, small);
const see = (p, trip = TRIP) => go('GET', `/see/${trip}/${ID}-${KEY}/t`, { Authorization: `Bearer ${p}` });
{ const r = await see(pass); ok(r.status === 200 && r.headers.get('Cache-Control') === 'private, no-store' && r.headers.get('Access-Control-Allow-Origin') === SITE, 'a pass shows a small copy, and nothing keeps it'); }
ok((await see(pass, OTHER)).status === 401 && (await see(pass.replace(/.$/, c => (c === '0' ? '1' : '0')))).status === 401 && (await see(`${Date.now() - 1}.${pass.split('.').slice(1).join('.')}`)).status === 401, 'not for another trip, not changed, not after its time');
files.set(`${TRIP}/${'c'.repeat(32)}-${KEY}/t`, small);
ok((await go('GET', `/see/${TRIP}/${'c'.repeat(32)}-${KEY}/t`, { Authorization: `Bearer ${pass}` })).status === 404 && (await see(pass.replace(/\.c+\./, '..'))).status === 401 && !('closed' in first), 'a photo that was taken down stays shut, also to a phone that knows where it was');
ok((await go('GET', `/see/${TRIP}/${ID}-${KEY}/f`, { Authorization: `Bearer ${pass}` })).status === 404, 'a pass never opens the full size');
answer = { album_open: [400, { code: 'P0001', message: 'not_on_trip' }] }; ok(await why(await go('POST', `/open/${TRIP}`, {}, '{}')) === 'not_on_trip', 'passes a no on');
answer = { album_file: null }; ok((await go('GET', `/full/${TRIP}/${ID}`)).status === 404, 'full size: only what the storage names');
{ const n = asked.length; ok((await go('GET', `/full/${TRIP}/${ID}`, { Authorization: 'Bearer nope' })).status === 401 && asked.length === n, 'no sign-in, no question asked'); }
ok((await worker.fetch(new Request(`https://album.example/open/${TRIP}`, { method: 'POST', headers: { Origin: 'https://evil.example', Authorization: JWT }, body: '{}' }), env)).headers.get('Access-Control-Allow-Origin') === null, 'another site cannot read the answer');
files.clear();

// Adding
const NEW = { album_may_add: null, album_add: null, album_unused: true }, no = m => [400, { code: 'P0001', message: m }], said = fn => asked.filter(a => a[0] === fn).at(-1)[2];
answer = NEW; ok((await (await add()).json()).added === true && files.size === 3 && Buffer.from(files.get(`${TRIP}/${ID}-${KEY}/f`)).equals(Buffer.from(jpg)), 'adds three files, and the full size as it was sent');
ok(said('album_add').p_secret === 'k' && said('album_add').p.bytes === jpg.length && said('album_may_add').p_key === KEY, 'and says so in its own name', said('album_add'));
answer = { album_may_add: KEY }; files.clear(); ok((await (await add()).json()).added === false && !files.size, 'one that is in already is not stored again');
answer = { album_may_add: no('album_full') }; ok(await why(await add()) === 'album_full' && !files.size, 'full: nothing stored');
answer = { ...NEW, album_add: no('album_full') }; ok(await why(await add()) === 'album_full' && !files.size, 'refused at the end: the files go again');
answer = { ...NEW, album_add: no('taken_down'), album_unused: false }; ok(await why(await add()) === 'taken_down' && files.size === 3, 'unless a photo is using them after all');
answer = { ...NEW, album_add: 'lost' }; ok((await add()).status === 503 && files.size === 3, 'no answer: the files stay, because the photo may be in');
answer = { ...NEW, album_add: [401, {}] }; ok((await add()).status === 401 && files.size === 3, 'and when the sign-in ran out on the way');
answer = { ...NEW, album_add: no('not_the_worker') }; ok((await add()).status === 503, 'a secret that was set wrong makes a phone wait, not give up');
answer = { ...NEW, album_add: KEY }; ok((await (await add()).json()).added === false && files.size === 3, 'the same request twice keeps its files');
answer = { ...NEW, album_add: 'c'.repeat(32) }; await add(); ok(!files.size, 'somebody else was first: ours go');
answer = NEW;
ok(await why(await add(new Uint8Array(readFileSync(new URL('../../tools/photos/phone.jpg', import.meta.url))))) === 'not_clean' && !files.size, 'a photo that still says where it was taken is refused');
{ const big = new Uint8Array(3 * 1024 * 1024); big.set(jpg.subarray(0, -2)); big.set([0xff, 0xd9], big.length - 2);
  ok((await add(big)).status === 200 && files.get(`${TRIP}/${ID}-${KEY}/f`).length === big.length, 'a big one goes through in pieces'); files.clear();
  big[big.length - 1] = 0; ok(await why(await add(big)) === 'not_clean' && !files.size, 'one that does not end where a photo ends is refused');
  ok(await why(await add(big, { 'Content-Length': String(big.length + small.length * 2 + 9) })) === 'cut_short' && !files.size, 'one that stops half way leaves nothing');
  big[big.length - 1] = 0xd9; bucketDown = true; ok((await add(big)).status === 503 && !files.size, 'a bucket that does not answer: try again later'); bucketDown = false; }
ok((await add(jpg, { 'X-Key': '../x' })).status === 400 && (await add(jpg, { 'X-Parts': '5' })).status === 400 && (await add(jpg, { 'Content-Length': '99999999' })).status === 413, 'and so is anything odd');

// Deleting
answer = NEW; await add();
answer = { album_delete: [400, { code: 'P0001', message: 'not_your_photo' }] }; ok(await why(await go('DELETE', `/photo/${TRIP}/${ID}`)) === 'not_your_photo' && files.size === 3, 'a no removes nothing');
answer = { album_delete: `${TRIP}/${ID}-${KEY}` }; ok((await go('DELETE', `/photo/${TRIP}/${ID}`)).ok && !files.size && asked.at(-1)[0] === 'album_erased', 'a yes removes the files, then says so');

answer = NEW; await add(); answer = { album_left: null }; ok((await go('DELETE', `/left/${TRIP}/${ID}-${KEY}`)).ok && files.size === 3, 'cleaning up touches nothing the storage does not name');
answer = { album_left: `${TRIP}/${ID}-${KEY}` }; ok((await go('DELETE', `/left/${TRIP}/${ID}-${KEY}`)).ok && !files.size && said('album_erased').p_secret === 'k', 'and removes what it does');
console.log(`${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
