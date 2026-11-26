// Port of scripts/autoload/ads.gd @ 4d42830 (Godot 4.7.2). Keep in step.
//
// Ad facade (autoload "Ads"). The game only uses this API:
//   is_rewarded_ready(placement) -> bool
//   show_rewarded(placement, on_done)   on_done(rewarded: bool) runs exactly
//                                       once, true only after the SDK's
//                                       reward event
//   maybe_show_interstitial(trigger) -> bool
//   signal rewarded_finished(placement, rewarded)
// plus, for Settings: privacy_options_required(), show_privacy_options(cb),
// privacy_policy_url(); and, for the UI's messages (scripts/v3/ui/
// sdk_notice.gd): rewarded_block_reason() (why no rewarded ad is ready),
// rewarded_offline() (the last rewarded load failed for want of a network)
// and last_rewarded_outcome() (why the last one paid nothing).
//
// Core and feel C7.1 (soft launch): interstitials are off
// (config [ads] interstitials_enabled=false, and false is also the code
// default, so a broken config never turns them on). The guardrails ship for
// a later decision: never within interstitial_after_purchase_s (60 s) of a
// purchase (Game.cash_spent, Iap.purchase_finished ok), never within
// interstitial_after_reward_s (60 s) of a reward (Game.reward_added), never
// within interstitial_after_return_s (60 s) of a launch or a return, never on
// the return screen (NEVER_TRIGGERS, hard-coded: config cannot switch it
// on), at most one every interstitial_min_interval_s (180 s), never before
// session 4, never for Remove Ads. The "upgrade" call site stays wired in
// UiRoot but the config's trigger list is empty.
// C7.2: debug builds started with --ads=nofill get a fake backend that
// never fills (prints "[ads] stub fill: none"), to test the no-ad paths.
//
// Backends (scripts/v3/monetization/): AdMob + UMP consent on a phone that
// has the plugin (ad_backend_admob.gd); fake ads on desktop / editor runs and
// in debug builds without the plugin (ad_backend_stub.gd, the v0.3 stub
// behaviour); "none" otherwise (rewarded never ready, nothing shown). Ids and
// caps come from res://config/monetization.cfg [ads]. This facade owns
// preloading with exponential backoff, timeouts on every SDK call, the
// interstitial caps and Remove Ads. Nothing here may crash or hang the game
// when an SDK is missing, offline or never answers.
//
// web: MonetizationConfig.platform() is "desktop", so _make_backend() picks the
// stub backend (fake ads, as on a desktop run); ad_backend_admob.gd is not ported.
import {
  Node, OS, Engine, ResourceLoader, AudioServer, print, push_warning, push_error, fmt, dget, dhas, ddup, dmerge, dempty,
  call_deferred, callable_valid, str, int, float, bool, pow, minf, clampf, randf_range, Time,
  NOTIFICATION_APPLICATION_RESUMED,
} from '../../gd/index.js';
import { Analytics } from '../autoload.js';
import { MonetizationConfig } from '../v3/monetization/monetization_config.js';
import { AdBackendBase } from '../v3/monetization/ad_backend_base.js';
import { AdBackendStub } from '../v3/monetization/ad_backend_stub.js';

// v0.3 stub video length (the fake backend's default).
const FAKE_AD_SECONDS = 1.0;

