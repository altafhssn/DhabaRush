// Port of scripts/v3/ui/ui_icon.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, Node, SubViewport, CanvasItemMaterial, ImageTexture, Texture2D, RenderingServer, Engine, SceneTree,
  Transform2D, Vector2, Vector2i, Rect2, Color, fmt, dhas, dget, derase, instance_from_id, is_instance_valid,
  int, roundi, ceili, minf, maxf, maxi, lerpf, sin, cos, sqrt, pow, PI, TAU, HORIZONTAL_ALIGNMENT_LEFT,
} from '../../../gd/index.js';
import { UiKit } from './ui_kit.js';

// Original procedural icons for the dhaba UI, drawn with _draw (no copied
// art). `paint()` is static so other widgets can draw an icon inside their
// own _draw. Coloured icons keep their own palette; monochrome ones (close,
// check, plus, staff, clock, ...) use `tint`.
//
// Baking (code review 2026-10-19: a procedural icon costs ~30 canvas draw
// calls, the HUD ~400 per frame on the Compatibility renderer): the first
// _draw paints procedurally and queues the look; one shared off-screen
// SubViewport renders it once at BAKE_SCALE and every icon with the same
// look (name, size, colours) then draws ONE texture rect. Without a renderer
// (headless) or when a grab fails the procedural path stays. Set `bake` false
// on an icon whose look changes every frame.

const BAKE_SCALE = 2.0;

// ---------------------------------------------------------------- waiters / seating
// (class constants _WOOD ... _CLAY; declared here so the static painters can use them)
const _WOOD = new Color(0.63, 0.38, 0.18);
const _JUTE = new Color(0.95, 0.82, 0.55);
const _STEEL = new Color(0.74, 0.78, 0.82);
const _STEEL_DARK = new Color(0.4, 0.44, 0.5);
const _CLAY = new Color(0.71, 0.4, 0.23);

export class UiIcon extends Control {
  static BAKE_SCALE = BAKE_SCALE;
  /** Global switch (tests / debugging). */
  static bake_enabled = true;
  static _tex_cache = {};     // look key -> Texture2D, or null = cannot bake
  static _waiting = {};       // look key -> Array of instance ids
  static _baker = null;
  static _premul_mat = null;

  icon_name = '';
  tint = Color.WHITE;
  bg = new Color(0, 0, 0, 0);
  bg_shape = 'circle';   // "circle" | "rounded"
  pad = 0.0;              // inset fraction of the icon inside its background
  alt = new Color(0, 0, 0, 0);  // secondary colour (gear hole)
  /** Draw from the shared baked texture once it exists. */
  bake = true;
  _tex = null;
  _key = '';


  constructor(p_name = '', p_size = new Vector2(48, 48), p_tint = Color.WHITE, p_bg = new Color(0, 0, 0, 0)) {
    super();
    this.icon_name = p_name;
    this.tint = new Color(p_tint);
    this.bg = new Color(p_bg);
    this.custom_minimum_size = p_size;
    this.size = p_size;
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    if (p_bg.a > 0.0) {
      this.pad = 0.22;
    }
  }


  set_icon(n) {
    if (n !== this.icon_name) {
      this.icon_name = n;
      this.queue_redraw();
    }
  }


  set_tint(c) {
    this.tint = new Color(c);
    this.queue_redraw();
  }


  set_bg(c) {
    this.bg = new Color(c);
    this.queue_redraw();
  }


  _draw() {
    const size = this.size;
    if (this.bake && UiIcon.bake_enabled && size.x >= 2.0 && size.y >= 2.0) {
      const k = this._look_key();
      if (k !== this._key) {
        this._key = k;
        this._tex = null;
      }
      if (this._tex == null && dhas(UiIcon._tex_cache, k)) {
        const cached = UiIcon._tex_cache[k];
        if (cached instanceof Texture2D) {
          this._tex = cached;
        }
      }
      if (this._tex != null) {
        if (this.material == null) {
          this.material = UiIcon._premul_material();
        }
        this.draw_texture_rect(this._tex, new Rect2(Vector2.ZERO, size), false);
        return;
      }
      if (this.material != null && this.material === UiIcon._premul_mat) {
        this.material = null;
      }
      if (!dhas(UiIcon._tex_cache, k)) {
        this._queue_bake(k);
      }
    }
    this.draw_raw();
  }


  /** The procedural icon (what the baker renders). */
  draw_raw() {
    const size = this.size;
    const r = new Rect2(Vector2.ZERO, size);
    const m = minf(size.x, size.y);
    if (this.bg.a > 0.0) {
      if (this.bg_shape === 'rounded') {
        UiIcon.fill(this, UiIcon.rrect_pts(r, m * 0.24), this.bg);
      } else {
        this.draw_circle(r.get_center(), m * 0.5, this.bg, true, -1.0, true);
      }
    }
    UiIcon.paint(this, this.icon_name, r.grow(-m * this.pad * 0.5), this.tint, this.alt);
  }


  // ================================================================ baking
  _look_key() {
    const size = this.size;
    return fmt('%s|%dx%d|%s|%s|%s|%s|%.3f', this.icon_name, roundi(size.x), roundi(size.y), this.tint.to_html(),
        this.bg.to_html(), this.alt.to_html(), this.bg_shape, this.pad);
  }


  _queue_bake(k) {
    if (!dhas(UiIcon._waiting, k)) {
      UiIcon._waiting[k] = [];
    }
    const ids = UiIcon._waiting[k];
    const id = this.get_instance_id();
    if (!ids.has(id)) {
      ids.append(id);
    }
    if (UiIcon._baker == null || !is_instance_valid(UiIcon._baker)) {
      const ml = Engine.get_main_loop();
      const tree = ml instanceof SceneTree ? ml : null;
      if (tree == null || tree.root == null) {
        return;
      }
      UiIcon._baker = new _IconBaker();
      UiIcon._baker.name = 'UiIconBaker';
      tree.root.call_deferred('add_child', UiIcon._baker);
    }
    UiIcon._baker.request(k);
  }


  /** Baked icons are rendered over a transparent background: their colour is
   *  premultiplied by alpha, so they are drawn with premultiplied blending. */
  static _premul_material() {
    if (UiIcon._premul_mat == null) {
      UiIcon._premul_mat = new CanvasItemMaterial();
      UiIcon._premul_mat.blend_mode = CanvasItemMaterial.BLEND_MODE_PREMULT_ALPHA;
    }
    return UiIcon._premul_mat;
  }


  /** Called by the baker: the texture for look `k` (null = draw procedurally). */
  static _bake_done(k, tex) {
    UiIcon._tex_cache[k] = tex;
    const ids = dget(UiIcon._waiting, k, []);
    derase(UiIcon._waiting, k);
    for (const v of ids) {
      const o = instance_from_id(int(v));
      if (o != null && is_instance_valid(o) && o instanceof UiIcon) {
        const ic = o;
        ic._tex = null;
        ic.queue_redraw();
      }
    }
  }


  // (inner class _IconBaker: see the end of this module)


  // ================================================================ geometry helpers
  static rrect_pts(rect, radius, seg = 5) {
    const pts = [];
    const rad = minf(radius, minf(rect.size.x, rect.size.y) * 0.5 - 0.01);
    if (rad < 0.5) {
      pts.append(rect.position.copy());
      pts.append(new Vector2(rect.end.x, rect.position.y));
      pts.append(rect.end);
      pts.append(new Vector2(rect.position.x, rect.end.y));
      return pts;
    }
    const cs = [
      rect.position.add(new Vector2(rad, rad)),
      new Vector2(rect.end.x - rad, rect.position.y + rad),
      rect.end.sub(new Vector2(rad, rad)),
      new Vector2(rect.position.x + rad, rect.end.y - rad),
    ];
    for (let k = 0; k < 4; k++) {
      const a0 = PI + k * PI * 0.5;
      for (let i = 0; i < seg + 1; i++) {
        const a = a0 + PI * 0.5 * i / seg;
        pts.append(cs[k].add(new Vector2(cos(a), sin(a)).mul(rad)));
      }
    }
    return pts;
  }


