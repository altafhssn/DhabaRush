// Port of scripts/v3/core/readout.gd @ 4d42830 (Godot 4.7.2). Keep in step.
//
// W1-SYSTEMS, module "readout" (plan 2.1 / 2.2; C2.4, C2.5, C2.6, C2.7):
// the single bottleneck source. Game delegates bottleneck_state(),
// bottleneck_rows(), bottleneck_fix(), road_line(), waiter_need() and
// station_help() here, and Game.signboard_offer() reads road_capped(); the
// NEXT chip, its ladder, the sheet banner and ribbons and the HUD meter all
// read the same numbers, so they never disagree.
//
// Rates are travellers (= whole orders) per minute. The four stages are
// "seats", "cooks", "waiters", "cashiers"; the road is the arrival cap.
// Live: from Game.live_caps() (the Sim's capacity_estimate(), the kitchen at
// traffic.ramp_station_k, the road at traffic.ramp_max_tpm + the signboard),
// else the model: Game.bottleneck_info()["rates"] (the road at
// travellers_per_min() + the signboard).
// W4-FIX-core: live SEATS = min(the seats' own rate, the arrival-room gate
// of C2.1, Game.room_rate_now()) when the room is clearly below the road
// (ROOM_MARGIN), so a seat-light dhaba reads SEATS / BUILD TABLE instead of
// the road; live_rates() hands the same numbers to Game's what-ifs (the
// signboard row, one more table).
// Labels, fix labels and the ribbon are English msgids (plan 5.1): the UI
// translates them (tr / UiKit.t). No class_name: Game loads this by path.
// Same-wave Game methods (W1-CORE) are reached by name only (plan rule 5).
import {
  RefCounted, OS, Time, INF, print, fmt, dget, dhas, ddup, dempty, is_dict, is_nan, str, int, float, bool,
  maxi, minf, clampf, ceili,
} from '../../../gd/index.js';

// Seconds a computed state is reused (a purchase recomputes at once).
const CACHE_S = 0.5;
// 5 Nov: the road's rate while it follows the dhaba (Game.road_follows): never the limit.
const FOLLOW_ROAD = 999.0;
// = Game.BOTTLENECK_TIE: stages within 1 % of the minimum tie.
const TIE = 0.01;
// Tie order of the four rows (= Game.BOTTLENECK_ORDER without "arrivals":
// waiters > seats > gallas > kitchen); the road loses every tie.
const ORDER = ['waiters', 'seats', 'cashiers', 'cooks'];
// Row order of the readout (plan C2.6).
const STAGES = ['seats', 'cooks', 'waiters', 'cashiers'];
const LABELS = { seats: 'SEATS', cooks: 'COOKS', waiters: 'WAITERS', cashiers: 'CASHIERS' };
const MAX_LABEL = 'MAX';
const RIBBON = 'Not the bottleneck now';
const FIX_LABELS = {
  hire_waiters: 'HIRE WAITER', upgrade_waiters: 'UPGRADE WAITER', table: 'BUILD TABLE',
  hire_cashiers: 'HIRE CASHIER', upgrade_cashiers: 'UPGRADE CASHIER', cook: 'HIRE COOK',
  speed: 'SPEED UP', signboard: 'SIGNBOARD', level: 'LEVEL UP',
};
// Fallbacks of traffic.ramp_max_tpm / traffic.ramp_station_k (economy_v3.json).
const ROAD_CAP_LIVE = 19.5;
const STATION_K = 0.9;
// W4-FIX-core: the room gate counts only when it is this share below the
// road: near the tie the road keeps the reading (no flicker; the arrivals
// realize ~0.92 of the road there anyway).
const ROOM_MARGIN = 0.03;

export class Readout extends RefCounted {
  static CACHE_S = CACHE_S;
  static FOLLOW_ROAD = FOLLOW_ROAD;
  static TIE = TIE;
  static ORDER = ORDER;
  static STAGES = STAGES;
  static LABELS = LABELS;
  static MAX_LABEL = MAX_LABEL;
  static RIBBON = RIBBON;
  static FIX_LABELS = FIX_LABELS;
  static ROAD_CAP_LIVE = ROAD_CAP_LIVE;
  static STATION_K = STATION_K;
  static ROOM_MARGIN = ROOM_MARGIN;

