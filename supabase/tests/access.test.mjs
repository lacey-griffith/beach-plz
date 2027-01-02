// Who can read or change what, asked of the data API directly.
import { sql, rest, rpc, auth, signUp, signIn, ok, section, done, crewTrip, apply, uniq } from './lib.mjs';

const T = await crewTrip(), U = await crewTrip();   // two trips that share nobody
const { ana, ben, cora } = T, stranger = U.ben;

await apply(ana, T.id, [
  { t: 'stop', id: 'stop-0001', set: { day: '2027-03-02', start_min: 600, length_min: 60, act_id: 'idea-1', title: 'Pier', who: 'ana' }, people_add: ['ana', 'ben'] },
  { t: 'idea', id: 'idea-1', set: { name: 'Pier walk' } },
  { t: 'stay', id: '1', set: { address: '1 Example Way' } },
  { t: 'secret', id: '1', set: { door_code: '0000#', wifi: 'example-net', wifi_pw: 'example-pw' } },
  { t: 'flight', id: 'fl-1', set: { flight_date: '2027-03-01', num: 'XX 1' }, people_add: ['ana'] },
  { t: 'item', id: 'it-1', set: { list: 'shopping', for_whom: 'all', body: 'Ice' } },
  { t: 'note', id: '2027-03-02', text: 'hello', base: '' },
  { t: 'chat', id: 'c-1', set: { who: 'ana', body: 'hi', sent_at: '2027-01-01T00:00:00Z' } },
  { t: 'mine', list: 'packing', id: 'p-1', set: { body: 'Hat' } },
]).then(r => ok(Array.isArray(r) && r.every(x => x.ok), 'an admin can write every kind of row', r));

const TABLES = ['trips', 'trip_members', 'stops', 'stop_people', 'ideas', 'idea_state', 'flights', 'flight_people', 'list_items', 'private_items', 'stays', 'stay_secrets', 'day_notes', 'chat_messages', 'photos', 'profiles'];
const FULL = ['trips', 'trip_members', 'stops', 'stop_people', 'ideas', 'flights', 'flight_people', 'list_items', 'stays', 'day_notes', 'chat_messages'];

section('Not signed in');
for (const t of TABLES) { const r = await rest(null, `${t}?select=*`); ok(!r.ok || (Array.isArray(r.data) && !r.data.length), `anon reads nothing from ${t}`, r); }
for (const f of ['trip_snapshot', 'my_trips', 'apply_changes', 'create_trip', 'list_accounts', 'create_invite', 'redeem_invite', 'create_reset_link', 'my_account', 'save_member', 'release_seat', 'create_guest_link', 'my_private_items', 'list_invites', 'mark_tour']) {
  const args = { trip_snapshot: { p_trip: T.id }, my_private_items: { p_trip: T.id }, apply_changes: { p_trip: T.id, p_ops: [] }, create_trip: { p: {} }, create_invite: { p_trip: T.id }, redeem_invite: { p_token: 'x' }, create_reset_link: { p_user: ana.id }, save_member: { p_trip: T.id, p_key: 'ana', p_set: {} }, release_seat: { p_trip: T.id, p_key: 'ben' }, create_guest_link: { p_trip: T.id }, list_invites: { p_trip: T.id }, mark_tour: { p_seen: ['basics'] } }[f] || {};
  const r = await rpc(null, f, args); ok(r.status === 401 || r.status === 403 || r.status === 404, `anon cannot call ${f}`, r);
}
ok(!(await auth('signup', { email: `x-${uniq()}@example.com`, password: 'correct horse' })).ok, 'no account without an invite');
ok(!(await auth('signup', { email: `x-${uniq()}@example.com`, password: 'correct horse', data: { invite: 'nope' } })).ok, 'no account with a made-up invite');
ok(!(await auth('signup', { data: {} })).ok, 'no anonymous account');

