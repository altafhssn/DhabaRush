// Port of scripts/autoload/game.gd @ 4d42830 + friend visits steps 1-3 (uncommitted, 29 Nov 2026) (Godot 4.7.2). Keep in step.
// Dhaba Rush v0.3 core state (autoload "Game").
// Economy (stations, galla, buildings), tasks (KAAM) + chest (peti), wall-ad
// bubble and VIP state, Sikke, HISAAB stats, tutorial/HUD-reveal storage,
// save v3 (user://save3.json) with autosave, and offline earnings.
//
// ALL money is in REFERENCE units (start cash 100, first chai 1.00). The UI
// shows it x10 through Fmt (scripts/v3/core/fmt.gd). Tuning lives in
// res://data/economy_v3.json, mirrored by tools/sim/pacing_v3.py.
//
// Who calls what:
//  - Station nodes: price(id) to lock a traveller's price when service ends,
//    then task_event("served", {"station": id}) ~0.2 s later.
//  - Galla nodes: add_sale(amount, world_pos) in the frame the timer completes
//    (Game applies VIP, credits instantly and feeds the earned/billed tasks).
//  - UI: buy_* / build / claim_task / consume_ad_bubble / claim_offline.
//  - Director: hud_reveal, sim_paused, tutorial, grant_cash_floor,
//    show_ad_bubble / enable_ad_bubbles.
// Game raises level/build/galla/hire/processing task progress itself on
// purchase, and earned/billed progress on add_sale/add_reward, so other
// modules only need to report "served" (and "seated", see below).
//
// MENU EXPANSION (docs/v3-menu-expansion.md, 2026-10-20): LASSI (drink) and
// the KADAI (dish; docs/v3-station-menus.md, 2026-10-21, replaces the egg
// bhurji and dal makhani stations) are buildable stations after the
// tandoor. ORDER RULE: a seated traveller orders one item per menu group
// ("orders.groups": one DRINK, then one DISH once a dish station is built),
// picked by station "order_weight" among the group's built stations
// (pick_order; no random draw while a group has one option). Estimates and
// the HUD "/min" are demand-weighted by order_share(id) (1.0 for every built
// station while each group has one, i.e. the whole tutorial). can_build()
// also needs "requires_waiters"; next_build_id() / build_block_reason() feed
// the ghost pad, its price tag and the Daftar. Free-play analytics funnel
// (build_affordable / build_blocked / build_prompt) and Munshi-ji's one-off
// notes share the saved "notes" list; free_play_s counts foreground minutes
// after the tutorial (free_play_legacy: an old save, counted from its load).
//
// STATION MENUS (docs/v3-station-menus.md, 2026-10-21): every station has a
// "menu" of dishes (full dish id "<station>.<key>", e.g. "chai.coffee").
// Dish 1 is what it serves from the start; dishes 2+ unlock at their
// "from_level" (the station's milestone levels 25 / 50 / 100, so the
// milestone's price / level cost step and the new dish arrive together).
// A ticket's dish is rolled when the traveller sits down (roll_dish from
// Sim.order_rng): the newest unlocked dish gets menus.weight_newest, the
// older ones share the rest (menu_weights). Each dish's price_mult /
// cook_mult is a RAW relative factor; dish_eff() divides it by the unlocked
// mix's weighted mean, so the mean bill and the mean brew time of a station
// are EXACTLY price(id) and processing_time(id) in every unlock state (the
// HUD, the estimates, the ramp and tools/sim/pacing_v3.py do not move).
// dishes_unlocked() is 1 until the tutorial is done, whatever the level.
// Unlock bookkeeping: menu_seen (saved, default 1 per station) is bumped by
// _check_menu_unlocks() after a level purchase and emits menu_unlocked
// (NEW ON THE MENU pop, Munshi-ji's line, the prop on the station); it is
// initialised silently when the tutorial ends and on load, so only a live
// free-play unlock ever fires. product(id) = the newest unlocked dish (dish
// 1 by its "card_name", so the tutorial's chai sheet still reads DIESEL
// CHAI). KAAM kind "served_dish" counts serves of one dish; dish_counts
// (saved) feeds HISAAB's TOP DISH. An old save with bhurji / dal built loads
// as the kadai (load_game, _sanitize_task).
//
// WAITERS + SEATING (user change request 2026-10-19):
//  - Waiters carry cooked items from the counter pass to the seated
//    traveller. Per-waiter levels (like gallas): waiter_count() (start 1),
//    waiter_max() (3), waiter_level(i), waiter_speed_mult(i) (1.05^(lvl-1)),
//    waiter_walk_mult(i) (base_speed_ratio 1.65 x speed_mult = speed relative
//    to a traveller),
//    waiter_upgrade_cost(i) (6 x 1.2^(lvl-1)), waiter_hire_cost() (40, 120),
//    buy_waiter_upgrade(i), buy_waiter_hire(), signal waiter_changed().
//    (These buyers, buy_table and the galla buyers take an optional last
//    `source` for upgrade_bought: see UPGRADE_SOURCES.)
//    Every waiter getter/buyer takes an optional index; i < 0 (the default)
//    means waiter_pick() = the lowest-level waiter (ties: the first), so a
//    single no-index "UPGRADE WAITER" button still works. Per-waiter rows
//    and the Sim should pass the index.
//  - Seating: table_count() (start 2), table_max() (5), seats_total()
//    (4 per table set), table_cost() (30, 75, 180, then x2.4),
//    buy_table(), signal seating_changed(). Table index n (0-based) is built
//    when n < table_count(); the next ghost is index table_count().
//  - Sim reports: task_event("seated") when a traveller sits down,
//    task_event("served", {station}) when the waiter puts the item on the
//    table, report_food_wait(seconds) (seat -> served), report_traveller_lost()
//    (gave up waiting for a seat), and optionally report_seats(in_use,
//    waiting) - otherwise Game polls Sim.seats_in_use() / Sim.seats_waiting().
//  - HISAAB adds AVG FOOD WAIT ("avg_food_wait"), LOST ("lost") and SEATS
//    FULL ("seats_full" = share of the last minute every seat was busy).
//
// UX FIX (docs/ux_audit/build-contract.md §3, 2026-10-22):
//  - HUD "/min" (D4): rate_per_min() is now what the dhaba really takes in:
//    takings_estimate_per_min() = real_income_per_min()'s throughput formula
//    with the arrival term taken from the Sim's live arrival ramp
//    (Sim.arrivals_target, sampled every 0.5 s; RATE_LIVE_ARRIVALS), or, with
//    RATE_MODE "rolling", the measured sales of the last 60 s through an EMA.
//    The old sum of station capacities is capacity_per_min(): the station
//    sheet's MAX INCOME / HISAAB cards read it (rewards read it until 0.3.2;
//    since round 2 they read reward_rate_per_min(), see below).
//    real_income_per_min() is unchanged (offline pay reads it).
//  - bottleneck() / bottleneck_info() / station_limit(id): which stage limits
//    the travellers/min (arrivals, kitchen, gallas, waiters, seats) and the
//    station sheet's "Limit: <STAGE>" text.
//  - grant_cash_floor(amount, source) tops cash up VISIBLY (reward_added with
//    source "munshi_gift"); top-ups never count as earnings (no "earned"
//    task progress, no lifetime_earned).
//  - D5 FEATURES / feature_on(): managers, medals, shop and the Sikke counter
//    stay hidden (Sikke are still granted into the save). D7
//    vip_offer_visible(): the ₹299 offer only from session 2.
//  - D6 number format: num_format ("auto" / "indian" / "intl", saved) drives
//    Fmt.set_indian(); set_number_format() re-texts the tasks and re-emits
//    cash / rate. counters (saved): small named use counts (coach hands).
//
// ROUND 2 ECONOMY (0.3.3; docs/round2/economy-proposal.md §5-§9, owner
// decisions 2026-10-22; economy_v3.json "version" 4):
//  - Prices and curves: a milestone multiplies the price by
//    milestone_price_mult (1.3) and the Level Up cost by milestone_cost_mult
//    (1.8). A station's "price_step_late" is its price step from the first
//    milestone on (chai: 0.07 below L25, so the tutorial is unchanged) and
//    "level_cost_mult_late" its Level Up cost factor from there.
//  - DIFFICULTY DIAL (decision 3): difficulty_cost_mult() (eco
//    "difficulty.cost_mult", 1.0) multiplies every post-tutorial cost: Level
//    Up (chai only from L25), cook hires, speed upgrades (not chai's), builds
//    (not the tandoor), waiter hires from the 3rd waiter, waiter upgrades and
//    tables from the 4th (the "exempt_*" keys). Cashiers, prices, arrivals
//    and rewards never move. Every cost getter applies it, so the UI only
//    ever reads the getters.
//  - REWARDS ON REAL TAKINGS: reward_rate_per_min() = the HUD takings /min
//    without VIP (eco "rewards.basis" "real") sizes the wall ad, the chest,
//    the generated KAAM rewards and "earned" targets, and a card's
//    "reward_minutes". VIP doubles sales (and offline pay) only.
//  - RETURN FLOW (decision 2): offline pay only from offline.min_away_s
//    (600 s) away, at offline.rate (1/4) of real_income_per_min(), capped at
//    cap_hours (2 h); under min_away_s nothing is granted (the popup then
//    shows only for pay still unclaimed). offline_ad_allowed(): the x2 ad
//    button may show (from
//    offline.ad_min_away_s, 1800 s, away). _ad_wait_after_return(): no
//    wall-ad bubble for ad_bubble.first_delay_s (120 s) after a launch or a
//    resume. vip_offer_visible() is true at most once per session: UiRoot
//    calls mark_vip_offer_shown() when it opens the VIP variant.
//  - OLD SAVES: save_game() writes "eco" (the economy version). load_game()
//    converts a post-tutorial save from an older economy once
//    (_migrate_economy): levels, cooks, speed, waiters, tables, gallas,
//    dishes, card progress, sessions, VIP and stats are kept; cash is capped
//    at max(10 x reward_rate_per_min(), the next build's cost); pending
//    offline pay is dropped (the launch grants it again under the new rule);
//    the open cards' rewards are re-sized (a generated "earned" card also
//    gets a new target). economy_note_pending() is then true until
//    Munshi-ji's one-time "New prices!" line has been said (munshi_notes
//    calls mark_note(ECO_NOTE_SAID)). A save still in the tutorial only gets
//    its cards re-sized: the tutorial's money did not change.
//
// ROUND 2 STEP 2 (0.3.4; docs/round2/ui-proposal.md §3.2-§3.4 / §4, owner
// decisions 4 and 5, 2026-10-22):
//  - STAFF (one panel for waiters, cashiers and cooks). Roles are "waiters",
//    "cashiers", "cooks" (staff_role() also takes "waiter", "galla", "cook"...).
//    preview_hire(role, station = "") is a pure what-if of ONE more person:
//    the effect in seconds ("Food waits 12 s now. With 3 waiters: about
//    7 s.", "Bills wait 31 s now. With 2 cashiers: about 18 s.") and in
//    takings; best_hire() is the hire that helps most now (the red problem's
//    role, else the limiting stage's own hire, else the waiter the next build
//    waits on, else the best takings gain per rupee); staff_alert() drives
//    the STAFF badge (red "problem": an order visibly waiting on the pass for
//    a waiter, or a long bill line; green "hire": best_hire() is affordable)
//    and names the tab; staff_tab() is the tab STAFF opens on;
//    staff_status(role) is the tab's status line; buy_staff_hire(role,
//    station[, source]) buys through the usual buyers. The wait model (calibrated on
//    staged headless runs, 4 seeds): Sakasegawa's M/M/c queue wait x
//    STAFF_QUEUE_V on the live arrivals (the Sim's ramp follows the
//    bottleneck capacity, so the arrivals after a hire scale with the
//    throughput), anchored on the MEASURED food / bill waits
//    (report_food_wait / report_galla_wait EMAs), the orders waiting on the
//    pass and the bill line standing now. Results are cached for half a
//    second (any purchase drops the cache), so the UI may poll freely.
//  - PER-ELEMENT HUD REVEAL (replaces the linear hud_reveal >= 5 / 6 for the
//    HUD extras; hud_reveal itself still drives the money pill and "/min"):
//    the notes "hud_staff", "hud_build", "hud_tasks", "hud_chest",
//    "hud_stats", "hud_gear" in the saved notes list. reveal_hud(key) marks
//    one (signal hud_element_revealed), hud_revealed(key) reads it (keys may
//    also be "staff" or the HUD ids "staff_button", "build_button",
//    "task_bar", "stats_button", "settings_button"). The Director reveals
//    STAFF (cashier beat) and BUILD (L16) itself, and may reveal the task
//    strip early (its first claimable task); Game reveals the rest from
//    the state (_check_reveals): the tutorial's end -> STAFF, BUILD and the
//    gear; the first finished task after the tutorial -> the task strip; the
//    3rd claim -> the chest; the kadai built -> STATS. MIGRATION (after the
//    economy migration): a save written before 0.3.4 (no REVEAL_NOTES_V note)
//    keeps every control it had: hud_reveal >= 6 -> all six; 5 -> the task
//    strip; a second cashier already hired -> STAFF (its cashier beat is
//    behind it). New and migrated saves carry REVEAL_NOTES_V ("hud_v2").
//
// CORE AND FEEL (W1-CORE, docs/core-and-feel/build-plan.md rev 2, 2026-11-01):
//  - C2.1 the door line never gives up (seating.give_up_s 0 -> INF);
//    report_passed_by() counts riders of vehicles that drove past a full
//    dhaba (quiet "passed" stat; LOST reads 0); preview_table() what-if.
//  - C3.3 spend(amount, what) emits cash_spent(amount, what).
//  - C3.1 live_caps() (Sim.capacity_estimate() every 0.5 s); for 4 s after a
//    hire, table, cashier or signboard purchase the live arrivals are sampled
//    every 0.25 s and "/min" re-emits on a 0.5 % move.
//  - C3.4 trays: waiter_tray_orders(i) = 1 + waiters.tray_levels reached;
//    waiter_capacity_per_min() x the mean tray factor.
//  - C3.5 / C6.2 showcase: the next menus.showcase_tickets tickets of a
//    counter are its new dish (or the special); take_fan_due(), fan_models().
//  - C4.4 the launch pop-up budget (session field, survives a scene reload).
//  - C5.1 chai's price step ramps 0.07 -> price_step_late over L13 -> L40.
//  - C5.3 the highway signboard (arrival cap + 1.5/min per level).
//  - C6.1 / C6.3 promotions: renovate() (Family Dhaba, prices x2, the AC hall
//    layout "family") and move_highway("nh48") (a location overlay of the
//    economy, prices x3); one reset path (_promote_reset), then the signal
//    promoted(kind, count) and main3 reloads the scene.
//  - Module registry (SYSTEM_PATHS): readout, special, event, delegation and
//    offers live in scripts/v3/core/*.gd; Game delegates to them by name with
//    a fallback when a module file is missing, saves their state under "sys".

import { absf, bindv, bool, call_deferred, clampf, clampi, Color, dclear, ddup, dempty, derase, dget, dhas,
  DirAccess, DisplayServer, dkeys, dvalues, exp, FileAccess, float, floorf, fmt, fposmod, GObject, idiv, INF,
  int, is_bool, is_dict, is_instance_valid, is_int, is_num, is_str, JSON_, lerpf, load, log, maxf, maxi,
  minf, mini, Node, NOTIFICATION_APPLICATION_FOCUS_OUT, NOTIFICATION_APPLICATION_PAUSED,
  NOTIFICATION_APPLICATION_RESUMED, NOTIFICATION_EXIT_TREE, NOTIFICATION_WM_CLOSE_REQUEST,
  NOTIFICATION_WM_GO_BACK_REQUEST, OK, OS, pow, print, ProjectSettings, push_error, push_warning,
  ResourceLoader, roundf, Script, snappedf, sqrt, str, Time, TranslationServer, TYPE_BOOL, typeof_, unbind,
  Vector2, Vector3 } from '../../gd/index.js';
import { Ads, Analytics } from '../autoload.js';
import { Fmt } from '../v3/core/fmt.js';
import { StationNode } from '../v3/world/station_node.js';
import { Traveller } from '../v3/world/traveller.js';

// D5: features that are not shipped yet stay hidden (Sikke are still granted into the save).
const FEATURES = {"managers": false, "medals": false, "shop": false, "sikke": false};
// D4 HUD "/min" source, fixed by the A8.2 measurement (contract 3.1.3): "estimate" or "rolling".
const RATE_MODE = "estimate";
// true: the estimate's arrival term is the Sim's live arrival ramp (Sim.arrivals_target).
const RATE_LIVE_ARRIVALS = true;
const RATE_BUCKET_S = 5.0; // rolling actual: 12 buckets x 5 s = 60 s
const RATE_BUCKETS = 12;
// measured_income_per_min() is -1 until this many unpaused seconds of sales exist.
const RATE_MIN_SAMPLE_S = 30.0;
// "rolling" mode: EMA time constant of the shown measured rate (s).
const RATE_EMA_S = 20.0;
// _sample_stats re-emits rate_changed when rate_per_min() moved more than this.
const RATE_EMIT_REL = 0.02;
// bottleneck(): rates within this share of the minimum count as a tie.
const BOTTLENECK_TIE = 0.01;
// Tie order (first wins) and the label of each stage.
const BOTTLENECK_ORDER = ["waiters", "seats", "gallas", "kitchen", "arrivals"];
const BOTTLENECK_LABELS = {"arrivals": "TRAVELLERS", "gallas": "CASHIERS", "waiters": "WAITERS", "seats": "SEATS"};
// station_limit(): a station within this factor of the throughput is "the limit" itself.
const LIMIT_SLACK = 1.10;
const NUM_FORMATS = ["auto", "indian", "intl"];

const SAVE_PATH = "user://save3.json";
// Audit 4 Dec 2026 (A1, A2): the save before the last one. load_game() uses
// it when SAVE_PATH is there but cannot be read.
const SAVE_BACKUP_PATH = "user://save3.json.bak";
// An unreadable SAVE_PATH is moved here, so a fresh game never overwrites it.
const SAVE_BROKEN_PATH = "user://save3.json.broken";
// Test builds (4 Nov): a debug build whose project setting TEST_RESET_SETTING
// holds a tag deletes the save ONCE, on its first launch, so testers who
// install over an old build start fresh (load_game; a marker file
// user://test_reset_<tag> remembers it). Empty in the project: no effect,
// and never in a release build.
const TEST_RESET_SETTING = "dhaba_rush/debug/test_reset_tag";
const SAVE_VERSION = 3;
// Round 2: the economy version of the normalised economy (economy_v3.json
// "version" 4). A save whose "eco" is lower is converted once (_migrate_economy).
const ECO_NORMALISED = 4;
// notes: this save was converted to the normalised economy (set once).
const ECO_NOTE_MIGRATED = "eco4_migrated";
// notes: Munshi-ji's "New prices!" line (script_lines "eco4_reset") was said.
const ECO_NOTE_SAID = "eco4_reset";
const ECONOMY_PATH = "res://data/economy_v3.json";
const AUTOSAVE_SECONDS = 10.0;
const SAVE_DEBOUNCE = 1.5; // purchases save shortly after the last tap
const STATS_SAMPLE_SECONDS = 0.5;
// W4-FIX-core (C2.1 / C2.6): the arrival-room gate as a rate for the readout.
// = Sim.DOOR_LINE_PLACES and Sim.BUS_MIN_ROOM (frozen literals, plan rule 5).
const ROOM_DOOR_PLACES = 7;
const ROOM_SLACK = 2;
// A snapshot every ROOM_SNAP_S of sim time; the rate is measured over the
// last ROOM_WINDOW_S (at least ROOM_MIN_WINDOW_S and ROOM_MIN_ARRIVALS
// arrivals), from ROOM_WARMUP_S of free play in a scene on (the arrival
// ramp's cold start would read the room too small).
const ROOM_SNAP_S = 5.0;
const ROOM_WINDOW_S = 240.0;
const ROOM_MIN_WINDOW_S = 180.0;
const ROOM_MIN_ARRIVALS = 20;
const ROOM_WARMUP_S = 120.0;
// The measured hold time is smoothed with this time constant (buses make the
// window's arrivals lumpy); a table changes the places at once.
const ROOM_HOLD_TAU_S = 90.0;
const STATS_EMA_SECONDS = 20.0;
const SEATS_WINDOW_SECONDS = 60.0; // SEATS FULL / LOST look back this far
const SEAT_SAMPLES = 120; // SEATS_WINDOW_SECONDS / STATS_SAMPLE_SECONDS
const LOST_RING = 32;
const SEAT_PUSH_FRESH = 2.0; // s a report_seats() push overrides polling

// hud_reveal levels (spec 4.1 reveal order).
const HUD_NONE = 0;
const HUD_PILL = 1; // empty 1-row money pill (t = 0)
const HUD_MONEY = 2; // money value (first sale)
const HUD_RATE = 3; // "/min" row + Sikke pill (first station sheet)
const HUD_MANAGER = 4; // Munshi-ji portrait + Tamgha buttons
const HUD_TASKS = 5; // KAAM task bar
const HUD_FULL = 6; // HISAAB, DUKAAN, build hammer, settings

// Round 2 step 2: per-element HUD reveal notes (saved in `notes`).
// Core and feel C2.6: "hud_meter" (the four-row bottleneck readout) is
// revealed when the tutorial is done (the Director may reveal it earlier).
const HUD_ELEMENTS = ["hud_staff", "hud_build", "hud_tasks", "hud_chest", "hud_stats", "hud_gear", "hud_meter",
    "hud_phone"];
// Other names a caller may use for them (the HUD's own ids, short words).
const HUD_ELEMENT_ALIAS = {
  "meter": "hud_meter",
  "staff": "hud_staff", "staff_button": "hud_staff",
  "build": "hud_build", "build_button": "hud_build",
  "tasks": "hud_tasks", "task_bar": "hud_tasks", "task_strip": "hud_tasks",
  "chest": "hud_chest",
  "stats": "hud_stats", "stats_button": "hud_stats",
  "gear": "hud_gear", "settings": "hud_gear", "settings_button": "hud_gear",
  "phone": "hud_phone", "phone_button": "hud_phone",
};
// A save that carries this note was written with per-element reveals (0.3.4+).
const REVEAL_NOTES_V = "hud_v2";
// The 3rd task claim brings the chest icon (ui-proposal §3.3).
const REVEAL_CHEST_CLAIMS = 3;
// The kadai brings STATS to the HUD (owner decision 5).
const REVEAL_STATS_STATION = "kadai";

// Round 2 step 2: STAFF roles, the Game stage each one feeds and back.
const STAFF_ROLES = ["waiters", "cashiers", "cooks"];
const STAFF_ROLE_ALIAS = {
  "waiters": "waiters", "waiter": "waiters", "waiter_hire": "waiters",
  "cashiers": "cashiers", "cashier": "cashiers", "galla": "cashiers", "gallas": "cashiers", "galla_hire": "cashiers",
  "cooks": "cooks", "cook": "cooks", "kitchen": "cooks", "hire": "cooks",
};
const ROLE_STAGE = {"waiters": "waiters", "cashiers": "gallas", "cooks": "kitchen"};
const STAGE_ROLE = {"waiters": "waiters", "gallas": "cashiers", "kitchen": "cooks"};
// Queue model (preview_hire, calibrated on staged headless runs, 4 seeds):
// utilisation is capped here (a closed dhaba never runs away), Sakasegawa's
// M/M/c wait is scaled by STAFF_QUEUE_V (the ramp keeps arrivals regular),
// and the no-queue food wait is the cooking + STAFF_FLOOR_TRIP_K trips.
const STAFF_RHO_MAX = 0.9;
const STAFF_QUEUE_V = 0.2;
const STAFF_FLOOR_TRIP_K = 1.0;
// The arrival ramp runs the limiting stage at about this share of its rate
// (Sim RAMP_K x ramp_station_k); used only when the Sim has no live ramp yet.
const STAFF_RHO_DEFAULT = 0.85;
// Red "!" (problem), what the player sees: a whole order waiting this long
// on the pass for a waiter (the plates' wait rings show from 6 s); without
// plate data, the measured food wait this far over its floor while the
// waiters are the limit; a bill line this deep per counter (or this long a
// line wait) while the cashiers are the limit, or the HARD depth anyway.
const STAFF_PROBLEM_PLATE_S = 6.0;
const STAFF_PROBLEM_FOOD_Q = 3.0;
const STAFF_PROBLEM_BILL_S = 3.0;
const STAFF_PROBLEM_LINE = 2.0;
const STAFF_PROBLEM_LINE_HARD = 3.0;
// staff_status("waiters") reads "slow" while an order has waited this long
// on the pass, or the food wait is this far over its floor while the
// waiters are the limit.
const STAFF_STATUS_SLOW_S = 2.0;
// ...or this far over its floor whatever the limit, so "22 s · fine" never
// sits above a HIRE card promising 13 s (owner review 2026-10-22).
const STAFF_STATUS_SLOW_OVER_FLOOR_S = 5.0;
// Hysteresis: the symptom must hold this long to light the badge, and be
// gone this long to clear it; after a hire of that role the badge stays off
// for STAFF_HIRE_GRACE_S while the measured waits catch up.
const STAFF_ALERT_ON_S = 3.0;
const STAFF_ALERT_OFF_S = 8.0;
const STAFF_HIRE_GRACE_S = 20.0;
// best_hire() "gain": a hire that is not the limit's own fix must add at
// least this share of the takings.
const STAFF_GAIN_MIN = 0.03;
// preview_hire() / staff_status() results are reused for this many game
// seconds and best_hire() for STAFF_BEST_CACHE_S (each costs ~1 ms on a
// desktop: several what-if passes over the stage rates); any purchase, build,
// hire or VIP change drops them at once (_staff_ver). "affordable" is always
// fresh.
const STAFF_CACHE_S = 0.5;
const STAFF_BEST_CACHE_S = 2.0;

const TASK_ABS_KINDS = ["level", "build", "galla_level", "hire", "processing", "tables", "waiters", "waiter_level"];

// Core and feel: the game modules (build plan 2.2). Each file is optional:
// a missing one leaves its Game delegations on their fallbacks.
const SYSTEM_PATHS = {
  "readout": "res://scripts/v3/core/readout.gd",
  "special": "res://scripts/v3/core/daily_special.gd",
  "event": "res://scripts/v3/core/baraat_event.gd",
  "delegation": "res://scripts/v3/core/delegation.gd",
  "offers": "res://scripts/v3/core/offers.gd",
  "story": "res://scripts/v3/core/story.gd",
  "visits": "res://scripts/v3/core/visits.gd",
  "watch": "res://scripts/v3/core/night_watch.gd",
  "gift": "res://scripts/v3/core/daily_gift.gd",
  "year": "res://scripts/v3/core/year.gd",
  "staff": "res://scripts/v3/core/staff_records.gd",
  "stars": "res://scripts/v3/core/recipe_stars.gd",
  "hotel": "res://scripts/v3/core/hotel.gd",
  "izzat": "res://scripts/v3/core/izzat.gd",
  "branch": "res://scripts/v3/core/branch.gd",
};
// C2.1: drive-pasts remembered for passed_last_min() (riders per vehicle).
const PASS_RING = 64;
// Visit mode (docs/visits step 2): see the "visit mode" block.
const VISIT_AWAY_CAP_S = 180.0;
// C2.1: analytics "vehicle_drove_past" at most once per this many seconds.
const PASS_EVENT_S = 60.0;
// C3.1: after a staff, table or signboard purchase, the live arrivals are
// sampled every FAST_RATE_STEP_S for FAST_RATE_S and "/min" re-emits on a
// FAST_RATE_EMIT_REL move.
const FAST_RATE_S = 4.0;
const FAST_RATE_STEP_S = 0.25;
const FAST_RATE_EMIT_REL = 0.005;
// C6.1 / C6.3: the first location (old saves and unknown ids load here).
const LOCATION_HOME = "nh44";
// Old-save migration (bhurji / dal -> kadai): the ids of the retired
// stations and their KAAM defs.
const LEGACY_STATIONS = {"bhurji": "kadai", "dal": "kadai"};
const LEGACY_TASK_IDS = {
  "build_bhurji": "build_kadai", "bhurji_serve30": "kadai_serve30", "bhurji_l25": "kadai_l25", "bhurji_hire2": "kadai_hire2",
  "build_dal": "build_kadai", "dal_serve30": "kadai_serve30", "dal_l25": "kadai_l25", "dal_hire2": "kadai_hire2",
};
const FUNNEL_SECONDS = 0.5;
// Dhaba growth (6 Nov, docs/growth/plan.md; saved "stage"): 0 the chai cart,
// 1 the tin shack, 2 the dhaba (today's building; the Family Dhaba and the
// highway moves come after it). Every Layout3 position is the same at every
// stage: only the models the world draws and what can be built, hired or
// bought change (economy "growth"). A save without the key is a dhaba.
const STAGE_IDS = ["cart", "shack", "dhaba"];
const STAGE_DHABA = 2;
// Dhaba growth step 3 (6 Nov; saved "build_job"): a timed construction,
// {kind: "shack" | "dhaba" | "renovation" | "move", target: the highway of a
// move, done: s built so far, dur: s, paid}. The old place keeps trading
// while it runs; it counts while the game runs (_process delta) and the
// launch adds the time away (the offline pay's _load_away), so it can finish
// while the game is closed (checked on launch, before the scene is built); a
// rewarded ad finishes it at once (finish_build_job_now). {} = none.
const BUILD_KINDS = ["shack", "dhaba", "renovation", "move"];

// Core and feel 2.8 (C3.1): where a staff or table purchase was made, sent
// as upgrade_bought's `source` (a custom field, map_money §4): "world_card"
// (the 2-tap card in the world), "staff" (the STAFF panel) or "chip" (the
// card opened by the NEXT chip). The buyers below take it as an optional
// last argument; "" or any other value sends no source (old callers).
const UPGRADE_SOURCES = ["world_card", "staff", "chip"];

// ================================================================ core and feel: promotions (C6.1, C6.3)
// Carry-over lists (English msgids, build plan 5.1; the UI translates them
// and fills {mult} with the "mult_after" value).
const RENO_KEEPS = ["Every dish on the menu", "PRICES ×{mult} FOREVER", "Raju, Pinky and the team come with you",
    "Your cash", "Your signboard", "VIP and No Ads", "Tasks and the chest", "Rani's help"];
const RENO_RESETS = ["Counter levels go back to 1", "You start with 1 waiter, 1 cashier and 1 cook per counter",
    "Tables go back to 3: 2 in the dhaba, 1 in the new hall"];
const RENO_ADDS = ["AC family hall: 3 more tables", "A 4th waiter", "Signboard up to level 6"];
const RENO_HONEST = "Takings start lower and pass today's within about 10 minutes.";
const MOVE_KEEPS = ["PRICES ×{mult} FOREVER", "Raju, Pinky and the team come with you", "Your cash",
    "The AC family hall", "VIP and No Ads", "Tasks and the chest", "Rani's help"];
// Stage 5: the move in a year game.
const YEAR_MOVE_KEEPS = ["PRICES ×{mult} FOREVER", "Raju and the team come with you", "Your cash",
  "Junior partners, recipe stars and Izzat", "The AC family hall", "VIP and No Ads"];
const YEAR_MOVE_RESET_LAST = "The signboard and the hotel start again";
const YEAR_MOVE_ADDS = ["Pinky stays to run the old dhaba. It keeps earning for you."];
const MOVE_RESETS = ["A Rajasthani menu: 16 dishes to unlock", "Tandoor, lassi and kadai to build again",
    "You start with 1 waiter, 1 cashier and 1 cook per counter", "Counter levels go back to 1",
    "Tables go back to 3", "The signboard starts again"];
const MOVE_ADDS = {"nh48": ["A second dhaba on the Jaipur highway, with a Rajasthani menu."]};
// Lock reasons (msgids of build plan 5.1) by reason code.
const PROMO_REASON_TEXT = {
  "building": "Building now",
  "dishes": "Opens when all 16 dishes are on the menu",
  "renovate": "Opens after the Family Dhaba, with every counter at Lv 100",
  "counters": "Opens after the Family Dhaba, with every counter at Lv 100",
  "cash": "Save {money}",
};

export class GameAutoload extends Node {
  constructor() {
    super();
    this.add_signals('cash_changed'); // (cash: float)
    // Visit mode: the dhaba in Game was swapped (true = a friend's is in, false =
    // the player's own is back). Main3 reloads the scene, as for `promoted`.
    this.add_signals('visit_changed'); // (on: bool)
    this.add_signals('sikke_changed'); // (n: int)
    this.add_signals('rate_changed'); // (per_min: float)
    this.add_signals('station_changed'); // (id: String)
    this.add_signals('galla_changed'); // (index: int)
    this.add_signals('building_built'); // (id: String)
    this.add_signals('tasks_changed'); // ()
    this.add_signals('task_completed'); // (slot: int)
    this.add_signals('task_claimed'); // (slot: int, reward: float)
    this.add_signals('vip_changed'); // (on: bool)
    this.add_signals('hud_reveal_changed'); // (level: int)
    this.add_signals('offline_earnings_ready'); // (amount: float, seconds: float)
    // Extras (beyond docs/v3-architecture.md):
    // Emitted just BEFORE cash_changed when a task/ad/chest/offline reward is
    // credited, so the HUD can hold that part back for its chunked count-up (J12).
    this.add_signals('reward_added'); // (amount: float, source: String)
    this.add_signals('ad_bubble_changed'); // (visible: bool)
    this.add_signals('sim_paused_changed'); // (paused: bool)
    this.add_signals('remove_ads_changed'); // (on: bool)
    // Waiters / seating (design 2026-10-19). waiter_changed and seating_changed
    // carry NO arguments (any hire, upgrade, table or reset); the extras below
    // carry the index for world FX (pop-in, J18 build FX at the ghost spot).
    this.add_signals('waiter_changed'); // ()
    this.add_signals('seating_changed'); // ()
    this.add_signals('waiter_hired'); // (index: int)
    this.add_signals('waiter_upgraded'); // (index: int)
    this.add_signals('table_added'); // (index: int)
    this.add_signals('traveller_lost'); // (total_session: int)
    // Station menus: dish `dish_id` (full id, e.g. "chai.coffee") just joined
    // `station_id`'s menu in free play (a live milestone unlock, never on load).
    this.add_signals('menu_unlocked'); // (station_id: String, dish_id: String)
    // UX fix D6: the number format changed (true = Indian lakh / crore).
    this.add_signals('number_format_changed'); // (indian: bool)
    // Round 2 step 2: one HUD element was revealed for good (key = one of
    // HUD_ELEMENTS, e.g. "hud_staff"); the HUD plays its burst.
    this.add_signals('hud_element_revealed'); // (key: String)
    // Round 2 step 2: staff_alert() changed kind, tab or station.
    this.add_signals('staff_alert_changed'); // (alert: Dictionary)
    // Core and feel (build plan 2.4). cash_spent: after every deduction of
    // spend() (`what`: "level:<id>", "hire:<id>", "speed:<id>", "build:<id>",
    // "galla_up:<i>", "galla_hire", "waiter_up:<i>", "waiter_hire", "table",
    // "signboard", "renovate", "move:<loc>").
    this.add_signals('cash_spent'); // (amount: float, what: String)
    // A renovation ("renovation") or a move ("move") reset the dhaba; main3
    // reloads the scene. Nothing else is emitted into the old scene.
    this.add_signals('promoted'); // (kind: String, count: int)
    // Dhaba growth step 3 (6 Nov): a timed construction started ("shack", "dhaba",
    // "renovation", "move") or ended ("").
    this.add_signals('build_job_changed'); // (kind: String)
    this.add_signals('signboard_changed'); // (level: int)
    this.add_signals('waiter_tray_changed'); // (index: int, orders: int)
    this.add_signals('showcase_started'); // (station_id: String, dish_id: String)
    // Emitted by the offers module (scripts/v3/core/offers.gd).
    this.add_signals('ad_pending_paid'); // (amount: float)
    this.add_signals('starter_paid'); // (amount: float)
    // Emitted by the special / event / delegation modules.
    this.add_signals('special_changed'); // (dish_id: String)
    this.add_signals('event_changed'); // ()
    // 8 Dec: the CHOWKIDAR's level changed (module "watch": the away limit).
    this.add_signals('watch_changed'); // (level: int)
    // 8 Dec: the daily gift became ready or was claimed (module "gift").
    this.add_signals('gift_changed'); // ()
    // Year one, Stage 1 (17 Dec): the month, its goals or its done flag changed
    // (module "year").
    this.add_signals('year_changed'); // ()
    // Year one, Stage 2 (17 Dec): a worker's hearts, the staff moment or the
    // festival bonus changed (module "staff").
    this.add_signals('staff_changed'); // ()
    // Year one, Stage 3 (17 Dec): dish `dish_id` earned recipe star `stars`
    // (module "stars").
    this.add_signals('star_earned'); // (dish_id: String, stars: int)
    // Year one, Stage 4 (22 Dec): the hotel opened or a room changed / the night's
    // pay landed at dawn (module "hotel"); Izzat or a perk changed (module "izzat").
    this.add_signals('hotel_changed'); // ()
    this.add_signals('hotel_paid'); // (amount: float, guests: float)
    this.add_signals('izzat_changed'); // ()
    // Year one, Stage 5 (23 Dec): the old dhaba sent its money (module "branch").
    this.add_signals('branch_changed'); // ()
    this.add_signals('delegation_changed'); // (key: String)
    this.add_signals('task_auto_claimed'); // (slot: int, reward: float)
    // Story (4 Nov): a message from Simran arrived on the phone (module "story").
    this.add_signals('phone_message'); // (id: String)
  }

  static FEATURES = FEATURES;
  static RATE_MODE = RATE_MODE;
  static RATE_LIVE_ARRIVALS = RATE_LIVE_ARRIVALS;
  static RATE_BUCKET_S = RATE_BUCKET_S;
  static RATE_BUCKETS = RATE_BUCKETS;
  static RATE_MIN_SAMPLE_S = RATE_MIN_SAMPLE_S;
  static RATE_EMA_S = RATE_EMA_S;
  static RATE_EMIT_REL = RATE_EMIT_REL;
  static BOTTLENECK_TIE = BOTTLENECK_TIE;
  static BOTTLENECK_ORDER = BOTTLENECK_ORDER;
  static BOTTLENECK_LABELS = BOTTLENECK_LABELS;
  static LIMIT_SLACK = LIMIT_SLACK;
  static NUM_FORMATS = NUM_FORMATS;

  static SAVE_PATH = SAVE_PATH;
  static TEST_RESET_SETTING = TEST_RESET_SETTING;
  static SAVE_VERSION = SAVE_VERSION;
  static ECO_NORMALISED = ECO_NORMALISED;
  static ECO_NOTE_MIGRATED = ECO_NOTE_MIGRATED;
  static ECO_NOTE_SAID = ECO_NOTE_SAID;
  static ECONOMY_PATH = ECONOMY_PATH;
  static AUTOSAVE_SECONDS = AUTOSAVE_SECONDS;
  static SAVE_DEBOUNCE = SAVE_DEBOUNCE;
  static STATS_SAMPLE_SECONDS = STATS_SAMPLE_SECONDS;
  static ROOM_DOOR_PLACES = ROOM_DOOR_PLACES;
  static ROOM_SLACK = ROOM_SLACK;
  static ROOM_SNAP_S = ROOM_SNAP_S;
  static ROOM_WINDOW_S = ROOM_WINDOW_S;
  static ROOM_MIN_WINDOW_S = ROOM_MIN_WINDOW_S;
  static ROOM_MIN_ARRIVALS = ROOM_MIN_ARRIVALS;
  static ROOM_WARMUP_S = ROOM_WARMUP_S;
  static ROOM_HOLD_TAU_S = ROOM_HOLD_TAU_S;
  static STATS_EMA_SECONDS = STATS_EMA_SECONDS;
  static SEATS_WINDOW_SECONDS = SEATS_WINDOW_SECONDS;
  static SEAT_SAMPLES = SEAT_SAMPLES;
  static LOST_RING = LOST_RING;
  static SEAT_PUSH_FRESH = SEAT_PUSH_FRESH;

  static HUD_NONE = HUD_NONE;
  static HUD_PILL = HUD_PILL;
  static HUD_MONEY = HUD_MONEY;
  static HUD_RATE = HUD_RATE;
  static HUD_MANAGER = HUD_MANAGER;
  static HUD_TASKS = HUD_TASKS;
  static HUD_FULL = HUD_FULL;

  static HUD_ELEMENTS = HUD_ELEMENTS;
  static HUD_ELEMENT_ALIAS = HUD_ELEMENT_ALIAS;
  static REVEAL_NOTES_V = REVEAL_NOTES_V;
  static REVEAL_CHEST_CLAIMS = REVEAL_CHEST_CLAIMS;
  static REVEAL_STATS_STATION = REVEAL_STATS_STATION;

  static STAFF_ROLES = STAFF_ROLES;
  static STAFF_ROLE_ALIAS = STAFF_ROLE_ALIAS;
  static ROLE_STAGE = ROLE_STAGE;
  static STAGE_ROLE = STAGE_ROLE;
  static STAFF_RHO_MAX = STAFF_RHO_MAX;
  static STAFF_QUEUE_V = STAFF_QUEUE_V;
  static STAFF_FLOOR_TRIP_K = STAFF_FLOOR_TRIP_K;
  static STAFF_RHO_DEFAULT = STAFF_RHO_DEFAULT;
  static STAFF_PROBLEM_PLATE_S = STAFF_PROBLEM_PLATE_S;
  static STAFF_PROBLEM_FOOD_Q = STAFF_PROBLEM_FOOD_Q;
  static STAFF_PROBLEM_BILL_S = STAFF_PROBLEM_BILL_S;
  static STAFF_PROBLEM_LINE = STAFF_PROBLEM_LINE;
  static STAFF_PROBLEM_LINE_HARD = STAFF_PROBLEM_LINE_HARD;
  static STAFF_STATUS_SLOW_S = STAFF_STATUS_SLOW_S;
  static STAFF_STATUS_SLOW_OVER_FLOOR_S = STAFF_STATUS_SLOW_OVER_FLOOR_S;
  static STAFF_ALERT_ON_S = STAFF_ALERT_ON_S;
  static STAFF_ALERT_OFF_S = STAFF_ALERT_OFF_S;
  static STAFF_HIRE_GRACE_S = STAFF_HIRE_GRACE_S;
  static STAFF_GAIN_MIN = STAFF_GAIN_MIN;
  static STAFF_CACHE_S = STAFF_CACHE_S;
  static STAFF_BEST_CACHE_S = STAFF_BEST_CACHE_S;

  static TASK_ABS_KINDS = TASK_ABS_KINDS;

  static SYSTEM_PATHS = SYSTEM_PATHS;
  static PASS_RING = PASS_RING;
  static VISIT_AWAY_CAP_S = VISIT_AWAY_CAP_S;
  static PASS_EVENT_S = PASS_EVENT_S;
  static FAST_RATE_S = FAST_RATE_S;
  static FAST_RATE_STEP_S = FAST_RATE_STEP_S;
  static FAST_RATE_EMIT_REL = FAST_RATE_EMIT_REL;
  static LOCATION_HOME = LOCATION_HOME;

  eco = {};
  // C6.3: the economy as loaded from ECONOMY_PATH; eco = this with the current
  // location's station overlay applied (_apply_location).
  _base_eco = {};

  _cash_v = 100.0;
  get cash() { return this._cash_v; }
  set cash(value) {
    this._cash_v = value;
    this.cash_changed.emit(this._cash_v);
  }

  _sikke_v = 30;
  get sikke() { return this._sikke_v; }
  set sikke(value) {
    this._sikke_v = maxi(0, value);
    this.sikke_changed.emit(this._sikke_v);
  }

  _vip_v = false;
  get vip() { return this._vip_v; }
  set vip(value) {
    if (this._vip_v === value) {
      return;
    }
    this._vip_v = value;
    this.vip_changed.emit(this._vip_v);
    this.rate_changed.emit(this.rate_per_min());
  }

  _remove_ads_v = false;
  get remove_ads() { return this._remove_ads_v; }
  set remove_ads(value) {
    if (this._remove_ads_v === value) {
      return;
    }
    this._remove_ads_v = value;
    this.remove_ads_changed.emit(this._remove_ads_v);
    this.rate_changed.emit(this.rate_per_min());
  }

  // Freezes service timers and traveller path progress (traffic keeps running).
  _sim_paused_v = false;
  get sim_paused() { return this._sim_paused_v; }
  set sim_paused(value) {
    if (this._sim_paused_v === value) {
      return;
    }
    this._sim_paused_v = value;
    this.sim_paused_changed.emit(this._sim_paused_v);
  }

  // 0..6, see HUD_* constants. The Director owns it; Game only bumps it to
  // HUD_MONEY on the first sale.
  _hud_reveal_v = HUD_PILL;
  get hud_reveal() { return this._hud_reveal_v; }
  set hud_reveal(value) {
    let v = clampi(value, HUD_NONE, HUD_FULL);
    if (v === this._hud_reveal_v) {
      return;
    }
    this._hud_reveal_v = v;
    this.hud_reveal_changed.emit(this._hud_reveal_v);
    this.request_save();
  }

  // Director-owned tutorial state (saved as-is). Game reads only "done".
  tutorial = {};
  sessions = 0;
  lifetime_earned = 0.0;
  sales_total = 0;
  served_total = 0;
  claims_total = 0;
  pending_offline = 0.0;
  offline_seconds = 0.0;
  // 3 slot dicts: {id, kind, station, galla, text, progress, target, reward, done, money}
  tasks = [];
  // Wall-ad bubbles appear on their own once this is on (Director turns it on
  // when the tutorial ad chain ends; tutorial.done also enables it).
  ad_bubbles_auto = false;

  _st = {}; // station id -> {"built", "level", "employees", "proc"}
  gallas = []; // level per galla counter (index 0 = Munna)
  waiters = []; // level per waiter (index 0 = Raju)
  table_sets = 2; // built table sets (each = 1 table + 2 charpais = 4 seats)
  seated_total = 0; // travellers who sat down (lifetime)
  lost_total = 0; // travellers who gave up waiting for a seat (lifetime)
  lost_session = 0; // same, this session (HISAAB "LOST")
  // One-off markers (saved "notes"): Munshi-ji's free-play lines
  // ("afford_<id>", "need_waiters_lassi", "need_waiters_kadai", "dish_<id>")
  // and the analytics funnel's once-only events ("evt_afford_<id>",
  // "evt_blocked_<id>").
  notes = [];
  // Station menus (saved "menu_seen"): dishes the player has been shown as
  // unlocked per station (default 1 = dish 1 only). _check_menu_unlocks emits
  // menu_unlocked while it is below dishes_unlocked(id).
  menu_seen = {};
  // Station menus (saved "dish_counts"): items served per full dish id
  // (HISAAB "TOP DISH").
  dish_counts = {};
  static LEGACY_STATIONS = LEGACY_STATIONS;
  static LEGACY_TASK_IDS = LEGACY_TASK_IDS;
  // Foreground seconds of play since the tutorial ended (saved "free_play_s").
  free_play_s = 0.0;
  // Day / night cycle phase 0..1 (0 = dawn; saved "day_phase", default and
  // migration = economy "daynight.day_phase", bright day). DayNight drives it.
  day_phase = 0.25;
  // The save had no "free_play_s" (written before the menu expansion): its
  // free-play minutes count from that load (saved "free_play_legacy").
  free_play_legacy = false;
  static FUNNEL_SECONDS = FUNNEL_SECONDS;
  _funnel_t = 0.0;
  _foreground = true;

  _task_used = {}; // sequence ids already handed out
  _task_gen = 0;
  _tasks_dirty = false;
  _chest_claims = 0;

  _ad_visible = false;
  _ad_reward = 0.0;
  _ad_left = 0.0;
  _ad_life = 12.0;
  _ad_loop = false;
  _ad_next_in = 0.0;
  _ad_session_count = 0;
  _ad_auto_was = false;
  _vip_offer_shown = false; // Round 2: the VIP variant at most once per session
  // Round 2: what this launch's economy conversion did ({} = none):
  // {"from": old eco version, "cash_before", "cash_after", "tutorial_done"}.
  eco_migrated = {};

  _loaded = false;
  // Visit mode (docs/visits step 2): true while Game holds a friend's dhaba.
  // _visit_home = the player's own save dictionary, kept in memory for the way
  // back (the disk copy is the same, written just before the swap).
  _visiting = false;
  _visit_home = {};
  _visit_info = {}; // {code, summary} of the dhaba being visited
  _visit_since = 0.0; // unix time the visit began
  _visit_tip = 0.0; // the visitor's tip, paid on the way home
  _visit_home_rate = 0.0; // the player's own reward rate (sizes that tip)
  _visit_swapping = false; // inside the swap: the visits module is left alone
  _autosave_t = 0.0;
  _save_soon = -1.0;
  _paused_at = 0.0;
  _load_away = 0.0;
  // Stage 2 clock guard (content plan X9.2): the newest real time ever seen
  // (saved "max_seen"). clock_now() never runs back.
  max_seen = 0.0;

  _stat_t = 0.0;
  _avg_line = 0.0;
  _avg_line_set = false;
  _avg_wait = -1.0;
  _inside = 0;
  _parking = -1.0;
  _food_wait = -1.0; // EMA of seat -> served seconds (-1 = no data yet)
  _stats_clock = 0.0; // unpaused seconds (LOST / SEATS FULL windows)
  _lost_times = [];
  _lost_i = 0;
  _seat_ring = []; // 1 = every seat busy in that sample
  _seat_i = 0;
  _seat_n = 0;
  _seat_sum = 0;
  _seats_in_use = -1; // -1 = Sim has not reported seats yet
  _seats_waiting = 0;
  _seats_total_rep = -1;
  _seat_push_t = -100.0;

  // UX fix D6: "auto" (device locale), "indian" or "intl" (saved "num_format").
  num_format = "auto";
  // UX fix: small named use counts, e.g. "coach_<kind>" (saved "counters"; String -> int).
  counters = {};
  // D4: last sampled Sim.arrivals_target (travellers/min; -1 = none yet).
  _live_arrivals = -1.0;
  // D4 rolling actual: sales (reference units, VIP applied) per RATE_BUCKET_S
  // of unpaused time; _rate_bucket_t = seconds in the open bucket _rate_bi,
  // _rate_full = completed buckets in the ring (capped at RATE_BUCKETS - 1).
  _rate_buckets = [];
  _rate_bi = 0;
  _rate_bucket_t = 0.0;
  _rate_full = 0;
  _rate_ema = -1.0;
  _rate_emitted = -1.0;
  // Round 2 step 2: the cached STAFF badge state (staff_alert()) and its
  // hysteresis clocks (unpaused seconds); _line_now = travellers standing in
  // the bill lines at the last sample (-1 = no Sim).
  _staff_alert = {"kind": "", "tab": "", "station": "", "reason": ""};
  _alert_sym = ""; // role whose symptom is up ("" = none)
  _alert_sym_t = 0.0; // seconds that symptom has held
  _alert_clear_t = 0.0; // seconds the shown problem's symptom has been gone
  _alert_grace = {}; // role -> _stats_clock until which no problem lights
  _line_now = -1;
  _plates_waiting = -1; // whole orders waiting on the pass for a waiter (-1 = no Sim)
  _plate_oldest = 0.0; // the longest of those waits (s)
  _reveals_all = false; // every HUD element already revealed (skip checks)
  _staff_ver = 0; // bumped by every purchase / build / hire / VIP change
  _staff_cache = {}; // key -> {"ver", "t" (Refs.clock), "val"}

  // ---------------------------------------------------------------- core and feel
  // C2.1: riders of vehicles that drove past a full dhaba (saved "passed_total";
  // passed_session = this launch). Never a loss: nobody walked in.
  passed_total = 0;
  passed_session = 0;
  _pass_times = [];
  _pass_riders = [];
  _pass_i = 0;
  _last_pass_kind = "";
  _pass_event_n = 0;
  _pass_event_t = -1.0e9;
  // C3.1: the last Sim.capacity_estimate() sample ({} until sampled) and the
  // fast-sampling window after a purchase.
  _live_caps = {};
  // W4-FIX-core: the room-gate estimator (_sample_room): snapshots
  // [sim clock, arrivals, places-held integral], the integral, the last sim
  // clock and Sim sampled, the free-play sim seconds sampled in this scene and
  // the measured rate (travellers / min; -1 = not measured yet).
  _room_snaps = [];
  _room_held_int = 0.0;
  _room_clock = -1.0;
  _room_sim = 0;
  _room_t = 0.0;
  _room_hold = -1.0;
  _room_rate = -1.0;
  _fast_rate_left = 0.0;
  _fast_rate_t = 0.0;
  // C3.5 / C6.2: showcases (station id -> {"dish", "left"}), fans due to walk
  // in ([{station, dish, model}]) and fans introduced this launch (session).
  _showcase = {};
  _fan_due = [];
  _fans_taken = [];
  // C4.4: pop-ups shown this launch (consent card, WELCOME BACK, the eco note).
  // Not saved and never reset by a scene reload; 0 at app start and after a
  // resume from offline.min_away_s or more away.
  _popups_this_launch = 0;
  // C4.4 (W1-INT): popup_suppressed {kind: eco_note} sent for this launch's
  // budget (the "New prices!" line wanted to show while another pop-up used
  // it); polled every second (_eco_note_budget_tick).
  _eco_note_supp_sent = false;
  _eco_note_poll_t = 0.0;
  // C5.3: highway signboard level (saved "signboard").
  _signboard = 0;
  // C6.1 / C6.3 (saved "renovations", "location", "locations_done",
  // "dish_floor"): Family Dhaba count, the current highway, the highways left
  // behind and the dishes a counter keeps through a renovation.
  _renovations = 0;
  _location = LOCATION_HOME;
  _locations_done = [];
  _dish_floor = {};
  // The promotion the next scene reveals (one-shot, set before the reload).
  _promo_reveal = "";
  static STAGE_IDS = STAGE_IDS;
  static STAGE_DHABA = STAGE_DHABA;
  _stage = STAGE_DHABA;
  // Debug --stage=cart|shack|dhaba: forced after the load (-1 = not forced).
  _debug_stage = -1;
  static BUILD_KINDS = BUILD_KINDS;
  _build_job = {};
  _build_poll_t = 0.0;
  // Debug: --build-dur=SEC overrides every construction time (tests);
  // --grow starts the next stage's build for free once the game runs.
  _debug_build_dur = -1.0;
  // The last reason a finished construction waited (log once per reason).
  _build_hold_why = "";
  _debug_grow = false;
  // C7.2: UiRoot holds the wall-ad bubble while the FREE / VIP popup is open.
  _ad_hold = false;
  // W4-FIX-core (C7.6 data): ad_bubble_tapped was sent for the bubble on screen.
  _ad_tap_sent = false;
  // C7.2 / C7.4: the owed rewarded-ad pay is checked once per launch, when the
  // game UI exists; the pending starter pack is polled after the tutorial.
  _owed_checked = false;
  _starter_poll_t = 0.0;
  // Module registry: key -> module object; modules that tick; the "sys" save
  // block as loaded (kept for modules missing from this build).
  _systems = {};
  _sys_tickers = [];
  _sys_saved = {};
  // Debug (--date=YYYY-MM-DD): unix time of local noon on that date, and the
  // ticks when it was pinned (-1 = the real clock). --away=SEC: the load
  // treats the save as SEC away (-1 = off).
  _date_pin = -1;
  _date_pin_ticks = 0;
  _debug_away = -1.0;

  _ready() {
    this.process_mode = Node.PROCESS_MODE_ALWAYS;
    let parsed = GameAutoload._load_json(ECONOMY_PATH);
    if (is_dict(parsed)) {
      this.eco = parsed;
    }
    if (dempty(this.eco)) {
      push_error(fmt("Game: %s missing or invalid", ECONOMY_PATH));
    }
    this._base_eco = this.eco;
    this._popups_this_launch = 0;
    this._parse_debug_args();
    // Module registry (build plan 2.2): before the state reset and the load.
    this._load_systems();
    this._reset_state();
    let had_save = this.load_game();
    if (this._debug_stage >= 0) {
      this._stage = this._debug_stage;
      print(fmt("[growth] stage %s (forced)", this.stage_id()));
    }
    if (OS.is_debug_build()) {
      print(fmt("[growth] stage %s: tables max %d, gallas max %d, waiters max %d, build %s", this.stage_id(), this.table_max(),
          this.galla_max(), this.waiter_max(), this.station_ids().map((i) => fmt("%s=%s", i, this.build_block_reason(str(i)) !== "" ?
          this.build_block_reason(str(i)) : "ok")).join(", ")));
    }
    // D6: the format first, then the task texts the load built with the default.
    Fmt.set_indian(this.indian_numbers());
    this._retext_tasks();
    this._loaded = true;
    if (GameAutoload.save_locked()) {
      print(fmt("[game] headless run on the real user dir: %s is read-only this run (use a scratch copy with config/use_custom_user_dir)", SAVE_PATH));
    }
    this.sessions += 1;
    // D4: remember every emitted HUD rate (the 2 % re-emit rule in _sample_stats).
    this.rate_changed.connect((v) => { this._rate_emitted = v; });
    // Round 2 step 2: any change of the dhaba drops the STAFF caches.
    for (const sig of [this.station_changed, this.building_built, this.galla_changed, this.vip_changed]) {
      sig.connect(unbind(this.cb('_staff_touch'), 1));
    }
    for (const sig2 of [this.waiter_changed, this.seating_changed]) {
      sig2.connect(this.cb('_staff_touch'));
    }
    // C3.1: a staff (waiter, cashier; cooks in buy_hire), table or cashier purchase samples the arrivals faster.
    for (const sig3 of [this.waiter_hired, this.table_added, this.galla_changed]) {
      sig3.connect(unbind(this.cb('_start_fast_rate'), 1));
    }
    this._ad_auto_was = this._ad_auto_on();
    if (this._ad_auto_was && this._ad_next_in <= 0.0) {
      this._ad_next_in = float(dget(this._adef(), "first_delay_s", 90.0));
    }
    Analytics.event("session_start", {"n": this.sessions, "save": had_save});
    if (had_save) {
      this._grant_offline(this._load_away);
      this._ad_wait_after_return();
      if (this.build_job_active()) {
        this._build_job["done"] = float(this._build_job["done"]) + maxf(0.0, this._load_away);
      }
    }
    // A new stage finishes before the scene is built (it opens with the
    // reveal). A renovation or move waits for the scene (_tick_build_job), so
    // WELCOME BACK can still offer its x2 before the reset.
    if (this.build_job_active() && this.build_job_left() <= 0.0 && ["shack", "dhaba"].has(this._build_job["kind"])) {
      this._complete_build_job("launch");
    }
    // Module registry: once, after the load (the special picks here).
    for (const o of dvalues(this._systems)) {
      if (o.has_method("on_launch")) {
        o.call("on_launch");
      }
    }
    // Deferred, and read when it fires: a debug wipe (main3 --fresh) between
    // here and the next frame must not be overwritten by the loaded save's rate.
    call_deferred(this.cb('_emit_rate_now'));
  }

  _emit_rate_now() {
    this.rate_changed.emit(this.rate_per_min());
  }

  _process(delta) {
    if (!this.sim_paused) {
      this._stats_clock += delta;
      this._tick_rate_buckets(delta);
    }
    this._autosave_t += delta;
    if (this._autosave_t >= AUTOSAVE_SECONDS) {
      this.save_game();
    } else if (this._save_soon > 0.0) {
      this._save_soon -= delta;
      if (this._save_soon <= 0.0) {
        this.save_game();
      }
    }
    if (this._visiting) {
      // A friend's dhaba: only the stats the world reads and the modules that
      // must run (readout for the Sim, visits for its own timers). No ads,
      // builds, funnel, story, special, baraat, offers or owed payments.
      this._stat_t += delta;
      if (this._stat_t >= STATS_SAMPLE_SECONDS) {
        this._sample_stats(this._stat_t);
        this._stat_t = 0.0;
      }
      for (const vk of ["readout", "visits"]) {
        let vo = this.system(vk);
        if (vo != null && vo.has_method("tick")) {
          vo.call("tick", delta);
        }
      }
      return;
    }
    this._update_ad_bubble(delta);
    if (!dempty(this._build_job)) {
      this._build_job["done"] = float(this._build_job["done"]) + delta;
    }
    this._build_poll_t += delta;
    if (this._build_poll_t >= 0.5) {
      this._build_poll_t = 0.0;
      this._tick_build_job();
    }
    this._stat_t += delta;
    if (this._stat_t >= STATS_SAMPLE_SECONDS) {
      this._sample_stats(this._stat_t);
      this._stat_t = 0.0;
    } else if (this._fast_rate_left > 0.0) {
      // C3.1: the fast window after a purchase (between the 0.5 s samples).
      this._fast_rate_t += delta;
      if (this._fast_rate_t >= FAST_RATE_STEP_S) {
        this._fast_rate_t = 0.0;
        this._sample_live_rate(this._sim_node());
      }
    }
    if (this._fast_rate_left > 0.0) {
      this._fast_rate_left -= delta;
    }
    if (this.is_tutorial_done()) {
      if (this._foreground) {
        this.free_play_s += delta;
      }
      this._funnel_t += delta;
      if (this._funnel_t >= FUNNEL_SECONDS) {
        this._funnel_t = 0.0;
        this._check_funnel();
      }
    }
    for (const o of this._sys_tickers) {
      o.call("tick", delta);
    }
    this._pay_owed(delta);
    this._eco_note_budget_tick(delta);
  }

  _notification(what) {
    switch (what) {
      case NOTIFICATION_APPLICATION_PAUSED: {
        this._foreground = false;
        this._paused_at = Time.get_unix_time_from_system();
        this.save_game();
        break;
      }
      case NOTIFICATION_APPLICATION_RESUMED: {
        this._foreground = true;
        if (this._paused_at > 0.0) {
          let away = maxf(0.0, this.clock_now() - this._paused_at);
          if (this._visiting) {
            // The time away is settled in visit_end() for the player's own dhaba.
            this._paused_at = 0.0;
            return;
          }
          // C4.4: a real return (offline.min_away_s or more) gets a fresh
          // launch pop-up budget, so WELCOME BACK can show again.
          if (away >= float(dget(this._odef(), "min_away_s", 600.0))) {
            this._popups_this_launch = 0;
            this._eco_note_supp_sent = false;
          }
          this._grant_offline(away);
          this._paused_at = 0.0;
          this._ad_wait_after_return();
          // Dhaba growth step 3: the workers kept building while the app slept.
          if (this.build_job_active()) {
            this._build_job["done"] = float(this._build_job["done"]) + maxf(0.0, away);
          }
          for (const o of dvalues(this._systems)) {
            if (o.has_method("on_resume")) {
              o.call("on_resume", away);
            }
          }
        }
        break;
      }
      case NOTIFICATION_WM_CLOSE_REQUEST: case NOTIFICATION_APPLICATION_FOCUS_OUT: case NOTIFICATION_WM_GO_BACK_REQUEST: case NOTIFICATION_EXIT_TREE: {
        this.save_game();
        break;
      }
    }
  }

  // ================================================================ state reset
  _reset_state() {
    // C6.3: a fresh game starts on the first highway with the base economy.
    this._location = LOCATION_HOME;
    this._locations_done = [];
    this._apply_location(this._location);
    this._renovations = 0;
    this._stage = clampi(int(dget(this._growth(), "start_stage", STAGE_DHABA)), 0, STAGE_DHABA);
    this._build_job = {};
    this._dish_floor = {};
    this._signboard = 0;
    this._promo_reveal = "";
    this.passed_total = 0;
    this.passed_session = 0;
    this._reset_pass_ring();
    this._last_pass_kind = "";
    this._pass_event_n = 0;
    this._live_caps = {};
    this._room_reset();
    this._fast_rate_left = 0.0;
    this._showcase = {};
    this._fan_due = [];
    this._fans_taken = [];
    this._ad_hold = false;
    let start = GameAutoload._dict(this.eco, "start");
    this.cash = float(dget(start, "cash", 100.0));
    this.sikke = int(dget(start, "sikke", 30));
    this.hud_reveal = int(dget(start, "hud_reveal", HUD_PILL));
    this.sim_paused = false;
    this.tutorial = {};
    this.lifetime_earned = 0.0;
    this.sales_total = 0;
    this.served_total = 0;
    this.claims_total = 0;
    this.pending_offline = 0.0;
    this.offline_seconds = 0.0;
    this.ad_bubbles_auto = false;
    dclear(this._st);
    for (const id of this.station_ids()) {
      this._st[id] = this._fresh_station(id);
    }
    this.gallas.clear();
    this.gallas.append(1);
    this.waiters.clear();
    for (let _i = 0, _e = this.waiters_start(); _i < _e; _i++) {
      this.waiters.append(1);
    }
    this.table_sets = this.tables_start();
    this.seated_total = 0;
    this.lost_total = 0;
    this.lost_session = 0;
    dclear(this._task_used);
    this._task_gen = 0;
    this._chest_claims = 0;
    this.tasks = this._start_tasks();
    this._ad_visible = false;
    this._ad_next_in = 0.0;
    // Round 2 step 2: a fresh game reveals its HUD element by element.
    this.notes = [REVEAL_NOTES_V];
    this._reveals_all = false;
    this._staff_alert = {"kind": "", "tab": "", "station": "", "reason": ""};
    this._alert_sym = "";
    this._alert_sym_t = 0.0;
    this._alert_clear_t = 0.0;
    this._alert_grace = {};
    this._line_now = -1;
    this._plates_waiting = -1;
    this._plate_oldest = 0.0;
    this._staff_touch();
    this.menu_seen = {};
    this.dish_counts = {};
    this.free_play_s = 0.0;
    this.free_play_legacy = false;
    this.day_phase = this.day_phase_default();
    this._funnel_t = 0.0;
    this._avg_line = 0.0;
    this._avg_line_set = false;
    this._avg_wait = -1.0;
    this._reset_seat_stats();
    this.counters = {};
    this._reset_rate_samples();
    // Module registry: every module back to its defaults ("offers" keeps its
    // purchase flags); the loaded "sys" block is dropped (a missing offers
    // module's block is kept: it holds purchases).
    let keep_sys = {};
    if (!dhas(this._systems, "offers") && is_dict(dget(this._sys_saved, "offers", null))) {
      keep_sys["offers"] = this._sys_saved["offers"];
    }
    this._sys_saved = keep_sys;
    for (const rk of dkeys(this._systems)) {
      // Visit mode: the visits module lives through the swap (it holds the
      // visitor's own code, today's visits and the open card).
      if (this._visit_swapping && str(rk) === "visits") {
        continue;
      }
      let o = this._systems[rk];
      if (o.has_method("reset")) {
        o.call("reset");
      }
    }
  }

  _reset_seat_stats() {
    this._food_wait = -1.0;
    this._stats_clock = 0.0;
    if (this._lost_times.size() !== LOST_RING) {
      this._lost_times.resize(LOST_RING);
    }
    this._lost_times.fill(-1.0e9);
    this._lost_i = 0;
    if (this._seat_ring.size() !== SEAT_SAMPLES) {
      this._seat_ring.resize(SEAT_SAMPLES);
    }
    this._seat_ring.fill(0);
    this._seat_i = 0;
    this._seat_n = 0;
    this._seat_sum = 0;
    this._seats_in_use = -1;
    this._seats_waiting = 0;
    this._seats_total_rep = -1;
    this._seat_push_t = -100.0;
  }

  _fresh_station(id) {
    let d = this.station_def(id);
    return {
      "built": bool(dget(d, "start_built", false)),
      "level": 1,
      "employees": maxi(1, int(dget(d, "employees_start", 1))),
      "proc": 0,
    };
  }

  // ================================================================ stations
  // All defined station ids in build order ("chai", "tandoor", "lassi", "kadai").
  station_ids() {
    let out = [];
    let order = GameAutoload._arr(this.eco, "station_order");
    let defs = GameAutoload._dict(this.eco, "stations");
    for (const v of order) {
      let id = str(v);
      if (dhas(defs, id)) {
        out.append(id);
      }
    }
    return out;
  }

  // Built stations in route order (travellers visit all of them, then a galla).
  built_station_ids() {
    let out = [];
    for (const id of this.station_ids()) {
      if (this.is_built(id)) {
        out.append(id);
      }
    }
    return out;
  }

  station_def(id) {
    let defs = GameAutoload._dict(this.eco, "stations");
    if (dhas(defs, id) && is_dict(defs[id])) {
      return defs[id];
    }
    return {};
  }

  station_name(id) {
    return str(dget(this.station_def(id), "name", id.to_upper()));
  }

  // Hindi name ("" when the station has none: chai and tandoor keep their
  // tutorial titles).
  station_name_hi(id) {
    return str(dget(this.station_def(id), "name_hi", ""));
  }

  station_noun(id) {
    return str(dget(this.station_def(id), "noun", id));
  }

  station_color(id) {
    return Color.html(str(dget(this.station_def(id), "color", "#C4532F")));
  }

  // Staff name for employee slot n (0 = the first one, e.g. Pinky).
  station_staff_name(id, n = 0) {
    // Stage 5: Pinky runs the old dhaba, so NH 48's chai counter has its own cooks.
    const bn = this._sys_str("branch", "cook_name", [id, n], "");
    if (bn !== "") {
      return bn;
    }
    let names = GameAutoload._arr(this.station_def(id), "staff");
    if (names.is_empty()) {
      return "";
    }
    return str(names[clampi(n, 0, names.size() - 1)]);
  }

  // Product card {"name", "desc"}: the newest unlocked dish of the station's
  // menu (station menus). Dish 1 shows its "card_name" (Diesel Chai) when it
  // has one, so the tutorial's chai sheet is unchanged; from the second dish
  // on the card names the dish itself.
  product(id) {
    let e = this.menu_entry(id, this.newest_dish(id));
    if (dempty(e)) {
      return {"name": this.station_name(id), "desc": ""};
    }
    return {"name": str(dget(e, "card_name", dget(e, "name", this.station_name(id)))), "desc": str(dget(e, "desc", ""))};
  }

  // ================================================================ station menus
  // The station's "menu" entries (cheapest first; [] when it has none).
  menu(id) {
    return GameAutoload._arr(this.station_def(id), "menu");
  }

  // Short key of a full or short dish id ("chai.coffee" / "coffee" -> "coffee").
  static dish_key(dish) {
    let i = dish.find(".");
    return i >= 0 ? dish.substr(i + 1) : dish;
  }

  // Menu entry of a dish (full or short id); {} when unknown.
  menu_entry(id, dish) {
    let key = GameAutoload.dish_key(dish);
    for (const v of this.menu(id)) {
      if (is_dict(v) && str(dget(v, "key", "")) === key) {
        return v;
      }
    }
    return {};
  }

  // Index of a dish in the station's menu (-1 = unknown).
  dish_index(id, dish) {
    let key = GameAutoload.dish_key(dish);
    let m = this.menu(id);
    for (let k = 0, _e = m.size(); k < _e; k++) {
      if (is_dict(m[k]) && str(dget(m[k], "key", "")) === key) {
        return k;
      }
    }
    return -1;
  }

  // Full dish ids in menu order ("chai.chai", "chai.coffee", ...).
  dish_ids(id) {
    let out = [];
    for (const v of this.menu(id)) {
      if (is_dict(v)) {
        out.append(id + "." + str(dget(v, "key", "")));
      }
    }
    return out;
  }

  // Dishes on the menu now: entries with from_level <= the station level
  // (at least 1; exactly 1 while the tutorial is not done, so nothing in the
  // tutorial can change - docs/v3-station-menus.md §2.3).
  dishes_unlocked(id) {
    let m = this.menu(id);
    if (m.is_empty()) {
      return 1;
    }
    if (!this.is_tutorial_done()) {
      return 1;
    }
    let lvl = this.station_level(id);
    let n = 0;
    for (const v of m) {
      if (is_dict(v) && int(dget(v, "from_level", 1)) <= lvl) {
        n += 1;
      }
    }
    // C6.1: a renovation keeps every dish the counter had (the dish floor).
    n = maxi(n, mini(int(dget(this._dish_floor, id, 0)), m.size()));
    return maxi(1, n);
  }

  dish_unlocked(id, dish) {
    let k = this.dish_index(id, dish);
    return k >= 0 && k < this.dishes_unlocked(id);
  }

  // Level the dish joins the menu at (1 for dish 1 / an unknown dish).
  dish_unlock_level(id, dish) {
    return maxi(1, int(dget(this.menu_entry(id, dish), "from_level", 1)));
  }

  // Full id of the newest unlocked dish (dish 1 until the first milestone).
  newest_dish(id) {
    let m = this.menu(id);
    if (m.is_empty()) {
      return id + "." + id;
    }
    let k = clampi(this.dishes_unlocked(id) - 1, 0, m.size() - 1);
    return id + "." + str(dget(m[k], "key", ""));
  }

  // Full id of dish index k (clamped; "" when the station has no menu).
  dish_at(id, k) {
    let m = this.menu(id);
    if (m.is_empty()) {
      return "";
    }
    return id + "." + str(dget(m[clampi(k, 0, m.size() - 1)], "key", ""));
  }

  // Mix weights of the unlocked dishes, oldest first: the newest dish gets
  // menus.weight_newest (0.4), the others share the rest equally; [1.0] with
  // one dish.
  menu_weights(id) {
    return this._weights_for(this.dishes_unlocked(id));
  }

  _weights_for(n) {
    let out = [];
    if (n <= 1) {
      out.append(1.0);
      return out;
    }
    let wn = clampf(float(dget(GameAutoload._dict(this.eco, "menus"), "weight_newest", 0.4)), 0.0, 1.0);
    let rest = (1.0 - wn) / float(n - 1);
    for (let _k = 0, _e = n - 1; _k < _e; _k++) {
      out.append(rest);
    }
    out.append(wn);
    return out;
  }

  // Effective (price factor, cook factor) of a dish: its raw price_mult /
  // cook_mult divided by the unlocked mix's weighted mean of the raws, so
  // sum(w x eff) is exactly 1.0 in every unlock state. A locked or unknown
  // dish gets (1, 1).
  dish_eff(id, dish) {
    let k = this.dish_index(id, dish);
    let n = this.dishes_unlocked(id);
    if (k < 0 || k >= n) {
      return Vector2.ONE;
    }
    let m = this.menu(id);
    let w = this._weights_for(n);
    let mp = 0.0;
    let mc = 0.0;
    for (let j = 0; j < n; j++) {
      let e = m[j];
      mp += w[j] * float(dget(e, "price_mult", 1.0));
      mc += w[j] * float(dget(e, "cook_mult", 1.0));
    }
    let ek = m[k];
    return new Vector2(float(dget(ek, "price_mult", 1.0)) / maxf(mp, 0.0001), float(dget(ek, "cook_mult", 1.0)) / maxf(mc, 0.0001));
  }

  // What a plate of `dish` sells for (reference units; station price x the
  // effective price factor x the daily special's multiplier, C6.2).
  dish_price(id, dish) {
    const full = GameAutoload._full_dish_id(id, dish);
    return snappedf(this.price(id) * this.dish_eff(id, dish).x * this.special_mult(full) * this.star_mult(full), 0.01);
  }

  // Year one, Stage 3: x a dish's price for its recipe stars (1.0 without).
  star_mult(full_id) {
    return this._sys_float("stars", "dish_mult", [full_id], 1.0);
  }

  // "chai" + "coffee" or "chai.coffee" -> "chai.coffee".
  static _full_dish_id(id, dish) {
    return dish.contains(".") ? dish : id + "." + dish;
  }

  // C6.2: the station's mean ticket price including the special's revenue
  // share: price(id) x (1 + (m - 1) x w_k x dish_eff(id, special).x) for the
  // counter that holds today's special (w_k its mix weight), else price(id).
  price_mean(id) {
    let p = this.price(id);
    // Year one, Stage 3: with recipe stars the mean is the mix-weighted sum of
    // every unlocked dish's factors (today's formula when no dish has a star).
    if (this._sys_bool("stars", "any", [id], false)) {
      const n0 = this.dishes_unlocked(id);
      const w0 = this._weights_for(n0);
      let sum = 0.0;
      for (let k = 0; k < n0; k++) {
        const full = this.dish_at(id, k);
        sum += w0[k] * this.dish_eff(id, full).x * this.star_mult(full) * this.special_mult(full);
      }
      return p * sum;
    }
    let sp = this.special_dish();
    if (sp === "" || sp.get_slice(".", 0) !== id) {
      return p;
    }
    let k = this.dish_index(id, sp);
    let n = this.dishes_unlocked(id);
    if (k < 0 || k >= n) {
      return p;
    }
    let m = this.special_mult(sp);
    if (m === 1.0) {
      return p;
    }
    let w = this._weights_for(n);
    return p * (1.0 + (m - 1.0) * w[k] * this.dish_eff(id, sp).x);
  }

  // Seconds one cook brews `dish` (processing time x the effective cook factor).
  dish_cook_time(id, dish) {
    return this.processing_time(id) * this.dish_eff(id, dish).y;
  }

  // Debug (main3 --capture=menu's tray beat): station id -> dish key forced
  // on every new ticket of that station while unlocked (empty = the weighted
  // roll below). Never set by gameplay, never saved.
  debug_force_dish = {};

  // One ticket's dish (full id): no draw with one dish unlocked, else one
  // randf() from `rng` (Sim.order_rng, never the pacing rng) walked over
  // menu_weights, oldest first.
  roll_dish(id, rng) {
    if (!dempty(this.debug_force_dish) && dhas(this.debug_force_dish, id)) {
      let forced = id + "." + str(this.debug_force_dish[id]);
      if (this.dish_unlocked(id, forced)) {
        return forced;
      }
    }
    // C3.5 / C6.2: a showcase serves its dish on the counter's next tickets
    // (no draw from rng: never in the tutorial).
    let sc = dget(this._showcase, id, null);
    if (is_dict(sc)) {
      let scd = sc;
      let sdish = str(dget(scd, "dish", ""));
      let left = int(dget(scd, "left", 0));
      if (left > 0 && this.dish_unlocked(id, sdish)) {
        left -= 1;
        scd["left"] = left;
        if (left <= 0) {
          derase(this._showcase, id);
        }
        print(fmt("[game] showcase %s left %d", sdish, left));
        return sdish;
      }
      derase(this._showcase, id);
    }
    let n = this.dishes_unlocked(id);
    if (n <= 1) {
      return !this.menu(id).is_empty() ? this.dish_at(id, 0) : id + "." + id;
    }
    let w = this._weights_for(n);
    let r = rng.randf();
    let acc = 0.0;
    for (let k = 0; k < n; k++) {
      acc += w[k];
      if (r < acc) {
        return this.dish_at(id, k);
      }
    }
    return this.dish_at(id, n - 1);
  }

  dish_name(id, dish) {
    return str(dget(this._menu_entry_any(id, dish), "name", GameAutoload.dish_key(dish).to_upper()));
  }

  // W4-FIX-core (C6.3): menu_entry() on the current highway's menu, else the
  // same key on any highway's menu of that counter (a dish left behind by a
  // move keeps its own name and serve text on a finished card), else {}.
  // Display only: dish_from_level, product and prices keep menu_entry().
  _menu_entry_any(id, dish) {
    let e = this.menu_entry(id, dish);
    if (!dempty(e)) {
      return e;
    }
    let key = GameAutoload.dish_key(dish);
    let menus = [GameAutoload._arr(GameAutoload._dict(GameAutoload._dict(this._base_eco, "stations"), id), "menu")];
    let locs = GameAutoload._dict(this._base_eco, "locations");
    for (const lid of dkeys(locs)) {
      if (is_dict(locs[lid])) {
        menus.append(GameAutoload._arr(GameAutoload._dict(GameAutoload._dict(locs[lid], "stations"), id), "menu"));
      }
    }
    for (const m of menus) {
      for (const v of m) {
        if (is_dict(v) && str(dget(v, "key", "")) === key) {
          return v;
        }
      }
    }
    return {};
  }

  dish_name_hi(id, dish) {
    return str(dget(this.menu_entry(id, dish), "name_hi", ""));
  }

  dish_desc(id, dish) {
    return str(dget(this.menu_entry(id, dish), "desc", ""));
  }

  // Title-case EN name for KAAM / Daftar / Munshi-ji ("Keema Paratha").
  dish_title(id, dish) {
    return GameAutoload.title_case(this.dish_name(id, dish));
  }

  // "KEEMA PARATHA" -> "Keema Paratha" (String.capitalize would split the
  // all-caps words letter by letter).
  static title_case(s) {
    let words = s.to_lower().gsplit(" ", false);
    for (let i = 0, _e = words.size(); i < _e; i++) {
      let w = words[i];
      if (w.length > 0) {
        words[i] = w.substr(0, 1).to_upper() + w.substr(1);
      }
    }
    return words.join(" ");
  }

  // glb of the dish on the pass / tray / table (dish 1's is the station's
  // usual item; "" when unknown, the caller falls back to Layout3).
  dish_item(id, dish) {
    return str(dget(this.menu_entry(id, dish), "item", ""));
  }

  // glb of the prop that appears on the station when dish index k unlocks
  // ("" for dish 1 / none).
  dish_prop(id, k) {
    let m = this.menu(id);
    if (k <= 0 || k >= m.size()) {
      return "";
    }
    return str(dget(m[k], "prop", ""));
  }

  // KAAM "served_dish" text template ("Pour {n} tumblers of coffee"; "" = use
  // tasks.texts.served_dish).
  dish_serve_text(id, dish) {
    return str(dget(this._menu_entry_any(id, dish), "serve_text", ""));
  }

  // Dishes shown as unlocked so far (default 1: dish 1 is never "unlocked").
  _menu_seen(id) {
    return maxi(1, int(dget(this.menu_seen, id, 1)));
  }

  // Silent: every station's menu_seen = dishes_unlocked (no signal, no line).
  // Runs when the tutorial ends and when a post-tutorial save without
  // menu_seen loads, so menu_unlocked only ever fires for a live unlock.
  _init_menu_seen() {
    for (const id of this.station_ids()) {
      this.menu_seen[id] = this.dishes_unlocked(id);
    }
  }

  // After a level purchase: emits menu_unlocked for every dish the level just
  // put on the menu (one signal per dish, oldest first). No-op in the tutorial.
  _check_menu_unlocks(id) {
    if (!this.is_tutorial_done()) {
      return;
    }
    while (this._menu_seen(id) < this.dishes_unlocked(id)) {
      this.menu_seen[id] = this._menu_seen(id) + 1;
      let k = int(this.menu_seen[id]) - 1;
      let dish = this.dish_at(id, k);
      print(fmt("[menu] %s L%d: %s unlocked", id, this.station_level(id), dish));
      Analytics.event("menu_unlocked", {"station": id, "dish": dish, "level": this.station_level(id), "min_since_tutorial": this.free_play_min()});
      // C3.5: the counter's next tickets are the new dish, and its fan is due.
      this.start_showcase(id, dish, int(dget(GameAutoload._dict(this.eco, "menus"), "showcase_tickets", 8)));
      this._mark_fan_due(id, dish);
      this.menu_unlocked.emit(id, dish);
      this.request_save();
    }
  }

  // HISAAB "TOP DISH": EN name of the most served dish ("--" before the first serve).
  // W4-FIX-core (C6.3): only dishes on the current highway's menu count, so
  // after a move it names an NH 48 dish ("--" until the first one is served).
  top_dish() {
    let best = "";
    let best_n = 0;
    for (const k of dkeys(this.dish_counts)) {
      if (this.dish_index(str(k).get_slice(".", 0), str(k)) < 0) {
        continue;
      }
      let n = int(this.dish_counts[k]);
      if (n > best_n) {
        best_n = n;
        best = str(k);
      }
    }
    if (best === "") {
      return "--";
    }
    let sid = best.get_slice(".", 0);
    return this.dish_name(sid, best);
  }

  is_built(id) {
    if (!dhas(this._st, id)) {
      return false;
    }
    return bool(dget(this._state(id), "built", false));
  }

  is_enabled(id) {
    return bool(dget(this.station_def(id), "enabled", true));
  }

  station_level(id) {
    return dhas(this._st, id) ? int(dget(this._state(id), "level", 1)) : 1;
  }

  station_employees(id) {
    return dhas(this._st, id) ? int(dget(this._state(id), "employees", 1)) : 1;
  }

  station_employees_max(id) {
    return int(dget(this.station_def(id), "employees_max", 3));
  }

  station_proc_level(id) {
    return dhas(this._st, id) ? int(dget(this._state(id), "proc", 0)) : 0;
  }

  // Menu price a traveller locks when service ends (reference units, before VIP).
  // Chai: 1.00 + 0.07 x (L - 1) up to L25, then + price_step_late (0.02) per
  // level, x milestone_price_mult (1.3) per level milestone reached.
  price(id) {
    return this._price_at(id, this.station_level(id));
  }

  _price_at(id, lvl) {
    let d = this.station_def(id);
    let step = float(dget(d, "price_step", 0.07));
    let base = float(dget(d, "price_base", 1.0));
    let p = base + step * float(lvl - 1);
    if (dhas(d, "price_step_ramp_to")) {
      // Core and feel C5.1: the step falls linearly from price_step (at
      // price_step_ramp_from) to price_step_late (at price_step_ramp_to),
      // closed form: L <= f0 exact; f0 < L <= f1 minus the ramp's
      // triangle; above f1 the value at f1 + price_step_late per level.
      let f0 = int(dget(d, "price_step_ramp_from", this._first_milestone()));
      let f1 = maxi(f0 + 1, int(d["price_step_ramp_to"]));
      let late = float(dget(d, "price_step_late", step));
      let dk = (step - late) / float(f1 - f0);
      if (lvl > f0) {
        let n = mini(lvl, f1) - f0;
        p = base + step * float(mini(lvl, f1) - 1) - dk * float(n * (n + 1)) * 0.5;
        if (lvl > f1) {
          p += late * float(lvl - f1);
        }
      }
    } else if (dhas(d, "price_step_late")) {
      // Round 2: the step changes at the first milestone (chai keeps the
      // tutorial's 0.07 up to L25, then price_step_late).
      let f = this._first_milestone();
      p = float(dget(d, "price_base", 1.0)) + step * float(mini(lvl, f) - 1)
          + float(d["price_step_late"]) * float(maxi(0, lvl - f));
    }
    // C6.1 / C6.3: the renovation and highway multipliers live in the price.
    return snappedf(p * this._milestone_mult(lvl) * this.fame_mult(), 0.01);
  }

  _first_milestone() {
    let ms = GameAutoload._arr(this.eco, "level_milestones");
    return !ms.is_empty() ? int(ms[0]) : 25;
  }

  _milestones_reached(lvl) {
    let n = 0;
    for (const m of GameAutoload._arr(this.eco, "level_milestones")) {
      if (lvl >= int(m)) {
        n += 1;
      }
    }
    return n;
  }

  _milestone_mult(lvl) {
    let n = this._milestones_reached(lvl);
    if (n === 0) {
      return 1.0;
    }
    return pow(float(dget(this.eco, "milestone_price_mult", 2.0)), float(n));
  }

  // Seconds per item for one employee: 2.0 / 1.025^n for chai.
  processing_time(id) {
    let d = this.station_def(id);
    let base = float(dget(d, "processing_base", 2.0));
    let div = float(dget(d, "processing_div", 1.025));
    // Stage 2: the cooks' hearts and leave (1.0 without the year).
    return base / pow(div, float(this.station_proc_level(id))) / this._sys_float("staff", "station_mult", [id], 1.0)
        / this._sys_float("izzat", "mult", ["cooks"], 1.0);
  }

  // Travellers per minute the station can serve (employees x 60 / processing).
  station_capacity_per_min(id) {
    return 60.0 / this.processing_time(id) * float(this.station_employees(id));
  }

  // INCOME stat: price x 60 / processing x employees x income multiplier x
  // the station's demand share (order_share: 1.0 while it is the only built
  // station of its menu group, e.g. chai and the tandoor in the tutorial).
  station_income_per_min(id) {
    if (!this.is_built(id)) {
      return 0.0;
    }
    return this.price_mean(id) * this.station_capacity_per_min(id) * this.income_mult() * this.order_share(id);
  }

  // Level Up preview pill (+2.10 at 2.0 s, +2.15 at 1.95 s for chai), x the
  // demand share like the INCOME stat, so it equals the HUD step it causes.
  level_up_gain(id) {
    if (this.level_maxed(id)) {
      return 0.0;
    }
    let lvl = this.station_level(id);
    return (this._price_at(id, lvl + 1) - this._price_at(id, lvl)) * this.station_capacity_per_min(id) * this.income_mult() * this.order_share(id);
  }

  // LEVEL UP pill (A6): what one more level adds to the price of one item
  // (reference units, no VIP, no demand share; chai L12 -> 0.07 = "+0.70 /cup").
  // 0.0 when maxed.
  level_up_price_gain(id) {
    if (this.level_maxed(id)) {
      return 0.0;
    }
    let lvl = this.station_level(id);
    return this._price_at(id, lvl + 1) - this._price_at(id, lvl);
  }

  // "-2.5%" label value for the Processing card.
  processing_step_pct(id) {
    return (float(dget(this.station_def(id), "processing_div", 1.025)) - 1.0) * 100.0;
  }

  // 2.50 x 1.02^(L-1) for chai, x milestone_cost_mult per milestone reached,
  // x level_cost_mult_late from the first milestone (chai 0.6), x the
  // difficulty dial (chai only from exempt_levels_below, L25).
  level_cost(id) {
    let d = this.station_def(id);
    let lvl = this.station_level(id);
    let base = float(dget(d, "level_cost_base", 2.5)) * pow(float(dget(d, "level_cost_growth", 1.02)), float(lvl - 1));
    let mc = pow(float(dget(this.eco, "milestone_cost_mult", 1.0)), float(this._milestones_reached(lvl)));
    if (this._milestones_reached(lvl) > 0) {
      mc *= float(dget(d, "level_cost_mult_late", 1.0));
    }
    if (this.year_on()) {
      // Year one: every level is dialled (Stage 0: no tutorial exemption
      // after the tutorial) and climbs faster inside the month's band.
      mc *= this.difficulty_cost_mult() * this._sys_float("year", "level_mult", [lvl], 1.0);
    } else if (lvl >= int(dget(GameAutoload._dict(this._ddef(), "exempt_levels_below"), id, 0))) {
      mc *= this.difficulty_cost_mult();
    }
    return snappedf(base * mc, 0.01);
  }

  level_maxed(id) {
    return this.station_level(id) >= this.level_cap(id);
  }

  // The highest level counter `id` can reach now: its max_level, capped by the
  // year's month (level_cap) while the year runs.
  level_cap(id) {
    return this.year_cap("level_cap", int(dget(this.station_def(id), "max_level", 300)));
  }

  hire_cost(id) {
    let d = this.station_def(id);
    let n = this.station_employees(id) - maxi(1, int(dget(d, "employees_start", 1)));
    return snappedf(float(dget(d, "hire_cost_base", 10.0)) * pow(float(dget(d, "hire_cost_growth", 6.0)), float(n)) * this.difficulty_cost_mult(), 0.01);
  }

  hire_maxed(id) {
    return this.station_employees(id) >= this.station_employees_max(id);
  }

  proc_cost(id) {
    let d = this.station_def(id);
    let dial = GameAutoload._arr(this._ddef(), "exempt_speed").has(id) ? 1.0 : this.difficulty_cost_mult();
    return snappedf(float(dget(d, "proc_cost_base", 10.0)) * pow(float(dget(d, "proc_cost_growth", 1.2)), float(this.station_proc_level(id))) * dial, 0.01);
  }

  proc_maxed(id) {
    return this.station_proc_level(id) >= int(dget(this.station_def(id), "processing_max", 30));
  }

  // Next level milestone above the current level (25, 50, 100...).
  level_milestone(id) {
    let lvl = this.station_level(id);
    for (const m of GameAutoload._arr(this.eco, "level_milestones")) {
      if (int(m) > lvl) {
        return int(m);
      }
    }
    return int(dget(this.station_def(id), "max_level", 300));
  }

  // Milestone the bar starts from (0 below 25, then 25, 50...).
  level_milestone_prev(id) {
    let lvl = this.station_level(id);
    let prev = 0;
    for (const m of GameAutoload._arr(this.eco, "level_milestones")) {
      if (int(m) <= lvl) {
        prev = int(m);
      }
    }
    return prev;
  }

  // Level bar fill 0..1 (level / 25 below the first milestone).
  level_bar_fill(id) {
    let lo = this.level_milestone_prev(id);
    let hi = this.level_milestone(id);
    if (hi <= lo) {
      return 1.0;
    }
    return clampf(float(this.station_level(id) - lo) / float(hi - lo), 0.0, 1.0);
  }

  buy_level(id) {
    if (!this.is_built(id) || this.level_maxed(id)) {
      return false;
    }
    let cost = this.level_cost(id);
    if (!this.spend(cost, "level:" + id)) {
      return false;
    }
    let s = this._state(id);
    s["level"] = int(dget(s, "level", 1)) + 1;
    this._after_purchase(id, "level", cost, int(s["level"]));
    return true;
  }

  buy_hire(id) {
    if (!this.is_built(id) || this.hire_maxed(id)) {
      return false;
    }
    let cost = this.hire_cost(id);
    if (!this.spend(cost, "hire:" + id)) {
      return false;
    }
    let s = this._state(id);
    s["employees"] = int(dget(s, "employees", 1)) + 1;
    // C3.1: a cook hire samples the arrivals faster too (the Sim opens its
    // fast ease on the same purchase in _on_station_changed).
    this._start_fast_rate();
    this._after_purchase(id, "hire", cost, int(s["employees"]));
    this._staff_hired("cooks");
    return true;
  }

  buy_processing(id) {
    if (!this.is_built(id) || this.proc_maxed(id)) {
      return false;
    }
    let cost = this.proc_cost(id);
    if (!this.spend(cost, "speed:" + id)) {
      return false;
    }
    let s = this._state(id);
    s["proc"] = int(dget(s, "proc", 0)) + 1;
    this._after_purchase(id, "processing", cost, int(s["proc"]));
    return true;
  }

  _after_purchase(id, kind, cost, new_value) {
    Analytics.event("upgrade_bought", {"id": id, "kind": kind, "value": new_value, "cost": cost});
    if (kind === "level") {
      this._check_menu_unlocks(id);
    }
    this._refresh_abs_tasks();
    this._check_tasks();
    this.station_changed.emit(id);
    this.rate_changed.emit(this.rate_per_min());
    this.request_save();
  }

  // Debug (main3 --buy=<id>_lvl<N>, the shots): sets the level outright
  // (clamped to 1..max_level, no cost) and runs the purchase path, so
  // milestone dish unlocks fire as they would on LEVEL UP taps.
  debug_set_level(id, lvl) {
    if (!this.is_built(id)) {
      return;
    }
    let s = this._state(id);
    s["level"] = clampi(lvl, 1, int(dget(this.station_def(id), "max_level", 300)));
    this._after_purchase(id, "level", 0.0, int(s["level"]));
  }

  // ================================================================ difficulty dial
  // Owner decision 3 (round 2, 2026-10-22): ONE cost dial on every cost after
  // the tutorial (eco "difficulty"; 1.0 = the approved economy). The cost
  // getters apply it; the "exempt_*" keys keep the tutorial's own purchases
  // (chai L1-L24 and its speed, the tandoor build, waiter 2, table 3) where
  // the reference video has them. Cashiers are never scaled.
  _ddef() {
    let d = GameAutoload._dict(this.eco, "difficulty");
    if (dempty(d)) {
      return {"cost_mult": 1.0, "exempt_levels_below": {"chai": 25}, "exempt_speed": ["chai"],
          "exempt_builds": ["tandoor"], "exempt_waiter_hires": 1, "exempt_tables": 1};
    }
    return d;
  }

  difficulty_cost_mult() {
    return this.difficulty_base_mult() * this._sys_float("year", "cost_mult", [], 1.0);
  }

  // The dial without the year's month factor (the CHOWKIDAR's prices: Stage 0
  // leaves them out of the month dial).
  difficulty_base_mult() {
    return maxf(0.1, float(dget(this._ddef(), "cost_mult", 1.0)));
  }

  // ================================================================ buildings
  // Build price (x the difficulty dial, except exempt_builds: the tandoor).
  build_cost(id) {
    let c = float(dget(this.station_def(id), "build_cost", 0.0));
    if (GameAutoload._arr(this._ddef(), "exempt_builds").has(id)) {
      return c;
    }
    return snappedf(c * this.difficulty_cost_mult(), 0.01);
  }

  // Buildable now (ignoring cash): defined, enabled, not built, prerequisite
  // built and at least "requires_waiters" waiters on the floor.
  can_build(id) {
    return this.build_block_reason(id) === "";
  }

  // Waiters the station needs on the floor before it can be built (0 = none;
  // the lassi needs 2 and the annex dishes 3, docs/v3-menu-expansion.md §3.5).
  requires_waiters(id) {
    return maxi(0, int(dget(this.station_def(id), "requires_waiters", 0)));
  }

  // Why a station cannot be built (ignoring cash): "" (buildable), "built",
  // "disabled", "requires:<id>" (that station first) or "waiters:<n>".
  build_block_reason(id) {
    if (this.is_built(id)) {
      return "built";
    }
    if (dempty(this.station_def(id)) || !this.is_enabled(id)) {
      return "disabled";
    }
    if (this._stage < this.station_stage(id)) {
      return "stage:" + str(STAGE_IDS[this.station_stage(id)]);
    }
    // Year one: the counter opens in a later month ("month:<NAME>").
    if (!this._sys_bool("year", "station_ok", [id], true)) {
      return "month:" + this._sys_str("year", "opens_in", [id], "");
    }
    let req = str(dget(this.station_def(id), "requires", ""));
    if (req !== "" && !this.is_built(req)) {
      return "requires:" + req;
    }
    let nw = this.requires_waiters(id);
    if (this.waiter_count() < nw) {
      return fmt("waiters:%d", nw);
    }
    return "";
  }

  // The next station to build: the first of station_order that is not built,
  // is enabled and whose "requires" station is built (the waiter requirement
  // is ignored here: its ghost pad shows "NEEDS <n> WAITERS"). "" = none.
  next_build_id() {
    for (const id of this.station_ids()) {
      if (this.is_built(id) || !this.is_enabled(id)) {
        continue;
      }
      if (this._stage < this.station_stage(id)) {
        return "";
      }
      // Year one: nothing to point at before the counter's month.
      if (!this._sys_bool("year", "station_ok", [id], true)) {
        return "";
      }
      let req = str(dget(this.station_def(id), "requires", ""));
      if (req === "" || this.is_built(req)) {
        return id;
      }
    }
    return "";
  }

  build_affordable(id) {
    return this.can_build(id) && this.can_afford(this.build_cost(id));
  }

  // Drives the red "!" badge on the build button and the BUILD tab (J17).
  // Core and feel: also the signboard while it is offered (C5.3), and the
  // renovation or the next highway once unlocked and affordable (C6.1, C6.3).
  any_building_affordable() {
    for (const id of this.station_ids()) {
      if (this.build_affordable(id)) {
        return true;
      }
    }
    if (bool(dget(this.signboard_offer(), "offer", false))) {
      return true;
    }
    if (bool(dget(this.renovation_state(), "affordable", false))) {
      return true;
    }
    for (const lid of this.location_ids()) {
      if (bool(dget(this.location_state(str(lid)), "affordable", false))) {
        return true;
      }
    }
    return false;
  }

  build(id) {
    if (!this.can_build(id)) {
      return false;
    }
    let cost = this.build_cost(id);
    if (!this.spend(cost, "build:" + id)) {
      return false;
    }
    let s = this._state(id);
    s["built"] = true;
    Analytics.event("building_built", {"id": id, "cost": cost, "min_since_tutorial": this.free_play_min()});
    this._refresh_abs_tasks();
    this._check_tasks();
    this.building_built.emit(id);
    this.station_changed.emit(id);
    this.rate_changed.emit(this.rate_per_min());
    this._check_reveals();
    this.save_game();
    return true;
  }

  // ================================================================ menu (ORDER RULE)
  // docs/v3-menu-expansion.md §4: a seated traveller orders one item from each
  // group of "orders.groups" (drink, then dish), skipping a group with no built
  // station; within a group station `s` is picked with probability
  // order_weight(s) / the group's summed weights (x the group's chance).
  // `assume_built` counts stations as built (the tutorial's ramp plans for
  // the tandoor its outro builds).
  _orders_def() {
    return GameAutoload._dict(this.eco, "orders");
  }

  // Station field "menu_group" (default: "drink" for chai, else "dish").
  menu_group(id) {
    let d = this.station_def(id);
    if (dhas(d, "menu_group")) {
      return str(d["menu_group"]);
    }
    return id === "chai" ? "drink" : "dish";
  }

  // Station field "order_weight" (default 1.0).
  order_weight(id) {
    return maxf(0.0, float(dget(this.station_def(id), "order_weight", 1.0)));
  }

  order_groups() {
    let out = [];
    let gs = GameAutoload._arr(this._orders_def(), "groups");
    if (gs.is_empty()) {
      gs = ["drink", "dish"];
    }
    for (const v of gs) {
      out.append(str(v));
    }
    return out;
  }

  _group_chance(group) {
    return clampf(float(dget(GameAutoload._dict(this._orders_def(), "group_chance"), group, 1.0)), 0.0, 1.0);
  }

  _order_max_items() {
    return maxi(1, int(dget(this._orders_def(), "max_items", 2)));
  }

  // Built (or assumed built) stations of `group`, in station_order.
  order_options(group, assume_built = []) {
    let out = [];
    for (const id of this.station_ids()) {
      if ((this.is_built(id) || assume_built.has(id)) && this.menu_group(id) === group) {
        out.append(id);
      }
    }
    return out;
  }

  // Chance that option `id` is picked within its group (0 if not an option).
  _pick_share(id, opts) {
    if (!opts.has(id)) {
      return 0.0;
    }
    let wsum = 0.0;
    for (const o of opts) {
      wsum += this.order_weight(o);
    }
    if (wsum <= 0.0) {
      return 1.0 / float(opts.size());
    }
    return this.order_weight(id) / wsum;
  }

  // Every possible order with its probability: [{"ids": Array[String], "p"}],
  // ids in group order (= ticket, tray and bubble order). An order left empty
  // by optional groups falls back to chai (Sim does the same).
  order_mix(assume_built = []) {
    let empty = [];
    let combos = [{"ids": empty, "p": 1.0}];
    let cap = this._order_max_items();
    for (const g of this.order_groups()) {
      let opts = this.order_options(g, assume_built);
      if (opts.is_empty()) {
        continue;
      }
      let chance = this._group_chance(g);
      let next = [];
      for (const cv of combos) {
        let c = cv;
        let ids0 = c["ids"];
        let p0 = float(c["p"]);
        if (chance < 1.0 || ids0.size() >= cap) {
          let pskip = ids0.size() >= cap ? p0 : p0 * (1.0 - chance);
          if (pskip > 0.0) {
            next.append({"ids": ids0, "p": pskip});
          }
          if (ids0.size() >= cap) {
            continue;
          }
        }
        for (const o of opts) {
          let ps = chance * this._pick_share(o, opts);
          if (ps <= 0.0) {
            continue;
          }
          let ids = ids0.duplicate();
          ids.append(o);
          next.append({"ids": ids, "p": p0 * ps});
        }
      }
      combos = next;
    }
    for (const cv of combos) {
      let c = cv;
      let ids2 = c["ids"];
      if (ids2.is_empty()) {
        ids2.append("chai");
      }
    }
    return combos;
  }

  // Chance that a traveller orders station `id` (0.0 when neither built nor
  // assumed). 1.0 for every built station while each group has one.
  order_share(id, assume_built = []) {
    if (!(this.is_built(id) || assume_built.has(id))) {
      return 0.0;
    }
    let g = this.menu_group(id);
    if (!this.order_groups().has(g)) {
      return 0.0;
    }
    let opts = this.order_options(g, assume_built);
    let s = this._group_chance(g) * this._pick_share(id, opts);
    if (this.order_groups().size() > this._order_max_items()) {
      // Rare data setups (more groups than max_items): read it off the mix.
      s = 0.0;
      for (const cv of this.order_mix(assume_built)) {
        let c = cv;
        if (c["ids"].has(id)) {
          s += float(c["p"]);
        }
      }
    }
    return s;
  }

  // Expected items per order (2.0 once a dish station is built).
  expected_items(assume_built = []) {
    let n = 0.0;
    for (const cv of this.order_mix(assume_built)) {
      let c = cv;
      n += float(c["p"]) * float(c["ids"].size());
    }
    return n;
  }

  // Expected slowest cook per order (seconds, Σ p x max processing).
  expected_order_processing(assume_built = []) {
    let t = 0.0;
    for (const cv of this.order_mix(assume_built)) {
      let c = cv;
      let m = 0.0;
      for (const v of c["ids"]) {
        m = maxf(m, this.processing_time(str(v)));
      }
      t += float(c["p"]) * m;
    }
    return t;
  }

  // One traveller's order (§4): one station per group, drink first. No draw
  // from `rng` while a group has one option and chance 1 (the tutorial's
  // chai-only and chai + roti orders never touch it).
  pick_order(rng) {
    let out = [];
    let cap = this._order_max_items();
    for (const g of this.order_groups()) {
      if (out.size() >= cap) {
        break;
      }
      let opts = this.order_options(g);
      if (opts.is_empty()) {
        continue;
      }
      let chance = this._group_chance(g);
      if (chance < 1.0 && rng.randf() >= chance) {
        continue;
      }
      if (opts.size() === 1) {
        out.append(opts[0]);
        continue;
      }
      let wsum = 0.0;
      for (const o of opts) {
        wsum += this.order_weight(o);
      }
      let pick = opts[opts.size() - 1];
      if (wsum <= 0.0) {
        pick = opts[rng.randi() % opts.size()];
      } else {
        let r = rng.randf() * wsum;
        for (const o of opts) {
          r -= this.order_weight(o);
          if (r < 0.0) {
            pick = o;
            break;
          }
        }
      }
      out.append(pick);
    }
    return out;
  }

  // ================================================================ notes + analytics funnel
  note_seen(key) {
    return this.notes.has(key);
  }

  mark_note(key) {
    if (this.notes.has(key)) {
      return;
    }
    this.notes.append(key);
    this.request_save();
  }

  // Minutes of foreground free play (one decimal) for analytics.
  free_play_min() {
    return snappedf(this.free_play_s / 60.0, 0.1);
  }

  // A build was suggested to the player: source "note" (Munshi-ji), "tag"
  // (the world price tag) or "pad" (the ghost pad). Fires every time.
  log_build_prompt(id, source) {
    Analytics.event("build_prompt", {"id": id, "source": source, "min_since_tutorial": this.free_play_min()});
  }

  // Once per station: build_affordable (enabled, unbuilt, its "requires" built,
  // cash covers it; waiters ignored) and build_blocked (the same, but short of
  // "requires_waiters"). Checked every FUNNEL_SECONDS after the tutorial.
  _check_funnel() {
    for (const id of this.station_ids()) {
      if (this.is_built(id) || !this.is_enabled(id)) {
        continue;
      }
      let req = str(dget(this.station_def(id), "requires", ""));
      if (req !== "" && !this.is_built(req)) {
        continue;
      }
      if (!this.can_afford(this.build_cost(id))) {
        continue;
      }
      if (!this.note_seen("evt_afford_" + id)) {
        this.mark_note("evt_afford_" + id);
        Analytics.event("build_affordable", {"id": id, "min_since_tutorial": this.free_play_min(),
            "waiters": this.waiter_count(), "legacy": this.free_play_legacy});
      }
      if (this.waiter_count() < this.requires_waiters(id) && !this.note_seen("evt_blocked_" + id)) {
        this.mark_note("evt_blocked_" + id);
        Analytics.event("build_blocked", {"id": id, "reason": "waiters", "min_since_tutorial": this.free_play_min()});
      }
    }
  }

  // ================================================================ galla
  _gdef() {
    return GameAutoload._dict(this.eco, "galla");
  }

  galla_count() {
    return this.gallas.size();
  }

  galla_max() {
    return this._ycap("gallas_max", this._stage_cap("gallas_max", int(dget(this._gdef(), "max", 2))), this.gallas.size());
  }

  galla_level(i) {
    if (i < 0 || i >= this.gallas.size()) {
      return 1;
    }
    return this.gallas[i];
  }

  galla_max_level() {
    return int(dget(this._gdef(), "max_level", 100));
  }

  galla_level_maxed(i) {
    return this.galla_level(i) >= this.galla_max_level();
  }

  // Seconds per bill: 5.0 / 1.02^(level - 1).
  galla_service_time(i) {
    let g = this._gdef();
    return float(dget(g, "service_base", 5.0)) / pow(float(dget(g, "service_div", 1.02)), float(this.galla_level(i) - 1))
      / this._sys_float("staff", "person_mult", ["galla", i], 1.0);
  }

  // Travellers per minute (12.0 at level 1).
  galla_rate(i) {
    return 60.0 / this.galla_service_time(i);
  }

  // Header "PROCESSING n/MIN" (UI floors it with Fmt.int_floor).
  galla_total_rate() {
    let t = 0.0;
    for (let i = 0, _e = this.gallas.size(); i < _e; i++) {
      t += this.galla_rate(i);
    }
    return t;
  }

  galla_avg_service_time() {
    if (this.gallas.is_empty()) {
      return float(dget(this._gdef(), "service_base", 5.0));
    }
    let t = 0.0;
    for (let i = 0, _e = this.gallas.size(); i < _e; i++) {
      t += this.galla_service_time(i);
    }
    return t / float(this.gallas.size());
  }

  // Delay before the next bill starts after a sale (ref 0.15 s).
  galla_restart_delay() {
    return float(dget(this._gdef(), "restart_delay", 0.15));
  }

  galla_staff_name(i) {
    let names = GameAutoload._arr(this._gdef(), "staff");
    if (i >= 0 && i < names.size()) {
      return str(names[i]);
    }
    return fmt("Galla %d", (i + 1));
  }

  // Galla 1: 4 x 1.2^(lvl-1); galla 2: 10 x 1.2^(lvl-1).
  galla_upgrade_cost(i) {
    let g = this._gdef();
    let bases = GameAutoload._arr(g, "upgrade_cost_base");
    let base = 4.0;
    if (!bases.is_empty()) {
      let k = clampi(i, 0, bases.size() - 1);
      base = float(bases[k]) * pow(2.5, float(maxi(0, i - (bases.size() - 1))));
    }
    return snappedf(base * pow(float(dget(g, "upgrade_cost_growth", 1.2)), float(this.galla_level(i) - 1)), 0.01);
  }

  can_hire_galla() {
    return this.gallas.size() < this.galla_max();
  }

  // Cost of the next galla counter (50 for galla 2).
  galla_hire_cost() {
    let costs = GameAutoload._arr(this._gdef(), "hire_costs");
    let k = this.gallas.size() - 1;
    if (costs.is_empty()) {
      return 50.0;
    }
    if (k < costs.size()) {
      return float(costs[k]);
    }
    return float(costs[costs.size() - 1]) * pow(10.0, float(k - costs.size() + 1));
  }

  static UPGRADE_SOURCES = UPGRADE_SOURCES;

  _upgrade_bought(params, source) {
    if (UPGRADE_SOURCES.has(source)) {
      params["source"] = source;
    }
    Analytics.event("upgrade_bought", params);
  }

  buy_galla_upgrade(i, source = "") {
    if (i < 0 || i >= this.gallas.size() || this.galla_level_maxed(i)) {
      return false;
    }
    let cost = this.galla_upgrade_cost(i);
    if (!this.spend(cost, fmt("galla_up:%d", i))) {
      return false;
    }
    this.gallas[i] = this.gallas[i] + 1;
    this._upgrade_bought({"id": fmt("galla_%d", i), "kind": "galla", "value": this.gallas[i], "cost": cost}, source);
    this._refresh_abs_tasks();
    this._check_tasks();
    this.galla_changed.emit(i);
    this.rate_changed.emit(this.rate_per_min());
    this.request_save();
    return true;
  }

  buy_galla_hire(source = "") {
    if (!this.can_hire_galla()) {
      return false;
    }
    let cost = this.galla_hire_cost();
    if (!this.spend(cost, "galla_hire")) {
      return false;
    }
    this.gallas.append(1);
    let idx = this.gallas.size() - 1;
    this._upgrade_bought({"id": fmt("galla_%d", idx), "kind": "galla_hire", "value": this.gallas.size(), "cost": cost}, source);
    this._refresh_abs_tasks();
    this._check_tasks();
    this.galla_changed.emit(idx);
    this.rate_changed.emit(this.rate_per_min());
    this._staff_hired("cashiers");
    this.save_game();
    return true;
  }

  // ================================================================ waiters
  // Waiters walk cooked items from the counter pass to the seated traveller,
  // one item per trip. Every function taking `i` accepts i < 0 = waiter_pick().
  _wdef() {
    return GameAutoload._dict(this.eco, "waiters");
  }

  waiters_start() {
    return maxi(1, int(dget(this._wdef(), "start", 1)));
  }

  waiter_count() {
    return this.waiters.size();
  }

  // 3 roadside; waiters.max_family (4) in the family layout (C6.1).
  waiter_max() {
    if (this.layout_variant() === "family") {
      return maxi(this.waiters_start(), this._ycap("waiters_max", int(dget(this._wdef(), "max_family", dget(this._wdef(), "max", 3))), this.waiters.size()));
    }
    return maxi(this.waiters_start(), this._ycap("waiters_max", this._stage_cap("waiters_max", int(dget(this._wdef(), "max", 3))), this.waiters.size()));
  }

  // The waiter a no-index call refers to: lowest level, ties -> the first.
  waiter_pick() {
    let best = 0;
    for (let i = 0, _e = this.waiters.size(); i < _e; i++) {
      if (this.waiters[i] < this.waiters[best]) {
        best = i;
      }
    }
    return best;
  }

  _wi(i) {
    return i < 0 ? this.waiter_pick() : i;
  }

  waiter_level(i = -1) {
    let k = this._wi(i);
    if (k < 0 || k >= this.waiters.size()) {
      return 1;
    }
    return this.waiters[k];
  }

  waiter_max_level() {
    return int(dget(this._wdef(), "max_level", 100));
  }

  waiter_level_maxed(i = -1) {
    return this.waiter_level(i) >= this.waiter_max_level();
  }

  // Upgrade speed multiplier: 1.05^(level - 1) (the panel's "speed").
  waiter_speed_mult(i = -1) {
    return pow(float(dget(this._wdef(), "speed_step", 1.05)), float(this.waiter_level(i) - 1))
      * this._sys_float("staff", "person_mult", ["waiter", this._wi(i)], 1.0) * this._sys_float("izzat", "mult", ["waiters"], 1.0);
  }

  // Base waiter walk speed relative to a traveller's walk speed (waiters
  // "base_speed_ratio": 1.65 since the whole-order retune, 2026-10-20).
  waiter_base_speed_ratio() {
    return float(dget(this._wdef(), "base_speed_ratio", 1.65));
  }

  // Full walk speed relative to a traveller: base_speed_ratio x 1.05^(level - 1).
  // Sim: waiter speed = traveller walk speed x waiter_walk_mult(i).
  waiter_walk_mult(i = -1) {
    return this.waiter_base_speed_ratio() * this.waiter_speed_mult(i);
  }

  // Mean speed multiplier over all waiters (1.0 with no waiters).
  waiter_avg_speed_mult() {
    if (this.waiters.is_empty()) {
      return 1.0;
    }
    let t = 0.0;
    for (let i = 0, _e = this.waiters.size(); i < _e; i++) {
      t += this.waiter_speed_mult(i);
    }
    return t / float(this.waiters.size());
  }

  _waiter_trip_s() {
    return maxf(0.5, float(dget(this._wdef(), "trip_est_s", 4.5)));
  }

  // Estimated deliveries per minute for one waiter (pass -> seat -> back at
  // the design trip length). Display only, like galla_rate ("13.3/min").
  waiter_rate(i = -1) {
    return 60.0 * this.waiter_speed_mult(i) / this._waiter_trip_s();
  }

  // Estimated deliveries per minute for the whole floor (panel header).
  waiter_total_rate() {
    let t = 0.0;
    for (let i = 0, _e = this.waiters.size(); i < _e; i++) {
      t += this.waiter_rate(i);
    }
    return t;
  }

  waiter_staff_name(i = -1) {
    let names = GameAutoload._arr(this._wdef(), "names");
    let k = this._wi(i);
    // A stage before the dhaba can name its own staff (growth.stages[n]
    // "waiter_names": the cart's waiter is Chhotu, 9 Nov).
    if (this._stage < STAGE_DHABA) {
      let sn = dget(this.stage_def(), "waiter_names", []);
      if (Array.isArray(sn) && k >= 0 && k < sn.size()) {
        return str(sn[k]);
      }
    }
    if (k >= 0 && k < names.size()) {
      return str(names[k]);
    }
    return fmt("Waiter %d", (k + 1));
  }

  // 6 x 1.2^(level - 1) (same base for every waiter unless the json gives a list).
  waiter_upgrade_cost(i = -1) {
    let w = this._wdef();
    let k = this._wi(i);
    let base = 6.0;
    let bv = dget(w, "upgrade_cost_base", 6.0);
    if (Array.isArray(bv)) {
      let bases = bv;
      if (!bases.is_empty()) {
        base = float(bases[clampi(k, 0, bases.size() - 1)]);
      }
    } else {
      base = float(bv);
    }
    return snappedf(base * pow(float(dget(w, "upgrade_cost_growth", 1.2)), float(this.waiter_level(k) - 1)) * this.difficulty_cost_mult(), 0.01);
  }

  can_hire_waiter() {
    return this.waiters.size() < this.waiter_max();
  }

  waiter_hire_maxed() {
    return !this.can_hire_waiter();
  }

  // Cost of the next waiter: 40 for the second, 120 for the third (x the
  // difficulty dial from the exempt_waiter_hires-th extra waiter on: the 3rd).
  waiter_hire_cost() {
    let costs = GameAutoload._arr(this._wdef(), "hire_costs");
    let k = maxi(0, this.waiters.size() - this.waiters_start());
    let dial = k >= int(dget(this._ddef(), "exempt_waiter_hires", 1)) ? this.difficulty_cost_mult() : 1.0;
    if (costs.is_empty()) {
      return snappedf(40.0 * pow(3.0, float(k)) * dial, 0.01);
    }
    if (k < costs.size()) {
      return snappedf(float(costs[k]) * dial, 0.01);
    }
    return snappedf(float(costs[costs.size() - 1]) * pow(float(dget(this._wdef(), "hire_cost_growth", 3.0)), float(k - costs.size() + 1)) * dial, 0.01);
  }

  buy_waiter_upgrade(i = -1, source = "") {
    let k = this._wi(i);
    if (k < 0 || k >= this.waiters.size() || this.waiter_level_maxed(k)) {
      return false;
    }
    let cost = this.waiter_upgrade_cost(k);
    if (!this.spend(cost, fmt("waiter_up:%d", k))) {
      return false;
    }
    let tray_was = this.waiter_tray_orders(k);
    this.waiters[k] = this.waiters[k] + 1;
    this._upgrade_bought({"id": fmt("waiter_%d", k), "kind": "waiter", "value": this.waiters[k], "cost": cost}, source);
    this._refresh_abs_tasks();
    this._check_tasks();
    this.waiter_upgraded.emit(k);
    this.waiter_changed.emit();
    let tray_now = this.waiter_tray_orders(k);
    if (tray_now !== tray_was) {
      this.waiter_tray_changed.emit(k, tray_now);
    }
    this.rate_changed.emit(this.rate_per_min());
    this.request_save();
    return true;
  }

  buy_waiter_hire(source = "") {
    if (!this.can_hire_waiter()) {
      return false;
    }
    let cost = this.waiter_hire_cost();
    if (!this.spend(cost, "waiter_hire")) {
      return false;
    }
    this.waiters.append(1);
    let idx = this.waiters.size() - 1;
    this._upgrade_bought({"id": fmt("waiter_%d", idx), "kind": "waiter_hire", "value": this.waiters.size(), "cost": cost}, source);
    this._refresh_abs_tasks();
    this._check_tasks();
    this.waiter_hired.emit(idx);
    this.waiter_changed.emit();
    this.rate_changed.emit(this.rate_per_min());
    this._staff_hired("waiters");
    this.save_game();
    return true;
  }

  // Trips one whole order takes relative to a one-item trip (2026-10-20: a
  // waiter carries the whole order - one drink + one dish, expected_items() -
  // in one trip; each further item adds "order_extra_item_share" of a trip
  // for the extra pass).
  waiter_order_trip_mult() {
    let items = maxf(1.0, this.expected_items());
    return 1.0 + maxf(0.0, float(dget(this._wdef(), "order_extra_item_share", 0.35))) * (items - 1.0);
  }

  // Estimated travellers/min the waiters can serve (one trip per traveller,
  // the whole order on the tray). Used for offline/real income. Core and feel
  // C3.4: x the mean tray factor over the waiters (1 + waiters.tray_batch_est
  // x (orders a trip - 1); 1.0 below the first tray level).
  waiter_capacity_per_min() {
    return this.waiter_total_rate() / this.waiter_order_trip_mult() * this._tray_factor_mean();
  }

  _tray_factor_mean() {
    if (this.waiters.is_empty()) {
      return 1.0;
    }
    let be = maxf(0.0, float(dget(this._wdef(), "tray_batch_est", 0.45)));
    let t = 0.0;
    for (let i = 0, _e = this.waiters.size(); i < _e; i++) {
      t += 1.0 + be * float(this.waiter_tray_orders(i) - 1);
    }
    return t / float(this.waiters.size());
  }

  // C3.4: orders waiter i carries in one trip: 1 + the waiters.tray_levels
  // (15, 30) his level has reached. i < 0 = waiter_pick().
  waiter_tray_orders(i) {
    let lvl = this.waiter_level(i);
    let n = 1;
    for (const v of GameAutoload._arr(this._wdef(), "tray_levels")) {
      if (lvl >= int(v)) {
        n += 1;
      }
    }
    return n;
  }

  // C3.4: the next tray level of waiter i (0 when none is left).
  tray_next_level(i) {
    let lvl = this.waiter_level(i);
    for (const v of GameAutoload._arr(this._wdef(), "tray_levels")) {
      if (int(v) > lvl) {
        return int(v);
      }
    }
    return 0;
  }

  // ================================================================ seating
  // Table sets on the dhaba floor: 1 dining table + 2 charpais = 4 seats each.
  _sdef() {
    return GameAutoload._dict(this.eco, "seating");
  }

  tables_start() {
    return maxi(1, int(dget(this._sdef(), "tables_start", 2)));
  }

  table_count() {
    return this.table_sets;
  }

  // 5 roadside; seating.tables_max_family (8) in the family layout (C6.1).
  table_max() {
    if (this.layout_variant() === "family") {
      return maxi(this._tables_start_now(), this._ycap("tables_max", int(dget(this._sdef(), "tables_max_family", dget(this._sdef(), "tables_max", 5))), this.table_sets));
    }
    return maxi(this.tables_start(), this._ycap("tables_max", this._stage_cap("tables_max", int(dget(this._sdef(), "tables_max", 5))), this.table_sets));
  }

  // The tables a dhaba of this layout starts with: tables_start (2) roadside,
  // seating.tables_start_family (3) in the family layout (table costs count
  // from here, and a load never clamps below it).
  _tables_start_now() {
    if (this.layout_variant() === "family") {
      return maxi(1, int(dget(this._sdef(), "tables_start_family", this.tables_start())));
    }
    return this.tables_start();
  }

  seats_per_table() {
    return maxi(1, int(dget(this._sdef(), "seats_per_table", 4)));
  }

  seats_total() {
    return this.table_sets * this.seats_per_table();
  }

  // SEATS n/max on the SEATING panel: the most seats at this stage (20).
  seats_max() {
    return this.table_max() * this.seats_per_table();
  }

  table_maxed() {
    return this.table_sets >= this.table_max();
  }

  can_buy_table() {
    return !this.table_maxed();
  }

  // Price tag of table set `index` (0-based; the first new one is index
  // tables_start() = 2): 30, 75, 180, then x2.4 each (x the difficulty dial
  // from the exempt_tables-th new table on: table 4).
  table_cost_at(index) {
    let sd = this._sdef();
    let costs = GameAutoload._arr(sd, "table_costs");
    let growth = float(dget(sd, "table_cost_growth", 2.4));
    let k = maxi(0, index - this._tables_start_now());
    let dial = k >= int(dget(this._ddef(), "exempt_tables", 1)) ? this.difficulty_cost_mult() : 1.0;
    if (costs.is_empty()) {
      return snappedf(30.0 * pow(growth, float(k)) * dial, 0.01);
    }
    if (k < costs.size()) {
      return snappedf(float(costs[k]) * dial, 0.01);
    }
    return snappedf(float(costs[costs.size() - 1]) * pow(growth, float(k - costs.size() + 1)) * dial, 0.01);
  }

  // Cost of the next table set (the ghost at index table_count()).
  table_cost() {
    return this.table_cost_at(this.table_sets);
  }

  table_affordable() {
    return this.can_buy_table() && this.can_afford(this.table_cost());
  }

  // Adds the next table set (index table_count() before the call).
  buy_table(source = "") {
    if (!this.can_buy_table()) {
      return false;
    }
    let cost = this.table_cost();
    if (!this.spend(cost, "table")) {
      return false;
    }
    let idx = this.table_sets;
    this.table_sets += 1;
    this._upgrade_bought({"id": fmt("table_%d", idx), "kind": "table", "value": this.table_sets, "cost": cost}, source);
    this._refresh_abs_tasks();
    this._check_tasks();
    this.table_added.emit(idx);
    this.seating_changed.emit();
    this.rate_changed.emit(this.rate_per_min());
    this.save_game();
    return true;
  }

  // Seconds a served traveller eats before walking to the galla (3.0).
  eat_time() {
    return float(dget(this._sdef(), "eat_s", 3.0));
  }

  // Seconds a traveller waits at the door for a seat before giving up. Core
  // and feel C2.1: seating.give_up_s 0 (or less) = never (INF); the door line
  // waits for a seat.
  seat_give_up_time() {
    let g = float(dget(this._sdef(), "give_up_s", 8.0));
    return g <= 0.0 ? INF : g;
  }

  // Longest "waiting for a seat" line just inside the door.
  door_line_max() {
    return maxi(1, int(dget(this._sdef(), "door_line_max", 4)));
  }

  // Any other seating value from economy_v3.json.
  seating_value(key, default_ = null) {
    return dget(this._sdef(), key, default_);
  }

  // Any other waiter value from economy_v3.json ("names", "title", "info"...).
  waiter_value(key, default_ = null) {
    return dget(this._wdef(), key, default_);
  }

  // Estimated seconds a traveller holds a seat (cook + delivery + eat).
  _seat_dwell_estimate() {
    let proc = this.expected_order_processing();
    let trip = this._waiter_trip_s() * this.waiter_order_trip_mult() / maxf(0.1, this.waiter_avg_speed_mult());
    let dwell = proc + 0.6 * trip + this.eat_time();
    return dwell + float(dget(this._sdef(), "sit_overhead_s", 1.5));
  }

  // Estimated travellers/min the seats can turn over (offline/real income).
  seating_capacity_per_min() {
    return float(this.seats_total()) * 60.0 / maxf(1.0, this._seat_dwell_estimate());
  }

  // ================================================================ money
  // VIP x2 (and the optional remove-ads bonus, 1.0 by default).
  income_mult() {
    let inc = GameAutoload._dict(this.eco, "income");
    let m = 1.0;
    if (this.vip) {
      m *= float(dget(inc, "vip_mult", 2.0));
    }
    if (this.remove_ads) {
      m *= float(dget(inc, "remove_ads_mult", 1.0));
    }
    // Stage 2: the regulars' tips less the partners' cut (1.0 without the year).
    // Stage 4: Izzat's "prices" perk.
    return m * this._sys_float("staff", "income_mult", [], 1.0) * this._sys_float("izzat", "mult", ["prices"], 1.0);
  }

  // A traveller paid at a galla: applies VIP, credits instantly (same frame as
  // the burst), feeds the earned/billed tasks and refreshes the HUD rate.
  // Returns the final amount (show it as the floating sale number).
  add_sale(amount, _world_pos = Vector3.ZERO) {
    let paid = snappedf(amount * this.income_mult(), 0.01);
    if (this.hud_reveal < HUD_MONEY) {
      this.hud_reveal = HUD_MONEY;
    }
    this.sales_total += 1;
    this.lifetime_earned += paid;
    this._rate_add_sale(paid);
    this.cash += paid;
    this._task_add("earned", "", paid);
    this._task_add("billed", "", 1.0);
    this._check_tasks();
    this.rate_changed.emit(this.rate_per_min());
    return paid;
  }

  // Task / ad / chest / offline rewards. Credited at once (the HUD count-up is
  // visual only); counts toward "earned" tasks like the reference.
  add_reward(amount, source = "reward") {
    if (amount <= 0.0) {
      return;
    }
    this.lifetime_earned += amount;
    this.reward_added.emit(amount, source);
    this.cash += amount;
    this._task_add("earned", "", amount);
    this._check_tasks();
    Analytics.event("reward", {"source": source, "amount": amount});
    this.request_save();
  }

  can_afford(amount) {
    return this.cash + 0.0001 >= amount;
  }

  // The one choke point of every cash purchase. Core and feel C3.3: emits
  // cash_spent(amount, what) after the deduction (`what` per build plan 2.4;
  // nothing is emitted for a free purchase).
  spend(amount, what = "") {
    if (this._visiting) {
      return false; // nothing is bought in a friend's dhaba
    }
    if (amount <= 0.0) {
      return true;
    }
    if (!this.can_afford(amount)) {
      return false;
    }
    this.cash = maxf(0.0, this.cash - amount);
    if (this._build_refundable(what)) {
      this._build_job["spent"] = float(dget(this._build_job, "spent", 0.0)) + amount;
    }
    this.cash_spent.emit(amount, what);
    return true;
  }

  // Audit fix (7 Nov): while a renovation or move is being built the old dhaba
  // trades on, but its finish resets levels, staff, cooks, speed steps and
  // tables (a move also every counter built after the start). Cash spent on
  // those meanwhile is paid back when the reset happens (_complete_build_job).
  // Signboard levels survive the reset, so they are not counted.
  _build_refundable(what) {
    let kind = this.build_job_kind();
    if (kind !== "renovation" && kind !== "move") {
      return false;
    }
    for (const pre of ["level:", "hire:", "speed:", "waiter_up", "waiter_hire", "galla_up", "galla_hire", "table"]) {
      if (what.begins_with(pre)) {
        return true;
      }
    }
    if (what.begins_with("build:")) {
      return kind === "move" && !bool(dget(this.station_def(what.substr(6)), "start_built", false));
    }
    return false;
  }

  // Visible top-up (A9.4; the tutorial before a purchase it walks through):
  // cash = max(cash, amount). The added part is announced with
  // reward_added(diff, source) first (the HUD shows "+X from Munshi-ji" for
  // "munshi_gift"), but it is NOT an earning: no "earned" task progress and no
  // lifetime_earned (pacing unchanged). Returns what was added (0 = nothing).
  grant_cash_floor(amount, source = "munshi_gift") {
    let diff = amount - this.cash;
    if (diff <= 0.005) {
      return 0.0;
    }
    this.reward_added.emit(diff, source);
    this.cash = amount;
    this.request_save();
    Analytics.event("reward", {"source": source, "amount": diff});
    return diff;
  }

  add_sikke(n) {
    if (n !== 0) {
      this.sikke = this.sikke + n;
      this.request_save();
    }
  }

  spend_sikke(n) {
    if (this._visiting) {
      return false;
    }
    if (n <= 0) {
      return true;
    }
    if (this.sikke < n) {
      return false;
    }
    this.sikke = this.sikke - n;
    this.request_save();
    return true;
  }

  // HUD "/min" and the rate_changed payload (reference units, VIP applied),
  // computed AFTER a purchase is applied (D4): what the dhaba really takes in.
  // RATE_MODE "estimate": takings_estimate_per_min(); "rolling": the measured
  // sales of the last 60 s through an EMA (the estimate until 30 s of data).
  rate_per_min() {
    // Stage 4: the hotel's nightly pay joins the HUD rate (never the reward rate).
    // Stage 5: so does the old dhaba's share (the branch).
    const hotel = this._sys_float("hotel", "per_min", [], 0.0) + this._sys_float("branch", "per_min", [], 0.0);
    if (RATE_MODE === "rolling" && this.measured_income_per_min() >= 0.0 && this._rate_ema >= 0.0) {
      return this._rate_ema + hotel;
    }
    return this.takings_estimate_per_min() + hotel;
  }

  // Round 2: the rate every reward sized "in minutes" is minutes of (the
  // wall-ad bubble, the chest gift, generated KAAM rewards and "earned"
  // targets, a card's "reward_minutes"). eco "rewards.basis" "real" = the HUD
  // takings /min WITHOUT VIP (VIP doubles sales once, never the rewards on
  // top); "capacity" = 0.3.2's capacity_per_min().
  reward_rate_per_min() {
    if (str(dget(GameAutoload._dict(this.eco, "rewards"), "basis", "capacity")) === "real") {
      return this.takings_estimate_per_min() / maxf(1.0, this.income_mult());
    }
    return this.capacity_per_min();
  }

  // The OLD HUD rate: sum of station income/min (theoretical capacity, VIP
  // applied). MAX INCOME on the station sheet and the HISAAB cards (rewards
  // read reward_rate_per_min() since round 2).
  capacity_per_min() {
    let t = 0.0;
    for (const id of this.station_ids()) {
      t += this.station_income_per_min(id);
    }
    return t;
  }

  // real_income_per_min()'s formula, but the arrival term is the Sim's live
  // arrival ramp when RATE_LIVE_ARRIVALS and a sample exists (the config
  // travellers_per_min() caps it): the ramp is what actually walks in.
  // Core and feel C5.3: the arrival cap is travellers_per_min() +
  // signboard_bonus_tpm() (18 at level 0, as before).
  takings_estimate_per_min() {
    return this._takings_thr() * this.earning_per_traveller();
  }

  // takings_estimate_per_min()'s throughput (travellers / min).
  _takings_thr() {
    let arr = this.arrivals_cap_per_min();
    if (RATE_LIVE_ARRIVALS && this._live_arrivals > 0.0) {
      arr = minf(arr, this._live_arrivals);
    }
    let thr = minf(arr, minf(this.serving_capacity_per_min(), this.galla_total_rate()));
    return minf(thr, minf(this.waiter_capacity_per_min(), this.seating_capacity_per_min()));
  }

  // Game's arrival stage (travellers / min): the config's travellers_per_min()
  // plus the signboard (C5.3). The Sim's own ramp cap is ramp_max_tpm + the
  // same bonus.
  arrivals_cap_per_min() {
    return this.travellers_per_min() + this.signboard_bonus_tpm();
  }

  // Sales (add_sale only, never rewards or top-ups) over the last 60 unpaused
  // seconds, per minute (reference units, VIP applied); -1.0 until
  // RATE_MIN_SAMPLE_S of samples exist.
  measured_income_per_min() {
    let covered = float(this._rate_full) * RATE_BUCKET_S + this._rate_bucket_t;
    if (covered < RATE_MIN_SAMPLE_S) {
      return -1.0;
    }
    let total = 0.0;
    for (const v of this._rate_buckets) {
      total += v;
    }
    return total / covered * 60.0;
  }

  _reset_rate_samples() {
    if (this._rate_buckets.size() !== RATE_BUCKETS) {
      this._rate_buckets.resize(RATE_BUCKETS);
    }
    this._rate_buckets.fill(0.0);
    this._rate_bi = 0;
    this._rate_bucket_t = 0.0;
    this._rate_full = 0;
    this._rate_ema = -1.0;
    this._live_arrivals = -1.0;
  }

  _rate_add_sale(paid) {
    if (this._rate_buckets.size() !== RATE_BUCKETS) {
      this._reset_rate_samples();
    }
    this._rate_buckets[this._rate_bi] += paid;
  }

  // Ring of RATE_BUCKETS slots: up to RATE_BUCKETS - 1 full buckets + the open
  // one (no allocations). The oldest full bucket drops out when a new one
  // opens, so the sum covers the last 55..60 unpaused seconds.
  _tick_rate_buckets(delta) {
    if (this._rate_buckets.size() !== RATE_BUCKETS) {
      this._reset_rate_samples();
    }
    this._rate_bucket_t += delta;
    if (this._rate_bucket_t < RATE_BUCKET_S) {
      return;
    }
    this._rate_bucket_t -= RATE_BUCKET_S;
    this._rate_full = mini(this._rate_full + 1, RATE_BUCKETS - 1);
    this._rate_bi = (this._rate_bi + 1) % this._rate_buckets.size();
    this._rate_buckets[this._rate_bi] = 0.0;
    let m = this.measured_income_per_min();
    if (m >= 0.0) {
      let k = 1.0 - exp(-RATE_BUCKET_S / RATE_EMA_S);
      this._rate_ema = this._rate_ema < 0.0 ? m : lerpf(this._rate_ema, m, k);
    }
    if (RATE_MODE === "rolling") {
      this._emit_rate_now();
    }
  }

  // Which stage limits the travellers/min: "arrivals", "kitchen", "gallas",
  // "waiters" or "seats" - the smallest of travellers_per_min() (the config,
  // never the live ramp: the ramp follows capacity), serving_capacity_per_min(),
  // galla_total_rate(), waiter_capacity_per_min(), seating_capacity_per_min().
  // Ties within 1 %: waiters > seats > gallas > kitchen > arrivals.
  bottleneck() {
    return this._bottleneck_of(this._stage_rates());
  }

  // {"stage", "rates" {arrivals, kitchen, gallas, waiters, seats} (travellers
  // /min), "station" (the built station with the lowest capacity / order
  // share, "" if none), "throughput" (the smallest rate), "label"
  // ("TRAVELLERS", the station's name e.g. "TANDOOR", "CASHIERS", "WAITERS",
  // "SEATS")}.
  bottleneck_info() {
    let rates = this._stage_rates();
    let stage = this._bottleneck_of(rates);
    let station = "";
    let best = INF;
    for (const id of this.built_station_ids()) {
      let sh = this.order_share(id);
      if (sh <= 0.0) {
        continue;
      }
      let c = this.station_capacity_per_min(id) / sh;
      if (c < best) {
        best = c;
        station = id;
      }
    }
    let thr = INF;
    for (const k of dkeys(rates)) {
      thr = minf(thr, float(rates[k]));
    }
    let label = str(dget(BOTTLENECK_LABELS, stage, ""));
    if (stage === "kitchen") {
      label = station !== "" ? this.station_name(station) : "KITCHEN";
    }
    return {"stage": stage, "rates": rates, "station": station, "throughput": thr, "label": label};
  }

  // Station sheet "Limit: <X>" (A6.4): "" when the station is not built, when
  // its own rate (capacity / order share) is within LIMIT_SLACK of the
  // throughput, or when it is itself the kitchen bottleneck; otherwise the
  // limiting stage's label ("WAITERS", "TANDOOR"...).
  station_limit(id) {
    if (!this.is_built(id)) {
      return "";
    }
    let sh = this.order_share(id);
    if (sh <= 0.0) {
      return "";
    }
    let info = this.bottleneck_info();
    let own = this.station_capacity_per_min(id) / sh;
    if (own <= float(info["throughput"]) * LIMIT_SLACK) {
      return "";
    }
    if (str(info["stage"]) === "kitchen" && str(info["station"]) === id) {
      return "";
    }
    return str(info["label"]);
  }

  _stage_rates() {
    return {
      "arrivals": this.arrivals_cap_per_min(),
      "kitchen": this.serving_capacity_per_min(),
      "gallas": this.galla_total_rate(),
      "waiters": this.waiter_capacity_per_min(),
      "seats": this.seating_capacity_per_min(),
    };
  }

  // The stage with the smallest rate; within BOTTLENECK_TIE of the minimum the
  // first of BOTTLENECK_ORDER wins.
  _bottleneck_of(rates) {
    let lo = INF;
    for (const k of BOTTLENECK_ORDER) {
      if (dhas(rates, k)) {
        lo = minf(lo, float(rates[k]));
      }
    }
    for (const k of BOTTLENECK_ORDER) {
      if (dhas(rates, k) && float(rates[k]) <= lo * (1.0 + BOTTLENECK_TIE) + 0.000001) {
        return k;
      }
    }
    return "arrivals";
  }

  // What one traveller pays on average (VIP applied): Σ order share x price
  // over the built stations (= every built price while each menu group has one).
  // Core and feel C6.2: price_mean() (today's special included).
  earning_per_traveller() {
    let t = 0.0;
    for (const id of this.station_ids()) {
      if (this.is_built(id)) {
        t += this.order_share(id) * this.price_mean(id);
      }
    }
    return t * this.income_mult();
  }

  // Bottleneck station capacity (travellers/min): min over the built stations
  // of capacity / order share (a station half the travellers order from can
  // serve twice its own rate of travellers).
  serving_capacity_per_min() {
    let cap = -1.0;
    for (const id of this.station_ids()) {
      if (this.is_built(id)) {
        let sh = this.order_share(id);
        if (sh <= 0.0) {
          continue;
        }
        let c = this.station_capacity_per_min(id) / sh;
        cap = cap < 0.0 ? c : minf(cap, c);
      }
    }
    return maxf(cap, 0.0);
  }

  // Realistic takings/min: arrivals limited by stations, waiters, seats and
  // gallas (estimates; feeds offline earnings).
  real_income_per_min() {
    let thr = minf(this.arrivals_cap_per_min(), minf(this.serving_capacity_per_min(), this.galla_total_rate()));
    thr = minf(thr, minf(this.waiter_capacity_per_min(), this.seating_capacity_per_min()));
    // Stage 4: the hotel earns while away under the same rule.
    return thr * this.earning_per_traveller() + this._sys_float("hotel", "per_min", [], 0.0)
        + this._sys_float("branch", "per_min", [], 0.0);
  }

  // ================================================================ STAFF (round 2 step 2)
  // "waiters" / "cashiers" / "cooks" for any name in STAFF_ROLE_ALIAS
  // ("waiter", "galla", "cook"...); "" when unknown.
  static staff_role(role) {
    return str(dget(STAFF_ROLE_ALIAS, role.strip_edges().to_lower(), ""));
  }

  // The STAFF tab that fixes a Game stage: "waiters" -> "waiters", "gallas" ->
  // "cashiers", "kitchen" -> "cooks"; "" for "seats" / "arrivals" (BUILD / none).
  static stage_role(stage) {
    return str(dget(STAGE_ROLE, stage, ""));
  }

  // The counter a cook hire means: `station` when given, else the limiting
  // kitchen station (bottleneck_info().station) while it can take a cook, else
  // the built counter with the least capacity for its order share that can;
  // "" when every built counter has all its cooks.
  staff_cook_station(station = "") {
    if (station !== "") {
      return station;
    }
    let lim = str(dget(this.bottleneck_info(), "station", ""));
    if (lim !== "" && this.is_built(lim) && !this.hire_maxed(lim)) {
      return lim;
    }
    let best = "";
    let lo = INF;
    for (const id of this.built_station_ids()) {
      if (this.hire_maxed(id)) {
        continue;
      }
      let sh = this.order_share(id);
      let c = sh > 0.0 ? this.station_capacity_per_min(id) / sh : INF;
      if (best === "" || c < lo) {
        lo = c;
        best = id;
      }
    }
    return best;
  }

  // One more person of `role` can be hired (cooks: at `station` or
  // staff_cook_station()).
  staff_can_hire(role, station = "") {
    switch (GameAutoload.staff_role(role)) {
      case "waiters": {
        return this.can_hire_waiter();
      }
      case "cashiers": {
        return this.can_hire_galla();
      }
      case "cooks": {
        let st = this.staff_cook_station(station);
        return st !== "" && this.is_built(st) && !this.hire_maxed(st);
      }
    }
    return false;
  }

  // Price of that hire (reference units, the dial applied); 0.0 when it
  // cannot be hired.
  staff_hire_cost(role, station = "") {
    if (!this.staff_can_hire(role, station)) {
      return 0.0;
    }
    switch (GameAutoload.staff_role(role)) {
      case "waiters": {
        return this.waiter_hire_cost();
      }
      case "cashiers": {
        return this.galla_hire_cost();
      }
      case "cooks": {
        return this.hire_cost(this.staff_cook_station(station));
      }
    }
    return 0.0;
  }

  // People of `role` now. Cooks: at `station`, or every cook at the built
  // counters when station is "".
  staff_count(role, station = "") {
    switch (GameAutoload.staff_role(role)) {
      case "waiters": {
        return this.waiters.size();
      }
      case "cashiers": {
        return this.gallas.size();
      }
      case "cooks": {
        if (station !== "") {
          return this.is_built(station) ? this.station_employees(station) : 0;
        }
        let n = 0;
        for (const id of this.built_station_ids()) {
          n += this.station_employees(id);
        }
        return n;
      }
    }
    return 0;
  }

  // The most people of `role` (cooks: per counter, or summed over the built
  // counters when station is "").
  staff_max(role, station = "") {
    switch (GameAutoload.staff_role(role)) {
      case "waiters": {
        return this.waiter_max();
      }
      case "cashiers": {
        return this.galla_max();
      }
      case "cooks": {
        if (station !== "") {
          return this.station_employees_max(station);
        }
        let n = 0;
        for (const id of this.built_station_ids()) {
          n += this.station_employees_max(id);
        }
        return n;
      }
    }
    return 0;
  }

  // Buys one hire of `role` through the usual path (buy_waiter_hire,
  // buy_galla_hire, buy_hire(station)): same analytics, tasks and signals.
  // For the 2-tap hire card; the STAFF panel may call the old buyers directly.
  buy_staff_hire(role, station = "", source = "") {
    switch (GameAutoload.staff_role(role)) {
      case "waiters": {
        return this.buy_waiter_hire(source);
      }
      case "cashiers": {
        return this.buy_galla_hire(source);
      }
      case "cooks": {
        let st = this.staff_cook_station(station);
        return st !== "" && this.buy_hire(st);
      }
    }
    return false;
  }

  // WHAT IF one more person of `role` were hired (pure: nothing is bought,
  // nothing is emitted or saved). Seconds and money in reference units, the
  // takings with VIP like the HUD. {} for an unknown role. Keys:
  //  role, station (cooks: the counter; "" otherwise), can_hire, cost,
  //  affordable, count, count_after, max,
  //  unit       "food" for waiters AND cooks (a seated traveller's wait for
  //             his whole order: the HISAAB AVG FOOD WAIT) or "bill" for
  //             cashiers (joining the bill line -> paid),
  //  wait_before, wait_after   seconds, the effect to print ("Food waits 12 s
  //             now. With 3 waiters: about 7 s." / "Bills wait 30 s now. With
  //             2 cashiers: about 18 s."); wait_after <= wait_before, equal
  //             when the hire is not possible or would not shorten it,
  //  every_before, every_after seconds between serves at full pace for that
  //             role: waiters 60 / their capacity ("Serves an order every
  //             4.5 s now. With 2 waiters: every 2.3 s."), cashiers 60 / bills
  //             per minute, cooks the counter's brew time / cooks ("A roti
  //             every 4.0 s now. With 2 cooks: every 2.0 s."),
  //  wait_floor  the part of wait_before no hire removes (cooking + walking,
  //             or the bill itself),
  //  measured    wait_before is anchored on the Sim's measured waits (false =
  //             the model alone, e.g. before the first plate of a session),
  //  limit       this role is the stage that limits the travellers / min now
  //             (cooks: this counter is the slowest),
  //  stage_before, stage_after  bottleneck() now and after the hire,
  //  income_before, income_after, gain_per_min   takings / min (the HUD rate,
  //             scaled by the throughput gain),
  //  arrivals_before, arrivals_after  travellers / min served (the live ramp,
  //             and the ramp scaled to the new throughput),
  //  cashiers also: line (travellers standing in the bill lines now);
  //  cooks also: station_wait_before / station_wait_after (a ticket at that
  //             counter: the wait for a cook + the brew, model).
  // Model (calibrated on staged headless runs, 4 seeds): the queue waits are
  // Sakasegawa's M/M/c x STAFF_QUEUE_V (the Sim's arrival ramp keeps the
  // arrivals regular, so the queues are ~5x shorter than Poisson's) with the
  // utilisation capped at STAFF_RHO_MAX; the food floor is the cooking plus
  // STAFF_FLOOR_TRIP_K whole-order trips; "now" is the measured EMA (or an
  // order waiting on the pass, whichever is longer) and its part above the
  // floor shrinks by the model's queue ratio (kitchen + waiters) after the hire.
  preview_hire(role, station = "") {
    let r = GameAutoload.staff_role(role);
    if (r === "") {
      return {};
    }
    let key = fmt("pv|%s|%s", r, station);
    let hit = this._staff_cached(key, STAFF_CACHE_S);
    let out = is_dict(hit) ? hit : this._staff_store(key, this._preview_hire_now(r, station));
    out = ddup(out);
    out["affordable"] = bool(out["can_hire"]) && this.can_afford(float(out["cost"]));
    return out;
  }

  _preview_hire_now(r, station) {
    let st = r === "cooks" ? this.staff_cook_station(station) : "";
    let can = this.staff_can_hire(r, st);
    let cost = this.staff_hire_cost(r, st);
    let rates_b = this._stage_rates();
    let rates_a = can ? this._staff_what_if(r, st, this.cb('_stage_rates')) : rates_b;
    let thr_b = this._min_rate(rates_b);
    let thr_a = this._min_rate(rates_a);
    let k = thr_b > 0.0 ? maxf(1.0, thr_a / thr_b) : 1.0;
    let lam_b = this._staff_load(thr_b);
    let lam_a = lam_b * k;
    let inc_b = this.takings_estimate_per_min();
    let stage_b = this._bottleneck_of(rates_b);
    let limit = GameAutoload.stage_role(stage_b) === r;
    if (r === "cooks" && limit) {
      limit = str(dget(this.bottleneck_info(), "station", "")) === st;
    }
    let n = this.staff_count(r, st);
    let out = {
      "role": r, "station": st, "can_hire": can, "cost": cost, "affordable": can && this.can_afford(cost),
      "count": n, "count_after": n + (can ? 1 : 0), "max": this.staff_max(r, st),
      "limit": limit, "stage_before": stage_b, "stage_after": this._bottleneck_of(rates_a),
      "income_before": inc_b, "income_after": inc_b * k, "gain_per_min": inc_b * (k - 1.0),
      "arrivals_before": lam_b, "arrivals_after": lam_a,
    };
    if (r === "cashiers") {
      this._preview_cashiers(out, can, lam_b, lam_a);
    } else {
      this._preview_food(out, r, st, can, lam_b, lam_a);
    }
    return out;
  }

  // Food wait (waiters and cooks): floor + kitchen queue + waiter queue.
  _preview_food(out, r, st, can, lam_b, lam_a) {
    let fb = this._food_model(lam_b);
    let fa = fb;
    if (can) {
      fa = this._staff_what_if(r, st, bindv(this.cb('_food_model'), lam_a));
    }
    let floor_b = float(fb["floor"]);
    let q_b = float(fb["kitchen"]) + float(fb["waiters"]);
    let q_a = float(fa["kitchen"]) + float(fa["waiters"]);
    let now = this._food_now(floor_b);
    let measured = now >= 0.0;
    let wait_b = measured ? now : floor_b + q_b;
    let wait_a = wait_b;
    if (can) {
      let excess = maxf(0.0, wait_b - floor_b);
      // Model with no queue to shrink: keep the measured excess as it is.
      let ratio = q_b > 0.05 ? clampf(q_a / q_b, 0.0, 1.0) : 1.0;
      wait_a = minf(wait_b, float(fa["floor"]) + excess * ratio);
    }
    out["unit"] = "food";
    out["wait_before"] = wait_b;
    out["wait_after"] = wait_a;
    out["wait_floor"] = minf(floor_b, wait_b);
    out["measured"] = measured;
    if (r === "waiters") {
      out["every_before"] = 60.0 / maxf(0.01, float(fb["cap_w"]));
      out["every_after"] = 60.0 / maxf(0.01, float(fa["cap_w"]));
    } else {
      let s = st !== "" && this.is_built(st) ? this.processing_time(st) : 0.0;
      let c_b = st !== "" ? maxi(1, this.station_employees(st)) : 1;
      let c_a = c_b + (can ? 1 : 0);
      out["every_before"] = s / float(c_b);
      out["every_after"] = s / float(c_a);
      let sh = st !== "" && this.is_built(st) ? maxf(0.0, this.order_share(st)) : 0.0;
      out["station_wait_before"] = s > 0.0 ? s + GameAutoload._queue_wait(s, c_b, lam_b * sh * s / (60.0 * float(c_b))) : 0.0;
      out["station_wait_after"] = s > 0.0 ? minf(float(out["station_wait_before"]),
          s + GameAutoload._queue_wait(s, c_a, lam_a * sh * s / (60.0 * float(c_a)))) : 0.0;
    }
  }

  // Bills: wait = the bill line + the bill itself. "Now" is the longer of the
  // measured line wait (report_galla_wait EMA) and the line standing now
  // split over the open counters. A line standing now drains over one more
  // counter (the Sim rebalances it: x n / (n + 1)); with no line the measured
  // part shrinks by the queue model's ratio.
  _preview_cashiers(out, can, lam_b, lam_a) {
    let c_b = maxi(1, this.gallas.size());
    let rd = this.galla_restart_delay();
    let s_b = this.galla_avg_service_time() + rd;
    let cap_b = 60.0 * float(c_b) / maxf(0.1, s_b);
    let wq_b = GameAutoload._queue_wait(s_b, c_b, lam_b / cap_b);
    let line = maxi(0, this._line_now);
    let measured = this._avg_wait >= 0.0;
    let q_b = maxf(measured ? this._avg_wait : wq_b, float(line) * s_b / float(c_b));
    let wait_b = this.galla_avg_service_time() + q_b;
    let wait_a = wait_b;
    let cap_a = cap_b;
    if (can) {
      let c_a = c_b + 1;
      let s_new = float(dget(this._gdef(), "service_base", 5.0)) + rd;
      let s_a = (s_b * float(c_b) + s_new) / float(c_a);
      cap_a = 60.0 * float(c_a) / maxf(0.1, s_a);
      let wq_a = GameAutoload._queue_wait(s_a, c_a, lam_a / cap_a);
      let ratio = line > c_b ? float(c_b) / float(c_a) : (wq_b > 0.05 ? clampf(wq_a / wq_b, 0.0, 1.0) : 1.0);
      wait_a = minf(wait_b, (s_a - rd) + q_b * ratio);
    }
    out["unit"] = "bill";
    out["wait_before"] = wait_b;
    out["wait_after"] = wait_a;
    out["wait_floor"] = minf(this.galla_avg_service_time(), wait_b);
    out["measured"] = measured || line > 0;
    out["line"] = line;
    out["every_before"] = 60.0 / cap_b;
    out["every_after"] = 60.0 / cap_a;
  }

  // The food model at `lam` travellers / min: {"floor" (cooking + walking, s),
  // "kitchen" (the longest menu group's expected wait for a cook, s),
  // "waiters" (the wait for a free waiter, s), "cap_w" (waiter orders / min)}.
  _food_model(lam) {
    let kq = 0.0;
    let by_group = {};
    for (const id of this.built_station_ids()) {
      let sh = this.order_share(id);
      if (sh <= 0.0) {
        continue;
      }
      let s = this.processing_time(id);
      let c = maxi(1, this.station_employees(id));
      let w = GameAutoload._queue_wait(s, c, lam * sh * s / (60.0 * float(c)));
      let g = this.menu_group(id);
      by_group[g] = float(dget(by_group, g, 0.0)) + sh * w;
    }
    for (const g of dkeys(by_group)) {
      kq = maxf(kq, float(by_group[g]));
    }
    let cap_w = maxf(0.01, this.waiter_capacity_per_min());
    let c_w = maxi(1, this.waiters.size());
    let wq = GameAutoload._queue_wait(60.0 * float(c_w) / cap_w, c_w, lam / cap_w);
    return {"floor": this._food_floor(), "kitchen": kq, "waiters": wq, "cap_w": cap_w};
  }

  // Seconds from sitting down to the whole order on the table with nobody
  // queueing: the slowest cook of the order + STAFF_FLOOR_TRIP_K whole-order
  // trips (measured ~6.5 s chai only, ~9-10 s chai + roti at level 1).
  _food_floor() {
    let trip = this._waiter_trip_s() * this.waiter_order_trip_mult() / maxf(0.1, this.waiter_avg_speed_mult());
    return this.expected_order_processing() + STAFF_FLOOR_TRIP_K * trip;
  }

  // The food wait "now" (-1 = nothing measured yet): the HISAAB EMA, or a
  // whole order waiting on the pass for a waiter right now (its cooking floor
  // + its seconds on the pass), whichever is longer.
  _food_now(floor_s) {
    let m = this._food_wait;
    if (this._plate_oldest > 0.0) {
      m = maxf(m, floor_s + this._plate_oldest);
    }
    return m;
  }

  // The hire that helps most now: {role, station, reason, stage, cost,
  // affordable, gain_per_min}; role "" = none. Reasons, first match:
  //  "problem"     the badge's red problem (plates waiting for a waiter, a
  //               long bill line) and one more of that role can be hired;
  //  "bottleneck"  the limiting stage's own hire (waiters, cashiers, or a cook
  //               at the slowest counter) adding >= STAFF_GAIN_MIN of the takings;
  //  "gate"        the next build waits on a waiter (lassi: 2, kadai: 3);
  //  "gain"        the hire with the best takings gain per rupee among those
  //               adding >= STAFF_GAIN_MIN.
  // The STAFF panel's BEST NOW ribbon, the ghost waiter and the badge read it.
  best_hire() {
    let prob = str(dget(this._staff_alert, "kind", "")) === "problem" ? str(dget(this._staff_alert, "tab", "")) : "";
    let key = "bh|" + prob;
    let hit = this._staff_cached(key, STAFF_BEST_CACHE_S);
    let out = is_dict(hit) ? hit : this._staff_store(key, this._best_hire_now(prob));
    out = ddup(out);
    out["affordable"] = str(out["role"]) !== "" && this.can_afford(float(out["cost"]));
    return out;
  }

  _best_hire_now(prob) {
    let rates = this._stage_rates();
    let stage = this._bottleneck_of(rates);
    let thr = this._min_rate(rates);
    let role = "";
    let st = "";
    let reason = "";
    let gain = 0.0;
    if (prob !== "" && this.staff_can_hire(prob)) {
      role = prob;
      reason = "problem";
      gain = maxf(0.0, this._hire_gain(prob, "", thr));
    }
    let own = GameAutoload.stage_role(stage);
    if (role === "" && own !== "") {
      let ost = own === "cooks" ? str(dget(this.bottleneck_info(), "station", "")) : "";
      if (this.staff_can_hire(own, ost) && (own !== "cooks" || ost !== "")) {
        let g = this._hire_gain(own, ost, thr);
        if (g >= STAFF_GAIN_MIN) {
          role = own;
          st = ost;
          reason = "bottleneck";
          gain = g;
        }
      }
    }
    if (role === "") {
      let nb = this.next_build_id();
      if (nb !== "" && this.build_block_reason(nb).begins_with("waiters:") && this.can_hire_waiter()) {
        role = "waiters";
        reason = "gate";
        gain = maxf(0.0, this._hire_gain("waiters", "", thr));
      }
    }
    if (role === "") {
      let best_score = 0.0;
      let cands = [["waiters", ""], ["cashiers", ""]];
      for (const id of this.built_station_ids()) {
        cands.append(["cooks", id]);
      }
      for (const cv of cands) {
        let cr = str(cv[0]);
        let cs = str(cv[1]);
        if (!this.staff_can_hire(cr, cs)) {
          continue;
        }
        let g2 = this._hire_gain(cr, cs, thr);
        if (g2 < STAFF_GAIN_MIN) {
          continue;
        }
        let score = g2 / maxf(0.01, this.staff_hire_cost(cr, cs));
        if (score > best_score) {
          best_score = score;
          role = cr;
          st = cs;
          reason = "gain";
          gain = g2;
        }
      }
    }
    let cost = role !== "" ? this.staff_hire_cost(role, st) : 0.0;
    return {"role": role, "station": st, "reason": reason, "stage": stage, "cost": cost,
        "affordable": role !== "" && this.can_afford(cost), "gain_per_min": this.takings_estimate_per_min() * gain};
  }

  // The STAFF badge: {kind, tab, station, reason}.
  //  kind "problem" (red "!"), what the player can SEE:
  //       tab "waiters", reason "food_wait": a whole order has waited on the
  //       pass STAFF_PROBLEM_PLATE_S s for a waiter (the plates' wait rings);
  //       without the Sim's plates (no world): the waiters are the limit and
  //       the measured food wait is STAFF_PROBLEM_FOOD_Q s over its floor;
  //       tab "cashiers", reason "bill_line": the cashiers are the limit and
  //       the bill line is STAFF_PROBLEM_LINE deep per counter (or its wait
  //       STAFF_PROBLEM_BILL_S s), or the line is STAFF_PROBLEM_LINE_HARD deep
  //       per counter whatever the limit.
  //       It lights after the symptom has held STAFF_ALERT_ON_S s, clears
  //       STAFF_ALERT_OFF_S s after it goes, and at once on a hire of that role
  //       (then nothing lights for that role for STAFF_HIRE_GRACE_S s). Also
  //       when that role is at its max (UPGRADE is the fix then).
  //  kind "hire" (green "+"): best_hire() has a role and it is affordable;
  //       tab = its role, station = its counter (cooks), reason = its reason.
  //  kind "": nothing to say.
  // tab: "waiters" / "cashiers" / "cooks" (the STAFF tab to open and mark), or
  // "". Updated every 0.5 s of play (signal staff_alert_changed on a change of
  // kind, tab or station). A kitchen limit is never red: its fix (a cook or
  // SPEED) is also on the counter sheet, and the badge turns green for it.
  staff_alert() {
    return ddup(this._staff_alert);
  }

  // The STAFF tab to open on: the badge's tab, else best_hire()'s role, else
  // the limiting stage's role, else "waiters".
  staff_tab() {
    let t = str(dget(this._staff_alert, "tab", ""));
    if (t !== "") {
      return t;
    }
    let bh = this.best_hire();
    if (str(bh["role"]) !== "") {
      return str(bh["role"]);
    }
    let r = GameAutoload.stage_role(this.bottleneck());
    return r !== "" ? r : "waiters";
  }

  // A STAFF tab's status line: {role, value (s), tone ("ok" / "warn" / "bad"),
  // word ("fine" / "slow" / "too slow"), limit (bool), station}.
  //  waiters: value = the food wait now (preview_hire's wait_before); bad on
  //           the badge's waiter problem, warn while an order has waited
  //           STAFF_STATUS_SLOW_S on the pass, or the waiters are the limit with
  //           the food wait STAFF_STATUS_SLOW_S over its floor;
  //  cashiers: value = the bill wait (line + bill), line = travellers standing
  //           in the bill lines now; bad on the badge's problem, warn while
  //           someone waits behind every counter;
  //  cooks:   value = the slowest counter's ticket wait (queue + brew, model),
  //           station = that counter; warn while the kitchen is the limit.
  staff_status(role) {
    let r = GameAutoload.staff_role(role);
    let key = fmt("st|%s|%s|%s", r, str(dget(this._staff_alert, "kind", "")), str(dget(this._staff_alert, "tab", "")));
    let hit = this._staff_cached(key, STAFF_CACHE_S);
    let out = is_dict(hit) ? hit : this._staff_store(key, this._staff_status_now(r));
    return ddup(out);
  }

  _staff_status_now(r) {
    let stage = this.bottleneck();
    let limit = GameAutoload.stage_role(stage) === r && r !== "";
    let problem = str(dget(this._staff_alert, "kind", "")) === "problem" && str(dget(this._staff_alert, "tab", "")) === r;
    let tone = "ok";
    let out = {"role": r, "value": 0.0, "limit": limit, "station": ""};
    switch (r) {
      case "waiters": {
        let fl = this._food_floor();
        let now = this._food_now(fl);
        let fw = now >= 0.0 ? now : fl;
        out["value"] = fw;
        if (problem) {
          tone = "bad";
        } else if (this._plate_oldest >= STAFF_STATUS_SLOW_S || (limit && fw - fl >= STAFF_STATUS_SLOW_S)
            || fw - fl >= STAFF_STATUS_SLOW_OVER_FLOOR_S) {
          tone = "warn";
        }
        break;
      }
      case "cashiers": {
        let line = maxi(0, this._line_now);
        out["value"] = this.galla_avg_service_time() + maxf(0.0, this._avg_wait);
        out["line"] = line;
        if (problem) {
          tone = "bad";
        } else if (line >= this.gallas.size() + 1) {
          tone = "warn";
        }
        break;
      }
      case "cooks": {
        let st = str(dget(this.bottleneck_info(), "station", ""));
        out["station"] = st;
        if (st !== "" && this.is_built(st)) {
          let s = this.processing_time(st);
          let c = maxi(1, this.station_employees(st));
          let lam = this._staff_load(this._min_rate(this._stage_rates()));
          out["value"] = s + GameAutoload._queue_wait(s, c, lam * maxf(0.0, this.order_share(st)) * s / (60.0 * float(c)));
        }
        if (limit) {
          tone = "warn";
        }
        break;
      }
    }
    out["tone"] = tone;
    out["word"] = {"ok": "fine", "warn": "slow", "bad": "too slow"}[tone];
    return out;
  }

  // Drops every cached STAFF result (a purchase, build, hire, VIP, load).
  _staff_touch() {
    this._staff_ver += 1;
    dclear(this._staff_cache);
  }

  // The cached value for `key` while it is younger than `max_age` game
  // seconds and nothing was bought since; null otherwise.
  _staff_cached(key, max_age) {
    let e = dget(this._staff_cache, key, null);
    if (!(is_dict(e))) {
      return null;
    }
    let ed = e;
    if (int(ed["ver"]) !== this._staff_ver || this._clock_s() - float(ed["t"]) > max_age || this._clock_s() < float(ed["t"])) {
      return null;
    }
    return ed["val"];
  }

  // bottleneck(), cached until the next purchase (it reads the config
  // arrivals, not the live ramp, so only a purchase moves it).
  _staff_stage() {
    let hit = this._staff_cached("stage", INF);
    if (is_dict(hit)) {
      return str(hit["s"]);
    }
    return str(this._staff_store("stage", {"s": this.bottleneck()})["s"]);
  }

  _staff_store(key, val) {
    this._staff_cache[key] = {"ver": this._staff_ver, "t": this._clock_s(), "val": val};
    return val;
  }

  // Game seconds since boot (Refs.clock: runs while the sim is paused, follows
  // --fixed-fps); the wall clock before Refs exists.
  _clock_s() {
    let refs = this.get_node_or_null("/root/Refs");
    if (refs != null) {
      return float(refs.get("clock"));
    }
    return float(Time.get_ticks_msec()) / 1000.0;
  }

  // Runs `fn` (no arguments) with one more person of `role` in the state, then
  // restores it. Nothing is emitted or saved.
  _staff_what_if(role, station, fn) {
    let out = null;
    switch (role) {
      case "waiters": {
        this.waiters.append(1);
        out = fn();
        this.waiters.remove_at(this.waiters.size() - 1);
        break;
      }
      case "cashiers": {
        this.gallas.append(1);
        out = fn();
        this.gallas.remove_at(this.gallas.size() - 1);
        break;
      }
      case "cooks": {
        let s = this._state(station);
        let was = int(dget(s, "employees", 1));
        s["employees"] = was + 1;
        out = fn();
        s["employees"] = was;
        break;
      }
      case "tables": {
        // Core and feel C2.1: one more table set (preview_table()).
        this.table_sets += 1;
        out = fn();
        this.table_sets -= 1;
        break;
      }
      default: {
        out = fn();
        break;
      }
    }
    return out;
  }

  // Throughput gain (share, 0.1 = +10 % travellers / min) of one hire.
  _hire_gain(role, station, thr) {
    if (thr <= 0.0) {
      return 0.0;
    }
    return this._min_rate(this._staff_what_if(role, station, this.cb('_stage_rates'))) / thr - 1.0;
  }

  _min_rate(rates) {
    let lo = INF;
    for (const k of dkeys(rates)) {
      lo = minf(lo, float(rates[k]));
    }
    return lo === INF ? 0.0 : lo;
  }

  // Travellers / min the dhaba is serving now: the Sim's live arrival ramp
  // (it follows the bottleneck capacity), capped by the throughput; without a
  // Sim the throughput at STAFF_RHO_DEFAULT.
  _staff_load(thr) {
    if (this._live_arrivals > 0.0) {
      return minf(this._live_arrivals, thr);
    }
    return thr * STAFF_RHO_DEFAULT;
  }

  // Mean seconds waiting for one of `c` servers, `s` seconds each, at
  // utilisation `rho`: Sakasegawa's M/M/c approximation x STAFF_QUEUE_V, rho
  // capped at STAFF_RHO_MAX (the ramp keeps arrivals regular and bounded).
  static _queue_wait(s, c, rho) {
    let r = clampf(rho, 0.0, STAFF_RHO_MAX);
    if (r <= 0.0 || s <= 0.0) {
      return 0.0;
    }
    let cc = float(maxi(1, c));
    return STAFF_QUEUE_V * s * pow(r, sqrt(2.0 * (cc + 1.0)) - 1.0) / (cc * (1.0 - r));
  }

  // The waiters' or the cashiers' problem shows right now ("" = none).
  _staff_symptom() {
    let stage = this._staff_stage();
    if (this._plate_oldest >= STAFF_PROBLEM_PLATE_S) {
      return "waiters";
    }
    if (this._plates_waiting < 0 && stage === "waiters" && this._food_wait >= 0.0
        && this._food_wait - this._food_floor() >= STAFF_PROBLEM_FOOD_Q) {
      return "waiters";
    }
    if (this._line_now >= 0) {
      let per = float(this._line_now) / float(maxi(1, this.gallas.size()));
      if (per >= STAFF_PROBLEM_LINE_HARD) {
        return "cashiers";
      }
      if (stage === "gallas" && (per >= STAFF_PROBLEM_LINE || this._avg_wait >= STAFF_PROBLEM_BILL_S)) {
        return "cashiers";
      }
    }
    return "";
  }

  _in_alert_grace(role) {
    return this._stats_clock < float(dget(this._alert_grace, role, -1.0));
  }

  // Every 0.5 s (_sample_stats; dt = 0 while the sim is paused): the badge's
  // hysteresis, then best_hire() for the green "+".
  _update_staff_alert(dt) {
    let sym = this._staff_symptom();
    if (sym !== this._alert_sym) {
      this._alert_sym = sym;
      this._alert_sym_t = 0.0;
    } else {
      this._alert_sym_t += dt;
    }
    let kind = "";
    let tab = "";
    let st = "";
    let reason = "";
    if (str(dget(this._staff_alert, "kind", "")) === "problem") {
      let cur = str(dget(this._staff_alert, "tab", ""));
      if (sym === cur) {
        this._alert_clear_t = 0.0;
      } else {
        this._alert_clear_t += dt;
      }
      if (this._alert_clear_t < STAFF_ALERT_OFF_S && !this._in_alert_grace(cur)) {
        kind = "problem";
        tab = cur;
        reason = str(dget(this._staff_alert, "reason", ""));
      }
    }
    if (kind === "" && sym !== "" && this._alert_sym_t >= STAFF_ALERT_ON_S && !this._in_alert_grace(sym)) {
      kind = "problem";
      tab = sym;
      reason = sym === "waiters" ? "food_wait" : "bill_line";
      this._alert_clear_t = 0.0;
    }
    if (kind === "") {
      let bh = this.best_hire();
      if (str(bh["role"]) !== "" && bool(bh["affordable"])) {
        kind = "hire";
        tab = str(bh["role"]);
        st = str(bh["station"]);
        reason = str(bh["reason"]);
      }
    }
    let nxt = {"kind": kind, "tab": tab, "station": st, "reason": reason};
    let changed = kind !== str(dget(this._staff_alert, "kind", "")) || tab !== str(dget(this._staff_alert, "tab", ""))
        || st !== str(dget(this._staff_alert, "station", ""));
    this._staff_alert = nxt;
    if (changed) {
      this.staff_alert_changed.emit(ddup(nxt));
    }
  }

  // A hire of `role` (any door): its red "!" clears now and stays off for
  // STAFF_HIRE_GRACE_S while the measured waits catch up.
  _staff_hired(role) {
    this._alert_grace[role] = this._stats_clock + STAFF_HIRE_GRACE_S;
    if (this._alert_sym === role) {
      this._alert_sym_t = 0.0;
    }
    this._update_staff_alert(0.0);
  }

  // Sim: whole orders waiting on the pass for a waiter (every item cooked,
  // none taken) and the longest such wait (s); -1 / 0 without a Sim.
  _poll_plates(sim) {
    let occ = sim.get("seats_occ");
    if (!(Array.isArray(occ))) {
      this._plates_waiting = -1;
      this._plate_oldest = 0.0;
      return;
    }
    let now = this._clock_s();
    let n = 0;
    let oldest = 0.0;
    for (const v of occ) {
      if (!is_instance_valid(v) || !(v instanceof Traveller)) {
        continue;
      }
      let t = v;
      if (t.state !== Traveller.S.SEATED) {
        continue;
      }
      let all_ready = true;
      let open = false;
      let at = 0.0;
      for (const tv of t.tickets) {
        let tk = tv instanceof StationNode.Ticket ? tv : null;
        if (tk == null) {
          continue;
        }
        if (tk.state === StationNode.TK.QUEUED || tk.state === StationNode.TK.COOKING || tk.waiter != null) {
          all_ready = false;
          break;
        }
        if (tk.state === StationNode.TK.READY) {
          open = true;
          at = maxf(at, tk.ready_at);
        }
      }
      if (all_ready && open) {
        n += 1;
        oldest = maxf(oldest, now - at);
      }
    }
    this._plates_waiting = n;
    this._plate_oldest = oldest;
  }

  // ================================================================ HUD reveal (round 2 step 2)
  // The note key of a HUD element ("hud_staff"...) for any of its names
  // (HUD_ELEMENT_ALIAS); "" when it is not a per-element control.
  static hud_key(id) {
    if (HUD_ELEMENTS.has(id)) {
      return id;
    }
    return str(dget(HUD_ELEMENT_ALIAS, id, ""));
  }

  // The HUD element has been revealed for good (saved). Unknown ids: false.
  hud_revealed(id) {
    let k = GameAutoload.hud_key(id);
    return k !== "" && this.notes.has(k);
  }

  // Reveals one HUD element for good: true when it was new (signal
  // hud_element_revealed(key) for the burst, analytics "hud_reveal", saved).
  reveal_hud(id) {
    let k = GameAutoload.hud_key(id);
    if (k === "") {
      push_warning(fmt("Game.reveal_hud: unknown HUD element '%s'", id));
      return false;
    }
    if (this.notes.has(k)) {
      return false;
    }
    this.notes.append(k);
    Analytics.event("hud_reveal", {"id": k, "min_since_tutorial": this.free_play_min(), "tutorial": !this.is_tutorial_done()});
    this.request_save();
    this.hud_element_revealed.emit(k);
    return true;
  }

  // Debug / skip: every HUD element at once.
  reveal_all_hud() {
    for (const k of HUD_ELEMENTS) {
      this.reveal_hud(str(k));
    }
  }

  // The revealed HUD elements (note keys, HUD_ELEMENTS order).
  hud_revealed_list() {
    let out = [];
    for (const k of HUD_ELEMENTS) {
      if (this.notes.has(str(k))) {
        out.append(str(k));
      }
    }
    return out;
  }

  // Game's own reveal rules (the Director reveals STAFF and BUILD at its
  // beats, and may reveal the task strip earlier): free play -> STAFF, BUILD,
  // the gear; a finished (or claimed) task in free play -> the task strip; the
  // 3rd claim -> the chest; the kadai built -> STATS; Simran's first message
  // -> PHONE.
  _check_reveals() {
    if (this.is_tutorial_done()) {
      this.reveal_hud("hud_staff");
      this.reveal_hud("hud_build");
      this.reveal_hud("hud_gear");
      // Core and feel C2.6: the bottleneck readout (the Director may reveal
      // it earlier, at the waiter beat).
      this.reveal_hud("hud_meter");
      if (this.claims_total > 0 || this.any_task_done()) {
        this.reveal_hud("hud_tasks");
      }
    }
    if (this.claims_total >= REVEAL_CHEST_CLAIMS) {
      this.reveal_hud("hud_chest");
    }
    if (this.is_built(REVEAL_STATS_STATION)) {
      this.reveal_hud("hud_stats");
    }
    // Story (4 Nov): PHONE with Simran's first message.
    if (bool(this._sys_call("story", "has", ["day1"], false))) {
      this.reveal_hud("hud_phone");
    }
    let all = true;
    for (const k of HUD_ELEMENTS) {
      if (!this.notes.has(str(k))) {
        all = false;
        break;
      }
    }
    this._reveals_all = all;
  }

  set_vip(on) {
    this.vip = on;
    Analytics.event("vip", {"on": on});
    this.rate_changed.emit(this.rate_per_min());
    this.save_game();
  }

  set_remove_ads(on) {
    this.remove_ads = on;
    this.rate_changed.emit(this.rate_per_min());
    this.save_game();
  }

  // ================================================================ traffic numbers (for Sim)
  _traffic() {
    return GameAutoload._dict(this.eco, "traffic");
  }

  travellers_per_min() {
    return float(dget(this._traffic(), "travellers_per_min", 18.0));
  }

  // Truck Parking bays on the lot across the highway (4 at this stage).
  parking_slots() {
    return int(dget(this._traffic(), "parking_slots", 4));
  }

  // Alias of parking_slots() (lorry bays).
  parking_bays() {
    return this.parking_slots();
  }

  max_station_queue() {
    return int(dget(this._traffic(), "max_station_queue", 5));
  }

  // Any other traffic value from economy_v3.json ("group_size", "walk_*"...).
  traffic_value(key, default_ = null) {
    return dget(this._traffic(), key, default_);
  }

  // economy "daynight" section ({} if missing: the cycle stays at day).
  daynight_cfg() {
    return GameAutoload._dict(this.eco, "daynight");
  }

  // Bright-day phase: the tutorial's frozen phase, new and old saves' start.
  day_phase_default() {
    return fposmod(float(dget(this.daynight_cfg(), "day_phase", 0.25)), 1.0);
  }

  // economy "camera" section (pinch / wheel zoom limits).
  camera_cfg() {
    return GameAutoload._dict(this.eco, "camera");
  }

  // ================================================================ tasks (KAAM)
  _tdef() {
    return GameAutoload._dict(this.eco, "tasks");
  }

  task_slots() {
    return int(dget(this._tdef(), "slots", 3));
  }

  // Report gameplay events. Other modules only need:
  //  "served" {station, count = 1}: the Sim when the waiter puts the item on
  //     the table (or the station node ~0.2 s after cooking - pick ONE place);
  //  "seated" {count = 1}: the Sim when a traveller sits down;
  //  "lost": a traveller gave up waiting for a seat (= report_traveller_lost()).
  // "level"/"build"/"galla"/"hire"/"processing" just refresh progress (Game
  // already does that on purchase). "billed" {count} and "earned" {amount} are
  // fed by add_sale/add_reward - do NOT report sales or rewards here.
  task_event(kind, data = {}) {
    switch (kind) {
      case "served": {
        let n = float(dget(data, "count", 1));
        this.served_total += int(n);
        let sid = str(dget(data, "station", ""));
        this._task_add("served", sid, n);
        // Station menus: the dish served (short key) feeds the served_dish
        // cards and HISAAB's TOP DISH.
        let dk = GameAutoload.dish_key(str(dget(data, "dish", "")));
        if (dk !== "" && sid !== "") {
          let did = sid + "." + dk;
          this.dish_counts[did] = int(dget(this.dish_counts, did, 0)) + int(n);
          this._task_add_dish(sid, dk, n);
        }
        break;
      }
      case "seated": {
        let ns = float(dget(data, "count", 1));
        this.seated_total += int(ns);
        this._task_add("seated", "", ns);
        break;
      }
      case "lost": {
        this.report_traveller_lost();
        break;
      }
      case "billed": {
        this._task_add("billed", "", float(dget(data, "count", 1)));
        break;
      }
      case "earned": {
        this._task_add("earned", "", float(dget(data, "amount", 0.0)));
        break;
      }
      default: {
        break;
      }
    }
    this._refresh_abs_tasks();
    this._check_tasks();
  }

  // Pays a finished task, swaps the next task into the same slot instantly and
  // advances the chest track. Returns the reward (0 if not claimable).
  claim_task(slot) {
    if (slot < 0 || slot >= this.tasks.size()) {
      return 0.0;
    }
    let t = this.tasks[slot];
    if (!bool(dget(t, "done", false))) {
      return 0.0;
    }
    let reward = float(dget(t, "reward", 0.0));
    this.tasks[slot] = this._next_task(); // new task first, so the reward counts toward it
    this._chest_claims += 1;
    this.claims_total += 1;
    Analytics.event("task_claimed", {"id": str(dget(t, "id", "")), "reward": reward, "n": this.claims_total});
    this.add_reward(reward, "task");
    this.task_claimed.emit(slot, reward);
    this._check_reveals();
    this._refresh_abs_tasks();
    this._tasks_dirty = true;
    this._check_tasks();
    this.save_game();
    return reward;
  }

  any_task_done() {
    for (const t of this.tasks) {
      if (is_dict(t) && bool(dget(t, "done", false))) {
        return true;
      }
    }
    return false;
  }

  // Chest (peti) track fill 0..1; ~10% per claim.
  chest_progress() {
    let need = maxi(1, int(dget(this._tdef(), "chest_claims", 10)));
    return clampf(float(this._chest_claims) / float(need), 0.0, 1.0);
  }

  // Claims toward the open chest ("CHEST n/10"), clamped to 0..chest_claims_needed().
  chest_claims_count() {
    return clampi(this._chest_claims, 0, this.chest_claims_needed());
  }

  chest_claims_needed() {
    return maxi(1, int(dget(this._tdef(), "chest_claims", 10)));
  }

  chest_segments() {
    return int(dget(this._tdef(), "chest_segments", 6));
  }

  chest_ready() {
    return this._chest_claims >= maxi(1, int(dget(this._tdef(), "chest_claims", 10)));
  }

  // Opens a full chest: {"cash": float, "sikke": int} or {} when not ready.
  open_chest() {
    if (!this.chest_ready()) {
      return {};
    }
    let need = maxi(1, int(dget(this._tdef(), "chest_claims", 10)));
    this._chest_claims -= need;
    let cr = GameAutoload._dict(this._tdef(), "chest_reward");
    let gift_sikke = int(dget(cr, "sikke", 10));
    let gift_cash = GameAutoload._nice(maxf(this.reward_rate_per_min(), 30.0) * float(dget(cr, "cash_minutes", 5.0)));
    this.add_sikke(gift_sikke);
    this.add_reward(gift_cash, "chest");
    Analytics.event("chest_opened", {"cash": gift_cash, "sikke": gift_sikke});
    this.tasks_changed.emit();
    this.save_game();
    return {"cash": gift_cash, "sikke": gift_sikke};
  }

  _start_tasks() {
    let out = [];
    let defs = GameAutoload._dict(this._tdef(), "defs");
    for (const v of GameAutoload._arr(this._tdef(), "start")) {
      let id = str(v);
      if (dhas(defs, id) && is_dict(defs[id]) && out.size() < this.task_slots()) {
        this._task_used[id] = true;
        out.append(this._new_task(id, defs[id]));
      }
    }
    this.tasks = out;
    while (out.size() < this.task_slots()) {
      out.append(this._next_task());
    }
    return out;
  }

  _new_task(id, d) {
    let kind = str(dget(d, "kind", "earned"));
    let t = {
      "id": id,
      "kind": kind,
      "station": str(dget(d, "station", "")),
      "galla": int(dget(d, "galla", 0)),
      "waiter": int(dget(d, "waiter", 0)),
      "dish": GameAutoload.dish_key(str(dget(d, "dish", ""))),
      "target": float(dget(d, "target", 1.0)),
      "reward": float(dget(d, "reward", 0.0)),
      "progress": 0.0,
      "done": false,
      "money": kind === "earned",
      "text": "",
    };
    if (dhas(d, "reward_minutes")) {
      // Round 2: a sequence card sized in minutes of the reward rate.
      let gen = GameAutoload._dict(this._tdef(), "generators");
      t["reward"] = maxf(float(dget(gen, "reward_min", 50.0)), GameAutoload._nice(this.reward_rate_per_min() * float(d["reward_minutes"])));
    } else if (float(t["reward"]) <= 0.0) {
      t["reward"] = this._generated_reward();
    }
    if (TASK_ABS_KINDS.has(kind)) {
      t["progress"] = this._abs_progress(t);
    }
    t["text"] = this._task_text(t);
    return t;
  }

  _task_text(t) {
    let texts = GameAutoload._dict(this._tdef(), "texts");
    let kind = str(dget(t, "kind", ""));
    let st = str(dget(t, "station", ""));
    let tmpl = str(dget(texts, kind, "{n}"));
    let dish = str(dget(t, "dish", ""));
    if (kind === "served" && st !== "") {
      tmpl = str(dget(this.station_def(st), "serve_text", tmpl));
    } else if (kind === "build" && st !== "") {
      tmpl = str(dget(this.station_def(st), "build_text", tmpl));
    } else if (kind === "served_dish" && st !== "") {
      let own = this.dish_serve_text(st, dish);
      if (own !== "") {
        tmpl = own;
      }
    }
    // A task def may carry its own "text" (e.g. "Add a new table set").
    let dv = dget(GameAutoload._dict(this._tdef(), "defs"), str(dget(t, "id", "")), null);
    if (is_dict(dv) && dhas(dv, "text")) {
      tmpl = str(dget(dv, "text", tmpl));
    }
    let target = float(dget(t, "target", 0.0));
    let g = int(dget(t, "galla", 0));
    let w = int(dget(t, "waiter", 0));
    // Language (launch blockers track B): the template, the counter noun, the
    // dish and the names in the current language (res://i18n/hi.po); English
    // templates are the msgids. relocalize() re-texts every card.
    let hindi = TranslationServer.get_locale().begins_with("hi");
    let s = this.tr(tmpl).replaceAll("{n}", Fmt.count(int(roundf(target))));
    // C7.5 / plan 5: {money} is Fmt.money (no ₹; no real-money reading).
    s = s.replaceAll("{money}", Fmt.money(target));
    s = s.replaceAll("{station}", this.tr(this.station_noun(st)));
    if (dish !== "") {
      s = s.replaceAll("{dish}", hindi ? this.tr(this.dish_name(st, dish)) : this.dish_title(st, dish));
    } else {
      s = s.replaceAll("{dish}", "");
    }
    s = s.replaceAll("{g}", str(g + 1));
    s = s.replaceAll("{staff}", this.tr(this.galla_staff_name(g), "name"));
    s = s.replaceAll("{w}", str(w + 1));
    s = s.replaceAll("{waiter}", this.tr(this.waiter_staff_name(maxi(0, w)), "name"));
    return s;
  }

  // Progress for "absolute" kinds is read from the game state.
  _abs_progress(t) {
    let st = str(dget(t, "station", ""));
    switch (str(dget(t, "kind", ""))) {
      case "level": {
        return this.is_built(st) ? float(this.station_level(st)) : 0.0;
      }
      case "build": {
        return this.is_built(st) ? 1.0 : 0.0;
      }
      case "galla_level": {
        let g = int(dget(t, "galla", 0));
        return g < this.gallas.size() ? float(this.galla_level(g)) : 0.0;
      }
      case "hire": {
        return this.is_built(st) ? float(this.station_employees(st)) : 0.0;
      }
      case "processing": {
        return this.is_built(st) ? float(this.station_proc_level(st)) : 0.0;
      }
      case "tables": {
        return float(this.table_sets);
      }
      case "waiters": {
        return float(this.waiters.size());
      }
      case "waiter_level": {
        let wi = int(dget(t, "waiter", 0));
        return wi >= 0 && wi < this.waiters.size() ? float(this.waiters[wi]) : 0.0;
      }
    }
    return float(dget(t, "progress", 0.0));
  }

  // Can the task be handed out right now?
  _task_ready(t) {
    let kind = str(dget(t, "kind", ""));
    let st = str(dget(t, "station", ""));
    switch (kind) {
      case "build": {
        return this.can_build(st);
      }
      case "galla_level": {
        return int(dget(t, "galla", 0)) < this.gallas.size();
      }
      case "level": case "hire": case "processing": case "served": {
        return this.is_built(st);
      }
      case "served_dish": {
        // Station menus: the dish must be on the menu already.
        return this.is_built(st) && this.dish_unlocked(st, str(dget(t, "dish", "")));
      }
      case "tables": {
        return int(roundf(float(dget(t, "target", 0.0)))) <= this.table_max();
      }
      case "waiters": {
        return int(roundf(float(dget(t, "target", 0.0)))) <= this.waiter_max();
      }
      case "waiter_level": {
        let wi = int(dget(t, "waiter", 0));
        return wi >= 0 && wi < this.waiters.size();
      }
    }
    return true;
  }

  // Can the task never become useful (target already reached / station built)?
  _task_stale(t) {
    let kind = str(dget(t, "kind", ""));
    if (kind === "build") {
      return this.is_built(str(dget(t, "station", "")));
    }
    if (TASK_ABS_KINDS.has(kind)) {
      return this._task_ready(t) && this._abs_progress(t) >= float(dget(t, "target", 0.0));
    }
    return false;
  }

  _task_active(id) {
    for (const t of this.tasks) {
      if (is_dict(t) && str(dget(t, "id", "")) === id) {
        return true;
      }
    }
    return false;
  }

  _next_task() {
    let defs = GameAutoload._dict(this._tdef(), "defs");
    for (const v of GameAutoload._arr(this._tdef(), "sequence")) {
      let id = str(v);
      if (dhas(this._task_used, id) || this._task_active(id) || !dhas(defs, id) || !(is_dict(defs[id]))) {
        continue;
      }
      let t = this._new_task(id, defs[id]);
      if (this._task_stale(t)) {
        this._task_used[id] = true;
        continue;
      }
      if (this._task_ready(t)) {
        this._task_used[id] = true;
        return t;
      }
    }
    return this._generate_task();
  }

  _generate_task() {
    let g = GameAutoload._dict(this._tdef(), "generators");
    let rot = GameAutoload._arr(g, "rotation");
    if (rot.is_empty()) {
      rot = ["earned"];
    }
    for (let _attempt = 0, _e = rot.size(); _attempt < _e; _attempt++) {
      let kind = str(rot[this._task_gen % rot.size()]);
      this._task_gen += 1;
      let t = this._gen_task(kind, g);
      if (!dempty(t)) {
        return t;
      }
    }
    this._task_gen += 1;
    return this._gen_task("earned", g);
  }

  _gen_task(kind, g) {
    // @warning_ignore("integer_division")
    let round_n = idiv(this._task_gen, maxi(1, GameAutoload._arr(g, "rotation").size()));
    let d = {"kind": kind};
    let built = this.built_station_ids();
    switch (kind) {
      case "earned": {
        d["target"] = this._earned_target();
        break;
      }
      case "served": {
        if (built.is_empty()) {
          return {};
        }
        d["station"] = built[this._task_gen % built.size()];
        d["target"] = float(mini(500, int(dget(g, "served_base", 30)) + int(dget(g, "served_step", 10)) * round_n));
        break;
      }
      case "served_dish": {
        // Station menus: the newest unlocked dish (beyond dish 1) of each
        // built station, round-robin; nothing while no station has a 2nd dish.
        let cands = [];
        for (const id of built) {
          if (this.dishes_unlocked(id) > 1) {
            cands.append([id, GameAutoload.dish_key(this.newest_dish(id))]);
          }
        }
        if (cands.is_empty()) {
          return {};
        }
        let c = cands[this._task_gen % cands.size()];
        d["station"] = str(c[0]);
        d["dish"] = str(c[1]);
        d["target"] = float(mini(500, int(dget(g, "served_base", 30)) + int(dget(g, "served_step", 10)) * round_n));
        break;
      }
      case "billed": {
        d["target"] = float(mini(1000, int(dget(g, "billed_base", 50)) + int(dget(g, "billed_step", 25)) * round_n));
        break;
      }
      case "level": {
        let best = "";
        for (const id of built) {
          if (!this.level_maxed(id) && (best === "" || this.station_level(id) < this.station_level(best))) {
            best = id;
          }
        }
        if (best === "") {
          return {};
        }
        let step = maxi(1, int(dget(g, "level_step", 10)));
        let lvl = this.station_level(best);
        // @warning_ignore("integer_division")
        let tgt = (idiv((lvl + idiv(step, 2)), step) + 1) * step;
        d["station"] = best;
        d["target"] = float(mini(tgt, int(dget(this.station_def(best), "max_level", 300))));
        if (float(d["target"]) <= float(lvl)) {
          return {};
        }
        break;
      }
      case "galla_level": {
        let gi = -1;
        for (let i = 0, _e = this.gallas.size(); i < _e; i++) {
          if (!this.galla_level_maxed(i) && (gi < 0 || this.gallas[i] < this.gallas[gi])) {
            gi = i;
          }
        }
        if (gi < 0) {
          return {};
        }
        d["galla"] = gi;
        d["target"] = float(mini(this.galla_max_level(), this.gallas[gi] + int(dget(g, "galla_level_step", 5))));
        break;
      }
      case "seated": {
        d["target"] = float(mini(1000, int(dget(g, "seated_base", 40)) + int(dget(g, "seated_step", 15)) * round_n));
        break;
      }
      case "tables": {
        if (this.table_maxed()) {
          return {};
        }
        d["target"] = float(this.table_sets + 1);
        break;
      }
      case "waiters": {
        if (!this.can_hire_waiter()) {
          return {};
        }
        d["target"] = float(this.waiters.size() + 1);
        break;
      }
      case "waiter_level": {
        let wk = -1;
        for (let i = 0, _e = this.waiters.size(); i < _e; i++) {
          if (this.waiters[i] < this.waiter_max_level() && (wk < 0 || this.waiters[i] < this.waiters[wk])) {
            wk = i;
          }
        }
        if (wk < 0) {
          return {};
        }
        d["waiter"] = wk;
        let wstep = maxi(1, int(dget(g, "waiter_level_step", 5)));
        let wtgt = mini(this.waiter_max_level(), this.waiters[wk] + wstep);
        // Core and feel C3.4: aim at the next tray level when it is near.
        let tn = this.tray_next_level(wk);
        if (tn > this.waiters[wk] && tn - this.waiters[wk] <= 2 * wstep) {
          wtgt = mini(this.waiter_max_level(), tn);
        }
        d["target"] = float(wtgt);
        break;
      }
      default: {
        return {};
      }
    }
    return this._new_task(fmt("gen_%d", this._task_gen), d);
  }

  _generated_reward() {
    let g = GameAutoload._dict(this._tdef(), "generators");
    return maxf(float(dget(g, "reward_min", 50.0)), GameAutoload._nice(this.reward_rate_per_min() * float(dget(g, "reward_minutes", 1.2))));
  }

  // Target of a generated "earned" card: earned_target_minutes of the reward rate.
  _earned_target() {
    let g = GameAutoload._dict(this._tdef(), "generators");
    return GameAutoload._nice(maxf(100.0, this.reward_rate_per_min() * float(dget(g, "earned_target_minutes", 3.0))));
  }

  _task_add(kind, station, amount) {
    for (const t of this.tasks) {
      if (!(is_dict(t))) {
        continue;
      }
      let td = t;
      if (bool(dget(td, "done", false)) || str(dget(td, "kind", "")) !== kind) {
        continue;
      }
      let st = str(dget(td, "station", ""));
      if (st !== "" && station !== "" && st !== station) {
        continue;
      }
      if (st !== "" && station === "") {
        continue;
      }
      td["progress"] = float(dget(td, "progress", 0.0)) + amount;
      this._tasks_dirty = true;
    }
  }

  // Station menus: progress of the served_dish cards of one station + dish.
  _task_add_dish(station, dish, amount) {
    for (const t of this.tasks) {
      if (!(is_dict(t))) {
        continue;
      }
      let td = t;
      if (bool(dget(td, "done", false)) || str(dget(td, "kind", "")) !== "served_dish") {
        continue;
      }
      if (str(dget(td, "station", "")) !== station || str(dget(td, "dish", "")) !== dish) {
        continue;
      }
      td["progress"] = float(dget(td, "progress", 0.0)) + amount;
      this._tasks_dirty = true;
    }
  }

  _refresh_abs_tasks() {
    for (const t of this.tasks) {
      if (!(is_dict(t))) {
        continue;
      }
      let td = t;
      if (bool(dget(td, "done", false)) || !(TASK_ABS_KINDS.has(str(dget(td, "kind", ""))))) {
        continue;
      }
      let p = this._abs_progress(td);
      if (p !== float(dget(td, "progress", 0.0))) {
        td["progress"] = p;
        this._tasks_dirty = true;
      }
    }
  }

  _check_tasks() {
    for (let i = 0, _e = this.tasks.size(); i < _e; i++) {
      if (!(is_dict(this.tasks[i]))) {
        continue;
      }
      let td = this.tasks[i];
      if (!bool(dget(td, "done", false)) && float(dget(td, "progress", 0.0)) >= float(dget(td, "target", 1.0)) - 0.0001) {
        td["done"] = true;
        this._tasks_dirty = true;
        Analytics.event("task_done", {"id": str(dget(td, "id", ""))});
        this.task_completed.emit(i);
        this._check_reveals();
      }
    }
    if (this._tasks_dirty) {
      this._tasks_dirty = false;
      this.tasks_changed.emit();
    }
  }

  // ================================================================ wall-ad bubble
  _adef() {
    return GameAutoload._dict(this.eco, "ad_bubble");
  }

  _ad_auto_on() {
    return this.ad_bubbles_auto || bool(dget(this.tutorial, "done", false));
  }

  // Starts automatic bubbles (first one after first_delay_s).
  enable_ad_bubbles(on = true) {
    // Audit 4 Dec 2026 (B2): the tutorial's never-ending bubble ends with the
    // tutorial (skipped during its ad beat), so the timed bubbles can start.
    if (on && this._ad_loop) {
      this.hide_ad_bubble();
    }
    this.ad_bubbles_auto = on;
    if (on && this._ad_next_in <= 0.0) {
      this._ad_next_in = float(dget(this._adef(), "first_delay_s", 90.0));
    }
    this.request_save();
  }

  // Shows the bubble now. reward <= 0 uses the formula (100 in the tutorial),
  // lifetime <= 0 uses lifetime_s; loop = the countdown refills instead of
  // expiring (use it in the tutorial so the bubble cannot vanish).
  show_ad_bubble(reward = -1.0, lifetime = -1.0, loop = false) {
    this._ad_reward = reward > 0.0 ? reward : this._compute_ad_reward();
    this._ad_life = lifetime > 0.0 ? lifetime : float(dget(this._adef(), "lifetime_s", 12.0));
    this._ad_left = this._ad_life;
    this._ad_loop = loop;
    this._ad_session_count += 1;
    let was = this._ad_visible;
    this._ad_visible = true;
    this._ad_tap_sent = false;
    Analytics.event("ad_bubble_shown", {"reward": this._ad_reward});
    if (!was) {
      this.ad_bubble_changed.emit(true);
    }
  }

  hide_ad_bubble() {
    this._ad_loop = false;
    if (!this._ad_visible) {
      return;
    }
    this._ad_visible = false;
    this.ad_bubble_changed.emit(false);
  }

  ad_bubble_ready() {
    return this._ad_visible;
  }

  ad_bubble_reward() {
    return this._ad_visible ? this._ad_reward : this._compute_ad_reward();
  }

  ad_bubble_time_left() {
    return this._ad_visible ? maxf(0.0, this._ad_left) : 0.0;
  }

  ad_bubble_lifetime() {
    return this._ad_life;
  }

  // Gold fill of the countdown pill (time left / lifetime).
  ad_bubble_fill() {
    if (!this._ad_visible || this._ad_life <= 0.0) {
      return 0.0;
    }
    return clampf(this._ad_left / this._ad_life, 0.0, 1.0);
  }

  // FREE paid (the bubble is spent): hides it and returns the offered reward.
  // W4-FIX-core: ad_bubble_tapped is sent on the tap (set_ad_hold), not here; a
  // paid FREE is counted by rewarded_completed and reward {source: wall_ad}.
  consume_ad_bubble() {
    let r = this._ad_visible ? this._ad_reward : this._compute_ad_reward();
    this.hide_ad_bubble();
    this._ad_next_in = float(dget(this._adef(), "interval_s", 180.0));
    return r;
  }

  _compute_ad_reward() {
    let a = this._adef();
    if (!this._ad_auto_on()) {
      return float(dget(a, "tutorial_reward", 100.0));
    }
    return maxf(float(dget(a, "reward_min", 100.0)), GameAutoload._nice(this.reward_rate_per_min() * float(dget(a, "reward_minutes", 2.0))));
  }

  _update_ad_bubble(delta) {
    if (this._ad_visible) {
      // W4-FIX-core (C7.2, plan 2.1 "never hide the bubble while held"): the
      // lifetime stops while the FREE / VIP popup is open, and resumes after X.
      if (!this._ad_hold) {
        this._ad_left -= delta;
      }
      if (this._ad_left <= 0.0) {
        if (this._ad_loop) {
          this._ad_left = this._ad_life;
        } else {
          this.hide_ad_bubble();
          this._ad_next_in = float(dget(this._adef(), "interval_s", 180.0));
        }
      } else if (!this._ad_loop && !this._ad_hold && bool(dget(this._adef(), "hide_when_not_ready", true))
          && !Ads.is_rewarded_ready("wall_ad") && !Ads.is_busy()) {
        // Core and feel C7.2: no ad to show (unloaded, expired, consent
        // lost, offline): the bubble goes, its session slot is given back
        // and it comes back retry_s later if an ad is ready. The
        // tutorial's looping bubble and a held bubble (the FREE / VIP
        // popup is open) are exempt.
        let why = Ads.rewarded_block_reason();
        this.hide_ad_bubble();
        this._ad_next_in = float(dget(this._adef(), "retry_s", 15.0));
        this._ad_session_count = maxi(0, this._ad_session_count - 1);
        print(fmt("[game] ad bubble hidden: %s", why));
        Analytics.event("ad_bubble_hidden", {"why": why});
      }
      return;
    }
    let auto = this._ad_auto_on();
    if (auto !== this._ad_auto_was) {
      this._ad_auto_was = auto;
      if (auto && this._ad_next_in <= 0.0) {
        this._ad_next_in = float(dget(this._adef(), "first_delay_s", 90.0));
      }
    }
    if (!auto || this.sim_paused) {
      return;
    }
    this._ad_next_in -= delta;
    if (this._ad_next_in > 0.0) {
      return;
    }
    if (this._ad_session_count >= int(dget(this._adef(), "max_per_session", 15)) || !Ads.is_rewarded_ready("wall_ad")) {
      this._ad_next_in = float(dget(this._adef(), "retry_s", 15.0));
      return;
    }
    this.show_ad_bubble();
  }

  // C7.2: UiRoot holds the bubble while the FREE / VIP popup is open (it is
  // never hidden under an open popup, and its lifetime stops).
  // W4-FIX-core (C7.6 data): the popup opens over a visible bubble only from a
  // bubble tap (UiRoot._on_bubble_tapped -> open_vip), so the hold sends
  // ad_bubble_tapped, once per shown bubble: ad_bubble:shown -> ad_bubble:tapped
  // is then the tap rate (analytics.md), whether or not FREE pays.
  set_ad_hold(on) {
    this._ad_hold = on;
    if (on && this._ad_visible && !this._ad_tap_sent) {
      this._ad_tap_sent = true;
      Analytics.event("ad_bubble_tapped", {"reward": this._ad_reward});
    }
  }

  // ================================================================ HISAAB stats
  // Optional push API for Sim (otherwise Game duck-types Refs.sim).
  report_sim_stats(travellers_inside, parking_usage) {
    this._inside = travellers_inside;
    this._parking = parking_usage;
  }

  // Optional: Sim reports each traveller's galla wait (seconds in line).
  report_galla_wait(seconds) {
    this._avg_wait = this._avg_wait < 0.0 ? seconds : lerpf(this._avg_wait, seconds, 0.15);
  }

  // Sim reports each traveller's food wait: seconds from sitting down to the
  // waiter serving (their last item). Feeds HISAAB "AVG FOOD WAIT".
  report_food_wait(seconds) {
    let s = maxf(0.0, seconds);
    this._food_wait = this._food_wait < 0.0 ? s : lerpf(this._food_wait, s, 0.15);
  }

  // Sim: a traveller gave up waiting for a seat and walked out (HISAAB "LOST").
  report_traveller_lost() {
    this.lost_session += 1;
    this.lost_total += 1;
    if (this._lost_times.size() !== LOST_RING) {
      this._lost_times.resize(LOST_RING);
      this._lost_times.fill(-1.0e9);
    }
    this._lost_times[this._lost_i] = this._stats_clock;
    this._lost_i = (this._lost_i + 1) % LOST_RING;
    Analytics.event("traveller_lost", {"session": this.lost_session, "seats": this.seats_total()});
    this.traveller_lost.emit(this.lost_session);
    this.request_save();
  }

  // Core and feel C2.1: a vehicle drove past without stopping because the
  // dhaba had no room (`riders` travellers that never walked in; kind "lorry",
  // "car", "auto", "bus" or "baraat"). A quiet stat: passed_total (saved),
  // passed_session, passed_last_min(); analytics "vehicle_drove_past" at most
  // once a minute; no signal, no save of its own.
  report_passed_by(riders, kind = "") {
    let n = maxi(0, riders);
    this.passed_total += n;
    this.passed_session += n;
    this._last_pass_kind = kind;
    if (this._pass_times.size() !== PASS_RING) {
      this._reset_pass_ring();
    }
    this._pass_times[this._pass_i] = this._stats_clock;
    this._pass_riders[this._pass_i] = n;
    this._pass_i = (this._pass_i + 1) % PASS_RING;
    this._pass_event_n += n;
    if (this._stats_clock - this._pass_event_t >= PASS_EVENT_S) {
      Analytics.event("vehicle_drove_past", {"n": this._pass_event_n});
      this._pass_event_n = 0;
      this._pass_event_t = this._stats_clock;
    }
  }

  // Riders of the vehicles that drove past in the last minute of unpaused play.
  passed_last_min() {
    let n = 0;
    for (let i = 0, _e = this._pass_times.size(); i < _e; i++) {
      if (this._stats_clock - this._pass_times[i] <= SEATS_WINDOW_SECONDS) {
        n += this._pass_riders[i];
      }
    }
    return n;
  }

  // The kind of the last vehicle that drove past ("" = none this launch).
  last_pass_kind() {
    return this._last_pass_kind;
  }

  _reset_pass_ring() {
    this._pass_times.resize(PASS_RING);
    this._pass_times.fill(-1.0e9);
    this._pass_riders.resize(PASS_RING);
    this._pass_riders.fill(0);
    this._pass_i = 0;
    this._pass_event_t = -1.0e9;
  }

  // Core and feel C2.1: what one more table set would do (pure, nothing is
  // bought): {seats_before, seats_after, gain_per_min (takings / min, VIP
  // applied like the HUD), stage_before, stage_after, cost, maxed}. Cached like
  // preview_hire (any purchase drops it).
  preview_table() {
    let hit = this._staff_cached("ptab", STAFF_CACHE_S);
    let out = is_dict(hit) ? hit : this._staff_store("ptab", this._preview_table_now());
    return ddup(out);
  }

  _preview_table_now() {
    let can = this.can_buy_table();
    let rates_b = this._stage_rates();
    let rates_a = can ? this._staff_what_if("tables", "", this.cb('_stage_rates')) : rates_b;
    let ra = is_dict(rates_a) ? rates_a : rates_b;
    let thr_b = this._min_rate(rates_b);
    let thr_a = this._min_rate(ra);
    let k = thr_b > 0.0 ? maxf(1.0, thr_a / thr_b) : 1.0;
    let inc_b = this.takings_estimate_per_min();
    let gain = inc_b * (k - 1.0);
    if (can) {
      // W4-FIX-core (C2.1): while the arrival-room gate limits SEATS (the
      // readout's live rates), one more table adds its seats to the room.
      let lr = this._sys_dict("readout", "live_rates", [], {});
      if (str(dget(lr, "src", "")) === "live" && float(dget(lr, "room", INF)) < INF && is_dict(dget(lr, "rates", null))) {
        gain = this._room_table_gain(lr, inc_b);
      }
    }
    return {
      "seats_before": this.seats_total(),
      "seats_after": this.seats_total() + (can ? this.seats_per_table() : 0),
      "gain_per_min": gain,
      "stage_before": this._bottleneck_of(rates_b),
      "stage_after": this._bottleneck_of(ra),
      "cost": can ? this.table_cost() : 0.0,
      "maxed": !can,
    };
  }

  // W4-FIX-core: one more table while the room gate limits SEATS: the seats'
  // own rate grows with the seats, the room's with its places (seats +
  // ROOM_DOOR_PLACES - ROOM_SLACK); the takings grow with the throughput.
  _room_table_gain(lr, inc_b) {
    let r = lr["rates"];
    let s_now = float(maxi(1, this.seats_total()));
    let per = float(this.seats_per_table());
    let places = float(maxi(1, this.seats_total() + ROOM_DOOR_PLACES - ROOM_SLACK));
    let seats_a = minf(float(dget(lr, "seats_cap", 0.0)) * (s_now + per) / s_now, float(lr["room"]) * (places + per) / places);
    let others = minf(minf(float(dget(r, "cooks", 0.0)), float(dget(r, "waiters", 0.0))), float(dget(r, "cashiers", 0.0)));
    let road = float(dget(r, "road", 0.0));
    let thr_b = minf(minf(float(dget(r, "seats", 0.0)), others), road);
    let thr_a = minf(minf(seats_a, others), road);
    if (thr_b <= 0.0) {
      return 0.0;
    }
    return inc_b * maxf(0.0, thr_a / thr_b - 1.0);
  }

  // Convenience for the Sim: same as task_event("seated").
  report_seated() {
    this.task_event("seated");
  }

  // Optional push API: seats occupied or reserved right now, travellers in
  // the door line, and (optionally) the seat count the world actually has.
  // Without pushes Game polls Sim.seats_in_use() / Sim.seats_waiting().
  report_seats(in_use, waiting = 0, total = -1) {
    this._seats_in_use = maxi(0, in_use);
    this._seats_waiting = maxi(0, waiting);
    this._seats_total_rep = total;
    this._seat_push_t = this._stats_clock;
  }

  // Last known seats occupied/reserved (0 before the Sim reports).
  seats_in_use() {
    return maxi(0, this._seats_in_use);
  }

  // Last known number of travellers waiting at the door for a seat.
  seats_waiting() {
    return this._seats_waiting;
  }

  // Share (0..1) of the last minute of unpaused play when every seat was busy
  // (or someone was waiting at the door). HISAAB "SEATS FULL".
  seats_full_ratio() {
    if (this._seat_n <= 0) {
      return 0.0;
    }
    return clampf(float(this._seat_sum) / float(this._seat_n), 0.0, 1.0);
  }

  // Travellers lost in the last minute of unpaused play (drives the LOST tone).
  lost_last_min() {
    let n = 0;
    for (let i = 0, _e = this._lost_times.size(); i < _e; i++) {
      if (this._stats_clock - this._lost_times[i] <= SEATS_WINDOW_SECONDS) {
        n += 1;
      }
    }
    return n;
  }

  // Estimated seat -> served seconds until the Sim reports real ones.
  _food_wait_estimate() {
    let proc = this.expected_order_processing();
    return proc + 0.6 * this._waiter_trip_s() * this.waiter_order_trip_mult() / maxf(0.1, this.waiter_avg_speed_mult());
  }

  // HISAAB rows (money in reference units) + "tones" ("gain"/"ok"/"warn"/"bad")
  // + one summary per built station.
  // Keys: earning_per_traveller (money), travellers_inside (int),
  // serving_capacity (per min), parking_usage (0..1, TRUCK PARKING = bays in
  // use / bays), avg_galla_line (dec1), avg_galla_wait (s), avg_food_wait (s,
  // AVG FOOD WAIT), lost (always 0 since core and feel C2.1, no tone),
  // seats_full (0..1, SEATS FULL), plus info-only seats_in_use, seats_total,
  // seats_max, seats_waiting, lost_last_min (0), lost_total, waiters, tables,
  // passed (riders of vehicles that drove past this launch), passed_last_min.
  stats() {
    let th = GameAutoload._dict(this.eco, "hisaab");
    let parking = this._parking >= 0.0 ? this._parking : this._parking_estimate();
    let wait = this._avg_wait >= 0.0 ? this._avg_wait : this.galla_avg_service_time();
    let food = this._food_wait >= 0.0 ? this._food_wait : this._food_wait_estimate();
    let full = this.seats_full_ratio();
    // Core and feel C2.1: nobody is lost any more (the door line waits; full
    // arrivals drive past). The keys stay and read 0, with no "lost" tone.
    let lost_recent = 0;
    let tones = {
      "earning_per_traveller": "gain",
      "travellers_inside": "ok",
      "serving_capacity": "ok",
      "parking_usage": this._tone(parking, float(dget(th, "parking_warn", 0.7)), float(dget(th, "parking_bad", 0.95))),
      "avg_galla_line": this._tone(this._avg_line, float(dget(th, "line_warn", 2.0)), float(dget(th, "line_bad", 4.0))),
      "avg_galla_wait": this._tone(wait, float(dget(th, "wait_warn", 6.0)), float(dget(th, "wait_bad", 10.0))),
      "avg_food_wait": this._tone(food, float(dget(th, "food_wait_warn", 8.0)), float(dget(th, "food_wait_bad", 15.0))),
      "seats_full": this._tone(full, float(dget(th, "seats_full_warn", 0.25)), float(dget(th, "seats_full_bad", 0.5))),
      "seats_in_use": "ok",
    };
    let summaries = [];
    for (const id of this.built_station_ids()) {
      summaries.append(this.station_summary(id));
    }
    return {
      "earning_per_traveller": this.earning_per_traveller(),
      "travellers_inside": this._inside,
      "serving_capacity": this.serving_capacity_per_min(),
      "parking_usage": parking,
      "avg_galla_line": this._avg_line,
      "avg_galla_wait": wait,
      "avg_food_wait": food,
      "lost": 0,
      "lost_last_min": lost_recent,
      "lost_total": this.lost_total,
      "passed": this.passed_session,
      "passed_last_min": this.passed_last_min(),
      "seats_full": full,
      "seats_in_use": this.seats_in_use(),
      "seats_total": this.seats_total(),
      "seats_max": this.seats_max(),
      "seats_waiting": this._seats_waiting,
      "waiters": this.waiters.size(),
      "tables": this.table_sets,
      "top_dish": this.top_dish(),
      "tones": tones,
      "stations": summaries,
    };
  }

  station_summary(id) {
    let p = this.product(id);
    return {
      "id": id,
      "name": this.station_name(id),
      "product": str(dget(p, "name", "")),
      "level": this.station_level(id),
      "value": this.price(id) * this.income_mult(),
      "profits_per_min": this.station_income_per_min(id),
      "capacity_per_min": this.station_capacity_per_min(id),
    };
  }

  _tone(v, warn, bad) {
    if (v >= bad) {
      return "bad";
    }
    if (v >= warn) {
      return "warn";
    }
    return "ok";
  }

  _parking_estimate() {
    let tr = this._traffic();
    let avg_group = this.avg_riders_per_vehicle();
    let vehicles_per_min = this.travellers_per_min() / maxf(1.0, avg_group);
    let dwell = float(dget(tr, "vehicle_dwell_est_s", dget(tr, "vehicle_dwell_s", 45.0)));
    let occupied = vehicles_per_min * dwell / 60.0;
    return clampf(occupied / float(maxi(1, this.parking_slots())), 0.0, 1.0);
  }

  // Mean travellers per parked vehicle from traffic "vehicle_mix" weights and
  // "riders" [min, max] per vehicle kind (falls back to "group_size").
  avg_riders_per_vehicle() {
    let tr = this._traffic();
    let mix = GameAutoload._dict(tr, "vehicle_mix");
    let riders = GameAutoload._dict(tr, "riders");
    let wsum = 0.0;
    let rsum = 0.0;
    for (const k of dkeys(mix)) {
      let wt = float(mix[k]);
      let rv = dget(riders, k, null);
      if (wt <= 0.0 || !(Array.isArray(rv)) || rv.size() < 2) {
        continue;
      }
      let ra = rv;
      wsum += wt;
      rsum += wt * (float(ra[0]) + float(ra[1])) * 0.5;
    }
    if (wsum > 0.0) {
      return rsum / wsum;
    }
    let gs = GameAutoload._arr(tr, "group_size");
    if (gs.size() >= 2) {
      return (float(gs[0]) + float(gs[1])) * 0.5;
    }
    return 2.0;
  }

  _sim_node() {
    let refs = this.get_node_or_null("/root/Refs");
    if (refs == null) {
      return null;
    }
    let s = refs.get("sim");
    if (is_instance_valid(s) && s instanceof Node) {
      return s;
    }
    return null;
  }

  _sample_stats(dt) {
    let sim = this._sim_node();
    // Core and feel C3.1: the Sim's own capacity model, for the readout.
    if (sim != null && sim.has_method("capacity_estimate")) {
      let cv = sim.call("capacity_estimate");
      if (is_dict(cv)) {
        this._live_caps = cv;
        // W4-FIX-core: the room gate's rate rides along ("room").
        this._sample_room(sim);
        if (this._room_rate > 0.0) {
          this._live_caps["room"] = this._room_rate;
        }
      }
    } else {
      this._live_caps = {};
    }
    this._sample_live_rate(sim);
    if (sim != null && this._stats_clock - this._seat_push_t > SEAT_PUSH_FRESH) {
      this._poll_sim_seats(sim);
    }
    if (!this.sim_paused && this._seats_in_use >= 0) {
      this._push_seat_sample();
    }
    // Round 2 step 2: the STAFF badge (plates now, the bill line from the
    // previous sample).
    if (sim != null) {
      this._poll_plates(sim);
    } else {
      this._plates_waiting = -1;
      this._plate_oldest = 0.0;
    }
    this._update_staff_alert(this.sim_paused ? 0.0 : dt);
    if (!this._reveals_all) {
      this._check_reveals();
    }
    if (sim == null) {
      this._line_now = -1;
      return;
    }
    if (sim.has_method("travellers_inside")) {
      this._inside = int(sim.call("travellers_inside"));
    } else {
      let tv = sim.get("travellers");
      if (Array.isArray(tv)) {
        this._inside = tv.size();
      }
    }
    if (sim.has_method("parking_usage")) {
      this._parking = float(sim.call("parking_usage"));
    }
    let gv = sim.get("gallas");
    if (!(Array.isArray(gv))) {
      return;
    }
    let total = 0;
    let n = 0;
    for (const g of gv) {
      if (!is_instance_valid(g)) {
        continue;
      }
      let q = g.get("queue");
      if (Array.isArray(q)) {
        total += q.size();
        n += 1;
      }
    }
    if (n === 0) {
      this._line_now = -1;
      return;
    }
    this._line_now = total;
    let line = float(total) / float(n);
    if (!this._avg_line_set) {
      this._avg_line = line;
      this._avg_line_set = true;
    } else {
      this._avg_line = lerpf(this._avg_line, line, 1.0 - exp(-dt / STATS_EMA_SECONDS));
    }
  }

  // D4: samples the Sim's live arrival ramp (Sim.arrivals_target; -1 when
  // there is no Sim or it has not refreshed yet) and re-emits rate_changed
  // when the HUD rate moved by more than RATE_EMIT_REL since the last emit.
  _sample_live_rate(sim) {
    let live = -1.0;
    if (sim != null) {
      let at = sim.get("arrivals_target");
      if (at != null && float(at) > 0.0) {
        live = float(at);
      }
    }
    this._live_arrivals = live;
    let r = this.rate_per_min();
    // C3.1: in the fast window after a purchase any 0.5 % move re-emits.
    let rel = this._fast_rate_left > 0.0 ? FAST_RATE_EMIT_REL : RATE_EMIT_REL;
    if (this._rate_emitted < 0.0 || absf(r - this._rate_emitted) > rel * maxf(absf(this._rate_emitted), 0.01)) {
      this.rate_changed.emit(r);
    }
  }

  // C3.1: the last Sim.capacity_estimate() sample (every 0.5 s): {"seats",
  // "waiters", "stations", "gallas", "min", "target", ...}; {} until sampled.
  // W4-FIX-core: plus "room" (room_rate_now()) once it is measured.
  live_caps() {
    return ddup(this._live_caps);
  }

  // W4-FIX-core (C2.1 / C2.6): travellers a minute the arrival-room gate lets
  // in (INF until measured). The Sim calls a vehicle only when arrival_room()
  // covers its riders, so the dhaba takes in at most about
  // (seats + ROOM_DOOR_PLACES - ROOM_SLACK) / T a minute, where T is how long
  // a traveller holds a place: from his vehicle being called until his seat
  // is about to free (Sim._seats_freeing), the door line left out (its wait
  // comes from full seats, not from the room). The readout takes it into its
  // SEATS row; it never changes the Sim, the ramp or the tutorial.
  room_rate_now() {
    return this._room_rate > 0.0 ? this._room_rate : INF;
  }

  // W4-FIX-core: T by Little's law over the last ROOM_WINDOW_S of free play:
  // mean places held (seats in use - seats freeing + arrivals incoming =
  // places - arrival_room() - door line) / arrivals a second. Every Sim method
  // and property it reads is public (W1-WORLDA's room API, main3's [window]).
  _sample_room(sim) {
    if (!this.is_tutorial_done() || !sim.has_method("arrival_room") || !sim.has_method("door_waiting_count")
        || !sim.has_method("seats_total")) {
      return;
    }
    let clk_v = sim.get("sim_clock");
    let al = sim.get("arrivals_lorry");
    let ab = sim.get("arrivals_bus");
    if (clk_v == null || al == null || ab == null) {
      return;
    }
    let clk = float(clk_v);
    if (sim.get_instance_id() !== this._room_sim || this._room_clock < 0.0 || clk < this._room_clock || clk - this._room_clock > 5.0) {
      // A new scene (or a hitch): start again.
      this._room_reset();
      this._room_sim = sim.get_instance_id();
      this._room_clock = clk;
      return;
    }
    let d = clk - this._room_clock;
    this._room_clock = clk;
    if (d <= 0.0) {
      return;
    }
    this._room_t += d;
    if (this._room_t < ROOM_WARMUP_S) {
      return;
    }
    let places = int(sim.call("seats_total")) + ROOM_DOOR_PLACES;
    let held = clampf(float(places - int(sim.call("arrival_room")) - int(sim.call("door_waiting_count"))), 0.0, float(places));
    this._room_held_int += held * d;
    let arr = int(al) + int(ab);
    if (this._room_snaps.is_empty() || clk - float(this._room_snaps[this._room_snaps.size() - 1][0]) >= ROOM_SNAP_S) {
      this._room_snaps.append([clk, arr, this._room_held_int]);
      while (this._room_snaps.size() > 2 && clk - float(this._room_snaps[1][0]) >= ROOM_WINDOW_S) {
        this._room_snaps.pop_front();
      }
    }
    let o = this._room_snaps[0];
    let span = clk - float(o[0]);
    let n_arr = arr - int(o[1]);
    if (span < ROOM_MIN_WINDOW_S || n_arr < ROOM_MIN_ARRIVALS) {
      return;
    }
    let lam = float(n_arr) / span;
    let t_hold = maxf(1.0, (this._room_held_int - float(o[2])) / span / lam);
    let was = this._room_hold > 0.0;
    this._room_hold = !was ? t_hold : lerpf(this._room_hold, t_hold, 1.0 - exp(-d / ROOM_HOLD_TAU_S));
    this._room_rate = float(maxi(1, places - ROOM_SLACK)) * 60.0 / this._room_hold;
    if (!was && OS.is_debug_build()) {
      print(fmt("[game] room gate measured: %.1f/min (hold %.1f s over %.0f s, %d arrivals, %d places)", this._room_rate, t_hold, span, n_arr, places));
    }
  }

  _room_reset() {
    this._room_snaps.clear();
    this._room_held_int = 0.0;
    this._room_clock = -1.0;
    this._room_sim = 0;
    this._room_t = 0.0;
    this._room_hold = -1.0;
    this._room_rate = -1.0;
  }

  // C3.1: for FAST_RATE_S after a hire, a table, a cashier or a signboard the
  // live arrivals are sampled every FAST_RATE_STEP_S.
  _start_fast_rate() {
    this._fast_rate_left = FAST_RATE_S;
    this._fast_rate_t = 0.0;
  }

  // Reads seat occupancy from the Sim when it does not push report_seats().
  _poll_sim_seats(sim) {
    if (sim.has_method("seats_in_use")) {
      this._seats_in_use = maxi(0, int(sim.call("seats_in_use")));
    } else if (sim.has_method("seats_free")) {
      this._seats_in_use = maxi(0, this.seats_total() - int(sim.call("seats_free")));
    } else {
      return;
    }
    if (sim.has_method("seats_waiting")) {
      this._seats_waiting = maxi(0, int(sim.call("seats_waiting")));
    }
    if (sim.has_method("seats_total")) {
      this._seats_total_rep = int(sim.call("seats_total"));
    }
  }

  // One SEATS FULL sample (every STATS_SAMPLE_SECONDS of unpaused play) into
  // a fixed ring covering the last SEATS_WINDOW_SECONDS. No allocations.
  _push_seat_sample() {
    if (this._seat_ring.size() !== SEAT_SAMPLES) {
      this._seat_ring.resize(SEAT_SAMPLES);
      this._seat_ring.fill(0);
      this._seat_i = 0;
      this._seat_n = 0;
      this._seat_sum = 0;
    }
    let total = this._seats_total_rep > 0 ? this._seats_total_rep : this.seats_total();
    let full = ((total > 0 && this._seats_in_use >= total) || this._seats_waiting > 0) ? 1 : 0;
    if (this._seat_n >= SEAT_SAMPLES) {
      this._seat_sum -= int(this._seat_ring[this._seat_i]);
    } else {
      this._seat_n += 1;
    }
    this._seat_ring[this._seat_i] = full;
    this._seat_sum += full;
    this._seat_i = (this._seat_i + 1) % SEAT_SAMPLES;
  }

  // ================================================================ tutorial helpers
  tutorial_get(key, default_ = null) {
    return dget(this.tutorial, key, default_);
  }

  tutorial_set(key, value) {
    this.tutorial[key] = value;
    if (key === "done" && bool(value)) {
      // Station menus §2.3: synchronous, before anything else in this frame
      // can level a station - a station already past a milestone fires no
      // pop, no sound and no line.
      this._init_menu_seen();
      // Round 2 step 2: free play has STAFF, BUILD and the gear.
      this._check_reveals();
    }
    this.request_save();
  }

  is_tutorial_done() {
    return bool(dget(this.tutorial, "done", false));
  }

  // ================================================================ offline earnings
  _odef() {
    return GameAutoload._dict(this.eco, "offline");
  }

  // Offline pays offline.rate (round 2: 1/4) x the realistic
  // (throughput-limited, VIP applied) rate, capped at cap_hours (2 h).
  offline_rate_per_min() {
    // Stage 2: each junior partner adds 10 % (up to 55 %).
    const r = float(dget(this._odef(), "rate", 0.5));
    return this.real_income_per_min() * this._sys_float("staff", "away_rate", [r], r);
  }

  // Round 2 (decision 2): the WELCOME BACK popup may offer the rewarded-ad x2
  // only after a long absence: the pending pay covers at least
  // offline.ad_min_away_s (1800 s; 0 = always, as 0.3.2). COLLECT is always
  // offered. Read it when the popup opens.
  offline_ad_allowed() {
    return this.pending_offline > 0.0 && this.offline_seconds >= float(dget(this._odef(), "ad_min_away_s", 0.0));
  }

  // Round 2: no wall-ad bubble in the first ad_bubble.first_delay_s (120 s)
  // after the game opens or comes back (the countdown used to survive a
  // relaunch and pop seconds after the WELCOME BACK popup).
  _ad_wait_after_return() {
    this._ad_next_in = maxf(this._ad_next_in, float(dget(this._adef(), "first_delay_s", 90.0)));
  }

  // Seconds the dhaba earns while away: offline.cap_hours (2 h), more with
  // the CHOWKIDAR (module "watch", 8 Dec).
  offline_cap_s() {
    const base = this._sys_float("watch", "cap_s", [], float(dget(this._odef(), "cap_hours", 2.0)) * 3600.0);
    // Stage 2: each junior partner adds 2 h (up to 10 h).
    return this._sys_float("staff", "cap_s", [base], base);
  }

  _offline_allowed() {
    return this.hud_reveal >= HUD_FULL || this.is_tutorial_done();
  }

  _grant_offline(away) {
    let od = this._odef();
    if (away >= float(dget(od, "min_away_s", 60.0)) && this._offline_allowed()) {
      let cap = this.offline_cap_s();
      let per_s = this.offline_rate_per_min() / 60.0;
      let gain = per_s * minf(away, cap);
      this.pending_offline = minf(this.pending_offline + gain, maxf(per_s * cap, this.pending_offline));
      this.offline_seconds = minf(this.offline_seconds + away, cap);
    }
    if (this.pending_offline > 0.0) {
      call_deferred((a, s) => this.offline_earnings_ready.emit(a, s), this.pending_offline, this.offline_seconds);
    }
  }

  // Credits pending offline earnings. mult: 1.0, or 2.0 after the rewarded ad
  // (true/false is accepted too: true = the ad multiplier). save_now false
  // (W4-FIX-core: _promote_reset) credits without saving, so a promotion never
  // writes a half-reset save; the caller saves once the reset is done.
  claim_offline(mult = 1.0, save_now = true) {
    if (this.pending_offline <= 0.0) {
      return 0.0;
    }
    let m = 1.0;
    if (typeof_(mult) === TYPE_BOOL) {
      m = bool(mult) ? float(dget(this._odef(), "ad_mult", 2.0)) : 1.0;
    } else {
      m = float(mult);
    }
    let amt = this.pending_offline * m;
    this.pending_offline = 0.0;
    let secs = this.offline_seconds;
    this.offline_seconds = 0.0;
    this.add_reward(amt, "offline");
    Analytics.event("offline_claim", {"amount": amt, "hours": secs / 3600.0, "mult": m});
    if (save_now) {
      this.save_game();
    }
    return amt;
  }

  // ================================================================ UX fix: features, counters, number format
  // D5: false for every feature that is not shipped yet (FEATURES).
  feature_on(feature) {
    return bool(dget(FEATURES, feature, false));
  }

  // D7: the ₹299 VIP offer is never shown in the first session (from session 2,
  // once the tutorial is done). The free-cash ad offer is always available.
  // Round 2 (decision 2): at most once per session - false again once
  // mark_vip_offer_shown() was called this session.
  // Core and feel C7.4: with the offers module, offer_variant() == "vip"
  // (no offer after any purchase; the starter pack first).
  vip_offer_visible() {
    if (dhas(this._systems, "offers")) {
      return this.offer_variant() === "vip";
    }
    return this._vip_offer_rule();
  }

  // The 0.3.7 rule (no offers module): session 2+, tutorial done, once a session.
  _vip_offer_rule() {
    return this.sessions >= 2 && this.is_tutorial_done() && !this._vip_offer_shown;
  }

  // Round 2: UiRoot calls this when it opens the VIP variant (not FREE CASH);
  // the rest of the session's bubble taps open FREE CASH.
  mark_vip_offer_shown() {
    this.mark_offer_shown("vip");
  }

  // Named use count (coach hands: "coach_<kind>"); 0 when never bumped.
  counter(key) {
    return int(dget(this.counters, key, 0));
  }

  bump_counter(key, by = 1) {
    let v = this.counter(key) + by;
    this.counters[key] = v;
    this.request_save();
    return v;
  }

  // "auto" (device locale), "indian" or "intl".
  number_format() {
    return this.num_format;
  }

  // D6: lakh / crore numbers? "indian" yes, "intl" no, "auto" = the device locale.
  indian_numbers() {
    switch (this.num_format) {
      case "indian": {
        return true;
      }
      case "intl": {
        return false;
      }
    }
    return GameAutoload.locale_is_indian();
  }

  // The device locale is Indian English or Hindi (en_IN, hi_IN, hi), or the
  // game's language is Hindi (Loc): lakh / crore by default.
  static locale_is_indian() {
    let l = OS.get_locale().replaceAll("-", "_");
    return l === "en_IN" || l === "hi_IN" || l === "hi" || l.begins_with("hi_")
        || TranslationServer.get_locale().begins_with("hi");
  }

  // Settings "Indian numbers": sets the mode (ignored unless in NUM_FORMATS),
  // re-texts every task and re-emits cash and rate so every number re-renders.
  set_number_format(mode) {
    if (!NUM_FORMATS.has(mode)) {
      return;
    }
    this.num_format = mode;
    Fmt.set_indian(this.indian_numbers());
    this._retext_tasks();
    this.tasks_changed.emit();
    this.cash_changed.emit(this.cash);
    this.rate_changed.emit(this.rate_per_min());
    this.number_format_changed.emit(this.indian_numbers());
    Analytics.event("number_format", {"mode": mode});
    this.request_save();
  }

  // Language switch (Loc.set_language): number words / "auto" lakh-crore,
  // every task card's text, then the cash / rate / format signals so every
  // number re-renders (as set_number_format, without changing the mode).
  relocalize() {
    Fmt.set_indian(this.indian_numbers());
    this._retext_tasks();
    this.tasks_changed.emit();
    this.cash_changed.emit(this.cash);
    this.rate_changed.emit(this.rate_per_min());
    this.number_format_changed.emit(this.indian_numbers());
  }

  // Rebuilds every task card's text (numbers follow the current Fmt mode).
  _retext_tasks() {
    for (const t of this.tasks) {
      if (is_dict(t) && !dempty(t)) {
        t["text"] = this._task_text(t);
      }
    }
  }

  // ================================================================ core and feel: showcase and fans (C3.5, C6.2)
  // The next `tickets` tickets of `station_id` are `dish_id` (full or short id;
  // an unlocked dish of a built counter): roll_dish() serves it and prints
  // "[game] showcase <dish> left <n>". Signal showcase_started. Not saved.
  start_showcase(station_id, dish_id, tickets) {
    let dish = GameAutoload._full_dish_id(station_id, dish_id);
    if (tickets <= 0 || !this.is_built(station_id) || !this.dish_unlocked(station_id, dish)) {
      return;
    }
    this._showcase[station_id] = {"dish": dish, "left": tickets};
    this.showcase_started.emit(station_id, dish);
  }

  // Showcase tickets still to come at the counter (0 = none).
  showcase_left(station_id) {
    let sc = dget(this._showcase, station_id, null);
    return is_dict(sc) ? int(dget(sc, "left", 0)) : 0;
  }

  // The counter's showcase dish ("" = none).
  showcase_dish(station_id) {
    let sc = dget(this._showcase, station_id, null);
    if (is_dict(sc) && int(dget(sc, "left", 0)) > 0) {
      return str(dget(sc, "dish", ""));
    }
    return "";
  }

  // C3.5: a live dish unlock makes the counter's fan (stations.<id>.fan) due.
  _mark_fan_due(station_id, dish_id) {
    let model = str(dget(this.station_def(station_id), "fan", ""));
    if (model === "") {
      return;
    }
    for (let i = this._fan_due.size() - 1; i > -1; i--) {
      if (str(dget(this._fan_due[i], "station", "")) === station_id) {
        this._fan_due.remove_at(i);
      }
    }
    this._fan_due.append({"station": station_id, "dish": dish_id, "model": model});
  }

  // C3.5: the next fan to walk in, once: {station, dish, model}; {} = none.
  take_fan_due() {
    if (this._fan_due.is_empty()) {
      return {};
    }
    let f = this._fan_due.pop_front();
    let m = str(dget(f, "model", ""));
    if (m !== "" && !this._fans_taken.has(m)) {
      this._fans_taken.append(m);
    }
    return f;
  }

  // C3.5: model ids of the fans already introduced (they join the crowd at
  // menus.fan_share): the fans who walked in this launch, and the fan of every
  // built counter with a second dish on the menu (introduced at that unlock)
  // unless that fan is still due. Empty in the tutorial.
  fan_models() {
    if (!this.is_tutorial_done()) {
      return [];
    }
    let out = this._fans_taken.duplicate();
    let due = [];
    for (const f of this._fan_due) {
      due.append(str(dget(f, "station", "")));
    }
    for (const id of this.built_station_ids()) {
      let m = str(dget(this.station_def(id), "fan", ""));
      if (m !== "" && !out.has(m) && !due.has(id) && this.dishes_unlocked(id) > 1) {
        out.append(m);
      }
    }
    return out;
  }

  // ================================================================ core and feel: launch pop-up budget (C4.4)
  // Pop-ups (consent card, WELCOME BACK, Munshi-ji's "New prices!") shown this
  // launch. UiRoot.can_interrupt() allows one while this is 0.
  popup_budget_used() {
    return this._popups_this_launch;
  }

  // kinds "consent" | "offline" | "eco_note".
  note_popup(kind) {
    this._popups_this_launch += 1;
    print(fmt("[game] launch popup %s", kind));
  }

  // ================================================================ core and feel: highway signboard (C5.3)
  _sbdef() {
    return GameAutoload._dict(this.eco, "signboard");
  }

  // ---------------------------------------------------------------- traffic follows the dhaba (5 Nov)
  // Owner decision 5 Nov: after the tutorial the road follows the dhaba
  // (economy traffic.follow_dhaba): no road cap on the arrival target, bigger
  // buses, travellers linger while seats are plentiful, and the signboard
  // makes the lunch and dinner rushes bigger instead of raising the road.
  road_follows() {
    return this.is_tutorial_done() && bool(dget(this._traffic(), "follow_dhaba", false));
  }

  // traffic.linger: {min_s, max_s, full} (defaults when missing).
  linger_cfg() {
    let d = GameAutoload._dict(this._traffic(), "linger");
    return {"min_s": float(dget(d, "min_s", 18.0)), "max_s": float(dget(d, "max_s", 40.0)), "full": float(dget(d, "full", 0.8))};
  }

  // The rush multiplier at signboard level `level` (-1 = the current level).
  rush_mult(level = -1) {
    let lv = level < 0 ? this._signboard : level;
    return 1.0 + maxf(0.0, float(dget(this._sbdef(), "rush_per_level", 0.25))) * float(maxi(0, lv));
  }

  // The rush now: {active, kind ("lunch" | "dinner" | ""), mult, left_s}. Only
  // while the road follows the dhaba and with a signboard; the windows are
  // signboard.rush_windows of the day phase.
  rush_now() {
    let out = {"active": false, "kind": "", "mult": 1.0, "left_s": 0.0};
    if (!this.road_follows() || this._signboard <= 0) {
      return out;
    }
    let w = dget(this._sbdef(), "rush_windows", []);
    if (!(Array.isArray(w))) {
      return out;
    }
    let cyc = maxf(1.0, float(dget(this.daynight_cfg(), "cycle_s", 600.0)));
    let kinds = ["lunch", "dinner"];
    let arr = w;
    for (let i = 0, _e = arr.size(); i < _e; i++) {
      let r = arr[i];
      if (!(Array.isArray(r)) || r.size() < 2) {
        continue;
      }
      let a = float(r[0]);
      let b = float(r[1]);
      if (this.day_phase >= a && this.day_phase < b) {
        out["active"] = true;
        out["kind"] = i < kinds.size() ? str(kinds[i]) : "rush";
        out["mult"] = this.rush_mult();
        out["left_s"] = (b - this.day_phase) * cyc;
        return out;
      }
    }
    return out;
  }

  signboard_level() {
    return this._signboard;
  }

  // 4 roadside, signboard.max_levels_family (6) in the family layout.
  signboard_max() {
    let d = this._sbdef();
    if (dempty(d)) {
      return 0;
    }
    if (this.layout_variant() === "family") {
      return this._ycap("sign_max", maxi(0, int(dget(d, "max_levels_family", dget(d, "max_levels", 4)))), this._signboard);
    }
    return this._ycap("sign_max", maxi(0, int(dget(d, "max_levels", 4))), this._signboard);
  }

  signboard_maxed() {
    return this._signboard >= this.signboard_max();
  }

  // The signboard opens once signboard.requires (the kadai) is built.
  signboard_unlocked() {
    let d = this._sbdef();
    if (dempty(d)) {
      return false;
    }
    let req = str(dget(d, "requires", "kadai"));
    return req === "" || this.is_built(req);
  }

  // cost_base x cost_growth^level x the difficulty dial (250, 400, 640, 1024,
  // then 1638.4 and 2621.44 after the Family Dhaba).
  signboard_cost() {
    let d = this._sbdef();
    return snappedf(float(dget(d, "cost_base", 250.0)) * pow(float(dget(d, "cost_growth", 1.6)), float(this._signboard)) * this.difficulty_cost_mult(), 0.01);
  }

  // Travellers / min the signboard adds to the arrival cap (level x
  // tpm_per_level; 0 in the tutorial).
  signboard_bonus_tpm() {
    if (!this.is_tutorial_done() || this.road_follows()) {
      return 0.0;
    }
    return float(this._signboard) * float(dget(this._sbdef(), "tpm_per_level", 1.5));
  }

  // The honest what-if of one more level: the HUD takings x the throughput
  // gain (0 when it would not raise the throughput, maxed or locked).
  // W4-FIX-core (C5.3): from the readout's rates (live: the Sim's caps and the
  // road at ramp_max_tpm + the signboard), the numbers the meter shows: 0
  // ("Not the bottleneck now") unless the road is the limit, else the takings
  // x (min(the slowest stage, road + tpm_per_level) / road - 1). The model
  // what-if below is only the fallback without the readout module.
  signboard_gain_per_min() {
    if (this.signboard_maxed() || !this.signboard_unlocked() || !this.is_tutorial_done()) {
      return 0.0;
    }
    let lr = this._sys_dict("readout", "live_rates", [], {});
    if (is_dict(dget(lr, "rates", null))) {
      if (!bool(dget(lr, "road_capped", false))) {
        return 0.0;
      }
      let r = lr["rates"];
      let road = float(dget(r, "road", 0.0));
      if (road <= 0.0) {
        return 0.0;
      }
      let lo = minf(minf(float(dget(r, "seats", 0.0)), float(dget(r, "cooks", 0.0))),
          minf(float(dget(r, "waiters", 0.0)), float(dget(r, "cashiers", 0.0))));
      let nxt = minf(lo, road + float(dget(this._sbdef(), "tpm_per_level", 1.5)));
      return this.takings_estimate_per_min() * maxf(0.0, nxt / road - 1.0);
    }
    let thr_b = this._min_rate(this._stage_rates());
    if (thr_b <= 0.0) {
      return 0.0;
    }
    this._signboard += 1;
    let thr_a = this._min_rate(this._stage_rates());
    this._signboard -= 1;
    return this.takings_estimate_per_min() * maxf(0.0, thr_a / thr_b - 1.0);
  }

  // While the road follows the dhaba the signboard no longer raises the road:
  // one more level makes the lunch and dinner rushes rush_per_level bigger.
  // The estimate used only to decide when to OFFER it (never shown as money):
  // the HUD takings x rush_per_level x the share of the day the rush windows
  // cover. An upper bound: a rush the dhaba cannot serve only lengthens the
  // door line. 0 when maxed, locked or in the tutorial.
  signboard_rush_gain_per_min() {
    if (this.signboard_maxed() || !this.signboard_unlocked() || !this.road_follows()) {
      return 0.0;
    }
    let share = 0.0;
    const w = dget(this._sbdef(), "rush_windows", []);
    if (Array.isArray(w)) {
      for (const r of w) {
        if (Array.isArray(r) && r.length >= 2) {
          share += maxf(0.0, float(r[1]) - float(r[0]));
        }
      }
    }
    return this.takings_estimate_per_min() * maxf(0.0, float(dget(this._sbdef(), "rush_per_level", 0.25))) * clampf(share, 0.0, 1.0);
  }

  // Minutes one LEVEL UP of `id` takes to pay for itself: level_cost(id) /
  // (its price step x the current throughput x order_share(id) x
  // income_mult()); INF when it gains nothing (unbuilt, maxed, no throughput).
  level_payback_min(id) {
    if (!this.is_built(id) || this.level_maxed(id)) {
      return INF;
    }
    let gain = this.level_up_price_gain(id) * this._takings_thr() * this.order_share(id) * this.income_mult();
    if (gain <= 0.0) {
      return INF;
    }
    return this.level_cost(id) / gain;
  }

  // The offer rule (C5.3): {offer, cost, gain_per_min, payback_min,
  // best_level_payback_min, reason}. offer = the road is the limit (the readout
  // module's road_capped(), never its fix: that one calls this), the signboard
  // is unlocked, not maxed, affordable, and its payback is at most
  // max(signboard.offer_payback_min, the best LEVEL UP payback). reason: "" or
  // "locked", "maxed", "road", "payback", "cash". Cached for half a second
  // (any purchase drops it); affordability is always fresh.
  signboard_offer() {
    let hit = this._staff_cached("sbo", STAFF_CACHE_S);
    let out = is_dict(hit) ? hit : this._staff_store("sbo", this._signboard_offer_now());
    out = ddup(out);
    let aff = this.can_afford(float(out["cost"]));
    out["offer"] = str(out["reason"]) === "" && aff;
    if (str(out["reason"]) === "" && !aff) {
      out["reason"] = "cash";
    }
    return out;
  }

  _signboard_offer_now() {
    let cost = this.signboard_cost();
    // 26 Nov: while the road follows the dhaba the road is never the limit, so
    // that test is dropped and the gain is the rush estimate.
    const follows = this.road_follows();
    let gain = follows ? this.signboard_rush_gain_per_min() : this.signboard_gain_per_min();
    let pay = gain > 0.0 ? cost / gain : INF;
    let best = INF;
    for (const id of this.built_station_ids()) {
      best = minf(best, this.level_payback_min(id));
    }
    let reason = "";
    if (!this.is_tutorial_done() || !this.signboard_unlocked()) {
      reason = "locked";
    } else if (this.signboard_maxed()) {
      reason = "maxed";
    } else if (!follows && !this._sys_bool("readout", "road_capped", [], false)) {
      reason = "road";
    } else if (pay > maxf(float(dget(this._sbdef(), "offer_payback_min", 10.0)), best)) {
      reason = "payback";
    }
    return {"offer": false, "cost": cost, "gain_per_min": gain, "payback_min": pay,
        "best_level_payback_min": best, "reason": reason};
  }

  buy_signboard() {
    if (!this.is_tutorial_done() || !this.signboard_unlocked() || this.signboard_maxed()) {
      return false;
    }
    let cost = this.signboard_cost();
    if (!this.spend(cost, "signboard")) {
      return false;
    }
    this._signboard += 1;
    Analytics.event("upgrade_bought", {"id": "signboard", "kind": "signboard", "level": this._signboard, "value": this._signboard, "cost": cost});
    this._staff_touch();
    this._start_fast_rate();
    this.signboard_changed.emit(this._signboard);
    this.rate_changed.emit(this.rate_per_min());
    this.save_game();
    return true;
  }

  static RENO_KEEPS = RENO_KEEPS;
  static RENO_RESETS = RENO_RESETS;
  static RENO_ADDS = RENO_ADDS;
  static RENO_HONEST = RENO_HONEST;
  static MOVE_KEEPS = MOVE_KEEPS;
  static YEAR_MOVE_KEEPS = YEAR_MOVE_KEEPS;
  static YEAR_MOVE_ADDS = YEAR_MOVE_ADDS;
  static MOVE_RESETS = MOVE_RESETS;
  static MOVE_ADDS = MOVE_ADDS;
  static PROMO_REASON_TEXT = PROMO_REASON_TEXT;

  _rdef() {
    return GameAutoload._dict(this.eco, "renovation");
  }

  _locdefs() {
    return GameAutoload._dict(this._base_eco, "locations");
  }

  // Family Dhaba renovations done (0 or 1).
  renovations() {
    return this._renovations;
  }

  // The permanent price multiplier: renovation.mult (2.0) once renovated, x the
  // current location's mult (NH 48: 1.5).
  fame_mult() {
    return this._fame_for(this._location);
  }

  // The price multiplier at location `loc`; renovated: 1 yes, 0 no, -1 = now.
  _fame_for(loc, renovated = -1) {
    let m = 1.0;
    if (renovated > 0 || (renovated < 0 && this._renovations > 0)) {
      m *= maxf(0.01, float(dget(this._rdef(), "mult", 2.0)));
    }
    m *= maxf(0.01, float(dget(this.location_def(loc), "mult", 1.0)));
    return m;
  }

  // ================================================================ growth stages
  _growth() {
    return GameAutoload._dict(this.eco, "growth");
  }

  // 0 cart, 1 shack, 2 dhaba (STAGE_IDS).
  stage() {
    return this._stage;
  }

  stage_id() {
    return str(STAGE_IDS[clampi(this._stage, 0, STAGE_IDS.size() - 1)]);
  }

  // The economy's "growth.stages" entry of stage n (default: the current one).
  stage_def(n = -1) {
    let k = n < 0 ? this._stage : n;
    let arr = dget(this._growth(), "stages", []);
    if (Array.isArray(arr) && k >= 0 && k < arr.size() && is_dict(arr[k])) {
      return arr[k];
    }
    return {};
  }

  // A limit of today's dhaba, capped by the current stage's "key" (the dhaba
  // and anything after it keep `fallback`).
  _stage_cap(key, fallback) {
    if (this._stage >= STAGE_DHABA) {
      return fallback;
    }
    let d = this.stage_def();
    if (!dhas(d, key)) {
      return fallback;
    }
    return mini(fallback, int(d[key]));
  }

  // The first stage at which station `id` can be built (growth.station_stage;
  // 0 = from the cart).
  station_stage(id) {
    return clampi(int(dget(GameAutoload._dict(this._growth(), "station_stage"), id, 0)), 0, STAGE_DHABA);
  }

  // Debug and tests set the stage here; play moves it on with a construction.
  set_stage(n) {
    this._stage = clampi(n, 0, STAGE_DHABA);
    this.save_game();
  }

  // growth.builds[kind] ("shack", "dhaba", "renovation", "move").
  _build_def(kind) {
    return GameAutoload._dict(GameAutoload._dict(this._growth(), "builds"), kind);
  }

  // Construction time of `kind` in seconds (debug --build-dur overrides).
  build_dur(kind) {
    if (this._debug_build_dur >= 0.0) {
      return this._debug_build_dur;
    }
    // Stage 5: a year game has its own time for the move (year.build_dur).
    if (this.year_on()) {
      const yb = GameAutoload._dict(GameAutoload._dict(this.eco, "year"), "build_dur");
      if (kind in yb) {
        return maxf(0.0, float(yb[kind]));
      }
    }
    return maxf(0.0, float(dget(this._build_def(kind), "dur_s", 0.0)));
  }

  // The next stage's purchase: {shown, kind ("shack" | "dhaba"), title, unlocked,
  // affordable, building, cost, short, dur, reason ("" | "needs" | "cash" |
  // "building"), needs (msgid with {n}, e.g. "Chai at Lv {n}"), needs_n}.
  // shown is false on the dhaba.
  growth_state() {
    let kind = this._stage === 0 ? "shack" : (this._stage === 1 ? "dhaba" : "");
    if (kind === "") {
      return {"shown": false, "kind": "", "unlocked": false, "affordable": false, "building": false};
    }
    let def = this._build_def(kind);
    let cost = snappedf(float(dget(def, "cost", 0.0)) * this.difficulty_cost_mult(), 0.01);
    let req = GameAutoload._dict(def, "requires");
    let needs = "";
    let needs_n = 0;
    let needs_name = "";
    if (this.year_cap("grow", STAGE_DHABA) <= this._stage) {
      // Year one: the next stage opens in a later month.
      needs_name = this._sys_str("year", "opens_cap", ["grow", this._stage + 1], "");
      needs = needs_name !== "" ? "Opens in {name}" : "Opens later";
    } else if (dhas(req, "chai_level") && this.station_level("chai") < int(req["chai_level"])) {
      needs = "Chai at Lv {n}";
      needs_n = int(req["chai_level"]);
    } else if (dhas(req, "built") && !this.is_built(str(req["built"]))) {
      // Audit fix: the station's name goes in after translation ({name}).
      needs = "Build the {name} first";
      needs_name = str(dget(this.station_def(str(req["built"])), "name", str(req["built"]))).to_upper();
    } else if (dhas(req, "tables") && this.table_count() < int(req["tables"])) {
      needs = "{n} tables";
      needs_n = int(req["tables"]);
    }
    let building = this.build_job_active() && str(dget(this._build_job, "kind", "")) === kind;
    let reason = "";
    if (this.build_job_active()) {
      reason = "building";
    } else if (needs !== "") {
      reason = "needs";
    } else if (!this.can_afford(cost)) {
      reason = "cash";
    }
    let unlocked = reason === "" || reason === "cash";
    return {"shown": true, "kind": kind, "title": kind === "shack" ? "THE SHACK" : "THE DHABA",
        "unlocked": unlocked, "affordable": reason === "", "building": building, "cost": cost,
        "short": maxf(0.0, cost - this.cash), "dur": this.build_dur(kind), "reason": reason, "needs": needs, "needs_n": needs_n,
        "needs_name": needs_name};
  }

  // Buys the next stage: the cost now, the construction from now. False when
  // it is not ready, not affordable or a construction already runs.
  start_growth_build(free = false) {
    let gs = this.growth_state();
    if (!bool(dget(gs, "shown", false)) || str(dget(gs, "reason", "")) === "building") {
      return false;
    }
    if (!free && str(dget(gs, "reason", "")) !== "") {
      return false;
    }
    let cost = float(gs["cost"]);
    if (!free && !this.spend(cost, "grow:" + str(gs["kind"]))) {
      return false;
    }
    this._start_build_job(str(gs["kind"]), "", free ? 0.0 : cost, float(gs["dur"]));
    return true;
  }

  _start_build_job(kind, target, paid, dur) {
    this._build_job = {"kind": kind, "target": target, "done": 0.0, "dur": dur, "paid": paid};
    print(fmt("[build] %s started: %.0f s, paid %.2f", kind, dur, paid));
    Analytics.event("build_started", {"kind": kind, "dur_s": int(dur), "min_since_tutorial": this.free_play_min()});
    this.save_game();
    this.build_job_changed.emit(kind);
    if (dur <= 0.0) {
      this._complete_build_job("instant");
    }
  }

  build_job_active() {
    return !dempty(this._build_job);
  }

  // A copy of the running construction ({} = none).
  build_job() {
    return ddup(this._build_job);
  }

  build_job_kind() {
    return str(dget(this._build_job, "kind", ""));
  }

  // Seconds left (0 when none or done).
  build_job_left() {
    if (dempty(this._build_job)) {
      return 0.0;
    }
    return maxf(0.0, float(this._build_job["dur"]) - float(this._build_job["done"]));
  }

  // 0..1 of the running construction (1 when none).
  build_job_progress() {
    if (dempty(this._build_job)) {
      return 1.0;
    }
    let d = float(this._build_job["dur"]);
    return d <= 0.0 ? 1.0 : clampf(1.0 - this.build_job_left() / d, 0.0, 1.0);
  }

  // The rewarded ad's FINISH NOW (or a test): completes it at once. "free" is
  // the one free skip (build_free_skip_ready) and uses it up.
  finish_build_job_now(source = "ad") {
    if (!this.build_job_active()) {
      return;
    }
    if (source === "free") {
      if (!this.build_free_skip_ready()) {
        return;
      }
      this.tutorial_set("free_skip_used", true);
    }
    this._complete_build_job(source);
  }

  // Step 4 (7 Nov, owner): the shack's 3-minute build has one free FINISH NOW,
  // the first time (Rani: "the builder owes us a favour"); later builds need
  // the rewarded ad.
  build_free_skip_ready() {
    return this.build_job_kind() === "shack" && !bool(this.tutorial_get("free_skip_used", false));
  }

  _tick_build_job() {
    if (this._debug_grow && this._loaded && this._free_play_ready()) {
      this._debug_grow = false;
      print(fmt("[build] debug grow: %s", str(this.start_growth_build(true))));
    }
    if (this.build_job_active() && this.build_job_left() <= 0.0) {
      let why = this._build_finish_hold();
      if (why !== "") {
        if (why !== this._build_hold_why) {
          print(fmt("[build] %s done, waiting (%s)", this.build_job_kind(), why));
        }
        this._build_hold_why = why;
        return;
      }
      this._build_hold_why = "";
      this._complete_build_job("time");
    }
  }

  // Audit fix (7 Nov): a construction finished by the clock reloads the scene,
  // so it waits while a rewarded ad plays (its reward would be lost), a pop-up,
  // card, Rani line or reward burst is up, or WELCOME BACK can still open (a
  // renovation or move would claim the offline pay at x1). FINISH NOW taps
  // (finish_build_job_now) never wait. "" = finish now.
  _build_finish_hold() {
    if (Ads.is_busy()) {
      return "ad";
    }
    let ui = this._ui_node();
    if (ui == null) {
      return "no scene";
    }
    if (ui.has_method("build_finish_blocked")) {
      let b = str(ui.call("build_finish_blocked"));
      if (b !== "") {
        return b;
      }
    }
    if (this.pending_offline > 0.0 && (this.build_job_kind() === "renovation" || this.build_job_kind() === "move")
        && ui.has_method("can_interrupt") && bool(ui.call("can_interrupt", "offline"))) {
      return "welcome back";
    }
    return "";
  }

  _free_play_ready() {
    return this.is_tutorial_done() || this._stage < STAGE_DHABA;
  }

  // The end of a construction: a stage moves on (and the scene reloads with
  // the reveal), or the renovation / move applies as before (_promote_reset).
  _complete_build_job(source) {
    let j = this._build_job;
    this._build_job = {};
    let kind = str(dget(j, "kind", ""));
    print(fmt("[build] %s finished (%s)", kind, source));
    let refund = float(dget(j, "spent", 0.0));
    if (refund > 0.0 && (kind === "renovation" || kind === "move")) {
      // Audit fix: what the old dhaba spent during the build comes back.
      this.cash += refund;
      print(fmt("[build] %s: paid back %.2f spent on the old dhaba while it was built", kind, refund));
      Analytics.event("build_refund", {"kind": kind, "amount": refund});
    }
    Analytics.event("build_finished", {"kind": kind, "source": source, "min_since_tutorial": this.free_play_min()});
    this.build_job_changed.emit("");
    switch (kind) {
      case "shack": case "dhaba": {
        this._stage = clampi(this._stage + 1, 0, STAGE_DHABA);
        this._promo_reveal = kind;
        this.save_game();
        this.promoted.emit(kind, this._stage);
        break;
      }
      case "renovation": {
        this._apply_renovation(float(dget(j, "paid", 0.0)));
        break;
      }
      case "move": {
        this._apply_move(str(dget(j, "target", "")), float(dget(j, "paid", 0.0)));
        break;
      }
    }
  }

  // "family" once renovated (the AC hall layout), else "roadside".
  layout_variant() {
    return this._renovations > 0 ? "family" : "roadside";
  }

  // Dishes the counter keeps through the renovation (0 = none kept).
  dish_floor(id) {
    return int(dget(this._dish_floor, id, 0));
  }

  // The level of the counter's last dish (100).
  _last_dish_level(id) {
    let top = 1;
    for (const v of this.menu(id)) {
      if (is_dict(v)) {
        top = maxi(top, int(dget(v, "from_level", 1)));
      }
    }
    return top;
  }

  // Every counter built and at the level of its last dish (all 16 dishes).
  _all_dishes_ready() {
    if (!this.is_tutorial_done()) {
      return false;
    }
    for (const id of this.station_ids()) {
      if (!this.is_built(id) || this.station_level(id) < this._last_dish_level(id)) {
        return false;
      }
    }
    return true;
  }

  _counters_at_100() {
    let n = 0;
    for (const id of this.station_ids()) {
      if (this.is_built(id) && this.station_level(id) >= this._last_dish_level(id)) {
        n += 1;
      }
    }
    return n;
  }

  _dishes_on_menu() {
    let n = 0;
    for (const id of this.station_ids()) {
      if (this.is_built(id)) {
        n += this.dishes_unlocked(id);
      }
    }
    return n;
  }

  _dishes_total() {
    let n = 0;
    for (const id of this.station_ids()) {
      n += maxi(1, this.menu(id).size());
    }
    return n;
  }

  renovation_cost() {
    return float(dget(this._rdef(), "cost", 10000.0)) * this.year_promo_cost("renovation");
  }

  // {shown, unlocked, done, cost, affordable, dishes, dishes_total, reason,
  // reason_text, short}. Unlocked: not renovated yet, every counter built and
  // at L100 (all 16 dishes). reason: "" (ready and affordable), "dishes"
  // (locked), "cash", "done"; reason_text: its English msgid (build plan 5.1;
  // "Save {money}" with {money} = short, the cash still missing) or "".
  renovation_state() {
    let done = this._renovations > 0;
    // Year one, Stage 3: the Family Dhaba waits for its month (September).
    const month_ok = !this.year_on() || this._sys_bool("year", "renovate_ok", [], true);
    let unlocked = !done && !dempty(this._rdef()) && this._all_dishes_ready() && !this.build_job_active() && month_ok;
    let cost = this.renovation_cost();
    let aff = unlocked && this.can_afford(cost);
    let reason = "";
    if (done) {
      reason = "done";
    } else if (this.build_job_active()) {
      reason = "building"; // audit fix: not "dishes" while something is being built
    } else if (!month_ok) {
      reason = "month";
    } else if (!unlocked) {
      reason = "dishes";
    } else if (!aff) {
      reason = "cash";
    }
    return {"shown": !done && !dempty(this._rdef()), "unlocked": unlocked, "done": done, "cost": cost,
        "affordable": aff, "dishes": this._dishes_on_menu(), "dishes_total": this._dishes_total(), "reason": reason,
        "reason_text": reason === "month" ? this._month_reason("renovate") : str(dget(PROMO_REASON_TEXT, reason, "")),
        "short": maxf(0.0, cost - this.cash)};
  }

  // Year one, Stage 3: "Opens in SEPTEMBER" for a promotion locked to a later
  // month (`flag` "renovate" or "move"), "Opens later" past the data.
  _month_reason(flag) {
    const nm = this._sys_str("year", "opens_flag", [flag], "");
    return nm !== "" ? this.tr("Opens in {name}").replaceAll("{name}", nm) : this.tr("Opens later");
  }

  // The carry-over popup's data (keeps / resets / adds are msgids).
  renovation_preview() {
    return {
      "keeps": RENO_KEEPS.duplicate(), "resets": RENO_RESETS.duplicate(), "adds": RENO_ADDS.duplicate(),
      "honest": RENO_HONEST, "mult_before": this.fame_mult(), "mult_after": this._fame_for(this._location, 1),
      "cost": this.renovation_cost(),
      "tables_max_after": int(dget(this._sdef(), "tables_max_family", dget(this._sdef(), "tables_max", 5))),
      "waiters_max_after": int(dget(this._wdef(), "max_family", dget(this._wdef(), "max", 3))),
    };
  }

  // C6.1: the Family Dhaba. Needs renovation_state().unlocked; `free` skips the
  // cost only. Keeps every dish (the dish floor), resets the dhaba
  // (_promote_reset), saves and emits promoted("renovation", n).
  renovate(free = false) {
    let rs = this.renovation_state();
    if (!bool(rs["unlocked"])) {
      return false;
    }
    let cost = float(rs["cost"]);
    if (!free && !this.spend(cost, "renovate")) {
      return false;
    }
    // Dhaba growth step 3: a paid renovation is built over growth.builds
    // renovation.dur_s while the old dhaba trades; `free` (debug) is instant.
    let dur = this.build_dur("renovation");
    if (!free && dur > 0.0) {
      this._start_build_job("renovation", "", cost, dur);
      return true;
    }
    this._apply_renovation(free ? 0.0 : cost);
    return true;
  }

  _apply_renovation(paid) {
    // W4-FIX-core: done, unclaimed baraat steps are paid at today's rate first
    // (the reset would shrink them to the level-1 rate).
    this._sys_call("event", "settle", ["promotion"]);
    for (const id of this.station_ids()) {
      this._dish_floor[id] = this.dishes_unlocked(id);
    }
    this._renovations += 1;
    Analytics.event("renovation_done", {"n": this._renovations, "mult": this.fame_mult(), "min_since_tutorial": this.free_play_min()});
    this._promote_reset("renovation", paid);
  }

  // The current highway ("nh44" | "nh48").
  location_id() {
    return this._location;
  }

  // The highway ladder (economy locations.order).
  location_ids() {
    let out = [];
    let defs = this._locdefs();
    for (const v of GameAutoload._arr(defs, "order")) {
      if (is_dict(dget(defs, str(v), null))) {
        out.append(str(v));
      }
    }
    if (out.is_empty()) {
      out.append(LOCATION_HOME);
    }
    return out;
  }

  _location_known(id) {
    return id === LOCATION_HOME || is_dict(dget(this._locdefs(), id, null));
  }

  // The economy block of a location (the current one when id == "").
  location_def(id = "") {
    return GameAutoload._dict(this._locdefs(), id !== "" ? id : this._location);
  }

  // {unlocked, done, current, cost, affordable, reason, reason_text, short,
  // mult_after, counters_at_100}. The next highway of the ladder unlocks after
  // the Family Dhaba with every counter built and at L100. reason: "" (ready
  // and affordable), "current", "done", "order" (not the next highway),
  // "renovate", "counters", "cash", "unknown"; reason_text as in
  // renovation_state().
  location_state(id) {
    let def = this.location_def(id);
    let current = id === this._location;
    let done = this._locations_done.has(id);
    let cost = float(dget(def, "cost", 0.0)) * this.year_promo_cost("move");
    let order = this.location_ids();
    let reason = "";
    if (!this._location_known(id)) {
      reason = "unknown";
    } else if (current) {
      reason = "current";
    } else if (done) {
      reason = "done";
    } else if (order.gfind(id) !== order.gfind(this._location) + 1) {
      reason = "order";
    } else if (str(dget(def, "requires", "")).begins_with("renovated") && this._renovations < 1) {
      reason = "renovate";
    } else if (!this._all_dishes_ready()) {
      reason = "counters";
    } else if (this.year_on() && !this._sys_bool("year", "move_ok", [], true)) {
      reason = "month"; // Year one, Stage 3: the move waits for its month
    }
    if (reason === "" && this.build_job_active()) {
      reason = "building";
    }
    let unlocked = reason === "";
    let aff = unlocked && this.can_afford(cost);
    if (unlocked && !aff) {
      reason = "cash";
    }
    return {"unlocked": unlocked, "done": done, "current": current, "cost": cost, "affordable": aff,
        "reason": reason, "reason_text": reason === "month" ? this._month_reason("move") : str(dget(PROMO_REASON_TEXT, reason, "")),
        "short": maxf(0.0, cost - this.cash),
        "mult_after": this._fame_for(id), "counters_at_100": this._counters_at_100()};
  }

  // The move popup's data, same shape as renovation_preview().
  move_preview(id) {
    let keeps = MOVE_KEEPS.duplicate();
    const adds = dget(MOVE_ADDS, id, []).duplicate();
    const resets = MOVE_RESETS.duplicate();
    if (this.year_on()) {
      // Stage 5: Pinky stays and the old dhaba keeps earning (module "branch").
      keeps = YEAR_MOVE_KEEPS.duplicate();
      resets[resets.length - 1] = YEAR_MOVE_RESET_LAST;
      adds.push(...YEAR_MOVE_ADDS);
    }
    return {
      "keeps": keeps, "resets": resets,
      "adds": adds, "honest": "",
      "mult_before": this.fame_mult(), "mult_after": this._fame_for(id),
      "cost": float(dget(this.location_def(id), "cost", 0.0)) * this.year_promo_cost("move"),
      "tables_max_after": this.layout_variant() === "family" ? this.table_max() : int(dget(this._sdef(), "tables_max_family", 8)),
      "waiters_max_after": this.layout_variant() === "family" ? this.waiter_max() : int(dget(this._wdef(), "max_family", 4)),
    };
  }

  // C6.3: a one-way move to the next highway. Needs location_state(id).unlocked;
  // `free` skips the cost only. The location's menus overlay the economy,
  // dishes start again (menu_seen 1, no dish floor), the signboard resets,
  // every counter but the chai is unbuilt (_promote_reset), then the save and
  // promoted("move", n).
  move_highway(id, free = false) {
    let ls = this.location_state(id);
    if (!bool(dget(ls, "unlocked", false))) {
      return false;
    }
    let cost = float(ls["cost"]);
    if (!free && !this.spend(cost, "move:" + id)) {
      return false;
    }
    // Dhaba growth step 3: the new dhaba down the highway takes
    // growth.builds move.dur_s to build; `free` (debug) is instant.
    let dur = this.build_dur("move");
    if (!free && dur > 0.0) {
      this._start_build_job("move", id, cost, dur);
      return true;
    }
    this._apply_move(id, free ? 0.0 : cost);
    return true;
  }

  _apply_move(id, paid) {
    // W4-FIX-core: done, unclaimed baraat steps are paid at today's rate first.
    this._sys_call("event", "settle", ["promotion"]);
    this._sys_call("branch", "before_move", []);   // Stage 5: what the old dhaba takes now
    let old = this._location;
    if (!this._locations_done.has(old)) {
      this._locations_done.append(old);
    }
    this._location = id;
    this._dish_floor = {};
    if (bool(dget(this._sbdef(), "reset_on_move", true))) {
      this._signboard = 0;
    }
    this._apply_location(id);
    for (const sid of this.station_ids()) {
      this.menu_seen[sid] = 1;
    }
    Analytics.event("location_move", {"to": id, "min_since_tutorial": this.free_play_min()});
    this._promote_reset("move", paid);
  }

  /** Stage 5: counter `sid`'s full dish ids on highway `loc`, in menu order. */
  location_dish_ids(loc, sid) {
    const sd = GameAutoload._dict(GameAutoload._dict(this._base_eco, "stations"), sid);
    const od = GameAutoload._dict(GameAutoload._dict(this.location_def(loc), "stations"), sid);
    const out = [];
    for (const e of GameAutoload._arr("menu" in od ? od : sd, "menu")) {
      if (is_dict(e)) {
        out.push(fmt("%s.%s", sid, str(dget(e, "key", ""))));
      }
    }
    return out;
  }

  // {milestone, sign_en, sign_hi} of the current highway ("" = the default).
  location_signs() {
    let d = this.location_def();
    return {"milestone": str(dget(d, "milestone", "")), "sign_en": str(dget(d, "sign_en", "")), "sign_hi": str(dget(d, "sign_hi", ""))};
  }

  // The palette texture that recolours the world ("" = the usual one).
  palette_override() {
    return str(dget(this.location_def(), "palette", ""));
  }

  // Step 4: a reveal is waiting for the new scene (the tutorial waits for it).
  promo_reveal_pending() {
    return this._promo_reveal !== "";
  }

  // The promotion the new scene should reveal, once ("" = none).
  take_promo_reveal() {
    let k = this._promo_reveal;
    this._promo_reveal = "";
    return k;
  }

  // C6.3: eco = a deep copy of the base economy with location `id`'s station
  // overlay (each listed key of a station replaced wholesale).
  _apply_location(id) {
    if (dempty(this._base_eco)) {
      return;
    }
    let e = ddup(this._base_eco, true);
    let over = GameAutoload._dict(GameAutoload._dict(GameAutoload._dict(this._base_eco, "locations"), id), "stations");
    let sts = GameAutoload._dict(e, "stations");
    for (const sid of dkeys(over)) {
      if (!(is_dict(dget(sts, sid, null))) || !(is_dict(over[sid]))) {
        continue;
      }
      let sd = sts[sid];
      let od = over[sid];
      for (const k of dkeys(od)) {
        let v = od[k];
        sd[k] = is_dict(v) ? ddup(v, true) : (Array.isArray(v) ? v.duplicate(true) : v);
      }
    }
    this.eco = e;
  }

  // The one reset of a promotion (build plan W1-CORE 11): offline pay first;
  // every counter to level 1, 1 cook, no SPEED (a move also unbuilds every
  // counter but the start_built one); 1 cashier, 1 waiter, the family start
  // tables; the bubble, the showcase and the caches; stale task cards
  // refilled; every module's on_promoted(kind); then the save and
  // promoted(kind, count) (main3 reloads the scene: no per-system signal goes
  // into the old one).
  _promote_reset(kind, paid) {
    if (this.pending_offline > 0.0) {
      // W4-FIX-core: no save here (the levels are not reset yet); the one
      // save_game() below writes the pay together with the finished reset.
      this.claim_offline(1.0, false);
    }
    for (const id of this.station_ids()) {
      let s = this._state(id);
      let def = this.station_def(id);
      s["level"] = 1;
      s["employees"] = maxi(1, int(dget(def, "employees_start", 1)));
      s["proc"] = 0;
      if (kind === "move" && !bool(dget(def, "start_built", false))) {
        s["built"] = false;
      }
    }
    this.gallas.clear();
    this.gallas.append(1);
    this.waiters.clear();
    for (let _i = 0, _e = this.waiters_start(); _i < _e; _i++) {
      this.waiters.append(1);
    }
    this.table_sets = clampi(int(dget(this._sdef(), "tables_start_family", this.tables_start())), 1, this.table_max());
    this.hide_ad_bubble();
    this._ad_next_in = float(dget(this._adef(), "first_delay_s", 90.0));
    this._showcase = {};
    this._fan_due = [];
    this._staff_touch();
    this._reset_rate_samples();
    this._reset_seat_stats();
    this._reset_pass_ring();
    this._live_caps = {};
    this._room_reset();
    this._fast_rate_left = 0.0;
    this._staff_alert = {"kind": "", "tab": "", "station": "", "reason": ""};
    this._alert_sym = "";
    this._alert_sym_t = 0.0;
    this._alert_clear_t = 0.0;
    this._alert_grace = {};
    this._line_now = -1;
    this._plates_waiting = -1;
    this._plate_oldest = 0.0;
    this._avg_line = 0.0;
    this._avg_line_set = false;
    this._avg_wait = -1.0;
    this._refresh_promo_tasks();
    for (const o of dvalues(this._systems)) {
      if (o.has_method("on_promoted")) {
        o.call("on_promoted", kind);
      }
    }
    this._promo_reveal = kind;
    let count = kind === "renovation" ? this._renovations : this._locations_done.size();
    let kept = 0;
    for (const id of this.station_ids()) {
      kept += int(dget(this._dish_floor, id, 0));
    }
    if (kind === "renovation") {
      print(fmt("[promo] renovation %d: cost %.2f mult %.2f -> levels 1, waiters %d, gallas %d, tables %d, dishes kept %d, cash left %.2f",
          count, paid, this.fame_mult(), this.waiters.size(), this.gallas.size(), this.table_sets, kept, this.cash));
    } else {
      let firsts = [];
      for (const id of this.station_ids()) {
        let ds = this.dish_ids(id);
        if (!ds.is_empty()) {
          firsts.append(ds[0]);
        }
      }
      print(fmt("[promo] move %d: %s mult %.2f menu %s | cost %.2f, cash left %.2f", count, this._location, this.fame_mult(), firsts.join(","), paid, this.cash));
    }
    this.save_game();
    call_deferred(this.cb('_emit_rate_now'));
    this.promoted.emit(kind, count);
  }

  // After a promotion: absolute cards follow the reset state; an open card
  // that cannot progress now (its counter, waiter or cashier is gone, its dish
  // left the menu) gets the next card. Finished cards stay claimable.
  _refresh_promo_tasks() {
    this._refresh_abs_tasks();
    for (let i = 0, _e = this.tasks.size(); i < _e; i++) {
      let tv = this.tasks[i];
      if (!(is_dict(tv)) || dempty(tv)) {
        this.tasks[i] = this._next_task();
        continue;
      }
      let td = tv;
      if (bool(dget(td, "done", false))) {
        continue;
      }
      let stale = !this._task_ready(td) || this._task_stale(td);
      if (str(dget(td, "kind", "")) === "served_dish") {
        let st = str(dget(td, "station", ""));
        stale = stale || this.dish_index(st, str(dget(td, "dish", ""))) < 0;
      }
      if (stale) {
        this.tasks[i] = this._next_task();
      }
    }
    this._retext_tasks();
    this._tasks_dirty = false;
  }

  // ================================================================ core and feel: module registry (build plan 2.2)
  // Loads every module file that exists (no class_name; extends RefCounted),
  // then calls setup(self) on each.
  _load_systems() {
    this._systems = {};
    this._sys_tickers = [];
    for (const key of dkeys(SYSTEM_PATHS)) {
      let path = str(SYSTEM_PATHS[key]);
      if (!ResourceLoader.exists(path)) {
        continue;
      }
      let scr = load(path);
      if (!(scr instanceof Script) || !scr.can_instantiate()) {
        push_warning(fmt("Game: module %s (%s) did not load", key, path));
        continue;
      }
      let o = scr.new();
      if (!(o instanceof GObject)) {
        continue;
      }
      this._systems[str(key)] = o;
      if (o.has_method("tick")) {
        this._sys_tickers.append(o);
      }
    }
    for (const key of dkeys(this._systems)) {
      let so = this._systems[key];
      if (so.has_method("setup")) {
        so.call("setup", this);
      }
    }
    let names = [];
    for (const key of dkeys(this._systems)) {
      names.append(str(key));
    }
    print(fmt("[game] modules: %s", (!names.is_empty() ? names.join(", ") : "none")));
  }

  // The module object for `key` (null when its file is missing).
  system(key) {
    let o = dget(this._systems, key, null);
    return o instanceof GObject ? o : null;
  }

  // Calls `method` on module `key`; `fallback` when the module or the method
  // is missing.
  _sys_call(key, method, args = [], fallback = null) {
    let o = dget(this._systems, key, null);
    if (o instanceof GObject && o.has_method(method)) {
      return o.callv(method, args);
    }
    return fallback;
  }

  _sys_dict(key, method, args, fallback) {
    let v = this._sys_call(key, method, args, null);
    return is_dict(v) ? v : ddup(fallback, true);
  }

  _sys_arr(key, method, args, fallback) {
    let v = this._sys_call(key, method, args, null);
    return Array.isArray(v) ? v : fallback.duplicate(true);
  }

  _sys_bool(key, method, args, fallback) {
    let v = this._sys_call(key, method, args, null);
    return is_bool(v) ? bool(v) : fallback;
  }

  _sys_float(key, method, args, fallback) {
    let v = this._sys_call(key, method, args, null);
    return (is_num(v) || is_int(v)) ? float(v) : fallback;
  }

  _sys_str(key, method, args, fallback) {
    let v = this._sys_call(key, method, args, null);
    return (is_str(v) || is_str(v)) ? str(v) : fallback;
  }

  // The "sys" save block: every module's save_dict(), plus the loaded blocks
  // of modules missing from this build (kept as they were).
  _sys_save_dict() {
    let out = ddup(this._sys_saved, true);
    for (const key of dkeys(this._systems)) {
      let o = this._systems[key];
      if (!o.has_method("save_dict")) {
        continue;
      }
      let v = o.call("save_dict");
      if (is_dict(v) && !dempty(v)) {
        out[key] = ddup(v, true);
      } else {
        derase(out, key);
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- readout (C2.4-C2.7) -> module "readout"
  bottleneck_state() {
    return this._sys_dict("readout", "bottleneck_state", [], {});
  }

  bottleneck_rows() {
    return this._sys_arr("readout", "bottleneck_rows", [], []);
  }

  bottleneck_fix() {
    return this._sys_dict("readout", "bottleneck_fix", [], {"kind": "none"});
  }

  road_line() {
    return this._sys_dict("readout", "road_line", [], {});
  }

  waiter_need() {
    return this._sys_dict("readout", "waiter_need", [], {});
  }

  station_help(id, kind) {
    return this._sys_dict("readout", "station_help", [id, kind], {"helps": true, "ribbon": ""});
  }

  // ---------------------------------------------------------------- friend visits (docs/visits) -> module "visits"
  // {enabled, can_share, shared, guests, tips_today, tips_max, visited_today,
  // visits_max}; {} (so "enabled" false) when the module is missing.
  visits_state() {
    return this._sys_dict("visits", "state", [], {});
  }

  // The feature exists in this build (a server is configured).
  visits_enabled() {
    return this._sys_bool("visits", "enabled", [], false);
  }

  // "Show my dhaba": the link to share ("" when off or not unlocked yet).
  visit_share_link() {
    return this._sys_str("visits", "share_link", [], "");
  }

  // A link was opened on this phone: the card shows while
  // visit_card()["state"] != "".
  visit_open_link(link) {
    this._sys_call("visits", "open_link", [link]);
  }

  visit_card() {
    return this._sys_dict("visits", "card", [], {"state": ""});
  }

  visit_close_card() {
    this._sys_call("visits", "close_card", []);
  }

  visit_namaste() {
    this._sys_call("visits", "namaste", []);
  }

  // A link that arrived before the UI was up (returned once; "" = none).
  visit_take_pending_link() {
    return this._sys_str("visits", "take_pending_link", [], "");
  }

  visit_set_pending_link(link) {
    this._sys_call("visits", "set_pending_link", [link]);
  }

  // The Sim: may a friend guest walk in now?
  take_friend_guest() {
    return this._sys_bool("visits", "take_guest", [], false);
  }

  // Rani's "a friend sent someone" line is due (once a local day).
  take_friend_announce() {
    return this._sys_bool("visits", "take_announce", [], false);
  }

  // Which line that is: "friend_helped" (the friends made helping taps) or
  // "friend_guest".
  take_friend_announce_id() {
    return this._sys_str("visits", "take_announce_id", [], "friend_guest");
  }

  // Step 3: the helping taps of the visit in progress: {left, max, taps, why, tip}.
  visit_help_state() {
    return this._sys_dict("visits", "help_state", [], {"left": 0, "max": 0, "taps": 0, "why": "", "tip": 0.0});
  }

  // Step 3: one helping tap was made. Returns the visitor's tip for it.
  visit_help_tap() {
    return this._sys_float("visits", "help_tap", [], 0.0);
  }

  // Step 3: dhabas visited before, newest first: [{code, summary, today}].
  visit_neighbours() {
    return this._sys_arr("visits", "neighbour_list", [], []);
  }

  // The Sim: a friend guest paid. Returns the tip (0 = bill only).
  friend_guest_paid() {
    return this._sys_float("visits", "guest_paid", [], 0.0);
  }

  friend_guest_lost() {
    this._sys_call("visits", "guest_lost", []);
  }

  friend_scene_reset() {
    this._sys_call("visits", "scene_reset", []);
  }

  friend_guests_waiting() {
    return int(dget(this.visits_state(), "guests", 0));
  }

  // ---------------------------------------------------------------- visit mode (docs/visits step 2)
  // Walking into a friend's dhaba. Game can hold one dhaba, so the player's
  // own is put away (saved to disk, and kept in memory as _visit_home), the
  // friend's is loaded from their summary through _apply_save(), and
  // visit_changed makes Main3 reload the scene, which builds the world from
  // Game as it does after a promotion. visit_end() puts the player's dhaba
  // back from memory and reloads again.
  // While visiting: save_game() does nothing (the save on disk stays the
  // player's own from the moment the visit began, so a crash or a kill mid-
  // visit loses nothing), spend() refuses, _process runs no ads, builds,
  // funnel, story or offers, Analytics is muted, Iap holds deliveries back,
  // and the visits module neither syncs nor sends friend guests.
  // On the way home the player's dhaba is credited for the time away: the
  // normal offline rule from offline.min_away_s, else the reward rate for up
  // to VISIT_AWAY_CAP_S (it kept trading while its owner dropped in next
  // door); a running build advances by the same time. The visitor's Namaste
  // tip is banked into the player's save the moment it is earned
  // (visit_add_tip), so it is already there.
  // (const VISIT_AWAY_CAP_S: module const + static, see the top of the class.)

  visiting() {
    return this._visiting;
  }

  // {code, summary} of the dhaba being visited ({} at home).
  visit_info() {
    return this._visit_info;
  }

  // The player's own reward rate while visiting (sizes the visitor's tip).
  visit_home_rate() {
    return this._visit_home_rate;
  }

  // The visits module: the visitor's Namaste tip. Game holds the friend's
  // dhaba, so the tip goes straight into the player's own save dictionary
  // (cash and lifetime earnings, with the visits module's state: today's
  // visited dhabas), and that dictionary is written to disk at once. The
  // server has already counted the visit, so a kill after this point must not
  // lose the tip; the disk copy stays the player's own dhaba throughout.
  visit_add_tip(amount) {
    if (!this._visiting || amount <= 0.0 || dempty(this._visit_home)) {
      return;
    }
    this._visit_tip += amount;
    this._visit_home["cash"] = float(dget(this._visit_home, "cash", 0.0)) + amount;
    this._visit_home["lifetime"] = float(dget(this._visit_home, "lifetime", 0.0)) + amount;
    this._visit_bank_module();
    this._write_save(this._visit_home);
  }

  // The visits module's current state into the player's save dictionary (the
  // module lives through the swap, so its block in _visit_home is from the
  // moment the visit began).
  _visit_bank_module() {
    let vo = this.system("visits");
    if (vo == null || !vo.has_method("save_dict")) {
      return;
    }
    let sysd = dget(this._visit_home, "sys", null);
    if (!is_dict(sysd)) {
      sysd = {};
      this._visit_home["sys"] = sysd;
    }
    let block = vo.call("save_dict");
    if (is_dict(block) && !dempty(block)) {
      sysd["visits"] = ddup(block, true);
    }
  }

  visit_tip() {
    return this._visit_tip;
  }

  // What the last visit brought home, for the "back home" toast: {tip, away};
  // {} once UiRoot has taken it. Returned once: the home scene's UiRoot shows
  // it as a toast, because the HUD that was up when the money arrived
  // belonged to the visit scene.
  _visit_return = {};

  take_visit_return() {
    const r = this._visit_return;
    this._visit_return = {};
    return r;
  }

  // Why a visit cannot start now ("" = it can).
  visit_block_reason() {
    if (this._visiting) {
      return "visiting";
    }
    if (!this._loaded || !this.is_tutorial_done()) {
      return "tutorial";
    }
    return "";
  }

  // Walks into the dhaba of the open card (Game.visit_card()). False when
  // there is no card with a dhaba that can be built.
  visit_enter_card() {
    let card = this.visit_card();
    let sv = dget(card, "summary", null);
    if (!is_dict(sv)) {
      return false;
    }
    return this.visit_begin(str(dget(card, "code", "")), sv);
  }

  visit_begin(code, summary) {
    if (this.visit_block_reason() !== "") {
      return false;
    }
    let friend = this._visit_save(summary);
    if (dempty(friend)) {
      return false;
    }
    // Step 3: the visits module marks the visit (today's list, the queue for
    // the server, the neighbours) before the save, so the copy written at the
    // door already holds it.
    this._sys_call("visits", "visit_started", [code, summary]);
    this.save_game();
    let home = ddup(this._save_dict(), true);
    this._visit_home_rate = this.reward_rate_per_min();
    Analytics.event("visit_enter", {"stage": int(dget(summary, "stage", 0)), "reno": int(dget(summary, "reno", 0))});
    Analytics.set_muted(true);
    this._visit_home = home;
    this._visit_info = {"code": code, "summary": ddup(summary, true)};
    this._visit_since = Time.get_unix_time_from_system();
    this._visit_tip = 0.0;
    this._visiting = true;
    this._visit_swapping = true;
    this._reset_state();
    let ok = this._apply_save(friend);
    this._visit_swapping = false;
    if (!ok) {
      this._visit_restore();
      return false;
    }
    print(fmt("[visit] in: %s %s, renovations %d", this.stage_id(), this._location, this._renovations));
    this.visit_changed.emit(true);
    return true;
  }

  visit_end() {
    if (!this._visiting) {
      return;
    }
    let elapsed = maxf(0.0, Time.get_unix_time_from_system() - this._visit_since);
    let tip = this._visit_tip;
    this._visit_restore();
    if (this._visiting) {
      return; // could not restore (see _visit_restore): stay put, save nothing
    }
    this._sys_call("visits", "end_card", []);
    this._sys_call("visits", "visit_left", []);
    if (!dempty(this._build_job)) {
      this._build_job["done"] = float(this._build_job["done"]) + elapsed;
    }
    let away_pay = 0.0;
    if (elapsed >= float(dget(this._odef(), "min_away_s", 600.0))) {
      this._grant_offline(elapsed);
    } else {
      away_pay = snappedf(this.reward_rate_per_min() * minf(elapsed, VISIT_AWAY_CAP_S) / 60.0, 0.01);
      if (away_pay > 0.0) {
        this.add_reward(away_pay, "visit_away");
      }
    }
    // The Namaste tip is in the player's cash already (visit_add_tip banked it
    // into the save dictionary that was just put back).
    if (tip > 0.0) {
      this.reward_added.emit(tip, "visit_tip");
    }
    this._visit_return = {"tip": tip, "away": away_pay};
    Analytics.event("visit_leave", {"seconds": int(elapsed), "tip": tip, "away_pay": away_pay});
    print(fmt("[visit] home after %d s: tip %.2f, away pay %.2f", int(elapsed), tip, away_pay));
    this.save_game();
    this._sys_call("visits", "sync", []);
    this.visit_changed.emit(false);
  }

  // Puts the player's own dhaba back from memory. If that cannot be applied
  // (it always can: it is this build's own save dictionary), the disk copy,
  // written just before the visit, is loaded instead.
  _visit_restore() {
    this._visit_swapping = true;
    this._reset_state();
    let ok = this._apply_save(this._visit_home);
    if (!ok) {
      push_error("Game: the visit could not restore the dhaba from memory; reading the save");
      ok = this.load_game();
    }
    this._visit_swapping = false;
    // Still "visiting" (no saves) if neither worked: the disk copy stays intact.
    this._visiting = !ok;
    if (ok) {
      this._visit_home = {};
      this._visit_info = {};
      this._visit_tip = 0.0;
      this._visit_home_rate = 0.0;
      Analytics.set_muted(false);
    }
    Fmt.set_indian(this.indian_numbers());
    this._retext_tasks();
  }

  // A friend's summary (already checked by the visits module's
  // clean_summary()) as a save dictionary for _apply_save(); {} when it has
  // no counters or a highway this game does not know. Everything personal to
  // the player (sessions, settings, the finished tutorial, HUD notes) comes
  // from the player's own state so that nothing fires as "new".
  _visit_save(s) {
    let loc = str(dget(s, "loc", ""));
    let stv = dget(s, "st", null);
    if (!this._location_known(loc) || !is_dict(stv) || dempty(stv)) {
      return {};
    }
    let stations = {};
    let floors = {};
    for (const k of dkeys(stv)) {
      let a = stv[k];
      if (!Array.isArray(a) || a.size() < 4) {
        continue;
      }
      stations[str(k)] = {"built": true, "level": int(a[0]), "employees": int(a[1]), "proc": int(a[2])};
      floors[str(k)] = int(a[3]);
    }
    if (dempty(stations)) {
      return {};
    }
    let done_locs = [];
    for (const id of this.location_ids()) {
      if (str(id) === loc) {
        break;
      }
      done_locs.append(str(id));
    }
    let gal = dget(s, "gal", []);
    let wai = dget(s, "wai", []);
    return {
      "v": SAVE_VERSION,
      "eco": maxi(int(dget(this.eco, "version", 3)), ECO_NORMALISED),
      "cash": 0.0,
      "sikke": this.sikke,
      "vip": false,
      "remove_ads": this.remove_ads,
      "sessions": this.sessions,
      "hud_reveal": HUD_FULL,
      "tutorial": ddup(this.tutorial, true),
      "notes": this.notes.duplicate(),
      "free_play_s": this.free_play_s,
      "free_play_legacy": this.free_play_legacy,
      "day_phase": this.day_phase,
      "num_format": this.num_format,
      "stations": stations,
      "gallas": Array.isArray(gal) ? gal : [],
      "waiters": Array.isArray(wai) ? wai : [],
      "tables": int(dget(s, "tab", 0)),
      "renovations": int(dget(s, "reno", 0)),
      "stage": int(dget(s, "stage", 0)),
      "location": loc,
      "locations_done": done_locs,
      "dish_floor": floors,
      "signboard": int(dget(s, "board", 0)),
      "ad_auto": false,
      "last_seen": Time.get_unix_time_from_system(),
      "sys": {},
    };
  }

  // ---------------------------------------------------------------- daily special (C6.2) -> module "special"
  special_dish() {
    return this._sys_str("special", "dish", [], "");
  }

  special_mult(dish_id) {
    if (!dhas(this._systems, "special")) {
      return 1.0;
    }
    return this._sys_float("special", "mult", [dish_id], 1.0);
  }

  special_state() {
    return this._sys_dict("special", "state", [], {});
  }

  // The return announcement showed: the module marks it, and the special's
  // counter serves it on its next special.showcase_tickets tickets.
  mark_special_announced() {
    this._sys_call("special", "mark_announced", []);
    let dish = this.special_dish();
    if (dish !== "") {
      this.start_showcase(dish.get_slice(".", 0), dish, int(dget(GameAutoload._dict(this.eco, "special"), "showcase_tickets", 8)));
    }
  }

  // Debug (--special=<dish>): only an unlocked dish of a built counter.
  debug_set_special(dish_id) {
    if (!OS.is_debug_build()) {
      return false;
    }
    let sid = dish_id.get_slice(".", 0);
    if (!dish_id.contains(".") || !this.is_built(sid) || this.dish_index(sid, dish_id) < 0 || !this.dish_unlocked(sid, dish_id)) {
      print(fmt("[special] debug dish %s not on the menu: ignored", dish_id));
      return false;
    }
    return this._sys_bool("special", "debug_set", [dish_id], false);
  }

  // ---------------------------------------------------------------- chowkidar: the away limit (8 Dec) -> module "watch"
  // {level, max, hours, next_hours, cost, unlocked, maxed}; max 0 when the
  // module or its economy lists are missing (the BUILD row hides).
  watch_state() {
    return this._sys_dict("watch", "state", [], {"level": 0, "max": 0, "hours": float(dget(this._odef(), "cap_hours", 2.0)),
        "next_hours": 0.0, "cost": 0.0, "unlocked": false, "maxed": true});
  }

  buy_watch() {
    return this._sys_bool("watch", "buy", [], false);
  }

  // ---------------------------------------------------------------- daily gift (8 Dec) -> module "gift"
  gift_ready() {
    return this._sys_bool("gift", "ready", [], false);
  }

  // {ready, day, days, claimed_today, total, rewards}.
  gift_state() {
    return this._sys_dict("gift", "state", [], {});
  }

  // Pays today's gift (0 when none is ready).
  claim_gift() {
    return this._sys_float("gift", "claim", [], 0.0);
  }

  // ---------------------------------------------------------------- the year (Stage 1, 17 Dec) -> module "year"
  // The 12-month year runs for this save (docs/year-one/build-plan.md).
  year_on() {
    return this._sys_bool("year", "active", [], false);
  }

  // The month (1-based; 0 = the year is off).
  year_month() {
    return int(this._sys_float("year", "month_now", [], 0.0));
  }

  // {on, month, months, id, name, festival, festival_title, goals, met,
  // total, done, play_s, next, past_data}; {"on": false} when off.
  year_state() {
    return this._sys_dict("year", "state", [], {"on": false});
  }

  // The month's cap on `key` (tables_max, waiters_max, gallas_max, sign_max,
  // watch_max, grow, level_cap) while the year runs, else `fallback`.
  year_cap(key, fallback) {
    return int(this._sys_float("year", "cap", [key, fallback], float(fallback)));
  }

  // Year one: `fallback` capped by the month's `key`, never below `have`
  // (what is already owned); just `fallback` while the year is off.
  _ycap(key, fallback, have) {
    if (!this.year_on()) {
      return fallback;
    }
    return maxi(have, this.year_cap(key, fallback));
  }

  // The first later month (name) whose cap on `key` reaches `need` ("" = none).
  year_opens(key, need) {
    return this._sys_str("year", "opens_cap", [key, need], "");
  }

  // The month's festival event id ("" = none, or the year is off).
  year_festival() {
    return this._sys_str("year", "festival", [], "");
  }

  year_festival_open() {
    return this._sys_bool("year", "festival_open", [], false);
  }

  // Pays the month's pay goal `id` (the Baisakhi bonus).
  year_pay(id) {
    return this._sys_bool("year", "pay", [id], false);
  }

  // Rani's hisaab card: {month, id, name, next, play_s, earned, sales,
  // guests, line, goals}.
  year_hisaab() {
    return this._sys_dict("year", "hisaab", [], {});
  }

  // Closes a done month and opens the next ({} when not done).
  year_close_month() {
    return this._sys_dict("year", "close_month", [], {});
  }

  // The current month's data ({} when the year is off or past the data).
  year_month_data() {
    return this._sys_dict("year", "md", [], {});
  }

  // Year one, Stage 3: x on a promotion's price in a year game (economy
  // year.promo_cost; 1.0 while the year is off).
  year_promo_cost(kind) {
    if (!this.year_on()) {
      return 1.0;
    }
    const y = GameAutoload._dict(this.eco, "year");
    return maxf(0.01, float(dget(GameAutoload._dict(y, "promo_cost"), kind, 1.0)));
  }

  // Year one, Stage 3: recipe stars run (from September).
  year_stars_on() {
    return this._sys_bool("year", "stars_on", [], false);
  }

  // Year one, Stage 3: the month's festival look {look, bulbs} ({} = none).
  event_look() {
    return this._sys_dict("event", "look", [], {});
  }

  // ---------------------------------------------------------------- recipe stars (Stage 3, 17 Dec) -> module "stars"
  // A dish's stars (0 while stars are off).
  dish_stars(full_id) {
    return int(this._sys_float("stars", "stars_of", [full_id], 0.0));
  }

  // {stars, have, need, next_at} for one dish: serves toward the next star.
  dish_star_state(full_id) {
    return this._sys_dict("stars", "dish_state", [full_id], {});
  }

  // Every star earned so far.
  stars_total() {
    return int(this._sys_float("stars", "total", [], 0.0));
  }

  // The salaam's star: fills the next star of the least-starred dish; returns its name ("" = none).
  stars_gift() {
    return this._sys_str("stars", "gift", [], "");
  }

  // ---------------------------------------------------------------- staff careers (Stage 2, 17 Dec) -> module "staff"
  // Careers run (the year runs).
  staff_on() {
    return this._sys_bool("staff", "careers_on", [], false);
  }

  // The workers on the floor: [{key, name, role, station, hearts, loy, leave,
  // partner, level}].
  staff_team() {
    return this._sys_arr("staff", "team", [], []);
  }

  // The staff moment waiting for an answer ({} = none).
  staff_moment() {
    return this._sys_dict("staff", "moment_state", [], {});
  }

  // The month's festival bonus, undecided ({} = none or decided).
  staff_bonus_state() {
    return this._sys_dict("staff", "bonus_state", [], {});
  }

  staff_bonus_decided() {
    return this._sys_bool("staff", "bonus_decided", [], false);
  }

  // Answers the moment (kind "bonus": the festival bonus) with option `opt`.
  staff_answer(kind, opt) {
    return this._sys_bool("staff", "answer", [kind, opt], false);
  }

  // The salaam's day-7 staff gift.
  staff_gift(amount) {
    this._sys_call("staff", "gift", [amount]);
  }

  // Year one, Stage 3: the month's story_stay worker was kept (true when the
  // month has none).
  staff_partners() {
    return int(this._sys_float("staff", "partners", [], 0.0));
  }

  // ---------------------------------------------------------------- the highway hotel (Stage 4, 22 Dec) -> module "hotel"
  // The hotel can be seen this month (open or not).
  hotel_available() {
    return this._sys_bool("hotel", "available", [], false);
  }

  hotel_open() {
    return this._sys_bool("hotel", "is_open", [], false);
  }

  hotel_rooms() {
    return int(this._sys_float("hotel", "room_count", [], 0.0));
  }

  hotel_state() {
    return this._sys_dict("hotel", "state", [], {});
  }

  hotel_buy_open() {
    return this._sys_bool("hotel", "open_hotel", [], false);
  }

  hotel_buy_room() {
    return this._sys_bool("hotel", "buy_room", [], false);
  }

  hotel_buy_level(i) {
    return this._sys_bool("hotel", "buy_level", [i], false);
  }

  // ---------------------------------------------------------------- Izzat (Stage 4, 22 Dec) -> module "izzat"
  izzat_state() {
    return this._sys_dict("izzat", "state", [], {"on": false});
  }

  izzat_buy(id) {
    return this._sys_bool("izzat", "buy", [id], false);
  }

  // Year one, Stage 4: the hotel may be opened this month.
  year_hotel_ok() {
    return this._sys_bool("year", "hotel_ok", [], false);
  }

  // Year one, Stage 4: some month so far had `flag` true ("stars", "izzat").
  year_flag_on(flag) {
    return this._sys_bool("year", "flag_on", [flag], false);
  }

  // Year one, Stage 4: the month's price dial alone (1.0 while the year is off).
  year_dial() {
    return this._sys_float("year", "cost_mult", [], 1.0);
  }

  // ---------------------------------------------------------------- the old dhaba (Stage 5, 23 Dec) -> module "branch"
  branch_on() {
    return this._sys_bool("branch", "is_on", [], false);
  }

  // {on, manager, share, per_min, galla, paid, since}.
  branch_state() {
    return this._sys_dict("branch", "state", [], {"on": false});
  }

  // Stage 5: the hotel's pay a minute (0 while it is closed).
  hotel_per_min() {
    return this._sys_float("hotel", "per_min", [], 0.0);
  }

  // ---------------------------------------------------------------- the end of the year (Stage 5, 23 Dec) -> module "year"
  // Every month is closed: play goes on with no goals.
  year_over() {
    return this._sys_bool("year", "over", [], false);
  }

  // The closing scene (Holi) waits to play (FatherVisits).
  year_scene_due() {
    return this._sys_bool("year", "scene_due", [], false);
  }

  year_scene_done() {
    this._sys_call("year", "scene_done", []);
  }

  // The year review waits to open by itself (MunshiNotes), once.
  year_review_due() {
    return this._sys_bool("year", "review_due", [], false);
  }

  year_review_seen() {
    this._sys_call("year", "review_seen", []);
  }

  // {months, play_s, earned, sales, guests, partners, stars}.
  year_review() {
    return this._sys_dict("year", "review", [], {});
  }

  // The month a hotel can be opened in, when it is not this one ("" = none).
  year_hotel_opens() {
    return this._sys_str("year", "hotel_opens", [], "");
  }

  staff_kept() {
    return this._sys_bool("staff", "kept", [], true);
  }

  // Rani's shift report on WELCOME BACK ("" without the year).
  shift_report(amount) {
    if (!this.staff_on()) {
      return "";
    }
    let bill = 0.0;
    for (const id of this.station_ids()) {
      if (this.is_built(id)) {
        bill += this.price_mean(id) * this.order_share(id);
      }
    }
    bill *= this.income_mult();
    const served = int(Math.round(amount / maxf(0.01, bill)));
    const parts = [];
    parts.push(this.tr("Rani's report: about {n} travellers served.").replaceAll("{n}", Fmt.count(served)));
    const m = this.staff_moment();
    if (!dempty(m)) {
      if (str(dget(m, "kind", "")) === "payday") {
        parts.push(this.tr("It's payday."));
      } else if (str(dget(m, "name", "")) !== "") {
        parts.push(this.tr("{name} wants a word.").replaceAll("{name}", str(m["name"])));
      }
    }
    if (this.phone_unread() > 0) {
      parts.push(this.tr("Simran wrote."));
    }
    return parts.join(" ");
  }

  // Debug (--year-goals=done) and tests.
  debug_year_finish() {
    if (OS.is_debug_build()) {
      this._sys_call("year", "debug_finish", []);
    }
  }

  debug_year_start(m) {
    if (OS.is_debug_build()) {
      this._sys_call("year", "debug_start", [m]);
    }
  }

  // ---------------------------------------------------------------- weekend baraat (C6.4) -> module "event"
  event_active() {
    return this._sys_bool("event", "active", [], false);
  }

  event_state() {
    return this._sys_dict("event", "state", [], {});
  }

  event_guest_served() {
    this._sys_call("event", "guest_served", []);
  }

  claim_event_step(i) {
    return this._sys_float("event", "claim_step", [i], 0.0);
  }

  shaadi_gate_owned() {
    return this._sys_bool("event", "gate_owned", [], false);
  }

  // Year one: the open event still wants guests (its last step is not done).
  event_wants_guests() {
    return this._sys_bool("event", "wants_guests", [], true);
  }

  // Year one: the open event's bus keys {bus_interval_s, riders, min_room,
  // first_s, bus, guests} ({} without the module).
  event_bus_cfg() {
    return this._sys_dict("event", "bus_cfg", [], {});
  }

  // W4-FIX-core: the baraat cash paid without a CLAIM (window close, a
  // promotion) since the last call, then 0. The HUD shows it in a toast.
  take_event_auto_paid() {
    return this._sys_float("event", "take_auto_paid", [], 0.0);
  }

  // Debug (--event=on|off|auto).
  debug_event(mode) {
    if (OS.is_debug_build()) {
      this._sys_call("event", "debug_on", [mode]);
    }
  }

  // Debug (--event-guests=N).
  debug_event_served(n) {
    if (OS.is_debug_build()) {
      this._sys_call("event", "debug_served", [n]);
    }
  }

  // ---------------------------------------------------------------- delegation (C6.5) -> module "delegation"
  delegation_state(key = "munshi_claims") {
    return this._sys_dict("delegation", "state", [key], {});
  }

  delegate_on(key) {
    return this._sys_bool("delegation", "is_on", [key], false);
  }

  delegate_set(key, on) {
    this._sys_call("delegation", "set_on", [key, on]);
  }

  // ---------------------------------------------------------------- story (4 Nov) -> module "story"
  // Simran's messages so far, oldest first: [{id, text, unix, read}].
  phone_inbox() {
    return this._sys_arr("story", "inbox", [], []);
  }

  phone_unread() {
    return int(this._sys_call("story", "unread", [], 0));
  }

  // The PHONE popup opened: every message so far is read.
  phone_read_all() {
    this._sys_call("story", "read_all", []);
  }

  // Simran's message `id` has arrived (module "story").
  phone_has(id) {
    return bool(this._sys_call("story", "has", [id], false));
  }

  // The father's visits so far (0..3).
  story_visits() {
    return int(this._sys_call("story", "visits", [], 0));
  }

  story_visit_done(n) {
    this._sys_call("story", "visit_done", [n]);
  }

  // Visit n's moment passed (FatherVisits): counted without its payoff.
  story_skip_visit(n) {
    this._sys_call("story", "skip_visit", [n]);
  }

  // Debug (--phone=<id>): a message now.
  debug_phone(id) {
    return OS.is_debug_build() && bool(this._sys_call("story", "debug_send", [id], false));
  }

  // ---------------------------------------------------------------- offers (C7.2, C7.4) -> module "offers"
  // A rewarded ad is about to show: what it pays if the app dies under it.
  set_ad_pending(placement, amount) {
    this._sys_call("offers", "set_pending", [placement, amount]);
  }

  clear_ad_pending() {
    this._sys_call("offers", "clear_pending", []);
  }

  ad_pending() {
    return this._sys_dict("offers", "pending", [], {});
  }

  // Iap._grant calls this first for every product (restores and old buyers too).
  note_purchase(product_id) {
    this._sys_call("offers", "note_purchase", [product_id]);
  }

  // Any purchase ever (VIP, Remove Ads, the starter pack).
  has_any_purchase() {
    if (dhas(this._systems, "offers")) {
      return this._sys_bool("offers", "has_any", [], this.vip || this.remove_ads);
    }
    return this.vip || this.remove_ads;
  }

  // The starter pack's cash (reference units; frozen when first shown).
  starter_amount() {
    return this._sys_float("offers", "starter_amount", [], float(dget(GameAutoload._dict(GameAutoload._dict(this.eco, "offers"), "starter"), "amount", 1500.0)));
  }

  // Marks the starter grant pending (paid once, after the tutorial); 0 when
  // it was granted before.
  grant_starter() {
    return this._sys_float("offers", "grant_starter", [], 0.0);
  }

  // The bubble's offer: "free" | "starter" | "vip" (without the module: "vip"
  // by the 0.3.7 rule, else "free").
  offer_variant() {
    let fb = this._vip_offer_rule() ? "vip" : "free";
    if (!dhas(this._systems, "offers")) {
      return fb;
    }
    return this._sys_str("offers", "variant", [], fb);
  }

  mark_offer_shown(variant) {
    if (variant === "vip") {
      this._vip_offer_shown = true;
    }
    this._sys_call("offers", "mark_shown", [variant]);
  }

  // C7.2 / C7.4: the owed rewarded-ad pay once per launch on the first frame
  // the game UI exists; the pending starter pack once the tutorial is done
  // and nothing is open (polled every second).
  _pay_owed(delta) {
    if (!dhas(this._systems, "offers")) {
      return;
    }
    let ui = this._ui_node();
    if (ui == null) {
      return;
    }
    if (!this._owed_checked) {
      this._owed_checked = true;
      this._sys_call("offers", "pay_pending", []);
    }
    if (!this.is_tutorial_done()) {
      return;
    }
    this._starter_poll_t -= delta;
    if (this._starter_poll_t > 0.0) {
      return;
    }
    this._starter_poll_t = 1.0;
    if (ui.has_method("is_any_open") && bool(ui.call("is_any_open"))) {
      return;
    }
    this._sys_call("offers", "pay_starter_pending", []);
  }

  // Refs.ui when it is in the tree and ready (null otherwise).
  _ui_node() {
    let refs = this.get_node_or_null("/root/Refs");
    if (refs == null) {
      return null;
    }
    let u = refs.get("ui");
    if (is_instance_valid(u) && u instanceof Node && u.is_inside_tree() && u.is_node_ready()) {
      return u;
    }
    return null;
  }

  // ================================================================ core and feel: time and debug
  // Unix time for the special and the event. Debug --date=YYYY-MM-DD pins the
  // day: local noon of that date plus the real seconds since the launch.
  now_unix() {
    if (this._date_pin >= 0) {
      return this._date_pin + int(float(Time.get_ticks_msec() - this._date_pin_ticks) / 1000.0);
    }
    return int(this.clock_now());
  }

  // Stage 2 clock guard: the real time, never earlier than max_seen.
  clock_now() {
    const real = Time.get_unix_time_from_system();
    if (real > this.max_seen) {
      this.max_seen = real;
    }
    return this.max_seen;
  }

  // Debug builds: --date=YYYY-MM-DD and --away=SEC (build plan 2.7).
  _parse_debug_args() {
    this._date_pin = -1;
    this._debug_away = -1.0;
    if (!OS.is_debug_build()) {
      return;
    }
    for (const a of OS.get_cmdline_user_args()) {
      if (a.begins_with("--date=")) {
        let ds = a.substr(7);
        let p = ds.split("-");
        if (p.size() === 3 && p[0].is_valid_int() && p[1].is_valid_int() && p[2].is_valid_int()) {
          let dt = {"year": int(p[0]), "month": int(p[1]), "day": int(p[2]), "hour": 12, "minute": 0, "second": 0};
          let bias_min = int(dget(Time.get_time_zone_from_system(), "bias", 0));
          this._date_pin = int(Time.get_unix_time_from_datetime_dict(dt) - bias_min * 60);
          this._date_pin_ticks = Time.get_ticks_msec();
          print(fmt("[game] date pinned %s", ds));
        } else {
          print(fmt("[game] --date=%s ignored (want YYYY-MM-DD)", ds));
        }
      } else if (a.begins_with("--build-dur=")) {
        if (a.substr(12).is_valid_float()) {
          this._debug_build_dur = maxf(0.0, a.substr(12).to_float());
        }
      } else if (a === "--grow") {
        this._debug_grow = true;
      } else if (a.begins_with("--stage=")) {
        this._debug_stage = STAGE_IDS.gfind(a.substr(8));
        if (this._debug_stage < 0) {
          print(fmt("[growth] --stage=%s ignored (want cart, shack or dhaba)", a.substr(8)));
        }
      } else if (a.begins_with("--away=")) {
        let s = a.substr(7);
        if (s.is_valid_float()) {
          this._debug_away = maxf(0.0, s.to_float());
        }
      }
    }
  }

  // Debug (--reno-ready): every counter built and at the level of its last
  // dish (L100), cash untouched; the menus open silently (no NEW pops).
  debug_reno_ready() {
    if (!OS.is_debug_build()) {
      return;
    }
    let built_now = [];
    for (const id of this.station_ids()) {
      let s = this._state(id);
      if (!bool(dget(s, "built", false))) {
        built_now.append(id);
      }
      s["built"] = true;
      s["level"] = clampi(maxi(int(dget(s, "level", 1)), this._last_dish_level(id)), 1, int(dget(this.station_def(id), "max_level", 300)));
    }
    if (this.is_tutorial_done()) {
      this._init_menu_seen();
    }
    this._staff_touch();
    this._refresh_abs_tasks();
    this._check_tasks();
    this._check_reveals();
    for (const id of built_now) {
      this.building_built.emit(id);
    }
    for (const id of this.station_ids()) {
      this.station_changed.emit(id);
    }
    this.rate_changed.emit(this.rate_per_min());
    this.request_save();
  }

  // Debug (--signboard=N): the level outright (clamped), no cost.
  debug_set_signboard(n) {
    if (!OS.is_debug_build()) {
      return;
    }
    this._signboard = clampi(n, 0, this.signboard_max());
    this._staff_touch();
    this._start_fast_rate();
    this.signboard_changed.emit(this._signboard);
    this.rate_changed.emit(this.rate_per_min());
    this.request_save();
  }

  // Debug (--claims=N): task claims so far (the delegation unlocks at 20).
  debug_set_claims(n) {
    if (!OS.is_debug_build()) {
      return;
    }
    this.claims_total = maxi(0, n);
    this._check_reveals();
    this.tasks_changed.emit();
    this.request_save();
  }

  // Debug (--sessions=N): the launch count (the offers read it).
  debug_set_sessions(n) {
    if (!OS.is_debug_build()) {
      return;
    }
    this.sessions = maxi(0, n);
    this.request_save();
  }

  // Debug (--buy=waiter_lvl<N>): every waiter to `level` (clamped), no cost;
  // waiter_tray_changed for each waiter whose tray changed.
  debug_set_waiter_levels(level) {
    if (!OS.is_debug_build()) {
      return;
    }
    let lv = clampi(level, 1, this.waiter_max_level());
    for (let i = 0, _e = this.waiters.size(); i < _e; i++) {
      let was = this.waiter_tray_orders(i);
      this.waiters[i] = lv;
      let now = this.waiter_tray_orders(i);
      this.waiter_upgraded.emit(i);
      if (now !== was) {
        this.waiter_tray_changed.emit(i, now);
      }
    }
    this._refresh_abs_tasks();
    this._check_tasks();
    this.waiter_changed.emit();
    this.rate_changed.emit(this.rate_per_min());
    this.request_save();
  }

  // ================================================================ save / load
  request_save() {
    if (this._save_soon <= 0.0) {
      this._save_soon = SAVE_DEBOUNCE;
    }
  }

  // True when this process must never write or delete the player's save: a
  // headless run (no display: a probe script started with -s, a measurement
  // or capture run) on the real user dir, i.e. without
  // config/use_custom_user_dir. QA round 1 (2026-10-20): a headless art probe
  // on the project migrated the player's real save3.json. Scratch copies set
  // a custom user dir and save as usual; the game on a phone or in a window
  // is never headless.
  static save_locked() {
    return DisplayServer.get_name() === "headless"
        && !bool(ProjectSettings.get_setting("application/config/use_custom_user_dir", false));
  }

  save_game() {
    // Visit mode (docs/visits step 2): Game holds a FRIEND's dhaba. Nothing
    // may reach the player's save until visit_end() has put theirs back.
    if (!this._loaded || GameAutoload.save_locked() || this._visiting) {
      this._save_soon = -1.0;
      this._autosave_t = 0.0;
      return;
    }
    this._save_soon = -1.0;
    this._autosave_t = 0.0;
    this._write_save(this._save_dict());
  }

  // Writes a save dictionary to SAVE_PATH: a temp file, read back and checked,
  // then the current save is copied to SAVE_BACKUP_PATH and the temp file
  // renamed over it. A write that did not complete (storage full) leaves the
  // save and the backup as they were (audit 4 Dec 2026, A1).
  _write_save(data) {
    if (!this._loaded || GameAutoload.save_locked()) {
      return;
    }
    let text = JSON_.stringify(data);
    let tmp = SAVE_PATH + ".tmp";
    let f = FileAccess.open(tmp, FileAccess.WRITE);
    if (f == null) {
      push_warning(fmt("Game: save failed (%s)", FileAccess.get_open_error()));
      return;
    }
    let wrote = f.store_string(text);
    f.close();
    if (!wrote || FileAccess.get_file_as_string(tmp) !== text) {
      push_warning("Game: save failed (the write did not complete), the last save is kept");
      DirAccess.remove_absolute(ProjectSettings.globalize_path(tmp));
      return;
    }
    // Only a save that reads back becomes the backup (one damaged while the game
    // ran must not replace a good backup).
    let cur = FileAccess.file_exists(SAVE_PATH) ? GameAutoload._load_json(SAVE_PATH) : null;
    if (is_dict(cur) && !dempty(cur)) {
      DirAccess.copy_absolute(ProjectSettings.globalize_path(SAVE_PATH),
        ProjectSettings.globalize_path(SAVE_BACKUP_PATH));
    }
    if (DirAccess.rename_absolute(tmp, SAVE_PATH) !== OK) {
      let f2 = FileAccess.open(SAVE_PATH, FileAccess.WRITE);
      if (f2 != null) {
        f2.store_string(text);
        f2.close();
      }
    }
  }

  // The whole state as a save dictionary (what save_game() writes). Split out
  // on 29 Nov 2026: visit mode keeps the player's own dhaba in memory as this.
  _save_dict() {
    let st_out = {};
    for (const k of dkeys(this._st)) {
      st_out[k] = ddup(this._st[k]);
    }
    let used = dkeys(this._task_used);
    let data = {
      "v": SAVE_VERSION,
      "cash": this.cash,
      "sikke": this.sikke,
      "vip": this.vip,
      "remove_ads": this.remove_ads,
      "sessions": this.sessions,
      "hud_reveal": this.hud_reveal,
      "tutorial": this.tutorial,
      "stations": st_out,
      "gallas": this.gallas,
      "waiters": this.waiters,
      "tables": this.table_sets,
      "seated_total": this.seated_total,
      "lost_total": this.lost_total,
      "tasks": this.tasks,
      "task_used": used,
      "task_gen": this._task_gen,
      "chest_claims": this._chest_claims,
      "claims_total": this.claims_total,
      "lifetime": this.lifetime_earned,
      "sales_total": this.sales_total,
      "served_total": this.served_total,
      "ad_auto": this.ad_bubbles_auto,
      "ad_next_in": this._ad_next_in,
      "pending_offline": this.pending_offline,
      "offline_seconds": this.offline_seconds,
      "notes": this.notes,
      "free_play_s": this.free_play_s,
      "free_play_legacy": this.free_play_legacy,
      "day_phase": this.day_phase,
      "menu_seen": this.menu_seen,
      "dish_counts": this.dish_counts,
      "num_format": this.num_format,
      "counters": this.counters,
      "last_seen": Time.get_unix_time_from_system(),
      "max_seen": this.clock_now(),
      "eco": int(dget(this.eco, "version", 3)),
      // Core and feel (build plan 2.5): optional keys, defaults on load.
      "renovations": this._renovations,
      "stage": this._stage,
      "build_job": ddup(this._build_job),
      "location": this._location,
      "locations_done": this._locations_done.duplicate(),
      "dish_floor": ddup(this._dish_floor),
      "signboard": this._signboard,
      "passed_total": this.passed_total,
      "sys": this._sys_save_dict(),
    };
    return data;
  }

  // Test builds: deletes the save once per TEST_RESET_SETTING tag (see the
  // constant). True when it did.
  _test_reset() {
    if (!OS.is_debug_build() || GameAutoload.save_locked()) {
      return false;
    }
    let tag = str(ProjectSettings.get_setting(TEST_RESET_SETTING, "")).strip_edges();
    if (tag === "") {
      return false;
    }
    let marker = fmt("user://test_reset_%s", tag.validate_filename());
    if (FileAccess.file_exists(marker)) {
      return false;
    }
    let mf = FileAccess.open(marker, FileAccess.WRITE);
    if (mf != null) {
      mf.store_string(str(Time.get_unix_time_from_system()));
      mf.close();
    }
    this._remove_user_file(SAVE_BACKUP_PATH);
    if (!FileAccess.file_exists(SAVE_PATH)) {
      return false;
    }
    DirAccess.remove_absolute(ProjectSettings.globalize_path(SAVE_PATH));
    print(fmt("[game] test build %s: the old save was deleted, starting fresh", tag));
    return true;
  }

  // Restores user://save3.json over the fresh state. Returns true if a save loaded.
  // Audit 4 Dec 2026 (A2): a save that is there but cannot be used (damaged, or
  // another save version) is moved to SAVE_BROKEN_PATH, never overwritten, and
  // the backup is tried instead. No save at all is a fresh game, as before (the
  // backup is not used then: tools delete save3.json to start fresh).
  load_game() {
    if (this._test_reset()) {
      return false;
    }
    if (!FileAccess.file_exists(SAVE_PATH)) {
      return false;
    }
    if (this._load_save_file(SAVE_PATH)) {
      return true;
    }
    let backup_ok = FileAccess.file_exists(SAVE_BACKUP_PATH) && this._load_save_file(SAVE_BACKUP_PATH);
    if (!GameAutoload.save_locked()) {
      this._remove_user_file(SAVE_BROKEN_PATH);
      DirAccess.rename_absolute(ProjectSettings.globalize_path(SAVE_PATH),
        ProjectSettings.globalize_path(SAVE_BROKEN_PATH));
    }
    if (backup_ok) {
      push_warning(fmt("Game: save unreadable, the backup was loaded (the old file is kept as %s)", SAVE_BROKEN_PATH));
    } else {
      push_warning(fmt("Game: save unreadable and no usable backup, starting fresh (the old file is kept as %s)", SAVE_BROKEN_PATH));
    }
    Analytics.event("save_unreadable", {"backup": backup_ok});
    return backup_ok;
  }

  // One save file through _apply_save(); false (state untouched) when it cannot
  // be read or is another save version.
  _load_save_file(path) {
    let parsed = GameAutoload._load_json(path);
    if (!(is_dict(parsed)) || dempty(parsed)) {
      return false;
    }
    return this._apply_save(parsed);
  }

  _remove_user_file(path) {
    if (FileAccess.file_exists(path) && !GameAutoload.save_locked()) {
      DirAccess.remove_absolute(ProjectSettings.globalize_path(path));
    }
  }

  // Applies a save dictionary over the fresh state (after _reset_state()).
  // Split from load_game() on 29 Nov 2026 so that a friend's dhaba can be
  // loaded through the very same clamps (visit mode, docs/visits step 2):
  // nothing in here reads or writes a file. Returns false (state untouched)
  // for an unknown save version.
  _apply_save(d) {
    if (int(dget(d, "v", 0)) !== SAVE_VERSION) {
      push_warning(fmt("Game: unknown save version %s, starting fresh", str(dget(d, "v", 0))));
      return false;
    }
    // Core and feel (build plan 2.5): the location first (its economy overlay
    // changes the menus), then the promotion state that raises the caps,
    // before the station, galla, waiter and table clamps below.
    let defaulted = [];
    for (const nk of ["renovations", "stage", "location", "locations_done", "dish_floor", "signboard", "passed_total", "sys"]) {
      if (!dhas(d, nk)) {
        defaulted.append(nk);
      }
    }
    let loc = str(dget(d, "location", LOCATION_HOME));
    if (!this._location_known(loc)) {
      loc = LOCATION_HOME;
    }
    this._location = loc;
    this._apply_location(this._location);
    this._locations_done = [];
    let ldv = dget(d, "locations_done", []);
    if (Array.isArray(ldv)) {
      for (const v of ldv) {
        if (this._location_known(str(v)) && !this._locations_done.has(str(v)) && str(v) !== this._location) {
          this._locations_done.append(str(v));
        }
      }
    }
    this._renovations = maxi(0, int(dget(d, "renovations", 0)));
    this._stage = clampi(int(dget(d, "stage", STAGE_DHABA)), 0, STAGE_DHABA);
    if (this._renovations > 0 || !this._locations_done.is_empty()) {
      this._stage = STAGE_DHABA;
    }
    this._build_job = {};
    let bj_refund = 0.0;
    let bjv = dget(d, "build_job", {});
    if (is_dict(bjv) && BUILD_KINDS.has(str(dget(bjv, "kind", "")))) {
      let bj = bjv;
      this._build_job = {"kind": str(bj["kind"]), "target": str(dget(bj, "target", "")), "done": maxf(0.0, float(dget(bj, "done", 0.0))),
          "dur": maxf(0.0, float(dget(bj, "dur", 0.0))), "paid": maxf(0.0, float(dget(bj, "paid", 0.0))),
          "spent": maxf(0.0, float(dget(bj, "spent", 0.0)))};
      if ((this._build_job["kind"] === "shack" && this._stage !== 0) || (this._build_job["kind"] === "dhaba" && this._stage !== 1)) {
        // Audit fix: a stale stage build is dropped and its price paid back
        // (credited after the cash loads below).
        bj_refund = float(this._build_job["paid"]);
        print(fmt("[build] saved %s build does not fit stage %d: dropped, %.2f paid back", this._build_job["kind"], this._stage, bj_refund));
        this._build_job = {};
      }
    }
    this._dish_floor = {};
    let dfv = dget(d, "dish_floor", {});
    if (is_dict(dfv)) {
      for (const k of dkeys(dfv)) {
        if (!dempty(this.station_def(str(k)))) {
          this._dish_floor[str(k)] = maxi(0, int(dfv[k]));
        }
      }
    }
    this.passed_total = maxi(0, int(dget(d, "passed_total", 0)));
    this.cash = maxf(0.0, float(dget(d, "cash", this.cash))) + bj_refund;
    this.sikke = int(dget(d, "sikke", this.sikke));
    this.vip = bool(dget(d, "vip", false));
    this.remove_ads = bool(dget(d, "remove_ads", false));
    this.sessions = int(dget(d, "sessions", 0));
    let tu = dget(d, "tutorial", {});
    if (is_dict(tu)) {
      this.tutorial = tu;
    }
    // C5.3: clamped to this layout's levels (the tutorial is loaded: the
    // family max needs renovations, read above).
    this._signboard = clampi(int(dget(d, "signboard", 0)), 0, this.signboard_max());
    this.lifetime_earned = float(dget(d, "lifetime", 0.0));
    this.sales_total = int(dget(d, "sales_total", 0));
    this.served_total = int(dget(d, "served_total", 0));
    this.claims_total = int(dget(d, "claims_total", 0));
    this._chest_claims = int(dget(d, "chest_claims", 0));
    this._task_gen = int(dget(d, "task_gen", 0));
    this.ad_bubbles_auto = bool(dget(d, "ad_auto", false));
    this._ad_next_in = float(dget(d, "ad_next_in", 0.0));
    this.pending_offline = float(dget(d, "pending_offline", 0.0));
    this.offline_seconds = float(dget(d, "offline_seconds", 0.0));
    // Menu expansion (2026-10-20): optional keys. A save without them is an
    // old one: no notes yet, free-play minutes counted from this load.
    this.notes = [];
    let nv = dget(d, "notes", []);
    if (Array.isArray(nv)) {
      for (const v of nv) {
        if (!this.notes.has(str(v))) {
          this.notes.append(str(v));
        }
      }
    }
    if (dhas(d, "free_play_s")) {
      this.free_play_s = maxf(0.0, float(dget(d, "free_play_s", 0.0)));
      this.free_play_legacy = bool(dget(d, "free_play_legacy", false));
    } else {
      this.free_play_s = 0.0;
      this.free_play_legacy = true;
    }
    // Day / night cycle (2026-10-21): optional; old saves start at bright day.
    this.day_phase = fposmod(float(dget(d, "day_phase", this.day_phase_default())), 1.0);

    let sv = dget(d, "stations", {});
    if (is_dict(sv)) {
      let sd = sv;
      for (const k of dkeys(sd)) {
        let id = str(k);
        if (dempty(this.station_def(id)) || !(is_dict(sd[k]))) {
          continue;
        }
        let src = sd[k];
        let s = this._state(id);
        let sdef = this.station_def(id);
        s["built"] = bool(dget(src, "built", s["built"])) || bool(dget(sdef, "start_built", false));
        s["level"] = clampi(int(dget(src, "level", 1)), 1, int(dget(sdef, "max_level", 300)));
        s["employees"] = clampi(int(dget(src, "employees", 1)), 1, this.station_employees_max(id));
        s["proc"] = clampi(int(dget(src, "proc", 0)), 0, int(dget(sdef, "processing_max", 30)));
      }
      this._migrate_legacy_stations(sd);
    }

    let gv = dget(d, "gallas", []);
    if (Array.isArray(gv) && !gv.is_empty()) {
      this.gallas.clear();
      for (const v of gv) {
        if (this.gallas.size() < this.galla_max()) {
          this.gallas.append(clampi(int(v), 1, this.galla_max_level()));
        }
      }
      if (this.gallas.is_empty()) {
        this.gallas.append(1);
      }
    }

    // Waiters / seating (added 2026-10-19; older v3 saves keep the defaults).
    let wv = dget(d, "waiters", []);
    if (Array.isArray(wv) && !wv.is_empty()) {
      this.waiters.clear();
      for (const v of wv) {
        if (this.waiters.size() < this.waiter_max()) {
          this.waiters.append(clampi(int(v), 1, this.waiter_max_level()));
        }
      }
      while (this.waiters.size() < this.waiters_start()) {
        this.waiters.append(1);
      }
    }
    this.table_sets = clampi(int(dget(d, "tables", this.table_sets)), this._tables_start_now(), this.table_max());
    this.seated_total = int(dget(d, "seated_total", 0));
    this.lost_total = int(dget(d, "lost_total", 0));

    dclear(this._task_used);
    let uv = dget(d, "task_used", []);
    if (Array.isArray(uv)) {
      for (const v of uv) {
        this._task_used[str(dget(LEGACY_TASK_IDS, str(v), str(v)))] = true;
      }
    }
    let tv = dget(d, "tasks", []);
    if (Array.isArray(tv) && tv.size() === this.task_slots()) {
      let loaded = [];
      for (const v of tv) {
        if (is_dict(v)) {
          loaded.append(this._sanitize_task(v));
        } else {
          loaded.append({});
        }
      }
      this.tasks = loaded;
      // Two old slots that remap to one id (bhurji_serve30 + dal_serve30 ->
      // kadai_serve30): the first keeps its progress, later duplicates are
      // replaced once every slot is loaded (the id is in _task_used already).
      let seen_ids = {};
      for (let i = 0, _e = this.tasks.size(); i < _e; i++) {
        let tid = str(dget(this.tasks[i], "id", ""));
        if (tid !== "" && dhas(seen_ids, tid)) {
          this.tasks[i] = {};
        } else if (tid !== "") {
          seen_ids[tid] = true;
        }
      }
      for (let i = 0, _e = this.tasks.size(); i < _e; i++) {
        if (dempty(this.tasks[i])) {
          this.tasks[i] = this._next_task();
        }
      }
      for (const t of this.tasks) {
        t["text"] = this._task_text(t);
      }
      this._refresh_abs_tasks();
      this._tasks_dirty = false;
    }

    // Station menus (2026-10-21): optional keys. A post-tutorial save without
    // menu_seen (written before the menus) is initialised silently, so the
    // dishes its levels already unlocked show at once with no pop or line.
    this.menu_seen = {};
    let mv = dget(d, "menu_seen", null);
    if (is_dict(mv)) {
      for (const k of dkeys(mv)) {
        this.menu_seen[str(k)] = maxi(1, int(mv[k]));
      }
    } else if (this.is_tutorial_done()) {
      this._init_menu_seen();
    }
    this.dish_counts = {};
    let dcv = dget(d, "dish_counts", null);
    if (is_dict(dcv)) {
      for (const k of dkeys(dcv)) {
        this.dish_counts[str(k)] = int(dcv[k]);
      }
    }
    // UX fix (2026-10-22): optional keys; an old save gets the defaults.
    let nf = dget(d, "num_format", "auto");
    this.num_format = (is_str(nf) && NUM_FORMATS.has(str(nf))) ? str(nf) : "auto";
    this.counters = {};
    let cv = dget(d, "counters", null);
    if (is_dict(cv)) {
      for (const k of dkeys(cv)) {
        let n = cv[k];
        if (is_int(n) || is_num(n)) {
          this.counters[str(k)] = int(n);
        }
      }
    }

    // Round 2: a save from before the normalised economy (its "eco" < 4) is
    // converted once; everything above is already loaded.
    if (int(dget(d, "eco", 3)) < ECO_NORMALISED && int(dget(this.eco, "version", 3)) >= ECO_NORMALISED) {
      this._migrate_economy(int(dget(d, "eco", 3)));
    }
    // Round 2 step 2: per-element HUD reveals, after the economy conversion.
    if (!this.note_seen(REVEAL_NOTES_V)) {
      this._migrate_reveals(int(dget(d, "hud_reveal", HUD_PILL)));
    }
    this._check_reveals();

    // Module registry: each module's state ({} for an old save).
    this._sys_saved = {};
    let syv = dget(d, "sys", {});
    if (is_dict(syv)) {
      this._sys_saved = ddup(syv, true);
    }
    for (const key of dkeys(this._systems)) {
      if (this._visit_swapping && str(key) === "visits") {
        continue;
      }
      let o = this._systems[key];
      if (o.has_method("load_dict")) {
        let md = dget(this._sys_saved, key, {});
        o.call("load_dict", is_dict(md) ? md : {});
      }
    }

    // Set last: the setter emits and requests a save.
    this.hud_reveal = int(dget(d, "hud_reveal", HUD_PILL));
    let last_seen = float(dget(d, "last_seen", 0.0));
    this.max_seen = maxf(this.max_seen, float(dget(d, "max_seen", 0.0)));
    this._load_away = last_seen > 0.0 ? maxf(0.0, this.clock_now() - last_seen) : 0.0;
    if (this._debug_away >= 0.0) {
      this._load_away = this._debug_away;
      print(fmt("[game] away %d s (forced)", int(this._debug_away)));
    }
    this._print_load_line(d, defaulted);
    return true;
  }

  // Build plan 2.7: one line per load with the state QA checks.
  _print_load_line(d, defaulted) {
    let lv = [];
    for (const id of this.station_ids()) {
      lv.append(fmt("%s:%s", id, this.is_built(id) ? str(this.station_level(id)) : "-"));
    }
    let tut = this.is_tutorial_done() ? "done" : fmt("running (%s)", str(dget(this.tutorial, "step", "intro")));
    print(fmt("[game] loaded save: v%d eco %d | tutorial %s | renovations %d | location %s | signboard %d | levels %s | waiters %d | tables %d | gallas %d | new keys defaulted: %s",
        int(dget(d, "v", 0)), int(dget(d, "eco", 3)), tut, this._renovations, this._location, this._signboard, lv.join(" "),
        this.waiters.size(), this.table_sets, this.gallas.size(), !defaulted.is_empty() ? defaulted.join(", ") : "none"));
  }

  // Round 2 (economy-proposal.md §8): converts a save from an older economy.
  // Kept: every station level, cook, speed upgrade, waiter, table, galla,
  // dish, the tutorial state, card progress, sessions, VIP and stats (the new
  // prices apply to the old levels at once). After the tutorial: cash =
  // min(cash, max(10 x reward_rate_per_min(), the next build's cost)),
  // pending offline pay is dropped (this launch grants it again from
  // last_seen under the new rule) and ECO_NOTE_MIGRATED is noted (Munshi-ji's
  // one-time line, economy_note_pending()). Always: the open cards' rewards
  // are re-sized (a generated "earned" card also gets a new target).
  _migrate_economy(from_eco) {
    let done = this.is_tutorial_done();
    let old_cash = this.cash;
    if (done) {
      let nb = this.next_build_id();
      let keep = maxf(10.0 * this.reward_rate_per_min(), nb !== "" ? this.build_cost(nb) : 0.0);
      this.cash = minf(this.cash, keep);
      this.pending_offline = 0.0;
      this.offline_seconds = 0.0;
    }
    let defs = GameAutoload._dict(this._tdef(), "defs");
    for (const t of this.tasks) {
      if (!(is_dict(t)) || dempty(t)) {
        continue;
      }
      let td = t;
      let dv = dget(defs, str(dget(td, "id", "")), null);
      if (is_dict(dv)) {
        td["reward"] = float(this._new_task(str(td["id"]), dv)["reward"]);
      } else {
        td["reward"] = this._generated_reward();
        if (str(dget(td, "kind", "")) === "earned") {
          td["target"] = this._earned_target();
        }
      }
      td["text"] = this._task_text(td);
    }
    if (done) {
      this.mark_note(ECO_NOTE_MIGRATED);
    }
    this.eco_migrated = {"from": from_eco, "cash_before": old_cash, "cash_after": this.cash, "tutorial_done": done};
    this.request_save();
    print(fmt("[game] economy converted to eco %d (save eco %d, tutorial %s): cash %.2f -> %.2f",
        int(dget(this.eco, "version", 3)), from_eco, done ? "done" : "running", old_cash, this.cash));
    Analytics.event("economy_migrated", {"from": from_eco, "cash_before": old_cash, "cash_after": this.cash, "tutorial_done": done});
  }

  // Round 2 step 2: a save written before the per-element HUD (no
  // REVEAL_NOTES_V) keeps every control it already had: hud_reveal >= 6 (the
  // old full HUD: tasks, STATS, BUILD, the gear) -> all six elements, with
  // STAFF and the chest as their successors; hud_reveal 5 -> the task strip;
  // a second cashier hired -> STAFF (the new cashier beat reveals it, and a
  // resumed tutorial is past it). The rest follows _check_reveals().
  _migrate_reveals(old_level) {
    let got = [];
    if (old_level >= HUD_FULL) {
      got = HUD_ELEMENTS.duplicate();
    } else {
      if (old_level >= HUD_TASKS) {
        got.append("hud_tasks");
      }
      if (this.gallas.size() >= 2) {
        got.append("hud_staff");
      }
    }
    for (const k of got) {
      if (!this.notes.has(str(k))) {
        this.notes.append(str(k));
      }
    }
    if (!this.notes.has(REVEAL_NOTES_V)) {
      this.notes.append(REVEAL_NOTES_V);
    }
    this.request_save();
    print(fmt("[game] HUD reveal notes migrated (hud_reveal %d): %s", old_level, got.join(", ")));
    Analytics.event("hud_reveal_migrated", {"hud_reveal": old_level, "got": got.size()});
  }

  // Round 2: Munshi-ji's one-time "New prices!" line (script_lines
  // "eco4_reset") is due: this save was converted from the old economy and the
  // line has not been said yet. munshi_notes says it when calm, then calls
  // mark_note(ECO_NOTE_SAID). Survives a quit before the line shows.
  economy_note_pending() {
    if (!this._eco_note_due()) {
      return false;
    }
    return this._eco_note_may_show();
  }

  _eco_note_due() {
    return this.note_seen(ECO_NOTE_MIGRATED) && !this.note_seen(ECO_NOTE_SAID);
  }

  // W1-FIX-core (C4.4): the "New prices!" line is due (migrated, not said
  // yet), with no side effects (economy_note_pending() takes the launch
  // budget). UiRoot asks it by name: a due line outranks WELCOME BACK, which
  // then pays silently with the toast, so the line is not starved by every
  // return of 10 minutes or more.
  economy_note_due() {
    return this._eco_note_due();
  }

  // C4.4 (W1-INT fix): the "New prices!" line is a launch pop-up (kind
  // "eco_note", plan 2.1 note_popup kinds). munshi_notes asks
  // economy_note_pending() only when it is calm and says the line at once when
  // it is true, so the line takes the launch budget here
  // (UiRoot.note_interrupt -> note_popup). While another launch pop-up used the
  // budget, or UiRoot refuses it for another reason, it is not due now (it
  // stays pending for a later launch). Without a UiRoot: as before.
  _eco_note_may_show() {
    let ui = this._ui_node();
    if (ui == null || !ui.has_method("interrupt_block_reason")) {
      return true;
    }
    if (str(ui.call("interrupt_block_reason", "eco_note")) !== "") {
      return false;
    }
    if (ui.has_method("note_interrupt")) {
      ui.call("note_interrupt", "eco_note");
    }
    return true;
  }

  // C4.4 (W1-INT fix): the line wanted to show this launch but another launch
  // pop-up already took the budget: popup_suppressed {kind: eco_note} once per
  // budget (as UiRoot and Analytics do for "offline" and "consent").
  _eco_note_budget_tick(delta) {
    if (this._eco_note_supp_sent || this._popups_this_launch < 1) {
      return;
    }
    this._eco_note_poll_t -= delta;
    if (this._eco_note_poll_t > 0.0) {
      return;
    }
    this._eco_note_poll_t = 1.0;
    if (!this.is_tutorial_done() || !this._eco_note_due()) {
      return;
    }
    this._eco_note_supp_sent = true;
    print("[game] eco note suppressed: launch pop-up budget used");
    Analytics.event("popup_suppressed", {"kind": "eco_note"});
  }

  // Old saves (bhurji / dal -> kadai, docs/v3-station-menus.md §6): a saved
  // slot's station and id are remapped (LEGACY_STATIONS / LEGACY_TASK_IDS),
  // its progress kept; a build card for a now-built kadai completes on the
  // next _refresh_abs_tasks. The "dish" field (served_dish cards) is carried.
  _sanitize_task(src) {
    let kind = str(dget(src, "kind", "earned"));
    let st = str(dget(src, "station", ""));
    st = str(dget(LEGACY_STATIONS, st, st));
    let tid = str(dget(src, "id", ""));
    tid = str(dget(LEGACY_TASK_IDS, tid, tid));
    return {
      "id": tid,
      "kind": kind,
      "station": st,
      "galla": int(dget(src, "galla", 0)),
      "waiter": int(dget(src, "waiter", 0)),
      "dish": GameAutoload.dish_key(str(dget(src, "dish", ""))),
      "target": float(dget(src, "target", 1.0)),
      "reward": float(dget(src, "reward", 0.0)),
      "progress": float(dget(src, "progress", 0.0)),
      "done": bool(dget(src, "done", false)),
      "money": kind === "earned",
      "text": "",
    };
  }

  // Station menus §6: a save with the retired bhurji / dal stations built
  // loads as the kadai built at max(bhurji level, dal level), with the hires
  // and speed of the bhurji (of the dal only when the bhurji is absent or
  // unbuilt). Unbuilt legacy entries are ignored.
  _migrate_legacy_stations(sd) {
    if (dempty(this.station_def("kadai"))) {
      return;
    }
    let lvl = 0;
    let emp = -1;
    let proc = -1;
    let from = [];
    for (const old of ["bhurji", "dal"]) {
      let v = dget(sd, old, null);
      if (!(is_dict(v)) || !bool(dget(v, "built", false))) {
        continue;
      }
      let src = v;
      from.append(old);
      lvl = maxi(lvl, int(dget(src, "level", 1)));
      if (emp < 0) {
        emp = int(dget(src, "employees", 1));
        proc = int(dget(src, "proc", 0));
      }
    }
    if (from.is_empty()) {
      return;
    }
    let s = this._state("kadai");
    let sdef = this.station_def("kadai");
    s["built"] = true;
    s["level"] = clampi(lvl, 1, int(dget(sdef, "max_level", 300)));
    s["employees"] = clampi(emp, 1, this.station_employees_max("kadai"));
    s["proc"] = clampi(proc, 0, int(dget(sdef, "processing_max", 30)));
    print(fmt("[game] save migrated: %s -> kadai L%d (%d cooks, speed %d)", from.join("+"), s["level"], s["employees"], s["proc"]));
    Analytics.event("save_migrated", {"from": "bhurji+dal", "level": int(s["level"]), "built": from});
  }

  // Debug / settings: deletes the save and starts over (keeps IAP entitlements).
  wipe_save() {
    if (FileAccess.file_exists(SAVE_PATH) && !GameAutoload.save_locked()) {
      DirAccess.remove_absolute(ProjectSettings.globalize_path(SAVE_PATH));
    }
    this._remove_user_file(SAVE_BACKUP_PATH);
    let keep_vip = this.vip;
    let keep_ads = this.remove_ads;
    this.hide_ad_bubble();
    this._reset_state();
    if (this._debug_stage >= 0) {
      this._stage = this._debug_stage;
    }
    this.vip = keep_vip;
    this.remove_ads = keep_ads;
    this.sessions = 1;
    this._ad_session_count = 0;
    this._ad_auto_was = false;
    this.tasks_changed.emit();
    for (const id of this.station_ids()) {
      this.station_changed.emit(id);
    }
    this.galla_changed.emit(0);
    this.waiter_changed.emit();
    this.seating_changed.emit();
    this.rate_changed.emit(this.rate_per_min());
    this.staff_alert_changed.emit(this.staff_alert());
    this.save_game();
  }

  debug_set_cash(v) {
    this.cash = v;
  }

  station_dish_summary(id) {
    let parts = [];
    for (const did of this.dish_ids(id)) {
      parts.append(fmt("%s %d", did, int(dget(this.dish_counts, did, 0))));
    }
    return parts.join(", ");
  }

  // ================================================================ helpers
  _state(id) {
    if (!dhas(this._st, id)) {
      this._st[id] = this._fresh_station(id);
    }
    return this._st[id];
  }

  // Rounds to 2 significant figures (48 -> 48, 108 -> 110, 1234 -> 1200).
  static _nice(v) {
    if (v <= 0.0) {
      return 0.0;
    }
    let mag = pow(10.0, floorf(log(v) / log(10.0)) - 1.0);
    return roundf(v / mag) * mag;
  }

  static _dict(src, key) {
    let v = dget(src, key, null);
    if (is_dict(v)) {
      return v;
    }
    return {};
  }

  static _arr(src, key) {
    let v = dget(src, key, null);
    if (Array.isArray(v)) {
      return v;
    }
    return [];
  }

  static _load_json(path) {
    let f = FileAccess.open(path, FileAccess.READ);
    if (f == null) {
      return {};
    }
    let parsed = JSON_.parse_string(f.get_as_text());
    return parsed != null ? parsed : {};
  }
}

export default GameAutoload;
