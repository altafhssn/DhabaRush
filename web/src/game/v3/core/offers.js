// Port of scripts/v3/core/offers.gd @ 4d42830 (Godot 4.7.2). Keep in step.
//
// W1-MONEY, module "offers" (build plan 2.1 / 2.2; core and feel C7.2 and
// C7.4). Game loads it by path (no class_name) and delegates here:
//  - C7.2, a rewarded ad that pays even when the app dies under it: the
//    FREE / VIP popup and WELCOME BACK call Game.set_ad_pending(placement,
//    amount) right before Ads.show_rewarded and Game.clear_ad_pending() in the
//    ad's done callback. A record still in the save at the next launch is paid
//    once (pay_pending(), called by Game on the first frame the game UI exists)
//    through add_reward(amount, "ad_owed"), with ad_pending_paid(amount) for
//    the toast and the usual burst (UiRoot).
//  - C7.4, offers: has_any() (any purchase ever: purchased_any, Game.vip,
//    Game.remove_ads or the starter pack, so old-save buyers and silent
//    restores count); note_purchase(id) (Iap._grant calls it first for every
//    product); variant() for the wall-ad bubble's popup: "free" in session 1,
//    in the tutorial, after any purchase or once an offer was shown this
//    session; else "starter" (shown once ever), else "vip" (once a session).
//  - The starter pack (Iap "starter_pack", a one-time ₹49 placeholder): a
//    fixed amount of dhaba cash (economy offers.starter.amount, 1500 ref =
//    15,000 on screen), frozen and saved when the offer is first shown;
//    granted once per save and only after the tutorial (grant_starter() marks
//    it pending; Game calls pay_starter_pending() once the tutorial is done
//    and nothing is open), then starter_paid(amount).
// reset() (a wipe_save) keeps the purchase flags. Saved under
// save["sys"]["offers"]: {purchased_any, starter_owned, starter_shown,
// starter_amount, starter_pending, starter_granted, ad_pending {placement,
// amount, t}}. The offer session flag is not saved: it is the Game.sessions
// value the last offer was shown in, so a new launch may show the next one.
import { RefCounted, Time, print, fmt, dget, dempty, ddup, is_dict, str, int, float, bool, maxf } from '../../../gd/index.js';
import { Analytics } from '../../autoload.js';

const STARTER = 'starter_pack';
// Default of economy "offers.starter.amount" (reference units).
const STARTER_AMOUNT = 1500.0;

export class Offers extends RefCounted {
  static STARTER = STARTER;
  static STARTER_AMOUNT = STARTER_AMOUNT;

  game = null;

  // Saved state (public: Iap reads starter_owned through Game.system("offers")).
  purchased_any = false;
  starter_owned = false;
  starter_shown = false;
  starter_pending = false;
  starter_granted = false;
  // {placement, amount, t} while a rewarded ad that would pay is on screen.
  ad_pending = {};

  _starter_amount = 0.0;
  // Game.sessions when an offer (starter / vip) was last shown; -1 = never.
  _shown_session = -1;

  // ================================================================ module interface (plan 2.2)
  setup(g) {
    this.game = g;
  }

  save_dict() {
    if (!this.purchased_any && !this.starter_owned && !this.starter_shown && !this.starter_pending
        && !this.starter_granted && dempty(this.ad_pending)) {
      return {};
    }
    return {
      purchased_any: this.purchased_any,
      starter_owned: this.starter_owned,
      starter_shown: this.starter_shown,
      starter_amount: this._starter_amount,
      starter_pending: this.starter_pending,
      starter_granted: this.starter_granted,
      ad_pending: ddup(this.ad_pending),
    };
  }

  /** d == {} for an old save (every default). */
  load_dict(d) {
    this.purchased_any = bool(dget(d, 'purchased_any', false));
    this.starter_owned = bool(dget(d, 'starter_owned', false));
    this.starter_shown = bool(dget(d, 'starter_shown', false));
    this._starter_amount = maxf(0.0, float(dget(d, 'starter_amount', 0.0)));
    this.starter_pending = bool(dget(d, 'starter_pending', false));
    this.starter_granted = bool(dget(d, 'starter_granted', false));
    const p = dget(d, 'ad_pending', {});
    this.ad_pending = is_dict(p) ? ddup(p) : {};
    this._shown_session = -1;
  }

  /** A fresh game (wipe_save): the purchase flags stay (a store purchase is not
   *  undone by starting over); a pending starter grant and an owed ad go. */
  reset() {
    this.starter_pending = false;
    this.ad_pending = {};
    this._shown_session = -1;
  }

  tick(_delta) {
  }

  on_launch() {
  }

  on_resume(_away_s) {
  }

  /** Promotions keep every purchase (C6.1 / C6.3 keep list). */
  on_promoted(_kind) {
  }

  // ================================================================ C7.2: the owed rewarded-ad pay
  /** A rewarded ad is about to show: what it pays if the app dies under it.
   *  Saved at once (the ad covers the game right after). */
  set_pending(placement, amount) {
    if (amount <= 0.0) {
      this.ad_pending = {};
      return;
    }
    this.ad_pending = { placement: placement, amount: amount, t: int(Time.get_unix_time_from_system()) };
    this._save_now();
  }

  /** The ad's done callback ran (paid or not): nothing is owed. */
  clear_pending() {
    if (dempty(this.ad_pending)) {
      return;
    }
    this.ad_pending = {};
    this._save_now();
  }

