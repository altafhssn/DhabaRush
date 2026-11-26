// Fonts, text measurement, shaping, line breaking and the TextLine /
// TextParagraph resources, matched to Godot 4.7's TextServerAdvanced as the
// game uses it (checked against tests/ref/ui_ref.json):
//
//  * Vertical metrics come from the font file (hhea ascender / descender),
//    scaled and rounded UP per font as FreeType does: ascent(size) =
//    ceil(asc * size / upem). Font.get_ascent / get_descent / get_height take
//    the max over the font AND its fallbacks (get_height = max of asc+desc);
//    a shaped line only uses the fonts its characters actually need.
//  * Widths come from Canvas2D measureText (HarfBuzz in the browser, the same
//    shaper Godot uses). Godot's subpixel positioning is AUTO: up to 20 px
//    glyph positions are fractional and a shaped size is ceil(width); above
//    20 px every glyph lands on round(cumulative advance), so the width is
//    round(width). Both are reproduced exactly from the exact width.
//  * Line breaking follows TextServer::shaped_text_get_line_breaks (greedy,
//    break after spaces, ADAPTIVE breaks inside the first word of a line).
//
// The 2D renderer (canvas.js) replays the text commands recorded here
// (OP_TEXT); Label3D (3D layer) uses font._css(size) + get_string_size.
import { Resource } from './object.js';
import { Vector2, Rect2 } from './math.js';
import { Color } from './color.js';

// ------------------------------------------------------------------ constants
export const HORIZONTAL_ALIGNMENT_LEFT = 0, HORIZONTAL_ALIGNMENT_CENTER = 1, HORIZONTAL_ALIGNMENT_RIGHT = 2,
  HORIZONTAL_ALIGNMENT_FILL = 3;
export const VERTICAL_ALIGNMENT_TOP = 0, VERTICAL_ALIGNMENT_CENTER = 1, VERTICAL_ALIGNMENT_BOTTOM = 2,
  VERTICAL_ALIGNMENT_FILL = 3;
export const INLINE_ALIGNMENT_TOP_TO = 0, INLINE_ALIGNMENT_CENTER_TO = 1, INLINE_ALIGNMENT_BASELINE_TO = 3,
  INLINE_ALIGNMENT_BOTTOM_TO = 2, INLINE_ALIGNMENT_CENTER = 5;

export class TextServer {
  static AUTOWRAP_OFF = 0; static AUTOWRAP_ARBITRARY = 1; static AUTOWRAP_WORD = 2; static AUTOWRAP_WORD_SMART = 3;
  static OVERRUN_NO_TRIMMING = 0; static OVERRUN_TRIM_CHAR = 1; static OVERRUN_TRIM_WORD = 2;
  static OVERRUN_TRIM_ELLIPSIS = 3; static OVERRUN_TRIM_WORD_ELLIPSIS = 4; static OVERRUN_TRIM_ELLIPSIS_FORCE = 5;
  static OVERRUN_TRIM_WORD_ELLIPSIS_FORCE = 6;
  static BREAK_NONE = 0; static BREAK_MANDATORY = 1; static BREAK_WORD_BOUND = 2; static BREAK_GRAPHEME_BOUND = 4;
  static BREAK_ADAPTIVE = 8; static BREAK_TRIM_EDGE_SPACES = 16; static BREAK_TRIM_INDENT = 32;
  static BREAK_TRIM_START_EDGE_SPACES = 64; static BREAK_TRIM_END_EDGE_SPACES = 128;
  static VC_CHARS_BEFORE_SHAPING = 0; static VC_CHARS_AFTER_SHAPING = 1; static VC_GLYPHS_AUTO = 2;
  static VC_GLYPHS_LTR = 3; static VC_GLYPHS_RTL = 4;
  static JUSTIFICATION_NONE = 0; static JUSTIFICATION_KASHIDA = 1; static JUSTIFICATION_WORD_BOUND = 2;
  static JUSTIFICATION_TRIM_EDGE_SPACES = 4; static JUSTIFICATION_AFTER_LAST_TAB = 8;
  static JUSTIFICATION_CONSTRAIN_ELLIPSIS = 16; static JUSTIFICATION_SKIP_LAST_LINE = 32;
  static DIRECTION_AUTO = 0; static DIRECTION_LTR = 1; static DIRECTION_RTL = 2; static DIRECTION_INHERITED = 3;
  static ORIENTATION_HORIZONTAL = 0; static ORIENTATION_VERTICAL = 1;
  static SPACING_GLYPH = 0; static SPACING_SPACE = 1; static SPACING_TOP = 2; static SPACING_BOTTOM = 3;
  static HINTING_NONE = 0; static HINTING_LIGHT = 1; static HINTING_NORMAL = 2;
  static SUBPIXEL_POSITIONING_DISABLED = 0; static SUBPIXEL_POSITIONING_AUTO = 1;
  static SUBPIXEL_POSITIONING_ONE_HALF = 2; static SUBPIXEL_POSITIONING_ONE_QUARTER = 3;
  static FONT_ANTIALIASING_NONE = 0; static FONT_ANTIALIASING_GRAY = 1; static FONT_ANTIALIASING_LCD = 2;
  static STRUCTURED_TEXT_DEFAULT = 0;
}
const TS = TextServer;
const SUBPIXEL_MAX_SIZE = 20;   // AUTO: fractional glyph positions up to 20 px
const WGHT_TAG = 2003265652;    // 'wght'

/** Draw command id the renderer replays (see canvas_render.js). */
export const OP_TEXT = 20;

/** Bumped whenever a font face finishes loading: cached widths are stale. */
export const text_state = { version: 0, listeners: new Set() };
function _bump_version() {
  text_state.version++;
  _wcache.clear();
  _shape_cache.clear();
  for (const f of text_state.listeners) { try { f(); } catch (e) { console.error(e); } }
}

// ------------------------------------------------------------------ TTF header parsing
/** Reads what layout needs from a TrueType / OpenType file: units per em,
 *  hhea ascender / descender, the cmap (code point coverage) and the wght
 *  axis of a variable font. */
