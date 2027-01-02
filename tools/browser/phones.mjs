// Pretend phones for the tests in this folder: the real pages, in a real
// browser, with a made-up trip. Nothing leaves the machine.
//
//   CI     drives the Chrome that is already on the runner. Nothing to install.
//   by hand  CHROME=/path/to/chrome node tools/browser/text.test.mjs
//            SITE_DIR=/an/older/copy node …   (the same tests on other pages)
//            PW=/path/to/node_modules ENGINE=webkit node …   (Playwright, for Safari's engine)
//
// Two pretend servers, both behind the app's own address:
//   'repo'  the server code in worker/, as it is in this repo
//   'live'  a simple one, which leaves the merging to the pages
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SITE = 'https://lacey-griffith.github.io/beach-plz/';
export const PROXY = 'https://beach-plz-proxy.lacey-griffith04.workers.dev';
export const sleep = ms => new Promise(r => setTimeout(r, ms));
process.env.TZ = 'Pacific/Honolulu';   // the browser's own clock too, not only the page's
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', svg: 'image/svg+xml' };

// ── The browser ───────────────────────────────────────────────────────────
// What the tests need of one, and no more: a fresh set of storage per phone,
// every request answered here, and a way to run a line of code in the page.
async function playwright() {
  const pw = createRequire(path.join(process.env.PW, 'x.js'))('playwright');
  const browser = await pw[process.env.ENGINE || 'chromium'].launch();
  return {
    async phone(answer, size, real, zone) {
      const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: zone, serviceWorkers: real ? 'allow' : 'block' });
      if (!real) await ctx.route('**/*', async r => {
        const q = r.request(), headers = q.headers();
        if (process.env.ENGINE === 'webkit') delete headers['if-none-match'];   // it cannot be handed a 304 here
        const a = await answer({ url: q.url(), method: q.method(), headers, body: q.postData() });
        try { if (!a) await r.abort(); else await r.fulfill({ status: a.status, headers: a.headers, body: Buffer.from(a.body || '') }); } catch (e) { /* the page has gone */ }
      });
      const open = async init => {
        const page = await ctx.newPage(), said = [];
        page.on('pageerror', e => said.push(`error: ${e.message}`));
        page.on('console', m => { if (m.type() === 'error') said.push(m.text()); });
        page.on('dialog', d => d.accept().catch(() => {}));
        if (init) await page.addInitScript(init);
        return { said, go: u => page.goto(u, { waitUntil: 'load' }).catch(e => said.push(String(e.message).split('\n')[0])), run: f => page.evaluate(f), shot: f => page.screenshot({ path: f }), close: () => page.close() };
      };
      return { open, close: () => ctx.close() };
    },
    close: () => browser.close(),
  };
}

