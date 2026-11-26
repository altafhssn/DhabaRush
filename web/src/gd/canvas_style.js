// StyleBox resources and the default theme values (Godot 4.7 "classic"
// default theme with the project's custom font, as dumped from Godot with
// this project's settings: tests/ref/ui_ref.gd).
//
// StyleBoxFlat.draw() computes Godot's geometry (adapted borders / corners,
// corner_detail polygons, skew) at record time, so a box restyled right after
// drawing (the game re-colours cached boxes between draw calls) keeps the
// look it had when it was drawn, as in Godot.
import { Resource } from './object.js';
import { Vector2, Rect2 } from './math.js';
import { Color } from './color.js';
import { OP_STYLE, OP_TEXTURE, OP_LINE } from './canvas_item.js';
import { Font, FontFile } from './text.js';

export const SIDE_LEFT = 0, SIDE_TOP = 1, SIDE_RIGHT = 2, SIDE_BOTTOM = 3;
export const CORNER_TOP_LEFT = 0, CORNER_TOP_RIGHT = 1, CORNER_BOTTOM_RIGHT = 2, CORNER_BOTTOM_LEFT = 3;

const ccopy = (c) => c instanceof Color ? new Color(c.r, c.g, c.b, c.a) : new Color(c);

// ------------------------------------------------------------------ StyleBox
export class StyleBox extends Resource {
  constructor() {
    super();
    this.add_signals('changed');
    this._cm = [-1, -1, -1, -1];
  }
  emit_changed() { this.changed.emit(); }
  _changed() { if (this.changed._conns.length) this.changed.emit(); }
  get content_margin_left() { return this._cm[0]; }
  set content_margin_left(v) { this._cm[0] = +v; this._changed(); }
  get content_margin_top() { return this._cm[1]; }
  set content_margin_top(v) { this._cm[1] = +v; this._changed(); }
  get content_margin_right() { return this._cm[2]; }
  set content_margin_right(v) { this._cm[2] = +v; this._changed(); }
  get content_margin_bottom() { return this._cm[3]; }
  set content_margin_bottom(v) { this._cm[3] = +v; this._changed(); }
  set_content_margin(side, v) { this._cm[side] = +v; this._changed(); }
  set_content_margin_all(v) { this._cm = [+v, +v, +v, +v]; this._changed(); }
  get_content_margin(side) { return this._cm[side]; }
  /** Style margin of a side (borders for StyleBoxFlat, texture margins for StyleBoxTexture). */
  _style_margin(_side) { return 0; }
  get_margin(side) { return this._cm[side] < 0 ? this._style_margin(side) : this._cm[side]; }
  get_minimum_size() {
    return new Vector2(this.get_margin(0) + this.get_margin(2), this.get_margin(1) + this.get_margin(3));
  }
  get_offset() { return new Vector2(this.get_margin(0), this.get_margin(1)); }
  get_draw_rect(rect) { return new Rect2(rect); }
  draw(_canvas_item, _rect) {}
  test_mask(_point, _rect) { return true; }
  duplicate(deep = false) {
    const d = super.duplicate(deep);
    d.changed = new (this.changed.constructor)(d, 'changed');
    return d;
  }
}

export class StyleBoxEmpty extends StyleBox {}