const Config = MonetizationConfig;
const BaseBackend = AdBackendBase;
const StubBackend = AdBackendStub;
const ADMOB_BACKEND_PATH = 'res://scripts/v3/monetization/ad_backend_admob.gd';
const ADMOB_API_PATH = 'res://addons/admob/gdscript/src/api/MobileAds.gd';
const ADMOB_SINGLETON = 'PoingGodotAdMob';
const REWARDED = 'rewarded';
const INTERSTITIAL = 'interstitial';
const KINDS = [REWARDED, INTERSTITIAL];
// Google's published sample units (used by debug builds when
// force_test_units_in_debug is on).
const TEST_UNITS = {
  android: {
    [REWARDED]: 'ca-app-pub-3940256099942544/5224354917',
    [INTERSTITIAL]: 'ca-app-pub-3940256099942544/1033173712',
  },
  ios: {
    [REWARDED]: 'ca-app-pub-3940256099942544/1712485313',
    [INTERSTITIAL]: 'ca-app-pub-3940256099942544/4411468910',
  },
};
// Grace period after a rewarded "closed" for a late reward event.
const REWARD_GRACE_S = 0.5;
// C7.1: call sites that may never show an interstitial, whatever the config
// says ("welcome_back" = the WELCOME BACK popup closed: the return screen).
const NEVER_TRIGGERS = ['welcome_back'];
// C7.1 defaults when a config key is missing.
const AFTER_PURCHASE_S = 60.0;
const AFTER_REWARD_S = 60.0;
const AFTER_RETURN_S = 60.0;
const MIN_INTERVAL_S = 180.0;

export class AdsAutoload extends Node {
  static FAKE_AD_SECONDS = FAKE_AD_SECONDS;
  static Config = Config;
  static BaseBackend = BaseBackend;
  static StubBackend = StubBackend;
  static ADMOB_BACKEND_PATH = ADMOB_BACKEND_PATH;
  static ADMOB_API_PATH = ADMOB_API_PATH;
  static ADMOB_SINGLETON = ADMOB_SINGLETON;
  static REWARDED = REWARDED;
  static INTERSTITIAL = INTERSTITIAL;
  static KINDS = KINDS;
  static TEST_UNITS = TEST_UNITS;
  static REWARD_GRACE_S = REWARD_GRACE_S;
  static NEVER_TRIGGERS = NEVER_TRIGGERS;
  static AFTER_PURCHASE_S = AFTER_PURCHASE_S;
  static AFTER_REWARD_S = AFTER_REWARD_S;
  static AFTER_RETURN_S = AFTER_RETURN_S;
  static MIN_INTERVAL_S = MIN_INTERVAL_S;

  _busy = false;
  _last_interstitial = -9999.0;
  _last_rewarded_end = -9999.0;
  _last_outcome = '';
  // C7.1 guardrail stamps (_now() seconds): the last purchase, reward and
  // launch / return.
  _last_purchase = -9999.0;
  _last_reward = -9999.0;
  _last_return = -9999.0;
  // C7.2: kind -> reason of the last failed load ("" after a fill).
  _load_fail = {};

  _cfg = {};
  _backend = null;
  _units = {};       // kind -> ad unit id
  _slots = {};       // kind -> {state, attempt, retry_at, load_started, loaded_at}
  _last_now = 0.0;

  // The full-screen ad being shown (one at a time).
  _show_kind = '';
  _show_placement = '';
  _show_cb = null;
  _show_opened = false;
  _show_earned = false;
  _show_fg = 0.0;          // foreground seconds since show / since opened
  _show_grace = -1.0;
  _show_fail = {};
  _audio_was_muted = false;
  _audio_muted_by_us = false;

  constructor() {
    super();
    //   rewarded_finished(placement: String, rewarded: bool)
    // UMP consent changed (Settings can refresh its Privacy options button).
    //   consent_updated(can_request_ads: bool)
    //   rewarded_ready_changed(ready: bool)
    //   interstitial_finished(trigger: String, shown: bool)
    this.add_signals('rewarded_finished', 'consent_updated', 'rewarded_ready_changed', 'interstitial_finished');
  }

  _ready() {
    this.process_mode = Node.PROCESS_MODE_ALWAYS;
    this._last_now = this._now();
    this._last_return = this._last_now;
    for (const kind of KINDS) {
      this._slots[kind] = this._new_slot();
    }
    this._cfg = Config.section('ads');
    this._units = this._resolve_units();
    this._install_backend(this._make_backend());
    call_deferred(this.cb('_late_setup'));
  }

