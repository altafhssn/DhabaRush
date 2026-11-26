// Port of scripts/v3/ui/quick_buy.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, Color, Vector2, Vector3, Rect2, Tween, InputEventMouseButton,
  HORIZONTAL_ALIGNMENT_LEFT, MOUSE_BUTTON_LEFT,
  OS, print, str, int, float, bool, fmt, dget, dkeys, is_instance_valid, callable_valid,
  clampf, maxf, minf, absf, roundf,
} from '../../../gd/index.js';
import { Game, Refs } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiButton } from './ui_button.js';
import { StaffRows } from './staff_rows.js';
import { Fmt } from '../core/fmt.js';

// The 2-tap card on a ghost in the world (round 2 step 2, owner decision 4 /
// D2-a, docs/round2/ui-proposal.md §3.4 / §3.5, mockup 03 F). A tap on the
// ghost waiter's "+ WAITER" tag or a ghost table's "+ TABLE" tag opens it,
// anchored just above the ghost; one more tap buys. No panel, nothing to
// close:
//   waiter: [avatar +] HIRE WAITER 3 / "Food waits 12 s → about 7 s."
//           [HIRE 1,200]  STAFF ›
//   table:  [table +]  TABLE 3 / "+4 seats: more travellers sit down."
//           [BUILD 300]   BUILD ›
// A tap anywhere else closes it (UiRoot decides, gate "panel_close"). After a
// purchase it closes itself (UiRoot shows the new waiter / table).
// Signals: action(id) after a purchase ("waiter_hire", or "seating_add" for a
// table, the ids the old panels used), link(kind) for STAFF › / BUILD ›
// ("staff" / "build"), outside_tapped.
// Anchors: buy_button ("quick_buy_button", and the old "waiter_hire_button" /
// "seating_add_button" while it shows), link_button ("quick_buy_link").
//
// Core and feel (W2-PANELS, C2.4 / C3.1): the waiter card says what one
// waiter carries against what the dhaba needs (StaffRows.waiter_need_text(),
// from Game.waiter_need()): "One waiter carries about 9 orders a minute. Your
// dhaba needs about 12 a minute." The card is 196 px tall (was 170) so the
// line wraps to two lines above the buttons (26 px lower). Debug prints on
// open: "[ui] waiter card: <text>" and "[ui] quick card <kind>: card <rect>
// ... overlap none" (the layout check).
// W2-FIX-ui: the card keeps clear of the HUD readout (Hud.meter(), by name):
// when it would cover it, it slides right of it.

const CARD_SIZE = new Vector2(440, 196);
const PTR = 16.0;
const MARGIN = 12.0;
const TOP_MIN = 196.0;
const BUY_SIZE = new Vector2(196, 70);
const LINK_SIZE = new Vector2(128, 54);
const AVATAR_D = 78.0;
// Card-local layout: title, the two-line description, the buttons (26 px
// lower than in the 170 px card). Baloo 2 lines are tall (38 px at 18 px,
// line spacing -32 %), so the description starts under the title's ink and
// its box is sized to its lines.
const TITLE_RECT = new Rect2(110, 4, 316, 46);
const DESC_POS = new Vector2(110, 42);
const DESC_W = 316.0;
const DESC_LINES = 2;
const DESC_PX = [17, 16, 15, 14];
const BUY_POS = new Vector2(104, 112);
const LINK_Y = 120.0;
// Ink of a Latin line relative to its baseline (layout check only).
const INK_UP = 0.75;
const INK_DOWN = 0.28;

export class QuickBuy extends Control {
  static CARD_SIZE = CARD_SIZE;
  static PTR = PTR;
  static MARGIN = MARGIN;
  static TOP_MIN = TOP_MIN;
  static BUY_SIZE = BUY_SIZE;
  static LINK_SIZE = LINK_SIZE;
  static AVATAR_D = AVATAR_D;
  static TITLE_RECT = TITLE_RECT;
  static DESC_POS = DESC_POS;
  static DESC_W = DESC_W;
  static DESC_LINES = DESC_LINES;
  static DESC_PX = DESC_PX;
  static BUY_POS = BUY_POS;
  static LINK_Y = LINK_Y;
  static INK_UP = INK_UP;
  static INK_DOWN = INK_DOWN;

