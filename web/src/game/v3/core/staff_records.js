// Port of scripts/v3/core/staff_records.gd @ 6463124+ (17 Dec 2026, Stage 3, Godot 4.7.2). Keep in step.
//
// Stage 3 (17 Dec 2026): a month's story_stay {name, station, from} (July:
// a big city hotel wants Pinky) is a scripted stay offer, given STORY_AFTER_S
// into the month's play whatever the day's moment, hearts or the weekly
// limit: PAY TO STAY (+15) or RANI TALKS (free, always: the story's
// answer, +5); no LET GO and no time limit. The answer is kept in "kept"
// {month: opt}; the month's goal kind "kept" reads kept().
//
// Module "staff": a personal record for every worker (Stage 1, 17 Dec 2026)
// and, from Stage 2 (17 Dec 2026, docs/year-one/build-plan.md; the agreed
// design "Dhaba Rush: 12-Month Story, Progression and Staff", "Staff
// careers"), their careers. Careers run only while the 12-month year runs
// (Game.year_on()); an old save keeps today's staff.
// Records: workers are keyed by their place: "cook:<station>:<n>",
// "waiter:<i>", "galla:<i>". Every SYNC_S s the roster is compared with
// Game: a new place gets a record; a place that is gone keeps its record
// with on = false.
// Record: {name, role, station, joined_month, joined_day, on, loy, hikes [Lv
// milestones paid], ask_m, ask_after (unix), leave_until (unix), partner,
// day_last, wk, wk_n}.
// Loyalty 0..100, five hearts (one per 20); a new hire starts at 1 heart.
//  - 2 hearts: asks for a hike at its level milestones (Lv 25, 50, 100), at
//    most one ask a year month. Owner, 17 Dec: a hike never blocks
//    levelling. PAY +10; NOT NOW -10 and it asks again after 3 days.
//  - 3 hearts: works 5 % faster (a cook: its counter's share of cooks).
//  - 4 hearts: tips worth 5 % of an equal share of the takings.
//  - 5 hearts: junior partnership with Lv 100 and 6 year months served,
//    while the month allows partners (partners_max), at most MAX_PARTNERS;
//    each adds 2 h to the away limit (up to 10 h) and 10 % to the away rate
//    (up to 55 %) and keeps partner_cut of their counter's sales.
// Loyalty grows by 1 for each real local day on the floor, at most WEEK_DAYS
// a week. Payday (local Saturday) +5 for everyone; the festival bonus none
// -5 / standard +10 / generous +20 (generous: +10 % speed for the rest of the
// month and a gift box).
// Staff moments: one a local day (payday on Saturdays; else a hike ask; else
// a partner offer; else, at most once a week, a stay incentive; else a
// thank-you). The first comes MOMENT_AFTER_S into the year's first day.
// Saved under save["sys"]["staff"]: {w, m, md, stay_day, bonus, gen_m}.
// No class_name: Game loads this by path.
import {
  RefCounted, OS, Time, print, fmt, dget, dhas, dkeys, ddup, dempty, derase, is_dict, str, int, float, bool,
  floorf, roundf, pow, log, clampi, mini, maxi, maxf, minf, posmod,
} from '../../../gd/index.js';
import { Analytics } from '../../autoload.js';

const SYNC_S = 2.0;
const HEART = 20;
const START_LOY = 20;
const MILESTONES = [25, 50, 100];
const WEEK_DAYS = 5;
const MAX_PARTNERS = 3;
const LEAVE_S = 2 * 86400;
const STAY_ANSWER_S = 86400;
const ASK_AGAIN_S = 3 * 86400;
// A worker is never offered a job elsewhere before this many days on the floor.
const STAY_MIN_DAYS = 3;
const MOMENT_AFTER_S = 600.0;
// Stage 3: a month's scripted stay offer comes this far into its play.
const STORY_AFTER_S = 120.0;
// Stage 4: a declined story partner offer comes back this much later (play).
const STORY_AGAIN_S = 240.0;
const RATE_FLOOR = 30.0;
const DEF = {
  hike_minutes: 5.0, partner_minutes: 20.0, story_partner_minutes: 12.0, partner_cut: 0.1, stay_minutes: 5.0,
  bonus_minutes: [0.0, 3.0, 6.0], gift_box_minutes: 2.0, partner_hours: 2.0, partner_rate: 0.1,
  cap_hours_max: 10.0, rate_max: 0.55,
};
// Thank-you lines ({name}); English msgids (Hindi frozen).
const THANKS = [
  '{name} says thank you for the new kulhads.',
  '{name} brought sweets from home for everyone.',
  "{name}'s mother sent her blessings for the dhaba.",
  '{name} stayed late to scrub the counter till it shone.',
  '{name} says the travellers asked for you by name today.',
  '{name} taught the new boy how to carry four glasses at once.',
];
const ROLE_NAMES = { cook: 'COOK', waiter: 'WAITER', cashier: 'CASHIER' };

