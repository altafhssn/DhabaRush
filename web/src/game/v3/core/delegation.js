// Port of scripts/v3/core/delegation.gd @ 4d42830 (Godot 4.7.2). Keep in step.
//
// W1-SYSTEMS, module "delegation" (plan 2.1 / 2.2; C6.5 earned delegation):
// after delegation.munshi_claims.claims_needed task claims (20), Munshi-ji
// claims a finished task card by himself delay_s (4 s) after it finishes,
// with the usual reward (Game.claim_task) and the signal
// task_auto_claimed(slot, reward) for the HUD's CLAIM burst. The chest stays
// a player tap (never opened here); the ad bubble stays a player choice.
// STAFF > WAITERS shows the progress and an ON/OFF toggle (default ON).
// Never sold; kept through promotions. Only once the tutorial is done and
// while no dialogue is open (Refs.dialogue.is_open(), by name).
// No class_name: Game loads this by path. Saved under
// save["sys"]["delegation"]: {munshi_claims: {unlocked, on}}.
import {
  RefCounted, print, fmt, dget, dhas, derase, dclear, dempty, is_dict, is_instance_valid, int, float, bool,
  mini, maxi,
} from '../../../gd/index.js';
import { Analytics } from '../../autoload.js';

const KEY = 'munshi_claims';
// Defaults of economy "delegation.munshi_claims".
const DEF = { claims_needed: 20, delay_s: 4.0 };

export class Delegation extends RefCounted {
  static KEY = KEY;
  static DEF = DEF;

  game = null;

  _unlocked = false;
  _on = true;
  // slot -> {"task": the finished card's Dictionary, "t": seconds it has been done}
  _timers = new Map();

  // ================================================================ module interface (plan 2.2)
  setup(g) {
    this.game = g;
  }

  save_dict() {
    if (!this._unlocked && this._on) {
      return {};
    }
    return { [KEY]: { unlocked: this._unlocked, on: this._on } };
  }

  load_dict(d) {
    const m = dget(d, KEY, {});
    const md = is_dict(m) ? m : {};
    this._unlocked = bool(dget(md, 'unlocked', false));
    this._on = bool(dget(md, 'on', true));
    dclear(this._timers);
  }

  reset() {
    this._unlocked = false;
    this._on = true;
    dclear(this._timers);
  }

  tick(delta) {
    if (this.game === null) {
      return;
    }
    if (!this._unlocked) {
      this._check_unlock();
      return;
    }
    if (!this._on || !this.game.is_tutorial_done()) {
      dclear(this._timers);
      return;
    }
    if (this._dialogue_open()) {
      return;
    }
    const tasks = this.game.get('tasks');
    if (!Array.isArray(tasks)) {
      return;
    }
    const arr = tasks;
    const delay = float(this._cfg('delay_s'));
    for (let i = 0; i < arr.size(); i++) {
      const tv = arr[i];
      if (!is_dict(tv) || !bool(dget(tv, 'done', false))) {
        derase(this._timers, i);
        continue;
      }
      let e = dget(this._timers, i, {});
      if (dempty(e) || e['task'] !== tv) {   // is_same(): the same Dictionary instance
        e = { task: tv, t: 0.0 };
        this._timers.set(i, e);
      }
      e['t'] = float(e['t']) + delta;
      if (float(e['t']) >= delay) {
        derase(this._timers, i);
        this._auto_claim(i);
        return;   // one claim a frame: the claim refills the slot
      }
    }
  }

  on_launch() {
    if (!this._unlocked) {
      this._check_unlock();
    }
  }

  on_resume(_away_s) {
  }

  /** Kept through promotions (the task cards are refilled: restart the timers). */
  on_promoted(_kind) {
    dclear(this._timers);
  }

  // ================================================================ public (Game delegates here)
  /** {unlocked, on, progress (claims so far, up to needed), needed}; {} for an
   *  unknown key. */
  state(key = KEY) {
    if (key !== KEY) {
      return {};
    }
    const need = this._needed();
    return { unlocked: this._unlocked, on: this._on, progress: mini(this._claims(), need), needed: need };
  }

  /** Unlocked and switched on. */
  is_on(key = KEY) {
    return key === KEY && this._unlocked && this._on;
  }

  /** The STAFF toggle (ON by default). */
  set_on(key, on) {
    if (key !== KEY) {
      return;
    }
    this._on = on;
    dclear(this._timers);
    this._emit('delegation_changed', [KEY]);
    Analytics.event('delegation_toggle', { on: on });
    if (this.game !== null) {
      this.game.request_save();
    }
    print(fmt('[delegation] %s %s', KEY, on ? 'on' : 'off'));
  }

  // ================================================================ helpers
  _check_unlock() {
    if (this._unlocked || this._claims() < this._needed()) {
      return;
    }
    this._unlocked = true;
    dclear(this._timers);
    this._emit('delegation_changed', [KEY]);
    Analytics.event('delegation_unlocked', { id: KEY });
    this.game.request_save();
    print(fmt('[delegation] %s unlocked (claims %d)', KEY, this._claims()));
  }

  _auto_claim(slot) {
    const before = this._claims();
    const reward = float(this.game.claim_task(slot));
    if (this._claims() <= before) {
      return;
    }
    this._emit('task_auto_claimed', [slot, reward]);
    print(fmt('[delegation] auto-claim slot %d +%.2f', slot, reward));
  }

  _claims() {
    const v = this.game !== null ? this.game.get('claims_total') : null;
    return v !== null ? int(v) : 0;
  }

  _needed() {
    return maxi(1, int(this._cfg('claims_needed')));
  }

  _dialogue_open() {
    const refs = this.game.is_inside_tree() ? this.game.get_node_or_null('/root/Refs') : null;
    if (refs === null) {
      return false;
    }
    const d = refs.get('dialogue');
    if (!is_instance_valid(d)) {
      return false;
    }
    const o = d;
    return o.has_method('is_open') && bool(o.call('is_open'));
  }

  _emit(sig, args) {
    if (this.game !== null && this.game.has_signal(sig)) {
      this.game.callv('emit_signal', [sig].concat(args));
    }
  }

  _cfg(key) {
    const e = this.game !== null ? this.game.get('eco') : null;
    if (is_dict(e)) {
      const dv = dget(e, 'delegation', null);
      if (is_dict(dv)) {
        const m = dget(dv, KEY, null);
        if (is_dict(m) && dhas(m, key)) {
          return m[key];
        }
      }
    }
    return DEF[key];
  }
}

export default Delegation;
