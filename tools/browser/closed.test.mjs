// A place can't be planned for a day or a time it is closed, at the size of a
// phone: from the ideas, in the time picker and on the map, with a way to put
// wrong hours right. See phones.mjs for how to run it.
// SHOTS=folder keeps a picture of each step.
import { phone, Server, record, act, at, T, ok, same, title, end, sleep } from './phones.mjs';

const made = (x = {}) => record({
  customActs: [act('c-kcc', "KCC Farmers' Market"), act('c-cat', 'Hawaii Cat Cafe', { addr: '415 Kapahulu Ave, Honolulu' }), act('c-skull', 'Skull-Face Books & Vinyl'), act('c-hike', 'Morning hike')],
  condoInfo: { address: '', doorCode: '', wifi: '', wifiPw: '' }, anytime: {}, ...x,
});
const open = async (r, o = {}) => {
  const server = o.server || new Server('live');
  if (r) server.put(T, r);
  const p = await phone({ server, now: '2027-01-02T09:00:00-10:00', ...o });
  p.server = server;
  await p.open('index.html', 1200);
  // By its tab, as a person would, and only once the days have stopped sliding.
  await p.run("void(ui.curDay='sun3',renderAll(),syncFab())"); await sleep(900);
  same(await p.run('ui.curDay'), 'sun3', 'on Sunday');
  return p;
};
const shot = (p, name) => (process.env.SHOTS ? p.shot(`${process.env.SHOTS}/closed-${name}.png`) : null);
const box = "((document.getElementById('closedBox')||{}).textContent||'')";
const press = (p, t) => p.run(`[...document.querySelectorAll('#closedBox button')].find(b=>b.textContent===${JSON.stringify(t)}).click()`);
const plans = s => Object.values(s.get(T).anytime || {}).filter(e => e && e.day).map(e => `${e.day}:${e.actId}`).sort();
const timed = (s, d) => Object.entries(s.get(T).placed[d]).filter(([, e]) => e && e.isStart).map(([n, e]) => `${n}:${e.actId}`);
// Above everything else, inside the screen, and every button big enough for a thumb.
const seen = `(()=>{const c=document.querySelector('.closed-box'),r=c.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+30);return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&c.contains(hit)&&[...c.querySelectorAll('button,a')].every(b=>b.getBoundingClientRect().height>=44)&&c.scrollWidth<=c.clientWidth})()`;
const plus = id => `void(openSheet(),_lastAdd=0)||[...document.querySelectorAll('[data-idea="${id}"] .ac-add')].find(b=>b.offsetParent).click()`;

