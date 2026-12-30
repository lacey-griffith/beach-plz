-- The crew album: who can see, add, hide and delete photos.
--
--                      Trip Admin   Crew        Read Only   Not on the trip
--   look and save      yes          yes         yes         nothing
--   add                yes          yes         no          nothing
--   hide a photo       yes          yes         no          nothing
--   put one back       any          own, or     no          nothing
--                                   one they hid
--   delete             any          own         own         nothing
--
-- The files are not here. They sit in a private Cloudflare bucket that only the
-- Worker in album/ can open, and it asks these functions first, as the person
-- who is asking. So the rules live in one place, next to the trip's own.
--
-- Nothing reads or writes the table directly. A photo that somebody hid must
-- not be one hand-typed request away, and that is easier to keep true with a
-- few functions than with a rule per column.

drop policy "read"   on public.photos;
drop policy "add"    on public.photos;
drop policy "change" on public.photos;
revoke all on public.photos from public, anon, authenticated;
-- One upload of forty photos would move the trip's revision on forty times,
-- and every phone would fetch the whole plan again each time. The album has a
-- mark of its own (see album_open).
drop trigger z_changed on public.photos;
drop trigger a_stamp   on public.photos;

alter table public.photos
  add column member_key public.row_key not null,                -- the seat it was added from, for the name on it
  add column taken_at   timestamp,                              -- as the camera wrote it: no time zone
  add column width      integer not null check (width between 1 and 100000),
  add column height     integer not null check (height between 1 and 100000),
  add column bytes      integer not null check (bytes between 1 and 41943040),   -- the full-size file
  add column stored     integer not null check (stored between 1 and 47185920),  -- with its two small copies
  add column hidden_at  timestamptz,
  add column hidden_by  uuid,
  add column deleted_by uuid,
  alter column day set not null;
alter table public.photos drop constraint photos_file_path_check;
alter table public.photos add constraint photos_file_path_check
  check (file_path = trip_id::text || '/' || id || '-' || right(file_path, 32) and right(file_path, 32) ~ '^[0-9a-f]{32}$');
alter table public.photos add constraint photos_id_check check (id ~ '^[0-9a-f]{32}$');
create index photos_by_day on public.photos (trip_id, day);

-- Files whose photo is gone, until the Worker says the files are too. A list of
-- its own, because the same picture may be added again in the meantime: then
-- its row is a new photo with new files, and the old ones still have to go.
create table private.album_leftovers (
  path     text primary key,
  trip_id  uuid not null,                     -- no link to trips: this has to outlive one
  stored   integer not null,
  by_user  uuid,
  since    timestamptz not null default now()
);
alter table private.album_leftovers enable row level security;
revoke all on private.album_leftovers from public, anon, authenticated;
create function private.photo_row_gone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.deleted_at is null then
    insert into private.album_leftovers (path, trip_id, stored) values (old.file_path, old.trip_id, old.stored) on conflict do nothing;
  end if;
  return null;
end $$;
create trigger photo_row_gone after delete on public.photos for each row execute function private.photo_row_gone();

-- ── The Worker's own word ─────────────────────────────────────────────────
-- Two things only the Worker can know: that a photo's files are in the bucket,
-- and that they are gone from it. For those it adds a secret of its own, or
-- somebody typing requests by hand could fill the album with photos that do not
-- exist, or make files that are still there stop counting. Kept as a hash.
create function private.album_worker(p_secret text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_secret is null or not exists (select 1 from private.settings s where s.name = 'album_worker' and s.value = private.hash_token(p_secret)) then
    perform private.refuse('not_the_worker');
  end if;
end $$;

-- ── Room ──────────────────────────────────────────────────────────────────
-- The bucket is free up to 10 GB and then costs money on Lacey's card. The
-- album stops a little short of that by itself, across every trip. To allow
-- more, put a number of megabytes in private.settings under 'album_limit_mb'.
create function private.album_limit() returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.value::bigint from private.settings s where s.name = 'album_limit_mb' and s.value ~ '^\d{1,9}$'), 9500) * 1000000
$$;
create function private.album_used() returns bigint
language sql stable security definer set search_path = '' as $$
  select ((select coalesce(sum(p.stored), 0) from public.photos p where p.deleted_at is null)
        + (select coalesce(sum(l.stored), 0) from private.album_leftovers l))::bigint
$$;

-- What someone sees is the same in both functions below: not deleted, and if it
-- was hidden, only for whoever added it and whoever runs the trip, who then
-- delete it or put it back.

