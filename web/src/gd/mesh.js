// Meshes: Mesh, ArrayMesh, Godot's primitive meshes (exact vertex / UV / index
// layout of Godot 4.7's primitive_meshes.cpp), SurfaceTool and MeshInstance3D.
// Godot's front faces are clockwise; three.js's are counter-clockwise, so every
// Godot-ordered index list is flipped when it becomes a THREE.BufferGeometry
// (Godot arrays stay in Godot order for get_mesh_arrays / surface_get_arrays).
import * as THREE from 'three';
import { Resource, RefCounted, push_error } from './object.js';
import { Vector2, Vector3, AABB } from './math.js';
import { Color } from './color.js';
import { Plane } from './transform.js';
import { GeometryInstance3D, on_pre_render } from './node3d.js';
import { StandardMaterial3D } from './material.js';

export const ARRAY_VERTEX = 0, ARRAY_NORMAL = 1, ARRAY_TANGENT = 2, ARRAY_COLOR = 3, ARRAY_TEX_UV = 4,
  ARRAY_TEX_UV2 = 5, ARRAY_CUSTOM0 = 6, ARRAY_CUSTOM1 = 7, ARRAY_CUSTOM2 = 8, ARRAY_CUSTOM3 = 9,
  ARRAY_BONES = 10, ARRAY_WEIGHTS = 11, ARRAY_INDEX = 12, ARRAY_MAX = 13;
export const PRIMITIVE_POINTS = 0, PRIMITIVE_LINES = 1, PRIMITIVE_LINE_STRIP = 2, PRIMITIVE_TRIANGLES = 3,
  PRIMITIVE_TRIANGLE_STRIP = 4;
const FMT = { VERTEX: 1, NORMAL: 2, TANGENT: 4, COLOR: 8, TEX_UV: 16, TEX_UV2: 32 };

// ------------------------------------------------------------------ arrays -> geometry
function flip_tris(idx) {
  const out = new Array(idx.length);
  for (let i = 0; i + 2 < idx.length; i += 3) { out[i] = idx[i]; out[i + 1] = idx[i + 2]; out[i + 2] = idx[i + 1]; }
  return out;
}
/** Godot surface arrays -> THREE.BufferGeometry (winding flipped for triangles). */
export function geometry_from_arrays(arrays, primitive = PRIMITIVE_TRIANGLES) {
  const g = new THREE.BufferGeometry();
  const V = arrays[ARRAY_VERTEX] || [];
  const n = V.length;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const v = V[i]; pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z; }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const N = arrays[ARRAY_NORMAL];
  if (N && N.length === n) {
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = N[i].x; a[i * 3 + 1] = N[i].y; a[i * 3 + 2] = N[i].z; }
    g.setAttribute('normal', new THREE.BufferAttribute(a, 3));
  }
  const C = arrays[ARRAY_COLOR];
  if (C && C.length === n) {
    const a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { a[i * 4] = C[i].r; a[i * 4 + 1] = C[i].g; a[i * 4 + 2] = C[i].b; a[i * 4 + 3] = C[i].a; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 4));
  }
  for (const [k, name] of [[ARRAY_TEX_UV, 'uv'], [ARRAY_TEX_UV2, 'uv1']]) {
    const U = arrays[k];
    if (U && U.length === n) {
      const a = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { a[i * 2] = U[i].x; a[i * 2 + 1] = U[i].y; }
      g.setAttribute(name, new THREE.BufferAttribute(a, 2));
    }
  }
  let idx = arrays[ARRAY_INDEX] ? Array.from(arrays[ARRAY_INDEX]) : null;
  if (primitive === PRIMITIVE_TRIANGLE_STRIP) {
    const src = idx || [...Array(n).keys()];
    const list = [];
    for (let i = 0; i + 2 < src.length; i++) {
      if (i % 2 === 0) list.push(src[i], src[i + 1], src[i + 2]); else list.push(src[i + 1], src[i], src[i + 2]);
    }
    idx = list;
    primitive = PRIMITIVE_TRIANGLES;
  }
  if (primitive === PRIMITIVE_TRIANGLES) {
    if (!idx) idx = [...Array(n - n % 3).keys()];
    idx = flip_tris(idx);
  }
  if (idx) g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  if (!g.getAttribute('normal') && primitive === PRIMITIVE_TRIANGLES && n) g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
function aabb_of(V) {
  if (!V || !V.length) return new AABB();
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const v of V) {
    if (v.x < x0) x0 = v.x; if (v.y < y0) y0 = v.y; if (v.z < z0) z0 = v.z;
    if (v.x > x1) x1 = v.x; if (v.y > y1) y1 = v.y; if (v.z > z1) z1 = v.z;
  }
  return new AABB(new Vector3(x0, y0, z0), new Vector3(x1 - x0, y1 - y0, z1 - z0));
}
/** A geometry's AABB (attributes read with getX, so quantised data works), optional matrix. */
function aabb_of_geometry(g, matrix = null) {
  const p = g.getAttribute('position');
  if (!p || !p.count) return new AABB();
  const v = new THREE.Vector3(), mn = new THREE.Vector3(Infinity, Infinity, Infinity), mx = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    if (matrix) v.applyMatrix4(matrix);
    mn.min(v); mx.max(v);
  }
  return new AABB(new Vector3(mn.x, mn.y, mn.z), new Vector3(mx.x - mn.x, mx.y - mn.y, mx.z - mn.z));
}
/** Godot reads a missing COLOR as white; WebGL would read black. */
function ensure_color(g) {
  if (g.getAttribute('color')) return;
  const n = g.getAttribute('position')?.count || 0;
  const a = new Float32Array(n * 4).fill(1);
  g.setAttribute('color', new THREE.BufferAttribute(a, 4));
}

