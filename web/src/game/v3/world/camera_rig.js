// Port of scripts/v3/world/camera_rig.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node3D, Camera3D, Basis, Transform3D, Vector2, Vector3, Rect2, GObject, Script,
  deg_to_rad, absf, maxf, minf, clampf, lerpf, exp, cos, sin, pow, PI,
  str, float, bool, dget, ne, is_num, is_instance_valid, push_warning,
  Time, ProjectSettings, ResourceLoader, load,
} from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { Layout3 } from './layout3.js';

// v0.3 game camera (spec §5 + critic corrections). Orthographic, rotation
// (−50°, 45°, 0), KEEP_HEIGHT, no roll, no shake. Player zoom (owner request
// 2026-10-21, economy "camera"): pinch / wheel / trackpad magnify via
// WorldInput -> pinch_by() / user_zoom(), anchored on the pinch midpoint or
// the cursor, clamped to zoom_min..zoom_max (x s_game), free play only.
//
// The rig node sits ON THE GROUND (y = 0) at the point shown at screen centre;
// the Camera3D child hangs back along the view axis. Do not rotate or scale the
// rig. Every public position is a WORLD point: it is slid along the view ray
// onto the ground first, so passing a head or counter-top point centres exactly
// that point on screen. Targets are clamped to the Layout3 camera bounds.
//
// Position modes (one at a time):
//   FREE           player drag 1:1 + release inertia (τ 0.2 s), clamped
//   FOLLOW         lerp k=3.3 on a node's head (the ~75 px lead is the lerp lag)
//   FLY            critically damped spring ω=8 (+ optional 0.45 s zoom)
//   SETTLE         lerp k=7 (+ ×1.14 zoom-out over 0.5 s)
//   FOCUS          0.5 s sine in-out pan (+ zoom to FOCUS 0.70)
//   PANEL          0.25 s expo-out pan putting a station at screen (50%, 24%),
//                  no zoom (critic); restore: 0.3 s ease-out to the saved view
//   TRANSFER       1.0 s sine in-out pan with an out-and-in size hop ×1.25
// Size (zoom) runs on its own channel, so a zoom started by one move keeps
// running when the next move starts (e.g. zoom-in after a dialogue, then follow).
//
// move_finished(mode) tags: "fly", "settle", "focus", "panel", "panel_restore",
// "transfer", "zoom" (zoom_to / zoom_by only). FOLLOW never finishes.
//
// Player zoom: allowed in FREE (and over a panel restore, which it cancels,
// like a drag) once the tutorial is done and input is not locked. Pinch is
// applied 1:1 (two-finger pan included); wheel / magnify ease over
// zoom_smooth_s. A scripted move stops it; scripted moves keep their own
// absolute sizes, and a bottom sheet's panel_focus keeps (and its restore
// returns to) the player's zoom. Not saved.
//
// HOME + FLY THERE AND BACK (UX fix A2 / D9, docs/ux_audit/build-contract.md
// §3.3, 2026-10-22): home_point() / HOME are the free-play home framing
// (Main3.home_view() reads home_point()); fly_home() flies there.
// fly_to_and_return(pos, size, hold) shows something (a new station or
// table) and comes back: it saves the view (the first call's, while one is
// pending), flies there, holds hold_s once the fly has ended - counting only
// while no dialogue, panel or popup is open - then flies back to the saved
// view and emits returned(true). A player drag / pinch / wheel / trackpad pan
// (user_moved_at) or any other scripted move (set_free, follow, fly_to,
// settle_on, focus, transfer_to, snap, fly_home) cancels it with
// returned(false); panel_focus / panel_restore / zoom_to / zoom_by do not
// (a sheet opened during the hold restores to the flown view and the hold
// goes on after it closes).

// ------------------------------------------------------------ size presets
// Multipliers of s_game (smaller = closer). Absolute, not relative.
const INTRO = 1.30;
const FOLLOW = 0.877;
const FOCUS = 0.70;
const PANEL = 0.92;
const GAME = 1.00;
// D9 home size (multiple of s_game). 1.10 if the 3.3.2 check passes, else 1.00.
// Measured 2026-10-22 (core_cam probe): at <= 1.12 no HOME_OFFSET within
// +-1.0 m fits the chai, tandoor, both gallas, door and rack in x 60..660 /
// y 460..1100 (door to tandoor spans ~660 px at 1.12), so the D9 fallback.
const HOME = 1.00;
// Home framing offset from galla 1's focus (moved here from Main3;
// Main3.home_view() calls home_point()). Matches Director.GALLA_VIEW_OFFSET.
const HOME_OFFSET = new Vector3(0.4, 0.0, -1.4);
// fly_to_and_return: back within this distance (m) counts as home.
const RETURN_EPS = 0.05;

// ------------------------------------------------------------ geometry
const PITCH_DEG = -50.0;
const YAW_DEG = 45.0;
// Distance from the ground target to the camera along the view axis (m).
// Lighting: keep DirectionalLight3D.directional_shadow_max_distance >= ~45.
const CAM_DISTANCE = 30.0;
// Gameplay ortho size (KEEP_HEIGHT): 9.2 × character height (1.0 m) → a
// character is ~7% of screen height at GAME.
// Integrator: 12.0, not the spec's 9.2. The spec's 9.2 assumes a slim
// character projecting 0.643 x its height; our chibi travellers (big heads)
// project ~0.85 m, so 9.2 drew them at ~9% of screen height and the dhaba
// twice the reference's screen scale. 12.0 puts them at ~7% (ref ~88 px of 1248).
const S_GAME_DEFAULT = 12.0;

