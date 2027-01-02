-- Family bingo. Everything lives in its own "bingo" schema, which the public API
-- can't see. Phones reach it only through the public.bingo_* functions below, and
-- each of those needs the game's secret key (the part after # in the link).
-- remove.sql takes all of it out again.

create schema bingo;
revoke all on schema bingo from public, anon, authenticated;

create table bingo.rooms (
  id          bigint generated always as identity primary key,
  key         text   not null unique check (char_length(key) >= 20),
  version     bigint not null default 1,
  theme_id    bigint,
  round_id    bigint,
  created_at  timestamptz not null default now()
);
create table bingo.themes (
  id          bigint generated always as identity primary key,
  room_id     bigint not null references bingo.rooms on delete cascade,
  name        text   not null check (char_length(name) between 1 and 40),
  palette     text   not null check (palette ~ '^[a-z]{1,20}$'),
  free_text   text   not null check (char_length(free_text) between 1 and 20),
  deleted     boolean not null default false
);
create index on bingo.themes (room_id);
create table bingo.sayings (
  id          bigint generated always as identity primary key,
  theme_id    bigint not null references bingo.themes on delete cascade,
  text        text   not null check (char_length(text) between 1 and 80),
  added_by    text,
  deleted     boolean not null default false
);
create unique index on bingo.sayings (theme_id, lower(text)) where not deleted;
create table bingo.players (
  id          bigint generated always as identity primary key,
  room_id     bigint not null references bingo.rooms on delete cascade,
  name        text   not null check (char_length(name) between 1 and 20),
  token       uuid   not null unique default gen_random_uuid(),
  gone        boolean not null default false
);
create unique index on bingo.players (room_id, lower(name));
create table bingo.rounds (
  id          bigint generated always as identity primary key,
  room_id     bigint not null references bingo.rooms on delete cascade,
  n           int    not null,
  theme_id    bigint not null references bingo.themes on delete cascade,
  size        int    not null check (size in (3, 4, 5)),
  saying_ids  bigint[] not null,          -- what this round's cards are dealt from
  started_by  text,
  started_at  timestamptz not null default now(),
  unique (room_id, n)
);
create index on bingo.rounds (theme_id);
create table bingo.cards (
  round_id    bigint not null references bingo.rounds on delete cascade,
  player_id   bigint not null references bingo.players on delete cascade,
  cells       bigint[] not null,          -- saying ids, left to right, top to bottom; 0 is the free square
  primary key (round_id, player_id)
);
create index on bingo.cards (player_id);
create table bingo.marks (
  round_id    bigint not null,
  player_id   bigint not null,
  cell        int    not null,            -- 0-based place on that player's card
  saying_id   bigint not null,
  at          timestamptz not null default clock_timestamp(),
  primary key (round_id, player_id, cell),
  foreign key (round_id, player_id) references bingo.cards on delete cascade
);
create table bingo.wins (
  id          bigint generated always as identity primary key,
  round_id    bigint not null,
  player_id   bigint not null,
  line        int[]  not null,
  at          timestamptz not null default clock_timestamp(),
  unique (round_id, player_id),
  foreign key (round_id, player_id) references bingo.cards on delete cascade
);
alter table bingo.rooms   add foreign key (theme_id) references bingo.themes on delete set null;
alter table bingo.rooms   add foreign key (round_id) references bingo.rounds on delete set null;

-- A second lock: even if the schema were ever exposed, no rows would show.
alter table bingo.rooms   enable row level security;
alter table bingo.themes  enable row level security;
alter table bingo.sayings enable row level security;
alter table bingo.players enable row level security;
alter table bingo.rounds  enable row level security;
alter table bingo.cards   enable row level security;
alter table bingo.marks   enable row level security;
alter table bingo.wins    enable row level security;

-- ── Helpers ────────────────────────────────────────────────────────────────

-- Typed text: control and direction-flipping characters out, runs of space to one.
create function bingo.tidy(t text) returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(coalesce(t, ''), '[\s\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]+', ' ', 'g'))
$$;

create function bingo.size_for(sayings int) returns int language sql immutable set search_path = '' as $$
  select case when sayings >= 24 then 5 when sayings >= 16 then 4 when sayings >= 8 then 3 end
$$;

-- The first finished line, as 0-based places, or null.
create function bingo.find_line(size int, marked int[]) returns int[] language sql immutable set search_path = '' as $$
  with lines as (
    select r as o, array(select r * size + c from generate_series(0, size - 1) c) as l from generate_series(0, size - 1) r
    union all
    select size + c, array(select r * size + c from generate_series(0, size - 1) r) from generate_series(0, size - 1) c
    union all
    select 2 * size, array(select i * size + i from generate_series(0, size - 1) i)
    union all
    select 2 * size + 1, array(select i * size + (size - 1 - i) from generate_series(0, size - 1) i)
  )
  select l from lines where l <@ marked order by o limit 1
