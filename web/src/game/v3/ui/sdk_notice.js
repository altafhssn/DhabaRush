// Port of scripts/v3/ui/sdk_notice.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import { RefCounted, OS, str, bool, print, is_instance_valid } from '../../../gd/index.js';
import { UiKit } from './ui_kit.js';
import { Fmt } from '../core/fmt.js';

// Player-facing messages for the ad and store SDKs (launch integration).
// The facades report reason codes (Ads.rewarded_block_reason(),
// Ads.last_rewarded_outcome(), the Iap.purchase_result signal); this turns
// them into one short line in the current language (the English text is the
// msgid; Hindi in res://i18n/hi.po) and shows it as the HUD toast, which
// sits above every popup.
//
// Callers: VipPopup (WATCH AD), OfflinePopup (COLLECT x2), SettingsPopup
// (RESTORE PURCHASES, PRIVACY OPTIONS, privacy policy link), UiRoot (every
// purchase result: pending, cancelled, failed, a late grant ...).
// The consent form itself is Google's (UMP), in the phone's language.
// Core and feel (W1-MONEY): "No internet" when the last rewarded load failed
// offline (C7.2), and the money that arrives without a popup (UiRoot): an
// owed rewarded ad from the last run (C7.2), the starter pack (C7.4) and a
// WELCOME BACK paid silently because the launch pop-up budget was used
// (C4.4). Amounts in ad and offer contexts are "dhaba cash" (Fmt.money),
// never ₹ (C7.5).

/** Toast top (fraction of the screen height): under the popup cards' buttons
 *  (FREE BONUS, WELCOME BACK) and over the dimmed HUD bottom. */
const TOAST_Y = 0.84;

export class SdkNotice extends RefCounted {
  /** "No rewarded ad right now" (x2 / WATCH AD tapped with nothing loaded). */
  static ad_unavailable_text() {
    let why = 'loading';
    const ads = UiKit.autoload('Ads');
    if (ads != null && ads.has_method('rewarded_block_reason')) {
      why = str(ads.call('rewarded_block_reason'));
    }
    switch (why) {
      case 'busy':
        return UiKit.t('Another ad is still open.');
      case 'consent':
        return UiKit.t('Ads are paused until you answer the privacy question.');
      case 'none':
        return UiKit.t('Ads are not available on this device.');
    }
    if (ads != null && ads.has_method('rewarded_offline') && bool(ads.call('rewarded_offline'))) {
      return SdkNotice.offline_text();
    }
    return UiKit.t('No ad available right now. Try again in a minute.');
  }

  /** C7.2: no rewarded ad because the phone is offline. */
  static offline_text() {
    return UiKit.t('No internet: bonus videos come back when you are online.');
  }

  /** C7.2: the rewarded ad that was on screen when the app closed, paid now. */
  static owed_bonus_text(amount) {
    return UiKit.t('Bonus from your last video: +{money} dhaba cash').replaceAll('{money}', Fmt.money(amount));
  }

  /** C7.4: the starter pack's dhaba cash arrived (after the tutorial). */
  static starter_paid_text(amount) {
    return UiKit.t('Starter Pack: +{money} dhaba cash').replaceAll('{money}', Fmt.money(amount));
  }

  /** C4.4: WELCOME BACK refused by the launch pop-up budget, paid at once. */
  static welcome_back_text(amount) {
    return UiKit.t('Welcome back: +{money} dhaba cash while you were away').replaceAll('{money}', Fmt.money(amount));
  }

  /** Why the rewarded ad that just ended paid nothing ("" when it paid). */
  static ad_result_text() {
    let outcome = '';
    const ads = UiKit.autoload('Ads');
    if (ads != null && ads.has_method('last_rewarded_outcome')) {
      outcome = str(ads.call('last_rewarded_outcome'));
    }
    switch (outcome) {
      case 'skipped':
        return UiKit.t('Watch the ad to the end to get the reward.');
      case 'failed':
        return UiKit.t('The ad could not play. Please try again.');
      case 'unavailable':
      case 'busy':
        return SdkNotice.ad_unavailable_text();
    }
    return '';
  }

  /** Message for an Iap.purchase_result ("" for a plain successful purchase:
   *  the UI shows that itself, e.g. VIP turns ACTIVE). */
  static purchase_text(result) {
    switch (result) {
      case 'pending':
        return UiKit.t('Payment pending. You will get it as soon as the payment goes through.');
      case 'granted':
        return UiKit.t('Payment received. Thank you!');
      case 'restored':
        return UiKit.t('Purchases restored.');
      case 'cancelled':
        return UiKit.t('Purchase cancelled.');
      case 'failed':
        return UiKit.t('Purchase failed. Please try again.');
      case 'unavailable':
        return UiKit.t('The store is not available right now. Please try again later.');
      case 'busy':
        return UiKit.t('Please wait, a purchase is still in progress.');
    }
    return '';
  }

  /** Settings › RESTORE PURCHASES: did the store answer, and is anything owned
   *  now? */
  static restore_text(store_answered, owns_something) {
    if (!store_answered) {
      return UiKit.t('Could not reach the store. Please try again later.');
    }
    if (owns_something) {
      return UiKit.t('Purchases restored.');
    }
    return UiKit.t('Nothing to restore.');
  }

  /** Settings › PRIVACY OPTIONS could not open the form. */
  static privacy_failed_text() {
    return UiKit.t('Privacy options could not open. Please try again later.');
  }

  /** Settings › privacy policy link could not be opened. */
  static link_failed_text() {
    return UiKit.t('Could not open the privacy policy.');
  }

  static TOAST_Y = TOAST_Y;

  /** Shows `text` as the HUD toast (above popups). Empty text: nothing. */
  static toast(text) {
    if (text === '') {
      return;
    }
    const refs = UiKit.autoload('Refs');
    const hud = refs != null ? refs.get('hud') : null;
    if (hud != null && is_instance_valid(hud) && hud.has_method('toast')) {
      hud.call('toast', text, TOAST_Y);
    } else if (OS.is_debug_build()) {
      print('[toast] (no HUD) ' + text);
    }
  }
}
