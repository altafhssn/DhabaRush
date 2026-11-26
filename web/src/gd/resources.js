// Resources with Godot 4.7 names. Owned by the platform layer.
//   load / preload / ResourceLoader: a registry by res:// path, filled at boot by
//     preload_all() from web/assets/manifest.json (tools/web/pack_assets.py),
//     then answered synchronously. Scripts are registered by path
//     (register_script) and load() returns the class itself.
//   FileAccess (user:// -> localStorage, res:// read-only from the cache),
//   DirAccess, ConfigFile (Godot's Variant text syntax), JSON resources,
//   Image / ImageTexture / CompressedTexture2D, TranslationServer + the .po
//   loader wired into tr(), Script / GDScript, Crypto, Marshalls.
//
// Manifest (format 1, written by the asset packer): {"files": {"res://...":
//   {url (relative to web/), type: glb|texture|icon|font|audio|json|text, bytes,
//    boot, ...type fields}}, "omitted": {...}, "missing": {...}}. boot: false
//   entries load in the background right after the boot set; load() of one that
//   is not there yet returns a shell for audio and textures (filled in when the
//   bytes arrive) and null for anything else.
//
// Other layers (see register_format and the module list in preload_all):
//   3D:  register_format('glb', {prepare: async (bytes, path, entry) => PackedScene,
//        shell?: (path, entry) => PackedScene}) from gltf_models.js (it is
//        imported before the boot set loads), or export `glb_format` with that shape.
//   2D:  text.js's FontFile / FontVariation are used for fonts when they exist
//        (ClassDB); the .ttf bytes are also registered as a CSS FontFace under
//        the manifest's family ("Baloo 2") before the FontFile is made.
import { GObject, RefCounted, Resource, push_error, push_warning, OK, FAILED } from './object.js';
import { SceneTree, NOTIFICATION_TRANSLATION_CHANGED } from './node.js';
import { Vector2, Vector2i, Vector3, Vector3i, Rect2, Rect2i, AABB } from './math.js';
import { Color } from './color.js';
import { Texture2D, make_canvas } from './texture.js';
import { JSON_ } from './builtins.js';
import { Quaternion } from './transform.js';
import { OS, ProjectSettings, ClassDB, ThemeDB, Engine, Storage, storage_prefix, random_bytes } from './platform.js';
import { AudioStream, AudioStreamWAV, AudioStreamOggVorbis, AudioStreamMP3 } from './audio.js';

const G = globalThis;
const warned = new Set();
const warn_once = (k, msg) => { if (!warned.has(k)) { warned.add(k); push_warning(msg); } };

// Godot's Error codes used here (OK, FAILED, ERR_INVALID_PARAMETER live in object.js).
export const ERR_UNAVAILABLE = 2, ERR_FILE_NOT_FOUND = 7, ERR_FILE_BAD_PATH = 9, ERR_FILE_NO_PERMISSION = 10,
  ERR_FILE_CANT_OPEN = 12, ERR_FILE_CANT_WRITE = 13, ERR_FILE_CANT_READ = 14, ERR_FILE_CORRUPT = 16,
  ERR_FILE_EOF = 18, ERR_CANT_OPEN = 19, ERR_CANT_CREATE = 20, ERR_INVALID_DATA = 30, ERR_ALREADY_EXISTS = 32,
  ERR_DOES_NOT_EXIST = 33, ERR_PARSE_ERROR = 43, ERR_BUSY = 44;

// ------------------------------------------------------------------ bytes, UTF-8, base64, MD5
/** UTF-8 encode (TextEncoder when there is one). */
export function utf8_encode(s) {
  s = String(s);
  if (typeof G.TextEncoder !== 'undefined') return new G.TextEncoder().encode(s);
  const out = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.codePointAt(i);
    if (c > 0xFFFF) i++;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return new Uint8Array(out);
}
/** UTF-8 decode; with strict, null for invalid input (else U+FFFD replacements). */
export function utf8_decode(u8, strict = false) {
  if (typeof G.TextDecoder !== 'undefined') {
    try { return new G.TextDecoder('utf-8', { fatal: strict }).decode(u8); } catch { return null; }
  }
  let s = '';
  const chunk = [];
  for (let i = 0; i < u8.length;) {
    const b = u8[i];
    let c = -1, n = 0;
    if (b < 0x80) { c = b; n = 1; }
    else if (b >= 0xC2 && b < 0xE0 && i + 1 < u8.length && (u8[i + 1] & 0xC0) === 0x80) { c = ((b & 31) << 6) | (u8[i + 1] & 63); n = 2; }
    else if (b >= 0xE0 && b < 0xF0 && i + 2 < u8.length && (u8[i + 1] & 0xC0) === 0x80 && (u8[i + 2] & 0xC0) === 0x80) {
      c = ((b & 15) << 12) | ((u8[i + 1] & 63) << 6) | (u8[i + 2] & 63); n = 3;
      if (c < 0x800 || (c >= 0xD800 && c < 0xE000)) c = -1;
    } else if (b >= 0xF0 && b < 0xF5 && i + 3 < u8.length && (u8[i + 1] & 0xC0) === 0x80 && (u8[i + 2] & 0xC0) === 0x80 && (u8[i + 3] & 0xC0) === 0x80) {
      c = ((b & 7) << 18) | ((u8[i + 1] & 63) << 12) | ((u8[i + 2] & 63) << 6) | (u8[i + 3] & 63); n = 4;
      if (c < 0x10000 || c > 0x10FFFF) c = -1;
    }
    if (c < 0) { if (strict) return null; c = 0xFFFD; n = 1; }
    chunk.push(c);
    if (chunk.length >= 4096) { s += String.fromCodePoint(...chunk); chunk.length = 0; }
    i += n;
  }
  return s + (chunk.length ? String.fromCodePoint(...chunk) : '');
}
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function base64_encode(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 3) {
    const a = u8[i], b = i + 1 < u8.length ? u8[i + 1] : 0, c = i + 2 < u8.length ? u8[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    s += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < u8.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < u8.length ? B64[n & 63] : '=');
  }
  return s;
}
export function base64_decode(s) {
  s = String(s).replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor(s.length * 3 / 4));
  let o = 0;
  for (let i = 0; i < s.length; i += 4) {
    const n = (B64.indexOf(s[i]) << 18) | (B64.indexOf(s[i + 1]) << 12) | ((i + 2 < s.length ? B64.indexOf(s[i + 2]) : 0) << 6) | (i + 3 < s.length ? B64.indexOf(s[i + 3]) : 0);
    out[o++] = n >> 16;
    if (i + 2 < s.length) out[o++] = (n >> 8) & 255;
    if (i + 3 < s.length) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}
/** MD5 hex digest of bytes. */
export function md5_hex(u8) {
  const K = new Int32Array(64), S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
  const n = u8.length, total = ((n + 8) >> 6) + 1;
  const w = new Int32Array(total * 16);
  for (let i = 0; i < n; i++) w[i >> 2] |= u8[i] << ((i % 4) * 8);
  w[n >> 2] |= 0x80 << ((n % 4) * 8);
  w[total * 16 - 2] = (n * 8) | 0;
  w[total * 16 - 1] = Math.floor(n / 536870912) | 0;
  let a0 = 0x67452301, b0 = 0xEFCDAB89 | 0, c0 = 0x98BADCFE | 0, d0 = 0x10325476;
  for (let blk = 0; blk < total * 16; blk += 16) {
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f, g;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const t = d; d = c; c = b;
      const x = (a + f + K[i] + w[blk + g]) | 0;
      const s = S[(i >> 4) * 4 + (i % 4)];
      b = (b + ((x << s) | (x >>> (32 - s)))) | 0;
      a = t;
    }
    a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
  }
  return [a0, b0, c0, d0].map(v => [0, 8, 16, 24].map(sh => ((v >>> sh) & 255).toString(16).padStart(2, '0')).join('')).join('');
}
const as_u8 = (v) => (v instanceof Uint8Array ? v : v instanceof ArrayBuffer ? new Uint8Array(v)
  : ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : Uint8Array.from(v || []));
/** A PackedByteArray: a plain Array of bytes with the PackedByteArray methods the game uses. */
export function packed_bytes(bytes) {
  const a = Array.from(as_u8(bytes));
  const def = (k, f) => Object.defineProperty(a, k, { value: f, enumerable: false, writable: true, configurable: true });
  def('hex_encode', function () { return this.map(b => (b & 255).toString(16).padStart(2, '0')).join(''); });
  def('get_string_from_utf8', function () { return utf8_decode(Uint8Array.from(this)) || ''; });
  def('get_string_from_ascii', function () { return String.fromCharCode(...this.map(b => b & 127)); });
  return a;
}

// ------------------------------------------------------------------ Godot's Variant text syntax
const IDENT_START = /[A-Za-z_]/;
const IDENT = /[A-Za-z0-9_]/;
const NUM_START = /[-+0-9.]/;
const ctors = new Map();   // name -> (args) => value; other layers may add (Transform2D, Basis ...)
/** Other layers: teach the parser a constructor, e.g. register_variant_constructor('Basis', a => ...). */
export function register_variant_constructor(name, fn) { ctors.set(name, fn); }
const pairs = (a, f) => { const out = []; for (let i = 0; i + 1 < a.length; i += 2) out.push(f(a[i], a[i + 1])); return out; };
// Constructors of numeric types take numbers only (Godot: "Expected float in constructor").
const NUMERIC_CTORS = new Set(['Vector2', 'Vector2i', 'Vector3', 'Vector3i', 'Vector4', 'Vector4i', 'Rect2', 'Rect2i', 'Color',
  'AABB', 'Quaternion', 'Plane', 'Basis', 'Transform2D', 'Transform3D', 'Projection', 'PackedInt32Array', 'PackedInt64Array',
  'PackedFloat32Array', 'PackedFloat64Array', 'PackedVector2Array', 'PackedVector3Array', 'PackedVector4Array', 'PackedColorArray']);
ctors.set('Vector2', a => new Vector2(a[0], a[1]));
ctors.set('Vector2i', a => new Vector2i(a[0], a[1]));
ctors.set('Vector3', a => new Vector3(a[0], a[1], a[2]));
ctors.set('Vector3i', a => new Vector3i(a[0], a[1], a[2]));
ctors.set('Rect2', a => new Rect2(a[0], a[1], a[2], a[3]));
ctors.set('Rect2i', a => new Rect2i(a[0], a[1], a[2], a[3]));
ctors.set('Color', a => new Color(a[0], a[1], a[2], a.length > 3 ? a[3] : 1));
ctors.set('AABB', a => new AABB(new Vector3(a[0], a[1], a[2]), new Vector3(a[3], a[4], a[5])));
ctors.set('Quaternion', a => new Quaternion(a[0], a[1], a[2], a[3]));
for (const n of ['PackedStringArray', 'PackedInt32Array', 'PackedInt64Array', 'PackedFloat32Array', 'PackedFloat64Array']) ctors.set(n, a => a.slice());
ctors.set('PackedByteArray', a => (a.length === 1 && typeof a[0] === 'string' ? Array.from(base64_decode(a[0])) : a.slice()));
ctors.set('PackedVector2Array', a => pairs(a, (x, y) => new Vector2(x, y)));
ctors.set('PackedVector3Array', a => { const o = []; for (let i = 0; i + 2 < a.length; i += 3) o.push(new Vector3(a[i], a[i + 1], a[i + 2])); return o; });
ctors.set('PackedColorArray', a => { const o = []; for (let i = 0; i + 3 < a.length; i += 4) o.push(new Color(a[i], a[i + 1], a[i + 2], a[i + 3])); return o; });
ctors.set('NodePath', a => String(a[0] ?? ''));
ctors.set('StringName', a => String(a[0] ?? ''));
ctors.set('Callable', () => null);
ctors.set('Signal', () => null);
ctors.set('RID', () => null);

class ParseError extends Error {}

