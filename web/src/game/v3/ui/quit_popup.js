// Port of scripts/v3/ui/quit_popup.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, Panel, ColorRect, Tween, InputEventMouseButton, MOUSE_BUTTON_LEFT, Vector2, Color,
  HORIZONTAL_ALIGNMENT_CENTER, float, absf,
} from '../../../gd/index.js';
import { Game, Sfx } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiButton } from './ui_button.js';
import { Daftar } from './daftar.js';

// (No class_name: UiRoot preloads it, so a run without an editor rescan of
// the global class cache still finds it.)
// Android back at the top level (soft launch FLOW track, 2026-10-26; owner
// sprint item "phone feel"): "LEAVE THE DHABA?" with STAY (the main
// button) and LEAVE. UiRoot.handle_back() opens it when there is no panel
// or popup to close; a second back, a tap on the dim or STAY closes it.
// LEAVE emits answered(true): UiRoot saves, sends session_end and quits.
// The line under the title matches the offline rules (Game._grant_offline:
// nothing during the tutorial; after it, pay from 10 min away, 2 h cap).
// It sits on its own CanvasLayer (UiRoot.LAYER_QUIT, above Munshi-ji's box
// and the hand) and does not touch UiRoot.current_popup, so the tutorial's
// gates and the NEXT chip never see it. The game keeps running under it.
// Captions are English msgids (auto-translated; Hindi in i18n/hi.po).

const DESIGN = new Vector2(560, 384);
const BTN = new Vector2(230, 84);
const DIM_ALPHA = 0.5;
const MSG_EARN = 'Your staff keep earning while you are away (from 10 min, up to 2 h).';
// 8 Dec (CHOWKIDAR): the same line once the away limit is raised.
const MSG_EARN_H = 'Your staff keep earning while you are away (from 10 min, up to {h}).';
const MSG_SAVED = 'Your progress is saved. See you soon!';

export class QuitPopup extends Control {
  static DESIGN = DESIGN;
  static BTN = BTN;
  static DIM_ALPHA = DIM_ALPHA;
  static MSG_EARN = MSG_EARN;
  static MSG_EARN_H = MSG_EARN_H;
  static MSG_SAVED = MSG_SAVED;

  stay_button = null;
  leave_button = null;

  _dim = null;
  _body = null;
  _msg = null;
  _tw = null;
  _open = false;

  constructor() {
    super();
    // signal answered(leave: bool)
    this.add_signals('answered');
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

  /** MSG_EARN at the economy's own limit (2 h), MSG_EARN_H with the hours once
   *  the CHOWKIDAR has raised it. */
  static _earn_text() {
    const cap_s = float(UiKit.gcall('offline_cap_s', [], 7200.0));
    if (absf(cap_s - 7200.0) < 1.0) {
      return MSG_EARN;
    }
    return UiKit.t(MSG_EARN_H).replaceAll('{h}', Daftar.hours_text(cap_s / 3600.0));
  }

  open() {
    if (this._open) {
      return;
    }
    this._open = true;
    this.visible = true;
    this._msg.text = Game.is_tutorial_done() ? QuitPopup._earn_text() : MSG_SAVED;
    this._layout();
    if (this._tw != null && this._tw.is_valid()) {
      this._tw.kill();
    }
    this._dim.color = this._dim.color.with_a(0.0);
    this._body.modulate = this._body.modulate.with_a(0.0);
    this._body.scale = Vector2.ONE.mul(this._fit() * 0.86);
    this._tw = this.create_tween().set_parallel(true);
    this._tw.tween_property(this._dim, 'color:a', DIM_ALPHA, 0.15);
    this._tw.tween_property(this._body, 'modulate:a', 1.0, 0.12);
    this._tw.tween_property(this._body, 'scale', Vector2.ONE.mul(this._fit()), 0.25).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
    Sfx.play('pop', 0.02);
  }

  /** STAY (false) or LEAVE (true); also the second back press (false). */
  answer(leave) {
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
    this.answered.emit(leave);
  }

  _build() {
    this._dim = new ColorRect();
    this._dim.color = new Color(0, 0, 0, 0);
    this._dim.mouse_filter = Control.MOUSE_FILTER_STOP;
    this._dim.gui_input.connect(this.cb('_on_dim_input'));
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
    UiKit.label_in(head, 'LEAVE THE DHABA?', new Vector2(0, 12), new Vector2(DESIGN.x, 64), 32, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK);
    this._msg = UiKit.para(this._body, MSG_EARN, new Vector2(40, 116), DESIGN.x - 80.0, 23, UiKit.INK_SOFT, 3);
    this._msg.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER;
    const y = DESIGN.y - BTN.y - 34.0;
    this.stay_button = new UiButton('STAY', UiKit.SAFFRON, BTN);
    this.stay_button.name = 'QuitStay';
    this.stay_button.set_font_sizes(30);
    this.stay_button.big_ring = true;
    this.stay_button.position = new Vector2(DESIGN.x * 0.5 - BTN.x - 12.0, y);
    this.stay_button.tapped.connect(this.cb('_on_stay'));
    this._body.add_child(this.stay_button);
    this.leave_button = new UiButton('LEAVE', UiKit.TEAL_DARK, BTN);
    this.leave_button.name = 'QuitLeave';
    this.leave_button.set_font_sizes(30);
    this.leave_button.press_sound = 'tap';
    this.leave_button.position = new Vector2(DESIGN.x * 0.5 + 12.0, y);
    this.leave_button.tapped.connect(this.cb('_on_leave'));
    this._body.add_child(this.leave_button);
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
    // The pivot sits at the card's centre, so the scaled card stays centred.
    this._body.position = vp.sub(DESIGN).mul(0.5).round();
  }

  _on_stay() {
    this.stay_button.juice();
    this.answer(false);
  }

  _on_leave() {
    this.leave_button.juice();
    this.answer(true);
  }

  _on_dim_input(event) {
    if (!this._open) {
      return;
    }
    if (event instanceof InputEventMouseButton) {
      const mb = event;
      if (mb.pressed && mb.button_index === MOUSE_BUTTON_LEFT) {
        this.answer(false);
      }
    }
  }
}
export default QuitPopup;