  game = null;

  _rd = {};          // last rates: {rates, src, throughput, road_capped, limit, station}
  _rd_t = -INF;
  _rd_ver = -1;
  _state = {};       // last full state (bottleneck_state())
  _state_t = -INF;
  _state_ver = -1;
  _building = false;       // re-entrancy guard (Game what-ifs may call back)
  _building_t = 0.0;
  _last_limit = '?';

  // ================================================================ module interface (plan 2.2)
  setup(g) {
    this.game = g;
    this.invalidate();
  }

  save_dict() {
    return {};
  }

  load_dict(_d) {
    this.invalidate();
  }

  reset() {
    this.invalidate();
  }

  tick(_delta) {
  }

  on_launch() {
    this.invalidate();
  }

  on_resume(_away_s) {
    this.invalidate();
  }

  on_promoted(_kind) {
    this.invalidate();
  }

  /** Drops the cached rates and state (the next read recomputes). */
  invalidate() {
    this._rd = {};
    this._rd_t = -INF;
    this._state = {};
    this._state_t = -INF;
  }

  // ================================================================ public (Game delegates here)
  /** {limit ("seats"|"cooks"|"waiters"|"cashiers"|"", "" while the road is the
   *  limit), road_capped, rows (4, see bottleneck_rows), fix (bottleneck_fix),
   *  road (road_line), rates {seats, cooks, waiters, cashiers, road, throughput},
   *  src ("live"|"model"), throughput, station (the slowest counter)}.
   *  Computed at most once per CACHE_S (and again after any purchase). */
  bottleneck_state() {
    if (this.game === null) {
      return {};
    }
    if (this._building) {
      // A re-entrant call (a Game what-if reading the state while the fix
      // is built) gets the rates without a fix. A flag left over by a build
      // that died half-way (a script error) is dropped after a second.
      if (this._clock() - this._building_t < 1.0 && this._clock() >= this._building_t) {
        return this._partial_state();
      }
      this._building = false;
    }
    if (!dempty(this._state) && this._fresh(this._state_t, this._state_ver)) {
      return ddup(this._state, true);
    }
    this._building = true;
    this._building_t = this._clock();
    const rd = this._rates_now();
    const rates = rd['rates'];
    const thr = float(rd['throughput']);
    const limit = str(rd['limit']);
    const station = str(rd['station']);
    const capped = bool(rd['road_capped']);
    const rows = [];
    for (const s of STAGES) {
      const rate = float(rates[s]);
      rows.append({
        stage: s, label: str(LABELS[s]), rate: rate,
        use: rate > 0.0 ? clampf(thr / rate, 0.0, 1.0) : 1.0,
        limit: s === limit, maxed: this._maxed(s, station), symptom: false,
        fix: this._fix_for(s, station),
      });
    }
    let fix = this._none('');
    if (capped) {
      fix = this._road_fix(thr);
    } else if (limit !== '') {
      for (const rv of rows) {
        const row = rv;
        if (str(row['stage']) === limit) {
          fix = ddup(row['fix']);
          break;
        }
      }
    }
    const road = {
      per_min: this._arrivals_now(thr), cap: float(rates['road']), capped: capped,
      passed_last_min: int(this._gcall('passed_last_min', [], 0)),
      last_kind: str(this._gcall('last_pass_kind', [], '')),
      offer: capped ? (['signboard', 'level'].has(str(fix['kind'])) ? str(fix['kind']) : '') : '',
    };
    this._state = {
      limit: limit, road_capped: capped, rows: rows, fix: fix, road: road,
      rates: ddup(rates), src: str(rd['src']), throughput: thr, station: station,
    };
    this._state_t = this._clock();
    this._state_ver = this._ver();
    this._building = false;
    const shown = capped ? 'road' : limit;
    if (shown !== this._last_limit) {
      this._last_limit = shown;
      if (OS.is_debug_build()) {
        print(fmt('[readout] limit %s src %s fix=%s', shown !== '' ? shown : '-', str(rd['src']), str(fix['label'])));
      }
    }
    return ddup(this._state, true);
  }