/** Tokenizer + value parser for Godot's text formats (ConfigFile, .tres, .import, project.godot). */
export class VariantParser {
  constructor(text, path = '', resolver = null) {
    this.s = String(text);
    this.i = 0;
    this.line = 0;            // Godot's parse errors count lines from 0
    this.path = path;
    this.resolver = resolver;   // {ext(id), sub(id), res(path)} for .tres
  }
  error(msg) { throw new ParseError(msg); }
  eof() { return this.i >= this.s.length; }
  peek() { return this.s[this.i]; }
  next() { const c = this.s[this.i++]; if (c === '\n') this.line++; return c; }
  skip_ws(statement = false) {
    while (this.i < this.s.length) {
      const c = this.s[this.i];
      if (c === ';' || (statement && c === '#')) {
        while (this.i < this.s.length && this.s[this.i] !== '\n') this.i++;
      } else if (c <= ' ' || c === '\uFEFF') this.next();
      else break;
    }
  }
  expect(ch) {
    this.skip_ws();
    if (this.peek() !== ch) this.error(`Expected '${ch}'`);
    this.next();
  }
  read_string() {
    this.next();   // opening quote
    let out = '';
    for (;;) {
      if (this.eof()) this.error('Unterminated string');
      const c = this.next();
      if (c === '"') break;
      if (c !== '\\') { out += c; continue; }
      if (this.eof()) this.error('Unterminated string');
      const e = this.next();
      switch (e) {
        case 'b': out += '\b'; break;
        case 't': out += '\t'; break;
        case 'n': out += '\n'; break;
        case 'f': out += '\f'; break;
        case 'r': out += '\r'; break;
        case 'u': case 'U': {
          const n = e === 'u' ? 4 : 6;
          const hex = this.s.substr(this.i, n);
          if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length < n) this.error('Malformed hex constant in string');
          this.i += n;
          out += String.fromCodePoint(parseInt(hex, 16));
          break;
        }
        default: out += e;
      }
    }
    return out;
  }
  read_ident() {
    let j = this.i;
    while (j < this.s.length && IDENT.test(this.s[j])) j++;
    const id = this.s.slice(this.i, j);
    this.i = j;
    return id;
  }
  read_number() {
    const m = /^[-+]?(0x[0-9a-fA-F]+|(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?|inf|nan)/.exec(this.s.slice(this.i, this.i + 64));
    if (!m) this.error('Expected number');
    this.i += m[0].length;
    const t = m[0];
    if (/inf$/.test(t)) return t.startsWith('-') ? -Infinity : Infinity;
    if (/nan$/.test(t)) return NaN;
    if (/0x/i.test(t)) return (t.startsWith('-') ? -1 : 1) * parseInt(t.replace(/^[-+]?0x/i, ''), 16);
    return Number(t);
  }
  parse_args(close = ')') {
    const args = [];
    this.skip_ws();
    if (this.peek() === close) { this.next(); return args; }
    for (;;) {
      args.push(this.parse_value());
      this.skip_ws();
      const c = this.next();
      if (c === close) return args;
      if (c !== ',') this.error(`Expected ',' or '${close}'`);
    }
  }
  /** One value: string, number, bool, null, array, dictionary or constructor. */
  parse_value() {
    this.skip_ws();
    if (this.eof()) this.error('Expected value, got EOF');
    const c = this.peek();
    if (c === '"') return this.read_string();
    if (c === '&' || c === '^') { this.next(); this.skip_ws(); if (this.peek() !== '"') this.error('Expected string'); return this.read_string(); }
    if (c === '[') {
      this.next();
      return this.parse_args(']');
    }
    if (c === '{') {
      this.next();
      const entries = [];
      let int_keys = false;
      this.skip_ws();
      if (this.peek() === '}') { this.next(); return {}; }
      for (;;) {
        const k = this.parse_value();
        this.expect(':');
        const v = this.parse_value();
        if (typeof k !== 'string') int_keys = true;
        entries.push([k, v]);
        this.skip_ws();
        const d = this.next();
        if (d === '}') break;
        if (d !== ',') this.error("Expected ',' or '}'");
        this.skip_ws();
        if (this.peek() === '}') { this.next(); break; }
      }
      if (int_keys) return new Map(entries);
      const o = {};
      for (const [k, v] of entries) o[k] = v;
      return o;
    }
    if (c === '-' && this.s.startsWith('-inf', this.i)) { this.i += 4; return -Infinity; }
    if (NUM_START.test(c)) return this.read_number();
    if (IDENT_START.test(c)) {
      const id = this.read_ident();
      switch (id) {
        case 'true': return true;
        case 'false': return false;
        case 'null': case 'nil': return null;
        case 'inf': return Infinity;
        case 'inf_neg': return -Infinity;
        case 'nan': return NaN;
      }
      this.skip_ws();
      if ((id === 'Array' || id === 'Dictionary') && this.peek() === '[') {
        // typed collection: Array[Type]([...]) / Dictionary[K, V]({...})
        while (!this.eof() && this.peek() !== ']') this.next();
        this.next();
        this.expect('(');
        const v = this.parse_value();
        this.expect(')');
        return Array.isArray(v) ? v.filter(x => x !== undefined) : v;
      }
      if (this.peek() !== '(') this.error(`Unexpected identifier '${id}'`);
      this.next();
      if (id === 'Object') return this.parse_object();
      const args = this.parse_args(')');
      if (id === 'ExtResource' || id === 'SubResource' || id === 'Resource') {
        if (!this.resolver) return null;
        return id === 'ExtResource' ? this.resolver.ext(String(args[0])) : id === 'SubResource' ? this.resolver.sub(String(args[0])) : this.resolver.res(String(args[0]));
      }
      if (NUMERIC_CTORS.has(id) && args.some(x => typeof x !== 'number')) this.error('Expected float in constructor');
      const f = ctors.get(id);
      if (f) return f(args);
      warn_once('ctor_' + id, `VariantParser: ${id}() is not supported on the web (kept as an array).`);
      return args;
    }
    this.error(`Unexpected character '${c}'`);
    return null;
  }
  parse_object() {
    this.skip_ws();
    const type = this.read_ident();
    const obj = ClassDB.class_exists(type) ? ClassDB.instantiate(type) : null;
    this.skip_ws();
    while (this.peek() === ',') {
      this.next();
      const k = this.parse_value();
      this.expect(':');
      const v = this.parse_value();
      if (obj) set_property(obj, String(k), v);
      this.skip_ws();
    }
    this.expect(')');
    return obj;
  }
  /** [section] (simple: the whole text) or [tag key=value ...]. */
  parse_tag(simple) {
    this.next();   // [
    if (simple) {
      const j = this.s.indexOf(']', this.i);
      if (j < 0) this.error("Unexpected EOF while parsing simple tag");
      const name = this.s.slice(this.i, j);
      for (; this.i <= j; this.i++) if (this.s[this.i] === '\n') this.line++;
      return { name, fields: {} };
    }
    this.skip_ws();
    const name = this.read_ident();
    const fields = {};
    for (;;) {
      this.skip_ws();
      if (this.eof()) this.error('Unexpected EOF while parsing tag');
      if (this.peek() === ']') { this.next(); break; }
      let key = '';
      while (!this.eof() && this.peek() !== '=' && this.peek() > ' ') key += this.next();
      this.expect('=');
      fields[key] = this.parse_value();
    }
    return { name, fields };
  }
  parse_key() {
    if (this.peek() === '"') { const k = this.read_string(); this.expect('='); return k; }
    let key = '';
    for (;;) {
      if (this.eof()) this.error("Unexpected EOF while parsing key");
      const c = this.peek();
      if (c === '=') { this.next(); return key; }
      if (c === '\n') this.error(`Unexpected end of line in key '${key}'`);
      this.next();
      if (c > ' ') key += c;
    }
  }
  /** Calls on_tag({name, fields}) and on_assign(key, value) for each statement. */
  parse_statements(simple_tags, on_tag, on_assign) {
    for (;;) {
      this.skip_ws(true);
      if (this.eof()) return;
      if (this.peek() === '[') on_tag(this.parse_tag(simple_tags));
      else { const k = this.parse_key(); on_assign(k, this.parse_value()); }
    }
  }
}

/** str_to_var: one value in Godot's text syntax (null on errors). */
export function str_to_var(text) {
  try { return new VariantParser(text).parse_value(); } catch { return null; }
}
const num_str = (v) => {
  if (Number.isInteger(v)) return String(v);
  if (v === Infinity) return 'inf';
  if (v === -Infinity) return 'inf_neg';
  if (Number.isNaN(v)) return 'nan';
  return String(v);
};
/** var_to_str: Godot's text form of a value. */
export function var_to_str(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return num_str(v);
  if (typeof v === 'string') return '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  if (v instanceof Vector2i) return `Vector2i(${v.x}, ${v.y})`;
  if (v instanceof Vector2) return `Vector2(${num_str(v.x)}, ${num_str(v.y)})`;
  if (v instanceof Vector3i) return `Vector3i(${v.x}, ${v.y}, ${v.z})`;
  if (v instanceof Vector3) return `Vector3(${num_str(v.x)}, ${num_str(v.y)}, ${num_str(v.z)})`;
  if (v instanceof Rect2i) return `Rect2i(${v.position.x}, ${v.position.y}, ${v.size.x}, ${v.size.y})`;
  if (v instanceof Rect2) return `Rect2(${[v.position.x, v.position.y, v.size.x, v.size.y].map(num_str).join(', ')})`;
  if (v instanceof Color) return `Color(${[v.r, v.g, v.b, v.a].map(num_str).join(', ')})`;
  if (Array.isArray(v)) return '[' + v.map(var_to_str).join(', ') + ']';
  if (v instanceof Map) {
    if (!v.size) return '{}';
    return '{\n' + [...v].map(([k, x]) => `${var_to_str(k)}: ${var_to_str(x)}`).join(',\n') + '\n}';
  }
  if (v instanceof GObject) return v.resource_path ? `Resource("${v.resource_path}")` : 'null';
  if (typeof v === 'object') {
    const ks = Object.keys(v);
    if (!ks.length) return '{}';
    return '{\n' + ks.map(k => `${var_to_str(k)}: ${var_to_str(v[k])}`).join(',\n') + '\n}';
  }
  return 'null';
}
function set_property(obj, key, value) {
  try {
    if (key === 'script' || key === 'resource_local_to_scene') return;
    if (key.startsWith('metadata/')) { obj.set_meta(key.slice(9), value); return; }
    if (key.startsWith('shader_parameter/') && typeof obj.set_shader_parameter === 'function') { obj.set_shader_parameter(key.slice(17), value); return; }
    if (key.includes('/') && typeof obj._set_property === 'function') { obj._set_property(key, value); return; }
    obj[key] = value;
  } catch (e) { push_warning(`${obj.get_class ? obj.get_class() : 'Object'}.${key}: ${e.message || e}`); }
}

// ------------------------------------------------------------------ ConfigFile
export class ConfigFile extends RefCounted {
  constructor() { super(); this._v = new Map(); }
  set_value(section, key, value) {
    section = String(section); key = String(key);
    if (value === null || value === undefined) {
      const s = this._v.get(section);
      if (s) { s.delete(key); if (!s.size) this._v.delete(section); }
      return;
    }
    if (!this._v.has(section)) this._v.set(section, new Map());
    this._v.get(section).set(key, value);
  }
  get_value(section, key, default_value = null) {
    const s = this._v.get(String(section));
    if (s && s.has(String(key))) return s.get(String(key));
    if (default_value === null || default_value === undefined) {
      push_error(`Couldn't find the given section "${section}" and key "${key}", and no default was given.`);
      return null;
    }
    return default_value;
  }
  has_section(section) { return this._v.has(String(section)); }
  has_section_key(section, key) { const s = this._v.get(String(section)); return !!s && s.has(String(key)); }
  get_sections() { return [...this._v.keys()]; }
  get_section_keys(section) {
    const s = this._v.get(String(section));
    if (!s) { push_error(`Cannot get keys from nonexistent section "${section}".`); return []; }
    return [...s.keys()];
  }
  erase_section(section) {
    if (!this._v.has(String(section))) { push_error(`Cannot erase nonexistent section "${section}".`); return; }
    this._v.delete(String(section));
  }
  erase_section_key(section, key) {
    const s = this._v.get(String(section));
    if (!s) { push_error(`Cannot erase key "${key}" from nonexistent section "${section}".`); return; }
    if (!s.has(String(key))) { push_error(`Cannot erase nonexistent key "${key}" from section "${section}".`); return; }
    s.delete(String(key));
    if (!s.size) this._v.delete(String(section));
  }
  clear() { this._v.clear(); }
  load(path) {
    const f = FileAccess.open(path, FileAccess.READ);
    if (!f) return FileAccess.get_open_error();
    return this._parse(f.get_as_text(), path);
  }
  parse(data) { return this._parse(data, '<string>'); }
  _parse(text, path) {
    this._v.clear();
    const p = new VariantParser(text, path);
    let section = '';
    try {
      p.parse_statements(true, (tag) => { section = tag.name; }, (key, value) => {
        if (!this._v.has(section)) this._v.set(section, new Map());
        this._v.get(section).set(key, value);
      });
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      push_error(`ConfigFile parse error at ${path}:${p.line}: ${e.message}.`);
      return ERR_PARSE_ERROR;
    }
    return OK;
  }
  encode_to_text() {
    let out = '';
    let first = true;
    for (const [section, keys] of this._v) {
      if (!first) out += '\n';
      first = false;
      if (section !== '') out += `[${section.replace(/]/g, '\\]')}]\n\n`;
      for (const [k, v] of keys) {
        const key = /^[A-Za-z0-9_/.:-]+$/.test(k) ? k : var_to_str(k);
        out += `${key}=${var_to_str(v)}\n`;
      }
    }
    return out;
  }
  save(path) {
    const f = FileAccess.open(path, FileAccess.WRITE);
    if (!f) return FileAccess.get_open_error();
    f.store_string(this.encode_to_text());
    f.close();
    return OK;
  }
  load_encrypted() { return ERR_UNAVAILABLE; }
  load_encrypted_pass() { return ERR_UNAVAILABLE; }
  save_encrypted() { return ERR_UNAVAILABLE; }
  save_encrypted_pass() { return ERR_UNAVAILABLE; }
}

// ------------------------------------------------------------------ paths
/** Normalises "user://a/./b//c", "/userfs/x" (globalized) and "res://x/../y". */
export function simplify_path(p) {
  p = ProjectSettings.localize_path(String(p).replace(/\\/g, '/'));
  const m = /^([a-z]+:\/\/)(.*)$/.exec(p);
  const scheme = m ? m[1] : '';
  const parts = [];
  for (const seg of (m ? m[2] : p).split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') { parts.pop(); continue; }
    parts.push(seg);
  }
  return scheme + parts.join('/') + (!scheme && p.startsWith('/') && !parts.length ? '/' : '');
}

// ------------------------------------------------------------------ user:// storage
const B64_MARK = '\u0001b64:';
const _ufiles = new Map();      // 'user://x' -> Uint8Array | null (known missing)
const _udirs = new Set(['user://']);
const _udirty = new Set();
let _mtimes = null;
let _flush_queued = false;
const ukey = (path) => storage_prefix() + path;
function mtimes() {
  if (!_mtimes) {
    try { _mtimes = JSON.parse(Storage.get(storage_prefix() + '__mtime') || '{}') || {}; } catch { _mtimes = {}; }
  }
  return _mtimes;
}
function user_read(path) {
  if (_ufiles.has(path)) return _ufiles.get(path);
  const s = Storage.get(ukey(path));
  const b = s === null ? null : (s.startsWith(B64_MARK) ? base64_decode(s.slice(B64_MARK.length)) : utf8_encode(s));
  _ufiles.set(path, b);
  return b;
}
function user_write(path, bytes) {
  _ufiles.set(path, bytes);
  mtimes()[path] = Math.floor(Date.now() / 1000);
  _udirty.add(path);
  queue_flush();
}
function user_delete(path) {
  _ufiles.set(path, null);
  delete mtimes()[path];
  _udirty.add(path);
  queue_flush();
}
function queue_flush() {
  if (_flush_queued) return;
  _flush_queued = true;
  Promise.resolve().then(flush_user_files);
}
/** Writes changed user:// files to localStorage (runs at the end of the current task). */
export function flush_user_files() {
  _flush_queued = false;
  if (!_udirty.size) return;
  for (const p of _udirty) {
    const b = _ufiles.get(p);
    if (b === null || b === undefined) { Storage.remove(ukey(p)); continue; }
    const s = utf8_decode(b, true);
    Storage.set(ukey(p), s !== null && !s.startsWith(B64_MARK) ? s : B64_MARK + base64_encode(b));
  }
  _udirty.clear();
  Storage.set(storage_prefix() + '__mtime', JSON.stringify(mtimes()));
}
function user_list() {
  const pre = storage_prefix();
  const out = new Set();
  for (const k of Storage.keys(pre + 'user://')) out.add(k.slice(pre.length));
  for (const [k, v] of _ufiles) { if (v === null) out.delete(k); else out.add(k); }
  return [...out].sort();
}
/** Tests: forget every user:// file. */
export function _reset_user_files() {
  Storage.clear(storage_prefix() + 'user://');
  Storage.remove(storage_prefix() + '__mtime');
  _ufiles.clear(); _udirty.clear(); _mtimes = null;
  _udirs.clear(); _udirs.add('user://');
}

