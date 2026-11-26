// Port of scripts/v3/ui/promo_popup.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, Node, Panel, TextureRect, Texture2D, TextServer, ResourceLoader, Vector2, Color, PI,
  NOTIFICATION_TRANSLATION_CHANGED, HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_CENTER, str, int, float, bool,
  fmt, absf, roundf, dget, load, is_instance_valid, callable_valid,
} from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiButton } from './ui_button.js';
import { Fmt } from '../core/fmt.js';

// Core and feel (W2-ROOT, build plan C5.2 / C6.1 / C6.3): the carry-over
// popup of a promotion, shown before the player commits. UiRoot creates it on
// the popup layer (loaded by path, no class_name), opens it with
// open_promo(kind, target) as popup "promo" and owns the 50 % dim.
//  kind "renovation" (FAMILY DHABA · Renovate the dhaba) or "move" (NH 48 ·
//  RAJASTHAN · Open a new dhaba on a new highway; target = the location id).
//  - Locked (renovation_state() / location_state(target) not unlocked): the
//    picture (reno_before -> reno_after, or nh48_preview; a coloured panel
//    when a texture is missing), "PRICES ×{a} → ×{b} FOREVER", the lock
//    reason and a grey LOCKED button.
//  - Unlocked: "PRICES ×{a} → ×{b} FOREVER", KEEPS / RESETS / ADDS from
//    Game.renovation_preview() / move_preview(target) (msgids, {mult} filled
//    with mult_after), the honest takings line (renovation), "Save {money}"
//    while the cash is short, and the primary button RENOVATE / MOVE TO NH 48
//    with the price (grey and a deny shake while unaffordable).
// Signals: close_pressed (X), action(id) "promo_renovate" / "promo_move" when
// the primary button is pressed on a ready, affordable promotion (UiRoot
// closes everything, then calls Game.renovate() / Game.move_highway(id)).
// Gate ids: "promo_button" (the primary button), "panel_close" (the X).
// Anchor: primary_button ("promo_button").

const W = 690.0;
const HEAD_H = 96.0;
const PIC_SIZE = new Vector2(300, 200);
const PIC_ONE = new Vector2(420, 280);
const BTN_SIZE = new Vector2(420, 92);
const ITEM_PX = 18;
const ITEM_H = 30.0;
const RENO_BEFORE = 'res://assets/textures/reno_before.png';
const RENO_AFTER = 'res://assets/textures/reno_after.png';
const NH48_PREVIEW = 'res://assets/textures/nh48_preview.png';

export class PromoPopup extends Control {
  static W = W;
  static HEAD_H = HEAD_H;
  static PIC_SIZE = PIC_SIZE;
  static PIC_ONE = PIC_ONE;
  static BTN_SIZE = BTN_SIZE;
  static ITEM_PX = ITEM_PX;
  static ITEM_H = ITEM_H;
  static RENO_BEFORE = RENO_BEFORE;
  static RENO_AFTER = RENO_AFTER;
  static NH48_PREVIEW = NH48_PREVIEW;

  gate = null;
  /** "renovation" | "move". */
  kind = 'renovation';
  /** The location id of a move ("nh48"). */
  target = '';
  close_button = null;
  primary_button = null;
  /** The last open() found the promotion unlocked (KEEPS / RESETS / ADDS shown)
   *  and affordable. */
  unlocked_now = false;
  affordable_now = false;

  _body = null;
  _title = null;
  _paper = null;
  _content = null;
  _design = new Vector2(W, 900);
  /** The "Save {money}" / lock reason Label of the last _fill() (null when none). */
  _reason_label = null;

  constructor() {
    super();
    this.add_signals('close_pressed', 'action');
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.visible = false;
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    Game.cash_changed.connect(this.cb('_on_cash_changed'));
    this._layout();
  }

  _notification(what) {
    if (what === NOTIFICATION_TRANSLATION_CHANGED && this.is_node_ready() && this.visible) {
      this._fill();
    }
  }

  open(p_kind, p_target = '') {
    this.kind = p_kind === 'move' ? 'move' : 'renovation';
    this.target = p_target;
    this._fill();
    this.visible = true;
    this.modulate = this.modulate.with_a(1.0);
    UiKit.kill_fade(this);
  }

  close() {
    if (this.visible) {
      UiKit.fade(this, 0.0, 0.1);
    }
  }

  is_open() {
    return this.visible && this.modulate.a > 0.5;
  }

