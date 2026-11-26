// Port of scripts/v3/world/character_rig.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node3D, Vector2, Vector3, Color, MeshInstance3D, PlaneMesh, StandardMaterial3D, BaseMaterial3D,
  Gradient, GradientTexture2D, GeometryInstance3D, ResourceLoader, Transform3D, CylinderMesh, BoxMesh,
  RandomNumberGenerator, hash, randf, atan2, absf, angle_difference, lerp_angle, minf, maxf, move_toward,
  fmod, sin, exp, clampf, lerpf, TAU, PI, dget, dhas, str, float, bool,
} from '../../../gd/index.js';
import { Models } from '../../world/models.js';

/**
 * Procedural animation for the v0.3 character glbs (no AnimationPlayer).
 * ART exports every character with separate nodes named body, head, arm_l,
 * arm_r, leg_l, leg_r (pivots at the joints, origin at the feet, facing +Z).
 * This rig gives them: a 0.48 s walk cycle (legs / arms swing, step bob,
 * side sway), a small idle breathe, snap turns (45 ms), a few poses and a
 * blob shadow (0.55 x height, 35 % black, unshaded). A model without those
 * parts (old single-mesh glb or the Models fallback box) still bobs and sways
 * as one piece.
 *
 * The rig is a child of the character node: the owner moves the owner node,
 * the rig only handles yaw (face / set_yaw) and the limbs.
 *
 * API: setup(model_id, height), walk(on), face(dir), face_yaw(yaw),
 *      set_yaw(yaw), play(pose) with pose "idle" | "serve" | "pay" | "turn90"
 *      | "sit" | "eat" | "carry" | "sad" | "sip" | "phone" | "doze" | "look"
 *      | "slap", set_sit_height(seat_top_y), find_socket(name).
 * Seated-dhaba poses (2026-10-19): "sit" lifts the model onto a charpai (the
 * chibi's hips are lower than the seat) and swings the legs forward; "eat" is
 * "sit" plus a munch loop (right hand to the mouth, chewing nod); "carry"
 * holds both forearms out under a tray (no arm swing while walking); "sad"
 * drops the head (the traveller who found no seat).
 * Core-and-feel C6.6 (seated idles while waiting for food; all seated, like
 * "sit"): "sip" raises the right hand to the mouth with the steel water
 * tumbler a dhaba puts down when you sit (a code CylinderMesh on arm_r),
 * "phone" holds a small dark phone up in front of the face (arm_r ~ -2.0,
 * head bowed to it), "doze" droops the head (SAD_HEAD) with a slow nod,
 * "look" turns the head +-0.5 rad to look about. C8.1: "slap" (the tandoor
 * cook) leans in and thrusts the right arm at the drum every SLAP_PERIOD s,
 * the first thrust at once (the tandoor_slap sound plays as a ticket starts).
 */

