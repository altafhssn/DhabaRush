// Port of scripts/v3/ui/vip_popup.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, Panel, HBoxContainer, BoxContainer, TextServer, Vector2, Color, NOTIFICATION_TRANSLATION_CHANGED,
  HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_CENTER, str, float, bool, fmt, dget,
  is_dict, is_bool, callable_valid,
} from '../../../gd/index.js';
import { Game, Refs, Ads, Iap } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiButton } from './ui_button.js';
import { UiPattern } from './ui_pattern.js';
import { SdkNotice } from './sdk_notice.js';
import { Fmt } from '../core/fmt.js';
import { Funnel } from '../core/funnel.js';

// VIP offer popup (spec 3.11, 4.6, J12, J14), redesigned per the critic as a
// painted truck tailgate: "SETH-JI SPECIAL" maroon title board, a marigold
// tailgate with a kettle rosette, "HAMESHA KE LIYE" and "DOUBLE KAMAAI!",
// an UNLOCK button (Iap "vip_x2", permanent x2 income), and a peacock-teal
// reward panel with a rubber-banded bundle and a FREE (rewarded ad) button.
// Appears in a single frame; UiRoot owns the 50% dim.
// UX fix (A4.4 / A5 / D7): English copy ("VIP OFFER", "×2 ALL INCOME",
// "UNLOCK · ₹299", "▶ WATCH AD") and a `free_only` variant (the tailgate and
// its offer hidden, the body 690 x 660) for the first session / the tutorial.
// Core and feel (W1-MONEY):
//  - C7.5: the free variant is "FREE BONUS" and the caption "Watch a short ad
//    for a +%s bonus." (Fmt.money with the bill icon, never ₹).
//  - C7.4: three variants, `variant` "free" | "starter" | "vip" (UiRoot takes
//    it from Game.offer_variant()). "starter": the tailgate sells the one-time
//    STARTER PACK (Iap "starter_pack": "+{money} dhaba cash, one time",
//    "ONE-TIME OFFER", BUY · price); "vip": "ONE-TIME · FOREVER" on the pill.
//    Game.set_vip only for vip_x2; the starter is paid by Game after the
//    tutorial (offers module).
//  - C7.2: before the ad shows, Game.set_ad_pending("wall_ad", reward) (paid
//    on the next launch if the app dies under the ad; not inside the
//    tutorial's chain, whose relaunch replays the beat); cleared when it ends,
//    after the reward is paid (lead decision 6(b)).

const DESIGN = new Vector2(690, 990);
const DESIGN_FREE = new Vector2(690, 660);
const BIG_MAX_W = 410.0;

export class VipPopup extends Control {
  static DESIGN = DESIGN;
  /** Soft launch analytics: once-per-install funnel events. */
  static get Funnel() { return Funnel; }
  static DESIGN_FREE = DESIGN_FREE;
  static BIG_MAX_W = BIG_MAX_W;

  gate = null;
  hud = null;
  reward = 100.0;
  /** C7.4: "free" | "starter" | "vip" (the one shown). */
  variant = 'free';
  close_button = null;
  free_button = null;
  unlock_button = null;

  _body = null;
  _amount = null;
  _bundle = null;
  _busy = false;
  /** FREE paid on this showing (reset by open()): a press during the close fade
   *  pays nothing. */
  _paid = false;
  free_only = false;
  _design = DESIGN;
  _title_label = null;
  _paper = null;
  _gate_p = null;
  _reward_p = null;
  _caption = null;
  _big = null;
  /** C7.4: the tailgate pill ("ONE-TIME · FOREVER" / "ONE-TIME OFFER") and the
   *  starter pack's amount line. */
  _pill_label = null;
  _starter_label = null;
  /** The Iap product UNLOCK / BUY sells in this variant. */
  _product = 'vip_x2';

  constructor() {
    super();
    // signal close_pressed; signal action(id): "vip_free" (ad watched, reward
    // credited) or "vip_unlock" (purchase done).
    this.add_signals('close_pressed', 'action');
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.visible = false;
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    this._layout();
    Game.vip_changed.connect(this.cb('_on_vip_changed'));
  }