export class StaffRecords extends RefCounted {
  static SYNC_S = SYNC_S;
  static HEART = HEART;
  static START_LOY = START_LOY;
  static MILESTONES = MILESTONES;
  static WEEK_DAYS = WEEK_DAYS;
  static MAX_PARTNERS = MAX_PARTNERS;
  static LEAVE_S = LEAVE_S;
  static STAY_ANSWER_S = STAY_ANSWER_S;
  static ASK_AGAIN_S = ASK_AGAIN_S;
  static STAY_MIN_DAYS = STAY_MIN_DAYS;
  static MOMENT_AFTER_S = MOMENT_AFTER_S;
  static RATE_FLOOR = RATE_FLOOR;
  static DEF = DEF;
  static THANKS = THANKS;
  static ROLE_NAMES = ROLE_NAMES;

  game = null;
  workers = {};           // key -> record
  moment = {};            // the moment waiting for an answer ({} = none)
  moment_day = -1;        // local day of the last moment given
  stay_day = -100000;     // local day of the last stay incentive
  bonus = {};             // year month (str) -> "none" | "standard" | "generous"
  gen_month = 0;          // the month a generous bonus speeds up (0 = none)
  kept_m = {};            // Stage 3: year month (str) -> the story stay's answer
  sp_next = 0.0;          // Stage 4: month play seconds before the next story partner offer
  _t = 0.0;
  _quote = {};            // option id -> price as last shown

  setup(g) {
    this.game = g;
  }

  save_dict() {
    if (dempty(this.workers) && dempty(this.moment) && dempty(this.bonus)) {
      return {};
    }
    return {
      w: ddup(this.workers, true), m: ddup(this.moment, true), md: this.moment_day, stay_day: this.stay_day,
      bonus: ddup(this.bonus), gen_m: this.gen_month, kept: ddup(this.kept_m), sp_next: this.sp_next,
    };
  }

  load_dict(d) {
    const wv = dget(d, 'w', {});
    this.workers = is_dict(wv) ? ddup(wv, true) : {};
    for (const k of dkeys(this.workers)) {
      if (is_dict(this.workers[k])) {
        this._fill(this.workers[k]);
      }
    }
    const mv = dget(d, 'm', {});
    this.moment = is_dict(mv) ? ddup(mv, true) : {};
    this.moment_day = int(dget(d, 'md', -1));
    this.stay_day = int(dget(d, 'stay_day', -100000));
    const bv = dget(d, 'bonus', {});
    this.bonus = is_dict(bv) ? ddup(bv) : {};
    this.gen_month = int(dget(d, 'gen_m', 0));
    const kv = dget(d, 'kept', {});
    this.kept_m = is_dict(kv) ? ddup(kv) : {};
    this.sp_next = float(dget(d, 'sp_next', 0.0));
    this._quote = {};
    this._t = SYNC_S;   // sync at the first tick
  }

  reset() {
    this.workers = {};
    this.moment = {};
    this.moment_day = -1;
    this.stay_day = -100000;
    this.bonus = {};
    this.gen_month = 0;
    this.kept_m = {};
    this.sp_next = 0.0;
    this._quote = {};
    this._t = SYNC_S;
  }

  /** Stage 5: the move to the next highway. The branch's manager (Pinky) stays at
   *  the old dhaba: her record leaves the counter ("branch:<counter>", off the
   *  floor; a partner stays a partner), and the counter's other cooks keep their
   *  records under the names of the new line-up (module "branch" cook_name()). */
  on_promoted(kind) {
    if (kind !== 'move' || !this.game.has_method('branch_on') || !bool(this.game.call('branch_on'))) {
      return;
    }
    const boss = str(dget(this.game.call('branch_state'), 'manager', ''));
    for (const sid of this.game.station_ids()) {
      const id = str(sid);
      const old = {};
      let mine = false;
      const mykeys = Object.keys(this.workers).filter((key) => key.startsWith('cook:' + id + ':'));
      for (const key of mykeys) {
        const nm = str(dget(this.workers[key], 'name', ''));
        if (nm === boss) {
          mine = true;
        }
        old[nm] = this.workers[key];
      }
      if (!mine) {
        continue;
      }
      for (const key of mykeys) {
        delete this.workers[key];
      }
      const b = old[boss];
      b['on'] = false;
      this.workers['branch:' + id] = b;
      for (let k = 0; k < 3; k++) {
        const nm = str(this.game.station_staff_name(id, k));
        if (nm in old && nm !== boss) {
          this.workers[fmt('cook:%s:%d', id, k)] = old[nm];
          delete old[nm];
        }
      }
      if (str(dget(this.moment, 'key', '')).startsWith('cook:' + id + ':')) {
        this.moment = {};
      }
      print(fmt('[staff] %s stays to run the old dhaba', boss));
    }
  }

  tick(delta) {
    this._t += delta;
    if (this._t < SYNC_S) {
      return;
    }
    this._t = 0.0;
    this.sync();
    if (this.careers_on()) {
      this._days();
      this._check_moment();
    }
  }

