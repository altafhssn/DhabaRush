// Port of scripts/v3/world/world_input.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node, Vector2, Vector3, RID, PhysicsRayQueryParameters3D, CollisionObject3D,
  InputEventScreenTouch, InputEventScreenDrag, InputEventMagnifyGesture, InputEventPanGesture,
  InputEventMouseButton, MOUSE_BUTTON_WHEEL_UP, MOUSE_BUTTON_WHEEL_DOWN,
  NOTIFICATION_APPLICATION_FOCUS_OUT, NOTIFICATION_APPLICATION_PAUSED, NOTIFICATION_WM_WINDOW_FOCUS_OUT,
  Engine, Time, maxf, clampf, pow, float, str, fmt,
  dget, dhas, derase, dsize, dempty, dclear, dkeys, is_instance_valid,
} from '../../../gd/index.js';
import { CameraRig } from './camera_rig.js';

// v0.3 world touch input: tap vs drag on the 3D world (spec §5, architecture
// CAMERA / INPUT). Uses _unhandled_input, so UI Controls that stop the touch
// (mouse_filter STOP) always win; full-screen UI containers must use IGNORE.
//
// - Tap: press + release of finger 0 within the slop (14 px at 720 px width),
//   no second finger, not cancelled. Raycasts Area3D tap targets that carry a
//   `tap_id` meta ("station:chai", "galla", "ad_bubble", "tandoor_slab", ...)
//   and emits tapped(tap_id, area_global_position). Misses emit tapped_nothing.
// - Drag: past the slop, finger 0 pans the CameraRig 1:1; on release the
//   finger velocity (last 100 ms) becomes inertia. Ignored while
//   camera.input_locked or while the camera runs a scripted move.
// - Pinch (owner request 2026-10-21): a second finger turns the gesture into
//   a pinch: a drag in progress stops dead (no inertia), the gesture can no
//   longer tap, and every finger move zooms the camera by the finger
//   distance ratio about the midpoint (CameraRig.pinch_by, two-finger pan
//   included). After a pinch the remaining finger does nothing until every
//   finger is up (no drag-pan jump, no tap).
// - Desktop: mouse wheel (CameraRig.wheel_step per notch) and the trackpad
//   magnify gesture zoom about the cursor; trackpad two-finger scroll pans.
// - OS-cancelled touches (event.canceled), focus loss and app pause abort the
//   gesture: no tap, no inertia.
// Mouse buttons / motion are ignored (desktop uses emulate_touch_from_mouse).

// Tap slop at a 720 px wide viewport; scales with the visible width.
const TAP_SLOP_PX = 14.0;
const BASE_WIDTH = 720.0;
// Release velocity is measured over the last 100 ms of finger motion…
const VEL_WINDOW_US = 100000;
// …and is zero if the finger rested this long before lifting.
const STILL_US = 80000;
const MAX_FLING_PX = 3500.0;
const RAY_LENGTH = 400.0;
const MAX_PICK_TRIES = 6;
const SAMPLES = 8;
// Trackpad two-finger scroll: viewport px of pan per gesture delta unit.
const PAN_GESTURE_PX = 6.0;

export class WorldInput extends Node {
  static TAP_SLOP_PX = TAP_SLOP_PX;
  static BASE_WIDTH = BASE_WIDTH;
  static VEL_WINDOW_US = VEL_WINDOW_US;
  static STILL_US = STILL_US;
  static MAX_FLING_PX = MAX_FLING_PX;
  static RAY_LENGTH = RAY_LENGTH;
  static MAX_PICK_TRIES = MAX_PICK_TRIES;
  static SAMPLES = SAMPLES;
  static PAN_GESTURE_PX = PAN_GESTURE_PX;

  /** Set by the integrator; if null it is looked up from the Refs autoload. */
  camera_rig = null;
  /** Master switch (e.g. while an ad plays). Turning it off aborts the gesture. */
  _enabled_v = true;
  get enabled() { return this._enabled_v; }
  set enabled(v) { this.set_enabled(v); }
  taps_enabled = true;
  /** Physics layers searched for tap targets. */
  tap_mask = 0xFFFFFFFF;

  /** Debug / tutorial helpers: the last tap's screen position and ray hit point. */
  last_tap_screen = Vector2.ZERO;
  last_hit_point = Vector3.ZERO;

  _down = false;
  _dragging = false;
  _no_tap = false;
  _start = Vector2.ZERO;
  _last = Vector2.ZERO;
  _s_pos = [];
  _s_us = [];
  _s_count = 0;
  _s_head = 0;
  _ray = null;
  _exclude = [];
  /** Touches down (index -> viewport position) and the pinch state. */
  _touches = new Map();
  _pinching = false;
  _pinch_lock = false;
  _p_dist = 0.0;
  _p_mid = Vector2.ZERO;
  _last_gesture = '';

