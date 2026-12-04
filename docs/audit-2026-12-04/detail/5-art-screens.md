# Dhaba Rush: follow-up audit of art and screens (4 Dec 2026, commit 4af24b3)

**Did this audit work? Partly.** Everything that can be read from files was checked: all 174 models, the import settings, the screen code, the sound list and each old finding. What a file cannot show is how it looks or sounds on a phone, so anything that depends on the eye or the ear is in the "needs eyes" list at the end and is not guessed at.

Read-only. Nothing in the project was changed. Godot and Blender were not run, `build_assets.py` was read as text only, Hindi was ignored. My small scripts and their outputs are next to this file (`glbscan.py`, `glb.tsv`, `budget.py`, `refs.py`, `uiscan.py`, `strings.py`).

## The counts

| Source | Findings | Fixed | Still open | Cannot tell | Dropped or overtaken |
|---|---:|---:|---:|---:|---:|
| Art audit (S, C, UA, M, PA + 2 from its checker) | 74 | 18 | 49 | 6 | 1 |
| UX audit (`docs/ux_audit/ux-fix-plan.md` A, B, C) | 27 | 15 | 4 | 8 | 0 |
| UI and feel: fixes for any look (U1-U8) | 8 | 0 | 7 | 1 | 0 |
| UI and feel: gameplay items (G1-G17) | 17 | 0 | 13 | 1 | 3 |
| **Total** | **126** | **33** | **73** | **16** | **4** |

"Still open" includes items that were half done (marked "partly"). The 35 owner decisions OD1-OD35 are not in the counts: no file records any of them as decided (see section 1.5).

In short: the cheap value changes of 4 Nov (colours, light, skin tones, waiter jackets, two sounds, the missing imports) are in. Almost nothing that needed new art, new models or a build-tool change has been done, and the whole UI redesign is still waiting for a chosen look.

---

## 1. Old findings and where they stand today

Evidence is quoted as file:line or as a measured number. "Value" = the number or colour in the file is changed; whether the picture is now right is in "needs eyes".

### 1.1 Art audit: the world (S1-S17)

| Id | Finding (short) | Status | Evidence today |
|---|---|---|---|
| S1 | Both name signs cut by the screen edge | STILL OPEN | `scripts/v3/world/camera_rig.gd:70` still `HOME_OFFSET := Vector3(0.4, 0.0, -1.4)`; no second name board model exists |
| S2 | Floor swallows the people | FIXED (value) | `tools/blender/build_assets.py:49` tiles now `D6BC9F` / `BFA285`, comment "floor tiles calmer 2026-11-04, art audit S2" |
| S3 | Plates vanish on pale table tops | STILL OPEN | `v3_props.py:313` table top still `STEEL`; `v3_props.py:292` charpai top still `ROPE`; neither touched since the audit |
| S4 | Night is a blue monochrome | FIXED (value, changed twice) | commit 68961d9 (68 % blue -> 20 %), then 6203201 on 1 Dec raised the night light again "and a lighter blue"; `economy_v3.json` `fairy_boost_night 4.5`, `glow_gain 0.55`. The 1 Dec numbers were seen in the web version only |
| S5 | Yard is the brightest patch | FIXED (value) | `DUST_LT D9BF8E`, `DUST_LOT C9A872` (`build_assets.py:56`); `main3.gd:198-199` ambient 0.40, sun 0.42 |
| S6 | Wall band is the floor's colour | FIXED (value) | `v3_world.py:132-133` back walls painted `WHITEWASH` |
| S7 | Lower middle of the screen is empty floor | STILL OPEN | no drum, matka, dhurrie or crate model in `assets/models` |
| S8 | Kitchen is off screen | STILL OPEN | `layout3.gd` changed only for the cart, the shack and the 9 Nov playtest; the one-kitchen layout (W1) was not built |
| S9 | Fairy lights noisy by day | FIXED | `fairy_lights.gd:57, 82-88` hides the bulbs by day; `fairy_boost_day 0.8`, `fairy_low_day 0.9` |
| S10 | Road corner is a second picture | STILL OPEN | no parked-vehicle point added |
| S11 | NH 48 move not visible | FIXED (value) | `make_palette_variant.py:42` adds `TILE_A`, `TILE_B`, `TEAL`, `DADO` |
| S12 | Family Dhaba changes nothing at home | STILL OPEN | `economy_v3.json:1455-1459` renovation is still one purchase (`cost 10000`, `mult 2.0`); the five staged jobs are not built |
| S13 | Warm colours are one tone | STILL OPEN (partly) | `WOOD` is now teak `A8673A`; the near-twin colours were not retired |
| S14 | Light splits tops and sides too far | FIXED (value) | `main3.gd:198-199`, sun turned to -45 (`main3.gd:729`) |
| S15 | Greens out of family | FIXED (value) | `GRASS 9DB36A`, `LIME 86A94A` |
| S16 | Generic dressing (no rate board, drum, rack) | STILL OPEN | none of the props exist |
| S17 | Cyan build pads, bare tin partition | STILL OPEN | `ui_kit.gd:55` `GHOST_CYAN` unchanged; `sim.gd:617` ghost still cyan |

