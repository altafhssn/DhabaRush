// Port of scripts/v3/fx/cash_burst.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node3D, MeshInstance3D, Sprite2D, BoxMesh, CylinderMesh, Basis, Transform3D, Vector2, Vector3, Color,
  ResourceLoader, randf, randf_range, randi_range, lerpf, minf, mini, deg_to_rad, TAU, fmt,
} from '../../../gd/index.js';
import { Models } from '../../world/models.js';
import { FxParticles2D } from './fx_particles_2d.js';
import { FxTex } from './fx_tex.js';
import { FxModel } from './fx_model.js';
import { FxMath } from './fx_math.js';

/**
 * J1 sale cash burst + J2 origin FX (spec section 6) + critic additions:
 * a white square sparkle trail behind every bill and a single white motion
 * streak on about 1 bill in 5.
 *
 * Bills are pooled 3D notes (ART model `banknote`, else a code-built green
 * card). Their path is computed in SCREEN space and each frame they are
 * placed with camera.project_position() a fixed distance in front of the
 * camera, so they draw above the whole world, under every CanvasLayer (HUD,
 * panels), and keep flying correctly while the camera pans or zooms.
 * The 2D bits (glow puff, flash, sparkles, trail, streak) go on the FX
 * "under HUD" CanvasLayer that Fx passes in.
 *
 * Depth: bills sit DEPTH metres in front of the near plane with depth test
 * ON. Nothing in the world is that close to the camera (the rig sits 30 m
 * back), so this is equivalent to no_depth_test + high render priority for
 * world occlusion, while bills still occlude each other correctly (with
 * no_depth_test a multi-surface glb could draw its back faces on top).
 * Set BILLS_NO_DEPTH_TEST to true to force the literal spec behaviour.
 */

const BILLS_NO_DEPTH_TEST = false;
const MODEL_ID = 'banknote';

const P1 = 0.35;                 // phase 1: fan out (ease-out cubic)
const P2 = 0.70;                 // phase 2: drift toward the HUD + shrink, hide
const END_SCALE = 0.08;
/** World width of a bill = 0.8 x character height (110 px at gameplay zoom). */
const BILL_W = 0.8;
const DEPTH = 2.5;
const MAX_BILLS = 48;

const TRAIL_EVERY = 0.035;
const TRAIL_FROM = 0.03;
const TRAIL_TO = 0.5;
const TRAIL_LIFE = 0.2;
const STREAK_CHANCE = 0.2;
const STREAK_FROM = 0.04;
const STREAK_TO = 0.30;

export class CashBurst extends Node3D {
  static BILLS_NO_DEPTH_TEST = BILLS_NO_DEPTH_TEST;
  static MODEL_ID = MODEL_ID;
  static P1 = P1;
  static P2 = P2;
  static END_SCALE = END_SCALE;
  static BILL_W = BILL_W;
  static DEPTH = DEPTH;
  static MAX_BILLS = MAX_BILLS;
  static TRAIL_EVERY = TRAIL_EVERY;
  static TRAIL_FROM = TRAIL_FROM;
  static TRAIL_TO = TRAIL_TO;
  static TRAIL_LIFE = TRAIL_LIFE;
  static STREAK_CHANCE = STREAK_CHANCE;
  static STREAK_FROM = STREAK_FROM;
  static STREAK_TO = STREAK_TO;

  /** Under-HUD 2D particle pool (set by Fx before the first burst). */
  particles = null;
  /**
   * Bill size multiplier (Fx sets world_fx_scale() x 1.4 before each burst so
   * the notes keep the reference's ~150 px at gameplay zoom whatever s_game is).
   */
  world_mult = 1.0;
  /** Under-HUD node that owns the streak sprites (set by Fx). */
  streak_parent = null;

  _pivots = [];
  _streaks = [];
  _base = [];
  _alive = [];
  _has_streak = [];
  _age = [];
  _spin = [];
  _size = [];
  _dz = [];
  _trail_t = [];
  _k = [];
  _s0 = [];
  _s1 = [];
  _s2 = [];
  _cur = [];
  _prev = [];
  _axis = [];
  _cursor = 0;
  _live = 0;