  constructor() {
    super();
    this.add_signals('tapped', 'tapped_nothing', 'drag_started', 'drag_ended', 'pinch_started', 'pinch_ended');
    // tapped(tap_id: String, world_pos: Vector3)
    // tapped_nothing(screen_pos: Vector2)
  }

  _ready() {
    this._s_pos.resize(SAMPLES);
    this._s_us.resize(SAMPLES);
    this._ray = new PhysicsRayQueryParameters3D();
    this._ray.collide_with_areas = true;
    this._ray.collide_with_bodies = false;
    this._ray.hit_from_inside = true;
  }

  set_enabled(v) {
    this._enabled_v = v;
    if (!v) {
      this._abort();
    }
  }

  /** Tap id under a viewport position ("" if none). Does not emit anything. */
  pick_at(screen_pos) {
    const co = this._pick(screen_pos);
    if (co == null) {
      return '';
    }
    return str(co.get_meta('tap_id'));
  }

  /** Aborts the current gesture (no tap, no inertia). Safe to call any time. */
  cancel_gesture() {
    this._abort();
  }

  is_touching() {
    return this._down || !dempty(this._touches);
  }

  is_pinching() {
    return this._pinching;
  }

  // ================================================================ input
  _unhandled_input(event) {
    if (event instanceof InputEventScreenTouch) {
      this._on_touch(event);
    } else if (event instanceof InputEventScreenDrag) {
      this._on_drag(event);
    } else if (event instanceof InputEventMagnifyGesture) {
      const mg = event;
      if (this._gesture_dup(fmt('m%s|%s', mg.factor, mg.position))) {
        return;
      }
      const rig = this._rig();
      if (this.enabled && rig != null && mg.factor > 0.0 && rig.user_zoom(1.0 / mg.factor, mg.position)) {
        this.get_viewport().set_input_as_handled();
      }
    } else if (event instanceof InputEventPanGesture) {
      const pg = event;
      if (this._gesture_dup(fmt('p%s|%s', pg.delta, pg.position))) {
        return;
      }
      const rig = this._rig();
      if (this.enabled && rig != null && !this._down && rig.pan_gesture(pg.delta.mul(PAN_GESTURE_PX))) {
        this.get_viewport().set_input_as_handled();
      }
    } else if (event instanceof InputEventMouseButton) {
      const mb = event;
      if (!mb.pressed || (mb.button_index !== MOUSE_BUTTON_WHEEL_UP && mb.button_index !== MOUSE_BUTTON_WHEEL_DOWN)) {
        return;
      }
      const rig = this._rig();
      if (!this.enabled || rig == null) {
        return;
      }
      const notches = mb.factor > 0.0 ? mb.factor : 1.0;
      let f = pow(rig.wheel_step, notches);
      if (mb.button_index === MOUSE_BUTTON_WHEEL_UP) {
        f = 1.0 / f;
      }
      if (rig.user_zoom(f, mb.position)) {
        this.get_viewport().set_input_as_handled();
      }
    }
  }

  /** Godot 4.7 delivers a gesture parsed through Input twice in the same
   *  frame (two event objects, checked with a bare probe project): the second
   *  copy of an identical gesture in one frame is dropped. */
  _gesture_dup(key) {
    const k = fmt('%d|%s', Engine.get_process_frames(), key);
    if (k === this._last_gesture) {
      return true;
    }
    this._last_gesture = k;
    return false;
  }

  _on_touch(e) {
    if (e.pressed) {
      this._touches.set(e.index, e.position);
    } else {
      derase(this._touches, e.index);
    }
    if (e.index !== 0) {
      // A second finger never makes a tap: it starts a pinch.
      if (e.pressed && this._down) {
        this._no_tap = true;
      }
      if (e.pressed && dsize(this._touches) >= 2 && this.enabled) {
        this._begin_pinch();
      } else if (!e.pressed) {
        this._pinch_check_end();
      }
      if (this._pinching || this._pinch_lock) {
        this.get_viewport().set_input_as_handled();
      }
      return;
    }
    if (e.pressed) {
      if (this._down) {
        this._abort(); // missed release (e.g. focus lost without a notification)
      }
      if (!this.enabled) {
        return;
      }
      if (dsize(this._touches) >= 2) {
        // Finger 0 lands while another is down: a pinch, never a tap / drag.
        this._down = true;
        this._no_tap = true;
        this._begin_pinch();
        this.get_viewport().set_input_as_handled();
        return;
      }
      this._down = true;
      this._dragging = false;
      this._no_tap = false;
      this._start = e.position;
      this._last = e.position;
      this._s_count = 0;
      this._s_head = 0;
      const rig = this._rig();
      if (rig != null) {
        rig.stop_inertia(); // a press catches a gliding camera
      }
      this.get_viewport().set_input_as_handled();
      return;
    }
    // release
    if (!this._down) {
      this._pinch_check_end();
      return;
    }
    if (e.canceled) {
      this._abort();
      this._pinch_check_end();
      this.get_viewport().set_input_as_handled();
      return;
    }
    if (this._pinching || this._pinch_lock) {
      this._down = false;
      this._dragging = false;
      this._no_tap = true;
      this._pinch_check_end();
      this.get_viewport().set_input_as_handled();
      return;
    }
    const was_drag = this._dragging;
    this._down = false;
    this._dragging = false;
    if (was_drag) {
      const rig = this._rig();
      if (rig != null) {
        rig.drag_end(this._release_velocity(Time.get_ticks_usec()));
      }
      this.drag_ended.emit();
    } else if (!this._no_tap && this.enabled && this.taps_enabled) {
      this._do_tap(e.position);
    }
    this._no_tap = false;
    this.get_viewport().set_input_as_handled();
  }

