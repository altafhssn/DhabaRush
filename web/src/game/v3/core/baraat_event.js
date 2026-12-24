// Port of scripts/v3/core/baraat_event.gd @ d9433ed+ (17 Dec 2026, Godot 4.7.2). Keep in step.
//
// W1-SYSTEMS, module "event" (plan 2.1 / 2.2; C6.4 weekend baraat): on local
// Saturday and Sunday (event.baraat.days), once the player has
// min_free_play_s of free play, a goal track runs: serve steps[k] wedding
// guests -> reward_minutes[k] of takings in cash (at least reward_min[k]) on
// CLAIM. Completing step gate_step (index 1: 25 guests) owns the SHAADI GATE
// at once, forever (no claim). When the window closes, completed but
// unclaimed steps are paid; the next weekend starts from 0 guests.
// The Sim (W2-WORLD) runs the baraat bus and reports each guest who pays
// through Game.event_guest_served(); the HUD button and panel read state().
// Off in debug runs with user args unless they hold --event or --date
// (plan open question 4); debug_on("on") forces the window.
// No class_name: Game loads this by path. Saved under save["sys"]["event"]:
// {week, served, claimed[3], gate_owned, last_week}.
// W4-FIX-core:
//  - last_week (optional key; an old save falls back to its open week) is the
//    newest week ever opened: that week, once closed, and every older one
//    never open again, so moving the clock back cannot replay a weekend.
//  - settle(why) pays the done, unclaimed steps at today's rate before a
//    promotion resets the levels (Game.renovate / move_highway).
//  - Steps paid without a CLAIM (window close, settle) add up in auto_paid
//    (session only); the UI shows them with take_auto_paid().
// Year one, Stage 1 (17 Dec 2026): the festival list. While the year runs
// (module "year", Game.year_on()), the weekend baraat never opens; the
// month's festival (Game.year_festival(): an economy "event" id such as
// "baisakhi") runs instead, from its start_s of the month's play until the
// month closes. Its window key is "y<month>:<id>" (never compared with the
// weekend keys, never stored in last_week). Every key of economy
// "event.<id>" overrides DEF; extra keys: title, info, button (the HUD
// caption), goal_text, guests
// ([[model ids], ...] in turn), bus, first_s. A festival has no Shaadi gate
// (gate_step -1). wants_guests() stops its bus once the last step is done.
import {
  RefCounted, OS, Time, print, fmt, dget, dhas, is_dict, str, int, float, bool, maxi, mini, maxf, posmod, pow,
  floorf, roundf, log,
} from '../../../gd/index.js';
import { Analytics } from '../../autoload.js';

const ID = 'baraat';
// Defaults of economy "event.baraat" (used when the economy has no block).
const DEF = {
  days: [6, 0], min_free_play_s: 600.0, bus_interval_s: 120.0, riders: 6, min_room: 2,
  steps: [10, 25, 50], reward_minutes: [2.0, 4.0, 6.0], reward_min: [200.0, 400.0, 600.0], gate_step: 1,
};
// Year one: defaults of the festival-only keys.
const XDEF = {
  title: 'BARAAT', button: 'BARAAT', info: 'A wedding party is on the road! Serve the guests from the baraat bus.',
  goal_text: 'Serve {n} guests', guests: [], bus: 'bus_baraat', first_s: 15.0, start_s: 0.0,
  look: '', bulbs: [],
};
// Seconds between the tick's window checks.
const CHECK_S = 1.0;
const DAY_S = 86400;

export class BaraatEvent extends RefCounted {
  static ID = ID;
  static DEF = DEF;
  static XDEF = XDEF;
  static CHECK_S = CHECK_S;
  static DAY_S = DAY_S;

  game = null;
  // Year one: the event the window runs ("baraat", a festival id, "" = none).
  _id = ID;

