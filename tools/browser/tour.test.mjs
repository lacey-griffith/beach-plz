// The look around for someone new, before there are accounts: who gets it, once,
// and nobody who was already using the app. See phones.mjs for how to run it.
import { phone, Server, record, T, ID, trip, sleep, ok, same, title, end } from './phones.mjs';

const NOW = '2026-12-31T10:00:00-10:00';
const open = `!!document.querySelector('dialog.tour')`, head = `(document.querySelector('.tour-title')||{}).textContent||''`, words = `(document.querySelector('.tour-text')||{}).textContent||''`;
// Presses the card's button, and gives the next card time to be in its place.
const next = async p => { await p.run(`document.querySelector('.tour-next').click()`); await sleep(350); };
// The card and the lit part are on the screen, apart, and the lit part is where `q` is.
const fits = (p, q, name) => p.run(`(()=>{const r=e=>e.getBoundingClientRect(),c=r(document.querySelector('.tour-card')),h=r(document.querySelector('.tour-hole')),on=r([...document.querySelectorAll(${JSON.stringify(q)})].find(e=>e.getClientRects().length));
  const x=on.left+on.width/2,y=on.top+Math.min(on.height/2,20);return [[c,h].every(b=>b.left>=0&&b.top>=0&&b.right<=innerWidth&&b.bottom<=innerHeight),h.bottom<=c.top||h.top>=c.bottom,x>h.left&&x<h.right&&y>h.top&&y<h.bottom]})()`)
  .then(got => same(got, [true, true, true], `${name}: on the screen, apart, and pointing at the right thing`));
const fine = async (p, name) => { same(await p.broke(), [], `${name} ran without an error`); await p.close(); };
const walk = async p => { const seen = []; for (let i = 0; i < 6 && await p.run(open); i++) { seen.push(await p.run(head)); await next(p); } return seen; };

title('Somebody already using the app');
{
  const s = new Server('live'); s.put(T, record());
  const p = await phone({ server: s, now: NOW }); await p.open('index.html', 2500);
  ok(!await p.run(open), 'is left alone');
  await p.run(`showTripsHome()`); await p.run(`document.querySelector('.trips-tour-btn').click()`);
  ok(await p.until(open), 'and can ask for it under Trips');
  ok(await p.run(`document.getElementById('tripsHome').style.display==='none'`), 'which gets out of the way');
  same(await walk(p), ['Here’s the plan', 'Add what you’d like to do', 'Invite your crew', 'Lists for everyone, and for you'], 'all of it, with no hello');
  await p.open('index.html#tour', 1200); ok(await p.run(open), 'so does a link to it'); ok(!await p.run(`location.hash`), 'once: a refresh does not');
  same(s.saves.length, 0, 'looking around never changes the trip');
  await fine(p, 'asking for it');
}

title('Somebody who says who they are');
{
  const s = new Server('live'); s.put(T, record());
  const p = await phone({ server: s, now: NOW, who: null }); await p.open('index.html', 2500);
  ok(!await p.run(open), 'not while the page is still asking');
  await p.run(`[...document.querySelectorAll('.login-opt')].find(b=>/Bob/.test(b.textContent)).click()`);
  ok(await p.until(open), 'straight after'); same(await p.run(head), 'Hi Bob, you’re in!', 'by name');
  ok(await p.run(`beachBusy()`), 'a new version waits until it is over');
  await next(p); same(await walk(p), ['Here’s the plan', 'Add what you’d like to do', 'Lists for everyone, and for you'], 'no inviting for somebody who joined');
  await p.open('index.html', 2500); ok(!await p.run(open), 'once');
  await fine(p, 'joining');
}

title('Somebody with an invite link');
{
  const s = new Server('repo'), r = record({ inviteToken: 'made-up', inviteEnabled: true }); delete r.members[2].claimedAt; s.put(T, r);
  const p = await phone({ server: s, now: NOW, who: null, store: { beachplz_trips: null, beachplz_activeTrip: null, [`bp_${ID}_onboarded`]: null } });
  await p.open(`join.html?trip=${T}&invite=made-up`, 1200);
  await p.run(`[...document.querySelectorAll('button')].find(b=>/Cy/.test(b.textContent)).click()`);
  ok(await p.until(`location.pathname.endsWith('index.html')&&${open}`, 12000), 'is shown around when the trip opens');
  same(await p.run(head), 'Hi Cy, you’re in!', 'by name'); await p.run(`document.querySelector('.tour-skip').click()`);
  await p.open('index.html', 2500); ok(!await p.run(open), 'and skipping it is enough');
  await fine(p, 'the invite');
}

