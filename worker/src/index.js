// beach-plz-proxy — Cloudflare Worker.
//
// Fronts the data repo (OWNER/REPO below) so the browser never sees a GitHub
// token, and does page enrichment for activity cards.
//
// Two things to know before changing this:
//
//  1. Storage is a git repo, not a database. Every PUT is a commit, and
//     anything written here is in history permanently. Never write a token,
//     a token hash, or any other credential into a trip file.
//
//  2. Member tokens are SIGNED, NOT STORED. The Worker verifies them by
//     recomputing an HMAC with BEACH_TOKEN_SECRET, so there is no KV
//     namespace and no lookup on the hot path. Revocation is the
//     `tokenVersion` integer on the trip record: bump it and every token
//     issued under the old value stops verifying.
//
// Env:
//   GITHUB_TOKEN        fine-grained, scoped to the data repo, Contents RW only
//   BEACH_TOKEN_SECRET  32 random bytes, used for HMAC signing
//   REQUIRE_AUTH        "true" to require a member token on writes.
//   REQUIRE_AUTH_READ   "true" to require one on reads as well. Separate on
//                       purpose: guest.html shares trip info with people who
//                       are not on the trip and holds no token, so turning
//                       reads off breaks every guest link already sent.

const OWNER = 'lacey-griffith';
const REPO = 'beach-plz-tidepool';
const ALLOWED_ORIGIN = 'https://lacey-griffith.github.io';

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
    'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
    // Authorization is required for member tokens; without it the browser
    // blocks our own requests before they are sent.
    'Access-Control-Allow-Headers': 'Content-Type, If-None-Match, Authorization',
    'Access-Control-Expose-Headers': 'ETag',
  };
}

function jsonResponse(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...corsHeaders(), 'Content-Type': 'application/json', ...extraHeaders },
  });
}

function b64EncodeUnicode(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary);
}