  static _fb_white = null;
  static _fb_green = null;
  static _fb_oval = null;

  constructor() {
    super();
    this.name = 'CashBurst';
    // After CameraRig (priority 100) so bills use this frame's camera.
    this.process_priority = 200;
  }

  /** Creates n pooled bills up front (avoids a hitch on the first sale). */
  warm(n) {
    while (this._pivots.size() < mini(n, MAX_BILLS)) {
      this._add_slot();
    }
  }

  /**
   * Fires one burst. origin = the paying traveller's chest in screen px,
   * hud = the HUD cash icon in screen px, k = reference-px -> screen-px scale
   * (includes the current camera zoom, see Fx.world_px_scale()).
   */
  burst(origin, hud, k) {
    if (!this.is_inside_tree()) {
      return;
    }
    const cam = this.get_viewport().get_camera_3d();
    if (cam == null) {
      return;
    }
    this._origin_fx(origin, k);
    let n = 5;
    const r = randf();
    if (r < 0.2) {
      n = 4;
    } else if (r > 0.8) {
      n = 6;
    }
    for (let b = 0; b < n; b++) {
      const i = this._take();
      if (i < 0) {
        break;
      }
      const s0 = origin.add(new Vector2(randf_range(-25.0, 25.0), randf_range(-25.0, 25.0)).mul(k));
      // Stratified fan, tight and slightly up-left (ref 36.8-37.2 / 110.1 s:
      // -125..-70 deg): the notes overlap into one tumbling bundle.
      const f = (b + randf()) / n;
      const deg = lerpf(-122.0, -72.0, f);
      const s1 = s0.add(Vector2.from_angle(deg_to_rad(deg)).mul(randf_range(250.0, 350.0) * k));
      const to_hud = hud.sub(s1);
      const d2 = minf(to_hud.length(), randf_range(120.0, 200.0) * k);  // lint-ok: str-length (Vector2.length())
      const s2 = s1.add(to_hud.normalized().mul(d2));
      let ax = new Vector3(randf_range(-1.0, 1.0), randf_range(-1.0, 1.0), randf_range(-1.0, 1.0));
      if (ax.length_squared() < 0.01) {
        ax = Vector3.UP;
      }
      this._alive[i] = 1;
      this._age[i] = 0.0;
      this._s0[i] = s0;
      this._s1[i] = s1;
      this._s2[i] = s2;
      this._cur[i] = s0;
      this._prev[i] = s0;
      this._axis[i] = ax.normalized();
      const spin_deg = randf_range(400.0, 800.0);
      this._spin[i] = deg_to_rad(spin_deg) * (randf() < 0.5 ? 1.0 : -1.0);
      this._base[i] = Basis.from_euler(new Vector3(randf() * TAU, randf() * TAU, randf() * TAU));
      this._size[i] = randf_range(0.92, 1.08);
      this._dz[i] = b * 0.06;
      this._trail_t[i] = TRAIL_FROM;
      this._k[i] = k;
      this._has_streak[i] = randf() < STREAK_CHANCE ? 1 : 0;
      this._live += 1;
      this._place(i, cam, 0.0);
      this._pivots[i].visible = true;
    }
  }

  live_count() {
    return this._live;
  }

