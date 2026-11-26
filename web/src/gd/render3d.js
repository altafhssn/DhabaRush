// Camera3D, lights, Environment / WorldEnvironment and the 3D render entry
// points engine.js calls: create_renderer(), render_world(), (subviewport.js)
// render_subviewports(). Camera maths follow Godot 4.7's camera_3d.cpp and
// projection.cpp (tests/3d_test.js checks them against Godot).
import * as THREE from 'three';
import { Node } from './node.js';
import { Resource, push_error } from './object.js';
import { Vector2, Vector3 } from './math.js';
import { Color } from './color.js';
import { Basis, Transform3D, Projection } from './transform.js';
import { Node3D, VisualInstance3D, world_of_viewport, three_color, mat4_from_xf, run_pre_render } from './node3d.js';

export const render_settings = {
  /** project.godot rendering/environment/defaults/default_clear_color */
  default_clear_color: new Color(0.62, 0.82, 0.93, 1),
  /** rendering/lights_and_shadows/directional_shadow/size */
  directional_shadow_size: 1024,
  /** Bumped by every render_world() call. */
  frame: 0,
};

// ------------------------------------------------------------------ Camera3D
export const PROJECTION_PERSPECTIVE = 0, PROJECTION_ORTHOGONAL = 1, PROJECTION_FRUSTUM = 2;
export const KEEP_WIDTH = 0, KEEP_HEIGHT = 1;
export class Camera3D extends Node3D {
  static PROJECTION_PERSPECTIVE = 0; static PROJECTION_ORTHOGONAL = 1; static PROJECTION_FRUSTUM = 2;
  static KEEP_WIDTH = 0; static KEEP_HEIGHT = 1;
  static DOPPLER_TRACKING_DISABLED = 0; static DOPPLER_TRACKING_IDLE_STEP = 1; static DOPPLER_TRACKING_PHYSICS_STEP = 2;
  static NOTIFICATION_BECAME_CURRENT = 50; static NOTIFICATION_LOST_CURRENT = 51;
  constructor() {
    super();
    this.projection = PROJECTION_PERSPECTIVE;
    this.fov = 75;
    this.size = 1;
    this.near = 0.05;
    this.far = 4000;
    this.keep_aspect = KEEP_HEIGHT;
    this.h_offset = 0;
    this.v_offset = 0;
    this.frustum_offset = new Vector2();
    this.cull_mask = 0xFFFFF;
    this.environment = null;
    this.attributes = null;
    this.compositor = null;
    this.doppler_tracking = 0;
    this._current = false;
    this._vp = null;
    this._persp = new THREE.PerspectiveCamera();
    this._ortho = new THREE.OrthographicCamera();
    for (const c of [this._persp, this._ortho]) { c.matrixAutoUpdate = false; c.matrixWorldAutoUpdate = false; }
  }
  // ---------------------------------------------------------------- current
  get current() { return this.is_current(); }
  set current(v) { if (v) this.make_current(); else this.clear_current(); }
  is_current() { return this.is_inside_tree() && this._vp ? this._vp._camera3d === this : this._current; }
  make_current() {
    this._current = true;
    if (!this.is_inside_tree() || !this._vp) return;
    _camera_set(this._vp, this);
  }
  clear_current(enable_next = true) {
    this._current = false;
    if (!this.is_inside_tree() || !this._vp) return;
    if (this._vp._camera3d === this) {
      _camera_set(this._vp, null);
      if (enable_next) _camera_next(this._vp, this);
    }
  }
  _enter_world() {
    const vp = this.get_viewport();
    this._vp = vp;
    if (!vp) return;
    const set = (vp._cameras3d ??= new Set());
    const first = set.size === 0;
    set.add(this);
    if (this._current || first) _camera_set(vp, this);
  }
  _exit_world() {
    const vp = this._vp;
    if (!vp) return;
    if (vp._camera3d === this) { this.clear_current(); this._current = true; } else this._current = false;
    vp._cameras3d?.delete(this);
    this._vp = null;
  }
  // ---------------------------------------------------------------- projection setup
  set_perspective(fov, near, far) { this.fov = fov; this.near = near; this.far = far; this.projection = PROJECTION_PERSPECTIVE; }
  set_orthogonal(size, near, far) { this.size = size; this.near = near; this.far = far; this.projection = PROJECTION_ORTHOGONAL; }
  set_frustum(size, offset, near, far) {
    this.size = size; this.frustum_offset = offset.copy(); this.near = near; this.far = far; this.projection = PROJECTION_FRUSTUM;
  }
  set_projection(p) { this.projection = p; }
  get_projection() { return this.projection; }
  _vp_size() {
    const vp = this._vp || this.get_viewport();
    return vp ? vp.get_visible_rect().size : new Vector2(1, 1);
  }
  /** Godot's _get_camera_projection(near) for a viewport aspect. */
  _projection(aspect, near = this.near) {
    const p = new Projection();
    const flip = this.keep_aspect === KEEP_WIDTH;
    if (this.projection === PROJECTION_ORTHOGONAL) p.set_orthogonal(this.size, aspect, near, this.far, flip);
    else if (this.projection === PROJECTION_FRUSTUM) p.set_frustum(this.size, aspect, this.frustum_offset, near, this.far, flip);
    else p.set_perspective(this.fov, aspect, near, this.far, flip);
    return p;
  }
  get_camera_projection() { const s = this._vp_size(); return this._projection(s.x / s.y); }
  get_camera_transform() {
    const t = this.global_transform.orthonormalized();
    t.origin = t.origin.add(t.basis.get_column(1).mul(this.v_offset)).add(t.basis.get_column(0).mul(this.h_offset));
    return t;
  }
  get_camera_rid() { return this; }
  // ---------------------------------------------------------------- projections (canvas units)
  unproject_position(p) {
    if (!this.is_inside_tree()) { push_error('Camera is not inside scene.'); return new Vector2(); }
    const s = this._vp_size();
    const cm = this._projection(s.x / s.y);
    const lp = this.get_camera_transform().xform_inv(p);
    const r = cm.xform4(lp.x, lp.y, lp.z, 1);
    if (r[3] === 0) return new Vector2();
    return new Vector2((r[0] / r[3] * 0.5 + 0.5) * s.x, (-r[1] / r[3] * 0.5 + 0.5) * s.y);
  }
  is_position_behind(p) {
    const t = this.global_transform;
    const eye = t.basis.get_column(2).normalized().neg();
    return eye.dot(p.sub(t.origin)) < this.near;
  }
  get_frustum() {
    if (!this.is_inside_tree()) return [];
    const s = this._vp_size();
    return this._projection(s.x / s.y).get_projection_planes(this.get_camera_transform());
  }
  is_position_in_frustum(p) {
    for (const pl of this.get_frustum()) if (pl.is_point_over(p)) return false;
    return true;
  }
  project_local_ray_normal(sp) {
    const s = this._vp_size();
    if (this.projection === PROJECTION_ORTHOGONAL) return new Vector3(0, 0, -1);
    const cm = this._projection(s.x / s.y);
    // Godot 4.7 takes the frustum as symmetric here (the offset is ignored, checked against Godot).
    const he = this.projection === PROJECTION_FRUSTUM ? new Vector2(this.near / cm.m[0], this.near / cm.m[5])
      : cm.get_viewport_half_extents();
    return new Vector3(((sp.x / s.x) * 2 - 1) * he.x, ((1 - sp.y / s.y) * 2 - 1) * he.y, -this.near).normalized();
  }
  project_ray_normal(sp) {
    if (!this.is_inside_tree()) { push_error('Camera is not inside scene.'); return new Vector3(); }
    return this.get_camera_transform().basis.xform(this.project_local_ray_normal(sp)).normalized();
  }
  project_ray_origin(sp) {
    if (!this.is_inside_tree()) { push_error('Camera is not inside scene.'); return new Vector3(); }
    const s = this._vp_size();
    if (this.projection !== PROJECTION_ORTHOGONAL) return this.get_camera_transform().origin;
    const px = sp.x / s.x, py = sp.y / s.y;
    let hs, vs;
    if (this.keep_aspect === KEEP_WIDTH) { vs = this.size / (s.x / s.y); hs = this.size; } else { hs = this.size * (s.x / s.y); vs = this.size; }
    const ray = new Vector3(px * hs - hs / 2, (1 - py) * vs - vs / 2, -this.near);
    return this.get_camera_transform().xform(ray);
  }
  project_position(sp, z_depth) {
    if (!this.is_inside_tree()) { push_error('Camera is not inside scene.'); return new Vector3(); }
    if (z_depth === 0 && this.projection !== PROJECTION_ORTHOGONAL) return this.global_transform.origin;
    const s = this._vp_size();
    // Frustum mode: Godot scales the near-plane extents (offset included) to z_depth.
    const he = this.projection === PROJECTION_FRUSTUM
      ? this._projection(s.x / s.y).get_viewport_half_extents().mul(z_depth / this.near)
      : this._projection(s.x / s.y, z_depth).get_viewport_half_extents();
    const x = ((sp.x / s.x) * 2 - 1) * he.x, y = ((1 - sp.y / s.y) * 2 - 1) * he.y;
    return this.get_camera_transform().xform(new Vector3(x, y, -z_depth));
  }
  get_pyramid_shape_rid() { return null; }
  set_cull_mask_value(layer, v) { const b = 1 << (layer - 1); this.cull_mask = v ? (this.cull_mask | b) : (this.cull_mask & ~b); }
  get_cull_mask_value(layer) { return (this.cull_mask & (1 << (layer - 1))) !== 0; }
  /** The configured THREE camera for a render of the given aspect. */
  _three_camera(aspect) {
    const cam = this.projection === PROJECTION_ORTHOGONAL ? this._ortho : this._persp;
    const p = this._projection(aspect);
    cam.projectionMatrix.fromArray(p.m);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    cam.near = this.near; cam.far = this.far;
    mat4_from_xf(this.get_camera_transform(), cam.matrixWorld);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    cam.matrix.copy(cam.matrixWorld);
    cam.layers.mask = this.cull_mask | 1;
    return cam;
  }
}
function _camera_set(vp, cam) {
  if (vp._camera3d === cam) return;
  const old = vp._camera3d;
  vp._camera3d = cam;
  old?._notification?.(Camera3D.NOTIFICATION_LOST_CURRENT);
  cam?._notification?.(Camera3D.NOTIFICATION_BECAME_CURRENT);
}
function _camera_next(vp, exclude) {
  for (const c of vp._cameras3d || []) {
    if (c === exclude || !c.is_inside_tree()) continue;
    if (vp._camera3d) return;
    c.make_current();
  }
}

