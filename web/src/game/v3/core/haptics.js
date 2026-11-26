// Port of scripts/v3/core/haptics.gd @ 4d42830 (Godot 4.7.2). Keep in step.
//
// Haptics (feel sprint, 2026-10-26). Short phone vibrations on the moments
// that matter, driven only by Game signals, so no UI file needs a call:
//  - LIGHT  (12 ms, amplitude 0.35): a tap that spent money. Any drop of
//    Game.cash or Game.sikke counts, because Game.spend() is only called by
//    purchases: LEVEL UP, HIRE, SPEED, BUILD, galla, waiter and table buys.
//    Taps that spend nothing (close, tabs, toggles) do not vibrate.
//  - MEDIUM (20 ms, 0.55): money arriving without a tap (Munshi-ji's top-up
//    before a purchase he walks you through).
//  - STRONG (35 ms, 0.85): a claim (task card, chest, wall-ad reward,
//    offline COLLECT) or a finished build.
//  - CELEBRATE: a dish unlock (a level milestone): STRONG, then a second
//    28 ms beat CELEBRATE_GAP s later.
// Requests made in the same frame merge (the strongest wins), and a pulse no
// stronger than one fired less than MIN_GAP s ago is dropped. Holding
// LEVEL UP repeats at 6 taps a second (0.167 s apart), so every tap still
// ticks.
// The player's switch is Settings > VIBRATION: Sfx.vibration_on, saved as
// "vibration" in user://settings.json (default on). Off mobile (desktop,
// editor) nothing vibrates; pulses are still counted for tests and, with the
// debug flag --haptics-log, printed as "[haptics] <kind> <ms>ms".
// Android needs the VIBRATE permission (export_presets.cfg sets
// permissions/vibrate=true). Fx creates this node as its child.
// (On the web: OS.has_feature("mobile") is true on phones and tablets, and
// Input.vibrate_handheld uses navigator.vibrate where the browser has it.)
import { Node, OS, Input, print, fmt, str, int, float, clampi } from '../../../gd/index.js';
import { Game, Sfx } from '../../autoload.js';

const LIGHT = 0;
const MEDIUM = 1;
const STRONG = 2;
const CELEBRATE = 3;
const NAMES = ['light', 'medium', 'strong', 'celebrate'];
// [duration ms, amplitude 0..1] per kind (CELEBRATE's first beat = STRONG).
const PULSE = [[12, 0.35], [20, 0.55], [35, 0.85], [35, 0.85]];
const CELEBRATE_SECOND = [28, 0.7];
const CELEBRATE_GAP = 0.11;
const MIN_GAP = 0.06;
// Cash changes during loading (the save, an economy migration) are not
// purchases: drops are ignored until this long after _ready.
const SETTLE_S = 1.5;
const MEDIUM_SOURCES = ['munshi_gift'];
const STRONG_SOURCES = ['task', 'chest', 'wall_ad', 'offline'];

export class Haptics extends Node {
  static LIGHT = LIGHT;
  static MEDIUM = MEDIUM;
  static STRONG = STRONG;
  static CELEBRATE = CELEBRATE;
  static NAMES = NAMES;
  static PULSE = PULSE;
  static CELEBRATE_SECOND = CELEBRATE_SECOND;
  static CELEBRATE_GAP = CELEBRATE_GAP;
  static MIN_GAP = MIN_GAP;
  static SETTLE_S = SETTLE_S;
  static MEDIUM_SOURCES = MEDIUM_SOURCES;
  static STRONG_SOURCES = STRONG_SOURCES;

  /** Pulses fired per kind since start (tests and the probe read these). */
  fired = [0, 0, 0, 0];

  _log = false;
  _age = 0.0;
  _last_cash = 0.0;
  _last_sikke = 0;
  _pending = -1;
  _last_kind = -1;
  _last_t = -99.0;
  _second_t = -1.0;

  _ready() {
    this.name = 'Haptics';
    this.process_mode = Node.PROCESS_MODE_ALWAYS;
    this._log = OS.is_debug_build() && OS.get_cmdline_user_args().has('--haptics-log');   // lint-ok: dict-has (an Array)
    this._last_cash = Game.cash;
    this._last_sikke = Game.sikke;
    Game.cash_changed.connect(this.cb('_on_cash'));
    Game.sikke_changed.connect(this.cb('_on_sikke'));
    Game.task_claimed.connect(this.cb('_on_task_claimed'));
    Game.menu_unlocked.connect(this.cb('_on_menu_unlocked'));
    Game.building_built.connect(this.cb('_on_built'));
    Game.reward_added.connect(this.cb('_on_reward'));
    this.set_process(true);
  }

  /** The player's switch (Settings > VIBRATION). */
  enabled() {
    return Sfx.vibration_on;
  }

  /** Asks for a pulse of `kind`; it fires at the end of this frame (requests
   *  in one frame merge, the strongest wins). */
  request(kind) {
    kind = clampi(kind, LIGHT, CELEBRATE);
    if (kind > this._pending) {
      if (this._pending < 0) {
        this.call_deferred('_flush');
      }
      this._pending = kind;
    }
  }

  /** One confirming tick (Settings: VIBRATION switched on). */
  confirm() {
    this.request(MEDIUM);
  }

  _process(delta) {
    this._age += delta;
    if (this._second_t >= 0.0) {
      this._second_t -= delta;
      if (this._second_t < 0.0) {
        this._vibrate(int(CELEBRATE_SECOND[0]), float(CELEBRATE_SECOND[1]), 'celebrate+');
      }
    }
  }

  _flush() {
    const kind = this._pending;
    this._pending = -1;
    if (kind < 0 || !this.enabled()) {
      return;
    }
    const now = this._age;
    if (now - this._last_t < MIN_GAP && kind <= this._last_kind) {
      return;
    }
    this._last_t = now;
    this._last_kind = kind;
    this.fired[kind] += 1;
    const p = PULSE[kind];
    this._vibrate(int(p[0]), float(p[1]), str(NAMES[kind]));
    if (kind === CELEBRATE) {
      this._second_t = CELEBRATE_GAP;
    }
  }

  _vibrate(ms, amplitude, what) {
    if (this._log) {
      print(fmt('[haptics] %s %dms', what, ms));
    }
    if (OS.has_feature('mobile')) {
      Input.vibrate_handheld(ms, amplitude);
    }
  }

  // ================================================================ Game hooks
  _on_cash(c) {
    if (c < this._last_cash - 0.0001 && this._age >= SETTLE_S) {
      this.request(LIGHT);
    }
    this._last_cash = c;
  }

  _on_sikke(n) {
    if (n < this._last_sikke && this._age >= SETTLE_S) {
      this.request(LIGHT);
    }
    this._last_sikke = n;
  }

  _on_task_claimed(_slot = 0, _reward = 0.0) {
    this.request(STRONG);
  }

  _on_menu_unlocked(_station_id = '', _dish_id = '') {
    this.request(CELEBRATE);
  }

  _on_built(_id = '') {
    this.request(STRONG);
  }

  _on_reward(_amount = 0.0, source = '') {
    if (STRONG_SOURCES.has(source)) {
      this.request(STRONG);
    } else if (MEDIUM_SOURCES.has(source)) {
      this.request(MEDIUM);
    }
  }
}

export default Haptics;