  /** (id: String) -> bool, set by UiRoot (tutorial button gating). */
  gate = null;
  /** "waiters" or "tables" ("" while closed). */
  kind = '';
  world_point = Vector3.ZERO;
  /** The table set index on a table card. */
  index = -1;
  /** upgrade_bought's source for this card's buy (plan 2.8, C3.1): "world_card",
   *  or "chip" when the NEXT chip opened it (UiRoot sets it before open_for). */
  source = 'world_card';
  buy_button = null;
  link_button = null;

  _catcher = null;
  _card = null;
  _ptr = null;
  _icon_root = null;
  _title = null;
  _desc = null;
  _open = false;
  _tw = null;
  _ptr_x = CARD_SIZE.x * 0.5;

  constructor() {
    super();
    this.add_signals('action', 'link', 'outside_tapped');
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.visible = false;
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._catcher = new Control();
    this._catcher.name = 'QuickOutside';
    this._catcher.mouse_filter = Control.MOUSE_FILTER_STOP;
    this._catcher.gui_input.connect(this.cb('_on_catcher_input'));
    this.add_child(this._catcher);
    this._catcher.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._card = UiKit.card(UiKit.CARD, 18.0, 5);
    this._card.name = 'QuickCard';
    this._card.mouse_filter = Control.MOUSE_FILTER_STOP;
    const sb = this._card.get_theme_stylebox('panel');
    sb.set_border_width_all(3);
    sb.border_width_bottom = 6;
    sb.border_color = UiKit.GHOST_CYAN.darkened(0.25);
    sb.shadow_color = new Color(0, 0, 0, 0.28);
    sb.shadow_size = 10;
    sb.shadow_offset = new Vector2(0, 4);
    this.add_child(this._card);
    this._card.size = CARD_SIZE;
    this._card.pivot_offset = new Vector2(CARD_SIZE.x * 0.5, CARD_SIZE.y + PTR);
    this._ptr = new Control();
    this._ptr.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._ptr.draw.connect(this.cb('_draw_ptr'));
    this._card.add_child(this._ptr);
    UiKit.place(this._ptr, new Vector2(0, CARD_SIZE.y - 6.0), new Vector2(CARD_SIZE.x, PTR + 8.0));
    this._card.move_child(this._ptr, 0);
    this._icon_root = new Control();
    this._icon_root.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._card.add_child(this._icon_root);
    UiKit.place(this._icon_root, new Vector2(16, 16), new Vector2(AVATAR_D + 30.0, AVATAR_D + 30.0));
    this._title = UiKit.label_in(this._card, '', TITLE_RECT.position, TITLE_RECT.size, 24, UiKit.TEAL_DARK, HORIZONTAL_ALIGNMENT_LEFT);
    // C2.4: up to two lines (word wrap), top-aligned under the title.
    this._desc = UiKit.para(this._card, '', DESC_POS, DESC_W, int(DESC_PX[0]), UiKit.INK_SOFT, DESC_LINES);
    this._desc.name = 'QuickDesc';
    this._desc.size = new Vector2(DESC_W, QuickBuy._desc_h(int(DESC_PX[0]), DESC_LINES));
    this.buy_button = new UiButton('HIRE', UiKit.SAFFRON, BUY_SIZE);
    this.buy_button.name = 'QuickBuyButton';
    this.buy_button.set_font_sizes(20, 24);
    this.buy_button.big_ring = true;
    this._card.add_child(this.buy_button);
    this.buy_button.position = BUY_POS;
    this.buy_button.tapped.connect(this.cb('_on_buy'));
    this.link_button = new UiButton('STAFF ›', UiKit.CARD, LINK_SIZE);
    this.link_button.name = 'QuickLink';
    this.link_button.set_caption_color(UiKit.TEAL_DARK, new Color(0, 0, 0, 0), 0);
    this.link_button.set_font_sizes(21);
    this.link_button.lip_px = 0.0;
    this.link_button.highlight = false;
    this.link_button.press_sound = 'tap';
    this._card.add_child(this.link_button);
    this.link_button.position = new Vector2(CARD_SIZE.x - LINK_SIZE.x - 8.0, LINK_Y);
    this.link_button.tapped.connect(this.cb('_on_link'));
    Game.cash_changed.connect(this.cb('_on_cash_changed'));
    this.set_process(false);
  }