  // Week key of the open window: the local date of that weekend's Saturday
  // ("" = no window open).
  week = '';
  served = 0;             // guests served in the open window
  claimed = [];           // one bool per step
  _gate = false;          // the Shaadi gate, owned forever
  _forced = 'auto';       // debug_on: "on" | "off" | "auto"
  _pin = -1;              // debug_now(): pinned unix time (-1 = the clock)
  _args_allow = true;
  _debug_allow = false;
  _check_t = 0.0;
  // W4-FIX-core: the newest week key ever opened ("" = none). Week keys are
  // YYYY-MM-DD, so a string compare is chronological.
  _last_week = '';
  // W4-FIX-core: cash paid without a CLAIM since the UI last took it (not saved).
  auto_paid = 0.0;

  // ================================================================ module interface (plan 2.2)
  setup(g) {
    this.game = g;
    const args = OS.get_cmdline_user_args();
    this._args_allow = args.is_empty();
    for (const a of args) {
      if (a.begins_with('--event') || a.begins_with('--date')) {
        this._args_allow = true;
      }
    }
    this.claimed = this._no_claims();
  }

  save_dict() {
    if (this.week === '' && this.served === 0 && !this._gate && !this.claimed.has(true) && this._last_week === '') {
      return {};
    }
    return {
      week: this.week, served: this.served, claimed: this.claimed.duplicate(), gate_owned: this._gate,
      last_week: this._last_week,
    };
  }

  load_dict(d) {
    this.week = str(dget(d, 'week', ''));
    // Year one: a festival's key "y<month>:<id>" names its event.
    this._id = this.week.begins_with('y') && this.week.find(':') > 0 ? this.week.substr(this.week.find(':') + 1) : ID;
    this.served = maxi(0, int(dget(d, 'served', 0)));
    this.claimed = this._no_claims();
    const cv = dget(d, 'claimed', []);
    if (Array.isArray(cv)) {
      for (let i = 0; i < mini(cv.size(), this.claimed.size()); i++) {
        this.claimed[i] = bool(cv[i]);
      }
    }
    this._gate = bool(dget(d, 'gate_owned', false));
    this._last_week = str(dget(d, 'last_week', this.week));
    if (this.week > this._last_week) {
      this._last_week = this.week;
    }
  }

  /** A fresh game (wipe): no window, no guests, no gate. */
  reset() {
    this._id = ID;
    this.week = '';
    this.served = 0;
    this.claimed = this._no_claims();
    this._gate = false;
    this._last_week = '';
    this.auto_paid = 0.0;
  }

  tick(delta) {
    this._check_t += delta;
    if (this._check_t >= CHECK_S) {
      this._check_t = 0.0;
      this._check_window();
    }
  }

  on_launch() {
    this._check_window();
  }

  on_resume(_away_s) {
    this._check_window();
  }

  /** The track, the guests and the gate are kept through a promotion. */
  on_promoted(_kind) {
  }

  // ================================================================ public (Game delegates here)
  /** The event window is open now (weekend + free play, or forced). */
  active() {
    return this._in_window(this._now());
  }

  /** {active, id ("baraat" or the festival's), served, steps [{goal, reward,
   *  done, claimed}], ends_in_s (-1 for a festival: it lasts the month),
   *  gate_owned, week, title, info, festival}. reward = what CLAIM pays now. */
  state() {
    const now = this._now();
    // (an open window keeps its own event until _check_window closes it)
    if (this.week === '') {
      this._id = this._cur();
    }
    const steps = [];
    const goals = this._steps();
    for (let i = 0; i < goals.size(); i++) {
      steps.append({
        goal: int(goals[i]), reward: this._reward(i), done: this.served >= int(goals[i]),
        claimed: i < this.claimed.size() ? bool(this.claimed[i]) : false,
      });
    }
    const fest = this._id !== ID;
    return {
      active: this._in_window(now), id: this._id, served: this.served, steps: steps,
      ends_in_s: fest ? -1.0 : this._ends_in(now), gate_owned: this._gate, week: this.week,
      title: str(this._cfg('title')), info: str(this._cfg('info')), button: str(this._cfg('button')), festival: fest,
    };
  }

