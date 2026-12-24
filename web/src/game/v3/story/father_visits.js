// Port of scripts/v3/story/father_visits.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node, Node3D, CanvasLayer, PanelContainer, Control, Curve3D, Tween, Vector2, Vector3,
  HORIZONTAL_ALIGNMENT_CENTER, print, fmt, str, bool, is_instance_valid, maxf, minf, clampf, atan2, sin, cos, TAU, Color,
} from '../../../gd/index.js';
import { Game, Refs, Fx, Sfx, Analytics } from '../../autoload.js';
import { MunshiNotes } from '../tutorial/munshi_notes.js';
import { ScriptLines } from '../tutorial/script_lines.js';
import { CameraRig } from '../world/camera_rig.js';
import { CharacterRig } from '../world/character_rig.js';
import { Layout3 } from '../world/layout3.js';
import { Traveller } from '../world/traveller.js';
import { Models } from '../../world/models.js';
import { UiKit } from '../ui/ui_kit.js';

// Story (owner's design, 4 Nov 2026; Claude doc "Dhaba Rush Story Design"):
// Simran's father judges the dhaba at three big moments. Created by main3.gd
// after MunshiNotes. One visit per big spend:
//  1. the window: the third table set is bought (at home, before the Family
//     Dhaba). His white Ambassador pulls up at the gate, waits, he says
//     "Plastic chairs." through the window and drives on;
//  2. the meal: after the Family Dhaba's welcome line (note reno_done_<n>).
//     He gets out, walks in, sits at a free table (the AC hall's first) and
//     eats, says "Hmm.", and walks out without paying;
//  3. the daughter: after NH 48's welcome line (note move_done_1). He and
//     Simran get out and walk to the chai counter; he says "Rajasthan. Hmm.
//     The chai is better here." and she "So proud of you.".
// Each visit: once the screen has been calm CALM_NEEDED s (the same rule as
// Rani's lines: tutorial done, no Director beat, dialogue, panel, popup,
// reward burst or camera return), the camera frames the gate, Rani says the
// arrival line (visit<n>_arrive) as a chip (ARRIVE_CHIP_S; the dialogue box
// and her bust would hide the car), the car drives in on the near lane and
// pulls in to the kerb west of the gate (CAR_STOP), the visit plays, the
// car drives on east, then Rani reads it (visit<n>_read) and the camera goes
// home. Game.story_visit_done(n) counts it (Simran's payoff message follows,
// module "story"). A visit whose moment has passed (the player renovated
// before the third table, or moved before the meal) is skipped silently
// (Game.story_skip_visit). The father never uses the dialogue box: his line
// is a speech bubble in the world. The simulation keeps running.
// While a visit plays, busy is true (MunshiNotes stays quiet).
// Visit 1 also waits for Simran's first message to have settled: Rani's
// answer to it (note tea_stall) or VISIT1_MIN of free play.
// Debug: --visit=N plays visit N at the next calm, whatever its moment.
// Prints "[story] visit <n> start" / "[story] visit <n> done".

const CAR_ID = "car_ambassador";
const FATHER_ID = "story_father";
const SIMRAN_ID = "story_simran";
// Where the Ambassador stops: west of the gate and its door line
// (Layout3.DOOR_WAIT reaches x 1.1), facing +X, on the road against the near
// kerb (the road starts at Layout3.HIGHWAY_Z.x; the car is 1.23 m wide), not
// on the footpath (owner, 9 Nov). Traffic.story_hold keeps the lanes in
// front of it clear while it is there.
const CAR_STOP = new Vector3(-1.9, 0.0, 11.3);
const ENTER_X = -26.0;
const LEAVE_X = 32.0;
const DRIVE_IN_S = 5.5;
const DRIVE_OUT_S = 4.5;
// He steps out on the car's dhaba side (-Z), and walks along the sidewalk.
const EXIT_SPOT = new Vector3(-1.5, 0.0, 10.15);
const GATE_WALK = new Vector3(3.8, 0.0, 9.35);
// The gate framing (the box covers the bottom of the screen).
const GATE_VIEW = new Vector3(-1.6, 0.0, 10.3);
// Visit 3: where they stop, looking at the chai counter.
const CHAI_LOOK = new Vector3(3.0, 0.0, 4.05);
const CHECK_S = 0.5;
const CALM_NEEDED = 3.0;
const VISIT1_MIN = 3.0;
const EAT_S = 5.0;
const BUBBLE_S = 3.2;
const BUBBLE_UP = 0.45;
const VIEW_WAIT = 0.9;
const ARRIVE_CHIP_S = 4.5;
// Attention (owner, 9 Nov: "his car is not visible"): the road in front of
// the car is cleared first (Traffic.story_hold, up to CLEAR_WAIT_MAX s for
// the vehicles already there to drive off), visit 1 frames it closer
// (CameraRig.FOCUS), it honks (the car horn) as it pulls up and the marigold marker
// stands over it while it waits.
const CLEAR_WAIT_MAX = 8.0;
const MARKER_TIP = 2.1;
const SIMRAN_LAG = 0.9;
// Year one, Stage 5 (23 Dec 2026): visit 4, the Holi scene that ends the
// year. Due while Game.year_scene_due() (March's goals are met) and no
// earlier visit waits. As visit 3 up to the chai counter; colour goes up
// round them as they walk (FestivalDeco.burst), he looks round, Rani speaks
// (visit4_talk), he answers and calls the player over (the hero is never
// shown: colour covers the screen, _Splash), Simran cheers and he fixes the
// roka. Game.year_scene_done() instead of story_visit_done: Rani's hisaab for
// March follows, then the year review.
const HOLI_PUFFS = 5;
const HOLI_BUBBLE_GAP = 0.5;

