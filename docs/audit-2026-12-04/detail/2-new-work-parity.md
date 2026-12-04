# Audit 2: newest work and Godot / web parity

Commit 4af24b3. Read-only. Nothing was run (no Godot, no servers); every finding is from reading the code.
CONFIRMED = both sides / all the code involved were read and the fault follows from it.
PLAUSIBLE = the code reads that way but it depends on something that could not be checked without running it
(mostly Cloudflare behaviour, since worker.js has never run).

Paths are relative to the project folder.

## Short answer

- The web port is a very faithful copy. A script comparison of all 150 paired files found no differing number
  constants and no missing game function (the only Godot-only code is real ads, the real stores, GameAnalytics and
  developer screenshot tools). `web/assets/data/data/economy_v3.json` is byte-identical to `data/economy_v3.json`,
  and the packed `monetization.cfg` is identical too.
- The real differences are in what surrounds the game on the web: debug mode can be switched on from the page
  address, and ads are always the fake ones.
- Friend visits: the game side is careful (the player's save is well protected during a visit). The weak points are
  how the game reads a "404" answer, the day boundary (server uses world time, game uses phone time), sharing while
  offline, and several things in the never-run worker.js.
- Growth (cart -> shack -> dhaba), day/night, the hidden-page fix and the Android size change: no new fault found.

Counts: HIGH 1, MEDIUM 5, LOW 11.

---

## HIGH

### H1. Web: adding `?debug=1` to the page address gives free purchases and all debug cheats; ads are always fake
- Severity: HIGH if the web version is ever public with purchases or ads meant to matter; today it only means the
  web version has no working money side. CONFIRMED.
- Files: `web/src/gd/platform.js:288-291` (`is_debug_build()` = the `debug` flag in the address),
  `web/src/gd/platform.js:319-325` (`?args=` debug flags), `web/src/game/v3/monetization/store_backend_stub.js:67`
  (`result = OS.is_debug_build() ? PURCHASED : FAILED`), `scripts/autoload/iap.gd:211-212` and
  `scripts/autoload/ads.gd:332-333` (platform "desktop" -> fake store / fake ads; the web reports "desktop",
  `web/src/game/autoload/iap.js:25`, `ads.js:39`). Godot side: `scripts/v3/monetization/store_backend_stub.gd:59`.
- What goes wrong: on the web, any player can type `?debug=1` after the address and then every purchase (VIP,
  Remove Ads, packs) "succeeds" for free, and debug flags such as `--friend-guests=20` work; and even without it,
  every "watch an ad" button pays after a few fake seconds with no ad.
- Trigger: open the web game with `?debug=1` (or just tap any rewarded-ad button).
- Why it differs from the phone: on a phone a debug build is a separate build the player never gets; on the web it
  is a switch in the address.
- Fix: make debug on the web depend on something a player cannot set (a build-time flag, or only on
  localhost / 127.0.0.1), and decide what the rewarded-ad buttons should do on the web (hide them, or a real web ad).

---

## MEDIUM

### M1. Any "404" answer is treated as "this dhaba is gone", even when it did not come from the visits server
- CONFIRMED (game side, both versions). `scripts/v3/core/visits_http.gd:27-35` and
  `web/src/game/v3/core/visits_http.js:94-103` pass a non-JSON 404 on as status 404 with empty data;
  `scripts/v3/core/visits.gd:263-269` (`_on_total`), `:385-387` (`_on_summary`), `:506-511` (`_post_unsent`);
  same lines in `web/src/game/v3/core/visits.js` (`_on_total` at 328).
- What goes wrong: a stray "page not found" (a wrong or half-set-up server address, a hosting error page, the
  Worker falling through to its static files) makes the host's game forget how many visits it already counted, so
  when the server is back the same visits are paid as new friend guests again (up to 20 waiting); it also throws
  away the visitor's queued visits and shows "this dhaba has closed" for a dhaba that is fine.
- Trigger: any 404 that is not the server's own `{"error":"closed"}`.
- Evidence: `if status == 404: seen_total = 0; last_push = 0; _push_summary(true)`; the unsent loop removes the
  entry on `status == 404`.
- Fix: treat 404 as "closed" only when the body is JSON with `error == "closed"`; anything else = no answer.

### M2. Sharing while offline hands out a link that does not work, with no warning and no retry until the next launch
- CONFIRMED. `scripts/v3/core/visits.gd:227-239` (`share_link`), `:659-671` (`_push_summary`), `:248-256` (`sync`
  runs only at launch / resume); `scripts/v3/ui/settings_popup.gd:549`. Same in `visits.js` / `settings_popup.js`.
- What goes wrong: the player taps SHOW MY DHABA with no signal, gets "Link copied", sends it, and the friend sees
  "this dhaba has closed" because the dhaba never reached the server.
- Trigger: first share (or any share) while the upload fails; the upload is tried again only when the game is next
  opened or brought back to the front.
- Related risk (LOW, PLAUSIBLE): until that first upload succeeds the code is free on the server, so whoever holds
  the link could register it with their own secret; the real owner then gets "403 not yours" for ever, which the
  game ignores silently (see L2).
- Fix: make the link only after the upload answered 200 (show "No connection, try again" otherwise), or retry the
  upload on a short timer while it is pending.

### M3. The server's day and the phone's day are different days
- CONFIRMED. Server: `server/visits/worker.js:42-44` and `tools/visits/local_server.py:41-42` (day = world time,
  UTC). Game: `scripts/v3/core/visits.gd:717-723, 806-809` (`_roll_day`, `_date_key`: the phone's local date);
  same in `visits.js:971`.
- What goes wrong: in India the server's day starts at 5:30 in the morning. A friend who visits the same dhaba in
  the evening and again after midnight (before 5:30) sees a normal counted visit and gets the helping taps, but the
  server says "already counted today" and the host gets no friend guest. The comment at `visits.gd:493-496`
  mentions a late-sent visit but not this everyday case.
- Fix: accept it and say so in the design, or have the game use the UTC day for visits too, or let the server send
  back `counted: false` in a way the visitor's game shows.

### M4. The "get the game" page will most likely not show for a real link (worker.js, never run)
- PLAUSIBLE. `server/visits/worker.js:14` (comment: "Anything else under /d/ is the link page") and `:148-149`
  (code: `env.ASSETS.fetch(request)` with the request unchanged); `server/visits/wrangler.toml.example:8-10`;
  the only file is `server/visits/public/d/index.html`; links are `link_base + code` (`visits.gd:242-243`).
- What goes wrong: a shared link looks like `https://.../d/<16 letters>`. There is no file with that name, and the
  worker does not point the request at `/d/index.html`, so a phone without the game gets "Not found" instead of
  the page with the store buttons.
- Fix: in the worker, for paths matching `/d/<code>`, fetch `/d/index.html` from ASSETS (or set the assets
  "not found" handling to serve that page). Test with a real deploy.

### M5. The server stores whatever is sent as a "summary"; the "numbers and built-in ids only" promise is not enforced
- CONFIRMED. `server/visits/worker.js:100-103` and `tools/visits/local_server.py:155-157` check only that it is a
  JSON object, has a whole-number `v`, and is under 1536 characters. Design promise: `docs/visits/design.md`
  "The server" / "Privacy" ("It stores no names..."; "A visit shows only numbers and built-in names").
- What goes wrong: someone not using the game can store any text (names, links, insults) under any number of codes
  and the server will hand it to anyone who asks. Players of the real game never see it (the game's
  `clean_summary`, `visits.gd:634-656`, drops everything unknown), so the harm is to the privacy statement and to
  the server being usable as free anonymous storage.
- Fix: in the worker, rebuild the summary from a fixed list of fields, numbers only, known station ids and
  location ids only, and store that.

---

## LOW

### L1. Changing the phone's date gives the visitor a fresh daily limit every time; the design note says otherwise
- CONFIRMED. `scripts/v3/core/visits.gd:430-452` (`visit_started` gives the 5 helping taps from local state only),
  `:465-478` (`help_tap` pays), `:717-723` (`_roll_day` resets on ANY date change, forward or back);
  `docs/visits/design.md` "Cheating" says the clock gains "at most one more day's limit; the server counts by its
  own clock". Same in `visits.js`.
- What goes wrong: since step 3 the visitor's tips never wait for the server, so flipping the date and revisiting
  three neighbours pays 3 more minutes of takings each time, without limit.
- Fix: keep a "last day seen" that only moves forward, or pay helping taps only for a visit the server later
  confirms. At minimum correct the design note.

### L2. A "403 not yours" answer is ignored for ever
- CONFIRMED. `visits.gd:270` (`_on_total` returns on anything but 200/404), `:668-671` (`_push_summary` only
  handles 200). Server: `worker.js:106, 139-141`.
- What goes wrong: if the server ever holds this code under a different secret (see M2, or a code re-claimed after
  90 days), the host's game keeps sharing a link it no longer owns and never gets guests, with no message.
- Fix: on 403 drop the code and secret so the next share makes a new one.

### L3. The speed limit can silently be off, and can hit honest players behind a shared address
- PLAUSIBLE. `worker.js:76-80` (`if (env.RATE)`: no binding = no limit at all), `wrangler.toml.example:17-22`
  (the older "unsafe.bindings" form; the file itself says it is untested), key = the caller's address.
- What goes wrong: a small slip in the settings file removes the only brake on fake visits without any error; and
  with the limit on, many phones behind one mobile-network address share 60 calls a minute.
- Fix: refuse `/v1/` calls (500) when the binding is missing; check the binding syntax against current Cloudflare
  docs; consider keying visit posts by dhaba code as well.

### L4. The body size limit is checked only after the whole body was read
- CONFIRMED. `worker.js:51-53` (`await request.text()` then `text.length > MAX_BODY`).
- What goes wrong: a very large upload is read fully into memory before being refused.
- Fix: refuse on the `Content-Length` header first (as local_server.py does at line 82-85).

### L5. worker.js and local_server.py do not follow exactly the same rules
- CONFIRMED by reading both. So "passes on the local server" does not fully prove the worker.
  - Summary size: worker measures compact JSON (`worker.js:100-101`); Python measures JSON with spaces
    (`local_server.py:156`), so Python is stricter (about 10-15 %).
  - `v`: worker accepts `1.0` and refuses `true`; Python refuses `1.0` and accepts `true`
    (`worker.js:101` vs `local_server.py:155`).
  - Owner back after 90 days with the same secret: Python starts at 0; the worker keeps the old totals if the
    nightly clean-up has not run yet (`worker.js:107-113` vs `local_server.py:45-50`), against its own comment.
  - Body limit: characters (worker) vs bytes (Python).
  - Python crashes on `"taps": NaN` (`local_server.py:171-174`); test server only.
  - Any database error in the worker is uncaught and returns Cloudflare's own error page (not JSON, no CORS
    headers). The game treats that as "no answer", which is fine, but nothing logs it.
- Fix: make Python measure with `separators=(",", ":")`, align the `v` check, wrap the worker's handler in
  try/catch returning `json(500, ...)`.

### L6. A visit is counted before the friend's dhaba is known to open
- CONFIRMED. `scripts/autoload/game.gd:6199-6225`: `visit_started` (marks today's visit, queues it for the server,
  hands out taps) runs before `_apply_save(friend)`; if that fails the game goes home but the visit stays used.
  Same order in `game.js`.
- What goes wrong: a summary the game cannot build uses up that dhaba for the day and still sends the host a guest.
- Fix: call `visit_started` after `_apply_save(friend)` succeeded (and bank it into `_visit_home` then).

### L7. If going home ever fails, the visit screen has no way out
- CONFIRMED. `scripts/v3/ui/visit_hud.gd:72-79` (`leave()` sets `_leaving`, disables the button, then calls
  `Game.visit_end()`); `game.gd:6236-6238` returns while still visiting if the restore failed. Same in `visit_hud.js`.
- What goes wrong: the BACK TO MY DHABA button stays dead; only closing the game helps (the save is safe).
- Fix: after `visit_end()`, if `Game.visiting()` is still true, re-enable the button.

### L8. The debug flag `--visit=` means two different things
- CONFIRMED. `scripts/v3/core/visits.gd:107-108` (`--visit=<code>` = open a friend's link) and
  `scripts/v3/main3.gd:1102-1103` (`--visit=N` = the father's story visit; `clampi(int(code), 1, 3)` = 1).
  The web port mirrors both.
- What goes wrong: testing a friend link with `--visit=<code>` also forces the father's first visit.
- Fix: rename one (for example `--friend-link=`).

### L9. The visitor code is a lasting per-install id that the server sees
- CONFIRMED in code, PLAUSIBLE as a store-form issue. `visits.gd:167-169` (kept through a wipe), `:503`
  (sent with every visit); `schema.sql:11-16` (stored two days with the dhaba code).
- What goes wrong: the design and README say "no device ids"; a random id that stays with the install and is sent
  to a server is usually what the Play data-safety form calls "Device or other IDs".
- Fix: declare it on the form, or make the visitor code change daily (the once-per-day rule still works).

### L10. Web: the "page is closing" save runs only once per page life
- CONFIRMED. `web/src/gd/engine.js:162-170` (`closed = true`, never reset).
- What goes wrong: if the browser keeps the page alive after a first "closing" signal (a cancelled close, or the
  page coming back from the back/forward cache), a later close does not send the close notice. The save on
  "tab hidden" (`engine.js:142-146`) still runs, so real loss is unlikely.
- Fix: reset `closed` on `pageshow`.

### L11. After a visit the time of day jumps back
- CONFIRMED, cosmetic. `scripts/v3/world/day_night.gd` writes `Game.day_phase` every frame during the visit;
  `game.gd:6265-6268` restores the phase saved at the door.
- What goes wrong: come home after a few minutes and the sky is back where it was when you left.
- Fix: carry the current `day_phase` over in `_visit_restore()`, or leave as is.

---

## Checked and found sound

- Friend visits, the player's save: `save_game()` refuses while visiting (`game.gd:6694`), `spend` / `spend_sikke`
  refuse (`:2561`, `:2614`), the home save is written at the door and kept in memory, tips are banked straight into
  the home save, a kill mid-visit reopens the player's own dhaba, purchases arriving mid-visit are held
  (`iap.gd`, `_held_updates`), analytics are muted. Build timers get the visit time once (no double count).
- Codes and secret: made with the system's secure random source on both sides (`Crypto.generate_random_bytes`;
  web: `crypto.getRandomValues`, `web/src/gd/platform.js:415-420`). 80-bit codes cannot be guessed. The secret is
  only in the save and in the two owner calls; the server keeps only its hash.
- Replayed taps / faked visits: the server caps taps at 5 and counts one visit per visitor code per dhaba per day;
  a faker can invent visitor codes, but the host's gain is capped by the game at 5 tips a day (as the design says).
- A friend's summary is never trusted by the game: `clean_summary` clamps everything, and the friend's dhaba is
  loaded through the same limits as a save (`_apply_save`). The visitor's tips use the visitor's own rate.
- The SQL in worker.js (upsert with numbered parameters, insert-or-ignore then count) reads correctly. CORS is
  open (`*`), which is right for a public, cookie-less API and is needed by the web version.
- Timeouts / no network / junk answers: 5 s timeout both sides, a non-JSON 200 = no answer, at most 4 calls at
  once, nothing waits on the network.
- Growth: old saves without a stage stay on the dhaba; a renovated or moved save is forced to the dhaba stage; a
  build that does not fit its stage is dropped and refunded; builds advance by time away at launch and on resume.
- Day/night: the 1 Dec change is numbers only and the web copy is identical. Logic unchanged; no fault found.
- Web hidden-page fix (3877f7e): both guards are correct; the first real size triggers a normal re-layout.
- Android size change (b463b3d): every use of the excluded narrator files is behind `ResourceLoader.exists`
  with a fallback, and Rani's six busts cover all six poses used (`munshi_bust.gd:33, 510-519`,
  `narrator_face.gd:19-24`). Not measured in a real export and Rani not compared on a screen (as the commit says).
- Parity of numbers: no constant differs in any of the paired files; integer divisions (`fmt`, task targets) use
  `idiv` on the web; the random generator (PCG32) and `hash()` are re-implemented to match.

## Known gaps already written down by the project (not counted as findings)

- No way to open a friend's link on a phone yet (only the debug flag); Android share sheet not built.
- The web reads a friend link only as `?d=<code>` / `#d=<code>` in its own page address, while the game shares
  `link_base + code`; the phone's link reader (`_code_of`) cuts everything after `?`. So no single link form works
  for both the phone game and the web page (`visits.gd:778-785`, `visits_platform.js:64-82`,
  `web/docs/PORT_NOTES.md` "nothing here builds a ?d= link"). Worth deciding before the feature is switched on.
- worker.js never deployed; the Godot game's visit screens never seen on a real screen.
- The design note's server table says "Read visits ... returns the visits since the last read"; the code returns a
  running total (the game does the subtraction). Harmless, the note is just out of date.

## What I read

Read in full:
- `server/visits/worker.js`, `schema.sql`, `wrangler.toml.example`, `README.md`, `public/d/index.html`
- `tools/visits/local_server.py`
- `scripts/v3/core/visits.gd`, `visits_http.gd`, `visits_platform.gd`
- `web/src/game/v3/core/visits_http.js`, `visits_platform.js`
- `scripts/v3/ui/visit_hud.gd` (code, comments stripped)
- `scripts/v3/world/day_night.gd` (first ~215 code lines)
- `game.gd`: visit mode (6100-6345), `_process` / notifications (806-893), `_reset_state`, save / load /
  `_apply_save` (6660-7052), `_ready`, build jobs (5296-5560), reward rate, offline grant
- `web/src/gd/engine.js` (sizing, frame, page lifecycle), `viewport.js` `_set_window_size`
- Commits 3877f7e, b463b3d, 6203201 (diffs)

Skimmed / checked by search or script:
- `web/src/game/v3/core/visits.js` (helpers read; the rest compared by function and constant lists, not line by line)
- `web/src/game/autoload/game.js` (save writing, selected lines), `iap.gd` / `analytics.gd` visit changes,
  `sim.gd` help and friend-guest parts, `main3.gd` visit hooks, `munshi_bust.gd`, `narrator_face.gd`
- `docs/visits/design.md` (status, cheating, server, privacy, safety sections), `web/docs/PORT_NOTES.md` (visits)
- All 150 gd/js pairs by script: constants and function names only

Skipped (not read):
- `visit_card.gd`, `neighbours_popup.gd`, `ui_root.gd` visit parts, `settings_popup.gd` (beyond the share line)
- `night_glow.gd`, `fairy_lights.gd`, `gfx_quality.gd`; the web copies of day/night
- `docs/growth/plan.md`, `construction_site.gd`, the growth scene code (`layout3.gd`), the tutorial on the cart
- Line-by-line parity of economy, orders/customers, upgrades, tutorial, story, daily special, offline (only
  constants, function lists and a few spot checks); `traffic`, `waiter`, `traveller`, `station_node` not compared
- `tools/visits/api_check.py` and the visits test files; `web/tests/*`
- Whether Godot 4.7's `hash(String)` matches the web's (decides whether phone and web pick the same daily special
  on the same day; saves are not shared between them, so low stakes)
- Hindi text (frozen, by instruction)
