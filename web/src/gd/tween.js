// Godot 4 Tween, stepped the way scene/animation/tween.cpp steps it.
import { GObject, Signal, is_instance_valid, push_error, report_error } from './object.js';
import { Vector2, Vector3, Rect2 } from './math.js';
import { Color } from './color.js';

export const TRANS_LINEAR = 0, TRANS_SINE = 1, TRANS_QUINT = 2, TRANS_QUART = 3, TRANS_QUAD = 4,
  TRANS_EXPO = 5, TRANS_ELASTIC = 6, TRANS_CUBIC = 7, TRANS_CIRC = 8, TRANS_BOUNCE = 9, TRANS_BACK = 10,
  TRANS_SPRING = 11;
export const EASE_IN = 0, EASE_OUT = 1, EASE_IN_OUT = 2, EASE_OUT_IN = 3;
export const TWEEN_PROCESS_PHYSICS = 0, TWEEN_PROCESS_IDLE = 1;
export const TWEEN_PAUSE_BOUND = 0, TWEEN_PAUSE_STOP = 1, TWEEN_PAUSE_PROCESS = 2;

// ------------------------------------------------------------------ easing (Penner, as in Godot)
const linear = (t, b, c, d) => c * t / d + b;
const sine = {
  in: (t, b, c, d) => -c * Math.cos(t / d * (Math.PI / 2)) + c + b,
  out: (t, b, c, d) => c * Math.sin(t / d * (Math.PI / 2)) + b,
  in_out: (t, b, c, d) => -c / 2 * (Math.cos(Math.PI * t / d) - 1) + b,
};
const quint = {
  in: (t, b, c, d) => c * Math.pow(t / d, 5) + b,
  out: (t, b, c, d) => c * (Math.pow(t / d - 1, 5) + 1) + b,
  in_out: (t, b, c, d) => { t /= d / 2; if (t < 1) return c / 2 * Math.pow(t, 5) + b; t -= 2; return c / 2 * (Math.pow(t, 5) + 2) + b; },
};
const quart = {
  in: (t, b, c, d) => c * Math.pow(t / d, 4) + b,
  out: (t, b, c, d) => -c * (Math.pow(t / d - 1, 4) - 1) + b,
  in_out: (t, b, c, d) => { t /= d / 2; if (t < 1) return c / 2 * Math.pow(t, 4) + b; t -= 2; return -c / 2 * (Math.pow(t, 4) - 2) + b; },
};
const quad = {
  in: (t, b, c, d) => c * Math.pow(t / d, 2) + b,
  out: (t, b, c, d) => { t /= d; return -c * t * (t - 2) + b; },
  in_out: (t, b, c, d) => { t /= d / 2; if (t < 1) return c / 2 * t * t + b; return -c / 2 * ((t - 1) * (t - 3) - 1) + b; },
};
const expo = {
  in: (t, b, c, d) => (t === 0 ? b : c * Math.pow(2, 10 * (t / d - 1)) + b - c * 0.001),
  out: (t, b, c, d) => (t === d ? b + c : c * 1.001 * (-Math.pow(2, -10 * t / d) + 1) + b),
  in_out: (t, b, c, d) => {
    if (t === 0) return b;
    if (t === d) return b + c;
    t /= d / 2;
    if (t < 1) return c / 2 * Math.pow(2, 10 * (t - 1)) + b - c * 0.0005;
    return c / 2 * 1.0005 * (-Math.pow(2, -10 * (t - 1)) + 2) + b;
  },
};
const elastic = {
  in: (t, b, c, d) => {
    if (t === 0) return b;
    t /= d;
    if (t === 1) return b + c;
    t -= 1;
    const p = d * 0.3, a = c, s = p / 4;
    const post = a * Math.pow(2, 10 * t);
    return -(post * Math.sin((t * d - s) * (2 * Math.PI) / p)) + b;
  },
  out: (t, b, c, d) => {
    if (t === 0) return b;
    t /= d;
    if (t === 1) return b + c;
    const p = d * 0.3, a = c, s = p / 4;
    return a * Math.pow(2, -10 * t) * Math.sin((t * d - s) * (2 * Math.PI) / p) + c + b;
  },
  in_out: (t, b, c, d) => {
    if (t === 0) return b;
    t /= d / 2;
    if (t === 2) return b + c;
    const p = d * (0.3 * 1.5), a = c, s = p / 4;
    if (t < 1) {
      t -= 1;
      const post = a * Math.pow(2, 10 * t);
      return -0.5 * (post * Math.sin((t * d - s) * (2 * Math.PI) / p)) + b;
    }
    t -= 1;
    const post = a * Math.pow(2, -10 * t);
    return post * Math.sin((t * d - s) * (2 * Math.PI) / p) * 0.5 + c + b;
  },
};
const cubic = {
  in: (t, b, c, d) => c * Math.pow(t / d, 3) + b,
  out: (t, b, c, d) => c * (Math.pow(t / d - 1, 3) + 1) + b,
  in_out: (t, b, c, d) => { t /= d / 2; if (t < 1) return c / 2 * t * t * t + b; t -= 2; return c / 2 * (t * t * t + 2) + b; },
};
const circ = {
  in: (t, b, c, d) => { t /= d; return -c * (Math.sqrt(1 - t * t) - 1) + b; },
  out: (t, b, c, d) => { t = t / d - 1; return c * Math.sqrt(1 - t * t) + b; },
  in_out: (t, b, c, d) => {
    t /= d / 2;
    if (t < 1) return -c / 2 * (Math.sqrt(1 - t * t) - 1) + b;
    t -= 2;
    return c / 2 * (Math.sqrt(1 - t * t) + 1) + b;
  },
};
const bounce_out = (t, b, c, d) => {
  t /= d;
  if (t < 1 / 2.75) return c * (7.5625 * t * t) + b;
  if (t < 2 / 2.75) { t -= 1.5 / 2.75; return c * (7.5625 * t * t + 0.75) + b; }
  if (t < 2.5 / 2.75) { t -= 2.25 / 2.75; return c * (7.5625 * t * t + 0.9375) + b; }
  t -= 2.625 / 2.75;
  return c * (7.5625 * t * t + 0.984375) + b;
};
const bounce_in = (t, b, c, d) => c - bounce_out(d - t, 0, c, d) + b;
const bounce = {
  in: bounce_in,
  out: bounce_out,
  in_out: (t, b, c, d) => (t < d / 2 ? bounce_in(t * 2, b, c / 2, d) : bounce_out(t * 2 - d, b + c / 2, c / 2, d)),
};
const back = {
  in: (t, b, c, d) => { const s = 1.70158; t /= d; return c * t * t * ((s + 1) * t - s) + b; },
  out: (t, b, c, d) => { const s = 1.70158; t = t / d - 1; return c * (t * t * ((s + 1) * t + s) + 1) + b; },
  in_out: (t, b, c, d) => {
    const s = 1.70158 * 1.525;
    t /= d / 2;
    if (t < 1) return c / 2 * (t * t * ((s + 1) * t - s)) + b;
    t -= 2;
    return c / 2 * (t * t * ((s + 1) * t + s) + 2) + b;
  },
};
const spring_out = (t, b, c, d) => {
  t /= d;
  const s = 1 - t;
  t = (Math.sin(t * Math.PI * (0.2 + 2.5 * t * t * t)) * Math.pow(s, 2.2) + t) * (1 + 1.2 * s);
  return c * t + b;
};
const spring_in = (t, b, c, d) => c - spring_out(d - t, 0, c, d) + b;
const spring = {
  in: spring_in,
  out: spring_out,
  in_out: (t, b, c, d) => (t < d / 2 ? spring_in(t * 2, b, c / 2, d) : spring_out(t * 2 - d, b + c / 2, c / 2, d)),
};
const TABLE = [null, sine, quint, quart, quad, expo, elastic, cubic, circ, bounce, back, spring];