title('An idea that is closed that day');
{
  const p = await open(made()), before = p.server.files[T].text;
  await p.run('openSheet()'); await sleep(500);
  await p.run(plus('c-kcc')); await sleep(200);
  const says = await p.run(box) || `nothing: ${await p.run("ui.curDay+' '+[...document.querySelectorAll('.toast')].map(t=>t.textContent).join()")}`;
  ok(/^Closed on Sun/.test(says) && /closed on Sun, Jan 3/.test(says) && /It's open Sat/.test(says) && !/anyway/.test(says), `it says so, and when it is open (${says})`);
  ok(await p.run(seen), 'over the ideas, inside the screen, with room for a thumb');
  same(await p.run('document.activeElement.textContent'), 'OK', 'ready for a key or a screen reader');
  await shot(p, 'day');
  await press(p, 'OK'); await sleep(900);
  ok(!(await p.run(box)) && p.server.files[T].text === before, 'and nothing was added');
  await p.run(plus('c-skull')); await sleep(200);
  ok(/Probably closed on Sun/.test(await p.run(box)) && /call first/.test(await p.run(box)), 'with hours that are not certain, it asks');
  await shot(p, 'unsure');
  await press(p, 'Add it anyway'); await sleep(900);
  same(plans(p.server), ['sun3:c-skull'], 'and does as it is told');
  await p.run(plus('c-hike')); await sleep(900);
  same(plans(p.server), ['sun3:c-hike', 'sun3:c-skull'], 'hours nobody knows are no reason to refuse');
  same(await p.broke(), [], 'nothing broke');
  await p.close();
}
title('A time it is closed, and hours that are wrong');
{
  const r = made(); r.placed.sun3 = at('c-cat', 6);   // 11am
  const p = await open(r);
  await p.run("openMoveTpicker('sun3',6,entryAt('sun3',6),getAct('c-cat'))"); await sleep(200);
  same(await p.run("document.getElementById('tpHours').textContent"), 'Open 10am to 5pm on Sun. Crossed-out times are closed.', 'the picker says when it is open');
  same(await p.run("[...document.querySelectorAll('#tpGrid .shut')].map(x=>x.textContent).slice(0,5).join()"), '8:00am,8:30am,9:00am,9:30am,5:00pm', 'and crosses out the rest');
  await shot(p, 'picker');
  await p.run("[...document.querySelectorAll('#tpGrid .shut')][2].click()"); await sleep(200);
  ok(/^Closed at 9:00am/.test(await p.run(box)) && /open 10am to 5pm on Sun, Jan 3/.test(await p.run(box)) && /Nothing was moved/.test(await p.run(box)), `one of those says why not (${await p.run(box)})`);
  ok(await p.run(seen), 'where it can be read');
  await shot(p, 'time');
  same(timed(p.server, 'sun3'), ['6:c-cat'], 'and it stays where it was');
  await press(p, 'These hours are wrong'); await sleep(200);
  ok(await p.run(seen), 'the hours to fill in fit too');
  await p.run("void([...document.querySelectorAll('#closedBox input')].forEach((x,i)=>{x.value=['08:00','17:00'][i]}))");
  await shot(p, 'fix');
  await press(p, 'Save hours'); await sleep(1000);
  same(timed(p.server, 'sun3'), ['2:c-cat'], 'put right, it goes there');
  const q = await open(null, { server: p.server });
  same(await q.run("openOn(getAct('c-cat'),'','sun3').says+'|'+openOn(getAct('c-cat'),'','sat2').says"), 'Open 8am to 5pm|Open 10am to 8pm', "and another phone has that day's hours, and only that day's");
  same(await p.broke(), [], 'nothing broke'); same(await q.broke(), [], 'on either');
  await q.close(); await p.close();
}
title('From the map');
{
  const p = await open(made()), before = p.server.files[T].text;
  await p.run('BeachMap.open()'); await sleep(900);
  const plan = await p.run("(()=>{const d=mapDayPlan('c-cat','sat2');return [mapDayPlan('c-kcc','sun3').closed,mapDayPlan('c-kcc','sat2').closed,d.times.filter(t=>t.shut).map(t=>t.label).join()]})()");
  same(plan, [true, false, '8:00am,8:30am,9:00am,9:30am,8:00pm,8:30pm,9:00pm,9:30pm,10:00pm,10:30pm'], 'it knows the days and the times');
  await p.run("placeAct('sat2',0,'c-cat')"); await sleep(200);
  ok(await p.run(seen), 'the window is over the map');
  await press(p, 'OK'); await sleep(500);
  ok(p.server.files[T].text === before, 'and nothing was saved');
  same(await p.broke(), [], 'nothing broke');
  await p.close();
}
title('What is already planned stays');
{
  const r = made(); r.placed.sun3 = at('c-kcc', 2);
  const p = await open(r);
  await sleep(1500);
  same(timed(p.server, 'sun3'), ['2:c-kcc'], 'a stop on a day it is closed is left alone');
  ok(/Closed Sun/.test(await p.run("(document.querySelector('.cc-col[data-day-id=\"sun3\"] .cc-warn')||{}).textContent||''")), 'with a warning on it');
  same(await p.broke(), [], 'nothing broke');
  await p.close();
}
await end();
