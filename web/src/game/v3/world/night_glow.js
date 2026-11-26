// Port of scripts/v3/world/night_glow.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  RefCounted, Shader, ShaderMaterial, SurfaceTool, Mesh, MeshInstance3D, GeometryInstance3D, Vector2, Vector3, Color,
  fmt,
} from '../../../gd/index.js';

/**
 * Cheap night lighting for the day / night cycle (no real-time lights).
 * One unshaded ADDITIVE shader draws every glow the cycle needs from plain
 * merged quads; the vertex colour's alpha picks the kind:
 *   a < 0.2   BEAM   flat quad, UV.x along the beam (0 = lamp), UV.y across
 *   a < 0.4   POOL   flat radial pool of light on the ground
 *   a < 0.6   FIRE   camera-facing radial glow that flickers
 *   else      BULB   camera-facing radial glow, steady
 * Camera-facing quads are 4 vertices AT the centre with the corner offset
 * (metres, view space) in UV2: the vertex shader spreads them, so a whole
 * vehicle's head + tail lights and its beam are ONE mesh / one draw call.
 * The material's `night` uniform (0..1) is the only per-frame update;
 * owners hide the nodes outright while it is 0 (no draw calls by day).
 */

const K_BEAM = 0.0;
const K_POOL = 0.3;
const K_FIRE = 0.5;
const K_BULB = 1.0;
/** Camera-facing glows are pulled this far toward the camera (m, view
 *  space) so a lamp on a vehicle's nose is not half hidden by its body. */
const PULL = 0.6;


/** Mesh builder: call add_* any number of times, then commit(). (Inner class NightGlow.Builder.) */
export class NightGlowBuilder extends RefCounted {
  st = null;

  constructor() {
    super();
    this.st = new SurfaceTool();
    this.st.begin(Mesh.PRIMITIVE_TRIANGLES);
  }

  /** Camera-facing glow of radius `r` (m) at `p` (FIRE flickers, BULB steady). */
  glow(p, r, col, flicker = false) {
    const k = flicker ? NightGlow.K_FIRE : NightGlow.K_BULB;
    const c = new Color(col.r, col.g, col.b, k);
    const corners = [new Vector2(-1, -1), new Vector2(1, -1), new Vector2(1, 1), new Vector2(-1, 1)];
    const v = [0, 1, 2, 0, 2, 3];
    for (const i of v) {
      const o = corners[i];
      this.st.set_color(c);
      this.st.set_uv(new Vector2(o.x * 0.5 + 0.5, 0.5 - o.y * 0.5));
      this.st.set_uv2(o.mul(r));
      this.st.add_vertex(p);
    }
  }

  /** Flat radial pool of light (radius r) on the plane y = p.y. */
  pool(p, r, col) {
    const c = new Color(col.r, col.g, col.b, NightGlow.K_POOL);
    this._quad([p.add(new Vector3(-r, 0, -r)), p.add(new Vector3(r, 0, -r)), p.add(new Vector3(r, 0, r)), p.add(new Vector3(-r, 0, r))],
      [new Vector2(0, 0), new Vector2(1, 0), new Vector2(1, 1), new Vector2(0, 1)], c);
  }

  /** Flat beam from `from` along +X (local) `length` m, widening w0 -> w1. */
  beam(from, length, w0, w1, col) {
    const c = new Color(col.r, col.g, col.b, NightGlow.K_BEAM);
    const a = from.add(new Vector3(0, 0, -w0 * 0.5));
    const b = from.add(new Vector3(length, 0, -w1 * 0.5));
    const d = from.add(new Vector3(length, 0, w1 * 0.5));
    const e = from.add(new Vector3(0, 0, w0 * 0.5));
    this._quad([a, b, d, e], [new Vector2(0, 0), new Vector2(1, 0), new Vector2(1, 1), new Vector2(0, 1)], c);
  }

  _quad(p, uv, c) {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.st.set_color(c);
      this.st.set_uv(uv[i]);
      this.st.set_uv2(Vector2.ZERO);
      this.st.add_vertex(p[i]);
    }
  }

  commit() {
    return this.st.commit();
  }
}


export class NightGlow extends RefCounted {
  static K_BEAM = K_BEAM;
  static K_POOL = K_POOL;
  static K_FIRE = K_FIRE;
  static K_BULB = K_BULB;
  static PULL = PULL;

  static _shader = null;


  static shader() {
    if (NightGlow._shader != null) {
      return NightGlow._shader;
    }
    NightGlow._shader = new Shader();
    NightGlow._shader.code = fmt(`
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, shadows_disabled, fog_disabled;
uniform float night = 0.0;
uniform float gain = 1.0;
varying float v_kind;
varying vec3 v_col;
varying float v_seed;
void vertex() {
	v_kind = COLOR.a;
	v_col = COLOR.rgb;
	vec4 c = MODELVIEW_MATRIX * vec4(VERTEX, 1.0);
	if (COLOR.a > 0.4) {
		c.xy += UV2;
		c.z += %f;
	}
	v_seed = MODEL_MATRIX[3].x * 1.7 + MODEL_MATRIX[3].z * 2.3 + VERTEX.x * 3.1;
	POSITION = PROJECTION_MATRIX * c;
}
void fragment() {
	float a;
	if (v_kind < 0.2) {
		float along = clamp(UV.x, 0.0, 1.0);
		float across = abs(UV.y * 2.0 - 1.0);
		a = (1.0 - along) * (1.0 - along) * (1.0 - across * across) * smoothstep(0.0, 0.12, along);
	} else {
		float r = length(UV * 2.0 - 1.0);
		float f = clamp(1.0 - r, 0.0, 1.0);
		a = f * f;
		if (v_kind > 0.4) {
			a += smoothstep(0.45, 0.0, r) * 0.9;
		}
		if (v_kind > 0.4 && v_kind < 0.6) {
			a *= 0.78 + 0.14 * sin(TIME * 9.0 + v_seed) + 0.08 * sin(TIME * 23.0 + v_seed * 1.3);
		}
	}
	ALBEDO = v_col * (a * night * gain);
}
`, PULL);
    return NightGlow._shader;
  }


  static make_material(gain = 1.0) {
    const m = new ShaderMaterial();
    m.shader = NightGlow.shader();
    m.set_shader_parameter('night', 0.0);
    m.set_shader_parameter('gain', gain);
    return m;
  }


  /** Mesh builder: call add_* any number of times, then commit(). */
  static Builder = NightGlowBuilder;


  /** A MeshInstance3D for a built mesh: no shadows, a generous custom AABB
   *  (camera-facing corners all sit on their centre vertex), hidden. */
  static make_instance(mesh, mat, aabb_pad = 3.0) {
    const mi = new MeshInstance3D();
    mi.mesh = mesh;
    mi.material_override = mat;
    mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    mi.gi_mode = GeometryInstance3D.GI_MODE_DISABLED;
    const bb = mesh.get_aabb();
    mi.custom_aabb = bb.grow(aabb_pad);
    mi.visible = false;
    return mi;
  }
}
