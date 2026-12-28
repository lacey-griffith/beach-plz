// Integration tests for the Worker's request handling.
// Run: node worker/src/worker.test.mjs
//
// These call the exported fetch() with a stubbed GitHub contents API, so
// routing, authorisation, the sha conflict check and the redeem round trip
// are actually exercised. token.test.mjs covers the pure functions; the two
// bugs found in the first version of this file's subject — a 304 skipping
// authorisation, and the create path checking a token's presence rather than
// its validity — were both the kind only a test at this level catches.

import assert from 'node:assert/strict';
import worker, { __test } from './index.js';

const SECRET = 'integration-test-secret';
let pass = 0, fail = 0;
const check = async (name, fn) => {
  try { await fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + ' — ' + e.message); process.exitCode = 1; }
};

// ── Fake data repo ────────────────────────────────────────────────
function makeRepo(files) {
  // files: { 'port-a-2026.json': { record, sha } }
  const store = structuredClone(files);
  let putCount = 0;
  const realFetch = globalThis.fetch;

  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    const m = u.match(/\/contents\/([^?]+)$/);
    if (!m) return realFetch(url, opts);
    const path = m[1];
    const entry = store[path];

    if (!opts.method || opts.method === 'GET') {
      if (!entry) return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      if (opts.headers && opts.headers['If-None-Match'] === `"${entry.sha}"`) {
        return new Response(null, { status: 304 });
      }
      return new Response(JSON.stringify({
        sha: entry.sha,
        content: Buffer.from(JSON.stringify(entry.record)).toString('base64'),
      }), { status: 200, headers: { ETag: `"${entry.sha}"` } });
    }

    if (opts.method === 'PUT') {
      putCount++;
      const body = JSON.parse(opts.body);
      if (entry && !body.sha) {
        return new Response(JSON.stringify({ message: 'sha required' }), { status: 422 });
      }
      if (entry && body.sha !== entry.sha) {
        return new Response(JSON.stringify({ message: 'stale sha' }), { status: 409 });
      }
      store[path] = {
        sha: 'sha-' + putCount,
        record: JSON.parse(Buffer.from(body.content, 'base64').toString('utf8')),
      };
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response(null, { status: 405 });
  };

  return {
    store,
    puts: () => putCount,
    restore: () => { globalThis.fetch = realFetch; },
  };
}

const baseRecord = () => ({
  placed: {},
  members: [
    { id: 'lacey', name: 'Lacey', color: '#C9798A', claimedAt: 1 },
    { id: 'tyler', name: 'Tyler', color: '#6FCFC4', claimedAt: null },
  ],
  inviteToken: 'invite-abc',
  inviteEnabled: true,
  tokenVersion: 1,
});

const ENV = (over = {}) => ({
  GITHUB_TOKEN: 'gh-test',
  BEACH_TOKEN_SECRET: SECRET,
  ...over,
});

const req = (path, opts = {}) =>
  new Request('https://proxy.example.com' + path, opts);

const call = (path, opts, env) => worker.fetch(req(path, opts), env || ENV());

async function body(res) {
  try { return await res.json(); } catch { return null; }
}

