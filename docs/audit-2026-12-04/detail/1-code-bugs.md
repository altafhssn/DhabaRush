# Dhaba Rush code bug audit (commit 4af24b3, 4 Dec 2026)

Read-only audit. Nothing in the project was changed, Godot was not run, no outside service was contacted, Hindi text was not looked at.

**How to read the labels.** CONFIRMED = the path was followed through the code and its callers. It does NOT mean it was seen on a phone; nothing was run. PLAUSIBLE = likely from the code, not fully followed or depends on phone/store behaviour.

**How the work was done.** The save, load, away-earnings and money code in `scripts/autoload/game.gd` was read by the lead auditor. Three helper passes read the world simulation, the UI + tutorial, and main3 + core systems + ads/store. The lead re-opened the code for H1, H2, M1, M2, M3, M4 and L3; the other LOW items rest on the helper's reading only (marked "helper only").

**Counts:** HIGH 2, MEDIUM 4, LOW 12.

**Overall picture.** No way was found to get money twice, lose a purchase, or get customers / waiters / the tutorial stuck for good. The two HIGH items are both about the save file in rare failure situations.

---

## HIGH

### H1. A failed save write can replace the good save with a broken one  (CONFIRMED in code; trigger is rare)
- File: `scripts/autoload/game.gd:6704-6719`
- Plain: if the phone's storage is full (or the write fails for any reason) while the game saves, the half-written file is still moved over the good save, and on the next launch the game finds it unreadable and starts from zero.
- Trigger: storage full or a write error at any of the saves (every 10 s, on every purchase, on leaving the app).
- Evidence:
  ```
  f.store_string(text)
  f.close()
  if DirAccess.rename_absolute(tmp, SAVE_PATH) != OK:
  ```
  The result of `store_string` (it returns false on failure) and the file's error state are never checked before the rename. The fallback branch (rename failed) writes straight onto the real save, which is the unsafe way round.
- Fix: check `store_string`'s result and `f.get_error() == OK`, call `f.flush()`, and only then rename; on any failure delete the .tmp and keep the old save. Optionally read the .tmp back and parse it before the rename.

### H2. An unreadable or unknown-version save is thrown away and overwritten within 10 seconds  (CONFIRMED)
- File: `scripts/autoload/game.gd:6803-6812, 6821-6823, 764, 809-811`
- Plain: if the save file cannot be read once (damaged file, or a save from a newer game version after a downgrade/restore), the game silently starts a new game and writes it over the old file, so the old progress can never be recovered.
- Trigger: any load failure. `load_game()` returns false, `_ready` still sets `_loaded = true`, and the 10-second autosave (`AUTOSAVE_SECONDS := 10.0`) writes the fresh state to `user://save3.json`. There is no backup copy anywhere.
- Evidence:
  ```
  push_warning("Game: save unreadable, starting fresh")
  return false
  ...
  if int(d.get("v", 0)) != SAVE_VERSION:
      push_warning("Game: unknown save version %s, starting fresh" ...)
  ```
- Fix: keep a second copy (`save3.bak`, written from the last save that loaded correctly) and try it when the main file fails; when both fail, rename the bad file to `save3.broken-<time>` instead of overwriting it. Paid items (VIP, Remove Ads) come back through the store restore, but cash, levels and stage do not.

---

## MEDIUM

### M1. Sound can stay silent after watching an ad to finish a build  (CONFIRMED by trace; order of events on a real phone not observed)
- File: `scripts/v3/main3.gd:629-648` and `854-871`; `scripts/autoload/game.gd:5501-5519`
- Plain: after FINISH NOW (watch ad) on a shack / dhaba / renovation / move build, the game can stay silent or very quiet until the player leaves the app and comes back.
- Trigger: the full-screen ad pauses the app, so the sound is turned down to -80 dB. When the ad closes the reward finishes the build and the whole scene reloads. The "sound is on" flag and the 0.35 s fade-in live on the scene being thrown away. Either the fade is frozen at about -30 dB and destroyed, or the new scene starts believing sound is already on (`var _app_audio_on: bool = true`) so `set_app_audio(true)` returns early. Nothing else resets the Master volume (searched: only main3 lines 644/646/656 touch bus 0 volume).
- Evidence: `if on == _app_audio_on: return` ... `_app_audio_tw = create_tween()` ... `tree.current_scene.process_mode = Node.PROCESS_MODE_DISABLED` ... `tree.reload_current_scene.call_deferred()`
- Also likely when a short build finishes in the first half second after returning to the app.
- Fix: in `_on_promoted` kill the fade and set the Master bus to its right level before the reload; in `Main3._ready` set the Master bus again. Better: keep the on/off flag in the Sfx autoload, which survives reloads.

