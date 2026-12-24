// Port of scripts/v3/core/year.gd @ 6463124+ (Stage 3, 17 Dec 2026, Godot 4.7.2). Keep in step.
//
// Module "year" (Stage 1 of docs/year-one/build-plan.md, 17 Dec 2026): the
// month frame of the 12-month year. Economy "year": {steep, months: [...]};
// each month is a dict (numbers from the Stage 0 paper test,
// docs/year-one/stage0-result.md and tools/sim/year1/tuned.json):
//   id, name ("APRIL"), festival (an economy "event" id, "" = none),
//   dial (x every post-tutorial cost, on top of difficulty.cost_mult),
//   band_from (each level above it costs x steep more), level_cap,
//   stations (the counters that may be built and count for "levels"),
//   grow (the highest growth stage: 1 shack, 2 dhaba), tables_max,
//   waiters_max, gallas_max, sign_max, watch_max (caps on what can be
//   bought; nothing already owned is ever taken away),
//   goals: [{kind, ...}] (below), hisaab (Rani's month-end line).
// Goal kinds: "event" (the month's festival track complete), "levels" n
// (every built counter of `stations` at Lv n), "pay" id minutes (a one-off
// payment of `minutes` of takings), "bonus" (Stage 2: the month's festival
// bonus decided, any choice; the month names it in "bonus"), "built" id,
// "tables" n, "waiters" n, "gallas" n, "sign" n, "grow" n, "watch" n;
// Stage 3 (17 Dec 2026): "renovated" (the Family Dhaba bought), "father" n
// (Simran's father's visit n played), "kept" (the month's story_stay worker
// kept: module "staff"); Stage 4 (22 Dec 2026): "partners" n (junior
// partners, module "staff"), "hotel" (the highway hotel open, module
// "hotel"), "rooms" n (hotel rooms).
// ("built" names its counter in "station"; "id" is always the goal's own id.)
// Stage 3 month keys: renovate (true: the Family Dhaba may be bought this
// month; in a year game it is locked otherwise, as is the move to the next
// highway while the month is in the data), stars (recipe stars switch on, and
// stay on), story_stay (module "staff"), and reset "renovated" with dial_pre,
// band_pre, level_cap_pre: the prices and level cap until the Family Dhaba is
// bought (Stage 0: last month's prices carry on until the rebuild).
// Stage 5 (23 Dec 2026): goal "moved" (the dhaba stands on the next highway);
// a goal with after_reset: true counts nothing until the month's reset; month
// keys move, reset "moved", hotel_wait, scene ("holi": FatherVisits' closing
// scene before Rani's hisaab). Past the data the year is over(): the year
// review ("MY JOURNEY") opens once and play goes on freely.
// Goals are checked only while the game is open (CHECK_S); all of them must
// hold at the same moment. Then the month is done: Rani's hisaab card
// (UiRoot) waits for "START <next month>" (close_month()). Past the last
// month in the data the year holds: no locks, no goals, the last month's
// prices (the rest of the year comes in later stages).
// Who gets the year: a game whose tutorial ends with this module present.
// An old save (tutorial done, no "year" block) never starts it (legacy).
// Off in debug runs with user args unless they hold --year (the QA
// baselines stay as they were): --year=on also starts it on an old save,
// --year-month=N starts at month N, --year=off switches it off.
// Game delegates year_* here and emits year_changed().
// No class_name: Game loads this by path. Saved under save["sys"]["year"]:
// {on, m, s, done, paid, sales0, earned0, guests, hist, scene, rev}.
import {
  RefCounted, OS, print, fmt, dget, dhas, derase, ddup, dempty, is_dict, str, int, float, bool, maxi, mini, maxf,
  clampi, floorf, roundf, pow, log, snappedf,
} from '../../../gd/index.js';
import { Analytics } from '../../autoload.js';

const CHECK_S = 1.0;
// A pay goal's price floor (reference money a minute), like daily_gift's.
const RATE_FLOOR = 30.0;

export class Year extends RefCounted {
  static CHECK_S = CHECK_S;
  static RATE_FLOOR = RATE_FLOOR;

