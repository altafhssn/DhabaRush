// Port of scripts/v3/world/day_night.gd @ 4d42830+ (Stage 3, 17 Dec 2026, Godot 4.7.2). Keep in step.
import {
  Node, Vector2, Vector3, Color, is_instance_valid, dget, dhas, dkeys, is_dict, str, float, bool,
  maxf, absf, clampf, lerpf, fposmod, OS, print, fmt,
} from '../../../gd/index.js';
import { Game, Refs } from '../../autoload.js';
import { GfxQuality } from '../core/gfx_quality.js';
import { Main3 } from '../main3.js';
import { NightGlow } from './night_glow.js';

/**
 * Day / night cycle (owner request 2026-10-21). Data: economy_v3.json
 * "daynight". One cycle = cycle_s game seconds (Refs.clock, so --speed
 * scales it); phase 0..1 with 0 = dawn. The colour-key table ("keys", each
 * {t, sun, sun_energy, sun_pitch, sun_yaw, amb, amb_energy, bg, shadow,
 * night}) is interpolated (wrapping 1 -> 0) and applied to the sun, the
 * ambient light, the background colour and the shadow opacity. `night`
 * (0 = bright day, 1 = deep night) drives everything else, all cheap:
 *   - FairyLights: bulb boost / twinkle floor up (shared shader params)
 *   - NightGlow quads (unshaded additive, merged, one shared material):
 *     the chai bhatti / tandoor / kadai fire mouths (flicker, children of
 *     the station props so they pop in with them), warm pools at the gate,
 *     the gumti, the parking board and under the bus shelter's tube light,
 *     a halo behind the rooftop signboard
 *   - Traffic.set_night(f): headlight / tail-light glows and beams (pooled
 *     with the vehicles), more lorries and fewer buses in the through
 *     traffic and the parked mix; Sim.night_f: fuller (so fewer) stop buses
 *     - the ARRIVAL ACCOUNT is untouched, so arrivals / min stay the same.
 * Frozen at the bright-day phase ("day_phase") until the tutorial is done
 * (the tutorial looks and times exactly as before), then it runs. The phase
 * is saved (Game.day_phase, "day_phase"; old saves load at day_phase).
 * Night glows are hidden outright while night is 0 (no draw calls by day).
 * GRAPHICS LOW (`low`, set by Main3): each key's sun energy, ambient energy
 * and ambient colour are multiplied by GfxQuality.LOW_LIGHT (by key name), so
 * LOW without sun shadows is as bright as HIGH (docs/optimise/report.md 6.14).
 */

const STATION_FIRES = {
  // station id -> [[local point (prop space), radius, pool radius]]
  'chai': [[new Vector3(-0.86, 0.80, 0.24), 0.34, 1.5]],
  'tandoor': [[new Vector3(-0.5, 1.12, -0.05), 0.45, 1.7]],
  'kadai': [[new Vector3(-0.22, 0.16, 0.30), 0.32, 1.5]],
};
const FIRE_COLOR = new Color(1.0, 0.45, 0.12);
const FIRE_POOL_COLOR = new Color(0.75, 0.32, 0.08);

export class DayNight extends Node {
  static STATION_FIRES = STATION_FIRES;
  static get FIRE_COLOR() { return FIRE_COLOR.copy(); }
  static get FIRE_POOL_COLOR() { return FIRE_POOL_COLOR.copy(); }
  // const GfxQuality := preload("res://scripts/v3/core/gfx_quality.gd")
  static get GfxQuality() { return GfxQuality; }

  env = null;
  sun = null;
  sim = null;
  fairy = null;
  /** Current phase (mirrors Game.day_phase) and night factor 0..1. */
  phase = 0.25;
  night = 0.0;
  frozen = false;
  /** Debug: phase forced by --time (still runs after the tutorial). */
  forced = -1.0;
  /** GRAPHICS LOW: the LOW_LIGHT multipliers apply (Main3 sets it before setup
   *  and through set_low). */
  low = false;

