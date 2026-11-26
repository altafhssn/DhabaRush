// Port of scripts/v3/ui/ui_kit.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  RefCounted, Control, Label, Panel, StyleBoxFlat, VBoxContainer, BoxContainer, CanvasItem, Font, FontVariation,
  ThemeDB, TranslationServer, TextServer, Transform2D, Vector2, Color, Tween, Engine, DisplayServer, OS, SceneTree,
  load, str, int, float, maxf, minf, maxi, randi_range, posmod, fmt, dget, dhas, is_num, is_str, is_bool,
  NOTIFICATION_TRANSLATION_CHANGED, HORIZONTAL_ALIGNMENT_CENTER, HORIZONTAL_ALIGNMENT_LEFT,
  VERTICAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_TOP,
} from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { UiButton } from './ui_button.js';
import { UiIcon } from './ui_icon.js';
import { UiLevelBar } from './ui_level_bar.js';
import { UiJuice } from './ui_juice.js';
import { Fmt } from '../core/fmt.js';

// Static builders, palette and juice helpers for the v0.3 dhaba UI.
// Spec: docs/reference-match-spec.md section 4 (positions are on the 576-wide
// reference canvas; ours is 720 wide, so x1.25), juice J5-J8 and J14.
// Skin follows the critic: saffron, marigold, peacock teal and maroon,
// painted-tin / truck-art trims, khata paper cards and ORIGINAL procedural
// icons (UiIcon) - nothing is copied from the reference's art.
// UX fix (docs/ux_audit/build-contract.md 4.1, D1): station unit nouns
// (station_unit / station_unit_plural: cup, roti, glass, plate), ordinals
// ("2ND") and TitleGroup, the panel title with its small Hindi subtitle
// ("BUILD  daftar"), centred as one group with the baselines aligned.
// Language (launch blockers track B, scripts/autoload/loc.gd): t() / is_hindi()
// for static code; English literals given to a Label are msgids that Godot
// auto-translates (res://i18n/hi.po); in Hindi the "English + Hindi subtitle"
// pairs show the Hindi alone as the main label.

const REF_SCALE = 1.25;          // 576 -> 720
const DESIGN_W = 720.0;
const MAX_EMPLOYEES_DEFAULT = 3;

// ---------------------------------------------------------------- palette
const INK = new Color(0.23, 0.14, 0.08);            // brown ink (body text)
const INK_SOFT = new Color(0.43, 0.34, 0.28);
const PILL_BG = new Color(0.2, 0.07, 0.1, 0.9);     // kohl-maroon HUD pills
const SAFFRON = new Color(0.95, 0.55, 0.16);        // primary action face
const MARIGOLD = new Color(1.0, 0.71, 0.15);
const MARIGOLD_PALE = new Color(1.0, 0.86, 0.5);
const TEAL = new Color(0.05, 0.49, 0.53);           // peacock teal
const TEAL_DARK = new Color(0.03, 0.33, 0.37);
const TEAL_LIGHT = new Color(0.56, 0.85, 0.86);
const MAROON = new Color(0.56, 0.11, 0.23);
const MAROON_DARK = new Color(0.36, 0.06, 0.14);
const GAIN = new Color(0.24, 0.62, 0.29);           // income / gain text
const GAIN_LIGHT = new Color(0.58, 0.9, 0.5);
const WARN = new Color(0.94, 0.53, 0.12);
const BAD = new Color(0.85, 0.24, 0.18);
const FINE = new Color(0.1, 0.55, 0.62);            // "ok" rows
const PAPER = new Color(1.0, 0.965, 0.89);          // khata paper
const CARD = new Color(1.0, 0.99, 0.97);
const BODY = new Color(0.94, 0.9, 0.83);            // panel body / below the sheet
const GREY_FACE = new Color(0.72, 0.69, 0.64);
const GREY_LIP = new Color(0.55, 0.52, 0.48);
const BADGE_RED = new Color(0.89, 0.23, 0.18);
const NOTE_GREEN = new Color(0.49, 0.78, 0.5);      // matches the ART banknote
const NOTE_DARK = new Color(0.12, 0.37, 0.29);
const CLAIM = new Color(1.0, 0.68, 0.23);           // KAAM claim card
const CLAIM_DARK = new Color(0.9, 0.5, 0.13);
const CLAIM_TEXT = new Color(0.47, 0.19, 0.05);
const CREAM_BTN = new Color(1.0, 0.95, 0.84);       // HUD square buttons
const SETTINGS_BG = new Color(0.17, 0.13, 0.12, 0.88);
const MEHNDI = new Color(0.33, 0.5, 0.17);          // CHARPAI SEATING header
const MEHNDI_DARK = new Color(0.2, 0.33, 0.09);
const MEHNDI_LIGHT = new Color(0.78, 0.89, 0.6);
const GHOST_CYAN = new Color(0.36, 0.93, 1.0);      // ghost table / its price tag
const GHOST_BG = new Color(0.02, 0.18, 0.22, 0.84);
const SEATS_PER_TABLE = 4;                          // one table + two charpais

