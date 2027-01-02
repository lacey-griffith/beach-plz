// A day on the map, at the size of a phone: one stop far from the rest, one
// with no pin, and a flight to catch. See phones.mjs for how to run it.
// SHOTS=folder keeps a picture of each step.
import { phone, Server, record, act, T, ok, same, title, end, sleep } from './phones.mjs';

// The road between the made-up day's stops, as the route server answers it
// (OSRM on OpenStreetMap data, © OpenStreetMap contributors, ODbL). All public
// places: a bookshop, two beaches and a shop in Kailua, and one on the North Shore.
const IN_TOWN = '_oqaC|uwa]s@hDz@VrJee@w\\{\\i@kCtC{HoAoFhNiWyDwCeBoMjQgGrUePkGuGaDnCsJxG}NxS`BbMdDzDqMpVnAnFaFdJmMvd@nI`ExJfVnWjd@hPlHh`Al|@lGhPhB|Pw@hQiM{CMj@lJhDkBjKy@^';
const TO_BEACH = 'apnaC|h}a]yDaShMzC_K`z@jWt\\mcArw@dj@zq@^rg@ar@tq@wlAbBq`@`l@jRjs@cZ~oDlDtbAznA`tCtcCtvB|Jrj@wiBdmBih@`tBhSt}Ask@ddB}pEncAeyCmh@ugBp{Bch@ttAsqCze@g}@f`AqaAcNm~Crs@qr@`oB}c@tg@_tAbgEeqDoW_xEqaF';
const BACK_IN_TOWN = 'apnaC|h}a]x@_@z@_FZSRwCmJiDLk@~M~Cz@iMq@{MoBsJiBgFsEcIiDyDit@yo@kDmC_KgDmBuAcF{IvFwEwAwBV}CbBkIwIwBhHm]i]_^WgBLuAfCeFsAcFzBaFg@e@t@gB[Kw@|A';
const unpack = s => { const out = []; let i = 0, a = 0, b = 0; const next = () => { let r = 0, n = 0, c; do { c = s.charCodeAt(i++) - 63; r |= (c & 31) << n; n += 5; } while (c >= 32); return r & 1 ? ~(r >> 1) : r >> 1; }; while (i < s.length) { a += next(); b += next(); out.push([a / 1e5, b / 1e5]); } return out; };
const pack = ps => { let s = '', a = 0, b = 0; const put = d => { let v = d < 0 ? ~(d << 1) : d << 1; while (v >= 32) { s += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } s += String.fromCharCode(v + 63); }; for (const [x, y] of ps) { const m = Math.round(x * 1e5), n = Math.round(y * 1e5); put(m - a); put(n - b); a = m; b = n; } return s; };
const far = unpack(TO_BEACH), ROAD = pack([...unpack(IN_TOWN), ...far, ...far.slice().reverse(), ...unpack(BACK_IN_TOWN)]);

