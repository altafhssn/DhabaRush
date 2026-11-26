// GDScript built-ins that JS lacks: Array / String methods (non-enumerable
// prototype additions), Dictionary helpers, % formatting, str(), range(),
// typeof, hash(), Godot's PCG32 RandomNumberGenerator and JSON.
import { Vector2, Vector3, Rect2, fnum, ffloat } from './math.js';
import { Color } from './color.js';
import { GObject, gdstr, push_error } from './object.js';

const def = (proto, name, fn) => {
  if (Object.prototype.hasOwnProperty.call(proto, name)) return;
  Object.defineProperty(proto, name, { value: fn, writable: true, configurable: true, enumerable: false });
};

// ------------------------------------------------------------------ equality / copy
/** GDScript == for any two values (vectors and colours by value, arrays and
 *  dictionaries element-wise as in Godot 4). */
export function eq(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return a == b;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  if (typeof a.eq === 'function') return a.eq(b);
  if (a instanceof GObject || b instanceof GObject) return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => eq(v, b[i]));
  if (a instanceof Map) return b instanceof Map && a.size === b.size && [...a].every(([k, v]) => b.has(k) && eq(v, b.get(k)));
  if (a.constructor === Object && b.constructor === Object) {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && eq(a[k], b[k]));
  }
  return false;
}
export const ne = (a, b) => !eq(a, b);
/** Variant copy: vectors / colours copied, arrays and dicts shallow unless deep. */
export function vdup(v, deep = false) {
  if (v == null || typeof v !== 'object') return v;
  if (typeof v.copy === 'function' && !(v instanceof GObject)) return v.copy();
  if (Array.isArray(v)) return deep ? v.map(x => vdup(x, true)) : v.slice();
  if (v instanceof Map) return new Map(deep ? [...v].map(([k, x]) => [k, vdup(x, true)]) : v);
  if (v.constructor === Object) {
    const o = {};
    for (const k of Object.keys(v)) o[k] = deep ? vdup(v[k], true) : v[k];
    return o;
  }
  return v;
}

// ------------------------------------------------------------------ Godot's sort
// Godot's Array.sort / sort_custom use SortArray (core/templates/sort_array.h): an
// introsort that is NOT stable, so equal elements can come out in a different
// order than JS's stable sort. Ported step by step so ties land exactly as on
// the phone (checked against Godot in tests/core_test.js).
const INTROSORT_THRESHOLD = 16;
export function godot_sort(a, less) {
  const n = a.length;
  if (n < 2) return a;
  const median_of_3 = (x, y, z) => {
    if (less(x, y)) { if (less(y, z)) return y; if (less(x, z)) return z; return x; }
    if (less(x, z)) return x;
    if (less(y, z)) return z;
    return y;
  };
  const push_heap = (first, hole, top, value) => {
    let parent = Math.trunc((hole - 1) / 2);
    while (hole > top && less(a[first + parent], value)) {
      a[first + hole] = a[first + parent];
      hole = parent;
      parent = Math.trunc((hole - 1) / 2);
    }
    a[first + hole] = value;
  };
  const adjust_heap = (first, hole, len, value) => {
    const top = hole;
    let second = 2 * hole + 2;
    while (second < len) {
      if (less(a[first + second], a[first + (second - 1)])) second--;
      a[first + hole] = a[first + second];
      hole = second;
      second = 2 * (second + 1);
    }
    if (second === len) {
      a[first + hole] = a[first + (second - 1)];
      hole = second - 1;
    }
    push_heap(first, hole, top, value);
  };
  const pop_heap_r = (first, last, result, value) => { a[result] = a[first]; adjust_heap(first, 0, last - first, value); };
  const pop_heap = (first, last) => pop_heap_r(first, last - 1, last - 1, a[last - 1]);
  const make_heap = (first, last) => {
    if (last - first < 2) return;
    const len = last - first;
    let parent = Math.trunc((len - 2) / 2);
    for (;;) {
      adjust_heap(first, parent, len, a[first + parent]);
      if (parent === 0) return;
      parent--;
    }
  };
  const partial_sort = (first, last, middle) => {
    make_heap(first, middle);
    for (let i = middle; i < last; i++) if (less(a[i], a[first])) pop_heap_r(first, middle, i, a[i]);
    while (middle - first > 1) pop_heap(first, middle--);
  };
  const partitioner = (first, last, pivot) => {
    for (;;) {
      while (first < n && less(a[first], pivot)) first++;
      last--;
      while (last > 0 && less(pivot, a[last])) last--;
      if (!(first < last)) return first;
      const t = a[first]; a[first] = a[last]; a[last] = t;
      first++;
    }
  };
  const introsort = (first, last, depth) => {
    while (last - first > INTROSORT_THRESHOLD) {
      if (depth === 0) { partial_sort(first, last, last); return; }
      depth--;
      const cut = partitioner(first, last, median_of_3(a[first], a[first + Math.trunc((last - first) / 2)], a[last - 1]));
      introsort(cut, last, depth);
      last = cut;
    }
  };
  const unguarded_linear_insert = (last, value) => {
    let next = last - 1;
    while (next >= 0 && less(value, a[next])) { a[last] = a[next]; last = next; next--; }
    a[last] = value;
  };
  const linear_insert = (first, last) => {
    const val = a[last];
    if (less(val, a[first])) {
      for (let i = last; i > first; i--) a[i] = a[i - 1];
      a[first] = val;
    } else unguarded_linear_insert(last, val);
  };
  const insertion_sort = (first, last) => { for (let i = first + 1; i < last; i++) linear_insert(first, i); };
  let bitlog = 0;
  for (let k = n; k !== 1; k >>= 1) bitlog++;
  introsort(0, n, bitlog * 2);
  if (n > INTROSORT_THRESHOLD) {
    insertion_sort(0, INTROSORT_THRESHOLD);
    for (let i = INTROSORT_THRESHOLD; i < n; i++) unguarded_linear_insert(i, a[i]);
  } else insertion_sort(0, n);
  return a;
}