export function run_equation(trans, ease, t, b, c, d) {
  if (trans === TRANS_LINEAR || !TABLE[trans]) return linear(t, b, c, d);
  const f = TABLE[trans];
  switch (ease) {
    case EASE_IN: return f.in(t, b, c, d);
    case EASE_OUT: return f.out(t, b, c, d);
    case EASE_IN_OUT: return f.in_out(t, b, c, d);
    case EASE_OUT_IN:
      if (t < d / 2) return f.out(t * 2, b, c / 2, d);
      return f.in(t * 2 - d, b + c / 2, c / 2, d);
  }
  return linear(t, b, c, d);
}

// ------------------------------------------------------------------ variant maths
export function vadd(a, b) {
  if (typeof a === 'number') return a + b;
  if (a instanceof Rect2) return new Rect2(a.position.add(b.position), a.size.add(b.size));
  if (a && typeof a.add === 'function') return a.add(b);
  return b;
}
export function vsub(a, b) {
  if (typeof a === 'number') return a - b;
  if (a instanceof Rect2) return new Rect2(a.position.sub(b.position), a.size.sub(b.size));
  if (a && typeof a.sub === 'function') return a.sub(b);
  return a;
}
/** a + d * w (extrapolates past 0..1 for BACK / ELASTIC overshoot). */
function vinterp(a, d, w) {
  if (typeof a === 'number') return a + d * w;
  if (a instanceof Vector2) return new Vector2(a.x + d.x * w, a.y + d.y * w);
  if (a instanceof Vector3) return new Vector3(a.x + d.x * w, a.y + d.y * w, a.z + d.z * w);
  if (a instanceof Color) return new Color(a.r + d.r * w, a.g + d.g * w, a.b + d.b * w, a.a + d.a * w);
  if (a instanceof Rect2) return new Rect2(a.position.add(d.position.mul(w)), a.size.add(d.size.mul(w)));
  if (typeof a === 'boolean') return w >= 0.5 ? !a : a;
  return w >= 1 ? vadd(a, d) : a;
}
const vcopy = (v) => (v && typeof v.copy === 'function' ? v.copy() : v);