// ------------------------------------------------------------ curves (spec §5)
const FOLLOW_K = 3.3;
const FOLLOW_HEAD = 0.95;
const SPRING_OMEGA = 8.0;
const FLY_ZOOM_TIME = 0.45;
// FLY reports "fly" once 98% of the travel is done (0.73 s from rest).
const FLY_DONE_FRACTION = 0.02;
const SETTLE_K = 7.0;
const SETTLE_ZOOM = 1.14;
const SETTLE_ZOOM_TIME = 0.5;
// SETTLE reports "settle" when converged to 1 px, but never later than this.
const SETTLE_MAX_TIME = 0.70;
const FOCUS_TIME = 0.5;
const PANEL_TIME = 0.25;
const PANEL_RESTORE_TIME = 0.3;
const PANEL_SCREEN = new Vector2(0.5, 0.24);
const TRANSFER_TIME = 1.0;
const TRANSFER_HOP = 0.25;
const INERTIA_TAU = 0.2;
// Inertia stops below this screen speed (px/s); with τ 0.2 s a typical fling
// stops in 0.5–0.8 s.
const INERTIA_STOP_PX = 15.0;
// A scripted move counts as arrived within this many screen pixels.
const DONE_PX = 1.0;
// Below this residual (m) a spring / lerp snaps exactly onto its goal.
const REST_EPS = 0.001;
const MAX_DT = 0.1;

// ------------------------------------------------------------ bounds
const LAYOUT3_PATH = 'res://scripts/v3/world/layout3.gd';
// Fallback camera-target bounds (x, z) from the architecture doc.
const DEFAULT_MIN = new Vector2(-3.0, -1.0);
const DEFAULT_MAX = new Vector2(13.0, 19.0);

const Mode = Object.freeze({
  M_FREE: 0, M_FOLLOW: 1, M_FLY: 2, M_SETTLE: 3, M_FOCUS: 4, M_PANEL: 5, M_PANEL_RESTORE: 6, M_TRANSFER: 7,
});
const Ease = Object.freeze({ LINEAR: 0, SINE_IN_OUT: 1, EXPO_OUT: 2, CUBIC_OUT: 3 });
const MODE_NAMES = ['free', 'follow', 'fly', 'settle', 'focus', 'panel', 'panel_restore', 'transfer'];

const Ret = Object.freeze({ NONE: 0, THERE: 1, HOLD: 2, BACK: 3 });

export class CameraRig extends Node3D {
  static INTRO = INTRO;
  static FOLLOW = FOLLOW;
  static FOCUS = FOCUS;
  static PANEL = PANEL;
  static GAME = GAME;
  static HOME = HOME;
  static HOME_OFFSET = HOME_OFFSET;
  static RETURN_EPS = RETURN_EPS;
  static PITCH_DEG = PITCH_DEG;
  static YAW_DEG = YAW_DEG;
  static CAM_DISTANCE = CAM_DISTANCE;
  static S_GAME_DEFAULT = S_GAME_DEFAULT;
  static FOLLOW_K = FOLLOW_K;
  static FOLLOW_HEAD = FOLLOW_HEAD;
  static SPRING_OMEGA = SPRING_OMEGA;
  static FLY_ZOOM_TIME = FLY_ZOOM_TIME;
  static FLY_DONE_FRACTION = FLY_DONE_FRACTION;
  static SETTLE_K = SETTLE_K;
  static SETTLE_ZOOM = SETTLE_ZOOM;
  static SETTLE_ZOOM_TIME = SETTLE_ZOOM_TIME;
  static SETTLE_MAX_TIME = SETTLE_MAX_TIME;
  static FOCUS_TIME = FOCUS_TIME;
  static PANEL_TIME = PANEL_TIME;
  static PANEL_RESTORE_TIME = PANEL_RESTORE_TIME;
  static PANEL_SCREEN = PANEL_SCREEN;
  static TRANSFER_TIME = TRANSFER_TIME;
  static TRANSFER_HOP = TRANSFER_HOP;
  static INERTIA_TAU = INERTIA_TAU;
  static INERTIA_STOP_PX = INERTIA_STOP_PX;
  static DONE_PX = DONE_PX;
  static REST_EPS = REST_EPS;
  static MAX_DT = MAX_DT;
  static LAYOUT3_PATH = LAYOUT3_PATH;
  static DEFAULT_MIN = DEFAULT_MIN;
  static DEFAULT_MAX = DEFAULT_MAX;
  static Mode = Mode;
  static Ease = Ease;
  static MODE_NAMES = MODE_NAMES;
  static Ret = Ret;

  /** The Camera3D child (created in _init, so it exists right after .new()). */
  camera = null;
  /** World units of screen height at GAME. Tune here, not on the Camera3D. */
  _s_game_v = S_GAME_DEFAULT;
  get s_game() { return this._s_game_v; }
  set s_game(v) { this.set_s_game(v); }
  bounds_min = DEFAULT_MIN.copy();
  bounds_max = DEFAULT_MAX.copy();
  clamp_enabled = true;
  make_current_on_ready = true;
  /** 0 = PANEL focus only pans (critic). The ref's tutorial sheet (43.65 s) did
   *  zoom out from FOCUS 0.70 to ~0.9; the director may set this to PANEL for
   *  that step so panel_focus zooms OUT to at least this multiplier (never in). */
  panel_min_size_mult = 0.0;
  /** Tutorial lock: blocks player drags (taps still go through WorldInput). */
  _input_locked_v = false;
  get input_locked() { return this._input_locked_v; }
  set input_locked(v) { this.set_input_locked(v); }
  /** Player zoom limits (multipliers of s_game; economy "camera"). */
  zoom_min = 0.5;
  zoom_max = 1.9;
  zoom_smooth_s = 0.08;
  wheel_step = 1.12;
  /** Debug: allow the player zoom during the tutorial too (zoom test). */
  zoom_in_tutorial = false;
  /** Refs.clock of the last player drag / pinch / wheel / trackpad pan (-1 = never). */
  user_moved_at = -1.0;

  _mode = Mode.M_FREE;
  _pos = Vector3.ZERO;
  _mult = GAME;

