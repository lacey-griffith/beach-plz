// Every word anybody can type, on every page, is hidden code. None of it may
// become part of the page. See phones.mjs for how to run it.
import { phone, Server, record, trip, T, ID, signedIn, ok, same, title, end } from './phones.mjs';

// Ends an attribute either way, closes the tag, then adds an element we can
// find and one that would run. `name` says which field got through.
const evil = name => `${name}"'><i data-evil="${name.replace(/[^\w.]/g, '_')}"></i><img src="x" onerror="window.__ran=(window.__ran||[]).concat('${name.replace(/[^\w.]/g, '_')}')">`;
// Left alone: what the pages look things up by, or a browser would not take.
const KEEP = /^(id|actId|actsKey|dataPath|type|theme|column|day|date|startDate|endDate|dep|arr|who|attendees|createdBy|from|days|meal|cl)$/;
function taint(v, name, key = '') {
  if (typeof v === 'string') return KEEP.test(key) ? v : evil(name);
  if (Array.isArray(v)) return KEEP.test(key) ? v : v.map((x, i) => taint(x, `${name}.${i}`, key));
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).map(k => [k, KEEP.test(k) ? v[k] : taint(v[k], `${name}.${k}`, k)]));
  return v;
}
const all = () => {
  const r = record();
  Object.assign(r.customActs[0], { addr: 'a', url: 'https://a.example', socialUrl: 'https://b.example', local: 'a', loc: 'a', lat: 21.3, lng: -157.8, cost: 'a' });
  r.placed.thu31[6].override = r.placed.thu31[7].override = { name: 'a', n: 'a', url: 'a', cost: 'a', e: 'a' };
  r.chat = [{ who: 'bob', text: 'a', ts: 1 }]; r.meals = { thu31: { breakfast: { items: [{ id: 'm1', text: 'a' }] }, lunch: { items: [] }, dinner: { items: [] } } };
  r.dayNotes = { thu31: 'a' }; r.masterChecklist.push({ id: 'k2', text: 'a', section: 'a:b', column: 'all', checked: true }, { id: 'k3', text: 'a', section: 'a', column: 'bob', checked: false });
  r.enrichment = { 'c-market': { menuUrl: 'a', hours: 'a', tips: [{ label: 'a', snippet: 'a' }], driveMinutes: 'a' } };
  r.ratings = { 'c-market': { checked: 'a', sites: [{ site: 'a', score: 4, outOf: 10, count: 3 }] } };
  r.customActs[0].menuUrl = 'https://c.example'; r.enrichment['c-tea'] = { menuUrl: 'https://d.example/menu', hours: 'Mo-Fr 08:00-15:00' };
  r.openHours = { 'c-market': 'a', 'c-tea': 'a' }; r.placed.thu31[6].lock = r.placed.thu31[7].lock = true;
  r.shelved = { 'c-gar': { span: 2, who: 'ann', attendees: ['ann'], from: 'fri1', override: { name: 'a' } } }; r.starred = { 'c-gar': { bob: true } };
  Object.assign(r.flights[0], { from: 'a', to: 'a', note: 'a' }); r.members[1].phone = 'a'; r.localIdeas = { on: false, towns: ['a'], near: 'a' };
  r.condoInfo = { address: 'a', doorCode: 'a', wifi: 'a', wifiPw: 'a', checkIn: 'a', checkOut: 'a', notes: 'a', name: 'a', link: 'a', address_2: 'a', name_2: 'a', stayCount: 2 };
  r.personalLists = { ann: [{ id: 'p1', section: 'a', html: 'a', checked: false }] };
  return r;
};
// Fields KEEP would skip by name, but that are somebody's typing here.
const own = r => { const t = taint(r, 'trip'); t.flights[0].from = evil('flight.from'); t.members[1].name = t.people[1].name; t.trip.days = trip.days; return t; };

// What a button on each page opens. A page is looked at after every one.
const PLANNER = ['openSheet()', "openDetailModal('thu31',2,entryAt('thu31',2),getAct('c-market'))", "openEditMode('thu31',2)", 'closeDetailModal()', "openDetailModal('thu31',6,entryAt('thu31',6),getAct('c-tea'))", "openEditMode('thu31',6)", 'closeDetailModal()',
  "openFilterPopover({currentTarget:document.querySelector('.filter-toggle-btn')})", 'closeFilterPopover()', "showJellyMenu(document.querySelector('.cc-menu-btn,.pa'),'thu31',2,entryAt('thu31',2),getAct('c-market'),['ann'])", 'closeJellyMenu()', 'showTripsHome()', 'hideTripsHome()', 'openTripSettings()', 'closeTripSettings()',
  'openTimes()', 'closeTimes()', 'Chat.toggle()', 'Chat.toggle()', 'renderLoginGate()', "openChecklistActionSheet('k2')", 'openPasteList()', 'closePasteList()', "ui.curFilter='hidden';renderSidebar()", "ui.curFilter='all';renderSidebar()", "ui.ideasBelowAll=true;renderIdeasBelow()", "askTime('c-gar','thu31')", 'closeTpicker()', "BeachViews.set('trip',true)", "BeachViews.set('day',true)", 'BeachMap.open()', "BeachMap.open('thu31')", 'BeachMap.close()', "toast(personName('bob'))"];
