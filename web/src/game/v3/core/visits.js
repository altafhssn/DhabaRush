// Port of scripts/v3/core/visits.gd @ df58165 + friend visits steps 1-3 (uncommitted, 29 Nov 2026) (Godot 4.7.2). Keep in step.
//
// Module "visits": friend visits, step 1 (docs/visits/design.md and
// docs/visits/build-plan-step1.md, 29 Nov 2026).
//
// HOST: "Show my dhaba" makes a link holding a random dhaba code. The module
// uploads a small summary of the dhaba (numbers and built-in ids, nothing
// about the player) and, at each launch and resume, asks the server for the
// code's visit total. Every new visit is one FRIEND GUEST: the Sim takes
// them one at a time (take_guest()), they sit and eat like anyone, and when
// they pay (guest_paid()) the host gets visits.host_minutes of the reward
// rate, visits.host_per_day times a local day. Later guests that day pay
// their bill only. A guest who has not paid when the game closes is still
// in `guests` and comes again.
//
// VISITOR: a link opened on this phone lands in open_link(code); the module
// fetches that dhaba's summary for the card (card()) and namaste() counts
// the visit and pays visits.visitor_minutes of the VISITOR's own reward
// rate, once per dhaba per local day, visits.visitor_per_day dhabas a day.
//
// The server is reached through a transport object (request(server, method,
// path, body, callback)); callback(status, data) with status 0 = no answer.
// scripts/v3/core/visits_http.gd is the real one (on the web:
// visits_http.js, fetch()); tests set their own with set_transport(). Every
// failure is silent: nothing is paid, nothing is lost, and the next launch
// or resume tries again. Nothing here ever waits.
//
// Off (enabled() false, no button, no calls) when config [visits]
// server_url is empty. A debug run may pass --visits-server=URL.
// No class_name: Game loads this by path. Saved under save["sys"]["visits"].
//
// web: the config is the packed copy of config/monetization.cfg
// (web/assets/data/config/monetization.cfg, read through MonetizationConfig
// as in Godot); the debug flags come from ?debug=1&args=--visits-server=URL,
// --visit=CODE,--friend-guests=N. A link that opened the page (?d=<code> or
// #d=<code>) is handed over by web/src/main.js through
// Game.visit_set_pending_link (VisitsPlatform.page_link()). Analytics is
// reached by node path as in the .gd, so this file imports no autoload and
// the jsc tests can load it alone.
import {
  RefCounted, Node, OS, Time, Crypto, RandomNumberGenerator, ResourceLoader, Script, load, print, fmt, dget, dhas,
  dkeys, dempty, ddup, is_dict, is_num, is_bool, str, int, float, bool, maxi, mini, clampi, maxf, clampf, floorf,
  roundf, snappedf, pow, log,
} from '../../../gd/index.js';
import { MonetizationConfig } from '../monetization/monetization_config.js';

const SUMMARY_VERSION = 1;
const HTTP_PATH = 'res://scripts/v3/core/visits_http.gd';
const Config = MonetizationConfig;
const APP_LINK = 'dhabarush://d/';
const CODE_CHARS = 'abcdefghijklmnopqrstuvwxyz234567';
const CODE_LEN = 16;
// Visits kept for the server while it cannot be reached.
const UNSENT_MAX = 8;
// Defaults of economy "visits" (used when the economy has no block).
const DEF = {
  host_minutes: 2.0, host_min: 100.0, host_per_day: 5,
  visitor_minutes: 1.0, visitor_min: 50.0, visitor_per_day: 3,
  guest_gap_s: 60.0, guests_max: 20, push_s: 3600.0, unlock_stage: 1,
  help_taps: 5, help_minutes: 0.2, help_min: 10.0, neighbours_max: 20,
};

// Card states (card()["state"]).
const CARD_NONE = '';
const CARD_LOADING = 'loading';
const CARD_READY = 'ready';
const CARD_DONE = 'done';            // Namaste paid just now
const CARD_ALREADY = 'already';      // visited this dhaba today
const CARD_LIMIT = 'limit';          // visitor_per_day reached
const CARD_OWN = 'own';
const CARD_OFFLINE = 'offline';
const CARD_CLOSED = 'closed';
const CARD_UPDATE = 'update';        // the summary is from a newer game