// ------------------------------------------------------------------ FileAccess
export class FileAccess extends RefCounted {
  static READ = 1; static WRITE = 2; static READ_WRITE = 3; static WRITE_READ = 7;
  static COMPRESSION_FASTLZ = 0; static COMPRESSION_DEFLATE = 1; static COMPRESSION_ZSTD = 2;
  static COMPRESSION_GZIP = 3; static COMPRESSION_BROTLI = 4;
  static UNIX_READ_OWNER = 256; static UNIX_WRITE_OWNER = 128;
  static _err = OK;
  constructor() {
    super();
    this._path = '';
    this._mode = 0;
    this._buf = new Uint8Array(0);
    this._len = 0;
    this._pos = 0;
    this._eof = false;
    this._open = false;
    this._user = false;
    this.big_endian = false;
  }
  /** user://... (localStorage) or res://... (read-only, preloaded); null and get_open_error() on failure. */
  static open(path, flags) {
    const p = simplify_path(path);
    const fa = new FileAccess();
    fa._path = p;
    fa._mode = flags | 0;
    const write = (flags & FileAccess.WRITE) !== 0;
    const truncate = flags === FileAccess.WRITE || flags === FileAccess.WRITE_READ;
    if (p.startsWith('user://')) {
      fa._user = true;
      const cur = user_read(p);
      if (!truncate && cur === null) { FileAccess._err = ERR_FILE_NOT_FOUND; return null; }
      if (truncate) { fa._buf = new Uint8Array(64); fa._len = 0; user_write(p, fa._buf.subarray(0, 0)); }
      else if (write) { fa._buf = cur.slice(); fa._len = cur.length; }
      else { fa._buf = cur; fa._len = cur.length; }
    } else if (p.startsWith('res://')) {
      if (write) { FileAccess._err = ERR_FILE_CANT_OPEN; return null; }
      const b = res_bytes(p);
      if (b === null) { FileAccess._err = ERR_FILE_NOT_FOUND; return null; }
      fa._buf = b; fa._len = b.length;
    } else {
      FileAccess._err = ERR_FILE_CANT_OPEN;
      return null;
    }
    fa._open = true;
    FileAccess._err = OK;
    return fa;
  }
  static open_encrypted() { FileAccess._err = ERR_UNAVAILABLE; return null; }
  static open_encrypted_with_pass() { FileAccess._err = ERR_UNAVAILABLE; return null; }
  static open_compressed() { FileAccess._err = ERR_UNAVAILABLE; return null; }
  static create_temp() { FileAccess._err = ERR_UNAVAILABLE; return null; }
  static get_open_error() { return FileAccess._err; }
  static file_exists(path) {
    const p = simplify_path(path);
    if (p.startsWith('user://')) return user_read(p) !== null;
    if (p.startsWith('res://')) return res_file_exists(p);
    return false;
  }
  static get_file_as_bytes(path) {
    const f = FileAccess.open(path, FileAccess.READ);
    return f ? packed_bytes(f._buf.subarray(0, f._len)) : packed_bytes([]);
  }
  static get_file_as_string(path) {
    const f = FileAccess.open(path, FileAccess.READ);
    return f ? f.get_as_text() : '';
  }
  static get_md5(path) {
    const f = FileAccess.open(path, FileAccess.READ);
    return f ? md5_hex(f._buf.subarray(0, f._len)) : '';
  }
  static get_sha256(_path) { warn_once('sha256', 'FileAccess.get_sha256 is not available on the web.'); return ''; }
  static get_modified_time(path) {
    const p = simplify_path(path);
    if (p.startsWith('user://')) return mtimes()[p] || 0;
    return res_file_exists(p) ? Math.floor(_boot_time) : 0;
  }
  static get_access_time(path) { return FileAccess.get_modified_time(path); }
  static get_size(path) { const f = FileAccess.open(path, FileAccess.READ); return f ? f._len : -1; }
  static get_unix_permissions() { return 0o644; }
  static set_unix_permissions() { return ERR_UNAVAILABLE; }
  static get_hidden_attribute() { return false; }
  static set_hidden_attribute() { return ERR_UNAVAILABLE; }
  static get_read_only_attribute(path) { return String(path).startsWith('res://'); }
  static set_read_only_attribute() { return ERR_UNAVAILABLE; }