  _late_setup() {
    const game = this._game();
    if (game !== null && game.has_signal('remove_ads_changed')) {
      game.connect('remove_ads_changed', this.cb('_on_remove_ads_changed'));
    }
    // C7.1 guardrail stamps (Game's cash_spent comes with core and feel's
    // game.gd: connected by name).
    if (game !== null && game.has_signal('cash_spent') && !game.is_connected('cash_spent', this.cb('_on_cash_spent'))) {
      game.connect('cash_spent', this.cb('_on_cash_spent'));
    }
    if (game !== null && game.has_signal('reward_added') && !game.is_connected('reward_added', this.cb('_on_reward_added'))) {
      game.connect('reward_added', this.cb('_on_reward_added'));
    }
    const iap = this.get_node_or_null('/root/Iap');
    if (iap !== null && iap.has_signal('purchase_finished') && !iap.is_connected('purchase_finished', this.cb('_on_purchase_finished'))) {
      iap.connect('purchase_finished', this.cb('_on_purchase_finished'));
    }
  }

  _new_slot() {
    return { state: 'idle', attempt: 0, retry_at: 0.0, load_started: 0.0, loaded_at: 0.0 };
  }

  // ================================================================ public API
  is_rewarded_ready(_placement) {
    if (this._busy || this._backend === null) {
      return false;
    }
    return this._slots[REWARDED]['state'] === 'ready' && this._backend.is_loaded(REWARDED);
  }

  /** Shows a rewarded ad; `on_done(true)` only after the SDK's reward event.
   *  Always calls `on_done` exactly once (false right away when no ad is ready
   *  or another ad is open). */
  show_rewarded(placement, on_done) {
    if (!this.is_rewarded_ready(placement)) {
      const why = this._busy ? 'busy' : 'not_ready';
      this._last_outcome = this._busy ? 'busy' : 'unavailable';
      Analytics.event('rewarded_unavailable', { placement: placement, why: why });
      if (why === 'not_ready') {
        Analytics.ad_event('failed_show', 'rewarded_video', placement, 'no_fill');
      }
      call_deferred(this.cb('_report_rewarded'), placement, false, on_done);
      return;
    }
    this._begin_show(REWARDED, placement, on_done);
    Analytics.event('rewarded_started', { placement: placement });
    this._backend.show_ad(REWARDED, placement);
  }

  /** Interstitial rules (config/monetization.cfg [ads]; C7.1): off unless
   *  interstitials_enabled, never for NEVER_TRIGGERS, only for the triggers
   *  listed in interstitial_triggers, never for Remove Ads buyers, never during
   *  another ad, none before session 4, >= 180 s apart, never within 60 s of a
   *  rewarded video, a purchase, a reward or a launch / return.
   *  Returns true when an ad is being shown.
   *  Game call site (UiRoot): "upgrade" (a sheet / panel closed back to the
   *  game after a purchase in it, GDD §6); the config list is empty for the
   *  soft launch, and a purchase blocks it for 60 s anyway. */
  maybe_show_interstitial(trigger) {
    const why = this.interstitial_block_reason(trigger);
    if (why !== '') {
      if (OS.is_debug_build()) {
        print(fmt("[ads] interstitial '%s' skipped: %s", trigger, why));
      }
      return false;
    }
    this._last_interstitial = this._now();
    this._begin_show(INTERSTITIAL, trigger, null);
    this._backend.show_ad(INTERSTITIAL, trigger);
    return true;
  }

