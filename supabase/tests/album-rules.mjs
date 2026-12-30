// The album's rules, one by one, for whatever set-up calls this with its people.
// Every id here is made up. `crew2` is a second crew member, if there is one.
export async function albumRules({ sql, rpc, ok, section, trip, other, admin, crew, crew2, look, stranger }) {
  let n = 0;
  const id = () => (++n).toString(16).padStart(32, '0'), key = 'c'.repeat(32), key2 = 'd'.repeat(32), secret = 'only-the-worker-knows', kept = sql(`select value from private.settings where name = 'album_worker'`);
  sql(`insert into private.settings (name, value) values ('album_worker', private.hash_token('${secret}')) on conflict (name) do update set value = excluded.value`);
  const p = (more = {}) => ({ key, day: '2027-03-02', taken: '2027-03-02T17:42:10', w: 400, h: 300, bytes: 5000000, stored: 5300000, ...more });
  const add = (who, i, more) => rpc(who, 'album_add', { p_trip: trip, p_id: i, p: p(more), p_secret: secret }), may = (who, i, stored = 5, k = key2) => rpc(who, 'album_may_add', { p_trip: trip, p_id: i, p_key: k, p_stored: stored });
  const open = async who => (await rpc(who, 'album_open', { p_trip: trip })).data, sees = async (who, i) => { const o = await open(who); return !!(o.photos || []).find(x => x.id === i); };
  const files = async (who, i) => { const r = await rpc(who, 'album_file', { p_trip: trip, p_id: i }); return r.ok ? (r.data ? 1 : 0) : r.data.message; };
  const fresh = async q => { const x = await q; return x.ok && x.data === null; };          // it was not there yet, and is now
  const why = r => (r.ok ? 'ok' : r.data && r.data.message);

  section('Not on the trip');
  const a = id(); ok(await fresh(add(crew, a)), 'crew can add a photo');
  for (const [f, args] of [['album_open', {}], ['album_file', { p_id: a }], ['album_may_add', { p_id: a, p_key: key, p_stored: 5 }], ['album_add', { p_id: id(), p: p(), p_secret: secret }], ['album_left', { p_file: `${a}-${key}` }], ['album_erased', { p_path: `${trip}/${a}-${key}`, p_secret: secret }], ['album_hide', { p_id: a }], ['album_restore', { p_id: a }], ['album_delete', { p_id: a }]]) {
    ok(!(await rpc(null, f, { p_trip: trip, ...args })).ok, `${f}: nothing without signing in`);
    ok(why(await rpc(stranger, f, { p_trip: trip, ...args })) === 'not_on_trip', `${f}: nothing for somebody on another trip`);
  }
  ok((await rpc(stranger, 'album_open', { p_trip: other })).data.photos.length === 0, 'a photo shows on its own trip only');

  section('Looking and adding');
  for (const who of [admin, crew, look]) ok(await sees(who, a) && await files(who, a) === 1, 'everyone on the trip sees it and can save it');
  ok(why(await add(look, id())) === 'read_only' && why(await may(look, id())) === 'read_only', 'Read Only cannot add');
  ok((await add(admin, a, { key: key2 })).data === key && (await may(admin, a)).data === key && (await open(crew)).photos.filter(x => x.id === a).length === 1 && (await open(crew)).photos.find(x => x.id === a).mine, 'the same photo twice is one photo, still its first owner’s');
  { const o = await open(look), x = o.photos[0]; ok(x.mine === false && x.who && x.taken === '2027-03-02T17:42:10' && !('created_by' in x) && !('used' in o), 'what is sent names a seat, not an account', x); }
  { const m = (await open(crew)).mark, r = (await rpc(crew, 'album_open', { p_trip: trip, p_known: m })).data; ok(r.unchanged && !r.photos, 'nothing new, nothing sent'); }
  for (const [what, i, more] of [['an id that is not one', 'x', {}], ['a key with a way out', id(), { key: '../../' }], ['a file too big', id(), { bytes: 50000000 }], ['no size', id(), { bytes: 0 }], ['no day', id(), { day: null }], ['a day that is not one', id(), { day: 'soon' }]]) ok(!(await add(crew, i, more)).ok, `refuses ${what}`);
  ok(!(await rpc(crew, 'album_add', { p_trip: trip, p_id: id(), p: p(), p_secret: 'guess' })).ok && !(await rpc(crew, 'album_add', { p_trip: trip, p_id: id(), p: p(), p_secret: null })).ok && !(await rpc(crew, 'album_unused', { p_path: `${trip}/${a}-${key}`, p_secret: 'guess' })).ok, 'nobody adds a photo by hand: only the Worker can say its files are there');
  ok((await rpc(crew, 'album_unused', { p_path: `${trip}/${a}-${key}`, p_secret: secret })).data === false && (await rpc(crew, 'album_unused', { p_path: `${trip}/${a}-${key2}`, p_secret: secret })).data === true, 'files that a photo uses are never cleared away');
  { const rev = sql(`select rev from public.trips where id='${trip}'`); await add(crew, id()); ok(sql(`select rev from public.trips where id='${trip}'`) === rev, 'adding a photo does not make every phone fetch the plan again'); }

  section('Taking down');
  ok(why(await rpc(look, 'album_hide', { p_trip: trip, p_id: a })) === 'read_only', 'Read Only cannot hide');
  const b = id(); await add(admin, b);
  ok(why(await rpc(crew, 'album_delete', { p_trip: trip, p_id: b })) === 'not_your_photo' && await sees(look, b), 'crew cannot delete somebody else’s');
  ok((await rpc(crew, 'album_hide', { p_trip: trip, p_id: b })).ok, 'but can hide it');
  for (const who of [crew, look]) ok(!await sees(who, b) && await files(who, b) === 0, 'and then the crew neither sees it nor can fetch it');
  ok(await sees(admin, b) && (await open(admin)).photos.find(x => x.id === b).hidden === true, 'whoever runs the trip still does, marked as hidden');
  ok((await open(look)).closed.includes(b) && (await open(crew)).closed.includes(b) && !(await open(admin)).closed.includes(b), 'and the Worker is told to keep its small copies from them');
  if (crew2) ok(why(await rpc(crew2, 'album_restore', { p_trip: trip, p_id: b })) === 'not_your_photo', 'a third person cannot put it back');
  ok(why(await rpc(look, 'album_restore', { p_trip: trip, p_id: b })) === 'read_only', 'nor can Read Only');
  ok(why(await may(crew, b)) === 'taken_down' && why(await add(crew, b)) === 'taken_down', 'adding it again does not bring it back');
  ok((await rpc(crew, 'album_restore', { p_trip: trip, p_id: b })).ok && await sees(look, b), 'whoever hid it can undo that');
  await rpc(admin, 'album_hide', { p_trip: trip, p_id: a });
  ok(await sees(crew, a) && await files(crew, a) === 1 && !await sees(look, a), 'whoever added a hidden photo still sees it');
  ok((await rpc(crew, 'album_restore', { p_trip: trip, p_id: a })).ok && await sees(look, a), 'and can put it back');

  section('Deleting');
  await rpc(crew, 'album_hide', { p_trip: trip, p_id: b });
  const path = (await rpc(admin, 'album_delete', { p_trip: trip, p_id: b })).data;
  ok(path === `${trip}/${b}-${key}`, 'whoever runs the trip deletes any photo, and is told which files to remove', path);
  for (const who of [admin, crew, look]) ok(!await sees(who, b) && await files(who, b) === 0, 'it is gone for everyone');
  ok((await open(admin)).erase.includes(`${b}-${key}`) && !(await open(look)).erase.length, 'until the files are gone, whoever may delete is asked to try again');
  ok(!(await rpc(admin, 'album_erased', { p_trip: trip, p_path: path, p_secret: 'guess' })).ok && (await open(admin)).erase.length === 1, 'nobody says by hand that they are');
  ok((await rpc(look, 'album_left', { p_trip: trip, p_file: `${b}-${key}` })).data === null && (await rpc(admin, 'album_left', { p_trip: trip, p_file: `${b}-${key}` })).data === path && (await rpc(admin, 'album_left', { p_trip: trip, p_file: `${a}-${key}` })).data === null, 'only files that no photo uses are named for clearing, and only to whoever may delete');
  ok((await rpc(admin, 'album_delete', { p_trip: trip, p_id: b })).data === path, 'asking twice answers the same');
  { const before = Number(sql('select private.album_used()')); await rpc(admin, 'album_erased', { p_trip: trip, p_path: path, p_secret: secret }); ok(!(await open(admin)).erase.length && Number(sql('select private.album_used()')) === before - 5300000, 'and then it is over, and its room is free again'); }
  ok(why(await add(crew, b, { key: key2 })) === 'taken_down' && await fresh(add(admin, b, { key: key2 })), 'one deleted after being taken down comes back only through whoever runs the trip');
  ok((await rpc(crew, 'album_delete', { p_trip: trip, p_id: a })).ok && !await sees(look, a), 'crew deletes their own');
  ok(why(await add(crew, a)) === 'gone' && why(await may(crew, a, 5, key)) === 'gone' && !await sees(look, a), 'a phone that asks once more with the same request does not bring it back');
  ok(await fresh(add(crew, a, { key: key2 })) && await sees(look, a), 'adding it again after a change of heart does');
  ok((await open(crew)).erase.includes(`${a}-${key}`) && (await rpc(crew, 'album_left', { p_trip: trip, p_file: `${a}-${key}` })).data === `${trip}/${a}-${key}` && (await rpc(crew, 'album_left', { p_trip: trip, p_file: `${a}-${key2}` })).data === null, 'and its first files are still to go, without touching the new ones');

  section('Room');
  const used = Number(sql('select private.album_used()'));
  sql(`insert into private.settings (name, value) values ('album_limit_mb', '${Math.ceil((used + 6000000) / 1e6)}') on conflict (name) do update set value = excluded.value`);
  const both = await Promise.all([add(crew, id()), add(admin, id()), add(crew, id())]);
  ok(both.filter(r => r.ok).length === 1 && both.filter(r => why(r) === 'album_full').length === 2, 'the last bit of room is given out once, even all at once', both.map(why));
  ok(why(await may(admin, id(), 5000000)) === 'album_full', 'and after that the album says it is full, before anything is sent');
  ok(sql(`select count(*) from public.photos where trip_id <> '${trip}'`) !== '' && (await may(crew, a, 5000000)).data === key2, 'one that is already in is still fine');
  sql(`delete from private.settings where name = 'album_limit_mb'`);

  section('Leaving');
  const uid = sql(`select created_by from public.photos where trip_id='${trip}' and id='${a}'`);
  sql(`update public.trip_members set removed_at = now(), user_id = null where trip_id='${trip}' and user_id='${uid}'`);
  ok(why(await rpc(crew, 'album_open', { p_trip: trip })) === 'not_on_trip' && why(await rpc(crew, 'album_delete', { p_trip: trip, p_id: a })) === 'not_on_trip', 'someone taken off the trip has no way in');
  ok(await sees(look, a), 'their photos stay for the crew');
  { const c = id(); await add(admin, c); sql(`delete from public.photos where trip_id='${trip}' and id='${c}'`); ok(sql(`select count(*) from private.album_leftovers where path = '${trip}/${c}-${key}'`) === '1', 'a photo removed in the database itself leaves a note of its files'); }
  sql(kept ? `update private.settings set value = '${kept}' where name = 'album_worker'` : `delete from private.settings where name = 'album_worker'`);
}
