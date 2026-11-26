// Port of scripts/v3/world/dish_art.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  RefCounted, Vector2, Vector3, Color, Rect2i, Image, ImageTexture,
  sin, cos, sqrt, pow, PI, maxi, mini, maxf, absf, int, lerpf, clampi, floorf, dhas,
} from '../../../gd/index.js';
import { Game } from '../../autoload.js';

/**
 * Dish icons for the order bubbles and the UI (station menus,
 * docs/v3-station-menus.md §7.5). draw() paints one dish's icon onto a 96 x
 * 108 bubble image, `dx` texels right of the one-item art's centre (x 48),
 * item centred around (48, 46). The five original drawers (kulhad, roti,
 * lassi glass, bhurji plate, dal katori) moved here from traveller.gd with
 * their pixels unchanged; the eleven station-menu dishes use the same
 * filled-ellipse / span style.
 * icon_texture() returns the icon alone on a transparent canvas (cached)
 * for the NEW ON THE MENU pop, the station sheet's MENU chips, the product
 * card and the Daftar.
 *
 * Core-and-feel (docs/core-and-feel/build-plan.md 4.2):
 *  - C8.1: NH 44's chai (`chai.chai`) is served in a ribbed cutting-chai
 *    glass on a steel saucer now (the `pass_plate` model), so its bubble is
 *    the glass; the kulhad drawer lives on for NH 48's `chai.masala_chai`.
 *  - C6.3: NH 48 (Rajasthan) dishes. New drawers: gur ki chai (the glass,
 *    darker, a jaggery lump), shikanji (tall glass), missi roti, tandoori
 *    roti with lahsun chutney (roti + red katori), baati, rabri, dal baati
 *    churma, gatte, ker sangri, laal maas. NH 48 dishes served in an NH 44
 *    item reuse its drawer: masala chai -> kulhad, kesariya thandai -> kesar
 *    doodh, laccha paratha -> keema paratha, makhaniya -> lassi, chaach ->
 *    chaas, kesar lassi -> mango lassi.
 *  - A bare station id resolves to the current location's dish 1, and
 *    icon_texture() caches by that resolved id (the cache is static and
 *    survives the scene reload of a highway move).
 */

const W = 96;
const H = 108;
const ROTI_SPOTS = [new Vector2(38, 36), new Vector2(57, 40), new Vector2(44, 55), new Vector2(60, 53), new Vector2(35, 49), new Vector2(51, 31)];
const STEAM = new Color(0.62, 0.62, 0.66);
const STEEL = new Color(0.74, 0.77, 0.8);

export class DishArt extends RefCounted {
  static W = W;
  static H = H;
  static ROTI_SPOTS = ROTI_SPOTS;
  static STEAM = STEAM;
  static STEEL = STEEL;

  static _icon_tex = {};

  /** The full dish id `dish_id` stands for: "chai.coffee" stays as it is; a bare
   *  station id ("chai") becomes that station's dish 1 at the current location. */
  static resolve(dish_id) {
    const sid = dish_id.get_slice('.', 0);
    let key = dish_id.find('.') >= 0 ? dish_id.substr(sid.length + 1) : '';
    if (key === '') {
      const first = Game.dish_at(sid, 0);
      key = first !== '' ? first.substr(sid.length + 1) : sid;
    }
    return sid + '.' + key;
  }

  /** Paints dish `dish_id` ("chai.coffee"; a bare station id or an unknown
   *  dish draws that station's dish 1; anything else the dal katori). */
  static draw(img, dish_id, dx) {
    const rid = DishArt.resolve(dish_id);
    const sid = rid.get_slice('.', 0);
    switch (rid) {
      case 'chai.chai':
        DishArt._draw_chai_glass(img, dx, false);
        break;
      case 'chai.masala_chai':
        DishArt._draw_kulhad(img, dx);
        break;
      case 'chai.gur_chai':
        DishArt._draw_chai_glass(img, dx, true);
        break;
      case 'chai.shikanji':
        DishArt._draw_shikanji(img, dx);
        break;
      case 'chai.thandai':
        DishArt._draw_kesar_doodh(img, dx);
        break;
      case 'tandoor.missi_roti':
        DishArt._draw_missi_roti(img, dx);
        break;
      case 'tandoor.tandoori_roti':
        DishArt._draw_lahsun_roti(img, dx);
        break;
      case 'tandoor.baati':
        DishArt._draw_baati(img, dx);
        break;
      case 'tandoor.laccha_paratha':
        DishArt._draw_keema_paratha(img, dx);
        break;
      case 'lassi.makhaniya':
        DishArt._draw_lassi(img, dx);
        break;
      case 'lassi.chaach':
        DishArt._draw_chaas(img, dx);
        break;
      case 'lassi.kesar_lassi':
        DishArt._draw_mango_lassi(img, dx);
        break;
      case 'lassi.rabri':
        DishArt._draw_rabri(img, dx);
        break;
      case 'kadai.dal_baati':
        DishArt._draw_dal_baati(img, dx);
        break;
      case 'kadai.gatte':
        DishArt._draw_gatte(img, dx);
        break;
      case 'kadai.ker_sangri':
        DishArt._draw_ker_sangri(img, dx);
        break;
      case 'kadai.laal_maas':
        DishArt._draw_laal_maas(img, dx);
        break;
      case 'chai.coffee':
        DishArt._draw_coffee(img, dx);
        break;
      case 'chai.green_tea':
        DishArt._draw_green_tea(img, dx);
        break;
      case 'chai.kesar_doodh':
        DishArt._draw_kesar_doodh(img, dx);
        break;
      case 'tandoor.roti':
        DishArt._draw_roti(img, dx);
        break;
      case 'tandoor.naan':
        DishArt._draw_naan(img, dx);
        break;
      case 'tandoor.keema_paratha':
        DishArt._draw_keema_paratha(img, dx);
        break;
      case 'tandoor.kulcha':
        DishArt._draw_kulcha(img, dx);
        break;
      case 'lassi.lassi':
        DishArt._draw_lassi(img, dx);
        break;
      case 'lassi.chaas':
        DishArt._draw_chaas(img, dx);
        break;
      case 'lassi.mango_lassi':
        DishArt._draw_mango_lassi(img, dx);
        break;
      case 'lassi.patiala':
        DishArt._draw_patiala(img, dx);
        break;
      case 'kadai.bhurji':
        DishArt._draw_bhurji(img, dx);
        break;
      case 'kadai.dal':
        DishArt._draw_dal(img, dx);
        break;
      case 'kadai.paneer':
        DishArt._draw_paneer(img, dx);
        break;
      case 'kadai.chole':
        DishArt._draw_chole(img, dx);
        break;
      default:
        switch (sid) {
          case 'chai':
            DishArt._draw_chai_glass(img, dx, false);
            break;
          case 'tandoor':
            DishArt._draw_roti(img, dx);
            break;
          case 'lassi':
            DishArt._draw_lassi(img, dx);
            break;
          case 'bhurji':
            DishArt._draw_bhurji(img, dx);
            break;
          default:
            DishArt._draw_dal(img, dx);
            break;
        }
        break;
    }
  }

