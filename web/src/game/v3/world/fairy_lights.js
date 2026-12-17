// Port of scripts/v3/world/fairy_lights.gd @ 4d42830+ (Stage 3, 17 Dec 2026, Godot 4.7.2). Keep in step.
import {
  Node, MeshInstance3D, GeometryInstance3D, Shader, ShaderMaterial, ResourceLoader, Vector2, Vector3, Color, load, str,
  maxf, is_instance_valid,
} from '../../../gd/index.js';

/**
 * Festive fairy lights (user request #12, 2026-10-20). ART bakes the bulbs
 * into dhaba_v3.glb / street_v3.glb as MeshInstance3D nodes named
 * "fairy_bulb_<string>" (one node per string or string group, every bulb a
 * separate small mesh island) with the bulb colour in the vertex colour and
 * an animation code in its alpha (tools/blender/v3_exterior.py):
 *   a <  0.5: twinkle, phase = 2a (random per bulb)
 *   a >= 0.5: chase, step = round(4 * (2a - 1)) = 0..3 along the string
 * This driver gives every such node one of two POOLED ShaderMaterials (one
 * for twinkling strings, one for chase strings - shared by all nodes, built
 * once from res://assets/models/fairy_bulb_material.tres). The shader runs the
 * animation on the GPU from TIME: brightness 0.6..1.0 at 1.5..3 Hz per bulb,
 * chase strings step every 0.18 s, a x1.25 boost so the bulbs read slightly
 * brighter than the daylight scene (always on). No lights, no per-bulb nodes,
 * no per-frame CPU work; shadows off.
 *
 * API: attach(root) -> int (strings found), set_brightness(low, high),
 * set_boost(boost) (day / night cycle), set_speed(mult), strings.
 */

const MATERIAL_PATH = 'res://assets/models/fairy_bulb_material.tres';
const PREFIX = 'fairy_bulb_';
/** Strings that run a chase pattern (the rest twinkle). */
const CHASE_KEYS = ['sign_top', 'sign_bottom', 'gate_board', 'parking_board', 'gumti'];
const CHASE_STEP = 0.18;
const TWINKLE_HZ = new Vector2(1.5, 3.0);

export class FairyLights extends Node {
  static MATERIAL_PATH = MATERIAL_PATH;
  static PREFIX = PREFIX;
  static CHASE_KEYS = CHASE_KEYS;
  static CHASE_STEP = CHASE_STEP;
  static get TWINKLE_HZ() { return TWINKLE_HZ.copy(); }

  static _mat_twinkle = null;
  static _mat_chase = null;

  /** Every bulb string node driven by this node. */
  strings = [];
  /** False by day: the strings are hidden (art audit M4 / S9, 4 Nov). */
  _lit = true;


  /** Finds every fairy_bulb_* mesh under `root` and gives it the shared
   *  material. Safe to call again for a new root (e.g. a rebuilt world). */
  attach(root) {
    if (root == null) {
      return 0;
    }
    FairyLights._ensure_materials();
    let n = 0;
    const stack = [root];
    while (!stack.is_empty()) {
      const node = stack.pop_back();
      for (const c of node.get_children()) {
        stack.append(c);
      }
      if (node instanceof MeshInstance3D && str(node.name).begins_with(PREFIX)) {
        const mi = node;
        if (this.strings.has(mi)) {
          continue;
        }
        const key = str(mi.name).substr(PREFIX.length);
        mi.material_override = FairyLights._is_chase(key) ? FairyLights._mat_chase : FairyLights._mat_twinkle;
        mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
        mi.gi_mode = GeometryInstance3D.GI_MODE_DISABLED;
        mi.visible = this._lit;
        this.strings.append(mi);
        n += 1;
      }
    }
    return n;
  }


  /** Twinkle range (shared by every string). */
  set_brightness(low, high) {
    FairyLights._ensure_materials();
    for (const m of [FairyLights._mat_twinkle, FairyLights._mat_chase]) {
      const sm = m;
      sm.set_shader_parameter('low', low);
      sm.set_shader_parameter('high', high);
    }
  }


  /** Overall bulb boost (1.25 = the daylight look; DayNight raises it at night). */
  set_boost(boost) {
    FairyLights._ensure_materials();
    for (const m of [FairyLights._mat_twinkle, FairyLights._mat_chase]) {
      const sm = m;
      sm.set_shader_parameter('boost', boost);
    }
  }