### 1.2 Art audit: people (C1-C15)

| Id | Finding | Status | Evidence today |
|---|---|---|---|
| C1 | Hired cooks without a model become clones | STILL OPEN | no `rinku`, `gurmeet`, `jassi`, `tandoor_wala` glb; `layout3.gd:896-897` still falls back to `"bablu", "munna"`, so both extra tandoor cooks are Bablu and the second chai cook is a second Pinky |
| C2 | Only five traveller looks | FIXED (first step) | `sim.gd:213-216, 2093` adds elder, sardar, farmer, techie after the tutorial (9 looks). The second colourway per person was not done |
| C3 | Waiters have no uniform | FIXED | `v3_chars.py` diff in 68961d9: `top=JACKET` on Shambhu, Lakhan, Gopal |
| C4 | Skin tones followed a pattern | FIXED | same diff: techie `SKIN2`, Kamla `SKIN_L`, Raju `SKIN2`; the "big and dark" comment reworded |
| C5 | Staff are statues | FIXED | `staff.gd:21` `rig.idle_glance = true`; `character_rig.gd:68` |
| C6 | Every cook does the chai pour | STILL OPEN | `station_node.gd:203` still `COOK_POSE := {"tandoor": "slap"}`; no stir or churn pose |
| C7 | Feet slide | FIXED | `character_rig.gd:74, 383` stride now follows walk speed |
| C8 | Height table does not match the models | FIXED | `character_rig.gd:502` reads the model's own box for the bubble height |
| C9 | Doze does not read | STILL OPEN | `character_rig.gd:429-432` doze has no body lean |
| C10 | Munshi-ji bust hides the scene | CANNOT TELL | Munshi-ji was replaced by Rani (commits 74bab2d, d421841) and the bust placement changed on 9 Nov; how much she hides needs a screen |
| C11 | Nobody at the wheel | STILL OPEN | no driver shapes in the vehicle builders |
| C12 | Bill chit and tip will not read | STILL OPEN | neither the chit nor tips exist in the game |
| C13 | Dead old people still built and listed | STILL OPEN | `build_assets.py:413-440` still builds `chotu`, `bhaiya`, `customer_a-d`; `sim.gd:204-216` still lists `customer_*` as fallbacks, and those four still ship |
| C14 | Women all share one look | STILL OPEN | no new woman staff model; the new woman is the building-site worker (`worker_majdoorin`) |
| C15 | Clap gesture will not work on the rig | STILL OPEN | no cheer / clap / nod / read pose in `character_rig.gd` (reactions not built) |

### 1.3 Art audit: icons, effects, fonts, sound (UA1-UA15)

