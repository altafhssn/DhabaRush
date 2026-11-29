# Friend visits server

The small counter service behind friend visits. Design:
[docs/visits/design.md](../../docs/visits/design.md).

**Status (29 Nov 2026): written, never deployed, never run.** The studio
has no hosting account yet. The game is built and tested against
`tools/visits/local_server.py`, which follows the same rules.

## Files

| File | What |
|---|---|
| `worker.js` | The four calls, for a Cloudflare Worker with a D1 database |
| `schema.sql` | The two tables |
| `wrangler.toml.example` | Settings to copy to `wrangler.toml` and fill in (the real file is not committed) |
| `public/d/index.html` | The page a phone without the game sees |

Still to add when the web address is known: the two files that let Android
and iOS open the game from a link (`public/.well-known/assetlinks.json`
needs the Play signing fingerprint).

## Before it goes live

1. Create the account, the D1 database and the Worker; fill in
   `wrangler.toml`.
2. Run `schema.sql` on the database.
3. Deploy, then run the rules check against it. It must print
   `RESULT: PASS`:

   ```bash
   python3 tools/visits/api_check.py https://THE-LIVE-ADDRESS
   ```

4. Put the address in `config/monetization.cfg` under `[visits]`.

This repo is public: no account ids, tokens or live addresses go in here.

## What it stores

- Per dhaba code: a hash of its secret, the dhaba summary (numbers and
  built-in ids), a visit total, a total of helping taps, the last day its
  owner's game called.
  Deleted 90 days after the owner last opened the game.
- Per visit: dhaba code, visitor code, day. Deleted after two days.

No names, accounts, device ids or addresses.
