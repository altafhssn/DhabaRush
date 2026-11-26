// Object, Signal and Callable helpers (Godot semantics the game relies on).
//
// Callables are plain JS functions. Port rules:
//   self._on_x            -> this.cb("_on_x")      (cached bound method: same
//                                                    function every time, so
//                                                    disconnect / is_connected work)
//   Callable(obj, "m")    -> callable(obj, "m")
//   Callable()            -> null
//   cb.call(a, b)         -> cb(a, b)
//   cb.bind(x)            -> bindv(cb, x)          (GDScript appends bound args)
//   cb.unbind(n)          -> unbind(cb, n)
//   cb.call_deferred(a)   -> call_deferred(cb, a)
//   cb.is_valid()         -> callable_valid(cb)
//   await sig             -> await sig.wait()

export const OK = 0;
export const FAILED = 1;
export const ERR_INVALID_PARAMETER = 31;
export const PROPERTY_USAGE_NONE = 0, PROPERTY_USAGE_STORAGE = 2, PROPERTY_USAGE_EDITOR = 4,
  PROPERTY_USAGE_DEFAULT = 6, PROPERTY_USAGE_SCRIPT_VARIABLE = 4096;
export const CONNECT_DEFERRED = 1;
export const CONNECT_PERSIST = 2;
export const CONNECT_ONE_SHOT = 4;
export const CONNECT_REFERENCE_COUNTED = 8;

let _next_id = 1;
const _by_id = new Map();

// ------------------------------------------------------------------ deferred calls
const _deferred = [];
export function call_deferred(fn, ...args) {
  if (typeof fn !== 'function') { push_error('call_deferred: not a function'); return; }
  _deferred.push([fn, args]);
}
/** Runs queued deferred calls (SceneTree calls this; new ones queued while
 *  flushing run in the same flush, as in Godot's MessageQueue). */
export function flush_deferred() {
  let guard = 0;
  while (_deferred.length && guard++ < 100000) {
    const [fn, args] = _deferred.shift();
    if (fn.__obj && !is_instance_valid(fn.__obj)) continue;
    try { fn(...args); } catch (e) { report_error(e); }
  }
}

// ------------------------------------------------------------------ logging
export function print(...a) { console.log(a.map(gdstr).join('')); }
export function prints(...a) { console.log(a.map(gdstr).join(' ')); }
export function printerr(...a) { console.error(a.map(gdstr).join('')); }
export function print_verbose() {}
export function push_error(...a) { console.error('ERROR:', a.map(gdstr).join('')); }
export function push_warning(...a) { console.warn('WARNING:', a.map(gdstr).join('')); }
export function report_error(e) { console.error(e); }

// str() for print: delegates to toString, null -> "<null>", arrays/dicts like Godot.
export function gdstr(v) {
  if (v === null || v === undefined) return '<null>';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') {
    if (Number.isInteger(v)) return String(v);
    if (!Number.isFinite(v)) return v > 0 ? 'inf' : v < 0 ? '-inf' : 'nan';
    let s = v.toPrecision(14);
    if (s.includes('e')) return String(v);
    if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s;
  }
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (Array.isArray(v)) return '[' + v.map(x => typeof x === 'string' ? '"' + x + '"' : gdstr(x)).join(', ') + ']';
  if (typeof v === 'function') return v.__method ? `${v.__method}` : 'Callable';
  if (v instanceof GObject) return v.toString();
  if (v instanceof Map) return '{ ' + [...v].map(([k, x]) => `${gdstr(k)}: ${gdstr(x)}`).join(', ') + ' }';
  if (typeof v === 'object' && v.constructor === Object) {
    const ks = Object.keys(v);
    if (!ks.length) return '{  }';
    return '{ ' + ks.map(k => `"${k}": ${typeof v[k] === 'string' ? '"' + v[k] + '"' : gdstr(v[k])}`).join(', ') + ' }';
  }
  return String(v);
}