  is_open() { return this._open; }
  get_path() { return this._path; }
  get_path_absolute() { return ProjectSettings.globalize_path(this._path); }
  get_error() { return this._eof ? ERR_FILE_EOF : OK; }
  close() { if (this._open && this._user && (this._mode & FileAccess.WRITE)) this._commit(); this._open = false; }
  flush() { if (this._user && (this._mode & FileAccess.WRITE)) { this._commit(); flush_user_files(); } }
  get_length() { return this._len; }
  get_position() { return this._pos; }
  seek(pos) { this._pos = Math.max(0, pos | 0); this._eof = false; }
  seek_end(pos = 0) { this._pos = Math.max(0, this._len + (pos | 0)); this._eof = false; }
  eof_reached() { return this._eof; }
  resize(len) {
    if (!(this._mode & FileAccess.WRITE)) return ERR_FILE_CANT_WRITE;
    this._ensure(len); if (len > this._len) this._buf.fill(0, this._len, len);
    this._len = len; this._pos = Math.min(this._pos, len);
    this._commit();
    return OK;
  }
  _can_read() {
    if (!this._open || !(this._mode & FileAccess.READ)) { push_error('File must be opened before use (read).'); return false; }
    return true;
  }
  _read(n) {
    if (!this._can_read()) return null;
    const avail = Math.max(0, this._len - this._pos);
    if (avail < n) this._eof = true;
    const b = this._buf.subarray(this._pos, this._pos + Math.min(n, avail));
    this._pos += b.length;
    return b;
  }
  _ensure(n) {
    if (n <= this._buf.length && this._buf.byteOffset === 0 && this._buf.length === this._buf.buffer.byteLength) return;
    const nb = new Uint8Array(Math.max(n, this._buf.length * 2, 64));
    nb.set(this._buf.subarray(0, this._len));
    this._buf = nb;
  }
  _write(bytes) {
    if (!this._open || !(this._mode & FileAccess.WRITE)) { push_error('File must be opened before use (write).'); return false; }
    const end = this._pos + bytes.length;
    this._ensure(end);
    this._buf.set(bytes, this._pos);
    this._pos = end;
    if (end > this._len) this._len = end;
    this._commit();
    return true;
  }
  _commit() { if (this._user) user_write(this._path, this._buf.subarray(0, this._len)); }
  _int(n, signed) {
    const b = this._read(n);
    if (!b || b.length < n) return 0;
    let v = 0;
    if (this.big_endian) for (let i = 0; i < n; i++) v = v * 256 + b[i];
    else for (let i = n - 1; i >= 0; i--) v = v * 256 + b[i];
    if (signed && v >= 2 ** (8 * n - 1)) v -= 2 ** (8 * n);
    return v;
  }
  get_8() { return this._int(1, false); }
  get_16() { return this._int(2, false); }
  get_32() { return this._int(4, false); }
  get_64() { return this._int(8, false); }
  get_float() { const b = this._read(4); return b && b.length === 4 ? new DataView(b.slice().buffer).getFloat32(0, !this.big_endian) : 0; }
  get_double() { const b = this._read(8); return b && b.length === 8 ? new DataView(b.slice().buffer).getFloat64(0, !this.big_endian) : 0; }
  get_real() { return this.get_float(); }
  get_buffer(length) { const b = this._read(Math.max(0, length | 0)); return packed_bytes(b || []); }
  /** The whole file as UTF-8 (the position is kept). */
  get_as_text(skip_cr = false) {
    if (!this._can_read()) return '';
    let s = utf8_decode(this._buf.subarray(0, this._len)) || '';
    if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
    return skip_cr ? s.replace(/\r/g, '') : s;
  }
  get_line() {
    if (!this._can_read()) return '';
    const bytes = [];
    let c = this.get_8();
    while (!this._eof) {
      if (c === 10 || c === 0) return utf8_decode(Uint8Array.from(bytes)) || '';
      if (c !== 13) bytes.push(c);
      c = this.get_8();
    }
    return utf8_decode(Uint8Array.from(bytes)) || '';
  }
  get_csv_line(delim = ',') {
    const line = this.get_line();
    const out = [];
    let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === delim) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  }
  get_pascal_string() { const n = this.get_32(); return utf8_decode(this._read(n) || new Uint8Array(0)) || ''; }
  _store_int(v, n) {
    const b = new Uint8Array(n);
    let x = BigInt.asUintN(8 * n, BigInt(Math.trunc(v)));
    for (let i = 0; i < n; i++) { b[this.big_endian ? n - 1 - i : i] = Number(x & 255n); x >>= 8n; }
    return this._write(b);
  }
  store_8(v) { return this._store_int(v, 1); }
  store_16(v) { return this._store_int(v, 2); }
  store_32(v) { return this._store_int(v, 4); }
  store_64(v) { return this._store_int(v, 8); }
  store_float(v) { const d = new DataView(new ArrayBuffer(4)); d.setFloat32(0, v, !this.big_endian); return this._write(new Uint8Array(d.buffer)); }
  store_double(v) { const d = new DataView(new ArrayBuffer(8)); d.setFloat64(0, v, !this.big_endian); return this._write(new Uint8Array(d.buffer)); }
  store_real(v) { return this.store_float(v); }
  store_buffer(bytes) { return this._write(as_u8(bytes)); }
  store_string(s) { return this._write(utf8_encode(s)); }
  store_line(s) { return this._write(utf8_encode(String(s) + '\n')); }
  store_csv_line(values, delim = ',') {
    const esc = (v) => { v = String(v); return v.includes(delim) || v.includes('"') || v.includes('\n') ? '"' + v.replace(/"/g, '""') + '"' : v; };
    return this.store_line(values.map(esc).join(delim));
  }
  store_pascal_string(s) { const b = utf8_encode(s); this.store_32(b.length); return this._write(b); }
  store_var() { warn_once('store_var', 'FileAccess.store_var is not supported on the web.'); return false; }
  get_var() { warn_once('get_var', 'FileAccess.get_var is not supported on the web.'); return null; }
}

// ------------------------------------------------------------------ DirAccess
function dir_entries(dir) {
  dir = simplify_path(dir).replace(/\/?$/, '/').replace(/:\/\/\/$/, '://');
  const files = new Set(), dirs = new Set();
  const take = (p) => {
    if (!p.startsWith(dir) || p === dir) return;
    const rest = p.slice(dir.length);
    const i = rest.indexOf('/');
    if (i < 0) files.add(rest); else dirs.add(rest.slice(0, i));
  };
  if (dir.startsWith('user://')) { for (const p of user_list()) take(p); for (const d of _udirs) take(d + '/'); }
  else if (dir.startsWith('res://')) { for (const p of res_paths()) take(p); }
  return { files: [...files].sort(), dirs: [...dirs].sort() };
}
function dir_exists(path) {
  const p = simplify_path(path);
  if (p === 'user://' || p === 'res://') return true;
  if (p.startsWith('user://') && _udirs.has(p)) return true;
  const e = dir_entries(p);
  return e.files.length > 0 || e.dirs.length > 0;
}
export class DirAccess extends RefCounted {
  static _err = OK;
  constructor(path = 'res://') {
    super();
    this._cur = simplify_path(path);
    this._list = null;
    this._li = 0;
    this._is_dir = false;
    this.include_hidden = false;
    this.include_navigational = false;
  }
  static open(path) {
    const p = simplify_path(path);
    if (!(p.startsWith('user://') || p.startsWith('res://')) || !dir_exists(p)) { DirAccess._err = ERR_CANT_OPEN; return null; }
    DirAccess._err = OK;
    return new DirAccess(p);
  }
  static get_open_error() { return DirAccess._err; }
  static dir_exists_absolute(path) { return dir_exists(path); }
  static make_dir_absolute(path) { return DirAccess.make_dir_recursive_absolute(path); }
  static make_dir_recursive_absolute(path) {
    const p = simplify_path(path);
    if (p.startsWith('res://')) return ERR_FILE_NO_PERMISSION;
    if (p.startsWith('user://')) {
      const parts = p.slice(7).split('/').filter(Boolean);
      for (let i = 1; i <= parts.length; i++) _udirs.add('user://' + parts.slice(0, i).join('/'));
    }
    return OK;
  }
  static remove_absolute(path) {
    const p = simplify_path(path);
    if (!p.startsWith('user://')) return FAILED;
    if (user_read(p) !== null) { user_delete(p); return OK; }
    if (_udirs.has(p) && !dir_entries(p).files.length) { _udirs.delete(p); return OK; }
    return FAILED;
  }
  static rename_absolute(from, to) {
    const a = simplify_path(from), b = simplify_path(to);
    if (!a.startsWith('user://') || !b.startsWith('user://')) return FAILED;
    const bytes = user_read(a);
    if (bytes === null) return FAILED;
    user_write(b, bytes);
    if (a !== b) user_delete(a);
    return OK;
  }
  static copy_absolute(from, to) {
    const b = simplify_path(to);
    if (!b.startsWith('user://')) return FAILED;
    const f = FileAccess.open(from, FileAccess.READ);
    if (!f) return FAILED;
    user_write(b, f._buf.slice(0, f._len));
    return OK;
  }
  static get_files_at(path) { return dir_entries(path).files; }
  static get_directories_at(path) { return dir_entries(path).dirs; }
  static get_drive_count() { return 0; }
  static get_drive_name() { return ''; }
  _abs(p) { p = String(p); return /^[a-z]+:\/\//.test(p) || p.startsWith('/') ? simplify_path(p) : simplify_path(this._cur.replace(/\/?$/, '/') + p); }
  get_current_dir() { return this._cur; }
  get_current_drive() { return 0; }
  change_dir(to) { const p = this._abs(to); if (!dir_exists(p)) return ERR_INVALID_DATA; this._cur = p; return OK; }
  list_dir_begin() {
    const e = dir_entries(this._cur);
    this._list = [...(this.include_navigational ? [['.', true], ['..', true]] : []), ...e.dirs.map(d => [d, true]), ...e.files.map(f => [f, false])];
    this._li = 0;
    return OK;
  }
  get_next() {
    if (!this._list || this._li >= this._list.length) { this._is_dir = false; return ''; }
    const [n, d] = this._list[this._li++];
    this._is_dir = d;
    return n;
  }
  current_is_dir() { return this._is_dir; }
  list_dir_end() { this._list = null; }
  get_files() { return dir_entries(this._cur).files; }
  get_directories() { return dir_entries(this._cur).dirs; }
  file_exists(p) { return FileAccess.file_exists(this._abs(p)); }
  dir_exists(p) { return dir_exists(this._abs(p)); }
  make_dir(p) { return DirAccess.make_dir_recursive_absolute(this._abs(p)); }
  make_dir_recursive(p) { return DirAccess.make_dir_recursive_absolute(this._abs(p)); }
  remove(p) { return DirAccess.remove_absolute(this._abs(p)); }
  rename(a, b) { return DirAccess.rename_absolute(this._abs(a), this._abs(b)); }
  copy(a, b) { return DirAccess.copy_absolute(this._abs(a), this._abs(b)); }
  get_space_left() { return 5 * 1024 * 1024; }
  is_case_sensitive() { return true; }
  is_link() { return false; }
}

// ------------------------------------------------------------------ Image
const FMT = { L8: 0, LA8: 1, R8: 2, RG8: 3, RGB8: 4, RGBA8: 5, RGBA4444: 6, RGB565: 7, RF: 8, RGF: 9, RGBF: 10, RGBAF: 11 };
const BPP = [1, 2, 1, 2, 3, 4];
const to8 = (x) => (x * 255 >= 255 ? 255 : x * 255 <= 0 ? 0 : Math.floor(x * 255));
const v_of = (c) => Math.max(c.r, c.g, c.b);
export class Image extends Resource {
  static MAX_WIDTH = 16777216; static MAX_HEIGHT = 16777216;
  static FORMAT_L8 = 0; static FORMAT_LA8 = 1; static FORMAT_R8 = 2; static FORMAT_RG8 = 3; static FORMAT_RGB8 = 4;
  static FORMAT_RGBA8 = 5; static FORMAT_RGBA4444 = 6; static FORMAT_RGB565 = 7; static FORMAT_RF = 8; static FORMAT_RGF = 9;
  static FORMAT_RGBF = 10; static FORMAT_RGBAF = 11; static FORMAT_RH = 12; static FORMAT_RGH = 13; static FORMAT_RGBH = 14;
  static FORMAT_RGBAH = 15; static FORMAT_RGBE9995 = 16; static FORMAT_DXT1 = 17; static FORMAT_DXT3 = 18; static FORMAT_DXT5 = 19;
  static FORMAT_ETC2_RGBA8 = 31; static FORMAT_ASTC_4x4 = 35;
  static INTERPOLATE_NEAREST = 0; static INTERPOLATE_BILINEAR = 1; static INTERPOLATE_CUBIC = 2;
  static INTERPOLATE_TRILINEAR = 3; static INTERPOLATE_LANCZOS = 4;
  static ALPHA_NONE = 0; static ALPHA_BIT = 1; static ALPHA_BLEND = 2;
  static COMPRESS_S3TC = 0; static COMPRESS_ETC = 1; static COMPRESS_ETC2 = 2; static COMPRESS_BPTC = 3; static COMPRESS_ASTC = 4;
  static USED_CHANNELS_L = 0; static USED_CHANNELS_LA = 1; static USED_CHANNELS_R = 2; static USED_CHANNELS_RG = 3;
  static USED_CHANNELS_RGB = 4; static USED_CHANNELS_RGBA = 5;
  constructor() {
    super();
    this._w = 0; this._h = 0; this._format = FMT.L8; this._mipmaps = false;
    this._data = new Uint8Array(0);
  }
  static _fmt_ok(f) {
    if (f >= 0 && f <= 5) return f;
    warn_once('imgfmt' + f, `Image: format ${f} is stored as RGBA8 on the web.`);
    return FMT.RGBA8;
  }
  static create_empty(w, h, use_mipmaps = false, format = FMT.RGBA8) {
    w |= 0; h |= 0;
    if (w <= 0 || h <= 0 || w > 16384 || h > 16384) { push_error(`Image.create_empty: invalid size ${w}x${h}.`); return null; }
    const img = new Image();
    img._init(w, h, use_mipmaps, Image._fmt_ok(format), null);
    return img;
  }
  static create(w, h, use_mipmaps, format) { return Image.create_empty(w, h, use_mipmaps, format); }
  static create_from_data(w, h, use_mipmaps, format, data) {
    const f = Image._fmt_ok(format);
    const bytes = as_u8(data);
    if (bytes.length !== w * h * BPP[f]) { push_error(`Image.create_from_data: expected ${w * h * BPP[f]} bytes, got ${bytes.length}.`); return null; }
    const img = new Image();
    img._init(w, h, use_mipmaps, f, bytes);
    return img;
  }
  static load_from_file(path) {
    const img = new Image();
    return img.load(path) === OK ? img : null;
  }
  _init(w, h, mipmaps, format, bytes) {
    this._w = w; this._h = h; this._mipmaps = !!mipmaps; this._format = format;
    this._data = bytes ? Uint8Array.from(bytes) : new Uint8Array(w * h * BPP[format]);
  }
  set_data(w, h, mipmaps, format, data) { this._init(w, h, mipmaps, Image._fmt_ok(format), as_u8(data)); }
  copy_from(src) { this._init(src._w, src._h, src._mipmaps, src._format, src._data); }
  duplicate() { const c = new Image(); c._init(this._w, this._h, this._mipmaps, this._format, this._data); c.resource_path = ''; return c; }
  /** Loads a texture that preload_all decoded (res://...png); sync decoding of other files is not possible. */
  load(path) {
    const tex = load(path);
    if (tex && typeof tex.get_image === 'function') {
      const img = tex.get_image();
      if (img) { this.copy_from(img); return OK; }
    }
    return ERR_FILE_CANT_OPEN;
  }
  load_png_from_buffer() { warn_once('png_buf', 'Image.load_png_from_buffer: synchronous PNG decoding is not available on the web.'); return ERR_UNAVAILABLE; }
  load_jpg_from_buffer() { return this.load_png_from_buffer(); }
  load_webp_from_buffer() { return this.load_png_from_buffer(); }
  load_svg_from_buffer() { return this.load_png_from_buffer(); }
  save_png() { return OK; }
  save_jpg() { return OK; }
  save_webp() { return OK; }
  save_exr() { return ERR_UNAVAILABLE; }
  save_png_to_buffer() { warn_once('png_out', 'Image.save_png_to_buffer is not available on the web.'); return packed_bytes([]); }
  get_width() { return this._w; }
  get_height() { return this._h; }
  get_size() { return new Vector2i(this._w, this._h); }
  is_empty() { return this._w === 0 || this._h === 0; }
  get_format() { return this._format; }
  has_mipmaps() { return this._mipmaps; }
  get_mipmap_count() { return this._mipmaps ? Math.floor(Math.log2(Math.max(this._w, this._h, 1))) : 0; }
  generate_mipmaps(_renormalize = false) { this._mipmaps = true; return OK; }
  clear_mipmaps() { this._mipmaps = false; }
  get_data() { return packed_bytes(this._data); }
  get_data_size() { return this._data.length; }
  is_compressed() { return false; }
  compress() { return ERR_UNAVAILABLE; }
  compress_from_channels() { return ERR_UNAVAILABLE; }
  decompress() { return OK; }
  is_invisible() {
    if (this._format !== FMT.LA8 && this._format !== FMT.RGBA8) return false;
    const n = BPP[this._format];
    for (let i = n - 1; i < this._data.length; i += n) if (this._data[i] !== 0) return false;
    return true;
  }
  _get(o) {
    const d = this._data;
    switch (this._format) {
      case FMT.L8: { const l = d[o] / 255; return new Color(l, l, l, 1); }
      case FMT.LA8: { const l = d[o * 2] / 255; return new Color(l, l, l, d[o * 2 + 1] / 255); }
      case FMT.R8: return new Color(d[o] / 255, 0, 0, 1);
      case FMT.RG8: return new Color(d[o * 2] / 255, d[o * 2 + 1] / 255, 0, 1);
      case FMT.RGB8: return new Color(d[o * 3] / 255, d[o * 3 + 1] / 255, d[o * 3 + 2] / 255, 1);
      default: return new Color(d[o * 4] / 255, d[o * 4 + 1] / 255, d[o * 4 + 2] / 255, d[o * 4 + 3] / 255);
    }
  }
  _set(o, c) {
    const d = this._data;
    switch (this._format) {
      case FMT.L8: d[o] = to8(v_of(c)); break;
      case FMT.LA8: d[o * 2] = to8(v_of(c)); d[o * 2 + 1] = to8(c.a); break;
      case FMT.R8: d[o] = to8(c.r); break;
      case FMT.RG8: d[o * 2] = to8(c.r); d[o * 2 + 1] = to8(c.g); break;
      case FMT.RGB8: d[o * 3] = to8(c.r); d[o * 3 + 1] = to8(c.g); d[o * 3 + 2] = to8(c.b); break;
      default: d[o * 4] = to8(c.r); d[o * 4 + 1] = to8(c.g); d[o * 4 + 2] = to8(c.b); d[o * 4 + 3] = to8(c.a);
    }
  }
  get_pixel(x, y) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this._w || y >= this._h) { push_error(`Image.get_pixel: (${x}, ${y}) out of bounds (${this._w}, ${this._h}).`); return new Color(); }
    return this._get(y * this._w + x);
  }
  get_pixelv(p) { return this.get_pixel(p.x, p.y); }
  set_pixel(x, y, c) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this._w || y >= this._h) { push_error(`Image.set_pixel: (${x}, ${y}) out of bounds (${this._w}, ${this._h}).`); return; }
    this._set(y * this._w + x, c);
  }
  set_pixelv(p, c) { this.set_pixel(p.x, p.y, c); }
  fill(c) {
    if (this.is_empty()) return;
    this._set(0, c);
    const n = BPP[this._format];
    for (let i = n; i < this._data.length; i += n) this._data.copyWithin(i, 0, n);
  }
  fill_rect(rect, c) {
    const r = irect_intersect([0, 0, this._w, this._h], irect_abs(rect));
    if (r[2] <= 0 || r[3] <= 0) return;
    const n = BPP[this._format];
    const px = new Image(); px._init(1, 1, false, this._format, null); px._set(0, c);
    const row = new Uint8Array(r[2] * n);
    for (let i = 0; i < r[2]; i++) row.set(px._data, i * n);
    for (let y = r[1]; y < r[1] + r[3]; y++) this._data.set(row, (y * this._w + r[0]) * n);
  }
  _clip(src, src_rect, dst) {
    const s = irect_intersect(irect_of(src_rect), [0, 0, src._w, src._h]);
    const ux = Math.min(0, src_rect.position.x | 0), uy = Math.min(0, src_rect.position.y | 0);
    const d = irect_intersect([(dst.x | 0) - ux, (dst.y | 0) - uy, s[2], s[3]], [0, 0, this._w, this._h]);
    const dux = Math.min(0, (dst.x | 0) - ux), duy = Math.min(0, (dst.y | 0) - uy);
    return [[s[0] - dux, s[1] - duy, d[2], d[3]], d];
  }
  blit_rect(src, src_rect, dst) {
    if (!src || src.is_empty() || this.is_empty()) { push_error('Image.blit_rect: invalid image.'); return; }
    if (src._format !== this._format) { push_error('Image.blit_rect: formats differ.'); return; }
    const [s, d] = this._clip(src, src_rect, dst);
    if (s[2] <= 0 || s[3] <= 0 || d[2] <= 0 || d[3] <= 0) return;
    const n = BPP[this._format];
    for (let y = 0; y < d[3]; y++) {
      const so = ((s[1] + y) * src._w + s[0]) * n;
      this._data.set(src._data.subarray(so, so + d[2] * n), ((d[1] + y) * this._w + d[0]) * n);
    }
  }
  blit_rect_mask(src, mask, src_rect, dst) {
    const [s, d] = this._clip(src, src_rect, dst);
    for (let y = 0; y < d[3]; y++) for (let x = 0; x < d[2]; x++) {
      if (mask.get_pixel(s[0] + x, s[1] + y).a > 0) this._set((d[1] + y) * this._w + d[0] + x, src._get((s[1] + y) * src._w + s[0] + x));
    }
  }
  blend_rect(src, src_rect, dst) {
    if (!src || src.is_empty() || this.is_empty()) { push_error('Image.blend_rect: invalid image.'); return; }
    if (src._format !== this._format) { push_error('Image.blend_rect: formats differ.'); return; }
    const [s, d] = this._clip(src, src_rect, dst);
    for (let y = 0; y < d[3]; y++) for (let x = 0; x < d[2]; x++) {
      const sc = src._get((s[1] + y) * src._w + s[0] + x);
      if (sc.a === 0) continue;
      const o = (d[1] + y) * this._w + d[0] + x;
      this._set(o, blend(this._get(o), sc));
    }
  }
  blend_rect_mask(src, mask, src_rect, dst) {
    const [s, d] = this._clip(src, src_rect, dst);
    for (let y = 0; y < d[3]; y++) for (let x = 0; x < d[2]; x++) {
      if (!(mask.get_pixel(s[0] + x, s[1] + y).a > 0)) continue;
      const sc = src._get((s[1] + y) * src._w + s[0] + x);
      if (sc.a === 0) continue;
      const o = (d[1] + y) * this._w + d[0] + x;
      this._set(o, blend(this._get(o), sc));
    }
  }
  get_region(rect) {
    const img = new Image();
    img._init(Math.max(0, rect.size.x | 0), Math.max(0, rect.size.y | 0), this._mipmaps, this._format, null);
    if (!img.is_empty()) img.blit_rect(this, rect, new Vector2i(0, 0));
    return img;
  }
  get_used_rect() {
    if (this._format !== FMT.LA8 && this._format !== FMT.RGBA8) return new Rect2i(0, 0, this._w, this._h);
    if (!this._data.length) return new Rect2i();
    let minx = 0xFFFFFF, miny = 0xFFFFFF, maxx = -1, maxy = -1;
    for (let j = 0; j < this._h; j++) for (let i = 0; i < this._w; i++) {
      if (!(this._get(j * this._w + i).a > 0)) continue;
      if (i > maxx) maxx = i; if (j > maxy) maxy = j; if (i < minx) minx = i; if (j < miny) miny = j;
    }
    return maxx === -1 ? new Rect2i() : new Rect2i(minx, miny, maxx - minx + 1, maxy - miny + 1);
  }
  detect_alpha() {
    if (this._format !== FMT.LA8 && this._format !== FMT.RGBA8) return Image.ALPHA_NONE;
    const n = BPP[this._format];
    let bit = false;
    for (let i = n - 1; i < this._data.length; i += n) {
      const a = this._data[i];
      if (a > 0 && a < 255) return Image.ALPHA_BLEND;
      if (a === 0) bit = true;
    }
    return bit ? Image.ALPHA_BIT : Image.ALPHA_NONE;
  }
  detect_used_channels() {
    return [Image.USED_CHANNELS_L, Image.USED_CHANNELS_LA, Image.USED_CHANNELS_R, Image.USED_CHANNELS_RG, Image.USED_CHANNELS_RGB, Image.USED_CHANNELS_RGBA][this._format];
  }
  /** Godot's _convert for the 8-bit formats; grey = round(Rec. 709 luminance) (4.7). */
  convert(format) {
    const to = Image._fmt_ok(format);
    if (to === this._format) return;
    const from = this._format;
    const rb = BPP[from], wb = BPP[to];
    const read_gray = from === FMT.L8 || from === FMT.LA8, write_gray = to === FMT.L8 || to === FMT.LA8;
    const read_alpha = from === FMT.LA8 || from === FMT.RGBA8, write_alpha = to === FMT.LA8 || to === FMT.RGBA8;
    const rch = read_gray ? 1 : rb - (read_alpha ? 1 : 0), wch = write_gray ? 1 : wb - (write_alpha ? 1 : 0);
    const n = this._w * this._h;
    const out = new Uint8Array(n * wb);
    const rgba = [0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      const ro = i * rb, wo = i * wb;
      if (read_gray) { rgba[0] = rgba[1] = rgba[2] = this._data[ro]; }
      else for (let k = 0; k < 3; k++) rgba[k] = k < rch ? this._data[ro + k] : 0;
      rgba[3] = read_alpha ? this._data[ro + rch] : 255;
      if (write_gray) out[wo] = Math.min(255, Math.round(0.2126 * rgba[0] + 0.7152 * rgba[1] + 0.0722 * rgba[2]));
      else for (let k = 0; k < wch; k++) out[wo + k] = rgba[k];
      if (write_alpha) out[wo + wch] = rgba[3];
    }
    this._format = to;
    this._data = out;
  }
  /** Godot's _scale_nearest / _scale_bilinear (8-bit fixed point); other modes use bilinear. */
  resize(w, h, interpolation = 1) {
    w |= 0; h |= 0;
    if (w <= 0 || h <= 0) { push_error('Image.resize: invalid size.'); return; }
    const n = BPP[this._format], sw = this._w, sh = this._h, src = this._data;
    const dst = new Uint8Array(w * h * n);
    if (interpolation === 0) {
      for (let i = 0; i < h; i++) {
        const sy = Math.min(sh - 1, Math.floor((i + 0.5) * sh / h));
        for (let j = 0; j < w; j++) {
          const sx = Math.min(sw - 1, Math.floor((j + 0.5) * sw / w));
          for (let l = 0; l < n; l++) dst[(i * w + j) * n + l] = src[(sy * sw + sx) * n + l];
        }
      }
    } else {
      const FB = 8, FL = 256, FH = 128, FM = 255;
      for (let i = 0; i < h; i++) {
        const yfp = Math.floor((i + 0.5) * sh * FL / h);
        const yu = yfp >= FH ? (yfp - FH) >> FB : 0;
        let yd = (yfp + FH) >> FB; if (yd >= sh) yd = sh - 1;
        let yf = yfp & FM; yf = yf >= FH ? yf - FH : yf + FH;
        for (let j = 0; j < w; j++) {
          const xfp = Math.floor((j + 0.5) * sw * FL / w);
          const xl = xfp >= FH ? (xfp - FH) >> FB : 0;
          let xr = (xfp + FH) >> FB; if (xr >= sw) xr = sw - 1;
          let xf = xfp & FM; xf = xf >= FH ? xf - FH : xf + FH;
          for (let l = 0; l < n; l++) {
            const p00 = src[(yu * sw + xl) * n + l] << FB, p10 = src[(yu * sw + xr) * n + l] << FB;
            const p01 = src[(yd * sw + xl) * n + l] << FB, p11 = src[(yd * sw + xr) * n + l] << FB;
            const up = p00 + (((p10 - p00) * xf) >> FB);
            const dn = p01 + (((p11 - p01) * xf) >> FB);
            dst[(i * w + j) * n + l] = ((up + (((dn - up) * yf) >> FB)) >> FB) & 255;
          }
        }
      }
    }
    this._w = w; this._h = h; this._data = dst;
  }
  resize_to_po2(_square = false, interpolation = 1) {
    const po2 = (x) => 2 ** Math.ceil(Math.log2(Math.max(1, x)));
    let w = po2(this._w), h = po2(this._h);
    if (_square) w = h = Math.max(w, h);
    if (w !== this._w || h !== this._h) this.resize(w, h, interpolation);
  }
  shrink_x2() { this.resize(Math.max(1, this._w >> 1), Math.max(1, this._h >> 1), 1); }
  crop(w, h) {
    const img = new Image();
    img._init(w, h, this._mipmaps, this._format, null);
    img.blit_rect(this, new Rect2i(0, 0, Math.min(w, this._w), Math.min(h, this._h)), new Vector2i(0, 0));
    this._init(w, h, this._mipmaps, this._format, img._data);
  }
  flip_x() {
    const n = BPP[this._format];
    for (let y = 0; y < this._h; y++) for (let x = 0; x < this._w >> 1; x++) {
      const a = (y * this._w + x) * n, b = (y * this._w + this._w - 1 - x) * n;
      for (let l = 0; l < n; l++) { const t = this._data[a + l]; this._data[a + l] = this._data[b + l]; this._data[b + l] = t; }
    }
  }
  flip_y() {
    const n = BPP[this._format], row = this._w * n;
    for (let y = 0; y < this._h >> 1; y++) {
      const a = this._data.slice(y * row, (y + 1) * row);
      this._data.copyWithin(y * row, (this._h - 1 - y) * row, (this._h - y) * row);
      this._data.set(a, (this._h - 1 - y) * row);
    }
  }
  rotate_90(direction) {
    const n = BPP[this._format], w = this._w, h = this._h;
    const out = new Uint8Array(this._data.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const [nx, ny] = direction === 0 ? [h - 1 - y, x] : [y, w - 1 - x];
      for (let l = 0; l < n; l++) out[(ny * h + nx) * n + l] = this._data[(y * w + x) * n + l];
    }
    this._w = h; this._h = w; this._data = out;
  }
  rotate_180() { this.flip_x(); this.flip_y(); }
  premultiply_alpha() {
    if (this._format !== FMT.RGBA8) return;
    for (let i = 0; i < this._data.length; i += 4) {
      const a = this._data[i + 3];
      for (let k = 0; k < 3; k++) this._data[i + k] = (this._data[i + k] * a) >> 8;
    }
  }
  fix_alpha_edges() {}
  normal_map_to_xy() {}
  srgb_to_linear() {
    if (this._format !== FMT.RGB8 && this._format !== FMT.RGBA8) return;
    const n = BPP[this._format];
    for (let i = 0; i < this._data.length; i += n) for (let k = 0; k < 3; k++) {
      const c = this._data[i + k] / 255;
      this._data[i + k] = to8(c < 0.04045 ? c * (1 / 12.92) : Math.pow((c + 0.055) * (1 / 1.055), 2.4));
    }
  }
  linear_to_srgb() {
    if (this._format !== FMT.RGB8 && this._format !== FMT.RGBA8) return;
    const n = BPP[this._format];
    for (let i = 0; i < this._data.length; i += n) for (let k = 0; k < 3; k++) {
      const c = this._data[i + k] / 255;
      this._data[i + k] = to8(c < 0.0031308 ? 12.92 * c : (1 + 0.055) * Math.pow(c, 1 / 2.4) - 0.055);
    }
  }
  adjust_bcs(b, c, s) {
    for (let y = 0; y < this._h; y++) for (let x = 0; x < this._w; x++) {
      const o = y * this._w + x;
      let col = this._get(o);
      const adj = (v) => ((v * b - 0.5) * c + 0.5);
      col = new Color(adj(col.r), adj(col.g), adj(col.b), col.a);
      const l = (col.r + col.g + col.b) / 3;
      this._set(o, new Color(l + (col.r - l) * s, l + (col.g - l) * s, l + (col.b - l) * s, col.a).clamp());
    }
  }
  compute_image_metrics() { return {}; }
  /** Canvas: draws the pixels (RGBA) for the Texture2D interface. */
  _to_canvas() {
    if (this.is_empty()) return null;
    let canvas;
    try { canvas = make_canvas(this._w, this._h); } catch { return null; }
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const id = ctx.createImageData(this._w, this._h);
    if (this._format === FMT.RGBA8) id.data.set(this._data);
    else for (let i = 0, n = this._w * this._h; i < n; i++) {
      const c = this._get(i);
      id.data[i * 4] = to8(c.r); id.data[i * 4 + 1] = to8(c.g); id.data[i * 4 + 2] = to8(c.b); id.data[i * 4 + 3] = to8(c.a);
    }
    ctx.putImageData(id, 0, 0);
    return canvas;
  }
}
/** Godot's Color.blend (src over dst). */
function blend(dst, over) {
  const sa = 1 - over.a;
  const a = dst.a * sa + over.a;
  if (a === 0) return new Color(0, 0, 0, 0);
  return new Color((dst.r * dst.a * sa + over.r * over.a) / a, (dst.g * dst.a * sa + over.g * over.a) / a,
    (dst.b * dst.a * sa + over.b * over.a) / a, a);
}
const irect_of = (r) => [r.position.x | 0, r.position.y | 0, r.size.x | 0, r.size.y | 0];
function irect_abs(r) {
  const [x, y, w, h] = irect_of(r);
  return [x + Math.min(w, 0), y + Math.min(h, 0), Math.abs(w), Math.abs(h)];
}
function irect_intersect(a, b) {
  const x0 = Math.max(a[0], b[0]), y0 = Math.max(a[1], b[1]);
  const x1 = Math.min(a[0] + a[2], b[0] + b[2]), y1 = Math.min(a[1] + a[3], b[1] + b[3]);
  if (x1 < x0 || y1 < y0) return [0, 0, 0, 0];
  return [x0, y0, x1 - x0, y1 - y0];
}
/** Reads a CanvasImageSource (image, bitmap, canvas) into an RGBA8 Image (other layers' get_image()). */
export function image_from_source(src) {
  if (!src) return null;
  const w = src.naturalWidth || src.videoWidth || src.width, h = src.naturalHeight || src.videoHeight || src.height;
  if (!w || !h) return null;
  try {
    const c = make_canvas(w, h);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0);
    return Image.create_from_data(w, h, false, FMT.RGBA8, ctx.getImageData(0, 0, w, h).data);
  } catch (e) { push_error(`get_image: cannot read the pixels (${e && e.message || e}).`); return null; }
}

