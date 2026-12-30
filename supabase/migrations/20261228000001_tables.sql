-- Beach Please: accounts, roles and trip data as rows.
--
-- Until now a trip was one JSON file and every save replaced all of it. Here
-- each stop, idea, flight, list item and note is a row of its own, so two
-- people saving at once touch different rows, and nothing a phone has never
-- heard of can be wiped by that phone.
--
-- Three rules hold everywhere:
--   1. Rows are never hard-deleted through the API. Removing sets deleted_at.
--   2. Every table carries trip_id, and ids are only unique inside a trip, so
--      an id from one trip can never reach a row of another.
--   3. Ids and links are checked here, not only in the page: the pages build
--      markup from them.

create schema if not exists private;
revoke all on schema private from public;

-- ── Shared checks ─────────────────────────────────────────────────────────
create domain public.row_key as text
  check (value ~ '^[A-Za-z0-9_.:-]{1,80}$');
create domain public.web_link as text
  check (value = '' or (value ~* '^https?://[^\s"''<>`]+$' and length(value) <= 2000));
create domain public.hex_color as text
  check (value ~ '^#[0-9A-Fa-f]{3}([0-9A-Fa-f]{3})?$');
-- Room for what a page adds later. Kept small so it stays a side pocket.
create domain public.side_pocket as jsonb
  default '{}'::jsonb
  check (jsonb_typeof(value) = 'object' and length(value::text) <= 60000);

create type public.trip_role as enum ('trip_admin', 'crew', 'read_only');

-- ── People ────────────────────────────────────────────────────────────────
-- One per sign-in. Trip-mates do not read this table: what they see of each
-- other is the trip_members row.
create table public.profiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  display_name    text not null default '' check (length(display_name) <= 60),
  phone           text check (phone ~ '^[0-9+(). -]{7,24}$'),
  color           public.hex_color,
  is_system_admin boolean not null default false,
  created_at      timestamptz not null default now()
);