### M2. The tutorial's ad bubble never goes away if the player says no  (CONFIRMED)
- File: `scripts/v3/tutorial/director.gd:1531-1532, 2205-2214`; `scripts/autoload/game.gd:4200-4212`
- Plain: if the player closes the tutorial's FREE BONUS popup without watching the video (or skips the tutorial at that moment), the small tutorial bubble (worth 100) stays on the wall for the whole session and no normal, bigger ad bubble can appear until the app is restarted or the bubble is used.
- Trigger: tutorial ad beat, tap bubble, press X. The bubble was shown with `loop = true`.
- Evidence: `Game.show_ad_bubble(-1.0, -1.0, true)`; on decline only `_goto(S_AD_LINES)`; director.gd has no `hide_ad_bubble` call at all. In Game: `if _ad_loop: _ad_left = _ad_life` and the whole next-bubble timer sits behind `if _ad_visible: ... return`.
- Fix: call `Game.hide_ad_bubble()` when leaving the ad beat without the video, and in the tutorial's finish and skip paths.

### M3. Away earnings and build timers trust the phone's clock  (CONFIRMED)
- File: `scripts/autoload/game.gd:7025-7026, 783-786, 865-885, 4808-4817`
- Plain: setting the phone's clock forward pays the full away earnings at once and finishes any build (shack, dhaba, renovation, move) immediately; it can be repeated.
- Trigger: leave the app, move the clock forward 2+ hours, return, collect; repeat. Each round pays up to the cap (2 h at 1/4 rate, x2 with the ad). Builds: `_build_job["done"] += maxf(0.0, away)`.
- Evidence: `_load_away = Time.get_unix_time_from_system() - last_seen`; `var away: float = Time.get_unix_time_from_system() - _paused_at`.
- Moving the clock BACK is safe: a negative time pays nothing, and `last_seen` is rewritten at the next save.
- Fix (offline game, so only partial): remember the highest clock value ever seen in the save; if the clock later reads lower than that, treat the session as tampered and pay nothing until real time passes it; cap one launch's build credit; optionally a daily limit on away claims. A full fix needs a server time.

### M4. Buy buttons in STAFF / MENU / BARAAT panels fire on touch, so a scroll can buy  (PLAUSIBLE: not tried on a device, depends on the list being long enough to scroll)
- File: `scripts/v3/ui/ui_button.gd:57, 108-115`; `scripts/v3/ui/ui_full_panel.gd:212`
- Plain: starting a scroll with the finger on a HIRE / UPGRADE button spends the cash at once.
- Evidence: `action_mode = BaseButton.ACTION_MODE_BUTTON_PRESS`; only switched to release (with a drag check) `if p is UiScroll:`; the full panels use `_scroll = ScrollContainer.new()` (plain), unlike BUILD (`UiScroll.new()`, daftar.gd:318).
- Fix: treat any `ScrollContainer` ancestor the same way, or make UiFullPanel use UiScroll.

---

## LOW

### L1. Tutorial lorries drive off if the player takes over 4 minutes  (CONFIRMED in code, helper + lead check)
- `scripts/v3/world/traffic.gd:192, 1495-1498`. `MAX_PARK_WAIT := 240.0` is checked before the "hold riders" dwell, so the pre-parked tutorial vehicles leave with their riders aboard; first customers then appear on the walkway instead. No stuck state (sim.gd:672 falls back). Fix: `if c.parked_t >= MAX_PARK_WAIT and c.unloaded:`.

