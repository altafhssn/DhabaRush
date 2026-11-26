// Port of scripts/v3/fx/world_juice.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node, Node3D, Control, Vector2, Vector3, Color, Rect2, PROCESS_MODE_PAUSABLE, CONNECT_ONE_SHOT, OS,
  TAU, PI, cos, sin, exp, pow, deg_to_rad, randf, randf_range, maxf, minf, clampf, clampi, mini, maxi,
  is_instance_valid, print, fmt, str, int, float, bool, dget, dkeys, dclear,
} from '../../../gd/index.js';
import { Game, Refs, Fx, Sfx } from '../../autoload.js';
import { GfxQuality } from '../core/gfx_quality.js';
import { Fmt } from '../core/fmt.js';
import { Layout3 } from '../world/layout3.js';
import { CameraRig } from '../world/camera_rig.js';
import { UiKit } from '../ui/ui_kit.js';
import { SeatsFullPill } from '../ui/seats_full_pill.js';
import { FxTex } from './fx_tex.js';
import { FxMath } from './fx_math.js';
import { FxParticles2D } from './fx_particles_2d.js';
import { FxRingPool } from './fx_ring_pool.js';

// World juice (feel sprint, 2026-10-26): how the dhaba itself answers the
// player's purchases, hooked to Game / Sim signals so no gameplay or UI file
// needs a call. Fx creates it and hands it the under-HUD particle and ring
// pools (CanvasLayer 5: above the world, under the HUD and panels).
//
//  - LEVEL UP / SPEED (Game.station_changed, level or processing went up):
//    the station's prop squashes and springs back (BOUNCE_S), its cooks hop,
//    3-5 gold sparkles rise from it, and the "upgrade" sound plays one step
//    higher on each tap within Sfx's combo window (COMBO_STEPS semitones),
//    so holding LEVEL UP climbs. Sfx then skips the button's own knock.
//  - Milestone level (the level bar's 25, 50, 100 ...; Game.menu_unlocked
//    fires on the same tap): a bigger bounce, a confetti burst with a gold
//    ring and glow over the station. The NEW ON THE MENU card (MenuPop) adds
//    its own burst; Haptics adds the CELEBRATE pulse.
//  - HIRE (a cook: Game.station_changed, employees up; a cashier:
//    Game.galla_changed with one more galla; a waiter: Game.waiter_hired):
//    the new person pops in (scale 0 -> 1 with an overshoot), with a dust
//    ring on the floor, sparkles and the "pop" sound. Cooks and cashiers used
//    to appear instantly; Sim already scales new waiters in.
//  - Galla / waiter speed upgrades: a small bounce and sparkles.
//  - BUILD (Fx.build_fx -> build_at): a dust puff and ring on the floor,
//    rising gold sparkles and a glow, when the building actually appears: at
//    once for a table or the tandoor, at the reveal for a pad station (lassi,
//    kadai), which pops in after the BUILD panel closes.
//  - Behind a full panel (C1 review, 27 Oct): STAFF and BUILD cover the whole
//    screen (the 3D world is not even drawn), so a hire made in STAFF (cook,
//    cashier, waiter) or the tandoor built in BUILD used to pop in where
//    nobody saw it. While one of them is open, the new person or counter is
//    held at scale 0.01 and its pop-in, dust and sparkles play once the panel
//    has closed (PANEL_FX_DELAY s later; a counter also waits for the camera
//    to stop, PANEL_FX_WAIT s at most). Only the picture waits: the purchase,
//    the staff's work and the tap's own sound and vibration are unchanged.
//  - The dust puff is lighter since the C1 review (fewer, smaller, fainter
//    puffs: DUST_* constants).
//  - Seats full (gentle attention, never an alarm): a soft orange ring
//    pulses out of the "Seats full!" pill when it appears and every
//    PILL_PULSE_S while it stays; a traveller giving up plays the soft "hm"
//    ("angry", -14 dB) only after LOST_CALM_S without one, so a busy dhaba
//    does not nag. No vibration.
// LOW graphics: about half the particles, no glow sprites.
// Cost: nothing per frame while idle (a visibility check on the pill);
// bounces are hand-animated from fixed arrays (no tweens, no allocation per
// frame); every effect uses the pooled sprites and rings.
//
// Core and feel (W2-FX; build plan C3.3, C3.4, C5.3, C6.1, C6.3):
//  - Spend flight (Game.cash_spent): Fx.spend_stream flies the notes from the
//    cash icon to what was bought (the counter, the new cook's, waiter's or
//    cashier's spot, the new table, the hoarding: world points projected by
//    the camera), or to the pressed button while a full panel (BUILD, STAFF,
//    the event panel) or a popup covers the world, and for a renovation or a
//    move (the scene reloads at once). A world point off screen also falls
//    back to the pressed button. A new cook's or cashier's pop-in, and the
//    dust and sparkles of any arrival (a waiter, a table), wait until the
//    notes land (the Sim scales waiters and tables in itself).
//  - "+X/min": after a hire, a table, a build or the signboard, a float
//    rises under the money pill when the HUD rate rises within RATE_WATCH_S
//    (shown RATE_SETTLE_S after the first rise, so it carries the gain).
//  - Tray (Game.waiter_tray_changed): a ring, sparkles and "BIGGER TRAY!"
//    over that waiter (after the panel closes when it was bought in STAFF).
//    W2-FIX-fx: a waiter off screen gets a camera fly to him and back first
//    (after any other camera show); see _tray_fx.
//  - Signboard (Game.signboard_changed, a level up): the camera flies to
//    Layout3.hoarding_view() (the target that shows the whole hoarding clear
//    of the HUD; W3-LOOK, lead decision 9) and back (SIGN_HOLD_S hold) with
//    sparkles on the board; bought in BUILD, both wait until the panel has
//    closed (the world is hidden).
//  - Promotion reveal: after a renovation or move reload, once the new Sim
//    and camera exist plus REVEAL_FRAMES frames, Game.take_promo_reveal():
//    "renovation" flies to Layout3.hall_view() (the hall's sign, tables and
//    door clear of the HUD; W3-LOOK; wider on a phone taller than 16:9,
//    Layout3.hall_view_mult, W3-FIX-look) and back (~3 s) with confetti;
//    "move" pans slowly over the street and back. Then
//    Fx.reveal_finished(kind), also when the player takes the camera midway.
//  - Scene reloads: this node is a child of the Fx autoload, so it outlives
//    the scene. It keeps no node of the old scene across a reload: every
//    list (reveal watch, held effects, scale animations, delayed effects,
//    the pill) is dropped on Game.promoted and when the hooked Sim leaves the
//    tree. Game signals are connected once (or re-connected after a
//    disconnect), so a reload never doubles them.

// const GQ := preload("res://scripts/v3/core/gfx_quality.gd"): WorldJuice.GQ (static getter).

const BOUNCE_S = 0.32;
const POP_S = 0.34;
const COMBO_STEPS = [0, 2, 4, 5, 7, 9];
const COMBO_WINDOW = 0.6;
const LOST_CALM_S = 20.0;
const PILL_PULSE_S = 6.0;
const PILL_SECOND_S = 0.3;
const PILL_HALO = new Color(1.0, 0.93, 0.8);
const GOLD = new Color(1.0, 0.8, 0.3);
const DUST = new Color(0.98, 0.94, 0.86);
const CONFETTI = [new Color(1.0, 0.71, 0.15), new Color(0.95, 0.45, 0.12), new Color(0.93, 0.3, 0.45),
  new Color(0.2, 0.68, 0.62), new Color(1.0, 1.0, 1.0), new Color(0.55, 0.85, 0.35)];
