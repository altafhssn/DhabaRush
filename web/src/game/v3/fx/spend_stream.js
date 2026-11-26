// Port of scripts/v3/fx/spend_stream.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import { Node2D, Sprite2D, Vector2, Color, mini, minf, randf, randf_range, TAU, PI } from '../../../gd/index.js';
import { FxParticles2D } from './fx_particles_2d.js';
import { FxRingPool } from './fx_ring_pool.js';
import { FxTex } from './fx_tex.js';

/**
 * Spend flight (core and feel C3.3, W2-FX): paper notes fly from the HUD
 * cash icon to what the money bought. Fx makes one of these on the screen
 * layer (15: above the HUD and the pills at 11, under panels and popups) and
 * one on the top layer (28: while the pills sit on layer 22 above a sheet or
 * a full panel, and over popups), and picks the layer per stream.
 *
 * Each note is a pooled Sprite2D (FxTex.mini_bill()) on a gentle arc (a
 * quadratic curve whose control point sits off the straight line): it pops
 * out of the pill (scale 0.5 -> 1 in the first quarter), flies with an
 * ease-in-out, spins a little and shrinks / fades as it lands. The stream's
 * last note lands with a small ring and two or three sparkles.
 * No class_name: Fx preloads this script by path.
 * Cost: nothing while idle (processing is off with no note in flight); a
 * launch takes pooled slots (no allocation after the pool is warm).
 */

const MAX_NOTES = 48;
/** Flight time range of one note (C3.3: 0.25-0.35 s). */
const FLY_MIN = 0.25;
const FLY_MAX = 0.35;
/** Delay between the notes of one stream (6 notes leave within 0.15 s). */
const STAGGER = 0.03;
/** Notes pop out of the pill over this share of their flight. */
const POP_SHARE = 0.25;
/** ... and fade / shrink over the last share. */
const LAND_SHARE = 0.22;
/** Arc height (reference px, x the UI scale) of the curve's control point. */
const ARC_MIN = 50.0;
const ARC_MAX = 120.0;
/** Note size on screen: the 40 x 28 texture x the UI scale x this. */
const NOTE_SCALE = 1.0;
const NOTE_SCALE_BIG = 1.1;
const LAND_COLOR = Object.freeze(new Color(0.62, 0.92, 0.55));

export class SpendStream extends Node2D {
  static MAX_NOTES = MAX_NOTES;
  static FLY_MIN = FLY_MIN;
  static FLY_MAX = FLY_MAX;
  static STAGGER = STAGGER;
  static POP_SHARE = POP_SHARE;
  static LAND_SHARE = LAND_SHARE;
  static ARC_MIN = ARC_MIN;
  static ARC_MAX = ARC_MAX;
  static NOTE_SCALE = NOTE_SCALE;
  static NOTE_SCALE_BIG = NOTE_SCALE_BIG;
  static get LAND_COLOR() { return LAND_COLOR.copy(); }

  /** Pools of the same CanvasLayer for the landing flourish (set by Fx). */
  particles = null;
  rings = null;

  _spr = [];
  _on = [];
  _land = [];      // 1 = this note ends its stream (flourish)
  _age = [];
  _delay = [];
  _dur = [];
  _from = [];
  _to = [];
  _ctrl = [];
  // web: `_rot` is named `_rots` here (Node2D keeps its own rotation in this._rot).
  _rots = [];
  _spin = [];
  _size = [];
  _u = [];
  _live = 0;

  _ready() {
    this.set_process(false);
  }

  warm(n) {
    while (this._spr.size() < mini(n, MAX_NOTES)) {
      this._add_slot();
    }
  }

  /** Notes in flight (or waiting for their stagger). */
  live_count() {
    return this._live;
  }

  /**
   * Starts `n` notes from `from` to `to` (screen px). u = reference px ->
   * screen px. Returns the notes started (fewer when the pool is full).
   */
  launch(from, to, n, u, big) {
    let started = 0;
    const span = to.sub(from);
    let side = span.length() > 1.0 ? new Vector2(-span.y, span.x).normalized() : Vector2.UP;  // lint-ok: str-length (Vector2.length())
    // Arc toward the upper side of the line (notes are thrown, then fall in).
    if (side.y > 0.0) {
      side = side.neg();
    }
    const jit = (big ? 14.0 : 6.0) * u;
    for (let k = 0; k < n; k++) {
      const i = this._take();
      if (i < 0) {
        break;
      }
      this._on[i] = 1;
      this._land[i] = k === n - 1 ? 1 : 0;
      this._age[i] = 0.0;
      this._delay[i] = STAGGER * k;
      // W2-FIX-fx: the stream's last note flies the longest, so it always lands
      // last (k x STAGGER + dur <= (n - 1) x STAGGER + FLY_MAX for every k) and
      // its flourish marks the moment Fx.spend_stream_eta() promised.
      this._dur[i] = k === n - 1 ? FLY_MAX : randf_range(FLY_MIN, FLY_MAX);
      const f = from.add(new Vector2(randf_range(-6.0, 6.0), randf_range(-4.0, 4.0)).mul(u));
      const t = to.add(new Vector2(randf_range(-jit, jit), randf_range(-jit * 0.6, jit * 0.6)));
      this._from[i] = f;
      this._to[i] = t;
      const arc = randf_range(ARC_MIN, ARC_MAX) * u * (k % 2 === 0 ? 1.0 : 0.7);
      this._ctrl[i] = f.add(t).mul(0.5).add(side.mul(arc));
      this._rots[i] = randf_range(-0.35, 0.35);
      this._spin[i] = randf_range(-7.0, 7.0);
      this._size[i] = u * (big ? NOTE_SCALE_BIG : NOTE_SCALE);
      this._u[i] = u;
      const s = this._spr[i];
      s.position = f;
      s.rotation = this._rots[i];
      s.scale = Vector2.ONE.mul(this._size[i] * 0.5);
      s.modulate = new Color(1.0, 1.0, 1.0, 0.0);
      s.visible = false;
      this._live += 1;
      started += 1;
    }
    if (this._live > 0) {
      this.set_process(true);
    }
    return started;
  }

