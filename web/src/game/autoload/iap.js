// Port of scripts/autoload/iap.gd @ 4d42830 + friend visits step 2 (uncommitted, 29 Nov 2026) (Godot 4.7.2). Keep in step.
//
// In-app purchase facade (autoload "Iap"). The game only uses this API:
//   buy(product_id, cb)            cb(ok: bool) runs exactly once
//   restore_purchases(cb)          cb(ok: bool): the store answered and a
//                                  non-consumable is owned afterwards
//   is_owned / is_busy / has_product / price_label / title
//   signal purchase_finished(product_id, ok)
//   signal purchase_result(product_id, result)   why, for the UI's message
// Entitlements are applied here (Game.set_vip, Game.set_remove_ads,
// Game.add_sikke + save, the starter pack through Game.grant_starter()),
// then `cb.call(ok)` runs. A purchase that turns
// pending (slow payment methods such as UPI) answers ok = false now and is
// granted later, whenever the store reports it complete (same session,
// next resume or next launch), with purchase_finished(id, true).
//
// Backends (scripts/v3/monetization/): Google Play Billing on Android
// (store_backend_play.gd), App Store InAppStore on iOS once that plugin is
// built (store_backend_appstore.gd), the v0.3 fake store on desktop and in
// debug builds without a store plugin (store_backend_stub.gd), "none"
// otherwise (purchases fail). Consumable grants are recorded by purchase
// token in user://iap_ledger.json, so a purchase the store re-delivers
// (crash before consume, resume race) is never granted twice.
//
// web: MonetizationConfig.platform() is "desktop", so _make_backend() picks the
// fake store; store_backend_play.gd and store_backend_appstore.gd are not ported.
import {
  Node, OS, Engine, ResourceLoader, FileAccess, Time, GDJSON, print, push_warning, push_error, fmt, dget, dhas, derase,
  dkeys, dsize, ddup, is_dict, call_deferred, callable_valid, str, int, float, bool, maxi, clampf, roundf, GObject,
  CONNECT_ONE_SHOT, NOTIFICATION_APPLICATION_RESUMED,
} from '../../gd/index.js';
import { Analytics, Game } from '../autoload.js';
import { MonetizationConfig } from '../v3/monetization/monetization_config.js';
import { StoreBackendBase } from '../v3/monetization/store_backend_base.js';
import { StoreBackendStub } from '../v3/monetization/store_backend_stub.js';

const FAKE_SECONDS = 0.5;
// Core and feel C7.4: the one-time starter pack (a fixed amount of dhaba cash,
// paid once after the tutorial by the offers module, scripts/v3/core/
// offers.gd). Every purchase, restore and old buyer is reported to
// Game.note_purchase() first, so no offer shows after any purchase.
const STARTER = 'starter_pack';
// Placeholder store titles and prices; real ones come from the store at
// runtime (Play Console: owner task). Remove Ads ₹149 is sold as "No forced
// ads, now or later" (it removes every interstitial; bonus videos stay).
const PRODUCTS = {
  vip_x2: { title: 'VIP: ×2 dhaba income', price: '₹299', consumable: false },
  remove_ads: { title: 'No Ads', price: '₹149', consumable: false },
  sikke_small: { title: 'Pouch of Sikke', price: '₹89', consumable: true, sikke: 80 },
  starter_pack: { title: 'Starter Pack', price: '₹49', consumable: false },
};

const Config = MonetizationConfig;
const BaseBackend = StoreBackendBase;
const StubBackend = StoreBackendStub;
const PLAY_BACKEND_PATH = 'res://scripts/v3/monetization/store_backend_play.gd';
const APPSTORE_BACKEND_PATH = 'res://scripts/v3/monetization/store_backend_appstore.gd';
const PLAY_CLIENT_PATH = 'res://addons/GodotGooglePlayBilling/BillingClient.gd';
const PLAY_SINGLETON = 'GodotGooglePlayBilling';
const APPSTORE_SINGLETON = 'InAppStore';
const LEDGER_PATH = 'user://iap_ledger.json';
const LEDGER_MAX = 200;

