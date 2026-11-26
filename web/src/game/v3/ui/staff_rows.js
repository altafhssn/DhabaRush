// Port of scripts/v3/ui/staff_rows.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  RefCounted, Control, Node, Color, Vector2, Rect2, TextParagraph, TextServer,
  HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_CENTER,
  OS, print, str, int, float, fmt, dget, dhas, ddup, dempty, is_dict, is_num, is_instance_valid,
  is_inf, is_nan, maxi, maxf, minf, clampf, roundf, pow,
} from '../../../gd/index.js';
import { Game, Refs } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiButton } from './ui_button.js';
import { Fmt } from '../core/fmt.js';

// STAFF data helpers and row builders (round 2 step 2, docs/round2/ui-proposal.md
// §3.4, mockup 03 B / C / G / H). Shared by StaffPanel (the full panel), QuickBuy
// (the 2-tap card), the HUD STAFF badge, HireSlot and the NEXT chip, so every
// door says the same thing in the same words.
//
// Roles: "waiters", "cashiers", "cooks" (CORE's stage names "gallas" /
// "kitchen" are mapped with role_of()).
//
// CORE API (game.gd, step 2), used when present (has_method), else the local
// fallback below with the same meaning:
//  - best_hire() -> {role, station, reason, ...}: the hire that helps most now.
//  - preview_hire(role, station := "") -> {wait_before, wait_after,
//    every_before, every_after, unit, ...}.
//  - staff_alert() -> {kind ("problem" red "!" / "hire" green "+" / ""), tab,
//    station, reason}; staff_tab(); staff_status(role) -> {value, tone,
//    word, line, station}.
// Words (owner decision 4): HIRE = a new person, UPGRADE = someone you have.
// Effects in seconds, never multipliers.
// Every text comes back in the current language (UiKit.t(); Hindi from
// res://i18n/hi.po); callers rebuild on a language change.
//
// Core and feel (W2-PANELS):
//  - C2.4: the waiter HIRE text (STAFF card and the 2-tap card) comes from
//    Game.waiter_need() (the readout module, the single source):
//    waiter_need_text(). hire_effect("waiters") keeps now / after / kind
//    for the status line and the "NEW · Food wait 12 s → 7 s" line.
//  - C2.5: help_ribbon() / grey_ribbon(): the grey "Not the bottleneck now"
//    pill (Game.station_help) on the sheet's COOKS / SPEED and STAFF › COOKS.
//  - C3.4: tray_line(i): "Tray: {k} orders a trip" · "Bigger tray at Lv {n}".
//  - Debug: log_waiter_card() prints "[ui] waiter card: <text>".

const ROLES = ['waiters', 'cashiers', 'cooks'];
const ROW_H = 116.0;
const COOK_ROW_H = 116.0;
const HIRE_H = 150.0;
const MAX_NOTE_H = 72.0;
const BTN_SIZE = new Vector2(196, 72);
const CARD_W = 690.0;
// How much of the queue part of the food wait one more waiter removes (the
// step 1 estimate: matched the measured 1 -> 2 waiter drop over 3 seeds).
const WAIT_EXP = 1.0;
const SPEED_STEP = 1.05;
// English msgid (labels auto-translate it).
const RIBBON = 'BEST NOW';
const NEW_COL = new Color(0.18, 0.55, 0.22);
// C2.5 (plan 5.1, = readout.gd RIBBON): the grey ribbon on a buy that will
// not raise the takings now, and its pill colours.
const NOT_BOTTLENECK = 'Not the bottleneck now';
const GREY_RIBBON_BG = new Color(0.55, 0.52, 0.49);
const GREY_RIBBON_H = 26.0;
const GREY_RIBBON_PX = [15, 14, 13, 12, 11];
// C3.4: the tray line on a waiter row.
const TRAY_COL = new Color(0.03, 0.4, 0.45);
// C2.4 msgids (plan 5.1, word for word).
const NEED_TEXT = 'One waiter carries about {per} orders a minute. Your dhaba needs about {need} a minute.';
const ENOUGH_TEXT = 'Your waiters carry about {cap} orders a minute. Enough for now.';
// C3.4 msgids (plan 5.3).
const TRAY_NEXT_TEXT = 'Bigger tray at Lv {n}';
const TRAY_NOW_TEXT = 'Tray: {k} orders a trip';

