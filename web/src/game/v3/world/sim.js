// Port of scripts/v3/world/sim.gd @ 4d42830 + friend visits steps 1-3 (29 Nov 2026) + year one Stage 1 (17 Dec 2026) (Godot 4.7.2). Keep in step.
import {
  Node, Node3D, Vector2, Vector2i, Vector3, Color, RandomNumberGenerator, StandardMaterial3D, BaseMaterial3D,
  MeshInstance3D, GeometryInstance3D, BoxMesh, TorusMesh, Label3D, Tween, ResourceLoader, Script, OS,
  CONNECT_DEFERRED, HORIZONTAL_ALIGNMENT_LEFT, INF, load, print, push_warning, fmt, str, int, float, bool,
  dget, dhas, dset, dkeys, dvalues, derase, dclear, dempty, ddup, is_dict, is_instance_valid, bindv,
  exp, sin, absf, minf, maxf, mini, maxi, clampf, clampi, lerpf, floori, ceili, roundi, is_inf,
} from '../../../gd/index.js';
import { Game, Refs, Fx, Sfx } from '../../autoload.js';
import { Models } from '../../world/models.js';
import { Layout3 } from './layout3.js';
import { StationNode } from './station_node.js';
import { GallaNode } from './galla_node.js';
import { Traveller } from './traveller.js';
import { Waiter } from './waiter.js';
import { Traffic } from './traffic.js';
import { CharacterRig } from './character_rig.js';
import { ConstructionSite } from './construction_site.js';
import { GateBoard } from './gate_board.js';
import { HoardingNode } from './hoarding_node.js';
import { TvNode } from './tv_node.js';
import { EventDeco } from './event_deco.js';
import { HotelNode } from './hotel_node.js';
import { FestivalDeco } from './festival_deco.js';
import { RegionLook } from './region_look.js';

const TRAVELLER_MODELS = [
  ['trav_trucker', 'customer_c'],
  ['trav_family_m', 'customer_a'],
  ['trav_family_f', 'customer_b'],
  ['trav_biker', 'customer_d'],
  ['trav_student', 'customer_d'],
];
/** Art audit C2 (4 Nov): after the tutorial the four counter fans also come as
 *  ordinary travellers (9 looks instead of 5). The tutorial keeps the 5. */
const MORE_TRAVELLERS = [
  ['trav_elder', 'customer_a'],
  ['trav_sardar', 'customer_c'],
  ['trav_farmer', 'customer_c'],
  ['trav_techie', 'customer_b'],
];
/** The tutorial's first traveller. */
const SCRIPTED_MODELS = ['trav_trucker', 'trav_family_m', 'customer_c'];
const FIRST_STEP_DELAY = 0.35;    // s after parking before the first rider climbs down
const MEMBER_STAGGER = 0.45;      // s between riders stepping off
/** BUS STOP (fallbacks when economy_v3.json traffic has no bus_* values). */
const BUS_STAGGER = 0.4;          // s between bus riders stepping off
const BUS_JITTER = 0.25;          // +- share of the interval ("bus_interval_jitter")
const BUS_RIDERS = new Vector2i(3, 6);
const BUS_MAX_WAIT = 25.0;        // s the first in line waits before a bus is sent anyway
const BUS_FIRST_DELAY = 5.0;      // s after arrivals open before the first bus
const BUS_BOARD = 0.25;           // s between passengers climbing aboard
/** C5.3 (W1-INT fix): in free play an account bus may carry up to this many
 *  riders beyond bus_riders_max when 4 bays and one bus a trip cannot carry
 *  the arrival target (_bus_load_max); the load wanted gets this margin. */
const BUS_LOAD_EXTRA_MAX = 4;
/** 5 Nov: the road cap while the road follows the dhaba (never reached). */
const FOLLOW_CAP_TPM = 999.0;
/** 5 Nov: seats kept free while travellers linger. */
const LINGER_SPARE = 2;
const BUS_LOAD_MARGIN = 1.2;
/** Reference pacing (the tutorial up to "ramp_tutorial_from"): a bus every
 *  this many s ("tutorial_bus_interval_s"), the bays get the rest of
 *  travellers_per_min. */
const BUS_INTERVAL_REF = 24.0;
const BUS_RETRY_REF = 2.0;        // s: the reference bus timer fired while a bus was still out
/** Director checkpoints in order (Game.tutorial "step"). */
const TUTORIAL_STEPS = ['intro', 'first_sale', 'transfer', 'hired', 'waiter', 'free', 'seats', 'ad_deal', 'build', 'done'];
/** Travellers to spare before the tutorial leaves its reference pacing
 *  early ("ramp_tutorial_margin", _tutorial_claim_covered). */
const RAMP_TUTORIAL_MARGIN = 2.0;
/** ARRIVAL RAMP (user decision 2026-10-20, "buses rarely right after the
 *  tutorial, more often as I add waiters and tables"): fallbacks for traffic
 *  "ramp_*" in economy_v3.json (see capacity_estimate()). */
const RAMP_K = 1.0;               // target = k x the smallest serving capacity
const RAMP_STATION_K = 0.9;       // the slowest station counts at this share of its rate
const RAMP_MIN_TPM = 5.0;
const RAMP_EASE = 10.0;           // s: the target eases up toward a new capacity (never a burst)
const RAMP_EASE_DOWN = 4.0;       // s: ... and down
/** Backlog damping: while the waiters need more than this many seconds to
 *  carry the items still owed to seated travellers, the target scales down
 *  (not below RAMP_BACKLOG_MIN x): a full dhaba stops calling more buses. */
const RAMP_BACKLOG_S = 25.0;
const RAMP_BACKLOG_MIN = 0.5;
const RAMP_BACKLOG_TAU = 8.0;     // s: the damping follows the backlog this smoothly
/** Waiter seconds per one-item order until measured (then a running mean per
 *  order key of taking the order -> last item on the table, RAMP_TRIP_ALPHA
 *  per delivery); each further item adds waiters "order_extra_item_share" of it. */
const RAMP_WAITER_TRIP = 4.5;
const RAMP_TRIP_ALPHA = 0.15;
const ORDER_EXTRA_ITEM = 0.35;
/** Whole-order dispatch (fallback for waiters "order_early_s"): a free waiter
 *  sets off once he would wait at most this long in total at the passes. */
const ORDER_EARLY = 1.0;
const DISPATCH_POLL = 0.1;        // s between re-plans while orders wait for their items
const RAMP_SEAT_OVERHEAD = 1.5;   // s: sitting down + standing up
const RAMP_FOOD_TRIP_K = 0.6;     // typical food wait = slowest cook + k x whole-order trip
const RAMP_PICKUP_PHASE = 0.5;    // a pickup bus brings riders once the account holds this share of a busload
const LORRY_RATE_TAU = 90.0;      // s: (stats) time constant of the measured lorry supply
const ARRIVAL_GAP = 2.0;          // min s between two vehicle requests
const INFLIGHT_MAX = 90.0;        // s: a called vehicle not parked by then no longer counts
const ACC_CAP = 2.0;              // max backlog of arrivals (vehicles)
const HOLD_FAILSAFE = 300.0;      // s of unpaused hold before arrivals resume anyway
const RATE_REFRESH = 2.0;         // s between re-reads of the arrival rate
const REFILL_DELAY = new Vector2(1.0, 3.5);   // s after a bay frees before the next vehicle is called
const ITEM_FALLBACK_SIZE = new Vector3(0.14, 0.13, 0.14);
const GHOST_COLOR = new Color(0.35, 0.9, 1.0, 0.36);
const TABLE_POP = 0.35;
const POP_TEXTS = 4;
const FONT_PATH = 'res://ui/main_font.tres';
const NO_SEAT_TEXT = 'No seat!';
const NO_SEAT_COLOR = new Color(0.8, 0.8, 0.82);
/** Fixed seed for the pacing randomness while the tutorial runs (models,
 *  jitter, Traffic's bays / riders): the tutorial's timings repeat run to run. */
const TUTORIAL_SEED = 20261019;
/** C2.1: a bus brings at most the room, and none below this. */
const BUS_MIN_ROOM = 2;
/** C2.1: places in the door line the arrival gate counts as room: the line's
 *  7 places (= Layout3.DOOR_WAIT, 7 slots from W1-WORLDB; frozen, plan C2.1
 *  "anyone who still reaches a full line joins it (7 slots)"), not
 *  Game.door_line_max() 4 (the "Seats full" pill's line). */
const DOOR_LINE_PLACES = 7;
/** C3.1: after a staff / table / signboard change the ramp eases up with this
 *  time constant (s) for FAST_EASE_WINDOW s (free play). */
const FAST_EASE_TAU = 1.5;
const FAST_EASE_WINDOW = 4.0;
/** C2.8: farther than this (m) from his spot a waiter is away from home. */
const HOME_NEAR = 0.5;
/** C3.4: seats in one area (x < STORE_X: store, < HALL_X: courtyard, else the
 *  hall) can share a tray. */
const AREA_STORE_X = 9.0;
const AREA_HALL_X = 15.4;                     // = Layout3.HALL_MIN.x (frozen, plan 2.3)
/** C6.1 family layout (frozen, plan 2.3): table sets 2-4 stand in the hall;
 *  the hall waiter's spot and its tap box. */
const HALL_TABLE_FIRST = 2;
const HALL_TABLE_LAST = 4;
/** C2.8 dispatch age rule, tuned at gate 1 (W1-INT, plan open question 5): an
 *  urgent hall order counts this many s older, about the extra walk from the
 *  passes to a hall table. Without it a hall table's orders, served one trip
 *  each, waited 1.07-1.58 x the roadside food wait with one waiter (bar 1.5). */
const HALL_AGE_LEAD = 6.0;
const FAMILY_SEAT_MODELS = ['trav_family_m', 'trav_family_f', 'trav_baraati_m', 'trav_baraati_f'];
/** C4.1: the seats-beat fill's travellers, in turn (fixed, no rng draw). */
const FILL_MODELS = [['trav_trucker', 'customer_c'], ['trav_family_m', 'customer_a'], ['trav_biker', 'customer_d']];
/** s between two looks at the oldest open ticket (max_ticket_age). */
const AGE_POLL = 1.0;
/** Core and feel wave 2 (W2-WORLD): world props, loaded by path (no class_name). */
const GATE_BOARD_PATH = 'res://scripts/v3/world/gate_board.gd';
const HOARDING_PATH = 'res://scripts/v3/world/hoarding_node.gd';
const TV_PATH = 'res://scripts/v3/world/tv_node.gd';
/** Dhaba growth (6 Nov): the cart stage's neem tree, in the tandoor slab's back
 *  corner and a little smaller, so its canopy (2.35 m across at full size)
 *  stays clear of the home view and table set 0. */
const CART_NEEM_POS = new Vector3(8.0, 0.0, 1.0);
const CART_NEEM_SCALE = 0.72;
const EVENT_DECO_PATH = 'res://scripts/v3/world/event_deco.gd';
// Year one, Stage 4 (22 Dec): the highway hotel's rooms (family layout, first highway).
const HOTEL_PATH = 'res://scripts/v3/world/hotel_node.gd';
// Year one, Stage 5: the Lohri bonfire and Holi's puffs of colour.
const FESTIVAL_DECO_PATH = 'res://scripts/v3/world/festival_deco.gd';
const REGION_LOOK_PATH = 'res://scripts/v3/world/region_look.gd';
/** C6.1: the AC family hall's sign board (plan 5.5, bilingual board art). */
const HALL_SIGN_LINES = ['AC FAMILY HALL', 'एसी फ़ैमिली हॉल'];
const HALL_SIGN_CAPS = [0.15, 0.12];
const HALL_SIGN_DY = [0.1, -0.13];
const HALL_SIGN_MAX_W = 2.2;
const HALL_SIGN_COL = new Color(1.0, 0.86, 0.45);
const HALL_SIGN_OUTLINE = new Color(0.25, 0.04, 0.06);
/** C3.5: fans' own stream (seeded from rng's seed + this; never rng). */
const FAN_SEED_OFFSET = 4447;
const FAN_SHARE = 0.1;            // default of menus.fan_share
const FAN_POLL = 0.5;             // s between looks for a due fan (_tick_fans)
/** C6.4 baraat bus: the first one this long after the window is seen open,
 *  then every event.baraat.bus_interval_s (once due, it waits for the stop). */
const BARAAT_FIRST_S = 15.0;
const BARAAT_BUS = 'bus_baraat';
const BARAAT_MODELS = [['trav_baraati_m', 'trav_family_m'], ['trav_baraati_f', 'trav_family_f']];
const BARAAT_DEF = { 'bus_interval_s': 120.0, 'riders': 6, 'min_room': 2 };
const ORDER_SEED_OFFSET = 7919;
const PAD_POLL = 0.5;
const REVEAL_DELAY = 0.35;
/** Round 2 step 2: the ghost waiter (show_ghost_waiter) and the wait rings. */
const WAIT_RING_S = 6.0;
/** Built tables' tap box height (m; Layout3.table_tap_size() is 1.2). */
const TABLE_TAP_H = 0.8;
const RING_POLL = 0.2;
const RING_COLOR = new Color(1.0, 0.55, 0.12, 0.9);
/** Fallback box colour per pass item model (missing glb). */
const ITEM_FALLBACK_COLORS = {
  'pass_plate': new Color(0.78, 0.42, 0.22), 'pass_lassi': new Color(0.95, 0.94, 0.88), 'pass_roti': new Color(0.9, 0.72, 0.4),
  'pass_bhurji': new Color(0.98, 0.8, 0.25), 'pass_dal': new Color(0.45, 0.2, 0.1),
  'pass_coffee': new Color(0.45, 0.28, 0.15), 'pass_green_tea': new Color(0.75, 0.85, 0.55), 'pass_kesar_doodh': new Color(1.0, 0.85, 0.6),
  'pass_naan': new Color(0.95, 0.8, 0.5), 'pass_keema_paratha': new Color(0.8, 0.55, 0.3), 'pass_kulcha': new Color(0.96, 0.84, 0.58),
  'pass_chaas': new Color(0.97, 0.97, 0.94), 'pass_mango_lassi': new Color(1.0, 0.7, 0.2), 'pass_patiala': new Color(0.95, 0.94, 0.88),
  'pass_paneer': new Color(0.9, 0.42, 0.12), 'pass_chole': new Color(0.5, 0.3, 0.15),
};

/**
 * v0.3 world simulation root, seated dhaba (user change 2026-10-19). Add it to
 * the scene at the origin; Refs.sim points at it (set by main3.gd).
 *
 * Builds: the static world (dhaba_v3 + street_v3 glbs, or plain fallback
 * boxes), the locked tandoor slab (tandoor_lock + "tandoor_slab" tap area),
 * one StationNode (kitchen + pass) per built station, one GallaNode per
 * galla, the table sets (Game.table_count(); tap id "tables") plus a cyan
 * GHOST of the next purchasable set (tap id "ghost_table"), the waiter stand
 * (tray rack, tap id "waiters") with one Waiter per Game.waiter_count(), and
 * Traffic (highway + TRUCK PARKING).
 *
 * Flow: ARRIVAL RAMP (2026-10-20, reworked after QA round 1): the total
 * arrival rate follows the dhaba's serving capacity (capacity_estimate():
 * seats, waiters with their MEASURED trips, stations, gallas -> clamp(0.9 x
 * the smallest, 5, 18) travellers/min x backlog damping, eased up over
 * ~20 s) and is paid out by an ARRIVAL ACCOUNT (_tick_account): a lorry /
 * tempo / car is called for a free bay once the account holds a vehicle's
 * mean riders - it reverses into the bay and its riders climb down
 * (vehicle_parked) and walk over the crossing to the door - and a BUS ("Buses
 * drop & go", 2026-10-20; buses never park) once it holds a busload: the
 * bays take what they can, buses bring the rest - rarely right after the
 * tutorial, about every 30 s at full capacity. The tutorial keeps its
 * reference pacing (travellers_per_min, a bus every tutorial_bus_interval_s)
 * until the KAAM claim that opens its ad chain is assured (_ref_pacing).
 * The bus stops at the BUS STOP (east end of the lot, by the lay-by), "bus_riders_min..max"
 * riders step off (bus_stopped) and walk in like everyone else; after paying
 * they walk back over the crossing and wait in the shelter's line
 * (bus_line, idle fidgets); the next bus walks the line aboard (one
 * every "bus_board_s") and pulls away - once its riders are over the
 * road (Traffic). Nobody waits forever: when the oldest
 * has waited "bus_max_wait_s" and no bus is coming, one is sent at once
 * (with riders only if the account holds a busload, else empty). At the
 * door Sim gives each the nearest free SEAT (best walk from the door) or puts
 * him in the door line (max Game.door_line_max(); he gives up after
 * Game.seat_give_up_time() s -> "No seat!", LOST). Seated -> one TICKET per
 * built station -> the cooks brew them (radial timers) -> the items land on
 * their PASSES -> one free waiter fetches the WHOLE order (both passes, kulhad
 * + roti side by side on his tray; _dispatch_waiters, 2026-10-20) and serves
 * it in one trip -> he eats Game.eat_time() s for the meal -> the shortest
 * galla line -> pays the locked prices -> back to his vehicle, which leaves
 * once all its riders are back.
 *
 * Reports to Game: task_event("seated") on sitting, task_event("served",
 * {station}) when the cook puts the item on the PASS (the KAAM card reads
 * "Pour 20 cups of chai", and the reference ticks its "attend" task at the
 * counter, not at the table), report_food_wait(seat -> last item),
 * report_traveller_lost() on a give-up, report_galla_wait(line time); Game
 * polls seats_in_use() / seats_waiting() / seats_total() / parking_usage() /
 * travellers_inside().
 *
 * Tutorial hooks (Director):
 *  - hold_spawns: no arrivals while true (set in _ready while the tutorial is
 *    not done; the Director clears it at the TUTORIAL TRANSFER right after
 *    inject_galla_queue(5)). A 300 s failsafe releases a forgotten hold.
 *  - spawn_scripted(): the first traveller climbs down from the lorry already
 *    parked in Layout3.TUTORIAL_BAY and walks to the nearest free seat.
 *  - inject_galla_queue(n): n seated-and-fed travellers appear standing in
 *    galla 1's line, price locked at the current menu.
 *  - signals: traveller_seated -> ticket_started -> item_ready ->
 *    waiter_assigned -> waiter_picked -> item_served -> galla_service_started
 *    -> sale / first_sale (Traveller / Waiter / ticket in the args).
 * Game.sim_paused freezes service timers, travellers, waiters, door-line
 * timers and arrivals; traffic and ambient life keep running.
 *
 * MENU EXPANSION (docs/v3-menu-expansion.md, 2026-10-20):
 *  - Orders: a seated traveller orders Game.pick_order(order_rng) - one
 *    DRINK (chai / lassi) + one DISH (tandoor / kadai) among the built
 *    stations, drink first (tickets, tray, bubble). order_rng is a separate
 *    RandomNumberGenerator: the pacing rng (tutorial timing) is never drawn
 *    for orders, and no draw happens while each group has one built station
 *    (the whole tutorial). STATION MENUS (docs/v3-station-menus.md,
 *    2026-10-21): each ticket's dish is rolled from the station's unlocked
 *    menu (Game.roll_dish, order_rng; no draw with one dish) and everything
 *    downstream reads tk.dish_id: brew time, locked price, the item model
 *    (acquire_item pools per model), the bubble icon and the "served" event
 *    ({"station", "dish"}). --stats counts serves per dish and a `mismatch`
 *    (an item model or bubble key that does not match its ticket's dish).
 *  - Ramp: capacity_estimate() works over Game.order_mix(): stations count
 *    at capacity / demand share, the waiter trip and food wait are expected
 *    over the order mix (identical to before while every share is 1.0).
 *  - Build pads: in free play the next station of Layout3.BUILD_PAD_IDS
 *    (Game.next_build_id: lassi, then the kadai) shows as
 *    a pulsing cyan GHOST of its glb on a slab, tap id "build:<id>" (its own
 *    tap boxes) -> Daftar BUILD; Layout3.ghost_pad_id keeps walkers off it.
 *    Building it adds the StationNode hidden (no cooking) and reveals it
 *    (pop-in, sparkles) 0.35 s after the Daftar closes (reveal_station).
 *  - Free-play tap boxes (Layout3 §2.7) for the waiter stand and galla 1 once
 *    the lassi pad first appears or lassi is built, and in the family layout
 *    from the start (_apply_free_play_taps).
 *
 * ROUND 2 STEP 2 (docs/round2/ui-proposal.md §3.4 / §3.7, mockup 03 A / F):
 *  - Every waiter is tappable (Waiter tap area "waiter_<i>", the "waiters"
 *    family: UiRoot opens STAFF › WAITERS); off while he stands at a pass.
 *  - show_ghost_waiter(on): a pulsing cyan ghost of the next waiter at his
 *    spot by the rack (tap id "ghost_waiter": the 2-tap hire card), shown by
 *    UiRoot while its "+ WAITER" tag is up.
 *  - Wait rings: an orange ring pulses under every plate that has waited
 *    WAIT_RING_S s on its pass for a waiter (Game's red STAFF "!" uses the
 *    same 6 s), so a waiting order is visible.
 *  - inject_orders(n): the tutorial's waiter beat (problem first): n
 *    travellers sit down at free seats at once and order; their plates land
 *    on the pass together and wait for Raju (rings from the start).
 *
 * CORE AND FEEL (docs/core-and-feel/build-plan.md, package W1-WORLDA):
 *  - C2.1 lossless door line: nobody gives up for want of a seat (Game
 *    seat_give_up_time() 0 or INF = never) and a full line still takes
 *    newcomers. Arrivals are gated on room: arrival_room() = free seats
 *    (+ those about to free: eating, or every item on its way) + the door
 *    line's 7 places - the line - arrivals_incoming() (walking in + riders
 *    of vehicles already called). The arrival account calls a vehicle only
 *    when the room covers its mean riders, else holds its travellers; once
 *    it is full (its cap) the vehicle it cannot call drives past instead
 *    (Traffic.drive_past, its own rng) and counts as passed
 *    (Game.report_passed_by); a bus brings at most the room and none below
 *    BUS_MIN_ROOM. Its HUD cue (vehicle_drove_past) fires when it reaches
 *    the gate, only while the seats board reads FULL or a door line stands
 *    (W4-FIX-world, _on_pass_at_gate). The tutorial's
 *    reference pacing (a fixed 18/min until its ad chain) is not gated, so
 *    its beats keep their timing: its door line grows (7 places) instead of
 *    losing anyone. Scene end prints the conservation line (arrived = paid
 *    + inside + left unpaid; drove past apart).
 *  - C2.3 held plates (StationNode.held_tickets, W1-WORLDB) get wait rings.
 *  - C2.8 dispatch (free play): among plannable orders a free waiter takes
 *    the shortest trip for him; an order whose plate has waited WAIT_RING_S
 *    goes first, oldest first. A waiter away from his spot may set off for
 *    an order ready within order_early_s + his walk home and back. The
 *    tutorial keeps the 0.3.7 dispatch (oldest first, every item READY).
 *  - C3.1 a hired waiter takes the oldest order with READY items at once;
 *    for FAST_EASE_WINDOW s after a staff, table or signboard change the
 *    ramp eases up with FAST_EASE_TAU (free play).
 *  - C3.2 a new table seats the door line, its own seats first.
 *  - C3.4 trays: a waiter with tray k > 1 also takes up to k - 1 orders
 *    whose items are all READY and whose seats are in the same area (store,
 *    courtyard, hall); capacity_estimate() counts the tray factor.
 *  - C4.1 fill_for_seats_beat(n): every free seat filled and n travellers
 *    in the door line (fixed models, no rng draw).
 *  - C5.3 the ramp's cap rises by Game.signboard_bonus_tpm() in free play.
 *  - C6.1 family layout: the AC hall model, hall seats (tables 2-4) that
 *    families take first, the hall waiter's tap box.
 *
 * CORE AND FEEL, wave 2 (package W2-WORLD):
 *  - World props added in _ready (static world only), before Main3 attaches
 *    the fairy lights: the SEATS board at the gate (gate_board.gd, C2.2), the
 *    highway hoarding that shows the signboard level (hoarding_node.gd,
 *    C5.3), the TV on the store's left wall (tv_node.gd, C8.3), the Shaadi
 *    gate (event_deco.gd, C6.4) and, on a highway other than the first, its
 *    look (region_look.gd, C6.3: palette, milestone, camel cart). All are
 *    loaded by path (no class_name) and draw on no rng.
 *  - C6.1: hall table sets use Layout3.table_model(i) ("family_table"); the
 *    hall's bilingual sign (HALL_SIGN_LINES) at Layout3.HALL_SIGN; the
 *    waiter tap boxes from Layout3.waiter_tap_boxes_free().
 *  - C3.5 fans: when Game.take_fan_due() names a fan he walks in at once
 *    from the walkway (_tick_fans; Traveller.fan_of = the counter, pref_dish
 *    = the new dish, which he orders: on_traveller_seated); after that
 *    menus.fan_share of the free-play arrivals are one of Game.fan_models()
 *    (a later dish of his counter). Drawn from fan_rng, never rng: rng's
 *    draws are the same as before (the tutorial pool is untouched).
 *  - C6.4 baraat bus: while Game.event_active() (free play), the first
 *    BARAAT_FIRST_S s in and then every event.baraat.bus_interval_s, the
 *    decorated bus (Traffic.request_bus(n, "bus_baraat")) brings
 *    min(riders, arrival_room()) wedding guests (trav_baraati_m / _f in
 *    turn, Traveller.event_guest), or drives past (vehicle_drove_past
 *    "baraat") below min_room. Guests are on top of the arrival account and
 *    every one who pays counts once (Game.event_guest_served()).
 *  - Year one (17 Dec): the bus keys come from Game.event_bus_cfg() (the
 *    weekend baraat or the month's festival: first_s, bus, guests too), and
 *    the bus stops coming once Game.event_wants_guests() is false.
 */
