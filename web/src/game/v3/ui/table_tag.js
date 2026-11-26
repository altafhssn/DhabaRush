// Port of scripts/v3/ui/table_tag.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Vector2, Vector3, Rect2, Color, Node, Node3D, Transform3D, HORIZONTAL_ALIGNMENT_LEFT, bool, maxf, ceilf,
  dget, dhas, is_dict, load, is_instance_valid, callable_valid,
} from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { UiWorldTag } from './ui_world_tag.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { Fmt } from '../core/fmt.js';

// Price tag over the NEXT ghost table (user change request 2026-10-19 #9): a
// dark see-through card with a ghost-cyan border, "ADD TABLE" and the note +
// price, on a pin pointing down onto the cyan ghost table. When the table is
// affordable the border turns marigold and the tag bobs gently. Shown while
// Game.table_count() < Game.table_max() and `allowed_fn` (UiRoot: the
// "tables" world tap is allowed, no popup) says yes; a tap emits `tapped`
// and UiRoot opens the SEATING panel.
// Position: Sim.table_position(i) / table_pos(i) when Sim has it, else
// Layout3.TABLES[i] (Vector3 / Vector2(x, z) / Transform3D / {pos}) + HOVER_Y.

const BODY_H = 66.0;
const PTR = 12.0;
const HOVER_Y = 1.0;
const CAPTION = 'ADD TABLE';
const CAPTION_PX = 16;
const PRICE_PX = 24;
const NOTE_SIZE = new Vector2(30, 20);

export class TableTag extends UiWorldTag {
  static BODY_H = BODY_H;
  static PTR = PTR;
  static HOVER_Y = HOVER_Y;
  static CAPTION = CAPTION;
  static CAPTION_PX = CAPTION_PX;
  static PRICE_PX = PRICE_PX;
  static NOTE_SIZE = NOTE_SIZE;

  /** () -> bool, set by UiRoot. */
  allowed_fn = null;
  /** Index of the table set this tag sells (= table_count() when shown). */
  index = -1;

  _cost_text = '';
  _afford = false;
  _sb = null;
  _w = 120.0;
  _price_w = 0.0;

  static _layout_tables = [];
  static _layout_loaded = false;

  _setup() {
    this._sb = UiKit.box(UiKit.GHOST_BG, 14.0, 3, UiKit.GHOST_CYAN);
    this.anchor_frac = new Vector2(0.5, 1.0);
    this.tag_size = new Vector2(this._w, BODY_H + PTR);
  }

  _want() {
    if (callable_valid(this.allowed_fn) && !bool(this.allowed_fn())) {
      return false;
    }
    const n = UiKit.gint('table_count', [], -1);
    const m = UiKit.gint('table_max', [], 0);
    if (n < 0 || n >= m || !TableTag.has_table_point(n)) {
      return false;
    }
    if (n !== this.index) {
      this.index = n;
      if (this._showing) {
        // A table was just bought: fade out here, pop in at the next ghost
        // once the fade has finished.
        this.set_shown(false);
        return false;
      }
    }
    if (!this._showing) {
      if (this.visible) {
        return false;   // still fading out at the old ghost
      }
      this.world_point = TableTag.table_point(n).add(new Vector3(0.0, HOVER_Y, 0.0));
    }
    return true;
  }

  _update_content() {
    const c = UiKit.gfloat('table_cost', [], 0.0);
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
    const w1 = f.get_string_size(this.tr(CAPTION), HORIZONTAL_ALIGNMENT_LEFT, -1, CAPTION_PX).x;
    const w2 = NOTE_SIZE.x + 6.0 + this._price_w;
    this._w = ceilf(maxf(w1, w2) + 30.0);
    this.tag_size = new Vector2(this._w, BODY_H + PTR);
    this.queue_redraw();
  }

  _draw() {
    const cx = this._w * 0.5;
    const edge = this._sb.border_color;
    // Pin under the card (the card's border covers its root).
    this.draw_colored_polygon([new Vector2(cx - 11.0, BODY_H - 4.0), new Vector2(cx + 11.0, BODY_H - 4.0),
      new Vector2(cx, BODY_H + PTR)], edge);
    this.draw_style_box(this._sb, new Rect2(0.0, 0.0, this._w, BODY_H));
    UiIcon.glyph(this, this.tr(CAPTION), new Vector2(cx, 19.0), CAPTION_PX, edge.lightened(0.35));
    const row_w = NOTE_SIZE.x + 6.0 + this._price_w;
    const x0 = cx - row_w * 0.5;
    UiIcon.note(this, new Rect2(new Vector2(x0, 36.0), NOTE_SIZE));
    const txt = this._afford ? Color.WHITE : new Color(0.78, 0.86, 0.88);
    UiIcon.glyph(this, this._cost_text, new Vector2(x0 + NOTE_SIZE.x + 6.0 + this._price_w * 0.5, 46.0), PRICE_PX, txt, 5,
      new Color(0.02, 0.12, 0.15));
  }

  _relocalize() {
    this._cost_text = '';
  }

  // ================================================================ table positions
  static has_table_point(i) {
    return TableTag._point_variant(i) instanceof Vector3;
  }

  /** Floor point of table set `i` (Vector3.ZERO when unknown). */
  static table_point(i) {
    const v = TableTag._point_variant(i);
    if (v instanceof Vector3) {
      return v;
    }
    return Vector3.ZERO;
  }

  static _point_variant(i) {
    const refs = UiKit.autoload('Refs');
    const sv = refs != null ? refs.get('sim') : null;
    if (is_instance_valid(sv) && sv instanceof Node) {
      const sim = sv;
      for (const m of ['table_position', 'table_pos']) {
        if (sim.has_method(m)) {
          const r = TableTag._to_vec3(sim.call(m, i));  // lint-ok: callable-call (GObject.call by name)
          if (r instanceof Vector3) {
            return r;
          }
        }
      }
    }
    if (!TableTag._layout_loaded) {
      TableTag._layout_loaded = true;
      const scr = load('res://scripts/v3/world/layout3.gd');
      if (scr != null) {
        const cm = scr.get_script_constant_map();
        const t = dget(cm, 'TABLES', []);
        if (Array.isArray(t)) {
          TableTag._layout_tables = t.duplicate();
        }
      }
    }
    if (i >= 0 && i < TableTag._layout_tables.size()) {
      return TableTag._to_vec3(TableTag._layout_tables[i]);
    }
    return null;
  }

  static _to_vec3(v) {
    if (v instanceof Vector3) {
      return v;
    }
    if (v instanceof Vector2) {
      const v2 = v;
      return new Vector3(v2.x, 0.0, v2.y);
    }
    if (v instanceof Transform3D) {
      return v.origin.copy();
    }
    if (v instanceof Node3D) {
      return v.global_position;
    }
    if (is_dict(v)) {
      const d = v;
      for (const k of ['pos', 'position', 'center', 'table']) {
        if (dhas(d, k)) {
          return TableTag._to_vec3(dget(d, k));
        }
      }
    }
    return null;
  }
}
