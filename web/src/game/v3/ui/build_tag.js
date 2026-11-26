// Port of scripts/v3/ui/build_tag.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Vector2, Rect2, Color, Node, HORIZONTAL_ALIGNMENT_LEFT, str, bool, fmt, maxi, maxf, ceilf, dhas,
  is_instance_valid, callable_valid,
} from '../../../gd/index.js';
import { Game, Refs, Sfx } from '../../autoload.js';
import { UiWorldTag } from './ui_world_tag.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { Fmt } from '../core/fmt.js';
import { Layout3 } from '../world/layout3.js';

// Price tag over the NEXT station's ghost build pad (menu expansion,
// docs/v3-menu-expansion.md §6): the same see-through card and pin as the
// TableTag, captioned "BUILD <NAME>" (e.g. "BUILD LASSI"), then the note
// icon and the build cost. Marigold border + a gentle bob once
// Game.build_affordable(id) (plays "ready" the first time in a session),
// ghost-cyan otherwise. Its pointer sits on Sim.build_pad_point(id)
// (Layout3.build_tag_point: Layout3.BUILD_TAG_Y over the lassi / kadai pad;
// station menus 2026-10-21: the kadai is alone in the annex, so the dal
// pad's floor anchor of QA round 2 is gone with the dal).
// Shown while the Sim shows a pad and `allowed_fn` (UiRoot: tutorial done,
// no popup, "build" taps allowed) says yes; a tap emits `tapped` (UiRoot
// opens the Daftar BUILD tab and logs the "tag" build prompt).
// Round 2 step 1 (docs/round2/ui-proposal.md §3.5 / §4): build pads only
// build. While the station still lacks Game.requires_waiters()
// (build_block_reason "waiters:<n>") the tag reads "KADAI · [note] 10,000"
// with a small "needs waiter 3" line under it (ghost cyan, no bob, no HIRE
// pill); a tap opens BUILD like any other pad tag, where the row's
// STAFF › leads on to STAFF › WAITERS.
// Round 2 step 2: shown only while the NEXT chip points at this pad
// (UiRoot's one-tag rule, allowed_fn).

const BODY_H = 66.0;
const BODY_H_BLOCKED = 70.0;
const PTR = 12.0;
const CAPTION_PX = 16;
const PRICE_PX = 24;
const ROW1_PX = 21;
const NEED_PX = 16;
const NEED_COL = new Color(1.0, 0.78, 0.5);
const NOTE_SIZE = new Vector2(30, 20);

export class BuildTag extends UiWorldTag {
  static BODY_H = BODY_H;
  static BODY_H_BLOCKED = BODY_H_BLOCKED;
  static PTR = PTR;
  static CAPTION_PX = CAPTION_PX;
  static PRICE_PX = PRICE_PX;
  static ROW1_PX = ROW1_PX;
  static NEED_PX = NEED_PX;
  static NEED_COL = NEED_COL;
  static NOTE_SIZE = NOTE_SIZE;

  /** () -> bool, set by UiRoot. */
  allowed_fn = null;
  /** The station this tag sells ("" when hidden). */
  station_id = '';

  _caption = '';
  _cost_text = '';
  _need_text = '';
  _blocked = false;
  _afford = false;
  _sb = null;
  _w = 140.0;
  _body_h = BODY_H;
  _price_w = 0.0;
  _cap_w = 0.0;
  _content_key = '';

  /** "<highway>:<station>" whose tag already chimed "ready" this session. Keyed
   *  by highway: a move (C6.3) un-builds the counters and the scene reload
   *  keeps statics, so each highway's pads get their own first chime. */
  static _chimed = {};

  _setup() {
    this._sb = UiKit.box(UiKit.GHOST_BG, 14.0, 3, UiKit.GHOST_CYAN);
    this.anchor_frac = new Vector2(0.5, 1.0);
    this.tag_size = new Vector2(this._w, BODY_H + PTR);
  }

  _sim() {
    const sv = Refs.sim;
    if (is_instance_valid(sv) && sv instanceof Node) {
      return sv;
    }
    return null;
  }

  _pad_id() {
    const sim = this._sim();
    if (sim == null || !sim.has_method('ghost_station_id')) {
      return '';
    }
    return str(sim.call('ghost_station_id'));
  }

  /** True while the station waits on waiters ("needs waiter n" under the price). */
  is_waiter_blocked() {
    return this.station_id !== '' && Game.build_block_reason(this.station_id).begins_with('waiters:');
  }

  _want() {
    if (callable_valid(this.allowed_fn) && !bool(this.allowed_fn())) {
      return false;
    }
    const id = this._pad_id();
    if (id === '') {
      return false;
    }
    if (id !== this.station_id) {
      if (this._showing) {
        // The pad moved on (built): fade out here, pop in at the next pad.
        this.set_shown(false);
        return false;
      }
      if (this.visible) {
        return false;   // still fading out at the old pad
      }
      this.station_id = id;
      this._content_key = '';
      const sim = this._sim();
      let p = Layout3.build_tag_point(id);
      if (sim != null && sim.has_method('build_pad_point')) {
        p = sim.call('build_pad_point', id);
      }
      this.world_point = p;
    }
    return true;
  }