  /** The icon alone (no bubble) on a transparent W x H image; cached per
   *  resolved dish id (a bare station id follows the current location). */
  static icon_texture(dish_id) {
    const rid = DishArt.resolve(dish_id);
    if (dhas(DishArt._icon_tex, rid)) {
      const cached = DishArt._icon_tex[rid];
      return cached;
    }
    const img = Image.create_empty(W, H, false, Image.FORMAT_RGBA8);
    img.fill(new Color(0.0, 0.0, 0.0, 0.0));
    DishArt.draw(img, rid, 0.0);
    img.generate_mipmaps();
    const tex = ImageTexture.create_from_image(img);
    DishArt._icon_tex[rid] = tex;
    return tex;
  }

  /** Filled ellipse (texel centres inside). Each row's texels inside form one
   *  span: found from both ends inward, then one fill_rect. */
  static _ellipse(img, cx, cy, rx, ry, col) {
    const xa = maxi(int(cx - rx) - 1, 0);
    const xb = mini(int(cx + rx) + 1, img.get_width() - 1);
    const y_end = mini(int(cy + ry) + 1, img.get_height() - 1) + 1;
    for (let y = maxi(int(cy - ry) - 1, 0); y < y_end; y++) {
      const dy = (y + 0.5 - cy) / ry;
      let x0 = xa;
      while (x0 <= xb) {
        const u = (x0 + 0.5 - cx) / rx;
        if (u * u + dy * dy <= 1.0) break;
        x0 += 1;
      }
      if (x0 > xb) continue;
      let x1 = xb;
      while (x1 > x0) {
        const u = (x1 + 0.5 - cx) / rx;
        if (u * u + dy * dy <= 1.0) break;
        x1 -= 1;
      }
      img.fill_rect(new Rect2i(x0, y, x1 - x0 + 1, 1), col);
    }
  }

  /** A tapering glass / cup body from top_y to bot_y: half width hw0 -> hw1,
   *  `side` shaded right of cx + hw x side_at, an optional light stripe. */
  static _tumbler(img, cx, top_y, bot_y, hw0, hw1, body,
    side, side_at = 0.4, stripe = true, stripe_col = new Color(0.95, 0.97, 0.98)) {
    for (let y = int(top_y); y < int(bot_y) + 1; y++) {
      const u = (y - top_y) / maxf(1.0, bot_y - top_y);
      const hw = lerpf(hw0, hw1, u);
      const xs = int(cx - hw);
      const xe = int(cx + hw);
      const xr = clampi(int(floorf(cx + hw * side_at)) + 1, xs, xe + 1);
      if (xr > xs) img.fill_rect(new Rect2i(xs, y, xr - xs, 1), body);
      if (xe >= xr) img.fill_rect(new Rect2i(xr, y, xe - xr + 1, 1), side);
      if (stripe) {
        const xl = int(cx - hw * 0.55);
        img.fill_rect(new Rect2i(xl, y, 2, 1), stripe_col);
      }
    }
  }

  static _steam_wisps(img, cx, base_y, n, rise, dx0, pitch, r = 1.4) {
    for (let k = 0; k < n; k++) {
      const bx = cx + dx0 + k * pitch;
      for (let i = 0; i < rise; i++) {
        const sy = base_y - i;
        const sx = bx + sin(i * 0.7 + k) * 2.5;
        DishArt._ellipse(img, sx, sy, r, r, STEAM);
      }
    }
  }

  // ================================================================ the original five (pixels unchanged)
  /** Terracotta kulhad with chai and a wisp of steam (`dx`: see draw). */
  static _draw_kulhad(img, dx) {
    const clay = new Color(0.78, 0.4, 0.2);
    const clay_dark = new Color(0.58, 0.26, 0.12);
    const cx = 48.0 + dx;
    const top_y = 28.0;
    const bot_y = 66.0;
    const clay_side = clay.darkened(0.15);
    for (let y = int(top_y); y < int(bot_y) + 1; y++) {
      const u = (y - top_y) / (bot_y - top_y);
      const hw = lerpf(19.0, 13.0, u);
      const xs = int(cx - hw);
      const xe = int(cx + hw);
      if (y > 36 && y < 41) {
        img.fill_rect(new Rect2i(xs, y, xe - xs + 1, 1), clay_dark);
        continue;
      }
      // shaded right side: texels with x > cx + hw * 0.45
      const xr = clampi(int(floorf(cx + hw * 0.45)) + 1, xs, xe + 1);
      if (xr > xs) img.fill_rect(new Rect2i(xs, y, xr - xs, 1), clay);
      if (xe >= xr) img.fill_rect(new Rect2i(xr, y, xe - xr + 1, 1), clay_side);
    }
    DishArt._ellipse(img, cx, bot_y, 13.0, 3.5, clay_dark);
    DishArt._ellipse(img, cx, top_y, 19.5, 5.5, clay_dark);
    DishArt._ellipse(img, cx, top_y, 16.5, 4.0, new Color(0.72, 0.47, 0.25));
    DishArt._ellipse(img, cx - 3.0, top_y - 0.5, 6.0, 1.6, new Color(0.95, 0.85, 0.66));
    const steam = new Color(0.62, 0.62, 0.66);
    for (let k = 0; k < 2; k++) {
      const bx = cx - 6.0 + k * 11.0;
      for (let i = 0; i < 12; i++) {
        const sy = 21.0 - i;
        const sx = bx + sin(i * 0.7 + k) * 2.5;
        DishArt._ellipse(img, sx, sy, 1.4, 1.4, steam);
      }
    }
  }

  /** Tandoori roti with char spots and a dab of butter (`dx`: see draw). */
  static _draw_roti(img, dx) {
    DishArt._ellipse(img, 48.0 + dx, 46.0, 25.0, 23.0, new Color(0.6, 0.38, 0.18));
    DishArt._ellipse(img, 48.0 + dx, 45.0, 23.0, 21.0, new Color(0.93, 0.74, 0.43));
    for (const sp of ROTI_SPOTS) {
      DishArt._ellipse(img, sp.x + dx, sp.y, 3.0, 2.4, new Color(0.48, 0.28, 0.12));
    }
    DishArt._ellipse(img, 49.0 + dx, 45.0, 5.5, 4.5, new Color(1.0, 0.86, 0.3));
  }

  /** Tall steel glass of lassi: white lassi top, a cream malai dome and a
   *  saffron dot (`dx`: see draw). */
  static _draw_lassi(img, dx) {
    const steel = new Color(0.74, 0.77, 0.8);
    const steel_side = steel.darkened(0.18);
    const cx = 48.0 + dx;
    const top_y = 28.0;
    const bot_y = 69.0;
    for (let y = int(top_y); y < int(bot_y) + 1; y++) {
      const u = (y - top_y) / (bot_y - top_y);
      const hw = lerpf(15.0, 11.0, u);
      const xs = int(cx - hw);
      const xe = int(cx + hw);
      const xr = clampi(int(floorf(cx + hw * 0.4)) + 1, xs, xe + 1);
      if (xr > xs) img.fill_rect(new Rect2i(xs, y, xr - xs, 1), steel);
      if (xe >= xr) img.fill_rect(new Rect2i(xr, y, xe - xr + 1, 1), steel_side);
      // light stripe down the left of the glass
      const xl = int(cx - hw * 0.55);
      img.fill_rect(new Rect2i(xl, y, 2, 1), new Color(0.95, 0.97, 0.98));
    }
    DishArt._ellipse(img, cx, bot_y, 11.0, 3.0, steel.darkened(0.35));
    DishArt._ellipse(img, cx, top_y, 15.5, 4.5, steel.darkened(0.3));
    DishArt._ellipse(img, cx, top_y, 13.5, 3.6, new Color(0.98, 0.97, 0.93));
    DishArt._ellipse(img, cx, top_y - 3.5, 10.0, 6.0, new Color(1.0, 0.93, 0.74));
    DishArt._ellipse(img, cx - 3.0, top_y - 6.0, 4.0, 1.8, new Color(1.0, 0.98, 0.9));
    DishArt._ellipse(img, cx + 2.0, top_y - 6.5, 2.2, 2.0, new Color(0.95, 0.55, 0.12));
    DishArt._ellipse(img, cx - 4.5, top_y - 4.0, 1.6, 1.2, new Color(0.45, 0.7, 0.25));
  }

