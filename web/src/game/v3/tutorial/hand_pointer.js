// Port of scripts/v3/tutorial/hand_pointer.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  CanvasLayer, Node2D, Node3D, Label, Control, StyleBoxFlat, Tween, Vector2, Vector3, Color, Rect2,
  HORIZONTAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_CENTER, TYPE_VECTOR2, TYPE_VECTOR3, TYPE_OBJECT,
  typeof_, is_instance_valid, eq, int, float, fmod, cos, clampf, lerpf, maxf, deg_to_rad, TAU, PI,
} from '../../../gd/index.js';
import { UiKit } from '../ui/ui_kit.js';

// Tutorial hand (spec J9), drawn above every panel, popup and the dialogue.
//
// point_at(target) accepts a Control (tracked every frame, `rel` picks the
// point inside its rect), a screen Vector2, a world Vector3 or a Node3D
// (projected through the active Camera3D each frame).
//   Appear:   fade 0 → 1 over 0.2 s while sliding 16 px onto the target.
//   Loop:     0.55 s press cycle, 9 px along the finger toward the target and
//             back (ease-in-out); at each press bottom a J8 ripple (white ring,
//             r 10 → 50 px, 0.45 s) and a soft glow disc (45 px, α 0.35).
//   Retarget: fade out 0.15 s, hidden ~0.38 s, fade in at the new target —
//             it never travels across the screen.
//   Same target again: stays put (the press loop keeps running).
// Default pose points up-left (hand body below-right of the fingertip); it is
// mirrored near the right / bottom edges.
// The glove is an original procedural drawing: warm white hand, maroon
// outline, saffron kurta cuff with a marigold band.
// UX fix (A6.5, A2.5, 2026-10-22):
//   set_caption(text): a small maroon chip ("3/10") 34 px right of and 56 px
//   below the fingertip, following the hand ("" hides it).
//   drag_loop(from, to, period): the drag hint: press at `from`, slide to
//   `to`, lift, fade, repeat (no ripple). point_at() / hide_hand() end it;
//   is_showing() stays false while it runs (nothing to tap), is_dragging()
//   says it runs.

const LAYER = 32;
const PRESS_PERIOD = 0.55;
const PRESS_DIST = 11.0;          // spec 8-10 ref px x 1.25 (720 canvas)
const SLIDE_IN = 16.0;
const FADE_IN = 0.2;
const FADE_OUT = 0.15;
const HIDDEN_GAP = 0.38;
const RIPPLE_TIME = 0.45;
const RIPPLE_R0 = 12.5;           // spec 10 -> 50 ref px, on the 720 canvas
const RIPPLE_R1 = 62.5;
const GLOW_RADIUS = 28.0;
const GLOW_ALPHA = 0.35;
const EDGE_RIGHT = 150.0;   // px from the right edge → mirror horizontally
const EDGE_BOTTOM = 190.0;  // px from the bottom edge → point downward
const TILT_DEG = 35.0;
// Caption chip (A6.5): offset of its centre from the fingertip, text size, padding.
const CAPTION_OFFSET = new Vector2(34.0, 56.0);
const CAPTION_PX = 20;
const CAPTION_PAD = new Vector2(10.0, 4.0);
// Drag loop phases (fractions of the period): press, slide, lift, fade out, fade in.
const DRAG_PRESS = 0.14;
const DRAG_SLIDE = 0.68;
const DRAG_LIFT = 0.8;
const DRAG_FADE = 0.9;

const St = Object.freeze({ HIDDEN: 0, IN: 1, SHOWN: 2, OUT: 3, GAP: 4, DRAG: 5 });

