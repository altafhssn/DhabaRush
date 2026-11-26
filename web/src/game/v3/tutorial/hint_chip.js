// Port of scripts/v3/tutorial/hint_chip.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  CanvasLayer, Label, Control, StyleBoxFlat, Vector2, Color,
  HORIZONTAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_CENTER,
} from '../../../gd/index.js';
import { UiKit } from '../ui/ui_kit.js';

// One-line hint chip under the tutorial hand (UX fix A2.5, 2026-10-22): the
// drag hint's "Drag to look around · pinch to zoom". A cream rounded chip
// (UiKit.CREAM_BTN, radius 22, padding 18 x 10) with 22 px INK text,
// centred on a screen point, on the hand's layer (32) so it sits above the
// HUD and panels. Fades in / out in 0.2 s; never takes input.
// MunshiNotes creates it and calls show_text() / hide_chip().

const LAYER = 32;
const RADIUS = 22;
const PAD = new Vector2(18.0, 10.0);
const TEXT_PX = 22;
const FADE = 0.2;

export class HintChip extends CanvasLayer {
  static LAYER = LAYER;
  static RADIUS = RADIUS;
  static get PAD() { return PAD.copy(); }
  static TEXT_PX = TEXT_PX;
  static FADE = FADE;

  _label = null;
  _tw = null;
  _center = Vector2.ZERO;

  _ready() {
    this.layer = LAYER;
    this._label = new Label();
    this._label.name = "HintChip";
    this._label.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER;
    this._label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this._label.add_theme_font_override("font", UiKit.font_bold());
    this._label.add_theme_font_size_override("font_size", TEXT_PX);
    this._label.add_theme_color_override("font_color", UiKit.INK);
    const sb = new StyleBoxFlat();
    sb.bg_color = UiKit.CREAM_BTN;
    sb.set_corner_radius_all(RADIUS);
    sb.content_margin_left = PAD.x;
    sb.content_margin_right = PAD.x;
    sb.content_margin_top = PAD.y;
    sb.content_margin_bottom = PAD.y;
    sb.shadow_color = new Color(0.0, 0.0, 0.0, 0.25);
    sb.shadow_size = 6;
    sb.shadow_offset = new Vector2(0.0, 3.0);
    sb.anti_aliasing = true;
    this._label.add_theme_stylebox_override("normal", sb);
    this._label.set_indexed("modulate:a", 0.0);
    this._label.visible = false;
    this.add_child(this._label);
  }

  /** Shows `text` centred on `center` (canvas px), fading in. */
  show_text(text, center) {
    this._center = center;
    this._label.text = text;
    this._label.reset_size();
    this._label.position = center.sub(this._label.size.mul(0.5)).round();
    this._label.visible = true;
    this._kill();
    this._tw = this.create_tween();
    this._tw.tween_property(this._label, "modulate:a", 1.0, FADE);
  }

  hide_chip() {
    if (!this._label.visible) {
      return;
    }
    this._kill();
    this._tw = this.create_tween();
    this._tw.tween_property(this._label, "modulate:a", 0.0, FADE);
    this._tw.tween_callback(this._label.cb("hide"));
  }

  is_showing() {
    return this._label.visible && this._label.modulate.a > 0.0;
  }

  _kill() {
    if (this._tw != null && this._tw.is_valid()) {
      this._tw.kill();
    }
    this._tw = null;
  }
}

export default HintChip;
