// The look around after a first sign-in: who gets what, once, and nothing when
// accounts are off.
import { launch, phone, ok, section, done, seed, BASE, settle, engine } from './ui-lib.mjs';
const b = await launch(), { first } = seed(), shot = (p, n) => p.screenshot({ path: `/shots/${engine}-tour-${n}.png` });
const uniq = Math.random().toString(36).slice(2, 7), mail = n => `${n}-${uniq}@example.com`;
const open = p => p.locator('dialog.tour');
const title = async p => (await open(p).count()) ? (await p.locator('.tour-title').textContent()) : '';
const tours = p => p.evaluate(() => BeachAccounts.rpc('my_account').then(x => x.tours.join(' ')));
// The card and the lit part are on the screen, don't cover each other, and the lit part is where the button is.
const fits = (p, sel) => p.evaluate(sel => {
  const r = q => { const x = document.querySelector(q).getBoundingClientRect(); return { l: x.left, t: x.top, r: x.right, b: x.bottom }; }, c = r('.tour-card'), h = r('.tour-hole');
  const on = [...document.querySelectorAll(sel)].find(e => e.getClientRects().length).getBoundingClientRect(), x = on.left + on.width / 2, y = on.top + Math.min(on.height / 2, 20);
  return { inside: [c, h].every(q => q.l >= 0 && q.t >= 0 && q.r <= innerWidth && q.b <= innerHeight), apart: h.b <= c.t || h.t >= c.b, lit: x > h.l && x < h.r && y > h.t && y < h.b, c, h };
}, sel);
const good = async (p, sel, name) => { const f = await fits(p, sel); ok(f.inside && f.apart && f.lit, name, f); };
const next = async (p, text) => { await p.locator('.tour-next', { hasText: text }).click(); await settle(p, 350); };
async function join(who, link, name) {
  await who.page.goto(link); await who.page.reload(); await who.page.waitForSelector('#email');
  if (name) await who.page.fill('#name1', name);
  await who.page.fill('#email', mail((name || 'ana').replace(/\W/g, ''))); await who.page.fill('#password', 'correct horse'); await who.page.click('text=Join the trip'); await who.page.waitForURL('**/index.html');
}

section(`Someone who runs the trip (${engine})`);
const ana = await phone(b, { tour: true }), p = ana.page;
await join(ana, `${BASE}/account.html#invite=${first}`);
await open(p).waitFor(); await settle(p); ok((await title(p)) === 'Hi Ana!', 'a hello by name', await title(p)); await shot(p, 'admin-0');
ok((await p.textContent('.tour-text')).includes('four quick stops'), 'and how long it is');
ok(await p.evaluate(() => beachBusy()), 'a new version waits until it is over');
await p.mouse.click(8, 8); ok((await open(p).count()) === 1, 'a tap beside it does nothing');
await next(p, 'Show me around'); ok((await title(p)) === 'Here’s the plan', 'the plan'); await good(p, '.cv-bar', 'the plan is lit'); ok(await p.evaluate(() => document.querySelector('.tour-hole').getBoundingClientRect().bottom <= document.querySelector('.bar').getBoundingClientRect().top), 'and not the bar under it'); await shot(p, 'admin-1');
await next(p, 'Next'); await good(p, '.bar-add', 'Add plan is lit'); await shot(p, 'admin-2');
await p.evaluate(() => renderAll()); await settle(p, 400); await good(p, '.bar-add', 'still, when the page is drawn again under it');
await next(p, 'Next'); ok((await title(p)) === 'Invite your crew', 'inviting people'); await good(p, '.hdr [data-tap="showTripsHome"]', 'Trips is lit'); await shot(p, 'admin-3');
ok((await p.getAttribute('.tour-dots', 'aria-label')) === 'Stop 3 of 4', 'says how far along it is');
await next(p, 'Next'); await good(p, '.bar-lists', 'Lists is lit'); ok(!(await p.isVisible('.tour-skip')), 'nothing left to skip'); await shot(p, 'admin-4');
await next(p, 'Got it'); ok((await open(p).count()) === 0, 'over'); await settle(p); ok((await tours(p)) === 'basics invite', 'the account remembers', await tours(p));
await p.reload(); await settle(p, 2500); ok((await open(p).count()) === 0, 'not shown twice');
await p.evaluate(() => localStorage.removeItem('bp_tour')); await p.reload(); await settle(p, 2500); ok((await open(p).count()) === 0, 'nor on a new phone');
await p.goto(`${BASE}/trips.html`); await p.click('text=Show me around', { timeout: 8000 }).catch(async x => { await shot(p, 'stuck'); console.log(p.url(), (await p.textContent('body')).slice(0, 300)); throw x; }); await open(p).waitFor(); ok((await title(p)) === 'Here’s the plan' && !p.url().includes('#'), 'My trips shows it again, without the hello', p.url());
await p.keyboard.press('Escape'); await settle(p); ok((await open(p).count()) === 0, 'Escape closes it');