export class FatherVisits extends Node {
  static CAR_ID = CAR_ID;
  static FATHER_ID = FATHER_ID;
  static SIMRAN_ID = SIMRAN_ID;
  static get CAR_STOP() { return CAR_STOP.copy(); }
  static ENTER_X = ENTER_X;
  static LEAVE_X = LEAVE_X;
  static DRIVE_IN_S = DRIVE_IN_S;
  static DRIVE_OUT_S = DRIVE_OUT_S;
  static get EXIT_SPOT() { return EXIT_SPOT.copy(); }
  static get GATE_WALK() { return GATE_WALK.copy(); }
  static get GATE_VIEW() { return GATE_VIEW.copy(); }
  static get CHAI_LOOK() { return CHAI_LOOK.copy(); }
  static CHECK_S = CHECK_S;
  static CALM_NEEDED = CALM_NEEDED;
  static VISIT1_MIN = VISIT1_MIN;
  static EAT_S = EAT_S;
  static BUBBLE_S = BUBBLE_S;
  static BUBBLE_UP = BUBBLE_UP;
  static VIEW_WAIT = VIEW_WAIT;
  static ARRIVE_CHIP_S = ARRIVE_CHIP_S;
  static CLEAR_WAIT_MAX = CLEAR_WAIT_MAX;
  static MARKER_TIP = MARKER_TIP;
  static SIMRAN_LAG = SIMRAN_LAG;

  /** A visit is playing (MunshiNotes and the visits' own check read it). */
  static busy = false;
  /** Debug (--visit=N): play visit N at the next calm. */
  static debug_visit = 0;

  _calm = 0.0;
  _t = 0.0;
  _spawned = [];
  _layer = null;

  _ready() {
    FatherVisits.busy = false;
    this._layer = new CanvasLayer();
    this._layer.name = "StoryBubbles";
    // Above the HUD (10) and its pills (11), under panels and popups.
    this._layer.layer = 12;
    this.add_child(this._layer);
  }

  _exit_tree() {
    FatherVisits.busy = false;
    this._hold_road(false);
  }

  _traffic() {
    const sim = Refs.sim;
    if (sim == null || !is_instance_valid(sim)) {
      return null;
    }
    const t = sim.get("traffic");
    return t != null && is_instance_valid(t) ? t : null;
  }

  _hold_road(on) {
    const t = this._traffic();
    if (t != null && t.has_method("set_story_hold")) {
      t.call("set_story_hold", on);
    }
  }

  _road_clear() {
    const t = this._traffic();
    return t == null || !t.has_method("story_view_clear") || bool(t.call("story_view_clear"));
  }

  async _honk_later(delay) {
    await this._wait(maxf(0.0, delay));
    if (!is_instance_valid(this)) return;
    if (FatherVisits.busy) {
      Sfx.play("horn");
    }
  }

  _process(delta) {
    if (FatherVisits.busy) {
      return;
    }
    this._calm = this._is_calm() ? this._calm + delta : 0.0;
    this._t += delta;
    if (this._t < CHECK_S) {
      return;
    }
    this._t = 0.0;
    if (this._calm < CALM_NEEDED) {
      return;
    }
    const n = this._due();
    if (n > 0) {
      this._play(n);
    }
  }

