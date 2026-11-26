// Port of scripts/v3/fx/fx_tex.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  RefCounted, Image, ImageTexture, Color, Vector2, clampf, maxf, minf, absf, pow,
} from '../../../gd/index.js';

/**
 * Procedural FX textures, generated once on first use and shared by every
 * pooled sprite. No image files, nothing copied from the reference.
 */

const BILL_TEX_W = 40;
const BILL_TEX_H = 28;
/** Width in texels of the bill body inside mini_bill() (the rest is glow). */
const BILL_BODY_W = 32.0;

export class FxTex extends RefCounted {
  static BILL_TEX_W = BILL_TEX_W;
  static BILL_TEX_H = BILL_TEX_H;
  static BILL_BODY_W = BILL_BODY_W;

  static _white = null;
  static _glow = null;
  static _star = null;
  static _glint = null;
  static _bill = null;

  /** 4x4 opaque white: squares, flashes and full-rect shader quads. */
  static white() {
    if (FxTex._white == null) {
      const img = Image.create_empty(4, 4, false, Image.FORMAT_RGBA8);
      img.fill(new Color(1.0, 1.0, 1.0, 1.0));
      FxTex._white = ImageTexture.create_from_image(img);
    }
    return FxTex._white;
  }

  /** 64 px soft radial blob: white, alpha 1 at the centre, 0 at the rim. */
  static glow() {
    if (FxTex._glow == null) {
      const n = 64;
      const h = n * 0.5;
      const img = Image.create_empty(n, n, false, Image.FORMAT_RGBA8);
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const d = new Vector2(x + 0.5 - h, y + 0.5 - h).length() / h;  // lint-ok: str-length (Vector2.length())
          let a = clampf(1.0 - d, 0.0, 1.0);
          a = a * a * (3.0 - 2.0 * a);
          img.set_pixel(x, y, new Color(1.0, 1.0, 1.0, a));
        }
      }
      FxTex._glow = ImageTexture.create_from_image(img);
    }
    return FxTex._glow;
  }

  /** 32 px white 4-point star (sparkle twinkles, the J5-style corner star). */
  static star() {
    if (FxTex._star == null) {
      FxTex._star = FxTex._make_star(0.5, new Color(1.0, 1.0, 1.0), new Color(1.0, 1.0, 1.0));
    }
    return FxTex._star;
  }

  /** 32 px white-to-cyan 4-point diamond (J7 level-bar head glint). */
  static glint() {
    if (FxTex._glint == null) {
      FxTex._glint = FxTex._make_star(0.68, new Color(1.0, 1.0, 1.0), new Color(0.55, 0.93, 1.0));
    }
    return FxTex._glint;
  }

  static _make_star(power, inner, outer) {
    const n = 32;
    const h = n * 0.5;
    const img = Image.create_empty(n, n, false, Image.FORMAT_RGBA8);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const px = (x + 0.5 - h) / h;
        const py = (y + 0.5 - h) / h;
        const s = pow(absf(px), power) + pow(absf(py), power);
        let a = clampf((1.0 - s) * 3.0, 0.0, 1.0);
        const r = new Vector2(px, py).length();  // lint-ok: str-length (Vector2.length())
        const core = clampf(1.0 - r * 2.4, 0.0, 1.0);
        a = maxf(a, core * 0.85);
        const c = inner.lerp(outer, clampf(r * 1.6, 0.0, 1.0));
        c.a = a;
        img.set_pixel(x, y, c);
      }
    }
    return ImageTexture.create_from_image(img);
  }

  /**
   * 40x28 small 2D note for the J12 reward ring: green body with a white
   * border and a dark centre oval, inside a soft white-green glow margin.
   */
  static mini_bill() {
    if (FxTex._bill == null) {
      const w = BILL_TEX_W;
      const h = BILL_TEX_H;
      const hw = BILL_BODY_W * 0.5;
      const hh = 10.0;
      const corner = 2.0;
      const img = Image.create_empty(w, h, false, Image.FORMAT_RGBA8);
      const green = new Color(0.38, 0.76, 0.42);
      const oval = new Color(0.12, 0.37, 0.29);
      // Deeper green halo: a visible glow edge on the light dhaba palette.
      const halo = new Color(0.25, 0.65, 0.3);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const cx = x + 0.5 - w * 0.5;
          const cy = y + 0.5 - h * 0.5;
          const qx = absf(cx) - hw + corner;
          const qy = absf(cy) - hh + corner;
          const sd = new Vector2(maxf(qx, 0.0), maxf(qy, 0.0)).length() + minf(maxf(qx, qy), 0.0) - corner;  // lint-ok: str-length (Vector2.length())
          let c;
          if (sd > 0.0) {
            const g = clampf(1.0 - sd / 4.0, 0.0, 1.0);
            c = halo.copy();
            c.a = g * g * 0.8;
          } else {
            c = -sd < 2.2 ? new Color(1.0, 1.0, 1.0) : green.copy();
            const ex = cx / 5.5;
            const ey = cy / 4.5;
            if (ex * ex + ey * ey < 1.0) {
              c = oval.copy();
            }
            c.a = 1.0;
          }
          img.set_pixel(x, y, c);
        }
      }
      FxTex._bill = ImageTexture.create_from_image(img);
    }
    return FxTex._bill;
  }
}

export default FxTex;
