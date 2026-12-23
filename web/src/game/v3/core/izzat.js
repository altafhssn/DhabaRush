// Port of scripts/v3/core/izzat.gd @ c53206d+ (22 Dec 2026, Stage 4, Godot 4.7.2). Keep in step.
//
// Module "izzat" (Year one, Stage 4, 22 Dec 2026; owner: "small perks"):
// Izzat stars, "respect on the highway" (content-10h X2.1, cut down). They
// run only in a year game, from the first month whose data holds izzat: true
// (December), and stay on. Earned (economy year.izzat):
//  - each festival step claimed: step_izzat[k] (1 / 2 / 3), through
//    on_event_step(k) (module "event");
//  - each month's books closed: month_izzat (3), through on_month_closed();
//  - each recipe star: star_izzat (1), counted from the stars module's total.
// On the day Izzat opens, every month already closed and every star already
// earned is paid once (the back pay), so there is something to spend at once.
// Never sold, never lost. Spent on three perks, 3 levels each (costs[L]):
//  cooks   x (1 + cook_pct x L) on the counters' cooking speed,
//  waiters x (1 + waiter_pct x L) on the waiters' speed,
//  prices  x (1 + price_pct x L) on every price (through Game.income_mult()).
// No class_name: Game loads this by path. Saved under save["sys"]["izzat"]:
// {on, pts, earned, perks {id: level}, stars_paid}.
import {
  RefCounted, OS, print, fmt, dget, dkeys, ddup, is_dict, str, int, float, bool, maxi, clampi, roundf,
} from '../../../gd/index.js';
import { Analytics } from '../../autoload.js';

const PERKS = ['cooks', 'waiters', 'prices'];
const DEF = {step_izzat: [1, 2, 3], month_izzat: 3, star_izzat: 1, costs: [10, 20, 40],
  cook_pct: 0.04, waiter_pct: 0.04, price_pct: 0.03};
const CHECK_S = 1.0;
const PCT_KEY = {cooks: 'cook_pct', waiters: 'waiter_pct', prices: 'price_pct'};

export class Izzat extends RefCounted {
  static PERKS = PERKS;
  static DEF = DEF;
  static CHECK_S = CHECK_S;

  game = null;
  on = false;
  pts = 0;             // Izzat to spend
  earned = 0;          // Izzat ever earned
  perks = {};          // perk id -> level
  stars_paid = 0;      // recipe stars already paid for
  _t = 0.0;

  // ================================================================ module interface
  setup(g) {
    this.game = g;
  }

  save_dict() {
    if (!this.on) {
      return {};
    }
    return {on: true, pts: this.pts, earned: this.earned, perks: ddup(this.perks), stars_paid: this.stars_paid};
  }

  load_dict(d) {
    this.on = bool(dget(d, 'on', false));
    this.pts = maxi(0, int(dget(d, 'pts', 0)));
    this.earned = maxi(this.pts, int(dget(d, 'earned', this.pts)));
    this.perks = {};
    const pv = dget(d, 'perks', {});
    if (is_dict(pv)) {
      for (const k of dkeys(pv)) {
        if (PERKS.includes(str(k))) {
          this.perks[str(k)] = clampi(int(pv[k]), 0, this._costs().length);
        }
      }
    }
    this.stars_paid = maxi(0, int(dget(d, 'stars_paid', 0)));
    this._t = 0.0;
  }

  reset() {
    this.on = false;
    this.pts = 0;
    this.earned = 0;
    this.perks = {};
    this.stars_paid = 0;
    this._t = 0.0;
  }

  tick(delta) {
    this._t += delta;
    if (this._t < CHECK_S) {
      return;
    }
    this._t = 0.0;
    if (this.game === null || !this._live()) {
      return;
    }
    if (!this.on) {
      this._switch_on();
      return;
    }
    const st = this._stars();
    if (st > this.stars_paid) {
      this._earn((st - this.stars_paid) * int(this._cfg('star_izzat')), 'star');
      this.stars_paid = st;
    }
  }

  // ================================================================ public (Game delegates here)
  is_on() {
    return this.on && this._live();
  }

