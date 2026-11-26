// Port of scripts/v3/ui/ui_pattern.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, CanvasItem, CanvasLayer, Node, Node2D, SubViewport, TextureRect, Image, ImageTexture, Shader,
  ShaderMaterial, DisplayServer, Transform2D, Vector2, Vector2i, Rect2, Color, ne, int, ceili, absf, sin, cos,
  deg_to_rad, PI, TAU, NOTIFICATION_RESIZED, NOTIFICATION_ENTER_TREE, NOTIFICATION_EXIT_TREE,
} from '../../../gd/index.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';

// Decorative fills drawn procedurally (original line art, no textures):
//  "doodles"    - tiled white line-art motifs (kettles, kulhads, rotis, ledgers...)
//                 for the per-station sheet frames and panel headers (spec 4.3).
//  "jaali"      - a lattice screen of diamonds with small rings at the joints.
//  "truck_band" - a truck-art trim: alternating painted triangles and dots.
//  "rays"       - soft radial rays from the centre (VIP reward panel).
// Drawn once per resize; clips to its rect.
//
// Build optimisation (docs/optimise/report.md): Godot re-sends a canvas
// item's draw commands to the GPU every frame, and a doodle fill is 550-800
// antialiased lines - most of the UI draw calls of the STAFF / BUILD / STATS
// panels and the station sheets. With `bake` on, the pattern is drawn ONCE
// into an offscreen texture at its on-screen pixel scale (a SubViewport) and
// shown as that one texture: same pixels (premultiplied alpha, within 1/255),
// a few draw calls. The texture is drawn on the same sub-pixel phase as the
// screen (texel = screen pixel), so even the band's hard triangle edges land
// where the live drawing puts them. It re-bakes on resize, motif change,
// window scale change and when it moves to another sub-pixel phase (a
// sliding sheet re-bakes each frame of the slide, as costly as before). While
// hidden the texture shrinks to 2x2 px (the painter keeps its draw list, so a
// re-open only re-renders it). Only for patterns that do not scale or rotate
// on screen (the VIP popup's punch-scaled ones stay live). prewarm() compiles
// the bake shader while the game loads.

const _PREMUL_SHADER = `
shader_type canvas_item;
render_mode blend_premul_alpha;
// The baked texture holds premultiplied colour; scale it by the inherited
// modulate (colour and alpha) so fades look exactly like the live lines.
varying vec4 v_mod;
void vertex() {
	v_mod = COLOR;
}
void fragment() {
	vec4 t = texture(TEXTURE, UV);
	COLOR = vec4(t.rgb * v_mod.rgb * v_mod.a, t.a * v_mod.a);
}
`;

export class UiPattern extends Control {
  mode = 'doodles';
  motifs = [];
  line_color = new Color(1, 1, 1, 0.13);
  cell = 118.0;
  line_w = 2.4;
  colors = [];
  /** Draw once into a texture (see above). Set before the node enters the tree. */
  bake = false;

  static _PREMUL_SHADER = _PREMUL_SHADER;
  static _premul_mat = null;

  _vp = null;
  _holder = null;
  _painter = null;
  _bake_px = Vector2.ZERO;
  _bake_scale = Vector2.ONE;
  _bake_phase = Vector2.ZERO;
  _bake_queued = false;
  _painter_key = [];


  constructor(p_mode = 'doodles', p_motifs = [], p_color = new Color(1, 1, 1, 0.13), p_cell = 118.0) {
    super();
    this.mode = p_mode;
    this.motifs = p_motifs;
    this.line_color = new Color(p_color);
    this.cell = p_cell;
    this.clip_contents = true;
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    if (this.colors.is_empty()) {
      this.colors = [UiKit.SAFFRON, UiKit.TEAL, UiKit.MAROON, UiKit.MARIGOLD];
    }
  }


  set_motifs(m) {
    this.motifs = m;
    this.queue_redraw();
    this._queue_bake();
  }