export class IapAutoload extends Node {
  static FAKE_SECONDS = FAKE_SECONDS;
  static STARTER = STARTER;
  static PRODUCTS = PRODUCTS;
  static Config = Config;
  static BaseBackend = BaseBackend;
  static StubBackend = StubBackend;
  static PLAY_BACKEND_PATH = PLAY_BACKEND_PATH;
  static APPSTORE_BACKEND_PATH = APPSTORE_BACKEND_PATH;
  static PLAY_CLIENT_PATH = PLAY_CLIENT_PATH;
  static PLAY_SINGLETON = PLAY_SINGLETON;
  static APPSTORE_SINGLETON = APPSTORE_SINGLETON;
  static LEDGER_PATH = LEDGER_PATH;
  static LEDGER_MAX = LEDGER_MAX;

  _busy = false;
  _active_id = '';
  _active_cb = null;
  _active_fg = 0.0;
  _restoring = false;
  _restore_fg = 0.0;
  _restore_cbs = [];
  _restored_now = [];
  _owned_before_restore = false;

  _cfg = {};
  _backend = null;
  _store_ids = {};     // game id -> store id
  _game_ids = {};      // store id -> game id
  _ledger = {};        // consumable purchase token -> unix time
  _reported = {};      // tokens already sent as revenue this run
  _last_now = 0.0;

  constructor() {
    super();
    //   purchase_finished(product_id: String, ok: bool)
    // A purchase is waiting for payment (granted later automatically).
    //   purchase_pending(product_id: String)
    // Store prices arrived (UI can refresh price labels).
    //   products_updated
    //   restore_finished(ok: bool, restored: PackedStringArray)
    // How a purchase ended, for the player-facing message (scripts/v3/ui/
    // sdk_notice.gd turns it into a toast): "purchased", "granted" (an earlier
    // pending payment went through), "restored" (found again by the silent
    // restore at launch / resume, e.g. after a reinstall), "pending",
    // "cancelled", "failed", "unavailable" (no store, billing off, item missing,
    // or the store never answered) or "busy" (another purchase is running).
    //   purchase_result(product_id: String, result: String)
    this.add_signals('purchase_finished', 'purchase_pending', 'products_updated', 'restore_finished', 'purchase_result');
  }

  _ready() {
    this.process_mode = Node.PROCESS_MODE_ALWAYS;
    this._last_now = this._now();
    this._cfg = Config.section('iap');
    this._load_ledger();
    this._map_ids();
    // Deferred: Game (a later autoload) has loaded the save before any grant.
    call_deferred(this.cb('_install_backend'), this._make_backend());
  }

  // ================================================================ public API
  has_product(product_id) {
    return dhas(PRODUCTS, product_id);
  }

  /** Store price when loaded (localized, e.g. "₹199.00"), else the placeholder. */
  price_label(product_id) {
    if (!dhas(PRODUCTS, product_id)) {
      return '';
    }
    if (this._backend !== null) {
      const live = this._backend.price_label(str(dget(this._store_ids, product_id, product_id)));
      if (live !== '') {
        return live;
      }
    }
    const p = PRODUCTS[product_id];
    return str(dget(p, 'price', ''));
  }

  title(product_id) {
    if (!dhas(PRODUCTS, product_id)) {
      return product_id;
    }
    const p = PRODUCTS[product_id];
    return str(dget(p, 'title', product_id));
  }

  /** Non-consumables already bought (from Game's saved entitlements; the
   *  starter pack from the offers module). */
  is_owned(product_id) {
    switch (product_id) {
      case 'vip_x2':
        return Game.vip;
      case 'remove_ads':
        return Game.remove_ads;
      case STARTER:
        return this._starter_owned();
    }
    return false;
  }

  is_busy() {
    return this._busy;
  }