// ── Reads ─────────────────────────────────────────────────────────
console.log('reads');
{
  const repo = makeRepo({ 'port-a-2026.json': { sha: 'sha-0', record: baseRecord() } });

  await check('GET returns the record and its sha', async () => {
    const res = await call('/data/port-a-2026.json');
    assert.equal(res.status, 200);
    const b = await body(res);
    assert.equal(b.sha, 'sha-0');
    assert.equal(b.record.members.length, 2);
  });

  await check('GET of a missing trip is a 404', async () => {
    const res = await call('/data/nope.json');
    assert.equal(res.status, 404);
  });

  await check('an unknown path is a 404', async () => {
    assert.equal((await call('/wat')).status, 404);
  });

  await check('a path outside /data is not treated as a trip', async () => {
    assert.equal((await call('/data/../secrets.json')).status, 404);
  });

  await check('If-None-Match gets a 304', async () => {
    const res = await call('/data/port-a-2026.json', { headers: { 'If-None-Match': '"sha-0"' } });
    assert.equal(res.status, 304);
  });

  await check('OPTIONS allows Authorization', async () => {
    const res = await call('/data/port-a-2026.json', { method: 'OPTIONS' });
    assert.match(res.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  });

  repo.restore();
}

// ── The sha conflict check ────────────────────────────────────────
console.log('writes and conflicts');
{
  const repo = makeRepo({ 'port-a-2026.json': { sha: 'sha-0', record: baseRecord() } });

  await check('PUT with the current sha succeeds', async () => {
    const res = await call('/data/port-a-2026.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...baseRecord(), placed: { wed: { 1: {} } }, _sha: 'sha-0' }),
    });
    assert.equal(res.status, 200);
  });

  await check('_sha is not written into the file', async () => {
    assert.equal('_sha' in repo.store['port-a-2026.json'].record, false);
  });

  await check('PUT with a stale sha is a 409 carrying the current record', async () => {
    const res = await call('/data/port-a-2026.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...baseRecord(), _sha: 'sha-0' }),  // now stale
    });
    assert.equal(res.status, 409);
    const b = await body(res);
    assert.equal(b.sha, 'sha-1');
    assert.ok(b.record, 'the 409 hands back the winning record');
  });

  await check('PUT with no _sha still works, for clients that send none', async () => {
    const res = await call('/data/port-a-2026.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(baseRecord()),
    });
    assert.equal(res.status, 200);
  });

  await check('a body that is not JSON is a 400', async () => {
    const res = await call('/data/port-a-2026.json', { method: 'PUT', body: 'not json' });
    assert.equal(res.status, 400);
  });

  await check('POST refuses to overwrite an existing trip', async () => {
    const res = await call('/data/port-a-2026.json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(baseRecord()),
    });
    assert.equal(res.status, 409);
  });

  await check('POST creates a new trip', async () => {
    const res = await call('/data/trip-999.json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(baseRecord()),
    });
    assert.equal(res.status, 200);
    assert.ok(repo.store['trip-999.json']);
  });

  await check('DELETE is not allowed', async () => {
    assert.equal((await call('/data/port-a-2026.json', { method: 'DELETE' })).status, 405);
  });

  repo.restore();
}