/** UI-only station extras (names, products, colours come from Game/economy).
 *  Station menus (docs/v3-station-menus.md §8.1): every info ends with the
 *  menu note; the kadai replaces the egg bhurji / dal entries. */
const STATION_UI = {
  // "info" is an English msgid (shown through t()).
  'chai': { 'icon': 'kettle', 'doodles': ['kettle', 'kulhad', 'steam', 'leaf'],
    'info': 'LEVEL UP raises the price of every cup. STAFF and SPEED pour for more travellers. New dishes join the menu at L25, L50 and L100.' },
  'tandoor': { 'icon': 'roti', 'doodles': ['roti', 'tandoor', 'flame'],
    'info': 'LEVEL UP raises the price of every roti. STAFF and SPEED feed more drivers. New dishes join the menu at L25, L50 and L100.' },
  // Menu expansion (docs/v3-menu-expansion.md §8).
  'lassi': { 'icon': 'lassi', 'doodles': ['matka', 'glass', 'churner', 'leaf'],
    'info': 'LEVEL UP raises the price of every glass. STAFF and SPEED churn for more travellers. New dishes join the menu at L25, L50 and L100.' },
  'kadai': { 'icon': 'kadai', 'doodles': ['kadai', 'karchhi', 'flame', 'steam'],
    'info': 'LEVEL UP raises the price of every plate. STAFF and SPEED cook for more drivers. New dishes join the menu at L25, L50 and L100.' },
};

export class UiKit extends RefCounted {
  static REF_SCALE = REF_SCALE;
  static DESIGN_W = DESIGN_W;
  static MAX_EMPLOYEES_DEFAULT = MAX_EMPLOYEES_DEFAULT;

  // ---------------------------------------------------------------- palette
  // (Colour constants hand out copies: Color is a value type in GDScript.)
  static get INK() { return INK.copy(); }
  static get INK_SOFT() { return INK_SOFT.copy(); }
  static get PILL_BG() { return PILL_BG.copy(); }
  static get SAFFRON() { return SAFFRON.copy(); }
  static get MARIGOLD() { return MARIGOLD.copy(); }
  static get MARIGOLD_PALE() { return MARIGOLD_PALE.copy(); }
  static get TEAL() { return TEAL.copy(); }
  static get TEAL_DARK() { return TEAL_DARK.copy(); }
  static get TEAL_LIGHT() { return TEAL_LIGHT.copy(); }
  static get MAROON() { return MAROON.copy(); }
  static get MAROON_DARK() { return MAROON_DARK.copy(); }
  static get GAIN() { return GAIN.copy(); }
  static get GAIN_LIGHT() { return GAIN_LIGHT.copy(); }
  static get WARN() { return WARN.copy(); }
  static get BAD() { return BAD.copy(); }
  static get FINE() { return FINE.copy(); }
  static get PAPER() { return PAPER.copy(); }
  static get CARD() { return CARD.copy(); }
  static get BODY() { return BODY.copy(); }
  static get GREY_FACE() { return GREY_FACE.copy(); }
  static get GREY_LIP() { return GREY_LIP.copy(); }
  static get BADGE_RED() { return BADGE_RED.copy(); }
  static get NOTE_GREEN() { return NOTE_GREEN.copy(); }
  static get NOTE_DARK() { return NOTE_DARK.copy(); }
  static get CLAIM() { return CLAIM.copy(); }
  static get CLAIM_DARK() { return CLAIM_DARK.copy(); }
  static get CLAIM_TEXT() { return CLAIM_TEXT.copy(); }
  static get CREAM_BTN() { return CREAM_BTN.copy(); }
  static get SETTINGS_BG() { return SETTINGS_BG.copy(); }
  static get MEHNDI() { return MEHNDI.copy(); }
  static get MEHNDI_DARK() { return MEHNDI_DARK.copy(); }
  static get MEHNDI_LIGHT() { return MEHNDI_LIGHT.copy(); }
  static get GHOST_CYAN() { return GHOST_CYAN.copy(); }
  static get GHOST_BG() { return GHOST_BG.copy(); }
  static SEATS_PER_TABLE = SEATS_PER_TABLE;