// ------------------------------------------------------------------ textures
/** A texture loaded from a file (png / jpg / webp / svg), drawn from an HTMLImageElement. */
export class CompressedTexture2D extends Texture2D {
  constructor() {
    super();
    this.load_path = '';
    this._img = null;
    this._w = 0; this._h = 0;
    this._image = null;
    this._image_ver = -1;
  }
  get_width() { return this._img ? (this._img.naturalWidth || this._img.width) : this._w; }
  get_height() { return this._img ? (this._img.naturalHeight || this._img.height) : this._h; }
  _source() { return this._img; }
  _set_source(img) {
    this._img = img;
    this._w = this.get_width(); this._h = this.get_height();
    this._changed();
  }
  get_image() {
    if (!this._img) return null;
    if (this._image_ver !== this._version) { this._image = image_from_source(this._img); this._image_ver = this._version; }
    return this._image ? this._image.duplicate() : null;
  }
  get_format() { return FMT.RGBA8; }
  load(path) {
    const t = load(path);
    if (!(t instanceof CompressedTexture2D)) return ERR_FILE_CANT_OPEN;
    this.load_path = t.load_path; this._img = t._img; this._w = t._w; this._h = t._h; this.resource_path = t.resource_path;
    this._changed();
    return OK;
  }
}
/** Pixels from an Image (copied, as in Godot: later changes to the Image need update()). */
export class ImageTexture extends Texture2D {
  constructor() {
    super();
    this._image = null;
    this._override = null;
    this._canvas = null;
    this._canvas_ver = -1;
  }
  static create_from_image(img) {
    if (!img || img.is_empty()) { push_error('ImageTexture.create_from_image: invalid image.'); return null; }
    const t = new ImageTexture();
    t.set_image(img);
    return t;
  }
  set_image(img) {
    this._image = img ? img.duplicate() : null;
    this._changed();
  }
  update(img) {
    if (!img || !this._image) { push_error('ImageTexture.update: invalid image.'); return; }
    if (img._w !== this._image._w || img._h !== this._image._h || img._format !== this._image._format) {
      push_error('ImageTexture.update: the new image must have the same size and format (use set_image).');
      return;
    }
    this._image = img.duplicate();
    this._changed();
  }
  get_image() { return this._image ? this._image.duplicate() : null; }
  get_format() { return this._image ? this._image._format : FMT.RGBA8; }
  set_size_override(size) { this._override = size ? new Vector2i(size.x, size.y) : null; }
  get_width() { return this._override ? this._override.x : this._image ? this._image._w : 0; }
  get_height() { return this._override ? this._override.y : this._image ? this._image._h : 0; }
  has_alpha() { return !this._image || this._image._format === FMT.RGBA8 || this._image._format === FMT.LA8; }
  _source() {
    if (!this._image) return null;
    if (this._canvas_ver !== this._version) { this._canvas = this._image._to_canvas(); this._canvas_ver = this._version; }
    return this._canvas;
  }
}

// ------------------------------------------------------------------ translations
/** One language: messages by context, plural forms from the .po header. */
export class Translation extends Resource {
  constructor() {
    super();
    this.locale = 'en';
    this._msgs = new Map();       // ctx -> Map(msgid -> string | string[])
    this._plural = null;          // compiled Plural-Forms expression
    this._nplurals = 2;
  }
  _ctx(ctx, make) {
    ctx = String(ctx ?? '');
    let m = this._msgs.get(ctx);
    if (!m && make) { m = new Map(); this._msgs.set(ctx, m); }
    return m;
  }
  add_message(src, xlated, ctx = '') { this._ctx(ctx, true).set(String(src), String(xlated)); }
  add_plural_message(src, xlated, ctx = '') { this._ctx(ctx, true).set(String(src), xlated.map(String)); }
  get_message(src, ctx = '') {
    const m = this._ctx(ctx, false);
    const v = m ? m.get(String(src)) : undefined;
    if (v === undefined) return '';
    return Array.isArray(v) ? v[0] || '' : v;
  }
  get_plural_message(src, plural, n, ctx = '') {
    const m = this._ctx(ctx, false);
    const v = m ? m.get(String(src)) : undefined;
    if (v === undefined) return '';
    if (!Array.isArray(v)) return v;
    const i = this._plural_index(n);
    return v[i] !== undefined ? v[i] : '';
  }
  _plural_index(n) {
    if (!this._plural) return n === 1 ? 0 : 1;
    const r = this._plural(n);
    return typeof r === 'boolean' ? (r ? 1 : 0) : Math.max(0, Math.min(this._nplurals - 1, r | 0));
  }
  erase_message(src, ctx = '') { const m = this._ctx(ctx, false); if (m) m.delete(String(src)); }
  get_message_list() { const o = []; for (const m of this._msgs.values()) o.push(...m.keys()); return o; }
  get_translated_message_list() { const o = []; for (const m of this._msgs.values()) for (const v of m.values()) o.push(Array.isArray(v) ? v[0] : v); return o; }
  get_message_count() { let n = 0; for (const m of this._msgs.values()) n += m.size; return n; }
  get_locale() { return this.locale; }
  set_locale(l) { this.locale = standardize_locale(l); }
}