// The long made-up words push a phone's page wider than a phone, so the phone
// layout is asked for by name.
const PAGES = [['index.html', ['window.isDesktop=()=>false;renderAll();if(!document.querySelector(".cc-card .nm"))throw new Error("not the phone layout")', ...PLANNER]], ['index.html', PLANNER, { width: 1100 }], ['lists.html', ['printMyLists()', 'renderFlights()', "openFlightForm('f1')"]], ['profile.html', []], [`guest.html?data=${T}`, []], ['home.html', [], { who: null }],
  [`join.html?trip=${T}&invite=made-up`, [], { who: null }], ['diag.html', []], ['party.html?p=made', []], ['lacey_map.html', []], ['nicole_map.html', []]];

const server = new Server('live');
server.put(T, own(all())); server.put('port-a-2026.json', own(all()));
const party = { id: 'made', cfg: { name: 'a', age: 'a', type: 'kids', date: '2027-02-01', time: '14:00', theme: 'a', guests: 'a' }, sTs: 9, day: {}, answers: {}, tasks: [{ id: 'a', o: 1, cat: 'a', title: 'a', tip: ['a'], due: '2027-01-20', ts: 1, must: 1 }] };
const badParty = taint(party, 'party'); badParty.cfg = { ...taint(party.cfg, 'party.cfg'), type: 'kids', date: '2027-02-01', time: '14:00' }; badParty.id = 'made'; badParty.tasks[0].id = evil('party.task.id'); badParty.tasks[0].due = '2027-01-20';
server.put('party-made.json', badParty);
// The phone's own trip list came from the trip too.
const list = JSON.parse(signedIn('ann').beachplz_trips); const badList = [{ ...taint(list[0], 'list'), days: trip.days }];

title('Hidden code in every field, on every page');
const seen = new Set();
await Promise.all(PAGES.map(async ([pg, steps, o = {}]) => {
  const p = await phone({ server, now: '2026-12-31T10:00:00-10:00', who: o.who === undefined ? 'ann' : o.who, width: o.width, store: { beachplz_trips: JSON.stringify(badList), party_active: 'made', party_made: JSON.stringify(badParty) } });
  await p.open(pg, 1200);
  const look = async step => {
    const r = await p.run(`({evil:[...document.querySelectorAll('[data-evil]')].map(e=>e.dataset.evil),ran:window.__ran||[],links:[...document.querySelectorAll('a[href]')].map(a=>a.href).filter(h=>/^(javascript|data):/i.test(h))})`);
    ok(!r.evil.length && !r.ran.length && !r.links.length, `${pg} ${o.width || ''} after ${step}: ${[...new Set([...r.evil, ...r.ran, ...r.links])].slice(0, 6).join(', ')}`);
  };
  await look('opening');
  for (const s of steps) { await p.run(`void(${s.includes(';') ? `(()=>{${s}})()` : s})`).catch(e => ok(false, `${pg} ${o.width || ''}: ${s}: ${String(e.message).split('\n')[0]}`)); await new Promise(r => setTimeout(r, 120)); await look(s); }
  // It has to be shown, not dropped: the words are there to read.
  (await p.run(`[...document.body.innerText.matchAll(/([\\w.]+)"'><i data-evil/g)].map(m=>m[1])`)).forEach(x => seen.add(x));
  same(await p.broke(), [], `${pg} ${o.width || ''} ran without an error, and the policy had nothing to stop`);
  await p.close();
}));
ok(seen.size > 25, `only ${seen.size} tainted fields were shown as text, so this is not looking at much: ${[...seen].join(' ')}`);

title('Ids made to break out of a button');
{
  const s = new Server('live'), r = record(), id = `x'"><i data-evil="id"></i>`;
  r.people.push({ id, name: 'Dee', color: 'red"><i data-evil="color"></i>' }); r.members.push({ id, name: 'Dee', color: 'red', claimedAt: 1 });
  r.takeWith.thu31.push({ id, text: 'Towels', done: false }); r.meals = { thu31: { breakfast: { items: [{ id, text: 'Pancakes' }] }, lunch: { items: [] }, dinner: { items: [] } } };
  r.customActs.push({ id, name: 'Odd one', type: 'custom', dur: 2, cost: 0, cl: [], n: '', isCustom: true, createdBy: id }); r.masterChecklist.push({ id, text: 'Ice', column: 'all', checked: false });
  s.put(T, r);
  const p = await phone({ server: s, now: '2026-12-31T10:00:00-10:00' }); await p.open();
  same(await p.run(`document.querySelectorAll('[data-evil]').length`), 0, 'nothing got out of an id or a colour');
  await p.run(`[...document.querySelectorAll('.tw-item')].find(x=>/Towels/.test(x.textContent)).querySelector('input').click()`);
  same(await p.run(`state.takeWith.thu31.find(x=>x.text==='Towels').done`), true, 'and its tick box still works');
  await p.run(`[...document.querySelectorAll('.meal-item')].find(x=>/Pancakes/.test(x.textContent)).querySelector('button').click()`);
  same(await p.run(`state.meals.thu31.breakfast.items.length`), 0, 'and its remove button too');
  await p.open('lists.html'); same(await p.run(`document.querySelectorAll('[data-evil]').length`), 0, 'nothing got out on Lists');
  same(await p.broke(), [], 'no errors'); await p.close();
}

