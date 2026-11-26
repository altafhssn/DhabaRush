// Port of scripts/v3/ui/bottleneck_meter.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, Color, Vector2, Rect2, TextLine, TextServer, InputEventMouseButton,
  HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_CENTER, MOUSE_BUTTON_LEFT, NOTIFICATION_TRANSLATION_CHANGED,
  OS, print, str, int, float, bool, fmt, dget, dhas, is_dict, is_instance_valid, callable_valid, bindv,
  clampf, maxf, cos, roundi, TAU, INF,
} from '../../../gd/index.js';
import { Game, Refs, Sfx, Analytics } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { Fmt } from '../core/fmt.js';

// Core and feel C2.6 / C2.7 (W2-HUD): the four-row bottleneck readout on the
// HUD, top-left under the task strip (Hud places it at x 12, y = task strip
// bottom + 16; SIZE 226 x 128), and the road caption under the rows.
//
// One source: every number comes from Game.bottleneck_state() (the readout
// module, W1-SYSTEMS), the same dictionary the NEXT chip, the sheet banner
// and the ribbons read. Refreshed every REFRESH_S and on Game.rate_changed.
//
// Rows SEATS, COOKS, WAITERS, CASHIERS: an icon, the label, a use bar
// (throughput / stage rate) and a symbol.
//  - The NEXT chip's PROBLEM stage (NextChip.problem_stage(): food waiting,
//    a door line, a bill line) is red with "!" (never on a maxed row);
//  - else the readout's limit row gets a neutral band and "›";
//  - no row at all (neither the PROBLEM nor the limit) while the road is the
//    limit: the caption says so (C2.6);
//  - a maxed stage shows a grey "MAX";
//  - tutorial: while Refs.director.lesson_stage() (W3-TUT, by name) names a
//    stage, only that row is highlighted, with a pulse (the Director's
//    lesson, not the capacity limit).
// Caption (plan 5.1 msgids): "Road: {n}/min · all seated"; "Road is the
// limit · SIGNBOARD ›" / "Road is the limit · LEVEL UP ›" while the road is
// the limit (road_line().offer); for FLASH_S after Sim.vehicle_drove_past the
// drive-past line of that kind ("A lorry drove past: seats full" ...).
// Taps: a row emits row_tapped(stage) after the gate allows "meter_row", the
// caption road_tapped() after "meter_road" (UiRoot routes both, W2-ROOT).
// Debug prints: "[hud] meter: limit <stage>" when the readout's limit
// changes ("road" while the road is the limit, "-" for none) and
// "[hud] road: <text>" when the caption changes or flashes (English).

const SIZE = new Vector2(226, 128);
const STAGES = ['seats', 'cooks', 'waiters', 'cashiers'];
// Row glyphs (UiIcon names; W2-HUD adds the four stage aliases).
const ICONS = { 'seats': 'seats', 'cooks': 'cooks', 'waiters': 'waiters', 'cashiers': 'cashiers' };
// Fallback labels (= readout.gd LABELS; the module's own label wins).
const LABELS = { 'seats': 'SEATS', 'cooks': 'COOKS', 'waiters': 'WAITERS', 'cashiers': 'CASHIERS' };
const MAX_TEXT = 'MAX';
const ROW_Y0 = 4.0;
const ROW_H = 23.0;
const ICON_X = 7.0;
const ICON_D = 19.0;
const LABEL_X = 30.0;
const LABEL_W = 74.0;
const LABEL_PX = [15, 14, 13, 12, 11];
const BAR_X = 108.0;
const BAR_W = 80.0;
const BAR_H = 9.0;
const SYM_X = 206.0;
const CAP_Y = 99.0;
const CAP_H = 27.0;
const CAP_PX = [15, 14, 13, 12, 11, 10];
const CAP_W = 210.0;
const RADIUS = 14.0;
const REFRESH_S = 0.5;
const FLASH_S = 3.0;
const PULSE_HZ = 1.4;
// "Road: {n}/min" number changes print at most this often (the kind
// changes and every drive-past flash always print).
const ROAD_PRINT_S = 10.0;
// Drive-past lines by Sim kind (plan 5.1; "lorry" for anything unknown).
const DROVE_PAST = {
  'lorry': 'A lorry drove past: seats full',
  'bus': 'A bus drove past: seats full',
  'car': 'A car drove past: seats full',
  'auto': 'An auto drove past: seats full',
  'baraat': 'The baraat drove past: seats full',
};
const ROAD_TEXT = 'Road: {n}/min · all seated';
const ROAD_SIGNBOARD = 'Road is the limit · SIGNBOARD ›';
const ROAD_LEVEL = 'Road is the limit · LEVEL UP ›';
const BG = new Color(0.2, 0.07, 0.1, 0.84);
const BAND_LIMIT = new Color(1.0, 1.0, 1.0, 0.13);
const TRACK = new Color(1.0, 1.0, 1.0, 0.18);

