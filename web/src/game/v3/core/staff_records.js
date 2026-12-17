// Port of scripts/v3/core/staff_records.gd @ d9433ed+ (17 Dec 2026, Godot 4.7.2). Keep in step.
//
// Module "staff" (Stage 1 of docs/year-one/build-plan.md, 17 Dec 2026): a
// personal record for every worker, ready for Stage 2's careers (loyalty,
// hikes, leave, partner). Nothing reads or shows it yet.
// Workers are keyed by their place: "cook:<station>:<n>", "waiter:<i>",
// "galla:<i>" (the game names staff by place, and a name can repeat). Every
// SYNC_S s the roster is compared with Game: a new place gets a record
// {name, role, station, joined_month (Game.year_month(), 0 = before or
// without the year), joined_day (local day number), on}; a place that is
// gone (a renovation or a move resets the staff) keeps its record with
// on = false, and a hire into it again turns it back on. Stage 2 adds the
// career fields beside these.
// Saved under save["sys"]["staff"]: {"w": {key: record}}.
// No class_name: Game loads this by path.
import {
  RefCounted, OS, Time, print, fmt, dget, dhas, dkeys, ddup, dempty, is_dict, str, int, float, bool, floorf,
} from '../../../gd/index.js';

const SYNC_S = 2.0;

export class StaffRecords extends RefCounted {
  static SYNC_S = SYNC_S;

  game = null;
  workers = {};           // key -> record
  _t = 0.0;

  setup(g) {
    this.game = g;
  }

  save_dict() {
    if (dempty(this.workers)) {
      return {};
    }
    return { w: ddup(this.workers, true) };
  }

  load_dict(d) {
    const wv = dget(d, 'w', {});
    this.workers = is_dict(wv) ? ddup(wv, true) : {};
    this._t = SYNC_S;   // sync at the first tick
  }

  reset() {
    this.workers = {};
    this._t = SYNC_S;
  }

  tick(delta) {
    this._t += delta;
    if (this._t < SYNC_S) {
      return;
    }
    this._t = 0.0;
    this.sync();
  }

  /** Records every worker on the floor now; returns how many were new. */
  sync() {
    if (this.game === null || !this.game.is_tutorial_done()) {
      return 0;
    }
    if (this.game.has_method('visiting') && bool(this.game.call('visiting'))) {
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
      this.workers[key] = {
        name: h['name'], role: h['role'], station: h['station'],
        joined_month: this.game.has_method('year_month') ? int(this.game.year_month()) : 0,
        joined_day: this._today(), on: true,
      };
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

  /** {key: record} (a copy; Stage 2 and the tests read it). */
  records() {
    return ddup(this.workers, true);
  }

  _today() {
    const now = this.game.has_method('now_unix') ? int(this.game.call('now_unix')) : int(Time.get_unix_time_from_system());
    const local = now + int(dget(Time.get_time_zone_from_system(), 'bias', 0)) * 60;
    return int(floorf(float(local) / 86400.0));
  }
}

export default StaffRecords;
