// Port of scripts/v3/monetization/ad_backend_base.gd @ 4d42830 (Godot 4.7.2). Keep in step.
//
// Base class for the Ads facade's backends (fake ads, AdMob). A backend only
// talks to one SDK; the facade (scripts/autoload/ads.gd) owns preload
// retries, timeouts, frequency caps and the game callbacks. This base is also
// the "no ads" backend: nothing ever loads.
//
// Contract: after load_ad() exactly one load_finished(kind, ...) follows
// (the facade times out a silent SDK). After show_ad() the backend emits
// show_event(kind, ...) with "showed", "impression", "clicked", "reward"
// (rewarded only) and finally exactly one of "closed" or "failed".
import { Node, call_deferred, callable_valid } from '../../../gd/index.js';

const KIND_REWARDED = 'rewarded';
const KIND_INTERSTITIAL = 'interstitial';

export class AdBackendBase extends Node {
  static KIND_REWARDED = KIND_REWARDED;
  static KIND_INTERSTITIAL = KIND_INTERSTITIAL;

  cfg = {};

  constructor() {
    super();
    // Consent gathered and the SDK initialised: ads may be requested now.
    //   ready_changed(ready: bool)
    // UMP consent result (true = ads may be requested under the user's choice).
    //   consent_changed(can_request_ads: bool)
    //   load_finished(kind: String, ok: bool, info: Dictionary)
    //   show_event(kind: String, event: String, info: Dictionary)
    this.add_signals('ready_changed', 'consent_changed', 'load_finished', 'show_event');
  }

  backend_name() {
    return 'none';
  }

  start(config) {
    this.cfg = config;
  }

  is_ready() {
    return false;
  }

  can_request_ads() {
    return false;
  }

  is_loaded(_kind) {
    return false;
  }

  load_ad(kind, _unit_id) {
    call_deferred((...a) => this.load_finished.emit(...a), kind, false, { reason: 'unavailable', message: 'no ad backend' });
  }

  show_ad(kind, _placement) {
    call_deferred((...a) => this.show_event.emit(...a), kind, 'failed', { reason: 'unavailable', message: 'no ad backend' });
  }

  /** Drops a loaded ad (expired, or interstitials after Remove Ads). */
  discard(_kind) {
  }

  /** True while ads are paused because the user has not answered the consent
   *  form yet (the UI says so instead of "no ad right now"). */
  consent_missing() {
    return false;
  }

  privacy_options_required() {
    return false;
  }

  /** Where Google's consent flow is right now, so the game's own analytics
   *  card never opens on top of Google's form (Analytics, F1): "" (idle),
   *  "update" (asking Google whether a form applies), "form_load",
   *  "form_shown" (Google's consent form is up) or "privacy_form" (the PRIVACY
   *  OPTIONS form is up). */
  consent_flow_stage() {
    return '';
  }

  /** cb(ok: bool) runs once the privacy options form closes. */
  show_privacy_options(cb) {
    if (callable_valid(cb)) {
      call_deferred(cb, false);
    }
  }

  open_ad_inspector() {
  }

  on_app_resumed() {
  }

  status() {
    return { backend: this.backend_name(), ready: this.is_ready(), can_request_ads: this.can_request_ads() };
  }
}

export default AdBackendBase;