  // ================================================================ open / close
  /** Opens the card for `p_kind` ("waiters" / "tables") over `p_world` (the
   *  ghost's head / tag point); `p_index` = the table set on a table card. */
  open_for(p_kind, p_world, p_index = -1) {
    this.kind = p_kind;
    this.world_point = p_world;
    this.index = p_index;
    this._fill();
    this._open = true;
    this.visible = true;
    this._catcher.visible = true;
    this._follow();
    if (OS.is_debug_build()) {
      print(this.debug_layout());
    }
    if (this._tw != null && this._tw.is_valid()) {
      this._tw.kill();
    }
    this._card.modulate = this._card.modulate.with_a(0.0);
    this._card.scale = Vector2.ONE.mul(0.6);
    this._tw = this.create_tween().set_parallel(true);
    this._tw.tween_property(this._card, 'modulate:a', 1.0, 0.12);
    this._tw.tween_property(this._card, 'scale', Vector2.ONE, 0.22).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
    this.set_process(true);
  }

  close() {
    if (!this._open) {
      return;
    }
    this._open = false;
    this._catcher.visible = false;
    if (this._tw != null && this._tw.is_valid()) {
      this._tw.kill();
    }
    this._tw = this.create_tween().set_parallel(true);
    this._tw.tween_property(this._card, 'modulate:a', 0.0, 0.12);
    this._tw.tween_property(this._card, 'scale', Vector2.ONE.mul(0.85), 0.12);
    this._tw.chain().tween_callback(this.cb('_on_closed'));
  }

  is_open() {
    return this._open;
  }

  _on_closed() {
    if (!this._open) {
      this.visible = false;
      this.kind = '';
      this.set_process(false);
    }
  }

  _fill() {
    for (const c of this._icon_root.get_children()) {
      c.queue_free();
    }
    if (this.kind === 'tables') {
      const ic = new UiIcon('table_plus', new Vector2(AVATAR_D, AVATAR_D), Color.WHITE, UiKit.MEHNDI_LIGHT);
      ic.pad = 0.1;
      this._icon_root.add_child(ic);
      this._title.text = fmt(this.tr('TABLE %d'), UiKit.gint('table_count', [], 0) + 1);
      this._desc.text = fmt(this.tr('+%d seats: more travellers sit down.'), UiKit.seats_per_table());
      this.buy_button.set_caption('BUILD');
      this.link_button.set_caption('BUILD ›');
    } else {
      StaffRows.avatar(this._icon_root, 'waiters', Vector2.ZERO, AVATAR_D, 'plus');
      this._title.text = fmt(this.tr('HIRE WAITER %d'), StaffRows.count('waiters') + 1);
      // C2.4: what one waiter carries against what the dhaba needs (the
      // readout); the seconds line only without it.
      const need = StaffRows.waiter_need_text();
      if (need !== '') {
        this._desc.text = need;
      } else {
        const eff = StaffRows.hire_effect('waiters');
        if (str(dget(eff, 'kind', '')) === 'wait') {
          this._desc.text = this.tr('Food waits {now} → about {after}.').format({ 'now': StaffRows.secs_word(float(eff['now'])),
            'after': StaffRows.secs_word(float(eff['after'])) });
        } else {
          this._desc.text = str(dget(eff, 'short', this.tr('Food reaches the tables faster.')));
        }
      }
      this.buy_button.set_caption('HIRE');
      this.link_button.set_caption('STAFF ›');
      StaffRows.log_waiter_card(this._desc.text);
    }
    const px = QuickBuy._desc_px(this._desc.text);
    this._desc.add_theme_font_size_override('font_size', px);
    this._desc.size = new Vector2(DESC_W, QuickBuy._desc_h(px, DESC_LINES));
    this._refresh_cost();
  }

  /** The largest of DESC_PX at which `text` wraps to at most DESC_LINES lines. */
  static _desc_px(text) {
    return StaffRows.fit_lines_px(text, DESC_PX, DESC_W, DESC_LINES);
  }

  /** Height of `lines` body lines at `px` (UiKit.label's line spacing). */
  static _desc_h(px, lines) {
    const f = UiKit.font_body();
    const h = f != null ? f.get_height(px) : px * 2.1;
    return h * float(lines) - float(int(px * 0.32)) * float(lines - 1);
  }