section('Crew and Read Only');
const links = await p.evaluate(async () => { const t = BeachAccounts.trips()[0].id, f = r => BeachAccounts.rpc('create_invite', { p_trip: t, p_role: r }).then(i => i.token); return { crew: await f('crew'), look: await f('read_only') }; });
const fay = await phone(b, { tour: true }), q = fay.page; await join(fay, `${BASE}/account.html#invite=${links.crew}`, 'Fay <b>');
await open(q).waitFor(); await settle(q); ok((await title(q)) === 'Hi Fay <b>, you’re in!', 'a name is only ever words', await title(q)); await shot(q, 'crew-0');
ok((await q.textContent('.tour-text')).includes('three quick stops'), 'three stops for Crew');
await next(q, 'Show me around'); await next(q, 'Next'); await shot(q, 'crew-2'); await next(q, 'Next'); ok((await title(q)).startsWith('Lists'), 'no inviting for Crew', await title(q)); await shot(q, 'crew-3');
await q.route('**/rpc/mark_tour', r => r.abort()); await next(q, 'Got it'); await settle(q); ok((await tours(q)) === '', 'finished with no signal');
await q.unroute('**/rpc/mark_tour'); await q.reload(); await settle(q, 2500); ok((await open(q).count()) === 0 && (await tours(q)) === 'basics', 'the account is told later, and it isn’t shown again', await tours(q));
await q.evaluate(async () => { const d = new Date(Date.now() + 864e5 * 9).toISOString().slice(0, 10), t = await BeachAccounts.rpc('create_trip', { p: { name: 'Fay’s own trip', start_date: d, end_date: d, crew: [] } }); await BeachAccounts.refreshTrips(); BeachAccounts.openTrip(t.slug); });
await open(q).waitFor(); await settle(q); ok((await title(q)) === 'Invite your crew' && (await q.isHidden('.tour-dots')), 'her own first trip brings only the inviting stop', await title(q)); await good(q, '.hdr [data-tap="showTripsHome"]', 'and it points at Trips'); await shot(q, 'own-trip');
await next(q, 'Got it'); await settle(q); ok((await tours(q)) === 'basics invite', 'once');

const gil = await phone(b, { tour: true }), e = gil.page; await join(gil, `${BASE}/account.html#invite=${links.look}`, 'Gil');
await open(e).waitFor(); await settle(e); await next(e, 'Show me around'); await next(e, 'Next'); ok((await title(e)) === 'See it on a map', 'the map for Read Only', await title(e)); await good(e, '.ideas-below-hdr .map-btn', 'Map is lit'); await shot(e, 'look-2');
await e.locator('.tour-skip').click(); await settle(e); ok((await open(e).count()) === 0 && (await tours(e)) === 'basics', 'skipping counts as seen', await tours(e)); ok((await e.evaluate(() => scrollY)) === 0, 'and leaves the page at the top');

