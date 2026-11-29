// Port of scripts/v3/ui/neighbours_popup.gd @ df58165 + friend visits step 3 (uncommitted, 29 Nov 2026) (Godot 4.7.2). Keep in step.
import {
  Control, Panel, ColorRect, Vector2, Color, HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_CENTER, fmt, dget,
  bindv, str, int, bool,
} from '../../../gd/index.js';
import { Game, Sfx } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiButton } from './ui_button.js';
import { UiScroll } from './ui_scroll.js';
import { VisitCard } from './visit_card.js';

// (No class_name: UiRoot preloads it.)
// Friend visits, step 3 (docs/visits/design.md): NEIGHBOURS, the dhabas this
// player has visited before (Game.visit_neighbours(), newest first, up to
// visits.neighbours_max). One row each: the kind of dhaba and its highway,
// its dishes, "Visited today" when it was, and VISIT, which opens that
// dhaba's card with fresh numbers from the server (Game.visit_open_link);
// the card's own VISIT then walks in. So one shared link is enough: after
// the first visit the friend's dhaba is always one tap away.
// Opened from Settings (NEIGHBOURS, under SHOW MY DHABA) through
// UiRoot.open_neighbours(). Like the card it sits on the visit layer and
// does not touch UiRoot.current_popup; back or CLOSE closes it.
// Captions are English only (Hindi is frozen; they join the Hindi backlog).

//   const VisitCard := preload("res://scripts/v3/ui/visit_card.gd")  -> the import

const DESIGN = new Vector2(600, 860);
const ROW = new Vector2(552, 112);
const LIST_TOP = 108.0;
const LIST_H = 640.0;
const VISIT_BTN = new Vector2(150, 68);
const DIM_ALPHA = 0.5;
const EMPTY_TEXT = "No neighbours yet. Open a friend's link to visit their dhaba, and it will be kept here.";

export class NeighboursPopup extends Control {
  static get VisitCard() { return VisitCard; }
  static DESIGN = DESIGN;
  static ROW = ROW;
  static LIST_TOP = LIST_TOP;
  static LIST_H = LIST_H;
  static VISIT_BTN = VISIT_BTN;
  static DIM_ALPHA = DIM_ALPHA;
  static EMPTY_TEXT = EMPTY_TEXT;

  close_button = null;
  rows = [];             // [{code, visit: UiButton, card: Control}]

  _dim = null;
  _body = null;
  _scroll = null;
  _empty = null;
  _tw = null;
  _open = false;

  constructor() {
    super();
    // signal closed()
    this.add_signals('closed');
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.visible = false;
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    this._layout();
  }

  is_open() {
    return this._open;
  }

  open() {
    if (this._open) {
      return;
    }
    this._open = true;
    this.visible = true;
    this._rebuild();
    this._layout();
    if (this._tw != null && this._tw.is_valid()) {
      this._tw.kill();
    }
    this._dim.color = this._dim.color.with_a(0.0);
    this._body.modulate = this._body.modulate.with_a(0.0);
    this._tw = this.create_tween().set_parallel(true);
    this._tw.tween_property(this._dim, 'color:a', DIM_ALPHA, 0.15);
    this._tw.tween_property(this._body, 'modulate:a', 1.0, 0.12);
    Sfx.play('pop', 0.02);
  }

  close() {
    if (!this._open) {
      return;
    }
    this._open = false;
    if (this._tw != null && this._tw.is_valid()) {
      this._tw.kill();
    }
    this._tw = this.create_tween().set_parallel(true);
    this._tw.tween_property(this._dim, 'color:a', 0.0, 0.1);
    this._tw.tween_property(this._body, 'modulate:a', 0.0, 0.1);
    this._tw.chain().tween_callback(this.cb('hide'));
    this.closed.emit();
  }

  /** One row's second line (static: tests and the web port read the same text). */
  static detail_for(n) {
    const s = dget(n, 'summary', {});
    let text = fmt('%d dishes', int(dget(s, 'dishes', 0)));
    if (bool(dget(n, 'today', false))) {
      text += ' · Visited today';
    }
    return text;
  }