export function parse_font_info(buffer) {
  const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const info = { upem: 1000, asc: 800, desc: 200, gap: 0, cmap: null, wght: null, weight: 400, italic: false };
  if (u8.length < 12) return info;
  const n = dv.getUint16(4);
  const tables = {};
  for (let i = 0; i < n; i++) {
    const o = 12 + 16 * i;
    const tag = String.fromCharCode(u8[o], u8[o + 1], u8[o + 2], u8[o + 3]);
    tables[tag] = dv.getUint32(o + 8);
  }
  if (tables.head !== undefined) info.upem = dv.getUint16(tables.head + 18) || 1000;
  if (tables.hhea !== undefined) {
    info.asc = dv.getInt16(tables.hhea + 4);
    info.desc = -dv.getInt16(tables.hhea + 6);
    info.gap = dv.getInt16(tables.hhea + 8);
  }
  if (tables['OS/2'] !== undefined) {
    const o = tables['OS/2'];
    info.weight = dv.getUint16(o + 4);
    info.italic = (dv.getUint16(o + 62) & 1) !== 0;
    if (info.asc === 0 && info.desc === 0) {
      info.asc = dv.getInt16(o + 68);
      info.desc = -dv.getInt16(o + 70);
    }
  }
  if (tables.fvar !== undefined) {
    const o = tables.fvar;
    const axes_off = dv.getUint16(o + 4), axis_count = dv.getUint16(o + 8), axis_size = dv.getUint16(o + 10);
    for (let i = 0; i < axis_count; i++) {
      const a = o + axes_off + i * axis_size;
      if (dv.getUint32(a) === WGHT_TAG) {
        info.wght = { min: dv.getInt32(a + 4) / 65536, def: dv.getInt32(a + 8) / 65536, max: dv.getInt32(a + 12) / 65536 };
        info.weight = info.wght.def;
      }
    }
  }
  if (tables.cmap !== undefined) {
    try { info.cmap = parse_cmap(dv, tables.cmap); } catch (e) { info.cmap = null; }
  }
  return info;
}

function parse_cmap(dv, base) {
  const n = dv.getUint16(base + 2);
  let best = -1, best_fmt = 0;
  for (let i = 0; i < n; i++) {
    const r = base + 4 + i * 8;
    const pid = dv.getUint16(r), eid = dv.getUint16(r + 2), off = dv.getUint32(r + 4);
    const fmt = dv.getUint16(base + off);
    const unicode = pid === 0 || (pid === 3 && (eid === 1 || eid === 10));
    if (!unicode) continue;
    if (fmt === 12 && best_fmt !== 12) { best = base + off; best_fmt = 12; }
    else if (fmt === 4 && best_fmt === 0) { best = base + off; best_fmt = 4; }
  }
  const set = new Set();
  if (best < 0) return set;
  if (best_fmt === 12) {
    const groups = dv.getUint32(best + 12);
    for (let g = 0; g < groups; g++) {
      const o = best + 16 + g * 12;
      const s = dv.getUint32(o), e = dv.getUint32(o + 4), gid = dv.getUint32(o + 8);
      for (let c = s; c <= e && c - s < 70000; c++) if (gid + (c - s) !== 0) set.add(c);
    }
    return set;
  }
  const segx2 = dv.getUint16(best + 6);
  const ends = best + 14, starts = ends + segx2 + 2, deltas = starts + segx2, ranges = deltas + segx2;
  for (let i = 0; i < segx2 / 2; i++) {
    const e = dv.getUint16(ends + i * 2), s = dv.getUint16(starts + i * 2);
    const delta = dv.getInt16(deltas + i * 2), ro = dv.getUint16(ranges + i * 2);
    for (let c = s; c <= e && c !== 0xFFFF; c++) {
      let gid;
      if (ro === 0) gid = (c + delta) & 0xFFFF;
      else {
        const p = ranges + i * 2 + ro + (c - s) * 2;
        gid = dv.getUint16(p);
        if (gid !== 0) gid = (gid + delta) & 0xFFFF;
      }
      if (gid !== 0) set.add(c);
    }
  }
  return set;
}

// ------------------------------------------------------------------ measurement
let _mctx = null;
let _measurer = null;
const _wcache = new Map();
const WCACHE_MAX = 6000;
function measure_ctx() {
  if (_mctx !== null) return _mctx;
  _mctx = false;
  try {
    if (typeof document !== 'undefined' && document.createElement) _mctx = document.createElement('canvas').getContext('2d');
    else if (typeof OffscreenCanvas !== 'undefined') _mctx = new OffscreenCanvas(4, 4).getContext('2d');
  } catch (e) { _mctx = false; }
  return _mctx;
}
/** Replaces the width measurer (tests without a canvas): fn(css, text, size, letter_spacing) -> px. */
export function set_text_measurer(fn) { _measurer = fn; _wcache.clear(); _shape_cache.clear(); }
/** True when real glyph widths are available (a Canvas2D context or a custom measurer). */
export function can_measure_text() { return !!_measurer || !!measure_ctx(); }
let _ls_supported = null;
/** Exact (unrounded) advance width of `text` in CSS font `css`. */
export function measure_raw(css, text, size, ls = 0) {
  if (text === '') return 0;
  const key = ls ? css + '\u0001' + ls + '\u0001' + text : css + '\u0001' + text;
  let w = _wcache.get(key);
  if (w !== undefined) return w;
  if (_measurer) w = _measurer(css, text, size, ls);
  else {
    const ctx = measure_ctx();
    if (ctx) {
      if (ctx.font !== css) ctx.font = css;
      w = ctx.measureText(text).width;
      if (ls) w += ls * Math.max(0, count_glyphs(text) - 1);
    } else {
      // No canvas (JavaScriptCore tests): a crude estimate, never used for layout checks.
      w = 0;
      for (const ch of text) w += (ch === ' ' ? 0.27 : 0.55) * size + ls;
      w -= ls;
    }
  }
  if (_wcache.size > WCACHE_MAX) _wcache.clear();
  _wcache.set(key, w);
  return w;
}
/** Whether ctx.letterSpacing exists (Chrome / Safari 17+). */
export function letter_spacing_supported(ctx) {
  if (_ls_supported === null) _ls_supported = !!ctx && 'letterSpacing' in ctx;
  return _ls_supported;
}
/** Glyphs that receive spacing_glyph (the shaped glyph count, as Godot adds the
 *  spacing per glyph): code points, minus Baloo 2's "ff" ligature, minus the
 *  virama + consonant that a Devanagari conjunct folds into one glyph. */
function count_glyphs(text) {
  let n = 0;
  for (const _c of text) n++;
  for (let i = text.indexOf('ff'); i >= 0; i = text.indexOf('ff', i + 2)) n--;
  for (let i = text.indexOf('\u094D'); i >= 0 && i + 1 < text.length; i = text.indexOf('\u094D', i + 1)) {
    const c = text.charCodeAt(i + 1);
    if (c >= 0x0915 && c <= 0x0939) n -= 2;
  }
  return n;
}

// ------------------------------------------------------------------ graphemes / break classes
const _seg = (typeof Intl !== 'undefined' && Intl.Segmenter) ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const _mark = /\p{M}/u;
/** Grapheme clusters of `s` as [start, end] string index pairs. */
export function graphemes(s) {
  const out = [];
  if (_seg) {
    for (const g of _seg.segment(s)) out.push([g.index, g.index + g.segment.length]);
    return out;
  }
  let i = 0;
  while (i < s.length) {
    const cp = s.codePointAt(i);
    let e = i + (cp > 0xFFFF ? 2 : 1);
    if (cp === 13 && s.charCodeAt(e) === 10) e++;
    while (e < s.length) {
      const c = s.codePointAt(e);
      const ch = String.fromCodePoint(c);
      if (_mark.test(ch) || c === 0x200D || c === 0x200C || (c >= 0xFE00 && c <= 0xFE0F)) { e += c > 0xFFFF ? 2 : 1; continue; }
      // Devanagari virama joins the next consonant into one cluster.
      if (s.codePointAt(e - 1) === 0x094D) { e += c > 0xFFFF ? 2 : 1; continue; }
      break;
    }
    out.push([i, e]);
    i = e;
  }
  return out;
}
const is_space_cp = (c) => c === 32 || c === 9 || c === 0x3000 || (c >= 0x2000 && c <= 0x200A) || c === 0x205F || c === 0x1680;
const is_newline_cp = (c) => c === 10 || c === 13 || c === 0x2028 || c === 0x2029 || c === 0x0B || c === 0x0C || c === 0x85;

