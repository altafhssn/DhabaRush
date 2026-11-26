// Control: Godot's anchor + offset layout, minimum sizes, size flags, the
// theme override / default-theme lookups, mouse filter and the GUI-input
// plumbing input.js drives. Port of scene/gui/control.cpp behaviour (checked
// against tests/ref/ui_ref.json: presets, grow directions, min-size clamps).
import { Vector2, Rect2 } from './math.js';
import { Color } from './color.js';
import { call_deferred, is_instance_valid } from './object.js';
import { CanvasItem, Transform2D } from './canvas_item.js';
import { theme_default, theme_has_default, DefaultTheme } from './canvas_style.js';
import { text_state } from './text.js';

export const NOTIFICATION_RESIZED = 40, NOTIFICATION_MOUSE_ENTER = 41, NOTIFICATION_MOUSE_EXIT = 42,
  NOTIFICATION_FOCUS_ENTER = 43, NOTIFICATION_FOCUS_EXIT = 44, NOTIFICATION_THEME_CHANGED = 45,
  NOTIFICATION_SCROLL_BEGIN = 47, NOTIFICATION_SCROLL_END = 48, NOTIFICATION_LAYOUT_DIRECTION_CHANGED = 49,
  NOTIFICATION_MOUSE_ENTER_SELF = 60, NOTIFICATION_MOUSE_EXIT_SELF = 61;

const PRESET_TOP_LEFT = 0, PRESET_TOP_RIGHT = 1, PRESET_BOTTOM_LEFT = 2, PRESET_BOTTOM_RIGHT = 3,
  PRESET_CENTER_LEFT = 4, PRESET_CENTER_TOP = 5, PRESET_CENTER_RIGHT = 6, PRESET_CENTER_BOTTOM = 7,
  PRESET_CENTER = 8, PRESET_LEFT_WIDE = 9, PRESET_TOP_WIDE = 10, PRESET_RIGHT_WIDE = 11, PRESET_BOTTOM_WIDE = 12,
  PRESET_VCENTER_WIDE = 13, PRESET_HCENTER_WIDE = 14, PRESET_FULL_RECT = 15;
const PRESET_MODE_MINSIZE = 0, PRESET_MODE_KEEP_WIDTH = 1, PRESET_MODE_KEEP_HEIGHT = 2, PRESET_MODE_KEEP_SIZE = 3;
const SIZE_FILL = 1, SIZE_EXPAND = 2;
const MOUSE_FILTER_STOP = 0, MOUSE_FILTER_PASS = 1, MOUSE_FILTER_IGNORE = 2;
const GROW_BEGIN = 0, GROW_END = 1, GROW_BOTH = 2;

const KIND = { font: 'fonts', font_size: 'font_sizes', color: 'colors', constant: 'consts', stylebox: 'styles', icon: 'icons' };
const _chains = new WeakMap();
/** Theme type names along the class chain (most derived engine type first). */
function type_chain(ctor) {
  let c = _chains.get(ctor);
  if (c) return c;
  c = [];
  for (let k = ctor; k && k !== Object; k = Object.getPrototypeOf(k)) {
    if (Object.prototype.hasOwnProperty.call(k, '_theme_type')) c.push(k._theme_type);
  }
  _chains.set(ctor, c);
  return c;
}

/** Controls with no Control ancestor (or top_level): where GUI picking starts (Godot's gui.roots). */
export const gui_roots = new Set();

/** Live text controls, re-shaped when a font face finishes loading. */
export const text_controls = new Set();
text_state.listeners.add(() => {
  for (const c of text_controls) {
    if (!is_instance_valid(c)) { text_controls.delete(c); continue; }
    c._text_font_reloaded?.();
  }
});