// ------------------------------------------------------------------ instance validity
/** Godot: true only for an Object that has not been freed (ints, strings,
 *  dictionaries, arrays and callables are not Objects, so they are false). */
export function is_instance_valid(o) {
  return o instanceof GObject && !o._freed;
}
export function instance_from_id(id) { return _by_id.get(id) ?? null; }

// ------------------------------------------------------------------ callables
const _static_bound = new WeakMap(); // class/object (non-GObject) -> {name: fn}
export function callable(obj, name) {
  if (obj instanceof GObject) return obj.cb(name);
  let m = _static_bound.get(obj);
  if (!m) { m = Object.create(null); _static_bound.set(obj, m); }
  if (!m[name]) {
    const f = (...a) => obj[name](...a);
    f.__method = name;
    m[name] = f;
  }
  return m[name];
}
export function bindv(fn, ...bound) {
  const f = (...a) => fn(...a, ...bound);
  f.__obj = fn.__obj; f.__method = fn.__method; f.__base = fn; f.__bound = bound;
  return f;
}
export function unbind(fn, n) {
  const f = (...a) => fn(...a.slice(0, Math.max(0, a.length - n)));
  f.__obj = fn.__obj; f.__method = fn.__method; f.__unbind = n; f.__unbind_of = fn;
  return f;
}
export function callable_valid(fn) {
  if (typeof fn !== 'function') return false;
  if (fn.__obj) return is_instance_valid(fn.__obj);
  return true;
}
/** Godot's Callable.get_argument_count(): every declared parameter counts, defaults
 *  included (JS's fn.length stops at the first default and is 0 for wrappers). */
export function get_argument_count(fn) {
  if (typeof fn !== 'function') return 0;
  if (fn.__base) return Math.max(0, get_argument_count(fn.__base) - (fn.__bound ? fn.__bound.length : 0));
  if (fn.__unbind) return get_argument_count(fn.__unbind_of) + fn.__unbind;
  if (fn.__obj && fn.__method && typeof fn.__obj[fn.__method] === 'function') return param_count(fn.__obj[fn.__method]);
  return param_count(fn);
}
const _pc_cache = new WeakMap();
/** Counts the parameters in a function's source (top-level commas between its parens). */
export function param_count(f) {
  if (_pc_cache.has(f)) return _pc_cache.get(f);
  let n = f.length;
  try {
    const src = Function.prototype.toString.call(f);
    if (/^class\b/.test(src)) n = 0;
    else {
      const arrow1 = /^(async\s+)?[A-Za-z_$][\w$]*\s*=>/.exec(src);
      if (arrow1) n = 1;
      else {
        const i = src.indexOf('(');
        if (i >= 0) {
          let depth = 0, count = 0, seen = false, q = '';
          for (let k = i + 1; k < src.length; k++) {
            const c = src[k];
            if (q) { if (c === '\\') k++; else if (c === q) q = ''; continue; }
            if (c === '"' || c === "'" || c === '`') { q = c; seen = true; continue; }
            if (c === '(' || c === '[' || c === '{') depth++;
            else if (c === ')' || c === ']' || c === '}') {
              if (depth === 0) { if (seen) count++; break; }
              depth--;
            } else if (c === ',' && depth === 0) { if (seen) count++; seen = false; continue; }
            if (!/\s/.test(c)) seen = true;
          }
          n = count;
        }
      }
    }
  } catch { /* native or bound function: keep fn.length */ }
  _pc_cache.set(f, n);
  return n;
}
const same_callable = (a, b) => a === b ||
  (a && b && a.__base && b.__base && a.__base === b.__base && arrays_equal(a.__bound, b.__bound));
const arrays_equal = (x, y) => x && y && x.length === y.length && x.every((v, i) => v === y[i]);

