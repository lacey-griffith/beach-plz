// Little signal, or none: what people see, and that nothing they do is lost.
// See phones.mjs for how to run it.
import { phone, Server, Site, record, act, trip, T, ID, signedIn, sleep, ok, same, title, end } from './phones.mjs';

const made = () => { const s = new Server('live'); s.put(T, record()); return s; };
const clean = async (p, name) => { const r = await p.broke(); ok(!r.length, `${name}: ${r.join(' | ')}`); };
const bar = `(()=>{const b=document.getElementById('unsavedBar');return b.hidden?'':b.firstElementChild.textContent})()`;
const old = `(()=>{const b=document.getElementById('oldLists');return b.hidden?'':b.textContent})()`;
const sees = t => `document.body.innerText.includes(${JSON.stringify(t)})`;
const thu = "void(ui.curDay='thu31',renderAll())";
const jobs = [], only = (process.env.ONLY || '').split(',').filter(Boolean);
const job = (name, fn) => { if (!only.length || only.some(o => name.startsWith(o))) jobs.push(() => fn(name).catch(e => ok(false, `${name}: ${e.stack}`))); };

job('planner, seen before', async n => {
  const s = made(), p = await phone({ server: s }); await p.open(); await p.run(thu);
  same(await p.run(bar), '', `${n}: nothing to say with a good signal`);
  s.down = true; await p.open(); await p.run(thu);
  ok(await p.run(sees('Farmers market')) && await p.run(sees('Tide pools')), `${n}: the plans are there`);
  ok(await p.run(`document.querySelectorAll('.cc-card').length>=5`), `${n}: with the flight`);
  ok(/^No connection\. This is the plan as of \d+:\d\d [AP]M\.$/.test(await p.until(bar)), `${n}: says so (${await p.run(bar)})`);
  if (process.env.SHOTS) await p.shot(`${process.env.SHOTS}/planner-offline.png`);
  // Added with no signal, closed, opened again: still there, then it goes out.
  await p.run(`(()=>{state.customActs.push(${JSON.stringify(act('c-a', 'Shave ice'))});Object.assign(state.placed.thu31,{14:{actId:'c-a',isStart:true,span:2,who:'ann',attendees:['ann']},15:{actId:'c-a',isStart:false,span:2,who:'ann',attendees:['ann']}});renderAll();return void saveBin()})()`);
  ok(/isn’t saved yet.*This is the plan as of/.test(await p.until(`${bar}.includes('saved yet')&&${bar}`)), `${n}: says a change is waiting, and that the plans may be old`);
  if (process.env.SHOTS) await p.shot(`${process.env.SHOTS}/planner-waiting.png`);
  await p.open(); await p.run(thu); ok(await p.run(sees('Shave ice')), `${n}: an added stop is there after reopening`);
  const r = s.get(T); r.customActs.push(act('c-b', 'From Bob')); delete r.placed.thu31[10]; delete r.placed.thu31[11]; s.put(T, r);
  s.down = false; await p.run('void tryNow()'); await p.until(`!${bar}`);
  await sleep(600); const q = s.get(T);
  ok(q.customActs.some(a => a.id === 'c-a') && q.placed.thu31[14]?.actId === 'c-a', `${n}: it reached the trip`); ok(q.customActs.some(a => a.id === 'c-b') && !q.placed.thu31[10], `${n}: on top of what Bob did`);
  ok(await p.run(`state.customActs.some(a=>a.id==='c-b')&&!state.placed.thu31[10]`), `${n}: and the phone has Bob's`); same(await p.run(bar), '', `${n}: nothing left to say`);
  await clean(p, n); await p.close();
});
job('planner, never seen', async n => {
  const s = made(), p = await phone({ server: s }); s.down = true; await p.open();
  same(await p.until(bar), 'Couldn’t load the plan. Check your signal.', `${n}: says so`); ok(await p.run(`getComputedStyle(document.getElementById('unsavedBar')).display!=='none'`), `${n}: where it can be seen`);
  ok(await p.run(`document.querySelector('.cc-empty').textContent==='Not loaded yet'`), `${n}: and the day does not look like an empty one`);
  await p.run(`BeachViews.set('trip',true)`); ok(await p.run(`document.querySelector('.cv-none').textContent==='Not loaded yet'`), `${n}: nor do the days in Trip view`); await p.run(`BeachViews.set('day',true)`);
  if (process.env.SHOTS) await p.shot(`${process.env.SHOTS}/planner-nothing.png`);
  s.down = false; await p.run(`document.querySelector('#unsavedBar button').click()`); ok(await p.until(`!${bar}&&state.customActs.length>0`), `${n}: Try now brings it in`); await clean(p, n); await p.close();
});
job('planner, slow', async n => {
  const s = made(), p = await phone({ server: s }); await p.open(); s.delay = 5000; await p.open('index.html', 300); await p.run(thu);
  ok(await p.run(sees('Farmers market')), `${n}: the plans are there at once`); same(await p.run(bar), '', `${n}: nothing said for the first moment`);
  ok(/^Still loading\. This is the plan as of/.test(await p.until(bar)), `${n}: then it says it is still loading`);
  await p.run(`(()=>{state.dayNotes.thu31='Bring cash';return void saveBin()})()`);   // on the kept copy, before the real one is here
  s.delay = 0; await p.until(`!${bar}`, 12000); await sleep(800); same(s.get(T).dayNotes.thu31, 'Bring cash', `${n}: a note added meanwhile is saved`); ok(s.get(T).placed.thu31[2], `${n}: with everything else as it was`);
  await clean(p, n); await p.close();
});
job('what the trip no longer has', async n => {
  const s = made(), r = record(); r.condoInfo.doorCode = 'made-up-code'; s.put(T, r); const p = await phone({ server: s }); await p.open();
  const stored = `JSON.stringify(Object.entries(localStorage)).includes('made-up-code')`;
  ok(await p.run(stored), `${n}: kept with the trip`);
  r.condoInfo.doorCode = ''; r.placed = { wed30: {}, thu31: {}, fri1: {}, sat2: {}, sun3: {} }; r.anytime = {}; s.put(T, r); await p.open(); await sleep(300);
  ok(!(await p.run(stored)) && await p.run(`state.condoInfo.doorCode===''`), `${n}: gone from the phone as soon as it is off the trip`);
  ok(await p.run(`!Object.keys(state.placed.thu31).length`), `${n}: a day somebody emptied is empty`); same(s.saves.length, 0, `${n}: and nothing is put back`);
  await clean(p, n); await p.close();
});
job('a trip taken away', async n => {
  const s = made(), p = await phone({ server: s }); await p.open(); delete s.files[T]; await p.open();
  ok(!(await p.run(`Object.keys(localStorage).some(k=>k.startsWith('bp_kept'))`)), `${n}: the kept copy goes`); await p.close();
});
job('open page, signal lost', async n => {
  const s = made(), p = await phone({ server: s }); await p.open(); s.down = true; await p.run('void loadBin()'); await sleep(300);
  same(await p.run(bar), '', `${n}: one missed look is not worth a word`);
  await p.run(`(()=>{const n=Date.now;Date.now=()=>n()+60000})();void loadBin()`); ok(/^No connection\. This is the plan as of/.test(await p.until(bar)), `${n}: a minute without is`);
  s.down = false; await p.run('void loadBin()'); ok(await p.until(`!${bar}`), `${n}: and it goes away by itself`); await clean(p, n); await p.close();
});
job('Lists', async n => {
  const s = made(), mine = T.replace('.json', '--private-ann.json'); s.put(mine, { items: [{ id: 'p1', html: 'Gift for Bob', checked: false }], souvenirs: [], packing: [{ id: 'q1', section: 'Clothes', html: 'Blue hat', checked: false }] });
  const p = await phone({ server: s }); await p.open('lists.html'); same(await p.run(old), '', `${n}: nothing to say with a good signal`);
  s.down = true; await p.open('lists.html');
  for (const t of ['Mac & cheese', 'Blue hat', 'Gift for Bob']) ok(await p.run(`document.body.textContent.includes(${JSON.stringify(t)})`), `${n}: ${t} is there`);
  ok(/^No connection\. These are the lists as of/.test(await p.until(old)), `${n}: says so (${await p.run(old)})`);
  if (process.env.SHOTS) await p.shot(`${process.env.SHOTS}/lists-offline.png`);
  await p.run(`(()=>{document.getElementById('mcAdd-all').value='Ice';addMcItem('all');PERSONAL_LISTS.ann[0].checked=true;savePersonalLists()})()`); await sleep(500);
  await p.open('lists.html'); ok(await p.run(`document.body.textContent.includes('Ice')&&PERSONAL_LISTS.ann[0].checked`), `${n}: what was ticked and added is there after reopening`);
  const r = s.get(T); r.masterChecklist.push({ id: 'k9', text: 'Lemons', column: 'all', checked: false }); s.put(T, r); const m = s.get(mine); m.items.push({ id: 'p2', html: 'Ribbon', checked: false }); s.put(mine, m);
  s.down = false; await p.run('void pollRefresh()'); await p.until(`!${old}`); await sleep(1500);
  same(s.get(T).masterChecklist.map(x => x.text).sort(), ['Ice', 'Lemons', 'Mac &amp; cheese'], `${n}: the shared list has both`); ok(s.get(mine).packing[0].checked && s.get(mine).items.length === 2, `${n}: and so has the private one`);
  await p.run('void pollRefresh()'); await sleep(900); ok(await p.run(`document.body.textContent.includes('Ribbon')`), `${n}: the phone has the newest`);
  await clean(p, n); await p.close();
});

