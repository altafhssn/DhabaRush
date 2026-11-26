// Port of scripts/v3/ui/ui_full_panel.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, Panel, ColorRect, Label, ScrollContainer, InputEventMouseButton, Vector2, Color,
  MOUSE_BUTTON_LEFT, HORIZONTAL_ALIGNMENT_LEFT, callable_valid, bool, float, maxf, absf,
} from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiButton } from './ui_button.js';
import { UiIcon } from './ui_icon.js';
import { UiPattern } from './ui_pattern.js';

// Shared frame for the GALLA-style panels (spec 4.4, J5, J14): painted-tin
// header with original doodles and a truck-art trim, a big title, a red X,
// the 720-wide body column, the info card builder and the staged fade-in
// (info +0.0, rows +0.17, +0.27 ...). The panels never move the camera.
// Used by STAFF, MENU and the baraat panel.
//
// Bottom sheet (owner, 9 Nov: "why can't we have it in such a way that it
// doesn't take us away from the main screen"): the frame covers the lower
// SHEET_FRAC of the screen like the counter sheet, the dhaba stays live
// above it, and a tap there closes it (`catcher`, gate id "panel_close" like
// the X). The header is a HEAD_H ribbon with rounded top corners; the body
// scrolls. Subclasses still place their rows in design coordinates from
// BODY_TOP down (as on the old full screen): the frame shifts them under the
// ribbon and sizes the scroll to the lowest visible row. reveal(control)
// scrolls a row into view (UiRoot.anchor does it for the tutorial hand).
//
// Subclass hooks: _configure() (title / colours / doodles), _build_body(),
// _before_open() (rebuild rows), refresh(), _refresh_buttons(),
// _staged_controls() -> Array, _on_poll() (every POLL s while open).
// UX fix D1: `subtitle_text` is the small Hindi word after the English title
// ("SEATING  charpai"), laid out like the Daftar's (UiKit.TitleGroup).

const INFO_Y = 200.0;
const INFO_H = 340.0;
const ROWS_Y = 565.0;
const ROW_GAP = 22.0;
const POLL = 0.25;
const BTN_SIZE = new Vector2(196, 72);
const SHEET_FRAC = 0.62;
const HEAD_H = 100.0;
const HEAD_RADIUS = 24;
/** Design y of the first body row (the old full-screen header's foot) and the
 *  gap left above it under the ribbon. */
const BODY_TOP = 190.0;
const BODY_PAD = 14.0;
const BOTTOM_PAD = 40.0;

export class UiFullPanel extends Control {
  // signal close_pressed
  // Emitted after a successful purchase (ids per subclass).
  // signal action(id: String)

  static INFO_Y = INFO_Y;
  static INFO_H = INFO_H;
  static ROWS_Y = ROWS_Y;
  static ROW_GAP = ROW_GAP;
  static POLL = POLL;
  static get BTN_SIZE() { return BTN_SIZE.copy(); }
  static SHEET_FRAC = SHEET_FRAC;
  static HEAD_H = HEAD_H;
  static HEAD_RADIUS = HEAD_RADIUS;
  static BODY_TOP = BODY_TOP;
  static BODY_PAD = BODY_PAD;
  static BOTTOM_PAD = BOTTOM_PAD;

  gate = null;
  close_button = null;

  title_text = '';
  subtitle_text = '';
  title_px = 46;
  header_color = UiKit.TEAL;
  header_dark = UiKit.TEAL_DARK;
  tile_color = UiKit.TEAL_LIGHT;
  doodles = ['kulhad', 'steam'];

  _bg = null;
  _header = null;
  _header_pat = null;
  _band = null;
  _title = null;
  _body = null;
  _fade_tw = null;
  _top = 40.0;
  _sheet_top = 0.0;
  _scroll = null;
  _inner = null;
  catcher = null;
  _content_h = 0.0;
  _closing = false;
  _poll = 0.0;


