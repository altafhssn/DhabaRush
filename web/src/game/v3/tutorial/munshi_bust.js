// Port of scripts/v3/tutorial/munshi_bust.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, SubViewport, Viewport, TextureRect, Camera3D, Environment, DirectionalLight3D, Node3D, MeshInstance3D,
  StandardMaterial3D, GeometryInstance3D, CapsuleMesh, CylinderMesh, SphereMesh, BoxMesh, Tween, ResourceLoader,
  load, bindv, Vector2, Vector2i, Vector3, Color, fmt, str, dget, dhas, dkeys, deg_to_rad, cos, sin, exp, fmod,
  smoothstep, lerpf, maxf, minf, randf_range, TAU, PI,
} from '../../../gd/index.js';
import { Models } from '../../world/models.js';
import { GfxQuality } from '../core/gfx_quality.js';

// Munshi-ji's waist-up 3D bust for the dialogue (spec J15 + critic notes).
//
// The ART models munshi_<pose>.glb (idle, cheer, worried, point, namaste,
// ledger) render in a transparent SubViewport with its own World3D; a
// TextureRect shows it, so the whole bust fades as ONE layer (the ref's
// per-material fade is an artefact we do not copy). All six poses are
// instanced once; a pose switch is a visibility toggle with a small hop.
//
// 2D layer (this Control): entrances / transitions move `enter_off`; the
// idle sway rolls 0 → 3.5° → 0 around a pivot below the box over 2.0 s with
// +7 px down-drift; the talk bob dips/leans while text types.
// 3D layer: head yaw ±8° (+2° roll) leading the body by 0.2 s, a dhaba
// head-wobble burst every few seconds, a talk nod, and the wave bob on
// `cheer` — each only when the model has a `head` / `arm_r` node.
// Until the ART glbs exist a small procedural Munshi-ji stands in.
// 2D art (4 Nov): when the narrator sprites exist (SPRITE_PATH, one per pose)
// they replace the 3D bust: no SubViewport, and the head wobble becomes a
// small tilt of the sprite; the 2D sway, bob and entrances are unchanged.
// 3D Rani (5 Nov): when her busts exist (MODEL_PREFIX + pose, built by
// tools/blender/v3_chars.py build_rani with Munshi-ji's nodes and pivots)
// they win over the 2D art and the old munshi_* glbs; the rig is the same.
// Film-style Rani (10 Nov): the busts are now built by tools/blender/v3_rani.py
// (same nodes and pivots, her own texture); MODEL_SCALE draws her larger,
// because her head is smaller against her body than the chibi's was.
//
// DialogueBox owns placement (layout_for) and fades `modulate` on dismiss.

const POSES = ["idle", "cheer", "worried", "point", "namaste", "ledger"];
// 2D narrator art, cut from the owner's character sheet: one PNG per pose,
// each RECT-sized and drawn 1:1, head centre at _head_px(), hair top 58 px
// down, mirrored so the gestures reach towards screen centre.
const SPRITE_PATH = "res://assets/textures/narrator/narrator_%s.png";
// Rani's 3D busts: rani_<pose>.glb in Models.DIR.
const MODEL_PREFIX = "rani_";
// Framing (fix 0.3.4: the old square 576 px view, fitted to the idle pose,
// was only ±0.81 m wide around the head, so the point / ledger / cheer arms
// were cut by the view's own edge in mid-screen: a flat white wedge with no
// hand). Now a fixed window in model space (metres; x from the head centre,
// y up from the waist), wide enough for every pose's hands (the point
// finger reaches x ≈ -1.1 m, the cheer ledger x ≈ +0.95 m) and drawn 1:1,
// PPM screen px per metre (head ~210 px wide, ref 150-180 of 576).
const PPM = 340.0;
const WIN_X = new Vector2(-1.25, 0.95);
const WIN_Y = new Vector2(-0.05, 1.47);
const RECT = new Vector2(748.0, 517.0);   // (WIN_X span, WIN_Y span) x PPM, whole px
// Model height that sits on the dialogue box top: mid-belly, so the box
// cuts the round jacket (buttons showing), not the kurta hem.
const CUT_Y = 0.1;
// Camera: level at about eye height, CAM_DIST m away, with an off-axis
// frustum framing the window (no looking up at him from his belly).
const CAM_DIST = 5.5;
const CAM_Y = 1.05;
// Yaw that makes the exported glb face the camera (+Z). Use PI if it faces −Z.
const FACING_YAW = 0.0;
// Slight turn toward screen centre (he stands right of centre); more turns
// the face into profile and the ear pencil out past the cheek.
const TURN_YAW = -0.12;
// Size of the whole bust (the pivot's scale; her waist stays on y = 0). 1.18
// keeps the film-style Rani's face about as large on screen as the chibi's.
const MODEL_SCALE = 1.18;
// Head centre x as a fraction of the viewport width (ref ≈ 425/576).
const HEAD_X = 0.735;
const PIVOT_BELOW = 260.0;

