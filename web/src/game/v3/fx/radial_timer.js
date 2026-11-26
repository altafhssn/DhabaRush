// Port of scripts/v3/fx/radial_timer.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  MeshInstance3D, GeometryInstance3D, QuadMesh, Shader, ShaderMaterial, Vector2, Vector3,
  clampf, maxf, minf, lerpf, floorf, absf, is_bool,
} from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { FxMath } from './fx_math.js';

/**
 * J4 radial service timer: a billboard quad drawn by a shader, above a staff
 * member's head. Made by Fx.make_radial_timer(anchor) and parented to the
 * anchor (staff / station node), so it follows it. One per staff member;
 * reuse it for every service (start -> finish -> start ...).
 *
 * Look (spec J4 + critic):
 * - Disc black alpha 0.55; progress band r 0.42R..0.94R light green #7ED36F
 *   filling CLOCKWISE from 12 o'clock; 2 px dark green rim #2E6B2A.
 * - Spawn: scale 0 -> 1.035 (0.12 s, ease-out) -> 1.0 (settled 0.25 s),
 *   alpha 0 -> 1 over 0.15 s. While popping in it is drawn as a FULL green
 *   ring with a dark hole; at full size (0.12 s) it snaps to the dark disc
 *   with the real (tiny) sliver.
 * - The arc advances in ~8 degree steps at 10-20 Hz, not smoothly.
 * - Finish: scale 1 -> 0.27 and alpha 1 -> 0.2 over 0.11 s (ease-in quad),
 *   then hidden. No check mark, flash or particles.
 * - Frozen while paused (pause(true)) or while Game.sim_paused.
 *
 * Two ways to drive it: start(duration) runs the clock itself (emits
 * `completed` at 100% and, if auto_finish, shrinks out); or start(0) and
 * call set_progress(p) every frame from your own service timer.
 */

/** World diameter: 47 px at gameplay zoom = 0.346 m (0.34 x character height). */
const DIAMETER = 0.346;
/**
 * Centre above the anchor's origin (feet): head top (1.0) + 0.55 x diameter
 * on screen = 0.55 x 0.346 / cos(50 deg) of world height.
 */
const DEFAULT_OFFSET = Object.freeze(new Vector3(0.0, 1.30, 0.0));
const STEP = 8.0 / 360.0;
const MIN_PUSH = 0.05;            // <= 20 Hz arc updates
const SLIVER = 0.018;             // the "0 %" sliver
const POP_TIME = 0.12;
const POP_PEAK = 1.035;
const SETTLE_TIME = 0.25;
const FADE_IN = 0.15;
const FINISH_TIME = 0.11;
const FINISH_SCALE = 0.27;
const FINISH_ALPHA = 0.2;

const ST_IDLE = 0;
const ST_RUNNING = 1;
const ST_FINISHING = 2;

const SHADER_CODE = `
shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled, shadows_disabled;

uniform float progress = 0.0;
uniform float alpha = 1.0;
uniform vec4 disc_color : source_color = vec4(0.0, 0.0, 0.0, 0.55);
uniform vec4 band_color : source_color = vec4(0.494, 0.827, 0.435, 1.0);
uniform vec4 rim_color : source_color = vec4(0.18, 0.42, 0.165, 1.0);
uniform float band_in = 0.42;
uniform float band_out = 0.94;

void vertex() {
	MODELVIEW_MATRIX = VIEW_MATRIX * mat4(INV_VIEW_MATRIX[0], INV_VIEW_MATRIX[1], INV_VIEW_MATRIX[2], MODEL_MATRIX[3]);
	MODELVIEW_MATRIX = MODELVIEW_MATRIX * mat4(
			vec4(length(MODEL_MATRIX[0].xyz), 0.0, 0.0, 0.0),
			vec4(0.0, length(MODEL_MATRIX[1].xyz), 0.0, 0.0),
			vec4(0.0, 0.0, length(MODEL_MATRIX[2].xyz), 0.0),
			vec4(0.0, 0.0, 0.0, 1.0));
}

void fragment() {
	vec2 p = UV * 2.0 - 1.0;
	float r = length(p);
	float aa = max(fwidth(r), 0.001);
	float disc = 1.0 - smoothstep(1.0 - aa, 1.0, r);
	float ang = atan(p.x, -p.y);
	if (ang < 0.0) {
		ang += 6.2831853;
	}
	float frac = ang / 6.2831853;
	float band = smoothstep(band_in - aa, band_in, r) * (1.0 - smoothstep(band_out - aa, band_out, r));
	float filled = band * step(frac, progress);
	vec4 col = mix(disc_color, band_color, filled);
	float rim = smoothstep(band_out - aa, band_out, r);
	col = mix(col, rim_color, rim);
	ALBEDO = col.rgb;
	ALPHA = col.a * disc * alpha;
}
`;

