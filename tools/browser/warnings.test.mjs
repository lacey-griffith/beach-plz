// The day page saying what would go wrong, at the size of a phone: a stop
// reached after it has closed, one whose own time is past closing, and a flight
// the day gets to too late. See phones.mjs for how to run it.
// SHOTS=folder keeps a picture of each step.
import { phone, Server, record, act, at, T, ok, same, title, end, sleep } from './phones.mjs';

const json = o => ({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
const roads = asked => q => {
  const u = new URL(q.url);
  if (!/project-osrm/.test(u.host)) return null;
  asked.push(u.pathname);
  const ps = u.pathname.split('/driving/')[1].split(';').map(x => x.split(',').map(Number));
  return json({ code: 'Ok', durations: ps.map(a => ps.map(b => Math.hypot(a[0] - b[0], a[1] - b[1]) * 111 * 105)) });
};
const loose = (ids, spans = {}) => Object.fromEntries(ids.map((a, i) => [`st-${a}`, { day: 'sat2', pos: 720 + i, actId: a, span: spans[a] || 2, who: 'ann', attendees: ['ann', 'bob'] }]));
const HOURS = { open: '10:00', close: '15:00', closed: [] };
const made = (x = {}) => record({
  customActs: [act('c-book', 'Bookends', { addr: '600 Kailua Rd #126, Kailua' }), act('c-wai', 'Waimea Bay'), act('c-shop', 'Crystal shop', { addr: '131 Hekili St #108, Kailua' }), act('c-kai', 'Kailua Beach')],
  // A public park, standing in for a house.
  condoInfo: { address: '1 Example St', doorCode: '', wifi: '', wifiPw: '', pinLat: 21.3985, pinLng: -157.7335 }, openHours: { 'c-shop': HOURS }, ...x,
});
const day = "document.querySelector('.cc-col[data-day-id=\"sat2\"]')";
const says = `[...${day}.querySelectorAll('.cc-card[data-ref]')].map(c=>[c.querySelector('.nm').textContent,(c.querySelector('.cc-warn')||{}).textContent||''])`;
const text = s => `(${day}.querySelector('${s}')||{}).textContent||''`;
const open = async (r, o = {}) => {
  const asked = [], server = new Server('live'); server.put(T, r);
  const p = await phone({ server, now: '2026-12-31T20:00:00-10:00', other: roads(asked), ...o });
  Object.assign(p, { roads: asked, server });
  await p.open('index.html', 1200);
  await p.run("void(ui.curDay='sat2',renderAll())");
  return p;
};
const shot = (p, name) => (process.env.SHOTS ? p.shot(`${process.env.SHOTS}/warnings-${name}.png`) : null);

title('A stop reached after it has closed');
{
  const p = await open(made({ anytime: loose(['c-wai', 'c-kai', 'c-shop'], { 'c-wai': 10 }) }));
  ok(await p.until(`${day}.querySelector('.cc-warn')`), 'the day page says so');
  const first = await p.run(says);
  ok(/^Closes at 3pm, and you'd get there around/.test(first[2][1]) && !first[0][1] && !first[1][1], `on the stop it is about, and only there (${JSON.stringify(first)})`);
  ok(/set off around 9am/.test(await p.run(text('.cc-warn-why'))), 'and how it was worked out');
  const fits = await p.run(`[...${day}.querySelectorAll('.cc-warn,.cc-warn-why')].map(e=>{const r=e.getBoundingClientRect(),c=(e.closest('.cc-card')||${day}).getBoundingClientRect();return r.height>0&&r.left>=c.left&&r.right<=c.right&&r.bottom<=c.bottom&&r.right<=innerWidth})`);
  ok(fits.length === 2 && fits.every(Boolean), 'inside its card, and inside the screen');
  ok(p.roads.length === 1, `the roads are asked for once (${p.roads.length})`);
  ok(!p.roads.some(x => /157\.733|21\.398/.test(x)), 'and never with where they are staying');
  await shot(p, 'closed');
  await p.run('renderAll()'); await sleep(300);
  same(await p.run(says), first, 'drawn again, it still says so'); same(p.roads.length, 1, 'without asking again');
  // Made shorter the way anyone would: tap the stop, Edit, Length, Save.
  await p.run(`${day}.querySelector('.cc-card .nm').click()`); await sleep(400);
  await p.run("[...document.querySelectorAll('button')].find(b=>b.offsetParent&&/^\\s*(✎|✏️)?\\s*Edit\\s*$/.test(b.textContent)).click()"); await sleep(300);
  await p.run("void(document.getElementById('editLen').value='2')");
  await p.run("[...document.querySelectorAll('.dm-btn')].find(b=>b.offsetParent&&b.textContent.trim()==='Save').click()"); await sleep(500);
  ok((await p.run(says)).every(x => !x[1]) && !(await p.run(text('.cc-warn-why'))), `a shorter stop before it clears the warning (${JSON.stringify(await p.run(says))})`);
  same(await p.broke(), [], 'nothing broke');
  await p.close();
}
title('A stop whose own time is the trouble');
{
  const r = made(); r.placed.sat2 = { ...at('c-book', 0), ...at('c-shop', 15, 3) };
  const p = await open(r);
  ok(await p.until(`${day}.querySelector('.cc-warn')`), 'the day page says so');
  same(await p.run(says), [['Bookends', "Opens at 9am, and it's planned for 8am"], ['Crystal shop', "Closes at 3pm, and it's planned for 3:30pm"]], 'before it opens, and after it closes');
  await shot(p, 'timed');
  same(await p.broke(), [], 'nothing broke');
  await p.close();
}
title('A flight to catch, on the day itself');
{
  const r = made({ anytime: loose(['c-wai', 'c-kai', 'c-shop'], { 'c-wai': 8 }), flights: [{ id: 'f2', date: '2027-01-02', from: 'HNL', to: 'AUS', num: 'X2', dep: '18:55', arr: '07:20', nextDay: true, who: ['ann', 'bob'] }] });
  const p = await open(r, { now: '2027-01-02T12:05:00-10:00' });
  ok(await p.until(`${day}.querySelector('.cc-late')`), 'the day page says so, above the stops');
  ok(/6:55pm flight/.test(await p.run(text('.cc-late'))) && /by .*pm|Head to|drop a stop/.test(await p.run(text('.cc-late'))), `with when to leave (${await p.run(text('.cc-late'))})`);
  ok(/Tick off stops/.test(await p.run(text('.cc-warn-why'))), 'and that ticking off keeps it right');
  await shot(p, 'flight');
  const before = p.server.files[T].text;
  await p.run("BeachMap.open('sat2')"); await p.until("document.querySelector('.tmap-late')");
  same(await p.run("document.querySelector('.tmap-late').textContent"), await p.run(text('.cc-late')), 'in the same words as the map');
  ok(p.server.files[T].text === before, 'and nothing was saved');
  await p.close();
}
title('No signal for the roads');
{
  const p = await open(made({ anytime: loose(['c-wai', 'c-kai', 'c-shop'], { 'c-wai': 10 }) }), { other: () => null });
  ok(await p.until(`${day}.querySelector('.cc-warn')`, 12000), 'it goes by a guess at the drives');
  await p.close();
}
await end();
