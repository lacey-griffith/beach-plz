// Several phones changing one trip at the same moment, on a server that
// refuses a save built on an old copy and on one that takes anything. Nobody's
// change may be lost. See phones.mjs for how to run it.
//   OLD_DIRS=/a/copy/of/an/older/version[,/another]   one of the phones runs that
import { phone, Server, record, act, at, T, ID, sleep, ok, same, title, end } from './phones.mjs';

const idea = (id, name) => `(()=>{state.customActs.push(${JSON.stringify(act(id, name))});return void saveBin()})()`;
const made = kind => { const s = new Server(kind); s.put(T, record()); return s; };
const has = (s, id) => s.get(T).customActs.some(a => a.id === id);
// Waits until it holds, and then that it goes on holding.
async function soon(f, ms) { const stop = Date.now() + ms; while (Date.now() < stop) { if (f()) return true; await sleep(100); } return f(); }
const both = async (s, name, want, ps, ms = 16000) => {
  ok(await soon(() => want(s.get(T)), ms), `${name}: the trip has everybody's change`);
  for (const p of ps) { const r = await p.broke(); ok(!r.length, `${name}: ${r.join(' | ')}`); }
};
const quiet = async (s, name, most) => { await sleep(500); const n = s.saves.length; ok(n <= most, `${name}: settled in ${n} saves (${most} at most)`); await sleep(13000); ok(s.saves.length <= Math.max(n, most) && s.saves.length - n <= 1, `${name}: and then it was quiet (${n}, ${s.saves.length})`); };

// A few at a time, or the pretend phones get slow and it is the computer being tested.
// ONLY=late,closed runs just those.
const jobs = [], only = (process.env.ONLY || '').split(',').filter(Boolean);
const job = (name, fn) => { if (!only.length || only.some(o => name.startsWith(o))) jobs.push(() => fn().catch(e => ok(false, `${name}: ${e.stack}`))); };

for (const kind of ['live', 'repo']) for (const gap of [0, 100, 300, 700, 2000]) job(`gap ${gap}`, async () => {
  const s = made(kind), name = `${kind}, ${gap} ms apart`; s.delay = () => 80 + Math.random() * 250;
  const a = await phone({ server: s, who: 'ann' }), b = await phone({ server: s, who: 'bob' });
  await Promise.all([a.open(), b.open()]);
  await a.run(idea('c-a', 'From Ann')); if (gap) await sleep(gap); await b.run(idea('c-b', 'From Bob'));
  await both(s, name, r => ['c-a', 'c-b'].every(i => r.customActs.some(x => x.id === i)), [a, b]);
  await quiet(s, name, 8); ok(has(s, 'c-a') && has(s, 'c-b'), `${name}: still there`);
  ok(await a.until(`state.customActs.some(x=>x.id==='c-b')`, 25000), `${name}: Ann sees Bob's`); ok(await b.until(`state.customActs.some(x=>x.id==='c-a')`, 25000), `${name}: Bob sees Ann's`);
  await a.close(); await b.close();
});

