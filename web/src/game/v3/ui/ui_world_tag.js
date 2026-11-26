// Port of scripts/v3/ui/ui_world_tag.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, InputEventMouseButton, Tween, Vector2, Vector3, MOUSE_BUTTON_LEFT, NOTIFICATION_TRANSLATION_CHANGED,
  is_instance_valid, float, clampf, maxf, sin, TAU,
} from '../../../gd/index.js';
import { Game, Refs } from '../../autoload.js';
import { UiKit } from './ui_kit.js';

// World-anchored Control (same approach as AdBubble): projects `world_point`
// through the active Camera3D every frame while shown, pops in (TRANS_BACK
// scale 0.5 -> 1 in 0.25 s + 0.12 s fade), fades out in 0.15 s, optional
// idle bob, tap -> `tapped`. Polls `_want()` / `_update_content()` every
// POLL s (cheap; no allocations per frame). Subclasses draw themselves in
// _draw() and keep `tag_size` / `anchor_frac` (the point of the tag that sits
// on the projected world point, e.g. (0.5, 1.0) = bottom-centre tip).
// Player zoom (2026-10-21): zoomed OUT past the game zoom the tag shrinks
// with the world (x GAME / size, at least ZOOM_SCALE_MIN) about its tip, so
// it never grows over the stations around it; zoomed in it keeps its size.
// UX fix (A7, D9): the reference size is the camera's home size
// (CameraRig.home_size(), else 1.0), so tags keep full size on the slightly
// wider home view; `clamp_y` keeps a tag between `clamp_top` (or the
// margin) and the bottom edge, `clamp_margin` is the edge gap for both axes.

const POLL = 0.2;
const ZOOM_SCALE_MIN = 0.5;
const CLAMP_MARGIN = 8.0;

export class UiWorldTag extends Control {
  // signal tapped

  static POLL = POLL;
  static ZOOM_SCALE_MIN = ZOOM_SCALE_MIN;

  world_point = Vector3.ZERO;
  _tag_size_v = new Vector2(120, 60);
  get tag_size() { return this._tag_size_v.copy(); }
  set tag_size(v) {
    this._tag_size_v = new Vector2(v.x, v.y);
    this.custom_minimum_size = v;
    this.size = v;
    this.pivot_offset = v.mul(this.anchor_frac);
  }
  anchor_frac = new Vector2(0.5, 1.0);
  bob_px = 0.0;
  bob_hz = 0.8;
  tappable = true;
  /** Keep the whole tag inside the screen horizontally (a pill near the edge
   *  slides in instead of being cut off). */
  clamp_x = false;
  static CLAMP_MARGIN = CLAMP_MARGIN;
  /** Same for the vertical axis (top edge = max(clamp_margin, clamp_top)). */
  clamp_y = false;
  clamp_margin = CLAMP_MARGIN;
  clamp_top = 0.0;
  /** Shrink with the player's zoom-out (see above); off for screen-space pops. */
  zoom_scaled = true;
  /** Show / hide pop factor (tweened); the drawn scale is pop x the zoom factor. */
  _pop_v = 1.0;
  get pop() { return this._pop_v; }
  set pop(v) {
    this._pop_v = v;
    this.scale = Vector2.ONE.mul(v * this._zoom_k());
  }

  _showing = false;
  _tw = null;
  _t = 0.0;
  _poll = 0.0;


  constructor() {
    super();
    this.add_signals('tapped');
    this.mouse_filter = Control.MOUSE_FILTER_STOP;
    this.visible = false;
    this.size = this.tag_size;
  }


  _ready() {
    this._setup();
    this.set_process(true);
    this._poll = POLL;
  }


  // ================================================================ hooks
  /** One-time setup (styles, world point). Subclasses override this, not _ready. */
  _setup() {
  }


  /** Should the tag be on screen now? */
  _want() {
    return false;
  }


  /** Refresh texts / colours (called on every poll while wanted). */
  _update_content() {
  }


  /** The language changed: drop cached text widths / keys so the next
   *  _update_content() re-measures (subclasses override; the tag redraws). */
  _relocalize() {
  }