function b64DecodeUnicode(str) {
  const binary = atob(str);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

// ── Tokens ────────────────────────────────────────────────────────
// A member token is `base64url(payload) "." base64url(HMAC-SHA256(payload))`.
// The payload names the member, the trip and the trip's tokenVersion.

function b64urlFromBytes(bytes) {
  let binary = '';
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bytesFromB64url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

function b64urlEncodeText(str) {
  return b64urlFromBytes(new TextEncoder().encode(str));
}

function b64urlDecodeText(str) {
  return new TextDecoder().decode(bytesFromB64url(str));
}

async function hmacKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
}

async function signPayload(secret, payloadB64) {
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  return b64urlFromBytes(new Uint8Array(sig));
}

// Compares without leaking where the first difference is. Both arguments are
// compared as bytes, and unequal lengths still read every byte of `a`.
function timingSafeEqual(a, b) {
  const ab = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ (bb[i] ?? 0);
  return diff === 0;
}

async function mintToken(secret, { memberId, trip, tokenVersion }) {
  const payloadB64 = b64urlEncodeText(JSON.stringify({
    m: memberId,
    t: trip,
    v: tokenVersion,
    iat: Math.floor(Date.now() / 1000),
  }));
  return `${payloadB64}.${await signPayload(secret, payloadB64)}`;
}

// Returns the payload when the signature checks out, else null. Does NOT check
// the trip or version — the caller does that against the record it has read.
async function verifyToken(secret, token) {
  if (typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1) return null;
  const payloadB64 = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  let expected;
  try {
    expected = await signPayload(secret, payloadB64);
  } catch {
    return null;
  }
  if (!timingSafeEqual(sig, expected)) return null;
  try {
    return JSON.parse(b64urlDecodeText(payloadB64));
  } catch {
    return null;
  }
}

function bearerToken(request) {
  const header = request.headers.get('Authorization') || '';
  const m = header.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

// `members` is the new shape; `people` is what pre-migration trip files hold.
function membersOf(record) {
  if (Array.isArray(record?.members)) return record.members;
  if (Array.isArray(record?.people)) return record.people;
  return [];
}

function versionOf(record) {
  const v = record?.tokenVersion;
  return Number.isInteger(v) ? v : 1;
}

// Authorisation is in two halves because a 304 has no record to check against,
// and because creating a trip cannot be checked against a trip that does not
// exist yet.
//
// checkBearer: everything knowable without reading the file — is a token
// required, is it signed by us, is it for this trip. Returns { denied } to
// refuse, { payload } for a verified token, or {} when there is no token and
// none is required.
// A private shopping list lives at <trip-base>--private-<memberId>.json and
// belongs to exactly one member. It is the one path whose access never depends
// on the REQUIRE_AUTH switches: without a valid token naming that same member
// there is no way to tell who is asking, and the entire point of the file is
// that nobody else can read it. Nothing written before this feature reads these
// files, so there is no older client to keep working during the grace period.
const PRIVATE_PATH_RE = /^([\w.\-]+?)--private-([\w\-]+)\.json$/;
function privatePathParts(path) {
  const m = String(path).match(PRIVATE_PATH_RE);
  if (!m) return null;
  return { parent: `${m[1]}.json`, owner: m[2] };
}

async function checkBearer(request, env, path, { forWrite = true } = {}) {
  // Resolved first, so a private path is judged against the trip its token was
  // minted for, and then against its owner.
  const priv = path === null ? null : privatePathParts(path);
  if (priv) {
    const token = bearerToken(request);
    if (!token) return { denied: jsonResponse({ error: 'Member token required' }, 401) };
    if (!env.BEACH_TOKEN_SECRET) {
      return { denied: jsonResponse({ error: 'Server not configured for tokens' }, 503) };
    }
    const payload = await verifyToken(env.BEACH_TOKEN_SECRET, token);
    if (!payload) return { denied: jsonResponse({ error: 'Invalid token' }, 401) };
    if (payload.t !== priv.parent) {
      return { denied: jsonResponse({ error: 'Token is for another trip' }, 403) };
    }
    if (payload.m !== priv.owner) {
      return { denied: jsonResponse({ error: 'Not your list' }, 403) };
    }
    // `private: true` tells the caller to skip checkRecord: a private file
    // holds items, not a roster, so the membership check has nothing to read.
    return { payload, private: true };
  }

  const enforcing = forWrite
    ? env.REQUIRE_AUTH === 'true'
    : env.REQUIRE_AUTH_READ === 'true';
  const token = bearerToken(request);

  if (!token) {
    if (!enforcing) return {}; // grace period: old clients still work
    return { denied: jsonResponse({ error: 'Member token required' }, 401) };
  }

  if (!env.BEACH_TOKEN_SECRET) {
    // A token was offered but the Worker cannot check it. Failing open here
    // would make the token meaningless, so refuse.
    return { denied: jsonResponse({ error: 'Server not configured for tokens' }, 503) };
  }

  const payload = await verifyToken(env.BEACH_TOKEN_SECRET, token);
  if (!payload) return { denied: jsonResponse({ error: 'Invalid token' }, 401) };
  if (path !== null && payload.t !== path) {
    return { denied: jsonResponse({ error: 'Token is for another trip' }, 403) };
  }
  return { payload };
}

// checkRecord: the half that needs the file — has the token been revoked, and
// is its member still on the trip. Returns null to allow.
function checkRecord(payload, record) {
  if (!payload) return null; // no token, and checkBearer already allowed that
  if (payload.v !== versionOf(record)) return jsonResponse({ error: 'Token revoked' }, 401);
  if (!membersOf(record).some((m) => m.id === payload.m)) {
    return jsonResponse({ error: 'No longer a member of this trip' }, 403);
  }
  return null;
}

// ── Enrichment ────────────────────────────────────────────────────

const BLOCKED_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '169.254.169.254', '::1']);
function isPrivateHost(hostname) {
  if (BLOCKED_HOSTS.has(hostname)) return true;
  const m = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [parseInt(m[1]), parseInt(m[2])];
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 127) return true;
  }
  return false;
}
function isSafeTargetUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (u.port && u.port !== '80' && u.port !== '443') return false;
  if (isPrivateHost(u.hostname)) return false;
  return true;
}

