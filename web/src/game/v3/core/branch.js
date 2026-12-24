// Port of scripts/v3/core/branch.gd @ 8ab45e1+ (23 Dec 2026, Stage 5, Godot 4.7.2). Keep in step.
//
// Module "branch" (Year one, Stage 5, 23 Dec 2026): the old dhaba on the
// first highway after the move to NH 48. Pinky stays behind and runs it as a
// branch (plan decision 4: an income line with its own galla and a card, not
// a second dhaba to walk around). Runs only in a year game. Economy
// year.branch: {share, send_s, manager, staff}.
//  - before_move() (Game._apply_move(), while the old dhaba still stands)
//    remembers what it took a minute: its takings and its hotel's pay.
//  - From then on the branch earns `share` of that a minute (x the VIP
//    multiplier, like every sale). The money lands in the branch's own galla
//    and Pinky sends it over every send_s seconds of play as a reward
//    ("branch"). per_min() also goes into the HUD rate and the away pay
//    (Game.rate_per_min / real_income_per_min), never into the reward rate.
//  - It never grows: the player's work is on NH 48 now.
//  - staff {counter: [names]}: who cooks at a counter on NH 48 now that the
//    manager stayed (Game.station_staff_name()); her worker record moves out
//    of the counter's list (module "staff").
// No class_name: Game loads this by path. Saved under save["sys"]["branch"]:
// {on, take, hotel, m, galla, paid}.
import { RefCounted, print, fmt, dget, is_dict, str, int, float, bool, maxf, clampi, snappedf } from '../../../gd/index.js';
import { Analytics } from '../../autoload.js';

const DEF = { share: 0.25, send_s: 30.0, manager: 'Pinky', staff: { chai: ['Sonu', 'Rinku', 'Meenu'] } };

export class Branch extends RefCounted {
  static DEF = DEF;

  game = null;
  on = false;
  take = 0.0;          // the old dhaba's takings a minute at the move (without VIP)
  hotel = 0.0;         // its hotel's pay a minute at the move
  since_m = 0;         // the year month of the move
  galla = 0.0;         // waiting in the branch's galla
  paid = 0.0;          // everything sent so far
  _t = 0.0;

  // ================================================================ module interface
  setup(g) {
    this.game = g;
  }

  save_dict() {
    if (!this.on) {
      return {};
    }
    return { on: true, take: this.take, hotel: this.hotel, m: this.since_m, galla: snappedf(this.galla, 0.01),
      paid: snappedf(this.paid, 0.01) };
  }

  load_dict(d) {
    this.on = bool(dget(d, 'on', false));
    this.take = maxf(0.0, float(dget(d, 'take', 0.0)));
    this.hotel = maxf(0.0, float(dget(d, 'hotel', 0.0)));
    this.since_m = int(dget(d, 'm', 0));
    this.galla = maxf(0.0, float(dget(d, 'galla', 0.0)));
    this.paid = maxf(0.0, float(dget(d, 'paid', 0.0)));
    this._t = 0.0;
  }

  reset() {
    this.on = false;
    this.take = 0.0;
    this.hotel = 0.0;
    this.since_m = 0;
    this.galla = 0.0;
    this.paid = 0.0;
    this._t = 0.0;
  }

  tick(delta) {
    if (!this.is_on() || !bool(this.game.get('_foreground'))) {
      return;
    }
    if (this.game.has_method('visiting') && bool(this.game.call('visiting'))) {
      return;
    }
    this.galla += this.per_min() * delta / 60.0;
    this._t += delta;
    if (this._t >= maxf(1.0, float(this._cfg('send_s')))) {
      this._t = 0.0;
      this._send();
    }
  }

  // ================================================================ public (Game delegates here)
  is_on() {
    return this.on && this._year();
  }

  /** The move to the next highway is about to reset the dhaba: what it takes a
   *  minute now is what the branch pays a share of. */
  before_move() {
    if (this.on || !this._year()) {
      return;
    }
    const h = float(this.game.call('hotel_per_min'));
    this.take = maxf(0.0, float(this.game.call('real_income_per_min')) - h) / this._vip();
    this.hotel = maxf(0.0, h);
    this.since_m = int(this.game.call('year_month'));
    this.galla = 0.0;
    this.paid = 0.0;
    this._t = 0.0;
    this.on = true;
    print(fmt('[branch] open: the old dhaba took %.2f a minute and its hotel %.2f; the branch pays %.2f', this.take, this.hotel,
      this.per_min()));
    Analytics.event('branch_open', { month: this.since_m, per_min: this.per_min() });
  }

  /** The branch's pay a minute. */
  per_min() {
    return this.is_on() ? float(this._cfg('share')) * (this.take + this.hotel) * this._vip() : 0.0;
  }

  manager() {
    return str(this._cfg('manager'));
  }

  /** The cook of slot `n` at counter `id` while the manager runs the branch
   *  ("" = the usual list). */
  cook_name(id, n) {
    if (!this.is_on() || this._home()) {
      return '';
    }
    const sv = this._cfg('staff');
    const names = is_dict(sv) ? dget(sv, id, []) : [];
    if (!Array.isArray(names) || names.length === 0) {
      return '';
    }
    return str(names[clampi(n, 0, names.length - 1)]);
  }

  /** {on, manager, share, per_min, galla, paid, since (month number)}. */
  state() {
    return { on: this.is_on(), manager: this.manager(), share: float(this._cfg('share')), per_min: this.per_min(),
      galla: this.galla, paid: this.paid, since: this.since_m };
  }

  /** Debug / tests: Pinky sends the galla now. */
  debug_send() {
    return this._send();
  }

  // ================================================================ inside
  _send() {
    const amt = this.galla;
    if (amt <= 0.0) {
      return 0.0;
    }
    this.galla = 0.0;
    this.paid += amt;
    this.game.add_reward(amt, 'branch');
    if (this.game.has_signal('branch_changed')) {
      this.game.emit_signal('branch_changed');
    }
    return amt;
  }

  _home() {
    return str(this.game.call('location_id')) === str(this.game.call('location_ids')[0]);
  }

  _year() {
    return this.game !== null && this.game.has_method('year_on') && bool(this.game.call('year_on'));
  }

  _vip() {
    if (!bool(this.game.get('vip'))) {
      return 1.0;
    }
    const e = this.game.get('eco');
    const inc = is_dict(e) ? dget(e, 'income', {}) : {};
    return is_dict(inc) ? maxf(1.0, float(dget(inc, 'vip_mult', 2.0))) : 2.0;
  }

  _cfg(key) {
    const e = this.game !== null ? this.game.eco : null;
    if (is_dict(e)) {
      const y = dget(e, 'year', null);
      if (is_dict(y) && is_dict(dget(y, 'branch', null)) && key in y['branch']) {
        return y['branch'][key];
      }
    }
    return DEF[key];
  }
}

export default Branch;