export function interpolate_value(initial, delta, elapsed, duration, trans, ease) {
  if (duration <= 0) return vadd(initial, delta);
  const w = run_equation(trans, ease, Math.min(elapsed, duration), 0, 1, duration);
  return vinterp(initial, delta, w);
}

// ------------------------------------------------------------------ tweeners
class Tweener extends GObject {
  constructor() {
    super();
    this.add_signals('finished');
    this.tween = null;
    this.elapsed = 0;
    this.done = false;
    this.delay = 0;
  }
  set_delay(d) { this.delay = d; return this; }
  start() { this.elapsed = 0; this.done = false; }
  _finish() { this.done = true; this.finished.emit(); }
}

export class PropertyTweener extends Tweener {
  constructor(target, prop, final, duration) {
    super();
    this.target = target;
    this.prop = String(prop);
    this.final_val = vcopy(final);
    this.base_final = vcopy(final);
    this.duration = duration;
    this.trans = null;
    this.ease = null;
    this.has_from = false;
    this.relative = false;
    this.continue_delayed = true;
    this.initial = null;
    this.delta_val = null;
    this.custom = null;
  }
  from(v) { this.initial = vcopy(v); this.has_from = true; this.continue_delayed = false; this._prep(); return this; }
  from_current() { this.initial = vcopy(read_prop(this.target, this.prop)); this.has_from = true; this.continue_delayed = false; this._prep(); return this; }
  as_relative() { this.relative = true; return this; }
  set_trans(t) { this.trans = t; return this; }
  set_ease(e) { this.ease = e; return this; }
  set_custom_interpolator(fn) { this.custom = fn; return this; }
  _prep() {
    if (this.relative) this.final_val = vadd(this.initial, this.base_final);
    this.delta_val = vsub(this.final_val, this.initial);
  }
  start() {
    super.start();
    if (!this.has_from && !(this.continue_delayed && this.delay > 0)) {
      this.initial = vcopy(read_prop(this.target, this.prop));
    }
    if (this.initial !== null) this._prep();
  }
  step(rd) {
    if (this.done) return [false, rd];
    if (!is_instance_valid(this.target)) { this._finish(); return [false, rd]; }
    this.elapsed += rd;
    if (this.elapsed < this.delay) return [true, 0];
    if (this.continue_delayed && this.delay > 0 && !this.has_from) {
      this.initial = vcopy(read_prop(this.target, this.prop));
      this._prep();
      this.continue_delayed = false;
    }
    const time = Math.min(this.elapsed - this.delay, this.duration);
    const trans = this.trans ?? this.tween.default_trans;
    const ease = this.ease ?? this.tween.default_ease;
    if (time < this.duration) {
      let v;
      if (this.custom) {
        const w = this.custom(time / this.duration);
        v = vinterp(this.initial, this.delta_val, w);
      } else v = interpolate_value(this.initial, this.delta_val, time, this.duration, trans, ease);
      write_prop(this.target, this.prop, v);
      return [true, 0];
    }
    write_prop(this.target, this.prop, vcopy(this.final_val));
    const left = this.elapsed - this.delay - this.duration;
    this._finish();
    return [false, left];
  }
}

