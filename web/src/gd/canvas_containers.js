// Containers (Box / HBox / VBox / Margin / Center / Grid / Panel / Scroll),
// Range and the scroll bars. Sorting is deferred as in Godot (queue_sort ->
// call_deferred), so a child's rect is final after the next deferred flush.
// The algorithms are line-by-line ports of the Godot 4.7 C++ (integer
// truncation included): see tests/ref/ui_ref.json "containers".
import { Vector2, Rect2 } from './math.js';
import { call_deferred, is_instance_valid } from './object.js';
import { SceneTree } from './node.js';
import { Control, NOTIFICATION_RESIZED, NOTIFICATION_THEME_CHANGED, NOTIFICATION_SCROLL_BEGIN, NOTIFICATION_SCROLL_END } from './canvas_control.js';
import { NOTIFICATION_VISIBILITY_CHANGED } from './canvas_item.js';

export const NOTIFICATION_PRE_SORT_CHILDREN = 50, NOTIFICATION_SORT_CHILDREN = 51;
const SIZE_FILL = 1, SIZE_EXPAND = 2, SIZE_SHRINK_CENTER = 4, SIZE_SHRINK_END = 8;
const trunc = Math.trunc;

/** Touch-drag scrolling in ScrollContainer (Godot: DisplayServer.is_touchscreen_available()). */
export const scroll_settings = {
  touch_drag: typeof window !== 'undefined' && (('ontouchstart' in window) || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0)),
};

// ------------------------------------------------------------------ Container
export class Container extends Control {
  static _theme_type = 'Container';
  static NOTIFICATION_PRE_SORT_CHILDREN = NOTIFICATION_PRE_SORT_CHILDREN;
  static NOTIFICATION_SORT_CHILDREN = NOTIFICATION_SORT_CHILDREN;
  constructor() {
    super();
    this.add_signals('pre_sort_children', 'sort_children');
    this._is_container = true;
    this._pending_sort = false;
    this._mouse_filter = 1; // MOUSE_FILTER_PASS
  }
  _sortable(c) { return c && c.is_control && !c._top_level && c._visible; }
  _sortable_children() { return this._children.filter(c => this._sortable(c)); }
  _child_added(node) {
    super._child_added?.(node);
    if (!node.is_control) return;
    node.size_flags_changed.connect(this.cb('queue_sort'));
    node.minimum_size_changed.connect(this.cb('_child_minsize_changed'));
    node.visibility_changed.connect(this.cb('_child_minsize_changed'));
    this.update_minimum_size();
    this.queue_sort();
  }
  _child_removed(node) {
    super._child_removed?.(node);
    if (!node.is_control) return;
    const dis = (sig, name) => { if (sig.is_connected(this.cb(name))) sig.disconnect(this.cb(name)); };
    dis(node.size_flags_changed, 'queue_sort');
    dis(node.minimum_size_changed, '_child_minsize_changed');
    dis(node.visibility_changed, '_child_minsize_changed');
    this.update_minimum_size();
    this.queue_sort();
  }
  _child_moved(node) {
    super._child_moved?.(node);
    if (node.is_control) { this.update_minimum_size(); this.queue_sort(); }
  }
  _child_minsize_changed() { this.update_minimum_size(); this.queue_sort(); }
  queue_sort() {
    if (!this._tree || this._pending_sort) return;
    this._pending_sort = true;
    call_deferred(this.cb('_sort_children'));
  }
  _sort_children() {
    if (!this._tree) { this._pending_sort = false; return; }
    this._send_notification(NOTIFICATION_PRE_SORT_CHILDREN);
    this.pre_sort_children.emit();
    this._send_notification(NOTIFICATION_SORT_CHILDREN);
    this.sort_children.emit();
    this._pending_sort = false;
  }
  _engine_notification(what) {
    if (what === NOTIFICATION_RESIZED || what === NOTIFICATION_THEME_CHANGED) this.queue_sort();
    else if (what === NOTIFICATION_VISIBILITY_CHANGED && this.is_visible_in_tree()) this.queue_sort();
    else if (what === NOTIFICATION_SORT_CHILDREN) this._resort();
  }
  _resort() {}
  _on_enter_tree() {
    super._on_enter_tree();
    this._pending_sort = false;
    this.queue_sort();
  }
  fit_child_in_rect(child, rect) {
    const min = child.get_combined_minimum_size();
    let x = rect.position.x, y = rect.position.y, w = rect.size.x, h = rect.size.y;
    const fh = child._sf_h, fv = child._sf_v;
    if (!(fh & SIZE_FILL)) {
      w = min.x;
      if (fh & SIZE_SHRINK_END) x += rect.size.x - min.x;
      else if (fh & SIZE_SHRINK_CENTER) x += Math.floor((rect.size.x - min.x) / 2);
    }
    if (!(fv & SIZE_FILL)) {
      h = min.y;
      if (fv & SIZE_SHRINK_END) y += rect.size.y - min.y;
      else if (fv & SIZE_SHRINK_CENTER) y += Math.floor((rect.size.y - min.y) / 2);
    }
    child.set_rect(new Rect2(x, y, w, h));
    child.rotation = 0;
    child.scale = new Vector2(1, 1);
  }
  get_allowed_size_flags_horizontal() { return [0, 1, 2, 3, 4, 8]; }
  get_allowed_size_flags_vertical() { return [0, 1, 2, 3, 4, 8]; }
}

