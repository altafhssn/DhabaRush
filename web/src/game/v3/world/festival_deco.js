// Port of scripts/v3/world/festival_deco.gd @ 8ab45e1+ (23 Dec 2026, Stage 5, Godot 4.7.2). Keep in step.
//
// Year one, Stage 5 (23 Dec 2026; owner: "two small new pieces"): what a
// festival adds to the yard besides the bulbs and the marigold gate. Follows
// Game.event_look() (re-checked every POLL_S s):
//  - "lohri": the bonfire (model LOHRI_MODEL, tools/blender/v3_lohri.py) on the
//    footpath in front of the yard wall; its three flames (nodes flame_1..3)
//    are lit (unshaded) and flicker. A missing model: nothing shows.
//  - "holi": puffs of colour go up in the yard every PUFF_EVERY s.
// burst(at) (also FatherVisits' Holi scene): one puff, a handful of small
// coloured balls that swell, drift up and shrink away (no transparency).
// No rng of the Sim is used. No class_name (Sim loads it by path): setup(sim).
import {
  Node3D, MeshInstance3D, SphereMesh, StandardMaterial3D, BaseMaterial3D, GeometryInstance3D, RandomNumberGenerator,
  Tween, OS, Vector2, Vector3, Color, TAU, fmt, print, dget, str, sin, cos,
} from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { CharacterRig } from './character_rig.js';
import { Models } from '../../world/models.js';

const LOHRI_MODEL = 'deco_lohri';
const LOHRI_SPOT = new Vector3(8.7, 0.0, 9.8);
const LOHRI_SCALE = 0.85;
/** Villagers on the near sidewalk line (z 10.12) would walk through the fire:
 *  while it burns Traffic gives them these points as it does the door line's,
 *  so they stop short of it and turn back (Traffic._door_line_points). */
const LOHRI_BLOCK_X = [-0.5, 0.0, 0.5];
const FLAMES = ['flame_1', 'flame_2', 'flame_3'];
const FLAME_COLS = ['ff8a24', 'ffb627', 'fff07a'];
const POLL_S = 1.0;
const POP = 0.4;
const PUFF_EVERY = new Vector2(1.1, 2.6);
/** Where Holi's puffs go up (clear floor and the gate, Layout3 yard). */
const PUFF_SPOTS = [new Vector3(5.2, 0.0, 6.4), new Vector3(3.8, 0.0, 9.6), new Vector3(6.2, 0.0, 8.2),
  new Vector3(3.9, 0.0, 4.6), new Vector3(9.4, 0.0, 8.4), new Vector3(12.6, 0.0, 6.6), new Vector3(2.9, 0.0, 9.9)];
const HOLI_COLS = ['ff3d8b', '2fa8ff', '3ddc5a', 'ffd21f', 'a24bff', 'ff8a1f'];
const PUFF_BALLS = 7;
const PUFF_S = 1.15;

export class FestivalDeco extends Node3D {
  static LOHRI_MODEL = LOHRI_MODEL;
  static LOHRI_SPOT = LOHRI_SPOT;
  static HOLI_COLS = HOLI_COLS;

  look = '';
  fire = null;
  puffs = 0;              // puffs so far (tests)
  _flames = [];
  _poll = 0.0;
  _puff_in = 1.0;
  _clock = 0.0;
  _rng = new RandomNumberGenerator();
  _mats = {};             // colour (hex) -> material
  _ball = null;

  setup(_sim) {
    this.name = 'FestivalDeco';
    this._rng.seed = 5;
    this._refresh();
  }

  _process(delta) {
    this._poll -= delta;
    if (this._poll <= 0.0) {
      this._poll = POLL_S;
      this._refresh();
    }
    this._clock += delta;
    if (this.fire !== null) {
      for (let k = 0; k < this._flames.length; k++) {
        const t = this._clock * (5.2 + 1.7 * k) + k * 2.1;
        const s = 1.0 + 0.09 * sin(t) + 0.06 * sin(t * 1.73 + 0.8);
        this._flames[k].scale = k === 0 ? new Vector3(2.0 - s, s, 2.0 - s) : new Vector3(1.0, s, 1.0);
      }
    }
    if (this.look === 'holi') {
      this._puff_in -= delta;
      if (this._puff_in <= 0.0) {
        this._puff_in = this._rng.randf_range(PUFF_EVERY.x, PUFF_EVERY.y);
        this.burst(PUFF_SPOTS[this._rng.randi_range(0, PUFF_SPOTS.length - 1)]);
      }
    }
  }