  _on_drag(e) {
    if (dhas(this._touches, e.index)) {
      this._touches.set(e.index, e.position);
    }
    if (this._pinching) {
      this._pinch_move();
      this.get_viewport().set_input_as_handled();
      return;
    }
    if (this._pinch_lock) {
      this.get_viewport().set_input_as_handled();
      return;
    }
    if (e.index !== 0 || !this._down) {
      return;
    }
    const now = Time.get_ticks_usec();
    const rig = this._rig();
    if (!this._dragging) {
      if (e.position.distance_to(this._start) <= this._slop()) {
        this.get_viewport().set_input_as_handled();
        return;
      }
      // Past the slop: this touch is no longer a tap.
      this._no_tap = true;
      this._last = e.position;
      if (rig == null || !rig.drag_begin()) {
        this.get_viewport().set_input_as_handled();
        return;
      }
      this._dragging = true;
      this._s_count = 0;
      this._s_head = 0;
      this._push_sample(e.position, now);
      this.drag_started.emit();
      this.get_viewport().set_input_as_handled();
      return;
    }
    if (rig == null || rig.input_locked || !rig.is_dragging()) {
      // Locked or a scripted move took the camera mid-drag: stop panning.
      this._dragging = false;
      if (rig != null) {
        rig.drag_cancel();
      }
      this.drag_ended.emit();
      this._last = e.position;
      this.get_viewport().set_input_as_handled();
      return;
    }
    rig.drag_by(e.position.sub(this._last));
    this._last = e.position;
    this._push_sample(e.position, now);
    this.get_viewport().set_input_as_handled();
  }

  _notification(what) {
    if (what === NOTIFICATION_APPLICATION_FOCUS_OUT
        || what === NOTIFICATION_APPLICATION_PAUSED
        || what === NOTIFICATION_WM_WINDOW_FOCUS_OUT) {
      this._abort();
      dclear(this._touches);
      if (this._pinching) {
        this._pinching = false;
        this.pinch_ended.emit();
      }
      this._pinch_lock = false;
    }
  }

  /** Second finger down: stop a drag dead (no inertia), no tap from here on. */
  _begin_pinch() {
    if (this._dragging) {
      const rig = this._rig();
      if (rig != null) {
        rig.drag_cancel();
      }
      this._dragging = false;
      this.drag_ended.emit();
    }
    this._no_tap = true;
    const was = this._pinching;
    this._pinching = true;
    this._pinch_lock = true;
    const r = this._rig();
    if (r != null) {
      r.stop_inertia();
    }
    this._pinch_measure();
    if (!was) {
      this.pinch_started.emit();
    }
  }

  /** Distance and midpoint of the two lowest-index touches. */
  _pinch_pair() {
    const keys = dkeys(this._touches);
    keys.gsort();
    return [this._touches.get(keys[0]), this._touches.get(keys[1])];
  }

  _pinch_measure() {
    if (dsize(this._touches) < 2) {
      return;
    }
    const p = this._pinch_pair();
    this._p_dist = maxf(1.0, p[0].distance_to(p[1]));
    this._p_mid = p[0].add(p[1]).mul(0.5);
  }

  _pinch_move() {
    if (dsize(this._touches) < 2) {
      return;
    }
    const p = this._pinch_pair();
    const d = maxf(1.0, p[0].distance_to(p[1]));
    const mid = p[0].add(p[1]).mul(0.5);
    const rig = this._rig();
    if (rig != null && this.enabled) {
      rig.pinch_by(clampf(this._p_dist / d, 0.5, 2.0), mid, mid.sub(this._p_mid));
    }
    this._p_dist = d;
    this._p_mid = mid;
  }

