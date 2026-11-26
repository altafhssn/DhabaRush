// Port of scripts/v3/monetization/ad_backend_stub.gd @ 4d42830 (Godot 4.7.2). Keep in step.
//
// Fake ads for desktop / editor runs and debug builds without AdMob: the v0.3
// stub behaviour (every rewarded video "plays" for FAKE seconds and pays).
// The public vars below let the --sdk-test harness drive every path.
// (On the web this is the ad backend: MonetizationConfig.platform() is "desktop".)
import { call_deferred, callable_valid, dget, dhas, derase, dkeys, int } from '../../../gd/index.js';
import { AdBackendBase } from './ad_backend_base.js';

export class AdBackendStub extends AdBackendBase {
  // "not_required", "obtained" (form shown, user agrees), "denied" (form shown,
  // user declines), "hang" (UMP never answers).
  consent_mode = 'not_required';
  privacy_required = false;
  // --sdk-test: pretend Google's consent flow is at this stage
  // (consent_flow_stage(): "update", "form_load", "form_shown" ...).
  consent_stage = '';
  // Seconds a fake load takes (0 = loaded immediately, as in v0.3).
  load_delay_s = 0.0;
  // The next N loads fail with "no_fill".
  fail_loads = 0;
  // "hang": loads never answer (exercises the facade's load timeout).
  load_mode = 'fill';
  // "reward" (watch to the end), "skip" (closed early), "fail" (failed to
  // show), "hang" (never answers; exercises the facade's watchdog).
  show_mode = 'reward';
  show_seconds = 1.0;
  loads_requested = 0;
  loads_by_kind = {};   // kind -> count
  shows_requested = 0;
  privacy_forms_shown = 0;

  _ready_flag = false;
  _can_request = false;
  _loaded = {};   // kind -> true

  backend_name() {
    return 'stub';
  }

  start(config) {
    this.cfg = config;
    switch (this.consent_mode) {
      case 'hang':
        return;
      case 'denied':
        call_deferred(this.cb('_finish_consent'), false);
        break;
      default:
        call_deferred(this.cb('_finish_consent'), true);
    }
  }

  _finish_consent(can) {
    this._can_request = can;
    this.consent_changed.emit(can);
    this._ready_flag = can;
    this.ready_changed.emit(can);
  }

  is_ready() {
    return this._ready_flag;
  }

  can_request_ads() {
    return this._can_request;
  }

  is_loaded(kind) {
    return dhas(this._loaded, kind);
  }

  load_ad(kind, _unit_id) {
    this.loads_requested += 1;
    this.loads_by_kind[kind] = int(dget(this.loads_by_kind, kind, 0)) + 1;
    if (this.load_mode === 'hang') {
      return;
    }
    if (this.fail_loads > 0) {
      this.fail_loads -= 1;
      this._after(this.load_delay_s, () => {
        this.load_finished.emit(kind, false, { reason: 'no_fill', code: 3, message: 'stub: no fill' });
      });
      return;
    }
    if (this.load_delay_s <= 0.0) {
      this._loaded[kind] = true;
      this.load_finished.emit(kind, true, {});
      return;
    }
    this._after(this.load_delay_s, () => {
      this._loaded[kind] = true;
      this.load_finished.emit(kind, true, {});
    });
  }

  show_ad(kind, _placement) {
    this.shows_requested += 1;
    if (!dhas(this._loaded, kind)) {
      this._after(0.0, () => {
        this.show_event.emit(kind, 'failed', { reason: 'not_loaded', message: 'stub: nothing loaded' });
      });
      return;
    }
    derase(this._loaded, kind);
    switch (this.show_mode) {
      case 'hang':
        return;
      case 'fail':
        this._after(0.0, () => {
          this.show_event.emit(kind, 'failed', { reason: 'internal_error', message: 'stub: failed to show' });
        });
        return;
    }
    this._after(0.0, () => {
      this.show_event.emit(kind, 'showed', {});
      this.show_event.emit(kind, 'impression', {});
    });
    const secs = this.show_mode === 'reward' ? this.show_seconds : this.show_seconds * 0.5;
    const mode = this.show_mode;
    this._after(secs, () => {
      if (mode === 'reward' && kind === AdBackendBase.KIND_REWARDED) {
        this.show_event.emit(kind, 'reward', { amount: 1, type: 'stub' });
      }
      this.show_event.emit(kind, 'closed', {});
    });
  }

  discard(kind) {
    derase(this._loaded, kind);
  }

  consent_missing() {
    return this.consent_mode === 'denied';
  }

  privacy_options_required() {
    return this.privacy_required;
  }

  /** A silent UMP ("hang") stays at "update", like the AdMob backend. */
  consent_flow_stage() {
    if (this.consent_stage !== '') {
      return this.consent_stage;
    }
    return this.consent_mode === 'hang' ? 'update' : '';
  }

  show_privacy_options(cb) {
    this.privacy_forms_shown += 1;
    this._after(0.1, () => {
      if (callable_valid(cb)) {
        cb(true);
      }
    });
  }

  _after(seconds, f) {
    if (seconds <= 0.0) {
      call_deferred(f);
      return;
    }
    // Game time (scaled by --speed), like the v0.3 stub.
    this.get_tree().create_timer(seconds, true).timeout.connect(f);
  }

  status() {
    const s = super.status();
    s['consent_mode'] = this.consent_mode;
    s['loaded'] = dkeys(this._loaded);
    return s;
  }
}

export default AdBackendStub;