job('Lists, slow', async n => {
  const s = made(), mine = T.replace('.json', '--private-ann.json'); s.put(mine, { items: [{ id: 'p1', html: 'Gift for Bob', checked: false }], souvenirs: [], packing: [{ id: 'q1', section: 'Clothes', html: 'Blue hat', checked: false }] });
  const p = await phone({ server: s }); s.delay = 1200; await p.open('lists.html', 300);
  ok(!(await p.run(`document.getElementById('personalItems').textContent.includes('No items yet')`)), `${n}: a list that is not here yet does not say it is empty`);
  ok(await p.until(`document.getElementById('personalItems').textContent.includes('Blue hat')`), `${n}: then it is there`);
  await p.open('lists.html', 300); for (const t of ['Blue hat', 'Gift for Bob']) ok(await p.run(`document.body.textContent.includes('${t}')`), `${n}: ${t} is there at once the next time`);
  await p.run(`(()=>{PERSONAL_LISTS.ann[0].checked=true;savePersonalLists()})()`);   // on the kept copy, with the real one still on its way
  await sleep(6500); ok(s.get(mine).packing[0].checked && await p.run('PERSONAL_LISTS.ann[0].checked'), `${n}: a tick made meanwhile is saved, and stays on the screen`); same(s.get(mine).items.length, 1, `${n}: with everything else as it was`);
  await clean(p, n); await p.close();
});