### L2. VIP / starter popup cannot be closed for up to 10 minutes if the store never answers  (PLAUSIBLE, helper only)
- `scripts/v3/ui/vip_popup.gd:422-426`, `ui_root.gd:1253-1255`, `scripts/autoload/iap.gd:479` (600 s timeout). Fix: allow X / back after about 20 s; the purchase result is still applied when it arrives.

### L3. A watched reward ad could pay nothing after one slow frame  (PLAUSIBLE, helper only)
- `scripts/autoload/ads.gd:65, 388, 549-555`. The 0.5 s wait for "reward earned" after "ad closed" can be used up by one long frame on return. Only matters if the ad kit sends "closed" first. Fix: raise to about 2 s and require a few frames.

### L4. Ad consent retry can stop until the next app resume  (PLAUSIBLE, helper only)
- `scripts/v3/monetization/ad_backend_admob.gd:92-95, 202-205`. `_consent_retry_pending` is not cleared on the early return. Fix: clear it at the top of the retry handler.

### L5. New away earnings not offered if the player was away 10+ minutes during the x2 video  (PLAUSIBLE, helper only)
- `scripts/v3/ui/ui_root.gd:2322-2362`, `offline_popup.gd:354-368`. A delay, not a loss (money stays pending). Fix: re-check pending away pay after the popup hides.

### L6. Father-visit "tap here" arrow can stay after a scene reload; a traveller can sit on the father's seat  (PLAUSIBLE, helper only)
- `scripts/v3/story/father_visits.gd:212-222, 304-320`; `scripts/autoload/fx.gd:726` (`Fx.reset()` is never called). Fix: call `Fx.marker_hide()` / `Fx.reset()` on scene start; reserve the seat.

### L7. Two dishes on a tray can overlap  (PLAUSIBLE, helper only)
- `scripts/v3/world/station_node.gd:729-730`, `waiter.gd:758-760`. The 0.2 s "pop" animation outlives the waiter's 0.16 s tray animation and sets full size last. Fix: stop the pop animation when the waiter takes the dish.

### L8. Very large numbers would print wrongly  (PLAUSIBLE, helper only; not checked whether the economy can reach them)
- `scripts/v3/core/fmt.gd:103, 150, 194-196`. Whole-number conversion overflows above about 9e16 (cents) / 9e18.

### L9. No guard against a broken number reaching the save  (PLAUSIBLE; no source of a broken number was found)
- `scripts/autoload/game.gd:2541-2551, 6867-6887`. `add_reward` lets a not-a-number amount through (`amount <= 0.0` is false for it) and the load does not check values are finite; `sikke` is loaded without a lower limit. If such a value were ever written, the file could become unreadable and H2 would wipe it. Fix: reject non-finite amounts in `add_sale` / `add_reward`; clamp on load.

### L10. Customers who have eaten but not paid vanish when the scene reloads  (CONFIRMED, by design)
- `scripts/v3/main3.gd:854-871`. Every stage change, renovation and move reloads the scene; unpaid bills in the room are dropped. Small amount; listed so the owner knows.

### L11. Friend visits (switched off today): limits and messages  (CONFIRMED in code, helper only; nobody can hit it now)
- `scripts/v3/core/visits.gd:717-723`: daily limits reset whenever the date text changes in either direction (clock trick). `game.gd:6199-6279`: entering/leaving a visit resets other systems' session memory. `ui_root.gd:1218-1223`: "Back home" message shown before the busy check. Fix before the feature is turned on.

### L12. Small notes  (helper only)
- `scripts/autoload/sfx.gd:441-442`: settings file opened without checking it opened.
- `scripts/v3/monetization/store_backend_play.gd:82-84`: if billing fails to load, a queued purchase waits for the 600 s timeout instead of failing at once (no money taken).

---

