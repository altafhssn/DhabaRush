# Port notes: runtime facts the game-file ports must respect

Collected from the runtime layer reports (23 Nov 2026). Read with PORTING.md.

## Loading and resources (platform layer: gd/resources.js)

- Game modules register themselves by path: `register_script('res://scripts/v3/world/sim.gd', Sim, 'Sim')`
  (pass `''` as the global name for a file without `class_name`). `load('res://x.gd')` then returns the
  class, and `ResourceLoader.exists()` works on it. `game/registry.js` does all the registrations.
- Everything in `web/assets/manifest.json` marked `boot` is loaded before the game starts, so `load()` is
  synchronous for it. Every model is a boot file (all six Rani poses too: `munshi_bust` builds them together
  and calls `find_child` at once). Lazy entries (`boot: false`: promo pictures, the icon, all audio) return
  an object that fills in when the file arrives; `await ResourceLoader.when_ready(path)` waits for one.
- A path missing from the manifest does not exist (`textures/story/simran_avatar.png` is missing on purpose:
  the game draws an avatar instead). Ids the game asks for with no glb (`tractor`, `prop_kadai_4`) get the
  pink fallback box, as in Godot.
- `OS.get_cmdline_args()` is `[]`; user flags come from `?args=--a,--b=1` via `OS.get_cmdline_user_args()`.
- `linear_to_db` / `db_to_linear` live in `gd/audio.js`; `load`, `preload`, `ResourceLoader` and the `ERR_*`
  codes in `gd/resources.js` (all re-exported by `gd/index.js`).

## Nodes

- Every node gets `NOTIFICATION_TRANSLATION_CHANGED` each time it enters the tree, just before `_ready`
  (unless auto-translate is disabled), and again when its `auto_translate_mode` changes, as in Godot 4.7.
  Port `_notification` handlers as they are; they already cope with this in Godot.

## Models (3D layer + asset packer)

- Packed glbs keep every node name, order and transform. Each quantised mesh is drawn by an internal child
  that is not a Godot node: game code sees the named node (`head`, `arm_l`, `tv_screen` ...) as the
  MeshInstance3D, exactly as in Godot.

## Friend visits (docs/visits, step 1; added 29 Nov 2026)

- Module `visits` (`game/v3/core/visits.js`) is the .gd line for line. What is web-only lives in two files:
  `visits_http.js` (the transport: one `fetch()` per call, 5 s timeout through AbortController, no redirects,
  status 0 for every failure and for a 200 that is not a JSON object) and `visits_platform.js` (sharing and the
  page link).
- Config: `[visits] server_url` / `link_base` come from the packed copy of `config/monetization.cfg`
  (`web/assets/data/config/monetization.cfg`, read by `MonetizationConfig` as in Godot). Empty `server_url` = the
  feature is off: no button, no card, no network call. Re-run `tools/web/pack_assets.py` after changing the cfg
  or the economy's `visits` block, or the web build keeps the old values.
- Debug flags (only with `?debug=1`): `?debug=1&args=--visits-server=http://127.0.0.1:8787,--visit=<code>,--friend-guests=3`.
- A friend's link on the web is the page address with `?d=<code>` (or `#d=<code>`): `main.js` reads it once at
  start-up (`VisitsPlatform.page_link()`) and hands it to `Game.visit_set_pending_link()`; UiRoot shows the card
  when free play is on and the screen is free. The address is left as it is, so a reload shows the card again.
- Sharing: `navigator.share({text})` where the browser has it (no toast: the sheet is the answer), else the
  clipboard and the "Link copied" toast as in Godot. A refused share sheet falls back to the copy.
- The link that is shared is `link_base + code` (or `dhabarush://d/<code>` when `link_base` is empty), exactly as
  in Godot; nothing here builds a `?d=` link to the web page itself.
- The server must allow cross-origin calls from the page (`server/visits/worker.js` and
  `tools/visits/local_server.py` both send `Access-Control-Allow-Origin: *`).
- Tests: the last section of `web/tests/platform_test.js` (module rules on an in-memory server, the transport on
  a fake `fetch`, sharing, the page link, the card and the SHOW MY DHABA button on the real UiKit).