section('On another trip');
for (const t of TABLES.filter(t => t !== 'profiles' && t !== 'trips')) { const r = await rest(stranger, `${t}?select=*&trip_id=eq.${T.id}`); ok(r.ok && !r.data.length, `a stranger reads nothing from ${t}`, r); }
ok((await rest(stranger, `trips?id=eq.${T.id}`)).data.length === 0, 'a stranger cannot see the trip');
ok(!(await rpc(stranger, 'trip_snapshot', { p_trip: T.id })).ok, 'a stranger gets no snapshot');
ok(!(await rpc(stranger, 'apply_changes', { p_trip: T.id, p_ops: [{ t: 'item', id: 'zz', set: { list: 'shopping', body: 'x' } }] })).ok, 'a stranger cannot save');
ok(!(await rest(stranger, 'stops', { method: 'POST', body: { trip_id: T.id, id: 'zz', day: '2027-03-02', start_min: 1, length_min: 30, act_id: 'x' } })).ok, 'a stranger cannot insert by hand');
await rest(stranger, `stops?trip_id=eq.${T.id}`, { method: 'PATCH', body: { title: 'hacked' } });
ok(sql(`select count(*) from public.stops where title = 'hacked'`) === '0', 'a stranger cannot update by hand');
for (const [f, a] of [['save_member', { p_key: 'ben', p_set: { name: 'x' } }], ['release_seat', { p_key: 'ben' }], ['create_invite', {}], ['list_invites', {}], ['create_guest_link', {}], ['list_guest_links', {}]])
  ok(!(await rpc(stranger, f, { p_trip: T.id, ...a })).ok, `a stranger cannot ${f}`);
{ // An id that exists on another trip is simply a different row.
  const r = await apply(U.ana, U.id, [{ t: 'stop', id: 'stop-0001', set: { day: '2027-03-02', start_min: 60, length_min: 30, act_id: 'x', title: 'theirs' } }]);
  ok(r[0].ok && sql(`select title from public.stops where trip_id='${T.id}' and id='stop-0001'`) === 'Pier', 'the same id on another trip touches only that trip', r);
}

section('Read Only');
{
  const s = (await rpc(cora, 'trip_snapshot', { p_trip: T.id })).data;
  ok(s.stops.length === 1 && s.stops[0].people.length === 2, 'sees the plan', s);
  ok(s.stay_secrets.length === 0 && s.stays[0].address === '1 Example Way', 'sees the address but not the door code');
  ok(!JSON.stringify(s).includes('0000#') && !JSON.stringify(s).includes('example-pw'), 'no code anywhere in what it is sent');
  ok((await rest(cora, 'stay_secrets')).data.length === 0, 'nor by asking the table');
  const before = sql(`select rev from public.trips where id='${T.id}'`);
  const r = await apply(cora, T.id, [
    { t: 'stop', id: 'stop-0001', set: { title: 'x' } }, { t: 'stop', id: 'stop-0001', del: true }, { t: 'stop', id: 'new-1', set: { day: '2027-03-02', start_min: 1, length_min: 30, act_id: 'x' } },
    { t: 'secret', id: '1', set: { door_code: '1' } }, { t: 'note', id: '2027-03-02', text: 'x', base: 'hello' }, { t: 'chat', id: 'c-9', set: { who: 'cora', body: 'x', sent_at: '2027-01-01T00:00:00Z' } },
    { t: 'trip', set: { name: 'x' } }, { t: 'member', id: 'ben', set: { name: 'x' } }, { t: 'member', id: 'cora', set: { role: 'trip_admin' } }, { t: 'stop', id: 'stop-0001', people_del: ['ben'] }]);
  ok(r.length === 10 && r.every(x => !x.ok), 'every change is refused', r);
  ok(sql(`select rev from public.trips where id='${T.id}'`) === before, 'and nothing moved');
  for (const t of ['stop_people', 'flight_people', 'stops', 'list_items', 'trip_members', 'private_items']) await rest(cora, `${t}?trip_id=eq.${T.id}`, { method: 'DELETE' });
  ok(sql(`select (select count(*) from public.stop_people where trip_id='${T.id}') || ',' || (select count(*) from public.stops where trip_id='${T.id}')`) === '2,1', 'deleting by hand does nothing');
  ok((await apply(cora, T.id, [{ t: 'mine', list: 'souvenirs', id: 's-1', set: { body: 'Shell' } }]))[0].ok, 'keeps its own private list');
  ok((await apply(cora, T.id, [{ t: 'member', id: 'cora', set: { color: '#112233', phone: '555 010 0000' } }]))[0].ok, 'edits its own colour and phone');
}