export class BottleneckMeter extends Control {
  static SIZE = SIZE;
  static STAGES = STAGES;
  static ICONS = ICONS;
  static LABELS = LABELS;
  static MAX_TEXT = MAX_TEXT;
  static ROW_Y0 = ROW_Y0;
  static ROW_H = ROW_H;
  static ICON_X = ICON_X;
  static ICON_D = ICON_D;
  static LABEL_X = LABEL_X;
  static LABEL_W = LABEL_W;
  static LABEL_PX = LABEL_PX;
  static BAR_X = BAR_X;
  static BAR_W = BAR_W;
  static BAR_H = BAR_H;
  static SYM_X = SYM_X;
  static CAP_Y = CAP_Y;
  static CAP_H = CAP_H;
  static CAP_PX = CAP_PX;
  static CAP_W = CAP_W;
  static RADIUS = RADIUS;
  static REFRESH_S = REFRESH_S;
  static FLASH_S = FLASH_S;
  static PULSE_HZ = PULSE_HZ;
  static ROAD_PRINT_S = ROAD_PRINT_S;
  static DROVE_PAST = DROVE_PAST;
  static ROAD_TEXT = ROAD_TEXT;
  static ROAD_SIGNBOARD = ROAD_SIGNBOARD;
  static ROAD_LEVEL = ROAD_LEVEL;
  static BG = BG;
  static BAND_LIMIT = BAND_LIMIT;
  static TRACK = TRACK;

  /** (id: String) -> bool: Hud's gate (UiRoot.can_press). */
  gate = null;
  /** The NEXT chip (problem_stage()). */
  chip = null;
  /** Hud sets it while the meter is revealed: nothing is computed before.
   *  (var active: bool = false, set = set_active) */
  _active_v = false;
  get active() { return this._active_v; }
  set active(v) { this.set_active(v); }

  _state = {};
  /** stage -> {label, use, limit, maxed} */
  _rows = {};
  /** The highlighted row and how: "limit" | "problem" | "lesson" | "". */
  _hl_stage = '';
  _hl_kind = '';
  _cap_text = '';      // English (msgid-composed), for the print
  _cap_shown = '';     // translated, drawn
  _cap_kind = 'road';  // "road" | "limit" | "flash"
  _flash_kind = '';
  _flash_left = 0.0;
  _last_limit = '?';
  _t = 0.0;
  // web: GDScript `_dirty`; renamed because CanvasItem (gd/canvas_item.js) keeps its redraw flag in this._dirty.
  _dirty_gd = true;
  _pulse = 0.0;
  _sim_hooked = null;
  _road_print_t = -INF;
  _hits = {};          // stage -> Control
  _cap_hit = null;
  _icons = {};         // stage -> UiIcon
  _sb_bg = null;
  _sb_band = null;
  _sb_bar = null;
  _cap_line = null;
  _cap_line_key = '';