// ------------------------------------------------------------------ Mesh
export class Mesh extends Resource {
  static ARRAY_VERTEX = 0; static ARRAY_NORMAL = 1; static ARRAY_TANGENT = 2; static ARRAY_COLOR = 3; static ARRAY_TEX_UV = 4;
  static ARRAY_TEX_UV2 = 5; static ARRAY_CUSTOM0 = 6; static ARRAY_CUSTOM1 = 7; static ARRAY_CUSTOM2 = 8; static ARRAY_CUSTOM3 = 9;
  static ARRAY_BONES = 10; static ARRAY_WEIGHTS = 11; static ARRAY_INDEX = 12; static ARRAY_MAX = 13;
  static PRIMITIVE_POINTS = 0; static PRIMITIVE_LINES = 1; static PRIMITIVE_LINE_STRIP = 2; static PRIMITIVE_TRIANGLES = 3;
  static PRIMITIVE_TRIANGLE_STRIP = 4;
  static ARRAY_FORMAT_VERTEX = 1; static ARRAY_FORMAT_NORMAL = 2; static ARRAY_FORMAT_TANGENT = 4; static ARRAY_FORMAT_COLOR = 8;
  static ARRAY_FORMAT_TEX_UV = 16; static ARRAY_FORMAT_TEX_UV2 = 32; static ARRAY_FORMAT_INDEX = 4096;
  static ARRAY_FLAG_USE_2D_VERTICES = 33554432; static ARRAY_FLAG_COMPRESS_ATTRIBUTES = 536870912;
  static BLEND_SHAPE_MODE_NORMALIZED = 0; static BLEND_SHAPE_MODE_RELATIVE = 1;
  constructor() {
    super();
    this.add_signals('changed');
    this._surfaces = [];
    this._users = new Set();
    this._custom_aabb = new AABB();
    this.lightmap_size_hint = new Vector2(0, 0);
  }
  _ensure() {}
  get custom_aabb() { return this._custom_aabb.copy(); }
  set custom_aabb(a) { this._custom_aabb = a.copy(); }
  get_surface_count() { this._ensure(); return this._surfaces.length; }
  surface_get_material(i) { this._ensure(); return this._surfaces[i] ? this._surfaces[i].material : null; }
  surface_set_material(i, m) {
    this._ensure();
    const s = this._surfaces[i];
    if (!s) { push_error(`surface_set_material: no surface ${i}`); return; }
    if (s.material === m) return;
    s.material?._remove_user?.(this);
    s.material = m;
    m?._add_user?.(this);
    this._changed();
  }
  surface_get_primitive_type(i) { this._ensure(); return this._surfaces[i] ? this._surfaces[i].primitive : PRIMITIVE_TRIANGLES; }
  surface_get_arrays(i) {
    this._ensure();
    const s = this._surfaces[i];
    if (!s) return [];
    if (!s.arrays && s.geometry) s.arrays = arrays_from_geometry(s.geometry, s.matrix);
    return s.arrays ? s.arrays.slice() : [];
  }
  surface_get_format(i) {
    const a = this.surface_get_arrays(i);
    let f = 0;
    [1, 2, 4, 8, 16, 32].forEach((bit, k) => { if (a[k]) f |= bit; });
    if (a[ARRAY_INDEX]) f |= 4096;
    return f;
  }
  get_aabb() {
    this._ensure();
    const c = this._custom_aabb;
    if (c.size.x !== 0 || c.size.y !== 0 || c.size.z !== 0) return c.copy();
    let out = null;
    for (const s of this._surfaces) out = out ? out.merge(s.aabb) : s.aabb.copy();
    return out || new AABB();
  }
  get_faces() {
    const out = [];
    for (let i = 0; i < this.get_surface_count(); i++) {
      const a = this.surface_get_arrays(i);
      const V = a[ARRAY_VERTEX] || [], I = a[ARRAY_INDEX];
      if (I) for (const k of I) out.push(V[k].copy()); else for (const v of V) out.push(v.copy());
    }
    return out;
  }
  _surface_geometry(i) {
    this._ensure();
    const s = this._surfaces[i];
    if (!s) return null;
    if (!s.geometry) s.geometry = geometry_from_arrays(s.arrays, s.primitive);
    return s.geometry;
  }
  _surface_matrix(i) { const s = this._surfaces[i]; return s ? s.matrix || null : null; }
  _add_user(u) { this._users.add(u); }
  _remove_user(u) { this._users.delete(u); }
  _changed() {
    for (const u of this._users) u._mark_dirty();
    this.changed.emit();
  }
  emit_changed() { this.changed.emit(); }
  _material_changed() { for (const u of this._users) u._mark_dirty(); }
}
/** THREE geometry -> Godot arrays (index back in Godot order). */
function arrays_from_geometry(g, matrix = null) {
  const a = new Array(ARRAY_MAX).fill(null);
  const v = new THREE.Vector3();
  const p = g.getAttribute('position');
  const nm = matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;
  if (p) a[ARRAY_VERTEX] = Array.from({ length: p.count }, (_, i) => { v.fromBufferAttribute(p, i); if (matrix) v.applyMatrix4(matrix); return new Vector3(v.x, v.y, v.z); });
  const n = g.getAttribute('normal');
  if (n) a[ARRAY_NORMAL] = Array.from({ length: n.count }, (_, i) => { v.fromBufferAttribute(n, i); if (nm) v.applyMatrix3(nm); v.normalize(); return new Vector3(v.x, v.y, v.z); });
  const c = g.getAttribute('color');
  if (c) a[ARRAY_COLOR] = Array.from({ length: c.count }, (_, i) => new Color(c.getX(i), c.getY(i), c.getZ(i), c.itemSize > 3 ? c.getW(i) : 1));
  const uv = g.getAttribute('uv');
  if (uv) a[ARRAY_TEX_UV] = Array.from({ length: uv.count }, (_, i) => new Vector2(uv.getX(i), uv.getY(i)));
  const uv1 = g.getAttribute('uv1');
  if (uv1) a[ARRAY_TEX_UV2] = Array.from({ length: uv1.count }, (_, i) => new Vector2(uv1.getX(i), uv1.getY(i)));
  const idx = g.getIndex();
  if (idx) a[ARRAY_INDEX] = flip_tris(Array.from({ length: idx.count }, (_, i) => idx.getX(i)));
  return a;
}