  _right = Vector3.RIGHT;
  _up = Vector3.UP;
  _fwd = Vector3.FORWARD;
  /** Ground displacement that shows as 1 world unit of screen-up. */
  _up_ground = Vector3.FORWARD;

  _dragging = false;
  _inertia = Vector3.ZERO;

  _follow_node = null;
  _follow_head = FOLLOW_HEAD;

  _goal = Vector3.ZERO;
  _spring_vel = Vector3.ZERO;
  _move_t = 0.0;
  _move_emitted = false;
  _fly_start_dist = 0.0;
  _fly_zooming = false;

  _tw_from = Vector3.ZERO;
  _tw_to = Vector3.ZERO;
  _tw_dur = 1.0;
  _tw_curve = Ease.SINE_IN_OUT;
  _tr_mult_from = GAME;
  _tr_mult_to = GAME;

  _sz_active = false;
  _sz_from = GAME;
  _sz_to = GAME;
  _sz_t = 0.0;
  _sz_dur = 0.5;
  _sz_curve = Ease.SINE_IN_OUT;
  _sz_tag = '';

  _panel_saved = false;
  _panel_pos = Vector3.ZERO;
  _panel_mult = GAME;

  _pending_zoom = '';
  _pending_move = '';

  _uz_active = false;
  _uz_target = GAME;
  _uz_anchor = Vector2.ZERO;

  _ret = Ret.NONE;
  _ret_pos = Vector3.ZERO;
  _ret_mult = GAME;
  _ret_hold = 0.0;
  /** _begin() from fly_to_and_return's own flies / a panel move: no cancel. */
  _ret_internal = false;

  constructor() {
    super();
    this.add_signals('move_finished', 'returned');
    // move_finished(mode: String)
    // returned(came_back: bool): a fly_to_and_return finished (true: back at the
    // saved view) or was cancelled (false).
    this.name = 'CameraRig';
    const b = Basis.from_euler(new Vector3(deg_to_rad(PITCH_DEG), deg_to_rad(YAW_DEG), 0.0));
    this._right = b.x.copy();
    this._up = b.y.copy();
    this._fwd = b.z.neg();
    this._up_ground = this._up.sub(this._fwd.mul(this._up.y / this._fwd.y));
    this._up_ground.y = 0.0;
    this.camera = new Camera3D();
    this.camera.name = 'Camera3D';
    this.camera.projection = Camera3D.PROJECTION_ORTHOGONAL;
    this.camera.keep_aspect = Camera3D.KEEP_HEIGHT;
    this.camera.near = 0.05;
    this.camera.far = 120.0;
    this.camera.transform = new Transform3D(b, b.z.mul(CAM_DISTANCE));
    this.camera.size = this.s_game * this._mult;
    this.add_child(this.camera);
  }

  _ready() {
    // Run after travellers / sim nodes so FOLLOW reads this frame's position.
    this.process_priority = 100;
    this._load_bounds();
    this._load_zoom_cfg();
    this._pos = this._clamp(this._to_ground(this.global_position));
    this._apply();
    if (this.make_current_on_ready) {
      this.camera.make_current();
    }
  }

  // ================================================================ public API
  /** Stops any scripted move; the camera stays where it is (zoom tweens finish). */
  set_free() {
    this._begin(Mode.M_FREE);
  }

  /** FOLLOW: rig = rig.lerp(head, 1 − exp(−3.3·dt)); the head is the node's
   *  origin + head_height (traveller models are ~1.0 m tall). */
  follow(node, head_height = FOLLOW_HEAD) {
    this._begin(Mode.M_FOLLOW);
    this._follow_node = node;
    this._follow_head = head_height;
  }

  /** SCRIPTED FLY: critically damped spring ω=8 on position. If size_mult > 0
   *  the size tweens to it over 0.45 s (sine in-out), starting together.
   *  Pass the absolute preset (e.g. FOLLOW after an INTRO snap = the ref's ×0.68). */
  fly_to(pos, size_mult = -1.0) {
    this._begin(Mode.M_FLY);
    this._goal = this._clamp(this._to_ground(pos));
    this._spring_vel = Vector3.ZERO;
    this._fly_start_dist = this._pos.distance_to(this._goal);
    this._fly_zooming = size_mult > 0.0;
    if (this._fly_zooming) {
      this._start_zoom(size_mult, FLY_ZOOM_TIME, Ease.SINE_IN_OUT, '');
    }
  }

  /** SETTLE: lerp k=7 onto pos plus a relative zoom (×1.14 out by default; the
   *  galla beat used ×1.12) over 0.5 s, sine in-out. Call it in the frame the
   *  service timer pops. "settle" fires at ~0.5–0.7 s; gate dialogue on it +0.05 s. */
  settle_on(pos, zoom_factor = SETTLE_ZOOM) {
    const base = this._zoom_base();
    this._begin(Mode.M_SETTLE);
    this._goal = this._clamp(this._to_ground(pos));
    if (zoom_factor > 0.0 && absf(zoom_factor - 1.0) > 0.0001) {
      this._start_zoom(base * zoom_factor, SETTLE_ZOOM_TIME, Ease.SINE_IN_OUT, '');
    }
  }

  /** TUTORIAL FOCUS: pan to pos and zoom to size_mult (FOCUS 0.70 = the ref's
   *  1.4× zoom-in from ~0.98) over 0.5 s, ease-in-out. size_mult <= 0 keeps size. */
  focus(pos, size_mult = FOCUS, duration = FOCUS_TIME) {
    this._begin(Mode.M_FOCUS);
    this._start_tween(this._clamp(this._to_ground(pos)), duration, Ease.SINE_IN_OUT);
    if (size_mult > 0.0) {
      this._start_zoom(size_mult, duration, Ease.SINE_IN_OUT, '');
    }
  }

