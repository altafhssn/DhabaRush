// Godot-like value types for the Dhaba Rush web port.
// Vector2 / Vector3 / Color / Rect2 are mutable JS objects, but node
// properties hand out COPIES (GDScript value semantics). Arithmetic methods
// always return new objects. When a GDScript local aliases another vector
// and then mutates a component, port it with .copy().

export const PI = Math.PI;
export const TAU = Math.PI * 2;
export const INF = Infinity;
const EPS = 0.00001;

const approx = (a, b) => {
  if (a === b) return true;
  let tol = EPS * Math.abs(a);
  if (tol < EPS) tol = EPS;
  return Math.abs(a - b) < tol;
};

// ------------------------------------------------------------------ Vector2
export class Vector2 {
  constructor(x = 0, y = 0) {
    if (x instanceof Vector2) { this.x = x.x; this.y = x.y; return; }
    this.x = +x; this.y = +y;
  }
  static get ZERO() { return new Vector2(0, 0); }
  static get ONE() { return new Vector2(1, 1); }
  static get UP() { return new Vector2(0, -1); }
  static get DOWN() { return new Vector2(0, 1); }
  static get LEFT() { return new Vector2(-1, 0); }
  static get RIGHT() { return new Vector2(1, 0); }
  static get INF() { return new Vector2(Infinity, Infinity); }
  static from_angle(a) { return new Vector2(Math.cos(a), Math.sin(a)); }

  copy() { return new Vector2(this.x, this.y); }
  set(x, y) { this.x = x; this.y = y; return this; }
  with_x(x) { return new Vector2(x, this.y); }
  with_y(y) { return new Vector2(this.x, y); }
  add(o) { return typeof o === 'number' ? new Vector2(this.x + o, this.y + o) : new Vector2(this.x + o.x, this.y + o.y); }
  sub(o) { return typeof o === 'number' ? new Vector2(this.x - o, this.y - o) : new Vector2(this.x - o.x, this.y - o.y); }
  mul(o) { return typeof o === 'number' ? new Vector2(this.x * o, this.y * o) : new Vector2(this.x * o.x, this.y * o.y); }
  div(o) { return typeof o === 'number' ? new Vector2(this.x / o, this.y / o) : new Vector2(this.x / o.x, this.y / o.y); }
  neg() { return new Vector2(-this.x, -this.y); }
  eq(o) { return o != null && this.x === o.x && this.y === o.y; }
  ne(o) { return !this.eq(o); }
  is_equal_approx(o) { return approx(this.x, o.x) && approx(this.y, o.y); }
  is_zero_approx() { return Math.abs(this.x) < EPS && Math.abs(this.y) < EPS; }
  is_finite() { return Number.isFinite(this.x) && Number.isFinite(this.y); }
  length() { return Math.hypot(this.x, this.y); }
  length_squared() { return this.x * this.x + this.y * this.y; }
  normalized() {
    const l = this.x * this.x + this.y * this.y;
    if (l === 0) return new Vector2(0, 0);
    const s = Math.sqrt(l);
    return new Vector2(this.x / s, this.y / s);
  }
  is_normalized() { return approx(this.length_squared(), 1); }
  limit_length(len = 1) {
    const l = this.length();
    if (l > 0 && len < l) return this.div(l).mul(len);
    return this.copy();
  }
  dot(o) { return this.x * o.x + this.y * o.y; }
  cross(o) { return this.x * o.y - this.y * o.x; }
  angle() { return Math.atan2(this.y, this.x); }
  angle_to(o) { return Math.atan2(this.cross(o), this.dot(o)); }
  angle_to_point(p) { return p.sub(this).angle(); }
  aspect() { return this.x / this.y; }
  distance_to(o) { return Math.hypot(this.x - o.x, this.y - o.y); }
  distance_squared_to(o) { const dx = this.x - o.x, dy = this.y - o.y; return dx * dx + dy * dy; }
  direction_to(o) { return o.sub(this).normalized(); }
  lerp(o, w) { return new Vector2(this.x + (o.x - this.x) * w, this.y + (o.y - this.y) * w); }
  slerp(o, w) {
    const sl = this.length_squared(), el = o.length_squared();
    if (sl === 0 || el === 0) return this.lerp(o, w);
    const sLen = Math.sqrt(sl);
    const rl = sLen + (Math.sqrt(el) - sLen) * w;
    const ang = this.angle_to(o);
    return this.rotated(ang * w).mul(rl / sLen);
  }
  move_toward(to, delta) {
    const v = to.sub(this);
    const l = v.length();
    return (l <= delta || l < EPS) ? to.copy() : this.add(v.div(l).mul(delta));
  }
  rotated(a) {
    const c = Math.cos(a), s = Math.sin(a);
    return new Vector2(this.x * c - this.y * s, this.x * s + this.y * c);
  }
  orthogonal() { return new Vector2(this.y, -this.x); }
  abs() { return new Vector2(Math.abs(this.x), Math.abs(this.y)); }
  sign() { return new Vector2(Math.sign(this.x), Math.sign(this.y)); }
  floor() { return new Vector2(Math.floor(this.x), Math.floor(this.y)); }
  ceil() { return new Vector2(Math.ceil(this.x), Math.ceil(this.y)); }
  round() { return new Vector2(gdround(this.x), gdround(this.y)); }
  clamp(mn, mx) { return new Vector2(clampf(this.x, mn.x, mx.x), clampf(this.y, mn.y, mx.y)); }
  clampf(mn, mx) { return new Vector2(clampf(this.x, mn, mx), clampf(this.y, mn, mx)); }
  min(o) { return new Vector2(Math.min(this.x, o.x), Math.min(this.y, o.y)); }
  max(o) { return new Vector2(Math.max(this.x, o.x), Math.max(this.y, o.y)); }
  minf(v) { return new Vector2(Math.min(this.x, v), Math.min(this.y, v)); }
  maxf(v) { return new Vector2(Math.max(this.x, v), Math.max(this.y, v)); }
  max_axis_index() { return this.x < this.y ? 1 : 0; }
  min_axis_index() { return this.x < this.y ? 0 : 1; }
  snapped(s) { return new Vector2(snappedf(this.x, s.x), snappedf(this.y, s.y)); }
  project(b) { return b.mul(this.dot(b) / b.length_squared()); }
  reflect(n) { return n.mul(2 * this.dot(n)).sub(this); }
  bounce(n) { return this.reflect(n).neg(); }
  slide(n) { return this.sub(n.mul(this.dot(n))); }
  posmod(m) { return new Vector2(fposmod(this.x, m), fposmod(this.y, m)); }
  toString() { return `(${ffloat(this.x)}, ${ffloat(this.y)})`; }
}
export class Vector2i extends Vector2 {
  constructor(x = 0, y = 0) {
    if (x instanceof Vector2) super(Math.trunc(x.x), Math.trunc(x.y));
    else super(Math.trunc(x), Math.trunc(y));
  }
  static get ZERO() { return new Vector2i(0, 0); }
  static get ONE() { return new Vector2i(1, 1); }
}