section('Crew');
{
  const r = await apply(ben, T.id, [
    { t: 'stop', id: 'stop-0001', set: { done: true }, people_add: ['cora'] }, { t: 'secret', id: '1', set: { wifi: 'new-net' } },
    { t: 'trip', set: { name: 'x' } }, { t: 'trip', set: { end_date: '2027-03-02' } }, { t: 'member', id: 'ben', set: { role: 'trip_admin' } }, { t: 'member', id: 'ana', set: { name: 'x' } },
    { t: 'member', id: 'zed', set: { name: 'Zed' } }, { t: 'member', id: 'cora', set: { removed: true } }, { t: 'chat', id: 'c-2', set: { who: 'ana', body: 'forged', sent_at: '2027-01-01T00:00:00Z' } }]);
  ok(r.slice(0, 2).every(x => x.ok), 'edits plans and the house card', r);
  ok(r.slice(2).every(x => !x.ok), 'cannot change the trip, roles, other people, or speak as someone else', r);
  for (const [t, body] of [['trips', { name: 'x' }], ['trip_members', { role: 'trip_admin' }], ['profiles', { is_system_admin: true }]]) { const x = await rest(ben, `${t}?${t === 'trips' ? 'id=eq.' + T.id : t === 'profiles' ? 'id=eq.' + ben.id : 'trip_id=eq.' + T.id}`, { method: 'PATCH', body, headers: { prefer: 'return=representation' } }); ok(!x.ok || !x.data.length, `nor by patching ${t}`, x); }
  ok(!(await rest(ben, `profiles`, { method: 'POST', body: { id: ben.id, is_system_admin: true } })).ok, 'nor by inserting a profile');
  ok(!(await rest(ben, `stops`, { method: 'POST', body: { trip_id: T.id, id: 'q1', day: '2027-03-02', start_min: 1, length_min: 30, act_id: 'x', created_by: ana.id } })).ok, 'cannot say that someone else added a stop');
  await rest(ben, `stops?trip_id=eq.${T.id}`, { method: 'DELETE' });
  ok(sql(`select count(*) from public.stops where trip_id='${T.id}'`) === '1', 'cannot wipe a table');
  ok(!(await rpc(ben, 'create_invite', { p_trip: T.id })).ok && !(await rpc(ben, 'create_guest_link', { p_trip: T.id })).ok && !(await rpc(ben, 'list_invites', { p_trip: T.id })).ok, 'cannot make or see links');
  ok(!(await rpc(ben, 'list_accounts')).ok && !(await rpc(ben, 'create_reset_link', { p_user: ana.id })).ok, 'cannot list accounts or reset a password');
  ok((await rest(ben, 'profiles')).data.length === 1, 'sees only its own account');
}

section('Private lists');
{
  for (const [who, name] of [[ben, 'crew'], [cora, 'read only'], [stranger, 'a stranger']]) ok(!(await rest(who, `private_items?trip_id=eq.${T.id}&member_key=eq.ana`)).data.length, `${name} cannot read Ana's`);
  sql(`select private.make_system_admin('${ben.email}')`);
  ok((await rpc(ben, 'trip_snapshot', { p_trip: U.id })).ok, 'System Admin opens every trip');
  ok(!(await rest(ben, 'private_items?member_key=neq.ben')).data.length, 'but System Admin reads no one else\'s private list');
  ok((await rpc(ben, 'my_private_items', { p_trip: T.id })).data.length === 0, 'not through the app\'s own call either');
  sql(`update public.profiles set is_system_admin = false where id = '${ben.id}'`);
  const add = await rest(ben, 'private_items', { method: 'POST', body: { trip_id: T.id, member_key: 'ana', id: 'x1', list: 'packing', body: 'planted' } });
  ok(!add.ok, 'nobody can plant an item in another person\'s list', add);
  ok(!(await rest(ben, 'private_items', { method: 'POST', body: { trip_id: T.id, member_key: 'ben', id: 'x1', list: 'packing', body: 'x', owner_id: ana.id } })).ok, 'or hand one of theirs to someone');
  await rest(ben, `private_items?trip_id=eq.${T.id}`, { method: 'PATCH', body: { body: 'x' } });
  ok(sql(`select body from public.private_items where trip_id='${T.id}' and member_key='ana'`) === 'Hat', 'or change one');
  // Imported before its person joined: nobody reads it, then only they do.
  sql(`insert into public.private_items (trip_id, member_key, id, list, body) values ('${T.id}', 'dev', 'g1', 'souvenirs', 'Surprise')`);
  ok(!JSON.stringify((await rest(ana, 'private_items')).data).includes('Surprise'), 'an unclaimed list is closed to the Trip Admin');
  ok((await rpc(ana, 'create_invite', { p_trip: T.id, p_key: 'dev' })).data.message === 'lists_waiting', 'and they cannot make the link that opens it, to use themselves');
  const link = key => sql(`select private.first_invite('${T.slug}', '${key}')`), inv = link('dev');   // as System Admin would
  const dev = await signUp(`dev-${T.label}@example.com`, 'correct horse', inv, 'Dev'); await rpc(dev, 'redeem_invite', { p_token: inv });
  ok((await rpc(dev, 'my_private_items', { p_trip: T.id })).data[0]?.body === 'Surprise', 'and opens for its person once they join');
  await apply(dev, T.id, [{ t: 'mine', list: 'packing', id: 'own1', set: { body: 'Typed by Dev' } }]);
  ok((await rpc(ana, 'release_seat', { p_trip: T.id, p_key: 'dev' })).ok, 'the admin can free a seat');
  ok(!(await rest(dev, 'private_items')).data.some(i => i.body === 'Surprise'), 'and a list that was waiting goes back to waiting');
  const inv2 = link('dev');
  const other = await signUp(`other-${T.label}@example.com`, 'correct horse', inv2, 'Other'); await rpc(other, 'redeem_invite', { p_token: inv2 });
  const got = (await rest(other, 'private_items')).data;
  ok(got.some(i => i.body === 'Surprise') && !got.some(i => i.body === 'Typed by Dev'), 'the right person then gets it, and nothing the last one wrote', got);
  ok((await apply(other, T.id, [{ t: 'mine', list: 'packing', id: 'own1', set: { body: 'Same id' } }]))[0].ok, 'and can use the same ids');
  ok(!(await rpc(dev, 'trip_snapshot', { p_trip: T.id })).ok, 'and the last one is off the trip');
}