  // ================================================================ records
  /** Records every worker on the floor now; returns how many were new. */
  sync() {
    if (this.game === null || !this.game.is_tutorial_done()) {
      return 0;
    }
    if (this._visiting()) {
      return 0;
    }
    const here = {};
    for (const sid of this.game.station_ids()) {
      const id = str(sid);
      if (!this.game.is_built(id)) {
        continue;
      }
      const ne = int(this.game.station_employees(id));
      for (let n = 0; n < ne; n++) {
        here[fmt('cook:%s:%d', id, n)] = { name: str(this.game.station_staff_name(id, n)), role: 'cook', station: id };
      }
    }
    const nw = int(this.game.waiter_count());
    for (let i = 0; i < nw; i++) {
      here[fmt('waiter:%d', i)] = { name: str(this.game.waiter_staff_name(i)), role: 'waiter', station: '' };
    }
    const ng = int(this.game.galla_count());
    for (let i = 0; i < ng; i++) {
      here[fmt('galla:%d', i)] = { name: str(this.game.galla_staff_name(i)), role: 'cashier', station: '' };
    }
    let added = 0;
    for (const key of dkeys(here)) {
      const h = here[key];
      if (dhas(this.workers, key) && is_dict(this.workers[key])) {
        const r = this.workers[key];
        r['on'] = true;
        r['name'] = h['name'];
        continue;
      }
      const rec = {
        name: h['name'], role: h['role'], station: h['station'],
        joined_month: this.game.has_method('year_month') ? int(this.game.year_month()) : 0,
        joined_day: this._today(), on: true,
      };
      this._fill(rec);
      this.workers[key] = rec;
      added += 1;
    }
    for (const key of dkeys(this.workers)) {
      if (!dhas(here, key) && is_dict(this.workers[key])) {
        this.workers[key]['on'] = false;
      }
    }
    if (added > 0) {
      if (OS.is_debug_build()) {
        print(fmt('[staff] %d new worker record(s), %d in all', added, dkeys(this.workers).size()));
      }
      this.game.request_save();
    }
    return added;
  }

  /** {key: record} (a copy; the tests read it). */
  records() {
    return ddup(this.workers, true);
  }

  /** The career fields a record from Stage 1 (or a new hire) lacks. */
  _fill(r) {
    if (!dhas(r, 'loy')) {
      r['loy'] = START_LOY;
    }
    if (!dhas(r, 'hikes')) {
      r['hikes'] = [];
    }
    for (const k of ['ask_m', 'ask_after', 'leave_until', 'wk', 'wk_n']) {
      if (!dhas(r, k)) {
        r[k] = 0;
      }
    }
    if (!dhas(r, 'partner')) {
      r['partner'] = false;
    }
    if (!dhas(r, 'day_last')) {
      r['day_last'] = int(dget(r, 'joined_day', this._today()));
    }
  }

  // ================================================================ public (Game delegates here)
  /** Careers run (the 12-month year runs). */
  careers_on() {
    return this.game !== null && this.game.has_method('year_on') && bool(this.game.call('year_on'));
  }

  static hearts_of(loy) {
    return clampi(int(Math.floor(float(loy) / float(HEART))), 0, 5);
  }

  /** The workers on the floor: [{key, name, role, station, hearts, loy, leave,
   *  partner, level}], cooks first. */
  team() {
    const out = [];
    for (const key of dkeys(this.workers)) {
      const r = this.workers[key];
      if (!bool(dget(r, 'on', false))) {
        continue;
      }
      out.push({
        key: key, name: str(r['name']), role: str(r['role']), station: str(r['station']),
        hearts: StaffRecords.hearts_of(int(r['loy'])), loy: int(r['loy']), leave: this._on_leave(r),
        partner: bool(r['partner']), level: this._level(str(key)),
      });
    }
    out.sort_custom((a, b) => str(a['key']) < str(b['key']));
    return out;
  }

  /** The moment waiting for an answer, ready for the card; {} when none. */
  moment_state() {
    if (!this.careers_on() || dempty(this.moment)) {
      return {};
    }
    return this._present(this.moment);
  }

  /** The month's festival bonus as a moment for the card ({} when none or decided). */
  bonus_state() {
    const title = this._bonus_title();
    if (!this.careers_on() || title === '' || this.bonus_decided()) {
      return {};
    }
    return this._present({ kind: 'bonus', key: '', title: title });
  }

  bonus_decided() {
    return dhas(this.bonus, str(this._month()));
  }

  /** Stage 3: the month's story_stay worker was kept (true when the month has none). */
  kept() {
    if (dempty(this._story_def())) {
      return true;
    }
    return dhas(this.kept_m, str(this._month()));
  }