  /** p_variant: "free" | "starter" | "vip", or a bool (true = the FREE BONUS
   *  variant without an offer, false = VIP; the D7 free_only flag). */
  open(p_reward, p_variant = false) {
    this.reward = p_reward > 0.0 ? p_reward : Game.ad_bubble_reward();
    this._amount.text = Fmt.money(this.reward);
    this._caption.text = fmt(this.tr('Watch a short ad for a +%s bonus.'), Fmt.money(this.reward));
    this._busy = false;
    this._paid = false;
    this.free_button.set_affordable(true);
    const v = is_bool(p_variant) ? (bool(p_variant) ? 'free' : 'vip') : str(p_variant);
    this._apply_variant(['free', 'starter', 'vip'].has(v) ? v : 'free');
    this._refresh_unlock();
    this.visible = true;
    this.modulate = this.modulate.with_a(1.0);
    UiKit.kill_fade(this);
  }

  _apply_variant(v) {
    this.variant = v;
    const on = v === 'free';
    this.free_only = on;
    this._product = v === 'starter' ? Iap.STARTER : 'vip_x2';
    this._design = on ? DESIGN_FREE : DESIGN;
    this._body.size = this._design;
    switch (v) {
      case 'free':
        this._title_label.text = 'FREE BONUS';
        break;
      case 'starter':
        this._title_label.text = 'STARTER PACK';
        break;
      default:
        this._title_label.text = 'VIP OFFER';
        break;
    }
    this._gate_p.visible = !on;
    this.unlock_button.visible = !on;
    const starter = v === 'starter';
    this._big.visible = !starter;
    this._starter_label.visible = starter;
    if (starter) {
      this._starter_label.text = this.tr('+{money} dhaba cash, one time').replaceAll('{money}', Fmt.money(this._starter_amount()));
    }
    this._fit_pill(starter ? 'ONE-TIME OFFER' : 'ONE-TIME · FOREVER');
    UiKit.place(this._paper, new Vector2(0, 96), new Vector2(this._design.x, this._design.y - 96.0));
    const dy = on ? -316.0 : 0.0;
    this._reward_p.position = new Vector2(14, 428.0 + dy);
    this.free_button.position = new Vector2((this._design.x - 300.0) * 0.5, 800.0 + dy);
    this._caption.position = new Vector2(20, 908.0 + dy);
    this._layout();
  }

  close() {
    if (this.visible) {
      UiKit.fade(this, 0.0, 0.1);
    }
  }

  is_open() {
    return this.visible && this.modulate.a > 0.5;
  }

  is_busy() {
    return this._busy;
  }