create table public.trips (
  id          uuid primary key default gen_random_uuid(),
  -- The old file name without .json. Kept so links and phones that know a trip
  -- by that name still find it.
  slug        text not null unique check (slug ~ '^[A-Za-z0-9][A-Za-z0-9_-]{1,80}$'),
  legacy_id   text unique check (legacy_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  name        text not null check (length(name) between 1 and 120),
  emoji       text not null default '' check (length(emoji) <= 16),
  theme       text not null default 'ocean' check (theme ~ '^[a-z0-9-]{1,40}$'),
  location    text not null default '' check (length(location) <= 200),
  address     text not null default '' check (length(address) <= 400),
  start_date  date not null,
  end_date    date not null,
  acts_key    text check (acts_key ~ '^[a-z0-9-]{1,40}$'),
  -- Only a trip made before generated day ids has this: ["wed","thu",...]
  day_ids     jsonb check (day_ids is null or jsonb_typeof(day_ids) = 'array'),
  extra       public.side_pocket not null default '{}',
  rev         bigint not null default 1,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- The calendar names a day by its weekday and date, as in mon1. A trip from
  -- February into March can hold two of those, so a trip stops short of that.
  check (end_date >= start_date and end_date - start_date <= 60
    and (end_date - start_date < 28 or extract(month from start_date) not in (1, 2) or extract(month from end_date) < 3))
);

-- A seat on a trip. It exists before the person has an account (user_id is
-- null), so plans can name people who have not signed up yet; claiming an
-- invite puts the account on the seat and everything already theirs is theirs.
create table public.trip_members (
  trip_id     uuid not null references public.trips (id) on delete cascade,
  key         public.row_key not null,
  user_id     uuid references public.profiles (id) on delete set null,
  name        text not null check (length(name) between 1 and 60),
  color       public.hex_color,
  phone       text check (phone ~ '^[0-9+(). -]{7,24}$'),
  role        public.trip_role not null default 'crew',
  join_date   date,
  leave_date  date,
  position    double precision not null default 0,
  extra       public.side_pocket not null default '{}',
  claimed_at  timestamptz,
  removed_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (trip_id, key)
);
create unique index trip_members_one_seat on public.trip_members (trip_id, user_id) where user_id is not null;
create index trip_members_user on public.trip_members (user_id);

-- ── Inside a trip ─────────────────────────────────────────────────────────
-- Times are minutes after midnight, so an early start is just a small number.
create table public.stops (
  trip_id     uuid not null references public.trips (id) on delete cascade,
  id          public.row_key not null,
  day         date not null,
  start_min   integer not null check (start_min between 0 and 1439),
  length_min  integer not null check (length_min between 5 and 1440),
  act_id      public.row_key not null,          -- an idea here, or a built-in one
  title       text not null default '' check (length(title) <= 200),
  who         public.row_key,                   -- whose stop it is
  meal        text check (meal in ('breakfast', 'lunch', 'dinner', 'none')),
  drive       boolean,
  done        boolean not null default false,
  override    public.side_pocket not null default '{}', -- this stop's own name, cost, note, link
  extra       public.side_pocket not null default '{}',
  created_by  uuid, created_at timestamptz not null default now(),
  updated_by  uuid, updated_at timestamptz not null default now(),
  deleted_at  timestamptz,
  primary key (trip_id, id),
  check ((override ->> 'url') is null or (override ->> 'url') = '' or (override ->> 'url') ~* '^https?://[^\s"''<>`]+$')
);

create table public.stop_people (
  trip_id     uuid not null,
  stop_id     public.row_key not null,
  member_key  public.row_key not null,
  position    double precision not null default 0,
  primary key (trip_id, stop_id, member_key),
  foreign key (trip_id, stop_id) references public.stops (trip_id, id) on delete cascade,
  foreign key (trip_id, member_key) references public.trip_members (trip_id, key) on delete cascade
);
create index stop_people_member on public.stop_people (trip_id, member_key);

create table public.ideas (
  trip_id     uuid not null references public.trips (id) on delete cascade,
  id          public.row_key not null,
  name        text not null check (length(name) between 1 and 200),
  kind        text not null default 'custom' check (kind ~ '^[a-z-]{1,30}$'),
  emoji       text not null default '' check (length(emoji) <= 40),
  length_min  integer not null default 60 check (length_min between 5 and 1440),
  cost        numeric(10, 2) not null default 0,
  note        text not null default '' check (length(note) <= 20000),
  address     text check (length(address) <= 400),
  url         public.web_link,
  lat         double precision, lng double precision,
  closed_days text[] not null default '{}' check (array_to_string(closed_days, '') ~ '^[a-z0-9]*$'),
  added_by    public.row_key,
  position    double precision not null default 0,
  extra       public.side_pocket not null default '{}',
  created_by  uuid, created_at timestamptz not null default now(),
  updated_by  uuid, updated_at timestamptz not null default now(),
  deleted_at  timestamptz,
  primary key (trip_id, id)
);

-- What a trip knows about an idea, built-in ones included: hidden from the
-- list, review scores, looked-up hours, and what it had when it was put aside.
create table public.idea_state (
  trip_id     uuid not null references public.trips (id) on delete cascade,
  id          public.row_key not null,
  hidden      boolean not null default false,
  ratings     jsonb check (ratings is null or length(ratings::text) <= 20000),
  lookup      jsonb check (lookup is null or length(lookup::text) <= 60000),
  set_aside   jsonb check (set_aside is null or length(set_aside::text) <= 60000),
  created_by  uuid, created_at timestamptz not null default now(),
  updated_by  uuid, updated_at timestamptz not null default now(),
  deleted_at  timestamptz,
  primary key (trip_id, id)
);

-- Who starred which idea: built-in ideas too, so no reference to ideas. A star
-- that is taken off stays as a row that says so. Without it, another phone could
-- not tell "taken off" from "never heard of", and would keep or drop the wrong one.
create table public.idea_stars (
  trip_id     uuid not null,
  idea_id     public.row_key not null,
  member_key  public.row_key not null,
  starred     boolean not null default true,
  primary key (trip_id, idea_id, member_key),
  foreign key (trip_id, member_key) references public.trip_members (trip_id, key) on delete cascade
);
create index idea_stars_member on public.idea_stars (trip_id, member_key);

create table public.flights (
  trip_id     uuid not null references public.trips (id) on delete cascade,
  id          public.row_key not null,
  flight_date date,
  from_place  text not null default '' check (length(from_place) <= 100),
  to_place    text not null default '' check (length(to_place) <= 100),
  num         text not null default '' check (length(num) <= 40),
  departs     text not null default '' check (departs ~ '^(\d{1,2}:\d{2})?$'),
  arrives     text not null default '' check (arrives ~ '^(\d{1,2}:\d{2})?$'),
  next_day    boolean not null default false,
  note        text not null default '' check (length(note) <= 5000),
  position    double precision not null default 0,
  extra       public.side_pocket not null default '{}',
  created_by  uuid, created_at timestamptz not null default now(),
  updated_by  uuid, updated_at timestamptz not null default now(),
  deleted_at  timestamptz,
  primary key (trip_id, id)
);

create table public.flight_people (
  trip_id     uuid not null,
  flight_id   public.row_key not null,
  member_key  public.row_key not null,
  position    double precision not null default 0,
  primary key (trip_id, flight_id, member_key),
  foreign key (trip_id, flight_id) references public.flights (trip_id, id) on delete cascade,
  foreign key (trip_id, member_key) references public.trip_members (trip_id, key) on delete cascade
);
create index flight_people_member on public.flight_people (trip_id, member_key);

-- Shared lists: the shopping list, a day's "take with", a meal's dishes.
create table public.list_items (
  trip_id     uuid not null references public.trips (id) on delete cascade,
  id          public.row_key not null,
  list        text not null check (list in ('shopping', 'take_with', 'meal')),
  day         date,
  meal        text check (meal in ('breakfast', 'lunch', 'dinner')),
  -- Shopping only: 'all' for the shared list, or the person it is for.
  for_whom    public.row_key,
  section     text not null default '' check (length(section) <= 200),
  body        text not null check (length(body) between 1 and 5000),
  checked     boolean not null default false,
  position    double precision not null default 0,
  extra       public.side_pocket not null default '{}',
  created_by  uuid, created_at timestamptz not null default now(),
  updated_by  uuid, updated_at timestamptz not null default now(),
  deleted_at  timestamptz,
  primary key (trip_id, id),
  check (list = 'shopping' or day is not null),
  check (list <> 'meal' or meal is not null)
);

-- One person's own lists. owner_id is the only thing that opens them: not the
-- trip, not a role, not System Admin. Until its person claims their seat an
-- imported list has no owner and nobody can read it.
create table public.private_items (
  trip_id     uuid not null references public.trips (id) on delete cascade,
  member_key  public.row_key not null,
  id          public.row_key not null,
  owner_id    uuid references public.profiles (id) on delete cascade,
  list        text not null check (list in ('packing', 'shopping', 'souvenirs')),
  section     text check (length(section) <= 200),
  body        text not null check (length(body) between 1 and 5000),
  checked     boolean not null default false,
  position    double precision not null default 0,
  extra       public.side_pocket not null default '{}',
  -- Set only for something that was waiting in the seat when this person sat
  -- down: what it said then, so it can go back to waiting if they were the
  -- wrong person. Anything they wrote themselves has none, and stays theirs.
  handed      jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  primary key (trip_id, member_key, list, id)
);
create index private_items_owner on public.private_items (owner_id);

-- Where you are staying. The part anyone on the trip may see...
create table public.stays (
  trip_id     uuid not null references public.trips (id) on delete cascade,
  id          public.row_key not null check (id in ('1', '2', '3', '4')),
  name        text not null default '' check (length(name) <= 200),
  address     text not null default '' check (length(address) <= 400),
  link        public.web_link not null default '',
  check_in    text not null default '' check (length(check_in) <= 200),
  check_out   text not null default '' check (length(check_out) <= 200),
  lat         double precision, lng double precision,
  -- Where somebody put the pin on the map, when the address alone is not enough.
  pin_lat     double precision, pin_lng double precision,
  created_by  uuid, created_at timestamptz not null default now(),
  updated_by  uuid, updated_at timestamptz not null default now(),
  deleted_at  timestamptz,
  primary key (trip_id, id)
);
-- ...and the part that opens the door, which Read Only never receives. The
-- free-text notes live here too, because codes get written into them.
create table public.stay_secrets (
  trip_id     uuid not null references public.trips (id) on delete cascade,
  id          public.row_key not null check (id in ('1', '2', '3', '4')),
  door_code   text not null default '' check (length(door_code) <= 200),
  wifi        text not null default '' check (length(wifi) <= 200),
  wifi_pw     text not null default '' check (length(wifi_pw) <= 200),
  notes       text not null default '' check (length(notes) <= 20000),
  created_by  uuid, created_at timestamptz not null default now(),
  updated_by  uuid, updated_at timestamptz not null default now(),
  deleted_at  timestamptz,
  primary key (trip_id, id)
);

create table public.day_notes (
  trip_id     uuid not null references public.trips (id) on delete cascade,
  day         date not null,
  body        text not null default '' check (length(body) <= 40000),
  updated_by  uuid, updated_at timestamptz not null default now(),
  primary key (trip_id, day)
);

create table public.chat_messages (
  trip_id     uuid not null references public.trips (id) on delete cascade,
  id          public.row_key not null,
  who         public.row_key not null,
  body        text not null check (length(body) between 1 and 5000),
  sent_at     timestamptz not null default now(),
  created_by  uuid,
  primary key (trip_id, id)
);

-- Anything the pages keep on a trip that has no table yet, by name. A feature
-- can start here and be given columns once it settles.
create table public.page_data (
  trip_id     uuid not null references public.trips (id) on delete cascade,
  id          public.row_key not null,
  value       jsonb not null check (length(value::text) <= 200000),
  created_by  uuid, created_at timestamptz not null default now(),
  updated_by  uuid, updated_at timestamptz not null default now(),
  deleted_at  timestamptz,
  primary key (trip_id, id)
);

-- Room for the photo album. The files themselves will need a storage bucket
-- and its own rules, which are not part of this.
create table public.photos (
  trip_id     uuid not null references public.trips (id) on delete cascade,
  id          public.row_key not null,
  file_path   text not null check (file_path ~ '^[A-Za-z0-9/_.-]{1,300}$'),
  day         date,
  stop_id     public.row_key,
  caption     text not null default '' check (length(caption) <= 1000),
  created_by  uuid, created_at timestamptz not null default now(),
  updated_by  uuid, updated_at timestamptz not null default now(),
  deleted_at  timestamptz,
  primary key (trip_id, id),
  foreign key (trip_id, stop_id) references public.stops (trip_id, id)
);

-- ── Never reachable through the API ───────────────────────────────────────
-- Links are stored as a hash. The link itself exists only where it was sent.
create table private.invites (
  id          uuid primary key default gen_random_uuid(),
  trip_id     uuid not null references public.trips (id) on delete cascade,
  token_hash  text not null unique,
  -- A personal link names the seat it opens. A group link names none.
  member_key  text,
  role        public.trip_role not null default 'crew',
  expires_at  timestamptz not null,
  uses        integer not null default 0,
  -- Accounts made with it. A link is not a tap for making them without end.
  signups     integer not null default 0,
  revoked_at  timestamptz,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  foreign key (trip_id, member_key) references public.trip_members (trip_id, key) on delete cascade,
  -- Running a trip is only ever handed to a named person.
  check (member_key is not null or role <> 'trip_admin')
);
create index invites_trip on private.invites (trip_id);

create table private.guest_links (
  id           uuid primary key default gen_random_uuid(),
  trip_id      uuid not null references public.trips (id) on delete cascade,
  token_hash   text not null unique,
  show_address boolean not null default false,
  show_codes   boolean not null default false,
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index guest_links_trip on private.guest_links (trip_id);

create table private.reset_links (
  token_hash  text primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_by  uuid,
  created_at  timestamptz not null default now()
);

-- What a row held before each change, so a mistake can be put right by hand.
create table private.history (
  id       bigint generated always as identity primary key,
  trip_id  uuid not null references public.trips (id) on delete cascade,
  tbl      text not null,
  row_id   text not null,
  before   jsonb,
  by_user  uuid,
  at       timestamptz not null default now()
);
create index history_trip on private.history (trip_id, at desc);

-- Every old file exactly as it was copied. The way back, and the yardstick the
-- copy is checked against.
create table private.legacy_files (
  path        text not null,
  sha         text not null,
  record      jsonb not null,
  imported_at timestamptz not null default now(),
  primary key (path, sha)
);

-- 'live_since' is set at the switch-over. From then on the copy refuses to run:
-- it replaces what is here, and by then what is here is the real thing.
create table private.settings (
  name   text primary key,
  value  text not null,
  set_at timestamptz not null default now()
);
