// SubViewport + ViewportTexture. A SubViewport renders its world (own or
// inherited) with the shared WebGLRenderer into an sRGB WebGLRenderTarget;
// its ViewportTexture answers _three() (the render target texture) and
// _source() (a 2D canvas copy, read back only when it re-renders, rows
// flipped, alpha un-premultiplied) for the 2D layer.
// 2D content inside a SubViewport (ui_icon / ui_pattern bakes) is drawn by the
// 2D layer through the SubViewport.render_2d hook into the same canvas.
import * as THREE from 'three';
import { Vector2, Vector2i, Rect2 } from './math.js';
import { Viewport } from './viewport.js';
import { Texture2D, make_canvas } from './texture.js';
import { Node3D, World3D, world_of_viewport, run_pre_render } from './node3d.js';
import { render_view } from './render3d.js';

export const UPDATE_DISABLED = 0, UPDATE_ONCE = 1, UPDATE_WHEN_VISIBLE = 2, UPDATE_WHEN_PARENT_VISIBLE = 3, UPDATE_ALWAYS = 4;
const _all = new Set();
let _frame = 0;

export class ViewportTexture extends Texture2D {
  constructor(vp = null) {
    super();
    this._vp = vp;
    this.viewport_path = '';
    this._canvas = null;
    this._used = -10;
    this._has_2d = false;
    this._ctex = null;
    this._pending = false;
  }
  get_width() { return this._vp ? this._vp._size.x : 0; }
  get_height() { return this._vp ? this._vp._size.y : 0; }
  has_alpha() { return true; }
  /** 2D layer: the latest rendered pixels as a canvas (null until the first render). */
  _source() { this._used = _frame; return this._canvas; }
  _three() {
    this._used = _frame;
    const vp = this._vp;
    if (vp && vp._rt && !this._has_2d) return vp._rt.texture;
    if (!this._canvas) return null;
    if (!this._ctex) { this._ctex = new THREE.CanvasTexture(this._canvas); this._ctex.colorSpace = THREE.SRGBColorSpace; this._ctex.flipY = false; }
    if (this._ctex.image !== this._canvas) this._ctex.image = this._canvas;
    this._ctex.needsUpdate = true;
    return this._ctex;
  }
  /** Godot's get_image(): resources.js may set ViewportTexture.image_factory(canvas) -> Image. */
  get_image() { return ViewportTexture.image_factory && this._canvas ? ViewportTexture.image_factory(this._canvas) : null; }
  _wanted() { return _frame - this._used <= 2 || this._version === 0; }
}
ViewportTexture.image_factory = null;