-- ── Looking ───────────────────────────────────────────────────────────────
create function public.album_open(p_trip uuid, p_known text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role text := private.role_on(p_trip); v_run boolean := private.can_run(p_trip); v_uid uuid := auth.uid(); v_mark text; v_out jsonb;
begin
  if v_role is null then perform private.refuse('not_on_trip'); end if;
  select md5(v_role || coalesce(string_agg(p.id || p.updated_at::text, ',' order by p.id), '')) into v_mark
  from public.photos p where p.trip_id = p_trip and p.deleted_at is null and (p.hidden_at is null or p.created_by = v_uid or v_run);
  v_out := jsonb_build_object('mark', v_mark, 'role', v_role, 'me', private.my_key(p_trip),
    'full', private.album_used() >= private.album_limit(),
    -- Hidden from this person: the Worker's pass leaves them out by name, since
    -- an earlier list may have told this phone where their small copies are.
    'closed', coalesce((select jsonb_agg(p.id order by p.id) from public.photos p where p.trip_id = p_trip and p.deleted_at is null
                        and p.hidden_at is not null and p.created_by is distinct from v_uid and not v_run), '[]'),
    -- Files of deleted photos, not confirmed gone. The page asks again.
    'erase', coalesce((select jsonb_agg(split_part(l.path, '/', 2)) from (select * from private.album_leftovers x where x.trip_id = p_trip
                       and (x.by_user = v_uid or v_run) order by x.since limit 50) l), '[]'));
  if v_role = 'system_admin' then
    v_out := v_out || jsonb_build_object('used', private.album_used(), 'limit', private.album_limit());
  end if;
  if p_known = v_mark then return v_out || '{"unchanged": true}'; end if;
  return v_out || jsonb_build_object('photos', coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'key', right(p.file_path, 32), 'day', p.day, 'taken', to_char(p.taken_at, 'YYYY-MM-DD"T"HH24:MI:SS'),
        'who', p.member_key, 'w', p.width, 'h', p.height, 'bytes', p.bytes, 'mine', p.created_by = v_uid, 'hidden', p.hidden_at is not null)
      order by p.day desc, p.taken_at desc nulls last, p.created_at desc, p.id)
    from public.photos p where p.trip_id = p_trip and p.deleted_at is null and (p.hidden_at is null or p.created_by = v_uid or v_run)), '[]'));
end $$;