export class HandPointer extends CanvasLayer {
  static LAYER = LAYER;
  static PRESS_PERIOD = PRESS_PERIOD;
  static PRESS_DIST = PRESS_DIST;
  static SLIDE_IN = SLIDE_IN;
  static FADE_IN = FADE_IN;
  static FADE_OUT = FADE_OUT;
  static HIDDEN_GAP = HIDDEN_GAP;
  static RIPPLE_TIME = RIPPLE_TIME;
  static RIPPLE_R0 = RIPPLE_R0;
  static RIPPLE_R1 = RIPPLE_R1;
  static GLOW_RADIUS = GLOW_RADIUS;
  static GLOW_ALPHA = GLOW_ALPHA;
  static EDGE_RIGHT = EDGE_RIGHT;
  static EDGE_BOTTOM = EDGE_BOTTOM;
  static TILT_DEG = TILT_DEG;
  /** Caption chip (A6.5): offset of its centre from the fingertip, text size, padding. */
  static get CAPTION_OFFSET() { return CAPTION_OFFSET.copy(); }
  static CAPTION_PX = CAPTION_PX;
  static get CAPTION_PAD() { return CAPTION_PAD.copy(); }
  /** Drag loop phases (fractions of the period): press, slide, lift, fade out, fade in. */
  static DRAG_PRESS = DRAG_PRESS;
  static DRAG_SLIDE = DRAG_SLIDE;
  static DRAG_LIFT = DRAG_LIFT;
  static DRAG_FADE = DRAG_FADE;

  static St = St;

  _root = null;
  _glow = null;
  _ring = null;
  _hand = null;

  _state = St.HIDDEN;
  _target = null;
  _rel = new Vector2(0.5, 0.5);
  _next_target = null;
  _next_rel = new Vector2(0.5, 0.5);
  _has_next = false;

  _dir = new Vector2(-0.574, -0.819);  // fingertip direction (unit)
  _phase = 0.0;
  _alpha = 0.0;
  _slide = 0.0;
  _gap_left = 0.0;
  _ripple_t = -1.0;
  _ripple_at = Vector2.ZERO;
  _tw = null;
  _caption = null;
  _caption_text = "";
  _drag_from = Vector2.ZERO;
  _drag_to = Vector2.ZERO;
  _drag_period = 1.4;
  _drag_t = 0.0;

  _ready() {
    this.layer = LAYER;
    this._root = new Node2D();
    this._root.name = "Hand";
    this.add_child(this._root);
    this._ring = new _Ring();
    this._root.add_child(this._ring);
    this._glow = new _Glow();
    this._root.add_child(this._glow);
    this._hand = new _Glove();
    this._root.add_child(this._hand);
    this._caption = new Label();
    this._caption.name = "Caption";
    this._caption.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER;
    this._caption.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this._caption.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._caption.add_theme_font_override("font", UiKit.font_bold());
    this._caption.add_theme_font_size_override("font_size", CAPTION_PX);
    this._caption.add_theme_color_override("font_color", Color.WHITE);
    const csb = new StyleBoxFlat();
    csb.bg_color = UiKit.PILL_BG;
    csb.set_corner_radius_all(14);
    csb.content_margin_left = CAPTION_PAD.x;
    csb.content_margin_right = CAPTION_PAD.x;
    csb.content_margin_top = CAPTION_PAD.y;
    csb.content_margin_bottom = CAPTION_PAD.y;
    csb.anti_aliasing = true;
    this._caption.add_theme_stylebox_override("normal", csb);
    this._caption.visible = false;
    this._root.add_child(this._caption);
    this._root.visible = false;
    this.set_process(false);
  }

  // ================================================================ public API
  /** Points at `target` (Control / Vector2 / Vector3 / Node3D). null hides. */
  point_at(target, rel = new Vector2(0.5, 0.5)) {
    if (!HandPointer._usable(target)) {
      this.hide_hand();
      return;
    }
    if (this._state === St.DRAG) {
      this._end_drag();
    }
    if (this._state === St.IN || this._state === St.SHOWN) {
      if (HandPointer._same(target, this._target) && eq(rel, this._rel)) {
        return;
      }
      this._next_target = target;
      this._next_rel = rel;
      this._has_next = true;
      this._fade_out();
      return;
    }
    this._next_target = target;
    this._next_rel = rel;
    this._has_next = true;
    if (this._state === St.HIDDEN) {
      this._appear();
    }
    // OUT / GAP: _appear runs when the gap ends, with the newest target.
  }

  /** Points at a world point (convenience). */
  point_world(pos) {
    this.point_at(pos);
  }