  /** PANEL FOCUS (bottom sheet opened): saves the current view, then pans in
   *  0.25 s (expo-out, ~94% done at 0.1 s) so `pos` (the station's floor anchor)
   *  sits at screen (50%, 24%). No zoom unless panel_min_size_mult is set.
   *  Calling it again while a sheet is open re-targets but keeps the first save.
   *  Full-screen panels must NOT call this (the ref does not move the camera). */
  panel_focus(pos) {
    const had_save = this._panel_saved;
    let save_pos = this._panel_pos;
    let save_mult = this._panel_mult;
    if (!had_save) {
      if (this._mode === Mode.M_PANEL_RESTORE) {
        save_pos = this._tw_to;
      } else {
        save_pos = this._pos;
      }
      save_mult = this._zoom_base();
    }
    let mult = this._zoom_base();
    this._ret_internal = true;
    this._begin(Mode.M_PANEL);
    this._ret_internal = false;
    this._panel_saved = true;
    this._panel_pos = save_pos;
    this._panel_mult = save_mult;
    if (this.panel_min_size_mult > mult) {
      mult = this.panel_min_size_mult;
      this._start_zoom(mult, PANEL_TIME, Ease.EXPO_OUT, '');
    }
    this._start_tween(this._clamp(this._anchor_target(pos, PANEL_SCREEN, mult)), PANEL_TIME, Ease.EXPO_OUT);
  }

  /** PANEL RESTORE (bottom sheet closed): back to the saved view in 0.3 s,
   *  ease-out. Returns false (and does nothing, no signal) when another move
   *  took over since panel_focus — e.g. the tutorial's transfer to the galla —
   *  so UiRoot can always call it on close regardless of call order. */
  panel_restore() {
    if (!this._panel_saved) {
      return false;
    }
    const to = this._panel_pos;
    const m = this._panel_mult;
    this._ret_internal = true;
    this._begin(Mode.M_PANEL_RESTORE);
    this._ret_internal = false;
    this._start_tween(to, PANEL_RESTORE_TIME, Ease.CUBIC_OUT);
    if (absf(m - this._zoom_base()) > 0.0001) {
      this._start_zoom(m, PANEL_RESTORE_TIME, Ease.CUBIC_OUT, '');
    }
    return true;
  }

  /** True while a bottom-sheet view is saved (panel_restore would act). */
  has_panel_save() {
    return this._panel_saved;
  }

  // ---------------------------------------------------------------- home + fly and return
  /** Free-play home framing: galla 1's focus + HOME_OFFSET (a ground point). */
  static home_point() {
    return Layout3.galla_focus(0).add(HOME_OFFSET);
  }

  /** Home zoom (multiple of s_game). */
  home_size() {
    return HOME;
  }

  /** Flies to the home framing at HOME (a public move: cancels a pending return). */
  fly_home() {
    this.fly_to(CameraRig.home_point(), HOME);
  }

  /** Home point on screen with `margin_px` (negative = a little off-screen still counts). */
  is_home_in_view(margin_px = -120.0) {
    return this.is_on_screen(CameraRig.home_point(), margin_px);
  }

  /** Shows `pos`, holds `hold_s` (only while no dialogue, panel or popup is
   *  open) once the fly has ended, then flies back to the view saved by the
   *  first pending call and emits returned(true). size_mult <= 0 keeps the size. */
  fly_to_and_return(pos, size_mult = -1.0, hold_s = 2.5) {
    if (this._ret === Ret.NONE) {
      this._ret_pos = this._mode === Mode.M_PANEL_RESTORE ? this._tw_to : this._pos;
      this._ret_mult = this._zoom_base();
    }
    this._ret_hold = maxf(0.0, hold_s);
    this._ret_internal = true;
    this.fly_to(pos, size_mult);
    this._ret_internal = false;
    this._ret = Ret.THERE;
  }

  /** Drops a pending return (emits returned(false) if one was pending). */
  cancel_return() {
    if (this._ret === Ret.NONE) {
      return;
    }
    this._ret = Ret.NONE;
    this.returned.emit(false);
  }

  has_pending_return() {
    return this._ret !== Ret.NONE;
  }

  /** The player moved the view after Refs.clock `t`. */
  user_moved_since(t) {
    return this.user_moved_at > t;
  }

  /** TUTORIAL TRANSFER (station → galla): 1.0 s sine in-out pan; size rises to
   *  ×1.25 at mid-flight and comes back down to size_mult (<= 0: the start size). */
  transfer_to(pos, size_mult = -1.0, duration = TRANSFER_TIME) {
    const end_mult = size_mult > 0.0 ? size_mult : this._zoom_base();
    this._begin(Mode.M_TRANSFER);
    this._sz_active = false;
    this._sz_tag = '';
    this._tr_mult_from = this._mult;
    this._tr_mult_to = end_mult;
    this._start_tween(this._clamp(this._to_ground(pos)), duration, Ease.SINE_IN_OUT);
  }

  /** Instant jump (intro overview, debug). size_mult <= 0 keeps the size. */
  snap(pos, size_mult = -1.0) {
    this._begin(Mode.M_FREE);
    this._pos = this._clamp(this._to_ground(pos));
    if (size_mult > 0.0) {
      this._sz_active = false;
      this._sz_tag = '';
      this._mult = size_mult;
    }
    this._apply();
  }

  /** Zoom only (position mode untouched): tween to an absolute multiplier.
   *  Emits move_finished("zoom") at the end; duration <= 0 is instant, no signal. */
  zoom_to(size_mult, duration = SETTLE_ZOOM_TIME) {
    if (size_mult <= 0.0) {
      return;
    }
    if (this._mode === Mode.M_TRANSFER) {
      this._tr_mult_to = size_mult;
      return;
    }
    if (duration <= 0.0) {
      this._sz_active = false;
      this._sz_tag = '';
      this._mult = size_mult;
      this._apply();
      return;
    }
    this._start_zoom(size_mult, duration, Ease.SINE_IN_OUT, 'zoom');
  }