const TIP_PATTERNS = [
  { label: 'Cash only', re: /\bcash\s*only\b/i },
  { label: 'Parking', re: /\b(free parking|parking (lot|available|is|info)|no parking|street parking|valet parking)\b/i },
  { label: 'Reservations', re: /\b(reservations? (recommended|required|accepted|not accepted|not required)|no reservations?|walk-?ins? (only|welcome))\b/i },
  { label: 'Dress code', re: /\b(dress code|no shirt.{0,10}no shoes|attire (required|casual))\b/i },
  { label: 'BYOB', re: /\bBYOB\b/i },
  { label: 'Pets', re: /\b(dog[- ]friendly|pet[- ]friendly|no pets|no dogs)\b/i },
  { label: 'Accessibility', re: /\bwheelchair\s*accessible\b/i },
  { label: 'Cover charge', re: /\b(cover charge|no cover)\b/i },
  { label: 'Age policy', re: /\b(21\s*(and|&)\s*(up|over)|all ages|kids? (welcome|friendly)|family[- ]friendly)\b/i },
];

function htmlToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTips(text) {
  const tips = [];
  for (const { label, re } of TIP_PATTERNS) {
    const m = text.match(re);
    if (!m) continue;
    const start = Math.max(0, m.index - 60);
    const end = Math.min(text.length, m.index + m[0].length + 60);
    let snippet = text.slice(start, end).trim();
    if (start > 0) snippet = '…' + snippet;
    if (end < text.length) snippet += '…';
    tips.push({ label, snippet });
    if (tips.length >= 6) break;
  }
  return tips;
}

function extractMenuUrl(html, baseUrl) {
  const linkMatches = html.matchAll(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi);
  for (const m of linkMatches) {
    const href = m[1].trim();
    if (!href || href === '#' || href.startsWith('javascript:')) continue;
    const text = m[2].replace(/<[^>]+>/g, '').trim();
    if (/menu/i.test(href) || /menu/i.test(text)) {
      try {
        const resolved = new URL(href, baseUrl).toString();
        if (resolved.split('#')[0] === baseUrl.split('#')[0] && href.includes('#')) continue;
        return resolved;
      } catch { return href; }
    }
  }
  return null;
}

function extractHours(html) {
  const ldMatches = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of ldMatches) {
    try {
      const data = JSON.parse(m[1].trim());
      for (const item of (Array.isArray(data) ? data : [data])) {
        const oh = item.openingHoursSpecification || item.openingHours;
        if (oh) return oh;
      }
    } catch { /* not valid JSON-LD — skip */ }
  }
  return null;
}

