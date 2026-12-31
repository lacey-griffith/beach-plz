// The real planner and Lists pages on the new storage: every kind of change,
// two phones at once, no signal, and changes that are refused.
import { launch, phone, ok, section, done, seed, BASE, settle, engine } from './ui-lib.mjs';
const b = await launch(), { first, ben: benLink } = seed(), uniq = Math.random().toString(36).slice(2, 7);
async function join(link, who) { const x = await phone(b); await x.page.goto(link); await x.page.waitForSelector('#email'); await x.page.fill('#email', `${who}-${uniq}@example.com`); await x.page.fill('#password', 'correct horse'); await x.page.click('text=Join the trip'); await x.page.waitForURL('**/index.html'); await x.page.waitForFunction(() => typeof _snap !== 'undefined' && !!_snap); return x; }
const A = await join(`${BASE}/account.html#invite=${first}`, 'ana'), a = A.page;
const link = k => a.evaluate(k => { const t = BeachAccounts.trips()[0]; return BeachAccounts.rpc('create_invite', { p_trip: t.id, p_key: k }).then(i => i.token); }, k);
const B = await join(`${BASE}/account.html#invite=${benLink}`, 'ben'), c = B.page;
// What the storage holds now, as any member would be given it.
const truth = () => a.evaluate(async () => { const t = BeachAccounts.trips()[0]; return BeachAccounts.rpc('trip_snapshot', { p_trip: t.id }); });
const saved = p => p.waitForFunction(() => !_unsaved && !_savePromise);
const sync = async p => { await p.evaluate(() => loadBin()); await saved(p); };
const at = (s, act) => s.stops.filter(x => x.act_id === act);

section(`Nothing changes just by looking (${engine})`);
{ const s1 = await truth(); await a.reload(); await a.waitForFunction(() => typeof _snap !== 'undefined' && !!_snap); await settle(a, 700); await sync(c); const s2 = await truth(); ok(s1.rev === s2.rev, 'opening the planner writes nothing', [s1.rev, s2.rev]); }