  /** "" when an interstitial could show now (for `trigger`, when given), else
   *  why not.
   *  Reasons, in order: "disabled", "return_screen", "trigger_off",
   *  "remove_ads", "busy", "session", "interval", "after_rewarded",
   *  "after_purchase", "after_reward", "after_return", "not_loaded". */
  interstitial_block_reason(trigger = '') {
    if (this._backend === null || !bool(dget(this._cfg, 'interstitials_enabled', false))) {
      return 'disabled';
    }
    if (trigger !== '' && NEVER_TRIGGERS.has(trigger)) {
      return 'return_screen';
    }
    if (trigger !== '' && !this.interstitial_trigger_on(trigger)) {
      return 'trigger_off';
    }
    if (this._game_remove_ads()) {
      return 'remove_ads';
    }
    if (this._busy) {
      return 'busy';
    }
    if (this._game_sessions() < int(dget(this._cfg, 'interstitial_min_session', 4))) {
      return 'session';
    }
    const now = this._now();
    if (now - this._last_interstitial < float(dget(this._cfg, 'interstitial_min_interval_s', MIN_INTERVAL_S))) {
      return 'interval';
    }
    if (now - this._last_rewarded_end < float(dget(this._cfg, 'interstitial_after_rewarded_s', 60.0))) {
      return 'after_rewarded';
    }
    if (now - this._last_purchase < float(dget(this._cfg, 'interstitial_after_purchase_s', AFTER_PURCHASE_S))) {
      return 'after_purchase';
    }
    if (now - this._last_reward < float(dget(this._cfg, 'interstitial_after_reward_s', AFTER_REWARD_S))) {
      return 'after_reward';
    }
    if (now - this._last_return < float(dget(this._cfg, 'interstitial_after_return_s', AFTER_RETURN_S))) {
      return 'after_return';
    }
    if (this._slots[INTERSTITIAL]['state'] !== 'ready' || !this._backend.is_loaded(INTERSTITIAL)) {
      return 'not_loaded';
    }
    return '';
  }

  /** config [ads] interstitial_triggers lists the call sites that may show one
   *  (missing key = every trigger); NEVER_TRIGGERS are never on. */
  interstitial_trigger_on(trigger) {
    if (NEVER_TRIGGERS.has(trigger)) {
      return false;
    }
    if (!dhas(this._cfg, 'interstitial_triggers')) {
      return true;
    }
    const v = dget(this._cfg, 'interstitial_triggers');
    if (Array.isArray(v)) {
      return v.has(trigger);
    }
    return str(v).gsplit(',', false).has(trigger);
  }

  is_busy() {
    return this._busy;
  }

  /** Why is_rewarded_ready() is false ("" while an ad is ready): "busy" (an ad
   *  is open), "consent" (the privacy question is still unanswered, so ads are
   *  paused), "none" (no ad SDK in this build) or "loading" (still loading, no
   *  fill or offline; the preload keeps retrying). The UI turns it into a toast. */
  rewarded_block_reason() {
    if (this.is_rewarded_ready('')) {
      return '';
    }
    if (this._busy) {
      return 'busy';
    }
    if (this._backend === null || this._backend.backend_name() === 'none') {
      return 'none';
    }
    if (!this.can_request_ads() && this._backend.consent_missing()) {
      return 'consent';
    }
    return 'loading';
  }

  /** C7.2: the last rewarded load failed because the phone is offline (AdMob
   *  reason "offline") and no rewarded ad is ready: the UI says "No internet". */
  rewarded_offline() {
    return !this.is_rewarded_ready('') && str(dget(this._load_fail, REWARDED, '')) === 'offline';
  }

  /** Why the last load of `kind` ("rewarded" / "interstitial") failed; "" after
   *  a fill. */
  last_load_failure(kind = REWARDED) {
    return str(dget(this._load_fail, kind, ''));
  }

  /** How the last show_rewarded() ended: "rewarded", "skipped" (closed before
   *  the reward), "failed" (the SDK could not show it, or a watchdog ended it),
   *  "unavailable" (no ad was ready) or "busy" (another ad was open); "" before
   *  the first one. */
  last_rewarded_outcome() {
    return this._last_outcome;
  }

  /** UMP allows ad requests (always true for the fake backend). */
  can_request_ads() {
    return this._backend !== null && this._backend.can_request_ads();
  }

  /** True when the user must be able to reopen the consent form (EEA / UK and
   *  other regulated regions): Settings shows a "Privacy options" button. */
  privacy_options_required() {
    return this._backend !== null && this._backend.privacy_options_required();
  }