  /** The road (arrival cap) is the smallest rate: no stage within TIE of it.
   *  Cheap: reads the cached rates only, never builds the fix (Game's
   *  signboard_offer() calls this, and the fix calls signboard_offer()). */
  road_capped() {
    if (this.game === null) {
      return false;
    }
    return bool(dget(this._rates_now(), 'road_capped', false));
  }

  /** 4 x {stage, label, use (0..1 = throughput / stage rate), limit (at most one,
   *  none while the road is the limit), maxed, symptom (false: the meter
   *  combines it with the NEXT chip's PROBLEM), fix (that stage's fix), rate}. */
  bottleneck_rows() {
    return dget(this.bottleneck_state(), 'rows', []);
  }

  /** The fix of the limit (or of the road): {kind "hire"|"upgrade"|"table"|
   *  "cook"|"speed"|"signboard"|"level"|"none", role ("waiters"|"cashiers"|""),
   *  station, index (waiter / cashier index; -1), cost, affordable, label
   *  (msgid, e.g. "HIRE WAITER"), stage ("waiters"|"seats"|"cashiers"|"cooks"|
   *  "road"|"")}. */
  bottleneck_fix() {
    const st = this.bottleneck_state();
    return dget(st, 'fix', { kind: 'none' });
  }

  /** {per_min (arrivals walking in now), cap (the road cap), capped,
   *  passed_last_min, last_kind ("lorry"|"car"|"auto"|"bus"|"baraat"|""),
   *  offer ("signboard"|"level"|"" : the road fix while the road is the limit)}.
   *  The UI composes the caption (plan 5.1). */
  road_line() {
    const st = this.bottleneck_state();
    const road = dget(st, 'road', {});
    if (dempty(road)) {
      return {};
    }
    // The drive-past fields move faster than the cache: read them live.
    road['passed_last_min'] = int(this._gcall('passed_last_min', [], 0));
    road['last_kind'] = str(this._gcall('last_pass_kind', [], ''));
    return road;
  }

  /** C2.4: {per (orders a minute one waiter carries = waiter rate / waiters),
   *  need (what the rest of the dhaba serves: the slowest of seats, kitchen,
   *  cashiers and the road), cap (the waiters' rate), waiters, needed
   *  (ceil(need / per)), enough (cap >= need)}. */
  waiter_need() {
    if (this.game === null) {
      return {};
    }
    const rates = this._rates_now()['rates'];
    const n = int(this.game.waiter_count());
    const cap = float(rates['waiters']);
    const per = cap / float(maxi(1, n));
    const need = minf(minf(float(rates['seats']), float(rates['cooks'])), minf(float(rates['cashiers']), float(rates['road'])));
    const needed = per > 0.0 ? ceili(need / per) : 0;
    return { per: per, need: need, cap: cap, waiters: n, needed: needed, enough: cap >= need };
  }

  /** W4-FIX-core: the cached rates for Game's what-ifs (the BUILD signboard
   *  row, HISAAB's ONE MORE TABLE): {rates (a copy: seats, cooks, waiters,
   *  cashiers, road, throughput), src ("live"|"model"), road_capped, limit,
   *  seats_cap (the seats' own rate), room (the room gate's rate while it
   *  limits SEATS, else INF)}. Cheap: never builds the fix. */
  live_rates() {
    if (this.game === null) {
      return {};
    }
    const rd = this._rates_now();
    return {
      rates: ddup(rd['rates']), src: str(rd['src']), road_capped: bool(rd['road_capped']),
      limit: str(rd['limit']), seats_cap: float(dget(rd, 'seats_cap', 0.0)), room: float(dget(rd, 'room', INF)),
    };
  }

