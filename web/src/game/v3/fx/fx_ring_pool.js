// Port of scripts/v3/fx/fx_ring_pool.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import { Node2D, Vector2, Color, TAU, mini, maxf, clampf, lerpf } from '../../../gd/index.js';
import { FxRing } from './fx_ring.js';
import { FxMath } from './fx_math.js';

/**
 * Pooled expanding rings / arcs (J8 tap ripple, J11 reveal ring, J12 shock
 * rings, swoosh and HUD-receive arcs). Hand-animated like FxParticles2D.
 */

const EASE_LINEAR = 0;
const EASE_OUT = 1;      // quad ease-out
const EASE_IN = 2;       // quad ease-in
const EASE_OUT_CUBIC = 3;

export class FxRingPool extends Node2D {
  static EASE_LINEAR = EASE_LINEAR;
  static EASE_OUT = EASE_OUT;
  static EASE_IN = EASE_IN;
  static EASE_OUT_CUBIC = EASE_OUT_CUBIC;

  max_count = 32;

  _rings = [];
  _alive = [];
  _ease = [];
  _age = [];
  _life = [];
  _delay = [];
  _r0 = [];
  _r1 = [];
  _a0 = [];
  _a1 = [];
  _arc0 = [];
  _arc_spin = [];
  _col = [];
  _cursor = 0;
  _live = 0;

  warm(n) {
    while (this._rings.size() < mini(n, this.max_count)) {
      this._add_slot();
    }
  }

  /**
   * Emits one ring at pos (canvas px). Radius r0 -> r1 with `ring_ease`, alpha
   * a0 -> a1 linearly, over `life` seconds after `delay`. arc_len < TAU draws
   * an arc starting at arc_from (radians, 0 = 3 o'clock, clockwise on screen)
   * that rotates by arc_spin rad/s. fill = alpha multiplier of a soft fill.
   * y_scale < 1 squashes the ring into an ellipse (a ring lying on the
   * isometric floor: build dust, hire arrival; feel sprint 2026-10-26).
   */
  emit(pos, r0, r1, width, color, life,
    a0 = 1.0, a1 = 0.0, ring_ease = EASE_OUT, delay = 0.0,
    arc_from = 0.0, arc_len = TAU, arc_spin = 0.0, fill = 0.0,
    y_scale = 1.0) {
    if (life <= 0.0) {
      return;
    }
    const i = this._take();
    if (i < 0) {
      return;
    }
    const r = this._rings[i];
    r.position = pos;
    r.width = width;
    r.fill_alpha = fill;
    r.arc_len = arc_len;
    r.arc_from = arc_from;
    r.radius = r0;
    r.scale = new Vector2(1.0, y_scale);
    r.color = color.with_a(0.0);
    r.visible = false;
    this._alive[i] = 1;
    this._ease[i] = ring_ease;
    this._age[i] = 0.0;
    this._life[i] = life;
    this._delay[i] = maxf(delay, 0.0);
    this._r0[i] = r0;
    this._r1[i] = r1;
    this._a0[i] = a0;
    this._a1[i] = a1;
    this._arc0[i] = arc_from;
    this._arc_spin[i] = arc_spin;
    this._col[i] = color.copy();
    this._live += 1;
  }

  clear() {
    for (let i = 0; i < this._rings.size(); i++) {
      if (this._alive[i] === 1) {
        this._alive[i] = 0;
        this._rings[i].visible = false;
      }
    }
    this._live = 0;
  }

  _take() {
    const n = this._rings.size();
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
    const r = new FxRing();
    r.visible = false;
    this.add_child(r);
    this._rings.append(r);
    this._alive.append(0);
    this._ease.append(0);
    this._age.append(0.0);
    this._life.append(1.0);
    this._delay.append(0.0);
    this._r0.append(0.0);
    this._r1.append(0.0);
    this._a0.append(1.0);
    this._a1.append(0.0);
    this._arc0.append(0.0);
    this._arc_spin.append(0.0);
    this._col.append(Color.WHITE);
  }

  _process(delta) {
    if (this._live === 0) {
      return;
    }
    for (let i = 0; i < this._rings.size(); i++) {
      if (this._alive[i] === 0) {
        continue;
      }
      const r = this._rings[i];
      const age = this._age[i] + delta;
      this._age[i] = age;
      const t = age - this._delay[i];
      if (t < 0.0) {
        continue;
      }
      const life = this._life[i];
      if (t >= life) {
        this._alive[i] = 0;
        r.visible = false;
        this._live -= 1;
        continue;
      }
      r.visible = true;
      const u = t / life;
      let m = u;
      const e = this._ease[i];
      if (e === EASE_OUT) {
        m = FxMath.out_quad(u);
      } else if (e === EASE_IN) {
        m = FxMath.in_quad(u);
      } else if (e === EASE_OUT_CUBIC) {
        m = FxMath.out_cubic(u);
      }
      r.radius = lerpf(this._r0[i], this._r1[i], m);
      const c = this._col[i].copy();
      c.a *= clampf(lerpf(this._a0[i], this._a1[i], u), 0.0, 1.0);
      r.color = c;
      r.arc_from = this._arc0[i] + this._arc_spin[i] * t;
      r.queue_redraw();
    }
  }
}

export default FxRingPool;