  constructor() {
    super();
    this.add_signals('row_tapped', 'road_tapped');
    this.custom_minimum_size = SIZE;
    this.size = SIZE;
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._sb_bg = UiKit.box(BG, RADIUS);
    this._sb_band = UiKit.box(BAND_LIMIT, 8.0);
    this._sb_bar = UiKit.box(TRACK, BAR_H * 0.5);
    for (let i = 0; i < STAGES.size(); i++) {
      const s = STAGES[i];
      const y = ROW_Y0 + ROW_H * float(i);
      const ic = new UiIcon(str(ICONS[s]), new Vector2(ICON_D, ICON_D));
      ic.position = new Vector2(ICON_X, y + (ROW_H - ICON_D) * 0.5);
      this.add_child(ic);
      this._icons[s] = ic;
      const hit = new Control();
      hit.name = 'Row_' + s;
      hit.mouse_filter = Control.MOUSE_FILTER_STOP;
      hit.position = new Vector2(2.0, y);
      hit.size = new Vector2(SIZE.x - 4.0, ROW_H);
      hit.set_meta('ui_radius', 8.0);
      hit.gui_input.connect(bindv(this.cb('_on_row_input'), s));
      this.add_child(hit);
      this._hits[s] = hit;
      this._rows[s] = { 'label': str(LABELS[s]), 'use': 0.0, 'limit': false, 'maxed': false };
    }
    this._cap_hit = new Control();
    this._cap_hit.name = 'RoadCaption';
    this._cap_hit.mouse_filter = Control.MOUSE_FILTER_STOP;
    this._cap_hit.position = new Vector2(2.0, CAP_Y);
    this._cap_hit.size = new Vector2(SIZE.x - 4.0, CAP_H);
    this._cap_hit.set_meta('ui_radius', 8.0);
    this._cap_hit.gui_input.connect(this.cb('_on_road_input'));
    this.add_child(this._cap_hit);
    this.set_process(true);
  }

  _ready() {
    Game.rate_changed.connect(this.cb('_on_rate_changed'));
    UiKit.gconnect('staff_alert_changed', this.cb('_mark_dirty'));
  }

  // ================================================================ public API (plan 2.3)
  /** The tap target of row `stage` ("seats" | "cooks" | "waiters" | "cashiers"),
   *  for anchors and the coach hand; null for an unknown stage. */
  row_control(stage) {
    return dget(this._hits, stage, null);
  }

  /** The road caption's tap target. */
  road_control() {
    return this._cap_hit;
  }

  /** The last Game.bottleneck_state() the meter showed ({} before the first). */
  last_state() {
    return this._state;
  }

  /** The highlighted row ("" = none) and its kind ("limit" | "problem" | "lesson"). */
  highlighted() {
    return [this._hl_stage, this._hl_kind];
  }

  /** The caption as shown (English msgid text, before translation). */
  caption_text() {
    return this._cap_text;
  }

  set_active(on) {
    if (on === this._active_v) {
      return;
    }
    this._active_v = on;
    this._dirty_gd = true;
  }

  // ================================================================ update
  _mark_dirty(_v = null) {
    this._dirty_gd = true;
  }

  _on_rate_changed(_per_min) {
    this._dirty_gd = true;
  }

  _process(delta) {
    if (!this.active) {
      return;
    }
    this._hook_sim();
    this._t += delta;
    let redraw = false;
    if (this._flash_left > 0.0) {
      this._flash_left -= delta;
      redraw = true;
      if (this._flash_left <= 0.0) {
        this._flash_left = 0.0;
        this._flash_kind = '';
        this._dirty_gd = true;
      }
    }
    if (this._t >= REFRESH_S || this._dirty_gd) {
      this._t = 0.0;
      this._dirty_gd = false;
      this._refresh();
      redraw = true;
    }
    if (this._hl_kind === 'lesson' || this._hl_kind === 'problem') {
      this._pulse += delta;
      redraw = true;
    }
    if (redraw && this.is_visible_in_tree()) {
      this.queue_redraw();
    }
  }

