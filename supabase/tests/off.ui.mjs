// With the switch off, the pages must behave exactly as the ones that are live
// now: same requests, same words on the page, same things kept on the phone.
// Compares this branch with a copy of the live pages in /shots/live (off.sh).
import { launch, ok, section, done, BASE, engine, devices } from './ui-lib.mjs';
import { readFileSync, existsSync } from 'node:fs';
import { extname } from 'node:path';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const trip = JSON.parse(readFileSync('/t/old-files/trip-test-2027.json', 'utf8')), full = trip.record || trip;
const b = await launch();
async function run(root, steps) {
  const ctx = await b.newContext({ ...devices['iPhone 14'], defaultBrowserType: undefined, timezoneId: 'Pacific/Honolulu', serviceWorkers: 'block' });
  const log = [], errors = []; let rec = JSON.parse(JSON.stringify(full)), n = 1;
  await ctx.route('**/*', r => {
    const q = r.request(), u = new URL(q.url());
    if (u.origin === BASE) { const f = `${root}${u.pathname}`; return existsSync(f) ? r.fulfill({ contentType: TYPES[extname(f)] || 'application/octet-stream', body: readFileSync(f) }) : r.fulfill({ status: 404, body: '' }); }
    if (!/beach-plz-proxy/.test(u.host)) { if (!/fonts|tile|unpkg|cdn/.test(u.host)) log.push(`${q.method()} ${u.host}`); return r.abort(); }
    log.push(`${q.method()} ${u.pathname}`);
    const h = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'ETag', etag: `"${n}"` };
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { ...h, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (!/trip-test-2027\.json$/.test(u.pathname)) return r.fulfill({ status: 404, headers: h, json: { error: 'x' } });
    if (q.method() === 'GET') return r.fulfill({ headers: h, json: { record: rec, sha: String(n) } });
    const sent = q.postDataJSON(); delete sent._sha; log.push('body ' + JSON.stringify(sent).replace(/1[78]\d{11}/g, 'TS').replace(/"sid":"st-[a-z0-9]+"/g, '"sid":"ID"').replace(/("_saves":\{"n":\d+,"ids":)\[[^\]]*\]/g, '$1[IDS]')); rec = { ...rec, ...sent }; n++;
    return r.fulfill({ headers: { ...h, etag: `"${n}"` }, json: { ok: true, sha: String(n) } });
  });
  await ctx.addInitScript(m => { if (localStorage.getItem('seeded')) return; localStorage.setItem('seeded', '1'); localStorage.setItem('beachplz_trips', JSON.stringify([m])); localStorage.setItem('beachplz_activeTrip', m.id); localStorage.setItem('beachplz_offered', '["trip-1798244629237"]'); localStorage.setItem(`bp_${m.id}_who`, 'ana'); localStorage.setItem(`bp_${m.id}_onboarded`, 'true'); }, { ...full.trip, dataPath: 'trip-test-2027.json' });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(String(e))); if (process.argv.includes('debug')) page.on('console', m => console.log(m.text())); page.on('dialog', d => d.accept());
  const out = await steps(page);
  const store = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).sort().map(k => (k.startsWith('bp_sent:') ? [k.replace(/[^:]+$/, 'ID'), 'a save'] : [k, localStorage.getItem(k).replace(/1[78]\d{11}/g, 'TS').replace(/("_saves":\{"n":\d+,"ids":)\[[^\]]*\]/g, '$1[IDS]').replace(/"sid":"st-[a-z0-9]+"/g, '"sid":"ID"')]))));   // each save has a name of its own (assets/saves.js)
  await ctx.close(); return { log, errors, out, store };
}
// The page refreshes on a timer, so how often it asks varies between any two
// runs. What it asks for, and what it ends up saving, must not.
const asks = l => JSON.stringify([[...new Set(l.filter(x => !x.startsWith('body')))].sort(), l.filter(x => x.startsWith('body')).pop()]);
const look = p => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').replace(/\d+ (HRS|MIN|SEC)/g, '').replace(/\d+:\d\d[ap]/g, ''));
// Once the page has stopped changing: how fast it loads is not what is compared.
// A message that shows for two seconds is read on its own, then waited out.
const words = async p => { let last = ''; for (let i = 0; i < 20; i++) { const now = await look(p); if (now === last) return now; last = now; await p.waitForTimeout(500); } return last; };
const flows = {
  'index.html': async p => { await p.waitForFunction(() => typeof _snap !== 'undefined' && !!_snap, null, { timeout: 25000 }).catch(async e => { console.log(p.url(), (await words(p)).slice(0, 300)); throw e; }); const w = [await words(p)]; await p.evaluate(() => { ui.currentWho = 'ana'; placeAct('thu4', 6, 'hi-waimea'); return saveBin(); }); w.push(await p.textContent('#toastContainer')); await p.waitForFunction(() => !document.getElementById('toastContainer').children.length); await p.evaluate(() => { openTripSettings(); }); w.push(await words(p)); return w; },
  'lists.html': async p => { await p.waitForTimeout(1200); return [await words(p)]; },
  'home.html': async p => { await p.waitForTimeout(700); return [await words(p)]; },
  'profile.html': async p => { await p.waitForTimeout(900); return [await words(p)]; },
  'join.html': async p => { await p.waitForTimeout(700); return [await words(p)]; },
  'nicole_map.html': async p => { await p.waitForTimeout(700); return [await words(p)]; },
};
section(`Switch off (${engine})`);
await Promise.all(Object.entries(flows).map(async ([name, f]) => {
  const steps = async p => { await p.goto(`${BASE}/${name}`); await p.waitForTimeout(400); return f(p); };
  const [live, mine] = await Promise.all([run('/shots/live', steps), run('/site', steps)]);
  ok(asks(live.log) === asks(mine.log), `${name}: the same requests`, [live.log.map(x => x.slice(0, 120)), mine.log.map(x => x.slice(0, 120))]);
  ok(JSON.stringify(live.out) === JSON.stringify(mine.out) && live.out[0].length > 40, `${name}: the same words`, live.out.map((x, i) => { const y = mine.out[i]; let k = 0; while (k < x.length && x[k] === y[k]) k++; return x === y ? 'same' : [x, y].map(t => t.slice(Math.max(0, k - 40), k + 120)); }));
  ok(JSON.stringify(live.store) === JSON.stringify(mine.store), `${name}: the same things kept on the phone`, Object.keys({ ...live.store, ...mine.store }).filter(k => live.store[k] !== mine.store[k]));
  ok(live.errors.length === mine.errors.length, `${name}: no new errors`, mine.errors);
  if (name === 'index.html') ok(mine.log.some(l => l.startsWith('PUT')) && mine.log.some(l => l.startsWith('body') && l.includes('hi-waimea')), 'and a save really was compared');
}));
await b.close(); done();