// ------------------------------------------------------------------ BoxContainer
export class BoxContainer extends Container {
  static _theme_type = 'BoxContainer';
  static ALIGNMENT_BEGIN = 0; static ALIGNMENT_CENTER = 1; static ALIGNMENT_END = 2;
  constructor(vertical = false) {
    super();
    this._vertical = !!vertical;
    this._alignment = 0;
  }
  get vertical() { return this._vertical; }
  set vertical(v) { this._vertical = !!v; this.update_minimum_size(); this.queue_sort(); }
  get alignment() { return this._alignment; }
  set alignment(v) { this._alignment = v | 0; this.queue_sort(); }
  set_alignment(v) { this.alignment = v; }
  get_alignment() { return this._alignment; }
  add_spacer(begin = false) {
    const c = new Control();
    c.mouse_filter = 2;
    if (this._vertical) c.size_flags_vertical = 3; else c.size_flags_horizontal = 3;
    this.add_child(c);
    if (begin) this.move_child(c, 0);
    return c;
  }
  _engine_min_size() {
    const sep = this.get_theme_constant('separation');
    let mw = 0, mh = 0, first = true;
    for (const c of this._children) {
      if (!this._sortable(c)) continue;
      const s = c.get_combined_minimum_size();
      const sw = trunc(s.x), sh = trunc(s.y);
      if (this._vertical) { if (sw > mw) mw = sw; mh += sh + (first ? 0 : sep); }
      else { if (sh > mh) mh = sh; mw += sw + (first ? 0 : sep); }
      first = false;
    }
    return new Vector2(mw, mh);
  }
  _resort() {
    const vertical = this._vertical;
    const sep = this.get_theme_constant('separation');
    const size = this._size_cache;
    let count = 0, stretch_min = 0, stretch_avail = 0, ratio_total = 0;
    const kids = [];
    for (const c of this._children) {
      if (!this._sortable(c)) continue;
      const s = c.get_combined_minimum_size();
      const msc = { c, min: vertical ? trunc(s.y) : trunc(s.x), will: false, final: 0 };
      stretch_min += msc.min;
      msc.will = vertical ? !!(c._sf_v & SIZE_EXPAND) : !!(c._sf_h & SIZE_EXPAND);
      if (msc.will) { stretch_avail += msc.min; ratio_total += c._stretch; }
      msc.final = msc.min;
      kids.push(msc);
      count++;
    }
    if (count === 0) return;
    const stretch_max = trunc((vertical ? size.y : size.x) - (count - 1) * sep);
    let stretch_diff = stretch_max - stretch_min;
    if (stretch_diff < 0) stretch_diff = 0;
    stretch_avail += stretch_diff;
    let has_stretched = false;
    while (ratio_total > 0) {
      has_stretched = true;
      let ok = true;
      let error = 0;
      for (const m of kids) {
        if (!m.will) continue;
        const fps = stretch_avail * m.c._stretch / ratio_total;
        error += fps - trunc(fps);
        if (fps < m.min) {
          m.will = false;
          ratio_total -= m.c._stretch;
          ok = false;
          stretch_avail -= m.min;
          m.final = m.min;
          break;
        } else {
          m.final = trunc(fps);
          if (error >= 1) { m.final += 1; error -= 1; }
        }
      }
      if (ok) break;
    }
    let ofs = 0;
    if (!has_stretched) {
      if (this._alignment === 1) ofs = trunc(stretch_diff / 2);
      else if (this._alignment === 2) ofs = stretch_diff;
    }
    let first = true, idx = 0;
    for (const m of kids) {
      if (first) first = false; else ofs += sep;
      const from = ofs;
      let to = ofs + m.final;
      if (m.will && idx === count - 1) to = trunc(vertical ? size.y : size.x);
      const sz = to - from;
      const r = vertical ? new Rect2(0, from, size.x, sz) : new Rect2(from, 0, sz, size.y);
      this.fit_child_in_rect(m.c, r);
      ofs = to;
      idx++;
    }
  }
}
export class HBoxContainer extends BoxContainer {
  static _theme_type = 'HBoxContainer';
  constructor() { super(false); }
}
export class VBoxContainer extends BoxContainer {
  static _theme_type = 'VBoxContainer';
  constructor() { super(true); }
}

