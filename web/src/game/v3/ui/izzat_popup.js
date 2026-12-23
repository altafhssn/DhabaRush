// Port of scripts/v3/ui/izzat_popup.gd @ c53206d+ (22 Dec 2026, Stage 4, Godot 4.7.2). Keep in step.
//
// Year one, Stage 4 (22 Dec 2026): the IZZAT card. UiRoot creates it on the
// popup layer and opens it with open_izzat() as popup "izzat" (from the month
// card's IZZAT button once Izzat is open, December). (No class_name.)
//  - "Respect on the highway": the Izzat to spend and how it is earned.
//  - Three perks (Game.izzat_state()): cooks faster, waiters faster, better
//    prices; each 3 levels, its level pips and a BUY button with the Izzat
//    price (Game.izzat_buy(id)).
// Signals: close_pressed (X), bought(id).
import {
  Control, Panel, Node, Vector2, Rect2, Color, OS, TextServer, HORIZONTAL_ALIGNMENT_CENTER, HORIZONTAL_ALIGNMENT_LEFT,
  print, fmt, str, int, float, bool, dget, is_dict, minf, maxi, roundf,
} from '../../../gd/index.js';
import { Sfx } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiButton } from './ui_button.js';

const DESIGN = new Vector2(600, 860);
const HEAD_H = 92.0;
const PAD = 26.0;
const ROW_H = 130.0;
const NAMES = {cooks: 'QUICK HANDS', waiters: 'FAST FEET', prices: 'GOOD NAME'};
const WHAT = {cooks: 'Cooks work {p} % faster per level', waiters: 'Waiters walk {p} % faster per level',
  prices: 'Travellers pay {p} % more per level'};

/** Level pips: `filled` of `total` stars. (GDScript inner class Pips.) */
export class Pips extends Control {
  filled = 0;
  total = 3;

  _draw() {
    const s = minf(this.size.y, this.size.x / float(maxi(1, this.total)));
    for (let i = 0; i < this.total; i++) {
      const r = new Rect2(new Vector2(float(i) * s, 0.0), new Vector2(s, s));
      UiIcon.paint(this, 'star', r, i < this.filled ? UiKit.MARIGOLD : new Color(0.82, 0.76, 0.66));
    }
  }
}

export class IzzatPopup extends Control {
  static DESIGN = DESIGN;
  static HEAD_H = HEAD_H;
  static PAD = PAD;
  static ROW_H = ROW_H;
  static NAMES = NAMES;
  static WHAT = WHAT;
  static Pips = Pips;

  close_button = null;
  buy_buttons = {};    // perk id -> UiButton

  _body = null;
  _pts = null;
  _how = null;
  _rows = {};          // perk id -> {sub, pips}

  constructor() {
    super();
    this.add_signals('close_pressed');
    this.add_signals('bought'); // (id: String)
    this.visible = false;
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    UiKit.gconnect('izzat_changed', this.cb('_on_changed'));
    this._layout();
  }

  open() {
    this.refresh();
    UiKit.kill_fade(this);
    this.visible = true;
    this.modulate = this.modulate.with_a(1.0);
    if (OS.is_debug_build()) {
      print(fmt('[ui] izzat card: %d Izzat', int(dget(UiKit.gcall('izzat_state', [], {}), 'pts', 0))));
    }
  }

  close() {
    if (this.visible) {
      UiKit.fade(this, 0.0, 0.1);
    }
  }