section('A new trip, and a phone that saw it before accounts');
const jo = await phone(b, { tour: true }), j = jo.page;
await j.addInitScript(() => { if (!localStorage.getItem('bp_was')) { localStorage.setItem('bp_was', '1'); localStorage.setItem('bp_tour', JSON.stringify({ who: 'phone', seen: ['basics'], owed: [] })); } });
await join(jo, `${BASE}/account.html#invite=${links.crew}`, 'Jo'); await settle(j, 2500);
ok((await open(j).count()) === 0 && (await tours(j)) === 'basics', 'seen on this phone before its first sign-in: not again, and the account is told', await tours(j));
await j.goto(`${BASE}/trips.html`); await j.click('#newBtn'); await open(j).waitFor(); await settle(j);
for (const [q2, name] of [['#nStart', 'When are you going?'], ['#nPlace', 'Name the town'], ['#nCrew', 'Who’s coming?']]) { ok((await title(j)) === name, name, await title(j)); await good(j, q2, `${name} is lit`); await shot(j, `form-${q2.slice(2)}`); await j.locator('.tour-next').click(); await settle(j, 350); }
ok((await open(j).count()) === 0 && (await j.evaluate(() => document.activeElement.id)) === 'nName', 'then the name is ready to type');
await j.click('#newBtn'); await j.click('#newBtn'); await settle(j); ok((await open(j).count()) === 0, 'once');
await j.goto(`${BASE}/index.html`); await settle(j, 2500);
await j.evaluate(async () => { const d = new Date(Date.now() + 864e5 * 9).toISOString().slice(0, 10), t = await BeachAccounts.rpc('create_trip', { p: { name: 'Fall getaway', start_date: d, end_date: d, location: 'Harbor Town, MA', crew: [] } }); await BeachAccounts.refreshTrips(); BeachAccounts.openTrip(t.slug); });
await open(j).waitFor(); await next(j, 'Got it'); await settle(j); ok((await tours(j)).split(' ').sort().join(' ') === 'basics invite start', 'and the account has all of it', await tours(j));

section('When not to');
const over = await phone(b, { tour: true }), o = over.page; await join(over, `${BASE}/account.html#invite=${links.crew}`, 'Hal'); await open(o).waitFor();
await o.evaluate(() => { const t = BeachAccounts.trips(); t.forEach(x => { x.end_date = '2020-01-02'; }); BeachAccounts.tripHere = () => t[0]; }); await o.keyboard.press('Escape');
const late = await o.evaluate(async () => { localStorage.removeItem('bp_tour'); await BeachTour.loaded(true); return BeachTour.isOpen(); }); ok(!late, 'not on a trip that is over');
const off = await phone(b, { tour: true, on: false }), f = off.page; await f.goto(`${BASE}/index.html#tour`); await settle(f, 2500); ok((await open(f).count()) === 0 && (await f.evaluate(() => localStorage.getItem('bp_tour'))) === null, 'nothing at all with accounts off');

section('Sizes');
for (const [name, size] of [['small phone', { width: 320, height: 548 }], ['on its side', { width: 844, height: 340 }], ['wide', { width: 1280, height: 800 }]]) {
  await p.setViewportSize(size); await p.goto('about:blank'); await p.goto(`${BASE}/index.html#tour`);   // a hash alone would not load it again
  await open(p).waitFor(); await settle(p);
  for (let i = 0; i < 4; i++) {
    const f = await p.evaluate(() => { const r = q => document.querySelector(q).getBoundingClientRect(), c = r('.tour-card'), h = r('.tour-hole'); return { ok: c.top >= 0 && c.bottom <= innerHeight && c.left >= 0 && c.right <= innerWidth && !document.querySelector('.tour-hole').hidden && h.width > 20 && (h.bottom <= c.top || h.top >= c.bottom || h.right <= c.left || h.left >= c.right), c: [c.top, c.bottom], h: [h.top, h.bottom], t: document.querySelector('.tour-title').textContent }; });
    ok(f.ok, `${name}, stop ${i + 1} fits`, f); if (engine === 'chromium' || name === 'small phone') await shot(p, `${name.replace(/ /g, '-')}-${i + 1}`);
    await p.evaluate(() => document.querySelector('.tour-next').click()); await settle(p, 350);   // by hand: Safari's engine draws the wide page too slowly here to wait for a still one
  }
}
for (const [n, x] of Object.entries({ ana, fay, gil, jo, over })) { ok(!x.errors.length, `no script errors for ${n}`, x.errors); ok(!x.old.length, `nothing asked of the old server for ${n}`, x.old); }
await b.close(); done();