  static STATION_UI = STATION_UI;

  static _font_bold = null;
  static _font_body = null;
  static _font_bold_italic = null;
  static _font_body_italic = null;


  // ================================================================ fonts
  /** Baloo 2 ExtraBold (+ Noto fallbacks) for numbers and titles. */
  static font_bold() {
    if (UiKit._font_bold == null) {
      const f = load('res://ui/main_font.tres');
      UiKit._font_bold = f instanceof Font ? f : null;
      if (UiKit._font_bold == null) {
        UiKit._font_bold = ThemeDB.fallback_font;
      }
    }
    return UiKit._font_bold;
  }


  /** Baloo 2 Medium for body text. */
  static font_body() {
    if (UiKit._font_body == null) {
      UiKit._font_body = UiKit._variation(500, false);
    }
    return UiKit._font_body;
  }


  static font_bold_italic() {
    if (UiKit._font_bold_italic == null) {
      UiKit._font_bold_italic = UiKit._variation(800, true);
    }
    return UiKit._font_bold_italic;
  }


  static font_body_italic() {
    if (UiKit._font_body_italic == null) {
      UiKit._font_body_italic = UiKit._variation(400, true);
    }
    return UiKit._font_body_italic;
  }


  static _variation(weight, italic) {
    const main = UiKit.font_bold();
    const fv = new FontVariation();
    if (main instanceof FontVariation) {
      const mv = main;
      fv.base_font = mv.base_font;
      fv.fallbacks = mv.fallbacks;
    } else {
      fv.base_font = main;
    }
    fv.variation_opentype = { 2003265652: weight };  // 'wght'
    if (italic) {
      // Same slant FontVariation's docs use for a fake italic.
      fv.variation_transform = new Transform2D(new Vector2(1.0, 0.2), new Vector2(0.0, 1.0), Vector2.ZERO);
    }
    return fv;
  }


  static font_for(weight) {
    switch (weight) {
      case 'body':
        return UiKit.font_body();
      case 'bold_italic':
        return UiKit.font_bold_italic();
      case 'body_italic':
        return UiKit.font_body_italic();
    }
    return UiKit.font_bold();
  }


  // ================================================================ language
  /** Translation of an English msgid in the current language (static code;
   *  nodes use tr()). `ctx` = the msgctxt when one English word needs two
   *  different Hindi words. */
  static t(msg, ctx = '') {
    return str(TranslationServer.translate(msg, ctx));
  }


  /** The UI shows Hindi (Loc's language; TranslationServer locale "hi"). */
  static is_hindi() {
    return TranslationServer.get_locale().begins_with('hi');
  }


  // ================================================================ builders
  static label(text, font_size, color = Color.WHITE, outline = 0, outline_color = INK, weight = 'bold') {
    const l = new Label();
    l.text = text;
    l.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    l.add_theme_font_override('font', UiKit.font_for(weight));
    l.add_theme_font_size_override('font_size', font_size);
    l.add_theme_color_override('font_color', color);
    if (outline > 0) {
      l.add_theme_color_override('font_outline_color', outline_color);
      l.add_theme_constant_override('outline_size', outline);
    }
    l.add_theme_constant_override('line_spacing', -int(font_size * 0.32));
    return l;
  }


  /** Positions a control absolutely inside a non-container parent. */
  static place(c, pos, sz) {
    c.position = pos;
    c.size = sz;
    return c;
  }


  /** A label centred inside a box (used for absolute layouts). */
  static label_in(parent, text, pos, sz, font_size,
      color = Color.WHITE, align = HORIZONTAL_ALIGNMENT_CENTER,
      outline = 0, outline_color = INK, weight = 'bold') {
    const l = UiKit.label(text, font_size, color, outline, outline_color, weight);
    l.horizontal_alignment = align;
    l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    parent.add_child(l);
    UiKit.place(l, pos, sz);
    return l;
  }


