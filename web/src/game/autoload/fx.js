// Port of scripts/autoload/fx.gd @ 4d42830 (Godot 4.7.2). Keep in step.
//
// Fx autoload (v0.3): every particle / juice effect from spec section 6 that
// the FX module owns. Gameplay and UI code only call the public API below;
// everything is pooled and animated by hand (no per-frame allocation).
//
// Layering (spec 6):
// - 3D (always under every CanvasLayer): sale bills (J1), sale numbers (J3),
//   radial timers (J4), target marker (J10).
// - CanvasLayer 5  "under HUD": 2D bits of the sale burst (J2 glow, flash,
//   sparkles, bill trail, streak) and the sale-number twinkles, so sale FX
//   render under the HUD (10) and under panels (20), as in the reference.
// - CanvasLayer 15 "screen": reward stream (J12), gem reveal (J11).
// - CanvasLayer 28 "top": tap ripples (J8) and build rings, above panels (20)
//   and popups (25), below the dialogue / tutorial (30).
// J6 shine and J7 glint are added as children of the control they decorate.
//
// Coordinates: screen positions are viewport (canvas) px, the same space as
// Camera3D.unproject_position() and Control.get_global_transform_with_canvas().
// Reference-px sizes from the spec are converted with ui_scale() (UI, width
// based, 720 / 576 = 1.25) or world_px_scale() (world-anchored effects,
// height based and including the current camera zoom).
//
// Sounds played here: sale_chime + bill_whoosh (cash_burst), marker_pop
// (marker_show), claim + reward_count per payload chunk (reward_burst),
// build_done (build_fx). UI plays button_thunk, the dialogue plays typewriter.
//
// Feel sprint (2026-10-26), two children made here:
// - WorldJuice (scripts/v3/fx/world_juice.gd): the world answers purchases
//   from Game / Sim signals: station bounce + sparkles + rising "upgrade"
//   pitch on LEVEL UP, a confetti burst on a milestone level, staff popping
//   in on a hire, dust + reveal sparkles on a build, a gentle pulse on the
//   "Seats full!" pill. Draws on the under-HUD layer (5).
// - Haptics (scripts/v3/core/haptics.gd): vibration on purchases, claims,
//   builds and dish unlocks (Settings > VIBRATION).
// confetti() is the paper burst the NEW ON THE MENU card uses.
//
// Core and feel (W2-FX, build plan C3.3 / 2.3):
// - spend_stream(): the spend flight. Paper notes fly from the HUD cash icon
//   to what was bought: 6 notes ("big": hires, tables, builds, the
//   signboard, a renovation, a move) or 1 note ("small": LEVEL UP, SPEED,
//   waiter and cashier level-ups). Throttled: one big stream per 0.25 s (the
//   next ones wait in a short queue), one small note per 0.5 s (hold-to-
//   repeat drops the rest); half the notes on LOW; nothing is drawn in a
//   headless run (logged only). WorldJuice calls it on Game.cash_spent and
//   picks the target (the world point, or the pressed button while a full
//   panel covers the world).
// - debug_log (main3 --fx-log): prints "[fx] spend_stream <what> notes <n>".
// - reveal_finished(kind): WorldJuice's promotion reveal after the scene
//   reload ("renovation" | "move") has ended and the camera is home.
import {
  Node, Node3D, Node2D, CanvasLayer, Camera3D, Control, Range, Sprite2D, Tween, Vector2, Vector3, Color, Rect2,
  DisplayServer, Time, InputEventScreenTouch, InputEventMouseButton, MOUSE_BUTTON_LEFT, PI, TAU, print, fmt,
  is_instance_valid, is_num, eq, str, float, int, maxi, maxf, clampf, randf, randf_range, randi_range,
} from '../../gd/index.js';
import { Sfx, Refs } from '../autoload.js';
import { Fmt } from '../v3/core/fmt.js';
import { GfxQuality } from '../v3/core/gfx_quality.js';
import { Haptics } from '../v3/core/haptics.js';
import { FxParticles2D } from '../v3/fx/fx_particles_2d.js';
import { FxRingPool } from '../v3/fx/fx_ring_pool.js';
import { RewardBurst } from '../v3/fx/reward_burst.js';
import { CashBurst } from '../v3/fx/cash_burst.js';
import { SaleNumbers } from '../v3/fx/sale_numbers.js';
import { TargetMarker } from '../v3/fx/target_marker.js';
import { RadialTimer } from '../v3/fx/radial_timer.js';
import { FxShine } from '../v3/fx/fx_shine.js';
import { FxTex } from '../v3/fx/fx_tex.js';
import { WorldJuice } from '../v3/fx/world_juice.js';
import { SpendStream } from '../v3/fx/spend_stream.js';