export class Visits extends RefCounted {
  static SUMMARY_VERSION = SUMMARY_VERSION;
  static HTTP_PATH = HTTP_PATH;
  static get Config() { return Config; }
  static APP_LINK = APP_LINK;
  static CODE_CHARS = CODE_CHARS;
  static CODE_LEN = CODE_LEN;
  static DEF = DEF;
  static CARD_NONE = CARD_NONE;
  static CARD_LOADING = CARD_LOADING;
  static CARD_READY = CARD_READY;
  static CARD_DONE = CARD_DONE;
  static CARD_ALREADY = CARD_ALREADY;
  static CARD_LIMIT = CARD_LIMIT;
  static CARD_OWN = CARD_OWN;
  static CARD_OFFLINE = CARD_OFFLINE;
  static CARD_CLOSED = CARD_CLOSED;
  static CARD_UPDATE = CARD_UPDATE;

  game = null;

  // ---- saved
  code = '';            // this dhaba's public code ("" = never shared)
  secret = '';          // proves the code is ours to the server
  visitor = '';         // this phone's code as a visitor
  seen_total = 0;       // server total already turned into guests
  guests = 0;           // friend guests still to arrive and pay
  day = '';             // local date the two counts below belong to
  tips_today = 0;       // host tips paid on `day`
  visited = [];         // dhaba codes this phone visited on `day`
  last_push = 0;        // unix time of the last summary upload
  said_day = '';        // local date Rani last announced a guest
  // Step 3 (helping taps and neighbours)
  unsent = [];          // visits not yet told to the server: [{code, taps}]
  neighbours = [];      // dhabas visited, newest first: [{code, summary}]
  seen_taps = 0;        // the server's helping-tap total already heard of
  new_taps = 0;         // helping taps friends made since Rani last said so

  // ---- not saved
  _transport = null;
  _server = '';
  _link_base = '';
  _walking = 0;         // guests in the scene now
  _gap_left = 0.0;
  _busy_sync = false;
  _pending_link = '';   // a link that arrived before the UI was ready
  _card = { state: CARD_NONE };
  _card_seq = 0;
  _rng = new RandomNumberGenerator();
  _pin = -1;            // debug_now()
  _dbg_guests = 0;      // --friend-guests=N
  // Step 3: the visit in progress (Game.visiting()).
  _help_code = '';      // the dhaba being visited
  _help_left = 0;       // helping taps left in this visit
  _help_taps = 0;       // helping taps made in this visit
  _help_why = '';       // why there are none: "" | "already" | "limit"
  _posting = false;

  // ================================================================ module interface
  setup(g) {
    this.game = g;
    this._rng.randomize();
    const cfg = Config.section('visits');
    this._server = str(dget(cfg, 'server_url', '')).strip_edges().trim_suffix('/');
    this._link_base = str(dget(cfg, 'link_base', '')).strip_edges();
    if (OS.is_debug_build()) {
      for (const a of OS.get_cmdline_user_args()) {
        if (a.begins_with('--visits-server=')) {
          this._server = a.get_slice('=', 1).strip_edges().trim_suffix('/');
        } else if (a.begins_with('--visit=')) {
          this._pending_link = Visits._code_of(a.get_slice('=', 1));
        } else if (a.begins_with('--friend-guests=')) {
          // Debug: N friend guests owed, as if N friends had visited.
          this._dbg_guests = maxi(0, int(a.get_slice('=', 1)));
        }
      }
    }
  }

  save_dict() {
    if (this.code === '' && this.visitor === '' && this.guests === 0 && this.visited.is_empty()
      && this.unsent.is_empty() && this.neighbours.is_empty()) {
      return {};
    }
    return {
      code: this.code, secret: this.secret, visitor: this.visitor, seen_total: this.seen_total,
      guests: this.guests, day: this.day, tips_today: this.tips_today, visited: this.visited.duplicate(),
      last_push: this.last_push, said_day: this.said_day, unsent: this.unsent.duplicate(true),
      neighbours: this.neighbours.duplicate(true), seen_taps: this.seen_taps, new_taps: this.new_taps,
    };
  }

