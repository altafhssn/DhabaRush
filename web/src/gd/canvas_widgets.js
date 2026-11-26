// Controls that draw themselves: Label, Panel, ColorRect, TextureRect,
// BaseButton / Button / LinkButton and RichTextLabel (the BBCode the game
// uses: [b] [i] [u] [s] [color=] [font_size=] [url] [center] [right] [left],
// escapes [lb] [rb]; unknown tags stay as text, as in Godot).
//
// Label follows Godot 4.7: every line is at least the font height (the max
// over the font's fallbacks) with the shaped line centred in it; minimum
// sizes, alignment truncation and visible-line counting as in label.cpp
// (checked with get_character_bounds in tests/ref/ui_ref.json).
import { Vector2, Rect2 } from './math.js';
import { Color } from './color.js';
import { Control, NOTIFICATION_RESIZED, NOTIFICATION_MOUSE_ENTER, NOTIFICATION_MOUSE_EXIT, NOTIFICATION_THEME_CHANGED, text_controls } from './canvas_control.js';
import { NOTIFICATION_VISIBILITY_CHANGED, OP_RECT, OP_LINE, OP_TEXTURE } from './canvas_item.js';
import { NOTIFICATION_TRANSLATION_CHANGED } from './node.js';
import { TextServer, shape_run, break_lines, overrun_trim, record_text, MultiRun, graphemes,
  HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_CENTER, HORIZONTAL_ALIGNMENT_RIGHT, HORIZONTAL_ALIGNMENT_FILL,
  VERTICAL_ALIGNMENT_TOP, VERTICAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_BOTTOM, VERTICAL_ALIGNMENT_FILL } from './text.js';
import { StyleBoxFlat } from './canvas_style.js';

const TS = TextServer;
const NOTIFICATION_SCROLL_BEGIN = 47;
const ccopy = (c) => c instanceof Color ? new Color(c.r, c.g, c.b, c.a) : new Color(c);
const autowrap_flags = (mode) => {
  switch (mode) {
    case TS.AUTOWRAP_WORD_SMART: return TS.BREAK_WORD_BOUND | TS.BREAK_ADAPTIVE | TS.BREAK_MANDATORY;
    case TS.AUTOWRAP_WORD: return TS.BREAK_WORD_BOUND | TS.BREAK_MANDATORY;
    case TS.AUTOWRAP_ARBITRARY: return TS.BREAK_GRAPHEME_BOUND | TS.BREAK_MANDATORY;
    default: return TS.BREAK_MANDATORY;
  }
};

/** Mixin-ish helper: text controls register for font-load reshapes while in the tree. */
function text_enter(c) { text_controls.add(c); }
function text_exit(c) { text_controls.delete(c); }