export class StaffRows extends RefCounted {
  static ROLES = ROLES;
  static ROW_H = ROW_H;
  static COOK_ROW_H = COOK_ROW_H;
  static HIRE_H = HIRE_H;
  static MAX_NOTE_H = MAX_NOTE_H;
  static BTN_SIZE = BTN_SIZE;
  static CARD_W = CARD_W;
  static WAIT_EXP = WAIT_EXP;
  static SPEED_STEP = SPEED_STEP;
  static RIBBON = RIBBON;
  static NEW_COL = NEW_COL;
  static NOT_BOTTLENECK = NOT_BOTTLENECK;
  static GREY_RIBBON_BG = GREY_RIBBON_BG;
  static GREY_RIBBON_H = GREY_RIBBON_H;
  static GREY_RIBBON_PX = GREY_RIBBON_PX;
  static TRAY_COL = TRAY_COL;
  static NEED_TEXT = NEED_TEXT;
  static ENOUGH_TEXT = ENOUGH_TEXT;
  static TRAY_NEXT_TEXT = TRAY_NEXT_TEXT;
  static TRAY_NOW_TEXT = TRAY_NOW_TEXT;

  // ================================================================ roles
  /** "waiters" / "cashiers" / "cooks" from any stage or role name ("" if none). */
  static role_of(s) {
    switch (s) {
      case 'waiters': case 'waiter':
        return 'waiters';
      case 'cashiers': case 'cashier': case 'gallas': case 'galla':
        return 'cashiers';
      case 'cooks': case 'cook': case 'kitchen': case 'station': case 'stations':
        return 'cooks';
    }
    return '';
  }

  /** A counter's short name for the COOKS rows: "CHAI", "TANDOOR", "LASSI". */
  static counter_word(sid) {
    let n = Game.station_name(sid);
    if (n.ends_with(' COUNTER')) {
      n = n.substr(0, n.length - 8);
    }
    return UiKit.t(n);
  }

  /** "WAITER" / "CASHIER" / "COOK". */
  static noun(role) {
    switch (role) {
      case 'waiters':
        return UiKit.t('WAITER');
      case 'cashiers':
        return UiKit.t('CASHIER');
    }
    return UiKit.t('COOK');
  }

  static count(role) {
    switch (role) {
      case 'waiters':
        return maxi(UiKit.gint('waiter_count', [], 1), 0);
      case 'cashiers':
        return Game.galla_count();
    }
    return Game.built_station_ids().size();
  }

  static max_of(role) {
    switch (role) {
      case 'waiters':
        return maxi(UiKit.gint('waiter_max', [], 3), 1);
      case 'cashiers':
        return Game.galla_max();
    }
    return Game.built_station_ids().size();
  }

  static can_hire(role) {
    switch (role) {
      case 'waiters': {
        const g = UiKit.autoload('Game');
        if (g != null && g.has_method('can_hire_waiter')) {
          return UiKit.gbool('can_hire_waiter', [], false);
        }
        return StaffRows.count(role) < StaffRows.max_of(role);
      }
      case 'cashiers':
        return Game.can_hire_galla();
    }
    for (const id of Game.built_station_ids()) {
      if (!Game.hire_maxed(id)) {
        return true;
      }
    }
    return false;
  }

  static hire_cost(role, station = '') {
    switch (role) {
      case 'waiters':
        return UiKit.gfloat('waiter_hire_cost', [], 0.0);
      case 'cashiers':
        return Game.galla_hire_cost();
    }
    if (station !== '' && Game.is_built(station)) {
      return Game.hire_cost(station);
    }
    return 0.0;
  }

  /** The tab caption under the role name: "2 of 3", "2 of 2", "3 counters". */
  static tab_sub(role) {
    if (role === 'cooks') {
      const n = StaffRows.count(role);
      return fmt(UiKit.t(n === 1 ? '%d counter' : '%d counters'), n);
    }
    return UiKit.t('{n} of {max}').format({ 'n': StaffRows.count(role), 'max': StaffRows.max_of(role) });
  }

  // ================================================================ advice
  /** CORE's best_hire() (role normalised), else the local estimate: the waiter
   *  gate of the next build, then the bottleneck stage's people. */
  static best_hire() {
    const g = UiKit.autoload('Game');
    if (g != null && g.has_method('best_hire')) {
      const v = g.call('best_hire');
      if (is_dict(v)) {
        const d = ddup(v);
        d['role'] = StaffRows.role_of(str(dget(d, 'role', '')));
        if (!dhas(d, 'station')) {
          d['station'] = '';
        }
        return d;
      }
    }
    const nb = Game.next_build_id();
    if (nb !== '' && Game.build_block_reason(nb).begins_with('waiters:') && StaffRows.can_hire('waiters')) {
      return { 'role': 'waiters', 'station': '', 'reason': 'gate' };
    }
    const info = UiKit.gcall('bottleneck_info', [], {});
    const stage = is_dict(info) ? str(dget(info, 'stage', '')) : '';
    switch (stage) {
      case 'waiters':
        if (StaffRows.can_hire('waiters')) {
          return { 'role': 'waiters', 'station': '', 'reason': 'bottleneck' };
        }
        break;
      case 'gallas':
        if (StaffRows.can_hire('cashiers')) {
          return { 'role': 'cashiers', 'station': '', 'reason': 'bottleneck' };
        }
        break;
      case 'kitchen': {
        const sid = str(dget(info, 'station', ''));
        if (sid !== '' && Game.is_built(sid) && !Game.hire_maxed(sid)) {
          return { 'role': 'cooks', 'station': sid, 'reason': 'bottleneck' };
        }
        break;
      }
    }
    return { 'role': '', 'station': '', 'reason': '' };
  }