const MAX_ANIM = 24;
const RAPID_RING_EVERY = 3;
// Dust puff (C1 review: lighter than the feel sprint's 10 x 46-66 px at 0.85
// alpha, which hid the cooks behind a white haze): puffs per effect (HIGH,
// LOW), size range (reference px), end size, peak alpha, the floor ring's
// start alpha.
const DUST_COUNT = [7, 4];
const DUST_SIZE = new Vector2(34.0, 50.0);
const DUST_GROW = 1.1;
const DUST_ALPHA = 0.45;
const DUST_RING_ALPHA = 0.55;
// Effects held behind STAFF / BUILD: the wait after the panel closes (its
// fade-out), the longest extra wait for a camera move to end, and the least
// time an entry is held (Sim's own 0.3 s waiter scale-in is over by then).
const PANEL_FX_DELAY = 0.2;
const PANEL_FX_WAIT = 1.5;
const PANEL_FX_MIN_HOLD = 0.4;
const PANEL_FX_STAGGER = 0.1;
// W2-FX. Spend flight: a world target closer than this to the screen edge
// counts as off screen; an arrival never waits longer than LAND_MAX_S
// (W2-FIX-fx: 1.3, above the latest landing Fx.spend_stream_eta() can give:
// the third queued stream, 0.75 s wait + 0.15 s stagger + 0.35 s flight).
const SPEND_EDGE_PX = 24.0;
const LAND_MAX_S = 1.3;
// "+X/min" float: the watch window after the purchase, the settle after the
// first rise, the poll step, the least relative rise, the gap under the pill.
const RATE_WATCH_S = 3.0;
const RATE_SETTLE_S = 0.8;
const RATE_POLL_S = 0.1;
const RATE_RISE_REL = 0.005;
const RATE_FLOAT_DY = 30.0;
// Signboard: the camera's hold at the hoarding, the sparkles' delay when the
// world shows (the fly's arrival).
const SIGN_HOLD_S = 2.5;
const SIGN_SPARKLE_AT = 0.8;
// Tray (W2-FIX-fx): a waiter whose head is closer than TRAY_EDGE_PX to the
// screen edge (or off it) is not seen, so the camera flies to him and back
// (TRAY_HOLD_S hold) and his moment plays when the fly arrives (TRAY_FX_AT).
// At most one such fly per TRAY_FLY_GAP_S (several trays at once, or the
// player taking the camera during the fly); otherwise, and while the
// tutorial runs, "BIGGER TRAY!" rises at the screen edge nearest to him
// (TRAY_EDGE_INSET px in from the sides, inside the middle TRAY_EDGE_BAND of
// the height, clear of the HUD bars).
const TRAY_EDGE_PX = 40.0;
const TRAY_HOLD_S = 2.0;
const TRAY_FX_AT = 0.8;
const TRAY_FLY_GAP_S = 6.0;
const TRAY_EDGE_INSET = 110.0;
const TRAY_EDGE_BAND = new Vector2(0.25, 0.75);
// Promotion reveal: frames after the Sim and camera exist; renovation hold
// at the hall (the fly there and back take ~0.75 s each: ~3 s in all) and
// when its confetti plays; the move's slow pan out, hold, pan back and where
// it looks (the road and the milestone; the camera clamps it); a safety
// timeout after which reveal_finished is sent anyway. W2-FIX-fx: the timeout
// does not count while a panel, popup or dialogue holds the camera at the
// hall (CameraRig pauses its fly_to_and_return hold then), so the
// renovation's reveal_finished comes when the camera is home.
const REVEAL_FRAMES = 2;
const RENO_HOLD_S = 1.5;
const RENO_BURST_AT = 0.75;
const MOVE_PAN_S = 2.2;
const MOVE_HOLD_S = 0.9;
const MOVE_BACK_S = 1.6;
const MOVE_PAN_POINT = new Vector3(-5.6, 0.0, 16.9);   // = Layout3.MILESTONE
const REVEAL_TIMEOUT_S = 12.0;
// A promotion's reload comes within frames; after this (game s) without one
// the reveal wait goes on in the same scene.
const PROMO_RELOAD_MAX_S = 3.0;

export class WorldJuice extends Node {
  static get GQ() { return GfxQuality; }
  static BOUNCE_S = BOUNCE_S;
  static POP_S = POP_S;
  static COMBO_STEPS = COMBO_STEPS;
  static COMBO_WINDOW = COMBO_WINDOW;
  static LOST_CALM_S = LOST_CALM_S;
  static PILL_PULSE_S = PILL_PULSE_S;
  static PILL_SECOND_S = PILL_SECOND_S;
  static PILL_HALO = PILL_HALO;
  static GOLD = GOLD;
  static DUST = DUST;
  static CONFETTI = CONFETTI;
  static MAX_ANIM = MAX_ANIM;
  static RAPID_RING_EVERY = RAPID_RING_EVERY;
  static DUST_COUNT = DUST_COUNT;
  static DUST_SIZE = DUST_SIZE;
  static DUST_GROW = DUST_GROW;
  static DUST_ALPHA = DUST_ALPHA;
  static DUST_RING_ALPHA = DUST_RING_ALPHA;
  static PANEL_FX_DELAY = PANEL_FX_DELAY;
  static PANEL_FX_WAIT = PANEL_FX_WAIT;
  static PANEL_FX_MIN_HOLD = PANEL_FX_MIN_HOLD;
  static PANEL_FX_STAGGER = PANEL_FX_STAGGER;
  static SPEND_EDGE_PX = SPEND_EDGE_PX;
  static LAND_MAX_S = LAND_MAX_S;
  static RATE_WATCH_S = RATE_WATCH_S;
  static RATE_SETTLE_S = RATE_SETTLE_S;
  static RATE_POLL_S = RATE_POLL_S;
  static RATE_RISE_REL = RATE_RISE_REL;
  static RATE_FLOAT_DY = RATE_FLOAT_DY;
  static SIGN_HOLD_S = SIGN_HOLD_S;
  static SIGN_SPARKLE_AT = SIGN_SPARKLE_AT;
  static TRAY_EDGE_PX = TRAY_EDGE_PX;
  static TRAY_HOLD_S = TRAY_HOLD_S;
  static TRAY_FX_AT = TRAY_FX_AT;
  static TRAY_FLY_GAP_S = TRAY_FLY_GAP_S;
  static TRAY_EDGE_INSET = TRAY_EDGE_INSET;
  static TRAY_EDGE_BAND = TRAY_EDGE_BAND;
  static REVEAL_FRAMES = REVEAL_FRAMES;
  static RENO_HOLD_S = RENO_HOLD_S;
  static RENO_BURST_AT = RENO_BURST_AT;
  static MOVE_PAN_S = MOVE_PAN_S;
  static MOVE_HOLD_S = MOVE_HOLD_S;
  static MOVE_BACK_S = MOVE_BACK_S;
  static MOVE_PAN_POINT = MOVE_PAN_POINT;
  static REVEAL_TIMEOUT_S = REVEAL_TIMEOUT_S;
  static PROMO_RELOAD_MAX_S = PROMO_RELOAD_MAX_S;

  // Under-HUD pools (set by Fx).
  /** @type {FxParticles2D} */
  particles = null;
  /** @type {FxRingPool} */
  rings = null;

  _snap = {};          // station id -> [level, employees, proc]
  _galla_lv = [];      // PackedInt32Array
  _sim = null;
  _watch = [];              // [StationNode, Vector3] waiting for their reveal
  _pill = null;
  _pill_on = false;
  _pill_second = 0.0;
  _pill_t = 0.0;
  _lost_t = -999.0;
  _clock = 0.0;
  _combo_t = -99.0;
  _combo_step = -1;
  // Effects waiting for STAFF / BUILD to close: {kind, nodes (held at 0.01),
  // t (clock when held), ...} (see _hold()).
  _held = [];
  _open_t = -1.0;           // clock when the world was last uncovered
  _release_t = -1.0;        // no held effect plays before this clock
  // W2-FX. Delayed effects: [clock, kind, Vector3] (positions only, no nodes).
  _later = [];
  // The current spend stream lands at this clock (arrival juice waits for it).
  _land_until = -1.0;
  _sign_level = 0;
  // Instance id of a Sim leaving the tree: never hooked again.
  _exiting_sim = 0;
  // Frames left before the promotion reveal is taken (-1 = not waiting).
  _reveal_frames = -1;
  // A promotion fired and its scene reload has not happened yet (since clock).
  _promo_pending = false;
  _promo_t = 0.0;
  _promo_scene = 0;           // instance id of the scene that will reload
  // The running reveal ("" = none), its phase, start clock, the camera rig
  // (Variant: it may be freed by a reload), the move's saved view, the last
  // move_finished mode seen and whether the burst played.
  _rv_kind = '';
  _rv_phase = 0;
  _rv_t = 0.0;
  _rv_t2 = 0.0;
  // Refs.clock at the reveal's start (CameraRig.user_moved_since reads Refs.clock).
  _rv_refs_t = 0.0;
  _rv_rig = null;
  _rv_home = Vector3.ZERO;
  _rv_mult = 1.0;
  _rv_moved = '';
  _rv_burst = false;
  // Game s the renovation reveal's camera hold was paused by an open panel,
  // popup or dialogue (not counted toward REVEAL_TIMEOUT_S).
  _rv_pause = 0.0;
  // Refs.clock of the last tray fly (TRAY_FLY_GAP_S).
  _tray_fly_t = -999.0;
  // "+X/min" watch: on, the rate before, the purchase clock, the first rise
  // (-1 = none yet), the poll countdown and the purchase's `what`.
  _rw_on = false;
  _rw_base = 0.0;
  _rw_t0 = 0.0;
  _rw_rise = -1.0;
  _rw_poll = 0.0;
  _rw_what = '';

  // hand-animated scale effects (fixed slots; untyped so a freed node can be
  // read back and dropped without a script error)
  _a_node = [];
  _a_on = [];       // PackedByteArray
  _a_kind = [];     // PackedByteArray: 0 = bounce, 1 = pop in
  _a_t = [];        // PackedFloat32Array
  _a_delay = [];    // PackedFloat32Array
  _a_amp = [];      // PackedFloat32Array
  _a_live = 0;