  /** Steel plate of egg bhurji (yellow mound, red / green flecks) with two
   *  golden pav (`dx`: see draw). */
  static _draw_bhurji(img, dx) {
    const cx = 48.0 + dx;
    DishArt._ellipse(img, cx, 53.0, 28.0, 15.0, new Color(0.55, 0.57, 0.6));
    DishArt._ellipse(img, cx, 51.5, 26.0, 13.0, new Color(0.8, 0.82, 0.85));
    DishArt._ellipse(img, cx, 51.5, 20.0, 9.0, new Color(0.88, 0.9, 0.92));
    // bhurji mound on the left half
    DishArt._ellipse(img, cx - 7.0, 48.0, 14.0, 8.5, new Color(0.86, 0.62, 0.12));
    DishArt._ellipse(img, cx - 7.5, 46.5, 12.5, 7.0, new Color(0.99, 0.8, 0.24));
    DishArt._ellipse(img, cx - 10.0, 44.0, 5.0, 2.2, new Color(1.0, 0.92, 0.55));
    for (const f of [new Vector3(-12.0, 47.0, 0.0), new Vector3(-4.0, 44.0, 1.0), new Vector3(-1.0, 49.0, 0.0),
      new Vector3(-9.0, 51.0, 1.0), new Vector3(-15.0, 50.0, 1.0), new Vector3(-6.0, 48.5, 0.0)]) {
      const col = f.z < 0.5 ? new Color(0.85, 0.2, 0.14) : new Color(0.25, 0.58, 0.18);
      DishArt._ellipse(img, cx + f.x, f.y, 1.6, 1.3, col);
    }
    // two toasted pav on the right
    for (const pv of [new Vector2(11.0, 46.0), new Vector2(15.0, 54.0)]) {
      DishArt._ellipse(img, cx + pv.x, pv.y, 8.5, 6.0, new Color(0.62, 0.36, 0.14));
      DishArt._ellipse(img, cx + pv.x, pv.y - 0.8, 7.5, 5.0, new Color(0.88, 0.6, 0.28));
      DishArt._ellipse(img, cx + pv.x - 1.5, pv.y - 2.5, 4.0, 1.6, new Color(1.0, 0.86, 0.45));
    }
  }

  /** Steel katori of dark dal makhani with a cream swirl, a butter cube and a
   *  coriander leaf, a wisp of steam (`dx`: see draw). Also the icon of any
   *  station without its own art. */
  static _draw_dal(img, dx) {
    const cx = 48.0 + dx;
    DishArt._ellipse(img, cx, 50.0, 24.0, 15.0, new Color(0.55, 0.57, 0.6));
    DishArt._ellipse(img, cx, 42.0, 24.0, 8.0, new Color(0.75, 0.77, 0.8));
    DishArt._ellipse(img, cx, 42.0, 20.0, 6.0, new Color(0.36, 0.15, 0.07));
    DishArt._ellipse(img, cx - 1.0, 41.5, 17.0, 4.6, new Color(0.47, 0.21, 0.1));
    DishArt._ellipse(img, cx - 5.0, 41.0, 7.0, 1.7, new Color(0.99, 0.95, 0.86));
    DishArt._ellipse(img, cx + 3.0, 43.0, 6.0, 1.5, new Color(0.99, 0.95, 0.86));
    DishArt._ellipse(img, cx + 7.0, 39.5, 3.4, 2.6, new Color(1.0, 0.86, 0.3));
    DishArt._ellipse(img, cx - 11.0, 43.0, 2.4, 1.4, new Color(0.3, 0.6, 0.2));
    const steam = new Color(0.62, 0.62, 0.66);
    for (let k = 0; k < 2; k++) {
      const bx = cx - 5.0 + k * 10.0;
      for (let i = 0; i < 10; i++) {
        const sy = 33.0 - i;
        const sx = bx + sin(i * 0.7 + k) * 2.2;
        DishArt._ellipse(img, sx, sy, 1.3, 1.3, steam);
      }
    }
  }

  // ================================================================ chai counter
  /** Filter coffee: a steel tumbler standing in a wider dabara, brown coffee
   *  top with a cream froth crescent, two steam wisps. */
  static _draw_coffee(img, dx) {
    const steel = new Color(0.74, 0.77, 0.8);
    const cx = 48.0 + dx;
    // dabara (flat steel dish) under the tumbler
    DishArt._ellipse(img, cx, 64.0, 24.0, 8.0, steel.darkened(0.35));
    DishArt._ellipse(img, cx, 62.5, 22.5, 6.5, steel);
    DishArt._ellipse(img, cx, 62.0, 16.0, 4.0, steel.darkened(0.12));
    // tumbler (trapezoid, wider at the top)
    DishArt._tumbler(img, cx, 30.0, 60.0, 13.0, 10.0, steel, steel.darkened(0.18), 0.4, true);
    DishArt._ellipse(img, cx, 60.0, 10.0, 2.6, steel.darkened(0.35));
    DishArt._ellipse(img, cx, 30.0, 13.5, 4.0, steel.darkened(0.3));
    DishArt._ellipse(img, cx, 30.0, 11.5, 3.2, new Color(0.42, 0.24, 0.12));
    DishArt._ellipse(img, cx - 3.0, 29.0, 6.5, 1.8, new Color(0.93, 0.86, 0.74));
    DishArt._ellipse(img, cx + 1.0, 29.5, 3.5, 1.2, new Color(0.42, 0.24, 0.12));
    DishArt._steam_wisps(img, cx, 23.0, 2, 10, -5.0, 10.0, 1.3);
  }