  game = null;
  started = false;        // the year runs for this save
  legacy = false;         // an old save: the year never starts
  month = 0;              // 1-based; 0 = not started
  month_s = 0.0;          // foreground play seconds in this month
  done = false;           // every goal met: the hisaab waits
  paid = {};              // pay goal id -> amount paid
  sales0 = 0;             // Game.sales_total when the month began
  earned0 = 0.0;          // Game.lifetime_earned when the month began
  history = [];           // closed months: {m, id, name, play_s, earned, sales, guests}
  scene_seen = false;     // Stage 5: the closing scene (Holi) has played
  rev_seen = false;       // Stage 5: the year review was shown
  _args_allow = true;
  _args_force = false;
  _args_off = false;
  _args_month = 1;
  _check_t = 0.0;
  _quotes = {};           // pay goal id -> the price as last shown (paid as shown)

  // ================================================================ module interface
  setup(g) {
    this.game = g;
    const args = OS.get_cmdline_user_args();
    this._args_allow = args.is_empty();
    for (const a of args) {
      if (a.begins_with('--year')) {
        this._args_allow = true;
      }
      if (a === '--year=on') {
        this._args_force = true;
      } else if (a === '--year=off') {
        this._args_off = true;
      } else if (a.begins_with('--year-month=')) {
        this._args_month = maxi(1, int(a.substr(13)));
      }
    }
  }

  save_dict() {
    if (!this.started) {
      return {};
    }
    return {
      on: true, m: this.month, s: snappedf(this.month_s, 0.1), done: this.done, paid: ddup(this.paid),
      sales0: this.sales0, earned0: this.earned0, hist: this.history.duplicate(true),
      scene: this.scene_seen, rev: this.rev_seen,
    };
  }

  load_dict(d) {
    this._quotes = {};
    if (dempty(d)) {
      this.reset();
      // An old save: its tutorial ended before the year existed.
      this.legacy = this.game !== null && this.game.is_tutorial_done();
      return;
    }
    this.started = bool(dget(d, 'on', false));
    this.legacy = false;
    this.month = maxi(1, int(dget(d, 'm', 1)));
    this.month_s = maxf(0.0, float(dget(d, 's', 0.0)));
    this.done = bool(dget(d, 'done', false));
    const pv = dget(d, 'paid', {});
    this.paid = is_dict(pv) ? ddup(pv) : {};
    this.sales0 = int(dget(d, 'sales0', 0));
    this.earned0 = float(dget(d, 'earned0', 0.0));
    const hv = dget(d, 'hist', []);
    this.history = Array.isArray(hv) ? hv.duplicate(true) : [];
    this.scene_seen = bool(dget(d, 'scene', false));
    this.rev_seen = bool(dget(d, 'rev', false));
  }

  reset() {
    this.started = false;
    this.legacy = false;
    this.month = 0;
    this.month_s = 0.0;
    this.done = false;
    this.paid = {};
    this.sales0 = 0;
    this.earned0 = 0.0;
    this.history = [];
    this.scene_seen = false;
    this.rev_seen = false;
    this._quotes = {};
  }

  tick(delta) {
    if (this.game === null) {
      return;
    }
    if (!this.started) {
      this._try_start();
      return;
    }
    if (this._visiting()) {
      return;
    }
    if (bool(this.game.get('_foreground')) && !this.done) {
      this.month_s += delta;
    }
    this._check_t += delta;
    if (this._check_t < CHECK_S) {
      return;
    }
    this._check_t = 0.0;
    this._check_goals();
  }

  // ================================================================ public (Game delegates here)
  /** The year runs (also past the last month in the data). */
  active() {
    return this.started && !this._args_off && this.month > 0;
  }

  /** The month (1-based; 0 while the year is off). */
  month_now() {
    return this.active() ? this.month : 0;
  }

  /** The current month's data ({} when off or past the data). */
  md() {
    if (!this.active()) {
      return {};
    }
    const ms = this._months();
    if (this.month < 1 || this.month > ms.size()) {
      return {};
    }
    const v = ms[this.month - 1];
    return is_dict(v) ? v : {};
  }

  /** The month's data or, past the data, the last month's (prices only). */
  _price_md() {
    if (!this.active()) {
      return {};
    }
    const ms = this._months();
    if (ms.is_empty()) {
      return {};
    }
    const k = clampi(this.month, 1, ms.size());
    const v = ms[k - 1];
    return is_dict(v) ? v : {};
  }

