// Port of scripts/v3/core/daily_special.gd @ 4d42830 (Godot 4.7.2). Keep in step.
//
// W1-SYSTEMS, module "special" (plan 2.1 / 2.2; C6.2 Aaj ka special): one
// unlocked dish of a built counter sells at special.mult (x2) for
// special.hours (24 h) from the pick. Picked only at a launch or a resume
// (never by the tick), once the tutorial is done, never on the local
// calendar day the tutorial was finished, and again at the first launch or
// resume after it expires. The pick is deterministic from the local date:
// among the dishes whose share of the expected bill (order share x price /
// the sum, x w_k x dish_eff.x) is within [share_min, share_max], else the
// smallest share when it is at most fallback_max (W1-FIX-core: the plan's
// early envelope, 3.1 "~8-22 %"; a dish worth 47 % or 100 % of the bill
// would double that much of it), else none until the next launch or resume;
// index = abs(hash(date)) % count.
// Off in debug runs with user args unless they hold --special or --date
// (plan open question 4); --special=none disables it (debug builds only).
// A saved special that ends more than special.hours ahead of the clock
// (picked while the clock was ahead) counts as expired (W4-FIX-core).
// Game delegates special_dish / special_mult / special_state /
// mark_special_announced / debug_set_special here (W1-CORE).
// No class_name: Game loads this by path. Saved under save["sys"]["special"]:
// {tut_day, dish, until, announced}.
import {
  RefCounted, OS, Time, print, fmt, dget, dhas, dempty, is_dict, str, int, float, bool, mini, absi, roundf,
  snappedf, hash,
} from '../../../gd/index.js';
import { Analytics } from '../../autoload.js';

// Defaults of economy "special" (used when the economy has no block).
// fallback_max (W1-FIX-core): the largest share the "else the smallest
// share" fallback may double (plan 3.1: early ~8-22 %).
const DEF = { mult: 2.0, hours: 24.0, share_min: 0.03, share_max: 0.15, showcase_tickets: 8, fallback_max: 0.22 };
// Seconds between the tick's expiry checks.
const CHECK_S = 1.0;

export class DailySpecial extends RefCounted {
  static DEF = DEF;
  static CHECK_S = CHECK_S;

  game = null;

  // Local date (YYYY-MM-DD) the tutorial was finished; "" = unknown (an old
  // save that finished it before this version: counts as an earlier day).
  tut_day = '';
  until = 0;              // unix seconds the special ends
  announced = false;      // the return announcement was shown
  _dish = '';             // full dish id ("lassi.mango_lassi"); "" = none
  _active = false;
  _mult = 2.0;
  _pin = -1;              // debug_now(): pinned unix time (-1 = the clock)
  _args_allow = true;     // a debug run's user args allow it
  _args_none = false;     // --special=none
  _debug_allow = false;   // debug_now / debug_set were used
  _saw_undone = false;    // this process saw the tutorial not done
  _launched = false;
  _check_t = 0.0;
  _said_off = false;

  // ================================================================ module interface (plan 2.2)
  setup(g) {
    this.game = g;
    const args = OS.get_cmdline_user_args();
    this._args_allow = args.is_empty();
    for (const a of args) {
      if (a.begins_with('--special') || a.begins_with('--date')) {
        this._args_allow = true;
      }
      if (a === '--special=none') {
        this._args_none = true;
      }
    }
    this._mult = float(this._cfg('mult'));
  }

  save_dict() {
    if (this.tut_day === '' && this._dish === '' && this.until === 0 && !this.announced) {
      return {};
    }
    return { tut_day: this.tut_day, dish: this._dish, until: this.until, announced: this.announced };
  }

  load_dict(d) {
    this.tut_day = str(dget(d, 'tut_day', ''));
    this._dish = str(dget(d, 'dish', ''));
    this.until = int(dget(d, 'until', 0));
    this.announced = bool(dget(d, 'announced', false));
    this._refresh_active();
  }

  /** A fresh game (wipe): no special, the tutorial day unknown until it ends. */
  reset() {
    this.tut_day = '';
    this._dish = '';
    this.until = 0;
    this.announced = false;
    if (this._launched) {
      this._saw_undone = true;
    }
    this._refresh_active();
  }

  tick(delta) {
    if (this.game === null) {
      return;
    }
    if (!this.game.is_tutorial_done()) {
      this._saw_undone = true;
    } else if (this.tut_day === '' && this._saw_undone) {
      // The first frame this process sees the tutorial done.
      this.tut_day = DailySpecial._date_key(this._now());
      this.game.request_save();
      print(fmt('[special] tutorial day %s', this.tut_day));
    }
    this._check_t += delta;
    if (this._check_t >= CHECK_S) {
      this._check_t = 0.0;
      const was = this._active;
      this._refresh_active();
      if (was !== this._active) {
        this._emit_changed();
      }
    }
  }