/** Plural-Forms expressions (C syntax with n) without eval. */
export function compile_plural(expr) {
  const toks = String(expr).match(/n|\d+|\|\||&&|==|!=|<=|>=|[-+*/%<>!?:()]/g) || [];
  let i = 0;
  const peek = () => toks[i];
  const take = () => toks[i++];
  const prec = { '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };
  const unary = () => {
    const t = take();
    if (t === '!') { const a = unary(); return (n) => (a(n) ? 0 : 1); }
    if (t === '-') { const a = unary(); return (n) => -a(n); }
    if (t === '(') { const e = ternary(); take(); return e; }
    if (t === 'n') return (n) => n;
    const v = parseInt(t, 10);
    return () => v;
  };
  const binary = (minp) => {
    let lhs = unary();
    for (;;) {
      const op = peek();
      const p = prec[op];
      if (!p || p < minp) return lhs;
      take();
      const rhs = binary(p + 1);
      const a = lhs;
      lhs = {
        '||': (n) => (a(n) || rhs(n) ? 1 : 0), '&&': (n) => (a(n) && rhs(n) ? 1 : 0),
        '==': (n) => (a(n) === rhs(n) ? 1 : 0), '!=': (n) => (a(n) !== rhs(n) ? 1 : 0),
        '<': (n) => (a(n) < rhs(n) ? 1 : 0), '>': (n) => (a(n) > rhs(n) ? 1 : 0),
        '<=': (n) => (a(n) <= rhs(n) ? 1 : 0), '>=': (n) => (a(n) >= rhs(n) ? 1 : 0),
        '+': (n) => a(n) + rhs(n), '-': (n) => a(n) - rhs(n), '*': (n) => a(n) * rhs(n),
        '/': (n) => Math.trunc(a(n) / rhs(n)), '%': (n) => a(n) % rhs(n),
      }[op];
    }
  };
  const ternary = () => {
    const c = binary(1);
    if (peek() !== '?') return c;
    take();
    const a = ternary();
    take();   // ':'
    const b = ternary();
    return (n) => (c(n) ? a(n) : b(n));
  };
  try { return ternary(); } catch { return null; }
}
const c_unescape = (s) => s.replace(/\\([abfnrtv'"?\\])/g, (_, c) => ({ a: '\x07', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' }[c] ?? c));
/** Godot's PO loader: msgctxt, plurals (msgid_plural / msgstr[n]), fuzzy and untranslated entries skipped. */
export function parse_po(text, path = '') {
  const t = new Translation();
  t.resource_path = path;
  let cur = null, field = null, fuzzy_next = false, config = '';
  const flush = () => {
    if (!cur || cur.id === null) { cur = null; return; }
    if (!cur.fuzzy) {
      if (cur.id === '') config = cur.strs[0] || '';
      else if (cur.plural === null) { if (cur.strs[0]) t.add_message(cur.id, cur.strs[0], cur.ctx); }
      else if (cur.strs.some(s => s)) t.add_plural_message(cur.id, cur.strs, cur.ctx);
    }
    cur = null;
  };
  const start = () => { cur = { ctx: '', id: null, plural: null, strs: [], fuzzy: fuzzy_next }; fuzzy_next = false; };
  const str_of = (rest) => {
    rest = rest.trim();
    if (!rest.startsWith('"') || !rest.endsWith('"') || rest.length < 2) return null;
    return c_unescape(rest.slice(1, -1));
  };
  const lines = String(text).split('\n');
  for (let ln = 0; ln < lines.length; ln++) {
    const l = lines[ln].trim();
    if (l === '') continue;
    if (l.startsWith('#')) {
      if (l.startsWith('#,') && l.includes('fuzzy')) { if (cur && cur.strs.length) flush(); fuzzy_next = true; }
      continue;
    }
    let m;
    if ((m = /^msgctxt\s+(.*)$/.exec(l))) {
      if (cur && cur.strs.length) flush();
      if (!cur) start();
      cur.ctx = str_of(m[1]) ?? ''; field = 'ctx';
    } else if ((m = /^msgid_plural\s+(.*)$/.exec(l))) {
      if (cur) { cur.plural = str_of(m[1]) ?? ''; field = 'plural'; }
    } else if ((m = /^msgid\s+(.*)$/.exec(l))) {
      if (cur && cur.strs.length) flush();
      if (!cur) start();
      cur.id = str_of(m[1]) ?? ''; field = 'id';
    } else if ((m = /^msgstr(?:\[(\d+)\])?\s+(.*)$/.exec(l))) {
      if (!cur) continue;
      const k = m[1] === undefined ? 0 : parseInt(m[1], 10);
      cur.strs[k] = str_of(m[2]) ?? ''; field = k;
    } else if (l.startsWith('"') && cur) {
      const s = str_of(l) ?? '';
      if (field === 'ctx') cur.ctx += s; else if (field === 'id') cur.id += s;
      else if (field === 'plural') cur.plural += s; else if (typeof field === 'number') cur.strs[field] += s;
    } else {
      push_error(`PO ${path}:${ln + 1}: unexpected line.`);
    }
  }
  flush();
  for (const line of config.split('\n')) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    const k = line.slice(0, i).trim(), v = line.slice(i + 1).trim();
    if (k === 'Language') t.locale = standardize_locale(v);
    else if (k === 'Plural-Forms') {
      const np = /nplurals\s*=\s*(\d+)/.exec(v), pl = /plural\s*=\s*([^;]+)/.exec(v);
      if (np) t._nplurals = parseInt(np[1], 10);
      if (pl) t._plural = compile_plural(pl[1]);
    }
  }
  return t;
}
const LOCALE_RENAMES = { iw: 'he', in: 'id', ji: 'yi', jw: 'jv', mo: 'ro', no: 'nb', tl: 'fil', C: 'en', POSIX: 'en' };
/** Godot's _standardize_locale: '-' -> '_', case kept (a script is "Hant", a
 *  country "US" or "419"; anything else is dropped): "en-US" -> "en_US",
 *  "zh-Hant-TW" -> "zh_Hant_TW", "pt-br" -> "pt", "EN-us" -> "EN". */
export function standardize_locale(l) {
  const parts = String(l ?? '').replace(/-/g, '_').split('@')[0].split('_');
  let lang = parts[0] || '', script = '', country = '';
  const is_script = (s) => /^[A-Z][a-z]{3}$/.test(s || '');
  const is_country = (s) => /^([A-Z]{2}|[0-9]{3})$/.test(s || '');
  if (parts.length >= 2) { if (is_script(parts[1])) script = parts[1]; else if (is_country(parts[1])) country = parts[1]; }
  if (parts.length >= 3 && is_country(parts[2])) country = parts[2];
  lang = LOCALE_RENAMES[lang] || lang;
  return [lang, script, country].filter(Boolean).join('_');
}
const LANG_NAMES = { en: 'English', hi: 'Hindi', bn: 'Bengali', ta: 'Tamil', te: 'Telugu', mr: 'Marathi', gu: 'Gujarati',
  pa: 'Panjabi', ur: 'Urdu', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese', ru: 'Russian', ja: 'Japanese',
  ko: 'Korean', zh: 'Chinese', ar: 'Arabic', id: 'Indonesian', it: 'Italian', tr: 'Turkish' };

class _TranslationServer extends GObject {
  constructor() {
    super();
    this._locale = standardize_locale(OS.get_locale()) || 'en';
    this._fallback = 'en';
    this._translations = [];
    this.pseudolocalization_enabled = false;
    this._enabled = true;
  }
  /** Nodes get NOTIFICATION_TRANSLATION_CHANGED at once, and only when the locale changes. */
  set_locale(locale) {
    if (String(locale ?? '') === '') { push_error('Locale cannot be an empty string.'); return; }
    const l = standardize_locale(locale) || 'en';
    if (l === this._locale) return;
    this._locale = l;
    notify_translation_changed();
  }
  get_locale() { return this._locale; }
  get_tool_locale() { return this._locale; }
  get_fallback_locale() { return ProjectSettings.get_setting('internationalization/locale/fallback', 'en'); }
  standardize_locale(l, _add_defaults = false) { return standardize_locale(l); }
  /** 10 = same locale, 0 = other language; else 5, +1 / -1 for each script and
   *  country both sides name that match / differ (Godot 4.7's scores). */
  compare_locales(a, b) {
    if (a === b) return 10;
    const sa = standardize_locale(a), sb = standardize_locale(b);
    if (sa === sb) return 10;
    const split = (s) => { const p = s.split('_'); return { lang: p[0], script: p.find((x, i) => i > 0 && x.length === 4) || '', country: p.find((x, i) => i > 0 && x.length !== 4) || '' }; };
    const x = split(sa), y = split(sb);
    if (x.lang !== y.lang) return 0;
    let score = 5;
    if (x.script && y.script) score += x.script === y.script ? 1 : -1;
    if (x.country && y.country) score += x.country === y.country ? 1 : -1;
    return score;
  }
  get_language_name(code) { return LANG_NAMES[String(code).toLowerCase()] || String(code); }
  get_locale_name(l) { const s = standardize_locale(l).split('_'); return this.get_language_name(s[0]) + (s[1] ? `, ${s[s.length - 1]}` : ''); }
  get_all_languages() { return Object.keys(LANG_NAMES); }
  get_loaded_locales() { return this._translations.map(t => t.locale); }
  add_translation(t) { if (t && !this._translations.includes(t)) this._translations.push(t); }
  remove_translation(t) { const i = this._translations.indexOf(t); if (i >= 0) this._translations.splice(i, 1); }
  get_translation_object(locale) {
    let best = null, score = 0;
    for (const t of this._translations) { const s = this.compare_locales(locale, t.locale); if (s > score) { score = s; best = t; } }
    return best;
  }
  get_translations() { return this._translations.slice(); }
  has_translation(t) { return this._translations.includes(t); }
  clear() { this._translations.length = 0; }
  _find(msg, ctx, locale, plural, n, plural_msg) {
    let res = '', best = 0;
    for (const t of this._translations) {
      const score = this.compare_locales(locale, t.locale);
      if (score > 0 && score >= best) {
        const r = plural ? t.get_plural_message(msg, plural_msg, n, ctx) : t.get_message(msg, ctx);
        if (!r) continue;
        res = r; best = score;
        if (score === 10) break;
      }
    }
    return res;
  }
  translate(message, context = '') {
    message = String(message ?? '');
    if (!this._enabled) return message;
    const r = this._find(message, context ?? '', this._locale, false);
    if (r) return r;
    const fb = this.get_fallback_locale();
    if (fb && fb.length >= 2) { const f = this._find(message, context ?? '', fb, false); if (f) return f; }
    return message;
  }
  translate_plural(message, plural_message, n, context = '') {
    message = String(message ?? ''); plural_message = String(plural_message ?? '');
    if (this._enabled) {
      const r = this._find(message, context ?? '', this._locale, true, n, plural_message);
      if (r) return r;
      const fb = this.get_fallback_locale();
      if (fb && fb.length >= 2) { const f = this._find(message, context ?? '', fb, true, n, plural_message); if (f) return f; }
    }
    return n === 1 ? message : plural_message;
  }
  pseudolocalize(m) { return m; }
  reload_pseudolocalization() {}
  get_main_domain() { return this; }
  get_or_add_domain() { return this; }
}
export const TranslationServer = new _TranslationServer();
GObject.translate = (s, ctx) => TranslationServer.translate(s, ctx);
GObject.translate_n = (s, pl, n, ctx) => TranslationServer.translate_plural(s, pl, n, ctx);
Engine.register_singleton('TranslationServer', TranslationServer);

/** Godot sends NOTIFICATION_TRANSLATION_CHANGED to every node (parents first).
 *  Engine classes can react in `_translation_changed()` (runs before the script's _notification). */
function notify_translation_changed() {
  const t = SceneTree.instance;
  if (!t || !t.root) return;
  const walk = (n) => {
    try {
      if (typeof n._translation_changed === 'function') n._translation_changed();
      n.notification(NOTIFICATION_TRANSLATION_CHANGED);
    } catch (e) { push_error(String(e && e.stack || e)); }
    for (const c of n._children.slice()) walk(c);
  };
  walk(t.root);
}

// ------------------------------------------------------------------ scripts
const _scripts = new Map();        // res path -> class
const _script_info = new Map();    // class -> {path, global_name}
/** game/registry.js: register_script('res://scripts/v3/world/sim.gd', Sim) for a
 *  `class_name` file; pass '' as global_name for a file without class_name. */
export function register_script(path, cls, global_name = undefined) {
  if (typeof cls !== 'function') { push_error(`register_script: ${path} is not a class.`); return; }
  const p = simplify_path(path);
  _scripts.set(p, cls);
  _script_info.set(cls, { path: p, global_name: global_name === undefined ? cls.name : String(global_name) });
}
export function register_scripts(map) { for (const k of Object.keys(map)) register_script(k, map[k]); }
export function get_script_path(cls) { const i = _script_info.get(cls); return i ? i.path : ''; }
ProjectSettings._class_list_provider = () => {
  const out = [];
  for (const [cls, info] of _script_info) {
    if (!info.global_name) continue;
    const base = Object.getPrototypeOf(cls);
    out.push({ class: info.global_name, path: info.path, base: base && base !== Function.prototype ? (_script_info.get(base)?.global_name || base.gd_class || base.name) : '',
      language: 'GDScript', icon: '', is_abstract: false, is_tool: false });
  }
  return out;
};
// Script API on classes: load("res://x.gd") and node.get_script() both give the
// class itself, so scr.new(), scr.can_instantiate(), scr.get_global_name() and
// scr.get_script_constant_map() work on any class (non-enumerable additions).
{
  const FP = Function.prototype;
  const def = (k, f) => { if (!Object.prototype.hasOwnProperty.call(FP, k)) Object.defineProperty(FP, k, { value: f, writable: true, configurable: true, enumerable: false }); };
  def('new', function (...a) { return new this(...a); });
  def('can_instantiate', function () { return typeof this.prototype === 'object' && this.prototype !== null; });
  def('get_global_name', function () { const i = _script_info.get(this); return i ? i.global_name : ''; });
  def('get_path', function () { const i = _script_info.get(this); return i ? i.path : ''; });
  def('get_base_script', function () { const p = Object.getPrototypeOf(this); return _script_info.has(p) ? p : null; });
  def('get_instance_base_type', function () {
    for (let c = this; c && c !== FP; c = Object.getPrototypeOf(c)) if (!_script_info.has(c)) return c.gd_class || c.name;
    return '';
  });
  def('instance_has', function (o) { return o instanceof this; });
  def('is_tool', function () { return false; });
  def('is_abstract', function () { return false; });
  def('has_source_code', function () { return false; });
  def('get_script_signal_list', function () { return []; });
  def('has_script_signal', function () { return false; });
  /** Constants: own static fields whose names do not start with a lower-case
   *  letter or '_' (static vars do); a class may list them in `static __constants`. */
  def('get_script_constant_map', function () {
    const names = Array.isArray(this.__constants) ? this.__constants : Object.keys(this).filter(k => !/^[a-z_]/.test(k));
    const out = {};
    for (const k of names) out[k] = this[k];
    return out;
  });
  if (!Object.prototype.hasOwnProperty.call(FP, 'resource_path')) {
    Object.defineProperty(FP, 'resource_path', {
      get() { const i = _script_info.get(this); return i ? i.path : ''; },
      set(v) { const i = _script_info.get(this); if (i) i.path = String(v); },
      configurable: true, enumerable: false,
    });
  }
}
/** Script / GDScript: `x instanceof Script` is true for any class (scripts are classes here). */
export class Script extends Resource {
  static [Symbol.hasInstance](v) {
    if (typeof v === 'function') return typeof v.prototype === 'object' && v.prototype !== null;
    return Function.prototype[Symbol.hasInstance].call(this, v);
  }
}
export class GDScript extends Script {}

// ------------------------------------------------------------------ resource registry
const _entries = new Map();        // res path -> entry
const _quiet = new Set();          // manifest omitted / missing: exist() false, no errors
const _formats = new Map();        // type -> {prepare, shell, make}
let _boot_time = Date.now() / 1000;
let _manifest_url = '';
let _base_url = '';
let _fetcher = null;
const _font_classes = { file: null, variation: null };

const EXT_TYPE = { png: 'texture', jpg: 'texture', jpeg: 'texture', webp: 'texture', svg: 'texture', bmp: 'texture', gif: 'texture',
  wav: 'audio', ogg: 'audio', mp3: 'audio', m4a: 'audio', aac: 'audio', opus: 'audio', flac: 'audio',
  glb: 'glb', gltf: 'glb', ttf: 'font', otf: 'font', woff: 'font', woff2: 'font', json: 'json',
  tres: 'text', res: 'text', po: 'text', cfg: 'text', gdshader: 'text', gdshaderinc: 'text', godot: 'text', txt: 'text', csv: 'text', md: 'text' };
const ext_of = (p) => { const m = /\.([A-Za-z0-9]+)$/.exec(p); return m ? m[1].toLowerCase() : ''; };