// Friend visits step 3: the kinds of help a visiting friend can give.
const HELP_KINDS = ['pay', 'cook', 'carry'];

export class Sim extends Node3D {
  // signal traveller_spawned(t: Traveller)
  // (compat; travellers no longer walk to stations)
  // signal traveller_reached_station(t: Traveller, station: StationNode)
  // A cook started a ticket at `station`.
  // signal station_service_started(station: StationNode)
  // An item reached `t`'s table (station = where it was cooked).
  // signal traveller_served(t: Traveller, station: StationNode)
  // signal traveller_reached_galla(t: Traveller, galla: GallaNode)
  // signal galla_service_started(galla: GallaNode)
  // signal sale(galla: GallaNode, amount: float)
  // signal first_sale
  // signal traveller_left(t: Traveller)
  // signal station_added(station: StationNode)
  // signal galla_added(galla: GallaNode)
  // ---- seated flow (Director follows these)
  // signal traveller_seated(t: Traveller, seat: int)
  // signal ticket_started(t: Traveller, station: StationNode, ticket: RefCounted)
  // signal item_ready(t: Traveller, station: StationNode, ticket: RefCounted)
  // signal waiter_assigned(waiter: Waiter, t: Traveller, ticket: RefCounted)
  // signal waiter_picked(waiter: Waiter, t: Traveller, ticket: RefCounted)
  // signal item_served(waiter: Waiter, t: Traveller, ticket: RefCounted)
  // signal traveller_waiting(t: Traveller)
  // signal traveller_gave_up(t: Traveller)
  // signal table_added(index: int)
  // signal waiter_added(waiter: Waiter)
  // signal vehicle_arrived(slot: int, riders: int)
  // A bus stopped: `riders` step off, `boarding` (the waiting line) climb aboard.
  // signal bus_arrived(riders: int, boarding: int)
  // C2.1: a vehicle drove past for want of room (kind "lorry" | "car" | "auto"
  // | "bus" | "baraat"). C2.7 cue: emitted as it passes the gate, only while
  // the seats board reads FULL or a door line stands (_on_pass_at_gate).
  // signal vehicle_drove_past(kind: String, riders: int)
  // C3.1: a newly hired waiter took the oldest order with READY items.
  // signal waiter_took_order(waiter_index: int, waited_s: float)

  static TRAVELLER_MODELS = TRAVELLER_MODELS;
  static MORE_TRAVELLERS = MORE_TRAVELLERS;
  static SCRIPTED_MODELS = SCRIPTED_MODELS;
  static FIRST_STEP_DELAY = FIRST_STEP_DELAY;
  static MEMBER_STAGGER = MEMBER_STAGGER;
  static BUS_STAGGER = BUS_STAGGER;
  static BUS_JITTER = BUS_JITTER;
  static BUS_RIDERS = BUS_RIDERS;
  static BUS_MAX_WAIT = BUS_MAX_WAIT;
  static BUS_FIRST_DELAY = BUS_FIRST_DELAY;
  static BUS_BOARD = BUS_BOARD;
  static BUS_LOAD_EXTRA_MAX = BUS_LOAD_EXTRA_MAX;
  static FOLLOW_CAP_TPM = FOLLOW_CAP_TPM;
  static LINGER_SPARE = LINGER_SPARE;
  static BUS_LOAD_MARGIN = BUS_LOAD_MARGIN;
  static BUS_INTERVAL_REF = BUS_INTERVAL_REF;
  static BUS_RETRY_REF = BUS_RETRY_REF;
  static TUTORIAL_STEPS = TUTORIAL_STEPS;
  static RAMP_TUTORIAL_MARGIN = RAMP_TUTORIAL_MARGIN;
  static RAMP_K = RAMP_K;
  static RAMP_STATION_K = RAMP_STATION_K;
  static RAMP_MIN_TPM = RAMP_MIN_TPM;
  static RAMP_EASE = RAMP_EASE;
  static RAMP_EASE_DOWN = RAMP_EASE_DOWN;
  static RAMP_BACKLOG_S = RAMP_BACKLOG_S;
  static RAMP_BACKLOG_MIN = RAMP_BACKLOG_MIN;
  static RAMP_BACKLOG_TAU = RAMP_BACKLOG_TAU;
  static RAMP_WAITER_TRIP = RAMP_WAITER_TRIP;
  static RAMP_TRIP_ALPHA = RAMP_TRIP_ALPHA;
  static ORDER_EXTRA_ITEM = ORDER_EXTRA_ITEM;
  static ORDER_EARLY = ORDER_EARLY;
  static DISPATCH_POLL = DISPATCH_POLL;
  static RAMP_SEAT_OVERHEAD = RAMP_SEAT_OVERHEAD;
  static RAMP_FOOD_TRIP_K = RAMP_FOOD_TRIP_K;
  static RAMP_PICKUP_PHASE = RAMP_PICKUP_PHASE;
  static LORRY_RATE_TAU = LORRY_RATE_TAU;
  static ARRIVAL_GAP = ARRIVAL_GAP;
  static INFLIGHT_MAX = INFLIGHT_MAX;
  static ACC_CAP = ACC_CAP;
  static HOLD_FAILSAFE = HOLD_FAILSAFE;
  static RATE_REFRESH = RATE_REFRESH;
  static REFILL_DELAY = REFILL_DELAY;
  static ITEM_FALLBACK_SIZE = ITEM_FALLBACK_SIZE;
  static GHOST_COLOR = GHOST_COLOR;
  static TABLE_POP = TABLE_POP;
  static POP_TEXTS = POP_TEXTS;
  static FONT_PATH = FONT_PATH;
  static NO_SEAT_TEXT = NO_SEAT_TEXT;
  static NO_SEAT_COLOR = NO_SEAT_COLOR;
  static TUTORIAL_SEED = TUTORIAL_SEED;
  static BUS_MIN_ROOM = BUS_MIN_ROOM;
  static DOOR_LINE_PLACES = DOOR_LINE_PLACES;
  static FAST_EASE_TAU = FAST_EASE_TAU;
  static FAST_EASE_WINDOW = FAST_EASE_WINDOW;
  static HOME_NEAR = HOME_NEAR;
  static AREA_STORE_X = AREA_STORE_X;
  static AREA_HALL_X = AREA_HALL_X;
  static HALL_TABLE_FIRST = HALL_TABLE_FIRST;
  static HALL_TABLE_LAST = HALL_TABLE_LAST;
  static HALL_AGE_LEAD = HALL_AGE_LEAD;
  static FAMILY_SEAT_MODELS = FAMILY_SEAT_MODELS;
  static FILL_MODELS = FILL_MODELS;
  static AGE_POLL = AGE_POLL;
  static GATE_BOARD_PATH = GATE_BOARD_PATH;
  static HOARDING_PATH = HOARDING_PATH;
  static TV_PATH = TV_PATH;
  static CART_NEEM_POS = CART_NEEM_POS;
  static CART_NEEM_SCALE = CART_NEEM_SCALE;
  static EVENT_DECO_PATH = EVENT_DECO_PATH;
  static REGION_LOOK_PATH = REGION_LOOK_PATH;
  /** W4-FIX-world (startup): the five prop scripts compile with this script,
   *  so _add_prop's load() finds them in the resource cache. Each one load()ed
   *  cold at run time re-analysed the Game autoload it names (~10-30 ms each,
   *  ~125 ms of scene load headless). Still no class_name.
   *  (web: the preloads are imports; a getter so no import cycle can see them early.) */
  static get _PROP_SCRIPTS() { return [GateBoard, HoardingNode, TvNode, EventDeco, RegionLook]; }
  static HALL_SIGN_LINES = HALL_SIGN_LINES;
  static HALL_SIGN_CAPS = HALL_SIGN_CAPS;
  static HALL_SIGN_DY = HALL_SIGN_DY;
  static HALL_SIGN_MAX_W = HALL_SIGN_MAX_W;
  static HALL_SIGN_COL = HALL_SIGN_COL;
  static HALL_SIGN_OUTLINE = HALL_SIGN_OUTLINE;
  static FAN_SEED_OFFSET = FAN_SEED_OFFSET;
  static FAN_SHARE = FAN_SHARE;
  static FAN_POLL = FAN_POLL;
  static BARAAT_FIRST_S = BARAAT_FIRST_S;
  static BARAAT_BUS = BARAAT_BUS;
  static BARAAT_MODELS = BARAAT_MODELS;
  static BARAAT_DEF = BARAAT_DEF;

  /** false: the integrator places the static world itself. */
  build_static_world = true;

  /** true: hold arrivals from the start while Game.tutorial "done" is false (the
   *  Director releases them at the transfer). A failsafe releases a hold that
   *  lasts HOLD_FAILSAFE seconds of unpaused play so the dhaba can never stay empty. */
  auto_tutorial_hold = true;

  /** No arrivals while true (tutorial). Clearing it resets the backlog so
   *  arrivals resume smoothly instead of in a burst. (Backing field of the
   *  hold_spawns property.) */
  _hold_spawns_v = false;

  /** id -> StationNode (built stations only). */
  stations = {};
  gallas = [];
  travellers = [];
  waiters = [];
  traffic = null;
  scripted_traveller = null;
  sales_count = 0;
  tandoor_lock = null;
  tandoor_slab_area = null;
  // Year one, Stage 4: the hotel's rooms (hotel_node.gd), or null.
  hotel_rooms = null;
  festival_deco = null;
  /** Built table sets (indices 0 .. tables_built - 1 of Layout3.TABLES). */
  tables_built = 0;
  table_nodes = [];
  /** Seat index -> Traveller sitting / walking to it (null = free). */
  seats_occ = [];
  /** Travellers waiting just inside the door for a seat (index 0 = next). */
  door_queue = [];
  tray_rack = null;
  waiter_area = null;
  /** Bus riders waiting under the BUS STOP shelter (index 0 = next aboard). */
  bus_line = [];
  /** Stats (main3 --stats): travellers who climbed down / stepped off since start
   *  (prewarmed and tutorial-injected travellers not counted), buses that stopped,
   *  unpaused sim seconds, food / galla waits summed. */
  arrivals_lorry = 0;
  arrivals_bus = 0;
  buses_stopped = 0;
  boarded_total = 0;
  /** Longest anyone in the bus line had waited when a bus opened its door. */
  bus_wait_max = 0.0;
  sim_clock = 0.0;
  food_wait_sum = 0.0;
  food_wait_n = 0;
  galla_wait_sum = 0.0;
  galla_wait_n = 0;
  /** (stats) Longest seat -> last item wait so far (main3 resets it for windows). */
  food_wait_max = 0.0;
  /** Total arrivals/min the ramp is easing toward / currently running at
   *  (travellers, lorries + buses); -1 until the first refresh. */
  arrivals_raw = -1.0;
  arrivals_target = -1.0;
  /** Debug (main3 --arrivals=N): force the ramp's raw target (travellers/min). */
  debug_arrivals_tpm = -1.0;
  /** (debug) Travellers the arrival account dropped at its cap. */
  debug_credit_lost = 0.0;
  /** (stats) Orders placed this run per order key ("chai+tandoor", "lassi+kadai"...). */
  order_counts = {};
  /** (stats, station menus) Items served this run per full dish id, and the
   *  pick-ups whose item model / serves whose bubble key did not match the
   *  ticket's dish (dish_checks = comparisons made). */
  dish_served = {};
  dish_mismatch = 0;
  dish_checks = 0;
  /** Debug (main3 --seed=N): added to the pacing seeds (tutorial and free play). */
  static debug_seed = -1;
  /** Day / night factor (DayNight): 0 = bright day. Stop buses come fuller
   *  (daynight.night_mix.bus_riders_min / _max), so fewer, at night; the
   *  arrival account is unchanged. At 0 every value is the day one exactly. */
  night_f = 0.0;

  _acc = 0.0;
  _gap = 0.0;
  _hold_t = 0.0;
  _refill_t = 0.0;
  _vpm = 6.0;             // vehicles per minute
  _rate_t = 0.0;
  _first_sale_done = false;
  _last_model = -1;
  _seat_order = [];
  /** Seated travellers whose whole order no waiter has taken yet (oldest
   *  first; _dispatch_waiters). */
  _orders = [];
  _dispatching = false;
  _dispatch_t = 0.0;
  _item_pool = {};   // model id -> Array of Node3D
  _ghost = null;
  _ghost_index = -1;
  _ghost_mat = null;
  _ghost_t = 0.0;
  _pops = [];
  _font = null;
  _bus_t = -1.0;          // reference pacing: s to the next bus (-1: not started)
  /** ARRIVAL ACCOUNT (_tick_account): travellers owed at arrivals_target, less
   *  those who arrived; the riders still expected from vehicles it called, per
   *  bay; the next account bus leaves once it holds _bus_due. */
  _credit = 0.0;
  _inflight = new Map();    // bay -> Vector2(expected riders, sim_clock when called) (int keys: a Map)
  _bus_due = 4.5;
  _was_ref = false;        // the last arrivals tick ran on the reference pacing
  _ref_over = false;       // the tutorial left its reference pacing (latched)
  /** Backlog damping, smoothed (capacity_estimate). */
  _damp = 1.0;
  /** Measured waiter seconds per whole order (taking it -> last item on the
   *  table, waits at a pass left out) per order key ("chai", "chai+tandoor"). */
  _trip_s = {};
  /** (stats) Lorry riders actually climbing down, travellers/min (exponential
   *  rate estimate, time constant LORRY_RATE_TAU). */
  _lorry_rate = -1.0;
  _avg_riders = 2.5;      // mean riders per lorry / tempo / car
  _bus_visit = -1;          // bus standing at the stop with its door open
  _bus_door = Layout3.BUS_DOOR.copy();
  _bus_board_at = 0.0;    // sim_clock when boarding may start (riders off)
  _bus_board_cd = 0.0;
  _boarding = [];   // walking the last step into the bus
  /** Pacing randomness (see TUTORIAL_SEED). */
  rng = new RandomNumberGenerator();
  /** Order randomness (menu expansion): seeded from rng's seed + ORDER_SEED_OFFSET
   *  (or randomized together with it in free play). Never use rng for orders. */
  order_rng = new RandomNumberGenerator();
  static ORDER_SEED_OFFSET = ORDER_SEED_OFFSET;
  /** Ghost build pad (menu expansion §6): the station it sells ("" = none),
   *  its node and "build:<id>" tap area. */
  _pad = null;
  _pad_id = '';
  _pad_area = null;
  _pad_poll = 0.0;
  static PAD_POLL = PAD_POLL;
  /** Stations added hidden that wait for their reveal (and the countdown). */
  _reveal_q = [];
  _reveal_wait = 0.0;
  static REVEAL_DELAY = REVEAL_DELAY;
  _free_taps = false;
  /** Round 2 step 2: the ghost waiter (show_ghost_waiter) and the wait rings. */
  static WAIT_RING_S = WAIT_RING_S;
  /** Built tables' tap box height (m; Layout3.table_tap_size() is 1.2). */
  static TABLE_TAP_H = TABLE_TAP_H;
  static RING_POLL = RING_POLL;
  static RING_COLOR = RING_COLOR;
  _ghost_waiter = null;
  _ghost_waiter_i = -1;
  _rings = new Map();       // ticket (StationNode.Ticket) -> MeshInstance3D
  _ring_pool = [];
  _ring_mat = null;
  _ring_mesh = null;
  _ring_t = 0.0;
  _ring_clock = 0.0;
  /** Tickets injected by inject_orders(): their rings show from the start. */
  _ring_now = new Map();
  _inject_until = -1.0;
  /** C3.4 (debug, --tray=N): every waiter carries N orders (0 = Game's trays). */
  debug_tray = 0;
  /** Layout variant of this scene: "roadside" | "family" (_variant()). */
  _variant_s = 'roadside';
  /** C2.1 conservation (this scene): travellers spawned, paid at a galla, left
   *  without paying; riders of vehicles that drove past for want of room. */
  _c_arrived = 0;
  _c_paid = 0;
  _c_unpaid = 0;
  _c_drove_past = 0;
  /** C2.1: fraction of a rider carried between drive-pasts (_drive_past). */
  _pass_carry = 0.0;
  /** (stats) longest door line, held plates now / most, the oldest open
   *  ticket's age (sampled every AGE_POLL s), C3.4 trips and their orders. */
  _door_max = 0;
  _held_max = 0;
  _max_age = 0.0;
  _age_t = 0.0;
  _trips_n = 0;
  _trip_orders_n = 0;
  /** C6.1 (stats): travellers seated this scene / at a hall seat; food waits
   *  (seat -> last item) at hall seats and at the other seats. */
  _seated_n = 0;
  _hall_seated_n = 0;
  _hall_fw_sum = 0.0;
  _hall_fw_n = 0;
  _road_fw_sum = 0.0;
  _road_fw_n = 0;
  /** C3.1: sim_clock until which the ramp eases up fast. */
  _fast_ease_until = -1.0;
  /** C3.1: cooks per counter the Sim last saw (station id -> int), so a cook
   *  hire (more employees on station_changed) opens the fast ease. */
  _cooks_seen = {};
  /** Core and feel wave 2 (W2-WORLD): the props (null when not built) ... */
  gate_board = null;
  hoarding = null;
  tv = null;
  shaadi_gate = null;
  region_look = null;
  hall_sign = null;
  /** ... C3.5 fans (fan_rng: never rng) ... */
  fan_rng = new RandomNumberGenerator();
  fans_arrived = 0;
  _fan_wait = {};    // the due fan not yet walked in ({} = none)
  _fan_poll = 0.0;
  /** Friend visits (docs/visits): friend guests walked in this scene, and the
   *  poll timer of _tick_friends. */
  friends_arrived = 0;
  _friend_poll = 0.0;
  /** ... and C6.4 baraat buses (s to the next one, -1 = no window seen). */
  _baraat_t = -1.0;
  _baraat_k = 0;
  baraat_buses = 0;
  baraat_guests = 0;
  baraat_passed = 0;

  constructor() {
    super();
    this.add_signals('traveller_spawned', 'traveller_reached_station', 'station_service_started', 'traveller_served',
      'traveller_reached_galla', 'galla_service_started', 'sale', 'first_sale', 'traveller_left', 'station_added',
      'galla_added', 'traveller_seated', 'ticket_started', 'item_ready', 'waiter_assigned', 'waiter_picked',
      'item_served', 'traveller_waiting', 'traveller_gave_up', 'table_added', 'waiter_added', 'vehicle_arrived',
      'bus_arrived', 'vehicle_drove_past', 'waiter_took_order');
  }

  /** No arrivals while true (tutorial). Clearing it resets the backlog so
   *  arrivals resume smoothly instead of in a burst. */
  get hold_spawns() { return this._hold_spawns_v; }
  set hold_spawns(value) {
    const release = this._hold_spawns_v && !value;
    if (release) {
      this._acc = 0.6;
      this._gap = 0.0;
      this._credit = maxf(this._credit, 0.6 * this._avg_riders);
    }
    if (value && !this._hold_spawns_v) {
      this._hold_t = 0.0;
      this._bus_t = -1.0;
    }
    this._hold_spawns_v = value;
    if (release && this.traffic != null) {
      // Vehicles already in the lot (tutorial pre-parks) unload first.
      this.traffic.unload_waiting();
    }
  }

  _ready() {
    this._variant_s = Sim._variant();
    Game.friend_scene_reset();
    Waiter.layout_variant = this._variant_s;
    if (OS.is_debug_build()) {
      for (const a of OS.get_cmdline_user_args()) {
        if (a.begins_with('--tray=')) {
          this.debug_tray = maxi(0, int(a.get_slice('=', 1)));
          print(fmt('[sim] tray forced %d', this.debug_tray));
        }
      }
    }
    if (Sim.debug_seed >= 0) {
      this.rng.seed = TUTORIAL_SEED + 101 * Sim.debug_seed;
      this.order_rng.seed = this.rng.seed + ORDER_SEED_OFFSET;
    } else if (Game.is_tutorial_done()) {
      this.rng.randomize();
      this.order_rng.randomize();
    } else {
      this.rng.seed = TUTORIAL_SEED;
      this.order_rng.seed = this.rng.seed + ORDER_SEED_OFFSET;
    }
    this.fan_rng.seed = this.rng.seed + FAN_SEED_OFFSET;
    Layout3.ghost_pad_id = '';
    this._bus_due = this._bus_mean_riders();
    if (this.auto_tutorial_hold && !bool(Game.tutorial_get('done', false))) {
      this.hold_spawns = true;
    }
    if (this.build_static_world) {
      this._build_static();
    } else if (!Game.is_built('tandoor')) {
      this._add_tandoor_lock();
    }
    this.seats_occ.resize(Layout3.seat_count_layout());
    this.seats_occ.fill(null);
    this._seat_order = this._compute_seat_order();
    this._ghost_mat = new StandardMaterial3D();
    this._ghost_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED;
    this._ghost_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA;
    this._ghost_mat.albedo_color = GHOST_COLOR;
    this._ghost_mat.cull_mode = BaseMaterial3D.CULL_DISABLED;
    if (ResourceLoader.exists(FONT_PATH)) {
      this._font = load(FONT_PATH);
    }
    this.traffic = new Traffic();
    this.traffic.name = 'Traffic';
    this.traffic.peds = this.travellers;   // same array: buses look out for people on the crossing
    this.add_child(this.traffic);
    this.traffic.vehicle_parked.connect(this.cb('_on_vehicle_parked'));
    this.traffic.vehicle_left.connect(this.cb('_on_vehicle_left'));
    this.traffic.bus_stopped.connect(this.cb('_on_bus_stopped'));
    this.traffic.bus_departed.connect(this.cb('_on_bus_departed'));
    this.traffic.pass_at_gate.connect(this.cb('_on_pass_at_gate'));
    this._build_waiter_stand();
    for (const id of this._station_order()) {
      if (id === 'chai' || Game.is_built(id)) {
        this._add_station(id, false);
      }
    }
    this._sync_gallas();
    this._sync_tables(false);
    this._sync_waiters(false);
    this._refresh_rate();
    Game.building_built.connect(this.cb('_on_building_built'));
    Game.galla_changed.connect(this.cb('_on_galla_changed'));
    Game.station_changed.connect(this.cb('_on_station_changed'));
    Game.waiter_changed.connect(this.cb('_on_waiter_changed'));
    Game.seating_changed.connect(this.cb('_on_seating_changed'));
    // C5.3 (W1-CORE's signal, reached by name: rule 5 of the build plan)
    if (Game.has_signal('signboard_changed')) {
      Game.connect('signboard_changed', this.cb('_on_signboard_changed'));
    }
    this._update_build_pad(false);
    // (W2-FIX-world: the family layout at once, lassi built or not - after a
    // move to NH 48 only chai stands, and Gopal's hall box comes only with
    // these; the family layout exists only after the tutorial, so a forced
    // --layout=family tutorial keeps the old boxes)
    if (dhas(this.stations, 'lassi') || this._pad_id === 'lassi' || (this.is_family_layout() && Game.is_tutorial_done())) {
      this._apply_free_play_taps();
    }
    if (this.build_static_world) {
      this._add_world_props();
    }
    // Dhaba growth step 3 (6 Nov): the building site while a construction runs.
    if (this.build_static_world && Game.has_signal('build_job_changed')) {
      Game.connect('build_job_changed', this.cb('_on_build_job_changed'));
      this._on_build_job_changed(str(Game.call('build_job_kind')));
    }
  }

  // ================================================================ public API
  /** The tutorial's first traveller. No arguments: he climbs down from the lorry
   *  pre-parked in Layout3.TUTORIAL_BAY and walks the normal route (lot front,
   *  zebra crossing, gate) to the nearest free seat. `at` / `path` override the
   *  start point / outside path (path must end just inside the gate). */
  spawn_scripted(at = Vector3.INF, path = [], model_id = '') {
    const mid = model_id !== '' ? model_id : CharacterRig.first_existing(SCRIPTED_MODELS);
    let slot = -1;
    let start = at;
    if (!at.is_finite()) {
      if (this.traffic != null) {
        slot = this.traffic.tutorial_slot();
      }
      start = slot >= 0 ? this.traffic.rider_door(slot) : Layout3.SPAWN;
    }
    const t = this._make_traveller(start, mid);
    t.scripted = true;
    if (slot >= 0) {
      t.home_slot = slot;
      t.home_visit = this.traffic.rider_visit(slot);
      this.traffic.add_riders(slot, t.home_visit, 1);
    }
    const p = !path.is_empty() ? path : Layout3.entry_path(start);
    t.walk_in(p, 0.0, slot >= 0);
    this.scripted_traveller = t;
    return t;
  }