  _notification(what) {
    switch (what) {
      case NOTIFICATION_RESIZED:
        this.queue_redraw();
        this._queue_bake();
        break;
      case CanvasItem.NOTIFICATION_VISIBILITY_CHANGED:
        this._queue_bake();
        break;
      case CanvasItem.NOTIFICATION_TRANSFORM_CHANGED:
        if (this.bake && this._vp != null && this._screen_moved()) {
          this._queue_bake();
        }
        break;
      case NOTIFICATION_ENTER_TREE:
        if (this.bake) {
          this.set_notify_transform(true);
          const vp = this.get_viewport();
          if (vp != null && !vp.size_changed.is_connected(this.cb('_queue_bake'))) {
            vp.size_changed.connect(this.cb('_queue_bake'));
          }
          this._queue_bake();
        }
        break;
      case NOTIFICATION_EXIT_TREE:
        this._free_bake();
        break;
    }
  }


  _draw() {
    if (this.bake) {
      if (this._vp != null && this._bake_px.x > 0.0) {
        // Texel (0, 0) on the whole screen pixel left of / above the
        // control's corner; clip_contents trims the overhang, as it trims
        // the live lines.
        this.draw_texture_rect_region(this._vp.get_texture(),
            new Rect2(this._bake_phase.neg().div(this._bake_scale), this._bake_px.div(this._bake_scale)),
            new Rect2(Vector2.ZERO, this._bake_px));
      } else {
        this._queue_bake();   // bakes and redraws before this frame renders
      }
      return;
    }
    switch (this.mode) {
      case 'jaali':
        this._draw_jaali();
        break;
      case 'truck_band':
        this._draw_band();
        break;
      case 'rays':
        this._draw_rays();
        break;
      default:
        this._draw_doodles();
        break;
    }
  }


  // ================================================================ bake
  _queue_bake() {
    if (!this.bake || this._bake_queued || !this.is_inside_tree()) {
      return;
    }
    this._bake_queued = true;
    this.call_deferred('_rebake');
  }


  /** Draws the pattern into the offscreen texture at its on-screen pixel scale
   *  and sub-pixel phase, or shrinks the texture while hidden. */
  _rebake() {
    this._bake_queued = false;
    if (!this.bake || !this.is_inside_tree()) {
      return;
    }
    const size = this.size;
    if (!this.is_visible_in_tree() || size.x < 1.0 || size.y < 1.0) {
      this._shrink_bake();
      return;
    }
    const xf = this._screen_xf();
    let s = xf.get_scale().abs();
    if (s.x < 0.05 || s.y < 0.05) {
      s = Vector2.ONE;
    }
    const ph = xf.origin.sub(xf.origin.floor());
    if (this._vp == null) {
      this._vp = new SubViewport();
      this._vp.name = 'Bake';
      this._vp.transparent_bg = true;
      this._vp.disable_3d = true;
      this._vp.gui_disable_input = true;
      this._vp.render_target_update_mode = SubViewport.UPDATE_DISABLED;
      // A Node2D carries the sub-pixel phase and scale (Controls snap their
      // position to whole pixels, Node2Ds do not).
      this._holder = new Node2D();
      this._vp.add_child(this._holder);
      this._painter = new UiPattern(this.mode, this.motifs, this.line_color, this.cell);
      this._holder.add_child(this._painter);
      this.add_child(this._vp, false, Node.INTERNAL_MODE_BACK);
    }
    // (line_color is copied into the key: Color is a value in GDScript.)
    const key = [this.mode, this.motifs, this.line_color.copy(), this.cell, this.line_w, this.colors];
    if (ne(key, this._painter_key)) {
      this._painter_key = key;
      this._painter.mode = this.mode;
      this._painter.motifs = this.motifs;
      this._painter.line_color = this.line_color.copy();
      this._painter.cell = this.cell;
      this._painter.line_w = this.line_w;
      this._painter.colors = this.colors;
      this._painter.queue_redraw();
    }
    this._painter.position = Vector2.ZERO;
    this._painter.size = size;
    this._holder.position = ph;
    this._holder.scale = s;
    this._vp.size = new Vector2i(ceili(size.x * s.x + ph.x), ceili(size.y * s.y + ph.y));
    this._vp.render_target_update_mode = SubViewport.UPDATE_ONCE;
    this._bake_px = new Vector2(this._vp.size);
    this._bake_scale = s;
    this._bake_phase = ph;
    this.material = UiPattern._premul_material();
    this.queue_redraw();
  }


