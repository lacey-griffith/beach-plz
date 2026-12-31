-- Stops that have no time.
--
-- Only flights, reservations and check-ins need one. A stop without a time has no
-- start_min and says where it stands in its day's list instead: `pos`, on the
-- same scale as start_min only so that the two kinds sort together. It is never
-- shown and is not a time. See assets/dayorder.js, which gives the places out.
--
-- Safe to run on a database with stops in it: every stop there has a start_min
-- and keeps it. The two functions are as they were, but for the lines marked.

alter table public.stops alter column start_min drop not null;
alter table public.stops add column pos double precision check (pos between -1e6 and 1e6);
-- One or the other. Both is allowed, and the time wins: two people can change the
-- same stop at once, one giving it a time and one moving it in the list.
alter table public.stops add constraint stops_somewhere check (start_min is not null or pos is not null);

grant insert (pos), update (pos) on public.stops to authenticated;

-- Changed: 'pos' is one of a stop's columns.
create or replace function private.apply_op(p_trip uuid, op jsonb) returns void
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
      v_cols := array['day','start_min','pos','length_min','act_id','title','who','meal','drive','done','override','extra'];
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

-- Changed: the order. A stop with no time comes with a null start_min.
create or replace function public.guest_view(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare g private.guest_links;
begin
  select * into g from private.guest_links x where x.token_hash = private.hash_token(p_token) and x.revoked_at is null and x.expires_at > now();
  if g.id is null then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true,
    'trip', (select jsonb_build_object('name', t.name, 'emoji', t.emoji, 'location', t.location, 'start_date', t.start_date, 'end_date', t.end_date) from public.trips t where t.id = g.trip_id),
    'stops', (select coalesce(jsonb_agg(jsonb_build_object('day', s.day, 'start_min', s.start_min, 'length_min', s.length_min,
                'name', coalesce(nullif(s.override ->> 'name', ''), i.name, nullif(s.title, ''), 'Something planned')) order by s.day, coalesce(s.start_min, s.pos), s.start_min nulls last, s.id), '[]')
              from public.stops s left join public.ideas i on i.trip_id = s.trip_id and i.id = s.act_id
              where s.trip_id = g.trip_id and s.deleted_at is null),
    'stays', case when g.show_address then (select coalesce(jsonb_agg(jsonb_build_object('name', s.name, 'address', s.address, 'check_in', s.check_in, 'check_out', s.check_out)
                || case when g.show_codes then jsonb_build_object('door_code', x.door_code, 'wifi', x.wifi, 'wifi_pw', x.wifi_pw) else '{}' end order by s.id), '[]')
              from public.stays s left join public.stay_secrets x on x.trip_id = s.trip_id and x.id = s.id and x.deleted_at is null
              where s.trip_id = g.trip_id and s.deleted_at is null) end);
end $$;