  _ready() {
    this.name = 'WorldJuice';
    this.process_mode = PROCESS_MODE_PAUSABLE;
    for (let i = 0; i < MAX_ANIM; i++) {
      this._a_node.append(null);
      this._a_on.append(0);
      this._a_kind.append(0);
      this._a_t.append(0.0);
      this._a_delay.append(0.0);
      this._a_amp.append(0.0);
    }
    // W2-FX: Game outlives every scene and so does this node: connect once.
    const hooks = [[Game.cash_spent, this.cb('_on_cash_spent')], [Game.waiter_tray_changed, this.cb('_on_waiter_tray_changed')],
      [Game.signboard_changed, this.cb('_on_signboard_changed')], [Game.promoted, this.cb('_on_promoted')]];
    for (const h of hooks) {
      const sig = h[0];
      if (!sig.is_connected(h[1])) {
        sig.connect(h[1]);
      }
    }
    this._resnap();
  }


  _resnap() {
    dclear(this._snap);
    for (const id of Game.station_ids()) {
      this._snap[id] = this._station_state(id);
    }
    this._snap_gallas();
    this._sign_level = Game.signboard_level();
  }


  _snap_gallas() {
    const n = Game.galla_count();
    this._galla_lv.resize(n);
    for (let i = 0; i < n; i++) {
      this._galla_lv[i] = Game.galla_level(i);
    }
  }


  _station_state(id) {
    if (!Game.is_built(id)) {
      return [0, 0, 0];
    }
    return [Game.station_level(id), Game.station_employees(id), Game.station_proc_level(id)];
  }


  _low() {
    return WorldJuice.GQ.is_low();
  }


  _process(delta) {
    this._clock += delta;
    this._hook_sim();
    if (this._a_live > 0) {
      this._animate(delta);
    }
    if (!this._watch.is_empty()) {
      this._check_reveals();
    }
    if (!this._held.is_empty()) {
      this._tick_held();
    }
    if (!this._later.is_empty()) {
      this._tick_later();
    }
    if (this._rw_on) {
      this._tick_rate_watch(delta);
    }
    if (this._reveal_frames >= 0) {
      this._tick_reveal_wait();
    }
    if (this._rv_kind !== '') {
      this._tick_reveal(delta);
    }
    this._tick_pill(delta);
  }


  // ================================================================ Game hooks
  _on_station_changed(id) {
    const now = this._station_state(id);
    const was = dget(this._snap, id, now);
    this._snap[id] = now;
    if (Game.is_built(id) && int(was[0]) === 0) {
      return;     // just built: build_at() handles it
    }
    const lv_up = int(now[0]) > int(was[0]);
    const hired = int(now[1]) > int(was[1]);
    const faster = int(now[2]) > int(was[2]);
    if (lv_up || faster) {
      const milestone = lv_up && Game.level_milestone_prev(id) === int(now[0]) && int(now[0]) > 0;
      this._station_bounce(id, milestone ? 1.6 : 1.0);
      this._play_upgrade();
      if (milestone) {
        this._celebrate(Layout3.station_pos(id).add(new Vector3(0.0, 1.1, 0.0)));
      } else {
        this._level_sparkles(Layout3.station_pos(id).add(new Vector3(0.0, 1.0, 0.0)), faster && !lv_up);
      }
    }
    if (hired) {
      this._pop_new_cook(id, int(now[1]) - 1);
    }
  }


  // A hire adds a galla; a speed upgrade raises galla `index`'s level. Anything
  // else (a save wipe, a load) changes neither and plays nothing.
  _on_galla_changed(index = 0) {
    const n = Game.galla_count();
    const was = this._galla_lv.size();
    const up = index >= 0 && index < mini(n, was) && Game.galla_level(index) > this._galla_lv[index];
    this._snap_gallas();
    if (n > was) {
      this._galla_fx(-1);
    } else if (up) {
      this._galla_fx(index);
    }
  }


  _on_waiter_hired(index = 0) {
    this.call_deferred('_waiter_arrived', index);
  }


  _on_waiter_upgraded(index = 0) {
    const w = this._waiter(index);
    if (w !== null) {
      this._start_anim(w, 0, 0.0, 0.8);
      this._play_upgrade();
      this._level_sparkles(w.global_position.add(new Vector3(0.0, 1.1, 0.0)), false);
    }
  }


  // Sim exists only after Main3 built the world. The Game hooks connect then,
  // AFTER Sim's own handlers, so a new cook / galla node already exists when
  // ours run (no frame where it shows at full size before popping in).
  // W2-FX: Refs.sim is read as a Variant (a reload may leave it freed for a
  // moment); a Sim that is leaving the tree is never hooked again; leaving
  // drops every reference into its scene (_on_sim_exiting); a new Sim starts
  // the wait for the promotion reveal.
  _hook_sim() {
    const v = Refs.sim;
    if (!is_instance_valid(v)) {
      return;
    }
    const s = v;
    if (s === this._sim || s.get_instance_id() === this._exiting_sim || !s.is_inside_tree()) {
      return;
    }
    this._sim = s;
    this._exiting_sim = 0;
    if (!s.tree_exiting.is_connected(this.cb('_on_sim_exiting'))) {
      s.tree_exiting.connect(this.cb('_on_sim_exiting'), CONNECT_ONE_SHOT);
    }
    if (s.has_signal('traveller_gave_up') && !s.is_connected('traveller_gave_up', this.cb('_on_gave_up'))) {
      s.connect('traveller_gave_up', this.cb('_on_gave_up'));
    }
    // (Re)connect so ours stay after this Sim's handlers.
    const hooks = [[Game.station_changed, this.cb('_on_station_changed')], [Game.galla_changed, this.cb('_on_galla_changed')],
      [Game.waiter_hired, this.cb('_on_waiter_hired')], [Game.waiter_upgraded, this.cb('_on_waiter_upgraded')]];
    for (const h of hooks) {
      const sig = h[0];
      if (sig.is_connected(h[1])) {
        sig.disconnect(h[1]);
      }
      sig.connect(h[1]);
    }
    this._resnap();
    this._reveal_frames = REVEAL_FRAMES;
  }


  // The hooked Sim is leaving the tree (a promotion's scene reload, or the
  // scene going away): forget it and everything in its scene.
  _on_sim_exiting() {
    if (is_instance_valid(this._sim)) {
      this._exiting_sim = this._sim.get_instance_id();
    }
    this._sim = null;
    this._promo_pending = false;
    this._clear_scene_refs();
  }


  // A renovation or a move: Game has reset and the scene reloads at the end of
  // this frame. Nothing held now may play into the new scene, and this scene
  // must not take the promotion reveal.
  _on_promoted(_kind, _count) {
    this._clear_scene_refs();
    this._promo_pending = true;
    this._promo_t = this._clock;
    const cs = this.is_inside_tree() ? this.get_tree().current_scene : null;
    this._promo_scene = cs !== null ? cs.get_instance_id() : 0;
    // The reload drops the old Sim (_on_sim_exiting) and the new one restarts
    // this wait; if no reload comes, the wait goes on here after
    // PROMO_RELOAD_MAX_S (see _tick_reveal_wait).
    this._reveal_frames = REVEAL_FRAMES;
  }


  _clear_scene_refs() {
    this._watch.clear();
    this._held.clear();
    this._later.clear();
    for (let i = 0; i < MAX_ANIM; i++) {
      this._a_node[i] = null;
      this._a_on[i] = 0;
    }
    this._a_live = 0;
    this._pill = null;
    this._pill_on = false;
    this._pill_second = 0.0;
    this._open_t = -1.0;
    this._release_t = -1.0;
    this._land_until = -1.0;
    this._rw_on = false;
    this._reveal_frames = -1;
    this._abort_reveal();
  }


  _on_gave_up(_t = null) {
    if (this._clock - this._lost_t >= LOST_CALM_S) {
      Sfx.play('angry', 0.0);
    }
    this._lost_t = this._clock;
  }


  // ================================================================ spend flight (W2-FX, C3.3)
  // Every purchase (Game.spend): the notes fly from the cash icon to what was
  // bought (see the class doc). Big purchases time the arrival juice to the
  // landing and watch the HUD rate for the "+X/min" float.
  _on_cash_spent(amount, what) {
    const aim_press = this._covered() || this._popup_open() || what === 'renovate' || what.begins_with('move:');
    let to = Vector2.INF;
    if (!aim_press) {
      const wp = this._spend_world_point(what);
      if (wp.is_finite()) {
        const p = Fx.screen_point(wp);
        if (Fx.on_screen(p, SPEND_EDGE_PX)) {
          to = p;
        }
      }
    }
    if (!to.is_finite()) {
      to = Fx.press_point();
    }
    const eta = Fx.spend_stream_eta(to, amount, what);
    const big = Fx.spend_is_big(what);
    if (big && eta >= 0.0 && !aim_press) {
      this._land_until = maxf(this._land_until, this._clock + minf(eta, LAND_MAX_S));
    }
    if (big && what !== 'renovate' && !what.begins_with('move:')) {
      this._rate_watch(what);
    }
  }


