// Port of scripts/v3/ui/ui_button.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Button, BaseButton, BoxContainer, Control, ScrollContainer, absf, StyleBoxEmpty, StyleBoxFlat, VBoxContainer, HBoxContainer,
  Vector2, Color, Rect2, minf, maxf, int, HORIZONTAL_ALIGNMENT_CENTER,
} from '../../../gd/index.js';
import { Sfx } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiScroll } from './ui_scroll.js';

// Chunky painted-tin button: a face over a darker bottom lip (spec 4.3 button
// style, our palette), grey while unaffordable. Content is a caption, an
// optional cost row (note icon + amount) and optional glyph icons.
// Emits `tapped` on press (snappier than release; release inside scroll
// lists) and, with `hold_repeat`, again after 0.4 s at 6/s while held
// (spec 9.14). The owner runs the action and then calls juice() (J5 + J8)
// on success or deny() on failure.

const HOLD_DELAY = 0.4;
const HOLD_RATE = 6.0;

export class UiButton extends Button {
  // signal tapped

  static HOLD_DELAY = HOLD_DELAY;
  static HOLD_RATE = HOLD_RATE;

  face = UiKit.SAFFRON;
  lip = UiKit.SAFFRON.darkened(0.32);
  _radius_v = 20.0;
  get radius() { return this._radius_v; }
  set radius(v) {
    this._radius_v = v;
    this.set_meta('ui_radius', v);
    this._restyle();
  }
  _lip_px_v = 7.0;
  get lip_px() { return this._lip_px_v; }
  set lip_px(v) {
    this._lip_px_v = v;
    this._apply_offsets();
    this.queue_redraw();
  }
  affordable = true;
  hold_repeat = false;
  big_ring = false;
  press_sound = 'button_thunk';
  highlight = true;

  _sb_face = null;
  _sb_lip = null;
  _sb_hi = null;
  _col = null;
  _row = null;
  _glyph_top = null;
  _glyph_inline = null;
  _caption = null;
  _cost_row = null;
  _cost_icon = null;
  _cost = null;
  _scroll = null;
  // Audit 4 Dec 2026 (B3): a plain ScrollContainer above this button (the full
  // panels STAFF, MENU, BARAAT; the phone popup). As inside a UiScroll, the
  // button acts on release, and not when the finger moved to scroll.
  _plain_scroll = null;
  _down_pos = Vector2.ZERO;
  _down_scroll = 0;
  _down = false;
  _hold_t = 0.0;
  _rep_acc = 0.0;


  constructor(caption_text = '', color = UiKit.SAFFRON, min_size = new Vector2(200, 72)) {
    super();
    this.add_signals('tapped');
    this.face = new Color(color);
    this.lip = color.darkened(0.32);
    this.custom_minimum_size = min_size;
    this.size = min_size;
    this.focus_mode = Control.FOCUS_NONE;
    this.action_mode = BaseButton.ACTION_MODE_BUTTON_PRESS;
    this.mouse_filter = Control.MOUSE_FILTER_STOP;
    const empty = new StyleBoxEmpty();
    for (const k of ['normal', 'hover', 'pressed', 'disabled', 'focus', 'hover_pressed']) {
      this.add_theme_stylebox_override(k, empty);
    }
    this._sb_face = new StyleBoxFlat();
    this._sb_lip = new StyleBoxFlat();
    this._sb_hi = new StyleBoxFlat();
    for (const sb of [this._sb_face, this._sb_lip, this._sb_hi]) {
      const f = sb;
      f.anti_aliasing = true;
      f.corner_detail = 6;
    }
    this._sb_hi.bg_color = new Color(1, 1, 1, 0.16);
    this.radius = minf(20.0, min_size.y * 0.5);

    this._col = new VBoxContainer();
    this._col.alignment = BoxContainer.ALIGNMENT_CENTER;
    this._col.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._col.add_theme_constant_override('separation', -8);
    this.add_child(this._col);
    this._col.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);

    this._row = new HBoxContainer();
    this._row.alignment = BoxContainer.ALIGNMENT_CENTER;
    this._row.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._row.add_theme_constant_override('separation', 8);
    this._col.add_child(this._row);
    this._caption = UiKit.label(caption_text, 24, Color.WHITE, 7, this._outline_color());
    this._caption.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER;
    this._caption.visible = caption_text !== '';
    this._row.add_child(this._caption);