const json = o => ({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
const TILE = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#cfe6ee"/></svg>';
const other = q => {
  const u = new URL(q.url);
  if (/tile\.openstreetmap/.test(u.host)) return { status: 200, headers: { 'content-type': 'image/svg+xml' }, body: TILE };
  if (!/project-osrm/.test(u.host)) return null;
  const at = u.pathname.split('/driving/')[1].split(';').map(x => x.split(',').map(Number));
  if (u.pathname.includes('/table/')) return json({ code: 'Ok', durations: at.map(a => at.map(b => Math.hypot(a[0] - b[0], a[1] - b[1]) * 111 * 105)) });
  return json({ code: 'Ok', routes: [{ geometry: at.length === 5 && at[2][1] > 21.6 ? ROAD : pack(at.map(([x, y]) => [y, x])) }] });
};

const ids = ['c-book', 'c-lani', 'c-wai', 'c-shop', 'c-kai', 'c-lunch'];
const made = (x = {}) => {
  const r = record({
    customActs: [act('c-book', 'Bookends', { addr: '600 Kailua Rd #126, Kailua', dur: 1 }), act('c-lani', 'Lanikai Beach'), act('c-wai', 'Waimea Bay'), act('c-shop', 'Crystal shop', { addr: '131 Hekili St #108, Kailua', dur: 1 }), act('c-kai', 'Kailua Beach'), act('c-lunch', 'Picnic lunch', { dur: 1 })],
    anytime: Object.fromEntries(ids.map((a, i) => [`st-${a}`, { day: 'sat2', pos: 720 + i, actId: a, span: ['c-book', 'c-shop', 'c-lunch'].includes(a) ? 1 : 2, who: 'ann', attendees: ['ann', 'bob'] }])),
    openHours: { 'c-shop': { open: '10:00', close: '18:00', closed: [] } },
    // A public park, standing in for a house.
    condoInfo: { address: '1 Example St', doorCode: '', wifi: '', wifiPw: '', pinLat: 21.3985, pinLng: -157.7335 }, ...x,
  });
  return r;
};
const open = async (r, o = {}) => {
  const server = new Server('live'); server.put(T, r);
  const p = await phone({ server, now: '2026-12-31T20:00:00-10:00', other, ...o });
  await p.open('index.html', 1200);
  await p.run("BeachMap.open('sat2')");
  await p.until("document.querySelector('.tmap-hint')&&!/Getting/.test(document.querySelector('.tmap-body').textContent)&&document.querySelectorAll('path.tline').length>3", 12000);
  await sleep(700);
  return p;
};
const shot = (p, name) => (process.env.SHOTS ? p.shot(`${process.env.SHOTS}/map-${name}.png`) : null);
const text = s => `(document.querySelector('${s}')||{}).textContent||''`;
const order = "[...document.querySelectorAll('.tmap-stoprow:not(.tmap-port) .tmap-row b')].map(b=>b.textContent)";
// Every pin with a stop's number on it, or several: whether it can be seen and
// tapped, above the panel and with nothing over its middle.
const pins = `(()=>{const sheet=document.querySelector('.tmap-sheet').getBoundingClientRect().top,top=document.querySelector('.tmap-stage').getBoundingClientRect().top;return [...document.querySelectorAll('.tpin-wrap')].filter(w=>w.querySelector('.tpin.planned,.tpin.many')).map(w=>{const b=w.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2-4,i=w.querySelector('i'),t=i.getBoundingClientRect();return {n:i.textContent,at:[Math.round(x),Math.round(y)],fits:t.width<=44&&t.height<22,seen:x>0&&x<innerWidth&&y>top&&y<sheet&&w.contains(document.elementFromPoint(x,y))}})})()`;
const numbers = ps => ps.filter(x => x.seen && x.fits).flatMap(x => x.n.split(', ').flatMap(r => { const [a, b = a] = r.split(' to ').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); })).sort((a, b) => a - b);

title('A day with one stop far from the rest');
{
  const p = await open(made());
  const own = ['Bookends', 'Lanikai Beach', 'Waimea Bay', 'Crystal shop', 'Kailua Beach', 'Picnic lunch'];
  same(await p.run(order), own, 'opens in the day\'s own order');
  const town = await p.run(pins);
  same(numbers(town), [1, 2, 4, 5], `every stop in town can be seen, tapped and told apart (${JSON.stringify(town)})`);
  ok(town.filter(x => x.seen).length >= 3, 'and they are not one pile');
  const bar = await p.run("[...document.querySelectorAll('.tmap-jump button')].map(b=>{const r=b.getBoundingClientRect();return [b.textContent,b.getAttribute('aria-pressed'),r.left>=0&&r.right<=innerWidth-52,r.height>=44]})");
  same(bar, [['Whole day', 'false', true, true], ['Stops 1, 2, 4, 5', 'true', true, true]], 'both buttons fit beside the close button');
  ok(await p.run("document.querySelectorAll('.tarrow').length>1"), 'arrows say which way the road goes');
  ok(await p.run("document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('.tmap-body > *')].every(e=>e.getBoundingClientRect().right<=innerWidth+1)"), 'nothing is wider than the phone');
  ok(/Picnic lunch isn't counted/.test(await p.run(text('.tmap-nopin'))), 'says the stop with no pin is not counted');
  ok(/would save about/.test(await p.run(text('.tmap-better'))) && /open for the whole visit/.test(await p.run(text('.tmap-better'))), `a faster order is offered (${await p.run(text('.tmap-better'))})`);
  await shot(p, 'town');
  await p.run("document.querySelector('.tmap-jump button').click()"); await sleep(1200);
  const all = await p.run(pins);
  ok(all.some(x => x.n === '3' && x.seen) && all.length === 2, `the whole day shows the far stop, and the ones in town as one bubble (${JSON.stringify(all)})`);
  await shot(p, 'whole');
  await p.run("document.querySelectorAll('.tmap-jump button')[1].click()"); await sleep(1000);
  await p.run("document.querySelector('[data-act=try]').click()"); await sleep(3500);
  const other = await p.run(order);
  ok(JSON.stringify(other) !== JSON.stringify(own) && other.length === 6, `the faster one, once asked for: ${other.join(', ')}`); await shot(p, 'faster');
  const server = await p.run("Object.entries(state.anytime).filter(([,e])=>e.day==='sat2').sort((a,b)=>a[1].pos-b[1].pos).map(([,e])=>e.actId)");
  same(server, ids, 'and the plan is as it was');
  await p.run("document.querySelector('[data-act=mine]').click()"); await sleep(400);
  same(await p.run(order), own, 'back to their own');
  same(await p.broke(), [], 'nothing broke');
  await p.close();
}
title('The day itself, with a flight to catch');
{
  const r = made({ flights: [{ id: 'f2', date: '2027-01-02', from: 'HNL', to: 'AUS', num: 'X2', dep: '18:55', arr: '07:20', nextDay: true, who: ['ann', 'bob'] }] });
  const p = await open(r, { now: '2027-01-02T12:05:00-10:00' });
  ok(/flight/.test(await p.run(text('.tmap-late'))) && /Leave |Head to|drop a stop/.test(await p.run(text('.tmap-late'))), `says the flight is at risk (${await p.run(text('.tmap-late'))})`);
  ok(/set off around 12:(00|15)pm/.test(await p.run(text('.tmap-body > .tmap-hint'))), `planned from the time it is (${await p.run(text('.tmap-body > .tmap-hint'))})`);
  await shot(p, 'flight');
  same(await p.broke(), [], 'nothing broke');
  await p.close();
}
const header = `document.querySelector('.cc-col[data-day-id="'+ui.curDay+'"] .dn').textContent.trim()`;
title('A phone set to another time zone');
{
  const r = made({ flights: [{ id: 'f2', date: '2027-01-02', from: 'HNL', to: 'AUS', num: 'X2', dep: '18:55', arr: '07:20', nextDay: true, who: ['ann', 'bob'] }] });
  for (const zone of ['Pacific/Honolulu', 'America/Chicago', 'UTC', 'Asia/Tokyo']) {
    const p = await open(r, { now: '2027-01-02T12:05:00-10:00', zone });
    const says = await p.run(text('.tmap-body > .tmap-hint'));
    ok(/set off around 12:15pm/.test(says), `${zone}: planned from the time it is on the trip (${says.slice(0, 50)})`);
    ok(/reach Honolulu airport around [4-9](:\d\d)?pm/.test(await p.run(text('.tmap-late'))), `and so is the flight (${await p.run(text('.tmap-late'))})`);
    if (zone === 'UTC') await shot(p, 'zone');
    same(await p.broke(), [], 'nothing broke');
    await p.close();
  }
  // Eight in the evening on the trip, and already tomorrow on the phone.
  const p = await open(r, { now: '2027-01-02T20:00:00-10:00', zone: 'UTC' });
  await p.open('index.html', 1200);
  same(await p.run('[ui.curDay,BeachViews.when(3),BeachViews.when(4)]'), ['sat2', 'today', 'ahead'], 'today is the day it is on the trip');
  ok(/^Today, Sat/.test(await p.run(header)), `and the day page says so (${await p.run(header)})`);
  await p.close();
}
title('A trip that is not in Hawaii');
{
  const away = { ...made().trip, location: 'Made-up Bay, TX', actsKey: undefined }, asked = [];
  const r = made({ trip: away, anytime: Object.fromEntries(['c-one', 'c-two'].map((a, i) => [`st-${a}`, { day: 'sat2', pos: 720 + i, actId: a, span: 2, who: 'ann', attendees: ['ann'] }])),
    customActs: [act('c-one', 'Pier', { addr: '1 Pier Rd', lat: 27.8312, lng: -97.0521 }), act('c-two', 'Lighthouse', { addr: '2 Light Rd', lat: 27.8644, lng: -97.0713 })],
    condoInfo: { address: '1 Example St', doorCode: '', wifi: '', wifiPw: '', pinLat: 27.7777, pinLng: -97.1111 } });
  const server = new Server('live'); server.put(T, r);
  const meteo = q => {
    const u = new URL(q.url);
    if (!/^api\.open-meteo/.test(u.host)) return other(q);
    if (!u.searchParams.get('timezone').includes('auto')) return null;
    asked.push(u.search);
    return json({ timezone: 'America/Chicago', daily: { time: [], weather_code: [] } });
  };
  const p = await phone({ server, now: '2027-01-02T22:10:00-06:00', zone: 'UTC', other: meteo, store: { beachplz_trips: JSON.stringify([{ ...away, dataPath: T, createdAt: 2 }]) } });
  await p.open('index.html', 1200);
  ok(await p.until("BeachHours.zoneOf(_activeTrip)==='America/Chicago'"), 'its time zone is looked up from its stops');
  same(await p.run('[BeachViews.when(3),BeachViews.when(4),BeachHours.nowAt(_activeTrip).min]'), ['today', 'ahead', 22 * 60 + 10], 'and today and the time are the trip\'s');
  ok(asked.length === 1 && /latitude=27\.9&longitude=-97\.1&/.test(asked[0]), `to the nearest tenth of a degree (${asked[0]})`);
  await p.open('index.html', 1200);
  same([asked.length, await p.run('ui.curDay')], [1, 'sat2'], 'once: the next time the phone knows, and opens on today');
  same(await p.broke(), [], 'nothing broke');
  await p.close();
}
title('A stop that is ticked off, and one with no address');
{
  const r = made(); r.anytime['st-c-book'].done = true;
  const p = await open(r);
  const bar = await p.run("[...document.querySelectorAll('.tmap-jump button')].map(b=>[b.textContent,b.getAttribute('aria-label')])");
  same(bar, [['Whole day', null], ['Stops 1, 3, 4', 'Zoom to stops 1, 3, 4']], 'the zoom button only names numbers that are on the map');
  await shot(p, 'ticked');
  const url = new URL(await p.run("document.querySelector('.tmap-drive').href")), to = [url.searchParams.get('waypoints'), url.searchParams.get('destination')].join('|');
  ok(to.split('|').length === 4 && !/Picnic/.test(to) && /Kailua Beach/.test(to), `Google Maps isn't asked to find the stop with no address (${to})`);
  same(await p.broke(), [], 'nothing broke');
  await p.close();
}
await end();