  /** Tutorial transfer: n travellers who already sat, ate and stood up appear
   *  standing in galla 1's line, their price locked at the current menu (sum of
   *  the built stations' prices). They count as served (ref: 7/20 at 80 s) when
   *  `count_served` (the Director passes false on a relaunch into the transfer). */
  inject_galla_queue(n = 5, count_served = true) {
    if (this.gallas.is_empty()) {
      this._sync_gallas();
    }
    if (this.gallas.is_empty()) {
      return;
    }
    const g = this.gallas[0];
    let basket = 0.0;
    // The first option of each menu group (chai, + roti once the tandoor is built).
    for (const grp of Game.order_groups()) {
      const opts = Game.order_options(grp);
      if (!opts.is_empty() && dhas(this.stations, opts[0])) {
        basket += Game.price(opts[0]);
      }
    }
    if (basket <= 0.0) {
      basket = Game.price('chai');
    }
    const last = this.get_station('chai');
    for (let _k = 0; _k < n; _k++) {
      const t = this._make_traveller(g.pay_spot, '');
      t.basket_total = basket;
      t.last_station = last;
      if (this.traffic != null) {
        const slot = this.traffic.take_rider(1);
        if (slot >= 0) {
          t.home_slot = slot;
          t.home_visit = this.traffic.rider_visit(slot);
        }
      }
      t.begin_galla(g, []);
      g.inject(t);
      t.pop_in();
    }
    if (n > 0 && count_served) {
      Game.task_event('served', { 'station': last != null ? last.id : 'chai', 'count': n });
    }
  }

  /** Returning players: n travellers already on their way in (spread along the
   *  crossing) so the dhaba is not empty for the first seconds. Nobody appears
   *  on the road in front of a vehicle (2026-10-22): unless the crossing is
   *  quiet (Traffic.crossing_quiet - always at the start: no traffic is placed
   *  near it), they appear just inside the near kerb instead, a little apart
   *  (the tutorial's seats nudge calls this in the middle of the traffic). */
  prewarm(n = 6) {
    const on_road = this.traffic == null || this.traffic.crossing_quiet();
    for (let k = 0; k < n; k++) {
      const t = this._make_traveller(Layout3.FAR_IN, '');
      if (this.traffic != null) {
        const slot = this.traffic.take_rider(1);
        if (slot >= 0) {
          t.home_slot = slot;
          t.home_visit = this.traffic.rider_visit(slot);
        }
      }
      const pts = Layout3.entry_path();
      const u = this.rng.randf();
      const jx = new Vector3(this.rng.randf_range(-0.12, 0.12), 0.0, 0.0);
      if (on_road) {
        t.position = Layout3.FAR_IN.lerp(Layout3.NEAR_IN, u).add(jx);
        pts.remove_at(0);
        t.walk_in(pts, float(k) * 0.2);
      } else {
        t.position = Layout3.NEAR_IN.lerp(Layout3.DOOR_I, u * 0.6).add(jx);
        pts.remove_at(0);
        pts.remove_at(0);
        t.walk_in(pts, float(k) * 0.5);
      }
    }
  }

  get_station(id) {
    if (dhas(this.stations, id)) {
      const st = this.stations[id];
      return st;
    }
    return null;
  }

  get_galla(i) {
    if (i >= 0 && i < this.gallas.size()) {
      return this.gallas[i];
    }
    return null;
  }

  get_waiter(i) {
    if (i >= 0 && i < this.waiters.size()) {
      return this.waiters[i];
    }
    return null;
  }

  /** Floor centre of table set i (built or not) - TableTag / UiRoot read this. */
  table_position(i) {
    return Layout3.table_pos(i);
  }

  /** The traveller's walk home after the gate: along the lot front to his
   *  vehicle's door (if it is still parked), else to the walkway under the board. */
  home_tail(t) {
    if (t.bus_rider) {
      // Over the crossing and along the far shoulder to the shelter; there
      // Sim gives him his place in the bus line (on_traveller_at_bus_stop).
      const out_b = [];
      out_b.append(Layout3.BUS_JOIN.add(new Vector3(0.0, 0.0, this.rng.randf_range(-0.08, 0.08))));
      return out_b;
    }
    if (this.traffic != null && t.home_slot >= 0 && this.traffic.is_visit_parked(t.home_slot, t.home_visit)) {
      const door = this.traffic.rider_door(t.home_slot).add(
        new Vector3(this.rng.randf_range(-0.06, 0.06), 0.0, this.rng.randf_range(0.0, 0.12)));
      return Layout3.lot_path_to(door);
    }
    const out = [];
    out.append(new Vector3(Layout3.FAR_OUT.x, 0.0, Layout3.LOT_WALK_Z));
    out.append(Layout3.SPAWN.add(new Vector3(this.rng.randf_range(-0.4, 0.4), 0.0, this.rng.randf_range(0.0, 0.3))));
    return out;
  }

  /** A traveller reached his vehicle / the walkway (just before he vanishes),
   *  or a bus rider climbed aboard. */
  traveller_home(t) {
    if (t.bus_rider) {
      this._boarding.erase(t);
      this.boarded_total += 1;
      if (this.traffic != null) {
        this.traffic.bus_boarded(t.home_visit);
      }
      return;
    }
    if (this.traffic != null && t.home_slot >= 0) {
      this.traffic.rider_back(t.home_slot, t.home_visit);
    }
    t.home_slot = -1;
  }

  /** A bus rider is back over the crossing: his place in the shelter's line
   *  (or straight to the door when a bus is boarding). */
  on_traveller_at_bus_stop(t) {
    if (this.bus_line.has(t) || this._boarding.has(t)) {
      return;
    }
    this.bus_line.append(t);
    t.bus_wait_since = this.sim_clock;
    if (this._bus_visit >= 0 && this.traffic != null && this.traffic.bus_accepting(this._bus_visit)) {
      this.traffic.bus_expect(this._bus_visit, 1);
    }
    t.wait_for_bus(this._bus_slot(this.bus_line.size() - 1), Layout3.BUS_WAIT_LOOK);
  }

  /** A bus stands at the stop with its door open. */
  bus_boarding() {
    return this._bus_visit >= 0;
  }

  /** Passengers on their last step into the bus right now. */
  bus_boarding_count() {
    return this._boarding.size();
  }

  /** Seconds the head of the bus line has waited (0 when nobody waits). */
  bus_wait_oldest() {
    let m = 0.0;
    for (const t of this.bus_line) {
      if (is_instance_valid(t)) {
        m = maxf(m, this.sim_clock - t.bus_wait_since);
      }
    }
    return m;
  }

  // ================================================================ stats (Game / UI duck-type these)
  travellers_inside() {
    let n = 0;
    for (const t of this.travellers) {
      if (t.is_inside()) {
        n += 1;
      }
    }
    return n;
  }

  /** TRUCK PARKING usage 0..1 = bays in use (reserved, parked, leaving) / bays. */
  parking_usage() {
    if (this.traffic == null || this.traffic.bay_count() <= 0) {
      return 0.0;
    }
    return clampf(float(this.traffic.bays_in_use()) / float(this.traffic.bay_count()), 0.0, 1.0);
  }

  /** Current mean line per galla (waiting + paying). */
  avg_galla_line() {
    if (this.gallas.is_empty()) {
      return 0.0;
    }
    let n = 0;
    for (const g of this.gallas) {
      n += g.line_count();
    }
    return float(n) / float(this.gallas.size());
  }

  galla_line(i) {
    const g = this.get_galla(i);
    return g != null ? g.queue_length() : 0;
  }

  /** Seats in the built table sets. */
  seats_total() {
    return this.tables_built * Layout3.SEATS_PER_TABLE;
  }

  /** 5 Nov: a traveller who has eaten may linger in his seat (seated idles) only
   *  while the road follows the dhaba, nobody waits at the door, at least
   *  LINGER_SPARE seats are free, and fewer than traffic.linger.full of the
   *  seats are in use. Lingerers stay in state EATING, so _seats_freeing()
   *  counts them and the arrival room and the room rate never wait for them.
   *  A door line releases as many lingerers as wait there (less those already
   *  standing up), the longest-lingering first (_tick_linger_release). */
  linger_ok() {
    if (!Game.road_follows() || this._ref_pacing() || !this.door_queue.is_empty()) {
      return false;
    }
    const total = this.seats_total();
    if (total <= 0 || this.seats_free() < LINGER_SPARE) {
      return false;
    }
    return float(this.seats_in_use()) < float(total) * float(Game.linger_cfg()['full']);
  }

  /** 5 Nov: one lingerer stands up per traveller waiting at the door (less the
   *  seated travellers already standing up), longest lingering first, so a full
   *  bus at the door frees just the seats it needs. */
  _tick_linger_release() {
    if (this.door_queue.is_empty()) {
      return;
    }
    let standing = 0;
    const lingerers = [];
    for (const v of this.seats_occ) {
      if (!is_instance_valid(v)) {
        continue;
      }
      const t = v;
      if (t.state === Traveller.S.STANDING) {
        standing += 1;
      } else if (t.is_lingering()) {
        lingerers.append(t);
      }
    }
    const need = this.door_queue.size() - standing;
    if (need <= 0 || lingerers.is_empty()) {
      return;
    }
    lingerers.sort_custom((a, b) => a.linger_left() < b.linger_left());
    for (let i = 0; i < mini(need, lingerers.size()); i++) {
      lingerers[i].stop_lingering();
    }
  }

  /** Travellers lingering after eating now (debug / [stats]). */
  lingering_count() {
    let n = 0;
    for (const v of this.seats_occ) {
      if (is_instance_valid(v) && v.is_lingering()) {
        n += 1;
      }
    }
    return n;
  }

  /** 5 Nov: how long a traveller lingers (traffic.linger min_s..max_s; Sim.rng,
   *  so a seed replays); 0 when lingering is not allowed now. */
  linger_time() {
    if (!this.linger_ok()) {
      return 0.0;
    }
    const c = Game.linger_cfg();
    return this.rng.randf_range(float(c['min_s']), maxf(float(c['min_s']), float(c['max_s'])));
  }

  /** Seats taken or reserved by a traveller walking to them. */
  seats_in_use() {
    let n = 0;
    const m = mini(this.seats_total(), this.seats_occ.size());
    for (let s = 0; s < m; s++) {
      if (this.seats_occ[s] != null) {
        n += 1;
      }
    }
    return n;
  }

  seats_free() {
    return this.seats_total() - this.seats_in_use();
  }

  /** Travellers waiting at the door for a seat (Game + the Seats-full pill). */
  seats_waiting() {
    return this.door_queue.size();
  }

  door_waiting_count() {
    return this.door_queue.size();
  }

  // ================================================================ core and feel API (W1-WORLDA, plan 2.3)
  /** C2.1: travellers the dhaba can still take in now: free seats + seats
   *  about to free up (_seats_freeing) + the door line's places
   *  (DOOR_LINE_PLACES) - the door line - arrivals_incoming(). */
  arrival_room() {
    return this.seats_free() + this._seats_freeing() + DOOR_LINE_PLACES - this.door_queue.size() - this.arrivals_incoming();
  }

  /** C2.1: seated travellers who stand up within seconds: eating, or every
   *  item still owed to them already on a waiter's tray or being fetched. The
   *  riders counted in arrivals_incoming() reach the door 5 to 25 s from now,
   *  so with only the seats free this instant (and door_line_max 4) the gate
   *  held a seat-bound dhaba ~20 % under its arrivals (measured; build notes
   *  W1-WORLDA). A waiter counts once: a tray bundle (up to 3 orders taken at
   *  once, served one stop after another, then eaten) frees one seat soon (his
   *  next stop), as a tray-1 order does; counting the whole bundle let the door
   *  line grow past its 7 places. */
  _seats_freeing() {
    let n = 0;
    const counted = new Map();   // (Waiter keys)
    const m = mini(this.seats_total(), this.seats_occ.size());
    for (let s = 0; s < m; s++) {
      const v = this.seats_occ[s];
      if (!is_instance_valid(v)) {
        continue;
      }
      const t = v;
      if (t.state === Traveller.S.EATING || t.state === Traveller.S.STANDING) {
        n += 1;
        continue;
      }
      if (t.state !== Traveller.S.SEATED || t.tickets.is_empty()) {
        continue;
      }
      let taken = true;
      let w = null;
      for (const tv of t.tickets) {
        const tk = tv;
        if (tk != null && tk.state < StationNode.TK.SERVED) {
          if (tk.waiter == null) {
            taken = false;
            break;
          }
          if (is_instance_valid(tk.waiter)) {
            w = tk.waiter;
          }
        }
      }
      if (taken && (w == null || !dhas(counted, w))) {
        if (w != null) {
          dset(counted, w, true);
        }
        n += 1;
      }
    }
    return n;
  }

  /** C2.1: travellers on their way in (walking in from a vehicle or the bus
   *  stop, or about to step down) + riders of vehicles already called (not
   *  parked / at the stop yet). */
  arrivals_incoming() {
    let n = 0;
    for (const t of this.travellers) {
      if (is_instance_valid(t) && t.state === Traveller.S.ARRIVING) {
        n += 1;
      }
    }
    if (this.traffic != null) {
      n += ceili(this.traffic.en_route_riders(this._avg_riders) - 0.01);
    }
    return n;
  }

  /** C3.1: world position of the plate that has waited longest for a waiter
   *  (READY on a pass or a plate stool, nobody coming); Vector3.INF when none. */
  oldest_waiting_plate() {
    let best = null;
    for (const sv of dvalues(this.stations)) {
      const st = sv;
      for (const tk of this._waiting_plates(st)) {
        if (best == null || tk.ready_at < best.ready_at) {
          best = tk;
        }
      }
    }
    if (best == null) {
      return Vector3.INF;
    }
    return best.item.global_position;
  }

  /** C2.3: plates held on the plate stools now (pass full), and the most seen. */
  held_plates() {
    let n = 0;
    for (const sv of dvalues(this.stations)) {
      n += Sim._held_of(sv).size();
    }
    return n;
  }

  held_plates_max() {
    return this._held_max;
  }

  /** C2.1: the longest door line this scene. */
  door_line_max_seen() {
    return this._door_max;
  }

  /** C3.4: mean orders (travellers) per waiter trip this scene (1.0 before any). */
  trip_orders_mean() {
    if (this._trips_n <= 0) {
      return 1.0;
    }
    return float(this._trip_orders_n) / float(this._trips_n);
  }

  /** C2.8: walks home from away (all waiters, this scene). */
  home_walks() {
    let n = 0;
    for (const w of this.waiters) {
      n += w.home_walks();
    }
    return n;
  }

  /** C6.1: travellers seated at a hall seat / at any seat this scene. */
  hall_seated_total() {
    return this._hall_seated_n;
  }

  seated_total_scene() {
    return this._seated_n;
  }

  /** C6.1: mean food wait (seat -> last item, s) at hall seats / other seats
   *  this scene (0 before any). */
  hall_food_wait_mean() {
    return this._hall_fw_n > 0 ? this._hall_fw_sum / float(this._hall_fw_n) : 0.0;
  }

  road_food_wait_mean() {
    return this._road_fw_n > 0 ? this._road_fw_sum / float(this._road_fw_n) : 0.0;
  }

  /** C2.1: {arrived, paid, inside, left_unpaid, drove_past} this scene.
   *  arrived = paid + inside + left_unpaid holds unless a traveller vanished. */
  conservation() {
    let inside = 0;
    for (const t of this.travellers) {
      if (is_instance_valid(t) && !t.has_meta('_cons')) {
        inside += 1;
      }
    }
    return { 'arrived': this._c_arrived, 'paid': this._c_paid, 'inside': inside, 'left_unpaid': this._c_unpaid,
      'drove_past': this._c_drove_past };
  }

  /** The oldest open ticket's age (s; sampled every AGE_POLL s), this scene. */
  max_ticket_age() {
    return this._max_age;
  }

  /** Orders served so far (all waiters, this scene). */
  orders_served() {
    let n = 0;
    for (const w of this.waiters) {
      n += w.orders_done;
    }
    return n;
  }

  _exit_tree() {
    if (!OS.is_debug_build()) {
      return;
    }
    const c = this.conservation();
    print(fmt('[sim] conservation arrived %d paid %d inside %d left_unpaid %d drove_past %d', int(c['arrived']),
      int(c['paid']), int(c['inside']), int(c['left_unpaid']), int(c['drove_past'])));
    this._sample_ticket_age();
    print(fmt('[sim] max ticket age %.1f', this._max_age));
    print(fmt('[sim] door line max %d', this._door_max));
    print(fmt('[sim] home walks %d per %d orders', this.home_walks(), this.orders_served()));
    print(fmt('[sim] trip orders %.2f (%d trips)', this.trip_orders_mean(), this._trips_n));
    if (this._variant_s === 'family') {
      print(fmt('[sim] hall seated %d of %d | hall food %.1f s road food %.1f s', this._hall_seated_n, this._seated_n,
        this.hall_food_wait_mean(), this.road_food_wait_mean()));
    }
    if (this.fans_arrived > 0 || this.baraat_buses > 0 || this.baraat_passed > 0) {
      print(fmt('[sim] fans %d | baraat buses %d guests %d drove past %d', this.fans_arrived, this.baraat_buses,
        this.baraat_guests, this.baraat_passed));
    }
  }

  /** Layout variant: "family" with --layout=family (debug), else Game's
   *  layout_variant() (W1-CORE, reached by name), else "roadside". */
  static _variant() {
    if (OS.is_debug_build() && OS.get_cmdline_user_args().has('--layout=family')) { // lint-ok: dict-has
      return 'family';
    }
    if (Game.has_method('layout_variant')) {
      return str(Game.call('layout_variant'));
    }
    return 'roadside';
  }

  is_family_layout() {
    return this._variant_s === 'family';
  }

  /** C6.1: a seat at a hall table (family layout, table sets 2-4). */
  _is_hall_seat(s) {
    if (this._variant_s !== 'family' || s < 0) {
      return false;
    }
    const ti = Layout3.seat_table(s);
    return ti >= HALL_TABLE_FIRST && ti <= HALL_TABLE_LAST;
  }

  /** C3.4: 0 store, 1 courtyard, 2 hall (by the seat's x). */
  static _seat_area(s) {
    if (s < 0) {
      return -1;
    }
    const x = Layout3.seat_pos(s).x;
    if (x < AREA_STORE_X) {
      return 0;
    }
    return x < AREA_HALL_X ? 1 : 2;
  }

  /** C2.3: a station's held tickets (StationNode.held_tickets, W1-WORLDB; read
   *  by name: [] when the property does not exist). */
  static _held_of(st) {
    if (st == null || !is_instance_valid(st)) {
      return [];
    }
    const v = st.get('held_tickets');
    return Array.isArray(v) ? v : [];
  }

  /** Plates of `st` waiting for a waiter: READY, item shown, nobody coming
   *  (pass slots, then held plates). */
  _waiting_plates(st) {
    const out = [];
    for (const v of st.pass_items) {
      const tk = v instanceof StationNode.Ticket ? v : null;
      if (tk != null && tk.state === StationNode.TK.READY && tk.waiter == null && tk.item != null && is_instance_valid(tk.item)) {
        out.append(tk);
      }
    }
    for (const v of Sim._held_of(st)) {
      const tk2 = v instanceof StationNode.Ticket ? v : null;
      if (tk2 != null && tk2.state === StationNode.TK.READY && tk2.waiter == null && tk2.item != null
          && is_instance_valid(tk2.item) && !out.has(tk2)) {
        out.append(tk2);
      }
    }
    return out;
  }

  /** The oldest open (not yet served) ticket's age, into _max_age. */
  _sample_ticket_age() {
    const now = Traveller.now_s();
    for (const v of this.seats_occ) {
      if (!is_instance_valid(v)) {
        continue;
      }
      const t = v;
      for (const tv of t.tickets) {
        const tk = tv;
        if (tk != null && tk.state < StationNode.TK.SERVED) {
          this._max_age = maxf(this._max_age, now - tk.created_at);
        }
      }
    }
  }

  /** C2.1: a would-be arrival of `riders` (mean) drives past (Traffic sends
   *  it; false only without Traffic). Reports it to Game (report_passed_by, by
   *  name) and counts it (conservation) now. The HUD's cue (vehicle_drove_past)
   *  waits for the vehicle to reach the gate: _on_pass_at_gate. */
  _drive_past(riders, kind) {
    if (this.traffic == null) {
      return false;
    }
    const room = this.arrival_room();
    // Whole riders that add up to the mean riders the account spends (2.52 a
    // pass reports 2 or 3, never always 3); no rng, so no draw moves.
    const n = maxi(1, floori(this._pass_carry + riders + 0.0001));
    if (!this.traffic.drive_past(n, kind)) {
      return false;
    }
    this._pass_carry += riders - float(n);
    const k = this.traffic.last_pass_kind;
    this._c_drove_past += n;
    if (Game.has_method('report_passed_by')) {
      Game.call('report_passed_by', n, k);
    }
    if (OS.is_debug_build()) {
      print(fmt('[sim] pass sent: %s %d (room %d)', k, n, room));
    }
    return true;
  }

  /** C2.7 (W4-FIX-world): a vehicle sent by _drive_past reached the gate it does
   *  not stop at (Traffic.pass_at_gate, as it honks there; it spawns off camera
   *  7 to 20 s upstream). The caption and the gate tag (vehicle_drove_past,
   *  3 s) flash now, while it passes on screen, and only when the seats board
   *  beside the tag backs "seats full": every seat taken (the board's FULL) or
   *  a door line standing. Otherwise the cue is dropped: the room gate also
   *  counts riders still on their way in, so the board can read 0/8. The pass
   *  itself was counted when it was sent (report_passed_by, the conservation
   *  line). Prints "[sim] drove past: <kind> <n> ..." with each cue (G-road
   *  pairs it with its "[hud] road:" caption) or "[sim] drive-past cue dropped". */
  _on_pass_at_gate(kind, riders) {
    const door = this.door_queue.size();
    if (this.seats_free() > 0 && door === 0) {
      if (OS.is_debug_build()) {
        print(fmt('[sim] drive-past cue dropped: %s %d (seats %d/%d, door 0)', kind, riders, this.seats_in_use(),
          this.seats_total()));
      }
      return;
    }
    this.vehicle_drove_past.emit(kind, riders);
    if (OS.is_debug_build()) {
      print(fmt('[sim] drove past: %s %d (room %d, seats %d/%d, door %d)', kind, riders, this.arrival_room(),
        this.seats_in_use(), this.seats_total(), door));
    }
  }

  /** C2.1: room for a vehicle of `riders` mean riders right now (the mean
   *  rounded down: one rider more than the room just waits in the door line,
   *  which has 7 places and loses nobody). */
  _room_for(riders) {
    return this.arrival_room() >= maxi(1, floori(riders + 0.001));
  }

  /** C4.1 (the tutorial's seats beat, W3-TUT): fills every free seat at once
   *  (travellers pop in at the seat and order, like inject_orders) and puts
   *  `door_n` travellers just inside the gate on the door-line slots. Fixed
   *  models (FILL_MODELS in turn), no draw on rng or Traffic.rng. Returns how
   *  many it placed. They walk home to the walkway (no vehicle waits for them).
   *  W4-WORLD (lead decision 9, W3-FIX-tut handoff 1): every free seat still
   *  fills, so the riders already on their way in (arrivals_incoming()) beyond
   *  the seats about to free (_seats_freeing()) can only join the door line.
   *  When they fill its DOOR_LINE_PLACES by themselves (a resumed tutorial:
   *  the dhaba restarts empty with ~9 riders called), the gate gets one
   *  traveller more than the seats about to free, not `door_n`: those riders
   *  reach the door 5 to 25 s from now, while the freeing seats empty within
   *  seconds and take the gate's first travellers. So the seats beat still has
   *  its line at once, and keeps it until the riders arrive (W4-FIX-world: with
   *  one gate traveller on a busy dhaba he took the first seat that freed, the
   *  line was gone, and a refill pushed LT1 past free + 8 s). The resumed
   *  empty dhaba (nothing freeing) still gets one. Otherwise the gate keeps
   *  `door_n` (fewer broke the seats beat's 8 s bar at 30 fps, seed 41: the
   *  one at the gate took a seat that freed, and the line was gone). And no
   *  gate traveller pops in on a near villager beside his slot
   *  (Traffic.villager_beside): the fill stops at that slot. */
  fill_for_seats_beat(door_n) {
    const asked = door_n;
    const incoming = this.arrivals_incoming();
    const freeing = this._seats_freeing();
    const line_bound = maxi(incoming - freeing, 0);
    if (this.door_queue.size() + line_bound >= DOOR_LINE_PLACES) {
      door_n = mini(door_n, 1 + freeing);
    }
    let seated = 0;
    let k = 0;
    while (true) {
      const s = this._find_free_seat();
      if (s < 0) {
        break;
      }
      const t = this._make_traveller(Layout3.seat_approach(s), this._fill_model(k));
      k += 1;
      this.seats_occ[s] = t;
      const ap = Layout3.seat_approach(s);
      t.place_at(ap, Layout3.seat_facing(s));
      t.pop_in();
      t.go_to_seat(s, [ap]);
      seated += 1;
    }
    let at_gate = 0;
    let held = -1;
    const nd = maxi(0, door_n);
    for (let _i = 0; _i < nd; _i++) {
      const i = this.door_queue.size();
      const pos = Layout3.door_wait_slot(i);
      if (this.traffic != null && this.traffic.villager_beside(pos)) {
        held = i;
        break;
      }
      const t2 = this._make_traveller(pos, this._fill_model(k));
      k += 1;
      t2.place_at(pos, Layout3.door_wait_look(i));
      t2.pop_in();
      this.door_queue.append(t2);
      t2.wait_at_door(pos, Layout3.door_wait_look(i));
      this.traveller_waiting.emit(t2);
      at_gate += 1;
    }
    this._door_max = maxi(this._door_max, this.door_queue.size());
    if (OS.is_debug_build()) {
      let why = '';
      if (door_n !== asked) {
        why += fmt(' (%d asked, %d riders on the way, %d for the line)', asked, incoming, line_bound);
      }
      if (held >= 0) {
        why += fmt(' (stopped at slot %d: a villager beside it)', held);
      }
      print(fmt('[sim] seats fill: %d seated, %d at the gate%s', seated, at_gate, why));
    }
    return seated + at_gate;
  }

