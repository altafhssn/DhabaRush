// Port of scripts/autoload/analytics.gd @ 4d42830 + friend visits step 2 (uncommitted, 29 Nov 2026) (Godot 4.7.2). Keep in step.
//
// Analytics facade (autoload "Analytics", loaded first). The game only uses
//   Analytics.event(name, params)
// (names in docs/GDD.md §11 plus the ones added since). Debug builds print
// every event. With GameAnalytics keys for this build in
// res://config/monetization.cfg [analytics] (and on a phone), events are also
// sent to GameAnalytics through scripts/v3/monetization/analytics_map.gd:
// design events for everything, resource events for cash / Sikke flows,
// progression for the tutorial and buildings. Ads and Iap add typed ad and
// business (revenue) events. The game passes no personal data; GameAnalytics
// files events under the random Player ID below and, on Android, may also
// read the advertising ID and app set ID (docs/legal/checks.md F2).
// Also: app_background {session_sec} / app_foreground {away_sec}.
//
// Consent (soft launch, docs/legal/checks.md F1, owner decision 4): nothing
// goes to GameAnalytics until the player says yes.
//  - The answer is saved in user://settings.json ("analytics_consent":
//    "granted" / "denied", with "analytics_consent_at" and
//    "analytics_consent_v"; the other settings keys stay).
//  - Saved "granted": GameAnalytics starts at launch, as before.
//    Saved "denied": GameAnalytics is never initialised.
//  - No answer yet (first launch): GameAnalytics is not initialised and
//    events are held in memory only (at most PENDING_MAX). The consent card
//    (scripts/v3/ui/consent_card.gd) opens once the game lets it (core and
//    feel C4.4, the launch pop-up budget): UiRoot.can_interrupt("consent"),
//    i.e. nothing else open, no other launch pop-up this launch, chai at
//    Lv 10+ and, in the tutorial, its calm free step after the seats beat
//    (~1:50). ALLOW starts GameAnalytics and sends the held events; NO THANKS
//    drops them. A player who quits before that sends nothing (the held
//    events are dropped with the process).
//  - Order with Google's ad consent (decided 27 Oct 2026): Ads asks Google's
//    UMP for a consent update at every launch, and Google's own form (EEA /
//    UK / CH only) goes first. The card waits while Google's form loads or
//    shows, and at most UMP_UPDATE_WAIT_S for UMP's answer (India: no form,
//    an answer within about a second). One question at a time.
//  - Settings' ANALYTICS row calls set_consent(): OFF stops sending at once
//    (setEnabledEventSubmission(false)); ON starts GameAnalytics live (or
//    resumes it).
//  - Player ID (F4): player_id() is a random code made on the phone
//    (XXXX-XXXX-XXXX-XXXX, saved as "player_id"), given to GameAnalytics as
//    its user id, shown in Settings (tap to copy) so a player can ask for
//    their data to be deleted. Never sent while analytics is off.
// Debug builds (after `--`): --consent=ask shows the card this run even if
// answered; --consent=allow / --consent=deny set the answer for this run
// only (not saved, no card); --consent=reset forgets the saved answer. A
// debug run with any other flag (captures, bots, tests) skips the card, so
// automation never waits on it; its events stay held and are never sent.
//
// Debug builds started with `-- --sdk-test` run the SDK self-test
// (scripts/v3/monetization/sdk_test.gd) and quit with the failure count.
//
// web: no GameAnalytics SDK (Engine.has_singleton("GameAnalytics") is false), so
// _start_ga() always stops at its singleton guard and events are only logged;
// analytics_backend_ga.gd and sdk_test.gd are not ported.
import {
  Node, OS, Time, Engine, ProjectSettings, FileAccess, Crypto, CanvasLayer, GDJSON, print, push_warning, push_error,
  fmt, dget, derase, ddup, dkeys, is_dict, is_instance_valid, call_deferred, str, int, float, bool,
  NOTIFICATION_APPLICATION_PAUSED, NOTIFICATION_APPLICATION_RESUMED,
} from '../../gd/index.js';
import { MonetizationConfig } from '../v3/monetization/monetization_config.js';
import { ConsentCard } from '../v3/ui/consent_card.js';

