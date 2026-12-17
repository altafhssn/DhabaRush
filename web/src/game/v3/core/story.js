// Port of scripts/v3/core/story.gd @ 393558f+ (17 Dec 2026, Stage 2, Godot 4.7.2). Keep in step.
//
// Story (owner's design, 4 Nov 2026; Claude doc "Dhaba Rush Story Design"),
// module "story": Simran's phone. The player builds the dhaba to win over
// Simran's father, who said no to "a tea stall". Simran stays off screen;
// her messages are the game's hints, each tied to a state of the dhaba, so
// a tip is about what would help right now.
//
// Messages arrive one at a time, only once the tutorial is done:
//  - "day1" after DAY1_MIN of free play: the father's no (the motive);
//  - a stage tip ("tip_seats", "tip_cooks", "tip_waiters", "tip_cashiers")
//    once the readout's limit has been that stage for TIP_HOLD_S without a
//    break, and "tip_road" once the road has been the limit that long with
//    the signboard unlocked and unbuilt;
//  - "tip_family" when the Family Dhaba renovation is affordable (before
//    the first one), "tip_nh48" when the move to NH 48 is affordable;
//  - "after_v1" .. "after_v3" a little after each of the father's visits
//    (visit_done(n); the visits themselves are built separately);
//  - "missed_you" once, on a return after MISSED_AWAY_S or more away.
// After "day1", at least GAP_S of play between two messages (the visit
// payoffs and "missed_you" excepted). Each message comes once.
// Game signal phone_message(id) on arrival (the HUD buzzes the PHONE
// button); analytics "phone_message" {id} and "phone_read" {n}.
// Kept through promotions. No class_name: Game loads this by path.
// Saved under save["sys"]["story"]: {inbox: [[id, unix]], read, visits,
// due: {id: seconds left}}.
import {
  RefCounted, Time, INF, print, fmt, dget, dhas, derase, dkeys, ddup, dempty, is_dict, str, int, float, bool,
  clampi, maxf,
} from '../../../gd/index.js';
import { Analytics } from '../../autoload.js';

// Simran's lines (English msgids; Hindi waits for the English to be final).
const MESSAGES = {
  day1: "Papa said no. He said you run a tea stall. I'm sorry. I'm not giving up.",
  tip_seats: 'Papa says your place looks small from the road. More tables, jaan.',
  tip_cooks: "Papa says a kitchen is only as fast as its slowest cook. He'd know, he eats a lot.",
  tip_waiters: 'He hates waiting for food. Hates it. Just saying.',
  tip_cashiers: 'He left a restaurant once because the bill took too long. True story.',
  tip_road: 'He only respects a place with a queue outside. Make them see it from the road.',
  after_v1: "Plastic chairs. That's all he said at dinner. For an hour.",
  tip_family: 'He asked Mummy if your place has a family section. Casually. Not casually.',
  after_v2: "He was testing whether you'd stop him. You didn't. He noticed.",
  tip_nh48: 'He has business in Jaipur next month. If only there was a good dhaba on that road.',
  after_v3: "I saw it. All of it. I'm so proud of you.",
  missed_you: "You didn't reply yesterday. Papa says a man who ignores his phone ignores his customers.",
  // Story moments (26 Nov): between the visits, and the launch ending.
  mid_dhaba: 'Papa drove past your place again. He slowed down. He never slows down.',
  mid_kadai: 'I told Mummy about your egg bhurji. Papa pretended not to listen. He was listening.',
  mid_menu: "Papa asked how many dishes you serve. I counted them for him. He said 'Hmm'. The good Hmm.",
  mid_board: 'Papa read your signboard out loud from the bus. Twice.',
  mid_photo: 'Rani sent me a photo of your menu. I showed Papa. He zoomed in.',
  mid_hall: "Papa told his friend about a dhaba with an AC hall. He didn't say whose.",
  invite: 'Papa wants you to come home for dinner. Sunday. He said, bring the sister too.',
  // Year one, Stage 2 (17 Dec): one note a day while the year runs (DAILY).
  daily_1: "Good morning! Papa read the newspaper's food page out loud. He never does that.",
  daily_2: 'Papa says a good dhaba keeps its tables clean before the rush, not after.',
  daily_3: "Mummy asked what your chai costs. Papa said 'too little'. I think that's a compliment?",
  daily_4: 'Papa respects people who pay their staff on time. He said it twice at lunch.',
  daily_5: "He watched a cooking show and said 'a tandoor is a serious thing'. Hint, hint.",
  daily_6: 'Papa asked if your workers stay long. He thinks loyal staff means an honest owner.',
  daily_7: "One week of the year! I keep a calendar now. Don't laugh.",
  daily_8: 'He drove the long way home today. Past your road. Pretended it was traffic.',
  daily_9: 'Papa says festivals show who a businessman really is. Generous or greedy.',
  daily_10: "Mummy sent you her achaar recipe. Papa doesn't know. Keep it that way.",
  daily_11: 'Papa met a truck driver who talked about your lassi. He came home quiet.',
  daily_12: "I told Papa you never close early. He said 'we'll see'. That's progress.",
};
// Year one, Stage 2: the daily notes in order, one a local day while the
// year runs (after "day1", from the next day; GAP_S still applies).
const DAILY = ['daily_1', 'daily_2', 'daily_3', 'daily_4', 'daily_5', 'daily_6', 'daily_7', 'daily_8', 'daily_9',
  'daily_10', 'daily_11', 'daily_12'];
