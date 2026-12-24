// Port of scripts/v3/ui/branch_popup.gd @ 8ab45e1+ (23 Dec 2026, Stage 5, Godot 4.7.2). Keep in step.
//
// Year one, Stage 5 (23 Dec 2026): the OLD DHABA card. UiRoot creates it on
// the popup layer and opens it with open_branch() as popup "branch" (the
// month card's OLD DHABA button, once the dhaba moved to NH 48). (No
// class_name: UiRoot preloads it.) Pinky at work at the old chai counter
// (PICTURE, tools/blender/lohri_build.py), and what the branch does
// (Game.branch_state()): sends a minute, in her galla now, sent so far.
// Nothing to buy or collect: she sends the money over by herself.
// Signal: close_pressed (X).
import {
  Control, Panel, Node, TextureRect, ResourceLoader, Vector2, Color, OS, TextServer, HORIZONTAL_ALIGNMENT_CENTER,
  HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_RIGHT, VERTICAL_ALIGNMENT_CENTER, print, fmt, str, float, dget, is_dict, load,
} from '../../../gd/index.js';
import { UiKit } from './ui_kit.js';
import { Fmt } from '../core/fmt.js';

const DESIGN = new Vector2(600, 760);
const HEAD_H = 92.0;
const PAD = 28.0;
const PIC = new Vector2(544, 302);
const ROW_H = 66.0;
const PICTURE = 'res://assets/textures/branch_card.png';

export class BranchPopup extends Control {
  static DESIGN = DESIGN;
  static PICTURE = PICTURE;

  close_button = null;
  _body = null;
  _text = null;
  _vals = [];
  _poll = 0.0;

  constructor() {
    super();
    this.add_signals('close_pressed');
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
    const s = UiKit.fit_scale(this.get_viewport(), DESIGN, new Vector2(40, 80));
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
      const st = this._state();
      print(fmt('[ui] old dhaba card: %.2f a minute, sent %.2f', float(dget(st, 'per_min', 0.0)), float(dget(st, 'paid', 0.0))));
    }
  }

  _state() {
    const v = UiKit.gcall('branch_state', [], {});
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
    UiKit.label_in(head, 'THE OLD DHABA', new Vector2(0, 12), new Vector2(DESIGN.x, 64), 32, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK);
    this.close_button = UiKit.close_button(52.0);
    this.close_button.position = new Vector2(DESIGN.x - 68.0, (HEAD_H - 52.0) * 0.5);
    this.close_button.tapped.connect(this.cb('_on_close'));
    head.add_child(this.close_button);
    const frame = UiKit.panel(UiKit.TEAL_LIGHT, 14.0, 3, UiKit.MAROON);
    frame.clip_contents = true;
    frame.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._body.add_child(frame);
    UiKit.place(frame, new Vector2(PAD, HEAD_H + 20.0), PIC);
    if (ResourceLoader.exists(PICTURE)) {
      const pic = new TextureRect();
      pic.texture = load(PICTURE);
      pic.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      pic.expand_mode = TextureRect.EXPAND_IGNORE_SIZE;
      pic.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED;
      frame.add_child(pic);
      UiKit.place(pic, new Vector2(3, 3), PIC.sub(new Vector2(6, 6)));
    }
    this._text = UiKit.label_in(this._body, '', new Vector2(PAD, HEAD_H + 326.0), new Vector2(DESIGN.x - PAD * 2.0, 88), 22, UiKit.INK,
      HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
    this._text.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this._text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
    const names = ['Sends you every minute', 'In the galla now', 'Sent so far'];
    for (let k = 0; k < names.length; k++) {
      const row = UiKit.panel(UiKit.CARD, 16.0, 3, UiKit.CARD.darkened(0.16));
      row.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      this._body.add_child(row);
      UiKit.place(row, new Vector2(PAD, HEAD_H + 416.0 + k * (ROW_H + 10.0)), new Vector2(DESIGN.x - PAD * 2.0, ROW_H));
      const nl = UiKit.label_in(row, names[k], new Vector2(20, 0), new Vector2(320, ROW_H), 24, UiKit.INK,
        HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
      nl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
      const v = UiKit.label_in(row, '', new Vector2(DESIGN.x - PAD * 2.0 - 220.0, 0), new Vector2(200, ROW_H), 26,
        UiKit.MAROON, HORIZONTAL_ALIGNMENT_RIGHT);
      v.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
      v.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
      this._vals.push(v);
    }
  }

  /** Re-reads Game.branch_state(). */
  refresh() {
    const st = this._state();
    this._text.text = this.tr('{name} runs it now. A quarter of what it took on the day you moved comes to you, day and night.')
      .replaceAll('{name}', str(dget(st, 'manager', 'Pinky')));
    this._vals[0].text = Fmt.money(float(dget(st, 'per_min', 0.0)));
    this._vals[1].text = Fmt.money(float(dget(st, 'galla', 0.0)));
    this._vals[2].text = Fmt.money(float(dget(st, 'paid', 0.0)));
  }

  _process(delta) {
    if (!this.is_open()) {
      return;
    }
    this._poll += delta;
    if (this._poll >= 0.5) {
      this._poll = 0.0;
      this.refresh();
    }
  }
}

export default BranchPopup;