// ── Redeem ────────────────────────────────────────────────────────
console.log('redeem');
let mintedToken = null;
{
  const repo = makeRepo({ 'port-a-2026.json': { sha: 'sha-0', record: baseRecord() } });
  const redeem = (b) => call('/redeem', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b),
  });

  await check('a wrong invite is refused', async () => {
    const res = await redeem({ trip: 'port-a-2026.json', invite: 'wrong' });
    assert.equal(res.status, 403);
  });

  await check('GET is still the only way in without an invite', async () => {
    const res = await redeem({ trip: 'port-a-2026.json' });
    assert.equal(res.status, 403);
  });

  await check('a bad trip name is refused before any read', async () => {
    const res = await redeem({ trip: '../../etc/passwd', invite: 'invite-abc' });
    assert.equal(res.status, 400);
  });

  await check('no name and no member id lists who is claimable', async () => {
    const res = await redeem({ trip: 'port-a-2026.json', invite: 'invite-abc' });
    assert.equal(res.status, 200);
    const b = await body(res);
    assert.deepEqual(b.unclaimed.map(m => m.id), ['tyler']);
    assert.equal(repo.puts(), 0, 'listing writes nothing');
  });

  await check('claiming an unclaimed member mints a token', async () => {
    const res = await redeem({ trip: 'port-a-2026.json', invite: 'invite-abc', claimMemberId: 'tyler' });
    assert.equal(res.status, 200);
    const b = await body(res);
    assert.equal(b.memberId, 'tyler');
    assert.ok(b.token);
    mintedToken = b.token;
    assert.ok(repo.store['port-a-2026.json'].record.members.find(m => m.id === 'tyler').claimedAt);
  });

  await check('picking a taken name again hands back a token and writes nothing', async () => {
    const before = repo.puts();
    const res = await redeem({ trip: 'port-a-2026.json', invite: 'invite-abc', claimMemberId: 'tyler' });
    assert.equal(res.status, 200);
    const b = await body(res);
    assert.equal(b.memberId, 'tyler');
    assert.ok(b.token, 'a phone that lost its token gets a new one');
    assert.equal(repo.puts(), before, 'the seat was already theirs');
  });

  await check('a taken name cannot be picked with a wrong invite', async () => {
    const res = await redeem({ trip: 'port-a-2026.json', invite: 'wrong', claimMemberId: 'tyler' });
    assert.equal(res.status, 403);
  });

  await check('the who-are-you list names everyone, taken or not', async () => {
    const res = await redeem({ trip: 'port-a-2026.json', invite: 'invite-abc' });
    const b = await body(res);
    assert.ok(b.members.some(m => m.id === 'tyler' && m.claimed === true));
    assert.equal(b.members.length, repo.store['port-a-2026.json'].record.members.length);
  });

  await check('claiming somebody who is not on the trip is a 404', async () => {
    const res = await redeem({ trip: 'port-a-2026.json', invite: 'invite-abc', claimMemberId: 'ghost' });
    assert.equal(res.status, 404);
  });

  await check('a new name is added to the roster', async () => {
    const res = await redeem({ trip: 'port-a-2026.json', invite: 'invite-abc', name: 'Gracie' });
    assert.equal(res.status, 200);
    const b = await body(res);
    assert.equal(b.memberId, 'gracie');
    const added = repo.store['port-a-2026.json'].record.members.find(m => m.id === 'gracie');
    assert.ok(added.claimedAt);
    assert.equal(added.userId, null);
    assert.equal(added.role, 'editor');
  });

  await check('a duplicate name gets a distinct id', async () => {
    const res = await redeem({ trip: 'port-a-2026.json', invite: 'invite-abc', name: 'Gracie' });
    const b = await body(res);
    assert.equal(b.memberId, 'gracie-2');
  });

  await check('a disabled invite is refused', async () => {
    repo.store['port-a-2026.json'].record.inviteEnabled = false;
    const res = await redeem({ trip: 'port-a-2026.json', invite: 'invite-abc', name: 'Nope' });
    assert.equal(res.status, 403);
    repo.store['port-a-2026.json'].record.inviteEnabled = true;
  });

  await check('GET on /redeem is not allowed', async () => {
    assert.equal((await call('/redeem')).status, 405);
  });

  repo.restore();
}

