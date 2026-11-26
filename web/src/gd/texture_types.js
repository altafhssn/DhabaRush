// Gradient, GradientTexture1D/2D and AtlasTexture (Texture2D interface:
// _source() for the 2D layer, _three() for 3D). Pixels follow Godot 4.7's
// gradient_texture.cpp (offset per pixel x / (w - 1), RGBA8 rounded as Image.set_pixel).
import { Resource } from './object.js';
import { Vector2, Rect2 } from './math.js';
import { Color } from './color.js';
import { Texture2D, make_canvas } from './texture.js';

export class Gradient extends Resource {
  static GRADIENT_INTERPOLATE_LINEAR = 0; static GRADIENT_INTERPOLATE_CONSTANT = 1; static GRADIENT_INTERPOLATE_CUBIC = 2;
  static GRADIENT_COLOR_SPACE_SRGB = 0; static GRADIENT_COLOR_SPACE_LINEAR_SRGB = 1; static GRADIENT_COLOR_SPACE_OKLAB = 2;
  constructor() {
    super();
    this.add_signals('changed');
    this._pts = [{ offset: 0, color: new Color(0, 0, 0, 1) }, { offset: 1, color: new Color(1, 1, 1, 1) }];
    this.interpolation_mode = 0;
    this.interpolation_color_space = 0;
    this._version = 0;
  }
  _touch() { this._version++; this.changed.emit(); }
  get offsets() { return this._pts.map(p => p.offset); }
  set offsets(a) {
    const n = a.length;
    while (this._pts.length < n) this._pts.push({ offset: 0, color: new Color(0, 0, 0, 1) });
    this._pts.length = n;
    for (let i = 0; i < n; i++) this._pts[i].offset = +a[i];
    this._touch();
  }
  get colors() { return this._pts.map(p => p.color.copy()); }
  set colors(a) {
    const n = a.length;
    while (this._pts.length < n) this._pts.push({ offset: 1, color: new Color(0, 0, 0, 1) });
    this._pts.length = n;
    for (let i = 0; i < n; i++) this._pts[i].color = a[i].copy();
    this._touch();
  }
  get_point_count() { return this._pts.length; }
  add_point(offset, color) { this._pts.push({ offset, color: color.copy() }); this._touch(); }
  remove_point(i) { if (this._pts.length > 1) { this._pts.splice(i, 1); this._touch(); } }
  set_offset(i, o) { if (this._pts[i]) { this._pts[i].offset = o; this._touch(); } }
  get_offset(i) { return this._pts[i] ? this._pts[i].offset : 0; }
  set_color(i, c) { if (this._pts[i]) { this._pts[i].color = c.copy(); this._touch(); } }
  get_color(i) { return this._pts[i] ? this._pts[i].color.copy() : new Color(0, 0, 0, 1); }
  reverse() { for (const p of this._pts) p.offset = 1 - p.offset; this._touch(); }
  _sorted() { return this._pts.slice().sort((a, b) => a.offset - b.offset); }
  _lerp(a, b, t) {
    if (this.interpolation_color_space === 1) return a.srgb_to_linear().lerp(b.srgb_to_linear(), t).linear_to_srgb();
    return a.lerp(b, t);
  }
  sample(ofs) {
    const P = this._sorted();
    if (!P.length) return new Color(0, 0, 0, 1);
    let low = 0, high = P.length - 1, mid = 0;
    while (low <= high) {
      mid = (low + high) >> 1;
      if (P[mid].offset > ofs) high = mid - 1;
      else if (P[mid].offset < ofs) low = mid + 1;
      else return P[mid].color.copy();
    }
    if (P[mid].offset > ofs) mid--;
    const first = mid, second = mid + 1;
    if (second >= P.length) return P[P.length - 1].color.copy();
    if (first < 0) return P[0].color.copy();
    const a = P[first], b = P[second];
    const t = (ofs - a.offset) / (b.offset - a.offset);
    if (this.interpolation_mode === 1) return a.color.copy();
    if (this.interpolation_mode === 2) {
      const p0 = P[Math.max(first - 1, 0)].color, p3 = P[Math.min(second + 1, P.length - 1)].color;
      const c = (k) => { const f = a.color[k], g = b.color[k], pre = p0[k], post = p3[k];
        return 0.5 * ((f * 2) + (-pre + g) * t + (2 * pre - 5 * f + 4 * g - post) * t * t + (-pre + 3 * f - 3 * g + post) * t * t * t); };
      return new Color(c('r'), c('g'), c('b'), c('a'));
    }
    return this._lerp(a.color, b.color, t);
  }
  get_color_at_offset(ofs) { return this.sample(ofs); }
}

/** Shared base: pixels computed once per version, canvas + THREE texture on demand. */
class GeneratedTexture extends Texture2D {
  constructor() { super(); this._cache_ver = -1; this._canvas = null; this._px = null; }
  _key() { return ''; }
  _pixels() { return new Uint8ClampedArray(0); }
  _ensure() {
    const k = this._key();
    if (k === this._cache_ver) return;
    this._cache_ver = k;
    this._px = this._pixels();
    this._canvas = null;
    this._version++;
  }
  get_image_data() { this._ensure(); return this._px; }
  _source() {
    this._ensure();
    if (!this._canvas) {
      const w = this.get_width(), h = this.get_height();
      const c = make_canvas(w, h);
      c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(this._px), w, h), 0, 0);
      this._canvas = c;
    }
    return this._canvas;
  }
  _three() { this._ensure(); return super._three(); }
}