  /** C2.5: kind "level" always helps (a price rise always raises takings: no
   *  ribbon); "speed" and "cook" (alias "hire") help only while the cooks are
   *  the limit and `id` is the slowest counter; otherwise {helps: false,
   *  ribbon: "Not the bottleneck now"}. */
  station_help(id, kind) {
    switch (kind) {
      case 'speed': case 'cook': case 'cooks': case 'hire': {
        if (this.game === null) {
          return { helps: true, ribbon: '' };
        }
        const rd = this._rates_now();
        if (str(dget(rd, 'limit', '')) === 'cooks' && str(dget(rd, 'station', '')) === id) {
          return { helps: true, ribbon: '' };
        }
        return { helps: false, ribbon: RIBBON };
      }
    }
    return { helps: true, ribbon: '' };
  }

  // ================================================================ rates
  _rates_now() {
    if (!dempty(this._rd) && this._fresh(this._rd_t, this._rd_ver)) {
      return this._rd;
    }
    const info = this.game.bottleneck_info();
    const station = str(dget(info, 'station', ''));
    const live_v = this._gcall('live_caps', [], {});
    const lc = is_dict(live_v) ? live_v : {};
    const bonus = float(this._gcall('signboard_bonus_tpm', [], 0.0));
    let r = {};
    let src = 'model';
    let seats_cap = 0.0;
    let room = INF;
    // 5 Nov (owner): while the road follows the dhaba it is never the limit.
    const follows = bool(this._gcall('road_follows', [], false));
    if (!dempty(lc) && dhas(lc, 'waiters') && dhas(lc, 'stations')) {
      src = 'live';
      const k = clampf(float(this.game.traffic_value('ramp_station_k', STATION_K)), 0.1, 1.0);
      const road = follows ? FOLLOW_ROAD : float(this.game.traffic_value('ramp_max_tpm', ROAD_CAP_LIVE)) + bonus;
      seats_cap = Readout._num(dget(lc, 'seats', 0.0));
      // W4-FIX-core (C2.1): the arrival-room gate, when clearly below the road.
      const room_now = float(this._gcall('room_rate_now', [], INF));
      if (room_now > 0.0 && room_now < road * (1.0 - ROOM_MARGIN)) {
        room = room_now;
      }
      r = {
        seats: minf(seats_cap, room), cooks: Readout._num(dget(lc, 'stations', 0.0)) * k,
        waiters: Readout._num(dget(lc, 'waiters', 0.0)), cashiers: Readout._num(dget(lc, 'gallas', 0.0)),
        road: road,
      };
    } else {
      const br = dget(info, 'rates', {});
      r = {
        seats: Readout._num(dget(br, 'seats', 0.0)), cooks: Readout._num(dget(br, 'kitchen', 0.0)),
        waiters: Readout._num(dget(br, 'waiters', 0.0)), cashiers: Readout._num(dget(br, 'gallas', 0.0)),
        road: follows ? FOLLOW_ROAD : float(this.game.travellers_per_min()) + bonus,
      };
      seats_cap = float(r['seats']);
    }
    let lo_stage = INF;
    for (const s of STAGES) {
      lo_stage = minf(lo_stage, float(r[s]));
    }
    const thr = minf(lo_stage, float(r['road']));
    // The road is the limit only when no stage ties with it (the road loses
    // every tie, like "arrivals" in Game.BOTTLENECK_ORDER).
    let capped = true;
    for (const s of STAGES) {
      if (float(r[s]) <= thr * (1.0 + TIE) + 0.000001) {
        capped = false;
        break;
      }
    }
    let limit = '';
    if (!capped) {
      for (const s of ORDER) {
        if (float(r[s]) <= lo_stage * (1.0 + TIE) + 0.000001) {
          limit = s;
          break;
        }
      }
    }
    r['throughput'] = thr;
    this._rd = {
      rates: r, src: src, throughput: thr, road_capped: capped, limit: limit, station: station,
      seats_cap: seats_cap, room: room,
    };
    this._rd_t = this._clock();
    this._rd_ver = this._ver();
    return this._rd;
  }