const WALK_CYCLE = 0.48;          // s per full stride (left + right step)
const TURN_TIME = 0.045;          // snap turn, ref 35-50 ms
const LEG_SWING = 0.5;            // rad
const ARM_SWING = 0.42;           // rad
const BOB = 0.026;                // x height: ~2 px step bob at follow zoom
const SWAY = 0.022;               // x height: ~3.5 px side sway at follow zoom
const ROLL = 0.05;                // rad body roll while walking
const WALK_BLEND = 0.08;          // s to blend in / out of the walk
const POSE_K = 16.0;              // arm pose blend speed (1/s)
const BREATHE_PERIOD = 2.2;       // s
const SHADOW_QUAD = 0.62;         // quad size x height (the visible blob is ~0.55 x height)
const SHADOW_ALPHA = 0.35;
const TURN90_HOLD = 0.4;          // s the clerk stays turned before turning back
const HIP_FRAC = 0.29;            // hip pivot height / model height (ART: 0.30 s of a 1.03 s chibi)
const SIT_LEG = -1.35;            // rad: legs swung forward while seated
const SIT_BLEND = 0.22;           // s to sit down / stand up
const CARRY_ARM = -1.2;           // rad: forearms out under the tray (ART tray_socket assumes ~-1.2)
const MUNCH_PERIOD = 1.05;        // s per bite
const SAD_HEAD = 0.38;            // rad head droop
// Seated idles (C6.6) and the roti slap (C8.1).
const SEATED_POSES = ['sit', 'eat', 'sip', 'phone', 'doze', 'look'];
const SIP_ARM = -1.95;            // rad: tumbler at the mouth
const PHONE_ARM = -2.0;           // rad: phone up in front of the face
const PHONE_HEAD = 0.24;          // rad: head bowed to the phone
const DOZE_NOD = 0.07;            // rad slow nod while dozing
const DOZE_PERIOD = 2.6;          // s per nod
const LOOK_YAW = 0.5;             // rad head turn either way
const LOOK_PERIOD = 2.6;          // s per look left and right
const SLAP_PERIOD = 1.2;          // s between two slaps
const SLAP_LEAN = 0.2;            // rad body lean toward the drum
const SLAP_ARM_REST = -0.7;       // rad: right forearm out over the drum
const SLAP_ARM_HIT = -1.55;       // rad: arm thrust at the drum wall
// Hand position on arm_r (x height, below the shoulder pivot) for the props.
const HAND_DROP = 0.24;
// Art audit (4 Nov): idle staff glance about now and then and shift their
// weight (C5); the stride follows the walk speed (C7).
const GLANCE_S = 1.8;              // s per glance (left, then right)
const GLANCE_YAW = 0.45;           // rad
const GLANCE_GAP = new Vector2(6.0, 12.0);  // s between glances
const SHIFT = 0.012;               // x height: idle weight shift
const SHIFT_PERIOD = 4.5;          // s
const STRIDE_REF_SPEED = 1.9;      // m/s walked at WALK_CYCLE
// Height (m) per model id; speed and shadow scale with it.
const HEIGHTS = {
  trav_trucker: 1.12, trav_family_m: 1.08, trav_family_f: 1.0,
  trav_biker: 1.06, trav_student: 0.98,
  pinky: 1.0, munna: 1.05, bablu: 1.0, tandoor_wala: 1.08,
  customer_a: 1.0, customer_b: 1.0, customer_c: 1.05, customer_d: 0.95,
  raju: 1.05, pappu: 1.03, sonu: 1.04,
  lassi_wala: 1.06, bhurji_wala: 1.04, dal_wala: 1.0,
  // menu-expansion helpers (QA round 2): the lassi's 2nd / 3rd cook and the
  // kadai's 3rd (station menus: Shera / Kamla / Kallu cook at the kadai;
  // tinku, chhotu and rani are retired with the bhurji / dal stations)
  neetu: 0.99, bittu: 1.04, kallu: 1.06,
  // core-and-feel (build plan 4.2; chotu dropped, C8.4; sonu and bittu
  // rebuilt as adults at scale 1.0): fans (C3.5), baraat guests (C6.4),
  // waiters 3 and 4 (Lakhan, Gopal), the tandoor cook Balwant (C8.1)
  trav_elder: 1.02, trav_sardar: 1.12, trav_farmer: 1.05, trav_techie: 1.01,
  trav_baraati_m: 1.08, trav_baraati_f: 1.0,
  gopal: 1.05, lakhan: 1.06, balwant: 1.1,
  // the chai cart's waiter (9 Nov; a lad of about 18 at Raju's height, so
  // waiter 1 walks at the same speed on the cart as in the shack)
  chhotu: 1.05,
};
const DEFAULT_HEIGHT = 1.05;

