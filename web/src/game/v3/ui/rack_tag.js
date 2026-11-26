// Port of scripts/v3/ui/rack_tag.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import { Vector2, Vector3, Rect2, Color, Time, str, bool, float, fmt, dget, is_dict, callable_valid } from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { UiWorldTag } from './ui_world_tag.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { Layout3 } from '../world/layout3.js';

// "WAITERS 1/3" label under the tray rack (UX fix A1.4, mockups 01 / 04):
// the rack was the only way into WAITERS and had no label. A teal pill with
// a white rim and a white pointer up to the rack (anchor_frac (0.5, 0): the
// pointer tip sits on `world_point`, just in front of the rack, so the tag
// hangs below it and never meets the build tag over the lassi pad). A red
// "!" badge on the pill's top-right corner while has_alert(): the next
// build waits on waiters, or the AVG FOOD WAIT tone is "bad".
// Shown while `allowed_fn` (UiRoot._rack_tag_allowed: no panel / popup,
// "waiters" taps allowed, tutorial done or rack_tag_unlocked) says yes; a
// tap emits `tapped` (UiRoot opens WAITERS, button id "rack_tag").

const PILL = new Vector2(150, 42);
const PTR = 10.0;
const TEXT_PX = 20;
const BADGE_PX = 28.0;
/** Rack + this = the pointer tip (in front of the rack on the floor). */
const OFFSET = new Vector3(0.0, 0.0, 0.55);
const BADGE_AT = new Vector2(136, 6);
const STATS_EVERY = 1.0;

export class RackTag extends UiWorldTag {
  static PILL = PILL;
  static PTR = PTR;
  static TEXT_PX = TEXT_PX;
  static BADGE_PX = BADGE_PX;
  static OFFSET = OFFSET;
  static BADGE_AT = BADGE_AT;
  static STATS_EVERY = STATS_EVERY;

  /** () -> bool, set by UiRoot. */
  allowed_fn = null;

  _text = '';
  _alert = false;
  _food_bad = false;
  _stats_t = -1.0e9;
  _sb = null;

  _setup() {
    this._sb = UiKit.box(UiKit.TEAL, 21.0, 2, Color.WHITE);
    this.world_point = Layout3.TRAY_RACK.add(OFFSET);
    this.anchor_frac = new Vector2(0.5, 0.0);
    this.tag_size = new Vector2(PILL.x, PILL.y + PTR);
  }

  _want() {
    return callable_valid(this.allowed_fn) && bool(this.allowed_fn());
  }

  /** A next build waits on waiters, or food waits too long (tone "bad"). */
  has_alert() {
    const nb = Game.next_build_id();
    if (nb !== '' && Game.build_block_reason(nb).begins_with('waiters:')) {
      return true;
    }
    const now = float(Time.get_ticks_msec()) * 0.001;
    if (now - this._stats_t >= STATS_EVERY) {
      this._stats_t = now;
      const st = Game.stats();
      const tones = dget(st, 'tones', {});
      this._food_bad = is_dict(tones) && str(dget(tones, 'avg_food_wait', '')) === 'bad';
    }
    return this._food_bad;
  }

  _update_content() {
    const t = fmt(this.tr('WAITERS %d/%d'), UiKit.gint('waiter_count', [], 1), UiKit.gint('waiter_max', [], 3));
    const a = this.has_alert();
    if (t === this._text && a === this._alert) {
      return;
    }
    this._text = t;
    this._alert = a;
    this.queue_redraw();
  }

  _relocalize() {
    this._text = '';
  }

  _draw() {
    const cx = PILL.x * 0.5;
    this.draw_colored_polygon([new Vector2(cx, 0.0), new Vector2(cx + 10.0, PTR + 2.0),
      new Vector2(cx - 10.0, PTR + 2.0)], Color.WHITE);
    const pill = new Rect2(new Vector2(0.0, PTR), PILL);
    this.draw_style_box(this._sb, pill);
    UiIcon.glyph(this, this._text, pill.get_center(), TEXT_PX, Color.WHITE, 4, UiKit.TEAL_DARK);
    if (this._alert) {
      const r = BADGE_PX * 0.5;
      this.draw_circle(BADGE_AT, r + 1.5, Color.WHITE, true, -1.0, true);
      this.draw_circle(BADGE_AT, r, UiKit.BADGE_RED, true, -1.0, true);
      UiIcon.paint(this, 'excl', new Rect2(BADGE_AT.sub(new Vector2(r, r)), new Vector2(BADGE_PX, BADGE_PX)).grow(-BADGE_PX * 0.16), Color.WHITE);
    }
  }
}