const SWAY_PERIOD = 2.0;
const SWAY_DEG = 3.5;
const SWAY_DRIFT = 7.0;
const HEAD_YAW_DEG = 8.0;
const HEAD_ROLL_DEG = 2.0;
const HEAD_LEAD = 0.2;
const WOBBLE_DEG = 7.0;
const WOBBLE_HZ = 3.2;
const WOBBLE_TIME = 0.7;
const TALK_PERIOD = 0.45;
const TALK_DIP = 10.0;
const TALK_LEAN = 8.0;
const TALK_NOD_DEG = 7.0;
const WAVE_DEG = 9.0;
const WAVE_PERIOD = 1.05;
const HOP_PX = 8.0;
const HOP_TIME = 0.18;
const CHAIN_STEP = 0.17;
const ENTER_FROM = new Vector2(175.0, 60.0);
const OVERSHOOT = 9.0;

export class MunshiBust extends Control {
  static get GfxQuality() { return GfxQuality; }
  static get POSES() { return POSES; }
  static SPRITE_PATH = SPRITE_PATH;
  static MODEL_PREFIX = MODEL_PREFIX;
  static PPM = PPM;
  static get WIN_X() { return WIN_X.copy(); }
  static get WIN_Y() { return WIN_Y.copy(); }
  static get RECT() { return RECT.copy(); }
  static CUT_Y = CUT_Y;
  static CAM_DIST = CAM_DIST;
  static CAM_Y = CAM_Y;
  static FACING_YAW = FACING_YAW;
  static TURN_YAW = TURN_YAW;
  static MODEL_SCALE = MODEL_SCALE;
  static HEAD_X = HEAD_X;
  static PIVOT_BELOW = PIVOT_BELOW;
  static SWAY_PERIOD = SWAY_PERIOD;
  static SWAY_DEG = SWAY_DEG;
  static SWAY_DRIFT = SWAY_DRIFT;
  static HEAD_YAW_DEG = HEAD_YAW_DEG;
  static HEAD_ROLL_DEG = HEAD_ROLL_DEG;
  static HEAD_LEAD = HEAD_LEAD;
  static WOBBLE_DEG = WOBBLE_DEG;
  static WOBBLE_HZ = WOBBLE_HZ;
  static WOBBLE_TIME = WOBBLE_TIME;
  static TALK_PERIOD = TALK_PERIOD;
  static TALK_DIP = TALK_DIP;
  static TALK_LEAN = TALK_LEAN;
  static TALK_NOD_DEG = TALK_NOD_DEG;
  static WAVE_DEG = WAVE_DEG;
  static WAVE_PERIOD = WAVE_PERIOD;
  static HOP_PX = HOP_PX;
  static HOP_TIME = HOP_TIME;
  static CHAIN_STEP = CHAIN_STEP;
  static get ENTER_FROM() { return ENTER_FROM.copy(); }
  static OVERSHOOT = OVERSHOOT;

  rest_pos = Vector2.ZERO;
  enter_off = Vector2.ZERO;

  _vp = null;
  _tex = null;
  _cam = null;
  // web: `_pivot` is Control's own pivot-offset field in the runtime (a class
  // field of that name would overwrite it), so the 3D pivot is `_pivot_3d`.
  _pivot_3d = null;
  _models = {};       // pose -> Node3D
  _sprites = {};      // pose -> TextureRect (2D art)
  _two_d = false;
  _heads = {};        // pose -> Node3D or null
  _head_bases = {};   // pose -> Vector3
  _arms = {};         // pose -> Node3D or null
  _arm_bases = {};    // pose -> Vector3

