// Port of scripts/v3/fx/reward_burst.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node2D, RefCounted, Sprite2D, Line2D, Gradient, Vector2, Color, PI, TAU,
  mini, maxi, minf, clampf, floorf, sin, cos, int, randf, randf_range, randi_range, deg_to_rad, move_toward,
  is_instance_valid, callable_valid, get_argument_count,
} from '../../../gd/index.js';
import { Sfx } from '../../autoload.js';
import { FxParticles2D } from './fx_particles_2d.js';
import { FxRingPool } from './fx_ring_pool.js';
import { FxTex } from './fx_tex.js';
import { FxMath } from './fx_math.js';

/**
 * J12 reward burst for task CLAIM and the ad FREE reward, WITHOUT the
 * "4 big bills" (critic: those were concurrent galla sales, not the reward).
 * Screen space, lives on the FX CanvasLayer above the HUD.
 *
 * Times from t0 = reward granted, around the burst centre C:
 * 1. Ad only: orange glow blob left at the offer badge (fades 0.15 s) and a
 *    yellow 120 deg arc that sweeps 270 deg around C (+0.05..+0.2).
 * 2. 3 pale yellow-green shock rings 50 -> 200-250 px (0.25-0.3 s, staggered
 *    0.04 s) and a yellow-white centre glow (t0..+0.13).
 * 3. 20-24 small bills spawn packed at C, expand to a loose 90x75 elliptical
 *    ring (radius 60-90 px) in 0.12 s (ease-out), hold and wobble.
 * 4. (deleted per critic)
 * 5. From +0.35 the bills leave one at a time (pairs allowed) every
 *    0.03-0.05 s, starting top-left and going clockwise, each flying a near
 *    straight line to the HUD cash icon in 0.25-0.35 s (slight ease-in) with a
 *    faint white trail.
 * 6. The reward is reported in K equal chunks as PAYLOAD bills land (K = 8
 *    if amount < 50 else 10, last chunk absorbs rounding); other bills are
 *    cosmetic. Game has already credited the money; the chunks only drive
 *    the HUD count-up.
 * 7. Each arrival: green glow on the cash icon (holds while the stream runs,
 *    fades 0.2 s after the last bill), a thin green ring arc 30 -> 60 px
 *    (0.25 s) and 2-3 tiny green squares.
 */

const MAX_BILLS = 64;
const EXPAND_TIME = 0.12;
const UNSPOOL_AT = 0.35;
const RX = 90.0;
const RY = 75.0;
const R_MIN = 60.0;
const GAP_MIN = 0.03;
const GAP_MAX = 0.05;
const PAIR_CHANCE = 0.12;
const FLY_MIN = 0.25;
const FLY_MAX = 0.35;
const TRAIL_LEN = 35.0;
const WOBBLE = 4.0;
const GLOW_SIZE = 80.0;
const GLOW_HOLD = 0.85;
const GLOW_RISE = 0.05;
const GLOW_FADE = 0.2;
const START_ANGLE = -0.75 * PI;     // top-left (screen y points down)
/** Offer-badge glow position relative to C, reference px (ad flow only). */
const AD_GLOW_OFFSET = Object.freeze(new Vector2(-142.0, -215.0));

export class Burst extends RefCounted {
  t = 0.0;
  c = Vector2.ZERO;
  target = null;
  fallback = Vector2.ZERO;
  tp = Vector2.ZERO;
  amount = 0.0;
  k = 8;
  chunk = 0.0;
  paid = 0;
  paid_total = 0.0;
  on_chunk = null;
  u = 1.0;
  remaining = 0;
  landed_any = false;
  last_land = -1.0;
  glow_i = -1;
  glow_a = 0.0;
}

export class RewardBurst extends Node2D {
  static MAX_BILLS = MAX_BILLS;
  static EXPAND_TIME = EXPAND_TIME;
  static UNSPOOL_AT = UNSPOOL_AT;
  static RX = RX;
  static RY = RY;
  static R_MIN = R_MIN;
  static GAP_MIN = GAP_MIN;
  static GAP_MAX = GAP_MAX;
  static PAIR_CHANCE = PAIR_CHANCE;
  static FLY_MIN = FLY_MIN;
  static FLY_MAX = FLY_MAX;
  static TRAIL_LEN = TRAIL_LEN;
  static WOBBLE = WOBBLE;
  static GLOW_SIZE = GLOW_SIZE;
  static GLOW_HOLD = GLOW_HOLD;
  static GLOW_RISE = GLOW_RISE;
  static GLOW_FADE = GLOW_FADE;
  static START_ANGLE = START_ANGLE;
  static get AD_GLOW_OFFSET() { return AD_GLOW_OFFSET.copy(); }
  static Burst = Burst;