// ------------------------------------------------------------------ lights
export class Light3D extends VisualInstance3D {
  static PARAM_ENERGY = 0; static PARAM_INDIRECT_ENERGY = 1; static PARAM_VOLUMETRIC_FOG_ENERGY = 2; static PARAM_SPECULAR = 3;
  static PARAM_RANGE = 4; static PARAM_SIZE = 5; static PARAM_ATTENUATION = 6; static PARAM_SPOT_ANGLE = 7;
  static PARAM_SPOT_ATTENUATION = 8; static PARAM_SHADOW_MAX_DISTANCE = 9; static PARAM_SHADOW_SPLIT_1_OFFSET = 10;
  static PARAM_SHADOW_SPLIT_2_OFFSET = 11; static PARAM_SHADOW_SPLIT_3_OFFSET = 12; static PARAM_SHADOW_FADE_START = 13;
  static PARAM_SHADOW_NORMAL_BIAS = 14; static PARAM_SHADOW_BIAS = 15; static PARAM_SHADOW_PANCAKE_SIZE = 16;
  static PARAM_SHADOW_OPACITY = 17; static PARAM_SHADOW_BLUR = 18; static PARAM_TRANSMITTANCE_BIAS = 19; static PARAM_INTENSITY = 20;
  static BAKE_DISABLED = 0; static BAKE_STATIC = 1; static BAKE_DYNAMIC = 2;
  constructor() {
    super();
    this.light_color = new Color(1, 1, 1, 1);
    this.light_energy = 1;
    this.light_indirect_energy = 1;
    this.light_volumetric_fog_energy = 1;
    this.light_specular = 0.5;
    this.light_negative = false;
    this.light_cull_mask = 0xFFFFFFFF;
    this.light_bake_mode = 2;
    this.light_size = 0;
    this.light_angular_distance = 0;
    this.light_projector = null;
    this.light_temperature = 6500;
    this.light_intensity_lumens = 1000;
    this.shadow_enabled = false;
    this.shadow_bias = 0.1;
    this.shadow_normal_bias = 1;
    this.shadow_reverse_cull_face = false;
    this.shadow_transmittance_bias = 0.05;
    this.shadow_opacity = 1;
    this.shadow_blur = 1;
    this.shadow_caster_mask = 0xFFFFFFFF;
    this.distance_fade_enabled = false;
    this.editor_only = false;
    this._light = this._make_light();
  }
  _make_light() { return new THREE.Object3D(); }
  static _PARAMS = ['light_energy', 'light_indirect_energy', 'light_volumetric_fog_energy', 'light_specular', 'omni_range',
    'light_size', 'omni_attenuation', 'spot_angle', 'spot_angle_attenuation', 'directional_shadow_max_distance',
    'directional_shadow_split_1', 'directional_shadow_split_2', 'directional_shadow_split_3', 'directional_shadow_fade_start',
    'shadow_normal_bias', 'shadow_bias', 'directional_shadow_pancake_size', 'shadow_opacity', 'shadow_blur',
    'shadow_transmittance_bias', 'light_intensity_lumens'];
  set_param(p, v) { const k = Light3D._PARAMS[p]; if (k) this[k] = v; }
  get_param(p) { const k = Light3D._PARAMS[p]; return k && this[k] !== undefined ? this[k] : 0; }
  set_shadow(v) { this.shadow_enabled = v; }
  has_shadow() { return this.shadow_enabled; }
  get_correlated_color() { return new Color(1, 1, 1, 1); }
  _enter_world() { if (this._world) { this._world._lights.add(this); this._world.scene.add(this._light); } }
  _exit_world() { if (this._world) { this._world._lights.delete(this); } this._light.removeFromParent(); }
  _energy() { return (this.light_negative ? -1 : 1) * this.light_energy * Math.PI; }
  /** Per render: copy the Godot state onto the THREE light. */
  _sync(_cam, _aspect) {}
}

