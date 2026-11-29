// Port of scripts/v3/world/traveller.gd @ 4d42830 + friend visits step 1 (uncommitted, 29 Nov 2026) (Godot 4.7.2). Keep in step.
import {
  Node3D, Vector2, Vector3, Color, Sprite3D, SpriteBase3D, BaseMaterial3D, GeometryInstance3D, Label3D, Tween,
  Image, ImageTexture, Rect2i, randf, randf_range, randi, sin, absf, clampf, maxi, mini, maxf, minf, int, str,
  dhas, TAU,
} from '../../../gd/index.js';
import { Game, Refs } from '../../autoload.js';
import { CharacterRig } from './character_rig.js';
import { Layout3 } from './layout3.js';
import { DishArt } from './dish_art.js';
import { StationNode } from './station_node.js';

/**
 * One highway traveller in the seated dhaba (user change 2026-10-19):
 * climbs down from a lorry / bus / car in the TRUCK PARKING lot, walks over
 * the zebra crossing (every vehicle gives way; he waits at the kerb while a
 * vehicle too close to stop comes, and at the edge of a lorry reversing in /
 * pulling out: Traffic.ped_must_wait), in through the gate, to the nearest
 * free SEAT (Sim picks it; with no seat free
 * he waits in the short door line and gives up after Game.seat_give_up_time()),
 * scoots onto the charpai, shows an order bubble (one icon per pending item,
 * no patience ring), waits while the cooks brew and a waiter carries his
 * whole order over in one trip, eats Game.eat_time() s (munch), stands,
 * joins the shortest galla line, pays the sum of the prices locked when each
 * item was cooked, and walks back to his vehicle.
 *
 * 5 Nov: after eating he may LINGER (still EATING: seated idles for
 * Sim.linger_time() s when Sim.linger_ok() as he finishes; the Sim stands
 * him up early when someone waits at the door), so a quiet dhaba looks
 * lived in.
 * FSM: ARRIVING -> (DOOR_WAIT ->) TO_SEAT -> SITTING -> SEATED -> EATING ->
 *      STANDING -> TO_GALLA -> GALLA_QUEUE -> PAYING -> LEAVING -> GONE
 *      (DOOR_WAIT -> GIVING_UP -> GONE when no seat frees up).
 * Bus riders (bus_rider, "Buses drop & go" 2026-10-20) step off a bus at the
 * BUS STOP instead of climbing down from a parked vehicle; when they leave
 * they walk back over the crossing and LEAVING / GIVING_UP -> BUS_WAIT (a
 * place in Sim.bus_line under the shelter: idle, glancing up the road for
 * the bus, shifting on their toes) -> BOARDING (one step to the bus door,
 * climb in) -> GONE.
 * Gallas own their lines and move him with queue_to() / goto_service(); Sim
 * decides seats and routes. Walk: constant 1.8 x height per second, no
 * easing, snap turns. Game.sim_paused freezes walking, sitting, eating and
 * every delay.
 */

const S = Object.freeze({
  ARRIVING: 0, DOOR_WAIT: 1, TO_SEAT: 2, SITTING: 3, SEATED: 4, EATING: 5, STANDING: 6, TO_GALLA: 7,
  GALLA_QUEUE: 8, PAYING: 9, LEAVING: 10, GIVING_UP: 11, GONE: 12, BUS_WAIT: 13, BOARDING: 14,
});
/** What reaching the end of the current path means. */
const A = Object.freeze({ NONE: 0, ENTER: 1, QUEUE: 2, SPOT: 3, HOME: 4, SEAT: 5, DOOR_SLOT: 6, BUS_SLOT: 7 });
/** Timed actions (frozen while the sim is paused). */
const ACT = Object.freeze({ NONE: 0, HOP: 1, SIT: 2, STAND: 3, EAT: 4, SAD: 5, LINGER: 6 });

const WALK_HEIGHTS_PER_S = 1.8;
// On the carriageway (the zebra crossing) people step out briskly: this x
// their walking speed (2026-10-22 r2: they hold the traffic less long -
// road_speed(); Traffic times its crossing decisions with it).
const ROAD_HURRY = 1.25;
// ... and this x inside a lorry's manoeuvre area that is on (claimed /
// under way: Traffic.in_area_on) - he hurries out of its way.
const AREA_HURRY = 1.3;
const POP_TIME = 0.25;
const MAX_STEPS_PER_FRAME = 16;
const SIT_TIME = 0.35;
const STAND_TIME = 0.3;
const HOP_Y = 0.5;                // cab floor height riders climb down from
const HOP_TIME = 0.24;
const SAD_TIME = 0.75;
// Order bubble: centre this far above the (seated) head top; texel size.
const BUBBLE_Y = 0.3;
const BUBBLE_PX = 0.0042;
const BUBBLE_POP = 0.2;
// Order bubble art (texels): the one-item bubble, and how much wider it gets
// per further item of the order (icon pitch; even, so the tail stays on a
// whole texel).
const BUBBLE_W = 96;
const BUBBLE_H = 108;
const BUBBLE_PITCH = 52;
const BUBBLE_RAD = 20.0;
const BUBBLE_INK = new Color(0.22, 0.14, 0.1, 1.0);
const BUBBLE_PAPER = new Color(1.0, 0.98, 0.93, 1.0);
// Char spots on the roti icon (one-item art texels).
// Bus-stop fidgets: one every FIDGET_GAP s (random), each FIDGET_TIME long.
const FIDGET_GAP = new Vector2(1.6, 4.2);
const FIDGET_TIME = 1.0;
const FIDGET_BOUNCE = 0.05;       // m: impatient bounce on the toes
// Glance across the road toward the dhaba (the default look is up the road).
const FIDGET_GLANCE = new Vector3(-0.55, 0.0, -1.0);
// Core-and-feel C6.6: seated idles while he waits for his food (nothing on
// the table yet): every SEATED_IDLE_GAP s (random) one of SEATED_IDLES for
// SEATED_IDLE_TIME s, drawn with the global randf() (never Sim.rng, so the
// tutorial's pacing draws do not move). Never while eating.
const SEATED_IDLES = ['sip', 'phone', 'doze', 'look'];
const SEATED_IDLE_GAP = new Vector2(4.0, 9.0);
const SEATED_IDLE_TIME = new Vector2(1.5, 3.0);

