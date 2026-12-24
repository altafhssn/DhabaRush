// Port of scripts/v3/core/recipe_stars.gd @ 6463124+ (17 Dec 2026, Stage 3, Godot 4.7.2). Keep in step.
//
// Module "stars" (Year one, Stage 3, 17 Dec 2026; owner: "simple stars"):
// recipe stars, the 3 Nov content plan's X3.1-X3.5 without Izzat and without
// the set bonus. They run only in a year game, from the first month whose
// data holds stars: true (September), and stay on (Game.year_stars_on()).
// Every dish on the menu has a track: serves counted from the moment stars
// switched on (a snapshot of Game.dish_counts, "base", so the months before
// do not land as a lump of stars on the first day), plus the salaam's gift
// serves ("bonus"). A star at each of economy year.stars.tiers serves x the
// counter's factor (station_mult) x the dish's menu slot factor (slot_mult),
// rounded. Each star adds pct (1 %) to that dish's price (Game.dish_price and
// Game.price_mean read dish_mult()). Tracks are kept per full dish id; the
// move to another highway (Stage 5) will need them per menu slot (X3.1).
// A new star: Game.star_earned(dish id, stars) and rate_changed (prices
// moved); the HUD shows a toast. Checked every CHECK_S s.
// The salaam's star (gift()): the next star of the least-starred dish on the
// menu, filled with bonus serves.
// No class_name: Game loads this by path. Saved under save["sys"]["stars"]:
// {on, base {dish: count}, bonus {dish: serves}, seen {dish: stars}}.
import {
  RefCounted, print, fmt, dget, dhas, dkeys, ddup, dempty, is_dict, str, int, float, bool, mini, maxi, roundf,
} from '../../../gd/index.js';
import { Analytics } from '../../autoload.js';

const CHECK_S = 1.0;
const DEF = {
  tiers: [40, 100, 200, 400, 650, 950, 1300, 1700, 2200, 2800],
  station_mult: {chai: 1.0, lassi: 1.15, tandoor: 0.9, kadai: 1.05},
  slot_mult: [0.85, 1.0, 1.15, 1.35], pct: 0.01, salaam_day: 4,
};

export class RecipeStars extends RefCounted {
  static CHECK_S = CHECK_S;
  static DEF = DEF;

  game = null;
  on = false;          // stars switched on for this save (the snapshot is taken)
  base = {};           // dish id -> Game.dish_counts when stars switched on
  bonus = {};          // dish id -> extra serves (the salaam's stars)
  seen = {};           // dish id -> stars already announced
  _t = 0.0;

  // ================================================================ module interface
  setup(g) {
    this.game = g;
  }

  save_dict() {
    if (!this.on) {
      return {};
    }
    return {on: true, base: ddup(this.base), bonus: ddup(this.bonus), seen: ddup(this.seen)};
  }

  load_dict(d) {
    this.on = bool(dget(d, 'on', false));
    this.base = RecipeStars._ints(dget(d, 'base', {}));
    this.bonus = RecipeStars._ints(dget(d, 'bonus', {}));
    this.seen = RecipeStars._ints(dget(d, 'seen', {}));
    this._t = 0.0;
  }

  reset() {
    this.on = false;
    this.base = {};
    this.bonus = {};
    this.seen = {};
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
    this._check_new();
  }

  /** Stage 5: the move to the next highway changes every menu. The dish in slot k
   *  of a counter takes over the serves and stars of the old menu's slot k. */
  on_promoted(kind) {
    if (kind !== 'move' || !this.on || this.game === null) {
      return;
    }
    const done = this.game.get('_locations_done');
    if (done.length === 0) {
      return;
    }
    const dc = this.game.get('dish_counts');
    const nb = {};
    const nx = {};
    const ns = {};
    let kept = 0;
    for (const sid of this.game.station_ids()) {
      const id = str(sid);
      const old = this.game.call('location_dish_ids', str(done[done.length - 1]), id);
      const cur = this.game.dish_ids(id);
      for (let k = 0; k < mini(old.length, cur.length); k++) {
        const a = str(old[k]);
        const b = str(cur[k]);
        nb[b] = is_dict(dc) ? int(dget(dc, b, 0)) : 0;
        const n = this._serves(a);
        if (n > 0) {
          nx[b] = n;
        }
        if (int(dget(this.seen, a, 0)) > 0) {
          ns[b] = int(this.seen[a]);
          kept += int(this.seen[a]);
        }
      }
    }
    this.base = nb;
    this.bonus = nx;
    this.seen = ns;
    print(fmt('[stars] the move keeps %d stars by menu place', kept));
  }

  // ================================================================ public (Game delegates here)
  /** A dish's stars (0 while off). Read from the once-a-second count (seen):
   *  prices read this on every sale and every rate sample. */
  stars_of(dish) {
    if (!this.on || !this._live()) {
      return 0;
    }
    return int(dget(this.seen, dish, 0));
  }

  /** A dish's stars counted from its serves now. */
  _count(dish) {
    const n = this._serves(dish);
    let out = 0;
    for (const t of this._tiers(dish)) {
      if (n >= int(t)) {
        out += 1;
      }
    }
    return out;
  }

  /** x the dish's price for its stars. */
  dish_mult(dish) {
    const n = this.stars_of(dish);
    return n > 0 ? 1.0 + float(this._cfg('pct')) * float(n) : 1.0;
  }

