// Port of scripts/v3/tutorial/munshi_notes.gd @ 4d42830 + friend visits steps 1-3 (29 Nov 2026) + year one Stage 1 (17 Dec 2026) (Godot 4.7.2). Keep in step.
import {
  Node, Control, GObject, Vector2, Vector3, print, fmt, str, bool, float, dget, dhas, dvalues, is_dict,
  is_instance_valid, maxf, int, dempty,
} from '../../../gd/index.js';
import { Game, Refs, Fx, Analytics } from '../../autoload.js';
import { ScriptLines } from './script_lines.js';
import { HintChip } from './hint_chip.js';
import { HandPointer } from './hand_pointer.js';
import { ReactChip } from './react_chip.js';
import { FatherVisits } from '../story/father_visits.js';
import { CameraRig } from '../world/camera_rig.js';
import { Layout3 } from '../world/layout3.js';
import { UiKit } from '../ui/ui_kit.js';

// Munshi-ji's one-off free-play lines (menu expansion, docs/v3-menu-expansion.md
// §9; station menus, docs/v3-station-menus.md §7.3). Created by main3.gd
// after the Director. Every CHECK_EVERY s and on Game.cash_changed, once
// the game has been calm for CALM_NEEDED s (tutorial done, `enabled`,
// Director not active, no dialogue, no panel / popup, no reward burst
// playing):
//  - round 2 (0.3.3): first of all, once, Game.economy_note_pending() (an
//    old save was converted to the new prices): say "eco4_reset" ("New
//    prices! Your levels, staff and dishes are all kept.") with no camera
//    fly and mark Game.ECO_NOTE_SAID as it plays. Core and feel C4.4: the
//    line is a launch pop-up (kind "eco_note"): economy_note_pending() asks
//    UiRoot.can_interrupt("eco_note") and takes the budget with
//    note_interrupt("eco_note") (W1-INT), so it shows only when no other
//    launch pop-up did. A due line outranks WELCOME BACK, which then pays
//    silently with its toast (lead decision 8); only the consent card on a
//    launch with consent unknown comes first (decision 6(c)), and the line
//    then waits for a later launch;
//  - for lassi, kadai in order whose note "afford_<id>" is unseen: when
//    Game.can_build(id) and the cash covers it, mark the note, fly the camera
//    to the station's pad (Layout3.station_focus + NOTE_VIEW_OFFSET), then
//    say "menu_<id>" and log the "note" build prompt;
//  - else, for a station in NEED_WAITER_LINES (lassi: 2 waiters, kadai: 3)
//    whose only block is the waiter count (Game.build_block_reason
//    "waiters:<n>"), cash enough and "need_waiters_<id>" unseen: fly to the
//    waiter stand and say its line ("menu_need_waiters_lassi" /
//    "menu_need_waiters");
//  - else (station menus) the queued DISH line: Game.menu_unlocked marks
//    note "dish_<station>" at once the first time a station unlocks a dish
//    and queues "menu_dish_<station>" with {dish} = the dish's EN name; it
//    plays once the usual calm holds (so after the player closes the sheet)
//    and at least DISH_LINE_DELAY s after the unlock (the NEW ON THE MENU
//    pop first). No camera fly. A second unlock at the same station plays
//    nothing. Once per station per highway (W3-FIX): after a move the note
//    is "dish_<location>_<station>".
// Affordability lines keep priority; one line per tick. Notes are saved in
// Game ("notes").
// UX fix (2026-10-22):
//  - A2.2: the camera flies with CameraRig.fly_to_and_return and comes back
//    1.0 s after the box closes (unless the player moved it).
//  - A1.5 (replaced in round 2 step 2, below): after a need_waiters_* line
//    the coach hand went on the WAITERS rack tag.
//  - A2.5: the drag hint, once: after the tutorial, HINT_CALM_S of calm with
//    no drag or pinch yet, the hand drags from HINT_FROM to HINT_TO and a
//    HintChip says "Drag to look around · pinch to zoom" at HINT_CHIP_AT, for
//    HINT_SHOW_S or until the first drag / pinch / tap; then note "hint_drag".
//    A player drag or pinch after the tutorial marks the note at once.
// Round 2 step 2 (0.3.4, docs/round2/ui-proposal.md §3.7 / §3.3):
//  - The need_waiters_* lines say "Tap STAFF and HIRE one." After the line
//    the coach hand goes on the HUD STAFF button (UiRoot.coach_hand, kind
//    "note_staff": the first 2 times; after that the STAFF "!" / "+" badge
//    and the HIRE card's BEST NOW carry it). When STAFF opens (on WAITERS:
//    switched there if it opened on another tab) the hand moves to HIRE.
//    It clears on a hire, when STAFF closes, or after STAFF_COACH_S. No
//    marker over the tray rack any more.
//  - The task strip's first appearance (Game.hud_element_revealed
//    "hud_tasks": the Director's first claimable task in the tutorial, or
//    Game's first finished task in free play) shows the non-blocking chip
//    "Task done! Tap CLAIM" under the strip for TASK_CHIP_S, or until a
//    claim; once (note "task_chip"). W4-FIX: it waits while a panel, popup,
//    the consent card, the quit question or a dialogue line is open (the
//    note is marked only when it shows, once that closes and the strip is
//    back), and it goes when a panel or popup opens over it.
// Core and feel (W3-TUT, build plan revision 2):
//  - C3.1: the need_waiters_* lines say "Tap the new WAITER and HIRE." The
//    coach hand goes on the ghost waiter's "+ WAITER" tag (kind
//    "note_waiter") when UiRoot shows it (the NEXT chip points at the
//    waiters), else on STAFF as before ("note_staff"); when the tag's 2-tap
//    card opens it moves to the card's HIRE ("note_hire"); STAFF › WAITERS
//    keeps its hand on HIRE (that card sits 104 px lower once the Munshi-ji
//    row shows: the hand reads the button itself).
//  - C3.5: the dish line waits DISH_LINE_DELAY (4.0 s, NEW ON THE MENU's
//    length); {dish} is Game.dish_title, so NH 48 dishes read from its menu
//    (each counter's first NH 48 unlock has its own line: note
//    "dish_<location>_<station>").
//  - C4.3 reactions (ReactChip, scripts/v3/tutorial/react_chip.gd, loaded
//    by path): when the player's own purchase (Game.cash_spent) is for the
//    stage that was the readout's limit or the NEXT chip's PROBLEM (sampled
//    every REACT_SAMPLE_S, so the value from before the purchase):
//    waiters (waiter hire / upgrade), seats (a table), cashiers (cashier hire
//    / upgrade), kitchen (a cook, SPEED at the readout's slowest counter;
//    stage "cooks"), road (the signboard while the road is the limit).
//    Tutorial done only; queued until nothing is open (no panel, popup,
//    quit question, dialogue, reward burst, drag hint, task chip) and
//    dropped after REACT_WAIT_S; at least REACT_GAP_S apart and at most
//    REACT_MAX a session (static: a promotion's scene reload keeps them);
//    the first of a kind once per save (note "react_<kind>"), later ones
//    from the two generic lines in turn. Prints "[munshi] react <kind>
//    (<id>, <k> this session) at <t>" when it shows; a dropped one prints
//    "[munshi] dropped reaction <kind> (...)". A chip still showing hides
//    when a panel or popup opens (it would sit over it: layer 32 > 20 / 25).
//  - Chip lines (ReactChip, not dialogue): "delegation_on" once Munshi-ji's
//    delegation is unlocked and ON (note; W4-FIX: switched OFF, the promise
//    waits until the player switches it ON), "event_start" once per weekend while the
//    baraat runs (note "event_start_<week>"), "reno_tease" about
//    TEASE_AFTER_MIN of free play after the tutorial (note; skipped once the
//    renovation is ready or done). Prints "[munshi] chip <id>".
//  - Promotion lines (dialogue): "reno_ready" once every counter is at
//    L100 (note; the camera flies to the hall site, reno_ready_view(), and
//    back like the lassi note), "move_ready" when the next highway unlocks (note
//    "move_ready_<id>", no fly); after the scene reload, "reno_done" /
//    "move_done" once per promotion count (notes "reno_done_<n>",
//    "move_done_<n>") when Fx.reveal_finished(kind) came (or, after a quit
//    during the reveal, PROMO_DONE_FALLBACK_S into the launch) and the
//    camera is home. These come before every other line except the eco
//    note. W4-FIX: their note is marked only when the line plays; a panel
//    opened during the fly defers the line ("[note] <id> deferred: ...")
//    to the next calm, where the fly runs again.