  /** Shared FX pools on the same CanvasLayer (set by Fx). */
  rings = null;
  particles = null;

  _bursts = [];
  _bills = [];
  _trails = [];
  _owner = [];
  _alive = [];
  _payload = [];
  _launch = [];
  _fly = [];
  _phase = [];
  _home = [];
  _from = [];
  _glows = [];
  _glow_busy = [];
  _trail_gradient = null;

  constructor() {
    super();
    this.add_signals('chunk_landed', 'finished');
    this.name = 'RewardBurst';
    this._trail_gradient = new Gradient();
    this._trail_gradient.offsets = [0.0, 1.0];
    this._trail_gradient.colors = [new Color(1.0, 1.0, 1.0, 0.5), new Color(1.0, 1.0, 1.0, 0.0)];
  }

  warm(n) {
    while (this._bills.size() < mini(n, MAX_BILLS)) {
      this._add_bill();
    }
  }

  is_playing() {
    return !this._bursts.is_empty();
  }

  /**
   * Starts a burst. c = burst centre (screen px), target = HUD cash control
   * (null -> fallback point), amount in reference money units, on_chunk is
   * called per payload landing with (amount), (amount, last) or () depending
   * on how many arguments it takes. u = reference-px -> screen-px scale.
   */
  play(c, target, fallback, amount, on_chunk,
    is_ad, u) {
    const b = new Burst();
    b.c = c.copy();
    b.target = target;
    b.fallback = fallback.copy();
    b.amount = amount;
    b.on_chunk = on_chunk;
    b.u = u;
    b.tp = this._target_point(b);
    b.k = amount < 50.0 ? 8 : 10;
    b.glow_i = this._take_glow();
    const glow = FxTex.glow();
    // 1. Ad-only extras.
    if (is_ad) {
      const g = c.add(AD_GLOW_OFFSET.mul(u));
      if (this.particles != null) {
        this.particles.emit(glow, g, g, 0.15, new Color(1.0, 0.6, 0.18), new Vector2(140.0, 150.0).mul(u),
          new Vector2(150.0, 160.0).mul(u), 0.9, 0.0, FxParticles2D.MOVE_LINEAR);
      }
      if (this.rings != null) {
        this.rings.emit(c, 90.0 * u, 90.0 * u, 7.0 * u, new Color(1.0, 0.89, 0.3), 0.15, 1.0, 0.3,
          FxRingPool.EASE_LINEAR, 0.05, START_ANGLE, deg_to_rad(120.0), deg_to_rad(270.0) / 0.15);
      }
    }
    // 2. Shock rings + centre glow.
    if (this.rings != null) {
      for (let r = 0; r < 3; r++) {
        // Warm gold (the reference's pale yellow vanishes on our cream floor).
        this.rings.emit(c, 50.0 * u, randf_range(200.0, 250.0) * u, 2.5 * u, new Color(0.98, 0.7, 0.2),
          randf_range(0.25, 0.3), 0.9, 0.0, FxRingPool.EASE_OUT, r * 0.04, 0.0, TAU, 0.0, 0.18);
      }
    }
    if (this.particles != null) {
      this.particles.emit(glow, c, c, 0.13, new Color(1.0, 0.82, 0.3), new Vector2(140.0, 140.0).mul(u),
        new Vector2(170.0, 170.0).mul(u), 1.0, 0.0, FxParticles2D.MOVE_LINEAR);
    }
    // 3. The ring of small bills.
    let n = randi_range(20, 24);
    n = mini(n, this._free_bills());
    b.k = maxi(1, mini(b.k, n));
    b.chunk = floorf(amount / b.k * 100.0) / 100.0;
    b.remaining = n;
    this._bursts.append(b);
    if (n === 0) {
      // Pool exhausted: pay everything now so the HUD never misses money.
      while (b.paid < b.k) {
        this._pay(b);
      }
      b.last_land = 0.0;
      return;
    }
    const tex = FxTex.mini_bill();
    let launch = UNSPOOL_AT;
    for (let j = 0; j < n; j++) {
      const i = this._take_bill();
      if (i < 0) {
        break;
      }
      const ang = START_ANGLE + TAU * (j + randf_range(-0.3, 0.3)) / n;
      const rr = randf_range(R_MIN, RX) / RX;
      this._home[i] = new Vector2(cos(ang) * RX * rr, sin(ang) * RY * rr).mul(u);
      if (j > 0 && randf() >= PAIR_CHANCE) {
        launch += randf_range(GAP_MIN, GAP_MAX);
      }
      this._launch[i] = launch;
      this._fly[i] = randf_range(FLY_MIN, FLY_MAX);
      const g0 = int(floorf(j * b.k / n));
      const g1 = int(floorf((j + 1) * b.k / n));
      this._payload[i] = g1 > g0 ? 1 : 0;
      this._phase[i] = randf() * TAU;
      this._owner[i] = b;
      this._alive[i] = 1;
      this._from[i] = c.copy();
      const sp = this._bills[i];
      sp.texture = tex;
      const s = randf_range(18.0, 25.0) * u / FxTex.BILL_BODY_W;
      sp.scale = new Vector2(s, s);
      sp.rotation = randf() * TAU;
      sp.position = c;
      sp.modulate = new Color(1.0, 1.0, 1.0, 1.0);
      sp.visible = true;
      this._trails[i].width = 3.0 * u;
      this._trails[i].visible = false;
    }
  }

