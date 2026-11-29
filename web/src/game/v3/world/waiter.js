// Port of scripts/v3/world/waiter.gd @ 4d42830 + friend visits step 3 (uncommitted, 29 Nov 2026) (Godot 4.7.2). Keep in step.
import {
  Node3D, Vector2, Vector2i, Vector3, Color, Rect2, Tween, Engine, GeometryInstance3D, INF, PI, sin, exp, sqrt, ceilf,
  clampi, clampf, maxf, minf, maxi, mini, absf, absi, signf, lerpf, float, int, bool, fmt,
  dget, dhas, dset, derase, dkeys, dempty, dclear, eq, ne, is_instance_valid, bindv,
} from '../../../gd/index.js';
import { Game, Refs, Fx, Sfx } from '../../autoload.js';
import { CharacterRig } from './character_rig.js';
import { Layout3 } from './layout3.js';
import { StationNode } from './station_node.js';
import { Sim } from './sim.js';
import { Traveller } from './traveller.js';
import { Models } from '../../world/models.js';

/**
 * A dhaba waiter (user change 2026-10-19): Raju first, more hired through the
 * WAITERS panel (Game.buy_waiter_hire). Always carries a round steel tray.
 * WHOLE ORDER per trip (user decision 2026-10-20): Sim hands him one seated
 * traveller's whole order (one item per built station: a kulhad of chai, a
 * plate of rotis once the tandoor is built) with the passes in the order he
 * visits them (assign_order). He walks from his spot at the tray rack (or
 * straight from the last table) to the first PASS, lifts the item onto the
 * tray (pop + "pop" sound) - waiting there if it is still in the cook's hands
 * (WAIT_ITEM; Sim dispatches only when that wait is short) - walks on to the
 * next pass, stacks that item beside the first (kulhad and roti side by side
 * on the tray), walks to the traveller's table end ONCE and serves the lot:
 * the items hop onto the table one after the other (Game.waiter_value
 * "serve_stagger_s" apart, sparkle + "serve" sound each). Then he takes the
 * next order Sim has for him or walks back to his spot.
 *
 * Speed = traveller walk speed (1.8 x 1.05 m/s) x Game.waiter_walk_mult(i)
 * (waiters "base_speed_ratio" 1.65 x 1.05^(level-1)). Walks follow Layout3
 * chains, string-pulled by Layout3.smooth(). Game.sim_paused freezes him.
 * Sim drives him: assign_order(tickets); he calls back Sim.on_waiter_picked
 * (per item), on_waiter_served (per item, all in the same frame once the last
 * item has landed), on_waiter_order_done (busy seconds for the ramp) and
 * on_waiter_free.
 *
 * Sidestep (polish rounds 2026-10-20/21): waiters share the aisle and the
 * pickup lines, so two of them used to walk straight through each other,
 * trays and all. His body and tray (the rig) now step out of the way of a
 * waiter he is about to meet (_sidestep_pass, once a frame after every waiter
 * has moved). Only the rig moves: his path, speed and the position the Sim
 * plans with are untouched, so trip times, arrivals and food waits are
 * exactly as before. With one waiter (the whole tutorial) nothing changes.
 * Polish round 3 (2026-10-21, QA: two tray-carrying waiters still merged for
 * a few frames where paths cross at right angles - the floor aisle near
 * (5.2, 3.8), the lassi pass - because each could only step square to his
 * own way of walking, so crossing waiters stepped across each other's line):
 * the separation is now one per PAIR (_pair_constraint). Both paths are
 * looked at SEP_LOOK s ahead (a waiter lifting an item, waiting for one that
 * is nearly ready, or serving is seen setting off along the route he will
 * take: _update_forecast); the pair parts along one direction - across their
 * relative motion where they come closest (in any direction: one crossing
 * waiter half a step ahead, the other half a step back, as well as aside),
 * straight apart, or round each other - picked by the smallest step, what
 * counters and walls leave of it, and never one that takes the rigs through
 * each other to swap sides (SEP_CROSS); two bound for one pass spot stand
 * side by side along the pass, each on the side of the slot his item is
 * expected on (_slot_side). All pairs are solved together (_solve): a stander
 * gives way only for what the walker cannot take, the meeting that comes
 * first wins. The step never takes the rig into a counter, table or wall
 * (_clear_of_props: no deeper than his path position, now or one look-ahead
 * sample on), nor nearer a traveller than his path position (unless that
 * would leave two waiters merged), and eases at most SEP_SPEED.
 *
 * Round 2 step 2 (docs/round2/ui-proposal.md §3.4): every waiter can be
 * tapped - a tap box a little larger than his body moves with him (tap id
 * "waiter_<i>", UiRoot opens STAFF › WAITERS). It is off while he stands at
 * a pass (walking in, lifting, waiting for an item), so a tap on the counter
 * behind him still opens the counter, and while he idles at his spot by the
 * rack (the waiter stand's own tap boxes, "waiters", cover those spots; his
 * free-play spot stands right in front of the chai pass's end).
 *
 * Core and feel (docs/core-and-feel/build-plan.md, W1-WORLDA):
 *  - C3.4 trays: a waiter whose tray carries k > 1 orders (Game
 *    waiter_tray_orders(i), or Sim.debug_tray from --tray=N) may get a
 *    BUNDLE from the Sim: `order` then holds the tickets of several
 *    travellers, in the order he visits the passes (grouped by station, the
 *    shortest walk). He serves the tables one after the other, nearest first
 *    from the last pass (_stops), each stop like a one-order serve. The tray
 *    is tray_wide (fallback tray) once max_orders() >= 2 and lays the items
 *    in two rows for 2 or 3 orders.
 *  - C2.8: after serving with nothing to take he lingers LINGER_S at the
 *    table (W.LINGER, free: the Sim may hand him an order) before walking
 *    home (free play only; the tutorial walks home at once as before).
 *    home_walks() counts real walks home.
 *  - C6.1 family layout (Layout3 variant "family"): MODELS row 4 (Gopal),
 *    the hall walls SEP_WALLS_FAMILY and the hall tables join the sidestep's
 *    walls; the static rect caches are keyed on the variant (static vars
 *    survive a scene reload).
 *  - C8.4: no chotu in MODELS.
 */

/** (WAIT_ITEM and LINGER appended so the older state numbers stay put.) */
const W = Object.freeze({ IDLE: 0, TO_PASS: 1, PICKING: 2, TO_TABLE: 3, SERVING: 4, RETURNING: 5, WAIT_ITEM: 6, LINGER: 7 });

// Model ids per waiter (first existing wins; the economy name goes first).
// C8.4: no chotu (a waiter must never read as a boy); waiter 3 Lakhan has his
// own model, waiter 4 Gopal (family layout) too. The chai cart's waiter 1 is
// "Chhotu" (owner, 9 Nov): Game.waiter_staff_name names him, so his own
// adult model "chhotu" (a lad of about 18, Raju's height) wins first.
const MODELS = [['raju', 'munna'], ['pappu', 'shambhu', 'bablu'], ['lakhan', 'sonu', 'munna'], ['gopal', 'raju', 'munna']];
// C2.8: seconds he stands at the table after serving with nothing to take;
// then he walks home unless an order will be ready within his walk home and
// back (Sim.waiter_should_wait, asked every LINGER_CHECK s, LINGER_MAX s at
// most).
const LINGER_S = 1.0;
const LINGER_CHECK = 0.25;
const LINGER_MAX = 8.0;
// Farther than this (m) from his spot = away from home (a walk home counts).
const HOME_NEAR = 0.5;
// C3.4: the wide tray's inner half width (along X) and half depth (m), and
// the round tray's half depth (= TRAY_INNER_R).
const TRAY_WIDE_HALF = new Vector2(0.27, 0.16);
// C6.1 family layout: the hall's walls for the sidestep (x0, z0, x1, z1):
// north wall, the courtyard's east wall either side of the hall door, the
// hall's east and south walls (frozen, plan 2.3 / W1-WORLDA 9).
const SEP_WALLS_FAMILY = [[15.4, 0.15, 21.8, 0.45], [15.05, 0.3, 15.35, 3.5], [15.05, 4.6, 15.35, 8.0],
  [21.65, 0.3, 21.95, 7.9], [15.4, 7.75, 21.8, 8.05]];
