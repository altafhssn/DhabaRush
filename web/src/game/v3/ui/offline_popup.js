// Port of scripts/v3/ui/offline_popup.gd @ 393558f+ (17 Dec 2026, Stage 2, Godot 4.7.2). Keep in step.
// Year one, Stage 2 (17 Dec): while the year runs, Rani's shift report
// (Game.shift_report) replaces the top line, and a pay cut at the limit with
// no CHOWKIDAR level on sale says "The galla was full after {h}."
import {
  Control, Panel, HBoxContainer, BoxContainer, Vector2, Color, HORIZONTAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_TOP,
  VERTICAL_ALIGNMENT_CENTER, str, int, float, bool, fmt, idiv, maxi, maxf, absf, dget, is_dict, unbind,
} from '../../../gd/index.js';
import { Game, Ads, Analytics } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiButton } from './ui_button.js';
import { SdkNotice } from './sdk_notice.js';
import { Fmt } from '../core/fmt.js';
import { Daftar } from './daftar.js';

// "Welcome back" offline earnings popup (reuses the v0.2 idea, new skin):
// amount earned while away (Game.pending_offline: from 10 min away, 1/4 of
// the takings rate, 2 h cap), COLLECT or COLLECT x2 (rewarded ad).
// Game.claim_offline credits it; the HUD counts it up with the J12 reward
// burst.
// UX fix A5: "WELCOME BACK!" and a line that says how offline pay works.
// Round 2 step 1 (owner decision 2, economy-proposal §5.4): COLLECT is
// always the main button (saffron, on top); the ad's "COLLECT x2" is a
// smaller teal button under it, shown only after a long absence
// (Game.offline_ad_allowed(): offline.ad_min_away_s, 30 min, read when the
// popup opens); without it the card is shorter. Line: "Your staff kept the
// dhaba open while you were away (up to 2 h)." (Game shows no popup under
// 10 minutes away.)
// Core and feel C7.2 (W1-MONEY): COLLECT x2 shows only while its rewarded ad
// is ready (Ads.is_rewarded_ready("offline_double")), re-checked on
// Ads.rewarded_ready_changed and every POLL_S while open (the signal does not
// fire when an ad expires or unloads); the card grows / shrinks with it.
// Lead decision 6(a) (W1-FIX-money): before the ad shows, the pay moves out of
// Game.pending_offline / offline_seconds (both zeroed) into the owed record
// Game.set_ad_pending("offline_double", the full doubled amount), saved at
// once; a crash under the ad pays it once on the next launch and no WELCOME
// BACK comes back for it. The ad's done callback pays first and clears the
// record after (6(b)); a failed ad puts the pay back and the card stays open.
// The card keeps its top edge where the full card's is (centred on DESIGN), so
// COLLECT never moves when the x2 button appears; ad_offer_shown
// {offline_double} is sent the first time x2 shows in each showing.
// Core and feel C6.2 (W2-ROOT): set_special(dish) before open() adds the
// AAJ KA SPECIAL band under the title (BAND_H 70 px: "AAJ KA SPECIAL" and
// "{dish} sells at double price today!"); everything under it moves down
// 70 px and the card grows by 70 px. The band is chosen when the card opens
// and stays for the whole showing (UiRoot never adds it to an open card), so
// COLLECT still never moves while it is up.

// 8 Dec (CHOWKIDAR): the line with the away limit. MSG at the economy's own
// limit (2 h, its Hindi exists), MSG_H with the hours once it is raised.
const MSG = 'Your staff kept the dhaba open while you were away (up to 2 h).';
const MSG_H = 'Your staff kept the dhaba open while you were away (up to {h}).';
// Shown in place of "You were away for ..." when the limit cut the pay and
// the CHOWKIDAR can still raise it.
const MSG_LIMIT = 'Limit reached: {h}. The CHOWKIDAR in BUILD raises it.';
// Year one, Stage 2: the galla filled up (the year runs, no CHOWKIDAR level
// on sale now).
const MSG_FULL = 'The galla was full after {h}. Come back sooner for more!';
const DESIGN = new Vector2(600, 560);
/** Card height without the x2 button. */
const SHORT_H = 462.0;
/** C7.2: how often (s) the x2 button re-checks its ad while the card is open. */
const POLL_S = 0.5;
/** C6.2: height the AAJ KA SPECIAL band adds under the title. */
const BAND_H = 70.0;

