// Port of scripts/v3/ui/review_popup.gd @ 8ab45e1+ (23 Dec 2026, Stage 5, Godot 4.7.2). Keep in step.
//
// Year one, Stage 5 (23 Dec 2026): MY JOURNEY, the year review. UiRoot
// creates it on the popup layer and opens it with open_review() as popup
// "review": by itself once March's books are closed and the Holi scene has
// played (MunshiNotes), later from the month chip, which reads MY JOURNEY
// from then on. (No class_name: UiRoot preloads it.) Game.year_review():
//  - Rani's words, every month with its minutes (two columns of six), the
//    year's totals (time, money, bills, festival guests, junior partners,
//    recipe stars), a hint at the next region, KEEP PLAYING.
// Signals: close_pressed (X), keep_playing.
import {
  Control, Panel, Node, Vector2, Color, OS, TextServer, HORIZONTAL_ALIGNMENT_CENTER, HORIZONTAL_ALIGNMENT_LEFT,
  HORIZONTAL_ALIGNMENT_RIGHT, VERTICAL_ALIGNMENT_CENTER, print, fmt, str, int, float, roundf, dget, is_dict,
} from '../../../gd/index.js';
import { UiKit } from './ui_kit.js';
import { UiButton } from './ui_button.js';
import { NarratorFace } from './narrator_face.js';
import { Fmt } from '../core/fmt.js';

const DESIGN = new Vector2(620, 1088);
const HEAD_H = 92.0;
const PAD = 26.0;
const M_H = 44.0;
const T_H = 54.0;
const TOTALS = ['Time played', 'Money earned', 'Bills paid', 'Festival guests', 'Junior partners', 'Recipe stars'];

export class ReviewPopup extends Control {
  static DESIGN = DESIGN;

  close_button = null;
  keep_button = null;
  _body = null;
  _line = null;
  _next = null;
  _months = [];        // [{name, val}] x 12
  _vals = [];

  constructor() {
    super();
    this.add_signals('close_pressed');
    this.add_signals('keep_playing');
    this.visible = false;
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    this._layout();
  }

  close() {
    if (this.visible) {
      UiKit.fade(this, 0.0, 0.1);
    }
  }

  is_open() {
    return this.visible && this.modulate.a > 0.0;
  }

  _layout() {
    const vp = this.get_viewport().get_visible_rect().size;
    const s = UiKit.fit_scale(this.get_viewport(), DESIGN, new Vector2(40, 60));
    this._body.scale = new Vector2(s, s);
    this._body.position = vp.sub(DESIGN.mul(s)).mul(0.5).round();
  }

  _on_close() {
    this.close_button.juice();
    this.close_pressed.emit();
  }

  open() {
    this.refresh();
    UiKit.kill_fade(this);
    this.visible = true;
    this.modulate = this.modulate.with_a(1.0);
    if (OS.is_debug_build()) {
      print(fmt('[ui] year review: %d months', dget(this._review(), 'months', []).length));
    }
  }

  _review() {
    const v = UiKit.gcall('year_review', [], {});
    return is_dict(v) ? v : {};
  }