  // ================================================================ when
  /** The visit due now (0 = none). Skips visits whose moment has passed. */
  _due() {
    if (FatherVisits.debug_visit > 0) {
      const d = FatherVisits.debug_visit;
      FatherVisits.debug_visit = 0;
      return d;
    }
    if (!Game.is_tutorial_done() || Game.phone_inbox().is_empty()) {
      return 0;
    }
    let v = Game.story_visits();
    const home = Game.location_id() === str(Game.location_ids()[0]);
    const reno = Game.renovations();
    if (v === 0 && (reno > 0 || !home)) {
      Game.story_skip_visit(1);
      v = 1;
    }
    if (v === 1 && !home) {
      Game.story_skip_visit(2);
      v = 2;
    }
    switch (v) {
      case 0: {
        const settled = Game.note_seen("tea_stall") || Game.free_play_min() >= VISIT1_MIN;
        return Game.table_count() >= 3 && settled ? 1 : 0;
      }
      case 1:
        return reno > 0 && Game.note_seen(fmt("reno_done_%d", reno)) ? 2 : 0;
      case 2:
        return !home && Game.note_seen("move_done_1") ? 3 : 0;
      default:
        return Game.year_scene_due() ? 4 : 0;
    }
    return 0;
  }

  /** Calm: Rani's rule (MunshiNotes._is_calm) plus no camera return pending. */
  _is_calm() {
    if (!Game.is_tutorial_done()) {
      return false;
    }
    for (const n of [Refs.director, Refs.dialogue]) {
      if (n != null && is_instance_valid(n)) {
        const o = n;
        if ((o.has_method("is_active") && bool(o.call("is_active")))
            || (o.has_method("is_open") && bool(o.call("is_open")))) {
          return false;
        }
      }
    }
    const ui = Refs.ui;
    if (ui != null && is_instance_valid(ui)) {
      if (ui.has_method("is_any_open") && bool(ui.call("is_any_open"))) {
        return false;
      }
      const qp = ui.get("quit_popup");
      if (is_instance_valid(qp) && qp.has_method("is_open") && bool(qp.call("is_open"))) {
        return false;
      }
    }
    if (Fx.reward_playing()) {
      return false;
    }
    const mn = MunshiNotes.current;
    if (mn != null && is_instance_valid(mn) && mn.voice_busy()) {
      return false;
    }
    const cam = Refs.camera;
    if (cam != null && is_instance_valid(cam) && cam.has_method("has_pending_return")
        && bool(cam.call("has_pending_return"))) {
      return false;
    }
    return true;
  }

  // ================================================================ the visit
  async _play(n) {
    FatherVisits.busy = true;
    print(fmt("[story] visit %d start at %.1f", n, Refs.clock));
    Analytics.event("father_visit", { "n": n, "min_since_tutorial": Game.free_play_min() });
    this._hold_road(true);
    this._cam("fly_to", [GATE_VIEW, n === 1 ? CameraRig.FOCUS : CameraRig.GAME]);
    await this._wait(VIEW_WAIT);
    if (!is_instance_valid(this)) return;
    let waited = 0.0;
    while (waited < CLEAR_WAIT_MAX && !this._road_clear()) {
      await this._wait(0.2);
      if (!is_instance_valid(this)) return;
      waited += 0.2;
    }
    print(fmt("[story] visit %d road %s after %.1f s", n, this._road_clear() ? "clear" : "NOT clear", waited));
    const mn = MunshiNotes.current;
    if (mn != null && is_instance_valid(mn)) {
      mn.say_chip(fmt("visit%d_arrive", n), ARRIVE_CHIP_S);
    }
    const car = this._spawn_model(CAR_ID, new Vector3(ENTER_X, 0.0, Layout3.LANE_EAST_Z));
    this._honk_later(DRIVE_IN_S - 1.6);
    await this._drive(car, this._in_curve(), DRIVE_IN_S, Tween.EASE_OUT);
    if (!is_instance_valid(this)) return;
    Fx.marker_show(CAR_STOP, MARKER_TIP);
    switch (n) {
      case 1:
        await this._wait(1.0);
        if (!is_instance_valid(this)) return;
        this._bubble(car, 1.75, "Plastic chairs.");
        await this._wait(BUBBLE_S + 0.4);
        if (!is_instance_valid(this)) return;
        break;
      case 2:
        await this._visit_meal();
        if (!is_instance_valid(this)) return;
        break;
      case 4:
        await this._visit_holi();
        if (!is_instance_valid(this)) return;
        break;
      default:
        await this._visit_daughter();
        if (!is_instance_valid(this)) return;
        break;
    }
    Fx.marker_hide();
    await this._drive(car, this._out_curve(), DRIVE_OUT_S, Tween.EASE_IN);
    if (!is_instance_valid(this)) return;
    this._despawn(car);
    this._hold_road(false);
    if (n === 4) {
      Game.year_scene_done();
    } else {
      Game.story_visit_done(n);
    }
    await this._wait_dialogue(20.0);
    if (!is_instance_valid(this)) return;
    this._line(fmt("visit%d_read", n));
    await this._wait_dialogue(30.0);
    if (!is_instance_valid(this)) return;
    this._cam("fly_home", []);
    print(fmt("[story] visit %d done at %.1f", n, Refs.clock));
    FatherVisits.busy = false;
  }

