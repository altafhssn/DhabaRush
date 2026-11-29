// Port of scripts/v3/world/station_node.gd @ 4d42830 + friend visits step 3 (uncommitted, 29 Nov 2026) (Godot 4.7.2). Keep in step.
import {
  Node, Node3D, RefCounted, Vector2, Vector3, Color, Transform3D, Tween, Area3D, CollisionShape3D, BoxShape3D,
  Label3D, MeshInstance3D, GeometryInstance3D, BaseMaterial3D, StandardMaterial3D, BoxMesh, CylinderMesh, QuadMesh,
  ResourceLoader, OS, HORIZONTAL_ALIGNMENT_LEFT, INF, PI, TAU, load, print, fmt, str, float, dget, dhas, bindv,
  is_instance_valid, randf, randf_range, clampi, maxi, maxf, minf, lerpf, move_toward, sin,
} from '../../../gd/index.js';
import { Game, Fx, Sfx, Refs } from '../../autoload.js';
import { Models } from '../../world/models.js';
import { FxTex } from '../fx/fx_tex.js';
import { Layout3 } from './layout3.js';
import { Staff } from './staff.js';
import { Traveller } from './traveller.js';
import { Waiter } from './waiter.js';
import { Sim } from './sim.js';

/**
 * One kitchen station (Chai Counter, Tandoor ...) in the seated dhaba (user
 * change 2026-10-19): counter prop, one Staff per employee (max 3, side by
 * side), a FIFO of order TICKETS and the PASS (a few pickup slots on the
 * counter's customer-side ledge, Layout3.PASS_POINTS).
 *
 * Cooking: a free cook takes the next ticket 0.15 s after it arrives (or
 * after their last one), cooks for Game.processing_time(id) under their own
 * world RadialTimer (Fx, reused; frozen while Game.sim_paused). On
 * completion the timer shrinks out, the cook turns ~90 deg and back, the
 * ticket's price is LOCKED (Game.price(id)) and the item (a kulhad / roti
 * plate) pops onto a free pass slot -> item_ready. With the pass full the
 * cook holds the finished item until a waiter clears a slot (or a waiter
 * waiting for it at the pass takes it from the cook's hands, hand_over).
 * Travellers never come to the counter; waiters lift items off the pass
 * (take_from_pass / hand_over) and Sim reports "served" when they reach the
 * table. ticket_eta() tells Sim's whole-order dispatch when an item will be
 * ready.
 *
 * Children use WORLD coordinates (Layout3); keep this node at the origin.
 *
 * Menu expansion (docs/v3-menu-expansion.md, 2026-10-20): LASSI and the
 * KADAI use per-station cook offsets (Layout3.station_staff), a free-play
 * tap area of world AABBs (make_tap_boxes, Layout3.station_tap_boxes), a
 * prop animator for the glb's named parts while a cook is cooking (lassi
 * "madhani" spins, kadai "karchhi" stirs; the old bhurji heap / handi lid
 * lookups stay harmless), steam puffs from "steam_socket" (kadai) and a cook
 * sound when a ticket starts on screen. A station added from a ghost pad
 * starts hidden (begin_hidden: reveal_pending, no ticket is cooked) until
 * the Sim calls reveal() (prop and cooks pop in).
 *
 * Station menus (docs/v3-station-menus.md, 2026-10-21): a Ticket carries
 * its dish_id (rolled by the Sim); the brew time, the locked price, the
 * item model on the pass and the cook sound are per dish (Game.dish_*). A
 * small unlock prop per unlocked dish 2-4 stands on the station
 * (_sync_unlock_props: instant on setup / load, a pop with sparkles 0.4 s
 * after a live Game.menu_unlocked).
 *
 * Core-and-feel C2.3 (plates visibly stack when the waiters cannot keep
 * up): when the pass is full, a finished item no longer vanishes into its
 * cook's hands. It goes at once onto the steel tray of a small PLATE STOOL
 * beside the pass (Layout3.stool_pos / stool_points: side by side, up to 3,
 * one per holding cook): the ticket is READY (ready_at = now, held = true,
 * pass_slot -1, in held_tickets) and item_ready fires once, so the plate
 * counts as waiting and gets its orange wait ring after 6 s (Sim). The cook
 * keeps holding as before (no throughput change): when a pass slot frees,
 * the oldest plate no waiter is coming for slides from the stool onto it
 * (same item, same ready_at; _release_holds); a waiter at the pass takes a
 * stool plate straight away (hand_over), which frees its cook. The stool
 * (`plate_stool` glb, or a code
 * stool) shows only while it holds a plate. C8.1: the tandoor's cook plays
 * the "slap" pose while cooking.
 */

/** `x as Node3D` (null when the node is not a Node3D). */
const as_node3d = (x) => (x instanceof Node3D ? x : null);

const P = Object.freeze({ IDLE: 0, DELAY: 1, RUN: 2, HOLD: 3 });
/** Ticket states. */
const TK = Object.freeze({ QUEUED: 0, COOKING: 1, READY: 2, ASSIGNED: 3, CARRIED: 4, SERVED: 5, CANCELLED: 6 });

const NEXT_DELAY = 0.15;
const ITEM_POP = 0.2;

/** One ordered item: created by Sim when a traveller sits down. */
export class Ticket extends RefCounted {
  traveller = null;
  station_id = '';
  /** Full dish id ("tandoor.naan"; station menus). Set by the Sim when the
   *  ticket is created; enqueue_ticket fills dish 1 in when it is empty. */
  dish_id = '';
  station = null;
  seat = -1;
  state = 0;
  /** Locked when the cook finishes (paid at the galla, before VIP). */
  price = 0.0;
  pass_slot = -1;
  /** The kulhad / plate (on the pass, the tray, then the table). */
  item = null;
  waiter = null;
  created_at = 0.0;
  ready_at = 0.0;
  /** Core-and-feel C2.3: cooked while the pass was full; the item waits on
   *  the plate stool (its cook holds until a pass slot frees). */
  held = false;
}

/** One employee position at the counter. */
export class Slot extends RefCounted {
  index = 0;
  staff = null;
  anchor = null;
  timer = null;
  ticket = null;
  phase = 0;
  delay = 0.0;
  elapsed = 0.0;
  duration = 2.0;
}

// ---- prop animator (menu-expansion glbs; null when the part is missing)
// Friend visits step 3 (see help_ready; declared there in the .gd).
const HELP_MIN_LEFT = 0.4;
const STEAM_POOL = 4;
const STEAM_EVERY = 0.45;
const STEAM_LIFE = 1.1;
/** Integration (2026-10-20): the spec's 0.55 alpha and 0.12 -> 0.42 m size
 *  were invisible over the light annex floor at game zoom (the glow texture
 *  is a soft smoothstep blob), so the puffs are a little denser and larger. */
