// Material, BaseMaterial3D / StandardMaterial3D, ShaderMaterial and Shader.
//
// Lighting matches Godot 4.7's Compatibility renderer:
//   - light energy x PI (Godot folds pi into energy), colours sRGB -> linear;
//   - unshaded -> MeshBasicMaterial; shaded -> MeshLambertMaterial (or
//     MeshStandardMaterial when metallic > 0 or roughness < 0.5);
//   - a directional light WITH shadows is drawn by Godot in its own additive
//     pass that is blended after the sRGB conversion. The shader patch below
//     does the same sum in one pass: srgb(ambient + unshadowed lights) +
//     srgb(shadowed light). Without that, HIGH (shadows on) would render ~30 %
//     darker than on the device (GfxQuality.LOW_LIGHT exists for this reason).
// Godot shader code set on a Shader is recognised and mapped to a hand port
// (the 8 shaders of the game); uniform names, defaults and source_color
// conversion come from the Godot code itself.
import * as THREE from 'three';
import { Resource, push_warning } from './object.js';
import { Vector2, Vector3 } from './math.js';
import { Color } from './color.js';
import { on_pre_render, three_color } from './node3d.js';

// ------------------------------------------------------------------ shared time
/** Godot's TIME: engine time (scaled), wraps at rendering/limits/time/time_rollover_secs. */
export const SHADER_TIME = { value: 0 };
export const TIME_ROLLOVER = 3600;
export function advance_shader_time(dt) { SHADER_TIME.value = (SHADER_TIME.value + dt) % TIME_ROLLOVER; }
export function set_shader_time(t) { SHADER_TIME.value = t % TIME_ROLLOVER; }

// ------------------------------------------------------------------ dirty tracking
const _dirty_mats = new Set();
on_pre_render(() => {
  for (const m of _dirty_mats) m._three();
  _dirty_mats.clear();
}, 10);

// ------------------------------------------------------------------ texture filters
const MIN = (mip, lin) => mip ? (lin ? THREE.LinearMipmapLinearFilter : THREE.NearestMipmapNearestFilter) : (lin ? THREE.LinearFilter : THREE.NearestFilter);
/** THREE texture with Godot's texture_filter / repeat applied: the texture itself
 *  when it already matches (or nobody claimed it yet), else a cached clone. */
export function filtered_texture(tex, filter = 3, repeat = false, uv_scale = null, uv_offset = null) {
  if (!tex) return null;
  const lin = filter === 1 || filter === 3 || filter === 5;
  const mip = filter >= 2;
  const mag = lin ? THREE.LinearFilter : THREE.NearestFilter, min = MIN(mip, lin);
  const wrap = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  const hasXf = (uv_scale && (uv_scale.x !== 1 || uv_scale.y !== 1)) || (uv_offset && (uv_offset.x !== 0 || uv_offset.y !== 0));
  const key = `${mag}/${min}/${repeat ? 1 : 0}/${hasXf ? `${uv_scale.x},${uv_scale.y},${uv_offset.x},${uv_offset.y}` : ''}`;
  const ud = tex.userData;
  // Godot UVs have (0, 0) at the image's top-left: textures are never flipped here.
  if (tex.flipY && !tex.isRenderTargetTexture) { tex.flipY = false; tex.needsUpdate = true; }
  const matches = (t) => t.magFilter === mag && t.minFilter === min && (!repeat || t.wrapS === wrap) && !hasXf;
  if (matches(tex) && !ud._gd_xf) return tex;
  if (!ud._gd_claimed && !hasXf) {
    ud._gd_claimed = true;
    tex.magFilter = mag; tex.minFilter = min; tex.generateMipmaps = mip;
    if (repeat) { tex.wrapS = tex.wrapT = wrap; }
    tex.needsUpdate = true;
    return tex;
  }
  ud._gd_variants ??= new Map();
  let v = ud._gd_variants.get(key);
  if (!v) {
    v = tex.clone();
    v.magFilter = mag; v.minFilter = min; v.generateMipmaps = mip;
    v.wrapS = v.wrapT = hasXf ? THREE.RepeatWrapping : wrap;
    if (hasXf) { v.repeat.set(uv_scale.x, uv_scale.y); v.offset.set(uv_offset.x, uv_offset.y); v.userData._gd_xf = true; }
    v.needsUpdate = true;
    ud._gd_variants.set(key, v);
  }
  return v;
}