async function chrome() {
  const bin = process.env.CHROME || ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].flatMap(n => (process.env.PATH || '').split(':').map(d => path.join(d, n))).find(f => fs.existsSync(f));
  if (!bin) throw new Error('No Chrome found. Set CHROME to its path.');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-chrome-'));
  const child = spawn(bin, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const where = await new Promise((resolve, reject) => {
    let text = ''; const late = setTimeout(() => reject(new Error(`Chrome did not start: ${text.slice(-400)}`)), 30000);
    child.stderr.on('data', d => { text += d; const m = /DevTools listening on (ws:\S+)/.exec(text); if (m) { clearTimeout(late); resolve(m[1]); } });
  });
  const ws = new WebSocket(where), waiting = new Map(), heard = new Map();
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let n = 0;
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); if (w) { if (m.error) w[1](new Error(m.error.message)); else w[0](m.result); } return; }
    const on = heard.get(m.sessionId); if (on) on(m.method, m.params);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => { const id = ++n; waiting.set(id, [resolve, reject]); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  return {
    async phone(answer, size, real, zone) {
      const { browserContextId } = await send('Target.createBrowserContext');
      const open = async init => {
        const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
        const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
        const cdp = (m, p) => send(m, p, sessionId), said = []; let loaded = null;
        heard.set(sessionId, async (method, p) => {
          if (method === 'Page.loadEventFired' && loaded) loaded();
          if (method === 'Page.javascriptDialogOpening') cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
          if (method === 'Runtime.exceptionThrown') said.push(`error: ${(p.exceptionDetails.exception || {}).description || p.exceptionDetails.text}`);
          if (method === 'Runtime.consoleAPICalled' && p.type === 'error') said.push(p.args.map(a => a.value || a.description || '').join(' '));
          if (method === 'Log.entryAdded' && p.entry.level === 'error') said.push(p.entry.text);
          if (method === 'Fetch.requestPaused') {
            const a = await answer({ url: p.request.url, method: p.request.method, headers: p.request.headers, body: p.request.postData });
            const done = a ? cdp('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: a.status, responseHeaders: Object.entries(a.headers || {}).map(([name, value]) => ({ name, value: String(value) })), body: Buffer.from(a.body || '').toString('base64') })
              : cdp('Fetch.failRequest', { requestId: p.requestId, errorReason: 'InternetDisconnected' });
            done.catch(() => {});
          }
        });
        await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Network.enable');
        if (!real) {
          await cdp('Network.setBypassServiceWorker', { bypass: true });
          await cdp('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
        }
        await cdp('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 2, mobile: true });
        await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
        await cdp('Emulation.setTimezoneOverride', { timezoneId: zone });
        if (init) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: init });
        const run = async f => {
          const r = await cdp('Runtime.evaluate', { expression: f, awaitPromise: true, returnByValue: true, userGesture: true });
          if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
          return r.result.value;
        };
        return {
          said, run,
          go: async u => {
            const ready = new Promise(r => { loaded = r; });
            const r = await cdp('Page.navigate', { url: u });
            if (r.errorText) { said.push(r.errorText); return; }
            await Promise.race([ready, sleep(15000)]);
          },
          shot: async f => fs.writeFileSync(f, Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')),
          close: () => send('Target.closeTarget', { targetId }),
        };
      };
      return { open, close: () => send('Target.disposeBrowserContext', { browserContextId }) };
    },
    close: async () => { await send('Browser.close').catch(() => {}); child.kill(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); },
  };
}
let _browser = null;
const browser = () => (_browser ||= process.env.PW ? playwright() : chrome());

// ── The pretend servers ───────────────────────────────────────────────────
const store = new AsyncLocalStorage();   // whose files the server code is working on
let _worker = null;
const sha = s => crypto.createHash('sha1').update(s).digest('hex');
export class Server {
  constructor(kind = 'repo') { this.kind = kind; this.files = {}; this.down = false; this.delay = 0; this.saves = []; this.hold = null; this.lag = 0; }
  put(name, rec) { const text = JSON.stringify(rec); this.files[name] = { text, sha: sha(text + Math.random()) }; }
  get(name) { return this.files[name] ? JSON.parse(this.files[name].text) : null; }
  async answer(q) {
    if (this.down) return null;
    const name = decodeURIComponent(new URL(q.url).pathname.replace('/data/', ''));
    const wait = typeof this.delay === 'function' ? this.delay(q) : this.delay;
    if (wait) await sleep(wait);
    if (q.method === 'PUT' && this.hold) { const h = this.hold; this.hold = null; await h(q); }
    const r = this.kind === 'live' ? this.live(q, name) : await this.repo(q, name);
    if (q.method === 'PUT' && r.status === 200) this.saves.push(JSON.parse(q.body));
    return r;
  }
  live(q, name) {
    const h = { 'content-type': 'application/json', 'access-control-allow-origin': new URL(SITE).origin, 'access-control-expose-headers': 'ETag', 'access-control-allow-headers': 'content-type,if-none-match,authorization', 'access-control-allow-methods': 'GET,PUT,POST,OPTIONS' };
    if (q.method === 'OPTIONS') return { status: 204, headers: h };
    let f = this.files[name];
    if (q.method === 'GET' && f && f.before && Date.now() - f.at < this.lag) f = f.before;   // a read that has not caught up with the last save
    if (!q.url.includes('/data/') || !f) return { status: 404, headers: h, body: '{"error":"Not found"}' };
    if (q.method === 'GET') {
      const etag = `"${f.sha}"`, same = Object.entries(q.headers).some(([k, v]) => k.toLowerCase() === 'if-none-match' && v === etag);
      return same ? { status: 304, headers: { ...h, ETag: etag } } : { status: 200, headers: { ...h, ETag: etag }, body: `{"record":${f.text},"sha":"${f.sha}"}` };
    }
    this.files[name] = { text: q.body, sha: sha(q.body + Math.random()), at: Date.now(), before: this.lag ? f : null };
    return { status: 200, headers: h, body: '{"ok":true}' };
  }
  // The real thing, with its GitHub calls answered from `files`.
  async repo(q) {
    if (!_worker) {
      _worker = (await import(path.join(ROOT, 'worker/src/index.js'))).default;
      globalThis.fetch = async (url, o = {}) => {
        const files = store.getStore(), m = /\/contents\/(.+)$/.exec(String(url)); if (!m || !files) throw new Error(`blocked ${url}`);
        const p = decodeURIComponent(m[1]), f = files[p];
        if ((o.method || 'GET') === 'GET') {
          if (!f) return new Response('{}', { status: 404 });
          const etag = `"${f.sha}"`;
          if ((o.headers || {})['If-None-Match'] === etag) return new Response(null, { status: 304 });
          return new Response(JSON.stringify({ content: Buffer.from(f.text).toString('base64'), sha: f.sha }), { status: 200, headers: { ETag: etag } });
        }
        const b = JSON.parse(o.body);
        if (f && b.sha !== f.sha) return new Response('{}', { status: 409 });
        const text = Buffer.from(b.content, 'base64').toString();
        files[p] = { text, sha: sha(text + Math.random()) };
        return new Response('{}', { status: 200 });
      };
    }
    const has = !['GET', 'HEAD', 'OPTIONS'].includes(q.method);
    const headers = Object.fromEntries(Object.entries(q.headers).filter(([k]) => /^(content-type|if-none-match|authorization|origin)$/i.test(k)));
    return store.run(this.files, async () => {
      const r = await _worker.fetch(new Request(q.url, { method: q.method, headers, body: has ? q.body : undefined }), { GITHUB_TOKEN: 'x', BEACH_TOKEN_SECRET: 'made-up', REQUIRE_AUTH: 'false' });
      return { status: r.status, headers: Object.fromEntries(r.headers), body: r.status === 304 ? '' : await r.text() };
    });
  }
}

// ── A phone ───────────────────────────────────────────────────────────────
// `site` is a folder to serve instead of this one: an older version of the app.
// `real` is the address of a real web server on this machine (see Site), for
// what only happens with one: a page opened with no signal at all.
// `zone` is the time zone the phone is set to.
export async function phone({ server, who = 'ann', store = {}, site = process.env.SITE_DIR || ROOT, now = null, width = 390, height = 844, other = null, real = null, zone = 'Pacific/Honolulu' } = {}) {
  const b = await browser(), p = { offline: false, out: [], asked: [], site };
  const box = await b.phone(async q => {
    p.asked.push(`${q.method} ${q.url}`);
    if (p.offline) return null;
    if (q.url.startsWith(SITE)) {
      const f = path.join(p.site, decodeURIComponent(new URL(q.url).pathname.replace('/beach-plz/', '')) || 'index.html');
      if (!fs.existsSync(f)) return { status: 404, headers: {} };
      return { status: 200, headers: { 'content-type': TYPES[f.split('.').pop()] || 'text/plain', 'last-modified': p.published || 'Wed, 30 Dec 2026 20:00:00 GMT' }, body: q.method === 'HEAD' ? '' : fs.readFileSync(f) };
    }
    if (q.url.startsWith(PROXY)) return server ? server.answer(q) : null;
    p.out.push(q.url);
    return other ? other(q) : null;
  }, { width, height }, !!real, zone);
  const first = { ...signedIn(who), ...store };
  const clock = now ? `(()=>{const R=Date,by=${Date.parse(now)}-R.now();class D extends R{constructor(...a){if(a.length)super(...a);else super(R.now()+by);}static now(){return R.now()+by;}}window.Date=D;})();` : '';
  // sw.js is fetched by the browser itself, past the answers given here, so it is left out unless there is a real web server.
  const init = `${clock}${real ? '' : "try{navigator.serviceWorker.register=()=>new Promise(()=>{})}catch(e){}"}window.__broke=[];addEventListener('securitypolicyviolation',e=>__broke.push(e.effectiveDirective+' '+(e.blockedURI||'')+' '+(e.sample||'')));
    if(/^https?:$/.test(location.protocol))try{if(!localStorage.getItem('__made')){localStorage.setItem('__made','1');const s=${JSON.stringify(first)};for(const k in s)if(s[k]!==null)localStorage.setItem(k,s[k]);}}catch(e){}`;
  p.open = async (pg = 'index.html', wait = 700) => {
    if (p.page) await p.page.close().catch(() => {});
    p.page = await box.open(init);
    await p.page.go((real || SITE) + pg);
    await sleep(wait);
    return p;
  };
  p.run = f => p.page.run(f);
  p.shot = f => p.page.shot(f);
  p.until = async (f, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await p.run(f).catch(() => null); if (v) return v; if (Date.now() > end) return null; await sleep(60); } };
  // Everything the app itself got wrong. What the pretend network refused is not its doing.
  // (Safari's engine gives a refused one as an error that is only its address.)
  p.broke = async () => [...p.page.said.filter(t => !/^error: \/+127\.0\.0\.1:\d+\/\S+$|Failed to load resource|ERR_|net::|Load failed|access control checks|due to access control|Not allowed to request resource/.test(t)), ...(await p.run('window.__broke||[]').catch(() => []))];
  p.close = () => box.close();
  return p;
}

// ── A real web server ─────────────────────────────────────────────────────
// `down`: nobody answers. `slow`: an answer that never comes. `published` is
// when these files were put there, as GitHub Pages says it.
export class Site {
  constructor(dir = process.env.SITE_DIR || ROOT) { this.dir = dir; this.down = false; this.slow = false; this.published = 'Wed, 30 Dec 2026 20:00:00 GMT'; this.asked = []; this.edit = null; this.keep = () => 0; this.stuck = () => false; this.behind = () => null; }
  async start() {
    this.http = http.createServer((q, r) => {
      const file = decodeURIComponent(new URL(q.url, 'http://x').pathname.replace('/beach-plz/', '')) || 'index.html'; this.asked.push(`${q.method} ${file}`);
      if (this.down) { q.socket.destroy(); return; }
      if (this.slow || this.stuck(file)) return;
      const f = path.join(this.dir, file);
      if (!fs.existsSync(f) || file.includes('..')) { r.writeHead(404); r.end(); return; }
      let body = fs.readFileSync(f), when = this.published; const was = q.url.includes('?at=') ? null : this.behind(file);
      if (was) { body = was.edit(file, body); when = was.published; } else if (this.edit) body = this.edit(file, body);
      r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'text/plain', 'last-modified': when, 'cache-control': `max-age=${this.keep(file)}`, connection: 'close' }); r.end(q.method === 'HEAD' ? '' : body);
    });
    await new Promise(ok => this.http.listen(0, '127.0.0.1', ok));
    this.url = `http://127.0.0.1:${this.http.address().port}/beach-plz/`;
    return this;
  }
  stop() { this.http.closeAllConnections(); this.http.close(); }
}

