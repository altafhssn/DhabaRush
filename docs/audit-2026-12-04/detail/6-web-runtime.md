# Audit 6: the web version's own engine, loading and performance

Project: the project folder at commit 4af24b3. Read-only audit; nothing in the project was changed. No server or browser was started, so every performance finding is from reading the code (and two small scratch scripts run in JavaScriptCore), not from measuring on a phone.

CONFIRMED = the code path was traced end to end, or reproduced in a scratch script.
PLAUSIBLE = the mechanism is in the code, but whether or how badly it bites depends on a real browser, phone or web host that was not available here.

## Test results (run here, output written only to the scratch folder)

| test | result | baseline |
|---|---|---|
| web/tests/core_test.js | 136/139, 3 known differences | same |
| web/tests/platform_test.js | 626/626 | same |
| web/tests/ui_test.js | 1559/1559 (932 text-width checks skipped, no canvas in jsc) | same |
| web/tests/run_3d_test.sh | 428/428 | (not in the given baseline) |

`git status` was clean after the runs.

Scratch script (scratch folder, not kept)/leak_test.js (mine, outside the project) printed:

```
tweens+timers created: 2000, still held by the id table after they finished: 2000; live tweens in tree: 0, timers: 0
await order: after-iteration(sync) -> continuation
```

## Counts

HIGH 3, MEDIUM 10, LOW 10.

---

## HIGH

