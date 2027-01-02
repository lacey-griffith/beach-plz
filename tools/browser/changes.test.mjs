// Backups, skipped stops and the list of who changed what, on pretend phones: see
// phones.mjs for how to run it.
//   SHOTS=/a/folder                   keeps pictures of it
//   OLD_DIRS=/a/copy/of/an/older/version[,/another]   one of the phones runs that
import { phone, Server, record, at, act, T, sleep, ok, same, title, end } from './phones.mjs';

const NOW = '2026-12-31T10:00:00-10:00', shot = (p, n) => (process.env.SHOTS ? p.shot(`${process.env.SHOTS}/${n}.png`) : null);
const soon = async (f, ms = 9000) => { const stop = Date.now() + ms; while (Date.now() < stop) { if (f()) return true; await sleep(80); } return f(); };
const card = name => `[...document.querySelectorAll('.cc-col:not(.cc-off) .cc-card')].find(c=>c.querySelector('.nm').textContent===${JSON.stringify(name)})`;
const tap = (name, what) => `(()=>{const b=${card(name)}.querySelector(${JSON.stringify(what)});b.click()})()`;
const has = (name, what) => `!!${card(name)}?.querySelector(${JSON.stringify(what)})`;
const says = sel => `[...document.querySelectorAll(${JSON.stringify(sel)})].map(e=>e.textContent.replace(/\\s+/g,' ').trim())`;
const made = (over, kind = 'live') => { const s = new Server(kind); s.put(T, record(over)); return s; };
const open = async (s, who, x = {}) => { const p = await phone({ server: s, who, now: NOW, ...x }); await p.open('index.html', 900); return p; };
const fine = async (...ps) => { for (const p of ps) { same(await p.broke(), [], 'nothing broke'); await p.close(); } };

title('Skip: one tap on the day itself, and one tap back');
{
  const s = made(), a = await open(s, 'ann'), stop = () => s.get(T).placed.thu31[6];
  ok(await a.run(has('Tea room', '.cc-act[data-to=skip]')), 'a stop of today has Skip');
  await shot(a, 'today'); await a.run(tap('Tea room', '.cc-act'));
  ok(await soon(() => stop().skip === true && s.get(T).placed.thu31[7].skip === true), 'saved, in every half hour it fills');
  ok(await a.run(`${card('Tea room')}.classList.contains('skip')&&/Skipped/.test(${card('Tea room')}.textContent)`), 'it stays on the day and says so');
  await a.run(tap('Tea room', '.cc-act')); ok(await soon(() => !stop().skip), 'put back');
  ok(await soon(() => Object.keys(s.get(T).changes).length === 0), 'and a change of mind leaves nothing in the list');
  await a.run(tap('Tea room', '.cc-act')); await soon(() => stop().skip); await a.run(tap('Tea room', '.cc-done'));
  ok(await soon(() => stop().done === true && !stop().skip), 'ticking it says it happened after all');
  ok(await a.run(`!(${has('Tea room', '.cc-act')})`), 'and there is nothing to skip any more');
  await a.run(`void(()=>{ui.curDay='fri1';addAnytime('fri1','c-gar')})()`); await sleep(300);
  ok(await a.run(`(${has('Botanical garden', '.cc-done')})&&!(${has('Botanical garden', '.cc-act')})`), 'another day has no Skip on its cards');
  await fine(a);
}

title('Backup: from the details, and made the plan with one tap');
{
  const s = made({ anytime: { 'st-din': { day: 'thu31', pos: 1100, actId: 'c-gar', span: 3, who: 'ann', attendees: ['ann'], meal: 'dinner' } } }), a = await open(s, 'ann'), e = () => s.get(T).anytime['st-din'];
  await a.run(`${card('Botanical garden')}.click()`); await sleep(250);
  same(await a.run(`[...document.querySelectorAll('.st-pick button')].map(b=>b.textContent+(b.getAttribute('aria-pressed')==='true'?'*':''))`), ['Plan*', 'Backup', 'Done', 'Skipped'], 'one choice of four');
  await a.run(`document.querySelectorAll('.st-pick button')[1].click()`); ok(await soon(() => e().backup === true), 'saved as a backup');
  ok(await a.run(`document.querySelectorAll('.st-pick button')[1].getAttribute('aria-pressed')==='true'&&document.getElementById('detailModal').style.display!=='none'`), 'and the details stay open on it');
  await shot(a, 'details'); await a.run('closeDetailModal()');
  ok((await a.run(says('.cc-col:not(.cc-off) .dinner-plan'))).includes('Botanical garden · Backup'), 'dinner says it is a backup');
  await a.run(tap('Botanical garden', '.cc-done')); await soon(() => e().done); await a.run(tap('Botanical garden', '.cc-done'));
  ok(await soon(() => e().done === false && e().backup === true), 'ticked and unticked, it is a backup again');
  const day = `JSON.stringify(mapDay('thu31').stops.find(x=>x.ref==='st-din'))`; let d = JSON.parse(await a.run(day)); ok(d.off === 'Backup' && d.still === true, 'the map is told to leave it out');
  await a.run(tap('Botanical garden', '.cc-act')); ok(await soon(() => !e().backup), 'Use it makes it part of the plan'); d = JSON.parse(await a.run(day)); ok(!d.off && !d.still, 'and the map counts it');
  await a.run(`void setStatus('thu31','st-din','skip')`); await a.run(`void moveAnytime('thu31','st-din','fri1','c-gar')`);
  ok(await soon(() => e().day === 'fri1' && !e().skip), 'moved to another day, it is not skipped there');
  await a.run(`void setStatus('fri1','st-din','backup')`); await a.run(`void removeAct('fri1','st-din',3,'c-gar')`); await soon(() => !e());
  ok(!('backup' in s.get(T).shelved['c-gar']), 'back in ideas it is only an idea');
  await fine(a);
}

