// Run: node worker/src/token.test.mjs
import assert from 'node:assert/strict';
import { __test } from './index.js';

const { isSafeTargetUrl, timingSafeEqual, mintToken, verifyToken, membersOf, versionOf, checkRecord } = __test;
const SECRET = 'test-secret-not-a-real-one';
let pass = 0;
const check = async (name, fn) => {
  try { await fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { console.log('  FAIL ' + name + ' — ' + e.message); process.exitCode = 1; }
};

console.log('isSafeTargetUrl');
await check('allows a normal https page', () => assert.equal(isSafeTargetUrl('https://example.com/a'), true));
await check('rejects localhost', () => assert.equal(isSafeTargetUrl('http://localhost/'), false));
await check('rejects cloud metadata', () => assert.equal(isSafeTargetUrl('http://169.254.169.254/'), false));
await check('rejects 10.x', () => assert.equal(isSafeTargetUrl('http://10.1.2.3/'), false));
await check('rejects 172.16-31.x', () => assert.equal(isSafeTargetUrl('http://172.20.0.1/'), false));
await check('allows 172.32.x (not private)', () => assert.equal(isSafeTargetUrl('http://172.32.0.1/'), true));
await check('rejects 192.168.x', () => assert.equal(isSafeTargetUrl('http://192.168.1.1/'), false));
await check('rejects file:', () => assert.equal(isSafeTargetUrl('file:///etc/passwd'), false));
await check('rejects an odd port', () => assert.equal(isSafeTargetUrl('http://example.com:8080/'), false));
await check('rejects nonsense', () => assert.equal(isSafeTargetUrl('not a url'), false));

console.log('timingSafeEqual');
await check('equal strings', () => assert.equal(timingSafeEqual('abc', 'abc'), true));
await check('different strings', () => assert.equal(timingSafeEqual('abc', 'abd'), false));
await check('different lengths', () => assert.equal(timingSafeEqual('abc', 'abcd'), false));
await check('empty vs empty', () => assert.equal(timingSafeEqual('', ''), true));

console.log('tokens');
const tok = await mintToken(SECRET, { memberId: 'lacey', trip: 'port-a-2026.json', tokenVersion: 1 });

await check('round-trips', async () => {
  const p = await verifyToken(SECRET, tok);
  assert.equal(p.m, 'lacey');
  assert.equal(p.t, 'port-a-2026.json');
  assert.equal(p.v, 1);
});
await check('rejects a tampered payload', async () => {
  const [, sig] = tok.split('.');
  const forged = Buffer.from(JSON.stringify({ m: 'nicole', t: 'port-a-2026.json', v: 1 }))
    .toString('base64url');
  assert.equal(await verifyToken(SECRET, `${forged}.${sig}`), null);
});
await check('rejects a tampered signature', async () => {
  const [payload] = tok.split('.');
  assert.equal(await verifyToken(SECRET, `${payload}.AAAA`), null);
});
await check('rejects another secret', async () => assert.equal(await verifyToken('other', tok), null));
await check('rejects junk', async () => {
  assert.equal(await verifyToken(SECRET, 'nodot'), null);
  assert.equal(await verifyToken(SECRET, '.'), null);
  assert.equal(await verifyToken(SECRET, ''), null);
  assert.equal(await verifyToken(SECRET, null), null);
});
await check('a v1 token does not verify as v2', async () => {
  // Revocation is a payload field, so the check is the caller's; prove the
  // value survives round-trip so that check has something true to compare.
  const t2 = await mintToken(SECRET, { memberId: 'lacey', trip: 'port-a-2026.json', tokenVersion: 2 });
  assert.equal((await verifyToken(SECRET, t2)).v, 2);
  assert.notEqual((await verifyToken(SECRET, tok)).v, 2);
});

console.log('record helpers');
await check('prefers members over people', () =>
  assert.equal(membersOf({ members: [{ id: 'a' }], people: [{ id: 'b' }] })[0].id, 'a'));
await check('falls back to people', () =>
  assert.equal(membersOf({ people: [{ id: 'b' }] })[0].id, 'b'));
await check('empty when neither', () => assert.deepEqual(membersOf({}), []));
await check('version defaults to 1', () => assert.equal(versionOf({}), 1));
await check('version reads an integer', () => assert.equal(versionOf({ tokenVersion: 7 }), 7));
await check('version ignores a non-integer', () => assert.equal(versionOf({ tokenVersion: '3' }), 1));

console.log('checkRecord');
const rec = { members: [{ id: 'lacey' }, { id: 'nicole' }], tokenVersion: 3 };
await check('allows a current member', () =>
  assert.equal(checkRecord({ m: 'lacey', v: 3 }, rec), null));
await check('allows when there is no token', () =>
  assert.equal(checkRecord(undefined, rec), null));
await check('refuses a bumped tokenVersion', async () =>
  assert.equal((await checkRecord({ m: 'lacey', v: 2 }, rec)).status, 401));
await check('refuses a removed member', async () =>
  assert.equal((await checkRecord({ m: 'ghost', v: 3 }, rec)).status, 403));
await check('version check uses the default when the record has none', async () => {
  assert.equal(checkRecord({ m: 'a', v: 1 }, { members: [{ id: 'a' }] }), null);
  assert.equal((await checkRecord({ m: 'a', v: 2 }, { members: [{ id: 'a' }] })).status, 401);
});
await check('falls back to people for membership', () =>
  assert.equal(checkRecord({ m: 'b', v: 1 }, { people: [{ id: 'b' }] }), null));

console.log(`\n${pass} passed`);