const CHAR_H = 1.0;
// Gameplay ortho size (CameraRig.S_GAME_DEFAULT), used when Refs.camera is
// not available to read `s_game` from.
const GAME_CAM_SIZE = 9.2;
const REF_W = 576.0;
const REF_H = 1248.0;
// Burst origin height (chest) above a floor-level world position.
const CHEST = 0.6;
const LAYER_UNDER_HUD = 5;
const LAYER_SCREEN = 15;
const LAYER_TOP = 28;
// HUD cash icon in reference px, used until Hud.anchor("money_pill") exists.
const HUD_CASH_REF = new Vector2(40.0, 105.0);
// J1 notes on top of world_fx_scale(): measured ~150 px wide at gameplay zoom
// in the reference (review 2026-10-19), the spec's 110 px reads as confetti.
const BILL_SIZE_MULT = 1.4;

// C3.3 spend flight: notes per tier (LOW: half, at least 1), the throttle
// gaps, the longest wait queue of big streams, and the longest flight of one
// note. The world's arrival juice waits for the LAST note of a stream to land
// (W2-FIX-fx: note k leaves STAGGER x k after the first, and the stream's
// last note flies the full SPEND_LAND_S, so a 6-note stream lands at
// 0.15 + 0.35 = 0.50 s, a LOW 3-note one at 0.41 s; see spend_stream_eta).
const SPEND_BIG_NOTES = 6;
const SPEND_SMALL_NOTES = 1;
const SPEND_BIG_GAP = 0.25;
const SPEND_SMALL_GAP = 0.5;
const SPEND_QUEUE_MAX = 3;
// `what` values (build plan 2.4) that fly the big stream; anything else is small.
const SPEND_BIG_EXACT = ['waiter_hire', 'galla_hire', 'table', 'signboard', 'renovate'];
const SPEND_BIG_PREFIX = ['hire:', 'staff_hire:', 'build:', 'move:'];
// A pointer press older than this (ms) is not "the pressed button".
const PRESS_MAX_AGE_MS = 2000;

export class FxAutoload extends Node {
  static CHAR_H = CHAR_H;
  static GAME_CAM_SIZE = GAME_CAM_SIZE;
  static REF_W = REF_W;
  static REF_H = REF_H;
  static CHEST = CHEST;
  static LAYER_UNDER_HUD = LAYER_UNDER_HUD;
  static LAYER_SCREEN = LAYER_SCREEN;
  static LAYER_TOP = LAYER_TOP;
  static HUD_CASH_REF = HUD_CASH_REF;
  static BILL_SIZE_MULT = BILL_SIZE_MULT;
  static get WorldJuiceScript() { return WorldJuice; }
  static get HapticsScript() { return Haptics; }
  static get GQ() { return GfxQuality; }
  static get SpendStreamScript() { return SpendStream; }
  static SPEND_BIG_NOTES = SPEND_BIG_NOTES;
  static SPEND_SMALL_NOTES = SPEND_SMALL_NOTES;
  static SPEND_BIG_GAP = SPEND_BIG_GAP;
  static SPEND_SMALL_GAP = SPEND_SMALL_GAP;
  static SPEND_QUEUE_MAX = SPEND_QUEUE_MAX;
  static get SPEND_LAND_S() { return SpendStream.FLY_MAX; }
  static SPEND_BIG_EXACT = SPEND_BIG_EXACT;
  static SPEND_BIG_PREFIX = SPEND_BIG_PREFIX;
  static PRESS_MAX_AGE_MS = PRESS_MAX_AGE_MS;

  // --fx-log (main3, by name): log every spend stream.
  debug_log = false;
  // Tests only: draw spend notes in a headless run, and skip the throttle.
  debug_spend_draw = false;
  debug_spend_unthrottled = false;

  _under = null;
  _screen = null;
  _top = null;
  _p_under = null;
  _streaks = null;
  _p_screen = null;
  _rings_screen = null;
  _reward = null;
  _p_top = null;
  _rings_top = null;
  _root3d = null;
  _burst = null;
  _numbers = null;
  _marker = null;
  _rings_under = null;
  _juice = null;
  // Haptics node (request(kind), confirm(), fired counts).
  haptics = null;
  // Spend flight: one stream node on the screen layer and one on the top layer.
  _spend_screen = null;
  _spend_top = null;
  _fx_clock = 0.0;
  _spend_big_next = 0.0;
  _spend_small_next = 0.0;
  // Big streams waiting for their throttle slot: [start_clock, to, n, top].
  _spend_q = [];
  _last_press_pos = Vector2.INF;
  _last_press_ms = -1;
  _headless = false;

  constructor() {
    super();
    //   reward_chunk(amount: float, last: bool)
    //   reward_finished
    // W2-FX: the promotion reveal after a renovation / move reload has ended.
    //   reveal_finished(kind: String)
    // Step 4 (7 Nov): the reveal began (the tutorial's shack beat waits for its end).
    //   reveal_started(kind: String)
    this.add_signals('reward_chunk', 'reward_finished', 'reveal_finished', 'reveal_started');
  }