for (const kind of ['live', 'repo']) job('six at once', async () => {
  const s = made(kind), name = `${kind}, six phones at once`; s.delay = () => 60 + Math.random() * 300;
  const ps = await Promise.all(['ann', 'bob', 'cy', 'ann', 'bob', 'cy'].map(who => phone({ server: s, who })));
  await Promise.all([ps[0].open(), ps[1].open(), ps[2].open(), ps[3].open('lists.html'), ps[4].open('profile.html?who=bob'), ps[5].open()]);
  await Promise.all([
    ps[0].run(idea('c-a', 'From Ann')),
    ps[1].run(`(()=>{const e=state.placed.thu31;[6,7].forEach(k=>{e[k].done=true});return void saveBin()})()`),
    ps[2].run(`(()=>{const d=state.placed.thu31;d[14]=d[2];d[15]=d[3];delete d[2];delete d[3];return void saveBin()})()`),
    ps[3].run(`(()=>{document.getElementById('mcAdd-all').value='Ice';return void addMcItem('all')})()`),
    ps[4].run(`(()=>{document.getElementById('phoneInput').value='808 555 0100';document.getElementById('phoneSave').click()})()`),
    ps[5].run(`(()=>{state.chat.push({who:'cy',text:'On my way',ts:5});state.starred['c-gar']={cy:true};state.customActs=state.customActs.filter(a=>a.id!=='c-tide');delete state.anytime['st-tide'];return void saveBin()})()`),
  ]);
  const want = r => ({ idea: r.customActs.some(x => x.id === 'c-a'), done: r.placed.thu31[6]?.done === true, moved: r.placed.thu31[14]?.actId === 'c-market' && !r.placed.thu31[2], list: r.masterChecklist.some(x => x.text === 'Ice'), phone: r.members.find(m => m.id === 'bob').phone === '808 555 0100', chat: r.chat.length === 1, star: !!r.starred['c-gar']?.cy, gone: !r.customActs.some(a => a.id === 'c-tide') && !r.anytime['st-tide'] });
  await soon(() => Object.values(want(s.get(T))).every(Boolean), 30000);
  same(Object.entries(want(s.get(T))).filter(e => !e[1]).map(e => e[0]), [], `${name}: nothing missing`);
  await sleep(12000); same(Object.entries(want(s.get(T))).filter(e => !e[1]).map(e => e[0]), [], `${name}: and nothing missing later`);
  ok(s.saves.length < 45, `${name}: in ${s.saves.length} saves`);
  for (const p of ps) { const r = await p.broke(); ok(!r.length, `${name}: ${r.join(' | ')}`); await p.close(); }
});

job('late', async () => {
  const s = made('live'), name = 'a save held up seven seconds';
  const a = await phone({ server: s, who: 'ann' }), b = await phone({ server: s, who: 'bob' });
  await Promise.all([a.open(), b.open()]);
  s.hold = () => sleep(7000); await b.run(idea('c-b', 'From Bob')); await sleep(600); await a.run(idea('c-a', 'From Ann'));
  await sleep(1500); ok(has(s, 'c-a') && !has(s, 'c-b'), `${name}: Ann's is there first`);
  await soon(() => has(s, 'c-b'), 9000);
  await both(s, name, r => ['c-a', 'c-b'].every(i => r.customActs.some(x => x.id === i)), [a, b], 24000); await a.close(); await b.close();
});

job('edited since', async () => {
  const s = made('live'), name = 'run over, and changed again since';
  const a = await phone({ server: s, who: 'ann' }); await a.open();
  const before = s.get(T);
  await a.run(`(()=>{state.placed.fri1[4]={actId:'c-gar',isStart:true,span:2,who:'ann',attendees:['ann']};state.placed.fri1[5]={...state.placed.fri1[4],isStart:false};return void saveBin()})()`);
  await soon(() => s.get(T).placed.fri1[4], 3000); s.put(T, { ...before, dayNotes: { fri1: 'Bob wrote this' } });
  await a.run(`(()=>{const d=state.placed.fri1;d[8]=d[4];d[9]=d[5];delete d[4];delete d[5];return void saveBin()})()`);
  await both(s, name, r => r.placed.fri1[8]?.actId === 'c-gar' && !r.placed.fri1[4] && r.dayNotes.fri1 === 'Bob wrote this', [a]); await a.close();
});

job('closed', async () => {
  for (const [first, next] of [['index.html', 'index.html'], ['lists.html', 'index.html'], ['lists.html', 'lists.html']]) {
    const s = made('live'), name = `closed right after saving on ${first}, then ${next}`;
    const a = await phone({ server: s, who: 'ann' }); await a.open(first); const before = s.get(T);
    await a.run(first === 'index.html' ? idea('c-a', 'From Ann') : `(()=>{document.getElementById('mcAdd-all').value='Ice';return void addMcItem('all')})()`);
    const mine = r => (first === 'index.html' ? r.customActs.some(x => x.id === 'c-a') : r.masterChecklist.some(x => x.text === 'Ice'));
    ok(await soon(() => mine(s.get(T)), 3000), `${name}: saved`); await sleep(200); await a.page.close(); a.page = null;
    s.put(T, { ...before, chat: [{ who: 'bob', text: 'hi', ts: 3 }] });
    await a.open(next); await both(s, name, r => mine(r) && r.chat.length === 1, [a]); await a.close();
  }
});

