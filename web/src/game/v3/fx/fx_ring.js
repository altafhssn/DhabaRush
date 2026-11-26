// Port of scripts/v3/fx/fx_ring.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import { Node2D, Vector2, Color, TAU, maxi, int } from '../../../gd/index.js';

/**
 * One circle outline (or arc) with an optional soft fill, drawn with
 * draw_arc so the stroke stays 2-3 px thick at any radius (a scaled ring
 * texture would fatten). Driven by FxRingPool; call queue_redraw() after
 * changing fields.
 */
export class FxRing extends Node2D {
  radius = 10.0;
  width = 2.0;
  color = Color.WHITE;
  /** Alpha multiplier of the solid fill inside the ring (0 = outline only). */
  fill_alpha = 0.0;
  arc_from = 0.0;
  arc_len = TAU;

  _draw() {
    if (this.radius <= 0.5 || this.color.a <= 0.004) {
      return;
    }
    if (this.fill_alpha > 0.0) {
      this.draw_circle(Vector2.ZERO, this.radius, new Color(this.color.r, this.color.g, this.color.b, this.color.a * this.fill_alpha));
    }
    if (this.arc_len >= TAU - 0.001) {
      this.draw_arc(Vector2.ZERO, this.radius, 0.0, TAU, 48, this.color, this.width, true);
    } else {
      const pts = maxi(6, int(32.0 * this.arc_len / TAU) + 2);
      this.draw_arc(Vector2.ZERO, this.radius, this.arc_from, this.arc_from + this.arc_len, pts, this.color, this.width, true);
    }
  }
}

export default FxRing;
