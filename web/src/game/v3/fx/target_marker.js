// Port of scripts/v3/fx/target_marker.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node3D, MeshInstance3D, Mesh, SurfaceTool, Shader, ShaderMaterial, ResourceLoader,
  Vector2, Vector3, Color, maxf, fmod, sin, atan2, TAU,
} from '../../../gd/index.js';
import { Models } from '../../world/models.js';
import { FxModel } from './fx_model.js';
import { FxMath } from './fx_math.js';

/**
 * J10 tutorial target marker: hovers over the target, its TIP level with
 * the staff member's head (~1.05 m).
 * Owner, 9 Nov ("change the arrow indicator", then "a different colour"):
 * a chunky GREEN down arrow with a white sticker outline (was a spinning
 * saffron pyramid that blended into the sandy yard). It is flat, so it
 * always turns to face the camera instead of spinning.
 * Pop-in scale 0 -> 1.1 -> 1.0 over 0.3 s (back ease-out, grows from the tip);
 * idle bob +-8-10 px (sine, 0.9 s); exit scales to 0 over 0.45 s (ease-in
 * quad), optionally after a delay.
 * Uses the ART model `marker` when USE_GLB (normalised: x/z extent = SIDE),
 * else the code-built arrow.
 */

const MODEL_ID = 'marker';
/** The old ART glb (a squat pyramid); the code-built arrow is used. */
const USE_GLB = false;
/**
 * Top-face side (m). Corner-on, the screen width is SIDE x sqrt(2) = 1.05 m,
 * 35% of the 2.97 m wide FOCUS view (6.44 m tall on the 576x1248 canvas).
 */
const SIDE = 0.74;
const HEIGHT = 1.0;
/** Tip height above the given world point (a floor point): staff head top. */
const TIP_HEIGHT = 1.05;
/** +-9 px at tutorial zoom = 0.046 m of screen = 0.072 m of world height. */
const BOB = 0.072;
const BOB_PERIOD = 0.9;
/**
 * The arrow (m; tip at the origin, pointing down): overall width, head
 * height, shaft width and height, slab depth and the white outline's width.
 */
const ARROW_W = 0.62;
const HEAD_H = 0.42;
const SHAFT_W = 0.28;
const SHAFT_H = 0.42;
const DEPTH = 0.16;
const OUTLINE = 0.05;
const POP_TIME = 0.3;
const EXIT_TIME = 0.45;

const FACE_COLOR = Object.freeze(new Color('2EBD4E'));           // green
const SIDE_COLOR = Object.freeze(new Color('1E8C38'));           // dark green
const OUTLINE_COLOR = Object.freeze(new Color('FFFDF6'));        // white

const ST_HIDDEN = 0;
const ST_SHOWN = 1;
const ST_EXIT = 2;

const SHADER_CODE = `
shader_type spatial;
render_mode unshaded, cull_disabled, shadows_disabled;

uniform vec4 face_color : source_color = vec4(0.18, 0.74, 0.31, 1.0);
uniform vec4 side_color : source_color = vec4(0.12, 0.55, 0.22, 1.0);
uniform vec4 outline_color : source_color = vec4(1.0, 0.99, 0.96, 1.0);

// COLOR.r picks the part: 1 = arrow face, 0.5 = arrow side, 0 = outline.
void fragment() {
	float k = COLOR.r;
	ALBEDO = k > 0.75 ? face_color.rgb : (k > 0.25 ? side_color.rgb : outline_color.rgb);
}
`;

export class TargetMarker extends Node3D {
  static MODEL_ID = MODEL_ID;
  static USE_GLB = USE_GLB;
  static SIDE = SIDE;
  static HEIGHT = HEIGHT;
  static TIP_HEIGHT = TIP_HEIGHT;
  static BOB = BOB;
  static BOB_PERIOD = BOB_PERIOD;
  static ARROW_W = ARROW_W;
  static HEAD_H = HEAD_H;
  static SHAFT_W = SHAFT_W;
  static SHAFT_H = SHAFT_H;
  static DEPTH = DEPTH;
  static OUTLINE = OUTLINE;
  static POP_TIME = POP_TIME;
  static EXIT_TIME = EXIT_TIME;
  static get FACE_COLOR() { return FACE_COLOR.copy(); }
  static get SIDE_COLOR() { return SIDE_COLOR.copy(); }
  static get OUTLINE_COLOR() { return OUTLINE_COLOR.copy(); }
  static ST_HIDDEN = ST_HIDDEN;
  static ST_SHOWN = ST_SHOWN;
  static ST_EXIT = ST_EXIT;
  static SHADER_CODE = SHADER_CODE;