  _fill_model(k) {
    return CharacterRig.first_existing(FILL_MODELS[k % FILL_MODELS.size()]);
  }

  // ================================================================ arrivals
  _process(delta) {
    this._tick_rings(delta);
    if (this._ghost != null || this._pad != null || this._ghost_waiter != null) {
      this._ghost_t += delta;
      this._ghost_mat.albedo_color = new Color(GHOST_COLOR.r, GHOST_COLOR.g, GHOST_COLOR.b, GHOST_COLOR.a + sin(this._ghost_t * 3.0) * 0.08);
    }
    this._tick_reveal(delta);
    if (this._pad_id === '') {
      this._pad_poll -= delta;
      if (this._pad_poll <= 0.0) {
        this._pad_poll = PAD_POLL;
        this._update_build_pad();
      }
    }
    if (Game.sim_paused) {
      return;
    }
    this.sim_clock += delta;
    this._age_t += delta;
    if (this._age_t >= AGE_POLL) {
      this._age_t = 0.0;
      this._sample_ticket_age();
    }
    this._tick_door_line(delta);
    this._tick_linger_release();
    this._tick_dispatch(delta);
    this._rate_t -= delta;
    if (this._rate_t <= 0.0) {
      this._rate_t = RATE_REFRESH;
      this._refresh_rate();
    }
    this._ease_rate(delta);
    // (the baraat bus first: when it is due it takes the stop before the
    // account's next bus, which comes every ~25 s at full capacity)
    this._tick_baraat(delta);
    this._tick_buses(delta);
    this._tick_fans(delta);
    this._tick_friends(delta);
    this._tick_help();
    if (this.hold_spawns) {
      // The failsafe only covers a missing / finished Director: a player who
      // idles on an early tutorial line keeps the dhaba to the first traveller.
      const d = Refs.director;
      if (d == null || !d.has_method('in_chain') || !bool(d.call('in_chain'))) {
        this._hold_t += delta;
        if (this._hold_t >= HOLD_FAILSAFE) {
          push_warning('Sim: hold_spawns failsafe released arrivals');
          this.hold_spawns = false;
        }
      }
      return;
    }
    if (this.traffic == null) {
      return;
    }
    this._gap -= delta;
    const ref = this._ref_pacing();
    if (ref) {
      this._tick_ref_lorries(delta);
    } else {
      if (this._was_ref) {
        this._credit = 0.0;      // reference pacing -> ramp (late in the tutorial)
        dclear(this._inflight);
      }
      this._tick_account(delta);
    }
    this._was_ref = ref;
  }

  /** True while the tutorial runs on the reference pacing its beats are timed
   *  to (fixed travellers_per_min): the KAAM claim that opens its ad chain
   *  ("pour 20 cups") waits for arrivals. The ramp takes over once that claim is
   *  assured by travellers already on their way (_tutorial_claim_covered, free
   *  phase), at the latest when the Director reaches traffic
   *  "ramp_tutorial_from" (default its ad chain, "ad_deal"; an unknown step =
   *  the whole tutorial on the reference pacing). */
  _ref_pacing() {
    if (this.debug_arrivals_tpm > 0.0 || Game.is_tutorial_done()) {
      return false;
    }
    if (!bool(Game.traffic_value('ramp_enabled', true))) {
      return true;
    }
    if (this._ref_over) {
      return false;
    }
    const from = TUTORIAL_STEPS.gfind(str(Game.traffic_value('ramp_tutorial_from', 'ad_deal')));
    if (from < 0) {
      return true;
    }
    if (TUTORIAL_STEPS.gfind(str(Game.tutorial_get('step', 'intro'))) >= from) {
      this._ref_over = true;
      return false;
    }
    return true;
  }

  /** Free phase of the tutorial: every open "served" KAAM task's missing items
   *  are covered by travellers already coming (on the way in, at the door,
   *  sitting down, or seated and not yet cooked for, plus riders of vehicles
   *  still driving in) with traffic "ramp_tutorial_margin" to spare - or a task
   *  is already done. Then the claim no longer waits for new arrivals. */
  _tutorial_claim_covered() {
    if (str(Game.tutorial_get('step', '')) !== 'free') {
      return false;
    }
    const need = {};     // station id -> items still missing
    for (const v of Game.tasks) {
      if (!is_dict(v)) {
        continue;
      }
      const td = v;
      if (bool(dget(td, 'done', false))) {
        return true;
      }
      if (str(dget(td, 'kind', '')) !== 'served') {
        continue;
      }
      const st = str(dget(td, 'station', ''));
      need[st] = maxf(float(dget(need, st, 0.0)), float(dget(td, 'target', 0.0)) - float(dget(td, 'progress', 0.0)));
    }
    if (dempty(need)) {
      return false;
    }
    let coming = this.traffic != null ? this.traffic.en_route_riders(this._avg_riders) : 0.0;
    for (const t of this.travellers) {
      if (!is_instance_valid(t)) {
        continue;
      }
      if (t.state === Traveller.S.ARRIVING || t.state === Traveller.S.DOOR_WAIT || t.state === Traveller.S.TO_SEAT
          || t.state === Traveller.S.SITTING) {
        coming += 1.0;
      }
    }
    const margin = this._bus_value('ramp_tutorial_margin', RAMP_TUTORIAL_MARGIN);
    for (const st of dkeys(need)) {
      let have = coming;
      for (const t of this.travellers) {
        if (!is_instance_valid(t) || t.state !== Traveller.S.SEATED) {
          continue;
        }
        for (const tv of t.tickets) {
          const tk = tv;
          if (tk != null && (st === '' || tk.station_id === st) && tk.state <= StationNode.TK.COOKING) {
            have += 1.0;
          }
        }
      }
      if (have < float(need[st]) + margin) {
        return false;
      }
    }
    return true;
  }

  /** Reference pacing (see _ref_pacing): the bays at (travellers_per_min - the
   *  buses' share) / mean riders vehicles per minute, a freed bay refilled after
   *  REFILL_DELAY; buses on a fixed timer (_tick_buses). */
  _tick_ref_lorries(delta) {
    if (this._refill_t > 0.0) {
      this._refill_t -= delta;
      if (this._refill_t <= 0.0 && this.traffic.free_bays() > 0) {
        this.traffic.request_arrival();
        this._gap = maxf(this._gap, ARRIVAL_GAP);
      }
    }
    this._acc = minf(this._acc + delta * this._vpm / 60.0, ACC_CAP);
    if (this._acc < 1.0 || this._gap > 0.0) {
      return;
    }
    this._acc -= 1.0;
    this._gap = ARRIVAL_GAP;
    this.traffic.request_arrival();
  }

  /** ARRIVAL ACCOUNT (free play; the tutorial from "ramp_tutorial_from" on):
   *  owed travellers (_credit) grow at arrivals_target per minute and every
   *  arrival takes its riders out. A lorry / tempo / car is called for a free
   *  bay once the account, less the riders of vehicles already called, holds a
   *  vehicle's mean riders; a bus once it holds a busload (_tick_buses). The
   *  bays take what they can and the buses bring the rest: a bay drought comes
   *  back as a bus, never as a catch-up burst (the account is capped at two
   *  busloads beyond the riders already called). */
  _tick_account(delta) {
    let cap = float(this._bus_load_max()) * 2.0;
    cap += this._inflight_riders();     // (the riders of vehicles already called are spoken for)
    const c1 = this._credit + delta * maxf(0.0, this.arrivals_target) / 60.0;
    if (c1 > cap) {
      this.debug_credit_lost += c1 - cap;
    }
    this._credit = minf(c1, cap);
    if (this._gap > 0.0) {
      return;
    }
    if (this._credit - this._inflight_riders() < this._avg_riders) {
      return;
    }
    if (!this._room_for(this._avg_riders)) {
      // C2.1: no room for its riders. The account holds them while it can (a
      // seat or a door-line place frees within seconds when the line just
      // bunched up); once it is full - they would be dropped at its cap -
      // the vehicle it cannot call drives past instead (also while every
      // bay is taken: buses bring only what the room takes).
      if (this._credit >= cap - this._avg_riders - 0.001 && this._drive_past(this._avg_riders, '')) {
        this._credit -= this._avg_riders;
        this._gap = ARRIVAL_GAP;
      }
      return;
    }
    if (this.traffic.free_bays() <= 0) {
      return;
    }
    if (this.traffic.request_arrival()) {
      dset(this._inflight, this.traffic.last_request_bay, new Vector2(this._avg_riders, this.sim_clock));
      this._gap = ARRIVAL_GAP;
    }
  }

  /** Riders still expected from vehicles the account called (not parked yet). */
  _inflight_riders() {
    let s = 0.0;
    let stale = false;
    for (const k of dkeys(this._inflight)) {
      const e = dget(this._inflight, k);
      if (this.sim_clock - e.y > INFLIGHT_MAX) {
        stale = true;
      } else {
        s += e.x;
      }
    }
    if (stale) {
      for (const k of dkeys(this._inflight)) {
        if (this.sim_clock - dget(this._inflight, k).y > INFLIGHT_MAX) {
          derase(this._inflight, k);     // failsafe: never parked
        }
      }
    }
    return s;
  }

  /** ARRIVAL RAMP: re-reads the dhaba's serving capacity (capacity_estimate)
   *  into arrivals_raw; arrivals_target eases toward it (_ease_rate). Also
   *  smooths the backlog damping and works out the reference pacing's lorry
   *  rate. */
  _refresh_rate() {
    if (!this._ref_over && !Game.is_tutorial_done() && this._tutorial_claim_covered()) {
      this._ref_over = true;
    }
    let cap = this.capacity_estimate();
    const k = 1.0 - exp(-RATE_REFRESH / maxf(0.5, this._bus_value('ramp_backlog_tau_s', RAMP_BACKLOG_TAU)));
    this._damp = lerpf(this._damp, float(cap['damp_now']), k);
    cap = this.capacity_estimate();
    this.arrivals_raw = float(cap['target']);
    this._avg_riders = maxf(1.0, Game.avg_riders_per_vehicle());
    if (this.arrivals_target < 0.0 || this.hold_spawns) {
      // Nothing is arriving yet: start right at the current capacity.
      this.arrivals_target = this.arrivals_raw;
    }
    // Reference pacing: what the bays get besides the fixed bus timer.
    const tpm = Game.travellers_per_min();
    const bus_tpm = this._bus_mean_riders() * 60.0 / maxf(5.0, this._bus_value('tutorial_bus_interval_s', BUS_INTERVAL_REF));
    this._vpm = maxf(tpm * 0.25, tpm - bus_tpm) / this._avg_riders;
  }

  /** Smooth change toward a new capacity: buying a waiter or a table set ramps
   *  arrivals up with time constant traffic "ramp_ease_s" (~20 s, never a
   *  burst); a drop (the tandoor doubles every order, the kitchen falls behind)
   *  takes effect within "ramp_ease_down_s". */
  _ease_rate(delta) {
    if (this.arrivals_raw < 0.0) {
      return;
    }
    const up = this.arrivals_raw > this.arrivals_target;
    let tau = maxf(0.5, this._bus_value(up ? 'ramp_ease_s' : 'ramp_ease_down_s', up ? RAMP_EASE : RAMP_EASE_DOWN));
    if (up && this.sim_clock < this._fast_ease_until) {
      tau = minf(tau, FAST_EASE_TAU);     // C3.1: a purchase shows within 2-3 s
    }
    this.arrivals_target = lerpf(this.arrivals_target, this.arrivals_raw, 1.0 - exp(-delta / tau));
    if (this._lorry_rate >= 0.0 && !this.hold_spawns) {
      this._lorry_rate -= this._lorry_rate * delta / LORRY_RATE_TAU;
    }
  }

  /** (debug) The arrival account and the riders of vehicles it called. */
  debug_credit() {
    return this._credit;
  }

  debug_inflight() {
    return this._inflight_riders();
  }

  /** (stats) Lorry riders actually arriving, travellers/min (estimate). */
  lorry_supply() {
    return maxf(0.0, this._lorry_rate);
  }

  /** (stats) Mean bus interval (s) at the current target: the buses bring
   *  what the lorries do not (INF when the lorries cover it all). */
  bus_interval() {
    if (this._ref_pacing()) {
      return this._bus_value('tutorial_bus_interval_s', BUS_INTERVAL_REF);
    }
    const bus_tpm = this.arrivals_target - this.lorry_supply();
    return bus_tpm > 0.01 ? this._bus_mean_riders() * 60.0 / bus_tpm : INF;
  }

  /** Measured waiter seconds per whole order `key` (order_key: "chai",
   *  "chai+tandoor"; taking the order -> last item on the table, running mean,
   *  on_waiter_order_done). Until measured: traffic "ramp_waiter_trip_s" x (1 +
   *  waiters "order_extra_item_share" per item beyond the first). */
  waiter_trip_s(key) {
    if (dhas(this._trip_s, key)) {
      return float(this._trip_s[key]);
    }
    const n = key.count('+') + 1;
    const extra = maxf(0.0, float(Game.waiter_value('order_extra_item_share', ORDER_EXTRA_ITEM)));
    return maxf(0.5, this._bus_value('ramp_waiter_trip_s', RAMP_WAITER_TRIP)) * (1.0 + extra * float(n - 1));
  }

  /** Serving capacity (travellers/min) by stage and the ramp's raw target:
   *  {"seats", "waiters", "stations", "gallas", "min", "target", "items",
   *  "order_trip", "backlog_s", "damp_now", "damp", "shares"}. Every seated
   *  traveller orders one DRINK + one DISH (Game.order_mix(); in the tutorial's
   *  ad chain it also assumes the tandoor it is about to build); a waiter
   *  carries the WHOLE order in one trip. Estimates (traffic "ramp_*"):
   *   - waiters: waiters x 60 / the whole-order trip expected over the order
   *     mix (Σ p x waiter_trip_s(order key), measured per key);
   *   - seats: seats x 60 / (sit + stand + typical food wait + eat), typical
   *     food wait = expected slowest cook of an order + ramp_food_trip_k x trip;
   *   - stations: min over the ordered stations of (employees x 60 /
   *     processing) / demand share, x ramp_station_k (a fixed brew time queues
   *     up fast at its full rate);
   *   - gallas: sum of 60 / (bill time + restart delay).
   *  "items" = expected items per order (float). With one built station per
   *  menu group (the tutorial, chai + roti) every share is 1.0: as before.
   *  Backlog damping: ramp_backlog_s / (seconds the waiters need for the orders
   *  still owed to seated, sitting-down and door-line travellers - an order on
   *  its way counts half), between ramp_backlog_min and 1, smoothed over
   *  ramp_backlog_tau_s ("damp"; "damp_now" unsmoothed).
   *  target = clamp(ramp_capacity_k x min, ramp_min_tpm, ramp_max_tpm) x damp.
   *  5 Nov (owner): once Game.road_follows() (free play, traffic.follow_dhaba)
   *  there is no road cap: target = max(traffic.follow_k x min, ramp_min_tpm)
   *  x damp, x the signboard's rush multiplier during a rush (Game.rush_now()).
   *  The tutorial and its reference pacing are unchanged. */
  capacity_estimate() {
    const assume = [];
    if (this._tutorial_plans_tandoor() && !dhas(this.stations, 'tandoor')) {
      assume.append('tandoor');
    }
    const mix = Game.order_mix(assume);
    let items = 0.0;
    let proc = 0.0;
    let per_trav = 0.0;
    for (const cv of mix) {
      const c = cv;
      const pr = float(c['p']);
      const ids = c['ids'];
      items += pr * float(ids.size());
      let m_proc = 0.0;
      for (const v of ids) {
        m_proc = maxf(m_proc, Game.processing_time(str(v)));
      }
      proc += pr * m_proc;
      per_trav += pr * this.waiter_trip_s(Sim.order_key(ids));
    }
    let st_cap = INF;
    const shares = {};
    for (const id of Game.station_ids()) {
      const sh = Game.order_share(id, assume);
      if (sh <= 0.0) {
        continue;
      }
      shares[id] = sh;
      st_cap = minf(st_cap, 60.0 / maxf(0.1, Game.processing_time(id)) * float(maxi(1, Game.station_employees(id))) / sh);
    }
    if (mix.is_empty() || st_cap === INF) {
      st_cap = Game.station_capacity_per_min('chai');
      per_trav = this.waiter_trip_s('chai');
      items = 1.0;
    }
    items = maxf(1.0, items);
    const n_w = maxi(1, Game.waiter_count());
    // C3.4: a tray of k orders makes a trip count 1 + tray_batch_est x (k - 1)
    // orders (Game.waiter_capacity_per_min uses the same factor).
    const tray_f = this.tray_factor();
    const w_cap = float(n_w) * 60.0 / maxf(0.5, per_trav) * tray_f;
    const food = proc + this._bus_value('ramp_food_trip_k', RAMP_FOOD_TRIP_K) * per_trav;
    const seat_time = this._bus_value('ramp_seat_overhead_s', RAMP_SEAT_OVERHEAD) + food + Game.eat_time();
    const s_cap = float(this.seats_total()) * 60.0 / maxf(1.0, seat_time);
    let g_cap = 0.0;
    const gn = maxi(1, Game.galla_count());
    for (let i = 0; i < gn; i++) {
      g_cap += 60.0 / maxf(0.5, Game.galla_service_time(i) + Game.galla_restart_delay());
    }
    // A cook's brew time is fixed: run the slowest station a little under its
    // full rate (ramp_station_k) or its queue - and every food wait - grows.
    const st_eff = st_cap * clampf(this._bus_value('ramp_station_k', RAMP_STATION_K), 0.1, 1.0);
    const m = minf(minf(s_cap, w_cap), minf(st_eff, g_cap));
    // Backlog: waiter work still owed to everyone seated, on the way to a
    // seat or in the door line (seconds, shared by the waiters; an order a
    // waiter is already fetching counts half).
    let owed = float(this.door_queue.size()) * per_trav;
    for (const v of this.seats_occ) {
      if (!is_instance_valid(v)) {
        continue;
      }
      const t = v;
      if (t.state === Traveller.S.SEATED) {
        let open = false;
        let taken = false;
        for (const tv of t.tickets) {
          const tk = tv;
          if (tk != null && tk.state < StationNode.TK.SERVED) {
            if (tk.waiter != null) {
              taken = true;
            } else {
              open = true;
            }
          }
        }
        if (open) {
          owed += per_trav;
        } else if (taken) {
          owed += 0.5 * per_trav;
        }
      } else if (t.state === Traveller.S.TO_SEAT || t.state === Traveller.S.SITTING) {
        owed += per_trav;
      }
    }
    const backlog_s = owed / float(n_w) / tray_f;
    const damp_now = clampf(this._bus_value('ramp_backlog_s', RAMP_BACKLOG_S) / maxf(0.001, backlog_s),
      this._bus_value('ramp_backlog_min', RAMP_BACKLOG_MIN), 1.0);
    const lo = this._bus_value('ramp_min_tpm', RAMP_MIN_TPM);
    // C5.3: the highway signboard raises the cap (free play; W1-CORE, by name)
    let hi = maxf(lo, this._bus_value('ramp_max_tpm', Game.travellers_per_min()) + this._signboard_bonus());
    // 5 Nov: the road follows the dhaba (no road cap after the tutorial).
    let k_cap = this._bus_value('ramp_capacity_k', RAMP_K);
    const follows = Game.road_follows() && !this._ref_pacing();
    if (follows) {
      k_cap = this._bus_value('follow_k', k_cap);
      hi = maxf(hi, FOLLOW_CAP_TPM);
    }
    // The floor keeps the dhaba busy; only a backlog takes arrivals below it.
    let target = clampf(k_cap * m, lo, hi) * this._damp;
    if (follows) {
      target *= float(dget(Game.rush_now(), 'mult', 1.0));
    }
    if (this.debug_arrivals_tpm > 0.0) {
      target = this.debug_arrivals_tpm;
    } else if (this._ref_pacing()) {
      target = Game.travellers_per_min();
    }
    return { 'seats': s_cap, 'waiters': w_cap, 'stations': st_cap, 'gallas': g_cap, 'min': m,
      'target': target, 'items': items, 'order_trip': per_trav, 'backlog_s': backlog_s, 'damp_now': damp_now, 'damp': this._damp,
      'shares': shares, 'cap': hi, 'tray_f': tray_f };
  }

  /** C5.3: Game.signboard_bonus_tpm() (W1-CORE, by name) in free play, else 0. */
  _signboard_bonus() {
    if (!Game.is_tutorial_done() || !Game.has_method('signboard_bonus_tpm')) {
      return 0.0;
    }
    return maxf(0.0, float(Game.call('signboard_bonus_tpm')));
  }

  /** C3.4: mean over the waiters of 1 + waiters "tray_batch_est" x (orders a
   *  tray carries - 1) (1.0 with every tray at 1 order). */
  tray_factor() {
    const n = maxi(1, Game.waiter_count());
    const est = maxf(0.0, float(Game.waiter_value('tray_batch_est', 0.45)));
    let sum = 0.0;
    for (let i = 0; i < n; i++) {
      sum += 1.0 + est * float(this._tray_k_of(i) - 1);
    }
    return sum / float(n);
  }

  /** C3.4: orders waiter i's tray carries a trip. */
  _tray_k_of(i) {
    if (this.debug_tray > 0) {
      return this.debug_tray;
    }
    if (Game.has_method('waiter_tray_orders')) {
      return maxi(1, int(Game.call('waiter_tray_orders', i)));
    }
    return 1;
  }

  /** In the tutorial's ad chain (ramp on, tandoor not built yet) the ramp plans
   *  for the tandoor the very next beat builds: arrivals settle before every
   *  new traveller orders two items, instead of a backlog right after it. */
  _tutorial_plans_tandoor() {
    if (Game.is_tutorial_done() || Game.is_built('tandoor') || this.debug_arrivals_tpm > 0.0) {
      return false;
    }
    return this._ref_over || TUTORIAL_STEPS.gfind(str(Game.tutorial_get('step', 'intro'))) >= TUTORIAL_STEPS.gfind('ad_deal');
  }

  // ================================================================ BUS STOP
  _bus_value(key, fallback) {
    return float(Game.traffic_value(key, fallback));
  }

  _bus_riders_range() {
    let lo = maxi(0, int(this._bus_value('bus_riders_min', float(BUS_RIDERS.x))));
    let hi = maxi(lo, int(this._bus_value('bus_riders_max', float(BUS_RIDERS.y))));
    if (this.night_f > 0.0) {
      const nm = dget(Game.daynight_cfg(), 'night_mix', {});
      if (is_dict(nm)) {
        const nd = nm;
        hi = maxi(hi, roundi(lerpf(float(hi), float(dget(nd, 'bus_riders_max', hi)), this.night_f)));
        lo = mini(hi, roundi(lerpf(float(lo), float(dget(nd, 'bus_riders_min', lo)), this.night_f)));
      }
    }
    return new Vector2i(lo, hi);
  }

  /** C5.3 (W1-INT fix): riders one account bus may carry. The stop gets the next
   *  bus only once the last one stands there, so with one bus a trip (~25 s) at
   *  bus_riders_max and 4 bays the dhaba could not take in much more than ~20
   *  travellers a minute, and a signboard level past the 19.5 cap brought
   *  nobody (gate G-sign). In free play the bus now takes what the bays leave
   *  of the arrival target over one trip (x BUS_LOAD_MARGIN), up to
   *  BUS_LOAD_EXTRA_MAX more than bus_riders_max: the buses bring what the bays
   *  cannot (plan C5.3). Below that, and always in the tutorial and on its
   *  reference pacing, it is bus_riders_max as before. */
  _bus_load_max() {
    const hi = this._bus_riders_range().y;
    if (this.traffic == null || this._ref_pacing() || !Game.is_tutorial_done()) {
      return hi;
    }
    const trip = maxf(this.traffic.bus_trip_avg(), this.traffic.bus_lead_time());
    const want = maxf(0.0, this.arrivals_target - this.lorry_supply()) * trip / 60.0 * BUS_LOAD_MARGIN;
    // 5 Nov: the extra is data (traffic.bus_load_extra_max; 12 while the road
    // follows the dhaba, so one bus may bring up to 18).
    const extra = maxi(0, int(this._bus_value('bus_load_extra_max', float(BUS_LOAD_EXTRA_MAX))));
    return clampi(ceili(want - 0.001), hi, hi + extra);
  }

  _bus_mean_riders() {
    const r = this._bus_riders_range();
    return maxf(1.0, float(r.x + r.y) * 0.5);
  }