// ── A made-up trip ────────────────────────────────────────────────────────
export const T = 'trip-made-up.json', ID = 'trip-made-up';
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const days = Array.from({ length: 5 }, (_, i) => { const d = new Date(2026, 11, 30 + i, 12); return { id: WD[d.getDay()].toLowerCase() + d.getDate(), name: WD[d.getDay()], date: `${d.getMonth() ? 'Dec' : 'Jan'} ${d.getDate()}`, label: i ? `Day ${i + 1}` : 'Arrival' }; });
export const people = [['ann', 'Ann', '#C9798A'], ['bob', 'Bob', '#6FCFC4'], ['cy', 'Cy', '#E8A33D']].map(([id, name, color]) => ({ id, name, color }));
export const act = (id, name, x = {}) => ({ id, e: '', name, type: 'custom', dur: 2, cost: 0, cl: [], n: 'A made-up note', createdBy: 'ann', isCustom: true, ...x });
export const at = (actId, slot, span = 2, x = {}) => Object.fromEntries(Array.from({ length: span }, (_, i) => [slot + i, { actId, isStart: i === 0, span, who: 'ann', attendees: ['ann', 'bob'], ...x }]));
export const trip = { id: ID, name: 'Made-up trip', emoji: '', theme: 'ocean', location: 'Oahu, HI', address: '', startDate: '2026-12-30', endDate: '2027-01-03', crew: people.map(p => p.name), actsKey: 'hawaii', days };
export function record(over = {}) {
  return JSON.parse(JSON.stringify({
    trip, placed: { wed30: {}, thu31: { ...at('c-market', 2), ...at('c-tea', 6), ...at('c-books', 10) }, fri1: {}, sat2: {}, sun3: {} },
    anytime: { 'st-tide': { day: 'thu31', pos: 900, actId: 'c-tide', span: 2, who: 'ann', attendees: ['ann'] } },
    customActs: [act('c-market', 'Farmers market'), act('c-tea', 'Tea room'), act('c-books', 'Old bookstore'), act('c-tide', 'Tide pools'), act('c-gar', 'Botanical garden')],
    hiddenBase: [], people, members: people.map(p => ({ ...p, claimedAt: 1 })), condoInfo: { address: '1 Example St', doorCode: '', wifi: '', wifiPw: '' },
    chat: [], meals: {}, enrichment: {}, masterChecklist: [{ id: 'k1', text: 'Mac &amp; cheese', column: 'all', checked: false }], dayNotes: {}, takeWith: { thu31: [{ id: 'tw1', text: 'Sunscreen', done: false }] },
    starred: {}, ratings: {}, shelved: {}, flightsDone: {}, flights: [{ id: 'f1', date: '2026-12-31', from: 'HNL', to: 'ITO', num: 'X1', dep: '06:30', arr: '07:20', who: ['ann', 'bob'] }], ...over,
  }));
}
export const signedIn = who => ({
  beachplz_trips: JSON.stringify([{ ...trip, dataPath: T, createdAt: 2 }]), beachplz_activeTrip: ID, beachplz_offered: JSON.stringify(['trip-1798244629237']),
  [`bp_${ID}_who`]: who, [`bp_${ID}_onboarded`]: who ? 'true' : null,
});

// ── Saying how it went ────────────────────────────────────────────────────
let passed = 0, failed = 0;
export function ok(c, m) { if (c) { passed++; if (process.env.SHOW) console.log(`  ✓ ${m}`); } else { failed++; console.log(`  ✗ ${m}`); } return !!c; }
export function same(a, b, m) { const x = JSON.stringify(a), y = JSON.stringify(b); return ok(x === y, x === y ? m : `${m}\n      got  ${x}\n      want ${y}`); }
export const title = t => console.log(t);
export async function end() {
  if (_browser) await (await _browser).close().catch(() => {});
  console.log(failed ? `\n${failed} failed, ${passed} passed` : `\n${passed} passed`);
  process.exit(failed ? 1 : 0);
}
process.on('unhandledRejection', async e => { console.log(`  ✗ ${e && e.stack}`); failed++; await end(); });