  _spinner = null;
  _state = ST_HIDDEN;
  _t = 0.0;
  _clock = 0.0;
  _scale = 0.0;
  _exit_delay = 0.0;
  _exit_from = 1.0;

  static _mesh = null;
  static _mat = null;

  constructor() {
    super();
    this.name = 'TargetMarker';
    this.visible = false;
  }

  _ready() {
    this._build();
  }

  /** Shows (or re-pops) the marker with its tip at world_pos.y + tip_height. */
  show_at(world_pos, tip_height = TIP_HEIGHT) {
    this._build();
    this.global_position = world_pos.add(new Vector3(0.0, tip_height, 0.0));
    this._state = ST_SHOWN;
    this._t = 0.0;
    this._scale = 0.0;
    this._spinner.scale = new Vector3(0.001, 0.001, 0.001);
    this.visible = true;
  }

  /** Scales out over 0.45 s after `delay` seconds. No-op if not showing. */
  hide_marker(delay = 0.0) {
    if (this._state !== ST_SHOWN) {
      return;
    }
    this._state = ST_EXIT;
    this._t = 0.0;
    this._exit_delay = maxf(delay, 0.0);
    this._exit_from = maxf(this._scale, 0.001);
  }

  /** Hides at once, no animation. */
  hide_now() {
    this._state = ST_HIDDEN;
    this.visible = false;
  }

  is_showing() {
    return this._state === ST_SHOWN;
  }

  _process(delta) {
    if (this._state === ST_HIDDEN) {
      return;
    }
    this._t += delta;
    this._clock = fmod(this._clock + delta, BOB_PERIOD * 100.0);
    let s = 1.0;
    if (this._state === ST_SHOWN) {
      if (this._t < POP_TIME) {
        s = FxMath.out_back(this._t / POP_TIME);
      }
    } else {
      const u = (this._t - this._exit_delay) / EXIT_TIME;
      if (u >= 1.0) {
        this._state = ST_HIDDEN;
        this.visible = false;
        return;
      }
      s = this._exit_from;
      if (u > 0.0) {
        s = this._exit_from * (1.0 - FxMath.in_quad(u));
      }
    }
    this._scale = s;
    const sv = maxf(s, 0.001);
    this._spinner.scale = new Vector3(sv, sv, sv);
    this._spinner.position = new Vector3(0.0, sin(TAU * this._clock / BOB_PERIOD) * BOB, 0.0);
    // Face the camera (flat arrow): turn about Y toward it.
    const cam = this.is_inside_tree() ? this.get_viewport().get_camera_3d() : null;
    if (cam != null) {
      const d = cam.global_position.sub(this.global_position);
      this._spinner.rotation = new Vector3(0.0, atan2(d.x, d.z), 0.0);
    }
  }

  _build() {
    if (this._spinner != null) {
      return;
    }
    this._spinner = new Node3D();
    this._spinner.name = 'Spinner';
    this.add_child(this._spinner);
    if (USE_GLB && ResourceLoader.exists(Models.DIR + MODEL_ID + '.glb')) {
      const model = Models.make(MODEL_ID);
      this._spinner.add_child(model);
      FxModel.normalise_width(model, SIDE, new Vector3(0.5, 0.0, 0.5));
    } else {
      const mi = new MeshInstance3D();
      mi.mesh = TargetMarker._arrow();
      mi.material_override = TargetMarker._material();
      this._spinner.add_child(mi);
    }
    FxModel.no_shadows(this._spinner);
  }

  static _material() {
    if (TargetMarker._mat == null) {
      const sh = new Shader();
      sh.code = SHADER_CODE;
      TargetMarker._mat = new ShaderMaterial();
      TargetMarker._mat.shader = sh;
      TargetMarker._mat.set_shader_parameter('face_color', FACE_COLOR.copy());
      TargetMarker._mat.set_shader_parameter('side_color', SIDE_COLOR.copy());
      TargetMarker._mat.set_shader_parameter('outline_color', OUTLINE_COLOR.copy());
    }
    return TargetMarker._mat;
  }

  /** The arrow outline in its own plane (x right, y up), tip at the origin. */
  static _arrow_pts() {
    const w = ARROW_W * 0.5;
    const sw = SHAFT_W * 0.5;
    return [new Vector2(0.0, 0.0), new Vector2(w, HEAD_H), new Vector2(sw, HEAD_H), new Vector2(sw, HEAD_H + SHAFT_H),
      new Vector2(-sw, HEAD_H + SHAFT_H), new Vector2(-sw, HEAD_H), new Vector2(-w, HEAD_H)];
  }