| Id | Finding | Status | Evidence today |
|---|---|---|---|
| UA1 | Dish pictures look alike; six NH 48 dishes reuse an NH 44 picture | STILL OPEN | `dish_art.gd:21-24` still lists the six reused drawers. The ten NH 48 plate models are now imported (that half is fixed) |
| UA2 | Hire is a blip, a table is a fanfare | FIXED | `assets/audio/hire.wav`, `table_knock.wav`; `sim.gd:3238` plays the knock |
| UA3 | Nobody has heard the game | CANNOT TELL | the three wavs now have import files; no file shows the owner's listening checklist was done |
| UA4 | Copied banknote art in four places | STILL OPEN | `ui_icon.gd:399-407` still the green note; `cash_burst.gd:23` still `banknote`; `banknote_saffron.glb` still unused |
| UA5 | Icon set is stock and too small | STILL OPEN | `menu_panel.gd:23` chai is still `"kettle"`; meter icons still in 23 px rows |
| UA6 | Every celebration is the same; none knows night | STILL OPEN | no night value read anywhere in `fx.gd`, `fx_particles_2d.gd`, `cash_burst.gd` |
| UA7 | Order bubbles too small | STILL OPEN | `traveller.gd:66-73` unchanged (`0.0042`, 96, pitch 52) |
| UA8 | App icon margin, splash style | STILL OPEN | `android_fg.svg:2` still "radius 131 of 132 px"; same splash. An iOS icon now exists. See new finding N2 |
| UA9 | Unused Hindi font file, licence line | STILL OPEN | `ui/main_font.tres` chain unchanged; `NotoSansDevanagari.ttf` 641,944 B |
| UA10 | Palette pictures imported two ways | STILL OPEN (bigger) | now 168 copies: 69 compressed, 99 lossless (was 69 / 47) |
| UA11 | Shipped models loaded by nothing | STILL OPEN (partly) | the seven Munshi busts are now left out of exports; `cash`, `sikka`, `marker` (`target_marker.gd:17` `USE_GLB := false`) still ship unused |
| UA12 | Promo pictures and wavs not imported | FIXED | all have `.import` files (commit 428b23f). The three pictures are lossless, not compressed as the audit asked |
| UA13 | Quiet moments with no sound | STILL OPEN | no new world sound since `phone_buzz` (4 Nov); the building site is silent too |
| UA14 | One minute of music | STILL OPEN | one `music_loop.ogg`, two 16 s beds |
| UA15 | "+X/min" float covers the rate row | CANNOT TELL | needs a screen |

### 1.4 Art audit: model files and the build (M1-M11, PA1-PA14, checker's extras)

| Id | Finding | Status | Evidence today |
|---|---|---|---|
| M1 / PA1 | New art never imported | FIXED | every glb, wav, ogg, png and font under `assets/` has an `.import` file (my check: 0 missing) |
| M2 / PA4 | One small colour sheet shipped once per model | STILL OPEN (bigger) | 168 identical `*_palette.png` copies now (one md5); all 174 import files still `embedded_image_handling=1` |
| M3 | The two world meshes cannot be culled in part | STILL OPEN | `street_v3` 32,691 and `dhaba_v3` 23,391 triangles, each still one main mesh |
| M4 | Fairy lights drawn day and night | STILL OPEN (partly) | bulbs hidden by day (fixed); the wires (`fairy_wire_*`, 5,496 triangles) are outside the toggle and the bulb shapes were not lightened |
| M5 / PA5 | Dead models kept alive by a typed list | STILL OPEN | 32 old models still in the repo and still built; the list in `export_presets.cfg` grew to 45 names typed three times |
| M6 | Ids with no file | STILL OPEN | `tractor` (`traffic.gd:323`), `villager_a/b/c` (`traffic.gd:346-348`), `shambhu` (`waiter.gd:92`), `tandoor_wala` (`layout3.gd:896`) |
| M7 | Colour variants are full copies | STILL OPEN | by design; unchanged |
| M8 | Cost of a home-view frame | CANNOT TELL | needs a measured run; the cast and the growth models have changed since |
| M9 | Three pivots to confirm | CANNOT TELL | needs the game |
| M10 | Turn tangents off | DROPPED | the checker showed this was tried and rejected (`docs/optimise/report.md:294`); still on in all 174 files, correctly |
| M11 | Heavy and light files | STILL OPEN | the Munshi busts no longer ship; Rani's six busts are far heavier (new finding N7) |
| PA2 | Shipped models older than their scripts; no stamp | STILL OPEN | no manifest or hash in `build_assets.py`; all 145 were rebuilt on 4 Nov, later ones copied in by hand |
| PA3 | Rebuilds are not byte-stable | STILL OPEN | no sort added; `ASSET-GUIDE.md` section 10 still warns about it |
| PA6 | Colour sheet is full | STILL OPEN | `build_assets.py:69` `ROWS = 12`, 96 of 96 used |
| PA7 | Budgets are advice, not a gate | STILL OPEN | `build_assets.py:2050-2051` prints `[budget] over:` and carries on |
| PA8 | Nothing tells the owner how to run or read the art | STILL OPEN (partly) | `docs/art/ASSET-GUIDE.md` written 1 Dec (good); no checking script, no budget file |
| PA9 | Extra data in the files | STILL OPEN | later, by choice |
| PA10 | Fonts: variable file could be a static one | STILL OPEN | `Baloo2.ttf` 683,200 B unchanged |
| PA11 | No size or asset check in QA | STILL OPEN | no such check found under `tools/` |
| PA12 | UI art has no pipeline | STILL OPEN | no `assets/ui/` folder |
| PA13 | Missing build module is skipped silently | STILL OPEN | `build_assets.py:1957, 1960` still `if os.path.exists(...) else None` |
| PA14 | Folder hygiene | STILL OPEN | `docs/art` 113 MB, `export/` 1.0 GB, `.godot/imported` 72 MB |
| Checker 3 | NH 48 sheet recolours KURTA (a cloth colour) | CANNOT TELL | still in the map (`make_palette_variant.py:36`); needs one look at NH 48 |
| Checker 4 | Fairy wires outside the day toggle | STILL OPEN | `fairy_lights.gd` prefix is still `fairy_bulb_` only |