  _process(delta) {
    if (this._bursts.is_empty()) {
      return;
    }
    for (let j = 0; j < this._bursts.size(); j++) {
      const bb = this._bursts[j];
      bb.t += delta;
      bb.tp = this._target_point(bb);
    }
    for (let i = 0; i < this._bills.size(); i++) {
      if (this._alive[i] === 0) {
        continue;
      }
      const b = this._owner[i];
      const t = b.t;
      const sp = this._bills[i];
      const launch = this._launch[i];
      if (t < launch) {
        const e = FxMath.out_cubic(t / EXPAND_TIME);
        const wob = WOBBLE * b.u * clampf((t - EXPAND_TIME) / 0.05, 0.0, 1.0);
        const ph = this._phase[i];
        const p = b.c.add(this._home[i].mul(e)).add(new Vector2(sin(t * 29.0 + ph), cos(t * 23.0 + ph * 1.7)).mul(wob));
        sp.position = p;
        this._from[i] = p;
      } else {
        const uu = (t - launch) / this._fly[i];
        if (uu >= 1.0) {
          this._land(i, b);
          continue;
        }
        const head = this._from[i].lerp(b.tp, FxMath.in_soft(uu));
        sp.position = head;
        sp.rotation += delta * 4.0;
        const back = head.sub(this._from[i]);
        const tl = minf(back.length(), TRAIL_LEN * b.u);  // lint-ok: str-length (Vector2.length())
        const tr = this._trails[i];
        if (tl > 1.0) {
          tr.set_point_position(0, head);
          tr.set_point_position(1, head.sub(back.normalized().mul(tl)));
          tr.visible = true;
        }
      }
    }
    let k = this._bursts.size() - 1;
    while (k >= 0) {
      const b2 = this._bursts[k];
      this._update_glow(b2, delta);
      if (b2.remaining <= 0 && b2.last_land >= 0.0 && b2.t >= b2.last_land + GLOW_FADE) {
        if (b2.glow_i >= 0) {
          this._glows[b2.glow_i].visible = false;
          this._glow_busy[b2.glow_i] = 0;
        }
        this._bursts.remove_at(k);
        this.finished.emit();
      }
      k -= 1;
    }
  }

  _land(i, b) {
    this._alive[i] = 0;
    this._owner[i] = null;
    this._bills[i].visible = false;
    this._trails[i].visible = false;
    b.remaining -= 1;
    b.landed_any = true;
    if (b.remaining <= 0) {
      b.last_land = b.t;
    }
    const u = b.u;
    if (this.rings != null) {
      this.rings.emit(b.tp, 30.0 * u, 60.0 * u, 2.0 * u, new Color(0.45, 0.95, 0.45), 0.25, 0.9, 0.0,
        FxRingPool.EASE_OUT, 0.0, randf() * TAU, deg_to_rad(240.0), 0.0);
    }
    if (this.particles != null) {
      const white = FxTex.white();
      const count = randi_range(2, 3);
      for (let s = 0; s < count; s++) {
        const dir = Vector2.from_angle(randf() * TAU);
        const p = b.tp.add(dir.mul(8.0 * u));
        const sz = randf_range(3.0, 4.0) * u;
        this.particles.emit(white, p, p.add(dir.mul(12.0 * u)), 0.25, new Color(0.5, 0.95, 0.45), new Vector2(sz, sz),
          new Vector2(sz, sz).mul(0.5), 1.0, 0.0, FxParticles2D.MOVE_OUT, 0.0, randf() * 0.8);
      }
    }
    if (this._payload[i] === 1) {
      this._pay(b);
    }
  }

