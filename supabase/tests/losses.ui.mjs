// Every way the deep review found to lose, double or revive something, and the
// markup somebody could have hidden in a plan. Each was real once.
import { launch, phone, ok, section, done, seed, BASE, settle, engine } from './ui-lib.mjs';
const b = await launch(), { first, ben: benLink } = seed(), uniq = Math.random().toString(36).slice(2, 7);
const ready = p => p.waitForFunction(() => typeof _snap !== 'undefined' && !!_snap);
async function join(token, who) { const x = await phone(b); await x.page.goto(`${BASE}/account.html#invite=${token}`); await x.page.waitForSelector('#email'); await x.page.fill('#email', `${who}-l${uniq}@example.com`); await x.page.fill('#password', 'correct horse'); await x.page.click('text=Join the trip'); await x.page.waitForURL('**/index.html'); await ready(x.page); return x; }
const A = await join(first, 'ana'), a = A.page, B = await join(benLink, 'ben'), c = B.page;
const saved = p => p.waitForFunction(() => !_unsaved && !_savePromise), sync = async p => { await p.evaluate(() => loadBin()); await saved(p); };
const truth = () => a.evaluate(() => BeachAccounts.rpc('trip_snapshot', { p_trip: BeachAccounts.trips()[0].id }));
const send = (p, ops) => p.evaluate(ops => BeachAccounts.rpc('apply_changes', { p_trip: BeachAccounts.trips()[0].id, p_ops: ops }).then(r => r.results), ops);
const shows = (p, day) => p.evaluate(day => BeachStops.read(state.placed).filter(x => !day || x.day === day).map(x => `${x.actId}@${x.slot}`).sort().join(' '), day);
const stop = (id, act, day, start, len = 60, more = {}) => ({ t: 'stop', id, set: { day, start_min: start, length_min: len, act_id: act, title: act, ...more }, people_add: ['ana'] });

section(`Markup in a plan (${engine})`);
await send(c, [stop('x1', 'hi-pcc', '2027-03-06', 1200, 30, { override: { cost: '1" autofocus onfocus="window.HACKED=1" x="', name: 'A" onmouseover="window.HACKED=1' } })]); await sync(a);
await a.evaluate(() => { const s = BeachStops.read(state.placed).find(x => x.actId === 'hi-pcc' && x.day === 'sat6'); openDetailModal(s.day, s.slot, state.placed[s.day][s.slot], getAct(s.actId)); openEditMode(s.day, s.slot); }).catch(() => {}); await settle(a, 400);
ok(await a.evaluate(() => !window.HACKED && !!document.getElementById('editCost') && !document.getElementById('editCost').hasAttribute('onfocus') && document.getElementById('editCost').value === '0'), 'a value cannot turn into code when somebody opens it to edit', await a.evaluate(() => (document.getElementById('editCost') || {}).outerHTML)); await a.evaluate(() => closeDetailModal());
await send(c, [{ t: 'stop', id: 'x1', del: true }]);

section('The house card');
await a.evaluate(() => { saveCondoField('stayCount', 2); saveCondoField('address_2', '3 Example Way'); saveCondoField('doorCode_2', 'a<b&"c'); }); await a.waitForTimeout(700); await saved(a); await sync(c);
ok(await c.evaluate(() => state.condoInfo.doorCode_2) === 'a<b&"c' && (await truth()).stay_secrets.find(s => s.id === '2').door_code === 'a<b&"c', 'a door code is kept exactly as typed');
await a.evaluate(() => saveCondoField('doorCode_2', '')); await a.waitForTimeout(700); await saved(a); await sync(c); await c.evaluate(() => { state.dayNotes.tue2 = 'hi'; return saveBin(); }); await saved(c);
ok((await truth()).stay_secrets.find(s => s.id === '2').door_code === '' && await c.evaluate(() => state.condoInfo.doorCode_2) === '', 'a code that was cleared stays cleared');
await sync(a); await a.evaluate(() => { const i = 1; (window.removeStay || window.dropStay)(i); }).catch(async () => { await a.locator('[data-drop-stay="1"]').first().click(); }); await a.waitForTimeout(700); await saved(a); await sync(c); await c.evaluate(() => { state.dayNotes.tue2 = 'hi again'; return saveBin(); }); await saved(c);
{ const s = await truth(); ok(!s.stays.some(x => x.id === '2') && !s.stay_secrets.some(x => x.id === '2') && await c.evaluate(() => stayCount()) === 1, 'a house that was removed stays removed', [s.stays, await c.evaluate(() => stayCount())]); }