// The story moments in the order they are tried (rules in _moment_due()).
const MOMENTS = ['mid_dhaba', 'mid_kadai', 'mid_menu', 'mid_board', 'mid_photo', 'mid_hall', 'invite'];
const MENU_DISHES = 8;
const PHOTO_DISHES = 12;
const HOME_ID = 'nh44';
const HALL_LEVEL = 50;
// The player's own answers, shown under her message in the chat (owner,
// 9 Nov: the hero promises too). English msgids like MESSAGES.
const REPLIES = {
  day1: "I'm not giving up either.",
  invite: "We'll be there.",
};
const STAGE_TIPS = { seats: 'tip_seats', cooks: 'tip_cooks', waiters: 'tip_waiters', cashiers: 'tip_cashiers' };
// The payoff after visit n comes this many play seconds after it.
const AFTER_VISIT_S = new Map([[1, 20.0], [2, 600.0], [3, 30.0]]);
const DAY1_MIN = 1.0;
const TIP_HOLD_S = 120.0;
const GAP_S = 180.0;
const MISSED_AWAY_S = 20.0 * 3600.0;
const CHECK_S = 1.0;
const VISITS = 3;
// _hold key: the signboard has been unlocked and unbuilt (the road follows).
const BOARD_HOLD = 'board';

export class Story extends RefCounted {
  static MESSAGES = MESSAGES;
  static DAILY = DAILY;
  static REPLIES = REPLIES;
  static STAGE_TIPS = STAGE_TIPS;
  static AFTER_VISIT_S = AFTER_VISIT_S;
  static DAY1_MIN = DAY1_MIN;
  static TIP_HOLD_S = TIP_HOLD_S;
  static GAP_S = GAP_S;
  static MISSED_AWAY_S = MISSED_AWAY_S;
  static CHECK_S = CHECK_S;
  static VISITS = VISITS;

  game = null;

  // [[id, unix seconds]] in arrival order.
  _inbox = [];
  _read = 0;
  _visits = 0;
  // id -> play seconds left before a scheduled message arrives.
  _due = {};
  // Play seconds since the last message (INF before the first).
  _since = INF;
  // stage (or "road") -> seconds it has been the limit without a break.
  _hold = {};
  _check_t = 0.0;
  // Year one, Stage 2: the local day of the last daily note (-1 = not started).
  _daily_day = -1;