section('Invite links');
{
  const mk = async (a) => (await rpc(ana, 'create_invite', { p_trip: T.id, ...a })).data;
  ok(!(await rpc(ana, 'create_invite', { p_trip: T.id, p_role: 'trip_admin' })).ok, 'a group link cannot hand out Trip Admin');
  const g = await mk({ p_role: 'read_only' });
  sql(`insert into public.private_items (trip_id, member_key, id, list, body) values ('${T.id}', 'eli', 'e1', 'packing', 'Secret')`);
  const peek = (await rpc(null, 'peek_invite', { p_token: g.token })).data;
  ok(peek.ok && peek.trip.name && !JSON.stringify(peek).includes(T.id), 'a link shows which trip it is for');
  ok(!peek.seats.some(s => s.key === 'eli' || s.key === 'ana'), 'a group link does not offer a seat with private lists waiting, or an admin\'s', peek.seats);
  const n = await signUp(`new-${T.label}@example.com`, 'correct horse', g.token, 'Nia');
  ok(!(await rpc(n, 'redeem_invite', { p_token: g.token, p_key: 'eli' })).ok && !(await rpc(n, 'redeem_invite', { p_token: g.token, p_key: 'ben' })).ok, 'and cannot be talked into one');
  const j = await rpc(n, 'redeem_invite', { p_token: g.token, p_name: 'Nia' }); ok(j.ok && j.data.me === 'nia', 'joins as someone new', j);
  ok(sql(`select role from public.trip_members where trip_id='${T.id}' and key='nia'`) === 'read_only', 'with the role on the link');
  ok((await rpc(n, 'redeem_invite', { p_token: g.token })).data.already === true, 'opening it again is harmless');
  ok(!('invite' in (n.user.user_metadata || {})) || sql(`select raw_user_meta_data ? 'invite' from auth.users where id='${n.id}'`) === 'f', 'the invite is not kept on the account');
  await rpc(ana, 'revoke_invite', { p_trip: T.id, p_id: g.id });
  ok((await rpc(null, 'peek_invite', { p_token: g.token })).data.why === 'link_off', 'a link that was turned off says so');
  ok(!(await auth('signup', { email: `y-${uniq()}@example.com`, password: 'correct horse', data: { invite: g.token } })).ok, 'and makes no more accounts');
  sql(`delete from public.private_items where trip_id='${T.id}' and member_key='eli'`);
  const p = await mk({ p_key: 'eli' }), p2 = await mk({ p_key: 'eli' });
  ok((await rpc(null, 'peek_invite', { p_token: p.token })).data.why === 'link_off' && (await rpc(null, 'peek_invite', { p_token: p2.token })).data.person.name === 'Eli', 'a new personal link replaces the old one');
  sql(`update private.invites set expires_at = now() - interval '1 minute' where id = '${p2.id}'`);
  ok((await rpc(n, 'redeem_invite', { p_token: p2.token })).data.already && !(await rpc(U.ben, 'redeem_invite', { p_token: p2.token })).ok, 'an expired link lets nobody in');
  const p3 = await mk({ p_key: 'eli' });
  const [a, b] = await Promise.all([signUp(`e1-${T.label}@example.com`, 'correct horse', p3.token, 'E1'), signUp(`e2-${T.label}@example.com`, 'correct horse', p3.token, 'E2')]);
  const both = await Promise.all([rpc(a, 'redeem_invite', { p_token: p3.token }), rpc(b, 'redeem_invite', { p_token: p3.token })]);
  ok(both.filter(x => x.ok).length === 1, 'two people racing on one personal link: one gets the seat', both.map(x => x.data));
  ok(!(await rpc(U.ana, 'revoke_invite', { p_trip: T.id, p_id: p3.id })).ok, 'another trip\'s admin cannot touch these links');
}

