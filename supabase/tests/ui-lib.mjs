import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire('/pw/node_modules/');
export const { chromium, webkit, devices } = require('playwright');
export const BASE = 'http://127.0.0.1:54321';
// Each test, in each engine, has a copy of the trip to itself (seed.mjs).
export const seed = () => { const s = JSON.parse(readFileSync('/shots/seed.json', 'utf8')), n = Number(process.env.COPY || 0); return { first: s.first[n], ben: s.ben[n] }; };
let passed = 0; const failed = [];
export const ok = (c, n, d) => { if (c) passed++; else { failed.push(n); console.log('  ✗ ' + n + (d === undefined ? '' : '  → ' + JSON.stringify(d).slice(0, 500))); } };
export const section = t => console.log(t);
export const done = () => { console.log(`${passed} passed, ${failed.length} failed`); process.exit(failed.length ? 1 : 0); };
export const engine = process.env.ENGINE === 'webkit' || process.argv.includes('webkit') ? 'webkit' : 'chromium';
export async function launch() { return (engine === 'webkit' ? webkit : chromium).launch(); }
// A phone of its own. Accounts are on, only the local stack is reachable, and
// anything the page complains about is kept.
// The look around a first sign-in gets would sit on top of everything else, so
// it is left out unless a test is about it.
export async function phone(browser, { on = true, tour = false, ...opt } = {}) {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], defaultBrowserType: undefined, timezoneId: 'Pacific/Honolulu', serviceWorkers: 'block', ...opt });   // sw.js would fetch the real switch past the one below
  const state = { errors: [], old: [] };
  await ctx.route('**/*', r => {
    const u = r.request().url();
    if (u.startsWith(BASE + '/assets/accounts-config.js')) return r.fulfill({ contentType: 'text/javascript', body: `window.BEACH_ACCOUNTS={on:${on},url:'${BASE}',key:'sb_publishable_local'}` });
    if (!tour && u.startsWith(BASE + '/assets/tour.js')) return r.fulfill({ contentType: 'text/javascript', body: 'window.BeachTour={loaded(){},isOpen:()=>false}' });
    if (u.startsWith(BASE)) return r.continue();
    if (/beach-plz-proxy/.test(u)) state.old.push(`${r.request().method()} ${u}`);
    return r.abort();
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => state.errors.push(String(e)));
  page.on('dialog', d => d.accept());
  return { ctx, page, ...state };
}
export const settle = (page, ms = 600) => page.waitForTimeout(ms);