title('Using a backup on a day it is closed');
{
  const r = record({ customActs: [act('c-kcc', "KCC Farmers' Market"), act('c-skull', 'Skull-Face Books & Vinyl')], anytime: { 'st-sk': { day: 'sun3', pos: 1100, actId: 'c-skull', span: 2, who: 'ann', attendees: ['ann'], backup: true } } });
  r.placed.sun3 = at('c-kcc', 2, 2, { backup: true });
  const s = new Server('live'); s.put(T, r);
  const a = await open(s, 'ann', { now: '2027-01-02T09:00:00-10:00' }), kcc = () => s.get(T).placed.sun3[2], box = `(document.getElementById('closedBox')||{}).textContent||''`;
  const press = t => a.run(`[...document.querySelectorAll('#closedBox button')].find(b=>b.textContent===${JSON.stringify(t)}).click()`);
  // On top of whatever is open, and inside the screen.
  const seen = `(()=>{const c=document.querySelector('.closed-box'),r=c.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&c.scrollWidth<=c.clientWidth&&c.contains(document.elementFromPoint(r.left+r.width/2,r.top+30))})()`;
  await a.run("void(ui.curDay='sun3',renderAll(),syncFab())"); await sleep(900);
  await a.run(tap("KCC Farmers' Market", '.cc-act')); await sleep(300);
  ok(/^Closed on Sun/.test(await a.run(box)) && /still a backup/.test(await a.run(box)) && !/anyway|moved/.test(await a.run(box)), `it says it is closed (${await a.run(box)})`);
  await shot(a, 'use-closed'); await press('OK'); await sleep(700); ok(kcc().backup === true, 'and it stays a backup');
  await a.run(tap('Skull-Face Books & Vinyl', '.cc-act')); await sleep(300);
  ok(/Probably closed on Sun/.test(await a.run(box)) && /Keep as backup/.test(await a.run(box)), 'with hours that are not certain, it asks'); await shot(a, 'use-unsure');
  await press('Use it anyway'); ok(await soon(() => !s.get(T).anytime['st-sk'].backup), 'and does as it is told');
  await a.run(`${card("KCC Farmers' Market")}.click()`); await sleep(300);
  await a.run(`document.querySelectorAll('.st-pick button')[0].click()`); await sleep(300);
  ok(await a.run(seen), 'from the details too, on top of them'); await shot(a, 'use-details');
  await press('These hours are wrong'); await a.run("void([...document.querySelectorAll('#closedBox input')].forEach((x,i)=>{x.value=['07:00','17:00'][i]}))");
  await press('Save hours'); ok(await soon(() => !kcc().backup), 'hours put right, it is in the plan');
  ok(await a.run(`document.querySelectorAll('.st-pick button')[0].getAttribute('aria-pressed')==='true'&&!document.getElementById('closedBox')`), 'and the details say so');
  await a.run('closeDetailModal()'); await a.run(`document.querySelector('.cc-col:not(.cc-off) .ch-open')?.textContent`);
  same(Object.values(s.get(T).changes).length, 2, 'a line for each of the two');
  await fine(a);
}