  _update_content() {
    const id = this.station_id;
    if (id === '') {
      return;
    }
    const cost = Game.build_cost(id);
    const blocked = this.is_waiter_blocked();
    const afford = Game.build_affordable(id);
    const cost_text = Fmt.price(cost);
    const need = blocked ? fmt(this.tr('needs waiter %d'), maxi(Game.requires_waiters(id), Game.waiter_count() + 1)) : '';
    const key = fmt('%s|%s|%s|%s|%s', id, cost_text, str(blocked), str(afford), need);
    const memo_key = Game.location_id() + ':' + id;
    if (afford && !dhas(BuildTag._chimed, memo_key)) {
      BuildTag._chimed[memo_key] = true;
      Sfx.play('ready');
    }
    if (key === this._content_key) {
      return;
    }
    this._content_key = key;
    this._cost_text = cost_text;
    this._need_text = need;
    this._blocked = blocked;
    this._afford = afford;
    const f = UiKit.font_bold();
    if (blocked) {
      this._caption = fmt('%s · ', UiKit.station_name(id));
      this._sb.border_color = UiKit.GHOST_CYAN;
      this.bob_px = 0.0;
      this._cap_w = f.get_string_size(this._caption, HORIZONTAL_ALIGNMENT_LEFT, -1, ROW1_PX).x;
      this._price_w = f.get_string_size(this._cost_text, HORIZONTAL_ALIGNMENT_LEFT, -1, ROW1_PX).x;
      const row1 = this._cap_w + NOTE_SIZE.x + 6.0 + this._price_w;
      const need_w = f.get_string_size(this._need_text, HORIZONTAL_ALIGNMENT_LEFT, -1, NEED_PX).x;
      this._w = ceilf(maxf(row1, need_w) + 30.0);
      this._body_h = BODY_H_BLOCKED;
    } else {
      this._caption = fmt(this.tr('BUILD %s'), UiKit.station_name(id));
      this._sb.border_color = afford ? UiKit.MARIGOLD : UiKit.GHOST_CYAN;
      this.bob_px = afford ? 4.0 : 0.0;
      const w1 = f.get_string_size(this._caption, HORIZONTAL_ALIGNMENT_LEFT, -1, CAPTION_PX).x;
      this._price_w = f.get_string_size(this._cost_text, HORIZONTAL_ALIGNMENT_LEFT, -1, PRICE_PX).x;
      const w2 = NOTE_SIZE.x + 6.0 + this._price_w;
      this._w = ceilf(maxf(w1, w2) + 30.0);
      this._body_h = BODY_H;
    }
    this.tag_size = new Vector2(this._w, this._body_h + PTR);
    this.queue_redraw();
  }

  _relocalize() {
    this._content_key = '';
  }

  _draw() {
    const cx = this._w * 0.5;
    const edge = this._sb.border_color;
    this.draw_colored_polygon([new Vector2(cx - 11.0, this._body_h - 4.0), new Vector2(cx + 11.0, this._body_h - 4.0),
      new Vector2(cx, this._body_h + PTR)], edge);
    this.draw_style_box(this._sb, new Rect2(0.0, 0.0, this._w, this._body_h));
    const dark = new Color(0.02, 0.12, 0.15);
    if (this._blocked) {
      // Row 1: "KADAI · " + note + price, centred at y 24.
      const row_w = this._cap_w + NOTE_SIZE.x + 6.0 + this._price_w;
      let x = cx - row_w * 0.5;
      const txt1 = new Color(0.78, 0.86, 0.88);
      UiIcon.glyph(this, this._caption, new Vector2(x + this._cap_w * 0.5, 24.0), ROW1_PX, Color.WHITE, 4, dark);
      x += this._cap_w;
      UiIcon.note(this, new Rect2(new Vector2(x, 14.0), NOTE_SIZE));
      x += NOTE_SIZE.x + 6.0;
      UiIcon.glyph(this, this._cost_text, new Vector2(x + this._price_w * 0.5, 24.0), ROW1_PX, txt1, 4, dark);
      // Row 2: the small "needs waiter 3" line.
      UiIcon.glyph(this, this._need_text, new Vector2(cx, 50.0), NEED_PX, NEED_COL, 3, dark);
      return;
    }
    UiIcon.glyph(this, this._caption, new Vector2(cx, 19.0), CAPTION_PX, edge.lightened(0.35));
    const row_w2 = NOTE_SIZE.x + 6.0 + this._price_w;
    const x0 = cx - row_w2 * 0.5;
    UiIcon.note(this, new Rect2(new Vector2(x0, 36.0), NOTE_SIZE));
    const txt = this._afford ? Color.WHITE : new Color(0.78, 0.86, 0.88);
    UiIcon.glyph(this, this._cost_text, new Vector2(x0 + NOTE_SIZE.x + 6.0 + this._price_w * 0.5, 46.0), PRICE_PX, txt, 5, dark);
  }
}