const CHECK_EVERY = 0.5;
const CALM_NEEDED = 1.0;
// Integration 2026-10-20: the spec's (1.6, 0, 1.6) (the Director's L17
// framing) put the pad under the KAAM bar on a 9:16 screen, hiding its price
// tag. This offset puts the pad top at about screen (300, 560): its tag sits
// between the KAAM bar and Munshi-ji's bust, the pad left of the bust.
const NOTE_VIEW_OFFSET = new Vector3(0.62, 0.0, -0.18);
const FLY_WAIT = 0.6;
const STATIONS = ["lassi", "kadai"];
// The "hire a waiter first" line per station with a waiter requirement.
const NEED_WAITER_LINES = { "lassi": "menu_need_waiters_lassi", "kadai": "menu_need_waiters" };
// Station menus: the dish line waits this long after the unlock (core and
// feel C3.5: NEW ON THE MENU now lasts 4.0 s).
const DISH_LINE_DELAY = 4.0;
// A2.2: the camera comes back this long after the line closes.
const RETURN_HOLD = 1.0;
// W4-UI (W3-LOOK open issue 2): reno_ready speaks with the box open, so its
// camera stop frames the hall site above and left of Munshi-ji's bust, as
// NOTE_VIEW_OFFSET does for the lassi pad. At Layout3.hall_view() and GAME
// zoom his bust (right of centre, from y ~624 of 1280) hid two of the three
// HALL_TABLES and the sign's lower right corner. At HALL_CENTER + this offset
// and GAME x RENO_READY_ZOOM x Layout3.hall_view_mult() the sign, the three
// tables and the hall door keep >= 20 px from the box, the MUNSHI-JI plaque,
// the bust and the HUD at 720 x 1280 (and more on taller phones). The
// renovation reveal and the HOME hall stop keep hall_view() (no box there).
const RENO_READY_OFFSET = new Vector3(-0.6, 0.0, 0.3);
const RENO_READY_ZOOM = 1.35;
// The STAFF coach hand after a need_waiters_* line lasts at most this (s).
const STAFF_COACH_S = 20.0;
// Round 2 step 2: the "Task done! Tap CLAIM" chip.
const TASK_NOTE = "task_chip";
const TASK_TEXT = "Task done! Tap CLAIM";
const TASK_CHIP_S = 6.0;
// Chip centre: this far below the task strip's bottom edge (px).
const TASK_CHIP_DY = 34.0;
// A2.5 drag hint.
const HINT_NOTE = "hint_drag";
const HINT_CALM_S = 10.0;
const HINT_SHOW_S = 4.0;
const HINT_FROM = new Vector2(280.0, 760.0);
const HINT_TO = new Vector2(440.0, 760.0);
const HINT_CHIP_AT = new Vector2(360.0, 840.0);
const HINT_TEXT = "Drag to look around · pinch to zoom";
// Core and feel C4.3: Munshi-ji's reactions (ReactChip).
// (const ReactChipScript = preload(react_chip.gd): the ReactChip import; see
// the static getter below.)
const REACT_GAP_S = 60.0;
const REACT_MAX = 5;
const REACT_WAIT_S = 6.0;
const REACT_SAMPLE_S = 0.5;
// Reaction kind -> its first line (once per save, note "react_<kind>").
const REACT_LINES = { "waiters": "react_waiters", "seats": "react_seats", "cashiers": "react_cashiers",
  "kitchen": "react_kitchen", "road": "react_road" };
// Later reactions, in turn.
const REACT_ANY = ["react_any_1", "react_any_2"];
// Reaction kind -> the readout stage it fixes ("road": the road is the limit).
const REACT_STAGE = { "waiters": "waiters", "seats": "seats", "cashiers": "cashiers", "kitchen": "cooks",
  "road": "road" };
// C5.2: the FAMILY DHABA tease, this many minutes of free play after the
// tutorial.
const TEASE_AFTER_MIN = 1.5;
// C6.1 / C6.3: the promotion's welcome line waits for Fx.reveal_finished;
// with no reveal this launch (the app was closed during it) it plays this
// long into the launch.
const PROMO_DONE_FALLBACK_S = 60.0;
// The chip lines' reading time: at least ReactChip.SHOW_S, else this base
// plus this much per word.
const CHIP_READ_BASE = 0.9;
const CHIP_READ_WORD = 0.25;

export class MunshiNotes extends Node {
  static CHECK_EVERY = CHECK_EVERY;
  static CALM_NEEDED = CALM_NEEDED;
  static get NOTE_VIEW_OFFSET() { return NOTE_VIEW_OFFSET.copy(); }
  static FLY_WAIT = FLY_WAIT;
  static get STATIONS() { return STATIONS; }
  static get NEED_WAITER_LINES() { return NEED_WAITER_LINES; }
  static DISH_LINE_DELAY = DISH_LINE_DELAY;
  static RETURN_HOLD = RETURN_HOLD;
  static get RENO_READY_OFFSET() { return RENO_READY_OFFSET.copy(); }
  static RENO_READY_ZOOM = RENO_READY_ZOOM;
  static STAFF_COACH_S = STAFF_COACH_S;
  static TASK_NOTE = TASK_NOTE;
  static TASK_TEXT = TASK_TEXT;
  static TASK_CHIP_S = TASK_CHIP_S;
  static TASK_CHIP_DY = TASK_CHIP_DY;
  static HINT_NOTE = HINT_NOTE;
  static HINT_CALM_S = HINT_CALM_S;
  static HINT_SHOW_S = HINT_SHOW_S;
  static get HINT_FROM() { return HINT_FROM.copy(); }
  static get HINT_TO() { return HINT_TO.copy(); }
  static get HINT_CHIP_AT() { return HINT_CHIP_AT.copy(); }
  static HINT_TEXT = HINT_TEXT;
  /** Core and feel C4.3: Munshi-ji's reactions (ReactChip; preloaded by path). */
  static get ReactChipScript() { return ReactChip; }
  static REACT_GAP_S = REACT_GAP_S;
  static REACT_MAX = REACT_MAX;
  static REACT_WAIT_S = REACT_WAIT_S;
  static REACT_SAMPLE_S = REACT_SAMPLE_S;
  static get REACT_LINES() { return REACT_LINES; }
  static get REACT_ANY() { return REACT_ANY; }
  static get REACT_STAGE() { return REACT_STAGE; }
  static TEASE_AFTER_MIN = TEASE_AFTER_MIN;
  static PROMO_DONE_FALLBACK_S = PROMO_DONE_FALLBACK_S;
  static CHIP_READ_BASE = CHIP_READ_BASE;
  static CHIP_READ_WORD = CHIP_READ_WORD;