  /** A state built from the rates alone (no fix): what a re-entrant call gets
   *  while the full state is being built. */
  _partial_state() {
    if (!dempty(this._state)) {
      return ddup(this._state, true);
    }
    const rd = !dempty(this._rd) ? this._rd : this._rates_now();
    return {
      limit: str(rd['limit']), road_capped: bool(rd['road_capped']), rows: [], fix: this._none(''),
      road: {}, rates: ddup(rd['rates']), src: str(rd['src']),
      throughput: float(rd['throughput']), station: str(rd['station']),
    };
  }

  // ================================================================ fixes
  _fix(kind, role, station, index, cost, label, stage) {
    return {
      kind: kind, role: role, station: station, index: index, cost: cost,
      affordable: kind !== 'none' && bool(this.game.can_afford(cost)), label: label, stage: stage,
    };
  }

  _none(stage) {
    return { kind: 'none', role: '', station: '', index: -1, cost: 0.0, affordable: false, label: '', stage: stage };
  }

  /** The fix of one stage ("none" when it is maxed). `station` = the slowest counter. */
  _fix_for(stage, station) {
    switch (stage) {
      case 'waiters': {
        if (this.game.can_hire_waiter()) {
          return this._fix('hire', 'waiters', '', int(this.game.waiter_count()), float(this.game.waiter_hire_cost()),
            str(FIX_LABELS['hire_waiters']), stage);
        }
        const wi = this._lowest_waiter();
        if (wi >= 0) {
          return this._fix('upgrade', 'waiters', '', wi, float(this.game.waiter_upgrade_cost(wi)),
            str(FIX_LABELS['upgrade_waiters']), stage);
        }
        break;
      }
      case 'seats':
        if (this.game.can_buy_table()) {
          return this._fix('table', '', '', int(this.game.table_count()), float(this.game.table_cost()), str(FIX_LABELS['table']), stage);
        }
        break;
      case 'cashiers': {
        if (this.game.can_hire_galla()) {
          return this._fix('hire', 'cashiers', '', int(this.game.galla_count()), float(this.game.galla_hire_cost()),
            str(FIX_LABELS['hire_cashiers']), stage);
        }
        const gi = this._lowest_galla();
        if (gi >= 0) {
          return this._fix('upgrade', 'cashiers', '', gi, float(this.game.galla_upgrade_cost(gi)),
            str(FIX_LABELS['upgrade_cashiers']), stage);
        }
        break;
      }
      case 'cooks':
        if (station !== '' && this.game.is_built(station)) {
          if (!this.game.hire_maxed(station)) {
            return this._fix('cook', '', station, -1, float(this.game.hire_cost(station)), str(FIX_LABELS['cook']), stage);
          }
          if (!this.game.proc_maxed(station)) {
            return this._fix('speed', '', station, -1, float(this.game.proc_cost(station)), str(FIX_LABELS['speed']), stage);
          }
        }
        break;
    }
    return this._none(stage);
  }

  /** The road's fix: SIGNBOARD when Game's offer rule holds (never before the
   *  signboard is unlocked, i.e. the kadai), else LEVEL UP on the counter with
   *  the best payback. */
  _road_fix(thr) {
    const offer_v = this._gcall('signboard_offer', [], { offer: false });
    const offer = is_dict(offer_v) ? offer_v : {};
    const open = bool(this._gcall('signboard_unlocked', [], this.game.is_built('kadai')));
    if (bool(dget(offer, 'offer', false)) && open) {
      const cost = float(dget(offer, 'cost', this._gcall('signboard_cost', [], 0.0)));
      return this._fix('signboard', '', '', -1, cost, str(FIX_LABELS['signboard']), 'road');
    }
    const lv = this._best_level_station(thr);
    if (lv !== '') {
      return this._fix('level', '', lv, -1, float(this.game.level_cost(lv)), str(FIX_LABELS['level']), 'road');
    }
    return this._none('road');
  }