title('The map: two dinners and a flight');
{
  const din = (id, pos) => ({ day: 'sat2', pos, actId: id, span: 4, who: 'ann', attendees: ['ann'] });
  const s = made({ customActs: [act('c-bay', 'Hanauma Bay', { dur: 6 }), act('c-one', 'Lanikai Beach'), act('c-two', 'Haleiwa Town')],
    placed: { wed30: {}, thu31: {}, fri1: {}, sat2: {}, sun3: {} }, anytime: { 'st-bay': { ...din('c-bay', 600), span: 6 }, 'st-one': din('c-one', 900), 'st-two': din('c-two', 901) },
    flights: [{ id: 'f2', date: '2027-01-02', from: 'HNL', to: 'AUS', num: 'X2', dep: '18:55', arr: '07:20', nextDay: true, who: ['ann'] }] });
  const a = await open(s, 'ann'), late = `document.querySelector('.tmap-late')?.textContent||''`;
  const look = async () => { await a.run(`void BeachMap.open('sat2')`); await a.until(`document.querySelectorAll('.tmap-stoprow').length>2`); await sleep(900); };
  await look(); ok(/misses|tight/.test(await a.run(late)), `with both, the flight is at risk (${await a.run(late)})`); await a.run('BeachMap.close()');
  const dayLate = `document.querySelector('.cc-col[data-day-id="sat2"] .cc-late')?.textContent||''`;
  await a.run(`void(ui.curDay='sat2',renderAll())`); ok(await a.until(`/misses|tight/.test(${dayLate})`), 'and the day page says so too');
  await a.run(`void setStatus('sat2','st-two','backup')`); ok(await a.until(`!(${dayLate})`), 'with one as a backup the day page does not'); await look();
  same(await a.run(late), '', 'with one as a backup it is not');
  const row = await a.run(`[...document.querySelectorAll('.tmap-stoprow')].find(r=>/Haleiwa/.test(r.textContent)).textContent`); ok(/Backup/.test(row) && !/No pin/.test(row), `it is still in the list, as a backup (${row})`);
  ok(/Sat, 2 stops/.test(await a.run(`document.querySelector('.tmap-day').textContent`)), 'two stops are counted'); ok(!(await a.run(`document.querySelector('.tmap-drive')?.href||''`)).includes('Haleiwa'), 'and Google Maps is not sent there'); await shot(a, 'map');
  await fine(a);
}

title('Who changed what');
{
  const s = made(), a = await open(s, 'ann'), b = await open(s, 'bob'), strip = `document.querySelector('.cc-col:not(.cc-off) .ch-open')?.textContent||''`;
  same(await a.run(strip), 'Recent changes', 'the way to the list is under the day');
  await b.run(`void removeAct('thu31',6,2,'c-tea')`); await soon(() => !s.get(T).placed.thu31[6]);
  await a.run('void loadBin()'); ok(await a.until(`/Bob moved Tea room from Thu to ideas/.test(${strip})`), `Ann's day says who did it (${await a.run(strip)})`);
  ok(!/Bob/.test(await b.run(strip)), 'and Bob is not told about himself');
  await b.run(`void moveAct('thu31',10,'fri1',8,'c-books')`); await b.run(`void setStatus('thu31',2,'done')`); await soon(() => s.get(T).placed.thu31[2].done);
  await a.run('void loadBin()'); await sleep(500); await shot(a, 'strip'); await a.run(`document.querySelector('.cc-col:not(.cc-off) .ch-open').click()`); await sleep(200); await shot(a, 'list');
  same(await a.run(says('#changesList li > div > span')), ['Bob marked Farmers market done', 'Bob moved Old bookstore from Thu to Fri', 'Bob moved Tea room from Thu to ideas'], 'the newest first');
  const undo = n => a.run(`[...document.querySelectorAll('#changesList li')].find(l=>l.textContent.includes(${JSON.stringify(n)})).querySelector('button').click()`);
  await undo('Tea room'); ok(await soon(() => s.get(T).placed.thu31[6]?.actId === 'c-tea' && !s.get(T).shelved['c-tea']), 'undo puts it back at its time, and out of ideas');
  same(s.get(T).placed.thu31[6].attendees, ['ann', 'bob'], 'with its people');
  ok(/^Ann undid Bob’s change to Tea room/.test((await a.run(says('#changesList li > div > span')))[0]), 'and that is in the list too');
  await undo('Old bookstore'); ok(await soon(() => s.get(T).placed.thu31[10]?.actId === 'c-books' && !s.get(T).placed.fri1[8]), 'and a move');
  await b.run('void loadBin()'); await sleep(400); await b.run(`void setStatus('thu31',2,'undone')`); await soon(() => s.get(T).placed.thu31[2].done === false); await a.run('void loadBin()');
  ok(await a.until(`![...document.querySelectorAll('#changesList li')].find(l=>l.textContent.includes('marked Farmers market done'))?.querySelector('button')`), 'nothing to undo once it was changed again, and an open list keeps up');
  await a.run('closeChanges()'); await a.run(`BeachViews.set('trip',false)`); await sleep(200); ok(await a.run(`!!document.querySelector('.cv-trip .ch-open')`), 'the trip view has it as well'); await shot(a, 'trip');
  await fine(a, b);
}