title('The policy, if something ever did get in');
{
  const s = new Server('live'); s.put(T, record()); s.put('port-a-2026.json', record());
  const p = await phone({ server: s });
  for (const pg of ['index.html', 'lists.html', 'profile.html', `guest.html?data=${T}`, 'home.html', `join.html?trip=${T}&invite=x`, 'party.html', 'diag.html', 'account.html', 'trips.html', 'plan.html', 'lacey_map.html', 'nicole_map.html']) {
    await p.open(pg, 400);
    const ran = await p.run(`new Promise(done=>{window.__ran=[];const d=document.createElement('div');document.body.append(d);
      d.innerHTML='<img src=x onerror="top.__ran.push(1)"><svg onload="top.__ran.push(2)"></svg><iframe src="javascript:top.__ran.push(3)"></iframe><iframe srcdoc="<script nonce=beach>top.__ran.push(4)<\\/script>"></iframe><a id=evil href="javascript:top.__ran.push(5)">x</a>';
      d.querySelector('#evil').click();const t=document.createElement('script');t.setAttribute('nonce','beach');t.textContent='top.__ran.push(6)';d.append(t);
      setTimeout(()=>{(0,eval)('top.__ran.push(7)')},20);setTimeout(()=>done(window.__ran),300)})`);
    same(ran, [], `nothing runs on ${pg}`);
    ok(await p.run(`fetch('https://somewhere-else.example/?k=1').then(()=>false,()=>true)`) && !p.out.some(u => u.includes('somewhere-else')), `${pg} can't send anything to another site`);
  }
  await p.close();
}

title('Buttons still do what they did');
{
  const s = new Server('live'); s.put(T, record());
  const p = await phone({ server: s, now: '2026-12-31T10:00:00-10:00' }); await p.open();
  const shown = id => p.run(`getComputedStyle(document.getElementById('${id}')).display!=='none'`), tap = q => p.run(`document.querySelector(${JSON.stringify(q)}).click()`);
  const windows = [['[data-tap="openModal"]', 'modal'], ['[data-tap="openTripSettings"]', 'tripSettingsModal'], ['[data-tap="showTripsHome"]', 'tripsHome'], ['[data-tap="openPasteList"]', 'pasteModal']];
  for (const [b, w] of windows) { await tap(b); ok(await shown(w), `${b} opens ${w}`); await p.run(`document.querySelector('#${w} [data-tap^="close"],#${w} [data-tap^="hide"]').click()`); ok(!await shown(w), `and it closes`); }
  await tap('[data-tap="openModal"]'); await tap('#modal .modal-card'); ok(await shown('modal'), 'a tap inside a window leaves it open'); await tap('#modal'); ok(!await shown('modal'), 'a tap beside it closes it');
  await tap('.fab'); ok(await p.run(`document.getElementById('sheet').classList.contains('on')||document.getElementById('sheetOverlay').classList.contains('on')`), 'the + opens the list'); await tap('[data-tap="addOwn"]'); ok(await shown('modal'), 'and its own button the form'); await tap('#modal');
  await p.run(`document.querySelector('.cc-col[data-day-id="thu31"] .cc-menu-btn').closest('.cc-card').click()`); ok(await shown('detailModal'), 'a stop opens');
  await p.run(`[...document.querySelectorAll('#detailModal button')].find(b=>/Mark done/.test(b.textContent)).click()`); same(await p.run(`entryAt('thu31',2).done`), true, 'Mark done marks it');
  await p.run(`openDetailModal('thu31','st-tide',entryAt('thu31','st-tide'),getAct('c-tide'))`); await p.run(`[...document.querySelectorAll('#detailModal button')].find(b=>/Move up/.test(b.textContent)).click()`); ok(await p.run(`state.anytime['st-tide'].pos<900`), 'Move up moves a stop that has no time');
  await p.run(`closeDetailModal();document.querySelector('[data-view="trip"]').click()`); same(await p.run(`ui.calView`), 'trip', 'Trip view'); await p.run(`document.querySelector('[data-view="day"]').click()`); same(await p.run(`ui.calView`), 'day', 'Day view');
  await p.run(`document.querySelector('[data-tap="openFilterPopover"]').click()`); ok(await p.run(`!!document.getElementById('filterPopover')`), 'Show opens the list of people');
  same(await p.run(`document.querySelector('.ci-label').textContent`), 'Mac & cheese', 'a stored & reads as &');
  same(await p.broke(), [], 'no errors'); await p.close();
}
await end();
