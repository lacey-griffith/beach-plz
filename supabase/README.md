# Accounts and trip storage

Sign-ins, roles, a page of trips per person, and trips kept as rows instead of
one file each. It is all switched off until `assets/accounts-config.js` says so.

| | |
|---|---|
| `migrations/` | the tables, who can see and change what, and the functions the app calls. Run in order. |
| `copy/copy.mjs` | copies the old files in, checks nothing is missing, and writes old files back out. |
| `switch.sh` | turns accounts on or off in the pages. |
| `dev/stack.sh` | a local copy of what a Supabase project runs, for tests. |
| `tests/all.sh` | every test: access checks against the data API, then the real pages in Chrome's and Safari's engines. |
| `../assets/beach-accounts.js` | signs people in and answers the pages' requests from the new storage. |
| `../assets/tour.js` | the look around someone new gets, once per person, with or without accounts. My trips shows it again. |
| `../assets/beach-data.js` | turns rows into the record the pages know, and a changed record into the rows that changed. |

## Who can do what

| | Trip Admin | Crew | Read Only | Not on the trip |
|---|---|---|---|---|
| Plans, lists, notes | change | change | see | nothing |
| Door code, WiFi | change | change | nothing | nothing |
| Trip name and dates, people, invites | change | see | see | nothing |
| Own private lists | change | change | change | |
| Somebody else's private lists | nothing | nothing | nothing | nothing |

System Admin can do what a Trip Admin can on every trip, make new-password
links, and hand out the link for a seat that has private lists waiting in it.
Even System Admin cannot read those lists. (Whoever holds the database password
can read everything; that is true of any database.)

## Setting up the project

Done on Dec 30, 2026 for the project named in `assets/accounts-config.js`, up to
step 2. The three files of Dec 28 in `migrations/` have been run there, so they are
fixed from now on: any change to a table or a rule goes in a new file. Not run there
yet: `20261231000001_untimed.sql` (stops with no time). Until it is, a trip on the
new storage refuses a stop with no time and says it wasn't saved. Nor is
`20270101000001_tour.sql` (who has seen the look around): until it is, each phone
remembers that by itself, so a new phone shows it again.

1. Run the files in `migrations/` in order.
2. Authentication settings:
   - Email on, **Confirm email off**. Nobody can sign up without an invite link, and
     the link already says who they are.
   - Phone, anonymous sign-ins and every other provider off.
   - Smallest password: 8.
   - Site URL: the published address of `account.html`. Redirect URLs: the same.
3. API settings: only `public` is exposed. Leave `private` out.
4. Put the project's address and **publishable** key in `assets/accounts-config.js`,
   with `on` still false. The secret key never goes in this repo.

A lost password needs no email: System Admin taps **New password link** on the
trips page and texts it. Links work once, for two days.

A free project goes to sleep after about a week with nobody using it, and the
app cannot open a trip until it is woken in the dashboard.

Supabase's own security check lists two things that are meant to be so. Tables in
`private` have no rules, because nobody reaches them through the API. And the
functions the app calls run with more rights than their caller: each checks who is
asking before anything else, and the four that work without signing in need a link
nobody can guess.

## Copying the trips

Old files hold family details. Keep them, the SQL and the snapshots outside the repo.

```
node supabase/copy/copy.mjs sql   <old files>  > copy.sql        # then run copy.sql
node supabase/copy/copy.mjs query              > query.sql       # run it, save the answer as now.json
node supabase/copy/copy.mjs check <old files> now.json
```

`check` must end with 0 different for every trip. Read its notes: they say what
was left in the old file, and why. The copy can be run again as often as needed.

## First people in

As the database owner:

```sql
select private.first_invite('<trip>', '<person>');       -- the token that goes after account.html#invite=
select private.make_system_admin('<their email>');        -- once they have joined
```

Everyone else's link comes from **People and invites** on the trips page.

## Trying it on one phone

Open the app once with `?accounts=try`. That phone uses the new storage and
nobody else's does. `?accounts=stop` puts the phone back as it was. Changes made
while trying are only in the new storage, and the next copy replaces them.

## The switch

1. Ask everyone to close the app.
2. Fetch the old files, copy, and check. Keep that folder.
3. `insert into private.settings (name, value) values ('live_since', now()::text);`
   From here the copy refuses to run.
4. `supabase/switch.sh on`, commit, publish.
5. Fetch the old files again: `copy.mjs late <the copied folder> <the new one>`. A
   page somebody left open could still have saved there. Anything listed is put in
   by hand. Better still, have the old server refuse trip saves at step 1.

## Going back

1. `supabase/switch.sh off`, commit, publish. Phones find their old trips again.
2. `copy.mjs back now.json <folder>` writes old files from the new storage, with
   everything added since. It lists any plan the old calendar has no room for.
3. Delete `live_since` before copying again.

## What stays where it was

Party planner files, page look-ups (`/enrich`), and the two old map pages still
use the old server.