  /** Green tea: a glass cup on a steel saucer, pale-green tea, a floating leaf
   *  and a lemon slice on the rim. */
  static _draw_green_tea(img, dx) {
    const glass = new Color(0.86, 0.93, 0.8);
    const tea = new Color(0.72, 0.84, 0.45);
    const cx = 48.0 + dx;
    const steel = new Color(0.74, 0.77, 0.8);
    DishArt._ellipse(img, cx, 63.0, 25.0, 7.5, steel.darkened(0.35));
    DishArt._ellipse(img, cx, 61.5, 23.5, 6.0, steel);
    // glass cup body
    DishArt._tumbler(img, cx, 36.0, 59.0, 15.0, 12.0, glass, glass.darkened(0.14), 0.45, true, new Color(0.97, 1.0, 0.95));
    // tea seen through the glass
    for (let y = 40; y < 58; y++) {
      const u = (y - 36.0) / 23.0;
      const hw = lerpf(15.0, 12.0, u) - 2.0;
      img.fill_rect(new Rect2i(int(cx - hw), y, int(2.0 * hw), 1), y % 7 !== 0 ? tea : tea.darkened(0.08));
    }
    // handle: a ring of small ellipses on the right side
    for (let i = 0; i < 9; i++) {
      const a = -PI * 0.5 + PI * i / 8.0;
      DishArt._ellipse(img, cx + 15.0 + cos(a) * 5.5, 47.0 + sin(a) * 6.5, 1.8, 1.8, glass.darkened(0.2));
    }
    DishArt._ellipse(img, cx, 59.0, 12.0, 3.0, glass.darkened(0.3));
    DishArt._ellipse(img, cx, 36.0, 15.5, 4.4, glass.darkened(0.3));
    DishArt._ellipse(img, cx, 36.0, 13.5, 3.5, tea.lightened(0.1));
    // floating leaf, lemon slice on the rim
    DishArt._ellipse(img, cx - 4.0, 36.0, 4.0, 1.6, new Color(0.3, 0.6, 0.2));
    DishArt._ellipse(img, cx + 11.0, 31.0, 5.5, 5.5, new Color(1.0, 0.86, 0.3));
    DishArt._ellipse(img, cx + 11.0, 31.0, 3.6, 3.6, new Color(1.0, 0.95, 0.6));
    DishArt._steam_wisps(img, cx, 29.0, 1, 7, -6.0, 0.0, 1.2);
  }

  /** Kesar doodh: the kulhad with a pale-orange milk top, pista flecks and
   *  saffron threads, one steam wisp. */
  static _draw_kesar_doodh(img, dx) {
    const clay = new Color(0.78, 0.4, 0.2);
    const clay_dark = new Color(0.58, 0.26, 0.12);
    const cx = 48.0 + dx;
    const top_y = 28.0;
    const bot_y = 66.0;
    const clay_side = clay.darkened(0.15);
    for (let y = int(top_y); y < int(bot_y) + 1; y++) {
      const u = (y - top_y) / (bot_y - top_y);
      const hw = lerpf(19.0, 13.0, u);
      const xs = int(cx - hw);
      const xe = int(cx + hw);
      if (y > 36 && y < 41) {
        img.fill_rect(new Rect2i(xs, y, xe - xs + 1, 1), clay_dark);
        continue;
      }
      const xr = clampi(int(floorf(cx + hw * 0.45)) + 1, xs, xe + 1);
      if (xr > xs) img.fill_rect(new Rect2i(xs, y, xr - xs, 1), clay);
      if (xe >= xr) img.fill_rect(new Rect2i(xr, y, xe - xr + 1, 1), clay_side);
    }
    DishArt._ellipse(img, cx, bot_y, 13.0, 3.5, clay_dark);
    DishArt._ellipse(img, cx, top_y, 19.5, 5.5, clay_dark);
    DishArt._ellipse(img, cx, top_y, 16.5, 4.0, new Color(1.0, 0.85, 0.6));
    DishArt._ellipse(img, cx - 4.0, top_y - 0.8, 6.0, 1.6, new Color(1.0, 0.93, 0.78));
    for (const f of [new Vector2(-9.0, 28.5), new Vector2(-2.0, 30.0), new Vector2(5.0, 27.5), new Vector2(10.0, 29.5)]) {
      DishArt._ellipse(img, cx + f.x, f.y, 1.6, 1.2, new Color(0.35, 0.62, 0.22));
    }
    for (const t of [new Vector2(-5.0, 27.0), new Vector2(2.0, 28.5), new Vector2(8.0, 26.5)]) {
      img.fill_rect(new Rect2i(int(cx + t.x), int(t.y), 3, 1), new Color(0.95, 0.45, 0.1));
    }
    DishArt._steam_wisps(img, cx, 21.0, 1, 11, 2.0, 0.0, 1.4);
  }

  // ================================================================ tandoor
  /** Naan: a teardrop (wide end down) with char spots and a butter dab. */
  static _draw_naan(img, dx) {
    const cx = 48.0 + dx;
    const outline = new Color(0.6, 0.38, 0.18);
    const body = new Color(0.95, 0.8, 0.5);
    // teardrop = stacked ellipses, narrow at the top
    for (let i = 0; i < 16; i++) {
      const u = i / 15.0;
      const cy = 26.0 + u * 38.0;
      const rx = lerpf(7.0, 24.0, sqrt(u));
      DishArt._ellipse(img, cx, cy, rx + 1.6, 4.5, outline);
    }
    for (let i = 0; i < 16; i++) {
      const u = i / 15.0;
      const cy = 26.0 + u * 38.0;
      const rx = lerpf(7.0, 24.0, sqrt(u));
      DishArt._ellipse(img, cx, cy, rx, 3.6, body);
    }
    for (const sp of [new Vector2(-3.0, 36.0), new Vector2(8.0, 46.0), new Vector2(-11.0, 52.0), new Vector2(4.0, 58.0), new Vector2(13.0, 57.0)]) {
      DishArt._ellipse(img, cx + sp.x, sp.y, 3.0, 2.3, new Color(0.52, 0.3, 0.12));
    }
    DishArt._ellipse(img, cx - 2.0, 47.0, 5.0, 3.8, new Color(1.0, 0.86, 0.3));
  }

  /** Keema paratha: the roti disc with a darker layered rim, mince dots, an
   *  onion ring and a coriander fleck. */
  static _draw_keema_paratha(img, dx) {
    const cx = 48.0 + dx;
    DishArt._ellipse(img, cx, 46.0, 25.0, 23.0, new Color(0.55, 0.33, 0.15));
    DishArt._ellipse(img, cx, 45.5, 23.5, 21.5, new Color(0.72, 0.5, 0.26));
    DishArt._ellipse(img, cx, 45.0, 21.0, 19.0, new Color(0.88, 0.66, 0.36));
    for (const sp of [new Vector2(-10.0, 38.0), new Vector2(2.0, 34.0), new Vector2(11.0, 41.0), new Vector2(-6.0, 49.0),
      new Vector2(6.0, 52.0), new Vector2(-13.0, 55.0), new Vector2(13.0, 54.0)]) {
      DishArt._ellipse(img, cx + sp.x, sp.y, 2.6, 2.2, new Color(0.45, 0.25, 0.12));
    }
    DishArt._ellipse(img, cx + 3.0, 44.0, 6.0, 4.6, new Color(0.93, 0.78, 0.84));
    DishArt._ellipse(img, cx + 3.0, 44.0, 3.8, 2.8, new Color(0.88, 0.66, 0.36));
    DishArt._ellipse(img, cx - 4.0, 42.0, 2.4, 1.5, new Color(0.3, 0.6, 0.2));
  }

  /** Amritsari kulcha: the roti disc, paler, with a cross-hatch, a butter dab
   *  and a small red chilli. */
  static _draw_kulcha(img, dx) {
    const cx = 48.0 + dx;
    DishArt._ellipse(img, cx, 46.0, 25.0, 23.0, new Color(0.6, 0.38, 0.18));
    DishArt._ellipse(img, cx, 45.0, 23.0, 21.0, new Color(0.96, 0.84, 0.58));
    const line = new Color(0.7, 0.5, 0.26);
    for (let k = 0; k < 2; k++) {
      const y0 = 38.0 + k * 14.0;
      img.fill_rect(new Rect2i(int(cx - 16.0), int(y0), 32, 2), line);
    }
    for (let k = 0; k < 2; k++) {
      const x0 = cx - 7.0 + k * 14.0;
      for (let y = 28; y < 63; y++) {
        const hw = sqrt(maxf(0.0, 1.0 - pow((y - 45.0) / 21.0, 2.0))) * 23.0;
        if (absf(x0 - cx) < hw) img.fill_rect(new Rect2i(int(x0), y, 2, 1), line);
      }
    }
    DishArt._ellipse(img, cx - 2.0, 44.0, 5.5, 4.0, new Color(1.0, 0.86, 0.3));
    DishArt._ellipse(img, cx + 12.0, 52.0, 5.0, 1.8, new Color(0.85, 0.15, 0.1));
    DishArt._ellipse(img, cx + 16.5, 51.0, 1.4, 1.2, new Color(0.3, 0.55, 0.2));
  }

