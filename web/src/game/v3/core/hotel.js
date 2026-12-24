// Port of scripts/v3/core/hotel.gd @ c53206d+ (22 Dec 2026, Stage 4, Godot 4.7.2). Keep in step.
//
// Module "hotel" (Year one, Stage 4, 22 Dec 2026; owner: "simple 3D rooms"):
// the highway hotel, a small storey of rooms behind the rooftop sign. Runs
// only in a year game, after the Family Dhaba, from the first month whose
// data holds hotel: true (November; module "year" hotel_ok()). Numbers in
// economy year.hotel (the Stage 0 paper test, tools/sim/year1/tuned.json):
//  - OPEN: cost x the price multiplier (Game.fame_mult()) x year.promo_cost
//    .hotel; it comes with rooms_start rooms at level 1.
//  - a room: room_costs[n - rooms_start] for room n + 1; a room's level L ->
//    L + 1: level_cost_base x level_cost_growth^(L - 1); both x the price
//    multiplier x the month's dial. Rooms up to the month's rooms_max (and
//    year.hotel.rooms_max), levels up to level_max. A room's look (the 3D
//    model) changes at each of `looks` (levels 1, 3, 5).
//  - a night: guests = guests_per_tpm x Game.travellers_per_min(), filling
//    the best rooms first (a part guest pays part of the next room); a room
//    at level L pays rate_base x rate_growth^(L - 1) x the price multiplier.
//    A night is one day cycle (daynight cycle_s, 600 s); the pay lands at
//    dawn (Game.day_phase wraps past 0) as a reward ("hotel"), and
//    Game.hotel_paid(amount, guests) fires for the toast. per_min() goes into
//    the HUD rate and the away pay (Game.rate_per_min / real_income_per_min),
//    never into the reward rate.
// No class_name: Game loads this by path. Saved under save["sys"]["hotel"]:
// {open, rooms [levels], paid}.
import {
  RefCounted, OS, print, fmt, dget, is_dict, str, int, float, bool, maxi, mini, maxf, clampi, floorf, roundf, pow, log,
  snappedf,
} from '../../../gd/index.js';
import { Analytics } from '../../autoload.js';

const DEF = {
  cost: 3000.0, rooms_start: 1, rooms_max: 4, room_costs: [13000.0, 20000.0, 32000.0],
  level_cost_base: 2000.0, level_cost_growth: 1.6, level_max: 5, rate_base: 600.0,
  rate_growth: 1.5, guests_per_tpm: 0.35, looks: [1, 3, 5],
};
const CHECK_S = 0.5;

export class Hotel extends RefCounted {
  static DEF = DEF;
  static CHECK_S = CHECK_S;

  game = null;
  opened = false;
  rooms = [];          // one level per room
  paid = 0.0;          // everything the hotel has paid so far
  _last_phase = -1.0;
  _t = 0.0;

  // ================================================================ module interface
  setup(g) {
    this.game = g;
  }

  save_dict() {
    if (!this.opened) {
      return {};
    }
    return {open: true, rooms: this.rooms.slice(), paid: snappedf(this.paid, 0.01)};
  }

  load_dict(d) {
    this.opened = bool(dget(d, 'open', false));
    this.rooms = [];
    const rv = dget(d, 'rooms', []);
    if (Array.isArray(rv)) {
      for (const v of rv) {
        this.rooms.push(clampi(int(v), 1, int(this._cfg('level_max'))));
      }
    }
    if (this.opened && this.rooms.length === 0) {
      for (let i = 0; i < int(this._cfg('rooms_start')); i++) {
        this.rooms.push(1);
      }
    }
    this.paid = float(dget(d, 'paid', 0.0));
    this._last_phase = -1.0;
  }

  reset() {
    this.opened = false;
    this.rooms = [];
    this.paid = 0.0;
    this._last_phase = -1.0;
  }

  /** Stage 5: the old hotel stays behind with the old dhaba. */
  on_promoted(kind) {
    if (kind === 'move' && this._year()) {
      if (this.opened) {
        print(fmt('[hotel] the old hotel stays with the old dhaba (%d rooms)', this.rooms.length));
      }
      this.reset();
    }
  }