  /** Starts a purchase; `cb` (optional) receives `ok: bool` exactly once. */
  buy(product_id, cb = null) {
    if (this._busy || !dhas(PRODUCTS, product_id) || this._backend === null) {
      const why = this._busy ? 'busy' : (!dhas(PRODUCTS, product_id) ? 'failed' : 'unavailable');
      call_deferred(this.cb('_result'), product_id, why);
      call_deferred(this.cb('_finish'), product_id, false, cb);
      return;
    }
    if (this.is_owned(product_id)) {
      call_deferred(this.cb('_result'), product_id, 'purchased');
      call_deferred(this.cb('_finish'), product_id, true, cb);
      return;
    }
    this._busy = true;
    this._active_id = product_id;
    this._active_cb = cb;
    this._active_fg = 0.0;
    Analytics.event('iap_started', { id: product_id });
    this._backend.purchase(str(this._store_ids[product_id]));
  }

  /** Re-reads the store's owned purchases and grants them. Needed on iOS (a
   *  Settings button); harmless on Android. */
  restore_purchases(cb = null) {
    if (callable_valid(cb)) {
      this._restore_cbs.append(cb);
    }
    if (this._backend === null) {
      this._end_restore(false);
      return;
    }
    if (this._restoring) {
      return;
    }
    this._restoring = true;
    this._restore_fg = 0.0;
    this._restored_now = [];
    this._owned_before_restore = this._owns_any();
    Analytics.event('iap_restore_started', {});
    this._backend.restore();
  }

  /** True where the store requires a visible Restore button (iOS). */
  restore_button_needed() {
    return this._backend !== null && this._backend.needs_restore_button();
  }

  backend_name() {
    return this._backend !== null ? this._backend.backend_name() : 'none';
  }

  debug_status() {
    const s = this._backend !== null ? this._backend.status() : {};
    s['busy'] = this._busy;
    s['active'] = this._active_id;
    s['restoring'] = this._restoring;
    s['ledger'] = dsize(this._ledger);
    s['store_ids'] = ddup(this._store_ids);
    return s;
  }

  // ================================================================ backend setup
  _map_ids() {
    const sec = Config.platform() === 'ios' ? 'iap_ios' : 'iap_android';
    const map = Config.section(sec);
    this._store_ids = {};
    this._game_ids = {};
    for (const id of dkeys(PRODUCTS)) {
      let sid = str(dget(map, id, id)).strip_edges();
      if (sid === '') {
        sid = id;
      }
      this._store_ids[id] = sid;
      this._game_ids[sid] = id;
    }
  }

  _make_backend() {
    const plat = Config.platform();
    const debug = OS.is_debug_build();
    if (debug && bool(dget(this._cfg, 'use_stub_store', false))) {
      print('[iap] fake store (use_stub_store)');
      return new StubBackend();
    }
    if (plat === 'desktop') {
      return new StubBackend();
    }
    let path = '';
    if (plat === 'android' && Engine.has_singleton(PLAY_SINGLETON) && ResourceLoader.exists(PLAY_CLIENT_PATH)) {
      path = PLAY_BACKEND_PATH;
    } else if (plat === 'ios' && Engine.has_singleton(APPSTORE_SINGLETON)) {
      path = APPSTORE_BACKEND_PATH;
    }
    if (path !== '') {
      // web: store_backend_play.gd / store_backend_appstore.gd are not ported (no store
      // plugin; never reached: platform() is "desktop").
      push_error(fmt('[iap] %s failed to load', path));
    } else {
      push_warning(fmt('[iap] no store plugin in this build (%s)', plat));
    }
    if (debug) {
      print('[iap] debug build: falling back to the fake store');
      return new StubBackend();
    }
    return new BaseBackend();
  }

  _install_backend(b) {
    if (this._backend !== null) {
      this._backend.queue_free();
    }
    this._backend = b;
    this._backend.name = 'StoreBackend';
    this.add_child(this._backend);
    this._backend.products_updated.connect(() => { this.products_updated.emit(); });
    this._backend.purchase_update.connect(this.cb('_on_purchase_update'));
    this._backend.restore_done.connect(this.cb('_on_restore_done'));
    this._backend.finalize_done.connect(this.cb('_on_finalize_done'));
    const ids = [];
    const consumables = [];
    for (const id of dkeys(PRODUCTS)) {
      ids.append(str(this._store_ids[id]));
      if (this._is_consumable(id)) {
        consumables.append(str(this._store_ids[id]));
      }
    }
    print(fmt('[iap] backend: %s, products: %s', this._backend.backend_name(), ids));
    this._backend.start(this._cfg, ids, consumables);
    // Restore on start: owned non-consumables (reinstall, other device) and
    // purchases that completed while the game was closed.
    if (this._backend.silent_restore_allowed()) {
      this._backend.restore();
    }
  }