// ------------------------------------------------------------------ ArrayMesh
export class ArrayMesh extends Mesh {
  constructor() {
    super();
    this.shadow_mesh = null;
    this.blend_shape_mode = 1;
  }
  add_surface_from_arrays(primitive, arrays, _blend_shapes = [], _lods = {}, _flags = 0) {
    const arr = arrays.slice();
    while (arr.length < ARRAY_MAX) arr.push(null);
    if (!arr[ARRAY_VERTEX]) { push_error('add_surface_from_arrays: no ARRAY_VERTEX'); return; }
    this._surfaces.push({ primitive, arrays: arr, geometry: null, material: null, matrix: null,
      aabb: aabb_of(arr[ARRAY_VERTEX]), name: '' });
    this._changed();
  }
  /** Loader entry: a ready THREE geometry (already counter-clockwise) with an optional dequantising matrix. */
  _add_geometry_surface(geometry, material, matrix = null, name = '', primitive = PRIMITIVE_TRIANGLES) {
    this._surfaces.push({ primitive, arrays: null, geometry, material, matrix, aabb: aabb_of_geometry(geometry, matrix), name });
    material?._add_user?.(this);
  }
  clear_surfaces() { for (const s of this._surfaces) s.material?._remove_user?.(this); this._surfaces = []; this._changed(); }
  surface_remove(i) { const s = this._surfaces.splice(i, 1)[0]; s?.material?._remove_user?.(this); this._changed(); }
  surface_get_name(i) { return this._surfaces[i] ? this._surfaces[i].name : ''; }
  surface_set_name(i, n) { if (this._surfaces[i]) this._surfaces[i].name = String(n); }
  surface_find_by_name(n) { return this._surfaces.findIndex(s => s.name === n); }
  surface_get_array_len(i) { const a = this.surface_get_arrays(i); return a[ARRAY_VERTEX] ? a[ARRAY_VERTEX].length : 0; }
  surface_get_array_index_len(i) { const a = this.surface_get_arrays(i); return a[ARRAY_INDEX] ? a[ARRAY_INDEX].length : 0; }
  get_blend_shape_count() { return 0; }
  regen_normal_maps() {}
}

// ------------------------------------------------------------------ PrimitiveMesh
function pprops(cls, specs) {
  for (const [name, def] of Object.entries(specs)) {
    Object.defineProperty(cls.prototype, name, {
      get() { const v = this._p[name] ?? def; return v && typeof v.copy === 'function' ? v.copy() : v; },
      set(x) { this._p[name] = x && typeof x.copy === 'function' ? x.copy() : x; this._clamp?.(name); this._regen(); },
      configurable: true, enumerable: false,
    });
  }
}
export class PrimitiveMesh extends Mesh {
  constructor() {
    super();
    this._p = Object.create(null);
    this._dirty_arr = true;
    this._material = null;
    this._flip = false;
    this.add_uv2 = false;
    this.uv2_padding = 2;
  }
  get material() { return this._material; }
  set material(m) {
    if (m === this._material) return;
    this._material?._remove_user?.(this);
    this._material = m;
    m?._add_user?.(this);
    if (this._surfaces[0]) this._surfaces[0].material = m;
    this._changed();
  }
  get flip_faces() { return this._flip; }
  set flip_faces(v) { this._flip = !!v; this._regen(); }
  _regen() {
    this._dirty_arr = true;
    for (const s of this._surfaces) s.geometry?.dispose();
    this._surfaces = [];
    this._changed();
  }
  _ensure() {
    if (!this._dirty_arr) return;
    this._dirty_arr = false;
    const a = this.get_mesh_arrays();
    this._surfaces = [{ primitive: PRIMITIVE_TRIANGLES, arrays: a, geometry: null, material: this._material, matrix: null,
      aabb: aabb_of(a[ARRAY_VERTEX]), name: '' }];
  }
  /** Godot arrays in Godot order (clockwise front faces). */
  get_mesh_arrays() {
    const r = this._build();
    const a = new Array(ARRAY_MAX).fill(null);
    a[ARRAY_VERTEX] = r.v; a[ARRAY_NORMAL] = r.n; a[ARRAY_TEX_UV] = r.uv; a[ARRAY_INDEX] = r.i;
    if (this._flip) {
      a[ARRAY_INDEX] = flip_tris(r.i);
      a[ARRAY_NORMAL] = r.n.map(n => n.neg());
    }
    return a;
  }
  surface_set_material(i, m) { if (i === 0) this.material = m; }
  request_update() { this._regen(); }
  _build() { return { v: [], n: [], uv: [], i: [] }; }
}

// --- BoxMesh
function box_arrays(size, sw, sh, sd) {
  const v = [], n = [], uv = [], ind = [];
  const s = size.mul(-0.5);
  const third = 1 / 3, two = 2 / 3;
  let point = 0, prevrow, thisrow, x, y, z;
  const quad = (pr, tr, i2, odd) => {
    const o = odd ? 1 : 2;
    if (odd) ind.push(pr + i2 - 1, pr + i2 + 1, tr + i2 - 1, pr + i2 + 1, tr + i2 + 1, tr + i2 - 1);
    else ind.push(pr + i2 - 2, pr + i2, tr + i2 - 2, pr + i2, tr + i2, tr + i2 - 2);
    return o;
  };
  // front + back
  y = s.y; thisrow = point; prevrow = 0;
  for (let j = 0; j <= sh + 1; j++) {
    const vv = j / (2 * (sh + 1));
    x = s.x;
    for (let i = 0; i <= sw + 1; i++) {
      const u = i / (3 * (sw + 1));
      v.push(new Vector3(x, -y, -s.z)); n.push(new Vector3(0, 0, 1)); uv.push(new Vector2(u, vv)); point++;
      v.push(new Vector3(-x, -y, s.z)); n.push(new Vector3(0, 0, -1)); uv.push(new Vector2(two + u, vv)); point++;
      if (i > 0 && j > 0) { quad(prevrow, thisrow, i * 2, false); quad(prevrow, thisrow, i * 2, true); }
      x += size.x / (sw + 1);
    }
    y += size.y / (sh + 1); prevrow = thisrow; thisrow = point;
  }
  // left + right
  y = s.y; thisrow = point; prevrow = 0;
  for (let j = 0; j <= sh + 1; j++) {
    const vv = j / (2 * (sh + 1));
    z = s.z;
    for (let i = 0; i <= sd + 1; i++) {
      const u = i / (3 * (sd + 1));
      v.push(new Vector3(-s.x, -y, -z)); n.push(new Vector3(1, 0, 0)); uv.push(new Vector2(third + u, vv)); point++;
      v.push(new Vector3(s.x, -y, z)); n.push(new Vector3(-1, 0, 0)); uv.push(new Vector2(u, 0.5 + vv)); point++;
      if (i > 0 && j > 0) { quad(prevrow, thisrow, i * 2, false); quad(prevrow, thisrow, i * 2, true); }
      z += size.z / (sd + 1);
    }
    y += size.y / (sh + 1); prevrow = thisrow; thisrow = point;
  }
  // top + bottom
  z = s.z; thisrow = point; prevrow = 0;
  for (let j = 0; j <= sd + 1; j++) {
    const vv = j / (2 * (sd + 1));
    x = s.x;
    for (let i = 0; i <= sw + 1; i++) {
      const u = i / (3 * (sw + 1));
      v.push(new Vector3(-x, -s.y, -z)); n.push(new Vector3(0, 1, 0)); uv.push(new Vector2(third + u, 0.5 + vv)); point++;
      v.push(new Vector3(x, s.y, -z)); n.push(new Vector3(0, -1, 0)); uv.push(new Vector2(two + u, 0.5 + vv)); point++;
      if (i > 0 && j > 0) { quad(prevrow, thisrow, i * 2, false); quad(prevrow, thisrow, i * 2, true); }
      x += size.x / (sw + 1);
    }
    z += size.z / (sd + 1); prevrow = thisrow; thisrow = point;
  }
  return { v, n, uv, i: ind };
}
export class BoxMesh extends PrimitiveMesh {
  _build() { return box_arrays(this.size, this.subdivide_width, this.subdivide_height, this.subdivide_depth); }
}
pprops(BoxMesh, { size: new Vector3(1, 1, 1), subdivide_width: 0, subdivide_height: 0, subdivide_depth: 0 });

