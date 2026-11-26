// Shapes-only picking: CollisionObject3D / Area3D + CollisionShape3D + Shape3D
// and World3D.direct_space_state.intersect_ray, following GodotPhysics3D's
// intersect_ray (ray in each shape's local space, nearest hit, "starting
// inside" rules, Godot's result dictionary). No physics simulation.
import { GObject, RefCounted, Resource } from './object.js';
import { Vector3, AABB } from './math.js';
import { Node3D, World3D } from './node3d.js';

// ------------------------------------------------------------------ RID
let _rid_next = 1;
export class RID {
  constructor(id = 0) { this._id = id; }
  static make() { return new RID(_rid_next++); }
  is_valid() { return this._id !== 0; }
  get_id() { return this._id; }
  eq(o) { return o instanceof RID && o._id === this._id; }
  ne(o) { return !this.eq(o); }
  copy() { return this; }
  toString() { return `RID(${this._id})`; }
}

// ------------------------------------------------------------------ shapes
export class Shape3D extends Resource {
  constructor() { super(); this.custom_solver_bias = 0; this.margin = 0.04; this.add_signals('changed'); }
  get_debug_mesh() { return null; }
  _aabb() { return new AABB(); }
  /** Point inside (local space). */
  _contains(_p) { return false; }
  /** Segment from -> to (local space): {t, point, normal} or null. Starting inside never hits. */
  _segment(_a, _b) { return null; }
}
function slab_aabb(mn, mx, from, to) {
  let tmin = 0, tmax = 1, axis = -1, sign = 0;
  const f = [from.x, from.y, from.z], e = [to.x, to.y, to.z], lo = [mn.x, mn.y, mn.z], hi = [mx.x, mx.y, mx.z];
  for (let i = 0; i < 3; i++) {
    const s = f[i], t = e[i];
    let cmin, cmax, cs;
    if (s < t) {
      if (s > hi[i] || t < lo[i]) return null;
      const len = t - s;
      cmin = s < lo[i] ? (lo[i] - s) / len : 0;
      cmax = t > hi[i] ? (hi[i] - s) / len : 1;
      cs = -1;
    } else {
      if (t > hi[i] || s < lo[i]) return null;
      const len = t - s;
      cmin = s > hi[i] ? (hi[i] - s) / len : 0;
      cmax = t < lo[i] ? (lo[i] - s) / len : 1;
      cs = 1;
    }
    if (cmin > tmin) { tmin = cmin; axis = i; sign = cs; }
    if (cmax < tmax) tmax = cmax;
    if (tmax < tmin) return null;
  }
  const n = new Vector3();
  if (axis === 0) n.x = sign; else if (axis === 1) n.y = sign; else if (axis === 2) n.z = sign;
  return { t: tmin, point: from.lerp(to, tmin), normal: n };
}
export class BoxShape3D extends Shape3D {
  constructor() { super(); this._size = new Vector3(1, 1, 1); }
  get size() { return this._size.copy(); }
  set size(v) { this._size = v.copy(); this.changed.emit(); }
  _aabb() { return new AABB(this._size.mul(-0.5), this._size); }
  _contains(p) { const h = this._size.mul(0.5); return Math.abs(p.x) <= h.x && Math.abs(p.y) <= h.y && Math.abs(p.z) <= h.z; }
  _segment(a, b) { const h = this._size.mul(0.5); return slab_aabb(h.neg(), h, a, b); }
}
function ray_sphere(a, b, c, r) {
  const d = b.sub(a), m = a.sub(c);
  const A = d.dot(d), B = 2 * m.dot(d), C = m.dot(m) - r * r;
  const disc = B * B - 4 * A * C;
  if (disc < 0 || A === 0) return null;
  const t = (-B - Math.sqrt(disc)) / (2 * A);
  if (t < 0 || t > 1) return null;
  const p = a.add(d.mul(t));
  return { t, point: p, normal: p.sub(c).normalized() };
}
export class SphereShape3D extends Shape3D {
  constructor() { super(); this.radius = 0.5; }
  _aabb() { return new AABB(new Vector3(-this.radius, -this.radius, -this.radius), Vector3.ONE.mul(this.radius * 2)); }
  _contains(p) { return p.length() <= this.radius; }
  _segment(a, b) { return ray_sphere(a, b, new Vector3(), this.radius); }
}
export class CapsuleShape3D extends Shape3D {
  constructor() { super(); this.radius = 0.5; this.height = 2; }
  get mid_height() { return Math.max(0, this.height - this.radius * 2); }
  set mid_height(v) { this.height = v + this.radius * 2; }
  _aabb() { return new AABB(new Vector3(-this.radius, -this.height / 2, -this.radius), new Vector3(this.radius * 2, this.height, this.radius * 2)); }
  _contains(p) {
    const h = this.mid_height / 2;
    const y = Math.max(-h, Math.min(h, p.y));
    return p.distance_to(new Vector3(0, y, 0)) <= this.radius;
  }
  _segment(a, b) {
    const h = this.mid_height / 2, r = this.radius;
    let best = null;
    const keep = (hit) => { if (hit && (!best || hit.t < best.t)) best = hit; };
    keep(ray_sphere(a, b, new Vector3(0, h, 0), r));
    keep(ray_sphere(a, b, new Vector3(0, -h, 0), r));
    const cyl = ray_cylinder(a, b, r, h);
    if (cyl) keep(cyl);
    return best;
  }
}
function ray_cylinder(a, b, r, h) {
  const d = b.sub(a);
  const A = d.x * d.x + d.z * d.z, B = 2 * (a.x * d.x + a.z * d.z), C = a.x * a.x + a.z * a.z - r * r;
  if (A === 0) return null;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return null;
  const t = (-B - Math.sqrt(disc)) / (2 * A);
  if (t < 0 || t > 1) return null;
  const p = a.add(d.mul(t));
  if (Math.abs(p.y) > h) return null;
  return { t, point: p, normal: new Vector3(p.x, 0, p.z).normalized() };
}
export class CylinderShape3D extends Shape3D {
  constructor() { super(); this.radius = 0.5; this.height = 2; }
  _aabb() { return new AABB(new Vector3(-this.radius, -this.height / 2, -this.radius), new Vector3(this.radius * 2, this.height, this.radius * 2)); }
  _contains(p) { return Math.abs(p.y) <= this.height / 2 && p.x * p.x + p.z * p.z <= this.radius * this.radius; }
  _segment(a, b) {
    const h = this.height / 2;
    let best = ray_cylinder(a, b, this.radius, h);
    for (const y of [h, -h]) {
      const d = b.y - a.y;
      if (d === 0) continue;
      const t = (y - a.y) / d;
      if (t < 0 || t > 1) continue;
      const p = a.lerp(b, t);
      if (p.x * p.x + p.z * p.z > this.radius * this.radius) continue;
      if (!best || t < best.t) best = { t, point: p, normal: new Vector3(0, Math.sign(y), 0) };
    }
    return best;
  }
}

