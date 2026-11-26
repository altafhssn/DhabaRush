// Port of scripts/v3/ui/next_chip.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, Color, Vector2, Rect2, TextServer, InputEventMouseButton,
  HORIZONTAL_ALIGNMENT_LEFT, VERTICAL_ALIGNMENT_CENTER, MOUSE_BUTTON_LEFT,
  OS, print, str, int, float, bool, fmt, dget, dhas, ddup, dempty, is_dict, is_instance_valid,
  callable_valid, bindv, call_deferred, ne,
  clampf, maxf, mini, absf, pow, cos, TAU, INF,
} from '../../../gd/index.js';
import { Game, Refs, Sfx, Analytics } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { Fmt } from '../core/fmt.js';
import { Director } from '../tutorial/director.js';

// NEXT chip (UX fix A7 / D10, mockups 01 and 04): one always-visible line
// of guidance in the freed Sikke slot, right of the money pill. It names the
// next goal ("NEXT: LASSI COUNTER" / "Save 1,500 / 3,000") or, as a red
// pulsing PROBLEM chip, the current problem and its fix ("PROBLEM · 3
// WAITING" / "Seats full · Build a table"). A tap emits `tapped(hint)`; UiRoot
// opens the panel and puts the coach hand on the button that fixes it.
//
// evaluate() (every EVAL_EVERY s and on the Game signals): the first match
// of seats (door line for SEATS_PROBLEM_AFTER s, tables left, seats the
// readout's limit) -> waiter
// gate (next build waits on waiters) -> food wait (tone "bad", waiters are
// the bottleneck) -> cashier line (gallas are the bottleneck, line >= 3) ->
// build ready -> save up (with a progress bar) -> once every counter is
// built, an endless goal (soft launch polish: next table, hire, dish
// milestone, speed, level milestone; see _endless()). Hint shape:
// {id, problem, line1, line2, icon, panel, coach, progress, station}
// (+ "bar": draw the progress bar, "role": the hire's STAFF role).
// Visible only in free play with the full HUD, no Director chain, no
// dialogue, no panel or popup and the HUD in "gameplay" mode. The first
// time it shows it plays the gold reveal burst (note "next_chip_revealed").
//
// Round 2 step 1 (docs/round2/ui-proposal.md §3.8 / §4):
//  - Also shown in the tutorial whenever Refs.director.allows_next_chip()
//    says so (its free step, no line or gate up), from about 1:30, so the
//    player always has a goal. In the tutorial it shows the goal only
//    ("NEXT: TANDOOR" / "Save 198 / 2,000", or BUILD once affordable), never
//    a PROBLEM chip: the Director teaches those beats itself.
//  - Copy with the three verbs and role numbers: "Hire waiter 3", "Hire
//    cashier 2", "PROBLEM · FOOD WAITING", "PROBLEM · LONG BILL LINE",
//    "Seats full · Build a table".
//
// Round 2 step 2 (docs/round2/ui-proposal.md §3.8):
//  - Routing: the waiter gate and the food wait open STAFF › WAITERS (hint
//    panel "staff:waiters", coach "staff_hire_waiters"), the bill line STAFF
//    › CASHIERS ("staff:cashiers"), the seats the ghost table's 2-tap card or
//    BUILD › TABLES ("tables", coach "seating_add_button").
//  - Copy: "PROBLEM · FOOD WAITING / Hire a waiter", "NEXT: KADAI / Hire
//    waiter 3", "PROBLEM · 3 WAITING / Seats full · Build a table",
//    "PROBLEM · LONG BILL LINE / Upgrade a cashier".
//  - target(): what the hint points at in the world ("build:<id>",
//    "waiters", "tables", "cashiers" or ""). UiRoot shows only that world tag
//    (the one-tag rule); the chip computes it even while it is hidden.
//
// Soft launch FLOW track (2026-10-26, first-10-minutes check):
//  - Interim LEVEL UP goal: while the next counter costs more than
//    SAVE_MINUTES (4) minutes of takings (Game.rate_per_min(); the pacing
//    bot's rule in docs/round2/economy-proposal.md §1: save for a counter
//    once it costs <= 4 min of income, else buy upgrades), the chip names
//    the cheapest next milestone of a built counter instead of a long
//    "Save x / y" stretch: "NEXT: COFFEE / LEVEL UP CHAI · 12/25" (the dish
//    that milestone adds, else "NEXT: CHAI Lv 150"), tap = the counter's
//    sheet with the hand on LEVEL UP. It keeps that counter until the
//    milestone is reached; only milestones costing at most
//    INTERIM_MAX_SHARE of the counter's build price qualify (never for the
//    lassi, the goal Munshi-ji names as the tutorial ends). Without one,
//    or once the counter is within 4 minutes or the cash covers it, the
//    save / build goal shows.
//    (After the kadai, _endless() as before.)
//  - Waiter gate: while the waiter hire is not affordable the chip saves
//    for it ("NEXT: HIRE WAITER 3 / Save 67 / 1,200" with the bar) instead
//    of "Hire waiter 3", which opened STAFF on a grey HIRE button.
//  - Save hints carry "saving": UiRoot puts no coach hand on a button the
//    player cannot pay for yet.
//
// Core and feel (W2-HUD; C2.5, C2.6, C3.1, C5.2, C5.3, C6.1, C6.3):
//  - Waiter hire hints (waiter gate, food waiting, the endless hire of a
//    waiter) open the in-world 2-tap card: panel "quick:waiters", coach
//    "quick_buy_button" (UiRoot routes it, W2-ROOT). "Upgrade your waiters"
//    stays STAFF › WAITERS.
//  - One source: the PROBLEM stage test reads Game.bottleneck_state().limit
//    (the readout module, the same numbers as the HUD meter and the sheet);
//    problem_stage() tells the meter which row is the PROBLEM.
//  - The seats PROBLEM's line 2 is "+{money}/min with one more table"
//    (Game.preview_table()).
//  - After the problems, before the counters and the endless ladder: the
//    Family Dhaba (ready, or saving once unlocked; panel "promo:renovation"),
//    the next highway (panel "promo:move", hint "target" = its id) and the
//    signboard (only while Game.signboard_offer().offer; panel
//    "daftar:signboard").
//  - The endless ladder never names SPEED or a cook on a counter where
//    Game.station_help(id, kind).helps is false.
//  - Debug print "[chip] <id> panel=<panel>" when a new hint shows.