  /** Opens the UMP privacy options form; cb(ok: bool) when it closes. */
  show_privacy_options(cb = null) {
    if (this._backend === null || this._busy) {
      if (callable_valid(cb)) {
        call_deferred(cb, false);
      }
      return;
    }
    this._backend.show_privacy_options((ok) => {
      this.consent_updated.emit(this.can_request_ads());
      if (callable_valid(cb)) {
        cb(ok);
      }
    });
  }

  privacy_policy_url() {
    return Config.get_string('legal', 'privacy_policy_url', '');
  }

  /** Debug builds: the AdMob ad inspector (test devices only). */
  open_ad_inspector() {
    if (OS.is_debug_build() && this._backend !== null) {
      this._backend.open_ad_inspector();
    }
  }

  backend_name() {
    return this._backend !== null ? this._backend.backend_name() : 'none';
  }

  debug_status() {
    const s = this._backend !== null ? this._backend.status() : {};
    s['busy'] = this._busy;
    s['showing'] = this._show_kind;
    s['units'] = ddup(this._units);
    for (const kind of KINDS) {
      s['slot_' + kind] = ddup(this._slots[kind]);
    }
    s['interstitial_block'] = this.interstitial_block_reason();
    return s;
  }

  // ================================================================ backend setup
  _make_backend() {
    const plat = Config.platform();
    const debug = OS.is_debug_build();
    if (!bool(dget(this._cfg, 'enabled', true))) {
      print('[ads] disabled in config');
      return new BaseBackend();
    }
    if (debug && this._nofill_flag()) {
      const nf = new StubBackend();
      nf.fail_loads = 1 << 30;
      print('[ads] stub fill: none');
      return nf;
    }
    if (debug && bool(dget(this._cfg, 'use_stub_ads', false))) {
      print('[ads] fake ads (use_stub_ads)');
      return new StubBackend();
    }
    if (plat === 'desktop') {
      return new StubBackend();
    }
    if (Engine.has_singleton(ADMOB_SINGLETON) && ResourceLoader.exists(ADMOB_API_PATH)) {
      // web: ad_backend_admob.gd is not ported (no AdMob plugin; never reached: platform() is "desktop").
      push_error('[ads] AdMob backend script failed to load');
    } else {
      push_warning(fmt('[ads] AdMob plugin not in this build (%s)', plat));
    }
    if (debug) {
      print('[ads] debug build: falling back to fake ads');
      return new StubBackend();
    }
    return new BaseBackend();
  }

  _install_backend(b) {
    if (this._backend !== null) {
      this._backend.queue_free();
    }
    this._backend = b;
    this._backend.name = 'AdBackend';
    this.add_child(this._backend);
    this._backend.ready_changed.connect(this.cb('_on_backend_ready'));
    this._backend.consent_changed.connect(this.cb('_on_consent_changed'));
    this._backend.load_finished.connect(this.cb('_on_load_finished'));
    this._backend.show_event.connect(this.cb('_on_show_event'));
    print(fmt('[ads] backend: %s, units: %s', this._backend.backend_name(), this._units));
    this._backend.start(this._backend_cfg());
  }

  _backend_cfg() {
    const c = ddup(this._cfg);
    c['test_device_ids'] = Config.get_strings('ads', 'test_device_ids');
    c['consent_test_device_hashed_ids'] = Config.get_strings('ads', 'consent_test_device_hashed_ids');
    return c;
  }

  _resolve_units() {
    const plat = Config.platform();
    const key = plat === 'ios' ? 'ios' : 'android';
    const out = {};
    for (const kind of KINDS) {
      let id = str(dget(this._cfg, fmt('%s_%s', key, kind), '')).strip_edges();
      if (OS.is_debug_build() && bool(dget(this._cfg, 'force_test_units_in_debug', true))) {
        id = TEST_UNITS[key][kind];
      } else if (id.contains('XXXX')) {
        push_warning(fmt('[ads] %s unit is still a placeholder', kind));
        id = '';
      }
      out[kind] = id;
      if (!OS.is_debug_build() && plat !== 'desktop' && (id === '' || Config.is_test_ad_id(id))) {
        push_warning(fmt('[ads] RELEASE BUILD WITHOUT A REAL %s AD UNIT (%s): no revenue', kind.to_upper(), id !== '' ? id : 'empty'));
      }
    }
    return out;
  }