// ── The app itself, from a real web server ────────────────────────────────
const set = `caches.keys().then(k=>k.filter(x=>x.startsWith('beach-app-')))`;
const ready = `navigator.serviceWorker.ready.then(()=>${set}).then(k=>k.length===1&&caches.open(k[0])).then(c=>c&&c.keys()).then(k=>k&&k.length>30&&!!navigator.serviceWorker.controller)`;
job('opens with no signal', async n => {
  const site = await new Site().start(), p = await phone({ real: site.url, store: { [`bp_kept:${T}`]: JSON.stringify(record()), [`bp_kept_at:${T}`]: String(Date.now() - 3600e3) } });
  await p.open(); ok(await p.until(ready, 15000), `${n}: the pages are put by after one visit`);
  const names = await p.run(`${set}.then(k=>caches.open(k[0])).then(c=>c.keys()).then(k=>k.map(r=>r.url.split('/beach-plz/')[1]))`);
  ok(['index.html', 'lists.html', 'profile.html', 'home.html', 'assets/safe.js', 'assets/kept.js', 'assets/phone.css'].every(f => names.includes(f)), `${n}: all of them`); ok(!names.some(f => /\?|^join|^account/.test(f)), `${n}: and nothing with an invite in it`);
  site.down = true;
  for (const pg of ['index.html', '', 'index.html?x=1', 'lists.html']) { await p.open(pg, 1500); ok(await p.run(`typeof BeachKept==='object'&&typeof BeachTap==='object'&&document.body.textContent.includes('Mac')`).catch(() => false), `${n}: "${pg}" opens, with the trip`); }
  await p.open('index.html', 1500); await p.run(thu); ok(await p.run(sees('Farmers market')), `${n}: and the day is there`);
  if (process.env.SHOTS) await p.shot(`${process.env.SHOTS}/app-offline.png`);
  await p.run(`BeachRefresh.refresh()`); ok(await p.until(`document.querySelector('.refresh-msg').textContent.includes('Couldn’t reach')`, 20000), `${n}: Refresh says it could not, and does not claim to be up to date`);
  await p.close(); site.stop();
});
job('the newest is what people get', async n => {
  const site = await new Site().start(), p = await phone({ real: site.url }); await p.open(); await p.until(ready, 15000); await p.open('index.html', 900);
  ok(await p.run(`!!navigator.serviceWorker.controller`), `${n}: with the pages kept`);
  same(await p.run(`Date.parse(document.lastModified)`), Date.parse(site.published), `${n}: a page still knows when it was published`);
  // Something newer is published while the page is open.
  site.published = 'Thu, 31 Dec 2026 20:00:00 GMT'; site.edit = (f, b) => (f === 'index.html' ? Buffer.from(String(b).replace('<body', '<body data-new="1"')) : f === 'assets/stops.js' ? Buffer.concat([b, Buffer.from('\nwindow.__newer=1;')]) : b);
  await p.open('index.html', 900); ok(await p.run(`document.body.dataset.new==='1'&&window.__newer===1`), `${n}: on the next opening`);
  site.published = 'Fri, 01 Jan 2027 20:00:00 GMT'; site.edit = (f, b) => (f === 'index.html' ? Buffer.from(String(b).replace('<body', '<body data-new="2"')) : b);
  await p.run(`(()=>{const n=Date.now;Date.now=()=>n()+60000;BeachFresh.check()})()`); ok(await p.until(`document.body.dataset.new==='2'`, 9000), `${n}: and by itself in a page left open`);
  site.down = true; await p.open('index.html', 1200); ok(await p.run(`document.body.dataset.new==='2'`), `${n}: which is also the one kept`);
  await p.close(); site.stop();
});
job('hardly any signal', async n => {
  const site = await new Site().start(), p = await phone({ real: site.url, store: { [`bp_kept:${T}`]: JSON.stringify(record()), [`bp_kept_at:${T}`]: String(Date.now() - 3600e3) } });
  await p.open(); await p.until(ready, 15000); site.slow = true; const from = Date.now(); await p.open('index.html', 1000);
  ok(await p.run(`document.body.textContent.includes('Mac')`) && Date.now() - from < 13000, `${n}: it opens from the phone rather than hang (${Date.now() - from} ms)`); await p.close(); site.stop();
});