  _cfg = {};
  _keys = [];
  _cycle_s = 600.0;
  _day_phase = 0.25;
  _last_clock = -1.0;
  _glow_mat = null;
  _glows = [];
  _fires_done = {};
  _glow_on = false;
  _band = '';
  _fairy_boost = new Vector2(1.25, 2.6);
  _fairy_low = new Vector2(0.6, 0.75);
  _applied_phase = -1.0;
  /** Seconds spent in each band (logged with --stats). */
  band_time = {};
  // Year one, Stage 3 (17 Dec): the festival look (Game.event_look(), polled
  // every LOOK_POLL_S s): "powercut" keeps the fairy lights dark at night (the
  // power is out; the fires still glow, our lanterns), bulbs [hex] tint every
  // bulb in turn (Teej greens, Tiranga, Ganesh marigold). "" = the normal look.
  static LOOK_POLL_S = 1.0;
  _look = '';
  _look_key = '';
  _look_t = 0.0;
  // Stage 4 (22 Dec): the fog night ("fog" look): at night the sky and the
  // ambient light blend this far toward FOG_COLOR (a hazy grey); by day a little.
  static FOG_COLOR = new Color(0.62, 0.65, 0.70);
  static FOG_NIGHT = 0.55;
  static FOG_DAY = 0.15;

  constructor() {
    super();
    this.add_signals('band_changed');
  }


  setup(p_env, p_sun, p_sim, p_fairy) {
    this.env = p_env;
    this.sun = p_sun;
    this.sim = p_sim;
    this.fairy = p_fairy;
    this._cfg = Game.daynight_cfg();
    this._cycle_s = maxf(10.0, float(dget(this._cfg, 'cycle_s', 600.0)));
    this._day_phase = Game.day_phase_default();
    this._keys = this._parse_keys(dget(this._cfg, 'keys', []));
    const lights = is_dict(dget(this._cfg, 'lights', {})) ? dget(this._cfg, 'lights', {}) : {};
    this._fairy_boost = new Vector2(float(dget(lights, 'fairy_boost_day', 1.25)), float(dget(lights, 'fairy_boost_night', 2.6)));
    this._fairy_low = new Vector2(float(dget(lights, 'fairy_low_day', 0.6)), float(dget(lights, 'fairy_low_night', 0.75)));
    this._glow_mat = NightGlow.make_material(float(dget(lights, 'glow_gain', 1.0)));
    this._build_static_glows(lights);
    this.phase = Game.is_tutorial_done() ? Game.day_phase : this._day_phase;
    if (this.forced >= 0.0) {
      this.phase = this.forced;
      Game.day_phase = this.phase;
    }
    this._apply(true);
  }


  /** Phase of a named moment ("dawn", "day", "dusk", "night") from "shots". */
  shot_phase(label) {
    const sh = dget(this._cfg, 'shots', {});
    if (is_dict(sh)) {
      return float(dget(sh, label, this._day_phase));
    }
    return this._day_phase;
  }


  /** Jumps to a phase (debug / capture): applied at once. */
  set_phase(p) {
    this.phase = fposmod(p, 1.0);
    Game.day_phase = this.phase;
    this._apply(true);
  }


  /** GRAPHICS tier changed (Main3.apply_graphics): the light is re-applied now. */
  set_low(on) {
    this.low = on;
    this._apply(true);
  }


  /** "dawn" / "day" / "dusk" / "night" for the current phase (night >= 0.6,
   *  else by the side of the day it is on). */
  band() {
    if (this.night >= 0.6) {
      return 'night';
    }
    if (this.night <= 0.02 && this.phase >= 0.08 && this.phase <= 0.52) {
      return 'day';
    }
    return this.phase < 0.3 || this.phase > 0.9 ? 'dawn' : 'dusk';
  }


  _process(_delta) {
    const clk = Refs.clock;
    if (this._last_clock < 0.0) {
      this._last_clock = clk;
    }
    const d = maxf(0.0, clk - this._last_clock);
    this._last_clock = clk;
    if (!bool(dget(this._cfg, 'enabled', true))) {
      return;
    }
    if (Game.is_tutorial_done()) {
      if (!this.frozen) {
        this.phase = fposmod(this.phase + d / this._cycle_s, 1.0);
        Game.day_phase = this.phase;
      }
    } else if (this.forced < 0.0 && !this.frozen) {
      this.phase = this._day_phase;     // the tutorial: bright day, frozen
    }
    const b = this.band();
    this.band_time[b] = float(dget(this.band_time, b, 0.0)) + d;
    if (b !== this._band) {
      this._band = b;
      this.band_changed.emit(b);
    }
    this._attach_fires();
    this._look_t -= _delta;
    if (this._look_t <= 0.0) {
      this._look_t = DayNight.LOOK_POLL_S;
      if (this._poll_look()) {
        this._apply(true);
        return;
      }
    }
    this._apply(false);
  }


