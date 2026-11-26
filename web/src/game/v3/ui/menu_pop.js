// Port of scripts/v3/ui/menu_pop.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, Vector2, Vector3, Rect2, Color, DisplayServer, HORIZONTAL_ALIGNMENT_LEFT, str, int, float, fmt,
  maxf, minf, roundf, is_finite, dget, is_dict, print, callable_valid,
} from '../../../gd/index.js';
import { Game, Sfx, Fx } from '../../autoload.js';
import { UiWorldTag } from './ui_world_tag.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { Fmt } from '../core/fmt.js';
import { FxShine } from '../fx/fx_shine.js';
import { DishArt } from '../world/dish_art.js';
import { Layout3 } from '../world/layout3.js';

// NEW ON THE MENU pop (station menus, docs/v3-station-menus.md §7.2): a
// non-blocking card over a station when a milestone puts a dish on its
// menu. UiRoot creates it on the popup layer (so it draws over the open
// station sheet, where the LEVEL UP tap happened) and feeds it
// Game.menu_unlocked through show_unlock(); a queue (max QUEUE_MAX) plays
// pops one after another, POP_LIFE s each (pop-in TRANS_BACK, a hold with a
// 3 px bob, fade). Card: marigold border, ghost-dark body, the caption, the
// dish icon (DishArt), the EN / HI names and the price (the EN name shares
// its row with the right-aligned price and steps down NAME_PX 24 -> 16 until
// it fits between the icon and the price, so "AMRITSARI KULCHA" no longer
// runs under "8,186"). Reward-burst style
// FX on show (sparkles + a big ripple) and the "menu_unlock" sound. The
// card is clamped on screen: top >= UiKit.hud_top + TOP_CLEAR, bottom <=
// UiRoot.sheet_top() - 8 while the station sheet is open, else <= viewport
// height - BOTTOM_CLEAR (the bottom HUD and the KAAM bar).
// Headless: still queues and prints "[menu_pop] <dish_id>" (no Fx).
// Feel sprint (2026-10-26): the card grows out of its pointer tip (pivot)
// instead of its top-left corner; on show a warm glow blooms behind it, a
// paper confetti burst flies up from behind it (Fx.confetti, under the
// popup layer), a white shine sweeps across it once the pop settles
// (SHINE_AT) and a few gold twinkles follow (TWINKLE_AT). Haptics gives the
// CELEBRATE pulse from Game.menu_unlocked; WorldJuice celebrates over the
// station itself.
// Core and feel (W2-ROOT):
//  - C3.5: each pop stays POP_LIFE 4.0 s (was 2.6; economy menus.pop_life_s
//    when present), so the new dish is read before it rides the trays.
//  - C6.2: show_special(station_id, dish_id) queues the same card for the
//    day's special (UiRoot, when WELCOME BACK does not carry the band):
//    caption "AAJ KA SPECIAL", main line "{dish} ×2 today" (no price
//    column); prints "[menu_pop] special <dish_id>".

const QUEUE_MAX = 4;
const POP_LIFE = 4.0;
const CARD = new Vector2(330, 100);
const PTR = 12.0;
const TOP_CLEAR = 150.0;
const BOTTOM_CLEAR = 440.0;
const BORDER = 3.0;
const CREAM = new Color(1.0, 0.93, 0.78);
/** EN name: left edge, the gap kept before the price, the sizes tried. */
const NAME_X = 80.0;
const NAME_GAP = 12.0;
const NAME_PX = [24, 22, 20, 18, 16];
const PRICE_PX = 18;
/** Seconds after show: the shine sweep, the second twinkle wave. */
const SHINE_AT = 0.24;
const TWINKLE_AT = 0.5;

export class MenuPop extends UiWorldTag {
  static QUEUE_MAX = QUEUE_MAX;
  static POP_LIFE = POP_LIFE;
  static CARD = CARD;
  static PTR = PTR;
  static TOP_CLEAR = TOP_CLEAR;
  static BOTTOM_CLEAR = BOTTOM_CLEAR;
  static BORDER = BORDER;
  static CREAM = CREAM;
  static NAME_X = NAME_X;
  static NAME_GAP = NAME_GAP;
  static NAME_PX = NAME_PX;
  static PRICE_PX = PRICE_PX;
  static SHINE_AT = SHINE_AT;
  static TWINKLE_AT = TWINKLE_AT;

  /** () -> float: the open station sheet's top (INF when closed). Set by UiRoot. */
  sheet_top_fn = null;