// ── A page and its files are always of one version ────────────────────────
// Each version marks the page, a script and a style, so a mix shows.
const DAY = 864e5, FIRST = Date.parse('Wed, 30 Dec 2026 20:00:00 GMT');
const version = v => ({ published: new Date(FIRST + v * DAY).toUTCString(), edit: (f, b) => (/^(index|lists|party)\.html$/.test(f) ? Buffer.from(String(b).replace('<body', `<body data-v="${v}"`)) : /^assets\/(safe|stops)\.js$/.test(f) ? Buffer.concat([b, Buffer.from(`\nwindow.__${f.slice(7, -3)}=${v};`)]) : f === 'assets/refresh.css' ? Buffer.concat([b, Buffer.from(`\n:root{--v:${v}}`)]) : b) });
const publish = (site, v) => Object.assign(site, version(v));
const shows = (list = 'page,safe,stops,css') => `(()=>{const a={page:document.body.dataset.v,safe:window.__safe,stops:window.__stops,css:getComputedStyle(document.documentElement).getPropertyValue('--v').trim()};return '${list}'.split(',').map(k=>k+a[k]).join(' ')})()`;
const all = v => `page${v} safe${v} stops${v} css${v}`;
const start = async keep => { const site = await new Site().start(); publish(site, 1); if (keep) site.keep = keep; const p = await phone({ real: site.url }); await p.open(); await p.until(ready, 15000); return { site, p }; };
const moved = `(()=>{const n=Date.now;Date.now=()=>n()+60000;BeachFresh.check()})()`;

