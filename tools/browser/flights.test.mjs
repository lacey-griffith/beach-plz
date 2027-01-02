// The time the crew plans to be at the airport: set on the flight, kept when two
// phones save at once, and what the warnings go by. See phones.mjs for how to run
// it. SHOTS=folder keeps a picture of each step.
import { phone, Server, record, act, T, ok, same, title, end, sleep } from './phones.mjs';

const json = o => ({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
const other = q => {
  const u = new URL(q.url);
  if (!/project-osrm/.test(u.host)) return null;
  const ps = u.pathname.split('/driving/')[1].split(';').map(x => x.split(',').map(Number));
  return json({ code: 'Ok', durations: ps.map(a => ps.map(b => Math.hypot(a[0] - b[0], a[1] - b[1]) * 111 * 105)) });
};
const OUT = { id: 'f2', date: '2027-01-02', from: 'HNL', to: 'AUS', num: 'X2', dep: '18:55', arr: '07:20', nextDay: true, who: ['ann', 'bob'], note: 'Two bags' };
const made = (flight = {}, spans = {}) => {
  const ids = ['c-kai', 'c-cof'];
  const r = record({
    customActs: [act('c-kai', 'Kailua Beach'), act('c-cof', 'Waikiki Brewing Company', { addr: '1945 Kalākaua Ave' })],
    anytime: Object.fromEntries(ids.map((a, i) => [`st-${a}`, { day: 'sat2', pos: 720 + i, actId: a, span: spans[a] || 2, who: 'ann', attendees: ['ann', 'bob'] }])),
    condoInfo: { address: '1 Example St', doorCode: '', wifi: '', wifiPw: '', pinLat: 21.3985, pinLng: -157.7335 },   // a public park, standing in for a house
  });
  r.flights.push({ ...OUT, ...flight });
  return r;
};
const NOON = '2027-01-02T12:05:00-10:00', MORNING = '2027-01-01T09:00:00-10:00';
const shot = (p, name) => (process.env.SHOTS ? p.shot(`${process.env.SHOTS}/flights-${name}.png`) : null);
const soon = async (f, ms = 12000) => { const stop = Date.now() + ms; while (Date.now() < stop) { if (f()) return true; await sleep(100); } return f(); };
const saved = s => s.get(T).flights.find(f => f.id === 'f2');
const lists = async (s, who = 'ann') => { const p = await phone({ server: s, who, now: MORNING }); await p.open('lists.html#flights', 1000); await p.until("document.querySelectorAll('.fl-flight').length===2"); return p; };
const card = "[...document.querySelectorAll('.fl-flight')].find(c=>/AUS/.test(c.textContent))";
const tap = (p, label) => p.run(`[...${card}.querySelectorAll('button')].find(b=>b.textContent==='${label}').click()`);
const save = p => p.run("document.getElementById('flSave').click()");
const put = (p, id, v) => p.run(`void(document.getElementById('${id}').value='${v}')`);

title('Setting it, on the flight');
{
  const s = new Server('live'); s.put(T, made()); const p = await lists(s);
  ok(!/At the airport/.test(await p.run(`${card}.textContent`)), 'nothing is made up for a flight without one');
  await tap(p, 'Set airport time'); await sleep(500);
  ok(await p.run("document.activeElement.id==='flBe'"), 'one tap from the flight goes to the box for it');
  ok(await p.run("(()=>{const r=document.getElementById('flBe').getBoundingClientRect();return r.height>=44&&r.right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth})()"), 'which is big enough to tap, and fits');
  await shot(p, 'form');
  for (const [t, why] of [['05:30', 'AM for PM'], ['18:55', 'as it leaves'], ['19:10', 'after it has left']]) { await put(p, 'flBe', t); await save(p); ok(/before it departs/.test(await p.run("document.getElementById('flErr').textContent")), `${why} is asked about, not saved`); }
  await put(p, 'flBe', '17:30'); await save(p);
  ok(await soon(() => saved(s).beThere === '17:30'), 'saved');
  same({ ...saved(s), beThere: undefined }, { ...OUT }, 'and nothing else about the flight is changed');
  ok(/At the airport by5:30 PM/.test(await p.run(`${card}.textContent`)) && !/Set airport time/.test(await p.run(`${card}.textContent`)), 'the card shows it');
  await shot(p, 'card');
  await tap(p, 'Edit'); await put(p, 'flBe', ''); await save(p);
  ok(await soon(() => !saved(s).beThere), 'and it can be taken off again');
  same(await p.broke(), [], 'nothing broke'); await p.close();
}
for (const kind of ['live', 'repo']) {
  title(`Two phones, one flight (${kind})`);
  const s = new Server(kind); s.put(T, made()); s.delay = () => 80 + Math.random() * 250;
  const a = await lists(s, 'ann'), b = await lists(s, 'bob');
  await tap(a, 'Edit'); await tap(b, 'Edit'); await sleep(200);
  await put(a, 'flBe', '17:30'); await put(b, 'flNote', 'Three bags');
  await Promise.all([save(a), save(b)]);
  ok(await soon(() => saved(s).beThere === '17:30' && saved(s).note === 'Three bags', 20000), `both changes are kept (${JSON.stringify(saved(s))})`);
  await tap(b, 'Edit'); await sleep(200);   // open here, while it is changed there
  await tap(a, 'Edit'); await put(a, 'flBe', '17:15'); await save(a); await soon(() => saved(s).beThere === '17:15'); await sleep(1500);
  await put(b, 'flNum', 'X22'); await save(b);
  ok(await soon(() => saved(s).num === 'X22') && saved(s).beThere === '17:15', `a form left open doesn't put the old time back (${saved(s).beThere})`);
  for (const p of [a, b]) { same(await p.broke(), [], 'nothing broke'); await p.close(); }
}
const day = "document.querySelector('.cc-col[data-day-id=\"sat2\"]')";
const plan = async r => { const s = new Server('live'); s.put(T, r); const p = await phone({ server: s, now: NOON, other }); await p.open('index.html', 1500); await p.run("void(ui.curDay='sat2',renderAll())"); await sleep(2500); return Object.assign(p, { server: s }); };
const late = p => p.run(`(${day}.querySelector('.cc-late')||{}).textContent||''`);

title('What the warnings go by');
{
  // The same day, in time for an hour and a half ahead or not by when they said.
  const SPANS = { 'c-kai': 5, 'c-cof': 3 };
  const plain = await plan(made({}, SPANS)), said = await plan(made({ beThere: '16:30' }, SPANS)), easy = await plan(made({ beThere: '18:30' }, { 'c-kai': 6, 'c-cof': 3 })), tight = await plan(made({}, { 'c-kai': 6, 'c-cof': 3 }));
  ok(!(await late(plain)), `with nothing set, the day is in time (${await late(plain)})`);
  const words = await late(said);
  ok(/^This day gets you to the airport after 4:30pm/.test(words) && /for your 6:55pm flight/.test(words) && /Leave Waikiki Brewing Company by (3:45|4|4:15)pm|drop a stop/.test(words), `with a time set, it is held to that, and says when to leave (${words})`);
  ok(/tight for your 6:55pm flight/.test(await late(tight)) && !(await late(easy)), `and a later time of their own is theirs to choose (${await late(tight)} / ${await late(easy)})`);
  same(await said.run(`${day}.querySelector('.cc-be').textContent`), 'At the airport by 4:30 PM', 'the flight on the day page shows it');
  ok(await said.run(`(()=>{const a=${day}.querySelector('.cc-be').getBoundingClientRect(),c=${day}.querySelector('.cc-flight').getBoundingClientRect();return a.height>0&&a.right<=c.right&&a.bottom<=c.bottom})()`), 'inside its card');
  ok(/at the airport by 4:30 PM/.test(await said.run(`${day}.querySelector('.cc-flight a.nm').getAttribute('aria-label')`)), 'and it is read out');
  ok(!(await plain.run(`${day}.querySelector('.cc-be')`)), 'and nothing when it is not set');
  await shot(said, 'day');
  await said.run("BeachMap.open('sat2')"); await said.until("document.querySelector('.tmap-late')");
  same(await said.run("document.querySelector('.tmap-late').textContent"), words, 'the map says the same');
  ok(/6:55pm flight to AUS, at the airport by 4:30pm/.test(await said.run("document.querySelector('.tmap-body').textContent")), 'and shows the time where the day ends');
  await shot(said, 'map');
  for (const p of [plain, said, easy, tight]) { same(await p.broke(), [], 'nothing broke'); await p.close(); }
}
title('A flight moved since');
{
  const p = await plan(made({ dep: '12:00', beThere: '17:30' }));
  ok(!(await p.run(`${day}.querySelector('.cc-be')`)), 'a time that is now after it leaves is not used');
  same(await p.run("[flightAhead({dep:'00:30',beThere:'22:30'}),flightAhead({dep:'18:55',beThere:'17:30'}),flightAhead({dep:'18:55',beThere:''}),flightAhead({dep:'',beThere:'17:30'})]"), [120, 85, null, null], 'and past midnight it is the evening before');
  await p.close();
}
await end();