const Config = MonetizationConfig;
// web: analytics_backend_ga.gd is not ported (no GameAnalytics SDK on the web).
const GABackend = null;
const SDK_TEST_PATH = 'res://scripts/v3/monetization/sdk_test.gd';
const CONSENT_CARD_PATH = 'res://scripts/v3/ui/consent_card.gd';
const GA_SINGLETON = 'GameAnalytics';
const SETTINGS_PATH = 'user://settings.json';
const KEY_CONSENT = 'analytics_consent';
const KEY_CONSENT_AT = 'analytics_consent_at';
const KEY_CONSENT_V = 'analytics_consent_v';
const KEY_PLAYER_ID = 'player_id';
// Raise when the card's wording changes in a way players must see again.
const CONSENT_VERSION = 1;
const UNKNOWN = 'unknown';
const GRANTED = 'granted';
const DENIED = 'denied';
// Events held in memory before the first answer (C4.4: the card shows at
// ~1:50 of the first session, after about 60-90 events).
const PENDING_MAX = 400;
// The card opens no sooner than this long (real seconds) after the game
// scene is ready, so the dhaba is already drawn behind its dim (C4.4: the
// game's own wait, _ui_allows(), usually holds it much longer).
const CARD_DELAY_S = 0.8;
// How often the card flow re-asks the game whether it may open (real s).
const UI_POLL_S = 0.25;
// Longest wait for Google's consent update before the card opens anyway.
const UMP_UPDATE_WAIT_S = 4.0;
// Above Munshi-ji's box (30) and the tutorial hand (32), under the Android
// back question (UiRoot.LAYER_QUIT = 40), which can still open over it.
const CARD_LAYER = 36;
const FORM_STAGES = ['form_load', 'form_shown', 'privacy_form'];

export class AnalyticsAutoload extends Node {
  static Config = Config;
  static GABackend = GABackend;
  static SDK_TEST_PATH = SDK_TEST_PATH;
  static CONSENT_CARD_PATH = CONSENT_CARD_PATH;
  static GA_SINGLETON = GA_SINGLETON;
  static SETTINGS_PATH = SETTINGS_PATH;
  static KEY_CONSENT = KEY_CONSENT;
  static KEY_CONSENT_AT = KEY_CONSENT_AT;
  static KEY_CONSENT_V = KEY_CONSENT_V;
  static KEY_PLAYER_ID = KEY_PLAYER_ID;
  static CONSENT_VERSION = CONSENT_VERSION;
  static UNKNOWN = UNKNOWN;
  static GRANTED = GRANTED;
  static DENIED = DENIED;
  static PENDING_MAX = PENDING_MAX;
  static CARD_DELAY_S = CARD_DELAY_S;
  static UI_POLL_S = UI_POLL_S;
  static UMP_UPDATE_WAIT_S = UMP_UPDATE_WAIT_S;
  static CARD_LAYER = CARD_LAYER;
  static FORM_STAGES = FORM_STAGES;

  verbose = OS.is_debug_build();

  _ga = null;
  _config_on = true;
  _consent = UNKNOWN;
  _pending = [];
  _dropped = 0;
  _player_id = '';
  _backend_name = 'log';
  _session_start = 0.0;
  _paused_at = -1.0;
  _card = null;
  _card_layer = null;
  _card_flow = false;
  _force_card = false;
  _gid_warned = false;
  // C4.4: popup_suppressed {kind: consent} sent this launch (the budget was
  // already used by another launch pop-up).
  _suppressed_sent = false;
  // This launch's card flow wants the card (_card_wanted() at _ready).
  _card_launch = false;
  // --sdk-test only: a fake GameAnalytics object _start_ga() uses instead of
  // the engine singleton (no keys, desktop or plugin checks).
  _test_ga_object = null;