// ------------------------------------------------------------------ shader patches
const GD_SRGB_GLSL = `
vec3 gd_lin2srgb( vec3 c ) { c = max( c, vec3( 0.0 ) ); return mix( c * 12.92, pow( c, vec3( 1.0 / 2.4 ) ) * 1.055 - 0.055, step( vec3( 0.0031308 ), c ) ); }
vec3 gd_srgb2lin( vec3 c ) { return mix( c / 12.92, pow( ( c + 0.055 ) / 1.055, vec3( 2.4 ) ), step( vec3( 0.04045 ), c ) ); }
`;
const RE_CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
let _split_chunk = undefined;
function split_lights_chunk() {
  if (_split_chunk !== undefined) return _split_chunk;
  const src = THREE.ShaderChunk.lights_fragment_begin;
  const i0 = src.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
  const i1 = i0 < 0 ? -1 : src.indexOf(RE_CALL, i0);
  if (i1 < 0) { push_warning('3D: three.js light chunk changed; shadowed sun pass not split'); _split_chunk = null; return null; }
  _split_chunk = 'ReflectedLight gdPass = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );\n' +
    src.slice(0, i1) +
    '#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )\n' +
    RE_CALL.replace('reflectedLight );', 'gdPass );') + '\n#else\n' + RE_CALL + '\n#endif\n' +
    src.slice(i1 + RE_CALL.length);
  return _split_chunk;
}
const BILLBOARD_GLSL = (mode, keep) => `
mat4 gdBillboardMV() {
  vec4 gdC = viewMatrix * vec4( modelMatrix[ 3 ].xyz, 1.0 );
  mat4 mv;
  ${mode === 2 ? `
  vec3 iv0 = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] );
  vec3 iv2 = vec3( viewMatrix[ 0 ][ 2 ], viewMatrix[ 1 ][ 2 ], viewMatrix[ 2 ][ 2 ] );
  mat4 w = mat4( vec4( normalize( cross( vec3( 0.0, 1.0, 0.0 ), iv2 ) ), 0.0 ), vec4( 0.0, 1.0, 0.0, 0.0 ),
    vec4( normalize( cross( iv0, vec3( 0.0, 1.0, 0.0 ) ) ), 0.0 ), modelMatrix[ 3 ] );
  mv = viewMatrix * w;` : `
  mv = mat4( vec4( 1.0, 0.0, 0.0, 0.0 ), vec4( 0.0, 1.0, 0.0, 0.0 ), vec4( 0.0, 0.0, 1.0, 0.0 ), gdC );`}
  ${keep ? `mv = mv * mat4( vec4( length( modelMatrix[ 0 ].xyz ), 0.0, 0.0, 0.0 ), vec4( 0.0, length( modelMatrix[ 1 ].xyz ), 0.0, 0.0 ),
    vec4( 0.0, 0.0, length( modelMatrix[ 2 ].xyz ), 0.0 ), vec4( 0.0, 0.0, 0.0, 1.0 ) );` : ''}
  return mv;
}
`;
/** Vertex replacement of `#include <project_vertex>` for billboards. */
export const BILLBOARD_PROJECT = `
vec4 mvPosition = gdBillboardMV() * vec4( transformed, 1.0 );
gl_Position = projectionMatrix * mvPosition;
`;
export function billboard_glsl(mode, keep_scale) { return BILLBOARD_GLSL(mode, keep_scale); }
/** Sets onBeforeCompile / customProgramCacheKey on a built-in THREE material. */
export function configure_patches(m, { billboard = 0, keep_scale = false, lit = false } = {}) {
  const split = lit ? split_lights_chunk() : null;
  const key = `gd:${billboard}:${keep_scale ? 1 : 0}:${split ? 1 : 0}`;
  if (m.userData._gd_key === key) return;
  m.userData._gd_key = key;
  if (!billboard && !split) { m.onBeforeCompile = () => {}; m.customProgramCacheKey = () => 'gd0'; m.needsUpdate = true; return; }
  m.onBeforeCompile = (sh) => {
    if (billboard) {
      sh.vertexShader = sh.vertexShader.replace('void main() {', BILLBOARD_GLSL(billboard, keep_scale) + '\nvoid main() {')
        .replace('#include <project_vertex>', BILLBOARD_PROJECT);
    }
    if (split) {
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', GD_SRGB_GLSL + '\nvoid main() {')
        .replace('#include <lights_fragment_begin>', split)
        .replace('#include <opaque_fragment>', '#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0\n' +
          '\toutgoingLight = gd_srgb2lin( gd_lin2srgb( outgoingLight ) + gd_lin2srgb( gdPass.directDiffuse + gdPass.directSpecular ) );\n' +
          '#endif\n#include <opaque_fragment>');
    }
  };
  m.customProgramCacheKey = () => key;
  m.needsUpdate = true;
}

// ------------------------------------------------------------------ Material
export class Material extends Resource {
  static RENDER_PRIORITY_MAX = 127;
  static RENDER_PRIORITY_MIN = -128;
  constructor() {
    super();
    this._v = Object.create(null);
    const defs = this.constructor._defaults;
    for (const k in defs) this._v[k] = clone_val(defs[k]);
    this._m3 = null;
    this._sig = '';
    this.__rdirty = true;
    this._users = new Set();
    this.add_signals('changed');
  }
  /** Property change: rebuilt lazily (before the next render or on _three()). */
  _set(name, v) {
    this._v[name] = clone_val(v);
    this._touch();
  }
  _touch() { this.__rdirty = true; _dirty_mats.add(this); }
  emit_changed() { this.changed.emit(); }
  _add_user(u) { this._users.add(u); }
  _remove_user(u) { this._users.delete(u); }
  /** Binding state the users copy onto their THREE objects (re-bound when it changes). */
  _binding() { return { render_order: this._v.render_priority, receive_shadow: true, transparent: false }; }
  _three() {
    if (this.__rdirty || !this._m3) {
      this.__rdirty = false;
      const before = this._m3;
      this._build();
      const sig = JSON.stringify(this._binding());
      if (before !== this._m3 || sig !== this._sig) {
        this._sig = sig;
        for (const u of this._users) u._material_changed(this);
      }
    }
    return this._m3;
  }
  _build() { if (!this._m3) this._m3 = new THREE.MeshBasicMaterial(); }
  get_rid() { return this; }
  inspect_native_shader_code() {}
  duplicate(_deep = false) {
    const c = new this.constructor();
    for (const k in this._v) c._v[k] = clone_val(this._v[k]);
    c.resource_name = this.resource_name;
    c._after_duplicate?.(this);
    c._touch();
    return c;
  }
  get_property_list() {
    return Object.keys(this._v).map(name => ({ name, usage: 4102 }));
  }
}
function clone_val(v) { return v && typeof v === 'object' && typeof v.copy === 'function' && !(v instanceof Resource) ? v.copy() : v; }
/** Defines Godot properties stored in this._v with value semantics. */
function defprops(cls, specs) {
  const parent = Object.getPrototypeOf(cls)._defaults || {};
  cls._defaults = Object.assign(Object.create(null), parent);
  for (const [name, def] of Object.entries(specs)) {
    cls._defaults[name] = def;
    Object.defineProperty(cls.prototype, name, {
      get() { return clone_val(this._v[name]); },
      set(x) { this._set(name, x); },
      configurable: true, enumerable: false,
    });
  }
}
defprops(Material, { render_priority: 0, next_pass: null });

// ------------------------------------------------------------------ BaseMaterial3D
export const TRANSPARENCY_DISABLED = 0, TRANSPARENCY_ALPHA = 1, TRANSPARENCY_ALPHA_SCISSOR = 2,
  TRANSPARENCY_ALPHA_HASH = 3, TRANSPARENCY_ALPHA_DEPTH_PRE_PASS = 4;
export const SHADING_MODE_UNSHADED = 0, SHADING_MODE_PER_PIXEL = 1, SHADING_MODE_PER_VERTEX = 2;
export const BLEND_MODE_MIX = 0, BLEND_MODE_ADD = 1, BLEND_MODE_SUB = 2, BLEND_MODE_MUL = 3, BLEND_MODE_PREMULT_ALPHA = 4;
export const CULL_BACK = 0, CULL_FRONT = 1, CULL_DISABLED = 2;
export const BILLBOARD_DISABLED = 0, BILLBOARD_ENABLED = 1, BILLBOARD_FIXED_Y = 2, BILLBOARD_PARTICLES = 3;
export const TEXTURE_FILTER_NEAREST = 0, TEXTURE_FILTER_LINEAR = 1, TEXTURE_FILTER_NEAREST_WITH_MIPMAPS = 2,
  TEXTURE_FILTER_LINEAR_WITH_MIPMAPS = 3, TEXTURE_FILTER_NEAREST_WITH_MIPMAPS_ANISOTROPIC = 4,
  TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC = 5;
const FLAG_PROPS = ['no_depth_test', 'vertex_color_use_as_albedo', 'vertex_color_is_srgb', 'use_point_size', 'fixed_size',
  'billboard_keep_scale', 'uv1_triplanar', 'uv2_triplanar', 'uv1_world_triplanar', 'uv2_world_triplanar', 'ao_on_uv2',
  'emission_on_uv2', 'albedo_texture_force_srgb', 'disable_receive_shadows', 'disable_ambient_light',
  'shadow_to_opacity', 'texture_repeat', 'heightmap_flip_texture', 'subsurf_scatter_skin_mode',
  'use_particle_trails', 'albedo_texture_msdf', 'disable_fog'];
const TEX_PROPS = ['albedo_texture', 'metallic_texture', 'roughness_texture', 'emission_texture', 'normal_texture',
  'rim_texture', 'clearcoat_texture', 'anisotropy_flowmap', 'ao_texture', 'heightmap_texture',
  'subsurf_scatter_texture', 'subsurf_scatter_transmittance_texture', 'backlight_texture', 'refraction_texture',
  'detail_mask', 'detail_albedo', 'detail_normal', 'orm_texture'];
const FEATURE_PROPS = ['emission_enabled', 'normal_enabled', 'rim_enabled', 'clearcoat_enabled', 'anisotropy_enabled',
  'ao_enabled', 'heightmap_enabled', 'subsurf_scatter_enabled', 'subsurf_scatter_transmittance_enabled',
  'backlight_enabled', 'refraction_enabled', 'detail_enabled', 'bent_normal_enabled'];

export class BaseMaterial3D extends Material {
  static TRANSPARENCY_DISABLED = 0; static TRANSPARENCY_ALPHA = 1; static TRANSPARENCY_ALPHA_SCISSOR = 2;
  static TRANSPARENCY_ALPHA_HASH = 3; static TRANSPARENCY_ALPHA_DEPTH_PRE_PASS = 4;
  static SHADING_MODE_UNSHADED = 0; static SHADING_MODE_PER_PIXEL = 1; static SHADING_MODE_PER_VERTEX = 2;
  static BLEND_MODE_MIX = 0; static BLEND_MODE_ADD = 1; static BLEND_MODE_SUB = 2; static BLEND_MODE_MUL = 3;
  static BLEND_MODE_PREMULT_ALPHA = 4;
  static CULL_BACK = 0; static CULL_FRONT = 1; static CULL_DISABLED = 2;
  static DEPTH_DRAW_OPAQUE_ONLY = 0; static DEPTH_DRAW_ALWAYS = 1; static DEPTH_DRAW_DISABLED = 2;
  static DEPTH_TEST_DEFAULT = 0; static DEPTH_TEST_INVERTED = 1;
  static BILLBOARD_DISABLED = 0; static BILLBOARD_ENABLED = 1; static BILLBOARD_FIXED_Y = 2; static BILLBOARD_PARTICLES = 3;
  static TEXTURE_FILTER_NEAREST = 0; static TEXTURE_FILTER_LINEAR = 1; static TEXTURE_FILTER_NEAREST_WITH_MIPMAPS = 2;
  static TEXTURE_FILTER_LINEAR_WITH_MIPMAPS = 3; static TEXTURE_FILTER_NEAREST_WITH_MIPMAPS_ANISOTROPIC = 4;
  static TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC = 5; static TEXTURE_FILTER_MAX = 6;
  static DIFFUSE_BURLEY = 0; static DIFFUSE_LAMBERT = 1; static DIFFUSE_LAMBERT_WRAP = 2; static DIFFUSE_TOON = 3;
  static SPECULAR_SCHLICK_GGX = 0; static SPECULAR_TOON = 1; static SPECULAR_DISABLED = 2;
  static ALPHA_ANTIALIASING_OFF = 0; static ALPHA_ANTIALIASING_ALPHA_TO_COVERAGE = 1;
  static ALPHA_ANTIALIASING_ALPHA_TO_COVERAGE_AND_TO_ONE = 2;
  static EMISSION_OP_ADD = 0; static EMISSION_OP_MULTIPLY = 1;
  static DISTANCE_FADE_DISABLED = 0; static DISTANCE_FADE_PIXEL_ALPHA = 1; static DISTANCE_FADE_PIXEL_DITHER = 2;
  static DISTANCE_FADE_OBJECT_DITHER = 3;
  static TEXTURE_CHANNEL_RED = 0; static TEXTURE_CHANNEL_GREEN = 1; static TEXTURE_CHANNEL_BLUE = 2;
  static TEXTURE_CHANNEL_ALPHA = 3; static TEXTURE_CHANNEL_GRAYSCALE = 4;
  static FLAG_DISABLE_DEPTH_TEST = 0; static FLAG_ALBEDO_FROM_VERTEX_COLOR = 1; static FLAG_SRGB_VERTEX_COLOR = 2;
  static FLAG_USE_POINT_SIZE = 3; static FLAG_FIXED_SIZE = 4; static FLAG_BILLBOARD_KEEP_SCALE = 5;
  static FLAG_UV1_USE_TRIPLANAR = 6; static FLAG_UV2_USE_TRIPLANAR = 7; static FLAG_UV1_USE_WORLD_TRIPLANAR = 8;
  static FLAG_UV2_USE_WORLD_TRIPLANAR = 9; static FLAG_AO_ON_UV2 = 10; static FLAG_EMISSION_ON_UV2 = 11;
  static FLAG_ALBEDO_TEXTURE_FORCE_SRGB = 12; static FLAG_DONT_RECEIVE_SHADOWS = 13; static FLAG_DISABLE_AMBIENT_LIGHT = 14;
  static FLAG_USE_SHADOW_TO_OPACITY = 15; static FLAG_USE_TEXTURE_REPEAT = 16; static FLAG_INVERT_HEIGHTMAP = 17;
  static FLAG_SUBSURFACE_MODE_SKIN = 18; static FLAG_PARTICLE_TRAILS_MODE = 19; static FLAG_ALBEDO_TEXTURE_MSDF = 20;
  static FLAG_DISABLE_FOG = 21; static FLAG_MAX = 22;
  static FEATURE_EMISSION = 0; static FEATURE_NORMAL_MAPPING = 1; static FEATURE_RIM = 2; static FEATURE_CLEARCOAT = 3;
  static FEATURE_ANISOTROPY = 4; static FEATURE_AMBIENT_OCCLUSION = 5; static FEATURE_HEIGHT_MAPPING = 6;
  static FEATURE_SUBSURFACE_SCATTERING = 7; static FEATURE_SUBSURFACE_TRANSMITTANCE = 8; static FEATURE_BACKLIGHT = 9;
  static FEATURE_REFRACTION = 10; static FEATURE_DETAIL = 11; static FEATURE_BENT_NORMAL_MAPPING = 12;
  static TEXTURE_ALBEDO = 0; static TEXTURE_METALLIC = 1; static TEXTURE_ROUGHNESS = 2; static TEXTURE_EMISSION = 3;
  static TEXTURE_NORMAL = 4;

  set_flag(flag, v) { const p = FLAG_PROPS[flag]; if (p) this[p] = !!v; }
  get_flag(flag) { const p = FLAG_PROPS[flag]; return p ? !!this._v[p] : false; }
  set_feature(f, v) { const p = FEATURE_PROPS[f]; if (p) this[p] = !!v; }
  get_feature(f) { const p = FEATURE_PROPS[f]; return p ? !!this._v[p] : false; }
  set_texture(i, t) { const p = TEX_PROPS[i]; if (p) this[p] = t; }
  get_texture(i) { const p = TEX_PROPS[i]; return p ? this._v[p] : null; }

  _kind() {
    const v = this._v;
    if (v.shading_mode === SHADING_MODE_UNSHADED) return 'basic';
    if (v.metallic > 0 || v.roughness < 0.5) return 'standard';
    return 'lambert';
  }
  _alpha_pass() {
    const v = this._v;
    return v.transparency === TRANSPARENCY_ALPHA || v.transparency === TRANSPARENCY_ALPHA_DEPTH_PRE_PASS ||
      v.blend_mode !== BLEND_MODE_MIX || v.no_depth_test;
  }
  _binding() {
    const v = this._v;
    return { render_order: v.render_priority, receive_shadow: !v.disable_receive_shadows && v.shading_mode !== SHADING_MODE_UNSHADED,
      vcol: !!v.vertex_color_use_as_albedo, kind: this._kind() };
  }
  _build() {
    const v = this._v;
    const kind = this._kind();
    if (!this._m3 || this._m3.userData.gd_kind !== kind) {
      this._m3?.dispose();
      this._m3 = kind === 'basic' ? new THREE.MeshBasicMaterial() : kind === 'lambert' ? new THREE.MeshLambertMaterial()
        : new THREE.MeshStandardMaterial();
      this._m3.userData.gd_kind = kind;
      this._m3.userData.gd_material = this;
    }
    const m = this._m3;
    three_color(v.albedo_color, m.color);
    const tex = v.albedo_texture ? v.albedo_texture._three?.() : null;
    m.map = filtered_texture(tex, v.texture_filter, v.texture_repeat && (v.uv1_scale.x !== 1 || v.uv1_scale.y !== 1 || v.uv1_offset.x !== 0 || v.uv1_offset.y !== 0),
      v.uv1_scale, v.uv1_offset);
    m.vertexColors = !!v.vertex_color_use_as_albedo;
    const tr = v.transparency;
    const alpha_pass = this._alpha_pass();
    m.transparent = alpha_pass;
    m.opacity = tr === TRANSPARENCY_DISABLED && v.blend_mode === BLEND_MODE_MIX ? 1 : v.albedo_color.a;
    m.alphaTest = tr === TRANSPARENCY_ALPHA_SCISSOR ? v.alpha_scissor_threshold : 0;
    m.alphaHash = tr === TRANSPARENCY_ALPHA_HASH;
    if (tr === TRANSPARENCY_ALPHA_SCISSOR || tr === TRANSPARENCY_ALPHA_HASH) m.opacity = v.albedo_color.a;
    m.depthTest = !v.no_depth_test;
    const dd = v.depth_draw_mode;
    m.depthWrite = dd === 1 ? true : dd === 2 ? false : (tr === TRANSPARENCY_ALPHA_DEPTH_PRE_PASS || !alpha_pass);
    m.side = v.cull_mode === CULL_DISABLED ? THREE.DoubleSide : v.cull_mode === CULL_FRONT ? THREE.BackSide : THREE.FrontSide;
    switch (v.blend_mode) {
      case BLEND_MODE_ADD: m.blending = THREE.AdditiveBlending; break;
      case BLEND_MODE_SUB:
        m.blending = THREE.CustomBlending; m.blendEquation = THREE.ReverseSubtractEquation;
        m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneFactor; break;
      case BLEND_MODE_MUL:
        m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation;
        m.blendSrc = THREE.DstColorFactor; m.blendDst = THREE.ZeroFactor; break;
      case BLEND_MODE_PREMULT_ALPHA:
        m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation;
        m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; break;
      default: m.blending = THREE.NormalBlending;
    }
    if (kind !== 'basic') {
      if (v.emission_enabled) {
        three_color(v.emission, m.emissive);
        m.emissiveIntensity = v.emission_energy_multiplier;
        m.emissiveMap = v.emission_texture ? v.emission_texture._three?.() : null;
      } else { m.emissive.setRGB(0, 0, 0); m.emissiveMap = null; }
      if (kind === 'standard') { m.roughness = v.roughness; m.metalness = v.metallic; }
    }
    m.fog = !v.disable_fog;
    configure_patches(m, { billboard: v.billboard_mode === BILLBOARD_PARTICLES ? 1 : v.billboard_mode,
      keep_scale: v.billboard_keep_scale || v.billboard_mode === BILLBOARD_PARTICLES, lit: kind !== 'basic' });
    // Recompile only when something that changes the program changed (not for colours / opacity).
    const psig = `${!!m.map}|${m.vertexColors}|${m.side}|${m.alphaTest > 0}|${m.alphaHash}|${!!m.emissiveMap}|${m.userData._gd_key}`;
    if (psig !== m.userData._gd_psig) { m.userData._gd_psig = psig; m.needsUpdate = true; }
  }
}
defprops(BaseMaterial3D, {
  albedo_color: new Color(1, 1, 1, 1), albedo_texture: null, albedo_texture_force_srgb: false, albedo_texture_msdf: false,
  transparency: 0, alpha_scissor_threshold: 0.5, alpha_hash_scale: 1, alpha_antialiasing_mode: 0, alpha_antialiasing_edge: 0.3,
  blend_mode: 0, cull_mode: 0, depth_draw_mode: 0, depth_test: 0, no_depth_test: false,
  shading_mode: 1, diffuse_mode: 0, specular_mode: 0, disable_ambient_light: false, disable_fog: false,
  disable_specular_occlusion: false,
  vertex_color_use_as_albedo: false, vertex_color_is_srgb: false,
  metallic: 0, metallic_specular: 0.5, metallic_texture: null, metallic_texture_channel: 0,
  roughness: 1, roughness_texture: null, roughness_texture_channel: 0,
  emission_enabled: false, emission: new Color(0, 0, 0, 1), emission_energy_multiplier: 1, emission_intensity: 1000,
  emission_operator: 0, emission_on_uv2: false, emission_texture: null,
  normal_enabled: false, normal_scale: 1, normal_texture: null, bent_normal_enabled: false, bent_normal_texture: null,
  rim_enabled: false, rim: 1, rim_tint: 0.5, rim_texture: null,
  clearcoat_enabled: false, clearcoat: 1, clearcoat_roughness: 0.5, clearcoat_texture: null,
  anisotropy_enabled: false, anisotropy: 0, anisotropy_flowmap: null,
  ao_enabled: false, ao_light_affect: 0, ao_texture: null, ao_on_uv2: false, ao_texture_channel: 0,
  heightmap_enabled: false, heightmap_scale: 5, heightmap_deep_parallax: false, heightmap_flip_tangent: false,
  heightmap_flip_binormal: false, heightmap_texture: null, heightmap_flip_texture: false,
  subsurf_scatter_enabled: false, subsurf_scatter_strength: 0, subsurf_scatter_skin_mode: false, subsurf_scatter_texture: null,
  subsurf_scatter_transmittance_enabled: false, subsurf_scatter_transmittance_color: new Color(1, 1, 1, 1),
  subsurf_scatter_transmittance_texture: null, subsurf_scatter_transmittance_depth: 0.1, subsurf_scatter_transmittance_boost: 0,
  backlight_enabled: false, backlight: new Color(0, 0, 0, 1), backlight_texture: null,
  refraction_enabled: false, refraction_scale: 0.05, refraction_texture: null, refraction_texture_channel: 0,
  detail_enabled: false, detail_mask: null, detail_blend_mode: 0, detail_uv_layer: 0, detail_albedo: null, detail_normal: null,
  uv1_scale: new Vector3(1, 1, 1), uv1_offset: new Vector3(0, 0, 0), uv1_triplanar: false, uv1_triplanar_sharpness: 1,
  uv1_world_triplanar: false,
  uv2_scale: new Vector3(1, 1, 1), uv2_offset: new Vector3(0, 0, 0), uv2_triplanar: false, uv2_triplanar_sharpness: 1,
  uv2_world_triplanar: false,
  texture_filter: 3, texture_repeat: true,
  disable_receive_shadows: false, shadow_to_opacity: false,
  billboard_mode: 0, billboard_keep_scale: false,
  particles_anim_h_frames: 1, particles_anim_v_frames: 1, particles_anim_loop: false,
  grow: false, grow_amount: 0, fixed_size: false, use_point_size: false, point_size: 1, use_particle_trails: false,
  use_z_clip_scale: false, z_clip_scale: 1, use_fov_override: false, fov_override: 75,
  proximity_fade_enabled: false, proximity_fade_distance: 1,
  msdf_pixel_range: 4, msdf_outline_size: 0,
  distance_fade_mode: 0, distance_fade_min_distance: 0, distance_fade_max_distance: 10,
  stencil_mode: 0, stencil_flags: 0, stencil_compare: 0, stencil_reference: 1, stencil_color: new Color(0, 0, 0, 1),
  stencil_outline_thickness: 0.01,
});
export class StandardMaterial3D extends BaseMaterial3D {}
export class ORMMaterial3D extends BaseMaterial3D {}
defprops(ORMMaterial3D, { orm_texture: null });

// ------------------------------------------------------------------ Shader
export const SHADER_MODE_SPATIAL = 0, SHADER_MODE_CANVAS_ITEM = 1, SHADER_MODE_PARTICLES = 2, SHADER_MODE_SKY = 3,
  SHADER_MODE_FOG = 4;
/** Parses `uniform type name : hints = default;` lines of Godot shader code. */
export function parse_uniforms(code) {
  const out = [];
  const re = /uniform\s+(\w+)\s+(\w+)\s*(?::\s*([^=;]+?))?\s*(?:=\s*([^;]+))?;/g;
  let m;
  while ((m = re.exec(code))) {
    const [, type, name, hints = '', defv] = m;
    out.push({ type, name, source_color: /source_color/.test(hints), def: parse_default(type, defv) });
  }
  return out;
}
function parse_default(type, s) {
  const inner = s ? /\(([^)]*)\)/.exec(s) : null;
  const nums = s ? ((inner ? inner[1] : s).match(/-?\d*\.?\d+(?:e-?\d+)?/gi) || []).map(Number) : [];
  switch (type) {
    case 'float': case 'int': case 'uint': return nums.length ? nums[0] : 0;
    case 'bool': return s ? /true/.test(s) : false;
    case 'vec2': return new Vector2(nums[0] || 0, nums.length > 1 ? nums[1] : nums[0] || 0);
    case 'vec3': return new Vector3(nums[0] || 0, nums[1] ?? nums[0] ?? 0, nums[2] ?? nums[0] ?? 0);
    case 'vec4': return new Color(nums[0] || 0, nums[1] ?? nums[0] ?? 0, nums[2] ?? nums[0] ?? 0, nums[3] ?? nums[0] ?? 0);
    default: return null;
  }
}
function detect_port(code) {
  if (/chase_step/.test(code)) return 'fairy';
  if (/flick_seed/.test(code)) return 'tv';
  if (/band_in/.test(code) && /progress/.test(code)) return 'radial_timer';
  if (/face_color/.test(code) && /outline_color/.test(code)) return 'target_marker';
  if (/v_kind/.test(code) && /blend_add/.test(code)) return 'night_glow';
  if (/blend_premul_alpha/.test(code)) return 'ui_premul';
  if (/rr_sdf/.test(code) || /band_pos/.test(code)) return 'pill_shine';
  return '';
}
export class Shader extends Resource {
  static MODE_SPATIAL = 0; static MODE_CANVAS_ITEM = 1; static MODE_PARTICLES = 2; static MODE_SKY = 3; static MODE_FOG = 4;
  constructor() {
    super();
    this._code = '';
    this._mode = SHADER_MODE_SPATIAL;
    this._port = '';
    this._uniforms = [];
    this._version = 0;
    this._defaults_tex = new Map();
    this.add_signals('changed');
  }
  get code() { return this._code; }
  set code(c) {
    this._code = String(c);
    const m = /shader_type\s+(\w+)/.exec(this._code);
    const t = m ? m[1] : 'spatial';
    this._mode = { spatial: 0, canvas_item: 1, particles: 2, sky: 3, fog: 4 }[t] ?? 0;
    this._port = detect_port(this._code);
    this._uniforms = parse_uniforms(this._code);
    const pull = /c\.z\s*\+=\s*(-?\d*\.?\d+)/.exec(this._code);
    this._pull = pull ? Number(pull[1]) : 0.6;
    this._render_mode = (/render_mode\s+([^;]+);/.exec(this._code) || [, ''])[1].split(',').map(s => s.trim());
    if (!this._port) push_warning(`Shader: no web port for this ${t} shader; drawn plain`);
    this._version++;
    this.changed.emit();
  }
  get_code() { return this._code; }
  set_code(c) { this.code = c; }
  get_mode() { return this._mode; }
  get_shader_uniform_list() {
    return this._uniforms.map(u => ({ name: u.name, type: u.type, hint_string: u.source_color ? 'source_color' : '' }));
  }
  set_default_texture_parameter(name, tex) { this._defaults_tex.set(name, tex); }
  get_default_texture_parameter(name) { return this._defaults_tex.get(name) ?? null; }
}