  /** Wrapped paragraph (top-left aligned). */
  static para(parent, text, pos, width, font_size, color = INK_SOFT, lines = 3) {
    const l = UiKit.label(text, font_size, color, 0, INK, 'body');
    l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
    l.max_lines_visible = lines;
    l.vertical_alignment = VERTICAL_ALIGNMENT_TOP;
    parent.add_child(l);
    UiKit.place(l, pos, new Vector2(width, font_size * 1.35 * lines));
    return l;
  }


  static box(color, radius = 16.0, border = 0, border_color = new Color(0, 0, 0, 0)) {
    const sb = new StyleBoxFlat();
    sb.bg_color = color;
    sb.set_corner_radius_all(int(radius));
    sb.corner_detail = 6;
    sb.anti_aliasing = true;
    if (border > 0) {
      sb.set_border_width_all(border);
      sb.border_color = border_color;
    }
    return sb;
  }


  /** Plain rounded panel (mouse IGNORE unless `blocks`). */
  static panel(color, radius = 16.0, border = 0, border_color = new Color(0, 0, 0, 0), blocks = false) {
    const p = new Panel();
    p.add_theme_stylebox_override('panel', UiKit.box(color, radius, border, border_color));
    p.mouse_filter = blocks ? Control.MOUSE_FILTER_STOP : Control.MOUSE_FILTER_IGNORE;
    p.set_meta('ui_radius', radius);
    return p;
  }


  /** Painted-tin card: rounded, with a darker bottom lip. */
  static card(color = CARD, radius = 14.0, lip = 4) {
    const p = UiKit.panel(color, radius);
    const sbx = p.get_theme_stylebox('panel');
    const sb = sbx instanceof StyleBoxFlat ? sbx : null;
    if (sb != null && lip > 0) {
      sb.border_width_bottom = lip;
      sb.border_color = color.darkened(0.16);
    }
    return p;
  }


  /** Fully rounded pill. */
  static pill(color, sz) {
    const p = UiKit.panel(color, sz.y * 0.5);
    p.size = sz;
    p.custom_minimum_size = sz;
    return p;
  }


  static candy_button(text, color = SAFFRON, sz = new Vector2(200, 72)) {
    return new UiButton(text, color, sz);
  }


  static icon(icon_name, sz = new Vector2(48, 48), tint = Color.WHITE, bg = new Color(0, 0, 0, 0)) {
    return new UiIcon(icon_name, sz, tint, bg);
  }


  /** Red round close button (X) used by every panel and popup. */
  static close_button(sz = 56.0) {
    const b = new UiButton('', BADGE_RED, new Vector2(sz, sz));
    b.radius = sz * 0.5;
    b.lip_px = 4.0;
    b.big_ring = true;
    b.set_glyph('close', new Vector2(sz * 0.62, sz * 0.62));
    return b;
  }


  /** Stats-row column: caption above, round icon, value below (spec 4.3).
   *  The value label is the child named "Value". */
  static stat_column(caption, caption_color, icon_name, icon_bg, icon_tint, value, width = 150.0) {
    const col = new VBoxContainer();
    col.alignment = BoxContainer.ALIGNMENT_CENTER;
    col.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    col.add_theme_constant_override('separation', 0);
    col.custom_minimum_size = new Vector2(width, 0);
    const cap = UiKit.label(caption, 17, caption_color);
    cap.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER;
    col.add_child(cap);
    const ic = new UiIcon(icon_name, new Vector2(58, 58), icon_tint, icon_bg);
    ic.size_flags_horizontal = Control.SIZE_SHRINK_CENTER;
    col.add_child(ic);
    const val = UiKit.label(value, 23, caption_color);
    val.name = 'Value';
    val.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER;
    col.add_child(val);
    return col;
  }


  static level_bar(sz = new Vector2(600, 26)) {
    return new UiLevelBar(sz);
  }


  // ================================================================ juice (J5-J8)
  /** The pooled UiJuice drawer for the CanvasLayer that holds `c`. */
  static juice_for(c) {
    if (c == null || !c.is_inside_tree()) {
      return null;
    }
    let layer = null;
    if (c instanceof CanvasItem) {
      layer = c.get_canvas_layer_node();
    }
    if (layer == null) {
      layer = c.get_tree().root;
    }
    const jn = layer.get_node_or_null('UiJuice');
    let j = jn instanceof UiJuice ? jn : null;
    if (j == null) {
      j = new UiJuice();
      layer.add_child(j);
    }
    return j;
  }