// ------------------------------------------------------------------ MarginContainer
export class MarginContainer extends Container {
  static _theme_type = 'MarginContainer';
  _m() {
    return [this.get_theme_constant('margin_left'), this.get_theme_constant('margin_top'),
      this.get_theme_constant('margin_right'), this.get_theme_constant('margin_bottom')];
  }
  _engine_min_size() {
    let mw = 0, mh = 0;
    for (const c of this._children) {
      if (!this._sortable(c)) continue;
      const s = c.get_combined_minimum_size();
      mw = Math.max(mw, s.x); mh = Math.max(mh, s.y);
    }
    const m = this._m();
    return new Vector2(mw + m[0] + m[2], mh + m[1] + m[3]);
  }
  _resort() {
    const m = this._m();
    const s = this._size_cache;
    const r = new Rect2(m[0], m[1], s.x - (m[0] + m[2]), s.y - (m[1] + m[3]));
    for (const c of this._children) if (this._sortable(c)) this.fit_child_in_rect(c, r);
  }
}

// ------------------------------------------------------------------ CenterContainer
export class CenterContainer extends Container {
  static _theme_type = 'CenterContainer';
  constructor() { super(); this._use_top_left = false; }
  get use_top_left() { return this._use_top_left; }
  set use_top_left(v) { this._use_top_left = !!v; this.update_minimum_size(); this.queue_sort(); }
  _engine_min_size() {
    if (this._use_top_left) return new Vector2();
    let mw = 0, mh = 0;
    for (const c of this._children) {
      if (!this._sortable(c)) continue;
      const s = c.get_combined_minimum_size();
      mw = Math.max(mw, s.x); mh = Math.max(mh, s.y);
    }
    return new Vector2(mw, mh);
  }
  _resort() {
    for (const c of this._children) {
      if (!this._sortable(c)) continue;
      const min = c.get_combined_minimum_size();
      const ofs = this._use_top_left ? min.mul(-0.5).floor() : this._size_cache.sub(min).div(2).floor();
      this.fit_child_in_rect(c, new Rect2(ofs, min));
    }
  }
}