export class DirectionalLight3D extends Light3D {
  static SHADOW_ORTHOGONAL = 0; static SHADOW_PARALLEL_2_SPLITS = 1; static SHADOW_PARALLEL_4_SPLITS = 2;
  static SKY_MODE_LIGHT_AND_SKY = 0; static SKY_MODE_LIGHT_ONLY = 1; static SKY_MODE_SKY_ONLY = 2;
  constructor() {
    super();
    this.directional_shadow_mode = 2;
    this.directional_shadow_split_1 = 0.1;
    this.directional_shadow_split_2 = 0.2;
    this.directional_shadow_split_3 = 0.5;
    this.directional_shadow_blend_splits = false;
    this.directional_shadow_fade_start = 0.8;
    this.directional_shadow_max_distance = 100;
    this.directional_shadow_pancake_size = 20;
    this.sky_mode = 0;
    this.shadow_normal_bias = 2;
  }
  _make_light() {
    const l = new THREE.DirectionalLight(0xffffff, 1);
    l.matrixAutoUpdate = true;
    l.target.matrixAutoUpdate = true;
    l.add(l.target);    // target as a child: its world matrix updates with the light
    return l;
  }
  _sync(cam, aspect) {
    const l = this._light;
    const vis = this.is_visible_in_tree() && !this.editor_only;
    l.visible = vis;
    if (!vis) return;
    three_color(this.light_color, l.color);
    l.intensity = this._energy();
    l.layers.mask = 0xFFFFFFFF;
    const gt = this.global_transform;
    const dir = gt.basis.get_column(2).normalized().neg();   // Godot lights shine along -Z
    const shadow = !!this.shadow_enabled && !!cam;
    l.castShadow = shadow;
    let pos, focus;
    if (shadow) {
      const fit = this._fit_shadow(cam, aspect, dir);
      pos = fit.pos; focus = pos.add(dir);
    } else {
      pos = dir.neg().mul(50); focus = new Vector3();
    }
    l.position.set(pos.x, pos.y, pos.z);
    // target is a child of the light: local offset along the light direction
    l.target.position.set(focus.x - pos.x, focus.y - pos.y, focus.z - pos.z);
    l.updateMatrixWorld(true);
  }
  /** Godot's orthogonal directional shadow fit: a bounding sphere of the camera
   *  frustum slice [near, min(far, max_distance)], snapped to texels. */
  _fit_shadow(cam, aspect, dir) {
    const size = render_settings.directional_shadow_size;
    const l = this._light;
    const s = l.shadow;
    if (s.mapSize.x !== size) { s.mapSize.set(size, size); s.map?.dispose(); s.map = null; }
    const ct = cam.get_camera_transform();
    const maxd = Math.min(cam.far, this.directional_shadow_max_distance);
    const near = Math.min(cam.near, maxd);
    const p = new Projection();
    if (cam.projection === PROJECTION_ORTHOGONAL) {
      const he = cam._projection(aspect).get_viewport_half_extents();
      p.set_orthogonal(he.y * 2, aspect, near, maxd, false);
    } else {
      const he = cam._projection(aspect).get_viewport_half_extents();
      const fovy = Math.atan(he.y / cam.near) * 2 * 180 / Math.PI;
      p.set_perspective(fovy, aspect, near, maxd, false);
    }
    const inv = p.inverse();
    const pts = [];
    for (const z of [-1, 1]) for (const y of [-1, 1]) for (const x of [-1, 1]) {
      const r = inv.xform4(x, y, z, 1);
      pts.push(ct.xform(new Vector3(r[0] / r[3], r[1] / r[3], r[2] / r[3])));
    }
    let center = new Vector3();
    for (const q of pts) center = center.add(q);
    center = center.div(8);
    let radius = 0;
    for (const q of pts) radius = Math.max(radius, center.distance_to(q));
    radius *= size / (size - 2);
    // the THREE shadow camera's axes (lookAt with world up), as Godot's light basis without roll
    const b = Math.abs(dir.y) > 0.999 ? new Basis(new Vector3(1, 0, 0), new Vector3(0, 0, -1), new Vector3(0, 1, 0))
      : Basis.looking_at(dir, Vector3.UP);
    const xv = b.x, yv = b.y, zv = b.z;
    const unit = radius * 4 / size;
    const snap = (v) => Math.floor(v / unit + 0.5) * unit;
    const x0 = snap(xv.dot(center) - radius), x1 = snap(xv.dot(center) + radius);
    const y0 = snap(yv.dot(center) - radius), y1 = snap(yv.dot(center) + radius);
    const zc = zv.dot(center);
    const z_min = zc - radius;
    const z_max = zc + radius + this.directional_shadow_pancake_size + 20;   // casters between the sun and the view
    const hx = (x1 - x0) * 0.5, hy = (y1 - y0) * 0.5;
    const pos = xv.mul(x0 + hx).add(yv.mul(y0 + hy)).add(zv.mul(z_max));
    const c = s.camera;
    c.left = -hx; c.right = hx; c.bottom = -hy; c.top = hy; c.near = 0; c.far = z_max - z_min;
    c.updateProjectionMatrix();
    s.intensity = Math.max(0, Math.min(1, this.shadow_opacity));
    const texel = (2 * radius) / size;
    s.bias = -0.0002 * this.shadow_bias * 10;
    s.normalBias = texel * 0.5 * this.shadow_normal_bias;
    s.radius = Math.max(1, this.shadow_blur);
    return { pos };
  }
}

