-- What the app calls. Everything not listed in the grants at the end is out of
-- reach of the API.
--
-- "security invoker" functions run as the caller, so the table rules in the
-- previous file still decide every row. "security definer" ones can do more
-- than their caller, so each checks for itself who is asking, first.

-- Errors the app words for people start with a code it recognises.
create function private.refuse(p_code text) returns void
language plpgsql set search_path = '' as $$
begin raise exception using errcode = 'P0001', message = p_code; end $$;

create function private.hash_token(p text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(coalesce(p, ''), 'UTF8')), 'hex')
$$;
-- 160 random bits, in letters and digits that survive being texted.
create function private.new_token() returns text
language sql volatile set search_path = '' as $$
  select encode(extensions.gen_random_bytes(20), 'hex')
$$;

-- ── Reading a trip ────────────────────────────────────────────────────────
-- One round trip for the whole thing, or a word that nothing has changed.
create function public.trip_snapshot(p_trip uuid, p_known_rev bigint default null) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare v_rev bigint; v_role text;
begin
  select t.rev into v_rev from public.trips t where t.id = p_trip;
  if v_rev is null then perform private.refuse('not_on_trip'); end if;
  v_role := private.role_on(p_trip);
  if p_known_rev = v_rev then
    return jsonb_build_object('rev', v_rev, 'unchanged', true, 'role', v_role, 'me', private.my_key(p_trip));
  end if;
  return jsonb_build_object(
    'rev', v_rev, 'role', v_role, 'me', private.my_key(p_trip),
    'trip', (select to_jsonb(t) - 'rev' - 'created_by' - 'updated_at' from public.trips t where t.id = p_trip),
    'members', coalesce((select jsonb_agg(to_jsonb(m) - 'user_id' - 'trip_id' - 'created_at' - 'updated_at'
                          || jsonb_build_object('joined', m.user_id is not null) order by m.position, m.key)
                         from public.trip_members m where m.trip_id = p_trip and m.removed_at is null), '[]'),
    'stops', coalesce((select jsonb_agg(to_jsonb(s) - 'trip_id' - 'created_by' - 'updated_by' - 'updated_at' - 'deleted_at'
                          || jsonb_build_object('people', coalesce((select jsonb_agg(p.member_key order by p.position, p.member_key)
                               from public.stop_people p where p.trip_id = p_trip and p.stop_id = s.id), '[]'))
                          order by s.day, s.start_min, s.created_at, s.id)
                       from public.stops s where s.trip_id = p_trip and s.deleted_at is null), '[]'),
    'ideas', coalesce((select jsonb_agg(to_jsonb(i) - 'trip_id' - 'created_by' - 'updated_by' - 'created_at' - 'updated_at' - 'deleted_at' order by i.position, i.id)
                       from public.ideas i where i.trip_id = p_trip and (i.deleted_at is null
                         -- Deleted on one phone while another put it on a day: the stop still needs it.
                         or exists (select 1 from public.stops s where s.trip_id = p_trip and s.act_id = i.id and s.deleted_at is null))), '[]'),
    'idea_state', coalesce((select jsonb_agg(to_jsonb(i) - 'trip_id' - 'created_by' - 'updated_by' - 'created_at' - 'updated_at' - 'deleted_at' order by i.id)
                       from public.idea_state i where i.trip_id = p_trip and i.deleted_at is null), '[]'),
    'idea_stars', coalesce((select jsonb_agg(jsonb_build_object('idea', s.idea_id, 'who', s.member_key, 'on', s.starred) order by s.idea_id, s.member_key)
                       from public.idea_stars s where s.trip_id = p_trip), '[]'),
    'flights', coalesce((select jsonb_agg(to_jsonb(f) - 'trip_id' - 'created_by' - 'updated_by' - 'created_at' - 'updated_at' - 'deleted_at'
                          || jsonb_build_object('people', coalesce((select jsonb_agg(p.member_key order by p.position, p.member_key)
                               from public.flight_people p where p.trip_id = p_trip and p.flight_id = f.id), '[]'))
                          order by f.position, f.id)
                       from public.flights f where f.trip_id = p_trip and f.deleted_at is null), '[]'),
    'list_items', coalesce((select jsonb_agg(to_jsonb(i) - 'trip_id' - 'created_by' - 'updated_by' - 'created_at' - 'updated_at' - 'deleted_at' order by i.position, i.id)
                       from public.list_items i where i.trip_id = p_trip and i.deleted_at is null), '[]'),
    'stays', coalesce((select jsonb_agg(to_jsonb(i) - 'trip_id' - 'created_by' - 'updated_by' - 'created_at' - 'updated_at' - 'deleted_at' order by i.id)
                       from public.stays i where i.trip_id = p_trip and i.deleted_at is null), '[]'),
    'stay_secrets', coalesce((select jsonb_agg(to_jsonb(i) - 'trip_id' - 'created_by' - 'updated_by' - 'created_at' - 'updated_at' - 'deleted_at' order by i.id)
                       from public.stay_secrets i where i.trip_id = p_trip and i.deleted_at is null), '[]'),
    'page_data', coalesce((select jsonb_object_agg(d.id, d.value) from public.page_data d where d.trip_id = p_trip and d.deleted_at is null), '{}'),
    'day_notes', coalesce((select jsonb_agg(jsonb_build_object('day', n.day, 'body', n.body) order by n.day)
                       from public.day_notes n where n.trip_id = p_trip), '[]'),
    'chat', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'who', c.who, 'body', c.body, 'sent_at', c.sent_at) order by c.sent_at, c.id)
                       from public.chat_messages c where c.trip_id = p_trip), '[]')
  );
end $$;