  /** Hidden: the render target drops to 2x2 px (video memory back), the
   *  painter's draw list stays for the next show. */
  _shrink_bake() {
    if (this._vp != null && this._bake_px.x > 0.0) {
      this._vp.size = new Vector2i(2, 2);
      this._vp.render_target_update_mode = SubViewport.UPDATE_DISABLED;
    }
    this._bake_px = Vector2.ZERO;
  }


  /** This control's transform in screen pixels (window stretch included), as
   *  the renderer places it: with gui/common/snap_controls_to_pixels on, every
   *  Control's own position is rounded to a whole (design) pixel first. */
  _screen_xf() {
    const vp = this.get_viewport();
    const snap = vp.is_snap_controls_to_pixels_enabled();
    let xf = Transform2D.IDENTITY;
    let n = this;
    while (n instanceof CanvasItem) {
      const t = n.get_transform();
      if (snap && n instanceof Control && absf(sin(n.rotation * 4.0)) < 0.00001) {
        t.origin = t.origin.round();
      }
      xf = t.mul(xf);
      if (n.top_level) {
        break;
      }
      n = n.get_parent();
    }
    const layer = n instanceof CanvasLayer ? n : null;
    const canvas = layer != null ? layer.get_final_transform() : vp.canvas_transform;
    return vp.get_final_transform().mul(canvas).mul(xf);
  }


  /** True when the control moved to another sub-pixel phase or scale on screen. */
  _screen_moved() {
    const xf = this._screen_xf();
    const ph = xf.origin.sub(xf.origin.floor());
    return !ph.is_equal_approx(this._bake_phase) || !xf.get_scale().abs().is_equal_approx(this._bake_scale);
  }


  _free_bake() {
    if (this._vp != null) {
      this._vp.queue_free();
      this._vp = null;
      this._holder = null;
      this._painter = null;
    }
    this._painter_key = [];
    this._bake_px = Vector2.ZERO;
    if (this.material != null && this.material === UiPattern._premul_mat) {
      this.material = null;
    }
  }


  /** Compiles the bake shader while the game loads (a fully transparent 1 px
   *  draw, nothing changes on screen) so the first panel open does not wait
   *  for it. */
  static prewarm(parent) {
    if (DisplayServer.get_name() === 'headless') {
      return;
    }
    const img = Image.create(1, 1, false, Image.FORMAT_RGBA8);
    const tr = new TextureRect();
    tr.name = 'PatternShaderWarm';
    tr.texture = ImageTexture.create_from_image(img);
    tr.material = UiPattern._premul_material();
    tr.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    tr.size = new Vector2(1, 1);
    parent.add_child(tr);
    parent.get_tree().create_timer(0.5, true).timeout.connect(tr.cb('queue_free'));
  }


  static _premul_material() {
    if (UiPattern._premul_mat == null) {
      const sh = new Shader();
      sh.code = _PREMUL_SHADER;
      UiPattern._premul_mat = new ShaderMaterial();
      UiPattern._premul_mat.shader = sh;
    }
    return UiPattern._premul_mat;
  }