// ------------------------------------------------------------------ Array
const A = Array.prototype;
def(A, 'size', function () { return this.length; });
def(A, 'is_empty', function () { return this.length === 0; });
def(A, 'append', function (v) { this.push(v); });
def(A, 'push_back', function (v) { this.push(v); });
def(A, 'push_front', function (v) { this.unshift(v); });
def(A, 'append_array', function (o) { for (const v of o) this.push(v); });
def(A, 'pop_back', function () { return this.length ? this.pop() : null; });
def(A, 'pop_front', function () { return this.length ? this.shift() : null; });
def(A, 'pop_at', function (i) { if (i < 0) i += this.length; return i >= 0 && i < this.length ? this.splice(i, 1)[0] : null; });
def(A, 'has', function (v) { return this.some(x => eq(x, v)); });
def(A, 'gfind', function (v, from = 0) { for (let i = from < 0 ? Math.max(0, this.length + from) : from; i < this.length; i++) if (eq(this[i], v)) return i; return -1; });
def(A, 'rfind', function (v) { for (let i = this.length - 1; i >= 0; i--) if (eq(this[i], v)) return i; return -1; });
def(A, 'count', function (v) { return this.filter(x => eq(x, v)).length; });
def(A, 'erase', function (v) { const i = this.gfind(v); if (i >= 0) this.splice(i, 1); });
def(A, 'remove_at', function (i) { if (i < 0) i += this.length; if (i >= 0 && i < this.length) this.splice(i, 1); });
def(A, 'insert', function (i, v) { if (i < 0) i += this.length + 1; this.splice(i, 0, v); return 0; });
def(A, 'clear', function () { this.length = 0; });
// GDScript Array.assign(other): replace the contents in place, keeping this array object.
def(A, 'assign', function (o) { this.length = 0; for (const v of o) this.push(v); });
def(A, 'resize', function (n) { const old = this.length; this.length = n; for (let i = old; i < n; i++) this[i] = null; return 0; });
def(A, 'back', function () { return this.length ? this[this.length - 1] : null; });
def(A, 'front', function () { return this.length ? this[0] : null; });
def(A, 'duplicate', function (deep = false) { return deep ? this.map(x => vdup(x, true)) : this.slice(); });
def(A, 'sort_custom', function (fn) { godot_sort(this, (a, b) => !!fn(a, b)); });
/** GDScript sort(): numbers numerically, strings by code point. */
def(A, 'gsort', function () { godot_sort(this, (a, b) => a < b); });
def(A, 'any', function (fn) { return this.some(x => fn(x)); });
def(A, 'all', function (fn) { return this.every(x => fn(x)); });
def(A, 'min', function () { return this.length ? this.reduce((m, x) => (x < m ? x : m)) : null; });
def(A, 'max', function () { return this.length ? this.reduce((m, x) => (x > m ? x : m)) : null; });
def(A, 'sum', function () { return this.reduce((s, x) => s + x, 0); });
def(A, 'pick_random', function () { return this.length ? this[randi_range(0, this.length - 1)] : null; });
def(A, 'shuffle', function () {
  for (let i = this.length - 1; i > 0; i--) {
    const j = randi_range(0, i);
    [this[i], this[j]] = [this[j], this[i]];
  }
});
def(A, 'bsearch', function (v, before = true) {
  let lo = 0, hi = this.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (before ? this[mid] < v : this[mid] <= v) lo = mid + 1; else hi = mid;
  }
  return lo;
});
def(A, 'gslice', function (begin, end = 2147483647, step = 1) {
  const n = this.length;
  if (begin < 0) begin += n;
  if (end < 0) end += n;
  begin = Math.max(0, Math.min(begin, n));
  end = Math.max(0, Math.min(end, n));
  if (step === 1) return this.slice(begin, end);
  const out = [];
  for (let i = begin; step > 0 ? i < end : i > end; i += step) out.push(this[i]);
  return out;
});
def(A, 'hash', function () { return hash(this); });

