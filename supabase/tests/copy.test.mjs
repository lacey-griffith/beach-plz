// Copies made-up old files into the new tables and back, and looks for losses.
import { sql, rpc, ok, section, done, signUp, apply } from './lib.mjs';
import './make-old-files.mjs';
import { readFolder, toSql, check, back, tidy, plain, SNAPSHOT_SQL, datesFrom } from '../copy/copy.mjs';
const folder = readFolder(new URL('./old-files/', import.meta.url).pathname);
const load = () => sql(toSql(folder, 'ana')), snaps = () => JSON.parse(sql(SNAPSHOT_SQL)).filter(s => folder.trips.some(t => t.slug === s.slug));
sql(`delete from public.trips where slug in ('trip-test-2027', 'port-a-2026')`);

section('First copy');
ok(folder.trips.length === 2 && folder.skipped.join() === 'party-abc.json', 'finds the trips and leaves the party plan', folder.skipped);
load();
let r = check(folder, snaps()); r.forEach(t => ok(!t.wrong.length, `${t.slug}: all ${t.pieces} pieces match`, t.wrong));
ok(r.find(t => t.slug === 'trip-test-2027').notes.length === 2, 'says what stays only in the kept file');
ok(sql(`select count(*) from private.legacy_files where path like '%test-2027%'`) === '3', 'the old files are kept whole');

section('The check notices losses');
for (const [q, what] of [[`update public.stops set start_min = start_min + 30 where act_id = 'hi-luau'`, 'a moved stop'], [`delete from public.stop_people where member_key = 'cora'`, 'a missing person'], [`update public.stops set day = day + 1 where act_id = 'hi-checkout'`, 'a stop with no time on another day'], [`update public.stops set start_min = 600 where act_id = 'hi-checkout'`, 'a time nobody gave it'], [`update public.list_items set body = 'x' where id = 'mc1'`, 'a changed item'], [`delete from public.idea_stars where member_key = 'ben' and idea_id = 'hi-luau'`, 'a missing star'], [`insert into public.idea_stars select trip_id, 'hi-pcc', 'cora', true from public.trip_members where key = 'cora'`, 'a star nobody gave'], [`update public.private_items set checked = not checked where id = 's1'`, 'a changed private item'], [`update public.stay_secrets set door_code = ''`, 'a missing door code'], [`delete from public.chat_messages where body = 'ok'`, 'missing messages'], [`update public.trip_members set phone = null`, 'a missing phone number']]) {
  sql(q); ok(check(folder, snaps()).some(t => t.wrong.length), what); load();
}

section('The check notices what tidying never knew about');
{
  const c = x => JSON.parse(JSON.stringify(x)), i = folder.trips.findIndex(t => t.slug === 'trip-test-2027'), odd = (what, f, note) => { const x = c(folder); f(x.trips[i], x); const r = check(x, snaps()), t = r.find(t => t.slug === 'trip-test-2027'); ok(note ? t.notes.some(n => note.test(n)) : r.some(t => t.wrong.length), what, t.wrong.slice(0, 3)); };
  odd('someone whose id does not fit', t => { t.record.people.push({ id: 'aunt may', name: 'Aunt May' }); });
  odd('a name only on the crew list', t => { t.record.trip.crew.push('Zelda'); });
  odd('something else in a private file', t => { t.own[0].record.diary = ['Dear diary']; });
  odd('more on a meal', t => { t.record.meals.mon1 = { ...t.record.meals.mon1, dinner: { items: [], cook: 'Uncle Bob' } }; });
  odd('a list kept as an object', t => { t.record.flights = { a: { id: 'f', note: 'Window seat please' } }; });
  odd('an idea dropped from the file\'s copy', t => { t.record.customActs.push({ id: 'custom-7777', name: 'Never copied' }); });
  odd('a file that is not a trip', (t, x) => { x.skipped.push('mystery.json'); });
  odd('an old shared packing list next to a private one', t => { t.record.personalLists = { ana: [{ id: 'q', text: 'Old towel' }] }; t.own.find(o => o.key === 'ana').record.packing = [{ id: 'z', html: 'Hat' }]; }, /packing list/);
}

{ const d = (made, days) => { const t = datesFrom(`trip-${Date.parse(made)}`, days); return t && `${t.start_date} ${t.end_date}`; };
  ok(d('2027-02-20T12:00:00Z', ['tue2', 'wed3', 'thu4']) === '2027-03-02 2027-03-04' && d('2027-02-20T12:00:00Z', ['tue2', 'thu4']) === null && datesFrom('port', ['tue2']) === null, 'a file with no dates gets them from its days, or not at all'); }

section('Again, after people have joined');
{
  const inv = sql(`select private.first_invite('trip-test-2027', 'ana')`), u = Math.random().toString(36).slice(2, 7);
  const ana = await signUp(`copy-${u}@example.com`, 'correct horse', inv, 'Ana'); ok((await rpc(ana, 'redeem_invite', { p_token: inv })).ok, 'Ana joins');
  const id = sql(`select id from public.trips where slug = 'trip-test-2027'`);
  ok((await rpc(ana, 'my_private_items', { p_trip: id })).data.length === 4, 'and finds her private lists');
  await apply(ana, id, [{ t: 'item', id: 'later', set: { list: 'shopping', body: 'Only in the new place' } }, { t: 'member', id: 'ana', set: { color: '#000000' } }]);
  load(); r = check(folder, snaps()); r.forEach(t => ok(!t.wrong.length, `${t.slug}: matches the files again`, t.wrong));
  ok((await rpc(ana, 'my_private_items', { p_trip: id })).data.length === 4, 'Ana is still joined, and her lists are still hers');
  ok(sql(`select color from public.trip_members where key = 'ana' and trip_id = '${id}'`) === '#000000', 'with the colour she picked');
}
section('After the switch-over');
sql(`insert into private.settings (name, value) values ('live_since', 'now')`);
{ let threw = false; try { execQuiet(); } catch { threw = true; } ok(threw, 'the copy refuses to run'); }
function execQuiet() { const e = console.error; console.error = () => {}; try { load(); } finally { console.error = e; } }
sql(`delete from private.settings`);

section('The way back');
{
  const files = back(snaps()), f = files['trip-test-2027.json'], file = folder.trips.find(t => t.slug === 'trip-test-2027'), t = tidy(file);
  const a = plain(t.record, t.trip), b = plain(f, t.trip); ok(JSON.stringify(Object.keys(a).sort()) === JSON.stringify(Object.keys(b).sort()), 'the old file has every piece');
  ok(f.trip.days.length === 7 && f.people.length === 3 && f.placed.mon1[5].isStart === false, 'in the shape the old app reads');
  const any = Object.entries(f.anytime || {}).sort(([, a], [, b]) => a.pos - b.pos).map(([, e]) => e);
  ok(any.length === 2 && any[0].actId === 'hi-checkout' && any[0].day === 'fri5' && any[1].meal === 'lunch' && any[1].done === true && any[1].override.name === 'Shave ice', 'stops with no time come back with none, in order', f.anytime);
  ok(JSON.stringify(f.starred['hi-luau']) === '{"ana":true,"ben":true}' && f.starred['custom-101'].ben === true, 'stars too', f.starred);
  ok(files['trip-test-2027--private-ana.json'].packing.length === 2, 'private lists too');
}
done();
