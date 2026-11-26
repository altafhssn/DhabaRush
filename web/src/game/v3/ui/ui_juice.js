// Port of scripts/v3/ui/ui_juice.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, RefCounted, StyleBoxFlat, Geometry2D, Vector2, Rect2, Color,
  randf, randf_range, lerpf, clampf, maxf, sin, int, PI, TAU,
} from '../../../gd/index.js';
import { UiIcon } from './ui_icon.js';

// Pooled screen-space UI juice for ONE CanvasLayer (so it draws above the
// panels/buttons of that layer): sparkles, rings, halo rings, 4-point stars,
// flashes, glows and shine bands (J5, J6 fallback, J8, J11 fallback, J18).
// Everything is drawn in a single _draw from recycled particle records, so a
// burst of taps never allocates nodes. Lives as a direct child of the layer
// (name "UiJuice"); UiKit.juice_for() finds or creates it.

const Kind = Object.freeze({ SPARK: 0, RING: 1, RRING: 2, STAR: 3, FLASH: 4, GLOW: 5, BAND: 6 });


/** GDScript inner class UiJuice.P (one particle record). */
export class P extends RefCounted {
  kind = 0;
  t = 0.0;
  life = 0.2;
  delay = 0.0;
  pos = Vector2.ZERO;
  vel = Vector2.ZERO;
  size0 = 4.0;
  size1 = 4.0;
  rect = new Rect2();
  radius = 0.0;
  color = Color.WHITE;
  alpha0 = 1.0;
  width = 2.0;
}


const SKEW = 0.364;   // tan(20 deg) for the shine band

export class UiJuice extends Control {
  static Kind = Kind;
  static P = P;
  static SKEW = SKEW;

  _live = [];
  _free = [];
  _sb = new StyleBoxFlat();


  constructor() {
    super();
    this.name = 'UiJuice';
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.z_index = 100;
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._sb.anti_aliasing = true;
    this._sb.corner_detail = 6;
    this.set_process(false);
  }


  clear() {
    for (const p of this._live) {
      this._free.append(p);
    }
    this._live.clear();
    this.set_process(false);
    this.queue_redraw();
  }


  _take(kind, life, delay) {
    let p;
    if (this._free.is_empty()) {
      p = new P();
    } else {
      p = this._free.pop_back();
    }
    p.kind = kind;
    p.t = 0.0;
    p.life = maxf(life, 0.01);
    p.delay = maxf(delay, 0.0);
    p.vel = Vector2.ZERO;
    p.alpha0 = 1.0;
    p.color = Color.WHITE;
    p.width = 2.0;
    p.radius = 0.0;
    this._live.append(p);
    this.set_process(true);
    return p;
  }


  // ================================================================ emitters
  /** Squares scattered inside center +/- half_extent drifting outward
   *  drift.x..drift.y px over their life. */
  spark(center, half_extent, count, size_px, drift, life, col = Color.WHITE, delay = 0.0) {
    for (let i = 0; i < count; i++) {
      const p = this._take(Kind.SPARK, life * randf_range(0.8, 1.2), delay + randf_range(0.0, 0.04));
      const off = new Vector2(randf_range(-half_extent.x, half_extent.x), randf_range(-half_extent.y, half_extent.y));
      p.pos = center.add(off);
      const dir = off.length() > 0.5 ? off.normalized() : Vector2.from_angle(randf() * TAU);  // lint-ok: str-length (Vector2.length)
      p.vel = dir.mul(randf_range(drift.x, drift.y));
      p.size0 = randf_range(size_px.x, size_px.y);
      p.color = new Color(col);
    }
  }


  /** Circle outline growing r0 -> r1 (ease-out) while fading from alpha0. */
  ring(center, r0, r1, life, width = 2.5, col = Color.WHITE, alpha0 = 0.8, delay = 0.0) {
    const p = this._take(Kind.RING, life, delay);
    p.pos = center.copy();
    p.size0 = r0;
    p.size1 = r1;
    p.width = width;
    p.color = new Color(col);
    p.alpha0 = alpha0;
  }


  /** Rounded-rect halo at `rect` growing to `scale1` x while fading (J5 ring). */
  rring(rect, radius, scale1, life, width = 2.0, col = Color.WHITE) {
    const p = this._take(Kind.RRING, life, 0.0);
    p.rect = rect.copy();
    p.radius = radius;
    p.size1 = scale1;
    p.width = width;
    p.color = new Color(col);
  }


  /** 4-point star that pops and shrinks. */
  star(center, size_px, life, col = Color.WHITE, delay = 0.0) {
    const p = this._take(Kind.STAR, life, delay);
    p.pos = center.copy();
    p.size0 = size_px;
    p.color = new Color(col);
  }


