// Outdoor places offered near a day's stops, at the size of a phone. See
// phones.mjs for how to run it. SHOTS=folder keeps a picture of each step.
import { phone, Server, record, act, T, ok, same, title, end, sleep } from './phones.mjs';
import fs from 'node:fs';

const json = o => ({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
const TILE = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#cfe6ee"/></svg>';
const pack = ps => { let s = '', a = 0, b = 0; const put = d => { let v = d < 0 ? ~(d << 1) : d << 1; while (v >= 32) { s += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } s += String.fromCharCode(v + 63); }; for (const [x, y] of ps) { const m = Math.round(x * 1e5), n = Math.round(y * 1e5); put(m - a); put(n - b); a = m; b = n; } return s; };
const other = q => {
  const u = new URL(q.url);
  if (/tile\.openstreetmap/.test(u.host)) {
    const kept = process.env.TILES && `${process.env.TILES}${u.pathname}`;
    return kept && fs.existsSync(kept) ? { status: 200, headers: { 'content-type': 'image/png' }, body: fs.readFileSync(kept) } : { status: 200, headers: { 'content-type': 'image/svg+xml' }, body: TILE };
  }
  if (!/project-osrm/.test(u.host)) return null;
  const at = u.pathname.split('/driving/')[1].split(';').map(x => x.split(',').map(Number));
  if (u.pathname.includes('/table/')) return json({ code: 'Ok', durations: at.map(a => at.map(b => Math.hypot(a[0] - b[0], a[1] - b[1]) * 111 * 105)) });
  return json({ code: 'Ok', routes: [{ geometry: pack(at.map(([x, y]) => [y, x])) }] });
};
// A made-up day in Hilo, at public places. The "stay" is a zoo, standing in for a house.
const made = (x = {}) => record({
  customActs: [act('c-cof', 'Hilo Coffee Corner', { addr: '101 Aupuni St, Hilo', dur: 1 }), act('c-mar', 'Hilo Farmers Market', { addr: '20 Mamo St, Hilo' }), act('c-rich', "Richardson's Beach", { lat: 19.7352, lng: -155.0128 })],
  anytime: Object.fromEntries(['c-cof', 'c-mar'].map((a, i) => [`st-${a}`, { day: 'sat2', pos: 720 + i, actId: a, span: 2, who: 'ann', attendees: ['ann', 'bob'] }])),
  flights: [], condoInfo: { address: '1 Example St', doorCode: '', wifi: '', wifiPw: '', pinLat: 19.6540, pinLng: -155.0720 }, ...x,
});
const server = new Server('live'); server.put(T, made());
const open = async (o = {}) => {
  const p = await phone({ server, now: '2026-12-31T20:00:00-10:00', other, ...o });
  await p.open('index.html', 1200);
  await p.run("BeachMap.open('sat2')");
  await p.until("document.querySelector('.tmap-hint')&&!/Getting/.test(document.querySelector('.tmap-body').textContent)&&document.querySelectorAll('.tpin-wrap').length>2", 12000);
  await sleep(700);
  return p;
};
const shot = (p, name) => (process.env.SHOTS ? p.shot(`${process.env.SHOTS}/nature-${name}.png`) : null);
const text = s => `(document.querySelector('${s}')||{}).textContent||''`;
const rows = "[...document.querySelectorAll('.tmap-body > .tmap-row b')].map(b=>b.textContent)";
const plans = "JSON.stringify([state.anytime,state.customActs.map(a=>a.id)])";

title('Nature near a day');
{
  const p = await open(), before = await p.run(plans), asked = p.out.length;
  ok(/^Nature \d+$/.test(await p.run(text('.tmap-wild span'))) && await p.run("document.querySelector('.tmap-wild').getBoundingClientRect().height>=44"), `a button offers it (${await p.run(text('.tmap-wild span'))})`);
  same(await p.run("document.querySelectorAll('.tpin.nature').length"), 0, 'and until it is tapped the map is as it was');
  const fits = await p.run("(()=>{const a=document.querySelector('.tmap-wild').getBoundingClientRect(),b=document.querySelector('.tmap-near:not(.tmap-wild)'),c=b.hidden?null:b.getBoundingClientRect();return a.left>=0&&(!c||a.right<=c.left)&&a.right<innerWidth})()");
  ok(fits, 'beside the one for ideas, not over it');
  await shot(p, '1-button');
  await p.run("document.querySelector('.tmap-wild').click()"); await sleep(900);
  const list = await p.run(rows);
  ok(list.includes('Rainbow Falls') && list.includes('Carlsmith Beach Park') && list.length > 10, `the list: ${list.join(', ')}`);
  ok(!list.some(n => /Richardson/.test(n)), 'not what the trip has already, by another name');
  ok(await p.run("document.querySelectorAll('.tpin.nature').length>3"), 'with pins of their own');
  same(await p.run("[...document.querySelectorAll('.tpin.planned i')].map(i=>i.textContent).join()"), '1, 2', "and the day's stops keep their numbers");
  await shot(p, '2-list');
  ok(/Left out/.test(await p.run(text('.tmap-without summary'))) && /Puna|waterfalls above Hilo/.test(await p.run(text('.tmap-without ul'))), 'what was left out is named, with why');
  await p.run("document.querySelector('[data-act=sort-falls]').click()"); await sleep(700);
  same(await p.run(rows), ['Rainbow Falls'], 'one kind at a time');
  await shot(p, '3-falls');
  await p.run("document.querySelector('[data-row=nat-rainbow-falls]').click()"); await sleep(900);
  const card = await p.run(text('.tmap-card'));
  ok(/State park/.test(card) && /not to swim/.test(card) && /Closures checked Jan 1, 2027/.test(card), `its card: ${card}`);
  ok(await p.run("[...document.querySelectorAll('.tmap-card a')].every(a=>a.target==='_blank'&&/noopener/.test(a.rel)&&/^https:/.test(a.href))"), 'links open beside the app');
  await shot(p, '4-card');
  same(await p.run(plans), before, 'nothing is in the plan or the ideas from looking');
  ok(!p.out.slice(asked).some(u => !/tile\.openstreetmap|project-osrm/.test(u)), 'and nobody was asked about it');
  ok(!p.out.some(u => /overpass|nominatim|geodata/.test(u)), 'no look-ups at all');

  await p.run("document.querySelector('[data-act=add-wild]').click()"); await sleep(1500);
  const on = await p.run("Object.values(state.anytime).filter(e=>e.day==='sat2').map(e=>e.actId)");
  same(on, ['c-cof', 'c-mar', 'nat-rainbow-falls'], 'Add puts it on the day, after the rest');
  ok(/Sat, Jan 2/.test(await p.run(text('.tmap-card .tmap-when'))), 'and its card is now a stop');
  await shot(p, '5-added');
  await p.until("!window._pendingSaves", 1500); await sleep(2500);
  const saved = server.get(T), mine = saved.customActs.find(a => a.id === 'nat-rainbow-falls');
  ok(mine && mine.lat === 19.7196 && /not to swim/.test(mine.n) && mine.createdBy === 'ann', 'saved for everyone, with its cautions');

  await p.run("BeachMap.close();BeachMap.open('sat2')"); await sleep(900);
  await p.run("document.querySelector('.tmap-day')&&(document.querySelector('.tmap-wild').getAttribute('aria-pressed')==='true'||document.querySelector('.tmap-wild').click())"); await sleep(900);
  ok(!(await p.run(rows)).includes('Rainbow Falls'), 'it is not offered twice');
  await p.run("document.querySelector('[data-row=nat-onekahakaha-beach-park]').click()"); await sleep(900);
  ok(/Check first/.test(await p.run(text('.tmap-warn'))), 'a recent closure comes first on the card');
  await shot(p, '6-check-first');
  await p.run("document.querySelector('[data-act=keep-wild]').click()"); await sleep(3000);
  ok(server.get(T).customActs.some(a => a.id === 'nat-onekahakaha-beach-park') && !Object.values(server.get(T).anytime).some(e => e.actId === 'nat-onekahakaha-beach-park'), 'Save to ideas saves it, and puts it on no day');
  ok(!(await p.run(rows)).includes('Onekahakaha Beach Park') && (await p.run(rows)).length > 8, 'and the list is back, without it');
  await p.run("document.querySelector('[data-row=nat-liliuokalani-gardens]').click()"); await sleep(700);
  await p.run("document.querySelector('[data-act=keep-wild]').click()"); await sleep(900);
  ok(/Idea/.test(await p.run(text('.tmap-card .tmap-when'))) && await p.run("!!document.querySelector('.tmap-card [data-act=add]')"), 'one near a stop opens as the idea it now is');
  ok(await p.run("document.documentElement.scrollWidth<=innerWidth"), 'nothing is wider than the phone');
  same(await p.broke(), [], 'nothing broke');
  await p.close();
}
title('One that has closed for the day');
{
  server.put(T, made());
  const p = await phone({ server, now: '2027-01-02T18:30:00-10:00', other });
  await p.open('index.html', 1200);
  await p.run("BeachMap.open('sat2')"); await p.until("document.querySelector('.tmap-wild')&&!document.querySelector('.tmap-wild').hidden", 8000);
  const ask = async () => { await p.run("document.querySelector('.tmap-wild').getAttribute('aria-pressed')==='true'||document.querySelector('.tmap-wild').click()"); await sleep(700); await p.run("(document.querySelector('[data-row=nat-rainbow-falls]')||{click(){}}).click()"); await sleep(700); await p.run("document.querySelector('[data-act=add-wild]').click()"); await sleep(500); };
  const before = await p.run(plans);
  await ask();
  const says = await p.run(text('#closedBox'));
  ok(/Rainbow Falls closed at 5:30/.test(says) && !/still in your ideas/.test(says), `it says so first (${says})`);
  await shot(p, '7-closed');
  await p.run("[...document.querySelectorAll('#closedBox button')].find(b=>/Don't add/.test(b.textContent)).click()"); await sleep(500);
  same(await p.run(plans), before, "Don't add it leaves no trace of it");
  ok(await p.run("!!document.querySelector('[data-act=add-wild]')"), 'and its card is still there');
  await p.run("document.querySelector('[data-act=add-wild]').click()"); await sleep(500);
  await p.run("[...document.querySelectorAll('#closedBox button')].find(b=>/Add it anyway/.test(b.textContent)).click()"); await sleep(3500);
  const on = server.get(T);
  ok(on.customActs.filter(a => a.id === 'nat-rainbow-falls').length === 1 && Object.values(on.anytime).filter(e => e.actId === 'nat-rainbow-falls' && e.day === 'sat2').length === 1, 'Add it anyway adds it, once, and saves it');
  ok(/Sat, Jan 2/.test(await p.run(text('.tmap-card .tmap-when'))), 'and its card is now a stop');
  same(await p.broke(), [], 'nothing broke');
  await p.close();
}
title('Where there is nothing to offer');
{
  server.put(T, made({ anytime: {} }));
  const p = await phone({ server, now: '2026-12-31T20:00:00-10:00', other });
  await p.open('index.html', 1200);
  await p.run("BeachMap.open('sat2')"); await sleep(1500);
  ok(await p.run("document.querySelector('.tmap-wild').hidden"), 'a day with no stops has no button: where the crew sleeps is not a place to look from');
  await p.run("document.querySelector('.tmap-dates button').click()"); await sleep(600);
  ok(await p.run("document.querySelector('.tmap-wild').hidden"), 'nor has the whole trip');
  same(await p.broke(), [], 'nothing broke');
  await p.close();
}
await end();