// ------------------------------------------------------------------ StyleBoxFlat
function adapt_values(a, b, out, vals, width, max_a, max_b) {
  if (vals[a] + vals[b] > width) {
    const factor = width / (vals[a] + vals[b]);
    let nv = vals[a] * factor;
    if (nv < out[a]) out[a] = nv;
    nv = vals[b] * factor;
    if (nv < out[b]) out[b] = nv;
  } else {
    out[a] = Math.min(vals[a], out[a]);
    out[b] = Math.min(vals[b], out[b]);
  }
  out[a] = Math.min(max_a, out[a]);
  out[b] = Math.min(max_b, out[b]);
}
function inner_radius(style, inner, radius) {
  const bl = inner.x - style.x, bt = inner.y - style.y;
  const br = style.w - inner.w - bl, bb = style.h - inner.h - bt;
  return [Math.max(radius[0] - Math.min(bt, bl), 0), Math.max(radius[1] - Math.min(bt, br), 0),
    Math.max(radius[2] - Math.min(bb, br), 0), Math.max(radius[3] - Math.min(bb, bl), 0)];
}
/** Godot's corner polygon of a rounded rect: corner_detail + 1 points per corner, TL TR BR BL. */
export function rounded_points(r, rad, detail, skew) {
  const d = (rad[0] === 0 && rad[1] === 0 && rad[2] === 0 && rad[3] === 0) ? 1 : Math.max(1, detail);
  const centers = [[r.x + rad[0], r.y + rad[0]], [r.x + r.w - rad[1], r.y + rad[1]],
    [r.x + r.w - rad[2], r.y + r.h - rad[2]], [r.x + rad[3], r.y + r.h - rad[3]]];
  const cx = r.x + r.w * 0.5, cy = r.y + r.h * 0.5;
  const out = [];
  for (let ci = 0; ci < 4; ci++) {
    const rr = rad[ci];
    for (let k = 0; k <= d; k++) {
      const a = (ci + k / d) * (Math.PI / 2) + Math.PI;
      let x = rr * Math.cos(a) + centers[ci][0];
      let y = rr * Math.sin(a) + centers[ci][1];
      if (skew) { const xs = -skew[0] * (y - cy), ys = -skew[1] * (x - cx); x += xs; y += ys; }
      out.push(x, y);
    }
  }
  return out;
}
const R = (x, y, w, h) => ({ x, y, w, h });