section('Each kind of change reaches its row');
await a.evaluate(() => { placeAct('thu4', 6, 'hi-waimea'); }); await saved(a);
let s = await truth(); ok(at(s, 'hi-waimea').length === 1 && at(s, 'hi-waimea')[0].day === '2027-03-04' && at(s, 'hi-waimea')[0].start_min === 660 && at(s, 'hi-waimea')[0].title.startsWith('Waimea'), 'a new stop', at(s, 'hi-waimea'));
const sid = at(s, 'hi-waimea')[0].id; await sync(a);
await a.evaluate(() => moveAct('thu4', 6, 'fri5', 10, 'hi-waimea')); await saved(a);
s = await truth(); ok(at(s, 'hi-waimea').length === 1 && at(s, 'hi-waimea')[0].id === sid && at(s, 'hi-waimea')[0].day === '2027-03-05' && at(s, 'hi-waimea')[0].start_min === 780, 'moved: the same row, on its new day', at(s, 'hi-waimea'));
await a.evaluate(() => { setEventDone('fri5', 10, true); }); await saved(a); s = await truth(); ok(at(s, 'hi-waimea')[0].done === true, 'marked done');
await a.evaluate(() => { openEditMode('fri5', 10); document.getElementById('editName').value = 'Garden & falls'; document.getElementById('editUrl').value = 'example.com/falls'; document.getElementById('editNotes').value = 'Bring <water>'; document.getElementById('editLen').value = '2'; saveEdit('fri5', 10); closeDetailModal(); }); await saved(a);
s = await truth(); { const w = at(s, 'hi-waimea')[0]; ok(w.override.name === 'Garden & falls' && w.override.url === 'https://example.com/falls' && w.length_min === 60 && w.done, 'edited: name, link, note and length', w); }
await a.evaluate(() => { removeAct('fri5', 10, 2); }); await saved(a); s = await truth(); ok(!at(s, 'hi-waimea').length && s.idea_state.find(x => x.id === 'hi-waimea')?.set_aside?.override?.name === 'Garden & falls', 'moved to ideas, with its edits kept', [at(s, 'hi-waimea'), s.idea_state]);
await sync(a); await a.evaluate(() => { placeAct('sat6', 2, 'hi-waimea'); }); await saved(a); s = await truth(); ok(at(s, 'hi-waimea')[0]?.override.name === 'Garden & falls' && !s.idea_state.find(x => x.id === 'hi-waimea')?.set_aside, 'and back on a day with them');
await a.evaluate(() => { state.customActs.push({ id: 'custom-900', e: '', name: 'Snorkel', type: 'custom', dur: 3, cost: 0, cl: [], n: 'x', createdBy: 'ana', isCustom: true }); placeAct('sat6', 20, 'custom-900'); hideBaseAct('hi-volcano'); addMealItem('sat6', 'lunch', 'Tacos'); addTakeWith('sat6', 'Sunscreen'); state.dayNotes.sat6 = 'Be early'; saveCondoField('doorCode', '1111#'); state.masterChecklist.push({ id: 'mc900', text: 'Limes', column: 'all', checked: false }); state.chat.push({ who: 'ana', text: 'hello', ts: Date.now() }); saveBin(); }); await saved(a);
s = await truth();
ok(s.ideas.some(i => i.id === 'custom-900') && at(s, 'custom-900').length === 1, 'an idea of your own, on a day'); ok(s.idea_state.find(x => x.id === 'hi-volcano')?.hidden, 'a hidden idea');
ok(s.list_items.some(i => i.body === 'Tacos' && i.meal === 'lunch' && i.day === '2027-03-06') && s.list_items.some(i => i.body === 'Sunscreen' && i.list === 'take_with') && s.list_items.some(i => i.id === 'mc900'), 'a meal, something to take, something to buy');
ok(s.day_notes.some(n => n.day === '2027-03-06' && n.body === 'Be early') && s.stay_secrets[0].door_code === '1111#' && s.chat.at(-1).body === 'hello', 'a note, the door code, a message', [s.day_notes, s.chat.slice(-1)]);
await a.evaluate(() => { deleteCustom('custom-900'); }); await settle(a, 300); await saved(a); s = await truth(); ok(!s.ideas.some(i => i.id === 'custom-900') && !at(s, 'custom-900').length, 'an idea deleted, with its stop');

section('Stops with no time');
{
  const line = p => p.evaluate(() => dayLine('sun7').map(x => entryAt('sun7', x.at)?.actId).filter(Boolean).join(' ')), one = s => at(s, 'hi-haleiwa')[0];
  await sync(a); const first = await line(a);
  await a.evaluate(() => { addAnytime('sun7', 'hi-haleiwa'); addAnytime('sun7', 'hi-pcc'); }); await saved(a); s = await truth();
  ok(at(s, 'hi-haleiwa').length === 1 && one(s).start_min === null && one(s).pos !== null && one(s).day === '2027-03-07', 'added to a day without one', at(s, 'hi-haleiwa'));
  const id = one(s).id; await sync(a); await sync(c); ok((await line(a)) === (await line(c)) && (await line(a)).includes('hi-haleiwa hi-pcc'), 'both phones have the day in the same order', [first, await line(a), await line(c)]);
  await a.evaluate(id => { nudgeStop('sun7', id, 1); }, id); await saved(a); await sync(c); ok((await line(c)).includes('hi-pcc hi-haleiwa'), 'moved down on one phone, and so on the other', await line(c));
  await a.evaluate(id => { moveAct('sun7', id, 'sun7', 9, 'hi-haleiwa'); }, id); await saved(a); s = await truth(); ok(at(s, 'hi-haleiwa').length === 1 && one(s).id === id && one(s).start_min === 750, 'given a time: the same row', at(s, 'hi-haleiwa'));
  await sync(a); await a.evaluate(() => { moveAnytime('sun7', 9, 'sun7', 'hi-haleiwa'); }); await saved(a); s = await truth(); ok(at(s, 'hi-haleiwa').length === 1 && one(s).id === id && one(s).start_min === null, 'and back to none: still the same row', at(s, 'hi-haleiwa'));
  await sync(a); await sync(c);
  await Promise.all([a.evaluate(id => { setEventDone('sun7', id, true); return saveBin(); }, id), c.evaluate(id => { moveAnytime('sun7', id, 'fri5', 'hi-haleiwa'); return saveBin(); }, id)]); await saved(a); await saved(c); s = await truth();
  ok(at(s, 'hi-haleiwa').length === 1 && one(s).day === '2027-03-05' && one(s).done === true, 'ticked on one phone and moved on the other: one stop with both', at(s, 'hi-haleiwa'));
  await sync(a); await a.evaluate(id => { removeAct('fri5', id, 1, 'hi-haleiwa'); const p = dayLine('sun7').find(x => entryAt('sun7', x.at)?.actId === 'hi-pcc'); removeAct('sun7', p.at, 1, 'hi-pcc'); }, id); await saved(a); s = await truth(); ok(!at(s, 'hi-haleiwa').length && !at(s, 'hi-pcc').length, 'taken off', [at(s, 'hi-haleiwa'), at(s, 'hi-pcc')]);
}