  constructor() {
    super();
    this.add_signals('close_pressed', 'action');
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.visible = false;
  }


  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._configure();
    this._build_frame();
    this._build_body();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    this._layout();
    Game.cash_changed.connect(this.cb('_on_cash_changed'));
    this._connect_game();
    this.set_process(false);
  }


  // ================================================================ hooks
  _configure() {
  }


  _build_body() {
  }


  _connect_game() {
  }


  _before_open() {
  }


  refresh() {
  }


  _refresh_buttons() {
  }


  _staged_controls() {
    return [];
  }


  _on_poll() {
  }


  // ================================================================ open / close
  open() {
    this._closing = false;
    this._before_open();
    this.refresh();
    this._on_poll();
    this._fit_content();
    this._scroll.scroll_vertical = 0;
    this.visible = true;
    if (this._fade_tw != null && this._fade_tw.is_valid()) {
      this._fade_tw.kill();
    }
    this.modulate = this.modulate.with_a(0.0);
    this._fade_tw = this.create_tween().set_parallel(true);
    this._fade_tw.tween_property(this, 'modulate:a', 1.0, 0.12);
    // J14: info card +0.0, row 1 +0.17, row 2 +0.27 (each 0.12 s).
    const staged = this._staged_controls();
    for (let i = 0; i < staged.length; i++) {
      const c = staged[i] instanceof Control ? staged[i] : null;
      if (c == null) {
        continue;
      }
      c.modulate = c.modulate.with_a(0.0);
      const d = i === 0 ? 0.0 : 0.17 + 0.1 * (i - 1);
      this._fade_tw.tween_property(c, 'modulate:a', 1.0, 0.12).set_delay(d);
    }
    this._poll = 0.0;
    this.set_process(true);
  }


  close() {
    if (!this.visible || this._closing) {
      return;
    }
    this._closing = true;
    if (this._fade_tw != null && this._fade_tw.is_valid()) {
      this._fade_tw.kill();
    }
    this._fade_tw = this.create_tween();
    this._fade_tw.tween_property(this, 'modulate:a', 0.0, 0.15);
    this._fade_tw.tween_callback(this.cb('_on_closed'));
  }


  is_open() {
    return this.visible && !this._closing;
  }


  _on_closed() {
    this.visible = false;
    this._closing = false;
    this.set_process(false);
  }


  _process(delta) {
    this._poll += delta;
    if (this._poll >= POLL) {
      this._poll = 0.0;
      this._on_poll();
      this._fit_content();
    }
  }


  // ================================================================ frame
  _build_frame() {
    this.catcher = new Control();
    this.catcher.name = 'SheetOutside';
    this.catcher.mouse_filter = Control.MOUSE_FILTER_STOP;
    this.catcher.gui_input.connect(this.cb('_on_catcher_input'));
    this.add_child(this.catcher);
    this._bg = new Panel();
    this._bg.mouse_filter = Control.MOUSE_FILTER_STOP;
    const bsb = UiKit.box(UiKit.BODY, float(HEAD_RADIUS));
    bsb.shadow_color = new Color(0, 0, 0, 0.22);
    bsb.shadow_size = 14;
    this._bg.add_theme_stylebox_override('panel', bsb);
    this.add_child(this._bg);
    this._header = new Panel();
    this._header.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._header.clip_contents = true;
    const hsb = UiKit.box(this.header_color, float(HEAD_RADIUS));
    hsb.corner_radius_bottom_left = 0;
    hsb.corner_radius_bottom_right = 0;
    this._header.add_theme_stylebox_override('panel', hsb);
    this.add_child(this._header);
    this._header_pat = new UiPattern('doodles', this.doodles, new Color(1, 1, 1, 0.1), 110.0);
    this._header_pat.bake = true;
    this._header.add_child(this._header_pat);
    this._band = new UiPattern('truck_band');
    this._band.bake = true;
    this._header.add_child(this._band);
    this._title = new UiKit.TitleGroup(this.title_text, this.subtitle_text, this.title_px, this.header_dark);
    this.add_child(this._title);
    this.close_button = UiKit.close_button(58.0);
    this.close_button.tapped.connect(this.cb('_on_close'));
    this.add_child(this.close_button);

    this._scroll = new ScrollContainer();
    this._scroll.name = 'SheetScroll';
    this._scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED;
    this._scroll.mouse_filter = Control.MOUSE_FILTER_PASS;
    this.add_child(this._scroll);
    this._inner = new Control();
    this._inner.mouse_filter = Control.MOUSE_FILTER_PASS;
    this._scroll.add_child(this._inner);
    this._body = new Control();
    this._body.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._inner.add_child(this._body);
    this._body.size = new Vector2(UiKit.DESIGN_W, 1000);
  }


  _layout() {
    const vp = this.get_viewport().get_visible_rect().size;
    this._top = UiKit.hud_top(this.get_viewport());
    this._sheet_top = maxf(vp.y - vp.y * SHEET_FRAC, this._top);
    const t = this._sheet_top;
    UiKit.place(this.catcher, Vector2.ZERO, new Vector2(vp.x, t));
    UiKit.place(this._bg, new Vector2(0, t), new Vector2(vp.x, vp.y - t + float(HEAD_RADIUS)));
    UiKit.place(this._header, new Vector2(0, t), new Vector2(vp.x, HEAD_H));
    UiKit.place(this._header_pat, Vector2.ZERO, new Vector2(vp.x, HEAD_H));
    UiKit.place(this._band, new Vector2(0, HEAD_H - 14.0), new Vector2(vp.x, 14));
    // Title box stops short of the X so long titles never run under it.
    UiKit.place(this._title, new Vector2(80.0, t + 14.0), new Vector2(maxf(vp.x - 160.0, 100.0), 60));
    this.close_button.position = new Vector2(vp.x - 66.0 - 29.0, t + (HEAD_H - 14.0) * 0.5 - 29.0);
    UiKit.place(this._scroll, new Vector2(0, t + HEAD_H), new Vector2(vp.x, vp.y - t - HEAD_H));
    this._body.position = new Vector2((vp.x - UiKit.DESIGN_W) * 0.5, BODY_PAD - BODY_TOP);
    this._fit_content();
  }


  /** Top of the sheet in screen px. */
  sheet_top() {
    return this._sheet_top;
  }


  /** Sizes the scroll to the lowest visible body row. */
  _fit_content() {
    if (this._inner == null) {
      return;
    }
    let low = BODY_TOP;
    for (const ch of this._body.get_children()) {
      const c = ch instanceof Control ? ch : null;
      if (c == null || !c.visible || c.is_queued_for_deletion()) {
        continue;
      }
      low = maxf(low, c.position.y + c.size.y);
    }
    const h = low - BODY_TOP + BODY_PAD + BOTTOM_PAD;
    const w = this.get_viewport().get_visible_rect().size.x;
    if (absf(h - this._content_h) > 0.5 || absf(this._inner.custom_minimum_size.x - w) > 0.5) {
      this._content_h = h;
      this._inner.custom_minimum_size = new Vector2(w, h);
    }
  }


  /** Scrolls `c` (a control inside the body) into view. */
  reveal(c) {
    if (c == null || this._scroll == null || !this.is_ancestor_of(c)) {
      return;
    }
    this._fit_content();
    this._scroll.ensure_control_visible(c);
  }


  _on_catcher_input(event) {
    if (event instanceof InputEventMouseButton) {
      const mb = event;
      if (mb.pressed && mb.button_index === MOUSE_BUTTON_LEFT) {
        this.catcher.accept_event();
        if (this._allowed('panel_close')) {
          this.close_pressed.emit();
        }
      }
    }
  }


  // ================================================================ builders
  /** Info card at INFO_Y: icon tile, title, paragraph and a divider above the
   *  stat columns (add them with _make_stat). */
  _make_info(icon_name, title, text, text_lines = 3) {
    const info = UiKit.card(UiKit.CARD, 18.0, 5);
    this._body.add_child(info);
    UiKit.place(info, new Vector2(15, INFO_Y), new Vector2(690, INFO_H));
    const tile = UiKit.panel(this.tile_color, 18.0);
    info.add_child(tile);
    UiKit.place(tile, new Vector2(20, 22), new Vector2(132, 132));
    const ic = new UiIcon(icon_name, new Vector2(112, 112));
    ic.position = new Vector2(10, 10);
    tile.add_child(ic);
    UiKit.label_in(info, title, new Vector2(172, 14), new Vector2(480, 52), 36, UiKit.MAROON, HORIZONTAL_ALIGNMENT_LEFT);
    const fs = text_lines <= 3 ? 20 : 18;
    UiKit.para(info, text, new Vector2(172, 64), 495.0, fs, UiKit.INK_SOFT, text_lines);
    const div = new ColorRect();
    div.color = new Color(0, 0, 0, 0.1);
    div.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    info.add_child(div);
    UiKit.place(div, new Vector2(20, 176), new Vector2(650, 2));
    return info;
  }


  /** Stat column inside the info card; returns its value label. */
  _make_stat(info, caption, col, icon_name, value, x, w = 220.0) {
    const c = UiKit.stat_column(caption, col, icon_name, col, Color.WHITE, value, w);
    info.add_child(c);
    UiKit.place(c, new Vector2(x, 186), new Vector2(w, 140));
    const v = c.get_node('Value');
    return v instanceof Label ? v : null;
  }


  /** Row card in the body column. */
  _row_card(y, h) {
    const card = UiKit.card(UiKit.CARD, 16.0, 5);
    this._body.add_child(card);
    UiKit.place(card, new Vector2(15, y), new Vector2(690, h));
    return card;
  }


  /** Saffron purchase button at the right of a row card. */
  _row_button(card, caption, y) {
    const btn = new UiButton(caption, UiKit.SAFFRON, BTN_SIZE.copy());
    btn.set_font_sizes(20, 24);
    btn.big_ring = true;
    card.add_child(btn);
    btn.position = new Vector2(690.0 - BTN_SIZE.x - 18.0, y);
    return btn;
  }


  /** Colours a stat column (caption, icon disc, value) with a tone colour. */
  _tone_stat(value, col) {
    if (value == null) {
      return;
    }
    value.add_theme_color_override('font_color', col);
    const column = value.get_parent();
    if (column == null) {
      return;
    }
    for (const ch of column.get_children()) {
      if (ch instanceof UiIcon) {
        ch.set_bg(col);
      } else if (ch instanceof Label && ch !== value) {
        ch.add_theme_color_override('font_color', col);
      }
    }
  }


  // ================================================================ actions
  _allowed(id) {
    return !callable_valid(this.gate) || bool(this.gate(id));
  }


  _on_cash_changed(_cash) {
    if (this.visible) {
      this._refresh_buttons();
    }
  }


  _on_close() {
    if (!this._allowed('panel_close')) {
      return;
    }
    this.close_button.juice();
    this.close_pressed.emit();
  }


  /** J5: a label flickers pale for 0.15 s after a purchase. */
  _flicker(l) {
    if (l == null) {
      return;
    }
    l.modulate = new Color(2.2, 2.2, 2.2, 1.0);
    l.create_tween().tween_property(l, 'modulate', Color.WHITE, 0.15);
  }
}

export default UiFullPanel;