  /** Answers the moment (`kind` "bonus" answers the festival bonus) with
   *  option `opt`. False when the option cannot be taken. */
  answer(kind, opt) {
    if (!this.careers_on()) {
      return false;
    }
    if (kind === 'bonus') {
      return this._answer_bonus(opt);
    }
    if (dempty(this.moment) || str(dget(this.moment, 'kind', '')) !== kind) {
      return false;
    }
    const key = str(dget(this.moment, 'key', ''));
    const r = is_dict(dget(this.workers, key, null)) ? this.workers[key] : {};
    switch (kind) {
      case 'payday':
        for (const k of dkeys(this.workers)) {
          if (bool(dget(this.workers[k], 'on', false))) {
            this._add(this.workers[k], 5);
          }
        }
        break;
      case 'hike': {
        if (dempty(r)) {
          return this._drop('no worker');
        }
        const m = int(dget(this.moment, 'lv', 25));
        if (opt === 'pay') {
          if (!this._spend('hike', 'hike:' + key)) {
            return false;
          }
          r['hikes'].push(m);
          this._add(r, 10);
        } else {
          this._add(r, -10);
          r['ask_after'] = this._now() + ASK_AGAIN_S;
          r['ask_m'] = 0;
        }
        break;
      }
      case 'stay': {
        if (dempty(r)) {
          return this._drop('no worker');
        }
        const story = bool(dget(this.moment, 'story', false));
        if (opt === 'pay') {
          if (!this._spend('stay', 'stay:' + key)) {
            return false;
          }
          this._add(r, 15);
        } else if (opt === 'talk') {
          if (story) {
            this._add(r, 5);
          } else if (StaffRecords.hearts_of(int(r['loy'])) < 2) {
            return false;
          }
        } else if (story) {
          return false;   // the story offer has no LET GO
        } else {
          r['leave_until'] = this._now() + LEAVE_S;
        }
        if (story) {
          this.kept_m[str(int(dget(this.moment, 'm', this._month())))] = opt;
        }
        break;
      }
      case 'partner':
        if (dempty(r)) {
          return this._drop('no worker');
        }
        if (opt === 'make') {
          if (this.partners() >= MAX_PARTNERS || !this._spend('partner', 'partner:' + key)) {
            return false;
          }
          r['partner'] = true;
          print(fmt('[staff] %s is a junior partner (%d)', str(r['name']), this.partners()));
        } else if (bool(dget(this.moment, 'story', false))) {
          this.sp_next = float(dget(this.game.call('year_state'), 'play_s', 0.0)) + STORY_AGAIN_S;
        }
        break;
      case 'thanks':
        if (!dempty(r)) {
          this._add(r, 3);
        }
        break;
    }
    Analytics.event('staff_moment', { kind: kind, answer: opt, month: this._month() });
    print(fmt('[staff] moment %s answered %s', kind, opt));
    this.moment = {};
    this._quote = {};
    this._emit();
    this.game.request_save();
    return true;
  }

  /** The salaam's day-7 staff gift: +amount loyalty for everyone on the floor. */
  gift(amount) {
    if (!this.careers_on()) {
      return;
    }
    for (const k of dkeys(this.workers)) {
      if (bool(dget(this.workers[k], 'on', false))) {
        this._add(this.workers[k], amount);
      }
    }
    print(fmt('[staff] staff gift +%d', amount));
    this._emit();
    this.game.request_save();
  }

  partners() {
    let n = 0;
    for (const k of dkeys(this.workers)) {
      if (bool(dget(this.workers[k], 'partner', false))) {
        n += 1;
      }
    }
    return n;
  }

  /** x the counter's speed (1.0 when careers are off). */
  station_mult(id) {
    if (!this.careers_on()) {
      return 1.0;
    }
    let n = 0;
    let good = 0;
    let away = 0;
    for (const k of dkeys(this.workers)) {
      const r = this.workers[k];
      if (!bool(dget(r, 'on', false)) || str(dget(r, 'role', '')) !== 'cook' || str(dget(r, 'station', '')) !== id) {
        continue;
      }
      n += 1;
      if (StaffRecords.hearts_of(int(r['loy'])) >= 3) {
        good += 1;
      }
      if (this._on_leave(r)) {
        away += 1;
      }
    }
    if (n === 0) {
      return this._gen();
    }
    return (1.0 + 0.05 * float(good) / float(n)) * (1.0 - 0.2 * float(away) / float(n)) * this._gen();
  }

  /** x a waiter's / cashier's speed (role "waiter" / "galla", index i). */
  person_mult(role, i) {
    if (!this.careers_on()) {
      return 1.0;
    }
    const r = dget(this.workers, fmt('%s:%d', role, i), null);
    if (!is_dict(r)) {
      return this._gen();
    }
    let m = StaffRecords.hearts_of(int(r['loy'])) >= 3 ? 1.05 : 1.0;
    if (this._on_leave(r)) {
      m *= 0.8;
    }
    return m * this._gen();
  }

  /** x the takings (1.0 when off): the 4-heart regulars' tips less the partners' cut. */
  income_mult() {
    if (!this.careers_on()) {
      return 1.0;
    }
    let n = 0;
    let tips = 0;
    let cut = 0.0;
    const c = float(this._cfg('partner_cut'));
    for (const k of dkeys(this.workers)) {
      const r = this.workers[k];
      if (!bool(dget(r, 'on', false))) {
        continue;
      }
      n += 1;
      if (StaffRecords.hearts_of(int(r['loy'])) >= 4) {
        tips += 1;
      }
    }
    for (const k of dkeys(this.workers)) {
      const r = this.workers[k];
      if (!bool(dget(r, 'partner', false)) || !bool(dget(r, 'on', false))) {
        continue;
      }
      if (str(dget(r, 'role', '')) === 'cook' && this.game.has_method('order_share')) {
        cut += c * float(this.game.order_share(str(r['station'])));
      } else {
        cut += c / float(maxi(1, n));
      }
    }
    return maxf(0.1, 1.0 + 0.05 * float(tips) / float(maxi(1, n)) - cut);
  }