  /** Fades the hand out (0.15 s). The next point_at waits out the hidden gap. */
  hide_hand() {
    this._has_next = false;
    this._next_target = null;
    if (this._state === St.DRAG) {
      // Fade in place (the loop keeps moving), then stop.
      this._kill_tw();
      this._tw = this.create_tween();
      this._tw.tween_property(this, "_alpha", 0.0, FADE_OUT);
      this._tw.tween_callback(this.cb("_end_drag"));
    } else if (this._state === St.IN || this._state === St.SHOWN) {
      this._fade_out();
    }
  }

  /** Hides at once, no gap (scene change, tutorial skip). */
  hide_now() {
    this._kill_tw();
    this._has_next = false;
    this._next_target = null;
    this._target = null;
    this._state = St.HIDDEN;
    this._alpha = 0.0;
    this._ripple_t = -1.0;
    this._root.visible = false;
    this._caption.visible = this._caption_text !== "";
    this.set_process(false);
  }

  is_showing() {
    return this._state === St.IN || this._state === St.SHOWN;
  }

  current_target() {
    return this._state !== St.DRAG ? this._target : null;
  }

  /** A6.5: "" hides the chip. Kept across retargets until changed. */
  set_caption(text) {
    this._caption_text = text;
    this._caption.text = text;
    this._caption.visible = text !== "" && this._state !== St.DRAG;
    this._caption.reset_size();
  }

  /** A2.5 drag hint: press at `from`, slide to `to` over most of `period`,
   *  lift and fade, repeat. Ends on point_at() / hide_hand() / hide_now(). */
  drag_loop(from, to, period = 1.4) {
    this._kill_tw();
    this._has_next = false;
    this._next_target = null;
    this._drag_from = from;
    this._drag_to = to;
    this._drag_period = maxf(0.4, period);
    this._drag_t = 0.0;
    this._target = from;
    this._state = St.DRAG;
    this._ripple_t = -1.0;
    this._ring.visible = false;
    this._glow.set_indexed("modulate:a", 0.0);
    this._caption.visible = false;
    this._orient(from);
    this._root.visible = true;
    this._alpha = 0.0;
    this._slide = 0.0;
    this.set_process(true);
    this._tw = this.create_tween();
    this._tw.tween_property(this, "_alpha", 1.0, FADE_IN);
  }

  is_dragging() {
    return this._state === St.DRAG;
  }

  _end_drag() {
    this._kill_tw();
    this._state = St.HIDDEN;
    this._target = null;
    this._alpha = 0.0;
    this._root.visible = false;
    this._caption.visible = this._caption_text !== "";
  }