// ------------------------------------------------------------------ Label
export class Label extends Control {
  static _theme_type = 'Label';
  constructor(text = '') {
    super();
    this._mouse_filter = 2;
    this._sf_v = 4;
    this._text = '';
    this._xl = '';
    this._halign = 0;
    this._valign = 0;
    this._autowrap = 0;
    this.justification_flags = TS.JUSTIFICATION_WORD_BOUND | TS.JUSTIFICATION_KASHIDA | TS.JUSTIFICATION_SKIP_LAST_LINE | TS.JUSTIFICATION_TRIM_EDGE_SPACES;
    this._clip = false;
    this._overrun = 0;
    this._uppercase = false;
    this._lines_skipped = 0;
    this._max_lines = -1;
    this._vis_chars = -1;
    this._vis_ratio = 1;
    this._vc_behavior = TS.VC_CHARS_BEFORE_SHAPING;
    this._settings = null;
    this.language = '';
    this.text_direction = 0;
    this.structured_text_bidi_override = 0;
    this.tab_stops = [];
    this.ellipsis_char = '…';
    this.paragraph_separator = '\\n';
    this._L = null;          // layout cache
    this._L_key = '';
    if (text) this.text = text;
  }
  // ---- properties
  get text() { return this._text; }
  set text(t) {
    t = String(t ?? '');
    if (t === this._text) return;
    this._text = t;
    this._retranslate();
    if (this._vis_ratio < 1) this._vis_chars = Math.trunc(this.get_total_character_count() * this._vis_ratio);
  }
  set_text(t) { this.text = t; }
  get_text() { return this._text; }
  _retranslate() {
    this._xl = this.can_auto_translate() ? this.tr(this._text) : this._text;
    this._invalidate();
  }
  _invalidate() { this._L = null; this.queue_redraw(); this.update_minimum_size(); }
  get horizontal_alignment() { return this._halign; }
  set horizontal_alignment(v) { this._halign = v | 0; this._invalidate(); }
  get vertical_alignment() { return this._valign; }
  set vertical_alignment(v) { this._valign = v | 0; this.queue_redraw(); }
  get autowrap_mode() { return this._autowrap; }
  set autowrap_mode(v) { this._autowrap = v | 0; this._invalidate(); }
  get clip_text() { return this._clip; }
  set clip_text(v) { this._clip = !!v; this._invalidate(); }
  get text_overrun_behavior() { return this._overrun; }
  set text_overrun_behavior(v) { this._overrun = v | 0; this._invalidate(); }
  get uppercase() { return this._uppercase; }
  set uppercase(v) { this._uppercase = !!v; this._invalidate(); }
  get lines_skipped() { return this._lines_skipped; }
  set lines_skipped(v) { this._lines_skipped = Math.max(0, v | 0); this._invalidate(); }
  get max_lines_visible() { return this._max_lines; }
  set max_lines_visible(v) { this._max_lines = v | 0; this._invalidate(); }
  get visible_characters() { return this._vis_chars; }
  set visible_characters(v) {
    v = v | 0;
    if (v === this._vis_chars) return;
    this._vis_chars = v;
    const total = this.get_total_character_count();
    this._vis_ratio = v < 0 || total === 0 ? 1 : Math.min(1, v / total);
    if (this._vc_behavior === TS.VC_CHARS_BEFORE_SHAPING) this._invalidate(); else this.queue_redraw();
  }
  get visible_ratio() { return this._vis_ratio; }
  set visible_ratio(r) {
    r = +r;
    if (r >= 1) { this._vis_chars = -1; this._vis_ratio = 1; }
    else { this._vis_chars = Math.trunc(this.get_total_character_count() * r); this._vis_ratio = r; }
    if (this._vc_behavior === TS.VC_CHARS_BEFORE_SHAPING) this._invalidate(); else this.queue_redraw();
  }
  get visible_characters_behavior() { return this._vc_behavior; }
  set visible_characters_behavior(v) { this._vc_behavior = v | 0; this._invalidate(); }
  get label_settings() { return this._settings; }
  set label_settings(s) {
    if (this._settings && this._settings.changed) { if (this._settings.changed.is_connected(this.cb('_invalidate'))) this._settings.changed.disconnect(this.cb('_invalidate')); }
    this._settings = s || null;
    if (s && s.changed) s.changed.connect(this.cb('_invalidate'));
    this._invalidate();
  }
  get_total_character_count() { return this._xl.length; }
  set_uppercase(v) { this.uppercase = v; }
  // ---- theme values (LabelSettings first)
  _font() { const s = this._settings; return (s && s.font) || this.get_theme_font('font'); }
  _font_size() { const s = this._settings; return s ? s.font_size : this.get_theme_font_size('font_size'); }
  _line_spacing() { const s = this._settings; return s ? s.line_spacing : this.get_theme_constant('line_spacing'); }
  _style() { return this.get_theme_stylebox('normal'); }
  // ---- engine hooks
  _engine_notification(what) {
    if (what === NOTIFICATION_RESIZED) { this._L = null; }
    else if (what === NOTIFICATION_TRANSLATION_CHANGED) {
      const nx = this.can_auto_translate() ? this.tr(this._text) : this._text;
      if (nx !== this._xl) { this._xl = nx; this._invalidate(); }
    }
  }
  _engine_theme_changed() { this._L = null; }
  _text_font_reloaded() { this._invalidate(); }
  _on_enter_tree() { this._xl = this.can_auto_translate() ? this.tr(this._text) : this._text; this._L = null; super._on_enter_tree(); text_enter(this); }
  _on_exit_tree() { text_exit(this); super._on_exit_tree(); }
  // ---- layout
  _display_text() {
    let t = this._xl;
    if (this._uppercase) t = t.toUpperCase();
    if (this._vis_chars >= 0 && this._vc_behavior === TS.VC_CHARS_BEFORE_SHAPING) t = t.slice(0, this._vis_chars);
    return t;
  }
  /** Shapes and breaks the text for the current width (cached). */
  _layout() {
    const font = this._font();
    const fs = this._font_size();
    const st = this._style();
    const smin = st ? st.get_minimum_size() : new Vector2();
    const width = this._size_cache.x - smin.x;
    const txt = this._display_text();
    const key = `${txt}\u0001${font ? font._iid : 0}\u0001${fs}\u0001${width}\u0001${this._autowrap}\u0001${this._overrun}\u0001${this._max_lines}\u0001${this._lines_skipped}\u0001${this._clip}\u0001${this._line_spacing()}`;
    if (this._L && this._L_key === key) return this._L;
    this._L_key = key;
    const L = { font, fs, width, smin, lines: [], run: null, font_h: 0, min: new Vector2() };
    this._L = L;
    if (!font) return L;
    L.font_h = font.get_height(fs) + font.get_spacing(TS.SPACING_TOP) + font.get_spacing(TS.SPACING_BOTTOM);
    const run = shape_run(txt, font, fs);
    L.run = run;
    const flags = autowrap_flags(this._autowrap);
    const ranges = break_lines(run, this._autowrap === TS.AUTOWRAP_OFF ? -1 : width, flags, true);
    const sh = run.asc + run.desc;
    let asc = run.asc, desc = run.desc;
    if (sh < L.font_h) { const diff = L.font_h - sh; asc += diff / 2; desc += diff - diff / 2; }
    for (const r of ranges) {
      L.lines.push({ s: r[0], e: r[1], raw_e: r[3], w: run.px_width(r[0], r[1]), asc, desc, h: asc + desc, trim: null });
    }
    const ls = this._line_spacing();
    if (txt.length === 0) {
      L.min = new Vector2(1, L.font_h);
      L.empty = true;
    } else {
      let mw = 0;
      if (this._autowrap === TS.AUTOWRAP_OFF) for (const l of L.lines) mw = Math.max(mw, l.w);
      let n = L.lines.length - this._lines_skipped;
      if (this._max_lines >= 0 && n > this._max_lines) n = this._max_lines;
      let mh = 0;
      for (let i = 0; i < n; i++) mh += L.lines[i + this._lines_skipped].h + ls;
      if (n > 0) mh -= ls;
      L.min = new Vector2(mw, mh);
    }
    // Overrun trimming (after the minimum size, as Label::_shape).
    if (this._overrun !== TS.OVERRUN_NO_TRIMMING && L.lines.length) {
      if (this._autowrap !== TS.AUTOWRAP_OFF) {
        const vis = this._visible_lines(L);
        const hidden = vis > 0 && vis < L.lines.length;
        L.lines.forEach((l, i) => {
          if (i < vis - 1 || L.lines.length === 1) l.trim = overrun_trim(run, l.s, l.e, width, this._overrun, false);
          else if (i === vis - 1) l.trim = overrun_trim(run, l.s, l.e, width, this._overrun, hidden);
        });
      } else {
        for (const l of L.lines) l.trim = overrun_trim(run, l.s, l.e, width, this._overrun, false);
      }
      for (const l of L.lines) {
        if (l.trim && (l.trim.e < l.e || l.trim.ellipsis && l.trim.ell_w && run.span_width(l.s, l.e) > width)) {
          l.w = run.px_width(l.s, l.trim.e) + (l.trim.ellipsis ? Math.ceil(l.trim.ell_w) : 0);
        } else l.trim = null;
      }
    }
    return L;
  }
  _visible_lines(L) {
    const ls = this._line_spacing();
    let n = 0, total = 0;
    const avail = this._size_cache.y - L.smin.y + ls;
    for (let i = this._lines_skipped; i < L.lines.length; i++) {
      total += L.lines[i].h + ls;
      if (total > avail) break;
      n++;
    }
    if (this._max_lines >= 0 && n > this._max_lines) n = this._max_lines;
    return n;
  }
  _engine_min_size() {
    const L = this._layout();
    const st = L.smin;
    let mw = L.min.x, mh = Math.max(L.min.y, L.font_h);
    if (this._autowrap !== TS.AUTOWRAP_OFF) {
      return new Vector2(1 + st.x, ((this._clip || this._overrun !== TS.OVERRUN_NO_TRIMMING) ? 1 : mh) + st.y);
    }
    if (this._clip || this._overrun !== TS.OVERRUN_NO_TRIMMING) mw = 1;
    return new Vector2(mw + st.x, mh + st.y);
  }
  get_line_count() { return Math.max(1, this._layout().lines.length); }
  get_visible_line_count() { return this._visible_lines(this._layout()); }
  get_line_height(_line = -1) { const L = this._layout(); return L.lines.length ? Math.max(L.font_h, L.lines[0].h) : L.font_h; }
  _clip_rect() {
    if (this._clip || this._clip_contents) return [0, 0, this._size_cache.x, this._size_cache.y];
    return null;
  }
  /** Line placement shared by drawing and get_character_bounds. */
  _placements() {
    const L = this._layout();
    if (!L.run) return { L, rows: [] };
    const st = this._style();
    const ls = this._line_spacing();
    const size = this._size_cache;
    const vis = this._visible_lines(L);
    const last = Math.min(L.lines.length, vis + this._lines_skipped);
    let total = 0;
    for (let i = this._lines_skipped; i < last; i++) total += L.lines[i].h + ls;
    total += st ? st.get_margin(1) + st.get_margin(3) : 0;
    let vbegin = 0, vsep = 0;
    if (vis > 0) {
      if (this._valign === VERTICAL_ALIGNMENT_CENTER) vbegin = Math.trunc((size.y - (total - ls)) / 2);
      else if (this._valign === VERTICAL_ALIGNMENT_BOTTOM) vbegin = Math.trunc(size.y - (total - ls));
      else if (this._valign === VERTICAL_ALIGNMENT_FILL && vis > 1) vsep = Math.trunc((size.y - (total - ls)) / (vis - 1));
    }
    const off = st ? st.get_offset() : new Vector2();
    let y = off.y + vbegin;
    const rows = [];
    for (let i = this._lines_skipped; i < last; i++) {
      const l = L.lines[i];
      let x = 0;
      switch (this._halign) {
        case HORIZONTAL_ALIGNMENT_CENTER: x = Math.trunc(Math.trunc(size.x - l.w) / 2); break;
        case HORIZONTAL_ALIGNMENT_RIGHT: x = Math.trunc(size.x - (st ? st.get_margin(2) : 0) - l.w); break;
        default: x = off.x;
      }
      rows.push({ l, x, top: y, base: y + l.asc });
      y += l.h + vsep + ls;
    }
    return { L, rows };
  }
  _engine_draw() {
    const st = this._style();
    const size = this._size_cache;
    if (st) st.draw(this, new Rect2(0, 0, size.x, size.y));
    const { L, rows } = this._placements();
    if (!L.run || !rows.length) return;
    const run = L.run;
    const s = this._settings;
    const color = s ? s.font_color : this.get_theme_color('font_color');
    const ocolor = s ? s.outline_color : this.get_theme_color('font_outline_color');
    const osize = s ? s.outline_size : this.get_theme_constant('outline_size');
    const shcolor = s ? s.shadow_color : this.get_theme_color('font_shadow_color');
    const shoff = s ? s.shadow_offset : new Vector2(this.get_theme_constant('shadow_offset_x'), this.get_theme_constant('shadow_offset_y'));
    const shout = s ? s.shadow_size : this.get_theme_constant('shadow_outline_size');
    let chars_left = (this._vis_chars >= 0 && this._vc_behavior !== TS.VC_CHARS_BEFORE_SHAPING) ? this._vis_chars : Infinity;
    for (const row of rows) {
      const l = row.l;
      let e = l.trim ? l.trim.e : l.e;
      // visible characters after shaping: cut by character index
      if (chars_left !== Infinity) {
        const start_ch = run.clusters[l.s] ? run.clusters[l.s][0] : 0;
        let k = l.s;
        while (k < e && run.clusters[k][1] <= start_ch + chars_left) k++;
        chars_left -= Math.max(0, (run.clusters[e - 1] ? run.clusters[e - 1][1] : start_ch) - start_ch);
        e = k;
        if (chars_left < 0) chars_left = 0;
      }
      const t0 = run.clusters[l.s] ? run.clusters[l.s][0] : 0;
      const t1 = e > l.s ? run.clusters[e - 1][1] : t0;
      const txt = run.text.slice(t0, t1);
      const ell = l.trim && l.trim.ellipsis && e === l.trim.e ? l.trim.ell : '';
      const ell_x = row.x + run.span_width(l.s, e);
      if (shcolor.a > 0) {
        if (shout > 0) record_text(this, run.css, row.x + shoff.x, row.base + shoff.y, txt, shcolor, shout, run.skew, run.ls);
        record_text(this, run.css, row.x + shoff.x, row.base + shoff.y, txt, shcolor, 0, run.skew, run.ls);
      }
      if (osize > 0 && ocolor.a > 0) {
        record_text(this, run.css, row.x, row.base, txt, ocolor, osize, run.skew, run.ls);
        if (ell) record_text(this, run.css, ell_x, row.base, ell, ocolor, osize, run.skew, run.ls);
      }
      record_text(this, run.css, row.x, row.base, txt, color, 0, run.skew, run.ls);
      if (ell) record_text(this, run.css, ell_x, row.base, ell, color, 0, run.skew, run.ls);
    }
  }
  /** Rect of the character at `pos` in local coordinates (empty for trimmed spaces / out of range). */
  get_character_bounds(pos) {
    const { L, rows } = this._placements();
    if (!L.run) return new Rect2();
    const run = L.run;
    for (const row of rows) {
      const l = row.l;
      for (let i = l.s; i < (l.raw_e ?? l.e); i++) {
        const c = run.clusters[i];
        if (pos >= c[0] && pos < c[1]) {
          if (i >= l.e) {
            // a mandatory break keeps a zero-width rect at the line end; trimmed spaces have none
            return run.is_newline(i) ? new Rect2(row.x + run.px_x(l.s, l.e), row.top, 0, l.h) : new Rect2();
          }
          return new Rect2(row.x + run.px_x(l.s, i), row.top, run.px_x(l.s, i + 1) - run.px_x(l.s, i), l.h);
        }
      }
    }
    return new Rect2();
  }
}