// ------------------------------------------------------------------ CollisionObject3D
export class CollisionObject3D extends Node3D {
  static DISABLE_MODE_REMOVE = 0; static DISABLE_MODE_MAKE_STATIC = 1; static DISABLE_MODE_KEEP_ACTIVE = 2;
  constructor() {
    super();
    this.add_signals('input_event', 'mouse_entered', 'mouse_exited');
    this.collision_layer = 1;
    this.collision_mask = 1;
    this.collision_priority = 1;
    this.input_ray_pickable = true;
    this.input_capture_on_drag = false;
    this.disable_mode = 0;
    this._rid = RID.make();
    this._is_area = false;
  }
  get_rid() { return this._rid; }
  set_collision_layer_value(l, v) { const b = 1 << (l - 1); this.collision_layer = v ? (this.collision_layer | b) >>> 0 : (this.collision_layer & ~b) >>> 0; }
  get_collision_layer_value(l) { return (this.collision_layer & (1 << (l - 1))) !== 0; }
  set_collision_mask_value(l, v) { const b = 1 << (l - 1); this.collision_mask = v ? (this.collision_mask | b) >>> 0 : (this.collision_mask & ~b) >>> 0; }
  get_collision_mask_value(l) { return (this.collision_mask & (1 << (l - 1))) !== 0; }
  set_ray_pickable(v) { this.input_ray_pickable = v; }
  is_ray_pickable() { return this.input_ray_pickable; }
  get_shape_owners() { return this._shapes().map((_, i) => i); }
  shape_owner_get_owner(i) { return this._shapes()[i] ?? null; }
  shape_find_owner(i) { return i; }
  /** CollisionShape3D children in tree order (Godot's shape indices). */
  _shapes() { return this._children.filter(c => c instanceof CollisionShape3D); }
  _enter_world() { this._world?._colliders.add(this); }
  _exit_world() { this._world?._colliders.delete(this); }
}
export class Area3D extends CollisionObject3D {
  static SPACE_OVERRIDE_DISABLED = 0; static SPACE_OVERRIDE_COMBINE = 1; static SPACE_OVERRIDE_COMBINE_REPLACE = 2;
  static SPACE_OVERRIDE_REPLACE = 3; static SPACE_OVERRIDE_REPLACE_COMBINE = 4;
  constructor() {
    super();
    this.add_signals('body_entered', 'body_exited', 'area_entered', 'area_exited', 'body_shape_entered', 'body_shape_exited',
      'area_shape_entered', 'area_shape_exited');
    this._is_area = true;
    this.monitoring = true;
    this.monitorable = true;
    this.priority = 0;
    this.gravity_space_override = 0;
    this.gravity = 9.8;
    this.gravity_direction = new Vector3(0, -1, 0);
    this.linear_damp = 0.1;
    this.angular_damp = 0.1;
    this.audio_bus_override = false;
    this.audio_bus_name = 'Master';
  }
  get_overlapping_areas() { return []; }
  get_overlapping_bodies() { return []; }
  has_overlapping_areas() { return false; }
  has_overlapping_bodies() { return false; }
  overlaps_area() { return false; }
  overlaps_body() { return false; }
}
export class CollisionShape3D extends Node3D {
  constructor() { super(); this.shape = null; this.disabled = false; this.debug_color = null; this.debug_fill = true; }
  make_convex_from_siblings() {}
  resource_changed() {}
}

