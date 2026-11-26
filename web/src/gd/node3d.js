// Node3D over a THREE.Object3D, plus VisualInstance3D, GeometryInstance3D and
// World3D. Godot 4.7 rules kept here:
//   - local transform = position, rotation (Euler, YXZ by default) and scale;
//     the three.js object stores exactly these (its quaternion follows);
//   - a Node3D inherits transform and visibility only from a DIRECT Node3D
//     parent. Under any other node (Node, Control, CanvasLayer, a viewport)
//     its object hangs at the root of its viewport's world scene, local = global;
//   - top_level: same, global = local, but visibility still follows the parent;
//   - look_at points -Z at the target (+Z with use_model_front);
//   - value properties return copies.
import * as THREE from 'three';
import { Node } from './node.js';
import { Resource, push_error } from './object.js';
import { Vector3, AABB } from './math.js';
import { Basis, Transform3D, Quaternion, EULER_ORDER_YXZ } from './transform.js';

export const NOTIFICATION_TRANSFORM_CHANGED = 2000;
export const NOTIFICATION_ENTER_WORLD = 41;
export const NOTIFICATION_EXIT_WORLD = 42;
export const NOTIFICATION_VISIBILITY_CHANGED = 43;
export const NOTIFICATION_LOCAL_TRANSFORM_CHANGED = 44;
const EULER_NAMES = ['XYZ', 'XZY', 'YXZ', 'YZX', 'ZXY', 'ZYX'];

// ------------------------------------------------------------------ helpers
/** Godot Color (sRGB floats) -> THREE.Color in linear working space. */
export function three_color(c, out = new THREE.Color()) {
  return out.setRGB(c.r, c.g, c.b, THREE.SRGBColorSpace);
}
export function xf_from_mat4(m) {
  const e = m.elements;
  return new Transform3D(new Basis(new Vector3(e[0], e[1], e[2]), new Vector3(e[4], e[5], e[6]), new Vector3(e[8], e[9], e[10])),
    new Vector3(e[12], e[13], e[14]));
}
export function mat4_from_xf(t, out = new THREE.Matrix4()) {
  const b = t.basis, o = t.origin;
  out.set(b.x.x, b.y.x, b.z.x, o.x, b.x.y, b.y.y, b.z.y, o.y, b.x.z, b.y.z, b.z.z, o.z, 0, 0, 0, 1);
  return out;
}

// ------------------------------------------------------------------ pre-render hooks
// Modules register work that must happen once per frame before any render
// (dirty materials, meshes, labels). engine.js only calls render_*.
const _pre = [];
let _pre_frame = -1;
export function on_pre_render(fn, order = 0) { _pre.push({ fn, order }); _pre.sort((a, b) => a.order - b.order); }
/** Runs the registered hooks (once per `frame` id; pass null to force). */
export function run_pre_render(frame = null) {
  if (frame !== null && frame === _pre_frame) return;
  _pre_frame = frame;
  for (const p of _pre) { try { p.fn(); } catch (e) { console.error(e); } }
}

// ------------------------------------------------------------------ World3D
export class World3D extends Resource {
  constructor() {
    super();
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = true;
    this.environment = null;           // set by WorldEnvironment
    this.fallback_environment = null;
    this.camera_attributes = null;
    this._lights = new Set();
    this._colliders = new Set();
    this._toplevel = new Set();
    this._space = null;
    this._ambient = new THREE.AmbientLight(0x000000, 0);
    this.scene.add(this._ambient);
  }
  get direct_space_state() {
    if (!this._space && World3D._space_factory) this._space = World3D._space_factory(this);
    return this._space;
  }
  get_space() { return this; }
  get_scenario() { return this; }
  /** Pre-render: top-level nodes follow their Node3D parent's visibility. */
  _sync_toplevel() {
    for (const n of this._toplevel) n._obj.visible = n.is_visible_in_tree();
  }
}
World3D._space_factory = null;     // set by picking.js

/** The World3D a viewport renders: SubViewport.find_world_3d(), else one per root viewport. */
export function world_of_viewport(vp) {
  if (!vp) return null;
  if (typeof vp.find_world_3d === 'function') return vp.find_world_3d();
  return (vp._world3d ??= new World3D());
}