  static ellipse_pts(c, rx, ry, n = 28) {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = TAU * i / n;
      pts.append(c.add(new Vector2(cos(a) * rx, sin(a) * ry)));
    }
    return pts;
  }


  static star_pts(c, r_out, r_in, points, rot = -PI * 0.5) {
    const pts = [];
    for (let i = 0; i < points * 2; i++) {
      const a = rot + PI * i / points;
      const r = i % 2 === 0 ? r_out : r_in;
      pts.append(c.add(new Vector2(cos(a), sin(a)).mul(r)));
    }
    return pts;
  }


  /** Filled polygon with an anti-aliased rim. */
  static fill(ci, pts, col, aa = true) {
    if (pts.length < 3 || col.a <= 0.0) {
      return;
    }
    ci.draw_colored_polygon(pts, col);
    if (aa) {
      const loop = pts.duplicate();
      loop.append(pts[0]);
      ci.draw_polyline(loop, col, 1.0, true);
    }
  }


  static outline(ci, pts, col, w) {
    if (pts.length < 2) {
      return;
    }
    const loop = pts.duplicate();
    loop.append(pts[0]);
    ci.draw_polyline(loop, col, w, true);
  }


  /** Thick line with round caps. */
  static thick(ci, a, b, col, w) {
    ci.draw_line(a, b, col, w, true);
    ci.draw_circle(a, w * 0.5, col, true, -1.0, true);
    ci.draw_circle(b, w * 0.5, col, true, -1.0, true);
  }


  /** Text centred on a point (Baloo 2 ExtraBold). */
  static glyph(ci, text, center, px, col, outline_px = 0, outline_col = Color.BLACK) {
    const f = UiKit.font_bold();
    const fs = maxi(int(px), 6);
    const w = f.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, fs).x;
    const base = new Vector2(center.x - w * 0.5, center.y + (f.get_ascent(fs) - f.get_descent(fs)) * 0.5);
    if (outline_px > 0) {
      ci.draw_string_outline(f, base, text, HORIZONTAL_ALIGNMENT_LEFT, -1, fs, outline_px, outline_col);
    }
    ci.draw_string(f, base, text, HORIZONTAL_ALIGNMENT_LEFT, -1, fs, col);
  }


  /** Flat [x0, y0, x1, y1, ...] in unit coords -> points in the square (o, s). */
  static _pts(o, s, xy) {
    const out = [];
    let i = 0;
    while (i + 1 < xy.length) {
      out.append(o.add(new Vector2(xy[i], xy[i + 1]).mul(s)));
      i += 2;
    }
    return out;
  }


  static _p(o, s, x, y) {
    return o.add(new Vector2(x, y).mul(s));
  }


  static _arrow_head(ci, from, tip, sz, col) {
    const d = tip.sub(from).normalized();
    const n = new Vector2(-d.y, d.x);
    const base = tip.sub(d.mul(sz));
    const pts = [tip.add(d.mul(sz * 0.25)), base.add(n.mul(sz * 0.62)), base.sub(n.mul(sz * 0.62))];
    UiIcon.fill(ci, pts, col);
  }


  static flame_pts(c, r) {
    const pts = [];
    const n = 14;
    for (let i = 0; i < n + 1; i++) {
      const a = lerpf(-0.15 * PI, 1.15 * PI, i / n);
      pts.append(c.add(new Vector2(cos(a), sin(a)).mul(r)));
    }
    pts.append(c.add(new Vector2(-r * 0.62, -r * 1.25)));
    pts.append(c.add(new Vector2(0.0, -r * 2.4)));
    pts.append(c.add(new Vector2(r * 0.62, -r * 1.25)));
    return pts;
  }


  // ================================================================ painter
  /** Draws icon `n` inside rect `r` on canvas item `ci`. */
  static paint(ci, n, r, tint = Color.WHITE, alt = new Color(0, 0, 0, 0)) {
    if (n === '') {
      return;
    }
    switch (n) {
      case 'note':
        UiIcon.note(ci, r);
        return;
      case 'bundle':
        UiIcon._bundle(ci, r);
        return;
    }
    const s = minf(r.size.x, r.size.y);
    const o = r.get_center().sub(new Vector2(s, s).mul(0.5));
    const U = UiIcon;
    switch (n) {
      case 'rate': U._rate(ci, o, s); break;
      case 'sikka': U._sikka(ci, o, s); break;
      case 'plus': U._plus(ci, o, s, tint); break;
      case 'excl': U._excl(ci, o, s, tint); break;
      case 'close': U._close(ci, o, s, tint); break;
      case 'check': U._check(ci, o, s, tint); break;
      case 'play': U.fill(ci, U._pts(o, s, [0.34, 0.2, 0.82, 0.5, 0.34, 0.8]), tint); break;
      case 'star4': U.fill(ci, U.star_pts(U._p(o, s, 0.5, 0.5), s * 0.48, s * 0.13, 4), tint); break;
      case 'star': U.fill(ci, U.star_pts(U._p(o, s, 0.5, 0.54), s * 0.48, s * 0.2, 5), tint); break;
      case 'info': U._info(ci, o, s, tint); break;
      case 'income': U._income(ci, o, s, tint); break;
      case 'staff': U._staff(ci, o, s, tint); break;
      case 'staff_plus': U._staff_plus(ci, o, s, tint); break;
      case 'people': U._people(ci, o, s, tint); break;
      case 'clock': U._clock(ci, o, s, tint); break;
      case 'arrow_up': U.fill(ci, U._pts(o, s, [0.5, 0.12, 0.86, 0.5, 0.64, 0.5, 0.64, 0.88, 0.36, 0.88, 0.36, 0.5, 0.14, 0.5]), tint); break;
      case 'gear': U._gear(ci, o, s, tint, alt); break;
      case 'dukaan': U._dukaan(ci, o, s, tint); break;
      case 'lock': U._lock(ci, o, s); break;
      case 'peti': U._peti(ci, o, s); break;
      case 'munshi': U._munshi(ci, o, s); break;
      case 'tamgha': U._tamgha(ci, o, s); break;
      case 'hisaab': U._hisaab(ci, o, s); break;
      case 'phone': U._phone(ci, o, s); break;
      case 'menu': U._menu(ci, o, s); break;
      case 'hammer': U._hammer(ci, o, s); break;
      case 'kettle': U._kettle(ci, o, s); break;
      case 'kulhad': U._kulhad(ci, o, s); break;
      case 'roti': U._roti(ci, o, s); break;
      case 'tandoor': U._tandoor(ci, o, s); break;
      case 'flame': U._flame(ci, U._p(o, s, 0.5, 0.66), s * 0.2); break;
      case 'bowl': U._bowl(ci, o, s); break;
      case 'lassi': U._lassi(ci, o, s); break;
      case 'bhurji': U._bhurji(ci, o, s); break;
      case 'handi': U._handi(ci, o, s); break;
      case 'kadai': U._kadai(ci, o, s); break;
      case 'galla': U._galla(ci, o, s); break;
      case 'ledger': U._ledger(ci, o, s); break;
      case 'truck': U._truck(ci, o, s); break;
      case 'rosette': U._rosette(ci, o, s); break;
      case 'glass': U._glass(ci, o, s); break;
      case 'blueprint': U._plan(ci, o, s); break;
      case 'tray': U._tray(ci, o, s); break;
      case 'waiter': U._waiter(ci, o, s); break;
      case 'charpai': U._charpai(ci, o, s); break;
      case 'table_set': U._table_set(ci, o, s); break;
      case 'table_plus': U._table_plus(ci, o, s); break;
      case 'house': U._house(ci, o, s, tint); break;
      // Core and feel (W2-HUD): the readout's stage glyphs reuse existing
      // art; four new ones for the chip goals and the event button.
      case 'seats': U._table_set(ci, o, s); break;
      case 'cooks': U._cooks(ci, o, s); break;
      case 'waiters': U._waiter(ci, o, s); break;
      case 'cashiers': U._galla(ci, o, s); break;
      case 'signboard': U._signboard(ci, o, s); break;
      case 'family_hall': U._family_hall(ci, o, s); break;
      case 'highway': U._highway(ci, o, s); break;
      case 'baraat': U._baraat(ci, o, s); break;
      default:
        ci.draw_circle(U._p(o, s, 0.5, 0.5), s * 0.3, tint, true, -1.0, true);
        break;
    }
  }


  // ---------------------------------------------------------------- money
  /** Banknote matching the ART `banknote` model: green face, white inner border,
   *  dark-teal oval with a rupee mark. */
  static note(ci, r) {
    const h = r.size.y;
    U.fill(ci, U.rrect_pts(r, h * 0.14), UiKit.NOTE_GREEN);
    U.outline(ci, U.rrect_pts(r.grow(-h * 0.13), h * 0.08), new Color(1, 1, 1, 0.95), maxf(1.2, h * 0.07));
    U.fill(ci, U.ellipse_pts(r.get_center(), r.size.x * 0.2, h * 0.3, 20), UiKit.NOTE_DARK);
    if (h >= 12.0) {
      U.glyph(ci, '₹', r.get_center().add(new Vector2(0, h * 0.02)), h * 0.42, Color.WHITE);
    }
    // corner dots (own touch, not an RBI design)
    const d = h * 0.07;
    ci.draw_circle(r.position.add(new Vector2(h * 0.3, h * 0.3)), d, new Color(1, 1, 1, 0.8), true, -1.0, true);
    ci.draw_circle(r.end.sub(new Vector2(h * 0.3, h * 0.3)), d, new Color(1, 1, 1, 0.8), true, -1.0, true);
  }


  /** A rubber-banded bundle of notes (ad bubble / VIP reward). */
  static _bundle(ci, r) {
    const w = r.size.x;
    const h = r.size.y;
    const nw = w * 0.78;
    const nh = h * 0.5;
    let front = new Rect2();
    for (let k = 0; k < 3; k++) {
      const pos = r.position.add(new Vector2(w * (0.16 - 0.06 * k), h * (0.06 + 0.16 * k)));
      const nr = new Rect2(pos, new Vector2(nw, nh));
      U.fill(ci, U.rrect_pts(new Rect2(nr.position.add(new Vector2(0, h * 0.09)), nr.size), nh * 0.14), UiKit.NOTE_DARK.lightened(0.15));
      U.note(ci, nr);
      front = nr;
    }
    // rubber band across the front note
    const band = new Rect2(new Vector2(front.get_center().x - nw * 0.07, front.position.y - h * 0.02), new Vector2(nw * 0.14, nh + h * 0.12));
    U.fill(ci, U.rrect_pts(band, nw * 0.03), new Color(0.72, 0.42, 0.18));
    ci.draw_line(band.position.add(new Vector2(band.size.x * 0.3, 2)), new Vector2(band.position.x + band.size.x * 0.3, band.end.y - 2), new Color(1, 1, 1, 0.35), maxf(1.0, nw * 0.02), true);
  }


  static _rate(ci, o, s) {
    U.fill(ci, U.rrect_pts(new Rect2(o, new Vector2(s, s)), s * 0.24), UiKit.TEAL);
    const pts = U._pts(o, s, [0.2, 0.72, 0.42, 0.5, 0.56, 0.62, 0.76, 0.36]);
    ci.draw_polyline(pts, Color.WHITE, s * 0.11, true);
    for (const p of pts) {
      ci.draw_circle(p, s * 0.055, Color.WHITE, true, -1.0, true);
    }
    U._arrow_head(ci, U._p(o, s, 0.56, 0.62), U._p(o, s, 0.8, 0.31), s * 0.2, Color.WHITE);
  }


  static _sikka(ci, o, s) {
    const c = U._p(o, s, 0.5, 0.5);
    const R = s * 0.47;
    ci.draw_circle(c, R, new Color(0.85, 0.55, 0.06), true, -1.0, true);
    ci.draw_circle(c, R * 0.86, new Color(1.0, 0.79, 0.24), true, -1.0, true);
    ci.draw_arc(c, R * 0.68, 0.0, TAU, 32, new Color(0.86, 0.56, 0.06), R * 0.08, true);
    for (let k = 0; k < 6; k++) {
      ci.draw_circle(c.add(Vector2.from_angle(k * TAU / 6.0).mul(R * 0.32)), R * 0.13, new Color(0.9, 0.58, 0.07), true, -1.0, true);
    }
    ci.draw_circle(c, R * 0.15, new Color(1.0, 0.94, 0.7), true, -1.0, true);
    ci.draw_arc(c, R * 0.78, PI * 1.1, PI * 1.45, 8, new Color(1, 1, 1, 0.75), R * 0.08, true);
  }


  // ---------------------------------------------------------------- mono glyphs
  static _plus(ci, o, s, t) {
    U.thick(ci, U._p(o, s, 0.5, 0.24), U._p(o, s, 0.5, 0.76), t, s * 0.17);
    U.thick(ci, U._p(o, s, 0.24, 0.5), U._p(o, s, 0.76, 0.5), t, s * 0.17);
  }


  static _excl(ci, o, s, t) {
    U.thick(ci, U._p(o, s, 0.5, 0.2), U._p(o, s, 0.5, 0.58), t, s * 0.16);
    ci.draw_circle(U._p(o, s, 0.5, 0.79), s * 0.085, t, true, -1.0, true);
  }


  /** A little house (the HUD HOME button, UX fix A2): a peaked roof line over
   *  an open box with a door. Original drawing, tintable. */
  static _house(ci, o, s, t) {
    const w = s * 0.1;
    U.thick(ci, U._p(o, s, 0.12, 0.5), U._p(o, s, 0.5, 0.15), t, w);
    U.thick(ci, U._p(o, s, 0.5, 0.15), U._p(o, s, 0.88, 0.5), t, w);
    U.thick(ci, U._p(o, s, 0.24, 0.44), U._p(o, s, 0.24, 0.86), t, w);
    U.thick(ci, U._p(o, s, 0.76, 0.44), U._p(o, s, 0.76, 0.86), t, w);
    U.thick(ci, U._p(o, s, 0.24, 0.86), U._p(o, s, 0.76, 0.86), t, w);
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.41, 0.6), new Vector2(s * 0.18, s * 0.28)), s * 0.04), t);
  }


  static _close(ci, o, s, t) {
    U.thick(ci, U._p(o, s, 0.27, 0.27), U._p(o, s, 0.73, 0.73), t, s * 0.16);
    U.thick(ci, U._p(o, s, 0.73, 0.27), U._p(o, s, 0.27, 0.73), t, s * 0.16);
  }


  static _check(ci, o, s, t) {
    const a = U._p(o, s, 0.2, 0.52);
    const b = U._p(o, s, 0.42, 0.73);
    const c = U._p(o, s, 0.81, 0.29);
    U.thick(ci, a, b, t, s * 0.15);
    U.thick(ci, b, c, t, s * 0.15);
  }


  static _info(ci, o, s, t) {
    ci.draw_circle(U._p(o, s, 0.5, 0.25), s * 0.09, t, true, -1.0, true);
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.41, 0.41), new Vector2(s * 0.18, s * 0.42)), s * 0.05), t);
  }


  static _income(ci, o, s, t) {
    const pts = U._pts(o, s, [0.16, 0.7, 0.38, 0.46, 0.54, 0.6, 0.74, 0.36]);
    ci.draw_polyline(pts, t, s * 0.12, true);
    for (const p of pts) {
      ci.draw_circle(p, s * 0.06, t, true, -1.0, true);
    }
    U._arrow_head(ci, U._p(o, s, 0.54, 0.6), U._p(o, s, 0.82, 0.26), s * 0.22, t);
  }


  static _staff(ci, o, s, t) {
    ci.draw_circle(U._p(o, s, 0.5, 0.3), s * 0.16, t, true, -1.0, true);
    U.fill(ci, U._pts(o, s, [0.2, 0.9, 0.24, 0.66, 0.36, 0.53, 0.64, 0.53, 0.76, 0.66, 0.8, 0.9]), t);
  }


  static _staff_plus(ci, o, s, t) {
    U._staff(ci, o.add(new Vector2(-s * 0.1, 0.0)), s * 0.95, t);
    const c = U._p(o, s, 0.76, 0.74);
    ci.draw_circle(c, s * 0.19, Color.WHITE, true, -1.0, true);
    const w = s * 0.07;
    U.thick(ci, c.add(new Vector2(0, -s * 0.1)), c.add(new Vector2(0, s * 0.1)), t, w);
    U.thick(ci, c.add(new Vector2(-s * 0.1, 0)), c.add(new Vector2(s * 0.1, 0)), t, w);
  }


  static _people(ci, o, s, t) {
    const back = new Color(t.r, t.g, t.b, t.a * 0.6);
    U._staff(ci, o.add(new Vector2(s * 0.2, -s * 0.04)), s * 0.78, back);
    U._staff(ci, o.add(new Vector2(-s * 0.04, s * 0.12)), s * 0.86, t);
  }


  static _clock(ci, o, s, t) {
    const c = U._p(o, s, 0.5, 0.5);
    ci.draw_arc(c, s * 0.38, 0.0, TAU, 36, t, s * 0.1, true);
    U.thick(ci, c, c.add(new Vector2(0, -s * 0.22)), t, s * 0.08);
    U.thick(ci, c, c.add(new Vector2(s * 0.16, s * 0.04)), t, s * 0.08);
  }


  static _gear(ci, o, s, t, hole) {
    const c = U._p(o, s, 0.5, 0.5);
    const pts = [];
    const teeth = 8;
    const w = TAU / teeth;
    for (let i = 0; i < teeth; i++) {
      const a = w * i;
      pts.append(c.add(Vector2.from_angle(a - w * 0.32).mul(s * 0.33)));
      pts.append(c.add(Vector2.from_angle(a - w * 0.2).mul(s * 0.46)));
      pts.append(c.add(Vector2.from_angle(a + w * 0.2).mul(s * 0.46)));
      pts.append(c.add(Vector2.from_angle(a + w * 0.32).mul(s * 0.33)));
    }
    U.fill(ci, pts, t);
    if (hole.a > 0.0) {
      ci.draw_circle(c, s * 0.15, hole, true, -1.0, true);
    } else {
      ci.draw_arc(c, s * 0.15, 0.0, TAU, 20, t.darkened(0.4), s * 0.05, true);
    }
  }


  /** A little stall with a scalloped awning (DUKAAN). */
  static _dukaan(ci, o, s, t) {
    const soft = new Color(t.r, t.g, t.b, t.a * 0.55);
    U.fill(ci, U._pts(o, s, [0.1, 0.3, 0.5, 0.1, 0.9, 0.3]), t);
    U.fill(ci, U._pts(o, s, [0.1, 0.3, 0.9, 0.3, 0.9, 0.44, 0.1, 0.44]), t);
    for (let k = 0; k < 4; k++) {
      const x = 0.2 + 0.2 * k;
      ci.draw_circle(U._p(o, s, x, 0.44), s * 0.1, k % 2 === 0 ? t : soft, true, -1.0, true);
    }
    U.fill(ci, U._pts(o, s, [0.3, 0.3, 0.5, 0.3, 0.5, 0.44, 0.3, 0.44]), soft);
    U.fill(ci, U._pts(o, s, [0.7, 0.3, 0.9, 0.3, 0.9, 0.44, 0.7, 0.44]), soft);
    U.fill(ci, U._pts(o, s, [0.17, 0.5, 0.23, 0.5, 0.23, 0.64, 0.17, 0.64]), t);
    U.fill(ci, U._pts(o, s, [0.77, 0.5, 0.83, 0.5, 0.83, 0.64, 0.77, 0.64]), t);
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.12, 0.63), new Vector2(s * 0.76, s * 0.25)), s * 0.05), t);
  }


  // ---------------------------------------------------------------- coloured icons
  static _lock(ci, o, s) {
    ci.draw_arc(U._p(o, s, 0.5, 0.44), s * 0.17, PI, TAU, 16, new Color(0.45, 0.48, 0.52), s * 0.08, true);
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.25, 0.42), new Vector2(s * 0.5, s * 0.44)), s * 0.07), new Color(0.89, 0.66, 0.18));
    ci.draw_circle(U._p(o, s, 0.5, 0.6), s * 0.06, new Color(0.35, 0.22, 0.05), true, -1.0, true);
    U.fill(ci, U._pts(o, s, [0.47, 0.6, 0.53, 0.6, 0.55, 0.76, 0.45, 0.76]), new Color(0.35, 0.22, 0.05));
  }


  /** Steel trunk (peti) - the task chest. Deliberately no hexagon frame. */
  static _peti(ci, o, s) {
    const steel = new Color(0.73, 0.77, 0.8);
    const dark = new Color(0.36, 0.4, 0.45);
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.08, 0.4), new Vector2(s * 0.84, s * 0.48)), s * 0.05), steel);
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.06, 0.24), new Vector2(s * 0.88, s * 0.2)), s * 0.08), steel.lightened(0.25));
    for (const x of [0.24, 0.68]) {
      U.fill(ci, U._pts(o, s, [x, 0.25, x + 0.08, 0.25, x + 0.08, 0.88, x, 0.88]), dark.lightened(0.2));
    }
    U.outline(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.08, 0.4), new Vector2(s * 0.84, s * 0.48)), s * 0.05), dark, maxf(1.0, s * 0.03));
    U.outline(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.06, 0.24), new Vector2(s * 0.88, s * 0.2)), s * 0.08), dark, maxf(1.0, s * 0.03));
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.43, 0.36), new Vector2(s * 0.14, s * 0.18)), s * 0.03), new Color(0.89, 0.66, 0.18));
    ci.draw_arc(U._p(o, s, 0.5, 0.24), s * 0.11, PI * 1.05, PI * 1.95, 10, dark, s * 0.045, true);
    for (const p of [new Vector2(0.14, 0.82), new Vector2(0.86, 0.82), new Vector2(0.14, 0.46), new Vector2(0.86, 0.46)]) {
      ci.draw_circle(o.add(p.mul(s)), s * 0.022, dark, true, -1.0, true);
    }
  }


  /** Munshi-ji portrait: round face, white Gandhi topi, thin moustache, cream
   *  kurta under a maroon Nehru jacket, pencil behind the ear. No glasses. */
  static _munshi(ci, o, s) {
    const skin = new Color(0.9, 0.68, 0.48);
    const ink = new Color(0.24, 0.15, 0.09);
    U.fill(ci, U._pts(o, s, [0.1, 1.0, 0.16, 0.86, 0.36, 0.79, 0.64, 0.79, 0.84, 0.86, 0.9, 1.0]), UiKit.MAROON);
    U.fill(ci, U._pts(o, s, [0.4, 0.79, 0.6, 0.79, 0.5, 0.95]), new Color(1.0, 0.95, 0.84));
    ci.draw_circle(U._p(o, s, 0.23, 0.56), s * 0.06, skin.darkened(0.1), true, -1.0, true);
    ci.draw_circle(U._p(o, s, 0.77, 0.56), s * 0.06, skin.darkened(0.1), true, -1.0, true);
    ci.draw_circle(U._p(o, s, 0.5, 0.56), s * 0.28, skin, true, -1.0, true);
    // pencil behind the right ear
    U.thick(ci, U._p(o, s, 0.76, 0.42), U._p(o, s, 0.86, 0.62), new Color(0.98, 0.78, 0.2), s * 0.045);
    // Gandhi topi
    U.fill(ci, U._pts(o, s, [0.24, 0.4, 0.28, 0.23, 0.74, 0.26, 0.78, 0.4]), new Color(0.98, 0.98, 0.96));
    ci.draw_line(U._p(o, s, 0.3, 0.35), U._p(o, s, 0.74, 0.36), new Color(0.78, 0.78, 0.76), s * 0.025, true);
    // eyes, brows, moustache, smile
    ci.draw_circle(U._p(o, s, 0.41, 0.55), s * 0.03, ink, true, -1.0, true);
    ci.draw_circle(U._p(o, s, 0.59, 0.55), s * 0.03, ink, true, -1.0, true);
    ci.draw_line(U._p(o, s, 0.36, 0.48), U._p(o, s, 0.45, 0.47), ink, s * 0.025, true);
    ci.draw_line(U._p(o, s, 0.55, 0.47), U._p(o, s, 0.64, 0.48), ink, s * 0.025, true);
    U.fill(ci, U._pts(o, s, [0.37, 0.67, 0.5, 0.63, 0.63, 0.67, 0.6, 0.69, 0.5, 0.66, 0.4, 0.69]), ink);
    ci.draw_arc(U._p(o, s, 0.5, 0.69), s * 0.07, 0.35, PI - 0.35, 8, ink, s * 0.022, true);
    ci.draw_circle(U._p(o, s, 0.33, 0.63), s * 0.04, new Color(0.95, 0.5, 0.45, 0.45), true, -1.0, true);
    ci.draw_circle(U._p(o, s, 0.67, 0.63), s * 0.04, new Color(0.95, 0.5, 0.45, 0.45), true, -1.0, true);
  }


  /** Tamgha: brass medal on saffron and green ribbon tails. */
  static _tamgha(ci, o, s) {
    U.fill(ci, U._pts(o, s, [0.28, 0.06, 0.45, 0.06, 0.57, 0.48, 0.42, 0.52]), UiKit.SAFFRON);
    U.fill(ci, U._pts(o, s, [0.55, 0.06, 0.72, 0.06, 0.58, 0.52, 0.43, 0.48]), new Color(0.16, 0.6, 0.32));
    const c = U._p(o, s, 0.5, 0.64);
    ci.draw_circle(c, s * 0.28, new Color(0.82, 0.55, 0.1), true, -1.0, true);
    ci.draw_circle(c, s * 0.22, new Color(1.0, 0.8, 0.28), true, -1.0, true);
    U.fill(ci, U.star_pts(c, s * 0.15, s * 0.065, 5), UiKit.MAROON);
  }


  /** HISAAB: a khata page with three rising bars and a red margin rule. */
  static _hisaab(ci, o, s) {
    const page = new Rect2(U._p(o, s, 0.14, 0.1), new Vector2(s * 0.72, s * 0.8));
    U.fill(ci, U.rrect_pts(page, s * 0.06), UiKit.PAPER);
    U.outline(ci, U.rrect_pts(page, s * 0.06), new Color(0.55, 0.4, 0.28), maxf(1.0, s * 0.025));
    for (let k = 0; k < 4; k++) {
      const y = 0.28 + 0.16 * k;
      ci.draw_line(U._p(o, s, 0.2, y), U._p(o, s, 0.8, y), new Color(0.55, 0.75, 0.85, 0.6), maxf(1.0, s * 0.012), true);
    }
    ci.draw_line(U._p(o, s, 0.26, 0.14), U._p(o, s, 0.26, 0.86), new Color(0.85, 0.25, 0.2, 0.8), maxf(1.0, s * 0.02), true);
    U.fill(ci, U._pts(o, s, [0.32, 0.6, 0.42, 0.6, 0.42, 0.82, 0.32, 0.82]), UiKit.TEAL);
    U.fill(ci, U._pts(o, s, [0.48, 0.46, 0.58, 0.46, 0.58, 0.82, 0.48, 0.82]), UiKit.SAFFRON);
    U.fill(ci, U._pts(o, s, [0.64, 0.28, 0.74, 0.28, 0.74, 0.82, 0.64, 0.82]), UiKit.MAROON);
  }


  /** 5 Nov: MENU, a maroon menu card with a gold border, a steaming kulhad and
   *  three dish lines. */
  static _menu(ci, o, s) {
    const card = new Rect2(U._p(o, s, 0.17, 0.06), new Vector2(s * 0.66, s * 0.88));
    U.fill(ci, U.rrect_pts(card, s * 0.07), UiKit.MAROON);
    U.outline(ci, U.rrect_pts(new Rect2(card.position.add(new Vector2(s * 0.04, s * 0.04)), card.size.sub(new Vector2(s * 0.08, s * 0.08))), s * 0.05),
        UiKit.MARIGOLD, maxf(1.0, s * 0.025));
    U.fill(ci, U._pts(o, s, [0.4, 0.2, 0.6, 0.2, 0.57, 0.36, 0.43, 0.36]), new Color(0.78, 0.45, 0.25));
    for (let k = 0; k < 2; k++) {
      const x = 0.45 + 0.1 * k;
      ci.draw_line(U._p(o, s, x, 0.17), U._p(o, s, x + 0.02, 0.11), new Color(1, 1, 1, 0.7), maxf(1.0, s * 0.02), true);
    }
    for (let k = 0; k < 3; k++) {
      const y = 0.5 + 0.12 * k;
      ci.draw_line(U._p(o, s, 0.3, y), U._p(o, s, 0.7, y), UiKit.MARIGOLD_PALE, maxf(1.0, s * 0.035), true);
    }
  }


  /** Story (4 Nov): Simran's phone, a dark handset with a pink heart on its
   *  teal screen. */
  static _phone(ci, o, s) {
    const body = new Rect2(U._p(o, s, 0.25, 0.06), new Vector2(s * 0.5, s * 0.88));
    U.fill(ci, U.rrect_pts(body, s * 0.09), new Color(0.2, 0.13, 0.16));
    const screen = new Rect2(U._p(o, s, 0.3, 0.17), new Vector2(s * 0.4, s * 0.62));
    U.fill(ci, U.rrect_pts(screen, s * 0.04), UiKit.TEAL_LIGHT);
    ci.draw_line(U._p(o, s, 0.43, 0.115), U._p(o, s, 0.57, 0.115), new Color(0.45, 0.38, 0.4), maxf(1.0, s * 0.025), true);
    ci.draw_circle(U._p(o, s, 0.5, 0.86), s * 0.035, new Color(0.45, 0.38, 0.4));
    // the heart
    const pink = new Color(0.93, 0.3, 0.45);
    ci.draw_circle(U._p(o, s, 0.435, 0.43), s * 0.07, pink);
    ci.draw_circle(U._p(o, s, 0.565, 0.43), s * 0.07, pink);
    U.fill(ci, U._pts(o, s, [0.37, 0.46, 0.63, 0.46, 0.5, 0.62]), pink);
  }


  /** Build: a mason's hammer crossed with a trowel (karni). */
  static _hammer(ci, o, s) {
    const wood = new Color(0.63, 0.38, 0.18);
    const steel = new Color(0.62, 0.69, 0.74);
    const dark = new Color(0.29, 0.33, 0.38);
    // trowel: handle bottom-right, blade top-left
    U.thick(ci, U._p(o, s, 0.48, 0.5), U._p(o, s, 0.78, 0.82), wood, s * 0.1);
    U.fill(ci, U._pts(o, s, [0.12, 0.14, 0.44, 0.24, 0.5, 0.48, 0.24, 0.42]), steel);
    U.outline(ci, U._pts(o, s, [0.12, 0.14, 0.44, 0.24, 0.5, 0.48, 0.24, 0.42]), dark, maxf(1.0, s * 0.025));
    // hammer: handle bottom-left, head top-right
    const a = U._p(o, s, 0.24, 0.86);
    const b = U._p(o, s, 0.62, 0.32);
    U.thick(ci, a, b, wood.darkened(0.1), s * 0.1);
    const d = b.sub(a).normalized();
    const n = new Vector2(d.y, -d.x);
    const c = b.add(d.mul(s * 0.02));
    const head = [
      c.add(n.mul(s * 0.24)).add(d.mul(s * 0.09)), c.add(n.mul(s * 0.24)).sub(d.mul(s * 0.09)),
      c.sub(n.mul(s * 0.2)).sub(d.mul(s * 0.09)), c.sub(n.mul(s * 0.2)).add(d.mul(s * 0.09)),
    ];
    U.fill(ci, head, dark);
    ci.draw_line(c.add(n.mul(s * 0.2)).add(d.mul(s * 0.05)), c.sub(n.mul(s * 0.16)).add(d.mul(s * 0.05)), new Color(1, 1, 1, 0.3), maxf(1.0, s * 0.03), true);
  }


  // ---------------------------------------------------------------- station products
  static _kettle(ci, o, s) {
    const metal = new Color(0.75, 0.78, 0.81);
    const dark = new Color(0.36, 0.4, 0.45);
    ci.draw_arc(U._p(o, s, 0.5, 0.46), s * 0.25, PI * 1.08, PI * 1.92, 16, dark, s * 0.06, true);
    U.fill(ci, U._pts(o, s, [0.72, 0.6, 0.9, 0.36, 0.96, 0.39, 0.8, 0.74]), metal.darkened(0.12));
    U.fill(ci, U._pts(o, s, [0.26, 0.86, 0.2, 0.66, 0.26, 0.48, 0.74, 0.48, 0.8, 0.66, 0.74, 0.86]), metal);
    ci.draw_line(U._p(o, s, 0.31, 0.57), U._p(o, s, 0.29, 0.75), new Color(1, 1, 1, 0.65), s * 0.04, true);
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.5, 0.48), s * 0.24, s * 0.05, 20), dark);
    ci.draw_circle(U._p(o, s, 0.5, 0.41), s * 0.05, dark, true, -1.0, true);
    U.fill(ci, U._pts(o, s, [0.26, 0.86, 0.74, 0.86, 0.72, 0.91, 0.28, 0.91]), dark);
  }


  static _kulhad(ci, o, s) {
    const clay = new Color(0.71, 0.4, 0.23);
    U.fill(ci, U._pts(o, s, [0.26, 0.3, 0.74, 0.3, 0.64, 0.86, 0.36, 0.86]), clay);
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.5, 0.3), s * 0.24, s * 0.07, 20), clay.darkened(0.25));
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.5, 0.31), s * 0.2, s * 0.05, 20), new Color(0.8, 0.55, 0.36));
    ci.draw_line(U._p(o, s, 0.3, 0.5), U._p(o, s, 0.7, 0.5), clay.lightened(0.25), s * 0.03, true);
    ci.draw_line(U._p(o, s, 0.35, 0.4), U._p(o, s, 0.39, 0.78), new Color(1, 1, 1, 0.35), s * 0.04, true);
  }


  static _roti(ci, o, s) {
    const c = U._p(o, s, 0.5, 0.5);
    ci.draw_circle(c, s * 0.42, new Color(0.84, 0.64, 0.36), true, -1.0, true);
    ci.draw_circle(c, s * 0.36, new Color(0.94, 0.79, 0.52), true, -1.0, true);
    const spots = [0.36, 0.38, 0.62, 0.34, 0.55, 0.6, 0.4, 0.64, 0.68, 0.56, 0.48, 0.46, 0.3, 0.52];
    let i = 0;
    while (i + 1 < spots.length) {
      ci.draw_circle(U._p(o, s, spots[i], spots[i + 1]), s * 0.035, new Color(0.6, 0.38, 0.18), true, -1.0, true);
      i += 2;
    }
  }


  static _tandoor(ci, o, s) {
    const clay = new Color(0.71, 0.33, 0.23);
    U._flame(ci, U._p(o, s, 0.5, 0.3), s * 0.13);
    U.fill(ci, U._pts(o, s, [0.24, 0.36, 0.76, 0.36, 0.84, 0.62, 0.76, 0.9, 0.24, 0.9, 0.16, 0.62]), clay);
    ci.draw_line(U._p(o, s, 0.18, 0.62), U._p(o, s, 0.82, 0.62), clay.darkened(0.25), s * 0.04, true);
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.5, 0.36), s * 0.26, s * 0.07, 20), new Color(0.23, 0.11, 0.07));
  }


  static _flame(ci, c, r) {
    U.fill(ci, U.flame_pts(c, r), new Color(1.0, 0.45, 0.1));
    U.fill(ci, U.flame_pts(c.add(new Vector2(0, r * 0.3)), r * 0.55), new Color(1.0, 0.85, 0.3));
  }


  static _bowl(ci, o, s) {
    const steel = new Color(0.72, 0.75, 0.78);
    const pts = [];
    const c = U._p(o, s, 0.5, 0.48);
    for (let i = 0; i < 17; i++) {
      const a = PI * i / 16.0;
      pts.append(c.add(new Vector2(cos(a) * s * 0.4, sin(a) * s * 0.36)));
    }
    U.fill(ci, pts, steel);
    U.fill(ci, U.ellipse_pts(c, s * 0.4, s * 0.09, 24), steel.darkened(0.2));
    U.fill(ci, U.ellipse_pts(c.add(new Vector2(0, s * 0.01)), s * 0.34, s * 0.065, 24), new Color(0.92, 0.68, 0.18));
    for (const p of [new Vector2(0.42, 0.48), new Vector2(0.56, 0.47), new Vector2(0.5, 0.5)]) {
      ci.draw_circle(o.add(p.mul(s)), s * 0.022, new Color(0.3, 0.45, 0.12), true, -1.0, true);
    }
  }


  /** LASSI: a tall steel glass (light stripe) of white lassi with a cream malai
   *  dome and a saffron dot (menu expansion). */
  static _lassi(ci, o, s) {
    const steel = new Color(0.74, 0.77, 0.8);
    U.fill(ci, U._pts(o, s, [0.3, 0.3, 0.7, 0.3, 0.64, 0.9, 0.36, 0.9]), steel);
    U.fill(ci, U._pts(o, s, [0.56, 0.3, 0.7, 0.3, 0.64, 0.9, 0.53, 0.9]), steel.darkened(0.18));
    ci.draw_line(U._p(o, s, 0.37, 0.36), U._p(o, s, 0.41, 0.84), new Color(1, 1, 1, 0.7), s * 0.035, true);
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.5, 0.9), s * 0.14, s * 0.035, 16), steel.darkened(0.35));
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.5, 0.3), s * 0.21, s * 0.06, 20), steel.darkened(0.3));
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.5, 0.3), s * 0.18, s * 0.045, 20), new Color(0.98, 0.97, 0.93));
    const dome = [];
    const c = U._p(o, s, 0.5, 0.3);
    for (let i = 0; i < 17; i++) {
      const a = PI + PI * i / 16.0;
      dome.append(c.add(new Vector2(cos(a) * s * 0.14, sin(a) * s * 0.12)));
    }
    U.fill(ci, dome, new Color(1.0, 0.93, 0.74));
    ci.draw_circle(U._p(o, s, 0.53, 0.22), s * 0.03, new Color(0.95, 0.55, 0.12), true, -1.0, true);
    ci.draw_circle(U._p(o, s, 0.45, 0.24), s * 0.018, new Color(0.45, 0.7, 0.25), true, -1.0, true);
  }


  /** EGG BHURJI: a steel plate with a yellow bhurji mound (red / green flecks)
   *  and two golden pav (menu expansion). */
  static _bhurji(ci, o, s) {
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.5, 0.6), s * 0.44, s * 0.24, 28), new Color(0.55, 0.57, 0.6));
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.5, 0.58), s * 0.41, s * 0.21, 28), new Color(0.82, 0.84, 0.87));
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.38, 0.53), s * 0.22, s * 0.13, 24), new Color(0.86, 0.62, 0.12));
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.37, 0.51), s * 0.2, s * 0.11, 24), new Color(0.99, 0.8, 0.24));
    const flecks = [0.3, 0.5, 0.42, 0.46, 0.36, 0.56, 0.46, 0.55, 0.27, 0.55, 0.4, 0.5];
    let i = 0;
    while (i + 1 < flecks.length) {
      const col = i % 4 === 0 ? new Color(0.85, 0.2, 0.14) : new Color(0.25, 0.58, 0.18);
      ci.draw_circle(U._p(o, s, flecks[i], flecks[i + 1]), s * 0.022, col, true, -1.0, true);
      i += 2;
    }
    for (const pv of [new Vector2(0.66, 0.5), new Vector2(0.72, 0.62)]) {
      U.fill(ci, U.ellipse_pts(U._p(o, s, pv.x, pv.y), s * 0.12, s * 0.085, 20), new Color(0.62, 0.36, 0.14));
      U.fill(ci, U.ellipse_pts(U._p(o, s, pv.x, pv.y - 0.01), s * 0.105, s * 0.07, 20), new Color(0.88, 0.6, 0.28));
      U.fill(ci, U.ellipse_pts(U._p(o, s, pv.x - 0.02, pv.y - 0.035), s * 0.05, s * 0.02, 12), new Color(1.0, 0.86, 0.45));
    }
  }


  /** DAL MAKHANI: a brass handi (gold body, darker rim) with dark dal, a cream
   *  swirl and a butter cube (menu expansion). */
  static _handi(ci, o, s) {
    const gold = new Color(0.86, 0.64, 0.2);
    const c = U._p(o, s, 0.5, 0.6);
    U.fill(ci, U.ellipse_pts(c, s * 0.38, s * 0.3, 28), gold);
    U.fill(ci, U.ellipse_pts(c.add(new Vector2(s * 0.1, s * 0.02)), s * 0.22, s * 0.24, 24), gold.darkened(0.15));
    ci.draw_line(U._p(o, s, 0.16, 0.62), U._p(o, s, 0.84, 0.62), gold.darkened(0.3), s * 0.035, true);
    U.fill(ci, U._pts(o, s, [0.3, 0.36, 0.7, 0.36, 0.66, 0.44, 0.34, 0.44]), gold.darkened(0.08));
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.5, 0.35), s * 0.24, s * 0.07, 24), gold.darkened(0.35));
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.5, 0.35), s * 0.2, s * 0.05, 24), new Color(0.4, 0.17, 0.08));
    ci.draw_arc(U._p(o, s, 0.47, 0.35), s * 0.08, PI * 0.1, PI * 1.3, 10, new Color(0.99, 0.95, 0.86), s * 0.025, true);
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.55, 0.3), new Vector2(s * 0.08, s * 0.06)), s * 0.01), new Color(1.0, 0.86, 0.3));
    ci.draw_line(U._p(o, s, 0.34, 0.86), U._p(o, s, 0.66, 0.86), gold.darkened(0.35), s * 0.04, true);
  }


  /** KADAI (station menus): a wide iron bowl with two loop handles, orange-red
   *  gravy, three white paneer cubes and a green capsicum bit. */
  static _kadai(ci, o, s) {
    const iron = new Color(0.28, 0.28, 0.31);
    const c = U._p(o, s, 0.5, 0.58);
    // loop handles
    ci.draw_arc(U._p(o, s, 0.13, 0.46), s * 0.09, PI * 0.5, PI * 1.5, 10, iron.lightened(0.25), s * 0.05, true);
    ci.draw_arc(U._p(o, s, 0.87, 0.46), s * 0.09, -PI * 0.5, PI * 0.5, 10, iron.lightened(0.25), s * 0.05, true);
    // bowl: lower half-ellipse body, lighter rim ring
    const bowl = [];
    for (let i = 0; i < 21; i++) {
      const a = PI * i / 20.0;
      bowl.append(c.add(new Vector2(cos(a) * s * 0.37, sin(a) * s * 0.3)));
    }
    U.fill(ci, bowl, iron);
    U.fill(ci, U.ellipse_pts(c, s * 0.37, s * 0.12, 28), iron.lightened(0.3));
    U.fill(ci, U.ellipse_pts(c, s * 0.32, s * 0.09, 28), new Color(0.9, 0.42, 0.12));
    U.fill(ci, U.ellipse_pts(c.add(new Vector2(-s * 0.02, -s * 0.01)), s * 0.26, s * 0.06, 24), new Color(0.96, 0.5, 0.16));
    for (const cube of [new Vector2(0.4, 0.54), new Vector2(0.52, 0.57), new Vector2(0.62, 0.53)]) {
      U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, cube.x, cube.y), new Vector2(s * 0.08, s * 0.06)), s * 0.01), new Color(0.97, 0.96, 0.9));
    }
    ci.draw_circle(U._p(o, s, 0.33, 0.6), s * 0.025, new Color(0.3, 0.62, 0.2), true, -1.0, true);
    ci.draw_circle(U._p(o, s, 0.7, 0.6), s * 0.022, new Color(0.85, 0.15, 0.1), true, -1.0, true);
  }


  /** Galla: wooden desk, steel cash box and a nimbu-mirchi charm. */
  static _galla(ci, o, s) {
    const wood = new Color(0.63, 0.38, 0.18);
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.08, 0.58), new Vector2(s * 0.84, s * 0.32)), s * 0.04), wood);
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.05, 0.54), new Vector2(s * 0.9, s * 0.08)), s * 0.03), wood.lightened(0.18));
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.2, 0.28), new Vector2(s * 0.46, s * 0.27)), s * 0.04), new Color(0.67, 0.72, 0.76));
    ci.draw_line(U._p(o, s, 0.3, 0.35), U._p(o, s, 0.56, 0.35), new Color(0.3, 0.33, 0.36), s * 0.03, true);
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.68, 0.42), new Vector2(s * 0.22, s * 0.13)), s * 0.02), new Color(0.7, 0.13, 0.15));
    ci.draw_line(U._p(o, s, 0.6, 0.28), U._p(o, s, 0.6, 0.45), new Color(0.25, 0.2, 0.15), s * 0.015, true);
    ci.draw_circle(U._p(o, s, 0.6, 0.47), s * 0.045, new Color(0.55, 0.78, 0.2), true, -1.0, true);
    U.fill(ci, U._pts(o, s, [0.56, 0.5, 0.59, 0.5, 0.56, 0.62]), new Color(0.85, 0.12, 0.1));
    U.fill(ci, U._pts(o, s, [0.61, 0.5, 0.64, 0.5, 0.63, 0.62]), new Color(0.85, 0.12, 0.1));
  }


  static _ledger(ci, o, s) {
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.74, 0.16), new Vector2(s * 0.12, s * 0.68)), s * 0.03), UiKit.PAPER);
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.16, 0.12), new Vector2(s * 0.64, s * 0.76)), s * 0.05), new Color(0.7, 0.13, 0.15));
    U.fill(ci, U._pts(o, s, [0.16, 0.14, 0.28, 0.14, 0.28, 0.86, 0.16, 0.86]), new Color(0.5, 0.08, 0.1));
    U.fill(ci, U._pts(o, s, [0.16, 0.46, 0.8, 0.46, 0.8, 0.54, 0.16, 0.54]), UiKit.MARIGOLD);
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.4, 0.22), new Vector2(s * 0.3, s * 0.14)), s * 0.02), UiKit.PAPER);
  }


  static _truck(ci, o, s) {
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.06, 0.3), new Vector2(s * 0.58, s * 0.44)), s * 0.04), UiKit.SAFFRON);
    U.fill(ci, U._pts(o, s, [0.06, 0.44, 0.64, 0.44, 0.64, 0.5, 0.06, 0.5]), UiKit.MAROON);
    U.fill(ci, U._pts(o, s, [0.64, 0.44, 0.82, 0.44, 0.94, 0.58, 0.94, 0.74, 0.64, 0.74]), UiKit.TEAL);
    U.fill(ci, U._pts(o, s, [0.68, 0.48, 0.8, 0.48, 0.88, 0.58, 0.68, 0.58]), new Color(0.8, 0.93, 0.96));
    for (const x of [0.22, 0.5, 0.8]) {
      ci.draw_circle(U._p(o, s, x, 0.78), s * 0.09, new Color(0.17, 0.15, 0.14), true, -1.0, true);
      ci.draw_circle(U._p(o, s, x, 0.78), s * 0.035, new Color(0.7, 0.7, 0.7), true, -1.0, true);
    }
  }


  /** VIP badge: scalloped marigold rosette with a maroon ring and a kettle. */
  static _rosette(ci, o, s) {
    const c = U._p(o, s, 0.5, 0.5);
    const R = s * 0.48;
    const pts = [];
    for (let i = 0; i < 64; i++) {
      const a = TAU * i / 64.0;
      pts.append(c.add(Vector2.from_angle(a).mul(R * (0.9 + 0.1 * cos(a * 16.0)))));
    }
    U.fill(ci, pts, new Color(0.98, 0.62, 0.12));
    ci.draw_circle(c, R * 0.78, UiKit.MAROON, true, -1.0, true);
    ci.draw_circle(c, R * 0.66, new Color(1.0, 0.85, 0.42), true, -1.0, true);
    for (let k = 0; k < 12; k++) {
      const a2 = TAU * k / 12.0;
      ci.draw_circle(c.add(Vector2.from_angle(a2).mul(R * 0.72)), R * 0.035, new Color(1.0, 0.85, 0.42), true, -1.0, true);
    }
    const ks = R * 0.95;
    U._kettle(ci, c.sub(new Vector2(ks, ks).mul(0.5)).add(new Vector2(0, R * 0.04)), ks);
  }


  static _glass(ci, o, s) {
    U.fill(ci, U._pts(o, s, [0.3, 0.18, 0.7, 0.18, 0.64, 0.88, 0.36, 0.88]), new Color(0.92, 0.95, 0.97, 0.9));
    U.fill(ci, U._pts(o, s, [0.32, 0.36, 0.68, 0.36, 0.64, 0.86, 0.36, 0.86]), new Color(1.0, 0.95, 0.75));
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.5, 0.36), s * 0.18, s * 0.05, 16), new Color(1, 1, 1));
  }


  static _plan(ci, o, s) {
    // A khata page with a little dhaba floor plan sketched on it (DAFTAR / BUILD).
    const page = new Rect2(U._p(o, s, 0.1, 0.14), new Vector2(s * 0.8, s * 0.72));
    U.fill(ci, U.rrect_pts(page, s * 0.05), UiKit.PAPER);
    U.outline(ci, U.rrect_pts(page, s * 0.05), new Color(0.55, 0.4, 0.28), maxf(1.0, s * 0.025));
    const ink = UiKit.TEAL_DARK;
    const w = maxf(1.0, s * 0.03);
    U.outline(ci, U._pts(o, s, [0.22, 0.28, 0.78, 0.28, 0.78, 0.74, 0.22, 0.74]), ink, w);
    ci.draw_line(U._p(o, s, 0.5, 0.28), U._p(o, s, 0.5, 0.52), ink, w, true);
    ci.draw_line(U._p(o, s, 0.5, 0.52), U._p(o, s, 0.78, 0.52), ink, w, true);
    ci.draw_line(U._p(o, s, 0.34, 0.74), U._p(o, s, 0.42, 0.74), UiKit.PAPER, w * 1.6, true);
    ci.draw_circle(U._p(o, s, 0.64, 0.4), s * 0.05, UiKit.SAFFRON, true, -1.0, true);
    ci.draw_circle(U._p(o, s, 0.33, 0.45), s * 0.05, UiKit.MAROON, true, -1.0, true);
  }


  // ---------------------------------------------------------------- waiters / seating
  static get _WOOD() { return _WOOD.copy(); }
  static get _JUTE() { return _JUTE.copy(); }
  static get _STEEL() { return _STEEL.copy(); }
  static get _STEEL_DARK() { return _STEEL_DARK.copy(); }
  static get _CLAY() { return _CLAY.copy(); }


  /** A small kulhad standing on `base` (bottom centre), `h` tall. */
  static _cup(ci, base, h) {
    U.fill(ci, [base.add(new Vector2(-0.4 * h, -h)), base.add(new Vector2(0.4 * h, -h)),
      base.add(new Vector2(0.28 * h, 0.0)), base.add(new Vector2(-0.28 * h, 0.0))], _CLAY);
    U.fill(ci, U.ellipse_pts(base.add(new Vector2(0.0, -h)), 0.4 * h, 0.12 * h, 14), _CLAY.darkened(0.25));
    U.fill(ci, U.ellipse_pts(base.add(new Vector2(0.0, -h * 0.98)), 0.32 * h, 0.08 * h, 14), new Color(0.8, 0.55, 0.36));
  }


  /** Round steel serving tray (thali) with two kulhads on it. */
  static _tray(ci, o, s) {
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.5, 0.7), s * 0.46, s * 0.17, 28), _STEEL_DARK);
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.5, 0.66), s * 0.46, s * 0.17, 28), _STEEL);
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.5, 0.66), s * 0.37, s * 0.12, 28), _STEEL.lightened(0.22));
    ci.draw_arc(U._p(o, s, 0.5, 0.66), s * 0.41, PI * 1.15, PI * 1.45, 8, new Color(1, 1, 1, 0.7), maxf(1.0, s * 0.03), true);
    U._cup(ci, U._p(o, s, 0.38, 0.68), s * 0.3);
    U._cup(ci, U._p(o, s, 0.62, 0.64), s * 0.3);
  }


  /** Waiter: white kurta, red gamchha on the shoulder, tray held high. */
  static _waiter(ci, o, s) {
    const skin = new Color(0.9, 0.68, 0.48);
    const kurta = new Color(0.99, 0.98, 0.94);
    const red = new Color(0.82, 0.18, 0.16);
    // body
    U.fill(ci, U._pts(o, s, [0.14, 0.97, 0.18, 0.72, 0.3, 0.6, 0.56, 0.6, 0.68, 0.72, 0.72, 0.97]), kurta);
    U.outline(ci, U._pts(o, s, [0.14, 0.97, 0.18, 0.72, 0.3, 0.6, 0.56, 0.6, 0.68, 0.72, 0.72, 0.97]), new Color(0.55, 0.5, 0.45), maxf(1.0, s * 0.02));
    // gamchha over the left shoulder
    U.fill(ci, U._pts(o, s, [0.24, 0.62, 0.33, 0.6, 0.3, 0.92, 0.22, 0.92]), red);
    ci.draw_line(U._p(o, s, 0.25, 0.7), U._p(o, s, 0.32, 0.7), new Color(1, 1, 1, 0.8), maxf(1.0, s * 0.02), true);
    ci.draw_line(U._p(o, s, 0.24, 0.8), U._p(o, s, 0.31, 0.8), new Color(1, 1, 1, 0.8), maxf(1.0, s * 0.02), true);
    // raised right arm
    U.thick(ci, U._p(o, s, 0.58, 0.64), U._p(o, s, 0.74, 0.52), kurta.darkened(0.08), s * 0.1);
    U.thick(ci, U._p(o, s, 0.74, 0.52), U._p(o, s, 0.76, 0.34), skin, s * 0.08);
    // head with oiled hair
    ci.draw_circle(U._p(o, s, 0.43, 0.43), s * 0.15, skin, true, -1.0, true);
    U.fill(ci, U._pts(o, s, [0.28, 0.42, 0.3, 0.32, 0.38, 0.27, 0.5, 0.27, 0.57, 0.32, 0.58, 0.38, 0.45, 0.33, 0.33, 0.37]), new Color(0.18, 0.11, 0.08));
    ci.draw_circle(U._p(o, s, 0.39, 0.45), s * 0.022, new Color(0.2, 0.12, 0.08), true, -1.0, true);
    ci.draw_circle(U._p(o, s, 0.49, 0.45), s * 0.022, new Color(0.2, 0.12, 0.08), true, -1.0, true);
    ci.draw_arc(U._p(o, s, 0.44, 0.5), s * 0.05, 0.4, PI - 0.4, 8, new Color(0.4, 0.15, 0.1), maxf(1.0, s * 0.02), true);
    // tray on the palm, a kulhad on it
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.76, 0.33), s * 0.21, s * 0.06, 22), _STEEL_DARK);
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.76, 0.31), s * 0.21, s * 0.06, 22), _STEEL);
    U._cup(ci, U._p(o, s, 0.76, 0.31), s * 0.17);
    // steam curl
    ci.draw_arc(U._p(o, s, 0.79, 0.07), s * 0.04, PI * 0.5, PI * 1.5, 6, new Color(1, 1, 1, 0.85), maxf(1.0, s * 0.02), true);
  }


  /** Woven charpai in three-quarter view. */
  static _charpai(ci, o, s) {
    const dark = _WOOD.darkened(0.3);
    for (const leg of [[0.12, 0.52], [0.34, 0.68], [0.9, 0.52], [0.68, 0.38]]) {
      const lx = leg[0];
      const ly = leg[1];
      U.fill(ci, U._pts(o, s, [lx - 0.03, ly, lx + 0.03, ly, lx + 0.03, ly + 0.2, lx - 0.03, ly + 0.2]), dark);
    }
    const frame = U._pts(o, s, [0.08, 0.5, 0.68, 0.34, 0.94, 0.5, 0.34, 0.68]);
    U.fill(ci, frame, _WOOD);
    const inner = U._pts(o, s, [0.17, 0.5, 0.67, 0.375, 0.85, 0.5, 0.35, 0.625]);
    U.fill(ci, inner, _JUTE);
    const w = maxf(1.0, s * 0.018);
    const weave = _JUTE.darkened(0.25);
    for (let k = 0; k < 5; k++) {
      const f = (k + 1.0) / 6.0;
      ci.draw_line(U._p(o, s, lerpf(0.17, 0.67, f), lerpf(0.5, 0.375, f)), U._p(o, s, lerpf(0.35, 0.85, f), lerpf(0.625, 0.5, f)), weave, w, true);
      ci.draw_line(U._p(o, s, lerpf(0.17, 0.35, f), lerpf(0.5, 0.625, f)), U._p(o, s, lerpf(0.67, 0.85, f), lerpf(0.375, 0.5, f)), weave, w, true);
    }
    U.outline(ci, frame, dark, maxf(1.0, s * 0.02));
  }


  /** Top-down table set: a table between two charpais. */
  static _table_set(ci, o, s) {
    const w = maxf(1.0, s * 0.018);
    for (const x0 of [0.05, 0.71]) {
      const r = new Rect2(U._p(o, s, x0, 0.14), new Vector2(s * 0.24, s * 0.72));
      U.fill(ci, U.rrect_pts(r, s * 0.04), _WOOD);
      const inner = r.grow(-s * 0.035);
      U.fill(ci, U.rrect_pts(inner, s * 0.02), _JUTE);
      for (let k = 0; k < 6; k++) {
        const y = inner.position.y + inner.size.y * (k + 0.5) / 6.0;
        ci.draw_line(new Vector2(inner.position.x, y), new Vector2(inner.end.x, y), _JUTE.darkened(0.22), w, true);
      }
      ci.draw_line(new Vector2(inner.get_center().x, inner.position.y), new Vector2(inner.get_center().x, inner.end.y), _JUTE.darkened(0.22), w, true);
    }
    const top = new Rect2(U._p(o, s, 0.33, 0.24), new Vector2(s * 0.34, s * 0.52));
    U.fill(ci, U.rrect_pts(new Rect2(top.position.add(new Vector2(0, s * 0.04)), top.size), s * 0.04), _WOOD.darkened(0.3));
    U.fill(ci, U.rrect_pts(top, s * 0.04), _WOOD.lightened(0.12));
    ci.draw_circle(U._p(o, s, 0.44, 0.4), s * 0.05, _CLAY, true, -1.0, true);
    ci.draw_circle(U._p(o, s, 0.44, 0.4), s * 0.03, new Color(0.8, 0.55, 0.36), true, -1.0, true);
    ci.draw_circle(U._p(o, s, 0.56, 0.6), s * 0.05, _CLAY, true, -1.0, true);
    ci.draw_circle(U._p(o, s, 0.56, 0.6), s * 0.03, new Color(0.8, 0.55, 0.36), true, -1.0, true);
  }


  static _table_plus(ci, o, s) {
    U._table_set(ci, o.add(new Vector2(-s * 0.06, -s * 0.04)), s * 0.92);
    const c = U._p(o, s, 0.8, 0.8);
    ci.draw_circle(c, s * 0.19, UiKit.GAIN, true, -1.0, true);
    ci.draw_arc(c, s * 0.19, 0.0, TAU, 24, Color.WHITE, maxf(1.0, s * 0.03), true);
    const lw = s * 0.07;
    U.thick(ci, c.add(new Vector2(0, -s * 0.09)), c.add(new Vector2(0, s * 0.09)), Color.WHITE, lw);
    U.thick(ci, c.add(new Vector2(-s * 0.09, 0)), c.add(new Vector2(s * 0.09, 0)), Color.WHITE, lw);
  }


  // ---------------------------------------------------------------- core and feel (W2-HUD)
  /** COOKS (the kitchen stage): a kadai on a flame. Original drawing. */
  static _cooks(ci, o, s) {
    U._flame(ci, U._p(o, s, 0.5, 0.86), s * 0.14);
    const pan = [];
    for (let i = 0; i < 13; i++) {
      const a = lerpf(0.0, PI, i / 12.0);
      pan.append(U._p(o, s, 0.5, 0.42).add(new Vector2(cos(a) * s * 0.4, sin(a) * s * 0.3)));
    }
    U.fill(ci, pan, new Color(0.22, 0.2, 0.2));
    U.fill(ci, U.ellipse_pts(U._p(o, s, 0.5, 0.42), s * 0.4, s * 0.07, 20), new Color(0.95, 0.6, 0.2));
    for (const x of [0.38, 0.5, 0.62]) {
      ci.draw_circle(U._p(o, s, x, 0.4), s * 0.045, new Color(1.0, 0.85, 0.42), true, -1.0, true);
    }
    U.thick(ci, U._p(o, s, 0.06, 0.42), U._p(o, s, 0.12, 0.42), new Color(0.22, 0.2, 0.2), s * 0.07);
    U.thick(ci, U._p(o, s, 0.88, 0.42), U._p(o, s, 0.94, 0.42), new Color(0.22, 0.2, 0.2), s * 0.07);
  }


  /** HIGHWAY SIGNBOARD: a saffron board with two text lines on two posts. */
  static _signboard(ci, o, s) {
    const post = new Color(0.45, 0.28, 0.14);
    U.thick(ci, U._p(o, s, 0.28, 0.5), U._p(o, s, 0.28, 0.92), post, s * 0.08);
    U.thick(ci, U._p(o, s, 0.72, 0.5), U._p(o, s, 0.72, 0.92), post, s * 0.08);
    const board = new Rect2(U._p(o, s, 0.08, 0.1), new Vector2(s * 0.84, s * 0.48));
    U.fill(ci, U.rrect_pts(new Rect2(board.position.add(new Vector2(0, s * 0.04)), board.size), s * 0.06), UiKit.SAFFRON.darkened(0.35));
    U.fill(ci, U.rrect_pts(board, s * 0.06), UiKit.SAFFRON);
    U.outline(ci, U.rrect_pts(board.grow(-s * 0.04), s * 0.04), new Color(1, 1, 1, 0.9), maxf(1.0, s * 0.03));
    U.thick(ci, U._p(o, s, 0.22, 0.26), U._p(o, s, 0.78, 0.26), UiKit.MAROON, s * 0.07);
    U.thick(ci, U._p(o, s, 0.3, 0.42), U._p(o, s, 0.7, 0.42), Color.WHITE, s * 0.06);
  }


  /** AC FAMILY HALL: a cream hall with a maroon roof band, a teal door and a
   *  grey AC box on the wall. */
  static _family_hall(ci, o, s) {
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.08, 0.34), new Vector2(s * 0.84, s * 0.56)), s * 0.04), new Color(1.0, 0.93, 0.78));
    U.fill(ci, U._pts(o, s, [0.02, 0.36, 0.5, 0.12, 0.98, 0.36]), UiKit.MAROON);
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.4, 0.58), new Vector2(s * 0.2, s * 0.32)), s * 0.03), UiKit.TEAL);
    U.fill(ci, U.rrect_pts(new Rect2(U._p(o, s, 0.14, 0.48), new Vector2(s * 0.18, s * 0.16)), s * 0.02), new Color(0.56, 0.85, 0.86));
    const ac = new Rect2(U._p(o, s, 0.64, 0.44), new Vector2(s * 0.24, s * 0.12));
    U.fill(ci, U.rrect_pts(ac, s * 0.02), new Color(0.86, 0.88, 0.9));
    for (let k = 0; k < 3; k++) {
      const y = ac.position.y + ac.size.y * (k + 1.0) / 4.0;
      ci.draw_line(new Vector2(ac.position.x + s * 0.02, y), new Vector2(ac.end.x - s * 0.02, y), new Color(0.5, 0.52, 0.56), maxf(1.0, s * 0.015), true);
    }
  }


  /** A new highway: a road in perspective with a centre line and a milestone. */
  static _highway(ci, o, s) {
    U.fill(ci, U._pts(o, s, [0.42, 0.12, 0.58, 0.12, 0.92, 0.92, 0.08, 0.92]), new Color(0.3, 0.29, 0.3));
    for (let k = 0; k < 3; k++) {
      const y0 = 0.2 + 0.25 * k;
      const y1 = y0 + 0.12;
      U.thick(ci, U._p(o, s, 0.5, y0), U._p(o, s, 0.5, y1), new Color(1.0, 0.86, 0.5), s * (0.03 + 0.02 * k));
    }
    const m = new Rect2(U._p(o, s, 0.74, 0.34), new Vector2(s * 0.2, s * 0.3));
    U.fill(ci, U.rrect_pts(m, s * 0.08), Color.WHITE);
    U.fill(ci, U.rrect_pts(new Rect2(m.position, new Vector2(m.size.x, m.size.y * 0.42)), s * 0.08), UiKit.MARIGOLD);
  }


  /** BARAAT: a marigold wedding arch (the Shaadi gate) with hanging garlands. */
  static _baraat(ci, o, s) {
    const c = U._p(o, s, 0.5, 0.56);
    const r = s * 0.36;
    const pole = new Color(1.0, 0.86, 0.5);
    U.thick(ci, c.add(new Vector2(-r, 0.0)), c.add(new Vector2(-r, s * 0.36)), pole, s * 0.08);
    U.thick(ci, c.add(new Vector2(r, 0.0)), c.add(new Vector2(r, s * 0.36)), pole, s * 0.08);
    ci.draw_arc(c, r, PI, TAU, 24, UiKit.MARIGOLD, s * 0.1, true);
    for (let i = 0; i < 7; i++) {
      const a = PI + PI * i / 6.0;
      const col = i % 2 === 0 ? new Color(1.0, 0.45, 0.1) : new Color(1.0, 0.8, 0.2);
      ci.draw_circle(c.add(new Vector2(cos(a), sin(a)).mul(r)), s * 0.07, col, true, -1.0, true);
    }
    for (const x of [-0.18, 0.0, 0.18]) {
      const top = c.add(new Vector2(s * x, -sqrt(maxf(0.0, r * r - pow(s * x, 2.0)))));
      U.thick(ci, top, top.add(new Vector2(0.0, s * 0.18)), new Color(1.0, 0.62, 0.15), s * 0.035);
      ci.draw_circle(top.add(new Vector2(0.0, s * 0.2)), s * 0.04, new Color(1.0, 0.45, 0.1), true, -1.0, true);
    }
  }
}