$$;

-- Finds the game, and holds it until the change is finished so that two phones
-- acting at the same moment take turns.
create function bingo.hold(p_key text) returns bingo.rooms language plpgsql set search_path = '' as $$
declare r bingo.rooms;
begin
  select * into r from bingo.rooms where key = p_key for update;
  if not found then raise exception 'no_game'; end if;
  return r;
end $$;

create function bingo.who(p_room bigint, p_token uuid) returns bingo.players language plpgsql set search_path = '' as $$
declare p bingo.players;
begin
  select * into p from bingo.players where token = p_token and room_id = p_room and not gone;
  if not found then raise exception 'no_player'; end if;
  return p;
end $$;

create function bingo.deal(p_round bigint, p_player bigint) returns void language plpgsql set search_path = '' as $$
declare r bingo.rounds; picks bigint[]; mid int;
begin
  select * into r from bingo.rounds where id = p_round;
  if not found or exists (select 1 from bingo.cards where round_id = p_round and player_id = p_player) then return; end if;
  select array_agg(id) into picks from (
    select id from unnest(r.saying_ids) id order by random() limit r.size * r.size - (r.size % 2)
  ) s;
  if r.size % 2 = 1 then
    mid := (r.size * r.size) / 2;
    picks := picks[1:mid] || 0::bigint || picks[mid + 1:];
  end if;
  insert into bingo.cards (round_id, player_id, cells) values (p_round, p_player, picks);
end $$;

create function bingo.marked(p_round bigint, p_player bigint) returns int[] language sql stable set search_path = '' as $$
  select array(
    select cell from bingo.marks where round_id = p_round and player_id = p_player
    union
    select array_position(cells, 0::bigint) - 1 from bingo.cards
      where round_id = p_round and player_id = p_player and 0 = any(cells)
    order by 1)
$$;

-- Everything one phone shows.
create function bingo.view(p_room bigint, p_token uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'v', r.version,
    'me', (select jsonb_build_object('id', p.id, 'name', p.name) from bingo.players p
           where p.token = p_token and p.room_id = r.id and not p.gone),
    'theme', r.theme_id,
    'themes', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name, 'palette', t.palette, 'free', t.free_text,
        'sayings', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'text', s.text, 'by', s.added_by) order by s.id desc), '[]')
                    from bingo.sayings s where s.theme_id = t.id and not s.deleted)) order by t.id), '[]')
      from bingo.themes t where t.room_id = r.id and not t.deleted),
    'round', (select jsonb_build_object('id', o.id, 'n', o.n, 'theme', o.theme_id, 'size', o.size, 'by', o.started_by,
        'words', (select jsonb_object_agg(s.id, s.text) from bingo.sayings s where s.id = any(o.saying_ids)))
      from bingo.rounds o where o.id = r.round_id),
    'players', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'cells', c.cells, 'marked', bingo.marked(r.round_id, p.id),
        'won', (select count(*) from bingo.rounds o2 where o2.room_id = r.id
                and p.id = (select w.player_id from bingo.wins w where w.round_id = o2.id order by w.id limit 1))) order by p.id), '[]')
      from bingo.players p left join bingo.cards c on c.round_id = r.round_id and c.player_id = p.id
      where p.room_id = r.id and not p.gone),
    'heard', (select coalesce(jsonb_agg(jsonb_build_object('id', h.saying_id, 'by', h.name, 'at', h.at) order by h.at desc), '[]')
      from (select distinct on (m.saying_id) m.saying_id, p.name, m.at from bingo.marks m join bingo.players p on p.id = m.player_id
            where m.round_id = r.round_id order by m.saying_id, m.at) h),
    'wins', (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'player', w.player_id, 'line', w.line) order by w.id), '[]')
      from bingo.wins w where w.round_id = r.round_id)
  ) from bingo.rooms r where r.id = p_room
$$;

create function bingo.done(p_room bigint, p_token uuid) returns jsonb language plpgsql set search_path = '' as $$
begin
  update bingo.rooms set version = version + 1 where id = p_room;
  return bingo.view(p_room, p_token);
end $$;

-- ── What phones can ask for ────────────────────────────────────────────────