  /** Next account bus once the account holds mean riders x (1 +-
   *  "bus_interval_jitter") (within bus_riders_min..max). */
  _new_bus_due() {
    const j = clampf(this._bus_value('bus_interval_jitter', BUS_JITTER), 0.0, 0.9);
    const r = this._bus_riders_range();
    this._bus_due = clampf(this._bus_mean_riders() * this.rng.randf_range(1.0 - j, 1.0 + j), float(maxi(1, r.x)), float(maxi(1, r.y)));
  }

  /** Scheduled buses run once arrivals are open: not while the tutorial holds
   *  spawns, and in the tutorial only after its first sale. */
  _buses_allowed() {
    return !this.hold_spawns && (this._first_sale_done || Game.is_tutorial_done());
  }

  /** Buses: on the reference pacing a fixed timer (tutorial_bus_interval_s +-
   *  jitter, bus_riders_min..max riders, the first bus_first_delay_s after
   *  arrivals open); on the ARRIVAL ACCOUNT one leaves whenever the account
   *  (less the lorries already called) holds a busload, taking it as riders -
   *  rarely while the lorries cover the dhaba's capacity, more often as
   *  waiters / tables / gallas are added. Nobody in the shelter's line waits
   *  for ever (_dispatch_pickup). */
  _tick_buses(delta) {
    if (this.traffic == null) {
      return;
    }
    this._tick_boarding(delta);
    const allowed = this._buses_allowed();
    const ref = this._ref_pacing();
    if (allowed && ref) {
      if (this._bus_t < 0.0) {
        this._bus_t = this._bus_value('bus_first_delay_s', BUS_FIRST_DELAY);
      }
      this._bus_t -= delta;
    }
    // Nobody waits forever: no bus is on its way and the first in line has
    // waited bus_max_wait_s minus a clear-road trip -> send one now (it is
    // there by ~bus_max_wait_s unless the lane is jammed).
    // (The reference pacing keeps its one bus at a time; on the account the
    // next bus may come while one stands at the stop.)
    const free = ref ? !this.traffic.bus_active() : this.traffic.bus_can_take_request();
    if (!this.bus_line.is_empty() && free && !(this._bus_visit >= 0 && this.traffic.bus_accepting(this._bus_visit))
        && this.bus_wait_oldest() >= this._bus_value('bus_max_wait_s', BUS_MAX_WAIT) - this.traffic.bus_lead_time()) {
      this._dispatch_pickup(allowed, ref);
      return;
    }
    if (!allowed) {
      return;
    }
    if (ref) {
      if (this._bus_t <= 0.0) {
        if (!free) {
          this._bus_t = BUS_RETRY_REF;     // (the old timer: a bus still out)
        } else {
          const r = this._bus_riders_range();
          if (this.traffic.request_bus(this.rng.randi_range(r.x, r.y))) {
            this._bus_t = this._next_ref_bus_interval();
          }
        }
      }
      return;
    }
    if (!free) {
      return;
    }
    const avail = this._credit - this._inflight_riders();
    // The next bus may queue behind the one at the stop as soon as a minimum
    // load is owed; it tops up to a full load when it opens its door
    // (_on_bus_stopped): with the stop busy, fuller buses keep up.
    let due = this._bus_due;
    if (this.traffic.bus_active() && this.traffic.free_bays() <= 0) {
      due = maxf(1.0, float(this._bus_riders_range().x));
    }
    if (avail >= due) {
      let n = this._take_bus_riders(avail, true);
      // C2.1: a bus brings at most the room, and none below BUS_MIN_ROOM.
      const room = this.arrival_room();
      if (n > room) {
        if (room < BUS_MIN_ROOM) {
          return;     // (no bus below BUS_MIN_ROOM: the account holds them, see _tick_account)
        }
        n = room;
      }
      if (this.traffic.request_bus(n)) {
        this._credit -= float(n);
        this._new_bus_due();
      }
    }
  }

  /** C6.4: while the weekend baraat runs (free play), the decorated bus comes
   *  BARAAT_FIRST_S s after the window is first seen open, then every
   *  event.baraat.bus_interval_s: min(riders, arrival_room()) wedding guests
   *  (_on_bus_stopped), on top of the arrival account. Below min_room it drives
   *  past instead ("The baraat drove past: seats full"). While the stop cannot
   *  take a bus the call waits (looked at every frame). */
  _tick_baraat(delta) {
    if (this.traffic == null || this.hold_spawns || !Game.is_tutorial_done() || !Game.event_active()
        || !Game.event_wants_guests()) {
      this._baraat_t = -1.0;
      return;
    }
    if (this._baraat_t < 0.0) {
      this._baraat_t = float(dget(this._baraat_cfg(), 'first_s', BARAAT_FIRST_S));
    }
    this._baraat_t = maxf(0.0, this._baraat_t - delta);
    // Due: it waits (looked at every frame) until the stop can take a bus; the
    // account sends its next one the moment a bus stands at the stop, so this
    // runs first in _process.
    if (this._baraat_t > 0.0 || !this.traffic.bus_can_take_request()) {
      return;
    }
    const cfg = this._baraat_cfg();
    const riders = maxi(1, int(cfg['riders']));
    const room = this.arrival_room();
    const n = mini(riders, room);
    if (n < maxi(1, int(cfg['min_room']))) {
      if (this._drive_past(float(riders), 'baraat')) {
        this.baraat_passed += 1;
      }
      this._baraat_t = maxf(5.0, float(cfg['bus_interval_s']));
      return;
    }
    if (!this.traffic.request_bus(n, str(dget(cfg, 'bus', BARAAT_BUS)))) {
      return;
    }
    this.baraat_buses += 1;
    this._baraat_t = maxf(5.0, float(cfg['bus_interval_s']));
  }

  /** The open event's bus keys (bus_interval_s, riders, min_room; year one
   *  also first_s, bus, guests), with defaults: Game.event_bus_cfg() (the
   *  weekend baraat or the month's festival), else event.baraat. */
  _baraat_cfg() {
    const out = ddup(BARAAT_DEF);
    out['first_s'] = BARAAT_FIRST_S;
    out['bus'] = BARAAT_BUS;
    out['guests'] = [];
    const bc = Game.has_method('event_bus_cfg') ? Game.event_bus_cfg() : {};
    if (!dempty(bc)) {
      for (const k of dkeys(bc)) {
        if (bc[k] != null) {
          out[k] = bc[k];
        }
      }
      return out;
    }
    const ev = dget(Game.eco, 'event', {});
    if (is_dict(ev) && is_dict(dget(ev, 'baraat'))) {
      const b = ev['baraat'];
      for (const k of dkeys(out)) {
        if (dhas(b, k)) {
          out[k] = b[k];
        }
      }
    }
    return out;
  }

  /** The open event's bus model ("bus_baraat" for the baraat and Baisakhi). */
  _event_bus() {
    return str(dget(this._baraat_cfg(), 'bus', BARAAT_BUS));
  }

  /** C6.4: the next wedding guest's model (men and women in turn; no rng).
   *  Year one: a festival's "guests" list ([[ids], ...]) replaces them. */
  _baraat_model() {
    const gv = dget(this._baraat_cfg(), 'guests', []);
    let pool = BARAAT_MODELS;
    if (Array.isArray(gv) && !gv.is_empty()) {
      pool = gv;
    }
    const ids = pool[this._baraat_k % pool.size()];
    this._baraat_k += 1;
    return CharacterRig.first_existing(Array.isArray(ids) ? ids : [str(ids)]);
  }

  _next_ref_bus_interval() {
    const iv = maxf(5.0, this._bus_value('tutorial_bus_interval_s', BUS_INTERVAL_REF));
    const j = clampf(this._bus_value('bus_interval_jitter', BUS_JITTER), 0.0, 0.9);
    return iv * this.rng.randf_range(1.0 - j, 1.0 + j);
  }

  /** Riders for an account bus leaving now: the account's whole travellers
   *  (at most _bus_load_max(); a scheduled bus at least bus_riders_min). */
  _take_bus_riders(avail, scheduled) {
    const r = this._bus_riders_range();
    let n = mini(floori(avail + 0.0001), this._bus_load_max());
    if (scheduled) {
      n = maxi(n, r.x);
    }
    return maxi(0, n);
  }

  /** A bus sent for the waiting line. On the account: once it holds at least
   *  "ramp_pickup_phase" of the next busload the bus brings those riders (it
   *  IS the next bus, a little early); otherwise an empty pickup. On the
   *  reference pacing a full random load (the old timer restarts). Always empty
   *  while arrivals are held. */
  _dispatch_pickup(allowed, ref) {
    if (!allowed) {
      this.traffic.request_bus(0);
      return;
    }
    if (ref) {
      const r = this._bus_riders_range();
      if (this.traffic.request_bus(this.rng.randi_range(r.x, r.y))) {
        this._bus_t = this._next_ref_bus_interval();
      }
      return;
    }
    const avail = this._credit - this._inflight_riders();
    // (While a bay is free the lorries can bring a part load: the pickup comes
    // empty, so a quiet dhaba is not kept busy with bus riders.)
    const need = this.traffic.free_bays() > 0 ? this._bus_due : this._bus_due * this._bus_value('ramp_pickup_phase', RAMP_PICKUP_PHASE);
    if (avail >= need) {
      const n = this._room_capped(this._take_bus_riders(avail, false));
      if (this.traffic.request_bus(n) && n > 0) {
        this._credit -= float(n);
        this._new_bus_due();
      }
      return;
    }
    this.traffic.request_bus(0);
  }

  /** C2.1: the riders a bus may bring now: at most the room, none below
   *  BUS_MIN_ROOM (it still comes for the waiting line). */
  _room_capped(n) {
    const room = this.arrival_room();
    if (n <= room) {
      return n;
    }
    return room >= BUS_MIN_ROOM ? room : 0;
  }

  /** A bus opened its door at the stop: its riders step off toward the crossing
   *  (one every BUS_STAGGER s, hopping down) and the waiting line steps up to
   *  the door; boarding starts once the last rider is off. */
  _on_bus_stopped(visit, door, riders) {
    this._bus_visit = visit;
    this._bus_door = door.copy();
    this.buses_stopped += 1;
    this.bus_wait_max = maxf(this.bus_wait_max, this.bus_wait_oldest());
    let n = this.hold_spawns ? 0 : riders;
    // C6.4: the decorated baraat bus brings its wedding guests only (no top-up)
    const baraat = this.traffic != null && this.traffic.bus_model(visit) === this._event_bus();
    if (!baraat && !this.hold_spawns && !this._ref_pacing() && riders > 0) {
      // Travellers the account came to owe while this bus was on its way
      // ride it too (up to bus_riders_max).
      let extra = mini(floori(this._credit - this._inflight_riders() + 0.0001), this._bus_load_max() - n);
      // C2.1: only as many as there is room for (its own riders not counted yet)
      extra = mini(extra, this.arrival_room() - n);
      if (extra > 0) {
        n += extra;
        this._credit -= float(extra);
      }
    }
    for (let m = 0; m < n; m++) {
      const at = door.add(new Vector3(this.rng.randf_range(-0.06, 0.06), 0.0, this.rng.randf_range(-0.05, 0.05)));
      const t = this._make_traveller(at, baraat ? this._baraat_model() : '');
      t.bus_rider = true;
      t.drop_visit = visit;
      if (baraat) {
        t.event_guest = true;
      }
      t.walk_in(Layout3.bus_entry_path(door), FIRST_STEP_DELAY + float(m) * BUS_STAGGER, true);
    }
    this.arrivals_bus += n;
    if (baraat && n > 0) {
      this.baraat_guests += n;
      Sfx.play('baraat_band');
      if (OS.is_debug_build()) {
        print(fmt('[sim] baraat bus: %d guests', n));
      }
    }
    const alight = FIRST_STEP_DELAY + float(n) * BUS_STAGGER + (n > 0 ? 0.2 : 0.0);
    this._bus_board_at = this.sim_clock + alight;
    this._bus_board_cd = 0.0;
    this.traffic.bus_expect(visit, this.bus_line.size(), alight);
    this._shuffle_bus_line();
    this.bus_arrived.emit(n, this.bus_line.size());
  }

  /** The bus pulled away: anyone still on the last step goes back to the head of
   *  the line (only after a failsafe departure), the line re-forms under the shelter. */
  _on_bus_departed(visit) {
    if (visit !== this._bus_visit) {
      return;
    }
    this._bus_visit = -1;
    const back = [];
    for (const t of this._boarding) {
      if (is_instance_valid(t) && t.state === Traveller.S.BOARDING) {
        back.append(t);
      }
    }
    this._boarding.clear();
    for (let i = 0; i < back.size(); i++) {
      this.bus_line.insert(i, back[i]);
    }
    this._shuffle_bus_line();
  }

  /** One passenger climbs aboard every bus_board_s once the riders are off and
   *  the head of the line stands at the door. */
  _tick_boarding(delta) {
    if (this._bus_visit < 0 || this.sim_clock < this._bus_board_at) {
      return;
    }
    if (this.traffic != null && !this.traffic.bus_accepting(this._bus_visit) && this.traffic.bus_boarders_left(this._bus_visit) <= 0) {
      return;     // door closing: the rest of the line takes the next bus
    }
    this._bus_board_cd -= delta;
    if (this._bus_board_cd > 0.0) {
      return;
    }
    while (!this.bus_line.is_empty() && !is_instance_valid(this.bus_line[0])) {
      this.bus_line.remove_at(0);
    }
    if (this.bus_line.is_empty()) {
      return;
    }
    const t = this.bus_line[0];
    if (t.is_walking() || t.state !== Traveller.S.BUS_WAIT) {
      return;
    }
    this.bus_line.remove_at(0);
    this._boarding.append(t);
    t.home_visit = this._bus_visit;
    t.board_bus(this._bus_door);
    this._bus_board_cd = this._bus_value('bus_board_s', BUS_BOARD);
    this._shuffle_bus_line();
  }

  _bus_slot(i) {
    if (this._bus_visit >= 0) {
      return Layout3.bus_board_slot(i, this._bus_door);
    }
    return Layout3.bus_wait_slot(i);
  }

  _shuffle_bus_line() {
    for (let i = 0; i < this.bus_line.size(); i++) {
      const t = this.bus_line[i];
      if (is_instance_valid(t)) {
        t.wait_for_bus(this._bus_slot(i), Layout3.BUS_WAIT_LOOK);
      }
    }
  }

  /** A bay just freed: the next vehicle turns in soon (the lot rarely sits
   *  half empty while travellers keep coming; arrivals beyond the bays still
   *  drive past honking). */
  _on_vehicle_left(_slot, _visit) {
    if (this.hold_spawns || !this._ref_pacing()) {
      return;
    }
    if (this._refill_t <= 0.0) {
      this._refill_t = this.rng.randf_range(REFILL_DELAY.x, REFILL_DELAY.y);
    }
  }

  _on_vehicle_parked(slot, visit, _model_id, riders) {
    if (dhas(this._inflight, slot)) {
      // A vehicle the arrival account called: its riders are the arrivals.
      derase(this._inflight, slot);
      this._credit -= float(maxi(0, riders));
    }
    if (this.hold_spawns || this.traffic == null || riders <= 0) {
      return;
    }
    const door = this.traffic.rider_door(slot);
    this.traffic.add_riders(slot, visit, riders);
    this.arrivals_lorry += riders;
    if (this._lorry_rate < 0.0) {
      this._lorry_rate = 0.0;
    }
    this._lorry_rate += float(riders) * 60.0 / LORRY_RATE_TAU;
    this.vehicle_arrived.emit(slot, riders);
    for (let m = 0; m < riders; m++) {
      const at = door.add(new Vector3(this.rng.randf_range(-0.08, 0.08), 0.0, this.rng.randf_range(-0.1, 0.1)));
      const t = this._make_traveller(at, '');
      t.home_slot = slot;
      t.home_visit = visit;
      t.walk_in(Layout3.entry_path(door), FIRST_STEP_DELAY + float(m) * MEMBER_STAGGER, true);
    }
  }

  _make_traveller(at, model_id) {
    let mid = model_id;
    let fan = {};
    if (mid === '') {
      const pool = Game.is_tutorial_done() ? TRAVELLER_MODELS.concat(MORE_TRAVELLERS) : TRAVELLER_MODELS;
      let i = this.rng.randi() % pool.size();
      if (i === this._last_model) {
        i = (i + 1) % pool.size();
      }
      this._last_model = i;
      mid = CharacterRig.first_existing(pool[i]);
      // C3.5: a fan instead (fan_rng only: rng drew as before)
      fan = this._fan_pick();
      if (!dempty(fan)) {
        mid = str(fan['model']);
      }
    }
    const t = new Traveller();
    this.add_child(t);
    t.setup(this, mid, at);
    if (!dempty(fan)) {
      t.fan_of = str(dget(fan, 'station', ''));
      t.pref_dish = str(dget(fan, 'dish', ''));
    }
    this.travellers.append(t);
    this._c_arrived += 1;
    t.reached_galla.connect(this.cb('_on_t_reached_galla'));
    t.left.connect(this.cb('_on_t_left'));
    this.traveller_spawned.emit(t);
    return t;
  }

  /** C3.5: a fan instead of a usual free-play arrival, {model, station, dish}
   *  ({} = none): menus.fan_share of the arrivals are a fan of
   *  Game.fan_models() (introduced already) who orders a later dish of his
   *  counter. fan_rng only; never in the tutorial; a missing glb skips him.
   *  (A fan Game.take_fan_due() names walks in at once: _tick_fans.) */
  _fan_pick() {
    if (this.hold_spawns || !Game.is_tutorial_done()) {
      return {};
    }
    const fans = Game.fan_models();
    if (fans.is_empty()) {
      return {};
    }
    let share = FAN_SHARE;
    const md = dget(Game.eco, 'menus', {});
    if (is_dict(md)) {
      share = float(dget(md, 'fan_share', FAN_SHARE));
    }
    if (this.fan_rng.randf() >= share) {
      return {};
    }
    const m2 = str(fans[this.fan_rng.randi() % fans.size()]);
    if (!CharacterRig.model_exists(m2)) {
      return {};
    }
    const st = Sim._fan_station(m2);
    let dish2 = '';
    if (st !== '' && dhas(this.stations, st)) {
      const n = Game.dishes_unlocked(st);
      if (n > 1) {
        dish2 = Game.dish_at(st, 1 + this.fan_rng.randi() % (n - 1));
      }
    }
    this.fans_arrived += 1;
    return { 'model': m2, 'station': st, 'dish': dish2 };
  }

  /** C3.5: right after a counter's dish unlock its fan is due
   *  (Game.take_fan_due(), one shot): he walks in from the walkway (SPAWN, over
   *  the crossing; no vehicle, so no rng draw and the arrival account is
   *  untouched) as soon as there is room for one, orders the new dish
   *  (pref_dish) and walks home to the walkway after paying. Polled every
   *  FAN_POLL s in free play. */
  _tick_fans(delta) {
    if (this.hold_spawns || !Game.is_tutorial_done()) {
      return;
    }
    this._fan_poll -= delta;
    if (this._fan_poll > 0.0) {
      return;
    }
    this._fan_poll = FAN_POLL;
    if (dempty(this._fan_wait)) {
      this._fan_wait = Game.take_fan_due();
      if (dempty(this._fan_wait)) {
        return;
      }
    }
    const m = str(dget(this._fan_wait, 'model', ''));
    if (m === '' || !CharacterRig.model_exists(m)) {
      this._fan_wait = {};
      return;
    }
    if (this.arrival_room() < 1) {
      return;
    }
    const dish = str(dget(this._fan_wait, 'dish', ''));
    const t = this._make_traveller(Layout3.SPAWN, m);
    t.fan_of = str(dget(this._fan_wait, 'station', ''));
    t.pref_dish = dish;
    t.walk_in(Layout3.entry_path(Layout3.SPAWN), 0.0);
    this._fan_wait = {};
    this.fans_arrived += 1;
    if (OS.is_debug_build()) {
      print(fmt('[sim] fan %s arrives for %s', m, dish));
    }
  }

  /** Friend visits step 3 (docs/visits): the three helps a visiting friend can
   *  give, one entry per kind, always: [{kind, id, pos, ready}].
   *  kind "pay" = a payment at a cash counter (id = its index), "cook" = a dish
   *  at a counter (id = the counter's id), "carry" = a waiter's trip (id = his
   *  index). ready = it can be helped this very frame; pos = where the hand
   *  marker floats (world): on the thing that is ready, else on the first cash
   *  counter / built counter / waiter, so the hand has a steady home.
   *  (29 Nov, first look on a screen: hands that showed only while something
   *  was ready were gone before a finger could reach them.) */
  help_targets() {
    const out = [];
    let pay = null;
    for (const g of this.gallas) {
      if (g == null || !is_instance_valid(g)) {
        continue;
      }
      if (pay == null || g.help_ready()) {
        pay = { kind: 'pay', id: g.index, pos: g.focus_point().add(new Vector3(0.0, 0.5, 0.0)), ready: g.help_ready() };
      }
      if (g.help_ready()) {
        break;
      }
    }
    if (pay != null) {
      out.append(pay);
    }
    let cook = null;
    for (const sid of this._station_order()) {
      const st = this.get_station(sid);
      if (st == null) {
        continue;
      }
      if (cook == null || st.help_ready()) {
        cook = { kind: 'cook', id: sid, pos: st.focus_point().add(new Vector3(0.0, 0.5, 0.0)), ready: st.help_ready() };
      }
      if (st.help_ready()) {
        break;
      }
    }
    if (cook != null) {
      out.append(cook);
    }
    let carry = null;
    for (const w of this.waiters) {
      if (w == null || !is_instance_valid(w)) {
        continue;
      }
      if (carry == null || w.help_ready()) {
        carry = { kind: 'carry', id: w.index, pos: w.head_position().add(new Vector3(0.0, 0.25, 0.0)), ready: w.help_ready() };
      }
      if (w.help_ready()) {
        break;
      }
    }
    if (carry != null) {
      out.append(carry);
    }
    return out;
  }

  /** The helping tap itself: the first payment / dish / waiter trip of `kind`
   *  that can be helped is helped now; when there is none this frame, the help
   *  waits (_help_wait) and goes to the next one (_tick_help). True for a kind
   *  this Sim knows (the tap is always used), false otherwise. */
  help(kind, _id = null) {
    if (!HELP_KINDS.includes(kind)) {
      return false;
    }
    if (!this._help_do(kind)) {
      this._help_wait[kind] = int(this._help_wait[kind] ?? 0) + 1;
    }
    return true;
  }

  // Helps waiting for something to help (kind -> count).
  _help_wait = {};

  help_waiting(kind) {
    return int(this._help_wait[kind] ?? 0);
  }

  _help_do(kind) {
    switch (kind) {
      case 'pay':
        for (const g of this.gallas) {
          if (g != null && is_instance_valid(g) && g.help_now()) {
            return true;
          }
        }
        break;
      case 'cook':
        for (const sid of this._station_order()) {
          const st = this.get_station(sid);
          if (st != null && st.help_now()) {
            return true;
          }
        }
        break;
      case 'carry':
        for (const w of this.waiters) {
          if (w != null && is_instance_valid(w) && w.help_now()) {
            return true;
          }
        }
        break;
    }
    return false;
  }

  _tick_help() {
    for (const kind of HELP_KINDS) {
      let n = int(this._help_wait[kind] ?? 0);
      if (n <= 0) {
        continue;
      }
      while (n > 0 && this._help_do(kind)) {
        n -= 1;
      }
      if (n > 0) {
        this._help_wait[kind] = n;
      } else {
        delete this._help_wait[kind];
      }
    }
  }

  /** Friend visits (docs/visits): a friend guest is owed for every visit a
   *  friend made (Game.take_friend_guest(): one at a time, a minute apart).
   *  He walks in from the walkway like a due fan (no vehicle, no rng draw,
   *  the arrival account untouched) as soon as there is room for one, wears
   *  the FRIEND tag, and his payment pays the host's tip (_on_galla_sold). */
  _tick_friends(delta) {
    if (this.hold_spawns || !Game.is_tutorial_done()) {
      return;
    }
    this._friend_poll -= delta;
    if (this._friend_poll > 0.0) {
      return;
    }
    this._friend_poll = FAN_POLL;
    if (Game.friend_guests_waiting() <= 0 || this.arrival_room() < 1) {
      return;
    }
    if (!Game.take_friend_guest()) {
      return;
    }
    const t = this._make_traveller(Layout3.SPAWN, '');
    t.mark_friend(this._font);
    t.walk_in(Layout3.entry_path(Layout3.SPAWN), 0.0);
    this.friends_arrived += 1;
    if (OS.is_debug_build()) {
      print(fmt('[sim] friend guest arrives (%d waiting)', Game.friend_guests_waiting()));
    }
  }

  /** C3.5: the built counter whose fan is `model` ("" = none). */
  static _fan_station(model) {
    for (const id of Game.built_station_ids()) {
      if (str(dget(Game.station_def(id), 'fan', '')) === model) {
        return id;
      }
    }
    return '';
  }

  _station_order() {
    const out = [];
    for (const id of Game.station_ids()) {
      if (Layout3.STATION_IDS.has(id)) {
        out.append(id);
      }
    }
    if (out.is_empty()) {
      out.append('chai');
    }
    return out;
  }

  /** Built stations in route order (one item each per seated traveller). */
  _route_for_new() {
    const out = [];
    for (const id of this._station_order()) {
      if (dhas(this.stations, id)) {
        out.append(id);
      }
    }
    return out;
  }