export class StyleBoxFlat extends StyleBox {
  constructor() {
    super();
    this._bg = new Color(0.6, 0.6, 0.6, 1);
    this._border_color = new Color(0.8, 0.8, 0.8, 1);
    this._bw = [0, 0, 0, 0];
    this._radius = [0, 0, 0, 0];
    this._expand = [0, 0, 0, 0];
    this._shadow_color = new Color(0, 0, 0, 0.6);
    this._shadow_size = 0;
    this._shadow_offset = new Vector2(0, 0);
    this._detail = 8;
    this._aa = true;
    this._aa_size = 1;
    this._draw_center = true;
    this._blend = false;
    this._skew = new Vector2(0, 0);
  }
  get bg_color() { return this._bg.copy(); }
  set bg_color(c) { this._bg = ccopy(c); this._changed(); }
  get border_color() { return this._border_color.copy(); }
  set border_color(c) { this._border_color = ccopy(c); this._changed(); }
  get border_width_left() { return this._bw[0]; }
  set border_width_left(v) { this._bw[0] = Math.trunc(v); this._changed(); }
  get border_width_top() { return this._bw[1]; }
  set border_width_top(v) { this._bw[1] = Math.trunc(v); this._changed(); }
  get border_width_right() { return this._bw[2]; }
  set border_width_right(v) { this._bw[2] = Math.trunc(v); this._changed(); }
  get border_width_bottom() { return this._bw[3]; }
  set border_width_bottom(v) { this._bw[3] = Math.trunc(v); this._changed(); }
  set_border_width_all(v) { v = Math.trunc(v); this._bw = [v, v, v, v]; this._changed(); }
  get_border_width_min() { return Math.min(...this._bw); }
  set_border_width(side, v) { this._bw[side] = Math.trunc(v); this._changed(); }
  get_border_width(side) { return this._bw[side]; }
  get border_blend() { return this._blend; }
  set border_blend(v) { this._blend = !!v; this._changed(); }
  get corner_radius_top_left() { return this._radius[0]; }
  set corner_radius_top_left(v) { this._radius[0] = Math.trunc(v); this._changed(); }
  get corner_radius_top_right() { return this._radius[1]; }
  set corner_radius_top_right(v) { this._radius[1] = Math.trunc(v); this._changed(); }
  get corner_radius_bottom_right() { return this._radius[2]; }
  set corner_radius_bottom_right(v) { this._radius[2] = Math.trunc(v); this._changed(); }
  get corner_radius_bottom_left() { return this._radius[3]; }
  set corner_radius_bottom_left(v) { this._radius[3] = Math.trunc(v); this._changed(); }
  set_corner_radius_all(v) { v = Math.trunc(v); this._radius = [v, v, v, v]; this._changed(); }
  set_corner_radius(corner, v) { this._radius[corner] = Math.trunc(v); this._changed(); }
  get_corner_radius(corner) { return this._radius[corner]; }
  get corner_detail() { return this._detail; }
  set corner_detail(v) { this._detail = Math.max(1, Math.min(20, Math.trunc(v))); this._changed(); }
  get expand_margin_left() { return this._expand[0]; }
  set expand_margin_left(v) { this._expand[0] = +v; this._changed(); }
  get expand_margin_top() { return this._expand[1]; }
  set expand_margin_top(v) { this._expand[1] = +v; this._changed(); }
  get expand_margin_right() { return this._expand[2]; }
  set expand_margin_right(v) { this._expand[2] = +v; this._changed(); }
  get expand_margin_bottom() { return this._expand[3]; }
  set expand_margin_bottom(v) { this._expand[3] = +v; this._changed(); }
  set_expand_margin_all(v) { this._expand = [+v, +v, +v, +v]; this._changed(); }
  set_expand_margin(side, v) { this._expand[side] = +v; this._changed(); }
  get_expand_margin(side) { return this._expand[side]; }
  get shadow_color() { return this._shadow_color.copy(); }
  set shadow_color(c) { this._shadow_color = ccopy(c); this._changed(); }
  get shadow_size() { return this._shadow_size; }
  set shadow_size(v) { this._shadow_size = Math.trunc(v); this._changed(); }
  get shadow_offset() { return this._shadow_offset.copy(); }
  set shadow_offset(v) { this._shadow_offset = new Vector2(v.x, v.y); this._changed(); }
  get anti_aliasing() { return this._aa; }
  set anti_aliasing(v) { this._aa = !!v; this._changed(); }
  get anti_aliasing_size() { return this._aa_size; }
  set anti_aliasing_size(v) { this._aa_size = +v; this._changed(); }
  get draw_center() { return this._draw_center; }
  set draw_center(v) { this._draw_center = !!v; this._changed(); }
  get skew() { return this._skew.copy(); }
  set skew(v) { this._skew = new Vector2(v.x, v.y); this._changed(); }
  _style_margin(side) { return this._bw[side]; }
  get_draw_rect(rect) {
    const e = this._expand;
    const r = rect.grow_individual(e[0], e[1], e[2], e[3]);
    if (this._shadow_size > 0) {
      const sr = r.grow(this._shadow_size);
      sr.position = sr.position.add(this._shadow_offset);
      return r.merge(sr);
    }
    return r;
  }
  draw(ci, rect) {
    const cmd = this._shapes(rect);
    if (cmd) ci._rec(cmd);
  }
  /** The draw command for `rect` (geometry as StyleBoxFlat::draw builds it). */
  _shapes(rect) {
    const bw = this._bw;
    const has_border = bw[0] > 0 || bw[1] > 0 || bw[2] > 0 || bw[3] > 0;
    const has_shadow = this._shadow_size > 0 && this._shadow_color.a > 0;
    if (!has_border && !this._draw_center && !has_shadow) return null;
    const e = this._expand;
    const st = R(rect.position.x - e[0], rect.position.y - e[1], rect.size.x + e[0] + e[2], rect.size.y + e[1] + e[3]);
    if (Math.abs(st.w) < 1e-5 || Math.abs(st.h) < 1e-5) return null;
    if (st.w < 0) { st.x += st.w; st.w = -st.w; }
    if (st.h < 0) { st.y += st.h; st.h = -st.h; }
    const width = Math.max(st.w, 0), height = Math.max(st.h, 0);
    const ab = [1e6, 1e6, 1e6, 1e6];
    adapt_values(SIDE_TOP, SIDE_BOTTOM, ab, bw, height, height, height);
    adapt_values(SIDE_LEFT, SIDE_RIGHT, ab, bw, width, width, width);
    const ac = [1e6, 1e6, 1e6, 1e6];
    const rad = this._radius;
    adapt_values(CORNER_TOP_RIGHT, CORNER_BOTTOM_RIGHT, ac, rad, height, height - ab[SIDE_BOTTOM], height - ab[SIDE_TOP]);
    adapt_values(CORNER_TOP_LEFT, CORNER_BOTTOM_LEFT, ac, rad, height, height - ab[SIDE_BOTTOM], height - ab[SIDE_TOP]);
    adapt_values(CORNER_TOP_LEFT, CORNER_TOP_RIGHT, ac, rad, width, width - ab[SIDE_RIGHT], width - ab[SIDE_LEFT]);
    adapt_values(CORNER_BOTTOM_LEFT, CORNER_BOTTOM_RIGHT, ac, rad, width, width - ab[SIDE_RIGHT], width - ab[SIDE_LEFT]);
    for (let i = 0; i < 4; i++) ac[i] = Math.max(0, ac[i]);
    const infill = R(st.x + ab[0], st.y + ab[1], st.w - ab[0] - ab[2], st.h - ab[1] - ab[3]);
    const skew = (this._skew.x !== 0 || this._skew.y !== 0) ? [this._skew.x, this._skew.y] : null;
    const detail = this._detail;
    const cmd = { op: OP_STYLE, outer: rounded_points(st, ac, detail, skew), inner: null, bg: null, bc: null, shadow: null };
    if (has_border) {
      cmd.inner = rounded_points(infill, inner_radius(st, infill, ac), detail, skew);
      cmd.bc = this._border_color.copy();
    }
    if (this._draw_center) {
      cmd.bg = this._bg.copy();
      if (!cmd.inner) cmd.inner = has_border ? rounded_points(infill, inner_radius(st, infill, ac), detail, skew) : cmd.outer;
    }
    if (has_shadow) {
      // Godot fades the shadow linearly from the box edge to shadow_size out;
      // a Canvas2D shadow blur of size/2 around the box grown by size/2 matches it.
      const s = this._shadow_size;
      const g = s * 0.5;
      const sr = R(st.x - g + this._shadow_offset.x, st.y - g + this._shadow_offset.y, st.w + s, st.h + s);
      cmd.shadow = { pts: rounded_points(sr, ac.map(v => v + g), detail, skew), blur: g, c: this._shadow_color.copy() };
    }
    return cmd;
  }
}

