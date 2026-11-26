// Label3D and Sprite3D (SpriteBase3D). Label3D lays text out like Godot 4.7's
// label_3d.cpp (lines centred on ascent + descent, pixel units x pixel_size)
// and draws it with the 2D layer's Font (font._css / get_string_size /
// get_ascent / get_height) into a coverage canvas: red = outline, green =
// fill. A small shader colours it (modulate over outline_modulate, blended in
// sRGB like Godot's two passes), so filtering never darkens the edges.
import * as THREE from 'three';
import { Vector2, Vector3, AABB, Rect2 } from './math.js';
import { Color } from './color.js';
import { make_canvas } from './texture.js';
import { GeometryInstance3D, on_pre_render, three_color } from './node3d.js';
import { configure_patches, filtered_texture, billboard_glsl, BILLBOARD_PROJECT } from './material.js';

export const HORIZONTAL_ALIGNMENT_LEFT = 0, HORIZONTAL_ALIGNMENT_CENTER = 1, HORIZONTAL_ALIGNMENT_RIGHT = 2,
  HORIZONTAL_ALIGNMENT_FILL = 3;
export const VERTICAL_ALIGNMENT_TOP = 0, VERTICAL_ALIGNMENT_CENTER = 1, VERTICAL_ALIGNMENT_BOTTOM = 2, VERTICAL_ALIGNMENT_FILL = 3;
const MAX_CANVAS = 4096;

const __rdirty = new Set();
on_pre_render(() => {
  const list = [...__rdirty];
  __rdirty.clear();
  for (const n of list) n._update();
}, 30);

// ------------------------------------------------------------------ font access
/** When a Label3D has no font: Label3D.default_font (the platform sets the theme font,
 *  ui/main_font.tres) or, without one, this CSS (Baloo 2 ExtraBold, as main_font.tres). */
export const label_settings = {
  fallback_css: (size) => `800 ${size}px "Baloo 2", "Noto Sans Devanagari", sans-serif`,
};
let _mctx = null;
function mctx() {
  if (!_mctx) { const c = make_canvas(4, 4); _mctx = c.getContext('2d'); }
  return _mctx;
}
function css_of(font, size) { return font && typeof font._css === 'function' ? font._css(size) : label_settings.fallback_css(size); }
function metrics(font, size) {
  if (font && typeof font.get_ascent === 'function') {
    const asc = font.get_ascent(size);
    const h = typeof font.get_height === 'function' ? font.get_height(size) : asc * 1.5;
    const desc = typeof font.get_descent === 'function' ? font.get_descent(size) : h - asc;
    return { asc, desc };
  }
  const c = mctx();
  c.font = css_of(font, size);
  const m = c.measureText('Hg');
  const asc = Math.round(m.fontBoundingBoxAscent ?? size * 1.0833);
  const desc = Math.round(m.fontBoundingBoxDescent ?? size * 0.531);
  return { asc, desc };
}
function spacing(font) { return font && typeof font.spacing_glyph === 'number' ? font.spacing_glyph : 0; }
function width_of(font, size, text) {
  if (font && typeof font.get_string_size === 'function') return font.get_string_size(text, 0, -1, size).x;
  const c = mctx();
  c.font = css_of(font, size);
  return c.measureText(text).width + spacing(font) * [...text].length;
}
function slant(font) {
  const t = font && font.variation_transform;
  return t && t.x && typeof t.x.y === 'number' ? t.x.y : 0;
}