    this._cost_row = new HBoxContainer();
    this._cost_row.alignment = BoxContainer.ALIGNMENT_CENTER;
    this._cost_row.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._cost_row.add_theme_constant_override('separation', 6);
    this._cost_row.visible = false;
    this._col.add_child(this._cost_row);
    this._cost_icon = new UiIcon('note', new Vector2(33, 22));
    this._cost_icon.size_flags_vertical = Control.SIZE_SHRINK_CENTER;
    this._cost_row.add_child(this._cost_icon);
    this._cost = UiKit.label('', 24, Color.WHITE, 7, this._outline_color());
    this._cost_row.add_child(this._cost);
    this._apply_offsets();

    this.button_down.connect(this.cb('_on_down'));
    this.button_up.connect(this.cb('_on_up'));
    this.pressed.connect(this.cb('_on_pressed'));
    this.set_process(false);
  }


  _ready() {
    let p = this.get_parent();
    while (p != null) {
      if (p instanceof UiScroll) {
        this._scroll = p;
        this.action_mode = BaseButton.ACTION_MODE_BUTTON_RELEASE;
        break;
      }
      if (p instanceof ScrollContainer) {
        this._plain_scroll = p;
        this.action_mode = BaseButton.ACTION_MODE_BUTTON_RELEASE;
        break;
      }
      p = p.get_parent();
    }
  }

  // The finger moved to scroll since it came down on this button.
  _dragged() {
    if (this._scroll != null) {
      return this._scroll.drag_moved();
    }
    if (this._plain_scroll != null) {
      return absf(this.get_global_mouse_position().y - this._down_pos.y) > UiScroll.DRAG_THRESHOLD
        || this._plain_scroll.scroll_vertical !== this._down_scroll;
    }
    return false;
  }


  // ================================================================ content API
  set_caption(t) {
    this._caption.text = t;
    this._caption.visible = t !== '';
  }


  get_caption() {
    return this._caption.text;
  }


  /** Shows the note icon + amount row ("" hides it). */
  set_cost(t, show_note = true) {
    this._cost.text = t;
    this._cost_row.visible = t !== '';
    this._cost_icon.visible = show_note;
  }


  set_font_sizes(caption_px, cost_px = -1) {
    this._caption.add_theme_font_size_override('font_size', caption_px);
    if (cost_px > 0) {
      this._cost.add_theme_font_size_override('font_size', cost_px);
    }
  }


  /** Big icon above the caption (HUD square buttons, close X). */
  set_glyph(icon_name, sz, tint = Color.WHITE) {
    if (this._glyph_top == null) {
      this._glyph_top = new UiIcon(icon_name, sz, tint);
      this._glyph_top.size_flags_horizontal = Control.SIZE_SHRINK_CENTER;
      this._col.add_child(this._glyph_top);
      this._col.move_child(this._glyph_top, 0);
    } else {
      this._glyph_top.custom_minimum_size = sz;
      this._glyph_top.set_icon(icon_name);
      this._glyph_top.set_tint(tint);
    }
    return this._glyph_top;
  }


  /** Small icon left of the caption (tabs, FREE play icon). */
  set_glyph_inline(icon_name, sz, tint = Color.WHITE, bg = new Color(0, 0, 0, 0)) {
    if (this._glyph_inline == null) {
      this._glyph_inline = new UiIcon(icon_name, sz, tint, bg);
      this._glyph_inline.size_flags_vertical = Control.SIZE_SHRINK_CENTER;
      this._row.add_child(this._glyph_inline);
      this._row.move_child(this._glyph_inline, 0);
    } else {
      this._glyph_inline.custom_minimum_size = sz;
      this._glyph_inline.set_icon(icon_name);
    }
    return this._glyph_inline;
  }


  set_caption_color(c, outline_c = new Color(0, 0, 0, 0), outline_px = -1) {
    this._caption.add_theme_color_override('font_color', c);
    if (outline_c.a > 0.0) {
      this._caption.add_theme_color_override('font_outline_color', outline_c);
    }
    if (outline_px >= 0) {
      this._caption.add_theme_constant_override('outline_size', outline_px);
    }
  }


  set_face(c, lip_c = new Color(0, 0, 0, 0)) {
    this.face = new Color(c);
    this.lip = lip_c.a > 0.0 ? new Color(lip_c) : c.darkened(0.32);
    this._refresh_text_outline();
    this.queue_redraw();
  }


  set_affordable(on) {
    if (on === this.affordable) {
      return;
    }
    this.affordable = on;
    this._refresh_text_outline();
    this.queue_redraw();
  }


  /** J5 + J8 on a successful action. No vibration here: Haptics pulses only
   *  when a tap spends money (owner decision 8, 27 Oct: taps that spend
   *  nothing stay silent). */
  juice() {
    UiKit.press_juice(this, this.big_ring);
    if (this.press_sound !== '') {
      Sfx.play(this.press_sound, 0.03);
    }
  }


  /** Failed action (cannot afford, maxed): a small squash and the deny sound.
   *  Soft launch audio pass: through play_pitched (-4 dB): at Sfx's 0 dB the
   *  buzz was the loudest UI sound (-17.6 dB momentary, louder than CLAIM) and
   *  repeats on every tap of a grey LEVEL UP. */
  deny() {
    UiKit.punch(this, 0.95);
    Sfx.play_pitched('deny', 1.0);
  }


  // ================================================================ internals
  _outline_color() {
    const f = this.affordable ? this.face : UiKit.GREY_FACE;
    return f.darkened(0.55);
  }


  _refresh_text_outline() {
    const oc = this._outline_color();
    this._caption.add_theme_color_override('font_outline_color', oc);
    this._cost.add_theme_color_override('font_outline_color', oc);
  }


  _restyle() {
    if (this._sb_face == null) {
      return;
    }
    for (const sb of [this._sb_face, this._sb_lip, this._sb_hi]) {
      sb.set_corner_radius_all(int(this.radius));
    }
    this._sb_hi.set_corner_radius_all(int(maxf(this.radius - 4.0, 2.0)));
    this.queue_redraw();
  }


  _apply_offsets() {
    if (this._col == null) {
      return;
    }
    const shift = this._down ? (this.lip_px - 2.0) : 0.0;
    this._col.offset_top = shift;
    this._col.offset_bottom = -this.lip_px + shift;
  }


  _draw() {
    const on = this.affordable && !this.disabled;
    const f = on ? this.face : UiKit.GREY_FACE;
    const l = on ? this.lip : UiKit.GREY_LIP;
    const dm = this.get_draw_mode();
    const down = dm === BaseButton.DRAW_PRESSED || dm === BaseButton.DRAW_HOVER_PRESSED;
    const shift = down ? (this.lip_px - 2.0) : 0.0;
    const size = this.size;
    this._sb_lip.bg_color = l;
    this.draw_style_box(this._sb_lip, new Rect2(0.0, shift, size.x, size.y - shift));
    this._sb_face.bg_color = down ? f.darkened(0.1) : f;
    this.draw_style_box(this._sb_face, new Rect2(0.0, shift, size.x, size.y - this.lip_px));
    if (this.highlight && size.y > 30.0) {
      this.draw_style_box(this._sb_hi, new Rect2(5.0, shift + 4.0, size.x - 10.0, (size.y - this.lip_px) * 0.4));
    }
  }


  _on_down() {
    this._down = true;
    this._down_pos = this.get_global_mouse_position();
    if (this._plain_scroll != null) {
      this._down_scroll = this._plain_scroll.scroll_vertical;
    }
    this._apply_offsets();
    this.queue_redraw();
    if (this.hold_repeat) {
      this._hold_t = 0.0;
      this._rep_acc = 0.0;
      this.set_process(true);
    }
  }


  _on_up() {
    this._down = false;
    this._apply_offsets();
    this.queue_redraw();
    this.set_process(false);
  }


  _on_pressed() {
    if (this._dragged()) {
      return;
    }
    this.tapped.emit();
  }


  _process(delta) {
    if (!this._down || !this.is_visible_in_tree() || this._dragged()) {
      this.set_process(false);
      return;
    }
    const dm = this.get_draw_mode();
    if (dm !== BaseButton.DRAW_PRESSED && dm !== BaseButton.DRAW_HOVER_PRESSED) {
      return;
    }
    this._hold_t += delta;
    if (this._hold_t < HOLD_DELAY) {
      return;
    }
    this._rep_acc += delta;
    const step = 1.0 / HOLD_RATE;
    while (this._rep_acc >= step) {
      this._rep_acc -= step;
      this.tapped.emit();
    }
  }
}

export default UiButton;