  _ready() {
    this.process_mode = Node.PROCESS_MODE_ALWAYS;
    this._under = this._layer('FxUnderHud', LAYER_UNDER_HUD);
    this._p_under = new FxParticles2D();
    this._p_under.name = 'Particles';
    this._p_under.max_count = 220;
    this._under.add_child(this._p_under);
    this._streaks = new Node2D();
    this._streaks.name = 'Streaks';
    this._under.add_child(this._streaks);
    this._rings_under = new FxRingPool();
    this._rings_under.name = 'Rings';
    this._under.add_child(this._rings_under);

    this._screen = this._layer('FxScreen', LAYER_SCREEN);
    this._rings_screen = new FxRingPool();
    this._rings_screen.name = 'Rings';
    this._screen.add_child(this._rings_screen);
    this._reward = new RewardBurst();
    this._reward.rings = this._rings_screen;
    this._screen.add_child(this._reward);
    this._p_screen = new FxParticles2D();
    this._p_screen.name = 'Particles';
    this._screen.add_child(this._p_screen);
    this._reward.particles = this._p_screen;
    this._reward.chunk_landed.connect(this.cb('_on_reward_chunk'));
    this._reward.finished.connect(this.cb('_on_reward_finished'));

    this._top = this._layer('FxTop', LAYER_TOP);
    this._rings_top = new FxRingPool();
    this._rings_top.name = 'Rings';
    this._top.add_child(this._rings_top);
    this._p_top = new FxParticles2D();
    this._p_top.name = 'Particles';
    this._p_top.max_count = 80;
    this._top.add_child(this._p_top);
    this._headless = DisplayServer.get_name() === 'headless';
    this._spend_screen = new SpendStream();
    this._spend_screen.name = 'SpendStream';
    this._spend_screen.set('particles', this._p_screen);
    this._spend_screen.set('rings', this._rings_screen);
    this._screen.add_child(this._spend_screen);
    this._spend_top = new SpendStream();
    this._spend_top.name = 'SpendStream';
    this._spend_top.set('particles', this._p_top);
    this._spend_top.set('rings', this._rings_top);
    this._top.add_child(this._spend_top);

    this._root3d = new Node3D();
    this._root3d.name = 'Fx3D';
    this.add_child(this._root3d);
    this._burst = new CashBurst();
    this._burst.particles = this._p_under;
    this._burst.streak_parent = this._streaks;
    this._root3d.add_child(this._burst);
    this._numbers = new SaleNumbers();
    this._numbers.particles = this._p_under;
    this._root3d.add_child(this._numbers);
    this._marker = new TargetMarker();
    this._root3d.add_child(this._marker);
    this._juice = new WorldJuice();
    this._juice.set('particles', this._p_under);
    this._juice.set('rings', this._rings_under);
    this.add_child(this._juice);
    this.haptics = new Haptics();
    this.add_child(this.haptics);
    this.call_deferred('_warm');
  }

  _warm() {
    this._p_under.warm(64);
    this._p_screen.warm(32);
    this._p_top.warm(12);
    this._rings_screen.warm(8);
    this._rings_top.warm(6);
    this._rings_under.warm(4);
    this._reward.warm(24);
    this._burst.warm(12);
    if (!this._headless) {
      this._spend_screen.call('warm', 12);
      this._spend_top.call('warm', 6);
    }
  }

  _process(delta) {
    this._fx_clock += delta;
    if (!this._spend_q.is_empty()) {
      this._tick_spend_queue();
    }
  }

  /** Remembers where the last press went down (the "pressed button" fallback
   *  while UiRoot has no last_press_rect()). Reads only, never consumes. */
  _input(event) {
    if (event instanceof InputEventScreenTouch && event.pressed) {
      this._last_press_pos = event.position;
      this._last_press_ms = Time.get_ticks_msec();
    } else if (event instanceof InputEventMouseButton && event.pressed
        && event.button_index === MOUSE_BUTTON_LEFT) {
      this._last_press_pos = event.position;
      this._last_press_ms = Time.get_ticks_msec();
    }
  }

  // ================================================================ world FX

  /** J1 + J2 (+ sparkle trail, 1-in-5 streak): call in the SAME frame the galla
   *  credits a sale. world_pos = the paying traveller's position; a floor-level
   *  point (y < 0.3) is raised to chest height (0.6 x character height).
   *  Two calls within 0.2 s give two full bursts. */
  cash_burst(world_pos, _amount = 0.0) {
    Sfx.play('sale_chime');
    Sfx.play('bill_whoosh');
    const cam = this._camera();
    if (cam === null) {
      return;
    }
    const chest = this._chest(world_pos);
    if (cam.is_position_behind(chest)) {
      return;
    }
    const o = cam.unproject_position(chest);
    if (!this._near_screen(o, 0.25)) {
      return;
    }
    this._burst.world_mult = this.world_fx_scale() * BILL_SIZE_MULT;
    this._burst.burst(o, this.hud_cash_point(), this.world_px_scale());
  }