  // ================================================================ lassi stand
  /** Chaas: the lassi glass, thinner, a white top with jeera specks and two
   *  mint leaves. */
  static _draw_chaas(img, dx) {
    const steel = new Color(0.74, 0.77, 0.8);
    const cx = 48.0 + dx;
    const top_y = 28.0;
    const bot_y = 69.0;
    DishArt._tumbler(img, cx, top_y, bot_y, 13.0, 10.0, steel, steel.darkened(0.18), 0.4, true);
    DishArt._ellipse(img, cx, bot_y, 10.0, 2.8, steel.darkened(0.35));
    DishArt._ellipse(img, cx, top_y, 13.5, 4.0, steel.darkened(0.3));
    DishArt._ellipse(img, cx, top_y, 11.5, 3.2, new Color(0.97, 0.97, 0.94));
    for (const f of [new Vector2(-7.0, 28.0), new Vector2(-2.0, 29.5), new Vector2(3.0, 27.0), new Vector2(7.0, 29.0), new Vector2(0.0, 26.5)]) {
      img.fill_rect(new Rect2i(int(cx + f.x), int(f.y), 2, 1), new Color(0.35, 0.22, 0.1));
    }
    DishArt._ellipse(img, cx - 5.0, 24.5, 4.0, 2.0, new Color(0.3, 0.62, 0.22));
    DishArt._ellipse(img, cx + 1.0, 23.0, 3.6, 1.8, new Color(0.38, 0.7, 0.26));
  }

  /** Mango lassi: the lassi glass with an orange body, a mango slice on the
   *  rim and a cream dome. */
  static _draw_mango_lassi(img, dx) {
    const body = new Color(1.0, 0.7, 0.2);
    const cx = 48.0 + dx;
    const top_y = 28.0;
    const bot_y = 69.0;
    DishArt._tumbler(img, cx, top_y, bot_y, 15.0, 11.0, body, body.darkened(0.18), 0.4, true, new Color(1.0, 0.88, 0.6));
    const steel = new Color(0.74, 0.77, 0.8);
    DishArt._ellipse(img, cx, bot_y, 11.0, 3.0, steel.darkened(0.35));
    DishArt._ellipse(img, cx, top_y, 15.5, 4.5, steel.darkened(0.3));
    DishArt._ellipse(img, cx, top_y, 13.5, 3.6, new Color(1.0, 0.8, 0.4));
    DishArt._ellipse(img, cx, top_y - 3.5, 10.0, 6.0, new Color(1.0, 0.93, 0.74));
    DishArt._ellipse(img, cx - 3.0, top_y - 6.0, 4.0, 1.8, new Color(1.0, 0.98, 0.9));
    // mango slice on the rim (a wedge of two ellipses)
    DishArt._ellipse(img, cx + 13.0, top_y - 2.0, 6.5, 4.0, new Color(0.85, 0.45, 0.08));
    DishArt._ellipse(img, cx + 13.0, top_y - 2.5, 5.0, 2.8, new Color(1.0, 0.6, 0.1));
  }

  /** Patiala lassi: a bigger glass, a huge cream dome and a saffron dot. */
  static _draw_patiala(img, dx) {
    const steel = new Color(0.74, 0.77, 0.8);
    const cx = 48.0 + dx;
    const top_y = 22.0;
    const bot_y = 72.0;
    DishArt._tumbler(img, cx, top_y, bot_y, 17.0, 13.0, steel, steel.darkened(0.18), 0.4, true);
    for (let y = int(top_y) + 6; y < int(bot_y) - 4; y += 11) {
      const u = (y - top_y) / (bot_y - top_y);
      const hw = lerpf(17.0, 13.0, u);
      img.fill_rect(new Rect2i(int(cx - hw), y, int(2.0 * hw), 1), steel.darkened(0.28));
    }
    DishArt._ellipse(img, cx, bot_y, 13.0, 3.4, steel.darkened(0.35));
    DishArt._ellipse(img, cx, top_y, 17.5, 5.0, steel.darkened(0.3));
    DishArt._ellipse(img, cx, top_y, 15.5, 4.0, new Color(0.98, 0.97, 0.93));
    DishArt._ellipse(img, cx, top_y - 4.5, 13.5, 8.0, new Color(1.0, 0.93, 0.74));
    DishArt._ellipse(img, cx - 4.0, top_y - 8.0, 5.0, 2.2, new Color(1.0, 0.98, 0.9));
    DishArt._ellipse(img, cx + 3.0, top_y - 9.0, 2.4, 2.2, new Color(0.95, 0.55, 0.12));
  }

  // ================================================================ kadai
  /** Kadai paneer: the katori shape in dark iron, orange gravy, white paneer
   *  cubes, capsicum bits and a steam wisp. */
  static _draw_paneer(img, dx) {
    const cx = 48.0 + dx;
    const iron = new Color(0.3, 0.3, 0.33);
    DishArt._ellipse(img, cx, 50.0, 24.0, 15.0, iron);
    DishArt._ellipse(img, cx, 42.0, 24.0, 8.0, iron.lightened(0.18));
    // loop handles
    DishArt._ellipse(img, cx - 25.0, 43.0, 4.0, 3.0, iron.lightened(0.1));
    DishArt._ellipse(img, cx + 25.0, 43.0, 4.0, 3.0, iron.lightened(0.1));
    DishArt._ellipse(img, cx, 42.0, 20.0, 6.0, new Color(0.72, 0.3, 0.08));
    DishArt._ellipse(img, cx - 1.0, 41.5, 17.0, 4.6, new Color(0.9, 0.42, 0.12));
    for (const c of [new Vector2(-9.0, 41.0), new Vector2(-1.0, 39.5), new Vector2(7.0, 42.0), new Vector2(2.0, 44.0)]) {
      img.fill_rect(new Rect2i(int(cx + c.x) - 2, int(c.y) - 2, 5, 4), new Color(0.97, 0.96, 0.9));
    }
    for (const g of [new Vector2(-5.0, 43.5), new Vector2(11.0, 40.0), new Vector2(-13.0, 43.0)]) {
      DishArt._ellipse(img, cx + g.x, g.y, 2.4, 1.5, new Color(0.3, 0.62, 0.2));
    }
    DishArt._steam_wisps(img, cx, 33.0, 1, 9, 4.0, 0.0, 1.3);
  }

