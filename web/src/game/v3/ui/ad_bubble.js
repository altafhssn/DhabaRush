// Port of scripts/v3/ui/ad_bubble.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, Vector2, Vector3, Rect2, Color, InputEventMouseButton, MOUSE_BUTTON_LEFT, NOTIFICATION_TRANSLATION_CHANGED,
  HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_CENTER, INF, int, fmt, ne, maxi, maxf,
  minf, clampf, absf, ceilf, signf, is_instance_valid,
} from '../../../gd/index.js';
import { Game, Refs } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { Hud } from './hud.js';
import { Fmt } from '../core/fmt.js';
import { Layout3 } from '../world/layout3.js';

// World-anchored wall-ad cash bubble (spec 3.11, 4.7, J19). Mirrors Game's
// bubble state (Game.show_ad_bubble / ad_bubble_changed / ad_bubble_fill /
// ad_bubble_time_left): fades in over 0.12 s (no scale), shows a bundle of
// notes, the offered amount and a countdown pill whose marigold fill is
// proportional to the time left with whole seconds; fades out over 0.15 s.
// Follows Layout3.WALL_AD on screen via the active Camera3D. Tapping emits
// `tapped` (UiRoot opens the VIP popup; FREE consumes the bubble).
// UX fix A4: 104 x 156 and it says what it is ("+1,000" in gain green,
// "▶ WATCH AD"); kept inside x 10..606, y 480..1030 (clear of the TASKS bar,
// the STATS caption, the gear and BUILD) on its own CanvasLayer 12 (UiRoot),
// and while that clamp holds it away from the painted wall a 16 px triangle
// on the clamped side points toward the wall.
// Core and feel (W2-HUD): it also keeps clear of the HUD's BARAAT button
// (Hud.bubble_avoid_rect(), x 15-83, y 440-534 at _top 110) while that
// shows: a bubble clamped onto it moves down below it.

const SIZE = new Vector2(104, 156);
const EDGE_MARGIN = 10.0;
/** Clear of the HUD's top pills / TASKS bar / STATS caption and the bottom
 *  buttons: the bubble's top >= 480 and its bottom <= 1280 - 250 = 1030. */
const EDGE_TOP = 480.0;
const EDGE_BOTTOM = 250.0;
const POINTER_PX = 16.0;
const AMOUNT_PX = 24;
const WATCH_PX = 18;
const PLAY_PX = 14.0;
const WATCH_TEXT = 'WATCH AD';   // msgid, drawn with tr()

export class AdBubble extends Control {
  static SIZE = SIZE;
  static EDGE_MARGIN = EDGE_MARGIN;
  static EDGE_TOP = EDGE_TOP;
  static EDGE_BOTTOM = EDGE_BOTTOM;
  static POINTER_PX = POINTER_PX;
  static AMOUNT_PX = AMOUNT_PX;
  static WATCH_PX = WATCH_PX;
  static PLAY_PX = PLAY_PX;
  static WATCH_TEXT = WATCH_TEXT;

  world_point = new Vector3(8.0, 1.9, 0.15);
  _amount = null;
  _showing = false;
  _fill = 1.0;
  _secs = -1;
  _secs_text = '';
  _sb_bg = null;
  _sb_pill = null;
  _sb_gold = null;
  _fade_tw = null;
  /** Unit direction from the bubble's centre toward the off-rect wall point
   *  (zero while the bubble sits on the wall). */
  _point_dir = Vector2.ZERO;
  _watch_w = 0.0;
  _watch_px = WATCH_PX;

  constructor() {
    super();
    this.add_signals('tapped');
    this.custom_minimum_size = SIZE;
    this.size = SIZE;
    this.mouse_filter = Control.MOUSE_FILTER_STOP;
    this.visible = false;
    this._sb_bg = UiKit.box(new Color(0.2, 0.07, 0.1, 0.78), 14.0);
    this._sb_pill = UiKit.box(new Color(0.1, 0.04, 0.05, 0.85), 13.0);
    this._sb_gold = UiKit.box(new Color(0.96, 0.72, 0.19), 13.0);
    const bundle = new UiIcon('bundle', new Vector2(60, 44));
    bundle.position = new Vector2(22, 6);
    this.add_child(bundle);
    this._amount = UiKit.label('', AMOUNT_PX, UiKit.GAIN_LIGHT, 6, UiKit.INK);
    this._amount.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER;
    this._amount.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this.add_child(this._amount);
    UiKit.place(this._amount, new Vector2(0, 50), new Vector2(SIZE.x, 30));
    this._measure_watch();
    this.set_process(false);
  }