// The hall's table sets and decor (= Layout3.HALL_TABLES / HALL_DECOR rect,
// frozen, plan 2.3): props the stepped rig keeps off in the family layout.
const HALL_TABLES_FROZEN = [new Vector3(17.25, 0.0, 2.1), new Vector3(17.25, 0.0, 6.1), new Vector3(20.15, 0.0, 2.1)];
const HALL_DECOR_RECT = [19.55, 5.5, 20.75, 6.7];
const PICK_TIME = 0.22;
const SERVE_TIME = 0.34;
const HOP_TIME = 0.24;
// Fallback for Game.waiter_value("serve_stagger_s"): s between two items
// hopping off the tray.
const SERVE_STAGGER = 0.12;
const TRAY_ITEM_Y = 0.016;
const MAX_STEPS_PER_FRAME = 16;
// Tray layout for more than one item: each item shrinks to this scale and
// they sit side by side across the tray (inner radius TRAY_INNER_R), with
// TRAY_GAP between them. Footprint radius per pass item model (ART:
// pass_plate saucer r 0.092, pass_roti plate r 0.135; menu expansion:
// pass_lassi coaster r 0.075, pass_bhurji plate r 0.135, pass_dal plate r
// 0.10; station menus §10.3: the 11 dish items).
const TRAY_MULTI_SCALE = 0.8;
const TRAY_INNER_R = 0.19;
const TRAY_GAP = 0.006;
// Core and feel (W2-WORLD, from the art packages' measured footprints):
// pass_plate is now the cutting-chai glass on its saucer (r 0.061, C8.1; the
// old kulhad lives on as pass_kulhad, r 0.092) and the nine NH 48 items (C6.3).
const ITEM_RADIUS = {
  pass_plate: 0.061, pass_roti: 0.135, pass_lassi: 0.075, pass_bhurji: 0.135, pass_dal: 0.10,
  pass_coffee: 0.07, pass_green_tea: 0.075, pass_kesar_doodh: 0.092, pass_naan: 0.135, pass_keema_paratha: 0.135,
  pass_kulcha: 0.135, pass_chaas: 0.075, pass_mango_lassi: 0.075, pass_patiala: 0.09, pass_paneer: 0.10,
  pass_chole: 0.10, pass_kulhad: 0.092,
  pass_missi_roti: 0.135, pass_lahsun_roti: 0.135, pass_baati: 0.135, pass_rabri: 0.08, pass_dal_baati: 0.136,
  pass_gatte: 0.10, pass_ker_sangri: 0.10, pass_laal_maas: 0.10, pass_shikanji: 0.075,
};
const ITEM_RADIUS_DEFAULT = 0.1;
// A pass slot this far from where he stands: step over before lifting.
const PICKUP_REACH = 0.3;
// Sidestep: centre distance two waiters keep at their closest approach (m);
// look-ahead to that approach (s), the step is complete SEP_FULL s before it;
// largest step (m) and ease rate (1/s).
const SEP_GAP = 0.52;
const SEP_LOOK = 0.75;
const SEP_FULL = 0.25;
const SEP_MAX = 0.32;
const SEP_RATE = 20.0;
// Fastest sideways speed of the step (m/s; walking is ~3.1), and of the
// push back out of a prop the rig has come to overlap (polish round 3: was
// 3.0, QA saw the ease-back slide 0.10 m in one frame).
const SEP_SPEED = 2.2;
const SEP_PUSH = 2.2;
// Samples of the look-ahead along both paths.
const SEP_STEPS = 6;
// Share of a pair's separation a waiter standing still takes against one
// walking (inverse mass; 1.0 walking): he gives way only for what the walker
// cannot (a counter, a wall or a full SEP_MAX on that side).
const SEP_STAND_W = 0.2;
// A pair is looked at only if its paths come this close (m) within the
// look-ahead (or their rigs are still stepped).
const SEP_TEST = 1.2;
// Passes of the pair solver per frame.
const SEP_ITERS = 12;
// Weight of a pair's constraint whose closest approach comes later than the
// soonest one's (they pull against each other in a crowd).
const SEP_LATER = 0.6;
// While a pair's rigs are closer than SEP_GAP + SEP_KEEP (m) they may also
// part square to that or straight apart. The way a pair last parted keeps a
// small edge for SEP_HOLD s after it last needed one.
const SEP_KEEP = 0.25;
const SEP_HOLD = 0.4;
// Picking a way to part: cost per metre that the rigs, going from where
// they stand to where it puts them, would pass closer than SEP_CROSS_SAFE
// (m) to each other (through each other, to swap sides).
const SEP_CROSS = 4.0;
const SEP_CROSS_SAFE = 0.45;
// The step is sized for the look-ahead up to this long (s) past the
// closest approach.
const SEP_AFTER = 0.25;
// Walls the stepped rig keeps off besides Layout3.obstacles() (x0, z0, x1,
// z1; inflated by SEP_BODY): the low x = 9 wall either side of the side gate
// (its posts included), the front z = 9 wall either side of the door, and
// the back walls x = 0 / z = 0.
const SEP_WALLS = [[8.85, -0.3, 9.15, 3.45], [8.85, 4.65, 9.15, 9.15], [-0.3, 8.85, 3.0, 9.15],
  [4.6, 8.85, 9.15, 9.15], [-0.3, -0.3, 0.05, 9.15], [-0.3, -0.3, 15.5, 0.05]];
// The counters' own footprints (Layout3.obstacles() pads them with the cooks
// and the ghost pad, so a waiter walking inside that padding, e.g. Raju at
// x 2.2 past the lassi pass, could still slide along it into a counter's
// corner): chai counter + pass, tray rack, lassi counter + pass, tandoor,
// the kadai (station menus: one counter x 10.04..11.36 where the egg bhurji
// and dal stood) and its chole-sack unlock prop at (11.6, 0, 2.3) (a floor
// prop a sidestepping waiter must not walk through; inside the kadai's
// obstacle rect, so paths already avoid it), galla desks 1 / 2, sacks.
const SEP_PROPS = [[1.15, 0.49, 2.12, 3.01], [1.3, 3.25, 1.9, 3.6], [1.29, 3.75, 2.15, 4.65],
  [6.2, 1.6, 7.9, 2.8], [10.04, 1.85, 11.36, 2.8], [11.44, 2.14, 11.76, 2.46],
  [1.85, 5.0, 2.55, 5.8], [1.85, 6.8, 2.55, 7.6], [7.9, 0.15, 9.0, 1.7]];
// Half width of the stepped body and tray kept off SEP_WALLS / SEP_PROPS (m).
const SEP_BODY = 0.2;
// Half size of the square round a traveller the step keeps off (m), for
// travellers within SEP_PERSON_NEAR (m, along x and z) of his path position.
const SEP_PERSON = 0.3;
const SEP_PERSON_NEAR = 1.2;
// A pair left this far (m) short of its separation by the travellers is
// solved again without them.
const SEP_RESIDUAL = 0.06;
// Past a rect's corner, a side he walks onto within this (m) does not count
// as one the rig may be pushed out through (_clear_of_props).
const SEP_CORNER = 0.6;

// Body tap box (round 2 step 2): width / height / depth (m).
const TAP_SIZE = new Vector3(0.6, 1.12, 0.6);
// The tap box is off this close (m) to the pass spot he walks to.
const TAP_OFF_NEAR_PASS = 1.0;

// Friend visits step 3 (see help_ready; declared there in the .gd).
const HELP_BOOST = 3.0;

// Soft launch audio pass (see _pickup_sound; declared there in the .gd).
const PICKUP_PITCH = [1.0, 1.06, 0.95, 1.03, 0.98];

export class Waiter extends Node3D {
  static W = W;
  static MODELS = MODELS;
  static LINGER_S = LINGER_S;
  static LINGER_CHECK = LINGER_CHECK;
  static LINGER_MAX = LINGER_MAX;
  static HOME_NEAR = HOME_NEAR;
  static TRAY_WIDE_HALF = TRAY_WIDE_HALF;
  static SEP_WALLS_FAMILY = SEP_WALLS_FAMILY;
  static HALL_TABLES_FROZEN = HALL_TABLES_FROZEN;
  static HALL_DECOR_RECT = HALL_DECOR_RECT;
  static PICK_TIME = PICK_TIME;
  static SERVE_TIME = SERVE_TIME;
  static HOP_TIME = HOP_TIME;
  static SERVE_STAGGER = SERVE_STAGGER;
  static TRAY_ITEM_Y = TRAY_ITEM_Y;
  static MAX_STEPS_PER_FRAME = MAX_STEPS_PER_FRAME;
  static TRAY_MULTI_SCALE = TRAY_MULTI_SCALE;
  static TRAY_INNER_R = TRAY_INNER_R;
  static TRAY_GAP = TRAY_GAP;
  static ITEM_RADIUS = ITEM_RADIUS;
  static ITEM_RADIUS_DEFAULT = ITEM_RADIUS_DEFAULT;
  static PICKUP_REACH = PICKUP_REACH;
  static SEP_GAP = SEP_GAP;
  static SEP_LOOK = SEP_LOOK;
  static SEP_FULL = SEP_FULL;
  static SEP_MAX = SEP_MAX;
  static SEP_RATE = SEP_RATE;
  static SEP_SPEED = SEP_SPEED;
  static SEP_PUSH = SEP_PUSH;
  static SEP_STEPS = SEP_STEPS;
  static SEP_STAND_W = SEP_STAND_W;
  static SEP_TEST = SEP_TEST;
  static SEP_ITERS = SEP_ITERS;
  static SEP_LATER = SEP_LATER;
  static SEP_KEEP = SEP_KEEP;
  static SEP_HOLD = SEP_HOLD;
  static SEP_CROSS = SEP_CROSS;
  static SEP_CROSS_SAFE = SEP_CROSS_SAFE;
  static SEP_AFTER = SEP_AFTER;
  static SEP_WALLS = SEP_WALLS;
  static SEP_PROPS = SEP_PROPS;
  static SEP_BODY = SEP_BODY;
  static SEP_PERSON = SEP_PERSON;
  static SEP_PERSON_NEAR = SEP_PERSON_NEAR;
  static SEP_RESIDUAL = SEP_RESIDUAL;
  static SEP_CORNER = SEP_CORNER;
  static TAP_SIZE = TAP_SIZE;
  static TAP_OFF_NEAR_PASS = TAP_OFF_NEAR_PASS;

  index = 0;
  state = W.IDLE;
  /** The tap box ("waiter_<i>"; its tap_id meta is "" while it is off: WorldInput
   *  skips it and picks what is behind). */
  tap_area = null;
  _tap_on = true;
  rig = null;
  tray = null;
  /** Items ride here (child of the tray). */
  tray_top = null;
  /** First ticket of the order he is on (compat), null when free. */
  ticket = null;
  /** The order he is on, in the order he visits the passes. */
  order = [];
  speed = 2.6;
  staff_name = '';
  /** Orders delivered. */
  trips = 0;