  on_launch() {
    this._launched = true;
    if (this.game !== null && !this.game.is_tutorial_done()) {
      this._saw_undone = true;
    }
    this._pick('launch');
  }

  on_resume(_away_s) {
    this._pick('resume');
  }

  /** A move to a new highway drops the special (its dish may not exist there);
   *  the next launch or resume picks again. A renovation keeps it. */
  on_promoted(kind) {
    if (kind !== 'move') {
      return;
    }
    this._dish = '';
    this.until = 0;
    this.announced = false;
    this._refresh_active();
    this._emit_changed();
    if (this.game !== null) {
      this.game.request_save();
    }
    print('[special] dropped: move');
  }

  // ================================================================ public (Game delegates here)
  /** The active special's full dish id, "" when none. */
  dish() {
    return this._active ? this._dish : '';
  }

  /** special.mult for the active special's dish, else 1.0 (cheap: per ticket). */
  mult(dish_id) {
    return this._active && dish_id === this._dish ? this._mult : 1.0;
  }

  /** {dish ("" when none), until (unix), announced, active, tut_day}. */
  state() {
    return { dish: this.dish(), until: this.until, announced: this.announced, active: this._active, tut_day: this.tut_day };
  }

  /** The return announcement was shown (Game also starts the showcase). */
  mark_announced() {
    if (this._dish === '') {
      return;
    }
    this.announced = true;
    if (this.game !== null) {
      this.game.request_save();
    }
    print(fmt('[special] announced %s', this._dish));
  }

  /** Debug: `dish_id` becomes today's special now (24 h), when it is an
   *  unlocked dish of a built counter; otherwise ignored (false). */
  debug_set(dish_id) {
    if (this.game === null) {
      return false;
    }
    const i = dish_id.find('.');
    const sid = i > 0 ? dish_id.substr(0, i) : '';
    if (sid === '' || !this.game.is_built(sid) || !this.game.dish_ids(sid).has(dish_id) || !this.game.dish_unlocked(sid, dish_id)) {
      print(fmt('[special] debug dish %s not on the menu: ignored', dish_id));
      return false;
    }
    this._debug_allow = true;
    this._set_special(dish_id, this._share_of(dish_id), 'debug');
    return true;
  }

  /** Debug/tests: pin the clock at `unix` (<= 0 unpins). Counts as --date
   *  (the special is allowed in this debug run). */
  debug_now(unix) {
    this._pin = unix > 0 ? unix : -1;
    this._debug_allow = true;
    this._refresh_active();
  }

  // ================================================================ pick
  _pick(why) {
    if (this.game === null) {
      return;
    }
    this._refresh_active();
    if (!this._allowed()) {
      if (!this._said_off) {
        this._said_off = true;
        print(fmt('[special] none: off (%s)', this._args_none ? '--special=none' : 'debug run with flags'));
      }
      return;
    }
    if (!this.game.is_tutorial_done()) {
      print('[special] none: tutorial');
      return;
    }
    const now = this._now();
    if (this._dish !== '' && this.until - now > this._span()) {
      // W4-FIX-core: picked while the clock was ahead; drop it, and the normal
      // pick below chooses a fresh 24 h special (or none).
      print(fmt('[special] dropped: clock moved back (%s ends %s)', this._dish, DailySpecial._iso(this.until)));
      this._dish = '';
      this.until = 0;
      this.announced = false;
      this._refresh_active();
      this._emit_changed();
      this.game.request_save();
    }
    if (this._dish !== '' && now < this.until) {
      print(fmt('[special] today %s x%.2f until %s (%s)', this._dish, this._mult, DailySpecial._iso(this.until), why));
      return;
    }
    const today = DailySpecial._date_key(now);
    if (this.tut_day !== '' && today === this.tut_day) {
      print(fmt('[special] none: tutorial day %s', today));
      return;
    }
    const cands = this._shares();
    if (cands.is_empty()) {
      print('[special] none: no dish');
      return;
    }
    const lo = float(this._cfg('share_min'));
    const hi = float(this._cfg('share_max'));
    const pool = [];
    let smallest = {};
    for (const cv of cands) {
      const c = cv;
      const sh = float(c['share']);
      if (sh >= lo - 0.000001 && sh <= hi + 0.000001) {
        pool.append(c);
      }
      if (dempty(smallest) || sh < float(smallest['share'])) {
        smallest = c;
      }
    }
    if (pool.is_empty()) {
      // W1-FIX-core: the fallback never doubles more than fallback_max of the
      // bill (two one-dish counters: 47 %; NH 48 chai only: 100 %). No pick:
      // the next launch or resume tries again (more counters, more dishes).
      if (float(smallest['share']) > float(this._cfg('fallback_max')) + 0.000001) {
        print(fmt('[special] none: no dish in band (smallest %s %.3f)', str(smallest['dish']), float(smallest['share'])));
        return;
      }
      pool.append(smallest);
    }
    const c2 = pool[absi(hash(today)) % pool.size()];
    this._set_special(str(c2['dish']), float(c2['share']), why);
  }