section('Running a trip');
{
  ok(!(await rpc(ana, 'save_member', { p_trip: T.id, p_key: 'ana', p_set: { role: 'crew' } })).ok, 'the last Trip Admin cannot step down');
  ok(!(await rpc(ana, 'save_member', { p_trip: T.id, p_key: 'ana', p_set: { removed: true } })).ok, 'or leave');
  ok((await rpc(ana, 'save_member', { p_trip: T.id, p_key: 'ben', p_set: { role: 'trip_admin' } })).ok && (await rpc(ana, 'save_member', { p_trip: T.id, p_key: 'ana', p_set: { role: 'crew' } })).ok, 'until there is another');
  ok(!(await rpc(ana, 'create_invite', { p_trip: T.id })).ok, 'and the old one is then Crew');
  ok((await rpc(ben, 'save_member', { p_trip: T.id, p_key: 'cora', p_set: { removed: true } })).ok && !(await rpc(cora, 'trip_snapshot', { p_trip: T.id })).ok, 'removing someone closes the trip to them at once');
  const c = await rpc(cora, 'create_trip', { p: { name: 'Cabin', start_date: '2027-05-01', end_date: '2027-05-03', crew: ['Fay', 'Gus', 'Fay'] } });
  ok(c.ok, 'anyone with an account can start a trip', c);
  const mine = (await rpc(cora, 'my_trips')).data; ok(mine.length === 1 && mine[0].role === 'trip_admin' && mine[0].crew.length === 4, 'and runs it', mine);
}

section('A new password by link');
{
  sql(`select private.make_system_admin('${ben.email}')`);
  const t = (await rpc(ben, 'create_reset_link', { p_user: ana.id })).data;
  ok((await rpc(null, 'peek_reset_link', { p_token: t })).data.ok === true, 'the link opens');
  ok(!(await rpc(null, 'use_reset_link', { p_token: t, p_password: 'short' })).ok, 'a short password is refused');
  const refresh = (await auth('token?grant_type=password', { email: ana.email, password: ana.password })).data.refresh_token;
  ok((await rpc(null, 'use_reset_link', { p_token: t, p_password: 'battery staple' })).ok, 'a good one is taken');
  ok((await signIn(ana.email, 'battery staple')).token && (await signIn(ana.email, ana.password)).error, 'the new one signs in, the old one does not');
  ok(!(await auth('token?grant_type=refresh_token', { refresh_token: refresh })).ok, 'phones on the old password are signed out');
  ok(!(await rpc(null, 'use_reset_link', { p_token: t, p_password: 'battery staple 2' })).ok, 'the link works once');
  ok(!(await rpc(null, 'use_reset_link', { p_token: 'x', p_password: 'battery staple 2' })).ok, 'a made-up link does nothing');
}

section('Guest links');
{
  const g = (await rpc(ben, 'create_guest_link', { p_trip: T.id })).data;
  const v = (await rpc(null, 'guest_view', { p_token: g.token })).data;
  ok(v.ok && v.stops[0].name === 'Pier walk' && v.stays === null, 'shows the plan and not where you are staying', v);
  ok(!/0000|example-pw|new-net|555 010/.test(JSON.stringify(v)), 'no codes or phone numbers');
  await rpc(ben, 'revoke_guest_link', { p_trip: T.id, p_id: g.id }); ok(!(await rpc(null, 'guest_view', { p_token: g.token })).data.ok, 'and can be turned off');
}