  // ================================================================ module interface (plan 2.2)
  setup(g) {
    this.game = g;
  }

  save_dict() {
    if (this._inbox.is_empty() && this._visits === 0 && dempty(this._due)) {
      return {};
    }
    return {
      inbox: this._inbox.duplicate(true), read: this._read, visits: this._visits, due: ddup(this._due),
      dd: this._daily_day,
    };
  }

  load_dict(d) {
    this.reset();
    const iv = dget(d, 'inbox', []);
    if (Array.isArray(iv)) {
      for (const e of iv) {
        if (Array.isArray(e) && e.size() >= 2 && dhas(MESSAGES, str(e[0]))) {
          this._inbox.append([str(e[0]), float(e[1])]);
        }
      }
    }
    this._read = clampi(int(dget(d, 'read', 0)), 0, this._inbox.size());
    this._visits = clampi(int(dget(d, 'visits', 0)), 0, VISITS);
    const dv = dget(d, 'due', {});
    if (is_dict(dv)) {
      for (const k of dkeys(dv)) {
        if (dhas(MESSAGES, str(k)) && !this.has(str(k))) {
          this._due[str(k)] = maxf(0.0, float(dget(dv, k)));
        }
      }
    }
    this._daily_day = int(dget(d, 'dd', -1));
    // A loaded game counts as "a while since the last message".
    this._since = GAP_S;
  }

  reset() {
    this._daily_day = -1;
    this._inbox = [];
    this._read = 0;
    this._visits = 0;
    this._due = {};
    this._since = INF;
    this._hold = {};
    this._check_t = 0.0;
  }

  tick(delta) {
    if (this.game === null || !this.game.is_tutorial_done()) {
      return;
    }
    this._since += delta;
    for (const k of dkeys(this._due)) {
      this._due[k] = float(this._due[k]) - delta;
    }
    this._check_t += delta;
    if (this._check_t < CHECK_S) {
      return;
    }
    const step = this._check_t;
    this._check_t = 0.0;
    this._check(step);
  }

  on_launch() {
    this._check_missed(this.game !== null ? float(this.game.get('_load_away')) : 0.0);
  }

  on_resume(away_s) {
    this._check_missed(away_s);
  }

  on_promoted(_kind) {
    this._hold = {};
  }

  // ================================================================ public (Game delegates here)
  /** Every received message, oldest first: [{id, text, unix, read, reply}]
   *  (reply: the player's answer from REPLIES, "" for none). */
  inbox() {
    const out = [];
    for (let i = 0; i < this._inbox.size(); i++) {
      const e = this._inbox[i];
      out.append({
        id: e[0], text: str(MESSAGES[e[0]]), unix: e[1], read: i < this._read,
        reply: str(dget(REPLIES, e[0], '')),
      });
    }
    return out;
  }

  unread() {
    return this._inbox.size() - this._read;
  }

  has(id) {
    for (const e of this._inbox) {
      if (str(e[0]) === id) {
        return true;
      }
    }
    return false;
  }

  /** The PHONE popup opened: everything so far is read. */
  read_all() {
    if (this._read >= this._inbox.size()) {
      return;
    }
    this._read = this._inbox.size();
    Analytics.event('phone_read', { n: this._read });
    if (this.game !== null) {
      this.game.request_save();
    }
  }

  /** The father's visits so far (0..VISITS). */
  visits() {
    return this._visits;
  }

  /** Visit n (1..VISITS) has played: counts it and schedules its payoff. */
  visit_done(n) {
    if (n <= this._visits || n > VISITS) {
      return;
    }
    this._visits = n;
    const id = fmt('after_v%d', n);
    if (!this.has(id)) {
      this._due[id] = float(dget(AFTER_VISIT_S, n, 30.0));
    }
    if (this.game !== null) {
      this.game.request_save();
    }
    print(fmt('[story] visit %d done', n));
  }