  /** Stage 3: month key `key`, or its "<key>_pre" while the month waits for
   *  its reset (the Family Dhaba not bought yet). */
  _pv(d, key, fallback) {
    if (this._pre(d) && dhas(d, key + '_pre')) {
      return d[key + '_pre'];
    }
    return dget(d, key, fallback);
  }

  _pre(d) {
    switch (str(dget(d, 'reset', ''))) {
      case 'renovated':
        return this.game !== null && int(this.game.renovations()) < 1;
      case 'moved':
        return !this.moved();
    }
    return false;
  }

  /** Stage 5: the dhaba stands on a highway after the first. */
  moved() {
    return this.game !== null && str(this.game.location_id()) !== str(this.game.location_ids()[0]);
  }

  /** Stage 5: the year runs and every month in the data is closed. */
  over() {
    return this.active() && this.month > this._months().length && this._months().length > 0;
  }

  /** x every post-tutorial cost this month (1.0 when off). */
  cost_mult() {
    return this.active() ? maxf(0.01, float(this._pv(this._price_md(), 'dial', 1.0))) : 1.0;
  }

  /** Extra Level Up factor for a counter at `lvl`: steep^(lvl - band_from)
   *  above the month's band start (1.0 when off). */
  level_mult(lvl) {
    const d = this._price_md();
    if (dempty(d)) {
      return 1.0;
    }
    const over = lvl - int(this._pv(d, 'band', dget(d, 'band_from', 0)));
    const steep = float(dget(this._ydef(), 'steep', 1.0));
    if (over <= 0 || steep === 1.0) {
      return 1.0;
    }
    return pow(steep, float(over));
  }

  /** The month's cap on `key` ("tables_max", "waiters_max", "gallas_max",
   *  "sign_max", "watch_max", "grow", "level_cap"), else `fallback`. */
  cap(key, fallback) {
    const d = this.md();
    if (dempty(d) || !dhas(d, key)) {
      return fallback;
    }
    return mini(fallback, int(this._pv(d, key, d[key])));
  }

  /** Stage 3: the Family Dhaba may be bought now (always when off or past the data). */
  renovate_ok() {
    const d = this.md();
    return dempty(d) || bool(dget(d, 'renovate', false));
  }

  /** Stage 3: the move to the next highway may be bought now (locked while the
   *  month is in the data; the move's month comes in Stage 5). */
  move_ok() {
    return dempty(this.md()) || bool(dget(this.md(), 'move', false));
  }

  /** Stage 3: the first month (name) after this one with `flag` true ("" = none). */
  opens_flag(flag) {
    const ms = this._months();
    for (let k = maxi(this.month, 1); k < ms.length; k++) {
      const d = ms[k];
      if (is_dict(d) && bool(dget(d, flag, false))) {
        return str(dget(d, 'name', ''));
      }
    }
    return '';
  }

  /** Stage 3: recipe stars run: some month so far (this one included) has
   *  stars: true. Past the data they stay on. */
  stars_on() {
    return this.flag_on('stars');
  }

  /** Stage 3 / 4: some month so far (this one included) has `flag` true
   *  ("stars", "izzat"); past the data it stays on. */
  flag_on(flag) {
    if (!this.active()) {
      return false;
    }
    const ms = this._months();
    for (let k = 0; k < mini(this.month, ms.length); k++) {
      if (is_dict(ms[k]) && bool(dget(ms[k], flag, false))) {
        return true;
      }
    }
    return false;
  }

  /** Stage 4: the highway hotel may be opened and built on this month (some
   *  month so far allowed it; always past the data). */
  hotel_ok() {
    if (!this.active()) {
      return false;
    }
    const d = this.md();
    return dempty(d) || (this.flag_on('hotel') && !(bool(dget(d, 'hotel_wait', false)) && this.moved()));
  }

  /** Stage 5: the first later month (name) a hotel can be opened in ("" = none). */
  hotel_opens() {
    const ms = this._months();
    for (let k = maxi(this.month, 1); k < ms.length; k++) {
      const d = ms[k];
      if (is_dict(d) && bool(dget(d, 'hotel', false)) && !bool(dget(d, 'hotel_wait', false))) {
        return str(dget(d, 'name', ''));
      }
    }
    return '';
  }