  _sim = null;
  _path = [];
  _path_i = 0;
  _moving = false;
  _frozen = false;
  _act_t = 0.0;
  _look = Vector3.ZERO;
  /** Index into `order` of the item he is fetching. */
  _leg = 0;
  /** Pass slot he is walking to / standing at for order[_leg]. */
  _target_slot = 0;
  /** Ticket -> [local tray position, scale] (worked out when the order comes in). */
  _tray_spots = new Map();
  /** Unpaused seconds since the order came in, and those spent waiting at a pass. */
  _busy_t = 0.0;
  _wait_t = 0.0;
  _serve_time = SERVE_TIME;
  /** Current sidestep of the rig (world offset, y 0) and the process frame he
   *  last moved in (the pass runs once all waiters have). */
  _sep = Vector3.ZERO;
  _moved_frame = -1;
  /** Waiter index j (> his own) -> [unit Vector3 the pair parts along (his
   *  rig on its + side), seconds the side is still kept] (_pair_constraint). */
  _pair_side = new Map();
  /** While he stands at a pass or a table: the route he will walk next and
   *  the seconds until he sets off (INF: unknown) (_update_forecast). */
  _next_path = [];
  _next_wait = INF;
  /** Which way he walks this frame (ZERO standing), and where his path takes
   *  him one look-ahead sample from now, for _clear_of_props. */
  _heading = Vector3.ZERO;
  _lead = Vector3.ZERO;
  /** _near_rects for [position, _lead, the rect list it was cut from]. */
  _near_at = [Vector3.INF, Vector3.INF, null];
  _near_cache = [];
  /** SEP_WALLS + SEP_PROPS as Rect2s (x, z) inflated by SEP_BODY, built once
   *  per layout variant; with Layout3.obstacles() per variant + obstacle mask
   *  (_all_rects). */
  static _sep_walls = [];
  static _sep_variant = '';
  static _all_cache = {};
  /** The layout variant of the current scene ("roadside" | "family"), set by
   *  the Sim in its _ready (a promotion reloads the scene). */
  static layout_variant = 'roadside';
  /** C3.4: the stops of his order (one per traveller, nearest first from the
   *  last pass), each an Array of that traveller's tickets in ticket order, and
   *  the stop he is serving / walking to. */
  _stops = [];
  _stop_i = 0;
  /** (stats) walks home from away (from farther than HOME_NEAR, all the way to
   *  his spot), orders (travellers) served. */
  home_walk_n = 0;
  orders_done = 0;
  /** C3.4: the tray model on his socket ("tray" / "tray_wide"); a change of
   *  tray size while he carries waits for the end of the trip. */
  _tray_model = '';
  _tray_dirty = false;
  _linger_chk = 0.0;
  _walk_from_away = false;

  constructor() {
    super();
    this.add_signals('picked', 'served');   // (w, ticket)
  }

  setup(p_sim, i) {
    this._sim = p_sim;
    this.index = i;
    this.name = fmt('Waiter%d', i + 1);
    this.staff_name = Game.waiter_staff_name(i);
    const ids = [];
    if (this.staff_name !== '' && !this.staff_name.begins_with('Waiter')) ids.append(this.staff_name.to_lower());
    ids.append_array(MODELS[clampi(i, 0, MODELS.size() - 1)]);
    const mid = CharacterRig.first_existing(ids);
    this.rig = new CharacterRig();
    this.rig.name = 'Rig';
    this.rig.idle_amount = 0.6;
    this.rig.leg_swing_mult = 1.3;
    this.add_child(this.rig);
    this.rig.setup(mid, CharacterRig.height_of(mid));
    this.position = Layout3.waiter_home(i);
    this.rig.set_yaw(Layout3.yaw_of(Layout3.WAITER_FACING));
    this._attach_tray();
    this.rig.play('carry');
    this.refresh_speed();
    this.tap_area = StationNode.make_tap_area(TAP_SIZE, fmt('waiter_%d', i));
    this.tap_area.set_meta('waiter_index', i);
    this.add_child(this.tap_area);
    // C3.4: Game (W1-CORE) emits waiter_tray_changed(index, orders) at a tray
    // level (reached by name: rule 5 of the build plan).
    if (Game.has_signal('waiter_tray_changed') && !Game.is_connected('waiter_tray_changed', this.cb('_on_tray_changed'))) {
      Game.connect('waiter_tray_changed', this.cb('_on_tray_changed'));
    }
  }

  _exit_tree() {
    if (Game.has_signal('waiter_tray_changed') && Game.is_connected('waiter_tray_changed', this.cb('_on_tray_changed'))) {
      Game.disconnect('waiter_tray_changed', this.cb('_on_tray_changed'));
    }
  }

  _attach_tray() {
    const h = this.rig.height;
    this._tray_model = this._wanted_tray();
    const wide = this._tray_model === 'tray_wide';
    this.tray = Models.make(this._tray_model, new Vector3(wide ? 0.6 : 0.4, 0.03, wide ? 0.38 : 0.4), new Color(0.78, 0.8, 0.84));
    this.tray.name = 'Tray';
    const socket = this.rig.find_socket('tray_socket');
    if (socket !== null) {
      socket.add_child(this.tray);
    } else {
      // No socket in the glb: in front of the chest, on the rig (turns with him).
      this.tray.position = new Vector3(0.0, 0.55 * h, 0.32 * h);
      this.rig.add_child(this.tray);
    }
    this._no_shadows(this.tray);
    this.tray_top = new Node3D();
    this.tray_top.name = 'TrayTop';
    this.tray_top.position = new Vector3(0.0, TRAY_ITEM_Y, 0.0);
    this.tray.add_child(this.tray_top);
  }

  _no_shadows(n) {
    if (n instanceof GeometryInstance3D) n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    for (const c of n.get_children()) this._no_shadows(c);
  }

  /** C3.4: orders his tray carries a trip (Sim.debug_tray from --tray=N, else
   *  Game.waiter_tray_orders(i) by name, else 1). */
  max_orders() {
    if (this._sim !== null && this._sim.debug_tray > 0) return this._sim.debug_tray;
    if (Game.has_method('waiter_tray_orders')) return maxi(1, int(Game.call('waiter_tray_orders', this.index)));
    return 1;
  }

  /** Travellers whose orders he is on now (0 when free). */
  carrying_orders() {
    return !this.order.is_empty() ? this._stops.size() : 0;
  }

  /** Walks home from away so far. */
  home_walks() {
    return this.home_walk_n;
  }

  _wanted_tray() {
    if (this.max_orders() >= 2 && CharacterRig.model_exists('tray_wide')) return 'tray_wide';
    return 'tray';
  }

  /** Swaps the tray model when his tray size changed (now when the tray is
   *  empty, else at the end of the trip). */
  refresh_tray() {
    if (this.tray === null || this._wanted_tray() === this._tray_model) {
      this._tray_dirty = false;
      return;
    }
    if (!this.order.is_empty() || this.carried_count() > 0) {
      this._tray_dirty = true;
      return;
    }
    this._tray_dirty = false;
    const old = this.tray;
    this.tray = null;
    this.tray_top = null;
    if (old.get_parent() !== null) old.get_parent().remove_child(old);
    old.queue_free();
    this._attach_tray();
  }

  _on_tray_changed(i, _orders) {
    if (i === this.index) this.refresh_tray();
  }

  /** Walk speed from his level (call after Game.waiter_changed). */
  refresh_speed() {
    const base = Traveller.WALK_HEIGHTS_PER_S * CharacterRig.DEFAULT_HEIGHT;
    this.speed = base * Game.waiter_walk_mult(this.index);
    if (this.rig !== null) this.rig.stride_speed = this.speed;
  }

  is_free() {
    return this.state === W.IDLE || this.state === W.RETURNING || this.state === W.LINGER;
  }

  /** Friend visits step 3 (docs/visits): a visiting friend's helping tap.
   *  help_ready(): he is walking to the pass or to a table and has not been
   *  helped on this trip. help_now(): he walks HELP_BOOST times as fast until
   *  the trip ends (go_home() and the end of _after_serve() reset it). */
  static HELP_BOOST = HELP_BOOST;
  help_boost = 1.0;

  help_ready() {
    return this.help_boost === 1.0 && (this.state === W.TO_PASS || this.state === W.TO_TABLE);
  }

  help_now() {
    if (!this.help_ready()) {
      return false;
    }
    this.help_boost = HELP_BOOST;
    return true;
  }

  /** Items on his tray right now. */
  carried_count() {
    return this.tray_top !== null ? this.tray_top.get_child_count() : 0;
  }

  head_position() {
    const h = this.rig !== null ? this.rig.height : 1.0;
    return this.global_position.add(new Vector3(0.0, h, 0.0));
  }

  /** Seconds between two items hopping off the tray (data: waiters "serve_stagger_s"). */
  static serve_stagger() {
    return maxf(0.0, float(Game.waiter_value('serve_stagger_s', SERVE_STAGGER)));
  }

  /** Time at the table for an n-item order (the last hop lands, then he turns). */
  static serve_time(n) {
    return SERVE_TIME + Waiter.serve_stagger() * maxi(0, n - 1);
  }

  // ================================================================ orders
  /** Go and fetch one item (compat: a one-item order). */
  assign(tk) {
    this.assign_order([tk]);
  }

  /** Fetch the whole order `tks` (StationNode.Ticket, in the order to visit the
   *  passes) and serve it in one trip. C3.4: `tks` may hold the orders of
   *  several travellers (a bundle): one stop per traveller, nearest first. */
  assign_order(tks) {
    this.order = tks.duplicate();
    if (this.order.is_empty()) {
      this.go_home();
      return;
    }
    this.ticket = this.order[0];
    for (const v of this.order) {
      const tk = v;
      tk.waiter = this;
    }
    this._leg = 0;
    this._busy_t = 0.0;
    this._wait_t = 0.0;
    this._build_stops();
    this._stop_i = 0;
    this._layout_tray();
    this._go_to_pass();
  }

  /** Back to his spot by the tray rack. */
  go_home() {
    this.help_boost = 1.0;
    this.ticket = null;
    this.order.clear();
    this._stops.clear();
    const h = Layout3.waiter_home(this.index);
    const pos = this.position;
    this._walk_from_away = new Vector2(pos.x - h.x, pos.z - h.z).length() > HOME_NEAR;  // lint-ok: str-length
    this.state = W.RETURNING;
    this._look = Layout3.WAITER_FACING.copy();
    this._walk(this._route_to(Layout3.home_chain(this.index)));
  }

  /** C3.4: one stop per traveller of `order` (his tickets in his ticket
   *  order), nearest first from the last pass he visits (aisle walk). */
  _build_stops() {
    this._stops.clear();
    const by_t = new Map();
    const keys = [];
    for (const v of this.order) {
      const tk = v;
      const key = tk.traveller != null ? tk.traveller : tk;
      if (!dhas(by_t, key)) {
        by_t.set(key, []);
        keys.append(key);
      }
      by_t.get(key).append(tk);
    }
    const groups = [];
    for (const key of keys) {
      let g = by_t.get(key);
      const t = key;
      if (t instanceof Traveller && is_instance_valid(t)) {
        const sorted = [];
        for (const tv of t.tickets) {
          if (g.has(tv)) sorted.append(tv);
        }
        for (const tv of g) {
          if (!sorted.has(tv)) sorted.append(tv);
        }
        g = sorted;
      }
      groups.append(g);
    }
    if (groups.size() <= 1) {
      this._stops = groups;
      return;
    }
    const last = this.order[this.order.size() - 1];
    let pos = Layout3.pass_pickup(last.station_id, maxi(0, last.pass_slot));
    while (!groups.is_empty()) {
      let best = 0;
      let best_d = INF;
      for (let k = 0; k < groups.size(); k++) {
        const st = Layout3.seat_serve_stand(groups[k][0].seat);
        const d = absf(pos.z - Layout3.AISLE_Z) + absf(st.x - pos.x) + absf(st.z - Layout3.AISLE_Z);
        if (d < best_d) {
          best_d = d;
          best = k;
        }
      }
      const g2 = groups[best];
      groups.remove_at(best);
      this._stops.append(g2);
      pos = Layout3.seat_serve_stand(g2[0].seat);
    }
  }

