// Port of scripts/v3/ui/year_chip.gd @ d9433ed+ (17 Dec 2026, Godot 4.7.2). Keep in step.
//
// Year one, Stage 1 (17 Dec 2026): the month chip on the HUD. Hud places it
// under the bottleneck meter (x 12; the festival button moves under it) and
// shows it while the year runs (Game.year_on(), after the tutorial). A
// maroon pill with a marigold edge: the month's name ("APRIL") and
// "GOALS 1/3" (or "BOOKS READY" once every goal is met, "MY JOURNEY" past
// the data). A red "!" while the hisaab waits or a pay goal is affordable.
// A tap, when the gate allows "year_chip", emits pressed() (UiRoot opens the
// goals card, or the hisaab card once the month is done).
// (No class_name: Hud preloads it.)
import {
  Control, Panel, Node, Vector2, Color, HORIZONTAL_ALIGNMENT_LEFT, str, int, bool, maxf, dget, is_dict, fmt,
  callable_valid,
} from '../../../gd/index.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiButton } from './ui_button.js';

const SIZE = new Vector2(178, 66);
const POLL_S = 1.0;

export class YearChip extends Control {
  static SIZE = SIZE;
  static POLL_S = POLL_S;

  /** (id: String) -> bool: Hud's gate (UiRoot.can_press). */
  gate = null;

  _btn = null;
  _month_lbl = null;
  _sub = null;
  _badge = null;
  _poll = 0.0;
  _sig = '';

  constructor() {
    super();
    this.add_signals('pressed');
    this.custom_minimum_size = SIZE;
    this.size = SIZE;
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._btn = new UiButton('', UiKit.MAROON, SIZE);
    this._btn.name = 'YearFace';
    this._btn.radius = 18.0;
    this._btn.lip_px = 5.0;
    this._btn.tapped.connect(this.cb('_on_tapped'));
    this.add_child(this._btn);
    const edge = new Panel();
    edge.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    const sb = UiKit.box(new Color(0, 0, 0, 0), 18.0);
    sb.set_border_width_all(3);
    sb.border_color = UiKit.MARIGOLD;
    edge.add_theme_stylebox_override('panel', sb);
    UiKit.place(edge, Vector2.ZERO, SIZE.sub(new Vector2(0, 5)));
    this.add_child(edge);
    const cal = new UiIcon('clock', new Vector2(34, 34), UiKit.MARIGOLD);
    cal.position = new Vector2(10, 13);
    cal.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.add_child(cal);
    this._month_lbl = UiKit.label_in(this, '', new Vector2(50, 4), new Vector2(SIZE.x - 58.0, 32), 25, Color.WHITE,
      HORIZONTAL_ALIGNMENT_LEFT, 4, UiKit.MAROON_DARK);
    this._month_lbl.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this._sub = UiKit.label_in(this, '', new Vector2(50, 33), new Vector2(SIZE.x - 58.0, 24), 17, UiKit.MARIGOLD_PALE,
      HORIZONTAL_ALIGNMENT_LEFT, 3, UiKit.MAROON_DARK);
    this._sub.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this._badge = new UiIcon('excl', new Vector2(26, 26), Color.WHITE, UiKit.BADGE_RED);
    this._badge.pad = 0.25;
    this._badge.position = new Vector2(SIZE.x - 18.0, -8);
    this._badge.visible = false;
    this.add_child(this._badge);
    this.set_process(true);
  }

  _ready() {
    UiKit.gconnect('year_changed', this.cb('refresh'));
    UiKit.gconnect('cash_changed', this.cb('_on_cash'));
    this.refresh();
  }

  /** The pill (the coach-hand / anchor target). */
  face() {
    return this._btn;
  }

  static _state() {
    const v = UiKit.gcall('year_state', [], {});
    return is_dict(v) ? v : {};
  }

  /** Re-reads Game.year_state(): name, goals count, the "!". */
  refresh(_v = null) {
    const st = YearChip._state();
    if (!bool(dget(st, 'on', false))) {
      return;
    }
    let nm = str(dget(st, 'name', ''));
    let sub = '';
    let alert = false;
    if (bool(dget(st, 'past_data', false))) {
      // (Stage 5: past March the chip opens the year review)
      nm = this.tr('MY JOURNEY');
      sub = this.tr('THE YEAR');
    } else if (bool(dget(st, 'done', false))) {
      sub = this.tr('BOOKS READY');
      alert = true;
    } else {
      sub = this.tr('GOALS {a}/{b}').replaceAll('{a}', str(int(dget(st, 'met', 0)))).replaceAll('{b}', str(int(dget(st, 'total', 0))));
      const gv = dget(st, 'goals', []);
      if (Array.isArray(gv)) {
        for (const g of gv) {
          if (is_dict(g) && bool(dget(g, 'can_pay', false))) {
            alert = true;
          }
        }
      }
    }
    // "SEPTEMBER" and "MY JOURNEY" do not fit at the full size
    this._month_lbl.add_theme_font_size_override('font_size', nm.length <= 8 ? 25 : 20);
    const sig = fmt('%s|%s|%s', nm, sub, str(alert));
    if (sig === this._sig) {
      return;
    }
    this._sig = sig;
    this._month_lbl.text = nm;
    this._sub.text = sub;
    this._badge.visible = alert;
  }

  _on_cash(_c = null) {
    this._poll = maxf(this._poll, POLL_S - 0.25);
  }

  _process(delta) {
    if (!this.is_visible_in_tree()) {
      return;
    }
    this._poll += delta;
    if (this._poll >= POLL_S) {
      this._poll = 0.0;
      this.refresh();
    }
  }

  _on_tapped() {
    if (callable_valid(this.gate) && !bool(this.gate('year_chip'))) {
      return;
    }
    this._btn.juice();
    this.pressed.emit();
  }
}

export default YearChip;
