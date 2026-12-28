// The person who runs everything, new passwords, and what happens on a phone
// when somebody's role changes, they are taken off, or their session ends.
import { launch, phone, ok, section, done, seed, BASE, settle, engine } from './ui-lib.mjs';
const b = await launch(), { first, ben: benLink } = seed(), uniq = Math.random().toString(36).slice(2, 7), mail = n => `${n}-${uniq}@example.com`;
const ready = p => p.waitForFunction(() => typeof _snap !== 'undefined' && !!_snap);
async function join(link, who, name) { const x = await phone(b); await x.page.goto(link); await x.page.waitForSelector('#email'); if (name) await x.page.fill('#name1', name); await x.page.fill('#email', mail(who)); await x.page.fill('#password', 'correct horse'); await x.page.click('text=Join the trip'); await x.page.waitForURL('**/index.html'); await ready(x.page); return x; }
async function signIn(email, pw = 'correct horse') { const x = await phone(b); await x.page.goto(`${BASE}/account.html`); await x.page.fill('#email', email); await x.page.fill('#password', pw); await x.page.click('button:has-text("Sign in")'); return x; }
const A = await join(`${BASE}/account.html#invite=${first}`, 'ana'), a = A.page;
const rpc = (p, n, args) => p.evaluate(([n, args]) => BeachAccounts.rpc(n, Object.assign({ p_trip: BeachAccounts.trips()[0].id }, args)), [n, args]);
const B = await join(`${BASE}/account.html#invite=${benLink}`, 'ben'), c = B.page;

section(`System Admin (${engine})`);
const S = await signIn('boss@example.com'), s = S.page; await s.waitForURL('**/trips.html'); await s.waitForSelector('#admin summary');
ok((await s.locator('.trip').count()) >= 8, 'sees every trip'); await s.click('#admin summary'); await s.screenshot({ path: `/shots/${engine}-11-admin.png` });
const row = s.locator('#admin .person', { hasText: mail('ben') }); await row.locator('text=New password link').click(); await row.locator('.link input').waitFor(); const reset = await row.locator('.link input').inputValue();
await a.goto(`${BASE}/trips.html`); await a.waitForSelector('.trip'); await settle(a); ok(!(await a.isVisible('#admin')), 'a Trip Admin has no accounts list'); ok((await a.locator('.trip').count()) === 1, 'and only sees their own trip');

section('A new password');
const R = await phone(b), r = R.page; await r.goto(reset); await r.waitForSelector('#password'); ok((await r.textContent('#card')).includes(mail('ben')), 'the link says whose it is'); await r.screenshot({ path: `/shots/${engine}-12-new-password.png` });
await r.fill('#password', 'battery staple'); await r.click('text=Save and sign in'); await r.waitForURL('**/trips.html'); ok(true, 'signs them in');
await r.goto(`${BASE}/account.html`); await r.waitForSelector('text=Sign out'); const again = await phone(b); await again.page.goto(reset); await again.page.waitForSelector('text=already used'); ok(true, 'the link works once');
const old = await signIn(mail('ben')); await old.page.waitForSelector('text=don’t match'); ok(true, 'the old password is gone');
await c.evaluate(async () => { const k = 'bp-auth', x = JSON.parse(localStorage.getItem(k)); x.expires_at = 1; localStorage.setItem(k, JSON.stringify(x)); }); await c.goto(`${BASE}/index.html`); await c.waitForURL('**/account.html*'); ok(true, 'his other phone has to sign in again');
await c.fill('#email', mail('ben')); await c.fill('#password', 'battery staple'); await c.click('button:has-text("Sign in")'); await c.waitForURL('**/index.html'); await ready(c); ok(true, 'and lands back on the page it wanted');

section('Roles change while a page is open');
await rpc(a, 'save_member', { p_key: 'ben', p_set: { role: 'read_only' } });
await c.evaluate(() => { placeAct('wed3', 4, 'hi-haleiwa'); return saveBin(); }); await settle(c, 700);
ok((await c.textContent('#bpNotice')).includes('look at this trip'), 'a change he can no longer make is explained');
await c.evaluate(() => loadBin()); await settle(c, 500); ok(await c.evaluate(() => !BeachStops.read(state.placed).some(x => x.actId === 'hi-haleiwa')), 'and goes back to what is saved'); ok(await c.evaluate(() => document.documentElement.classList.contains('bp-look')), 'the page turns into the look-only one');
await rpc(a, 'save_member', { p_key: 'ben', p_set: { role: 'crew' } }); await c.evaluate(() => loadBin()); await settle(c, 500); ok(await c.evaluate(() => !document.documentElement.classList.contains('bp-look')), 'and back');