// ------------------------------------------------------------------ fonts
let _font_seq = 0;
const _faces_loaded = new Set();

export class Font extends Resource {
  constructor() {
    super();
    this._fallbacks = [];
    this._spacing = [0, 0, 0, 0];     // glyph, space, top, bottom (px)
  }
  /** Bumped when any font face finishes loading (Label3D re-lays out on change). */
  get _version() { return text_state.version; }
  /** Extra advance per glyph (FontVariation sets it; 0 elsewhere). */
  get spacing_glyph() { return this._spacing[0]; }
  set spacing_glyph(v) { this._spacing[0] = +v; this._css_cache = null; }
  /** Faux-italic transform (FontVariation); null elsewhere. */
  get variation_transform() { return null; }
  set variation_transform(_t) {}
  get fallbacks() { return this._fallbacks.slice(); }
  set fallbacks(v) { this._fallbacks = Array.isArray(v) ? v.slice() : []; this._css_cache = null; this._faces_cache = null; }
  // --- what subclasses provide
  /** The FontFile list: own face first, then fallbacks (depth first, no repeats). */
  _faces() {
    if (this._faces_cache) return this._faces_cache;
    const out = [];
    const seen = new Set();
    const add = (f) => {
      if (!f || seen.has(f)) return;
      seen.add(f);
      if (f instanceof FontFile) out.push(f);
      else if (f._base_face) { const b = f._base_face(); if (b && !seen.has(b)) { seen.add(b); out.push(b); } }
      for (const fb of f._fallbacks || []) add(fb);
    };
    add(this);
    this._faces_cache = out;
    return out;
  }
  _weight() { const f = this._faces()[0]; return f ? f._info.weight : 400; }
  _skew() { return 0; }
  _glyph_spacing() { return this._spacing[0]; }
  /** CSS font string for Canvas2D: `800 24px "gdf_Baloo2_1", "gdf_NotoSansDevanagari_3", sans-serif`. */
  _css(size) {
    size = Math.max(1, Math.round(+size || 16));
    this._css_cache ??= new Map();
    let s = this._css_cache.get(size);
    if (s) return s;
    const fams = this._faces().filter(f => !f._metrics_only).map(f => `"${f._family}"`);
    fams.push('sans-serif');
    s = `${Math.round(this._weight())} ${size}px ${fams.join(', ')}`;
    this._css_cache.set(size, s);
    return s;
  }
  get_spacing(t) { return this._spacing[t] ?? 0; }
  set_spacing(t, v) { this._spacing[t] = +v; this._css_cache = null; }
  get_rids() { return this._faces(); }
  get_font_name() { const f = this._faces()[0]; return f ? f.font_name : ''; }
  get_font_style() { return 0; }
  get_font_weight() { return Math.round(this._weight()); }
  // --- metrics (Godot: max over the font and every fallback)
  get_ascent(size = 16) {
    let m = 0;
    for (const f of this._faces()) m = Math.max(m, f._asc(size));
    return m + this._spacing[2];
  }
  get_descent(size = 16) {
    let m = 0;
    for (const f of this._faces()) m = Math.max(m, f._desc(size));
    return m + this._spacing[3];
  }
  get_height(size = 16) {
    let m = 0;
    for (const f of this._faces()) m = Math.max(m, f._asc(size) + f._desc(size));
    return m + this._spacing[2] + this._spacing[3];
  }
  get_underline_position(size = 16) { return Math.max(1, Math.round(size * 0.1)); }
  get_underline_thickness(size = 16) { return Math.max(1, Math.round(size / 15)); }
  /** Line ascent / descent of `text`: the primary face plus any fallback a character needs. */
  _run_metrics(text, size) {
    const faces = this._faces();
    if (!faces.length) return { asc: Math.ceil(size * 0.8), desc: Math.ceil(size * 0.2) };
    const p = faces[0];
    let asc = p._asc(size), desc = p._desc(size);
    if (faces.length > 1 && p._info.cmap) {
      let extra = null;
      for (const ch of text) {
        const c = ch.codePointAt(0);
        if (c < 32 || p._info.cmap.has(c) || is_space_cp(c) || is_newline_cp(c)) continue;
        for (let i = 1; i < faces.length; i++) {
          const f = faces[i];
          if (f._info.cmap && f._info.cmap.has(c)) { (extra ??= new Set()).add(f); break; }
        }
      }
      if (extra) for (const f of extra) { asc = Math.max(asc, f._asc(size)); desc = Math.max(desc, f._desc(size)); }
    }
    return { asc: asc + this._spacing[2], desc: desc + this._spacing[3] };
  }
  has_char(c) { return this._faces().some(f => f._info.cmap ? f._info.cmap.has(c) : true); }
  // --- sizes
  /** Exact advance of `text` (no rounding). */
  _raw_width(text, size) {
    size = Math.max(1, Math.round(+size || 16));
    return measure_raw(this._css(size), text, size, this._glyph_spacing());
  }
  /** Godot's shaped width: ceil at <= 20 px (subpixel), round above (whole pixels). */
  _shaped_width(text, size) { return shaped_px(this._raw_width(text, size), size); }
  get_string_size(text, alignment = 0, width = -1, font_size = 16) {
    text = String(text ?? '');
    font_size = Math.round(font_size);
    const m = this._run_metrics(text, font_size);
    // Godot measures one line: mandatory breaks become glyphs of the same line.
    const w = this._shaped_width(text.replace(/[\r\n]/g, ''), font_size);
    if (alignment === HORIZONTAL_ALIGNMENT_FILL && width > 0) return new Vector2(Math.max(w, Math.ceil(width)), m.asc + m.desc);
    return new Vector2(w, m.asc + m.desc);
  }
  get_multiline_string_size(text, alignment = 0, width = -1, font_size = 16, max_lines = -1,
    brk_flags = TS.BREAK_MANDATORY | TS.BREAK_WORD_BOUND) {
    const p = new TextParagraph();
    p.width = width;
    p.break_flags = brk_flags;
    p.max_lines_visible = max_lines;
    p.alignment = alignment;
    p.add_string(String(text ?? ''), this, font_size);
    return p.get_size();
  }
  get_char_size(ch, size = 16) {
    const s = typeof ch === 'number' ? String.fromCodePoint(ch) : String(ch);
    return new Vector2(this._raw_width(s, size), this.get_height(size));
  }
  // --- drawing (recorded into the canvas item's command list)
  draw_string(canvas_item, pos, text, alignment = 0, width = -1, font_size = 16, modulate = Color.WHITE) {
    const tl = _draw_line_buffer(this, String(text ?? ''), font_size);
    tl.width = width;
    tl.alignment = alignment;
    tl.draw(canvas_item, new Vector2(pos.x, pos.y - tl.get_line_ascent()), modulate);
  }
  draw_string_outline(canvas_item, pos, text, alignment = 0, width = -1, font_size = 16, size = 1, modulate = Color.WHITE) {
    const tl = _draw_line_buffer(this, String(text ?? ''), font_size);
    tl.width = width;
    tl.alignment = alignment;
    tl.draw_outline(canvas_item, new Vector2(pos.x, pos.y - tl.get_line_ascent()), size, modulate);
  }
  draw_multiline_string(canvas_item, pos, text, alignment = 0, width = -1, font_size = 16, max_lines = -1, modulate = Color.WHITE) {
    const p = new TextParagraph();
    p.width = width; p.alignment = alignment; p.max_lines_visible = max_lines;
    p.add_string(String(text ?? ''), this, font_size);
    p.draw(canvas_item, new Vector2(pos.x, pos.y - p.get_line_ascent(0)), modulate);
  }
  draw_char(canvas_item, pos, ch, font_size, modulate = Color.WHITE) {
    this.draw_string(canvas_item, pos, typeof ch === 'number' ? String.fromCodePoint(ch) : String(ch), 0, -1, font_size, modulate);
  }
}

