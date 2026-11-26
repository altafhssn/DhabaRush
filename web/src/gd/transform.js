// Basis, Transform3D, Quaternion, Plane and Projection with Godot 4.7's maths
// (core/math/basis.cpp, transform_3d.cpp, quaternion.cpp, projection.cpp).
// Value types: every method returns a new object; `copy()` for value semantics.
// Basis columns are the Vector3 fields x, y, z (GDScript's basis.x / .y / .z).
// No three.js import here, so JavaScriptCore can run the maths tests.
import { Vector2, Vector3, AABB, ffloat } from './math.js';

const CMP_EPSILON = 0.00001;
export const EULER_ORDER_XYZ = 0, EULER_ORDER_XZY = 1, EULER_ORDER_YXZ = 2, EULER_ORDER_YZX = 3,
  EULER_ORDER_ZXY = 4, EULER_ORDER_ZYX = 5;
const approx = (a, b) => {
  if (a === b) return true;
  let tol = CMP_EPSILON * Math.abs(a);
  if (tol < CMP_EPSILON) tol = CMP_EPSILON;
  return Math.abs(a - b) < tol;
};

// ------------------------------------------------------------------ Quaternion
export class Quaternion {
  // Quaternion() | (x, y, z, w) | (axis: Vector3, angle) | (basis) | (quaternion)
  constructor(a = 0, b = 0, c = 0, d = 1) {
    if (a instanceof Quaternion) { this.x = a.x; this.y = a.y; this.z = a.z; this.w = a.w; return; }
    if (a instanceof Basis) { const q = a.get_quaternion(); this.x = q.x; this.y = q.y; this.z = q.z; this.w = q.w; return; }
    if (a instanceof Vector3 && typeof b === 'number') {
      const dl = a.length();
      if (dl === 0) { this.x = 0; this.y = 0; this.z = 0; this.w = 0; return; }
      const s = Math.sin(b * 0.5) / dl;
      this.x = a.x * s; this.y = a.y * s; this.z = a.z * s; this.w = Math.cos(b * 0.5);
      return;
    }
    this.x = +a; this.y = +b; this.z = +c; this.w = +d;
  }
  static get IDENTITY() { return new Quaternion(0, 0, 0, 1); }
  static from_euler(e) { return Basis.from_euler(e).get_quaternion(); }
  copy() { return new Quaternion(this.x, this.y, this.z, this.w); }
  length_squared() { return this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w; }
  length() { return Math.sqrt(this.length_squared()); }
  normalized() { const l = this.length(); return new Quaternion(this.x / l, this.y / l, this.z / l, this.w / l); }
  is_normalized() { return approx(this.length_squared(), 1); }
  inverse() { return new Quaternion(-this.x, -this.y, -this.z, this.w); }
  dot(q) { return this.x * q.x + this.y * q.y + this.z * q.z + this.w * q.w; }
  neg() { return new Quaternion(-this.x, -this.y, -this.z, -this.w); }
  mul(q) {
    if (typeof q === 'number') return new Quaternion(this.x * q, this.y * q, this.z * q, this.w * q);
    if (q instanceof Vector3) return this.xform(q);
    const { x, y, z, w } = this;
    return new Quaternion(w * q.x + x * q.w + y * q.z - z * q.y, w * q.y + y * q.w + z * q.x - x * q.z,
      w * q.z + z * q.w + x * q.y - y * q.x, w * q.w - x * q.x - y * q.y - z * q.z);
  }
  add(q) { return new Quaternion(this.x + q.x, this.y + q.y, this.z + q.z, this.w + q.w); }
  sub(q) { return new Quaternion(this.x - q.x, this.y - q.y, this.z - q.z, this.w - q.w); }
  xform(v) {
    const u = new Vector3(this.x, this.y, this.z);
    const uv = u.cross(v);
    return v.add(uv.mul(this.w).add(u.cross(uv)).mul(2));
  }
  get_euler(order = EULER_ORDER_YXZ) { return new Basis(this).get_euler(order); }
  get_axis() {
    if (Math.abs(this.w) > 1 - CMP_EPSILON) return new Vector3(this.x, this.y, this.z);
    const r = 1 / Math.sqrt(1 - this.w * this.w);
    return new Vector3(this.x * r, this.y * r, this.z * r);
  }
  get_angle() { return 2 * Math.acos(this.w); }
  angle_to(q) { const d = this.dot(q); return Math.acos(Math.max(-1, Math.min(1, d * d * 2 - 1))); }
  slerp(to, t) {
    let cosom = this.dot(to);
    let to1 = to;
    if (cosom < 0) { cosom = -cosom; to1 = to.neg(); }
    let s0, s1;
    if (1 - cosom > CMP_EPSILON) {
      const omega = Math.acos(cosom), sinom = Math.sin(omega);
      s0 = Math.sin((1 - t) * omega) / sinom;
      s1 = Math.sin(t * omega) / sinom;
    } else { s0 = 1 - t; s1 = t; }
    return new Quaternion(s0 * this.x + s1 * to1.x, s0 * this.y + s1 * to1.y, s0 * this.z + s1 * to1.z, s0 * this.w + s1 * to1.w);
  }
  slerpni(to, t) {
    const d = this.dot(to);
    if (Math.abs(d) > 0.9999) return this.copy();
    const theta = Math.acos(d), sinT = 1 / Math.sin(theta), nt = Math.sin(t * theta) * sinT, nf = Math.sin((1 - t) * theta) * sinT;
    return new Quaternion(nf * this.x + nt * to.x, nf * this.y + nt * to.y, nf * this.z + nt * to.z, nf * this.w + nt * to.w);
  }
  is_equal_approx(q) { return approx(this.x, q.x) && approx(this.y, q.y) && approx(this.z, q.z) && approx(this.w, q.w); }
  eq(q) { return q != null && this.x === q.x && this.y === q.y && this.z === q.z && this.w === q.w; }
  ne(q) { return !this.eq(q); }
  toString() { return `(${ffloat(this.x)}, ${ffloat(this.y)}, ${ffloat(this.z)}, ${ffloat(this.w)})`; }
}