  /** Re-reads the festival look; true when it changed (the tint is set here). */
  _poll_look() {
    const lk = Game.event_look();
    const look = str(dget(lk, 'look', ''));
    const bulbs = Array.isArray(dget(lk, 'bulbs', [])) ? dget(lk, 'bulbs', []) : [];
    const key = look + '|' + JSON.stringify(bulbs);
    if (key === this._look_key) {
      return false;
    }
    this._look_key = key;
    this._look = look;
    if (this.fairy != null) {
      const cols = [];
      for (const v of bulbs) {
        cols.push(Color.html(str(v)));
      }
      this.fairy.set_tint(cols);
    }
    if (OS.is_debug_build()) {
      print(fmt("[world] festival look '%s' (%d bulb colours)", look, bulbs.length));
    }
    return true;
  }


  // ================================================================ apply
  _apply(force) {
    if (!force && absf(this.phase - this._applied_phase) < 0.00005) {
      return;
    }
    this._applied_phase = this.phase;
    const k = this._sample(this.phase);
    this.night = float(k['night']);
    if (this.sun != null) {
      this.sun.light_color = k['sun'];
      this.sun.light_energy = float(k['sun_energy']) * (this.low ? float(k['low_sun']) : 1.0);
      this.sun.rotation_degrees = new Vector3(float(k['sun_pitch']), float(k['sun_yaw']), 0.0);
      this.sun.shadow_opacity = float(k['shadow']);
    }
    if (this.env != null) {
      if (this.low) {
        // The tint is a linear-light multiplier: the renderer converts the
        // (sRGB) ambient colour to linear before lighting with it.
        this.env.ambient_light_color = k['amb'].srgb_to_linear().mul(k['low_amb_tint']).linear_to_srgb();
      } else {
        this.env.ambient_light_color = k['amb'];
      }
      this.env.ambient_light_energy = float(k['amb_energy']) * (this.low ? float(k['low_amb']) : 1.0);
      this.env.background_color = k['bg'];
      if (this._look === 'fog') {
        const f = lerpf(DayNight.FOG_DAY, DayNight.FOG_NIGHT, this.night);
        this.env.background_color = k['bg'].lerp(DayNight.FOG_COLOR.darkened(lerpf(0.0, 0.55, this.night)), f);
        this.env.ambient_light_color = this.env.ambient_light_color.lerp(DayNight.FOG_COLOR, f * 0.6);
      }
    }
    if (this.fairy != null) {
      this.fairy.set_brightness(lerpf(this._fairy_low.x, this._fairy_low.y, this.night), 1.0);
      this.fairy.set_boost(lerpf(this._fairy_boost.x, this._fairy_boost.y, this.night));
      this.fairy.set_lit(this.night > 0.02 && this._look !== 'powercut');
    }
    this._glow_mat.set_shader_parameter('night', this.night);
    const on = this.night > 0.01;
    if (on !== this._glow_on || force) {
      this._glow_on = on;
      for (const g of this._glows) {
        if (is_instance_valid(g)) {
          g.visible = on;
        }
      }
    }
    if (this.sim != null) {
      this.sim.night_f = this.night;
      if (this.sim.traffic != null) {
        this.sim.traffic.set_night(this.night, this.band());
      }
    }
  }


  /** Interpolated key at phase p (keys sorted by t; wraps from the last key
   *  to the first + 1). */
  _sample(p) {
    if (this._keys.is_empty()) {
      return this._day_key();
    }
    const n = this._keys.length;
    let i = 0;
    while (i < n && float(this._keys[i]['t']) <= p) {
      i += 1;
    }
    let a;
    let b;
    let ta;
    let tb;
    if (i === 0) {
      a = this._keys[n - 1];
      b = this._keys[0];
      ta = float(a['t']) - 1.0;
      tb = float(b['t']);
    } else if (i === n) {
      a = this._keys[n - 1];
      b = this._keys[0];
      ta = float(a['t']);
      tb = float(b['t']) + 1.0;
    } else {
      a = this._keys[i - 1];
      b = this._keys[i];
      ta = float(a['t']);
      tb = float(b['t']);
    }
    let u = tb - ta <= 0.00001 ? 0.0 : clampf((p - ta) / (tb - ta), 0.0, 1.0);
    u = u * u * (3.0 - 2.0 * u);
    const out = {};
    for (const key of dkeys(a)) {
      const va = a[key];
      const vb = dget(b, key, va);
      if (va instanceof Color) {
        out[key] = va.lerp(vb, u);
      } else if (key === 't') {
        out[key] = p;
      } else {
        out[key] = lerpf(float(va), float(vb), u);
      }
    }
    return out;
  }