section('Bad values');
{
  const bad = [
    { t: 'stop', id: `x');alert(1)//`, set: { day: '2027-03-02', start_min: 1, length_min: 30, act_id: 'x' } },
    { t: 'stop', id: 'b1', set: { day: '2027-03-02', start_min: 1, length_min: 30, act_id: `'"><img>` } },
    { t: 'stop', id: 'b2', set: { day: '2027-03-02', start_min: 1, length_min: 30, act_id: 'x', override: { url: 'javascript:alert(1)' } } },
    { t: 'idea', id: 'b3', set: { name: 'x', url: 'javascript:alert(1)' } }, { t: 'idea', id: 'b4', set: { name: 'x', url: 'https://a.example/" onclick="x' } },
    { t: 'stop', id: 'b5', set: { day: 'nope' } }, { t: 'member', id: 'cora', set: { color: 'red;background:url(x)' } }, { t: 'nope', id: 'x' },
    { t: 'item', id: 'b6', set: { list: 'shopping', body: '' } }, { t: 'stay', id: '1', set: { link: 'data:text/html,x' } }];
  const r = await apply(ben, T.id, [...bad, { t: 'item', id: 'good', set: { list: 'shopping', body: 'Kept' } }]);
  ok(r.slice(0, bad.length).every(x => !x.ok), 'each is refused', r); ok(r.at(-1).ok, 'and does not take the good one down with it');
  ok(!(await rpc(ben, 'trip_snapshot', { p_trip: 'not-a-uuid' })).ok, 'a nonsense trip id is refused');
}
section('Stars');
{
  const T = await crewTrip(), star = (id, who, on = true) => ({ t: 'star', id, who, on }), stars = async w => JSON.stringify((await rpc(w, 'trip_snapshot', { p_trip: T.id })).data.idea_stars.map(s => `${s.idea} ${s.who} ${s.on}`));
  const both = await Promise.all([apply(T.ana, T.id, [star('hi-a', 'ana')]), apply(T.ben, T.id, [star('hi-a', 'ben'), star('hi-b')])]);
  ok(both.flat().every(r => r.ok) && await stars(T.cora) === '["hi-a ana true","hi-a ben true","hi-b ben true"]', 'two people starring at once both count, and everyone sees them', await stars(T.cora));
  ok(!(await apply(T.ben, T.id, [star('hi-a', 'ana', false)]))[0].ok && !(await apply(T.ben, T.id, [star('hi-c', 'cora')]))[0].ok, 'nobody stars for someone else, or takes theirs off');
  await rest(T.ben, `idea_stars?trip_id=eq.${T.id}&member_key=eq.ana`, { method: 'PATCH', body: { starred: false } }); ok((await stars(T.ana)).includes('hi-a ana true'), 'not at the data API either');
  ok(!(await apply(T.cora, T.id, [star('hi-a', 'cora')]))[0].ok, 'Read Only looks');
  await apply(T.ben, T.id, [star('hi-b', 'ben', false)]); ok((await stars(T.ana)).includes('hi-b ben false'), 'a star taken off is known to be off');
}

section('One seat, several people');
{
  const S = await crewTrip(), link = () => sql(`select private.first_invite('${S.slug}', 'dev')`), mine = async w => (await rpc(w, 'my_private_items', { p_trip: S.id })).data.map(i => i.body).sort().join();
  sql(`insert into public.private_items (trip_id, member_key, id, list, body) values ('${S.id}', 'dev', 'w1', 'packing', 'Waiting one'), ('${S.id}', 'dev', 'w2', 'packing', 'Waiting two')`);
  let l = link(); const dev = await signUp(`d1-${S.label}@example.com`, 'correct horse', l, 'Dev'); await rpc(dev, 'redeem_invite', { p_token: l });
  await apply(dev, S.id, [{ t: 'mine', list: 'packing', id: 'own', set: { body: 'DEV SECRET' } }, { t: 'mine', list: 'packing', id: 'w1', del: true }, { t: 'mine', list: 'packing', id: 'w2', set: { body: 'typed over' } }]);
  for (let i = 0; i < 2; i++) { await rpc(S.ana, 'save_member', { p_trip: S.id, p_key: 'dev', p_set: { removed: true } }); await rpc(S.ana, 'save_member', { p_trip: S.id, p_key: 'dev', p_set: { removed: false } }); l = link(); await rpc(dev, 'redeem_invite', { p_token: l }); }
  ok((await mine(dev)).includes('DEV SECRET'), 'someone who comes back finds their own things');
  await rpc(S.ana, 'release_seat', { p_trip: S.id, p_key: 'dev' }); l = link();
  const eve = await signUp(`e9-${S.label}@example.com`, 'correct horse', l, 'Eve'); await rpc(eve, 'redeem_invite', { p_token: l });
  ok(await mine(eve) === 'Waiting one,Waiting two', 'the next person gets what was waiting, as it was, and nothing of theirs, however often they came and went', await mine(eve));
  await rpc(S.ana, 'save_member', { p_trip: S.id, p_key: 'fay', p_set: { name: 'Fay' } }); l = (await rpc(S.ana, 'create_invite', { p_trip: S.id, p_key: 'fay' })).data.token; await rpc(dev, 'redeem_invite', { p_token: l });
  ok(await mine(dev) === 'DEV SECRET', 'and in another seat they still have their own', await mine(dev));
}