  /** Relative zoom: factor > 1 zooms out (×1.14 settle), < 1 zooms in
   *  (use 1.0 / 1.14 after a pause dialogue is dismissed). */
  zoom_by(factor, duration = SETTLE_ZOOM_TIME) {
    this.zoom_to(this._zoom_base() * factor, duration);
  }

  set_bounds(lo, hi) {
    this.bounds_min = new Vector2(minf(lo.x, hi.x), minf(lo.y, hi.y));
    this.bounds_max = new Vector2(maxf(lo.x, hi.x), maxf(lo.y, hi.y));
    this._pos = this._clamp(this._pos);
    if (this._mode === Mode.M_FREE) {
      this._apply();
    }
  }

  set_s_game(v) {
    this._s_game_v = maxf(v, 0.01);
    this._apply_size();
  }

  set_input_locked(v) {
    this._input_locked_v = v;
    if (v) {
      this._dragging = false;
      this._inertia = Vector3.ZERO;
      this._uz_active = false;
    }
  }

  // ---------------------------------------------------------------- player zoom
  /** True when the player may zoom now (free play, unlocked, no scripted move). */
  can_user_zoom() {
    if (this.input_locked) {
      return false;
    }
    if (this._mode !== Mode.M_FREE && this._mode !== Mode.M_PANEL_RESTORE) {
      return false;
    }
    return this.zoom_in_tutorial || Game.is_tutorial_done();
  }

  /** Wheel / magnify: multiply the size by `factor` (> 1 zooms out) keeping the
   *  ground under `anchor` (viewport px) there; eased over zoom_smooth_s. */
  user_zoom(factor, anchor) {
    if (factor <= 0.0 || !this._user_take()) {
      return false;
    }
    this._note_user_move();
    const base = this._uz_active ? this._uz_target : this._mult;
    this._uz_target = clampf(base * factor, this.zoom_min, this.zoom_max);
    this._uz_anchor = anchor.copy();
    this._uz_active = true;
    if (this.zoom_smooth_s <= 0.0) {
      this._set_mult_anchored(this._uz_target, anchor);
      this._uz_active = false;
    }
    return true;
  }

  /** Pinch step (applied at once, 1:1 with the fingers): the midpoint moved by
   *  `mid_delta` px (two-finger pan: the ground follows it), then the size is
   *  multiplied by `factor` (old finger distance / new) about the midpoint. */
  pinch_by(factor, mid, mid_delta) {
    if (factor <= 0.0 || !this._user_take()) {
      return false;
    }
    this._note_user_move();
    this._uz_active = false;
    this._pos = this._clamp(this._pos.add(this._pan_delta(mid_delta)));
    this._set_mult_anchored(clampf(this._mult * factor, this.zoom_min, this.zoom_max), mid);
    return true;
  }

  /** Trackpad two-finger scroll: pans like a drag of -delta px. */
  pan_gesture(delta_px) {
    if (!this._user_take()) {
      return false;
    }
    this._note_user_move();
    this._pos = this._clamp(this._pos.add(this._pan_delta(delta_px.neg())));
    this._apply();
    return true;
  }

  is_user_zooming() {
    return this._uz_active;
  }

  /** Common start of a player zoom / pan: takes the camera into FREE (an open
   *  sheet's restore is dropped, as a drag does), stops inertia and a scripted
   *  size tween (its "zoom" tag still fires). */
  _user_take() {
    if (!this.can_user_zoom()) {
      return false;
    }
    this._mode = Mode.M_FREE;
    this._panel_saved = false;
    this._inertia = Vector3.ZERO;
    if (this._sz_active) {
      this._sz_active = false;
      if (this._sz_tag !== '') {
        this._pending_zoom = this._sz_tag;
        this._sz_tag = '';
      }
    }
    return true;
  }

  /** A player drag / pinch / wheel / trackpad pan: stamps user_moved_at and
   *  cancels a pending fly_to_and_return. */
  _note_user_move() {
    this.user_moved_at = this._clock();
    this.cancel_return();
  }

  /** Sets the size multiplier keeping the ground point under viewport point `a`. */
  _set_mult_anchored(m, a) {
    const u0 = this._upp();
    this._mult = m;
    const u1 = this._upp();
    const vp = this._vp_size();
    const v = this._right.mul(a.x - vp.x * 0.5).sub(this._up_ground.mul(a.y - vp.y * 0.5));
    this._pos = this._clamp(this._pos.add(v.mul(u0 - u1)));
    this._apply();
  }

  _update_user_zoom(dt) {
    if (!this._uz_active) {
      return;
    }
    if (this._mode !== Mode.M_FREE) {
      this._uz_active = false;
      return;
    }
    const k = 1.0 - exp(-dt / maxf(0.001, this.zoom_smooth_s));
    let m = lerpf(this._mult, this._uz_target, k);
    if (absf(m - this._uz_target) < 0.0005) {
      m = this._uz_target;
      this._uz_active = false;
    }
    this._set_mult_anchored(m, this._uz_anchor);
  }

  _load_zoom_cfg() {
    const c = Game.camera_cfg();
    this.zoom_min = maxf(0.1, float(dget(c, 'zoom_min', this.zoom_min)));
    this.zoom_max = maxf(this.zoom_min, float(dget(c, 'zoom_max', this.zoom_max)));
    this.zoom_smooth_s = maxf(0.0, float(dget(c, 'zoom_smooth_s', this.zoom_smooth_s)));
    this.wheel_step = maxf(1.001, float(dget(c, 'wheel_step', this.wheel_step)));
  }