  // ================================================================ state machine
  _appear() {
    if (!this._has_next) {
      this._state = St.HIDDEN;
      return;
    }
    this._target = this._next_target;
    this._rel = this._next_rel;
    this._has_next = false;
    this._next_target = null;
    const p = this._screen_point();
    if (typeof_(p) !== TYPE_VECTOR2) {
      // Target gone or behind the camera: retry next frame while we still want it.
      this._state = St.GAP;
      this._gap_left = 0.1;
      this._next_target = this._target;
      this._next_rel = this._rel;
      this._has_next = true;
      this.set_process(true);
      return;
    }
    this._orient(p);
    this._phase = 0.0;
    this._ripple_t = -1.0;
    this._ring.visible = false;
    this._state = St.IN;
    this._root.visible = true;
    this.set_process(true);
    this._kill_tw();
    this._alpha = 0.0;
    this._slide = SLIDE_IN;
    this._tw = this.create_tween().set_parallel(true);
    this._tw.tween_property(this, "_alpha", 1.0, FADE_IN);
    this._tw.tween_property(this, "_slide", 0.0, FADE_IN).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT);
    this._tw.chain().tween_callback(this.cb("_on_in_done"));
  }

  _on_in_done() {
    if (this._state === St.IN) {
      this._state = St.SHOWN;
    }
  }

  _fade_out() {
    this._kill_tw();
    this._state = St.OUT;
    this._tw = this.create_tween();
    this._tw.tween_property(this, "_alpha", 0.0, FADE_OUT);
    this._tw.tween_callback(this.cb("_on_out_done"));
  }

  _on_out_done() {
    this._target = null;
    this._state = St.GAP;
    this._gap_left = HIDDEN_GAP;
    this._root.visible = false;
    this._caption.visible = this._caption_text !== "";
  }

  _kill_tw() {
    if (this._tw != null && this._tw.is_valid()) {
      this._tw.kill();
    }
    this._tw = null;
  }

  // ================================================================ per frame
  _process(delta) {
    if (this._state === St.GAP) {
      this._gap_left -= delta;
      if (this._gap_left <= 0.0) {
        if (this._has_next) {
          this._appear();
        } else {
          this._state = St.HIDDEN;
          this._root.visible = false;
          this.set_process(false);
        }
      }
      return;
    }
    if (this._state === St.HIDDEN) {
      this.set_process(false);
      return;
    }
    if (this._state === St.DRAG) {
      this._tick_drag(delta);
      return;
    }
    const pv = this._screen_point();
    if (typeof_(pv) !== TYPE_VECTOR2) {
      if (!HandPointer._usable(this._target)) {
        this.hide_now();
        return;
      }
      this._root.set_indexed("modulate:a", 0.0);
      return;
    }
    const on = this._target_visible();
    const tip = pv;
    // Press loop (once fully in, and while fading out; the slide-in uses the rest pose).
    let k = 0.0;
    if (this._state === St.SHOWN || this._state === St.OUT) {
      const prev = this._phase;
      this._phase = fmod(this._phase + delta, PRESS_PERIOD);
      k = 0.5 - 0.5 * cos(TAU * this._phase / PRESS_PERIOD);
      const half = PRESS_PERIOD * 0.5;
      if (prev < half && (this._phase >= half || this._phase < prev)) {
        this._start_ripple(tip);
      }
    }
    const back = PRESS_DIST * (1.0 - k) + this._slide;
    this._hand.position = tip.sub(this._dir.mul(back));
    this._glow.position = tip;
    this._glow.set_indexed("modulate:a", GLOW_ALPHA * k * k);
    this._root.set_indexed("modulate:a", on ? this._alpha : 0.0);
    if (this._caption.visible) {
      this._caption.position = tip.add(CAPTION_OFFSET).sub(this._caption.size.mul(0.5));
    }
    if (this._ripple_t >= 0.0) {
      this._ripple_t += delta;
      const u = clampf(this._ripple_t / RIPPLE_TIME, 0.0, 1.0);
      const e = 1.0 - (1.0 - u) * (1.0 - u);  // ease-out quad
      this._ring.position = this._ripple_at;
      this._ring.radius = lerpf(RIPPLE_R0, RIPPLE_R1, e);
      this._ring.alpha = 0.8 * (1.0 - e);
      this._ring.queue_redraw();
      if (u >= 1.0) {
        this._ripple_t = -1.0;
        this._ring.visible = false;
      }
    }
  }

  /** Drag loop pose: press (finger in), slide from -> to (ease in-out), lift,
   *  fade out, jump back and fade in at `from`. */
  _tick_drag(delta) {
    this._drag_t = fmod(this._drag_t + delta, this._drag_period);
    const u = this._drag_t / this._drag_period;
    let tip = this._drag_from;
    let k = 0.0;
    let a = 1.0;
    if (u < DRAG_PRESS) {
      k = u / DRAG_PRESS;
    } else if (u < DRAG_SLIDE) {
      k = 1.0;
      const v = (u - DRAG_PRESS) / (DRAG_SLIDE - DRAG_PRESS);
      tip = this._drag_from.lerp(this._drag_to, v * v * (3.0 - 2.0 * v));
    } else if (u < DRAG_LIFT) {
      k = 1.0 - (u - DRAG_SLIDE) / (DRAG_LIFT - DRAG_SLIDE);
      tip = this._drag_to;
    } else if (u < DRAG_FADE) {
      tip = this._drag_to;
      a = 1.0 - (u - DRAG_LIFT) / (DRAG_FADE - DRAG_LIFT);
    } else {
      a = (u - DRAG_FADE) / (1.0 - DRAG_FADE);
    }
    this._hand.position = tip.sub(this._dir.mul(PRESS_DIST * (1.0 - k)));
    this._glow.position = tip;
    this._glow.set_indexed("modulate:a", GLOW_ALPHA * k);
    this._root.set_indexed("modulate:a", this._alpha * a);
  }

  _start_ripple(at) {
    this._ripple_t = 0.0;
    this._ripple_at = at;
    this._ring.visible = true;
  }

  // ================================================================ geometry
  /** Viewport-space point of the current target, or null. */
  _screen_point() {
    const t = this._target;
    const ty = typeof_(t);
    if (ty === TYPE_VECTOR2) {
      return t;
    }
    if (ty === TYPE_VECTOR3) {
      return this._project(t);
    }
    if (ty === TYPE_OBJECT) {
      if (!is_instance_valid(t)) {
        return null;
      }
      if (t instanceof Control) {
        const c = t;
        if (!c.is_inside_tree()) {
          return null;
        }
        return c.get_global_transform_with_canvas().xform(c.size.mul(this._rel));
      }
      if (t instanceof Node3D) {
        const n = t;
        if (!n.is_inside_tree()) {
          return null;
        }
        return this._project(n.global_position);
      }
    }
    return null;
  }

  _project(p) {
    const cam = this.get_viewport().get_camera_3d();
    if (cam == null || cam.is_position_behind(p)) {
      return null;
    }
    return cam.unproject_position(p);
  }

  _target_visible() {
    if (typeof_(this._target) === TYPE_OBJECT && is_instance_valid(this._target) && this._target instanceof Control) {
      return this._target.is_visible_in_tree();
    }
    return true;
  }

  /** A target we can still resolve: a Vector2 / Vector3 or a live Control / Node3D. */
  static _usable(t) {
    switch (typeof_(t)) {
      case TYPE_VECTOR2:
      case TYPE_VECTOR3:
        return true;
      case TYPE_OBJECT:
        return is_instance_valid(t) && (t instanceof Control || t instanceof Node3D);
    }
    return false;
  }

  /** Picks the finger direction for this target (decided once per appear). */
  _orient(p) {
    const vp = this.get_viewport().get_visible_rect().size;
    const fx = p.x > vp.x - EDGE_RIGHT;
    const fy = p.y > vp.y - EDGE_BOTTOM;
    // Local glove art points straight up. Mirroring the up-left pose across a
    // screen axis = rotating the opposite way with the glove flipped (scale.x −1):
    // right edge → up-right (35°, flipped); bottom edge → down-left (215°,
    // flipped); bottom-right corner → down-right (145°, unflipped).
    let rot = -TILT_DEG;
    let sx = 1.0;
    if (fx && fy) {
      rot = 180.0 - TILT_DEG;
    } else if (fx) {
      rot = TILT_DEG;
      sx = -1.0;
    } else if (fy) {
      rot = 180.0 + TILT_DEG;
      sx = -1.0;
    }
    this._hand.rotation = deg_to_rad(rot);
    this._hand.scale = new Vector2(sx, 1.0);
    this._dir = new Vector2(0.0, -1.0).rotated(deg_to_rad(rot));
  }

  static _same(a, b) {
    if (typeof_(a) !== typeof_(b)) {
      return false;
    }
    if (typeof_(a) === TYPE_OBJECT) {
      return is_instance_valid(a) && is_instance_valid(b) && a === b;
    }
    return eq(a, b);
  }
}