  _day_key() {
    const d = {
      't': 0.0, 'sun': new Color(1.0, 0.95, 0.86), 'sun_energy': Main3.SUN_ENERGY, 'sun_pitch': -50.0,
      'sun_yaw': -70.0, 'amb': new Color(1.0, 0.96, 0.9), 'amb_energy': Main3.AMBIENT_ENERGY,
      'bg': new Color(0.60, 0.74, 0.50), 'shadow': 0.5, 'night': 0.0,
    };
    DayNight._add_low(d, 'day');
    return d;
  }


  /** The key's GRAPHICS LOW multipliers (GfxQuality.LOW_LIGHT), as plain
   *  float / Color fields so _sample interpolates them with the rest. */
  static _add_low(k, key_name) {
    const m = GfxQuality.low_light(key_name, float(k['night']));
    k['low_sun'] = float(m['sun']);
    k['low_amb'] = float(m['amb']);
    k['low_amb_tint'] = m['amb_tint'];
  }


  static _color(v, def) {
    if (Array.isArray(v) && v.length >= 3) {
      const a = v;
      return new Color(float(a[0]), float(a[1]), float(a[2]));
    }
    return def;
  }


  _parse_keys(src) {
    const out = [];
    if (!Array.isArray(src)) {
      return out;
    }
    const d = this._day_key();
    for (const v of src) {
      if (!is_dict(v)) {
        continue;
      }
      const e = v;
      const k = {
        't': clampf(float(dget(e, 't', 0.0)), 0.0, 1.0),
        'sun': DayNight._color(dget(e, 'sun'), d['sun']),
        'sun_energy': float(dget(e, 'sun_energy', d['sun_energy'])),
        'sun_pitch': float(dget(e, 'sun_pitch', d['sun_pitch'])),
        'sun_yaw': float(dget(e, 'sun_yaw', d['sun_yaw'])),
        'amb': DayNight._color(dget(e, 'amb'), d['amb']),
        'amb_energy': float(dget(e, 'amb_energy', d['amb_energy'])),
        'bg': DayNight._color(dget(e, 'bg'), d['bg']),
        'shadow': float(dget(e, 'shadow', d['shadow'])),
        'night': clampf(float(dget(e, 'night', 0.0)), 0.0, 1.0),
      };
      DayNight._add_low(k, str(dget(e, 'name', '')));
      out.append(k);
    }
    out.sort_custom((x, y) => float(x['t']) < float(y['t']));
    return out;
  }


  // ================================================================ glows
  /** Fixed pools / halos from "lights.glows": [{p: [x,y,z], kind: pool|bulb|fire, r, color}]. */
  _build_static_glows(lights) {
    const gl = dget(lights, 'glows', []);
    if (!Array.isArray(gl) || gl.is_empty()) {
      return;
    }
    const b = new NightGlow.Builder();
    for (const v of gl) {
      if (!is_dict(v)) {
        continue;
      }
      const e = v;
      const pa = dget(e, 'p', [0, 0, 0]);
      const p = new Vector3(float(pa[0]), float(pa[1]), float(pa[2]));
      const r = float(dget(e, 'r', 1.0));
      const c = DayNight._color(dget(e, 'color'), new Color(1.0, 0.7, 0.35));
      switch (str(dget(e, 'kind', 'pool'))) {
        case 'pool':
          b.pool(p, r, c);
          break;
        case 'fire':
          b.glow(p, r, c, true);
          break;
        default:
          b.glow(p, r, c, false);
          break;
      }
    }
    const mi = NightGlow.make_instance(b.commit(), this._glow_mat);
    mi.name = 'NightGlows';
    this.add_child(mi);
    this._glows.append(mi);
  }


  /** Fire-mouth glows on every built station's prop (once per station). */
  _attach_fires() {
    if (this.sim == null) {
      return;
    }
    for (const id of dkeys(STATION_FIRES)) {
      if (dhas(this._fires_done, id)) {
        continue;
      }
      const st = this.sim.get_station(id);
      if (st == null || st.prop == null) {
        continue;
      }
      this._fires_done[id] = true;
      const b = new NightGlow.Builder();
      for (const v of STATION_FIRES[id]) {
        const e = v;
        b.glow(e[0], float(e[1]), FIRE_COLOR, true);
        const pr = float(e[2]);
        if (pr > 0.0) {
          const gp = e[0];
          b.pool(new Vector3(gp.x, 0.06, gp.z), pr, FIRE_POOL_COLOR);
        }
      }
      const mi = NightGlow.make_instance(b.commit(), this._glow_mat, 1.0);
      mi.name = 'FireGlow';
      mi.visible = this._glow_on;
      st.prop.add_child(mi);
      this._glows.append(mi);
    }
  }
}