  // The world point a purchase lands on (Vector3.INF = none: the pressed
  // button). Read when Game.cash_spent fires, i.e. after the deduction and
  // before the purchase is applied, so counts are still the old ones and the
  // new cook / cashier / waiter / table index is the count itself.
  _spend_world_point(what) {
    const c = what.find(':');
    const head = c < 0 ? what : what.substr(0, c);
    const arg = c < 0 ? '' : what.substr(c + 1);
    switch (head) {
      case 'level': case 'speed': case 'build':
        if (Layout3.STATION_IDS.has(arg)) {
          return Layout3.station_pos(arg).add(new Vector3(0.0, head === 'build' ? 0.8 : 1.0, 0.0));
        }
        break;
      case 'hire':
        if (Layout3.STATION_IDS.has(arg)) {
          const k = clampi(Game.station_employees(arg), 0, Layout3.MAX_STATION_STAFF - 1);
          return Layout3.station_staff(arg, k).add(new Vector3(0.0, 1.1, 0.0));
        }
        break;
      case 'galla_hire':
        return Layout3.galla_desk(Game.galla_count()).add(new Vector3(0.0, 0.9, 0.0));
      case 'galla_up':
        if (arg.is_valid_int()) {
          return Layout3.galla_desk(int(arg)).add(new Vector3(0.0, 0.9, 0.0));
        }
        break;
      case 'waiter_hire':
        return Layout3.waiter_home(Game.waiter_count()).add(new Vector3(0.0, 1.2, 0.0));
      case 'waiter_up':
        if (arg.is_valid_int()) {
          const w = this._waiter(int(arg));
          if (w !== null) {
            return w.global_position.add(new Vector3(0.0, 1.2, 0.0));
          }
          return Layout3.waiter_home(int(arg)).add(new Vector3(0.0, 1.2, 0.0));
        }
        break;
      case 'table':
        return Layout3.table_pos(Game.table_count()).add(new Vector3(0.0, 0.6, 0.0));
      case 'signboard':
        return Layout3.HOARDING.add(new Vector3(0.0, 2.2, 0.0));
      case 'renovate':
        return Layout3.HALL_CENTER.add(new Vector3(0.0, 1.0, 0.0));
    }
    return Vector3.INF;
  }


  // Seconds until the current spend stream lands (0 = none flying).
  _land_delay() {
    return clampf(this._land_until - this._clock, 0.0, LAND_MAX_S);
  }


  // "+X/min": a purchase opens (or extends) the watch; its baseline is the rate
  // before the purchase is applied.
  _rate_watch(what) {
    this._rw_what = what;
    if (this._rw_on) {
      this._rw_t0 = this._clock;
      return;
    }
    this._rw_on = true;
    this._rw_base = Game.rate_per_min();
    this._rw_t0 = this._clock;
    this._rw_rise = -1.0;
    this._rw_poll = 0.0;
  }


  _tick_rate_watch(delta) {
    this._rw_poll -= delta;
    if (this._rw_poll > 0.0) {
      return;
    }
    this._rw_poll = RATE_POLL_S;
    const r = Game.rate_per_min();
    const el = this._clock - this._rw_t0;
    if (this._rw_rise < 0.0) {
      if (r > this._rw_base * (1.0 + RATE_RISE_REL) + 0.0001) {
        this._rw_rise = this._clock;
      } else if (el > RATE_WATCH_S) {
        this._rw_on = false;
        if (Fx.debug_log) {
          print(fmt('[fx] rate float: none (%s, no rise within %.1f s)', this._rw_what, RATE_WATCH_S));
        }
      }
      return;
    }
    if (this._clock - this._rw_rise >= RATE_SETTLE_S || el >= RATE_WATCH_S + RATE_SETTLE_S) {
      this._rw_on = false;
      this._rate_float(r - this._rw_base, this._rw_rise - this._rw_t0);
    }
  }


  _rate_float(gain, rise_after) {
    if (gain <= 0.0) {
      return;
    }
    const text = UiKit.t('+{money}/min').format({ money: Fmt.money(gain) });
    const r = Fx.money_pill_rect();
    let shown = false;
    if (r.has_area()) {
      shown = Fx.float_text(text, new Vector2(r.position.x + r.size.x * 0.5, r.end.y + RATE_FLOAT_DY), UiKit.GAIN_LIGHT);
    }
    if (Fx.debug_log) {
      print(fmt('[fx] rate float %s after %.2f s (%s)%s', text, maxf(rise_after, 0.0), this._rw_what, shown ? '' : ' not shown'));
    }
  }


  // ================================================================ tray and signboard (W2-FX)
  // C3.4: a waiter reached a tray level. Bought in STAFF: after it closes.
  // W2-FIX-fx: a waiter off screen while another camera show runs (or the
  // camera moves) waits for it to end, then gets his own fly (_tray_fx).
  _on_waiter_tray_changed(index, orders) {
    if (orders <= 1) {
      return;
    }
    if (this._covered() || this._tray_wait(index)) {
      this._hold({ kind: 'tray', nodes: [], index: index, orders: orders });
      return;
    }
    this._tray_fx(index, orders);
  }


  // The waiter's head point on screen (INF when there is no such waiter).
  _tray_head(index) {
    const w = this._waiter(index);
    if (w === null) {
      return Vector2.INF;
    }
    return Fx.screen_point(w.global_position.add(new Vector3(0.0, 1.9, 0.0)));
  }


  // A held tray moment waits while its waiter is off screen and the camera is
  // busy with something else (a show, an open sheet or dialogue, a drag).
  _tray_wait(index) {
    if (this._waiter(index) === null || Fx.on_screen(this._tray_head(index), TRAY_EDGE_PX)) {
      return false;
    }
    return this._camera_moving() || this._show_busy();
  }


  // The moment over the waiter: a bounce, floor rings, sparkles and "BIGGER
  // TRAY!" over his head. Off screen (W2-FIX-fx): the camera flies to him and
  // the moment plays when it arrives (_tick_later "tray", may_fly false); when
  // no fly is allowed, the label rises at the nearest screen edge instead.
  _tray_fx(index, orders, may_fly = true) {
    const w = this._waiter(index);
    if (w === null) {
      return;
    }
    const feet = w.global_position;
    let head = Fx.screen_point(feet.add(new Vector3(0.0, 1.9, 0.0)));
    const seen = Fx.on_screen(head, TRAY_EDGE_PX);
    if (!seen && may_fly && this._tray_fly(feet)) {
      this._later.append([this._clock + TRAY_FX_AT, 'tray', index, orders]);
      if (Fx.debug_log) {
        print(fmt('[fx] tray %d orders %d: off screen, the camera flies to him', index, orders));
      }
      return;
    }
    let where = '';
    if (seen) {
      this._start_anim(w, 0, 0.0, 1.2);
      const f = Fx.screen_point(new Vector3(feet.x, 0.05, feet.z));
      if (f.is_finite() && this.rings !== null) {
        const k = Fx.world_px_scale();
        this.rings.emit(f, 30.0 * k, 130.0 * k, 4.0 * Fx.ui_scale(), GOLD, 0.45, 0.9, 0.0,
          FxRingPool.EASE_OUT_CUBIC, 0.0, 0.0, TAU, 0.0, 0.0, 0.5);
        this.rings.emit(f, 20.0 * k, 90.0 * k, 3.0 * Fx.ui_scale(), Color.WHITE, 0.35, 0.8, 0.0,
          FxRingPool.EASE_OUT_CUBIC, 0.08, 0.0, TAU, 0.0, 0.0, 0.5);
      }
      this._sparkles_at(feet.add(new Vector3(0.0, 1.3, 0.0)), this._low() ? 6 : 10, 50.0, GOLD, 0.55, 60.0, 1.4);
    } else {
      head = this._tray_edge_point(head);
      where = ' (off screen: at the screen edge)';
    }
    const shown = Fx.float_text(UiKit.t('BIGGER TRAY!'), head, UiKit.MARIGOLD);
    Sfx.play('marker_pop');
    if (Fx.debug_log) {
      print(fmt('[fx] tray %d orders %d: BIGGER TRAY!%s%s', index, orders, where, shown ? '' : ' not shown'));
    }
  }


  // Flies the camera to an off-screen waiter and back (by name, like the
  // signboard). False when no fly is allowed: no rig, the tutorial runs,
  // another show or panel holds the camera, or a tray fly ran within
  // TRAY_FLY_GAP_S.
  _tray_fly(feet) {
    const rig = Refs.camera;
    if (!is_instance_valid(rig) || !rig.has_method('fly_to_and_return')) {
      return false;
    }
    if (this._director_active() || this._show_busy() || Refs.clock - this._tray_fly_t < TRAY_FLY_GAP_S) {
      return false;
    }
    this._tray_fly_t = Refs.clock;
    rig.call('fly_to_and_return', new Vector3(feet.x, 0.0, feet.z), -1.0, TRAY_HOLD_S);
    return true;
  }


  // The off-screen head point pulled onto the screen: TRAY_EDGE_INSET px in
  // from the side edges and inside the middle band of the height (an
  // unprojectable point uses the screen centre).
  _tray_edge_point(head) {
    const vs = this.is_inside_tree() ? this.get_viewport().get_visible_rect().size : new Vector2(720.0, 1280.0);
    const p = head.is_finite() ? head : vs.mul(0.5);
    const inset = minf(TRAY_EDGE_INSET, vs.x * 0.5);
    return new Vector2(clampf(p.x, inset, vs.x - inset), clampf(p.y, vs.y * TRAY_EDGE_BAND.x, vs.y * TRAY_EDGE_BAND.y));
  }