  /** J5 button press: white flash 0.12 s, 3-5 sparkles, a 4-point star at the
   *  top-right, a 2 px halo growing to 1.3x, a scale punch, plus the J8 ripple
   *  (and the larger faint ring when `big_ring`, for purchases / closes). */
  static press_juice(c, big_ring = false) {
    if (c == null || !c.is_visible_in_tree()) {
      return;
    }
    const j = UiKit.juice_for(c);
    const r = c.get_global_rect();
    let rad = float(c.get_meta('ui_radius', minf(r.size.x, r.size.y) * 0.3));
    rad *= c.get_global_transform().get_scale().x;
    if (j != null) {
      j.flash(r, rad, 0.5, 0.12);
      j.spark(r.get_center(), r.size.mul(0.5), randi_range(3, 5), new Vector2(4, 6), new Vector2(10, 15), 0.15);
      j.star(new Vector2(r.end.x - 4.0, r.position.y + 4.0), 24.0, 0.15);
      j.rring(r, rad, 1.3, 0.2, 2.0);
      UiKit.ripple_at(j, r.get_center(), maxf(r.size.x, r.size.y), big_ring);
    }
    UiKit.punch(c);
  }


  /** J8 tap ripple on its own (hand presses, plain taps). */
  static ripple(c, big_ring = false) {
    if (c == null || !c.is_visible_in_tree()) {
      return;
    }
    const j = UiKit.juice_for(c);
    if (j == null) {
      return;
    }
    const r = c.get_global_rect();
    UiKit.ripple_at(j, r.get_center(), maxf(r.size.x, r.size.y), big_ring);
  }


  static ripple_at(j, center, target_size, big_ring) {
    // Spec J8 is 10 -> 50 px on the 576 reference canvas: x1.25 on our 720 one.
    j.ring(center, 12.5, 62.5, 0.45, 3.0, Color.WHITE, 0.8);
    if (big_ring) {
      j.ring(center, target_size * 0.5, target_size * 0.9, 0.15, 3.0, Color.WHITE, 0.4);
    }
  }


  /** J6 delta-pill shine. Uses Fx.ui_shine when the FX autoload has it (it draws
   *  as a child of the control, so it shows above panels); else a local sweep. */
  static shine(c) {
    if (c == null || !c.is_visible_in_tree()) {
      return;
    }
    if (UiKit.fx_call('ui_shine', [c])) {
      return;
    }
    const j = UiKit.juice_for(c);
    if (j == null) {
      return;
    }
    const r = c.get_global_rect();
    const rad = float(c.get_meta('ui_radius', r.size.y * 0.5));
    j.band(r, rad, 0.15);
    j.flash(r, rad, 0.3, 0.1);
  }