### 1.5 UX audit and the UI and feel redesign

The UX fix plan's group A was built in October (`docs/ux_audit/build-contract.md`); I confirmed each in today's code.

| Id | Finding | Status | Evidence today |
|---|---|---|---|
| A1 | Waiter gate is a dead end | FIXED | `ui_root.gd:2416` `do_fix` router; `rack_tag.gd` exists |
| A2 | Camera parked on empty floor | FIXED | `camera_rig.gd:39-52` `fly_home`, `fly_to_and_return`; HOME button `hud.gd:501` |
| A3 | Four dead buttons | FIXED | no "coming soon" text anywhere; `hud.gd` (`_feature("sikke")`) hides the Sikke pill until the shop ships |
| A4 | Ad bubble under the buttons, never says "ad" | FIXED | `ad_bubble.gd:31` "WATCH AD"; clamp `:169-170` |
| A5 | Hindi-only titles, one word for three screens | FIXED | English captions STAFF, BUILD, STATS, MENU, CASH COUNTER |
| A6 | Station sheet cannot explain itself | FIXED | close X `station_sheet.gd:369`, info card `:460, 531` (the "i" is very small: N1) |
| A7 | No next goal | FIXED | `next_chip.gd` |
| A8 | "/min" lied | FIXED | `game.gd:2629-2632` shows real takings; `:2838` `real_income_per_min` |
| A9 | Tutorial never practised waiters and seats | FIXED | `script_lines.gd` (`TUTORIAL_IDS`) has the waiter (`lw1-3`) and table (`lt1-2`) beats |
| B1 | STATS: parking row always red, too many rows, no fix button | STILL OPEN | `daftar.gd:108-122` still 11 rows including TRUCK PARKING; no fix button on a row |
| B2 | Free-play notes do not coach | CANNOT TELL | coaching code exists (`munshi_notes.gd:435-478`); which moments fire needs play |
| B3 | Dish unlock is a short pop; PRICE becomes an average | STILL OPEN (partly) | pop exists; no "AVG PRICE" wording in `station_sheet.gd` |
| B4 | Task bar hides the reward, cards not tappable | FIXED | `task_bar.gd:8, 18, 569-576` |
| B5 | Rows give flavour, not effect | FIXED (partly) | `staff_panel.gd:557` "Bills {a} → {b} a minute"; `menu_panel.gd:162` "+{money}/min next level" |
| B6 | Three kinds of waiting look alike | CANNOT TELL | needs a screen |
| B7 | VIP offer inside the tutorial | FIXED | `vip_popup.gd:11` offer hidden in the first session |
| B8 | Number formats | FIXED | `fmt.gd:10-29`: "Lv 25", K / M / B, Indian option without invented units |
| B9 | Rewards and costs look the same | CANNOT TELL | needs a screen |
| B10 | Bust hides what the line talks about | CANNOT TELL | new narrator, new placement |
| B11 | 57 s before the first tap | CANNOT TELL | needs a timed run; the tutorial now starts on the chai cart |
| C1 | Info drawn like buttons | CANNOT TELL | needs a screen |
| C2 | Marker shares the scene's saffron | FIXED | commit 05c7825: green arrow with a white outline |
| C3 | Nothing shows what is tappable; night removes cues | CANNOT TELL | needs a screen |
| C4 | Guidance text is the smallest text | STILL OPEN | `bottleneck_meter.gd:48, 55` labels shrink 15 -> 11 px and 15 -> 10 px; `daftar.gd:103` 14 -> 12 px; `station_sheet.gd:138` 14 -> 11 px |
| C5 | Tall phones: blank band under the sheet; no bottom inset | STILL OPEN | `station_sheet.gd:856` `sheet_h = max(vp.y * 0.594, content)`, no safe-area term; on a 720 x 1600 screen that leaves about 190 px of filler |
| C6 | Sikke, chest, offline pay never explained | CANNOT TELL | Sikke hidden; the rest needs play |
| C7 | Task bar too tall | FIXED | one-task strip with "1/3" (`task_bar.gd:68`) |
| U1 | Font line box (three stand-in fonts) | STILL OPEN | `ui/main_font.tres` still chains all four fallbacks |
| U2 | One type scale, floor of 16 px | STILL OPEN | see C4; sizes from 10 to 64 px in use |
| U3 | The small faults | CANNOT TELL | dialogue keyword colour is now one value (`script_lines.gd:57`, contrast 4.25); the rest needs a screen |
| U4 | One family of popup parts | STILL OPEN (worse) | the visit card and NEIGHBOURS each build their own maroon-header frame (`visit_card.gd:180-194`, `neighbours_popup.gd:129-143`): 8 copies, was 6 |
| U5 | Colour roles; retire the cyan tag | STILL OPEN | `ui_kit.gd:55-56` |
| U6 | Bigger guidance, bigger gear | STILL OPEN | gear still 48 x 48 (`hud.gd:476`) |
| U7 | STATS rows lead to their fix | STILL OPEN | no `do_fix` call in `daftar.gd` STATS rows |
| U8 | Rules for UI art | STILL OPEN | 10 of 10 pictures in `assets/textures` are lossless |
| G1-G4, G6, G8-G10 | The "one clear next step" set | STILL OPEN (8) | no pick, edge tab, idle nudge, x1/x10 switch or choose-the-special in the code; meter still 226 x 128 (`bottleneck_meter.gd:35`), not 300 x 160 |
| G5 | Three teaching lines | CANNOT TELL | |
| G7 | Drive-past cues | STILL OPEN (partly) | "no room" exists in `bottleneck_meter.gd` and `world_note_tag.gd`; no "Drove past today" in STATS |
| G11-G13 | Travellers ahead of the dhaba, dinner rush, signboard | OVERTAKEN (3) | replaced by the 5 Nov traffic design (`economy_v3.json:571-572` `follow_dhaba`, `:1442-1444` rush windows) |
| G14-G17 | Fan, tips, props every 10 levels, level plates | STILL OPEN (4) | none in the code |