## Checked and found fine
- Away earnings: no double pay on pause/resume, kill-and-relaunch, or a crash before the autosave; pay is capped; clock moved back pays nothing.
- Purchases in Game (level, cook, speed, waiter, table, cashier, build, signboard, renovate, move): cost taken once, re-checked inside Game, cannot go below zero (`maxf(0.0, cash - amount)`).
- Task claim, chest, away-earnings claim: cannot pay twice (state cleared before the reward).
- Build during renovation/move: spending is tracked, saved, and paid back; a stale stage build on load is refunded.
- Renovation/move reset writes one save after the whole reset (no half-reset save).
- Store: no double grant found (helper read both backends and iap.gd in full).
- Customers, waiters, orders, seats, cashier line, parking: no permanent stuck state found; one payment per customer.
- Effects pools are capped; no long-session leak found.
- Tutorial: no soft-lock found; every step has a fallback.

## Not covered
- Nothing was run: no device, no ads, no store, no timing check. Every finding is from reading.
- `scripts/v3/main3.gd` lines 1500-3641 (debug/test harness) only as a function list.
- `scripts/autoload/game.gd`: about 60% read between the lead and helpers. NOT read: staff preview/what-if maths (2861-3500), most of the stats sampling (4257-4760), signboard maths (5022-5260), task generators (3788-4120), menu/dish helpers (1040-1400).
- `scripts/v3/monetization/sdk_test.gd` (1936 lines) not read.
- munshi_bust.gd, script_lines.gd, ui_kit.gd, ui_icon.gd, ui_pattern.gd, fx_math.gd, fx_model.gd, fx_ring.gd, fx_tex.gd not opened; layout3.gd about half.
- Godot's own behaviour for "not a number" in a JSON save was not checked (L9).
- `data/economy_v3.json` only the offline, ad bubble and task headers were read.

## Files read in full
- Lead: none in full (targeted sections of game.gd: 736-895, 1603-1656, 1758-1783, 2106-2140, 2285-2328, 2450-2468, 2511-2628, 2787-2860, 3676-3790, 4129-4256, 4776-4845, 5389-5526, 5620-5648, 5726-5900, 6471-6545, 6665-7064, 7172-7298; spot checks in main3.gd, director.gd, ui_button.gd, traffic.gd).
- World helper: scripts/v3/world/sim.gd, traveller.gd, galla_node.gd, station_node.gd, construction_site.gd, staff.gd, world_input.gd; scripts/v3/fx/cash_burst.gd, sale_numbers.gd, radial_timer.gd.
- UI helper: scripts/v3/ui/ui_root.gd, hud.gd, station_sheet.gd, daftar.gd, staff_panel.gd, ui_full_panel.gd, offline_popup.gd, vip_popup.gd, promo_popup.gd, quick_buy.gd, event_panel.gd, visit_card.gd, visit_hud.gd, neighbours_popup.gd, quit_popup.gd, consent_card.gd, ui_button.gd, ui_scroll.gd; scripts/v3/tutorial/director.gd, dialogue_box.gd, munshi_notes.gd; scripts/autoload/ads.gd, iap.gd.
- Core helper: scripts/v3/core/ (all 13 files); scripts/v3/story/father_visits.gd; scripts/v3/world/day_night.gd, tv_node.gd, hoarding_node.gd, gate_board.gd, region_look.gd, event_deco.gd, night_glow.gd, fairy_lights.gd; scripts/autoload/analytics.gd, sfx.gd, loc.gd (code), refs.gd, ads.gd, iap.gd; scripts/world/models.gd; scripts/v3/monetization/ all except sdk_test.gd; main3.gd lines 1-1499.

## Files only skimmed or partly read
- scripts/v3/world/waiter.gd (logic read, sidestep geometry skipped), traffic.gd (behaviour read, constants skipped), camera_rig.gd, layout3.gd, character_rig.gd (not opened), dish_art.gd (not opened).
- scripts/v3/fx/world_juice.gd, fx_particles_2d.gd, fx_ring_pool.gd, reward_burst.gd, spend_stream.gd, target_marker.gd, fx_shine.gd; scripts/autoload/fx.gd.
- scripts/v3/ui/settings_popup.gd, phone_popup.gd, ad_bubble.gd, task_bar.gd, next_chip.gd, staff_rows.gd, menu_panel.gd, menu_pop.gd, event_button.gd and the small tag/pill files (pattern scan only).
- scripts/v3/tutorial/hand_pointer.gd, react_chip.gd, hint_chip.gd.