// ------------------------------------------------------------------ Basis
export class Basis {
  // Basis() | (basis) | (x, y, z columns) | (axis, angle) | (quaternion)
  constructor(a, b, c) {
    if (a instanceof Basis) { this.x = a.x.copy(); this.y = a.y.copy(); this.z = a.z.copy(); return; }
    if (a instanceof Quaternion) { Basis._set_quat(this, a); return; }
    if (a instanceof Vector3 && typeof b === 'number') { Basis._set_axis_angle(this, a, b); return; }
    if (a instanceof Vector3 && b instanceof Vector3 && c instanceof Vector3) {
      this.x = a.copy(); this.y = b.copy(); this.z = c.copy(); return;
    }
    this.x = new Vector3(1, 0, 0); this.y = new Vector3(0, 1, 0); this.z = new Vector3(0, 0, 1);
  }
  static get IDENTITY() { return new Basis(); }
  static get FLIP_X() { return Basis.rows(-1, 0, 0, 0, 1, 0, 0, 0, 1); }
  static get FLIP_Y() { return Basis.rows(1, 0, 0, 0, -1, 0, 0, 0, 1); }
  static get FLIP_Z() { return Basis.rows(1, 0, 0, 0, 1, 0, 0, 0, -1); }
  /** Row-major construction (C++ Basis(xx, xy, xz, yx, ...)). */
  static rows(a, b, c, d, e, f, g, h, i) {
    return new Basis(new Vector3(a, d, g), new Vector3(b, e, h), new Vector3(c, f, i));
  }
  static _set_axis_angle(o, axis, ang) {
    const sx = axis.x * axis.x, sy = axis.y * axis.y, sz = axis.z * axis.z;
    const cs = Math.cos(ang), sn = Math.sin(ang), t = 1 - cs;
    const r00 = sx + cs * (1 - sx), r11 = sy + cs * (1 - sy), r22 = sz + cs * (1 - sz);
    let xyzt = axis.x * axis.y * t, zyxs = axis.z * sn;
    const r01 = xyzt - zyxs, r10 = xyzt + zyxs;
    xyzt = axis.x * axis.z * t; zyxs = axis.y * sn;
    const r02 = xyzt + zyxs, r20 = xyzt - zyxs;
    xyzt = axis.y * axis.z * t; zyxs = axis.x * sn;
    const r12 = xyzt - zyxs, r21 = xyzt + zyxs;
    o.x = new Vector3(r00, r10, r20); o.y = new Vector3(r01, r11, r21); o.z = new Vector3(r02, r12, r22);
  }
  static _set_quat(o, q) {
    const d = q.length_squared(), s = 2 / d;
    const xs = q.x * s, ys = q.y * s, zs = q.z * s;
    const wx = q.w * xs, wy = q.w * ys, wz = q.w * zs;
    const xx = q.x * xs, xy = q.x * ys, xz = q.x * zs;
    const yy = q.y * ys, yz = q.y * zs, zz = q.z * zs;
    o.x = new Vector3(1 - (yy + zz), xy + wz, xz - wy);
    o.y = new Vector3(xy - wz, 1 - (xx + zz), yz + wx);
    o.z = new Vector3(xz + wy, yz - wx, 1 - (xx + yy));
  }
  static from_euler(e, order = EULER_ORDER_YXZ) {
    let c = Math.cos(e.x), s = Math.sin(e.x);
    const xm = Basis.rows(1, 0, 0, 0, c, -s, 0, s, c);
    c = Math.cos(e.y); s = Math.sin(e.y);
    const ym = Basis.rows(c, 0, s, 0, 1, 0, -s, 0, c);
    c = Math.cos(e.z); s = Math.sin(e.z);
    const zm = Basis.rows(c, -s, 0, s, c, 0, 0, 0, 1);
    switch (order) {
      case EULER_ORDER_XYZ: return xm.mul(ym.mul(zm));
      case EULER_ORDER_XZY: return xm.mul(zm).mul(ym);
      case EULER_ORDER_YZX: return ym.mul(zm).mul(xm);
      case EULER_ORDER_ZXY: return zm.mul(xm).mul(ym);
      case EULER_ORDER_ZYX: return zm.mul(ym).mul(xm);
      default: return ym.mul(xm).mul(zm);
    }
  }
  static from_scale(s) { return new Basis(new Vector3(s.x, 0, 0), new Vector3(0, s.y, 0), new Vector3(0, 0, s.z)); }
  static looking_at(target, up = Vector3.UP, use_model_front = false) {
    let vz = target.normalized();
    if (!use_model_front) vz = vz.neg();
    const vx = up.cross(vz).normalized();
    const vy = vz.cross(vx);
    return new Basis(vx, vy, vz);
  }
  copy() { return new Basis(this); }
  /** rows[r][c] */
  _r(r, c) { return [this.x, this.y, this.z][c].get_axis(r); }
  get_column(i) { return [this.x, this.y, this.z][i].copy(); }
  get_row(i) { return new Vector3(this.x.get_axis(i), this.y.get_axis(i), this.z.get_axis(i)); }
  determinant() {
    const a = this.x, b = this.y, c = this.z;
    return a.x * (b.y * c.z - c.y * b.z) - b.x * (a.y * c.z - c.y * a.z) + c.x * (a.y * b.z - b.y * a.z);
  }
  transposed() {
    return new Basis(new Vector3(this.x.x, this.y.x, this.z.x), new Vector3(this.x.y, this.y.y, this.z.y),
      new Vector3(this.x.z, this.y.z, this.z.z));
  }
  inverse() {
    // rows: r[i][j] = column j component i
    const r00 = this.x.x, r01 = this.y.x, r02 = this.z.x;
    const r10 = this.x.y, r11 = this.y.y, r12 = this.z.y;
    const r20 = this.x.z, r21 = this.y.z, r22 = this.z.z;
    const co0 = r11 * r22 - r12 * r21, co1 = r12 * r20 - r10 * r22, co2 = r10 * r21 - r11 * r20;
    const det = r00 * co0 + r01 * co1 + r02 * co2;
    if (det === 0) { console.error('Basis.inverse: determinant is zero'); return new Basis(); }
    const s = 1 / det;
    return Basis.rows(co0 * s, (r02 * r21 - r01 * r22) * s, (r01 * r12 - r02 * r11) * s,
      co1 * s, (r00 * r22 - r02 * r20) * s, (r02 * r10 - r00 * r12) * s,
      co2 * s, (r01 * r20 - r00 * r21) * s, (r00 * r11 - r01 * r10) * s);
  }
  /** Basis * Basis | Basis * Vector3 | Basis * float */
  mul(o) {
    if (o instanceof Vector3) return this.xform(o);
    if (typeof o === 'number') return new Basis(this.x.mul(o), this.y.mul(o), this.z.mul(o));
    return new Basis(this.xform(o.x), this.xform(o.y), this.xform(o.z));
  }
  xform(v) {
    return new Vector3(this.x.x * v.x + this.y.x * v.y + this.z.x * v.z,
      this.x.y * v.x + this.y.y * v.y + this.z.y * v.z,
      this.x.z * v.x + this.y.z * v.y + this.z.z * v.z);
  }
  /** Transposed multiply (Vector3 * Basis in GDScript). */
  xform_inv(v) { return new Vector3(this.x.dot(v), this.y.dot(v), this.z.dot(v)); }
  tdotx(v) { return this.x.x * v.x + this.y.x * v.y + this.z.x * v.z; }
  tdoty(v) { return this.x.y * v.x + this.y.y * v.y + this.z.y * v.z; }
  tdotz(v) { return this.x.z * v.x + this.y.z * v.y + this.z.z * v.z; }
  /** Global scaling: diag(s) * this (scales the rows). */
  scaled(s) {
    return new Basis(new Vector3(this.x.x * s.x, this.x.y * s.y, this.x.z * s.z),
      new Vector3(this.y.x * s.x, this.y.y * s.y, this.y.z * s.z), new Vector3(this.z.x * s.x, this.z.y * s.y, this.z.z * s.z));
  }
  /** Local scaling: this * diag(s) (scales the columns). */
  scaled_local(s) { return new Basis(this.x.mul(s.x), this.y.mul(s.y), this.z.mul(s.z)); }
  scaled_orthogonal(s) { return this.scaled_local(s); }
  get_scale_abs() { return new Vector3(this.x.length(), this.y.length(), this.z.length()); }
  get_scale() {
    const d = this.determinant();
    const sg = d > 0 ? 1 : d < 0 ? -1 : 0;
    return this.get_scale_abs().mul(sg);
  }
  orthonormalized() {
    let x = this.x.normalized();
    let y = this.y.sub(x.mul(x.dot(this.y))).normalized();
    let z = this.z.sub(x.mul(x.dot(this.z))).sub(y.mul(y.dot(this.z))).normalized();
    return new Basis(x, y, z);
  }
  orthogonalized() {
    const s = this.get_scale_abs();
    return this.orthonormalized().scaled_local(s);
  }
  is_orthogonal() {
    const t = this.mul(this.transposed());
    return t.is_equal_approx(new Basis());
  }
  is_conformal() {
    const a = this.x.length_squared();
    return approx(a, this.y.length_squared()) && approx(a, this.z.length_squared()) &&
      Math.abs(this.x.dot(this.y)) < CMP_EPSILON && Math.abs(this.x.dot(this.z)) < CMP_EPSILON && Math.abs(this.y.dot(this.z)) < CMP_EPSILON;
  }
  rotated(axis, angle) {
    if (axis instanceof Quaternion) return new Basis(axis).mul(this);
    return new Basis(axis, angle).mul(this);
  }
  rotated_local(axis, angle) { return this.mul(new Basis(axis, angle)); }
  get_quaternion() {
    const m00 = this.x.x, m11 = this.y.y, m22 = this.z.z;
    const R = (r, c) => this._r(r, c);
    const trace = m00 + m11 + m22;
    const t = [0, 0, 0, 0];
    if (trace > 0) {
      let s = Math.sqrt(trace + 1);
      t[3] = s * 0.5;
      s = 0.5 / s;
      t[0] = (R(2, 1) - R(1, 2)) * s;
      t[1] = (R(0, 2) - R(2, 0)) * s;
      t[2] = (R(1, 0) - R(0, 1)) * s;
    } else {
      const i = m00 < m11 ? (m11 < m22 ? 2 : 1) : (m00 < m22 ? 2 : 0);
      const j = (i + 1) % 3, k = (i + 2) % 3;
      let s = Math.sqrt(R(i, i) - R(j, j) - R(k, k) + 1);
      t[i] = s * 0.5;
      s = 0.5 / s;
      t[3] = (R(k, j) - R(j, k)) * s;
      t[j] = (R(j, i) + R(i, j)) * s;
      t[k] = (R(k, i) + R(i, k)) * s;
    }
    return new Quaternion(t[0], t[1], t[2], t[3]);
  }
  /** The rotation part as a quaternion (scale and reflection removed). */
  get_rotation_quaternion() {
    let m = this.orthonormalized();
    if (m.determinant() < 0) m = m.scaled(new Vector3(-1, -1, -1));
    return m.get_quaternion();
  }
  get_euler_normalized(order = EULER_ORDER_YXZ) {
    let m = this.orthonormalized();
    if (m.determinant() < 0) m = m.scaled(new Vector3(-1, -1, -1));
    return m.get_euler(order);
  }
  get_euler(order = EULER_ORDER_YXZ) {
    const R = (r, c) => this._r(r, c);
    const E = 1 - CMP_EPSILON;
    if (order === EULER_ORDER_YXZ) {
      const m12 = R(1, 2);
      if (m12 < E) {
        if (m12 > -E) {
          if (R(1, 0) === 0 && R(0, 1) === 0 && R(0, 2) === 0 && R(2, 0) === 0 && R(0, 0) === 1) {
            return new Vector3(Math.atan2(-m12, R(1, 1)), 0, 0);
          }
          return new Vector3(Math.asin(-m12), Math.atan2(R(0, 2), R(2, 2)), Math.atan2(R(1, 0), R(1, 1)));
        }
        return new Vector3(Math.PI * 0.5, Math.atan2(R(0, 1), R(0, 0)), 0);
      }
      return new Vector3(-Math.PI * 0.5, -Math.atan2(R(0, 1), R(0, 0)), 0);
    }
    if (order === EULER_ORDER_XYZ) {
      const sy = R(0, 2);
      if (sy < E) {
        if (sy > -E) {
          if (R(1, 0) === 0 && R(0, 1) === 0 && R(1, 2) === 0 && R(2, 1) === 0 && R(1, 1) === 1) {
            return new Vector3(0, Math.atan2(R(0, 2), R(0, 0)), 0);
          }
          return new Vector3(Math.atan2(-R(1, 2), R(2, 2)), Math.asin(sy), Math.atan2(-R(0, 1), R(0, 0)));
        }
        return new Vector3(Math.atan2(R(2, 1), R(1, 1)), -Math.PI / 2, 0);
      }
      return new Vector3(Math.atan2(R(2, 1), R(1, 1)), Math.PI / 2, 0);
    }
    // Remaining orders: the standard decomposition (same results away from gimbal lock).
    const cl = (v) => Math.max(-1, Math.min(1, v));
    const m11 = R(0, 0), m12 = R(0, 1), m13 = R(0, 2), m21 = R(1, 0), m22 = R(1, 1), m23 = R(1, 2),
      m31 = R(2, 0), m32 = R(2, 1), m33 = R(2, 2);
    const T = 0.9999999;
    switch (order) {
      case EULER_ORDER_ZXY: {
        const x = Math.asin(cl(m32));
        return Math.abs(m32) < T ? new Vector3(x, Math.atan2(-m31, m33), Math.atan2(-m12, m22)) : new Vector3(x, 0, Math.atan2(m21, m11));
      }
      case EULER_ORDER_ZYX: {
        const y = Math.asin(-cl(m31));
        return Math.abs(m31) < T ? new Vector3(Math.atan2(m32, m33), y, Math.atan2(m21, m11)) : new Vector3(0, y, Math.atan2(-m12, m22));
      }
      case EULER_ORDER_YZX: {
        const z = Math.asin(cl(m21));
        return Math.abs(m21) < T ? new Vector3(Math.atan2(-m23, m22), Math.atan2(-m31, m11), z) : new Vector3(0, Math.atan2(m13, m33), z);
      }
      default: { // XZY
        const z = Math.asin(-cl(m12));
        return Math.abs(m12) < T ? new Vector3(Math.atan2(m32, m22), Math.atan2(m13, m11), z) : new Vector3(Math.atan2(-m23, m33), 0, z);
      }
    }
  }
  slerp(to, w) {
    const b = new Basis(new Quaternion(this).slerp(new Quaternion(to), w));
    const lr = (i) => { const a = this.get_row(i).length(), c = to.get_row(i).length(); return a + (c - a) * w; };
    return b.scaled(new Vector3(lr(0), lr(1), lr(2)));
  }
  lerp(to, w) { return new Basis(this.x.lerp(to.x, w), this.y.lerp(to.y, w), this.z.lerp(to.z, w)); }
  is_equal_approx(b) { return this.x.is_equal_approx(b.x) && this.y.is_equal_approx(b.y) && this.z.is_equal_approx(b.z); }
  is_finite() { return this.x.is_finite() && this.y.is_finite() && this.z.is_finite(); }
  eq(b) { return b != null && this.x.eq(b.x) && this.y.eq(b.y) && this.z.eq(b.z); }
  ne(b) { return !this.eq(b); }
  toString() { return `[X: ${this.x}, Y: ${this.y}, Z: ${this.z}]`; }
}