export class Control extends CanvasItem {
  static _theme_type = 'Control';
  static NOTIFICATION_RESIZED = NOTIFICATION_RESIZED; static NOTIFICATION_MOUSE_ENTER = NOTIFICATION_MOUSE_ENTER;
  static NOTIFICATION_MOUSE_EXIT = NOTIFICATION_MOUSE_EXIT; static NOTIFICATION_FOCUS_ENTER = NOTIFICATION_FOCUS_ENTER;
  static NOTIFICATION_FOCUS_EXIT = NOTIFICATION_FOCUS_EXIT; static NOTIFICATION_THEME_CHANGED = NOTIFICATION_THEME_CHANGED;
  static NOTIFICATION_SCROLL_BEGIN = NOTIFICATION_SCROLL_BEGIN; static NOTIFICATION_SCROLL_END = NOTIFICATION_SCROLL_END;
  static NOTIFICATION_LAYOUT_DIRECTION_CHANGED = NOTIFICATION_LAYOUT_DIRECTION_CHANGED;
  static NOTIFICATION_MOUSE_ENTER_SELF = NOTIFICATION_MOUSE_ENTER_SELF; static NOTIFICATION_MOUSE_EXIT_SELF = NOTIFICATION_MOUSE_EXIT_SELF;
  static PRESET_TOP_LEFT = 0; static PRESET_TOP_RIGHT = 1; static PRESET_BOTTOM_LEFT = 2; static PRESET_BOTTOM_RIGHT = 3;
  static PRESET_CENTER_LEFT = 4; static PRESET_CENTER_TOP = 5; static PRESET_CENTER_RIGHT = 6; static PRESET_CENTER_BOTTOM = 7;
  static PRESET_CENTER = 8; static PRESET_LEFT_WIDE = 9; static PRESET_TOP_WIDE = 10; static PRESET_RIGHT_WIDE = 11;
  static PRESET_BOTTOM_WIDE = 12; static PRESET_VCENTER_WIDE = 13; static PRESET_HCENTER_WIDE = 14; static PRESET_FULL_RECT = 15;
  static PRESET_MODE_MINSIZE = 0; static PRESET_MODE_KEEP_WIDTH = 1; static PRESET_MODE_KEEP_HEIGHT = 2; static PRESET_MODE_KEEP_SIZE = 3;
  static SIZE_SHRINK_BEGIN = 0; static SIZE_FILL = 1; static SIZE_EXPAND = 2; static SIZE_EXPAND_FILL = 3;
  static SIZE_SHRINK_CENTER = 4; static SIZE_SHRINK_END = 8;
  static MOUSE_FILTER_STOP = 0; static MOUSE_FILTER_PASS = 1; static MOUSE_FILTER_IGNORE = 2;
  static GROW_DIRECTION_BEGIN = 0; static GROW_DIRECTION_END = 1; static GROW_DIRECTION_BOTH = 2;
  static ANCHOR_BEGIN = 0; static ANCHOR_END = 1;
  static FOCUS_NONE = 0; static FOCUS_CLICK = 1; static FOCUS_ALL = 2; static FOCUS_ACCESSIBILITY = 3;
  static CURSOR_ARROW = 0; static CURSOR_IBEAM = 1; static CURSOR_POINTING_HAND = 2; static CURSOR_CROSS = 3;
  static CURSOR_WAIT = 4; static CURSOR_BUSY = 5; static CURSOR_DRAG = 6; static CURSOR_CAN_DROP = 7;
  static CURSOR_FORBIDDEN = 8; static CURSOR_VSIZE = 9; static CURSOR_HSIZE = 10; static CURSOR_BDIAGSIZE = 11;
  static CURSOR_FDIAGSIZE = 12; static CURSOR_MOVE = 13; static CURSOR_VSPLIT = 14; static CURSOR_HSPLIT = 15; static CURSOR_HELP = 16;
  static LAYOUT_DIRECTION_INHERITED = 0; static LAYOUT_DIRECTION_APPLICATION_LOCALE = 1; static LAYOUT_DIRECTION_LTR = 2;
  static LAYOUT_DIRECTION_RTL = 3; static LAYOUT_DIRECTION_SYSTEM_LOCALE = 4;
  static TEXT_DIRECTION_INHERITED = 3; static TEXT_DIRECTION_AUTO = 0; static TEXT_DIRECTION_LTR = 1; static TEXT_DIRECTION_RTL = 2;

  constructor() {
    super();
    this.add_signals('resized', 'gui_input', 'mouse_entered', 'mouse_exited', 'focus_entered', 'focus_exited',
      'size_flags_changed', 'minimum_size_changed', 'theme_changed');
    this.is_control = true;
    this._anchor = [0, 0, 0, 0];
    this.__roffset = [0, 0, 0, 0];
    this._pos_cache = new Vector2();
    this._size_cache = new Vector2();
    this._custom_min = new Vector2();
    this._min_cache = null;
    this._last_min = new Vector2();
    this._min_update_pending = false;
    this._pivot = new Vector2();
    this._crot = 0;
    this._cscale = new Vector2(1, 1);
    this._h_grow = GROW_END;
    this._v_grow = GROW_END;
    this._sf_h = SIZE_FILL;
    this._sf_v = SIZE_FILL;
    this._stretch = 1;
    this._mouse_filter = MOUSE_FILTER_STOP;
    this.mouse_force_pass_scroll_events = true;
    this.mouse_default_cursor_shape = 0;
    this.mouse_behavior_recursive = 0;
    this._clip_contents = false;
    this.focus_mode = 0;
    this.focus_behavior_recursive = 0;
    this.focus_neighbor_left = ''; this.focus_neighbor_top = ''; this.focus_neighbor_right = ''; this.focus_neighbor_bottom = '';
    this.focus_next = ''; this.focus_previous = '';
    this.tooltip_text = '';
    this.tooltip_auto_translate_mode = 0;
    this._theme = null;
    this.theme_type_variation = '';
    this.layout_direction = 0;
    this.localize_numeral_system = true;
    this.shortcut_context = null;
    this._ov = null;
    this._ov_watch = null;
    this._vp_conn = null;
    this._parent_ctl_conn = null;
  }