  /** {unlocked, affordable, cost, reason_text, short, ...} of this promotion. */
  state() {
    return this.kind === 'renovation' ? Game.renovation_state() : Game.location_state(this.target);
  }

  preview() {
    return this.kind === 'renovation' ? Game.renovation_preview() : Game.move_preview(this.target);
  }

  // ================================================================ build
  _build() {
    this._body = new Control();
    this._body.mouse_filter = Control.MOUSE_FILTER_STOP;
    this.add_child(this._body);
    this._paper = new Panel();
    this._paper.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    const psb = UiKit.box(UiKit.PAPER, 0.0);
    psb.corner_radius_bottom_left = 24;
    psb.corner_radius_bottom_right = 24;
    this._paper.add_theme_stylebox_override('panel', psb);
    this._body.add_child(this._paper);
    const head = new Panel();
    head.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    const hsb = UiKit.box(UiKit.MAROON, 0.0);
    hsb.corner_radius_top_left = 24;
    hsb.corner_radius_top_right = 24;
    hsb.border_width_bottom = 5;
    hsb.border_color = UiKit.MARIGOLD;
    head.add_theme_stylebox_override('panel', hsb);
    this._body.add_child(head);
    UiKit.place(head, Vector2.ZERO, new Vector2(W, HEAD_H));
    this._title = UiKit.label_in(head, '', new Vector2(30, 16), new Vector2(W - 120.0, 64), 34, Color.WHITE,
      HORIZONTAL_ALIGNMENT_LEFT, 6, UiKit.MAROON_DARK);
    this.close_button = UiKit.close_button(54.0);
    this.close_button.position = new Vector2(W - 72.0, 20.0);
    this.close_button.tapped.connect(this.cb('_on_close'));
    head.add_child(this.close_button);
    this._content = new Control();
    this._content.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._body.add_child(this._content);
    UiKit.place(this._content, new Vector2(0, HEAD_H), new Vector2(W, 10));
  }

  /** Rebuilds the content for kind / target in the current state. */
  _fill() {
    for (const c of this._content.get_children()) {
      this._content.remove_child(c);
      c.queue_free();
    }
    this.primary_button = null;
    this._reason_label = null;
    const st = this.state();
    const pv = this.preview();
    this.unlocked_now = bool(dget(st, 'unlocked', false));
    this.affordable_now = bool(dget(st, 'affordable', false));
    const unlocked = this.unlocked_now;
    const affordable = this.affordable_now;
    const reno = this.kind === 'renovation';
    this._title.text = reno ? 'FAMILY DHABA' : 'NH 48 · RAJASTHAN';
    let y = 14.0;
    UiKit.label_in(this._content, reno ? 'Renovate the dhaba' : 'Open a new dhaba on a new highway', new Vector2(20, y),
      new Vector2(W - 40.0, 34), 22, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_CENTER, 0, UiKit.INK, 'body');
    y += 46.0;
    if (!unlocked) {
      y = this._picture(y) + 16.0;
    }
    y = this._prices_banner(y, float(dget(pv, 'mult_before', 1.0)), float(dget(pv, 'mult_after', 2.0))) + 14.0;
    if (unlocked) {
      const mult = PromoPopup._mult_text(float(dget(pv, 'mult_after', 2.0)));
      y = this._section(y, 'KEEPS', dget(pv, 'keeps', []), 'check', UiKit.GAIN, mult);
      y = this._section(y, 'RESETS', dget(pv, 'resets', []), 'excl', UiKit.WARN, mult);
      y = this._section(y, 'ADDS', dget(pv, 'adds', []), 'plus', UiKit.TEAL, mult);
      const honest = str(dget(pv, 'honest', ''));
      if (honest !== '') {
        const hl = UiKit.label_in(this._content, honest, new Vector2(30, y), new Vector2(W - 60.0, 56), 19, UiKit.INK_SOFT,
          HORIZONTAL_ALIGNMENT_CENTER, 0, UiKit.INK, 'body_italic');
        hl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
        y += 62.0;
      }
      if (!affordable) {
        y = this._reason(y, st) + 4.0;
      }
    } else {
      y = this._reason(y, st) + 6.0;
    }
    y += 6.0;
    let caption = 'LOCKED';
    if (unlocked) {
      caption = reno ? 'RENOVATE' : 'MOVE TO NH 48';
    }
    const face = unlocked ? UiKit.SAFFRON : UiKit.GREY_FACE;
    const b = new UiButton(caption, face, BTN_SIZE);
    b.name = 'PromoButton';
    b.set_font_sizes(30, 24);
    b.big_ring = true;
    b.press_sound = unlocked ? 'build_done' : 'tap';
    this._content.add_child(b);
    b.position = new Vector2((W - BTN_SIZE.x) * 0.5, y);
    if (unlocked) {
      b.set_cost(Fmt.price(float(dget(st, 'cost', 0.0))));
      b.set_affordable(affordable);
    } else {
      b.set_affordable(false);
    }
    b.tapped.connect(this.cb('_on_primary'));
    this.primary_button = b;
    y += BTN_SIZE.y + 24.0;
    this._content.size = new Vector2(W, y);
    this._design = new Vector2(W, HEAD_H + y);
    UiKit.place(this._paper, new Vector2(0, HEAD_H), new Vector2(W, y));
    this._body.size = this._design;
    this._layout();
  }