export class Traveller extends Node3D {
  static S = S;
  static A = A;
  static ACT = ACT;
  static WALK_HEIGHTS_PER_S = WALK_HEIGHTS_PER_S;
  static ROAD_HURRY = ROAD_HURRY;
  static AREA_HURRY = AREA_HURRY;
  static POP_TIME = POP_TIME;
  static MAX_STEPS_PER_FRAME = MAX_STEPS_PER_FRAME;
  static SIT_TIME = SIT_TIME;
  static STAND_TIME = STAND_TIME;
  static HOP_Y = HOP_Y;
  static HOP_TIME = HOP_TIME;
  static SAD_TIME = SAD_TIME;
  static BUBBLE_Y = BUBBLE_Y;
  static BUBBLE_PX = BUBBLE_PX;
  static BUBBLE_POP = BUBBLE_POP;
  static BUBBLE_W = BUBBLE_W;
  static BUBBLE_H = BUBBLE_H;
  static BUBBLE_PITCH = BUBBLE_PITCH;
  static BUBBLE_RAD = BUBBLE_RAD;
  static BUBBLE_INK = BUBBLE_INK;
  static BUBBLE_PAPER = BUBBLE_PAPER;
  static FIDGET_GAP = FIDGET_GAP;
  static FIDGET_TIME = FIDGET_TIME;
  static FIDGET_BOUNCE = FIDGET_BOUNCE;
  static FIDGET_GLANCE = FIDGET_GLANCE;
  static SEATED_IDLES = SEATED_IDLES;
  static SEATED_IDLE_GAP = SEATED_IDLE_GAP;
  static SEATED_IDLE_TIME = SEATED_IDLE_TIME;

  state = S.ARRIVING;
  rig = null;
  model_id = '';
  height = 1.0;
  speed = 1.8;
  /** Sum of the prices locked when each of his items was cooked (paid at the
   *  galla, before VIP). */
  basket_total = 0.0;
  /** Seat index (Layout3.SEATS) reserved / sat on, -1 = none. */
  seat = -1;
  /** True while he sits on the charpai (Director reads it). */
  seated = false;
  /** His order: StationNode.Ticket per item, in route order. */
  tickets = [];
  /** Items not on his table yet. */
  pending = 0;
  /** Ticks clock when he sat down (AVG FOOD WAIT). */
  sat_at = -1.0;
  /** Seconds spent waiting in the door line. */
  door_wait_t = 0.0;
  galla = null;
  /** (compat) never set in the seated flow. */
  station = null;
  /** Station of the last item served to him. */
  last_station = null;
  scripted = false;
  group_id = -1;
  /** Parked vehicle this traveller came on (Traffic slot + visit id), -1 = none. */
  home_slot = -1;
  home_visit = -1;
  /** Seconds (ticks clock) when this traveller first stood in a galla line. */
  joined_at = -1.0;
  /** Came by bus: waits at the BUS STOP to leave (home_visit = the bus he boards). */
  bus_rider = false;
  /** Sim.sim_clock when he joined the bus-stop line. */
  bus_wait_since = 0.0;
  /** Bus riders: visit id of the bus that dropped him (it does not pull away
   *  while he is crossing in front of it), -1 = none. */
  drop_visit = -1;
  /** Standing still for the traffic: at a kerb of the zebra crossing while it
   *  is closed (never on the road: once on it he walks on across), or at the
   *  edge of a manoeuvring vehicle's area (Traffic.ped_must_wait). */
  kerb_wait = false;
  /** Seconds he has been standing so (vehicles stop for someone who has waited
   *  at a kerb long enough: Traffic.XING_PED_PATIENCE). */
  kerb_wait_t = 0.0;
  /** Core-and-feel (wave 2 fills these): a fan's dish (C3.5: Sim gives him that
   *  dish when he sits), a baraat guest (C6.4: his bill counts for the event),
   *  and the station he is a fan of ("" = none). */
  pref_dish = '';
  event_guest = false;
  fan_of = '';
  /** Friend visits (docs/visits): a guest a friend's visit sent. He sits, eats
   *  and pays like anyone; the Sim reports his payment (the host's tip). */
  friend_guest = false;
  _friend_tag = null;

  _sim = null;
  _path = [];
  _via = [];
  _after = [];
  _path_i = 0;
  _moving = false;
  _frozen = false;
  _arrival = A.NONE;
  _end_look = Vector3.ZERO;
  _delay = 0.0;
  _started = true;
  _hop_on_start = false;
  _act = ACT.NONE;
  _act_t = 0.0;
  _act_from = Vector3.ZERO;
  _act_to = Vector3.ZERO;
  _eat_left = 0.0;
  /** 5 Nov: seconds left to linger after eating (ACT.LINGER). */
  _linger_left = 0.0;
  _bubble = null;
  /** Order key the bubble shows (bubble_texture), "" = none / hiding. */
  _bubble_key = '';
  _bubble_tw = null;
  _bubble_t = 0.0;
  _bubble_base_y = 1.4;
  _fidget_in = 2.0;
  _fidget_t = -1.0;
  _fidget_kind = 0;
  /** Seated idles (C6.6): s to the next one (< 0 = not armed yet) and s left of
   *  the current one (0 = none). */
  _idle_in = -1.0;
  _idle_left = 0.0;

