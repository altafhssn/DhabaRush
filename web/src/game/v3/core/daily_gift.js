// Port of scripts/v3/core/daily_gift.gd @ 393558f+ (17 Dec 2026, Stage 2, Godot 4.7.2). Keep in step.
//
// Module "gift" (8 Dec 2026, owner): the daily gift; since Stage 2 (17 Dec)
// shown as Rani's MORNING SALAAM, and its last day adds a staff gift. One gift per local
// calendar day once the tutorial is done, on a 7-day card that loops
// (economy "daily_gift": day k pays minutes[k] minutes of
// Game.reward_rate_per_min(), at least rate_floor a minute, rounded to 2
// figures). A missed day loses nothing: the card waits at the same day.
// The clock (content plan X9.3): the day of the last claim is saved as a
// day number; a gift is ready only on a LATER day. Moving the clock ahead
// takes days early but never twice, and after moving it back nothing pays
// until the real date passes the last claimed one.
// The HUD's GIFT button shows while ready() (free play has run
// after_free_play_s, so it never lands on the tutorial's end).
// Off in debug runs with user args unless they hold --gift or --date (the
// QA baselines stay as they were); --gift=none switches it off.
// Game delegates gift_ready / gift_state / claim_gift here and emits
// gift_changed().
// No class_name: Game loads this by path. Saved under save["sys"]["gift"]:
// {n, day}.
import {
  RefCounted, OS, Time, print, fmt, dget, dhas, is_dict, is_array, str, int, float, bool, maxi, maxf, floorf, roundf,
  pow, log, clampi,
} from '../../../gd/index.js';
import { Analytics } from '../../autoload.js';

const DEF = { rate_floor: 30.0, after_free_play_s: 180.0 };
const CHECK_S = 1.0;
// Stage 2: loyalty everyone gets on the card's last day (careers only).
const STAFF_GIFT = 10;

export class DailyGift extends RefCounted {
  static DEF = DEF;
  static CHECK_S = CHECK_S;

  game = null;
  claimed = 0;            // gifts claimed so far (the card's day = claimed % days)
  last_day = -1;          // local day number of the last claim (-1 = never)
  _pin = -1;              // debug_now(): pinned unix time (-1 = the clock)
  _args_allow = true;
  _args_none = false;
  _debug_allow = false;
  _was_ready = false;
  _check_t = 0.0;
  _quote = -1.0;          // today's amount as last shown (paid as shown)
  _quote_n = -1;
  // Stage 3: the dish the last claim gave a recipe star to ("" = none; session only).
  last_star = '';

  // ================================================================ module interface
  setup(g) {
    this.game = g;
    const args = OS.get_cmdline_user_args();
    this._args_allow = args.is_empty();
    for (const a of args) {
      if (a.begins_with('--gift') || a.begins_with('--date')) {
        this._args_allow = true;
      }
      if (a === '--gift=none') {
        this._args_none = true;
      }
    }
  }

  save_dict() {
    if (this.claimed <= 0 && this.last_day < 0) {
      return {};
    }
    return { n: this.claimed, day: this.last_day };
  }

  load_dict(d) {
    this.claimed = maxi(0, int(dget(d, 'n', 0)));
    this.last_day = int(dget(d, 'day', -1));
    this._quote = -1.0;
    this._was_ready = this.ready();
  }

  reset() {
    this.claimed = 0;
    this.last_day = -1;
    this._quote = -1.0;
    this._was_ready = false;
  }

  tick(delta) {
    this._check_t += delta;
    if (this._check_t < CHECK_S) {
      return;
    }
    this._check_t = 0.0;
    const r = this.ready();
    if (r !== this._was_ready) {
      this._was_ready = r;
      if (r) {
        print(fmt('[gift] ready: day %d of %d', this.day_index() + 1, this.days()));
      }
      this._emit_changed();
    }
  }

  // ================================================================ public (Game delegates here)
  /** Days on the card (7). */
  days() {
    return this._minutes().size();
  }

  /** The card's next day to claim, 0-based. */
  day_index() {
    return this.claimed % maxi(1, this.days());
  }

  /** A gift was claimed on today's date (or on a later one: the clock moved back). */
  claimed_today() {
    return this.last_day >= 0 && this._today() <= this.last_day;
  }

  /** Today's gift waits for its CLAIM. */
  ready() {
    if (this.game === null || this.days() <= 0 || !this._allowed() || !this.game.is_tutorial_done()) {
      return false;
    }
    // Visit mode: a friend's dhaba is on screen, the gift waits at home.
    if (this.game.has_method('visiting') && bool(this.game.call('visiting'))) {
      return false;
    }
    if (float(this.game.get('free_play_s')) < float(this._cfg('after_free_play_s'))) {
      return false;
    }
    return !this.claimed_today();
  }