  /** The tickets of stop k (empty when out of range). */
  _stop_tickets(k) {
    if (k < 0 || k >= this._stops.size()) return [];
    return this._stops[k];
  }

  _stop_seat(k) {
    const tks = this._stop_tickets(k);
    if (tks.is_empty()) return -1;
    return tks[0].seat;
  }

  /** Where each item of the order rides on the tray: one item in the middle at
   *  full size; two or more side by side across the tray (his left to right in
   *  the traveller's ticket order, so they land on the table the same way
   *  round), shrunk to TRAY_MULTI_SCALE (less if they would not fit). */
  _layout_tray() {
    dclear(this._tray_spots);
    const half_w = this._tray_model === 'tray_wide' ? TRAY_WIDE_HALF.x : TRAY_INNER_R;
    if (this._stops.size() >= 2) {
      this._layout_tray_rows(half_w);
      return;
    }
    const tks = this._table_order();
    const n = tks.size();
    if (n <= 1) {
      for (const v of tks) dset(this._tray_spots, v, [Vector3.ZERO, 1.0]);
      return;
    }
    const radii = [];
    let total = 0.0;
    for (const v of tks) {
      const tk = v;
      const r = Waiter._item_radius(tk);
      radii.append(r);
      total += 2.0 * r;
    }
    const s = minf(TRAY_MULTI_SCALE, (2.0 * half_w - TRAY_GAP * (n - 1)) / maxf(0.01, total));
    const width = total * s + TRAY_GAP * (n - 1);
    let x = -width * 0.5;
    for (let k = 0; k < n; k++) {
      const w = 2.0 * radii[k] * s;
      dset(this._tray_spots, tks[k], [new Vector3(x + w * 0.5, 0.0, 0.0), s]);
      x += w + TRAY_GAP;
    }
  }

  static _item_radius(tk) {
    return float(dget(ITEM_RADIUS, Sim.item_model_for(tk.station_id, tk.dish_id), ITEM_RADIUS_DEFAULT));
  }

  /** C3.4: 2 or 3 orders lie in two rows across the tray (front and back), each
   *  order whole in one row (the row with fewer items takes the next order),
   *  all items at one scale that fits both the width and half the depth. */
  _layout_tray_rows(half_w) {
    const half_d = this._tray_model === 'tray_wide' ? TRAY_WIDE_HALF.y : TRAY_INNER_R;
    const rows = [[], []];
    for (const g of this._stops) {
      const tg = g;
      const r = rows[0].size() <= rows[1].size() ? 0 : 1;
      rows[r].append_array(tg);
    }
    let s = TRAY_MULTI_SCALE;
    for (const rv of rows) {
      const row = rv;
      if (row.is_empty()) continue;
      let total = 0.0;
      let big = 0.0;
      for (const v of row) {
        const r2 = Waiter._item_radius(v);
        total += 2.0 * r2;
        big = maxf(big, 2.0 * r2);
      }
      s = minf(s, (2.0 * half_w - TRAY_GAP * (row.size() - 1)) / maxf(0.01, total));
      s = minf(s, half_d / maxf(0.01, big));
    }
    for (let ri = 0; ri < 2; ri++) {
      const row2 = rows[ri];
      if (row2.is_empty()) continue;
      const z = (ri === 0 ? -0.5 : 0.5) * half_d;
      let total2 = 0.0;
      for (const v of row2) total2 += 2.0 * Waiter._item_radius(v);
      const width = total2 * s + TRAY_GAP * (row2.size() - 1);
      let x = -width * 0.5;
      for (const v of row2) {
        const w = 2.0 * Waiter._item_radius(v) * s;
        dset(this._tray_spots, v, [new Vector3(x + w * 0.5, 0.0, z), s]);
        x += w + TRAY_GAP;
      }
    }
  }

  /** The order in the traveller's ticket order (how it lands on the table);
   *  a bundle: stop by stop. */
  _table_order() {
    const out = [];
    if (this.order.is_empty()) return out;
    for (const g of this._stops) out.append_array(g);
    for (const v of this.order) {
      if (!out.has(v)) out.append(v);
    }
    return out;
  }

  _go_to_pass() {
    const tk = this.order[this._leg];
    this._target_slot = tk.pass_slot >= 0 ? tk.pass_slot : 0;
    this.state = W.TO_PASS;
    this._look = Layout3.pass_point(tk.station_id, this._target_slot).sub(Layout3.pass_pickup(tk.station_id, this._target_slot));
    this._walk(this._route_to(Layout3.pickup_chain(tk.station_id, this._target_slot)));
  }

  _route_to(chain) {
    const pts = [];
    const pos = this.position;
    if (absf(pos.z - Layout3.AISLE_Z) > 0.05) pts.append(new Vector3(pos.x, 0.0, Layout3.AISLE_Z));
    pts.append_array(chain);
    return Layout3.smooth(pos, pts, Layout3.obstacle_mask());
  }

  /** A short step along the pass to slot k (the item landed on another slot). */
  _step_to_slot(tk, k) {
    this._target_slot = k;
    this.state = W.TO_PASS;
    this._look = Layout3.pass_point(tk.station_id, k).sub(Layout3.pass_pickup(tk.station_id, k));
    const pts = [];
    pts.append(Layout3.pass_pickup(tk.station_id, k));
    this._walk(pts);
  }

  _walk(points) {
    this._next_path.resize(0);
    this._path.resize(0);
    for (const v of points) {
      const p = v.copy();
      this._path.append(p);
    }
    this._path_i = 0;
    if (this._path.is_empty()) {
      this._moving = false;
      this.rig.walk(false);
      this._arrive();
      return;
    }
    this._moving = true;
    this._frozen = Game.sim_paused;
    this.rig.walk(!this._frozen);
    this._face_segment();
  }

  _arrive() {
    if (this._look.x * this._look.x + this._look.z * this._look.z > 0.000001) this.rig.face(this._look);
    switch (this.state) {
      case W.TO_PASS:
        this._at_pass();
        break;
      case W.TO_TABLE:
        this.state = W.SERVING;
        this._act_t = 0.0;
        this._serve();
        break;
      case W.RETURNING:
        this.state = W.IDLE;
        if (this._walk_from_away) this.home_walk_n += 1;     // (a walk home cut short by a new order does not count)
        this._walk_from_away = false;
        break;
      default:
        break;
    }
  }

  /** Standing at the pass for order[_leg]: lift it if it is ready (stepping
   *  along to its slot first if it landed elsewhere), else wait for it. */
  _at_pass() {
    if (this._leg >= this.order.size()) {
      this.go_home();
      return;
    }
    const tk = this.order[this._leg];
    const st = tk.station;
    if (st == null || !is_instance_valid(st) || tk.state === StationNode.TK.CANCELLED) {
      this._after_pick();
      return;
    }
    if (!st.is_pickable(tk)) {
      this.state = W.WAIT_ITEM;
      return;
    }
    if (tk.pass_slot >= 0 && tk.pass_slot !== this._target_slot) {
      const p = Layout3.pass_pickup(tk.station_id, tk.pass_slot);
      const pos = this.position;
      if (new Vector2(p.x - pos.x, p.z - pos.z).length() > PICKUP_REACH) {  // lint-ok: str-length
        this._step_to_slot(tk, tk.pass_slot);
        return;
      }
    }
    this.state = W.PICKING;
    this._act_t = 0.0;
    this._pick_up();
  }

  /** Lifts the item off the pass (or out of the cook's hands) onto its spot on
   *  the tray (pop). */
  _pick_up() {
    const tk = this._leg < this.order.size() ? this.order[this._leg] : null;
    if (tk === null) {
      this.go_home();
      return;
    }
    let item = null;
    if (tk.station != null && is_instance_valid(tk.station)) item = tk.station.hand_over(tk);
    tk.state = StationNode.TK.CARRIED;
    if (item != null && is_instance_valid(item)) {
      const parent = item.get_parent();
      if (parent !== null) parent.remove_child(item);
      this.tray_top.add_child(item);
      const spot = dget(this._tray_spots, tk, [Vector3.ZERO, 1.0]);
      const s = float(spot[1]);
      item.position = spot[0];
      item.rotation = Vector3.ZERO;
      item.scale = Vector3.ONE.mul(0.6).mul(s);
      const tw = item.create_tween();
      tw.tween_property(item, 'scale', Vector3.ONE.mul(s), 0.16).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
    }
    this._pickup_sound();
    this.picked.emit(this, tk);
    if (this._sim !== null) this._sim.on_waiter_picked(this, tk);
  }

  /** Soft launch audio pass: the pickup "pop" is the most frequent sound in
   *  free play (about 26 a minute) and its file the loudest at Sfx's 0 dB
   *  (peak -4.4 dBFS, 9 dB over the sale chime): played through play_pitched
   *  (-4 dB, a steady pitch per waiter, no random jitter) and only while the
   *  waiter is on screen, like the cooks' sounds. */
  static PICKUP_PITCH = PICKUP_PITCH;

  _pickup_sound() {
    const cam = Refs.camera;
    if (cam != null && cam.has_method('is_on_screen')
      && !bool(cam.call('is_on_screen', this.global_position.add(new Vector3(0.0, 0.8, 0.0)), 40.0))) {
      return;
    }
    Sfx.play_pitched('pop', float(PICKUP_PITCH[absi(this.index) % PICKUP_PITCH.size()]));
  }