const _line_buffers = new Map();
function _draw_line_buffer(font, text, size) {
  const key = font._iid + '|' + size + '|' + text;
  let tl = _line_buffers.get(key);
  if (!tl) {
    if (_line_buffers.size > 2000) _line_buffers.clear();
    tl = new TextLine();
    tl.add_string(text, font, size);
    _line_buffers.set(key, tl);
  }
  return tl;
}

function ft_divfix(a, b) {
  const neg = (a < 0) !== (b < 0);
  a = Math.abs(a); b = Math.abs(b);
  const q = b > 0 ? Math.floor((a * 65536 + Math.floor(b / 2)) / b) : 0x7FFFFFFF;
  return neg ? -q : q;
}
function ft_mulfix(a, b) {
  const neg = (a < 0) !== (b < 0);
  a = Math.abs(a); b = Math.abs(b);
  const c = Math.floor((a * b + 0x8000) / 65536);
  return neg ? -c : c;
}

/** Godot's rounding of a shaped run width. */
export function shaped_px(w, size) { return size > SUBPIXEL_MAX_SIZE ? Math.round(w) : Math.ceil(w - 1e-6); }

/** A font file (TTF / OTF), registered with the browser through FontFace. */
export class FontFile extends Font {
  constructor() {
    super();
    this.data = null;
    this.font_name = '';
    this.font_style = 0;
    this.antialiasing = 1;
    this.hinting = 1;
    this.subpixel_positioning = 1;
    this.keep_rounding_remainders = true;
    this.multichannel_signed_distance_field = false;
    this.generate_mipmaps = false;
    this.allow_system_fallback = true;
    this.oversampling = 0;
    this.fixed_size = 0;
    this._family = `gdf_font_${++_font_seq}`;
    this._info = { upem: 1000, asc: 800, desc: 200, gap: 0, cmap: null, wght: null, weight: 400, italic: false };
    this._ready = Promise.resolve(this);
    this._mcache = new Map();
  }
  _base_face() { return this; }
  /** FreeType's scaled metrics: 16.16 / 26.6 fixed point, ascender rounded up
   *  and descender down to whole pixels (ft_recompute_scaled_metrics). */
  _ft_metrics(size) {
    let v = this._mcache.get(size);
    if (v) return v;
    const y_scale = ft_divfix(Math.round(size * 64), this._info.upem);
    const asc26 = ft_mulfix(this._info.asc, y_scale);
    const desc26 = ft_mulfix(-this._info.desc, y_scale);
    v = { asc: Math.ceil(asc26 / 64), desc: -Math.floor(desc26 / 64) };
    this._mcache.set(size, v);
    return v;
  }
  _asc(size) { return this._ft_metrics(size).asc; }
  _desc(size) { return this._ft_metrics(size).desc; }
  /** Synchronous: parse the metrics now, register the face with the browser
   *  (font._ready resolves when the browser can draw with it). */
  _set_data(buffer, name = '') {
    const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    this.data = u8;
    this._info = parse_font_info(u8);
    this._mcache.clear();
    this._faces_cache = null;
    this._css_cache = null;
    const base = String(name || 'font').replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9_]/g, '_');
    this.font_name = base;
    this._family = `gdf_${base}_${this._iid}`;
    this._ready = register_face(this._family, u8, this._info).then(() => this);
    return this;
  }
  load_dynamic_font(path) {
    const loader = FontFile.loader;
    if (loader) {
      const buf = loader(path);
      if (buf) { this._set_data(buf, path); return 0; }
    }
    const base = String(path).replace(/^.*[\\/]/, '');
    if (KNOWN_FONT_METRICS[base]) {
      console.warn(`FontFile: ${base} not shipped; using its metrics only (no glyphs)`);
      this._set_metrics(base, KNOWN_FONT_METRICS[base]);
      return 0;
    }
    console.error(`FontFile.load_dynamic_font: no data for ${path}`);
    return 7; // ERR_FILE_NOT_FOUND
  }
  /** A face that only lends its vertical metrics (Godot's line heights take the
   *  max over every fallback, glyphs or not). */
  _set_metrics(name, m) {
    this._info = { upem: m.upem, asc: m.asc, desc: m.desc, gap: 0, cmap: new Set(), wght: null, weight: 400, italic: false };
    this._metrics_only = true;
    this.font_name = String(name).replace(/\.[^.]*$/, '');
    this._mcache.clear();
    this._faces_cache = null;
    this._css_cache = null;
    this._ready = Promise.resolve(this);
    return this;
  }
  /** The game's font files by name, metrics only (see KNOWN_FONT_METRICS). */
  static from_known(name) {
    const m = KNOWN_FONT_METRICS[name];
    return m ? new FontFile()._set_metrics(name, m) : null;
  }
  static from_metrics(name, upem, asc, desc) { return new FontFile()._set_metrics(name, { upem, asc, desc }); }
  set_data(bytes) { this._set_data(bytes, this.font_name); }
  /** Creates a FontFile from raw bytes (platform loader, tests). */
  static from_buffer(buffer, name = '') { return new FontFile()._set_data(buffer, name); }
  /** fetch + register; resolves once the browser can draw with the face. */
  static async load_url(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`font ${url}: HTTP ${r.status}`);
    const f = FontFile.from_buffer(await r.arrayBuffer(), url);
    await f._ready;
    return f;
  }
}
/** Platform hook: path -> ArrayBuffer | Uint8Array | null for load_dynamic_font. */
FontFile.loader = null;