  /** The before -> after picture (renovation) or the NH 48 preview (move). */
  _picture(y) {
    if (this.kind === 'renovation') {
      const gap = W - 2.0 * PIC_SIZE.x - 40.0;
      this._pic(RENO_BEFORE, new Vector2(20, y), PIC_SIZE, UiKit.MEHNDI_LIGHT, 'house');
      this._pic(RENO_AFTER, new Vector2(W - 20.0 - PIC_SIZE.x, y), PIC_SIZE, UiKit.TEAL_LIGHT, 'family_hall');
      const arrow = new UiIcon('arrow_up', new Vector2(gap, gap), UiKit.MAROON);
      arrow.rotation = PI * 0.5;
      arrow.pivot_offset = new Vector2(gap, gap).mul(0.5);
      arrow.position = new Vector2(20.0 + PIC_SIZE.x, y + (PIC_SIZE.y - gap) * 0.5);
      this._content.add_child(arrow);
      return y + PIC_SIZE.y;
    }
    this._pic(NH48_PREVIEW, new Vector2((W - PIC_ONE.x) * 0.5, y), PIC_ONE, UiKit.MARIGOLD_PALE, 'highway');
    return y + PIC_ONE.y;
  }

  _pic(path, pos, sz, fallback, glyph) {
    const frame = UiKit.panel(fallback, 14.0, 3, UiKit.MAROON);
    frame.clip_contents = true;
    this._content.add_child(frame);
    UiKit.place(frame, pos, sz);
    let tex = null;
    if (ResourceLoader.exists(path)) {
      const r = load(path);
      if (r instanceof Texture2D) {
        tex = r;
      }
    }
    if (tex != null) {
      const tr_ = new TextureRect();
      tr_.texture = tex;
      tr_.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      tr_.expand_mode = TextureRect.EXPAND_IGNORE_SIZE;
      tr_.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED;
      frame.add_child(tr_);
      UiKit.place(tr_, new Vector2(3, 3), sz.sub(new Vector2(6, 6)));
    } else {
      const isz = new Vector2(sz.y * 0.6, sz.y * 0.6);
      const ic = new UiIcon(glyph, isz, Color.WHITE);
      ic.position = sz.sub(isz).mul(0.5);
      frame.add_child(ic);
    }
  }

  /** "PRICES ×1 → ×2 FOREVER" on a marigold band. */
  _prices_banner(y, a, b) {
    const band = UiKit.panel(UiKit.MARIGOLD, 30.0, 3, UiKit.MAROON);
    this._content.add_child(band);
    UiKit.place(band, new Vector2(40, y), new Vector2(W - 80.0, 60));
    const txt = this.tr('PRICES ×{a} → ×{b} FOREVER').replaceAll('{a}', PromoPopup._mult_text(a)).replaceAll('{b}', PromoPopup._mult_text(b));
    let px = 28;
    const f = UiKit.font_bold();
    while (px > 18 && f != null && f.get_string_size(txt, HORIZONTAL_ALIGNMENT_LEFT, -1, px).x > W - 110.0) {
      px -= 1;
    }
    const l = UiKit.label_in(band, txt, new Vector2(0, 0), new Vector2(W - 80.0, 60), px, UiKit.MAROON_DARK);
    l.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    return y + 60.0;
  }