  /** "▶ WATCH AD" in the current language: WATCH_PX, smaller (to 14 px) when
   *  the words would not fit the bubble. */
  _measure_watch() {
    const f = UiKit.font_bold();
    this._watch_px = WATCH_PX;
    this._watch_w = f.get_string_size(this.tr(WATCH_TEXT), HORIZONTAL_ALIGNMENT_LEFT, -1, this._watch_px).x;
    while (this._watch_px > 14 && PLAY_PX + 4.0 + this._watch_w > SIZE.x - 10.0) {
      this._watch_px -= 1;
      this._watch_w = f.get_string_size(this.tr(WATCH_TEXT), HORIZONTAL_ALIGNMENT_LEFT, -1, this._watch_px).x;
    }
  }

  _notification(what) {
    if (what === NOTIFICATION_TRANSLATION_CHANGED) {
      this._measure_watch();
      this._secs = -1;
      this.queue_redraw();
    }
  }

  _ready() {
    this.world_point = Layout3.WALL_AD;
    Game.ad_bubble_changed.connect(this.cb('_on_bubble_changed'));
    UiKit.gconnect('number_format_changed', this.cb('_on_number_format'));
    if (Game.ad_bubble_ready()) {
      this._on_bubble_changed(true);
    }
  }

  is_showing() {
    return this._showing;
  }

  _amount_text() {
    return '+' + Fmt.money(Game.ad_bubble_reward());
  }

  _on_bubble_changed(on) {
    if (on === this._showing) {
      if (on) {
        this._amount.text = this._amount_text();
      }
      return;
    }
    this._showing = on;
    if (this._fade_tw != null && this._fade_tw.is_valid()) {
      this._fade_tw.kill();
    }
    if (on) {
      this._amount.text = this._amount_text();
      this._secs = -1;
      this._process(0.0);
      this._follow();
      this.visible = true;
      this.modulate = this.modulate.with_a(0.0);
      this._fade_tw = this.create_tween();
      this._fade_tw.tween_property(this, 'modulate:a', 1.0, 0.12);
      this.set_process(true);
    } else {
      this._fade_tw = this.create_tween();
      this._fade_tw.tween_property(this, 'modulate:a', 0.0, 0.15);
      this._fade_tw.tween_callback(this.cb('_on_faded'));
    }
  }

  /** D6: the Settings toggle re-renders the amount in place. */
  _on_number_format() {
    if (this._showing) {
      this._amount.text = this._amount_text();
    }
  }

  _on_faded() {
    if (!this._showing) {
      this.visible = false;
      this.set_process(false);
    }
  }

  _process(_delta) {
    this._follow();
    const f = Game.ad_bubble_fill();
    const s = int(ceilf(Game.ad_bubble_time_left()));
    if (s !== this._secs) {
      this._secs = s;
      this._secs_text = fmt(this.tr('%ds'), maxi(s, 0));
      this._fill = f;
      this.queue_redraw();
    } else if (absf(f - this._fill) > 0.004) {
      this._fill = f;
      this.queue_redraw();
    }
  }

  _follow() {
    const cam = this.get_viewport().get_camera_3d();
    if (cam == null) {
      return;
    }
    const vs = this.get_viewport().get_visible_rect().size;
    let p;
    if (cam.is_position_behind(this.world_point)) {
      p = new Vector2(vs.x * 0.5, vs.y * 2.0);
    } else {
      p = cam.unproject_position(this.world_point);
    }
    // Kept on screen: when the painted wall is out of view (the player panned
    // away) the bubble waits at the nearest edge of the safe band instead of
    // vanishing, with a pointer toward the wall.
    const tl = p.sub(SIZE.mul(0.5));
    const c = tl.copy();
    c.x = clampf(tl.x, EDGE_MARGIN, maxf(EDGE_MARGIN, vs.x - SIZE.x - EDGE_MARGIN));
    c.y = clampf(tl.y, EDGE_TOP, maxf(EDGE_TOP, vs.y - SIZE.y - EDGE_BOTTOM));
    const avoid = this._avoid_rect();
    if (avoid.has_area() && new Rect2(c, SIZE).grow(4.0).intersects(avoid)) {
      c.y = minf(avoid.end.y + 8.0, maxf(EDGE_TOP, vs.y - SIZE.y - EDGE_BOTTOM));
    }
    this.position = c.round();
    let d = Vector2.ZERO;
    if (tl.sub(c).length() > 1.0) {  // lint-ok: str-length (Vector2.length())
      d = p.sub(c.add(SIZE.mul(0.5))).normalized();
    }
    if (d.distance_to(this._point_dir) > 0.02) {
      this._point_dir = d;
      this.queue_redraw();
    }
  }