  /** Visit n's moment passed before it could play (the player renovated before
   *  the third table, or moved before the meal): counted, no payoff message. */
  skip_visit(n) {
    if (n <= this._visits || n > VISITS) {
      return;
    }
    this._visits = n;
    if (this.game !== null) {
      this.game.request_save();
    }
    print(fmt('[story] visit %d skipped', n));
  }

  /** Debug / tests: a message now, skipping its rule. */
  debug_send(id) {
    if (!dhas(MESSAGES, id) || this.has(id)) {
      return false;
    }
    this._receive(id);
    return true;
  }

  // ================================================================ rules
  /** Dhaba growth step 5 (7 Nov): the cart and the shack cap tables, waiters and
   *  cashiers; a tip that asks for one more of a capped thing waits (it can
   *  come once the next stage lifts the cap). On the dhaba the tips come as
   *  before (levelling the staff still helps; audit fix). */
  _capped(limit) {
    if (this.game.has_method('stage') && int(this.game.stage()) >= 2) {
      return false;
    }
    switch (limit) {
      case 'seats':
        return bool(this.game.table_maxed());
      case 'waiters':
        return int(this.game.waiter_count()) >= int(this.game.waiter_max());
      case 'cashiers':
        return int(this.game.galla_count()) >= int(this.game.galla_max());
    }
    return false;
  }

  _check(step) {
    if (!this.has('day1')) {   // lint-ok: dict-has (Story.has)
      if (float(this.game.free_play_min()) >= DAY1_MIN) {
        this._receive('day1');
      }
      return;
    }
    // Scheduled payoffs come on time, whatever the gap.
    for (const k of dkeys(this._due)) {
      if (float(this._due[k]) <= 0.0) {
        derase(this._due, k);
        this._receive(str(k));
        return;
      }
    }
    const st = this.game.bottleneck_state();
    const limit = bool(dget(st, 'road_capped', false)) ? 'road' : str(dget(st, 'limit', ''));
    // The road follows the dhaba: the signboard waiting unbuilt counts instead
    // of the road being the limit (hold key BOARD_HOLD; 26 Nov).
    const board_waits = bool(this.game.road_follows()) && bool(this.game.signboard_unlocked())
      && int(this.game.signboard_level()) === 0;
    for (const k of dkeys(this._hold)) {
      if (k !== limit && !(k === BOARD_HOLD && board_waits)) {
        derase(this._hold, k);
      }
    }
    if (limit !== '') {
      this._hold[limit] = float(dget(this._hold, limit, 0.0)) + step;
    }
    if (board_waits) {
      this._hold[BOARD_HOLD] = float(dget(this._hold, BOARD_HOLD, 0.0)) + step;
    }
    if (this._since < GAP_S) {
      return;
    }
    if (this._daily_check()) {
      return;
    }
    const moment = this._moment_due();
    if (moment !== '') {
      this._receive(moment);
      return;
    }
    let tip = '';
    if (limit === 'road') {
      if (this.game.signboard_unlocked() && int(this.game.signboard_level()) === 0) {
        tip = 'tip_road';
      }
    } else if (dhas(STAGE_TIPS, limit) && !this._capped(limit)) {
      tip = str(STAGE_TIPS[limit]);
    }
    if (tip !== '' && !this.has(tip) && float(dget(this._hold, limit, 0.0)) >= TIP_HOLD_S) {
      this._receive(tip);
      return;
    }
    if (board_waits && !this.has('tip_road') && float(dget(this._hold, BOARD_HOLD, 0.0)) >= TIP_HOLD_S) {   // lint-ok: dict-has (Story.has)
      this._receive('tip_road');
      return;
    }
    if (!this.has('tip_family') && int(this.game.renovations()) === 0) {   // lint-ok: dict-has (Story.has)
      const rs = this.game.renovation_state();
      if (bool(dget(rs, 'unlocked', false)) && bool(dget(rs, 'affordable', false))) {
        this._receive('tip_family');
        return;
      }
    }
    if (!this.has('tip_nh48') && int(this.game.renovations()) > 0) {   // lint-ok: dict-has (Story.has)
      const ls = this.game.location_state('nh48');
      if (bool(dget(ls, 'affordable', false))) {
        this._receive('tip_nh48');
        return;
      }
    }
  }