  tick(delta) {
    this._t += delta;
    if (this._t < CHECK_S) {
      return;
    }
    this._t = 0.0;
    if (!this.opened || this.game === null || !this._year()) {
      return;
    }
    if (this.game.has_method('visiting') && bool(this.game.call('visiting'))) {
      return;
    }
    const ph = float(this.game.day_phase);
    if (this._last_phase >= 0.0 && ph < this._last_phase - 0.5) {
      this._pay_night();
    }
    this._last_phase = ph;
  }

  // ================================================================ public (Game delegates here)
  /** The hotel can be seen and bought this month (open or not). */
  available() {
    return this.game !== null && this.game.has_method('year_on') && bool(this.game.call('year_on'))
        && int(this.game.renovations()) > 0 && bool(this.game.call('year_hotel_ok'));
  }

  is_open() {
    return this.opened;
  }

  room_count() {
    return this.opened ? this.rooms.length : 0;
  }

  open_cost() {
    return Hotel._nice(float(this._cfg('cost')) * this._mult() * float(this.game.call('year_promo_cost', 'hotel')));
  }

  /** Opens the hotel; false when not available, already open or not affordable. */
  open_hotel() {
    if (this.opened || !this.available()) {
      return false;
    }
    const c = this.open_cost();
    if (!this.game.spend(c, 'hotel')) {
      return false;
    }
    this.opened = true;
    this.rooms = [];
    for (let i = 0; i < int(this._cfg('rooms_start')); i++) {
      this.rooms.push(1);
    }
    this._last_phase = float(this.game.day_phase);
    print(fmt('[hotel] opened: %.2f, %d room(s)', c, this.rooms.length));
    Analytics.event('hotel_open', {cost: c, month: int(this.game.year_month())});
    this._changed();
    return true;
  }

  /** Rooms allowed now (the month's rooms_max, at most year.hotel.rooms_max). */
  rooms_max() {
    return int(this.game.call('year_cap', 'rooms_max', int(this._cfg('rooms_max'))));
  }

  room_cost() {
    const k = this.rooms.length - int(this._cfg('rooms_start'));
    const costs = Array.isArray(this._cfg('room_costs')) ? this._cfg('room_costs') : [0.0];
    const c = float(costs[clampi(k, 0, costs.length - 1)]) * pow(1.5, maxf(0.0, float(k - costs.length + 1)));
    return Hotel._nice(c * this._mult() * this._dial());
  }

  buy_room() {
    if (!this.opened || this.rooms.length >= this.rooms_max()) {
      return false;
    }
    const c = this.room_cost();
    if (!this.game.spend(c, 'hotel_room')) {
      return false;
    }
    this.rooms.push(1);
    print(fmt('[hotel] room %d bought: %.2f', this.rooms.length, c));
    Analytics.event('hotel_room', {rooms: this.rooms.length, cost: c});
    this._changed();
    return true;
  }

  level_cost(i) {
    if (i < 0 || i >= this.rooms.length) {
      return 0.0;
    }
    const lv = int(this.rooms[i]);
    return Hotel._nice(float(this._cfg('level_cost_base')) * pow(float(this._cfg('level_cost_growth')), float(lv - 1))
        * this._mult() * this._dial());
  }

  level_maxed(i) {
    return i < 0 || i >= this.rooms.length || int(this.rooms[i]) >= int(this._cfg('level_max'));
  }

  buy_level(i) {
    if (!this.opened || this.level_maxed(i)) {
      return false;
    }
    const c = this.level_cost(i);
    if (!this.game.spend(c, 'hotel_level')) {
      return false;
    }
    this.rooms[i] = int(this.rooms[i]) + 1;
    print(fmt('[hotel] room %d to level %d: %.2f', i + 1, int(this.rooms[i]), c));
    this._changed();
    return true;
  }

  /** The look (1..3) of a room at level `lv`. */
  look_of(lv) {
    const lk = Array.isArray(this._cfg('looks')) ? this._cfg('looks') : [1, 3, 5];
    let out = 1;
    for (let k = 0; k < lk.length; k++) {
      if (lv >= int(lk[k])) {
        out = k + 1;
      }
    }
    return out;
  }

  room_rate(lv) {
    return float(this._cfg('rate_base')) * pow(float(this._cfg('rate_growth')), float(lv - 1)) * this._mult();
  }

  /** Tonight's guests (a fraction counts as a part guest). */
  guests() {
    return float(this._cfg('guests_per_tpm')) * float(this.game.travellers_per_min());
  }