// ── Enforcement ───────────────────────────────────────────────────
console.log('enforcement');
{
  const repo = makeRepo({ 'port-a-2026.json': { sha: 'sha-0', record: baseRecord() } });
  const writeEnv = ENV({ REQUIRE_AUTH: 'true' });
  const readEnv = ENV({ REQUIRE_AUTH_READ: 'true' });

  const put = (headers, env) => call('/data/port-a-2026.json', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(baseRecord()),
  }, env);

  await check('a token minted by /redeem is accepted on a write', async () => {
    assert.ok(mintedToken, 'redeem produced a token');
    const res = await put({ Authorization: `Bearer ${mintedToken}` }, writeEnv);
    assert.equal(res.status, 200);
  });

  await check('no token is refused when writes are enforced', async () => {
    assert.equal((await put({}, writeEnv)).status, 401);
  });

  await check('a garbage token is refused, not merely counted as present', async () => {
    assert.equal((await put({ Authorization: 'Bearer nonsense' }, writeEnv)).status, 401);
  });

  await check('an empty bearer value is refused', async () => {
    assert.equal((await put({ Authorization: 'Bearer ' }, writeEnv)).status, 401);
  });

  await check('a token for another trip is refused', async () => {
    const other = await call('/redeem', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trip: 'port-a-2026.json', invite: 'invite-abc', name: 'Wanderer' }),
    });
    const { token } = await body(other);
    const res = await call('/data/trip-other.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(baseRecord()),
    }, writeEnv);
    assert.equal(res.status, 403);
  });

  await check('bumping tokenVersion revokes an existing token', async () => {
    repo.store['port-a-2026.json'].record.tokenVersion = 2;
    const res = await put({ Authorization: `Bearer ${mintedToken}` }, writeEnv);
    assert.equal(res.status, 401);
    repo.store['port-a-2026.json'].record.tokenVersion = 1;
  });

  await check('removing a member revokes their token', async () => {
    const saved = repo.store['port-a-2026.json'].record.members;
    repo.store['port-a-2026.json'].record.members = saved.filter(m => m.id !== 'tyler');
    const res = await put({ Authorization: `Bearer ${mintedToken}` }, writeEnv);
    assert.equal(res.status, 403);
    repo.store['port-a-2026.json'].record.members = saved;
  });

  await check('reads stay open while only writes are enforced (guest links)', async () => {
    const res = await call('/data/port-a-2026.json', {}, writeEnv);
    assert.equal(res.status, 200);
  });

  await check('reads are refused once the read switch is on', async () => {
    const res = await call('/data/port-a-2026.json', {}, readEnv);
    assert.equal(res.status, 401);
  });

  await check('a conditional read cannot skip the check', async () => {
    // The first version authorised after the read, so a 304 returned first
    // and a stale ETag was enough to learn whether a trip had changed.
    const res = await call('/data/port-a-2026.json',
      { headers: { 'If-None-Match': '"sha-0"' } }, readEnv);
    assert.equal(res.status, 401);
  });

  await check('create is refused without a valid token when enforced', async () => {
    const res = await call('/data/trip-new.json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer nonsense' },
      body: JSON.stringify(baseRecord()),
    }, writeEnv);
    assert.equal(res.status, 401);
  });

  await check('a token offered with no secret configured is refused, not ignored', async () => {
    const res = await put({ Authorization: `Bearer ${mintedToken}` },
      ENV({ BEACH_TOKEN_SECRET: undefined }));
    assert.equal(res.status, 503);
  });

  repo.restore();
}

// ── Enrich ────────────────────────────────────────────────────────
console.log('enrich');
{
  await check('a missing url is a 400', async () => {
    assert.equal((await call('/enrich')).status, 400);
  });
  await check('a private address is refused', async () => {
    assert.equal((await call('/enrich?url=http://169.254.169.254/')).status, 400);
  });
  await check('a non-http scheme is refused', async () => {
    assert.equal((await call('/enrich?url=file:///etc/passwd')).status, 400);
  });

  await check('a redirect into a private address is refused mid-chain', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      if (String(url).startsWith('https://public.example.com')) {
        return new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/' } });
      }
      throw new Error('the Worker followed a redirect it should have refused: ' + url);
    };
    try {
      const res = await call('/enrich?url=https://public.example.com/');
      assert.equal(res.status, 400);
      assert.match((await body(res)).error, /not allowed/i);
    } finally { globalThis.fetch = realFetch; }
  });

  await check('a redirect to another public page is followed', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      if (String(url) === 'https://a.example.com/') {
        return new Response(null, { status: 302, headers: { Location: 'https://b.example.com/' } });
      }
      return new Response('<title>Moved page</title>', { status: 200 });
    };
    try {
      const res = await call('/enrich?url=https://a.example.com/');
      assert.equal(res.status, 200);
      assert.equal((await body(res)).title, 'Moved page');
    } finally { globalThis.fetch = realFetch; }
  });

  await check('a redirect loop stops rather than hanging', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(null, { status: 302, headers: { Location: 'https://loop.example.com/' } });
    try {
      const res = await call('/enrich?url=https://loop.example.com/');
      assert.equal(res.status, 400);
      assert.match((await body(res)).error, /too many redirects/i);
    } finally { globalThis.fetch = realFetch; }
  });
}