  /** The STAFF badge: {kind, tab, station, reason}. CORE's staff_alert(), else
   *  "problem" while the best hire's people are the visible problem
   *  (role_problem), "hire" while it is affordable. */
  static alert() {
    const g = UiKit.autoload('Game');
    if (g != null && g.has_method('staff_alert')) {
      const v = g.call('staff_alert');
      if (is_dict(v)) {
        return v;
      }
      return { 'kind': str(v), 'tab': '', 'station': '', 'reason': '' };
    }
    const b = StaffRows.best_hire();
    const role = str(dget(b, 'role', ''));
    if (role === '') {
      return { 'kind': '', 'tab': '', 'station': '', 'reason': '' };
    }
    if (StaffRows.role_problem(role)) {
      return { 'kind': 'problem', 'tab': role, 'station': '', 'reason': 'problem' };
    }
    if (Game.can_afford(StaffRows.hire_cost(role, str(dget(b, 'station', ''))))) {
      return { 'kind': 'hire', 'tab': role, 'station': str(dget(b, 'station', '')), 'reason': str(dget(b, 'reason', '')) };
    }
    return { 'kind': '', 'tab': '', 'station': '', 'reason': '' };
  }

  /** "problem" / "hire" / "" (alert()'s kind). */
  static staff_alert() {
    return str(dget(StaffRows.alert(), 'kind', ''));
  }

  /** The tab STAFF opens on by itself: CORE's staff_tab(), else the alert's tab,
   *  the best hire's role or WAITERS. */
  static default_tab() {
    const g = UiKit.autoload('Game');
    if (g != null && g.has_method('staff_tab')) {
      const t = StaffRows.role_of(str(g.call('staff_tab')));
      if (t !== '') {
        return t;
      }
    }
    const a = StaffRows.role_of(str(dget(StaffRows.alert(), 'tab', '')));
    if (a !== '') {
      return a;
    }
    const r = str(dget(StaffRows.best_hire(), 'role', ''));
    return r !== '' ? r : 'waiters';
  }

  /** The role's people are the problem the player can see (red "!" on its tab):
   *  waiters while a build waits on them or food waits (tone warn / bad) and
   *  they are the bottleneck; cashiers while the bill line is long and they are
   *  the bottleneck. Cooks never: their counter sheet says it. */
  static role_problem(role, st = {}) {
    const g = UiKit.autoload('Game');
    if (g != null && g.has_method('staff_alert')) {
      const a = StaffRows.alert();
      return str(dget(a, 'kind', '')) === 'problem' && StaffRows.role_of(str(dget(a, 'tab', ''))) === role;
    }
    switch (role) {
      case 'waiters': {
        if (!StaffRows.can_hire('waiters') && StaffRows.count('waiters') <= 0) {
          return false;
        }
        const nb = Game.next_build_id();
        if (nb !== '' && Game.build_block_reason(nb).begins_with('waiters:')) {
          return true;
        }
        if (Game.bottleneck() !== 'waiters') {
          return false;
        }
        return StaffRows.tone(role, st) !== 'ok';
      }
      case 'cashiers':
        if (Game.bottleneck() !== 'gallas') {
          return false;
        }
        return StaffRows.tone(role, st) !== 'ok';
    }
    return false;
  }

  /** "ok" / "warn" / "bad" for the role's status line. */
  static tone(role, st = {}) {
    const core = StaffRows._core_status(role);
    if (!dempty(core)) {
      return str(dget(core, 'tone', 'ok'));
    }
    const s = !dempty(st) ? st : Game.stats();
    const tones = is_dict(dget(s, 'tones', {})) ? dget(s, 'tones', {}) : {};
    switch (role) {
      case 'waiters': {
        let t = str(dget(tones, 'avg_food_wait', ''));
        if (t === '') {
          const v = float(dget(s, 'avg_food_wait', 0.0));
          t = v >= 15.0 ? 'bad' : (v >= 8.0 ? 'warn' : 'ok');
        }
        return t === 'warn' || t === 'bad' ? t : 'ok';
      }
      case 'cashiers': {
        let l = str(dget(tones, 'avg_galla_line', ''));
        if (l === '') {
          const n = float(dget(s, 'avg_galla_line', 0.0));
          l = n >= 4.0 ? 'bad' : (n >= 2.0 ? 'warn' : 'ok');
        }
        return l === 'warn' || l === 'bad' ? l : 'ok';
      }
    }
    return Game.bottleneck() === 'kitchen' && StaffRows._kitchen_hire_helps() ? 'warn' : 'ok';
  }