// ------------------------------------------------------------------ GridContainer
export class GridContainer extends Container {
  static _theme_type = 'GridContainer';
  constructor() { super(); this._columns = 1; }
  get columns() { return this._columns; }
  set columns(v) { this._columns = Math.max(1, v | 0); this.update_minimum_size(); this.queue_sort(); }
  _engine_min_size() {
    const cols = this._columns;
    const colw = new Map(), rowh = new Map();
    let max_row = 0, max_col = 0, i = 0;
    for (const c of this._children) {
      if (!this._sortable(c)) continue;
      const row = trunc(i / cols), col = i % cols;
      i++;
      const s = c.get_combined_minimum_size();
      colw.set(col, Math.max(colw.get(col) ?? 0, trunc(s.x)));
      rowh.set(row, Math.max(rowh.get(row) ?? 0, trunc(s.y)));
      max_col = Math.max(max_col, col); max_row = Math.max(max_row, row);
    }
    let w = 0, h = 0;
    for (const v of colw.values()) w += v;
    for (const v of rowh.values()) h += v;
    return new Vector2(w + this.get_theme_constant('h_separation') * max_col, h + this.get_theme_constant('v_separation') * max_row);
  }
  _resort() {
    const cols = this._columns;
    const hsep = this.get_theme_constant('h_separation'), vsep = this.get_theme_constant('v_separation');
    const colw = new Map(), rowh = new Map();
    const col_exp = new Set(), row_exp = new Set();
    const kids = this._children.filter(c => this._sortable(c));
    kids.forEach((c, i) => {
      const row = trunc(i / cols), col = i % cols;
      const s = c.get_combined_minimum_size();
      colw.set(col, Math.max(colw.get(col) ?? 0, trunc(s.x)));
      rowh.set(row, Math.max(rowh.get(row) ?? 0, trunc(s.y)));
      if (c._sf_h & SIZE_EXPAND) col_exp.add(col);
      if (c._sf_v & SIZE_EXPAND) row_exp.add(row);
    });
    const n = kids.length;
    const max_col = Math.min(n, cols);
    const max_row = Math.ceil(n / cols);
    for (let i = n; i < cols; i++) col_exp.add(i);
    let rw = this._size_cache.x, rh = this._size_cache.y;
    for (const [k, v] of colw) if (!col_exp.has(k)) rw -= v;
    for (const [k, v] of rowh) if (!row_exp.has(k)) rh -= v;
    rh -= vsep * Math.max(max_row - 1, 0);
    rw -= hsep * Math.max(max_col - 1, 0);
    const shrink = (exp, mins, remaining) => {
      let can = false;
      while (!can && exp.size > 0) {
        can = true;
        const list = [...exp].sort((a, b) => a - b);
        let max_i = list[0];
        for (const e of list) {
          if ((mins.get(e) ?? 0) > (mins.get(max_i) ?? 0)) max_i = e;
          if (can && remaining / exp.size < (mins.get(e) ?? 0)) can = false;
        }
        if (!can) { exp.delete(max_i); remaining -= mins.get(max_i) ?? 0; }
      }
      return remaining;
    };
    rw = shrink(col_exp, colw, rw);
    rh = shrink(row_exp, rowh, rh);
    let col_expand = 0, col_rem = 0, row_expand = 0, row_rem = 0;
    if (col_exp.size) { col_expand = trunc(rw / col_exp.size); col_rem = trunc(rw - col_exp.size * col_expand); }
    if (row_exp.size) { row_expand = trunc(rh / row_exp.size); row_rem = trunc(rh - row_exp.size * row_expand); }
    let col_rem_idx = 0, row_rem_idx = 0;
    for (let i = 0; i < max_col && col_rem > 0; i++) if (col_exp.has(i)) { col_rem_idx = i + 1; col_rem--; }
    for (let i = 0; i < max_row && row_rem > 0; i++) if (row_exp.has(i)) { row_rem_idx = i + 1; row_rem--; }
    let col_ofs = 0, row_ofs = 0;
    kids.forEach((c, i) => {
      const row = trunc(i / cols), col = i % cols;
      if (col === 0) {
        col_ofs = 0;
        if (row > 0) row_ofs += (row_exp.has(row - 1) ? row_expand : rowh.get(row - 1)) + vsep;
        if (row_exp.has(row - 1) && row - 1 < row_rem_idx) row_ofs += 1;
      }
      let sw = col_exp.has(col) ? col_expand : colw.get(col);
      let sh = row_exp.has(row) ? row_expand : rowh.get(row);
      if (col_exp.has(col) && col < col_rem_idx) sw++;
      if (row_exp.has(row) && row < row_rem_idx) sh++;
      this.fit_child_in_rect(c, new Rect2(col_ofs, row_ofs, sw, sh));
      col_ofs += sw + hsep;
    });
  }
}

// ------------------------------------------------------------------ PanelContainer
export class PanelContainer extends Container {
  static _theme_type = 'PanelContainer';
  constructor() { super(); this._mouse_filter = 0; }
  _engine_min_size() {
    let mw = 0, mh = 0;
    for (const c of this._children) {
      if (!this._sortable(c)) continue;
      const s = c.get_combined_minimum_size();
      mw = Math.max(mw, s.x); mh = Math.max(mh, s.y);
    }
    const st = this.get_theme_stylebox('panel');
    const sm = st ? st.get_minimum_size() : new Vector2();
    return new Vector2(mw + sm.x, mh + sm.y);
  }
  _resort() {
    const st = this.get_theme_stylebox('panel');
    let size = this._size_cache.copy(), ofs = new Vector2();
    if (st) { size = size.sub(st.get_minimum_size()); ofs = st.get_offset(); }
    for (const c of this._children) if (this._sortable(c)) this.fit_child_in_rect(c, new Rect2(ofs, size));
  }
  _engine_draw() {
    const st = this.get_theme_stylebox('panel');
    if (st) st.draw(this, new Rect2(0, 0, this._size_cache.x, this._size_cache.y));
  }
}