  load_dict(d) {
    this.code = str(dget(d, 'code', ''));
    this.secret = str(dget(d, 'secret', ''));
    if (!Visits._is_code(this.code) || this.secret.length !== 32) {
      this.code = '';
      this.secret = '';
    }
    this.visitor = str(dget(d, 'visitor', ''));
    if (!Visits._is_code(this.visitor)) {
      this.visitor = '';
    }
    this.seen_total = maxi(0, int(dget(d, 'seen_total', 0)));
    this.guests = clampi(int(dget(d, 'guests', 0)), 0, int(this._cfg('guests_max')));
    this.day = str(dget(d, 'day', ''));
    this.tips_today = maxi(0, int(dget(d, 'tips_today', 0)));
    this.visited = [];
    const vv = dget(d, 'visited', []);
    if (Array.isArray(vv)) {
      for (const c of vv) {
        if (Visits._is_code(str(c)) && !this.visited.has(str(c))) {
          this.visited.append(str(c));
        }
      }
    }
    this.last_push = maxi(0, int(dget(d, 'last_push', 0)));
    this.said_day = str(dget(d, 'said_day', ''));
    this.unsent = [];
    const uv = dget(d, 'unsent', []);
    if (Array.isArray(uv)) {
      for (const u of uv) {
        if (is_dict(u) && Visits._is_code(str(dget(u, 'code', ''))) && this.unsent.size() < UNSENT_MAX) {
          this.unsent.append({
            code: str(u['code']),
            taps: clampi(Visits._int(dget(u, 'taps', 0)), 0, int(this._cfg('help_taps'))),
          });
        }
      }
    }
    this.neighbours = [];
    const nv = dget(d, 'neighbours', []);
    if (Array.isArray(nv)) {
      for (const n of nv) {
        if (!is_dict(n) || !Visits._is_code(str(dget(n, 'code', '')))) {
          continue;
        }
        if (this.neighbours.size() >= int(this._cfg('neighbours_max'))) {
          break;
        }
        const ns = dget(n, 'summary', null);
        const cs = is_dict(ns) && this.game !== null ? this.clean_summary(ns) : {};
        if (!dempty(cs)) {
          this.neighbours.append({ code: str(n['code']), summary: cs });
        }
      }
    }
    this.seen_taps = maxi(0, Visits._int(dget(d, 'seen_taps', 0)));
    this.new_taps = maxi(0, Visits._int(dget(d, 'new_taps', 0)));
    this._walking = 0;
  }

  /** A fresh game (wipe): a new dhaba, so a new code the next time it is shared.
   *  The visitor code and today's visits stay: a wipe must not reset the
   *  visitor's daily limit. */
  reset() {
    this.code = '';
    this.secret = '';
    this.seen_total = 0;
    this.guests = 0;
    this.tips_today = 0;
    this.last_push = 0;
    this.said_day = '';
    this.seen_taps = 0;
    this.new_taps = 0;
    this._walking = 0;
    this._gap_left = 0.0;
    if (this._dbg_guests > 0) {
      this.guests = maxi(this.guests, mini(this._dbg_guests, int(this._cfg('guests_max'))));
    }
  }

  tick(delta) {
    if (this._gap_left > 0.0) {
      this._gap_left -= delta;
    }
  }

  on_launch() {
    if (this._dbg_guests > 0) {
      this.guests = maxi(this.guests, mini(this._dbg_guests, int(this._cfg('guests_max'))));
    }
    this.sync();
  }

  on_resume(_away_s) {
    this.sync();
  }

  // ================================================================ public: state
  /** The feature exists in this build (a server is configured). */
  enabled() {
    return this._server !== '';
  }

  /** The share button shows: enabled, the tutorial done, the stage reached. */
  can_share() {
    return this.enabled() && this.game !== null && this.game.is_tutorial_done()
      && int(this.game.stage()) >= int(this._cfg('unlock_stage'));
  }

  has_code() {
    return this.code !== '';
  }

  state() {
    this._roll_day();
    return {
      enabled: this.enabled(), can_share: this.can_share(), shared: this.has_code(), guests: this.guests,
      tips_today: this.tips_today, tips_max: int(this._cfg('host_per_day')),
      visited_today: this.visited.size(), visits_max: int(this._cfg('visitor_per_day')),
    };
  }

  // ================================================================ public: host
  /** The link to share. Makes the code on first use and uploads the summary.
   *  "" when the feature is off or not unlocked. */
  share_link() {
    if (!this.can_share() || this.game.visiting()) {
      return '';
    }
    if (this.code === '') {
      this.code = this._new_code();
      this.secret = this._new_secret();
      this.seen_total = 0;
      this.game.request_save();
      this._event('visit_share', { first: true });
    } else {
      this._event('visit_share', { first: false });
    }
    this._push_summary(true);
    return this.link_for(this.code);
  }

  link_for(c) {
    return (this._link_base !== '' ? this._link_base : APP_LINK) + c;
  }

  /** Upload the summary when due and read the visit total. Called at launch and
   *  resume; safe to call any time (one round at a time). */
  sync() {
    if (!this.enabled() || this.game === null || this.game.visiting()) {
      return;
    }
    this._post_unsent();
    if (this.code === '' || this._busy_sync) {
      return;
    }
    this._busy_sync = true;
    this._push_summary(false);
    this._request('POST', '/v1/visits', { code: this.code, secret: this.secret }, this.cb('_on_total'));
  }