  /** Year one, Stage 3: the open festival's look {look, bulbs [hex colours]}
   *  for DayNight ({} = no festival window open, or the weekend baraat). */
  look() {
    if (this.week === '' || this._id === ID || this._id === '') {
      return {};
    }
    const bv = this._cfg('bulbs');
    const lk = this._cfg('look');
    return {look: str(lk !== null && lk !== undefined ? lk : ''), bulbs: Array.isArray(bv) ? bv.slice() : []};
  }

  /** Year one: the open event still wants guests (its last step is not done). */
  wants_guests() {
    const goals = this._steps();
    return this.week !== '' && (goals.is_empty() || this.served < int(goals.back()));
  }

  /** Year one: the open event's bus keys for the Sim: {bus_interval_s,
   *  riders, min_room, first_s, bus, guests}. */
  bus_cfg() {
    if (this.week === '') {
      this._id = this._cur();
    }
    return {
      bus_interval_s: float(this._cfg('bus_interval_s')), riders: int(this._cfg('riders')),
      min_room: int(this._cfg('min_room')), first_s: float(this._cfg('first_s')), bus: str(this._cfg('bus')),
      guests: this._cfg('guests'),
    };
  }

  /** A baraat guest paid (the Sim, through Game.event_guest_served()). */
  guest_served() {
    this._check_window();
    if (this.week === '') {
      return;
    }
    this.served += 1;
    const goals = this._steps();
    const gs = this._id === ID ? int(this._cfg('gate_step')) : -1;
    for (let i = 0; i < goals.size(); i++) {
      if (this.served === int(goals[i])) {
        print(fmt('[event] step %d done (%d guests)', i + 1, this.served));
        Analytics.event('event_goal', { id: this._id, step: i + 1 });
      }
    }
    if (!this._gate && gs >= 0 && gs < goals.size() && this.served >= int(goals[gs])) {
      this._gate = true;
      print('[event] shaadi gate owned');
    }
    this._emit_changed();
    this.game.request_save();
  }

  /** Pays step i (0-based) once it is done and not yet claimed; returns the
   *  amount (0.0 = nothing to claim). */
  claim_step(i) {
    const goals = this._steps();
    if (this.game === null || i < 0 || i >= goals.size() || i >= this.claimed.size()) {
      return 0.0;
    }
    if (this.served < int(goals[i]) || bool(this.claimed[i])) {
      return 0.0;
    }
    const amount = this._pay(i);
    print(fmt('[event] claim %d +%.2f', i, amount));
    this._emit_changed();
    this.game.request_save();
    return amount;
  }

  gate_owned() {
    return this._gate;
  }

  /** W4-FIX-core: pays every done, unclaimed step now, at today's rate (Game
   *  calls it from renovate() / move_highway() after the spend and before the
   *  reset, so a promotion never shrinks an earned step). Keeps the week, the
   *  guests and the claims (unlike _close). Returns the amount paid. No
   *  event_changed here: the scene reloads right after, and the new HUD takes
   *  auto_paid (its toast) instead of the old one. */
  settle(why) {
    if (this.game === null || this.week === '') {
      return 0.0;
    }
    let total = 0.0;
    const goals = this._steps();
    for (let i = 0; i < goals.size(); i++) {
      if (i < this.claimed.size() && this.served >= int(goals[i]) && !bool(this.claimed[i])) {
        const amount = this._pay(i);
        this.auto_paid += amount;
        total += amount;
        print(fmt('[event] auto-paid %d +%.2f (%s)', i, amount, why));
      }
    }
    if (total > 0.0) {
      this.game.request_save();
    }
    return total;
  }