  static _kitchen_hire_helps() {
    const b = StaffRows.best_hire();
    return str(dget(b, 'role', '')) === 'cooks';
  }

  /** The role's status line: {head, tail, tone} - "FOOD WAIT 12 s" / "slow:
   *  food waits for a waiter"; "BILL LINE 1" / "fine"; "KITCHEN" / "fine: the
   *  cooks keep up". */
  static status(role, st = {}) {
    const s = !dempty(st) ? st : Game.stats();
    const core = StaffRows._core_status(role);
    const t = !dempty(core) ? str(dget(core, 'tone', 'ok')) : StaffRows.tone(role, s);
    switch (role) {
      case 'waiters': {
        const k = UiKit.stat_key(s, ['avg_food_wait', 'food_wait', 'avg_serve_wait']);
        let head = fmt(UiKit.t('FOOD WAIT %s'), k !== '' ? Fmt.wait_secs(float(s[k])) : '--');
        if (!dempty(core)) {
          head = fmt(UiKit.t('FOOD WAIT %s'), StaffRows.secs_word(float(dget(core, 'value', 0.0))));
        }
        let tail = UiKit.t('fine');
        if (t === 'warn') {
          tail = UiKit.t('slow: food waits for a waiter');
        } else if (t === 'bad') {
          tail = UiKit.t('too slow: food waits for a waiter');
        }
        return { 'head': head, 'tail': tail, 'tone': t };
      }
      case 'cashiers': {
        let line = int(roundf(float(dget(s, 'avg_galla_line', 0.0))));
        const live = StaffRows.live_bill_line();
        if (live >= 0) {
          line = live;
        }
        if (!dempty(core) && dhas(core, 'line')) {
          line = int(core['line']);
        }
        let tail2 = UiKit.t('fine');
        if (t === 'warn') {
          tail2 = UiKit.t('long: travellers wait to pay');
        } else if (t === 'bad') {
          tail2 = UiKit.t('too long: travellers wait to pay');
        }
        return { 'head': fmt(UiKit.t('BILL LINE %d'), line), 'tail': tail2, 'tone': t };
      }
    }
    let tail3 = UiKit.t('fine: the cooks keep up');
    if (t !== 'ok') {
      const b = StaffRows.best_hire();
      const sid = !dempty(core) ? str(dget(core, 'station', '')) : str(dget(b, 'station', ''));
      tail3 = fmt(UiKit.t("slow: the %s can't keep up"), sid !== '' ? UiKit.station_name(sid) : UiKit.t('kitchen'));
    }
    return { 'head': UiKit.t('KITCHEN'), 'tail': tail3, 'tone': t };
  }

  /** CORE's staff_status(role) ({} without it). */
  static _core_status(role) {
    const g = UiKit.autoload('Game');
    if (g == null || !g.has_method('staff_status')) {
      return {};
    }
    const v = g.call('staff_status', role);
    return is_dict(v) ? v : {};
  }

  /** Travellers in every bill line right now (-1 without a Sim). */
  static live_bill_line() {
    const sv = Refs.sim;
    if (!is_instance_valid(sv) || !(sv instanceof Node)) {
      return -1;
    }
    const sim = sv;
    if (!sim.has_method('galla_line')) {
      return -1;
    }
    let n = 0;
    const gc = Game.galla_count();
    for (let i = 0; i < gc; i++) {
      n += int(sim.call('galla_line', i));
    }
    return n;
  }

  static tone_color(t) {
    switch (t) {
      case 'warn':
        return UiKit.WARN;
      case 'bad':
        return UiKit.BAD;
    }
    return UiKit.FINE;
  }

  // ================================================================ effects
  /** What one more person of `role` changes, in words (2 lines) and numbers:
   *  {text, now, after, kind ("wait" / "rate"), unit}. Waiters: "Food waits 12 s
   *  now. / With 3 waiters: about 7 s." (or "Serves an order every 4.5 s now. /
   *  With 2 waiters: every 2.3 s." when food is not queueing for a waiter).
   *  Cashiers: "Bills wait 30 s now. / With 2 cashiers: about 15 s." (or "Bills
   *  a traveller every 5.0 s now. / ..."). Game.preview_hire() wins when CORE
   *  has it. */
  static hire_effect(role) {
    if (role === 'waiters') {
      return StaffRows._waiter_effect();
    }
    if (role === 'cashiers') {
      return StaffRows._cashier_effect();
    }
    return { 'text': '', 'now': 0.0, 'after': 0.0, 'kind': '' };
  }