  /** `pts` grown outward by `d` (mitred corners). */
  static _grow(pts, d) {
    const n = pts.size();
    let area = 0.0;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      area += a.x * b.y - b.x * a.y;
    }
    const sgn = area > 0.0 ? 1.0 : -1.0;
    const out = [];
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n];
      const p1 = pts[i];
      const p2 = pts[(i + 1) % n];
      let n0 = p1.sub(p0).normalized();
      n0 = new Vector2(n0.y, -n0.x).mul(sgn);
      let n1 = p2.sub(p1).normalized();
      n1 = new Vector2(n1.y, -n1.x).mul(sgn);
      let m = n0.add(n1);
      m = m.div(maxf(m.dot(n0), 0.35));
      out.append(p1.add(m.mul(d)));
    }
    return out;
  }

  /**
   * The chunky arrow: a slab DEPTH thick (front face toward +Z), its sides,
   * and a white outline slab OUTLINE wider sitting just behind it. COLOR.r
   * tells the shader which part a triangle is.
   */
  static _arrow() {
    if (TargetMarker._mesh != null) {
      return TargetMarker._mesh;
    }
    const st = new SurfaceTool();
    st.begin(Mesh.PRIMITIVE_TRIANGLES);
    const pts = TargetMarker._arrow_pts();
    TargetMarker._slab(st, pts, -DEPTH * 0.5, DEPTH * 0.5, 1.0, 0.5);
    TargetMarker._slab(st, TargetMarker._grow(pts, OUTLINE), -DEPTH * 0.53, DEPTH * 0.37, 0.0, 0.0);
    st.generate_normals();
    TargetMarker._mesh = st.commit();
    return TargetMarker._mesh;
  }

  /**
   * One extruded arrow polygon from z0 (back) to z1 (front): the head triangle
   * (points 0, 1, 6) and the shaft quad (2, 3, 4, 5) on both faces, plus a
   * side quad per edge.
   */
  static _slab(st, p, z0, z1, face_k, side_k) {
    const tris = [[0, 1, 6], [2, 3, 4], [2, 4, 5]];
    for (const t of tris) {
      const a = p[t[0]];
      const b = p[t[1]];
      const c = p[t[2]];
      TargetMarker._tri(st, new Vector3(a.x, a.y, z1), new Vector3(b.x, b.y, z1), new Vector3(c.x, c.y, z1), new Vector3(a.x, a.y, z1 - 1.0), face_k);
      TargetMarker._tri(st, new Vector3(a.x, a.y, z0), new Vector3(b.x, b.y, z0), new Vector3(c.x, c.y, z0), new Vector3(a.x, a.y, z0 + 1.0), face_k);
    }
    const n = p.size();
    for (let i = 0; i < n; i++) {
      const a = p[i];
      const b = p[(i + 1) % n];
      const e = b.sub(a).normalized();
      const mid = new Vector2((a.x + b.x) * 0.5, (a.y + b.y) * 0.5);
      // The polygon runs counter-clockwise: the inside is to the left of each edge.
      const inner2 = mid.add(new Vector2(-e.y, e.x).mul(0.05));
      const inner = new Vector3(inner2.x, inner2.y, (z0 + z1) * 0.5);
      const fa = new Vector3(a.x, a.y, z1);
      const fb = new Vector3(b.x, b.y, z1);
      const ba = new Vector3(a.x, a.y, z0);
      const bb = new Vector3(b.x, b.y, z0);
      TargetMarker._tri(st, fa, fb, bb, inner, side_k);
      TargetMarker._tri(st, fa, bb, ba, inner, side_k);
    }
  }

  /**
   * Adds one triangle wound so its front faces away from `inner` (a point on
   * the inside), with vertex colour (k, 0, 0).
   */
  static _tri(st, a, b, c, inner, k) {
    const nrm = c.sub(a).cross(b.sub(a));
    const centroid = a.add(b).add(c).div(3.0);
    if (nrm.dot(centroid.sub(inner)) < 0.0) {
      const tmp = b;
      b = c;
      c = tmp;
    }
    const col = new Color(k, 0.0, 0.0);
    for (const v of [a, b, c]) {
      st.set_color(col);
      st.add_vertex(v);
    }
  }
}

export default TargetMarker;