  /** White overlay on a rounded rect, alpha -> 0 over `life`. */
  flash(rect, radius, alpha, life, col = Color.WHITE) {
    const p = this._take(Kind.FLASH, life, 0.0);
    p.rect = rect.copy();
    p.radius = radius;
    p.alpha0 = alpha;
    p.color = new Color(col);
  }


  /** Soft radial glow growing r0 -> r1; alpha peaks at `peak` (0..1 of life). */
  glow(center, r0, r1, life, col, peak = 0.2, alpha0 = 1.0, delay = 0.0) {
    const p = this._take(Kind.GLOW, life, delay);
    p.pos = center.copy();
    p.size0 = r0;
    p.size1 = r1;
    p.color = new Color(col);
    p.radius = clampf(peak, 0.01, 0.99);
    p.alpha0 = alpha0;
  }


  /** J6 band: white diagonal band (30% width, 20 deg skew, alpha 0.8) sweeping
   *  left -> right across the rounded rect in `life`. */
  band(rect, radius, life) {
    const p = this._take(Kind.BAND, life, 0.0);
    p.rect = rect.copy();
    p.radius = radius;
    p.alpha0 = 0.8;
  }


  // ================================================================ update / draw
  _process(delta) {
    let i = this._live.length - 1;
    while (i >= 0) {
      const p = this._live[i];
      p.t += delta;
      if (p.t >= p.delay + p.life) {
        this._live[i] = this._live[this._live.length - 1];
        this._live.pop_back();
        this._free.append(p);
      }
      i -= 1;
    }
    this.queue_redraw();
    if (this._live.is_empty()) {
      this.set_process(false);
    }
  }


  _draw() {
    for (const p of this._live) {
      const lt = p.t - p.delay;
      if (lt < 0.0) {
        continue;
      }
      const k = clampf(lt / p.life, 0.0, 1.0);
      const out_q = 1.0 - (1.0 - k) * (1.0 - k);
      const out_c = 1.0 - (1.0 - k) * (1.0 - k) * (1.0 - k);
      const c = p.color.copy();
      switch (p.kind) {
        case Kind.SPARK: {
          c.a = p.alpha0 * (1.0 - k);
          const sp = p.pos.add(p.vel.mul(out_q));
          const s = p.size0;
          this.draw_rect(new Rect2(sp.sub(new Vector2(s, s).mul(0.5)), new Vector2(s, s)), c);
          break;
        }
        case Kind.RING:
          c.a = p.alpha0 * (1.0 - k);
          this.draw_arc(p.pos, lerpf(p.size0, p.size1, out_c), 0.0, TAU, 48, c, p.width, true);
          break;
        case Kind.RRING: {
          c.a = 1.0 - k;
          const sc = lerpf(1.0, p.size1, out_c);
          const half = p.rect.size.mul(0.5).mul(sc);
          const rr = new Rect2(p.rect.get_center().sub(half), half.mul(2.0));
          UiIcon.outline(this, UiIcon.rrect_pts(rr, p.radius * sc), c, p.width);
          break;
        }
        case Kind.STAR: {
          c.a = 1.0 - k * 0.6;
          const ss = p.size0 * sin(k * PI) * 0.5;
          if (ss > 0.5) {
            UiIcon.fill(this, UiIcon.star_pts(p.pos, ss, ss * 0.28, 4), c);
          }
          break;
        }
        case Kind.FLASH:
          this._sb.bg_color = new Color(c.r, c.g, c.b, p.alpha0 * (1.0 - k));
          this._sb.set_corner_radius_all(int(p.radius));
          this.draw_style_box(this._sb, p.rect);
          break;
        case Kind.GLOW: {
          const pk = p.radius;
          const a = k < pk ? (k / pk) : (1.0 - k) / (1.0 - pk);
          const rad = lerpf(p.size0, p.size1, out_q);
          for (let j = 0; j < 6; j++) {
            const f = 1.0 - j / 6.0;
            this.draw_circle(p.pos, rad * f, new Color(c.r, c.g, c.b, p.alpha0 * a * 0.2), true, -1.0, true);
          }
          break;
        }
        case Kind.BAND:
          this._draw_band(p, k);
          break;
      }
    }
  }


  _draw_band(p, k) {
    const r = p.rect;
    const bw = r.size.x * 0.3;
    const dx = r.size.y * SKEW;
    const x = lerpf(r.position.x - bw - dx, r.end.x, k);
    const quad = [
      new Vector2(x, r.end.y), new Vector2(x + dx, r.position.y),
      new Vector2(x + dx + bw, r.position.y), new Vector2(x + bw, r.end.y),
    ];
    const clip = UiIcon.rrect_pts(r, p.radius, 4);
    const parts = Geometry2D.intersect_polygons(quad, clip);
    for (const poly of parts) {
      if (poly.length >= 3) {
        this.draw_colored_polygon(poly, new Color(1, 1, 1, p.alpha0));
      }
    }
  }
}

export default UiJuice;