export class CharacterRig extends Node3D {
  static WALK_CYCLE = WALK_CYCLE;
  static TURN_TIME = TURN_TIME;
  static LEG_SWING = LEG_SWING;
  static ARM_SWING = ARM_SWING;
  static BOB = BOB;
  static SWAY = SWAY;
  static ROLL = ROLL;
  static WALK_BLEND = WALK_BLEND;
  static POSE_K = POSE_K;
  static BREATHE_PERIOD = BREATHE_PERIOD;
  static SHADOW_QUAD = SHADOW_QUAD;
  static SHADOW_ALPHA = SHADOW_ALPHA;
  static TURN90_HOLD = TURN90_HOLD;
  static HIP_FRAC = HIP_FRAC;
  static SIT_LEG = SIT_LEG;
  static SIT_BLEND = SIT_BLEND;
  static CARRY_ARM = CARRY_ARM;
  static MUNCH_PERIOD = MUNCH_PERIOD;
  static SAD_HEAD = SAD_HEAD;
  static SEATED_POSES = SEATED_POSES;
  static SIP_ARM = SIP_ARM;
  static PHONE_ARM = PHONE_ARM;
  static PHONE_HEAD = PHONE_HEAD;
  static DOZE_NOD = DOZE_NOD;
  static DOZE_PERIOD = DOZE_PERIOD;
  static LOOK_YAW = LOOK_YAW;
  static LOOK_PERIOD = LOOK_PERIOD;
  static SLAP_PERIOD = SLAP_PERIOD;
  static SLAP_LEAN = SLAP_LEAN;
  static SLAP_ARM_REST = SLAP_ARM_REST;
  static SLAP_ARM_HIT = SLAP_ARM_HIT;
  static HAND_DROP = HAND_DROP;
  static GLANCE_S = GLANCE_S;
  static GLANCE_YAW = GLANCE_YAW;
  static GLANCE_GAP = GLANCE_GAP;
  static SHIFT = SHIFT;
  static SHIFT_PERIOD = SHIFT_PERIOD;
  static STRIDE_REF_SPEED = STRIDE_REF_SPEED;
  static HEIGHTS = HEIGHTS;
  static DEFAULT_HEIGHT = DEFAULT_HEIGHT;

  static _shadow_mesh = null;
  static _shadow_mat = null;
  static _exists = {};
  static _tumbler_mesh = null;
  static _phone_mesh = null;

  model = null;
  model_id = '';
  height = 1.0;
  /** Idle breathe / sway strength (staff use ~0.5: "staff idle sway is small"). */
  idle_amount = 1.0;
  /** Walk speed (m/s) for the stride: > 0 scales the cycle so faster walkers
   *  step faster (art audit C7). 0 = WALK_CYCLE. */
  stride_speed = 0.0;
  /** Leg swing multiplier (waiters 1.3: a longer stride). */
  leg_swing_mult = 1.0;
  /** Idle staff glance about and shift their weight (art audit C5). */
  idle_glance = false;
  /** Top of the model (m) measured from its meshes at setup (art audit C8). */
  visual_height = 0.0;
  _glance_rng = new RandomNumberGenerator();
  _glance_at = 0.0;
  _glance_left = 0.0;
  /** How far the model rises while seated (set_sit_height computes it). */
  sit_lift = 0.14;

  _body = null;
  _head = null;
  _arm_l = null;
  _arm_r = null;
  _leg_l = null;
  _leg_r = null;
  _rest_body = Vector3.ZERO;
  _rest_head = Vector3.ZERO;
  _rest_arm_l = Vector3.ZERO;
  _rest_arm_r = Vector3.ZERO;
  _rest_leg_l = Vector3.ZERO;
  _rest_leg_r = Vector3.ZERO;
  _rest_model = Vector3.ZERO;

  _walking = false;
  _walk_w = 0.0;
  _phase = 0.0;
  _t = 0.0;
  _pose = 'idle';
  _arm_l_off = 0.0;
  _arm_r_off = 0.0;
  _yaw = 0.0;
  _yaw_from = 0.0;
  _yaw_to = 0.0;
  _turn_u = 1.0;          // 0..1 progress of the current snap turn
  _turn90_left = 0.0;
  _turn90_home = 0.0;
  _shadow = null;
  _sit_w = 0.0;
  _sad_w = 0.0;
  /** Seconds since the current pose started (seated idles, slap). */
  _pose_t = 0.0;
  _head_x_off = 0.0;
  _head_y_off = 0.0;
  _lean = 0.0;
  /** Hand props on arm_r (built on first use, shown only in their pose). */
  _tumbler = null;
  _phone = null;
  /** trav_elder's walking stick (node `stick`, a child of arm_l in the glb):
   *  hidden while he sits (laid aside), or it would pass down through the seat. */
  _stick = null;

  // ================================================================ statics
  /** True when res://assets/models/<id>.glb exists (cached). */
  static model_exists(id) {
    if (id === '') return false;
    if (!dhas(CharacterRig._exists, id)) {
      CharacterRig._exists[id] = ResourceLoader.exists(Models.DIR + id + '.glb');
    }
    return bool(CharacterRig._exists[id]);
  }

