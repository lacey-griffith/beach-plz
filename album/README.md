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
so whoever that is can open every album. To add photos anyone needs a place on the
trip, a System Admin too. A hidden photo is seen only by whoever
added it and whoever runs the trip. The page says that somebody asked, not who.

## What happens to a photo

- **On the phone:** the place, the device and any second hidden picture are taken
  out. A JPEG's picture itself is not touched, so it stays full size. Its date
  stays, with the time zone the camera wrote next to it.
  The glow newer iPhones add (HDR) is stored as a hidden picture, so it goes too.
- **Anything else** (a screenshot, a PNG, a WebP) is drawn once as a JPEG, at most
  4000 pixels on its long side. One with no date gets the day the file was made.
- **Put by, then sent.** Every photo that was picked is put by on the phone first.
  What did not get through goes on when the album page is opened again; no phone
  lets a closed page go on sending. A photo's id comes from its picture, so sending
  the same one twice is one photo.
- **Three files in the bucket:** small, medium and full, under
  `<trip>/<id>-<key>/t`, `v` and `f`.
- **No address opens a photo.** Small copies need a pass that lasts ten minutes
  and is good for one trip, without the photos this person may not see; the full
  size is asked about each time. After somebody is taken off a trip, or a photo is
  taken down, a pass from just before can still show a small copy until it ends.
- **Deleting** removes the files. A copy somebody already saved is theirs.

## Room and cost

Cloudflare's R2 is free up to 10 GB, and then about 2 cents per GB a month. The
album stops by itself at 9.5 GB over all trips, which keeps the storage inside the
free part. It cannot see anything else that is put in the same Cloudflare account,
so set a billing alert there as well. To allow more:

```sql
insert into private.settings (name, value) values ('album_limit_mb', '50000')
on conflict (name) do update set value = excluded.value;
```

The Worker fits Cloudflare's free plan: 100,000 requests a day, and one to three
for each photo that is looked at for the first time. Past that it answers again the
next day.

## Setting it up

Sign-ins come first, and work.

1. In Cloudflare, turn on R2 (this asks for a card) and make a bucket named
   `beach-plz-photos`. Leave public access **off**.
2. Fill in `SUPABASE_URL` and `SUPABASE_KEY` in `wrangler.toml`: the same two as in
   `../assets/accounts-config.js`.
3. From this folder: `npx wrangler deploy`, then
   `openssl rand -hex 32 | npx wrangler secret put PASS_SECRET`.
4. Make one more with `openssl rand -hex 32`. Give it to the Worker with
   `npx wrangler secret put ALBUM_KEY`, and its fingerprint to the trip storage, in
   the SQL editor:

   ```sql
   insert into private.settings (name, value) values ('album_worker', private.hash_token('PASTE IT HERE'))
   on conflict (name) do update set value = excluded.value;
   ```

   Keep it nowhere else. Until both have it, photos wait on the phones.
5. Put the Worker's address in `album.url` in `../assets/accounts-config.js`, with
   `on` still false, and publish.
6. On one iPhone, open the app once with `?album=try`. Then try, on a trip made
   for it: twenty photos at once, one with the signal off, one deleted, saving
   ten to Photos, and sending ten to Google Photos and to Drive.
7. `album.on: true` puts it in the bar for everyone.

**Going back:** `album.on: false`. The photos stay where they are.

## Good to know

- Deleting a whole trip in the database does not remove its files. They are in the
  bucket under the trip's id, and listed in `private.album_leftovers`, where they
  keep counting as used room until they are gone from both.
- If a phone gives up for good half way through an answer that got lost, up to
  three files can stay behind that no photo uses. They cost room, nothing else.
- The Worker checks a photo's header, where phones write things like the place. It
  does not check the picture itself, so somebody who builds a file by hand can still
  hide words in their own photo.
- "One big file" is put together by the browser. On a computer with Chrome or Edge it
  is written as it goes; elsewhere it comes in parts of 400 MB, on an iPhone 200 MB.
- With no signal the album shows what the phone already had, if the app's pages were
  still open or kept by the browser. It does not install itself for that.
- A phone may clear what a page put by when it runs low on room, or when the page was
  not opened for a week. The photos are still in the phone's own library then.

## Tests

```
node tools/photo-file.test.mjs        what is taken out of a photo
node album/src/album.test.mjs         the Worker
supabase/tests/album.test.mjs         the rules (needs supabase/dev/stack.sh up)
```