// ================================================================ drawing
/** The glove, drawn once. Local frame: finger points up (−y), tip at (0, 0). */
const OUTLINE = new Color("#4A1C1C");
const SKIN = new Color("#FFF8EE");
const SKIN_SHADE = new Color("#F1DCC4");
const CUFF = new Color("#F29A2E");
const BAND = new Color("#FFC93C");
const O = 5.0;

class _Glove extends Node2D {
  static get OUTLINE() { return OUTLINE.copy(); }
  static get SKIN() { return SKIN.copy(); }
  static get SKIN_SHADE() { return SKIN_SHADE.copy(); }
  static get CUFF() { return CUFF.copy(); }
  static get BAND() { return BAND.copy(); }
  static O = O;

  _palm = new StyleBoxFlat();
  _palm_o = new StyleBoxFlat();
  _cuff = new StyleBoxFlat();
  _cuff_o = new StyleBoxFlat();

  constructor() {
    super();
    this._palm.bg_color = SKIN;
    this._palm.set_corner_radius_all(20);
    this._palm.anti_aliasing = true;
    this._palm_o.bg_color = OUTLINE;
    this._palm_o.set_corner_radius_all(int(20 + O));
    this._palm_o.anti_aliasing = true;
    this._cuff.bg_color = CUFF;
    this._cuff.set_corner_radius_all(6);
    this._cuff.anti_aliasing = true;
    this._cuff_o.bg_color = OUTLINE;
    this._cuff_o.set_corner_radius_all(int(6 + O));
    this._cuff_o.anti_aliasing = true;
  }