export class OmniLight3D extends Light3D {
  static SHADOW_DUAL_PARABOLOID = 0; static SHADOW_CUBE = 1;
  constructor() { super(); this.omni_range = 5; this.omni_attenuation = 1; this.omni_shadow_mode = 1; this.shadow_normal_bias = 1; }
  _make_light() { return new THREE.PointLight(0xffffff, 1, 5, 1); }
  _sync() {
    const l = this._light;
    l.visible = this.is_visible_in_tree();
    if (!l.visible) return;
    three_color(this.light_color, l.color);
    l.intensity = this._energy();
    l.distance = this.omni_range; l.decay = this.omni_attenuation;
    const p = this.global_position;
    l.position.set(p.x, p.y, p.z);
    l.castShadow = !!this.shadow_enabled;
    l.shadow.intensity = this.shadow_opacity;
    l.updateMatrixWorld(true);
  }
}
export class SpotLight3D extends Light3D {
  constructor() { super(); this.spot_range = 5; this.spot_attenuation = 1; this.spot_angle = 45; this.spot_angle_attenuation = 1; }
  _make_light() { const l = new THREE.SpotLight(0xffffff, 1, 5, Math.PI / 4, 0, 1); l.add(l.target); return l; }
  _sync() {
    const l = this._light;
    l.visible = this.is_visible_in_tree();
    if (!l.visible) return;
    three_color(this.light_color, l.color);
    l.intensity = this._energy();
    l.distance = this.spot_range; l.decay = this.spot_attenuation;
    l.angle = this.spot_angle * Math.PI / 180; l.penumbra = Math.min(1, Math.max(0, 1 - 1 / Math.max(this.spot_angle_attenuation, 0.0001)) );
    const t = this.global_transform;
    l.position.set(t.origin.x, t.origin.y, t.origin.z);
    const d = t.basis.get_column(2).neg();
    l.target.position.set(d.x, d.y, d.z);
    l.castShadow = !!this.shadow_enabled;
    l.updateMatrixWorld(true);
  }
}