  /** Away limit seconds with the partners' hours (up to cap_hours_max). */
  cap_s(base_s) {
    if (!this.careers_on() || this.partners() <= 0) {
      return base_s;
    }
    return minf(base_s + float(this.partners()) * float(this._cfg('partner_hours')) * 3600.0,
      maxf(base_s, float(this._cfg('cap_hours_max')) * 3600.0));
  }

  /** The away rate with the partners' share (up to rate_max). */
  away_rate(base) {
    if (!this.careers_on() || this.partners() <= 0) {
      return base;
    }
    return minf(base + float(this.partners()) * float(this._cfg('partner_rate')), maxf(base, float(this._cfg('rate_max'))));
  }

  /** Debug / tests: set a worker's loyalty; make a moment of `kind` now. */
  debug_loyalty(key, loy) {
    if (is_dict(dget(this.workers, key, null))) {
      this.workers[key]['loy'] = clampi(loy, 0, 100);
      this._emit();
    }
  }

  debug_moment(kind) {
    const m = this._make(kind);
    if (dempty(m)) {
      return false;
    }
    this.moment = m;
    this.moment_day = this._today();
    this._emit();
    return true;
  }

  // ================================================================ days and moments
  _days() {
    const today = this._today();
    let changed = false;
    for (const k of dkeys(this.workers)) {
      const r = this.workers[k];
      if (!bool(dget(r, 'on', false))) {
        r['day_last'] = maxi(int(r['day_last']), today);
        continue;
      }
      const gain = today - int(r['day_last']);
      if (gain <= 0) {
        continue;
      }
      r['day_last'] = today;
      const wk = Math.trunc(today / 7);
      if (int(r['wk']) !== wk) {
        r['wk'] = wk;
        r['wk_n'] = 0;
      }
      const add = mini(gain, WEEK_DAYS - int(r['wk_n']));
      if (add > 0) {
        r['wk_n'] = int(r['wk_n']) + add;
        this._add(r, add);
        changed = true;
      }
    }
    // A payday left unanswered ends with its Saturday; a stay left 24 h is a LET GO.
    if (!dempty(this.moment)) {
      const kind = str(dget(this.moment, 'kind', ''));
      if (kind === 'payday' && today > int(dget(this.moment, 'day', today))) {
        print('[staff] payday missed');
        this.moment = {};
        changed = true;
      } else if (kind === 'stay' && !bool(dget(this.moment, 'story', false)) && this._now() >= int(dget(this.moment, 'until', 0))) {
        const r = dget(this.workers, str(dget(this.moment, 'key', '')), null);
        if (is_dict(r)) {
          r['leave_until'] = this._now() + LEAVE_S;
        }
        print("[staff] stay unanswered: two days' leave");
        this.moment = {};
        changed = true;
      }
    }
    if (changed) {
      this._emit();
      this.game.request_save();
    }
  }

  _check_moment() {
    if (this._visiting() || dempty(this.workers)) {
      return;
    }
    // Stage 3: the month's story offer may replace a waiting thank-you (an
    // unanswered thank-you must not hold up the month's goal).
    if ((dempty(this.moment) || str(dget(this.moment, 'kind', '')) === 'thanks') && (this._story_due() || this._story_partner_due())) {
      return;
    }
    if (!dempty(this.moment)) {
      return;
    }
    const today = this._today();
    if (today <= this.moment_day) {
      return;
    }
    if (this.moment_day < 0 && float(dget(this.game.call('year_state'), 'play_s', 0.0)) < MOMENT_AFTER_S
        && int(this.game.year_month()) <= 1) {
      return;
    }
    let kind = 'thanks';
    if (this._weekday() === 6) {
      kind = 'payday';
    } else if (this._hike_due() !== '') {
      kind = 'hike';
    } else if (this._partner_due() !== '') {
      kind = 'partner';
    } else if (today - this.stay_day >= 7 && this._stay_pick() !== '') {
      kind = 'stay';
    }
    let m = this._make(kind);
    if (dempty(m) && kind !== 'thanks') {
      m = this._make('thanks');
    }
    if (dempty(m)) {
      return;
    }
    this.moment = m;
    this.moment_day = today;
    if (str(m['kind']) === 'stay') {
      this.stay_day = today;
    }
    if (str(m['kind']) === 'hike') {
      this.workers[str(m['key'])]['ask_m'] = this._month();
    }
    print(fmt('[staff] moment %s (%s)', str(m['kind']), str(dget(m, 'key', ''))));
    Analytics.event('staff_moment_new', { kind: str(m['kind']), month: this._month() });
    this._emit();
    this.game.request_save();
  }

  _make(kind) {
    const today = this._today();
    switch (kind) {
      case 'payday':
        return { kind: 'payday', key: '', day: today };
      case 'hike': {
        const k = this._hike_due();
        if (k === '') {
          return {};
        }
        return { kind: 'hike', key: k, lv: this._due_milestone(k) };
      }
      case 'partner': {
        const k2 = this._partner_due();
        return k2 === '' ? {} : { kind: 'partner', key: k2 };
      }
      case 'stay': {
        const k3 = this._stay_pick();
        return k3 === '' ? {} : { kind: 'stay', key: k3, until: this._now() + STAY_ANSWER_S };
      }
      case 'thanks': {
        const on = [];
        for (const k4 of dkeys(this.workers)) {
          if (bool(dget(this.workers[k4], 'on', false))) {
            on.push(k4);
          }
        }
        if (on.is_empty()) {
          return {};
        }
        on.gsort();
        return { kind: 'thanks', key: on[posmod(today, on.size())], line: posmod(today, THANKS.size()) };
      }
    }
    return {};
  }