  _notification(what) {
    if (what === NOTIFICATION_TRANSLATION_CHANGED && this.is_node_ready()) {
      this._relocalize();
      if (this._showing) {
        this._update_content();
      }
      this.queue_redraw();
    }
  }


  // ================================================================ show / hide
  is_showing() {
    return this._showing;
  }


  set_shown(on) {
    if (on === this._showing) {
      return;
    }
    this._showing = on;
    if (this._tw != null && this._tw.is_valid()) {
      this._tw.kill();
    }
    if (on) {
      this._follow();
      this.visible = true;
      this.modulate = this.modulate.with_a(0.0);
      this.pop = 0.5;
      this._tw = this.create_tween().set_parallel(true);
      this._tw.tween_property(this, 'modulate:a', 1.0, 0.12);
      this._tw.tween_property(this, 'pop', 1.0, 0.25).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
    } else {
      this._tw = this.create_tween().set_parallel(true);
      this._tw.tween_property(this, 'modulate:a', 0.0, 0.15);
      this._tw.tween_property(this, 'pop', 0.85, 0.15);
      this._tw.chain().tween_callback(this.cb('_on_hidden'));
    }
  }


  _on_hidden() {
    if (!this._showing) {
      this.visible = false;
    }
  }


  /** Re-evaluates now (e.g. right after a purchase) instead of on the next poll. */
  poll_now() {
    this._poll = POLL;
  }


  // ================================================================ per frame
  _process(delta) {
    this._poll += delta;
    if (this._poll >= POLL) {
      this._poll = 0.0;
      const w = this._want();
      if (w) {
        this._update_content();
      }
      this.set_shown(w);
    }
    if (this.visible) {
      this._t += delta;
      this._follow();
    }
  }


  _follow() {
    const cam = this.get_viewport().get_camera_3d();
    if (cam == null || cam.is_position_behind(this.world_point)) {
      this.position = new Vector2(-2000, -2000);
      return;
    }
    const p = cam.unproject_position(this.world_point);
    let bob = 0.0;
    if (this.bob_px > 0.0) {
      bob = sin(this._t * TAU * this.bob_hz) * this.bob_px;
    }
    const ts = this._tag_size_v;
    const tl = p.sub(ts.mul(this.anchor_frac)).add(new Vector2(0.0, bob));
    if (this.clamp_x || this.clamp_y) {
      const vs = this.get_viewport().get_visible_rect().size;
      if (this.clamp_x) {
        tl.x = clampf(tl.x, this.clamp_margin, maxf(this.clamp_margin, vs.x - ts.x - this.clamp_margin));
      }
      if (this.clamp_y) {
        const top = maxf(this.clamp_margin, this.clamp_top);
        tl.y = clampf(tl.y, top, maxf(top, vs.y - ts.y - this.clamp_margin));
      }
    }
    this.position = tl.round();
    const s = this.pop * this._zoom_k();
    if (this.scale.x !== s) {
      this.scale = new Vector2(s, s);
    }
  }


  /** 1 at or inside the home zoom; home / size (>= ZOOM_SCALE_MIN) zoomed out. */
  _zoom_k() {
    if (!this.zoom_scaled || !Game.is_tutorial_done()) {
      return 1.0;     // (the tutorial's INTRO / transfer sizes leave tags as they were)
    }
    const rig = Refs.camera;
    if (rig == null || !is_instance_valid(rig) || !rig.has_method('get_size_mult')) {
      return 1.0;
    }
    const o = rig;
    const ref = o.has_method('home_size') ? float(o.call('home_size')) : 1.0;
    const m = float(o.call('get_size_mult'));
    return clampf(ref / maxf(0.01, m), ZOOM_SCALE_MIN, 1.0);
  }


  _gui_input(event) {
    if (!this.tappable || !this._showing) {
      return;
    }
    if (event instanceof InputEventMouseButton) {
      const mb = event;
      if (mb.pressed && mb.button_index === MOUSE_BUTTON_LEFT) {
        this.accept_event();
        UiKit.ripple(this, true);
        this.tapped.emit();
      }
    }
  }
}

export default UiWorldTag;