  /** J3 floating sale number ("10", "16.30": Fmt.sale, no "+" or currency),
   *  anchored in the world at the burst origin + (0.2h right, 0.9h up). */
  sale_number(world_pos, amount) {
    const cam = this._camera();
    let right = new Vector3(0.7071, 0.0, -0.7071);
    if (cam !== null) {
      right = cam.global_transform.basis.x;
    }
    const at = this._chest(world_pos).add(right.mul(0.2 * 0.643 * CHAR_H)).add(new Vector3(0.0, 0.9 * CHAR_H, 0.0));
    this._numbers.world_mult = this.world_fx_scale();
    this._numbers.spawn(Fmt.sale(amount), at, this.world_px_scale());
  }

  /** J4: a RadialTimer parented to `anchor` (e.g. the staff node, origin at the
   *  feet) at `offset` (default: head top + 0.55 x diameter). Keep it and call
   *  start(service_time) / set_progress(p) / pause(b) / finish() per service. */
  make_radial_timer(anchor, offset = RadialTimer.DEFAULT_OFFSET) {
    const t = new RadialTimer();
    const m = this.world_fx_scale();
    t.size_mult = m;
    if (eq(offset, RadialTimer.DEFAULT_OFFSET)) {
      // Centre ~30 ref px above the head top at gameplay zoom (ref 36.6 s, spec:
      // head top + 0.55 x diameter), after Layout3's 0.18 m nudge toward the
      // counter: 1.05 m head + 0.46 m x the camera scale.
      offset = new Vector3(0.0, 1.05 + 0.46 * m, 0.0);
    }
    t.position = offset;
    if (anchor !== null && is_instance_valid(anchor)) {
      anchor.add_child(t);
    } else {
      this._root3d.add_child(t);
    }
    return t;
  }

  /** J10: pops the saffron marker with its tip at world_pos.y + tip_height.
   *  Pass the target's floor point (e.g. the station position); the default
   *  tip height puts the tip level with the staff member's head. Calling it
   *  again moves and re-pops it. */
  marker_show(world_pos, tip_height = TargetMarker.TIP_HEIGHT) {
    const m = this.world_fx_scale();
    this._marker.scale = new Vector3(m, m, m);
    this._marker.show_at(world_pos, tip_height);
    Sfx.play('marker_pop');
  }

  /** J10 exit: scale to 0 over 0.45 s (ease-in) after `delay` (the reference
   *  waits ~0.5 s after the target opens). */
  marker_hide(delay = 0.0) {
    this._marker.hide_marker(delay);
  }

  marker_visible() {
    return this._marker.is_showing();
  }

  /** J18: the build purchase. Plays the build sound and, if given, fades the
   *  BUILD row's new check box 0.4 -> 1 over 0.1 s with a large J8 ring around
   *  it. Feel sprint: unlike the reference (no reveal FX), the building also
   *  gets a dust puff, a floor ring and rising sparkles when it appears (now,
   *  or at a pad station's reveal after the panel closes): WorldJuice.build_at. */
  build_fx(world_pos, check_control = null, sound = 'build_done') {
    Sfx.play(sound);
    if (this._juice !== null) {
      this._juice.call('build_at', world_pos);
    }
    if (check_control === null || !is_instance_valid(check_control) || !check_control.is_inside_tree()) {
      return;
    }
    check_control.modulate = check_control.modulate.with_a(0.4);
    const tw = check_control.create_tween();
    tw.tween_property(check_control, 'modulate:a', 1.0, 0.1);
    this._big_ring(this.control_center(check_control), this.control_screen_size(check_control));
  }

  // ================================================================ screen FX

  /** J12 (without the 4 big bills): ring of small bills at `from_screen` (pass
   *  Vector2.INF for the default screen-centre spot) that unspools into
   *  `to_hud_anchor` (null = Hud.anchor("money_pill")). `amount` is in reference
   *  money units and is ALREADY credited by Game; `on_chunk` is called as each
   *  payload bill lands with (chunk), (chunk, last) or () depending on its
   *  argument count - use it for the HUD count-up. is_ad adds the offer-badge
   *  glow and the arc swoosh. Also emits reward_chunk / reward_finished. */
  reward_burst(from_screen, to_hud_anchor, amount, on_chunk = null, is_ad = false) {
    const vs = this._view_size();
    let c = from_screen;
    if (!c.is_finite()) {
      c = new Vector2(vs.x * 0.475, vs.y * 0.46);
    }
    let target = to_hud_anchor;
    if (target === null || !is_instance_valid(target)) {
      target = this._hud_anchor('money_pill');
    }
    this._reward.play(c, target, this.hud_cash_point(), amount, on_chunk, is_ad, this.ui_scale());
    Sfx.play('claim');
  }

  reward_playing() {
    return this._reward.is_playing();
  }

  /** C3.3 spend flight: notes fly from the HUD cash icon to `to_screen` (screen
   *  px; not finite = the pressed button, else the screen centre). `what` is
   *  Game.cash_spent's value (build plan 2.4): it picks the tier (6 notes or
   *  1). Throttled per the class doc; nothing is drawn headless. */
  spend_stream(to_screen, amount, what = '') {
    this.spend_stream_eta(to_screen, amount, what);
  }