// ── Private lists ─────────────────────────────────────────────────
// <trip>--private-<member>.json belongs to one member. Unlike the shared
// record it is never served without a token, whatever the REQUIRE_AUTH
// switches say, because without one there is no way to tell who is asking.
console.log('private lists');
{
  const repo = makeRepo({
    'port-a-2026.json': { sha: 'sha-0', record: baseRecord() },
    'port-a-2026--private-lacey.json': { sha: 'sha-p', record: { items: [{ id: 'v1', html: 'Conditioner' }] } },
  });

  // Minted directly. Going through /redeem would need an unclaimed member, and
  // the point here is the path check, not the claim flow.
  const mintFor = (memberId) =>
    __test.mintToken(SECRET, { memberId, trip: 'port-a-2026.json', tokenVersion: 1 });
  const laceyTok = await mintFor('lacey');
  const tylerTok = await mintFor('tyler');
  const auth = (t) => ({ Authorization: `Bearer ${t}` });

  await check('a private list is refused without a token, switches off', async () => {
    // Both switches unset: the shared record is readable, this is not.
    const shared = await call('/data/port-a-2026.json');
    assert.equal(shared.status, 200, 'shared record should still be readable');
    const res = await call('/data/port-a-2026--private-lacey.json');
    assert.equal(res.status, 401);
    assert.match((await body(res)).error, /token required/i);
  });

  await check('the owner can read their own private list', async () => {
    assert.ok(laceyTok, 'minted a token for lacey');
    const res = await call('/data/port-a-2026--private-lacey.json', { headers: auth(laceyTok) });
    assert.equal(res.status, 200);
    assert.equal((await body(res)).record.items[0].html, 'Conditioner');
  });

  await check("another member cannot read it, even with a valid token", async () => {
    assert.ok(tylerTok, 'minted a token for tyler');
    const res = await call('/data/port-a-2026--private-lacey.json', { headers: auth(tylerTok) });
    assert.equal(res.status, 403);
    assert.match((await body(res)).error, /not your list/i);
  });

  await check('another member cannot write it either', async () => {
    const res = await call('/data/port-a-2026--private-lacey.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...auth(tylerTok) },
      body: JSON.stringify({ items: [{ id: 'x', html: 'SNOOPED' }] }),
    });
    assert.equal(res.status, 403);
    assert.notEqual(
      JSON.stringify(repo.store['port-a-2026--private-lacey.json'].record),
      JSON.stringify({ items: [{ id: 'x', html: 'SNOOPED' }] }),
      "Lacey's list must be untouched",
    );
  });

  await check('the owner can write their own private list', async () => {
    const res = await call('/data/port-a-2026--private-lacey.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...auth(laceyTok) },
      body: JSON.stringify({ items: [{ id: 'v1', html: 'Conditioner' }, { id: 'v2', html: 'Coffee' }] }),
    });
    assert.equal(res.status, 200);
    assert.equal(repo.store['port-a-2026--private-lacey.json'].record.items.length, 2);
  });

  await check("a member's first write creates the file, 404 and all", async () => {
    assert.ok(!repo.store['port-a-2026--private-tyler.json'], 'no file yet');
    const res = await call('/data/port-a-2026--private-tyler.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...auth(tylerTok) },
      body: JSON.stringify({ items: [{ id: 't1', html: 'Sunscreen' }] }),
    });
    assert.equal(res.status, 200);
    assert.equal(repo.store['port-a-2026--private-tyler.json'].record.items[0].html, 'Sunscreen');
  });

  await check('a token for another trip is refused', async () => {
    const res = await call('/data/other-trip--private-lacey.json', { headers: auth(laceyTok) });
    assert.equal(res.status, 403);
    assert.match((await body(res)).error, /another trip/i);
  });

  await check('a private list is still refused with auth fully enforced', async () => {
    const env = ENV({ REQUIRE_AUTH: 'true', REQUIRE_AUTH_READ: 'true' });
    const res = await call('/data/port-a-2026--private-lacey.json', {}, env);
    assert.equal(res.status, 401);
    const own = await call('/data/port-a-2026--private-lacey.json', { headers: auth(laceyTok) }, env);
    assert.equal(own.status, 200);
  });

  repo.restore();
}

console.log(`\n${pass} passed${fail ? `, ${fail} FAILED` : ''}`);