  // ================================================================ store events
  /** Store updates that arrived during a visit (see _on_purchase_update). */
  _held_updates = [];
  _held_hooked = false;

  _game_visiting() {
    const g = this.get_node_or_null('/root/Game');
    return g != null && g.has_method('visiting') && bool(g.call('visiting'));
  }

  _on_visit_changed(on) {
    if (on || this._held_updates.is_empty()) {
      return;
    }
    const held = this._held_updates;
    this._held_updates = [];
    for (const p of held) {
      this._on_purchase_update(p);
    }
  }

  _on_purchase_update(p) {
    // Visit mode (docs/visits step 2): Game holds a friend's dhaba. A delivery
    // now (a pending payment completing, a restore on resume) would be granted
    // into that state and lost on the way home, with the store already told it
    // was delivered. It waits until the player's own dhaba is back.
    if (this._game_visiting()) {
      this._held_updates.append(ddup(p, true));
      if (!this._held_hooked) {
        this._held_hooked = true;
        this.get_node('/root/Game').connect('visit_changed', this.cb('_on_visit_changed'));
      }
      print(fmt('[iap] held back during a visit: %s', str(dget(p, 'store_id', ''))));
      return;
    }
    const sid = str(dget(p, 'store_id', ''));
    const id = str(dget(this._game_ids, sid, ''));
    const state = str(dget(p, 'state', ''));
    if (id === '') {
      push_warning(fmt("[iap] ignoring unknown store product '%s' (%s)", sid, state));
      return;
    }
    const active = this._busy && id === this._active_id;
    switch (state) {
      case BaseBackend.PURCHASED: {
        const newly = this._grant(id, p);
        if (this._is_consumable(id) || !bool(dget(p, 'acknowledged', false))) {
          this._backend.finalize(p, this._is_consumable(id));
        }
        if (newly && this._restoring) {
          this._restored_now.append(id);
        }
        const token = str(dget(p, 'token', ''));
        const src = str(dget(p, 'source', ''));
        // Revenue once per new sale: not for restored, already
        // acknowledged items (reinstall, "already owned").
        const real_sale = src === 'purchase' || src === 'update'
          || (active && !bool(dget(p, 'acknowledged', false)));
        if (real_sale && newly && !dhas(this._reported, token)) {
          this._reported[token] = true;
          this._report_revenue(id, sid);
        }
        if (active) {
          this._result(id, 'purchased');
          this._end_active(true);
        } else if (newly) {
          print(fmt('[iap] %s granted (%s)', id, str(dget(p, 'source', ''))));
          // A restore the player asked for (Settings) answers through its
          // own callback; this one is the silent restore or a late grant.
          if (!(this._restoring && src === 'restore')) {
            this._result(id, src === 'restore' ? 'restored' : 'granted');
          }
          this.purchase_finished.emit(id, true);
        }
        break;
      }
      case BaseBackend.PENDING:
        if (active) {
          Analytics.event('iap_pending', { id: id });
          this.purchase_pending.emit(id);
          this._result(id, 'pending');
          this._end_active(false);
        }
        break;
      case BaseBackend.CANCELLED:
        if (active) {
          Analytics.event('iap_cancelled', { id: id });
          this._result(id, 'cancelled');
          this._end_active(false);
        }
        break;
      case BaseBackend.ALREADY_OWNED:
        if (active) {
          // The store says it is ours: restore grants it, then answer.
          Analytics.event('iap_already_owned', { id: id });
          this._restore_then_answer();
        }
        break;
      default:
        if (active) {
          Analytics.event('iap_failed', {
            id: id, code: int(dget(p, 'code', 0)),
            error: str(dget(p, 'error', '')).left(80),
          });
          this._result(id, str(dget(p, 'reason', '')) === 'unavailable' ? 'unavailable' : 'failed');
          this._end_active(false);
        }
    }
  }