// --- CylinderMesh
function cylinder_arrays(top, bottom, height, radial, rings, cap_top, cap_bottom) {
  const v = [], n = [], uv = [], ind = [];
  let point = 0, thisrow = 0, prevrow = 0;
  const side_y = (bottom - top) / height;
  for (let j = 0; j <= rings + 1; j++) {
    const vv = j / (rings + 1);
    const radius = top + (bottom - top) * vv;
    const y = height * 0.5 - height * vv;
    for (let i = 0; i <= radial; i++) {
      const u = i / radial;
      const x = Math.sin(u * Math.PI * 2), z = Math.cos(u * Math.PI * 2);
      v.push(new Vector3(x * radius, y, z * radius)); n.push(new Vector3(x, side_y, z).normalized());
      uv.push(new Vector2(u, vv * 0.5)); point++;
      if (i > 0 && j > 0) ind.push(prevrow + i - 1, prevrow + i, thisrow + i - 1, prevrow + i, thisrow + i, thisrow + i - 1);
    }
    prevrow = thisrow; thisrow = point;
  }
  if (cap_top && top > 0) {
    const y = height * 0.5;
    thisrow = point;
    v.push(new Vector3(0, y, 0)); n.push(new Vector3(0, 1, 0)); uv.push(new Vector2(0.25, 0.75)); point++;
    for (let i = 0; i <= radial; i++) {
      const r = i / radial;
      const x = Math.sin(r * Math.PI * 2), z = Math.cos(r * Math.PI * 2);
      v.push(new Vector3(x * top, y, z * top)); n.push(new Vector3(0, 1, 0));
      uv.push(new Vector2((x + 1) * 0.25, 0.5 + (z + 1) * 0.25)); point++;
      if (i > 0) ind.push(thisrow, point - 1, point - 2);
    }
  }
  if (cap_bottom && bottom > 0) {
    const y = height * -0.5;
    thisrow = point;
    v.push(new Vector3(0, y, 0)); n.push(new Vector3(0, -1, 0)); uv.push(new Vector2(0.75, 0.75)); point++;
    for (let i = 0; i <= radial; i++) {
      const r = i / radial;
      const x = Math.sin(r * Math.PI * 2), z = Math.cos(r * Math.PI * 2);
      v.push(new Vector3(x * bottom, y, z * bottom)); n.push(new Vector3(0, -1, 0));
      uv.push(new Vector2(0.5 + (x + 1) * 0.25, 1 - (z + 1) * 0.25)); point++;
      if (i > 0) ind.push(thisrow, point - 2, point - 1);
    }
  }
  return { v, n, uv, i: ind };
}
export class CylinderMesh extends PrimitiveMesh {
  _build() {
    return cylinder_arrays(this.top_radius, this.bottom_radius, this.height, this.radial_segments, this.rings,
      this.cap_top, this.cap_bottom);
  }
}
pprops(CylinderMesh, { top_radius: 0.5, bottom_radius: 0.5, height: 2, radial_segments: 64, rings: 4, cap_top: true, cap_bottom: true });

// --- SphereMesh
function sphere_arrays(radius, height, radial, rings, hemi) {
  const v = [], n = [], uv = [], ind = [];
  const scale = height * (hemi ? 1 : 0.5);
  let point = 0, thisrow = 0, prevrow = 0;
  for (let j = 0; j <= rings + 1; j++) {
    const vv = j / (rings + 1);
    const w = Math.sin(Math.PI * vv);
    const y = scale * Math.cos(Math.PI * vv);
    for (let i = 0; i <= radial; i++) {
      const u = i / radial;
      const x = Math.sin(u * Math.PI * 2), z = Math.cos(u * Math.PI * 2);
      if (hemi && y < 0) {
        v.push(new Vector3(x * radius * w, 0, z * radius * w)); n.push(new Vector3(0, -1, 0));
      } else {
        v.push(new Vector3(x * radius * w, y, z * radius * w));
        n.push(new Vector3(x * w * scale, radius * (y / scale), z * w * scale).normalized());
      }
      uv.push(new Vector2(u, vv)); point++;
      if (i > 0 && j > 0) ind.push(prevrow + i - 1, prevrow + i, thisrow + i - 1, prevrow + i, thisrow + i, thisrow + i - 1);
    }
    prevrow = thisrow; thisrow = point;
  }
  return { v, n, uv, i: ind };
}
export class SphereMesh extends PrimitiveMesh {
  _build() { return sphere_arrays(this.radius, this.height, this.radial_segments, this.rings, this.is_hemisphere); }
}
pprops(SphereMesh, { radius: 0.5, height: 1, radial_segments: 64, rings: 32, is_hemisphere: false });