  // ================================================================ preload loop
  _process(_delta) {
    const now = this._now();
    const fg_dt = clampf(now - this._last_now, 0.0, 0.5);
    this._last_now = now;
    if (this._show_kind !== '') {
      this._tick_show(fg_dt);
    }
    if (this._backend === null || !this._backend.is_ready()) {
      return;
    }
    for (const kind of KINDS) {
      this._tick_slot(kind, now);
    }
  }

  _wants(kind) {
    if (dget(this._units, kind, '') === '') {
      return false;
    }
    if (kind === INTERSTITIAL) {
      return bool(dget(this._cfg, 'interstitials_enabled', false)) && !this._game_remove_ads()
        && this._game_sessions() >= int(dget(this._cfg, 'interstitial_min_session', 4));
    }
    return true;
  }

  _tick_slot(kind, now) {
    const s = this._slots[kind];
    switch (str(s['state'])) {
      case 'idle':
        if (now >= float(s['retry_at']) && this._wants(kind)) {
          s['state'] = 'loading';
          s['load_started'] = now;
          print(fmt('[ads] loading %s (attempt %d)', kind, int(s['attempt']) + 1));
          this._backend.load_ad(kind, str(this._units[kind]));
        }
        break;
      case 'loading':
        if (now - float(s['load_started']) > float(dget(this._cfg, 'load_timeout_s', 60.0))) {
          push_warning(fmt('[ads] %s load timed out', kind));
          this._on_load_finished(kind, false, { reason: 'timeout', message: 'no answer from the SDK' });
        }
        break;
      case 'ready':
        if (!this._backend.is_loaded(kind)) {
          s['state'] = 'idle';
          s['retry_at'] = now;
        } else if (now - float(s['loaded_at']) > float(dget(this._cfg, 'ad_expiry_s', 3300.0)) || !this._wants(kind)) {
          print(fmt('[ads] dropping loaded %s (%s)', kind, this._wants(kind) ? 'expired' : 'not needed'));
          this._backend.discard(kind);
          s['state'] = 'idle';
          s['retry_at'] = now;
        }
        break;
    }
  }

  _on_backend_ready(ready) {
    print(fmt('[ads] backend %s ready: %s', this._backend.backend_name(), ready));
  }

  _on_consent_changed(can) {
    print(fmt('[ads] consent: can request ads = %s', can));
    Analytics.event('ad_consent', { can_request: can });
    if (!can) {
      for (const kind of KINDS) {
        if (this._show_kind !== kind) {
          this._backend.discard(kind);
          const s = this._slots[kind];
          if (s['state'] === 'ready') {
            s['state'] = 'idle';
          }
        }
      }
      this.rewarded_ready_changed.emit(false);
    }
    this.consent_updated.emit(can);
  }

  _on_load_finished(kind, ok, info) {
    if (!dhas(this._slots, kind)) {
      return;
    }
    const s = this._slots[kind];
    const now = this._now();
    if (ok) {
      if (s['state'] === 'showing') {
        return;
      }
      s['state'] = 'ready';
      s['attempt'] = 0;
      s['loaded_at'] = now;
      this._load_fail[kind] = '';
      print(fmt('[ads] %s loaded', kind));
      if (kind === REWARDED) {
        this.rewarded_ready_changed.emit(true);
      }
      return;
    }
    if (s['state'] !== 'loading') {
      return;   // a late failure after a timeout / a newer load
    }
    s['state'] = 'idle';
    s['attempt'] = int(s['attempt']) + 1;
    const base = float(dget(this._cfg, 'load_retry_base_s', 5.0));
    const cap = float(dget(this._cfg, 'load_retry_max_s', 300.0));
    const delay = minf(base * pow(2.0, float(int(s['attempt']) - 1)), cap) * randf_range(0.85, 1.15);
    s['retry_at'] = now + delay;
    const reason = str(dget(info, 'reason', 'unknown'));
    this._load_fail[kind] = reason;
    print(fmt('[ads] %s failed to load (%s: %s), retry in %.0f s', kind, reason, str(dget(info, 'message', '')), delay));
    Analytics.event('ad_load_failed', { type: kind, reason: reason, attempt: int(s['attempt']) });
  }