  /** A finger lifted: the pinch ends below two fingers; the lock (remaining
   *  finger does nothing) ends when every finger is up. */
  _pinch_check_end() {
    if (this._pinching && dsize(this._touches) < 2) {
      this._pinching = false;
      this.pinch_ended.emit();
    } else if (this._pinching) {
      this._pinch_measure(); // a third finger lifted: re-measure the pair
    }
    if (dempty(this._touches)) {
      this._pinch_lock = false;
    }
  }

  _abort() {
    if (this._dragging) {
      const rig = this._rig();
      if (rig != null) {
        rig.drag_cancel();
      }
      this.drag_ended.emit();
    }
    this._down = false;
    this._dragging = false;
    this._no_tap = true;
    this._s_count = 0;
    this._s_head = 0;
  }

  // ================================================================ tap
  _do_tap(screen_pos) {
    this.last_tap_screen = screen_pos.copy();
    const co = this._pick(screen_pos);
    if (co == null) {
      this.tapped_nothing.emit(screen_pos);
      return;
    }
    this.tapped.emit(str(co.get_meta('tap_id')), co.global_position);
  }

  /** Closest visible CollisionObject3D (normally an Area3D) with a non-empty
   *  `tap_id` meta under the screen point; colliders without one are skipped. */
  _pick(screen_pos) {
    const cam = this._camera();
    if (cam == null || !cam.is_inside_tree()) {
      return null;
    }
    const world = cam.get_world_3d();
    if (world == null) {
      return null;
    }
    const space = world.direct_space_state;
    if (space == null) {
      return null;
    }
    const from = cam.project_ray_origin(screen_pos);
    this._ray.from = from;
    this._ray.to = from.add(cam.project_ray_normal(screen_pos).mul(RAY_LENGTH));
    this._ray.collision_mask = this.tap_mask;
    this._exclude.clear();
    this._ray.exclude = this._exclude;
    for (let _i = 0; _i < MAX_PICK_TRIES; _i++) {
      const hit = space.intersect_ray(this._ray);
      if (dempty(hit)) {
        return null;
      }
      const col = dget(hit, 'collider');
      if (col instanceof CollisionObject3D) {
        const co = col;
        if (co.has_meta('tap_id') && co.is_visible_in_tree()
            && str(co.get_meta('tap_id')) !== '') {
          const p = dget(hit, 'position', Vector3.ZERO);
          this.last_hit_point = p;
          return co;
        }
      }
      const rid = dget(hit, 'rid', new RID());
      if (!rid.is_valid()) {
        return null;
      }
      this._exclude.append(rid);
      this._ray.exclude = this._exclude;
    }
    return null;
  }

  // ================================================================ helpers
  _rig() {
    if (is_instance_valid(this.camera_rig)) {
      return this.camera_rig;
    }
    if (!this.is_inside_tree()) {
      return null;
    }
    const refs = this.get_node_or_null('/root/Refs');
    if (refs != null) {
      const c = refs.get('camera');
      if (c instanceof CameraRig) {
        this.camera_rig = c;
        return this.camera_rig;
      }
    }
    return null;
  }

  _camera() {
    const rig = this._rig();
    if (rig != null && rig.camera != null) {
      return rig.camera;
    }
    return this.get_viewport().get_camera_3d();
  }

  _slop() {
    return TAP_SLOP_PX * this._vp_scale();
  }

  _vp_scale() {
    const w = this.get_viewport().get_visible_rect().size.x;
    if (w <= 0.0) {
      return 1.0;
    }
    return w / BASE_WIDTH;
  }

  _push_sample(p, us) {
    this._s_pos[this._s_head] = p.copy();
    this._s_us[this._s_head] = us;
    this._s_head = (this._s_head + 1) % SAMPLES;
    if (this._s_count < SAMPLES) {
      this._s_count += 1;
    }
  }

  /** Finger velocity (px/s) over the last VEL_WINDOW_US of motion; zero when the
   *  finger rested before lifting or there is too little history. */
  _release_velocity(now_us) {
    if (this._s_count < 2) {
      return Vector2.ZERO;
    }
    const newest = (this._s_head - 1 + SAMPLES) % SAMPLES;
    const t_new = this._s_us[newest];
    if (now_us - t_new > STILL_US) {
      return Vector2.ZERO;
    }
    let oldest = newest;
    for (let k = 1; k < this._s_count; k++) {
      const i = (newest - k + SAMPLES) % SAMPLES;
      if (t_new - this._s_us[i] > VEL_WINDOW_US) {
        break;
      }
      oldest = i;
    }
    if (oldest === newest) {
      return Vector2.ZERO;
    }
    const dt = float(t_new - this._s_us[oldest]) / 1000000.0;
    if (dt <= 0.0) {
      return Vector2.ZERO;
    }
    const v = this._s_pos[newest].sub(this._s_pos[oldest]).div(dt);
    return v.limit_length(MAX_FLING_PX * this._vp_scale());
  }
}

export default WorldInput;