// ------------------------------------------------------------------ Panel / ColorRect / TextureRect
export class Panel extends Control {
  static _theme_type = 'Panel';
  _engine_draw() {
    const st = this.get_theme_stylebox('panel');
    if (st) st.draw(this, new Rect2(0, 0, this._size_cache.x, this._size_cache.y));
  }
}

export class ColorRect extends Control {
  static _theme_type = 'ColorRect';
  constructor() { super(); this._color = new Color(1, 1, 1, 1); }
  get color() { return this._color.copy(); }
  set color(c) { this._color = ccopy(c); this.queue_redraw(); }
  set_color(c) { this.color = c; }
  get_color() { return this.color; }
  _engine_draw() {
    this._rec({ op: OP_RECT, x: 0, y: 0, wd: this._size_cache.x, ht: this._size_cache.y, c: this._color.copy(), f: true, w: -1, aa: false });
  }
}

export class TextureRect extends Control {
  static _theme_type = 'TextureRect';
  static EXPAND_KEEP_SIZE = 0; static EXPAND_IGNORE_SIZE = 1; static EXPAND_FIT_WIDTH = 2;
  static EXPAND_FIT_WIDTH_PROPORTIONAL = 3; static EXPAND_FIT_HEIGHT = 4; static EXPAND_FIT_HEIGHT_PROPORTIONAL = 5;
  static STRETCH_SCALE = 0; static STRETCH_TILE = 1; static STRETCH_KEEP = 2; static STRETCH_KEEP_CENTERED = 3;
  static STRETCH_KEEP_ASPECT = 4; static STRETCH_KEEP_ASPECT_CENTERED = 5; static STRETCH_KEEP_ASPECT_COVERED = 6;
  constructor() {
    super();
    this._mouse_filter = 1;
    this._texture = null;
    this._expand = 0;
    this._stretch_mode = 0;
    this._flip_h = false;
    this._flip_v = false;
  }
  get texture() { return this._texture; }
  set texture(t) {
    if (t === this._texture) return;
    this._texture = t || null;
    this.queue_redraw();
    this.update_minimum_size();
  }
  get expand_mode() { return this._expand; }
  set expand_mode(v) { this._expand = v | 0; this.update_minimum_size(); this.queue_redraw(); }
  get stretch_mode() { return this._stretch_mode; }
  set stretch_mode(v) { this._stretch_mode = v | 0; this.queue_redraw(); }
  get flip_h() { return this._flip_h; }
  set flip_h(v) { this._flip_h = !!v; this.queue_redraw(); }
  get flip_v() { return this._flip_v; }
  set flip_v(v) { this._flip_v = !!v; this.queue_redraw(); }
  set_texture(t) { this.texture = t; }
  get_texture() { return this._texture; }
  _engine_min_size() {
    const t = this._texture;
    if (!t) return new Vector2();
    const ts = t.get_size();
    switch (this._expand) {
      case 0: return ts;
      case 1: return new Vector2();
      case 2: return new Vector2(this._size_cache.y, 0);
      case 3: return new Vector2(this._size_cache.y * (ts.x / ts.y), 0);
      case 4: return new Vector2(0, this._size_cache.x);
      case 5: return new Vector2(0, this._size_cache.x * (ts.y / ts.x));
    }
    return new Vector2();
  }
  _engine_draw() {
    const t = this._texture;
    if (!t) return;
    const ts = t.get_size();
    if (ts.x <= 0 || ts.y <= 0) return;
    const S = this._size_cache;
    let size = S.copy(), ofs = new Vector2(), region = null, tile = false;
    switch (this._stretch_mode) {
      case 0: break;
      case 1: tile = true; break;
      case 2: size = ts; break;
      case 3: ofs = S.sub(ts).div(2); size = ts; break;
      case 4: case 5: {
        let tw = Math.trunc(ts.x * S.y / ts.y), th = Math.trunc(S.y);
        if (tw > S.x) { tw = Math.trunc(S.x); th = Math.trunc(ts.y * tw / ts.x); }
        if (this._stretch_mode === 5) ofs = new Vector2((S.x - tw) / 2, (S.y - th) / 2);
        size = new Vector2(tw, th);
        break;
      }
      case 6: {
        const sc = Math.max(S.x / ts.x, S.y / ts.y);
        const scaled = ts.mul(sc);
        region = new Rect2(scaled.sub(S).div(sc).abs().div(2), S.div(sc));
        break;
      }
    }
    if (this._flip_h) size = new Vector2(-size.x, size.y);
    if (this._flip_v) size = new Vector2(size.x, -size.y);
    // A negative size draws the texture mirrored inside the same rect (RenderingServer FLIP_H / FLIP_V).
    const d = [ofs.x, ofs.y, size.x, size.y];
    this._rec({ op: OP_TEXTURE, tex: t, d, s: region ? [region.position.x, region.position.y, region.size.x, region.size.y] : null,
      c: Color.WHITE, tile, tr: false });
  }
}