  _pay(b) {
    if (b.paid >= b.k) {
      return;
    }
    b.paid += 1;
    const last = b.paid >= b.k;
    let amt = b.chunk;
    if (last) {
      amt = b.amount - b.paid_total;
    }
    b.paid_total += amt;
    RewardBurst._call_chunk(b.on_chunk, amt, last);
    this.chunk_landed.emit(amt, last);
    Sfx.play_pitched('reward_count', 0.92 + 0.045 * b.paid);
  }

  static _call_chunk(cb, amt, last) {
    if (!callable_valid(cb)) {
      return;
    }
    const n = get_argument_count(cb);
    if (n <= 0) {
      cb();
    } else if (n === 1) {
      cb(amt);
    } else {
      cb(amt, last);
    }
  }

  _update_glow(b, delta) {
    if (b.glow_i < 0) {
      return;
    }
    const g = this._glows[b.glow_i];
    if (b.landed_any) {
      if (b.remaining > 0) {
        b.glow_a = move_toward(b.glow_a, GLOW_HOLD, delta * GLOW_HOLD / GLOW_RISE);
      } else {
        b.glow_a = GLOW_HOLD * clampf(1.0 - (b.t - b.last_land) / GLOW_FADE, 0.0, 1.0);
      }
    }
    g.position = b.tp;
    const s = GLOW_SIZE * b.u / 64.0;
    g.scale = new Vector2(s, s);
    g.modulate = new Color(0.55, 1.0, 0.55, b.glow_a);
    g.visible = b.glow_a > 0.003;
  }

  _target_point(b) {
    if (b.target != null && is_instance_valid(b.target) && b.target.is_inside_tree()) {
      return RewardBurst.anchor_point(b.target, b.u);
    }
    return b.fallback;
  }

  /**
   * Screen point a reward / bill should fly to on `c`: c.fx_target_point()
   * if the control provides it (screen px), else the icon spot at the
   * control's left end (22 x 16 reference px in from its top-left corner).
   */
  static anchor_point(c, u) {
    if (c.has_method('fx_target_point')) {
      const v = c.call('fx_target_point');
      if (v instanceof Vector2) {
        return v;
      }
    }
    const local = new Vector2(minf(22.0 * u, c.size.x * 0.5), minf(16.0 * u, c.size.y * 0.5));
    return c.get_global_transform_with_canvas().xform(local);
  }

  _free_bills() {
    let free = MAX_BILLS - this._bills.size();
    for (let i = 0; i < this._bills.size(); i++) {
      if (this._alive[i] === 0) {
        free += 1;
      }
    }
    return free;
  }

  _take_bill() {
    for (let i = 0; i < this._bills.size(); i++) {
      if (this._alive[i] === 0) {
        return i;
      }
    }
    if (this._bills.size() < MAX_BILLS) {
      this._add_bill();
      return this._bills.size() - 1;
    }
    return -1;
  }

  _add_bill() {
    const tr = new Line2D();
    tr.width = 3.0;
    tr.gradient = this._trail_gradient;
    tr.add_point(Vector2.ZERO);
    tr.add_point(Vector2.ZERO);
    tr.visible = false;
    this.add_child(tr);
    const sp = new Sprite2D();
    sp.texture = FxTex.mini_bill();
    sp.visible = false;
    this.add_child(sp);
    this._bills.append(sp);
    this._trails.append(tr);
    this._owner.append(null);
    this._alive.append(0);
    this._payload.append(0);
    this._launch.append(0.0);
    this._fly.append(0.3);
    this._phase.append(0.0);
    this._home.append(Vector2.ZERO);
    this._from.append(Vector2.ZERO);
  }

  _take_glow() {
    for (let i = 0; i < this._glows.size(); i++) {
      if (this._glow_busy[i] === 0) {
        this._glow_busy[i] = 1;
        return i;
      }
    }
    const g = new Sprite2D();
    g.texture = FxTex.glow();
    g.visible = false;
    // Behind the bills and rings.
    this.add_child(g);
    this.move_child(g, 0);
    this._glows.append(g);
    this._glow_busy.append(1);
    return this._glows.size() - 1;
  }
}

export default RewardBurst;