  // C5.3: a signboard level up flies the camera to the hoarding and back, with
  // sparkles there when the fly arrives. Bought in BUILD (it covers the world):
  // the fly and the sparkles wait until the panel has closed. W2-FIX-fx: they
  // also wait while another camera show runs (W2-ROOT's fly to a new table or
  // waiter, a Munshi-ji note) or a sheet, card, popup or dialogue is open
  // (_show_busy), so the fly never cuts into either; see _tick_held.
  _on_signboard_changed(level) {
    const up = level > this._sign_level;
    this._sign_level = level;
    if (!up) {
      return;
    }
    const held = this._covered() || this._show_busy();
    if (held) {
      this._hold({ kind: 'signboard', nodes: [] });
    } else {
      this._sign_fly();
    }
    if (Fx.debug_log) {
      print(fmt('[fx] signboard %d: fly to the hoarding%s', level,
        held ? (this._covered() ? ' (after the panel closes)' : ' (after the camera show)') : ''));
    }
  }


  _sign_fly() {
    const rig = Refs.camera;
    if (is_instance_valid(rig) && rig.has_method('fly_to_and_return')) {
      rig.call('fly_to_and_return', Layout3.hoarding_view(), -1.0, SIGN_HOLD_S);
    }
    this._later.append([this._clock + SIGN_SPARKLE_AT, 'sign', Layout3.HOARDING]);
    if (Fx.debug_log) {
      print('[fx] signboard fly starts');
    }
  }


  _sign_burst() {
    const top = Layout3.HOARDING.add(new Vector3(0.0, 2.2, 0.0));
    this._sparkles_at(top, this._low() ? 6 : 12, 90.0, GOLD, 0.6, 70.0, 1.6);
    const p = Fx.screen_point(top);
    if (p.is_finite() && this.rings !== null) {
      const k = Fx.world_px_scale();
      this.rings.emit(p, 30.0 * k, 170.0 * k, 4.0 * Fx.ui_scale(), GOLD, 0.45, 0.9, 0.0, FxRingPool.EASE_OUT_CUBIC);
    }
    Sfx.play('marker_pop');
  }


  // ================================================================ promotion reveal (W2-FX, C6.1 / C6.3)
  // Waits until this scene's Sim and camera are in the tree and running, plus
  // REVEAL_FRAMES frames, then takes Game's one-shot reveal. A scene that is
  // about to reload (a promotion since its Sim was hooked, or main3 disabled
  // it) never takes it: the reveal belongs to the next scene.
  _tick_reveal_wait() {
    if (this._promo_pending) {
      const cs = this.get_tree().current_scene;
      if (cs !== null && cs.get_instance_id() !== this._promo_scene) {
        this._promo_pending = false;   // the reloaded scene
      } else if (this._clock - this._promo_t < PROMO_RELOAD_MAX_S) {
        return;
      } else {
        this._promo_pending = false;   // no reload came (a build without the reload hook)
      }
    }
    if (!is_instance_valid(this._sim) || !this._sim.is_inside_tree() || !this._sim.can_process()) {
      return;
    }
    const rig = Refs.camera;
    if (!is_instance_valid(rig) || !rig.is_inside_tree() || !rig.can_process()) {
      return;
    }
    if (this._reveal_frames > 0) {
      this._reveal_frames -= 1;
      return;
    }
    this._reveal_frames = -1;
    const kind = Game.take_promo_reveal();
    if (kind !== '') {
      this._start_reveal(kind, rig);
    }
  }


  _start_reveal(kind, rig) {
    if (OS.is_debug_build()) {
      print(fmt('[fx] reveal %s', kind));
    }
    this._rv_kind = kind;
    this._rv_rig = rig;
    this._rv_t = this._clock;
    Fx.reveal_started.emit(kind);
    this._rv_pause = 0.0;
    this._rv_refs_t = Refs.clock;
    this._rv_phase = 0;
    this._rv_moved = '';
    this._rv_burst = false;
    const o = rig;
    if (o.has_signal('returned') && !o.is_connected('returned', this.cb('_on_rig_returned'))) {
      o.connect('returned', this.cb('_on_rig_returned'));
    }
    if (o.has_signal('move_finished') && !o.is_connected('move_finished', this.cb('_on_rig_moved'))) {
      o.connect('move_finished', this.cb('_on_rig_moved'));
    }
    switch (kind) {
      case 'renovation': {
        // W3-FIX-look: on a phone taller than 16:9 the hall needs a wider
        // view (Layout3.hall_view_mult); the return restores the zoom.
        const hm = Layout3.hall_view_mult();
        let size = -1.0;
        if (hm > 1.0) {
          size = maxf(float(o.call('get_size_mult')), CameraRig.GAME * hm);
        }
        o.call('fly_to_and_return', Layout3.hall_view(), size, RENO_HOLD_S);
        break;
      }
      case 'move':
        this._rv_home = o.call('target_point');
        this._rv_mult = float(o.call('get_size_mult'));
        o.call('transfer_to', MOVE_PAN_POINT, -1.0, MOVE_PAN_S);
        break;
      case 'shack': case 'dhaba':
        // Dhaba growth step 3: the new stage opens with a burst over the floor.
        this._reveal_burst(new Vector3(4.5, 1.6, 4.5));
        this._finish_reveal('stage');
        break;
      default:
        this._finish_reveal('unknown kind');
        break;
    }
  }


  _tick_reveal(delta) {
    if (!is_instance_valid(this._rv_rig)) {
      this._abort_reveal();
      return;
    }
    const o = this._rv_rig;
    // W2-FIX-fx: while a panel, popup or dialogue is open the rig pauses the
    // renovation's hold at the hall (CameraRig._update_return); the safety
    // timeout pauses with it, so reveal_finished waits for the camera to come
    // home (or for returned(false) when the player takes the camera).
    if (this._rv_kind === 'renovation' && this._ui_blocking() && o.has_method('has_pending_return')
        && bool(o.call('has_pending_return'))) {
      this._rv_pause += delta;
    }
    if (this._clock - this._rv_t - this._rv_pause > REVEAL_TIMEOUT_S) {
      this._finish_reveal('timeout');
      return;
    }
    if (this._rv_kind === 'renovation') {
      if (!this._rv_burst && this._clock - this._rv_t >= RENO_BURST_AT) {
        this._rv_burst = true;
        this._reveal_burst(Layout3.HALL_CENTER.add(new Vector3(0.0, 1.2, 0.0)));
      }
      return;   // ends on the rig's returned signal
    }
    const mode = str(o.call('mode_name'));
    switch (this._rv_phase) {
      case 0:   // panning out over the street
        if (this._rv_moved === 'transfer') {
          this._rv_moved = '';
          this._rv_phase = 1;
          this._rv_t2 = this._clock;
          let at = Layout3.MILESTONE_LABEL;
          if (!Fx.on_screen(Fx.screen_point(at), SPEND_EDGE_PX)) {
            const tp = o.call('target_point');
            at = tp.add(new Vector3(0.0, 1.0, 0.0));
          }
          this._reveal_burst(at);
        } else if (mode !== 'transfer') {
          this._finish_reveal('player moved');   // the player took the camera
        }
        break;
      case 1:   // holding over the street
        if (mode !== 'free' || bool(o.call('user_moved_since', this._rv_refs_t))) {
          this._finish_reveal('player moved');
        } else if (this._clock - this._rv_t2 >= MOVE_HOLD_S) {
          this._rv_phase = 2;
          this._rv_moved = '';
          o.call('transfer_to', this._rv_home, this._rv_mult, MOVE_BACK_S);
        }
        break;
      case 2:   // panning back home
        if (this._rv_moved === 'transfer') {
          this._finish_reveal('camera home');
        } else if (mode !== 'transfer') {
          this._finish_reveal('player moved');
        }
        break;
    }
  }


  _on_rig_returned(came_back) {
    if (this._rv_kind === 'renovation') {
      this._finish_reveal(came_back ? 'camera home' : 'cancelled');
    }
  }


  _on_rig_moved(mode) {
    if (this._rv_kind !== '') {
      this._rv_moved = mode;
    }
  }


  // Confetti, rings and a glow over a revealed place.
  _reveal_burst(world_pos) {
    this._celebrate(world_pos);
    this._sparkles_at(world_pos, this._low() ? 6 : 12, 90.0, GOLD, 0.6, 70.0, 1.6);
    Sfx.play('build_done');
  }


  // The reveal ended (camera home, the player took it, or the timeout).
  _finish_reveal(why = '') {
    const k = this._rv_kind;
    this._disconnect_rig();
    this._rv_kind = '';
    this._rv_rig = null;
    if (k === '') {
      return;
    }
    if (OS.is_debug_build()) {
      print(fmt('[fx] reveal_finished %s (%s, %.1f s)', k, why, this._clock - this._rv_t));
    }
    Fx.reveal_finished.emit(k);
  }


