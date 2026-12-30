# The crew album

Everyone on a trip adds photos, and each person sends them on to wherever they
keep theirs. It needs sign-ins (`../supabase/README.md`), so it comes after them,
and it is switched off until `album` in `../assets/accounts-config.js` says so.

| | |
|---|---|
| `src/index.js` | the Worker in front of the photo bucket. It asks the trip storage about every request, as the person asking. |
| `../supabase/migrations/20261230000001_album.sql` | who may see, add, hide and delete, and how much room there is. |
| `../album.html`, `../assets/album*.js` | the page: looking and picking (`album.js`), adding (`album-add.js`), sending on (`album-save.js`), the talk with the Worker (`album-net.js`). |
| `../assets/photo-file.js` | what is taken out of a photo before it leaves the phone. |

## Who can do what

| | Trip Admin | Crew | Read Only | Not on the trip |
|---|---|---|---|---|
| Look, save | yes | yes | yes | nothing |
| Add | yes | yes | no | nothing |
| Hide a photo | yes | yes | no | nothing |
| Put a hidden one back | any | their own, or one they hid | no | nothing |
| Delete | any | their own | their own | nothing |

System Admin counts as Trip Admin on every trip, here as in the rest of the app,
so whoever that is can open every album. A hidden photo is seen only by whoever
added it and whoever runs the trip. The page says that somebody asked, not who.

## What happens to a photo

- **On the phone:** the place, the device and any second hidden picture are taken
  out. The picture itself is not touched, so it stays full size. The date stays.
  The glow newer iPhones add (HDR) is stored as a hidden picture, so it goes too.
- **Set aside, then sent.** What did not get through goes on by itself, also
  after the page was closed. A photo's id comes from its picture, so sending the
  same one twice is one photo.
- **Three files in the bucket:** small, medium and full, under
  `<trip>/<id>-<key>/t`, `v` and `f`.
- **No address opens a photo.** Small copies need a pass that lasts half an hour
  and is good for one trip; the full size is asked about each time.
- **Deleting** removes the files. A copy somebody already saved is theirs.

## Room and cost

Cloudflare's R2 is free up to 10 GB, and then about 2 cents per GB a month. The
album stops by itself at 9.5 GB over all trips, so it cannot run up a bill. To
allow more:

```sql
insert into private.settings (name, value) values ('album_limit_mb', '50000')
on conflict (name) do update set value = excluded.value;
```

## Setting it up

Sign-ins come first, and work.

1. In Cloudflare, turn on R2 (this asks for a card) and make a bucket named
   `beach-plz-photos`. Leave public access **off**.
2. Fill in `SUPABASE_URL` and `SUPABASE_KEY` in `wrangler.toml`: the same two as in
   `../assets/accounts-config.js`.
3. From this folder: `npx wrangler deploy`, then
   `openssl rand -hex 32 | npx wrangler secret put PASS_SECRET`.
4. Put the Worker's address in `album.url` in `../assets/accounts-config.js`, with
   `on` still false, and publish.
5. On one iPhone, open the app once with `?album=try`. Then try, on a trip made
   for it: twenty photos at once, one with the signal off, one deleted, saving
   ten to Photos, and sending ten to Google Photos and to Drive.
6. `album.on: true` puts it in the bar for everyone.

**Going back:** `album.on: false`. The photos stay where they are.

## Good to know

- Deleting a whole trip in the database does not remove its files. They are in the
  bucket under the trip's id.
- If a phone gives up for good half way through an answer that got lost, up to
  three files can stay behind that no photo uses. They cost room, nothing else.
- Someone on the trip who knows how to write requests by hand could add rows that
  have no picture. They show as empty tiles, and a Trip Admin can delete them.

## Tests

```
node tools/photo-file.test.mjs        what is taken out of a photo
node album/src/album.test.mjs         the Worker
supabase/tests/album.test.mjs         the rules (needs supabase/dev/stack.sh up)
```
