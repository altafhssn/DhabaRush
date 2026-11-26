// CanvasItem and the 2D nodes (Node2D, Sprite2D, Line2D, CanvasLayer),
// Transform2D and CanvasItemMaterial.
//
// Drawing is immediate-mode as in Godot: queue_redraw() marks the item; before
// the next frame is painted the renderer calls the item's built-in drawing
// (_engine_draw), _notification(NOTIFICATION_DRAW), the `draw` signal and
// _draw(), in that order. draw_* calls append commands to the item's list,
// which canvas_render.js replays every frame (with the item's transform,
// inherited modulate and clip) until the next redraw.
//
// Engine-side hooks use their own names (_engine_draw, _engine_gui_input ...)
// so a game class can define _draw / _notification / _gui_input freely, as in
// GDScript, without calling super.
import { Node } from './node.js';
import { Signal, push_error } from './object.js';
import { Vector2, Rect2 } from './math.js';
import { Color } from './color.js';
import { Resource } from './object.js';

// ------------------------------------------------------------------ Transform2D
/** Godot's Transform2D: x / y basis columns and origin (values; copy on read). */
export class Transform2D {
  // Transform2D() | (x: Vector2, y: Vector2, origin: Vector2) | (rotation, position)
  // | (rotation, scale, skew, position) | (xx, xy, yx, yy, ox, oy) | (Transform2D)
  constructor(a, b, c, d, e, f) {
    if (a instanceof Transform2D) { this.x = a.x.copy(); this.y = a.y.copy(); this.origin = a.origin.copy(); return; }
    if (a instanceof Vector2) { this.x = a.copy(); this.y = b.copy(); this.origin = c ? c.copy() : new Vector2(); return; }
    if (typeof a === 'number' && arguments.length === 6) {
      this.x = new Vector2(a, b); this.y = new Vector2(c, d); this.origin = new Vector2(e, f); return;
    }
    if (typeof a === 'number' && arguments.length === 2) {
      const cs = Math.cos(a), sn = Math.sin(a);
      this.x = new Vector2(cs, sn); this.y = new Vector2(-sn, cs); this.origin = b.copy(); return;
    }
    if (typeof a === 'number' && arguments.length === 4) {
      const rot = a, sc = b, skew = c;
      this.x = new Vector2(Math.cos(rot) * sc.x, Math.sin(rot) * sc.x);
      this.y = new Vector2(-Math.sin(rot + skew) * sc.y, Math.cos(rot + skew) * sc.y);
      this.origin = d.copy();
      return;
    }
    this.x = new Vector2(1, 0); this.y = new Vector2(0, 1); this.origin = new Vector2(0, 0);
  }
  static get IDENTITY() { return new Transform2D(); }
  static get FLIP_X() { return new Transform2D(-1, 0, 0, 1, 0, 0); }
  static get FLIP_Y() { return new Transform2D(1, 0, 0, -1, 0, 0); }
  copy() { return new Transform2D(this); }
  eq(o) { return o instanceof Transform2D && this.x.eq(o.x) && this.y.eq(o.y) && this.origin.eq(o.origin); }
  is_equal_approx(o) { return this.x.is_equal_approx(o.x) && this.y.is_equal_approx(o.y) && this.origin.is_equal_approx(o.origin); }
  is_finite() { return this.x.is_finite() && this.y.is_finite() && this.origin.is_finite(); }
  get_origin() { return this.origin.copy(); }
  basis_determinant() { return this.x.x * this.y.y - this.x.y * this.y.x; }
  determinant() { return this.basis_determinant(); }
  get_rotation() { return Math.atan2(this.x.y, this.x.x); }
  get_scale() {
    const s = Math.sign(this.basis_determinant()) || 1;
    return new Vector2(this.x.length(), s * this.y.length());
  }
  get_skew() {
    const det = this.basis_determinant();
    return Math.acos(Math.max(-1, Math.min(1, this.x.normalized().dot(this.y.normalized().mul(Math.sign(det) || 1))))) - Math.PI * 0.5;
  }
  /** this * v (Vector2), this * t (Transform2D). */
  mul(o) {
    if (o instanceof Vector2) return this.xform(o);
    if (o instanceof Transform2D) {
      const r = new Transform2D();
      r.origin = this.xform(o.origin);
      r.x = this.basis_xform(o.x);
      r.y = this.basis_xform(o.y);
      return r;
    }
    if (o instanceof Rect2) return this.xform_rect(o);
    if (Array.isArray(o)) return o.map(p => this.xform(p));
    return this.copy();
  }
  xform(v) { return new Vector2(this.x.x * v.x + this.y.x * v.y + this.origin.x, this.x.y * v.x + this.y.y * v.y + this.origin.y); }
  basis_xform(v) { return new Vector2(this.x.x * v.x + this.y.x * v.y, this.x.y * v.x + this.y.y * v.y); }
  basis_xform_inv(v) { return new Vector2(this.x.dot(v), this.y.dot(v)); }
  xform_inv(v) { const d = v.sub(this.origin); return new Vector2(this.x.dot(d), this.y.dot(d)); }
  xform_rect(r) {
    const pts = [r.position, new Vector2(r.position.x + r.size.x, r.position.y), r.position.add(r.size),
      new Vector2(r.position.x, r.position.y + r.size.y)].map(p => this.xform(p));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    return new Rect2(x0, y0, x1 - x0, y1 - y0);
  }
  affine_inverse() {
    const det = this.basis_determinant();
    const r = new Transform2D();
    if (det === 0) return r;
    const idet = 1 / det;
    r.x = new Vector2(this.y.y * idet, -this.x.y * idet);
    r.y = new Vector2(-this.y.x * idet, this.x.x * idet);
    r.origin = r.basis_xform(this.origin.neg());
    return r;
  }
  inverse() {
    const r = new Transform2D(this.x.x, this.y.x, this.x.y, this.y.y, 0, 0);
    r.origin = r.basis_xform(this.origin.neg());
    return r;
  }
  scaled(s) {
    const r = this.copy();
    r.x = new Vector2(r.x.x * s.x, r.x.y * s.y);
    r.y = new Vector2(r.y.x * s.x, r.y.y * s.y);
    r.origin = new Vector2(r.origin.x * s.x, r.origin.y * s.y);
    return r;
  }
  scaled_local(s) { const r = this.copy(); r.x = r.x.mul(s.x); r.y = r.y.mul(s.y); return r; }
  rotated(a) { return new Transform2D(a, new Vector2()).mul(this); }
  rotated_local(a) { return this.mul(new Transform2D(a, new Vector2())); }
  translated(o) { const r = this.copy(); r.origin = r.origin.add(o); return r; }
  translated_local(o) { const r = this.copy(); r.origin = r.origin.add(this.basis_xform(o)); return r; }
  orthonormalized() {
    const r = this.copy();
    const x = r.x.normalized();
    let y = r.y.sub(x.mul(x.dot(r.y))).normalized();
    r.x = x; r.y = y;
    return r;
  }
  interpolate_with(t, w) {
    const r1 = this.get_rotation(), r2 = t.get_rotation();
    const s = this.get_scale().lerp(t.get_scale(), w);
    let d = r2 - r1;
    d = ((d + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    return new Transform2D(r1 + d * w, s, 0, this.origin.lerp(t.origin, w));
  }
  looking_at(target) {
    const r = this.copy();
    const a = target.sub(this.origin).angle();
    const s = this.get_scale();
    return new Transform2D(a, s, 0, r.origin);
  }
  /** [a, b, c, d, e, f] for Canvas2D setTransform. */
  _m() { return [this.x.x, this.x.y, this.y.x, this.y.y, this.origin.x, this.origin.y]; }
  toString() { return `[X: ${this.x}, Y: ${this.y}, O: ${this.origin}]`; }
}

// Plain 6-number affine matrices for the renderer (no allocation per item).
export const M_IDENT = Object.freeze([1, 0, 0, 1, 0, 0]);
export function m_mul(a, b) {
  return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
}
export const m_of = (t) => [t.x.x, t.x.y, t.y.x, t.y.y, t.origin.x, t.origin.y];
export const t_of = (m) => new Transform2D(m[0], m[1], m[2], m[3], m[4], m[5]);

// ------------------------------------------------------------------ draw ops
export const OP_RECT = 1, OP_CIRCLE = 2, OP_LINE = 3, OP_POLYLINE = 4, OP_POLYGON = 5, OP_STYLE = 6,
  OP_TEXTURE = 7, OP_XFORM = 8, OP_MULTILINE = 9, OP_DASHED = 10, OP_ARC = 11, OP_NINEPATCH = 12;

const flat = (pts) => {
  const a = new Array(pts.length * 2);
  for (let i = 0; i < pts.length; i++) { a[i * 2] = pts[i].x; a[i * 2 + 1] = pts[i].y; }
  return a;
};
const ccopy = (c) => c instanceof Color ? new Color(c.r, c.g, c.b, c.a) : (c ? new Color(c) : Color.WHITE);

// ------------------------------------------------------------------ notifications
export const NOTIFICATION_TRANSFORM_CHANGED = 2000, NOTIFICATION_LOCAL_TRANSFORM_CHANGED = 35,
  NOTIFICATION_DRAW = 30, NOTIFICATION_VISIBILITY_CHANGED = 31, NOTIFICATION_ENTER_CANVAS = 32,
  NOTIFICATION_EXIT_CANVAS = 33, NOTIFICATION_WORLD_2D_CHANGED = 36;

/** Items waiting for a redraw (insertion order), flushed by the renderer. */
export const redraw_queue = new Set();
/** CanvasItems whose parent is not a CanvasItem (each starts a draw tree), and CanvasLayers. */
export const canvas_roots = new Set();
export const canvas_layers = new Set();
let _xform_listeners = 0;
let _warned_draw = false;

// ------------------------------------------------------------------ CanvasItem
export class CanvasItem extends Node {
  static NOTIFICATION_TRANSFORM_CHANGED = NOTIFICATION_TRANSFORM_CHANGED;
  static NOTIFICATION_LOCAL_TRANSFORM_CHANGED = NOTIFICATION_LOCAL_TRANSFORM_CHANGED;
  static NOTIFICATION_DRAW = NOTIFICATION_DRAW;
  static NOTIFICATION_VISIBILITY_CHANGED = NOTIFICATION_VISIBILITY_CHANGED;
  static NOTIFICATION_ENTER_CANVAS = NOTIFICATION_ENTER_CANVAS;
  static NOTIFICATION_EXIT_CANVAS = NOTIFICATION_EXIT_CANVAS;
  static NOTIFICATION_WORLD_2D_CHANGED = NOTIFICATION_WORLD_2D_CHANGED;
  static TEXTURE_FILTER_PARENT_NODE = 0; static TEXTURE_FILTER_NEAREST = 1; static TEXTURE_FILTER_LINEAR = 2;
  static TEXTURE_FILTER_NEAREST_WITH_MIPMAPS = 3; static TEXTURE_FILTER_LINEAR_WITH_MIPMAPS = 4;
  static TEXTURE_FILTER_NEAREST_WITH_MIPMAPS_ANISOTROPIC = 5; static TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC = 6;
  static TEXTURE_REPEAT_PARENT_NODE = 0; static TEXTURE_REPEAT_DISABLED = 1; static TEXTURE_REPEAT_ENABLED = 2;
  static TEXTURE_REPEAT_MIRROR = 3;
  static CLIP_CHILDREN_DISABLED = 0; static CLIP_CHILDREN_ONLY = 1; static CLIP_CHILDREN_AND_DRAW = 2;

  constructor() {
    super();
    this.add_signals('draw', 'visibility_changed', 'hidden', 'item_rect_changed');
    this.is_canvas_item = true;
    this._visible = true;
    this._modulate = new Color(1, 1, 1, 1);
    this._self_modulate = new Color(1, 1, 1, 1);
    this._z_index = 0;
    this.z_as_relative = true;
    this.y_sort_enabled = false;
    this._top_level = false;
    this.show_behind_parent = false;
    this._clip_children = 0;
    this.texture_filter = 0;
    this.texture_repeat = 0;
    this._material = null;
    this.use_parent_material = false;
    this.light_mask = 1;
    this.visibility_layer = 1;
    this._cmds = [];
    this.__rdirty = false;
    this._drawing = false;
    this._draw_xf = null;
    this._notify_xform = false;
    this._notify_local_xform = false;
  }

  // ---------------------------------------------------------------- visibility
  get visible() { return this._visible; }
  set visible(v) {
    v = !!v;
    if (v === this._visible) return;
    this._visible = v;
    if (!this._tree) return;
    if (!this._parent_visible()) { this._send_notification(NOTIFICATION_VISIBILITY_CHANGED); return; }
    this._handle_visibility_change(v);
  }
  show() { this.visible = true; }
  hide() { this.visible = false; }
  is_visible() { return this._visible; }
  set_visible(v) { this.visible = v; }
  /** Visible itself and through every CanvasItem parent (and its CanvasLayer). */
  is_visible_in_tree() {
    if (!this._visible || !this._tree) return false;
    return this._parent_visible();
  }
  /** Godot's parent_visible_in_tree: CanvasItem parents up to the first
   *  non-CanvasItem, then only the CanvasLayer (if any) counts. */
  _parent_visible() {
    let p = this._parent;
    while (p && p.is_canvas_item) {
      if (!p._visible) return false;
      p = p._parent;
    }
    for (; p; p = p._parent) {
      if (p.is_canvas_layer) return p._visible;
      if (p.is_viewport) return true;
    }
    return true;
  }
  _handle_visibility_change(vis) {
    this._send_notification(NOTIFICATION_VISIBILITY_CHANGED);
    if (vis) this.queue_redraw(); else this.hidden.emit();
    for (const c of this._children) {
      if (c.is_canvas_item && c._visible) c._handle_visibility_change(vis);
    }
  }

  /** Node's setter re-sends TRANSLATION_CHANGED to the script; engine text controls re-translate too. */
  get auto_translate_mode() { return super.auto_translate_mode; }
  set auto_translate_mode(m) {
    const old = super.auto_translate_mode;
    super.auto_translate_mode = m;
    if (this._tree && old !== m && this._engine_notification) this._engine_notification(2010);
  }

  // ---------------------------------------------------------------- modulate / z / material
  get modulate() { return this._modulate.copy(); }
  set modulate(c) {
    if (this._modulate.eq(c)) return;
    this._modulate = ccopy(c);
  }
  get self_modulate() { return this._self_modulate.copy(); }
  set self_modulate(c) { this._self_modulate = ccopy(c); }
  set_modulate(c) { this.modulate = c; }
  get_modulate() { return this.modulate; }
  set_self_modulate(c) { this.self_modulate = c; }
  get z_index() { return this._z_index; }
  set z_index(z) { this._z_index = Math.max(-4096, Math.min(4096, Math.trunc(+z || 0))); }
  get_z_index() { return this._z_index; }
  set_z_index(z) { this.z_index = z; }
  get top_level() { return this._top_level; }
  set top_level(v) { this._top_level = !!v; this._top_level_changed?.(); }
  set_as_top_level(v) { this.top_level = v; }
  is_set_as_top_level() { return this._top_level; }
  get clip_children() { return this._clip_children; }
  set clip_children(v) { this._clip_children = v | 0; this.queue_redraw(); }
  get material() { return this._material; }
  set material(m) { this._material = m || null; }
  set_material(m) { this.material = m; }
  get_material() { return this._material; }
  /** The material that applies (use_parent_material walks up). */
  _effective_material() {
    let n = this;
    while (n && n.is_canvas_item) {
      if (!n.use_parent_material) return n._material;
      n = n._parent;
    }
    return null;
  }
  set_texture_filter(f) { this.texture_filter = f; }
  set_texture_repeat(r) { this.texture_repeat = r; }

  // ---------------------------------------------------------------- tree hooks
  _on_enter_tree() {
    super._on_enter_tree();
    if (!this._parent || !this._parent.is_canvas_item) canvas_roots.add(this);
    this._send_notification(NOTIFICATION_ENTER_CANVAS);
    this.queue_redraw();
  }
  _on_exit_tree() {
    this._send_notification(NOTIFICATION_EXIT_CANVAS);
    canvas_roots.delete(this);
    redraw_queue.delete(this);
    this.__rdirty = false;
    super._on_exit_tree();
  }
  free() {
    redraw_queue.delete(this);
    canvas_roots.delete(this);
    if (this._notify_xform) { this._notify_xform = false; _xform_listeners--; }
    super.free();
  }

  /** Engine + script notification (native handler first, then _notification). */
  _send_notification(what) {
    this._engine_notification?.(what);
    if (this._notification) {
      try { this._notification(what); } catch (e) { console.error(e); }
    }
  }
  notification(what, _reversed = false) { this._send_notification(what); }

  // ---------------------------------------------------------------- transforms
  /** Local transform (Node2D / Control override). */
  get_transform() { return new Transform2D(); }
  _local_m() { return m_of(this.get_transform()); }
  get_parent_item() {
    if (this._top_level) return null;
    const p = this._parent;
    return p && p.is_canvas_item ? p : null;
  }
  get_global_transform() {
    const p = this.get_parent_item();
    return p ? p.get_global_transform().mul(this.get_transform()) : this.get_transform();
  }
  _global_m() {
    const p = this.get_parent_item();
    return p ? m_mul(p._global_m(), this._local_m()) : this._local_m();
  }
  /** The CanvasLayer (or null for the root canvas) this item draws in. */
  get_canvas_layer_node() {
    for (let p = this._parent; p; p = p._parent) {
      if (p.is_canvas_layer) return p;
      if (p.is_viewport) return null;
    }
    return null;
  }
  get_canvas_transform() {
    const l = this.get_canvas_layer_node();
    if (l) return l.get_final_transform();
    const vp = this.get_viewport();
    return vp && vp.canvas_transform ? vp.canvas_transform.copy() : new Transform2D();
  }
  get_global_transform_with_canvas() { return this.get_canvas_transform().mul(this.get_global_transform()); }
  get_screen_transform() {
    const vp = this.get_viewport();
    const f = vp && vp.get_final_transform ? vp.get_final_transform() : new Transform2D();
    return f.mul(this.get_global_transform_with_canvas());
  }
  get_viewport_transform() {
    const vp = this.get_viewport();
    return vp && vp.get_final_transform ? vp.get_final_transform().mul(this.get_canvas_transform()) : this.get_canvas_transform();
  }
  get_viewport_rect() {
    const vp = this.get_viewport();
    return vp && vp.get_visible_rect ? vp.get_visible_rect() : new Rect2();
  }
  get_global_mouse_position() {
    const vp = this.get_viewport();
    const mp = vp && vp.get_mouse_position ? vp.get_mouse_position() : new Vector2();
    return this.get_canvas_transform().affine_inverse().xform(mp);
  }
  get_local_mouse_position() { return this.get_global_transform().affine_inverse().xform(this.get_global_mouse_position()); }
  make_canvas_position_local(p) { return this.get_global_transform().affine_inverse().xform(this.get_canvas_transform().affine_inverse().xform(p)); }
  make_input_local(ev) {
    const t = this.get_global_transform_with_canvas().affine_inverse();
    return ev && ev.xformed_by ? ev.xformed_by(t) : ev;
  }
  get_canvas_item() { return this; }
  get_canvas() { const l = this.get_canvas_layer_node(); return l ? l : this.get_viewport(); }
  get_world_2d() { return null; }
  set_notify_transform(on) {
    on = !!on;
    if (on === this._notify_xform) return;
    this._notify_xform = on;
    _xform_listeners += on ? 1 : -1;
  }
  is_transform_notification_enabled() { return this._notify_xform; }
  set_notify_local_transform(on) { this._notify_local_xform = !!on; }
  is_local_transform_notification_enabled() { return this._notify_local_xform; }
  /** The local transform changed: NOTIFICATION_(LOCAL_)TRANSFORM_CHANGED to listeners. */
  _xform_changed() {
    if (this._notify_local_xform && this._tree) this._send_notification(NOTIFICATION_LOCAL_TRANSFORM_CHANGED);
    if (_xform_listeners > 0 && this._tree) this._propagate_xform_notify();
  }
  _propagate_xform_notify() {
    if (this._notify_xform) this._send_notification(NOTIFICATION_TRANSFORM_CHANGED);
    for (const c of this._children) if (c.is_canvas_item && !c._top_level) c._propagate_xform_notify();
  }
  force_update_transform() {}

  // ---------------------------------------------------------------- redraw
  queue_redraw() {
    if (!this._tree || this.__rdirty || this._freed) return;
    this.__rdirty = true;
    redraw_queue.add(this);
  }
  update() { this.queue_redraw(); }
  /** Rebuilds the command list (renderer; Godot's _redraw_callback). */
  _redraw() {
    this.__rdirty = false;
    redraw_queue.delete(this);
    this._cmds = [];
    if (!this._tree || this._freed || !this.is_visible_in_tree()) return;
    this._drawing = true;
    this._draw_xf = null;
    try {
      if (this._engine_draw) this._engine_draw();
      this._send_notification(NOTIFICATION_DRAW);
      this.draw.emit();
      if (this._draw) this._draw();
    } catch (e) {
      console.error(e);
    } finally {
      this._drawing = false;
    }
  }
  _rec(cmd) {
    if (!this._drawing) {
      if (!_warned_draw) {
        _warned_draw = true;
        push_error('Drawing is only allowed inside this node\'s _draw(), functions connected to its "draw" signal, or when it receives NOTIFICATION_DRAW.');
      }
      return;
    }
    this._cmds.push(cmd);
  }
  _canvas_item_target() { return this; }

  // ---------------------------------------------------------------- draw API (Godot argument order and defaults)
  draw_set_transform(position, rotation = 0, scale = Vector2.ONE) {
    const cs = Math.cos(rotation), sn = Math.sin(rotation);
    const m = [cs * scale.x, sn * scale.x, -sn * scale.y, cs * scale.y, position.x, position.y];
    this._rec({ op: OP_XFORM, m: (m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0) ? null : m });
  }
  draw_set_transform_matrix(xform) {
    const m = m_of(xform);
    this._rec({ op: OP_XFORM, m: (m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0) ? null : m });
  }
  draw_line(from, to, color, width = -1, antialiased = false) {
    this._rec({ op: OP_LINE, p: [from.x, from.y, to.x, to.y], c: ccopy(color), w: width, aa: antialiased });
  }
  draw_dashed_line(from, to, color, width = -1, dash = 2, aligned = true, antialiased = false) {
    const d = to.sub(from);
    const length = d.length();
    const step = d.normalized().mul(dash);
    if (length < dash || step.is_zero_approx()) { this.draw_line(from, to, color, width, antialiased); return; }
    let steps = aligned ? Math.ceil(length / dash) : Math.floor(length / dash);
    if (steps % 2 === 0) steps--;
    let off = from.copy();
    if (aligned) off = off.add(d.normalized().mul((length - steps * dash) / 2));
    const pts = [];
    for (let i = 0; i < steps; i += 2) {
      const a = i === 0 ? from : off;
      const b = (aligned && i === steps - 1) ? to : off.add(step);
      pts.push(a, b);
      off = off.add(step.mul(2));
    }
    this.draw_multiline(pts, color, width, antialiased);
  }
  draw_multiline(points, color, width = -1, antialiased = false) {
    this._rec({ op: OP_MULTILINE, p: flat(points), c: ccopy(color), w: width, aa: antialiased });
  }
  draw_multiline_colors(points, colors, width = -1, antialiased = false) {
    this._rec({ op: OP_MULTILINE, p: flat(points), c: ccopy(colors[0] || Color.WHITE), cs: colors.map(ccopy), w: width, aa: antialiased });
  }
  draw_polyline(points, color, width = -1, antialiased = false) {
    if (!points || points.length < 2) return;
    this._rec({ op: OP_POLYLINE, p: flat(points), c: ccopy(color), w: width, aa: antialiased });
  }
  draw_polyline_colors(points, colors, width = -1, antialiased = false) {
    if (!points || points.length < 2) return;
    this._rec({ op: OP_POLYLINE, p: flat(points), c: ccopy(colors[0] || Color.WHITE), cs: colors.map(ccopy), w: width, aa: antialiased });
  }
  draw_arc(center, radius, start_angle, end_angle, point_count, color, width = -1, antialiased = false) {
    if (point_count < 2) return;
    const delta = Math.max(-Math.PI * 2, Math.min(Math.PI * 2, end_angle - start_angle));
    const p = new Array(point_count * 2);
    for (let i = 0; i < point_count; i++) {
      const th = (i / (point_count - 1)) * delta + start_angle;
      p[i * 2] = center.x + Math.cos(th) * radius;
      p[i * 2 + 1] = center.y + Math.sin(th) * radius;
    }
    this._rec({ op: OP_POLYLINE, p, c: ccopy(color), w: width, aa: antialiased, closed: Math.abs(Math.abs(delta) - Math.PI * 2) < 1e-6 });
  }
  draw_circle(position, radius, color, filled = true, width = -1, antialiased = false) {
    this._rec({ op: OP_CIRCLE, x: position.x, y: position.y, r: radius, c: ccopy(color), f: filled, w: width, aa: antialiased });
  }
  draw_rect(rect, color, filled = true, width = -1, antialiased = false) {
    let x = rect.position.x, y = rect.position.y, w = rect.size.x, h = rect.size.y;
    if (w < 0) { x += w; w = -w; }
    if (h < 0) { y += h; h = -h; }
    this._rec({ op: OP_RECT, x, y, wd: w, ht: h, c: ccopy(color), f: filled, w: width, aa: antialiased });
  }
  draw_colored_polygon(points, color, uvs = null, texture = null) {
    if (!points || points.length < 3) return;
    this._rec({ op: OP_POLYGON, p: flat(points), c: ccopy(color), tex: texture || null, uv: uvs && uvs.length ? flat(uvs) : null });
  }
  draw_polygon(points, colors, uvs = null, texture = null) {
    if (!points || points.length < 3) return;
    const cs = (colors || []).map(ccopy);
    this._rec({ op: OP_POLYGON, p: flat(points), c: cs[0] || Color.WHITE, cs: cs.length > 1 ? cs : null, tex: texture || null, uv: uvs && uvs.length ? flat(uvs) : null });
  }
  draw_primitive(points, colors, uvs, texture = null) {
    if (points.length === 1) { this.draw_circle(points[0], 0.5, colors[0] || Color.WHITE); return; }
    if (points.length === 2) { this.draw_line(points[0], points[1], colors[0] || Color.WHITE); return; }
    this.draw_polygon(points, colors, uvs, texture);
  }
  draw_texture(texture, position, modulate = Color.WHITE) {
    if (!texture) return;
    const s = texture.get_size();
    this._rec({ op: OP_TEXTURE, tex: texture, d: [position.x, position.y, s.x, s.y], s: null, c: ccopy(modulate), tile: false, tr: false });
  }
  draw_texture_rect(texture, rect, tile, modulate = Color.WHITE, transpose = false) {
    if (!texture) return;
    this._rec({ op: OP_TEXTURE, tex: texture, d: [rect.position.x, rect.position.y, rect.size.x, rect.size.y], s: null, c: ccopy(modulate), tile: !!tile, tr: !!transpose });
  }
  draw_texture_rect_region(texture, rect, src_rect, modulate = Color.WHITE, transpose = false, _clip_uv = true) {
    if (!texture) return;
    this._rec({ op: OP_TEXTURE, tex: texture, d: [rect.position.x, rect.position.y, rect.size.x, rect.size.y],
      s: [src_rect.position.x, src_rect.position.y, src_rect.size.x, src_rect.size.y], c: ccopy(modulate), tile: false, tr: !!transpose });
  }
  draw_lcd_texture_rect_region(texture, rect, src_rect, modulate = Color.WHITE) { this.draw_texture_rect_region(texture, rect, src_rect, modulate); }
  draw_msdf_texture_rect_region(texture, rect, src_rect, modulate = Color.WHITE) { this.draw_texture_rect_region(texture, rect, src_rect, modulate); }
  draw_style_box(style_box, rect) { if (style_box && style_box.draw) style_box.draw(this, rect); }
  draw_string(font, pos, text, alignment = 0, width = -1, font_size = 16, modulate = Color.WHITE) {
    if (font) font.draw_string(this, pos, text, alignment, width, font_size, modulate);
  }
  draw_string_outline(font, pos, text, alignment = 0, width = -1, font_size = 16, size = 1, modulate = Color.WHITE) {
    if (font) font.draw_string_outline(this, pos, text, alignment, width, font_size, size, modulate);
  }
  draw_multiline_string(font, pos, text, alignment = 0, width = -1, font_size = 16, max_lines = -1, modulate = Color.WHITE) {
    if (font) font.draw_multiline_string(this, pos, text, alignment, width, font_size, max_lines, modulate);
  }
  draw_char(font, pos, ch, font_size = 16, modulate = Color.WHITE) { if (font) font.draw_char(this, pos, ch, font_size, modulate); }
  draw_char_outline(font, pos, ch, font_size = 16, size = -1, modulate = Color.WHITE) {
    if (font) font.draw_string_outline(this, pos, ch, 0, -1, font_size, Math.max(1, size), modulate);
  }
  draw_mesh() {}
  draw_multimesh() {}
  draw_animation_slice() {}
  draw_end_animation() {}
}

// ------------------------------------------------------------------ Node2D
export class Node2D extends CanvasItem {
  constructor() {
    super();
    this._pos = new Vector2();
    this.__rrot = 0;
    this._scale = new Vector2(1, 1);
    this._skew = 0;
  }
  get position() { return this._pos.copy(); }
  set position(v) { this._pos = new Vector2(v.x, v.y); this._xform_changed(); }
  get rotation() { return this.__rrot; }
  set rotation(v) { this.__rrot = +v; this._xform_changed(); }
  get rotation_degrees() { return this.__rrot * 180 / Math.PI; }
  set rotation_degrees(v) { this.rotation = v * Math.PI / 180; }
  get scale() { return this._scale.copy(); }
  set scale(v) { this._scale = new Vector2(v.x, v.y); this._xform_changed(); }
  get skew() { return this._skew; }
  set skew(v) { this._skew = +v; this._xform_changed(); }
  get transform() { return this.get_transform(); }
  set transform(t) {
    this._pos = t.origin.copy();
    this.__rrot = t.get_rotation();
    this._scale = t.get_scale();
    this._skew = t.get_skew();
    this._xform_changed();
  }
  get_transform() { return new Transform2D(this.__rrot, this._scale, this._skew, this._pos); }
  _local_m() {
    const r = this.__rrot, s = this._scale, k = this._skew;
    if (r === 0 && k === 0) return [s.x, 0, 0, s.y, this._pos.x, this._pos.y];
    return [Math.cos(r) * s.x, Math.sin(r) * s.x, -Math.sin(r + k) * s.y, Math.cos(r + k) * s.y, this._pos.x, this._pos.y];
  }
  set_position(v) { this.position = v; }
  get_position() { return this.position; }
  set_rotation(v) { this.rotation = v; }
  get_rotation() { return this.__rrot; }
  set_scale(v) { this.scale = v; }
  get_scale() { return this.scale; }
  get global_position() { return this.get_global_transform().origin; }
  set global_position(v) {
    const p = this.get_parent_item();
    this.position = p ? p.get_global_transform().affine_inverse().xform(v) : v;
  }
  get global_rotation() { return this.get_global_transform().get_rotation(); }
  set global_rotation(v) {
    const p = this.get_parent_item();
    this.rotation = p ? v - p.get_global_transform().get_rotation() : v;
  }
  get global_rotation_degrees() { return this.global_rotation * 180 / Math.PI; }
  set global_rotation_degrees(v) { this.global_rotation = v * Math.PI / 180; }
  get global_scale() { return this.get_global_transform().get_scale(); }
  set global_scale(v) {
    const p = this.get_parent_item();
    if (!p) { this.scale = v; return; }
    const ps = p.get_global_transform().get_scale();
    this.scale = new Vector2(v.x / (ps.x || 1), v.y / (ps.y || 1));
  }
  get global_transform() { return this.get_global_transform(); }
  set global_transform(t) {
    const p = this.get_parent_item();
    this.transform = p ? p.get_global_transform().affine_inverse().mul(t) : t;
  }
  set_global_position(v) { this.global_position = v; }
  get_global_position() { return this.global_position; }
  rotate(a) { this.rotation = this.__rrot + a; }
  translate(o) { this.position = this._pos.add(o); }
  global_translate(o) { this.global_position = this.global_position.add(o); }
  move_local_x(d, scaled = false) {
    let v = this.get_transform().x;
    if (!scaled) v = v.normalized();
    this.position = this._pos.add(v.mul(d));
  }
  move_local_y(d, scaled = false) {
    let v = this.get_transform().y;
    if (!scaled) v = v.normalized();
    this.position = this._pos.add(v.mul(d));
  }
  apply_scale(r) { this.scale = this._scale.mul(r); }
  look_at(p) { this.rotation = this.__rrot + this.get_angle_to(p); }
  get_angle_to(p) { return this.to_local(p).mul(this._scale).angle(); }
  to_local(p) { return this.get_global_transform().affine_inverse().xform(p); }
  to_global(p) { return this.get_global_transform().xform(p); }
  get_relative_transform_to_parent(parent) {
    let t = new Transform2D();
    for (let n = this; n && n !== parent; n = n._parent) if (n.is_canvas_item) t = n.get_transform().mul(t);
    return t;
  }
}

// ------------------------------------------------------------------ Sprite2D
export class Sprite2D extends Node2D {
  constructor() {
    super();
    this.add_signals('frame_changed', 'texture_changed');
    this._texture = null;
    this._centered = true;
    this.__roffset = new Vector2();
    this._flip_h = false;
    this._flip_v = false;
    this.region_enabled = false;
    this._region = new Rect2();
    this.region_filter_clip_enabled = false;
    this.hframes = 1;
    this.vframes = 1;
    this._frame = 0;
  }
  get texture() { return this._texture; }
  set texture(t) { if (t === this._texture) return; this._texture = t || null; this.queue_redraw(); this.texture_changed.emit(); this.item_rect_changed.emit(); }
  get centered() { return this._centered; }
  set centered(v) { this._centered = !!v; this.queue_redraw(); }
  get offset() { return this.__roffset.copy(); }
  set offset(v) { this.__roffset = new Vector2(v.x, v.y); this.queue_redraw(); }
  get flip_h() { return this._flip_h; }
  set flip_h(v) { this._flip_h = !!v; this.queue_redraw(); }
  get flip_v() { return this._flip_v; }
  set flip_v(v) { this._flip_v = !!v; this.queue_redraw(); }
  get region_rect() { return this._region.copy(); }
  set region_rect(r) { this._region = new Rect2(r); this.queue_redraw(); }
  get frame() { return this._frame; }
  set frame(f) { this._frame = f | 0; this.queue_redraw(); this.frame_changed.emit(); }
  get frame_coords() { return new Vector2(this._frame % this.hframes, Math.floor(this._frame / this.hframes)); }
  set frame_coords(v) { this.frame = v.y * this.hframes + v.x; }
  _src_rect() {
    const ts = this._texture.get_size();
    let r = this.region_enabled ? this._region.copy() : new Rect2(0, 0, ts.x, ts.y);
    const fw = r.size.x / Math.max(1, this.hframes), fh = r.size.y / Math.max(1, this.vframes);
    const fx = this._frame % Math.max(1, this.hframes), fy = Math.floor(this._frame / Math.max(1, this.hframes));
    return new Rect2(r.position.x + fx * fw, r.position.y + fy * fh, fw, fh);
  }
  get_rect() {
    if (!this._texture) return new Rect2();
    const src = this._src_rect();
    let ofs = this.__roffset.copy();
    if (this._centered) ofs = ofs.sub(src.size.div(2));
    return new Rect2(ofs, src.size);
  }
  is_pixel_opaque() { return true; }
  _engine_draw() {
    if (!this._texture) return;
    const src = this._src_rect();
    const dst = this.get_rect();
    let d = [dst.position.x, dst.position.y, dst.size.x, dst.size.y];
    if (this._flip_h) d[2] = -d[2];   // mirrored inside the same rect
    if (this._flip_v) d[3] = -d[3];
    const ts = this._texture.get_size();
    const full = src.position.x === 0 && src.position.y === 0 && src.size.x === ts.x && src.size.y === ts.y;
    this._rec({ op: OP_TEXTURE, tex: this._texture, d, s: full ? null : [src.position.x, src.position.y, src.size.x, src.size.y],
      c: Color.WHITE, tile: false, tr: false });
  }
}

// ------------------------------------------------------------------ Line2D
export class Line2D extends Node2D {
  static LINE_JOINT_SHARP = 0; static LINE_JOINT_BEVEL = 1; static LINE_JOINT_ROUND = 2;
  static LINE_CAP_NONE = 0; static LINE_CAP_BOX = 1; static LINE_CAP_ROUND = 2;
  static LINE_TEXTURE_NONE = 0; static LINE_TEXTURE_TILE = 1; static LINE_TEXTURE_STRETCH = 2;
  constructor() {
    super();
    this._points = [];
    this._width = 10;
    this._default_color = new Color(1, 1, 1, 1);
    this._gradient = null;
    this.width_curve = null;
    this.texture = null;
    this.texture_mode = 0;
    this.joint_mode = 0;
    this.begin_cap_mode = 0;
    this.end_cap_mode = 0;
    this.closed = false;
    this.sharp_limit = 2;
    this.round_precision = 8;
    this.antialiased = false;
  }
  get points() { return this._points.map(p => p.copy()); }
  set points(a) { this._points = (a || []).map(p => new Vector2(p.x, p.y)); this.queue_redraw(); }
  get width() { return this._width; }
  set width(v) { this._width = +v; this.queue_redraw(); }
  get default_color() { return this._default_color.copy(); }
  set default_color(c) { this._default_color = ccopy(c); this.queue_redraw(); }
  get gradient() { return this._gradient; }
  set gradient(g) { this._gradient = g || null; this.queue_redraw(); }
  add_point(p, index = -1) {
    const v = new Vector2(p.x, p.y);
    if (index < 0 || index >= this._points.length) this._points.push(v);
    else this._points.splice(index, 0, v);
    this.queue_redraw();
  }
  set_point_position(i, p) { if (i >= 0 && i < this._points.length) { this._points[i] = new Vector2(p.x, p.y); this.queue_redraw(); } }
  get_point_position(i) { return this._points[i] ? this._points[i].copy() : new Vector2(); }
  get_point_count() { return this._points.length; }
  remove_point(i) { this._points.splice(i, 1); this.queue_redraw(); }
  clear_points() { this._points = []; this.queue_redraw(); }
  _engine_draw() {
    const pts = this._points;
    if (pts.length < 2) return;
    const loop = this.closed ? pts.concat([pts[0]]) : pts;
    let cs = null;
    if (this._gradient) {
      // Colours along the length, as Line2D maps the gradient from the first point to the last.
      let total = 0;
      const acc = [0];
      for (let i = 1; i < loop.length; i++) { total += loop[i].distance_to(loop[i - 1]); acc.push(total); }
      cs = acc.map(d => gradient_sample(this._gradient, total > 0 ? d / total : 0).mul(this._default_color));
    }
    const join = this.joint_mode === 2 ? 'round' : this.joint_mode === 1 ? 'bevel' : 'miter';
    const cap = this.begin_cap_mode === 2 || this.end_cap_mode === 2 ? 'round' : this.begin_cap_mode === 1 ? 'square' : 'butt';
    this._rec({ op: OP_POLYLINE, p: flat(loop), c: cs ? cs[0] : this._default_color.copy(), cs, w: this._width, aa: this.antialiased, join, cap });
  }
}

/** Samples a Gradient-like object (sample(), or offsets + colors arrays). */
export function gradient_sample(g, t) {
  if (!g) return Color.WHITE;
  if (typeof g.sample === 'function' && !g._gd_no_sample) {
    const c = g.sample(t);
    if (c instanceof Color) return c;
  }
  const offs = g.offsets || [], cols = g.colors || [];
  if (!cols.length) return Color.WHITE;
  if (t <= offs[0]) return ccopy(cols[0]);
  for (let i = 1; i < offs.length; i++) {
    if (t <= offs[i]) {
      const k = (t - offs[i - 1]) / Math.max(1e-9, offs[i] - offs[i - 1]);
      return ccopy(cols[i - 1]).lerp(ccopy(cols[i]), k);
    }
  }
  return ccopy(cols[cols.length - 1]);
}

// ------------------------------------------------------------------ CanvasLayer
export class CanvasLayer extends Node {
  constructor() {
    super();
    this.add_signals('visibility_changed');
    this.is_canvas_layer = true;
    this._layer = 1;
    this._visible = true;
    this.__roffset = new Vector2();
    this._rotation = 0;
    this._scale = new Vector2(1, 1);
    this.follow_viewport_enabled = false;
    this.follow_viewport_scale = 1;
    this.custom_viewport = null;
  }
  get layer() { return this._layer; }
  set layer(v) { this._layer = v | 0; }
  get visible() { return this._visible; }
  set visible(v) {
    v = !!v;
    if (v === this._visible) return;
    this._visible = v;
    this.visibility_changed.emit();
    if (!this._tree) return;
    const walk = (n) => {
      for (const c of n._children) {
        if (c.is_canvas_item) { if (c._visible) c._handle_visibility_change(v); }
        else if (!c.is_canvas_layer && !c.is_viewport) walk(c);
      }
    };
    walk(this);
  }
  show() { this.visible = true; }
  hide() { this.visible = false; }
  is_visible() { return this._visible; }
  get offset() { return this.__roffset.copy(); }
  set offset(v) { this.__roffset = new Vector2(v.x, v.y); }
  get rotation() { return this._rotation; }
  set rotation(v) { this._rotation = +v; }
  get rotation_degrees() { return this._rotation * 180 / Math.PI; }
  set rotation_degrees(v) { this._rotation = v * Math.PI / 180; }
  get scale() { return this._scale.copy(); }
  set scale(v) { this._scale = new Vector2(v.x, v.y); }
  get transform() { return new Transform2D(this._rotation, this._scale, 0, this.__roffset); }
  set transform(t) { this.__roffset = t.origin.copy(); this._rotation = t.get_rotation(); this._scale = t.get_scale(); }
  get_transform() { return this.transform; }
  get_final_transform() {
    let t = this.transform;
    if (this.follow_viewport_enabled) {
      const vp = this.get_viewport();
      if (vp && vp.canvas_transform) t = vp.canvas_transform.mul(t);
    }
    return t;
  }
  _layer_m() { return m_of(this.get_final_transform()); }
  get_canvas() { return this; }
  _on_enter_tree() { super._on_enter_tree(); canvas_layers.add(this); }
  _on_exit_tree() { canvas_layers.delete(this); super._on_exit_tree(); }
}

// ------------------------------------------------------------------ CanvasItemMaterial
// (Material itself belongs to the 3D layer's material.js; this one only needs Resource.)
export class CanvasItemMaterial extends Resource {
  static BLEND_MODE_MIX = 0; static BLEND_MODE_ADD = 1; static BLEND_MODE_SUB = 2; static BLEND_MODE_MUL = 3;
  static BLEND_MODE_PREMULT_ALPHA = 4;
  static LIGHT_MODE_NORMAL = 0; static LIGHT_MODE_UNSHADED = 1; static LIGHT_MODE_LIGHT_ONLY = 2;
  constructor() {
    super();
    this.render_priority = 0;
    this.next_pass = null;
    this.blend_mode = 0;
    this.light_mode = 0;
    this.particles_animation = false;
    this.particles_anim_h_frames = 1;
    this.particles_anim_v_frames = 1;
    this.particles_anim_loop = false;
  }
}

export { Signal };