  /** Sim.vehicle_drove_past (wave 1) flashes the caption; the Sim is rebuilt
   *  on a scene reload, so the hook follows Refs.sim. */
  _hook_sim() {
    const s = Refs.sim;
    if (s == null || !is_instance_valid(s)) {
      this._sim_hooked = null;
      return;
    }
    if (s === this._sim_hooked) {
      return;
    }
    this._sim_hooked = s;
    const o = s;
    if (o.has_signal('vehicle_drove_past') && !o.is_connected('vehicle_drove_past', this.cb('_on_drove_past'))) {
      o.connect('vehicle_drove_past', this.cb('_on_drove_past'));
    }
  }

  _on_drove_past(kind, _riders) {
    if (!this.active) {
      return;
    }
    this._flash_kind = dhas(DROVE_PAST, kind) ? kind : 'lorry';
    this._flash_left = FLASH_S;
    // Every flash prints (a second lorry inside the 3 s re-flashes the line).
    const line = str(DROVE_PAST[this._flash_kind]);
    this._set_caption(line, this.tr(line), 'flash', true);
    this.queue_redraw();
  }

  _refresh() {
    const st = Game.bottleneck_state();
    this._state = st;
    const capped = bool(dget(st, 'road_capped', false));
    const limit = str(dget(st, 'limit', ''));
    const rv = dget(st, 'rows', []);
    if (Array.isArray(rv)) {
      for (const v of rv) {
        if (!is_dict(v)) {
          continue;
        }
        const r = v;
        const s = str(dget(r, 'stage', ''));
        if (!dhas(this._rows, s)) {
          continue;
        }
        this._rows[s] = { 'label': str(dget(r, 'label', LABELS[s])), 'use': clampf(float(dget(r, 'use', 0.0)), 0.0, 1.0),
          'limit': bool(dget(r, 'limit', false)), 'maxed': bool(dget(r, 'maxed', false)) };
      }
    }
    // The readout's limit (debug print on a change).
    const shown = capped ? 'road' : (limit !== '' ? limit : '-');
    if (shown !== this._last_limit) {
      this._last_limit = shown;
      if (OS.is_debug_build()) {
        print(fmt('[hud] meter: limit %s', shown));
      }
    }
    // Highlight: the Director's lesson in the tutorial; in free play the
    // chip's PROBLEM stage, else the limit (none while the road is the limit).
    let hl = '';
    let kind = '';
    const lesson = BottleneckMeter._lesson_stage();
    if (lesson !== '' && dhas(this._rows, lesson)) {
      hl = lesson;
      kind = 'lesson';
    } else if (Game.is_tutorial_done()) {
      const prob = this.chip != null && is_instance_valid(this.chip) ? this.chip.problem_stage() : '';
      if (prob !== '' && !capped && dhas(this._rows, prob) && !bool(this._rows[prob]['maxed'])) {
        hl = prob;
        kind = 'problem';
      } else if (limit !== '' && !capped && dhas(this._rows, limit)) {
        hl = limit;
        kind = 'limit';
      }
    }
    if (hl !== this._hl_stage || kind !== this._hl_kind) {
      this._hl_stage = hl;
      this._hl_kind = kind;
      this._pulse = 0.0;
    }
    // Caption (a drive-past flash holds it for FLASH_S).
    if (this._flash_left <= 0.0) {
      const road = is_dict(dget(st, 'road', {})) ? dget(st, 'road', {}) : {};
      const offer = str(dget(road, 'offer', ''));
      if (capped && offer === 'signboard') {
        this._set_caption(ROAD_SIGNBOARD, this.tr(ROAD_SIGNBOARD), 'limit', false);
      } else if (capped && offer === 'level') {
        this._set_caption(ROAD_LEVEL, this.tr(ROAD_LEVEL), 'limit', false);
      } else {
        const n = Fmt.count(roundi(float(dget(road, 'per_min', dget(st, 'throughput', 0.0)))));
        this._set_caption(ROAD_TEXT.format({ 'n': n }), this.tr(ROAD_TEXT).format({ 'n': n }), 'road', false);
      }
    }
  }

