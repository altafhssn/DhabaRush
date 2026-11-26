// Godot Color: floats 0..1 (may exceed 1 for HDR), value semantics via copy().
import { ffloat } from './math.js';

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

export class Color {
  // Color() | Color(r,g,b,a=1) | Color("hex" or "name", alpha?) | Color(color, alpha)
  constructor(r = 0, g = 0, b = 0, a = 1) {
    if (typeof r === 'string') {
      const c = Color.from_string(r, null);
      if (!c) { console.error(`Color: invalid "${r}"`); this.r = 0; this.g = 0; this.b = 0; this.a = 1; return; }
      this.r = c.r; this.g = c.g; this.b = c.b; this.a = c.a;
      if (typeof g === 'number' && arguments.length === 2) this.a = g;
      return;
    }
    if (r instanceof Color) {
      this.r = r.r; this.g = r.g; this.b = r.b; this.a = arguments.length >= 2 ? g : r.a;
      return;
    }
    if (arguments.length === 0) { this.r = 0; this.g = 0; this.b = 0; this.a = 1; return; }
    this.r = +r; this.g = +g; this.b = +b; this.a = +a;
  }
  static html(s) { return new Color(s); }
  static html_is_valid(s) { return Color.from_string(s, null) !== null; }
  static from_string(s, def) {
    s = String(s).trim();
    const named = NAMED[s.toUpperCase().replace(/[\s_-]/g, '')];
    if (named) return named.copy();
    let h = s.startsWith('#') ? s.slice(1) : s;
    if (!/^[0-9a-fA-F]+$/.test(h)) return def;
    if (h.length === 3 || h.length === 4) h = [...h].map(ch => ch + ch).join('');
    if (h.length !== 6 && h.length !== 8) return def;
    const n = (i) => parseInt(h.substr(i, 2), 16) / 255;
    return new Color(n(0), n(2), n(4), h.length === 8 ? n(6) : 1);
  }
  static from_hsv(h, s, v, a = 1) {
    const c = new Color(0, 0, 0, a);
    c.set_hsv(h, s, v);
    return c;
  }
  static from_rgba8(r8, g8, b8, a8 = 255) { return new Color(r8 / 255, g8 / 255, b8 / 255, a8 / 255); }
  static hex(v) {
    return new Color(((v >>> 24) & 255) / 255, ((v >>> 16) & 255) / 255, ((v >>> 8) & 255) / 255, (v & 255) / 255);
  }

  copy() { return new Color(this.r, this.g, this.b, this.a); }
  with_a(a) { return new Color(this.r, this.g, this.b, a); }
  with_r(r) { return new Color(r, this.g, this.b, this.a); }
  with_g(g) { return new Color(this.r, g, this.b, this.a); }
  with_b(b) { return new Color(this.r, this.g, b, this.a); }
  get r8() { return Math.round(this.r * 255); }
  get g8() { return Math.round(this.g * 255); }
  get b8() { return Math.round(this.b * 255); }
  get a8() { return Math.round(this.a * 255); }
  set r8(v) { this.r = v / 255; }
  set g8(v) { this.g = v / 255; }
  set b8(v) { this.b = v / 255; }
  set a8(v) { this.a = v / 255; }

  get h() {
    const mn = Math.min(this.r, this.g, this.b), mx = Math.max(this.r, this.g, this.b);
    const d = mx - mn;
    if (d === 0) return 0;
    let h;
    if (this.r === mx) h = (this.g - this.b) / d;
    else if (this.g === mx) h = 2 + (this.b - this.r) / d;
    else h = 4 + (this.r - this.g) / d;
    h /= 6;
    if (h < 0) h += 1;
    return h;
  }
  get s() {
    const mn = Math.min(this.r, this.g, this.b), mx = Math.max(this.r, this.g, this.b);
    return mx !== 0 ? (mx - mn) / mx : 0;
  }
  get v() { return Math.max(this.r, this.g, this.b); }
  set h(x) { this.set_hsv(x, this.s, this.v); }
  set s(x) { this.set_hsv(this.h, x, this.v); }
  set v(x) { this.set_hsv(this.h, this.s, x); }
  set_hsv(h, s, v) {
    if (s === 0) { this.r = this.g = this.b = v; return; }
    h = (h * 6) % 6;
    if (h < 0) h += 6;
    const i = Math.floor(h);
    const f = h - i;
    const p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
    switch (i) {
      case 0: this.r = v; this.g = t; this.b = p; break;
      case 1: this.r = q; this.g = v; this.b = p; break;
      case 2: this.r = p; this.g = v; this.b = t; break;
      case 3: this.r = p; this.g = q; this.b = v; break;
      case 4: this.r = t; this.g = p; this.b = v; break;
      default: this.r = v; this.g = p; this.b = q; break;
    }
  }