// ------------------------------------------------------------------ BaseButton
export class BaseButton extends Control {
  static _theme_type = 'BaseButton';
  static DRAW_NORMAL = 0; static DRAW_PRESSED = 1; static DRAW_HOVER = 2; static DRAW_DISABLED = 3; static DRAW_HOVER_PRESSED = 4;
  static ACTION_MODE_BUTTON_PRESS = 0; static ACTION_MODE_BUTTON_RELEASE = 1;
  constructor() {
    super();
    this.add_signals('pressed', 'button_up', 'button_down', 'toggled');
    this.focus_mode = 2;
    this._st = { pressed: false, hovering: false, press_attempt: false, pressing_inside: false, disabled: false };
    this._toggle_mode = false;
    this.action_mode = 1;
    this.button_mask = 1;
    this.keep_pressed_outside = false;
    this.shortcut = null;
    this.shortcut_feedback = true;
    this.shortcut_in_tooltip = true;
    this.button_group = null;
  }
  get disabled() { return this._st.disabled; }
  set disabled(v) {
    v = !!v;
    if (this._st.disabled === v) return;
    this._st.disabled = v;
    if (v) {
      if (!this._toggle_mode) this._st.pressed = false;
      this._st.press_attempt = false;
      this._st.pressing_inside = false;
    }
    this.queue_redraw();
  }
  set_disabled(v) { this.disabled = v; }
  is_disabled() { return this._st.disabled; }
  get toggle_mode() { return this._toggle_mode; }
  set toggle_mode(v) { this._toggle_mode = !!v; if (!v) this._st.pressed = false; this.queue_redraw(); }
  set_toggle_mode(v) { this.toggle_mode = v; }
  is_toggle_mode() { return this._toggle_mode; }
  get button_pressed() { return this._toggle_mode ? this._st.pressed : this._st.press_attempt; }
  set button_pressed(v) {
    if (!this._toggle_mode) return;
    v = !!v;
    if (this._st.pressed === v) return;
    this._st.pressed = v;
    this._unpress_group();
    this._do_toggled(v);
    this.queue_redraw();
  }
  set_pressed(v) { this.button_pressed = v; }
  set_pressed_no_signal(v) { if (!this._toggle_mode) return; this._st.pressed = !!v; this.queue_redraw(); }
  is_pressed() { return this._toggle_mode ? this._st.pressed : this._st.press_attempt; }
  is_hovered() { return this._st.hovering; }
  get_draw_mode() {
    const st = this._st;
    if (st.disabled) return 3;
    if (!st.press_attempt && st.hovering) return st.pressed ? 4 : 2;
    let pressing;
    if (st.press_attempt) {
      pressing = st.pressing_inside || this.keep_pressed_outside;
      if (st.pressed) pressing = !pressing;
    } else pressing = st.pressed;
    return pressing ? 1 : 0;
  }
  _unpress_group() {
    const g = this.button_group;
    if (!g || !this._toggle_mode || !g.get_buttons) return;
    for (const b of g.get_buttons()) if (b !== this && b._st) { b._st.pressed = false; b.queue_redraw(); }
  }
  _do_pressed() {
    if (this._pressed) { try { this._pressed(); } catch (e) { console.error(e); } }
    this.pressed.emit();
  }
  _do_toggled(on) {
    if (this._toggled) { try { this._toggled(on); } catch (e) { console.error(e); } }
    this.toggled.emit(on);
  }
  _engine_notification(what) {
    const st = this._st;
    if (what === NOTIFICATION_MOUSE_ENTER) { st.hovering = true; this.queue_redraw(); }
    else if (what === NOTIFICATION_MOUSE_EXIT) { st.hovering = false; this.queue_redraw(); }
    else if (what === NOTIFICATION_SCROLL_BEGIN) {
      if (st.press_attempt) { st.press_attempt = false; st.pressing_inside = false; this.queue_redraw(); }
    } else if (what === NOTIFICATION_VISIBILITY_CHANGED) {
      if (!this.is_visible_in_tree()) {
        if (!this._toggle_mode) st.pressed = false;
        st.hovering = false; st.press_attempt = false; st.pressing_inside = false;
      }
    }
  }
  _on_exit_tree() {
    const st = this._st;
    if (!this._toggle_mode) st.pressed = false;
    st.hovering = false; st.press_attempt = false; st.pressing_inside = false;
    super._on_exit_tree();
  }
  _engine_gui_input(ev) {
    if (this._st.disabled) return;
    const t = ev._gd_type;
    const mb = t === 'mb' ? ev : null;
    const masked = mb && (this.button_mask & (1 << (mb.button_index - 1))) !== 0;
    if (masked) { this._on_action_event(ev); return; }
    if (t === 'mm' && this._st.press_attempt) {
      const last = this._st.pressing_inside;
      this._st.pressing_inside = this.has_point(ev.position);
      if (last !== this._st.pressing_inside) this.queue_redraw();
    }
  }
  _on_action_event(ev) {
    const st = this._st;
    const mb = ev._gd_type === 'mb' ? ev : null;
    if (ev.pressed && (!mb || st.hovering)) {
      st.press_attempt = true;
      st.pressing_inside = true;
      this.button_down.emit();
    }
    if (st.press_attempt && st.pressing_inside) {
      if (this._toggle_mode) {
        const p = ev.pressed;
        if ((p && this.action_mode === 0) || (!p && this.action_mode === 1)) {
          if (this.action_mode === 0) { st.press_attempt = false; st.pressing_inside = false; }
          st.pressed = !st.pressed;
          this._unpress_group();
          this._do_toggled(st.pressed);
          this._do_pressed();
        }
      } else if ((ev.pressed && this.action_mode === 0) || (!ev.pressed && this.action_mode === 1)) {
        this._do_pressed();
      }
    }
    if (!ev.pressed) {
      if (mb && !this.has_point(mb.position)) st.hovering = false;
      st.press_attempt = false;
      st.pressing_inside = false;
      this.button_up.emit();
    }
    this.queue_redraw();
  }
}