section('Two phones at once');
await sync(a); await sync(c);
await Promise.all([a.evaluate(() => { placeAct('wed3', 2, 'hi-haleiwa'); addMealItem('wed3', 'dinner', 'From Ana'); return saveBin(); }), c.evaluate(() => { placeAct('wed3', 2, 'hi-pcc'); addMealItem('wed3', 'dinner', 'From Ben'); return saveBin(); })]); await saved(a); await saved(c);
s = await truth(); ok(at(s, 'hi-haleiwa').length === 1 && at(s, 'hi-pcc').length === 1, 'two stops on the same time are both kept'); ok(s.list_items.filter(i => /^From /.test(i.body)).length === 2, 'and both dishes');
await sync(a); await sync(c);
const both = p => p.evaluate(() => BeachStops.read(state.placed).filter(x => x.day === 'wed3').map(x => `${x.actId}@${x.slot}`).sort().join()); ok((await both(a)) === (await both(c)) && (await both(a)).split(',').length === 2, 'both phones show both, at the same times', [await both(a), await both(c)]);
{ const pos = p => p.evaluate(() => { const x = BeachStops.read(state.placed).find(x => x.actId === 'hi-haleiwa'); return [x.day, x.slot]; }); const [d, sl] = await pos(a);
  await Promise.all([a.evaluate(([d, s]) => { moveAct(d, s, 'thu4', 0, 'hi-haleiwa'); return saveBin(); }, [d, sl]), c.evaluate(([d, s]) => { setEventMeal(d, s, 'lunch'); closeDetailModal(); return saveBin(); }, [d, sl])]); await saved(a); await saved(c);
  s = await truth(); const h = at(s, 'hi-haleiwa'); ok(h.length === 1 && h[0].day === '2027-03-04' && h[0].meal === 'lunch', 'moved on one and marked lunch on the other: one stop with both', h); }
await sync(a); await sync(c);
await Promise.all([a.evaluate(() => { state.dayNotes.sun7 = 'Ana: pack'; return saveBin(); }), c.evaluate(() => { state.dayNotes.sun7 = 'Ben: check out'; return saveBin(); })]); await saved(a); await saved(c);
s = await truth(); { const n = s.day_notes.find(n => n.day === '2027-03-07').body; ok(n.includes('Ana: pack') && n.includes('Ben: check out'), 'a note both wrote keeps both', n); }
await sync(a); await sync(c); await Promise.all([a.evaluate(() => { const x = state.masterChecklist.find(i => i.id === 'mc1'); x.checked = false; return saveBin(); }), c.evaluate(() => { const x = state.masterChecklist.find(i => i.id === 'mc1'); x.section = 'Cooler'; return saveBin(); })]); await saved(a); await saved(c);
s = await truth(); { const i = s.list_items.find(i => i.id === 'mc1'); ok(i.checked === false && i.section === 'Cooler', 'two edits to one item both land', i); }