  add(o) { return new Color(this.r + o.r, this.g + o.g, this.b + o.b, this.a + o.a); }
  sub(o) { return new Color(this.r - o.r, this.g - o.g, this.b - o.b, this.a - o.a); }
  mul(o) {
    if (typeof o === 'number') return new Color(this.r * o, this.g * o, this.b * o, this.a * o);
    return new Color(this.r * o.r, this.g * o.g, this.b * o.b, this.a * o.a);
  }
  div(o) {
    if (typeof o === 'number') return new Color(this.r / o, this.g / o, this.b / o, this.a / o);
    return new Color(this.r / o.r, this.g / o.g, this.b / o.b, this.a / o.a);
  }
  neg() { return new Color(1 - this.r, 1 - this.g, 1 - this.b, 1 - this.a); }
  eq(o) { return o != null && this.r === o.r && this.g === o.g && this.b === o.b && this.a === o.a; }
  ne(o) { return !this.eq(o); }
  is_equal_approx(o) {
    const e = 0.00001;
    return Math.abs(this.r - o.r) < e && Math.abs(this.g - o.g) < e && Math.abs(this.b - o.b) < e && Math.abs(this.a - o.a) < e;
  }
  lerp(o, w) {
    return new Color(this.r + (o.r - this.r) * w, this.g + (o.g - this.g) * w, this.b + (o.b - this.b) * w, this.a + (o.a - this.a) * w);
  }
  lightened(amt) {
    return new Color(this.r + (1 - this.r) * amt, this.g + (1 - this.g) * amt, this.b + (1 - this.b) * amt, this.a);
  }
  darkened(amt) { return new Color(this.r * (1 - amt), this.g * (1 - amt), this.b * (1 - amt), this.a); }
  inverted() { return new Color(1 - this.r, 1 - this.g, 1 - this.b, this.a); }
  clamp(mn = new Color(0, 0, 0, 0), mx = new Color(1, 1, 1, 1)) {
    const c = (x, a, b) => (x < a ? a : x > b ? b : x);
    return new Color(c(this.r, mn.r, mx.r), c(this.g, mn.g, mx.g), c(this.b, mn.b, mx.b), c(this.a, mn.a, mx.a));
  }
  blend(over) {
    const sa = 1 - over.a;
    const a = this.a * sa + over.a;
    if (a === 0) return new Color(0, 0, 0, 0);
    return new Color((this.r * this.a * sa + over.r * over.a) / a, (this.g * this.a * sa + over.g * over.a) / a,
      (this.b * this.a * sa + over.b * over.a) / a, a);
  }
  get_luminance() { return 0.2126 * this.r + 0.7152 * this.g + 0.0722 * this.b; }
  srgb_to_linear() {
    const f = (x) => (x < 0.04045 ? x * (1 / 12.92) : Math.pow((x + 0.055) * (1 / 1.055), 2.4));
    return new Color(f(this.r), f(this.g), f(this.b), this.a);
  }
  linear_to_srgb() {
    const f = (x) => (x < 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
    return new Color(f(this.r), f(this.g), f(this.b), this.a);
  }
  to_html(with_alpha = true) {
    const h = (x) => Math.round(clamp01(x) * 255).toString(16).padStart(2, '0');
    return h(this.r) + h(this.g) + h(this.b) + (with_alpha ? h(this.a) : '');
  }
  to_rgba32() { return ((this.r8 << 24) | (this.g8 << 16) | (this.b8 << 8) | this.a8) >>> 0; }
  /** CSS colour for Canvas2D (clamped, sRGB, as Godot draws 2D). */
  css(mod_a = 1) {
    return `rgba(${Math.round(clamp01(this.r) * 255)},${Math.round(clamp01(this.g) * 255)},${Math.round(clamp01(this.b) * 255)},${clamp01(this.a * mod_a)})`;
  }
  toString() { return `(${ffloat(this.r)}, ${ffloat(this.g)}, ${ffloat(this.b)}, ${ffloat(this.a)})`; }
}

// Godot's named colours (the X11 set Godot uses; GRAY is X11 gray 190).
const N = {
  ALICEBLUE: 'F0F8FF', ANTIQUEWHITE: 'FAEBD7', AQUA: '00FFFF', AQUAMARINE: '7FFFD4', AZURE: 'F0FFFF',
  BEIGE: 'F5F5DC', BISQUE: 'FFE4C4', BLACK: '000000', BLANCHEDALMOND: 'FFEBCD', BLUE: '0000FF',
  BLUEVIOLET: '8A2BE2', BROWN: 'A52A2A', BURLYWOOD: 'DEB887', CADETBLUE: '5F9EA0', CHARTREUSE: '7FFF00',
  CHOCOLATE: 'D2691E', CORAL: 'FF7F50', CORNFLOWERBLUE: '6495ED', CORNSILK: 'FFF8DC', CRIMSON: 'DC143C',
  CYAN: '00FFFF', DARKBLUE: '00008B', DARKCYAN: '008B8B', DARKGOLDENROD: 'B8860B', DARKGRAY: 'A9A9A9',
  DARKGREEN: '006400', DARKKHAKI: 'BDB76B', DARKMAGENTA: '8B008B', DARKOLIVEGREEN: '556B2F',
  DARKORANGE: 'FF8C00', DARKORCHID: '9932CC', DARKRED: '8B0000', DARKSALMON: 'E9967A',
  DARKSEAGREEN: '8FBC8F', DARKSLATEBLUE: '483D8B', DARKSLATEGRAY: '2F4F4F', DARKTURQUOISE: '00CED1',
  DARKVIOLET: '9400D3', DEEPPINK: 'FF1493', DEEPSKYBLUE: '00BFFF', DIMGRAY: '696969', DODGERBLUE: '1E90FF',
  FIREBRICK: 'B22222', FLORALWHITE: 'FFFAF0', FORESTGREEN: '228B22', FUCHSIA: 'FF00FF', GAINSBORO: 'DCDCDC',
  GHOSTWHITE: 'F8F8FF', GOLD: 'FFD700', GOLDENROD: 'DAA520', GRAY: 'BEBEBE', GREEN: '00FF00',
  GREENYELLOW: 'ADFF2F', HONEYDEW: 'F0FFF0', HOTPINK: 'FF69B4', INDIANRED: 'CD5C5C', INDIGO: '4B0082',
  IVORY: 'FFFFF0', KHAKI: 'F0E68C', LAVENDER: 'E6E6FA', LAVENDERBLUSH: 'FFF0F5', LAWNGREEN: '7CFC00',
  LEMONCHIFFON: 'FFFACD', LIGHTBLUE: 'ADD8E6', LIGHTCORAL: 'F08080', LIGHTCYAN: 'E0FFFF',
  LIGHTGOLDENROD: 'FAFAD2', LIGHTGRAY: 'D3D3D3', LIGHTGREEN: '90EE90', LIGHTPINK: 'FFB6C1',
  LIGHTSALMON: 'FFA07A', LIGHTSEAGREEN: '20B2AA', LIGHTSKYBLUE: '87CEFA', LIGHTSLATEGRAY: '778899',
  LIGHTSTEELBLUE: 'B0C4DE', LIGHTYELLOW: 'FFFFE0', LIME: '00FF00', LIMEGREEN: '32CD32', LINEN: 'FAF0E6',
  MAGENTA: 'FF00FF', MAROON: 'B03060', MEDIUMAQUAMARINE: '66CDAA', MEDIUMBLUE: '0000CD',
  MEDIUMORCHID: 'BA55D3', MEDIUMPURPLE: '9370DB', MEDIUMSEAGREEN: '3CB371', MEDIUMSLATEBLUE: '7B68EE',
  MEDIUMSPRINGGREEN: '00FA9A', MEDIUMTURQUOISE: '48D1CC', MEDIUMVIOLETRED: 'C71585', MIDNIGHTBLUE: '191970',
  MINTCREAM: 'F5FFFA', MISTYROSE: 'FFE4E1', MOCCASIN: 'FFE4B5', NAVAJOWHITE: 'FFDEAD', NAVYBLUE: '000080',
  OLDLACE: 'FDF5E6', OLIVE: '808000', OLIVEDRAB: '6B8E23', ORANGE: 'FFA500', ORANGERED: 'FF4500',
  ORCHID: 'DA70D6', PALEGOLDENROD: 'EEE8AA', PALEGREEN: '98FB98', PALETURQUOISE: 'AFEEEE',
  PALEVIOLETRED: 'DB7093', PAPAYAWHIP: 'FFEFD5', PEACHPUFF: 'FFDAB9', PERU: 'CD853F', PINK: 'FFC0CB',
  PLUM: 'DDA0DD', POWDERBLUE: 'B0E0E6', PURPLE: 'A020F0', REBECCAPURPLE: '663399', RED: 'FF0000',
  ROSYBROWN: 'BC8F8F', ROYALBLUE: '4169E1', SADDLEBROWN: '8B4513', SALMON: 'FA8072', SANDYBROWN: 'F4A460',
  SEAGREEN: '2E8B57', SEASHELL: 'FFF5EE', SIENNA: 'A0522D', SILVER: 'C0C0C0', SKYBLUE: '87CEEB',
  SLATEBLUE: '6A5ACD', SLATEGRAY: '708090', SNOW: 'FFFAFA', SPRINGGREEN: '00FF7F', STEELBLUE: '4682B4',
  TAN: 'D2B48C', TEAL: '008080', THISTLE: 'D8BFD8', TOMATO: 'FF6347', TURQUOISE: '40E0D0', VIOLET: 'EE82EE',
  WEBGRAY: '808080', WEBGREEN: '008000', WEBMAROON: '800000', WEBPURPLE: '800080', WHEAT: 'F5DEB3',
  WHITE: 'FFFFFF', WHITESMOKE: 'F5F5F5', YELLOW: 'FFFF00', YELLOWGREEN: '9ACD32',
};
const NAMED = {};
for (const [k, hex] of Object.entries(N)) {
  const n = (i) => parseInt(hex.substr(i, 2), 16) / 255;
  NAMED[k] = new Color(n(0), n(2), n(4), 1);
}
NAMED.TRANSPARENT = new Color(1, 1, 1, 0);
// Godot's underscore names (Color.HOT_PINK, Color.DARK_GRAY ...) map to the same entries.
const ALIASES = {
  HOT_PINK: 'HOTPINK', DARK_GRAY: 'DARKGRAY', LIGHT_GRAY: 'LIGHTGRAY', DIM_GRAY: 'DIMGRAY',
  DARK_GREEN: 'DARKGREEN', DARK_RED: 'DARKRED', DARK_BLUE: 'DARKBLUE', SKY_BLUE: 'SKYBLUE',
  LIGHT_BLUE: 'LIGHTBLUE', LIGHT_GREEN: 'LIGHTGREEN', DARK_ORANGE: 'DARKORANGE', ORANGE_RED: 'ORANGERED',
  LIME_GREEN: 'LIMEGREEN', FOREST_GREEN: 'FORESTGREEN', GOLDENROD: 'GOLDENROD', SADDLE_BROWN: 'SADDLEBROWN',
  WEB_GRAY: 'WEBGRAY', DEEP_SKY_BLUE: 'DEEPSKYBLUE', DODGER_BLUE: 'DODGERBLUE', NAVY_BLUE: 'NAVYBLUE',
  ROYAL_BLUE: 'ROYALBLUE', STEEL_BLUE: 'STEELBLUE', DARK_SLATE_GRAY: 'DARKSLATEGRAY', SLATE_GRAY: 'SLATEGRAY',
  INDIAN_RED: 'INDIANRED', FIREBRICK: 'FIREBRICK', SANDY_BROWN: 'SANDYBROWN', DEEP_PINK: 'DEEPPINK',
  YELLOW_GREEN: 'YELLOWGREEN', LAWN_GREEN: 'LAWNGREEN', SEA_GREEN: 'SEAGREEN', SPRING_GREEN: 'SPRINGGREEN',
  LIGHT_YELLOW: 'LIGHTYELLOW', LIGHT_CORAL: 'LIGHTCORAL', DARK_KHAKI: 'DARKKHAKI', WHITE_SMOKE: 'WHITESMOKE',
};
// Static getters return fresh copies: Color.WHITE, Color.HOT_PINK, Color.TRANSPARENT ...
for (const k of Object.keys(NAMED)) {
  Object.defineProperty(Color, k, { get: () => NAMED[k].copy(), configurable: true });
}
for (const [alias, k] of Object.entries(ALIASES)) {
  if (Object.prototype.hasOwnProperty.call(Color, alias)) continue;
  Object.defineProperty(Color, alias, { get: () => NAMED[k].copy(), configurable: true });
}