  // The scene went away mid-reveal: stop without reveal_finished (a new
  // reveal, if any, comes with the next scene).
  _abort_reveal() {
    if (this._rv_kind === '') {
      return;
    }
    this._disconnect_rig();
    if (OS.is_debug_build()) {
      print(fmt('[fx] reveal %s aborted (scene changed)', this._rv_kind));
    }
    this._rv_kind = '';
    this._rv_rig = null;
  }


  _disconnect_rig() {
    if (!is_instance_valid(this._rv_rig)) {
      return;
    }
    const o = this._rv_rig;
    if (o.is_connected('returned', this.cb('_on_rig_returned'))) {
      o.disconnect('returned', this.cb('_on_rig_returned'));
    }
    if (o.is_connected('move_finished', this.cb('_on_rig_moved'))) {
      o.disconnect('move_finished', this.cb('_on_rig_moved'));
    }
  }


  // ================================================================ moments
  // LEVEL UP sound: "upgrade", one COMBO_STEPS step higher per tap while the
  // taps come less than COMBO_WINDOW s apart (the last step repeats).
  _play_upgrade() {
    this._combo_step = this._clock - this._combo_t < COMBO_WINDOW ? this._combo_step + 1 : 0;
    this._combo_t = this._clock;
    const semis = int(COMBO_STEPS[mini(this._combo_step, COMBO_STEPS.size() - 1)]);
    Sfx.play_pitched('upgrade', pow(2.0, float(semis) / 12.0));
  }


  _station_bounce(id, amp) {
    const st = this._station(id);
    if (st === null || bool(st.get('reveal_pending'))) {
      return;
    }
    const prop = st.get('prop');
    if (prop instanceof Node3D) {
      this._start_anim(prop, 0, 0.0, amp);
    }
    let k = 0;
    for (const v of st.get('slots')) {
      const staff = v !== null ? v.get('staff') : null;
      if (staff instanceof Node3D) {
        this._start_anim(staff, 0, 0.05 + 0.04 * float(k), amp * 0.7);
      }
      k += 1;
    }
  }


  _pop_new_cook(id, k) {
    const st = this._station(id);
    if (st === null || bool(st.get('reveal_pending')) || !st.has_method('staff_node')) {
      return;
    }
    const staff = st.call('staff_node', k);
    if (staff instanceof Node3D) {
      if (this._covered()) {
        this._hold({ kind: 'arrive', nodes: [staff] });
      } else {
        this._arrive(staff, this._land_delay());
      }
    }
  }


  // index -1: the newest galla was just hired; else galla `index` got faster.
  _galla_fx(index) {
    if (this._sim === null || !is_instance_valid(this._sim)) {
      return;
    }
    const gl = this._sim.get('gallas');
    if (gl.is_empty()) {
      return;
    }
    if (index < 0) {
      const g = gl[gl.size() - 1];
      const desk = g.get('desk');
      const cashier = g.get('cashier');
      if (this._covered()) {
        this._hold({ kind: 'galla', nodes: [desk, cashier], desk: desk, cashier: cashier });
      } else {
        this._galla_arrive(desk, cashier, this._land_delay());
      }
      return;
    }
    if (index >= gl.size()) {
      return;
    }
    this._play_upgrade();
    const d = gl[index].get('desk');
    if (d instanceof Node3D) {
      this._start_anim(d, 0, 0.0, 0.8);
      this._level_sparkles(d.global_position.add(new Vector3(0.0, 1.0, 0.0)), false);
    }
    const c = gl[index].get('cashier');
    if (c instanceof Node3D) {
      this._start_anim(c, 0, 0.05, 0.6);
    }
  }


  // A new cashier's desk pops in, the cashier a moment later (after `delay`:
  // the spend notes landing).
  _galla_arrive(desk, cashier, delay = 0.0) {
    if (is_instance_valid(desk) && desk instanceof Node3D) {
      this._arrive(desk, delay);
    }
    if (is_instance_valid(cashier) && cashier instanceof Node3D) {
      this._start_anim(cashier, 1, delay + 0.12, 1.0);
    }
  }


  _waiter_arrived(index) {
    const w = this._waiter(index);
    if (w === null) {
      return;
    }
    if (this._covered()) {
      // Hired in STAFF: Sim's own scale-in would play behind the panel;
      // hold him and pop him in (_arrive) once it has closed.
      this._hold({ kind: 'arrive', nodes: [w] });
      return;
    }
    // (Sim scales the new waiter in itself; the dust and sparkles wait for
    // the spend notes to land.)
    const d = this._land_delay();
    if (d > 0.0) {
      this._later.append([this._clock + d, 'arrive', w.global_position]);
    } else {
      this._arrive_fx(w.global_position);
    }
  }


  // A person or prop arrives: pop it in from scale 0 (overshoot), dust ring
  // on the floor, sparkles, "pop". With a delay it stays at scale 0.01 and
  // the dust and sparkles wait too.
  _arrive(n, delay) {
    this._start_anim(n, 1, delay, 1.0);
    if (delay > 0.0) {
      this._later.append([this._clock + delay, 'arrive', n.global_position]);
    } else {
      this._arrive_fx(n.global_position);
    }
  }


  _arrive_fx(pos) {
    this._floor_fx(pos, 0.8);
    this._sparkles_at(pos.add(new Vector3(0.0, 1.2, 0.0)), 6, 40.0, Color.WHITE);
    Sfx.play('hire');
  }


  // Fx.build_fx: the building at `world_pos` appeared (or will, at its reveal).
  build_at(world_pos) {
    const st = this._station_at(world_pos);
    if (st !== null && bool(st.get('reveal_pending'))) {
      this._watch.append([st, world_pos]);
      return;
    }
    if (st !== null) {
      if (this._covered()) {
        // Built in BUILD (the tandoor): pop it in once the panel closes.
        const nodes = [st.get('prop')];
        for (const v of st.get('slots')) {
          nodes.append(v !== null ? v.get('staff') : null);
        }
        this._hold({ kind: 'build', nodes: nodes, station: st, pos: world_pos });
        return;
      }
      this._pop_station(st);
    }
    const d = this._land_delay();
    if (d > 0.0) {
      this._later.append([this._clock + d, 'build', world_pos]);
    } else {
      this._build_burst(world_pos);
    }
  }


  // A station that appears at once (the tandoor): pop it in like a pad
  // station's reveal (prop, then each cook).
  _pop_station(st) {
    const prop = st.get('prop');
    if (prop instanceof Node3D) {
      this._start_anim(prop, 1, 0.0, 1.0);
    }
    let k = 0;
    for (const v of st.get('slots')) {
      const staff = v !== null ? v.get('staff') : null;
      if (staff instanceof Node3D) {
        this._start_anim(staff, 1, 0.12 + 0.08 * float(k), 1.0);
      }
      k += 1;
    }
  }


  // Delayed effects (positions or indices only): the arrival juice after the
  // spend notes land, the signboard sparkles and an off-screen waiter's tray
  // moment ([clock, "tray", index, orders]) after the camera's fly.
  _tick_later() {
    let i = 0;
    while (i < this._later.size()) {
      const e = this._later[i];
      if (this._clock < float(e[0])) {
        i += 1;
        continue;
      }
      this._later.remove_at(i);
      switch (str(e[1])) {
        case 'arrive':
          this._arrive_fx(e[2]);
          break;
        case 'build':
          this._build_burst(e[2]);
          break;
        case 'sign':
          this._sign_burst();
          break;
        case 'tray':
          this._tray_fx(int(e[2]), int(e[3]), false);
          break;
      }
    }
  }


  // ================================================================ behind a panel
  // STAFF, BUILD or the event panel is open: it covers the whole screen (see
  // the class doc).
  _covered() {
    const ui = Refs.ui;
    if (!is_instance_valid(ui)) {
      return false;
    }
    const p = str(ui.get('current_panel'));
    return p === 'daftar' || p === 'event' || p.begins_with('staff:');
  }


  // A popup (25) is open over the world (the spend notes aim at its button).
  _popup_open() {
    const ui = Refs.ui;
    return is_instance_valid(ui) && str(ui.get('current_popup')) !== '';
  }


  // W2-FIX-fx: the camera is not ours to take: another fly_to_and_return is
  // pending (W2-ROOT's fly to a new table or waiter, a Munshi-ji note, a
  // reveal), or a panel, sheet, card, popup or dialogue is open (_ui_blocking).
  // Read by name (CameraRig, UiRoot and DialogueBox through Refs).
  _show_busy() {
    const c = Refs.camera;
    if (is_instance_valid(c) && c.has_method('has_pending_return')
        && bool(c.call('has_pending_return'))) {
      return true;
    }
    return this._ui_blocking();
  }