job('one version, files still kept by the browser', async n => {
  const { site, p } = await start(f => (f.startsWith('assets/') ? 600 : 0)); await p.open('index.html', 500); same(await p.run(shows()), all(1), `${n}: the first`);
  publish(site, 2); await p.open('index.html', 500); same(await p.run(shows()), all(2), `${n}: all of the second, on the first opening`);
  same((await p.run(set)).length, 1, `${n}: and the first is not left lying about`);
  await p.open('lists.html', 500); same(await p.run(shows('page,safe,css')), 'page2 safe2 css2', `${n}: Lists too`);
  publish(site, 3); await p.open('party.html', 500); same(await p.run(shows('page,safe')), 'page3 safe3', `${n}: a page that is not kept has its own newest`);
  site.down = true; await p.open('index.html', 800); ok([all(2), all(3)].includes(await p.run(shows())), `${n}: with no signal, all of one (${await p.run(shows())})`);
  await clean(p, n); await p.close(); site.stop();
});
job('one version, one file will not come', async n => {
  const { site, p } = await start(); publish(site, 2); site.stuck = f => f === 'assets/stops.js';
  const from = Date.now(); await p.open('index.html', 300); same(await p.run(shows()), all(1), `${n}: the one before, complete`); ok(Date.now() - from < 11000, `${n}: without a long wait (${Date.now() - from} ms)`);
  await p.open('lists.html', 300); same(await p.run(shows('page,safe,css')), 'page1 safe1 css1', `${n}: and no mix on Lists`);
  await p.close(); site.http.closeAllConnections(); site.stuck = () => false; site.stop();
});
job('one version, signal comes back', async n => {
  const { site, p } = await start(); publish(site, 2); let cut = true; site.stuck = f => cut && f.startsWith('assets/');
  await p.open('index.html', 300); same(await p.run(shows()), all(1), `${n}: the one before, complete`);
  cut = false; site.http.closeAllConnections(); await p.open('index.html', 500); same(await p.run(shows()), all(2), `${n}: then all of the new one`); await clean(p, n); await p.close(); site.stop();
});
job('one version, in a page left open', async n => {
  const { site, p } = await start(f => (f.startsWith('assets/') ? 600 : 0)); await p.open('index.html', 500); publish(site, 2); site.stuck = f => f === 'assets/stops.js'; await p.run('window.__same=1');
  await p.run(moved); await sleep(1500); ok(await p.run(`window.__same===1&&${shows()}==='${all(1)}'`), `${n}: it stays as it is while the new one is not all here`);
  site.stuck = () => false; site.http.closeAllConnections(); await sleep(500); ok(await p.run('window.__same===1'), `${n}: and does not reload for nothing`);
  await p.run(moved); ok(await p.until(`${shows()}==='${all(2)}'`, 9000), `${n}: then it changes over by itself`); await clean(p, n); await p.close(); site.stop();
});
job('one version, the Refresh button', async n => {
  const { site, p } = await start(f => (f.startsWith('assets/') ? 600 : 0)); await p.open('index.html', 500); publish(site, 2);
  await p.run('void BeachRefresh.refresh()'); ok(await p.until(`${shows()}==='${all(2)}'`, 9000), `${n}: brings all of it`); await clean(p, n); await p.close(); site.stop();
});
job('one version, old copies on the way', async n => {
  const { site, p } = await start(); publish(site, 2); site.behind = f => (/^assets\/(stops|safe)\.js$/.test(f) ? version(1) : null);
  await p.open('index.html', 500); same(await p.run(shows()), all(2), `${n}: an old script with the new page is noticed`);
  site.behind = () => version(1); await p.open('index.html', 500); same(await p.run(shows()), all(2), `${n}: and it never goes back to an older one`); await clean(p, n); await p.close(); site.stop();
});

title('Little signal, or none');
await Promise.all(Array.from({ length: +process.env.AT_ONCE || 5 }, async () => { while (jobs.length) await jobs.shift()(); }));
await end();
