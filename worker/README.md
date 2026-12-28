# beach-plz-proxy

The Cloudflare Worker behind the trip planner. It fronts the data repo so the
browser never holds a GitHub token, and does page enrichment for activity cards.

This source was written in the Cloudflare dashboard and lived only there until
2026-12-24. The dashboard copy is no longer the source of truth — edit it here.

## Storage is a git repo

Trip data is JSON files in `lacey-griffith/beach-plz-tidepool`, written through
the GitHub contents API. Two consequences worth keeping in mind:

- **Every write is a commit.** Anything written is in history permanently, so no
  token, token hash or other credential ever goes into a trip file.
- **Deleting is not forgetting.** Taking a field out of the current file leaves
  every earlier version intact.

## Secrets

| Name | What it is |
| --- | --- |
| `GITHUB_TOKEN` | Must be **fine-grained**, scoped to `beach-plz-tidepool` alone, `Contents: Read and write`, nothing else. A classic `repo`-scoped PAT would let this endpoint reach every repository on the account |
| `BEACH_TOKEN_SECRET` | 32 random bytes (`openssl rand -base64 32`), used to sign member tokens |

## Auth

Member tokens are **signed, not stored**: the Worker recomputes an HMAC over the
token's payload. No KV namespace, no lookup on the hot path.

```
token = base64url({ m: memberId, t: tripFile, v: tokenVersion, iat }) + "." + base64url(HMAC-SHA256)
```

Sent as `Authorization: Bearer <token>`.

Two separate secrets, deliberately:

- the trip's **invite token** is the share link — rotatable, and it buys nothing
  but a member token;
- each person's **member token** is private to them and is what reads and writes.

Rotating the invite link therefore does not sign anybody out.

**Revocation** is `tokenVersion` on the trip record. Bump it and every token
issued under the old value stops verifying.

### `REQUIRE_AUTH` and `REQUIRE_AUTH_READ`

Enforcement is off by default, because the Worker cannot demand tokens before
the client sends them. While a switch is `"false"`:

- a request with **no** token is allowed (today's clients keep working);
- a request **with** a token still has it fully verified, and a bad one is
  refused.

| Switch | Covers | Turning it on breaks |
| --- | --- | --- |
| `REQUIRE_AUTH` | `PUT`, `POST` | nothing, once the planner is deployed |
| `REQUIRE_AUTH_READ` | `GET` | **every guest link already sent** |

They are separate on purpose. `guest.html` shares trip info with people who
are deliberately not on the trip, and holds no token — so one switch covering
both would mean closing the write hole costs you the share page.

Turn on `REQUIRE_AUTH` first and leave it on: an unauthenticated write is a
stranger committing to the data repo, which is the severe half. Reads are a
separate decision, and taking them is a decision about whether guest links
should keep working.

## Endpoints

| Route | Method | Notes |
| --- | --- | --- |
| `/data/<trip>.json` | GET | Returns `{ record, sha }`. Honours `If-None-Match` |
| `/data/<trip>.json` | PUT | Send `_sha` from the last GET; a stale one gets a `409` with the current `record` and `sha` rather than an overwrite |
| `/data/<trip>.json` | POST | Create only — `409` if the file exists |
| `/redeem` | POST | `{ trip, invite, claimMemberId? , name? }`. With neither `claimMemberId` nor `name`, returns everyone on the trip (`members`, each with `claimed`) so the client can ask "who are you?". A name that is already claimed can be picked again with a valid invite: that is how a phone that lost its token gets a new one. |
| `/enrich?url=` | GET | Fetches and parses a page. Redirects are followed by hand and every hop re-validated |

## Develop

```sh
cd worker
npx wrangler dev          # needs both secrets set locally, see wrangler docs
node src/token.test.mjs   # pure functions: signing, URL validation
node src/worker.test.mjs  # request handling against a stubbed GitHub
npx wrangler deploy
```

## Tests

`worker.test.mjs` calls the exported `fetch()` with a stubbed contents API, so
routing, authorisation, the sha conflict check and the redeem round trip are
actually exercised — including a token minted by `/redeem` then accepted on a
write. Neither file needs the network or a deployed Worker.

Both bugs found in the first version of this Worker — a 304 returning before
the authorisation check, and the create path checking that a token was present
rather than valid — are now covered by name.

## Known limits

Two things this design does not solve, written down so they are not mistaken
for oversights:

- **`/redeem` is not rate limited.** There is no KV namespace to count attempts
  in, so an invite token's own entropy is the whole defence against guessing.
  Generate them with at least 16 random characters.
- **A member added through `/redeem` is written to `record.members`.** A client
  still reading `record.people` will not see them. That resolves itself with the
  Phase 1 migration in `docs/MIGRATION-users-trips.md`; until then, do not hand
  out invite links.
