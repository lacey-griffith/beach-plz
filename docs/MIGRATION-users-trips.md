# Migration plan: users ↔ trips, share-link redeem

Status: draft, 2026-12-24. Nothing here is implemented yet.
Decision log for the design discussion that produced this is in chat, not here.

## Decisions already made

- Trips are joined by a **share link anyone can redeem**. No login, no password.
- Auth is **two separate secrets**: an *invite token* on the trip (shareable,
  rotatable, only good for redeeming) and a *member token* per person
  (never shared, used on every read and write).
- Member tokens are **signed, not stored**: the Worker recomputes an HMAC with
  its own secret. No KV namespace, no extra blob, no lookup per request.
- Revocation is a `tokenVersion` integer on the trip record. Bump it and every
  member token signed under the old version stops verifying.
- The repo stays public. Secrets live in `wrangler secret`, never in source.

## v1 has no `users` table

A "user" with no login is just a device holding credentials. A member token
names its own trip, so **the set of member tokens in `localStorage` *is* your
trip list**. That is the many-to-many, and it needs no server-side user row:

```
localStorage.bp_members = {
  "port-a-2026": "<member token>",
  "hawaii-2027": "<member token>"
}
```

- "A user has many trips" → many tokens on one device.
- "A trip has many users" → many member rows on one trip.

Trade-off, accepted for v1: **clear your browser data and you lose your trip
list.** Recovery is re-opening the invite link and re-claiming your member row,
so nothing is destroyed — but it is a real papercut. A `users` table with a
recovery code can be added later without changing anything below.

## Target shape

### Trip manifest (per trip, in `localStorage` as today)

Unchanged fields: `id, name, emoji, theme, startDate, endDate, location,
address, dataPath, createdAt, days[]`.

| Change | Why |
| --- | --- |
| **Drop** `crew[]` | Duplicates `record.members`. It is the last hardcoded `['Nicole','RJ','Tyler','Gracie','Lacey']` |

### Trip record (the synced blob)

`record.people[]` becomes `record.members[]`:

```js
{
  id:        'lacey',          // opaque; existing ids kept as-is, see migration
  name:      'Lacey',          // display label, free to rename
  color:     '#C9798A',        // per trip, not per person — palettes clash
  role:      'owner',          // owner | editor | viewer
  userId:    null,             // reserved; always null in v1
  claimedAt: null,             // null = "invited", a timestamp = redeemed
  createdAt: 1700000000000
}
```

New top-level keys on `record`:

```js
inviteToken:   'k7f2m9x3q8p1',  // 16+ chars, regenerable
inviteEnabled: true,            // switch the link off without rotating
tokenVersion:  1                // bump to invalidate all member tokens
```

Everything else keeps its current shape: `placed`, `customActs`, `hiddenBase`,
`condoInfo`, `chat`, `meals`, `enrichment`, `masterChecklist`, `personalLists`.

### What points at what

`placed[day][slot].who`, `placed[day][slot].attendees[]`,
`customActs[].createdBy`, `chat[].who` and the keys of `personalLists` all
point at **`members[].id`** — never at a user. That is what lets RJ, Tyler and
Gracie be assignable to a 2pm beach slot without ever opening the app: their
member rows simply have `claimedAt: null` forever.

## Data migration: almost none

The existing ids `lacey` and `nicole` are **kept exactly as they are.** They are
already opaque enough, `name` is already a separate field, and every reference
in `placed`, `chat`, `customActs` and `personalLists` keeps working untouched.

Only new members get generated ids. One migration function, run once on load:

1. `record.people` → `record.members`, adding `role`, `userId`, `claimedAt`,
   `createdAt`. First member becomes `owner`, rest `editor`.
2. For each name in the trip manifest's `crew[]` with no matching member, add a
   member row with `claimedAt: null`. Then drop `crew[]`.
3. Add `inviteToken` (generated), `inviteEnabled: true`, `tokenVersion: 1`.
4. Delete `record.people`.

No reference rewriting, so this cannot orphan calendar slots.

## Phases

### Phase 0 — Worker — DONE 2026-12-24

Source is now in `worker/` in this repo; it previously existed only in the
Cloudflare dashboard. See `worker/README.md`.

1. `npx wrangler secret put BEACH_TOKEN_SECRET` — 32 random bytes.
2. `POST /redeem {trip, invite}` → verify against the trip's `inviteToken` and
   `inviteEnabled`, mint and return a signed member token.
3. Require a valid member token on `GET` and `PUT /data/*`.
   **This closes the open-endpoint finding from the 2026-12-21 audit.**
4. Keep `/enrich?url=` allowlisted to known hosts while in there.