// ------------------------------------------------------------------ StyleBoxTexture
export class StyleBoxTexture extends StyleBox {
  static AXIS_STRETCH_MODE_STRETCH = 0; static AXIS_STRETCH_MODE_TILE = 1; static AXIS_STRETCH_MODE_TILE_FIT = 2;
  constructor() {
    super();
    this.texture = null;
    this._tm = [0, 0, 0, 0];
    this._expand = [0, 0, 0, 0];
    this.axis_stretch_horizontal = 0;
    this.axis_stretch_vertical = 0;
    this.region_rect = new Rect2();
    this.modulate_color = new Color(1, 1, 1, 1);
    this.draw_center = true;
  }
  get texture_margin_left() { return this._tm[0]; }
  set texture_margin_left(v) { this._tm[0] = +v; this._changed(); }
  get texture_margin_top() { return this._tm[1]; }
  set texture_margin_top(v) { this._tm[1] = +v; this._changed(); }
  get texture_margin_right() { return this._tm[2]; }
  set texture_margin_right(v) { this._tm[2] = +v; this._changed(); }
  get texture_margin_bottom() { return this._tm[3]; }
  set texture_margin_bottom(v) { this._tm[3] = +v; this._changed(); }
  set_texture_margin(side, v) { this._tm[side] = +v; this._changed(); }
  set_texture_margin_all(v) { this._tm = [+v, +v, +v, +v]; this._changed(); }
  get_texture_margin(side) { return this._tm[side]; }
  get expand_margin_left() { return this._expand[0]; }
  set expand_margin_left(v) { this._expand[0] = +v; }
  get expand_margin_top() { return this._expand[1]; }
  set expand_margin_top(v) { this._expand[1] = +v; }
  get expand_margin_right() { return this._expand[2]; }
  set expand_margin_right(v) { this._expand[2] = +v; }
  get expand_margin_bottom() { return this._expand[3]; }
  set expand_margin_bottom(v) { this._expand[3] = +v; }
  set_expand_margin_all(v) { this._expand = [+v, +v, +v, +v]; }
  _style_margin(side) { return this._tm[side]; }
  draw(ci, rect) {
    if (!this.texture) return;
    const e = this._expand;
    const r = rect.grow_individual(e[0], e[1], e[2], e[3]);
    const ts = this.texture.get_size();
    const src = this.region_rect.has_area() ? this.region_rect : new Rect2(0, 0, ts.x, ts.y);
    ci._rec({ op: OP_TEXTURE, tex: this.texture, nine: this._tm.slice(), center: this.draw_center,
      d: [r.position.x, r.position.y, r.size.x, r.size.y], s: [src.position.x, src.position.y, src.size.x, src.size.y],
      c: this.modulate_color.copy(), tile: false, tr: false });
  }
}