/** Other layers: register_format('glb', {prepare: async (bytes, path, entry) => resource,
 *  shell?: (path, entry) => resource}) replaces the default handling of that manifest type. */
export function register_format(type, handler) { _formats.set(type, handler); }

function res_paths() { return [..._entries.keys()].filter(p => _entries.get(p).state !== 'failed').concat([..._scripts.keys()]); }
function res_file_exists(p) {
  if (_scripts.has(p)) return true;
  const e = _entries.get(p);
  return !!e && e.state !== 'failed';
}
/** Bytes of a res:// file for FileAccess (text and data entries keep theirs). */
function res_bytes(p) {
  const e = _entries.get(p);
  if (!e || e.state !== 'ready') return null;
  if (e.raw) return e.raw;
  if (typeof e.text === 'string') { e.raw = utf8_encode(e.text); return e.raw; }
  return null;
}
function entry_text(e) {
  if (typeof e.text === 'string') return e.text;
  if (e.raw) return utf8_decode(e.raw) || '';
  return null;
}
function add_entry(path, info) {
  const p = simplify_path(path);
  const type = info.type === 'icon' ? 'texture' : (info.type || EXT_TYPE[ext_of(p)] || 'binary');
  const e = { path: p, type, info, url: info.url ? resolve_url(info.url) : '', boot: info.boot !== false,
    state: 'listed', raw: null, text: null, res: null, promise: null };
  _entries.set(p, e);
  return e;
}
function resolve_url(u) {
  if (/^[a-z]+:/i.test(u) || u.startsWith('/')) return u;
  if (!_base_url) return u;
  try { return new URL(u, _base_url).href; } catch { return _base_url.replace(/\/?$/, '/') + u; }
}

async function default_fetch(url, as) {
  if (typeof G.fetch !== 'function') throw new Error('no fetch');
  const r = await G.fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  if (as === 'text') return r.text();
  if (as === 'json') return r.json();
  if (as === 'blob') return r.blob();
  return r.arrayBuffer();
}
/** Fetch with retries: a dropped connection on a phone network must not stall the
 *  boot. Three more tries, 0.4 s / 1.2 s / 3.6 s apart; a 404 is not retried. */
const get = async (url, as) => {
  const f = _fetcher || default_fetch;
  let delay = 400;
  for (let attempt = 0; ; attempt++) {
    try { return await f(url, as); } catch (err) {
      const msg = String((err && err.message) || err);
      if (attempt >= 3 || /\b404\b/.test(msg)) throw err;
      push_warning(`fetch ${url} failed (${msg}); retry ${attempt + 1}/3`);
      await new Promise((r) => setTimeout(r, delay));
      delay *= 3;
    }
  }
};

function can_play(mime) {
  try {
    const a = G.document && G.document.createElement ? G.document.createElement('audio') : null;
    return !!(a && a.canPlayType && a.canPlayType(mime));
  } catch { return false; }
}
function audio_class(path) {
  const x = ext_of(path);
  return x === 'wav' ? AudioStreamWAV : x === 'mp3' ? AudioStreamMP3 : AudioStreamOggVorbis;
}
/** MP3 twin: loop and play the real samples whatever the decoder did with the encoder padding. */
function mp3_skip(stream, info) {
  const m = info.mp3;
  const b = stream._buffer;
  if (!m || !b) return;
  const rate = m.rate || info.rate || 44100;
  const exact = m.samples / rate, padded = (m.frames * m.frame_samples) / rate;
  if (Math.abs(b.duration - exact) <= 0.003) stream._skip = 0;
  else if (Math.abs(b.duration - padded) <= 0.01) stream._skip = m.skip_samples / rate;
  else stream._skip = Math.max(0, Math.min(m.skip_samples / rate, b.duration - exact));
}

async function load_entry(e) {
  if (e.state === 'ready' || e.state === 'failed') return;
  e.state = 'loading';
  const fmt = _formats.get(e.type);
  const info = e.info;
  try {
    if (fmt && fmt.prepare) {
      const bytes = as_u8(await get(e.url, 'arraybuffer'));
      e.res = await fmt.prepare(bytes, e.path, e);
      if (e.res && !e.res.resource_path) { try { e.res.resource_path = e.path; } catch { /* ignore */ } }
    } else if (e.type === 'audio') {
      await load_audio(e);
    } else if (e.type === 'texture') {
      await load_texture(e);
    } else if (e.type === 'font') {
      await load_font(e);
    } else if (e.type === 'glb') {
      e.raw = as_u8(await get(e.url, 'arraybuffer'));
    } else if (e.type === 'json' || e.type === 'text') {
      e.text = await get(e.url, 'text');
      if (ext_of(e.path) === 'po') e.res = parse_po(e.text, e.path);
      else if (e.path === 'res://project.godot') apply_project_godot(e.text);
    } else {
      e.raw = as_u8(await get(e.url, 'arraybuffer'));
    }
    e.state = 'ready';
  } catch (err) {
    e.state = 'failed';
    push_error(`Failed loading resource: ${e.path} (${e.url}): ${err && err.message || err}`);
  }
}
async function load_audio(e) {
  const info = e.info;
  const s = e.res || (e.res = make_shell(e));
  const meta = { length: info.samples && info.rate ? info.samples / info.rate : (info.duration || 0), mix_rate: info.rate,
    stereo: (info.channels || 1) > 1, import: info.import || {} };
  if (info.loop !== undefined) {
    if (s instanceof AudioStreamWAV) {
      if (info.loop && meta.import['edit/loop_mode'] === undefined) Object.assign(meta.import, { 'edit/loop_mode': 2, 'edit/loop_begin': 0, 'edit/loop_end': -1 });
    } else Object.assign(meta.import, { loop: !!info.loop, loop_offset: info.loop_offset || 0 });
  }
  const cands = [];
  const ogg_ok = can_play('audio/ogg; codecs="vorbis"');
  const main_is_ogg = /\.ogg$/i.test(e.url);
  if (!(main_is_ogg && !ogg_ok && info.alt)) cands.push([e.url, null]);
  if (info.alt) cands.push([resolve_url(info.alt), info.mp3 || null]);
  if (!cands.length) cands.push([e.url, null]);
  let last = null;
  for (const [url, mp3] of cands) {
    try {
      const bytes = as_u8(await get(url, 'arraybuffer'));
      s._set_data(bytes, meta);
      s._skip = 0;
      const b = await s._decode();
      if (b && mp3) mp3_skip(s, info);
      if (b || !G.AudioContext && !G.webkitAudioContext) return;
      last = new Error('the browser could not decode it');
    } catch (err) { last = err; }
  }
  throw last || new Error('no source');
}
async function load_texture(e) {
  const t = e.res || (e.res = make_shell(e));
  t.load_path = e.url;
  if (!G.document || !G.document.createElement) {
    if (typeof G.createImageBitmap === 'function') {
      const blob = await get(e.url, 'blob');
      t._set_source(await G.createImageBitmap(blob));
    }
    return;   // no decoder here (tests): the texture stays empty
  }
  // load / error events, not img.decode(): decode() does not settle in a background tab
  const img = G.document.createElement('img');
  img.decoding = 'async';
  const done = new Promise((ok, no) => { img.onload = () => ok(); img.onerror = () => no(new Error('image decode failed')); });
  if (_fetcher) {
    const blob = await get(e.url, 'blob');
    img.src = URL.createObjectURL(blob instanceof G.Blob ? blob : new G.Blob([blob]));
  } else img.src = e.url;
  await done;
  if (img.decode) img.decode().catch(() => {});   // warm the decoded copy, never waited on
  t._set_source(img);
}
/** sfnt 'name' family (16, else 1) and the 'fvar' wght range, for fonts without manifest info. */
function sfnt_info(u8) {
  const out = { family: '', wght: null };
  try {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const n = dv.getUint16(4);
    const tables = {};
    for (let i = 0; i < n; i++) {
      const o = 12 + i * 16;
      tables[String.fromCharCode(u8[o], u8[o + 1], u8[o + 2], u8[o + 3])] = dv.getUint32(o + 8);
    }
    if (tables.name !== undefined) {
      const t = tables.name, count = dv.getUint16(t + 2), str = t + dv.getUint16(t + 4);
      let best = null;
      for (let i = 0; i < count; i++) {
        const r = t + 6 + i * 12;
        const pid = dv.getUint16(r), nid = dv.getUint16(r + 6), len = dv.getUint16(r + 8), off = dv.getUint16(r + 10);
        if (nid !== 1 && nid !== 16) continue;
        let s = '';
        if (pid === 3 || pid === 0) for (let k = 0; k < len; k += 2) s += String.fromCharCode(dv.getUint16(str + off + k));
        else for (let k = 0; k < len; k++) s += String.fromCharCode(u8[str + off + k]);
        if (!best || nid === 16) best = s;
      }
      out.family = best || '';
    }
    if (tables.fvar !== undefined) {
      const t = tables.fvar, aoff = dv.getUint16(t + 4), cnt = dv.getUint16(t + 8), size = dv.getUint16(t + 10);
      for (let i = 0; i < cnt; i++) {
        const a = t + aoff + i * size;
        if (String.fromCharCode(u8[a], u8[a + 1], u8[a + 2], u8[a + 3]) === 'wght') {
          out.wght = [dv.getInt32(a + 4) / 65536, dv.getInt32(a + 8) / 65536, dv.getInt32(a + 12) / 65536];
        }
      }
    }
  } catch { /* not sfnt */ }
  return out;
}
/** Stand-ins when the 2D layer's text.js is not there. */
export class FontFileStandIn extends Resource {
  constructor() { super(); this.data = null; this.font_name = ''; this.font_weight = 400; this.fallbacks = []; this._face = null; }
}
export class FontVariationStandIn extends Resource {
  constructor() { super(); this.base_font = null; this.fallbacks = []; this.variation_opentype = new Map(); this.spacing_glyph = 0; this.variation_embolden = 0; }
}
async function load_font(e) {
  const bytes = as_u8(await get(e.url, 'arraybuffer'));
  const si = sfnt_info(bytes);
  const family = e.info.family || si.family || e.path.replace(/^.*\/|\.[^.]+$/g, '');
  const ax = e.info.axes && e.info.axes.wght ? e.info.axes.wght : si.wght;
  const desc = ax ? { weight: `${Math.round(ax[0])} ${Math.round(ax[ax.length - 1])}` } : {};
  e.raw = bytes;
  const FF = ClassDB._get('FontFile');
  if (FF && typeof FF.prototype._set_data === 'function') {
    // text.js parses the metrics and registers its own FontFace (family gdf_<file>_<id>)
    const f = new FF();
    f._set_data(bytes, e.path);
    set_property(f, 'resource_path', e.path);
    set_property(f, 'font_name', family);   // Godot reads the family from the file ("Baloo 2")
    if (f._ready && f._ready.then) await f._ready;
    e.res = f;
    return;
  }
  // no 2D layer: a stand-in, and the face under its real family for CSS users
  let face = null;
  if (G.FontFace && G.document && G.document.fonts) {
    face = new G.FontFace(family, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), desc);
    await face.load();
    G.document.fonts.add(face);
  }
  const f = new FontFileStandIn();
  f.resource_path = e.path;
  f.data = bytes;
  f.font_name = family;
  f._face = face;
  e.res = f;
}
/** Resource shells for lazy entries: the object exists at once and fills in later. */
function make_shell(e) {
  const fmt = _formats.get(e.type);
  if (fmt && fmt.shell) return fmt.shell(e.path, e);
  if (e.type === 'audio') {
    const s = new (audio_class(e.path))();
    s.resource_path = e.path;
    const i = e.info;
    if (i.duration || (i.samples && i.rate)) {
      s._length = i.samples && i.rate ? i.samples / i.rate : i.duration;
      if (s instanceof AudioStreamWAV) { s.mix_rate = i.rate || s.mix_rate; s._frames = i.samples || Math.round(s._length * s.mix_rate); s.stereo = (i.channels || 1) > 1; }
    }
    // loop flags from the .import file (the manifest copies them)
    if (s instanceof AudioStreamWAV) { if (i.loop) { s.loop_mode = 1; s.loop_begin = 0; s.loop_end = s._frames; } }
    else if (i.loop !== undefined) { s.loop = !!i.loop; s.loop_offset = +(i.loop_offset || 0); }
    return s;
  }
  if (e.type === 'texture') {
    const t = new CompressedTexture2D();
    t.resource_path = e.path;
    t._w = e.info.width | 0; t._h = e.info.height | 0;
    return t;
  }
  return null;
}
function apply_project_godot(text) {
  const cf = new ConfigFile();
  if (cf._parse(text, 'res://project.godot') !== OK) return;
  const vals = {};
  for (const s of cf.get_sections()) for (const k of cf.get_section_keys(s)) vals[s ? `${s}/${k}` : k] = cf.get_value(s, k);
  ProjectSettings._apply(vals);
}

/** ResourceLoader singleton. */
class _ResourceLoader extends GObject {
  constructor() {
    super();
    Object.assign(this, { THREAD_LOAD_INVALID_RESOURCE: 0, THREAD_LOAD_IN_PROGRESS: 1, THREAD_LOAD_FAILED: 2, THREAD_LOAD_LOADED: 3,
      CACHE_MODE_IGNORE: 0, CACHE_MODE_REUSE: 1, CACHE_MODE_REPLACE: 2, CACHE_MODE_IGNORE_DEEP: 3, CACHE_MODE_REPLACE_DEEP: 4 });
  }
  exists(path, _type_hint = '') {
    const p = simplify_path(path);
    return res_file_exists(p);
  }
  load(path, type_hint = '', cache_mode = 1) { return load_resource(path, type_hint, cache_mode); }
  has_cached(path) { const e = _entries.get(simplify_path(path)); return !!(e && e.res) || _scripts.has(simplify_path(path)); }
  get_cached_ref(path) { return this.has_cached(path) ? this.load(path) : null; }
  load_threaded_request(path) {
    const e = _entries.get(simplify_path(path));
    if (!e) return ERR_FILE_NOT_FOUND;
    if (e.state === 'listed') e.promise = load_entry(e);
    return OK;
  }
  load_threaded_get_status(path, progress = null) {
    const p = simplify_path(path);
    if (_scripts.has(p)) { if (Array.isArray(progress)) progress[0] = 1; return 3; }
    const e = _entries.get(p);
    if (!e) return 0;
    if (Array.isArray(progress)) progress[0] = e.state === 'ready' ? 1 : 0;
    return e.state === 'ready' ? 3 : e.state === 'failed' ? 2 : 1;
  }
  load_threaded_get(path) { return this.load(path); }
  /** Not Godot: resolves when the entry has loaded (true) or failed (false). */
  async when_ready(path) {
    const e = _entries.get(simplify_path(path));
    if (!e) return false;
    if (e.state === 'listed') e.promise = load_entry(e);
    if (e.promise) await e.promise;
    return e.state === 'ready';
  }
  get_dependencies() { return []; }
  get_recognized_extensions_for_type(type) {
    const want = { Texture2D: 'texture', AudioStream: 'audio', PackedScene: 'glb', Font: 'font', JSON: 'json' }[type];
    return Object.keys(EXT_TYPE).filter(x => !want || EXT_TYPE[x] === want);
  }
  get_resource_uid() { return -1; }
  set_abort_on_missing_resources() {}
  add_resource_format_loader() {}
  remove_resource_format_loader() {}
  list_directory(path) { const e = dir_entries(path); return [...e.dirs.map(d => d + '/'), ...e.files]; }
}
export const ResourceLoader = new _ResourceLoader();
Engine.register_singleton('ResourceLoader', ResourceLoader);

