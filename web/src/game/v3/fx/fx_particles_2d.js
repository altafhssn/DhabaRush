// Port of scripts/v3/fx/fx_particles_2d.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node2D, Sprite2D, Vector2, Color, mini, maxf, clampf, sin, PI,
} from '../../../gd/index.js';
import { FxMath } from './fx_math.js';

/**
 * Pooled screen-space sprites (sparkles, glow puffs, flashes, trail squares),
 * animated by hand in one _process loop: no tweens, no per-frame allocation.
 * Sprites are created on demand up to max_count and then reused; when the
 * pool is full new emits are dropped (they are cosmetic).
 *
 * Positions are in this node's canvas space (the owning CanvasLayer has an
 * identity transform, so that is viewport / unproject_position space).
 * Feel sprint (2026-10-26): optional `gravity` (px/s^2, added on top of the
 * eased from -> to path, so a confetto rises and falls on an arc) and
 * `fade_from` (0..1 of the life: alpha holds at its peak until then, then
 * falls linearly). Both default to the old behaviour.
 */

const MOVE_LINEAR = 0;
const MOVE_OUT = 1;          // quad ease-out
const MOVE_IN = 2;           // quad ease-in
const MOVE_OUT_CUBIC = 3;

export class FxParticles2D extends Node2D {
  static MOVE_LINEAR = MOVE_LINEAR;
  static MOVE_OUT = MOVE_OUT;
  static MOVE_IN = MOVE_IN;
  static MOVE_OUT_CUBIC = MOVE_OUT_CUBIC;

  max_count = 160;

  _spr = [];
  _alive = [];
  _pulse = [];
  _ease = [];
  _age = [];
  _life = [];
  _delay = [];
  _ain = [];
  _apeak = [];
  _stime = [];
  // web: `_rot` is named `_rots` here (Node2D keeps its own rotation in this._rot).
  _rots = [];
  _spin = [];
  _from = [];
  _to = [];
  _s0 = [];
  _s1 = [];
  _col = [];
  _grav = [];
  _fade0 = [];
  _cursor = 0;
  _live = 0;

  warm(n) {
    while (this._spr.size() < mini(n, this.max_count)) {
      this._add_slot();
    }
  }

  /**
   * Emits one sprite.
   * size_from / size_to are in pixels; size_time (<= 0 = whole life) is how
   * long the size change takes. Alpha rises 0 -> alpha_peak over alpha_in
   * seconds, then falls linearly to 0 at the end of life. pulse = twinkle:
   * size and alpha follow sin(pi * u) instead (0 -> peak -> 0).
   */
  emit(tex, pos, to, life, color,
    size_from, size_to, alpha_peak = 1.0, alpha_in = 0.0,
    move_ease = MOVE_OUT, delay = 0.0, rot = 0.0, spin = 0.0,
    pulse = false, size_time = -1.0, gravity = 0.0, fade_from = 0.0) {
    if (tex == null || life <= 0.0) {
      return;
    }
    const i = this._take();
    if (i < 0) {
      return;
    }
    const s = this._spr[i];
    s.texture = tex;
    let ts = tex.get_size();
    if (ts.x < 1.0 || ts.y < 1.0) {
      ts = Vector2.ONE;
    }
    this._alive[i] = 1;
    this._pulse[i] = pulse ? 1 : 0;
    this._ease[i] = move_ease;
    this._age[i] = 0.0;
    this._life[i] = life;
    this._delay[i] = maxf(delay, 0.0);
    this._ain[i] = clampf(alpha_in, 0.0, life * 0.95);
    this._apeak[i] = alpha_peak;
    this._stime[i] = size_time > 0.0 ? size_time : life;
    this._rots[i] = rot;
    this._spin[i] = spin;
    this._from[i] = pos.copy();
    this._to[i] = to.copy();
    this._s0[i] = size_from.div(ts);
    this._s1[i] = size_to.div(ts);
    this._col[i] = color.copy();
    this._grav[i] = gravity;
    this._fade0[i] = clampf(fade_from, 0.0, 0.99);
    s.position = pos;
    s.rotation = rot;
    s.scale = this._s0[i];
    s.modulate = color.with_a(0.0);
    s.visible = false;
    this._live += 1;
  }