// ------------------------------------------------------------------ Range / ScrollBar
export class Range extends Control {
  static _theme_type = 'Range';
  constructor() {
    super();
    this.add_signals('value_changed', 'changed');
    this._min = 0; this._max = 100; this._step = 1; this._page = 0; this._val = 0;
    this.exp_edit = false;
    this.rounded = false;
    this.allow_greater = false;
    this.allow_lesser = false;
    this._sf_v = 0;
  }
  get min_value() { return this._min; }
  set min_value(v) { this._min = +v; this._clamp(); this.changed.emit(); }
  get max_value() { return this._max; }
  set max_value(v) { this._max = +v; this._clamp(); this.changed.emit(); }
  get step() { return this._step; }
  set step(v) { this._step = +v; this.changed.emit(); }
  get page() { return this._page; }
  set page(v) { this._page = +v; this._clamp(); this.changed.emit(); }
  get value() { return this._val; }
  set value(v) { this.set_value(v); }
  get ratio() { return this.get_as_ratio(); }
  set ratio(r) { this.set_as_ratio(r); }
  _fix(v) {
    if (!Number.isFinite(v)) return this._val;
    if (this._step > 0) v = Math.round((v - this._min) / this._step) * this._step + this._min;
    if (this.rounded) v = Math.round(v);
    if (!this.allow_greater && v > this._max - this._page) v = this._max - this._page;
    if (!this.allow_lesser && v < this._min) v = this._min;
    return v;
  }
  _clamp() { const v = this._fix(this._val); if (v !== this._val) { this._val = v; this._value_changed_internal(); this.value_changed.emit(v); } }
  set_value(v) {
    const nv = this._fix(+v);
    if (nv === this._val) return;
    this._val = nv;
    this._value_changed_internal();
    this.value_changed.emit(nv);
  }
  set_value_no_signal(v) { this._val = this._fix(+v); this.queue_redraw(); }
  _value_changed_internal() { this.queue_redraw(); }
  get_value() { return this._val; }
  get_min() { return this._min; }
  get_max() { return this._max; }
  get_page() { return this._page; }
  get_step() { return this._step; }
  set_min(v) { this.min_value = v; }
  set_max(v) { this.max_value = v; }
  set_page(v) { this.page = v; }
  set_step(v) { this.step = v; }
  get_as_ratio() {
    const span = this._max - this._min;
    if (span === 0) return 0;
    return Math.max(0, Math.min(1, (this._val - this._min) / span));
  }
  set_as_ratio(r) { this.set_value(this._min + (this._max - this._min) * r); }
  share() {}
  unshare() {}
}

export class ScrollBar extends Range {
  static _theme_type = 'ScrollBar';
  constructor(vertical = true) {
    super();
    this.add_signals('scrolling');
    this._vertical = vertical;
    this._step = 0;
    this.custom_step = -1;
  }
  scroll(amount) { this.set_value(this._val + amount); }
  scroll_to(v) { this.set_value(v); }
  _style(n) { return this.get_theme_stylebox(n); }
  _grabber_min() {
    const g = this._style('grabber');
    const m = g ? g.get_minimum_size() : new Vector2();
    return this._vertical ? m.y : m.x;
  }
  _engine_min_size() {
    const bg = this._style('scroll');
    const bm = bg ? bg.get_minimum_size() : new Vector2();
    return this._vertical ? new Vector2(bm.x, bm.y + this._grabber_min()) : new Vector2(bm.x + this._grabber_min(), bm.y);
  }
  get_area_size() {
    const bg = this._style('scroll');
    const bm = bg ? bg.get_minimum_size() : new Vector2();
    return (this._vertical ? this._size_cache.y - bm.y : this._size_cache.x - bm.x) - this._grabber_min();
  }
  get_grabber_size() {
    const range = this._max - this._min;
    if (range <= 0) return 0;
    const page = this._page > 0 ? this._page : 0;
    return page / range * this.get_area_size() + this._grabber_min();
  }
  _engine_draw() {
    const bg = this._style('scroll');
    const s = this._size_cache;
    if (bg) bg.draw(this, new Rect2(0, 0, s.x, s.y));
    const g = this._style('grabber');
    if (!g) return;
    const ofs = this.get_area_size() * this.get_as_ratio();
    if (this._vertical) g.draw(this, new Rect2(0, ofs + (bg ? bg.get_margin(1) : 0), s.x, this.get_grabber_size()));
    else g.draw(this, new Rect2(ofs + (bg ? bg.get_margin(0) : 0), 0, this.get_grabber_size(), s.y));
  }
}
export class VScrollBar extends ScrollBar {
  static _theme_type = 'VScrollBar';
  constructor() { super(true); this._sf_v = 1; this._sf_h = 0; }
}
export class HScrollBar extends ScrollBar {
  static _theme_type = 'HScrollBar';
  constructor() { super(false); this._sf_h = 1; this._sf_v = 0; }
}