  // ================================================================ build
  _build() {
    this._body = new Control();
    this._body.mouse_filter = Control.MOUSE_FILTER_STOP;
    this._body.size = DESIGN;
    this.add_child(this._body);

    // title board
    const title = new Panel();
    title.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    const tsb = UiKit.box(UiKit.MAROON, 0.0);
    tsb.corner_radius_top_left = 24;
    tsb.corner_radius_top_right = 24;
    tsb.border_width_bottom = 5;
    tsb.border_color = UiKit.MARIGOLD;
    title.add_theme_stylebox_override('panel', tsb);
    this._body.add_child(title);
    UiKit.place(title, Vector2.ZERO, new Vector2(DESIGN.x, 96));
    const note = new UiIcon('note', new Vector2(50, 33));
    note.position = new Vector2(24, 31);
    title.add_child(note);
    this._title_label = UiKit.label_in(title, 'VIP OFFER', new Vector2(86, 16), new Vector2(500, 64), 34, Color.WHITE,
      HORIZONTAL_ALIGNMENT_LEFT, 6, UiKit.MAROON_DARK);
    this.close_button = UiKit.close_button(54.0);
    this.close_button.position = new Vector2(DESIGN.x - 72.0, 20.0);
    this.close_button.tapped.connect(this.cb('_on_close'));
    title.add_child(this.close_button);

    const paper = new Panel();
    paper.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    const psb = UiKit.box(UiKit.PAPER, 0.0);
    psb.corner_radius_bottom_left = 24;
    psb.corner_radius_bottom_right = 24;
    paper.add_theme_stylebox_override('panel', psb);
    this._body.add_child(paper);
    UiKit.place(paper, new Vector2(0, 96), new Vector2(DESIGN.x, DESIGN.y - 96.0));
    this._body.move_child(paper, 0);
    this._paper = paper;

    // tailgate
    const gate_p = UiKit.panel(UiKit.MARIGOLD, 16.0, 4, UiKit.MAROON);
    this._gate_p = gate_p;
    gate_p.clip_contents = true;
    this._body.add_child(gate_p);
    UiKit.place(gate_p, new Vector2(14, 112), new Vector2(662, 300));
    const flowers = new UiPattern('doodles', ['flower', 'star'], new Color(0.56, 0.11, 0.23, 0.1), 96.0);
    gate_p.add_child(flowers);
    UiKit.place(flowers, Vector2.ZERO, new Vector2(662, 300));
    const band_top = new UiPattern('truck_band');
    gate_p.add_child(band_top);
    UiKit.place(band_top, new Vector2(14, 8), new Vector2(634, 16));
    const band_bot = new UiPattern('truck_band');
    gate_p.add_child(band_bot);
    UiKit.place(band_bot, new Vector2(14, 276), new Vector2(634, 16));
    const rosette = new UiIcon('rosette', new Vector2(206, 206));
    rosette.position = new Vector2(16, 34);
    gate_p.add_child(rosette);
    UiKit.label_in(gate_p, 'HORN OK PLEASE', new Vector2(10, 238), new Vector2(230, 32), 17, UiKit.MAROON);
    const forever = UiKit.pill(UiKit.TEAL, new Vector2(236, 38));
    gate_p.add_child(forever);
    forever.position = new Vector2(318, 34);
    this._pill_label = UiKit.label_in(forever, 'ONE-TIME · FOREVER', new Vector2(0, -6), new Vector2(236, 50), 18, Color.WHITE);
    // Baloo 2's tall line box: 44 px with -28 spacing keeps two lines above UNLOCK.
    // "HORN OK PLEASE" stays English in every language (truck-art slogan).
    this._big = UiKit.label_in(gate_p, '', new Vector2(232, 70), new Vector2(410, 132), 44, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 12, UiKit.MAROON);
    this._big.add_theme_constant_override('line_spacing', -28);
    this._fit_big();
    // C7.4: the starter pack's amount line (in place of "×2 ALL INCOME").
    this._starter_label = UiKit.label_in(gate_p, '', new Vector2(232, 66), new Vector2(410, 140), 34, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 10, UiKit.MAROON);
    this._starter_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
    this._starter_label.visible = false;
    this.unlock_button = new UiButton('UNLOCK', UiKit.MAROON, new Vector2(236, 64));
    this.unlock_button.set_font_sizes(24, 18);
    this.unlock_button.big_ring = true;
    this.unlock_button.position = new Vector2(318, 211);
    this.unlock_button.tapped.connect(this.cb('_on_unlock'));
    gate_p.add_child(this.unlock_button);

    // reward panel
    const rp = UiKit.panel(UiKit.TEAL, 18.0, 4, UiKit.TEAL_DARK);
    rp.clip_contents = true;
    this._body.add_child(rp);
    this._reward_p = rp;
    UiKit.place(rp, new Vector2(14, 428), new Vector2(662, 350));
    const rays = new UiPattern('rays', [], new Color(1, 1, 1, 0.08));
    rp.add_child(rays);
    UiKit.place(rays, Vector2.ZERO, new Vector2(662, 350));
    const jaali = new UiPattern('jaali', [], new Color(1, 1, 1, 0.06), 90.0);
    rp.add_child(jaali);
    UiKit.place(jaali, Vector2.ZERO, new Vector2(662, 350));
    this._bundle = new UiIcon('bundle', new Vector2(270, 186));
    this._bundle.position = new Vector2((662.0 - 270.0) * 0.5, 34);
    rp.add_child(this._bundle);
    const arow = new HBoxContainer();
    arow.alignment = BoxContainer.ALIGNMENT_CENTER;
    arow.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    arow.add_theme_constant_override('separation', 10);
    rp.add_child(arow);
    UiKit.place(arow, new Vector2(0, 236), new Vector2(662, 96));
    const an = new UiIcon('note', new Vector2(64, 42));
    an.size_flags_vertical = Control.SIZE_SHRINK_CENTER;
    arow.add_child(an);
    this._amount = UiKit.label('1,000', 64, Color.WHITE, 12, UiKit.INK);
    this._amount.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    arow.add_child(this._amount);

    // ▶ WATCH AD (the rewarded ad)
    this.free_button = new UiButton('WATCH AD', UiKit.SAFFRON, new Vector2(300, 92));
    this.free_button.set_font_sizes(34);
    this.free_button.set_glyph_inline('play', new Vector2(44, 44), Color.WHITE, UiKit.MAROON);
    this.free_button.big_ring = true;
    this.free_button.position = new Vector2((DESIGN.x - 300.0) * 0.5, 800);
    this.free_button.tapped.connect(this.cb('_on_free'));
    this._body.add_child(this.free_button);
    this._caption = UiKit.label_in(this._body, '', new Vector2(20, 908),
      new Vector2(DESIGN.x - 40.0, 44), 20, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_CENTER, 0, UiKit.INK, 'body_italic');
    this._caption.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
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

  /** "×2 ALL INCOME" on one line when it fits, else two (the msgid stays on the
   *  label, so it re-translates live; the line break is re-chosen per language). */
  _fit_big() {
    let msg = '×2 ALL INCOME';
    if (UiKit.font_bold().get_string_size(this.tr(msg), HORIZONTAL_ALIGNMENT_LEFT, -1, 44).x > BIG_MAX_W) {
      msg = '×2\nALL INCOME';
    }
    this._big.text = msg;
  }

  _notification(what) {
    if (what === NOTIFICATION_TRANSLATION_CHANGED && this._big != null) {
      this._fit_big();
      if (this._pill_label != null) {
        this._fit_pill(this._pill_label.text);
      }
    }
  }

  /** The pill's caption at 18 px, smaller when the translation is wider. */
  _fit_pill(msg) {
    if (this._pill_label == null) {
      return;
    }
    this._pill_label.text = msg;
    let px = 18;
    while (px > 12 && UiKit.font_bold().get_string_size(this.tr(msg), HORIZONTAL_ALIGNMENT_LEFT, -1, px).x > 220.0) {
      px -= 1;
    }
    this._pill_label.add_theme_font_size_override('font_size', px);
  }

  /** The starter pack's dhaba cash (Game.starter_amount(): frozen when first
   *  shown; the economy value before core and feel's game.gd). */
  _starter_amount() {
    if (Game.has_method('starter_amount')) {
      return float(Game.call('starter_amount'));
    }
    const o = dget(Game.eco, 'offers', {});
    const st = is_dict(o) ? dget(o, 'starter', {}) : {};
    return is_dict(st) ? float(dget(st, 'amount', 1500.0)) : 1500.0;
  }

  _owned(product_id) {
    if (product_id === 'vip_x2') {
      return Game.vip;
    }
    const iap = UiKit.autoload('Iap');
    return iap != null && iap.has_method('is_owned') && bool(iap.call('is_owned', product_id));
  }

  _refresh_unlock() {
    if (this._owned(this._product)) {
      this.unlock_button.set_caption('ACTIVE');
      this.unlock_button.set_cost('');
      this.unlock_button.set_affordable(false);
      return;
    }
    const iap = UiKit.autoload('Iap');
    let price = '';
    if (iap != null && iap.has_method('price_label')) {
      price = str(iap.call('price_label', this._product));
    }
    if (this._product === Iap.STARTER) {
      // C7.4: BUY · ₹49 (the dhaba cash it gives is the line above).
      this.unlock_button.set_caption(price !== '' ? fmt('%s · %s', this.tr('BUY'), price) : 'BUY');
    } else {
      // A5: the price at button size, one line ("UNLOCK · ₹299").
      this.unlock_button.set_caption(price !== '' ? fmt(this.tr('UNLOCK · %s'), price) : 'UNLOCK');
    }
    this.unlock_button.set_cost('');
    this.unlock_button.set_affordable(true);
  }

  _on_vip_changed(_on) {
    if (this.visible) {
      this._refresh_unlock();
    }
  }

  // ================================================================ actions
  _allowed(id) {
    return !callable_valid(this.gate) || bool(this.gate(id));
  }

  _on_free() {
    if (this._busy || this._paid || !this._allowed('vip_free')) {
      return;
    }
    const d = Refs.director;
    const in_tut = d != null && d.has_method('in_chain') && bool(d.call('in_chain'));
    if (!Ads.is_rewarded_ready('wall_ad')) {
      // Inside the tutorial chain this is a gift (no ad video played in the
      // reference either): never strand the player on a missing ad fill.
      if (in_tut) {
        this._busy = true;
        this.free_button.juice();
        this._on_ad_done(true);
        return;
      }
      this.free_button.deny();
      // Launch integration: say why (loading / offline, consent, no SDK).
      SdkNotice.toast(SdkNotice.ad_unavailable_text());
      return;
    }
    this._busy = true;
    this.free_button.juice();
    this.free_button.set_affordable(false);
    // C7.2: what the ad pays if the app dies under it (paid on the next launch).
    // Not in the tutorial's chain: a relaunch resumes the Director at its
    // "ad_deal" checkpoint and replays this beat, and that replay is the one
    // payment (W1-FIX-money).
    if (!in_tut && Game.has_method('set_ad_pending')) {
      Game.call('set_ad_pending', 'wall_ad', this.reward);
    }
    Ads.show_rewarded('wall_ad', this.cb('_on_ad_done'));
  }

  _on_ad_done(ok) {
    this._busy = false;
    this.free_button.set_affordable(true);
    if (!ok) {
      if (Game.has_method('clear_ad_pending')) {
        Game.call('clear_ad_pending');
      }
      // Closed early / failed to play: a short reason (SdkNotice).
      SdkNotice.toast(SdkNotice.ad_result_text());
      return;
    }
    // Paid: no second FREE until the next open(). UiRoot closes the popup
    // after "vip_free", and a press during its 0.1 s fade must not pay again
    // (the tutorial's no-fill gift path would).
    this._paid = true;
    const amount = this.reward;
    const from = this._bundle.get_global_rect().get_center();
    Game.add_reward(amount, 'wall_ad');
    // Lead decision 6(b): paid first, then the owed record is cleared; its
    // immediate save writes the paid cash and the empty record together.
    if (Game.has_method('clear_ad_pending')) {
      Game.call('clear_ad_pending');
    }
    if (this.hud != null) {
      this.hud.play_reward_burst(from, amount, true);
    }
    this.action.emit('vip_free');
  }

  _on_unlock() {
    if (this._busy || this._owned(this._product) || !this._allowed('vip_unlock')) {
      return;
    }
    const iap = UiKit.autoload('Iap');
    if (iap == null || !iap.has_method('buy')) {
      this.unlock_button.deny();
      return;
    }
    this._busy = true;
    this.unlock_button.juice();
    Funnel.once('iap_first_attempt', 'iap_attempt', { 'id': this._product, 'source': 'wall_ad' });
    iap.call('buy', this._product, this.cb('_on_iap_done'));
  }

  _on_iap_done(ok) {
    this._busy = false;
    // Only VIP switches anything on here; Iap grants every product itself.
    if (ok && this._product === 'vip_x2' && !Game.vip) {
      Game.set_vip(true);
    }
    this._refresh_unlock();
    if (ok) {
      this.action.emit('vip_unlock');
    }
  }

  _on_close() {
    if (this._busy || !this._allowed('panel_close')) {
      return;
    }
    this.close_button.juice();
    this.close_pressed.emit();
  }
}