  _process(delta) {
    if (this._live === 0) {
      return;
    }
    const cam = this.get_viewport().get_camera_3d();
    if (cam == null) {
      return;
    }
    for (let i = 0; i < this._pivots.size(); i++) {
      if (this._alive[i] === 0) {
        continue;
      }
      const t = this._age[i] + delta;
      this._age[i] = t;
      if (t >= P2) {
        this._kill(i);
        continue;
      }
      this._place(i, cam, t);
      const k = this._k[i];
      // Sparkle trail: small white squares left behind the bill.
      if (this.particles != null && t >= TRAIL_FROM && t <= TRAIL_TO) {
        this._trail_t[i] -= delta;
        if (this._trail_t[i] <= 0.0) {
          this._trail_t[i] += TRAIL_EVERY;
          const o = this._prev[i].add(new Vector2(randf_range(-10.0, 10.0), randf_range(-10.0, 10.0)).mul(k));
          const sz = randf_range(4.0, 6.0) * k;
          this.particles.emit(FxTex.white(), o, o.add(new Vector2(0.0, 6.0 * k)), TRAIL_LIFE, new Color(1.0, 0.86, 0.35, 1.0),
            new Vector2(sz, sz), new Vector2(sz, sz).mul(0.4), 0.95, 0.0, FxParticles2D.MOVE_OUT, 0.0, randf() * TAU);
        }
      }
      // Occasional single motion streak.
      if (this._has_streak[i] === 1) {
        const sp = this._streaks[i];
        const v = this._cur[i].sub(this._prev[i]);
        if (t >= STREAK_FROM && t <= STREAK_TO && v.length_squared() > 0.25) {
          const dir = v.normalized();
          const length = 80.0 * k;
          sp.position = this._cur[i].sub(dir.mul(length * 0.5 + 20.0 * k));
          sp.rotation = dir.angle();
          sp.scale = new Vector2(length, 9.0 * k).div(64.0);
          const a = 0.6 * (1.0 - (t - STREAK_FROM) / (STREAK_TO - STREAK_FROM));
          sp.modulate = new Color(1.0, 1.0, 1.0, a);
          sp.visible = true;
        } else {
          sp.visible = false;
        }
      }
    }
  }

  _place(i, cam, t) {
    let p;
    let sc = 1.0;
    if (t < P1) {
      p = this._s0[i].lerp(this._s1[i], FxMath.out_cubic(t / P1));
    } else {
      const u = FxMath.in_quad((t - P1) / (P2 - P1));
      p = this._s1[i].lerp(this._s2[i], u);
      sc = lerpf(1.0, END_SCALE, u);
    }
    this._prev[i] = this._cur[i];
    this._cur[i] = p;
    const pos = cam.project_position(p, cam.near + DEPTH + this._dz[i]);
    const b = new Basis(this._axis[i], this._spin[i] * t).mul(this._base[i]);
    const s = sc * this._size[i] * this.world_mult;
    this._pivots[i].global_transform = new Transform3D(b.scaled(new Vector3(s, s, s)), pos);
  }

  _kill(i) {
    this._alive[i] = 0;
    this._pivots[i].visible = false;
    this._streaks[i].visible = false;
    this._live -= 1;
  }

  _take() {
    const n = this._pivots.size();
    for (let k = 0; k < n; k++) {
      const i = (this._cursor + k) % n;
      if (this._alive[i] === 0) {
        this._cursor = (i + 1) % n;
        return i;
      }
    }
    if (n < MAX_BILLS) {
      this._add_slot();
      return n;
    }
    return -1;
  }

  _add_slot() {
    const pivot = new Node3D();
    pivot.name = fmt('Bill%d', this._pivots.size());
    let model;
    if (ResourceLoader.exists(Models.DIR + MODEL_ID + '.glb')) {
      model = Models.make(MODEL_ID);
    } else {
      model = CashBurst._fallback_card();
    }
    pivot.add_child(model);
    FxModel.normalise(model, BILL_W);
    FxModel.no_shadows(model);
    if (BILLS_NO_DEPTH_TEST) {
      Models.overlay(model, 14);
    }
    pivot.visible = false;
    this.add_child(pivot);
    const sp = new Sprite2D();
    sp.texture = FxTex.glow();
    sp.visible = false;
    if (this.streak_parent != null) {
      this.streak_parent.add_child(sp);
    } else {
      this.add_child(sp);
    }
    this._pivots.append(pivot);
    this._streaks.append(sp);
    this._base.append(Basis.IDENTITY);
    this._alive.append(0);
    this._has_streak.append(0);
    this._age.append(0.0);
    this._spin.append(0.0);
    this._size.append(1.0);
    this._dz.append(0.0);
    this._trail_t.append(0.0);
    this._k.append(1.0);
    this._s0.append(Vector2.ZERO);
    this._s1.append(Vector2.ZERO);
    this._s2.append(Vector2.ZERO);
    this._cur.append(Vector2.ZERO);
    this._prev.append(Vector2.ZERO);
    this._axis.append(Vector3.UP);
  }