// ------------------------------------------------------------------ Plane
export class Plane {
  // Plane(normal, d) | Plane(a, b, c, d) | Plane(normal, point) | Plane(p1, p2, p3)
  constructor(a = new Vector3(), b = 0, c, d) {
    if (a instanceof Plane) { this.normal = a.normal.copy(); this.d = a.d; return; }
    if (a instanceof Vector3 && b instanceof Vector3 && c instanceof Vector3) {
      this.normal = a.sub(c).cross(a.sub(b)).normalized();
      this.d = this.normal.dot(a);
      return;
    }
    if (a instanceof Vector3 && b instanceof Vector3) { this.normal = a.copy(); this.d = a.dot(b); return; }
    if (a instanceof Vector3) { this.normal = a.copy(); this.d = +b; return; }
    this.normal = new Vector3(a, b, c); this.d = +d;
  }
  copy() { return new Plane(this); }
  get x() { return this.normal.x; }
  get y() { return this.normal.y; }
  get z() { return this.normal.z; }
  normalized() {
    const l = this.normal.length();
    if (l === 0) return new Plane(new Vector3(), 0);
    return new Plane(this.normal.div(l), this.d / l);
  }
  distance_to(p) { return this.normal.dot(p) - this.d; }
  is_point_over(p) { return this.normal.dot(p) > this.d; }
  has_point(p, tol = CMP_EPSILON) { return Math.abs(this.distance_to(p)) <= tol; }
  project(p) { return p.sub(this.normal.mul(this.distance_to(p))); }
  get_center() { return this.normal.mul(this.d); }
  intersect_3(p1, p2) {
    const n0 = this.normal, n1 = p1.normal, n2 = p2.normal;
    const denom = n0.cross(n1).dot(n2);
    if (Math.abs(denom) < CMP_EPSILON) return null;
    return n1.cross(n2).mul(this.d).add(n2.cross(n0).mul(p1.d)).add(n0.cross(n1).mul(p2.d)).div(denom);
  }
  intersects_ray(from, dir) {
    const den = this.normal.dot(dir);
    if (Math.abs(den) < CMP_EPSILON) return null;
    const dist = (this.normal.dot(from) - this.d) / den;
    if (dist > CMP_EPSILON) return null;
    return from.sub(dir.mul(dist));
  }
  intersects_segment(a, b) {
    const seg = a.sub(b);
    const den = this.normal.dot(seg);
    if (Math.abs(den) < CMP_EPSILON) return null;
    const dist = (this.normal.dot(a) - this.d) / den;
    if (dist < -CMP_EPSILON || dist > 1 + CMP_EPSILON) return null;
    return a.sub(seg.mul(dist));
  }
  eq(p) { return p != null && this.normal.eq(p.normal) && this.d === p.d; }
  toString() { return `[N: ${this.normal}, D: ${ffloat(this.d)}]`; }
}