/** hhea metrics of the game's fonts (assets/fonts), so a font the web build
 *  does not ship still gives Godot's line heights. NotoSans / Symbols /
 *  Symbols2 are glyph-less stubs that only matter through these numbers. */
export const KNOWN_FONT_METRICS = {
  'Baloo2.ttf': { upem: 1000, asc: 1078, desc: 524 },
  'NotoSans.ttf': { upem: 1000, asc: 1069, desc: 293 },
  'NotoSansDevanagari.ttf': { upem: 1000, asc: 896, desc: 408 },
  'NotoSansSymbols2.ttf': { upem: 1000, asc: 1069, desc: 630 },
  'NotoSansSymbols.ttf': { upem: 1000, asc: 1480, desc: 570 },
};

function register_face(family, u8, info) {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  const desc = {};
  if (info.wght) desc.weight = `${Math.round(info.wght.min)} ${Math.round(info.wght.max)}`;
  else desc.weight = String(info.weight || 400);
  let face;
  try {
    face = new FontFace(family, u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength), desc);
  } catch (e) { console.error('FontFace', e); return Promise.resolve(); }
  document.fonts.add(face);
  return face.load().then(() => {
    _faces_loaded.add(family);
    _bump_version();
  }, (e) => { console.error(`font ${family} failed to load`, e); });
}

/** A Font with OpenType variation coordinates, spacing and a transform over a base font. */
export class FontVariation extends Font {
  constructor() {
    super();
    this._base_font = null;
    this._var = null;
    this.variation_embolden = 0;
    this.variation_face_index = 0;
    this._xform = null;
    this.opentype_features = {};
  }
  get base_font() { return this._base_font; }
  set base_font(f) { this._base_font = f || null; this._faces_cache = null; this._css_cache = null; }
  get variation_opentype() { return this._var; }
  set variation_opentype(v) { this._var = v; this._css_cache = null; }
  get variation_transform() { return this._xform; }
  set variation_transform(t) { this._xform = t; }
  get spacing_glyph() { return this._spacing[0]; }
  set spacing_glyph(v) { this._spacing[0] = +v; this._css_cache = null; }
  get spacing_space() { return this._spacing[1]; }
  set spacing_space(v) { this._spacing[1] = +v; }
  get spacing_top() { return this._spacing[2]; }
  set spacing_top(v) { this._spacing[2] = +v; }
  get spacing_bottom() { return this._spacing[3]; }
  set spacing_bottom(v) { this._spacing[3] = +v; }
  _base_face() { const b = this._base_font; return b ? (b instanceof FontFile ? b : b._base_face?.()) : null; }
  _faces() {
    if (this._faces_cache) return this._faces_cache;
    const out = [];
    const seen = new Set();
    const add = (f) => {
      if (!f || seen.has(f)) return;
      seen.add(f);
      if (f instanceof FontFile) { out.push(f); for (const fb of f._fallbacks) add(fb); return; }
      if (f instanceof FontVariation) { add(f._base_font); for (const fb of f._fallbacks) add(fb); return; }
      for (const x of f._faces?.() || []) add(x);
    };
    add(this._base_font);
    for (const fb of this._fallbacks) add(fb);
    if (!this._base_font && !out.length && Font.default_font && Font.default_font !== this) {
      for (const f of Font.default_font._faces()) if (!seen.has(f)) { seen.add(f); out.push(f); }
    }
    this._faces_cache = out;
    return out;
  }
  _weight() {
    const v = this._var;
    if (v != null) {
      let w;
      if (v instanceof Map) w = v.get(WGHT_TAG) ?? v.get(String(WGHT_TAG)) ?? v.get('wght');
      else w = v[WGHT_TAG] ?? v.wght;
      if (w !== undefined && w !== null) return +w;
    }
    const b = this._base_font;
    return b ? b._weight() : super._weight();
  }
  /** Faux italic slant from variation_transform (x' = x + k * y in font space). */
  _skew() {
    const t = this._xform;
    if (!t || !t.x) return 0;
    return t.x.y || 0;
  }
  _glyph_spacing() { return this._spacing[0] + (this._base_font ? this._base_font._glyph_spacing() : 0); }
}
/** Set by the 2D layer: the project's theme font (ThemeDB.fallback_font). */
Font.default_font = null;

/** A font by family name, from the system (CSS family list). */
export class SystemFont extends Font {
  constructor() {
    super();
    this.font_names = ['sans-serif'];
    this.font_italic = false;
    this.font_weight = 400;
    this.font_stretch = 100;
    this.antialiasing = 1;
    this.hinting = 1;
    this.subpixel_positioning = 1;
    this.allow_system_fallback = true;
    this._info = { upem: 1000, asc: 900, desc: 250, gap: 0, cmap: null, wght: null, weight: 400, italic: false };
  }
  _faces() { return []; }
  _weight() { return this.font_weight; }
  _css(size) {
    size = Math.max(1, Math.round(+size || 16));
    const fams = (this.font_names || []).map(n => /^(serif|sans-serif|monospace|cursive|fantasy|system-ui)$/.test(n) ? n : `"${n}"`);
    return `${this.font_italic ? 'italic ' : ''}${Math.round(this.font_weight)} ${size}px ${fams.join(', ') || 'sans-serif'}`;
  }
  get_ascent(size = 16) { return Math.ceil(size * 0.9); }
  get_descent(size = 16) { return Math.ceil(size * 0.25); }
  get_height(size = 16) { return this.get_ascent(size) + this.get_descent(size); }
  _run_metrics(_text, size) { return { asc: this.get_ascent(size), desc: this.get_descent(size) }; }
}

// ------------------------------------------------------------------ shaping
const _shape_cache = new Map();