const STEAM_ALPHA = 0.8;
const STEAM_SIZE0 = 0.16;
const STEAM_SIZE1 = 0.5;
const ANIM_EASE = 0.3;            // s to ease a part back to rest when idle
/** Steam fallback (station-local) when the glb has no steam_socket. */
const STEAM_LOCAL = { 'kadai': new Vector3(-0.22, 1.05, -0.02) };
/** Cook sound when a ticket starts (if the station is on screen): looked up
 *  by the full dish id first, then the station id (station menus §9). */
const COOK_SOUND = { 'chai': 'chai_pour', 'tandoor': 'tandoor_slap',
  'lassi': 'churn', 'kadai.bhurji': 'egg_crack', 'kadai.dal': 'handi_bubble',
  'kadai.paneer': 'kadai_sizzle', 'kadai.chole': 'handi_bubble' };
/** Unlock props (station menus §7.4): scale and pop timing. */
const PROP_SCALE = new Vector3(0.14, 0.14, 0.14);
const PROP_POP_DELAY = 0.4;
const PROP_POP = 0.35;
/** Painted text on a station glb's own board (QA round 2: the LASSI board on
 *  the wall behind the lassi counter; Blender cannot shape Devanagari, so the
 *  words are Label3Ds): [text, prop-local centre, max width, cap height,
 *  colour] per line. Faces the prop's +Z like the board (ART: v3_props.py
 *  LASSI_BOARD_C, face plane local z -1.5415). Polish round (2026-10-20): the
 *  board hangs lower and larger (face local x 0.27..1.23, y 0.43..0.99, clear
 *  of the window sill) and the words fill it right of the painted glass, so
 *  both read at home zoom (caps 0.2 / 0.15 m; were 0.115 / 0.075 m).
 *  Polish round 2 (2026-10-21): the board moved 1.42 m along the wall (local
 *  -X = world +Z) and 0.17 m down (face local x -1.15..-0.19, y 0.26..0.82),
 *  off the lassi cooks' radial timers (Bittu's covered "ल" / "LA"): at the
 *  home view it hangs left of Bittu under the medal button; the words move
 *  with it. Polish round 3 (2026-10-21, QA: in extreme close-up the marigold
 *  string along the board's top edge sat on the top bar of "लस्सी"): both
 *  words 3.5 / 1 cm lower (were y 0.645 / 0.415). */
const BOARD_TEXT = { 'lassi': [
  ['लस्सी', new Vector3(-0.56, 0.61, -1.536), 0.66, 0.2, new Color(0.1, 0.27, 0.62)],
  ['LASSI', new Vector3(-0.56, 0.405, -1.536), 0.62, 0.15, new Color(0.78, 0.13, 0.1)],
] };
const BOARD_FONT_SIZE = 96;
/** Cap height / em of the project font (Baloo 2; = Main3.SIGN_CAP_EM). */
const BOARD_CAP_EM = 0.68;
/** Cook pose while a timer runs (C8.1: the tandoor cook slaps rotis). */
const COOK_POSE = { 'tandoor': 'slap' };

export class StationNode extends Node3D {
  // signal ticket_started(station: StationNode, ticket: RefCounted)
  // signal item_ready(station: StationNode, ticket: RefCounted)
  // Compatibility (Director wires these on the chai node): a cook started /
  // finished the ticket of traveller `t`.
  // signal service_started(station: StationNode, t: Traveller)
  // signal service_done(station: StationNode, t: Traveller)

  static P = P;
  /** Ticket states. */
  static TK = TK;

  static NEXT_DELAY = NEXT_DELAY;
  static ITEM_POP = ITEM_POP;

  /** One ordered item: created by Sim when a traveller sits down. */
  static Ticket = Ticket;
  /** One employee position at the counter. */
  static Slot = Slot;

  id = '';
  prop = null;
  tap_area = null;
  /** Tickets waiting for a cook (index 0 = next). */
  queue = [];
  slots = [];             // of Slot
  /** Pass slot -> Ticket on it (null = free). */
  pass_items = [];
  /** Core-and-feel C2.3: tickets whose item waits on the plate stool (pass
   *  full), oldest first; item k stands on Layout3.stool_points(id)[k]. */
  held_tickets = [];
  cooked_count = 0;

  /** True while the station waits for its build reveal: cooks take no tickets. */
  reveal_pending = false;

  _sim = null;
  _paused = false;
  // ---- prop animator (menu-expansion glbs; null when the part is missing)
  static STEAM_POOL = STEAM_POOL;
  static STEAM_EVERY = STEAM_EVERY;
  static STEAM_LIFE = STEAM_LIFE;
  static STEAM_ALPHA = STEAM_ALPHA;
  static STEAM_SIZE0 = STEAM_SIZE0;
  static STEAM_SIZE1 = STEAM_SIZE1;
  static ANIM_EASE = ANIM_EASE;
  static STEAM_LOCAL = STEAM_LOCAL;
  static COOK_SOUND = COOK_SOUND;
  static PROP_SCALE = PROP_SCALE;
  static PROP_POP_DELAY = PROP_POP_DELAY;
  static PROP_POP = PROP_POP;
  static BOARD_TEXT = BOARD_TEXT;
  static BOARD_FONT_SIZE = BOARD_FONT_SIZE;
  static BOARD_CAP_EM = BOARD_CAP_EM;
  _madhani = null;
  _madhani_rest = 0.0;
  _heap = null;
  _heap_rest_rot = 0.0;
  _heap_rest_scale = Vector3.ONE;
  _lid = null;
  _lid_rest = 0.0;
  _karchhi = null;
  _karchhi_rest = Vector3.ZERO;
  /** Unlock props added so far, by dish index - 1 (k = 0 for dish 2). */
  _props = [];
  _anim_t = 0.0;
  _anim_amt = 0.0;
  _at_rest = false;        // parts written at their rest pose (idle early-out)
  _steam_live = 0;         // puffs in the air
  _steam_at = null;
  _steam_local = Vector3.ZERO;
  _steam = [];             // of MeshInstance3D (pooled)
  _steam_t = [];           // age per puff (s; < 0 = idle)
  _steam_v = [];           // velocity per puff
  _steam_mats = [];
  _steam_next = 0.0;
  _steam_i = 0;
  _steam_col = Color.WHITE;
  /** The plate stool (built on the first held plate; hidden while empty). */
  _stool = null;
  /** Last held count printed ([station] <id> held <n>, debug builds). */
  _held_printed = 0;
  /** Most plates held at once (debug / --stats). */
  held_max = 0;
  /** Ticket -> the Tween sliding its item (stool -> pass, or closing up on the
   *  stool): killed when a waiter lifts the item, so it never drifts on his tray.
   *  (A Map: Ticket keys.) */
  _slide_tw = new Map();
  /** Cook pose while a timer runs (C8.1: the tandoor cook slaps rotis). */
  static COOK_POSE = COOK_POSE;