  _refresh() {
    const lk = str(dget(Game.event_look(), 'look', ''));
    if (lk === this.look) {
      return;
    }
    this.look = lk;
    if (this.look === 'lohri') {
      this._light_fire();
    } else if (this.fire !== null) {
      this.remove_child(this.fire);
      this.fire.queue_free();
      this.fire = null;
      this._flames = [];
    }
  }

  _light_fire() {
    if (this.fire !== null || !CharacterRig.model_exists(LOHRI_MODEL)) {
      return;
    }
    const f = Models.make(LOHRI_MODEL);
    this.fire = f;
    f.name = 'Lohri';
    f.position = LOHRI_SPOT;
    this.add_child(f);
    this._flames = [];
    for (let k = 0; k < FLAMES.length; k++) {
      const n = f.find_child(FLAMES[k], true, false);
      if (n instanceof MeshInstance3D) {
        n.material_override = this._mat(FLAME_COLS[k]);
        n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
        this._flames.push(n);
      }
    }
    f.scale = new Vector3(LOHRI_SCALE, 0.01, LOHRI_SCALE);
    const tw = f.create_tween();
    tw.tween_property(f, 'scale', Vector3.ONE.mul(LOHRI_SCALE), POP).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
    if (OS.is_debug_build()) {
      print(fmt('[world] lohri bonfire lit (%d flames)', this._flames.length));
    }
  }

  /** Points on the sidewalk nobody may walk through (none without the fire). */
  walk_block() {
    const out = [];
    if (this.fire !== null) {
      for (const dx of LOHRI_BLOCK_X) out.append(LOHRI_SPOT.add(new Vector3(dx, 0.0, 0.0)));
    }
    return out;
  }

  /** One puff of colour going up from `at` (the ground under it); `up` = the
   *  height it starts at, `size` = its scale. */
  burst(at, up = 0.75, size = 1.0) {
    this.puffs += 1;
    if (this._ball === null) {
      this._ball = new SphereMesh();
      this._ball.radius = 0.5;
      this._ball.height = 1.0;
      this._ball.radial_segments = 8;
      this._ball.rings = 4;
    }
    const c0 = this._rng.randi_range(0, HOLI_COLS.length - 1);
    for (let k = 0; k < PUFF_BALLS; k++) {
      const m = new MeshInstance3D();
      m.mesh = this._ball;
      // (two colours a puff)
      m.material_override = this._mat(HOLI_COLS[(c0 + (k % 3 === 0 ? 1 : 0)) % HOLI_COLS.length]);
      m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
      this.add_child(m);
      const a = TAU * k / PUFF_BALLS + this._rng.randf_range(-0.3, 0.3);
      const r = this._rng.randf_range(0.22, 0.6) * size;
      const from = at.add(new Vector3(cos(a) * 0.08, up, sin(a) * 0.08));
      const to = at.add(new Vector3(cos(a) * r, up + this._rng.randf_range(0.35, 1.05) * size, sin(a) * r));
      m.position = from;
      m.scale = Vector3.ONE.mul(0.03);
      const d = this._rng.randf_range(0.26, 0.46) * size;
      const secs = PUFF_S * this._rng.randf_range(0.8, 1.15);
      const tw = m.create_tween();
      tw.set_parallel(true);
      tw.tween_property(m, 'position', to, secs).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT);
      tw.tween_property(m, 'scale', Vector3.ONE.mul(d), secs * 0.3).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT);
      tw.tween_property(m, 'scale', Vector3.ONE.mul(0.01), secs * 0.62).set_delay(secs * 0.38).set_trans(Tween.TRANS_QUAD)
        .set_ease(Tween.EASE_IN);
      tw.chain().tween_callback(m.cb('queue_free'));
    }
  }

  _mat(hex) {
    if (hex in this._mats) {
      return this._mats[hex];
    }
    const m = new StandardMaterial3D();
    m.albedo_color = new Color(hex);
    m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED;
    this._mats[hex] = m;
    return m;
  }
}

export default FestivalDeco;