## Friend visits, step 2: walking into a friend's dhaba (added 29 Nov 2026)

- Mirrored line for line: `game.js` (the "visit mode" block, `_save_dict` / `_write_save` / `_apply_save`, the guards),
  `analytics.js` (`set_muted`), `iap.js` (deliveries held back during a visit), `visits.js` (quiet while
  `game.visiting()`, `end_card`), `visit_card.js` (the button is VISIT), `visit_hud.js` (new), `ui_root.js`
  (`visit_mode`, `_enter_visit_mode`), `main3.js` (`visit_changed` reloads the scene like `promoted`; no Director,
  MunshiNotes or FatherVisits in a friend's dhaba).
- Nothing web-only was needed: the swap happens inside Game, the save is the same `user://save3.json` in
  localStorage (never written while visiting, except the banked Namaste tip into the player's own dictionary), and
  the scene reload is the one a promotion already uses.
- A page reload during a visit is the web's "the app was killed": the page starts from the save in localStorage,
  which is the player's own dhaba. If the page address still carries `?d=<code>`, the card shows again.
- Tests: the friend-visits section of `web/tests/platform_test.js` also loads the real `game.js`, `analytics.js`
  and `iap.js` (StationNode / Traveller / Ads stand-ins, no scene) and walks in and out of a friend's dhaba. The
  scene reload, UiRoot's visit mode and Main3's part are NOT covered by any jsc test: check them in a browser.

## Friend visits, step 3: helping taps and neighbours (added 29 Nov 2026)

- Mirrored line for line: `galla_node.js`, `station_node.js`, `waiter.js` (`help_ready` / `help_now`, the waiter's
  `help_boost`), `sim.js` (`help_targets`, `help`), `visits.js` (the two "step 3" blocks, the new saved fields, `sync`
  flushing the queue first, `taps` in the `/v1/visits` answer, `take_announce_id`), `game.js` (`visit_started` before
  the save at the door, `visit_left` on the way home, four new delegates), `munshi_notes.js` and `script_lines.js`
  (`friend_helped`), `visit_hud.js` (re-ported from scratch: no NAMASTE button, hand buttons, the taps counter),
  `neighbours_popup.js` (new), `ui_root.js` (`neighbours_popup`, `open_neighbours`), `settings_popup.js` (NEIGHBOURS).
- Nothing web-only was needed. The mid-file constants (`HELP_MIN_LEFT`, `HELP_BOOST`) sit with the other constants at
  the top of each file, as elsewhere in the port, with a `static` of the same name where the `.gd` declares them.
- The economy's `visits` block gained `help_taps`, `help_minutes`, `help_min`, `neighbours_max`: the web build reads
  the packed copy, so `tools/web/pack_assets.py` was re-run (the manifest version changed with it).
- Server protocol: `POST /v1/visit` also carries `taps` (0 to 5) and `POST /v1/visits` answers `{total, taps}`. A walk-in
  visit is no longer counted at once: it is queued in the save (`unsent`) and posted on the way home and at every
  later sync until the server answers.
- Tests: the friend-visits section of `web/tests/platform_test.js` (module rules for the queue, the neighbours and the
  host's "friend_helped" line; the rewritten HUD on a stand-in Sim and `Fx.screen_point`; the neighbours list; the
  NEIGHBOURS button; five helping taps through the real `game.js`). `web/tests/run_3d_test.sh` now also copies
  `web/src/game`, and the last section of `3d_test.js` ("help") loads the real `galla_node.js`, `station_node.js`,
  `waiter.js` and `sim.js` without booting any autoload: `help_ready()` / `help_now()` and `Sim.help()` /
  `help_targets()` on objects whose state is set by hand.
- NOT covered by any jsc test (check in a browser): a help actually finishing a payment or a dish on the next frame,
  the waiter walking three times as fast and the boost ending with the trip, the hand buttons over the real camera,
  UiRoot's part (Settings closing before the list opens, back closing the list), and Rani's chip in MunshiNotes.