  _set_caption(english, shown, kind, force_print) {
    const changed = english !== this._cap_text;
    const kind_changed = kind !== this._cap_kind;
    this._cap_text = english;
    this._cap_shown = shown;
    this._cap_kind = kind;
    if (!OS.is_debug_build() || !(changed || force_print)) {
      return;
    }
    // Only the arrivals number moved: keep the log readable.
    if (kind === 'road' && !kind_changed && !force_print && Refs.clock - this._road_print_t < ROAD_PRINT_S) {
      return;
    }
    if (kind === 'road') {
      this._road_print_t = Refs.clock;
    }
    print(fmt('[hud] road: %s', english));
  }

  /** Refs.director.lesson_stage() (W3-TUT adds it; by name, plan rule 5). */
  static _lesson_stage() {
    const d = Refs.director;
    if (d == null || !is_instance_valid(d) || !d.has_method('lesson_stage')) {
      return '';
    }
    return str(d.call('lesson_stage'));
  }

  // ================================================================ input
  _allowed(id) {
    return !callable_valid(this.gate) || bool(this.gate(id));
  }

  _on_row_input(event, stage) {
    if (!this._pressed(event)) {
      return;
    }
    this._hits[stage].accept_event();
    if (!this._allowed('meter_row')) {
      return;
    }
    UiKit.ripple(this._hits[stage], false);
    Sfx.play('tap', 0.02);
    Analytics.event('readout_tap', { 'row': stage });
    this.row_tapped.emit(stage);
  }

  _on_road_input(event) {
    if (!this._pressed(event)) {
      return;
    }
    this._cap_hit.accept_event();
    if (!this._allowed('meter_road')) {
      return;
    }
    UiKit.ripple(this._cap_hit, false);
    Sfx.play('tap', 0.02);
    this.road_tapped.emit();
  }

  _pressed(event) {
    if (!this.active || this.modulate.a < 0.5) {
      return false;
    }
    if (event instanceof InputEventMouseButton) {
      const mb = event;
      return mb.pressed && mb.button_index === MOUSE_BUTTON_LEFT;
    }
    return false;
  }

  // ================================================================ draw
  _notification(what) {
    if (what === NOTIFICATION_TRANSLATION_CHANGED) {
      // A running flash holds a plain msgid; the other captions are rebuilt
      // by the next refresh.
      if (this._cap_kind === 'flash') {
        this._cap_shown = this.tr(this._cap_text);
      }
      this._dirty_gd = true;
      this.queue_redraw();
    }
  }