// ------------------------------------------------------------------ text shader
const LABEL_VS = (bb) => `
${bb ? billboard_glsl(bb, true) : ''}
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 transformed = position;
  ${bb ? BILLBOARD_PROJECT : 'vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 ); gl_Position = projectionMatrix * mvPosition;'}
}`;
const LABEL_FS = `
uniform sampler2D map;
uniform vec4 fill_color;
uniform vec4 outline_color;
uniform float alpha_cut;
varying vec2 vUv;
vec3 gd_srgb2lin( vec3 c ) { return mix( c / 12.92, pow( ( c + 0.055 ) / 1.055, vec3( 2.4 ) ), step( vec3( 0.04045 ), c ) ); }
void main() {
  vec4 t = texture2D( map, vUv );
  float af = fill_color.a * t.g;
  float ao = outline_color.a * t.r;
  float a = af + ao * ( 1.0 - af );
  vec3 c = a > 0.0 ? ( fill_color.rgb * af + outline_color.rgb * ao * ( 1.0 - af ) ) / a : fill_color.rgb;
  #ifdef GD_ALPHA_CUT
  if ( a < alpha_cut ) discard;
  a = 1.0;
  #endif
  gl_FragColor = vec4( gd_srgb2lin( c ), a );
  #include <colorspace_fragment>
}`;

// ------------------------------------------------------------------ Label3D
const LABEL_DEFAULTS = {
  pixel_size: 0.005, offset: new Vector2(0, 0), billboard: 0, double_sided: true, no_depth_test: false, fixed_size: false,
  alpha_cut: 0, alpha_scissor_threshold: 0.5, alpha_hash_scale: 1, alpha_antialiasing_mode: 0, alpha_antialiasing_edge: 0,
  texture_filter: 3, render_priority: 0, outline_render_priority: -1, modulate: new Color(1, 1, 1, 1),
  outline_modulate: new Color(0, 0, 0, 1), text: '', font: null, font_size: 32, outline_size: 12,
  horizontal_alignment: 1, vertical_alignment: 1, uppercase: false, line_spacing: 0, autowrap_mode: 0,
  justification_flags: 163, width: 500, text_direction: 0, language: '', structured_text_bidi_override: 0,
  structured_text_bidi_override_options: [], shaded: false,
};
const cp = (v) => (v && typeof v === 'object' && typeof v.copy === 'function' && !v._iid ? v.copy() : v);