  // ---------------------------------------------------------------- drag (WorldInput)
  /** Called by WorldInput once a press moves past the tap slop. Returns false
   *  (drag ignored) while input_locked or while a scripted move is running;
   *  only FREE and an in-progress panel restore can be grabbed. */
  drag_begin() {
    if (this.input_locked) {
      return false;
    }
    // A player drag cancels a pending fly-there-and-back even while the fly
    // is still running (the drag itself waits for FREE, as before).
    this._note_user_move();
    if (this._mode !== Mode.M_FREE && this._mode !== Mode.M_PANEL_RESTORE) {
      return false;
    }
    this._mode = Mode.M_FREE;
    this._panel_saved = false;
    this._dragging = true;
    this._inertia = Vector3.ZERO;
    return true;
  }

  /** 1:1 pan: the ground under the finger stays under the finger.
   *  screen_delta is the finger movement in viewport pixels since the last call. */
  drag_by(screen_delta) {
    if (!this._dragging) {
      return;
    }
    this._pos = this._clamp(this._pos.add(this._pan_delta(screen_delta)));
    this._apply();
  }

  /** Finger lifted: screen_velocity (finger px/s) becomes exponential inertia. */
  drag_end(screen_velocity) {
    if (!this._dragging) {
      return;
    }
    this._dragging = false;
    let v = this._pan_delta(screen_velocity);
    if (v.length() < INERTIA_STOP_PX * this._upp()) { // lint-ok: str-length
      v = Vector3.ZERO;
    }
    this._inertia = v;
  }

  /** OS-cancelled touch / focus loss: stop dead, no inertia. */
  drag_cancel() {
    this._dragging = false;
    this._inertia = Vector3.ZERO;
  }

  /** A new press catches a gliding camera. */
  stop_inertia() {
    this._inertia = Vector3.ZERO;
  }

  is_dragging() {
    return this._dragging;
  }

  // ---------------------------------------------------------------- queries
  get_camera() {
    return this.camera;
  }

  mode_name() {
    return str(MODE_NAMES[this._mode]);
  }

  /** True while anything moves the view (scripted move, drag, inertia or an
   *  easing player zoom). */
  is_busy() {
    return this._mode !== Mode.M_FREE || this._dragging || ne(this._inertia, Vector3.ZERO) || this._uz_active;
  }

  get_size_mult() {
    return this._mult;
  }

  /** The ground point currently at screen centre. */
  target_point() {
    return this._pos.copy();
  }

  world_units_per_pixel() {
    return this._upp();
  }

  unproject(world_pos) {
    return this.camera.unproject_position(world_pos);
  }

  /** Ground-plane (y = 0) point under a viewport position. */
  screen_to_ground(screen_pos) {
    if (this.camera == null || !this.camera.is_inside_tree()) {
      return this._pos.copy();
    }
    const o = this.camera.project_ray_origin(screen_pos);
    const n = this.camera.project_ray_normal(screen_pos);
    if (absf(n.y) < 0.0001) {
      return this._pos.copy();
    }
    return o.add(n.mul(-o.y / n.y));
  }

  is_on_screen(world_pos, margin_px = 0.0) {
    if (!this.camera.is_inside_tree()) {
      return false;
    }
    const vp = this._vp_size();
    const p = this.camera.unproject_position(world_pos);
    return p.x >= margin_px && p.y >= margin_px && p.x <= vp.x - margin_px && p.y <= vp.y - margin_px;
  }

  // ================================================================ update
  _process(delta) {
    const dt = minf(delta, MAX_DT);
    if (dt <= 0.0) {
      return;
    }
    this._update_size(dt);
    switch (this._mode) {
      case Mode.M_FREE:
        this._update_free(dt);
        this._update_user_zoom(dt);
        break;
      case Mode.M_FOLLOW:
        this._update_follow(dt);
        break;
      case Mode.M_FLY:
        this._update_fly(dt);
        break;
      case Mode.M_SETTLE:
        this._update_settle(dt);
        break;
      default:
        this._update_tween(dt);
        break;
    }
    this._apply();
    this._update_return(dt);
    if (this._pending_zoom !== '') {
      const z = this._pending_zoom;
      this._pending_zoom = '';
      this.move_finished.emit(z);
    }
    if (this._pending_move !== '') {
      const m = this._pending_move;
      this._pending_move = '';
      this.move_finished.emit(m);
    }
  }

  /** fly_to_and_return: THERE (flying) -> HOLD once the fly has arrived (its
   *  "fly" finish, 98 % of the travel: the spring's last 2 % settles during the
   *  hold) -> BACK (internal fly to the saved view) -> returned(true) once within
   *  RETURN_EPS of it. A panel move in between pauses the hold (a sheet's
   *  restore lands on the flown view); a sheet opened on the way back makes it
   *  fly back again after the sheet closes. */
  _update_return(dt) {
    switch (this._ret) {
      case Ret.THERE:
        if (this._arrived()) {
          this._ret = Ret.HOLD;
        }
        break;
      case Ret.HOLD:
        if (!this._arrived() || this._ui_blocking()) {
          return;
        }
        this._ret_hold -= dt;
        if (this._ret_hold > 0.0) {
          return;
        }
        this._ret_internal = true;
        this.fly_to(this._ret_pos, this._ret_mult);
        this._ret_internal = false;
        this._ret = Ret.BACK;
        break;
      case Ret.BACK:
        if (this._mode === Mode.M_FLY && !this._move_emitted) {
          return;
        }
        if (this._arrived() && this._pos.distance_to(this._clamp(this._to_ground(this._ret_pos))) <= RETURN_EPS) {
          this._ret = Ret.NONE;
          this.returned.emit(true);
        } else if (this._mode !== Mode.M_FLY) {
          // Interrupted on the way back (a sheet): fly back again after it.
          this._ret = Ret.HOLD;
          this._ret_hold = 0.0;
        }
        break;
    }
  }

  /** The view is at rest or in the last 2 % of a fly (no drag, no panel move). */
  _arrived() {
    if (this._dragging) {
      return false;
    }
    return this._mode === Mode.M_FREE || (this._mode === Mode.M_FLY && this._move_emitted);
  }