  /** Visit 2: he walks in, eats at a free table (the AC hall's first when there
   *  is one), says "Hmm." and walks out without paying. */
  async _visit_meal() {
    const f = this._spawn_actor(FATHER_ID, EXIT_SPOT);
    const rig = f.get_node("Rig");
    this._cam("follow", [f]);
    const seat = this._free_seat();
    const path = [GATE_WALK, Layout3.DOOR_IN, Layout3.HALL_S, Layout3.HALL_N];
    let spot = Layout3.HALL_CENTER;
    if (seat >= 0) {
      const app = Layout3.seat_approach(seat);
      path.append(new Vector3(app.x, 0.0, Layout3.AISLE_Z));
      path.append(app);
      spot = Layout3.seat_pos(seat);
    }
    path.append(spot);
    await this._walk(f, rig, path);
    if (!is_instance_valid(this)) return;
    let plate = null;
    if (seat >= 0) {
      rig.face(Layout3.seat_facing(seat));
      rig.play("eat");
      if (CharacterRig.model_exists("pass_plate")) {
        plate = this._spawn_model("pass_plate", Layout3.seat_item_spot(seat));
      }
    } else {
      rig.play("look");
    }
    await this._wait(EAT_S);
    if (!is_instance_valid(this)) return;
    rig.play("idle");
    if (plate != null) {
      this._despawn(plate);
    }
    await this._wait(0.4);
    if (!is_instance_valid(this)) return;
    this._bubble(f, rig.height + BUBBLE_UP, "Hmm.");
    await this._wait(BUBBLE_S);
    if (!is_instance_valid(this)) return;
    path.reverse();
    path.remove_at(0);
    path.append(EXIT_SPOT);
    this._cam("fly_to", [GATE_VIEW, CameraRig.GAME]);
    await this._walk(f, rig, path);
    if (!is_instance_valid(this)) return;
    this._despawn(f);
  }

  /** Visit 3: he and Simran walk in to the chai counter; his line, hers, out. */
  async _visit_daughter() {
    const f = this._spawn_actor(FATHER_ID, EXIT_SPOT);
    const s = this._spawn_actor(SIMRAN_ID, EXIT_SPOT.add(new Vector3(-0.7, 0.0, 0.1)));
    const frig = f.get_node("Rig");
    const srig = s.get_node("Rig");
    const path = [GATE_WALK, Layout3.DOOR_IN, Layout3.HALL_S, Layout3.HALL_N, CHAI_LOOK];
    this._cam("follow", [f]);
    const her_path = path.duplicate();
    her_path[her_path.size() - 1] = CHAI_LOOK.add(new Vector3(0.75, 0.0, 0.45));
    this._walk_later(s, srig, her_path, SIMRAN_LAG);
    await this._walk(f, frig, path);
    if (!is_instance_valid(this)) return;
    const to_counter = Layout3.CHAI_COUNTER.sub(CHAI_LOOK);
    frig.face(new Vector3(to_counter.x, 0.0, to_counter.z).normalized());
    await this._wait(SIMRAN_LAG + 0.6);
    if (!is_instance_valid(this)) return;
    srig.face(new Vector3(-1.0, 0.0, -0.4).normalized());
    this._bubble(f, frig.height + BUBBLE_UP, "Rajasthan. Hmm. The chai is better here.");
    await this._wait(BUBBLE_S + 0.6);
    if (!is_instance_valid(this)) return;
    this._bubble(s, srig.height + BUBBLE_UP, "So proud of you.");
    await this._wait(BUBBLE_S);
    if (!is_instance_valid(this)) return;
    const back = [Layout3.HALL_N, Layout3.HALL_S, Layout3.DOOR_IN, GATE_WALK, EXIT_SPOT];
    this._walk_later(s, srig, back.slice(0, back.size() - 1).concat([EXIT_SPOT.add(new Vector3(-0.7, 0.0, 0.1))]), SIMRAN_LAG);
    this._cam("fly_to", [GATE_VIEW, CameraRig.GAME]);
    await this._walk(f, frig, back);
    if (!is_instance_valid(this)) return;
    await this._wait(SIMRAN_LAG + 0.5);
    if (!is_instance_valid(this)) return;
    this._despawn(f);
    this._despawn(s);
  }