// ------------------------------------------------------------------ Environment
export class Environment extends Resource {
  static BG_CLEAR_COLOR = 0; static BG_COLOR = 1; static BG_SKY = 2; static BG_CANVAS = 3; static BG_KEEP = 4;
  static BG_CAMERA_FEED = 5; static BG_MAX = 6;
  static AMBIENT_SOURCE_BG = 0; static AMBIENT_SOURCE_DISABLED = 1; static AMBIENT_SOURCE_COLOR = 2; static AMBIENT_SOURCE_SKY = 3;
  static REFLECTION_SOURCE_BG = 0; static REFLECTION_SOURCE_DISABLED = 1; static REFLECTION_SOURCE_SKY = 2;
  static TONE_MAPPER_LINEAR = 0; static TONE_MAPPER_REINHARDT = 1; static TONE_MAPPER_FILMIC = 2; static TONE_MAPPER_ACES = 3;
  static TONE_MAPPER_AGX = 4;
  static GLOW_BLEND_MODE_ADDITIVE = 0; static GLOW_BLEND_MODE_SCREEN = 1; static GLOW_BLEND_MODE_SOFTLIGHT = 2;
  static GLOW_BLEND_MODE_REPLACE = 3; static GLOW_BLEND_MODE_MIX = 4;
  static FOG_MODE_EXPONENTIAL = 0; static FOG_MODE_DEPTH = 1;
  constructor() {
    super();
    this.background_mode = 0;
    this.background_color = new Color(0, 0, 0, 1);
    this.background_energy_multiplier = 1;
    this.background_intensity = 30000;
    this.background_canvas_max_layer = 0;
    this.sky = null;
    this.sky_custom_fov = 0;
    this.sky_rotation = new Vector3();
    this.ambient_light_source = 0;
    this.ambient_light_color = new Color(0, 0, 0, 1);
    this.ambient_light_sky_contribution = 1;
    this.ambient_light_energy = 1;
    this.reflected_light_source = 0;
    this.tonemap_mode = 0;
    this.tonemap_exposure = 1;
    this.tonemap_white = 1;
    this.fog_enabled = false;
    this.fog_mode = 0;
    this.fog_light_color = new Color(0.518, 0.553, 0.608, 1);
    this.fog_light_energy = 1;
    this.fog_density = 0.01;
    this.fog_depth_begin = 10;
    this.fog_depth_end = 100;
    this.fog_height = 0;
    this.fog_height_density = 0;
    this.fog_sky_affect = 1;
    this.glow_enabled = false;
    this.glow_intensity = 0.8;
    this.glow_strength = 1;
    this.glow_bloom = 0;
    this.glow_blend_mode = 2;
    this.glow_hdr_threshold = 1;
    this.ssao_enabled = false;
    this.ssr_enabled = false;
    this.ssil_enabled = false;
    this.sdfgi_enabled = false;
    this.volumetric_fog_enabled = false;
    this.adjustment_enabled = false;
    this.adjustment_brightness = 1;
    this.adjustment_contrast = 1;
    this.adjustment_saturation = 1;
  }
}