  constructor() {
    super();
    this.add_signals('ticket_started', 'item_ready', 'service_started', 'service_done');
  }

  /** Area3D tap target with meta tap_id (WorldInput raycasts these). */
  static make_tap_area(size, tap_id) {
    const a = new Area3D();
    a.name = 'Tap_' + tap_id.replaceAll(':', '_');
    a.input_ray_pickable = true;
    a.monitoring = false;
    a.monitorable = false;
    const cs = new CollisionShape3D();
    const bs = new BoxShape3D();
    bs.size = size;
    cs.shape = bs;
    cs.position = new Vector3(0.0, size.y * 0.5, 0.0);
    a.add_child(cs);
    a.set_meta('tap_id', tap_id);
    return a;
  }

  /** Area3D tap target made of world AABBs (menu expansion §2.7): at the world
   *  origin, no rotation, the same flags and meta as make_tap_area, one
   *  CollisionShape3D (BoxShape3D of `size`) per [centre at y 0, size] box. */
  static make_tap_boxes(boxes, tap_id) {
    const a = new Area3D();
    a.name = 'Tap_' + tap_id.replaceAll(':', '_');
    a.input_ray_pickable = true;
    a.monitoring = false;
    a.monitorable = false;
    for (const v of boxes) {
      const b = v;
      const c = b[0];
      const sz = b[1];
      const cs = new CollisionShape3D();
      const bs = new BoxShape3D();
      bs.size = sz;
      cs.shape = bs;
      cs.position = c.add(new Vector3(0.0, sz.y * 0.5, 0.0));
      a.add_child(cs);
    }
    a.set_meta('tap_id', tap_id);
    return a;
  }

  /** Replaces an existing tap area's boxes with world AABBs `boxes` (its metas,
   *  e.g. tap_id / galla_index, stay). The area must be inside the tree. */
  static set_tap_boxes(area, boxes) {
    if (area == null || !is_instance_valid(area)) {
      return;
    }
    for (const c of area.get_children()) {
      if (c instanceof CollisionShape3D) {
        area.remove_child(c);
        c.queue_free();
      }
    }
    const inv = area.is_inside_tree() ? area.global_transform.affine_inverse() : Transform3D.IDENTITY;
    for (const v of boxes) {
      const b = v;
      const ctr = b[0];
      const sz = b[1];
      const cs = new CollisionShape3D();
      const bs = new BoxShape3D();
      bs.size = sz;
      cs.shape = bs;
      cs.position = inv.xform(ctr.add(new Vector3(0.0, sz.y * 0.5, 0.0)));
      area.add_child(cs);
    }
  }

  setup(p_id, p_sim = null) {
    this.id = p_id;
    this._sim = p_sim;
    this.name = 'Station_' + this.id;
    const yaw = Layout3.station_yaw(this.id);
    this.prop = Models.make(Layout3.station_model(this.id), Layout3.station_fallback_size(this.id),
      Layout3.station_fallback_color(this.id));
    this.prop.position = Layout3.station_pos(this.id);
    this.prop.set_indexed('rotation:y', yaw);
    this.add_child(this.prop);
    this._add_board_text();
    const boxes = Layout3.station_tap_boxes(this.id);
    if (!boxes.is_empty()) {
      this.tap_area = StationNode.make_tap_boxes(boxes, 'station:' + this.id);
    } else {
      this.tap_area = StationNode.make_tap_area(Layout3.station_tap_size(this.id), 'station:' + this.id);
      this.tap_area.position = Layout3.station_tap_center(this.id);
      this.tap_area.set_indexed('rotation:y', yaw);
    }
    this.add_child(this.tap_area);
    this.pass_items.resize(Layout3.pass_count(this.id));
    this.pass_items.fill(null);
    this._setup_animator();
    this.sync_staff();
    this._sync_unlock_props(false);
    if (!Game.menu_unlocked.is_connected(this.cb('_on_menu_unlocked'))) {
      Game.menu_unlocked.connect(this.cb('_on_menu_unlocked'));
    }
  }