  /** Visit 4 (Holi): see HOLI_PUFFS. */
  async _visit_holi() {
    const f = this._spawn_actor(FATHER_ID, EXIT_SPOT);
    const s = this._spawn_actor(SIMRAN_ID, EXIT_SPOT.add(new Vector3(-0.7, 0.0, 0.1)));
    const frig = f.get_node("Rig");
    const srig = s.get_node("Rig");
    const path = [GATE_WALK, Layout3.DOOR_IN, Layout3.HALL_S, Layout3.HALL_N, CHAI_LOOK];
    const her_spot = CHAI_LOOK.add(new Vector3(0.75, 0.0, 0.45));
    const her_path = path.duplicate();
    her_path[her_path.size() - 1] = her_spot;
    this._cam("follow", [f]);
    this._puffs_along(f, 1.4);
    this._walk_later(s, srig, her_path, SIMRAN_LAG);
    await this._walk(f, frig, path);
    if (!is_instance_valid(this)) return;
    const to_counter = Layout3.CHAI_COUNTER.sub(CHAI_LOOK);
    frig.face(new Vector3(to_counter.x, 0.0, to_counter.z).normalized());
    await this._wait(SIMRAN_LAG + 0.6);
    if (!is_instance_valid(this)) return;
    srig.face(new Vector3(-1.0, 0.0, -0.4).normalized());
    this._puff_ring(CHAI_LOOK, 1.3);
    // he looks round the new dhaba
    frig.face(new Vector3(0.9, 0.0, 0.45).normalized());
    await this._wait(0.9);
    if (!is_instance_valid(this)) return;
    frig.face(new Vector3(-0.3, 0.0, 1.0).normalized());
    await this._wait(0.7);
    if (!is_instance_valid(this)) return;
    this._line("visit4_talk");
    await this._wait(0.3);
    if (!is_instance_valid(this)) return;
    await this._wait_dialogue(30.0);
    if (!is_instance_valid(this)) return;
    // toward the player
    frig.face(new Vector3(0.35, 0.0, 1.0).normalized());
    this._bubble(f, frig.height + BUBBLE_UP, "Not a tea stall any more.");
    await this._wait(BUBBLE_S + HOLI_BUBBLE_GAP);
    if (!is_instance_valid(this)) return;
    this._bubble(f, frig.height + BUBBLE_UP, "Come here, beta.");
    await this._wait(1.6);
    if (!is_instance_valid(this)) return;
    this._splash();
    Sfx.play("tv_cheer");
    this._puff_ring(CHAI_LOOK, 1.0);
    await this._wait(SPLASH_HOLD_AT + 0.6);
    if (!is_instance_valid(this)) return;
    this._puff_ring(CHAI_LOOK, 1.5);
    await this._wait(0.8);
    if (!is_instance_valid(this)) return;
    this._bubble(s, srig.height + BUBBLE_UP, "Papa! You've turned him green!");
    await this._wait(BUBBLE_S + HOLI_BUBBLE_GAP);
    if (!is_instance_valid(this)) return;
    this._bubble(f, frig.height + BUBBLE_UP, "Good. Now fix the roka.");
    await this._wait(1.2);
    if (!is_instance_valid(this)) return;
    this._puff_ring(CHAI_LOOK, 1.2);
    await this._wait(BUBBLE_S - 0.7);
    if (!is_instance_valid(this)) return;
    const back = [Layout3.HALL_N, Layout3.HALL_S, Layout3.DOOR_IN, GATE_WALK, EXIT_SPOT];
    this._walk_later(s, srig, back.slice(0, back.size() - 1).concat([EXIT_SPOT.add(new Vector3(-0.7, 0.0, 0.1))]), SIMRAN_LAG);
    this._cam("fly_to", [GATE_VIEW, CameraRig.GAME]);
    await this._walk(f, frig, back);
    if (!is_instance_valid(this)) return;
    await this._wait(SIMRAN_LAG + 0.5);
    if (!is_instance_valid(this)) return;
    this._despawn(f);
    this._despawn(s);
  }