section('No signal');
await A.ctx.setOffline(true); await a.evaluate(() => { placeAct('mon1', 20, 'hi-beach'); }); await settle(a, 900);
ok(await a.isVisible('#unsavedBar'), 'the planner says it is not saved yet'); s = await c.evaluate(async () => (await BeachAccounts.rpc('trip_snapshot', { p_trip: BeachAccounts.trips()[0].id })).stops.filter(x => x.day === '2027-03-01' && x.act_id === 'hi-beach').length); ok(s === 0, 'and it is not');
await A.ctx.setOffline(false); await a.waitForTimeout(1500); for (let i = 0; i < 5; i++) { try { await a.reload(); break; } catch (e) { await a.waitForTimeout(700); } } await a.waitForFunction(() => typeof _snap !== 'undefined' && !!_snap); await settle(a, 900); await saved(a);
s = await truth(); ok(s.stops.filter(x => x.day === '2027-03-01' && x.act_id === 'hi-beach').length === 1, 'closed and opened again with signal: it is saved, once', s.stops.filter(x => x.act_id === 'hi-beach'));
{ // The save arrives but the answer does not.
  await a.route('**/rpc/apply_changes', async r => { await r.fetch(); await r.abort(); }, { times: 1 });
  await a.evaluate(() => { placeAct('tue2', 20, 'hi-luau'); }); await settle(a, 900); await a.evaluate(() => saveBin()); await saved(a); s = await truth(); ok(s.stops.filter(x => x.day === '2027-03-02' && x.act_id === 'hi-luau').length === 1, 'an answer lost on the way does not make a second stop', s.stops.filter(x => x.act_id === 'hi-luau')); }

section('What Crew may not do');
await sync(c); await c.evaluate(() => { const m = getTripManifest(); m.find(t => t.id === _activeTrip.id).name = 'Renamed by Ben'; saveTripManifest(m); _activeTrip.name = 'Renamed by Ben'; markTripDirty(); return saveBin(); }); await settle(c, 700);
ok((await c.textContent('#bpNotice')).includes('Trip Admin'), 'is told why'); s = await truth(); ok(s.trip.name === "Ana's trip", 'and the trip keeps its name');
await sync(c); await settle(c, 300); ok(await c.evaluate(() => (_fullRecord.trip || {}).name) === "Ana's trip", 'and so does his screen, after the next refresh');

section('Trip dates');
await sync(a); await a.evaluate(() => { openTripSettings(); document.getElementById('tsEnd').value = '2027-03-05'; saveTripSettings(); }); await a.waitForTimeout(600); await a.waitForFunction(() => typeof _snap !== 'undefined' && !!_snap); await settle(a, 900); await saved(a);
s = await truth(); ok(s.trip.end_date === '2027-03-05' && at(s, 'hi-waimea').length === 1, 'cut days: the trip is shorter and their plans are still there', [s.trip.end_date, s.stops.map(x => x.day + ' ' + x.act_id)]);
await sync(c); await c.waitForTimeout(2600); await c.waitForFunction(() => typeof _snap !== 'undefined' && !!_snap); ok(await c.evaluate(() => DAYS.length) === 5, 'the other phone follows');
await a.evaluate(() => { openTripSettings(); document.getElementById('tsEnd').value = '2027-03-08'; saveTripSettings(); }); await a.waitForTimeout(600); await a.waitForFunction(() => typeof _snap !== 'undefined' && !!_snap); await settle(a, 900); await saved(a);
ok(await a.evaluate(() => DAYS.length === 8 && BeachStops.read(state.placed).some(x => x.day === 'sat6' && x.actId === 'hi-waimea')), 'put back: the plans are on their days');