  constructor() {
    super();
    // "granted", "denied" or "unknown" (consent card, Settings ANALYTICS).
    //   consent_changed(state: String)
    this.add_signals('consent_changed');
  }

  _ready() {
    this.process_mode = Node.PROCESS_MODE_ALWAYS;
    this._session_start = Time.get_unix_time_from_system();
    this._config_on = bool(dget(Config.section('analytics'), 'enabled', true));
    this._load_consent();
    const flag = this._debug_consent_flag();
    switch (flag) {
      case 'allow':
        this._consent = GRANTED;
        break;
      case 'deny':
        this._consent = DENIED;
        break;
      case 'reset':
        this._consent = UNKNOWN;
        AnalyticsAutoload._write_settings({ [KEY_CONSENT]: null, [KEY_CONSENT_AT]: null, [KEY_CONSENT_V]: null });
        break;
      case 'ask':
        this._force_card = true;
        break;
    }
    if (flag !== '') {
      print(fmt('[analytics] --consent=%s: consent %s this run', flag, this._consent));
    }
    if (!this._config_on) {
      print('[analytics] disabled in config');
    } else if (this._consent === GRANTED) {
      this._start_ga();
    } else {
      print(fmt('[analytics] GameAnalytics not started: consent %s', this._consent));
    }
    if (OS.is_debug_build() && OS.get_cmdline_user_args().has('--sdk-test')) {   // lint-ok: dict-has (an Array)
      call_deferred(this.cb('_start_sdk_test'));
    }
    this._card_launch = this._card_wanted();
    if (this._card_launch) {
      call_deferred(this.cb('_run_card_flow'));
    }
  }

  /** Visit mode (docs/visits step 2): while the game shows a FRIEND's dhaba,
   *  design events are dropped, so that dhaba is never reported as the
   *  player's. Game.visit_begin() / visit_end() switch it. Ad and business
   *  events are not muted (none can start during a visit; a purchase delivered
   *  then is held back by Iap). */
  _muted = false;

  set_muted(on) {
    this._muted = on;
  }

  event(name, params = {}) {
    if (this._muted) {
      return;
    }
    if (this.verbose) {
      print('[analytics] ', name, ' ', params);
    }
    this._route(['event', name, ddup(params)]);
  }

  /** GameAnalytics ad event (Ads facade). action: show, clicked, failed_show,
   *  reward_received; ad_type: rewarded_video, interstitial. */
  ad_event(action, ad_type, placement, reason = '') {
    if (this.verbose) {
      print('[analytics] ad ', action, ' ', ad_type, ' ', placement, reason !== '' ? ' ' + reason : '');
    }
    this._route(['ad', action, ad_type, placement, reason]);
  }

  /** GameAnalytics business (revenue) event (Iap facade). amount_minor is in
   *  the currency's minor unit (paise for INR). */
  business_event(product_id, currency, amount_minor, cart_type = 'store') {
    if (this.verbose) {
      print('[analytics] business ', product_id, ' ', amount_minor, ' ', currency, ' ', cart_type);
    }
    this._route(['business', product_id, currency, amount_minor, cart_type]);
  }

  // ================================================================ consent
  /** "granted", "denied" or "unknown" (not answered yet). */
  consent_state() {
    return this._consent;
  }

  /** True when the player allowed analytics (the Settings row shows ON). */
  is_allowed() {
    return this._consent === GRANTED;
  }

  /** False when config [analytics] enabled = false (no card, nothing sent). */
  consent_applies() {
    return this._config_on;
  }