// ------------------------------------------------------------------ Vector3
export class Vector3 {
  constructor(x = 0, y = 0, z = 0) {
    if (x instanceof Vector3 || (x && x.isVector3)) { this.x = x.x; this.y = x.y; this.z = x.z; return; }
    this.x = +x; this.y = +y; this.z = +z;
  }
  static get ZERO() { return new Vector3(0, 0, 0); }
  static get ONE() { return new Vector3(1, 1, 1); }
  static get UP() { return new Vector3(0, 1, 0); }
  static get DOWN() { return new Vector3(0, -1, 0); }
  static get LEFT() { return new Vector3(-1, 0, 0); }
  static get RIGHT() { return new Vector3(1, 0, 0); }
  static get FORWARD() { return new Vector3(0, 0, -1); }
  static get BACK() { return new Vector3(0, 0, 1); }
  static get MODEL_FRONT() { return new Vector3(0, 0, 1); }
  static get INF() { return new Vector3(Infinity, Infinity, Infinity); }

  copy() { return new Vector3(this.x, this.y, this.z); }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  with_x(x) { return new Vector3(x, this.y, this.z); }
  with_y(y) { return new Vector3(this.x, y, this.z); }
  with_z(z) { return new Vector3(this.x, this.y, z); }
  add(o) { return typeof o === 'number' ? new Vector3(this.x + o, this.y + o, this.z + o) : new Vector3(this.x + o.x, this.y + o.y, this.z + o.z); }
  sub(o) { return typeof o === 'number' ? new Vector3(this.x - o, this.y - o, this.z - o) : new Vector3(this.x - o.x, this.y - o.y, this.z - o.z); }
  mul(o) { return typeof o === 'number' ? new Vector3(this.x * o, this.y * o, this.z * o) : new Vector3(this.x * o.x, this.y * o.y, this.z * o.z); }
  div(o) { return typeof o === 'number' ? new Vector3(this.x / o, this.y / o, this.z / o) : new Vector3(this.x / o.x, this.y / o.y, this.z / o.z); }
  neg() { return new Vector3(-this.x, -this.y, -this.z); }
  eq(o) { return o != null && this.x === o.x && this.y === o.y && this.z === o.z; }
  ne(o) { return !this.eq(o); }
  is_equal_approx(o) { return approx(this.x, o.x) && approx(this.y, o.y) && approx(this.z, o.z); }
  is_zero_approx() { return Math.abs(this.x) < EPS && Math.abs(this.y) < EPS && Math.abs(this.z) < EPS; }
  is_finite() { return Number.isFinite(this.x) && Number.isFinite(this.y) && Number.isFinite(this.z); }
  length() { return Math.hypot(this.x, this.y, this.z); }
  length_squared() { return this.x * this.x + this.y * this.y + this.z * this.z; }
  normalized() {
    const l = this.length_squared();
    if (l === 0) return new Vector3(0, 0, 0);
    const s = Math.sqrt(l);
    return new Vector3(this.x / s, this.y / s, this.z / s);
  }
  is_normalized() { return approx(this.length_squared(), 1); }
  limit_length(len = 1) {
    const l = this.length();
    if (l > 0 && len < l) return this.div(l).mul(len);
    return this.copy();
  }
  dot(o) { return this.x * o.x + this.y * o.y + this.z * o.z; }
  cross(o) { return new Vector3(this.y * o.z - this.z * o.y, this.z * o.x - this.x * o.z, this.x * o.y - this.y * o.x); }
  angle_to(o) { return Math.atan2(this.cross(o).length(), this.dot(o)); }
  signed_angle_to(o, axis) {
    const c = this.cross(o);
    const a = Math.atan2(c.length(), this.dot(o));
    return c.dot(axis) < 0 ? -a : a;
  }
  distance_to(o) { return Math.hypot(this.x - o.x, this.y - o.y, this.z - o.z); }
  distance_squared_to(o) { const dx = this.x - o.x, dy = this.y - o.y, dz = this.z - o.z; return dx * dx + dy * dy + dz * dz; }
  direction_to(o) { return o.sub(this).normalized(); }
  lerp(o, w) { return new Vector3(this.x + (o.x - this.x) * w, this.y + (o.y - this.y) * w, this.z + (o.z - this.z) * w); }
  slerp(o, w) {
    const sl = this.length_squared(), el = o.length_squared();
    if (sl === 0 || el === 0) return this.lerp(o, w);
    let axis = this.cross(o);
    const al = axis.length();
    if (al === 0) return this.lerp(o, w);
    axis = axis.div(al);
    const sLen = Math.sqrt(sl);
    const rl = sLen + (Math.sqrt(el) - sLen) * w;
    const ang = this.angle_to(o);
    return this.rotated(axis, ang * w).mul(rl / sLen);
  }
  move_toward(to, delta) {
    const v = to.sub(this);
    const l = v.length();
    return (l <= delta || l < EPS) ? to.copy() : this.add(v.div(l).mul(delta));
  }
  rotated(axis, a) {
    // Rodrigues' rotation (axis must be normalized, as in Godot).
    const c = Math.cos(a), s = Math.sin(a);
    const k = axis;
    const kv = k.cross(this);
    const kd = k.dot(this);
    return new Vector3(
      this.x * c + kv.x * s + k.x * kd * (1 - c),
      this.y * c + kv.y * s + k.y * kd * (1 - c),
      this.z * c + kv.z * s + k.z * kd * (1 - c));
  }
  abs() { return new Vector3(Math.abs(this.x), Math.abs(this.y), Math.abs(this.z)); }
  sign() { return new Vector3(Math.sign(this.x), Math.sign(this.y), Math.sign(this.z)); }
  floor() { return new Vector3(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z)); }
  ceil() { return new Vector3(Math.ceil(this.x), Math.ceil(this.y), Math.ceil(this.z)); }
  round() { return new Vector3(gdround(this.x), gdround(this.y), gdround(this.z)); }
  clamp(mn, mx) { return new Vector3(clampf(this.x, mn.x, mx.x), clampf(this.y, mn.y, mx.y), clampf(this.z, mn.z, mx.z)); }
  min(o) { return new Vector3(Math.min(this.x, o.x), Math.min(this.y, o.y), Math.min(this.z, o.z)); }
  max(o) { return new Vector3(Math.max(this.x, o.x), Math.max(this.y, o.y), Math.max(this.z, o.z)); }
  snapped(s) { return new Vector3(snappedf(this.x, s.x), snappedf(this.y, s.y), snappedf(this.z, s.z)); }
  project(b) { return b.mul(this.dot(b) / b.length_squared()); }
  reflect(n) { return n.mul(2 * this.dot(n)).sub(this); }
  bounce(n) { return this.reflect(n).neg(); }
  slide(n) { return this.sub(n.mul(this.dot(n))); }
  max_axis_index() { return this.x < this.y ? (this.y < this.z ? 2 : 1) : (this.x < this.z ? 2 : 0); }
  min_axis_index() { return this.x < this.y ? (this.x < this.z ? 0 : 2) : (this.y < this.z ? 1 : 2); }
  get_axis(i) { return i === 0 ? this.x : i === 1 ? this.y : this.z; }
  toString() { return `(${ffloat(this.x)}, ${ffloat(this.y)}, ${ffloat(this.z)})`; }
}
export class Vector3i extends Vector3 {
  constructor(x = 0, y = 0, z = 0) {
    if (x instanceof Vector3) super(Math.trunc(x.x), Math.trunc(x.y), Math.trunc(x.z));
    else super(Math.trunc(x), Math.trunc(y), Math.trunc(z));
  }
}