  /** Drops every note (Fx.reset()). */
  clear() {
    for (let i = 0; i < this._spr.size(); i++) {
      if (this._on[i] === 1) {
        this._on[i] = 0;
        this._spr[i].visible = false;
      }
    }
    this._live = 0;
    this.set_process(false);
  }

  _process(delta) {
    if (this._live <= 0) {
      this.set_process(false);
      return;
    }
    for (let i = 0; i < this._spr.size(); i++) {
      if (this._on[i] === 0) {
        continue;
      }
      this._age[i] += delta;
      const t = this._age[i] - this._delay[i];
      if (t < 0.0) {
        continue;
      }
      const s = this._spr[i];
      const d = this._dur[i];
      if (t >= d) {
        s.visible = false;
        this._on[i] = 0;
        this._live -= 1;
        if (this._land[i] === 1) {
          this._flourish(this._to[i], this._u[i]);
        }
        continue;
      }
      const x = t / d;
      // ease-in-out on the curve parameter
      const e = x * x * (3.0 - 2.0 * x);
      const a = this._from[i].lerp(this._ctrl[i], e);
      const b = this._ctrl[i].lerp(this._to[i], e);
      s.position = a.lerp(b, e);
      s.rotation = this._rots[i] + this._spin[i] * t;
      let sc = 1.0;
      let al = 1.0;
      if (x < POP_SHARE) {
        const p = x / POP_SHARE;
        sc = 0.5 + 0.5 * (1.0 - (1.0 - p) * (1.0 - p));
        al = minf(1.0, p * 2.5);
      } else if (x > 1.0 - LAND_SHARE) {
        const q = (x - (1.0 - LAND_SHARE)) / LAND_SHARE;
        sc = 1.0 - 0.4 * q;
        al = 1.0 - q * q;
      }
      s.scale = Vector2.ONE.mul(this._size[i] * sc);
      s.modulate = new Color(1.0, 1.0, 1.0, al);
      s.visible = true;
    }
    if (this._live <= 0) {
      this._live = 0;
      this.set_process(false);
    }
  }

  /** The stream has landed: a small pale-green ring and a few sparkles. */
  _flourish(at, u) {
    if (this.rings != null) {
      this.rings.emit(at, 8.0 * u, 36.0 * u, 2.0 * u, LAND_COLOR, 0.25, 0.85, 0.0, FxRingPool.EASE_OUT);
    }
    if (this.particles == null) {
      return;
    }
    const white = FxTex.white();
    for (let k = 0; k < 3; k++) {
      const dir = Vector2.from_angle(randf() * TAU);
      const p = at.add(dir.mul(randf_range(4.0, 14.0) * u));
      const sz = randf_range(4.0, 6.0) * u;
      this.particles.emit(white, p, p.add(dir.mul(14.0 * u)), 0.3, LAND_COLOR, new Vector2(sz, sz).mul(0.4), new Vector2(sz, sz),
        1.0, 0.0, FxParticles2D.MOVE_OUT, 0.0, PI * 0.25, 0.0, true);
    }
  }

  _take() {
    for (let i = 0; i < this._spr.size(); i++) {
      if (this._on[i] === 0) {
        return i;
      }
    }
    if (this._spr.size() < MAX_NOTES) {
      this._add_slot();
      return this._spr.size() - 1;
    }
    return -1;
  }

  _add_slot() {
    const s = new Sprite2D();
    s.texture = FxTex.mini_bill();
    s.visible = false;
    s.z_index = 2;
    this.add_child(s);
    this._spr.append(s);
    this._on.append(0);
    this._land.append(0);
    this._age.append(0.0);
    this._delay.append(0.0);
    this._dur.append(0.3);
    this._from.append(Vector2.ZERO);
    this._to.append(Vector2.ZERO);
    this._ctrl.append(Vector2.ZERO);
    this._rots.append(0.0);
    this._spin.append(0.0);
    this._size.append(1.0);
    this._u.append(1.0);
  }
}

export default SpendStream;