// --- PlaneMesh / QuadMesh
function plane_arrays(size, sw, sd, center, orient) {
  const v = [], n = [], uv = [], ind = [];
  const start = size.mul(-0.5);
  const normal = orient === 0 ? new Vector3(1, 0, 0) : orient === 2 ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0);
  let point = 0, thisrow = 0, prevrow = 0;
  let z = start.y;
  for (let j = 0; j <= sd + 1; j++) {
    let x = start.x;
    for (let i = 0; i <= sw + 1; i++) {
      const u = i / (sw + 1), vv = j / (sd + 1);
      const p = orient === 0 ? new Vector3(0, z, x) : orient === 2 ? new Vector3(-x, z, 0) : new Vector3(-x, 0, -z);
      v.push(p.add(center)); n.push(normal.copy()); uv.push(new Vector2(1 - u, 1 - vv)); point++;
      if (i > 0 && j > 0) ind.push(prevrow + i - 1, prevrow + i, thisrow + i - 1, prevrow + i, thisrow + i, thisrow + i - 1);
      x += size.x / (sw + 1);
    }
    z += size.y / (sd + 1);
    prevrow = thisrow; thisrow = point;
  }
  return { v, n, uv, i: ind };
}
export class PlaneMesh extends PrimitiveMesh {
  static FACE_X = 0; static FACE_Y = 1; static FACE_Z = 2;
  _build() { return plane_arrays(this.size, this.subdivide_width, this.subdivide_depth, this.center_offset, this.orientation); }
}
pprops(PlaneMesh, { size: new Vector2(2, 2), subdivide_width: 0, subdivide_depth: 0, center_offset: new Vector3(), orientation: 1 });
export class QuadMesh extends PlaneMesh {
  constructor() { super(); this._p.orientation = 2; this._p.size = new Vector2(1, 1); }
}

// --- CapsuleMesh
function capsule_arrays(radius, height, radial, rings) {
  const v = [], n = [], uv = [], ind = [];
  const third = 1 / 3, two = 2 / 3;
  let point = 0, thisrow = 0, prevrow = 0;
  const ring = (j, y, w, yoff, pv, isCyl, vstart, vv) => {
    for (let i = 0; i <= radial; i++) {
      const u = i / radial;
      let x, z;
      if (i === radial) { x = 0; z = 1; } else { x = -Math.sin(u * Math.PI * 2); z = Math.cos(u * Math.PI * 2); }
      if (isCyl) { v.push(new Vector3(x * radius, y, -z * radius)); n.push(new Vector3(x, 0, -z)); }
      else { const p = new Vector3(x * w, y, -z * w); v.push(p.mul(radius).add(new Vector3(0, yoff, 0))); n.push(p); }
      uv.push(new Vector2(u, vstart + vv * third)); point++;
      if (i > 0 && j > 0) ind.push(prevrow + i - 1, prevrow + i, thisrow + i - 1, prevrow + i, thisrow + i, thisrow + i - 1);
    }
    prevrow = thisrow; thisrow = point;
  };
  for (let j = 0; j <= rings + 1; j++) {
    const vv = j / (rings + 1);
    let w, y;
    if (j === rings + 1) { w = 1; y = 0; } else { w = Math.sin(0.5 * Math.PI * vv); y = Math.cos(0.5 * Math.PI * vv); }
    ring(j, y, w, 0.5 * height - radius, 0, false, 0, vv);
  }
  thisrow = point; prevrow = 0;
  for (let j = 0; j <= rings + 1; j++) {
    const vv = j / (rings + 1);
    const y = (0.5 * height - radius) - (height - 2 * radius) * vv;
    ring(j, y, 1, 0, 0, true, third, vv);
  }
  thisrow = point; prevrow = 0;
  for (let j = 0; j <= rings + 1; j++) {
    const vv = j / (rings + 1);
    let w, y;
    if (j === rings + 1) { w = 0; y = -1; } else { w = Math.cos(0.5 * Math.PI * vv); y = -Math.sin(0.5 * Math.PI * vv); }
    ring(j, y, w, -0.5 * height + radius, 0, false, two, vv);
  }
  return { v, n, uv, i: ind };
}
export class CapsuleMesh extends PrimitiveMesh {
  _clamp(name) {
    const r = this._p.radius ?? 0.5, h = this._p.height ?? 2;
    if (name === 'radius' && r > h * 0.5) this._p.height = r * 2;
    if (name === 'height' && r > h * 0.5) this._p.radius = h * 0.5;
  }
  _build() { return capsule_arrays(this.radius, this.height, this.radial_segments, this.rings); }
}
pprops(CapsuleMesh, { radius: 0.5, height: 2, radial_segments: 64, rings: 8 });

// --- TorusMesh
function torus_arrays(inner, outer, rings, ring_segments) {
  const v = [], n = [], uv = [], ind = [];
  let mn = inner, mx = outer;
  if (mn > mx) [mn, mx] = [mx, mn];
  const radius = (mx - mn) * 0.5;
  for (let i = 0; i <= rings; i++) {
    const prevrow = (i - 1) * (ring_segments + 1), thisrow = i * (ring_segments + 1);
    const inci = i / rings, angi = inci * Math.PI * 2;
    const ni = i === rings ? new Vector2(0, -1) : new Vector2(-Math.sin(angi), -Math.cos(angi));
    for (let j = 0; j <= ring_segments; j++) {
      const incj = j / ring_segments, angj = incj * Math.PI * 2;
      const nj = j === ring_segments ? new Vector2(-1, 0) : new Vector2(-Math.cos(angj), Math.sin(angj));
      const nk = new Vector2(nj.x * radius + mn + radius, nj.y * radius);
      v.push(new Vector3(ni.x * nk.x, nk.y, ni.y * nk.x));
      n.push(new Vector3(ni.x * nj.x, nj.y, ni.y * nj.x));
      uv.push(new Vector2(inci, incj));
      if (i > 0 && j > 0) ind.push(thisrow + j - 1, prevrow + j, prevrow + j - 1, thisrow + j - 1, thisrow + j, prevrow + j);
    }
  }
  return { v, n, uv, i: ind };
}
export class TorusMesh extends PrimitiveMesh {
  _build() { return torus_arrays(this.inner_radius, this.outer_radius, this.rings, this.ring_segments); }
}
pprops(TorusMesh, { inner_radius: 0.5, outer_radius: 1, rings: 64, ring_segments: 32 });