export class StyleBoxLine extends StyleBox {
  constructor() {
    super();
    this.color = new Color(0, 0, 0, 1);
    this.grow_begin = 1;
    this.grow_end = 1;
    this.thickness = 1;
    this.vertical = false;
  }
  draw(ci, rect) {
    const r = rect;
    let a, b;
    if (this.vertical) {
      const x = r.position.x + r.size.x * 0.5;
      a = [x, r.position.y - this.grow_begin]; b = [x, r.position.y + r.size.y + this.grow_end];
    } else {
      const y = r.position.y + r.size.y * 0.5;
      a = [r.position.x - this.grow_begin, y]; b = [r.position.x + r.size.x + this.grow_end, y];
    }
    ci._rec({ op: OP_LINE, p: [a[0], a[1], b[0], b[1]], c: ccopy(this.color), w: this.thickness, aa: false });
  }
}

// ------------------------------------------------------------------ default theme
function flat(bg, margins, opts = {}) {
  const s = new StyleBoxFlat();
  s._bg = bg;
  s._radius = [3, 3, 3, 3];
  s._detail = 5;
  s._cm = margins.slice();
  if (opts.border) { s._bw = [opts.border, opts.border, opts.border, opts.border]; }
  if (opts.bc) s._border_color = opts.bc;
  if (opts.center === false) s._draw_center = false;
  if (opts.expand) s._expand = [opts.expand, opts.expand, opts.expand, opts.expand];
  if (opts.radius !== undefined) s._radius = [opts.radius, opts.radius, opts.radius, opts.radius];
  if (opts.detail) s._detail = opts.detail;
  return s;
}
function empty(margins = [-1, -1, -1, -1]) { const s = new StyleBoxEmpty(); s._cm = margins.slice(); return s; }
const C = (r, g, b, a = 1) => new Color(r, g, b, a);

/** Values per theme type, looked up along a control's type chain (UiButton -> Button -> BaseButton -> Control). */
export const DefaultTheme = {
  font: null,          // the project font (Font.default_font), set by the platform loader
  font_size: 16,
  types: null,
};
/** Fallback files of ui/main_font.tres, in order. */
export const MAIN_FONT_FALLBACKS = ['NotoSans.ttf', 'NotoSansDevanagari.ttf', 'NotoSansSymbols2.ttf', 'NotoSansSymbols.ttf'];
/** Called with the font on every set_default_font (canvas_wire.js: Label3D.default_font). */
export const default_font_listeners = new Set();
/** The platform layer calls this once main_font.tres is loaded (ThemeDB.fallback_font).
 *  Fallback fonts the web build does not ship arrive as nulls: they are replaced
 *  by metric-only faces, because Godot's line heights take the max over them. */