export class OfflinePopup extends Control {
  static MSG = MSG;
  static MSG_H = MSG_H;
  static MSG_LIMIT = MSG_LIMIT;
  static MSG_FULL = MSG_FULL;
  static DESIGN = DESIGN;
  static SHORT_H = SHORT_H;
  static POLL_S = POLL_S;
  static BAND_H = BAND_H;

  hud = null;
  amount = 0.0;
  seconds = 0.0;
  double_button = null;
  collect_button = null;

  _body = null;
  _card = null;
  _amount = null;
  _away = null;
  _msg = null;
  _busy = false;
  _poll_t = 0.0;
  /** Open (between open() and close()); the fade-out does not count. */
  _showing = false;
  /** ad_offer_shown {offline_double} sent in this showing. */
  _offer_sent = false;
  /** 6(a): the x2 ad on screen owes _x2_full; _x2_base / _x2_secs are the pay
   *  taken out of Game (put back if the ad fails), _x2_mult the multiplier. */
  _x2_owed = false;
  _x2_base = 0.0;
  _x2_secs = 0.0;
  _x2_mult = 2.0;
  _x2_full = 0.0;
  /** C6.2: the special's band ("" = no band) and the content under the title. */
  special_text = '';
  _band = null;
  _band_line = null;
  _lower = null;

  constructor() {
    super();
    this.add_signals('closed');
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.visible = false;
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    this._layout();
    const ads = UiKit.autoload('Ads');
    if (ads != null && ads.has_signal('rewarded_ready_changed')) {
      ads.connect('rewarded_ready_changed', unbind(this.cb('_on_ad_ready_changed'), 1));
    }
    this.set_process(false);
  }

  /** C6.2: the AAJ KA SPECIAL band for the next open() ("" = none). `dish` is
   *  the dish name as shown (UiRoot passes it translated / title case). Ignored
   *  while the card is showing (the band never appears under a finger). */
  set_special(dish) {
    if (this._showing) {
      return;
    }
    this.special_text = dish;
    this._apply_band();
  }

  has_band() {
    return this.special_text !== '';
  }

  _band_dy() {
    return this.special_text !== '' ? BAND_H : 0.0;
  }

  _apply_band() {
    if (this._band == null) {
      return;
    }
    this._band.visible = this.special_text !== '';
    if (this.special_text !== '') {
      this._band_line.text = this.tr('{dish} sells at double price today!').replaceAll('{dish}', this.special_text);
    }
    this._lower.position = new Vector2(0.0, this._band_dy());
  }

  open(p_amount, p_seconds) {
    this.amount = p_amount;
    this.seconds = p_seconds;
    this._amount.text = Fmt.money(this.amount);
    this._away.text = fmt(this.tr('You were away for %s.'), this._duration(this.seconds));
    this._apply_limit();
    // Year one, Stage 2: Rani's shift report replaces the general line.
    const rep = str(UiKit.gcall('shift_report', [this.amount], ''));
    if (rep !== '') {
      this._msg.text = rep;
    }
    this._busy = false;
    this.double_button.set_affordable(true);
    this.collect_button.set_affordable(true);
    this._apply_band();
    this._sync_double(true);
    UiKit.kill_fade(this);
    this.visible = true;
    this.modulate = this.modulate.with_a(1.0);
    this._poll_t = 0.0;
    this.set_process(true);
    if (!this._showing) {
      this._showing = true;
      // After UiRoot's offline_return for this open (same frame).
      this.call_deferred('_note_offer');
    }
  }