// ------------------------------------------------------------------ Button
export class Button extends BaseButton {
  static _theme_type = 'Button';
  constructor(text = '') {
    super();
    this._text = '';
    this._xl = '';
    this._flat = false;
    this._icon = null;
    this._alignment = HORIZONTAL_ALIGNMENT_CENTER;
    this.icon_alignment = 0;
    this.vertical_icon_alignment = 1;
    this.expand_icon = false;
    this._clip_text = false;
    this._overrun = 0;
    this._autowrap = 0;
    this.language = '';
    this.text_direction = 0;
    if (text) this.text = text;
  }
  get text() { return this._text; }
  set text(t) { t = String(t ?? ''); if (t === this._text) return; this._text = t; this._retranslate(); }
  set_text(t) { this.text = t; }
  get_text() { return this._text; }
  _retranslate() { this._xl = this.can_auto_translate() ? this.tr(this._text) : this._text; this.queue_redraw(); this.update_minimum_size(); }
  get flat() { return this._flat; }
  set flat(v) { this._flat = !!v; this.queue_redraw(); }
  get icon() { return this._icon; }
  set icon(t) { this._icon = t || null; this.queue_redraw(); this.update_minimum_size(); }
  get alignment() { return this._alignment; }
  set alignment(v) { this._alignment = v | 0; this.queue_redraw(); }
  get clip_text() { return this._clip_text; }
  set clip_text(v) { this._clip_text = !!v; this.queue_redraw(); this.update_minimum_size(); }
  get text_overrun_behavior() { return this._overrun; }
  set text_overrun_behavior(v) { this._overrun = v | 0; this.queue_redraw(); this.update_minimum_size(); }
  get autowrap_mode() { return this._autowrap; }
  set autowrap_mode(v) { this._autowrap = v | 0; this.queue_redraw(); this.update_minimum_size(); }
  _engine_notification(what) {
    super._engine_notification(what);
    if (what === NOTIFICATION_TRANSLATION_CHANGED) this._retranslate();
  }
  _on_enter_tree() { this._xl = this.can_auto_translate() ? this.tr(this._text) : this._text; super._on_enter_tree(); text_enter(this); }
  _on_exit_tree() { text_exit(this); super._on_exit_tree(); }
  _text_font_reloaded() { this.update_minimum_size(); this.queue_redraw(); }
  _cur_style() {
    switch (this.get_draw_mode()) {
      case 1: return this.get_theme_stylebox('pressed');
      case 2: return this.get_theme_stylebox('hover');
      case 3: return this.get_theme_stylebox('disabled');
      case 4: return this.has_theme_stylebox('hover_pressed') ? this.get_theme_stylebox('hover_pressed') : this.get_theme_stylebox('pressed');
      default: return this.get_theme_stylebox('normal');
    }
  }
  _engine_min_size() {
    let mw = 0, mh = 0;
    if (this._xl) {
      const run = shape_run(this._xl.replace(/\n/g, ''), this.get_theme_font('font'), this.get_theme_font_size('font_size'));
      mw = run.px_width(0, run.clusters.length);
      mh = run.asc + run.desc;
      if (this._clip_text || this._overrun !== 0 || this._autowrap !== 0) mw = 0;
      mh = Math.max(this.get_theme_font('font').get_height(this.get_theme_font_size('font_size')), mh);
    }
    if (this._icon && !this.expand_icon) {
      const is = this._icon.get_size();
      mh = Math.max(mh, is.y);
      mw += is.x + (this._xl ? this.get_theme_constant('h_separation') : 0);
    }
    const st = this._cur_style();
    const sm = st ? st.get_minimum_size() : new Vector2();
    return new Vector2(Math.ceil(mw + sm.x), Math.ceil(mh + sm.y));
  }
  _engine_draw() {
    const size = this._size_cache;
    const st = this._cur_style();
    if (!this._flat && st) st.draw(this, new Rect2(0, 0, size.x, size.y));
    const mode = this.get_draw_mode();
    const cname = ['font_color', 'font_pressed_color', 'font_hover_color', 'font_disabled_color', 'font_hover_pressed_color'][mode];
    const color = this.get_theme_color(cname);
    const sm = st ? st.get_minimum_size() : new Vector2();
    const so = st ? st.get_offset() : new Vector2();
    let content_x = so.x, content_w = size.x - sm.x;
    if (this._icon) {
      const is = this._icon.get_size();
      const ix = so.x, iy = so.y + Math.floor((size.y - sm.y - is.y) / 2);
      const icol = this.get_theme_color(['icon_normal_color', 'icon_pressed_color', 'icon_hover_color', 'icon_disabled_color', 'icon_hover_pressed_color'][mode]);
      this._rec({ op: OP_TEXTURE, tex: this._icon, d: [ix, iy, is.x, is.y], s: null, c: icol, tile: false, tr: false });
      content_x += is.x + this.get_theme_constant('h_separation');
      content_w -= is.x + this.get_theme_constant('h_separation');
    }
    if (!this._xl) return;
    const font = this.get_theme_font('font');
    const fs = this.get_theme_font_size('font_size');
    const run = shape_run(this._xl.replace(/\n/g, ' '), font, fs);
    let e = run.clusters.length;
    let ell = '', ell_w = 0;
    if (this._overrun !== 0) {
      const tr = overrun_trim(run, 0, e, content_w, this._overrun);
      if (tr.e < e) { e = tr.e; if (tr.ellipsis) { ell = tr.ell; ell_w = tr.ell_w; } }
    }
    const tw = run.px_width(0, e) + Math.ceil(ell_w);
    let x = content_x;
    if (this._alignment === HORIZONTAL_ALIGNMENT_CENTER) x += Math.max(0, Math.floor((content_w - tw) / 2));
    else if (this._alignment === HORIZONTAL_ALIGNMENT_RIGHT) x += Math.max(0, content_w - tw);
    const th = run.asc + run.desc;
    const y = so.y + (size.y - sm.y - th) / 2 + run.asc;
    const txt = run.text.slice(0, e > 0 ? run.clusters[e - 1][1] : 0);
    const osize = this.get_theme_constant('outline_size');
    const ocol = this.get_theme_color('font_outline_color');
    if (osize > 0 && ocol.a > 0) record_text(this, run.css, x, y, txt + ell, ocol, osize, run.skew, run.ls);
    record_text(this, run.css, x, y, txt + ell, color, 0, run.skew, run.ls);
  }
  _clip_rect() {
    if (this._clip_text || this._clip_contents) return [0, 0, this._size_cache.x, this._size_cache.y];
    return null;
  }
}