  /** main3 --no-notes / --tap-check / --capture (other than "menu") clear it. */
  static enabled = true;
  /** Story (4 Nov): the live instance, so FatherVisits can wait for a chip. */
  static current = null;
  // C4.3, per session (a promotion's scene reload keeps them): reactions
  // shown, the session clock at the last one, the generic line's turn, and
  // the session clock (game seconds, while MunshiNotes runs).
  static _react_count = 0;
  static _react_last = -1.0e9;
  static _any_i = 0;
  static _session_t = 0.0;

  _t = 0.0;
  // Year one: the month whose hisaab card already opened by itself this session.
  _hisaab_auto = -1;
  _calm = 0.0;
  _busy = false;
  // Queued dish lines: [{"station", "dish"}]; _dish_wait = game seconds left
  // before the head of the queue may play (DISH_LINE_DELAY from its unlock).
  _dish_q = [];
  _dish_wait = 0.0;
  // Seconds left of the STAFF coaching after a need_waiters_* line (<= 0 = off).
  _staff_coach_t = 0.0;
  _staff_on = false;
  // A2.5: calm seconds counted for the drag hint, seconds left while it shows.
  _hint_calm = 0.0;
  _hint_left = 0.0;
  _hint_on = false;
  _hint_chip = null;
  // The "Task done! Tap CLAIM" chip and its seconds left.
  _task_chip = null;
  _task_left = 0.0;
  // W4-FIX: the strip appeared while something was open; the chip shows once
  // the screen is clear and the strip is back.
  _task_pending = false;
  // C4.3: Munshi-ji's chip (ReactChip), the readout as last sampled (the
  // limit, the road cap, the NEXT chip's PROBLEM stage), a queued reaction
  // and its seconds left.
  _react_chip = null;
  _sample_t = 0.0;
  _seen_limit = "";
  // The readout's slowest counter (W3-FIX: a kitchen purchase counts only
  // there, as Readout.station_help says).
  _seen_station = "";
  _seen_capped = false;
  _seen_problem = "";
  _react_pending = "";
  _react_wait = 0.0;
  // C6.1 / C6.3: promotion reveals finished this launch (kind -> true) and
  // the seconds since this node started.
  _reveal_seen = {};
  _alive_t = 0.0;

  _ready() {
    MunshiNotes.current = this;
    Game.cash_changed.connect(this.cb("_on_cash_changed"));
    Game.menu_unlocked.connect(this.cb("_on_menu_unlocked"));
    Game.waiter_hired.connect(this.cb("_on_waiter_hired"));
    Game.task_claimed.connect(this.cb("_on_task_claimed"));
    if (Game.has_signal("hud_element_revealed")) {
      Game.connect("hud_element_revealed", this.cb("_on_hud_revealed"));
    }
    Game.cash_spent.connect(this.cb("_on_cash_spent"));
    Fx.reveal_finished.connect(this.cb("_on_reveal_finished"));
    this.call_deferred("_wire_input");
  }

  /** World input and UiRoot exist once main3 has built the scene. */
  _wire_input() {
    const wi = Refs.world_input;
    if (wi != null && is_instance_valid(wi)) {
      for (const sig of ["drag_started", "pinch_started"]) {
        if (wi.has_signal(sig) && !wi.is_connected(sig, this.cb("_on_player_moved"))) {
          wi.connect(sig, this.cb("_on_player_moved"));
        }
      }
      for (const sig of ["tapped", "tapped_nothing"]) {
        if (wi.has_signal(sig) && !wi.is_connected(sig, this.cb("_on_player_tap"))) {
          wi.connect(sig, this.cb("_on_player_tap"));
        }
      }
    }
    const ui = Refs.ui;
    if (ui != null && is_instance_valid(ui)) {
      if (ui.has_signal("panel_opened") && !ui.is_connected("panel_opened", this.cb("_on_panel_opened"))) {
        ui.connect("panel_opened", this.cb("_on_panel_opened"));
      }
      if (ui.has_signal("panel_closed") && !ui.is_connected("panel_closed", this.cb("_on_panel_closed"))) {
        ui.connect("panel_closed", this.cb("_on_panel_closed"));
      }
      if (ui.has_signal("button_pressed") && !ui.is_connected("button_pressed", this.cb("_on_player_tap"))) {
        ui.connect("button_pressed", this.cb("_on_player_tap"));
      }
    }
  }

  _process(delta) {
    MunshiNotes._session_t += delta;
    this._alive_t += delta;
    if (this._staff_on) {
      this._staff_coach_t -= delta;
      if (this._staff_coach_t <= 0.0) {
        this._end_staff_coach();
      }
    }
    if (this._task_left > 0.0) {
      this._task_left -= delta;
      if (this._task_left <= 0.0) {
        this._end_task_chip();
      }
    } else if (this._task_pending && this._task_chip_due()) {
      this._show_task_chip();
    }
    this._tick_hint(delta);
    this._tick_react(delta);
    if (this._busy) {
      return;
    }
    if (this._dish_wait > 0.0) {
      this._dish_wait -= delta;
    }
    if (this._is_calm()) {
      this._calm += delta;
    } else {
      this._calm = 0.0;
    }
    this._t += delta;
    if (this._t >= CHECK_EVERY) {
      this._t = 0.0;
      this._check();
    }
  }

  _on_cash_changed(_cash) {
    if (!this._busy) {
      this._check();
    }
  }

  /** Station menus §7.3: once per station per highway, marked at once so a
   *  second unlock (even one in the same frame) queues nothing. The first
   *  highway keeps the old note "dish_<station>" (old saves); a later one uses
   *  "dish_<location>_<station>" (W3-FIX: the move keeps the notes, so NH 48's
   *  dishes would otherwise never get their line). */
  _on_menu_unlocked(station_id, dish_id) {
    if (!Game.is_tutorial_done()) {
      return;
    }
    const loc = Game.location_id();
    let note = "dish_" + station_id;
    if (Game.location_ids().gfind(loc) > 0) {
      note = fmt("dish_%s_%s", loc, station_id);
    }
    if (Game.note_seen(note) || !ScriptLines.has_line("menu_dish_" + station_id)) {
      return;
    }
    Game.mark_note(note);
    if (this._dish_q.is_empty()) {
      this._dish_wait = DISH_LINE_DELAY;
    }
    this._dish_q.append({ "station": station_id, "dish": dish_id });
  }