export class Label3D extends GeometryInstance3D {
  static ALPHA_CUT_DISABLED = 0; static ALPHA_CUT_DISCARD = 1; static ALPHA_CUT_OPAQUE_PREPASS = 2; static ALPHA_CUT_HASH = 3;
  static FLAG_SHADED = 0; static FLAG_DOUBLE_SIDED = 1; static FLAG_DISABLE_DEPTH_TEST = 2; static FLAG_FIXED_SIZE = 3;
  /** Theme font used when `font` is null (set by the platform / 2D layer). */
  static default_font = null;
  constructor() {
    super();
    this._p = {};
    for (const k in LABEL_DEFAULTS) this._p[k] = cp(LABEL_DEFAULTS[k]);
    this._canvas = null;
    this._tex = null;
    this._text_key = '';
    this._box = new AABB();
    this._geo = new THREE.BufferGeometry();
    this._geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    this._geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
    this._geo.setIndex([0, 3, 2, 0, 2, 1]);
    this._mat_key = '';
    this._mat = null;
    this._quad = new THREE.Mesh(this._geo, new THREE.MeshBasicMaterial({ visible: false }));
    this._quad.matrixAutoUpdate = false;
    this._quad.userData.node = this;
    this._quad.castShadow = false;
    this._obj.add(this._quad);
    this._mark_dirty();
  }
  _mark_dirty() { __rdirty.add(this); }
  set_draw_flag(f, v) { this[['shaded', 'double_sided', 'no_depth_test', 'fixed_size'][f]] = !!v; }
  get_draw_flag(f) { return !!this._p[['shaded', 'double_sided', 'no_depth_test', 'fixed_size'][f]]; }
  generate_triangle_mesh() { return null; }
  get_aabb() { this._update(); return this._box.copy(); }
  _notification(what) { if (what === 2010) this._mark_dirty(); }   // NOTIFICATION_TRANSLATION_CHANGED
  _display_text() {
    let t = String(this._p.text ?? '');
    if (this.can_auto_translate()) t = this.tr(t);
    if (this._p.uppercase) t = t.toUpperCase();
    return t;
  }
  _lines(text, font, size) {
    const raw = text.split('\n');
    const wrap = this._p.autowrap_mode !== 0 && this._p.width > 0;
    if (!wrap) return raw;
    const out = [];
    const maxw = this._p.width;
    for (const line of raw) {
      const words = line.split(' ');
      let cur = '';
      for (const w of words) {
        const cand = cur ? cur + ' ' + w : w;
        if (cur && width_of(font, size, cand) > maxw) { out.push(cur); cur = w; } else cur = cand;
      }
      out.push(cur);
    }
    return out;
  }
  /** Rebuilds the canvas when the text layout changed, and the material always. */
  _update() {
    __rdirty.delete(this);
    const p = this._p;
    const font = p.font || Label3D.default_font, size = p.font_size;
    const text = this._display_text();
    const outline = p.outline_size > 0 && p.outline_modulate.a !== 0 ? p.outline_size : 0;
    const fv = font && font._version !== undefined ? font._version : 0;
    const key = `${text}|${font ? font._iid : 0}:${fv}|${size}|${outline}|${p.line_spacing}|${p.autowrap_mode}|${p.width}|` +
      `${p.horizontal_alignment}|${p.vertical_alignment}|${p.offset.x},${p.offset.y}|${p.pixel_size}`;
    if (key !== this._text_key) { this._text_key = key; this._layout(text, font, size, outline); }
    this._update_material();
  }
  _layout(text, font, size, outline) {
    const p = this._p, ps = p.pixel_size;
    if (!text) { this._quad.visible = false; this._box = new AABB(); return; }
    const lines = this._lines(text, font, size);
    const { asc, desc } = metrics(font, size);
    const ls = p.line_spacing;
    const widths = lines.map(l => width_of(font, size, l));
    let total_h = 0;
    for (let i = 0; i < lines.length; i++) total_h += asc + desc + ls;
    let vbegin = 0;
    if (p.vertical_alignment === VERTICAL_ALIGNMENT_CENTER) vbegin = (total_h - ls) / 2;
    else if (p.vertical_alignment === VERTICAL_ALIGNMENT_BOTTOM) vbegin = total_h - ls;
    let oy = vbegin + p.offset.y;
    const top = oy;
    const placed = [];
    for (let i = 0; i < lines.length; i++) {
      let x = 0;
      const w = widths[i];
      if (p.horizontal_alignment === HORIZONTAL_ALIGNMENT_CENTER || p.horizontal_alignment === HORIZONTAL_ALIGNMENT_FILL) x = -w / 2;
      else if (p.horizontal_alignment === HORIZONTAL_ALIGNMENT_RIGHT) x = -w;
      x += p.offset.x;
      oy -= asc;
      placed.push({ x, y: oy, w, text: lines[i] });
      oy -= desc + ls;
    }
    const bottom = oy + ls;
    const minx = Math.min(...placed.map(l => l.x)), maxx = Math.max(...placed.map(l => l.x + l.w));
    this._box = new AABB(new Vector3(minx * ps, bottom * ps, 0), new Vector3((maxx - minx) * ps, (top - bottom) * ps, 0));
    if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') return;   // no canvas (tests)
    // canvas (pixel units, y down)
    const sl = slant(font);
    const pad = outline + 2 + Math.ceil(Math.abs(sl) * (asc + desc));
    const X0 = minx - pad, X1 = maxx + pad, Y1 = top + pad, Y0 = bottom - pad;
    let W = Math.ceil(X1 - X0), H = Math.ceil(Y1 - Y0);
    const k = Math.min(1, MAX_CANVAS / Math.max(W, H));
    W = Math.max(1, Math.ceil(W * k)); H = Math.max(1, Math.ceil(H * k));
    if (!this._canvas || this._canvas.width !== W || this._canvas.height !== H) {
      this._canvas = make_canvas(W, H);
      this._tex?.dispose();
      this._tex = new THREE.CanvasTexture(this._canvas);
      this._tex.colorSpace = THREE.NoColorSpace;
      this._tex.flipY = false;
      this._tex.premultiplyAlpha = false;
      this._tex.generateMipmaps = true;
    }
    const ctx = this._canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    ctx.font = css_of(font, size);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing(font)}px`;
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    for (const pass of outline ? ['o', 'f'] : ['f']) {
      for (const l of placed) {
        const bx = (l.x - X0) * k, by = (Y1 - l.y) * k;
        // baseline at (bx, by); the faux-italic slant leans around the baseline
        ctx.setTransform(k, 0, -sl * k, k, bx, by);
        if (pass === 'o') { ctx.strokeStyle = '#f00'; ctx.lineWidth = outline * 2; ctx.strokeText(l.text, 0, 0); }
        else { ctx.fillStyle = '#0f0'; ctx.fillText(l.text, 0, 0); }
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this._tex.needsUpdate = true;
    // quad corners: 0 top-left, 1 top-right, 2 bottom-right, 3 bottom-left (uv flipY = false)
    const pos = this._geo.getAttribute('position');
    const x0 = X0 * ps, x1 = (X0 + W / k) * ps, y1 = Y1 * ps, y0 = (Y1 - H / k) * ps;
    pos.setXYZ(0, x0, y1, 0); pos.setXYZ(1, x1, y1, 0); pos.setXYZ(2, x1, y0, 0); pos.setXYZ(3, x0, y0, 0);
    pos.needsUpdate = true;
    this._geo.computeBoundingSphere();
    this._quad.visible = true;
  }
  _update_material() {
    const p = this._p;
    const cut = p.alpha_cut === 1 || p.alpha_cut === 2;
    const key = `${p.billboard}|${cut}|${p.double_sided}|${p.no_depth_test}`;
    if (!this._mat || key !== this._mat_key) {
      this._mat?.dispose();
      this._mat_key = key;
      this._mat = new THREE.ShaderMaterial({
        uniforms: { map: { value: null }, fill_color: { value: new THREE.Vector4() }, outline_color: { value: new THREE.Vector4() },
          alpha_cut: { value: 0.5 } },
        vertexShader: LABEL_VS(p.billboard), fragmentShader: LABEL_FS,
        defines: cut ? { GD_ALPHA_CUT: '' } : {},
        transparent: !cut, depthWrite: cut, depthTest: !p.no_depth_test,
        side: p.double_sided ? THREE.DoubleSide : THREE.FrontSide,
      });
      this._mat.userData.gd_label = true;
      this._quad.material = this._mat;
    }
    const u = this._mat.uniforms;
    u.map.value = this._tex ? filtered_texture(this._tex, p.texture_filter) : null;
    const m = p.modulate, o = p.outline_modulate;
    u.fill_color.value.set(m.r, m.g, m.b, m.a);
    u.outline_color.value.set(o.r, o.g, o.b, o.a);
    u.alpha_cut.value = p.alpha_scissor_threshold;
    this._quad.renderOrder = p.render_priority;
    this._quad.frustumCulled = !this._no_cull();
    this._quad.layers.mask = this._layers;
    if (!this._tex) this._quad.visible = false;
  }
  _on_free() { super._on_free(); __rdirty.delete(this); this._tex?.dispose(); this._mat?.dispose(); this._geo.dispose(); }
}
for (const k of Object.keys(LABEL_DEFAULTS)) {
  Object.defineProperty(Label3D.prototype, k, {
    get() { return cp(this._p[k]); },
    set(v) { this._p[k] = cp(v); this._mark_dirty(); },
    configurable: true, enumerable: false,
  });
}

// ------------------------------------------------------------------ SpriteBase3D / Sprite3D
const SPRITE_DEFAULTS = {
  centered: true, offset: new Vector2(0, 0), flip_h: false, flip_v: false, modulate: new Color(1, 1, 1, 1), pixel_size: 0.01,
  axis: 2, billboard: 0, transparent: true, shaded: false, double_sided: true, no_depth_test: false, fixed_size: false,
  alpha_cut: 0, alpha_scissor_threshold: 0.5, alpha_hash_scale: 1, alpha_antialiasing_mode: 0, alpha_antialiasing_edge: 0,
  texture_filter: 3, render_priority: 0,
};
export class SpriteBase3D extends GeometryInstance3D {
  static FLAG_TRANSPARENT = 0; static FLAG_SHADED = 1; static FLAG_DOUBLE_SIDED = 2; static FLAG_DISABLE_DEPTH_TEST = 3;
  static FLAG_FIXED_SIZE = 4;
  static ALPHA_CUT_DISABLED = 0; static ALPHA_CUT_DISCARD = 1; static ALPHA_CUT_OPAQUE_PREPASS = 2; static ALPHA_CUT_HASH = 3;
  constructor() {
    super();
    this._s = {};
    for (const k in SPRITE_DEFAULTS) this._s[k] = cp(SPRITE_DEFAULTS[k]);
    this._geo = new THREE.BufferGeometry();
    this._geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    this._geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
    this._geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(8), 2));
    this._geo.setIndex([0, 3, 2, 0, 2, 1]);
    this._mat = null;
    this._quad = new THREE.Mesh(this._geo, new THREE.MeshBasicMaterial({ visible: false }));
    this._quad.matrixAutoUpdate = false;
    this._quad.userData.node = this;
    this._obj.add(this._quad);
    this._rect = new Rect2();
    this._mark_dirty();
  }
  _mark_dirty() { __rdirty.add(this); }
  set_draw_flag(f, v) { const k = ['transparent', 'shaded', 'double_sided', 'no_depth_test', 'fixed_size'][f]; if (k) this[k] = !!v; }
  get_draw_flag(f) { const k = ['transparent', 'shaded', 'double_sided', 'no_depth_test', 'fixed_size'][f]; return k ? !!this._s[k] : false; }
  get_item_rect() { return new Rect2(); }
  generate_triangle_mesh() { return null; }
  get_aabb() {
    this._update();
    const r = this._rect, ps = this._s.pixel_size;
    return new AABB(new Vector3(r.position.x * ps, r.position.y * ps, 0), new Vector3(r.size.x * ps, r.size.y * ps, 0));
  }
  /** {tex: Texture2D, src: Rect2 in texture pixels} or null. */
  _frame() { return null; }
  _update() {
    __rdirty.delete(this);
    const s = this._s;
    const fr = this._frame();
    const tex3 = fr ? fr.tex._three?.() : null;
    if (!fr || !tex3) { this._quad.visible = false; return; }
    const tw = fr.tex.get_width(), th = fr.tex.get_height();
    const src = fr.src;
    const size = src.size;
    let ofs = s.offset.copy();
    if (s.centered) ofs = ofs.sub(size.mul(0.5));
    this._rect = new Rect2(ofs, size);
    const ps = s.pixel_size;
    // Godot: vertices of the rect in the axis plane, y up
    const x0 = ofs.x * ps, x1 = (ofs.x + size.x) * ps, y0 = ofs.y * ps, y1 = (ofs.y + size.y) * ps;
    const P = [[x0, y1], [x1, y1], [x1, y0], [x0, y0]];
    const pos = this._geo.getAttribute('position');
    for (let i = 0; i < 4; i++) {
      const [a, b] = P[i];
      if (s.axis === 0) pos.setXYZ(i, 0, b, -a); else if (s.axis === 1) pos.setXYZ(i, a, 0, -b); else pos.setXYZ(i, a, b, 0);
    }
    pos.needsUpdate = true;
    let u0 = src.position.x / tw, u1 = (src.position.x + size.x) / tw, v0 = src.position.y / th, v1 = (src.position.y + size.y) / th;
    if (s.flip_h) [u0, u1] = [u1, u0];
    if (s.flip_v) [v0, v1] = [v1, v0];
    const uv = this._geo.getAttribute('uv');
    uv.setXY(0, u0, v0); uv.setXY(1, u1, v0); uv.setXY(2, u1, v1); uv.setXY(3, u0, v1);
    uv.needsUpdate = true;
    this._geo.computeBoundingSphere();
    // material
    const lit = !!s.shaded;
    if (!this._mat || this._mat.userData.lit !== lit) {
      this._mat?.dispose();
      this._mat = lit ? new THREE.MeshLambertMaterial() : new THREE.MeshBasicMaterial();
      this._mat.userData.lit = lit;
      this._quad.material = this._mat;
    }
    const m = this._mat;
    m.map = filtered_texture(tex3, s.texture_filter);
    three_color(s.modulate, m.color);
    m.opacity = s.modulate.a;
    const cut = s.alpha_cut === 1 || s.alpha_cut === 2;
    m.transparent = s.transparent && !cut;
    m.alphaTest = cut ? s.alpha_scissor_threshold : 0;
    m.alphaHash = s.alpha_cut === 3;
    m.depthTest = !s.no_depth_test;
    m.depthWrite = !m.transparent;
    m.side = s.double_sided ? THREE.DoubleSide : THREE.FrontSide;
    configure_patches(m, { billboard: s.billboard, keep_scale: true, lit });
    const psig = `${!!m.map}|${m.alphaTest > 0}|${m.alphaHash}|${m.side}`;
    if (psig !== m.userData._psig) { m.userData._psig = psig; m.needsUpdate = true; }
    this._quad.renderOrder = s.render_priority;
    this._quad.castShadow = this._cast_shadow !== 0 && !s.billboard;
    this._quad.frustumCulled = !this._no_cull() && !s.billboard;
    this._quad.layers.mask = this._layers;
    this._quad.visible = true;
  }
  _on_free() { super._on_free(); __rdirty.delete(this); this._mat?.dispose(); this._geo.dispose(); }
}
for (const k of Object.keys(SPRITE_DEFAULTS)) {
  Object.defineProperty(SpriteBase3D.prototype, k, {
    get() { return cp(this._s[k]); },
    set(v) { this._s[k] = cp(v); this._mark_dirty(); },
    configurable: true, enumerable: false,
  });
}
export class Sprite3D extends SpriteBase3D {
  constructor() {
    super();
    this.add_signals('frame_changed', 'texture_changed');
    this._texture = null;
    this._hframes = 1; this._vframes = 1; this._frame_i = 0;
    this._region_enabled = false;
    this._region_rect = new Rect2();
  }
  get texture() { return this._texture; }
  set texture(t) { if (t === this._texture) return; this._texture = t; this._mark_dirty(); this.texture_changed?.emit(); }
  get hframes() { return this._hframes; } set hframes(v) { this._hframes = Math.max(1, v | 0); this._mark_dirty(); }
  get vframes() { return this._vframes; } set vframes(v) { this._vframes = Math.max(1, v | 0); this._mark_dirty(); }
  get frame() { return this._frame_i; }
  set frame(v) { this._frame_i = v | 0; this._mark_dirty(); this.frame_changed?.emit(); }
  get frame_coords() { return new Vector2(this._frame_i % this._hframes, Math.floor(this._frame_i / this._hframes)); }
  set frame_coords(v) { this.frame = v.y * this._hframes + v.x; }
  get region_enabled() { return this._region_enabled; } set region_enabled(v) { this._region_enabled = !!v; this._mark_dirty(); }
  get region_rect() { return this._region_rect.copy(); } set region_rect(r) { this._region_rect = r.copy(); this._mark_dirty(); }
  get_item_rect() { this._update(); return this._rect.copy(); }
  _frame() {
    const t = this._texture;
    if (!t) return null;
    let src = this._region_enabled ? this._region_rect.copy() : new Rect2(0, 0, t.get_width(), t.get_height());
    if (this._hframes > 1 || this._vframes > 1) {
      const fw = src.size.x / this._hframes, fh = src.size.y / this._vframes;
      const fc = this.frame_coords;
      src = new Rect2(src.position.x + fc.x * fw, src.position.y + fc.y * fh, fw, fh);
    }
    return { tex: t, src };
  }
}