  static _preview(role) {
    const pv = UiKit.gcall('preview_hire', [role], null);
    if (is_dict(pv) && dhas(pv, 'wait_after')) {
      return pv;
    }
    return {};
  }

  /** Waiters: the C2.4 text (waiter_need_text()) when Game has the readout,
   *  else the seconds text below; now / after / kind always as below (the
   *  STAFF status line and new_line() read them). */
  static _waiter_effect() {
    const d = StaffRows._waiter_effect_secs();
    const need = StaffRows.waiter_need_text();
    if (need !== '') {
      d['text'] = need;
      d['need'] = true;
    }
    return d;
  }

  static _waiter_effect_secs() {
    const n = StaffRows.count('waiters');
    let now = StaffRows.food_wait_now();
    let after = StaffRows._wait_after(now, n);
    const pd = StaffRows._preview('waiters');
    if (!dempty(pd)) {
      now = float(dget(pd, 'wait_before', now));
      after = float(pd['wait_after']);
    }
    const faster = UiKit.t('Food reaches the tables faster.');
    if (roundf(now) - roundf(minf(after, now)) >= 1.0) {
      return { 'text': UiKit.t('Food waits {now} now.\nWith {n} waiters: about {after}.').format(
        { 'now': StaffRows.secs_word(now), 'n': n + 1, 'after': StaffRows.secs_word(minf(after, now)) }),
        'now': now, 'after': minf(after, now), 'kind': 'wait', 'short': faster };
    }
    if (dhas(pd, 'every_before') && dhas(pd, 'every_after')) {
      const eb = float(pd['every_before']);
      const ea = float(pd['every_after']);
      return { 'text': UiKit.t('Serves an order every {now} now.\nWith {n} waiters: every {after}.').format(
        { 'now': StaffRows.secs1(eb), 'n': n + 1, 'after': StaffRows.secs1(ea) }),
        'now': eb, 'after': ea, 'kind': 'rate', 'short': faster };
    }
    const cap = UiKit.gfloat('waiter_capacity_per_min', [], 0.0);
    const spd = maxf(0.1, UiKit.gfloat('waiter_avg_speed_mult', [], 1.0));
    const cap_new = cap / float(maxi(n, 1)) / spd;
    if (cap > 0.0) {
      return { 'text': UiKit.t('Serves an order every {now} now.\nWith {n} waiters: every {after}.').format(
        { 'now': StaffRows.secs1(60.0 / cap), 'n': n + 1, 'after': StaffRows.secs1(60.0 / (cap + cap_new)) }),
        'now': 60.0 / cap, 'after': 60.0 / (cap + cap_new), 'kind': 'rate', 'short': faster };
    }
    return { 'text': faster, 'now': 0.0, 'after': 0.0, 'kind': '', 'short': faster };
  }

  static _cashier_effect() {
    const n = maxi(Game.galla_count(), 1);
    const service = Game.galla_avg_service_time();
    const line = maxi(StaffRows.live_bill_line(), 0);
    const st = Game.stats();
    const measured = float(dget(st, 'avg_galla_wait', service));
    let now = maxf(measured, service * (1.0 + float(line) / float(n)));
    let after = service + maxf(0.0, now - service) * float(n) / float(n + 1);
    const pd = StaffRows._preview('cashiers');
    if (!dempty(pd)) {
      now = float(dget(pd, 'wait_before', now));
      after = float(pd['wait_after']);
    }
    const faster = UiKit.t('Travellers pay faster.');
    if (roundf(now) - roundf(minf(after, now)) >= 1.0) {
      return { 'text': UiKit.t('Bills wait {now} now.\nWith {n} cashiers: about {after}.').format(
        { 'now': StaffRows.secs_word(now), 'n': n + 1, 'after': StaffRows.secs_word(minf(after, now)) }),
        'now': now, 'after': minf(after, now), 'kind': 'wait', 'short': faster };
    }
    if (dhas(pd, 'every_before') && dhas(pd, 'every_after')) {
      const eb = float(pd['every_before']);
      const ea = float(pd['every_after']);
      return { 'text': UiKit.t('Bills a traveller every {now} now.\nWith {n} cashiers: every {after}.').format(
        { 'now': StaffRows.secs1(eb), 'n': n + 1, 'after': StaffRows.secs1(ea) }),
        'now': eb, 'after': ea, 'kind': 'rate', 'short': faster };
    }
    const total = maxf(Game.galla_total_rate(), 0.1);
    const add = 60.0 / maxf(Game.galla_service_time(Game.galla_count()), 0.1);
    return { 'text': UiKit.t('Bills a traveller every {now} now.\nWith {n} cashiers: every {after}.').format(
      { 'now': StaffRows.secs1(60.0 / total), 'n': n + 1, 'after': StaffRows.secs1(60.0 / (total + add)) }),
      'now': 60.0 / total, 'after': 60.0 / (total + add), 'kind': 'rate', 'short': faster };
  }