  /** First id in `ids` whose glb exists; else the first id (Models.make then
   *  builds its fallback box). */
  static first_existing(ids) {
    for (const v of ids) {
      const id = str(v);
      if (CharacterRig.model_exists(id)) return id;
    }
    if (ids.is_empty()) return '';
    return str(ids[0]);
  }

  static height_of(id) {
    return float(dget(HEIGHTS, id, DEFAULT_HEIGHT));
  }

  static _get_shadow_mesh() {
    if (CharacterRig._shadow_mesh === null) {
      CharacterRig._shadow_mesh = new PlaneMesh();
      CharacterRig._shadow_mesh.size = new Vector2(1.0, 1.0);
    }
    return CharacterRig._shadow_mesh;
  }

  static _get_shadow_mat() {
    if (CharacterRig._shadow_mat === null) {
      const g = new Gradient();
      g.offsets = [0.0, 0.55, 1.0];
      g.colors = [new Color(0, 0, 0, SHADOW_ALPHA), new Color(0, 0, 0, SHADOW_ALPHA), new Color(0, 0, 0, 0)];
      const tex = new GradientTexture2D();
      tex.gradient = g;
      tex.fill = GradientTexture2D.FILL_RADIAL;
      tex.fill_from = new Vector2(0.5, 0.5);
      tex.fill_to = new Vector2(1.0, 0.5);
      tex.width = 64;
      tex.height = 64;
      const m = new StandardMaterial3D();
      m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED;
      m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA;
      m.albedo_color = Color.WHITE;
      m.albedo_texture = tex;
      m.cull_mode = BaseMaterial3D.CULL_DISABLED;
      CharacterRig._shadow_mat = m;
    }
    return CharacterRig._shadow_mat;
  }

  // ================================================================ setup
  /** Loads the model (Models.make with a fallback box), finds the parts and adds
   *  the blob shadow. `h` <= 0 uses HEIGHTS. */
  setup(p_model_id, h = -1.0) {
    this.model_id = p_model_id;
    this.height = h > 0.0 ? h : CharacterRig.height_of(p_model_id);
    this.model = Models.make(p_model_id, new Vector3(0.42 * this.height, this.height, 0.34 * this.height), new Color(0.35, 0.55, 0.85));
    this.add_child(this.model);
    this._rest_model = this.model.position;
    this.visual_height = CharacterRig._measure_top(this.model);
    // (GDScript ints are 64-bit: the XOR is done on BigInts, as in Godot.)
    this._glance_rng.seed = Number(BigInt(hash(p_model_id)) ^ BigInt(this.get_instance_id()));
    this._glance_at = this._glance_rng.randf_range(2.0, 10.0);
    this._body = this._part('body');
    this._head = this._part('head');
    this._arm_l = this._part('arm_l');
    this._arm_r = this._part('arm_r');
    this._leg_l = this._part('leg_l');
    this._leg_r = this._part('leg_r');
    this._stick = this._part('stick');
    if (this._body !== null) this._rest_body = this._body.rotation;
    if (this._head !== null) this._rest_head = this._head.rotation;
    if (this._arm_l !== null) this._rest_arm_l = this._arm_l.rotation;
    if (this._arm_r !== null) this._rest_arm_r = this._arm_r.rotation;
    if (this._leg_l !== null) this._rest_leg_l = this._leg_l.rotation;
    if (this._leg_r !== null) this._rest_leg_r = this._leg_r.rotation;
    this._no_cast_shadow(this.model);
    this._shadow = new MeshInstance3D();
    this._shadow.name = 'BlobShadow';
    this._shadow.mesh = CharacterRig._get_shadow_mesh();
    this._shadow.material_override = CharacterRig._get_shadow_mat();
    this._shadow.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    const d = SHADOW_QUAD * this.height;
    this._shadow.scale = new Vector3(d, 1.0, d);
    this._shadow.position = new Vector3(0.0, 0.015, 0.0);
    this.add_child(this._shadow);
    this._t = randf() * 10.0;          // desync idles
    this._phase = randf();
  }

  has_parts() {
    return this._body !== null && this._leg_l !== null && this._leg_r !== null;
  }

  _part(part_name) {
    if (this.model === null) return null;
    const n = this.model.find_child(part_name, true, false);
    return n instanceof Node3D ? n : null;
  }