  /** A festival step k (0-based) was claimed. */
  on_event_step(k) {
    if (!this.is_on()) {
      return;
    }
    const arr = Array.isArray(this._cfg('step_izzat')) ? this._cfg('step_izzat') : [1, 2, 3];
    this._earn(int(arr[clampi(k, 0, arr.length - 1)]), 'festival');
  }

  /** A month's books were closed. */
  on_month_closed() {
    if (this.is_on()) {
      this._earn(int(this._cfg('month_izzat')), 'month');
    }
  }

  level(id) {
    return this.is_on() ? int(dget(this.perks, id, 0)) : 0;
  }

  /** The perk's next level's cost (0 = maxed). */
  cost(id) {
    const c = this._costs();
    const lv = int(dget(this.perks, id, 0));
    return lv < c.length ? int(c[lv]) : 0;
  }

  buy(id) {
    if (!this.is_on() || !PERKS.includes(id)) {
      return false;
    }
    const c = this.cost(id);
    if (c <= 0 || this.pts < c) {
      return false;
    }
    this.pts -= c;
    this.perks[id] = int(dget(this.perks, id, 0)) + 1;
    print(fmt('[izzat] %s to level %d (%d Izzat, %d left)', id, int(this.perks[id]), c, this.pts));
    Analytics.event('izzat_perk', {perk: id, level: int(this.perks[id]), cost: c});
    this._changed();
    if (this.game.has_signal('rate_changed') && this.game.has_method('rate_per_min')) {
      this.game.emit_signal('rate_changed', this.game.call('rate_per_min'));
    }
    return true;
  }

  /** x on a cook's speed (cooks), a waiter's speed (waiters) or prices (prices). */
  mult(id) {
    const lv = this.level(id);
    if (lv <= 0) {
      return 1.0;
    }
    return 1.0 + float(this._cfg(PCT_KEY[id] || 'price_pct')) * float(lv);
  }

  /** {on, pts, earned, perks [{id, level, max, cost, can, pct}]}. */
  state() {
    const ps = [];
    for (const id of PERKS) {
      ps.push({id: id, level: this.level(id), max: this._costs().length, cost: this.cost(id),
        can: this.is_on() && this.cost(id) > 0 && this.pts >= this.cost(id), pct: float(this._cfg(PCT_KEY[id]))});
    }
    return {on: this.is_on(), pts: this.pts, earned: this.earned, perks: ps};
  }

  /** Debug / tests. */
  debug_add(n) {
    this._earn(n, 'debug');
  }

  // ================================================================ inside
  _live() {
    return this.game !== null && this.game.has_method('year_flag_on') && bool(this.game.call('year_flag_on', 'izzat'));
  }

  _switch_on() {
    this.on = true;
    const ys = this.game.call('system', 'year');
    const closed = ys != null && Array.isArray(ys.history) ? ys.history.length : 0;
    this.stars_paid = this._stars();
    const back = closed * int(this._cfg('month_izzat')) + this.stars_paid * int(this._cfg('star_izzat'));
    print(fmt('[izzat] Izzat opens: back pay %d (%d months, %d stars)', back, closed, this.stars_paid));
    Analytics.event('izzat_on', {back: back});
    this._earn(back, 'back');
  }

  _earn(n, why) {
    if (n <= 0) {
      return;
    }
    this.pts += n;
    this.earned += n;
    if (OS.is_debug_build()) {
      print(fmt('[izzat] +%d (%s) = %d', n, why, this.pts));
    }
    this._changed();
  }

  _stars() {
    return this.game.has_method('stars_total') ? int(this.game.call('stars_total')) : 0;
  }

  _costs() {
    const c = this._cfg('costs');
    return Array.isArray(c) ? c : DEF.costs;
  }

  _changed() {
    if (this.game.has_signal('izzat_changed')) {
      this.game.emit_signal('izzat_changed');
    }
    this.game.request_save();
  }

  _cfg(key) {
    const e = this.game !== null ? this.game.eco : null;
    if (is_dict(e)) {
      const y = dget(e, 'year', null);
      if (is_dict(y) && is_dict(dget(y, 'izzat', null)) && key in y['izzat']) {
        return y['izzat'][key];
      }
    }
    return DEF[key];
  }
}