  /** Scale punch 1.0 -> 1.08 (+0.10..+0.17 s) -> 1.0 (+0.24 s). */
  static punch(c, amount = 1.08) {
    if (c.has_meta('_punch')) {
      const old = c.get_meta('_punch');
      if (old instanceof Tween && old.is_valid()) {
        old.kill();
      }
    }
    c.pivot_offset = c.size.mul(0.5);
    c.scale = Vector2.ONE;
    const tw = c.create_tween();
    tw.tween_interval(0.10);
    tw.tween_property(c, 'scale', Vector2.ONE.mul(amount), 0.07).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT);
    tw.tween_property(c, 'scale', Vector2.ONE, 0.07).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN);
    c.set_meta('_punch', tw);
  }


  /** Alpha fade with a cancellable per-node tween. to == 0 hides at the end. */
  static fade(c, to, dur, delay = 0.0) {
    if (c.has_meta('_fade')) {
      const old = c.get_meta('_fade');
      if (old instanceof Tween && old.is_valid()) {
        old.kill();
      }
    }
    if (to > 0.0) {
      c.visible = true;
    }
    const tw = c.create_tween();
    if (delay > 0.0) {
      tw.tween_interval(delay);
    }
    tw.tween_property(c, 'modulate:a', to, maxf(dur, 0.01));
    if (to <= 0.0) {
      tw.tween_callback(c.cb('hide'));
    }
    c.set_meta('_fade', tw);
    return tw;
  }


  static kill_fade(c) {
    if (c.has_meta('_fade')) {
      const old = c.get_meta('_fade');
      if (old instanceof Tween && old.is_valid()) {
        old.kill();
      }
    }
  }


  // ================================================================ screen / safe area
  /** Safe-area insets in canvas pixels: x = top, y = bottom. */
  static safe_insets(vp) {
    const vis = vp.get_visible_rect().size;
    const win = new Vector2(DisplayServer.window_get_size());
    if (!OS.has_feature('mobile') || win.y <= 0.0) {
      return new Vector2(24.0, 0.0);
    }
    const safe = DisplayServer.get_display_safe_area();
    const sy = vis.y / win.y;
    return new Vector2(maxf(float(safe.position.y) * sy, 0.0), maxf((win.y - float(safe.end.y)) * sy, 0.0));
  }


  /** Top of the HUD band (the money pill's top edge). */
  static hud_top(vp) {
    // Reference: money pill top at 88 ref px (x1.25 = 110) on a phone with no
    // notch; a deeper safe-area inset pushes it further down.
    return maxf(UiKit.safe_insets(vp).x + 24.0, 110.0);
  }


  /** Bottom edge for the bottom HUD buttons. */
  static hud_bottom(vp) {
    // Reference: bottom buttons end ~48 ref px (60) above the screen edge.
    return vp.get_visible_rect().size.y - maxf(UiKit.safe_insets(vp).y + 16.0, 60.0);
  }


  /** Scale that fits a design-size box into the viewport with a margin. */
  static fit_scale(vp, design, margin = new Vector2(16, 40)) {
    const vis = vp.get_visible_rect().size;
    return minf(1.0, minf((vis.x - margin.x) / design.x, (vis.y - margin.y) / design.y));
  }


  // ================================================================ autoload / FX bridges
  static autoload(n) {
    const mlx = Engine.get_main_loop();
    const ml = mlx instanceof SceneTree ? mlx : null;
    if (ml == null || ml.root == null) {
      return null;
    }
    return ml.root.get_node_or_null(n);
  }


  /** Calls Fx.<method>(args...) when the FX autoload has it. Extra trailing
   *  arguments are dropped if the method takes fewer. Returns true if called. */
  static fx_call(method, args) {
    const fx = UiKit.autoload('Fx');
    if (fx == null || !fx.has_method(method)) {
      return false;
    }
    // web: JS drops extra trailing arguments itself (and Function.length undercounts defaulted
    // parameters), so the Callable(fx, method).get_argument_count() trim is left out.
    fx.callv(method, args);
    return true;
  }


  // ================================================================ game data helpers
  static station_ui(id) {
    if (dhas(STATION_UI, id)) {
      return STATION_UI[id];
    }
    return { 'icon': 'kulhad', 'doodles': ['leaf', 'steam'], 'info': '' };
  }


  /** "NAME / name_hi" when the station has a Hindi name (the menu-expansion
   *  stations; Baloo 2 has Devanagari, Noto Sans Devanagari is the fallback),
   *  else NAME. Hindi: the Hindi name alone ("लस्सी", "चाय काउंटर"). */
  static station_title(id) {
    if (UiKit.is_hindi()) {
      return UiKit.t(Game.station_name(id));
    }
    const hi = Game.station_name_hi(id);
    if (hi !== '') {
      return fmt('%s / %s', Game.station_name(id), hi);
    }
    return Game.station_name(id);
  }


  /** Station name in the current language ("TANDOOR" / "तंदूर"). */
  static station_name(id) {
    return UiKit.t(Game.station_name(id));
  }


  /** Dish name for sentences and MENU lines: English title case ("Keema
   *  Paratha"), Hindi "कीमा पराठा" (msgid = the economy's upper-case name). */
  static dish_title(id, dish) {
    if (UiKit.is_hindi()) {
      return UiKit.t(Game.dish_name(id, dish));
    }
    return Game.dish_title(id, dish);
  }


  static station_color(id) {
    return Game.station_color(id);
  }


  /** What one sale of the station is called (A6): chai "cup", tandoor "roti",
   *  lassi "glass", kadai "plate"; "item" otherwise (translated, msgctxt "unit"). */
  static station_unit(id) {
    switch (id) {
      case 'chai':
        return UiKit.t('cup', 'unit');
      case 'tandoor':
        return UiKit.t('roti', 'unit');
      case 'lassi':
        return UiKit.t('glass', 'unit');
      case 'kadai':
        return UiKit.t('plate', 'unit');
    }
    return UiKit.t('item', 'unit');
  }


  static station_unit_plural(id) {
    switch (id) {
      case 'chai':
        return UiKit.t('cups', 'unit');
      case 'tandoor':
        return UiKit.t('rotis', 'unit');
      case 'lassi':
        return UiKit.t('glasses', 'unit');
      case 'kadai':
        return UiKit.t('plates', 'unit');
    }
    return UiKit.t('items', 'unit');
  }


  /** 1 "1ST", 2 "2ND", 3 "3RD", 4 "4TH" ... (upper case; callers lower it).
   *  (Unused by the UI today; English only.) */
  static ordinal(n) {
    let suffix = 'TH';
    if (n % 100 < 11 || n % 100 > 13) {
      switch (n % 10) {
        case 1:
          suffix = 'ST';
          break;
        case 2:
          suffix = 'ND';
          break;
        case 3:
          suffix = 'RD';
          break;
      }
    }
    return fmt('%d%s', n, suffix);
  }


  static station_build_desc(id) {
    return UiKit.t(str(dget(Game.station_def(id), 'build_desc', '')));
  }


  static max_employees(id) {
    return int(Game.station_employees_max(id));
  }


  /** Money shown as an integer with Indian grouping (task progress, etc.). */
  static money_int(v) {
    return Fmt.int_floor(Fmt.display(v));
  }


  // ================================================================ duck-typed Game API
  /** The waiter / seating API (waiter_count, buy_table, ...) is added to Game by
   *  CORE in parallel, so the UI calls it by name: a missing method returns
   *  `fallback` instead of a parse error. `args` is trimmed to the method's
   *  declared argument count, so `waiter_level(i)` and `waiter_level()` both work. */
  static gcall(method, args = [], fallback = null) {
    const g = UiKit.autoload('Game');
    if (g == null || !g.has_method(method)) {
      return fallback;
    }
    // web: JS drops extra trailing arguments itself (and Function.length undercounts defaulted
    // parameters), so the Callable(g, method).get_argument_count() trim is left out.
    const v = g.callv(method, args);
    return v == null ? fallback : v;
  }


  static gint(method, args = [], fallback = 0) {
    const v = UiKit.gcall(method, args, fallback);
    if (is_num(v)) {
      return int(v);
    }
    return fallback;
  }


  static gfloat(method, args = [], fallback = 0.0) {
    const v = UiKit.gcall(method, args, fallback);
    if (is_num(v)) {
      return float(v);
    }
    return fallback;
  }


  static gbool(method, args = [], fallback = false) {
    const v = UiKit.gcall(method, args, fallback);
    if (is_bool(v)) {
      return v;
    }
    if (is_num(v)) {
      return float(v) !== 0.0;
    }
    return fallback;
  }


  static gstr(method, args = [], fallback = '') {
    const v = UiKit.gcall(method, args, fallback);
    if (is_str(v)) {
      return str(v);
    }
    return fallback;
  }


  /** Connects `target` to a Game signal if it exists, whatever its argument
   *  count (extra arguments are dropped). Returns false when Game lacks it. */
  static gconnect(sig, target) {
    const g = UiKit.autoload('Game');
    if (g == null || !g.has_signal(sig)) {
      return false;
    }
    // web: JS signals carry no declared argument list (get_signal_list() reports none), so
    // every emitted argument is dropped here, which is what target.unbind(n) does in Godot.
    g.connect(sig, (..._a) => target());
    return true;
  }


  /** First present key of `keys` in a stats dictionary ("" when none). */
  static stat_key(st, keys) {
    for (const k of keys) {
      if (dhas(st, str(k))) {
        return str(k);
      }
    }
    return '';
  }


  /** Ratio 0..1 from a stat that may be a ratio or a percentage. */
  static as_ratio(v) {
    return v > 1.0 ? v / 100.0 : v;
  }


  /** Waiter display names: Game.waiter_staff_name(i) (economy "waiters.names":
   *  Raju, Shambhu, Lakhan), else Game.waiter_name(i), else a local list. */
  static waiter_name(i) {
    let n = UiKit.gstr('waiter_staff_name', [i], '');
    if (n === '') {
      n = UiKit.gstr('waiter_name', [i], '');
    }
    if (n !== '') {
      return n;
    }
    const names = ['Raju', 'Shambhu', 'Lakhan', 'Golu', 'Bittu'];
    return str(names[posmod(i, names.length)]);
  }


  /** A staff member's name as shown (Devanagari in Hindi: "Raju" -> "राजू").
   *  Game's own names stay English: the world matches models by them. */
  static person(n) {
    return n !== '' ? UiKit.t(n, 'name') : n;
  }


  /** Seats per table set (Game.seats_per_table(), else 4). */
  static seats_per_table() {
    return maxi(1, UiKit.gint('seats_per_table', [], SEATS_PER_TABLE));
  }
}