  /** W4-FIX-core: the cash paid without a CLAIM (window close, settle) since the
   *  last call, then 0 (the HUD's toast reads it; session only). */
  take_auto_paid() {
    const v = this.auto_paid;
    this.auto_paid = 0.0;
    return v;
  }

  /** Debug: "on" forces the window open, "off" shut, "auto" = the real rules. */
  debug_on(mode) {
    this._forced = ['on', 'off', 'auto'].has(mode) ? mode : 'auto';
    this._debug_allow = true;
    print(fmt('[event] debug mode %s', this._forced));
    this._check_window();
  }

  /** Debug: n more guests served (each one through guest_served(), so steps,
   *  the gate and their prints happen as in play). */
  debug_served(n) {
    this._check_window();
    if (this.week === '') {
      print('[event] debug guests ignored: no window');
      return;
    }
    for (let _j = 0; _j < maxi(0, n); _j++) {
      this.guest_served();
    }
  }

  /** Debug/tests: pin the clock at `unix` (<= 0 unpins). Counts as --date. */
  debug_now(unix) {
    this._pin = unix > 0 ? unix : -1;
    this._debug_allow = true;
  }

  // ================================================================ window
  /** Opens the window (a new week: guests and claims from 0) or closes it
   *  (completed unclaimed steps are paid, then guests and claims reset). */
  _check_window() {
    if (this.game === null) {
      return;
    }
    const now = this._now();
    const cur = this._cur();
    if (this._in_window(now)) {
      const wk = this._key(now, cur);
      if (this.week !== wk) {
        if (this.week !== '') {
          this._close(cur === ID ? 'new weekend' : 'new festival');
        }
        this._id = cur;
        this.week = wk;
        if (cur === ID && wk > this._last_week) {
          this._last_week = wk;
        }
        this.served = 0;
        this.claimed = this._no_claims();
        print(fmt('[event] %s on (%s %s)', cur, cur === ID ? 'week' : 'key', wk));
        Analytics.event('event_start', { id: cur });
        this._emit_changed();
        this.game.request_save();
      }
    } else if (this.week !== '') {
      this._close('window closed');
      print(fmt('[event] %s off', this._id));
      this._id = cur;
    }
  }

  _close(why) {
    const goals = this._steps();
    for (let i = 0; i < goals.size(); i++) {
      if (i < this.claimed.size() && this.served >= int(goals[i]) && !bool(this.claimed[i])) {
        const amount = this._pay(i);
        this.auto_paid += amount;
        print(fmt('[event] auto-paid %d +%.2f (%s)', i, amount, why));
      }
    }
    this.week = '';
    this.served = 0;
    this.claimed = this._no_claims();
    this._emit_changed();
    this.game.request_save();
  }

  _pay(i) {
    const amount = this._reward(i);
    this.claimed[i] = true;
    this.game.add_reward(amount, 'event');
    // Year one, Stage 4: a festival step pays Izzat too (module "izzat", once open).
    if (this._id !== ID && this.game.has_method('system') && this.game.system('izzat') != null) {
      this.game.system('izzat').on_event_step(i);
    }
    Analytics.event('event_reward', { id: this._id, step: i + 1 });
    return amount;
  }

  /** max(reward_min[i], nice(reward_minutes[i] x the reward rate)). */
  _reward(i) {
    const mins = this._arr('reward_minutes');
    const lows = this._arr('reward_min');
    const m = i < mins.size() ? float(mins[i]) : 0.0;
    const lo = i < lows.size() ? float(lows[i]) : 0.0;
    const rate = this.game !== null ? float(this.game.reward_rate_per_min()) : 0.0;
    return maxf(lo, BaraatEvent._nice(m * rate));
  }