  _restore_then_answer() {
    this.restore_finished.connect((ok, _restored) => {
      if (this._busy && this._active_id !== '') {
        const got = ok && (this.is_owned(this._active_id) || this._is_consumable(this._active_id));
        this._result(this._active_id, got ? 'purchased' : (ok ? 'failed' : 'unavailable'));
        this._end_active(got);
      }
    }, CONNECT_ONE_SHOT);
    this.restore_purchases();
  }

  _on_restore_done(ok) {
    if (!this._restoring) {
      return;   // the silent restore at start / resume
    }
    this._end_restore(ok);
  }

  _end_restore(ok) {
    this._restoring = false;
    const restored = this._restored_now;
    this._restored_now = [];
    const result = ok && (this._owns_any() || !restored.is_empty());
    Analytics.event('iap_restore_finished', { ok: ok, restored: restored.size() });
    this.restore_finished.emit(ok, restored);
    this.purchase_finished.emit('restore', result);
    const cbs = this._restore_cbs;
    this._restore_cbs = [];
    for (const cb of cbs) {
      if (callable_valid(cb)) {
        cb(result);
      }
    }
  }

  _on_finalize_done(token, ok) {
    if (OS.is_debug_build()) {
      print(fmt('[iap] finalize %s: %s', token.left(12), ok));
    }
  }

  _end_active(ok) {
    const id = this._active_id;
    const cb = this._active_cb;
    this._busy = false;
    this._active_id = '';
    this._active_cb = null;
    Analytics.event('iap_finished', { id: id, ok: ok });
    this._finish(id, ok, cb);
  }

  // ================================================================ granting
  /** Applies the entitlement. Returns true when something new was granted. */
  _grant(product_id, p) {
    const had = this.is_owned(product_id);
    // C7.4: every purchase counts, before the early returns below (restores and
    // old buyers too): the offers module shows no offer after any purchase.
    if (Game.has_method('note_purchase')) {
      Game.call('note_purchase', product_id);
    }
    switch (product_id) {
      case 'vip_x2':
        if (Game.vip) {
          return false;
        }
        Game.set_vip(true);
        return true;
      case 'remove_ads':
        if (Game.remove_ads) {
          return false;
        }
        Game.set_remove_ads(true);
        return true;
      case 'sikke_small': {
        const token = str(dget(p, 'token', ''));
        if (token !== '' && dhas(this._ledger, token)) {
          return false;
        }
        const info = PRODUCTS[product_id];
        const qty = maxi(1, int(dget(p, 'quantity', 1)));
        Game.add_sikke(int(dget(info, 'sikke', 0)) * qty);
        Game.save_game();
        if (token !== '') {
          this._ledger[token] = int(Time.get_unix_time_from_system());
          this._save_ledger();
        }
        return true;
      }
      case STARTER:
        // Paid once per save and only after the tutorial (the offers
        // module); a silent restore of an owned pack pays nothing again.
        if (Game.has_method('grant_starter')) {
          Game.call('grant_starter');
        }
        // On disk before the store transaction is finalized (iOS does no
        // silent restore at launch), as for the other products.
        Game.save_game();
        return !had;
    }
    return false;
  }

  /** The starter pack is owned (offers module state; false without it). */
  _starter_owned() {
    if (!Game.has_method('system')) {
      return false;
    }
    const o = Game.call('system', 'offers');
    if (!(o instanceof GObject) || !('starter_owned' in o)) {
      return false;
    }
    return bool(o.get('starter_owned'));
  }

  _is_consumable(product_id) {
    return bool(dget(dget(PRODUCTS, product_id, {}), 'consumable', false));
  }

  _owns_any() {
    return Game.vip || Game.remove_ads || this._starter_owned();
  }

  _report_revenue(id, sid) {
    const info = this._backend.price_info(sid);
    const micros = int(dget(info, 'micros', 0));
    const currency = str(dget(info, 'currency', ''));
    if (micros > 0 && currency !== '') {
      // GameAnalytics wants the amount in cents (paise): micros / 10 000.
      Analytics.business_event(id, currency, int(roundf(micros / 10000.0)), 'store');
    }
  }