  static _bubble_tex = {};

  constructor() {
    super();
    this.add_signals('reached_station',   // (t, st) (kept for compatibility; unused)
      'served',                           // (t, st) An item reached his table (station = where it was cooked).
      'reached_galla',                    // (t, g)
      'paid',                             // (t, g, amount)
      'left',                             // (t)
      'sat_down',                         // (t, seat)
      'gave_up');                         // (t)
  }

  setup(p_sim, p_model_id, at) {
    this._sim = p_sim;
    this.model_id = p_model_id;
    this.position = at;
    this.rig = new CharacterRig();
    this.rig.name = 'Rig';
    this.add_child(this.rig);
    this.rig.setup(p_model_id);
    this.rig.set_sit_height(Layout3.SEAT_TOP_Y);
    this.height = this.rig.height;
    this.speed = WALK_HEIGHTS_PER_S * this.height;
    this.rig.stride_speed = this.speed;
    this._bubble_t = randf() * 3.0;
  }

  static now_s() {
    return Refs.clock;
  }

  // ================================================================ queries
  /** Friend visits: marks this traveller as a friend guest, with a small gold
   *  "FRIEND" tag over the head (a first look; the final marker is an open
   *  art choice in docs/visits/design.md). */
  mark_friend(font = null) {
    this.friend_guest = true;
    if (this._friend_tag != null) {
      return;
    }
    const l = new Label3D();
    l.name = 'FriendTag';
    l.text = 'FRIEND';
    if (font != null) {
      l.font = font;
    }
    l.font_size = 40;
    l.pixel_size = 0.0045;
    l.modulate = new Color(1.0, 0.82, 0.25);
    l.outline_modulate = new Color(0.32, 0.12, 0.05);
    l.outline_size = 10;
    l.billboard = BaseMaterial3D.BILLBOARD_ENABLED;
    l.no_depth_test = true;
    l.render_priority = 5;
    const top = this.rig != null && this.rig.visual_height > 0.0 ? this.rig.visual_height : this.height;
    l.position = new Vector3(0.0, top + 0.14, 0.0);
    this.add_child(l);
    this._friend_tag = l;
  }

  /** Inside the dhaba (store or courtyard), on the way to or at a seat or galla. */
  is_inside() {
    return this.state >= S.DOOR_WAIT && this.state <= S.PAYING;
  }

  is_seated() {
    return this.seated;
  }

  is_waiting_for_seat() {
    return this.state === S.DOOR_WAIT;
  }

  is_walking() {
    return this._moving;
  }

  /** Burst / floating-number spawn point (spec J1: ~0.6 x height above the floor). */
  chest_position() {
    return this.global_position.add(new Vector3(0.0, 0.6 * this.height, 0.0));
  }

  /** Camera FOLLOW anchor. */
  head_position() {
    return this.global_position.add(new Vector3(0.0, this.height, 0.0));
  }

  /** Walking speed on the carriageway (ROAD_HURRY). */
  road_speed() {
    return this.speed * ROAD_HURRY;
  }

  walk_direction() {
    if (!this._moving || this._path_i >= this._path.size()) return Vector3.ZERO;
    const d = this._path[this._path_i].sub(this.position);
    d.y = 0.0;
    return d.length_squared() > 0.000001 ? d.normalized() : Vector3.ZERO;
  }

  // ================================================================ movement API
  /** Walks the outside route (ending just inside the gate), then asks Sim for a
   *  seat. `delay` > 0 keeps him hidden that long (riders step off one by one);
   *  `hop` drops him from the cab floor first. */
  walk_in(points, delay = 0.0, hop = false) {
    this.state = S.ARRIVING;
    this._arrival = A.ENTER;
    this._end_look = Vector3.ZERO;
    this._hop_on_start = hop;
    this._set_path(points);
    if (delay > 0.0) {
      this._delay = delay;
      this._started = false;
      this.visible = false;
    } else {
      this._started = true;
      this._begin_walk_in();
    }
  }

  _begin_walk_in() {
    this.visible = true;
    this.pop_in();
    if (this._hop_on_start && this.rig !== null) {
      this._hop_on_start = false;
      this.rig.set_indexed('position:y', HOP_Y);
      this._act = ACT.HOP;
      this._act_t = 0.0;
      return;
    }
    this._start_or_arrive();
  }

  /** Generic walk along `points`; `arrival` is one of A. */
  walk_path(points, arrival = A.NONE) {
    this._arrival = arrival;
    this._end_look = Vector3.ZERO;
    this._via.resize(0);
    this._set_path(points);
    this._start_or_arrive();
  }

  /** Waypoints to walk before the next queue_to()/goto_service() target. */
  set_via(points) {
    this._via.resize(0);
    for (const v of points) {
      const p = v.copy();
      this._via.append(p);
    }
  }

  /** Sim reserved `seat_i`: walk `points` (ending at the seat's approach point),
   *  then scoot onto the charpai. */
  go_to_seat(seat_i, points) {
    this.seat = seat_i;
    this.state = S.TO_SEAT;
    this.door_wait_t = 0.0;
    this.walk_path(points, A.SEAT);
  }