/** A shaped single-font run: clusters with exact x positions, measured lazily. */
export class ShapedRun {
  constructor(text, font, size) {
    this.text = text;
    this.font = font;
    this.size = Math.max(1, Math.round(+size || 16));
    this.css = font._css(this.size);
    this.ls = font._glyph_spacing();
    this.skew = font._skew();
    const m = font._run_metrics(text, this.size);
    this.asc = m.asc;
    this.desc = m.desc;
    this.clusters = graphemes(text);   // [start, end]
    this._x = new Map();               // cluster index -> x at its start
    this._x.set(0, 0);
    this.width = this.x_at(this.clusters.length);
  }
  /** Exact x at the start of cluster i (i = count: the full width). Kerning
   *  belongs to the first glyph of a pair (HarfBuzz), so the start of cluster i
   *  is the width through it minus its own advance. */
  x_at(i) {
    let v = this._x.get(i);
    if (v !== undefined) return v;
    if (i >= this.clusters.length) v = measure_raw(this.css, this.text, this.size, this.ls);
    else {
      const c = this.clusters[i];
      if (i > 0 && this._simple(i) && this._simple(i - 1)) {
        const through = measure_raw(this.css, this.text.slice(0, c[1]), this.size, this.ls);
        const own = measure_raw(this.css, this.text.slice(c[0], c[1]), this.size, this.ls);
        v = through - own;
      } else {
        // Indic clusters shape with their neighbours: measure the prefix as is.
        v = measure_raw(this.css, this.text.slice(0, c[0]), this.size, this.ls) + (c[0] > 0 && this.ls ? this.ls : 0);
      }
    }
    this._x.set(i, v);
    return v;
  }
  /** A cluster of a script without contextual shaping (below U+0900). */
  _simple(i) {
    const c = this.clusters[i];
    for (let k = c[0]; k < c[1]; k++) if (this.text.charCodeAt(k) >= 0x0900) return false;
    return true;
  }
  adv(i) { return this.x_at(i + 1) - this.x_at(i); }
  /** Exact advance of clusters [a, b) as laid out in the run (a line is a
   *  substring of the shaped paragraph, so kerning stays with its glyph). */
  span_width(a, b) {
    if (b <= a) return 0;
    return this.x_at(b) - this.x_at(a);
  }
  /** Godot's pixel width of clusters [a, b): whole-pixel glyph positions above
   *  20 px (round of the cumulative advance), else ceil of the exact advance. */
  px_width(a, b) {
    if (b <= a) return 0;
    if (this.size > SUBPIXEL_MAX_SIZE) return Math.round(this.x_at(b)) - Math.round(this.x_at(a));
    return Math.ceil(this.x_at(b) - this.x_at(a) - 1e-6);
  }
  /** Position of cluster i's start inside a line that starts at cluster a. */
  px_x(a, i) {
    if (this.size > SUBPIXEL_MAX_SIZE) return Math.round(this.x_at(i)) - Math.round(this.x_at(a));
    return this.x_at(i) - this.x_at(a);
  }
  cp(i) { return this.text.codePointAt(this.clusters[i][0]); }
  is_space(i) { return is_space_cp(this.cp(i)); }
  is_newline(i) { return is_newline_cp(this.cp(i)); }
  /** A soft break opportunity after cluster i (after a space, after a hyphen inside a word). */
  soft_break_after(i) {
    const c = this.cp(i);
    if (is_space_cp(c)) {
      return i + 1 >= this.clusters.length || !is_space_cp(this.cp(i + 1));
    }
    if ((c === 45 || c === 0x2010 || c === 0x2013 || c === 0x2014 || c === 47 || c === 0x0964 || c === 0x0965)
      && i > 0 && i + 1 < this.clusters.length) {
      const n = this.cp(i + 1), p = this.cp(i - 1);
      return !is_space_cp(n) && !is_space_cp(p) && c !== 47 ? true : (c === 0x0964 || c === 0x0965);
    }
    return false;
  }
}
export function shape_run(text, font, size) {
  size = Math.max(1, Math.round(+size || 16));
  const key = font._iid + '|' + size + '|' + text;
  let r = _shape_cache.get(key);
  if (!r) {
    if (_shape_cache.size > 3000) _shape_cache.clear();
    r = new ShapedRun(text, font, size);
    _shape_cache.set(key, r);
  }
  return r;
}

/** Godot's greedy line breaker over one run. Returns [start, end) cluster ranges
 *  (end excludes trimmed edge spaces when `trim`). */
export function break_lines(run, width, flags, trim = true) {
  const n = run.clusters.length;
  const out = [];
  const mandatory = (flags & TS.BREAK_MANDATORY) !== 0;
  const word_bound = (flags & TS.BREAK_WORD_BOUND) !== 0;
  const adaptive = (flags & TS.BREAK_ADAPTIVE) !== 0;
  const grapheme = (flags & TS.BREAK_GRAPHEME_BOUND) !== 0;
  const push = (a, b) => {
    let s = a, e = b;
    if (trim) {
      while (s < e && run.is_space(s)) s++;
      while (e > s && (run.is_space(e - 1) || run.is_newline(e - 1))) e--;
    } else {
      while (e > s && run.is_newline(e - 1)) e--;
    }
    out.push([s, e, a, b]);
  };
  let line_start = 0, width_acc = 0, last_safe = -1, word_count = 0;
  for (let i = 0; i < n; i++) {
    const adv = run.adv(i);
    if (width > 0 && width_acc + adv > width && last_safe >= 0 && !(trim && run.is_space(i))) {
      push(line_start, last_safe + 1);
      line_start = last_safe + 1;
      i = last_safe;
      last_safe = -1;
      width_acc = 0;
      word_count = 0;
      continue;
    }
    if (mandatory && run.is_newline(i)) {
      push(line_start, i + 1);
      line_start = i + 1;
      last_safe = -1;
      width_acc = 0;
      word_count = 0;
      continue;
    }
    if (word_bound) {
      if (run.soft_break_after(i)) { last_safe = i; word_count++; }
      if (adaptive && word_count === 0) last_safe = i;
    }
    if (grapheme) last_safe = i;
    width_acc += adv;
  }
  // The last line breaks too when it overflows at a safe break (Godot leaves an
  // empty last line then: a label 1 px wide has one line per glyph plus one).
  if (width > 0 && width_acc > width && last_safe >= line_start && last_safe >= 0) {
    push(line_start, last_safe + 1);
    push(last_safe + 1, n);
    return out;
  }
  if (line_start < n || out.length === 0 || (n > 0 && run.is_newline(n - 1))) push(line_start, n);
  return out;
}

/** Trims clusters [s, e) of `run` to fit `width` (Godot shaped_text_overrun_trim_to_width).
 *  Returns {e, ellipsis} : the kept end and whether an ellipsis is drawn after it. */
export function overrun_trim(run, s, e, width, behavior, enforce = false) {
  if (behavior === TS.OVERRUN_NO_TRIMMING || width <= 0) return { e, ellipsis: false, ell_w: 0 };
  const add_ellipsis = behavior === TS.OVERRUN_TRIM_ELLIPSIS || behavior === TS.OVERRUN_TRIM_WORD_ELLIPSIS ||
    behavior === TS.OVERRUN_TRIM_ELLIPSIS_FORCE || behavior === TS.OVERRUN_TRIM_WORD_ELLIPSIS_FORCE;
  const word_only = behavior === TS.OVERRUN_TRIM_WORD || behavior === TS.OVERRUN_TRIM_WORD_ELLIPSIS ||
    behavior === TS.OVERRUN_TRIM_WORD_ELLIPSIS_FORCE;
  enforce = enforce || behavior === TS.OVERRUN_TRIM_ELLIPSIS_FORCE || behavior === TS.OVERRUN_TRIM_WORD_ELLIPSIS_FORCE;
  const full = run.span_width(s, e);
  if (full <= width && !enforce) return { e, ellipsis: false, ell_w: 0 };
  const ell = run.font.has_char(0x2026) ? '…' : '...';
  const ell_w = add_ellipsis ? measure_raw(run.css, ell, run.size, run.ls) : 0;
  let k = e;
  const fits = (kk) => run.span_width(s, kk) + ell_w <= width;
  if (!(enforce && full + ell_w <= width)) {
    while (k > s && !fits(k)) k--;
    if (word_only) {
      let w = k;
      while (w > s && !(w < e && run.is_space(w)) && !run.is_space(w - 1)) w--;
      if (w > s) k = w;
    }
  }
  while (k > s && run.is_space(k - 1)) k--;
  return { e: k, ellipsis: add_ellipsis, ell_w, ell };
}

