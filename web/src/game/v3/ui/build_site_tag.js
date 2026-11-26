// Port of scripts/v3/ui/build_site_tag.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import { Vector2, Vector3, Rect2, Color, str, bool, dget, callable_valid } from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { UiWorldTag } from './ui_world_tag.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { Fmt } from '../core/fmt.js';

// Dhaba growth step 3 (6 Nov, docs/growth/plan.md): the tag over a building
// site while Game.build_job() runs. A maroon card with a hammer: what is being
// built ("BUILDING THE SHACK"), the time left ("2:31") and a marigold
// "▶ FINISH NOW" capsule while a rewarded ad is ready ("FINISH NOW" dimmed
// when none is). A tap emits `tapped`: UiRoot shows the rewarded ad
// ("build_skip") and Game.finish_build_job_now() on its reward. Clamped
// inside the screen below the TASKS bar like the other world tags.
// Step 4 (7 Nov): while the shack's one free skip is unused
// (Game.build_free_skip_ready), the capsule reads "FINISH NOW · FREE" and is
// always lit; UiRoot then finishes the build without an ad.

const TITLES = {
  'shack': 'BUILDING THE SHACK', 'dhaba': 'BUILDING THE DHABA',
  'renovation': 'BUILDING THE FAMILY HALL', 'move': 'BUILDING THE NEW DHABA',
};
/** Where the tag hangs, per construction (above the site). */
const POINTS = {
  'shack': new Vector3(4.6, 2.9, 0.6), 'dhaba': new Vector3(4.0, 3.2, 0.4),
  'renovation': new Vector3(18.6, 3.2, 3.6), 'move': new Vector3(7.6, 2.4, 9.7),
};
const W = 250.0;
const H = 108.0;
const PTR = 10.0;
const CAP_H = 30.0;

export class BuildSiteTag extends UiWorldTag {
  static TITLES = TITLES;
  static POINTS = POINTS;
  static W = W;
  static H = H;
  static PTR = PTR;
  static CAP_H = CAP_H;

  /** () -> bool (an ad is ready now), set by UiRoot. */
  ad_ready_fn = null;
  /** () -> bool (the one free skip is ready), set by UiRoot. */
  free_fn = null;

  _sb_face = null;
  _sb_lip = null;
  _sb_cap = null;
  _sb_cap_off = null;
  _kind = '';
  _left = '';
  _ad = false;
  _free = false;

  _setup() {
    this._sb_face = UiKit.box(UiKit.MAROON, 18.0, 3, Color.WHITE);
    this._sb_lip = UiKit.box(UiKit.MAROON_DARK, 18.0);
    this._sb_cap = UiKit.box(UiKit.MARIGOLD, CAP_H * 0.5, 2, Color.WHITE);
    this._sb_cap_off = UiKit.box(new Color(1, 1, 1, 0.25), CAP_H * 0.5);
    this.clamp_x = true;
    this.clamp_y = true;
    this.clamp_margin = 12.0;
    this.clamp_top = 372.0;
    this.bob_px = 2.0;
    this.bob_hz = 0.9;
    this.anchor_frac = new Vector2(0.5, 1.0);
    this.tag_size = new Vector2(W, H + PTR);
  }

  _want() {
    return Game.has_method('build_job_active') && Game.build_job_active();
  }

  _update_content() {
    const k = str(Game.build_job_kind());
    if (k !== this._kind) {
      this._kind = k;
      this.world_point = dget(POINTS, k, POINTS['shack']);
    }
    const left = Fmt.clock(Game.build_job_left());
    const ad = callable_valid(this.ad_ready_fn) && bool(this.ad_ready_fn());
    const free = callable_valid(this.free_fn) && bool(this.free_fn());
    if (left !== this._left || ad !== this._ad || free !== this._free) {
      this._left = left;
      this._ad = ad;
      this._free = free;
      this.queue_redraw();
    }
  }

  /** Where the FINISH NOW capsule sits inside the tag (0..1; the tutorial's hand). */
  static capsule_rel() {
    return new Vector2(0.5, (H - 4.0 - CAP_H * 0.5 - 8.0) / (H + PTR));
  }

  _draw() {
    const cx = W * 0.5;
    this.draw_colored_polygon([new Vector2(cx - 9.0, H - 4.0), new Vector2(cx + 9.0, H - 4.0),
      new Vector2(cx, H + PTR)], UiKit.MAROON_DARK);
    this.draw_style_box(this._sb_lip, new Rect2(0.0, 3.0, W, H - 3.0));
    this.draw_style_box(this._sb_face, new Rect2(0.0, 0.0, W, H - 4.0));
    UiIcon.paint(this, 'hammer', new Rect2(new Vector2(12.0, 10.0), new Vector2(30.0, 30.0)));
    UiIcon.glyph(this, this.tr(str(dget(TITLES, this._kind, 'BUILDING'))), new Vector2(cx + 16.0, 24.0), 16, UiKit.MARIGOLD_PALE);
    UiIcon.glyph(this, this._left, new Vector2(cx, 52.0), 28, Color.WHITE, 5, UiKit.MAROON_DARK);
    const cap = new Rect2(new Vector2(cx - 82.0, H - 4.0 - CAP_H - 8.0), new Vector2(164.0, CAP_H));
    const lit = this._ad || this._free;
    this.draw_style_box(lit ? this._sb_cap : this._sb_cap_off, cap);
    const label = this._free ? this.tr('FINISH NOW · FREE') : this.tr('▶ FINISH NOW');
    UiIcon.glyph(this, label, cap.get_center(), 15, lit ? UiKit.MAROON : new Color(1, 1, 1, 0.6));
  }
}