const H = 76.0;
const MIN_X = 304.0;
const RIGHT = 708.0;
const TOP = 112.0;
const EVAL_EVERY = 0.5;
const SEATS_PROBLEM_AFTER = 4.0;
const LIP = 4.0;
const RADIUS = 20.0;
const ICON_AT = new Vector2(8, 9);
const ICON_D = 58.0;
const GLYPH_D = 40.0;
const LINE1_AT = new Vector2(78, 11);
const LINE2_AT = new Vector2(78, 33);
const LINE2_PX = [25, 24, 23, 22, 21, 20];
const BAR_AT = new Vector2(78, 64);
const FADE = 0.15;
const PULSE_HZ = 1.2;
const GLOW_PX = 7.0;
const REVEAL_NOTE = 'next_chip_revealed';
// Core and feel C3.1: waiter hire hints open the in-world 2-tap card.
const WAITER_PANEL = 'quick:waiters';
const WAITER_COACH = 'quick_buy_button';
// PROBLEM hint id -> the readout row it names (problem_stage()).
const PROBLEM_STAGE = { 'food': 'waiters', 'seats': 'seats', 'cashier': 'cashiers' };

// ================================================================ interim goal (FLOW)
// The pacing bot saves for a counter once it costs at most this many
// minutes of takings; before that it buys upgrades.
const SAVE_MINUTES = 4.0;
// A milestone qualifies as the interim goal only if reaching it costs at
// most this share of the counter being saved for.
const INTERIM_MAX_SHARE = 0.5;
// Counters the chip always saves for: the tutorial's last line (l17) names
// the lassi as the next goal, so the chip agrees with Munshi-ji.
const INTERIM_SKIP = ['lassi'];

// ================================================================ endless goals
// (see the comment above _endless())
const ENDLESS_HOLD = 15.0;
// Short counter names for the chip's 25 px line ("CHAI", not "CHAI
// COUNTER"); each is already a msgid (the station / first dish name).
const SHORT_NAME = { 'chai': 'CHAI', 'tandoor': 'TANDOOR', 'lassi': 'LASSI', 'kadai': 'KADAI' };

export class NextChip extends Control {
  static H = H;
  static MIN_X = MIN_X;
  static RIGHT = RIGHT;
  static TOP = TOP;
  static EVAL_EVERY = EVAL_EVERY;
  static SEATS_PROBLEM_AFTER = SEATS_PROBLEM_AFTER;
  static LIP = LIP;
  static RADIUS = RADIUS;
  static ICON_AT = ICON_AT;
  static ICON_D = ICON_D;
  static GLYPH_D = GLYPH_D;
  static LINE1_AT = LINE1_AT;
  static LINE2_AT = LINE2_AT;
  static LINE2_PX = LINE2_PX;
  static BAR_AT = BAR_AT;
  static FADE = FADE;
  static PULSE_HZ = PULSE_HZ;
  static GLOW_PX = GLOW_PX;
  static REVEAL_NOTE = REVEAL_NOTE;
  static WAITER_PANEL = WAITER_PANEL;
  static WAITER_COACH = WAITER_COACH;
  static PROBLEM_STAGE = PROBLEM_STAGE;
  static SAVE_MINUTES = SAVE_MINUTES;
  static INTERIM_MAX_SHARE = INTERIM_MAX_SHARE;
  static INTERIM_SKIP = INTERIM_SKIP;
  static ENDLESS_HOLD = ENDLESS_HOLD;
  static SHORT_NAME = SHORT_NAME;

  /** () -> String, set by Hud: the shown mode ("gameplay", "sheet", ...). */
  mode_fn = null;
  /** () -> float, set by Hud: the cash the pill shows (rewards held back). */
  cash_fn = null;
  hint = {};

  _icon = null;
  _l1 = null;
  _l2 = null;
  _content = null;
  _sb_face = null;
  _sb_lip = null;
  _sb_glow = null;
  _eval_t = 0.0;
  _clock = 0.0;
  _door_t0 = -1.0;
  _shown = false;
  _shown_id = '';
  _text_key = '';
  _fade_tw = null;
  _swap_tw = null;
  _pulse_t = 0.0;
  // web: GDScript `_dirty`; renamed because CanvasItem (gd/canvas_item.js) keeps its redraw flag in this._dirty.
  _dirty_gd = true;

  constructor() {
    super();
    this.add_signals('tapped');
    this.mouse_filter = Control.MOUSE_FILTER_STOP;
    this.visible = false;
    this.modulate = this.modulate.with_a(0.0);
    this.position = new Vector2(MIN_X, TOP);
    this.size = new Vector2(RIGHT - MIN_X, H);
    this.pivot_offset = this.size.mul(0.5);
    this.set_meta('ui_radius', RADIUS);
    this._sb_face = UiKit.box(UiKit.CREAM_BTN, RADIUS, 3, UiKit.TEAL);
    this._sb_lip = UiKit.box(UiKit.TEAL_DARK, RADIUS);
    this._sb_glow = UiKit.box(new Color(UiKit.BAD, 0.0), RADIUS + GLOW_PX);
    this._sb_glow.shadow_color = new Color(UiKit.BAD, 0.55);
    this._sb_glow.shadow_size = int(GLOW_PX);
    this._content = new Control();
    this._content.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.add_child(this._content);
    this._content.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._icon = new UiIcon('waiter', new Vector2(ICON_D, ICON_D), Color.WHITE, UiKit.TEAL_LIGHT);
    this._icon.pad = (ICON_D - GLYPH_D) / ICON_D;
    this._icon.position = ICON_AT;
    this._content.add_child(this._icon);
    this._l1 = UiKit.label('', 16, UiKit.TEAL_DARK);
    this._l1.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this._l1.clip_text = true;
    this._content.add_child(this._l1);
    this._l2 = UiKit.label('', 25, UiKit.INK);
    this._l2.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this._l2.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS;
    this._l2.clip_text = true;
    this._content.add_child(this._l2);
    this._relayout();
  }