  // A panel, popup, sheet, quick card, the consent card (UiRoot.is_any_open)
  // or a dialogue box is open: the same test as CameraRig._ui_blocking, which
  // pauses a fly_to_and_return hold.
  _ui_blocking() {
    const ui = Refs.ui;
    if (is_instance_valid(ui) && ui.has_method('is_any_open') && bool(ui.call('is_any_open'))) {
      return true;
    }
    const dlg = Refs.dialogue;
    return is_instance_valid(dlg) && dlg.has_method('is_open') && bool(dlg.call('is_open'));
  }


  // The tutorial's Director is running (it owns the camera).
  _director_active() {
    const d = Refs.director;
    return is_instance_valid(d) && d.has_method('is_active') && bool(d.call('is_active'));
  }


  // Holds an effect until the panel closes: its nodes wait at scale 0.01.
  _hold(e) {
    e['t'] = this._clock;
    for (const n of e['nodes']) {
      if (is_instance_valid(n) && n instanceof Node3D) {
        this._stop_anim(n);
        n.scale = Vector3.ONE.mul(0.01);
      }
    }
    this._held.append(e);
    this._open_t = -1.0;
  }


  // Keeps the held nodes small (Sim's own waiter tween would grow one back),
  // then plays the held effects one by one, PANEL_FX_STAGGER s apart, once the
  // panel has been closed PANEL_FX_DELAY s. A held build also waits for the
  // camera to stop (the tutorial flies to the new tandoor; PANEL_FX_WAIT s at
  // most); a new person does not (he is already at work, so he must not stay
  // invisible while a camera move ends). W2-FIX-fx: the signboard's fly, and an
  // off-screen waiter's tray moment (which flies too), wait with no cap while
  // the camera moves or is busy (_show_busy: another show pending, a sheet,
  // card, popup or dialogue open), so they never cut into another show or take
  // the camera from an open sheet. Both are dropped on Game.promoted.
  _tick_held() {
    for (const e of this._held) {
      for (const n of e['nodes']) {
        if (is_instance_valid(n) && n instanceof Node3D) {
          n.scale = Vector3.ONE.mul(0.01);
        }
      }
    }
    if (this._covered()) {
      this._open_t = -1.0;
      return;
    }
    if (this._open_t < 0.0) {
      this._open_t = this._clock;
    }
    const since = this._clock - this._open_t;
    if (since < PANEL_FX_DELAY || this._clock < this._release_t) {
      return;
    }
    const cam_wait = since < PANEL_FX_DELAY + PANEL_FX_WAIT && this._camera_moving();
    for (let i = 0; i < this._held.size(); i++) {
      const e = this._held[i];
      const kind = str(e['kind']);
      if (this._clock - float(e['t']) < PANEL_FX_MIN_HOLD || (cam_wait && kind === 'build')) {
        continue;
      }
      if (kind === 'signboard' && (this._camera_moving() || this._show_busy())) {
        continue;
      }
      if (kind === 'tray' && this._tray_wait(int(e['index']))) {
        continue;
      }
      this._held.remove_at(i);
      this._release(e);
      this._release_t = this._clock + PANEL_FX_STAGGER;
      return;
    }
  }


  _release(e) {
    switch (str(e['kind'])) {
      case 'arrive': {
        const n = e['nodes'][0];
        if (is_instance_valid(n) && n instanceof Node3D) {
          this._arrive(n, 0.0);
        }
        break;
      }
      case 'galla':
        this._galla_arrive(e['desk'], e['cashier']);
        break;
      case 'build': {
        const st = e['station'];
        if (is_instance_valid(st) && st instanceof Node) {
          this._pop_station(st);
        }
        this._build_burst(e['pos']);
        Sfx.play('pop', 0.03);
        break;
      }
      case 'tray':
        this._tray_fx(int(e['index']), int(e['orders']));
        break;
      case 'signboard':
        this._sign_fly();
        break;
    }
  }


  _camera_moving() {
    const c = Refs.camera;
    return is_instance_valid(c) && c.has_method('is_busy')
        && bool(c.call('is_busy'));
  }


  // Pad stations (lassi, kadai) waiting for their build reveal. W2-FX: the
  // station is read as a Variant and checked before any use (a reload frees
  // it; a typed assignment of a freed node was the gate-1 script error).
  _check_reveals() {
    let i = this._watch.size() - 1;
    while (i >= 0) {
      const e = this._watch[i];
      const st = e[0];
      if (!is_instance_valid(st)) {
        this._watch.remove_at(i);
      } else if (!bool(st.get('reveal_pending'))) {
        this._watch.remove_at(i);
        this._build_burst(e[1]);
      }
      i -= 1;
    }
  }


  _build_burst(world_pos) {
    this._floor_fx(world_pos, 1.5);
    const top = world_pos.add(new Vector3(0.0, 1.0, 0.0));
    const p = Fx.screen_point(top);
    if (!p.is_finite() || this.particles === null) {
      return;
    }
    const k = Fx.world_px_scale();
    if (!this._low()) {
      this.particles.emit(FxTex.glow(), p, p, 0.35, new Color(1.0, 0.92, 0.6), new Vector2(60.0, 60.0).mul(k),
        new Vector2(220.0, 220.0).mul(k), 0.55, 0.05, FxParticles2D.MOVE_LINEAR);
    }
    this._sparkles_at(top, this._low() ? 6 : 12, 70.0, GOLD, 0.55, 70.0, 1.6);
  }


  // Dust puffs rolling out along the floor + a squashed ring (the floor is
  // seen at the iso angle, so circles on it read as ellipses).
  _floor_fx(world_pos, size) {
    const p = Fx.screen_point(new Vector3(world_pos.x, 0.05, world_pos.z));
    if (!p.is_finite() || this.particles === null) {
      return;
    }
    const k = Fx.world_px_scale() * size;
    const n = int(DUST_COUNT[this._low() ? 1 : 0]);
    const glow = FxTex.glow();
    for (let i = 0; i < n; i++) {
      const a = TAU * (float(i) + randf() * 0.6) / float(n);
      const dir = new Vector2(cos(a), sin(a) * 0.5);
      const d = randf_range(55.0, 85.0) * k;
      const from = p.add(dir.mul(12.0 * k));
      const sz = randf_range(DUST_SIZE.x, DUST_SIZE.y) * k;
      this.particles.emit(glow, from, from.add(dir.mul(d)).add(new Vector2(0.0, -14.0 * k)), randf_range(0.45, 0.6), DUST,
        new Vector2(sz, sz).mul(0.5), new Vector2(sz, sz).mul(DUST_GROW), DUST_ALPHA, 0.04, FxParticles2D.MOVE_OUT_CUBIC,
        0.0, 0.0, 0.0, false, -1.0, 0.0, 0.25);
    }
    if (this.rings !== null) {
      this.rings.emit(p, 20.0 * k, 110.0 * k, 3.0 * Fx.ui_scale(), new Color(1.0, 0.95, 0.85), 0.4, DUST_RING_ALPHA, 0.0,
        FxRingPool.EASE_OUT_CUBIC, 0.0, 0.0, TAU, 0.0, 0.0, 0.5);
    }
  }


  // LEVEL UP / SPEED on a station, galla or waiter: a few sparkles rising
  // from `world_pos` (gold; SPEED cyan), a soft glow and a ring out along the
  // floor. Call after _play_upgrade(): while the taps come fast (held LEVEL
  // UP, combo step > 0) it is lighter: 2 sparkles (LOW 1), no glow, a ring on
  // every RAPID_RING_EVERY-th tap only; the bounce and the rising pitch carry
  // the repeats.
  _level_sparkles(world_pos, speed) {
    const col = speed ? new Color(0.6, 0.95, 1.0) : GOLD;
    const rapid = this._combo_step > 0;
    const n = rapid ? (this._low() ? 1 : 2) : (this._low() ? 4 : 6);
    this._sparkles_at(world_pos.add(new Vector3(0.0, 0.3, 0.0)), n, 40.0, col, 0.5, 55.0, 2.0);
    if (rapid && this._combo_step % RAPID_RING_EVERY !== 0) {
      return;
    }
    const p = Fx.screen_point(world_pos);
    if (p.is_finite() && this.particles !== null && !this._low() && !rapid) {
      const kk = Fx.world_px_scale();
      this.particles.emit(FxTex.glow(), p, p, 0.22, new Color(1.0, 0.95, 0.75), new Vector2(50.0, 50.0).mul(kk),
        new Vector2(150.0, 150.0).mul(kk), 0.55, 0.03, FxParticles2D.MOVE_LINEAR);
    }
    const f = Fx.screen_point(new Vector3(world_pos.x, 0.05, world_pos.z));
    if (f.is_finite() && this.rings !== null) {
      const k = Fx.world_px_scale();
      this.rings.emit(f, 40.0 * k, 120.0 * k, 3.0 * Fx.ui_scale(), col, 0.35, 0.75, 0.0,
        FxRingPool.EASE_OUT_CUBIC, 0.0, 0.0, TAU, 0.0, 0.0, 0.5);
    }
  }