  _no_cast_shadow(n) {
    if (n instanceof GeometryInstance3D) n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    for (const c of n.get_children()) this._no_cast_shadow(c);
  }

  // ================================================================ API
  walk(on) {
    this._walking = on;
  }

  is_walking() {
    return this._walking;
  }

  /** Snap-turns (45 ms) to face `dir` (horizontal part only). */
  face(dir) {
    if (dir.x * dir.x + dir.z * dir.z < 0.000001) return;
    this.face_yaw(atan2(dir.x, dir.z));
  }

  face_yaw(y) {
    if (absf(angle_difference(this._yaw, y)) < 0.01 && this._turn_u >= 1.0) {
      this._yaw = y;
      this._yaw_to = y;
      this.set_indexed('rotation:y', y);
      return;
    }
    this._yaw_from = this._yaw;
    this._yaw_to = y;
    this._turn_u = 0.0;
  }

  /** Instant yaw (no turn), cancels a pending turn-back. */
  set_yaw(y) {
    this._yaw = y;
    this._yaw_from = y;
    this._yaw_to = y;
    this._turn_u = 1.0;
    this._turn90_left = 0.0;
    this.set_indexed('rotation:y', y);
  }

  get_yaw() {
    return this._yaw_to;
  }

  /** "idle" | "serve" (arms forward, pouring loop) | "pay" (hand held out) |
   *  "turn90" (snap ~90 deg, hold 0.4 s, snap back; then idle) | "sit" |
   *  "eat" (sit + munch) | "carry" (tray held out) | "sad" (head down) |
   *  seated idles "sip" | "phone" | "doze" | "look" | "slap" (tandoor cook). */
  play(pose) {
    if (pose === 'turn90') {
      if (this._turn90_left <= 0.0) this._turn90_home = this._yaw_to;
      this.face_yaw(this._turn90_home + PI * 0.5);
      this._turn90_left = TURN90_HOLD;
      if (this._pose !== 'idle') this._pose_t = 0.0;
      this._pose = 'idle';
      this._sync_props();
      return;
    }
    if (pose !== this._pose) this._pose_t = 0.0;
    this._pose = pose;
    this._sync_props();
  }

  get_pose() {
    return this._pose;
  }

  /** Seat top height (m above the floor) the hips should rest on when sitting. */
  set_sit_height(seat_top_y) {
    this.sit_lift = maxf(0.0, seat_top_y + 0.03 - HIP_FRAC * this.height);
  }

  /** True while (mostly) seated. */
  is_sitting() {
    return this._sit_w > 0.5;
  }

  /** A named empty / node inside the model (e.g. ART's "tray_socket"), or null. */
  find_socket(socket_name) {
    return this._part(socket_name);
  }