  _q = [];        // of [station_id, dish_id, kind ("new" | "special")]
  _station = '';
  _dish = '';
  _left = 0.0;
  _icon = null;
  _name_en = '';
  _name_hi = '';
  _price = '';
  /** "new" (NEW ON THE MENU) or "special" (AAJ KA SPECIAL) for the card on show. */
  _kind = 'new';
  _font_bold = null;
  _font_body = null;
  _shine = null;
  _fx_t = -1.0;

  _setup() {
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.tappable = false;
    this.clamp_x = true;
    this.zoom_scaled = false;     // a screen-space card: keeps its size at any zoom
    this.anchor_frac = new Vector2(0.5, 1.0);
    this.tag_size = CARD.add(new Vector2(0.0, PTR));
    this.bob_px = 3.0;
    this.bob_hz = 0.9;
    // Pop (UiWorldTag scales the control) from the pointer tip, not the corner.
    this.pivot_offset = new Vector2(CARD.x * 0.5, CARD.y + PTR);
    this._shine = new FxShine();
    this.add_child(this._shine);
    this._font_bold = UiKit.font_bold();
    this._font_body = UiKit.font_body();
  }

  /** Queues a pop for `dish_id` over station `station_id`. */
  show_unlock(station_id, dish_id) {
    this._enqueue([station_id, dish_id, 'new']);
  }

  /** C6.2: queues the AAJ KA SPECIAL card for `dish_id` over `station_id`
   *  (never dropped by a full queue: it is shown at most once a session). */
  show_special(station_id, dish_id) {
    this._enqueue([station_id, dish_id, 'special'], true);
  }

  _enqueue(e, force = false) {
    if (this._q.size() >= QUEUE_MAX && !force) {
      return;
    }
    this._q.append(e);
    if (!this._showing && this._left <= 0.0) {
      this._next();
    }
  }

  /** The station of the card on show ("" = none); WorldNoteTag hides its
   *  counter tag under it. */
  showing_station() {
    return this._showing && this._left > 0.0 ? this._station : '';
  }

  /** Seconds a card stays (economy menus.pop_life_s, else POP_LIFE). */
  static pop_life() {
    const m = dget(Game.eco, 'menus', {});
    if (is_dict(m)) {
      return maxf(0.5, float(dget(m, 'pop_life_s', POP_LIFE)));
    }
    return POP_LIFE;
  }

  _next() {
    if (this._q.is_empty()) {
      return;
    }
    const e = this._q.pop_front();
    this._station = str(e[0]);
    this._dish = str(e[1]);
    this._kind = e.size() > 2 ? str(e[2]) : 'new';
    this._left = MenuPop.pop_life();
    this.world_point = Layout3.station_pos(this._station).add(new Vector3(0.0, 1.3, 0.0));
    this._icon = DishArt.icon_texture(this._dish);
    this._name_en = Game.dish_name(this._station, this._dish);
    this._name_hi = Game.dish_name_hi(this._station, this._dish);
    this._price = Fmt.price(Game.dish_price(this._station, this._dish));
    print(fmt('[menu_pop] %s%s', this._kind === 'special' ? 'special ' : '', this._dish));
    this._t = 0.0;
    this.set_shown(true);
    // Clamp now too: the first frame used to draw unclamped (high on the
    // screen) before _process clamped it.
    this._clamp_vertical();
    this.queue_redraw();
    Sfx.play('menu_unlock');
    if (DisplayServer.get_name() !== 'headless') {
      this.call_deferred('_fx');
    }
  }

  _fx() {
    const c = this.global_position.add(new Vector2(CARD.x * 0.5, CARD.y * 0.5));
    Fx.glow_at(c, CARD.x * 0.4, CARD.x * 1.6, UiKit.MARIGOLD, 0.6, 0.6);
    Fx.confetti(c.add(new Vector2(0.0, -CARD.y * 0.3)));
    Fx.sparkles(c, 16, 110.0, UiKit.MARIGOLD);
    Fx.tap_ripple(c, true, CARD);
    this._fx_t = 0.0;
  }

  /** The timed second half of the show FX (shine, twinkles); no tweens. */
  _fx_tick(delta) {
    if (this._fx_t < 0.0) {
      return;
    }
    const t0 = this._fx_t;
    this._fx_t += delta;
    if (t0 < SHINE_AT && this._fx_t >= SHINE_AT && this._shine != null) {
      this._shine.play(CARD, 16.0);
    }
    if (t0 < TWINKLE_AT && this._fx_t >= TWINKLE_AT) {
      const c = this.global_position.add(new Vector2(CARD.x * 0.5, CARD.y * 0.5));
      Fx.sparkles(c, Fx.is_low() ? 4 : 8, 150.0, new Color(1.0, 0.92, 0.6), true, 0.4);
      this._fx_t = -1.0;
    }
  }

  _want() {
    return this._left > 0.0;
  }