export function set_default_font(font) {
  if (font && Array.isArray(font._fallbacks) && String(font.resource_path || '').endsWith('ui/main_font.tres')) {
    // The web build omits these files (the packer keeps only Baloo2.ttf); the
    // platform loader then leaves them out or null. Put metric-only stand-ins back.
    const have = font._fallbacks.filter(Boolean);
    const out = MAIN_FONT_FALLBACKS.map((name) =>
      have.find(f => String(f.resource_path || '').endsWith('/' + name)) || FontFile.from_known(name));
    for (const f of have) if (!out.includes(f)) out.push(f);
    font.fallbacks = out.filter(Boolean);
  }
  DefaultTheme.font = font;
  Font.default_font = font;
  for (const fn of default_font_listeners) { try { fn(font); } catch (e) { console.error(e); } }
}

function build_theme() {
  const focus = flat(C(1, 1, 1, 0.75), [4, 4, 4, 4], { border: 2, bc: C(0.8, 0.8, 0.8, 1), center: false, expand: 2 });
  const btn_colors = {
    font_color: C(0.875, 0.875, 0.875, 1), font_pressed_color: C(1, 1, 1, 1), font_hover_color: C(0.95, 0.95, 0.95, 1),
    font_focus_color: C(0.95, 0.95, 0.95, 1), font_hover_pressed_color: C(1, 1, 1, 1),
    font_disabled_color: C(0.875, 0.875, 0.875, 0.5), font_outline_color: C(0, 0, 0, 1),
    icon_normal_color: C(1, 1, 1, 1), icon_pressed_color: C(1, 1, 1, 1), icon_hover_color: C(1, 1, 1, 1),
    icon_hover_pressed_color: C(1, 1, 1, 1), icon_focus_color: C(1, 1, 1, 1), icon_disabled_color: C(1, 1, 1, 0.4),
  };
  return {
    Control: {},
    Label: {
      styles: { normal: empty(), focus },
      consts: { shadow_offset_x: 1, shadow_offset_y: 1, outline_size: 0, shadow_outline_size: 1, line_spacing: 3, paragraph_spacing: 0 },
      colors: { font_color: C(1, 1, 1, 1), font_shadow_color: C(0, 0, 0, 0), font_outline_color: C(0, 0, 0, 1) },
      font_sizes: { font_size: 16 },
    },
    Button: {
      styles: {
        normal: flat(C(0.1, 0.1, 0.1, 0.6), [4, 4, 4, 4]),
        hover: flat(C(0.225, 0.225, 0.225, 0.6), [4, 4, 4, 4]),
        pressed: flat(C(0, 0, 0, 0.6), [4, 4, 4, 4]),
        disabled: flat(C(0.1, 0.1, 0.1, 0.3), [4, 4, 4, 4]),
        focus,
      },
      consts: { outline_size: 0, h_separation: 4, icon_max_width: 0, align_to_largest_stylebox: 0 },
      colors: btn_colors,
      font_sizes: { font_size: 16 },
    },
    LinkButton: {
      styles: { focus },
      consts: { outline_size: 0, underline_spacing: 2 },
      colors: { font_color: btn_colors.font_color, font_pressed_color: btn_colors.font_pressed_color,
        font_hover_color: btn_colors.font_hover_color, font_focus_color: btn_colors.font_focus_color,
        font_hover_pressed_color: btn_colors.font_hover_pressed_color, font_disabled_color: btn_colors.font_disabled_color,
        font_outline_color: btn_colors.font_outline_color },
      font_sizes: { font_size: 16 },
    },
    Panel: { styles: { panel: flat(C(0.1, 0.1, 0.1, 0.6), [0, 0, 0, 0]) } },
    PanelContainer: { styles: { panel: flat(C(0.1, 0.1, 0.1, 0.6), [0, 0, 0, 0]) } },
    RichTextLabel: {
      styles: { normal: empty([0, 0, 0, 0]), focus },
      consts: { shadow_offset_x: 1, shadow_offset_y: 1, shadow_outline_size: 1, line_separation: 0, paragraph_separation: 0,
        outline_size: 0, table_h_separation: 3, table_v_separation: 3, text_highlight_h_padding: 3, text_highlight_v_padding: 3,
        underline_alpha: 50, strikethrough_alpha: 50 },
      colors: { default_color: C(1, 1, 1, 1), font_shadow_color: C(0, 0, 0, 0), font_outline_color: C(0, 0, 0, 1),
        font_selected_color: C(0, 0, 0, 0), selection_color: C(0.1, 0.1, 1, 0.8) },
      font_sizes: { normal_font_size: 16, bold_font_size: 16, italics_font_size: 16, bold_italics_font_size: 16, mono_font_size: 16 },
    },
    ScrollContainer: { styles: { panel: empty(), focus } },
    BoxContainer: { consts: { separation: 4 } },
    HBoxContainer: { consts: { separation: 4 } },
    VBoxContainer: { consts: { separation: 4 } },
    MarginContainer: { consts: { margin_left: 0, margin_top: 0, margin_right: 0, margin_bottom: 0 } },
    GridContainer: { consts: { h_separation: 4, v_separation: 4 } },
    VScrollBar: {
      styles: {
        scroll: flat(C(0.1, 0.1, 0.1, 0.6), [4, 0, 4, 0], { radius: 10, detail: 6 }),
        grabber: flat(C(1, 1, 1, 0.4), [4, 4, 4, 4], { radius: 10, detail: 6 }),
        grabber_highlight: flat(C(1, 1, 1, 0.75), [4, 4, 4, 4], { radius: 10, detail: 6 }),
        grabber_pressed: flat(C(0.75, 0.75, 0.75, 0.75), [4, 4, 4, 4], { radius: 10, detail: 6 }),
      },
    },
    HScrollBar: {
      styles: {
        scroll: flat(C(0.1, 0.1, 0.1, 0.6), [0, 4, 0, 4], { radius: 10, detail: 6 }),
        grabber: flat(C(1, 1, 1, 0.4), [4, 4, 4, 4], { radius: 10, detail: 6 }),
        grabber_highlight: flat(C(1, 1, 1, 0.75), [4, 4, 4, 4], { radius: 10, detail: 6 }),
        grabber_pressed: flat(C(0.75, 0.75, 0.75, 0.75), [4, 4, 4, 4], { radius: 10, detail: 6 }),
      },
    },
  };
}
DefaultTheme.types = build_theme();

const FALLBACK_STYLE = new StyleBoxEmpty();
/** Looks `name` up in the default theme along `chain` (type names, most derived first). */
export function theme_default(kind, name, chain) {
  const T = DefaultTheme.types;
  for (const t of chain) {
    const e = T[t];
    if (!e) continue;
    const bag = e[kind];
    if (bag && Object.prototype.hasOwnProperty.call(bag, name)) return bag[name];
  }
  switch (kind) {
    case 'fonts': return DefaultTheme.font || Font.default_font;
    case 'font_sizes': return DefaultTheme.font_size;
    case 'colors': return new Color(0, 0, 0, 1);
    case 'consts': return 0;
    case 'styles': return FALLBACK_STYLE;
    default: return null;
  }
}
export function theme_has_default(kind, name, chain) {
  const T = DefaultTheme.types;
  for (const t of chain) {
    const bag = T[t] && T[t][kind];
    if (bag && Object.prototype.hasOwnProperty.call(bag, name)) return true;
  }
  return kind === 'fonts' && name === 'font';
}