// ------------------------------------------------------------------ recording helpers
/** Records one text draw command into a CanvasItem (or the object get_canvas_item() returned). */
export function record_text(item, css, x, y, text, color, outline = 0, skew = 0, ls = 0) {
  if (!item || text === '' || !color) return;
  const ci = item._canvas_item_target ? item._canvas_item_target() : item;
  if (!ci || typeof ci._rec !== 'function') return;
  ci._rec({ op: OP_TEXT, f: css, x, y, s: text, c: color, o: outline, k: skew, ls });
}

// ------------------------------------------------------------------ TextLine
class TextSpan {
  constructor(text, font, size) { this.text = text; this.font = font; this.size = Math.round(size); }
}

/** One line of text with alignment and overrun trimming (Godot TextLine). */
export class TextLine extends Resource {
  constructor() {
    super();
    this._spans = [];
    this.width = -1;
    this.alignment = HORIZONTAL_ALIGNMENT_LEFT;
    this.flags = TS.JUSTIFICATION_WORD_BOUND | TS.JUSTIFICATION_KASHIDA;
    this.text_overrun_behavior = TS.OVERRUN_NO_TRIMMING;
    this.direction = 0;
    this.orientation = 0;
    this.preserve_invalid = true;
    this.preserve_control = false;
    this.ellipsis_char = '…';
  }
  clear() { this._spans = []; }
  add_string(text, font, font_size, _language = '', _meta = null) {
    if (!font) return false;
    this._spans.push(new TextSpan(String(text ?? ''), font, font_size));
    return true;
  }
  add_object() { return false; }
  set_bidi_override() {}
  tab_align() {}
  _runs() { return this._spans.map(s => shape_run(s.text, s.font, s.size)); }
  _metrics() {
    const runs = this._runs();
    let w = 0, asc = 0, desc = 0;
    for (const r of runs) { w += r.width; asc = Math.max(asc, r.asc); desc = Math.max(desc, r.desc); }
    if (!runs.length) return { runs, w: 0, asc: 0, desc: 0, size: 16 };
    return { runs, w, asc, desc, size: runs[0].size };
  }
  /** Shaped size: ceil / round of the width (as shaped_text_get_size) x (ascent + descent). */
  get_size() {
    const m = this._metrics();
    let w = shaped_px(m.w, m.size);
    if (this.text_overrun_behavior !== TS.OVERRUN_NO_TRIMMING && this.width > 0 && m.runs.length) {
      const r = m.runs[0];
      const t = overrun_trim(r, 0, r.clusters.length, this.width, this.text_overrun_behavior);
      if (t.e < r.clusters.length || t.ellipsis && t.e !== r.clusters.length) w = shaped_px(r.span_width(0, t.e) + t.ell_w, m.size);
    }
    return new Vector2(w, m.asc + m.desc);
  }
  get_line_width() { return this.get_size().x; }
  get_line_ascent() { return this._metrics().asc; }
  get_line_descent() { return this._metrics().desc; }
  get_line_underline_position() { return 2; }
  get_line_underline_thickness() { return 1; }
  hit_test(coords) {
    const m = this._metrics();
    if (!m.runs.length) return 0;
    const r = m.runs[0];
    for (let i = 0; i < r.clusters.length; i++) if (r.x_at(i) + r.adv(i) * 0.5 > coords) return r.clusters[i][0];
    return r.text.length;
  }
  get_rid() { return this; }
  draw(canvas, pos, color = Color.WHITE, _oversampling = 0) { this._draw(canvas, pos, color, 0); }
  draw_outline(canvas, pos, outline_size = 1, color = Color.WHITE, _oversampling = 0) {
    this._draw(canvas, pos, color, Math.max(1, outline_size));
  }
  _draw(canvas, pos, color, outline) {
    const m = this._metrics();
    if (!m.runs.length) return;
    let x = pos.x;
    const base_y = pos.y + m.asc;
    const length = shaped_px(m.w, m.size);
    const width = this.width;
    let trim = null;
    if (width > 0 && this.text_overrun_behavior !== TS.OVERRUN_NO_TRIMMING && m.runs.length === 1) {
      const r = m.runs[0];
      const t = overrun_trim(r, 0, r.clusters.length, width, this.text_overrun_behavior);
      if (t.e < r.clusters.length || t.ellipsis && m.w > width) trim = t;
    }
    const shown = trim ? shaped_px(m.runs[0].span_width(0, trim.e) + trim.ell_w, m.size) : length;
    if (width > 0) {
      if (this.alignment === HORIZONTAL_ALIGNMENT_CENTER && shown <= width) x += Math.floor((width - shown) / 2);
      else if (this.alignment === HORIZONTAL_ALIGNMENT_RIGHT && shown <= width) x += width - shown;
    }
    for (const r of m.runs) {
      let txt = r.text, ell = '';
      let draw_w = r.width;
      if (trim) {
        txt = r.text.slice(0, trim.e >= r.clusters.length ? r.text.length : r.clusters[trim.e][0]);
        if (trim.ellipsis) ell = trim.ell;
        draw_w = r.span_width(0, trim.e);
      } else if (width > 0) {
        // Glyphs past the width are not drawn (TextServer clip range).
        let k = r.clusters.length;
        const lim = width + (pos.x - x > 0 ? pos.x - x : 0);
        while (k > 0 && r.x_at(k) > lim + 1e-3) k--;
        if (k < r.clusters.length) {
          txt = r.text.slice(0, k > 0 ? r.clusters[k - 1][1] : 0);
          draw_w = r.x_at(k);
        }
      }
      record_text(canvas, r.css, x, base_y, txt, color, outline, r.skew, r.ls);
      if (ell) record_text(canvas, r.css, x + draw_w, base_y, ell, color, outline, r.skew, r.ls);
      x += r.width;
    }
  }
}

