// Joining, signing in, the trips page and invites, on a phone-size screen.
import { launch, phone, ok, section, done, seed, BASE, settle, engine } from './ui-lib.mjs';
const b = await launch(), { first, ben: benToken } = seed(), shot = (p, n) => p.screenshot({ path: `/shots/${engine}-${n}.png`, fullPage: false });
const uniq = Math.random().toString(36).slice(2, 7), mail = n => `${n}-${uniq}@example.com`;

section(`First link (${engine})`);
const ana = await phone(b), p = ana.page;
await p.goto(`${BASE}/index.html`); await p.waitForURL('**/account.html*'); ok(true, 'the planner asks a stranger to sign in');
await p.waitForSelector('#email'); await shot(p, '1-sign-in');
await p.goto(`${BASE}/account.html#invite=${first}`); await p.reload(); await p.waitForSelector('text=Hi, Ana!'); await shot(p, '2-join');
await p.fill('#email', mail('ana')); await p.fill('#password', 'short'); await p.click('text=Join the trip'); await settle(p); ok(p.url().includes('account.html'), 'a short password is not taken');
await p.route('**/auth/v1/signup*', r => r.fulfill({ json: { id: '00000000-0000-4000-8000-000000000000', email: 'x@example.com', aud: 'authenticated', role: 'authenticated', confirmation_sent_at: new Date().toISOString(), identities: [] } }));
await p.fill('#password', 'correct horse'); await p.click('text=Join the trip'); await p.waitForSelector('text=Confirm email'); ok(p.url().includes('account.html'), 'says so when the project still wants emails confirmed'); await p.unroute('**/auth/v1/signup*');
await p.fill('#password', 'correct horse'); await p.click('text=Join the trip');
await p.waitForURL('**/index.html'); await p.waitForSelector('.cc-card, .cc-col'); await settle(p, 1500);
ok(!(await p.isVisible('#loginGate')), 'the planner knows who Ana is'); ok(!p.url().includes(first), 'the link is not left in the address');
ok((await p.textContent('body')).includes('Pier'), 'her plan is there'); await shot(p, '3-planner');