export class RadialTimer extends MeshInstance3D {
  static DIAMETER = DIAMETER;
  static get DEFAULT_OFFSET() { return DEFAULT_OFFSET.copy(); }
  static STEP = STEP;
  static MIN_PUSH = MIN_PUSH;
  static SLIVER = SLIVER;
  static POP_TIME = POP_TIME;
  static POP_PEAK = POP_PEAK;
  static SETTLE_TIME = SETTLE_TIME;
  static FADE_IN = FADE_IN;
  static FINISH_TIME = FINISH_TIME;
  static FINISH_SCALE = FINISH_SCALE;
  static FINISH_ALPHA = FINISH_ALPHA;
  static ST_IDLE = ST_IDLE;
  static ST_RUNNING = ST_RUNNING;
  static ST_FINISHING = ST_FINISHING;
  static SHADER_CODE = SHADER_CODE;

  /** Shrink out automatically when the self-run clock reaches 100%. */
  auto_finish = true;
  /** Seconds for a self-run service (0 = driven by set_progress). */
  duration = 0.0;
  /** 0..1 service progress (the arc shows it quantised). */
  progress = 0.0;
  /**
   * World-size multiplier (Fx.world_fx_scale(): DIAMETER was tuned for a
   * gameplay camera size of 9.2 m; the integrator's camera is larger).
   */
  size_mult = 1.0;

  _state = ST_IDLE;
  _paused = false;
  _t = 0.0;
  _done_emitted = false;
  _shown = -1.0;
  _since_push = 0.0;
  _alpha = -1.0;
  _mat = null;

  static _shader = null;
  static _quad = null;

  constructor() {
    super();
    this.add_signals('completed');
    this.name = 'RadialTimer';
    if (RadialTimer._quad == null) {
      RadialTimer._quad = new QuadMesh();
      RadialTimer._quad.size = new Vector2(DIAMETER, DIAMETER);
    }
    if (RadialTimer._shader == null) {
      RadialTimer._shader = new Shader();
      RadialTimer._shader.code = SHADER_CODE;
    }
    this.mesh = RadialTimer._quad;
    this.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    this._mat = new ShaderMaterial();
    this._mat.shader = RadialTimer._shader;
    this._mat.render_priority = 10;
    this.material_override = this._mat;
    this.position = DEFAULT_OFFSET;
    this.visible = false;
  }

  /**
   * Idle timers do not tick (they are reused for every service, so a dhaba
   * full of finished timers costs nothing per frame).
   */
  _ready() {
    if (this._state === ST_IDLE) {
      this.set_process(false);
    }
  }

  /**
   * Pops the timer in and (re)starts the service at 0%. duration > 0 runs the
   * clock here; duration 0 waits for set_progress(). Safe to call while a
   * finish() shrink is still playing (restarts cleanly).
   */
  start(service_seconds = 0.0) {
    this.duration = maxf(service_seconds, 0.0);
    this.progress = 0.0;
    this._state = ST_RUNNING;
    this._t = 0.0;
    this._done_emitted = false;
    this._since_push = 0.0;
    this.scale = new Vector3(0.001, 0.001, 0.001);
    this._set_alpha(0.0);
    this._push_arc(1.0);
    this.visible = true;
    this.set_process(true);
  }