  _is_calm() {
    if (!MunshiNotes.enabled || !Game.is_tutorial_done()) {
      return false;
    }
    // Story (4 Nov): one voice at a time while the father visits.
    if (FatherVisits.busy) {
      return false;
    }
    const d = Refs.director;
    if (d != null && is_instance_valid(d) && d.has_method("is_active") && bool(d.call("is_active"))) {
      return false;
    }
    const dlg = Refs.dialogue;
    if (dlg != null && is_instance_valid(dlg) && dlg.has_method("is_open") && bool(dlg.call("is_open"))) {
      return false;
    }
    const ui = Refs.ui;
    if (ui != null && is_instance_valid(ui)) {
      if (ui.has_method("is_any_open") && bool(ui.call("is_any_open"))) {
        return false;
      }
      // W3-FIX: the quit question ("LEAVE THE DHABA?") is neither a panel nor
      // a popup, so is_any_open() does not see it; nothing plays under it.
      const qp = ui.get("quit_popup");
      if (is_instance_valid(qp) && qp.has_method("is_open") && bool(qp.call("is_open"))) {
        return false;
      }
    }
    if (Fx.reward_playing()) {
      return false;
    }
    return true;
  }

  _check() {
    // (One voice at a time: a line waits for Munshi-ji's chip to go.)
    if (this._busy || this._calm < CALM_NEEDED || !this._is_calm() || this._chip_on()) {
      return;
    }
    if (Game.economy_note_pending()) {
      this._say_eco();
      return;
    }
    // Core and feel C6.1 / C6.3: the promotion lines come first.
    if (this._promo_done_line() || this._promo_ready_line()) {
      return;
    }
    // Year one: the hisaab card and a new month's line.
    if (this._year_lines()) {
      return;
    }
    for (const v of STATIONS) {
      const id = v;
      if (Game.note_seen("afford_" + id)) {
        continue;
      }
      const cost = Game.build_cost(id);
      if (Game.can_build(id) && Game.can_afford(cost)) {
        this._say(id, "afford_" + id, "menu_" + id, Layout3.station_focus(id).add(NOTE_VIEW_OFFSET));
        return;
      }
      if (dhas(NEED_WAITER_LINES, id) && Game.build_block_reason(id).begins_with("waiters:")
          && Game.can_afford(cost) && !Game.note_seen("need_waiters_" + id)) {
        this._say(id, "need_waiters_" + id, str(NEED_WAITER_LINES[id]), Layout3.WAITER_TAP_CENTER.add(NOTE_VIEW_OFFSET));
        return;
      }
    }
    if (!this._dish_q.is_empty() && this._dish_wait <= 0.0) {
      const q = this._dish_q.pop_front();
      this._dish_wait = DISH_LINE_DELAY;
      this._say_dish(str(dget(q, "station", "")), str(dget(q, "dish", "")));
      return;
    }
    this._chip_lines();
  }

  /** `id`: the build the line suggests (analytics build_prompt; "" = none).
   *  `view`: the camera flies there and back (not finite = no fly), at
   *  `size_mult` (W3-FIX-look: the hall view passes Layout3.hall_view_mult()).
   *  `defer` (W4-FIX, the promotion lines): the note is marked only when the
   *  line plays, so a panel opened during the fly defers it to the next calm
   *  (and a quit during the fly to the next launch) instead of losing it. */
  async _say(id, note, line_id, view, size_mult = CameraRig.GAME,
    defer = false) {
    if (!defer) {
      Game.mark_note(note);
    }
    this._busy = true;
    this._end_hint(false);
    const cam = Refs.camera;
    if (view.is_finite() && cam != null && is_instance_valid(cam)) {
      if (cam.has_method("fly_to_and_return")) {
        cam.call("fly_to_and_return", view, size_mult, RETURN_HOLD);
      } else if (cam.has_method("fly_to")) {
        cam.call("fly_to", view, size_mult);
      }
    }
    await this.get_tree().create_timer(view.is_finite() ? FLY_WAIT : 0.05).timeout.wait();
    if (!is_instance_valid(this)) return;
    this._busy = false;
    this._calm = 0.0;
    // FLOW (2026-10-26): the player opened a panel during the fly (the NEXT
    // chip's BUILD, say): the line would only repeat what is on screen, over
    // it. The note stays marked; the chip keeps naming the goal.
    const ui = Refs.ui;
    if (ui != null && is_instance_valid(ui) && ui.has_method("is_any_open") && bool(ui.call("is_any_open"))) {
      if (defer) {
        // W4-FIX: the note is still unseen; a pending camera return keeps
        // its saved view when the retry flies again.
        print(fmt("[note] %s deferred: a panel opened during the fly", line_id));
      } else {
        print(fmt("[note] %s skipped: a panel opened during the fly", line_id));
      }
      return;
    }
    if (defer) {
      Game.mark_note(note);
    }
    const dlg = Refs.dialogue;
    if (dlg != null && is_instance_valid(dlg) && dlg.has_method("play")) {
      dlg.call("play", ScriptLines.lines([line_id]));
    }
    if (id !== "") {
      Game.log_build_prompt(id, "note");
    } else {
      print(fmt("[munshi] line %s at %.1f", line_id, Refs.clock));
    }
    if (dvalues(NEED_WAITER_LINES).has(line_id) && dlg != null && dlg.has_signal("closed")) {
      await dlg.closed.wait();
      if (!is_instance_valid(this)) return;
      this._start_staff_coach();
    }
  }

  // ================================================================ waiter coaching (round 2 step 2; C3.1)
  /** The note said "Tap the new WAITER and HIRE.": the coach hand on the ghost
   *  waiter's "+ WAITER" tag when UiRoot shows it (kind "note_waiter"), else on
   *  the HUD STAFF button as before ("note_staff"); the first 2 times each,
   *  then the tag / the badge carry it. */
  _start_staff_coach() {
    if (!Game.build_block_reason(Game.next_build_id()).begins_with("waiters:") || !Game.can_hire_waiter()) {
      return;
    }
    this._staff_coach_t = STAFF_COACH_S;
    this._staff_on = true;
    const ui = Refs.ui;
    let shown = false;
    let target = "staff_button";
    if (ui != null && is_instance_valid(ui) && ui.has_method("coach_hand")) {
      if (ui.call("anchor", "waiter_tag") != null
          || (ui.has_method("tag_target") && str(ui.call("tag_target")) === "waiters")) {
        target = "waiter_tag";
      }
      shown = bool(ui.call("coach_hand", target,
        { "kind": target === "waiter_tag" ? "note_waiter" : "note_staff" }));
    }
    print(fmt("[note] waiter coach on %s (hand %s)", target, shown));
  }