// ------------------------------------------------------------------ Rect2
export class Rect2 {
  // Rect2(x, y, w, h) | Rect2(pos: Vector2, size: Vector2) | Rect2(rect)
  constructor(a = 0, b = 0, c = 0, d = 0) {
    if (a instanceof Rect2) { this.position = a.position.copy(); this.size = a.size.copy(); return; }
    if (a instanceof Vector2) { this.position = a.copy(); this.size = b instanceof Vector2 ? b.copy() : new Vector2(); return; }
    this.position = new Vector2(a, b); this.size = new Vector2(c, d);
  }
  copy() { return new Rect2(this); }
  get end() { return this.position.add(this.size); }
  set end(v) { this.size = v.sub(this.position); }
  get_center() { return this.position.add(this.size.mul(0.5)); }
  get_area() { return this.size.x * this.size.y; }
  has_area() { return this.size.x > 0 && this.size.y > 0; }
  has_point(p) {
    return p.x >= this.position.x && p.y >= this.position.y &&
      p.x < this.position.x + this.size.x && p.y < this.position.y + this.size.y;
  }
  intersects(r, include_borders = false) {
    const a = this, b = r;
    if (include_borders) {
      if (a.position.x > b.position.x + b.size.x || a.position.x + a.size.x < b.position.x) return false;
      if (a.position.y > b.position.y + b.size.y || a.position.y + a.size.y < b.position.y) return false;
    } else {
      if (a.position.x >= b.position.x + b.size.x || a.position.x + a.size.x <= b.position.x) return false;
      if (a.position.y >= b.position.y + b.size.y || a.position.y + a.size.y <= b.position.y) return false;
    }
    return true;
  }
  encloses(r) {
    return r.position.x >= this.position.x && r.position.y >= this.position.y &&
      r.position.x + r.size.x <= this.position.x + this.size.x &&
      r.position.y + r.size.y <= this.position.y + this.size.y;
  }
  intersection(r) {
    const x0 = Math.max(this.position.x, r.position.x), y0 = Math.max(this.position.y, r.position.y);
    const x1 = Math.min(this.position.x + this.size.x, r.position.x + r.size.x);
    const y1 = Math.min(this.position.y + this.size.y, r.position.y + r.size.y);
    if (x1 < x0 || y1 < y0) return new Rect2();
    return new Rect2(x0, y0, x1 - x0, y1 - y0);
  }
  merge(r) {
    const x0 = Math.min(this.position.x, r.position.x), y0 = Math.min(this.position.y, r.position.y);
    const x1 = Math.max(this.position.x + this.size.x, r.position.x + r.size.x);
    const y1 = Math.max(this.position.y + this.size.y, r.position.y + r.size.y);
    return new Rect2(x0, y0, x1 - x0, y1 - y0);
  }
  expand(p) {
    const x0 = Math.min(this.position.x, p.x), y0 = Math.min(this.position.y, p.y);
    const x1 = Math.max(this.position.x + this.size.x, p.x), y1 = Math.max(this.position.y + this.size.y, p.y);
    return new Rect2(x0, y0, x1 - x0, y1 - y0);
  }
  grow(by) { return new Rect2(this.position.x - by, this.position.y - by, this.size.x + by * 2, this.size.y + by * 2); }
  grow_individual(l, t, r, b) { return new Rect2(this.position.x - l, this.position.y - t, this.size.x + l + r, this.size.y + t + b); }
  grow_side(side, by) {
    const g = [0, 0, 0, 0]; g[side] = by;
    return this.grow_individual(g[0], g[1], g[2], g[3]);
  }
  abs() {
    return new Rect2(this.position.x + Math.min(this.size.x, 0), this.position.y + Math.min(this.size.y, 0),
      Math.abs(this.size.x), Math.abs(this.size.y));
  }
  is_equal_approx(r) { return this.position.is_equal_approx(r.position) && this.size.is_equal_approx(r.size); }
  eq(r) { return r != null && this.position.eq(r.position) && this.size.eq(r.size); }
  toString() { return `[P: ${this.position}, S: ${this.size}]`; }
}
export class Rect2i extends Rect2 {}