  /** FestivalDeco (the yard's festival pieces), or null. */
  _deco() {
    const sim = Refs.sim;
    if (sim == null || !is_instance_valid(sim)) {
      return null;
    }
    const d = sim.get("festival_deco");
    return d != null && is_instance_valid(d) ? d : null;
  }

  /** HOLI_PUFFS puffs of colour in a ring of `r` m round `at`. */
  _puff_ring(at, r) {
    const d = this._deco();
    if (d == null) {
      return;
    }
    for (let k = 0; k < HOLI_PUFFS; k++) {
      const a = TAU * k / HOLI_PUFFS + 0.4;
      d.call("burst", at.add(new Vector3(cos(a) * r, 0.0, sin(a) * r)), 0.7, 1.15);
    }
    Sfx.play("pop");
  }

  /** Colour goes up beside `n` every `every` s for as long as it walks in. */
  async _puffs_along(n, every) {
    for (let k = 0; k < 6; k++) {
      await this._wait(every);
      if (!is_instance_valid(this)) return;
      const d = this._deco();
      if (d == null || !is_instance_valid(n)) {
        return;
      }
      d.call("burst", n.position.add(new Vector3(k % 2 === 0 ? 1.1 : -1.0, 0.0, 0.5)), 0.7, 1.0);
    }
  }

  _splash() {
    this._layer.add_child(new _Splash());
  }

  /** A free seat for the meal: the AC hall's tables first, then any built one. */
  _free_seat() {
    const sim = Refs.sim;
    const occ = sim != null && is_instance_valid(sim) ? sim.get("seats_occ") : [];
    let order = [];
    if (Layout3.is_family()) {
      order = [2, 3, 4];
    }
    for (let i = 0; i < Game.table_count(); i++) {
      if (!order.has(i)) {
        order.append(i);
      }
    }
    for (const ti of order) {
      if (ti >= Game.table_count()) {
        continue;
      }
      for (const k of [2, 3, 0, 1]) {
        const s = ti * Layout3.SEATS_PER_TABLE + k;
        if (s < occ.size() && occ[s] == null) {
          return s;
        }
      }
    }
    return -1;
  }

  // ================================================================ helpers
  _spawn_model(id, at) {
    const n = Models.make(id);
    n.position = at;
    this._world().add_child(n);
    this._spawned.append(n);
    return n;
  }

  /** A walking character: a Node3D at `at` with a CharacterRig child "Rig". */
  _spawn_actor(id, at) {
    const n = new Node3D();
    n.name = "Story_" + id;
    n.position = at;
    this._world().add_child(n);
    const rig = new CharacterRig();
    rig.name = "Rig";
    n.add_child(rig);
    rig.setup(id);
    rig.set_sit_height(Layout3.SEAT_TOP_Y);
    rig.stride_speed = Traveller.WALK_HEIGHTS_PER_S * rig.height;
    this._spawned.append(n);
    return n;
  }

  _despawn(n) {
    this._spawned.erase(n);
    if (is_instance_valid(n)) {
      n.queue_free();
    }
  }

  _world() {
    const w = Refs.world;
    return w != null && is_instance_valid(w) ? w : this.get_parent();
  }

  async _walk(n, rig, pts) {
    const speed = maxf(0.5, Traveller.WALK_HEIGHTS_PER_S * rig.height);
    rig.walk(true);
    for (const p of pts) {
      if (!is_instance_valid(n)) {
        return;
      }
      const d = p.sub(n.position);
      d.y = 0.0;
      if (d.length() < 0.03) {  // lint-ok: str-length (Vector3.length())
        continue;
      }
      rig.face(d.normalized());
      const tw = n.create_tween();
      tw.tween_property(n, "position", p, d.length() / speed);  // lint-ok: str-length (Vector3.length())
      await tw.finished.wait();
      if (!is_instance_valid(this)) return;
    }
    if (is_instance_valid(rig)) {
      rig.walk(false);
    }
  }

  async _walk_later(n, rig, pts, delay) {
    await this._wait(delay);
    if (!is_instance_valid(this)) return;
    await this._walk(n, rig, pts);
  }