  _end_staff_coach() {
    if (!this._staff_on) {
      return;
    }
    this._staff_on = false;
    this._staff_coach_t = 0.0;
    const ui = Refs.ui;
    if (ui != null && is_instance_valid(ui) && ui.has_method("clear_coach")) {
      ui.call("clear_coach");
    }
  }

  _on_waiter_hired(_index = 0) {
    this._end_staff_coach();
  }

  _on_panel_opened(panel = "") {
    // W3-FIX: Munshi-ji's chip (layer 32) would stay over the panel (20) or
    // popup (25) for the rest of its time: it goes now (still counted).
    if (this._chip_on()) {
      this._react_chip.hide_chip();
    }
    // W4-FIX: so does the task chip (also a layer-32 HintChip; the strip it
    // points at hides in panel mode).
    if (this._task_left > 0.0) {
      this._end_task_chip();
    }
    const ui = Refs.ui;
    if (this._staff_on && ui != null && is_instance_valid(ui)) {
      if (panel === "quick:waiters") {
        // C3.1: the tag's 2-tap card: the hand on its HIRE.
        if (ui.has_method("coach_hand")) {
          ui.call("coach_hand", "quick_buy_button", { "force": true, "kind": "note_hire" });
        }
      } else if (panel.begins_with("staff:")) {
        if (panel !== "staff:waiters" && ui.has_method("open_staff")) {
          // STAFF opened on the tab that needs it most: the note is about waiters.
          ui.call("open_staff", "waiters", { "highlight": "hire" });
        }
        if (ui.has_method("coach_hand")) {
          ui.call("coach_hand", "staff_hire_waiters", { "force": true, "kind": "note_hire" });
        }
      }
    }
    this._on_player_tap();
  }

  _on_panel_closed(panel = "") {
    if (this._staff_on && (panel.begins_with("staff:") || panel === "quick:waiters")) {
      this._end_staff_coach();
    }
  }

  // ================================================================ task chip (round 2 step 2)
  /** The task strip has just appeared: "Task done! Tap CLAIM" under it, once. */
  _on_hud_revealed(key = "") {
    if (str(key) !== "hud_tasks" || !MunshiNotes.enabled || Game.note_seen(TASK_NOTE)) {
      return;
    }
    this.call_deferred("_show_task_chip");
  }

  _show_task_chip() {
    this._task_pending = false;
    if (!MunshiNotes.enabled || Game.note_seen(TASK_NOTE)) {
      return;
    }
    if (this._task_screen_busy()) {
      // W4-FIX: STAFF (full screen), a popup, the consent card or a line is
      // up: the chip would sit over it and say "Tap CLAIM" for a hidden
      // strip, then be spent. It waits (_task_chip_due).
      this._task_pending = true;
      print("[note] task chip waits: the screen is busy");
      return;
    }
    const hud = Refs.hud;
    if (hud == null || !is_instance_valid(hud) || !hud.has_method("anchor")) {
      return;
    }
    const bar = hud.call("anchor", "task_bar");
    if (!(bar instanceof Control)) {
      return;
    }
    const r = bar.get_global_rect();
    Game.mark_note(TASK_NOTE);
    if (this._task_chip == null) {
      this._task_chip = new HintChip();
      this._task_chip.name = "TaskChip";
      this.add_child(this._task_chip);
    }
    this._task_chip.show_text(TASK_TEXT, new Vector2(r.get_center().x, r.end.y + TASK_CHIP_DY));
    this._task_left = TASK_CHIP_S;
    print(fmt("[note] task chip shown at %.1f", Refs.clock));
    Analytics.event("hint_task_chip", { "tutorial": !Game.is_tutorial_done() });
  }

  _end_task_chip() {
    this._task_left = 0.0;
    if (this._task_chip != null) {
      this._task_chip.hide_chip();
    }
  }

  /** W4-FIX: something the task chip must not sit over is open: a panel, a
   *  popup or the consent card (UiRoot.is_any_open), the quit question, or a
   *  dialogue line. (Not _is_calm(): the strip first shows in the tutorial's
   *  free step.) */
  _task_screen_busy() {
    const ui = Refs.ui;
    if (ui != null && is_instance_valid(ui)) {
      if (ui.has_method("is_any_open") && bool(ui.call("is_any_open"))) {
        return true;
      }
      const qp = ui.get("quit_popup");
      if (is_instance_valid(qp) && qp.has_method("is_open") && bool(qp.call("is_open"))) {
        return true;
      }
    }
    const dlg = Refs.dialogue;
    return dlg != null && is_instance_valid(dlg) && dlg.has_method("is_open") && bool(dlg.call("is_open"));
  }

  /** W4-FIX: a waiting task chip may show now: the screen is clear, no scripted
   *  tutorial beat runs (Director.in_chain: one instruction at a time), the
   *  strip has faded back in (HUD gameplay mode) and a task is still claimable. */
  _task_chip_due() {
    if (!MunshiNotes.enabled || Game.note_seen(TASK_NOTE)) {
      this._task_pending = false;
      return false;
    }
    if (this._task_screen_busy()) {
      return false;
    }
    const d = Refs.director;
    if (d != null && is_instance_valid(d) && d.has_method("in_chain") && bool(d.call("in_chain"))) {
      return false;
    }
    const hud = Refs.hud;
    if (hud == null || !is_instance_valid(hud) || !hud.has_method("anchor")) {
      return false;
    }
    const bar = hud.call("anchor", "task_bar");
    if (!(bar instanceof Control) || !bar.is_visible_in_tree() || bar.modulate.a < 0.99) {
      return false;
    }
    for (const t of Game.tasks) {
      if (is_dict(t) && bool(dget(t, "done", false))) {
        return true;
      }
    }
    return false;
  }

  _on_task_claimed(_slot = -1, _reward = 0.0) {
    if (this._task_left > 0.0) {
      this._end_task_chip();
    }
  }

  // ================================================================ A2.5 drag hint
  _hint_wanted() {
    return MunshiNotes.enabled && Game.is_tutorial_done() && !Game.note_seen(HINT_NOTE);
  }

  _tick_hint(delta) {
    if (this._hint_on) {
      this._hint_left -= delta;
      if (this._hint_left <= 0.0) {
        this._end_hint(true);
      }
      return;
    }
    if (!this._hint_wanted() || this._busy || this._staff_on || this._task_left > 0.0 || this._chip_on()) {
      this._hint_calm = 0.0;
      return;
    }
    if (!this._is_calm() || this._hand_busy()) {
      this._hint_calm = 0.0;
      return;
    }
    this._hint_calm += delta;
    if (this._hint_calm >= HINT_CALM_S) {
      this._start_hint();
    }
  }

  _hand_busy() {
    const ui = Refs.ui;
    if (ui != null && is_instance_valid(ui) && ui.has_method("is_coaching") && bool(ui.call("is_coaching"))) {
      return true;
    }
    const h = this._hand();
    return h != null && (h.is_showing() || h.is_dragging());
  }