section('What the deep review found');
{
  const V = await crewTrip(), at = (id, act, start) => ({ t: 'stop', id, set: { day: '2027-03-02', start_min: start, length_min: 60, act_id: act, title: act }, people_add: ['ben'] });
  await apply(V.ben, V.id, [at('s1', 'custom-1', 600), { t: 'idea', id: 'custom-1', set: { name: 'Party', note: 'secret' } }, at('s2', 'x', 700)]);
  await apply(V.ben, V.id, [{ t: 'idea', id: 'custom-1', del: true }, { t: 'stop', id: 's2', del: true }]);
  ok((await rpc(V.ben, 'trip_snapshot', { p_trip: V.id })).data.ideas[0]?.note === 'secret', 'an idea deleted while it is on a day keeps its details');
  ok(!(await rest(V.cora, `stops?trip_id=eq.${V.id}&id=eq.s2`)).data.length && (await rest(V.ben, `stops?trip_id=eq.${V.id}&id=eq.s2`)).data.length === 1, 'Read Only does not see what was removed');
  const rev = (await rpc(V.ben, 'trip_snapshot', { p_trip: V.id })).data.rev;
  ok((await rpc(V.ben, 'apply_changes', { p_trip: V.id, p_rev: rev, p_ops: [at('s3', 'y', 800)] })).data.results[0].ok, 'a save on the newest copy goes through');
  ok((await rpc(V.ben, 'apply_changes', { p_trip: V.id, p_rev: rev, p_ops: [at('s4', 'z', 900)] })).data.moved === true && !sql(`select 1 from public.stops where trip_id='${V.id}' and id='s4'`), 'a save on an older copy writes nothing and says so');
  await rpc(V.ana, 'save_member', { p_trip: V.id, p_key: 'eli', p_set: { removed: true } });
  ok(!(await rest(V.cora, `trip_members?trip_id=eq.${V.id}&key=eq.eli`)).data.length, 'nor someone who was taken off');
  await rpc(V.ana, 'save_member', { p_trip: V.id, p_key: 'eli', p_set: { name: 'Eli' } });
  ok(sql(`select removed_at is null from public.trip_members where trip_id='${V.id}' and key='eli'`) === 't', 'adding them again puts them back');
  await apply(V.ben, V.id, [{ t: 'note', id: '2027-03-03', text: 'Dinner at', base: '' }, { t: 'note', id: '2027-03-03', text: 'Dinner at Marios', base: '' }]);
  ok(sql(`select body from public.day_notes where trip_id='${V.id}'`) === 'Dinner at Marios', 'a note sent again with more typed is one note');
  const g = (await rpc(V.ana, 'create_invite', { p_trip: V.id, p_key: 'dev' })).data.token, many = [];
  for (let i = 0; i < 7; i++) many.push((await signUp(`many${i}-${V.label}@example.com`, 'correct horse', g, 'M')).error ? 0 : 1);
  ok(many.reduce((a, b) => a + b) === 5, 'one link makes only a few accounts', many);
  const boss = await signUp(`boss-${V.label}@example.com`, 'correct horse', (await rpc(V.ana, 'create_invite', { p_trip: V.id })).data.token, 'Boss'); sql(`select private.make_system_admin('boss-${V.label}@example.com')`);
  const reset = (await rpc(boss, 'create_reset_link', { p_user: V.ben.id })).data;
  await auth('user', { password: 'brand new one' }, { method: 'PUT', token: V.ben.token });
  ok((await rpc(null, 'peek_reset_link', { p_token: reset })).data.ok === false, 'choosing a new password ends an old reset link');
  const p = { name: 'Twice', start_date: '2027-05-01', end_date: '2027-05-03' }, two = await Promise.all([rpc(V.ben, 'create_trip', { p: { ...p, slug: 'tw-' + V.label } }), rpc(V.ben, 'create_trip', { p: { ...p, slug: 'tx-' + V.label } })]);
  ok(two[0].data.id && two[0].data.id === two[1].data.id, 'a new trip sent twice is one trip', two.map(t => t.data));
  sql(`create table public.zz_later (id int); insert into public.zz_later values (1)`); await new Promise(r => setTimeout(r, 300));
  ok(sql(`select count(*) from information_schema.role_table_grants where table_name='zz_later' and grantee in ('anon','authenticated')`) === '0', 'a table added later starts closed'); sql(`drop table public.zz_later`);
  const jobs = []; for (let i = 0; i < 12; i++) jobs.push(rpc(V.ana, 'save_member', { p_trip: V.id, p_key: 'eli', p_set: { color: '#00000' + (i % 10) } }), apply(V.ben, V.id, [at('d' + i, 'q', 600 + i)]));
  const all = await Promise.all(jobs); ok(all.every(r => r.ok || (Array.isArray(r) && r[0].ok)), 'people changes and plan changes at once all go through');
}