  /** BOARD_TEXT lines as Label3Ds on the prop (only over the real glb: the
   *  fallback box has no board). */
  _add_board_text() {
    if (!dhas(BOARD_TEXT, this.id) || !ResourceLoader.exists(Models.DIR + Layout3.station_model(this.id) + '.glb')) {
      return;
    }
    const font = load('res://ui/main_font.tres');
    for (const v of BOARD_TEXT[this.id]) {
      const e = v;
      const text = e[0];
      const l = new Label3D();
      l.name = 'BoardText';
      // Painted board art: both words stay as painted in every language
      // ("LASSI" is also a UI msgid, which Label3D would auto-translate).
      l.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
      l.text = text;
      l.font = font;
      l.font_size = BOARD_FONT_SIZE;
      let px = float(e[3]) / (BOARD_CAP_EM * float(BOARD_FONT_SIZE));
      if (font != null) {
        const w = font.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, BOARD_FONT_SIZE).x;
        if (w > 0.0) {
          px = minf(px, float(e[2]) / w);
        }
      }
      l.pixel_size = px;
      l.outline_size = 12;
      l.modulate = e[4];
      l.outline_modulate = new Color(1.0, 0.97, 0.88);
      l.position = e[1];
      l.shaded = false;
      l.double_sided = false;
      l.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
      this.prop.add_child(l);
    }
  }

  /** Hidden until the build reveal (menu expansion §6): prop and cooks at
   *  scale 0.01, tickets queue but nobody cooks. */
  begin_hidden() {
    this.reveal_pending = true;
    if (this.prop != null) {
      this.prop.scale = Vector3.ONE.mul(0.01);
    }
    for (const v of this.slots) {
      const s = v;
      if (s.staff != null) {
        s.staff.scale = Vector3.ONE.mul(0.01);
      }
    }
  }

  /** The build reveal: the prop scales 0.01 -> 1 (TRANS_BACK 0.35 s), each cook
   *  pops 0.12 + 0.08 x k s later, sparkles + "pop"; then the cooks start. */
  reveal() {
    if (!this.reveal_pending) {
      return;
    }
    if (this.prop != null) {
      const tw = this.prop.create_tween();
      tw.tween_property(this.prop, 'scale', Vector3.ONE, 0.35).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
    }
    let k = 0;
    for (const v of this.slots) {
      const s = v;
      if (s.staff != null) {
        const tws = s.staff.create_tween();
        tws.tween_interval(0.12 + 0.08 * float(k));
        tws.tween_property(s.staff, 'scale', Vector3.ONE, 0.3).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
      }
      k += 1;
    }
    const sp = Fx.screen_point(Layout3.station_pos(this.id).add(new Vector3(0.0, 0.9, 0.0)));
    if (sp.is_finite()) {
      Fx.sparkles(sp, 8, 60.0);
    }
    Sfx.play('pop');
    this.reveal_pending = false;
    this._refresh();
  }

  /** Adds employee slots up to Game.station_employees(id) (instant, no animation). */
  sync_staff() {
    const n = clampi(Game.station_employees(this.id), 1, Layout3.MAX_STATION_STAFF);
    while (this.slots.size() < n) {
      this._add_slot(this.slots.size());
    }
    this._refresh();
  }

  _add_slot(k) {
    const s = new Slot();
    s.index = k;
    s.phase = P.IDLE;
    s.staff = new Staff();
    s.staff.name = fmt('Staff%d', k);
    this.add_child(s.staff);
    s.staff.position = Layout3.station_staff(this.id, k);
    const ids = [];
    const staff_name = Game.station_staff_name(this.id, k);
    if (staff_name !== '') {
      ids.append(staff_name.to_lower());
    }
    ids.append_array(Layout3.station_staff_models(this.id, k));
    s.staff.setup(ids, Layout3.station_yaw(this.id), staff_name);
    if (this.reveal_pending) {
      s.staff.scale = Vector3.ONE.mul(0.01);
    }
    s.anchor = new Node3D();
    s.anchor.name = fmt('TimerAnchor%d', k);
    this.add_child(s.anchor);
    s.anchor.position = Layout3.station_timer_anchor(this.id, k);
    this.slots.append(s);
  }
  // ================================================================ queries
  /** Tickets waiting for a cook. */
  queue_length() {
    return this.queue.size();
  }

  /** Waiting + cooking + finished-but-held tickets. */
  line_count() {
    let n = this.queue.size();
    for (const v of this.slots) {
      const s = v;
      if (s.ticket != null) {
        n += 1;
      }
    }
    return n;
  }

  is_busy() {
    for (const v of this.slots) {
      const s = v;
      if (s.ticket != null) {
        return true;
      }
    }
    return false;
  }

  /** Plates waiting on the plate stool (pass full; C2.3). */
  held_count() {
    return this.held_tickets.size();
  }

  /** Items waiting on the pass. */
  pass_used() {
    let n = 0;
    for (const v of this.pass_items) {
      if (v != null) {
        n += 1;
      }
    }
    return n;
  }

  focus_point() {
    return Layout3.station_focus(this.id);
  }

  staff_node(k = 0) {
    if (k < 0 || k >= this.slots.size()) {
      return null;
    }
    const s = this.slots[k];
    return s.staff;
  }

  pass_point(k) {
    return Layout3.pass_point(this.id, k);
  }

  pickup_point(k) {
    return Layout3.pass_pickup(this.id, k);
  }

  // ================================================================ tickets
  enqueue_ticket(tk) {
    if (tk == null || this.queue.has(tk)) {
      return;
    }
    tk.station = this;
    tk.station_id = this.id;
    if (tk.dish_id === '') {
      tk.dish_id = Game.dish_at(this.id, 0);
      if (tk.dish_id === '') {
        tk.dish_id = this.id + '.' + this.id;
      }
    }
    tk.state = TK.QUEUED;
    this.queue.append(tk);
    this._refresh();
  }

  /** Drops a ticket that is no longer wanted (its traveller is gone). */
  cancel_ticket(tk) {
    if (tk == null) {
      return;
    }
    const i = this.queue.gfind(tk);
    if (i >= 0) {
      this.queue.remove_at(i);
    }
    tk.state = TK.CANCELLED;
  }

  /** Seconds until `tk`'s item can be picked up (whole-order dispatch, Sim):
   *  0 on the pass or held by its cook (pass full), the rest of the brew while
   *  a cook has it (start delay + brew). INF while it still waits for a cook:
   *  Sim never sends a waiter to stand at a pass for a queued item - with the
   *  pass full of other orders' items its cook could be stuck holding one of
   *  them, and the waiter who would clear that pass would be the one waiting.
   *  A cooking item always ends on the pass or in its cook's hands (hand_over). */
  ticket_eta(tk) {
    if (tk == null || tk.state === TK.CANCELLED) {
      return INF;
    }
    if (tk.pass_slot >= 0 || tk.state === TK.READY || tk.state === TK.ASSIGNED) {
      return 0.0;
    }
    for (const v of this.slots) {
      const s = v;
      if (s.ticket !== tk) {
        continue;
      }
      switch (s.phase) {
        case P.DELAY:
          return maxf(0.0, s.delay) + maxf(0.05, Game.dish_cook_time(this.id, tk.dish_id));
        case P.RUN:
          return maxf(0.0, s.duration - s.elapsed);
        default:
          return 0.0;
      }
    }
    return INF;
  }

  /** The waiter can lift `tk`'s item now: it is on the pass, or its cook is
   *  holding it because the pass is full. */
  is_pickable(tk) {
    if (tk == null) {
      return false;
    }
    if (tk.pass_slot >= 0 && tk.pass_slot < this.pass_items.size() && this.pass_items[tk.pass_slot] === tk) {
      return true;
    }
    return this._held_slot(tk) != null;
  }

  _held_slot(tk) {
    for (const v of this.slots) {
      const s = v;
      if (s.phase === P.HOLD && s.ticket === tk) {
        return s;
      }
    }
    return null;
  }

  /** A waiter standing at the pass takes `tk`'s item: off its pass slot, or -
   *  when the pass is full - straight from the cook holding it (the item pops
   *  at the pass end first, item_ready fires as for a pass item). Returns the
   *  item node (or null when it is not ready). */
  hand_over(tk) {
    if (tk == null) {
      return null;
    }
    if (tk.pass_slot >= 0) {
      return this.take_from_pass(tk);
    }
    const s = this._held_slot(tk);
    if (s == null) {
      return null;
    }
    s.ticket = null;
    s.phase = P.IDLE;
    if (tk.held) {
      // C2.3: the plate is already on the stool (READY since it landed there,
      // item_ready sent then): the waiter lifts it off; its cook is free.
      this._unhold(tk);
      this._stop_slide(tk);
      this._refresh();
      return tk.item;
    }
    tk.state = TK.READY;
    tk.ready_at = Traveller.now_s();
    if (this._sim != null) {
      tk.item = this._sim.acquire_item(this.id, tk.dish_id);
    }
    if (tk.item != null) {
      tk.item.position = this.pass_point(0);
      tk.item.rotation = new Vector3(0.0, randf() * TAU, 0.0);
      tk.item.scale = Vector3.ONE;
      tk.item.visible = true;
    }
    this.item_ready.emit(this, tk);
    this.service_done.emit(this, tk.traveller);
    this._refresh();
    return tk.item;
  }

  /** A waiter lifts `tk`'s item off the pass: frees its slot (a held cook can
   *  put the next item down) and returns the item node (or null). */
  take_from_pass(tk) {
    if (tk == null) {
      return null;
    }
    const k = tk.pass_slot;
    if (k >= 0 && k < this.pass_items.size() && this.pass_items[k] === tk) {
      this.pass_items[k] = null;
    }
    tk.pass_slot = -1;
    this._stop_slide(tk);
    const item = tk.item;
    this._release_holds();
    return item;
  }

  _free_pass_slot() {
    for (let k = 0; k < this.pass_items.size(); k++) {
      if (this.pass_items[k] == null) {
        return k;
      }
    }
    return -1;
  }

  _refresh() {
    if (this.reveal_pending) {
      return;
    }
    for (const v of this.slots) {
      const s = v;
      if (s.ticket == null && s.phase === P.IDLE && !this.queue.is_empty()) {
        const tk = this.queue.pop_front();
        s.ticket = tk;
        tk.state = TK.COOKING;
        s.phase = P.DELAY;
        s.delay = NEXT_DELAY;
      }
    }
  }

  // ================================================================ cooking
  _start(s) {
    s.phase = P.RUN;
    s.elapsed = 0.0;
    s.duration = maxf(0.05, Game.dish_cook_time(this.id, s.ticket != null ? s.ticket.dish_id : ''));
    if (s.timer == null || !is_instance_valid(s.timer)) {
      s.timer = Fx.make_radial_timer(s.anchor);
    }
    if (s.timer != null) {
      s.timer.auto_finish = false;
      s.timer.start(0.0);
      s.timer.set_progress(0.0);
      s.timer.pause(Game.sim_paused);
    }
    if (s.staff != null) {
      s.staff.serve(true, str(dget(COOK_POSE, this.id, 'serve')));
    }
    const t = s.ticket != null ? s.ticket.traveller : null;
    this._cook_sound(s.ticket != null ? s.ticket.dish_id : '');
    this.ticket_started.emit(this, s.ticket);
    this.service_started.emit(this, t);
  }

  /** churn / egg_crack / handi_bubble / kadai_sizzle when a menu-expansion cook
   *  starts a ticket and the station is on screen (per dish, then per station). */
  _cook_sound(dish_id = '') {
    const key = dish_id !== '' && dhas(COOK_SOUND, dish_id) ? dish_id : this.id;
    if (!dhas(COOK_SOUND, key)) {
      return;
    }
    const cam = Refs.camera;
    if (cam == null || !cam.has_method('is_on_screen')) {
      return;
    }
    if (Boolean(cam.call('is_on_screen', Layout3.station_pos(this.id).add(new Vector3(0.0, 0.8, 0.0)), 40.0))) {
      Sfx.play(str(COOK_SOUND[key]));
    }
  }

  _process(delta) {
    const p = Game.sim_paused;
    if (p !== this._paused) {
      this._paused = p;
      for (const v of this.slots) {
        const s = v;
        if (s.timer != null && is_instance_valid(s.timer)) {
          s.timer.pause(p);
        }
      }
    }
    if (p) {
      return;
    }
    this._animate(delta);
    for (const v of this.slots) {
      const s = v;
      if (s.phase === P.DELAY) {
        s.delay -= delta;
        if (s.delay <= 0.0) {
          this._start(s);
        }
      } else if (s.phase === P.RUN) {
        s.elapsed += delta;
        if (s.timer != null && is_instance_valid(s.timer)) {
          s.timer.set_progress(minf(s.elapsed / s.duration, 1.0));
        }
        if (s.elapsed >= s.duration) {
          this._complete(s);
        }
      }
    }
  }

  /** Friend visits step 3 (docs/visits): a visiting friend's helping tap.
   *  help_ready(): a cook is on a dish with more than HELP_MIN_LEFT s to go.
   *  help_now(): the dish with the longest wait left is done on the next frame
   *  (the normal _complete()). */
  static HELP_MIN_LEFT = HELP_MIN_LEFT;

  _help_slot() {
    let best = null;
    for (const v of this.slots) {
      const s = v;
      if (s.phase === P.RUN && s.ticket != null && s.duration - s.elapsed > HELP_MIN_LEFT) {
        if (best === null || s.duration - s.elapsed > best.duration - best.elapsed) {
          best = s;
        }
      }
    }
    return best;
  }

  help_ready() {
    return this._help_slot() !== null;
  }

  help_now() {
    const s = this._help_slot();
    if (s === null) {
      return false;
    }
    s.elapsed = s.duration;
    return true;
  }

  _complete(s) {
    const tk = s.ticket;
    if (s.timer != null && is_instance_valid(s.timer)) {
      s.timer.finish();
    }
    if (s.staff != null) {
      s.staff.serve(false);
      s.staff.turn_back();
    }
    this.cooked_count += 1;
    if (tk == null || tk.state === TK.CANCELLED) {
      s.ticket = null;
      s.phase = P.IDLE;
      this._refresh();
      return;
    }
    // Price locked when the item is cooked (spec 3.4); per dish (station menus).
    tk.price = Game.dish_price(this.id, tk.dish_id);
    if (!this._try_place(tk)) {
      s.phase = P.HOLD;
      this._hold_on_stool(tk);
      return;
    }
    s.ticket = null;
    s.phase = P.IDLE;
    this._refresh();
  }

  /** Puts the finished item on a free pass slot. false = pass full. A plate
   *  waiting on the stool (C2.3) slides over to the slot: same item, same
   *  ready_at, no second item_ready. */
  _try_place(tk) {
    const k = this._free_pass_slot();
    if (k < 0) {
      return false;
    }
    if (tk.held) {
      this.pass_items[k] = tk;
      tk.pass_slot = k;
      this._unhold(tk);
      if (tk.state !== TK.ASSIGNED) {
        tk.state = TK.READY;
      }
      this._slide(tk, this.pass_point(k), 0.18, 1.0);
      return true;
    }
    this.pass_items[k] = tk;
    tk.pass_slot = k;
    tk.state = TK.READY;
    tk.ready_at = Traveller.now_s();
    if (this._sim != null) {
      tk.item = this._sim.acquire_item(this.id, tk.dish_id);
    }
    if (tk.item != null) {
      tk.item.position = this.pass_point(k);
      tk.item.rotation = new Vector3(0.0, randf() * TAU, 0.0);
      tk.item.scale = Vector3.ONE.mul(0.01);
      tk.item.visible = true;
      const tw = tk.item.create_tween();
      tw.tween_property(tk.item, 'scale', Vector3.ONE, ITEM_POP).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
    }
    this.item_ready.emit(this, tk);
    this.service_done.emit(this, tk.traveller);
    return true;
  }

  /** A pass slot was cleared: cooks holding a finished item put it down now.
   *  Order (W4-FIX-world; slot order let a newer plate take the pass while the
   *  oldest, ringed, stayed on the stool): the stool plates nobody is coming
   *  for yet, oldest first (C2.3: held_tickets is in ready order; only these
   *  get a wait ring); then the stool plates a waiter is already walking to
   *  (he heads for pass slot 0 and lifts a stool plate from there: moving his
   *  plate along the pass would only send him after it); then any holder whose
   *  plate is not on the stool (more holders than stool spots: he finished
   *  after the stool filled). One cook is freed per free pass slot either way. */
  _release_holds() {
    let placed = false;
    const order = [];
    for (const coming of [false, true]) {
      for (const tv of this.held_tickets) {
        const tk = tv;
        if ((tk.waiter != null) !== coming) {
          continue;
        }
        const hs = this._held_slot(tk);
        if (hs != null && !order.has(hs)) {
          order.append(hs);
        }
      }
    }
    for (const v of this.slots) {
      const s0 = v;
      if (s0.phase === P.HOLD && s0.ticket != null && !order.has(s0)) {
        order.append(s0);
      }
    }
    // (order is a list of its own: _unhold and _try_place edit held_tickets)
    for (const v of order) {
      const s = v;
      if (s.phase === P.HOLD && s.ticket != null) {
        if (s.ticket.state === TK.CANCELLED) {
          if (s.ticket.held) {
            this._unhold(s.ticket);
            if (s.ticket.item != null && is_instance_valid(s.ticket.item)) {
              s.ticket.item.visible = false;
            }
          }
          s.ticket = null;
          s.phase = P.IDLE;
          placed = true;
        } else if (this._try_place(s.ticket)) {
          s.ticket = null;
          s.phase = P.IDLE;
          placed = true;
        } else {
          break;
        }
      }
    }
    if (placed) {
      this._refresh();
    }
  }
  // ================================================================ plate stool (C2.3)
  /** The pass is full: the finished item goes at once onto the next free spot
   *  of the plate stool's tray (READY, item_ready once); the cook keeps holding.
   *  More holders than stool spots (never with 3 cooks): the old way (the cook
   *  holds the plate out of sight; hand_over makes it). */
  _hold_on_stool(tk) {
    if (tk == null || tk.held) {
      return;
    }
    const pts = Layout3.stool_points(this.id);
    const n = this.held_tickets.size();
    if (n >= pts.size()) {
      return;
    }
    tk.held = true;
    tk.pass_slot = -1;
    tk.state = TK.READY;
    tk.ready_at = Traveller.now_s();
    if (tk.item == null && this._sim != null) {
      tk.item = this._sim.acquire_item(this.id, tk.dish_id);
    }
    this.held_tickets.append(tk);
    this._show_stool(true);
    if (tk.item != null) {
      tk.item.position = pts[n];
      tk.item.rotation = new Vector3(0.0, randf() * TAU, 0.0);
      tk.item.scale = Vector3.ONE.mul(0.01);
      tk.item.visible = true;
      const tw = tk.item.create_tween();
      tw.tween_property(tk.item, 'scale', Vector3.ONE.mul(this._stool_scale(tk)), ITEM_POP).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
      tw.tween_callback(bindv(this.cb('_slide_done'), tk));
      this._slide_tw.set(tk, tw);
    }
    this._note_held();
    this.item_ready.emit(this, tk);
    this.service_done.emit(this, tk.traveller);
  }

  /** `tk` leaves the stool (to the pass or a waiter's tray): the others close up. */
  _unhold(tk) {
    tk.held = false;
    const i = this.held_tickets.gfind(tk);
    if (i < 0) {
      return;
    }
    this.held_tickets.remove_at(i);
    const pts = Layout3.stool_points(this.id);
    for (let k = 0; k < this.held_tickets.size(); k++) {
      if (k < pts.size()) {
        this._slide(this.held_tickets[k], pts[k], 0.15, this._stool_scale(this.held_tickets[k]));
      }
    }
    if (this.held_tickets.is_empty()) {
      this._show_stool(false);
    }
    this._note_held();
  }

  /** Slides `tk`'s item to `to` (world) over `dur` s; `to_scale` > 0 also
   *  scales it to that size on the way (stool scale <-> full size on the pass). */
  _slide(tk, to, dur, to_scale = -1.0) {
    this._stop_slide(tk);
    if (tk.item == null || !is_instance_valid(tk.item)) {
      return;
    }
    if (tk.item.position.distance_squared_to(to) < 0.000001) {
      if (to_scale > 0.0) {
        tk.item.scale = Vector3.ONE.mul(to_scale);
      }
      return;
    }
    const tw = tk.item.create_tween();
    tw.tween_property(tk.item, 'position', to, dur).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT);
    if (to_scale > 0.0) {
      tw.parallel().tween_property(tk.item, 'scale', Vector3.ONE.mul(to_scale), dur);
    }
    tw.tween_callback(bindv(this.cb('_slide_done'), tk));
    this._slide_tw.set(tk, tw);
  }

  /** C2.3: the size of `tk`'s item on the plate stool. Items stand
   *  Layout3.PLATE_STOOL_GAP (0.17 m) apart, so a plate wider than that is
   *  scaled until neighbours keep 1 cm between them and the outer ones stay on
   *  the tray (R 0.28): roti / bhurji plates (r 0.135) 0.59, katoris (0.10)
   *  0.8, glasses 1.0. Full size again on the pass and on the waiter's tray. */
  _stool_scale(tk) {
    const r = float(dget(Waiter.ITEM_RADIUS, Sim.item_model_for(this.id, tk.dish_id), Waiter.ITEM_RADIUS_DEFAULT));
    return minf(1.0, (Layout3.PLATE_STOOL_GAP - 0.01) / (2.0 * maxf(r, 0.01)));
  }

  _slide_done(tk) {
    this._slide_tw.delete(tk);
  }

  /** A waiter lifts the item: no slide may move it any more. */
  _stop_slide(tk) {
    if (!this._slide_tw.has(tk)) {
      return;
    }
    const tw = this._slide_tw.get(tk);
    if (tw != null && tw.is_valid()) {
      tw.kill();
    }
    this._slide_tw.delete(tk);
  }

  _note_held() {
    const n = this.held_tickets.size();
    this.held_max = maxi(this.held_max, n);
    if (n !== this._held_printed) {
      this._held_printed = n;
      if (OS.is_debug_build()) {
        print(fmt('[station] %s held %d', this.id, n));
      }
    }
  }

  /** The stool appears (pop) with the first held plate and hides when empty. */
  _show_stool(on) {
    if (!on) {
      if (this._stool != null) {
        this._stool.visible = false;
      }
      return;
    }
    if (this._stool == null) {
      this._stool = StationNode._make_stool();
      this._stool.name = 'PlateStool';
      this._stool.position = Layout3.stool_pos(this.id);
      this._stool.set_indexed('rotation:y', PI * 0.25);
      StationNode._no_prop_shadows(this._stool);
      this.add_child(this._stool);
    } else if (this._stool.visible) {
      return;
    }
    this._stool.visible = true;
    this._stool.scale = Vector3.ONE.mul(0.01);
    const tw = this._stool.create_tween();
    tw.tween_property(this._stool, 'scale', Vector3.ONE, ITEM_POP).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
  }

  /** W1-ART1's `plate_stool` (a wooden stool, top y 0.62, with a round steel
   *  tray R 0.28); until it exists a code stool of the same size. */
  static _make_stool() {
    if (ResourceLoader.exists(Models.DIR + 'plate_stool.glb')) {
      return Models.make('plate_stool');
    }
    const root = new Node3D();
    const top = Layout3.PLATE_STOOL_TOP;
    const wood = new StandardMaterial3D();
    wood.albedo_color = new Color(0.55, 0.36, 0.2);
    const steel = new StandardMaterial3D();
    steel.albedo_color = new Color(0.78, 0.8, 0.82);
    steel.metallic = 0.5;
    steel.roughness = 0.4;
    const seat = new MeshInstance3D();
    const sb = new BoxMesh();
    sb.size = new Vector3(0.36, 0.04, 0.36);
    sb.material = wood;
    seat.mesh = sb;
    seat.position = new Vector3(0.0, top - 0.02, 0.0);
    root.add_child(seat);
    for (const v of [new Vector2(-0.14, -0.14), new Vector2(0.14, -0.14), new Vector2(-0.14, 0.14), new Vector2(0.14, 0.14)]) {
      const c = v;
      const leg = new MeshInstance3D();
      const lb = new BoxMesh();
      lb.size = new Vector3(0.04, top - 0.04, 0.04);
      lb.material = wood;
      leg.mesh = lb;
      leg.position = new Vector3(c.x, (top - 0.04) * 0.5, c.y);
      root.add_child(leg);
    }
    const tray = new MeshInstance3D();
    const tc = new CylinderMesh();
    tc.top_radius = 0.28;
    tc.bottom_radius = 0.27;
    tc.height = 0.025;
    tc.radial_segments = 16;
    tc.rings = 1;
    tc.material = steel;
    tray.mesh = tc;
    tray.position = new Vector3(0.0, top + 0.0125, 0.0);
    root.add_child(tray);
    return root;
  }

  // ================================================================ prop animator + steam
  /** Caches the glb's animated parts (menu expansion §13.1 node names) and
   *  builds the steam pool (bhurji, dal). Missing parts are simply skipped. */
  _setup_animator() {
    this._at_rest = false;
    if (this.prop == null) {
      return;
    }
    this._madhani = as_node3d(this.prop.find_child('madhani', true, false));
    if (this._madhani != null) {
      this._madhani_rest = this._madhani.rotation.y;
    }
    this._heap = as_node3d(this.prop.find_child('bhurji', true, false));
    if (this._heap != null) {
      this._heap_rest_rot = this._heap.rotation.y;
      this._heap_rest_scale = this._heap.scale;
    }
    this._lid = as_node3d(this.prop.find_child('handi_lid', true, false));
    if (this._lid != null) {
      this._lid_rest = this._lid.rotation.x;
    }
    this._karchhi = as_node3d(this.prop.find_child('karchhi', true, false));
    if (this._karchhi != null) {
      this._karchhi_rest = this._karchhi.rotation;
    }
    if (!dhas(STEAM_LOCAL, this.id)) {
      return;
    }
    this._steam_at = as_node3d(this.prop.find_child('steam_socket', true, false));
    this._steam_local = STEAM_LOCAL[this.id];
    this._steam_col = new Color(1.0, 0.97, 0.92);
    const quad = new QuadMesh();
    quad.size = new Vector2(1.0, 1.0);
    const tex = FxTex.glow();
    for (let i = 0; i < STEAM_POOL; i++) {
      const mat = new StandardMaterial3D();
      mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED;
      mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA;
      mat.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED;
      mat.billboard_keep_scale = true;
      mat.cull_mode = BaseMaterial3D.CULL_DISABLED;
      mat.albedo_texture = tex;
      mat.albedo_color = new Color(this._steam_col.r, this._steam_col.g, this._steam_col.b, 0.0);
      const mi = new MeshInstance3D();
      mi.name = fmt('Steam%d', i);
      mi.mesh = quad;
      mi.material_override = mat;
      mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
      mi.visible = false;
      this.add_child(mi);
      this._steam.append(mi);
      this._steam_mats.append(mat);
      this._steam_t.append(-1.0);
      this._steam_v.append(Vector3.ZERO);
    }
  }

  _any_running() {
    for (const v of this.slots) {
      const s = v;
      if (s.phase === P.RUN) {
        return true;
      }
    }
    return false;
  }

  /** Per frame (unpaused): parts move while a cook is cooking and ease back to
   *  rest over ANIM_EASE s when idle; steam puffs rise. No allocations. Idle
   *  with the parts already back at rest and no puff in the air, it returns at
   *  once (no transform writes). */
  _animate(delta) {
    const running = this._any_running();
    if (this._madhani == null && this._heap == null && this._lid == null && this._karchhi == null && this._steam.is_empty()) {
      return;
    }
    if (!running && this._at_rest && this._steam_live === 0) {
      return;
    }
    const want = running ? 1.0 : 0.0;
    this._anim_amt = move_toward(this._anim_amt, want, delta / ANIM_EASE);
    if (this._anim_amt > 0.0) {
      this._anim_t += delta;
    } else if (this._anim_t !== 0.0) {
      this._anim_t = 0.0;
    }
    const a = this._anim_amt;
    if (this._madhani != null) {
      this._madhani.set_indexed('rotation:y', this._madhani_rest + a * 2.2 * sin(this._anim_t * TAU * 1.6));
    }
    if (this._heap != null) {
      this._heap.set_indexed('rotation:y', this._heap_rest_rot + a * 0.25 * sin(this._anim_t * TAU * 3.0));
      const sy = 1.0 + a * 0.08 * sin(this._anim_t * TAU * 6.0);
      this._heap.scale = new Vector3(this._heap_rest_scale.x, this._heap_rest_scale.y * sy, this._heap_rest_scale.z);
    }
    if (this._lid != null) {
      this._lid.set_indexed('rotation:x', this._lid_rest - a * 0.06 * maxf(0.0, sin(this._anim_t * TAU * 2.2)));
    }
    if (this._karchhi != null) {
      // Station menus §11.4: the karchhi sweeps +-0.35 rad round the kadai
      // at 1.3 Hz and dips 0.08 rad twice per sweep.
      this._karchhi.set_indexed('rotation:y', this._karchhi_rest.y + a * 0.35 * sin(this._anim_t * TAU * 1.3));
      this._karchhi.set_indexed('rotation:x', this._karchhi_rest.x - a * 0.08 * maxf(0.0, sin(this._anim_t * TAU * 2.6)));
    }
    this._at_rest = a <= 0.0;
    if (this._steam.is_empty()) {
      return;
    }
    if (running && !this.reveal_pending) {
      this._steam_next -= delta;
      if (this._steam_next <= 0.0) {
        this._steam_next = STEAM_EVERY;
        this._emit_steam();
      }
    } else {
      this._steam_next = 0.0;
    }
    for (let i = 0; i < this._steam.size(); i++) {
      let age = this._steam_t[i];
      if (age < 0.0) {
        continue;
      }
      age += delta;
      const mi = this._steam[i];
      if (age >= STEAM_LIFE) {
        this._steam_t[i] = -1.0;
        this._steam_live -= 1;
        mi.visible = false;
        continue;
      }
      this._steam_t[i] = age;
      const u = age / STEAM_LIFE;
      const vel = this._steam_v[i];
      mi.position = mi.position.add(vel.mul(delta));
      const sz = lerpf(STEAM_SIZE0, STEAM_SIZE1, 1.0 - (1.0 - u) * (1.0 - u));
      mi.scale = new Vector3(sz, sz, sz);
      const mat = this._steam_mats[i];
      mat.albedo_color = new Color(this._steam_col.r, this._steam_col.g, this._steam_col.b, STEAM_ALPHA * (1.0 - u));
    }
  }

  // ================================================================ unlock props (station menus §7.4)
  _on_menu_unlocked(station_id, _dish_id) {
    if (station_id === this.id) {
      this._sync_unlock_props(true);
    }
  }

  /** One prop per unlocked dish 2-4 (Game.dish_prop, Layout3.unlock_prop_point):
   *  instant when `live` is false (setup / load), else a 0.01 -> 1 TRANS_BACK pop
   *  PROP_POP_DELAY s after the unlock (the NEW ON THE MENU pop lands first)
   *  with sparkles at its screen point. Visual only: no tap area, no obstacle. */
  _sync_unlock_props(live) {
    const n = Game.dishes_unlocked(this.id);
    for (let k = this._props.size(), end = maxi(0, n - 1); k < end; k++) {
      let model = Game.dish_prop(this.id, k + 1);
      if (model === '') {
        model = fmt('prop_%s_%d', this.id, k + 2);
      }
      const p = Models.make(model, PROP_SCALE, Layout3.station_fallback_color(this.id).lerp(Game.station_color(this.id), 0.5));
      p.name = fmt('UnlockProp%d', k);
      p.position = Layout3.unlock_prop_point(this.id, k);
      p.set_indexed('rotation:y', Layout3.unlock_prop_yaw(this.id));
      StationNode._no_prop_shadows(p);
      this.add_child(p);
      this._props.append(p);
      if (live) {
        p.scale = Vector3.ONE.mul(0.01);
        const tw = p.create_tween();
        tw.tween_interval(PROP_POP_DELAY);
        tw.tween_callback(bindv(this.cb('_prop_sparkles'), p));
        tw.tween_property(p, 'scale', Vector3.ONE, PROP_POP).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
      }
    }
  }

  /** Unlock props standing on the station (debug / --stats). */
  unlock_prop_count() {
    return this._props.size();
  }

  _prop_sparkles(p) {
    if (p == null || !is_instance_valid(p) || !p.is_inside_tree()) {
      return;
    }
    const sp = Fx.screen_point(p.global_position.add(new Vector3(0.0, 0.12, 0.0)));
    if (sp.is_finite()) {
      Fx.sparkles(sp, 6, 40.0);
    }
  }

  static _no_prop_shadows(n) {
    if (n instanceof GeometryInstance3D) {
      n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    }
    for (const c of n.get_children()) {
      StationNode._no_prop_shadows(c);
    }
  }

  _steam_origin() {
    if (this._steam_at != null && is_instance_valid(this._steam_at) && this._steam_at.is_inside_tree()) {
      return this._steam_at.global_position;
    }
    if (this.prop != null && this.prop.is_inside_tree()) {
      return this.prop.global_transform.xform(this._steam_local);
    }
    return Layout3.station_pos(this.id).add(this._steam_local);
  }

  _emit_steam() {
    const i = this._steam_i;
    this._steam_i = (this._steam_i + 1) % this._steam.size();
    const mi = this._steam[i];
    const o = this._steam_origin();
    mi.position = o.add(new Vector3(randf_range(-0.05, 0.05), 0.0, randf_range(-0.05, 0.05)));
    mi.scale = Vector3.ONE.mul(STEAM_SIZE0);
    mi.visible = true;
    this._steam_v[i] = new Vector3(randf_range(-0.05, 0.05), 0.35, randf_range(-0.05, 0.05));
    if (float(this._steam_t[i]) < 0.0) {
      this._steam_live += 1;
    }
    this._steam_t[i] = 0.0;
    const mat = this._steam_mats[i];
    mat.albedo_color = new Color(this._steam_col.r, this._steam_col.g, this._steam_col.b, STEAM_ALPHA);
  }
}