  _result(product_id, result) {
    if (OS.is_debug_build()) {
      print(fmt('[iap] result %s: %s', product_id, result));
    }
    this.purchase_result.emit(product_id, result);
  }

  _finish(product_id, ok, cb) {
    this.purchase_finished.emit(product_id, ok);
    if (callable_valid(cb)) {
      cb(ok);
    }
  }

  // ================================================================ watchdogs
  _process(_delta) {
    const now = this._now();
    const fg_dt = clampf(now - this._last_now, 0.0, 0.5);
    this._last_now = now;
    if (this._busy) {
      this._active_fg += fg_dt;
      if (this._active_fg > float(dget(this._cfg, 'purchase_timeout_s', 600.0))) {
        push_warning(fmt('[iap] %s: no answer from the store, giving up', this._active_id));
        Analytics.event('iap_timeout', { id: this._active_id });
        this._result(this._active_id, 'unavailable');
        this._end_active(false);
      }
    }
    if (this._restoring) {
      this._restore_fg += fg_dt;
      if (this._restore_fg > float(dget(this._cfg, 'restore_timeout_s', 30.0))) {
        push_warning('[iap] restore: no answer from the store');
        this._end_restore(false);
      }
    }
  }

  _notification(what) {
    if (what === NOTIFICATION_APPLICATION_RESUMED && this._backend !== null) {
      this._backend.on_app_resumed();
    }
  }

  _now() {
    return Time.get_ticks_msec() / 1000.0;
  }

  // ================================================================ ledger
  _load_ledger() {
    this._ledger = {};
    if (!FileAccess.file_exists(LEDGER_PATH)) {
      return;
    }
    const f = FileAccess.open(LEDGER_PATH, FileAccess.READ);
    if (f === null) {
      return;
    }
    const parsed = GDJSON.parse_string(f.get_as_text());
    if (is_dict(parsed) && is_dict(dget(parsed, 'granted'))) {
      this._ledger = parsed['granted'];
    }
  }

  _save_ledger() {
    if (Game.save_locked()) {
      return;
    }
    if (dsize(this._ledger) > LEDGER_MAX) {
      const keys = dkeys(this._ledger);
      keys.sort_custom((a, b) => int(this._ledger[a]) < int(this._ledger[b]));
      for (let i = 0; i < keys.size() - LEDGER_MAX; i++) {
        derase(this._ledger, keys[i]);
      }
    }
    const f = FileAccess.open(LEDGER_PATH, FileAccess.WRITE);
    if (f === null) {
      push_warning(fmt('[iap] ledger save failed (%s)', FileAccess.get_open_error()));
      return;
    }
    f.store_string(GDJSON.stringify({ v: 1, granted: this._ledger }));
    f.close();
  }

  // ================================================================ sdk test hooks
  /** --sdk-test only: replace the backend (no restore at start) and reset state. */
  _test_install_backend(b) {
    this._busy = false;
    this._active_id = '';
    this._active_cb = null;
    this._restoring = false;
    this._restore_cbs = [];
    this._reported = {};
    if (this._backend !== null) {
      this._backend.queue_free();
    }
    this._backend = b;
    this._backend.name = 'StoreBackendTest';
    this.add_child(this._backend);
    this._backend.products_updated.connect(() => { this.products_updated.emit(); });
    this._backend.purchase_update.connect(this.cb('_on_purchase_update'));
    this._backend.restore_done.connect(this.cb('_on_restore_done'));
    this._backend.finalize_done.connect(this.cb('_on_finalize_done'));
    const ids = [];
    const consumables = [];
    for (const id of dkeys(PRODUCTS)) {
      ids.append(str(this._store_ids[id]));
      if (this._is_consumable(id)) {
        consumables.append(str(this._store_ids[id]));
      }
    }
    this._backend.start(this._cfg, ids, consumables);
  }

  _test_ledger_has(token) {
    return dhas(this._ledger, token);
  }
}

export default IapAutoload;