  _hike_due() {
    const keys = dkeys(this.workers);
    keys.gsort();
    for (const k of keys) {
      const r = this.workers[k];
      if (!bool(dget(r, 'on', false)) || StaffRecords.hearts_of(int(r['loy'])) < 2 || this._now() < int(r['ask_after'])) {
        continue;
      }
      if (int(r['ask_m']) === this._month() && this._month() > 0) {
        continue;
      }
      if (this._due_milestone(str(k)) > 0) {
        return str(k);
      }
    }
    return '';
  }

  _due_milestone(key) {
    const r = dget(this.workers, key, {});
    const lv = this._level(key);
    for (const m of MILESTONES) {
      if (lv >= int(m) && !dget(r, 'hikes', []).has(int(m))) {
        return int(m);
      }
    }
    return 0;
  }

  _partner_due() {
    // The month's partners_max (a month without it allows none).
    const md = this.game.has_method('year_month_data') ? this.game.call('year_month_data') : {};
    if (this.partners() >= mini(MAX_PARTNERS, int(dget(md, 'partners_max', 0)))) {
      return '';
    }
    const keys = dkeys(this.workers);
    keys.gsort();
    for (const k of keys) {
      const r = this.workers[k];
      if (!bool(dget(r, 'on', false)) || bool(r['partner']) || StaffRecords.hearts_of(int(r['loy'])) < 5) {
        continue;
      }
      if (this._level(str(k)) >= 100 && this._month() - int(dget(r, 'joined_month', 0)) >= 6) {
        return str(k);
      }
    }
    return '';
  }

  _stay_pick() {
    const keys = dkeys(this.workers);
    keys.gsort();
    let low = '';
    for (const k of keys) {
      const r = this.workers[k];
      if (!bool(dget(r, 'on', false)) || bool(r['partner']) || this._on_leave(r) || StaffRecords.hearts_of(int(r['loy'])) >= 3) {
        continue;
      }
      // Nobody is poached in their first days (17 Dec pace run: a stay offer
      // on the year's first day sent a worker on leave at once).
      if (this._today() - int(dget(r, 'joined_day', 0)) < STAY_MIN_DAYS) {
        continue;
      }
      if (low === '' || int(r['loy']) < int(this.workers[low]['loy'])) {
        low = str(k);
      }
    }
    return low;
  }

  /** Stage 3: the month's story_stay {name, station, from} ({} = none). */
  _story_def() {
    const md = this.game !== null && this.game.has_method('year_month_data') ? this.game.call('year_month_data') : {};
    const v = dget(md, 'story_stay', null);
    return is_dict(v) ? v : {};
  }

  /** Stage 3: gives the month's scripted stay offer when it is due (true = given). */
  _story_due() {
    const sd = this._story_def();
    if (dempty(sd) || dhas(this.kept_m, str(this._month()))) {
      return false;
    }
    if (float(dget(this.game.call('year_state'), 'play_s', 0.0)) < STORY_AFTER_S) {
      return false;
    }
    const key = this._story_worker(str(dget(sd, 'name', '')), str(dget(sd, 'station', '')));
    if (key === '') {
      return false;
    }
    const r = this.workers[key];
    r['leave_until'] = 0;
    this.moment = {kind: 'stay', key: key, story: true, m: this._month(), from: str(dget(sd, 'from', '')), until: 0};
    print(fmt('[staff] story stay offer for %s (%s)', str(r['name']), key));
    Analytics.event('staff_moment_new', {kind: 'story_stay', month: this._month()});
    this._emit();
    this.game.request_save();
    return true;
  }

  /** Stage 4: gives the month's scripted partner offer when it is due (true = given). */
  _story_partner_due() {
    const md = this.game.has_method('year_month_data') ? this.game.call('year_month_data') : {};
    const sp = dget(md, 'story_partner', null);
    if (!is_dict(sp)) {
      return false;
    }
    if (this.partners() >= mini(MAX_PARTNERS, int(dget(md, 'partners_max', 0)))) {
      return false;
    }
    const play = float(dget(this.game.call('year_state'), 'play_s', 0.0));
    if (play < STORY_AFTER_S || play < this.sp_next) {
      return false;
    }
    let key = '';
    if (str(dget(sp, 'pick', '')) === 'loyal') {
      let best = -1;
      const keys = dkeys(this.workers);
      keys.gsort();
      for (const k of keys) {
        const r0 = this.workers[k];
        if (bool(dget(r0, 'on', false)) && !bool(dget(r0, 'partner', false)) && int(dget(r0, 'loy', 0)) > best) {
          best = int(dget(r0, 'loy', 0));
          key = str(k);
        }
      }
    } else {
      key = this._story_worker(str(dget(sp, 'name', '')), str(dget(sp, 'station', '')));
      if (key !== '' && bool(dget(this.workers[key], 'partner', false))) {
        key = '';
      }
    }
    if (key === '') {
      return false;
    }
    this.moment = {kind: 'partner', key: key, story: true, m: this._month()};
    print(fmt('[staff] story partner offer for %s (%s)', str(this.workers[key]['name']), key));
    Analytics.event('staff_moment_new', {kind: 'story_partner', month: this._month()});
    this._emit();
    this.game.request_save();
    return true;
  }