  /** The ink band of a label's lines (centred single line or top-aligned
   *  block), card-local: x from the label, y from the font's ascent. */
  static _ink(l, px, lines, top_aligned) {
    const f = !top_aligned ? UiKit.font_bold() : UiKit.font_body();
    const h = f != null ? f.get_height(px) : px * 2.1;
    const asc = f != null ? f.get_ascent(px) : px * 1.5;
    const pitch = h - float(int(px * 0.32));
    const block = h + pitch * float(lines - 1);
    const top = top_aligned ? l.position.y : l.position.y + (l.size.y - block) * 0.5;
    const y0 = top + asc - INK_UP * float(px);
    const y1 = top + asc + pitch * float(lines - 1) + INK_DOWN * float(px);
    return new Rect2(l.position.x, y0, l.size.x, y1 - y0);
  }

  /** Debug (--open=quick:<kind>): the card's rect on screen and its parts'
   *  rects (card-local), and any overlap between them:
   *  "[ui] quick card waiters: card (x, y, w, h) inside true | title ... | desc
   *  ... lines 2 px 16 | buy ... | link ... | icon ... | overlap none". */
  debug_layout() {
    const px = QuickBuy._desc_px(this._desc.text);
    const lines = StaffRows.wrap_lines(this._desc.text, px, DESC_W);
    const tpx = this._title.get_theme_font_size('font_size');
    const parts = {
      'title': QuickBuy._ink(this._title, tpx, 1, false),
      'desc': QuickBuy._ink(this._desc, px, lines, true),
      'buy': new Rect2(this.buy_button.position, this.buy_button.size),
      'link': new Rect2(this.link_button.position, this.link_button.size),
      'icon': new Rect2(this._icon_root.position, Vector2.ONE.mul(AVATAR_D * 1.08)),
    };
    const keys = dkeys(parts);
    const hits = [];
    if (lines > DESC_LINES) {
      hits.append(fmt('desc %d lines', lines));
    }
    const card_r = new Rect2(Vector2.ZERO, CARD_SIZE);
    for (let a = 0; a < keys.size(); a++) {
      const ra = parts[keys[a]];
      if (!card_r.encloses(ra)) {
        hits.append(fmt('%s>card', keys[a]));
      }
      for (let b = a + 1; b < keys.size(); b++) {
        const rb = parts[keys[b]];
        if (ra.intersects(rb)) {
          hits.append(fmt('%s/%s', keys[a], keys[b]));
        }
      }
    }
    const vs = this.get_viewport().get_visible_rect().size;
    const on_screen = new Rect2(this._card.position, CARD_SIZE);
    const inside = new Rect2(Vector2.ZERO, vs).encloses(on_screen);
    let out = fmt('[ui] quick card %s: card %s inside %s', this.kind, QuickBuy._r(on_screen), str(inside));
    for (const k of keys) {
      out += fmt(' | %s %s', k, QuickBuy._r(parts[k]));
      if (k === 'desc') {
        out += fmt(' lines %d px %d', lines, px);
      }
    }
    out += fmt(' | overlap %s', !hits.is_empty() ? hits.join(', ') : 'none');
    return out;
  }

  static _r(r) {
    return fmt('(%d, %d, %d, %d)', int(roundf(r.position.x)), int(roundf(r.position.y)), int(roundf(r.size.x)),
      int(roundf(r.size.y)));
  }

  _cost() {
    if (this.kind === 'tables') {
      return UiKit.gfloat('table_cost', [], 0.0);
    }
    return StaffRows.hire_cost('waiters');
  }

  _refresh_cost() {
    const c = this._cost();
    this.buy_button.set_cost(Fmt.price(c));
    this.buy_button.set_affordable(Game.can_afford(c));
  }

  _on_cash_changed(_cash) {
    if (this._open) {
      this._refresh_cost();
    }
  }