-- The full-size file behind a photo: what the Worker opens for a save.
create function public.album_file(p_trip uuid, p_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_run boolean := private.can_run(p_trip); v_uid uuid := auth.uid();
begin
  if not private.can_read(p_trip) then perform private.refuse('not_on_trip'); end if;
  return (select jsonb_build_object('path', p.file_path, 'bytes', p.bytes) from public.photos p
          where p.trip_id = p_trip and p.id = p_id and p.deleted_at is null and (p.hidden_at is null or p.created_by = v_uid or v_run));
end $$;

-- ── Adding ────────────────────────────────────────────────────────────────
-- A photo's id is worked out from its picture, so the same one added twice is
-- one photo, and one that somebody had taken down does not come back by being
-- added again. Its key is made once by the phone that adds it: the same key
-- again is the same request again. Answers null for go ahead, or the key of the
-- photo that is already there.
create function private.album_may_add(p_trip uuid, p_id text, p_key text, p_stored bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
declare p public.photos;
begin
  if private.role_on(p_trip) is null then perform private.refuse('not_on_trip'); end if;
  if not private.can_edit(p_trip) then perform private.refuse('read_only'); end if;
  if private.my_key(p_trip) is null then perform private.refuse('need_seat'); end if;
  if p_id is null or p_id !~ '^[0-9a-f]{32}$' or p_key is null or p_key !~ '^[0-9a-f]{32}$' or p_stored is null or p_stored not between 1 and 47185920 then perform private.refuse('bad_value'); end if;
  select * into p from public.photos x where x.trip_id = p_trip and x.id = p_id;
  if found then
    if p.hidden_at is not null and not private.can_run(p_trip) and (p.deleted_at is not null or p.created_by is distinct from auth.uid()) then perform private.refuse('taken_down'); end if;
    if p.deleted_at is null then return right(p.file_path, 32); end if;
    -- It got here, was deleted, and only then did the phone ask once more.
    if right(p.file_path, 32) = p_key then perform private.refuse('gone'); end if;
  end if;
  if private.album_used() + p_stored > private.album_limit() then perform private.refuse('album_full'); end if;
  return null;
end $$;
create function public.album_may_add(p_trip uuid, p_id text, p_key text, p_stored bigint) returns text
language sql stable security invoker set search_path = '' as $$ select private.album_may_add(p_trip, p_id, p_key, p_stored) $$;

-- Called by the Worker once the files are safely in the bucket. Answers null if
-- this is now a photo, or the key of the one that got there first.
create function public.album_add(p_trip uuid, p_id text, p jsonb, p_secret text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_there text;
begin
  perform private.album_worker(p_secret);
  -- One at a time, so the room that is left is counted once each.
  perform pg_advisory_xact_lock(hashtextextended('album', 7));
  v_there := private.album_may_add(p_trip, p_id, p ->> 'key', (p ->> 'stored')::bigint);
  if v_there is not null then return v_there; end if;
  insert into public.photos as x (trip_id, id, file_path, day, taken_at, member_key, width, height, bytes, stored, created_by, updated_by)
  values (p_trip, p_id, p_trip::text || '/' || p_id || '-' || (p ->> 'key'), (p ->> 'day')::date, (p ->> 'taken')::timestamp, private.my_key(p_trip),
          (p ->> 'w')::integer, (p ->> 'h')::integer, (p ->> 'bytes')::integer, (p ->> 'stored')::integer, auth.uid(), auth.uid())
  on conflict (trip_id, id) do update set
    file_path = excluded.file_path, day = excluded.day, taken_at = excluded.taken_at, member_key = excluded.member_key, width = excluded.width,
    height = excluded.height, bytes = excluded.bytes, stored = excluded.stored, created_by = excluded.created_by,
    created_at = now(), updated_by = excluded.updated_by, updated_at = now(),
    hidden_at = null, hidden_by = null, deleted_at = null, deleted_by = null;
  return null;
end $$;

-- Is it safe to remove these files again? Asked by the Worker when a photo was
-- refused at the very end: the same request sent twice may have got in.
create function public.album_unused(p_path text, p_secret text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.album_worker(p_secret);
  return not exists (select 1 from public.photos p where p.file_path = p_path and p.deleted_at is null);
end $$;

-- ── Taking down ───────────────────────────────────────────────────────────
-- Anyone in the crew, at once, with no reason asked for.
create function public.album_hide(p_trip uuid, p_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.role_on(p_trip) is null then perform private.refuse('not_on_trip'); end if;
  if not private.can_edit(p_trip) then perform private.refuse('read_only'); end if;
  update public.photos p set hidden_at = now(), hidden_by = auth.uid(), updated_by = auth.uid(), updated_at = now()
  where p.trip_id = p_trip and p.id = p_id and p.hidden_at is null and p.deleted_at is null;
end $$;
create function public.album_restore(p_trip uuid, p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.photos;
begin
  if private.role_on(p_trip) is null then perform private.refuse('not_on_trip'); end if;
  if not private.can_edit(p_trip) then perform private.refuse('read_only'); end if;
  select * into p from public.photos x where x.trip_id = p_trip and x.id = p_id and x.deleted_at is null for update;
  if not found or not (private.can_run(p_trip) or p.created_by = auth.uid() or p.hidden_by is not distinct from auth.uid()) then perform private.refuse('not_your_photo'); end if;
  update public.photos x set hidden_at = null, hidden_by = null, updated_by = auth.uid(), updated_at = now() where x.trip_id = p_trip and x.id = p_id;
end $$;

-- For good: the Worker removes the files next, and says so with album_erased.
-- Asking again after it was deleted answers the same, so a lost answer can be
-- asked for again. Answers which files to remove.
create function public.album_delete(p_trip uuid, p_id text) returns text
language plpgsql security definer set search_path = '' as $$
declare p public.photos;
begin
  if private.role_on(p_trip) is null then perform private.refuse('not_on_trip'); end if;
  select * into p from public.photos x where x.trip_id = p_trip and x.id = p_id for update;
  if not found or not (private.can_run(p_trip) or p.created_by = auth.uid()) then perform private.refuse('not_your_photo'); end if;
  if p.deleted_at is null then
    update public.photos x set deleted_at = now(), deleted_by = auth.uid(), updated_by = auth.uid(), updated_at = now() where x.trip_id = p_trip and x.id = p_id;
    insert into private.album_leftovers (path, trip_id, stored, by_user) values (p.file_path, p_trip, p.stored, auth.uid()) on conflict do nothing;
  end if;
  return p.file_path;
end $$;
-- Files that were to go and may not have. Only ever names files that no photo
-- uses, so asking late can never take a photo that was added again.
create function public.album_left(p_trip uuid, p_file text) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.role_on(p_trip) is null then perform private.refuse('not_on_trip'); end if;
  return (select l.path from private.album_leftovers l where l.trip_id = p_trip and l.path = p_trip::text || '/' || p_file
          and (l.by_user = auth.uid() or private.can_run(p_trip)) and not exists (select 1 from public.photos p where p.file_path = l.path and p.deleted_at is null));
end $$;
create function public.album_erased(p_trip uuid, p_path text, p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.album_worker(p_secret);
  if private.role_on(p_trip) is null then perform private.refuse('not_on_trip'); end if;
  delete from private.album_leftovers l where l.trip_id = p_trip and l.path = p_path;
end $$;

revoke all on function private.album_limit(), private.album_used(), private.album_worker(text), private.photo_row_gone(), private.album_may_add(uuid, text, text, bigint),
  public.album_open(uuid, text), public.album_file(uuid, text), public.album_may_add(uuid, text, text, bigint), public.album_add(uuid, text, jsonb, text), public.album_unused(text, text),
  public.album_hide(uuid, text), public.album_restore(uuid, text), public.album_delete(uuid, text), public.album_left(uuid, text), public.album_erased(uuid, text, text)
  from public, anon, authenticated;
grant execute on function private.album_may_add(uuid, text, text, bigint),
  public.album_open(uuid, text), public.album_file(uuid, text), public.album_may_add(uuid, text, text, bigint), public.album_add(uuid, text, jsonb, text), public.album_unused(text, text),
  public.album_hide(uuid, text), public.album_restore(uuid, text), public.album_delete(uuid, text), public.album_left(uuid, text), public.album_erased(uuid, text, text)
  to authenticated;