await a.evaluate(() => { window.confirm = () => true; openTripSettings(); document.getElementById('tsStart').value = '2027-02-01'; document.getElementById('tsEnd').value = '2027-03-05'; saveTripSettings(); }); await a.waitForTimeout(600); await a.waitForSelector('#bpNotice'); const before = s;
ok((await a.textContent('#bpNotice')).includes('four weeks'), 'dates that can\'t be are explained'); s = await truth();
ok(s.trip.start_date === before.trip.start_date && JSON.stringify(s.stops.map(x => x.day).sort()) === JSON.stringify((await truth()).stops.map(x => x.day).sort()) && s.stops.every(x => x.day >= '2027-03-01'), 'and change neither the trip nor its plans', [s.trip.start_date, s.trip.end_date, s.stops.map(x => x.day)]);
await a.waitForTimeout(5500); await a.waitForFunction(() => typeof _snap !== 'undefined' && !!_snap); ok(await a.evaluate(() => DAYS.length) === 8, 'and the page goes back to the real dates');

section('Lists');
await a.goto(`${BASE}/lists.html`); await a.waitForFunction(() => typeof _privateState !== 'undefined' && _privateState === 'ok'); await settle(a, 500);
await a.evaluate(async () => { for (const t of ['Magnet', 'Shirt', 'Coffee', 'Shells']) { document.getElementById('souvenirAddInput').value = t; addSouvenirItem(); } await savePrivateList(); PERSONAL_LISTS[CURRENT_PERSON].find(i => i.id === 'p1').checked = true; await savePrivateList(); });
s = await a.evaluate(async () => (await BeachAccounts.rpc('my_private_items', { p_trip: BeachAccounts.trips()[0].id })));
ok(['Magnet', 'Shirt', 'Coffee', 'Shells'].every(t => s.some(i => i.list === 'souvenirs' && i.body === t)) && s.find(i => i.id === 'p1').checked, 'four souvenirs and a tick in one visit are all kept', s.map(i => i.body));
await a.evaluate(() => { openFlightForm(null); document.getElementById('flDate').value = '2027-03-03'; document.getElementById('flFrom').value = 'ccc'; document.getElementById('flTo').value = 'ddd'; document.getElementById('flDep').value = '09:15'; _flightWho = new Set(['ana', 'cora']); submitFlightForm(); return saveRecord({}); }); await settle(a, 400);
s = await truth(); ok(s.flights.some(f => f.from_place === 'CCC' && f.departs === '09:15' && f.people.length === 2), 'a flight', s.flights.length);
await a.goto(`${BASE}/profile.html`); await a.waitForSelector('#phoneInput', { state: 'visible' }); await a.fill('#phoneInput', '555-010-0099'); await a.click('#phoneSave'); await a.waitForSelector('text=Saved. The crew'); s = await truth(); ok(s.members.find(m => m.key === 'ana').phone === '555-010-0099', 'a phone number from the Me page');

section('A new trip from the planner');
await a.goto(`${BASE}/index.html`); await a.waitForFunction(() => typeof _snap !== 'undefined' && !!_snap);
await a.evaluate(() => { openNewTripForm(); document.getElementById('ntName').value = 'Cabin'; document.getElementById('ntStart').value = '2027-06-01'; document.getElementById('ntEnd').value = '2027-06-03'; document.getElementById('ntCrew').value = 'Fay, Gus'; return submitNewTrip(); }).catch(() => {}); await a.waitForTimeout(1200); await a.waitForFunction(() => typeof _snap !== 'undefined' && !!_snap);
ok(await a.evaluate(() => _activeTrip.name === 'Cabin' && DAYS.length === 3 && state.people.length === 3 && ui.currentWho === 'ana'), 'opens on it, with Ana on the crew', await a.evaluate(() => [_activeTrip.name, DAYS.length, state.people]));

for (const [n, x] of Object.entries({ ana: A, ben: B })) { ok(!x.errors.length, `no script errors for ${n}`, x.errors); ok(!x.old.length, `nothing asked of the old server for ${n}`, x.old); }
await b.close(); done();
