// Port of scripts/v3/world/tv_node.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node3D, MeshInstance3D, BoxMesh, QuadMesh, StandardMaterial3D, Shader, ShaderMaterial, GeometryInstance3D,
  RandomNumberGenerator, OS, PI, Vector2, Vector3, Color, is_instance_valid, fmt, float, print,
} from '../../../gd/index.js';
import { Sfx } from '../../autoload.js';
import { Layout3 } from './layout3.js';
import { CharacterRig } from './character_rig.js';
import { Models } from '../../world/models.js';

/**
 * Core and feel C8.3 (W2-WORLD): cricket on a small TV at night. W1-ART1's
 * `tv_set` (a CRT on a wall shelf, faces +Z; node `tv_screen`, a quad whose
 * UV2 runs 0..1 across the screen) stands at Layout3.TV on the store's x = 0
 * wall where the window was, turned to face +X (into the dhaba). By day the
 * screen keeps its dark swatch. While the night factor (Sim.night_f, set by
 * DayNight) is above NIGHT_ON the screen gets an unlit material: a green
 * field, the brown pitch with its creases and a plain score strip (no teams,
 * no channel), with a soft flicker; every CHEER_GAP s (a random gap) a quiet
 * "tv_cheer". Global look only: no Sim.rng, no Traffic.rng (its own stream).
 * Prints (debug builds) "[world] tv on" / "[world] tv off" when it switches.
 * No class_name (Sim loads it by path): setup(sim).
 */

const NIGHT_ON = 0.6;
const POLL_S = 0.5;
const CHEER_GAP = new Vector2(40.0, 90.0);
const YAW = PI * 0.5;             // glb +Z -> world +X
/** Code stand-in when the glb is missing (CRT 0.55 x 0.42 x 0.35 m). */
const BODY_SIZE = new Vector3(0.55, 0.42, 0.35);
const BODY_COL = new Color(0.16, 0.15, 0.15);
const SCREEN_SIZE = new Vector2(0.4, 0.3);

const SCREEN_SHADER = `
shader_type spatial;
render_mode unshaded, cull_disabled;
uniform float flick_seed = 0.0;
void fragment() {
	vec2 uv = UV2;
	vec3 c = vec3(0.17, 0.5, 0.2) * mix(0.9, 1.06, step(0.5, fract(uv.x * 7.0)));
	float px = abs(uv.x - 0.5);
	float py = abs(uv.y - 0.46);
	if (px < 0.055 && py < 0.3) { c = vec3(0.64, 0.5, 0.32); }
	if (px < 0.075 && abs(py - 0.25) < 0.012) { c = vec3(0.95, 0.95, 0.9); }
	if (uv.y > 0.86) {
		c = vec3(0.07, 0.09, 0.2);
		if (uv.y < 0.95 && uv.x > 0.06 && uv.x < 0.6 && fract(uv.x * 9.0) < 0.7) { c = vec3(0.85, 0.85, 0.8); }
	}
	float t = TIME + flick_seed;
	float f = 0.88 + 0.06 * sin(t * 21.0) * sin(t * 2.7) + 0.03 * sin(uv.y * 140.0);
	ALBEDO = c * f;
}
`;

export class TvNode extends Node3D {
  static NIGHT_ON = NIGHT_ON;
  static POLL_S = POLL_S;
  static get CHEER_GAP() { return CHEER_GAP.copy(); }
  static YAW = YAW;
  static get BODY_SIZE() { return BODY_SIZE.copy(); }
  static get BODY_COL() { return BODY_COL.copy(); }
  static get SCREEN_SIZE() { return SCREEN_SIZE.copy(); }
  static SCREEN_SHADER = SCREEN_SHADER;

  on = false;
  _sim = null;
  _screen = null;
  _mat = null;
  _poll = 0.0;
  _cheer_t = -1.0;
  _rng = new RandomNumberGenerator();


  setup(sim) {
    this._sim = sim;
    this.name = 'TvSet';
    this.position = Layout3.TV;
    this.set_indexed('rotation:y', YAW);
    this._rng.randomize();
    let model = null;
    if (CharacterRig.model_exists('tv_set')) {
      model = Models.make('tv_set');
    } else {
      model = this._fallback();
    }
    model.name = 'Model';
    this.add_child(model);
    const scr = model.find_child('tv_screen', true, false);
    this._screen = scr instanceof MeshInstance3D ? scr : null;
    if (this._screen != null) {
      this._screen.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    }
    const sh = new Shader();
    sh.code = SCREEN_SHADER;
    this._mat = new ShaderMaterial();
    this._mat.shader = sh;
    this._mat.set_shader_parameter('flick_seed', this._rng.randf() * 10.0);
    this._refresh();
  }


  _process(delta) {
    this._poll -= delta;
    if (this._poll <= 0.0) {
      this._poll = POLL_S;
      this._refresh();
    }
    if (this.on) {
      this._cheer_t -= delta;
      if (this._cheer_t <= 0.0) {
        this._cheer_t = this._rng.randf_range(CHEER_GAP.x, CHEER_GAP.y);
        Sfx.play('tv_cheer');
      }
    }
  }


  _refresh() {
    let night = 0.0;
    if (this._sim != null && is_instance_valid(this._sim)) {
      const v = this._sim.get('night_f');
      night = v != null ? float(v) : 0.0;
    }
    const want = night > NIGHT_ON;
    if (want === this.on) {
      return;
    }
    this.on = want;
    if (this._screen != null) {
      this._screen.material_override = this.on ? this._mat : null;
    }
    // the first cheer comes a little after the set goes on
    this._cheer_t = this.on ? this._rng.randf_range(CHEER_GAP.x * 0.25, CHEER_GAP.x) : -1.0;
    if (OS.is_debug_build()) {
      print(fmt('[world] tv %s', this.on ? 'on' : 'off'));
    }
  }


  /** A plain CRT on a shelf with a screen quad of the glb's names (no glb yet):
   *  origin at the shelf top centre, faces +Z. */
  _fallback() {
    const root = new Node3D();
    const body = new MeshInstance3D();
    body.name = 'tv_body';
    const bm = new BoxMesh();
    bm.size = BODY_SIZE;
    const m = new StandardMaterial3D();
    m.albedo_color = BODY_COL;
    bm.material = m;
    body.mesh = bm;
    body.position = new Vector3(0.0, BODY_SIZE.y * 0.5, 0.0);
    root.add_child(body);
    const scr = new MeshInstance3D();
    scr.name = 'tv_screen';
    const qm = new QuadMesh();
    qm.size = SCREEN_SIZE;
    const sm = new StandardMaterial3D();
    sm.albedo_color = new Color(0.05, 0.06, 0.07);
    qm.material = sm;
    scr.mesh = qm;
    scr.position = new Vector3(-0.04, BODY_SIZE.y * 0.5, BODY_SIZE.z * 0.5 + 0.005);
    root.add_child(scr);
    return root;
  }
}

export default TvNode;