  /** What tonight's guests will pay (best rooms first). */
  night_income() {
    if (!this.opened || this.rooms.length === 0) {
      return 0.0;
    }
    const rates = this.rooms.map((lv) => this.room_rate(int(lv)));
    rates.sort((a, b) => b - a);
    const g = this.guests();
    const full = mini(rates.length, int(Math.floor(g)));
    let inc = 0.0;
    for (let k = 0; k < full; k++) {
      inc += float(rates[k]);
    }
    if (full < rates.length) {
      inc += float(rates[full]) * (g - float(full));
    }
    return inc;
  }

  /** The hotel's pay a minute (a night is one day cycle). */
  per_min() {
    return this.opened && this._year() ? this.night_income() * 60.0 / this._night_s() : 0.0;
  }

  /** {available, open, cost, rooms [{level, look, maxed, cost, rate}], rooms_max,
   *  room_cost, guests, night_income, per_min, paid, night_s, level_max}. */
  state() {
    const rs = [];
    for (let i = 0; i < this.rooms.length; i++) {
      rs.push({level: int(this.rooms[i]), look: this.look_of(int(this.rooms[i])), maxed: this.level_maxed(i),
        cost: this.level_cost(i), rate: this.room_rate(int(this.rooms[i]))});
    }
    return {available: this.available(), open: this.opened, cost: this.open_cost(), rooms: rs, rooms_max: this.rooms_max(),
      room_cost: this.opened && this.rooms.length < this.rooms_max() ? this.room_cost() : 0.0, guests: this.guests(),
      night_income: this.night_income(), per_min: this.per_min(), paid: this.paid, night_s: this._night_s(),
      level_max: int(this._cfg('level_max'))};
  }

  /** Debug / tests: dawn now (the night's pay lands). */
  debug_dawn() {
    return this._pay_night();
  }

  // ================================================================ inside
  _pay_night() {
    const amt = this.night_income();
    if (amt <= 0.0) {
      return 0.0;
    }
    const g = Math.min(this.guests(), this.rooms.length);
    this.paid += amt;
    this.game.add_reward(amt, 'hotel');
    print(fmt('[hotel] dawn: %.1f guests paid %.2f', g, amt));
    if (this.game.has_signal('hotel_paid')) {
      this.game.emit_signal('hotel_paid', amt, g);
    }
    this.game.request_save();
    return amt;
  }

  _year() {
    return this.game.has_method('year_on') && bool(this.game.call('year_on'));
  }

  _changed() {
    if (this.game.has_signal('hotel_changed')) {
      this.game.emit_signal('hotel_changed');
    }
    if (this.game.has_signal('rate_changed') && this.game.has_method('rate_per_min')) {
      this.game.emit_signal('rate_changed', this.game.call('rate_per_min'));
    }
    this.game.save_game();
  }

  _mult() {
    return maxf(0.01, float(this.game.fame_mult()));
  }

  _dial() {
    return maxf(0.01, float(this.game.call('year_dial')));
  }

  _night_s() {
    const cfg = this.game.has_method('daynight_cfg') ? this.game.call('daynight_cfg') : {};
    return maxf(60.0, is_dict(cfg) ? float(dget(cfg, 'cycle_s', 600.0)) : 600.0);
  }

  _cfg(key) {
    const e = this.game !== null ? this.game.eco : null;
    if (is_dict(e)) {
      const y = dget(e, 'year', null);
      if (is_dict(y) && is_dict(dget(y, 'hotel', null))) {
        // (Stage 5: year.hotel.at.<location id> may replace any number for that highway)
        const h = y['hotel'];
        const at = dget(h, 'at', null);
        if (is_dict(at) && this.game.has_method('location_id')) {
          const here = dget(at, str(this.game.call('location_id')), null);
          if (is_dict(here) && key in here) {
            return here[key];
          }
        }
        if (key in h) {
          return h[key];
        }
      }
    }
    return DEF[key];
  }

  /** = Game._nice: rounds to 2 significant figures (1234 -> 1200). */
  static _nice(v) {
    if (v <= 0.0) {
      return 0.0;
    }
    const mag = pow(10.0, floorf(log(v) / log(10.0)) - 1.0);
    return roundf(v / mag) * mag;
  }
}