function extractPrice(html) {
  const ldMatches = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of ldMatches) {
    try {
      const data = JSON.parse(m[1].trim());
      for (const item of (Array.isArray(data) ? data : [data])) {
        const offer = item.offers || (item['@graph'] && item['@graph'].find(g => g.offers)?.offers);
        const price = offer?.price || offer?.[0]?.price;
        if (price) return parseFloat(price);
      }
    } catch { /* not valid JSON-LD — skip */ }
  }
  const metaPatterns = [
    /<meta[^>]*property=["']product:price:amount["'][^>]*content=["']([\d.]+)["']/i,
    /<meta[^>]*itemprop=["']price["'][^>]*content=["']([\d.]+)["']/i,
    /<meta[^>]*name=["']price["'][^>]*content=["']([\d.]+)["']/i,
  ];
  for (const re of metaPatterns) {
    const m = html.match(re);
    if (m) return parseFloat(m[1]);
  }
  const priceClassMatch = html.match(/class=["'][^"']*price[^"']*["'][^>]*>\s*\$?\s*(\d+\.\d{2})/i);
  if (priceClassMatch) return parseFloat(priceClassMatch[1]);
  return null;
}

function extractEnrichment(html, baseUrl) {
  const titleMatch = html.match(/<title[^>]*>([^<]*)<\/title>/i);
  return {
    title: titleMatch ? titleMatch[1].trim().slice(0, 200) : null,
    menuUrl: extractMenuUrl(html, baseUrl),
    hours: extractHours(html),
    tips: extractTips(htmlToText(html)),
    price: extractPrice(html),
  };
}

const MAX_REDIRECTS = 3;

// Follows redirects by hand, re-validating every hop. `fetch`'s own redirect
// following would let a public URL bounce to a private address and sail past
// isSafeTargetUrl, which only ever sees the first URL.
async function safeFetch(startUrl, signal) {
  let current = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isSafeTargetUrl(current)) return { error: 'URL not allowed' };
    const res = await fetch(current, {
      redirect: 'manual',
      signal,
      headers: {
        'User-Agent': 'beach-plz-proxy (+https://github.com/lacey-griffith/beach-plz)',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('Location');
      if (!location) return { error: 'Redirect without a location' };
      try {
        current = new URL(location, current).toString();
      } catch {
        return { error: 'Bad redirect target' };
      }
      continue;
    }
    return { res, finalUrl: current };
  }
  return { error: 'Too many redirects' };
}

async function handleEnrich(url) {
  const targetUrl = url.searchParams.get('url');
  if (!targetUrl) return jsonResponse({ error: 'Missing url param' }, 400);
  if (!isSafeTargetUrl(targetUrl)) return jsonResponse({ error: 'URL not allowed' }, 400);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const { res, finalUrl, error } = await safeFetch(targetUrl, controller.signal);
    if (error) return jsonResponse({ error }, 400);
    if (!res.ok) return jsonResponse({ error: 'Fetch failed ' + res.status }, 502);
    const html = await res.text();
    return jsonResponse(extractEnrichment(html, finalUrl));
  } catch (err) {
    return jsonResponse({ error: String(err) }, 500);
  } finally {
    clearTimeout(timeout);
  }
}

// ── Data repo ─────────────────────────────────────────────────────

function ghHeaders(env, extra = {}) {
  return {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'beach-plz-proxy',
    ...extra,
  };
}

function contentsUrl(path) {
  return `https://api.github.com/repos/${OWNER}/${REPO}/contents/${path}`;
}

// Reads a trip file. Returns { status } on anything but a 200 so callers can
// tell "missing" from "broken" without a second request.
async function readTrip(path, env, ifNoneMatch) {
  const headers = ghHeaders(env);
  if (ifNoneMatch) headers['If-None-Match'] = ifNoneMatch;
  const res = await fetch(contentsUrl(path), { headers });
  if (res.status === 304) return { notModified: true };
  if (res.status === 404) return { status: 404 };
  if (!res.ok) return { status: res.status };
  const fileJson = await res.json();
  let record;
  try {
    record = JSON.parse(b64DecodeUnicode(fileJson.content));
  } catch {
    return { status: 502 };
  }
  return { record, sha: fileJson.sha, etag: res.headers.get('ETag') };
}

async function writeTrip(path, env, record, sha, message) {
  const body = { message, content: b64EncodeUnicode(JSON.stringify(record, null, 2)) };
  if (sha) body.sha = sha;
  const res = await fetch(contentsUrl(path), {
    method: 'PUT',
    headers: ghHeaders(env, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  });
  return res;
}

async function handleDataGet(path, request, env) {
  // Checked first, not after the read: a 304 carries no record, so authorising
  // only afterwards let a conditional request skip the check and still learn
  // whether the trip had changed.
  const { denied, payload, private: isPrivate } = await checkBearer(request, env, path, { forWrite: false });
  if (denied) return denied;

  const ifNoneMatch = request.headers.get('If-None-Match');
  const read = await readTrip(path, env, ifNoneMatch);
  if (read.notModified) return new Response(null, { status: 304, headers: corsHeaders() });
  if (read.status) return jsonResponse({ error: 'GitHub error ' + read.status }, read.status);

  if (!isPrivate) {
    const stale = checkRecord(payload, read.record);
    if (stale) return stale;
  }

  return jsonResponse({ record: read.record, sha: read.sha }, 200, { ETag: read.etag || '' });
}

async function handleDataPut(path, request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Body is not JSON' }, 400);
  }

  const { denied, payload, private: isPrivate } = await checkBearer(request, env, path);
  if (denied) return denied;

  const read = await readTrip(path, env);
  // A private list has no file until its owner first adds something, so a
  // missing one is the empty list, not an error.
  if (read.status && !(isPrivate && read.status === 404)) {
    return jsonResponse({ error: 'GitHub error ' + read.status }, read.status);
  }

  if (!isPrivate) {
    const stale = checkRecord(payload, read.record);
    if (stale) return stale;
  }

  // `_sha` is the sha the client last read. When it is present and stale,
  // somebody else has written since — say so rather than overwriting them.
  // GitHub gives this for free; re-reading the sha here and using it anyway
  // is what turned concurrent edits into silent last-writer-wins.
  const clientSha = typeof body._sha === 'string' ? body._sha : null;
  if (clientSha && clientSha !== read.sha) {
    return jsonResponse({ error: 'Conflict', sha: read.sha, record: read.record }, 409);
  }

  const record = { ...body };
  delete record._sha;

  const res = await writeTrip(path, env, record, read.sha, 'sync');
  if (!res.ok) {
    return jsonResponse({ error: 'PUT failed ' + res.status, detail: await res.text() }, res.status);
  }
  return jsonResponse({ ok: true });
}

async function handleDataCreate(path, request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Body is not JSON' }, 400);
  }

  // Creating is only creating. Without this an unauthenticated POST could be
  // aimed at an existing trip, and GitHub would reject it for a missing sha
  // only by luck of the API's rules rather than by anything decided here.
  const existing = await readTrip(path, env);
  if (!existing.status) return jsonResponse({ error: 'Trip already exists' }, 409);
  if (existing.status !== 404) {
    return jsonResponse({ error: 'GitHub error ' + existing.status }, existing.status);
  }

  // `null` path: a token proves the caller holds one this Worker issued, which
  // is all that can be proved here. There is no trip yet to be a member of, so
  // neither the trip nor the membership check applies.
  const { denied } = await checkBearer(request, env, null);
  if (denied) return denied;

  const record = { ...body };
  delete record._sha;

  const res = await writeTrip(path, env, record, undefined, 'create trip data');
  if (!res.ok) {
    return jsonResponse({ error: 'create failed ' + res.status, detail: await res.text() }, res.status);
  }
  return jsonResponse({ ok: true });
}

// ── Redeem ────────────────────────────────────────────────────────
// POST /redeem { trip, invite, claimMemberId? , name? }
//
// The invite token is the trip's, shareable and rotatable. It only ever buys
// one thing: a member token. It cannot read or write trip data by itself.

async function handleRedeem(request, env) {
  if (!env.BEACH_TOKEN_SECRET) {
    return jsonResponse({ error: 'Server not configured for tokens' }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Body is not JSON' }, 400);
  }

  const trip = typeof body.trip === 'string' ? body.trip : '';
  if (!/^[\w.\-]+\.json$/.test(trip)) return jsonResponse({ error: 'Bad trip' }, 400);

  const read = await readTrip(trip, env);
  if (read.status === 404) return jsonResponse({ error: 'No such trip' }, 404);
  if (read.status) return jsonResponse({ error: 'GitHub error ' + read.status }, read.status);

  const record = read.record;
  if (!record.inviteToken || record.inviteEnabled === false) {
    return jsonResponse({ error: 'This trip is not accepting invites' }, 403);
  }
  if (typeof body.invite !== 'string' || !timingSafeEqual(body.invite, record.inviteToken)) {
    return jsonResponse({ error: 'Invite link is not valid' }, 403);
  }

  const members = membersOf(record);
  const version = versionOf(record);

  // Claiming an existing unclaimed member is the normal path: the people on a
  // trip usually already have rows, with activities assigned to them, before
  // they ever open the app.
  if (typeof body.claimMemberId === 'string') {
    const member = members.find((m) => m.id === body.claimMemberId);
    if (!member) return jsonResponse({ error: 'No such member' }, 404);
    // A name that is already taken can be picked again. A token lives only in
    // one browser's storage, and phones lose that: private browsing, cleared
    // site data, a new phone. Refusing here left that person with no way back
    // to their own private lists, and nobody able to help them. The invite
    // link is what proves they belong on the trip, the same as the first time.
    // Nothing is written: the seat is already theirs.
    if (!member.claimedAt) {
      member.claimedAt = Date.now();
      const res = await writeTrip(trip, env, record, read.sha, 'claim member');
      if (!res.ok) return jsonResponse({ error: 'claim failed ' + res.status }, res.status);
    }
    return jsonResponse({
      token: await mintToken(env.BEACH_TOKEN_SECRET, { memberId: member.id, trip, tokenVersion: version }),
      memberId: member.id,
    });
  }

  // Otherwise add a new member.
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : '';
  if (!name) {
    // Nothing to claim and no name: tell the client who is claimable so it can
    // put up the "who are you?" screen.
    // `unclaimed` is what older copies of join.html read; `members` is
    // everyone, so somebody whose phone lost its token can pick their name.
    return jsonResponse({
      unclaimed: members.filter((m) => !m.claimedAt).map((m) => ({ id: m.id, name: m.name })),
      members: members.map((m) => ({ id: m.id, name: m.name, color: m.color || null, claimed: !!m.claimedAt })),
    });
  }

  let base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-+|-+$)/g, '') || 'guest';
  let id = base;
  for (let n = 2; members.some((m) => m.id === id); n++) id = `${base}-${n}`;

  const member = {
    id,
    name,
    color: null, // the client picks from its palette on first render
    role: 'editor',
    userId: null,
    claimedAt: Date.now(),
    createdAt: Date.now(),
  };
  if (Array.isArray(record.members)) record.members.push(member);
  else record.members = [...members, member];

  const res = await writeTrip(trip, env, record, read.sha, 'add member');
  if (!res.ok) return jsonResponse({ error: 'add failed ' + res.status }, res.status);
  return jsonResponse({
    token: await mintToken(env.BEACH_TOKEN_SECRET, { memberId: id, trip, tokenVersion: version }),
    memberId: id,
  });
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: corsHeaders() });

    const url = new URL(request.url);

    if (url.pathname === '/enrich' && request.method === 'GET') {
      return handleEnrich(url);
    }

    if (url.pathname === '/redeem') {
      if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);
      try {
        return await handleRedeem(request, env);
      } catch (err) {
        return jsonResponse({ error: String(err) }, 500);
      }
    }

    const match = url.pathname.match(/^\/data\/([\w.\-]+\.json)$/);
    if (!match) return jsonResponse({ error: 'Not found' }, 404);
    const path = match[1];

    try {
      if (request.method === 'GET') return await handleDataGet(path, request, env);
      if (request.method === 'PUT') return await handleDataPut(path, request, env);
      if (request.method === 'POST') return await handleDataCreate(path, request, env);
      return jsonResponse({ error: 'Method not allowed' }, 405);
    } catch (err) {
      return jsonResponse({ error: String(err) }, 500);
    }
  },
};

// Exported for tests only.
export const __test = {
  isSafeTargetUrl, timingSafeEqual, mintToken, verifyToken, membersOf, versionOf, checkRecord,
  b64urlEncodeText, b64urlDecodeText,
};