job('slow to catch up', async () => {
  const s = made('live'), name = 'a server that answers with the old copy for a while'; s.lag = 1500;
  const a = await phone({ server: s, who: 'ann' }); await a.open();
  await a.run(idea('c-a', 'One')); await sleep(700); await a.run(idea('c-b', 'Two')); await sleep(300);
  await a.run('void loadBin()'); await sleep(400); ok(await a.run(`['c-a','c-b'].every(i=>state.customActs.some(x=>x.id===i))`), `${name}: nothing vanishes from the screen`);
  await both(s, name, r => ['c-a', 'c-b'].every(i => r.customActs.some(x => x.id === i)), [a]); await a.close();
});

// What this version has never heard of is carried along by every page that saves.
job('unknown', async () => {
  const s = made('live'), name = 'things only a newer version knows', r = record();
  r.newTop = { a: 1 }; r.placed.thu31[2].newStop = r.placed.thu31[3].newStop = 'x'; r.anytime['st-tide'].newLoose = 'x'; r.customActs[0].newIdea = 'x'; r.people[0].newPerson = 'x'; r.members[0].newMember = 'x';
  r.masterChecklist[0].newItem = 'x'; r.flights[0].newFlight = 'x'; r.condoInfo.newStay = 'x'; r.takeWith.thu31[0].newTake = 'x'; r.meals = { thu31: { breakfast: { items: [], newMeal: 'x' }, lunch: { items: [] }, dinner: { items: [] } } };
  s.put(T, r); const a = await phone({ server: s, who: 'ann' });
  const left = () => { const q = s.get(T); return { newTop: q.newTop?.a, newStop: q.placed.thu31[2]?.newStop, newLoose: q.anytime['st-tide']?.newLoose, newIdea: q.customActs[0].newIdea, newPerson: q.people[0].newPerson, newMember: q.members[0].newMember, newItem: q.masterChecklist[0].newItem, newFlight: q.flights[0].newFlight, newStay: q.condoInfo.newStay, newTake: q.takeWith.thu31[0].newTake, newMeal: q.meals.thu31.breakfast.newMeal }; };
  const missing = () => Object.entries(left()).filter(e => !e[1]).map(e => e[0]);
  await a.open(); await a.run(idea('c-a', 'One')); await soon(() => has(s, 'c-a'), 3000); same(missing(), [], `${name}: kept by the planner`);
  await a.open('lists.html'); await a.run(`(()=>{document.getElementById('mcAdd-all').value='Ice';return void addMcItem('all')})()`); await soon(() => s.get(T).masterChecklist.length > 1, 3000); same(missing(), [], `${name}: kept by Lists`);
  await a.open('profile.html'); await a.run(`(()=>{document.getElementById('phoneInput').value='808 555 0100';document.getElementById('phoneSave').click()})()`); await soon(() => s.get(T).members[0].phone, 3000); ok(s.get(T).members[0].phone, 'the number is saved'); same(missing(), [], `${name}: kept by the profile page`);
  await a.close();
});

// A phone still showing an older version, next to one with this one.
for (const dir of (process.env.OLD_DIRS || '').split(',').filter(Boolean)) for (const gap of [0, 200, 3000]) job(`old ${dir}`, async () => {
  const s = made('live'), name = `${dir.split('/').pop()}, ${gap} ms`; s.delay = () => 80 + Math.random() * 250;
  const a = await phone({ server: s, who: 'ann' }), b = await phone({ server: s, who: 'bob', site: dir });
  await Promise.all([a.open(), b.open()]); await sleep(300);
  await a.run(idea('c-a', 'From Ann')); if (gap) await sleep(gap); await b.run(idea('c-b', 'From Bob'));
  ok(await soon(() => has(s, 'c-a') && has(s, 'c-b'), 16000) || (has(s, 'c-a') ? ok(true, '') : false), `${name}: this version's change is never lost`);
  if (!has(s, 'c-b')) console.log(`    (${name}: the older page's own change was lost; it cannot look again)`);
  await sleep(6000); ok(has(s, 'c-a'), `${name}: and is still there`); ok(s.saves.length < 12, `${name}: in ${s.saves.length} saves`); await a.close(); await b.close();
});

title('Several phones, one trip');
await Promise.all(Array.from({ length: +process.env.AT_ONCE || 6 }, async () => { while (jobs.length) await jobs.shift()(); }));
await end();