  _on_total(status, data) {
    this._busy_sync = false;
    if (this.game.visiting()) {
      return;   // an answer that landed during a visit: asked again on the way home
    }
    if (status === 404) {
      // The server no longer knows this dhaba (90 days unopened, or a new
      // server): upload again; the count starts over.
      this.seen_total = 0;
      this.last_push = 0;
      this._push_summary(true);
      return;
    }
    if (status !== 200 || !is_num(dget(data, 'total', null))) {
      return;
    }
    const total = maxi(0, int(data['total']));
    // Step 3: how many helping taps those friends made (an older server sends none).
    const taps_total = maxi(0, Visits._int(dget(data, 'taps', 0)));
    if (taps_total > this.seen_taps && total >= this.seen_total) {
      this.new_taps += taps_total - this.seen_taps;
    }
    this.seen_taps = taps_total;
    if (total < this.seen_total) {
      this.seen_total = total;
      this.new_taps = 0;
      this.game.request_save();
      return;
    }
    const fresh = total - this.seen_total;
    if (fresh <= 0) {
      return;
    }
    this.seen_total = total;
    const room = maxi(0, int(this._cfg('guests_max')) - this.guests);
    this.guests += mini(fresh, room);
    this.game.request_save();
    print(fmt('[visits] %d new visit(s), %d guest(s) waiting', fresh, this.guests));
  }

  /** The Sim asks: may a friend guest walk in now? True at most once per
   *  visits.guest_gap_s, while a guest is still owed. The guest stays owed
   *  until guest_paid(). */
  take_guest() {
    if (this.game === null || !this.game.is_tutorial_done() || this.game.visiting()) {
      return false;   // no friend guests in a friend's dhaba
    }
    if (this.guests - this._walking <= 0 || this._gap_left > 0.0) {
      return false;
    }
    this._walking += 1;
    this._gap_left = float(this._cfg('guest_gap_s'));
    return true;
  }

  /** Rani's line is due: a guest is about to arrive and she has not said it
   *  on this local day. Marks it said. */
  take_announce() {
    if (this.guests <= 0 || this.game.visiting()) {
      return false;
    }
    const today = Visits._date_key(this._now());
    if (this.said_day === today) {
      return false;
    }
    this.said_day = today;
    this.game.request_save();
    return true;
  }

  /** Which of Rani's lines take_announce() is for: "friend_helped" when the
   *  friends who came made helping taps, else "friend_guest". Reading it
   *  clears the taps count. */
  take_announce_id() {
    const id = this.new_taps > 0 ? 'friend_helped' : 'friend_guest';
    this.new_taps = 0;
    return id;
  }

  /** A friend guest paid at the cash counter. Returns the tip paid (0 once the
   *  day's host_per_day tips are used: that guest paid the bill only). */
  guest_paid() {
    if (this.guests <= 0 || this.game.visiting()) {
      return 0.0;
    }
    this.guests -= 1;
    this._walking = maxi(0, this._walking - 1);
    this._roll_day();
    let tip = 0.0;
    if (this.tips_today < int(this._cfg('host_per_day'))) {
      this.tips_today += 1;
      tip = this._reward(float(this._cfg('host_minutes')), float(this._cfg('host_min')));
      this.game.add_reward(tip, 'friend_tip');
    }
    this._event('friend_guest', { tip: tip, n_today: this.tips_today });
    this.game.request_save();
    return tip;
  }

  /** A friend guest left without paying (no seat): still owed, comes again. */
  guest_lost() {
    this._walking = maxi(0, this._walking - 1);
  }

  /** A new scene: no guest is walking any more. */
  scene_reset() {
    this._walking = 0;
  }

  /** What the next tip would be (0 when the day's tips are used). */
  next_tip() {
    this._roll_day();
    if (this.tips_today >= int(this._cfg('host_per_day'))) {
      return 0.0;
    }
    return this._reward(float(this._cfg('host_minutes')), float(this._cfg('host_min')));
  }

  // ================================================================ public: visitor
  /** A link (or bare code) was opened on this phone. The UI shows the card
   *  while card()["state"] != "". */
  open_link(link) {
    const c = Visits._code_of(link);
    this._card_seq += 1;
    if (c === '' || !this.enabled()) {
      this._card = { state: CARD_NONE };
      return;
    }
    if (c === this.code) {
      this._card = { state: CARD_OWN, code: c };
      return;
    }
    this._card = { state: CARD_LOADING, code: c };
    const seq = this._card_seq;
    this._request('GET', '/v1/dhaba/' + c, {}, (status, data) => {
      this._on_summary(seq, c, status, data);
    });
  }