// ------------------------------------------------------------------ ported shaders
const VCOL = `
#if defined( USE_COLOR_ALPHA )
  vec4 gd_color() { return color; }
#elif defined( USE_COLOR )
  vec4 gd_color() { return vec4( color, 1.0 ); }
#else
  vec4 gd_color() { return vec4( 1.0 ); }
#endif`;
const UV2 = `
#ifdef USE_UV1
  vec2 gd_uv2() { return uv1; }
#else
  vec2 gd_uv2() { return vec2( 0.0 ); }
#endif`;
const FRAG_OUT = `
#include <tonemapping_fragment>
#include <colorspace_fragment>`;
const PORTS = {
  fairy: {
    side: THREE.FrontSide, vcol: true,
    vertex: `${VCOL}
varying vec4 v_col;
void main() { v_col = gd_color(); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
    fragment: `
uniform float TIME; uniform float low; uniform float high; uniform float hz_min; uniform float hz_max;
uniform float chase_step; uniform float chase_dim; uniform float boost; uniform bool vertex_srgb;
uniform float tint; uniform vec3 tint_a; uniform vec3 tint_b; uniform vec3 tint_c;
varying vec4 v_col;
void main() {
  float code = v_col.a;
  float b;
  if ( code < 0.5 ) {
    float ph = code * 2.0;
    float hz = mix( hz_min, hz_max, fract( ph * 7.31 + 0.13 ) );
    b = mix( low, high, 0.5 + 0.5 * sin( 6.2831853 * ( TIME * hz + ph ) ) );
  } else {
    float step_i = floor( ( code - 0.5 ) * 8.0 + 0.5 );
    float now = mod( floor( TIME / chase_step ), 4.0 );
    b = ( abs( step_i - now ) < 0.5 ) ? high : mix( chase_dim, high, 0.35 );
  }
  vec3 c = v_col.rgb;
  if ( vertex_srgb ) c = mix( c / 12.92, pow( ( c + 0.055 ) / 1.055, vec3( 2.4 ) ), step( vec3( 0.04045 ), c ) );
  if ( tint > 0.5 ) {
    float pick = floor( fract( code * 5.13 + 0.37 ) * 3.0 );
    c = pick < 0.5 ? tint_a : ( pick < 1.5 ? tint_b : tint_c );
  }
  gl_FragColor = vec4( c * b * boost, 1.0 );${FRAG_OUT}
}`,
    extra_uniforms: { vertex_srgb: true, tint: 0.0 },
  },
  night_glow: {
    side: THREE.DoubleSide, vcol: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    vertex: (sh) => `${VCOL}${UV2}
uniform float TIME;
varying float v_kind; varying vec3 v_col; varying float v_seed; varying vec2 v_uv;
void main() {
  vec4 col = gd_color();
  v_kind = col.a; v_col = col.rgb; v_uv = uv;
  vec4 c = modelViewMatrix * vec4( position, 1.0 );
  if ( col.a > 0.4 ) { c.xy += gd_uv2(); c.z += ${Number(sh._pull).toFixed(6)}; }
  v_seed = modelMatrix[ 3 ].x * 1.7 + modelMatrix[ 3 ].z * 2.3 + position.x * 3.1;
  gl_Position = projectionMatrix * c;
}`,
    fragment: `
uniform float TIME; uniform float night; uniform float gain;
varying float v_kind; varying vec3 v_col; varying float v_seed; varying vec2 v_uv;
void main() {
  float a;
  if ( v_kind < 0.2 ) {
    float along = clamp( v_uv.x, 0.0, 1.0 );
    float across = abs( v_uv.y * 2.0 - 1.0 );
    a = ( 1.0 - along ) * ( 1.0 - along ) * ( 1.0 - across * across ) * smoothstep( 0.0, 0.12, along );
  } else {
    float r = length( v_uv * 2.0 - 1.0 );
    float f = clamp( 1.0 - r, 0.0, 1.0 );
    a = f * f;
    if ( v_kind > 0.4 ) a += smoothstep( 0.45, 0.0, r ) * 0.9;
    if ( v_kind > 0.4 && v_kind < 0.6 ) a *= 0.78 + 0.14 * sin( TIME * 9.0 + v_seed ) + 0.08 * sin( TIME * 23.0 + v_seed * 1.3 );
  }
  gl_FragColor = vec4( v_col * ( a * night * gain ), 1.0 );${FRAG_OUT}
}`,
  },
  tv: {
    side: THREE.DoubleSide,
    vertex: `${UV2}
varying vec2 v_uv2;
void main() { v_uv2 = gd_uv2(); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
    fragment: `
uniform float TIME; uniform float flick_seed;
varying vec2 v_uv2;
void main() {
  vec2 uv = v_uv2;
  vec3 c = vec3( 0.17, 0.5, 0.2 ) * mix( 0.9, 1.06, step( 0.5, fract( uv.x * 7.0 ) ) );
  float px = abs( uv.x - 0.5 );
  float py = abs( uv.y - 0.46 );
  if ( px < 0.055 && py < 0.3 ) c = vec3( 0.64, 0.5, 0.32 );
  if ( px < 0.075 && abs( py - 0.25 ) < 0.012 ) c = vec3( 0.95, 0.95, 0.9 );
  if ( uv.y > 0.86 ) {
    c = vec3( 0.07, 0.09, 0.2 );
    if ( uv.y < 0.95 && uv.x > 0.06 && uv.x < 0.6 && fract( uv.x * 9.0 ) < 0.7 ) c = vec3( 0.85, 0.85, 0.8 );
  }
  float t = TIME + flick_seed;
  float f = 0.88 + 0.06 * sin( t * 21.0 ) * sin( t * 2.7 ) + 0.03 * sin( uv.y * 140.0 );
  gl_FragColor = vec4( c * f, 1.0 );${FRAG_OUT}
}`,
  },
  radial_timer: {
    side: THREE.DoubleSide, transparent: true, depthWrite: false,
    vertex: `${BILLBOARD_GLSL(1, true)}
varying vec2 v_uv;
void main() { v_uv = uv; gl_Position = projectionMatrix * ( gdBillboardMV() * vec4( position, 1.0 ) ); }`,
    fragment: `
uniform float progress; uniform float alpha; uniform vec4 disc_color; uniform vec4 band_color; uniform vec4 rim_color;
uniform float band_in; uniform float band_out;
varying vec2 v_uv;
void main() {
  vec2 p = v_uv * 2.0 - 1.0;
  float r = length( p );
  float aa = max( fwidth( r ), 0.001 );
  float disc = 1.0 - smoothstep( 1.0 - aa, 1.0, r );
  float ang = atan( p.x, -p.y );
  if ( ang < 0.0 ) ang += 6.2831853;
  float frac = ang / 6.2831853;
  float band = smoothstep( band_in - aa, band_in, r ) * ( 1.0 - smoothstep( band_out - aa, band_out, r ) );
  float filled = band * step( frac, progress );
  vec4 col = mix( disc_color, band_color, filled );
  float rim = smoothstep( band_out - aa, band_out, r );
  col = mix( col, rim_color, rim );
  gl_FragColor = vec4( col.rgb, col.a * disc * alpha );${FRAG_OUT}
}`,
  },
  target_marker: {
    side: THREE.DoubleSide, vcol: true,
    vertex: `${VCOL}
varying float v_k;
void main() { v_k = gd_color().r; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
    fragment: `
uniform vec4 face_color; uniform vec4 side_color; uniform vec4 outline_color;
varying float v_k;
void main() {
  float k = v_k;
  vec3 c = k > 0.75 ? face_color.rgb : ( k > 0.25 ? side_color.rgb : outline_color.rgb );
  gl_FragColor = vec4( c, 1.0 );${FRAG_OUT}
}`,
  },
};
const PLAIN_PORT = {
  side: THREE.DoubleSide,
  vertex: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
  fragment: `void main() { gl_FragColor = vec4( 1.0 ); ${FRAG_OUT} }`,
};

// ------------------------------------------------------------------ ShaderMaterial
export class ShaderMaterial extends Material {
  constructor() {
    super();
    this._shader = null;
    this._shader_ver = -1;
    this._params = new Map();
    this._uniforms = null;
  }
  get shader() { return this._shader; }
  set shader(s) { this._shader = s; this._shader_ver = -1; this._uniforms = null; this._touch(); }
  get_shader() { return this._shader; } set_shader(s) { this.shader = s; }
  set_shader_parameter(name, value) {
    if (value === null || value === undefined) this._params.delete(name); else this._params.set(name, clone_val(value));
    if (this._uniforms && this._uniforms[name]) this._apply_uniform(name);
  }
  get_shader_parameter(name) {
    if (this._params.has(name)) return clone_val(this._params.get(name));
    return null;
  }
  _after_duplicate(src) {
    this._shader = src._shader;
    for (const [k, v] of src._params) this._params.set(k, clone_val(v));
  }
  duplicate(deep = false) { const c = super.duplicate(deep); c._uniforms = null; c._shader_ver = -1; return c; }
  /** Godot value -> uniform value, with source_color sRGB -> linear. */
  _apply_uniform(name) {
    const u = this._uniforms[name];
    const info = u.gd_info;
    let v = this._params.has(name) ? this._params.get(name) : info?.def;
    if (v === undefined || v === null) return;
    if (v instanceof Color) {
      const c = info && info.source_color ? v.srgb_to_linear() : v;
      if (u.value && u.value.isVector4) u.value.set(c.r, c.g, c.b, c.a);
      else if (u.value && u.value.isVector3) u.value.set(c.r, c.g, c.b);
      else u.value = new THREE.Vector4(c.r, c.g, c.b, c.a);
    } else if (v instanceof Vector3) {
      if (u.value && u.value.isVector3) u.value.set(v.x, v.y, v.z); else u.value = new THREE.Vector3(v.x, v.y, v.z);
    } else if (v instanceof Vector2) {
      if (u.value && u.value.isVector2) u.value.set(v.x, v.y); else u.value = new THREE.Vector2(v.x, v.y);
    } else if (v && typeof v._three === 'function') u.value = v._three();
    else u.value = v;
  }
  _port() {
    const s = this._shader;
    if (!s) return null;
    if (s._mode !== SHADER_MODE_SPATIAL) return null;
    return PORTS[s._port] || PLAIN_PORT;
  }
  _binding() {
    const p = this._port();
    return { render_order: this._v.render_priority, receive_shadow: false, port: this._shader ? this._shader._port : '',
      vcol: !!(p && p.vcol), transparent: !!(p && p.transparent) };
  }
  _build() {
    const s = this._shader;
    const port = this._port();
    if (!port) { if (!this._m3) this._m3 = new THREE.MeshBasicMaterial({ visible: false }); return; }
    if (!this._m3 || this._shader_ver !== s._version || !this._m3.isShaderMaterial) {
      this._shader_ver = s._version;
      this._m3?.dispose();
      const uniforms = { TIME: SHADER_TIME };
      for (const info of s._uniforms) {
        uniforms[info.name] = { value: null, gd_info: info };
      }
      for (const [k, v] of Object.entries(port.extra_uniforms || {})) if (!uniforms[k]) uniforms[k] = { value: v };
      this._uniforms = uniforms;
      const vs = typeof port.vertex === 'function' ? port.vertex(s) : port.vertex;
      const fs = typeof port.fragment === 'function' ? port.fragment(s) : port.fragment;
      this._m3 = new THREE.ShaderMaterial({
        uniforms, vertexShader: vs, fragmentShader: fs, side: port.side ?? THREE.FrontSide,
        transparent: !!port.transparent, depthWrite: port.depthWrite ?? true, vertexColors: !!port.vcol,
        blending: port.blending ?? THREE.NormalBlending, lights: false, fog: false,
      });
      this._m3.userData.gd_material = this;
      for (const k of Object.keys(uniforms)) if (uniforms[k].gd_info) this._apply_uniform(k);
    }
  }
}

// ------------------------------------------------------------------ canvas_item shader ports (2D layer helper)
/** Draws a canvas_item ShaderMaterial on Canvas2D: the 2D layer calls this for a
 *  CanvasItem whose material is a ShaderMaterial with one of the two game shaders.
 *  `rect` is {x, y, w, h} in the context's current units, `src` the item texture
 *  source (ui_premul) and `modulate` the inherited Color. Returns false when the
 *  shader is not one of the ports (draw the item normally then). */
export function draw_canvas_shader(mat, ctx, rect, src = null, modulate = null) {
  const s = mat && mat._shader;
  if (!s || s._mode !== SHADER_MODE_CANVAS_ITEM) return false;
  const P = (n, d) => { const v = mat.get_shader_parameter(n); if (v !== null) return v; const u = s._uniforms.find(x => x.name === n); return u ? u.def : d; };
  const ma = modulate ? modulate.a : 1;
  if (s._port === 'ui_premul') {
    if (!src) return true;
    ctx.save();
    ctx.globalAlpha *= ma;
    if (modulate && (modulate.r !== 1 || modulate.g !== 1 || modulate.b !== 1)) ctx.filter = 'none';
    ctx.drawImage(src, rect.x, rect.y, rect.w, rect.h);
    ctx.restore();
    return true;
  }
  if (s._port === 'pill_shine') {
    const size = P('rect_size', new Vector2(rect.w, rect.h));
    const radius = P('radius', 20), band_pos = P('band_pos', -1), band_w = P('band_width', 0.3), skew = P('skew', 0.364);
    const band_alpha = P('band_alpha', 0.8), whiten = P('whiten', 0);
    const sx = rect.w / Math.max(size.x, 1), sy = rect.h / Math.max(size.y, 1);
    ctx.save();
    ctx.translate(rect.x, rect.y);
    ctx.scale(sx, sy);
    ctx.beginPath();
    const r = Math.min(radius, size.x / 2, size.y / 2);
    if (ctx.roundRect) ctx.roundRect(0, 0, size.x, size.y, r); else ctx.rect(0, 0, size.x, size.y);
    ctx.clip();
    if (whiten > 0) { ctx.fillStyle = `rgba(255,255,255,${Math.min(1, whiten * ma)})`; ctx.fillRect(0, 0, size.x, size.y); }
    // Band: x = (px.x + px.y * skew) / w, alpha falls off between 0.6 and 1.0 of half the width.
    const half = band_w * 0.5, W = Math.max(size.x, 1);
    ctx.setTransform(ctx.getTransform().multiply(new DOMMatrix([1, 0, skew, 1, 0, 0]).inverse()));
    const g = ctx.createLinearGradient((band_pos - half) * W, 0, (band_pos + half) * W, 0);
    const a = band_alpha * ma;
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.2, `rgba(255,255,255,${a})`);
    g.addColorStop(0.8, `rgba(255,255,255,${a})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect((band_pos - half) * W, -size.y * 2, band_w * W, size.y * 4);
    ctx.restore();
    return true;
  }
  return false;
}