  // ---------------------------------------------------------------- Stage 5: the end of the year
  /** The closing scene waits: its month's goals are met (or the year is over)
   *  and it has not played. */
  scene_due() {
    if (!this.active() || this.scene_seen) {
      return false;
    }
    if (this.over()) {
      const ms = this._months();
      const last = ms[ms.length - 1];
      return is_dict(last) && str(dget(last, 'scene', '')) !== '';
    }
    return this.done && str(dget(this.md(), 'scene', '')) !== '';
  }

  scene_done() {
    if (this.scene_seen) {
      return;
    }
    this.scene_seen = true;
    print('[year] closing scene played');
    this._emit_changed();
    this.game.request_save();
  }

  /** The year review waits: the books of the last month are closed, the scene
   *  played, the card not shown yet. */
  review_due() {
    return this.over() && !this.rev_seen && !this.scene_due();
  }

  review_seen() {
    if (this.rev_seen) {
      return;
    }
    this.rev_seen = true;
    Analytics.event('year_review', { play_min: snappedf(float(this.review()['play_s']) / 60.0, 0.1) });
    this._emit_changed();
    this.game.request_save();
  }

  /** The year review's numbers: {months [{name, play_s, earned, guests}], play_s,
   *  earned, sales, guests, partners, stars}. A month this save never played
   *  (a debug start in the middle) is left out. */
  review() {
    const rows = [];
    const out = { play_s: 0.0, earned: 0.0, sales: 0, guests: 0 };
    for (const r of this.history) {
      if (!is_dict(r)) {
        continue;
      }
      rows.push({ name: str(dget(r, 'name', '')), play_s: float(dget(r, 'play_s', 0.0)),
        earned: float(dget(r, 'earned', 0.0)), guests: int(dget(r, 'guests', 0)) });
      out.play_s += float(dget(r, 'play_s', 0.0));
      out.earned += float(dget(r, 'earned', 0.0));
      out.sales += int(dget(r, 'sales', 0));
      out.guests += int(dget(r, 'guests', 0));
    }
    out.months = rows;
    out.partners = this.game.has_method('staff_partners') ? int(this.game.staff_partners()) : 0;
    out.stars = this.game.has_method('stars_total') ? int(this.game.stars_total()) : 0;
    return out;
  }

  /** Counter `id` may be built this month. */
  station_ok(id) {
    const d = this.md();
    if (dempty(d)) {
      return true;
    }
    const sv = dget(d, 'stations', null);
    return !Array.isArray(sv) || sv.has(id);
  }

  /** The first month (name) whose stations hold `id` after this one ("" = none). */
  opens_in(id) {
    const ms = this._months();
    for (let k = maxi(this.month, 1); k < ms.size(); k++) {
      const d = ms[k];
      if (is_dict(d) && Array.isArray(dget(d, 'stations', [])) && d['stations'].has(id)) {
        return str(dget(d, 'name', ''));
      }
    }
    return '';
  }

  /** The first later month (name) whose `key` cap reaches `need` ("" = none;
   *  a month without the key has no cap on it). */
  opens_cap(key, need) {
    const ms = this._months();
    for (let k = maxi(this.month, 1); k < ms.size(); k++) {
      const d = ms[k];
      if (is_dict(d) && (!dhas(d, key) || int(d[key]) >= need)) {
        return str(dget(d, 'name', ''));
      }
    }
    return '';
  }

  /** The name of the month after this one ("" past the data). */
  next_name() {
    const ms = this._months();
    if (this.month >= 1 && this.month < ms.size() && is_dict(ms[this.month])) {
      return str(dget(ms[this.month], 'name', ''));
    }
    return '';
  }

  /** The festival event id while the month has one ("" = none). */
  festival() {
    return str(dget(this.md(), 'festival', ''));
  }

  /** The festival runs: the month has one and its start_s of play has passed. */
  festival_open() {
    const f = this.festival();
    if (f === '' || this.game === null || !this.game.is_tutorial_done()) {
      return false;
    }
    return this.month_s >= float(dget(this._event_def(f), 'start_s', 0.0));
  }