// ------------------------------------------------------------------ LinkButton
export class LinkButton extends BaseButton {
  static _theme_type = 'LinkButton';
  static UNDERLINE_MODE_ALWAYS = 0; static UNDERLINE_MODE_ON_HOVER = 1; static UNDERLINE_MODE_NEVER = 2;
  constructor() {
    super();
    this.focus_mode = 3;
    this._mouse_filter = 0;
    this.mouse_default_cursor_shape = 2;
    this._text = '';
    this._xl = '';
    this._underline = 0;
    this.uri = '';
    this.language = '';
    this.text_direction = 0;
  }
  get text() { return this._text; }
  set text(t) { t = String(t ?? ''); if (t === this._text) return; this._text = t; this._retranslate(); }
  _retranslate() { this._xl = this.can_auto_translate() ? this.tr(this._text) : this._text; this.queue_redraw(); this.update_minimum_size(); }
  get underline() { return this._underline; }
  set underline(v) { this._underline = v | 0; this.queue_redraw(); }
  _engine_notification(what) {
    super._engine_notification(what);
    if (what === NOTIFICATION_TRANSLATION_CHANGED) this._retranslate();
  }
  _on_enter_tree() { this._xl = this.can_auto_translate() ? this.tr(this._text) : this._text; super._on_enter_tree(); text_enter(this); }
  _on_exit_tree() { text_exit(this); super._on_exit_tree(); }
  _text_font_reloaded() { this.update_minimum_size(); this.queue_redraw(); }
  _run() { return shape_run(this._xl, this.get_theme_font('font'), this.get_theme_font_size('font_size')); }
  _engine_min_size() {
    if (!this._xl) return new Vector2();
    const run = this._run();
    return new Vector2(run.px_width(0, run.clusters.length), run.asc + run.desc);
  }
  _do_pressed() {
    super._do_pressed();
    if (this.uri && LinkButton.open_uri) LinkButton.open_uri(this.uri);
  }
  _engine_draw() {
    if (!this._xl) return;
    const mode = this.get_draw_mode();
    const cname = ['font_color', 'font_pressed_color', 'font_hover_color', 'font_disabled_color', 'font_hover_pressed_color'][mode];
    const color = this.get_theme_color(cname);
    const run = this._run();
    const osize = this.get_theme_constant('outline_size');
    const ocol = this.get_theme_color('font_outline_color');
    if (osize > 0 && ocol.a > 0) record_text(this, run.css, 0, run.asc, run.text, ocol, osize, run.skew, run.ls);
    record_text(this, run.css, 0, run.asc, run.text, color, 0, run.skew, run.ls);
    const show = this._underline === 0 || (this._underline === 1 && (mode === 2 || mode === 4));
    if (show) {
      const font = this.get_theme_font('font');
      const fs = this.get_theme_font_size('font_size');
      const th = font.get_underline_thickness(fs);
      const y = run.asc + this.get_theme_constant('underline_spacing') + th * 0.5;
      this._rec({ op: OP_LINE, p: [0, y, this._size_cache.x, y], c: color, w: th, aa: false });
    }
  }
}
LinkButton.open_uri = null;  // platform hook (OS.shell_open)

// ------------------------------------------------------------------ RichTextLabel
const BB_SIMPLE = new Set(['b', 'i', 'u', 's', 'center', 'left', 'right', 'fill', 'code']);
/** BBCode -> [{text, bold, italic, under, strike, color, size, align, url}] (newlines kept in text). */
export function parse_bbcode(src) {
  const out = [];
  const stack = [];
  const top = () => {
    const s = { bold: false, italic: false, under: false, strike: false, color: null, size: 0, align: -1, url: null, mono: false };
    for (const f of stack) {
      if (f.tag === 'b') s.bold = true;
      else if (f.tag === 'i') s.italic = true;
      else if (f.tag === 'u') s.under = true;
      else if (f.tag === 's') s.strike = true;
      else if (f.tag === 'code') s.mono = true;
      else if (f.tag === 'color') s.color = f.color;
      else if (f.tag === 'font_size') s.size = f.size;
      else if (f.tag === 'center') s.align = 1;
      else if (f.tag === 'right') s.align = 2;
      else if (f.tag === 'left') s.align = 0;
      else if (f.tag === 'fill') s.align = 3;
      else if (f.tag === 'url') s.url = f.url;
    }
    return s;
  };
  let buf = '';
  const flush = () => { if (buf) { out.push(Object.assign({ text: buf }, top())); buf = ''; } };
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch !== '[') { buf += ch; i++; continue; }
    const j = src.indexOf(']', i);
    if (j < 0) { buf += src.slice(i); break; }
    const tag = src.slice(i + 1, j);
    const lower = tag.toLowerCase();
    if (lower === 'lb') { buf += '['; i = j + 1; continue; }
    if (lower === 'rb') { buf += ']'; i = j + 1; continue; }
    if (tag.startsWith('/')) {
      const name = tag.slice(1).toLowerCase();
      const k = stack.map(f => f.tag).lastIndexOf(name);
      if (k >= 0) { flush(); stack.splice(k); i = j + 1; continue; }
      buf += src.slice(i, j + 1); i = j + 1; continue;
    }
    const eq = tag.indexOf('=');
    const name = (eq >= 0 ? tag.slice(0, eq) : tag.split(' ')[0]).toLowerCase();
    const val = eq >= 0 ? tag.slice(eq + 1) : '';
    if (BB_SIMPLE.has(name) && eq < 0) { flush(); stack.push({ tag: name }); i = j + 1; continue; }
    if (name === 'color' && val) {
      const c = Color.from_string(val.replace(/^"|"$/g, ''), null);
      if (c) { flush(); stack.push({ tag: 'color', color: c }); i = j + 1; continue; }
    }
    if (name === 'font_size' && val) { flush(); stack.push({ tag: 'font_size', size: parseInt(val, 10) || 0 }); i = j + 1; continue; }
    if (name === 'url') { flush(); stack.push({ tag: 'url', url: val }); i = j + 1; continue; }
    if (['outline_size', 'outline_color', 'bgcolor', 'fgcolor', 'font', 'p', 'indent', 'wave', 'shake', 'rainbow', 'tornado', 'fade', 'hint', 'opentype_features', 'lang'].includes(name)) {
      flush(); stack.push({ tag: name }); i = j + 1; continue;
    }
    buf += src.slice(i, j + 1);
    i = j + 1;
  }
  flush();
  return out;
}