  /** Every item hops from the tray onto its spot in front of the seat, one
   *  after the other (serve_stagger() apart), each with a sparkle + "serve". */
  _serve() {
    const tks = this._stop_tickets(this._stop_i);
    const n = tks.size();
    if (n === 0) {
      this.go_home();
      return;
    }
    const tk0 = tks[0];
    const seat = tk0.seat;
    const gap = Waiter.serve_stagger();
    this._serve_time = Waiter.serve_time(n);
    for (let k = 0; k < n; k++) {
      const tk = tks[k];
      const item = tk.item;
      const spot = Layout3.seat_item_spot_k(seat, k, n);
      if (item == null || !is_instance_valid(item) || this._sim === null) continue;
      const from = item.is_inside_tree() ? item.global_position : spot.copy();
      const s0 = item.scale.x;
      const par = item.get_parent();
      if (par !== null) par.remove_child(item);
      this._sim.add_child(item);
      item.global_position = from;
      item.scale = Vector3.ONE.mul(s0);
      const tw = item.create_tween();
      if (k > 0 && gap > 0.0) tw.tween_interval(gap * k);
      tw.tween_callback(bindv(this.cb('_land_fx'), spot));
      tw.tween_method(bindv(this.cb('_hop_step'), item, from, spot, s0), 0.0, 1.0, HOP_TIME);
    }
  }

  _land_fx(spot) {
    Sfx.play('serve');
    this._sparkle(spot);
  }

  _hop_step(u, item, from, to, s0) {
    if (!is_instance_valid(item)) return;
    const p = from.lerp(to, u);
    p.y += sin(u * PI) * 0.22;
    item.global_position = p;
    item.scale = Vector3.ONE.mul(lerpf(s0, 1.0, u));
  }

  _sparkle(spot) {
    const sp = Fx.screen_point(spot.add(new Vector3(0.0, 0.12, 0.0)));
    if (sp.is_finite()) Fx.sparkles(sp, 5, 16.0, new Color(1.0, 0.98, 0.85), false, 0.3);
  }

  _process(delta) {
    if (Game.sim_paused) {
      if (this._moving && !this._frozen) {
        this._frozen = true;
        this.rig.walk(false);
      }
      return;
    }
    if (this._frozen) {
      this._frozen = false;
      if (this._moving) this.rig.walk(true);
    }
    if (!this.order.is_empty()) this._busy_t += delta;
    switch (this.state) {
      case W.WAIT_ITEM:
        this._wait_t += delta;
        if (this._leg < this.order.size()) {
          const tk = this.order[this._leg];
          if (tk.station == null || !is_instance_valid(tk.station) || tk.station.is_pickable(tk)
            || tk.state === StationNode.TK.CANCELLED) {
            this._at_pass();
          }
        } else {
          this._after_pick();
        }
        break;
      case W.PICKING:
        this._act_t += delta;
        if (this._act_t >= PICK_TIME) this._after_pick();
        break;
      case W.SERVING:
        this._act_t += delta;
        if (this._act_t >= this._serve_time) this._after_serve();
        break;
      case W.LINGER:
        this._act_t += delta;
        if (this._act_t >= LINGER_S) {
          this._linger_chk -= delta;
          if (this._linger_chk <= 0.0) {
            this._linger_chk = LINGER_CHECK;
            if (this._act_t >= LINGER_MAX || this._sim === null || !this._sim.waiter_should_wait(this)) this.go_home();
          }
        }
        break;
      default:
        break;
    }
    if (this._moving) this._advance(this.speed * this.help_boost * delta);
    this._sidestep_pass(delta);
    if (this.tap_area !== null) {
      const on = !this._at_counter() && this.state !== W.IDLE;
      if (on !== this._tap_on) {
        this._tap_on = on;
        this.tap_area.set_meta('tap_id', on ? fmt('waiter_%d', this.index) : '');
      }
    }
  }

  /** His tap box takes taps now. */
  tap_on() {
    return this._tap_on;
  }

  /** At a pass or about to reach it (his tap box is off there). */
  _at_counter() {
    if (this.state === W.PICKING || this.state === W.WAIT_ITEM) return true;
    if (this.state === W.TO_PASS && !this._path.is_empty()) {
      const e = this._path[this._path.size() - 1];
      const pos = this.position;
      return new Vector2(e.x - pos.x, e.z - pos.z).length() < TAP_OFF_NEAR_PASS;  // lint-ok: str-length
    }
    return false;
  }

  /** Where he will be `ahead` s from now along his current path (he stays at
   *  its end) and which way he will be walking there (ZERO = standing). While
   *  he lifts an item (PICKING) he is seen setting off along the route he will
   *  take once it is on the tray (_next_path, worked out when he starts the
   *  lift; polish round 3: a waiter leaving a pass used to be seen standing
   *  until the frame he set off, often straight into one walking past). */
  future_on_path(ahead) {
    if (!this._moving) {
      if (this._next_path.is_empty() || ahead <= this._next_wait) return [this.position, Vector3.ZERO];
      return Waiter._along(this._next_path, 0, this.position, this.speed * (ahead - this._next_wait));
    }
    return Waiter._along(this._path, this._path_i, this.position, this.speed * ahead);
  }

  /** Once a frame (before the sidestep looks ahead): how long until he sets
   *  off along _next_path. Lifting: the rest of PICK_TIME; waiting for an item
   *  that will land within SEP_LOOK: its ETA + PICK_TIME; serving: the rest of
   *  the serve, then (as far as anyone can tell yet) home. Otherwise no
   *  forecast: he stands until the Sim sends him. */
  _update_forecast() {
    this._next_wait = INF;
    if (this._moving) return;
    switch (this.state) {
      case W.PICKING:
        this._next_wait = maxf(0.0, PICK_TIME - this._act_t);
        break;
      case W.WAIT_ITEM:
        if (this._leg < this.order.size()) {
          const tk = this.order[this._leg];
          if (tk.station != null && is_instance_valid(tk.station)) {
            const eta = tk.station.ticket_eta(tk);
            if (eta < SEP_LOOK) this._next_wait = eta + PICK_TIME;
          }
        }
        break;
      case W.SERVING:
        this._next_wait = maxf(0.0, this._serve_time - this._act_t);
        break;
      default:
        break;
    }
    if (this._next_wait === INF) {
      this._next_path.resize(0);
    } else if (this._next_path.is_empty()) {
      if (this.state === W.SERVING) {
        const nxt = this._stop_seat(this._stop_i + 1);
        for (const v of this._route_to(nxt >= 0 ? Layout3.serve_chain(nxt) : Layout3.home_chain(this.index))) {
          this._next_path.append(v.copy());
        }
      } else {
        this._next_path = this._forecast_after_pick();
      }
    }
  }

  /** The point `left` m along `path` from `p` (heading for path[i]) and the
   *  way he walks there (ZERO past its end). */
  static _along(path, i, p, left) {
    while (i < path.size()) {
      const q = path[i];
      const seg = new Vector2(q.x - p.x, q.z - p.z).length();  // lint-ok: str-length
      if (seg > 0.0001) {
        const dir = new Vector3(q.x - p.x, 0.0, q.z - p.z).div(seg);
        if (seg >= left) return [p.add(dir.mul(left)), dir];
        left -= seg;
      }
      p = q;
      i += 1;
    }
    return [p, Vector3.ZERO];
  }

  /** The route _after_pick will send him on (to the next pass, or the table):
   *  only a forecast for the sidestep, nothing walks it. */
  _forecast_after_pick() {
    const out = [];
    let pts = [];
    if (this._leg + 1 < this.order.size()) {
      const nx = this.order[this._leg + 1];
      pts = this._route_to(Layout3.pickup_chain(nx.station_id, nx.pass_slot >= 0 ? nx.pass_slot : 0));
    } else if (this._stop_seat(0) >= 0) {
      pts = this._route_to(Layout3.serve_chain(this._stop_seat(0)));
    }
    for (const v of pts) out.append(v.copy());
    return out;
  }

  /** Along the pass line he is walking to / standing at (across the way he
   *  faces the counter there), ZERO when not at or bound for a pass. */
  _pass_axis() {
    if ((this.state === W.TO_PASS || this.state === W.WAIT_ITEM || this.state === W.PICKING) && this._look.length_squared() > 0.0001) {
      return new Vector3(-this._look.z, 0.0, this._look.x).normalized();
    }
    return Vector3.ZERO;
  }