// ------------------------------------------------------------------ Signal
export class Signal {
  constructor(owner = null, name = '') {
    this.owner = owner;
    this.name = name;
    this._conns = [];
    this._waiters = null;
  }
  get_name() { return this.name; }
  get_object() { return this.owner; }
  is_null() { return !this.owner; }
  connect(fn, flags = 0) {
    if (typeof fn !== 'function') { push_error(`connect '${this.name}': callable is not valid`); return ERR_INVALID_PARAMETER; }
    if (this._conns.some(c => same_callable(c.fn, fn))) {
      push_error(`Signal '${this.name}' is already connected to the given callable.`);
      return ERR_INVALID_PARAMETER;
    }
    this._conns.push({ fn, flags });
    return OK;
  }
  disconnect(fn) {
    const i = this._conns.findIndex(c => same_callable(c.fn, fn));
    if (i >= 0) this._conns.splice(i, 1);
    else push_error(`Attempt to disconnect a nonexistent connection from '${this.name}'.`);
  }
  is_connected(fn) { return this._conns.some(c => same_callable(c.fn, fn)); }
  get_connections() { return this._conns.map(c => ({ signal: this, callable: c.fn, flags: c.flags })); }
  has_connections() { return this._conns.length > 0; }
  emit(...args) {
    if (this.owner && this.owner._freed) return;
    if (this._conns.length) {
      const list = this._conns.slice();
      for (const c of list) {
        if (!this._conns.includes(c)) continue;
        if (c.fn.__obj && !is_instance_valid(c.fn.__obj)) {
          this._conns.splice(this._conns.indexOf(c), 1);
          continue;
        }
        if (c.flags & CONNECT_ONE_SHOT) this._conns.splice(this._conns.indexOf(c), 1);
        if (c.flags & CONNECT_DEFERRED) call_deferred(c.fn, ...args);
        else {
          try { c.fn(...args); } catch (e) { report_error(e); }
        }
      }
    }
    if (this._waiters) {
      const w = this._waiters;
      this._waiters = null;
      const v = args.length === 0 ? null : args.length === 1 ? args[0] : args;
      for (const r of w) r(v);
    }
  }
  /** `await sig` -> `await sig.wait()`: resolves on the next emit with null,
   *  the single argument, or an array of the arguments. */
  wait() {
    return new Promise((resolve) => {
      (this._waiters ??= []).push(resolve);
    });
  }
}

// ------------------------------------------------------------------ Object
export class GObject {
  constructor() {
    this._iid = _next_id++;
    this._freed = false;
    this._meta = null;
    this._bound = null;
    _by_id.set(this._iid, this);
  }
  /** Declare GDScript signals: this.add_signals('changed', 'done'). */
  add_signals(...names) {
    for (const n of names) if (!(this[n] instanceof Signal)) this[n] = new Signal(this, n);
  }
  get_instance_id() { return this._iid; }
  get_class() { return this.constructor.gd_class || this.constructor.name; }
  is_class(c) {
    for (let k = this.constructor; k && k !== Object; k = Object.getPrototypeOf(k)) {
      if ((k.gd_class || k.name) === c) return true;
    }
    return false;
  }
  get_script() { return this.constructor; }
  toString() { return `<${this.get_class()}#${this._iid}>`; }
  free() {
    if (this._freed) return;
    if (this._notification) this._notification(1 /* NOTIFICATION_PREDELETE */);
    this._freed = true;
    _by_id.delete(this._iid);
  }
  notification(what) { if (this._notification) this._notification(what); }