// ------------------------------------------------------------------ queries
export class PhysicsRayQueryParameters3D extends RefCounted {
  constructor() {
    super();
    this.from = new Vector3();
    this.to = new Vector3();
    this.collision_mask = 0xFFFFFFFF;
    this.exclude = [];
    this.collide_with_bodies = true;
    this.collide_with_areas = false;
    this.hit_from_inside = false;
    this.hit_back_faces = true;
  }
  static create(from, to, mask = 0xFFFFFFFF, exclude = []) {
    const q = new PhysicsRayQueryParameters3D();
    q.from = from.copy(); q.to = to.copy(); q.collision_mask = mask; q.exclude = exclude.slice();
    return q;
  }
}
export class PhysicsPointQueryParameters3D extends RefCounted {
  constructor() {
    super();
    this.position = new Vector3(); this.collision_mask = 0xFFFFFFFF; this.exclude = [];
    this.collide_with_bodies = true; this.collide_with_areas = false;
  }
}
const _excluded = (ex, co) => ex && ex.some(r => r === co._rid || (r && r.eq && r.eq(co._rid)));
const _can_collide = (co, mask, bodies, areas) =>
  (co.collision_layer & mask) !== 0 && (co._is_area ? areas : bodies);
export class PhysicsDirectSpaceState3D extends GObject {
  constructor(world) { super(); this._world = world; }
  _candidates(q) {
    const out = [];
    for (const co of this._world._colliders) {
      if (!co.is_inside_tree() || _excluded(q.exclude, co)) continue;
      if (!_can_collide(co, q.collision_mask >>> 0, q.collide_with_bodies, q.collide_with_areas)) continue;
      const shapes = co._shapes();
      for (let i = 0; i < shapes.length; i++) {
        const cs = shapes[i];
        if (cs.disabled || !cs.shape) continue;
        out.push({ co, cs, idx: i, xf: co.global_transform.mul(cs.transform) });
      }
    }
    return out;
  }
  intersect_ray(q) {
    const begin = q.from, end = q.to;
    const dir = end.sub(begin).normalized();
    let best = null, min_d = Infinity;
    for (const c of this._candidates(q)) {
      const inv = c.xf.affine_inverse();
      const lf = inv.xform(begin), lt = inv.xform(end);
      if (c.cs.shape._contains(lf)) {
        if (q.hit_from_inside) { best = { point: begin.copy(), normal: new Vector3(), c }; break; }
        continue;
      }
      const hit = c.cs.shape._segment(lf, lt);
      if (!hit) continue;
      const wp = c.xf.xform(hit.point);
      const ld = dir.dot(wp.sub(begin));
      if (ld < min_d) {
        min_d = ld;
        best = { point: wp, normal: inv.basis.xform_inv(hit.normal).normalized(), c };
      }
    }
    if (!best) return {};
    return { position: best.point, normal: best.normal, collider: best.c.co, collider_id: best.c.co.get_instance_id(),
      shape: best.c.idx, rid: best.c.co._rid, face_index: -1 };
  }
  intersect_point(q, max_results = 32) {
    const out = [];
    for (const c of this._candidates(q)) {
      if (out.length >= max_results) break;
      if (c.cs.shape._contains(c.xf.affine_inverse().xform(q.position))) {
        out.push({ collider: c.co, collider_id: c.co.get_instance_id(), rid: c.co._rid, shape: c.idx });
      }
    }
    return out;
  }
  intersect_shape() { return []; }
  cast_motion() { return [1, 1]; }
  collide_shape() { return []; }
  get_rest_info() { return {}; }
}
World3D._space_factory = (w) => new PhysicsDirectSpaceState3D(w);