  // ---------------------------------------------------------------- transform
  get_transform() {
    const s = this._cscale, r = this._crot, pv = this._pivot;
    const cs = Math.cos(r), sn = Math.sin(r);
    const bx = new Vector2(cs * s.x, sn * s.x), by = new Vector2(-sn * s.y, cs * s.y);
    const t = new Transform2D(bx, by, new Vector2());
    const o = pv.sub(t.basis_xform(pv)).add(this._pos_cache);
    t.origin = o;
    return t;
  }
  _local_m() {
    const s = this._cscale, r = this._crot, pv = this._pivot, p = this._pos_cache;
    if (r === 0) {
      return [s.x, 0, 0, s.y, pv.x - s.x * pv.x + p.x, pv.y - s.y * pv.y + p.y];
    }
    const cs = Math.cos(r), sn = Math.sin(r);
    const a = cs * s.x, b = sn * s.x, c = -sn * s.y, d = cs * s.y;
    return [a, b, c, d, pv.x - (a * pv.x + c * pv.y) + p.x, pv.y - (b * pv.x + d * pv.y) + p.y];
  }
  /** The transform the renderer uses: origin snapped to whole pixels as
   *  gui/common/snap_controls_to_pixels does (unless rotated off 90 degrees). */
  _render_m() {
    const m = this._local_m();
    if (Control.snap_controls_to_pixels && Math.abs(Math.sin(this._crot * 4)) < 0.00001) {
      m[4] = Math.floor(m[4] + 0.5);
      m[5] = Math.floor(m[5] + 0.5);
    }
    return m;
  }
  get rotation() { return this._crot; }
  set rotation(v) { this._crot = +v; this.queue_redraw(); this._xform_changed(); }
  get rotation_degrees() { return this._crot * 180 / Math.PI; }
  set rotation_degrees(v) { this.rotation = v * Math.PI / 180; }
  get scale() { return this._cscale.copy(); }
  set scale(v) { this._cscale = new Vector2(v.x, v.y); this.queue_redraw(); this._xform_changed(); }
  get pivot_offset() { return this._pivot.copy(); }
  set pivot_offset(v) { this._pivot = new Vector2(v.x, v.y); this.queue_redraw(); this._xform_changed(); }
  set_rotation(v) { this.rotation = v; }
  get_rotation() { return this._crot; }
  set_scale(v) { this.scale = v; }
  get_scale() { return this.scale; }
  set_pivot_offset(v) { this.pivot_offset = v; }