section('The map pin and an idea set aside twice');
await sync(a); await a.evaluate(() => { [['pinLat', 21.5], ['pinLng', -158.1]].forEach(([k, v]) => { state.condoInfo[k] = v; _pendingCondo.add(k); }); return saveBin(); }); await saved(a); await sync(c);
ok(await c.evaluate(() => state.condoInfo.pinLat === 21.5 && state.condoInfo.pinLng === -158.1), 'a pin somebody set is on the other phone', await c.evaluate(() => [state.condoInfo.pinLat, state.condoInfo.pinLng]));
await a.evaluate(() => { ['pinLat', 'pinLng'].forEach(k => { state.condoInfo[k] = ''; _pendingCondo.add(k); }); return saveBin(); }); await saved(a); await sync(c);
ok(!(await c.evaluate(() => state.condoInfo.pinLat)) && (await truth()).stays.find(x => x.id === '1').pin_lat === null, 'and gone from it when it is taken off');
await a.evaluate(() => { state.shelved['hi-pcc'] = { span: 3, who: 'ana', attendees: ['ana'], from: 'mon1', fromSlot: 2, meal: 'lunch', earlier: [{ span: 2, who: 'ben', attendees: ['ben'], from: 'tue2', fromSlot: 4 }] }; return saveBin(); }); await saved(a); await sync(c);
ok(await c.evaluate(() => { const s = shelfSetsIn(state.shelved, 'hi-pcc'); return s.length === 2 && s[0].meal === 'lunch' && s[1].who === 'ben'; }), 'both sets of an idea taken off two days arrive'); await a.evaluate(() => { delete state.shelved['hi-pcc']; return saveBin(); }); await saved(a);

section('Stars');
await sync(a); await sync(c);
await Promise.all([a.evaluate(() => { setStar('hi-luau', true); return saveBin(); }), c.evaluate(() => { setStar('hi-luau', true); setStar('hi-pcc', true); return saveBin(); })]); await saved(a); await saved(c); await sync(a); await sync(c);
ok(await a.evaluate(() => starredBy('hi-luau').join()) === 'ana,ben' && await c.evaluate(() => starredBy('hi-luau').join()) === 'ben,ana' && await a.evaluate(() => starredBy('hi-pcc').join()) === 'ben', 'two people star the same idea at once: both stars, on both phones', await a.evaluate(() => state.starred));
await Promise.all([a.evaluate(() => { setStar('hi-pcc', true); return saveBin(); }), c.evaluate(() => { setStar('hi-pcc', false); return saveBin(); })]); await saved(a); await saved(c); await sync(a); await sync(c);
ok(await a.evaluate(() => starredBy('hi-pcc').join()) === 'ana' && await c.evaluate(() => starredBy('hi-pcc').join()) === 'ana', 'one taken off while another goes on: each keeps their own', await c.evaluate(() => state.starred));

section('Two people, one time');
await send(a, [...(await truth()).stops.filter(s => s.day === '2027-03-04').map(s => ({ t: 'stop', id: s.id, del: true })), stop('t9', 'custom-t9', '2027-03-04', 540), stop('t10', 'custom-t10', '2027-03-04', 600), stop('t11', 'custom-t11', '2027-03-04', 660)]); await sync(a); await sync(c);
await a.evaluate(() => { state.customActs.push({ id: 'custom-a8', name: 'Ana early', e: '', type: 'custom', dur: 2, cost: 0, cl: [], n: '', isCustom: true }); placeAct('thu4', 0, 'custom-a8'); return saveBin(); }); await saved(a);
await c.evaluate(() => { state.customActs.push({ id: 'custom-b8', name: 'Ben early', e: '', type: 'custom', dur: 2, cost: 0, cl: [], n: '', isCustom: true }); placeAct('thu4', 0, 'custom-b8'); return saveBin(); }); await saved(c); await sync(a); await sync(c);
{ const s = await shows(a, 'thu4'); ok(s === await shows(c, 'thu4') && s.includes('custom-t9@2') && s.includes('custom-t10@4') && s.includes('custom-t11@6') && s.includes('custom-a8@0') && s.includes('custom-b8@8'), 'the rest of the day keeps its times, and the second one takes the next free time', s); }
await send(c, Array.from({ length: 16 }, (_, i) => stop('f' + i, 'custom-f' + i, '2027-03-03', 480 + i * 30, 60))); await sync(a); await settle(a, 300);
ok(/is full|Two plans/.test(await a.textContent('#bpNotice').catch(() => '')), 'and when plans can\'t all show, the page says so'); await a.click('#bpNotice button').catch(() => {});
await send(c, Array.from({ length: 16 }, (_, i) => ({ t: 'stop', id: 'f' + i, del: true })));

