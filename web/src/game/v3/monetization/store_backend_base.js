// Port of scripts/v3/monetization/store_backend_base.gd @ 4d42830 (Godot 4.7.2). Keep in step.
//
// Base class for the Iap facade's store backends (fake store, Google Play
// Billing, App Store). A backend only talks to one store; the facade
// (scripts/autoload/iap.gd) grants entitlements, guards against double
// grants and owns the callbacks. This base is also the "no store" backend:
// every purchase fails.
//
// purchase_update(p) carries one purchase as a Dictionary:
//   store_id: String     product id in the store
//   state: String        "purchased", "pending", "cancelled", "failed" or
//                        "already_owned"
//   source: String       "purchase" (this session's buy), "update" (an
//                        earlier pending one completed) or "restore"
//   token: String        Play purchase token / App Store transaction id
//   order_id: String
//   acknowledged: bool   Play: already acknowledged
//   error: String, code: int (failures)
//   reason: String       optional, failures: "unavailable" when the store /
//                        billing / item cannot be reached (else a plain
//                        failure); the UI words its message by it
// After a "purchased" update the facade grants, then calls finalize() (Play:
// consume or acknowledge; App Store: finish the transaction).
import { Node, call_deferred, dget, str } from '../../../gd/index.js';

const PURCHASED = 'purchased';
const PENDING = 'pending';
const CANCELLED = 'cancelled';
const FAILED = 'failed';
const ALREADY_OWNED = 'already_owned';

export class StoreBackendBase extends Node {
  static PURCHASED = PURCHASED;
  static PENDING = PENDING;
  static CANCELLED = CANCELLED;
  static FAILED = FAILED;
  static ALREADY_OWNED = ALREADY_OWNED;

  cfg = {};
  store_ids = [];
  consumable_ids = [];

  constructor() {
    super();
    //   products_updated
    //   purchase_update(p: Dictionary)
    //   restore_done(ok: bool)
    //   finalize_done(token: String, ok: bool)
    this.add_signals('products_updated', 'purchase_update', 'restore_done', 'finalize_done');
  }

  backend_name() {
    return 'none';
  }

  start(config, ids, consumables) {
    this.cfg = config;
    this.store_ids = ids;
    this.consumable_ids = consumables;
  }

  is_ready() {
    return false;
  }

  /** Localized price from the store ("" until products are loaded). */
  price_label(_store_id) {
    return '';
  }

  /** {"micros": int, "currency": "INR"} or {} (for revenue analytics). */
  price_info(_store_id) {
    return {};
  }

  purchase(store_id) {
    call_deferred((...a) => this.purchase_update.emit(...a), {
      store_id: store_id, state: FAILED, source: 'purchase',
      error: 'store unavailable', code: -1, reason: 'unavailable',
    });
  }

  /** Re-reads owned purchases: one purchase_update per owned item, then
   *  restore_done(ok). */
  restore() {
    call_deferred((...a) => this.restore_done.emit(...a), false);
  }

  finalize(p, _consumable) {
    call_deferred((...a) => this.finalize_done.emit(...a), str(dget(p, 'token', '')), false);
  }

  /** Apple requires a visible "Restore purchases" button. */
  needs_restore_button() {
    return false;
  }

  /** May the facade restore at launch without the user asking? (StoreKit's
   *  restore can ask for the Apple ID password, so App Store says no.) */
  silent_restore_allowed() {
    return true;
  }

  on_app_resumed() {
  }

  status() {
    return { backend: this.backend_name(), ready: this.is_ready() };
  }
}

export default StoreBackendBase;