// ------------------------------------------------------------------ TextParagraph
/** Multi-line text with word wrap (Godot TextParagraph). */
export class TextParagraph extends Resource {
  constructor() {
    super();
    this._spans = [];
    this.width = -1;
    this.alignment = HORIZONTAL_ALIGNMENT_LEFT;
    this.break_flags = TS.BREAK_MANDATORY | TS.BREAK_WORD_BOUND;
    this.justification_flags = TS.JUSTIFICATION_WORD_BOUND | TS.JUSTIFICATION_KASHIDA;
    this.text_overrun_behavior = TS.OVERRUN_NO_TRIMMING;
    this.max_lines_visible = -1;
    this.line_spacing = 0;
    this.direction = 0;
    this.orientation = 0;
    this.ellipsis_char = '…';
  }
  clear() { this._spans = []; }
  add_string(text, font, font_size, _language = '', _meta = null) {
    if (!font) return false;
    this._spans.push(new TextSpan(String(text ?? ''), font, font_size));
    return true;
  }
  set_dropcap() { return false; }
  _lines() {
    // One font run per paragraph (the game adds a single string).
    const sp = this._spans[0];
    if (!sp) return { run: null, lines: [] };
    const text = this._spans.map(s => s.text).join('');
    const run = shape_run(text, sp.font, sp.size);
    const trim = (this.break_flags & (TS.BREAK_TRIM_EDGE_SPACES | TS.BREAK_TRIM_START_EDGE_SPACES | TS.BREAK_TRIM_END_EDGE_SPACES)) !== 0;
    const lines = break_lines(run, this.width, this.break_flags, trim);
    return { run, lines };
  }
  get_line_count() { return Math.max(1, this._lines().lines.length); }
  _line_height(run) { return run.asc + run.desc; }
  get_size() {
    const { run, lines } = this._lines();
    if (!run) return new Vector2(0, 0);
    let w = 0;
    const n = this.max_lines_visible >= 0 ? Math.min(lines.length, this.max_lines_visible) : lines.length;
    for (let i = 0; i < n; i++) w = Math.max(w, run.px_width(lines[i][0], lines[i][1]));
    const h = n * this._line_height(run) + Math.max(0, n - 1) * this.line_spacing;
    return new Vector2(w, h);
  }
  get_line_size(i) {
    const { run, lines } = this._lines();
    if (!run || !lines[i]) return new Vector2();
    return new Vector2(run.px_width(lines[i][0], lines[i][1]), this._line_height(run));
  }
  get_line_width(i) { return this.get_line_size(i).x; }
  get_line_ascent(_i = 0) { const { run } = this._lines(); return run ? run.asc : 0; }
  get_line_descent(_i = 0) { const { run } = this._lines(); return run ? run.desc : 0; }
  get_non_wrapped_size() {
    const { run } = this._lines();
    return run ? new Vector2(shaped_px(run.width, run.size), this._line_height(run)) : new Vector2();
  }
  get_rid() { return this; }
  draw(canvas, pos, color = Color.WHITE) { this._draw(canvas, pos, color, 0); }
  draw_outline(canvas, pos, outline_size = 1, color = Color.WHITE) { this._draw(canvas, pos, color, Math.max(1, outline_size)); }
  _draw(canvas, pos, color, outline) {
    const { run, lines } = this._lines();
    if (!run) return;
    const n = this.max_lines_visible >= 0 ? Math.min(lines.length, this.max_lines_visible) : lines.length;
    let y = pos.y;
    for (let i = 0; i < n; i++) {
      const [s, e] = lines[i];
      const lw = run.px_width(s, e);
      let x = pos.x;
      if (this.width > 0) {
        if (this.alignment === HORIZONTAL_ALIGNMENT_CENTER) x += Math.floor((this.width - lw) / 2);
        else if (this.alignment === HORIZONTAL_ALIGNMENT_RIGHT) x += this.width - lw;
      }
      const txt = run.text.slice(run.clusters[s] ? run.clusters[s][0] : 0, e > 0 ? run.clusters[e - 1][1] : 0);
      record_text(canvas, run.css, x, y + run.asc, txt, color, outline, run.skew, run.ls);
      y += this._line_height(run) + this.line_spacing;
    }
  }
}

/** A rectangle helper for character bounds (Label / RichTextLabel). */
export function char_rect(x, y, w, h) { return new Rect2(x, y, w, h); }

// ------------------------------------------------------------------ mixed-font runs (RichTextLabel)
/** Several styled segments laid out as one paragraph: the interface of
 *  ShapedRun (clusters, adv, x_at, break classes) over all of them. */
export class MultiRun {
  /** segs: [{text, font, size, ...style}] */
  constructor(segs) {
    this.segs = segs.map(s => Object.assign({}, s, { run: shape_run(s.text, s.font, s.size) }));
    this.text = this.segs.map(s => s.text).join('');
    this.clusters = [];
    this._seg_of = [];
    this._local = [];
    this._seg_x = [];
    let x = 0, off = 0;
    this.segs.forEach((s, si) => {
      this._seg_x.push(x);
      s.run.clusters.forEach((c, li) => {
        this.clusters.push([c[0] + off, c[1] + off]);
        this._seg_of.push(si);
        this._local.push(li);
      });
      x += s.run.width;
      off += s.text.length;
    });
    this.width = x;
    this.size = this.segs.length ? this.segs[0].size : 16;
  }
  _sr(i) { return this.segs[this._seg_of[i]].run; }
  x_at(i) {
    if (i >= this.clusters.length) return this.width;
    const si = this._seg_of[i];
    return this._seg_x[si] + this.segs[si].run.x_at(this._local[i]);
  }
  adv(i) { return this._sr(i).adv(this._local[i]); }
  span_width(a, b) { return b <= a ? 0 : this.x_at(b) - this.x_at(a); }
  px_width(a, b) {
    if (b <= a) return 0;
    const big = this.segs.some(s => s.run.size > SUBPIXEL_MAX_SIZE);
    return big ? Math.round(this.x_at(b)) - Math.round(this.x_at(a)) : Math.ceil(this.x_at(b) - this.x_at(a) - 1e-6);
  }
  cp(i) { return this.text.codePointAt(this.clusters[i][0]); }
  is_space(i) { return is_space_cp(this.cp(i)); }
  is_newline(i) { return is_newline_cp(this.cp(i)); }
  soft_break_after(i) {
    const c = this.cp(i);
    if (is_space_cp(c)) return i + 1 >= this.clusters.length || !is_space_cp(this.cp(i + 1));
    if ((c === 45 || c === 0x2010 || c === 0x2013 || c === 0x2014) && i > 0 && i + 1 < this.clusters.length) {
      return !is_space_cp(this.cp(i + 1)) && !is_space_cp(this.cp(i - 1));
    }
    return c === 0x0964 || c === 0x0965;
  }
  /** Ascent / descent of clusters [a, b) (max over the segments they touch). */
  metrics(a, b) {
    let asc = 0, desc = 0;
    if (b <= a) {
      const s = this.segs[Math.min(this._seg_of[a] ?? 0, this.segs.length - 1)];
      return s ? { asc: s.run.asc, desc: s.run.desc } : { asc: 0, desc: 0 };
    }
    let last = -1;
    for (let i = a; i < b; i++) {
      const si = this._seg_of[i];
      if (si === last) continue;
      last = si;
      asc = Math.max(asc, this.segs[si].run.asc);
      desc = Math.max(desc, this.segs[si].run.desc);
    }
    return { asc, desc };
  }
  /** Pieces of clusters [a, b) per segment: [{seg, text, x}] with x relative to cluster a. */
  pieces(a, b) {
    const out = [];
    let i = a;
    const x0 = this.x_at(a);
    while (i < b) {
      const si = this._seg_of[i];
      let j = i;
      while (j < b && this._seg_of[j] === si) j++;
      out.push({ seg: this.segs[si], start: i, end: j, text: this.text.slice(this.clusters[i][0], this.clusters[j - 1][1]), x: this.x_at(i) - x0 });
      i = j;
    }
    return out;
  }
}