// ------------------------------------------------------------------ Transform3D
export class Transform3D {
  // Transform3D() | (transform) | (basis, origin) | (x, y, z, origin columns)
  constructor(a, b, c, d) {
    if (a instanceof Transform3D) { this.basis = a.basis.copy(); this.origin = a.origin.copy(); return; }
    if (a instanceof Basis) { this.basis = a.copy(); this.origin = b instanceof Vector3 ? b.copy() : new Vector3(); return; }
    if (a instanceof Vector3 && b instanceof Vector3 && c instanceof Vector3 && d instanceof Vector3) {
      this.basis = new Basis(a, b, c); this.origin = d.copy(); return;
    }
    this.basis = new Basis(); this.origin = new Vector3();
  }
  static get IDENTITY() { return new Transform3D(); }
  static get FLIP_X() { return new Transform3D(Basis.FLIP_X); }
  static get FLIP_Y() { return new Transform3D(Basis.FLIP_Y); }
  static get FLIP_Z() { return new Transform3D(Basis.FLIP_Z); }
  copy() { return new Transform3D(this); }
  /** Transform3D * Transform3D | Vector3 | AABB | Plane | float */
  mul(o) {
    if (o instanceof Vector3) return this.xform(o);
    if (o instanceof AABB) return this.xform_aabb(o);
    if (o instanceof Plane) return this.xform_plane(o);
    if (typeof o === 'number') return new Transform3D(this.basis.mul(o), this.origin.mul(o));
    return new Transform3D(this.basis.mul(o.basis), this.xform(o.origin));
  }
  xform(v) { return this.basis.xform(v).add(this.origin); }
  /** Vector3 * Transform3D in GDScript: transposed basis, so exact only for orthonormal bases. */
  xform_inv(v) { return this.basis.xform_inv(v.sub(this.origin)); }
  xform_aabb(a) {
    const mn = a.position, mx = a.position.add(a.size);
    const tmin = [this.origin.x, this.origin.y, this.origin.z], tmax = tmin.slice();
    const lo = [mn.x, mn.y, mn.z], hi = [mx.x, mx.y, mx.z];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const m = this.basis._r(i, j);
        const e = m * lo[j], f = m * hi[j];
        if (e < f) { tmin[i] += e; tmax[i] += f; } else { tmin[i] += f; tmax[i] += e; }
      }
    }
    return new AABB(new Vector3(tmin[0], tmin[1], tmin[2]), new Vector3(tmax[0] - tmin[0], tmax[1] - tmin[1], tmax[2] - tmin[2]));
  }
  xform_plane(p) {
    const bit = this.basis.inverse().transposed();
    const point = this.xform(p.normal.mul(p.d));
    const n = bit.xform(p.normal).normalized();
    return new Plane(n, n.dot(point));
  }
  affine_inverse() {
    const bi = this.basis.inverse();
    return new Transform3D(bi, bi.xform(this.origin.neg()));
  }
  inverse() {
    const bt = this.basis.transposed();
    return new Transform3D(bt, bt.xform(this.origin.neg()));
  }
  orthonormalized() { return new Transform3D(this.basis.orthonormalized(), this.origin); }
  orthogonalized() { return new Transform3D(this.basis.orthogonalized(), this.origin); }
  translated(v) { return new Transform3D(this.basis, this.origin.add(v)); }
  translated_local(v) { return new Transform3D(this.basis, this.origin.add(this.basis.xform(v))); }
  rotated(axis, angle) {
    const r = new Basis(axis, angle);
    return new Transform3D(r.mul(this.basis), r.xform(this.origin));
  }
  rotated_local(axis, angle) { return new Transform3D(this.basis.mul(new Basis(axis, angle)), this.origin); }
  scaled(s) { return new Transform3D(this.basis.scaled(s), this.origin.mul(s)); }
  scaled_local(s) { return new Transform3D(this.basis.scaled_local(s), this.origin); }
  looking_at(target, up = Vector3.UP, use_model_front = false) {
    return new Transform3D(Basis.looking_at(target.sub(this.origin), up, use_model_front), this.origin);
  }
  interpolate_with(t, w) {
    const ss = this.basis.get_scale(), sr = this.basis.get_rotation_quaternion();
    const ds = t.basis.get_scale(), dr = t.basis.get_rotation_quaternion();
    const b = new Basis(sr.slerp(dr, w).normalized()).scaled_local(ss.lerp(ds, w));
    return new Transform3D(b, this.origin.lerp(t.origin, w));
  }
  is_equal_approx(t) { return this.basis.is_equal_approx(t.basis) && this.origin.is_equal_approx(t.origin); }
  is_finite() { return this.basis.is_finite() && this.origin.is_finite(); }
  eq(t) { return t != null && this.basis.eq(t.basis) && this.origin.eq(t.origin); }
  ne(t) { return !this.eq(t); }
  toString() { return `[X: ${this.basis.x}, Y: ${this.basis.y}, Z: ${this.basis.z}, O: ${this.origin}]`; }
}