Token format:

```
base64url(memberId | tripId | tokenVersion) + "." + HMAC-SHA256(secret, payload)
```

Verified with `crypto.subtle`, which Workers has built in. No storage read.

### Phase 1 — record shape — DONE 2026-12-24

The migration above, plus writing `members` in the sync payload in place of
`people`. Read both for one release so an old client does not wipe new rows.

### Phase 2 — client redeem flow — DONE 2026-12-24 (join.html)

1. On load with `?trip=&invite=`, `POST /redeem`, store the token under
   `bp_members[tripId]`.
2. Show "Who are you?" — a list of member rows with `claimedAt: null` to claim,
   plus "add me as someone new". **Claiming is the default**, so Tyler redeems
   into the Tyler row that already owns his activities rather than becoming a
   second Tyler.
3. Attach the token to every `GET`/`PUT`.
4. No token for this trip → show the "ask whoever invited you for the link"
   state rather than the planner.

### Phase 3 — remove the hardcoding — DONE 2026-12-24

| File | What goes |
| --- | --- |
| `home.html` | The two hardcoded Lacey/Nicole buttons and the `--lacey-*` / `--nicole-*` CSS vars. Becomes a member list built from the record |
| `lacey_map.html`, `nicole_map.html` | Merge into one `map.html?who=<memberId>` — they are near-identical |
| `index.html` ~1625 | The `lacey`/`nicole` seed in `loadBin()`. This is also the bug that seeded every new trip with Port Aransas' two people |
| `index.html` ~1187 | `crew: ['Nicole','RJ','Tyler','Gracie','Lacey']` in `PORT_A_DEFAULT` |
| `lists.html` ~308 | `LACEY_DEFAULT_ITEMS` and the `PERSONAL_LISTS.lacey` seed. Keep the items as a generic starter list offered to anyone, or drop them |
| `lists.html` ~262 | The hardcoded crew line in the markup |
| `lists.html` ~387–391 | `personName`/`personColor` falling back to literal `lacey`/`nicole` |

### Phase 4 — carry over the unlanded 2026-12-21 patch — escaping DONE 2026-12-24

Never landed on `main`, still open:

- `escHtml` covering all user-data `innerHTML` sinks, quotes included. Chat is
  still `<div class="chat-bubble">${m.text}</div>` with no escaping, and the
  redeem flow is about to let strangers write to it.
- `condoInfo.doorCode` and `condoInfo.wifiPw` kept in `localStorage` and
  stripped from the sync payload both ways.

Do Phase 4 **before** sharing any invite link.

## Storage, corrected 2026-12-24

The Worker source was read on 2026-12-24 and **there is no JSONBin.** Trip data
is JSON files in the repo `lacey-griffith/beach-plz-tidepool`, written through
the GitHub contents API with a token held by the Worker. Anything above that
says "blob" means a file in that repo.

Two consequences for this plan, both now reflected above:

- **Every write is a commit, and history is permanent.** Nothing token-shaped
  is ever written into a trip file — not a token, not a hash of one. Stateless
  signing was already the design; now it is load-bearing rather than merely tidy.
- Phase 4's point about `doorCode` and `wifiPw` is stronger than first written:
  taking them out of the payload does not remove them from earlier commits.

## Still outstanding, not covered here

- Rotate the JSONBin master key leaked in public git history (2026-06-27). The
  app no longer uses JSONBin at all, so this is dead weight rather than a live
  hole — but the key itself is still valid until revoked at JSONBin.
- Confirm whether `beach-plz-tidepool` is private. Unauthenticated reads of it
  404, which points to private, but it was not confirmed from the account side.
  If it is public, the trip data is readable on github.com regardless of
  anything the Worker does.
- Lost-update race: 28 unguarded `saveBin()` calls, no debounce or write lock,
  whole-document PUT, 20s poll. More people on a trip makes this worse, so it
  wants a look soon after Phase 2.


## What is left after 2026-12-24

- **Deploy.** Nothing above is live: the Worker still runs the dashboard copy
  and the site still serves the previous commit.
- **`REQUIRE_AUTH` is still `"false"`.** Member tokens are issued and verified,
  but a request without one is still served. Flip it once a real invite has
  been redeemed end to end.
- **`condoInfo.doorCode` and `condoInfo.wifiPw` still sync.** The other half of
  the 2026-12-21 patch — keeping them in `localStorage` and stripping them from
  the payload — has not been done. Storage is git, so every value they have
  ever held is already in history.
- **Nothing has been tested against the live Worker.** The Worker's pure
  functions have unit tests; the client has none, and no invite has been
  redeemed for real.