  /** A dialogue box, panel or popup is open (the hold waits for it). */
  _ui_blocking() {
    const refs = this._refs();
    if (refs == null) {
      return false;
    }
    const dlg = refs.get('dialogue');
    if (is_instance_valid(dlg) && dlg instanceof GObject && dlg.has_method('is_open') && bool(dlg.call('is_open'))) {
      return true;
    }
    const ui = refs.get('ui');
    if (is_instance_valid(ui) && ui instanceof GObject && ui.has_method('is_any_open') && bool(ui.call('is_any_open'))) {
      return true;
    }
    return false;
  }

  _refs() {
    if (!this.is_inside_tree()) {
      return null;
    }
    return this.get_node_or_null('/root/Refs');
  }

  _clock() {
    const refs = this._refs();
    if (refs != null) {
      const c = refs.get('clock');
      if (is_num(c)) {
        return c;
      }
    }
    return float(Time.get_ticks_msec()) / 1000.0;
  }

  _update_size(dt) {
    if (!this._sz_active) {
      return;
    }
    this._sz_t += dt;
    const u = clampf(this._sz_t / this._sz_dur, 0.0, 1.0);
    this._mult = lerpf(this._sz_from, this._sz_to, this._ease(this._sz_curve, u));
    if (u >= 1.0) {
      this._sz_active = false;
      this._mult = this._sz_to;
      if (this._sz_tag !== '') {
        this._pending_zoom = this._sz_tag;
        this._sz_tag = '';
      }
    }
  }

  _update_free(dt) {
    if (this._dragging || !ne(this._inertia, Vector3.ZERO)) {
      return;
    }
    const p = this._pos.add(this._inertia.mul(dt));
    this._inertia = this._inertia.mul(exp(-dt / INERTIA_TAU));
    const c = this._clamp(p);
    if (c.x !== p.x) {
      this._inertia.x = 0.0;
    }
    if (c.z !== p.z) {
      this._inertia.z = 0.0;
    }
    this._pos = c;
    if (this._inertia.length() < INERTIA_STOP_PX * this._upp()) { // lint-ok: str-length
      this._inertia = Vector3.ZERO;
    }
  }

  _update_follow(dt) {
    if (!is_instance_valid(this._follow_node) || !this._follow_node.is_inside_tree()) {
      this._follow_node = null;
      this._mode = Mode.M_FREE;
      return;
    }
    const head = this._follow_node.global_position;
    head.y += this._follow_head;
    const g = this._clamp(this._to_ground(head));
    this._pos = this._pos.lerp(g, 1.0 - exp(-FOLLOW_K * dt));
  }

  /** Exact step of a critically damped spring (stable for any dt):
   *  e(t) = (e0 + (v0 + ω e0) t) e^(−ωt),  v(t) = (v0 − ω (v0 + ω e0) t) e^(−ωt). */
  _update_fly(dt) {
    this._move_t += dt;
    const e = this._pos.sub(this._goal);
    const w = SPRING_OMEGA;
    const k = exp(-w * dt);
    const c1 = this._spring_vel.add(e.mul(w));
    const e1 = e.add(c1.mul(dt)).mul(k);
    this._spring_vel = this._spring_vel.sub(c1.mul(w * dt)).mul(k);
    this._pos = this._goal.add(e1);
    const err = e1.length(); // lint-ok: str-length
    if (!this._move_emitted) {
      const zoom_ok = (!this._fly_zooming) || this._move_t >= FLY_ZOOM_TIME;
      if (zoom_ok && err <= maxf(this._fly_start_dist * FLY_DONE_FRACTION, DONE_PX * this._upp())) {
        this._move_emitted = true;
        this._pending_move = 'fly';
      }
    }
    if (this._move_emitted && err < REST_EPS && this._spring_vel.length() < REST_EPS * 10.0) { // lint-ok: str-length
      this._pos = this._goal.copy();
      this._spring_vel = Vector3.ZERO;
      this._mode = Mode.M_FREE;
    }
  }

  _update_settle(dt) {
    this._move_t += dt;
    this._pos = this._pos.lerp(this._goal, 1.0 - exp(-SETTLE_K * dt));
    const err = this._pos.distance_to(this._goal);
    if (!this._move_emitted && this._move_t >= SETTLE_ZOOM_TIME
        && (err <= DONE_PX * this._upp() || this._move_t >= SETTLE_MAX_TIME)) {
      this._move_emitted = true;
      this._pending_move = 'settle';
    }
    if (this._move_emitted && err < REST_EPS) {
      this._pos = this._goal.copy();
      this._mode = Mode.M_FREE;
    }
  }

  /** FOCUS / PANEL / PANEL_RESTORE / TRANSFER: fixed-duration eased pans. */
  _update_tween(dt) {
    this._move_t += dt;
    const u = clampf(this._move_t / this._tw_dur, 0.0, 1.0);
    const e = this._ease(this._tw_curve, u);
    this._pos = this._tw_from.lerp(this._tw_to, e);
    const transfer = this._mode === Mode.M_TRANSFER;
    if (transfer) {
      this._mult = lerpf(this._tr_mult_from, this._tr_mult_to, e) * (1.0 + TRANSFER_HOP * sin(PI * u));
    }
    if (u >= 1.0) {
      this._pos = this._tw_to.copy();
      if (transfer) {
        this._mult = this._tr_mult_to;
      }
      this._pending_move = str(MODE_NAMES[this._mode]);
      this._mode = Mode.M_FREE;
    }
  }