  /** spend_stream() that returns the seconds until its notes land (-1 when it
   *  was throttled away). WorldJuice times the world's arrival juice with it. */
  spend_stream_eta(to_screen, _amount, what = '') {
    const big = this.spend_is_big(what);
    let n = big ? SPEND_BIG_NOTES : SPEND_SMALL_NOTES;
    if (this.is_low()) {
      n = maxi(1, int(float(n) * 0.5));
    }
    const to = to_screen.is_finite() ? to_screen : this.press_point();
    const free = this.debug_spend_unthrottled;
    let wait = 0.0;
    if (big) {
      if (!free && (this._fx_clock < this._spend_big_next || !this._spend_q.is_empty())) {
        if (this._spend_q.size() >= SPEND_QUEUE_MAX) {
          this._spend_log(what, 0, 'throttled');
          return -1.0;
        }
        wait = maxf(0.0, this._spend_big_next - this._fx_clock);
      }
      if (!free) {
        this._spend_big_next = maxf(this._spend_big_next, this._fx_clock) + SPEND_BIG_GAP;
      }
    } else {
      if (!free && this._fx_clock < this._spend_small_next) {
        this._spend_log(what, 0, 'throttled');
        return -1.0;
      }
      if (!free) {
        this._spend_small_next = this._fx_clock + SPEND_SMALL_GAP;
      }
    }
    const pill = this._pill_showing();
    if (!pill) {
      this._spend_log(what, 0, 'no pill');
      return -1.0;
    }
    // (A queued stream logs like any other: the line is the plan's exact
    // "[fx] spend_stream <what> notes <n>"; only a dropped one gets a note.)
    this._spend_log(what, n, '');
    const top = this._spend_on_top();
    if (wait > 0.0) {
      this._spend_q.append([this._fx_clock + wait, to, n, top, big]);
    } else {
      this._spend_launch(to, n, top, big);
    }
    // The last note leaves STAGGER x (n - 1) after the first and flies FLY_MAX
    // (SpendStream.launch), so every note is down by then (C3.3: the notes
    // land, then the world changes).
    return wait + SpendStream.STAGGER * float(n - 1) + FxAutoload.SPEND_LAND_S;
  }

  /** True for the `what` values that fly the big (6-note) stream. */
  spend_is_big(what) {
    if (SPEND_BIG_EXACT.has(what)) {
      return true;
    }
    for (const p of SPEND_BIG_PREFIX) {
      if (what.begins_with(p)) {
        return true;
      }
    }
    return false;
  }

  /** Notes in flight on both layers (tests). */
  spend_live() {
    return int(this._spend_screen.call('live_count')) + int(this._spend_top.call('live_count'));
  }

  /** The pressed button's centre (UiRoot.last_press_rect() by name, W2-ROOT),
   *  else where the last press went down (within PRESS_MAX_AGE_MS), else the
   *  screen centre. */
  press_point() {
    const ui = Refs.ui;
    if (is_instance_valid(ui) && ui.has_method('last_press_rect')) {
      const r = ui.call('last_press_rect');
      if (r instanceof Rect2 && r.has_area()) {
        return r.get_center();
      }
    }
    if (this._last_press_ms >= 0 && Time.get_ticks_msec() - this._last_press_ms <= PRESS_MAX_AGE_MS && this._last_press_pos.is_finite()) {
      return this._last_press_pos;
    }
    return this._view_size().mul(0.5);
  }

  /** A screen point inside the visible rect, `margin` px in from its edges. */
  on_screen(p, margin = 0.0) {
    if (!p.is_finite()) {
      return false;
    }
    const vs = this._view_size();
    return p.x >= margin && p.y >= margin && p.x <= vs.x - margin && p.y <= vs.y - margin;
  }

  /** The money pill's screen rect; empty while there is no HUD or the pill is
   *  hidden (the "+X/min" float sits under it). */
  money_pill_rect() {
    const c = this._hud_anchor('money_pill');
    if (c === null || !c.is_visible_in_tree()) {
      return new Rect2();
    }
    return c.get_global_rect();
  }

  /** A rising label near `at` (screen px) on the HUD's pill layer
   *  (Hud.show_float, by name); false when there is no HUD. */
  float_text(text, at, color) {
    const hud = Refs.hud;
    if (!is_instance_valid(hud) || !hud.has_method('show_float')) {
      return false;
    }
    hud.call('show_float', text, at, color);
    return true;
  }

  _spend_launch(to, n, top, big) {
    if (this._headless && !this.debug_spend_draw) {
      return;   // C3.3: none drawn headless (the log line was printed)
    }
    const from = this._cash_icon_point();
    const node = top ? this._spend_top : this._spend_screen;
    node.call('launch', from, to, n, this.ui_scale(), big);
  }

  _tick_spend_queue() {
    while (!this._spend_q.is_empty()) {
      const e = this._spend_q[0];
      if (this._fx_clock < float(e[0])) {
        return;
      }
      this._spend_q.pop_front();
      this._spend_launch(e[1], int(e[2]), !!e[3], !!e[4]);
    }
  }