  /** The player's answer (consent card: source "card"; Settings ANALYTICS:
   *  "settings"). Saved at once. Allow: GameAnalytics starts now (or resumes)
   *  and the held events go out. No: held events are dropped and sending stops. */
  set_consent(allow, source = 'settings') {
    const was = this._consent;
    this._consent = allow ? GRANTED : DENIED;
    AnalyticsAutoload._write_settings({
      [KEY_CONSENT]: this._consent, [KEY_CONSENT_AT]: int(Time.get_unix_time_from_system()),
      [KEY_CONSENT_V]: CONSENT_VERSION,
    });
    if (allow) {
      if (this._config_on) {
        if (this._ga === null) {
          this._start_ga();
        } else {
          this._ga.set_enabled(true);
        }
      }
      this._flush_pending();
      print(fmt('[analytics] consent granted (%s)', source));
      this.event('analytics_consent', { on: true, source: source });
    } else {
      this._dropped += this._pending.size();
      this._pending.clear();
      if (this._ga !== null) {
        this._ga.set_enabled(false);
      }
      print(fmt('[analytics] consent denied (%s): nothing more is sent', source));
    }
    if (was !== this._consent) {
      this.consent_changed.emit(this._consent);
    }
  }

  /** Old opt-out switch: the same as the Settings row. */
  set_enabled(on) {
    this.set_consent(on, 'api');
  }

  /** Events held until the first answer (debug and tests). */
  pending_count() {
    return this._pending.size();
  }

  /** Events never sent: dropped by NO THANKS / OFF, or over PENDING_MAX. */
  dropped_count() {
    return this._dropped;
  }

  /** The random Player ID shown in Settings for deletion requests: the id
   *  GameAnalytics uses once it runs, else the one made on this phone. */
  player_id() {
    if (this._ga !== null) {
      const gid = this._ga.user_id();
      if (gid !== '' && gid !== this._player_id) {
        if (!this._gid_warned) {
          this._gid_warned = true;
          push_warning('[analytics] GameAnalytics uses its own user id; Settings shows that one');
        }
        this._player_id = gid;
        AnalyticsAutoload._write_settings({ [KEY_PLAYER_ID]: gid });
      }
    }
    if (this._player_id === '') {
      this._player_id = AnalyticsAutoload._new_player_id();
      AnalyticsAutoload._write_settings({ [KEY_PLAYER_ID]: this._player_id });
    }
    return this._player_id;
  }

  /** Why the consent card cannot open yet ("" = it can): "ads_form" while
   *  Google's consent / privacy form loads or shows, "ads_update" while UMP's
   *  answer is pending (at most UMP_UPDATE_WAIT_S of `waited_s`), "ad" while a
   *  full-screen ad is open. */
  card_block_reason(waited_s = 0.0) {
    const ads = this.get_node_or_null('/root/Ads');
    if (ads === null) {
      return '';
    }
    if (ads.has_method('is_busy') && bool(ads.call('is_busy'))) {
      return 'ad';
    }
    const b = ads.get('_backend');
    if (b === null || !is_instance_valid(b) || !b.has_method('consent_flow_stage')) {
      return '';
    }
    const stage = str(b.call('consent_flow_stage'));
    if (FORM_STAGES.has(stage)) {
      return 'ads_form';
    }
    if (stage === 'update' && waited_s < UMP_UPDATE_WAIT_S) {
      return 'ads_update';
    }
    return '';
  }

  /** Opens the consent card (once; returns the open one). The flow below calls
   *  it on first launch; --sdk-test and captures may call it directly. */
  show_consent_card() {
    if (this._card !== null && is_instance_valid(this._card)) {
      return this._card;
    }
    const script = ConsentCard;   // load(CONSENT_CARD_PATH)
    if (script === null || !script.can_instantiate()) {
      push_error(fmt('[analytics] %s failed to load', CONSENT_CARD_PATH));
      return null;
    }
    this._card_layer = new CanvasLayer();
    this._card_layer.name = 'ConsentLayer';
    this._card_layer.layer = CARD_LAYER;
    this.get_tree().root.add_child(this._card_layer);
    this._card = script.new();
    this._card.name = 'ConsentCard';
    this._card_layer.add_child(this._card);
    this._card.connect('answered', this.cb('_on_card_answered'));
    this._card.connect('closed', this.cb('_on_card_closed'));
    this._card.call('open');
    print('[analytics] consent card shown');
    return this._card;
  }