  /** Some unlocked dish of counter `id` has a star. */
  any(id) {
    if (!this.on || dempty(this.seen) || !this._live()) {
      return false;
    }
    for (let k = 0; k < int(this.game.dishes_unlocked(id)); k++) {
      if (int(dget(this.seen, str(this.game.dish_at(id, k)), 0)) > 0) {
        return true;
      }
    }
    return false;
  }

  /** {stars, max, have (serves so far), next_at (serves for the next star; 0 at
   *  the last), on}. */
  dish_state(dish) {
    const ts = this._tiers(dish);
    const live = this.on && this._live();
    const n = live ? this._count(dish) : 0;
    return {on: live, stars: n, max: ts.length, have: this.on ? this._serves(dish) : 0,
      next_at: n < ts.length ? int(ts[n]) : 0};
  }

  /** Every star earned so far. */
  total() {
    if (!this._live() || !this.on) {
      return 0;
    }
    let out = 0;
    // (every dish of the menus: after a move the locked places keep theirs)
    for (const sid of this.game.station_ids()) {
      for (const d of this.game.dish_ids(str(sid))) {
        out += this.stars_of(str(d));
      }
    }
    return out;
  }

  /** The salaam's star: bonus serves fill the next star of the least-starred
   *  dish on the menu (unlocked, on a built counter). Returns that dish's name
   *  ("" = none: stars off, or every dish has every star). */
  gift() {
    if (!this._live() || !this.on) {
      return '';
    }
    let best = '';
    let best_n = 1000;
    for (const sid of this.game.station_ids()) {
      const id = str(sid);
      if (!this.game.is_built(id)) {
        continue;
      }
      for (let k = 0; k < int(this.game.dishes_unlocked(id)); k++) {
        const dish = str(this.game.dish_at(id, k));
        const n = this._count(dish);
        if (n < this._tiers(dish).length && n < best_n) {
          best_n = n;
          best = dish;
        }
      }
    }
    if (best === '') {
      return '';
    }
    const need = int(this._tiers(best)[best_n]) - this._serves(best);
    this.bonus[best] = int(dget(this.bonus, best, 0)) + maxi(0, need);
    print(fmt('[stars] salaam star: %s (+%d serves)', best, need));
    this._check_new();
    this.game.request_save();
    return str(this.game.dish_name(best.get_slice('.', 0), best));
  }

  // ================================================================ inside
  _live() {
    return this.game !== null && this.game.has_method('year_stars_on') && bool(this.game.call('year_stars_on'));
  }

  _switch_on() {
    this.on = true;
    this.base = {};
    const dc = this.game.dish_counts;
    if (is_dict(dc)) {
      for (const k of dkeys(dc)) {
        this.base[str(k)] = int(dc[k]);
      }
    }
    this.bonus = {};
    this.seen = {};
    print(fmt('[stars] recipe stars on (%d dishes counted from now)', dkeys(this.base).length));
    Analytics.event('stars_on', {month: int(this.game.year_month())});
    this.game.request_save();
  }

  _check_new() {
    let moved = false;
    for (const d of this._dishes()) {
      const dish = str(d);
      const n = this._count(dish);
      if (n > int(dget(this.seen, dish, 0))) {
        this.seen[dish] = n;
        moved = true;
        print(fmt('[stars] %s star %d', dish, n));
        Analytics.event('recipe_star', {dish: dish, stars: n});
        if (this.game.has_signal('star_earned')) {
          this.game.emit_signal('star_earned', dish, n);
        }
      }
    }
    if (moved) {
      if (this.game.has_signal('rate_changed') && this.game.has_method('rate_per_min')) {
        this.game.emit_signal('rate_changed', this.game.call('rate_per_min'));
      }
      this.game.request_save();
    }
  }

  /** Every dish with a track: the current menus' unlocked dishes. */
  _dishes() {
    const out = [];
    for (const sid of this.game.station_ids()) {
      const id = str(sid);
      for (let k = 0; k < int(this.game.dishes_unlocked(id)); k++) {
        const dish = str(this.game.dish_at(id, k));
        if (dish !== '' && !out.includes(dish)) {
          out.push(dish);
        }
      }
    }
    return out;
  }

  _serves(dish) {
    const dc = this.game.dish_counts;
    const have = is_dict(dc) ? int(dget(dc, dish, 0)) : 0;
    return maxi(0, have - int(dget(this.base, dish, 0))) + int(dget(this.bonus, dish, 0));
  }

  /** The dish's tiers: year.stars.tiers x its counter's factor x its slot's factor. */
  _tiers(dish) {
    const sid = dish.get_slice('.', 0);
    const sm = this._cfg('station_mult');
    let f = is_dict(sm) ? float(dget(sm, sid, 1.0)) : 1.0;
    const slots = this._cfg('slot_mult');
    const k = int(this.game.dish_index(sid, dish));
    if (Array.isArray(slots) && k >= 0 && k < slots.length) {
      f *= float(slots[k]);
    }
    const out = [];
    const tv = this._cfg('tiers');
    for (const t of (Array.isArray(tv) ? tv : DEF.tiers)) {
      out.push(maxi(1, int(roundf(float(t) * f))));
    }
    return out;
  }

  _cfg(key) {
    const e = this.game !== null ? this.game.eco : null;
    if (is_dict(e)) {
      const y = dget(e, 'year', null);
      if (is_dict(y) && is_dict(dget(y, 'stars', null)) && dhas(y['stars'], key)) {
        return y['stars'][key];
      }
    }
    return DEF[key];
  }

  static _ints(v) {
    const out = {};
    if (is_dict(v)) {
      for (const k of dkeys(v)) {
        out[str(k)] = int(v[k]);
      }
    }
    return out;
  }
}