export class IntervalTweener extends Tweener {
  constructor(d) { super(); this.duration = d; }
  step(rd) {
    if (this.done) return [false, rd];
    this.elapsed += rd;
    if (this.elapsed < this.duration) return [true, 0];
    const left = this.elapsed - this.duration;
    this._finish();
    return [false, left];
  }
}

export class CallbackTweener extends Tweener {
  constructor(fn) { super(); this.fn = fn; }
  step(rd) {
    if (this.done) return [false, rd];
    if (this.fn && this.fn.__obj && !is_instance_valid(this.fn.__obj)) { this._finish(); return [false, rd]; }
    this.elapsed += rd;
    if (this.elapsed < this.delay) return [true, 0];
    try { if (this.fn) this.fn(); } catch (e) { report_error(e); }
    const left = this.elapsed - this.delay;
    this._finish();
    return [false, left];
  }
}

export class MethodTweener extends Tweener {
  constructor(fn, from, to, duration) {
    super();
    this.fn = fn;
    this.from_v = vcopy(from);
    this.to_v = vcopy(to);
    this.delta_val = vsub(to, from);
    this.duration = duration;
    this.trans = null;
    this.ease = null;
  }
  set_trans(t) { this.trans = t; return this; }
  set_ease(e) { this.ease = e; return this; }
  step(rd) {
    if (this.done) return [false, rd];
    if (this.fn && this.fn.__obj && !is_instance_valid(this.fn.__obj)) { this._finish(); return [false, rd]; }
    this.elapsed += rd;
    if (this.elapsed < this.delay) return [true, 0];
    const time = Math.min(this.elapsed - this.delay, this.duration);
    const trans = this.trans ?? this.tween.default_trans;
    const ease = this.ease ?? this.tween.default_ease;
    if (time < this.duration) {
      const v = interpolate_value(this.from_v, this.delta_val, time, this.duration, trans, ease);
      try { this.fn(v); } catch (e) { report_error(e); }
      return [true, 0];
    }
    try { this.fn(vcopy(this.to_v)); } catch (e) { report_error(e); }
    const left = this.elapsed - this.delay - this.duration;
    this._finish();
    return [false, left];
  }
}

function read_prop(obj, prop) {
  if (prop.includes(':')) return obj.get_indexed ? obj.get_indexed(prop) : null;
  return obj[prop];
}
function write_prop(obj, prop, v) {
  if (prop.includes(':')) obj.set_indexed(prop, v);
  else obj[prop] = v;
}

// ------------------------------------------------------------------ Tween
export class Tween extends GObject {
  static TRANS_LINEAR = TRANS_LINEAR; static TRANS_SINE = TRANS_SINE; static TRANS_QUINT = TRANS_QUINT;
  static TRANS_QUART = TRANS_QUART; static TRANS_QUAD = TRANS_QUAD; static TRANS_EXPO = TRANS_EXPO;
  static TRANS_ELASTIC = TRANS_ELASTIC; static TRANS_CUBIC = TRANS_CUBIC; static TRANS_CIRC = TRANS_CIRC;
  static TRANS_BOUNCE = TRANS_BOUNCE; static TRANS_BACK = TRANS_BACK; static TRANS_SPRING = TRANS_SPRING;
  static EASE_IN = EASE_IN; static EASE_OUT = EASE_OUT; static EASE_IN_OUT = EASE_IN_OUT; static EASE_OUT_IN = EASE_OUT_IN;
  static TWEEN_PROCESS_PHYSICS = 0; static TWEEN_PROCESS_IDLE = 1;
  static TWEEN_PAUSE_BOUND = 0; static TWEEN_PAUSE_STOP = 1; static TWEEN_PAUSE_PROCESS = 2;
  static interpolate_value = interpolate_value;