  _ready() {
    for (const sig of ['cash_changed', 'waiter_changed', 'seating_changed', 'station_changed', 'building_built']) {
      UiKit.gconnect(sig, this.cb('_mark_dirty'));
    }
    this.set_process(true);
  }

  // ================================================================ public API
  /** Hud: x = maxf(MIN_X, money pill right + 12). */
  set_left(x) {
    const l = maxf(MIN_X, x);
    if (absf(l - this.position.x) < 0.5) {
      return;
    }
    this.position = new Vector2(l, TOP);
    this.size = new Vector2(maxf(RIGHT - l, 160.0), H);
    this.pivot_offset = this.size.mul(0.5);
    this._relayout();
    this._fit_line2();
    this.queue_redraw();
  }

  is_problem() {
    return bool(dget(this.hint, 'problem', false));
  }

  /** One-tag rule: the world thing this hint points at - "build:<id>" (the
   *  next build pad), "waiters" (the ghost waiter), "tables" (the ghost table),
   *  "cashiers" (no tag) or "". */
  target() {
    switch (str(dget(this.hint, 'id', ''))) {
      case 'waiter_gate': case 'food':
        return 'waiters';
      case 'seats':
        return 'tables';
      case 'cashier':
        return 'cashiers';
      case 'build': case 'save': {
        const sid = str(dget(this.hint, 'station', ''));
        return sid !== '' ? 'build:' + sid : '';
      }
      case 'table':
        return 'tables';
      case 'dish': case 'level': {
        // FLOW interim goal: the counter being saved for keeps its pad tag.
        const bt = str(dget(this.hint, 'build_target', ''));
        return bt !== '' ? 'build:' + bt : '';
      }
      case 'hire':
        switch (str(dget(this.hint, 'role', ''))) {
          case 'waiters':
            return 'waiters';
          case 'cashiers':
            return 'cashiers';
        }
        break;
    }
    return '';
  }

  is_showing() {
    return this._shown;
  }

  /** Core and feel C2.6: the readout row of the current PROBLEM hint
   *  ("waiters" | "seats" | "cashiers"), "" when the hint is not a PROBLEM.
   *  The HUD meter turns that row red (one source with the chip). */
  problem_stage() {
    if (!this.is_problem()) {
      return '';
    }
    return str(dget(PROBLEM_STAGE, str(dget(this.hint, 'id', '')), ''));
  }

  /** Picks the hint (first match wins; {"id": ""} = nothing to show). */
  evaluate() {
    const nb = Game.next_build_id();
    const noun = nb !== '' ? this.tr(Game.station_noun(nb)).to_upper() : '';
    const door = this._door_waiting();
    // In the tutorial (round 2: the chip shows in its free step) only the goal.
    const free_play = Game.is_tutorial_done();
    // One source (C2.6): the readout's limit, "" while the road is the limit.
    const stage = free_play ? str(dget(Game.bottleneck_state(), 'limit', '')) : '';
    // 1 seats: a door line for SEATS_PROBLEM_AFTER s, tables left to buy and
    // the seats are the readout's limit (a bunched bus while another stage is
    // the limit falls through to that stage's PROBLEM or the goal).
    if (free_play && stage === 'seats' && door > 0 && this._door_t0 >= 0.0 && this._clock - this._door_t0 >= SEATS_PROBLEM_AFTER
        && UiKit.gint('table_count', [], 0) < UiKit.gint('table_max', [], 0)) {
      return this._hint('seats', true, fmt(this.tr('PROBLEM · %d WAITING'), door), this._seats_line2(), 'charpai',
        'tables', 'seating_add_button');
    }
    // FLOW: the next counter costs more than SAVE_MINUTES of takings (and the
    // cash does not cover it yet: an affordable counter is always the goal).
    let far = free_play && nb !== '' && this._build_far(nb) && !Game.can_afford(Game.build_cost(nb));
    // The level goal for it ({} when no milestone qualifies: then the counter
    // counts as within reach, waiter gate first).
    const interim = far ? this._interim(nb) : {};
    if (dempty(interim)) {
      far = false;
      this._interim_sid = '';
    }
    // 2 the next build (within reach) waits on waiters.
    if (free_play && nb !== '' && !far && Game.build_block_reason(nb).begins_with('waiters:')) {
      const wn = Game.waiter_count() + 1;
      const wc = Game.waiter_hire_cost();
      if (Game.can_afford(wc)) {
        return this._hint('waiter_gate', false, fmt(this.tr('NEXT: %s'), noun), fmt(this.tr('Hire waiter %d'), wn),
          'waiter', WAITER_PANEL, WAITER_COACH, 0.0, nb);
      }
      const wcash = callable_valid(this.cash_fn) ? float(this.cash_fn()) : Game.cash;
      return this._save_hint('waiter_gate', fmt(this.tr('NEXT: %s'), fmt(this.tr('Hire waiter %d'), wn).to_upper()), wcash, wc, 'waiter',
        WAITER_PANEL, WAITER_COACH, nb);
    }
    if (stage === 'waiters' || stage === 'cashiers') {
      const st = Game.stats();
      const tones = is_dict(dget(st, 'tones', {})) ? dget(st, 'tones', {}) : {};
      // 3 food waits too long and the waiters are the limit.
      if (stage === 'waiters' && str(dget(tones, 'avg_food_wait', '')) === 'bad') {
        if (Game.can_hire_waiter()) {
          return this._hint('food', true, this.tr('PROBLEM · FOOD WAITING'), this.tr('Hire a waiter'), 'waiter', WAITER_PANEL,
            WAITER_COACH);
        }
        return this._hint('food', true, this.tr('PROBLEM · FOOD WAITING'), this.tr('Upgrade your waiters'), 'waiter', 'staff:waiters',
          fmt('staff_upgrade_waiters_%d', Game.waiter_pick()));
      }
      // 4 a long bill line and the cashiers are the limit.
      const line = float(dget(st, 'avg_galla_line', 0.0));
      if (stage === 'cashiers' && line >= 3.0) {
        const l1 = this.tr('PROBLEM · LONG BILL LINE');
        if (Game.can_hire_galla()) {
          return this._hint('cashier', true, l1, fmt(this.tr('Hire cashier %d'), Game.galla_count() + 1), 'galla', 'staff:cashiers',
            'staff_hire_cashiers');
        }
        return this._hint('cashier', true, l1, this.tr('Upgrade a cashier'), 'galla', 'staff:cashiers',
          fmt('staff_upgrade_cashiers_%d', this._lowest_galla()));
      }
    }
    // Core and feel: the Family Dhaba, the next highway, the signboard.
    if (free_play) {
      const ph = this._promo_hint();
      if (!dempty(ph)) {
        return ph;
      }
    }
    if (nb === '') {
      // 7 every counter is built: an endless goal (soft launch polish).
      return free_play ? this._endless() : { 'id': '' };
    }
    // FLOW: a far-off counter: level a counter up to its next milestone first.
    if (far) {
      return interim;
    }
    const cost = Game.build_cost(nb);
    // 5 the next build is affordable.
    if (Game.build_affordable(nb)) {
      return this._hint('build', false, fmt(this.tr('NEXT: %s'), noun), this.tr('BUILD {name} · {cost}').format(
        { 'name': UiKit.station_name(nb), 'cost': Fmt.price(cost) }),
        'hammer', 'daftar', 'daftar_build_' + nb, 0.0, nb);
    }
    // 6 save up for it.
    const cash = callable_valid(this.cash_fn) ? float(this.cash_fn()) : Game.cash;
    const icon = str(dget(UiKit.station_ui(nb), 'icon', 'hammer'));
    return this._hint('save', false, fmt(this.tr('NEXT: %s'), noun), fmt(this.tr('Save %s / %s'), NextChip._save_money(cash), Fmt.price(cost)), icon,
      'daftar', '', clampf(cash / maxf(cost, 0.0001), 0.0, 1.0), nb);
  }