// ------------------------------------------------------------------ Node3D
export class Node3D extends Node {
  static NOTIFICATION_TRANSFORM_CHANGED = NOTIFICATION_TRANSFORM_CHANGED;
  static NOTIFICATION_ENTER_WORLD = NOTIFICATION_ENTER_WORLD;
  static NOTIFICATION_EXIT_WORLD = NOTIFICATION_EXIT_WORLD;
  static NOTIFICATION_VISIBILITY_CHANGED = NOTIFICATION_VISIBILITY_CHANGED;
  static NOTIFICATION_LOCAL_TRANSFORM_CHANGED = NOTIFICATION_LOCAL_TRANSFORM_CHANGED;
  static ROTATION_EDIT_MODE_EULER = 0; static ROTATION_EDIT_MODE_QUATERNION = 1; static ROTATION_EDIT_MODE_BASIS = 2;

  constructor() {
    super();
    this.add_signals('visibility_changed');
    const o = this._make_object();
    o.rotation.order = 'YXZ';
    o.userData.node = this;
    this._obj = o;
    this._visible = true;
    this._top_level = false;
    this._rotation_order = EULER_ORDER_YXZ;
    this._world = null;
    this._notify_xf = false;
    this._notify_local = false;
    this.rotation_edit_mode = 0;
  }
  /** The THREE object carrying this node's transform (subclasses may return a Mesh etc.). */
  _make_object() { return new THREE.Object3D(); }

  // ---------------------------------------------------------------- local transform
  get position() { const p = this._obj.position; return new Vector3(p.x, p.y, p.z); }
  set position(v) { this._obj.position.set(v.x, v.y, v.z); this._local_changed(); }
  get rotation() { const r = this._obj.rotation; return new Vector3(r.x, r.y, r.z); }
  set rotation(v) { this._obj.rotation.set(v.x, v.y, v.z); this._local_changed(); }
  get rotation_degrees() { return this.rotation.mul(180 / Math.PI); }
  set rotation_degrees(v) { this.rotation = v.mul(Math.PI / 180); }
  get scale() { const s = this._obj.scale; return new Vector3(s.x, s.y, s.z); }
  set scale(v) { this._obj.scale.set(v.x, v.y, v.z); this._local_changed(); }
  get rotation_order() { return this._rotation_order; }
  set rotation_order(o) {
    if (o === this._rotation_order) return;
    const b = this.basis;
    this._rotation_order = o;
    this._obj.rotation.order = EULER_NAMES[o] || 'YXZ';
    this.basis = b;
  }
  get quaternion() { return this.basis.get_rotation_quaternion(); }
  set quaternion(q) {
    const e = new Basis(q).get_euler(this._rotation_order);
    this._obj.rotation.set(e.x, e.y, e.z);
    this._local_changed();
  }
  get basis() {
    return Basis.from_euler(this.rotation, this._rotation_order).scaled_local(this.scale);
  }
  set basis(b) {
    const s = b.get_scale();
    const e = b.get_euler_normalized(this._rotation_order);
    this._obj.scale.set(s.x, s.y, s.z);
    this._obj.rotation.set(e.x, e.y, e.z);
    this._local_changed();
  }
  get transform() { return new Transform3D(this.basis, this.position); }
  set transform(t) {
    const o = t.origin;
    this._obj.position.set(o.x, o.y, o.z);
    this.basis = t.basis;
  }
  get_position() { return this.position; } set_position(v) { this.position = v; }
  get_rotation() { return this.rotation; } set_rotation(v) { this.rotation = v; }
  get_rotation_degrees() { return this.rotation_degrees; } set_rotation_degrees(v) { this.rotation_degrees = v; }
  get_scale() { return this.scale; } set_scale(v) { this.scale = v; }
  get_basis() { return this.basis; } set_basis(b) { this.basis = b; }
  get_quaternion() { return this.quaternion; } set_quaternion(q) { this.quaternion = q; }
  get_transform() { return this.transform; } set_transform(t) { this.transform = t; }
  _local_changed() {
    if (this._notify_local) this._notification?.(NOTIFICATION_LOCAL_TRANSFORM_CHANGED);
    if (this._notify_xf) this._notification?.(NOTIFICATION_TRANSFORM_CHANGED);
  }

