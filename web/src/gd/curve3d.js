// Curve3D with Godot 4.7's baking (curve.cpp): even-length tessellation by
// recursive bisection to bake_interval (max 10 stages), cumulative distances,
// sample_baked() linear or cubic between baked points.
import { Resource, push_error } from './object.js';
import { Vector3 } from './math.js';
import { Basis, Transform3D } from './transform.js';

function bezier(a, c1, c2, b, t) {
  const omt = 1 - t, omt2 = omt * omt, omt3 = omt2 * omt, t2 = t * t, t3 = t2 * t;
  return a.mul(omt3).add(c1.mul(omt2 * t * 3)).add(c2.mul(omt * t2 * 3)).add(b.mul(t3));
}
function cubic1(from, to, pre, post, w) {
  return 0.5 * ((from * 2) + (-pre + to) * w + (2 * pre - 5 * from + 4 * to - post) * (w * w) + (-pre + 3 * from - 3 * to + post) * (w * w * w));
}
function cubic3(a, b, pre, post, w) {
  return new Vector3(cubic1(a.x, b.x, pre.x, post.x, w), cubic1(a.y, b.y, pre.y, post.y, w), cubic1(a.z, b.z, pre.z, post.z, w));
}

export class Curve3D extends Resource {
  constructor() {
    super();
    this.add_signals('changed');
    this._points = [];
    this._bake_interval = 0.2;
    this.up_vector_enabled = true;
    this.closed = false;
    this.__rdirty = true;
    this._bp = [];
    this._bd = [];
    this._bt = [];
    this._len = 0;
  }
  get bake_interval() { return this._bake_interval; }
  set bake_interval(v) { this._bake_interval = v; this._touch(); }
  get point_count() { return this._points.length; }
  set point_count(n) {
    while (this._points.length > n) this._points.pop();
    while (this._points.length < n) this._points.push({ position: new Vector3(), in: new Vector3(), out: new Vector3(), tilt: 0 });
    this._touch();
  }
  _touch() { this.__rdirty = true; this.changed.emit(); }
  get_point_count() { return this._points.length; }
  add_point(position, in_ = Vector3.ZERO, out = Vector3.ZERO, index = -1) {
    const p = { position: position.copy(), in: in_.copy(), out: out.copy(), tilt: 0 };
    if (index >= 0 && index < this._points.length) this._points.splice(index, 0, p); else this._points.push(p);
    this._touch();
  }
  remove_point(i) { if (i >= 0 && i < this._points.length) { this._points.splice(i, 1); this._touch(); } }
  clear_points() { this._points = []; this._touch(); }
  set_point_position(i, v) { if (this._points[i]) { this._points[i].position = v.copy(); this._touch(); } }
  get_point_position(i) { return this._points[i] ? this._points[i].position.copy() : new Vector3(); }
  set_point_in(i, v) { if (this._points[i]) { this._points[i].in = v.copy(); this._touch(); } }
  get_point_in(i) { return this._points[i] ? this._points[i].in.copy() : new Vector3(); }
  set_point_out(i, v) { if (this._points[i]) { this._points[i].out = v.copy(); this._touch(); } }
  get_point_out(i) { return this._points[i] ? this._points[i].out.copy() : new Vector3(); }
  set_point_tilt(i, t) { if (this._points[i]) { this._points[i].tilt = t; this._touch(); } }
  get_point_tilt(i) { return this._points[i] ? this._points[i].tilt : 0; }
  sample(idx, t) {
    const pc = this._points.length;
    if (pc === 0) { push_error('No points in Curve3D.'); return new Vector3(); }
    if (idx >= pc - 1) return this._points[pc - 1].position.copy();
    if (idx < 0) return this._points[0].position.copy();
    const a = this._points[idx], b = this._points[idx + 1];
    return bezier(a.position, a.position.add(a.out), b.position.add(b.in), b.position, t);
  }
  samplef(fofs) { const i = Math.floor(fofs); return this.sample(i, fofs - i); }
  _segment_even(acc, begin, end, a, out, b, in_, depth, max_depth, len) {
    const beg = bezier(a, a.add(out), b.add(in_), b, begin);
    const e = bezier(a, a.add(out), b.add(in_), b, end);
    if (beg.distance_to(e) > len && depth < max_depth) {
      const mp = (begin + end) * 0.5;
      acc.push([mp, bezier(a, a.add(out), b.add(in_), b, mp)]);
      this._segment_even(acc, begin, mp, a, out, b, in_, depth + 1, max_depth, len);
      this._segment_even(acc, mp, end, a, out, b, in_, depth + 1, max_depth, len);
    }
  }
  _segment_tol(acc, begin, end, a, out, b, in_, depth, max_depth, tol) {
    const mp = begin + (end - begin) * 0.5;
    const beg = bezier(a, a.add(out), b.add(in_), b, begin);
    const mid = bezier(a, a.add(out), b.add(in_), b, mp);
    const e = bezier(a, a.add(out), b.add(in_), b, end);
    const na = mid.sub(beg).normalized(), nb = e.sub(mid).normalized();
    if (na.dot(nb) < Math.cos(tol * Math.PI / 180)) acc.push([mp, mid]);
    if (depth < max_depth) {
      this._segment_tol(acc, begin, mp, a, out, b, in_, depth + 1, max_depth, tol);
      this._segment_tol(acc, mp, end, a, out, b, in_, depth + 1, max_depth, tol);
    }
  }
  _assemble(mids) {
    const P = this._points;
    const out = [P[0].position.copy()], tilts = [P[0].tilt];
    for (let i = 0; i < P.length - 1; i++) {
      mids[i].sort((x, y) => x[0] - y[0]);
      for (const [t, p] of mids[i]) { out.push(p); tilts.push(P[i].tilt + (P[i + 1].tilt - P[i].tilt) * t); }
      out.push(P[i + 1].position.copy()); tilts.push(P[i + 1].tilt);
    }
    return [out, tilts];
  }
  _bake() {
    if (!this.__rdirty) return;
    this.__rdirty = false;
    this._len = 0;
    const P = this._points;
    if (!P.length) { this._bp = []; this._bd = []; this._bt = []; return; }
    if (P.length === 1) { this._bp = [P[0].position.copy()]; this._bd = [0]; this._bt = [P[0].tilt]; return; }
    const mids = [];
    for (let i = 0; i < P.length - 1; i++) {
      const acc = [];
      this._segment_even(acc, 0, 1, P[i].position, P[i].out, P[i + 1].position, P[i + 1].in, 0, 10, this._bake_interval);
      mids.push(acc);
    }
    const [bp, bt] = this._assemble(mids);
    const bd = [0];
    for (let i = 0; i < bp.length - 1; i++) bd.push(bd[i] + bp[i].distance_to(bp[i + 1]));
    this._bp = bp; this._bt = bt; this._bd = bd;
    this._len = bd[bd.length - 1];
  }
  get_baked_length() { this._bake(); return this._len; }
  get_baked_points() { this._bake(); return this._bp.map(p => p.copy()); }
  get_baked_tilts() { this._bake(); return this._bt.slice(); }
  get_baked_up_vectors() { this._bake(); return this._bp.map(() => new Vector3(0, 1, 0)); }
  _interval(offset) {
    const pc = this._bp.length;
    offset = Math.max(0, Math.min(offset, this._len));
    let start = 0, end = pc, idx = (end + start) >> 1;
    while (start < idx) {
      if (offset <= this._bd[idx]) end = idx; else start = idx;
      idx = (end + start) >> 1;
    }
    const ob = this._bd[idx], oe = this._bd[idx + 1];
    const iv = oe - ob;
    return { idx, frac: iv < 1.1920929e-7 ? 0.5 : (offset - ob) / iv };
  }
  _sample(iv, cubic) {
    const r = this._bp, pc = r.length, idx = iv.idx, frac = iv.frac;
    if (cubic) {
      const pre = idx > 0 ? r[idx - 1] : r[idx];
      const post = idx < pc - 2 ? r[idx + 2] : r[idx + 1];
      return cubic3(r[idx], r[idx + 1], pre, post, frac);
    }
    return r[idx].lerp(r[idx + 1], frac);
  }
  sample_baked(offset = 0, cubic = false) {
    this._bake();
    const pc = this._bp.length;
    if (pc === 0) { push_error('No points in Curve3D.'); return new Vector3(); }
    if (pc === 1) return this._bp[0].copy();
    return this._sample(this._interval(offset), cubic);
  }
  sample_baked_up_vector(__roffset, _apply_tilt = false) { return new Vector3(0, 1, 0); }
  sample_baked_with_rotation(offset = 0, cubic = false, _apply_tilt = false) {
    this._bake();
    const pc = this._bp.length;
    if (pc === 0) return new Transform3D();
    if (pc === 1) return new Transform3D(new Basis(), this._bp[0]);
    const iv = this._interval(offset);
    const pos = this._sample(iv, cubic);
    const fwd = this._bp[iv.idx + 1].sub(this._bp[iv.idx]);
    if (fwd.is_zero_approx()) return new Transform3D(new Basis(), pos);
    const up = Math.abs(fwd.normalized().y) > 0.999 ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0);
    return new Transform3D(Basis.looking_at(fwd, up), pos);
  }
  get_closest_offset(to) {
    this._bake();
    const r = this._bp, d = this._bd, pc = r.length;
    if (pc === 0) { push_error('No points in Curve3D.'); return 0; }
    if (pc === 1) return 0;
    let nearest = 0, nd = -1;
    for (let i = 0; i < pc - 1; i++) {
      const iv = d[i + 1] - d[i];
      const dir = r[i + 1].sub(r[i]).div(iv);
      const t = Math.max(0, Math.min(to.sub(r[i]).dot(dir), iv));
      const proj = r[i].add(dir.mul(t));
      const dist = proj.distance_squared_to(to);
      if (nd < 0 || dist < nd) { nearest = d[i] + t; nd = dist; }
    }
    return nearest;
  }
  get_closest_point(to) {
    this._bake();
    const r = this._bp, d = this._bd, pc = r.length;
    if (pc === 0) return new Vector3();
    if (pc === 1) return r[0].copy();
    let best = r[0].copy(), nd = -1;
    for (let i = 0; i < pc - 1; i++) {
      const iv = d[i + 1] - d[i];
      const dir = r[i + 1].sub(r[i]).div(iv);
      const t = Math.max(0, Math.min(to.sub(r[i]).dot(dir), iv));
      const proj = r[i].add(dir.mul(t));
      const dist = proj.distance_squared_to(to);
      if (nd < 0 || dist < nd) { best = proj; nd = dist; }
    }
    return best;
  }
  tessellate(max_stages = 5, tolerance_degrees = 4) {
    const P = this._points;
    if (!P.length) return [];
    const mids = [];
    for (let i = 0; i < P.length - 1; i++) {
      const acc = [];
      this._segment_tol(acc, 0, 1, P[i].position, P[i].out, P[i + 1].position, P[i + 1].in, 0, max_stages, tolerance_degrees);
      mids.push(acc);
    }
    return this._assemble(mids)[0];
  }
  tessellate_even_length(max_stages = 5, length = 0.2) {
    const P = this._points;
    if (P.length < 2) return P.map(p => p.position.copy());
    const mids = [];
    for (let i = 0; i < P.length - 1; i++) {
      const acc = [];
      this._segment_even(acc, 0, 1, P[i].position, P[i].out, P[i + 1].position, P[i + 1].in, 0, max_stages, length);
      mids.push(acc);
    }
    return this._assemble(mids)[0];
  }
}
