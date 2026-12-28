// The part of a Supabase project's front door that the app talks to, for the
// local test stack: /auth/v1 to the sign-in server, /rest/v1 to the data API,
// and the site itself on /, so everything is one address.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const PORT = Number(process.env.PORT || 54321);
const ROOT = process.env.SITE_ROOT || new URL('../../', import.meta.url).pathname;
const AUTH = process.env.AUTH || 'http://127.0.0.1:59999', REST = process.env.REST || 'http://127.0.0.1:53000';
const ANON_JWT = process.env.ANON_JWT, KEY = process.env.PUBLISHABLE_KEY || 'sb_publishable_local';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS', 'access-control-allow-headers': '*, authorization, apikey, content-type, x-client-info, x-supabase-api-version, prefer, accept-profile, content-profile', 'access-control-expose-headers': '*' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const api = url.pathname.startsWith('/auth/v1') ? [AUTH, '/auth/v1'] : url.pathname.startsWith('/rest/v1') ? [REST, '/rest/v1'] : null;
  if (api) {
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    const chunks = []; try { for await (const c of req) chunks.push(c); } catch { return; }   // the page went away
    const headers = { ...req.headers }; delete headers.host; delete headers.connection; delete headers['content-length'];
    if (api[0] === REST) {
      if (headers.apikey !== KEY) { res.writeHead(401, cors); return res.end('{"message":"No API key"}'); }
      // A publishable key is not a token: a request without a session is anon.
      if (!headers.authorization || headers.authorization === `Bearer ${KEY}`) headers.authorization = `Bearer ${ANON_JWT}`;
    }
    try {
      const r = await fetch(api[0] + url.pathname.slice(api[1].length) + url.search, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined, redirect: 'manual' });
      const h = { ...cors }; r.headers.forEach((v, k) => { if (!/^(access-control|content-encoding|transfer-encoding|content-length|connection)/.test(k)) h[k] = v; });
      const body = Buffer.from(await r.arrayBuffer());
      res.writeHead(r.status, h); res.end(body);
    } catch (e) { res.writeHead(502, cors); res.end(String(e)); }
    return;
  }
  try {
    const p = normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)).replace(/^(\.\.[/\\])+/, '');
    const body = await readFile(join(ROOT, p));
    res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
}).listen(PORT, () => console.log(`http://127.0.0.1:${PORT}`));