  _tandoor_built() {
    return dhas(this.stations, 'tandoor');
  }

  // ================================================================ seats + door line
  /** Every seat, cheapest walk from the door first (front seats, back to the
   *  camera, carry Layout3.FRONT_SEAT_PENALTY). */
  _compute_seat_order() {
    const n = Layout3.seat_count_layout();
    // web: a Float32Array keeps PackedFloat32Array's float32 rounding of the costs.
    const costs = new Float32Array(n);
    const order = [];
    for (let s = 0; s < n; s++) {
      const pts = Layout3.route(Layout3.door_chain(), Layout3.seat_chain(s));
      let c = Layout3.path_length(Layout3.DOOR_IN, pts);
      if (Layout3.seat_is_front(s)) {
        c += Layout3.FRONT_SEAT_PENALTY;
      }
      costs[s] = c;
      order.append(s);
    }
    order.sort_custom((a, b) => costs[a] < costs[b]);
    return order;
  }

  /** The nearest free seat (cheapest walk from the door). C6.1: in the family
   *  layout a traveller of family_seat_models (seating) takes a free hall seat
   *  first (nearest within the hall), then any. */
  _find_free_seat(t = null) {
    if (t != null && this._variant_s === 'family' && this._is_family_model(t.model_id)) {
      for (const s of this._seat_order) {
        if (this._is_hall_seat(s) && this._seat_free(s)) {
          return s;
        }
      }
    }
    for (const s of this._seat_order) {
      if (this._seat_free(s)) {
        return s;
      }
    }
    return -1;
  }

  _seat_free(s) {
    return Layout3.seat_table(s) < this.tables_built && s < this.seats_occ.size() && this.seats_occ[s] == null;
  }

  /** C3.2: the nearest free seat of table `ti` (-1 = none). */
  _free_seat_on_table(ti) {
    for (const s of this._seat_order) {
      if (Layout3.seat_table(s) === ti && this._seat_free(s)) {
        return s;
      }
    }
    return -1;
  }

  _is_family_model(mid) {
    const v = Game.seating_value('family_seat_models', FAMILY_SEAT_MODELS);
    return Array.isArray(v) && v.has(mid);
  }

  /** Traveller reached the first step inside the gate. */
  on_traveller_at_door(t) {
    if (!this.door_queue.is_empty()) {
      this._join_door_line(t);
      return;
    }
    const s = this._find_free_seat(t);
    if (s >= 0) {
      this._send_to_seat(t, s, false);
    } else {
      this._join_door_line(t);
    }
  }

  _send_to_seat(t, s, from_line) {
    this.seats_occ[s] = t;
    const pts = [];
    if (from_line) {
      pts.append(Layout3.DOOR_IN);
    }
    pts.append_array(Layout3.route(Layout3.door_chain(), Layout3.seat_chain(s)));
    t.go_to_seat(s, Layout3.smooth(t.position, pts, Layout3.obstacle_mask()));
  }

  /** C2.1: the door line never turns anyone away: past Game.door_line_max()
   *  the newcomer still joins it (the arrival gate keeps it short). */
  _join_door_line(t) {
    this.door_queue.append(t);
    const i = this.door_queue.size() - 1;
    this._door_max = maxi(this._door_max, this.door_queue.size());
    t.wait_at_door(Layout3.door_wait_slot(i), Layout3.door_wait_look(i));
    this.traveller_waiting.emit(t);
  }

  /** Counts each one's wait at the door; C2.1: a give-up time of 0 or INF
   *  (Game.seat_give_up_time(), economy give_up_s 0) means nobody gives up. */
  _tick_door_line(delta) {
    if (this.door_queue.is_empty()) {
      return;
    }
    const limit = Game.seat_give_up_time();
    const never = limit <= 0.0 || is_inf(limit);
    let i = this.door_queue.size() - 1;
    while (i >= 0) {
      if (i >= this.door_queue.size()) {
        i -= 1;
        continue;
      }
      const t = this.door_queue[i];
      if (!is_instance_valid(t)) {
        this.door_queue.remove_at(i);
      } else {
        t.door_wait_t += delta;
        if (!never && t.door_wait_t >= limit) {
          this._give_up(t);
        }
      }
      i -= 1;
    }
  }

  /** No seat: grey "No seat!", a sad turn, back to the vehicle (LOST). */
  _give_up(t) {
    const idx = this.door_queue.gfind(t);
    if (idx >= 0) {
      this.door_queue.remove_at(idx);
    }
    this._mark_unpaid(t);
    Game.report_traveller_lost();
    this._pop_text(t.global_position.add(new Vector3(0.0, t.height + 0.35, 0.0)), NO_SEAT_TEXT, NO_SEAT_COLOR);
    const pts = Layout3.give_up_path(t.position);
    pts.append_array(this.home_tail(t));
    t.give_up(pts);
    this.traveller_gave_up.emit(t);
    this._shuffle_door_line();
  }

  /** Free seats go to the door line first (in order). C3.2: with
   *  `prefer_table` >= 0 (a table just added) its seats fill first. */
  _serve_door_line(prefer_table = -1) {
    let moved = false;
    while (!this.door_queue.is_empty()) {
      const t = this.door_queue[0];
      if (!is_instance_valid(t)) {
        this.door_queue.pop_front();
        moved = true;
        continue;
      }
      let s = prefer_table >= 0 ? this._free_seat_on_table(prefer_table) : -1;
      if (s < 0) {
        s = this._find_free_seat(t);
      }
      if (s < 0) {
        break;
      }
      this.door_queue.pop_front();
      moved = true;
      this._send_to_seat(t, s, true);
    }
    if (moved) {
      this._shuffle_door_line();
    }
  }

  /** C2.1 conservation: `t` leaves without paying (counted once). */
  _mark_unpaid(t) {
    if (t != null && is_instance_valid(t) && !t.has_meta('_cons')) {
      t.set_meta('_cons', 2);
      this._c_unpaid += 1;
    }
  }

  _shuffle_door_line() {
    for (let i = 0; i < this.door_queue.size(); i++) {
      const t = this.door_queue[i];
      if (is_instance_valid(t)) {
        t.wait_at_door(Layout3.door_wait_slot(i), Layout3.door_wait_look(i));
      }
    }
  }

  /** He sat down: his order (Game.pick_order: one drink + one dish among the
   *  built stations, drawn from order_rng) goes to the cooks, one ticket each. */
  on_traveller_seated(t) {
    Game.task_event('seated');
    this._seated_n += 1;
    if (this._is_hall_seat(t.seat)) {
      this._hall_seated_n += 1;
    }
    this.traveller_seated.emit(t, t.seat);
    const now = Traveller.now_s();
    const ids = [];
    for (const id of Game.pick_order(this.order_rng)) {
      if (dhas(this.stations, id)) {
        ids.append(id);
      }
    }
    if (ids.is_empty() && dhas(this.stations, 'chai')) {
      ids.append('chai');
    }
    // C3.5: a fan orders his dish (his counter takes the place of the one of
    // the same menu group; no draw for that ticket)
    const pref_st = this._pref_station(t);
    if (pref_st !== '' && !ids.has(pref_st)) {
      Sim._order_swap_in(ids, pref_st);
    }
    const okey = Sim.order_key(ids);
    this.order_counts[okey] = int(dget(this.order_counts, okey, 0)) + 1;
    for (const id of ids) {
      const st = this.stations[id];
      const tk = new StationNode.Ticket();
      tk.traveller = t;
      tk.seat = t.seat;
      tk.station = st;
      tk.station_id = id;
      tk.dish_id = id === pref_st ? t.pref_dish : Game.roll_dish(id, this.order_rng);
      tk.created_at = now;
      t.tickets.append(tk);
      t.pending += 1;
      st.enqueue_ticket(tk);
    }
    t.show_order();
    if (t.pending <= 0) {
      push_warning('Sim: no station to order from; traveller leaves');
      this.on_traveller_done_eating(t);
      return;
    }
    this._orders.append(t);
    this._dispatch_waiters();
  }

  /** C3.5: the counter of `t`'s preferred dish when he may order it now (built,
   *  unlocked), else "". */
  _pref_station(t) {
    if (t.pref_dish === '' || !t.pref_dish.contains('.')) {
      return '';
    }
    const sid = t.pref_dish.get_slice('.', 0);
    if (!dhas(this.stations, sid) || !Game.dish_unlocked(sid, t.pref_dish)) {
      return '';
    }
    return sid;
  }

  /** C3.5: puts counter `sid` into the order `ids` in place of the counter of
   *  its menu group (a drink for a drink, a dish for a dish), else adds it. */
  static _order_swap_in(ids, sid) {
    for (const g of Game.order_groups()) {
      const opts = Game.order_options(g);
      if (!opts.has(sid)) {
        continue;
      }
      for (let k = 0; k < ids.size(); k++) {
        if (opts.has(ids[k])) {
          ids[k] = sid;
          return;
        }
      }
      break;
    }
    ids.append(sid);
  }

  /** He finished eating and stood up: clear his table, free the seat, send him
   *  to the shortest galla line with the prices locked at cooking. */
  on_traveller_done_eating(t) {
    let basket = 0.0;
    for (const v of t.tickets) {
      const tk = v;
      basket += tk.price;
      if (tk.item != null) {
        this._clear_item(tk.item);
        tk.item = null;
      }
    }
    t.basket_total = basket;
    const seat_i = t.seat;
    if (seat_i >= 0 && seat_i < this.seats_occ.size() && this.seats_occ[seat_i] === t) {
      this.seats_occ[seat_i] = null;
    }
    const g = this._pick_galla(t);
    if (g == null) {
      this._mark_unpaid(t);
      t.leave_now([]);
    } else {
      let via = Layout3.galla_chain();
      if (seat_i >= 0) {
        via = Layout3.route(Layout3.seat_chain(seat_i), Layout3.galla_chain());
      }
      via = Layout3.smooth(t.position, via, Layout3.obstacle_mask());
      t.begin_galla(g, via);
      g.enqueue(t);
    }
    t.seat = -1;
    this._serve_door_line();
  }

  _pick_galla(t) {
    let best = null;
    let best_load = 1 << 30;
    let best_d = INF;
    for (const g of this.gallas) {
      const l = g.line_load();
      const d = t.position.distance_squared_to(g.pay_spot);
      if (l < best_load || (l === best_load && d < best_d)) {
        best = g;
        best_load = l;
        best_d = d;
      }
    }
    return best;
  }

  // ================================================================ kitchen -> waiters
  _on_ticket_started(st, tkv) {
    const tk = tkv instanceof StationNode.Ticket ? tkv : null;
    const t = tk != null ? tk.traveller : null;
    this.ticket_started.emit(t, st, tk);
    this.station_service_started.emit(st);
  }

  _on_item_ready(st, tkv) {
    const tk = tkv instanceof StationNode.Ticket ? tkv : null;
    if (tk == null) {
      return;
    }
    Game.task_event('served', { 'station': tk.station_id, 'dish': Game.dish_key(tk.dish_id) });
    this.dish_served[tk.dish_id] = int(dget(this.dish_served, tk.dish_id, 0)) + 1;
    this.item_ready.emit(tk.traveller, st, tk);
    this._dispatch_waiters();
  }

  /** WHOLE-ORDER DISPATCH (user decision 2026-10-20: a waiter carries a
   *  traveller's whole order in one trip). Seated travellers' orders wait in
   *  _orders (oldest first). A free waiter takes an order once he would stand
   *  at its passes for at most Game.waiter_value("order_early_s") in total:
   *  for every order of passes (all permutations, <= 3 items) Sim adds up his
   *  walk to each pass (_walk_est), the wait there for an item still cooking
   *  (StationNode.ticket_eta), the pick, the walk to the table and the serve,
   *  and keeps the quickest. So he sets off while the last roti is still in
   *  the tandoor and arrives as it lands - never walks to a pass and back again
   *  for the second item, and rarely stands idle at a pass. An item still
   *  waiting for a cook is never waited for (ticket_eta INF: no pass jam can
   *  hold a waiter at a pass). Among the free
   *  waiters the one who would finish the order first gets it. In the tutorial
   *  (not done) every item must already be on its pass (Raju's beats follow the
   *  kulhad landing on the pass, as before).
   *  CORE AND FEEL C2.8 / C3.4 (free play): _dispatch_free_play. The tutorial
   *  keeps this 0.3.7 loop (_dispatch_tutorial) so its beats keep their timing. */
  _dispatch_waiters() {
    if (this._dispatching) {
      return;
    }
    this._dispatching = true;
    if (Game.is_tutorial_done()) {
      this._dispatch_free_play();
    } else {
      this._dispatch_tutorial();
    }
    this._dispatching = false;
  }

  /** The 0.3.7 dispatch: orders oldest first, each to the free waiter who would
   *  finish it first. */
  _dispatch_tutorial() {
    let i = 0;
    while (i < this._orders.size()) {
      let free_n = 0;
      for (const w of this.waiters) {
        if (w.is_free()) {
          free_n += 1;
        }
      }
      if (free_n === 0) {
        break;
      }
      const tv = this._orders[i];
      if (!is_instance_valid(tv)) {
        this._orders.remove_at(i);
        continue;
      }
      const tks = this._open_tickets(tv);
      if (tks.is_empty()) {
        this._orders.remove_at(i);
        continue;
      }
      let best_w = null;
      let best = {};
      for (const w of this.waiters) {
        if (!w.is_free()) {
          continue;
        }
        const plan = this._plan_order(w, tks);
        if (dempty(plan) || !bool(plan['ok'])) {
          continue;
        }
        if (best_w == null || float(plan['finish']) < float(best['finish'])) {
          best_w = w;
          best = plan;
        }
      }
      if (best_w == null) {
        i += 1;
        continue;
      }
      this._orders.remove_at(i);
      this._assign(best_w, best['seq'], 1);
    }
  }

  /** C2.8 (free play): while a waiter is free, the (waiter, order) pair to
   *  dispatch next among the plannable ones (_plan_order "ok"): an order with a
   *  plate that has waited WAIT_RING_S goes first (the oldest order first,
   *  _urgent_age; a hall order counts HALL_AGE_LEAD s older), else the quickest
   *  trip (walk + pass waits + serve) of any free waiter. C3.4: a waiter whose tray takes k > 1 orders adds up to k - 1
   *  orders whose items are all READY at tables in the same area (_bundle). */
  _dispatch_free_play() {
    let guard = 0;
    while (guard < 12) {
      guard += 1;
      const free = [];
      for (const w of this.waiters) {
        if (w.is_free()) {
          free.append(w);
        }
      }
      if (free.is_empty()) {
        return;
      }
      const now = Traveller.now_s();
      let best_w = null;
      let best_t = null;
      let best_plan = {};
      let best_age = -1.0;
      let best_f = INF;
      let i = 0;
      while (i < this._orders.size()) {
        const tv = this._orders[i];
        if (!is_instance_valid(tv)) {
          this._orders.remove_at(i);
          continue;
        }
        const t = tv;
        const tks = this._open_tickets(t);
        if (tks.is_empty()) {
          this._orders.remove_at(i);
          continue;
        }
        i += 1;
        let age = Sim._urgent_age(tks, now);
        const urgent = age >= 0.0;
        if (urgent && this._is_hall_seat(t.seat)) {
          age += HALL_AGE_LEAD;     // (the hall's extra walk; see HALL_AGE_LEAD)
        }
        for (const w of free) {
          const plan = this._plan_order(w, tks);
          if (dempty(plan) || !bool(plan['ok'])) {
            continue;
          }
          const f = float(plan['finish']);
          let better = best_w == null;
          if (!better) {
            const b_urgent = best_age >= 0.0;
            if (urgent !== b_urgent) {
              better = urgent;
            } else if (urgent && absf(age - best_age) > 0.001) {
              better = age > best_age;
            } else {
              better = f < best_f - 0.001;
            }
          }
          if (better) {
            best_w = w;
            best_t = t;
            best_plan = plan;
            best_age = age;
            best_f = f;
          }
        }
      }
      if (best_w == null) {
        return;
      }
      this._orders.erase(best_t);
      let seq = best_plan['seq'];
      let n = 1;
      const k = best_w.max_orders();
      if (k > 1) {
        const extras = this._bundle_extras(best_t, k - 1);
        if (!extras.is_empty()) {
          const all = seq.duplicate();
          for (const et of extras) {
            this._orders.erase(et);
            all.append_array(this._open_tickets(et));
          }
          seq = this._bundle_seq(best_w, all);
          n += extras.size();
        }
      }
      this._assign(best_w, seq, n);
    }
  }

  /** Hands `seq` (tickets in pass order; `n_orders` travellers) to `w`. */
  _assign(w, seq, n_orders) {
    for (const v of seq) {
      const tk = v;
      if (tk.state === StationNode.TK.READY) {
        tk.state = StationNode.TK.ASSIGNED;
      }
    }
    w.assign_order(seq);
    this._trips_n += 1;
    this._trip_orders_n += n_orders;
    for (const v of seq) {
      const tk = v;
      this.waiter_assigned.emit(w, tk.traveller, tk);
    }
  }

  /** Urgency of an order (C2.8): -1 when no plate of it has waited
   *  WAIT_RING_S (nor is held finished in a cook's hands: pass full, no plate
   *  stool), else the seconds since the order was placed - urgent orders go
   *  oldest order first, so far tables (and held plates) never starve. */
  static _urgent_age(tks, now) {
    let urgent = false;
    let placed = INF;
    for (const v of tks) {
      const tk = v;
      placed = minf(placed, tk.created_at);
      if (tk.state === StationNode.TK.READY) {
        if (now - tk.ready_at >= WAIT_RING_S) {
          urgent = true;
        }
      } else if (tk.state === StationNode.TK.COOKING && tk.station != null && is_instance_valid(tk.station)
          && tk.station.is_pickable(tk)) {
        urgent = true;
      }
    }
    return urgent && placed < INF ? now - placed : -1.0;
  }

  /** C3.4: up to `n` more waiting orders for the tray of the waiter taking
   *  `primary`: every item READY and pickable, the seat in the same area,
   *  nearest to the primary's seat first. */
  _bundle_extras(primary, n) {
    const out = [];
    if (primary == null || !is_instance_valid(primary)) {
      return out;
    }
    const area = Sim._seat_area(primary.seat);
    const p0 = Layout3.seat_pos(primary.seat);
    const cands = [];
    for (const tv of this._orders) {
      if (!is_instance_valid(tv) || tv === primary) {
        continue;
      }
      const t = tv;
      if (Sim._seat_area(t.seat) !== area) {
        continue;
      }
      const tks = this._open_tickets(t);
      if (tks.is_empty()) {
        continue;
      }
      let all_ready = true;
      for (const v of tks) {
        const tk = v;
        if (tk.state !== StationNode.TK.READY || tk.station == null || !is_instance_valid(tk.station)
            || !tk.station.is_pickable(tk)) {
          all_ready = false;
          break;
        }
      }
      if (all_ready) {
        cands.append([p0.distance_squared_to(Layout3.seat_pos(t.seat)), t]);
      }
    }
    cands.sort_custom((a, b) => float(a[0]) < float(b[0]));
    for (const c of cands) {
      if (out.size() >= n) {
        break;
      }
      out.append(c[1]);
    }
    return out;
  }

  /** C3.4: the pass order for a bundle: tickets grouped by station, the groups
   *  in the order of the quickest round (walk + waits) from where `w` stands. */
  _bundle_seq(w, tks) {
    const groups = {};
    const keys = [];
    for (const v of tks) {
      const tk = v;
      if (!dhas(groups, tk.station_id)) {
        groups[tk.station_id] = [];
        keys.append(tk.station_id);
      }
      groups[tk.station_id].append(tk);
    }
    for (const id of keys) {
      groups[id].sort_custom((a, b) => a.pass_slot < b.pass_slot);
    }
    const sp = maxf(0.1, w.speed);
    let best = [];
    let best_t = INF;
    for (const perm of Sim._perms_all(keys)) {
      let t = 0.0;
      let pos = w.position;
      const seq = [];
      for (const id of perm) {
        for (const v of groups[id]) {
          const tk = v;
          const pk = Layout3.pass_pickup(tk.station_id, maxi(0, tk.pass_slot));
          t += this._walk_est(pos, pk) / sp;
          const e = tk.station != null && is_instance_valid(tk.station) ? tk.station.ticket_eta(tk) : 0.0;
          if (e > t && e < INF) {
            t = e;
          }
          t += Waiter.PICK_TIME;
          pos = pk;
          seq.append(tk);
        }
      }
      if (t < best_t - 0.001) {
        best_t = t;
        best = seq;
      }
    }
    return best;
  }

  /** Every order of up to 4 keys (stations). */
  static _perms_all(a) {
    const out = [];
    if (a.size() <= 1) {
      out.append(a.duplicate());
      return out;
    }
    for (let i = 0; i < a.size(); i++) {
      const rest = a.duplicate();
      const head = rest.pop_at(i);
      for (const p of Sim._perms_all(rest)) {
        const q = [head];
        q.append_array(p);
        out.append(q);
      }
    }
    return out;
  }

  /** His tickets nobody is fetching yet (empty = nothing to dispatch: gone,
   *  not seated, or already on its way). */
  _open_tickets(t) {
    const out = [];
    if (t == null || !is_instance_valid(t) || t.state !== Traveller.S.SEATED) {
      return out;
    }
    for (const v of t.tickets) {
      const tk = v;
      if (tk == null || tk.waiter != null) {
        continue;
      }
      if (tk.state === StationNode.TK.SERVED || tk.state === StationNode.TK.CANCELLED || tk.state === StationNode.TK.CARRIED) {
        continue;
      }
      out.append(tk);
    }
    return out;
  }

  /** Waiter `w` fetching `tks` from where he stands: {"seq" (passes in visiting
   *  order), "finish" (s until the order is on the table), "wait" (s standing
   *  at passes), "ok" (dispatch now: wait within order_early_s; in the tutorial
   *  only with every item ready)}; {} when an item has no station. */
  _plan_order(w, tks) {
    const tutorial = !Game.is_tutorial_done();
    let early = maxf(0.0, float(Game.waiter_value('order_early_s', ORDER_EARLY)));
    if (!tutorial) {
      // C2.8: away from his spot, waiting at the pass beats a walk home and back
      // ("away" by real distance, as Waiter.go_home: _walk_est is not 0 on the spot)
      const hm = Layout3.waiter_home(w.index);
      if (new Vector2(w.position.x - hm.x, w.position.z - hm.z).length() > HOME_NEAR) { // lint-ok: str-length
        early += 2.0 * this._walk_est(w.position, hm) / maxf(0.1, w.speed);
      }
    }
    const etas = new Map();   // (Ticket keys)
    for (const v of tks) {
      const tk = v;
      if (tk.station == null || !is_instance_valid(tk.station)) {
        return {};
      }
      const e = tk.station.ticket_eta(tk);
      if (e === INF) {
        return {};
      }
      if (tutorial && e > 0.0) {
        return { 'ok': false, 'finish': INF, 'wait': INF, 'seq': tks };
      }
      dset(etas, tk, e);
    }
    const seat = tks[0].seat;
    const stand = Layout3.seat_serve_stand(seat);
    const sp = maxf(0.1, w.speed);
    const tail = Waiter.serve_time(tks.size());
    let best = {};
    for (const perm of Sim._perms(tks)) {
      const seq = perm;
      let t = 0.0;
      let wait = 0.0;
      let pos = w.position;
      for (const v of seq) {
        const tk = v;
        const pk = Layout3.pass_pickup(tk.station_id, maxi(0, tk.pass_slot));
        t += this._walk_est(pos, pk) / sp;
        const e = float(dget(etas, tk));
        if (e > t) {
          wait += e - t;
          t = e;
        }
        t += Waiter.PICK_TIME;
        pos = pk;
      }
      t += this._walk_est(pos, stand) / sp + tail;
      if (dempty(best) || t < float(best['finish']) - 0.001
          || (absf(t - float(best['finish'])) <= 0.001 && wait < float(best['wait']))) {
        best = { 'seq': seq, 'finish': t, 'wait': wait };
      }
    }
    best['ok'] = float(best['wait']) <= early + 0.0001;
    return best;
  }

  /** Rough walk length a -> b inside the dhaba: halfway between the straight
   *  line and the aisle route (out to the AISLE_Z aisle, along it, back in) that
   *  Layout3.smooth() string-pulls. */
  _walk_est(a, b) {
    const d_aisle = absf(a.z - Layout3.AISLE_Z) + absf(a.x - b.x) + absf(b.z - Layout3.AISLE_Z);
    const d_line = new Vector2(b.x - a.x, b.z - a.z).length(); // lint-ok: str-length
    return 0.5 * (d_aisle + d_line);
  }

  /** All orders of up to 3 items (more: as given and reversed). */
  static _perms(a) {
    const out = [];
    if (a.size() <= 1) {
      out.append(a.duplicate());
      return out;
    }
    if (a.size() > 3) {
      out.append(a.duplicate());
      const r = a.duplicate();
      r.reverse();
      out.append(r);
      return out;
    }
    for (let i = 0; i < a.size(); i++) {
      const rest = a.duplicate();
      const head = rest.pop_at(i);
      for (const p of Sim._perms(rest)) {
        const q = [head];
        q.append_array(p);
        out.append(q);
      }
    }
    return out;
  }