  /** {on, month, months, id, name, festival, festival_title, goals: [goal
   *  states], met, total, done, play_s, next, past_data}. goal state: {id, kind,
   *  text, done, have, need, cost (pay goals), can_pay}. */
  state() {
    if (!this.active()) {
      return { on: false };
    }
    const d = this.md();
    const goals = [];
    let met = 0;
    const gv = dget(d, 'goals', []);
    if (Array.isArray(gv)) {
      for (let k = 0; k < gv.size(); k++) {
        const g = gv[k];
        if (is_dict(g)) {
          const st = this._goal_state(g, k);
          goals.push(st);
          if (bool(st['done'])) {
            met += 1;
          }
        }
      }
    }
    const f = str(dget(d, 'festival', ''));
    return {
      on: true, month: this.month, months: this._months().size(), id: str(dget(d, 'id', '')),
      name: str(dget(d, 'name', '')), festival: f, festival_title: str(dget(this._event_def(f), 'title', '')),
      goals: goals, met: met, total: goals.size(), done: this.done, play_s: this.month_s,
      next: this.next_name(), past_data: dempty(d), over: this.over(),
    };
  }

  /** Pays pay goal `id` at the price shown; false when not affordable or done. */
  pay(id) {
    const g = this._goal_by_id(id);
    if (dempty(g) || str(dget(g, 'kind', '')) !== 'pay' || dhas(this.paid, id) || this.done) {
      return false;
    }
    let cost = float(dget(this._quotes, id, -1.0));
    if (cost <= 0.0) {
      cost = this._pay_cost(g);
    }
    if (!this.game.spend(cost, 'pay:' + id)) {
      return false;
    }
    this.paid[id] = cost;
    derase(this._quotes, id);
    Analytics.event('year_pay', { month: this.month, id: id, amount: cost });
    print(fmt('[year] paid %s: %.2f', id, cost));
    this._emit_changed();
    this._check_goals();
    this.game.request_save();
    return true;
  }

  /** The month's numbers for the hisaab card: {month, id, name, next, play_s,
   *  earned, sales, guests, line, goals}. */
  hisaab() {
    const d = this.md();
    const ev = this.game.has_method('event_state') ? this.game.event_state() : {};
    return {
      month: this.month, id: str(dget(d, 'id', '')), name: str(dget(d, 'name', '')), next: this.next_name(),
      play_s: this.month_s, earned: maxf(0.0, float(this.game.get('lifetime_earned')) - this.earned0),
      sales: maxi(0, int(this.game.get('sales_total')) - this.sales0), guests: int(dget(ev, 'served', 0)),
      line: str(dget(d, 'hisaab', '')), goals: int(dget(this.state(), 'total', 0)),
    };
  }

  /** Closes a done month: the record goes to the history and the next month
   *  opens. Returns the closed month's record ({} when not done). */
  close_month() {
    if (!this.active() || !this.done) {
      return {};
    }
    const rec = this.hisaab();
    derase(rec, 'line');
    this.history.push(rec);
    // Stage 4: Izzat for the month's books (module "izzat", once it is open).
    if (this.game.has_method('system') && this.game.system('izzat') != null) {
      this.game.system('izzat').on_month_closed();
    }
    Analytics.event('year_month_end', {
      month: this.month, play_min: snappedf(this.month_s / 60.0, 0.1),
      sales: int(rec['sales']), guests: int(rec['guests']),
    });
    print(fmt('[year] month %d (%s) closed after %.1f min', this.month, str(rec['name']), this.month_s / 60.0));
    this._open_month(this.month + 1);
    this.game.save_game();
    return rec;
  }

  /** Debug / tests: start the year now at month m (also on an old save). */
  debug_start(m) {
    this._args_off = false;
    this.started = true;
    this.legacy = false;
    this.history = [];
    this.scene_seen = false;
    this.rev_seen = false;
    this._open_month(maxi(1, m));
    this.game.request_save();
  }

  /** Debug / tests: every goal of the month counts as met at the next check. */
  debug_finish() {
    if (!this.active()) {
      return;
    }
    this.done = true;
    print(fmt('[year] month %d done (debug)', this.month));
    this._emit_changed();
    this.game.request_save();
  }

  // ================================================================ month
  _try_start() {
    if (this.legacy || !this._allowed() || !this.game.is_tutorial_done() || this._visiting()) {
      return;
    }
    this.started = true;
    this._open_month(this._args_month);
    this.game.request_save();
  }