  /** Runs the sidestep pass once per frame, after every waiter has moved (so
   *  each one sees the others where they are this frame): the pairs whose paths
   *  come near within the look-ahead (SEP_TEST) get their separation
   *  (_pair_constraint), all are solved at once (_solve, so the part of a step a
   *  counter, a wall or a full SEP_MAX takes from one goes to the other), and
   *  every rig eases toward its step (_ease_sidestep). */
  _sidestep_pass(delta) {
    if (this._sim === null) return;
    this._moved_frame = Engine.get_process_frames();
    const ws = this._sim.waiters;
    for (const v of ws) {
      const o = v;
      if (is_instance_valid(o) && o._moved_frame !== this._moved_frame) return;
    }
    const n = ws.size();
    if (n < 2) {
      // (one waiter, the whole tutorial: nothing to part)
      for (const v of ws) v._ease_sidestep(Vector3.ZERO, delta, []);
      return;
    }
    const fut = [];
    for (const v of ws) {
      const o = v;
      o._update_forecast();
      const f = [];
      for (let k = 0; k < SEP_STEPS + 1; k++) f.append(o.future_on_path(SEP_LOOK * k / SEP_STEPS));
      fut.append(f);
      o._heading = f[0][1];
      o._lead = f[1][0];
    }
    let any = false;
    for (const v of ws) any = any || ne(v._sep, Vector3.ZERO) || !dempty(v._pair_side);
    // cheap test first: which pairs come near at all (their rigs, at most
    // 2 x SEP_MAX off their paths, can only be close then too)
    const pairs = [];
    const looked = [];
    for (let i = 0; i < n; i++) looked.append(ne(ws[i]._sep, Vector3.ZERO));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        for (let k = 0; k < SEP_STEPS + 1; k++) {
          const d = fut[i][k][0].sub(fut[j][k][0]);
          if (d.x * d.x + d.z * d.z < SEP_TEST * SEP_TEST) {
            pairs.append(new Vector2i(i, j));
            looked[i] = true;
            looked[j] = true;
            break;
          }
        }
      }
    }
    // sides kept past a meeting run down while the pair is apart
    for (let i = 0; i < n; i++) {
      const wi = ws[i];
      if (dempty(wi._pair_side)) continue;
      for (const j of dkeys(wi._pair_side)) {
        if (!pairs.has(new Vector2i(i, int(j)))) {
          const rec = dget(wi._pair_side, j);
          rec[1] = float(rec[1]) - delta;
          if (float(rec[1]) <= 0.0) derase(wi._pair_side, j);
        }
      }
    }
    if (pairs.is_empty() && !any) return;
    // what each rig keeps off: the counters, tables, walls near him (not the
    // idle-spot rect: it keeps walkers off a waiter standing there, and the
    // pair separation already parts waiters)
    const all_rects = Waiter._all_rects();
    const loc = [];
    for (let i = 0; i < n; i++) loc.append(looked[i] ? ws[i]._near_rects(all_rects) : []);
    const cons = [];
    for (const pr of pairs) {
      const c = ws[pr.x]._pair_constraint(pr.x, pr.y, ws, fut, delta, loc);
      if (!c.is_empty()) cons.append(c);
    }
    if (cons.is_empty() && !any) return;
    // each rig also keeps off the travellers near it (no closer to one than
    // his path position is; polish round 3), unless that leaves two waiters
    // short of their separation: waiters parting comes first
    const base = [];
    let per = [];
    let people = false;
    const busy = [];
    for (let i = 0; i < n; i++) busy.append(ne(ws[i]._sep, Vector3.ZERO));
    for (const c of cons) {
      busy[c[0]] = true;
      busy[c[1]] = true;
    }
    for (let i = 0; i < n; i++) {
      base.append(loc[i]);
      const r = busy[i] ? ws[i]._rects_with_people(loc[i]) : loc[i];
      people = people || r.size() !== loc[i].size();
      per.append(r);
    }
    let res = Waiter._solve(ws, cons, fut, per);
    if (people && float(res[1]) > SEP_RESIDUAL) {
      per = base;
      res = Waiter._solve(ws, cons, fut, per);
    }
    const tgt = res[0];
    for (let i = 0; i < n; i++) ws[i]._ease_sidestep(tgt[i], delta, per[i]);
  }

  /** The steps (targets for every rig) that keep every pair's constraint
   *  (s_i - s_j) . n >= need, smallest first, and the largest shortfall left:
   *  a stander gives way only for what the walker cannot take (SEP_STAND_W; a
   *  walker a counter, a wall, a traveller or a full SEP_MAX stops counts as
   *  one); the meeting that comes first is applied last (it wins where two
   *  pull apart), a later one counts SEP_LATER. `rects`: per waiter. */
  static _solve(ws, cons, fut, rects) {
    const n = ws.size();
    const tgt = [];
    const inv = [];
    const involved = [];
    for (let i = 0; i < n; i++) {
      tgt.append(Vector3.ZERO);
      inv.append(ne(fut[i][0][1], Vector3.ZERO) ? 1.0 : SEP_STAND_W);
      involved.append(false);
    }
    let t_min = INF;
    for (const c of cons) {
      involved[c[0]] = true;
      involved[c[1]] = true;
      t_min = minf(t_min, float(c[4]));
    }
    if (cons.size() > 1) cons.sort_custom((x, y) => float(x[4]) > float(y[4]));
    for (let _it = 0; _it < SEP_ITERS; _it++) {
      let moved = false;
      for (const c of cons) {
        const i = c[0];
        const j = c[1];
        const nn = c[2];
        let short = float(c[3]) - tgt[i].sub(tgt[j]).dot(nn);
        if (short > 0.002) {
          if (float(c[4]) > t_min + 0.15) short *= SEP_LATER;
          const tot = float(inv[i]) + float(inv[j]);
          tgt[i] = tgt[i].add(nn.mul(short * float(inv[i]) / tot));
          tgt[j] = tgt[j].sub(nn.mul(short * float(inv[j]) / tot));
          moved = true;
        }
      }
      if (!moved) break;
      for (let i = 0; i < n; i++) {
        if (involved[i]) {
          const s0 = tgt[i];
          let s = s0;
          if (s.length() > SEP_MAX) s = s.normalized().mul(SEP_MAX);  // lint-ok: str-length
          s = ws[i]._clear_of_props(s, rects[i]);
          tgt[i] = s;
          if (s0.sub(s).length() > 0.02) inv[i] = minf(float(inv[i]), SEP_STAND_W);  // lint-ok: str-length
        }
      }
    }
    let worst = 0.0;
    for (const c of cons) worst = maxf(worst, float(c[3]) - tgt[c[0]].sub(tgt[c[1]]).dot(c[2]));
    return [tgt, worst];
  }

  /** The separation this waiter (index i, the lower one) and waiter j need now,
   *  [i, j, n, need, t_close]: their rigs must stand (s_i - s_j) . n >= need
   *  further apart along the unit n than their path positions; t_close: when
   *  their paths come closest; [] when they need none. Both paths are looked at
   *  SEP_LOOK s ahead; `need` is the smallest shift along n that keeps them
   *  SEP_GAP apart up to SEP_AFTER s past their closest approach (_shift_need),
   *  scaled up from 0 when they first come that close SEP_LOOK s ahead to the
   *  full shift SEP_FULL s before. n (in any direction, polish round 3) is
   *  picked from: across their relative motion where they come closest, on
   *  either side (dead in line, his own right first; two bound for one pass
   *  spot: along the pass line, each toward the slot his item is expected on);
   *  and while the rigs are near, square to that (round each other) and
   *  straight apart. Cost: the step, what a counter or wall would cut off it,
   *  and SEP_CROSS for a way that takes the rigs through each other to get
   *  there; the way the pair last parted keeps a small edge. */
  _pair_constraint(i, j, ws, fut, delta, loc) {
    const o = ws[j];
    const mine = fut[i];
    const theirs = fut[j];
    const step = SEP_LOOK / SEP_STEPS;
    const a = [];
    for (let k = 0; k < SEP_STEPS + 1; k++) {
      const d = mine[k][0].sub(theirs[k][0]);
      d.y = 0.0;
      a.append(d);
    }
    const rel_now = a[0].add(this._sep).sub(o._sep);
    const rec = dget(this._pair_side, j, []);
    // first time the paths come within SEP_GAP, the closest approach c (when,
    // and the relative motion there)
    let t_first = a[0].length() < SEP_GAP ? 0.0 : INF;  // lint-ok: str-length
    let best = a[0].length();  // lint-ok: str-length
    let c = a[0];
    let t_close = 0.0;
    let rv = a[1].sub(a[0]).div(step);
    for (let k = 0; k < SEP_STEPS; k++) {
      const a0 = a[k];
      const a1 = a[k + 1];
      const da = a1.sub(a0);
      const dd = da.length_squared();
      const u = dd > 0.000001 ? clampf(-a0.dot(da) / dd, 0.0, 1.0) : 0.0;
      const p = a0.add(da.mul(u));
      const dist = p.length();  // lint-ok: str-length
      if (t_first === INF && dist < SEP_GAP) {
        const d0 = a0.length();  // lint-ok: str-length
        const f = d0 <= SEP_GAP ? 0.0 : u * (d0 - SEP_GAP) / maxf(0.0001, d0 - dist);
        t_first = step * (k + f);
      }
      if (dist < best - 0.0001) {
        best = dist;
        c = p;
        t_close = step * (k + u);
        rv = da.div(step);
      }
    }
    const close = rel_now.length() < SEP_GAP;  // lint-ok: str-length
    const near = rel_now.length() < SEP_GAP + SEP_KEEP;  // lint-ok: str-length
    if (t_first === INF && !close) {
      if (!rec.is_empty()) {
        rec[1] = float(rec[1]) - delta;
        if (float(rec[1]) <= 0.0) derase(this._pair_side, j);
      }
      return [];
    }
    // the stretch the step is sized for: up to SEP_AFTER s past the closest
    // approach (paths that curve on round each other later are seen later)
    let a_h = a.slice(0, mini(SEP_STEPS + 1, int(ceilf((t_close + SEP_AFTER) / step)) + 1));
    if (a_h.size() < 2) a_h = a.slice(0, 2);
    // ways to part: across their relative motion at the closest approach
    // (+-nat), and while the rigs are near, straight apart from where they
    // stand now (rad)
    const end_i = mine[SEP_STEPS][0];
    const end_j = theirs[SEP_STEPS][0];
    const same_spot = eq(mine[SEP_STEPS][1], Vector3.ZERO) && eq(theirs[SEP_STEPS][1], Vector3.ZERO)
      && new Vector2(end_i.x - end_j.x, end_i.z - end_j.z).length() < 0.25;  // lint-ok: str-length
    let nat = Vector3.ZERO;
    let in_line = false;
    if (same_spot) {
      // two bound for one pass spot: side by side along the pass line
      let axis = this._pass_axis();
      if (eq(axis, Vector3.ZERO)) axis = o._pass_axis();
      if (eq(axis, Vector3.ZERO)) axis = Vector3.RIGHT;
      const sa = rel_now.dot(axis);
      nat = axis.mul(absf(sa) > 0.03 ? signf(sa) : (this.index < o.index ? 1.0 : -1.0));
      in_line = true;
    } else if (best > 0.05) {
      nat = c.div(best);
    } else {
      // dead in line: across the way they close in (the first stretch of
      // the look-ahead that moves, e.g. after a lift), each to his own right
      in_line = true;
      let r = rv;
      if (r.length_squared() < 0.01) {
        for (let k = 0; k < SEP_STEPS; k++) {
          const dk = a[k + 1].sub(a[k]);
          if (dk.length_squared() > 0.0004) {
            r = dk;
            break;
          }
        }
      }
      nat = r.length_squared() > 0.000001 ? new Vector3(-r.z, 0.0, r.x).normalized() : Vector3.RIGHT;
    }
    const cands = [nat, nat.neg()];
    if (near) {
      // (rigs near: also square to it - round the other, e.g. one stepping
      // along a pass past another - and straight apart)
      const side = new Vector3(-nat.z, 0.0, nat.x);
      cands.append(side);
      cands.append(side.neg());
      if (rel_now.length() > 0.02 && !same_spot) cands.append(rel_now.normalized());  // lint-ok: str-length
    }
    // cost: the step, what a counter or wall would cut off it, and how close
    // the rigs would pass to each other getting there (through each other =
    // costly); the way the pair last parted keeps a small edge, dead in line
    // his own right, and two bound for one pass spot the side their items'
    // slots are on
    const hint = same_spot ? this._slot_side(o) : Vector3.ZERO;
    let nrm = nat;
    let need = 0.0;
    let best_cost = INF;
    // the cheap part of each cost first; what a counter or wall cuts off
    // (_side_reach, the dear part) only adds, so it is looked up in that
    // order until no candidate left can win
    const part = [];
    for (let ci = 0; ci < cands.size(); ci++) {
      const cand = cands[ci];
      const nd = Waiter._shift_need(a_h, cand);
      let cost = nd;
      // getting there: the rigs' relative position goes from where it is
      // now toward the stepped one; through each other = costly
      const to = a[0].add(cand.mul(nd));
      cost += SEP_CROSS * maxf(0.0, SEP_CROSS_SAFE - Waiter._seg_dist0(rel_now, to));
      if (!rec.is_empty() && cand.dot(rec[0]) > 0.5) cost -= 0.04;
      if (in_line && ci === 0) cost -= 0.01;
      if (ne(hint, Vector3.ZERO) && cand.dot(hint) > 0.0) cost -= 0.3;
      part.append([cost, ci, nd]);
    }
    part.sort_custom((x, y) => float(x[0]) < float(y[0]) || (float(x[0]) === float(y[0]) && int(x[1]) < int(y[1])));
    for (const e of part) {
      if (float(e[0]) >= best_cost) break;
      const cand = cands[int(e[1])];
      const nd = float(e[2]);
      const cost = float(e[0]) + 3.0 * maxf(0.0, nd - this._side_reach(o, cand, loc[i], loc[j]));
      if (cost < best_cost) {
        best_cost = cost;
        nrm = cand;
        need = nd;
      }
    }
    let w = 1.0;
    if (!close) w = clampf((SEP_LOOK - t_first) / (SEP_LOOK - SEP_FULL), 0.0, 1.0);
    dset(this._pair_side, j, [nrm, SEP_HOLD]);
    return [i, j, nrm, need * w, t_close];
  }

  /** How far apart along n the pair's rigs can step (this one +n, o -n) before
   *  a counter or wall stops them. */
  _side_reach(o, n, mine, theirs) {
    const si = this._clear_of_props(n.mul(SEP_MAX), mine);
    const sj = o._clear_of_props(n.neg().mul(SEP_MAX), theirs);
    return si.sub(sj).dot(n);
  }

  /** `rects` plus a SEP_PERSON square round every traveller within
   *  SEP_PERSON_NEAR of him (walking the aisle or seated). */
  _rects_with_people(rects) {
    if (this._sim === null) return rects;
    let out = rects;
    let copied = false;
    const k = SEP_PERSON;
    const pos = this.position;
    for (const v of this._sim.travellers) {
      if (!is_instance_valid(v)) continue;
      const t = v;
      if (!t.visible) continue;
      const p = t.global_position;
      if (absf(p.x - pos.x) > SEP_PERSON_NEAR || absf(p.z - pos.z) > SEP_PERSON_NEAR) continue;
      if (!copied) {
        out = rects.duplicate();
        copied = true;
      }
      out.append(new Rect2(p.x - k, p.z - k, 2.0 * k, 2.0 * k));
    }
    return out;
  }

  /** Two bound for one pass spot (two orders at one pass slot): the way from
   *  the slot the other's item is expected on to his own (an item on the pass
   *  has its slot; one still cooking takes the lowest free slot, the sooner
   *  ready first), ZERO when unknown or the same. */
  _slot_side(o) {
    if (this._leg >= this.order.size() || o._leg >= o.order.size()) return Vector3.ZERO;
    if (!(this.state === W.TO_PASS || this.state === W.WAIT_ITEM) || !(o.state === W.TO_PASS || o.state === W.WAIT_ITEM)) {
      return Vector3.ZERO;
    }
    const tk = this.order[this._leg];
    const ot = o.order[o._leg];
    const st = tk.station;
    if (st == null || !is_instance_valid(st) || ot.station !== st) return Vector3.ZERO;
    let si = tk.pass_slot;
    let sj = ot.pass_slot;
    if (si < 0 || sj < 0) {
      const free = [];
      for (let k = 0; k < st.pass_items.size(); k++) {
        if (st.pass_items[k] == null) free.append(k);
      }
      if (si < 0 && sj < 0) {
        if (free.size() < 2) return Vector3.ZERO;
        const mine_first = st.ticket_eta(tk) <= st.ticket_eta(ot);
        si = mine_first ? free[0] : free[1];
        sj = mine_first ? free[1] : free[0];
      } else if (free.is_empty()) {
        return Vector3.ZERO;
      } else if (si < 0) {
        si = free[0];
      } else {
        sj = free[0];
      }
    }
    if (si === sj) return Vector3.ZERO;
    const d = Layout3.pass_pickup(st.id, si).sub(Layout3.pass_pickup(st.id, sj));
    d.y = 0.0;
    return d.length_squared() > 0.0001 ? d.normalized() : Vector3.ZERO;
  }

  /** Distance from the origin to the segment p0..p1 (x, z). */
  static _seg_dist0(p0, p1) {
    const d = p1.sub(p0);
    const dd = d.x * d.x + d.z * d.z;
    const u = dd > 0.000001 ? clampf(-(p0.x * d.x + p0.z * d.z) / dd, 0.0, 1.0) : 0.0;
    return new Vector2(p0.x + d.x * u, p0.z + d.z * u).length();  // lint-ok: str-length
  }

  /** Smallest shift m >= 0 along unit n that keeps the relative path `a`
   *  (piecewise straight between its points) SEP_GAP clear of the origin:
   *  past every capsule of radius SEP_GAP round its segments that the ray
   *  -m n starts inside (a capsule is convex, so the ray meets it in one
   *  interval: the hull of its two end discs and its straight middle). */
  static _shift_need(a, n) {
    const g = SEP_GAP;
    const g2 = g * g;
    const ivs = [];
    for (let k = 0; k < a.size() - 1; k++) {
      const p0 = a[k];
      const p1 = a[k + 1];
      let lo = INF;
      let hi = -INF;
      for (const p of [p0, p1]) {
        const b = n.dot(p);
        const disc = b * b - (p.length_squared() - g2);
        if (disc > 0.0) {
          const r = sqrt(disc);
          lo = minf(lo, -b - r);
          hi = maxf(hi, -b + r);
        }
      }
      let e = p1.sub(p0);
      const ln = e.length();  // lint-ok: str-length
      if (ln > 0.0001) {
        e = e.div(ln);
        const f = new Vector3(-e.z, 0.0, e.x);
        // along: 0 <= -m (n.e) - p0.e <= ln ; across: |-m (n.f) - p0.f| < g
        const iv1 = Waiter._lin_iv(-n.dot(e), -p0.dot(e), 0.0, ln);
        const iv2 = Waiter._lin_iv(-n.dot(f), -p0.dot(f), -g, g);
        const m0 = maxf(iv1.x, iv2.x);
        const m1 = minf(iv1.y, iv2.y);
        if (m0 < m1) {
          lo = minf(lo, m0);
          hi = maxf(hi, m1);
        }
      }
      if (lo < hi && hi > 0.0) ivs.append(new Vector2(lo, hi));
    }
    let m = 0.0;
    let grew = true;
    while (grew) {
      grew = false;
      for (const v of ivs) {
        const iv = v;
        if (iv.x < m + 0.0001 && iv.y > m + 0.0001) {
          m = iv.y;
          grew = true;
        }
      }
    }
    return m;
  }

  /** Values of m with lo <= c0 + c1 m <= hi, as (from, to); empty: from >= to. */
  static _lin_iv(c1, c0, lo, hi) {
    if (absf(c1) < 0.000001) return c0 >= lo && c0 <= hi ? new Vector2(-INF, INF) : new Vector2(INF, -INF);
    const m0 = (lo - c0) / c1;
    const m1 = (hi - c0) / c1;
    return new Vector2(minf(m0, m1), maxf(m0, m1));
  }

  /** `rects`: what the step keeps off (counters, tables, walls). */
  _ease_sidestep(want, delta, rects) {
    if (this.rig === null) return;
    if (eq(want, Vector3.ZERO) && eq(this._sep, Vector3.ZERO)) return;
    // the step never takes the rig into a counter, table or wall
    want = this._clear_of_props(want, rects);
    // eased, and never faster sideways than SEP_SPEED (no snapping across)
    let d = want.sub(this._sep).mul(1.0 - exp(-SEP_RATE * delta));
    const lim = SEP_SPEED * delta;
    if (d.length() > lim) d = d.normalized().mul(lim);  // lint-ok: str-length
    // where the rig stands now is kept clear too, but it is pushed back out
    // no faster than SEP_PUSH (a rect side his path turns onto would
    // otherwise snap him across)
    let to = this._clear_of_props(this._sep.add(d), rects).sub(this._sep);
    const lim2 = SEP_PUSH * delta;
    if (to.length() > lim2) to = to.normalized().mul(lim2);  // lint-ok: str-length
    this._sep = this._sep.add(to);
    if (eq(want, Vector3.ZERO) && this._sep.length_squared() < 0.000001) this._sep = Vector3.ZERO;
    this.rig.position = this._sep;
  }

  /** Polish round 2 (QA: the step pushed Raju's body and tray into the lassi
   *  counter's pass ledge as he walked past it at x 2.2, and onto the side
   *  gate's back post): the sidestep `s` cut back so the rig stands no deeper
   *  inside any obstacle rect (Layout3.obstacles(): counters with their cooks,
   *  the tray rack, tables, gallas, the idle spot, inflated by WALK_RADIUS; +
   *  SEP_WALLS and SEP_PROPS inflated by SEP_BODY) than his path position
   *  does. A rect it would go deeper into pushes it back out through the
   *  nearest side that faces his path position (so he can still step along a
   *  counter or away from it, and the rig is never pulled round to a rect's
   *  far side as he walks past); if that lands it deeper in another one, the
   *  step shrinks toward his path position (always allowed). The part of a
   *  step cut off here goes to the waiter he steps away from (_sidestep_pass). */
  _clear_of_props(s, rects) {
    if (eq(s, Vector3.ZERO) || rects.is_empty()) return s;
    // (polish round 3) also where his path takes him SEP_STEPS-th of the
    // look-ahead from now, first: the step is cut before he walks it into a
    // gate post, not pushed back out after
    const pos = this.position;
    if (ne(this._lead, pos)) s = this._clear_of_props_at(s, rects, new Vector2(this._lead.x, this._lead.z));
    return this._clear_of_props_at(s, rects, new Vector2(pos.x, pos.z));
  }

  _clear_of_props_at(s, rects, p) {
    if (eq(s, Vector3.ZERO)) return s;
    let q = p.add(new Vector2(s.x, s.z));
    const reach = s.length() + 0.05;  // lint-ok: str-length
    for (let _it = 0; _it < 3; _it++) {
      let moved = false;
      for (const v of rects) {
        const r = v;
        const lim = maxf(Waiter._depth_in(p, r), 0.0);
        if (lim <= 0.0 && Waiter._depth_in(p, r) < -reach) continue;
        if (Waiter._depth_in(q, r) <= lim + 0.0001) continue;
        // the part of r deeper than `lim` (p is on or outside it): out
        // through the nearest of its sides that p is on or beyond
        const r_end = r.end;
        const x0 = r.position.x + lim;
        const x1 = r_end.x - lim;
        const z0 = r.position.y + lim;
        const z1 = r_end.y - lim;
        // (past a corner, not the side he is about to walk past: he
        // stays on the side he walks along, so the rig is not swapped
        // from one side to the other there)
        let f_l = p.x <= x0 + 0.0001;
        let f_r = p.x >= x1 - 0.0001;
        let f_t = p.y <= z0 + 0.0001;
        let f_b = p.y >= z1 - 0.0001;
        if ((f_l || f_r) && (f_t || f_b)) {
          const hx = this._heading.x;
          const hz = this._heading.z;
          const soon_x = (f_l && hx > 0.3 && x0 - p.x < SEP_CORNER) || (f_r && hx < -0.3 && p.x - x1 < SEP_CORNER);
          const soon_z = (f_t && hz > 0.3 && z0 - p.y < SEP_CORNER) || (f_b && hz < -0.3 && p.y - z1 < SEP_CORNER);
          if (soon_x && !soon_z) {
            f_l = false;
            f_r = false;
          } else if (soon_z && !soon_x) {
            f_t = false;
            f_b = false;
          }
        }
        let best = INF;
        let axis = -1;
        let to = 0.0;
        if (f_l && q.x - x0 < best) {
          best = q.x - x0;
          axis = 0;
          to = x0;
        }
        if (f_r && x1 - q.x < best) {
          best = x1 - q.x;
          axis = 0;
          to = x1;
        }
        if (f_t && q.y - z0 < best) {
          best = q.y - z0;
          axis = 1;
          to = z0;
        }
        if (f_b && z1 - q.y < best) {
          best = z1 - q.y;
          axis = 1;
          to = z1;
        }
        if (axis === 0) q.x = to;
        else if (axis === 1) q.y = to;
        else q = p.copy();
        moved = true;
      }
      if (!moved) return new Vector3(q.x - p.x, 0.0, q.y - p.y);
    }
    const dq = q.sub(p);
    for (const f of [0.75, 0.5, 0.25]) {
      let ok = true;
      const qq = p.add(dq.mul(float(f)));
      for (const v of rects) {
        const r = v;
        if (Waiter._depth_in(qq, r) > maxf(Waiter._depth_in(p, r), 0.0) + 0.0001) {
          ok = false;
          break;
        }
      }
      if (ok) return new Vector3(qq.x - p.x, 0.0, qq.y - p.y);
    }
    return Vector3.ZERO;
  }

  /** How far point `pt` (x, z) is inside rect `r` (to its nearest side); <= 0
   *  outside. */
  static _depth_in(pt, r) {
    const e = r.end;
    return minf(minf(pt.x - r.position.x, e.x - pt.x), minf(pt.y - r.position.y, e.y - pt.y));
  }

  /** Layout3.obstacles() (no idle-spot rect) + SEP_WALLS + SEP_PROPS, per
   *  obstacle mask (built once each). */
  static _all_rects() {
    const mask = Layout3.obstacle_mask() & ~int(Layout3.OBSTACLE_BITS['homes']);
    const key = fmt('%s:%d', Waiter.layout_variant, mask);
    if (!dhas(Waiter._all_cache, key)) Waiter._all_cache[key] = Layout3.obstacles(mask).concat(Waiter._wall_rects());
    return Waiter._all_cache[key];
  }

  /** The rects of `rects` a step (<= SEP_MAX) from his path position, now or
   *  at _lead, could reach. */
  _near_rects(rects) {
    const pos = this.position;
    if (eq(pos, this._near_at[0]) && eq(this._lead, this._near_at[1]) && rects === this._near_at[2]) return this._near_cache;
    const out = [];
    const r0 = SEP_MAX + 0.12;
    for (const v of rects) {
      const r = v;
      if (Waiter._rect_gap(r, pos) <= r0 || Waiter._rect_gap(r, this._lead) <= r0) out.append(r);
    }
    this._near_at = [pos, this._lead, rects];
    this._near_cache = out;
    return out;
  }

  static _rect_gap(r, p) {
    const e = r.end;
    return maxf(maxf(r.position.x - p.x, p.x - e.x), maxf(r.position.y - p.z, p.z - e.y));
  }

  static _wall_rects() {
    if (Waiter._sep_walls.is_empty() || Waiter._sep_variant !== Waiter.layout_variant) {
      Waiter._sep_walls = [];
      Waiter._sep_variant = Waiter.layout_variant;
      const k = SEP_BODY;
      let src = SEP_WALLS.concat(SEP_PROPS);
      if (Waiter.layout_variant === 'family') {
        src = src.concat(SEP_WALLS_FAMILY);
        for (const v of HALL_TABLES_FROZEN) {
          const tp = v;
          src.append([tp.x - Layout3.SET_HALF.x, tp.z - Layout3.SET_HALF.y, tp.x + Layout3.SET_HALF.x, tp.z + Layout3.SET_HALF.y]);
        }
        src.append(HALL_DECOR_RECT);
      }
      for (const v of src) {
        const w = v;
        Waiter._sep_walls.append(new Rect2(float(w[0]) - k, float(w[1]) - k, float(w[2]) - float(w[0]) + 2.0 * k, float(w[3]) - float(w[1]) + 2.0 * k));
      }
    }
    return Waiter._sep_walls;
  }

  /** Next pass, or (everything on the tray) off to the (first) table. */
  _after_pick() {
    this._leg += 1;
    if (this._leg < this.order.size()) {
      this._go_to_pass();
      return;
    }
    if (this.ticket === null || this._stops.is_empty()) {
      this.go_home();
      return;
    }
    this._stop_i = 0;
    this._go_to_stop();
  }

  /** C3.4: walk to the table of stop _stop_i (from the last pass or the last
   *  table). */
  _go_to_stop() {
    const seat = this._stop_seat(this._stop_i);
    if (seat < 0) {
      this.go_home();
      return;
    }
    this.ticket = this._stop_tickets(this._stop_i)[0];
    this.state = W.TO_TABLE;
    this._look = Layout3.seat_item_spot(seat).sub(Layout3.seat_serve_stand(seat));
    this._look.y = 0.0;
    this._walk(this._route_to(Layout3.serve_chain(seat)));
  }

  /** Everything for this table is on it: the traveller gets all his items in the
   *  same frame (his order bubble hides once, he starts eating); then the next
   *  stop of a bundle, or the next order (C2.8: in free play he lingers
   *  LINGER_S at the table first when the Sim has nothing for him). */
  _after_serve() {
    const tks = this._stop_tickets(this._stop_i);
    const last = this._stop_i + 1 >= this._stops.size();
    const all = last ? this._table_order() : [];
    const single = this._stops.size() <= 1;
    const busy = this._busy_t - this._wait_t;
    if (last) {
      // (as before the bundles: free before the serve signals go out)
      this.ticket = null;
      this.order.clear();
      this._stops.clear();
      this._stop_i = 0;
      this.trips += 1;
      this.state = W.RETURNING;
      this.help_boost = 1.0;
    }
    for (const v of tks) {
      const tk = v;
      tk.state = StationNode.TK.SERVED;
    }
    for (const v of tks) {
      const tk = v;
      this.served.emit(this, tk);
      if (this._sim !== null) this._sim.on_waiter_served(this, tk);
    }
    this.orders_done += 1;
    if (!last) {
      this._stop_i += 1;
      this._go_to_stop();
      return;
    }
    // (the ramp measures one-order trips: a bundle's would read as one slow order)
    if (this._sim !== null && single) this._sim.on_waiter_order_done(this, all, busy);
    if (this._tray_dirty) this.refresh_tray();
    if (this.state === W.RETURNING && this.ticket === null) {
      if (Game.is_tutorial_done()) {
        this.state = W.LINGER;
        this._act_t = 0.0;
        this._linger_chk = 0.0;
      }
      if (this._sim !== null) this._sim.on_waiter_free(this);
      if (this.ticket === null && this.state === W.RETURNING) this.go_home();
    }
  }

  _face_segment() {
    if (this._path_i >= this._path.size()) return;
    const to = this._path[this._path_i].sub(this.position);
    if (to.x * to.x + to.z * to.z > 0.0025) this.rig.face(to);
  }

  _advance(step) {
    let guard = 0;
    while (step > 0.0 && this._moving && guard < MAX_STEPS_PER_FRAME) {
      guard += 1;
      const tgt = this._path[this._path_i];
      const to = tgt.sub(this.position);
      const d = to.length();  // lint-ok: str-length
      if (d <= step) {
        this.position = tgt;
        step -= d;
        this._path_i += 1;
        if (this._path_i >= this._path.size()) {
          this._moving = false;
          this.rig.walk(false);
          this._arrive();
        } else {
          this._face_segment();
        }
      } else {
        this.position = this.position.add(to.mul(step / d));
        step = 0.0;
      }
    }
  }
}