  // ---------------------------------------------------------------- geometry
  get position() { return this._pos_cache.copy(); }
  set position(v) { this.set_position(v, false); }
  get size() { return this._size_cache.copy(); }
  set size(v) { this.set_size(v, false); }
  get_position() { return this._pos_cache.copy(); }
  get_size() { return this._size_cache.copy(); }
  get_begin() { return new Vector2(this.__roffset[0], this.__roffset[1]); }
  get_end() { return new Vector2(this.__roffset[2], this.__roffset[3]); }
  set_begin(v) { this.__roffset[0] = v.x; this.__roffset[1] = v.y; this._size_changed(); }
  set_end(v) { this.__roffset[2] = v.x; this.__roffset[3] = v.y; this._size_changed(); }
  set_position(p, keep_offsets = false) {
    const r = new Rect2(p, this._size_cache);
    if (keep_offsets) this._compute_anchors(r); else this._compute_offsets(r);
    this._size_changed();
  }
  set_size(s, keep_offsets = false) {
    let w = s.x, h = s.y;
    const min = this.get_combined_minimum_size();
    if (w < min.x) w = min.x;
    if (h < min.y) h = min.y;
    const r = new Rect2(this._pos_cache, new Vector2(w, h));
    if (keep_offsets) this._compute_anchors(r); else this._compute_offsets(r);
    this._size_changed();
  }
  set_rect(r) {
    this._anchor = [0, 0, 0, 0];
    this._compute_offsets(r);
    if (this._tree) this._size_changed();
  }
  get_rect() {
    const t = this.get_transform();
    return new Rect2(t.origin, t.get_scale().mul(this._size_cache));
  }
  get_global_rect() {
    const t = this.get_global_transform();
    return new Rect2(t.origin, t.get_scale().mul(this._size_cache));
  }
  get_screen_position() { return this.get_global_transform_with_canvas().origin; }
  get global_position() { return this.get_global_transform().origin; }
  set global_position(v) { this.set_global_position(v, false); }
  get_global_position() { return this.global_position; }
  set_global_position(p, keep_offsets = false) {
    const pi = this.get_parent_item();
    const inv = pi ? pi.get_global_transform().affine_inverse() : new Transform2D();
    this.set_position(inv.xform(p), keep_offsets);
  }
  get_anchorable_rect() { return new Rect2(0, 0, this._size_cache.x, this._size_cache.y); }
  get_parent_anchorable_rect() {
    if (!this._tree) return new Rect2();
    const pi = this.get_parent_item();
    if (pi) return pi.is_control ? pi.get_anchorable_rect() : new Rect2();
    const vp = this.get_viewport();
    return vp && vp.get_visible_rect ? vp.get_visible_rect() : new Rect2(0, 0, 720, 1280);
  }
  get_parent_area_size() { return this.get_parent_anchorable_rect().size; }
  get_parent_control() {
    if (this._top_level) return null;
    for (let p = this._parent; p; p = p._parent) {
      if (p.is_control) return p;
      if (!p.is_canvas_item) return null;
      if (p._top_level) return null;
    }
    return null;
  }
  _compute_offsets(r) {
    const ps = this.get_parent_anchorable_rect().size;
    const a = this._anchor;
    this.__roffset = [r.position.x - a[0] * ps.x, r.position.y - a[1] * ps.y,
      r.position.x + r.size.x - a[2] * ps.x, r.position.y + r.size.y - a[3] * ps.y];
  }
  _compute_anchors(r) {
    const ps = this.get_parent_anchorable_rect().size;
    const o = this.__roffset;
    this._anchor = [ps.x !== 0 ? (r.position.x - o[0]) / ps.x : 0, ps.y !== 0 ? (r.position.y - o[1]) / ps.y : 0,
      ps.x !== 0 ? (r.position.x + r.size.x - o[2]) / ps.x : 0, ps.y !== 0 ? (r.position.y + r.size.y - o[3]) / ps.y : 0];
  }
  /** Recomputes position / size from anchors + offsets (Control::_size_changed). */
  _size_changed() {
    const pr = this.get_parent_anchorable_rect();
    const e = new Array(4);
    for (let i = 0; i < 4; i++) e[i] = this.__roffset[i] + this._anchor[i] * ((i & 1) ? pr.size.y : pr.size.x);
    let px = e[0], py = e[1], sw = e[2] - e[0], sh = e[3] - e[1];
    const min = this.get_combined_minimum_size();
    if (min.x > sw) {
      if (this._h_grow === GROW_BEGIN) px += sw - min.x;
      else if (this._h_grow === GROW_BOTH) px += 0.5 * (sw - min.x);
      sw = min.x;
    }
    if (min.y > sh) {
      if (this._v_grow === GROW_BEGIN) py += sh - min.y;
      else if (this._v_grow === GROW_BOTH) py += 0.5 * (sh - min.y);
      sh = min.y;
    }
    const np = new Vector2(px, py), ns = new Vector2(sw, sh);
    const pos_changed = !np.is_equal_approx(this._pos_cache);
    const size_changed = !ns.is_equal_approx(this._size_cache);
    if (pos_changed) this._pos_cache = np;
    if (size_changed) this._size_cache = ns;
    if (this._tree) {
      if (pos_changed || size_changed) this._xform_changed();
      if (size_changed) {
        this._send_notification(NOTIFICATION_RESIZED);
        this.resized.emit();
      }
      if (pos_changed || size_changed) {
        if (size_changed) this.queue_redraw();
        this.item_rect_changed.emit();
        if (size_changed) this._layout_children();
      }
    }
  }
  /** Children anchored to this control follow its size (item_rect_changed in Godot). */
  _layout_children() {
    for (const c of this._children) if (c.is_control && !c._top_level && c._tree) c._size_changed();
  }