create function public.my_private_items(p_trip uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(i) - 'trip_id' - 'owner_id' - 'member_key' - 'created_at' - 'updated_at' - 'deleted_at'
                            order by i.list, i.position, i.id), '[]')
  from public.private_items i
  where i.trip_id = p_trip and i.owner_id = (select auth.uid()) and i.member_key = private.my_key(p_trip) and i.deleted_at is null
$$;

-- Every trip the caller can open, for the hub.
create function public.my_trips() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'slug', t.slug, 'legacy_id', t.legacy_id, 'name', t.name, 'emoji', t.emoji, 'theme', t.theme,
      'location', t.location, 'address', t.address, 'start_date', t.start_date, 'end_date', t.end_date,
      'acts_key', t.acts_key, 'day_ids', t.day_ids, 'created_at', t.created_at,
      'role', private.role_on(t.id), 'me', private.my_key(t.id),
      'crew', (select coalesce(jsonb_agg(jsonb_build_object('key', m.key, 'name', m.name, 'color', m.color) order by m.position, m.key), '[]')
               from public.trip_members m where m.trip_id = t.id and m.removed_at is null)
    ) order by t.start_date desc, t.slug), '[]')
  from public.trips t
$$;

-- ── Saving ────────────────────────────────────────────────────────────────
-- Lays a partial change over a small object. A null takes the key out.
create function private.patched(p_old jsonb, p_patch jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce((select jsonb_object_agg(k.key, k.value)
                   from jsonb_each(coalesce(p_old, '{}') || coalesce(p_patch, '{}')) k
                   where not (coalesce(p_patch, '{}') ? k.key and p_patch -> k.key = 'null'::jsonb)), '{}')
$$;

-- Two people wrote in the same note. Keep what is saved and add the lines the
-- other person wrote that are not in it, so neither loses a word.
create function private.both_texts(p_base text, p_saved text, p_mine text) returns text
language plpgsql immutable set search_path = '' as $$
declare v_add text;
begin
  if p_saved is null or p_saved = coalesce(p_base, '') or p_saved = p_mine then return p_mine; end if;
  if p_mine = coalesce(p_base, '') then return p_saved; end if;
  -- One is the other with more typed: the longer one has it all.
  if btrim(p_saved) <> '' and strpos(p_mine, p_saved) > 0 then return p_mine; end if;
  if btrim(p_mine) <> '' and strpos(p_saved, p_mine) > 0 then return p_saved; end if;
  select string_agg(l.line, E'\n' order by l.n) into v_add
  from regexp_split_to_table(p_mine, E'\r?\n') with ordinality l(line, n)
  where btrim(l.line) <> ''
    and not exists (select 1 from regexp_split_to_table(p_saved, E'\r?\n') s(line) where btrim(s.line) = btrim(l.line))
    and not exists (select 1 from regexp_split_to_table(coalesce(p_base, ''), E'\r?\n') b(line) where btrim(b.line) = btrim(l.line));
  return case when v_add is null then p_saved when p_saved = '' then v_add else p_saved || E'\n' || v_add end;
end $$;

-- People on a trip. Your own row is yours to edit; the rest is for whoever
-- runs the trip.
create function private.save_member(p_trip uuid, p_key text, p_set jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_run boolean := private.can_run(p_trip);
  v_me  text    := private.my_key(p_trip);
  m     public.trip_members;
  v_set jsonb   := coalesce(p_set, '{}');
begin
  if v_run is not true and v_me is null then perform private.refuse('not_on_trip'); end if;
  perform private.lock_trip(p_trip);   -- the same order a save takes, so the two never wait on each other
  select * into m from public.trip_members t where t.trip_id = p_trip and t.key = p_key for update;
  if not found then
    if not v_run then perform private.refuse('only_admin_adds_people'); end if;
    if (select count(*) from public.trip_members t where t.trip_id = p_trip) >= 100 then perform private.refuse('too_many_people'); end if;
    insert into public.trip_members (trip_id, key, name, color, role, position)
    values (p_trip, p_key, btrim(v_set ->> 'name'), v_set ->> 'color', coalesce((v_set ->> 'role')::public.trip_role, 'crew'),
            coalesce((select max(t.position) + 1 from public.trip_members t where t.trip_id = p_trip), 0));
    return;
  end if;
  if not v_run and p_key is distinct from v_me then perform private.refuse('not_your_row'); end if;
  -- Adding someone who was taken off puts them back.
  if m.removed_at is not null and v_run and not v_set ? 'removed' then v_set := v_set || '{"removed": false}'; end if;
  if (v_set ? 'role' or v_set ? 'removed') and not v_run then perform private.refuse('only_admin_changes_roles'); end if;
  -- A phone number belongs to the person whose it is, once they have signed in.
  if v_set ? 'phone' and p_key is distinct from v_me and m.user_id is not null then perform private.refuse('not_your_row'); end if;

  if v_set ? 'removed' then perform private.leave_seat(p_trip, p_key); end if;
  update public.trip_members t set
    name       = case when v_set ? 'name'       then btrim(v_set ->> 'name') else t.name end,
    color      = case when v_set ? 'color'      then v_set ->> 'color' else t.color end,
    phone      = case when v_set ? 'phone'      then nullif(v_set ->> 'phone', '') else t.phone end,
    join_date  = case when v_set ? 'join_date'  then (v_set ->> 'join_date')::date else t.join_date end,
    leave_date = case when v_set ? 'leave_date' then (v_set ->> 'leave_date')::date else t.leave_date end,
    role       = case when v_set ? 'role'       then (v_set ->> 'role')::public.trip_role else t.role end,
    removed_at = case when v_set ? 'removed'    then case when (v_set ->> 'removed')::boolean then now() end else t.removed_at end,
    -- Taken off the trip, or put back on: either way the seat is free again.
    user_id    = case when v_set ? 'removed'    then null else t.user_id end,
    claimed_at = case when v_set ? 'removed'    then null else t.claimed_at end,
    updated_at = now()
  where t.trip_id = p_trip and t.key = p_key;

  -- A trip that has someone running it cannot lose the last one.
  if m.role = 'trip_admin' and m.user_id is not null and m.removed_at is null
     and not private.is_system_admin()
     and not exists (select 1 from public.trip_members t where t.trip_id = p_trip and t.role = 'trip_admin'
                     and t.user_id is not null and t.removed_at is null) then
    perform private.refuse('last_admin');
  end if;
end $$;
create function public.save_member(p_trip uuid, p_key text, p_set jsonb) returns void
language sql security invoker set search_path = '' as $$ select private.save_member(p_trip, p_key, p_set) $$;

-- When a seat is freed, lists that were already waiting in it before this
-- person sat down go back to waiting. What they wrote themselves stays theirs
-- alone, under ids that do not get in the next person's way.
create function private.leave_seat(p_trip uuid, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.trip_members;
begin
  select * into m from public.trip_members t where t.trip_id = p_trip and t.key = p_key;
  if m.user_id is null then return; end if;
  update public.private_items p set (section, body, checked, position, extra, owner_id, handed, deleted_at) =
    (select r.section, r.body, r.checked, r.position, r.extra, null::uuid, null::jsonb, null::timestamptz
     from jsonb_populate_record(null::public.private_items, p.handed) r)
  where p.trip_id = p_trip and p.member_key = p_key and p.owner_id = m.user_id and p.handed is not null;
  update public.private_items p set id = 'kept-' || replace(gen_random_uuid()::text, '-', '')
  where p.trip_id = p_trip and p.member_key = p_key and p.owner_id = m.user_id;
end $$;
-- Frees a seat when the wrong person claimed it.
create function public.release_seat(p_trip uuid, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_run(p_trip) then perform private.refuse('only_admin'); end if;
  if p_key = private.my_key(p_trip) then perform private.refuse('not_yourself'); end if;
  perform private.lock_trip(p_trip);
  perform private.leave_seat(p_trip, p_key);
  update public.trip_members t set user_id = null, claimed_at = null, updated_at = now()
  where t.trip_id = p_trip and t.key = p_key;
end $$;

-- One change to one row. Runs as the caller: the table rules decide.
create function private.apply_op(p_trip uuid, op jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  k       text  := op ->> 't';
  v_id    text  := op ->> 'id';
  v_set   jsonb := coalesce(op -> 'set', '{}');
  v_tbl   text;
  v_cols  text[];
  v_patch text[] := '{}';
  v_cur   jsonb;
  v_use   text[];
  v_list  text;
  v_n     integer;
  c       text;
begin
  case k
    when 'stop' then v_tbl := 'stops'; v_patch := array['override', 'extra'];
      v_cols := array['day','start_min','length_min','act_id','title','who','meal','drive','done','override','extra'];
    when 'idea' then v_tbl := 'ideas'; v_patch := array['extra'];
      v_cols := array['name','kind','emoji','length_min','cost','note','address','url','lat','lng','closed_days','added_by','position','extra'];
    when 'idea_state' then v_tbl := 'idea_state';
      v_cols := array['hidden','ratings','lookup','set_aside'];
    when 'flight' then v_tbl := 'flights'; v_patch := array['extra'];
      v_cols := array['flight_date','from_place','to_place','num','departs','arrives','next_day','note','position','extra'];
    when 'item' then v_tbl := 'list_items'; v_patch := array['extra'];
      v_cols := array['list','day','meal','for_whom','section','body','checked','position','extra'];
    when 'stay' then v_tbl := 'stays';
      v_cols := array['name','address','link','check_in','check_out','lat','lng','pin_lat','pin_lng'];
    when 'secret' then v_tbl := 'stay_secrets';
      v_cols := array['door_code','wifi','wifi_pw','notes'];

    when 'trip' then
      select to_jsonb(t) into v_cur from public.trips t where t.id = p_trip;
      if v_set ? 'extra' then v_set := jsonb_set(v_set, '{extra}', private.patched(v_cur -> 'extra', v_set -> 'extra')); end if;
      update public.trips t set (name, emoji, theme, location, address, start_date, end_date, acts_key, extra) =
        (select r.name, r.emoji, r.theme, r.location, r.address, r.start_date, r.end_date, r.acts_key, r.extra
         from jsonb_populate_record(t, v_set - 'id' - 'slug' - 'rev') r)
      where t.id = p_trip;
      get diagnostics v_n = row_count;
      if v_n = 0 then perform private.refuse('only_admin'); end if;
      return;
    when 'page' then
      -- Objects are laid over what is there, key by key; anything else is replaced.
      select to_jsonb(d) into v_cur from public.page_data d where d.trip_id = p_trip and d.id = v_id;
      insert into public.page_data as d (trip_id, id, value) values (p_trip, v_id,
        case when op ? 'patch' then private.patched(case when jsonb_typeof(v_cur -> 'value') = 'object' and v_cur ->> 'deleted_at' is null then v_cur -> 'value' end, op -> 'patch') else op -> 'value' end)
      on conflict (trip_id, id) do update set value = excluded.value, deleted_at = null;
      return;
    when 'member' then
      perform private.save_member(p_trip, v_id, v_set);
      return;
    when 'note' then
      insert into public.day_notes as n (trip_id, day, body) values (p_trip, v_id::date, coalesce(op ->> 'text', ''))
      on conflict (trip_id, day) do update set body = private.both_texts(op ->> 'base', n.body, excluded.body);
      return;
    when 'star' then
      insert into public.idea_stars as s (trip_id, idea_id, member_key, starred)
      values (p_trip, v_id, coalesce(op ->> 'who', private.my_key(p_trip)), coalesce((op ->> 'on')::boolean, true))
      on conflict (trip_id, idea_id, member_key) do update set starred = excluded.starred;
      return;
    when 'chat' then
      insert into public.chat_messages (trip_id, id, who, body, sent_at)
      values (p_trip, v_id, v_set ->> 'who', v_set ->> 'body', (v_set ->> 'sent_at')::timestamptz)
      on conflict (trip_id, id) do nothing;
      return;
    when 'mine' then
      -- A change to an item of your own, or a new one.
      if coalesce((op ->> 'del')::boolean, false) then
        update public.private_items i set deleted_at = now()
        where i.trip_id = p_trip and i.member_key = private.my_key(p_trip) and i.list = op ->> 'list' and i.id = v_id;
        return;
      end if;
      select to_jsonb(i) into v_cur from public.private_items i
      where i.trip_id = p_trip and i.member_key = private.my_key(p_trip) and i.list = op ->> 'list' and i.id = v_id;
      if v_set ? 'extra' then v_set := jsonb_set(v_set, '{extra}', private.patched(v_cur -> 'extra', v_set -> 'extra')); end if;
      if v_cur is null then
        insert into public.private_items (trip_id, member_key, id, list, section, body, checked, position, extra)
        values (p_trip, private.my_key(p_trip), v_id, op ->> 'list', v_set ->> 'section', v_set ->> 'body',
                coalesce((v_set ->> 'checked')::boolean, false), coalesce((v_set ->> 'position')::double precision, 0), coalesce(v_set -> 'extra', '{}'));
      else
        update public.private_items i set (section, body, checked, position, extra, deleted_at) =
          (select r.section, r.body, r.checked, r.position, r.extra, null::timestamptz from jsonb_populate_record(i, v_set - 'owner_id') r)
        where i.trip_id = p_trip and i.member_key = private.my_key(p_trip) and i.list = op ->> 'list' and i.id = v_id;
      end if;
      return;
    else perform private.refuse('unknown_change');
  end case;

  -- Everything else is the same three moves on a different table.
  if coalesce((op ->> 'del')::boolean, false) then
    execute format('update public.%I set deleted_at = now() where trip_id = $1 and id = $2 and deleted_at is null', v_tbl) using p_trip, v_id;
    if not private.can_edit(p_trip) then perform private.refuse('read_only'); end if;
    return;
  end if;

  execute format('select to_jsonb(t) from public.%I t where t.trip_id = $1 and t.id = $2', v_tbl) into v_cur using p_trip, v_id;
  foreach c in array v_patch loop
    if v_set ? c then v_set := jsonb_set(v_set, array[c], private.patched(v_cur -> c, v_set -> c)); end if;
  end loop;
  select array_agg(x) into v_use from unnest(v_cols) x where v_set ? x;

  if v_cur is null then
    if v_use is null then perform private.refuse('nothing_to_add'); end if;
    v_list := (select string_agg(format('%I', x), ', ') from unnest(v_use) x);
    execute format('insert into public.%I (trip_id, id, %s) select $1, $2, %s from jsonb_populate_record(null::public.%I, $3)',
                   v_tbl, v_list, v_list, v_tbl) using p_trip, v_id, v_set;
  else
    -- Changing something that was removed brings it back: an edit is a sign
    -- that somebody still wants it.
    if v_use is null then
      execute format('update public.%I set deleted_at = null where trip_id = $1 and id = $2', v_tbl) using p_trip, v_id;
    else
      v_list := (select string_agg(format('%I', x), ', ') from unnest(v_use) x);
      execute format('update public.%I t set (%s, deleted_at) = (select %s, null::timestamptz from jsonb_populate_record(null::public.%I, $3)) where t.trip_id = $1 and t.id = $2',
                     v_tbl, v_list, (select string_agg(format('%I', x), ', ') from unnest(v_use) x), v_tbl) using p_trip, v_id, v_set;
    end if;
    get diagnostics v_n = row_count;
    if v_n = 0 then perform private.refuse('read_only'); end if;
  end if;

  -- Who is going. People are added and taken off one by one, so two people
  -- ticking different names both count.
  if k in ('stop', 'flight') then
    v_list := case k when 'stop' then 'stop' else 'flight' end;
    if jsonb_typeof(op -> 'people_add') = 'array' then
      execute format('insert into public.%I (trip_id, %I, member_key, position)
                      select $1, $2, a.key, a.n from jsonb_array_elements_text($3) with ordinality a(key, n)
                      where exists (select 1 from public.trip_members m where m.trip_id = $1 and m.key = a.key)
                      on conflict (trip_id, %I, member_key) do nothing',
                     v_list || '_people', v_list || '_id', v_list || '_id') using p_trip, v_id, op -> 'people_add';
    end if;
    if jsonb_typeof(op -> 'people_del') = 'array' then
      execute format('delete from public.%I where trip_id = $1 and %I = $2 and member_key in (select jsonb_array_elements_text($3))',
                     v_list || '_people', v_list || '_id') using p_trip, v_id, op -> 'people_del';
    end if;
  end if;
end $$;

-- Taken first, so two saves to one trip queue up instead of deadlocking.
create function private.lock_trip(p_trip uuid) returns void
language sql security definer set search_path = '' as $$
  select 1 from public.trips where id = p_trip and private.can_read(p_trip) for update
$$;

-- A batch of changes. Each stands alone: one that is refused is reported and
-- the rest are kept. Anything that is not a refusal (a lost connection, a
-- timeout) fails the whole call, and the phone sends it again.
-- p_rev is the revision the phone was looking at. If somebody saved since, nothing
-- is written: the phone fetches theirs, lays its own change on top, and sends that.
create function public.apply_changes(p_trip uuid, p_ops jsonb, p_rev bigint default null) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare op jsonb; v_out jsonb := '[]'; v_code text; v_msg text;
begin
  if private.role_on(p_trip) is null then perform private.refuse('not_on_trip'); end if;
  if jsonb_typeof(p_ops) is distinct from 'array' or jsonb_array_length(p_ops) > 1000 then perform private.refuse('bad_batch'); end if;
  perform private.lock_trip(p_trip);
  if p_rev is not null and p_rev <> (select t.rev from public.trips t where t.id = p_trip) then return jsonb_build_object('moved', true); end if;
  for op in select value from jsonb_array_elements(p_ops) loop
    begin
      perform private.apply_op(p_trip, op);
      v_out := v_out || jsonb_build_array(jsonb_build_object('ok', true));
    exception when others then
      get stacked diagnostics v_code = returned_sqlstate, v_msg = message_text;
      -- Refusals: no permission, bad value, broken rule, or one of ours.
      if v_code not in ('42501', 'P0001') and left(v_code, 2) not in ('22', '23') then raise; end if;
      v_out := v_out || jsonb_build_array(jsonb_build_object('ok', false, 'code', v_code,
        'why', case when v_code = 'P0001' then v_msg when v_code = '42501' then 'read_only' else 'bad_value' end));
    end;
  end loop;
  return jsonb_build_object('results', v_out, 'rev', (select t.rev from public.trips t where t.id = p_trip));
end $$;

-- ── Trips ─────────────────────────────────────────────────────────────────
create function private.key_for(p_trip uuid, p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_base text; v_key text; n integer := 2;
begin
  v_base := left(coalesce(nullif(regexp_replace(regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'), '(^-+|-+$)', '', 'g'), ''), 'guest'), 60);
  v_key := v_base;
  while exists (select 1 from public.trip_members m where m.trip_id = p_trip and m.key = v_key) loop
    v_key := v_base || '-' || n; n := n + 1;
  end loop;
  return v_key;
end $$;

-- Whoever makes a trip runs it.
create function public.create_trip(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_trip public.trips; v_name text; v_color text; v_mine text; n integer := 1; v_key text;
begin
  if v_uid is null then perform private.refuse('sign_in'); end if;
  if (select count(*) from public.trips t where t.created_by = v_uid) >= 50 then perform private.refuse('too_many_trips'); end if;
  -- Asked again because the first answer got lost: it is the same trip.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 1));
  select t.* into v_trip from public.trips t where t.created_by = v_uid and t.created_at > now() - interval '10 minutes'
    and t.name = btrim(p ->> 'name') and t.start_date = (p ->> 'start_date')::date and t.end_date = (p ->> 'end_date')::date limit 1;
  if found then return jsonb_build_object('id', v_trip.id, 'slug', v_trip.slug, 'me', private.my_key(v_trip.id)); end if;
  if jsonb_typeof(p -> 'crew') = 'array' and jsonb_array_length(p -> 'crew') > 50 then perform private.refuse('too_many_people'); end if;
  select nullif(btrim(display_name), ''), color into v_mine, v_color from public.profiles where id = v_uid;
  v_mine := coalesce(v_mine, 'Organizer');
  insert into public.trips (slug, legacy_id, name, emoji, theme, location, address, start_date, end_date, acts_key, created_by)
  values (coalesce(p ->> 'slug', 'trip-' || encode(extensions.gen_random_bytes(6), 'hex')), p ->> 'legacy_id', btrim(p ->> 'name'),
          coalesce(p ->> 'emoji', ''), coalesce(p ->> 'theme', 'ocean'), coalesce(p ->> 'location', ''), coalesce(p ->> 'address', ''),
          (p ->> 'start_date')::date, (p ->> 'end_date')::date, p ->> 'acts_key', v_uid)
  returning * into v_trip;
  v_key := private.key_for(v_trip.id, v_mine);
  insert into public.trip_members (trip_id, key, user_id, name, color, role, position, claimed_at)
  values (v_trip.id, v_key, v_uid, v_mine, v_color, 'trip_admin', 0, now());
  for v_name in select btrim(value) from jsonb_array_elements_text(case when jsonb_typeof(p -> 'crew') = 'array' then p -> 'crew' else '[]' end) loop
    continue when v_name = '' or lower(v_name) = lower(v_mine);
    insert into public.trip_members (trip_id, key, name, position) values (v_trip.id, private.key_for(v_trip.id, v_name), left(v_name, 60), n);
    n := n + 1;
  end loop;
  return jsonb_build_object('id', v_trip.id, 'slug', v_trip.slug, 'me', v_key);
end $$;

-- ── Invites ───────────────────────────────────────────────────────────────
-- A personal link opens one named seat, once. A group link lets several people
-- in, but only as Crew or Read Only, and never into a seat that already has
-- private lists waiting in it: a wrong tap there would show them to a stranger.
create function public.create_invite(p_trip uuid, p_key text default null, p_role text default 'crew', p_days integer default 14) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_token text := private.new_token(); m public.trip_members; v_id uuid; v_role public.trip_role := p_role::public.trip_role;
begin
  if not private.can_run(p_trip) then perform private.refuse('only_admin'); end if;
  if p_days is null or p_days not between 1 and 60 then perform private.refuse('bad_value'); end if;
  if p_key is not null then
    select * into m from public.trip_members t where t.trip_id = p_trip and t.key = p_key and t.removed_at is null;
    if not found then perform private.refuse('no_such_person'); end if;
    if m.user_id is not null then perform private.refuse('already_joined'); end if;
    -- Whoever opens this link gets the private lists waiting in the seat, so
    -- only System Admin hands those out.
    if not private.is_system_admin() and exists (select 1 from public.private_items p
        where p.trip_id = p_trip and p.member_key = p_key and p.owner_id is null) then perform private.refuse('lists_waiting'); end if;
    v_role := m.role;
    -- One live link per person: making another turns the last one off.
    update private.invites i set revoked_at = now() where i.trip_id = p_trip and i.member_key = p_key and i.revoked_at is null;
  elsif v_role = 'trip_admin' then perform private.refuse('admin_needs_personal_link');
  end if;
  insert into private.invites (trip_id, token_hash, member_key, role, expires_at, created_by)
  values (p_trip, private.hash_token(v_token), p_key, v_role, now() + make_interval(days => p_days), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', now() + make_interval(days => p_days));
end $$;

create function public.list_invites(p_trip uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_run(p_trip) then perform private.refuse('only_admin'); end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'key', i.member_key, 'role', i.role, 'uses', i.uses,
            'expires_at', i.expires_at, 'created_at', i.created_at) order by i.created_at desc), '[]')
          from private.invites i where i.trip_id = p_trip and i.revoked_at is null and i.expires_at > now());
end $$;
create function public.revoke_invite(p_trip uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_run(p_trip) then perform private.refuse('only_admin'); end if;
  update private.invites i set revoked_at = now() where i.id = p_id and i.trip_id = p_trip and i.revoked_at is null;
end $$;

-- The one reason a link does not work, or null when it does.
create function private.invite_problem(i private.invites) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when i.id is null then 'no_such_link'
    when i.revoked_at is not null then 'link_off'
    when i.expires_at <= now() then 'link_expired'
    when i.member_key is not null and exists (select 1 from public.trip_members m
      where m.trip_id = i.trip_id and m.key = i.member_key and (m.user_id is not null or m.removed_at is not null)) then 'link_used'
    -- Once is once, even if the seat is freed again later.
    when i.uses >= case when i.member_key is null then 50 else 1 end then 'link_used'
  end
$$;
create function private.open_seats(p_trip uuid) returns table (key text, name text, color text)
language sql stable security definer set search_path = '' as $$
  select m.key::text, m.name, m.color::text from public.trip_members m
  where m.trip_id = p_trip and m.user_id is null and m.removed_at is null and m.role <> 'trip_admin'
    and not exists (select 1 from public.private_items p where p.trip_id = m.trip_id and p.member_key = m.key and p.owner_id is null)
  order by m.position, m.key
$$;

-- What the join page shows before anyone has an account.
create function public.peek_invite(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare i private.invites; v_why text; t public.trips;
begin
  select * into i from private.invites x where x.token_hash = private.hash_token(p_token);
  v_why := private.invite_problem(i);
  -- Signed in and already in that seat: the link has simply done its job.
  if v_why = 'link_used' and auth.uid() is not null and private.my_key(i.trip_id) is not null then v_why := null; end if;
  if v_why is not null then return jsonb_build_object('ok', false, 'why', v_why); end if;
  select * into t from public.trips x where x.id = i.trip_id;
  return jsonb_build_object('ok', true,
    'trip', jsonb_build_object('name', t.name, 'emoji', t.emoji, 'location', t.location, 'start_date', t.start_date, 'end_date', t.end_date),
    'role', i.role,
    'person', (select jsonb_build_object('key', m.key, 'name', m.name, 'color', m.color) from public.trip_members m where m.trip_id = i.trip_id and m.key = i.member_key),
    'seats', case when i.member_key is null then (select coalesce(jsonb_agg(jsonb_build_object('key', s.key, 'name', s.name, 'color', s.color)), '[]') from private.open_seats(i.trip_id) s) end);
end $$;

create function public.redeem_invite(p_token text, p_key text default null, p_name text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i private.invites; v_uid uuid := auth.uid(); v_why text; v_key text; v_slug text; v_name text;
begin
  if v_uid is null then perform private.refuse('sign_in'); end if;
  select * into i from private.invites x where x.token_hash = private.hash_token(p_token) for update;
  if i.id is null then perform private.refuse('no_such_link'); end if;
  select t.slug into v_slug from public.trips t where t.id = i.trip_id for update;
  -- Already on the trip: say where, change nothing.
  v_key := private.my_key(i.trip_id);
  if v_key is not null then return jsonb_build_object('slug', v_slug, 'trip', i.trip_id, 'me', v_key, 'already', true); end if;
  v_why := private.invite_problem(i);
  if v_why is not null then perform private.refuse(v_why); end if;

  if i.member_key is not null then v_key := i.member_key;
  elsif p_key is not null then
    if not exists (select 1 from private.open_seats(i.trip_id) s where s.key = p_key) then perform private.refuse('seat_taken'); end if;
    v_key := p_key;
  else
    v_name := left(btrim(coalesce(p_name, '')), 60);
    if v_name = '' then perform private.refuse('name_needed'); end if;
    if (select count(*) from public.trip_members m where m.trip_id = i.trip_id) >= 100 then perform private.refuse('too_many_people'); end if;
    v_key := private.key_for(i.trip_id, v_name);
    insert into public.trip_members (trip_id, key, name, role, position)
    values (i.trip_id, v_key, v_name, i.role, coalesce((select max(m.position) + 1 from public.trip_members m where m.trip_id = i.trip_id), 0));
  end if;

  update public.trip_members m set user_id = v_uid, claimed_at = now(), updated_at = now(),
    phone = coalesce(m.phone, (select p.phone from public.profiles p where p.id = v_uid)),
    color = coalesce(m.color, (select p.color from public.profiles p where p.id = v_uid))
  where m.trip_id = i.trip_id and m.key = v_key and m.user_id is null and m.removed_at is null;
  if not found then perform private.refuse('seat_taken'); end if;
  -- The lists that were waiting in this seat become this person's alone.
  update public.private_items p set owner_id = v_uid,
    handed = jsonb_build_object('section', p.section, 'body', p.body, 'checked', p.checked, 'position', p.position, 'extra', p.extra)
  where p.trip_id = i.trip_id and p.member_key = v_key and p.owner_id is null;
  -- Back on the trip in another seat: their own things come along.
  update public.private_items p set member_key = v_key where p.trip_id = i.trip_id and p.owner_id = v_uid and p.member_key <> v_key
    and not exists (select 1 from public.private_items q where q.trip_id = p.trip_id and q.member_key = v_key and q.list = p.list and q.id = p.id);
  update private.invites x set uses = uses + 1 where x.id = i.id;
  update public.profiles p set display_name = (select m.name from public.trip_members m where m.trip_id = i.trip_id and m.key = v_key)
  where p.id = v_uid and btrim(p.display_name) = '';
  return jsonb_build_object('slug', v_slug, 'trip', i.trip_id, 'me', v_key);
end $$;

-- ── Accounts ──────────────────────────────────────────────────────────────
-- Nobody can make an account without a working invite, so a stranger who finds
-- the site cannot sign up. The invite is taken out of what gets stored.
create function private.before_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare i private.invites;
begin
  select * into i from private.invites x where x.token_hash = private.hash_token(new.raw_user_meta_data ->> 'invite');
  if private.invite_problem(i) is not null then raise exception using errcode = 'P0001', message = 'invite_needed'; end if;
  update private.invites x set signups = x.signups + 1
  where x.id = i.id and x.signups < case when x.member_key is null then 60 else 5 end;
  if not found then raise exception using errcode = 'P0001', message = 'invite_needed'; end if;
  new.raw_user_meta_data := coalesce(new.raw_user_meta_data, '{}') - 'invite';
  return new;
end $$;
create trigger beach_please_invited before insert on auth.users for each row execute function private.before_new_user();
-- The sign-in server writes the same details once more right after.
create function private.forget_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
begin new.raw_user_meta_data := new.raw_user_meta_data - 'invite'; return new; end $$;
create trigger beach_please_forget before update on auth.users for each row
  when (new.raw_user_meta_data ? 'invite') execute function private.forget_invite();

-- A new password, however it came about, ends any link still out there.
create function private.password_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin update private.reset_links r set used_at = now() where r.user_id = new.id and r.used_at is null; return null; end $$;
create trigger beach_please_password after update of encrypted_password on auth.users for each row
  when (new.encrypted_password is distinct from old.encrypted_password) execute function private.password_changed();

create function private.after_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name) values (new.id, left(btrim(coalesce(new.raw_user_meta_data ->> 'name', '')), 60))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger beach_please_profile after insert on auth.users for each row execute function private.after_new_user();

create function public.my_account() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('name', p.display_name, 'phone', p.phone, 'color', p.color, 'system_admin', p.is_system_admin)
  from public.profiles p where p.id = (select auth.uid())
$$;
create function public.list_accounts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_system_admin() then perform private.refuse('only_system_admin'); end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'email', u.email, 'system_admin', p.is_system_admin,
            'last_sign_in', u.last_sign_in_at,
            'trips', (select coalesce(jsonb_agg(jsonb_build_object('name', t.name, 'role', m.role) order by t.start_date desc), '[]')
                      from public.trip_members m join public.trips t on t.id = m.trip_id where m.user_id = p.id and m.removed_at is null))
            order by p.display_name), '[]')
          from public.profiles p join auth.users u on u.id = p.id);
end $$;

-- A new-password link that System Admin can text to someone who is locked out,
-- so getting back in does not hang on an email arriving.
create function public.create_reset_link(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_token text := private.new_token();
begin
  if not private.is_system_admin() then perform private.refuse('only_system_admin'); end if;
  if not exists (select 1 from auth.users u where u.id = p_user) then perform private.refuse('no_such_person'); end if;
  update private.reset_links r set used_at = now() where r.user_id = p_user and r.used_at is null;
  insert into private.reset_links (token_hash, user_id, expires_at, created_by)
  values (private.hash_token(v_token), p_user, now() + interval '2 days', auth.uid());
  return v_token;
end $$;
create function public.peek_reset_link(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('ok', true, 'email', u.email, 'name', p.display_name)
    from private.reset_links r join auth.users u on u.id = r.user_id join public.profiles p on p.id = r.user_id
    where r.token_hash = private.hash_token(p_token) and r.used_at is null and r.expires_at > now()), jsonb_build_object('ok', false))
$$;
create function public.use_reset_link(p_token text, p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.reset_links; v_email text;
begin
  select * into r from private.reset_links x where x.token_hash = private.hash_token(p_token) for update;
  if r.user_id is null or r.used_at is not null or r.expires_at <= now() then perform private.refuse('link_expired'); end if;
  if length(coalesce(p_password, '')) < 8 then perform private.refuse('password_short'); end if;
  if octet_length(p_password) > 72 then perform private.refuse('password_long'); end if;
  update private.reset_links x set used_at = now() where x.token_hash = r.token_hash;
  update auth.users u set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now()
  where u.id = r.user_id returning u.email into v_email;
  -- Signs out every phone that was using the old password.
  delete from auth.sessions s where s.user_id = r.user_id;
  return jsonb_build_object('ok', true, 'email', v_email);
end $$;

-- ── Guest links ───────────────────────────────────────────────────────────
-- For someone who is not on the trip: the plan, and nothing that opens a door
-- unless whoever made the link said so.
create function public.create_guest_link(p_trip uuid, p_days integer default 30, p_address boolean default false, p_codes boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_token text := private.new_token(); v_id uuid;
begin
  if not private.can_run(p_trip) then perform private.refuse('only_admin'); end if;
  if p_days is null or p_days not between 1 and 90 then perform private.refuse('bad_value'); end if;
  insert into private.guest_links (trip_id, token_hash, show_address, show_codes, expires_at, created_by)
  values (p_trip, private.hash_token(v_token), coalesce(p_address, false) or coalesce(p_codes, false), coalesce(p_codes, false), now() + make_interval(days => p_days), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token);
end $$;
create function public.list_guest_links(p_trip uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_run(p_trip) then perform private.refuse('only_admin'); end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'address', g.show_address, 'codes', g.show_codes, 'expires_at', g.expires_at, 'created_at', g.created_at) order by g.created_at desc), '[]')
          from private.guest_links g where g.trip_id = p_trip and g.revoked_at is null and g.expires_at > now());
end $$;
create function public.revoke_guest_link(p_trip uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_run(p_trip) then perform private.refuse('only_admin'); end if;
  update private.guest_links g set revoked_at = now() where g.id = p_id and g.trip_id = p_trip and g.revoked_at is null;
end $$;
create function public.guest_view(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare g private.guest_links;
begin
  select * into g from private.guest_links x where x.token_hash = private.hash_token(p_token) and x.revoked_at is null and x.expires_at > now();
  if g.id is null then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true,
    'trip', (select jsonb_build_object('name', t.name, 'emoji', t.emoji, 'location', t.location, 'start_date', t.start_date, 'end_date', t.end_date) from public.trips t where t.id = g.trip_id),
    'stops', (select coalesce(jsonb_agg(jsonb_build_object('day', s.day, 'start_min', s.start_min, 'length_min', s.length_min,
                'name', coalesce(nullif(s.override ->> 'name', ''), i.name, nullif(s.title, ''), 'Something planned')) order by s.day, s.start_min), '[]')
              from public.stops s left join public.ideas i on i.trip_id = s.trip_id and i.id = s.act_id
              where s.trip_id = g.trip_id and s.deleted_at is null),
    'stays', case when g.show_address then (select coalesce(jsonb_agg(jsonb_build_object('name', s.name, 'address', s.address, 'check_in', s.check_in, 'check_out', s.check_out)
                || case when g.show_codes then jsonb_build_object('door_code', x.door_code, 'wifi', x.wifi, 'wifi_pw', x.wifi_pw) else '{}' end order by s.id), '[]')
              from public.stays s left join public.stay_secrets x on x.trip_id = s.trip_id and x.id = s.id and x.deleted_at is null
              where s.trip_id = g.trip_id and s.deleted_at is null) end);
end $$;

-- ── First set-up, by the database owner only ──────────────────────────────
-- Makes the link the first person signs up with. From then on the app does it.
create function private.first_invite(p_slug text, p_key text) returns text
language plpgsql set search_path = '' as $$
declare v_token text := private.new_token(); v_trip uuid;
begin
  select t.id into strict v_trip from public.trips t where t.slug = p_slug;
  insert into private.invites (trip_id, token_hash, member_key, role, expires_at)
  select v_trip, private.hash_token(v_token), m.key, m.role, now() + interval '7 days'
  from public.trip_members m where m.trip_id = v_trip and m.key = p_key and m.user_id is null;
  if not found then raise exception 'that person is not on the trip, or has already joined'; end if;
  return v_token;
end $$;
create function private.make_system_admin(p_email text) returns void
language plpgsql set search_path = '' as $$
begin
  update public.profiles p set is_system_admin = true from auth.users u where u.id = p.id and lower(u.email) = lower(p_email);
  if not found then raise exception 'nobody has signed up with that address'; end if;
end $$;

-- ── Who may call what ─────────────────────────────────────────────────────
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'private' or (n.nspname = 'public' and p.proname in (
             'trip_snapshot','my_private_items','my_trips','save_member','release_seat','apply_changes','create_trip',
             'create_invite','list_invites','revoke_invite','peek_invite','redeem_invite','my_account','list_accounts',
             'create_reset_link','peek_reset_link','use_reset_link','create_guest_link','list_guest_links','revoke_guest_link','guest_view'))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
-- The table rules, and the functions that run as the caller, call these.
grant execute on function private.role_on(uuid), private.can_read(uuid), private.can_edit(uuid), private.can_run(uuid),
  private.my_key(uuid), private.is_system_admin(), private.refuse(text), private.patched(jsonb, jsonb), private.both_texts(text, text, text),
  private.save_member(uuid, text, jsonb), private.apply_op(uuid, jsonb), private.lock_trip(uuid) to authenticated;
grant execute on function public.trip_snapshot(uuid, bigint), public.my_private_items(uuid), public.my_trips(),
  public.save_member(uuid, text, jsonb), public.release_seat(uuid, text), public.apply_changes(uuid, jsonb, bigint), public.create_trip(jsonb),
  public.create_invite(uuid, text, text, integer), public.list_invites(uuid), public.revoke_invite(uuid, uuid),
  public.redeem_invite(text, text, text), public.my_account(), public.list_accounts(), public.create_reset_link(uuid),
  public.create_guest_link(uuid, integer, boolean, boolean), public.list_guest_links(uuid), public.revoke_guest_link(uuid, uuid) to authenticated;
-- Without signing in: look at a link you were sent, and nothing else.
grant execute on function public.peek_invite(text), public.peek_reset_link(text), public.use_reset_link(text, text), public.guest_view(text)
  to anon, authenticated;