export class RichTextLabel extends Control {
  static _theme_type = 'RichTextLabel';
  constructor(text = '') {
    super();
    this.add_signals('meta_clicked', 'meta_hover_started', 'meta_hover_ended', 'finished');
    this.focus_mode = 3;
    this._clip_contents = true;
    this._text = '';
    this._bbcode = false;
    this._items = [];      // parsed spans
    this._fit = false;
    this.scroll_active = true;
    this.scroll_following = false;
    this._autowrap = TS.AUTOWRAP_WORD_SMART;
    this._vis_chars = -1;
    this._vis_ratio = 1;
    this._vc_behavior = TS.VC_CHARS_BEFORE_SHAPING;
    this.horizontal_alignment = 0;
    this.vertical_alignment = 0;
    this.justification_flags = 163;
    this.tab_size = 4;
    this.selection_enabled = false;
    this.context_menu_enabled = false;
    this.meta_underlined = true;
    this.hint_underlined = true;
    this.threaded = false;
    this.language = '';
    this.text_direction = 0;
    this._stack = [];
    this._L = null;
    this._L_key = '';
    if (text) this.text = text;
  }
  get text() { return this._text; }
  set text(t) {
    t = String(t ?? '');
    if (t === this._text && this._items.length) return;
    this._text = t;
    this._rebuild();
  }
  get bbcode_enabled() { return this._bbcode; }
  set bbcode_enabled(v) { this._bbcode = !!v; this._rebuild(); }
  get fit_content() { return this._fit; }
  set fit_content(v) { this._fit = !!v; this.update_minimum_size(); }
  get autowrap_mode() { return this._autowrap; }
  set autowrap_mode(v) { this._autowrap = v | 0; this._invalidate(); }
  get visible_characters() { return this._vis_chars; }
  set visible_characters(v) {
    v = v | 0;
    if (v === this._vis_chars) return;
    this._vis_chars = v;
    const total = this.get_total_character_count();
    this._vis_ratio = v < 0 || total === 0 ? 1 : Math.min(1, v / total);
    if (this._vc_behavior === TS.VC_CHARS_BEFORE_SHAPING) this._invalidate(); else this.queue_redraw();
  }
  get visible_ratio() { return this._vis_ratio; }
  set visible_ratio(r) {
    r = +r;
    if (r >= 1) { this._vis_chars = -1; this._vis_ratio = 1; }
    else { this._vis_chars = Math.trunc(this.get_total_character_count() * r); this._vis_ratio = r; }
    if (this._vc_behavior === TS.VC_CHARS_BEFORE_SHAPING) this._invalidate(); else this.queue_redraw();
  }
  get visible_characters_behavior() { return this._vc_behavior; }
  set visible_characters_behavior(v) { this._vc_behavior = v | 0; this._invalidate(); }
  _invalidate() { this._L = null; this.queue_redraw(); this.update_minimum_size(); }
  _rebuild() {
    const src = this.can_auto_translate() && this._tree ? this.tr(this._text) : this._text;
    this._items = this._bbcode ? parse_bbcode(src) : [{ text: src, bold: false, italic: false, color: null, size: 0, align: -1 }];
    this._stack = [];
    this._invalidate();
  }
  // ---- push API (append-style building)
  clear() { this._items = []; this._stack = []; this._text = ''; this._invalidate(); }
  _style_now() {
    const s = { bold: false, italic: false, under: false, strike: false, color: null, size: 0, align: -1, url: null };
    for (const f of this._stack) Object.assign(s, f);
    return s;
  }
  add_text(t) { this._items.push(Object.assign({ text: String(t) }, this._style_now())); this._invalidate(); }
  append_text(bb) {
    const base = this._style_now();
    for (const it of parse_bbcode(String(bb))) {
      const m = Object.assign({}, base, it);
      if (base.bold) m.bold = true;
      if (base.italic) m.italic = true;
      if (!it.color && base.color) m.color = base.color;
      this._items.push(m);
    }
    this._text += String(bb);
    this._invalidate();
  }
  parse_bbcode(bb) { this.clear(); this.append_text(bb); }
  newline() { this.add_text('\n'); }
  push_bold() { this._stack.push({ bold: true }); }
  push_italics() { this._stack.push({ italic: true }); }
  push_bold_italics() { this._stack.push({ bold: true, italic: true }); }
  push_normal() { this._stack.push({ bold: false, italic: false }); }
  push_color(c) { this._stack.push({ color: ccopy(c) }); }
  push_font_size(s) { this._stack.push({ size: s | 0 }); }
  push_underline() { this._stack.push({ under: true }); }
  push_strikethrough() { this._stack.push({ strike: true }); }
  push_paragraph(align) { this._stack.push({ align }); }
  push_meta(data) { this._stack.push({ url: data }); }
  push_font(_f, size = 0) { this._stack.push(size ? { size } : {}); }
  push_outline_size() { this._stack.push({}); }
  push_outline_color() { this._stack.push({}); }
  pop() { this._stack.pop(); }
  pop_all() { this._stack = []; }
  add_image() {}
  get_parsed_text() { return this._items.map(i => i.text).join(''); }
  get_total_character_count() { return this.get_parsed_text().length; }
  is_ready() { return true; }
  is_finished() { return true; }
  scroll_to_line() {}
  scroll_to_paragraph() {}
  get_v_scroll_bar() { return null; }
  _engine_notification(what) {
    if (what === NOTIFICATION_RESIZED) this._L = null;
    else if (what === NOTIFICATION_TRANSLATION_CHANGED && this._text) this._rebuild();
  }
  _engine_theme_changed() { this._L = null; }
  _text_font_reloaded() { this._invalidate(); }
  _on_enter_tree() { super._on_enter_tree(); text_enter(this); if (this._text && this.can_auto_translate()) this._rebuild(); }
  _on_exit_tree() { text_exit(this); super._on_exit_tree(); }
  _style() { return this.get_theme_stylebox('normal'); }
  _seg_font(it) {
    if (it.bold && it.italic) return this.get_theme_font('bold_italics_font');
    if (it.bold) return this.get_theme_font('bold_font');
    if (it.italic) return this.get_theme_font('italics_font');
    if (it.mono) return this.get_theme_font('mono_font');
    return this.get_theme_font('normal_font');
  }
  _seg_size(it) {
    if (it.size) return it.size;
    if (it.bold && it.italic) return this.get_theme_font_size('bold_italics_font_size');
    if (it.bold) return this.get_theme_font_size('bold_font_size');
    if (it.italic) return this.get_theme_font_size('italics_font_size');
    if (it.mono) return this.get_theme_font_size('mono_font_size');
    return this.get_theme_font_size('normal_font_size');
  }
  _layout() {
    const st = this._style();
    const sm = st ? st.get_minimum_size() : new Vector2();
    const width = this._size_cache.x - sm.x;
    const sep = this.get_theme_constant('line_separation');
    let items = this._items;
    if (this._vis_chars >= 0 && this._vc_behavior === TS.VC_CHARS_BEFORE_SHAPING) {
      let left = this._vis_chars;
      items = [];
      for (const it of this._items) {
        if (left <= 0) break;
        items.push(Object.assign({}, it, { text: it.text.slice(0, left) }));
        left -= it.text.length;
      }
    }
    const key = `${width}|${sep}|${this._autowrap}|${items.map(i => i.text + (i.bold ? 'b' : '') + (i.italic ? 'i' : '') + (i.size || '')).join('\u0001')}`;
    if (this._L && this._L_key === key) return this._L;
    this._L_key = key;
    const L = { lines: [], content_h: 0, content_w: 0, sm, sep };
    this._L = L;
    // Paragraphs: split segments at newlines.
    const paras = [[]];
    for (const it of items) {
      const parts = it.text.split('\n');
      parts.forEach((p, k) => {
        if (k > 0) paras.push([]);
        if (p) paras[paras.length - 1].push(Object.assign({}, it, { text: p, font: this._seg_font(it), size: this._seg_size(it) }));
      });
    }
    const flags = autowrap_flags(this._autowrap);
    let y = 0, char_base = 0;
    paras.forEach((segs, pi) => {
      if (!segs.length) {
        const f = this.get_theme_font('normal_font'), fs = this.get_theme_font_size('normal_font_size');
        const r = shape_run('', f, fs);
        L.lines.push({ mr: null, s: 0, e: 0, y, asc: r.asc, h: r.asc + r.desc, w: 0, align: 0, char0: char_base });
        y += r.asc + r.desc + sep;
      } else {
        const mr = new MultiRun(segs);
        const ranges = break_lines(mr, this._autowrap === TS.AUTOWRAP_OFF ? -1 : width, flags, true);
        for (const [s, e] of ranges) {
          const m = mr.metrics(s, e);
          const w = mr.px_width(s, e);
          L.lines.push({ mr, s, e, y, asc: m.asc, h: m.asc + m.desc, w, align: segs[0].align, char0: char_base });
          L.content_w = Math.max(L.content_w, w);
          y += m.asc + m.desc + sep;
        }
        char_base += mr.text.length;
      }
      char_base += pi < paras.length - 1 ? 1 : 0;
    });
    const last = L.lines[L.lines.length - 1];
    L.content_h = last ? last.y + last.h + Math.max(sep, 0) : 0;
    return L;
  }
  get_content_height() { return Math.round(this._layout().content_h); }
  get_content_width() { return Math.round(this._layout().content_w); }
  get_line_count() { return this._layout().lines.length; }
  get_visible_line_count() {
    const L = this._layout();
    const h = this._size_cache.y - L.sm.y;
    return L.lines.filter(l => l.y + l.h <= h + 0.5).length;
  }
  get_line_offset(i) { const l = this._layout().lines[i]; return l ? l.y : 0; }
  get_paragraph_count() { return this.get_parsed_text().split('\n').length; }
  _engine_min_size() {
    const st = this._style();
    const sm = st ? st.get_minimum_size() : new Vector2();
    let mw = 0, mh = 0;
    if (this._fit) { const L = this._layout(); mw = L.content_w; mh = L.content_h; }
    if (this._autowrap !== TS.AUTOWRAP_OFF) return new Vector2(1 + sm.x, mh + sm.y);
    return new Vector2(mw + sm.x, mh + sm.y);
  }
  _engine_draw() {
    const st = this._style();
    const size = this._size_cache;
    if (st) st.draw(this, new Rect2(0, 0, size.x, size.y));
    const L = this._layout();
    const off = st ? st.get_offset() : new Vector2();
    const def = this.get_theme_color('default_color');
    const osize = this.get_theme_constant('outline_size');
    const ocol = this.get_theme_color('font_outline_color');
    const shcol = this.get_theme_color('font_shadow_color');
    const shoff = new Vector2(this.get_theme_constant('shadow_offset_x'), this.get_theme_constant('shadow_offset_y'));
    let chars_left = (this._vis_chars >= 0 && this._vc_behavior !== TS.VC_CHARS_BEFORE_SHAPING) ? this._vis_chars : Infinity;
    const cw = size.x - L.sm.x;
    for (const l of L.lines) {
      if (!l.mr || l.e <= l.s) continue;
      let x0 = off.x;
      const align = l.align >= 0 ? l.align : this.horizontal_alignment;
      if (align === 1) x0 += Math.floor((cw - l.w) / 2);
      else if (align === 2) x0 += cw - l.w;
      const base = off.y + l.y + l.asc;
      for (const p of l.mr.pieces(l.s, l.e)) {
        let txt = p.text;
        if (chars_left !== Infinity) {
          const start = l.char0 + l.mr.clusters[p.start][0];
          const allowed = this._vis_chars - start;
          if (allowed <= 0) txt = '';
          else if (allowed < txt.length) {
            // whole clusters only
            let cut = 0;
            for (const g of graphemes(txt)) { if (g[1] <= allowed) cut = g[1]; else break; }
            txt = txt.slice(0, cut);
          }
        }
        if (!txt) continue;
        const r = p.seg.run;
        const color = p.seg.color ? p.seg.color : def;
        const x = x0 + p.x;
        if (shcol.a > 0) record_text(this, r.css, x + shoff.x, base + shoff.y, txt, shcol, 0, r.skew, r.ls);
        if (osize > 0 && ocol.a > 0) record_text(this, r.css, x, base, txt, ocol, osize, r.skew, r.ls);
        record_text(this, r.css, x, base, txt, color, 0, r.skew, r.ls);
        if (p.seg.under || p.seg.strike) {
          const w = l.mr.span_width(p.start, p.end);
          const yy = p.seg.under ? base + 2 : base - r.asc * 0.35;
          this._rec({ op: OP_LINE, p: [x, yy, x + w, yy], c: color, w: 1, aa: false });
        }
      }
    }
  }
}

/** Minimal LabelSettings (font, size, colours, outline, shadow, line spacing). */
export class LabelSettings {
  constructor() {
    this.font = null;
    this.font_size = 16;
    this.font_color = new Color(1, 1, 1, 1);
    this.outline_size = 0;
    this.outline_color = new Color(1, 1, 1, 1);
    this.shadow_size = 1;
    this.shadow_color = new Color(0, 0, 0, 0);
    this.shadow_offset = new Vector2(1, 1);
    this.line_spacing = 3;
    this.paragraph_spacing = 0;
    this.changed = null;
  }
}
