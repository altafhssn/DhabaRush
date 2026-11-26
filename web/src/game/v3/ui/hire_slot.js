// Port of scripts/v3/ui/hire_slot.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import { Vector2, Vector3, Rect2, Color, HORIZONTAL_ALIGNMENT_LEFT, bool, maxf, ceilf, callable_valid } from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { UiWorldTag } from './ui_world_tag.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { StaffRows } from './staff_rows.js';
import { TableTag } from './table_tag.js';
import { Fmt } from '../core/fmt.js';
import { Layout3 } from '../world/layout3.js';

// "+ WAITER · 1,200" / "+ TABLE · 300" tag on a ghost in the world (round 2
// step 2, docs/round2/ui-proposal.md §3.4 / §3.5, mockup 03 A; replaces the
// RackTag "WAITERS 1/3" label and the ghost table's "ADD TABLE" tag). The same
// see-through ghost card and pin as the build tag: "+ WAITER" (or "+ TABLE")
// in ghost cyan, then the note icon and the price; marigold border and a
// gentle bob once it is affordable.
//  kind "waiters": over the cyan ghost waiter Sim shows at the next waiter's
//    spot by the rack (Sim.show_ghost_waiter) while the tag is up.
//  kind "tables": over the next ghost table (TableTag.table_point).
// Shown while `allowed_fn` (UiRoot: the one-tag rule, tutorial gates, no
// panel / popup) says yes. A tap emits `tapped`; UiRoot opens the QuickBuy
// card there (2 taps in all).

const BODY_H = 66.0;
const PTR = 12.0;
const CAPTION_PX = 17;
const PRICE_PX = 24;
const NOTE_SIZE = new Vector2(30, 20);
/** Over the ghost's head / the table top. */
const WAITER_TAG_Y = 1.32;
const TABLE_TAG_Y = 1.0;

export class HireSlot extends UiWorldTag {
  static BODY_H = BODY_H;
  static PTR = PTR;
  static CAPTION_PX = CAPTION_PX;
  static PRICE_PX = PRICE_PX;
  static NOTE_SIZE = NOTE_SIZE;
  static WAITER_TAG_Y = WAITER_TAG_Y;
  static TABLE_TAG_Y = TABLE_TAG_Y;

  /** () -> bool, set by UiRoot. */
  allowed_fn = null;
  /** "waiters" or "tables" (set before it enters the tree). */
  kind = 'waiters';
  /** The waiter / table index this tag sells while shown. */
  index = -1;

  _caption = '';
  _cost_text = '';
  _afford = false;
  _sb = null;
  _w = 130.0;
  _price_w = 0.0;
  _cap_w = 0.0;

  _setup() {
    this._sb = UiKit.box(UiKit.GHOST_BG, 14.0, 3, UiKit.GHOST_CYAN);
    this.anchor_frac = new Vector2(0.5, 1.0);
    this.tag_size = new Vector2(this._w, BODY_H + PTR);
    this._caption = this.kind === 'waiters' ? '+ WAITER' : '+ TABLE';
  }

  /** The world point of the next one (the tag's pin tip). */
  slot_point() {
    if (this.kind === 'waiters') {
      return Layout3.waiter_home(StaffRows.count('waiters')).add(new Vector3(0.0, WAITER_TAG_Y, 0.0));
    }
    const n = UiKit.gint('table_count', [], 0);
    return TableTag.table_point(n).add(new Vector3(0.0, TABLE_TAG_Y, 0.0));
  }

  _next_index() {
    return this.kind === 'waiters' ? StaffRows.count('waiters') : UiKit.gint('table_count', [], -1);
  }

  _available() {
    if (this.kind === 'waiters') {
      return StaffRows.can_hire('waiters');
    }
    const n = UiKit.gint('table_count', [], -1);
    const m = UiKit.gint('table_max', [], 0);
    return n >= 0 && n < m && TableTag.has_table_point(n);
  }

  _want() {
    if (callable_valid(this.allowed_fn) && !bool(this.allowed_fn())) {
      return false;
    }
    if (!this._available()) {
      return false;
    }
    const n = this._next_index();
    if (n !== this.index) {
      this.index = n;
      if (this._showing) {
        // Just bought: fade out here, pop in at the next one.
        this.set_shown(false);
        return false;
      }
    }
    if (!this._showing) {
      if (this.visible) {
        return false;   // still fading out at the old spot
      }
      this.world_point = this.slot_point();
    }
    return true;
  }

  _update_content() {
    const c = this.kind === 'waiters' ? StaffRows.hire_cost('waiters') : UiKit.gfloat('table_cost', [], 0.0);
    const t = Fmt.price(c);
    const a = Game.can_afford(c);
    if (t === this._cost_text && a === this._afford) {
      return;
    }
    this._cost_text = t;
    this._afford = a;
    this._sb.border_color = a ? UiKit.MARIGOLD : UiKit.GHOST_CYAN;
    this.bob_px = a ? 4.0 : 0.0;
    const f = UiKit.font_bold();
    this._price_w = f.get_string_size(t, HORIZONTAL_ALIGNMENT_LEFT, -1, PRICE_PX).x;
    this._cap_w = f.get_string_size(this.tr(this._caption), HORIZONTAL_ALIGNMENT_LEFT, -1, CAPTION_PX).x;
    const w2 = NOTE_SIZE.x + 6.0 + this._price_w;
    this._w = ceilf(maxf(this._cap_w, w2) + 30.0);
    this.tag_size = new Vector2(this._w, BODY_H + PTR);
    this.queue_redraw();
  }

  _relocalize() {
    this._cost_text = '';
  }

  _draw() {
    const cx = this._w * 0.5;
    const edge = this._sb.border_color;
    this.draw_colored_polygon([new Vector2(cx - 11.0, BODY_H - 4.0), new Vector2(cx + 11.0, BODY_H - 4.0),
      new Vector2(cx, BODY_H + PTR)], edge);
    this.draw_style_box(this._sb, new Rect2(0.0, 0.0, this._w, BODY_H));
    UiIcon.glyph(this, this.tr(this._caption), new Vector2(cx, 19.0), CAPTION_PX, edge.lightened(0.35));
    const row_w = NOTE_SIZE.x + 6.0 + this._price_w;
    const x0 = cx - row_w * 0.5;
    UiIcon.note(this, new Rect2(new Vector2(x0, 36.0), NOTE_SIZE));
    const txt = this._afford ? Color.WHITE : new Color(0.78, 0.86, 0.88);
    UiIcon.glyph(this, this._cost_text, new Vector2(x0 + NOTE_SIZE.x + 6.0 + this._price_w * 0.5, 46.0), PRICE_PX, txt, 5,
      new Color(0.02, 0.12, 0.15));
  }
}