title('What is not a person’s doing, and what is nobody’s business');
{
  const r = record(); [6, 7].forEach(i => { r.placed.thu31[i].attendees = ['cy']; }); r.anytime['st-tide'].override = { n: 'The code is 4321' };   // put right on opening, as it always was
  const s = new Server('live'); s.put(T, r); const a = await open(s, 'ann'); await sleep(900); same(s.get(T).changes || {}, {}, 'putting a trip right is nobody’s change');
  await a.run(`void openDetailModal('thu31','st-tide',entryAt('thu31','st-tide'),getAct('c-tide'))`); await a.run(`openEditMode('thu31','st-tide')`); await a.run(`document.getElementById('editNotes').value='';saveEdit('thu31','st-tide')`);
  ok(await soon(() => Object.keys(s.get(T).changes).length === 1), 'an edit is in the list'); ok(!JSON.stringify(s.get(T).changes).includes('4321'), 'without what it said'); ok(!JSON.stringify(s.get(T)).includes('4321'), 'so a code that is taken off is gone');
  await fine(a);
}

title('Several phones at once');
for (const kind of ['live', 'repo']) {
  const s = made({}, kind); s.delay = () => 60 + Math.random() * 250; const ps = await Promise.all(['ann', 'bob', 'cy'].map(w => open(s, w)));
  await Promise.all([ps[0].run(`void setStatus('thu31',2,'skip')`), ps[1].run(`void setStatus('thu31',6,'backup')`), ps[2].run(`void setStatus('thu31','st-tide','skip')`)]);
  const all = () => { const q = s.get(T), c = Object.values(q.changes || {}); return q.placed.thu31[2].skip && q.placed.thu31[6].backup && q.anytime['st-tide'].skip && c.length === 3 && new Set(c.map(x => x.who)).size === 3; };
  ok(await soon(all, 20000), `${kind}: every mark is there, with a line from each`);
  // One phone's save can still land on another's here. Each looks again 3, 10 and 25 seconds after its own (assets/saves.js).
  let since = all() ? Date.now() : 0; for (const stop = Date.now() + 45000; Date.now() < stop && !(since && Date.now() - since > 12000); await sleep(80)) since = all() ? since || Date.now() : 0;
  ok(since && Date.now() - since > 12000, `${kind}: and stays`); await fine(...ps);
}

title('No signal');
{
  const s = made(), a = await open(s, 'ann'); a.offline = true; await a.run(tap('Tea room', '.cc-act')); await sleep(400); await a.page.close(); a.page = null; a.offline = false; await a.open('index.html', 900);
  ok(await soon(() => s.get(T).placed.thu31[6].skip && Object.keys(s.get(T).changes).length === 1), 'a skip made without a signal is there later, with its line'); await fine(a);
}

title('A page from Dec 28 or before saves over it');
{
  const s = made(), a = await open(s, 'ann'); await a.run(`void setStatus('thu31',2,'skip')`); await a.run(`void setStatus('thu31',6,'done')`); await soon(() => s.get(T).placed.thu31[6].done && s.get(T).placed.thu31[2].skip); await sleep(3000);
  const r = s.get(T); Object.values(r.placed).forEach(d => Object.keys(d).forEach(k => { const { actId, isStart, span, who, attendees } = d[k]; d[k] = { actId, isStart, span, who, attendees }; })); s.put(T, r);   // what such a page sends
  await a.run('void loadBin()'); ok(await soon(() => s.get(T).placed.thu31[2].skip === true && s.get(T).placed.thu31[6].done === true), 'the next newer page puts the marks back'); same(Object.keys(s.get(T).changes).length, 2, 'and nobody is said to have done it'); await fine(a);
}
for (const site of (process.env.OLD_DIRS || '').split(',').filter(Boolean)) {
  const s = made(), name = site.split('/').pop(), a = await open(s, 'ann'), old = await open(s, 'bob', { site });
  await a.run(`void setStatus('thu31',2,'skip')`); await a.run(`void setStatus('thu31','st-tide','backup')`); await a.run(`void setStatus('thu31',6,'done')`); await soon(() => s.get(T).placed.thu31[6].done); await sleep(300);
  await old.run(`void(()=>{state.dayNotes.fri1='From an old page';saveBin()})()`); await soon(() => s.get(T).dayNotes.fri1); await a.run('void loadBin()');
  const all = () => { const q = s.get(T); return q.placed.thu31[2]?.skip === true && q.anytime['st-tide']?.backup === true && q.placed.thu31[6]?.done === true && Object.keys(q.changes || {}).length === 3 && q.dayNotes.fri1; };
  ok(await soon(all, 15000), `${name}: marks and list are still there after it saved`); await old.page.close(); old.page = null; await old.open('index.html', 1500); await a.run('void loadBin()'); ok(await soon(all, 9000), `${name}: and after it was opened again`);
  await a.close(); await old.close();
}
await end();