create function public.bingo_state(p_key text, p_token uuid default null, p_since bigint default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r bingo.rooms;
begin
  select * into r from bingo.rooms where key = p_key;
  if not found then raise exception 'no_game'; end if;
  if r.version = p_since then return jsonb_build_object('v', r.version, 'same', true); end if;
  return bingo.view(r.id, p_token);
end $$;

-- Join with a new name, or carry on as somebody already on the list.
create function public.bingo_join(p_key text, p_name text default null, p_player bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r bingo.rooms; p bingo.players; nm text := bingo.tidy(p_name);
begin
  r := bingo.hold(p_key);
  if p_player is not null then
    select * into p from bingo.players where id = p_player and room_id = r.id and not gone;
    if not found then raise exception 'no_player'; end if;
  else
    if char_length(nm) not between 1 and 20 then raise exception 'bad_name'; end if;
    select * into p from bingo.players where room_id = r.id and lower(name) = lower(nm);
    if found then
      if not p.gone then raise exception 'name_taken'; end if;
      update bingo.players set gone = false, name = nm, token = gen_random_uuid() where id = p.id returning * into p;
    else
      if (select count(*) from bingo.players where room_id = r.id) >= 40 then raise exception 'full'; end if;
      insert into bingo.players (room_id, name) values (r.id, nm) returning * into p;
    end if;
  end if;
  if r.round_id is not null then perform bingo.deal(r.round_id, p.id); end if;
  return bingo.done(r.id, p.token) || jsonb_build_object('token', p.token);
end $$;

create function public.bingo_rename(p_key text, p_token uuid, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r bingo.rooms; p bingo.players; nm text := bingo.tidy(p_name);
begin
  r := bingo.hold(p_key); p := bingo.who(r.id, p_token);
  if char_length(nm) not between 1 and 20 then raise exception 'bad_name'; end if;
  if exists (select 1 from bingo.players where room_id = r.id and lower(name) = lower(nm) and id <> p.id) then raise exception 'name_taken'; end if;
  update bingo.players set name = nm where id = p.id;
  return bingo.done(r.id, p_token);
end $$;

-- Takes a name off the list. Joining again with that name brings it back.
create function public.bingo_remove_player(p_key text, p_token uuid, p_player bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r bingo.rooms;
begin
  r := bingo.hold(p_key); perform bingo.who(r.id, p_token);
  update bingo.players set gone = true where id = p_player and room_id = r.id;
  delete from bingo.cards where round_id = r.round_id and player_id = p_player;
  return bingo.done(r.id, p_token);
end $$;

-- Marks or unmarks one square. Says where it should end up, so sending it twice is harmless.
create function public.bingo_mark(p_key text, p_token uuid, p_round bigint, p_cell int, p_on boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r bingo.rooms; p bingo.players; o bingo.rounds; say bigint; ln int[];
begin
  r := bingo.hold(p_key); p := bingo.who(r.id, p_token);
  if r.round_id is distinct from p_round then raise exception 'round_over'; end if;
  select * into o from bingo.rounds where id = r.round_id;
  select cells[p_cell + 1] into say from bingo.cards where round_id = o.id and player_id = p.id;
  if say is null or say = 0 then raise exception 'bad_square'; end if;
  if p_on then
    insert into bingo.marks (round_id, player_id, cell, saying_id) values (o.id, p.id, p_cell, say) on conflict do nothing;
  else
    delete from bingo.marks where round_id = o.id and player_id = p.id and cell = p_cell;
  end if;
  ln := bingo.find_line(o.size, bingo.marked(o.id, p.id));
  if ln is null then
    delete from bingo.wins where round_id = o.id and player_id = p.id;
  else
    insert into bingo.wins (round_id, player_id, line) values (o.id, p.id, ln)
      on conflict (round_id, player_id) do update set line = excluded.line where not bingo.wins.line <@ bingo.marked(o.id, p.id);
  end if;
  return bingo.done(r.id, p_token);
end $$;

-- p_round is the round the phone was looking at. If somebody else has started one
-- since, nothing happens: two taps at once make one new round, not two.
create function public.bingo_new_round(p_key text, p_token uuid, p_round bigint, p_theme bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r bingo.rooms; p bingo.players; ids bigint[]; sz int; new_id bigint; x bigint;
begin
  r := bingo.hold(p_key); p := bingo.who(r.id, p_token);
  if r.round_id is distinct from p_round then return bingo.view(r.id, p_token); end if;
  if not exists (select 1 from bingo.themes where id = p_theme and room_id = r.id and not deleted) then raise exception 'no_theme'; end if;
  select array_agg(id) into ids from bingo.sayings where theme_id = p_theme and not deleted;
  sz := bingo.size_for(coalesce(cardinality(ids), 0));
  if sz is null then raise exception 'few_sayings'; end if;
  insert into bingo.rounds (room_id, n, theme_id, size, saying_ids, started_by)
    values (r.id, 1 + coalesce((select max(n) from bingo.rounds where room_id = r.id), 0), p_theme, sz, ids, p.name)
    returning id into new_id;
  update bingo.rooms set round_id = new_id, theme_id = p_theme where id = r.id;
  for x in select id from bingo.players where room_id = r.id and not gone loop perform bingo.deal(new_id, x); end loop;
  return bingo.done(r.id, p_token);
end $$;

-- p_theme null makes a new theme.
create function public.bingo_save_theme(p_key text, p_token uuid, p_theme bigint, p_name text, p_palette text, p_free text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r bingo.rooms; nm text := bingo.tidy(p_name); fr text := bingo.tidy(p_free); tid bigint := p_theme;
begin
  r := bingo.hold(p_key); perform bingo.who(r.id, p_token);
  if fr = '' then fr := 'Free'; end if;
  if char_length(nm) not between 1 and 40 or char_length(fr) > 20 or coalesce(p_palette, '') !~ '^[a-z]{1,20}$' then raise exception 'bad_theme'; end if;
  if tid is null then
    if (select count(*) from bingo.themes where room_id = r.id and not deleted) >= 30 then raise exception 'full'; end if;
    insert into bingo.themes (room_id, name, palette, free_text) values (r.id, nm, p_palette, fr) returning id into tid;
  else
    update bingo.themes set name = nm, palette = p_palette, free_text = fr where id = tid and room_id = r.id and not deleted;
    if not found then raise exception 'no_theme'; end if;
  end if;
  return bingo.done(r.id, p_token) || jsonb_build_object('saved', tid);
end $$;

create function public.bingo_delete_theme(p_key text, p_token uuid, p_theme bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r bingo.rooms;
begin
  r := bingo.hold(p_key); perform bingo.who(r.id, p_token);
  if r.theme_id = p_theme then raise exception 'theme_in_use'; end if;
  update bingo.themes set deleted = true where id = p_theme and room_id = r.id;
  return bingo.done(r.id, p_token);
end $$;

-- Adds one or many. Blanks and ones already on the list are skipped.
create function public.bingo_add_sayings(p_key text, p_token uuid, p_theme bigint, p_texts text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r bingo.rooms; p bingo.players; t text; added int := 0; have int;
begin
  r := bingo.hold(p_key); p := bingo.who(r.id, p_token);
  if not exists (select 1 from bingo.themes where id = p_theme and room_id = r.id and not deleted) then raise exception 'no_theme'; end if;
  select count(*) into have from bingo.sayings where theme_id = p_theme and not deleted;
  foreach t in array coalesce(p_texts, '{}') loop
    t := bingo.tidy(t);
    continue when t = '';
    if char_length(t) > 80 then raise exception 'long_saying'; end if;
    if have + added >= 200 then raise exception 'full'; end if;
    insert into bingo.sayings (theme_id, text, added_by) values (p_theme, t, p.name) on conflict do nothing;
    if found then added := added + 1; end if;
  end loop;
  return bingo.done(r.id, p_token) || jsonb_build_object('added', added);
end $$;

create function public.bingo_edit_saying(p_key text, p_token uuid, p_saying bigint, p_text text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r bingo.rooms; t text := bingo.tidy(p_text);
begin
  r := bingo.hold(p_key); perform bingo.who(r.id, p_token);
  if t = '' then raise exception 'blank_saying'; end if;
  if char_length(t) > 80 then raise exception 'long_saying'; end if;
  begin
    update bingo.sayings s set text = t from bingo.themes th
      where s.id = p_saying and not s.deleted and th.id = s.theme_id and th.room_id = r.id and not th.deleted;
    if not found then raise exception 'no_saying'; end if;
  exception when unique_violation then raise exception 'same_saying';
  end;
  return bingo.done(r.id, p_token);
end $$;

-- Cards already dealt keep the square until the round ends.
create function public.bingo_delete_saying(p_key text, p_token uuid, p_saying bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r bingo.rooms;
begin
  r := bingo.hold(p_key); perform bingo.who(r.id, p_token);
  update bingo.sayings s set deleted = true from bingo.themes th
    where s.id = p_saying and th.id = s.theme_id and th.room_id = r.id;
  return bingo.done(r.id, p_token);
end $$;

-- Only the phone-facing functions can be called from outside. There is no way
-- to make or list games from a phone: games are made with make-game.mjs.
revoke execute on all functions in schema bingo from public, anon, authenticated;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'bingo\_%' loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;