  _open_month(m) {
    this.month = m;
    this.month_s = 0.0;
    this.done = false;
    this.paid = {};
    this._quotes = {};
    this.sales0 = int(this.game.get('sales_total'));
    this.earned0 = float(this.game.get('lifetime_earned'));
    const d = this.md();
    if (dempty(d)) {
      print(fmt('[year] month %d: past the data (no goals, no locks)', m));
    } else {
      const gl = dget(d, 'goals', []);
      print(fmt('[year] month %d (%s) open: %d goals, festival %s, dial %.3f', m, str(dget(d, 'name', '')),
          Array.isArray(gl) ? gl.size() : 0, str(dget(d, 'festival', '')), this.cost_mult()));
      Analytics.event('year_month_start', { month: m, id: str(dget(d, 'id', '')) });
    }
    this._emit_changed();
    // Prices and caps moved: every cost getter reads them, the UI re-reads.
    if (this.game.has_signal('rate_changed') && this.game.has_method('rate_per_min')) {
      this.game.emit_signal('rate_changed', this.game.call('rate_per_min'));
    }
  }

  _check_goals() {
    if (this.done || dempty(this.md())) {
      return;
    }
    const st = this.state();
    const total = int(dget(st, 'total', 0));
    if (total <= 0 || int(dget(st, 'met', 0)) < total) {
      return;
    }
    this.done = true;
    print(fmt('[year] month %d (%s) goals met at %.1f min', this.month, str(dget(st, 'name', '')), this.month_s / 60.0));
    Analytics.event('year_goals_met', { month: this.month, play_min: snappedf(this.month_s / 60.0, 0.1) });
    this._emit_changed();
    this.game.request_save();
  }

  // ================================================================ goals
  _goal_id(g, k) {
    return str(dget(g, 'id', fmt('%s_%d', str(dget(g, 'kind', '')), k)));
  }

  _goal_by_id(id) {
    const gv = dget(this.md(), 'goals', []);
    if (Array.isArray(gv)) {
      for (let k = 0; k < gv.size(); k++) {
        const g = gv[k];
        if (is_dict(g) && this._goal_id(g, k) === id) {
          return g;
        }
      }
    }
    return {};
  }