// ------------------------------------------------------------------ ScrollContainer
export class ScrollContainer extends Container {
  static _theme_type = 'ScrollContainer';
  static SCROLL_MODE_DISABLED = 0; static SCROLL_MODE_AUTO = 1; static SCROLL_MODE_SHOW_ALWAYS = 2;
  static SCROLL_MODE_SHOW_NEVER = 3; static SCROLL_MODE_RESERVE = 4;
  constructor() {
    super();
    this.add_signals('scroll_started', 'scroll_ended');
    this._clip_contents = true;
    this._h_mode = 1;
    this._v_mode = 1;
    this.follow_focus = false;
    this.scroll_deadzone = 0;
    this.scroll_horizontal_custom_step = -1;
    this.scroll_vertical_custom_step = -1;
    this.draw_focus_border = false;
    this._largest = new Vector2();
    this._h = new HScrollBar();
    this._h.name = '_h_scroll';
    this._v = new VScrollBar();
    this._v.name = '_v_scroll';
    this.add_child(this._h, false, 1);
    this.add_child(this._v, false, 1);
    this._h.set_anchors_and_offsets_preset(12);
    this._v.set_anchors_and_offsets_preset(11);
    this._h.value_changed.connect(this.cb('_scroll_moved'));
    this._v.value_changed.connect(this.cb('_scroll_moved'));
    this._drag = { touching: false, deaccel: false, speed: new Vector2(), accum: new Vector2(), last_accum: new Vector2(),
      from: new Vector2(), beyond: false, since_motion: 0, connected: false };
  }
  get horizontal_scroll_mode() { return this._h_mode; }
  set horizontal_scroll_mode(m) { this._h_mode = m | 0; this.update_minimum_size(); this.queue_sort(); }
  get vertical_scroll_mode() { return this._v_mode; }
  set vertical_scroll_mode(m) { this._v_mode = m | 0; this.update_minimum_size(); this.queue_sort(); }
  get scroll_horizontal() { return Math.trunc(this._h._val); }
  set scroll_horizontal(v) { this._h.set_value(v); this._cancel_drag(); }
  get scroll_vertical() { return Math.trunc(this._v._val); }
  set scroll_vertical(v) { this._v.set_value(v); this._cancel_drag(); }
  set_h_scroll(v) { this.scroll_horizontal = v; }
  set_v_scroll(v) { this.scroll_vertical = v; }
  get_h_scroll() { return this.scroll_horizontal; }
  get_v_scroll() { return this.scroll_vertical; }
  get_h_scroll_bar() { return this._h; }
  get_v_scroll_bar() { return this._v; }
  _scroll_moved() { this.queue_sort(); }
  _sortable(c) { return super._sortable(c) && c !== this._h && c !== this._v; }
  _panel() { return this.get_theme_stylebox('panel'); }
  _engine_min_size() {
    let largest = new Vector2();
    for (const c of this._children) {
      if (!this._sortable(c)) continue;
      largest = largest.max(c.get_combined_minimum_size());
    }
    this._largest = largest;
    let mx = 0, my = 0;
    if (this._h_mode === 0) mx = Math.max(mx, largest.x);
    if (this._v_mode === 0) my = Math.max(my, largest.y);
    const hshow = this._h_mode === 2 || (this._h_mode === 1 && largest.x > mx);
    const vshow = this._v_mode === 2 || (this._v_mode === 1 && largest.y > my);
    if (hshow) my += this._h.get_minimum_size().y;
    if (vshow) mx += this._v.get_minimum_size().x;
    const pm = this._panel() ? this._panel().get_minimum_size() : new Vector2();
    return new Vector2(mx + pm.x, my + pm.y);
  }
  _update_scrollbars() {
    this.get_combined_minimum_size();
    let largest = new Vector2();
    for (const c of this._children) if (this._sortable(c)) largest = largest.max(c.get_combined_minimum_size());
    this._largest = largest;
    const pm = this._panel() ? this._panel().get_minimum_size() : new Vector2();
    const size = this._size_cache.sub(pm);
    const hmin = this._h.get_combined_minimum_size(), vmin = this._v.get_combined_minimum_size();
    this._h.visible = this._h_mode === 2 || (this._h_mode === 1 && largest.x > size.x);
    this._v.visible = this._v_mode === 2 || (this._v_mode === 1 && largest.y > size.y);
    this._h.max_value = largest.x;
    this._h.page = this._v.visible ? size.x - vmin.x : size.x;
    this._v.max_value = largest.y;
    this._v.page = this._h.visible ? size.y - hmin.y : size.y;
    this._h.set_anchor_and_offset(2, 1, this._v.visible ? -vmin.x : 0);
    this._v.set_anchor_and_offset(3, 1, this._h.visible ? -hmin.y : 0);
  }
  _resort() {
    this._update_scrollbars();
    const pm = this._panel() ? this._panel().get_minimum_size() : new Vector2();
    const po = this._panel() ? this._panel().get_offset() : new Vector2();
    let sw = this._size_cache.x - pm.x, sh = this._size_cache.y - pm.y;
    if (this._h.visible || this._h_mode === 4) sh -= this._h.get_minimum_size().y;
    if (this._v.visible || this._v_mode === 4) sw -= this._v.get_minimum_size().x;
    for (const c of this._children) {
      if (!this._sortable(c)) continue;
      const min = c.get_combined_minimum_size();
      const r = new Rect2(-this.scroll_horizontal, -this.scroll_vertical, min.x, min.y);
      if (c._sf_h & SIZE_EXPAND) r.size.x = Math.max(sw, min.x);
      if (c._sf_v & SIZE_EXPAND) r.size.y = Math.max(sh, min.y);
      r.position = r.position.add(po).floor();
      this.fit_child_in_rect(c, r);
    }
    this.queue_redraw();
  }
  _engine_draw() {
    const p = this._panel();
    if (p) p.draw(this, new Rect2(0, 0, this._size_cache.x, this._size_cache.y));
  }
  ensure_control_visible(control) {
    if (!control || !this.is_ancestor_of(control)) return;
    const t = this.get_global_transform().affine_inverse().mul(control.get_global_transform());
    const r = t.xform_rect(new Rect2(new Vector2(), control.size));
    const size = this._size_cache;
    const side = this._v.visible ? this._v.size.x : 0;
    const bottom = this._h.visible ? this._h.size.y : 0;
    const dx = Math.max(Math.min(r.position.x, 0), r.position.x + r.size.x - size.x + side);
    const dy = Math.max(Math.min(r.position.y, 0), r.position.y + r.size.y - size.y + bottom);
    this.set_h_scroll(this.get_h_scroll() + dx);
    this.set_v_scroll(this.get_v_scroll() + dy);
  }
  // ---- input (wheel, touch drag with inertia, pan gesture)
  _engine_gui_input(ev) {
    const t = ev._gd_type;
    if (t === 'mb') {
      if (ev.pressed) {
        const ph = this._h._val, pv = this._v._val;
        let mod = false;
        const vhidden = !this._v.visible && this._v_mode !== 3;
        const f = ev.factor || 1;
        const bi = ev.button_index;
        if (bi === 4) { if ((this._h_mode !== 0 && ev.shift_pressed) || vhidden) { this._h.scroll(-this._h.page / 8 * f); mod = true; } else if (this._v_mode !== 0) { this._v.scroll(-this._v.page / 8 * f); mod = true; } }
        if (bi === 5) { if ((this._h_mode !== 0 && ev.shift_pressed) || vhidden) { this._h.scroll(this._h.page / 8 * f); mod = true; } else if (this._v_mode !== 0) { this._v.scroll(this._v.page / 8 * f); mod = true; } }
        if (bi === 6 && this._h_mode !== 0) { this._h.scroll(-this._h.page / 8 * f); mod = true; }
        if (bi === 7 && this._h_mode !== 0) { this._h.scroll(this._h.page / 8 * f); mod = true; }
        if (mod && (this._v._val !== pv || this._h._val !== ph)) { this.accept_event(); return; }
      }
      if (!scroll_settings.touch_drag || ev.button_index !== 1) return;
      const d = this._drag;
      if (ev.pressed) {
        if (d.touching) this._cancel_drag();
        d.speed = new Vector2(); d.accum = new Vector2(); d.last_accum = new Vector2();
        d.from = new Vector2(this._h._val, this._v._val);
        d.touching = true; d.deaccel = false; d.beyond = false; d.since_motion = 0;
        this._drag_physics(true);
      } else if (d.touching) {
        if (d.speed.x === 0 && d.speed.y === 0) this._cancel_drag();
        else d.deaccel = true;
      }
      return;
    }
    if (t === 'mm') {
      const d = this._drag;
      if (d.touching && !d.deaccel) {
        const motion = ev.relative;
        d.accum = d.accum.sub(motion);
        const hz = this._h_mode !== 0, vt = this._v_mode !== 0;
        if (d.beyond || (hz && Math.abs(d.accum.x) > this.scroll_deadzone) || (vt && Math.abs(d.accum.y) > this.scroll_deadzone)) {
          if (!d.beyond) {
            this._propagate_notification_down(NOTIFICATION_SCROLL_BEGIN);
            this.scroll_started.emit();
            d.beyond = true;
            d.accum = motion.neg();
          }
          const diff = d.from.add(d.accum);
          if (hz) this._h.scroll_to(diff.x); else d.accum = d.accum.with_x(0);
          if (vt) this._v.scroll_to(diff.y); else d.accum = d.accum.with_y(0);
          d.since_motion = 0;
        }
      }
      return;
    }
    if (t === 'pan') {
      const ph = this._h._val, pv = this._v._val;
      if (this._h_mode !== 0) this._h.scroll(this._h.page * ev.delta.x / 8);
      if (this._v_mode !== 0) this._v.scroll(this._v.page * ev.delta.y / 8);
      if (this._v._val !== pv || this._h._val !== ph) this.accept_event();
    }
  }
  _propagate_notification_down(what) {
    const walk = (n) => { if (n._send_notification) n._send_notification(what); for (const c of n._children) walk(c); };
    walk(this);
  }
  _drag_physics(on) {
    const tree = SceneTree.instance;
    if (!tree) return;
    const d = this._drag;
    if (on && !d.connected) { tree.physics_frame.connect(this.cb('_drag_tick')); d.connected = true; }
    else if (!on && d.connected) {
      if (tree.physics_frame.is_connected(this.cb('_drag_tick'))) tree.physics_frame.disconnect(this.cb('_drag_tick'));
      d.connected = false;
    }
  }
  _drag_tick() {
    const d = this._drag;
    if (!is_instance_valid(this) || !this._tree || !d.touching) { this._drag_physics(false); return; }
    const dt = this.get_physics_process_delta_time();
    if (d.deaccel) {
      let px = this._h._val + d.speed.x * dt, py = this._v._val + d.speed.y * dt;
      let off_h = false, off_v = false;
      if (px < 0) { px = 0; off_h = true; }
      if (px > this._h._max - this._h._page) { px = this._h._max - this._h._page; off_h = true; }
      if (py < 0) { py = 0; off_v = true; }
      if (py > this._v._max - this._v._page) { py = this._v._max - this._v._page; off_v = true; }
      if (this._h_mode !== 0) this._h.scroll_to(px);
      if (this._v_mode !== 0) this._v.scroll_to(py);
      const sx = d.speed.x < 0 ? -1 : 1, sy = d.speed.y < 0 ? -1 : 1;
      let vx = Math.abs(d.speed.x) - 1000 * dt, vy = Math.abs(d.speed.y) - 1000 * dt;
      if (vx < 0) off_h = true;
      if (vy < 0) off_v = true;
      d.speed = new Vector2(sx * vx, sy * vy);
      if (off_h && off_v) this._cancel_drag();
    } else {
      if (d.since_motion === 0 || d.since_motion > 0.1) {
        const diff = d.accum.sub(d.last_accum);
        d.last_accum = d.accum.copy();
        d.speed = diff.div(dt);
      }
      d.since_motion += dt;
    }
  }
  _cancel_drag() {
    const d = this._drag;
    this._drag_physics(false);
    d.deaccel = false;
    d.touching = false;
    d.speed = new Vector2();
    d.accum = new Vector2();
    d.last_accum = new Vector2();
    d.from = new Vector2();
    if (d.beyond) {
      this.scroll_ended.emit();
      this._propagate_notification_down(NOTIFICATION_SCROLL_END);
      d.beyond = false;
    }
  }
}