  /** Stand in the door line at `pos` facing `look` (also used to shuffle up). */
  wait_at_door(pos, look) {
    if (this.state !== S.DOOR_WAIT) {
      this.state = S.DOOR_WAIT;
      this.door_wait_t = 0.0;
    }
    this._arrival = A.DOOR_SLOT;
    this._end_look = look.copy();
    this._via.resize(0);
    this._retarget(pos);
  }

  begin_galla(g, via) {
    this.galla = g;
    this.station = null;
    this.state = S.TO_GALLA;
    this.joined_at = -1.0;
    this.set_via(via);
  }

  /** Called by the line owner: stand at `pos` (a place in line) facing `look`. */
  queue_to(pos, look) {
    this._arrival = A.QUEUE;
    this._end_look = look.copy();
    this._retarget(pos);
  }

  /** Called by the line owner: walk to the pay spot. */
  goto_service(pos, look) {
    this._arrival = A.SPOT;
    this._end_look = look.copy();
    this._retarget(pos);
  }

  /** Teleport (tutorial injection): stand at `pos` facing `look`, no walking. */
  place_at(pos, look) {
    this.position = pos;
    this._moving = false;
    this._frozen = false;
    this._path.resize(0);
    this._via.resize(0);
    this._arrival = A.NONE;
    this._started = true;
    this._act = ACT.NONE;
    this.visible = true;
    if (this.rig !== null) {
      this.rig.walk(false);
      this.rig.set_indexed('position:y', 0.0);
      if (look.x * look.x + look.z * look.z > 0.000001) this.rig.set_yaw(Layout3.yaw_of(look));
    }
  }

  // ================================================================ seated flow
  _begin_sit() {
    this.state = S.SITTING;
    this._act = ACT.SIT;
    this._act_t = 0.0;
    this._act_from = this.position;
    this._act_to = Layout3.seat_pos(this.seat);
    if (this.rig !== null) {
      this.rig.walk(false);
      this.rig.face(Layout3.seat_facing(this.seat));
      this.rig.play('sit');
    }
  }

  _on_sat() {
    this.position = this._act_to;
    this.state = S.SEATED;
    this.seated = true;
    this.sat_at = Traveller.now_s();
    this.sat_down.emit(this, this.seat);
    if (this._sim !== null) this._sim.on_traveller_seated(this);
  }

  /** Shows the order bubble with his whole order: one icon per item not on his
   *  table yet, side by side in ticket order (hides it when everything is on
   *  the table; the waiter lands the whole order in one frame). */
  show_order() {
    const key = this._pending_key();
    if (key === '') {
      this._hide_bubble();
      return;
    }
    if (this._bubble === null) {
      this._bubble = new Sprite3D();
      this._bubble.name = 'OrderBubble';
      this._bubble.billboard = BaseMaterial3D.BILLBOARD_ENABLED;
      this._bubble.no_depth_test = true;
      this._bubble.shaded = false;
      this._bubble.double_sided = true;
      this._bubble.render_priority = 6;
      this._bubble.pixel_size = BUBBLE_PX;
      this._bubble.alpha_cut = SpriteBase3D.ALPHA_CUT_DISABLED;
      this._bubble.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS;
      this._bubble.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
      this.add_child(this._bubble);
    }
    const lift = this.rig !== null ? this.rig.sit_lift : 0.0;
    const top = this.rig !== null && this.rig.visual_height > 0.0 ? this.rig.visual_height : this.height;
    this._bubble_base_y = top + lift + BUBBLE_Y;
    this._bubble.position = new Vector3(0.0, this._bubble_base_y, 0.0);
    if (key !== this._bubble_key || !this._bubble.visible) {
      this._bubble_key = key;
      this._bubble.texture = Traveller.bubble_texture(key);
      this._bubble.visible = true;
      this._bubble.scale = Vector3.ONE.mul(0.01);
      this._kill_bubble_tween();
      this._bubble_tw = this._bubble.create_tween();
      this._bubble_tw.tween_property(this._bubble, 'scale', Vector3.ONE, BUBBLE_POP).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
    }
  }