  // ================================================================ interim goal (FLOW)
  // (SAVE_MINUTES, INTERIM_MAX_SHARE: module constants above.)

  /** The counter whose next milestone the chip names (kept until reached). */
  _interim_sid = '';
  _interim_target = 0;

  // (INTERIM_SKIP: module constant above.)

  /** The counter `nb` costs more than SAVE_MINUTES of takings. */
  _build_far(nb) {
    if (INTERIM_SKIP.has(nb)) {
      return false;
    }
    const rate = Game.rate_per_min();
    return rate > 0.0 && Game.build_cost(nb) > SAVE_MINUTES * rate;
  }

  /** Cash to level `sid` from its level to `target` (level costs grow by
   *  level_cost_growth a level; no milestone lies in between). */
  static _cost_to_level(sid, target) {
    const n = target - Game.station_level(sid);
    if (n <= 0) {
      return 0.0;
    }
    const g = float(dget(Game.station_def(sid), 'level_cost_growth', 1.02));
    const first = Game.level_cost(sid);
    if (absf(g - 1.0) < 0.0001) {
      return first * n;
    }
    return first * (pow(g, float(n)) - 1.0) / (g - 1.0);
  }

  /** "NEXT: COFFEE / LEVEL UP CHAI · 12/25" for the built counter whose next
   *  milestone is cheapest to reach (at most INTERIM_MAX_SHARE of the build
   *  being saved for); the same counter until its milestone is reached. {}
   *  when none qualifies. */
  _interim(nb) {
    const cap = Game.build_cost(nb) * INTERIM_MAX_SHARE;
    let sid = this._interim_sid;
    if (sid !== '' && (!Game.is_built(sid) || Game.level_maxed(sid) || Game.station_level(sid) >= this._interim_target)) {
      sid = '';
    }
    if (sid === '') {
      let best = INF;
      for (const s2 of Game.built_station_ids()) {
        if (Game.level_maxed(s2)) {
          continue;
        }
        const c = NextChip._cost_to_level(s2, Game.level_milestone(s2));
        if (c <= cap && c < best) {
          best = c;
          sid = s2;
        }
      }
      if (sid === '') {
        this._interim_sid = '';
        return {};
      }
      this._interim_sid = sid;
      this._interim_target = Game.level_milestone(sid);
    }
    const h = this._milestone_hint(sid, this._interim_target);
    h['build_target'] = nb;
    return h;
  }

  /** The goal "reach level `target` at `sid`": the dish that opens there
   *  ("NEXT: COFFEE"), else the level ("NEXT: CHAI Lv 150"); line 2 "LEVEL UP
   *  CHAI · 12/25", the bar = the level progress since the last milestone. */
  _milestone_hint(sid, target) {
    const lv = Game.station_level(sid);
    let dkey = '';
    for (const e of Game.menu(sid)) {
      if (is_dict(e) && int(dget(e, 'from_level', 1)) === target) {
        dkey = str(dget(e, 'key', ''));
        break;
      }
    }
    const prev = mini(Game.level_milestone_prev(sid), lv);
    const l1 = fmt(this.tr('NEXT: %s'), dkey !== '' ? this.tr(Game.dish_name(sid, dkey)) : fmt('%s %s', this._short(sid), Fmt.level(target)));
    const h = this._hint(dkey !== '' ? 'dish' : 'level', false, l1, this._level_line(sid, lv, target),
      str(dget(UiKit.station_ui(sid), 'icon', 'hammer')), 'station:' + sid, 'level_up_button',
      clampf(float(lv - prev) / maxf(1.0, float(target - prev)), 0.0, 1.0), sid);
    h['bar'] = true;
    h['saving'] = !Game.can_afford(Game.level_cost(sid));
    return h;
  }