  /** Pindi chole: the katori with brown chole, lighter chickpea dots, an onion
   *  ring and a lime wedge. */
  static _draw_chole(img, dx) {
    const cx = 48.0 + dx;
    DishArt._ellipse(img, cx, 50.0, 24.0, 15.0, new Color(0.55, 0.57, 0.6));
    DishArt._ellipse(img, cx, 42.0, 24.0, 8.0, new Color(0.75, 0.77, 0.8));
    DishArt._ellipse(img, cx, 42.0, 20.0, 6.0, new Color(0.38, 0.22, 0.1));
    DishArt._ellipse(img, cx - 1.0, 41.5, 17.0, 4.6, new Color(0.5, 0.3, 0.15));
    for (const p of [new Vector2(-12.0, 41.0), new Vector2(-7.0, 43.5), new Vector2(-3.0, 40.0), new Vector2(2.0, 43.0),
      new Vector2(6.0, 40.5), new Vector2(10.0, 43.0), new Vector2(-9.0, 39.0), new Vector2(12.0, 40.5)]) {
      DishArt._ellipse(img, cx + p.x, p.y, 1.9, 1.5, new Color(0.72, 0.5, 0.26));
    }
    DishArt._ellipse(img, cx + 4.0, 41.0, 5.5, 3.2, new Color(0.93, 0.78, 0.84));
    DishArt._ellipse(img, cx + 4.0, 41.0, 3.4, 1.9, new Color(0.5, 0.3, 0.15));
    DishArt._ellipse(img, cx - 14.0, 38.0, 4.0, 2.4, new Color(0.6, 0.8, 0.3));
    DishArt._ellipse(img, cx - 14.0, 37.5, 2.4, 1.3, new Color(0.85, 0.95, 0.6));
  }

  // ================================================================ core-and-feel: shared bits
  /** Round strokes from (x0, y0) to (x1, y1): beans, chillies, a bone. */
  static _stroke(img, x0, y0, x1, y1, r, col) {
    const n = maxi(2, int(new Vector2(x1 - x0, y1 - y0).length() / maxf(0.8, r * 0.7)));  // lint-ok: str-length
    for (let i = 0; i < n + 1; i++) {
      const t = i / n;
      DishArt._ellipse(img, lerpf(x0, x1, t), lerpf(y0, y1, t), r, r, col);
    }
  }

  /** The steel katori of the kadai dishes (same shape as dal / chole): the
   *  bowl, its rim, and the food surface in `edge` / `food`. */
  static _katori_with(img, cx, edge, food) {
    DishArt._ellipse(img, cx, 50.0, 24.0, 15.0, new Color(0.55, 0.57, 0.6));
    DishArt._ellipse(img, cx, 42.0, 24.0, 8.0, new Color(0.75, 0.77, 0.8));
    DishArt._ellipse(img, cx, 42.0, 20.0, 6.0, edge);
    DishArt._ellipse(img, cx - 1.0, 41.5, 17.0, 4.6, food);
  }

  /** A baked baati (a round wheat ball) at (x, y), radius r, cracked open in a
   *  cross with ghee in the crack. */
  static _baati_ball(img, x, y, r) {
    DishArt._ellipse(img, x, y, r, r * 0.88, new Color(0.5, 0.29, 0.12));
    DishArt._ellipse(img, x - 0.6, y - 0.8, r - 1.3, r * 0.88 - 1.5, new Color(0.8, 0.53, 0.26));
    DishArt._ellipse(img, x - r * 0.35, y - r * 0.42, r * 0.32, r * 0.2, new Color(0.93, 0.72, 0.44));
    const ghee = new Color(1.0, 0.86, 0.38);
    img.fill_rect(new Rect2i(int(x - r * 0.55), int(y - r * 0.3), int(r * 1.1), 2), ghee);
    img.fill_rect(new Rect2i(int(x) - 1, int(y - r * 0.78), 2, int(r * 0.95)), ghee);
  }

  // ================================================================ chai: glass, gur chai, shikanji
  /** Cutting chai (NH 44's chai, C8.1): a small ribbed glass, wider at the
   *  top, milky brown chai to just under the clear rim, a foam ring, a thick
   *  glass foot, on a steel saucer, two steam wisps. `gur` (NH 48 gur ki chai):
   *  darker chai and a jaggery lump on the saucer. */
  static _draw_chai_glass(img, dx, gur) {
    const cx = 48.0 + dx;
    const chai = gur ? new Color(0.46, 0.25, 0.11) : new Color(0.68, 0.42, 0.21);
    const glass = new Color(0.86, 0.93, 0.97);
    const top_y = 31.0;
    const bot_y = 63.0;
    // saucer
    DishArt._ellipse(img, cx, 66.0, 21.5, 6.2, STEEL.darkened(0.35));
    DishArt._ellipse(img, cx, 64.8, 20.0, 5.0, STEEL);
    DishArt._ellipse(img, cx, 64.6, 12.5, 2.8, STEEL.darkened(0.12));
    // the chai seen through the glass, ribbed
    DishArt._tumbler(img, cx, top_y + 4.0, bot_y - 3.0, 16.0, 11.5, chai, chai.darkened(0.18), 0.4, false);
    for (let k = 0; k < 5; k++) {
      const f = -0.72 + 0.36 * k;
      for (let y = int(top_y) + 5; y < int(bot_y) - 3; y++) {
        const u = (y - top_y - 4.0) / (bot_y - top_y - 7.0);
        const hw = lerpf(16.0, 11.5, u);
        img.fill_rect(new Rect2i(int(cx + hw * f), y, 1, 1), chai.darkened(0.32));
      }
    }
    // thick glass foot
    DishArt._tumbler(img, cx, bot_y - 3.0, bot_y, 11.5, 11.0, glass, glass.darkened(0.15), 0.4, false);
    DishArt._ellipse(img, cx, bot_y, 11.0, 2.8, glass.darkened(0.3));
    // clear band above the chai, the rim, the chai top with a foam ring
    DishArt._tumbler(img, cx, top_y, top_y + 4.0, 16.8, 16.0, glass, glass.darkened(0.12), 0.45, false);
    DishArt._ellipse(img, cx, top_y, 17.2, 4.6, glass.darkened(0.3));
    DishArt._ellipse(img, cx, top_y + 1.2, 15.0, 3.4, chai.lightened(0.18));
    DishArt._ellipse(img, cx - 2.0, top_y + 0.8, 8.0, 1.6, new Color(0.95, 0.86, 0.72));
    // highlight down the left of the glass
    for (let y = int(top_y) + 2; y < int(bot_y) - 1; y++) {
      const u = (y - top_y) / (bot_y - top_y);
      const hw = lerpf(16.6, 11.2, u);
      img.fill_rect(new Rect2i(int(cx - hw * 0.62), y, 2, 1), new Color(0.97, 0.98, 1.0));
    }
    if (gur) {
      DishArt._ellipse(img, cx + 16.0, 63.0, 5.0, 3.4, new Color(0.42, 0.24, 0.08));
      DishArt._ellipse(img, cx + 15.5, 62.0, 4.2, 2.6, new Color(0.7, 0.44, 0.14));
      DishArt._ellipse(img, cx + 14.5, 61.2, 1.8, 1.0, new Color(0.9, 0.66, 0.3));
    }
    DishArt._steam_wisps(img, cx, 23.0, 2, 10, -5.0, 10.0, 1.3);
  }