  _hand() {
    const d = Refs.director;
    if (d == null || !is_instance_valid(d) || !d.has_method("hand")) {
      return null;
    }
    const h = d.call("hand");
    return h instanceof HandPointer ? h : null;
  }

  _start_hint() {
    const h = this._hand();
    if (h == null) {
      return;
    }
    this._hint_calm = 0.0;
    this._hint_left = HINT_SHOW_S;
    this._hint_on = true;
    h.drag_loop(HINT_FROM, HINT_TO);
    if (this._hint_chip == null) {
      this._hint_chip = new HintChip();
      this._hint_chip.name = "HintChip";
      this.add_child(this._hint_chip);
    }
    this._hint_chip.show_text(HINT_TEXT, HINT_CHIP_AT);
    print(fmt("[note] drag hint shown at %.1f", Refs.clock));
    Analytics.event("hint_drag", {});
  }

  /** Ends the hint if it shows; `mark` = it ran (timer, drag, pinch or tap). */
  _end_hint(mark) {
    if (!this._hint_on) {
      return;
    }
    this._hint_on = false;
    this._hint_left = 0.0;
    const h = this._hand();
    if (h != null && h.is_dragging()) {
      h.hide_hand();
    }
    if (this._hint_chip != null) {
      this._hint_chip.hide_chip();
    }
    if (mark) {
      Game.mark_note(HINT_NOTE);
    }
    print(fmt("[note] drag hint ended at %.1f", Refs.clock));
  }

  /** A player drag / pinch: the hint is learned (marks the note at once). */
  _on_player_moved() {
    if (!Game.is_tutorial_done()) {
      return;
    }
    if (this._hint_on) {
      this._end_hint(true);
    } else if (!Game.note_seen(HINT_NOTE)) {
      Game.mark_note(HINT_NOTE);
    }
  }

  /** A tap anywhere (world, button, panel) ends a showing hint. */
  _on_player_tap(_a = null, _b = null) {
    if (this._hint_on) {
      this._end_hint(true);
    }
  }

  /** Round 2: the one-time "New prices!" line (no camera fly). Marked said as
   *  it plays, so it never repeats; a quit before it plays keeps it pending. */
  _say_eco() {
    Game.mark_note(Game.ECO_NOTE_SAID);
    this._calm = 0.0;
    this._end_hint(false);
    const dlg = Refs.dialogue;
    if (dlg != null && is_instance_valid(dlg) && dlg.has_method("play")) {
      dlg.call("play", ScriptLines.lines(["eco4_reset"]));
    }
    print("[note] eco4_reset (new prices)");
    Analytics.event("note_eco_reset", {});
  }

  /** The dish line: no camera fly; {dish} is replaced before the box plays it
   *  (Game.dish_title: the current highway's menu, so NH 48's dishes). */
  _say_dish(station_id, dish_id) {
    this._calm = 0.0;
    const line = ScriptLines.line("menu_dish_" + station_id);
    line["text"] = str(dget(line, "text", "")).replaceAll("{dish}", UiKit.dish_title(station_id, dish_id));
    const dlg = Refs.dialogue;
    if (dlg != null && is_instance_valid(dlg) && dlg.has_method("play")) {
      dlg.call("play", [line]);
    }
    print(fmt("[note] menu_dish_%s: %s", station_id, dish_id));
    Analytics.event("note_dish", { "station": station_id, "dish": dish_id });
  }

  // ================================================================ C4.3 reactions (core and feel)
  /** The readout as it was just before a purchase: sampled every
   *  REACT_SAMPLE_S in free play (Game.cash_spent fires inside the purchase,
   *  so it is never asked there). bottleneck_state() is cached by the readout
   *  module (the meter asks it as often). */
  _sample_readout() {
    const st = Game.bottleneck_state();
    this._seen_limit = str(dget(st, "limit", ""));
    this._seen_station = str(dget(st, "station", ""));
    this._seen_capped = bool(dget(st, "road_capped", false));
    this._seen_problem = "";
    const hud = Refs.hud;
    if (hud != null && is_instance_valid(hud)) {
      const chip = hud.get("next_chip");
      if (chip instanceof GObject && is_instance_valid(chip) && chip.has_method("problem_stage")) {
        this._seen_problem = str(chip.call("problem_stage"));
      }
    }
  }

  /** Game.cash_spent(amount, what): a purchase for the stage that was the
   *  limit (or the NEXT chip's PROBLEM) queues a reaction. */
  _on_cash_spent(_amount, what) {
    if (!MunshiNotes.enabled || !Game.is_tutorial_done() || this._react_pending !== "") {
      return;
    }
    const kind = MunshiNotes.react_kind(what);
    if (kind === "") {
      return;
    }
    const stage = str(dget(REACT_STAGE, kind, ""));
    let hit = kind === "road" ? this._seen_capped
      : ((stage === this._seen_limit && !this._seen_capped) || stage === this._seen_problem);
    if (hit && kind === "kitchen") {
      // W3-FIX: the kitchen's rate is its slowest counter's; a cook or SPEED
      // elsewhere fixes nothing (its sheet says "Not the bottleneck now").
      hit = what.get_slice(":", 1) === this._seen_station && this._seen_station !== "";
    }
    if (!hit) {
      return;
    }
    if (MunshiNotes._react_count >= REACT_MAX || MunshiNotes._session_t - MunshiNotes._react_last < REACT_GAP_S) {
      return;
    }
    this._react_pending = kind;
    this._react_wait = REACT_WAIT_S;
  }

  /** Game.cash_spent's `what` -> the reaction kind ("" = none). */
  static react_kind(what) {
    if (what === "waiter_hire" || what === "staff_hire:waiters" || what.begins_with("waiter_up:")) {
      return "waiters";
    }
    if (what === "table") {
      return "seats";
    }
    if (what === "galla_hire" || what === "staff_hire:cashiers" || what.begins_with("galla_up:")) {
      return "cashiers";
    }
    if (what.begins_with("hire:") || what.begins_with("speed:") || what === "staff_hire:cooks") {
      return "kitchen";
    }
    if (what === "signboard") {
      return "road";
    }
    return "";
  }

  _tick_react(delta) {
    if (MunshiNotes.enabled && Game.is_tutorial_done()) {
      this._sample_t += delta;
      if (this._sample_t >= REACT_SAMPLE_S) {
        this._sample_t = 0.0;
        this._sample_readout();
      }
    }
    if (this._react_pending === "") {
      return;
    }
    this._react_wait -= delta;
    if (this._react_wait <= 0.0) {
      print(fmt("[munshi] dropped reaction %s (the screen was busy for %.0f s)", this._react_pending, REACT_WAIT_S));
      this._react_pending = "";
      return;
    }
    if (!this._chip_free()) {
      return;
    }
    const kind = this._react_pending;
    this._react_pending = "";
    let id = str(dget(REACT_LINES, kind, ""));
    if (id === "" || Game.note_seen("react_" + kind)) {
      id = str(REACT_ANY[MunshiNotes._any_i % REACT_ANY.size()]);
      MunshiNotes._any_i += 1;
    } else {
      Game.mark_note("react_" + kind);
    }
    MunshiNotes._react_count += 1;
    MunshiNotes._react_last = MunshiNotes._session_t;
    this._show_chip(id, MunshiNotes.ReactChipScript.SHOW_S);
    print(fmt("[munshi] react %s (%s, %d this session) at %.1f", kind, id, MunshiNotes._react_count, Refs.clock));
    Analytics.event("munshi_react", { "id": id });
  }