  _pose = "idle";
  _cur_head = null;
  _cur_arm = null;
  _head_base = Vector3.ZERO;
  _arm_base = Vector3.ZERO;
  _t = 0.0;
  _talking = false;
  _talk_t = 0.0;
  _talk_k = 0.0;
  _wob_t = -1.0;
  _wob_next = 3.0;
  _hop = 0.0;
  _move_tw = null;
  _pose_tw = null;
  // GRAPHICS LOW (GfxQuality): no MSAA, the 3D redrawn at most
  // GfxQuality.BUST_LOW_HZ times a second (_redraw_t: game seconds since the
  // last redraw).
  _low = false;
  _redraw_t = 0.0;

  constructor() {
    super();
    this.add_signals("pose_changed");
  }

  _ready() {
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.size = RECT;
    this.pivot_offset = new Vector2(this._head_px(), RECT.y + PIVOT_BELOW);
    this._two_d = !MunshiBust.has_rani_models() && ResourceLoader.exists(fmt(SPRITE_PATH, "idle"));
    if (this._two_d) {
      this._build_sprites();
      this.visible = false;
      this.set_indexed("modulate:a", 0.0);
      this.set_process(false);
      return;
    }
    this._vp = new SubViewport();
    this._vp.name = "BustView";
    this._vp.size = new Vector2i(RECT);
    this._vp.transparent_bg = true;
    this._vp.own_world_3d = true;
    this._vp.msaa_3d = Viewport.MSAA_2X;
    this._vp.gui_disable_input = true;
    this._vp.render_target_update_mode = SubViewport.UPDATE_DISABLED;
    this.add_child(this._vp);
    this._tex = new TextureRect();
    this._tex.name = "BustTex";
    this._tex.texture = this._vp.get_texture();
    this._tex.expand_mode = TextureRect.EXPAND_IGNORE_SIZE;
    this._tex.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED;
    this._tex.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.add_child(this._tex);
    this._tex.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build_world();
    this.visible = false;
    this.set_indexed("modulate:a", 0.0);
    this.set_process(false);
  }

  // ================================================================ placement
  /** Rest placement: head centred at HEAD_X of the width, model height CUT_Y
   *  on the dialogue box top; the lower body continues behind the box.
   *  `head_x` (screen px) overrides HEAD_X of the width; DialogueBox passes one
   *  that follows the box on wide windows. */
  layout_for(box_top, vp, head_x = -1.0) {
    this.size = RECT;
    this.pivot_offset = new Vector2(this._head_px(), RECT.y + PIVOT_BELOW);
    const hx = head_x >= 0.0 ? head_x : vp.x * HEAD_X;
    this.rest_pos = new Vector2(hx - this._head_px(), box_top - (WIN_Y.y - CUT_Y) * PPM);
    if (!this.is_processing()) {
      this.position = this.rest_pos.add(this.enter_off);
    }
  }

  // ================================================================ public API
  /** Head centre x inside the rect, px. */
  _head_px() {
    return -WIN_X.x * PPM;
  }

  current_pose() {
    return this._pose;
  }

  set_pose(p) {
    if (this._two_d) {
      if (!dhas(this._sprites, p)) {
        p = "idle";
      }
      for (const k of dkeys(this._sprites)) {
        this._sprites[k].visible = (str(k) === p);
      }
      this._pose = p;
      this.pose_changed.emit(p);
      return;
    }
    if (!dhas(this._models, p)) {
      p = "idle";
    }
    for (const k of dkeys(this._models)) {
      this._models[k].visible = (str(k) === p);
    }
    this._pose = p;
    this._cur_head = dget(this._heads, p);
    this._cur_arm = dget(this._arms, p);
    this._head_base = dget(this._head_bases, p, Vector3.ZERO);
    this._arm_base = dget(this._arm_bases, p, Vector3.ZERO);
    this.pose_changed.emit(p);
  }

  set_talking(on) {
    if (on && !this._talking) {
      this._talk_t = 0.0;
    }
    this._talking = on;
  }

  /** Starts rendering (call before any entrance). GRAPHICS LOW (GfxQuality):
   *  no MSAA and the 3D redrawn at most BUST_LOW_HZ times a second (_process:
   *  every frame at LOW's 30 fps cap, every 2nd frame at 60); the 2D sway, bob
   *  and entrances run every frame. */
  activate() {
    this.visible = true;
    this._low = GfxQuality.is_low();
    if (this._vp != null) {
      this._vp.msaa_3d = this._low ? Viewport.MSAA_DISABLED : Viewport.MSAA_2X;
      this._vp.render_target_update_mode = this._low ? SubViewport.UPDATE_ONCE : SubViewport.UPDATE_ALWAYS;
    }
    this._redraw_t = 0.0;
    this.set_process(true);
  }