// ------------------------------------------------------------------ String
const S = String.prototype;
def(S, 'begins_with', function (s) { return this.startsWith(s); });
def(S, 'ends_with', function (s) { return this.endsWith(s); });
def(S, 'to_lower', function () { return this.toLowerCase(); });
def(S, 'to_upper', function () { return this.toUpperCase(); });
def(S, 'is_empty', function () { return this.length === 0; });
def(S, 'contains', function (s) { return this.includes(s); });
def(S, 'containsn', function (s) { return this.toLowerCase().includes(String(s).toLowerCase()); });
def(S, 'find', function (s, from = 0) { return this.indexOf(s, from); });
def(S, 'findn', function (s, from = 0) { return this.toLowerCase().indexOf(String(s).toLowerCase(), from); });
def(S, 'rfind', function (s, from = -1) { return from < 0 ? this.lastIndexOf(s) : this.lastIndexOf(s, from); });
def(S, 'count', function (s) { if (!s) return 0; let n = 0, i = 0; while ((i = this.indexOf(s, i)) >= 0) { n++; i += s.length; } return n; });
def(S, 'strip_edges', function (left = true, right = true) {
  let s = String(this);
  if (left) s = s.replace(/^[\s\u0000- ]+/, '');
  if (right) s = s.replace(/[\s\u0000- ]+$/, '');
  return s;
});
def(S, 'lstrip', function (chars) { let s = String(this); while (s.length && chars.includes(s[0])) s = s.slice(1); return s; });
def(S, 'rstrip', function (chars) { let s = String(this); while (s.length && chars.includes(s[s.length - 1])) s = s.slice(0, -1); return s; });
def(S, 'trim_prefix', function (p) { return this.startsWith(p) ? this.slice(p.length) : String(this); });
def(S, 'trim_suffix', function (p) { return p && this.endsWith(p) ? this.slice(0, -p.length) : String(this); });
def(S, 'left', function (n) { return n < 0 ? this.slice(0, Math.max(0, this.length + n)) : this.slice(0, n); });
def(S, 'right', function (n) { return n < 0 ? this.slice(-n) : n === 0 ? '' : this.slice(-n); });
def(S, 'to_int', function () { const m = String(this).match(/-?\d+/); return m ? parseInt(m[0], 10) : 0; });
def(S, 'to_float', function () { const v = parseFloat(this); return Number.isFinite(v) ? v : 0; });
def(S, 'is_valid_int', function () { return /^[+-]?\d+$/.test(this); });
def(S, 'is_valid_float', function () { return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(this); });
def(S, 'is_valid_html_color', function () { return Color.html_is_valid(String(this)); });
def(S, 'pad_zeros', function (digits) {
  const s = String(this);
  const neg = s.startsWith('-');
  const body = neg ? s.slice(1) : s;
  const dot = body.indexOf('.');
  const ip = dot < 0 ? body : body.slice(0, dot);
  const rest = dot < 0 ? '' : body.slice(dot);
  return (neg ? '-' : '') + ip.padStart(digits, '0') + rest;
});
def(S, 'pad_decimals', function (digits) {
  const s = String(this);
  const dot = s.indexOf('.');
  if (digits <= 0) return dot < 0 ? s : s.slice(0, dot);
  if (dot < 0) return s + '.' + '0'.repeat(digits);
  const dec = s.slice(dot + 1);
  return s.slice(0, dot + 1) + (dec.length >= digits ? dec.slice(0, digits) : dec.padEnd(digits, '0'));
});
def(S, 'lpad', function (n, ch = ' ') { return this.padStart(n, ch); });
def(S, 'rpad', function (n, ch = ' ') { return this.padEnd(n, ch); });
def(S, 'capitalize', function () {
  return String(this).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim().split(/\s+/)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
});
def(S, 'to_snake_case', function () { return String(this).replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[\s-]+/g, '_').toLowerCase(); });
def(S, 'get_slice', function (d, i) { const p = this.split(d); return i < p.length ? p[i] : ''; });
def(S, 'get_slice_count', function (d) { return this.split(d).length; });
/** GDScript split(delim, allow_empty = true, maxsplit = 0). */
def(S, 'gsplit', function (d = '', allow_empty = true, maxsplit = 0) {
  let parts;
  if (maxsplit > 0) {
    parts = [];
    let rest = String(this), i;
    while (parts.length < maxsplit && (i = rest.indexOf(d)) >= 0) { parts.push(rest.slice(0, i)); rest = rest.slice(i + d.length); }
    parts.push(rest);
  } else parts = d === '' ? [...this] : this.split(d);
  return allow_empty ? parts : parts.filter(p => p !== '');
});
def(S, 'split_floats', function (d, allow_empty = true) { return this.gsplit(d, allow_empty).map(x => parseFloat(x) || 0); });
// GDScript String.match(): JS already has match(regexp), so ports use gmatch().
def(S, 'gmatch', function (pat) {
  return new RegExp('^' + String(pat).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$').test(this);
});
def(S, 'matchn', function (pat) { return this.toLowerCase().gmatch(String(pat).toLowerCase()); });
def(S, 'format', function (values, placeholder = '{_}') {
  let s = String(this);
  const [pre, post] = placeholder.split('_');
  if (Array.isArray(values)) values.forEach((v, i) => { s = s.replaceAll(pre + i + post, gdstr(v)); });
  else for (const k of Object.keys(values)) s = s.replaceAll(pre + k + post, gdstr(values[k]));
  return s;
});
def(S, 'casecmp_to', function (o) { return this < o ? -1 : this > o ? 1 : 0; });
def(S, 'nocasecmp_to', function (o) { const a = this.toLowerCase(), b = String(o).toLowerCase(); return a < b ? -1 : a > b ? 1 : 0; });
def(S, 'naturalnocasecmp_to', function (o) { return this.localeCompare(o, undefined, { numeric: true, sensitivity: 'base' }); });
def(S, 'unicode_at', function (i) { return this.codePointAt(i); });
def(S, 'hash', function () { return hash(String(this)); });
def(S, 'md5_text', function () { return String(hash(String(this))); });
def(S, 'xml_escape', function () { return this.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'); });
def(S, 'c_escape', function () { return JSON.stringify(String(this)).slice(1, -1); });
def(S, 'uri_encode', function () { return encodeURIComponent(this); });
def(S, 'uri_decode', function () { return decodeURIComponent(this); });
// Godot String.validate_filename(): strips edges, replaces : / \ ? * " | % < > with _.
def(S, 'validate_filename', function () {
  return String(this).strip_edges().replace(/[:/\\?*"|%<>]/g, '_');
});
def(S, 'get_extension', function () { const i = this.lastIndexOf('.'); return i < 0 ? '' : this.slice(i + 1); });
def(S, 'get_basename', function () { const i = this.lastIndexOf('.'); return i < 0 ? String(this) : this.slice(0, i); });
def(S, 'get_file', function () { return this.slice(this.lastIndexOf('/') + 1); });
def(S, 'get_base_dir', function () { const i = this.lastIndexOf('/'); return i < 0 ? '' : this.slice(0, i); });
def(S, 'path_join', function (p) { return this.endsWith('/') ? this + p : this + '/' + p; });
String.num = (v, decimals = -1) => {
  if (decimals < 0) return fnum(v);
  const s = Number(v).toFixed(decimals);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
};
String.num_int64 = (v) => String(Math.trunc(v));
String.chr = (c) => String.fromCodePoint(c);
export const chr = (c) => String.fromCodePoint(c);
export const ord = (s) => String(s).codePointAt(0);

// ------------------------------------------------------------------ Dictionary helpers
// GDScript dictionaries are plain objects (string keys). Use a Map when the
// keys are ints or objects; every helper accepts both.
const isMap = (d) => d instanceof Map;
export function dget(d, k, defv = null) {
  if (d == null) return defv;
  if (isMap(d)) return d.has(k) ? d.get(k) : defv;
  return Object.prototype.hasOwnProperty.call(d, k) ? d[k] : defv;
}
export function dhas(d, k) { return d != null && (isMap(d) ? d.has(k) : Object.prototype.hasOwnProperty.call(d, k)); }
export function dhas_all(d, keys) { return keys.every(k => dhas(d, k)); }
export function dsize(d) { return d == null ? 0 : isMap(d) ? d.size : Object.keys(d).length; }
export function dempty(d) { return dsize(d) === 0; }
export function dkeys(d) { return isMap(d) ? [...d.keys()] : Object.keys(d); }
export function dvalues(d) { return isMap(d) ? [...d.values()] : Object.values(d); }
export function dset(d, k, v) { if (isMap(d)) d.set(k, v); else d[k] = v; }
export function derase(d, k) {
  if (isMap(d)) return d.delete(k);
  if (!Object.prototype.hasOwnProperty.call(d, k)) return false;
  delete d[k];
  return true;
}
export function dclear(d) { if (isMap(d)) d.clear(); else for (const k of Object.keys(d)) delete d[k]; }
export function ddup(d, deep = false) { return vdup(d, deep); }
export function dmerge(d, o, overwrite = false) {
  for (const k of dkeys(o)) if (overwrite || !dhas(d, k)) dset(d, k, dget(o, k));
}
export function dmerged(d, o, overwrite = false) { const c = ddup(d); dmerge(c, o, overwrite); return c; }
export function dfind_key(d, v) { for (const k of dkeys(d)) if (eq(dget(d, k), v)) return k; return null; }
export function dentries(d) { return isMap(d) ? [...d.entries()] : Object.entries(d); }

// ------------------------------------------------------------------ str / len / range / typeof
export function str(...args) { return args.map(gdstr).join(''); }
export function len(v) {
  if (typeof v === 'string' || Array.isArray(v)) return v.length;
  if (v && typeof v === 'object') return dsize(v);
  push_error('len(): unsupported value');
  return 0;
}
export function range(a, b, step = 1) {
  if (b === undefined) { b = a; a = 0; }
  const out = [];
  if (step > 0) for (let i = a; i < b; i += step) out.push(i);
  else if (step < 0) for (let i = a; i > b; i += step) out.push(i);
  return out;
}
export const TYPE_NIL = 0, TYPE_BOOL = 1, TYPE_INT = 2, TYPE_FLOAT = 3, TYPE_STRING = 4, TYPE_VECTOR2 = 5,
  TYPE_VECTOR2I = 6, TYPE_RECT2 = 7, TYPE_VECTOR3 = 9, TYPE_COLOR = 20, TYPE_STRING_NAME = 21,
  TYPE_OBJECT = 24, TYPE_CALLABLE = 25, TYPE_SIGNAL = 26, TYPE_DICTIONARY = 27, TYPE_ARRAY = 28,
  TYPE_PACKED_STRING_ARRAY = 34;
export function typeof_(v) {
  if (v === null || v === undefined) return TYPE_NIL;
  if (typeof v === 'boolean') return TYPE_BOOL;
  if (typeof v === 'number') return Number.isInteger(v) ? TYPE_INT : TYPE_FLOAT;
  if (typeof v === 'string') return TYPE_STRING;
  if (typeof v === 'function') return TYPE_CALLABLE;
  if (Array.isArray(v)) return TYPE_ARRAY;
  if (v instanceof Vector2) return TYPE_VECTOR2;
  if (v instanceof Vector3) return TYPE_VECTOR3;
  if (v instanceof Color) return TYPE_COLOR;
  if (v instanceof Rect2) return TYPE_RECT2;
  if (v instanceof GObject) return TYPE_OBJECT;
  if (v instanceof Map || v.constructor === Object) return TYPE_DICTIONARY;
  return TYPE_OBJECT;
}
export const is_dict = (v) => v != null && typeof v === 'object' && (v instanceof Map || v.constructor === Object);
export const is_array = Array.isArray;
export const is_str = (v) => typeof v === 'string';
export const is_num = (v) => typeof v === 'number';
export const is_int = (v) => typeof v === 'number' && Number.isInteger(v);
export const is_float = (v) => typeof v === 'number';
export const is_bool = (v) => typeof v === 'boolean';

// ------------------------------------------------------------------ % formatting
/** "%d x %.1f" % [a, b]  ->  fmt("%d x %.1f", a, b)
 *  Supports flags - + 0 space, width / precision (digits or *), and the
 *  conversions s c d i o x X f e v %. */
export function fmt(format, ...args) {
  if (args.length === 1 && Array.isArray(args[0]) && !format.includes('%v')) args = args[0];
  let ai = 0;
  const next = () => {
    if (ai >= args.length) { push_error(`not enough arguments for format string "${format}"`); return ''; }
    return args[ai++];
  };
  return String(format).replace(/%([-+0 ]*)(\*|\d+)?(?:\.(\*|\d+))?([scdioxXfev%])/g, (m, flags, w, p, conv) => {
    if (conv === '%') return '%';
    let width = w === '*' ? Number(next()) : w ? parseInt(w, 10) : 0;
    let prec = p === '*' ? Number(next()) : p !== undefined ? parseInt(p, 10) : -1;
    const left = flags.includes('-') || width < 0;
    width = Math.abs(width);
    const zero = flags.includes('0') && !left;
    const plus = flags.includes('+');
    const space = flags.includes(' ');
    let v = next();
    let s;
    switch (conv) {
      case 's': s = gdstr(v); break;
      case 'c': s = typeof v === 'number' ? String.fromCodePoint(v) : String(v).charAt(0); break;
      case 'd': case 'i': {
        const n = Math.trunc(Number(v));
        s = String(Math.abs(n));
        if (prec >= 0) s = s.padStart(prec, '0');
        s = (n < 0 ? '-' : plus ? '+' : space ? ' ' : '') + s;
        break;
      }
      case 'o': case 'x': case 'X': {
        const n = Math.trunc(Number(v));
        s = Math.abs(n).toString(conv === 'o' ? 8 : 16);
        if (conv === 'X') s = s.toUpperCase();
        s = (n < 0 ? '-' : plus ? '+' : '') + s;
        break;
      }
      case 'f': {
        const n = Number(v);
        s = to_fixed_even(Math.abs(n), prec >= 0 ? prec : 6);
        s = (n < 0 && Number(s) !== 0 ? '-' : n < 0 ? '-' : plus ? '+' : space ? ' ' : '') + s;
        break;
      }
      case 'e': s = Number(v).toExponential(prec >= 0 ? prec : 6); break;
      case 'v': {
        const f = (x) => (prec >= 0 ? to_fixed_even(Number(x), prec) : ffloat(x));
        if (v instanceof Vector3) s = `(${f(v.x)}, ${f(v.y)}, ${f(v.z)})`;
        else if (v instanceof Vector2) s = `(${f(v.x)}, ${f(v.y)})`;
        else if (v instanceof Color) s = `(${f(v.r)}, ${f(v.g)}, ${f(v.b)}, ${f(v.a)})`;
        else s = gdstr(v);
        break;
      }
    }
    if (s.length < width) {
      if (left) s = s.padEnd(width, ' ');
      else if (zero && conv !== 's' && conv !== 'c') {
        const sign = /^[+\- ]/.test(s) ? s[0] : '';
        s = sign + s.slice(sign.length).padStart(width - sign.length, '0');
      } else s = s.padStart(width, ' ');
    }
    return s;
  });
}

/** toFixed with C printf's rounding: JS's toFixed already rounds the exact binary
 *  value, but breaks exact ties upwards; C (and Godot) breaks them to even:
 *  2.5 -> "2", 0.125 -> "0.12", while 0.05 (really 0.05000000000000000277) -> "0.1". */
export function to_fixed_even(x, p) {
  const s = x.toFixed(p);
  const ax = Math.abs(x);
  if (!Number.isFinite(ax) || ax >= 1e21) return s;
  const scaled = ax * Math.pow(10, p);
  if (Math.abs(scaled - Math.floor(scaled) - 0.5) > 1e-6) return s;   // nowhere near a tie
  const ex = ax.toFixed(100);                                          // exact decimal expansion
  const dot = ex.indexOf('.');
  if (!/^50*$/.test(ex.slice(dot + 1 + p))) return s;                  // not an exact half
  const kept = p > 0 ? ex.slice(0, dot + 1 + p) : ex.slice(0, dot);
  const last = kept.charCodeAt(kept.length - 1) - 48;
  if (last % 2 === 1) return s;                                        // odd: round up (JS already did)
  return (x < 0 || Object.is(x, -0) ? '-' : '') + kept;                // even: keep
}

// ------------------------------------------------------------------ hash (Godot)
export function hash(v) {
  if (typeof v === 'string') {
    let h = 5381;
    for (const ch of v) h = (((h << 5) + h) + ch.codePointAt(0)) >>> 0;
    return h;
  }
  if (typeof v === 'number') {
    // hash_one_uint64 / murmur: any stable mix is enough for the game's uses.
    let x = BigInt.asUintN(64, BigInt(Math.trunc(v)));
    x = (~x + (x << 18n)) & 0xFFFFFFFFFFFFFFFFn;
    x ^= x >> 31n; x = (x * 21n) & 0xFFFFFFFFFFFFFFFFn;
    x ^= x >> 11n; x = (x + (x << 6n)) & 0xFFFFFFFFFFFFFFFFn;
    x ^= x >> 22n;
    return Number(x & 0xFFFFFFFFn);
  }
  if (Array.isArray(v)) { let h = 5381; for (const x of v) h = (Math.imul(h, 33) ^ hash(x)) >>> 0; return h; }
  if (v === null || v === undefined) return 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return hash(gdstr(v));
}

// ------------------------------------------------------------------ PCG32 (Godot RandomPCG)
const M64 = 0xFFFFFFFFFFFFFFFFn;
const MULT = 6364136223846793005n;
const DEFAULT_SEED = 12047754176567800795n;
const DEFAULT_INC = 1442695040888963407n;

export class RandomNumberGenerator extends GObject {
  constructor() {
    super();
    this._inc = DEFAULT_INC;
    this._seed = DEFAULT_SEED;
    this._state = 0n;
    this._pcg_inc = 0n;
    this._srandom(DEFAULT_SEED, DEFAULT_INC);
  }
  _srandom(initstate, initseq) {
    this._state = 0n;
    this._pcg_inc = ((initseq << 1n) | 1n) & M64;
    this._next();
    this._state = (this._state + initstate) & M64;
    this._next();
  }
  _next() {
    const old = this._state;
    this._state = (old * MULT + this._pcg_inc) & M64;
    const xorshifted = Number((((old >> 18n) ^ old) >> 27n) & 0xFFFFFFFFn) >>> 0;
    const rot = Number(old >> 59n);
    return ((xorshifted >>> rot) | (xorshifted << ((-rot) & 31))) >>> 0;
  }
  get seed() { return Number(this._seed); }
  set seed(s) { this._seed = BigInt.asUintN(64, BigInt(Math.trunc(s))); this._srandom(this._seed, this._inc); }
  get state() { return Number(this._state); }
  set state(s) { this._state = BigInt.asUintN(64, BigInt(Math.trunc(s))); }
  randomize() { this.seed = Math.floor(Math.random() * 2 ** 52) ^ Date.now(); }
  randi() { return this._next(); }
  _bounded(bound) {
    if (bound === 0) return 0;
    const threshold = ((-bound >>> 0) % bound) >>> 0;
    for (;;) { const r = this._next(); if (r >= threshold) return r % bound; }
  }
  randi_range(from, to) {
    if (from === to) return from;
    if (from > to) [from, to] = [to, from];
    return this._bounded((to - from + 1) >>> 0) + from;
  }
  randf() {
    // Godot 4 RandomPCG::randf(): full-precision float from two draws.
    const proto = this._next();
    if (proto === 0) return 0;
    const significand = (this._next() | 0x80000001) >>> 0;
    return significand * Math.pow(2, -32 - Math.clz32(proto));
  }
  randf_range(from, to) { return this.randf() * (to - from) + from; }
  randfn(mean = 0, dev = 1) {
    let u = this.randf();
    if (u < 1e-12) u = 1e-12;
    return mean + dev * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.randf());
  }
  rand_weighted(weights) {
    const total = weights.reduce((s, w) => s + w, 0);
    let r = this.randf() * total;
    for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r < 0) return i; }
    return weights.length - 1;
  }
}

const _global_rng = new RandomNumberGenerator();
_global_rng.randomize();
export const randomize = () => _global_rng.randomize();
export const seed = (s) => { _global_rng.seed = s; };
export const randi = () => _global_rng.randi();
export const randf = () => _global_rng.randf();
export const randi_range = (a, b) => _global_rng.randi_range(a, b);
export const randf_range = (a, b) => _global_rng.randf_range(a, b);
export const randfn = (m, d) => _global_rng.randfn(m, d);

// ------------------------------------------------------------------ JSON
export class JSON_ extends GObject {
  constructor() { super(); this.data = null; this._err = ''; this._line = 0; }
  static stringify(v, indent = '', sort_keys = true, _full = false) {
    const prep = (x) => {
      if (x instanceof Map) x = Object.fromEntries([...x].map(([k, y]) => [String(k), y]));
      if (x && typeof x === 'object' && !Array.isArray(x) && x.constructor === Object && sort_keys) {
        const o = {};
        for (const k of Object.keys(x).sort()) o[k] = prep(x[k]);
        return o;
      }
      if (Array.isArray(x)) return x.map(prep);
      if (x instanceof Vector2 || x instanceof Vector3 || x instanceof Color) return gdstr(x);
      if (typeof x === 'number' && !Number.isFinite(x)) return null;
      return x;
    };
    return JSON.stringify(prep(v), null, indent || undefined);
  }
  static parse_string(s) {
    try { return JSON.parse(s); } catch { return null; }
  }
  parse(s) {
    try { this.data = JSON.parse(s); this._err = ''; return 0; }
    catch (e) { this._err = String(e.message); this.data = null; return 43; /* ERR_PARSE_ERROR */ }
  }
  get_data() { return this.data; }
  get_error_message() { return this._err; }
  get_error_line() { return this._line; }
}
