// Port of scripts/v3/core/night_watch.gd @ 393558f+ (17 Dec 2026, Stage 2, Godot 4.7.2). Keep in step.
//
// Module "watch" (8 Dec 2026, owner): the CHOWKIDAR, a night watchman
// bought in BUILD. Each level raises the time the dhaba keeps earning while
// the player is away (economy "offline": level 0 = cap_hours, level n =
// watch_hours[n - 1], cost watch_costs[n - 1] x the difficulty dial).
// Kept for good: a renovation or a move never resets it; only a wiped save
// does. Opens with the end of the tutorial. Empty lists in the economy
// switch it off (max_level 0: the BUILD row hides).
// Game delegates offline_cap_s / watch_state / buy_watch here and emits
// watch_changed(level).
// No class_name: Game loads this by path. Saved under save["sys"]["watch"]:
// {level}.
import {
  RefCounted, print, fmt, dget, is_dict, is_array, int, float, bool, mini, maxf, clampi, snappedf, str,
} from '../../../gd/index.js';
import { Analytics } from '../../autoload.js';

export class NightWatch extends RefCounted {
  game = null;
  level = 0;

  // ================================================================ module interface
  setup(g) {
    this.game = g;
  }

  save_dict() {
    return this.level > 0 ? { level: this.level } : {};
  }

  load_dict(d) {
    this.level = clampi(int(dget(d, 'level', 0)), 0, this.max_level());
  }

  reset() {
    this.level = 0;
  }

  // ================================================================ public (Game delegates here)
  /** Levels on sale (the shorter of the two economy lists). */
  max_level() {
    let n = mini(this._list('watch_hours').size(), this._list('watch_costs').size());
    // Year one, Stage 2 (owner 17 Dec, Stage 0 numbers): a year game's
    // CHOWKIDAR stops after economy year.watch_levels (2: 3 h, 4 h); the
    // junior partners add the rest.
    if (this.game !== null && this.game.has_method('year_on') && bool(this.game.call('year_on'))) {
      const e = this.game.get('eco');
      if (is_dict(e) && is_dict(dget(e, 'year', null))) {
        n = mini(n, int(dget(e['year'], 'watch_levels', n)));
      }
    }
    return n;
  }

  maxed() {
    return this.level >= this.max_level();
  }

  unlocked() {
    return this.game !== null && this.game.is_tutorial_done() && !this._visiting() && this.opens() === '';
  }

  /** Year one (17 Dec): the month that sells the next level while this month
   *  does not (watch_max), else "". */
  opens() {
    if (this.game === null || this.maxed() || !this.game.has_method('year_cap')) {
      return '';
    }
    if (int(this.game.year_cap('watch_max', 99)) > this.level) {
      return '';
    }
    const m = str(this.game.year_opens('watch_max', this.level + 1));
    return m !== '' ? m : 'LATER';
  }

  /** Hours the dhaba earns while away at `lv` (-1 = the current level). */
  cap_hours(lv = -1) {
    const n = clampi(lv < 0 ? this.level : lv, 0, this.max_level());
    const base = float(dget(this._odef(), 'cap_hours', 2.0));
    if (n <= 0) {
      return base;
    }
    return maxf(base, float(this._list('watch_hours')[n - 1]));
  }

  cap_s() {
    return this.cap_hours() * 3600.0;
  }

  /** The next level's price (0 when maxed). */
  cost() {
    if (this.maxed()) {
      return 0.0;
    }
    // (Stage 0: the year's month dial leaves the CHOWKIDAR alone)
    let mult = 1.0;
    if (this.game !== null) {
      mult = this.game.has_method('difficulty_base_mult') ? float(this.game.difficulty_base_mult())
        : float(this.game.difficulty_cost_mult());
    }
    return snappedf(float(this._list('watch_costs')[this.level]) * mult, 0.01);
  }

  /** {level, max, hours, next_hours, cost, unlocked, maxed, opens}. */
  state() {
    return { level: this.level, max: this.max_level(), hours: this.cap_hours(), next_hours: this.cap_hours(this.level + 1),
      cost: this.cost(), unlocked: this.unlocked(), maxed: this.maxed(), opens: this.opens() };
  }

  buy() {
    if (this.game === null || !this.unlocked() || this.maxed()) {
      return false;
    }
    const c = this.cost();
    if (!this.game.spend(c, 'watch')) {
      return false;
    }
    this.level += 1;
    Analytics.event('upgrade_bought', { id: 'watch', kind: 'watch', level: this.level, value: this.cap_hours(), cost: c });
    print(fmt('[watch] level %d: away limit %.1f h (cost %.2f)', this.level, this.cap_hours(), c));
    if (this.game.has_signal('watch_changed')) {
      this.game.emit_signal('watch_changed', this.level);
    }
    this.game.save_game();
    return true;
  }

  /** Debug / tests: the level outright (clamped), no cost. */
  debug_set(n) {
    this.level = clampi(n, 0, this.max_level());
    if (this.game !== null && this.game.has_signal('watch_changed')) {
      this.game.emit_signal('watch_changed', this.level);
    }
  }

  // ================================================================ helpers
  /** A friend's dhaba is on screen (visit mode): nothing is sold there. */
  _visiting() {
    return this.game !== null && this.game.has_method('visiting') && bool(this.game.call('visiting'));
  }

  _odef() {
    const e = this.game !== null ? this.game.get('eco') : null;
    if (is_dict(e)) {
      const o = dget(e, 'offline', null);
      if (is_dict(o)) {
        return o;
      }
    }
    return {};
  }

  _list(key) {
    const v = dget(this._odef(), key, null);
    return is_array(v) ? v : [];
  }
}