  _spend_log(what, n, note) {
    if (!this.debug_log) {
      return;
    }
    if (note === '') {
      print(fmt('[fx] spend_stream %s notes %d', what, n));
    } else {
      print(fmt('[fx] spend_stream %s notes %d (%s)', what, n, note));
    }
  }

  /** The pills sit on layer 22 above a sheet or a full panel (Hud.set_mode),
   *  and popups (25) cover layer 15: the notes then fly on the top layer. */
  _spend_on_top() {
    const hud = Refs.hud;
    if (is_instance_valid(hud)) {
      const m = str(hud.get('mode'));
      if (m === 'sheet' || m === 'panel') {
        return true;
      }
    }
    const ui = Refs.ui;
    return is_instance_valid(ui) && str(ui.get('current_popup')) !== '';
  }

  _pill_showing() {
    const c = this._hud_anchor('money_pill');
    if (c === null) {
      return !is_instance_valid(Refs.hud);   // no HUD at all (tests): fly from the reference spot
    }
    return c.is_visible_in_tree();
  }

  _cash_icon_point() {
    const hud = Refs.hud;
    if (is_instance_valid(hud) && hud.has_method('cash_icon_center')) {
      const v = hud.call('cash_icon_center');
      if (v instanceof Vector2) {
        return v;
      }
    }
    return this.hud_cash_point();
  }

  /** J8 tap ripple: white ring 10 -> 50 px, alpha 0.8 -> 0, 0.45 s ease-out.
   *  big = also the larger, fainter ring (1.5-2x target_size, 0.15 s) for taps
   *  that complete a purchase or close a panel. */
  tap_ripple(screen_pos, big = false, target_size = Vector2.ZERO) {
    const u = this.ui_scale();
    this._rings_top.emit(screen_pos, 10.0 * u, 50.0 * u, 2.5 * u, new Color(1.0, 1.0, 1.0), 0.45, 0.8, 0.0,
      FxRingPool.EASE_OUT);
    if (big) {
      this._big_ring(screen_pos, target_size);
    }
  }

  /** J8 on a control's centre (size taken from the control). */
  tap_ripple_on(control, big = false) {
    if (control === null || !is_instance_valid(control) || !control.is_inside_tree()) {
      return;
    }
    this.tap_ripple(this.control_center(control), big, this.control_screen_size(control));
  }

  /** J6: diagonal white band sweep + brief whitening over a (pill) control.
   *  corner_radius < 0 = pill (half the control height). */
  ui_shine(control, corner_radius = -1.0) {
    if (control === null || !is_instance_valid(control) || !control.is_inside_tree()) {
      return;
    }
    let sh = null;
    if (control.has_meta('_fx_shine')) {
      const m = control.get_meta('_fx_shine');
      if (is_instance_valid(m) && m instanceof FxShine) {
        sh = m;
      }
    }
    if (sh === null) {
      sh = new FxShine();
      control.add_child(sh);
      control.set_meta('_fx_shine', sh);
    }
    sh.play(control.size, corner_radius);
  }

  /** J7: white-to-cyan diamond at the level bar's fill head, 1.3x the bar
   *  height, alpha 1 -> 0 and scale 1 -> 0.6 over 0.2 s. Re-triggers restart it
   *  (rapid taps read as continuous). ratio < 0 = read it from the control
   *  (Range value, or a fill_ratio() method), else 1. */
  bar_glint(control, ratio = -1.0) {
    if (control === null || !is_instance_valid(control) || !control.is_inside_tree()) {
      return;
    }
    let r = ratio;
    if (r < 0.0) {
      r = 1.0;
      if (control instanceof Range) {
        const rg = control;
        const span = rg.max_value - rg.min_value;
        r = span > 0.0 ? (rg.value - rg.min_value) / span : 1.0;
      } else if (control.has_method('fill_ratio')) {
        const v = control.call('fill_ratio');
        if (is_num(v)) {
          r = float(v);
        }
      }
    }
    r = clampf(r, 0.0, 1.0);
    let g = null;
    if (control.has_meta('_fx_glint')) {
      const m = control.get_meta('_fx_glint');
      if (is_instance_valid(m) && m instanceof Sprite2D) {
        g = m;
      }
    }
    if (g === null) {
      g = new Sprite2D();
      g.name = 'FxGlint';
      g.texture = FxTex.glint();
      g.z_index = 5;
      control.add_child(g);
      control.set_meta('_fx_glint', g);
    }
    const base = control.size.y * 1.3 / 32.0;
    g.position = new Vector2(control.size.x * r, control.size.y * 0.5);
    g.scale = new Vector2(base, base);
    g.modulate = new Color(1.0, 1.0, 1.0, 1.0);
    g.visible = true;
    if (g.has_meta('_fx_tw')) {
      const old = g.get_meta('_fx_tw');
      if (old instanceof Tween && old.is_valid()) {
        old.kill();
      }
    }
    const tw = g.create_tween();
    tw.set_parallel(true);
    tw.tween_property(g, 'modulate:a', 0.0, 0.2);
    tw.tween_property(g, 'scale', new Vector2(base, base).mul(0.6), 0.2);
    g.set_meta('_fx_tw', tw);
  }