// --- PrismMesh
function prism_arrays(l2r, size, sw, sh, sd) {
  const v = [], n = [], uv = [], ind = [];
  const third = 1 / 3, two = 2 / 3;
  const s = size.mul(-0.5);
  let point = 0, thisrow = point, prevrow = 0, y = s.y;
  for (let j = 0; j <= sh + 1; j++) {
    const scale = (y - s.y) / size.y;
    const ssx = size.x * scale;
    const sx = s.x + (1 - scale) * size.x * l2r;
    const of = (1 - scale) * third * l2r, ob = (1 - scale) * third * (1 - l2r);
    const vv = j / (2 * (sh + 1));
    let x = 0;
    for (let i = 0; i <= sw + 1; i++) {
      const u = i / (3 * (sw + 1)) * scale;
      v.push(new Vector3(sx + x, -y, -s.z)); n.push(new Vector3(0, 0, 1)); uv.push(new Vector2(of + u, vv)); point++;
      v.push(new Vector3(sx + ssx - x, -y, s.z)); n.push(new Vector3(0, 0, -1)); uv.push(new Vector2(two + ob + u, vv)); point++;
      if (i > 0 && j === 1) {
        const i2 = i * 2;
        ind.push(prevrow + i2, thisrow + i2, thisrow + i2 - 2, prevrow + i2 + 1, thisrow + i2 + 1, thisrow + i2 - 1);
      } else if (i > 0 && j > 0) {
        const i2 = i * 2;
        ind.push(prevrow + i2 - 2, prevrow + i2, thisrow + i2 - 2, prevrow + i2, thisrow + i2, thisrow + i2 - 2);
        ind.push(prevrow + i2 - 1, prevrow + i2 + 1, thisrow + i2 - 1, prevrow + i2 + 1, thisrow + i2 + 1, thisrow + i2 - 1);
      }
      x += scale * size.x / (sw + 1);
    }
    y += size.y / (sh + 1); prevrow = thisrow; thisrow = point;
  }
  const nl = new Vector3(-size.y, size.x * l2r, 0).normalized(), nr = new Vector3(size.y, size.x * (1 - l2r), 0).normalized();
  y = s.y; thisrow = point; prevrow = 0;
  for (let j = 0; j <= sh + 1; j++) {
    const vv = j / (2 * (sh + 1));
    const scale = (y - s.y) / size.y;
    const left = s.x + size.x * (1 - scale) * l2r, right = left + size.x * scale;
    let z = s.z;
    for (let i = 0; i <= sd + 1; i++) {
      const u = i / (3 * (sd + 1));
      v.push(new Vector3(right, -y, -z)); n.push(nr.copy()); uv.push(new Vector2(third + u, vv)); point++;
      v.push(new Vector3(left, -y, z)); n.push(nl.copy()); uv.push(new Vector2(u, 0.5 + vv)); point++;
      if (i > 0 && j > 0) {
        const i2 = i * 2;
        ind.push(prevrow + i2 - 2, prevrow + i2, thisrow + i2 - 2, prevrow + i2, thisrow + i2, thisrow + i2 - 2);
        ind.push(prevrow + i2 - 1, prevrow + i2 + 1, thisrow + i2 - 1, prevrow + i2 + 1, thisrow + i2 + 1, thisrow + i2 - 1);
      }
      z += size.z / (sd + 1);
    }
    y += size.y / (sh + 1); prevrow = thisrow; thisrow = point;
  }
  let z = s.z; thisrow = point; prevrow = 0;
  for (let j = 0; j <= sd + 1; j++) {
    const vv = j / (2 * (sd + 1));
    let x = s.x;
    for (let i = 0; i <= sw + 1; i++) {
      const u = i / (3 * (sw + 1));
      v.push(new Vector3(x, s.y, -z)); n.push(new Vector3(0, -1, 0)); uv.push(new Vector2(two + u, 0.5 + vv)); point++;
      if (i > 0 && j > 0) ind.push(prevrow + i - 1, prevrow + i, thisrow + i - 1, prevrow + i, thisrow + i, thisrow + i - 1);
      x += size.x / (sw + 1);
    }
    z += size.z / (sd + 1); prevrow = thisrow; thisrow = point;
  }
  return { v, n, uv, i: ind };
}
export class PrismMesh extends PrimitiveMesh {
  _build() { return prism_arrays(this.left_to_right, this.size, this.subdivide_width, this.subdivide_height, this.subdivide_depth); }
}
pprops(PrismMesh, { left_to_right: 0.5, size: new Vector3(1, 1, 1), subdivide_width: 0, subdivide_height: 0, subdivide_depth: 0 });

