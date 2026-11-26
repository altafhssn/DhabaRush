// Port of scripts/v3/ui/ui_level_bar.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, Vector2, Rect2, Color, str, int, maxi, maxf, clampf, lerpf, HORIZONTAL_ALIGNMENT_LEFT,
  HORIZONTAL_ALIGNMENT_RIGHT,
} from '../../../gd/index.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';

// Station level bar (spec 4.3): rounded track, fill snapped to the fill ratio,
// current level in white on the left, next milestone on the right.
// J7: a white-to-cyan 4-point diamond (1.3x bar height) at the fill's leading
// edge, alpha 1 -> 0 and scale 1 -> 0.6 over 0.2 s; rapid taps re-trigger it.
// UX fix A6.5: set_labels() replaces the bare numbers ("Lv 12" on the left,
// "Lv 25: COFFEE" / "GOAL Lv 10" / "MAX" on the right; "" = the old number)
// and set_goal_tick() draws a 3 px marigold tick across the bar at a goal.

const GLINT_LIFE = 0.2;

export class UiLevelBar extends Control {
  static GLINT_LIFE = GLINT_LIFE;

  track_color = new Color(0.98, 0.86, 0.76);
  fill_color = UiKit.MAROON;
  level = 1;
  milestone = 25;
  ratio = 0.0;
  left_label = '';
  right_label = '';
  /** 0..1 position of the goal tick; < 0 = none. */
  goal_frac = -1.0;
  _glint_t = -1.0;


  constructor(min_size = new Vector2(600, 26)) {
    super();
    this.custom_minimum_size = min_size;
    this.size = min_size;
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.set_process(false);
  }


  set_colors(track, fill_c) {
    this.track_color = new Color(track);
    this.fill_color = new Color(fill_c);
    this.queue_redraw();
  }


  /** fill < 0 means level / milestone. */
  set_values(p_level, p_milestone, fill = -1.0) {
    this.level = p_level;
    this.milestone = maxi(p_milestone, 1);
    this.ratio = clampf(fill >= 0.0 ? fill : this.level / this.milestone, 0.0, 1.0);
    this.queue_redraw();
  }


  /** "" keeps the plain number on that side. */
  set_labels(left, right) {
    if (left === this.left_label && right === this.right_label) {
      return;
    }
    this.left_label = left;
    this.right_label = right;
    this.queue_redraw();
  }


  /** Marigold goal tick at `frac` of the bar (< 0 = none). */
  set_goal_tick(frac) {
    const f = frac >= 0.0 ? clampf(frac, 0.0, 1.0) : -1.0;
    if (f === this.goal_frac) {
      return;
    }
    this.goal_frac = f;
    this.queue_redraw();
  }


  glint() {
    this._glint_t = 0.0;
    this.set_process(true);
    this.queue_redraw();
  }


  _process(delta) {
    this._glint_t += delta;
    if (this._glint_t >= GLINT_LIFE) {
      this._glint_t = -1.0;
      this.set_process(false);
    }
    this.queue_redraw();
  }


  _fill_width() {
    if (this.ratio <= 0.0) {
      return 0.0;
    }
    const size = this.size;
    return maxf(size.y, size.x * this.ratio);
  }


  _draw() {
    const size = this.size;
    const h = size.y;
    UiIcon.fill(this, UiIcon.rrect_pts(new Rect2(Vector2.ZERO, size), h * 0.5), this.track_color);
    const fw = this._fill_width();
    if (fw > 0.0) {
      UiIcon.fill(this, UiIcon.rrect_pts(new Rect2(0.0, 0.0, fw, h), h * 0.5), this.fill_color);
      if (fw > h) {
        this.draw_line(new Vector2(h * 0.5, h * 0.3), new Vector2(fw - h * 0.5, h * 0.3), new Color(1, 1, 1, 0.22), h * 0.16, true);
      }
    }
    const font = UiKit.font_bold();
    const fs = maxi(int(h * 0.8), 8);
    const base = h * 0.5 + (font.get_ascent(fs) - font.get_descent(fs)) * 0.5;
    if (this.goal_frac >= 0.0) {
      const gx = clampf(size.x * this.goal_frac, 1.5, size.x - 1.5);
      this.draw_line(new Vector2(gx, -2.0), new Vector2(gx, h + 2.0), UiKit.MARIGOLD, 3.0);
    }
    const lt = this.left_label !== '' ? this.left_label : str(this.level);
    this.draw_string_outline(font, new Vector2(h * 0.45, base), lt, HORIZONTAL_ALIGNMENT_LEFT, -1, fs, 4, this.fill_color.darkened(0.45));
    this.draw_string(font, new Vector2(h * 0.45, base), lt, HORIZONTAL_ALIGNMENT_LEFT, -1, fs, Color.WHITE);
    const mt = this.right_label !== '' ? this.right_label : str(this.milestone);
    // Ink on the track; white with an outline once the fill runs under it.
    const mw = font.get_string_size(mt, HORIZONTAL_ALIGNMENT_LEFT, -1, fs).x;
    const over = fw > size.x - h * 0.45 - mw - 4.0;
    if (over) {
      this.draw_string_outline(font, new Vector2(0.0, base), mt, HORIZONTAL_ALIGNMENT_RIGHT, size.x - h * 0.45, fs, 4, this.fill_color.darkened(0.45));
    }
    this.draw_string(font, new Vector2(0.0, base), mt, HORIZONTAL_ALIGNMENT_RIGHT, size.x - h * 0.45, fs, over ? Color.WHITE : UiKit.INK);
    if (this._glint_t >= 0.0 && fw > 0.0) {
      const k = clampf(this._glint_t / GLINT_LIFE, 0.0, 1.0);
      const c = new Vector2(fw - h * 0.25, h * 0.5);
      const r = h * 1.3 * 0.5 * lerpf(1.0, 0.6, k);
      const a = 1.0 - k;
      UiIcon.fill(this, UiIcon.star_pts(c, r, r * 0.3, 4), new Color(0.6, 0.95, 1.0, a));
      UiIcon.fill(this, UiIcon.star_pts(c, r * 0.6, r * 0.2, 4), new Color(1, 1, 1, a));
    }
  }
}

export default UiLevelBar;