  _in_window(now) {
    if (this.game === null || this._forced === 'off') {
      return false;
    }
    if (this._forced === 'on') {
      return true;
    }
    if (!this.game.is_tutorial_done()) {
      return false;
    }
    // Year one: the month's festival, never the weekend baraat (the year has
    // its own debug switch, --year, so no --event is needed).
    if (this._year_on()) {
      return this._cur() !== '' && bool(this.game.call('year_festival_open'));
    }
    if (!this._allowed()) {
      return false;
    }
    const fp = this.game.get('free_play_s');
    if (fp === null || float(fp) < float(this._cfg('min_free_play_s'))) {
      return false;
    }
    // W4-FIX-core: a week already played (or older) never opens again.
    const wk = BaraatEvent._week_key(now);
    if (wk !== this.week && wk <= this._last_week) {
      return false;
    }
    return this._days().has(BaraatEvent._weekday(now));
  }

  _allowed() {
    if (!OS.is_debug_build()) {
      return true;
    }
    return this._args_allow || this._debug_allow;
  }

  /** Seconds until the window closes: the end of the last consecutive window
   *  day from today (a forced window off the weekend: the end of today). */
  _ends_in(now) {
    const lsec = now + BaraatEvent._bias_s();
    const sod = posmod(lsec, DAY_S);
    const wd = BaraatEvent._weekday(now);
    const days = this._days();
    let c = 0;
    while (c < 7 && days.has((wd + c) % 7)) {
      c += 1;
    }
    return float(maxi(1, c) * DAY_S - sod);
  }

  // ================================================================ helpers
  /** Year one: the event that runs now: the month's festival while the year
   *  is on ("" = none this month), else the weekend baraat. */
  _cur() {
    if (this._year_on()) {
      return str(this.game.call('year_festival'));
    }
    return ID;
  }

  _year_on() {
    // Stage 5: once the year is over the weekend baraat is back.
    return this.game !== null && this.game.has_method('year_on') && bool(this.game.call('year_on')) && !bool(this.game.call('year_over'));
  }

  /** The window key: the weekend's Saturday, or "y<month>:<id>" for a festival. */
  _key(now, cur) {
    if (cur !== ID) {
      return fmt('y%d:%s', int(this.game.call('year_month')), cur);
    }
    return BaraatEvent._week_key(now);
  }

  _steps() {
    return this._arr('steps');
  }

  _no_claims() {
    const out = [];
    for (let _i = 0; _i < this._steps().size(); _i++) {
      out.append(false);
    }
    return out;
  }

  _days() {
    const out = [];
    for (const v of this._arr('days')) {
      out.append(int(v));
    }
    return out;
  }

  _emit_changed() {
    if (this.game !== null && this.game.has_signal('event_changed')) {
      this.game.emit_signal('event_changed');
    }
  }

  _cfg(key) {
    const e = this.game !== null ? this.game.get('eco') : null;
    if (is_dict(e)) {
      const ev = dget(e, 'event', null);
      if (is_dict(ev)) {
        const b = dget(ev, this._id !== '' ? this._id : ID, null);
        if (is_dict(b) && dhas(b, key)) {
          return b[key];
        }
      }
    }
    return dhas(DEF, key) ? DEF[key] : dget(XDEF, key, null);
  }

  _arr(key) {
    const v = this._cfg(key);
    return Array.isArray(v) ? v : DEF[key];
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

  /** Local weekday of `unix` (0 = Sunday .. 6 = Saturday). */
  static _weekday(unix) {
    return int(Time.get_date_dict_from_unix_time(unix + BaraatEvent._bias_s())['weekday']);
  }

  /** The local date of the weekend's Saturday on or before `unix`'s local day
   *  (a Sunday maps to the day before): "YYYY-MM-DD". */
  static _week_key(unix) {
    const lsec = unix + BaraatEvent._bias_s();
    const wd = int(Time.get_date_dict_from_unix_time(lsec)['weekday']);
    const back = (wd + 1) % 7;
    const d = Time.get_date_dict_from_unix_time(lsec - back * DAY_S);
    return fmt('%04d-%02d-%02d', int(d['year']), int(d['month']), int(d['day']));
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

export default BaraatEvent;