// ------------------------------------------------------------------ SurfaceTool
export class SurfaceTool extends RefCounted {
  static CUSTOM_RGBA8_UNORM = 0; static CUSTOM_RGBA8_SNORM = 1; static CUSTOM_RG_HALF = 2; static CUSTOM_RGBA_HALF = 3;
  static CUSTOM_R_FLOAT = 4; static CUSTOM_RG_FLOAT = 5; static CUSTOM_RGB_FLOAT = 6; static CUSTOM_RGBA_FLOAT = 7;
  static SKIN_4_WEIGHTS = 0; static SKIN_8_WEIGHTS = 1;
  constructor() { super(); this.clear(); }
  clear() {
    this._begun = false;
    this._prim = PRIMITIVE_TRIANGLES;
    this._verts = [];
    this._index = [];
    this._fmt = 0;
    this._first = true;
    this._color = new Color(1, 1, 1, 1);
    this._normal = new Vector3();
    this._uv = new Vector2();
    this._uv2 = new Vector2();
    this._tangent = null;
    this._smooth = 0;
    this._material = null;
  }
  begin(primitive) { this.clear(); this._prim = primitive; this._begun = true; }
  get_primitive_type() { return this._prim; }
  set_material(m) { this._material = m; }
  _attr(flag, field, v) {
    if (!this._first && !(this._fmt & flag)) { push_error('SurfaceTool: attribute was not set for the first vertex'); return; }
    this._fmt |= flag;
    this[field] = v && typeof v.copy === 'function' ? v.copy() : v;
  }
  set_color(c) { this._attr(FMT.COLOR, '_color', c); }
  set_normal(n) { this._attr(FMT.NORMAL, '_normal', n); }
  set_tangent(t) { this._attr(FMT.TANGENT, '_tangent', t); }
  set_uv(v) { this._attr(FMT.TEX_UV, '_uv', v); }
  set_uv2(v) { this._attr(FMT.TEX_UV2, '_uv2', v); }
  set_smooth_group(i) { this._smooth = i; }
  set_bones() {} set_weights() {} set_custom() {} set_custom_format() {} set_skin_weight_count() {}
  add_vertex(p) {
    if (!this._begun) { push_error('SurfaceTool: begin() first'); return; }
    this._verts.push({ vertex: p.copy(), normal: this._normal.copy(), color: this._color.copy(), uv: this._uv.copy(),
      uv2: this._uv2.copy(), tangent: this._tangent, smooth: this._smooth });
    this._fmt |= FMT.VERTEX;
    this._first = false;
  }
  add_index(i) { this._index.push(i | 0); }
  get_aabb() { return aabb_of(this._verts.map(v => v.vertex)); }
  _key(v) {
    const f = this._fmt;
    let k = `${v.vertex.x},${v.vertex.y},${v.vertex.z}`;
    if (f & FMT.NORMAL) k += `|${v.normal.x},${v.normal.y},${v.normal.z}`;
    if (f & FMT.COLOR) k += `|${v.color.r},${v.color.g},${v.color.b},${v.color.a}`;
    if (f & FMT.TEX_UV) k += `|${v.uv.x},${v.uv.y}`;
    if (f & FMT.TEX_UV2) k += `|${v.uv2.x},${v.uv2.y}`;
    return k;
  }
  index() {
    if (this._index.length) return;
    const map = new Map(), verts = [], idx = [];
    for (const v of this._verts) {
      const k = this._key(v);
      let i = map.get(k);
      if (i === undefined) { i = verts.length; map.set(k, i); verts.push(v); }
      idx.push(i);
    }
    this._verts = verts;
    this._index = idx;
  }
  deindex() {
    if (!this._index.length) return;
    this._verts = this._index.map(i => ({ ...this._verts[i] }));
    this._index = [];
  }
  generate_normals(flip = false) {
    if (this._prim !== PRIMITIVE_TRIANGLES) { push_error('generate_normals: triangles only'); return; }
    const was = this._index.length > 0;
    this.deindex();
    const smooth = new Map();
    const key = (v) => `${v.vertex.x},${v.vertex.y},${v.vertex.z}|${v.smooth}`;
    const V = this._verts;
    for (let i = 0; i + 2 < V.length; i += 3) {
      const nrm = flip ? new Plane(V[i + 2].vertex, V[i + 1].vertex, V[i].vertex).normal
        : new Plane(V[i].vertex, V[i + 1].vertex, V[i + 2].vertex).normal;
      for (let k = 0; k < 3; k++) {
        const v = V[i + k];
        if (v.smooth !== 0xFFFFFFFF && v.smooth >= 0) {
          const kk = key(v);
          const acc = smooth.get(kk);
          smooth.set(kk, acc ? acc.add(nrm) : nrm);
        } else v.normal = nrm;
      }
    }
    for (const v of V) {
      if (v.smooth !== 0xFFFFFFFF && v.smooth >= 0) {
        const acc = smooth.get(key(v));
        v.normal = acc ? acc.normalized() : new Vector3();
      }
    }
    this._fmt |= FMT.NORMAL;
    if (was) this.index();
  }
  generate_tangents() {}
  optimize_indices_for_cache() {}
  commit_to_arrays() {
    const a = new Array(ARRAY_MAX).fill(null);
    const f = this._fmt, V = this._verts;
    a[ARRAY_VERTEX] = V.map(v => v.vertex.copy());
    if (f & FMT.NORMAL) a[ARRAY_NORMAL] = V.map(v => v.normal.copy());
    if (f & FMT.COLOR) a[ARRAY_COLOR] = V.map(v => v.color.copy());
    if (f & FMT.TEX_UV) a[ARRAY_TEX_UV] = V.map(v => v.uv.copy());
    if (f & FMT.TEX_UV2) a[ARRAY_TEX_UV2] = V.map(v => v.uv2.copy());
    if (this._index.length) a[ARRAY_INDEX] = this._index.slice();
    return a;
  }
  commit(existing = null, _flags = 0) {
    const m = existing || new ArrayMesh();
    m.add_surface_from_arrays(this._prim, this.commit_to_arrays());
    if (this._material) m.surface_set_material(m.get_surface_count() - 1, this._material);
    return m;
  }
  create_from_arrays(arrays, primitive = PRIMITIVE_TRIANGLES) {
    this.begin(primitive);
    const V = arrays[ARRAY_VERTEX] || [];
    const has = (k) => arrays[k] && arrays[k].length === V.length;
    if (has(ARRAY_NORMAL)) this._fmt |= FMT.NORMAL;
    if (has(ARRAY_COLOR)) this._fmt |= FMT.COLOR;
    if (has(ARRAY_TEX_UV)) this._fmt |= FMT.TEX_UV;
    if (has(ARRAY_TEX_UV2)) this._fmt |= FMT.TEX_UV2;
    for (let i = 0; i < V.length; i++) {
      this._verts.push({ vertex: V[i].copy(), normal: has(ARRAY_NORMAL) ? arrays[ARRAY_NORMAL][i].copy() : new Vector3(),
        color: has(ARRAY_COLOR) ? arrays[ARRAY_COLOR][i].copy() : new Color(1, 1, 1, 1),
        uv: has(ARRAY_TEX_UV) ? arrays[ARRAY_TEX_UV][i].copy() : new Vector2(),
        uv2: has(ARRAY_TEX_UV2) ? arrays[ARRAY_TEX_UV2][i].copy() : new Vector2(), tangent: null, smooth: 0 });
    }
    if (arrays[ARRAY_INDEX]) this._index = Array.from(arrays[ARRAY_INDEX]);
    this._first = false;
  }
  create_from(mesh, surface) { this.create_from_arrays(mesh.surface_get_arrays(surface), mesh.surface_get_primitive_type(surface)); this._material = mesh.surface_get_material(surface); }
  append_from(mesh, surface, xf) {
    const a = mesh.surface_get_arrays(surface);
    const V = a[ARRAY_VERTEX] || [];
    const base = this._verts.length;
    const nb = xf.basis.inverse().transposed();
    for (let i = 0; i < V.length; i++) {
      this._verts.push({ vertex: xf.xform(V[i]), normal: a[ARRAY_NORMAL] ? nb.xform(a[ARRAY_NORMAL][i]).normalized() : new Vector3(),
        color: a[ARRAY_COLOR] ? a[ARRAY_COLOR][i].copy() : new Color(1, 1, 1, 1), uv: a[ARRAY_TEX_UV] ? a[ARRAY_TEX_UV][i].copy() : new Vector2(),
        uv2: a[ARRAY_TEX_UV2] ? a[ARRAY_TEX_UV2][i].copy() : new Vector2(), tangent: null, smooth: 0 });
    }
    if (a[ARRAY_INDEX]) for (const k of a[ARRAY_INDEX]) this._index.push(base + k);
    this._first = false;
  }
}