  /** J2: glow puff, faint rising column, 1-2 frame flash quad, 2-4 sparkles. */
  _origin_fx(o, k) {
    if (this.particles == null) {
      return;
    }
    const glow = FxTex.glow();
    const white = FxTex.white();
    const d = randf_range(80.0, 100.0) * k;
    this.particles.emit(glow, o, o, 0.15, new Color(0.45, 0.9, 0.55), new Vector2(d, d).mul(0.6), new Vector2(d, d).mul(1.4),
      0.8, 0.03, FxParticles2D.MOVE_LINEAR);
    this.particles.emit(glow, o, o.add(new Vector2(0.0, -40.0 * k)), 0.3, new Color(0.92, 1.0, 0.94),
      new Vector2(28.0, 56.0).mul(k), new Vector2(22.0, 84.0).mul(k), 0.35, 0.05, FxParticles2D.MOVE_OUT);
    this.particles.emit(white, o, o, 0.04, new Color(0.749, 0.957, 1.0), new Vector2(60.0, 18.0).mul(k), new Vector2(60.0, 18.0).mul(k),
      0.9, 0.0, FxParticles2D.MOVE_LINEAR, 0.0, randf() * TAU);
    const count = randi_range(2, 4);
    for (let j = 0; j < count; j++) {
      const sz = randf_range(5.0, 8.0) * k;
      const p = o.add(new Vector2(randf_range(-22.0, 22.0), randf_range(-14.0, 10.0)).mul(k));
      const col = randf() < 0.5 ? new Color(1.0, 1.0, 1.0) : new Color(0.55, 0.92, 0.5);
      this.particles.emit(white, p, p.add(new Vector2(0.0, -20.0 * k)), 0.25, col, new Vector2(sz, sz), new Vector2(sz, sz).mul(0.7),
        1.0, 0.0, FxParticles2D.MOVE_OUT, 0.0, randf() * 0.8);
    }
  }

  /**
   * Code-built stand-in until the ART `banknote` glb exists: a 1.57:1 card,
   * white border (6% of width), light green face, dark teal centre oval.
   * Unit width; FxModel.normalise() sizes it.
   */
  static _fallback_card() {
    if (CashBurst._fb_white == null) {
      CashBurst._fb_white = new BoxMesh();
      CashBurst._fb_white.size = new Vector3(1.0, 0.04, 0.637);
      CashBurst._fb_white.material = FxModel.mat(new Color(0.96, 0.97, 0.94));
      CashBurst._fb_green = new BoxMesh();
      CashBurst._fb_green.size = new Vector3(0.88, 0.05, 0.517);
      CashBurst._fb_green.material = FxModel.mat(new Color(0.494, 0.827, 0.541));
      CashBurst._fb_oval = new CylinderMesh();
      CashBurst._fb_oval.top_radius = 0.13;
      CashBurst._fb_oval.bottom_radius = 0.13;
      CashBurst._fb_oval.height = 0.056;
      CashBurst._fb_oval.radial_segments = 16;
      CashBurst._fb_oval.rings = 1;
      CashBurst._fb_oval.material = FxModel.mat(new Color(0.122, 0.369, 0.29));
    }
    const root = new Node3D();
    root.name = 'banknote_fallback';
    const a = new MeshInstance3D();
    a.mesh = CashBurst._fb_white;
    root.add_child(a);
    const g = new MeshInstance3D();
    g.mesh = CashBurst._fb_green;
    root.add_child(g);
    const o = new MeshInstance3D();
    o.mesh = CashBurst._fb_oval;
    o.scale = new Vector3(1.4, 1.0, 1.0);
    root.add_child(o);
    return root;
  }
}

export default CashBurst;