  _goal_state(g, k) {
    const kind = str(dget(g, 'kind', ''));
    const n = int(dget(g, 'n', 0));
    let have = 0;
    let need = maxi(1, n);
    let text = '';
    const out = { id: this._goal_id(g, k), kind: kind };
    switch (kind) {
      case 'event': {
        const ev = this.game.has_method('event_state') ? this.game.event_state() : {};
        const steps = Array.isArray(dget(ev, 'steps', [])) ? ev['steps'] : [];
        need = !steps.is_empty() ? int(dget(steps.back(), 'goal', 1)) : 1;
        const mine = str(dget(ev, 'id', '')) === this.festival();
        have = mine ? int(dget(ev, 'served', 0)) : 0;
        text = str(dget(this._event_def(this.festival()), 'goal_text', 'Serve {n} festival guests'));
        break;
      }
      case 'levels': {
        have = 1000000;
        const sv = dget(this.md(), 'stations', []);
        for (const sid of (Array.isArray(sv) ? sv : this.game.station_ids())) {
          if (this.game.is_built(str(sid))) {
            have = mini(have, int(this.game.station_level(str(sid))));
          }
        }
        if (have === 1000000) {
          have = 0;
        }
        text = str(dget(g, 'text', 'Every counter to Lv {n}'));
        break;
      }
      case 'pay': {
        have = dhas(this.paid, out['id']) ? 1 : 0;
        need = 1;
        text = str(dget(g, 'text', 'Pay the staff a bonus'));
        let cost = float(dget(this.paid, out['id'], -1.0));
        if (cost < 0.0) {
          cost = this._pay_cost(g);
          this._quotes[out['id']] = cost;
        }
        out['cost'] = cost;
        out['can_pay'] = have === 0 && !this.done && this.game.can_afford(cost);
        break;
      }
      case 'bonus':
        // Stage 2: the month's festival bonus decided (any choice, owner 17 Dec).
        have = this.game.has_method('staff_bonus_decided') && bool(this.game.staff_bonus_decided()) ? 1 : 0;
        need = 1;
        text = str(dget(g, 'text', 'Decide the festival bonus'));
        break;
      case 'built': {
        const bid = str(dget(g, 'station', ''));
        have = this.game.is_built(bid) ? 1 : 0;
        need = 1;
        text = str(dget(g, 'text', 'Build the {name}'));
        out['name'] = str(dget(this.game.station_def(bid), 'name', bid)).to_upper();
        break;
      }
      case 'tables':
        have = int(this.game.table_count());
        text = '{n} tables';
        break;
      case 'waiters':
        have = int(this.game.waiter_count());
        text = '{n} waiters';
        break;
      case 'gallas':
        have = int(this.game.galla_count());
        text = '{n} cashiers';
        break;
      case 'sign':
        have = int(this.game.signboard_level());
        text = 'Signboard Lv {n}';
        break;
      case 'grow':
        have = int(this.game.stage());
        text = n >= 2 ? 'Build the dhaba' : 'Build the shack';
        break;
      case 'watch': {
        const ws = this.game.has_method('watch_state') ? this.game.watch_state() : {};
        have = int(dget(ws, 'level', 0));
        text = 'CHOWKIDAR Lv {n}';
        break;
      }
      case 'renovated':
        have = int(this.game.renovations()) > 0 ? 1 : 0;
        need = 1;
        text = str(dget(g, 'text', 'Build the Family Dhaba'));
        break;
      case 'father':
        have = int(this.game.story_visits()) >= maxi(1, n) ? 1 : 0;
        need = 1;
        text = str(dget(g, 'text', "Papa-ji's visit"));
        break;
      case 'kept':
        have = (this.game.has_method('staff_kept') && bool(this.game.staff_kept())) ? 1 : 0;
        need = 1;
        text = str(dget(g, 'text', 'Keep your worker'));
        break;
      case 'partners':
        have = this.game.has_method('staff_partners') ? int(this.game.staff_partners()) : 0;
        text = str(dget(g, 'text', '{n} junior partners'));
        break;
      case 'hotel':
        have = (this.game.has_method('hotel_open') && bool(this.game.hotel_open())) ? 1 : 0;
        need = 1;
        text = str(dget(g, 'text', 'Open the highway hotel'));
        break;
      case 'moved':
        have = this.moved() ? 1 : 0;
        need = 1;
        text = str(dget(g, 'text', 'Open the dhaba on NH 48'));
        break;
      case 'rooms':
        have = this.game.has_method('hotel_rooms') ? int(this.game.hotel_rooms()) : 0;
        text = str(dget(g, 'text', '{n} hotel rooms'));
        break;
      default:
        text = kind;
    }
    // Stage 5: nothing of the old dhaba counts toward the new one's goals.
    if (bool(dget(g, 'after_reset', false)) && this._pre(this.md())) {
      have = 0;
    }
    out['have'] = mini(have, need);
    out['need'] = need;
    out['done'] = have >= need;
    out['text'] = text;
    out['n'] = kind !== 'event' ? n : need;
    return out;
  }

  /** nice(minutes x the takings a minute, at least RATE_FLOOR a minute). */
  _pay_cost(g) {
    const rate = maxf(float(this.game.reward_rate_per_min()), RATE_FLOOR);
    return Year._nice(rate * float(dget(g, 'minutes', 3.0)));
  }

  // ================================================================ helpers
  _allowed() {
    if (this._args_off) {
      return false;
    }
    if (!OS.is_debug_build()) {
      return true;
    }
    return this._args_allow || this._args_force;
  }

  _visiting() {
    return this.game.has_method('visiting') && bool(this.game.call('visiting'));
  }

  _emit_changed() {
    if (this.game !== null && this.game.has_signal('year_changed')) {
      this.game.emit_signal('year_changed');
    }
  }

  _ydef() {
    const e = this.game !== null ? this.game.get('eco') : null;
    if (is_dict(e)) {
      const y = dget(e, 'year', null);
      if (is_dict(y)) {
        return y;
      }
    }
    return {};
  }

  _months() {
    const v = dget(this._ydef(), 'months', null);
    return Array.isArray(v) ? v : [];
  }

  _event_def(id) {
    if (id === '' || this.game === null) {
      return {};
    }
    const e = this.game.get('eco');
    if (is_dict(e)) {
      const ev = dget(e, 'event', null);
      if (is_dict(ev) && is_dict(dget(ev, id, null))) {
        return ev[id];
      }
    }
    return {};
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

export default Year;