  // anchors / offsets
  get anchor_left() { return this._anchor[0]; }
  set anchor_left(v) { this.set_anchor(0, v); }
  get anchor_top() { return this._anchor[1]; }
  set anchor_top(v) { this.set_anchor(1, v); }
  get anchor_right() { return this._anchor[2]; }
  set anchor_right(v) { this.set_anchor(2, v); }
  get anchor_bottom() { return this._anchor[3]; }
  set anchor_bottom(v) { this.set_anchor(3, v); }
  get offset_left() { return this.__roffset[0]; }
  set offset_left(v) { this.set_offset(0, v); }
  get offset_top() { return this.__roffset[1]; }
  set offset_top(v) { this.set_offset(1, v); }
  get offset_right() { return this.__roffset[2]; }
  set offset_right(v) { this.set_offset(2, v); }
  get offset_bottom() { return this.__roffset[3]; }
  set offset_bottom(v) { this.set_offset(3, v); }
  get_anchor(side) { return this._anchor[side]; }
  get_offset(side) { return this.__roffset[side]; }
  set_offset(side, v) {
    if (this.__roffset[side] === +v) return;
    this.__roffset[side] = +v;
    this._size_changed();
  }
  set_anchor(side, anchor, keep_offset = false, push_opposite = true) {
    const pr = this.get_parent_anchorable_rect();
    const range = (side === 0 || side === 2) ? pr.size.x : pr.size.y;
    const opp = (side + 2) % 4;
    const prev = this.__roffset[side] + this._anchor[side] * range;
    const prev_opp = this.__roffset[opp] + this._anchor[opp] * range;
    this._anchor[side] = +anchor;
    if (((side === 0 || side === 1) && this._anchor[side] > this._anchor[opp]) ||
      ((side === 2 || side === 3) && this._anchor[side] < this._anchor[opp])) {
      if (push_opposite) this._anchor[opp] = this._anchor[side]; else this._anchor[side] = this._anchor[opp];
    }
    if (!keep_offset) {
      this.__roffset[side] = prev - this._anchor[side] * range;
      if (push_opposite) this.__roffset[opp] = prev_opp - this._anchor[opp] * range;
    }
    if (this._tree) this._size_changed();
    this.queue_redraw();
  }
  set_anchor_and_offset(side, anchor, offset, push_opposite = false) {
    this.set_anchor(side, anchor, false, push_opposite);
    this.set_offset(side, offset);
  }
  set_anchors_preset(preset, keep_offsets = false) {
    const p = preset;
    // left
    if ([0, 2, 4, 10, 12, 9, 14, 15].includes(p)) this.set_anchor(0, 0, keep_offsets);
    else if ([5, 7, 8, 13].includes(p)) this.set_anchor(0, 0.5, keep_offsets);
    else if ([1, 3, 6, 11].includes(p)) this.set_anchor(0, 1, keep_offsets);
    // top
    if ([0, 1, 5, 9, 11, 10, 13, 15].includes(p)) this.set_anchor(1, 0, keep_offsets);
    else if ([4, 6, 8, 14].includes(p)) this.set_anchor(1, 0.5, keep_offsets);
    else if ([2, 3, 7, 12].includes(p)) this.set_anchor(1, 1, keep_offsets);
    // right
    if ([0, 2, 4, 9].includes(p)) this.set_anchor(2, 0, keep_offsets);
    else if ([5, 7, 8, 13].includes(p)) this.set_anchor(2, 0.5, keep_offsets);
    else if ([1, 3, 6, 10, 11, 12, 14, 15].includes(p)) this.set_anchor(2, 1, keep_offsets);
    // bottom
    if ([0, 1, 5, 10].includes(p)) this.set_anchor(3, 0, keep_offsets);
    else if ([4, 6, 8, 14].includes(p)) this.set_anchor(3, 0.5, keep_offsets);
    else if ([2, 3, 7, 9, 11, 12, 13, 15].includes(p)) this.set_anchor(3, 1, keep_offsets);
  }
  set_offsets_preset(preset, resize_mode = PRESET_MODE_MINSIZE, margin = 0) {
    const p = preset;
    let nw = this._size_cache.x, nh = this._size_cache.y;
    const min = this.get_minimum_size();
    if (resize_mode === PRESET_MODE_MINSIZE || resize_mode === PRESET_MODE_KEEP_HEIGHT) nw = min.x;
    if (resize_mode === PRESET_MODE_MINSIZE || resize_mode === PRESET_MODE_KEEP_WIDTH) nh = min.y;
    const pr = this.get_parent_anchorable_rect();
    const pw = pr.size.x, ph = pr.size.y, px = 0, py = 0;
    const a = this._anchor, o = this.__roffset;
    if ([0, 2, 4, 10, 12, 9, 14, 15].includes(p)) o[0] = pw * (0 - a[0]) + margin + px;
    else if ([5, 7, 8, 13].includes(p)) o[0] = pw * (0.5 - a[0]) - nw / 2 + px;
    else if ([1, 3, 6, 11].includes(p)) o[0] = pw * (1 - a[0]) - nw - margin + px;
    if ([0, 1, 5, 9, 11, 10, 13, 15].includes(p)) o[1] = ph * (0 - a[1]) + margin + py;
    else if ([4, 6, 8, 14].includes(p)) o[1] = ph * (0.5 - a[1]) - nh / 2 + py;
    else if ([2, 3, 7, 12].includes(p)) o[1] = ph * (1 - a[1]) - nh - margin + py;
    if ([0, 2, 4, 9].includes(p)) o[2] = pw * (0 - a[2]) + nw + margin + px;
    else if ([5, 7, 8, 13].includes(p)) o[2] = pw * (0.5 - a[2]) + nw / 2 + px;
    else if ([1, 3, 6, 10, 11, 12, 14, 15].includes(p)) o[2] = pw * (1 - a[2]) - margin + px;
    if ([0, 1, 5, 10].includes(p)) o[3] = ph * (0 - a[3]) + nh + margin + py;
    else if ([4, 6, 8, 14].includes(p)) o[3] = ph * (0.5 - a[3]) + nh / 2 + py;
    else if ([2, 3, 7, 9, 11, 12, 13, 15].includes(p)) o[3] = ph * (1 - a[3]) - margin + py;
    this.queue_redraw();
    this._size_changed();
  }
  set_anchors_and_offsets_preset(preset, resize_mode = PRESET_MODE_MINSIZE, margin = 0) {
    this.set_anchors_preset(preset);
    this.set_offsets_preset(preset, resize_mode, margin);
  }
  /** The `anchors_preset` property (editor layout presets). */
  get anchors_preset() {
    const a = this._anchor;
    for (let p = 0; p < 16; p++) {
      const t = new Control();
      t.set_anchors_preset(p, true);
      if (t._anchor.every((v, i) => v === a[i])) return p;
    }
    return -1;
  }
  set anchors_preset(p) {
    if (p < 0) return;
    this.set_anchors_preset(p);
    if (p <= 8) this.set_offsets_preset(p, PRESET_MODE_KEEP_SIZE);
    else if (p === 9 || p === 11 || p === 13) this.set_offsets_preset(p, PRESET_MODE_KEEP_WIDTH);
    else if (p === 10 || p === 12 || p === 14) this.set_offsets_preset(p, PRESET_MODE_KEEP_HEIGHT);
    else this.set_offsets_preset(p, PRESET_MODE_MINSIZE);
  }
  get grow_horizontal() { return this._h_grow; }
  set grow_horizontal(v) { this._h_grow = v | 0; this._size_changed(); }
  get grow_vertical() { return this._v_grow; }
  set grow_vertical(v) { this._v_grow = v | 0; this._size_changed(); }
  set_h_grow_direction(v) { this.grow_horizontal = v; }
  set_v_grow_direction(v) { this.grow_vertical = v; }
  reset_size() { this.set_size(new Vector2(0, 0)); }
  _top_level_changed() {
    if (!this._tree) return;
    if (this._top_level || !this.get_parent_control()) gui_roots.add(this); else gui_roots.delete(this);
    this._size_changed();
  }