  // ---------------------------------------------------------------- global transform
  /** The parent whose transform this node inherits (null: world space). */
  _xf_parent() { return (!this._top_level && this._parent instanceof Node3D) ? this._parent : null; }
  get_parent_node_3d() { return this._parent instanceof Node3D ? this._parent : null; }
  get global_transform() {
    this._obj.updateWorldMatrix(true, false);
    return this._xf_parent() || this._obj.parent ? xf_from_mat4(this._world_matrix()) : this.transform;
  }
  _world_matrix() {
    // matrixWorld includes the chain through Node3D parents (or the identity world scene).
    return this._obj.matrixWorld;
  }
  set global_transform(t) {
    const p = this._xf_parent();
    this.transform = p ? p.global_transform.affine_inverse().mul(t) : t;
  }
  get global_position() {
    this._obj.updateWorldMatrix(true, false);
    const e = this._obj.matrixWorld.elements;
    return new Vector3(e[12], e[13], e[14]);
  }
  set global_position(v) {
    const t = this.global_transform;
    t.origin = v.copy();
    this.global_transform = t;
  }
  get global_basis() { return this.global_transform.basis; }
  set global_basis(b) { const t = this.global_transform; t.basis = b.copy(); this.global_transform = t; }
  get global_rotation() { return this.global_transform.basis.get_euler_normalized(this._rotation_order); }
  set global_rotation(e) {
    const t = this.global_transform;
    const s = t.basis.get_scale();
    t.basis = Basis.from_euler(e, this._rotation_order).scaled(s);
    this.global_transform = t;
  }
  get global_rotation_degrees() { return this.global_rotation.mul(180 / Math.PI); }
  set global_rotation_degrees(v) { this.global_rotation = v.mul(Math.PI / 180); }
  get_global_transform() { return this.global_transform; } set_global_transform(t) { this.global_transform = t; }
  get_global_position() { return this.global_position; } set_global_position(v) { this.global_position = v; }
  get_global_rotation() { return this.global_rotation; } set_global_rotation(v) { this.global_rotation = v; }
  get_global_basis() { return this.global_basis; } set_global_basis(b) { this.global_basis = b; }
  get_global_transform_interpolated() { return this.global_transform; }
  force_update_transform() { this._obj.updateWorldMatrix(true, false); }

  // ---------------------------------------------------------------- transform helpers
  rotate(axis, angle) { const t = this.transform; t.basis = t.basis.rotated(axis, angle); this.transform = t; }
  rotate_x(a) { this.rotate(new Vector3(1, 0, 0), a); }
  rotate_y(a) { this.rotate(new Vector3(0, 1, 0), a); }
  rotate_z(a) { this.rotate(new Vector3(0, 0, 1), a); }
  rotate_object_local(axis, angle) { const t = this.transform; t.basis = t.basis.rotated_local(axis, angle); this.transform = t; }
  scale_object_local(s) { const t = this.transform; t.basis = t.basis.scaled_local(s); this.transform = t; }
  translate(off) { const t = this.transform; this.transform = t.translated_local(off); }
  translate_object_local(off) { this.translate(off); }
  global_rotate(axis, angle) { const t = this.global_transform; t.basis = t.basis.rotated(axis, angle); this.global_transform = t; }
  global_scale(s) { const t = this.global_transform; t.basis = t.basis.scaled(s); t.origin = t.origin.mul(s); this.global_transform = t; }
  global_translate(off) { const t = this.global_transform; t.origin = t.origin.add(off); this.global_transform = t; }
  orthonormalize() { this.transform = this.transform.orthonormalized(); }
  set_identity() { this.transform = new Transform3D(); }
  look_at(target, up = Vector3.UP, use_model_front = false) {
    if (!this.is_inside_tree()) { push_error('Node not inside tree. Use look_at_from_position() instead.'); return; }
    this.look_at_from_position(this.global_position, target, up, use_model_front);
  }
  look_at_from_position(pos, target, up = Vector3.UP, use_model_front = false) {
    if (pos.is_equal_approx(target)) { push_error('Node origin and target are in the same position, look_at() failed.'); return; }
    if (up.cross(target.sub(pos)).is_zero_approx()) { push_error('Up vector and direction between node origin and target are aligned, look_at() failed.'); return; }
    const b = Basis.looking_at(target.sub(pos), up, use_model_front);
    const s = this.scale;
    this.global_transform = new Transform3D(b, pos);
    this.scale = s;
  }
  to_local(p) { return this.global_transform.affine_inverse().xform(p); }
  to_global(p) { return this.global_transform.xform(p); }
  set_notify_transform(b) { this._notify_xf = !!b; }
  is_transform_notification_enabled() { return this._notify_xf; }
  set_notify_local_transform(b) { this._notify_local = !!b; }
  is_local_transform_notification_enabled() { return this._notify_local; }
  set_ignore_transform_notification() {}
  set_disable_scale() {}
  is_scale_disabled() { return false; }