export class GradientTexture2D extends GeneratedTexture {
  static FILL_LINEAR = 0; static FILL_RADIAL = 1; static FILL_SQUARE = 2;
  static REPEAT_NONE = 0; static REPEAT = 1; static REPEAT_MIRROR = 2;
  constructor() {
    super();
    this.gradient = null;
    this.width = 64;
    this.height = 64;
    this.use_hdr = false;
    this.fill = 0;
    this.fill_from = new Vector2(0, 0);
    this.fill_to = new Vector2(1, 0);
    this.repeat = 0;
  }
  get_width() { return this.width; }
  get_height() { return this.height; }
  _key() {
    const g = this.gradient;
    return `${g ? g._iid + ':' + g._version : 'none'}|${this.width}|${this.height}|${this.fill}|${this.fill_from}|${this.fill_to}|${this.repeat}`;
  }
  _offset_at(x, y) {
    const f = this.fill_from, t = this.fill_to;
    if (f.x === t.x && f.y === t.y) return 0;
    const pos = new Vector2(this.width > 1 ? x / (this.width - 1) : 0, this.height > 1 ? y / (this.height - 1) : 0);
    let ofs = 0;
    if (this.fill === 0) {
      const seg = t.sub(f);
      const l2 = seg.length_squared();
      const closest = f.add(seg.mul(pos.sub(f).dot(seg) / l2));
      ofs = closest.sub(f).length() / seg.length();
      if (closest.sub(f).dot(seg) < 0) ofs = -ofs;
    } else if (this.fill === 1) {
      ofs = pos.sub(f).length() / t.sub(f).length();
    } else {
      ofs = Math.max(Math.abs(pos.x - f.x), Math.abs(pos.y - f.y)) / Math.max(Math.abs(t.x - f.x), Math.abs(t.y - f.y));
    }
    if (this.repeat === 0) ofs = Math.max(0, Math.min(1, ofs));
    else if (this.repeat === 1) { ofs = ofs % 1; if (ofs < 0) ofs = 1 + ofs; }
    else { ofs = Math.abs(ofs) % 2; if (ofs > 1) ofs = 2 - ofs; }
    return ofs;
  }
  _pixels() {
    const w = this.width, h = this.height;
    const px = new Uint8ClampedArray(w * h * 4);
    const g = this.gradient;
    const b = (v) => Math.round(Math.max(0, Math.min(255, v * 255)));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = g ? g.sample(this._offset_at(x, y)) : new Color(0, 0, 0, 1);
      const i = (y * w + x) * 4;
      px[i] = b(c.r); px[i + 1] = b(c.g); px[i + 2] = b(c.b); px[i + 3] = b(c.a);
    }
    return px;
  }
  /** Godot's get_image().get_pixel(x, y) value (for tests and code that reads pixels). */
  _get_pixel(x, y) {
    const px = this.get_image_data(), i = (y * this.width + x) * 4;
    return new Color(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255, px[i + 3] / 255);
  }
}

export class GradientTexture1D extends GeneratedTexture {
  constructor() { super(); this.gradient = null; this.width = 256; this.use_hdr = false; }
  get_width() { return this.width; }
  get_height() { return 1; }
  _key() { const g = this.gradient; return `${g ? g._iid + ':' + g._version : 'none'}|${this.width}`; }
  _pixels() {
    const w = this.width, px = new Uint8ClampedArray(w * 4), g = this.gradient;
    const b = (v) => Math.round(Math.max(0, Math.min(255, v * 255)));
    for (let x = 0; x < w; x++) {
      const c = g ? g.sample(x / Math.max(w - 1, 1)) : new Color(0, 0, 0, 1);
      px[x * 4] = b(c.r); px[x * 4 + 1] = b(c.g); px[x * 4 + 2] = b(c.b); px[x * 4 + 3] = b(c.a);
    }
    return px;
  }
}

/** A region of another texture. The 2D layer can draw `_draw_source()` (atlas
 *  source + source rect) directly; `_source()` is a cropped canvas copy. */
export class AtlasTexture extends Texture2D {
  constructor() {
    super();
    this.atlas = null;
    this.region = new Rect2();
    this.margin = new Rect2();
    this.filter_clip = false;
    this._crop = null;
    this._crop_key = '';
  }
  get_width() {
    const s = this.region.size;
    return s.x !== 0 ? s.x + this.margin.size.x : (this.atlas ? this.atlas.get_width() : 0);
  }
  get_height() {
    const s = this.region.size;
    return s.y !== 0 ? s.y + this.margin.size.y : (this.atlas ? this.atlas.get_height() : 0);
  }
  _rect() {
    const r = this.region;
    if (r.size.x === 0 || r.size.y === 0) return new Rect2(0, 0, this.atlas ? this.atlas.get_width() : 0, this.atlas ? this.atlas.get_height() : 0);
    return r;
  }
  _draw_source() {
    const src = this.atlas ? this.atlas._source() : null;
    if (!src) return null;
    const r = this._rect();
    return { src, sx: r.position.x, sy: r.position.y, sw: r.size.x, sh: r.size.y };
  }
  _source() {
    const d = this._draw_source();
    if (!d) return null;
    const key = `${this.atlas._iid}:${this.atlas._version}:${d.sx},${d.sy},${d.sw},${d.sh}`;
    if (key !== this._crop_key) {
      const c = make_canvas(Math.max(1, Math.round(d.sw)), Math.max(1, Math.round(d.sh)));
      c.getContext('2d').drawImage(d.src, d.sx, d.sy, d.sw, d.sh, 0, 0, d.sw, d.sh);
      this._crop = c;
      this._crop_key = key;
      this._version++;
    }
    return this._crop;
  }
}