  _draw() {
    this.draw_style_box(this._sb_bg, new Rect2(Vector2.ZERO, SIZE));
    const f = UiKit.font_bold();
    const wave = 0.5 - 0.5 * cos(TAU * PULSE_HZ * this._pulse);
    for (let i = 0; i < STAGES.size(); i++) {
      const s = STAGES[i];
      const r = this._rows[s];
      const y = ROW_Y0 + ROW_H * float(i);
      const band = new Rect2(3.0, y + 1.0, SIZE.x - 6.0, ROW_H - 2.0);
      const maxed = bool(r['maxed']);
      const kind = s === this._hl_stage ? this._hl_kind : '';
      switch (kind) {
        case 'problem':
          this._band(band, new Color(UiKit.BAD, 0.78 + 0.2 * wave));
          break;
        case 'lesson':
          this._band(band, new Color(UiKit.MARIGOLD, 0.22 + 0.33 * wave));
          break;
        case 'limit':
          this._band(band, BAND_LIMIT);
          break;
      }
      // label
      const label = this.tr(str(r['label']));
      const px = BottleneckMeter._fit_px(f, label, LABEL_W, LABEL_PX);
      const lcol = maxed && kind !== 'lesson' ? UiKit.GREY_FACE : Color.WHITE;
      this.draw_string(f, new Vector2(LABEL_X, y + ROW_H * 0.5 + (f.get_ascent(px) - f.get_descent(px)) * 0.5),
        label, HORIZONTAL_ALIGNMENT_LEFT, LABEL_W, px, lcol);
      // use bar
      const track = new Rect2(BAR_X, y + (ROW_H - BAR_H) * 0.5, BAR_W, BAR_H);
      this._bar(track, TRACK);
      const use = float(r['use']);
      if (use > 0.01) {
        let fill_col = UiKit.TEAL_LIGHT;
        if (maxed) {
          fill_col = UiKit.GREY_FACE;
        } else if (kind === 'problem') {
          fill_col = Color.WHITE;
        } else if (kind === 'limit' || kind === 'lesson') {
          fill_col = UiKit.MARIGOLD;
        }
        const w = maxf(BAR_H, BAR_W * use);
        this._bar(new Rect2(track.position, new Vector2(w, BAR_H)), fill_col);
      }
      // symbol
      const c = new Vector2(SYM_X, y + ROW_H * 0.5);
      if (maxed) {
        UiIcon.glyph(this, this.tr(MAX_TEXT), c, 12.0, UiKit.GREY_FACE);
      } else if (kind === 'problem') {
        UiIcon.glyph(this, '!', c, 20.0, Color.WHITE);
      } else if (kind === 'limit' || kind === 'lesson') {
        UiIcon.glyph(this, '›', c.add(new Vector2(0, -2)), 24.0, UiKit.MARIGOLD);
      }
    }
    // caption
    this.draw_line(new Vector2(10.0, CAP_Y - 1.0), new Vector2(SIZE.x - 10.0, CAP_Y - 1.0), new Color(1, 1, 1, 0.16), 1.0);
    const cap = new Rect2(3.0, CAP_Y + 1.0, SIZE.x - 6.0, CAP_H - 3.0);
    let ccol = new Color(1, 1, 1, 0.92);
    if (this._cap_kind === 'limit') {
      this._band(cap, BAND_LIMIT);
      ccol = UiKit.MARIGOLD;
    } else if (this._cap_kind === 'flash') {
      const k = clampf(this._flash_left / FLASH_S, 0.0, 1.0);
      this._band(cap, new Color(UiKit.MARIGOLD, 0.14 + 0.3 * k * (0.5 + 0.5 * cos(TAU * 2.0 * (FLASH_S - this._flash_left)))));
      ccol = UiKit.MARIGOLD_PALE;
    }
    const tl = this._caption_line(f);
    tl.draw(this.get_canvas_item(), new Vector2((SIZE.x - CAP_W) * 0.5, CAP_Y + (CAP_H - tl.get_size().y) * 0.5), ccol);
  }

  /** The caption as one centred line at the largest size of CAP_PX that fits
   *  CAP_W, trimmed with an ellipsis below the smallest (cached per text). */
  _caption_line(f) {
    if (this._cap_line != null && this._cap_line_key === this._cap_shown) {
      return this._cap_line;
    }
    this._cap_line_key = this._cap_shown;
    this._cap_line = new TextLine();
    this._cap_line.add_string(this._cap_shown, f, BottleneckMeter._fit_px(f, this._cap_shown, CAP_W, CAP_PX));
    this._cap_line.width = CAP_W;
    this._cap_line.alignment = HORIZONTAL_ALIGNMENT_CENTER;
    this._cap_line.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS;
    return this._cap_line;
  }

  /** One rounded band / bar (the cached style boxes are re-coloured per draw:
   *  a StyleBoxFlat records its polygons at draw time). */
  _band(r, c) {
    this._sb_band.bg_color = c;
    this.draw_style_box(this._sb_band, r);
  }

  _bar(r, c) {
    this._sb_bar.bg_color = c;
    this.draw_style_box(this._sb_bar, r);
  }

  /** The largest size in `sizes` at which `text` fits `w` px (else the last). */
  static _fit_px(f, text, w, sizes) {
    for (const v of sizes) {
      if (f.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, int(v)).x <= w) {
        return int(v);
      }
    }
    return int(sizes[sizes.size() - 1]);
  }
}