**Owner decisions OD1-OD35.** No file records a decision. OD4, OD5 and OD6 were overtaken by the 5 Nov traffic design. The look (OD1) is not chosen, so none of the look items (L-khata, L-truck, L-tin) has started. From the 4 Nov playtest list, the growth stages (cart, shack, dhaba) and bottom-sheet panels were built instead; the one-kitchen layout, the growing signboard (it still adds a part per level at the same size, `hoarding_node.gd:6-12`), the ad tiers, the staged renovation and the traveller reactions were not.

---

## 2. Models against the asset guide (all 174 files)

- **Triangle budgets: nobody is over.** Closest: `bhurji_wala` and `gopal` 1,796 of 1,800, `munshi_point` 2,988 of 3,000, `dhaba_v3` 23,391 of 24,000, `bus_baraat` 1,955 of 2,000, `growth_cart` 2,716 of 2,800, the five heavy Rani poses 23,344-23,710 of 24,500. 15 of the 31 walking people are within 5 % of their limit, so the next added detail on any of them goes over.
- **Six named body pieces: all 31 walking people have them** (`arm_l, arm_r, body, head, leg_l, leg_r`; waiters add `tray_socket`). The two new workers and both story people follow the rule. Rani and Munshi-ji have four (busts, by design).
- **Colour sheet: all 168 non-Rani models carry the same sheet** (one md5). The only other texture is Rani's own 512 px picture, which the guide allows.
- **Export hygiene:** no animations, skeletons, cameras or scaled pieces in any file.
- **Unusually large:** `street_v3` 2.55 MB, `dhaba_v3` 1.64 MB (known, M3); the six Rani busts 3.73 MB together (22 % of all model bytes); `scenery` 0.44 MB and `deco_baraat` 0.35 MB.
- **Present but used by nothing:** the 32 old models (not shipped), plus `cash`, `sikka`, `marker`, `customer_a-d` (shipped), plus one new one, `growth_kulhad_crate` (N9).
- **Named but missing:** `tractor`, `villager_a/b/c`, `shambhu`, `tandoor_wala`, `rinku`, `gurmeet`, `jassi` (old: M6, C1) and one picture, Simran's avatar (N8).

