-- Who can read and change what.
--
--                    Trip Admin   Crew        Read Only   Not on the trip
--   trip details     change       read        read        nothing
--   plans and lists  change       change      read        nothing
--   door code, WiFi  change       change      nothing     nothing
--   own private list change       change      change      nothing
--   others' private  nothing      nothing     nothing     nothing
--   people, invites  change       own row     own row     nothing
--
-- System Admin counts as Trip Admin on every trip. Private lists are the one
-- thing it does not open.
--
-- These rules sit on the tables, so they hold however a request arrives: the
-- app, a script, or someone typing at the data API by hand.

-- ── Who is asking ─────────────────────────────────────────────────────────
create function private.is_system_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.is_system_admin from public.profiles p where p.id = auth.uid()), false)
$$;

-- 'system_admin', 'trip_admin', 'crew', 'read_only', or null for not on it.
create function private.role_on(p_trip uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when private.is_system_admin() then 'system_admin'
    else (select m.role::text from public.trip_members m
          where m.trip_id = p_trip and m.user_id = auth.uid() and m.removed_at is null)
    end
$$;
create function private.can_read(p_trip uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.role_on(p_trip) is not null
$$;
create function private.can_edit(p_trip uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.role_on(p_trip) in ('system_admin', 'trip_admin', 'crew'), false)
$$;
create function private.can_run(p_trip uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.role_on(p_trip) in ('system_admin', 'trip_admin'), false)
$$;
-- The caller's own seat on a trip.
create function private.my_key(p_trip uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.key::text from public.trip_members m
  where m.trip_id = p_trip and m.user_id = auth.uid() and m.removed_at is null
$$;

-- ── Start from nothing ────────────────────────────────────────────────────
-- Some projects hand every new table to the API roles by default, others do
-- not. Taking it all away first makes both the same.
do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r'
             and c.relname in ('profiles','trips','trip_members','stops','stop_people','ideas','idea_state','idea_stars',
               'flights','flight_people','list_items','private_items','stays','stay_secrets','day_notes',
               'chat_messages','photos','page_data')
  loop
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
-- And anything added to public later starts closed as well.
alter default privileges in schema public revoke all on tables    from public, anon, authenticated;
alter default privileges in schema public revoke all on sequences from public, anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;
alter table private.invites      enable row level security;
alter table private.guest_links  enable row level security;
alter table private.reset_links  enable row level security;
alter table private.history      enable row level security;
alter table private.legacy_files enable row level security;
alter table private.settings     enable row level security;
revoke all on all tables in schema private from public, anon, authenticated;

grant usage on schema public  to anon, authenticated;
grant usage on schema private to authenticated;

-- ── Reading ───────────────────────────────────────────────────────────────
grant select on public.profiles, public.trips, public.trip_members, public.stops, public.stop_people, public.idea_stars,
  public.ideas, public.idea_state, public.flights, public.flight_people, public.list_items,
  public.private_items, public.stays, public.stay_secrets, public.day_notes, public.chat_messages,
  public.photos, public.page_data to authenticated;

create policy "own profile" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "trips I am on" on public.trips for select to authenticated using (private.can_read(id));
create policy "people on my trips" on public.trip_members for select to authenticated using (private.can_read(trip_id) and (removed_at is null or private.can_run(trip_id)));
-- What was removed stays in its table so it can be brought back. Editing needs
-- to see it; someone who only looks does not.
create policy "read" on public.stops         for select to authenticated using (private.can_read(trip_id) and (deleted_at is null or private.can_edit(trip_id)));
create policy "read" on public.idea_stars    for select to authenticated using (private.can_read(trip_id));
create policy "read" on public.stop_people   for select to authenticated using (private.can_read(trip_id));
create policy "read" on public.ideas         for select to authenticated using (private.can_read(trip_id) and (deleted_at is null or private.can_edit(trip_id)));
create policy "read" on public.idea_state    for select to authenticated using (private.can_read(trip_id) and (deleted_at is null or private.can_edit(trip_id)));
create policy "read" on public.flights       for select to authenticated using (private.can_read(trip_id) and (deleted_at is null or private.can_edit(trip_id)));
create policy "read" on public.flight_people for select to authenticated using (private.can_read(trip_id));
create policy "read" on public.list_items    for select to authenticated using (private.can_read(trip_id) and (deleted_at is null or private.can_edit(trip_id)));
create policy "read" on public.stays         for select to authenticated using (private.can_read(trip_id) and (deleted_at is null or private.can_edit(trip_id)));
create policy "read" on public.day_notes     for select to authenticated using (private.can_read(trip_id));
create policy "read" on public.chat_messages for select to authenticated using (private.can_read(trip_id));
create policy "read" on public.photos        for select to authenticated using (private.can_read(trip_id) and (deleted_at is null or private.can_edit(trip_id)));
create policy "read" on public.page_data     for select to authenticated using (private.can_read(trip_id) and (deleted_at is null or private.can_edit(trip_id)));
create policy "not read only" on public.stay_secrets for select to authenticated using (private.can_edit(trip_id));
create policy "mine alone" on public.private_items for select to authenticated using (owner_id = (select auth.uid()));

-- ── Changing ──────────────────────────────────────────────────────────────
-- No table grants DELETE, except the two that only link people to things.
-- Columns the caller has no say in (who changed it, when, the trip it belongs
-- to) are left out of the grants, and filled in by the triggers below.
grant update (display_name, phone, color) on public.profiles to authenticated;
create policy "own profile, change" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

grant update (name, emoji, theme, location, address, start_date, end_date, acts_key, extra) on public.trips to authenticated;
create policy "run it" on public.trips for update to authenticated
  using (private.can_run(id)) with check (private.can_run(id));

grant insert (trip_id, id, day, start_min, length_min, act_id, title, who, meal, drive, done, override, extra, deleted_at),
      update (day, start_min, length_min, act_id, title, who, meal, drive, done, override, extra, deleted_at)
  on public.stops to authenticated;
grant insert (trip_id, id, name, kind, emoji, length_min, cost, note, address, url, lat, lng, closed_days, added_by, position, extra, deleted_at),
      update (name, kind, emoji, length_min, cost, note, address, url, lat, lng, closed_days, added_by, position, extra, deleted_at)
  on public.ideas to authenticated;
grant insert (trip_id, id, hidden, ratings, lookup, set_aside, deleted_at),
      update (hidden, ratings, lookup, set_aside, deleted_at)
  on public.idea_state to authenticated;
grant insert (trip_id, id, flight_date, from_place, to_place, num, departs, arrives, next_day, note, position, extra, deleted_at),
      update (flight_date, from_place, to_place, num, departs, arrives, next_day, note, position, extra, deleted_at)
  on public.flights to authenticated;
grant insert (trip_id, id, list, day, meal, for_whom, section, body, checked, position, extra, deleted_at),
      update (list, day, meal, for_whom, section, body, checked, position, extra, deleted_at)
  on public.list_items to authenticated;
grant insert (trip_id, id, name, address, link, check_in, check_out, lat, lng, pin_lat, pin_lng, deleted_at),
      update (name, address, link, check_in, check_out, lat, lng, pin_lat, pin_lng, deleted_at)
  on public.stays to authenticated;
grant insert (trip_id, id, door_code, wifi, wifi_pw, notes, deleted_at),
      update (door_code, wifi, wifi_pw, notes, deleted_at)
  on public.stay_secrets to authenticated;
grant insert (trip_id, id, file_path, day, stop_id, caption, deleted_at),
      update (day, stop_id, caption, deleted_at)
  on public.photos to authenticated;
grant insert (trip_id, id, value, deleted_at), update (value, deleted_at) on public.page_data to authenticated;
grant insert (trip_id, day, body), update (body) on public.day_notes to authenticated;
grant insert, delete on public.stop_people, public.flight_people to authenticated;
grant update (position) on public.stop_people, public.flight_people to authenticated;

do $$
declare t text;
begin
  foreach t in array array['stops','ideas','idea_state','flights','list_items','stays','stay_secrets','photos','page_data',
                           'day_notes','stop_people','flight_people'] loop
    execute format('create policy "add" on public.%I for insert to authenticated with check (private.can_edit(trip_id))', t);
    execute format('create policy "change" on public.%I for update to authenticated using (private.can_edit(trip_id)) with check (private.can_edit(trip_id))', t);
  end loop;
end $$;
create policy "take off" on public.stop_people   for delete to authenticated using (private.can_edit(trip_id));
create policy "take off" on public.flight_people for delete to authenticated using (private.can_edit(trip_id));

-- A star is yours alone to give or take back.
grant insert (trip_id, idea_id, member_key, starred), update (starred) on public.idea_stars to authenticated;
create policy "my star" on public.idea_stars for insert to authenticated
  with check (private.can_edit(trip_id) and member_key = private.my_key(trip_id));
create policy "change my star" on public.idea_stars for update to authenticated
  using (private.can_edit(trip_id) and member_key = private.my_key(trip_id)) with check (private.can_edit(trip_id) and member_key = private.my_key(trip_id));

-- A message goes in under the sender's own name, and stays as sent.
grant insert (trip_id, id, who, body, sent_at) on public.chat_messages to authenticated;
create policy "say something" on public.chat_messages for insert to authenticated
  with check (private.can_edit(trip_id) and who = private.my_key(trip_id));

-- A private item can only be put on your own seat, under your own account.
grant insert (trip_id, member_key, id, list, section, body, checked, position, extra, deleted_at),
      update (section, body, checked, position, extra, deleted_at)
  on public.private_items to authenticated;
create policy "add to mine" on public.private_items for insert to authenticated
  with check (owner_id = (select auth.uid()) and member_key = private.my_key(trip_id));
create policy "change mine" on public.private_items for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- trip_members takes no direct writes at all: see private.save_member, which
-- lets people edit their own row and Trip Admins everyone's.

-- ── Stamps, history, and the trip's revision ──────────────────────────────
create function private.stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid(); new.created_at := now();
  else
    new.created_by := old.created_by; new.created_at := old.created_at;
  end if;
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $$;
create function private.stamp_note() returns trigger
language plpgsql security definer set search_path = '' as $$
begin new.updated_by := auth.uid(); new.updated_at := now(); return new; end $$;
create function private.stamp_chat() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := auth.uid();
  -- A phone that was offline sends the time it was typed; the future is refused.
  if new.sent_at > now() + interval '10 minutes' then new.sent_at := now(); end if;
  return new;
end $$;
create function private.stamp_private() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Everything sent through the API belongs to whoever sent it. Copying old
  -- trips in is done by the database owner, who has no auth.uid().
  if tg_op = 'INSERT' and auth.uid() is not null then new.owner_id := auth.uid(); end if;
  new.updated_at := now();
  return new;
end $$;

-- Keeps the old row and moves the trip's revision on. A phone asks "anything
-- newer than this revision?", so every change that others can see counts one.
create function private.changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v_row jsonb; v_trip uuid;
begin
  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_trip := (v_row ->> 'trip_id')::uuid;
  if tg_op <> 'INSERT' then
    v_old := to_jsonb(old);
    if tg_op = 'UPDATE' and (v_old - 'updated_at' - 'updated_by') = (v_row - 'updated_at' - 'updated_by') then
      return null;
    end if;
    insert into private.history (trip_id, tbl, row_id, before, by_user)
    select v_trip, tg_table_name,
      coalesce(v_row ->> 'id', v_row ->> 'day', concat_ws('/', v_row ->> 'idea_id', v_row ->> 'stop_id', v_row ->> 'flight_id', v_row ->> 'member_key', v_row ->> 'key')),
      v_old, auth.uid()
    -- The trip itself may be what is being deleted, taking these rows along.
    where exists (select 1 from public.trips t where t.id = v_trip);
  end if;
  update public.trips set rev = rev + 1 where id = v_trip;
  return null;
end $$;
create function private.trip_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  if (to_jsonb(new) - 'rev' - 'updated_at') <> (to_jsonb(old) - 'rev' - 'updated_at') then
    new.rev := old.rev + 1;
    insert into private.history (trip_id, tbl, row_id, before, by_user)
    values (old.id, 'trips', old.id::text, to_jsonb(old), auth.uid());
  end if;
  return new;
end $$;
create trigger trip_changed before update on public.trips for each row execute function private.trip_changed();

do $$
declare t text;
begin
  foreach t in array array['stops','ideas','idea_state','flights','list_items','stays','stay_secrets','photos','page_data'] loop
    execute format('create trigger a_stamp before insert or update on public.%I for each row execute function private.stamp()', t);
  end loop;
  foreach t in array array['stops','ideas','idea_state','flights','list_items','stays','stay_secrets','photos','page_data',
                           'day_notes','chat_messages','idea_stars','stop_people','flight_people','trip_members'] loop
    execute format('create trigger z_changed after insert or update or delete on public.%I for each row execute function private.changed()', t);
  end loop;
end $$;
create trigger a_stamp before insert or update on public.day_notes     for each row execute function private.stamp_note();
create trigger a_stamp before insert           on public.chat_messages for each row execute function private.stamp_chat();
create trigger a_stamp before insert or update on public.private_items for each row execute function private.stamp_private();