  /** Pops the bubble away (once: a call while it is already shrinking is a no-op). */
  _hide_bubble() {
    if (this._bubble === null || !this._bubble.visible || this._bubble_key === '') return;
    const b = this._bubble;
    this._kill_bubble_tween();
    this._bubble_tw = b.create_tween();
    this._bubble_tw.tween_property(b, 'scale', Vector3.ONE.mul(0.01), 0.12).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_IN);
    this._bubble_tw.tween_callback(b.cb('hide'));
    this._bubble_key = '';
  }

  _kill_bubble_tween() {
    if (this._bubble_tw !== null && this._bubble_tw.is_valid()) this._bubble_tw.kill();
    this._bubble_tw = null;
  }

  /** Full dish ids of the items not on his table yet, in ticket (route) order,
   *  joined by "+" ("chai.chai", "chai.coffee+tandoor.naan"; station menus);
   *  "" = none. */
  _pending_key() {
    let key = '';
    for (const v of this.tickets) {
      const tk = v;
      if (tk.state !== StationNode.TK.SERVED && tk.state !== StationNode.TK.CANCELLED) {
        const did = tk.dish_id !== '' ? tk.dish_id : tk.station_id + '.' + tk.station_id;
        key = key === '' ? did : key + '+' + did;
      }
    }
    return key;
  }

  /** The order key his bubble shows right now ("" while hidden). */
  bubble_key() {
    return this._bubble_key;
  }

  /** The waiter put `tk`'s item on his table. */
  on_item_served(tk) {
    this.pending = maxi(0, this.pending - 1);
    this.last_station = tk.station;
    this.served.emit(this, tk.station);
    if (this.rig !== null && this.seated) this.rig.play('eat');
    this.show_order();
    if (this.pending <= 0 && this.state === S.SEATED) {
      this.state = S.EATING;
      this._eat_left = Game.eat_time();
      this._act = ACT.EAT;
      this._act_t = 0.0;
    }
  }

  _stand_up() {
    this.state = S.STANDING;
    this.seated = false;
    this._hide_bubble();
    this._act = ACT.STAND;
    this._act_t = 0.0;
    this._act_from = this.position;
    this._act_to = this.seat >= 0 ? Layout3.seat_approach(this.seat) : this.position;
    if (this.rig !== null) this.rig.play('idle');
  }

  _on_stood() {
    this.position = this._act_to;
    if (this._sim !== null) this._sim.on_traveller_done_eating(this);
    else this.leave_now([]);
  }

  // ================================================================ galla / leaving
  /** Bill paid (Game already credited it): walk out and back to the vehicle. */
  on_paid(g, amount) {
    this.state = S.LEAVING;
    this.galla = null;
    if (this.rig !== null) this.rig.play('idle');
    this.paid.emit(this, g, amount);
    const pts = Layout3.exit_path(g.pay_spot);
    pts.append_array(this._home_tail());
    this.walk_path(pts, A.HOME);
  }

  /** Leaves without paying (no galla, or Sim gave up on him) along `points`
   *  (empty = out of the gate and back to the vehicle). */
  leave_now(points) {
    this.state = S.LEAVING;
    this.seated = false;
    this.station = null;
    this.galla = null;
    this._act = ACT.NONE;
    this._hide_bubble();
    let pts = points.duplicate();
    if (pts.is_empty()) {
      pts = Layout3.give_up_path(this.position);
      pts.append_array(this._home_tail());
    }
    this.walk_path(pts, A.HOME);
  }

  /** No seat freed up in time: grey "No seat!" pop (Sim), a sad turn toward the
   *  street, then out along `points` (ending at the vehicle). */
  give_up(points) {
    this.state = S.GIVING_UP;
    this.seat = -1;
    this._moving = false;
    this._arrival = A.NONE;
    this._via.resize(0);
    this._after.resize(0);
    for (const v of points) {
      const p = v.copy();
      this._after.append(p);
    }
    if (this.rig !== null) {
      this.rig.walk(false);
      this.rig.face(new Vector3(0.3, 0.0, 1.0));
      this.rig.play('sad');
    }
    this._act = ACT.SAD;
    this._act_t = 0.0;
    this.gave_up.emit(this);
  }

  // ================================================================ bus stop
  /** Sim: stand at `pos` in the bus-stop line facing `look` (also used to step
   *  up when the line moves or a bus opens its door). */
  wait_for_bus(pos, look) {
    if (this.state !== S.BUS_WAIT) {
      this.state = S.BUS_WAIT;
      this.seated = false;
      this._act = ACT.NONE;
      this._fidget_in = randf_range(FIDGET_GAP.x * 0.5, FIDGET_GAP.y);
      if (this.rig !== null) this.rig.play('idle');
    }
    this._end_fidget();
    this._arrival = A.BUS_SLOT;
    this._end_look = look.copy();
    this._via.resize(0);
    this._retarget(pos);
  }

  /** Sim: his turn - one step to the bus door and climb aboard. */
  board_bus(door) {
    this.state = S.BOARDING;
    this._end_fidget();
    const pts = [];
    pts.append(door);
    this.walk_path(pts, A.HOME);
  }

  _end_fidget() {
    if (this._fidget_t < 0.0) return;
    this._fidget_t = -1.0;
    if (this.rig !== null) {
      this.rig.set_indexed('position:y', 0.0);
      if ((this._end_look.x * this._end_look.x + this._end_look.z * this._end_look.z) > 0.000001) {
        if (this._fidget_kind === 0) this.rig.face(this._end_look);
        else if (this._fidget_kind === 2) this.rig.set_yaw(Layout3.yaw_of(this._end_look));   // also cancels a pending turn-back
      }
    }
  }

  /** Idle at the bus stop: now and then glance across the road, bounce on the
   *  toes or turn to look about (CharacterRig "turn90"). */
  _tick_fidget(delta) {
    if (this.rig === null) return;
    if (this._fidget_t >= 0.0) {
      this._fidget_t += delta;
      if (this._fidget_kind === 1) this.rig.set_indexed('position:y', absf(sin(this._fidget_t * TAU * 2.2)) * FIDGET_BOUNCE);
      if (this._fidget_t >= FIDGET_TIME) this._end_fidget();
      return;
    }
    this._fidget_in -= delta;
    if (this._fidget_in > 0.0) return;
    this._fidget_in = randf_range(FIDGET_GAP.x, FIDGET_GAP.y);
    this._fidget_kind = randi() % 3;
    this._fidget_t = 0.0;
    switch (this._fidget_kind) {
      case 0:
        this.rig.face(FIDGET_GLANCE);
        break;
      case 2:
        this.rig.play('turn90');
        break;
      default:
        break;
    }
  }

  /** Seated and waiting for food (the rig still in "sit": nothing served yet):
   *  now and then sip from the steel tumbler, check the phone, doze or look
   *  about (CharacterRig poses), then sit still again. An item landing on his
   *  table switches the rig to "eat", which ends any idle at once. */
  _tick_seated_idle(delta) {
    if (this.rig === null) return;
    const pose = this.rig.get_pose();
    if (this._idle_left > 0.0) {
      if (!SEATED_IDLES.has(pose)) {
        this._idle_left = 0.0;
        return;
      }
      this._idle_left -= delta;
      if (this._idle_left <= 0.0) {
        this._idle_left = 0.0;
        this.rig.play('sit');
        this._idle_in = randf_range(SEATED_IDLE_GAP.x, SEATED_IDLE_GAP.y);
      }
      return;
    }
    if (pose !== 'sit') return;
    if (this._idle_in < 0.0) {
      this._idle_in = randf_range(SEATED_IDLE_GAP.x, SEATED_IDLE_GAP.y);
      return;
    }
    this._idle_in -= delta;
    if (this._idle_in > 0.0) return;
    this._idle_left = randf_range(SEATED_IDLE_TIME.x, SEATED_IDLE_TIME.y);
    this.rig.play(str(SEATED_IDLES[randi() % SEATED_IDLES.size()]));
  }

  /** 5 Nov: lingering after eating (ACT.LINGER). */
  is_lingering() {
    return this._act === ACT.LINGER;
  }

  linger_left() {
    return this._act === ACT.LINGER ? this._linger_left : 0.0;
  }

  /** The Sim wants his seat (a door line): he stands up next frame. */
  stop_lingering() {
    if (this._act === ACT.LINGER) this._linger_left = 0.0;
  }

  /** The seated idle he is playing ("" = none; debug / tests). */
  seated_idle() {
    if (this._idle_left > 0.0 && this.rig !== null && SEATED_IDLES.has(this.rig.get_pose())) return this.rig.get_pose();
    return '';
  }

  set_paying_state() {
    this.state = S.PAYING;
    if (this.joined_at < 0.0) this.joined_at = Traveller.now_s();
    if (this.rig !== null) this.rig.play('pay');
  }

  set_line_state() {
    this.state = S.GALLA_QUEUE;
    if (this.joined_at < 0.0) this.joined_at = Traveller.now_s();
  }

  // ================================================================ internals
  _home_tail() {
    if (this._sim !== null) return this._sim.home_tail(this);
    const out = [];
    out.append(Layout3.SPAWN);
    return out;
  }

  pop_in() {
    this.scale = Vector3.ONE.mul(0.01);
    const tw = this.create_tween();
    tw.tween_property(this, 'scale', Vector3.ONE, POP_TIME).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
  }

  _set_path(points) {
    this._path.resize(0);
    for (const v of points) {
      const p = v.copy();
      this._path.append(p);
    }
    this._path_i = 0;
  }

  _start_or_arrive() {
    if (this._path.is_empty()) {
      this._moving = false;
      if (this.rig !== null) this.rig.walk(false);
      this._arrive();
      return;
    }
    this._path_i = 0;
    this._moving = true;
    if (this.rig !== null) this.rig.walk(!Game.sim_paused && !this.kerb_wait);
    this._frozen = Game.sim_paused;
    this._face_segment();
  }

  _retarget(pos) {
    if (!this._via.is_empty()) {
      this._path.resize(0);
      this._path.append_array(this._via);
      this._path.append(pos.copy());
      this._via.resize(0);
      this._start_or_arrive();
      return;
    }
    if (this._moving && !this._path.is_empty()) {
      const last = this._path.size() - 1;
      this._path[last] = pos.copy();
      if (this._path_i === last) this._face_segment();
      return;
    }
    const to = pos.sub(this.position);
    to.y = 0.0;
    if (to.length_squared() < 0.0004) {
      this.position = pos;
      this._arrive();
      return;
    }
    this._path.resize(0);
    this._path.append(pos.copy());
    this._start_or_arrive();
  }

  _face_segment() {
    if (this.rig === null || this._path_i >= this._path.size()) return;
    const to = this._path[this._path_i].sub(this.position);
    if (to.x * to.x + to.z * to.z > 0.0025) this.rig.face(to);
  }

  _process(delta) {
    if (!this._started) {
      if (Game.sim_paused) return;
      this._delay -= delta;
      // (a rider does not step down into a lorry's manoeuvre next door, nor
      // does anyone appear on a busy crossing: Traffic.ped_spawn_blocked)
      if (this._delay <= 0.0 && !(this._sim !== null && this._sim.traffic != null && this._sim.traffic.ped_spawn_blocked(this.position))) {
        this._started = true;
        this._begin_walk_in();
      }
      return;
    }
    if (Game.sim_paused) {
      if (this._moving && !this._frozen) {
        this._frozen = true;
        if (this.rig !== null) this.rig.walk(false);
      }
      return;
    }
    if (this._frozen) {
      this._frozen = false;
      if (this._moving && this.rig !== null) this.rig.walk(!this.kerb_wait);
    }
    if (this._bubble !== null && this._bubble.visible) {
      this._bubble_t += delta;
      this._bubble.set_indexed('position:y', this._bubble_base_y + sin(this._bubble_t * 3.2) * 0.025);
    }
    if (this._act !== ACT.NONE) this._tick_act(delta);
    if (this._moving) {
      // Vehicles give way at the zebra crossing; people do not step off the
      // kerb in front of one too close to stop, nor walk into a manoeuvring
      // lorry's area (Traffic.ped_must_wait).
      const hold = this._sim !== null && this._sim.traffic != null && this._path_i < this._path.size()
        && this._sim.traffic.ped_must_wait(this.position, this._path[this._path_i], this);
      if (hold !== this.kerb_wait) {
        this.kerb_wait = hold;
        this.kerb_wait_t = 0.0;
        if (this.rig !== null) this.rig.walk(!hold);
      }
      if (hold) {
        this.kerb_wait_t += delta;
      } else {
        const pz = this.position.z;
        const on_road = pz > Layout3.HIGHWAY_Z.x - 0.05 && pz < Layout3.HIGHWAY_Z.y + 0.05;
        let k = on_road ? ROAD_HURRY : 1.0;
        if (pz > Layout3.HIGHWAY_Z.y && this._sim !== null && this._sim.traffic != null && this._sim.traffic.in_area_on(this.position)) {
          k = AREA_HURRY;
        }
        this._advance(this.speed * k * delta);
      }
    } else if (this.state === S.BUS_WAIT) {
      this._tick_fidget(delta);
    } else if (this.state === S.SEATED) {
      this._tick_seated_idle(delta);
    }
  }

  _tick_act(delta) {
    this._act_t += delta;
    switch (this._act) {
      case ACT.HOP: {
        const u = clampf(this._act_t / HOP_TIME, 0.0, 1.0);
        if (this.rig !== null) this.rig.set_indexed('position:y', HOP_Y * (1.0 - u * u));
        if (u >= 1.0) {
          this._act = ACT.NONE;
          if (this.rig !== null) this.rig.set_indexed('position:y', 0.0);
          this._start_or_arrive();
        }
        break;
      }
      case ACT.SIT: {
        const u2 = clampf(this._act_t / SIT_TIME, 0.0, 1.0);
        this.position = this._act_from.lerp(this._act_to, u2 * u2 * (3.0 - 2.0 * u2));
        if (u2 >= 1.0) {
          this._act = ACT.NONE;
          this._on_sat();
        }
        break;
      }
      case ACT.STAND: {
        const u3 = clampf(this._act_t / STAND_TIME, 0.0, 1.0);
        this.position = this._act_from.lerp(this._act_to, u3 * u3 * (3.0 - 2.0 * u3));
        if (u3 >= 1.0) {
          this._act = ACT.NONE;
          this._on_stood();
        }
        break;
      }
      case ACT.EAT:
        this._eat_left -= delta;
        if (this._eat_left <= 0.0) {
          this._act = ACT.NONE;
          // 5 Nov: while the dhaba has seats to spare he sits on a while
          // (Sim.linger_ok / linger_time), still EATING for the Sim.
          const lg = this._sim !== null && this.seated ? this._sim.linger_time() : 0.0;
          if (lg > 0.0) {
            this._linger_left = lg;
            this._act = ACT.LINGER;
            this._act_t = 0.0;
            if (this.rig !== null) this.rig.play('sit');
            this._idle_left = 0.0;
            this._idle_in = 0.4;
          } else {
            this._stand_up();
          }
        }
        break;
      case ACT.LINGER:
        this._linger_left -= delta;
        this._tick_seated_idle(delta);
        if (this._linger_left <= 0.0 || this._sim === null) {
          this._act = ACT.NONE;
          this._linger_left = 0.0;
          this._idle_left = 0.0;
          this._stand_up();
        }
        break;
      case ACT.SAD:
        if (this._act_t >= SAD_TIME) {
          this._act = ACT.NONE;
          if (this.rig !== null) this.rig.play('idle');
          const pts = [];
          for (const p of this._after) pts.append(p);
          this._after.resize(0);
          this.walk_path(pts, A.HOME);
        }
        break;
      default:
        this._act = ACT.NONE;
        break;
    }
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
          if (this.rig !== null) this.rig.walk(false);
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

  _arrive() {
    const kind = this._arrival;
    this._arrival = A.NONE;
    if (this.rig !== null && (this._end_look.x * this._end_look.x + this._end_look.z * this._end_look.z) > 0.000001) {
      this.rig.face(this._end_look);
    }
    switch (kind) {
      case A.ENTER:
        if (this._sim !== null) this._sim.on_traveller_at_door(this);
        else this.leave_now([]);
        break;
      case A.SEAT:
        this._begin_sit();
        break;
      case A.DOOR_SLOT:
        break;
      case A.QUEUE:
        if (this.galla !== null) this.set_line_state();
        break;
      case A.SPOT:
        if (this.galla !== null) {
          this.set_paying_state();
          const g = this.galla;
          this.reached_galla.emit(this, g);
          g.client_at_spot(this);
        }
        break;
      case A.HOME:
        if (this.bus_rider && this.state !== S.BOARDING && this._sim !== null) this._sim.on_traveller_at_bus_stop(this);
        else this._go_home();
        break;
      case A.BUS_SLOT:
        break;
      default:
        break;
    }
  }

  /** Climbs back into the vehicle and vanishes. */
  _go_home() {
    if (this.state === S.GONE) return;
    this.state = S.GONE;
    this._moving = false;
    this._hide_bubble();
    if (this._sim !== null) this._sim.traveller_home(this);
    this.left.emit(this);
    const tw = this.create_tween();
    if (this.rig !== null) {
      tw.tween_property(this.rig, 'position:y', HOP_Y * 0.8, 0.15).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT);
    }
    tw.parallel().tween_property(this, 'scale', Vector3.ONE.mul(0.01), 0.18).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_IN);
    tw.tween_callback(this.cb('queue_free'));
  }

  // ================================================================ order bubble art
  /** Procedural speech-bubble texture for an order key (full dish ids joined
   *  by "+" in ticket order, e.g. "chai.chai" or "chai.coffee+tandoor.naan";
   *  a bare station id draws its dish 1): one icon per item, side by side
   *  BUBBLE_PITCH texels apart, in one bubble that is BUBBLE_PITCH wider per
   *  further item, tail under its middle (the one-item bubble is the original
   *  BUBBLE_W x BUBBLE_H art). Built once per key and cached, so a combination
   *  costs one build per run. The icons are DishArt's (scripts/v3/world/
   *  dish_art.gd: the 16 dishes; the dal katori is the fallback). An order is
   *  at most one drink + one dish, so a bubble holds 1-2 icons; with every dish
   *  unlocked at most 8 x 8 + 16 keys exist. */
  static bubble_texture(order_key) {
    if (dhas(Traveller._bubble_tex, order_key)) {
      const cached = Traveller._bubble_tex[order_key];
      return cached;
    }
    const ids = order_key.gsplit('+', false);
    if (ids.is_empty()) ids.append('');
    const n = ids.size();
    const grow = (n - 1) * BUBBLE_PITCH;
    const img = Image.create_empty(BUBBLE_W + grow, BUBBLE_H, false, Image.FORMAT_RGBA8);
    img.fill(new Color(0.0, 0.0, 0.0, 0.0));
    Traveller._draw_bubble_shape(img, grow * 0.5);
    for (let k = 0; k < n; k++) Traveller._draw_icon(img, ids[k], k * BUBBLE_PITCH);
    img.generate_mipmaps();
    const tex = ImageTexture.create_from_image(img);
    Traveller._bubble_tex[order_key] = tex;
    return tex;
  }

  /** White rounded bubble, dark outline (anti-aliased outside), tail under the
   *  middle; `sx` = how far the middle sits right of the one-item art's (half
   *  the extra width). Only texels within 1 of the box (or in the tail's box,
   *  below it) can be painted, and the paper texels of a row are one span (the
   *  rounded box and the tail core are convex and overlap), so each row is
   *  evaluated from both ends inward to its first paper texel and the rest is
   *  one fill_rect: the same texels as testing every one, at a fraction of the
   *  cost (a one-time build, but on low-end phones). */
  static _draw_bubble_shape(img, sx) {
    const w = img.get_width();
    const c = new Vector2(48.0 + sx, 44.0);
    const half = new Vector2(42.0 + sx, 38.0);
    const inner = half.sub(new Vector2(BUBBLE_RAD, BUBBLE_RAD));
    const bx0 = maxi(int(c.x - half.x) - 1, 0);
    const bx1 = mini(int(c.x + half.x) + 1, w - 1);
    const by1 = int(c.y + half.y) + 1;
    const tx0 = maxi(int(36.0 + sx) - 1, 0);
    const tx1 = mini(int(60.0 + sx) + 1, w - 1);
    const y_end = img.get_height();
    for (let y = maxi(int(c.y - half.y) - 1, 0); y < y_end; y++) {
      const xa = y <= by1 ? bx0 : tx0;
      const xb = y <= by1 ? bx1 : tx1;
      let x0 = xa;
      while (x0 <= xb && !Traveller._bubble_texel(img, x0, y, c, inner, sx)) x0 += 1;
      if (x0 > xb) continue;
      let x1 = xb;
      while (x1 > x0 && !Traveller._bubble_texel(img, x1, y, c, inner, sx)) x1 -= 1;
      if (x1 - x0 > 1) img.fill_rect(new Rect2i(x0 + 1, y, x1 - x0 - 1, 1), BUBBLE_PAPER);
    }
  }

  /** Paints texel (x, y) of the bubble outline; true when it is paper. */
  static _bubble_texel(img, x, y, c, inner, sx) {
    const p = new Vector2(x + 0.5, y + 0.5);
    const q = p.sub(c).abs().sub(inner);
    const d = new Vector2(maxf(q.x, 0.0), maxf(q.y, 0.0)).length() + minf(maxf(q.x, q.y), 0.0) - BUBBLE_RAD;  // lint-ok: str-length
    // tail (below y 74 only): outline triangle (36,76) (60,76) (45,103) and
    // paper core (40,74) (56,74) (45.5,97), moved right by sx
    let in_tail = false;
    let in_tail_core = false;
    if (p.y > 74.0) {
      in_tail = Traveller._in_tri(p, new Vector2(36.0 + sx, 76.0), new Vector2(60.0 + sx, 76.0), new Vector2(45.0 + sx, 103.0));
      in_tail_core = Traveller._in_tri(p, new Vector2(40.0 + sx, 74.0), new Vector2(56.0 + sx, 74.0), new Vector2(45.5 + sx, 97.0));
    }
    if (d <= -3.0 || in_tail_core) {
      img.set_pixel(x, y, BUBBLE_PAPER);
      return true;
    }
    if (d <= 0.0 || in_tail) img.set_pixel(x, y, BUBBLE_INK);
    else if (d < 1.0) img.set_pixel(x, y, new Color(BUBBLE_INK.r, BUBBLE_INK.g, BUBBLE_INK.b, 1.0 - d));
    return false;
  }

  /** One item's icon, `dx` texels right of the one-item art's (centre x 48):
   *  DishArt draws the dish (a station id draws its dish 1). */
  static _draw_icon(img, dish_id, dx) {
    DishArt.draw(img, dish_id, dx);
  }

  static _in_tri(p, a, b, c) {
    const d1 = (p.x - b.x) * (a.y - b.y) - (a.x - b.x) * (p.y - b.y);
    const d2 = (p.x - c.x) * (b.y - c.y) - (b.x - c.x) * (p.y - c.y);
    const d3 = (p.x - a.x) * (c.y - a.y) - (c.x - a.x) * (p.y - a.y);
    const neg = d1 < 0.0 || d2 < 0.0 || d3 < 0.0;
    const pos = d1 > 0.0 || d2 > 0.0 || d3 > 0.0;
    return !(neg && pos);
  }
}