  // ================================================================ per frame
  _process(delta) {
    this._t += delta;
    if (this._turn_u < 1.0) {
      this._turn_u = minf(1.0, this._turn_u + delta / TURN_TIME);
      this._yaw = lerp_angle(this._yaw_from, this._yaw_to, this._turn_u);
      this.set_indexed('rotation:y', this._yaw);
    }
    if (this._turn90_left > 0.0) {
      this._turn90_left -= delta;
      if (this._turn90_left <= 0.0) this.face_yaw(this._turn90_home);
    }
    if (this.model === null) return;

    this._walk_w = move_toward(this._walk_w, this._walking ? 1.0 : 0.0, delta / WALK_BLEND);
    if (this._walking) {
      const cyc = this.stride_speed <= 0.0 ? WALK_CYCLE : clampf(WALK_CYCLE * STRIDE_REF_SPEED / this.stride_speed, 0.26, 0.6);
      this._phase = fmod(this._phase + delta / cyc, 1.0);
    }
    const w = this._walk_w;
    const s = sin(this._phase * TAU) * w;
    const still = 1.0 - w;
    const breathe = sin(this._t * TAU / BREATHE_PERIOD) * this.idle_amount * still;

    this._pose_t += delta;
    const sitting = SEATED_POSES.has(this._pose);
    this._sit_w = move_toward(this._sit_w, sitting ? 1.0 : 0.0, delta / SIT_BLEND);
    this._sad_w = move_toward(this._sad_w, this._pose === 'sad' ? 1.0 : 0.0, delta / 0.15);
    if (this._stick !== null) this._stick.visible = !sitting && this._sit_w <= 0.0;
    const sw = this._sit_w;
    let tl = 0.0;
    let tr = 0.0;
    let swing = 1.0;
    let chew = 0.0;
    let hx = 0.0;
    let hy = 0.0;
    let lean = 0.0;
    if (this._pose === 'serve') {
      tl = -0.55;
      tr = -1.05 + sin(this._t * 9.0) * 0.12;
    } else if (this._pose === 'pay') {
      tr = -1.15;
    } else if (this._pose === 'carry') {
      tl = CARRY_ARM;
      tr = CARRY_ARM;
      swing = 0.0;
    } else if (this._pose === 'eat') {
      // Bite: the right hand rises to the mouth for ~40% of the cycle.
      const u = fmod(this._t, MUNCH_PERIOD) / MUNCH_PERIOD;
      const bite = clampf(sin(u * PI) * 1.6 - 0.3, 0.0, 1.0);
      tr = -0.45 - 1.65 * bite;
      tl = -0.4;
      chew = sin(this._t * 13.0) * 0.06 * (1.0 - bite);
    } else if (this._pose === 'sip') {
      // Sips from the tumbler: hand at the mouth, head tipped back a little.
      tl = -0.35;
      tr = SIP_ARM + 0.08 * sin(this._pose_t * TAU / 1.5);
      hx = -0.12;
    } else if (this._pose === 'phone') {
      tl = -0.55;
      tr = PHONE_ARM;
      hx = PHONE_HEAD;
    } else if (this._pose === 'doze') {
      tl = -0.3;
      tr = -0.3;
      hx = SAD_HEAD + DOZE_NOD * sin(this._pose_t * TAU / DOZE_PERIOD);
    } else if (this._pose === 'look') {
      tl = -0.35;
      tr = -0.35;
      hy = LOOK_YAW * sin(this._pose_t * TAU / LOOK_PERIOD);
    } else if (sitting) {
      tl = -0.35;
      tr = -0.35;
    } else if (this._pose === 'sad') {
      tl = 0.1;
      tr = 0.1;
    } else if (this._pose === 'slap') {
      // Lean in; the right arm thrusts at the drum wall in the first 0.3 of
      // each SLAP_PERIOD (at once when the pose starts); the left hand holds
      // the next roti over the counter.
      const su = fmod(this._pose_t, SLAP_PERIOD) / SLAP_PERIOD;
      const hit = sin(clampf(su / 0.3, 0.0, 1.0) * PI);
      tl = -0.6;
      tr = lerpf(SLAP_ARM_REST, SLAP_ARM_HIT, hit);
      lean = SLAP_LEAN + 0.06 * hit;
    }
    if (this.idle_glance && this._pose === 'idle' && !this._walking) {
      if (this._glance_left > 0.0) {
        this._glance_left -= delta;
        hy = GLANCE_YAW * sin((1.0 - this._glance_left / GLANCE_S) * TAU);
      } else if (this._t >= this._glance_at) {
        this._glance_left = GLANCE_S;
        this._glance_at = this._t + this._glance_rng.randf_range(GLANCE_GAP.x, GLANCE_GAP.y);
      }
    }
    const k = 1.0 - exp(-POSE_K * delta);
    this._arm_l_off = lerpf(this._arm_l_off, tl, k);
    this._arm_r_off = lerpf(this._arm_r_off, tr, k);
    const kh = 1.0 - exp(-8.0 * delta);
    this._head_x_off = lerpf(this._head_x_off, hx, kh);
    this._head_y_off = lerpf(this._head_y_off, hy, kh);
    this._lean = lerpf(this._lean, lean, kh);

    // Whole model: step bob (twice per stride), side sway, idle breathe, seat lift.
    const bob = (1.0 - absf(sin(this._phase * TAU))) * BOB * this.height * w;
    const shift = this.idle_glance ? SHIFT * this.height * sin(this._t * TAU / SHIFT_PERIOD) * still : 0.0;
    this.model.position = this._rest_model.add(new Vector3(s * SWAY * this.height + shift, bob + breathe * 0.004 + this.sit_lift * sw, 0.0));

    if (this._body === null) {
      // Single-mesh fallback: roll the whole model instead of the body.
      this.model.rotation = new Vector3(chew - this._sad_w * 0.12, 0.0, s * ROLL + breathe * 0.012);
      return;
    }
    this._body.rotation = this._rest_body.add(new Vector3(0.04 * sw + this._lean, 0.0, s * ROLL + breathe * 0.012));
    if (this._head !== null) {
      this._head.rotation = this._rest_head.add(new Vector3(chew + this._sad_w * SAD_HEAD + this._head_x_off, this._head_y_off, -s * ROLL * 0.5 + breathe * 0.02));
    }
    if (this._arm_l !== null) {
      this._arm_l.rotation = this._rest_arm_l.add(new Vector3(-s * ARM_SWING * swing + this._arm_l_off, 0.0, 0.0));
    }
    if (this._arm_r !== null) {
      this._arm_r.rotation = this._rest_arm_r.add(new Vector3(s * ARM_SWING * swing + this._arm_r_off, 0.0, 0.0));
    }
    const leg_sit = SIT_LEG * sw;
    if (this._leg_l !== null) {
      this._leg_l.rotation = this._rest_leg_l.add(new Vector3(s * LEG_SWING * this.leg_swing_mult * (1.0 - sw) + leg_sit, 0.0, 0.0));
    }
    if (this._leg_r !== null) {
      this._leg_r.rotation = this._rest_leg_r.add(new Vector3(-s * LEG_SWING * this.leg_swing_mult * (1.0 - sw) + leg_sit - 0.08 * sw, 0.0, 0.0));
    }
  }