  // ---------------------------------------------------------------- minimum size
  get custom_minimum_size() { return this._custom_min.copy(); }
  set custom_minimum_size(v) {
    const n = new Vector2(v.x, v.y);
    if (n.eq(this._custom_min)) return;
    this._custom_min = n;
    this.update_minimum_size();
  }
  set_custom_minimum_size(v) { this.custom_minimum_size = v; }
  get_custom_minimum_size() { return this.custom_minimum_size; }
  /** The control's own minimum (virtual _get_minimum_size, else the engine type's). */
  get_minimum_size() {
    if (this._get_minimum_size) {
      const v = this._get_minimum_size();
      if (v) return new Vector2(v.x, v.y);
    }
    return this._engine_min_size();
  }
  _engine_min_size() { return new Vector2(0, 0); }
  get_combined_minimum_size() {
    if (!this._min_cache) {
      const m = this.get_minimum_size();
      this._min_cache = new Vector2(Math.max(m.x, this._custom_min.x), Math.max(m.y, this._custom_min.y));
    }
    return this._min_cache.copy();
  }
  /** Invalidates the cached minimum up the tree (Control::update_minimum_size); the
   *  minimum_size_changed signal follows deferred, only when the minimum changed. */
  update_minimum_size() {
    let c = this;
    let first = true;
    while (c && (c._min_cache || first)) {
      first = false;
      c._min_cache = null;
      if (c._top_level) break;
      c = c.get_parent_control();
    }
    if (!this._tree || this._min_update_pending) return;
    if (!this.is_visible_in_tree()) return;
    this._min_update_pending = true;
    call_deferred(this.cb('_update_minimum_size_deferred'));
  }
  _update_minimum_size_deferred() {
    this._min_update_pending = false;
    if (!this._tree) return;
    const m = this.get_combined_minimum_size();
    if (!m.eq(this._last_min)) {
      this._last_min = m;
      this._size_changed();
      this.minimum_size_changed.emit();
    }
  }

  // ---------------------------------------------------------------- size flags / filters
  get size_flags_horizontal() { return this._sf_h; }
  set size_flags_horizontal(v) { if (this._sf_h === (v | 0)) return; this._sf_h = v | 0; this.size_flags_changed.emit(); }
  get size_flags_vertical() { return this._sf_v; }
  set size_flags_vertical(v) { if (this._sf_v === (v | 0)) return; this._sf_v = v | 0; this.size_flags_changed.emit(); }
  get size_flags_stretch_ratio() { return this._stretch; }
  set size_flags_stretch_ratio(v) { if (this._stretch === +v) return; this._stretch = +v; this.size_flags_changed.emit(); }
  set_h_size_flags(v) { this.size_flags_horizontal = v; }
  set_v_size_flags(v) { this.size_flags_vertical = v; }
  get_h_size_flags() { return this._sf_h; }
  get_v_size_flags() { return this._sf_v; }
  set_stretch_ratio(v) { this.size_flags_stretch_ratio = v; }
  get_stretch_ratio() { return this._stretch; }
  get mouse_filter() { return this._mouse_filter; }
  set mouse_filter(v) { this._mouse_filter = v | 0; }
  set_mouse_filter(v) { this.mouse_filter = v; }
  get_mouse_filter() { return this._mouse_filter; }
  get_mouse_filter_with_override() { return this._mouse_filter; }
  get clip_contents() { return this._clip_contents; }
  set clip_contents(v) { this._clip_contents = !!v; this.queue_redraw(); }
  set_clip_contents(v) { this.clip_contents = v; }
  is_clipping_contents() { return this._clip_contents; }
  /** Rect the renderer clips this control (and its children) to, or null. */
  _clip_rect() { return this._clip_contents ? [0, 0, this._size_cache.x, this._size_cache.y] : null; }
  get_cursor_shape(_pos = null) { return this.mouse_default_cursor_shape; }
  set_default_cursor_shape(s) { this.mouse_default_cursor_shape = s; }
  get_default_cursor_shape() { return this.mouse_default_cursor_shape; }
  has_point(p) {
    if (this._has_point) return !!this._has_point(p);
    return p.x >= 0 && p.y >= 0 && p.x < this._size_cache.x && p.y < this._size_cache.y;
  }
  get_tooltip(_pos = null) { return this.tooltip_text; }
  set_tooltip_text(t) { this.tooltip_text = String(t); }
  get_tooltip_text() { return this.tooltip_text; }