  constructor(tree = null) {
    super();
    this.add_signals('finished', 'step_finished', 'loop_finished');
    this.steps = [];
    this.current_step = -1;
    this.parallel_enabled = false;
    this.default_parallel = false;
    this.default_trans = TRANS_LINEAR;
    this.default_ease = EASE_IN_OUT;
    this.loops = 1;
    this.loops_done = 0;
    this.speed_scale = 1;
    this.ignore_time_scale = false;
    this.process_mode = TWEEN_PROCESS_IDLE;
    this.pause_mode = TWEEN_PAUSE_BOUND;
    this.running = true;
    this.started = false;
    this.dead = false;
    this.valid = true;   // Godot: stays true after finishing until the tree drops the tween
    this.bound = null;
    this.total_time = 0;
    if (tree) tree._add_tween(this);
  }
  _append(tw) {
    if (this.dead) { push_error('Tween: append to a dead tween'); return tw; }
    tw.tween = this;
    if (this.parallel_enabled) this.current_step = Math.max(this.current_step, 0);
    else this.current_step++;
    this.parallel_enabled = this.default_parallel;
    while (this.steps.length <= this.current_step) this.steps.push([]);
    this.steps[this.current_step].push(tw);
    return tw;
  }
  tween_property(obj, prop, final, duration) { return this._append(new PropertyTweener(obj, prop, final, duration)); }
  tween_interval(d) { return this._append(new IntervalTweener(d)); }
  tween_callback(fn) { return this._append(new CallbackTweener(fn)); }
  tween_method(fn, from, to, duration) { return this._append(new MethodTweener(fn, from, to, duration)); }
  tween_subtween() { push_error('tween_subtween not supported'); return null; }
  set_parallel(p = true) { this.default_parallel = p; this.parallel_enabled = p; return this; }
  parallel() { this.parallel_enabled = true; return this; }
  chain() { this.parallel_enabled = false; return this; }
  set_loops(n = 0) { this.loops = n; return this; }
  get_loops_left() { return this.loops <= 0 ? -1 : this.loops - this.loops_done; }
  set_speed_scale(s) { this.speed_scale = s; return this; }
  set_trans(t) { this.default_trans = t; return this; }
  set_ease(e) { this.default_ease = e; return this; }
  set_ignore_time_scale(b = true) { this.ignore_time_scale = b; return this; }
  set_process_mode(m) { this.process_mode = m; return this; }
  set_pause_mode(m) { this.pause_mode = m; return this; }
  bind_node(n) { this.bound = n; return this; }
  is_valid() { return this.valid; }
  is_running() { return this.running && !this.dead; }
  get_total_elapsed_time() { return this.total_time; }
  kill() { this.running = false; this.dead = true; this.valid = false; }
  stop() { this.started = false; this.running = false; }
  pause() { this.running = false; }
  play() { this.running = true; }
  custom_step(delta) {
    const r = this.running;
    this.running = true;
    const ok = this.step(delta);
    this.running = r && ok && !this.dead;
    return ok;
  }
  _start_step() { for (const tw of this.steps[this.current_step]) tw.start(); }
  /** Returns false when the tween should be dropped. */
  step(delta) {
    if (this.dead) return false;
    if (this.bound) {
      if (!is_instance_valid(this.bound)) { this.kill(); return false; }
      if (!this.bound.is_inside_tree()) return true;
      if (this.pause_mode === TWEEN_PAUSE_BOUND && !this.bound.can_process()) return true;
    }
    if (!this.running) return true;
    if (!this.started) {
      if (!this.steps.length) { push_error('Tween started with no Tweeners.'); this.kill(); return false; }
      this.current_step = 0;
      this.loops_done = 0;
      this.total_time = 0;
      this._start_step();
      this.started = true;
    }
    let rem = delta * this.speed_scale;
    this.total_time += rem;
    let guard = 0;
    while (rem > 0 && this.running && !this.dead) {
      let step_delta = rem;
      let active = false;
      for (const tw of this.steps[this.current_step]) {
        const [a, left] = tw.step(rem);
        active = a || active;
        step_delta = Math.min(left, step_delta);
      }
      rem = step_delta;
      if (!active) {
        this.step_finished.emit(this.current_step);
        this.current_step++;
        if (this.current_step === this.steps.length) {
          this.loops_done++;
          if (this.loops_done === this.loops) {
            this.running = false;
            this.dead = true;
            this.finished.emit();
            break;
          }
          this.loop_finished.emit(this.loops_done);
          this.current_step = 0;
          this._start_step();
          if (++guard > 1000) { push_error('Tween: infinite loop with zero-length steps'); this.kill(); break; }
        } else this._start_step();
      }
    }
    return !this.dead;
  }
}