  /** C2.4 (plan 0 / 5.1): what one waiter carries against what the dhaba
   *  needs, from Game.waiter_need() {per, need, cap, enough} (the readout, live
   *  when the Sim has been sampled): "One waiter carries about 9 orders a
   *  minute. Your dhaba needs about 12 a minute."; when the waiters keep up
   *  "Your waiters carry about 20 orders a minute. Enough for now." Whole
   *  numbers. "" without the readout (or before it has numbers). */
  static waiter_need_text() {
    const v = Game.waiter_need();
    if (!is_dict(v)) {
      return '';
    }
    const d = v;
    const per = float(dget(d, 'per', 0.0));
    const need = float(dget(d, 'need', 0.0));
    const cap = float(dget(d, 'cap', 0.0));
    if (!(StaffRows._finite_pos(per) && StaffRows._finite_pos(need))) {
      return '';
    }
    if (!!dget(d, 'enough', cap >= need) && StaffRows._finite_pos(cap)) {
      return UiKit.t(ENOUGH_TEXT).format({ 'cap': StaffRows.orders_word(cap) });
    }
    return UiKit.t(NEED_TEXT).format({ 'per': StaffRows.orders_word(per), 'need': StaffRows.orders_word(need) });
  }

  static _finite_pos(v) {
    return v > 0.0 && !is_inf(v) && !is_nan(v);
  }

  /** Orders a minute as a whole number, at least 1 ("9"). */
  static orders_word(v) {
    return fmt('%d', maxi(1, int(roundf(v))));
  }

  /** Debug: "[ui] waiter card: <text>" (callers print when a waiter card fills
   *  or its text changes). */
  static log_waiter_card(text) {
    if (OS.is_debug_build() && text !== '') {
      print(fmt('[ui] waiter card: %s', text.replaceAll('\n', ' ')));
    }
  }

  /** C3.4: waiter i's tray line: "Tray: 2 orders a trip" once his level has a
   *  bigger tray, "Bigger tray at Lv 15" while a tray level is still ahead
   *  (both, joined by " · ", between Lv 15 and Lv 30). "" without the data. */
  static tray_line(i) {
    const parts = [];
    const k = int(Game.waiter_tray_orders(i));
    if (k >= 2) {
      parts.append(UiKit.t(TRAY_NOW_TEXT).format({ 'k': k }));
    }
    const nxt = int(Game.tray_next_level(i));
    if (nxt > 0) {
      parts.append(UiKit.t(TRAY_NEXT_TEXT).format({ 'n': nxt }));
    }
    return parts.join(' · ');
  }

  /** C2.5: Game.station_help(id, kind).ribbon ("Not the bottleneck now" when a
   *  cook ("cook") or SPEED ("speed") at counter `sid` will not raise the
   *  takings now, else ""). */
  static help_ribbon(sid, kind) {
    if (sid === '') {
      return '';
    }
    const v = Game.station_help(sid, kind);
    return is_dict(v) ? str(dget(v, 'ribbon', '')) : '';
  }

  /** C2.5: a grey "Not the bottleneck now" pill straddling a card's top edge
   *  like the BEST NOW pill (hidden; the caller shows it). `pos` is its top
   *  left in the card, `w` its width; the text shrinks to fit. */
  static grey_ribbon(parent, pos, w) {
    const p = UiKit.pill(GREY_RIBBON_BG, new Vector2(w, GREY_RIBBON_H));
    p.name = 'NotBottleneck';
    parent.add_child(p);
    p.position = pos;
    const t = UiKit.t(NOT_BOTTLENECK);
    const l = UiKit.label_in(p, t, new Vector2(6, -7), new Vector2(w - 12.0, GREY_RIBBON_H + 14.0),
      StaffRows.fit_px(t, GREY_RIBBON_PX, w - 16.0), Color.WHITE);
    l.name = 'Text';
    l.clip_text = true;
    p.visible = false;
    return p;
  }