  // --- reflection by name (the game uses call / has_method / get heavily)
  has_method(name) { return typeof this[name] === 'function'; }
  call(name, ...args) {
    const f = this[name];
    if (typeof f !== 'function') { push_error(`Invalid call. Nonexistent function '${name}' in ${this.get_class()}.`); return null; }
    const r = f.apply(this, args);
    return r === undefined ? null : r;
  }
  callv(name, args) { return this.call(name, ...(args || [])); }
  call_deferred(name, ...args) { call_deferred(this.cb(name), ...args); }
  get(name) {
    if (typeof name === 'string' && name.includes(':')) return this.get_indexed(name);
    const v = this[name];
    if (v === undefined || typeof v === 'function') return null;
    return v;
  }
  set(name, value) {
    if (typeof name === 'string' && name.includes(':')) { this.set_indexed(name, value); return; }
    this[name] = value;
  }
  get_indexed(path) {
    const parts = String(path).split(':');
    let v = this.get(parts[0]);
    for (let i = 1; i < parts.length && v != null; i++) v = v[parts[i]];
    return v === undefined ? null : v;
  }
  /** set_indexed("position:y", v): read a copy, change the field, write it back. */
  set_indexed(path, value) {
    const parts = String(path).split(':');
    if (parts.length === 1) { this[parts[0]] = value; return; }
    const root = this[parts[0]];
    if (root == null) return;
    const copy = typeof root.copy === 'function' ? root.copy() : root;
    let o = copy;
    for (let i = 1; i < parts.length - 1; i++) o = o[parts[i]];
    o[parts[parts.length - 1]] = value;
    this[parts[0]] = copy;
  }
  has_signal(name) { return this[name] instanceof Signal; }
  connect(name, fn, flags = 0) {
    const s = this[name];
    if (!(s instanceof Signal)) { push_error(`connect: no signal '${name}' in ${this.get_class()}`); return ERR_INVALID_PARAMETER; }
    return s.connect(fn, flags);
  }
  disconnect(name, fn) { const s = this[name]; if (s instanceof Signal) s.disconnect(fn); }
  is_connected(name, fn) { const s = this[name]; return s instanceof Signal ? s.is_connected(fn) : false; }
  emit_signal(name, ...args) { const s = this[name]; if (s instanceof Signal) s.emit(...args); }
  get_signal_list() {
    return Object.keys(this).filter(k => this[k] instanceof Signal).map(k => ({ name: k, args: [] }));
  }
  get_property_list() {
    return Object.keys(this).filter(k => !k.startsWith('_') && typeof this[k] !== 'function')
      .map(k => ({ name: k, usage: 4102 }));
  }
  get_method_argument_count(name) { return typeof this[name] === 'function' ? param_count(this[name]) : 0; }

  // --- meta
  set_meta(k, v) { (this._meta ??= new Map()).set(k, v); }
  get_meta(k, def = null) { return this._meta && this._meta.has(k) ? this._meta.get(k) : def; }
  has_meta(k) { return !!this._meta && this._meta.has(k); }
  remove_meta(k) { if (this._meta) this._meta.delete(k); }

  // --- callables
  /** Bound method with a stable identity: this.cb("_on_x"). */
  cb(name) {
    this._bound ??= Object.create(null);
    let f = this._bound[name];
    if (!f) {
      const self = this;
      f = function (...a) { return self[name](...a); };
      f.__obj = this; f.__method = name;
      this._bound[name] = f;
    }
    return f;
  }

  // --- translation (set by the platform layer)
  tr(s, ctx = '') { return GObject.translate ? GObject.translate(s, ctx) : s; }
  tr_n(s, pl, n, ctx = '') { return GObject.translate_n ? GObject.translate_n(s, pl, n, ctx) : (n === 1 ? s : pl); }
}
GObject.translate = null;
GObject.translate_n = null;

/** RefCounted / Resource stand-ins: plain objects with the Object API. */
export class RefCounted extends GObject {}
export class Resource extends RefCounted {
  constructor() { super(); this.resource_path = ''; this.resource_name = ''; }
  duplicate(_deep = false) {
    const c = Object.create(Object.getPrototypeOf(this));
    for (const k of Object.keys(this)) {
      const v = this[k];
      c[k] = v && typeof v.copy === 'function' ? v.copy() : Array.isArray(v) ? v.slice() : v;
    }
    c._iid = _next_id++;
    c._bound = null;
    c._meta = this._meta ? new Map(this._meta) : null;
    _by_id.set(c._iid, c);
    return c;
  }
}