  /** A KEEPS / RESETS / ADDS block: header, then one row per msgid with a glyph. */
  _section(y, head, items, glyph, col, mult) {
    if (!Array.isArray(items) || items.is_empty()) {
      return y;
    }
    UiKit.label_in(this._content, head, new Vector2(36, y), new Vector2(W - 72.0, 32), 21, col, HORIZONTAL_ALIGNMENT_LEFT);
    y += 34.0;
    const f = UiKit.font_body();
    for (const it of items) {
      const txt = this.tr(str(it)).replaceAll('{mult}', mult);
      const ic = new UiIcon(glyph, new Vector2(24, 24), Color.WHITE, col);
      ic.bg_shape = 'rounded';
      ic.pad = 0.2;
      ic.position = new Vector2(40, y + 3.0);
      this._content.add_child(ic);
      let lines = 1;
      if (f != null && f.get_string_size(txt, HORIZONTAL_ALIGNMENT_LEFT, -1, ITEM_PX).x > W - 130.0) {
        lines = 2;
      }
      const l = UiKit.label_in(this._content, txt, new Vector2(76, y - 2.0), new Vector2(W - 112.0, ITEM_H * float(lines)), ITEM_PX,
        UiKit.INK, HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
      l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
      l.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
      y += ITEM_H * float(lines);
    }
    return y + 10.0;
  }

  /** The lock reason ("Opens when all 16 dishes are on the menu", "Opens after
   *  the Family Dhaba, with every counter at Lv 100") or "Save {money}". */
  _reason(y, st) {
    let txt = str(dget(st, 'reason_text', ''));
    if (txt === '') {
      txt = this.kind === 'renovation' ? 'Opens when all 16 dishes are on the menu'
        : 'Opens after the Family Dhaba, with every counter at Lv 100';
    }
    const shown = this.tr(txt).replaceAll('{money}', Fmt.money(float(dget(st, 'short', 0.0))));
    const l = UiKit.label_in(this._content, shown, new Vector2(30, y), new Vector2(W - 60.0, 58), 21,
      str(dget(st, 'reason', '')) === 'cash' ? UiKit.BAD : UiKit.INK, HORIZONTAL_ALIGNMENT_CENTER);
    l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
    l.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this._reason_label = l;
    return y + 60.0;
  }

  /** "2", "3", "1.5" (×{mult}). */
  static _mult_text(m) {
    if (absf(m - roundf(m)) < 0.01) {
      return fmt('%d', int(roundf(m)));
    }
    return fmt('%.1f', m);
  }

  _layout() {
    if (this._body == null) {
      return;
    }
    const vp = this.get_viewport().get_visible_rect().size;
    const s = UiKit.fit_scale(this.get_viewport(), this._design, new Vector2(24, 60));
    this._body.scale = new Vector2(s, s);
    this._body.position = vp.sub(this._design.mul(s)).mul(0.5).round();
  }

  /** Sales keep coming in while the popup is open: rebuild when the promotion
   *  turns affordable (or stops being), else keep "Save {money}" counting down. */
  _on_cash_changed(_cash) {
    if (!this.visible || !this.is_node_ready()) {
      return;
    }
    const st = this.state();
    if (bool(dget(st, 'unlocked', false)) !== this.unlocked_now || bool(dget(st, 'affordable', false)) !== this.affordable_now) {
      this._fill();
    } else if (this.unlocked_now && !this.affordable_now && is_instance_valid(this._reason_label)) {
      const txt = str(dget(st, 'reason_text', ''));
      if (txt !== '') {
        this._reason_label.text = this.tr(txt).replaceAll('{money}', Fmt.money(float(dget(st, 'short', 0.0))));
      }
    }
  }

  // ================================================================ actions
  _allowed(id) {
    return !callable_valid(this.gate) || bool(this.gate(id));
  }

  _on_close() {
    if (!this._allowed('panel_close')) {
      return;
    }
    this.close_button.juice();
    this.close_pressed.emit();
  }

  _on_primary() {
    if (!this._allowed('promo_button') || this.primary_button == null) {
      return;
    }
    // Re-read the state: the cash may have changed since the popup opened.
    const st = this.state();
    if (!bool(dget(st, 'unlocked', false)) || !bool(dget(st, 'affordable', false))) {
      this.primary_button.deny();
      if (bool(dget(st, 'unlocked', false)) !== this.unlocked_now || bool(dget(st, 'affordable', false)) !== this.affordable_now) {
        this._fill();
      }
      return;
    }
    this.primary_button.juice();
    this.action.emit(this.kind === 'renovation' ? 'promo_renovate' : 'promo_move');
  }
}
export default PromoPopup;