  _notification(what) {
    if (what === NOTIFICATION_APPLICATION_RESUMED) {
      // C7.1: a return opens a quiet window (no interstitial on the way back).
      this._last_return = this._now();
    }
    if (what === NOTIFICATION_APPLICATION_RESUMED && this._backend !== null) {
      this._backend.on_app_resumed();
      // Connectivity may be back: retry failed loads now instead of waiting.
      const now = this._now();
      for (const kind of KINDS) {
        const s = this._slots[kind];
        if (s['state'] === 'idle' && int(s['attempt']) > 0) {
          s['retry_at'] = minf(float(s['retry_at']), now + 1.0);
        }
      }
    }
  }

  // ================================================================ showing
  _begin_show(kind, placement, cb) {
    this._busy = true;
    this._show_kind = kind;
    this._show_placement = placement;
    this._show_cb = cb;
    this._show_opened = false;
    this._show_earned = false;
    this._show_fg = 0.0;
    this._show_grace = -1.0;
    this._show_fail = {};
    this._slots[kind]['state'] = 'showing';
    if (kind === REWARDED) {
      this.rewarded_ready_changed.emit(false);
    }
    if (bool(dget(this._cfg, 'mute_audio_during_ads', true))) {
      this._audio_was_muted = AudioServer.is_bus_mute(0);
      AudioServer.set_bus_mute(0, true);
      this._audio_muted_by_us = true;
    }
  }

  _on_show_event(kind, event, info) {
    if (kind !== this._show_kind) {
      if (event === 'closed' || event === 'failed') {
        // A late answer after a watchdog ended the show: reload.
        if (dhas(this._slots, kind) && this._slots[kind]['state'] === 'showing') {
          this._slots[kind]['state'] = 'idle';
        }
      }
      return;
    }
    const ga_type = kind === REWARDED ? 'rewarded_video' : 'interstitial';
    switch (event) {
      case 'showed':
        if (!this._show_opened) {
          this._show_opened = true;
          this._show_fg = 0.0;
          Analytics.ad_event('show', ga_type, this._show_placement);
          if (kind === INTERSTITIAL) {
            Analytics.event('interstitial_shown', { trigger: this._show_placement });
          }
        }
        break;
      case 'clicked':
        Analytics.ad_event('clicked', ga_type, this._show_placement);
        break;
      case 'reward':
        if (kind === REWARDED && !this._show_earned) {
          this._show_earned = true;
          Analytics.ad_event('reward_received', ga_type, this._show_placement);
          if (this._show_grace >= 0.0) {
            this._end_show();
          }
        }
        break;
      case 'failed':
        this._show_fail = info;
        Analytics.ad_event('failed_show', ga_type, this._show_placement, str(dget(info, 'reason', 'unknown')));
        push_warning(fmt('[ads] %s failed to show: %s', kind, str(dget(info, 'message', dget(info, 'reason', '')))));
        this._end_show();
        break;
      case 'closed':
        if (kind === REWARDED && !this._show_earned) {
          this._show_grace = 0.0;
        } else {
          this._end_show();
        }
        break;
    }
  }

  _tick_show(fg_dt) {
    this._show_fg += fg_dt;
    if (this._show_grace >= 0.0) {
      this._show_grace += fg_dt;
      if (this._show_grace >= REWARD_GRACE_S) {
        this._end_show();
      }
      return;
    }
    if (!this._show_opened && this._show_fg > float(dget(this._cfg, 'show_open_timeout_s', 15.0))) {
      push_warning(fmt('[ads] %s never opened, giving up', this._show_kind));
      this._show_fail = { reason: 'timeout', message: 'ad never opened' };
      this._end_show();
    } else if (this._show_opened && this._show_fg > float(dget(this._cfg, 'show_close_timeout_s', 300.0))) {
      push_warning(fmt('[ads] %s never closed, giving up', this._show_kind));
      this._end_show();
    }
  }