  // ================================================================ endless goals
  // Soft launch polish: once every counter is built (after the kadai) the chip
  // still names a goal, so the player always has one. Candidates (hint ids):
  //   table  the next table set: "NEXT: TABLE 4 / BUILD TABLE 4 · 1,800" or
  //          "Save 900 / 1,800" (BUILD › TABLES or the ghost table's card)
  //   hire   Game.best_hire() (the STAFF badge's pick): "NEXT: HIRE WAITER 4 /
  //          HIRE · 1,200" (STAFF on that tab, hand on its HIRE)
  //   dish   the nearest dish still locked on a built counter (menus open at
  //          L25 / L50 / L100): "NEXT: DAL MAKHANI / LEVEL UP KADAI · 18/25"
  //          (the counter's sheet, hand on LEVEL UP)
  //   speed  the cheapest SPEED upgrade left (once every dish is out)
  //   level  the next level milestone (150, 200 ...) of the lowest counter
  // Ladder: table, hire (only while affordable), dish, hire, speed, level. A
  // goal stays up at least ENDLESS_HOLD s while it is still a candidate, so
  // the chip does not flip between two goals as the cash goes up and down.
  // (ENDLESS_HOLD, SHORT_NAME: module constants above.)

  _endless_kind = '';
  _endless_t0 = -999.0;

  _endless() {
    const cash = callable_valid(this.cash_fn) ? float(this.cash_fn()) : Game.cash;
    const c = {};
    // table: the next table set.
    if (!Game.table_maxed()) {
      const tname = fmt(this.tr('TABLE %d'), Game.table_count() + 1);
      const tc = Game.table_cost();
      const tl1 = fmt(this.tr('NEXT: %s'), tname);
      if (Game.can_afford(tc)) {
        c['table'] = this._hint('table', false, tl1, this.tr('BUILD {name} · {cost}').format({ 'name': tname, 'cost': Fmt.price(tc) }),
          'table_plus', 'tables', 'seating_add_button');
      } else {
        c['table'] = this._save_hint('table', tl1, cash, tc, 'table_plus', 'tables', 'seating_add_button');
      }
    }
    // hire: the STAFF badge's best hire.
    const bh = Game.best_hire();
    const role = str(dget(bh, 'role', ''));
    let hire_now = false;
    if (role !== '') {
      const hc = float(dget(bh, 'cost', 0.0));
      hire_now = bool(dget(bh, 'affordable', false));
      let st = str(dget(bh, 'station', ''));
      let hl1 = '';
      let hl2 = fmt('%s · %s', this.tr('HIRE'), Fmt.price(hc));
      let icon = 'staff_plus';
      let coach = 'staff_hire_' + role;
      let panel = 'staff:' + role;
      switch (role) {
        case 'waiters':
          hl1 = fmt(this.tr('NEXT: %s'), fmt(this.tr('Hire waiter %d'), Game.waiter_count() + 1).to_upper());
          icon = 'waiter';
          panel = WAITER_PANEL;
          coach = WAITER_COACH;
          break;
        case 'cashiers':
          hl1 = fmt(this.tr('NEXT: %s'), fmt(this.tr('Hire cashier %d'), Game.galla_count() + 1).to_upper());
          icon = 'galla';
          break;
        default:
          if (st === '') {
            st = Game.staff_cook_station();
          }
          hl1 = fmt(this.tr('NEXT: %s'), this.tr('HIRE COOK'));
          hl2 = fmt('%s · %s', this._short(st), Fmt.price(hc));
          coach = 'staff_hire_cooks_' + st;
          break;
      }
      // C2.5: never a cook on a counter that is not the bottleneck.
      const helps = role === 'waiters' || role === 'cashiers' || NextChip._helps(st, 'cook');
      if ((st !== '' || role !== 'cooks') && helps) {
        if (hire_now) {
          c['hire'] = this._hint('hire', false, hl1, hl2, icon, panel, coach, 0.0, st);
        } else {
          c['hire'] = this._save_hint('hire', hl1, cash, hc, icon, panel, coach, st);
        }
        c['hire']['role'] = role;
      } else {
        hire_now = false;
      }
    }
    // dish: the nearest locked dish on a built counter.
    let dst = '';
    let dkey = '';
    let dfrom = 0;
    let dleft = 1 << 30;
    const built = Game.built_station_ids();
    for (const sid of built) {
      if (Game.level_maxed(sid)) {
        continue;
      }
      const lv = Game.station_level(sid);
      for (const e of Game.menu(sid)) {
        if (!is_dict(e)) {
          continue;
        }
        const fl = int(dget(e, 'from_level', 1));
        if (fl > lv && fl - lv < dleft) {
          dleft = fl - lv;
          dst = sid;
          dfrom = fl;
          dkey = str(dget(e, 'key', ''));
        }
      }
    }
    if (dst !== '') {
      const lv2 = Game.station_level(dst);
      const prev = mini(Game.level_milestone_prev(dst), lv2);
      c['dish'] = this._hint('dish', false, fmt(this.tr('NEXT: %s'), this.tr(Game.dish_name(dst, dkey))),
        this._level_line(dst, lv2, dfrom), str(dget(UiKit.station_ui(dst), 'icon', 'hammer')), 'station:' + dst,
        'level_up_button', clampf(float(lv2 - prev) / maxf(1.0, float(dfrom - prev)), 0.0, 1.0), dst);
      c['dish']['bar'] = true;
    }
    // speed: the cheapest SPEED upgrade left (C2.5: only where it helps).
    let sst = '';
    for (const sid of built) {
      if (!Game.proc_maxed(sid) && NextChip._helps(sid, 'speed') && (sst === '' || Game.proc_cost(sid) < Game.proc_cost(sst))) {
        sst = sid;
      }
    }
    if (sst !== '') {
      const pc = Game.proc_cost(sst);
      const sl1 = fmt(this.tr('NEXT: %s'), fmt('%s %s', this._short(sst), this.tr('SPEED')));
      if (Game.can_afford(pc)) {
        c['speed'] = this._hint('speed', false, sl1, fmt('%s · %s', this.tr('UPGRADE'), Fmt.price(pc)), 'clock',
          'station:' + sst, 'processing_button', 0.0, sst);
      } else {
        c['speed'] = this._save_hint('speed', sl1, cash, pc, 'clock', 'station:' + sst, 'processing_button', sst);
      }
    }
    // level: the next milestone of the lowest counter.
    let lst = '';
    for (const sid of built) {
      if (!Game.level_maxed(sid) && (lst === '' || Game.station_level(sid) < Game.station_level(lst))) {
        lst = sid;
      }
    }
    if (lst !== '') {
      const m = Game.level_milestone(lst);
      c['level'] = this._hint('level', false, fmt(this.tr('NEXT: %s'), fmt('%s %s', this._short(lst), Fmt.level(m))),
        this._level_line(lst, Game.station_level(lst), m), str(dget(UiKit.station_ui(lst), 'icon', 'hammer')),
        'station:' + lst, 'level_up_button', Game.level_bar_fill(lst), lst);
      c['level']['bar'] = true;
    }
    return this._endless_pick(c, hire_now);
  }