  _on_summary(seq, c, status, data) {
    if (seq !== this._card_seq) {
      return;
    }
    if (status === 404) {
      this._card = { state: CARD_CLOSED, code: c };
      return;
    }
    const sv = dget(data, 'summary', null);
    if (status !== 200 || !is_dict(sv)) {
      this._card = { state: CARD_OFFLINE, code: c };
      return;
    }
    const s = this.clean_summary(sv);
    if (dempty(s)) {
      this._card = { state: CARD_UPDATE, code: c };
      return;
    }
    this._roll_day();
    let st = CARD_READY;
    if (this.visited.has(c)) {
      st = CARD_ALREADY;
    } else if (this.visited.size() >= int(this._cfg('visitor_per_day'))) {
      st = CARD_LIMIT;
    }
    this._card = {
      state: st, code: c, summary: s,
      tip: this._reward(float(this._cfg('visitor_minutes')), float(this._cfg('visitor_min'))),
    };
  }

  /** The card to show: {"state", "code", "summary", "tip"}; state "" = none. */
  card() {
    return this._card;
  }

  close_card() {
    if (this.game !== null && this.game.visiting()) {
      return;   // the visit screen reads this card; visit_end() closes it
    }
    this._card_seq += 1;
    this._card = { state: CARD_NONE };
  }

  /** The visit is over: the card goes. */
  end_card() {
    this._card_seq += 1;
    this._card = { state: CARD_NONE };
  }

  // ================================================================ step 3: helping taps
  /** Game.visit_begin(): the player is about to walk into dhaba `c` (the open
   *  card's). When the card says "ready" the visit counts: it is marked for
   *  today, queued for the server (unsent) and the visitor gets
   *  visits.help_taps helping taps. A dhaba already visited today, or one over
   *  today's limit, can be looked at only. Either way it joins the neighbours. */
  visit_started(c, summary) {
    this._help_code = c;
    this._help_taps = 0;
    this._help_left = 0;
    this._help_why = '';
    this._roll_day();
    const st = str(dget(this._card, 'code', '')) === c ? str(dget(this._card, 'state', '')) : '';
    if (st === CARD_READY && !this.visited.has(c) && this.visited.size() < int(this._cfg('visitor_per_day'))) {
      if (this.visitor === '') {
        this.visitor = this._new_code();
      }
      this.visited.append(c);
      this.unsent.append({ code: c, taps: 0 });
      while (this.unsent.size() > UNSENT_MAX) {
        this.unsent.pop_front();   // days without the server: the oldest visit is given up
      }
      this._help_left = int(this._cfg('help_taps'));
      this._card['state'] = CARD_DONE;
      this._card['tip'] = 0.0;
    } else if (this.visited.has(c)) {
      this._help_why = CARD_ALREADY;
    } else {
      this._help_why = CARD_LIMIT;
    }
    this._remember(c, summary);
    this._event('visit_made', { counts: this._help_left > 0, n_today: this.visited.size() });
  }

  /** {left, max, taps, why, tip}: the helping taps of the visit in progress.
   *  tip = what one tap pays now. */
  help_state() {
    return {
      left: this._help_left, max: int(this._cfg('help_taps')), taps: this._help_taps, why: this._help_why,
      tip: this._reward(float(this._cfg('help_minutes')), float(this._cfg('help_min'))),
    };
  }

  /** One helping tap was made (the Sim did the help). Pays the visitor's tip
   *  into their own dhaba (Game.visit_add_tip banks it and this module's state
   *  to disk at once). Returns the tip (0 = no taps left, or not visiting). */
  help_tap() {
    if (this.game === null || !this.game.visiting() || this._help_left <= 0) {
      return 0.0;
    }
    this._help_left -= 1;
    this._help_taps += 1;
    // This visit's entry is the newest one for the dhaba (an older one, still
    // queued from a day the server was down, keeps its own taps).
    for (let i = this.unsent.size() - 1; i >= 0; i--) {
      if (str(dget(this.unsent[i], 'code', '')) === this._help_code) {
        this.unsent[i]['taps'] = this._help_taps;
        break;
      }
    }
    const tip = this._reward(float(this._cfg('help_minutes')), float(this._cfg('help_min')));
    this.game.visit_add_tip(tip);
    return tip;
  }