---

## 3. New findings

Canvas pixels: the game draws on a 720-wide canvas. On a phone about 390 points wide, 44 points (the usual smallest comfortable touch size) is about 81 canvas pixels.

### HIGH

**N1. Many buttons are much smaller than a fingertip.**
- Where: `station_sheet.gd:460` (the "i", 44 x 44 px, about 24 pt), `hud.gd:476` (gear, 48 x 48), `bottleneck_meter.gd:43, 132` (tappable meter rows 23 px tall, about 12 pt), `task_bar.gd:68` ("1/3", 58 x 52), `daftar.gd:462` ("STAFF ›", 196 x 46), `menu_panel.gd:111` ("MORE ›", 120 x 48), `quick_buy.gd:128` (128 x 54), `staff_panel.gd:431` (96 x 58), the red close X on every panel and popup (52-58 px: `ui_kit.gd:248`, `settings_popup.gd:154`, `phone_popup.gd:106`, `vip_popup.gd:164`, `promo_popup.gd:127`), `settings_popup.gd:58-59` (privacy link 44 px, player id 40 px tall).
- Evidence: `ui_button.gd` has no enlarged touch area (no `_has_point`, no padding), so the drawn size is the touch size. The earlier diagnosis named only the meter, the gear and "1/3" (`docs/ui-feel/diagnosis/d3_visibility.md:161`); the rest is new.
- Fix: give `UiButton` an invisible touch margin so every button is at least about 80 x 80 canvas px to the finger, without moving anything on screen (so the tutorial's hand positions stay). Make the meter rows one tap area per row of at least 44 px, or make the whole meter one button.

### MEDIUM

**N2. The app icon and the start screen show Munshi-ji, who is no longer in the game.**
- Where: `assets/icon/ios_icon_1024.png`, `app_icon.svg`, `android_fg.svg`, `assets/splash/boot_splash.png`; `export_presets.cfg` (all seven `munshi_*.glb` are left out of builds).
- Evidence: I opened both pictures: a man in a white cap with a moustache. In the game the narrator is Rani (`script_lines.gd:85` "I'm Rani, I keep the books", `hud.gd:1294` "Rani claimed it for you"); no player-facing text says Munshi-ji any more. `docs/store/README.md:25` still plans a "Munshi-ji" store screenshot.
- Fix: owner decision. Either Rani (or the dhaba itself) becomes the icon and splash, or Munshi-ji gets a place in the game again.

**N3. FINISH NOW on a building site starts a video ad without saying so.**
- Where: `build_site_tag.gd:108`, `ui_root.gd:2615-2628`.
- Evidence: the capsule reads "▶ FINISH NOW"; a tap calls `Ads.show_rewarded("build_skip", ...)` at once. The ad bubble was fixed to say "WATCH AD" for exactly this reason (old A4). The wording also differs: "No video right now. The workers keep going!" (`ui_root.gd:2625`) against "No ad available right now. Try again in a minute." (`sdk_notice.gd:37`).
- Fix: "WATCH AD · FINISH NOW" (or the same play-icon-plus-words as the ad bubble) and one phrase for "no ad".

**N4. The friend-visit screens do not follow the rest of the game's patterns.**
- Where: `visit_card.gd`, `visit_hud.gd`, `neighbours_popup.gd`.
- Evidence, all in code: (a) no string goes through translation (`visit_card.gd:14` says so on purpose; every other screen uses `tr()`); (b) money is typed by hand as "₹%s" (`visit_card.gd:119, 156`, `visit_hud.gd:91, 186`) while the rest of the game uses the note icon and `Fmt`; levels as `"Lv %d"` instead of `Fmt.level`; takings as "₹… / min" against the HUD's "/min"; (c) each builds its own popup frame (U4); (d) `visit_hud.gd:255-262` has its own notch calculation instead of `UiKit.safe_insets`, and it skips that helper's "phones only" check; (e) no label on these screens has a fit or clip rule, while the older screens have dozens (`_fit_px`, `clip_text`).
- Not a problem today because the feature is off (`config/monetization.cfg:137` `server_url=""`), but it will ship this way.
- Fix: move the three onto the shared helpers before the server goes live.

**N5. Green "gain" text on cream cards is hard to read.**
- Where: `daftar.gd:1039` (16 px), `daftar.gd:741` (21 px), `menu_panel.gd:97` (19 px), `station_sheet.gd:667`.
- Evidence (computed from the colour values, standard contrast formula): gain green on card 3.3 to 1, on paper 3.2, on the panel body 2.7; the usual floor for small text is 4.5. Also white 19 px text on the teal "ok" STATS rows 4.0 (`daftar.gd:696-700`), the greyed reward on a task card 3.7 (`task_bar.gd:576`), the dialogue's teal keyword 4.25 (`script_lines.gd:57`), the "tap to continue" hint 3.7 (`dialogue_box.gd:240`). White on saffron buttons is 2.45 but those captions carry a dark outline, so they are fine.
- Fix: a darker gain green for text on light cards (about `#1E7A2E` gives 5 to 1); keep today's green for icons and bars.

**N6. Rani's picture is stored six times and her six busts are a fifth of all model bytes.**
- Where: `assets/models/rani_*_rani_tex.png` (6 files, one md5, 512 x 512), their `.import` files (lossless, with mipmaps), `rani_*.glb` (608-628 KB each, 3.73 MB together).
- Evidence: `glb.tsv`; in the web build they are six of the ten biggest files (`web/assets/SIZES.md`). Each pose is its own complete model, at 95-97 % of a 24,500 triangle budget.
- Fix: one shared Rani texture, and consider one head model shared by the six poses. Same idea as the old M2.

### LOW

**N7. The building-site tag's title probably does not fit.** `build_site_tag.gd:99`: "BUILDING THE FAMILY HALL" at 16 px, centred 16 px right of the middle of a 250 px card with a 30 px hammer at the left, and no fit rule. By my estimate (about 9.6 px a letter) it is about 230 px wide, so it runs under the hammer and past the right edge. The 15-16 px text also shrinks further when the player zooms out (`ui_world_tag.gd` `zoom_scaled`). Needs eyes. Fix: shrink-to-fit as the other tags do, or shorter titles.

**N8. Simran's phone shows a letter "S" where her picture should be.** `phone_popup.gd:27` points at `res://assets/textures/story/simran_avatar.png`; the folder does not exist, so the fallback at `:156` draws an "S". A `story_simran.glb` model exists to render one from.

**N9. One new model is used by nothing.** `growth_kulhad_crate.glb` (356 triangles) is built (`v3_growth.py:368`) and shipped, and no script or data file names it.

**N10. Three models carry a wrongly named material.** `car_ambassador`, `story_father`, `story_simran` have `palette.001` instead of `palette` (`glb.tsv`). Harmless while the game merges by picture, but it breaks the guide's "one material" rule and will break any future merge-by-name.

**N11. Two world tags ignore the notch.** `build_site_tag.gd:47` and `seats_full_pill.gd:36` use a fixed `clamp_top = 372.0`, while the HUD moves down with the notch (`ui_kit.gd:406-409`). On a phone with a deep notch the tag can sit about 20 px into the task strip. `world_note_tag.gd:121` does it properly (it reads the strip's real bottom).

**N12. The two kinds of bottom sheet are different heights.** `station_sheet.gd:75` 59.4 % of the screen, `ui_full_panel.gd:35` 62 %. BUILD is still full screen by choice.

**N13. Same thing, different words.** "customers" (`script_lines.gd:263`) against "travellers" everywhere else; "the galla" (`script_lines.gd:264`) against CASH COUNTER on the buttons; "/min" (HUD, `menu_panel.gd:162`), "a minute" (`staff_panel.gd:557`, `staff_rows.gd:57-58`) and "/ min" (`visit_card.gd:119`); "video" against "ad" (N3).

**N14. Visit card edge cases.** `visit_card.gd:161-164`: if a friend's dhaba cannot be walked into, VISIT is hidden but the line still says "Walk in, look around and lend a hand for tips." While loading, VISIT is shown greyed and a tap does nothing, with no sound.

**N15. Settings can grow past the screen and is then shrunk.** `settings_popup.gd:311-352`: with every row showing, the card is about 1,270 px tall on a 1,280 px screen, so the whole card, text included, is scaled down to fit. Needs eyes.

**N16. Six friend-visit scripts have no committed `.uid` file** (`visits.gd`, `visits_http.gd`, `visits_platform.gd`, `visit_card.gd`, `visit_hud.gd`, `neighbours_popup.gd`); every other script has one. A fresh copy will create six new files on its first import, the same class of problem commit 428b23f cleaned up.

**N17. Sound housekeeping.** Nothing the code plays is missing, and every sound file is wired. But: `hire`, `table_knock` and `phone_buzz` have no loudness target in `tools/audio/measure.py` (the tool that sets levels), so their levels were set by hand; `angry.wav` is wired but can never play (`economy_v3.json:481` `give_up_s 0.0`); `tools/audio/retired/` holds four old sounds with import files; the building site and its two workers make no sound (`construction_site.gd` has no sound call).

**N18. The guide's height range is narrower than the cast.** `ASSET-GUIDE.md` section 4 says a person is 0.94 to 1.12 m; `balwant` is 1.17, `trav_sardar` and `trav_trucker` 1.19, `worker_majdoorin` 1.15 (turbans and head loads). Fix the sentence, not the models.

---

## 4. Do the newer screens follow the same patterns?

| Screen | Follows the patterns? | Notes |
|---|---|---|
| Growth stages (BUILD rows, building-site tag, FINISH NOW) | Mostly | Uses the shared world tag, `tr()`, `Fmt.clock`. Departures: N3 (ad not named), N7 (title fit), N11 (notch) |
| Bottom-sheet panels (STAFF, MENU, baraat) | Yes | Shared `UiFullPanel`, notch handled (`ui_full_panel.gd:228`), tap above to close like the counter sheet. N12 only |
| Friend visits card, HUD, NEIGHBOURS | No | N4, N14, N16 |
| Simran's phone (story) | Mostly | Shared label helpers and close X; N8 |
| Night look | Values only | The light changed; the HUD and the effects still do not react to night (UA6, OD2 open) |

Screen sizes, from code: the canvas is never narrower than 720 px, and the HUD anchors to the real left, right, top and bottom edges (`hud.gd:621-646`), so tall phones and tablets lay out sensibly. Panels keep a 720-wide column in the middle of a wider screen. Top notch: handled by the HUD, BUILD, the bottom sheets, the dialogue box and the visit HUD. Bottom bar: handled by the HUD, the dialogue box and the visit HUD; not by the counter sheet (old C5). Popups are centred and scaled to fit, so they are safe.

---

## 5. Needs eyes (cannot be judged from files)

1. Night after the 1 Dec change, in the Godot build on a phone (the commit says it was seen in the web version only): is it now too blue again, do the lamp spots read.
2. The calmer floor, whitewash band, darker yard and olive greens: do people now stand out; is the picture still warm.
3. Plates on tables and charpais (S3) under the new, softer light.
4. NH 48: the red sandstone floor and blue walls, and whether any cloth in the building turned sandstone.
5. Rani on a phone: how much of the dhaba she hides, the cut at her waist, her 512 px picture up close.
6. The building-site tag title (N7) and the tag under a notch (N11).
7. The friend-visit card, HUD and NEIGHBOURS on a real phone and an iPad: text fit, the banner under a notch, the three hand buttons near the screen edges.
8. Settings with every row showing (N15).
9. The counter sheet on a tall phone and on an iPad with a home bar (C5).
10. Text of 10-15 px in the meter, BUILD's menu lines and the dish chips: readable or not.
11. The gain green (N5) outdoors on a phone.
12. Small buttons (N1): how often a tap misses.
13. All sound: nobody has yet confirmed listening on a phone speaker (UA3), including the hire sound and table knock added on 4 Nov.
14. Walk cycle, idle glances, bubble heights (C5, C7, C8): changed by numbers only.
15. The second chai cook and the two extra tandoor cooks as clones (C1): never caught in a picture.
16. The app icon at launcher size, and whether Munshi-ji on it is still wanted (N2).
17. Whether the three old promo pictures (`nh48_preview`, `reno_before`, `reno_after`) still match the recoloured world.

## 6. What I did not check

The web version's own screens (`web/src`), Hindi text, anything under `keystore/`, `release.env` or `config/monetization.local.cfg`, real frame cost, and real download size.