  _process(delta) {
    this._fx_tick(delta);
    if (this._left > 0.0) {
      this._left -= delta;
      if (this._left <= 0.0) {
        this.set_shown(false);
        if (!this._q.is_empty()) {
          this._next();
        }
      }
    }
    super._process(delta);
    if (this.visible) {
      this._clamp_vertical();
    }
  }

  /** Keeps the card readable: clear of the top HUD, above the open station
   *  sheet, else above the bottom HUD and the KAAM bar. */
  _clamp_vertical() {
    const vp = this.get_viewport().get_visible_rect().size;
    const top_min = UiKit.hud_top(this.get_viewport()) + TOP_CLEAR;
    let bottom_max = vp.y - BOTTOM_CLEAR;
    if (callable_valid(this.sheet_top_fn)) {
      const st = float(this.sheet_top_fn());
      if (is_finite(st)) {
        bottom_max = st - 8.0;
      }
    }
    let y = this.position.y;
    y = minf(y, bottom_max - this.tag_size.y);
    y = maxf(y, top_min);
    this.position = this.position.with_y(roundf(y));
  }

  _draw() {
    const body = new Rect2(Vector2.ZERO, CARD);
    const r = 16.0;
    UiIcon.fill(this, UiIcon.rrect_pts(body, r), UiKit.MARIGOLD);
    UiIcon.fill(this, UiIcon.rrect_pts(body.grow(-BORDER), r - BORDER), UiKit.GHOST_BG);
    // pointer under the middle
    const pts = [new Vector2(CARD.x * 0.5 - PTR, CARD.y - 1.0), new Vector2(CARD.x * 0.5 + PTR, CARD.y - 1.0),
      new Vector2(CARD.x * 0.5, CARD.y + PTR)];
    UiIcon.fill(this, pts, UiKit.MARIGOLD);
    if (this._icon != null) {
      this.draw_texture_rect(this._icon, new Rect2(new Vector2(16.0, 24.0), new Vector2(52.0, 58.5)), false);
    }
    if (this._font_bold == null) {
      return;
    }
    const caption = this._kind === 'special' ? 'AAJ KA SPECIAL' : 'NEW ON THE MENU';
    this.draw_string(this._font_bold, new Vector2(NAME_X, 16.0 + 12.0), this.tr(caption), HORIZONTAL_ALIGNMENT_LEFT, -1, 15, UiKit.MARIGOLD);
    // The special's card has no price column: its "×2 today" line needs the room.
    const special = this._kind === 'special';
    const pw = special ? 0.0 : this._font_bold.get_string_size(this._price, HORIZONTAL_ALIGNMENT_LEFT, -1, PRICE_PX).x;
    const name_w = CARD.x - 16.0 - NAME_X - (special ? 0.0 : pw + NAME_GAP);
    // Hindi: the Hindi name is the main line and there is no subtitle.
    const hindi = UiKit.is_hindi();
    const main_name = this._main_name();
    this.draw_string(this._font_bold, new Vector2(NAME_X, 46.0 + 20.0), main_name, HORIZONTAL_ALIGNMENT_LEFT, name_w, this._name_px(name_w), Color.WHITE);
    if (!hindi && this._name_hi !== '' && this._font_body != null) {
      this.draw_string(this._font_body, new Vector2(NAME_X, 74.0 + 14.0), this._name_hi, HORIZONTAL_ALIGNMENT_LEFT, 200, 17, CREAM);
    }
    if (!special) {
      this.draw_string(this._font_bold, new Vector2(CARD.x - 16.0 - pw, 60.0 + 7.0), this._price, HORIZONTAL_ALIGNMENT_LEFT, -1, PRICE_PX, UiKit.GAIN);
    }
  }

  /** Largest of NAME_PX at which the EN name is no wider than `w` (the last
   *  size when none fits; draw_string then clips at `w`). */
  _name_px(w) {
    const n = this._main_name();
    for (const v of NAME_PX) {
      const px = int(v);
      if (this._font_bold.get_string_size(n, HORIZONTAL_ALIGNMENT_LEFT, -1, px).x <= w) {
        return px;
      }
    }
    return int(NAME_PX[NAME_PX.size() - 1]);
  }

  /** The card's main line: the dish name (Hindi: the Hindi name), or for the
   *  special "{dish} ×2 today" with the dish in title case (Hindi: its name). */
  _main_name() {
    const hindi = UiKit.is_hindi();
    if (this._kind === 'special') {
      const d = hindi ? this.tr(this._name_en) : Game.title_case(this._name_en);
      return this.tr('{dish} ×2 today').replaceAll('{dish}', d);
    }
    return hindi ? this.tr(this._name_en) : this._name_en;
  }
}