  is_card_open() {
    return this._card !== null && is_instance_valid(this._card) && bool(this._card.call('is_open'));
  }

  /** Lead decision 6(c): the consent card still wants this launch's pop-up: it
   *  is open, or this launch's card flow waits for an answer. UiRoot then keeps
   *  WELCOME BACK and the eco note off the launch pop-up budget. */
  card_pending() {
    if (this.is_card_open()) {
      return true;
    }
    return this._card_launch && this._config_on && (this._consent === UNKNOWN || this._force_card);
  }

  backend_name() {
    return this._backend_name;
  }

  // ================================================================ internals
  _route(e) {
    if (!this._config_on) {
      return;
    }
    switch (this._consent) {
      case GRANTED:
        if (this._ga !== null) {
          this._send(e);
        }
        break;
      case UNKNOWN:
        if (this._pending.size() < PENDING_MAX) {
          this._pending.append(e);
        } else {
          this._dropped += 1;
        }
        break;
    }
  }

  _send(e) {
    switch (str(e[0])) {
      case 'event':
        this._ga.track(str(e[1]), e[2]);
        break;
      case 'ad':
        this._ga.ad_event(str(e[1]), str(e[2]), str(e[3]), str(e[4]));
        break;
      case 'business':
        this._ga.business(str(e[2]), int(e[3]), 'iap', str(e[1]), str(e[4]));
        break;
    }
  }

  _flush_pending() {
    const held = this._pending;
    this._pending = [];
    if (this._ga === null) {
      return;
    }
    for (const e of held) {
      this._send(e);
    }
    if (!held.is_empty()) {
      print(fmt('[analytics] sent %d held event(s)', held.size()));
    }
  }

  _start_ga() {
    if (this._ga !== null || !this._config_on) {
      return;
    }
    const cfg = Config.section('analytics');
    const debug = OS.is_debug_build();
    let obj = this._test_ga_object;
    let keys = { game_key: 'test-game-key', secret_key: 'test-secret-key' };
    if (obj === null) {
      const gk = str(dget(cfg, debug ? 'debug_game_key' : 'game_key', '')).strip_edges();
      const sk = str(dget(cfg, debug ? 'debug_secret_key' : 'secret_key', '')).strip_edges();
      if (gk === '' || sk === '') {
        print(fmt('[analytics] GameAnalytics off: no %s keys in config', debug ? 'debug' : 'release'));
        return;
      }
      if (!Config.is_mobile() && !bool(dget(cfg, 'send_from_desktop', false))) {
        print('[analytics] GameAnalytics off on desktop (send_from_desktop = false)');
        return;
      }
      if (!Engine.has_singleton(GA_SINGLETON)) {
        push_warning('[analytics] GameAnalytics SDK not in this build; events are only logged');
        return;
      }
      obj = Engine.get_singleton(GA_SINGLETON);
      keys = { game_key: gk, secret_key: sk };
    }
    const opts = ddup(cfg);
    let build = str(dget(cfg, 'build', '')).strip_edges();
    if (build === '') {
      build = str(ProjectSettings.get_setting('application/config/version', 'dev'));
    }
    opts['build'] = build + (debug ? '-debug' : '');
    opts['user_id'] = this.player_id();
    // web: GABackend is not ported; never reached (the has_singleton() guard returns first).
    if (GABackend === null) {
      return;
    }
    const ga = new GABackend();
    if (ga.setup(obj, keys, opts)) {
      this._ga = ga;
      this._backend_name = 'gameanalytics';
      print(fmt('[analytics] GameAnalytics initialized (build %s)', opts['build']));
    }
  }

