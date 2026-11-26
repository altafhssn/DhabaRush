// Port of scripts/v3/ui/seats_full_pill.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import { Vector2, Vector3, Rect2, Color, HORIZONTAL_ALIGNMENT_LEFT, int, ceilf, callable_valid } from '../../../gd/index.js';
import { UiWorldTag } from './ui_world_tag.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { Layout3 } from '../world/layout3.js';

// "Seats full!" pill over the dhaba door (user change request 2026-10-19 #9):
// an orange pill with a white rim, a small charpai and the text, bobbing
// gently on a short pin. Shown while `count_fn` (UiRoot.door_waiting():
// travellers waiting just inside the door for a free seat) is above zero;
// pops in / fades out like every world tag. A tap emits `tapped` (UiRoot
// opens the SEATING panel when the "tables" tap is allowed).
// UX fix A7: clamped 12 px inside the screen on both axes and never above
// y 372 (below the TASKS bar), so it is never half off-screen.

const TEXT = 'Seats full!';
const TEXT_PX = 20;
const H = 44.0;
const PTR = 9.0;
const ICON = 32.0;
/** Above the door, a little toward the street so the board stays readable. */
const OFFSET = new Vector3(0.0, 2.45, 0.3);

export class SeatsFullPill extends UiWorldTag {
  static TEXT = TEXT;
  static TEXT_PX = TEXT_PX;
  static H = H;
  static PTR = PTR;
  static ICON = ICON;
  static OFFSET = OFFSET;

  /** () -> int, set by UiRoot. */
  count_fn = null;

  _sb_face = null;
  _sb_lip = null;
  _w = 160.0;
  _text_w = 0.0;

  _setup() {
    this._sb_face = UiKit.box(UiKit.WARN, H * 0.5, 3, Color.WHITE);
    this._sb_lip = UiKit.box(UiKit.WARN.darkened(0.4), H * 0.5);
    this.world_point = Layout3.DOOR.add(OFFSET);
    this.clamp_x = true;
    this.clamp_y = true;
    this.clamp_margin = 12.0;
    this.clamp_top = 372.0;
    this.bob_px = 3.0;
    this.bob_hz = 1.1;
    this.anchor_frac = new Vector2(0.5, 1.0);
    this._measure();
  }

  /** Width of the pill for the text in the current language. */
  _measure() {
    this._text_w = UiKit.font_bold().get_string_size(this.tr(TEXT), HORIZONTAL_ALIGNMENT_LEFT, -1, TEXT_PX).x;
    this._w = ceilf(14.0 + ICON + 6.0 + this._text_w + 18.0);
    this.tag_size = new Vector2(this._w, H + PTR);
  }

  _relocalize() {
    this._measure();
  }

  _want() {
    return callable_valid(this.count_fn) && int(this.count_fn()) > 0;
  }

  _draw() {
    const cx = this._w * 0.5;
    const dark = UiKit.WARN.darkened(0.4);
    this.draw_colored_polygon([new Vector2(cx - 8.0, H - 4.0), new Vector2(cx + 8.0, H - 4.0),
      new Vector2(cx, H + PTR)], dark);
    this.draw_style_box(this._sb_lip, new Rect2(0.0, 3.0, this._w, H - 3.0));
    this.draw_style_box(this._sb_face, new Rect2(0.0, 0.0, this._w, H - 4.0));
    UiIcon.paint(this, 'charpai', new Rect2(new Vector2(14.0, (H - 4.0 - ICON) * 0.5), new Vector2(ICON, ICON)));
    UiIcon.glyph(this, this.tr(TEXT), new Vector2(14.0 + ICON + 6.0 + this._text_w * 0.5, (H - 4.0) * 0.5), TEXT_PX,
      Color.WHITE, 5, UiKit.WARN.darkened(0.55));
  }
}