  /** Game.visit_end(): home again. The visit is told to the server now (and
   *  again at every later sync until it gets through). */
  visit_left() {
    this._help_code = '';
    this._help_left = 0;
    this._help_taps = 0;
    this._help_why = '';
    this._post_unsent();
  }

  /** Tells the server about the visits it has not heard of, one at a time. A
   *  visit stays queued until the server answers (200, or 404: that dhaba has
   *  closed); "no answer" and server errors keep it for the next sync. */
  _post_unsent() {
    if (this._posting || this.unsent.is_empty() || !this.enabled() || this.visitor === '' || this.game === null
      || this.game.visiting()) {
      return;
    }
    this._posting = true;
    const u = this.unsent[0];
    const c = str(dget(u, 'code', ''));
    this._request('POST', '/v1/visit', { code: c, visitor: this.visitor, taps: int(dget(u, 'taps', 0)) },
      (status, _data) => {
        this._posting = false;
        if (status !== 200 && status !== 404 && status !== 400) {
          return;
        }
        for (let i = 0; i < this.unsent.size(); i++) {
          if (str(dget(this.unsent[i], 'code', '')) === c) {
            this.unsent.remove_at(i);
            break;
          }
        }
        this.game.request_save();
        this._post_unsent();
      });
  }

  // ================================================================ step 3: neighbours
  /** The dhabas this player has visited, newest first: [{code, summary,
   *  today}] (today = already visited on this local day). */
  neighbour_list() {
    this._roll_day();
    const out = [];
    for (const n of this.neighbours) {
      out.append({
        code: str(n['code']), summary: ddup(n['summary'], true),
        today: this.visited.has(str(n['code'])),
      });
    }
    return out;
  }

  _remember(c, summary) {
    if (!Visits._is_code(c) || c === this.code) {
      return;
    }
    const s = this.clean_summary(summary);
    if (dempty(s)) {
      return;
    }
    // The list shows a line per dhaba: keep what the card needs, not the counters.
    s['st'] = {};
    s['gal'] = [];
    s['wai'] = [];
    for (let i = this.neighbours.size() - 1; i >= 0; i--) {
      if (str(dget(this.neighbours[i], 'code', '')) === c) {
        this.neighbours.remove_at(i);
      }
    }
    this.neighbours.push_front({ code: c, summary: s });
    while (this.neighbours.size() > int(this._cfg('neighbours_max'))) {
      this.neighbours.pop_back();
    }
  }

  /** The Namaste button. Counts the visit on the server, then pays the tip. */
  namaste() {
    if (str(dget(this._card, 'state', '')) !== CARD_READY) {
      return;
    }
    const c = str(dget(this._card, 'code', ''));
    this._roll_day();
    if (this.visited.has(c) || this.visited.size() >= int(this._cfg('visitor_per_day'))) {
      return;
    }
    if (this.visitor === '') {
      this.visitor = this._new_code();
      this.game.request_save();
    }
    const seq = this._card_seq;
    const keep = ddup(this._card);
    this._card['state'] = CARD_LOADING;
    this._request('POST', '/v1/visit', { code: c, visitor: this.visitor }, (status, data) => {
      this._on_visit(seq, c, keep, status, data);
    });
  }

  _on_visit(seq, c, keep, status, data) {
    const showing = seq === this._card_seq;
    if (status === 404) {
      if (showing) {
        this._card = { state: CARD_CLOSED, code: c };
      }
      return;
    }
    if (status !== 200 || !is_bool(dget(data, 'counted', null))) {
      if (showing) {
        keep['state'] = CARD_OFFLINE;
        this._card = keep;
      }
      return;
    }
    this._roll_day();
    if (this.visited.has(c)) {
      return;
    }
    this.visited.append(c);
    let paid = 0.0;
    if (bool(data['counted']) && this.visited.size() <= int(this._cfg('visitor_per_day'))) {
      paid = this._reward(float(this._cfg('visitor_minutes')), float(this._cfg('visitor_min')));
      if (this.game.visiting()) {
        this.game.visit_add_tip(paid);   // paid into the player's own dhaba on the way home
      } else {
        this.game.add_reward(paid, 'visit_tip');
      }
    }
    this._event('visit_made', { tip: paid, n_today: this.visited.size() });
    this.game.request_save();
    if (showing) {
      keep['state'] = paid > 0.0 ? CARD_DONE : CARD_ALREADY;
      keep['tip'] = paid;
      this._card = keep;
    }
  }