  // The first story moment whose state of the dhaba holds now ('' for none).
  // The roadside ones stop at the renovation and "mid_hall" at the move, so a
  // save far past them never gets a stale note; none names a number.
  _moment_due() {
    const game = this.game;
    const home = str(game.location_id()) === HOME_ID;
    const reno = int(game.renovations());
    const roadside = home && reno === 0;
    let dishes = 0;
    let all_dishes = true;
    let low = 1000000;
    for (const id of game.station_ids()) {
      if (!bool(game.is_built(id))) {
        all_dishes = false;
        low = 0;
        continue;
      }
      const n = int(game.dishes_unlocked(id));
      dishes += n;
      if (n < game.dish_ids(id).length) {
        all_dishes = false;
      }
      low = Math.min(low, int(game.station_level(id)));
    }
    for (const m of MOMENTS) {
      if (this.has(m)) {   // lint-ok: dict-has (Story.has)
        continue;
      }
      let due = false;
      switch (m) {
        case 'mid_dhaba':
          due = roadside && int(game.stage()) >= 2 && this._visits >= 1;
          break;
        case 'mid_kadai':
          due = roadside && bool(game.is_built('kadai'));
          break;
        case 'mid_menu':
          due = roadside && dishes >= MENU_DISHES;
          break;
        case 'mid_board':
          due = home && int(game.signboard_level()) >= 1;
          break;
        case 'mid_photo':
          due = roadside && dishes >= PHOTO_DISHES;
          break;
        case 'mid_hall':
          due = home && reno > 0 && this._visits >= 2 && low >= HALL_LEVEL;
          break;
        case 'invite':
          due = !home && all_dishes && this._visits >= VISITS && this.has('after_v3');   // lint-ok: dict-has (Story.has)
          break;
      }
      if (due) {
        return m;
      }
    }
    return '';
  }

  /** Year one, Stage 2: the next daily note on a later local day than the last
   *  one (or than "day1"); true when one came. */
  _daily_check() {
    if (this.game === null || !this.game.has_method('year_on') || !bool(this.game.call('year_on'))) {
      return false;
    }
    const today = this._today();
    if (this._daily_day < 0) {
      this._daily_day = today;   // the day "day1" (or the year) began: the first note comes tomorrow
      this.game.request_save();
      return false;
    }
    if (today <= this._daily_day) {
      return false;
    }
    for (const id of DAILY) {
      if (!this.has(id)) {
        this._daily_day = today;
        this._receive(id);
        return true;
      }
    }
    return false;
  }

  _today() {
    const now = this.game.has_method('now_unix') ? int(this.game.call('now_unix')) : int(Time.get_unix_time_from_system());
    return int(Math.floor(float(now + int(dget(Time.get_time_zone_from_system(), 'bias', 0)) * 60) / 86400.0));
  }

  _check_missed(away_s) {
    if (this.game === null || away_s < MISSED_AWAY_S || this.has('missed_you') || !this.has('day1')) {   // lint-ok: dict-has (Story.has)
      return;
    }
    this._receive('missed_you');
  }

  _receive(id) {
    this._inbox.append([id, Time.get_unix_time_from_system()]);
    this._since = 0.0;
    this._hold = {};
    Analytics.event('phone_message', { id: id, min_since_tutorial: this.game.free_play_min() });
    print(fmt('[story] message %s (%d unread)', id, this.unread()));
    this.game.request_save();
    if (this.game.has_signal('phone_message')) {
      this.game.emit_signal('phone_message', id);
    }
  }
}

export default Story;