  /** A Munshi-ji chip may show now: calm (tutorial done, nothing open, no
   *  dialogue, no reward burst), no drag hint, no task chip, no chip up. */
  _chip_free() {
    if (this._busy || this._hint_on || this._task_left > 0.0 || this._chip_on()) {
      return false;
    }
    return this._is_calm();
  }

  /** Story (4 Nov): FatherVisits' arrival lines, as a chip (never over the car). */
  say_chip(id, secs) {
    this._show_chip(id, secs);
    print(fmt("[munshi] chip %s at %.1f", id, Refs.clock));
  }

  /** Story (4 Nov): a chip or a line of Rani's is on its way or up. */
  voice_busy() {
    return this._busy || this._chip_on() || this._react_pending !== "";
  }

  _chip_on() {
    return this._react_chip != null && this._react_chip.is_showing();
  }

  _show_chip(id, secs) {
    if (this._react_chip == null) {
      this._react_chip = new (MunshiNotes.ReactChipScript)();
      this._react_chip.name = "ReactChip";
      this.add_child(this._react_chip);
    }
    this._react_chip.call("show_line", id, secs);
  }

  /** Reading time of a chip line: at least the reaction's, more for long ones. */
  static chip_secs(id) {
    const words = ScriptLines.plain(id).gsplit(" ", false).size();
    return maxf(MunshiNotes.ReactChipScript.SHOW_S, CHIP_READ_BASE + CHIP_READ_WORD * float(words));
  }

  // ================================================================ chip lines (core and feel)
  /** One per check, only when no chip shows: delegation_on (C6.5), event_start
   *  (C6.4, once per weekend), the story's phone_first / tea_stall (4 Nov),
   *  reno_tease (C5.2). True when one showed. */
  _chip_lines() {
    if (!this._chip_free()) {
      return false;
    }
    // W4-FIX: unlocked AND switched on (Game.delegate_on): a player who
    // switched it OFF in STAFF › WAITERS first does not hear the promise; it
    // comes at the first calm after he switches it ON.
    if (Game.delegate_on("munshi_claims") && !Game.note_seen("delegation_on")) {
      return this._chip_note("delegation_on", "delegation_on");
    }
    if (Game.event_active()) {
      const wk = this._event_week();
      if (wk !== "" && !Game.note_seen("event_start_" + wk)) {
        this._forget_notes("event_start_");
        // Year one: a month's festival has its own line ("fest_<id>").
        let lid = "event_start";
        const eid = str(dget(Game.event_state(), "id", ""));
        if (Game.year_on() && ScriptLines.has_line("fest_" + eid)) {
          lid = "fest_" + eid;
        }
        return this._chip_note("event_start_" + wk, lid);
      }
    }
    // Year one, Stage 2: a staff moment or the festival bonus waits.
    if (Game.staff_on()) {
      const so = Game.system("staff");
      const sm = Game.staff_moment();
      // Stage 3: the month's scripted job offer has its own chip, once a month.
      if (bool(dget(sm, "story", false))) {
        // Stage 4: a story partner offer has its own line.
        const partner = str(dget(sm, "kind", "")) === "partner";
        const sk = fmt(partner ? "story_partner_%d" : "story_stay_%d", Game.year_month());
        if (!Game.note_seen(sk)) {
          return this._chip_note(sk, partner ? "moment_partner" : "moment_story");
        }
      } else if (!dempty(sm) && so != null) {
        const mk = fmt("staffm_%d", int(so.get("moment_day")));
        if (!Game.note_seen(mk)) {
          this._forget_notes("staffm_");
          return this._chip_note(mk, str(dget(sm, "kind", "")) === "payday" ? "moment_payday" : "moment_waiting");
        }
      }
      if (!dempty(Game.staff_bonus_state())) {
        const bk = fmt("bonus_due_%d", Game.year_month());
        if (!Game.note_seen(bk)) {
          return this._chip_note(bk, "bonus_due");
        }
      }
    }
    // Year one, Stage 3: recipe stars open (September).
    if (Game.year_stars_on() && !Game.note_seen("stars_on")) {
      return this._chip_note("stars_on", "stars_on");
    }
    // Year one, Stage 4: the hotel can open (November); Izzat opens (December).
    // (Stage 5: NH 48's hotel has its own note and line)
    const hk = Game.branch_on() ? "hotel_ready_48" : "hotel_ready";
    if (Game.hotel_available() && !Game.hotel_open() && !Game.note_seen(hk)) {
      return this._chip_note(hk, hk);
    }
    // Year one, Stage 5: the old dhaba, now Pinky's, sent its first money.
    if (Game.branch_on() && !Game.note_seen("branch_on") && float(dget(Game.branch_state(), "paid", 0.0)) > 0.0) {
      return this._chip_note("branch_on", "branch_on");
    }
    if (bool(dget(Game.izzat_state(), "on", false)) && !Game.note_seen("izzat_on")) {
      return this._chip_note("izzat_on", "izzat_on");
    }
    // Story (4 Nov): Rani points at Simran's first message once PHONE shows,
    // and answers it once the player has read it (the phone closed: calm).
    if (!Game.note_seen("phone_first") && Game.phone_unread() > 0 && Game.hud_revealed("phone")) {
      return this._chip_note("phone_first", "phone_first");
    }
    if (!Game.note_seen("tea_stall") && Game.hud_revealed("phone") && Game.phone_unread() === 0) {
      Game.mark_note("phone_first");   // read before the pointer showed: skip it
      return this._chip_note("tea_stall", "tea_stall");
    }
    // Story ending (26 Nov): Rani's answer once Simran's dinner invitation was read.
    if (!Game.note_seen("invite_read") && Game.phone_has("invite") && Game.phone_unread() === 0) {
      return this._chip_note("invite_read", "invite_read");
    }
    // Friend visits: once a local day, when a friend guest is owed.
    if (Game.friend_guests_waiting() > 0 && Game.take_friend_announce()) {
      // Step 3: "friend_helped" when the friends made helping taps.
      const fid = Game.take_friend_announce_id();
      this._calm = 0.0;
      this._show_chip(fid, MunshiNotes.chip_secs(fid));
      print(fmt("[munshi] chip %s at %.1f", fid, Refs.clock));
      Analytics.event("munshi_react", { "id": fid });
      return true;
    }
    if (!Game.note_seen("reno_tease")) {
      if (Game.renovations() > 0 || bool(dget(Game.renovation_state(), "unlocked", false))) {
        Game.mark_note("reno_tease");   // the real thing is here: no tease
      } else if (Game.free_play_min() >= TEASE_AFTER_MIN && Game.stage() >= Game.STAGE_DHABA) {
        // Step 4: the Family Dhaba tease waits until the place is a dhaba.
        return this._chip_note("reno_tease", "reno_tease");
      }
    }
    return false;
  }