  /** The ladder with the ENDLESS_HOLD hysteresis ({"id": ""} when nothing is
   *  left: every counter at its max level, speed and staff). */
  _endless_pick(c, hire_now) {
    if (this._endless_kind !== '' && dhas(c, this._endless_kind) && this._clock - this._endless_t0 < ENDLESS_HOLD) {
      return c[this._endless_kind];
    }
    const order = ['table'];
    if (hire_now) {
      order.append('hire');
    }
    order.append_array(['dish', 'hire', 'speed', 'level']);
    for (const k of order) {
      if (dhas(c, k)) {
        if (k !== this._endless_kind) {
          this._endless_kind = k;
          this._endless_t0 = this._clock;
        }
        return c[k];
      }
    }
    this._endless_kind = '';
    return { 'id': '' };
  }

  /** C2.5: Game.station_help(id, kind).helps ("speed" | "cook"): the readout
   *  says this counter's SPEED / cook would raise takings now. */
  static _helps(id, kind) {
    if (id === '') {
      return true;
    }
    return bool(dget(Game.station_help(id, kind), 'helps', true));
  }

  // ================================================================ promotions and signboard (core and feel)
  /** C6.1 / C6.3 / C5.3, in this order: the Family Dhaba (ready: "Ready! Tap to
   *  renovate"; unlocked but short of cash: "Save {money}" with the bar), the
   *  next highway ("A new highway is ready", or "Save {money}"), the signboard
   *  (only while Game.signboard_offer().offer: the road is the limit and it
   *  pays back). {} when none applies. */
  _promo_hint() {
    const cash = callable_valid(this.cash_fn) ? float(this.cash_fn()) : Game.cash;
    // Dhaba growth step 3 (6 Nov): the next stage first (THE SHACK / THE DHABA).
    const gs = Game.has_method('growth_state') ? Game.growth_state() : {};
    if (bool(dget(gs, 'unlocked', false))) {
      const gl1 = fmt(this.tr('NEXT: %s'), this.tr(str(dget(gs, 'title', ''))));
      if (bool(dget(gs, 'affordable', false))) {
        return this._hint('grow', false, gl1, this.tr('Ready! Tap to build'), 'blueprint', 'daftar:grow', 'build_row_grow');
      }
      return this._promo_save('grow', gl1, cash, float(dget(gs, 'cost', 0.0)), float(dget(gs, 'short', 0.0)), 'blueprint',
        'daftar:grow');
    }
    const rs = Game.renovation_state();
    if (bool(dget(rs, 'unlocked', false))) {
      const rl1 = fmt(this.tr('NEXT: %s'), this.tr('FAMILY DHABA'));
      if (bool(dget(rs, 'affordable', false))) {
        return this._hint('renovate', false, rl1, this.tr('Ready! Tap to renovate'), 'family_hall', 'promo:renovation',
          'promo_button');
      }
      return this._promo_save('renovate', rl1, cash, float(dget(rs, 'cost', 0.0)), float(dget(rs, 'short', 0.0)),
        'family_hall', 'promo:renovation');
    }
    for (const lv of Game.location_ids()) {
      const lid = str(lv);
      const ls = Game.location_state(lid);
      if (!bool(dget(ls, 'unlocked', false))) {
        continue;
      }
      const nm = str(dget(Game.location_def(lid), 'name', lid.to_upper()));
      const ml1 = fmt(this.tr('NEXT: %s'), this.tr(nm));
      let mh;
      if (bool(dget(ls, 'affordable', false))) {
        mh = this._hint('move', false, ml1, this.tr('A new highway is ready'), 'highway', 'promo:move', 'promo_button');
      } else {
        mh = this._promo_save('move', ml1, cash, float(dget(ls, 'cost', 0.0)), float(dget(ls, 'short', 0.0)), 'highway',
          'promo:move');
      }
      mh['target'] = lid;
      return mh;
    }
    if (bool(dget(Game.signboard_offer(), 'offer', false))) {
      return this._hint('signboard', false, fmt(this.tr('NEXT: %s'), this.tr('SIGNBOARD')), this.tr('The road is the limit now'), 'signboard',
        'daftar:signboard', 'build_row_signboard');
    }
    return {};
  }

  /** "Save {money}" (the cash still missing) with the progress bar; no coach
   *  hand (saving). */
  _promo_save(id, l1, cash, cost, short, icon, panel) {
    const h = this._hint(id, false, l1, this.tr('Save {money}').format({ 'money': Fmt.money(short) }), icon, panel,
      'promo_button', clampf(cash / maxf(cost, 0.0001), 0.0, 1.0));
    h['bar'] = true;
    h['saving'] = true;
    return h;
  }