section('Taken off the trip');
await a.click('text=People and invites'); const ben = a.locator('.person', { hasText: 'Ben' }).first(); await ben.locator('button.danger').click({ timeout: 3000 }).catch(async () => { await ben.locator('summary, button').first().click(); await ben.locator('button.danger').click(); }); await settle(a, 700);
await c.evaluate(() => { placeAct('wed3', 4, 'hi-haleiwa'); return saveBin(); }).catch(() => {}); await c.waitForURL('**/trips.html'); await settle(c); ok((await c.textContent('body')).length > 0 && (await c.locator('.trip').count()) === 0, 'he is told, and the trip is gone from his phone');
ok(await c.evaluate(() => !(localStorage.getItem('beachplz_trips') || '').includes('Example')), 'with nothing of it left in the trip list');

section('Changing your own password, and a new trip');
await a.goto(`${BASE}/account.html`); await a.waitForSelector('text=Change my password'); await a.click('summary'); await a.fill('#password', 'another good one'); await a.click('button:has-text("Save")'); await a.waitForSelector('text=Your password is changed'); ok(true, 'changed');
await a.goto(`${BASE}/trips.html`); await a.waitForSelector('#newBtn'); await a.click('#newBtn'); await a.fill('#nName', 'Reunion <b>'); await a.fill('#nStart', '2027-07-01'); await a.fill('#nEnd', '2027-07-04'); await a.fill('#nCrew', 'Ben, Gil'); await a.locator('#newCard button[type=submit], #newCard button').last().click(); await a.waitForURL('**/index.html'); await ready(a);
ok(await a.evaluate(() => DAYS.length === 4 && state.people.length === 3), 'a new trip opens in the planner', await a.evaluate(() => [DAYS.length, state.people]));
await a.goto(`${BASE}/trips.html`); await a.waitForSelector('.trip'); await settle(a); ok((await a.locator('.trip').count()) === 2, 'and is in the hub'); await a.screenshot({ path: `/shots/${engine}-13-two-trips.png` });

section('Trying it on one phone, then going back');
{ const T = await phone(b, { on: false }), t = T.page; await t.goto(`${BASE}/account.html`);
  const mine = [{ id: 'old-1', name: 'Old one', dataPath: 'old-1.json', startDate: '2026-01-01', endDate: '2026-01-02', days: [], crew: ['Ana'] }];
  await t.evaluate(m => { localStorage.setItem('beachplz_offered', '["trip-1798244629237"]'); localStorage.setItem('beachplz_trips', JSON.stringify(m)); localStorage.setItem('beachplz_activeTrip', 'old-1'); localStorage.setItem('bp_unsent:planner:old-1.json', 'waiting'); }, mine);
  const kept = () => t.evaluate(() => [localStorage.getItem('beachplz_trips'), localStorage.getItem('beachplz_activeTrip'), localStorage.getItem('bp_unsent:planner:old-1.json')]), before = JSON.stringify(await kept());
  await t.goto(`${BASE}/index.html?accounts=try`); await t.waitForSelector('#email'); await t.fill('#email', mail('ana')); await t.fill('#password', 'another good one'); await t.click('button:has-text("Sign in")'); await t.waitForURL('**/index.html'); await ready(t);
  ok(await t.evaluate(() => !localStorage.getItem('bp_unsent:planner:old-1.json') && _activeTrip.name !== 'Old one'), 'the account\'s trips, and nothing waiting for the old storage goes to the new');
  await t.goto(`${BASE}/account.html`); await t.click('text=Sign out'); await t.waitForSelector('#email'); await t.goto(`${BASE}/plan.html?accounts=stop`); await t.goto(`${BASE}/account.html?accounts=stop`); await settle(t, 300);
  ok(JSON.stringify(await kept()) === before && await t.evaluate(() => !localStorage.getItem('bp_acct_on')), 'going back finds the phone as it was, even after signing out', await kept()); }

for (const [n, x] of Object.entries({ ana: A, ben: B, boss: S, reset: R })) { ok(!x.errors.length, `no script errors for ${n}`, x.errors); ok(!x.old.length, `nothing asked of the old server for ${n}`, x.old); }
await b.close(); done();