  _sparkles_at(world_pos, count, spread, col, life = 0.4,
      rise = 30.0, size = 1.0) {
    const p = Fx.screen_point(world_pos);
    if (!p.is_finite() || this.particles === null) {
      return;
    }
    const k = Fx.world_px_scale();
    const white = FxTex.white();
    const star = FxTex.star();
    for (let i = 0; i < count; i++) {
      const o = new Vector2(randf_range(-spread, spread), randf_range(-spread * 0.5, spread * 0.4)).mul(k);
      const sz = randf_range(6.0, 10.0) * k * size;
      const star_one = i % 2 === 0;
      const tex = star_one ? star : white;
      const s = new Vector2(sz, sz).mul(star_one ? 2.6 : 1.0);
      // stars white (they read on the light counters), squares in `col`
      this.particles.emit(tex, p.add(o), p.add(o).add(new Vector2(0.0, -rise * k * randf_range(0.7, 1.2))), life * randf_range(0.8, 1.2),
        star_one ? Color.WHITE : col, s, s.mul(0.4), 1.0, 0.0, FxParticles2D.MOVE_OUT, randf() * 0.08,
        randf() * PI * 0.5, 0.0, star_one);
    }
  }


  // Milestone: confetti burst + gold ring + glow over the station.
  _celebrate(world_pos) {
    const p = Fx.screen_point(world_pos);
    if (!p.is_finite() || this.particles === null) {
      return;
    }
    const k = Fx.world_px_scale();
    this.confetti(p, this._low() ? 10 : 22, k);
    if (this.rings !== null) {
      this.rings.emit(p, 30.0 * k, 190.0 * k, 4.0 * Fx.ui_scale(), GOLD, 0.45, 0.9, 0.0, FxRingPool.EASE_OUT_CUBIC);
      this.rings.emit(p, 20.0 * k, 130.0 * k, 3.0 * Fx.ui_scale(), Color.WHITE, 0.35, 0.8, 0.0,
        FxRingPool.EASE_OUT_CUBIC, 0.08);
    }
    if (!this._low()) {
      this.particles.emit(FxTex.glow(), p, p, 0.4, new Color(1.0, 0.85, 0.45), new Vector2(80.0, 80.0).mul(k),
        new Vector2(280.0, 280.0).mul(k), 0.7, 0.05, FxParticles2D.MOVE_LINEAR);
    }
  }


  // Paper confetti (marigold, saffron, rani pink, peacock, white, leaf green):
  // thrown up and out, then falling on an arc while spinning. `k` = px scale.
  confetti(p, count, k, pool = null) {
    const pl = pool !== null ? pool : this.particles;
    if (pl === null) {
      return;
    }
    const white = FxTex.white();
    for (let i = 0; i < count; i++) {
      const a = deg_to_rad(randf_range(-160.0, -20.0));
      const d = randf_range(90.0, 190.0) * k;
      const to = p.add(new Vector2(cos(a), sin(a)).mul(d));
      const w = randf_range(7.0, 11.0) * k;
      const h = w * randf_range(0.45, 0.7);
      const col = CONFETTI[i % CONFETTI.size()];
      const life = randf_range(0.9, 1.25);
      pl.emit(white, p, to, life, col, new Vector2(w, h), new Vector2(w, h).mul(0.85), 1.0, 0.0,
        FxParticles2D.MOVE_OUT_CUBIC, randf() * 0.06, randf() * TAU, randf_range(-9.0, 9.0), false, -1.0,
        360.0 * k, 0.6);
    }
  }


  // ================================================================ seats full
  _tick_pill(delta) {
    if (this._pill === null || !is_instance_valid(this._pill)) {
      this._pill = null;
      const ui = Refs.ui;
      if (!is_instance_valid(ui)) {
        return;
      }
      const v = ui.get('seats_pill');
      if (!is_instance_valid(v) || !(v instanceof Control)) {
        return;
      }
      this._pill = v;
    }
    const c = this._pill;
    const on = c.visible && c.is_visible_in_tree() && c.modulate.a > 0.5;
    if (this._pill_second > 0.0) {
      this._pill_second -= delta;
      if (this._pill_second <= 0.0 && on) {
        this._pill_pulse(c, false);
      }
    }
    if (on && !this._pill_on) {
      this._pill_t = 0.0;
      this._pill_pulse(c, true);
    } else if (on) {
      this._pill_t += delta;
      if (this._pill_t >= PILL_PULSE_S) {
        this._pill_t = 0.0;
        this._pill_pulse(c, false);
      }
    }
    this._pill_on = on;
  }


  // A pill-shaped halo grows out of the pill's outline and fades (the J5
  // button halo, drawn by the pooled UiJuice of the pill's own layer, so it
  // shows above the pill). The first show adds a second, later halo.
  _pill_pulse(c, first) {
    const j = UiKit.juice_for(c);
    if (j === null) {
      return;
    }
    const r = c.get_global_rect();
    // The pill body without its pointer (SeatsFullPill: H over H + PTR).
    const body = new Rect2(r.position, new Vector2(r.size.x, r.size.y * SeatsFullPill.H / (SeatsFullPill.H + SeatsFullPill.PTR)));
    j.rring(body, body.size.y * 0.5, 1.4, 0.75, 3.0, PILL_HALO);
    if (first) {
      this._pill_second = PILL_SECOND_S;
    }
  }


  // ================================================================ scale animation
  _start_anim(n, kind, delay, amp) {
    if (n === null || !is_instance_valid(n)) {
      return;
    }
    let slot = -1;
    for (let i = 0; i < MAX_ANIM; i++) {
      if (this._a_on[i] === 1 && is_instance_valid(this._a_node[i]) && this._a_node[i] === n) {
        slot = i;
        break;
      }
    }
    if (slot >= 0) {
      // A pop-in that is still running stays a pop-in (no bounce on top).
      if (this._a_kind[slot] === 1 && kind === 0) {
        return;
      }
    } else {
      for (let i = 0; i < MAX_ANIM; i++) {
        if (this._a_on[i] === 0) {
          slot = i;
          this._a_on[i] = 1;
          this._a_live += 1;
          break;
        }
      }
    }
    if (slot < 0) {
      return;
    }
    this._a_node[slot] = n;
    this._a_kind[slot] = kind;
    this._a_t[slot] = 0.0;
    this._a_delay[slot] = delay;
    this._a_amp[slot] = amp;
    if (kind === 1) {
      n.scale = Vector3.ONE.mul(0.01);
    }
  }


  // Drops `n`'s running scale animation (it is about to be held).
  _stop_anim(n) {
    for (let i = 0; i < MAX_ANIM; i++) {
      if (this._a_on[i] === 1 && is_instance_valid(this._a_node[i]) && this._a_node[i] === n) {
        this._slot_off(i);
      }
    }
  }


  _slot_off(i) {
    this._a_node[i] = null;
    this._a_on[i] = 0;
    this._a_live = maxi(0, this._a_live - 1);
  }


  _animate(delta) {
    for (let i = 0; i < MAX_ANIM; i++) {
      if (this._a_on[i] === 0) {
        continue;
      }
      const v = this._a_node[i];
      if (!is_instance_valid(v)) {
        this._slot_off(i);
        continue;
      }
      const n = v;
      this._a_t[i] += delta;
      const t = this._a_t[i] - this._a_delay[i];
      if (t < 0.0) {
        continue;
      }
      const dur = this._a_kind[i] === 1 ? POP_S : BOUNCE_S;
      if (t >= dur) {
        n.scale = Vector3.ONE;
        this._slot_off(i);
        continue;
      }
      const u = t / dur;
      if (this._a_kind[i] === 1) {
        const s = maxf(0.01, FxMath.out_back(u));
        n.scale = new Vector3(s, s, s);
      } else {
        // squash (0..0.2), stretch (..0.5), settle: a damped spring on y,
        // x/z move half as much the other way (volume-ish).
        const a = 0.14 * this._a_amp[i];
        const y = -sin(u * TAU * 1.25) * exp(-3.2 * u) * a;
        n.scale = new Vector3(1.0 - y * 0.5, 1.0 + y, 1.0 - y * 0.5);
      }
    }
  }


  // ================================================================ lookups
  _station(id) {
    if (this._sim === null || !is_instance_valid(this._sim)) {
      return null;
    }
    const d = this._sim.get('stations');
    const st = dget(d, id, null);
    return is_instance_valid(st) && st instanceof Node ? st : null;
  }


  _station_at(world_pos) {
    if (this._sim === null || !is_instance_valid(this._sim)) {
      return null;
    }
    const d = this._sim.get('stations');
    for (const id of dkeys(d)) {
      if (new Vector2(Layout3.station_pos(id).x - world_pos.x, Layout3.station_pos(id).z - world_pos.z).length() < 0.1) {  // lint-ok: str-length (Vector2.length())
        const st = d[id];
        return is_instance_valid(st) && st instanceof Node ? st : null;
      }
    }
    return null;
  }


  _waiter(index) {
    if (this._sim === null || !is_instance_valid(this._sim)) {
      return null;
    }
    const ws = this._sim.get('waiters');
    if (index < 0 || index >= ws.size()) {
      return null;
    }
    const w = ws[index];
    return is_instance_valid(w) && w instanceof Node3D ? w : null;
  }
}

export default WorldJuice;