  /** The seats PROBLEM's second line: what one more table would add
   *  (Game.preview_table()), else the 0.3.7 line. */
  _seats_line2() {
    const g = float(dget(Game.preview_table(), 'gain_per_min', 0.0));
    if (g > 0.0) {
      return this.tr('+{money}/min with one more table').format({ 'money': Fmt.money(g) });
    }
    return this.tr('Seats full · Build a table');
  }

  /** "LEVEL UP KADAI · 18/25". */
  _level_line(sid, lv, target_lv) {
    return this.tr('LEVEL UP {name} · {lv}/{target}').format({ 'name': this._short(sid), 'lv': Fmt.count(lv),
      'target': Fmt.count(target_lv) });
  }

  /** "CHAI" / "चाय" (the full station name for a counter not in SHORT_NAME). */
  _short(sid) {
    return dhas(SHORT_NAME, sid) ? this.tr(str(SHORT_NAME[sid])) : UiKit.station_name(sid);
  }

  /** A goal not affordable yet: "Save 900 / 1,800" with the progress bar. */
  _save_hint(id, l1, cash, cost, icon, panel, coach, station = '') {
    const h = this._hint(id, false, l1, fmt(this.tr('Save %s / %s'), NextChip._save_money(cash), Fmt.price(cost)), icon, panel,
      coach, clampf(cash / maxf(cost, 0.0001), 0.0, 1.0), station);
    h['bar'] = true;
    h['saving'] = true;
    return h;
  }

  // ================================================================ internals
  _hint(id, problem, l1, l2, icon, panel, coach, progress = 0.0, station = '') {
    return { 'id': id, 'problem': problem, 'line1': l1, 'line2': l2, 'icon': icon, 'panel': panel,
      'coach': coach, 'progress': progress, 'station': station };
  }

  /** "Save 197 / 2,000": whole rupees below 1,000 (no paise on a goal line). */
  static _save_money(cash) {
    if (Fmt.display(cash) < 1000.0) {
      return Fmt.int_floor(Fmt.display(maxf(cash, 0.0)));
    }
    return Fmt.money(cash);
  }

  _lowest_galla() {
    let best = 0;
    const gc = Game.galla_count();
    for (let i = 0; i < gc; i++) {
      if (Game.galla_level(i) < Game.galla_level(best)) {
        best = i;
      }
    }
    return best;
  }

  _door_waiting() {
    const ui = Refs.ui;
    if (ui != null && is_instance_valid(ui) && ui.has_method('door_waiting')) {
      return int(ui.call('door_waiting'));
    }
    return 0;
  }

  _mark_dirty() {
    this._dirty_gd = true;
  }

  _wanted() {
    if (dempty(this.hint) || str(dget(this.hint, 'id', '')) === '') {
      return false;
    }
    if (!Game.is_tutorial_done()) {
      // Round 2: the tutorial's free step (no line or gate up) shows the goal.
      if (!this._director_allows()) {
        return false;
      }
    } else {
      if (Game.hud_reveal < Game.HUD_FULL) {
        return false;
      }
      const d = Refs.director;
      if (d != null && is_instance_valid(d) && d.has_method('is_active') && bool(d.call('is_active'))) {
        return false;
      }
    }
    const dlg = Refs.dialogue;
    if (dlg != null && is_instance_valid(dlg) && dlg.has_method('is_open') && bool(dlg.call('is_open'))) {
      return false;
    }
    const ui = Refs.ui;
    if (ui != null && is_instance_valid(ui)) {
      if (str(ui.get('current_panel')) !== '' || str(ui.get('current_popup')) !== '') {
        return false;
      }
    }
    if (callable_valid(this.mode_fn) && str(this.mode_fn()) !== 'gameplay') {
      return false;
    }
    return true;
  }

  /** Director.allows_next_chip(): true in the tutorial's free step with no
   *  dialogue up (false while there is no Director). */
  _director_allows() {
    if (Refs.director == null || !is_instance_valid(Refs.director)) {
      return false;
    }
    const d = Refs.director instanceof Director ? Refs.director : null;
    return d != null && d.allows_next_chip();
  }

  _process(delta) {
    this._clock += delta;
    this._eval_t += delta;
    if (this._eval_t >= EVAL_EVERY || this._dirty_gd) {
      this._eval_t = 0.0;
      this._dirty_gd = false;
      if (this._door_waiting() > 0) {
        if (this._door_t0 < 0.0) {
          this._door_t0 = this._clock;
        }
      } else {
        this._door_t0 = -1.0;
      }
      this._apply(this.evaluate());
      this._set_shown(this._wanted());
    }
    if (this._shown && this.is_problem()) {
      this._pulse_t += delta;
      const k = 0.02 * (1.0 - cos(TAU * PULSE_HZ * this._pulse_t));
      this.scale = Vector2.ONE.mul(1.0 + k);
    } else if (ne(this.scale, Vector2.ONE)) {
      this.scale = Vector2.ONE;
      this._pulse_t = 0.0;
    }
  }

  _apply(h) {
    const key = fmt('%s|%s|%s|%s|%.3f', dget(h, 'id', ''), dget(h, 'line1', ''), dget(h, 'line2', ''),
      dget(h, 'icon', ''), float(dget(h, 'progress', 0.0)));
    const was_problem = this.is_problem();
    const old_id = str(dget(this.hint, 'id', ''));
    this.hint = h;
    if (key === this._text_key) {
      return;
    }
    // A new hint (id or headline) cross-fades; a running count ("Save 1,523 /
    // 3,000", "3 WAITING" -> "4 WAITING" keeps the headline shape) swaps at once.
    const new_hint = old_id !== str(dget(h, 'id', '')) || this._l1.text.get_slice('·', 0) !== str(dget(h, 'line1', '')).get_slice('·', 0);
    this._text_key = key;
    if (this._shown && new_hint && old_id !== '') {
      // Cross-fade: content out, swap, back in (0.15 s in all).
      if (this._swap_tw != null && this._swap_tw.is_valid()) {
        this._swap_tw.kill();
      }
      this._swap_tw = this.create_tween();
      this._swap_tw.tween_property(this._content, 'modulate:a', 0.0, FADE * 0.5);
      this._swap_tw.tween_callback(bindv(this.cb('_fill'), h));
      this._swap_tw.tween_property(this._content, 'modulate:a', 1.0, FADE * 0.5);
    } else {
      this._fill(h);
    }
    if (was_problem !== this.is_problem()) {
      this.queue_redraw();
    }
    if (this._shown && old_id !== str(dget(h, 'id', ''))) {
      this._log_show();
    }
  }