  /** C2.8: a waiter lingering at a table (Waiter.W.LINGER, free play) keeps
   *  waiting there while an order still to be taken will be ready within his
   *  walk home and back (+ order_early_s: the window in which _plan_order
   *  sends him from where he stands; cooking, or queued for a cook:
   *  _eta_est); else he walks home. */
  waiter_should_wait(w) {
    if (w == null || !Game.is_tutorial_done()) {
      return false;
    }
    const hm = Layout3.waiter_home(w.index);
    if (new Vector2(w.position.x - hm.x, w.position.z - hm.z).length() <= HOME_NEAR) { // lint-ok: str-length
      return false;
    }
    const dh = this._walk_est(w.position, hm);
    const rt = 2.0 * dh / maxf(0.1, w.speed) + maxf(0.0, float(Game.waiter_value('order_early_s', ORDER_EARLY)));
    for (const tv of this._orders) {
      if (!is_instance_valid(tv)) {
        continue;
      }
      const tks = this._open_tickets(tv);
      if (tks.is_empty()) {
        continue;
      }
      let e = 0.0;
      for (const v of tks) {
        e = maxf(e, this._eta_est(v));
      }
      if (e <= rt) {
        return true;
      }
    }
    return false;
  }

  /** Seconds until `tk`'s item is ready: ticket_eta, or for a ticket still
   *  queued for a cook, when a cook frees up (in queue order) plus its brew. */
  _eta_est(tk) {
    const st = tk.station;
    if (st == null || !is_instance_valid(st) || st.reveal_pending) {
      return INF;
    }
    const e = st.ticket_eta(tk);
    if (e < INF) {
      return e;
    }
    const q = st.queue.gfind(tk);
    if (q < 0 || st.slots.is_empty()) {
      return INF;
    }
    const frees = [];
    for (const v of st.slots) {
      const sl = v;
      switch (sl.phase) {
        case StationNode.P.IDLE:
          frees.append(0.0);
          break;
        case StationNode.P.DELAY:
          frees.append(maxf(0.0, sl.delay) + Game.dish_cook_time(st.id, sl.ticket != null ? sl.ticket.dish_id : ''));
          break;
        case StationNode.P.RUN:
          frees.append(maxf(0.0, sl.duration - sl.elapsed));
          break;
        default:
          frees.append(Game.dish_cook_time(st.id, ''));     // holding: until a waiter clears the pass
          break;
      }
    }
    frees.gsort();
    const brew = maxf(0.05, Game.dish_cook_time(st.id, tk.dish_id)) + StationNode.NEXT_DELAY;
    const c = frees.size();
    return frees[q % c] + float(floori(float(q) / float(c))) * brew + brew;
  }

  /** Free waiters and orders still waiting for their items: re-plan now and
   *  then (the cooks' timers move on), at most every DISPATCH_POLL s. */
  _tick_dispatch(delta) {
    if (this._orders.is_empty()) {
      return;
    }
    this._dispatch_t -= delta;
    if (this._dispatch_t > 0.0) {
      return;
    }
    this._dispatch_t = DISPATCH_POLL;
    this._dispatch_waiters();
  }

  on_waiter_picked(w, tk) {
    // Station menus (--stats dish check): the lifted item is the dish's model.
    if (tk.item != null && is_instance_valid(tk.item)) {
      this.dish_checks += 1;
      const want = Sim.item_model_for(tk.station_id, tk.dish_id);
      if (str(tk.item.get_meta('pool_id', '')) !== want) {
        this.dish_mismatch += 1;
        print(fmt('[dish] mismatch at pick-up: ticket %s item %s (want %s)', tk.dish_id, str(tk.item.get_meta('pool_id', '')), want));
      }
    }
    this.waiter_picked.emit(w, tk.traveller, tk);
  }

  /** The order key the ramp measures waiter trips by: the stations of one
   *  order in route order ("chai", "chai+tandoor"). */
  static order_key(ids) {
    const parts = [];
    for (const v of ids) {
      parts.append(str(v));
    }
    return parts.join('+');
  }

  /** Ramp: a waiter delivered a whole order; `busy_s` = unpaused seconds from
   *  taking the order to the last item on the table, less any wait at a pass
   *  (he starts from the last table or his spot), running mean per order key. */
  on_waiter_order_done(_w, tks, busy_s) {
    if (tks.is_empty() || busy_s <= 0.3 || busy_s > 60.0) {
      return;
    }
    const ids = [];
    for (const v of tks) {
      const tk = v;
      ids.append(tk.station_id);
    }
    const key = Sim.order_key(ids);
    this._trip_s[key] = lerpf(this.waiter_trip_s(key), busy_s, RAMP_TRIP_ALPHA);
  }

  /** The item is on his table: task "served", food wait, he starts eating. */
  on_waiter_served(w, tk) {
    const t = tk.traveller;
    if (t == null || !is_instance_valid(t) || t.state === Traveller.S.GONE) {
      if (tk.item != null) {
        this._release_item(tk.item);
        tk.item = null;
      }
      return;
    }
    // Station menus (--stats dish check): the bubble he showed named this dish.
    const bkey = t.bubble_key();
    if (bkey !== '') {
      this.dish_checks += 1;
      if (!bkey.gsplit('+', false).has(tk.dish_id)) {
        this.dish_mismatch += 1;
        print(fmt("[dish] mismatch at serve: ticket %s, bubble '%s'", tk.dish_id, bkey));
      }
    }
    this.traveller_served.emit(t, tk.station);
    this.item_served.emit(w, t, tk);
    t.on_item_served(tk);
    if (t.pending <= 0 && t.sat_at >= 0.0) {
      const fw = Traveller.now_s() - t.sat_at;
      this.food_wait_sum += fw;
      this.food_wait_n += 1;
      this.food_wait_max = maxf(this.food_wait_max, fw);
      if (this._is_hall_seat(t.seat)) {
        this._hall_fw_sum += fw;
        this._hall_fw_n += 1;
      } else {
        this._road_fw_sum += fw;
        this._road_fw_n += 1;
      }
      Game.report_food_wait(fw);
    }
  }

  /** A waiter has nothing in hand: next ready item, if any. */
  on_waiter_free(_w) {
    this._dispatch_waiters();
  }

  // ================================================================ items (pooled)
  /** Fallback box colour per pass item model (missing glb). */
  static ITEM_FALLBACK_COLORS = ITEM_FALLBACK_COLORS;

  /** Pass item model of a ticket: the dish's glb (Game.dish_item), else the
   *  station's dish-1 model (Layout3). */
  static item_model_for(station_id, dish_id = '') {
    const mid = dish_id !== '' ? Game.dish_item(station_id, dish_id) : '';
    return mid !== '' ? mid : Layout3.pass_item_model(station_id);
  }

  /** A pass item (kulhad / roti plate / the dish's own model) for `station_id`
   *  and `dish_id`, parented to Sim; pooled per model. */
  acquire_item(station_id, dish_id = '') {
    const mid = Sim.item_model_for(station_id, dish_id);
    if (dhas(this._item_pool, mid)) {
      const pool = this._item_pool[mid];
      while (!pool.is_empty()) {
        const it = pool.pop_back();
        if (is_instance_valid(it)) {
          it.visible = true;
          it.scale = Vector3.ONE;
          it.rotation = Vector3.ZERO;
          return it;
        }
      }
    }
    const col = dget(ITEM_FALLBACK_COLORS, mid, new Color(0.9, 0.72, 0.4));
    const n = Models.make(mid, ITEM_FALLBACK_SIZE, col);
    n.set_meta('pool_id', mid);
    this._no_shadows(n);
    this.add_child(n);
    return n;
  }

  _release_item(item) {
    if (item == null || !is_instance_valid(item)) {
      return;
    }
    item.visible = false;
    const par = item.get_parent();
    if (par !== this) {
      if (par != null) {
        par.remove_child(item);
      }
      this.add_child(item);
    }
    const mid = str(item.get_meta('pool_id', ''));
    if (mid === '') {
      item.queue_free();
      return;
    }
    if (!dhas(this._item_pool, mid)) {
      this._item_pool[mid] = [];
    }
    const pool = this._item_pool[mid];
    pool.append(item);
  }