  /** Number of sprites currently animating. */
  live_count() {
    return this._live;
  }

  clear() {
    for (let i = 0; i < this._spr.size(); i++) {
      if (this._alive[i] === 1) {
        this._alive[i] = 0;
        this._spr[i].visible = false;
      }
    }
    this._live = 0;
  }

  _take() {
    const n = this._spr.size();
    for (let k = 0; k < n; k++) {
      const i = (this._cursor + k) % n;
      if (this._alive[i] === 0) {
        this._cursor = (i + 1) % n;
        return i;
      }
    }
    if (n < this.max_count) {
      this._add_slot();
      return n;
    }
    return -1;
  }

  _add_slot() {
    const s = new Sprite2D();
    s.centered = true;
    s.visible = false;
    this.add_child(s);
    this._spr.append(s);
    this._alive.append(0);
    this._pulse.append(0);
    this._ease.append(0);
    this._age.append(0.0);
    this._life.append(1.0);
    this._delay.append(0.0);
    this._ain.append(0.0);
    this._apeak.append(1.0);
    this._stime.append(1.0);
    this._rots.append(0.0);
    this._spin.append(0.0);
    this._from.append(Vector2.ZERO);
    this._to.append(Vector2.ZERO);
    this._s0.append(Vector2.ONE);
    this._s1.append(Vector2.ONE);
    this._col.append(Color.WHITE);
    this._grav.append(0.0);
    this._fade0.append(0.0);
  }

  _process(delta) {
    if (this._live === 0) {
      return;
    }
    for (let i = 0; i < this._spr.size(); i++) {
      if (this._alive[i] === 0) {
        continue;
      }
      const s = this._spr[i];
      const age = this._age[i] + delta;
      this._age[i] = age;
      const t = age - this._delay[i];
      if (t < 0.0) {
        continue;
      }
      const life = this._life[i];
      if (t >= life) {
        this._alive[i] = 0;
        s.visible = false;
        this._live -= 1;
        continue;
      }
      s.visible = true;
      const u = t / life;
      let m = u;
      const e = this._ease[i];
      if (e === MOVE_OUT) {
        m = FxMath.out_quad(u);
      } else if (e === MOVE_IN) {
        m = FxMath.in_quad(u);
      } else if (e === MOVE_OUT_CUBIC) {
        m = FxMath.out_cubic(u);
      }
      const g = this._grav[i];
      if (g !== 0.0) {
        s.position = this._from[i].lerp(this._to[i], m).add(new Vector2(0.0, 0.5 * g * t * t));
      } else {
        s.position = this._from[i].lerp(this._to[i], m);
      }
      let a;
      if (this._pulse[i] === 1) {
        const p = sin(PI * u);
        s.scale = this._s0[i].lerp(this._s1[i], p);
        a = this._apeak[i] * p;
      } else {
        s.scale = this._s0[i].lerp(this._s1[i], clampf(t / this._stime[i], 0.0, 1.0));
        const ain = this._ain[i];
        const f0 = maxf(ain, this._fade0[i] * life);
        if (t < ain) {
          a = this._apeak[i] * t / ain;
        } else if (t < f0) {
          a = this._apeak[i];
        } else {
          a = this._apeak[i] * (1.0 - (t - f0) / (life - f0));
        }
      }
      const c = this._col[i].copy();
      c.a *= clampf(a, 0.0, 1.0);
      s.modulate = c;
      if (this._spin[i] !== 0.0) {
        s.rotation = this._rots[i] + this._spin[i] * t;
      }
    }
  }
}

export default FxParticles2D;
