// Port of scripts/v3/fx/sale_numbers.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node3D, Label3D, FontVariation, BaseMaterial3D, GeometryInstance3D, ResourceLoader, Transform2D,
  Vector2, Vector3, Color, load, randf_range, lerpf, PI,
} from '../../../gd/index.js';
import { FxParticles2D } from './fx_particles_2d.js';
import { FxTex } from './fx_tex.js';
import { FxMath } from './fx_math.js';

/**
 * J3 floating sale number: pooled billboard Label3D (no depth test), anchored
 * in the WORLD above the galla so it moves with camera pans. Heavy rounded
 * slightly-italic digits, light green fill with a dark green outline.
 * Timeline from the sale: 0.08-0.22 s fade in with scale 0.85 -> 1 and an
 * x-stretch 1.15 -> 1; rise 20 px in 0.3 s (ease-out) then 10 px more; hold
 * to 0.80 s; fade out 0.80 -> 1.05 s. Three white 4 px sparkles twinkle on
 * the glyphs 0.08-0.30 s. Concurrent numbers never merge.
 */

const POOL = 8;
const FONT_PATH = 'res://assets/fonts/Baloo2.ttf';
const FONT_FALLBACK = 'res://ui/main_font.tres';
const WGHT_TAG = 2003265652;          // OpenType 'wght'
const FONT_SIZE = 80;
/**
 * Digit height ~0.43 m = 55-60 px at gameplay zoom (9.2 m of screen height
 * over 1248 reference px), assuming Baloo 2 digits are ~0.66 em tall.
 */
const PIXEL_SIZE = 0.0096;
const OUTLINE = 7;
const SLANT = 0.16;
const FILL = Object.freeze(new Color(0.659, 0.922, 0.592));          // #A8EB97
const OUTLINE_COLOR = Object.freeze(new Color(0.173, 0.478, 0.196)); // #2C7A32
/**
 * World Y per reference px of on-screen rise at gameplay zoom:
 * (9.2 / 1248) / cos(50 deg).
 */
const RISE_PER_PX = 0.01147;
/** Width of one glyph in reference px at gameplay zoom ("1.63" ~ 185 px). */
const GLYPH_W_PX = 46.0;
const GLYPH_H_PX = 58.0;
const T_IN = 0.08;
const T_IN_END = 0.22;
const T_RISE = 0.3;
const T_HOLD = 0.80;
const T_END = 1.05;

export class SaleNumbers extends Node3D {
  static POOL = POOL;
  static FONT_PATH = FONT_PATH;
  static FONT_FALLBACK = FONT_FALLBACK;
  static WGHT_TAG = WGHT_TAG;
  static FONT_SIZE = FONT_SIZE;
  static PIXEL_SIZE = PIXEL_SIZE;
  static OUTLINE = OUTLINE;
  static SLANT = SLANT;
  static get FILL() { return FILL.copy(); }
  static get OUTLINE_COLOR() { return OUTLINE_COLOR.copy(); }
  static RISE_PER_PX = RISE_PER_PX;
  static GLYPH_W_PX = GLYPH_W_PX;
  static GLYPH_H_PX = GLYPH_H_PX;
  static T_IN = T_IN;
  static T_IN_END = T_IN_END;
  static T_RISE = T_RISE;
  static T_HOLD = T_HOLD;
  static T_END = T_END;

  /** Under-HUD 2D particle pool for the glyph sparkles (set by Fx). */
  particles = null;
  /**
   * World-size multiplier (Fx.world_fx_scale(): PIXEL_SIZE / RISE_PER_PX were
   * tuned for a gameplay camera size of 9.2 m).
   */
  world_mult = 1.0;

  _labels = [];
  _alive = [];
  _age = [];
  _base = [];
  _live = 0;

  static _font = null;

  constructor() {
    super();
    this.name = 'SaleNumbers';
  }

  _ready() {
    for (let i = 0; i < POOL; i++) {
      this._add_slot();
    }
  }