  /** 8 Dec: the limit in the top line; when the pay was cut at the limit and a
   *  CHOWKIDAR level is still on sale, the away line says so. */
  _apply_limit() {
    const cap_s = float(UiKit.gcall('offline_cap_s', [], 7200.0));
    const h = Daftar.hours_text(cap_s / 3600.0);
    this._msg.text = absf(cap_s - 7200.0) < 1.0 ? MSG : this.tr(MSG_H).replaceAll('{h}', h);
    const wv = UiKit.gcall('watch_state', [], {});
    const ws = is_dict(wv) ? wv : {};
    if (this.seconds >= cap_s - 1.0 && bool(dget(ws, 'unlocked', false)) && !bool(dget(ws, 'maxed', true))) {
      this._away.text = this.tr(MSG_LIMIT).replaceAll('{h}', h);
    } else if (this.seconds >= cap_s - 1.0 && UiKit.gbool('staff_on', [], false)) {
      // Stage 2: the galla full signal (nothing in BUILD raises it now).
      this._away.text = this.tr(MSG_FULL).replaceAll('{h}', h);
    }
  }

  close() {
    this.set_process(false);
    this._showing = false;
    this._offer_sent = false;
    // The band belongs to that showing (UiRoot sets it again on the next open).
    this.special_text = '';
    if (this.visible) {
      UiKit.fade(this, 0.0, 0.1);
    }
  }

  /** C7.2: COLLECT x2 only after a long absence (Game.offline_ad_allowed()) and
   *  while its ad is ready; the card's height follows. */
  x2_offered() {
    return Game.offline_ad_allowed() && Ads.is_rewarded_ready('offline_double');
  }

  _sync_double(force = false) {
    const x2 = this.x2_offered();
    const h = (x2 ? DESIGN.y : SHORT_H) + this._band_dy();
    if (!force && x2 === this.double_button.visible && this._card.size.y === h) {
      return;
    }
    this.double_button.visible = x2;
    this._card.size = new Vector2(DESIGN.x, h);
    this._body.size = this._card.size;
    this._layout();
    this._note_offer();
  }

  /** The x2 offer is on screen in this showing: ad_offer_shown once (on a cold
   *  launch the ad usually gets ready a few seconds after the card opens). */
  _note_offer() {
    if (this._offer_sent || !this._showing || !this.double_button.visible) {
      return;
    }
    this._offer_sent = true;
    Analytics.event('ad_offer_shown', { 'placement': 'offline_double', 'variant': 'x2' });
  }

  _process(delta) {
    if (!this.visible || this._busy) {
      return;
    }
    this._poll_t += delta;
    if (this._poll_t >= POLL_S) {
      this._poll_t = 0.0;
      this._sync_double();
    }
  }

  _on_ad_ready_changed() {
    if (this.visible && !this._busy) {
      this._sync_double();
    }
  }

  is_busy() {
    return this._busy;
  }

  /** Android back / dim tap: collect without the ad. */
  collect_plain() {
    if (!this._busy) {
      this._claim(false);
    }
  }

