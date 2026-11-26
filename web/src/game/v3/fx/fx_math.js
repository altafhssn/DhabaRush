// Port of scripts/v3/fx/fx_math.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import { RefCounted, clampf, cos, pow, PI } from '../../../gd/index.js';

/**
 * Easing helpers shared by the FX scripts. Pure functions, no allocation,
 * safe to call from hot _process loops. Input u is clamped to 0..1.
 */

const BACK_C1 = 1.70158;
const BACK_C3 = BACK_C1 + 1.0;

export class FxMath extends RefCounted {
  static BACK_C1 = BACK_C1;
  static BACK_C3 = BACK_C3;

  static out_quad(u) {
    const v = 1.0 - clampf(u, 0.0, 1.0);
    return 1.0 - v * v;
  }

  static in_quad(u) {
    const c = clampf(u, 0.0, 1.0);
    return c * c;
  }

  static out_cubic(u) {
    const v = 1.0 - clampf(u, 0.0, 1.0);
    return 1.0 - v * v * v;
  }

  static in_out_sine(u) {
    return 0.5 - 0.5 * cos(PI * clampf(u, 0.0, 1.0));
  }

  /** easeOutBack: 0 -> ~1.10 overshoot -> 1 (Tween.TRANS_BACK / EASE_OUT). */
  static out_back(u) {
    const v = clampf(u, 0.0, 1.0) - 1.0;
    return 1.0 + BACK_C3 * v * v * v + BACK_C1 * v * v;
  }

  static out_expo(u) {
    const c = clampf(u, 0.0, 1.0);
    if (c >= 1.0) {
      return 1.0;
    }
    return 1.0 - pow(2.0, -10.0 * c);
  }

  /** "Slight ease-in" used by the reward stream (between linear and quad). */
  static in_soft(u) {
    const c = clampf(u, 0.0, 1.0);
    return c * (0.55 + 0.45 * c);
  }
}

export default FxMath;