  // ---------------------------------------------------------------- top level
  get top_level() { return this._top_level; }
  set top_level(v) {
    v = !!v;
    if (v === this._top_level) return;
    if (this.is_inside_tree()) {
      const g = this.global_transform;
      this._top_level = v;
      const p = this._xf_parent();
      this.transform = p ? p.global_transform.affine_inverse().mul(g) : g;
    } else this._top_level = v;
    this._reattach();
  }
  set_as_top_level(v) { this.top_level = v; }
  is_set_as_top_level() { return this._top_level; }

  // ---------------------------------------------------------------- visibility
  get visible() { return this._visible; }
  set visible(v) {
    v = !!v;
    if (v === this._visible) return;
    this._visible = v;
    this._obj.visible = v;
    this._visibility_changed();
  }
  _visibility_changed() {
    this._notification?.(NOTIFICATION_VISIBILITY_CHANGED);
    this._on_visibility_changed();
    this.visibility_changed.emit();
    for (const c of this._children) if (c instanceof Node3D && c._visible) c._visibility_changed();
  }
  _on_visibility_changed() {}
  show() { this.visible = true; }
  hide() { this.visible = false; }
  is_visible() { return this._visible; }
  set_visible(v) { this.visible = v; }
  is_visible_in_tree() {
    for (let n = this; n; n = n._parent instanceof Node3D ? n._parent : null) if (!n._visible) return false;
    return true;
  }

  // ---------------------------------------------------------------- tree / world
  get_world_3d() {
    if (this._world) return this._world;
    if (!this.is_inside_tree()) return null;
    return world_of_viewport(this.get_viewport());
  }
  /** Node.reparent(parent, keep_global = true): Godot keeps the global transform. */
  reparent(new_parent, keep_global = true) {
    const g = keep_global && this.is_inside_tree() ? this.global_transform : null;
    super.reparent(new_parent, keep_global);
    if (g && this.is_inside_tree()) this.global_transform = g;
  }
  _child_added(node) { if (node instanceof Node3D) node._reattach(); }
  _child_removed(node) { if (node instanceof Node3D && node._obj.parent === this._obj) node._obj.removeFromParent(); }
  /** Puts the THREE object under the right parent: the Node3D parent's object or the world scene. */
  _reattach() {
    const p = this._parent;
    let host = null;
    if (p instanceof Node3D && !this._top_level) host = p._obj;
    else if (this._tree) { const w = this._world || this.get_world_3d(); host = w ? w.scene : null; }
    if (host) { if (this._obj.parent !== host) host.add(this._obj); } else this._obj.removeFromParent();
    if (this._world) {
      if (this._top_level && p instanceof Node3D) this._world._toplevel.add(this);
      else { this._world._toplevel.delete(this); this._obj.visible = this._visible; }
    }
  }
  _on_enter_tree() {
    this._world = world_of_viewport(this.get_viewport());
    this._reattach();
    this._notification?.(NOTIFICATION_ENTER_WORLD);
    this._enter_world();
  }
  _on_exit_tree() {
    this._exit_world();
    this._notification?.(NOTIFICATION_EXIT_WORLD);
    if (this._world) this._world._toplevel.delete(this);
    this._world = null;
    if (!(this._parent instanceof Node3D) || this._top_level) this._obj.removeFromParent();
    this._obj.visible = this._visible;
  }
  /** Subclass hooks (lights, cameras, colliders register with their World3D). */
  _enter_world() {}
  _exit_world() {}
  /** A SubViewport switched worlds: move this node's registrations. */
  _rebind_world(w) {
    this._exit_world();
    if (this._world) this._world._toplevel.delete(this);
    this._world = w;
    this._reattach();
    this._enter_world();
  }
  free() {
    if (this._freed) return;
    super.free();
    this._obj.removeFromParent();
    this._on_free();
  }
  _on_free() {}
}

/** Marker3D: a plain Node3D with an editor gizmo size. */
export class Marker3D extends Node3D {
  constructor() { super(); this.gizmo_extents = 0.25; }
}