  /** Empty kulhad / plate shrinks away when the traveller stands up. */
  _clear_item(item) {
    if (item == null || !is_instance_valid(item)) {
      return;
    }
    const tw = item.create_tween();
    tw.tween_property(item, 'scale', Vector3.ONE.mul(0.01), 0.15).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_IN);
    tw.tween_callback(bindv(this.cb('_release_item'), item));
  }

  _no_shadows(n) {
    if (n instanceof GeometryInstance3D) {
      n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    }
    for (const c of n.get_children()) {
      this._no_shadows(c);
    }
  }

  // ================================================================ tables + ghost
  _sync_tables(with_fx) {
    const n = clampi(Game.table_count(), 0, Layout3.table_max_layout());
    let added = -1;
    while (this.tables_built < n) {
      const i = this.tables_built;
      this._add_table(i, with_fx);
      this.tables_built += 1;
      added = i;
      if (with_fx) {
        this.table_added.emit(i);
      }
    }
    this._update_ghost();
    // C3.2: a table bought now seats the door line, its own seats first
    this._serve_door_line(with_fx ? added : -1);
  }

  _add_table(i, with_fx) {
    const root = new Node3D();
    root.name = fmt('TableSet%d', i + 1);
    root.position = Layout3.table_pos(i);
    this.add_child(root);
    const parts = this._make_set_models(root, i);
    if (OS.is_debug_build() && this._variant_s === 'family' && Layout3.is_hall_table(i)) {
      print(fmt('[sim] table %d model %s', i, !parts.is_empty() ? str(parts[0].name) : '-'));
    }
    // Round 2 step 2: a built table's box stops at TABLE_TAP_H, so a waiter
    // serving at its end stays tappable (his head and shoulders are above it).
    const ts = Layout3.table_tap_size();
    const area = StationNode.make_tap_area(new Vector3(ts.x, minf(ts.y, TABLE_TAP_H), ts.z), 'tables');
    area.set_meta('table_index', i);
    root.add_child(area);
    this.table_nodes.append(root);
    if (!with_fx) {
      return;
    }
    // J18-style pop-in: table first, then the two charpais.
    let k = 0;
    for (const v of parts) {
      const p = v;
      p.scale = Vector3.ONE.mul(0.01);
      const tw = p.create_tween();
      tw.tween_interval(0.07 * float(k));
      tw.tween_property(p, 'scale', Vector3.ONE, TABLE_POP).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
      k += 1;
    }
    Fx.build_fx(root.position, null, 'table_knock');
  }

  /** dining_table + one charpai on each long side; returns the three nodes.
   *  C6.1 (W2-WORLD): a hall set (Layout3.table_model(i), "family_table": the
   *  table with its cloth and two cushioned benches, the dining-set footprint)
   *  is one model when its glb exists. */
  _make_set_models(root, i = -1) {
    const out = [];
    const tm = i >= 0 && this._variant_s === 'family' ? Layout3.table_model(i) : '';
    if (tm !== '' && CharacterRig.model_exists(tm)) {
      const ft = Models.make(tm);
      root.add_child(ft);
      out.append(ft);
      return out;
    }
    const sm = Layout3.set_models();
    const tbl = Models.make(str(sm[0]), new Vector3(1.7, 0.5, 0.8), new Color(0.55, 0.36, 0.2));
    root.add_child(tbl);
    out.append(tbl);
    for (let k = 0; k < 2; k++) {
      const sz = k === 0 ? -Layout3.CHARPAI_Z : Layout3.CHARPAI_Z;
      const cp = Models.make(str(sm[k + 1]), new Vector3(1.6, 0.42, 0.86), new Color(0.72, 0.52, 0.3));
      cp.position = new Vector3(0.0, 0.0, sz);
      root.add_child(cp);
      out.append(cp);
    }
    return out;
  }

  /** Cyan ghost of the next purchasable set (tap -> SEATING panel). */
  _update_ghost() {
    const idx = this.tables_built;
    const maxn = mini(Game.table_max(), Layout3.table_max_layout());
    if (idx >= maxn) {
      this._remove_ghost();
      return;
    }
    if (this._ghost != null && this._ghost_index === idx) {
      return;
    }
    this._remove_ghost();
    this._ghost = new Node3D();
    this._ghost.name = 'GhostTable';
    this._ghost.position = Layout3.table_pos(idx);
    this.add_child(this._ghost);
    this._make_set_models(this._ghost, idx);
    this._apply_ghost(this._ghost);
    const area = StationNode.make_tap_area(Layout3.table_tap_size(), 'ghost_table');
    area.set_meta('table_index', idx);
    this._ghost.add_child(area);
    this._ghost_index = idx;
    this._ghost.scale = Vector3.ONE.mul(0.01);
    const tw = this._ghost.create_tween();
    tw.tween_property(this._ghost, 'scale', Vector3.ONE, 0.3).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
  }

  _apply_ghost(n) {
    if (n instanceof MeshInstance3D) {
      const mi = n;
      mi.material_override = this._ghost_mat;
      mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    }
    for (const c of n.get_children()) {
      this._apply_ghost(c);
    }
  }

  _remove_ghost() {
    if (this._ghost != null) {
      this._ghost.queue_free();
    }
    this._ghost = null;
    this._ghost_index = -1;
  }

  // ================================================================ waiters
  _build_waiter_stand() {
    this.tray_rack = Models.make(Layout3.tray_rack_model(), new Vector3(0.66, 1.05, 0.38), new Color(0.76, 0.78, 0.82));
    this.tray_rack.name = 'TrayRack';
    this.tray_rack.position = Layout3.TRAY_RACK;
    this.tray_rack.set_indexed('rotation:y', Layout3.TRAY_RACK_YAW);
    this.add_child(this.tray_rack);
    this.waiter_area = StationNode.make_tap_area(Layout3.WAITER_TAP_SIZE, 'waiters');
    this.waiter_area.position = Layout3.WAITER_TAP_CENTER;
    this.add_child(this.waiter_area);
  }

  _sync_waiters(with_fx) {
    const n = maxi(1, Game.waiter_count());
    const hired = [];
    while (this.waiters.size() < n) {
      const w = new Waiter();
      this.add_child(w);
      w.setup(this, this.waiters.size());
      this.waiters.append(w);
      this.waiter_added.emit(w);
      if (with_fx) {
        w.scale = Vector3.ONE.mul(0.01);
        const tw = w.create_tween();
        tw.tween_property(w, 'scale', Vector3.ONE, 0.3).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
        hired.append(w);
      }
    }
    for (const w of this.waiters) {
      w.refresh_speed();
      w.refresh_tray();
    }
    // C3.1: the new waiter pops in and takes the oldest waiting order at once
    for (const w of hired) {
      this._give_oldest_order(w);
    }
    // QA round 2: Raju's spot moves beside the rack once a second waiter is
    // hired (Layout3.waiter_home); an idle waiter off his spot walks over.
    if (Game.waiter_count() >= 2) {
      for (const v of this.waiters) {
        const iw = v;
        const h = Layout3.waiter_home(iw.index);
        if (iw.state === Waiter.W.IDLE && new Vector2(iw.position.x - h.x, iw.position.z - h.z).length() > 0.05) { // lint-ok: str-length
          iw.go_home();
        }
      }
    }
    this._dispatch_waiters();
  }

  /** C3.1: hands the newly hired `w` the open order whose READY plate has
   *  waited longest (all its items must have an ETA; in the tutorial every
   *  item READY), bypassing the quickest-trip choice once. */
  _give_oldest_order(w) {
    if (w == null || !w.is_free()) {
      return;
    }
    const tut = !Game.is_tutorial_done();
    const now = Traveller.now_s();
    let best_t = null;
    let best_tks = [];
    let best_ready = INF;
    for (const tv of this._orders) {
      if (!is_instance_valid(tv)) {
        continue;
      }
      const t = tv;
      const tks = this._open_tickets(t);
      if (tks.is_empty()) {
        continue;
      }
      let oldest = INF;
      let all_ready = true;
      let known = true;
      for (const v of tks) {
        const tk = v;
        if (tk.station == null || !is_instance_valid(tk.station) || tk.station.ticket_eta(tk) === INF) {
          known = false;
          break;
        }
        if (tk.state === StationNode.TK.READY) {
          oldest = minf(oldest, tk.ready_at);
        } else {
          all_ready = false;
        }
      }
      if (!known || oldest === INF || (tut && !all_ready)) {
        continue;
      }
      if (oldest < best_ready) {
        best_ready = oldest;
        best_t = t;
        best_tks = tks;
      }
    }
    if (best_t == null) {
      return;
    }
    const plan = this._plan_order(w, best_tks);
    if (dempty(plan)) {
      return;
    }
    this._orders.erase(best_t);
    this._assign(w, plan['seq'], 1);
    const waited = now - best_ready;
    this.waiter_took_order.emit(w.index, waited);
    if (OS.is_debug_build()) {
      print(fmt('[sim] waiter %d joins: takes the oldest order (waited %.1f s)', w.index + 1, waited));
    }
  }

  // ================================================================ ghost waiter (round 2 step 2)
  /** Shows (or hides) a pulsing cyan ghost of the next waiter at his spot by
   *  the rack, tappable ("ghost_waiter"). UiRoot calls it while the "+ WAITER"
   *  tag is up; it moves on (or goes) when a waiter is hired. */
  show_ghost_waiter(on) {
    const i = Game.waiter_count();
    if (on && Game.can_hire_waiter()) {
      if (this._ghost_waiter != null && this._ghost_waiter_i === i) {
        return;
      }
      this._remove_ghost_waiter(false);
      this._add_ghost_waiter(i);
    } else {
      this._remove_ghost_waiter(true);
    }
  }

  ghost_waiter_shown() {
    return this._ghost_waiter != null;
  }

  _add_ghost_waiter(i) {
    const root = new Node3D();
    root.name = 'GhostWaiter';
    root.position = Layout3.waiter_home(i);
    this.add_child(root);
    const ids = [];
    const nm = Game.waiter_staff_name(i);
    if (nm !== '' && !nm.begins_with('Waiter')) {
      ids.append(nm.to_lower());
    }
    ids.append_array(Waiter.MODELS[clampi(i, 0, Waiter.MODELS.size() - 1)]);
    const mid = CharacterRig.first_existing(ids);
    const rig = new CharacterRig();
    rig.name = 'Rig';
    rig.idle_amount = 0.6;
    root.add_child(rig);
    rig.setup(mid, CharacterRig.height_of(mid));
    rig.set_yaw(Layout3.yaw_of(Layout3.WAITER_FACING));
    rig.play('idle');
    this._apply_ghost_rig(rig);
    const area = StationNode.make_tap_area(new Vector3(0.7, 1.2, 0.7), 'ghost_waiter');
    area.set_meta('waiter_index', i);
    root.add_child(area);
    this._ghost_waiter = root;
    this._ghost_waiter_i = i;
    root.scale = Vector3.ONE.mul(0.01);
    const tw = root.create_tween();
    tw.tween_property(root, 'scale', Vector3.ONE, 0.3).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
  }

  /** The ghost material on every mesh of the rig except its blob shadow. */
  _apply_ghost_rig(n) {
    if (n.name === 'BlobShadow') {
      return;
    }
    if (n instanceof MeshInstance3D) {
      const mi = n;
      mi.material_override = this._ghost_mat;
      mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    }
    for (const c of n.get_children()) {
      this._apply_ghost_rig(c);
    }
  }

  _remove_ghost_waiter(fade) {
    if (this._ghost_waiter == null) {
      return;
    }
    const g = this._ghost_waiter;
    this._ghost_waiter = null;
    this._ghost_waiter_i = -1;
    if (fade && g.is_inside_tree()) {
      const tw = g.create_tween();
      tw.tween_property(g, 'scale', Vector3.ONE.mul(0.01), 0.15).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_IN);
      tw.tween_callback(g.cb('queue_free'));
    } else {
      g.queue_free();
    }
  }

  // ================================================================ waiting orders (round 2 step 2)
  /** The tutorial's waiter beat: `n` travellers sit down at once at free seats
   *  (popping in at the seat's approach point) and order; their plates land on
   *  the pass together and wait for the waiters, with wait rings from the start.
   *  Returns how many sat down (fewer when the seats run out). */
  inject_orders(n = 3) {
    let done = 0;
    for (let k = 0; k < n; k++) {
      const s = this._find_free_seat();
      if (s < 0) {
        break;
      }
      // A fixed model (no draw on the pacing rng: the tutorial's timing).
      const mid = CharacterRig.first_existing(TRAVELLER_MODELS[(k * 2 + 1) % TRAVELLER_MODELS.size()]);
      const ap = Layout3.seat_approach(s);
      const t = this._make_traveller(ap, mid);
      if (this.traffic != null) {
        const slot = this.traffic.take_rider(1);
        if (slot >= 0) {
          t.home_slot = slot;
          t.home_visit = this.traffic.rider_visit(slot);
        }
      }
      t.set_meta('injected_order', true);
      this.seats_occ[s] = t;
      t.place_at(ap, Layout3.seat_facing(s));
      t.pop_in();
      t.go_to_seat(s, [ap]);
      done += 1;
    }
    if (done > 0) {
      this._inject_until = this.sim_clock + 4.0;
      if (!this.traveller_seated.is_connected(this.cb('_mark_injected'))) {
        this.traveller_seated.connect(this.cb('_mark_injected'), CONNECT_DEFERRED);
      }
    }
    return done;
  }

  _mark_injected(t, _seat) {
    if (this.sim_clock > this._inject_until && this.traveller_seated.is_connected(this.cb('_mark_injected'))) {
      this.traveller_seated.disconnect(this.cb('_mark_injected'));
    }
    if (t == null || !is_instance_valid(t) || !t.has_meta('injected_order')) {
      return;
    }
    for (const v of t.tickets) {
      dset(this._ring_now, v, true);
    }
  }

  /** Plates waiting on a pass for a waiter: READY, nobody coming yet, for
   *  WAIT_RING_S s (an injected order's at once) -> an orange ring under each. */
  _tick_rings(delta) {
    this._ring_clock += delta;
    this._ring_t += delta;
    if (this._ring_t >= RING_POLL) {
      this._ring_t = 0.0;
      this._sync_rings();
    }
    if (dempty(this._rings)) {
      return;
    }
    const k = 0.5 + 0.5 * sin(this._ring_clock * 6.0);
    if (this._ring_mat != null) {
      this._ring_mat.albedo_color = new Color(RING_COLOR.r, RING_COLOR.g, RING_COLOR.b, 0.55 + 0.4 * k);
    }
    for (const v of dvalues(this._rings)) {
      const r = v;
      r.scale = Vector3.ONE.mul(1.0 + 0.08 * k);
    }
  }

  _sync_rings() {
    const now = Traveller.now_s();
    const want = new Map();   // (Ticket keys)
    let held_n = 0;
    for (const sv of dvalues(this.stations)) {
      const st = sv;
      held_n += Sim._held_of(st).size();
      // (C2.3: plates held on the plate stool ring too)
      for (const tk of this._waiting_plates(st)) {
        if (now - tk.ready_at >= WAIT_RING_S || dhas(this._ring_now, tk)) {
          dset(want, tk, tk.item.global_position);
        }
      }
    }
    this._held_max = maxi(this._held_max, held_n);
    for (const tk of dkeys(this._rings)) {
      if (!dhas(want, tk)) {
        const r = dget(this._rings, tk);
        r.visible = false;
        this._ring_pool.append(r);
        derase(this._rings, tk);
        derase(this._ring_now, tk);
      }
    }
    for (const tk of dkeys(want)) {
      let r2 = dget(this._rings, tk, null);
      if (r2 == null) {
        r2 = this._new_ring();
        dset(this._rings, tk, r2);
      }
      const p = dget(want, tk);
      r2.global_position = new Vector3(p.x, p.y + 0.012, p.z);
      r2.visible = true;
    }
    // Forget injected tickets that are gone.
    for (const tk of dkeys(this._ring_now)) {
      const t = tk instanceof StationNode.Ticket ? tk : null;
      if (t == null || t.state === StationNode.TK.SERVED || t.state === StationNode.TK.CANCELLED) {
        derase(this._ring_now, tk);
      }
    }
  }

  _new_ring() {
    if (!this._ring_pool.is_empty()) {
      return this._ring_pool.pop_back();
    }
    if (this._ring_mat == null) {
      this._ring_mat = new StandardMaterial3D();
      this._ring_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED;
      this._ring_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA;
      this._ring_mat.albedo_color = RING_COLOR;
      this._ring_mat.no_depth_test = false;
      this._ring_mesh = new TorusMesh();
      this._ring_mesh.inner_radius = 0.125;
      this._ring_mesh.outer_radius = 0.19;
      this._ring_mesh.rings = 24;
      this._ring_mesh.ring_segments = 6;
    }
    const r = new MeshInstance3D();
    r.name = 'WaitRing';
    r.mesh = this._ring_mesh;
    r.material_override = this._ring_mat;
    r.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    r.scale = new Vector3(1.0, 1.0, 1.0);
    this.add_child(r);
    return r;
  }

  // ================================================================ stations / gallas
  _add_station(id, with_fx) {
    if (dhas(this.stations, id)) {
      return;
    }
    if (!Layout3.STATION_IDS.has(id)) {
      push_warning(fmt("Sim: no Layout3 position for station '%s'", id));
      return;
    }
    const st = new StationNode();
    this.add_child(st);
    st.setup(id, this);
    this.stations[id] = st;
    this._cooks_seen[id] = Game.station_employees(id);     // (a build or a load is no hire)
    st.ticket_started.connect(this.cb('_on_ticket_started'));
    st.item_ready.connect(this.cb('_on_item_ready'));
    this.station_added.emit(st);
    if (with_fx) {
      Fx.build_fx(Layout3.station_pos(id));
    }
  }

  _sync_gallas(rebalance = false) {
    const n = maxi(1, Game.galla_count());
    while (this.gallas.size() < n) {
      const g = new GallaNode();
      this.add_child(g);
      g.setup(this.gallas.size());
      g.service_started.connect(this.cb('_on_galla_service_started'));
      g.sold.connect(this.cb('_on_galla_sold'));
      this.gallas.append(g);
      this.galla_added.emit(g);
      if (rebalance && this.gallas.size() > 1) {
        this._rebalance_into(g);
      }
    }
  }

  /** A galla was just hired: the back of the longest line walks over (spec
   *  3.3: a new galla gets its first payer within ~1.5 s), until the lines even out. */
  _rebalance_into(g) {
    let guard = 0;
    while (guard < 12) {
      guard += 1;
      let src = null;
      for (const o of this.gallas) {
        if (o !== g && (src == null || o.queue.size() > src.queue.size())) {
          src = o;
        }
      }
      if (src == null || src.queue.size() <= g.line_count()) {
        return;
      }
      const t = src.queue[src.queue.size() - 1];
      src.remove(t);
      t.begin_galla(g, []);
      g.enqueue(t);
    }
  }

  _on_building_built(id) {
    if (id === 'tandoor') {
      this._remove_tandoor_lock();
    }
    if (Layout3.BUILD_PAD_IDS.has(id)) {
      // Menu expansion §6: the ghost fades, the station is added hidden (no
      // cooking yet) and pops in 0.35 s after the Daftar closes.
      if (this._pad_id === id) {
        this._remove_build_pad(true);
      }
      this._add_station(id, false);
      const st = this.get_station(id);
      if (st != null) {
        st.begin_hidden();
      }
      Fx.build_fx(Layout3.station_pos(id));
      this._reveal_q.append(id);
      this._reveal_wait = this._panel_open() ? REVEAL_DELAY : 0.0;
    } else {
      this._add_station(id, true);
    }
    this._update_build_pad();
    if (id === 'lassi') {
      this._apply_free_play_taps();
    }
  }

  // ================================================================ build pads (menu expansion §6)
  /** The station the ghost pad sells ("" = none shown). BuildTag reads it. */
  ghost_station_id() {
    return this._pad_id;
  }

  /** World point the BuildTag's pointer sits on (Layout3.build_tag_point:
   *  BUILD_TAG_Y over the station, or a BUILD_TAG_POINTS anchor). */
  build_pad_point(id) {
    return Layout3.build_tag_point(id);
  }

  /** Shown while the tutorial is done and the next build is a pad station. */
  _wanted_pad() {
    if (!Game.is_tutorial_done()) {
      return '';
    }
    const nb = Game.next_build_id();
    return Layout3.BUILD_PAD_IDS.has(nb) ? nb : '';
  }

  _update_build_pad(pop = true) {
    const want = this._wanted_pad();
    if (want === this._pad_id) {
      return;
    }
    this._remove_build_pad(pop);
    if (want === '') {
      return;
    }
    this._add_build_pad(want, pop);
    if (want === 'lassi') {
      this._apply_free_play_taps();
    }
  }

  /** Ghost of the station glb + a 0.02 m slab on its pad rect, both in the
   *  pulsing cyan ghost material; tap "build:<id>" on the station's own boxes. */
  _add_build_pad(id, pop) {
    const frame = new Node3D();
    frame.name = 'BuildPad_' + id;
    frame.position = Layout3.station_pos(id);
    frame.set_indexed('rotation:y', Layout3.station_yaw(id));
    this.add_child(frame);
    const model = Models.make(Layout3.station_model(id), Layout3.station_fallback_size(id), Layout3.station_fallback_color(id));
    frame.add_child(model);
    const r = Layout3.station_pad(id);
    const slab = new MeshInstance3D();
    slab.name = 'PadSlab';
    const bm = new BoxMesh();
    bm.size = new Vector3(r.size.x, 0.02, r.size.y);
    slab.mesh = bm;
    slab.position = new Vector3(r.position.x + r.size.x * 0.5, 0.01, r.position.y + r.size.y * 0.5);
    frame.add_child(slab);
    this._apply_ghost(frame);
    this._pad = frame;
    this._pad_id = id;
    this._pad_area = StationNode.make_tap_boxes(Layout3.station_tap_boxes(id), 'build:' + id);
    this.add_child(this._pad_area);
    Layout3.ghost_pad_id = id;
    if (pop) {
      frame.scale = Vector3.ONE.mul(0.01);
      const tw = frame.create_tween();
      tw.tween_property(frame, 'scale', Vector3.ONE, 0.3).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
    }
  }

  _remove_build_pad(fade) {
    if (this._pad_area != null) {
      this._pad_area.queue_free();
      this._pad_area = null;
    }
    if (this._pad != null) {
      const p = this._pad;
      if (fade && p.is_inside_tree()) {
        const tw = p.create_tween();
        tw.tween_property(p, 'scale', Vector3.ONE.mul(0.01), 0.15).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_IN);
        tw.tween_callback(p.cb('queue_free'));
      } else {
        p.queue_free();
      }
    }
    this._pad = null;
    this._pad_id = '';
    Layout3.ghost_pad_id = '';
  }

  _panel_open() {
    const ui = Refs.ui;
    if (ui == null || !is_instance_valid(ui)) {
      return false;
    }
    return str(ui.get('current_panel')) !== '';
  }

  /** Hidden stations pop in REVEAL_DELAY s after the last panel closed (at once
   *  when none was open: --buy, a KAAM build). */
  _tick_reveal(delta) {
    if (this._reveal_q.is_empty()) {
      return;
    }
    if (this._panel_open()) {
      this._reveal_wait = REVEAL_DELAY;
      return;
    }
    this._reveal_wait -= delta;
    if (this._reveal_wait > 0.0) {
      return;
    }
    const ids = this._reveal_q.duplicate();
    this._reveal_q.clear();
    for (const id of ids) {
      this.reveal_station(id);
    }
  }

  /** Pops a station added by a build in (prop, cooks, sparkles); its cooks
   *  start on the queued tickets. */
  reveal_station(id) {
    this._reveal_q.erase(id);
    const st = this.get_station(id);
    if (st != null && st.reveal_pending) {
      st.reveal();
      this._dispatch_waiters();
    }
  }

  /** Free-play tap boxes (§2.7) for the waiter stand and galla 1: from the first
   *  lassi pad (or a save with lassi built, or the family layout) on, for the
   *  rest of the session. */
  _apply_free_play_taps() {
    if (this._free_taps) {
      return;
    }
    this._free_taps = true;
    if (this.waiter_area != null) {
      // (C6.1: the family layout adds the hall waiter's spot)
      StationNode.set_tap_boxes(this.waiter_area, Layout3.waiter_tap_boxes_free());
    }
    if (!this.gallas.is_empty() && this.gallas[0].tap_area != null) {
      StationNode.set_tap_boxes(this.gallas[0].tap_area, Layout3.GALLA0_TAP_BOXES_FREE);
    }
  }

  _on_galla_changed(_index) {
    this._sync_gallas(true);
    this._open_fast_ease();
  }

  _on_station_changed(id) {
    if (dhas(this.stations, id)) {
      const st = this.stations[id];
      st.sync_staff();
      // C3.1: a cook hire (not LEVEL UP or SPEED) is a staff purchase too
      const cooks = Game.station_employees(id);
      if (cooks > int(dget(this._cooks_seen, id, cooks))) {
        this._open_fast_ease();
      }
      this._cooks_seen[id] = cooks;
    }
    if (this._pad_id === '') {
      this._update_build_pad();
    }
  }

  _on_waiter_changed() {
    this._sync_waiters(true);
    this._update_build_pad();
    this._open_fast_ease();
    // The ghost stood where the new waiter now stands: it moves on (UiRoot
    // shows it again at the next spot while its tag is still up).
    if (this._ghost_waiter != null && this._ghost_waiter_i !== Game.waiter_count()) {
      this._remove_ghost_waiter(false);
    }
  }

  _on_seating_changed() {
    this._sync_tables(true);
    this._open_fast_ease();
  }

  _on_signboard_changed(_level = 0) {
    this._open_fast_ease();
  }

  /** C3.1 (free play): the ramp re-reads the capacity on the next frame and
   *  eases up with FAST_EASE_TAU for FAST_EASE_WINDOW s. */
  _open_fast_ease() {
    if (!Game.is_tutorial_done()) {
      return;
    }
    this._fast_ease_until = this.sim_clock + FAST_EASE_WINDOW;
    this._rate_t = 0.0;
  }

  // ================================================================ signal mirrors
  _on_t_reached_galla(t, g) {
    this.traveller_reached_galla.emit(t, g);
  }

  _on_t_left(t) {
    this.travellers.erase(t);
    // Friend visits: a friend guest who left without paying is still owed.
    if (t != null && is_instance_valid(t) && t.friend_guest && int(t.get_meta('_cons', 0)) !== 1) {
      Game.friend_guest_lost();
    }
    const di = this.door_queue.gfind(t);
    if (di >= 0) {
      this.door_queue.remove_at(di);
    }
    const bi = this.bus_line.gfind(t);
    if (bi >= 0) {
      this.bus_line.remove_at(bi);
      this._shuffle_bus_line();
    }
    this._boarding.erase(t);
    for (let s = 0; s < this.seats_occ.size(); s++) {
      if (this.seats_occ[s] === t) {
        this.seats_occ[s] = null;
      }
    }
    if (this.scripted_traveller === t) {
      this.scripted_traveller = null;
    }
    this.traveller_left.emit(t);
  }

  _on_galla_service_started(g, t) {
    if (t != null && t.joined_at >= 0.0) {
      const gw = Traveller.now_s() - t.joined_at;
      this.galla_wait_sum += gw;
      this.galla_wait_n += 1;
      Game.report_galla_wait(gw);
    }
    this.galla_service_started.emit(g);
  }

  _on_galla_sold(g, t, amount) {
    if (t != null && is_instance_valid(t) && !t.has_meta('_cons')) {
      t.set_meta('_cons', 1);
      this._c_paid += 1;
      // C6.4: a wedding guest paid (once each)
      if (t.event_guest) {
        Game.event_guest_served();
      }
      // Friend visits: the guest paid, the host gets the tip (once each)
      if (t.friend_guest) {
        const tip = Game.friend_guest_paid();
        if (tip > 0.0) {
          const at = t.chest_position().add(new Vector3(0.0, 0.35, 0.0));
          Fx.cash_burst(at, tip);
          Fx.sale_number(at, tip);
        }
        if (OS.is_debug_build()) {
          print(fmt('[sim] friend guest paid, tip %.2f', tip));
        }
      }
    }
    this.sales_count += 1;
    this.sale.emit(g, amount);
    if (!this._first_sale_done) {
      this._first_sale_done = true;
      this.first_sale.emit();
    }
  }

  // ================================================================ "No seat!" pops (pooled)
  _pop_text(at, text, col) {
    let l = null;
    for (const v of this._pops) {
      if (!v.visible) {
        l = v;
        break;
      }
    }
    if (l == null) {
      if (this._pops.size() >= POP_TEXTS) {
        l = this._pops[0];
      } else {
        l = new Label3D();
        l.name = 'PopText';
        if (this._font != null) {
          l.font = this._font;
        }
        l.font_size = 56;
        l.pixel_size = 0.0045;
        l.outline_size = 14;
        l.billboard = BaseMaterial3D.BILLBOARD_ENABLED;
        l.no_depth_test = true;
        l.render_priority = 8;
        l.outline_render_priority = 7;
        l.double_sided = true;
        l.shaded = false;
        l.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
        this.add_child(l);
        this._pops.append(l);
      }
    }
    l.text = text;
    l.position = at;
    l.modulate = col;
    l.outline_modulate = new Color(0.16, 0.16, 0.19, 1.0);
    l.scale = Vector3.ONE.mul(0.01);
    l.visible = true;
    const tw = l.create_tween();
    tw.tween_property(l, 'scale', Vector3.ONE, 0.18).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
    tw.parallel().tween_property(l, 'position:y', at.y + 0.45, 1.1).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT);
    tw.parallel().tween_property(l, 'modulate:a', 0.0, 0.3).set_delay(0.8);
    tw.parallel().tween_property(l, 'outline_modulate:a', 0.0, 0.3).set_delay(0.8);
    tw.tween_callback(l.cb('hide'));
  }

  // ================================================================ construction (dhaba growth step 3)
  /** The site of the running construction (ConstructionSite), or null. */
  construction = null;

  _on_build_job_changed(kind) {
    if (is_instance_valid(this.construction)) {
      this.construction.queue_free();
      this.construction = null;
    }
    if (kind === '') {
      return;
    }
    this.construction = new ConstructionSite();
    this.add_child(this.construction);
    this.construction.setup(kind, this);
  }

  // ================================================================ static world
  _build_static() {
    // Dhaba growth (6 Nov): the cart's yard, the tin shack or the dhaba; the
    // neem tree stands in the tandoor corner while the stall is a cart.
    for (const wm of Layout3.stage_world_models()) {
      if (CharacterRig.model_exists(str(wm))) {
        const d = Models.make(str(wm));
        d.name = str(wm);
        this.add_child(d);
      } else if (str(wm) === 'dhaba_v3') {
        this._fallback_store();
      }
    }
    if (Layout3.stage_id() === 'cart' && CharacterRig.model_exists('growth_neem')) {
      const tree = Models.make('growth_neem');
      tree.name = 'CartNeem';
      tree.position = CART_NEEM_POS;
      tree.scale = Vector3.ONE.mul(CART_NEEM_SCALE);
      this.add_child(tree);
    }
    if (CharacterRig.model_exists('street_v3')) {
      const s = Models.make('street_v3');
      this.add_child(s);
    } else {
      this._fallback_street();
    }
    // C6.1: the AC family hall (world-coord glb) in the family layout
    if (this._variant_s === 'family' && CharacterRig.model_exists('family_hall')) {
      const fh = Models.make('family_hall');
      fh.name = 'FamilyHall';
      this.add_child(fh);
    }
    if (!Game.is_built('tandoor') && Layout3.stage_id() !== 'cart') {
      this._add_tandoor_lock();
    }
  }

  /** Core and feel wave 2 (W2-WORLD): the world props of C2.2, C5.3, C8.3,
   *  C6.4, the hall sign (C6.1) and the region look (C6.3). Built at the end of
   *  _ready (the board reads the seats), before Main3 attaches the fairy
   *  lights (the hoarding's and the Shaadi gate's bulbs). No rng draws. */
  _add_world_props() {
    this.gate_board = this._add_prop(GATE_BOARD_PATH);
    this.hoarding = this._add_prop(HOARDING_PATH);
    if (Layout3.stage_id() === 'dhaba') {
      this.tv = this._add_prop(TV_PATH);
    }
    this.shaadi_gate = this._add_prop(EVENT_DECO_PATH);
    this.festival_deco = this._add_prop(FESTIVAL_DECO_PATH);
    if (this._variant_s === 'family') {
      this._add_hall_sign();
      // (Stage 5: NH 48 has its own hotel in a year game)
      if (Game.location_id() === str(Game.location_ids()[0]) || Game.year_on()) {
        this.hotel_rooms = this._add_prop(HOTEL_PATH);
      }
    }
    this.region_look = this._add_prop(REGION_LOOK_PATH, false);
    if (this.region_look != null) {
      this.region_look.call('apply', this, str(Game.palette_override()));
    }
  }

  /** A prop script (extends Node3D, no class_name) added under the Sim, then
   *  setup(self) when `with_setup`; null when the script is missing. */
  _add_prop(path, with_setup = true) {
    if (!ResourceLoader.exists(path)) {
      return null;
    }
    const loaded = load(path);
    const scr = loaded instanceof Script ? loaded : null;
    if (scr == null) {
      return null;
    }
    const made = scr.new();
    const n = made instanceof Node3D ? made : null;
    if (n == null) {
      return null;
    }
    this.add_child(n);
    if (with_setup && n.has_method('setup')) {
      n.call('setup', this);
    }
    return n;
  }

  /** C6.1: "AC FAMILY HALL" / "एसी फ़ैमिली हॉल" on the hall's north-wall board
   *  (Layout3.HALL_SIGN, faces +Z); fixed bilingual art, never translated. */
  _add_hall_sign() {
    this.hall_sign = new Node3D();
    this.hall_sign.name = 'HallSign';
    this.hall_sign.position = Layout3.HALL_SIGN;
    this.add_child(this.hall_sign);
    for (let k = 0; k < HALL_SIGN_LINES.size(); k++) {
      const l = new Label3D();
      l.name = fmt('Line%d', k + 1);
      l.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
      l.text = str(HALL_SIGN_LINES[k]);
      if (this._font != null) {
        l.font = this._font;
      }
      l.font_size = 96;
      l.outline_size = 10;
      l.modulate = HALL_SIGN_COL;
      l.outline_modulate = HALL_SIGN_OUTLINE;
      l.shaded = false;
      l.double_sided = false;
      l.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
      l.position = new Vector3(0.0, float(HALL_SIGN_DY[k]), 0.004);
      let px = float(HALL_SIGN_CAPS[k]) / (0.68 * 96.0);
      if (this._font != null) {
        const w = this._font.get_string_size(l.text, HORIZONTAL_ALIGNMENT_LEFT, -1, 96).x;
        if (w > 0.0) {
          px = minf(px, HALL_SIGN_MAX_W / w);
        }
      }
      l.pixel_size = px;
      this.hall_sign.add_child(l);
    }
  }

  _add_tandoor_lock() {
    if (this.tandoor_lock != null) {
      return;
    }
    if (CharacterRig.model_exists('tandoor_lock')) {
      this.tandoor_lock = Models.make('tandoor_lock');
      this.tandoor_lock.position = Layout3.TANDOOR_LOCK_WORLD_COORD ? Vector3.ZERO : Layout3.TANDOOR_SLAB_CENTER;
    } else {
      this.tandoor_lock = this._fallback_lock();
    }
    this.add_child(this.tandoor_lock);
    const size = new Vector3(Layout3.TANDOOR_SLAB_MAX.x - Layout3.TANDOOR_SLAB_MIN.x, 1.6,
      Layout3.TANDOOR_SLAB_MAX.y - Layout3.TANDOOR_SLAB_MIN.y);
    this.tandoor_slab_area = StationNode.make_tap_area(size, 'tandoor_slab');
    this.tandoor_slab_area.position = Layout3.TANDOOR_SLAB_CENTER;
    this.add_child(this.tandoor_slab_area);
  }

  /** J18: the world swap is instant (behind the DAFTAR panel). */
  _remove_tandoor_lock() {
    if (this.tandoor_lock != null) {
      this.tandoor_lock.queue_free();
      this.tandoor_lock = null;
    }
    if (this.tandoor_slab_area != null) {
      this.tandoor_slab_area.queue_free();
      this.tandoor_slab_area = null;
    }
  }

  // ---- plain box stand-ins used only while ART's glbs are missing
  _box(parent, size, center, color) {
    const mi = new MeshInstance3D();
    const bm = new BoxMesh();
    bm.size = size;
    const mat = new StandardMaterial3D();
    mat.albedo_color = color;
    bm.material = mat;
    mi.mesh = bm;
    mi.position = center;
    parent.add_child(mi);
    return mi;
  }

  _fallback_store() {
    const root = new Node3D();
    root.name = 'dhaba_fallback';
    this.add_child(root);
    const floor_c = new Color(0.86, 0.78, 0.64);
    const brick = new Color(0.72, 0.42, 0.3);
    const low = new Color(0.93, 0.88, 0.76);
    this._box(root, new Vector3(9.0, 0.06, 9.0), new Vector3(4.5, -0.03, 4.5), floor_c);
    this._box(root, new Vector3(0.25, 2.6, 9.25), new Vector3(-0.125, 1.3, 4.375), brick);
    this._box(root, new Vector3(9.0, 2.6, 0.25), new Vector3(4.5, 1.3, -0.125), brick);
    // x = 9 low wall with the side gate (z 3.45..4.65) into the courtyard
    const g0 = Layout3.SIDE_GATE_Z.x;
    const g1 = Layout3.SIDE_GATE_Z.y;
    this._box(root, new Vector3(0.2, Layout3.NEAR_WALL_H, g0), new Vector3(9.1, Layout3.NEAR_WALL_H * 0.5, g0 * 0.5), low);
    this._box(root, new Vector3(0.2, Layout3.NEAR_WALL_H, 9.0 - g1), new Vector3(9.1, Layout3.NEAR_WALL_H * 0.5, (g1 + 9.0) * 0.5), low);
    const gap_a = Layout3.DOOR_X.x;
    const gap_b = Layout3.DOOR_X.y;
    this._box(root, new Vector3(gap_a, Layout3.NEAR_WALL_H, 0.2), new Vector3(gap_a * 0.5, Layout3.NEAR_WALL_H * 0.5, 9.1), low);
    this._box(root, new Vector3(9.2 - gap_b, Layout3.NEAR_WALL_H, 0.2), new Vector3((gap_b + 9.2) * 0.5, Layout3.NEAR_WALL_H * 0.5, 9.1), low);
    // courtyard dust
    const cmin = Layout3.COURTYARD_MIN;
    const cmax = Layout3.COURTYARD_MAX;
    this._box(root, new Vector3(cmax.x - cmin.x, 0.04, cmax.y - cmin.y), new Vector3((cmin.x + cmax.x) * 0.5, -0.03, (cmin.y + cmax.y) * 0.5),
      new Color(0.8, 0.7, 0.52));
  }

  _fallback_street() {
    const root = new Node3D();
    root.name = 'street_fallback';
    this.add_child(root);
    const hz = Layout3.HIGHWAY_Z;
    this._box(root, new Vector3(70.0, 0.04, 60.0), new Vector3(5.0, -0.09, 8.0), new Color(0.56, 0.72, 0.38));
    this._box(root, new Vector3(50.0, 0.05, 1.5), new Vector3(5.0, -0.02, 9.75), new Color(0.78, 0.7, 0.56));
    this._box(root, new Vector3(70.0, 0.04, hz.y - hz.x), new Vector3(5.0, -0.04, (hz.x + hz.y) * 0.5), new Color(0.27, 0.28, 0.31));
    this._box(root, new Vector3(70.0, 0.12, 0.35), new Vector3(5.0, 0.03, Layout3.DIVIDER_Z), new Color(0.9, 0.82, 0.3));
    for (let k = 0; k < 6; k++) {
      const x = Layout3.CROSSING_X.x + 0.15 + float(k) * 0.27;
      this._box(root, new Vector3(0.16, 0.02, hz.y - hz.x), new Vector3(x, -0.01, (hz.x + hz.y) * 0.5), new Color(0.95, 0.95, 0.92));
    }
    this._box(root, new Vector3(50.0, 0.05, 1.5), new Vector3(5.0, -0.02, 16.75), new Color(0.78, 0.7, 0.56));
    const lmin = Layout3.PARK_LOT_MIN;
    const lmax = Layout3.PARK_LOT_MAX;
    this._box(root, new Vector3(lmax.x - lmin.x, 0.04, lmax.y - lmin.y), new Vector3((lmin.x + lmax.x) * 0.5, -0.04, (lmin.y + lmax.y) * 0.5),
      new Color(0.74, 0.63, 0.46));
    // bay lines
    const half_w = Layout3.PARK_BAY_W * 0.5;
    for (let b = 0; b < Layout3.bay_count(); b++) {
      const bx = Layout3.bay_x(b);
      for (const side of [-1.0, 1.0]) {
        const sx = bx + float(side) * half_w;
        this._box(root, new Vector3(0.08, 0.02, Layout3.PARK_BAY_DEPTH), new Vector3(sx, -0.01, Layout3.PARK_NOSE_Z + Layout3.PARK_BAY_DEPTH * 0.5),
          new Color(0.96, 0.95, 0.9));
      }
    }
  }

  _fallback_lock() {
    const root = new Node3D();
    root.name = 'tandoor_lock_fallback';
    const c = Layout3.TANDOOR_SLAB_CENTER;
    const sx = Layout3.TANDOOR_SLAB_MAX.x - Layout3.TANDOOR_SLAB_MIN.x;
    const sz = Layout3.TANDOOR_SLAB_MAX.y - Layout3.TANDOOR_SLAB_MIN.y;
    const bamboo = new Color(0.8, 0.68, 0.38);
    this._box(root, new Vector3(sx, 0.15, sz), new Vector3(c.x, 0.075, c.z), new Color(0.7, 0.7, 0.68));
    this._box(root, new Vector3(0.08, 1.1, sz), new Vector3(Layout3.TANDOOR_SLAB_MIN.x, 0.55, c.z), bamboo);
    this._box(root, new Vector3(sx, 1.1, 0.08), new Vector3(c.x, 0.55, Layout3.TANDOOR_SLAB_MIN.y), bamboo);
    this._box(root, new Vector3(sx, 1.1, 0.08), new Vector3(c.x, 0.55, Layout3.TANDOOR_SLAB_MAX.y), bamboo);
    return root;
  }
}