  /** The built counter (not maxed) with the smallest Game.level_payback_min()
   *  (by name; [INF]); ties (e.g. every INF while W1-CORE's method is missing)
   *  go to the smallest local payback: level cost / (price gain x throughput x
   *  order share x income mult), the formula of W1-CORE's level_payback_min. */
  _best_level_station(thr) {
    let best = '';
    let best_p = INF;
    let best_local = INF;
    for (const id of this.game.built_station_ids()) {
      if (this.game.level_maxed(id)) {
        continue;
      }
      const p = float(this._gcall('level_payback_min', [id], INF));
      const gain = float(this.game.level_up_price_gain(id)) * thr * float(this.game.order_share(id)) * float(this.game.income_mult());
      const lp = gain > 0.0 ? float(this.game.level_cost(id)) / gain : INF;
      if (best === '' || p < best_p || (p === best_p && lp < best_local)) {
        best = id;
        best_p = p;
        best_local = lp;
      }
    }
    return best;
  }

  // ================================================================ maxed
  _maxed(stage, station) {
    switch (stage) {
      case 'waiters':
        return !this.game.can_hire_waiter() && this._lowest_waiter() < 0;
      case 'seats':
        return bool(this.game.table_maxed());
      case 'cashiers':
        return !this.game.can_hire_galla() && this._lowest_galla() < 0;
      case 'cooks':
        return station !== '' && this.game.is_built(station) && this.game.hire_maxed(station) && this.game.proc_maxed(station);
    }
    return false;
  }

  /** Index of the lowest-level waiter below the max level (-1 = all maxed). */
  _lowest_waiter() {
    let best = -1;
    const mx = int(this.game.waiter_max_level());
    for (let i = 0; i < int(this.game.waiter_count()); i++) {
      const lv = int(this.game.waiter_level(i));
      if (lv < mx && (best < 0 || lv < int(this.game.waiter_level(best)))) {
        best = i;
      }
    }
    return best;
  }

  /** Index of the lowest-level cashier below the max level (-1 = all maxed). */
  _lowest_galla() {
    let best = -1;
    for (let i = 0; i < int(this.game.galla_count()); i++) {
      if (this.game.galla_level_maxed(i)) {
        continue;
      }
      if (best < 0 || int(this.game.galla_level(i)) < int(this.game.galla_level(best))) {
        best = i;
      }
    }
    return best;
  }

  // ================================================================ helpers
  /** Travellers a minute walking in now: the Sim's live arrival ramp (Game's
   *  sample), else the throughput. */
  _arrivals_now(thr) {
    const v = this.game.get('_live_arrivals');
    if (v !== null && float(v) > 0.0) {
      return float(v);
    }
    return thr;
  }

  _fresh(t, ver) {
    const c = this._clock();
    return ver === this._ver() && c >= t && c - t < CACHE_S;
  }

  /** Game's purchase counter (every buy, build, hire bumps it): a purchase
   *  shows in the readout at once. */
  _ver() {
    const v = this.game !== null ? this.game.get('_staff_ver') : null;
    return v !== null ? int(v) : 0;
  }

  /** Game seconds since boot (Refs.clock), else the wall clock. */
  _clock() {
    if (this.game !== null && this.game.is_inside_tree()) {
      const refs = this.game.get_node_or_null('/root/Refs');
      if (refs !== null) {
        const c = refs.get('clock');
        if (c !== null) {
          return float(c);
        }
      }
    }
    return float(Time.get_ticks_msec()) / 1000.0;
  }

  /** A same-wave Game method by name (plan rule 5), or the fallback. */
  _gcall(m, args, fallback) {
    if (this.game !== null && this.game.has_method(m)) {
      return this.game.callv(m, args);
    }
    return fallback;
  }

  static _num(v) {
    const f = v !== null ? float(v) : 0.0;
    if (is_nan(f)) {
      return 0.0;
    }
    return minf(f, 1.0e9);
  }
}

export default Readout;