const TG_GAP = 12.0;

// ================================================================ panel title (D1)
/** A panel title: the English function word (bold, outlined) plus an
 *  optional Hindi subtitle (body italic, white at 80 %), 12 px to its right
 *  with the baselines aligned; the pair is centred horizontally in the
 *  control and the title's caps are centred vertically (as a centred Label).
 *  Hindi: the subtitle's Hindi word (msgctxt "title": "daftar" -> "दफ़्तर") is
 *  the main label and there is no subtitle; without a subtitle the title is
 *  translated. Redrawn live on a language change.
 *  (GDScript inner class UiKit.TitleGroup; also reachable as UiKit.TitleGroup.) */
export class TitleGroup extends Control {
  static GAP = TG_GAP;
  title = '';
  subtitle = '';
  title_px = 46;
  sub_px = 24;
  outline_px = 8;
  outline_color = new Color(0, 0, 0, 0.35);
  title_color = Color.WHITE;
  sub_color = new Color(1, 1, 1, 0.8);

  constructor(p_title = '', p_sub = '', p_px = 46, p_outline = new Color(0, 0, 0, 0.35)) {
    super();
    this.title = p_title;
    this.subtitle = p_sub;
    this.title_px = p_px;
    this.outline_color = new Color(p_outline);
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
  }