  /** What day `k` of the card pays now. */
  reward(k) {
    const m = this._minutes();
    if (k < 0 || k >= m.size() || this.game === null) {
      return 0.0;
    }
    const rate = maxf(float(this.game.reward_rate_per_min()), float(this._cfg('rate_floor')));
    return DailyGift._nice(rate * float(m[k]));
  }

  /** {ready, day (0-based, next to claim), days, claimed_today, total,
   *  rewards: [amount per day now]}. Today's amount is kept as shown, so CLAIM
   *  pays the number on the card. */
  state() {
    const rewards = [];
    for (let k = 0; k < this.days(); k++) {
      rewards.append(this.reward(k));
    }
    const r = this.ready();
    if (r && this.days() > 0) {
      this._quote = float(rewards[this.day_index()]);
      this._quote_n = this.claimed;
    }
    return { ready: r, day: this.day_index(), days: this.days(), claimed_today: this.claimed_today(), total: this.claimed,
      rewards: rewards, star_day: this.star_day() };
  }

  /** Year one, Stage 3: the card's day (0-based) that also brings a recipe star
   *  while stars run (economy year.stars.salaam_day, 1-based), else -1. */
  star_day() {
    if (this.game === null || !this.game.has_method('year_stars_on') || !bool(this.game.call('year_stars_on'))) {
      return -1;
    }
    const e = this.game.eco;
    const y = is_dict(e) ? dget(e, 'year', {}) : {};
    const st = is_dict(y) ? dget(y, 'stars', {}) : {};
    const d = is_dict(st) ? int(dget(st, 'salaam_day', 4)) : 4;
    return clampi(d - 1, 0, maxi(0, this.days() - 1));
  }

  /** Pays today's gift; 0 when none is ready. */
  claim() {
    if (!this.ready()) {
      return 0.0;
    }
    const k = this.day_index();
    const amt = (this._quote > 0.0 && this._quote_n === this.claimed) ? this._quote : this.reward(k);
    if (amt <= 0.0) {
      return 0.0;
    }
    this.claimed += 1;
    this.last_day = this._today();
    this._quote = -1.0;
    this._was_ready = false;
    this.game.add_reward(amt, 'daily_gift');
    // Year one, Stage 2 (owner 17 Dec: the gift becomes Rani's morning salaam):
    // the card's last day also brings a staff gift (+STAFF_GIFT loyalty).
    if (k === this.days() - 1 && this.game.has_method('staff_gift')) {
      this.game.staff_gift(STAFF_GIFT);
    }
    // Stage 3: the star day also fills the next recipe star of the least-starred dish.
    this.last_star = '';
    if (k === this.star_day() && this.game.has_method('stars_gift')) {
      this.last_star = str(this.game.stars_gift());
    }
    Analytics.event('daily_gift', { day: k + 1, total: this.claimed, amount: amt });
    print(fmt('[gift] claimed day %d of %d: %.2f (total %d)', k + 1, this.days(), amt, this.claimed));
    this._emit_changed();
    this.game.save_game();
    return amt;
  }

  /** Debug / tests: pin the clock at `unix` (<= 0 unpins); counts as --date. */
  debug_now(unix) {
    this._pin = unix > 0 ? unix : -1;
    this._debug_allow = true;
    this._was_ready = this.ready();
  }

  // ================================================================ helpers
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
    if (this.game !== null && this.game.has_signal('gift_changed')) {
      this.game.emit_signal('gift_changed');
    }
  }

  _gdef() {
    const e = this.game !== null ? this.game.get('eco') : null;
    if (is_dict(e)) {
      const s = dget(e, 'daily_gift', null);
      if (is_dict(s)) {
        return s;
      }
    }
    return {};
  }

  _cfg(key) {
    const d = this._gdef();
    return dhas(d, key) ? d[key] : DEF[key];
  }

  _minutes() {
    const v = dget(this._gdef(), 'minutes', null);
    return is_array(v) ? v : [];
  }

  _now() {
    if (this._pin > 0) {
      return this._pin;
    }
    if (this.game !== null && this.game.has_method('now_unix')) {
      return int(this.game.call('now_unix'));
    }
    return int(Time.get_unix_time_from_system());
  }

  /** The local calendar day of now as a day number (days since 1970, local). */
  _today() {
    const local = this._now() + int(dget(Time.get_time_zone_from_system(), 'bias', 0)) * 60;
    return int(floorf(float(local) / 86400.0));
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