  /**
   * Sets progress 0..1 (from an external service clock). Starts the timer
   * (with its pop-in) if it was idle.
   */
  set_progress(p) {
    if (this._state !== ST_RUNNING) {
      this.start(0.0);
    }
    this.progress = clampf(p, 0.0, 1.0);
  }

  pause(on) {
    this._paused = on;
  }

  is_paused() {
    return this._paused;
  }

  /** True while visible and counting (not idle, not shrinking out). */
  is_running() {
    return this._state === ST_RUNNING;
  }

  /** Shrinks out over 0.11 s, then hides. Idempotent. */
  finish() {
    if (this._state !== ST_RUNNING) {
      return;
    }
    this._state = ST_FINISHING;
    this._t = 0.0;
  }

  /** Hides immediately (no animation). */
  stop() {
    this._state = ST_IDLE;
    this.visible = false;
    this.set_process(false);
  }

  _process(delta) {
    if (this._state === ST_IDLE) {
      return;
    }
    this._t += delta;
    if (this._state === ST_FINISHING) {
      const u = clampf(this._t / FINISH_TIME, 0.0, 1.0);
      const e = u * u;
      const s = lerpf(1.0, FINISH_SCALE, e) * this.size_mult;
      this.scale = new Vector3(s, s, s);
      this._set_alpha(lerpf(1.0, FINISH_ALPHA, e));
      if (u >= 1.0) {
        this._state = ST_IDLE;
        this.visible = false;
        this.set_process(false);
      }
      return;
    }
    // RUNNING: pop-in visuals.
    let sc = 1.0;
    if (this._t < POP_TIME) {
      sc = POP_PEAK * FxMath.out_cubic(this._t / POP_TIME);
    } else if (this._t < SETTLE_TIME) {
      sc = lerpf(POP_PEAK, 1.0, FxMath.in_out_sine((this._t - POP_TIME) / (SETTLE_TIME - POP_TIME)));
    }
    sc = maxf(sc, 0.001) * this.size_mult;
    this.scale = new Vector3(sc, sc, sc);
    this._set_alpha(clampf(this._t / FADE_IN, 0.0, 1.0));
    // Service clock.
    if (this.duration > 0.0 && !this._paused && !this._sim_paused()) {
      this.progress = minf(1.0, this.progress + delta / this.duration);
    }
    // Arc: full ring while popping in, then the stepped real progress.
    this._since_push += delta;
    if (this._t < POP_TIME) {
      this._push_arc(1.0);
    } else {
      let q = maxf(floorf(this.progress / STEP) * STEP, SLIVER);
      if (this.progress >= 1.0) {
        q = 1.0;
      }
      if (q !== this._shown && (this._since_push >= MIN_PUSH || this._shown >= 0.999 || q >= 1.0)) {
        this._push_arc(q);
      }
    }
    if (this.duration > 0.0 && this.progress >= 1.0 && !this._done_emitted) {
      this._done_emitted = true;
      this.completed.emit();
      if (this.auto_finish && this._state === ST_RUNNING && this.progress >= 1.0) {
        this.finish();
      }
    }
  }

  _push_arc(q) {
    this._shown = q;
    this._since_push = 0.0;
    this._mat.set_shader_parameter('progress', q);
  }

  _set_alpha(a) {
    if (absf(a - this._alpha) < 0.002) {
      return;
    }
    this._alpha = a;
    this._mat.set_shader_parameter('alpha', a);
  }

  _sim_paused() {
    const v = Game.get('sim_paused');
    return is_bool(v) && Boolean(v);
  }
}

export default RadialTimer;