  /** Shows the bulb strings only from dusk (art audit M4 / S9, 4 Nov): hidden by
   *  day, which also saves their triangles. DayNight calls it with night > 0.02. */
  set_lit(on) {
    if (on === this._lit) {
      return;
    }
    this._lit = on;
    for (const mi of this.strings) {
      if (is_instance_valid(mi)) {
        mi.visible = on;
      }
    }
  }


  /** Year one, Stage 3 (17 Dec): festival bulb colours. Up to three colours,
   *  each bulb takes one in turn (by its animation code); [] = ART's own colours. */
  set_tint(cols) {
    FairyLights._ensure_materials();
    const on = cols.length > 0 ? 1.0 : 0.0;
    const a = cols.length > 0 ? cols[0] : Color.WHITE;
    const b = cols.length > 1 ? cols[1] : a;
    const c = cols.length > 2 ? cols[2] : b;
    for (const m of [FairyLights._mat_twinkle, FairyLights._mat_chase]) {
      const sm = m;
      sm.set_shader_parameter('tint', on);
      sm.set_shader_parameter('tint_a', FairyLights._lin(a));
      sm.set_shader_parameter('tint_b', FairyLights._lin(b));
      sm.set_shader_parameter('tint_c', FairyLights._lin(c));
    }
  }

  static _lin(c) {
    const l = c.srgb_to_linear();
    return new Vector3(l.r, l.g, l.b);
  }


  /** Animation speed multiplier (1 = spec rates). */
  set_speed(mult) {
    FairyLights._ensure_materials();
    const k = maxf(0.05, mult);
    for (const m of [FairyLights._mat_twinkle, FairyLights._mat_chase]) {
      const sm = m;
      sm.set_shader_parameter('hz_min', TWINKLE_HZ.x * k);
      sm.set_shader_parameter('hz_max', TWINKLE_HZ.y * k);
      sm.set_shader_parameter('chase_step', CHASE_STEP / k);
    }
  }


  static _is_chase(key) {
    for (const v of CHASE_KEYS) {
      if (key.begins_with(str(v))) {
        return true;
      }
    }
    return false;
  }


  static _ensure_materials() {
    if (FairyLights._mat_twinkle != null) {
      return;
    }
    let base = null;
    if (ResourceLoader.exists(MATERIAL_PATH)) {
      const r = load(MATERIAL_PATH);
      base = r instanceof ShaderMaterial ? r : null;
    }
    if (base == null) {
      base = new ShaderMaterial();
      base.shader = FairyLights._fallback_shader();
    }
    FairyLights._mat_twinkle = base.duplicate();
    FairyLights._mat_chase = base.duplicate();
    FairyLights._mat_chase.set_shader_parameter('chase_step', CHASE_STEP);
  }


  /** Used only if ART's material is missing: same encoding, same look. */
  static _fallback_shader() {
    const sh = new Shader();
    sh.code = `
shader_type spatial;
render_mode unshaded, cull_back, shadows_disabled, fog_disabled;
uniform float low = 0.6;
uniform float high = 1.0;
uniform float hz_min = 1.5;
uniform float hz_max = 3.0;
uniform float chase_step = 0.18;
uniform float chase_dim = 0.35;
uniform float boost = 1.25;
uniform float tint = 0.0;
uniform vec3 tint_a = vec3(1.0);
uniform vec3 tint_b = vec3(1.0);
uniform vec3 tint_c = vec3(1.0);
varying vec4 v_col;
void vertex() { v_col = COLOR; }
void fragment() {
	float code = v_col.a;
	float b;
	if (code < 0.5) {
		float ph = code * 2.0;
		float hz = mix(hz_min, hz_max, fract(ph * 7.31 + 0.13));
		b = mix(low, high, 0.5 + 0.5 * sin(6.2831853 * (TIME * hz + ph)));
	} else {
		float s = floor((code - 0.5) * 8.0 + 0.5);
		float now = mod(floor(TIME / chase_step), 4.0);
		b = (abs(s - now) < 0.5) ? high : mix(chase_dim, high, 0.35);
	}
	vec3 c = mix(v_col.rgb / 12.92, pow((v_col.rgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, v_col.rgb));
	if (tint > 0.5) {
		float pick = floor(fract(code * 5.13 + 0.37) * 3.0);
		c = pick < 0.5 ? tint_a : (pick < 1.5 ? tint_b : tint_c);
	}
	ALBEDO = c * b * boost;
}
`;
    return sh;
  }
}