  /** The record of the worker called `nm` (on the floor; a cook of `station`
   *  first), else the first cook of `station` ("" = none). */
  _story_worker(nm, station) {
    const keys = dkeys(this.workers);
    keys.gsort();
    let fallback = '';
    for (const k of keys) {
      const r = this.workers[k];
      if (!bool(dget(r, 'on', false))) {
        continue;
      }
      if (str(dget(r, 'name', '')) === nm && (station === '' || str(dget(r, 'station', '')) === station)) {
        return str(k);
      }
      if (fallback === '' && str(k).begins_with(fmt('cook:%s:', station))) {
        fallback = str(k);
      }
    }
    for (const k of keys) {
      const r2 = this.workers[k];
      if (bool(dget(r2, 'on', false)) && str(dget(r2, 'name', '')) === nm) {
        return str(k);
      }
    }
    return fallback;
  }

  /** The moment as the card shows it. */
  _present(m) {
    const kind = str(dget(m, 'kind', ''));
    const key = str(dget(m, 'key', ''));
    const r = is_dict(dget(this.workers, key, null)) ? this.workers[key] : {};
    const nm = str(dget(r, 'name', ''));
    const out = {
      kind: kind, key: key, name: nm, role: str(dget(ROLE_NAMES, str(dget(r, 'role', '')), '')),
      hearts: !dempty(r) ? StaffRecords.hearts_of(int(dget(r, 'loy', 0))) : -1, title: '', text: '', options: [],
      story: bool(dget(m, 'story', false)),
    };
    let opts = [];
    switch (kind) {
      case 'payday':
        out['title'] = 'PAYDAY';
        out['text'] = "It's Saturday, Bhaiya: payday! Pay everyone on time and they'll remember it.";
        opts = [this._opt('pay', 'PAY WAGES', '')];
        break;
      case 'hike':
        out['title'] = nm.to_upper();
        out['text'] = fmt('%s asks for a raise now that %s at Lv %d.', nm, this._place_text(key), int(dget(m, 'lv', 25)));
        opts = [this._opt('pay', 'PAY RAISE', 'hike'), this._opt('no', 'NOT NOW', '')];
        break;
      case 'stay':
        out['title'] = nm.to_upper();
        if (bool(dget(m, 'story', false))) {
          // Stage 3: the month's story offer (no LET GO, no time limit).
          out['text'] = fmt('%s wants %s for its kitchen, and %s is thinking about it. Keep %s, Bhaiya?',
              str(dget(m, 'from', 'A big hotel in the city')), nm, nm, nm);
          opts = [this._opt('pay', 'PAY TO STAY', 'stay'), this._opt('talk', 'RANI TALKS', '')];
        } else {
          out['text'] = fmt('A hotel up the highway offered %s a job. Keep %s?', nm, nm);
          opts = [this._opt('pay', 'PAY TO STAY', 'stay'), this._opt('talk', 'RANI TALKS', ''), this._opt('go', 'LET GO', '')];
          opts[1]['can'] = StaffRecords.hearts_of(int(dget(r, 'loy', 0))) >= 2;
        }
        break;
      case 'partner':
        out['title'] = nm.to_upper();
        out['text'] = fmt('%s has run %s for six months. Make %s a junior partner?', nm, this._place_text(key, false), nm);
        if (bool(dget(m, 'story', false))) {
          out['text'] = fmt("%s has been with us through every rush, Bhaiya. Make %s a junior partner? Partners keep 10 %% of the takings they earn and keep things running while you're away.", nm, nm);
        }
        opts = [this._opt('make', 'MAKE PARTNER', 'partner'), this._opt('no', 'NOT YET', '')];
        break;
      case 'thanks':
        out['title'] = nm.to_upper();
        out['text'] = str(THANKS[clampi(int(dget(m, 'line', 0)), 0, THANKS.size() - 1)]).replaceAll('{name}', nm);
        opts = [this._opt('ok', "THAT'S NICE", '')];
        break;
      case 'bonus':
        out['title'] = str(dget(m, 'title', '')).to_upper() + ' BONUS';
        out['text'] = fmt('%s! The staff are hoping for a festival bonus, Bhaiya.', str(dget(m, 'title', '')));
        opts = [this._opt('none', 'NONE', ''), this._opt('standard', 'STANDARD', 'bonus1'), this._opt('generous', 'GENEROUS', 'bonus2')];
        break;
    }
    out['options'] = opts;
    return out;
  }

  _opt(id, caption, price) {
    let cost = 0.0;
    if (price !== '') {
      cost = this._price(price);
      this._quote[price] = cost;
    }
    return { id: id, caption: caption, cost: cost, can: cost <= 0.0 || this.game.can_afford(cost) };
  }

  _place_text(key, at = true) {
    const r = dget(this.workers, key, {});
    if (str(dget(r, 'role', '')) === 'cook') {
      const st = str(dget(this.game.station_def(str(r['station'])), 'name', r['station'])).to_lower();
      return at ? fmt('the %s is', st) : fmt('the %s', st);
    }
    return at ? fmt('%s is', str(dget(r, 'name', ''))) : 'the floor';
  }