section('An answer that got lost');
await sync(a); await a.route('**/rpc/apply_changes', async r => { await r.fetch(); await r.abort(); }, { times: 1 });
await a.evaluate(() => { placeAct('fri5', 4, 'hi-haleiwa'); }); await settle(a, 700); await a.evaluate(() => { const s = BeachStops.read(state.placed).find(x => x.actId === 'hi-haleiwa' && x.day === 'fri5'); moveAct('fri5', s.slot, 'sun7', 8, 'hi-haleiwa'); return saveBin(); }); await saved(a); await sync(a);
{ const s = (await truth()).stops.filter(x => x.act_id === 'hi-haleiwa'); ok(s.length === 1 && s[0].day === '2027-03-07', 'added, answer lost, moved: one stop, where it was moved to', s); ok((await shows(a)).split(' ').filter(x => x.startsWith('hi-haleiwa')).length === 1, 'on the page as well'); }
await a.route('**/rpc/apply_changes', async r => { await r.fetch(); await r.abort(); }, { times: 1 });
await a.evaluate(() => { placeAct('fri5', 4, 'hi-waimea'); }); await settle(a, 700); await A.ctx.setOffline(true); await a.evaluate(() => { const s = BeachStops.read(state.placed).find(x => x.actId === 'hi-waimea' && x.day === 'fri5'); if (s) moveAct('fri5', s.slot, 'sun7', 14, 'hi-waimea'); }); await settle(a, 500); await A.ctx.setOffline(false); await a.waitForTimeout(1200); await a.reload(); await ready(a); await settle(a, 900); await saved(a);
{ const s = (await truth()).stops.filter(x => x.act_id === 'hi-waimea'); ok(s.length === 1 && s[0].day === '2027-03-07', 'and the same when the page was closed in between', s); }

section('Taking everything off');
await sync(a); await sync(c);
await A.ctx.setOffline(true); await a.evaluate(() => { BeachStops.read(state.placed).forEach(s => removeAct(s.day, s.slot, s.span, s.actId)); Object.entries(state.anytime).forEach(([id, e]) => removeAct(e.day, id, e.span, e.actId)); }); await settle(a, 400); await A.ctx.setOffline(false); await a.waitForTimeout(1200); await a.evaluate(() => saveBin()); await saved(a);
{ const s = (await truth()).stops; ok(!s.length, 'every stop removed with no signal is removed', s.map(x => x.act_id)); }
await sync(c); await c.evaluate(() => { state.dayNotes.mon1 = 'still here'; return saveBin(); }); await saved(c);
ok(!(await truth()).stops.length && !(await shows(c)) && !(await c.evaluate(() => Object.keys(state.anytime).length)), 'and another open phone neither keeps nor revives them', await shows(c));

section('One bad value');
await sync(a); await a.evaluate(() => { state.customActs.push({ id: 'custom-long', name: 'Long link', e: '', type: 'custom', dur: 2, cost: 12, cl: [], n: 'Keep me', url: 'https://example.com/' + 'x'.repeat(2500), isCustom: true }); return saveBin(); }); await saved(a);
{ const i = (await truth()).ideas.find(x => x.id === 'custom-long'); ok(i && i.note === 'Keep me' && Number(i.cost) === 12, 'does not cost the rest of the idea', i); }

section('Taken off the trip');
await send(a, [{ t: 'stop', id: 'solo', set: { day: '2027-03-02', start_min: 600, length_min: 60, act_id: 'hi-pcc', title: 'x', who: 'cora' }, people_add: ['cora'] }]);
await a.evaluate(() => BeachAccounts.rpc('save_member', { p_trip: BeachAccounts.trips()[0].id, p_key: 'cora', p_set: { removed: true } })); await sync(c); await settle(c, 500);
ok(!(await c.locator('#bpNotice').count()) || !(await c.textContent('#bpNotice')).includes('Only they'), 'nobody else\'s phone complains', await c.textContent('#bpNotice').catch(() => ''));
ok(await c.evaluate(() => { const s = BeachStops.read(state.placed).find(x => x.actId === 'hi-pcc'); return s && s.data.attendees.some(k => state.people.some(p => p.id === k)); }), 'and what only they were going to still shows');

section('A page that half loads');
for (const f of ['accounts-config.js', 'beach-data.js', 'beach-accounts.js']) {
  await a.route(`**/assets/${f}`, r => r.abort()); const n = A.old.length; await a.goto(`${BASE}/index.html`); await a.waitForSelector('#bpHalf', { timeout: 5000 }).catch(() => {}); await settle(a, 700);
  ok(await a.isVisible('#bpHalf') && A.old.length === n, `without ${f} it says so and sends nothing to the old storage`, A.old.slice(n)); await a.unroute(`**/assets/${f}`);
}
A.errors.length = 0; await a.goto(`${BASE}/index.html`); await ready(a); ok(!(await a.locator('#bpHalf').count()), 'and it is back to normal the next time');

section('A session that has ended');
{ let n = 0; await c.route('**/rest/v1/rpc/**', r => r.fulfill({ status: 401, json: { message: 'JWT expired' } })); c.on('framenavigated', f => { if (f === c.mainFrame()) n++; }); await c.goto(`${BASE}/index.html`); await c.waitForSelector('#email', { timeout: 8000 }).catch(() => {}); await settle(c, 1500); ok(await c.isVisible('#email') && n < 6, 'asks to sign in once, without going round in circles', n); }

ok(!A.errors.length, 'no script errors for ana', A.errors); ok(!B.errors.length, 'no script errors for ben', B.errors);
await b.close(); done();