  /** Lines `text` wraps to at `px` in `width` (body font, word wrap as a Label
   *  with AUTOWRAP_WORD_SMART). */
  static wrap_lines(text, px, width, body = true) {
    const f = body ? UiKit.font_body() : UiKit.font_bold();
    if (f == null || text === '') {
      return 1;
    }
    const para = new TextParagraph();
    para.width = width;
    para.break_flags = TextServer.BREAK_MANDATORY | TextServer.BREAK_WORD_BOUND | TextServer.BREAK_ADAPTIVE;
    para.add_string(text, f, px);
    return maxi(1, para.get_line_count());
  }

  /** The largest of `sizes` at which `text` wraps to at most `lines` lines in
   *  `width` (body font); the smallest size when none does. */
  static fit_lines_px(text, sizes, width, lines) {
    for (const v of sizes) {
      if (StaffRows.wrap_lines(text, int(v), width) <= lines) {
        return int(v);
      }
    }
    return int(sizes[sizes.size() - 1]);
  }

  /** The food wait the STATS card shows (avg seat -> served, seconds). */
  static food_wait_now() {
    const st = Game.stats();
    const k = UiKit.stat_key(st, ['avg_food_wait', 'food_wait', 'avg_serve_wait']);
    return k !== '' ? maxf(0.0, float(st[k])) : StaffRows._wait_floor();
  }

  /** Seconds a plate needs with nobody queueing: cooking plus one trip. */
  static _wait_floor() {
    const proc = UiKit.gfloat('expected_order_processing', [], 2.0);
    const trip = float(UiKit.gcall('waiter_value', ['trip_est_s', 4.5], 4.5));
    const mult = UiKit.gfloat('waiter_order_trip_mult', [], 1.0);
    const spd = maxf(0.1, UiKit.gfloat('waiter_avg_speed_mult', [], 1.0));
    return proc + 0.6 * trip * mult / spd;
  }

  /** Food wait with one more waiter: the queueing part of `now` shrinks with
   *  the extra carrier (fully while the waiters are the limit); the cooking and
   *  walking part stays. */
  static _wait_after(now, n) {
    const floor_s = minf(StaffRows._wait_floor(), now);
    const queue = maxf(0.0, now - floor_s);
    const k = float(maxi(n, 1)) / float(maxi(n, 1) + 1);
    let share = 1.0;
    const cap = UiKit.gfloat('waiter_capacity_per_min', [], 0.0);
    const info = UiKit.gcall('bottleneck_info', [], {});
    if (cap > 0.0 && is_dict(info) && dhas(info, 'throughput')) {
      share = pow(clampf(float(info['throughput']) / cap, 0.0, 1.0), 2.0);
    }
    return floor_s + queue * (1.0 - share * (1.0 - pow(k, WAIT_EXP)));
  }

  /** "NEW · Food wait 12 s → 7 s" from an effect taken just before a hire. */
  static new_line(role, eff) {
    const kind = str(dget(eff, 'kind', ''));
    const a = float(dget(eff, 'now', 0.0));
    const b = float(dget(eff, 'after', 0.0));
    if (kind === 'wait') {
      return UiKit.t(role === 'waiters' ? 'NEW · Food wait {a} → {b}' : 'NEW · Bill wait {a} → {b}').format(
        { 'a': StaffRows.secs_word(a), 'b': StaffRows.secs_word(b) });
    }
    if (kind === 'rate') {
      return UiKit.t(role === 'waiters' ? 'NEW · An order every {a} → {b}' : 'NEW · A bill every {a} → {b}').format(
        { 'a': StaffRows.secs1(a), 'b': StaffRows.secs1(b) });
    }
    return UiKit.t('NEW');
  }

  /** Speed gain per level (economy "waiters.speed_step", 1.05). */
  static speed_step() {
    const v = UiKit.gcall('waiter_value', ['speed_step', SPEED_STEP], SPEED_STEP);
    if (is_num(v)) {
      return maxf(1.0, float(v));
    }
    return SPEED_STEP;
  }

  /** Cashier i's next-level bill rate (service_div per level). */
  static galla_next_rate(i) {
    let div = 1.02;
    const e = Game.get('eco');
    if (is_dict(e)) {
      const g = dget(e, 'galla', {});
      if (is_dict(g)) {
        div = float(dget(g, 'service_div', 1.02));
      }
    }
    return Game.galla_rate(i) * div;
  }

  /** "12 s" / "7 s" (whole seconds, at least 1; Hindi "12 से॰"). */
  static secs_word(v) {
    return fmt('%d', maxi(1, int(roundf(v)))) + Fmt.unit_s();
  }

  /** "4.5 s" (one decimal). */
  static secs1(v) {
    return fmt('%.1f', maxf(0.1, v)) + Fmt.unit_s();
  }