class _ResourceSaver extends GObject {
  save() { warn_once('saver', 'ResourceSaver.save is not available on the web.'); return ERR_UNAVAILABLE; }
  get_recognized_extensions() { return []; }
}
export const ResourceSaver = new _ResourceSaver();
Engine.register_singleton('ResourceSaver', ResourceSaver);

/** A .glb before the 3D layer has registered its loader: instantiate() asks
 *  PendingScene.instantiate_hook(scene) (the raw bytes are in scene._bytes). */
export class PendingScene extends Resource {
  constructor(path = '', bytes = null) { super(); this.resource_path = path; this._bytes = bytes; }
  instantiate(_edit_state = 0) {
    if (typeof PendingScene.instantiate_hook === 'function') return PendingScene.instantiate_hook(this);
    warn_once('scene_hook', `${this.resource_path}: no glTF loader registered (register_format('glb', ...)); instantiate() returns null.`);
    return null;
  }
  can_instantiate() { return typeof PendingScene.instantiate_hook === 'function'; }
}
PendingScene.instantiate_hook = null;

function load_resource(path, type_hint = '', cache_mode = 1) {
  const p = simplify_path(path);
  if (_scripts.has(p)) return _scripts.get(p);
  const e = _entries.get(p);
  if (!e) {
    if (!_quiet.has(p)) push_error(`Resource file not found: ${p} (expected type: ${type_hint})`);
    return null;
  }
  if (e.state === 'failed') return null;
  if (e.res && cache_mode !== 0 && cache_mode !== 3) return e.res;
  if (e.state !== 'ready') {
    if (e.state === 'listed') e.promise = load_entry(e);
    const shell = e.res || (e.res = make_shell(e));
    if (!shell) warn_once('lazy_' + p, `${p} is still loading; load() returned null (use ResourceLoader.when_ready / load_threaded_request).`);
    return shell;
  }
  let r = null;
  const x = ext_of(p);
  if (e.type === 'json') {
    r = new JSON_();
    r.parse(entry_text(e) || '');
  } else if (e.type === 'glb') {
    r = new PendingScene(p, e.raw);
  } else if (e.type === 'text' && (x === 'tres' || x === 'res')) {
    r = load_tres(e);
  } else if (e.type === 'text' && (x === 'gdshader' || x === 'gdshaderinc')) {
    const S = ClassDB._get('Shader');
    r = S ? new S() : new Resource();
    set_property(r, 'code', entry_text(e));
  } else if (e.res) {
    r = e.res;
  } else {
    push_error(`No loader found for resource: ${p} (expected type: ${type_hint})`);
    return null;
  }
  if (r) { try { if (!r.resource_path) r.resource_path = p; } catch { /* getter only */ } }
  if (cache_mode !== 0 && cache_mode !== 3) e.res = r;
  return r;
}
/** .tres: ext_resource / sub_resource / [resource], objects by type through ClassDB. */
function load_tres(e) {
  const subs = new Map(), exts = new Map();
  let main = null, target = null;
  const make = (type) => {
    if (ClassDB.class_exists(type)) return ClassDB.instantiate(type);
    if (type === 'FontVariation') return new FontVariationStandIn();
    if (type === 'FontFile') return new FontFileStandIn();
    warn_once('tres_' + type, `${e.path}: ${type} is not a registered class on the web; using a plain Resource.`);
    return new Resource();
  };
  const parser = new VariantParser(entry_text(e) || '', e.path, {
    ext: (id) => exts.get(id) ?? null,
    sub: (id) => subs.get(id) ?? null,
    res: (path) => load_resource(path),
  });
  let header_type = 'Resource';
  try {
    parser.parse_statements(false, (tag) => {
      const f = tag.fields;
      if (tag.name === 'gd_resource') header_type = f.type || 'Resource';
      else if (tag.name === 'ext_resource') {
        const p = simplify_path(f.path || '');
        exts.set(String(f.id), _quiet.has(p) ? null : load_resource(p, f.type || ''));
        target = null;
      } else if (tag.name === 'sub_resource') {
        target = make(f.type);
        subs.set(String(f.id), target);
      } else if (tag.name === 'resource') {
        main = target = make(header_type);
      } else target = null;
    }, (key, value) => {
      if (!target) return;
      if (Array.isArray(value)) value = value.filter(v => v !== null && v !== undefined || false);
      set_property(target, key, value);
    });
  } catch (err) {
    if (!(err instanceof ParseError)) throw err;
    push_error(`Parse error in ${e.path}:${parser.line}: ${err.message}`);
    return null;
  }
  return main;
}

/** GDScript load() / preload(): synchronous, from the boot preload. */
export function load(path, type_hint = '', cache_mode = 1) { return load_resource(path, type_hint, cache_mode); }
export const preload = load;

ThemeDB._font_provider = () => {
  const p = ProjectSettings.get_setting('gui/theme/custom_font', '');
  return p && ResourceLoader.exists(p) ? load_resource(p) : null;
};
AudioStream._read_file = (path) => {
  const f = FileAccess.open(path, FileAccess.READ);
  return f ? f._buf.subarray(0, f._len) : null;
};

// ------------------------------------------------------------------ boot preload
// The barrel first (it has everything once it exists), then each layer file on its own.
const DEFAULT_MODULES = ['./index.js', './text.js', './canvas_item.js', './canvas_control.js', './canvas_widgets.js',
  './canvas_containers.js', './canvas_style.js', './canvas_render.js', './texture_types.js', './input.js', './node3d.js',
  './mesh.js', './material.js', './label3d.js', './curve3d.js', './picking.js', './subviewport.js', './render3d.js',
  './gltf_models.js'];
const _hooks = { set_default_font: null };
/** A lazy .glb before its bytes arrive: instantiate() gives an empty Node3D
 *  (named like the model) that receives the model's nodes once it has loaded. */
function scene_shell(PS, path) {
  const id = path.slice(path.lastIndexOf('/') + 1).replace(/\.glb$/, '');
  class LazyPackedScene extends PS {
    constructor() { super(null, id, path); this._waiting = []; }
    can_instantiate() { return true; }
    instantiate(edit_state = 0) {
      if (this._tmpl) return super.instantiate(edit_state);
      const N3 = ClassDB._get('Node3D');
      const root = N3 ? new N3() : null;
      if (!root) return null;
      root.name = id;
      root.scene_file_path = path;
      this._waiting.push(root);
      return root;
    }
    _fill(tmpl) {
      this._tmpl = tmpl;
      for (const root of this._waiting.splice(0)) {
        if (root._freed) continue;
        const real = super.instantiate();
        for (const c of real.get_children()) { real.remove_child(c); root.add_child(c); }
        const own = (n) => { for (const c of n.get_children()) { c.owner = root; own(c); } };
        own(root);
        real.free();
      }
    }
  }
  return new LazyPackedScene();
}
/** Hooks into the other layers' modules (whatever exists of them). */
function connect_module(mod) {
  ClassDB.register_module(mod);
  if (typeof mod.parse_glb === 'function' && !_formats.has('glb')) {
    register_format('glb', {
      prepare: async (bytes, path, e) => {
        const base = e.url.slice(0, e.url.lastIndexOf('/') + 1);
        const ps = await mod.parse_glb(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), path, base);
        if (e.res && e.res !== ps && typeof e.res._fill === 'function') { e.res._fill(ps._tmpl); return e.res; }
        return ps;
      },
      shell: mod.PackedScene ? (path) => scene_shell(mod.PackedScene, path) : undefined,
    });
  }
  if (mod.glb_format && !_formats.has('glb')) register_format('glb', mod.glb_format);
  if (mod.FontFile && !mod.FontFile.loader) {
    mod.FontFile.loader = (path) => { const f = FileAccess.open(path, FileAccess.READ); return f ? f._buf.subarray(0, f._len) : null; };
  }
  if (mod.ViewportTexture && !mod.ViewportTexture.image_factory) mod.ViewportTexture.image_factory = image_from_source;
  if (typeof mod.set_default_font === 'function') _hooks.set_default_font = mod.set_default_font;
}
const REPO_DIRS = ['assets/audio/', 'assets/fonts/', 'assets/textures/', 'assets/textures/narrator/', 'assets/textures/story/',
  'assets/models/', 'assets/splash/', 'data/', 'i18n/', 'config/', 'ui/'];

async function discover_repo(base, dirs) {
  const files = {};
  for (const d of dirs) {
    let html;
    try { html = await get(base + d, 'text'); } catch { continue; }
    for (const m of html.matchAll(/href="([^"?#]+)"/g)) {
      const name = decodeURIComponent(m[1]);
      if (name.endsWith('/') || name.startsWith('.') || name.includes('/')) continue;
      const x = ext_of(name);
      if (!EXT_TYPE[x] || x === 'md' || x === 'txt' || /\.local\.cfg$|\.example$/.test(name)) continue;
      files['res://' + d + name] = { url: base + d + name, type: EXT_TYPE[x], boot: EXT_TYPE[x] !== 'audio', from_repo: true };
    }
  }
  return { format: 1, files };
}
/** Loads the boot set of the manifest (and starts the rest in the background).
 *    manifest: an object, a URL, or omitted (web/assets/manifest.json next to this
 *              file's ../../); without a manifest the repo's own folders are
 *              listed through the dev server (python3 -m http.server) for tests.
 *    onProgress(fraction, {loaded_bytes, total_bytes, files_done, files_total, path})
 *    opts: {fetch(url, as) -> Promise<ArrayBuffer|string|Blob>, base_url,
 *           modules: [...other layers' files to import first], background: true,
 *           only: (path) => bool, repo_dirs: [...]}
 *  Resolves to {loaded, failed: [paths], lazy: Promise}. */
export async function preload_all(manifest = undefined, onProgress = null, opts = {}) {
  _fetcher = opts.fetch || null;
  _boot_time = Date.now() / 1000;
  let man = manifest;
  const here = (() => { try { return import.meta.url; } catch { return ''; } })();
  if (man === undefined || typeof man === 'string') {
    _manifest_url = typeof man === 'string' ? man : (here ? new URL('../../assets/manifest.json', here).href : 'assets/manifest.json');
    try { man = await get(_manifest_url, 'json'); } catch (err) {
      push_warning(`preload_all: no manifest at ${_manifest_url} (${err && err.message || err}); loading the repo's own files.`);
      man = null;
    }
  }
  if (man) {
    _base_url = opts.base_url || (_manifest_url ? new URL('../', _manifest_url).href : '');
  } else {
    const repo = opts.base_url || (here ? new URL('../../../', here).href : '');
    _base_url = repo;
    man = await discover_repo(repo, opts.repo_dirs || REPO_DIRS);
  }
  if (man.omitted) for (const k of Object.keys(man.omitted)) _quiet.add(simplify_path(k));
  if (man.missing) for (const k of Object.keys(man.missing)) _quiet.add(simplify_path(k));
  const files = Array.isArray(man.files) ? Object.fromEntries(man.files.map(f => [f.path, f])) : (man.files || {});
  for (const k of Object.keys(files)) {
    if (opts.only && !opts.only(k)) continue;
    if (!_entries.has(simplify_path(k))) add_entry(k, files[k]);
  }
  // other layers first: their classes (ClassDB) and format handlers
  for (const m of (opts.modules || DEFAULT_MODULES)) {
    let mod = null;
    try { mod = await import(m); } catch { /* that layer is not there (yet) */ }
    if (mod) connect_module(mod);
  }
  const all = [..._entries.values()].filter(e => e.state === 'listed');
  const boot = all.filter(e => e.boot);
  const lazy = all.filter(e => !e.boot);
  // audio and texture shells exist from the start, so load() of a lazy one works
  for (const e of lazy) if (!e.res) e.res = make_shell(e);
  const size = (e) => e.info.bytes || e.info.size || 1;
  const total = boot.reduce((t, e) => t + size(e), 0);
  let done = 0, nfiles = 0;
  const run = async (list, conc, report) => {
    let i = 0;
    const worker = async () => {
      while (i < list.length) {
        const e = list[i++];
        if (e.state === 'listed') e.promise = load_entry(e);
        await e.promise;
        if (report) {
          done += size(e); nfiles++;
          if (onProgress) { try { onProgress(total ? done / total : 1, { loaded_bytes: done, total_bytes: total, files_done: nfiles, files_total: list.length, path: e.path }); } catch { /* ignore */ } }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(conc, list.length) }, worker));
  };
  await run(boot, opts.concurrency || 8, true);
  // project translations (internationalization/locale/translations)
  for (const p of ProjectSettings.get_setting('internationalization/locale/translations', []) || []) {
    const t = ResourceLoader.exists(p) ? load_resource(p) : null;
    if (t instanceof Translation) TranslationServer.add_translation(t);
  }
  // the project font becomes the theme's default font (Godot: gui/theme/custom_font)
  const theme_font = ThemeDB._font_provider();
  if (theme_font && _hooks.set_default_font) _hooks.set_default_font(theme_font);
  const lazy_p = opts.background === false ? Promise.resolve() : run(lazy, 4, false);
  return { loaded: boot.filter(e => e.state === 'ready').length, failed: boot.filter(e => e.state === 'failed').map(e => e.path), lazy: lazy_p };
}
/** Tests: forget every registered file (scripts stay). */
export function _reset_resources() { _entries.clear(); _quiet.clear(); _formats.clear(); _fetcher = null; }

// ------------------------------------------------------------------ Crypto, Marshalls
export class Crypto extends RefCounted {
  generate_random_bytes(size) { return packed_bytes(random_bytes(Math.max(0, size | 0))); }
  generate_rsa() { warn_once('rsa', 'Crypto.generate_rsa is not available on the web.'); return null; }
  generate_self_signed_certificate() { return null; }
  sign() { return packed_bytes([]); }
  verify() { return false; }
  encrypt() { return packed_bytes([]); }
  decrypt() { return packed_bytes([]); }
  hmac_digest() { warn_once('hmac', 'Crypto.hmac_digest is not available on the web.'); return packed_bytes([]); }
  constant_time_compare(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; }
}
class _Marshalls extends GObject {
  raw_to_base64(bytes) { return base64_encode(as_u8(bytes)); }
  base64_to_raw(s) { return packed_bytes(base64_decode(s)); }
  utf8_to_base64(s) { return base64_encode(utf8_encode(s)); }
  base64_to_utf8(s) { return utf8_decode(base64_decode(s)) || ''; }
  variant_to_base64(v) { return this.utf8_to_base64(var_to_str(v)); }
  base64_to_variant(s) { return str_to_var(this.base64_to_utf8(s)); }
}
export const Marshalls = new _Marshalls();
Engine.register_singleton('Marshalls', Marshalls);

for (const c of [ConfigFile, FileAccess, DirAccess, Image, ImageTexture, CompressedTexture2D, Translation, Crypto, Script, GDScript]) ClassDB.register_class(c);