  // ================================================================ helpers
  _begin(mode) {
    if (!this._ret_internal) {
      this.cancel_return();
    }
    if (this._mode === Mode.M_TRANSFER && absf(this._mult - this._tr_mult_to) > 0.0001) {
      // Interrupted mid-hop: ease the size back instead of freezing it there.
      // (Moves that set their own size start their zoom after this.)
      this._start_zoom(this._tr_mult_to, PANEL_RESTORE_TIME, Ease.SINE_IN_OUT, '');
    }
    this._mode = mode;
    this._dragging = false;
    this._inertia = Vector3.ZERO;
    this._uz_active = false;
    this._follow_node = null;
    this._spring_vel = Vector3.ZERO;
    this._move_t = 0.0;
    this._move_emitted = false;
    this._fly_zooming = false;
    this._panel_saved = false;
  }

  _start_tween(to, duration, curve) {
    this._tw_from = this._pos.copy();
    this._tw_to = to.copy();
    this._tw_dur = maxf(duration, 0.001);
    this._tw_curve = curve;
    this._move_t = 0.0;
  }

  _start_zoom(to_mult, duration, curve, tag) {
    this._sz_active = true;
    this._sz_from = this._mult;
    this._sz_to = to_mult;
    this._sz_t = 0.0;
    this._sz_dur = maxf(duration, 0.001);
    this._sz_curve = curve;
    this._sz_tag = tag;
  }

  /** The size the view is heading to (ignores the transfer hop). */
  _zoom_base() {
    if (this._mode === Mode.M_TRANSFER) {
      return this._tr_mult_to;
    }
    if (this._sz_active) {
      return this._sz_to;
    }
    return this._mult;
  }

  _ease(curve, u) {
    switch (curve) {
      case Ease.SINE_IN_OUT:
        return 0.5 - 0.5 * cos(PI * u);
      case Ease.EXPO_OUT:
        if (u >= 1.0) {
          return 1.0;
        }
        return 1.0 - pow(2.0, -10.0 * u);
      case Ease.CUBIC_OUT: {
        const v = 1.0 - u;
        return 1.0 - v * v * v;
      }
    }
    return u;
  }

  /** Slides a world point along the view ray onto y = 0 (same screen position). */
  _to_ground(p) {
    const t = -p.y / this._fwd.y;
    return new Vector3(p.x + this._fwd.x * t, 0.0, p.z + this._fwd.z * t);
  }

  _clamp(p) {
    if (!this.clamp_enabled) {
      return new Vector3(p.x, 0.0, p.z);
    }
    return new Vector3(clampf(p.x, this.bounds_min.x, this.bounds_max.x), 0.0, clampf(p.z, this.bounds_min.y, this.bounds_max.y));
  }

  /** Ground target that shows world point `pos` at screen fraction `frac`
   *  (0,0 = top-left) at size multiplier `mult`. */
  _anchor_target(pos, frac, mult) {
    const vp = this._vp_size();
    const h = this.s_game * mult;
    const w = h * vp.x / vp.y;
    const off_r = (frac.x - 0.5) * w;
    const off_u = (0.5 - frac.y) * h;
    return this._to_ground(pos.sub(this._right.mul(off_r)).sub(this._up.mul(off_u)));
  }

  /** Rig displacement for a finger movement of `d` pixels (content follows finger). */
  _pan_delta(d) {
    return this._up_ground.mul(d.y).sub(this._right.mul(d.x)).mul(this._upp());
  }

  _upp() {
    return this.s_game * this._mult / this._vp_size().y;
  }

  _vp_size() {
    if (this.is_inside_tree()) {
      const s = this.get_viewport().get_visible_rect().size;
      if (s.x > 0.0 && s.y > 0.0) {
        return s;
      }
    }
    return new Vector2(720.0, 1280.0);
  }

  _apply() {
    if (this.is_inside_tree()) {
      this.global_position = this._pos;
    } else {
      this.position = this._pos;
    }
    this._apply_size();
  }

  _apply_size() {
    if (this.camera == null) {
      return;
    }
    const s = this.s_game * this._mult;
    if (this.camera.size !== s) {
      this.camera.size = s;
    }
  }

  /** Reads the camera-target bounds from Layout3 by name, without a hard compile
   *  dependency. Expected: Layout3.CAM_MIN / CAM_MAX (Vector2 x,z). Also accepts
   *  CAM_BOUNDS_MIN / CAM_BOUNDS_MAX (Vector2 or Vector3) or a Rect2 CAM_BOUNDS.
   *  Falls back to x −3..13, z −1..19. */
  _load_bounds() {
    let path = LAYOUT3_PATH;
    for (const entry of ProjectSettings.get_global_class_list()) {
      if (str(dget(entry, 'class', '')) === 'Layout3') {
        path = str(dget(entry, 'path', path));
        break;
      }
    }
    if (!ResourceLoader.exists(path)) {
      push_warning('CameraRig: Layout3 not found, using default camera bounds');
      return;
    }
    const loaded = load(path);
    const scr = loaded instanceof Script ? loaded : null;
    if (scr == null) {
      return;
    }
    const m = scr.get_script_constant_map();
    if (this._try_bounds(dget(m, 'CAM_MIN'), dget(m, 'CAM_MAX'))) {
      return;
    }
    if (this._try_bounds(dget(m, 'CAM_BOUNDS_MIN'), dget(m, 'CAM_BOUNDS_MAX'))) {
      return;
    }
    const r = dget(m, 'CAM_BOUNDS');
    if (r instanceof Rect2) {
      const rect = r;
      this.set_bounds(rect.position, rect.end);
      return;
    }
    push_warning('CameraRig: Layout3 has no CAM_MIN/CAM_MAX, using default camera bounds');
  }

  _try_bounds(a, b) {
    if (a instanceof Vector2 && b instanceof Vector2) {
      const a2 = a;
      const b2 = b;
      this.set_bounds(a2, b2);
      return true;
    }
    if (a instanceof Vector3 && b instanceof Vector3) {
      const a3 = a;
      const b3 = b;
      this.set_bounds(new Vector2(a3.x, a3.z), new Vector2(b3.x, b3.z));
      return true;
    }
    return false;
  }
}

export default CameraRig;