section('Stops with no time');
{
  const W = await crewTrip(), add = (id, set) => ({ t: 'stop', id, set: { day: '2027-03-02', length_min: 60, act_id: id, title: id, ...set } });
  const row = id => sql(`select coalesce(start_min::text, 'none') || ' ' || coalesce(pos::text, 'none') from public.stops where trip_id='${W.id}' and id='${id}'`);
  let r = await apply(W.ben, W.id, [add('first', { pos: 570 }), add('dinner', { start_min: 1140 }), add('second', { pos: 600.5 })]);
  ok(r.every(x => x.ok) && row('first') === 'none 570' && row('dinner') === '1140 none' && row('second') === 'none 600.5', 'saved with a place and no time', [r, row('first')]);
  r = await apply(W.ben, W.id, [add('lost', {})]);
  ok(!r[0].ok && row('lost') === '', 'a stop with neither is refused: it would be nowhere', r);
  r = await apply(W.ben, W.id, [add('far', { pos: 1e9 }), add('odd', { pos: 'x' })]);
  ok(r.every(x => !x.ok), 'and so is a place that is not one', r);
  r = await apply(W.ben, W.id, [{ t: 'stop', id: 'dinner', set: { start_min: null, pos: 700 } }, { t: 'stop', id: 'first', set: { start_min: 540, pos: null } }]);
  ok(r.every(x => x.ok) && row('dinner') === 'none 700' && row('first') === '540 none', 'a time comes off, and goes on', r);
  r = await apply(W.ben, W.id, [{ t: 'stop', id: 'dinner', set: { pos: null } }]);
  ok(!r[0].ok && row('dinner') === 'none 700', 'but not both at once', r);
  const snap = (await rpc(W.cora, 'trip_snapshot', { p_trip: W.id })).data.stops.find(x => x.id === 'dinner');
  ok(snap && snap.start_min === null && snap.pos === 700, 'and everyone on the trip is told both', snap);
  ok(!(await apply(W.cora, W.id, [{ t: 'stop', id: 'dinner', set: { pos: 1 } }]))[0].ok, 'Read Only cannot reorder a day');
  const g = (await rpc(W.ana, 'create_guest_link', { p_trip: W.id })).data, v = (await rpc(null, 'guest_view', { p_token: g.token })).data;
  ok(v.stops.map(x => x.name).join() === 'first,second,dinner', 'a guest gets the day in its order', v.stops);
}

section('The look around');
{
  const tours = async u => (await rpc(u, 'my_account')).data.tours;
  ok(JSON.stringify(await tours(ben)) === '[]', 'nobody has seen it to begin with', await tours(ben));
  ok((await rpc(ben, 'mark_tour', { p_seen: ['basics'] })).ok && JSON.stringify(await tours(ben)) === '["basics"]', 'it is remembered', await tours(ben));
  await rpc(ben, 'mark_tour', { p_seen: ['invite'] }); await rpc(ben, 'mark_tour', { p_seen: ['basics'] });
  ok(JSON.stringify(await tours(ben)) === '["basics","invite"]', 'added to, and never twice', await tours(ben));
  ok(!(await rpc(ben, 'mark_tour', { p_seen: ['anything else'] })).ok && !(await rpc(ben, 'mark_tour', { p_seen: [null] })).ok, 'only the words it knows');
  await rpc(ben, 'mark_tour', { p_seen: ['start'] }); ok(JSON.stringify(await tours(ben)) === '["basics","invite","start"]', 'and all three of those', await tours(ben));
  ok(JSON.stringify(await tours(ana)) === '[]' && JSON.stringify(await tours(cora)) === '[]', 'for nobody else', [await tours(ana), await tours(cora)]);
  await rest(ben, `profiles?id=eq.${ana.id}`, { method: 'PATCH', body: { tours: ['basics'] } });
  ok(JSON.stringify(await tours(ana)) === '[]', 'nor by hand');
  ok((await rpc(cora, 'mark_tour', { p_seen: ['basics'] })).ok, 'Read Only people have one too');
}

done();