  _draw_doodles() {
    const size = this.size;
    if (this.motifs.is_empty() || size.x <= 0.0) {
      return;
    }
    const cell = this.cell;
    const cols = ceili(size.x / cell) + 1;
    const rows = ceili(size.y / (cell * 0.86)) + 1;
    let k = 0;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const x = (i + (j % 2 === 1 ? 0.5 : 0.0)) * cell;
        const y = (j + 0.5) * cell * 0.86;
        const h = (i * 73 + j * 151 + k * 7) % 97;
        const rot = deg_to_rad((h % 41) - 20.0);
        const sc = 0.82 + (h % 19) / 100.0;
        this.draw_set_transform(new Vector2(x, y), rot, new Vector2(sc, sc));
        UiPattern.doodle(this, this.motifs[(i + j * 2) % this.motifs.length], cell * 0.3, this.line_color, this.line_w / sc, k);
        k += 1;
      }
    }
    this.draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE);
  }


  _draw_jaali() {
    const size = this.size;
    const step = this.cell * 0.5;
    const n = ceili((size.x + size.y) / step) + 2;
    for (let i = 0; i < n; i++) {
      const d = i * step;
      this.draw_line(new Vector2(d, 0.0), new Vector2(d - size.y, size.y), this.line_color, this.line_w, true);
      this.draw_line(new Vector2(d - size.y, 0.0), new Vector2(d, size.y), this.line_color, this.line_w, true);
    }
    const rows = ceili(size.y / (step * 0.5)) + 1;
    const cols = ceili(size.x / step) + 1;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const x = i * step + (j % 2 === 1 ? step * 0.5 : 0.0);
        const y = j * step * 0.5;
        this.draw_arc(new Vector2(x, y), step * 0.14, 0.0, TAU, 12, this.line_color, this.line_w, true);
      }
    }
  }


  _draw_band() {
    const size = this.size;
    const colors = this.colors;
    const h = size.y;
    if (h <= 0.0) {
      return;
    }
    const w = h * 1.1;
    const n = ceili(size.x / w) + 1;
    this.draw_rect(new Rect2(Vector2.ZERO, size), colors[0].darkened(0.35));
    for (let i = 0; i < n; i++) {
      const x = i * w;
      const c1 = colors[i % colors.length];
      const c2 = colors[(i + 2) % colors.length];
      UiIcon.fill(this, [new Vector2(x, h), new Vector2(x + w * 0.5, 0.0), new Vector2(x + w, h)], c1, false);
      UiIcon.fill(this, [new Vector2(x + w * 0.5, 0.0), new Vector2(x + w * 1.5, 0.0), new Vector2(x + w, h)], c2, false);
      this.draw_circle(new Vector2(x + w * 0.5, h * 0.62), h * 0.12, new Color(1, 1, 1, 0.9), true, -1.0, true);
    }
    this.draw_line(new Vector2(0, 1), new Vector2(size.x, 1), new Color(1, 1, 1, 0.5), 1.5);
    this.draw_line(new Vector2(0, h - 1), new Vector2(size.x, h - 1), new Color(0, 0, 0, 0.25), 1.5);
  }


  _draw_rays() {
    const size = this.size;
    const c = size.mul(0.5);
    const r = size.length();  // lint-ok: str-length (Vector2.length)
    const n = 18;
    for (let i = 0; i < n; i++) {
      if (i % 2 === 1) {
        continue;
      }
      const a0 = TAU * i / n;
      const a1 = TAU * (i + 1) / n;
      const pts = [c, c.add(Vector2.from_angle(a0).mul(r)), c.add(Vector2.from_angle(a1).mul(r))];
      this.draw_colored_polygon(pts, this.line_color);
    }
  }


  // ================================================================ line-art motifs
  /** Draws motif `n` centred on the current origin, about 2R wide. `variant`
   *  picks between versions of a motif (egg: whole / cracked). */
  static doodle(ci, n, R, col, w, variant = 0) {
    const _pl = UiPattern._pl;
    const _ellipse = UiPattern._ellipse;
    switch (n) {
      case 'kettle':
        _pl(ci, [-0.6, 0.7, -0.75, 0.2, -0.55, -0.25, 0.55, -0.25, 0.75, 0.2, 0.6, 0.7], R, col, w, true);
        ci.draw_arc(new Vector2(0, -0.25 * R), 0.55 * R, PI * 1.1, PI * 1.9, 14, col, w, true);
        ci.draw_arc(new Vector2(0, -0.38 * R), 0.1 * R, 0.0, TAU, 10, col, w, true);
        _pl(ci, [0.7, 0.15, 1.0, -0.4], R, col, w);
        break;
      case 'kulhad':
        _pl(ci, [-0.5, -0.55, 0.5, -0.55, 0.35, 0.7, -0.35, 0.7], R, col, w, true);
        _ellipse(ci, new Vector2(0, -0.55 * R), 0.5 * R, 0.13 * R, col, w);
        _pl(ci, [-0.45, -0.1, 0.45, -0.1], R, col, w);
        break;
      case 'steam':
        for (let k = 0; k < 3; k++) {
          const pts = [];
          for (let i = 0; i < 9; i++) {
            const f = i / 8.0;
            pts.append(new Vector2((-0.45 + 0.45 * k) * R + sin(f * TAU + k) * 0.14 * R, (0.7 - f * 1.4) * R));
          }
          ci.draw_polyline(pts, col, w, true);
        }
        break;
      case 'leaf': {
        const up = [];
        const dn = [];
        for (let i = 0; i < 11; i++) {
          const f2 = i / 10.0;
          up.append(new Vector2((-0.8 + 1.6 * f2) * R, -0.42 * sin(PI * f2) * R));
          dn.append(new Vector2((0.8 - 1.6 * f2) * R, 0.42 * sin(PI * f2) * R));
        }
        up.append_array(dn);
        UiIcon.outline(ci, up, col, w);
        _pl(ci, [-0.8, 0.0, 0.6, 0.0], R, col, w);
        break;
      }
      case 'roti':
        ci.draw_arc(Vector2.ZERO, 0.8 * R, 0.0, TAU, 24, col, w, true);
        for (const p of [new Vector2(-0.3, -0.25), new Vector2(0.3, -0.35), new Vector2(0.15, 0.3), new Vector2(-0.35, 0.3), new Vector2(0.45, 0.15)]) {
          ci.draw_arc(p.mul(R), 0.08 * R, 0.0, TAU, 8, col, w, true);
        }
        break;
      case 'tandoor':
        _pl(ci, [-0.6, -0.5, 0.6, -0.5, 0.75, 0.1, 0.6, 0.75, -0.6, 0.75, -0.75, 0.1], R, col, w, true);
        _ellipse(ci, new Vector2(0, -0.5 * R), 0.6 * R, 0.15 * R, col, w);
        break;
      case 'flame':
        UiIcon.outline(ci, UiIcon.flame_pts(new Vector2(0, 0.35 * R), 0.42 * R), col, w);
        break;
      case 'bowl': {
        const b = [];
        for (let i = 0; i < 13; i++) {
          const a = PI * i / 12.0;
          b.append(new Vector2(cos(a) * 0.8 * R, sin(a) * 0.6 * R));
        }
        ci.draw_polyline(b, col, w, true);
        _ellipse(ci, Vector2.ZERO, 0.8 * R, 0.16 * R, col, w);
        break;
      }
      case 'ledger':
        _pl(ci, [-0.6, -0.8, 0.6, -0.8, 0.6, 0.8, -0.6, 0.8], R, col, w, true);
        _pl(ci, [-0.4, -0.8, -0.4, 0.8], R, col, w);
        _pl(ci, [-0.6, -0.1, 0.6, -0.1], R, col, w);
        _pl(ci, [-0.6, 0.1, 0.6, 0.1], R, col, w);
        break;
      case 'coin':
        ci.draw_arc(Vector2.ZERO, 0.7 * R, 0.0, TAU, 20, col, w, true);
        ci.draw_arc(Vector2.ZERO, 0.48 * R, 0.0, TAU, 16, col, w, true);
        break;
      case 'note':
        _pl(ci, [-0.9, -0.5, 0.9, -0.5, 0.9, 0.5, -0.9, 0.5], R, col, w, true);
        _ellipse(ci, Vector2.ZERO, 0.32 * R, 0.3 * R, col, w);
        break;
      case 'cashbox':
        _pl(ci, [-0.8, -0.3, 0.8, -0.3, 0.8, 0.6, -0.8, 0.6], R, col, w, true);
        _pl(ci, [-0.4, -0.05, 0.4, -0.05], R, col, w);
        ci.draw_arc(new Vector2(0, -0.3 * R), 0.3 * R, PI, TAU, 10, col, w, true);
        break;
      case 'stamp':
        ci.draw_arc(new Vector2(0, -0.6 * R), 0.22 * R, 0.0, TAU, 12, col, w, true);
        _pl(ci, [-0.12, -0.4, -0.12, 0.1], R, col, w);
        _pl(ci, [0.12, -0.4, 0.12, 0.1], R, col, w);
        _pl(ci, [-0.6, 0.1, 0.6, 0.1, 0.6, 0.45, -0.6, 0.45], R, col, w, true);
        _pl(ci, [-0.7, 0.7, 0.7, 0.7], R, col, w);
        break;
      case 'abacus':
        _pl(ci, [-0.8, -0.6, 0.8, -0.6, 0.8, 0.6, -0.8, 0.6], R, col, w, true);
        for (let k = 0; k < 3; k++) {
          const y = (-0.3 + 0.3 * k) * R;
          ci.draw_line(new Vector2(-0.8 * R, y), new Vector2(0.8 * R, y), col, w, true);
          for (let m = 0; m < 3; m++) {
            ci.draw_arc(new Vector2((-0.5 + 0.22 * m + 0.15 * k) * R, y), 0.1 * R, 0.0, TAU, 8, col, w, true);
          }
        }
        break;
      case 'inkpot':
        _pl(ci, [-0.45, -0.2, 0.45, -0.2, 0.6, 0.6, -0.6, 0.6], R, col, w, true);
        _pl(ci, [-0.25, -0.2, -0.25, -0.4, 0.25, -0.4, 0.25, -0.2], R, col, w);
        _pl(ci, [0.1, -0.4, 0.7, -1.0], R, col, w);
        break;
      case 'flower':
        for (let k = 0; k < 6; k++) {
          const a3 = TAU * k / 6.0;
          UiPattern._ellipse_rot(ci, Vector2.from_angle(a3).mul(0.45 * R), 0.32 * R, 0.16 * R, a3, col, w);
        }
        ci.draw_arc(Vector2.ZERO, 0.16 * R, 0.0, TAU, 10, col, w, true);
        break;
      case 'star':
        UiIcon.outline(ci, UiIcon.star_pts(Vector2.ZERO, 0.8 * R, 0.34 * R, 5), col, w);
        break;
      case 'truck':
        _pl(ci, [-0.9, -0.4, 0.2, -0.4, 0.2, 0.4, -0.9, 0.4], R, col, w, true);
        _pl(ci, [0.2, -0.15, 0.6, -0.15, 0.85, 0.15, 0.85, 0.4, 0.2, 0.4], R, col, w);
        ci.draw_arc(new Vector2(-0.55 * R, 0.5 * R), 0.16 * R, 0.0, TAU, 10, col, w, true);
        ci.draw_arc(new Vector2(0.55 * R, 0.5 * R), 0.16 * R, 0.0, TAU, 10, col, w, true);
        break;
      case 'glass':
        _pl(ci, [-0.45, -0.7, 0.45, -0.7, 0.35, 0.75, -0.35, 0.75], R, col, w, true);
        _pl(ci, [0.1, -0.7, 0.35, -1.0], R, col, w);
        break;
      case 'tray':
        _ellipse(ci, new Vector2(0, 0.35 * R), 0.95 * R, 0.32 * R, col, w);
        _ellipse(ci, new Vector2(0, 0.35 * R), 0.7 * R, 0.2 * R, col, w);
        _pl(ci, [-0.55, -0.35, -0.05, -0.35, -0.15, 0.3, -0.45, 0.3], R, col, w, true);
        _pl(ci, [0.1, -0.5, 0.6, -0.5, 0.5, 0.2, 0.2, 0.2], R, col, w, true);
        break;
      case 'charpai':
        _pl(ci, [-0.95, 0.0, 0.35, -0.55, 0.95, 0.0, -0.35, 0.55], R, col, w, true);
        _pl(ci, [-0.6, -0.15, 0.0, 0.4], R, col, w);
        _pl(ci, [-0.3, -0.28, 0.3, 0.27], R, col, w);
        _pl(ci, [0.0, -0.4, 0.6, 0.12], R, col, w);
        _pl(ci, [-0.95, 0.0, -0.95, 0.4], R, col, w);
        _pl(ci, [-0.35, 0.55, -0.35, 0.95], R, col, w);
        _pl(ci, [0.95, 0.0, 0.95, 0.4], R, col, w);
        break;
      // ---- menu expansion (lassi, egg bhurji, dal makhani)
      case 'matka':
        ci.draw_arc(new Vector2(0, 0.2 * R), 0.62 * R, -PI * 0.15, PI * 1.15, 20, col, w, true);
        _pl(ci, [-0.3, -0.38, -0.32, -0.6, 0.32, -0.6, 0.3, -0.38], R, col, w);
        _ellipse(ci, new Vector2(0, -0.6 * R), 0.34 * R, 0.09 * R, col, w);
        break;
      case 'churner':
        _pl(ci, [0.0, -0.95, 0.0, 0.55], R, col, w);
        UiIcon.outline(ci, UiIcon.star_pts(new Vector2(0, 0.62 * R), 0.32 * R, 0.14 * R, 6), col, w);
        _pl(ci, [-0.2, -0.35, 0.2, -0.25], R, col, w);
        _pl(ci, [-0.2, -0.2, 0.2, -0.1], R, col, w);
        ci.draw_arc(new Vector2(0, -0.95 * R), 0.08 * R, 0.0, TAU, 8, col, w, true);
        break;
      case 'egg':
        _ellipse(ci, new Vector2(0, 0.05 * R), 0.48 * R, 0.66 * R, col, w);
        if (variant % 2 === 1) {
          _pl(ci, [-0.46, -0.05, -0.28, -0.22, -0.12, -0.02, 0.04, -0.24, 0.2, -0.04, 0.34, -0.22, 0.47, -0.05], R, col, w);
        }
        break;
      case 'tawa':
        _ellipse(ci, new Vector2(-0.15 * R, 0.1 * R), 0.65 * R, 0.3 * R, col, w);
        _ellipse(ci, new Vector2(-0.15 * R, 0.1 * R), 0.45 * R, 0.18 * R, col, w);
        _pl(ci, [0.48, 0.0, 0.95, -0.2], R, col, w);
        break;
      case 'handi':
        _pl(ci, [-0.3, -0.62, -0.26, -0.42], R, col, w);
        _pl(ci, [0.3, -0.62, 0.26, -0.42], R, col, w);
        _ellipse(ci, new Vector2(0, -0.64 * R), 0.42 * R, 0.1 * R, col, w);
        ci.draw_arc(new Vector2(0, 0.12 * R), 0.66 * R, -PI * 0.28, PI * 1.28, 22, col, w, true);
        _pl(ci, [-0.45, 0.72, 0.45, 0.72], R, col, w);
        break;
      // ---- station menus (the kadai)
      case 'kadai':
        // a wide bowl arc with two loop handles
        ci.draw_arc(new Vector2(0, -0.2 * R), 0.72 * R, PI * 0.08, PI * 0.92, 22, col, w, true);
        _ellipse(ci, new Vector2(0, -0.1 * R), 0.7 * R, 0.16 * R, col, w);
        ci.draw_arc(new Vector2(-0.78 * R, -0.12 * R), 0.16 * R, PI * 0.5, PI * 1.5, 10, col, w, true);
        ci.draw_arc(new Vector2(0.78 * R, -0.12 * R), 0.16 * R, -PI * 0.5, PI * 0.5, 10, col, w, true);
        break;
      case 'karchhi':
        // a long handle with a round bowl at the low end
        _pl(ci, [-0.55, 0.6, 0.6, -0.65], R, col, w);
        ci.draw_arc(new Vector2(-0.62 * R, 0.68 * R), 0.2 * R, 0.0, TAU, 14, col, w, true);
        _pl(ci, [0.6, -0.65, 0.72, -0.78], R, col, w * 1.6);
        break;
      default:
        ci.draw_arc(Vector2.ZERO, 0.5 * R, 0.0, TAU, 16, col, w, true);
        break;
    }
  }


  static _pl(ci, xy, R, col, w, closed = false) {
    const pts = [];
    let i = 0;
    while (i + 1 < xy.length) {
      pts.append(new Vector2(xy[i], xy[i + 1]).mul(R));
      i += 2;
    }
    if (closed && pts.length > 2) {
      pts.append(pts[0]);
    }
    ci.draw_polyline(pts, col, w, true);
  }


  static _ellipse(ci, c, rx, ry, col, w) {
    UiIcon.outline(ci, UiIcon.ellipse_pts(c, rx, ry, 20), col, w);
  }


  static _ellipse_rot(ci, c, rx, ry, rot, col, w) {
    const pts = [];
    for (let i = 0; i < 16; i++) {
      const a = TAU * i / 16.0;
      pts.append(c.add(new Vector2(cos(a) * rx, sin(a) * ry).rotated(rot)));
    }
    UiIcon.outline(ci, pts, col, w);
  }
}

export default UiPattern;