  set_text(p_title, p_sub = '') {
    if (p_title === this.title && p_sub === this.subtitle) {
      return;
    }
    this.title = p_title;
    this.subtitle = p_sub;
    this.queue_redraw();
  }

  _notification(what) {
    if (what === NOTIFICATION_TRANSLATION_CHANGED) {
      this.queue_redraw();
    }
  }

  /** [main label, subtitle] as drawn in the current language. */
  shown() {
    if (UiKit.is_hindi()) {
      if (this.subtitle !== '') {
        return [UiKit.t(this.subtitle, 'title'), ''];
      }
      return [UiKit.t(this.title, 'title'), ''];
    }
    return [this.title, this.subtitle];
  }

  /** Left x of the title and right x of the group (control-local). */
  group_span() {
    const txt = this.shown();
    const tw = UiKit.font_bold().get_string_size(txt[0], HORIZONTAL_ALIGNMENT_LEFT, -1, this.title_px).x;
    let total = tw;
    if (txt[1] !== '') {
      total += TG_GAP + UiKit.font_body_italic().get_string_size(txt[1], HORIZONTAL_ALIGNMENT_LEFT, -1, this.sub_px).x;
    }
    const x0 = (this.size.x - total) * 0.5;
    return new Vector2(x0, x0 + total);
  }

  _draw() {
    const f = UiKit.font_bold();
    const txt = this.shown();
    const span = this.group_span();
    const base_y = this.size.y * 0.5 + (f.get_ascent(this.title_px) - f.get_descent(this.title_px)) * 0.5;
    let x = span.x;
    if (this.outline_px > 0) {
      this.draw_string_outline(f, new Vector2(x, base_y), txt[0], HORIZONTAL_ALIGNMENT_LEFT, -1, this.title_px, this.outline_px, this.outline_color);
    }
    this.draw_string(f, new Vector2(x, base_y), txt[0], HORIZONTAL_ALIGNMENT_LEFT, -1, this.title_px, this.title_color);
    if (txt[1] === '') {
      return;
    }
    x += f.get_string_size(txt[0], HORIZONTAL_ALIGNMENT_LEFT, -1, this.title_px).x + TG_GAP;
    const fs = UiKit.font_body_italic();
    this.draw_string(fs, new Vector2(x, base_y), txt[1], HORIZONTAL_ALIGNMENT_LEFT, -1, this.sub_px, this.sub_color);
  }
}

/** GDScript inner class `UiKit.TitleGroup`. */
UiKit.TitleGroup = TitleGroup;

export default UiKit;
