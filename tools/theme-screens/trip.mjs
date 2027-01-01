// The planner on a made-up trip, opened without a browser, in any theme.
// jsdom comes from the folder you run this in, so nothing is added to the repo.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const { JSDOM, VirtualConsole } = createRequire(process.cwd() + '/')('jsdom');
export const REPO = fileURLToPath(new URL('../../', import.meta.url));
export const sleep = ms => new Promise(r => setTimeout(r, ms));
process.env.TZ ||= 'America/New_York';

const WD = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], MO = { 5: 'Jun' };
const days = Array.from({ length: 8 }, (_, i) => { const d = new Date(2027, 5, 5 + i, 12), w = WD[d.getDay()]; return { id: w + d.getDate(), name: w[0].toUpperCase() + w.slice(1), date: `${MO[d.getMonth()]} ${d.getDate()}`, label: i ? i === 7 ? 'Checkout' : `Day ${i + 1}` : 'Arrival' }; });
export const FULL = days[2].id, EMPTY = days[1].id;
const PEOPLE = [['ann', 'Ann', '#C9798A'], ['bob', 'Bob', '#6FCFC4'], ['cy', 'Cy', '#E8A33D'], ['dee', 'Dee', '#7B8FD4'], ['eli', 'Eli', '#8FBF6A']].map(([id, name, color]) => ({ id, name, color }));
const KINDS = ['travel', 'drive', 'other', 'pool', 'turtle', 'nature', 'bar', 'food', 'beach'];
const act = (id, name, dur, type, x = {}) => ({ id, e: '', name, type, dur, cost: 0, cl: [], n: 'Book ahead', createdBy: 'ann', isCustom: true, ...x });
const stop = (actId, slot, span, attendees, x = {}) => Object.fromEntries(Array.from({ length: span }, (_, i) => [slot + i, { actId, isStart: i === 0, span, who: 'ann', attendees, ...x }]));
// Something of everything the page can show. Names are picked to be hard on a display font.
function record(theme, name) {
  const all = PEOPLE.map(p => p.id), placed = Object.fromEntries(days.map(d => [d.id, {}]));
  Object.assign(placed[FULL], stop('a', 2, 2, all, { done: true }), stop('c', 9, 2, all, { meal: 'lunch' }), stop('b', 14, 3, ['ann', 'bob', 'cy']));
  KINDS.forEach((k, i) => Object.assign(placed[days[3].id], stop('k' + i, i * 2, 1, ['ann'])));
  const meal = (b, d) => ({ breakfast: { items: b }, lunch: { items: [] }, dinner: { items: d } });
  return {
    placed, hiddenBase: [], chat: [], enrichment: {}, people: PEOPLE, members: PEOPLE.map(p => ({ ...p, claimedAt: 1 })), inviteToken: 'made-up', inviteEnabled: true,
    customActs: [act('a', 'Lantern walk', 2, 'nature', { addr: '1 Example St' }), act('b', 'Moonlit harbor cruise', 3, 'beach', { cost: 35 }), act('c', 'Tea room', 2, 'food'), act('d', 'The Shell & Book Cellar', 1, 'other', { cl: [WD[1]] }), act('e', "Shark's Cove", 1, 'beach', { addr: "Shark's Cove" }), ...KINDS.map((k, i) => act('k' + i, 'Kind ' + k, 1, k))],
    ratings: { b: { checked: '2027-06-01', sites: [{ site: 'Tripadvisor', score: 4.5, outOf: 5, count: 830 }] }, d: { checked: '2027-06-01', sites: [{ site: 'Google', score: 4.8, outOf: 5, count: 310 }] } },
    shelved: { d: { from: FULL, span: 1, who: 'ann', attendees: ['ann'] } }, starred: { d: ['ann', 'bob'] },
    takeWith: { [FULL]: [{ id: 'a', text: 'Warm coats', done: true }, { id: 'b', text: 'Flashlights', done: false }] }, dayNotes: { [FULL]: 'Bring cash for the market' },
    meals: { [FULL]: meal([{ id: 'm1', text: 'Pancakes at the house' }], [{ id: 'm2', text: 'Pumpkin soup' }]) },
    masterChecklist: [{ id: 'k1', text: 'Paper towels', column: 'all', checked: false }, { id: 'k2', text: 'Phone chargers', column: 'all', checked: true }, { id: 'k3', text: 'Candles', column: 'ann', checked: false }],
    condoInfo: { address: '1 Example St', doorCode: '0000', wifi: 'Practice network', wifiPw: 'practice', name: 'House', stayCount: 2, name_2: 'Hotel', address_2: '2 Example Ave' },
    trip: { id: 'trip-1', name, emoji: '', theme, location: 'Oahu, HI', address: '', startDate: '2027-06-05', endDate: '2027-06-12', crew: PEOPLE.map(p => p.name), actsKey: 'hawaii', days },
  };
}