  /**
   * Shows `text` at world point `at` (the number's resting anchor).
   * k = reference-px -> screen-px scale (for the 2D sparkles).
   */
  spawn(text, at, k) {
    if (!this.is_inside_tree()) {
      return;
    }
    if (this._labels.is_empty()) {
      for (let j = 0; j < POOL; j++) {
        this._add_slot();
      }
    }
    const i = this._take();
    const cam = this.get_viewport().get_camera_3d();
    let pos = at.copy();
    // Overlapping numbers at the same galla offset diagonally (up-right).
    if (cam != null) {
      for (let j = 0; j < this._labels.size(); j++) {
        if (j !== i && this._alive[j] === 1 && this._age[j] < 0.4 && this._base[j].distance_to(pos) < 0.3) {
          pos = pos.add(cam.global_transform.basis.x.mul(0.16).add(new Vector3(0.0, 0.12, 0.0)).mul(this.world_mult));
          break;
        }
      }
    }
    const l = this._labels[i];
    l.text = text;
    l.pixel_size = PIXEL_SIZE * this.world_mult;
    this._base[i] = pos;
    this._age[i] = 0.0;
    if (this._alive[i] === 0) {
      this._live += 1;
    }
    this._alive[i] = 1;
    l.global_position = pos;
    l.scale = new Vector3(0.85 * 1.15, 0.85, 0.85);
    l.modulate = new Color(FILL.r, FILL.g, FILL.b, 0.0);
    l.outline_modulate = new Color(OUTLINE_COLOR.r, OUTLINE_COLOR.g, OUTLINE_COLOR.b, 0.0);
    l.visible = true;
    if (this.particles != null && cam != null && !cam.is_position_behind(pos)) {
      const c = cam.unproject_position(pos.add(new Vector3(0.0, 10.0 * RISE_PER_PX * this.world_mult, 0.0)));
      const half_w = GLYPH_W_PX * text.length * 0.4 * k;
      const half_h = GLYPH_H_PX * 0.35 * k;
      const white = FxTex.white();
      for (let s = 0; s < 3; s++) {
        const p = c.add(new Vector2(randf_range(-half_w, half_w), randf_range(-half_h, half_h)));
        const d = T_IN + randf_range(0.0, 0.08);
        const sz = 4.0 * k;
        this.particles.emit(white, p, p, randf_range(0.14, 0.30 - d), new Color(1.0, 0.86, 0.35),
          new Vector2(sz, sz).mul(0.3), new Vector2(sz, sz), 1.0, 0.0, FxParticles2D.MOVE_LINEAR,
          d, PI * 0.25, 0.0, true);
      }
    }
  }

  live_count() {
    return this._live;
  }

  _process(delta) {
    if (this._live === 0) {
      return;
    }
    for (let i = 0; i < this._labels.size(); i++) {
      if (this._alive[i] === 0) {
        continue;
      }
      const l = this._labels[i];
      const t = this._age[i] + delta;
      this._age[i] = t;
      if (t >= T_END) {
        this._alive[i] = 0;
        l.visible = false;
        this._live -= 1;
        continue;
      }
      let a = 1.0;
      let sc = 1.0;
      let sx = 1.0;
      if (t < T_IN) {
        a = 0.0;
        sc = 0.85;
        sx = 1.15;
      } else if (t < T_IN_END) {
        const u = (t - T_IN) / (T_IN_END - T_IN);
        const e = FxMath.out_quad(u);
        a = u;
        sc = lerpf(0.85, 1.0, e);
        sx = lerpf(1.15, 1.0, e);
      } else if (t > T_HOLD) {
        a = 1.0 - (t - T_HOLD) / (T_END - T_HOLD);
      }
      let rise;
      if (t < T_RISE) {
        rise = 20.0 * FxMath.out_quad(t / T_RISE);
      } else {
        rise = 20.0 + 10.0 * (t - T_RISE) / (T_END - T_RISE);
      }
      l.global_position = this._base[i].add(new Vector3(0.0, rise * RISE_PER_PX * this.world_mult, 0.0));
      l.scale = new Vector3(sc * sx, sc, sc);
      l.modulate = new Color(FILL.r, FILL.g, FILL.b, a);
      l.outline_modulate = new Color(OUTLINE_COLOR.r, OUTLINE_COLOR.g, OUTLINE_COLOR.b, a);
    }
  }

  /** Free slot, else the oldest live number is recycled. */
  _take() {
    let oldest = 0;
    let oldest_age = -1.0;
    for (let i = 0; i < this._labels.size(); i++) {
      if (this._alive[i] === 0) {
        return i;
      }
      if (this._age[i] > oldest_age) {
        oldest_age = this._age[i];
        oldest = i;
      }
    }
    return oldest;
  }

  _add_slot() {
    const l = new Label3D();
    l.font = SaleNumbers.number_font();
    l.font_size = FONT_SIZE;
    l.outline_size = OUTLINE;
    l.pixel_size = PIXEL_SIZE;
    l.billboard = BaseMaterial3D.BILLBOARD_ENABLED;
    l.no_depth_test = true;
    l.double_sided = true;
    l.render_priority = 20;
    l.outline_render_priority = 19;
    l.modulate = FILL.copy();
    l.outline_modulate = OUTLINE_COLOR.copy();
    l.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    l.visible = false;
    this.add_child(l);
    this._labels.append(l);
    this._alive.append(0);
    this._age.append(0.0);
    this._base.append(Vector3.ZERO);
  }

  /** Heavy (wght 800), slightly slanted Baloo 2 for the floating numbers. */
  static number_font() {
    if (SaleNumbers._font == null) {
      SaleNumbers._font = new FontVariation();
      let base = null;
      if (ResourceLoader.exists(FONT_PATH)) {
        base = load(FONT_PATH);
      } else if (ResourceLoader.exists(FONT_FALLBACK)) {
        base = load(FONT_FALLBACK);
      }
      if (base != null) {
        SaleNumbers._font.base_font = base;
      }
      SaleNumbers._font.variation_opentype = new Map([[WGHT_TAG, 800]]);
      // Wide-spaced digits like the reference ("1 . 6 3", ref 110.3 s).
      SaleNumbers._font.spacing_glyph = 10;
      // x' = x + SLANT * y in font space (y up): a faux italic lean.
      SaleNumbers._font.variation_transform = new Transform2D(new Vector2(1.0, SLANT), new Vector2(0.0, 1.0), Vector2.ZERO);
    }
    return SaleNumbers._font;
  }
}

export default SaleNumbers;