title('A first trip');
for (const size of [{ width: 390, height: 844 }, { width: 320, height: 548 }]) {
  const s = new Server('repo'), at = `${size.width} wide`; s.put(T, record());
  const p = await phone({ server: s, now: NOW, ...size }); await p.open('index.html', 1200);
  await p.run(`showTripsHome()`); await p.run(`document.querySelector('[data-tap="openNewTripForm"]').click()`); await sleep(400);
  ok(await p.run(open), `${at}: the form comes with a look at it`);
  for (const [q, name] of [['#ntStart', 'When are you going?'], ['#ntLocation', 'Name the town'], ['#ntCrew', 'Who’s coming?']]) { same(await p.run(head), name, `${at}: ${name}`); await fits(p, q, `${at}: ${name}`); await next(p); }
  same(await p.run(`[${open},document.activeElement.id,document.getElementById('newTripModal').style.display]`), [false, 'ntName', 'flex'], `${at}: then the name is ready to type`);
  await p.run(`closeNewTripForm();openNewTripForm()`); ok(!await p.run(open), `${at}: once`);
  await p.run(`(()=>{const v={ntName:'Fall getaway',ntStart:'2027-10-08',ntEnd:'2027-10-11',ntLocation:'Harbor Town, MA',ntCrew:'Ann, Bob'};for(const k in v)document.getElementById(k).value=v[k];submitNewTrip()})()`);
  ok(await p.until(`_activeTrip.name==='Fall getaway'&&document.getElementById('loginGate').style.display==='flex'&&!!_snap`, 12000), `${at}: the trip is made, and asks who this is`);
  await p.run(`[...document.querySelectorAll('.login-opt')].find(b=>/Ann/.test(b.textContent)).click()`); ok(await p.until(open), `${at}: then the look around`);
  same(await p.run(`[${head},${words}]`), ['Hi Ann!', 'Fall getaway is ready to plan. Want to see how it works? It’s four quick stops.'], `${at}: for whoever started it`); await next(p);
  await fits(p, '.cv-bar', `${at}: the plan`); await next(p);
  ok((await p.run(words)).includes('near Harbor Town'), `${at}: where the local spots are`); await fits(p, '.bar-add', `${at}: Add plan`); await next(p);
  same(await p.run(head), 'Invite your crew', `${at}: how to invite people`); await fits(p, '.hdr [data-tap="openTripSettings"]', `${at}: the trip's settings`); await next(p);
  await fits(p, '.bar-lists', `${at}: Lists`); await next(p); ok(!await p.run(open), `${at}: over`);
  ok(await p.run(`openTripSettings(),[...document.querySelectorAll('#tripSettingsModal button')].some(b=>b.textContent==='Create an invite link'&&b.getClientRects().length)`), `${at}: and the button it named is there`);
  await p.open('index.html', 2500); ok(!await p.run(open), `${at}: not shown twice`);
  await fine(p, `${at}: a first trip`);
}

title('When not to');
{
  const s = new Server('live'), old = { ...trip, endDate: '2026-12-30' }; s.put(T, record({ trip: old }));
  const p = await phone({ server: s, now: NOW, store: { bp_tour_due: '1', beachplz_trips: JSON.stringify([{ ...old, dataPath: T, createdAt: 2 }]) } }); await p.open('index.html', 2500);
  ok(!await p.run(open), 'not on a trip that is over'); await fine(p, 'a past trip');
  // The page and its files always come together, but it must live without this one.
  const q = await phone({ server: s, now: NOW, who: null }); await q.open(); await q.run(`window.BeachTour=undefined;completeLogin('bob');openNewTripForm();showMeAround()`);
  same(await q.run(`[document.getElementById('newTripModal').style.display,ui.currentWho]`), ['flex', 'bob'], 'everything else works with the tour missing'); await fine(q, 'without the tour');
}
await end();