  /** A link that arrived before the UI could show it (launch from a link, or
   *  a debug run's --visit=CODE). Returned once. */
  take_pending_link() {
    const c = this._pending_link;
    this._pending_link = '';
    return c;
  }

  set_pending_link(link) {
    this._pending_link = Visits._code_of(link);
  }

  // ================================================================ the summary
  /** This dhaba as a summary: numbers and built-in ids only. */
  build_summary() {
    const game = this.game;
    const st = {};
    let dishes = 0;
    let low = -1;
    for (const id of game.built_station_ids()) {
      const lv = int(game.station_level(id));
      const n = int(game.dishes_unlocked(id));
      st[id] = [lv, int(game.station_employees(id)), int(game.station_proc_level(id)), n];
      dishes += n;
      low = low < 0 ? lv : mini(low, lv);
    }
    const gal = [];
    for (let i = 0; i < int(game.galla_count()); i++) {
      gal.append(int(game.galla_level(i)));
    }
    const wai = [];
    for (let i = 0; i < int(game.waiter_count()); i++) {
      wai.append(int(game.waiter_level(i)));
    }
    return {
      v: SUMMARY_VERSION, stage: int(game.stage()), loc: str(game.location_id()),
      reno: int(game.renovations()), st: st, gal: gal, wai: wai,
      tab: int(game.table_count()), board: int(game.signboard_level()),
      dishes: dishes, low: maxi(0, low),
      rate: snappedf(float(game.reward_rate_per_min()), 0.01),
    };
  }

  /** A summary from the server, checked and clamped; {} when it cannot be
   *  shown by this game (a newer version, or not a summary at all). Nothing
   *  from the server is trusted: unknown counters and locations are dropped. */
  clean_summary(raw) {
    const v = dget(raw, 'v', null);
    if (!is_num(v) || int(v) !== SUMMARY_VERSION) {
      return {};
    }
    const loc = str(dget(raw, 'loc', ''));
    if (!this.game.location_ids().has(loc)) {
      return {};
    }
    const known = this.game.station_ids();
    const st = {};
    const rs = dget(raw, 'st', {});
    if (is_dict(rs)) {
      for (const k of dkeys(rs)) {
        const a = dget(rs, k, null);
        if (!known.has(str(k)) || !Array.isArray(a) || a.size() < 4) {
          continue;
        }
        st[str(k)] = [clampi(Visits._int(a[0]), 0, 100000), clampi(Visits._int(a[1]), 0, 99),
          clampi(Visits._int(a[2]), 0, 100000), clampi(Visits._int(a[3]), 0, 99)];
      }
    }
    return {
      v: SUMMARY_VERSION, stage: clampi(Visits._int(dget(raw, 'stage', 0)), 0, 2), loc: loc,
      reno: clampi(Visits._int(dget(raw, 'reno', 0)), 0, 99), st: st,
      gal: Visits._int_list(dget(raw, 'gal', []), 8), wai: Visits._int_list(dget(raw, 'wai', []), 16),
      tab: clampi(Visits._int(dget(raw, 'tab', 0)), 0, 99), board: clampi(Visits._int(dget(raw, 'board', 0)), 0, 99),
      dishes: clampi(Visits._int(dget(raw, 'dishes', 0)), 0, 999), low: clampi(Visits._int(dget(raw, 'low', 0)), 0, 100000),
      rate: clampf(Visits._num(dget(raw, 'rate', 0.0)), 0.0, 1.0e15),
    };
  }

  _push_summary(force) {
    // Never during a visit: Game holds the friend's dhaba, which must not be
    // uploaded under this player's code.
    if (!this.enabled() || this.code === '' || this.game === null || this.game.visiting()) {
      return;
    }
    const now = this._now();
    if (!force && this.last_push > 0 && now - this.last_push < int(this._cfg('push_s')) && now >= this.last_push) {
      return;
    }
    this._request('POST', '/v1/dhaba', { code: this.code, secret: this.secret, summary: this.build_summary() },
      (status, _data) => {
        if (status === 200) {
          this.last_push = this._now();
          this.game.request_save();
        }
      });
  }

  // ================================================================ helpers
  set_transport(o) {
    this._transport = o;
  }

  /** Debug / tests: the server address (also turns the feature on). */
  debug_set_server(url) {
    this._server = url.strip_edges().trim_suffix('/');
  }

  /** Debug / tests: pin the clock (unix seconds; -1 = the real clock). */
  debug_now(unix) {
    this._pin = unix;
  }