  // ================================================================ builders
  /** The role avatar: the waiter / cashier glyph on a saffron disc, with a small
   *  green "+" (hire) or up arrow (upgrade) at its lower right. */
  static avatar(parent, role, pos, d, badge) {
    const ic = new UiIcon(role === 'waiters' ? 'waiter' : 'galla', new Vector2(d, d), Color.WHITE, UiKit.SAFFRON);
    ic.pad = 0.16;
    ic.position = pos;
    parent.add_child(ic);
    if (badge !== '') {
      const b = new UiIcon(badge, new Vector2(d * 0.36, d * 0.36), Color.WHITE, UiKit.GAIN);
      b.pad = badge === 'plus' ? 0.24 : 0.3;
      b.position = pos.add(new Vector2(d * 0.7, d * 0.68));
      parent.add_child(b);
    }
    return ic;
  }

  /** Saffron purchase button (196 x 72) at the right of a card. */
  static buy_button(card, caption, y, sz = BTN_SIZE) {
    const btn = new UiButton(caption, UiKit.SAFFRON, sz);
    btn.set_font_sizes(caption.length <= 9 ? 20 : 18, 24);
    btn.big_ring = true;
    card.add_child(btn);
    btn.position = new Vector2(card.size.x - sz.x - 18.0, y);
    return btn;
  }

  /** "Lv 12" pill (Hindi "लेवल 12": wider). */
  static level_pill(parent, text, pos) {
    let w = text.length <= 5 ? 64.0 : 76.0;
    if (UiKit.is_hindi()) {
      w = 78.0;
    }
    const p = UiKit.pill(UiKit.TEAL, new Vector2(w, 28));
    parent.add_child(p);
    p.position = pos;
    return UiKit.label_in(p, text, new Vector2(0, -6), new Vector2(w, 40), 17, Color.WHITE);
  }

  /** Small all-caps section caption ("YOUR WAITERS"). */
  static section(parent, text, y) {
    return UiKit.label_in(parent, text, new Vector2(22, y), new Vector2(500, 28), 18, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_LEFT);
  }

  /** The largest of `sizes` (bold) at which `text` fits `max_w`. */
  static fit_px(text, sizes, max_w) {
    const f = UiKit.font_bold();
    for (const v of sizes) {
      if (f == null || f.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, int(v)).x <= max_w) {
        return int(v);
      }
    }
    return int(sizes[sizes.size() - 1]);
  }

  /** A dashed note in the HIRE slot at the cap: "All 3 waiters hired (max).
   *  Upgrade them to walk faster." */
  static max_text(role) {
    const m = StaffRows.max_of(role);
    if (role === 'waiters') {
      return fmt(UiKit.t('All %d waiters hired (max). Upgrade them to walk faster.'), m);
    }
    if (m === 2) {
      return UiKit.t('Both cash counters are open (max 2). Upgrade the cashiers to bill faster.');
    }
    return fmt(UiKit.t('All %d cashiers hired (max). Upgrade them to bill faster.'), m);
  }
}

/** Dashed rounded outline on a translucent face (the max note).
 *  (Inner class StaffRows.DashedNote.) */
export class DashedNote extends Control {
  text = '';
  _label = null;

  constructor(p_text = '') {
    super();
    this.text = p_text;
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._label = UiKit.label(p_text, 18, UiKit.INK_SOFT, 0, UiKit.INK, 'body');
    this._label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER;
    this._label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this._label.clip_text = true;
    this.add_child(this._label);
    this.resized.connect(this.cb('_fit'));
  }

  _fit() {
    const w = maxf(this.size.x - 36.0, 10.0);
    const f = UiKit.font_body();
    let px = 15;
    for (const v of [18, 17, 16, 15]) {
      if (f == null || f.get_string_size(this.text, HORIZONTAL_ALIGNMENT_LEFT, -1, int(v)).x <= w) {
        px = int(v);
        break;
      }
    }
    this._label.add_theme_font_size_override('font_size', px);
    UiKit.place(this._label, new Vector2(18, 0), new Vector2(w, this.size.y));
    this.queue_redraw();
  }

  _draw() {
    const r = new Rect2(new Vector2(1.5, 1.5), this.size.sub(new Vector2(3, 3)));
    this.draw_style_box(UiKit.box(new Color(1, 1, 1, 0.42), 14.0), r);
    const pts = UiIcon.rrect_pts(r, 14.0);
    const col = new Color(UiKit.INK_SOFT, 0.55);
    for (let i = 0; i < pts.size(); i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.size()];
      this.draw_dashed_line(a, b, col, 2.0, 8.0, false);
    }
  }
}
StaffRows.DashedNote = DashedNote;