  _answer_bonus(opt) {
    if (this._bonus_title() === '' || this.bonus_decided()) {
      return false;
    }
    let add = -5;
    if (opt === 'standard' || opt === 'generous') {
      const p = opt === 'standard' ? 'bonus1' : 'bonus2';
      if (!this._spend(p, 'bonus:' + opt)) {
        return false;
      }
      add = opt === 'standard' ? 10 : 20;
    } else if (opt !== 'none') {
      return false;
    }
    this.bonus[str(this._month())] = opt;
    for (const k of dkeys(this.workers)) {
      if (bool(dget(this.workers[k], 'on', false))) {
        this._add(this.workers[k], add);
      }
    }
    if (opt === 'generous') {
      this.gen_month = this._month();
      const box = StaffRecords._nice(this._rate() * float(this._cfg('gift_box_minutes')));
      this.game.add_reward(box, 'staff_gift_box');
      print(fmt('[staff] gift box from the staff +%.2f', box));
    }
    Analytics.event('staff_bonus', { month: this._month(), choice: opt });
    print(fmt('[staff] festival bonus: %s', opt));
    this._quote = {};
    this._emit();
    this.game.request_save();
    return true;
  }

  // ================================================================ helpers
  _add(r, n) {
    r['loy'] = clampi(int(dget(r, 'loy', START_LOY)) + n, 0, 100);
  }

  _on_leave(r) {
    return int(dget(r, 'leave_until', 0)) > this._now();
  }

  _gen() {
    return this.gen_month > 0 && this.gen_month === this._month() ? 1.1 : 1.0;
  }

  _level(key) {
    const parts = key.split(':');
    if (parts.length >= 2 && parts[0] === 'cook') {
      return int(this.game.station_level(parts[1]));
    }
    if (parts.length >= 2 && parts[0] === 'waiter') {
      return int(this.game.waiter_level(int(parts[1])));
    }
    if (parts.length >= 2 && parts[0] === 'galla') {
      return int(this.game.galla_level(int(parts[1])));
    }
    return 0;
  }

  _drop(why) {
    print(fmt('[staff] moment dropped: %s', why));
    this.moment = {};
    this._emit();
    return true;
  }

  _spend(price, what) {
    let cost = float(dget(this._quote, price, -1.0));
    if (cost <= 0.0) {
      cost = this._price(price);
    }
    return this.game.spend(cost, what);
  }

  _price(which) {
    let mins = 0.0;
    switch (which) {
      case 'hike':
        mins = float(this._cfg('hike_minutes'));
        break;
      case 'stay':
        mins = float(this._cfg('stay_minutes'));
        break;
      case 'partner':
        mins = float(this._cfg(bool(dget(this.moment, 'story', false)) ? 'story_partner_minutes' : 'partner_minutes'));
        break;
      case 'bonus1':
      case 'bonus2': {
        const bm = this._cfg('bonus_minutes');
        const arr = Array.isArray(bm) ? bm : [0.0, 3.0, 6.0];
        mins = arr.size() > 2 ? float(arr[which === 'bonus1' ? 1 : 2]) : 3.0;
        break;
      }
    }
    return StaffRecords._nice(this._rate() * mins);
  }

  _rate() {
    return maxf(float(this.game.reward_rate_per_min()), RATE_FLOOR);
  }

  _bonus_title() {
    const md = this.game.has_method('year_month_data') ? this.game.call('year_month_data') : {};
    return str(dget(md, 'bonus', ''));
  }

  _month() {
    return this.game !== null && this.game.has_method('year_month') ? int(this.game.year_month()) : 0;
  }

  _cfg(key) {
    const e = this.game !== null ? this.game.get('eco') : null;
    if (is_dict(e)) {
      const y = dget(e, 'year', null);
      if (is_dict(y) && is_dict(dget(y, 'staff', null)) && dhas(y['staff'], key)) {
        return y['staff'][key];
      }
    }
    return DEF[key];
  }

  _visiting() {
    return this.game.has_method('visiting') && bool(this.game.call('visiting'));
  }

  _emit() {
    if (this.game !== null && this.game.has_signal('staff_changed')) {
      this.game.emit_signal('staff_changed');
    }
  }

  _now() {
    return this.game.has_method('now_unix') ? int(this.game.call('now_unix')) : int(Time.get_unix_time_from_system());
  }

  _today() {
    const local = this._now() + int(dget(Time.get_time_zone_from_system(), 'bias', 0)) * 60;
    return int(floorf(float(local) / 86400.0));
  }

  /** Local weekday now (0 = Sunday .. 6 = Saturday). */
  _weekday() {
    return int(Time.get_date_dict_from_unix_time(this._now() + int(dget(Time.get_time_zone_from_system(), 'bias', 0)) * 60)['weekday']);
  }

  static _nice(v) {
    if (v <= 0.0) {
      return 0.0;
    }
    const mag = pow(10.0, floorf(log(v) / log(10.0)) - 1.0);
    return roundf(v / mag) * mag;
  }
}

export default StaffRecords;