// ------------------------------------------------------------------ VisualInstance3D
export class VisualInstance3D extends Node3D {
  constructor() {
    super();
    this._layers = 1;
    this.sorting_offset = 0;
    this.sorting_use_aabb_center = true;
  }
  get layers() { return this._layers; }
  set layers(v) { this._layers = v >>> 0; this._mark_dirty(); }
  set_layer_mask_value(layer, v) {
    const bit = 1 << (layer - 1);
    this.layers = v ? (this._layers | bit) : (this._layers & ~bit);
  }
  get_layer_mask_value(layer) { return (this._layers & (1 << (layer - 1))) !== 0; }
  get_aabb() { return new AABB(); }
  get_base() { return null; }
  get_instance() { return this; }
  set_base() {}
  /** Subclasses rebuild their THREE objects lazily (before the next render). */
  _mark_dirty() {}
}

// ------------------------------------------------------------------ GeometryInstance3D
export const SHADOW_CASTING_SETTING_OFF = 0, SHADOW_CASTING_SETTING_ON = 1,
  SHADOW_CASTING_SETTING_DOUBLE_SIDED = 2, SHADOW_CASTING_SETTING_SHADOWS_ONLY = 3;
export const GI_MODE_DISABLED = 0, GI_MODE_STATIC = 1, GI_MODE_DYNAMIC = 2;
export class GeometryInstance3D extends VisualInstance3D {
  static SHADOW_CASTING_SETTING_OFF = 0; static SHADOW_CASTING_SETTING_ON = 1;
  static SHADOW_CASTING_SETTING_DOUBLE_SIDED = 2; static SHADOW_CASTING_SETTING_SHADOWS_ONLY = 3;
  static GI_MODE_DISABLED = 0; static GI_MODE_STATIC = 1; static GI_MODE_DYNAMIC = 2;
  static LIGHTMAP_SCALE_1X = 0; static LIGHTMAP_SCALE_2X = 1; static LIGHTMAP_SCALE_4X = 2; static LIGHTMAP_SCALE_8X = 3;
  static VISIBILITY_RANGE_FADE_DISABLED = 0; static VISIBILITY_RANGE_FADE_SELF = 1; static VISIBILITY_RANGE_FADE_DEPENDENCIES = 2;
  constructor() {
    super();
    this._cast_shadow = SHADOW_CASTING_SETTING_ON;
    this._material_override = null;
    this._material_overlay = null;
    this._transparency = 0;
    this._extra_cull_margin = 0;
    this._custom_aabb = new AABB();
    this.gi_mode = GI_MODE_STATIC;
    this.gi_lightmap_scale = 0;
    this.lod_bias = 1;
    this.ignore_occlusion_culling = false;
    this.visibility_range_begin = 0;
    this.visibility_range_begin_margin = 0;
    this.visibility_range_end = 0;
    this.visibility_range_end_margin = 0;
    this.visibility_range_fade_mode = 0;
    this._inst_params = null;
  }
  get cast_shadow() { return this._cast_shadow; }
  set cast_shadow(v) { this._cast_shadow = v; this._mark_dirty(); }
  get material_override() { return this._material_override; }
  set material_override(m) {
    if (m === this._material_override) return;
    this._material_override?._remove_user?.(this);
    this._material_override = m;
    m?._add_user?.(this);
    this._mark_dirty();
  }
  get material_overlay() { return this._material_overlay; }
  set material_overlay(m) { this._material_overlay = m; this._mark_dirty(); }
  get transparency() { return this._transparency; }
  set transparency(v) { this._transparency = Math.max(0, Math.min(1, v)); this._mark_dirty(); }
  get extra_cull_margin() { return this._extra_cull_margin; }
  set extra_cull_margin(v) { this._extra_cull_margin = v; this._mark_dirty(); }
  get custom_aabb() { return this._custom_aabb.copy(); }
  set custom_aabb(a) { this._custom_aabb = a.copy(); this._mark_dirty(); }
  /** True when three.js must not cull this instance (custom AABB or extra margin set). */
  _no_cull() {
    const s = this._custom_aabb.size;
    return this._extra_cull_margin > 0 || s.x !== 0 || s.y !== 0 || s.z !== 0;
  }
  set_instance_shader_parameter(name, v) { (this._inst_params ??= new Map()).set(name, v); }
  get_instance_shader_parameter(name) { return this._inst_params ? this._inst_params.get(name) ?? null : null; }
  /** Material changed in a way that needs the instance to re-bind (called by Material). */
  _material_changed() { this._mark_dirty(); }
  _on_free() {
    this._material_override?._remove_user?.(this);
  }
}