// ------------------------------------------------------------------ AABB
export class AABB {
  constructor(pos = new Vector3(), size = new Vector3()) { this.position = pos.copy(); this.size = size.copy(); }
  copy() { return new AABB(this.position, this.size); }
  get end() { return this.position.add(this.size); }
  get_center() { return this.position.add(this.size.mul(0.5)); }
  has_point(p) {
    return p.x >= this.position.x && p.y >= this.position.y && p.z >= this.position.z &&
      p.x <= this.position.x + this.size.x && p.y <= this.position.y + this.size.y && p.z <= this.position.z + this.size.z;
  }
  expand(p) {
    const mn = this.position.min(p), mx = this.end.max(p);
    return new AABB(mn, mx.sub(mn));
  }
  merge(o) {
    const mn = this.position.min(o.position), mx = this.end.max(o.end);
    return new AABB(mn, mx.sub(mn));
  }
  grow(by) { return new AABB(this.position.sub(by), this.size.add(by * 2)); }
  get_longest_axis_size() { return Math.max(this.size.x, this.size.y, this.size.z); }
}

// ------------------------------------------------------------------ scalar helpers
export function gdround(x) { return x < 0 ? -Math.round(-x) : Math.round(x); } // half away from zero
export const roundf = gdround;
export const roundi = (x) => gdround(x) | 0;
export const floorf = Math.floor;
export const ceilf = Math.ceil;
export const floori = (x) => Math.floor(x);
export const ceili = (x) => Math.ceil(x);
export const absf = Math.abs;
export const absi = Math.abs;
export const sqrt = Math.sqrt;
export const pow = Math.pow;
export const exp = Math.exp;
export const log = Math.log;
export const sin = Math.sin;
export const cos = Math.cos;
export const tan = Math.tan;
export const asin = Math.asin;
export const acos = Math.acos;
export const atan = Math.atan;
export const atan2 = Math.atan2;
export const sinh = Math.sinh;
export const tanh = Math.tanh;
export const signf = (x) => (x > 0 ? 1 : x < 0 ? -1 : 0);
export const signi = signf;
export const sign = signf;
export const maxf = Math.max;
export const minf = Math.min;
export const maxi = Math.max;
export const mini = Math.min;
export function max(...a) { return Math.max(...a); }
export function min(...a) { return Math.min(...a); }
export function clampf(v, a, b) { return v < a ? a : v > b ? b : v; }
export const clampi = clampf;
export function clamp(v, a, b) {
  if (v instanceof Vector2 || v instanceof Vector3) return v.clamp(a, b);
  return clampf(v, a, b);
}
export function lerpf(a, b, w) { return a + (b - a) * w; }
export function lerp(a, b, w) {
  if (typeof a === 'number') return a + (b - a) * w;
  return a.lerp(b, w);
}
export function inverse_lerp(a, b, v) { return (v - a) / (b - a); }
export function remap(v, i0, i1, o0, o1) { return lerpf(o0, o1, inverse_lerp(i0, i1, v)); }
export function move_toward(from, to, delta) {
  return Math.abs(to - from) <= delta ? to : from + Math.sign(to - from) * delta;
}
export function smoothstep(from, to, s) {
  if (approx(from, to)) {
    if (s < from) return 0; return 1;
  }
  const t = clampf((s - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}
// Godot's ease(): curve > 0 ease in / out, < 0 in-out.
export function ease(x, c) {
  if (x < 0) x = 0; else if (x > 1) x = 1;
  if (c > 0) {
    if (c < 1) return 1 - Math.pow(1 - x, 1 / c);
    return Math.pow(x, c);
  } else if (c < 0) {
    if (x < 0.5) return Math.pow(x * 2, -c) * 0.5;
    return (1 - Math.pow(1 - (x - 0.5) * 2, -c)) * 0.5 + 0.5;
  }
  return 0;
}
export function snappedf(v, step) { return step !== 0 ? Math.floor(v / step + 0.5) * step : v; }
export const snappedi = (v, step) => snappedf(v, step);
export function snapped(v, step) {
  if (v instanceof Vector2 || v instanceof Vector3) return v.snapped(step);
  return snappedf(v, step);
}
export function fposmod(x, y) {
  let v = x % y;
  if ((v < 0 && y > 0) || (v > 0 && y < 0)) v += y;
  return v;
}
export function posmod(x, y) { return fposmod(Math.trunc(x), Math.trunc(y)); }
export function fmod(x, y) { return x % y; }
export function wrapf(v, mn, mx) {
  const range = mx - mn;
  if (approx(range, 0)) return mn;
  let r = v - range * Math.floor((v - mn) / range);
  if (approx(r, mx)) return mn;
  return r;
}
export function wrapi(v, mn, mx) {
  const range = mx - mn;
  return range === 0 ? mn : mn + fposmod(v - mn, range);
}
export function wrap(v, mn, mx) { return Number.isInteger(v) && Number.isInteger(mn) && Number.isInteger(mx) ? wrapi(v, mn, mx) : wrapf(v, mn, mx); }
export function pingpong(v, len) {
  return len !== 0 ? Math.abs(fposmod(v - len, len * 2) - len) : 0;
}
export const deg_to_rad = (d) => d * (Math.PI / 180);
export const rad_to_deg = (r) => r * (180 / Math.PI);
export function angle_difference(from, to) {
  const d = fposmod(to - from, TAU);
  return fposmod(2 * d, TAU) - d;
}
export function lerp_angle(from, to, w) { return from + angle_difference(from, to) * w; }
export function is_equal_approx(a, b) {
  if (typeof a === 'number') return approx(a, b);
  return a.is_equal_approx(b);
}
export function is_zero_approx(a) { return Math.abs(a) < EPS; }
export const is_nan = Number.isNaN;
export const is_inf = (x) => x === Infinity || x === -Infinity;
export const is_finite = Number.isFinite;
export function idiv(a, b) { return Math.trunc(a / b); } // GDScript int / int
export function int(x) {
  if (typeof x === 'string') return str_to_int(x);
  if (typeof x === 'boolean') return x ? 1 : 0;
  if (x == null) return 0;
  const v = Math.trunc(x);
  return Number.isFinite(v) ? v : 0;
}
export function float(x) {
  if (typeof x === 'string') return str_to_float(x);
  if (typeof x === 'boolean') return x ? 1 : 0;
  if (x == null) return 0;
  return +x;
}
export function bool(x) { return !!x; }
export function str_to_int(s) {
  const m = String(s).replace(/[^0-9+\-]/g, '');
  const v = parseInt(m, 10);
  return Number.isFinite(v) ? v : 0;
}
export function str_to_float(s) {
  const v = parseFloat(String(s).trim());
  return Number.isFinite(v) ? v : 0;
}
export function step_decimals(step) {
  const s = String(step);
  const i = s.indexOf('.');
  return i < 0 ? 0 : s.length - i - 1;
}

// Godot prints Vector / Color / Rect components as floats: 2 -> "2.0".
export function ffloat(x) {
  const s = fnum(x);
  return Number.isInteger(x) ? s + '.0' : s;
}

// Number formatting like Godot's String::num for str(): integers plain,
// floats with up to 14 significant digits and trailing zeros removed.
export function fnum(x) {
  if (Number.isInteger(x)) return String(x);
  if (!Number.isFinite(x)) return x > 0 ? 'inf' : x < 0 ? '-inf' : 'nan';
  let s = x.toPrecision(14);
  if (s.includes('e')) return String(x);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s;
}