  _load_consent() {
    const d = AnalyticsAutoload._read_settings();
    const c = str(dget(d, KEY_CONSENT, ''));
    const v = int(dget(d, KEY_CONSENT_V, 0));
    this._consent = (c === GRANTED || c === DENIED) && v >= CONSENT_VERSION ? c : UNKNOWN;
    this._player_id = str(dget(d, KEY_PLAYER_ID, '')).strip_edges();
    if (this._player_id === '') {
      this._player_id = AnalyticsAutoload._new_player_id();
      AnalyticsAutoload._write_settings({ [KEY_PLAYER_ID]: this._player_id });
    }
  }

  /** 16 random hex digits from the OS's secure generator, in groups of four. */
  static _new_player_id() {
    const hex = new Crypto().generate_random_bytes(8).hex_encode().to_upper();
    return fmt('%s-%s-%s-%s', hex.substr(0, 4), hex.substr(4, 4), hex.substr(8, 4), hex.substr(12, 4));
  }

  static _read_settings() {
    if (!FileAccess.file_exists(SETTINGS_PATH)) {
      return {};
    }
    const f = FileAccess.open(SETTINGS_PATH, FileAccess.READ);
    if (f === null) {
      return {};
    }
    const v = GDJSON.parse_string(f.get_as_text());
    return is_dict(v) ? v : {};
  }

  /** Read-modify-write (Sfx, Loc and GfxQuality keep their keys); a null value
   *  removes the key. */
  static _write_settings(changes) {
    const d = AnalyticsAutoload._read_settings();
    for (const k of dkeys(changes)) {
      if (changes[k] === null) {
        derase(d, k);
      } else {
        d[k] = changes[k];
      }
    }
    const f = FileAccess.open(SETTINGS_PATH, FileAccess.WRITE);
    if (f !== null) {
      f.store_string(GDJSON.stringify(d));
    }
  }

  _debug_consent_flag() {
    if (!OS.is_debug_build()) {
      return '';
    }
    for (const arg of OS.get_cmdline_user_args()) {
      if (arg.begins_with('--consent=')) {
        const v = arg.get_slice('=', 1);
        if (['ask', 'allow', 'deny', 'reset'].has(v)) {
          return v;
        }
        push_warning(fmt('[analytics] unknown --consent=%s (ask, allow, deny, reset)', v));
      }
    }
    return '';
  }

  _card_wanted() {
    if (!this._config_on) {
      return false;
    }
    if (this._force_card) {
      return true;
    }
    if (this._consent !== UNKNOWN) {
      return false;
    }
    if (OS.is_debug_build() && !OS.get_cmdline_user_args().is_empty()) {
      print('[analytics] consent card skipped: debug run with flags (add --consent=ask to see it)');
      return false;
    }
    return true;
  }

  /** First launch: wait for the game scene, then for Google's consent flow,
   *  then for the game (C4.4: UiRoot.can_interrupt("consent")), then open the
   *  card (unless an answer arrived meanwhile, e.g. Settings). */
  async _run_card_flow() {
    if (this._card_flow) {
      return;
    }
    this._card_flow = true;
    while (this.get_tree().current_scene === null || !this.get_tree().current_scene.is_node_ready()) {
      await this.get_tree().process_frame.wait();
    }
    await this.get_tree().create_timer(CARD_DELAY_S, true, false, true).timeout.wait();
    const t0 = Time.get_ticks_msec();
    let game_said = false;
    while (true) {
      let last = '';
      while (true) {
        const why = this.card_block_reason(float(Time.get_ticks_msec() - t0) / 1000.0);
        if (why === '') {
          break;
        }
        if (why !== last) {
          print(fmt('[analytics] consent card waits: %s', why));
          last = why;
        }
        await this.get_tree().create_timer(0.1, true, false, true).timeout.wait();
      }
      // C4.4: the game's own gate (the launch pop-up budget).
      while (!this._ui_allows()) {
        if (!game_said) {
          print('[analytics] consent card waits: game');
          game_said = true;
        }
        if (this._ui_block_reason() === 'budget' && !this._suppressed_sent) {
          this._suppressed_sent = true;
          this.event('popup_suppressed', { kind: 'consent' });
        }
        if (this._consent !== UNKNOWN && !this._force_card) {
          break;
        }
        await this.get_tree().create_timer(UI_POLL_S, true, false, true).timeout.wait();
      }
      if (this._consent !== UNKNOWN && !this._force_card) {
        break;
      }
      // An ad or Google's form may have opened meanwhile: ask again.
      if (this.card_block_reason(UMP_UPDATE_WAIT_S) === '' && this._ui_allows()) {
        break;
      }
    }
    this._card_flow = false;
    if (this._consent === UNKNOWN || this._force_card) {
      this._note_ui('consent');
      this.show_consent_card();
    }
  }