/** Short alias the static painters use (GDScript calls them unqualified). */
const U = UiIcon;


/** Renders queued looks one per frame in an off-screen SubViewport.
 *  (GDScript inner class UiIcon._IconBaker; it sits between _bake_done() and
 *  the geometry helpers in the .gd.) */
class _IconBaker extends Node {
  _queue = [];
  _vp = null;
  _busy = false;

  _ready() {
    this._vp = new SubViewport();
    this._vp.name = 'Bake';
    this._vp.transparent_bg = true;
    this._vp.disable_3d = true;
    this._vp.gui_disable_input = true;
    this._vp.render_target_update_mode = SubViewport.UPDATE_DISABLED;
    this._vp.size = new Vector2i(8, 8);
    this.add_child(this._vp);
  }

  request(k) {
    if (!this._queue.has(k)) {
      this._queue.append(k);
    }
  }

  _process(_delta) {
    if (this._busy || this._queue.is_empty() || this._vp == null) {
      return;
    }
    this._bake_next();
  }

  async _bake_next() {
    this._busy = true;
    const k = this._queue.pop_front();
    const proto = this._proto_for(k);
    if (proto == null) {
      this._busy = false;
      return;
    }
    const ic = new UiIcon(proto.icon_name, proto.size, proto.tint, proto.bg);
    ic.bake = false;
    ic.bg_shape = proto.bg_shape;
    ic.pad = proto.pad;
    ic.alt = new Color(proto.alt);
    const sc = UiIcon.BAKE_SCALE;
    this._vp.size = new Vector2i(ceili(proto.size.x * sc), ceili(proto.size.y * sc));
    this._vp.canvas_transform = Transform2D.IDENTITY.scaled(new Vector2(sc, sc));
    this._vp.add_child(ic);
    this._vp.render_target_update_mode = SubViewport.UPDATE_ONCE;
    await RenderingServer.frame_post_draw.wait();
    if (!is_instance_valid(this)) {
      return;
    }
    let tex = null;
    const vt = this._vp.get_texture();
    const img = vt != null ? vt.get_image() : null;
    if (img != null && !img.is_empty() && img.get_width() === this._vp.size.x) {
      img.generate_mipmaps();
      tex = ImageTexture.create_from_image(img);
    }
    this._vp.remove_child(ic);
    ic.free();
    UiIcon._bake_done(k, tex);
    this._busy = false;
  }

  _proto_for(k) {
    const ids = dget(UiIcon._waiting, k, []);
    for (const v of ids) {
      const o = instance_from_id(int(v));
      if (o != null && is_instance_valid(o) && o instanceof UiIcon) {
        return o;
      }
    }
    derase(UiIcon._waiting, k);
    return null;
  }
}

/** GDScript inner class `UiIcon._IconBaker`. */
UiIcon._IconBaker = _IconBaker;

export default UiIcon;