  _rebuild() {
    for (const r of this.rows) {
      r['card'].queue_free();
    }
    this.rows.clear();
    const list = Game.visit_neighbours();
    this._empty.visible = list.is_empty();
    for (const v of list) {
      const n = v;
      const card = UiKit.panel(UiKit.CARD, 18.0, 3, UiKit.MARIGOLD);
      card.custom_minimum_size = ROW;
      this._scroll.content.add_child(card);
      UiKit.label_in(card, VisitCard.title_for(dget(n, 'summary', {})), new Vector2(22, 16),
        new Vector2(ROW.x - VISIT_BTN.x - 60.0, 40), 26, UiKit.MAROON, HORIZONTAL_ALIGNMENT_LEFT);
      UiKit.label_in(card, NeighboursPopup.detail_for(n), new Vector2(22, 60), new Vector2(ROW.x - VISIT_BTN.x - 60.0, 34), 20,
        UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
      const b = new UiButton('VISIT', UiKit.SAFFRON, VISIT_BTN);
      b.name = 'NeighbourVisit';
      b.set_font_sizes(24);
      b.position = new Vector2(ROW.x - VISIT_BTN.x - 18.0, (ROW.y - VISIT_BTN.y) * 0.5);
      const c = str(dget(n, 'code', ''));
      b.tapped.connect(bindv(this.cb('_on_visit'), c));
      card.add_child(b);
      this.rows.append({ 'code': c, 'visit': b, 'card': card });
    }
    this._scroll.scroll_to_top();
  }

  _build() {
    this._dim = new ColorRect();
    this._dim.color = new Color(0, 0, 0, 0);
    this._dim.mouse_filter = Control.MOUSE_FILTER_STOP;
    this.add_child(this._dim);
    this._dim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._body = new Control();
    this._body.mouse_filter = Control.MOUSE_FILTER_STOP;
    this._body.size = DESIGN;
    this._body.pivot_offset = DESIGN.mul(0.5);
    this.add_child(this._body);
    const card = UiKit.panel(UiKit.PAPER, 26.0, 4, UiKit.MAROON);
    this._body.add_child(card);
    UiKit.place(card, Vector2.ZERO, DESIGN);
    const head = new Panel();
    head.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    const hsb = UiKit.box(UiKit.MAROON, 0.0);
    hsb.corner_radius_top_left = 26;
    hsb.corner_radius_top_right = 26;
    hsb.border_width_bottom = 5;
    hsb.border_color = UiKit.MARIGOLD;
    head.add_theme_stylebox_override('panel', hsb);
    this._body.add_child(head);
    UiKit.place(head, Vector2.ZERO, new Vector2(DESIGN.x, 92));
    UiKit.label_in(head, 'NEIGHBOURS', new Vector2(0, 12), new Vector2(DESIGN.x, 64), 32, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK);
    this._scroll = new UiScroll();
    this._scroll.name = 'List';
    this._body.add_child(this._scroll);
    UiKit.place(this._scroll, new Vector2((DESIGN.x - ROW.x) * 0.5, LIST_TOP), new Vector2(ROW.x, LIST_H));
    this._scroll.content.add_theme_constant_override('separation', 12);
    this._empty = UiKit.para(this._body, EMPTY_TEXT, new Vector2(48, LIST_TOP + 60.0), DESIGN.x - 96.0, 24, UiKit.INK_SOFT, 4);
    this._empty.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER;
    this.close_button = new UiButton('CLOSE', UiKit.TEAL_DARK, new Vector2(300, 68));
    this.close_button.name = 'NeighboursClose';
    this.close_button.set_font_sizes(24);
    this.close_button.press_sound = 'tap';
    this.close_button.position = new Vector2((DESIGN.x - 300.0) * 0.5, DESIGN.y - 68.0 - 24.0);
    this.close_button.tapped.connect(this.cb('_on_close'));
    this._body.add_child(this.close_button);
  }

  _fit() {
    return UiKit.fit_scale(this.get_viewport(), DESIGN, new Vector2(40, 80));
  }

  _layout() {
    if (this._body == null) {
      return;
    }
    const vp = this.get_viewport().get_visible_rect().size;
    const s = this._fit();
    this._body.scale = new Vector2(s, s);
    this._body.position = vp.sub(DESIGN).mul(0.5).round();
  }

  /** VISIT on a row: this list closes and that dhaba's card opens (UiRoot
   *  shows it as soon as the module has it). */
  _on_visit(code) {
    this.close();
    Game.visit_open_link(code);
  }

  _on_close() {
    this.close_button.juice();
    this.close();
  }
}
export default NeighboursPopup;