  /** The Ambassador along a curve, its nose (+X) along the tangent. */
  async _drive(car, curve, secs, ease_kind) {
    const length = curve.get_baked_length();
    const place = (o) => {
      if (!is_instance_valid(car)) {
        return;
      }
      const p = curve.sample_baked(o, true);
      const ahead = curve.sample_baked(minf(o + 0.3, length), true);
      const d = ahead.sub(p);
      car.position = p;
      if (new Vector2(d.x, d.z).length() > 0.01) {  // lint-ok: str-length (Vector2.length())
        car.set_indexed("rotation:y", atan2(-d.z, d.x));
      }
    };
    const tw = car.create_tween();
    tw.tween_method(place, 0.0, length, secs).set_trans(Tween.TRANS_SINE).set_ease(ease_kind);
    await tw.finished.wait();
  }

  _in_curve() {
    const c = new Curve3D();
    c.add_point(new Vector3(ENTER_X, 0.0, Layout3.LANE_EAST_Z));
    c.add_point(new Vector3(CAR_STOP.x - 4.1, 0.0, Layout3.LANE_EAST_Z), Vector3.ZERO, new Vector3(1.6, 0.0, 0.0));
    c.add_point(CAR_STOP, new Vector3(-1.6, 0.0, 0.0));
    return c;
  }

  _out_curve() {
    const c = new Curve3D();
    c.add_point(CAR_STOP, Vector3.ZERO, new Vector3(1.6, 0.0, 0.0));
    c.add_point(new Vector3(CAR_STOP.x + 4.1, 0.0, Layout3.LANE_EAST_Z), new Vector3(-1.6, 0.0, 0.0));
    c.add_point(new Vector3(LEAVE_X, 0.0, Layout3.LANE_EAST_Z));
    return c;
  }

  _cam(method, args) {
    const cam = Refs.camera;
    if (cam != null && is_instance_valid(cam) && cam.has_method(method)) {
      cam.callv(method, args);
    }
  }

  _line(id) {
    const dlg = Refs.dialogue;
    if (dlg != null && is_instance_valid(dlg) && dlg.has_method("play")) {
      dlg.call("play", ScriptLines.lines([id]));
      print(fmt("[story] line %s at %.1f", id, Refs.clock));
    }
  }

  /** Waits (at most max_s) for Rani's line to be tapped away. */
  async _wait_dialogue(max_s) {
    let t = 0.0;
    const dlg = Refs.dialogue;
    while (t < max_s && dlg != null && is_instance_valid(dlg) && dlg.has_method("is_open")
        && bool(dlg.call("is_open"))) {
      await this.get_tree().process_frame.wait();
      if (!is_instance_valid(this)) return;
      t += this.get_process_delta_time();
    }
  }

  async _wait(secs) {
    await this.get_tree().create_timer(secs, false).timeout.wait();
  }

  /** A speech bubble over `target` (height `up` m) for BUBBLE_S seconds. */
  _bubble(target, up, text) {
    const b = new _Bubble();
    b.target = target;
    b.up = up;
    this._layer.add_child(b);
    b.show_text(text, BUBBLE_S);
    print(fmt("[story] bubble \"%s\"", text));
  }
}

/** Holi colour thrown at the player: blobs of colour grow over the whole
 *  screen, hold a moment and fade away. Taps pass through. */
const SPLASH_GROW = 0.32;
const SPLASH_HOLD_AT = 0.9;
const SPLASH_FADE = 0.7;
const SPLASH_LUMPS = 13;
const SPLASH_GRAINS = 16;
const SPLASH_COLS = ["ff3d8b", "3ddc5a", "ffd21f", "2fa8ff", "a24bff", "ff8a1f"];
/** [x, y (0 to 1 of the screen), radius (of its height), start s] */
const SPLASH_BLOBS = [[0.5, 0.42, 0.30, 0.0], [0.12, 0.2, 0.28, 0.06], [0.88, 0.26, 0.28, 0.1], [0.2, 0.62, 0.28, 0.13],
  [0.85, 0.66, 0.30, 0.17], [0.5, 0.95, 0.30, 0.2], [0.5, 0.06, 0.24, 0.22], [0.05, 0.92, 0.24, 0.25],
  [0.96, 0.98, 0.24, 0.27], [0.55, 0.68, 0.22, 0.3]];

class _Splash extends Control {
  t = 0.0;

  constructor() {
    super();
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
  }

  _process(delta) {
    this.t += delta;
    if (this.t >= SPLASH_HOLD_AT + SPLASH_FADE) {
      this.queue_free();
      return;
    }
    this.modulate = this.modulate.with_a(1.0 - clampf((this.t - SPLASH_HOLD_AT) / SPLASH_FADE, 0.0, 1.0));
    this.queue_redraw();
  }