  static _fit_body(text, sizes, max_w) {
    const f = UiKit.font_body();
    for (const v of sizes) {
      if (f == null || f.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, int(v)).x <= max_w) {
        return int(v);
      }
    }
    return int(sizes[sizes.size() - 1]);
  }

  // ================================================================ placement
  _process(_delta) {
    if (this.visible) {
      this._follow();
    }
  }

  /** The pointer tip sits on the projected world point; the card is kept
   *  MARGIN px inside the screen and below the HUD band (the pointer slides
   *  along the card's bottom edge instead). */
  _follow() {
    const cam = this.get_viewport().get_camera_3d();
    const vs = this.get_viewport().get_visible_rect().size;
    let tip = new Vector2(vs.x * 0.5, vs.y * 0.45);
    if (cam != null && !cam.is_position_behind(this.world_point)) {
      tip = cam.unproject_position(this.world_point);
    }
    let x = clampf(tip.x - CARD_SIZE.x * 0.5, MARGIN, maxf(MARGIN, vs.x - CARD_SIZE.x - MARGIN));
    const y = clampf(tip.y - CARD_SIZE.y - PTR, TOP_MIN, maxf(TOP_MIN, vs.y - CARD_SIZE.y - 180.0));
    // W2-FIX-ui: the HUD readout (Hud.meter(), W2-HUD, by name) extends the
    // HUD's left column below TOP_MIN; the card slides right of it so the
    // readout stays readable (the pointer still slides to the plate).
    const mr = this._meter_rect();
    if (mr.has_area() && new Rect2(new Vector2(x, y), CARD_SIZE).intersects(mr)) {
      x = minf(mr.end.x + MARGIN, maxf(MARGIN, vs.x - CARD_SIZE.x - MARGIN));
    }
    this._card.position = new Vector2(x, y).round();
    const px = clampf(tip.x - x, 34.0, CARD_SIZE.x - 34.0);
    if (absf(px - this._ptr_x) > 0.5) {
      this._ptr_x = px;
      this._ptr.queue_redraw();
    }
    this._card.pivot_offset = new Vector2(this._ptr_x, CARD_SIZE.y + PTR);
  }

  /** The HUD readout's screen rect (grown 4 px) while it shows, else Rect2(). */
  _meter_rect() {
    const hv = Refs.hud;
    if (!is_instance_valid(hv) || !hv.has_method('meter')) {
      return new Rect2();
    }
    const mv = hv.call('meter');
    if (!(mv instanceof Control) || !is_instance_valid(mv)) {
      return new Rect2();
    }
    const m = mv;
    if (!m.is_visible_in_tree() || m.modulate.a <= 0.01) {
      return new Rect2();
    }
    return m.get_global_rect().grow(4.0);
  }

  _draw_ptr() {
    const edge = UiKit.GHOST_CYAN.darkened(0.25);
    const x = this._ptr_x;
    this._ptr.draw_colored_polygon([new Vector2(x - 15.0, 0.0), new Vector2(x + 15.0, 0.0),
      new Vector2(x, PTR + 6.0)], edge);
    this._ptr.draw_colored_polygon([new Vector2(x - 10.0, 0.0), new Vector2(x + 10.0, 0.0),
      new Vector2(x, PTR - 1.0)], UiKit.CARD);
  }

  // ================================================================ input
  _allowed(id) {
    return !callable_valid(this.gate) || bool(this.gate(id));
  }

  _on_buy() {
    if (!this._open) {
      return;
    }
    const id = this.kind === 'tables' ? 'seating_add' : 'waiter_hire';
    if (!this._allowed(id)) {
      return;
    }
    let ok = false;
    if (this.kind === 'tables') {
      ok = UiKit.gbool('can_buy_table', [], true) && UiKit.gbool('buy_table', [this.source], false);
    } else {
      ok = StaffRows.can_hire('waiters') && UiKit.gbool('buy_waiter_hire', [this.source], false);
    }
    if (!ok) {
      this.buy_button.deny();
      return;
    }
    this.buy_button.juice();
    this.action.emit(id);
  }

  _on_link() {
    if (!this._open) {
      return;
    }
    const id = 'quick_buy_link';
    if (!this._allowed(id) && !this._allowed('panel_close')) {
      return;
    }
    this.link_button.juice();
    this.link.emit(this.kind === 'tables' ? 'build' : 'staff');
  }

  _on_catcher_input(event) {
    if (event instanceof InputEventMouseButton) {
      const mb = event;
      if (mb.pressed && mb.button_index === MOUSE_BUTTON_LEFT) {
        this._catcher.accept_event();
        this.outside_tapped.emit();
      }
    }
  }
}