  /** Shikanji: a tall clear glass of pale yellow-green lemon drink with ice,
   *  a lemon slice on the rim and mint leaves, on a steel coaster. */
  static _draw_shikanji(img, dx) {
    const cx = 48.0 + dx;
    const glass = new Color(0.86, 0.93, 0.97);
    const drink = new Color(0.84, 0.92, 0.48);
    const top_y = 24.0;
    const bot_y = 69.0;
    DishArt._ellipse(img, cx, 71.5, 19.0, 5.0, STEEL.darkened(0.35));
    DishArt._ellipse(img, cx, 70.5, 17.5, 4.0, STEEL);
    DishArt._tumbler(img, cx, top_y + 1.0, bot_y - 5.0, 14.0, 11.5, drink, drink.darkened(0.16), 0.4, true, new Color(1.0, 1.0, 0.88));
    DishArt._tumbler(img, cx, bot_y - 5.0, bot_y, 11.5, 11.0, glass, glass.darkened(0.15), 0.4, false);
    DishArt._ellipse(img, cx, bot_y, 11.0, 2.8, glass.darkened(0.3));
    DishArt._ellipse(img, cx, top_y, 14.6, 4.2, glass.darkened(0.3));
    DishArt._ellipse(img, cx, top_y + 0.6, 12.8, 3.2, new Color(0.97, 0.97, 0.7));
    img.fill_rect(new Rect2i(int(cx - 9.0), int(top_y) - 2, 5, 4), new Color(0.97, 0.99, 1.0));
    img.fill_rect(new Rect2i(int(cx - 1.0), int(top_y) - 1, 5, 3), new Color(0.9, 0.96, 1.0));
    DishArt._ellipse(img, cx + 12.0, top_y - 2.5, 6.6, 6.6, new Color(0.93, 0.76, 0.12));
    DishArt._ellipse(img, cx + 12.0, top_y - 2.5, 4.8, 4.8, new Color(1.0, 0.95, 0.58));
    DishArt._ellipse(img, cx + 12.0, top_y - 2.5, 1.2, 1.2, new Color(0.95, 0.85, 0.4));
    DishArt._ellipse(img, cx - 6.0, top_y - 5.0, 4.6, 2.0, new Color(0.24, 0.58, 0.2));
    DishArt._ellipse(img, cx - 1.5, top_y - 6.5, 3.6, 1.8, new Color(0.33, 0.7, 0.28));
  }

  // ================================================================ tandoor: missi roti, tandoori roti, baati
  /** Missi roti: a yellow-orange besan roti with spice spots and green methi
   *  flecks, a lump of white butter. */
  static _draw_missi_roti(img, dx) {
    const cx = 48.0 + dx;
    DishArt._ellipse(img, cx, 46.0, 25.0, 23.0, new Color(0.64, 0.38, 0.1));
    DishArt._ellipse(img, cx, 45.0, 23.0, 21.0, new Color(0.97, 0.7, 0.26));
    for (const sp of ROTI_SPOTS) {
      DishArt._ellipse(img, sp.x + dx, sp.y, 2.6, 2.1, new Color(0.62, 0.32, 0.1));
    }
    for (const g of [new Vector2(-12.0, 42.0), new Vector2(4.0, 36.0), new Vector2(13.0, 47.0), new Vector2(-5.0, 56.0),
      new Vector2(8.0, 58.0), new Vector2(-15.0, 52.0)]) {
      DishArt._ellipse(img, cx + g.x, g.y, 1.8, 1.2, new Color(0.28, 0.56, 0.18));
    }
    DishArt._ellipse(img, cx + 1.0, 45.5, 7.5, 5.8, new Color(0.8, 0.8, 0.78));
    DishArt._ellipse(img, cx + 0.5, 44.5, 6.6, 4.8, new Color(0.99, 0.99, 0.97));
    DishArt._ellipse(img, cx - 1.5, 43.0, 2.6, 1.4, new Color(1.0, 1.0, 1.0));
  }

  /** Tandoori roti with lahsun chutney: a charred roti (dark blisters, a
   *  scorched edge) and a small katori of red garlic chutney (the red dot). */
  static _draw_lahsun_roti(img, dx) {
    const cx = 48.0 + dx;
    DishArt._ellipse(img, cx - 3.0, 44.0, 24.0, 22.0, new Color(0.42, 0.24, 0.1));
    DishArt._ellipse(img, cx - 3.0, 43.0, 22.0, 20.0, new Color(0.9, 0.7, 0.4));
    for (const sp of [new Vector2(-14.0, 36.0), new Vector2(6.0, 33.0), new Vector2(-4.0, 44.0), new Vector2(9.0, 46.0),
      new Vector2(-16.0, 50.0), new Vector2(-6.0, 56.0), new Vector2(12.0, 37.0), new Vector2(-10.0, 28.0)]) {
      DishArt._ellipse(img, cx + sp.x, sp.y, 2.8, 2.2, new Color(0.36, 0.2, 0.08));
    }
    DishArt._ellipse(img, cx + 15.0, 61.0, 11.0, 7.0, new Color(0.55, 0.57, 0.6));
    DishArt._ellipse(img, cx + 15.0, 58.5, 10.5, 4.6, new Color(0.75, 0.77, 0.8));
    DishArt._ellipse(img, cx + 15.0, 58.5, 8.5, 3.4, new Color(0.82, 0.14, 0.08));
    DishArt._ellipse(img, cx + 12.5, 57.8, 2.6, 1.0, new Color(1.0, 0.48, 0.32));
    DishArt._ellipse(img, cx + 18.0, 58.8, 1.4, 1.0, new Color(0.98, 0.95, 0.88));
    DishArt._ellipse(img, cx + 15.0, 59.6, 1.2, 0.9, new Color(0.98, 0.95, 0.88));
  }

  /** Baati: three cracked baatis with ghee on a steel plate. */
  static _draw_baati(img, dx) {
    const cx = 48.0 + dx;
    DishArt._ellipse(img, cx, 55.0, 28.0, 13.0, new Color(0.55, 0.57, 0.6));
    DishArt._ellipse(img, cx, 53.5, 26.0, 11.0, new Color(0.8, 0.82, 0.85));
    DishArt._baati_ball(img, cx - 11.0, 44.0, 11.0);
    DishArt._baati_ball(img, cx + 11.0, 44.0, 11.0);
    DishArt._baati_ball(img, cx, 54.0, 11.5);
  }

  // ================================================================ lassi: rabri
  /** Rabri: a clay bowl of thick cream rabri in folds, pista and saffron. */
  static _draw_rabri(img, dx) {
    const cx = 48.0 + dx;
    const clay = new Color(0.74, 0.38, 0.2);
    DishArt._ellipse(img, cx, 51.0, 23.0, 15.0, clay.darkened(0.15));
    DishArt._ellipse(img, cx - 7.0, 54.0, 5.0, 8.0, clay.lightened(0.12));
    DishArt._ellipse(img, cx, 42.0, 24.0, 8.5, clay.darkened(0.35));
    DishArt._ellipse(img, cx, 42.0, 21.5, 6.6, new Color(0.97, 0.9, 0.74));
    DishArt._ellipse(img, cx, 40.5, 16.0, 5.0, new Color(1.0, 0.96, 0.86));
    for (const f of [new Vector3(-9.0, 41.0, 5.0), new Vector3(5.0, 43.0, 6.0), new Vector3(-2.0, 38.5, 4.0), new Vector3(10.0, 39.5, 4.0)]) {
      DishArt._ellipse(img, cx + f.x, f.y, f.z, 1.1, new Color(0.9, 0.78, 0.56));
    }
    for (const p of [new Vector2(-4.0, 40.0), new Vector2(7.0, 41.0), new Vector2(-11.0, 43.0)]) {
      DishArt._ellipse(img, cx + p.x, p.y, 1.7, 1.1, new Color(0.35, 0.62, 0.22));
    }
    for (const t of [new Vector2(-1.0, 42.0), new Vector2(3.0, 38.0)]) {
      img.fill_rect(new Rect2i(int(cx + t.x), int(t.y), 4, 1), new Color(0.95, 0.45, 0.1));
    }
  }