  _set_special(dish_id, share, why) {
    this._dish = dish_id;
    this.until = this._now() + this._span();
    this.announced = false;
    this._refresh_active();
    this._emit_changed();
    Analytics.event('daily_special', { dish: dish_id, share: snappedf(share, 0.001) });
    this.game.request_save();
    print(fmt('[special] today %s x%.2f until %s (%s, share %.3f)', dish_id, this._mult, DailySpecial._iso(this.until), why, share));
  }

  /** Every unlocked dish of a built counter with its share of the expected
   *  bill, in station then menu order: [{dish, station, share}]. */
  _shares() {
    const out = [];
    const built = this.game.built_station_ids();
    let total = 0.0;
    for (const id of built) {
      total += float(this.game.order_share(id)) * float(this.game.price(id));
    }
    if (total <= 0.0) {
      return out;
    }
    for (const id of built) {
      const sp = float(this.game.order_share(id)) * float(this.game.price(id)) / total;
      if (sp <= 0.0) {
        continue;
      }
      const ids = this.game.dish_ids(id);
      if (ids.is_empty()) {
        continue;
      }
      const w = this.game.menu_weights(id);
      const n = mini(mini(int(this.game.dishes_unlocked(id)), ids.size()), w.size());
      for (let k = 0; k < n; k++) {
        const d = str(ids[k]);
        const eff = this.game.dish_eff(id, d);
        out.append({ dish: d, station: id, share: sp * w[k] * eff.x });
      }
    }
    return out;
  }

  _share_of(dish_id) {
    for (const cv of this._shares()) {
      if (str(cv['dish']) === dish_id) {
        return float(cv['share']);
      }
    }
    return 0.0;
  }

  // ================================================================ helpers
  /** W4-FIX-core: a special whose end lies more than `hours` ahead was picked
   *  while the clock was ahead (later corrected or set back): it counts as
   *  expired, so it never lasts longer than 24 h of the clock. */
  _refresh_active() {
    this._mult = float(this._cfg('mult'));
    const now = this._now();
    this._active = this.game !== null && this._dish !== '' && this._allowed() && this.game.is_tutorial_done()
      && now < this.until && this.until - now <= this._span();
  }

  /** special.hours in seconds (the special's length from the pick). */
  _span() {
    return int(roundf(float(this._cfg('hours')) * 3600.0));
  }

  /** W4-FIX-core: the release check comes first, so --special=none (like every
   *  other module flag, plan 2.7 "Debug builds only") counts only in debug builds. */
  _allowed() {
    if (!OS.is_debug_build()) {
      return true;
    }
    if (this._args_none) {
      return false;
    }
    return this._args_allow || this._debug_allow;
  }

  _emit_changed() {
    if (this.game !== null && this.game.has_signal('special_changed')) {
      this.game.emit_signal('special_changed', this.dish());
    }
  }

  _cfg(key) {
    const e = this.game !== null ? this.game.get('eco') : null;
    if (is_dict(e)) {
      const s = dget(e, 'special', null);
      if (is_dict(s) && dhas(s, key)) {
        return s[key];
      }
    }
    return DEF[key];
  }

  /** Unix seconds now: the debug pin, else Game.now_unix() (by name; W1-CORE,
   *  --date pins it), else the system clock. */
  _now() {
    if (this._pin > 0) {
      return this._pin;
    }
    if (this.game !== null && this.game.has_method('now_unix')) {
      return int(this.game.call('now_unix'));
    }
    return int(Time.get_unix_time_from_system());
  }

  static _bias_s() {
    return int(dget(Time.get_time_zone_from_system(), 'bias', 0)) * 60;
  }

  /** The local calendar date of `unix`: "YYYY-MM-DD". */
  static _date_key(unix) {
    const d = Time.get_date_dict_from_unix_time(unix + DailySpecial._bias_s());
    return fmt('%04d-%02d-%02d', int(d['year']), int(d['month']), int(d['day']));
  }

  /** Local time of `unix` as "YYYY-MM-DDTHH:MM:SS". */
  static _iso(unix) {
    return Time.get_datetime_string_from_unix_time(unix + DailySpecial._bias_s());
  }
}

export default DailySpecial;