  pending() {
    return ddup(this.ad_pending);
  }

  /** Pays a record left by a previous run once (Game: the first frame the game
   *  UI exists). Returns the amount paid (0 when nothing was owed). */
  pay_pending() {
    if (dempty(this.ad_pending) || this.game === null) {
      return 0.0;
    }
    const amount = float(dget(this.ad_pending, 'amount', 0.0));
    const placement = str(dget(this.ad_pending, 'placement', ''));
    this.ad_pending = {};
    if (amount > 0.0) {
      this.game.add_reward(amount, 'ad_owed');
      print(fmt('[offers] owed ad pay +%.2f (%s)', amount, placement));
      Analytics.event('rewarded_owed_paid', { placement: placement });
      this._emit('ad_pending_paid', [amount]);
    }
    this.game.request_save();
    return amount;
  }

  // ================================================================ C7.4: purchases and offers
  /** Iap._grant calls this first for every product (restores and old buyers). */
  note_purchase(product_id) {
    const was = this.purchased_any && (product_id !== STARTER || this.starter_owned);
    this.purchased_any = true;
    if (product_id === STARTER) {
      this.starter_owned = true;
    }
    if (!was && this.game !== null) {
      print(fmt('[offers] purchase noted: %s', product_id));
      this.game.request_save();
    }
  }

  /** Any purchase ever (VIP, Remove Ads, the starter pack, the Sikke pouch). */
  has_any() {
    if (this.purchased_any || this.starter_owned) {
      return true;
    }
    return this.game !== null && (bool(this.game.get('vip')) || bool(this.game.get('remove_ads')));
  }

  /** The starter pack's cash (reference units): frozen when the offer was first
   *  shown, else the economy value. */
  starter_amount() {
    if (this.starter_shown && this._starter_amount > 0.0) {
      return this._starter_amount;
    }
    return this._eco_amount();
  }

  /** Marks the starter grant pending (paid once, after the tutorial). Returns the
   *  amount, or 0 when it was granted before. */
  grant_starter() {
    if (this.starter_granted) {
      return 0.0;
    }
    this.starter_owned = true;
    this.purchased_any = true;
    if (!this.starter_pending) {
      this.starter_pending = true;
      print(fmt('[offers] starter pending +%.2f (paid after the tutorial)', this.starter_amount()));
      if (this.game !== null) {
        this.game.request_save();
      }
    }
    return this.starter_amount();
  }

  /** Pays a pending starter grant once (Game: tutorial done, nothing open).
   *  Returns the amount paid (0 when nothing was due). */
  pay_starter_pending() {
    if (!this.starter_pending || this.starter_granted || this.game === null) {
      return 0.0;
    }
    if (!bool(this.game.call('is_tutorial_done'))) {
      return 0.0;
    }
    const amount = this.starter_amount();
    this.starter_granted = true;
    this.starter_pending = false;
    this.game.add_reward(amount, 'starter');
    print(fmt('[offers] starter paid +%.2f', amount));
    this._emit('starter_paid', [amount]);
    this.game.request_save();
    return amount;
  }

  /** The wall-ad bubble's popup: "free" | "starter" | "vip". */
  variant() {
    if (this.game === null) {
      return 'free';
    }
    const sessions = int(this.game.get('sessions'));
    if (sessions < 2 || !bool(this.game.call('is_tutorial_done')) || this.has_any()) {
      return 'free';
    }
    if (this._shown_session === sessions) {
      return 'free';
    }
    return this.starter_shown ? 'vip' : 'starter';
  }

  /** UiRoot opened the popup in `variant` ("free" changes nothing). */
  mark_shown(v) {
    if (v !== 'starter' && v !== 'vip') {
      return;
    }
    if (this.game !== null) {
      this._shown_session = int(this.game.get('sessions'));
    }
    if (v === 'starter' && !this.starter_shown) {
      this.starter_shown = true;
      this._starter_amount = this._eco_amount();
      print(fmt('[offers] starter shown: amount %.2f frozen', this._starter_amount));
      if (this.game !== null) {
        this.game.request_save();
      }
    }
  }

  // ================================================================ helpers
  _eco_amount() {
    if (this.game === null) {
      return STARTER_AMOUNT;
    }
    const e = this.game.get('eco');
    const o = is_dict(e) ? dget(e, 'offers', {}) : {};
    const s = is_dict(o) ? dget(o, 'starter', {}) : {};
    const a = is_dict(s) ? float(dget(s, 'amount', STARTER_AMOUNT)) : STARTER_AMOUNT;
    return a > 0.0 ? a : STARTER_AMOUNT;
  }

  /** Game's signals (2.4) by name: they exist once W1-CORE's game.gd is in. */
  _emit(sig, args) {
    if (this.game === null || !this.game.has_signal(sig)) {
      return;
    }
    switch (args.size()) {
      case 0:
        this.game.emit_signal(sig);
        break;
      case 1:
        this.game.emit_signal(sig, args[0]);
        break;
      default:
        this.game.emit_signal(sig, args[0], args[1]);
    }
  }

  _save_now() {
    if (this.game === null) {
      return;
    }
    if (this.game.has_method('save_game')) {
      this.game.call('save_game');
    } else {
      this.game.request_save();
    }
  }
}

export default Offers;