  // ================================================================ kadai: dal baati, gatte, ker sangri, laal maas
  /** Dal baati churma: a steel thali with a katori of yellow dal (red tadka,
   *  coriander), two cracked baatis and a heap of golden churma. */
  static _draw_dal_baati(img, dx) {
    const cx = 48.0 + dx;
    DishArt._ellipse(img, cx, 53.0, 30.0, 16.0, new Color(0.55, 0.57, 0.6));
    DishArt._ellipse(img, cx, 51.5, 28.0, 14.0, new Color(0.8, 0.82, 0.85));
    DishArt._ellipse(img, cx - 10.0, 44.0, 12.5, 7.5, new Color(0.55, 0.57, 0.6));
    DishArt._ellipse(img, cx - 10.0, 41.5, 12.0, 5.5, new Color(0.75, 0.77, 0.8));
    DishArt._ellipse(img, cx - 10.0, 41.5, 10.0, 4.2, new Color(0.96, 0.74, 0.2));
    for (const t of [new Vector3(-14.0, 41.0, 0.0), new Vector3(-8.0, 42.5, 0.0), new Vector3(-6.0, 40.0, 1.0), new Vector3(-12.0, 43.0, 1.0)]) {
      DishArt._ellipse(img, cx + t.x, t.y, 1.5, 1.1, t.z < 0.5 ? new Color(0.85, 0.2, 0.1) : new Color(0.3, 0.6, 0.2));
    }
    DishArt._ellipse(img, cx - 6.0, 58.0, 11.0, 6.0, new Color(0.72, 0.48, 0.12));
    DishArt._ellipse(img, cx - 6.5, 57.0, 9.5, 4.8, new Color(0.9, 0.66, 0.2));
    for (const g of [new Vector2(-10.0, 56.0), new Vector2(-4.0, 55.0), new Vector2(-7.0, 58.5), new Vector2(-1.0, 57.5)]) {
      DishArt._ellipse(img, cx + g.x, g.y, 1.2, 1.0, new Color(1.0, 0.84, 0.42));
    }
    DishArt._baati_ball(img, cx + 12.0, 43.0, 8.5);
    DishArt._baati_ball(img, cx + 13.0, 55.0, 9.0);
  }

  /** Gatte ki sabzi: the katori of orange curd gravy with yellow gram-flour
   *  gatte rounds and coriander, one steam wisp. */
  static _draw_gatte(img, dx) {
    const cx = 48.0 + dx;
    DishArt._katori_with(img, cx, new Color(0.82, 0.38, 0.08), new Color(0.98, 0.56, 0.16));
    for (const p of [new Vector2(-11.0, 41.5), new Vector2(-3.0, 43.5), new Vector2(6.0, 40.5), new Vector2(12.0, 42.5), new Vector2(-6.0, 39.0)]) {
      DishArt._ellipse(img, cx + p.x, p.y, 3.8, 2.7, new Color(0.8, 0.56, 0.12));
      DishArt._ellipse(img, cx + p.x - 0.3, p.y - 0.4, 2.7, 1.8, new Color(1.0, 0.86, 0.36));
    }
    for (const g of [new Vector2(1.0, 41.0), new Vector2(9.0, 44.0), new Vector2(-14.0, 43.5)]) {
      DishArt._ellipse(img, cx + g.x, g.y, 2.2, 1.3, new Color(0.3, 0.6, 0.2));
    }
    DishArt._steam_wisps(img, cx, 33.0, 1, 9, -4.0, 0.0, 1.3);
  }

  /** Ker sangri: the katori heaped with the dry sabzi: brown-green sangri
   *  beans, dark round ker berries and a dry red chilli. */
  static _draw_ker_sangri(img, dx) {
    const cx = 48.0 + dx;
    DishArt._katori_with(img, cx, new Color(0.4, 0.26, 0.1), new Color(0.55, 0.38, 0.16));
    DishArt._ellipse(img, cx, 39.5, 15.0, 5.5, new Color(0.5, 0.35, 0.14));
    const olive = new Color(0.45, 0.5, 0.18);
    const brown = new Color(0.36, 0.26, 0.1);
    DishArt._stroke(img, cx - 14.0, 42.0, cx - 2.0, 37.0, 1.1, olive);
    DishArt._stroke(img, cx - 6.0, 44.0, cx + 9.0, 39.0, 1.1, brown);
    DishArt._stroke(img, cx + 2.0, 36.5, cx + 14.0, 41.5, 1.1, olive);
    DishArt._stroke(img, cx - 11.0, 38.0, cx + 1.0, 43.5, 1.1, brown);
    DishArt._stroke(img, cx + 6.0, 44.0, cx + 15.0, 43.0, 1.1, olive);
    for (const k of [new Vector2(-8.0, 40.0), new Vector2(4.0, 41.5), new Vector2(10.0, 38.5), new Vector2(-2.0, 39.0), new Vector2(-13.0, 44.0)]) {
      DishArt._ellipse(img, cx + k.x, k.y, 1.9, 1.7, new Color(0.26, 0.16, 0.07));
    }
    DishArt._stroke(img, cx - 3.0, 35.5, cx + 6.0, 34.0, 1.4, new Color(0.8, 0.12, 0.08));
  }

  /** Laal maas: the katori of deep red mutton curry, brown meat pieces, a bone
   *  end, a red oil sheen, coriander and a steam wisp. */
  static _draw_laal_maas(img, dx) {
    const cx = 48.0 + dx;
    DishArt._katori_with(img, cx, new Color(0.45, 0.05, 0.04), new Color(0.76, 0.1, 0.07));
    DishArt._ellipse(img, cx - 7.0, 40.0, 6.0, 1.3, new Color(0.95, 0.36, 0.16));
    for (const m of [new Vector2(-10.0, 42.0), new Vector2(-1.0, 43.5), new Vector2(8.0, 41.0), new Vector2(-4.0, 39.0)]) {
      DishArt._ellipse(img, cx + m.x, m.y, 3.8, 2.6, new Color(0.4, 0.2, 0.09));
      DishArt._ellipse(img, cx + m.x - 0.6, m.y - 0.6, 2.4, 1.5, new Color(0.58, 0.3, 0.14));
    }
    DishArt._stroke(img, cx + 9.0, 40.5, cx + 15.0, 37.5, 1.2, new Color(0.95, 0.92, 0.84));
    DishArt._ellipse(img, cx + 15.5, 37.2, 2.2, 1.8, new Color(0.98, 0.96, 0.9));
    DishArt._ellipse(img, cx + 3.0, 40.5, 2.2, 1.3, new Color(0.3, 0.6, 0.2));
    DishArt._ellipse(img, cx - 13.0, 43.5, 2.0, 1.2, new Color(0.3, 0.6, 0.2));
    DishArt._steam_wisps(img, cx, 33.0, 1, 9, 3.0, 0.0, 1.3);
  }
}