  _draw() {
    const vp = this.get_viewport().get_visible_rect().size;
    for (let k = 0; k < SPLASH_BLOBS.length; k++) {
      const b = SPLASH_BLOBS[k];
      const u = clampf((this.t - b[3]) / SPLASH_GROW, 0.0, 1.0);
      if (u <= 0.0) {
        continue;
      }
      const e = 1.0 - (1.0 - u) * (1.0 - u);
      this._puff(new Vector2(b[0] * vp.x, b[1] * vp.y), b[2] * vp.y * e, k, new Color(SPLASH_COLS[k % SPLASH_COLS.length]));
    }
  }

  /** One throw of powder: a body, a lumpy edge and loose grains round it. */
  _puff(c, r, k, col) {
    this.draw_circle(c, r * 0.9, col);
    for (let j = 0; j < SPLASH_LUMPS; j++) {
      const a = Math.PI * 2 * j / SPLASH_LUMPS + k * 1.7;
      this.draw_circle(new Vector2(c.x + Math.cos(a) * r * 0.86, c.y + Math.sin(a) * r * 0.86), r * (0.19 + 0.08 * Math.sin(j * 2.3 + k)), col);
    }
    for (let j = 0; j < SPLASH_GRAINS; j++) {
      const a = j * 2.4 + k;
      const d = r * (1.12 + 0.42 * ((j * 0.618) % 1.0));
      this.draw_circle(new Vector2(c.x + Math.cos(a) * d, c.y + Math.sin(a) * d), r * (0.018 + 0.03 * ((j * 0.37) % 1.0)), col);
    }
  }
}

/** A cream speech bubble with a maroon border and a tail, following a 3D point. */
const EDGE = 12.0;
const TOP_CLEAR = 230.0;

class _Bubble extends PanelContainer {
  static EDGE = EDGE;
  static TOP_CLEAR = TOP_CLEAR;
  target = null;
  up = 1.5;
  _label = null;

  constructor() {
    super();
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    const sb = UiKit.box(UiKit.CARD, 18.0, 3, UiKit.MAROON);
    sb.content_margin_left = 18;
    sb.content_margin_right = 18;
    sb.content_margin_top = 8;
    sb.content_margin_bottom = 10;
    this.add_theme_stylebox_override("panel", sb);
    this._label = UiKit.label("", 26, UiKit.INK);
    this._label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER;
    this.add_child(this._label);
    this.set_indexed("modulate:a", 0.0);
  }

  show_text(text, secs) {
    this._label.text = text;
    this.reset_size();
    this._follow();
    const tw = this.create_tween();
    tw.tween_property(this, "modulate:a", 1.0, 0.15);
    tw.tween_interval(secs);
    tw.tween_property(this, "modulate:a", 0.0, 0.25);
    tw.tween_callback(this.cb("queue_free"));
  }

  _process(_delta) {
    this._follow();
  }

  _follow() {
    if (this.target == null || !is_instance_valid(this.target)) {
      this.queue_free();
      return;
    }
    const cam = this.get_viewport().get_camera_3d();
    if (cam == null) {
      return;
    }
    const p = this.target.global_position.add(new Vector3(0.0, this.up, 0.0));
    this.visible = !cam.is_position_behind(p);
    const sp = cam.unproject_position(p);
    // Kept on screen and under the HUD's top rows (the tail may leave the
    // speaker a little when he stands at the very edge).
    const vp = this.get_viewport().get_visible_rect().size;
    const size = this.size;
    const pos = sp.sub(new Vector2(size.x * 0.5, size.y));
    pos.x = clampf(pos.x, EDGE, maxf(EDGE, vp.x - size.x - EDGE));
    pos.y = maxf(pos.y, TOP_CLEAR);
    this.position = pos.round();
  }

  _draw() {
    // the tail, pointing down at the speaker
    const c = new Vector2(this.size.x * 0.5, this.size.y);
    this.draw_colored_polygon([c.add(new Vector2(-12, -3)), c.add(new Vector2(12, -3)), c.add(new Vector2(0, 16))], UiKit.CARD);
    this.draw_polyline([c.add(new Vector2(-12, -1)), c.add(new Vector2(0, 16)), c.add(new Vector2(12, -1))], UiKit.MAROON, 3.0, true);
  }
}

export default FatherVisits;