  /** Highest point of the model's meshes in the model's own space (m). */
  static _measure_top(root) {
    let top = 0.0;
    const stack = [[root, Transform3D.IDENTITY]];
    while (!stack.is_empty()) {
      const e = stack.pop_back();
      const n = e[0];
      const xf = e[1];
      for (const c of n.get_children()) {
        if (c instanceof Node3D) {
          const cx = xf.mul(c.transform);
          if (c instanceof MeshInstance3D && c.mesh != null) {
            const b = cx.mul(c.get_aabb());
            top = maxf(top, b.end.y);
          }
          stack.append([c, cx]);
        }
      }
    }
    return top;
  }

  // ================================================================ hand props (C6.6)
  /** Shows the steel tumbler only while sipping and the phone only while on the
   *  phone (built on first use, parented to arm_r at the hand). */
  _sync_props() {
    if (this._pose === 'sip' && this._tumbler === null) this._tumbler = this._make_hand_prop(true);
    if (this._pose === 'phone' && this._phone === null) this._phone = this._make_hand_prop(false);
    if (this._tumbler !== null) this._tumbler.visible = this._pose === 'sip';
    if (this._phone !== null) this._phone.visible = this._pose === 'phone';
  }

  _make_hand_prop(tumbler) {
    if (this._arm_r === null) return null;
    const mi = new MeshInstance3D();
    mi.name = tumbler ? 'Tumbler' : 'Phone';
    mi.mesh = CharacterRig._prop_mesh(tumbler);
    mi.position = new Vector3(0.0, -HAND_DROP * this.height, tumbler ? 0.045 : 0.04);
    mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    mi.visible = false;
    this._arm_r.add_child(mi);
    return mi;
  }

  /** One shared mesh per prop (every traveller's tumbler / phone). */
  static _prop_mesh(tumbler) {
    if (tumbler && CharacterRig._tumbler_mesh !== null) return CharacterRig._tumbler_mesh;
    if (!tumbler && CharacterRig._phone_mesh !== null) return CharacterRig._phone_mesh;
    const mat = new StandardMaterial3D();
    mat.roughness = 0.45;
    if (tumbler) {
      const cm = new CylinderMesh();
      cm.top_radius = 0.034;
      cm.bottom_radius = 0.028;
      cm.height = 0.085;
      cm.radial_segments = 8;
      cm.rings = 1;
      mat.albedo_color = new Color(0.78, 0.8, 0.82);
      mat.metallic = 0.6;
      cm.material = mat;
      CharacterRig._tumbler_mesh = cm;
      return cm;
    }
    const bm = new BoxMesh();
    bm.size = new Vector3(0.055, 0.1, 0.012);
    mat.albedo_color = new Color(0.1, 0.1, 0.12);
    bm.material = mat;
    CharacterRig._phone_mesh = bm;
    return bm;
  }
}