export class SubViewport extends Viewport {
  static UPDATE_DISABLED = 0; static UPDATE_ONCE = 1; static UPDATE_WHEN_VISIBLE = 2; static UPDATE_WHEN_PARENT_VISIBLE = 3;
  static UPDATE_ALWAYS = 4;
  static CLEAR_MODE_ALWAYS = 0; static CLEAR_MODE_NEVER = 1; static CLEAR_MODE_ONCE = 2;
  /** 2D layer hook: (subviewport, canvas2d) => draws the SubViewport's CanvasItems over its 3D. */
  static render_2d = null;
  /** true: synchronous readback (default async on WebGL2 when available, one frame late). */
  static sync_readback = false;
  constructor() {
    super();
    this._size = new Vector2i(512, 512);
    this._apply_size();
    this.render_target_update_mode = UPDATE_WHEN_VISIBLE;
    this.render_target_clear_mode = 0;
    this.size_2d_override = new Vector2i(0, 0);
    this.size_2d_override_stretch = false;
    this._own_world_3d = false;
    this._own = null;
    this._world_3d = null;
    this.disable_3d = false;
    this.use_xr = false;
    this.msaa_3d = 0;                      // Godot: SubViewports default to MSAA off
    this._texture = new ViewportTexture(this);
    this._rt = null;
    this._rt_key = '';
    this._buf = null;
  }
  _apply_size() {
    const s = new Vector2(this._size.x, this._size.y);
    this._visible = s;
    this._win = s.copy();
    this._scale = 1;
  }
  get size() { return new Vector2i(this._size.x, this._size.y); }
  set size(v) {
    const n = new Vector2i(Math.max(0, Math.round(v.x)), Math.max(0, Math.round(v.y)));
    if (n.eq(this._size)) return;
    this._size = n;
    this._apply_size();
    this.size_changed.emit();
  }
  get_visible_rect() { return new Rect2(0, 0, this._size.x, this._size.y); }
  get own_world_3d() { return this._own_world_3d; }
  set own_world_3d(v) {
    v = !!v;
    if (v === this._own_world_3d) return;
    this._own_world_3d = v;
    this._rebind();
  }
  get world_3d() { return this._world_3d; }
  set world_3d(w) { this._world_3d = w; this._rebind(); }
  find_world_3d() {
    if (this._own_world_3d) return (this._own ??= new World3D());
    if (this._world_3d) return this._world_3d;
    const p = this._parent ? this._parent.get_viewport() : null;
    return p && p !== this ? world_of_viewport(p) : (this._own ??= new World3D());
  }
  get_texture() { return this._texture; }
  get_camera_3d() { return this._camera3d; }
  /** Moves the Node3Ds rendered by this viewport to its (new) world. */
  _rebind() {
    if (!this.is_inside_tree()) return;
    const w = this.find_world_3d();
    const walk = (n) => {
      for (const c of n._children) {
        if (c.is_viewport) continue;
        if (c instanceof Node3D) c._rebind_world(w);
        walk(c);
      }
    };
    walk(this);
  }
  _on_enter_tree() { super._on_enter_tree?.(); _all.add(this); }
  _on_exit_tree() { super._on_exit_tree?.(); _all.delete(this); }
  free() {
    if (this._freed) return;
    super.free();
    _all.delete(this);
    this._rt?.dispose();
    this._rt = null;
  }
  _ensure_rt() {
    const w = Math.max(1, this._size.x), h = Math.max(1, this._size.y);
    const samples = [0, 2, 4, 8][this.msaa_3d | 0] ?? 0;
    const key = `${w}x${h}x${samples}`;
    if (key === this._rt_key && this._rt) return this._rt;
    this._rt?.dispose();
    this._rt = new THREE.WebGLRenderTarget(w, h, { samples, colorSpace: THREE.SRGBColorSpace, depthBuffer: true,
      type: THREE.UnsignedByteType, generateMipmaps: false });
    this._rt.texture.flipY = false;
    this._rt_key = key;
    return this._rt;
  }
  _ensure_canvas() {
    const t = this._texture;
    const w = Math.max(1, this._size.x), h = Math.max(1, this._size.y);
    if (!t._canvas || t._canvas.width !== w || t._canvas.height !== h) t._canvas = make_canvas(w, h);
    return t._canvas;
  }
  /** Renders now (render_subviewports decides when). */
  _render(renderer) {
    const t = this._texture;
    const w = Math.max(1, this._size.x), h = Math.max(1, this._size.y);
    const do3d = !this.disable_3d;
    if (do3d) {
      const rt = this._ensure_rt();
      const world = this.find_world_3d();
      const cam = this._camera3d && this._camera3d.is_inside_tree() ? this._camera3d : null;
      const prev = renderer.getRenderTarget();
      render_view(renderer, world, cam, w / h, rt, !!this.transparent_bg);
      renderer.setRenderTarget(prev);
      this._readback(renderer, rt, w, h);
    } else {
      const c = this._ensure_canvas();
      const ctx = c.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (!this.transparent_bg) { ctx.fillStyle = '#9ed1ed'; ctx.fillRect(0, 0, w, h); }
      this._draw_2d(c);
    }
  }
  _draw_2d(canvas) {
    const t = this._texture;
    t._has_2d = false;
    if (SubViewport.render_2d) { t._has_2d = SubViewport.render_2d(this, canvas) !== false; }
    t._changed();
  }
  _readback(renderer, rt, w, h) {
    const t = this._texture;
    const n = w * h * 4;
    if (!this._buf || this._buf.length !== n) this._buf = new Uint8Array(n);
    const finish = (buf) => {
      const c = this._ensure_canvas();
      if (c.width !== w || c.height !== h) return;
      const img = new ImageData(w, h);
      const d = img.data, row = w * 4;
      for (let y = 0; y < h; y++) {
        const src = (h - 1 - y) * row, dst = y * row;
        for (let x = 0; x < row; x += 4) {
          const a = buf[src + x + 3];
          if (a === 255 || a === 0) {
            d[dst + x] = buf[src + x]; d[dst + x + 1] = buf[src + x + 1]; d[dst + x + 2] = buf[src + x + 2];
          } else {
            const k = 255 / a;
            d[dst + x] = buf[src + x] * k; d[dst + x + 1] = buf[src + x + 1] * k; d[dst + x + 2] = buf[src + x + 2] * k;
          }
          d[dst + x + 3] = a;
        }
      }
      const ctx = c.getContext('2d');
      ctx.putImageData(img, 0, 0);
      this._draw_2d(c);
    };
    if (!SubViewport.sync_readback && typeof renderer.readRenderTargetPixelsAsync === 'function' && renderer.capabilities?.isWebGL2 !== false) {
      if (t._pending) return;
      t._pending = true;
      const buf = new Uint8Array(n);
      renderer.readRenderTargetPixelsAsync(rt, 0, 0, w, h, buf).then(() => { t._pending = false; finish(buf); },
        () => { t._pending = false; });
    } else {
      renderer.readRenderTargetPixels(rt, 0, 0, w, h, this._buf);
      finish(this._buf);
    }
  }
}

/** Renders every SubViewport that needs it (engine: before render_world). */
export function render_subviewports(renderer) {
  _frame++;
  run_pre_render();
  for (const vp of _all) {
    if (!vp.is_inside_tree() || vp._freed) continue;
    const mode = vp.render_target_update_mode;
    let go = false;
    switch (mode) {
      case UPDATE_ONCE: go = true; break;
      case UPDATE_ALWAYS: go = true; break;
      case UPDATE_WHEN_VISIBLE: go = vp._texture._wanted(); break;
      case UPDATE_WHEN_PARENT_VISIBLE: {
        const p = vp._parent;
        go = !p || typeof p.is_visible_in_tree !== 'function' || p.is_visible_in_tree();
        break;
      }
      default: go = false;
    }
    if (!go) continue;
    try { vp._render(renderer); } catch (e) { console.error(e); }
    if (mode === UPDATE_ONCE) vp.render_target_update_mode = UPDATE_DISABLED;
  }
}