  _fill(h) {
    const problem = bool(dget(h, 'problem', false));
    this._l1.text = str(dget(h, 'line1', ''));
    this._l2.text = str(dget(h, 'line2', ''));
    this._l1.add_theme_color_override('font_color', problem ? Color.WHITE : UiKit.TEAL_DARK);
    this._l2.add_theme_color_override('font_color', problem ? Color.WHITE : UiKit.INK);
    this._icon.set_icon(str(dget(h, 'icon', 'hammer')));
    this._icon.set_bg(problem ? Color.WHITE : UiKit.TEAL_LIGHT);
    this._fit_line2();
    this.queue_redraw();
  }

  _relayout() {
    const w = this.size.x;
    UiKit.place(this._l1, LINE1_AT, new Vector2(w - LINE1_AT.x - 44.0, 22.0));
    UiKit.place(this._l2, LINE2_AT, new Vector2(w - LINE2_AT.x - 44.0, 36.0));
  }

  /** Line 2 at 25 px, 1 px smaller at a time down to 20 px, then the ellipsis. */
  _fit_line2() {
    const f = UiKit.font_bold();
    const maxw = this.size.x - LINE2_AT.x - 44.0;
    let px = int(LINE2_PX[LINE2_PX.size() - 1]);
    for (const v of LINE2_PX) {
      if (f.get_string_size(this._l2.text, HORIZONTAL_ALIGNMENT_LEFT, -1, int(v)).x <= maxw) {
        px = int(v);
        break;
      }
    }
    this._l2.add_theme_font_size_override('font_size', px);
  }

  _set_shown(on) {
    if (on === this._shown) {
      return;
    }
    this._shown = on;
    if (this._fade_tw != null && this._fade_tw.is_valid()) {
      this._fade_tw.kill();
    }
    this._fade_tw = this.create_tween();
    if (on) {
      this.visible = true;
      this._fill(this.hint);
      this._fade_tw.tween_property(this, 'modulate:a', 1.0, FADE);
      this._log_show();
      if (!Game.note_seen(REVEAL_NOTE)) {
        Game.mark_note(REVEAL_NOTE);
        call_deferred(this.cb('_reveal_burst'));
      }
    } else {
      this._fade_tw.tween_property(this, 'modulate:a', 0.0, FADE);
      this._fade_tw.tween_callback(this.cb('_on_faded'));
    }
  }

  _on_faded() {
    if (!this._shown) {
      this.visible = false;
    }
  }

  _log_show() {
    const id = str(dget(this.hint, 'id', ''));
    if (id === '' || id === this._shown_id) {
      return;
    }
    this._shown_id = id;
    Analytics.event('next_chip_show', { 'id': id });
    if (OS.is_debug_build()) {
      print(fmt('[chip] %s panel=%s', id, str(dget(this.hint, 'panel', ''))));
    }
  }

  _reveal_burst() {
    if (UiKit.fx_call('gem_reveal', [this])) {
      return;
    }
    const j = UiKit.juice_for(this);
    if (j == null) {
      return;
    }
    const c = this.get_global_rect().get_center();
    j.glow(c, 10.0, 160.0, 0.25, new Color(1.0, 0.9, 0.63), 0.2);
    j.ring(c, 40.0, 220.0, 0.25, 3.0, new Color(1.0, 0.8, 0.3), 0.9, 0.1);
    j.spark(c, new Vector2(180, 40), 10, new Vector2(4, 6), new Vector2(20, 20), 0.3);
  }

  _draw() {
    const w = this.size.x;
    const face = new Rect2(0.0, 0.0, w, H - LIP);
    const problem = this.is_problem();
    if (problem) {
      this.draw_style_box(this._sb_glow, face);
      this._sb_lip.bg_color = UiKit.BAD.darkened(0.35);
      this._sb_face.bg_color = UiKit.BAD;
      this._sb_face.set_border_width_all(0);
    } else {
      this._sb_lip.bg_color = UiKit.TEAL_DARK;
      this._sb_face.bg_color = UiKit.CREAM_BTN;
      this._sb_face.set_border_width_all(3);
      this._sb_face.border_color = UiKit.TEAL;
    }
    this.draw_style_box(this._sb_lip, new Rect2(0.0, LIP, w, H - LIP));
    this.draw_style_box(this._sb_face, face);
    UiIcon.glyph(this, '›', new Vector2(w - 22.0, 38.0), 30.0, problem ? Color.WHITE : UiKit.TEAL_DARK);
    if (str(dget(this.hint, 'id', '')) === 'save' || bool(dget(this.hint, 'bar', false))) {
      const bw = w - 122.0;
      const track = new Rect2(BAR_AT, new Vector2(bw, 4.0));
      this.draw_rect(track, UiKit.TEAL_LIGHT);
      const p = clampf(float(dget(this.hint, 'progress', 0.0)), 0.0, 1.0);
      if (p > 0.0) {
        this.draw_rect(new Rect2(BAR_AT, new Vector2(bw * p, 4.0)), UiKit.TEAL);
      }
    }
  }

  _gui_input(event) {
    if (!this._shown) {
      return;
    }
    if (event instanceof InputEventMouseButton) {
      const mb = event;
      if (mb.pressed && mb.button_index === MOUSE_BUTTON_LEFT) {
        this.accept_event();
        UiKit.ripple(this, true);
        Sfx.play('tap', 0.02);
        this.tapped.emit(ddup(this.hint));
      }
    }
  }
}