// ------------------------------------------------------------------ Projection
/** Godot's 4x4 projection (column-major `m`, same layout as THREE.Matrix4.elements). */
export class Projection {
  constructor(m = null) { this.m = m ? m.slice() : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
  copy() { return new Projection(this.m); }
  static get_fovy(fovx, aspect) {
    return (Math.atan(aspect * Math.tan(fovx * Math.PI / 180 * 0.5)) * 2) * 180 / Math.PI;
  }
  set_perspective(fovy, aspect, near, far, flip_fov = false) {
    if (flip_fov) fovy = Projection.get_fovy(fovy, 1 / aspect);
    const rad = fovy * Math.PI / 180 / 2;
    const dz = far - near, sine = Math.sin(rad);
    if (dz === 0 || sine === 0 || aspect === 0) return this;
    const cot = Math.cos(rad) / sine;
    const m = this.m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    m[0] = cot / aspect; m[5] = cot; m[10] = -(far + near) / dz; m[11] = -1; m[14] = -2 * near * far / dz; m[15] = 0;
    return this;
  }
  set_orthogonal_box(l, r, b, t, n, f) {
    const m = this.m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    m[0] = 2 / (r - l); m[12] = -((r + l) / (r - l));
    m[5] = 2 / (t - b); m[13] = -((t + b) / (t - b));
    m[10] = -2 / (f - n); m[14] = -((f + n) / (f - n));
    m[15] = 1;
    return this;
  }
  set_orthogonal(size, aspect, near, far, flip_fov = false) {
    if (!flip_fov) size *= aspect;
    return this.set_orthogonal_box(-size / 2, size / 2, -size / aspect / 2, size / aspect / 2, near, far);
  }
  set_frustum_box(l, r, b, t, near, far) {
    const x = 2 * near / (r - l), y = 2 * near / (t - b);
    const a = (r + l) / (r - l), bb = (t + b) / (t - b);
    const c = -(far + near) / (far - near), d = -2 * far * near / (far - near);
    this.m = [x, 0, 0, 0, 0, y, 0, 0, a, bb, c, -1, 0, 0, d, 0];
    return this;
  }
  set_frustum(size, aspect, offset, near, far, flip_fov = false) {
    if (!flip_fov) size *= aspect;
    return this.set_frustum_box(-size / 2 + offset.x, size / 2 + offset.x, -size / aspect / 2 + offset.y,
      size / aspect / 2 + offset.y, near, far);
  }
  /** M * (v, w) */
  xform4(x, y, z, w) {
    const m = this.m;
    return [m[0] * x + m[4] * y + m[8] * z + m[12] * w, m[1] * x + m[5] * y + m[9] * z + m[13] * w,
      m[2] * x + m[6] * y + m[10] * z + m[14] * w, m[3] * x + m[7] * y + m[11] * z + m[15] * w];
  }
  get_viewport_half_extents() {
    const m = this.m;
    const near = new Plane(m[3] + m[2], m[7] + m[6], m[11] + m[10], -m[15] - m[14]).normalized();
    const right = new Plane(m[3] - m[0], m[7] - m[4], m[11] - m[8], -m[15] + m[12]).normalized();
    const top = new Plane(m[3] - m[1], m[7] - m[5], m[11] - m[9], -m[15] + m[13]).normalized();
    const r = near.intersect_3(right, top) || new Vector3();
    return new Vector2(r.x, r.y);
  }
  /** Six planes (near, far, left, top, right, bottom) in world space. */
  get_projection_planes(xf) {
    const m = this.m;
    const mk = (a, b, c, d) => {
      const p = new Plane(-a, -b, -c, d).normalized();
      return xf.xform_plane(p);
    };
    return [
      mk(m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]),
      mk(m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]),
      mk(m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]),
      mk(m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]),
      mk(m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]),
      mk(m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]),
    ];
  }
  inverse() {
    const a = this.m, inv = new Array(16);
    inv[0] = a[5] * a[10] * a[15] - a[5] * a[11] * a[14] - a[9] * a[6] * a[15] + a[9] * a[7] * a[14] + a[13] * a[6] * a[11] - a[13] * a[7] * a[10];
    inv[4] = -a[4] * a[10] * a[15] + a[4] * a[11] * a[14] + a[8] * a[6] * a[15] - a[8] * a[7] * a[14] - a[12] * a[6] * a[11] + a[12] * a[7] * a[10];
    inv[8] = a[4] * a[9] * a[15] - a[4] * a[11] * a[13] - a[8] * a[5] * a[15] + a[8] * a[7] * a[13] + a[12] * a[5] * a[11] - a[12] * a[7] * a[9];
    inv[12] = -a[4] * a[9] * a[14] + a[4] * a[10] * a[13] + a[8] * a[5] * a[14] - a[8] * a[6] * a[13] - a[12] * a[5] * a[10] + a[12] * a[6] * a[9];
    inv[1] = -a[1] * a[10] * a[15] + a[1] * a[11] * a[14] + a[9] * a[2] * a[15] - a[9] * a[3] * a[14] - a[13] * a[2] * a[11] + a[13] * a[3] * a[10];
    inv[5] = a[0] * a[10] * a[15] - a[0] * a[11] * a[14] - a[8] * a[2] * a[15] + a[8] * a[3] * a[14] + a[12] * a[2] * a[11] - a[12] * a[3] * a[10];
    inv[9] = -a[0] * a[9] * a[15] + a[0] * a[11] * a[13] + a[8] * a[1] * a[15] - a[8] * a[3] * a[13] - a[12] * a[1] * a[11] + a[12] * a[3] * a[9];
    inv[13] = a[0] * a[9] * a[14] - a[0] * a[10] * a[13] - a[8] * a[1] * a[14] + a[8] * a[2] * a[13] + a[12] * a[1] * a[10] - a[12] * a[2] * a[9];
    inv[2] = a[1] * a[6] * a[15] - a[1] * a[7] * a[14] - a[5] * a[2] * a[15] + a[5] * a[3] * a[14] + a[13] * a[2] * a[7] - a[13] * a[3] * a[6];
    inv[6] = -a[0] * a[6] * a[15] + a[0] * a[7] * a[14] + a[4] * a[2] * a[15] - a[4] * a[3] * a[14] - a[12] * a[2] * a[7] + a[12] * a[3] * a[6];
    inv[10] = a[0] * a[5] * a[15] - a[0] * a[7] * a[13] - a[4] * a[1] * a[15] + a[4] * a[3] * a[13] + a[12] * a[1] * a[7] - a[12] * a[3] * a[5];
    inv[14] = -a[0] * a[5] * a[14] + a[0] * a[6] * a[13] + a[4] * a[1] * a[14] - a[4] * a[2] * a[13] - a[12] * a[1] * a[6] + a[12] * a[2] * a[5];
    inv[3] = -a[1] * a[6] * a[11] + a[1] * a[7] * a[10] + a[5] * a[2] * a[11] - a[5] * a[3] * a[10] - a[9] * a[2] * a[7] + a[9] * a[3] * a[6];
    inv[7] = a[0] * a[6] * a[11] - a[0] * a[7] * a[10] - a[4] * a[2] * a[11] + a[4] * a[3] * a[10] + a[8] * a[2] * a[7] - a[8] * a[3] * a[6];
    inv[11] = -a[0] * a[5] * a[11] + a[0] * a[7] * a[9] + a[4] * a[1] * a[11] - a[4] * a[3] * a[9] - a[8] * a[1] * a[7] + a[8] * a[3] * a[5];
    inv[15] = a[0] * a[5] * a[10] - a[0] * a[6] * a[9] - a[4] * a[1] * a[10] + a[4] * a[2] * a[9] + a[8] * a[1] * a[6] - a[8] * a[2] * a[5];
    let det = a[0] * inv[0] + a[1] * inv[4] + a[2] * inv[8] + a[3] * inv[12];
    det = det === 0 ? 0 : 1 / det;
    return new Projection(inv.map(v => v * det));
  }
}

/** AABB helpers the 3D layer needs beyond math.js (kept here, not on the core class). */
export function aabb_from_points(pts) {
  if (!pts.length) return new AABB();
  let mn = pts[0].copy(), mx = pts[0].copy();
  for (const p of pts) { mn = mn.min(p); mx = mx.max(p); }
  return new AABB(mn, mx.sub(mn));
}