  /** C4.4: the game lets the consent card open now (UiRoot.can_interrupt;
   *  false while there is no game UI). */
  _ui_allows() {
    const ui = this._ui();
    if (ui === null) {
      return false;
    }
    if (!ui.has_method('can_interrupt')) {
      return true;
    }
    return bool(ui.call('can_interrupt', 'consent'));
  }

  /** Why the game holds the card ("" = it may open; "budget" = another launch
   *  pop-up already showed this launch). */
  _ui_block_reason() {
    const ui = this._ui();
    if (ui === null) {
      return 'no_ui';
    }
    if (!ui.has_method('interrupt_block_reason')) {
      return '';
    }
    return str(ui.call('interrupt_block_reason', 'consent'));
  }

  _note_ui(kind) {
    const ui = this._ui();
    if (ui !== null && ui.has_method('note_interrupt')) {
      ui.call('note_interrupt', kind);
    }
  }

  /** Refs.ui (the game's UiRoot) when it is in the tree, else null. */
  _ui() {
    const refs = this.get_node_or_null('/root/Refs');
    if (refs === null) {
      return null;
    }
    const u = refs.get('ui');
    if (u === null || !is_instance_valid(u) || !(u instanceof Node) || !u.is_inside_tree()) {
      return null;
    }
    return u;
  }

  _on_card_answered(allow) {
    this._force_card = false;
    this.set_consent(allow, 'card');
  }

  _on_card_closed() {
    if (this._card_layer !== null && is_instance_valid(this._card_layer)) {
      this._card_layer.queue_free();
    }
    this._card_layer = null;
    this._card = null;
  }

  _notification(what) {
    switch (what) {
      case NOTIFICATION_APPLICATION_PAUSED: {
        const now = Time.get_unix_time_from_system();
        this.event('app_background', { session_sec: int(now - this._session_start) });
        this._paused_at = now;
        break;
      }
      case NOTIFICATION_APPLICATION_RESUMED: {
        const now2 = Time.get_unix_time_from_system();
        if (this._paused_at > 0.0) {
          this.event('app_foreground', { away_sec: int(now2 - this._paused_at) });
        }
        this._paused_at = -1.0;
        this._session_start = now2;
        break;
      }
    }
  }

  _start_sdk_test() {
    // web: sdk_test.gd (the desktop --sdk-test harness) is not ported: nothing loads, no quit.
    push_error(fmt('[sdk-test] %s is not available on the web', SDK_TEST_PATH));
  }

  /** --sdk-test only: route events through a test GameAnalytics object. */
  _test_use_ga(ga) {
    this._ga = ga;
    this._backend_name = ga !== null ? 'gameanalytics' : 'log';
  }

  /** --sdk-test only: set the consent state for this run without saving it;
   *  held events are dropped unless `keep_pending`. */
  _test_set_consent(state, keep_pending = false) {
    this._consent = [GRANTED, DENIED].has(state) ? state : UNKNOWN;
    if (!keep_pending) {
      this._pending.clear();
    }
  }

  /** --sdk-test only: back to a fresh install's state in memory (no
   *  GameAnalytics, nothing held, the saved answer re-read from settings.json). */
  _test_restart() {
    this._ga = null;
    this._backend_name = 'log';
    this._pending.clear();
    this._dropped = 0;
    this._force_card = false;
    this._gid_warned = false;
    this._load_consent();
  }
}

export default AnalyticsAutoload;