  /** Stops rendering and hides (after the dialogue group faded out). */
  deactivate() {
    this._kill(this._move_tw);
    this._kill(this._pose_tw);
    this._talking = false;
    this._talk_k = 0.0;
    this.visible = false;
    this.set_indexed("modulate:a", 0.0);
    this.enter_off = Vector2.ZERO;
    if (this._vp != null) {
      this._vp.render_target_update_mode = SubViewport.UPDATE_DISABLED;
    }
    this.set_process(false);
  }

  /** Entrance when the box opens (J15 +0.30 s):
   *    right        fade 0.17 s (ease-out) while sliding from (+175, +60) px over
   *                 0.20 s (cubic out) with a 9 px x-overshoot
   *    bottom       rise from below the box edge, 0.3 s back-out
   *    bottom_right the same from the bottom-right (ad-deal line)
   *    none         appear in place
   *  `chain` poses play first (0.17 s each), then `pose`, then `then_pose`. */
  enter(kind, pose, chain = [], then_pose = "", then_delay = 0.0) {
    this.activate();
    this._kill(this._move_tw);
    const first = !chain.is_empty() ? str(chain[0]) : pose;
    this.set_pose(first);
    const rest = chain.slice(1);
    let land = 0.2;
    switch (kind) {
      case "none":
        this.enter_off = Vector2.ZERO;
        this.set_indexed("modulate:a", 1.0);
        land = 0.0;
        break;
      case "bottom":
      case "bottom_right": {
        const dx = kind === "bottom_right" ? 150.0 : 0.0;
        this.enter_off = new Vector2(dx, RECT.y * 0.6);
        this.set_indexed("modulate:a", 0.0);
        this._move_tw = this.create_tween().set_parallel(true);
        this._move_tw.tween_property(this, "modulate:a", 1.0, 0.12).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT);
        this._move_tw.tween_property(this, "enter_off", Vector2.ZERO, 0.3).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
        land = 0.3;
        break;
      }
      default:
        this.enter_off = ENTER_FROM;
        this.set_indexed("modulate:a", 0.0);
        this._move_tw = this.create_tween().set_parallel(true);
        this._move_tw.tween_property(this, "modulate:a", 1.0, 0.17).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT);
        this._move_tw.tween_property(this, "enter_off", new Vector2(-OVERSHOOT, 0.0), 0.2).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT);
        this._move_tw.chain().tween_property(this, "enter_off", Vector2.ZERO, 0.12).set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_IN_OUT);
        break;
    }
    this._schedule_poses(rest, pose, first !== pose || !rest.is_empty(), land, then_pose, then_delay);
  }

  /** Pose change between two lines of one session (J15 + critic):
   *    swap        in-place switch with a small hop
   *    crouch      drop ~15% of screen height (0.12 s), hold 0.15 s, spring back 0.13 s
   *    dip         sink below the box edge in 0.1 s, pop back in 0.15 s
   *    gesture     0.5 s chain of poses (e.g. hands up → chin → arms crossed)
   *    fade_rise   fade out 0.1 s while the box empties, rise from the bottom
   *                edge ~0.3 s later (critic's 39.1–39.6 transition)
   *    slide_right fade out 0.1 s, then the `right` entrance */
  transition(kind, pose, chain = [], then_pose = "", then_delay = 0.0) {
    this.activate();
    this._kill(this._move_tw);
    const first = !chain.is_empty() ? str(chain[0]) : pose;
    const rest = chain.slice(1);
    let delay = 0.0;
    switch (kind) {
      case "crouch": {
        this.set_indexed("modulate:a", 1.0);
        const drop = this.get_viewport_rect().size.y * 0.15;
        this._move_tw = this.create_tween();
        this._move_tw.tween_property(this, "enter_off", new Vector2(0.0, drop), 0.12).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN_OUT);
        this._move_tw.tween_callback(bindv(this.cb("_pose_pop"), first));
        this._move_tw.tween_interval(0.15);
        this._move_tw.tween_property(this, "enter_off", new Vector2(0.0, -10.0), 0.13).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT);
        this._move_tw.tween_property(this, "enter_off", Vector2.ZERO, 0.12).set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_IN_OUT);
        delay = 0.4;
        break;
      }
      case "dip":
        this.set_indexed("modulate:a", 1.0);
        this._move_tw = this.create_tween();
        this._move_tw.tween_property(this, "enter_off", new Vector2(0.0, RECT.y * 0.85), 0.1).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN);
        this._move_tw.tween_callback(bindv(this.cb("_pose_pop"), first));
        this._move_tw.tween_property(this, "enter_off", Vector2.ZERO, 0.15).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
        delay = 0.25;
        break;
      case "fade_rise":
        this._move_tw = this.create_tween();
        this._move_tw.tween_property(this, "modulate:a", 0.0, 0.1);
        this._move_tw.tween_interval(0.2);
        this._move_tw.tween_callback(bindv(this.cb("_rise_prep"), first));
        this._move_tw.tween_property(this, "modulate:a", 1.0, 0.12);
        this._move_tw.parallel().tween_property(this, "enter_off", Vector2.ZERO, 0.3).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
        delay = 0.6;
        break;
      case "slide_right":
        this._kill(this._pose_tw);
        this._move_tw = this.create_tween();
        this._move_tw.tween_property(this, "modulate:a", 0.0, 0.1);
        this._move_tw.tween_callback(bindv(this.cb("enter"), "right", pose, chain, then_pose, maxf(then_delay - 0.1, 0.0)));
        return;
      case "gesture":
        this.set_indexed("modulate:a", 1.0);
        this.enter_off = Vector2.ZERO;
        this._pose_pop(first);
        delay = CHAIN_STEP;
        break;
      default:
        this.set_indexed("modulate:a", 1.0);
        this._move_tw = this.create_tween();
        this._move_tw.tween_property(this, "enter_off", new Vector2(0.0, 18.0), 0.08).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT);
        this._move_tw.tween_callback(bindv(this.cb("_pose_pop"), first));
        this._move_tw.tween_property(this, "enter_off", Vector2.ZERO, 0.15).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
        delay = 0.1;
        break;
    }
    this._schedule_poses(rest, pose, first !== pose || !rest.is_empty(), delay, then_pose, then_delay);
  }

  // ================================================================ internals
  _rise_prep(p) {
    this.enter_off = new Vector2(0.0, RECT.y * 0.6);
    this.set_pose(p);
  }

  _pose_pop(p) {
    this.set_pose(p);
    this._hop = 1.0;
  }

  /** Plays `chain`, then `final` (if needed), then `then_pose` at then_delay
   *  (measured from the line start). */
  _schedule_poses(chain, final, need_final, start_delay, then_pose, then_delay) {
    this._kill(this._pose_tw);
    if (chain.is_empty() && !need_final && then_pose === "") {
      return;
    }
    this._pose_tw = this.create_tween();
    let elapsed = 0.0;
    if (start_delay > 0.0) {
      this._pose_tw.tween_interval(start_delay);
      elapsed += start_delay;
    }
    for (const p of chain) {
      this._pose_tw.tween_callback(bindv(this.cb("_pose_pop"), str(p)));
      this._pose_tw.tween_interval(CHAIN_STEP);
      elapsed += CHAIN_STEP;
    }
    if (need_final || !chain.is_empty()) {
      this._pose_tw.tween_callback(bindv(this.cb("_pose_pop"), final));
    }
    if (then_pose !== "") {
      this._pose_tw.tween_interval(maxf(then_delay - elapsed, 0.05));
      this._pose_tw.tween_callback(bindv(this.cb("_pose_pop"), then_pose));
    }
  }

  _kill(tw) {
    if (tw != null && tw.is_valid()) {
      tw.kill();
    }
  }

  _process(delta) {
    this._t += delta;
    if (this._low && this._vp != null) {
      // Time-based, so the bust animates the same at 30 or 60 fps. The 0.75
      // lets a slightly short frame at the cap still redraw.
      const every = 1.0 / GfxQuality.BUST_LOW_HZ;
      this._redraw_t += delta;
      if (this._redraw_t >= every * 0.75) {
        this._redraw_t = minf(this._redraw_t - every, every);
        if (this._redraw_t < 0.0) {
          this._redraw_t = 0.0;
        }
        this._vp.render_target_update_mode = SubViewport.UPDATE_ONCE;
      } else {
        this._vp.render_target_update_mode = SubViewport.UPDATE_DISABLED;
      }
    }
    // Idle sway: seamless 2.0 s, roll 0 → 3.5° → 0 around the low pivot.
    const s = 0.5 - 0.5 * cos(TAU * this._t / SWAY_PERIOD);
    this.rotation = deg_to_rad(SWAY_DEG) * s;
    // Talk bob: dip over 0.15 s, return over 0.3 s, looping while typing.
    let tk = 0.0;
    if (this._talking) {
      this._talk_t = fmod(this._talk_t + delta, TALK_PERIOD);
      if (this._talk_t < 0.15) {
        tk = this._talk_t / 0.15;
      } else {
        tk = 1.0 - (this._talk_t - 0.15) / (TALK_PERIOD - 0.15);
      }
      tk = smoothstep(0.0, 1.0, tk);
    }
    this._talk_k = lerpf(this._talk_k, tk, 1.0 - exp(-20.0 * delta));
    let hop_y = 0.0;
    if (this._hop > 0.0) {
      this._hop = maxf(this._hop - delta / HOP_TIME, 0.0);
      hop_y = -HOP_PX * sin(PI * (1.0 - this._hop));
    }
    this.position = this.rest_pos.add(this.enter_off)
      .add(new Vector2(-TALK_LEAN * this._talk_k, SWAY_DRIFT * s + TALK_DIP * this._talk_k + hop_y));
    // Head-wobble burst (the dhaba "haan-ji" tilt), every 3.5–6 s.
    let wob = 0.0;
    if (this._pose !== "worried") {
      if (this._wob_t < 0.0) {
        this._wob_next -= delta;
        if (this._wob_next <= 0.0) {
          this._wob_t = 0.0;
        }
      } else {
        this._wob_t += delta;
        const u = this._wob_t / WOBBLE_TIME;
        if (u >= 1.0) {
          this._wob_t = -1.0;
          this._wob_next = randf_range(3.5, 6.0);
        } else {
          wob = deg_to_rad(WOBBLE_DEG) * sin(TAU * WOBBLE_HZ * this._wob_t) * (1.0 - u);
        }
      }
    }
    if (this._two_d) {
      const spr = dget(this._sprites, this._pose);
      if (spr != null) {
        spr.rotation = wob * 0.3;
      }
      return;
    }
    const ph = TAU * (this._t + HEAD_LEAD) / SWAY_PERIOD;
    if (this._cur_head != null) {
      const yaw = deg_to_rad(HEAD_YAW_DEG) * sin(ph);
      const roll = deg_to_rad(HEAD_ROLL_DEG) * sin(ph) + wob;
      this._cur_head.rotation = this._head_base.add(new Vector3(deg_to_rad(TALK_NOD_DEG) * this._talk_k, yaw, roll));
    } else {
      this._pivot_3d.rotation = new Vector3(0.0, FACING_YAW + TURN_YAW + deg_to_rad(3.0) * sin(ph), wob * 0.35);
    }
    if (this._cur_arm != null) {
      if (this._pose === "cheer") {
        this._cur_arm.rotation = this._arm_base.add(new Vector3(0.0, 0.0, deg_to_rad(WAVE_DEG) * sin(TAU * this._t / WAVE_PERIOD)));
      } else {
        this._cur_arm.rotation = this._arm_base;
      }
    }
  }

  // ================================================================ 2D art
  /** One TextureRect per pose, filling the rect 1:1; only the current one shows.
   *  Pivot on the dialogue box line, so the wobble tilts her from the waist. */
  _build_sprites() {
    for (const p of POSES) {
      const pose = p;
      if (!ResourceLoader.exists(fmt(SPRITE_PATH, pose))) {
        continue;
      }
      const t = new TextureRect();
      t.name = "Narrator_" + pose;
      t.texture = load(fmt(SPRITE_PATH, pose));
      t.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      t.stretch_mode = TextureRect.STRETCH_KEEP;
      t.size = RECT;
      t.pivot_offset = new Vector2(this._head_px(), (WIN_Y.y - CUT_Y) * PPM);
      t.visible = (pose === "idle");
      this.add_child(t);
      this._sprites[pose] = t;
    }
    this.set_pose("idle");
  }

  // ================================================================ 3D world
  _build_world() {
    const env = new Environment();
    env.background_mode = Environment.BG_CLEAR_COLOR;
    env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR;
    env.ambient_light_color = new Color(1.0, 0.96, 0.9);
    env.ambient_light_energy = 0.5;
    this._cam = new Camera3D();
    this._cam.name = "BustCam";
    this._cam.environment = env;
    this._vp.add_child(this._cam);
    this._cam.current = true;
    // Key + rim kept below clipping: the cream kurta must still shade (at
    // 0.6 + 1.05 + 0.45 the sleeves burnt out to flat white shapes).
    const key = new DirectionalLight3D();
    key.rotation_degrees = new Vector3(-30.0, 25.0, 0.0);
    key.light_energy = 0.85;
    this._vp.add_child(key);
    const rim = new DirectionalLight3D();
    rim.rotation_degrees = new Vector3(-15.0, 160.0, 0.0);
    rim.light_energy = 0.3;
    this._vp.add_child(rim);
    this._pivot_3d = new Node3D();
    this._pivot_3d.name = "Munshi";
    this._vp.add_child(this._pivot_3d);
    this._pivot_3d.rotation = new Vector3(0.0, FACING_YAW + TURN_YAW, 0.0);
    this._pivot_3d.scale = Vector3.ONE.mul(MODEL_SCALE);
    for (const p of POSES) {
      const pose = p;
      const m = this._make_pose(pose);
      this._pivot_3d.add_child(m);
      m.visible = (pose === "idle");
      this._models[pose] = m;
      const h = this._find_part(m, ["head", "Head", "HEAD", "munshi_head"]);
      this._heads[pose] = h;
      this._head_bases[pose] = h != null ? h.rotation : Vector3.ZERO;
      const a = this._find_part(m, ["arm_r", "arm_R", "ArmR", "arm.R"]);
      this._arms[pose] = a;
      this._arm_bases[pose] = a != null ? a.rotation : Vector3.ZERO;
    }
    this.set_pose("idle");
    this._fit_camera();
  }

  /** True when Rani's 3D busts are in the build (the idle one decides). */
  static has_rani_models() {
    return ResourceLoader.exists(Models.DIR + MODEL_PREFIX + "idle.glb");
  }

  _make_pose(pose) {
    let id = MODEL_PREFIX + pose;
    if (!ResourceLoader.exists(Models.DIR + id + ".glb")) {
      id = "munshi_" + pose;
    }
    let m;
    if (ResourceLoader.exists(Models.DIR + id + ".glb")) {
      m = Models.make(id);
    } else {
      m = this._placeholder(pose);
    }
    m.name = pose;
    return m;
  }

  _find_part(root, names) {
    for (const n of names) {
      const f = root.find_child(str(n), true, false);
      if (f instanceof Node3D) {
        return f;
      }
    }
    return null;
  }

  /** Level camera at CAM_Y, CAM_DIST in front of the head; the off-axis
   *  frustum shows exactly WIN_X x WIN_Y at the model's depth (z = 0). */
  _fit_camera() {
    let cx = 0.0;
    const h = dget(this._heads, "idle");
    if (h != null) {
      cx = h.global_position.x;
    }
    const near = 0.5;
    const k = near / CAM_DIST;
    const win = RECT.div(PPM);
    const mid = new Vector2(WIN_X.x + win.x * 0.5, WIN_Y.y - win.y * 0.5);
    this._cam.keep_aspect = Camera3D.KEEP_HEIGHT;
    this._cam.set_frustum(win.y * k, new Vector2(mid.x, mid.y - CAM_Y).mul(k), near, CAM_DIST + 4.0);
    this._cam.position = new Vector3(cx, CAM_Y, CAM_DIST);
    this._cam.rotation = Vector3.ZERO;
  }

  // ================================================================ stand-in
  /** Procedural Munshi-ji until the ART glbs land: round build, cream kurta,
   *  maroon Nehru jacket, white Gandhi topi, thin moustache, red bahi-khata.
   *  Origin at the waist; ~1.5 m tall bust; faces +Z; parts named head / arm_r. */
  _placeholder(pose) {
    const root = new Node3D();
    const kurta = new Color("#EFE6D2");
    const jacket = new Color("#7A1F2B");
    const skin = new Color("#C68A5A");
    const dark = new Color("#2B1B12");
    const cap = new Color("#F7F4EA");
    const khata = new Color("#B3261E");
    const body = new CapsuleMesh();
    body.radius = 0.4;
    body.height = 1.15;
    root.add_child(this._mesh(body, kurta, new Vector3(0.0, 0.32, 0.0)));
    const jk = new CylinderMesh();
    jk.top_radius = 0.38;
    jk.bottom_radius = 0.43;
    jk.height = 0.72;
    root.add_child(this._mesh(jk, jacket, new Vector3(0.0, 0.33, 0.0)));
    const head = new Node3D();
    head.name = "head";
    head.position = new Vector3(0.0, 0.98, 0.0);
    root.add_child(head);
    const hs = new SphereMesh();
    hs.radius = 0.26;
    hs.height = 0.5;
    head.add_child(this._mesh(hs, skin, new Vector3(0.0, 0.2, 0.0)));
    const topi = new BoxMesh();
    topi.size = new Vector3(0.4, 0.13, 0.24);
    head.add_child(this._mesh(topi, cap, new Vector3(0.0, 0.42, -0.02), new Vector3(0.0, 0.0, 6.0)));
    const mo = new BoxMesh();
    mo.size = new Vector3(0.16, 0.025, 0.03);
    head.add_child(this._mesh(mo, dark, new Vector3(0.0, 0.13, 0.245)));
    const eye = new SphereMesh();
    eye.radius = 0.03;
    eye.height = 0.06;
    head.add_child(this._mesh(eye, dark, new Vector3(-0.08, 0.24, 0.225)));
    head.add_child(this._mesh(eye, dark, new Vector3(0.08, 0.24, 0.225)));
    // Arms: pivots at the shoulders; arm_r is screen-left (his right).
    let rot_r = new Vector3(0.0, 0.0, -12.0);
    let rot_l = new Vector3(0.0, 0.0, 12.0);
    switch (pose) {
      case "cheer":
        rot_r = new Vector3(0.0, 0.0, -150.0);
        break;
      case "point":
        rot_r = new Vector3(-80.0, 0.0, -25.0);
        break;
      case "namaste":
        rot_r = new Vector3(-62.0, 0.0, 28.0);
        rot_l = new Vector3(-62.0, 0.0, -28.0);
        break;
      case "worried":
        rot_r = new Vector3(-20.0, 0.0, 160.0);
        rot_l = new Vector3(-20.0, 0.0, -160.0);
        break;
      case "ledger":
        rot_l = new Vector3(-70.0, 0.0, -10.0);
        break;
    }
    root.add_child(this._arm("arm_r", new Vector3(-0.42, 0.72, 0.0), rot_r, jacket, skin));
    root.add_child(this._arm("arm_l", new Vector3(0.42, 0.72, 0.0), rot_l, jacket, skin));
    const book = new BoxMesh();
    book.size = new Vector3(0.3, 0.38, 0.06);
    if (pose === "ledger") {
      root.add_child(this._mesh(book, khata, new Vector3(0.12, 0.5, 0.42), new Vector3(-15.0, 0.0, 8.0)));
    } else {
      root.add_child(this._mesh(book, khata, new Vector3(0.47, 0.22, 0.05), new Vector3(0.0, 0.0, 6.0)));
    }
    return root;
  }

  _arm(arm_name, at, rot_deg, sleeve, skin) {
    const pivot = new Node3D();
    pivot.name = arm_name;
    pivot.position = at;
    pivot.rotation_degrees = rot_deg;
    const cm = new CapsuleMesh();
    cm.radius = 0.1;
    cm.height = 0.6;
    pivot.add_child(this._mesh(cm, sleeve, new Vector3(0.0, -0.27, 0.0)));
    const hand = new SphereMesh();
    hand.radius = 0.09;
    hand.height = 0.18;
    pivot.add_child(this._mesh(hand, skin, new Vector3(0.0, -0.6, 0.0)));
    return pivot;
  }

  _mesh(mesh, color, pos, rot_deg = Vector3.ZERO) {
    const mi = new MeshInstance3D();
    mi.mesh = mesh;
    const mat = new StandardMaterial3D();
    mat.albedo_color = color;
    mat.roughness = 0.85;
    mi.material_override = mat;
    mi.position = pos;
    mi.rotation_degrees = rot_deg;
    mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    return mi;
  }
}

export default MunshiBust;