  _end_show() {
    const kind = this._show_kind;
    if (kind === '') {
      return;
    }
    const placement = this._show_placement;
    const cb = this._show_cb;
    const earned = this._show_earned;
    const failed = !dempty(this._show_fail);
    const fail_reason = str(dget(this._show_fail, 'reason', ''));
    this._show_kind = '';
    this._show_placement = '';
    this._show_cb = null;
    this._show_grace = -1.0;
    this._show_fail = {};
    this._busy = false;
    if (this._audio_muted_by_us) {
      AudioServer.set_bus_mute(0, this._audio_was_muted);
      this._audio_muted_by_us = false;
    }
    const s = this._slots[kind];
    s['state'] = 'idle';
    s['retry_at'] = this._now();
    if (kind === REWARDED) {
      this._last_rewarded_end = this._now();
      if (earned) {
        this._last_outcome = 'rewarded';
        Analytics.event('rewarded_completed', { placement: placement });
      } else if (failed) {
        this._last_outcome = 'failed';
        Analytics.event('rewarded_failed', { placement: placement, reason: fail_reason });
      } else {
        this._last_outcome = 'skipped';
        Analytics.event('rewarded_skipped', { placement: placement });
      }
      this._report_rewarded(placement, earned, cb);
    } else {
      this.interstitial_finished.emit(placement, !failed);
    }
  }

  _report_rewarded(placement, rewarded, cb) {
    this.rewarded_finished.emit(placement, rewarded);
    if (callable_valid(cb)) {
      cb(rewarded);
    }
  }

  /** C7.1 guardrail stamps. */
  _on_cash_spent(_amount, _what = '') {
    this._last_purchase = this._now();
  }

  _on_purchase_finished(product_id, ok) {
    if (ok && product_id !== 'restore') {
      this._last_purchase = this._now();
    }
  }

  _on_reward_added(_amount, _source = '') {
    this._last_reward = this._now();
  }

  _on_remove_ads_changed(on) {
    if (on && this._backend !== null && this._show_kind !== INTERSTITIAL) {
      this._backend.discard(INTERSTITIAL);
      this._slots[INTERSTITIAL]['state'] = 'idle';
    }
  }

  // ================================================================ helpers
  _now() {
    return Time.get_ticks_msec() / 1000.0;
  }

  _game() {
    return this.get_node_or_null('/root/Game');
  }

  _game_remove_ads() {
    const g = this._game();
    return g !== null && bool(g.get('remove_ads'));
  }

  _game_sessions() {
    const g = this._game();
    return g !== null ? int(g.get('sessions')) : 0;
  }

  /** Debug: --ads=nofill (C7.2 QA: the fake backend never fills). */
  _nofill_flag() {
    return OS.is_debug_build() && OS.get_cmdline_user_args().has('--ads=nofill');   // lint-ok: dict-has (an Array)
  }

  // ================================================================ sdk test hooks
  /** --sdk-test only: replace the backend (the old one is freed) and reset state. */
  _test_install_backend(b, cfg_overrides = {}) {
    this._cfg = Config.section('ads');
    dmerge(this._cfg, cfg_overrides, true);
    this._units = this._resolve_units();
    if (this._show_kind !== '') {
      this._show_kind = '';
      this._busy = false;
    }
    for (const kind of KINDS) {
      this._slots[kind] = this._new_slot();
    }
    this._load_fail = {};
    this._test_reset_caps();
    this._install_backend(b);
  }

  /** --sdk-test only: forget every interstitial cap stamp. */
  _test_reset_caps() {
    this._last_interstitial = -9999.0;
    this._last_rewarded_end = -9999.0;
    this._last_purchase = -9999.0;
    this._last_reward = -9999.0;
    this._last_return = -9999.0;
  }
}

export default AdsAutoload;
