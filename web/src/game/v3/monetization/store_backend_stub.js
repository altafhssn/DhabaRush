// Port of scripts/v3/monetization/store_backend_stub.gd @ 4d42830 (Godot 4.7.2). Keep in step.
//
// Fake store for desktop / editor runs and debug builds without a store
// plugin. As in v0.3: debug builds buy everything after `delay_s`, release
// builds fail. The public vars let the --sdk-test harness drive every path.
// (On the web this is the store backend: MonetizationConfig.platform() is "desktop".)
import { OS, Time, call_deferred, fmt, dget, dhas, derase, dkeys, dsize, ddup, str } from '../../../gd/index.js';
import { StoreBackendBase } from './store_backend_base.js';

const { PURCHASED, PENDING, CANCELLED, FAILED, ALREADY_OWNED } = StoreBackendBase;

export class StoreBackendStub extends StoreBackendBase {
  // One-shot result for the next purchase: "" (default), or one of PURCHASED,
  // PENDING, CANCELLED, FAILED, ALREADY_OWNED.
  next_result = '';
  // >= 0: a PENDING purchase completes (source "update") after this many s.
  pending_completes_after = -1.0;
  // Non-consumables the "account" owns (restore reports them).
  owned = [];
  delay_s = 0.5;
  restore_ok = true;
  // The next purchase never answers (exercises the facade's watchdog).
  hang_next = false;
  prices = {};          // store_id -> localized label
  // Act like a store that needs a visible Restore button (App Store), for
  // the Settings button on desktop (tests, screenshots).
  restore_button = false;
  finalized = [];       // [{token, consumable}] in call order

  _ready_flag = false;
  _n = 0;
  _unconsumed = {};     // token -> store_id

  backend_name() {
    return 'stub';
  }

  start(config, ids, consumables) {
    super.start(config, ids, consumables);
    this._ready_flag = true;
    call_deferred(() => this.products_updated.emit());
  }

  is_ready() {
    return this._ready_flag;
  }

  price_label(store_id) {
    return str(dget(this.prices, store_id, ''));
  }

  price_info(store_id) {
    if (dhas(this.prices, store_id)) {
      return { micros: 0, currency: 'INR' };
    }
    return {};
  }

  purchase(store_id) {
    if (this.hang_next) {
      this.hang_next = false;
      return;
    }
    let result = this.next_result;
    this.next_result = '';
    if (result === '') {
      result = OS.is_debug_build() ? PURCHASED : FAILED;
    }
    this._n += 1;
    const token = fmt('stub-token-%d-%d', Time.get_ticks_msec(), this._n);
    const p = {
      store_id: store_id, state: result, source: 'purchase', token: token,
      order_id: fmt('STUB.%d', this._n), acknowledged: false, error: '', code: 0,
    };
    switch (result) {
      case FAILED:
        p['error'] = 'stub: purchase failed';
        p['code'] = 6;
        break;
      case CANCELLED:
        p['error'] = 'stub: cancelled by user';
        p['code'] = 1;
        break;
      case ALREADY_OWNED:
        p['code'] = 7;
        break;
    }
    this._after(this.delay_s, () => {
      if (result === PURCHASED) {
        this._own(store_id, token);
      }
      this.purchase_update.emit(p);
      if (result === PENDING && this.pending_completes_after >= 0.0) {
        const done = ddup(p);
        done['state'] = PURCHASED;
        done['source'] = 'update';
        this._after(this.pending_completes_after, () => {
          this._own(store_id, token);
          this.purchase_update.emit(done);
        });
      }
    });
  }

  _own(store_id, token) {
    if (this.consumable_ids.has(store_id)) {
      this._unconsumed[token] = store_id;
    } else if (!this.owned.has(store_id)) {
      this.owned.append(store_id);
    }
  }

  needs_restore_button() {
    return this.restore_button;
  }

  restore() {
    this._after(this.delay_s, () => {
      if (this.restore_ok) {
        for (const id of this.owned) {
          this.purchase_update.emit({
            store_id: id, state: PURCHASED, source: 'restore',
            token: 'stub-owned-' + id, order_id: '', acknowledged: true,
          });
        }
        for (const token of dkeys(this._unconsumed)) {
          this.purchase_update.emit({
            store_id: this._unconsumed[token], state: PURCHASED, source: 'restore',
            token: token, order_id: '', acknowledged: false,
          });
        }
      }
      this.restore_done.emit(this.restore_ok);
    });
  }

  finalize(p, consumable) {
    const token = str(dget(p, 'token', ''));
    this.finalized.append({ token: token, consumable: consumable });
    if (consumable) {
      derase(this._unconsumed, token);
    }
    this._after(0.0, () => this.finalize_done.emit(token, true));
  }

  _after(seconds, f) {
    if (seconds <= 0.0 || !this.is_inside_tree()) {
      call_deferred(f);
      return;
    }
    // Game time (scaled by --speed), like the v0.3 stub.
    this.get_tree().create_timer(seconds, true).timeout.connect(f);
  }

  status() {
    const s = super.status();
    s['owned'] = this.owned;
    s['unconsumed'] = dsize(this._unconsumed);
    return s;
  }
}

export default StoreBackendStub;