  /** Debug (--friend-guests=N): N guests owed, as if N friends had visited. */
  debug_add_guests(n) {
    this.guests = clampi(this.guests + n, 0, int(this._cfg('guests_max')));
    this._gap_left = 0.0;
  }

  _request(method, path, body, cb) {
    if (this._transport === null && this.game !== null && ResourceLoader.exists(HTTP_PATH)) {
      const scr = load(HTTP_PATH);
      if (scr instanceof Script && scr.can_instantiate()) {
        const n = scr.new();
        if (n instanceof Node) {
          n.name = 'VisitsHttp';
          this.game.add_child(n);
          this._transport = n;
        }
      }
    }
    if (this._transport === null || typeof this._transport.request !== 'function') {
      cb(0, {});
      return;
    }
    this._transport.request(this._server, method, path, body, cb);
  }

  _reward(minutes, floor_v) {
    let rate = this.game !== null ? float(this.game.reward_rate_per_min()) : 0.0;
    if (this.game !== null && this.game.visiting()) {
      rate = float(this.game.visit_home_rate());   // the visitor's own takings, not the host's
    }
    return maxf(floor_v, Visits._nice(rate * minutes));
  }

  _roll_day() {
    const today = Visits._date_key(this._now());
    if (this.day === today) {
      return;
    }
    this.day = today;
    this.tips_today = 0;
    this.visited = [];
  }

  _event(name, params) {
    const a = this.game !== null && this.game.is_inside_tree() ? this.game.get_node_or_null('/root/Analytics') : null;
    if (a != null && a.has_method('event')) {
      a.call('event', name, params);
    }
  }

  _cfg(key) {
    const d = this.game !== null ? dget(this.game.eco, 'visits', null) : null;
    if (is_dict(d) && dhas(d, key)) {
      return d[key];
    }
    return DEF[key];
  }

  _now() {
    if (this._pin >= 0) {
      return this._pin;
    }
    if (this.game !== null && this.game.has_method('now_unix')) {
      return int(this.game.call('now_unix'));
    }
    return int(Time.get_unix_time_from_system());
  }

  // (web: the runtime's Crypto.generate_random_bytes uses
  // crypto.getRandomValues; only where the host has no crypto object, which
  // is the JavaScriptCore test shell, does it fall back to Math.random. A
  // browser never takes that fallback, so real codes and secrets are always
  // from the secure source.)
  _new_code() {
    let s = '';
    const bytes = new Crypto().generate_random_bytes(CODE_LEN);
    for (const b of bytes) {
      s += CODE_CHARS[int(b) % CODE_CHARS.length];
    }
    return s;
  }

  _new_secret() {
    return new Crypto().generate_random_bytes(16).hex_encode();
  }

  /** Two significant digits, as Game._nice (rewards read as round numbers). */
  static _nice(v) {
    if (v <= 0.0) {
      return 0.0;
    }
    const mag = pow(10.0, floorf(log(v) / log(10.0)) - 1.0);
    return roundf(v / mag) * mag;
  }

  static _is_code(s) {
    if (s.length !== CODE_LEN) {
      return false;
    }
    for (let i = 0; i < s.length; i++) {
      if (!CODE_CHARS.contains(s[i])) {   // (.gd: CODE_CHARS.find(s[i]) < 0)
        return false;
      }
    }
    return true;
  }

  /** The dhaba code inside a link ("https://…/d/<code>", "dhabarush://d/<code>"
   *  or a bare code); "" when there is none. */
  static _code_of(link) {
    let s = link.strip_edges();
    const q = s.find('?');
    if (q >= 0) {
      s = s.substr(0, q);
    }
    s = s.trim_suffix('/');
    const c = s.get_slice('/', s.get_slice_count('/') - 1);
    return Visits._is_code(c) ? c : '';
  }

  static _int(v) {
    return is_num(v) ? int(v) : 0;
  }

  static _num(v) {
    return is_num(v) ? float(v) : 0.0;
  }

  static _int_list(v, cap) {
    const out = [];
    if (Array.isArray(v)) {
      for (const x of v) {
        if (out.size() >= cap) {
          break;
        }
        out.append(clampi(Visits._int(x), 0, 100000));
      }
    }
    return out;
  }

  static _date_key(unix) {
    const bias = int(dget(Time.get_time_zone_from_system(), 'bias', 0)) * 60;
    const d = Time.get_date_dict_from_unix_time(unix + bias);
    return fmt('%04d-%02d-%02d', int(d['year']), int(d['month']), int(d['day']));
  }
}

export default Visits;