  _build() {
    this._body = new Control();
    this._body.mouse_filter = Control.MOUSE_FILTER_STOP;
    this._body.size = DESIGN;
    this.add_child(this._body);
    const card = UiKit.panel(UiKit.PAPER, 26.0, 4, UiKit.MAROON);
    this._body.add_child(card);
    UiKit.place(card, Vector2.ZERO, DESIGN);
    this._card = card;
    const head = new Panel();
    head.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    const hsb = UiKit.box(UiKit.MAROON, 0.0);
    hsb.corner_radius_top_left = 26;
    hsb.corner_radius_top_right = 26;
    hsb.border_width_bottom = 5;
    hsb.border_color = UiKit.MARIGOLD;
    head.add_theme_stylebox_override('panel', hsb);
    this._body.add_child(head);
    UiKit.place(head, Vector2.ZERO, new Vector2(DESIGN.x, 92));
    UiKit.label_in(head, 'WELCOME BACK!', new Vector2(0, 12), new Vector2(DESIGN.x, 64), 32, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK);
    // C6.2: the AAJ KA SPECIAL band (hidden unless set_special()).
    this._band = UiKit.panel(UiKit.MARIGOLD, 14.0, 3, UiKit.MAROON);
    this._band.name = 'SpecialBand';
    this._body.add_child(this._band);
    UiKit.place(this._band, new Vector2(24, 100), new Vector2(DESIGN.x - 48.0, BAND_H - 8.0));
    UiKit.label_in(this._band, 'AAJ KA SPECIAL', new Vector2(0, 2), new Vector2(DESIGN.x - 48.0, 24), 17, UiKit.MAROON_DARK);
    this._band_line = UiKit.label_in(this._band, '', new Vector2(10, 24), new Vector2(DESIGN.x - 68.0, 34), 20, UiKit.INK,
      HORIZONTAL_ALIGNMENT_CENTER, 0, UiKit.INK, 'body');
    this._band_line.clip_text = true;
    this._band.visible = false;
    // Everything under the title moves down by the band's height.
    this._lower = new Control();
    this._lower.name = 'Lower';
    this._lower.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._body.add_child(this._lower);
    UiKit.place(this._lower, Vector2.ZERO, DESIGN);
    const kettle = new UiIcon('kettle', new Vector2(86, 86), Color.WHITE, UiKit.TEAL_LIGHT);
    kettle.pad = 0.2;
    kettle.position = new Vector2(30, 112);
    this._lower.add_child(kettle);
    const msg = UiKit.para(this._lower, MSG, new Vector2(134, 112), 430.0, 21, UiKit.INK_SOFT, 3);
    msg.vertical_alignment = VERTICAL_ALIGNMENT_TOP;
    this._msg = msg;
    this._away = UiKit.label_in(this._lower, '', new Vector2(0, 204), new Vector2(DESIGN.x, 34), 19, UiKit.INK_SOFT,
      HORIZONTAL_ALIGNMENT_CENTER, 0, UiKit.INK, 'body');
    const row = new HBoxContainer();
    row.alignment = BoxContainer.ALIGNMENT_CENTER;
    row.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    row.add_theme_constant_override('separation', 12);
    this._lower.add_child(row);
    UiKit.place(row, new Vector2(0, 236), new Vector2(DESIGN.x, 92));
    const ni = new UiIcon('note', new Vector2(62, 41));
    ni.size_flags_vertical = Control.SIZE_SHRINK_CENTER;
    row.add_child(ni);
    this._amount = UiKit.label('0', 58, UiKit.GAIN, 0);
    this._amount.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    row.add_child(this._amount);
    // Round 2: COLLECT is the main button; the ad's x2 is the second one.
    this.collect_button = new UiButton('COLLECT', UiKit.SAFFRON, new Vector2(440, 90));
    this.collect_button.set_font_sizes(30);
    this.collect_button.big_ring = true;
    this.collect_button.position = new Vector2((DESIGN.x - 440.0) * 0.5, 346);
    this.collect_button.tapped.connect(this.cb('_on_collect'));
    this._lower.add_child(this.collect_button);
    this.double_button = new UiButton('COLLECT x2', UiKit.TEAL, new Vector2(400, 76));
    this.double_button.set_font_sizes(26);
    this.double_button.set_glyph_inline('play', new Vector2(34, 34), Color.WHITE, UiKit.TEAL_DARK);
    this.double_button.big_ring = true;
    this.double_button.position = new Vector2((DESIGN.x - 400.0) * 0.5, 456);
    this.double_button.tapped.connect(this.cb('_on_double'));
    this._lower.add_child(this.double_button);
  }

  _layout() {
    const vp = this.get_viewport().get_visible_rect().size;
    // C6.2: the band makes the full card BAND_H taller (fixed for the showing).
    const full = DESIGN.add(new Vector2(0.0, this._band_dy()));
    const s = UiKit.fit_scale(this.get_viewport(), full, new Vector2(40, 80));
    this._body.scale = new Vector2(s, s);
    // Centred on the full card whatever its height: the short card grows
    // downward when x2 appears, so COLLECT keeps its place under the finger.
    this._body.position = vp.sub(full.mul(s)).mul(0.5).round();
  }