  // ---------------------------------------------------------------- GUI events (input.js)
  accept_event() {
    const vp = this._tree ? this.get_viewport() : null;
    if (vp) { vp._gui_event_accepted = true; vp.set_input_as_handled(); }
  }
  /** Control::_call_gui_input: the signal first, then _gui_input, then the engine handler. */
  _call_gui_input(ev) {
    if (ev.device !== -2) this.gui_input.emit(ev);
    const vp = this.get_viewport();
    if (!this._tree || (vp && vp.is_input_handled())) return;
    if (this._gui_input) {
      try { this._gui_input(ev); } catch (e) { console.error(e); }
    }
    if (!this._tree || (vp && vp.is_input_handled())) return;
    if (this._engine_gui_input) this._engine_gui_input(ev);
  }
  _mouse_notify(what) {
    this._send_notification(what);
    if (what === NOTIFICATION_MOUSE_ENTER) this.mouse_entered.emit();
    else if (what === NOTIFICATION_MOUSE_EXIT) this.mouse_exited.emit();
  }
  grab_focus() {
    if (this.focus_mode === 0 || !this._tree) return;
    const vp = this.get_viewport();
    if (!vp) return;
    const old = vp._gui_focus;
    if (old === this) return;
    vp._gui_focus = this;
    if (old && is_instance_valid(old)) { old._send_notification(NOTIFICATION_FOCUS_EXIT); old.focus_exited.emit(); old.queue_redraw(); }
    this._send_notification(NOTIFICATION_FOCUS_ENTER);
    this.focus_entered.emit();
    if (vp.gui_focus_changed) vp.gui_focus_changed.emit(this);
    this.queue_redraw();
  }
  grab_click_focus() { this.grab_focus(); }
  release_focus() {
    const vp = this._tree ? this.get_viewport() : null;
    if (!vp || vp._gui_focus !== this) return;
    vp._gui_focus = null;
    this._send_notification(NOTIFICATION_FOCUS_EXIT);
    this.focus_exited.emit();
    this.queue_redraw();
  }
  has_focus() { const vp = this._tree ? this.get_viewport() : null; return !!vp && vp._gui_focus === this; }
  find_next_valid_focus() { return null; }
  find_prev_valid_focus() { return null; }
  warp_mouse() {}
  force_drag() {}
  set_drag_preview() {}
  is_drag_successful() { return false; }
  is_layout_rtl() { return false; }

  // ---------------------------------------------------------------- tree hooks
  _on_enter_tree() {
    super._on_enter_tree();
    if (this._top_level || !this.get_parent_control()) gui_roots.add(this);
    const pi = this.get_parent_item();
    if (!pi) {
      const vp = this.get_viewport();
      if (vp && vp.size_changed) {
        this._vp_conn = vp;
        vp.size_changed.connect(this.cb('_size_changed'));
      }
    }
    this._min_cache = null;
    this._size_changed();
    this.update_minimum_size();
  }
  _on_exit_tree() {
    gui_roots.delete(this);
    if (this._vp_conn) {
      if (this._vp_conn.size_changed.is_connected(this.cb('_size_changed'))) this._vp_conn.size_changed.disconnect(this.cb('_size_changed'));
      this._vp_conn = null;
    }
    const vp = this.get_viewport();
    if (vp && vp._gui_forget) vp._gui_forget(this);
    super._on_exit_tree();
  }