// ------------------------------------------------------------------ MeshInstance3D
const _dirty_inst = new Set();
on_pre_render(() => {
  for (let guard = 0; guard < 4 && _dirty_inst.size; guard++) {
    const list = [..._dirty_inst];
    _dirty_inst.clear();
    for (const mi of list) mi._rebuild();
  }
}, 20);
let _default_mat = null;
export function default_material() { return (_default_mat ??= new StandardMaterial3D()); }

export class MeshInstance3D extends GeometryInstance3D {
  constructor() {
    super();
    this._mesh = null;
    this._overrides = [];
    this._surf3 = [];
    this.__rdirty = false;
    this.skeleton = null;
    this.skin = null;
  }
  get mesh() { return this._mesh; }
  set mesh(m) {
    if (m === this._mesh) return;
    this._mesh?._remove_user(this);
    this._mesh = m || null;
    this._mesh?._add_user(this);
    const n = this._mesh ? this._mesh.get_surface_count() : 0;
    for (let i = n; i < this._overrides.length; i++) this._overrides[i]?._remove_user?.(this);
    this._overrides.length = Math.min(this._overrides.length, n);
    this._mark_dirty();
  }
  get_mesh() { return this._mesh; } set_mesh(m) { this.mesh = m; }
  get_surface_override_material_count() { return this._mesh ? this._mesh.get_surface_count() : 0; }
  get_surface_override_material(i) { return this._overrides[i] ?? null; }
  set_surface_override_material(i, m) {
    if (!this._mesh || i < 0 || i >= this._mesh.get_surface_count()) { push_error(`set_surface_override_material: index ${i} out of range`); return; }
    if (this._overrides[i] === m) return;
    this._overrides[i]?._remove_user?.(this);
    this._overrides[i] = m || null;
    m?._add_user?.(this);
    this._mark_dirty();
  }
  get_active_material(i) {
    if (this._material_override) return this._material_override;
    if (this._overrides[i]) return this._overrides[i];
    return this._mesh ? this._mesh.surface_get_material(i) : null;
  }
  get_aabb() { return this._mesh ? this._mesh.get_aabb() : new AABB(); }
  get_blend_shape_count() { return 0; }
  find_blend_shape_by_name() { return -1; }
  create_trimesh_collision() {} create_convex_collision() {} create_multiple_convex_collisions() {} create_debug_tangents() {}
  _mark_dirty() { if (!this.__rdirty) { this.__rdirty = true; _dirty_inst.add(this); } }
  _on_visibility_changed() {}
  _rebuild() {
    this.__rdirty = false;
    if (this._freed) return;
    const mesh = this._mesh;
    const n = mesh ? mesh.get_surface_count() : 0;
    const no_cull = this._no_cull();
    for (let i = 0; i < n; i++) {
      const geo = mesh._surface_geometry(i);
      const prim = mesh.surface_get_primitive_type(i);
      const mat = this.get_active_material(i) || default_material();
      const m3 = mat._three();
      const type = prim >= PRIMITIVE_TRIANGLES ? 'mesh' : prim === PRIMITIVE_POINTS ? 'points' : 'lines';
      let o = this._surf3[i];
      if (!o || o.userData.gd_type !== type) {
        if (o) o.removeFromParent();
        o = type === 'mesh' ? new THREE.Mesh() : type === 'points' ? new THREE.Points()
          : prim === PRIMITIVE_LINE_STRIP ? new THREE.Line() : new THREE.LineSegments();
        o.userData.gd_type = type;
        o.userData.node = this;
        o.matrixAutoUpdate = false;
        this._surf3[i] = o;
        this._obj.add(o);
      }
      if (!geo) { o.visible = false; continue; }
      o.visible = true;
      const bind = mat._binding();
      if (bind.vcol || m3.vertexColors) ensure_color(geo);
      o.geometry = geo;
      o.material = m3;
      const sm = mesh._surface_matrix(i);
      if (sm) o.matrix.copy(sm); else o.matrix.identity();
      o.matrixWorldNeedsUpdate = true;
      o.castShadow = this._cast_shadow !== 0;
      o.receiveShadow = !!bind.receive_shadow;
      o.renderOrder = bind.render_order || 0;
      o.frustumCulled = !no_cull;
      o.layers.mask = this._layers;
    }
    for (let i = n; i < this._surf3.length; i++) this._surf3[i].removeFromParent();
    this._surf3.length = n;
  }
  _on_free() {
    super._on_free();
    this._mesh?._remove_user(this);
    for (const m of this._overrides) m?._remove_user?.(this);
    _dirty_inst.delete(this);
  }
}