### H1. Anyone can switch on the developer cheats from the address bar, and a link can wipe a player's save  (CONFIRMED)
- Where: web/src/gd/platform.js:287-290 (`is_debug_build()` is just `?debug=1`), platform.js:318-324 (`?args=`), web/src/game/v3/main3.js:1064-1077 (`--fresh` calls `Game.wipe_save()`), web/src/game/autoload/game.js:8232-8235 (deletes the save file), web/src/game/v3/core/visits.js:140-143 (`--visits-server=`), web/src/game/v3/monetization/store_backend_stub.js:67 (debug = every purchase succeeds).
- What the player notices: a player who opens a link such as `.../index.html?debug=1&args=--fresh` loses their whole dhaba at once; any player can also add `&args=--money=...,--speed=...,--buy=...` to give themselves money or free purchases.
- Situation: the game is public; someone posts or sends a link with those extra words on the end. There is no build-time switch: the "debug build" check on the web is only the URL.
- Evidence: `is_debug_build() { if (this._debug === null) this._debug = qflag('debug') === true; ... }`; main3 `if (arg === '--fresh') { if (first) { Game.wipe_save(); } }`. About 60 flags are reachable (--money, --speed, --buy, --skip-tutorial, --renovate, --event, --away, --date, --friend-guests, --visits-server ...). `--visits-server=URL` also turns the friend-visit feature on and points its network calls (including the player's dhaba code and secret) at any server named in the link.
- Fix: make debug a build-time constant for the public build (for example a `DEBUG = false` written by the packer, or allow `?debug=1` only on localhost / 127.0.0.1), and ignore `?args=` entirely when it is off. At the very least remove `--fresh` and `--visits-server` from what a URL can do.

### H2. Memory only grows: every finished animation, timer, tap event and saved file stays in memory for the whole session  (mechanism CONFIRMED by scratch test; size of the effect on a phone PLAUSIBLE)
- Where: web/src/gd/object.js:27 (`_by_id` Map), :231 (every object is added in its constructor), :251 (removed only by `free()`), :351 (`duplicate()` adds too).
- What the player notices: after a long session (the game is an idle game, people leave it open) the page gets slower, stutters, and on phones the browser can reload the tab ("this page was reloaded because of a problem").
- Situation: just playing. Tweens, their steps, `create_timer` timers, input events (one per finger or mouse move), FileAccess objects (every save), ray-pick query objects (every tap), text lines and styleboxes are all `GObject`s that are never `free()`d (in Godot they are reference-counted and vanish on their own). Each one stays in the table, and each one keeps alive whatever it points to: a tween keeps its target node (already freed travellers, pop-ups) and the callbacks' captured variables.
- Evidence: scratch run above: 1000 tweens + 1000 timers created and finished, 2000 of 2000 still reachable through `instance_from_id`. The game has 101 `create_tween()` call sites and 33 `create_timer()` call sites. `instance_from_id` is used in only one game file (v3/ui/ui_icon.js:183, :1255).
- Fix: do not hold strong references. Either register an object in `_by_id` only when `get_instance_id()` is first asked for, or store `WeakRef`s (available everywhere import maps are), or register only Nodes (which are freed explicitly).

### H3. After an update, players can get a mix of old and new game files  (mechanism CONFIRMED; depends on the web host's cache settings, so the outcome is PLAUSIBLE)
- Where: web/index.html:56 (import map with plain paths), :94 (`src/main.js`), every `import ... from './x.js'` in the 157 files of web/src, web/src/gd/resources.js:2302-2305 (manifest fetched with a plain URL), :1814 and :1876-1892 (asset URLs used as written), web/assets/manifest.json (`"version": "7c04ed5-a604963186"` is stored but never put into any URL). tools/web/serve.py:22 sends `Cache-Control: no-store`, so this can never show up in local testing.
- What the player notices: after you publish a new version, some returning players see a frozen loading bar, a broken screen, or old prices with new code, until they clear their browser data.
- Situation: a normal static host (GitHub Pages, itch.io, Netlify defaults) lets browsers reuse files for minutes to days. The page then loads, say, a new `main.js` with an old `game.js`, or new code with the old `economy_v3.json` (that file changed between 7c04ed5 and HEAD while keeping the same URL).
- Fix: have the packer stamp one version into everything: either copy the build into a versioned folder (`/v/7c04ed5/...`) referenced from a tiny `index.html` that is served with `no-cache`, or bundle the JS into one hashed file and append `?v=<manifest version>` to every asset URL in `resolve_url()`. Fetch `manifest.json` with `cache: 'no-cache'`.

---

## MEDIUM

### M1. The whole 2D interface is redrawn from scratch every frame  (mechanism CONFIRMED; cost on phones PLAUSIBLE)
- Where: web/src/gd/canvas_render.js:109-160 (clear + full tree walk + sort + draw each frame), :476-490 (panel shadows drawn with `ctx.shadowBlur` every frame), engine.js:119.
- What the player notices: lower frame rate and a warmer phone / faster battery drain, also when nothing on screen is changing.
- Situation: every frame, on a full-screen second canvas at up to 2x pixel density, all HUD text, panels and soft shadows are drawn again; new arrays, Maps and sort keys are built each time. Canvas blur shadows are one of the slowest things in mobile browsers.
- Fix: skip `render_canvas` when no item called `queue_redraw` and no transform/visibility changed (a dirty flag set in canvas_item.js); cache each stylebox shadow into a small offscreen bitmap; reuse the `layers` / `roots` arrays.

### M2. The narrator's 3D portrait is copied from the graphics card to the processor every frame  (CONFIRMED mechanism)
- Where: web/src/gd/subviewport.js:181-211 (`_readback`), web/src/game/v3/tutorial/munshi_bust.js:55 (748 x 517), :278 (UPDATE_ALWAYS in HIGH).
- What the player notices: stutter while Rani / Munshi-ji is talking, exactly in the tutorial where first impressions are made.
- Situation: in HIGH graphics, while the bust is on screen, each frame allocates a new 1.5 MB byte array plus a new 1.5 MB ImageData, loops over 387,000 pixels in JavaScript, and uploads the result to a 2D canvas. That is about 3 MB of throw-away memory per frame.
- Evidence: `const buf = new Uint8Array(n); renderer.readRenderTargetPixelsAsync(...)` then `const img = new ImageData(w, h)` and a per-pixel loop. (`this._buf` is only reused on the sync path.)
- Fix: avoid the readback: draw the WebGL canvas region straight onto the UI canvas with `ctx.drawImage(gl_canvas, ...)` right after rendering the bust, or render the bust as a quad in the main WebGL pass. If readback stays: reuse two buffers and one ImageData, and render with premultiplied alpha off so the per-pixel loop is not needed.

### M3. A file that fails to download does not stop the game from starting broken; a stalled download hangs the loading bar forever  (CONFIRMED in code)
- Where: web/src/main.js:30 (`if (res.failed.length) console.warn(...)` then starts anyway), web/src/gd/resources.js:1895-1898, :2302-2313 (no manifest -> falls back to `discover_repo`, which is a developer-only path that lists folders through the dev server), :1822-1826 (`fetch` with no timeout), :1832-1843 (retries only when the fetch rejects).
- What the player notices: (a) on a flaky phone network the game opens with a missing building, missing prices or no font, and can then save in that state; (b) if the connection stalls instead of dropping, the bar stops and never shows "Try again"; (c) if `manifest.json` itself fails, the bar sits at 0% for many seconds and the game then starts with nothing loaded.
- Fix: in main.js, if any boot file failed, show the existing error screen ("A game file did not download...") instead of starting. Remove the `discover_repo` fallback from the public build (throw instead). Add a per-request timeout (AbortController, about 20 s) so stalls become retries.

### M4. Two tabs of the game overwrite each other's save  (CONFIRMED in code)
- Where: web/src/gd/resources.js:561-607 (each tab keeps its own in-memory copy `_ufiles`, read once, written back whole), engine.js:142-146 and :160-168 (every tab saves when hidden/closed). No `storage` event listener anywhere in web/src.
- What the player notices: progress made in one tab disappears.
- Situation: the player opens the game a second time (a second tab, or the link from a friend opens a new tab while the old one is still open), plays there, then the old tab saves on blur/hide/close with its older state. The last writer wins, silently.
- Fix: write a small "session id + counter" key; on `storage` events or on resume, if another tab has written a newer save, show "The game is open in another tab" and stop saving here (or reload).

### M5. The save can vanish with no warning to the player (browser storage rules)  (PLAUSIBLE; code facts CONFIRMED)
- Where: web/src/gd/platform.js:60-88 (localStorage with a silent in-memory fallback; a failed write only logs to the console), :285 (`is_userfs_persistent()` exists but no game file calls it), web/index.html:77 ("Your dhaba is saved on this device").
- What the player notices: they come back and the dhaba is gone, or it was never saved at all.
- Situations: (1) iPhone Safari deletes a site's localStorage after 7 days without a visit (unless added to the home screen) - an idle game is exactly the kind people return to after a week; (2) private windows or blocked storage: the game runs from memory only and still says it is saved; (3) storage full: writes fail, only a console line.
- Fix: call `navigator.storage.persist()` after the first tap; when `Storage.persistent()` is false or a write fails, show a visible notice once; longer term offer an export / import code or a server-side save.

### M6. A lost finger-lift leaves every button dead until the page is reloaded  (mechanism CONFIRMED by reading; how often browsers lose the lift is PLAUSIBLE)
- Where: web/src/gd/input.js:651 (`_touch_ids`), :691-696 (a new touch takes the lowest free index), :314-316 (only the touch stored in `mouse_from_touch_index` becomes a "click"), engine.js:141-158 (blur / hidden do not reset input state).
- What the player notices: taps stop working (buttons and the world), or the camera behaves as if two fingers were down.
- Situation: a touch starts, then the browser never delivers its `pointerup`/`pointercancel` (system gesture, share sheet or dialog opening mid-touch, tab switch during a touch). The stale entry stays in `_touch_ids`, `input_state.touches` and `mouse_from_touch_index`; every later touch gets index 1+, is never turned into a mouse click, and world_input.js:200/292 ignores non-zero indexes.
- Fix: on `visibilitychange` (hidden), `blur` and `pointercancel` on window, synthesise a cancelled release for every entry in `_touch_ids` and clear `button_mask`.

### M7. On iPhones / iPads older than iOS 16.4 the game sits on the splash at 0% forever  (PLAUSIBLE; not run on such a device)
- Where: web/index.html:55-57 (import map, needed for `import ... from 'three'`), :86-88 (the error hook only reacts to events whose target is a SCRIPT element), :94 (the script's `onerror` fires only for download failures), web/src/main.js:17 (top-level `await`).
- What the player notices: orange splash, bar at 0%, nothing else, no message.
- Situation: Safari before 16.4 has no import maps (iPhone 6s/7/SE1 are stuck on iOS 15). The bare `'three'` import fails as a resolution error, which is reported on `window`, not on the script element, so `dhabaBootFailed` is never called. Same silent result for any syntax error in a module.
- Fix: in the inline script also handle `window` error events before `__dhaba` is set (`if (!window.__dhaba) dhabaBootFailed('This browser is too old...')`), plus a 15-20 s watchdog; or bundle the JS so no import map is needed.

### M8. Graphics settings do less on the web than the game thinks  (CONFIRMED in code; visible effect PLAUSIBLE)
- Where: web/src/gd/engine.js:41 (`create_renderer(gl_canvas, { msaa: 1 })`, fixed at start), render3d.js:461 (`antialias: msaa > 0`), engine.js:30 and :81 (pixel ratio capped at 2), engine.js:107-109 with platform.js:154 (`max_fps` 0 = no cap), web/src/game/v3/core/gfx_quality.js:159-177 (AUTO needs RAM size or GPU name), platform.js:343-348 (`deviceMemory` exists only in Chrome).
- What the player notices: cheap or old phones run hot and choppy even on LOW; fast-screen Android phones drain the battery.
- Situations: (1) LOW is meant to switch smoothing (MSAA) off, but the web canvas keeps it for the whole session because it is chosen once when the page opens; (2) AUTO can never choose LOW on any iPhone or in Firefox (no RAM figure, GPU name hidden), so an old iPhone gets HIGH with shadows; (3) HIGH has no frame cap, so a 120 Hz phone draws 120 frames a second; (4) 2x pixel density + smoothing + a second full-screen canvas is a lot of pixels for a low-end phone.
- Fix: read the saved graphics choice before creating the renderer and pass `antialias: false` for LOW; on the web let AUTO fall back to a short frame-time measurement in the first seconds; cap at 60 by default; use a pixel-ratio cap of 1.5 in LOW.

### M9. A lot of short-lived objects are created every frame  (mechanism CONFIRMED; stutter PLAUSIBLE)
- Where: web/src/gd/node3d.js:117-149, :171-187 (every read of `position`, `rotation`, `scale`, `basis`, `global_transform` builds new objects), render3d.js:306-357 (`_fit_shadow` builds about 40 vectors/matrices per frame), node.js:157-169 (`get_children()` / `get_child(i)` / `get_child_count()` copy the child list on every call), node.js:514 and :527 (timer and tween lists copied each frame), canvas_render.js:120-150, engine.js:77 (a string built per frame for the size check).
- What the player notices: small regular hitches (garbage-collection pauses), worse with many travellers and vehicles on screen.
- Fix: the cheap wins: cache the shadow fit when camera and sun have not moved; make `get_child_count()` / `get_child(i)` not copy when there are no internal children; compare numbers instead of building `key` in `_resize`. The getters are part of the Godot-like design; leave them unless profiling on a phone points at them.

### M10. Download size is bigger than the size sheet says, and it comes as about 350 separate requests  (CONFIRMED numbers)
- Where: web/assets/SIZES.md "Against the 20 MB budget" (code line is an estimate of 1,500,000 B), web/src (measured here: 157 files, 3,870,085 B, not minified, not bundled), web/assets/manifest.json (139 boot files, 9,739,244 B).
- What the player notices: a slower first load on mobile data than planned.
- Facts: real total = assets 12.89 MB + three.js 0.98 MB + game code 3.87 MB = about 17.7 MB raw (still under 20 MB, headroom about 2.3 MB, not the 4.6 MB in SIZES.md). The six `rani_*.glb` files (2.4 MB raw, about 1.5 MB compressed) are all in the boot set although only one pose shows at a time. The compressed figures in SIZES.md assume the host compresses `.glb`; several static hosts do not compress that file type, in which case the boot download is 9.7 MB, not 3.7 MB. web/tests (624 KB) should not be deployed.
- Fix: measure the code in pack_assets.py instead of estimating; bundle + minify the JS for the public build (also solves H3 and most of M7); mark five of the six Rani poses lazy; check the chosen host compresses `.glb`, or pre-compress.

---

## LOW

### L1. Code after an `await` runs one step later than in Godot  (CONFIRMED by scratch test)
- Where: web/src/gd/object.js:208-221 (`Signal.wait()` resolves a Promise).
- What the player notices: usually nothing; at worst a one-frame flicker or a rare error line when a script continues after its node was already removed.
- Situation: in Godot `await signal` continues inside the `emit`. Here the continuation runs after the whole frame (process, timers, tweens, the delete queue and the drawing) has finished. Scratch output: `after-iteration(sync) -> continuation`.
- Fix: none needed in general; if a specific flicker shows up, resolve waiters through a queue that `SceneTree.iteration` drains right after each emit site (timers, tweens).

### L2. After 50 internal errors in one session the game stops and shows the goodbye screen  (CONFIRMED)
- Where: web/src/gd/engine.js:122-126, :66-72, web/index.html:74-78.
- What the player notices: the game suddenly shows "See you soon, Bhaiya! Your dhaba is saved on this device." although they did not quit.
- Situation: the error counter is for the whole session and never resets; `quit(1)` uses the same screen as a normal quit.
- Fix: count consecutive failing frames only (reset on a good frame) and show the error screen for a non-zero quit code.

### L3. Leaving the page and coming back with the browser's Back button skips later close handling  (CONFIRMED in code)
- Where: web/src/gd/engine.js:160-168 (`closed` is set once and never cleared; no `pageshow` handler).
- What the player notices: normally nothing, because hiding the tab also saves; the "session end" analytics event is lost for the rest of the session.
- Fix: reset `closed` on `pageshow` (when `event.persisted`), and drop the `beforeunload` listener (it also blocks the fast back/forward cache in some browsers).

### L4. Losing the graphics context is left entirely to three.js and is untested  (PLAUSIBLE)
- Where: no `webglcontextlost` / `webglcontextrestored` handling in web/src (searched); engine.js:41-42.
- What the player notices: possibly a black or frozen 3D view after returning to the tab on iOS, with the 2D buttons still drawn on top.
- Fix: listen for both events on `#gl`; on restore force `_resize(true)` and mark SubViewports for one redraw; on loss that does not restore within a few seconds show "Try again".

### L5. Sound hardware stays active while the tab is hidden  (CONFIRMED in code; battery effect PLAUSIBLE)
- Where: web/src/gd/audio.js:48-66 (resume only; no `suspend()` anywhere), web/src/game/v3/main3.js:726-741 (hidden = master volume set to silent, music keeps running).
- Fix: `ctx.suspend()` on hidden, `resume()` on visible (the unlock code already handles resume).

### L6. No WebGL 2 = a raw technical message  (PLAUSIBLE)
- Where: web/src/main.js:10-15 (`fail` prints `err.message`), three.js r187 needs WebGL 2.
- What the player notices: "The dhaba couldn't open" followed by an English engine message and a "Try again" button that cannot help.
- Fix: catch the renderer error and show a plain "This phone's browser cannot run the game" text without the retry button.

### L7. Friend-visit replies are read whole before the size limit is checked  (CONFIRMED)
- Where: web/src/game/v3/core/visits_http.js (`res.text().then(...)` and only then `text.length > MAX_BODY`).
- Note: the rest of that file is careful (timeout, `credentials: 'omit'`, `redirect: 'error'`, JSON only). The feature is off while `server_url` is empty; see H1 for the URL flag that can turn it on. The `d=` link value only reaches `Visits._code_of` and is drawn on a canvas, never placed into HTML. No `eval`, `new Function` or `innerHTML` was found in web/src or index.html.
- Fix: check the `Content-Length` header first, or read through a stream with a byte cap.

### L8. All sounds are fully decoded into memory  (CONFIRMED numbers from the manifest)
- About 37 MB of decoded audio once everything is loaded (music_loop alone 26 MB). Acceptable; worth knowing for low-memory phones. Fix only if memory becomes a problem: play the music through an `<audio>` element.

### L9. Code-built shapes are never released from graphics memory  (PLAUSIBLE)
- Where: web/src/gd/mesh.js:860-865 (`MeshInstance3D._on_free` drops the link but never disposes geometry), material.js (materials disposed only when their kind changes).
- Situation: only matters for shapes made fresh each time (web/src/game/world/models.js:54, :203, :225, sim.js:4396, :4824). Travellers, vehicles and props share their geometry, so the steady-state leak is small.
- Fix: count users on Mesh / Material and dispose when the last user is freed.

### L10. Save keys are shared with any other page on the same web address  (PLAUSIBLE)
- Where: web/src/gd/platform.js:408-414 (prefix `dhaba_rush:` only).
- Situation: on a shared address (for example `name.github.io/other-project`) another page of the same site can read or clear the save; two copies of the game in different folders of one site share one save.
- Fix: host on its own (sub)domain, or add the folder path to the prefix.

---

## Gaps in the tests

No test at all for:
- engine.js (frame loop, frame cap, resize, hidden/shown, blur/focus, close, the 50-error stop) - needs a DOM.
- Browser input: `push_browser_event` / `attach_input` (pointer ids, pointercancel, multi-touch index assignment, wheel, keys). ui_test.js injects already-built Godot events only.
- canvas_render.js drawing (the jsc UI test checks layout and input, not pixels; ui_test.html exists but is manual).
- subviewport.js (render targets, readback).
- Signals beyond the basics: one-shot, deferred, connect/disconnect during emit, `wait()` ordering, emit on a freed owner.
- Node lifetime: `queue_free` during iteration, free during `_process`, access after free, `is_instance_valid`, `instance_from_id` (and therefore the H2 leak).
- SceneTree timers (`create_timer`), tween loops (`set_loops`), tweens under pause.
- Storage failure paths: quota exceeded, private mode / memory fallback, `Storage.persistent()`, two tabs, corrupted stored value.
- Loader failure paths: retry, a boot file failing, a missing manifest, stalled fetch.
- Audio in a real browser: unlock on gesture, decode failure, hidden tab (the jsc test uses a fake context).
- WebGL context loss / restore.
- The URL debug switch as a security matter (the tests use `_set_query` to turn debug on, nothing checks it is off in a public build).

Covered well: maths / RNG / formatting vs Godot, UI layout and GUI input dispatch vs Godot, 3D transforms, camera, glTF import, platform singletons, ConfigFile/FileAccess, friend visits.

---

## What was read

Read in full: web/index.html, web/src/main.js, tools/web/serve.py, web/src/gd/engine.js, object.js, node.js, tween.js, node3d.js, web/assets/SIZES.md (top half), headers of all four test files, web/tests/run_3d_test.sh.

Read in the parts that matter (not every line): web/src/gd/render3d.js (lights, shadows, renderer, render entry), input.js (queue, touch emulation, browser events), audio.js (context, unlock, decode, voices), platform.js (query, storage, OS, device, engine stats), resources.js (user files, FileAccess open, fetch/retry, entry loading, preload_all), canvas_render.js (frame entry, style drawing), subviewport.js (render + readback), viewport.js (sizing), mesh.js (MeshInstance3D), material.js (texture variants, users), gltf_models.js (first 120 lines), label3d.js (texture rebuild); game side only where the runtime hands over: main3.js (notifications, app audio, debug flags), autoload/game.js (notifications, debug args, save/load entry, wipe_save), core/gfx_quality.js, core/visits.js (setup), core/visits_platform.js, core/visits_http.js, tutorial/munshi_bust.js (viewport settings).

Skimmed by search only: the rest of web/src/gd (canvas_item.js, canvas_control.js, canvas_containers.js, canvas_widgets.js, canvas_style.js, text.js, picking.js, texture*.js, transform.js, math.js, color.js, curve3d.js, builtins.js), web/assets/manifest.json (by script), tools/web/pack_assets.py (version stamping only), web/src/game for mesh/material creation, signal connections and feature use.

Skipped: web/lib (three.js itself), web/docs, tools/web/check_port.py / gen_registry.py / lint_port.py, the bulk of the 79,000 lines in web/src/game (another checker covers game logic), all Hindi text, the browser-only test pages (ui_test.html, *_demo.html). Nothing was measured in a real browser or on a phone: draw-call counts, frame times and real memory growth are not known from this audit.