  // ---------------------------------------------------------------- theme
  get theme() { return this._theme; }
  set theme(t) { this._theme = t || null; this._propagate_theme_changed(); }
  _propagate_theme_changed() {
    this._theme_changed();
    for (const c of this._children) if (c.is_control) c._propagate_theme_changed();
  }
  _ovmap(kind) { return this._ov && this._ov[kind]; }
  _add_override(kind, name, v) {
    this._ov ??= {};
    const m = (this._ov[kind] ??= new Map());
    const old = m.get(name);
    if (old && old.changed && old !== v) this._unwatch(old);
    m.set(name, v);
    if (v && v.changed && (kind === 'styles' || kind === 'fonts')) this._watch(v);
    this._theme_changed();
  }
  _remove_override(kind, name) {
    const m = this._ovmap(kind);
    if (!m || !m.has(name)) return;
    const old = m.get(name);
    if (old && old.changed) this._unwatch(old);
    m.delete(name);
    this._theme_changed();
  }
  _watch(res) {
    this._ov_watch ??= new Map();
    const n = this._ov_watch.get(res) || 0;
    if (n === 0) res.changed.connect(this.cb('_theme_changed'));
    this._ov_watch.set(res, n + 1);
  }
  _unwatch(res) {
    if (!this._ov_watch) return;
    const n = (this._ov_watch.get(res) || 0) - 1;
    if (n <= 0) {
      this._ov_watch.delete(res);
      if (res.changed.is_connected(this.cb('_theme_changed'))) res.changed.disconnect(this.cb('_theme_changed'));
    } else this._ov_watch.set(res, n);
  }
  _theme_changed() {
    this._engine_theme_changed?.();
    if (this._tree) this._send_notification(NOTIFICATION_THEME_CHANGED);
    this.theme_changed.emit();
    this.update_minimum_size();
    this.queue_redraw();
  }
  _theme_lookup(kind, name, type = '') {
    const own = !type || type === this.constructor._theme_type;
    if (own) {
      const m = this._ovmap(kind);
      if (m && m.has(name)) return m.get(name);
    }
    // A Theme resource on this control or a parent control.
    for (let c = this; c; c = c.get_parent_control ? c.get_parent_control() : null) {
      const th = c._theme;
      if (th && th._gd_get) {
        const v = th._gd_get(kind, name, type ? [type] : type_chain(this.constructor));
        if (v !== undefined && v !== null) return v;
      }
    }
    return theme_default(kind, name, type ? [type] : type_chain(this.constructor));
  }
  _theme_has(kind, name, type = '') {
    const m = this._ovmap(kind);
    if ((!type || type === this.constructor._theme_type) && m && m.has(name)) return true;
    return theme_has_default(kind, name, type ? [type] : type_chain(this.constructor));
  }
  add_theme_font_override(name, v) { if (v == null) this._remove_override('fonts', name); else this._add_override('fonts', name, v); }
  add_theme_font_size_override(name, v) { this._add_override('font_sizes', name, Math.trunc(v)); }
  add_theme_color_override(name, v) { this._add_override('colors', name, v instanceof Color ? v.copy() : new Color(v)); }
  add_theme_constant_override(name, v) { this._add_override('consts', name, Math.trunc(v)); }
  add_theme_stylebox_override(name, v) { if (v == null) this._remove_override('styles', name); else this._add_override('styles', name, v); }
  add_theme_icon_override(name, v) { if (v == null) this._remove_override('icons', name); else this._add_override('icons', name, v); }
  remove_theme_font_override(name) { this._remove_override('fonts', name); }
  remove_theme_font_size_override(name) { this._remove_override('font_sizes', name); }
  remove_theme_color_override(name) { this._remove_override('colors', name); }
  remove_theme_constant_override(name) { this._remove_override('consts', name); }
  remove_theme_stylebox_override(name) { this._remove_override('styles', name); }
  remove_theme_icon_override(name) { this._remove_override('icons', name); }
  has_theme_font_override(name) { const m = this._ovmap('fonts'); return !!m && m.has(name); }
  has_theme_font_size_override(name) { const m = this._ovmap('font_sizes'); return !!m && m.has(name); }
  has_theme_color_override(name) { const m = this._ovmap('colors'); return !!m && m.has(name); }
  has_theme_constant_override(name) { const m = this._ovmap('consts'); return !!m && m.has(name); }
  has_theme_stylebox_override(name) { const m = this._ovmap('styles'); return !!m && m.has(name); }
  has_theme_icon_override(name) { const m = this._ovmap('icons'); return !!m && m.has(name); }
  get_theme_font(name, type = '') { return this._theme_lookup('fonts', name, type); }
  get_theme_font_size(name, type = '') { return this._theme_lookup('font_sizes', name, type); }
  get_theme_color(name, type = '') { const c = this._theme_lookup('colors', name, type); return c instanceof Color ? c.copy() : new Color(0, 0, 0, 1); }
  get_theme_constant(name, type = '') { return this._theme_lookup('consts', name, type); }
  get_theme_stylebox(name, type = '') { return this._theme_lookup('styles', name, type); }
  get_theme_icon(name, type = '') { return this._theme_lookup('icons', name, type); }
  has_theme_font(name, type = '') { return this._theme_has('fonts', name, type); }
  has_theme_font_size(name, type = '') { return this._theme_has('font_sizes', name, type); }
  has_theme_color(name, type = '') { return this._theme_has('colors', name, type); }
  has_theme_constant(name, type = '') { return this._theme_has('consts', name, type); }
  has_theme_stylebox(name, type = '') { return this._theme_has('styles', name, type); }
  has_theme_icon(name, type = '') { return this._theme_has('icons', name, type); }
  get_theme_default_font() { return DefaultTheme.font; }
  get_theme_default_font_size() { return DefaultTheme.font_size; }
  get_theme_default_base_scale() { return 1; }
  begin_bulk_theme_override() {}
  end_bulk_theme_override() {}
  /** Godot's atr(): tr() when auto-translate applies. */
  atr(text) { return this.can_auto_translate() ? this.tr(text) : text; }
}

/** gui/common/snap_controls_to_pixels (Godot default true). */
Control.snap_controls_to_pixels = true;

export { KIND as THEME_KINDS, type_chain };