  // ================================================================ year one (Stage 1, 17 Dec)
  /** Once the month's goals are met, Rani's hisaab card opens by itself (once
   *  per month in a session; the month chip's "!" keeps it after a close). A
   *  month that opens has its line ("year_<id>", note "year_<id>", dialogue).
   *  The festival's chip is the event_start chip ("fest_<id>"). True when one
   *  showed. */
  _year_lines() {
    const st = Game.year_state();
    if (!bool(dget(st, "on", false))) {
      return false;
    }
    const m = int(dget(st, "month", 0));
    // Stage 5: March's Holi scene (FatherVisits) comes before the hisaab, and
    // the year review once its books are closed.
    if (Game.year_scene_due()) {
      return false;
    }
    if (Game.year_review_due()) {
      const rui = Refs.ui;
      if (rui == null || !is_instance_valid(rui) || !rui.has_method("open_review") || !bool(rui.call("open_review"))) {
        return false;
      }
      this._calm = 0.0;
      print(fmt("[munshi] year review at %.1f", Refs.clock));
      return true;
    }
    if (bool(dget(st, "done", false))) {
      if (this._hisaab_auto === m) {
        return false;
      }
      const ui = Refs.ui;
      if (ui == null || !is_instance_valid(ui) || !ui.has_method("open_year")) {
        return false;
      }
      if (!bool(ui.call("open_year", "hisaab"))) {
        return false;
      }
      this._hisaab_auto = m;
      this._calm = 0.0;
      print(fmt("[munshi] hisaab card for month %d at %.1f", m, Refs.clock));
      return true;
    }
    const id = str(dget(st, "id", ""));
    if (id === "" || Game.note_seen("year_" + id) || !ScriptLines.has_line("year_" + id)) {
      return false;
    }
    Game.mark_note("year_" + id);
    this._calm = 0.0;
    // Stage 3: a month's opening may run on (year_<id>_2, _3: Rani's rakhi).
    const ids = ["year_" + id];
    for (let k = 2; k < 6; k++) {
      if (!ScriptLines.has_line(fmt("year_%s_%d", id, k))) {
        break;
      }
      ids.push(fmt("year_%s_%d", id, k));
    }
    const dlg = Refs.dialogue;
    if (dlg != null && is_instance_valid(dlg) && dlg.has_method("play")) {
      dlg.call("play", ScriptLines.lines(ids));
    }
    print(fmt("[munshi] line year_%s at %.1f", id, Refs.clock));
    return true;
  }

  _chip_note(note, id) {
    Game.mark_note(note);
    this._calm = 0.0;
    this._show_chip(id, MunshiNotes.chip_secs(id));
    print(fmt("[munshi] chip %s at %.1f", id, Refs.clock));
    Analytics.event("munshi_react", { "id": id });
    return true;
  }

  /** The baraat's weekend key: the event module's saved week ("" until its
   *  _check_window() sets it, up to 1 s after Game.event_active() turns true
   *  in a session; the chip then waits for it, so it shows once per weekend).
   *  W3-FIX: no unix-week fallback (its key changed under the chip, which then
   *  showed twice); with no module, Game.event_active() is false anyway. */
  _event_week() {
    const m = Game.system("event");
    if (m != null && "week" in m) {
      return str(m.get("week"));
    }
    return "";
  }

  /** Drops older notes of a once-per-weekend line, so the save keeps one. */
  _forget_notes(prefix) {
    const keep = [];
    for (const n of Game.notes) {
      if (!str(n).begins_with(prefix)) {
        keep.append(n);
      }
    }
    if (keep.size() !== Game.notes.size()) {
      Game.notes.assign(keep);
    }
  }

  // ================================================================ promotion lines (C6.1 / C6.3)
  _on_reveal_finished(kind) {
    this._reveal_seen[kind] = true;
  }

  /** "reno_done" / "move_done" after the promotion's reveal, once per
   *  promotion count. True when one played, or is due but waits for the reveal
   *  (so no other line plays over the reveal first). */
  _promo_done_line() {
    const loc_i = Game.location_ids().gfind(Game.location_id());
    let kind = "";
    let note = "";
    // Dhaba growth step 3: a new stage's line ("shack_done" / "dhaba_done").
    const sid = str(UiKit.gcall("stage_id", [], "dhaba"));
    if ((sid === "shack" && !Game.note_seen("shack_done")) || (sid === "dhaba" && loc_i <= 0
        && Game.renovations() === 0 && Game.note_seen("shack_done") && !Game.note_seen("dhaba_done"))) {
      kind = sid;
      note = sid + "_done";
    } else if (loc_i > 0) {
      kind = "move";
      note = fmt("move_done_%d", loc_i);
    } else if (Game.renovations() > 0) {
      kind = "renovation";
      note = fmt("reno_done_%d", Game.renovations());
    }
    if (note === "" || Game.note_seen(note)) {
      return false;
    }
    if (!dhas(this._reveal_seen, kind) && this._alive_t < PROMO_DONE_FALLBACK_S) {
      return true;
    }
    const cam = Refs.camera;
    if (cam != null && is_instance_valid(cam) && cam.has_method("has_pending_return")
        && bool(cam.call("has_pending_return"))) {
      return true;
    }
    const line_id = kind === "shack" || kind === "dhaba" ? note : (kind === "move" ? "move_done" : "reno_done");
    this._say("", note, line_id, Vector3.INF, CameraRig.GAME, true);
    return true;
  }

  /** reno_ready's camera stop (W4-UI; see RENO_READY_OFFSET). Tests read both. */
  static reno_ready_view() {
    return Layout3.HALL_CENTER.add(RENO_READY_OFFSET);
  }

  /** reno_ready's camera size: wider on a phone taller than 16:9
   *  (Layout3.hall_view_mult, W3-FIX-look), so the frame keeps its width. */
  static reno_ready_size() {
    return CameraRig.GAME * RENO_READY_ZOOM * Layout3.hall_view_mult();
  }

  /** "reno_ready" (every counter at L100, before the first renovation; the
   *  camera flies to the hall site and back) and "move_ready" (the next
   *  highway unlocked). Once each (notes). */
  _promo_ready_line() {
    if (Game.renovations() === 0) {
      if (!Game.note_seen("reno_ready") && bool(dget(Game.renovation_state(), "unlocked", false))) {
        this._say("", "reno_ready", "reno_ready", MunshiNotes.reno_ready_view(), MunshiNotes.reno_ready_size(), true);
        return true;
      }
      return false;
    }
    for (const v of Game.location_ids()) {
      const id = str(v);
      if (Game.note_seen("move_ready_" + id)) {
        continue;
      }
      if (bool(dget(Game.location_state(id), "unlocked", false))) {
        this._say("", "move_ready_" + id, "move_ready", Vector3.INF, CameraRig.GAME, true);
        return true;
      }
    }
    return false;
  }
}

export default MunshiNotes;