  _build() {
    this._body = new Control();
    this._body.mouse_filter = Control.MOUSE_FILTER_STOP;
    this._body.size = DESIGN;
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
    UiKit.place(head, Vector2.ZERO, new Vector2(DESIGN.x, HEAD_H));
    UiKit.label_in(head, 'MY JOURNEY', new Vector2(0, 12), new Vector2(DESIGN.x, 64), 34, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK);
    this.close_button = UiKit.close_button(52.0);
    this.close_button.position = new Vector2(DESIGN.x - 68.0, (HEAD_H - 52.0) * 0.5);
    this.close_button.tapped.connect(this.cb('_on_close'));
    head.add_child(this.close_button);
    const face = NarratorFace.make(104.0);
    face.position = new Vector2(PAD, HEAD_H + 36.0);
    this._body.add_child(face);
    const w = DESIGN.x - PAD * 2.0;
    const bubble = UiKit.panel(UiKit.CARD, 18.0, 3, UiKit.CARD.darkened(0.16));
    bubble.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._body.add_child(bubble);
    UiKit.place(bubble, new Vector2(PAD + 118.0, HEAD_H + 18.0), new Vector2(w - 118.0, 142));
    this._line = UiKit.label_in(bubble, '', new Vector2(16, 6), new Vector2(w - 150.0, 130), 22, UiKit.INK,
      HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
    this._line.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this._line.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
    this._line.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    // the twelve months, two columns of six
    const cw = (w - 12.0) * 0.5;
    const y0 = HEAD_H + 176.0;
    for (let k = 0; k < 12; k++) {
      const col = k < 6 ? 0 : 1;
      const row = UiKit.panel(UiKit.CARD, 12.0, 2, UiKit.CARD.darkened(0.12));
      row.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      this._body.add_child(row);
      UiKit.place(row, new Vector2(PAD + col * (cw + 12.0), y0 + (k % 6) * (M_H + 6.0)), new Vector2(cw, M_H));
      const nl = UiKit.label_in(row, '', new Vector2(14, 0), new Vector2(cw - 120.0, M_H), 20, UiKit.INK, HORIZONTAL_ALIGNMENT_LEFT);
      nl.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
      const vl = UiKit.label_in(row, '', new Vector2(cw - 112.0, 0), new Vector2(98, M_H), 20, UiKit.TEAL_DARK, HORIZONTAL_ALIGNMENT_RIGHT);
      vl.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
      this._months.push({ name: nl, val: vl });
    }
    // the year's totals
    const y1 = y0 + 6.0 * (M_H + 6.0) + 10.0;
    for (let k = 0; k < TOTALS.length; k++) {
      const row2 = UiKit.panel(UiKit.MARIGOLD_PALE, 14.0, 3, UiKit.MARIGOLD);
      row2.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      this._body.add_child(row2);
      const cx = k % 2;
      const ry = Math.trunc(k / 2);
      UiKit.place(row2, new Vector2(PAD + cx * (cw + 12.0), y1 + ry * (T_H + 34.0)), new Vector2(cw, T_H + 26.0));
      UiKit.label_in(row2, TOTALS[k], new Vector2(0, 2), new Vector2(cw, 30), 19, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_CENTER,
        0, UiKit.INK, 'body');
      const v = UiKit.label_in(row2, '', new Vector2(0, 28), new Vector2(cw, 44), 28, UiKit.MAROON);
      v.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
      this._vals.push(v);
    }
    this._next = UiKit.label_in(this._body, '', new Vector2(PAD, y1 + 3.0 * (T_H + 34.0) + 2.0), new Vector2(w, 90), 21, UiKit.INK_SOFT,
      HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
    this._next.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this._next.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
    this.keep_button = new UiButton('KEEP PLAYING', UiKit.SAFFRON, new Vector2(420, 90));
    this.keep_button.name = 'KeepPlaying';
    this.keep_button.set_font_sizes(28);
    this.keep_button.big_ring = true;
    this.keep_button.position = new Vector2((DESIGN.x - 420.0) * 0.5, DESIGN.y - 90.0 - 34.0);
    this.keep_button.tapped.connect(this.cb('_on_keep'));
    this._body.add_child(this.keep_button);
  }

  /** Re-reads Game.year_review(). */
  refresh() {
    const rv = this._review();
    this._line.text = this.tr('One chai counter to two dhabas, Bhaiya. And Papa-ji put the colour on your face himself. What a year!');
    this._next.text = this.tr('NEXT: truckers keep talking about the road to Gujarat. No good dhaba for 90 km, they say. One day, Bhaiya...');
    const mv = dget(rv, 'months', []);
    const ms = Array.isArray(mv) ? mv : [];
    for (let k = 0; k < this._months.length; k++) {
      const row = this._months[k];
      if (k < ms.length) {
        row.name.text = str(dget(ms[k], 'name', ''));
        row.val.text = this.tr('{n} min').replaceAll('{n}', str(int(roundf(float(dget(ms[k], 'play_s', 0.0)) / 60.0))));
      } else {
        row.name.text = '-';
        row.val.text = '';
      }
    }
    const mins = int(roundf(float(dget(rv, 'play_s', 0.0)) / 60.0));
    this._vals[0].text = this.tr('{h} h {m} min').replaceAll('{h}', str(Math.trunc(mins / 60))).replaceAll('{m}', str(mins % 60));
    this._vals[1].text = Fmt.money(float(dget(rv, 'earned', 0.0)));
    this._vals[2].text = Fmt.count(int(dget(rv, 'sales', 0)));
    this._vals[3].text = Fmt.count(int(dget(rv, 'guests', 0)));
    this._vals[4].text = str(int(dget(rv, 'partners', 0)));
    this._vals[5].text = str(int(dget(rv, 'stars', 0)));
  }

  _on_keep() {
    this.keep_button.juice();
    this.keep_playing.emit();
  }
}

export default ReviewPopup;