export class WorldEnvironment extends Node {
  constructor() { super(); this._env = null; this.camera_attributes = null; this.compositor = null; this._w = null; }
  get environment() { return this._env; }
  set environment(e) {
    const old = this._env;
    this._env = e;
    if (this._w && this._w.environment === old) this._w.environment = e;
  }
  _on_enter_tree() {
    this._w = world_of_viewport(this.get_viewport());
    if (this._w) this._w.environment = this._env;
  }
  _on_exit_tree() {
    if (this._w && this._w.environment === this._env) this._w.environment = null;
    this._w = null;
  }
}

// ------------------------------------------------------------------ renderer
/** The shared renderer on the #gl canvas. msaa: Viewport.MSAA_* (0 = off). */
export function create_renderer(canvas, { msaa = 1, alpha = false, power = 'high-performance' } = {}) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: msaa > 0, alpha, powerPreference: power, stencil: false });
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.NoToneMapping;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  r.sortObjects = true;
  return r;
}
const _bg = new THREE.Color();
/** Renders one world from one camera into `target` (null = the canvas). */
export function render_view(renderer, world, cam, aspect, target = null, transparent_bg = false) {
  const env = (cam && cam.environment) || world.environment || world.fallback_environment;
  // background
  let bg = render_settings.default_clear_color, bga = 1;
  if (env && env.background_mode === Environment.BG_COLOR) bg = env.background_color.mul(env.background_energy_multiplier).with_a(1);
  if (transparent_bg) bga = 0;
  renderer.setClearColor(three_color(bg, _bg), bga);
  // ambient
  const amb = world._ambient;
  if (env) {
    let ac = null;
    switch (env.ambient_light_source) {
      case Environment.AMBIENT_SOURCE_COLOR: ac = env.ambient_light_color; break;
      case Environment.AMBIENT_SOURCE_BG:
        ac = env.background_mode === Environment.BG_COLOR ? env.background_color
          : env.background_mode === Environment.BG_CLEAR_COLOR ? render_settings.default_clear_color : null;
        break;
      default: ac = null;
    }
    if (ac) { three_color(ac, amb.color); amb.intensity = env.ambient_light_energy * Math.PI; } else amb.intensity = 0;
    if (env.tonemap_mode === Environment.TONE_MAPPER_LINEAR && env.tonemap_exposure === 1) renderer.toneMapping = THREE.NoToneMapping;
    else {
      renderer.toneMapping = [THREE.LinearToneMapping, THREE.ReinhardToneMapping, THREE.CineonToneMapping,
        THREE.ACESFilmicToneMapping, THREE.AgXToneMapping][env.tonemap_mode] ?? THREE.NoToneMapping;
      renderer.toneMappingExposure = env.tonemap_exposure;
    }
  } else { amb.intensity = 0; renderer.toneMapping = THREE.NoToneMapping; }
  world._sync_toplevel();
  renderer.setRenderTarget(target);
  if (!cam) { renderer.clear(); return; }
  for (const l of world._lights) l._sync(cam, aspect);
  const c3 = cam._three_camera(aspect);
  renderer.render(world.scene, c3);
}
/** The root viewport's 3D world with its current camera, into the canvas. */
export function render_world(viewport, renderer) {
  render_settings.frame++;
  run_pre_render();
  const world = world_of_viewport(viewport);
  const cam = viewport._camera3d && viewport._camera3d.is_inside_tree() ? viewport._camera3d : null;
  const s = viewport.get_visible_rect().size;
  render_view(renderer, world, cam, s.x / Math.max(s.y, 1), null, !!viewport.transparent_bg);
}
