// Port of scripts/v3/fx/fx_shine.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import { Node2D, Vector2, Rect2, Shader, ShaderMaterial, minf, maxf } from '../../../gd/index.js';
import { FxTex } from './fx_tex.js';

/**
 * J6 delta-pill shine: a white diagonal band (30% of the pill width, 20 deg
 * skew, alpha 0.8) sweeps left -> right across the control in 0.15 s while
 * the whole pill whitens briefly (alpha 0.3, 0.1 s). Drawn by a shader that
 * masks itself to the control's rounded rect, so no clipping is needed.
 * Added by Fx.ui_shine() as a Node2D child of the control: containers ignore
 * it, it inherits the control's transform / visibility and never eats input.
 */

const BAND_WIDTH = 0.3;
const SKEW = 0.364;               // tan(20 deg)
const BAND_ALPHA = 0.8;
const SWEEP_TIME = 0.15;
const WHITEN_ALPHA = 0.3;
const WHITEN_TIME = 0.1;

const SHADER_CODE = `
shader_type canvas_item;

uniform vec2 rect_size = vec2(100.0, 40.0);
uniform float radius = 20.0;
uniform float band_pos = -1.0;
uniform float band_width = 0.3;
uniform float skew = 0.364;
uniform float band_alpha = 0.8;
uniform float whiten = 0.0;

float rr_sdf(vec2 p, vec2 b, float r) {
	vec2 q = abs(p) - b + vec2(r);
	return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

void fragment() {
	vec2 px = UV * rect_size;
	float d = rr_sdf(px - rect_size * 0.5, rect_size * 0.5, radius);
	float mask = clamp(0.5 - d, 0.0, 1.0);
	float x = (px.x + px.y * skew) / max(rect_size.x, 1.0);
	float half_w = band_width * 0.5;
	float b = 1.0 - smoothstep(half_w * 0.6, half_w, abs(x - band_pos));
	float a = max(b * band_alpha, whiten);
	COLOR = vec4(1.0, 1.0, 1.0, a * mask);
}
`;

export class FxShine extends Node2D {
  static BAND_WIDTH = BAND_WIDTH;
  static SKEW = SKEW;
  static BAND_ALPHA = BAND_ALPHA;
  static SWEEP_TIME = SWEEP_TIME;
  static WHITEN_ALPHA = WHITEN_ALPHA;
  static WHITEN_TIME = WHITEN_TIME;
  static SHADER_CODE = SHADER_CODE;

  rect_size = new Vector2(100.0, 40.0);
  _mat = null;
  _tw = null;

  static _shader = null;

  constructor() {
    super();
    this.name = 'FxShine';
    if (FxShine._shader == null) {
      FxShine._shader = new Shader();
      FxShine._shader.code = SHADER_CODE;
    }
    this._mat = new ShaderMaterial();
    this._mat.shader = FxShine._shader;
    this._mat.set_shader_parameter('band_width', BAND_WIDTH);
    this._mat.set_shader_parameter('skew', SKEW);
    this._mat.set_shader_parameter('band_alpha', BAND_ALPHA);
    this.material = this._mat;
    this.z_index = 5;
    this.visible = false;
  }

  /**
   * Plays the sweep over a control of `size`. corner_radius < 0 = pill
   * (half the height).
   */
  play(size, corner_radius = -1.0) {
    this.rect_size = size.copy();
    const r = corner_radius >= 0.0 ? corner_radius : size.y * 0.5;
    this._mat.set_shader_parameter('rect_size', size);
    this._mat.set_shader_parameter('radius', minf(r, minf(size.x, size.y) * 0.5));
    const w = maxf(size.x, 1.0);
    const end_pos = 1.0 + BAND_WIDTH * 0.5 + size.y * SKEW / w;
    this._set_band(-BAND_WIDTH * 0.5);
    this._set_whiten(WHITEN_ALPHA);
    this.visible = true;
    this.queue_redraw();
    if (this._tw != null && this._tw.is_valid()) {
      this._tw.kill();
    }
    this._tw = this.create_tween();
    this._tw.set_parallel(true);
    this._tw.tween_method(this.cb('_set_band'), -BAND_WIDTH * 0.5, end_pos, SWEEP_TIME);
    this._tw.tween_method(this.cb('_set_whiten'), WHITEN_ALPHA, 0.0, WHITEN_TIME);
    this._tw.chain().tween_callback(this.cb('_done'));
  }

  _set_band(v) {
    this._mat.set_shader_parameter('band_pos', v);
  }

  _set_whiten(v) {
    this._mat.set_shader_parameter('whiten', v);
  }

  _done() {
    this.visible = false;
  }

  _draw() {
    this.draw_texture_rect(FxTex.white(), new Rect2(Vector2.ZERO, this.rect_size), false);
  }
}

export default FxShine;