  /** J11 premium-currency (Sikke) reveal at the control's centre: gold-white
   *  glow 0 -> 180 px (0.05 s, gone by 0.25 s), gold ring 40 -> 150 px
   *  (+0.10..+0.35), 6-10 twinkling white squares. fade_in = also fade the
   *  control 0 -> 1 over 0.15 s (leave false if the HUD fades it itself). */
  gem_reveal(control, fade_in = false) {
    if (control === null || !is_instance_valid(control) || !control.is_inside_tree()) {
      return;
    }
    const c = this.control_center(control);
    const u = this.ui_scale();
    const glow = FxTex.glow();
    // On the top layer (28): the sheet raises the pills to 22, and the reference
    // shows the bloom OVER the pill (it fades in "through the glow"). Saturated
    // gold so it reads on the light wall.
    this._p_top.emit(glow, c, c, 0.25, new Color(1.0, 0.75, 0.2), Vector2.ZERO, new Vector2(180.0, 180.0).mul(u),
      1.0, 0.05, FxParticles2D.MOVE_LINEAR, 0.0, 0.0, 0.0, false, 0.05);
    this._p_top.emit(glow, c, c, 0.2, new Color(1.0, 1.0, 1.0), Vector2.ZERO, new Vector2(80.0, 80.0).mul(u),
      0.9, 0.05, FxParticles2D.MOVE_LINEAR, 0.0, 0.0, 0.0, false, 0.05);
    this._rings_top.emit(c, 40.0 * u, 150.0 * u, 3.0 * u, new Color(1.0, 0.8, 0.25), 0.25, 0.9, 0.0,
      FxRingPool.EASE_OUT, 0.10);
    const white = FxTex.white();
    const n = randi_range(6, 10);
    for (let i = 0; i < n; i++) {
      const dir = Vector2.from_angle(randf() * TAU);
      const p = c.add(dir.mul(randf_range(0.0, 50.0) * u));
      const sz = randf_range(4.0, 6.0) * u;
      this._p_top.emit(white, p, p.add(dir.mul(20.0 * u)), 0.3, new Color(1.0, 0.85, 0.3), new Vector2(sz, sz).mul(0.4),
        new Vector2(sz, sz), 1.0, 0.0, FxParticles2D.MOVE_OUT, randf() * 0.08, PI * 0.25, 0.0, true);
    }
    if (fade_in) {
      control.visible = true;
      control.modulate = control.modulate.with_a(0.0);
      const tw = control.create_tween();
      tw.tween_property(control, 'modulate:a', 1.0, 0.15);
    }
    Sfx.play('marker_pop');
  }

  /** Paper confetti thrown up from screen_pos (marigold, saffron, pink,
   *  peacock, white, green), falling on an arc while spinning. count < 0 = 22
   *  (10 on LOW). above_panels: the top layer (28) instead of the screen layer
   *  (15, under panels and popups). */
  confetti(screen_pos, count = -1, above_panels = false) {
    if (this._juice === null) {
      return;
    }
    const n = count >= 0 ? count : (this.is_low() ? 10 : 22);
    this._juice.call('confetti', screen_pos, n, this.ui_scale(), above_panels ? this._p_top : this._p_screen);
  }

  /** A soft glow sprite on the screen layer (15) or the top layer (28): grows
   *  size_from -> size_to px while fading (peak `alpha` at +0.05 s). Skipped on LOW. */
  glow_at(screen_pos, size_from, size_to, color, life = 0.4, alpha = 0.7, above_panels = false, delay = 0.0) {
    if (this.is_low()) {
      return;
    }
    const pool = above_panels ? this._p_top : this._p_screen;
    pool.emit(FxTex.glow(), screen_pos, screen_pos, life, color, new Vector2(size_from, size_from),
      new Vector2(size_to, size_to), alpha, 0.05, FxParticles2D.MOVE_LINEAR, delay);
  }

  /** GRAPHICS LOW (lighter effects). */
  is_low() {
    return GfxQuality.is_low();
  }

  /** Generic twinkle helper for UI juice (e.g. J5 button sparkles, J16 CLAIM
   *  edge sparkles): `count` white squares around screen_pos within `spread`
   *  reference px, drifting 12 px outward over 0.15-0.4 s. */
  sparkles(screen_pos, count = 4, spread = 20.0, color = new Color(1.0, 1.0, 1.0), above_panels = true, life = 0.25) {
    const pool = above_panels ? this._p_top : this._p_screen;
    const u = this.ui_scale();
    const white = FxTex.white();
    for (let i = 0; i < count; i++) {
      const dir = Vector2.from_angle(randf() * TAU);
      const p = screen_pos.add(dir.mul(randf_range(0.0, spread) * u));
      const sz = randf_range(4.0, 6.0) * u;
      pool.emit(white, p, p.add(dir.mul(12.0 * u)), life, color, new Vector2(sz, sz).mul(0.4), new Vector2(sz, sz),
        1.0, 0.0, FxParticles2D.MOVE_OUT, randf() * 0.05, PI * 0.25, 0.0, true);
    }
  }

