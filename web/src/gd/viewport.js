// Root Viewport base. Owned by the 2D/input layer (canvas*.js, input.js), read by
// the 3D layer. The engine (engine.js) sets the window size each frame.
//
// Screen model (project.godot): base 720 x 1280, stretch mode canvas_items,
// aspect expand. The canvas (2D) coordinate space is the "visible rect":
//   scale = min(win_w / 720, win_h / 1280)
//   visible size = (win_w / scale, win_h / scale)   (one axis stays 720 or 1280)
// 3D renders at the full window resolution (times scaling_3d_scale).
//
// GUI state used by input.js lives here (mouse focus, hover hierarchy, touch
// focus, key focus) as on Godot's Viewport. push_input() runs Godot's order:
// _input on every node (last to first), the GUI, then _unhandled_input.
import { Node } from './node.js';
import { Vector2, Rect2 } from './math.js';
import { Transform2D } from './canvas_item.js';

export const BASE_W = 720;
export const BASE_H = 1280;

export class Viewport extends Node {
  static MSAA_DISABLED = 0; static MSAA_2X = 1; static MSAA_4X = 2; static MSAA_8X = 3;
  static RENDER_INFO_OBJECTS_IN_FRAME = 0; static RENDER_INFO_PRIMITIVES_IN_FRAME = 1;
  static RENDER_INFO_DRAW_CALLS_IN_FRAME = 2; static RENDER_INFO_MAX = 3;
  static RENDER_INFO_TYPE_VISIBLE = 0; static RENDER_INFO_TYPE_SHADOW = 1; static RENDER_INFO_TYPE_CANVAS = 2;
  static DEFAULT_CANVAS_ITEM_TEXTURE_FILTER_LINEAR = 1;
  constructor() {
    super();
    this.add_signals('size_changed', 'gui_focus_changed');
    this.is_viewport = true;
    this._win = new Vector2(BASE_W, BASE_H);     // window size in device pixels
    this._scale = 1;                               // canvas units -> device pixels
    this._visible = new Vector2(BASE_W, BASE_H);   // canvas units
    this._input_handled = false;
    this._camera3d = null;                         // set by Camera3D.make_current()
    this.msaa_3d = Viewport.MSAA_2X;
    this.msaa_2d = Viewport.MSAA_DISABLED;
    this.scaling_3d_scale = 1;
    this.transparent_bg = false;
    this.physics_object_picking = false;
    this.gui_disable_input = false;
    this.disable_3d = false;
    this.own_world_3d = false;
    this.snap_2d_transforms_to_pixel = false;
    this.snap_2d_vertices_to_pixel = false;
    this.gui_snap_controls_to_pixels = true;
    this.canvas_item_default_texture_filter = 1;
    this._canvas_xf = new Transform2D();
    this._global_canvas_xf = new Transform2D();
    this._mouse_pos = new Vector2();
    // GUI state (input.js)
    this._gui_mouse_focus = null;
    this._gui_mouse_focus_mask = 0;
    this._gui_mouse_over = null;
    this._gui_mouse_over_hierarchy = [];
    this._gui_touch_focus = new Map();
    this._gui_focus = null;
    this._gui_event_accepted = false;
    this._texture = null;
    this._render_info = null;      // engine hook: (type, info) -> int
  }
  /** Engine: window resized (device pixels). */
  _set_window_size(w, h) {
    // A window with no size yet (a tab or pane that loads hidden reports
    // 0 x 0) would give scale 0 and a visible size of 0 / 0 = NaN. Every
    // Control anchored to the viewport then keeps NaN offsets for good and
    // the whole UI is drawn nowhere (29 Nov 2026: the preview pane). Keep
    // the last good size until a real one arrives.
    if (!(w > 0) || !(h > 0)) return;
    const scale = Math.min(w / BASE_W, h / BASE_H);
    const vis = new Vector2(w / scale, h / scale);
    const changed = !this._visible.eq(vis) || !this._win.eq(new Vector2(w, h));
    this._win = new Vector2(w, h);
    this._scale = scale;
    this._visible = vis;
    if (changed) this.size_changed.emit();
  }
  get size() { return this._visible.copy(); }
  get_visible_rect() { return new Rect2(0, 0, this._visible.x, this._visible.y); }
  get_window_size_px() { return this._win.copy(); }
  get_canvas_scale() { return this._scale; }
  get_camera_3d() { return this._camera3d; }
  set_input_as_handled() { this._input_handled = true; }
  is_input_handled() { return this._input_handled; }

  // ---------------------------------------------------------------- canvas transforms
  /** Transform of the default canvas (layer 0). */
  get canvas_transform() { return this._canvas_xf.copy(); }
  set canvas_transform(t) { this._canvas_xf = t ? t.copy() : new Transform2D(); }
  get_canvas_transform() { return this._canvas_xf.copy(); }
  set_canvas_transform(t) { this.canvas_transform = t; }
  get global_canvas_transform() { return this._global_canvas_xf.copy(); }
  set global_canvas_transform(t) { this._global_canvas_xf = t ? t.copy() : new Transform2D(); }
  /** Stretch transform x global canvas transform: canvas units -> window pixels. */
  get_final_transform() {
    return new Transform2D(this._scale, 0, 0, this._scale, 0, 0).mul(this._global_canvas_xf);
  }
  get_stretch_transform() { return new Transform2D(this._scale, 0, 0, this._scale, 0, 0); }
  get_screen_transform() { return this.get_final_transform(); }
  is_snap_controls_to_pixels_enabled() { return this.gui_snap_controls_to_pixels; }

  // ---------------------------------------------------------------- mouse / GUI queries
  get_mouse_position() { return this._mouse_pos.copy(); }
  warp_mouse(_p) {}
  gui_get_hovered_control() { return this._gui_mouse_over; }
  gui_get_focus_owner() { return this._gui_focus; }
  gui_release_focus() { if (this._gui_focus && this._gui_focus.release_focus) this._gui_focus.release_focus(); }
  gui_is_dragging() { return false; }
  gui_is_drag_successful() { return false; }
  gui_cancel_drag() {}
  gui_get_drag_data() { return null; }
  /** A control left the tree: drop every GUI reference to it. */
  _gui_forget(c) {
    if (this._gui_mouse_focus === c) { this._gui_mouse_focus = null; this._gui_mouse_focus_mask = 0; }
    if (this._gui_mouse_over === c) this._gui_mouse_over = null;
    const h = this._gui_mouse_over_hierarchy;
    const i = h.indexOf(c);
    if (i >= 0) h.length = i;
    for (const [k, v] of this._gui_touch_focus) if (v === c) this._gui_touch_focus.delete(k);
    if (this._gui_focus === c) this._gui_focus = null;
  }
  /** Godot Viewport.push_input (input.js installs the implementation). */
  push_input(ev, in_local_coords = false) {
    if (Viewport._push_input_impl) Viewport._push_input_impl(this, ev, in_local_coords);
  }
  push_unhandled_input(ev) { this.push_input(ev); }

  // ---------------------------------------------------------------- misc
  get_texture() { return this._texture; }
  get_render_info(type, info) { return this._render_info ? this._render_info(type, info) : 0; }
  get_viewport_rid() { return this; }
  get_world_2d() { return null; }
  update_mouse_cursor_state() {}
  set_disable_input(v) { this.gui_disable_input = !!v; }
}
Viewport._push_input_impl = null;