  /** The HUD control the bubble keeps clear of (Hud.bubble_avoid_rect(), the
   *  BARAAT button while it shows; Rect2() otherwise). */
  _avoid_rect() {
    const ui = Refs.ui;
    if (ui == null || !is_instance_valid(ui)) {
      return new Rect2();
    }
    const h = ui.get('hud');
    if (h instanceof Hud) {
      return h.bubble_avoid_rect();
    }
    return new Rect2();
  }

  _draw() {
    this.draw_style_box(this._sb_bg, new Rect2(Vector2.ZERO, SIZE));
    // "▶ WATCH AD", centred as one unit in (0, 82, 104, 24).
    const gap = 4.0;
    const unit_w = PLAY_PX + gap + this._watch_w;
    const x0 = (SIZE.x - unit_w) * 0.5;
    const cy = 82.0 + 12.0;
    UiIcon.paint(this, 'play', new Rect2(new Vector2(x0 - 1.0, cy - PLAY_PX * 0.5 - 1.0), new Vector2(PLAY_PX + 2.0, PLAY_PX + 2.0)), Color.WHITE);
    UiIcon.glyph(this, this.tr(WATCH_TEXT), new Vector2(x0 + PLAY_PX + gap + this._watch_w * 0.5, cy), this._watch_px, Color.WHITE, 4, UiKit.INK);
    const pill = new Rect2(10, 120, 84, 26);
    this.draw_style_box(this._sb_pill, pill);
    if (this._fill > 0.01) {
      const fw = maxf(pill.size.y, pill.size.x * this._fill);
      this.draw_style_box(this._sb_gold, new Rect2(pill.position, new Vector2(fw, pill.size.y)));
    }
    UiIcon.glyph(this, this._secs_text, pill.get_center(), 16.0, Color.WHITE, 4, new Color(0.2, 0.08, 0.05));
    if (ne(this._point_dir, Vector2.ZERO)) {
      this._draw_pointer(this._point_dir);
    }
  }

  /** A 16 px (base) marigold triangle on the edge of the bubble the ray toward
   *  the wall point leaves through, pointing along that ray (9 px deep, so it
   *  stays inside the 10 px screen margin). */
  _draw_pointer(d) {
    const half = SIZE.mul(0.5);
    const tx = absf(d.x) < 0.0001 ? INF : half.x / absf(d.x);
    const ty = absf(d.y) < 0.0001 ? INF : half.y / absf(d.y);
    const edge = half.add(d.mul(minf(tx, ty)));
    let out;
    if (tx < ty) {
      edge.x = d.x < 0.0 ? 0.0 : SIZE.x;
      edge.y = clampf(edge.y, 16.0, SIZE.y - 16.0);
      out = new Vector2(signf(d.x), 0.0);
    } else {
      edge.y = d.y < 0.0 ? 0.0 : SIZE.y;
      edge.x = clampf(edge.x, 16.0, SIZE.x - 16.0);
      out = new Vector2(0.0, signf(d.y));
    }
    const n = new Vector2(-out.y, out.x);
    const tip = edge.add(out.mul(9.0));
    this.draw_colored_polygon([tip, edge.add(n.mul(POINTER_PX * 0.5)), edge.sub(n.mul(POINTER_PX * 0.5))], UiKit.MARIGOLD);
  }

  _gui_input(event) {
    if (event instanceof InputEventMouseButton) {
      const mb = event;
      if (mb.pressed && mb.button_index === MOUSE_BUTTON_LEFT && this._showing) {
        this.accept_event();
        UiKit.ripple(this, true);
        this.tapped.emit();
      }
    }
  }
}