  _draw() {
    // Outline pass (every shape inflated by O), then the fill pass.
    this._capsule(new Vector2(0, 13), new Vector2(0, 58), 13.0 + O, OUTLINE);
    this._capsule(new Vector2(-21, 84), new Vector2(-7, 64), 10.0 + O, OUTLINE);
    this.draw_style_box(this._palm_o, new Rect2(-16 - O, 46 - O, 60 + O * 2.0, 56 + O * 2.0));
    for (const k of this._knuckles()) {
      this.draw_circle(new Vector2(k.x, k.y), k.z + O, OUTLINE, true, -1.0, true);
    }
    this.draw_style_box(this._cuff_o, new Rect2(-14 - O, 98 - O, 60 + O * 2.0, 24 + O * 2.0));
    // Fill pass.
    this.draw_style_box(this._palm, new Rect2(-16, 46, 60, 56));
    for (const k of this._knuckles()) {
      this.draw_circle(new Vector2(k.x, k.y), k.z, SKIN, true, -1.0, true);
    }
    this._capsule(new Vector2(0, 13), new Vector2(0, 58), 13.0, SKIN);
    this._capsule(new Vector2(-21, 84), new Vector2(-7, 64), 10.0, SKIN);
    // Soft shade on the palm heel, knuckle creases, nail.
    this.draw_circle(new Vector2(20, 88), 14.0, SKIN_SHADE, true, -1.0, true);
    this.draw_arc(new Vector2(18, 53), 7.0, PI * 0.15, PI * 0.85, 8, OUTLINE, 2.5, true);
    this.draw_arc(new Vector2(30, 58), 7.0, PI * 0.15, PI * 0.85, 8, OUTLINE, 2.5, true);
    this.draw_line(new Vector2(-5, 9), new Vector2(5, 9), new Color(OUTLINE, 0.35), 2.0, true);
    // Saffron cuff with a marigold band.
    this.draw_style_box(this._cuff, new Rect2(-14, 98, 60, 24));
    this.draw_rect(new Rect2(-14, 105, 60, 6), BAND);
  }

  _knuckles() {
    // Curled fingers to the right of the index finger: (x, y, radius).
    const out = [new Vector3(17, 53, 11), new Vector3(29, 57, 11), new Vector3(39, 65, 10)];
    return out;
  }

  _capsule(a, b, r, c) {
    const d = b.sub(a);
    if (d.length() < 0.001) {  // lint-ok: str-length (Vector2.length())
      this.draw_circle(a, r, c, true, -1.0, true);
      return;
    }
    const n = d.normalized().orthogonal().mul(r);
    const pts = [a.add(n), b.add(n), b.sub(n), a.sub(n)];
    this.draw_colored_polygon(pts, c);
    this.draw_circle(a, r, c, true, -1.0, true);
    this.draw_circle(b, r, c, true, -1.0, true);
  }
}

/** Soft white glow disc under the fingertip (alpha pulsed by the press). */
class _Glow extends Node2D {
  _draw() {
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      const f = 1.0 - float(i) / float(steps);
      this.draw_circle(Vector2.ZERO, HandPointer.GLOW_RADIUS * f, new Color(1, 1, 1, 0.22), true, -1.0, true);
    }
  }
}

/** J8 ripple ring. */
class _Ring extends Node2D {
  radius = 10.0;
  alpha = 0.0;

  _draw() {
    if (this.alpha <= 0.0) {
      return;
    }
    this.draw_arc(Vector2.ZERO, this.radius, 0.0, TAU, 40, new Color(1, 1, 1, this.alpha), 3.0, true);
  }
}

export default HandPointer;
