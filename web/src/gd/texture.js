// Shared texture interface used by both the 2D layer (Canvas2D drawImage) and
// the 3D layer (THREE.Texture). Every texture answers:
//   _source()  -> a CanvasImageSource (HTMLImageElement / canvas / ImageBitmap) or null
//   _three()   -> a THREE.Texture (created lazily, re-uploaded when _version changes)
//   _version   -> bumped whenever the pixels change
// The platform layer adds Image / ImageTexture / file loading on top of this.
import * as THREE from 'three';
import { Resource } from './object.js';
import { Vector2 } from './math.js';

export class Texture2D extends Resource {
  constructor() {
    super();
    this._version = 0;
    this._tex = null;
    this._tex_version = -1;
  }
  get_width() { return 0; }
  get_height() { return 0; }
  get_size() { return new Vector2(this.get_width(), this.get_height()); }
  has_alpha() { return true; }
  _source() { return null; }
  _changed() { this._version++; this.emit_changed?.(); }
  _three() {
    const src = this._source();
    if (!src) return null;
    if (!this._tex) {
      this._tex = new THREE.Texture(src);
      this._tex.colorSpace = THREE.SRGBColorSpace;
      this._tex.magFilter = THREE.LinearFilter;
      this._tex.minFilter = THREE.LinearMipmapLinearFilter;
      this._tex.generateMipmaps = true;
      this._tex_version = -1;
    }
    if (this._tex_version !== this._version) {
      this._tex.image = src;
      this._tex.needsUpdate = true;
      this._tex_version = this._version;
    }
    return this._tex;
  }
}

/** A texture whose pixels live in a canvas (Label3D text, render-to-texture copies, generated art). */
export class CanvasTexture2D extends Texture2D {
  constructor(canvas) {
    super();
    this.canvas = canvas;
  }
  get_width() { return this.canvas ? this.canvas.width : 0; }
  get_height() { return this.canvas ? this.canvas.height : 0; }
  _source() { return this.canvas; }
}

export function make_canvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined' && typeof document === 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}