  is_open() {
    return this.visible && this.modulate.a > 0.0;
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
    UiKit.label_in(head, 'IZZAT', new Vector2(0, 12), new Vector2(DESIGN.x, 64), 32, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK);
    this.close_button = UiKit.close_button(52.0);
    this.close_button.position = new Vector2(DESIGN.x - 68.0, (HEAD_H - 52.0) * 0.5);
    this.close_button.tapped.connect(this.cb('_on_close'));
    head.add_child(this.close_button);
    const star = new UiIcon('star', new Vector2(54, 54), UiKit.MARIGOLD);
    star.position = new Vector2(DESIGN.x * 0.5 - 110.0, HEAD_H + 22.0);
    this._body.add_child(star);
    this._pts = UiKit.label_in(this._body, '', new Vector2(DESIGN.x * 0.5 - 50.0, HEAD_H + 18.0), new Vector2(220, 60), 38, UiKit.MAROON,
      HORIZONTAL_ALIGNMENT_LEFT);
    this._pts.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    const how = UiKit.label_in(this._body, '', new Vector2(PAD, HEAD_H + 86.0), new Vector2(DESIGN.x - PAD * 2.0, 70), 21, UiKit.INK_SOFT,
      HORIZONTAL_ALIGNMENT_CENTER, 0, UiKit.INK, 'body');
    how.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
    this._how = how;
    const w = DESIGN.x - PAD * 2.0;
    let k = 0;
    for (const id of ['cooks', 'waiters', 'prices']) {
      const p = UiKit.panel(UiKit.CARD, 16.0, 3, UiKit.CARD.darkened(0.16));
      p.name = 'Perk_' + id;
      p.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      this._body.add_child(p);
      UiKit.place(p, new Vector2(PAD, HEAD_H + 176.0 + float(k) * (ROW_H + 14.0)), new Vector2(w, ROW_H));
      UiKit.label_in(p, NAMES[id], new Vector2(18, 10), new Vector2(w - 220.0, 36), 26, UiKit.MAROON, HORIZONTAL_ALIGNMENT_LEFT);
      const sub = UiKit.label_in(p, '', new Vector2(18, 50), new Vector2(w - 220.0, 30), 19, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_LEFT,
        0, UiKit.INK, 'body');
      sub.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
      const pips = new Pips();
      pips.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      p.add_child(pips);
      UiKit.place(pips, new Vector2(18, 88), new Vector2(120, 26));
      const b = new UiButton('BUY', UiKit.SAFFRON, new Vector2(180, 84));
      b.name = 'Buy_' + id;
      b.set_font_sizes(22);
      b.position = new Vector2(w - 192.0, (ROW_H - 84.0) * 0.5);
      const pid = id;
      b.tapped.connect(() => this._on_buy(pid, b));
      p.add_child(b);
      this.buy_buttons[id] = b;
      this._rows[id] = {sub: sub, pips: pips};
      k += 1;
    }
  }

  /** Re-reads Game.izzat_state(). */
  refresh() {
    const v = UiKit.gcall('izzat_state', [], {});
    const st = is_dict(v) ? v : {};
    // (set here, not at build: the web port wraps a label's text set once it is in the tree)
    this._how.text = this.tr("Earned from festivals, month books and recipe stars.");
    this._pts.text = this.tr('{n} Izzat').replaceAll('{n}', str(int(dget(st, 'pts', 0))));
    const pv = dget(st, 'perks', []);
    for (const d of (Array.isArray(pv) ? pv : [])) {
      const id = str(dget(d, 'id', ''));
      if (!(id in this._rows)) {
        continue;
      }
      const r = this._rows[id];
      r['sub'].text = this.tr(WHAT[id]).replaceAll('{p}', str(int(roundf(float(dget(d, 'pct', 0.0)) * 100.0))));
      const pips = r['pips'];
      pips.filled = int(dget(d, 'level', 0));
      pips.total = int(dget(d, 'max', 3));
      pips.queue_redraw();
      const b = this.buy_buttons[id];
      const c = int(dget(d, 'cost', 0));
      b.visible = c > 0;
      if (c > 0) {
        b.set_cost(this.tr('{n} Izzat').replaceAll('{n}', str(c)), false);
        b.set_affordable(bool(dget(d, 'can', false)));
      }
    }
  }

  _layout() {
    const vp = this.get_viewport().get_visible_rect().size;
    const s = UiKit.fit_scale(this.get_viewport(), DESIGN, new Vector2(40, 80));
    this._body.scale = new Vector2(s, s);
    this._body.position = vp.sub(DESIGN.mul(s)).mul(0.5).round();
  }

  _on_changed(_v = null) {
    if (this.is_open()) {
      this.refresh();
    }
  }

  _on_close() {
    this.close_button.juice();
    this.close_pressed.emit();
  }

  _on_buy(id, b) {
    if (!bool(UiKit.gcall('izzat_buy', [id], false))) {
      b.deny();
      return;
    }
    b.juice();
    Sfx.play('claim');
    this.refresh();
    this.bought.emit(id);
  }
}