  // ================================================================ helpers

  /** Screen px of a world point (Vector2.INF if no camera / behind it). */
  screen_point(world_pos) {
    const cam = this._camera();
    if (cam === null || cam.is_position_behind(world_pos)) {
      return Vector2.INF;
    }
    return cam.unproject_position(world_pos);
  }

  /** Reference px (576x1248 canvas at gameplay zoom) -> screen px for effects
   *  anchored to the world: viewport height / 1248 x (gameplay size / current
   *  ortho size), so bursts scale with the camera like the world does. */
  world_px_scale() {
    const h = this._view_size().y;
    let zoom = 1.0;
    const cam = this._camera();
    if (cam !== null && cam.projection === Camera3D.PROJECTION_ORTHOGONAL && cam.size > 0.01) {
      zoom = this._game_cam_size() / cam.size;
    }
    return h / REF_H * zoom;
  }

  /** World-unit FX (radial timers, sale numbers, the marker) were sized for a
   *  gameplay camera of GAME_CAM_SIZE (9.2 m); this keeps their on-screen size
   *  when the camera's s_game differs (integrator: 12.0, chibi characters). */
  world_fx_scale() {
    return this._game_cam_size() / GAME_CAM_SIZE;
  }

  /** Reference px -> screen px for UI-anchored effects (720 / 576 = 1.25). */
  ui_scale() {
    return this._view_size().x / REF_W;
  }

  /** Screen px of the HUD cash icon (Hud.anchor("money_pill"), see
   *  RewardBurst.anchor_point), or the reference spot before the HUD exists. */
  hud_cash_point() {
    const c = this._hud_anchor('money_pill');
    if (c !== null) {
      return RewardBurst.anchor_point(c, this.ui_scale());
    }
    return HUD_CASH_REF.mul(this.ui_scale());
  }

  control_center(c) {
    return c.get_global_transform_with_canvas().mul(c.size.mul(0.5));
  }

  control_screen_size(c) {
    return c.size.mul(c.get_global_transform_with_canvas().get_scale());
  }

  /** Stops every running effect (scene reset). Radial timers belong to their
   *  anchors and are not touched. */
  reset() {
    this._p_under.clear();
    this._p_screen.clear();
    this._p_top.clear();
    this._rings_screen.clear();
    this._rings_top.clear();
    this._rings_under.clear();
    this._marker.hide_now();
    this._spend_screen.call('clear');
    this._spend_top.call('clear');
    this._spend_q.clear();
  }

  _big_ring(pos, target_size) {
    const u = this.ui_scale();
    let r0 = maxf(target_size.x, target_size.y) * 0.5;
    if (r0 <= 1.0) {
      r0 = 40.0 * u;
    }
    this._rings_top.emit(pos, r0, r0 * 1.75, 2.0 * u, new Color(1.0, 1.0, 1.0), 0.15, 0.5, 0.0,
      FxRingPool.EASE_OUT, 0.0, 0.0, TAU, 0.0, 0.12);
  }

  _hud_anchor(anchor_name) {
    // Variant first: across a promotion's scene reload Refs may still hold a
    // freed HUD for a moment (a typed local would raise a script error).
    const hud = Refs.hud;
    if (is_instance_valid(hud) && hud.has_method('anchor')) {
      const v = hud.call('anchor', anchor_name);
      if (is_instance_valid(v) && v instanceof Control && v.is_inside_tree()) {
        return v;
      }
    }
    return null;
  }

  _game_cam_size() {
    const rig = Refs.camera;
    if (is_instance_valid(rig)) {
      const v = rig.get('s_game');
      if (is_num(v) && float(v) > 0.01) {
        return float(v);
      }
    }
    return GAME_CAM_SIZE;
  }

  _camera() {
    const vp = this.get_viewport();
    if (vp === null) {
      return null;
    }
    return vp.get_camera_3d();
  }

  _view_size() {
    const vp = this.get_viewport();
    if (vp === null) {
      return new Vector2(720.0, 1280.0);
    }
    return vp.get_visible_rect().size;
  }

  _near_screen(p, margin) {
    const vs = this._view_size();
    return p.x > -vs.x * margin && p.x < vs.x * (1.0 + margin) && p.y > -vs.y * margin && p.y < vs.y * (1.0 + margin);
  }

  _chest(world_pos) {
    if (world_pos.y < 0.3) {
      return world_pos.add(new Vector3(0.0, CHEST * CHAR_H, 0.0));
    }
    return world_pos;
  }

  _layer(layer_name, index) {
    const cl = new CanvasLayer();
    cl.name = layer_name;
    cl.layer = index;
    this.add_child(cl);
    return cl;
  }

  _on_reward_chunk(amount, last) {
    this.reward_chunk.emit(amount, last);
  }

  _on_reward_finished() {
    this.reward_finished.emit();
  }
}

export default FxAutoload;