  _duration(secs) {
    const t = int(secs);
    const h = idiv(t, 3600);
    const m = idiv(t % 3600, 60);
    if (h > 0) {
      return fmt(this.tr('%dh %02dm'), h, m);
    }
    return fmt(this.tr('%d min'), maxi(m, 1));
  }

  _on_double() {
    if (this._busy || !this.double_button.visible) {
      return;
    }
    if (!Ads.is_rewarded_ready('offline_double')) {
      this.double_button.deny();
      // Launch integration: say why (loading / offline, consent, no SDK).
      SdkNotice.toast(SdkNotice.ad_unavailable_text());
      return;
    }
    this._busy = true;
    this.double_button.juice();
    this.double_button.set_affordable(false);
    this.collect_button.set_affordable(false);
    // C7.2 / lead decision 6(a): the full doubled pay is owed while the ad is
    // on screen and the pending pay is zeroed first, so the one save
    // set_ad_pending makes holds pending 0 and the owed x2: a kill under the ad
    // pays once on the next launch and never brings WELCOME BACK back.
    this._x2_owed = false;
    if (Game.has_method('set_ad_pending')) {
      const od = dget(Game.eco, 'offline', {});
      this._x2_mult = is_dict(od) ? float(dget(od, 'ad_mult', 2.0)) : 2.0;
      this._x2_base = Game.pending_offline;
      this._x2_secs = Game.offline_seconds;
      this._x2_full = this._x2_base * this._x2_mult;
      this._x2_owed = true;
      Game.pending_offline = 0.0;
      Game.offline_seconds = 0.0;
      Game.call('set_ad_pending', 'offline_double', this._x2_full);
    }
    Ads.show_rewarded('offline_double', this.cb('_on_ad_done'));
  }

  _on_ad_done(ok) {
    this._busy = false;
    this.double_button.set_affordable(true);
    this.collect_button.set_affordable(true);
    if (this._x2_owed) {
      this._x2_owed = false;
      if (ok) {
        this._pay_x2();
        return;
      }
      // The ad failed: the pay goes back to WELCOME BACK (anything granted
      // meanwhile is kept), then the record is cleared (it saves).
      Game.pending_offline += this._x2_base;
      Game.offline_seconds = maxf(Game.offline_seconds, this._x2_secs);
      if (Game.has_method('clear_ad_pending')) {
        Game.call('clear_ad_pending');
      }
      SdkNotice.toast(SdkNotice.ad_result_text());
      return;
    }
    // Without an owed record (no offers module): the 0.3.7 claim.
    // A failed ad leaves the popup open so the player can still collect.
    if (ok && this.visible) {
      this._claim(true);
    } else if (!ok) {
      SdkNotice.toast(SdkNotice.ad_result_text());
    }
  }

  /** 6(a) / 6(b): the x2 ad paid: the owed amount is credited first, then the
   *  record is cleared (its immediate save writes the paid cash and the empty
   *  record together). Paid even if the card was closed meanwhile. */
  _pay_x2() {
    const shown = this.visible && this._showing;
    const from = this._amount.get_global_rect().get_center();
    const got = this._x2_full;
    Game.add_reward(got, 'offline');
    Analytics.event('offline_claim', { 'amount': got, 'hours': this._x2_secs / 3600.0, 'mult': this._x2_mult });
    if (Game.has_method('clear_ad_pending')) {
      Game.call('clear_ad_pending');
    } else {
      Game.save_game();
    }
    this._x2_full = 0.0;
    this._x2_base = 0.0;
    if (got > 0.0 && this.hud != null) {
      this.hud.play_reward_burst(shown ? from : this.hud.burst_center(), got);
    }
    this.closed.emit();
  }

  _on_collect() {
    if (this._busy) {
      return;
    }
    this.collect_button.juice();
    this._claim(false);
  }

  _claim(doubled) {
    const from = this._amount.get_global_rect().get_center();
    const got = Game.claim_offline(doubled);
    if (got > 0.0 && this.hud != null) {
      this.hud.play_reward_burst(from, got);
    }
    this.closed.emit();
  }
}