// Opens the page. Saves go nowhere: every address but the made-up trip answers 404.
export async function open(theme, { width = 390, name = 'Moonlit Shell Weekend', day = FULL } = {}) {
  const rec = record(theme, name), trip = { ...rec.trip, dataPath: 'made-up.json', createdAt: 2 }, errors = [];
  const html = readFileSync(path.join(REPO, 'index.html'), 'utf8').replace(/<script src="(assets\/[^"]+)"><\/script>/g, (_, f) => '<script>' + readFileSync(path.join(REPO, f), 'utf8') + '</script>');
  const vc = new VirtualConsole(); vc.on('jsdomError', e => { if (!/navigation|scrollTo|getContext|parse CSS/.test(e.message)) errors.push(String(e.detail?.stack || e.message).split('\n').slice(0, 2).join(' ')); });
  // A browser is offered the family's current trip once. Say that has happened, so the made-up one stays open.
  const offered = readFileSync(path.join(REPO, 'assets/tripkeys.js'), 'utf8').match(/CURRENT_TRIP = \{\s*id: '([^']+)'/)[1];
  const ls = { beachplz_offered: JSON.stringify([offered]), beachplz_trips: JSON.stringify([trip, { ...trip, id: 'trip-2', name: 'Second trip', dataPath: 'made-up-2.json' }]), beachplz_activeTrip: 'trip-1', 'bp_trip-1_who': 'ann', 'bp_trip-1_onboarded': 'true' };
  const dom = new JSDOM(html, { url: 'https://example.com/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) {
    for (const k in ls) w.localStorage.setItem(k, ls[k]);
    w.innerWidth = width; w.innerHeight = 844; w.scrollTo = w.alert = w.print = () => {}; w.confirm = () => true; w.Element.prototype.scrollIntoView = () => {};
    w.matchMedia = q => ({ matches: /max-width: *(\d+)/.test(q) ? width <= +RegExp.$1 : /min-width: *(\d+)/.test(q) ? width >= +RegExp.$1 : false, addListener() {}, addEventListener() {} });
    w.fetch = async u => { await sleep(2); return /made-up\.json/.test(u) ? new Response(JSON.stringify({ record: rec, sha: 'x' }), { status: 200 }) : new Response('{}', { status: 404 }); };
  } });
  await sleep(500);
  const page = { w: dom.window, d: dom.window.document, errors, run: js => dom.window.eval(js), close: () => dom.window.close() };
  page.run(`ui.curDay='${day}';renderAll()`); await sleep(80);
  return page;
}

// Every screen someone can reach, as something to run on a freshly opened page.
const click = s => `document.querySelector('${s}')?.click();`;
const entry = id => `const [s,e]=Object.entries(state.placed['${FULL}']).find(([,e])=>e.actId==='${id}');`;
const MAP = click('.map-btn') + click('.tmap-tab.ideas');
export const SCREENS = {
  day: '', empty: `ui.curDay='${EMPTY}';renderAll()`, kinds: `ui.curDay='${days[3].id}';renderAll()`, trip: click('.cv-bar button[aria-pressed=false]'),
  stay: click('.fold-stay'), safety: "document.querySelector('.info-banners').classList.remove('no-safety');" + click('.fold-safety'),
  add: 'openSheet()', people: click('.filter-toggle-btn'), menu: click('.cc-menu-btn,.pa-menu-btn') + "document.querySelectorAll('.jelly').forEach(j=>j.style.opacity=1)",
  details: `(()=>{${entry('b')}openDetailModal('${FULL}',+s,e,getAct('b'))})()`,
  extras: `(()=>{${entry('c')}openDetailModal('${FULL}',+s,e,getAct('c'));document.querySelector('#detailModal .sea-glass-modal').insertAdjacentHTML('beforeend','<div class="dm-closed-note">Closed that day</div><div class="enrich-box">'+renderEnrichmentHTML({driveMinutes:12,menuUrl:'https://example.com',hours:'9 to 5',tips:[{text:'Go early',url:'https://example.com'}]},{})+'</div>')})()`,
  edit: `(()=>{${entry('b')}openDetailModal('${FULL}',+s,e,getAct('b'));openEditMode('${FULL}',+s)})()`, move: `(()=>{${entry('b')}openMoveTpicker('${FULL}',+s,e,getAct('b'))})()`,
  newidea: 'openModal()', trips: 'showTripsHome()', newtrip: 'showTripsHome();openNewTripForm()', settings: "openTripSettings();document.querySelectorAll('.ts-device').forEach(d=>d.open=true)",
  newperson: "openAcctModal('x')", paste: 'openPasteList()', listitem: "openChecklistActionSheet('k1')", signin: "renderLoginGate();document.getElementById('loginGate').style.display='flex'",
  map: MAP, mapidea: MAP + "[...document.querySelectorAll('button.tmap-row')].find(b=>/Shark/.test(b.textContent))?.click()",
  mapadd: MAP + "[...document.querySelectorAll('button.tmap-row')].find(b=>/Shark/.test(b.textContent))?.click();document.querySelector('.tmap-acts .main')?.click()",
  messages: "['w','e','s'].forEach(k=>toast('A message',k));document.getElementById('unsavedBar').hidden=false",
  rating: "document.querySelectorAll('.pr').forEach(b=>b.click())", starred: click('#ideasTabStarred'),
};