section('Trips page');
await p.goto(`${BASE}/trips.html`); await p.waitForSelector('.trip'); await settle(p); ok((await p.locator('.trip').count()) === 1, 'only the trip she joined'); await shot(p, '4-trips');
await p.evaluate(() => BeachAccounts.rpc('save_member', { p_trip: BeachAccounts.trips()[0].id, p_key: 'dot', p_set: { name: 'Dot' } }));
await p.click('text=People and invites'); await p.waitForSelector('.person'); await settle(p); await shot(p, '5-people');
const row = p.locator('.person', { hasText: 'Dot' }).first(); await row.locator('text=Get link').click(); await row.locator('.link input').waitFor(); await row.scrollIntoViewIfNeeded(); await shot(p, '6-link');
const dotLink = await row.locator('.link input').inputValue(); ok(/account\.html#invite=[0-9a-f]{40}$/.test(dotLink), 'a personal link', dotLink);
const ben1 = p.locator('.person', { hasText: 'Ben' }).first(); await ben1.locator('text=Get link').click(); await p.waitForSelector('text=Private lists are waiting'); ok(true, 'but not for someone whose private lists are waiting');
const benLink = `${BASE}/account.html#invite=${benToken}`;
await p.click('summary:has-text("One link for several")'); await p.locator('select[aria-label^="What people with"]').selectOption('read_only'); await p.locator('details[open] button:has-text("Make the link")').click();
const g = p.locator('details:has(summary:has-text("One link for several")) .link input'); await g.waitFor(); const groupLink = await g.inputValue();
await p.click('summary:has-text("Share the plan")'); await p.locator('details:has(summary:has-text("Share the plan")) button:has-text("Make the link")').click();
const gl = p.locator('details:has(summary:has-text("Share the plan")) .link input'); await gl.waitFor(); const planLink = await gl.inputValue();

section('Someone else joins');
const ben = await phone(b), q = ben.page; await q.goto(benLink); await q.waitForSelector('text=Hi, Ben!');
await q.fill('#email', mail('ben')); await q.fill('#password', 'correct horse'); await q.click('text=Join the trip'); await q.waitForURL('**/index.html'); await settle(q, 1500);
ok((await q.evaluate(() => TripKeys.get('who'))) === 'ben', 'Ben is Ben');
await q.goto(`${BASE}/lists.html`); await settle(q, 1500); const lists = await q.evaluate(() => document.getElementById('privateItems').textContent + document.getElementById('personalItems').textContent); ok(lists.includes('Same id, other person') && !lists.includes('Swimsuits'), 'with his own private lists, not Ana\'s');
await q.goto(benLink); await q.reload(); await q.waitForSelector('text=Join as Ben'); await q.click('text=Join as Ben'); await q.waitForURL('**/index.html'); ok(true, 'opening his link again just opens the trip');
// Eve's phone is trying it out while it is still off for everyone else.
const eve = await phone(b, { on: false }), e = eve.page; await e.goto(benLink.replace('#', '?accounts=try#')); await e.waitForSelector('text=already been used'); ok(true, 'his link does not work for anyone else');
await e.goto(groupLink); await e.reload(); await e.waitForSelector('text=You’re invited'); await shot(e, '7-group'); await e.fill('#name1', 'Eve'); await e.fill('#email', mail('eve')); await e.fill('#password', 'correct horse'); await e.click('text=Join the trip'); await e.waitForURL('**/index.html'); await settle(e, 1500);
ok(await e.evaluate(() => document.documentElement.classList.contains('bp-look')), 'Eve can only look');
ok(!(await e.content()).includes('0000#'), 'and has no door code');
ok(await e.evaluate(() => ['.bar-add', '.ac-star', '.cv-add', '#fab'].every(q => [...document.querySelectorAll(q)].every(x => getComputedStyle(x).display === 'none')) && document.querySelectorAll('.ac-star').length > 0 && !!document.querySelector('.bar-add')), 'no stars to tap, and nothing that adds a plan');
if (await e.locator('.fold-stay').isVisible()) await e.click('.fold-stay');
ok(await e.evaluate(() => { const see = f => { const x = document.querySelector(`#condoStays [id$="_${f}"]`); return !!x && x.offsetParent !== null; }; return see('address') && !see('doorCode') && !see('wifi') && !see('wifiPw'); }), 'or empty boxes where it would be'); await shot(e, '8-read-only');

section('Signing out and back in');
await q.goto(`${BASE}/account.html`); await q.waitForSelector('text=Sign out'); await shot(q, '9-account'); await q.click('text=Sign out'); await q.waitForSelector('#email');
ok(await q.evaluate(() => !localStorage.getItem('beachplz_trips') && !localStorage.getItem('bp-auth')), 'nothing of his is left on the phone');
await q.fill('#email', mail('ben')); await q.fill('#password', 'wrong password'); await q.click('button:has-text("Sign in")'); await q.waitForSelector('text=don’t match'); ok(true, 'a wrong password is explained');
await q.fill('#password', 'correct horse'); await q.click('button:has-text("Sign in")'); await q.waitForURL('**/trips.html'); ok(true, 'the right one works');
await q.goto(`${BASE}/lists.html?accounts=x`); await settle(q, 800); ok(q.url().includes('lists.html'), 'other pages open once signed in');

section('Plan link');
const guest = await phone(b); await guest.page.goto(planLink); await guest.page.waitForSelector('.stop'); await shot(guest.page, '10-plan');
const seen = await guest.page.textContent('body'); ok(seen.includes('Luau') && !seen.includes('0000#') && !seen.includes('Example Way'), 'shows the plan and nothing private', seen.slice(0, 300));
await guest.page.goto(planLink.slice(0, -4) + 'beef'); await guest.page.reload(); await guest.page.waitForSelector('text=expired'); ok(true, 'a wrong link shows nothing');

for (const [n, x] of Object.entries({ ana, ben, eve, guest })) { ok(!x.errors.length, `no script errors for ${n}`, x.errors); ok(!x.old.length, `nothing asked of the old server for ${n}`, x.old); }
await b.close(); done();
