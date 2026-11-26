// Input events and their dispatch, as Godot 4.7 does it for this project
// (checked step by step against Godot: tests/ref/ui_ref.json "input").
//
// Browser -> engine: push_browser_event(domEvent) converts pointer / wheel /
// key events into Godot events in canvas units and queues them; flush_input()
// (once per frame, before the tree iterates) runs Input's emulation and the
// viewport dispatch, like Input::flush_buffered_events:
//   * pointerType mouse -> InputEventMouseButton / MouseMotion, plus a
//     ScreenTouch / ScreenDrag (index 0) dispatched FIRST
//     (input_devices/pointing/emulate_touch_from_mouse = true);
//   * touch / pen -> ScreenTouch / ScreenDrag with stable indices (first
//     finger 0, second 1 ...), plus a MouseButton / MouseMotion for the finger
//     that owns the emulated mouse, dispatched FIRST (emulate_mouse_from_touch);
//   * wheel -> MouseButton WHEEL_* pressed + released, factor 1 (Godot web);
//   * consecutive mouse motions in one frame are merged (use_accumulated_input).
// Viewport.push_input: hover update (mouse events only), _input on every node
// from last to first in tree order, the GUI (top-most control under the
// pointer, mouse_filter STOP / PASS / IGNORE, _gui_input + gui_input signal,
// press capture), then _unhandled_input.
import { Resource } from './object.js';
import { Vector2 } from './math.js';
import { SceneTree } from './node.js';
import { Viewport } from './viewport.js';
import { Transform2D } from './canvas_item.js';
import { gui_roots } from './canvas_control.js';
import { Input } from './platform.js';

export const MOUSE_BUTTON_NONE = 0, MOUSE_BUTTON_LEFT = 1, MOUSE_BUTTON_RIGHT = 2, MOUSE_BUTTON_MIDDLE = 3,
  MOUSE_BUTTON_WHEEL_UP = 4, MOUSE_BUTTON_WHEEL_DOWN = 5, MOUSE_BUTTON_WHEEL_LEFT = 6, MOUSE_BUTTON_WHEEL_RIGHT = 7,
  MOUSE_BUTTON_XBUTTON1 = 8, MOUSE_BUTTON_XBUTTON2 = 9;
export const MOUSE_BUTTON_MASK_LEFT = 1, MOUSE_BUTTON_MASK_RIGHT = 2, MOUSE_BUTTON_MASK_MIDDLE = 4,
  MOUSE_BUTTON_MASK_MB_XBUTTON1 = 128, MOUSE_BUTTON_MASK_MB_XBUTTON2 = 256;
export const KEY_NONE = 0, KEY_SPECIAL = 4194304, KEY_ESCAPE = 4194305, KEY_TAB = 4194306, KEY_BACKSPACE = 4194308,
  KEY_ENTER = 4194309, KEY_KP_ENTER = 4194310, KEY_DELETE = 4194312, KEY_HOME = 4194317, KEY_END = 4194318,
  KEY_LEFT = 4194319, KEY_UP = 4194320, KEY_RIGHT = 4194321, KEY_DOWN = 4194322, KEY_PAGEUP = 4194323,
  KEY_PAGEDOWN = 4194324, KEY_SHIFT = 4194325, KEY_CTRL = 4194326, KEY_META = 4194327, KEY_ALT = 4194328,
  KEY_BACK = 4194376, KEY_F1 = 4194332, KEY_SPACE = 32;
const DEVICE_ID_EMULATION = -1;
const MIN_REF_FRAME = 0.1, MAX_REF_FRAME = 3.0;

/** Control.CURSOR_* -> CSS cursor. */
export const CURSOR_CSS = ['default', 'text', 'pointer', 'crosshair', 'wait', 'progress', 'grabbing', 'grab',
  'not-allowed', 'ns-resize', 'ew-resize', 'nesw-resize', 'nwse-resize', 'move', 'row-resize', 'col-resize', 'help'];

const vcopy = (v) => new Vector2(v ? v.x : 0, v ? v.y : 0);

// ------------------------------------------------------------------ event classes
export class InputEvent extends Resource {
  static DEVICE_ID_EMULATION = -1;
  static DEVICE_ID_KEYBOARD = 16;
  static DEVICE_ID_MOUSE = 32;
  constructor() { super(); this.device = 0; this._gd_type = ''; }
  is_pressed() { return false; }
  is_released() { return !this.is_pressed() && !this.is_echo(); }
  is_echo() { return false; }
  is_canceled() { return !!this.canceled; }
  is_action(_a, _exact = false) { return InputEvent.action_matcher ? InputEvent.action_matcher(this, _a, 'is') : false; }
  is_action_pressed(_a, _echo = false, _exact = false) { return InputEvent.action_matcher ? InputEvent.action_matcher(this, _a, 'pressed') : false; }
  is_action_released(_a, _exact = false) { return InputEvent.action_matcher ? InputEvent.action_matcher(this, _a, 'released') : false; }
  is_action_type() { return false; }
  get_action_strength() { return 0; }
  accumulate(_e) { return false; }
  as_text() { return this.get_class(); }
  is_match(_e) { return false; }
  /** A copy transformed by `t` (positions; relative / velocity by the basis). */
  xformed_by(t, local_ofs = Vector2.ZERO) {
    const e = this._clone();
    if (this._position) e._position = t.xform(this._position.add(local_ofs));
    if (this._relative) e._relative = t.basis_xform(this._relative);
    if (this._velocity) e._velocity = t.basis_xform(this._velocity);
    if (this._delta) e._delta = t.basis_xform(this._delta);
    return e;
  }
  _clone() {
    const e = Object.create(Object.getPrototypeOf(this));
    for (const k of Object.keys(this)) {
      const v = this[k];
      e[k] = v instanceof Vector2 ? v.copy() : v;
    }
    return e;
  }
  duplicate() { return this._clone(); }
  toString() { return this.as_text(); }
}
/** Platform hook: (event, action, kind) -> bool for is_action_* (InputMap lives in the platform layer). */
InputEvent.action_matcher = null;

export class InputEventFromWindow extends InputEvent {
  constructor() { super(); this.window_id = 0; }
}
export class InputEventWithModifiers extends InputEventFromWindow {
  constructor() {
    super();
    this.shift_pressed = false; this.ctrl_pressed = false; this.alt_pressed = false; this.meta_pressed = false;
    this.command_or_control_autoremap = false;
  }
  is_command_or_control_pressed() { return this.ctrl_pressed || this.meta_pressed; }
  get_modifiers_mask() { return (this.shift_pressed ? 1 << 25 : 0) | (this.alt_pressed ? 1 << 26 : 0) | (this.meta_pressed ? 1 << 27 : 0) | (this.ctrl_pressed ? 1 << 28 : 0); }
}
export class InputEventMouse extends InputEventWithModifiers {
  constructor() { super(); this.button_mask = 0; this._position = new Vector2(); this._global_position = new Vector2(); }
  get position() { return this._position.copy(); }
  set position(v) { this._position = vcopy(v); }
  get global_position() { return this._global_position.copy(); }
  set global_position(v) { this._global_position = vcopy(v); }
  get_position() { return this.position; }
  get_global_position() { return this.global_position; }
}
export class InputEventMouseButton extends InputEventMouse {
  constructor() {
    super();
    this._gd_type = 'mb';
    this.factor = 1;
    this.button_index = 0;
    this.canceled = false;
    this.pressed = false;
    this.double_click = false;
  }
  is_pressed() { return this.pressed; }
  as_text() { return `InputEventMouseButton: button_index=${this.button_index}, pressed=${this.pressed}, position=${this._position}`; }
}
export class InputEventMouseMotion extends InputEventMouse {
  constructor() {
    super();
    this._gd_type = 'mm';
    this.tilt = new Vector2(); this.pressure = 0; this.pen_inverted = false;
    this._relative = new Vector2(); this._screen_relative = new Vector2();
    this._velocity = new Vector2(); this._screen_velocity = new Vector2();
  }
  get relative() { return this._relative.copy(); }
  set relative(v) { this._relative = vcopy(v); }
  get screen_relative() { return this._screen_relative.copy(); }
  set screen_relative(v) { this._screen_relative = vcopy(v); }
  get velocity() { return this._velocity.copy(); }
  set velocity(v) { this._velocity = vcopy(v); }
  get screen_velocity() { return this._screen_velocity.copy(); }
  set screen_velocity(v) { this._screen_velocity = vcopy(v); }
  accumulate(e) {
    if (!(e instanceof InputEventMouseMotion) || e._emulated || this._emulated) return false;
    if (e.button_mask !== this.button_mask || e.shift_pressed !== this.shift_pressed || e.ctrl_pressed !== this.ctrl_pressed ||
      e.alt_pressed !== this.alt_pressed || e.meta_pressed !== this.meta_pressed) return false;
    this._position = e._position.copy();
    this._global_position = e._global_position.copy();
    this._relative = this._relative.add(e._relative);
    this._screen_relative = this._screen_relative.add(e._screen_relative);
    this._velocity = e._velocity.copy();
    return true;
  }
  as_text() { return `InputEventMouseMotion: position=${this._position}, relative=${this._relative}`; }
}
export class InputEventScreenTouch extends InputEventFromWindow {
  constructor() {
    super();
    this._gd_type = 'st';
    this.index = 0; this._position = new Vector2(); this.canceled = false; this.pressed = false; this.double_tap = false;
  }
  get position() { return this._position.copy(); }
  set position(v) { this._position = vcopy(v); }
  is_pressed() { return this.pressed; }
  as_text() { return `InputEventScreenTouch: index=${this.index}, pressed=${this.pressed}, position=${this._position}`; }
}
export class InputEventScreenDrag extends InputEventFromWindow {
  constructor() {
    super();
    this._gd_type = 'sd';
    this.index = 0; this.tilt = new Vector2(); this.pressure = 0; this.pen_inverted = false;
    this._position = new Vector2(); this._relative = new Vector2(); this._screen_relative = new Vector2();
    this._velocity = new Vector2(); this._screen_velocity = new Vector2();
  }
  get position() { return this._position.copy(); }
  set position(v) { this._position = vcopy(v); }
  get relative() { return this._relative.copy(); }
  set relative(v) { this._relative = vcopy(v); }
  get screen_relative() { return this._screen_relative.copy(); }
  set screen_relative(v) { this._screen_relative = vcopy(v); }
  get velocity() { return this._velocity.copy(); }
  set velocity(v) { this._velocity = vcopy(v); }
  get screen_velocity() { return this._screen_velocity.copy(); }
  set screen_velocity(v) { this._screen_velocity = vcopy(v); }
  as_text() { return `InputEventScreenDrag: index=${this.index}, position=${this._position}, relative=${this._relative}`; }
}
export class InputEventGesture extends InputEventWithModifiers {
  constructor() { super(); this._position = new Vector2(); }
  get position() { return this._position.copy(); }
  set position(v) { this._position = vcopy(v); }
}
export class InputEventMagnifyGesture extends InputEventGesture {
  constructor() { super(); this._gd_type = 'mag'; this.factor = 1; }
}
export class InputEventPanGesture extends InputEventGesture {
  constructor() { super(); this._gd_type = 'pan'; this._delta = new Vector2(); }
  get delta() { return this._delta.copy(); }
  set delta(v) { this._delta = vcopy(v); }
}
export class InputEventKey extends InputEventWithModifiers {
  constructor() {
    super();
    this._gd_type = 'key';
    this.pressed = false; this.keycode = 0; this.physical_keycode = 0; this.key_label = 0; this.unicode = 0;
    this.echo = false; this.location = 0;
  }
  is_pressed() { return this.pressed; }
  is_echo() { return this.echo; }
  get_keycode_with_modifiers() { return this.keycode | this.get_modifiers_mask(); }
  get_physical_keycode_with_modifiers() { return this.physical_keycode | this.get_modifiers_mask(); }
  as_text_keycode() { return String.fromCharCode(this.keycode); }
}
export class InputEventAction extends InputEvent {
  constructor() { super(); this._gd_type = 'action'; this.action = ''; this.pressed = false; this.strength = 1; this.event_index = -1; }
  is_pressed() { return this.pressed; }
  is_action(a) { return a === this.action; }
  is_action_pressed(a) { return a === this.action && this.pressed; }
  is_action_released(a) { return a === this.action && !this.pressed; }
}

// ------------------------------------------------------------------ Input state (Input singleton data)
class VelocityTrack {
  constructor() { this.reset(); }
  reset() { this.last = now_s(); this.velocity = new Vector2(); this.accum = new Vector2(); this.accum_t = 0; }
  update(d) {
    const t = now_s();
    const dt = t - this.last;
    this.last = t;
    if (dt > MAX_REF_FRAME) { this.velocity = new Vector2(); this.accum = d.copy(); this.accum_t = 0; return; }
    this.accum = this.accum.add(d);
    this.accum_t += dt;
    if (this.accum_t < MIN_REF_FRAME) return;
    this.velocity = this.accum.div(this.accum_t);
    this.accum = new Vector2();
    this.accum_t = 0;
  }
}
function now_s() {
  if (typeof input_state !== 'undefined' && input_state && input_state.clock) return input_state.clock();
  return (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
}

/** Mouse / touch state the platform's Input singleton reads. */
export const input_state = {
  emulate_touch_from_mouse: true,       // project setting
  emulate_mouse_from_touch: true,       // Godot default
  use_accumulated_input: true,
  mouse_pos: new Vector2(),
  button_mask: 0,
  mouse_from_touch_index: -1,
  touches: new Map(),                   // index -> Vector2
  mouse_velocity: null,
  touch_velocity: new Map(),
  clock: null,                          // tests: () => seconds
  canvas: null,                         // the #ui canvas (cursor shapes, coordinates)
  cursor: 'default',
};
input_state.mouse_velocity = new VelocityTrack();

// ------------------------------------------------------------------ queue / emulation (Input::parse_input_event)
const _queue = [];
/** Godot's Input.parse_input_event: buffered until flush_input() (frame start). */
export function parse_input_event(ev) {
  if (input_state.use_accumulated_input && _queue.length && _queue[_queue.length - 1].accumulate(ev)) return;
  _queue.push(ev);
}
/** Delivers every queued event (engine.js: once per frame, before tree.iteration). */
export function flush_input() {
  const list = _queue.splice(0);
  for (const ev of list) _parse_impl(ev, !!ev._emulated);
}
/** Tests: parse and deliver at once. */
export function inject_event(ev) { parse_input_event(ev); flush_input(); }

function _dispatch(ev) {
  const tree = SceneTree.instance;
  if (!tree || !tree.root) return;
  tree.root.push_input(ev);
}

function _parse_impl(ev, emulated) {
  const S = input_state;
  if (Input && Input._note_event) { try { Input._note_event(ev); } catch (_) {} }
  const t = ev._gd_type;
  if (t === 'mb') {
    const bit = 1 << (ev.button_index - 1);
    if (ev.pressed) S.button_mask |= bit; else S.button_mask &= ~bit;
    S.mouse_pos = ev._global_position.copy();
    if (S.emulate_touch_from_mouse && !emulated && ev.button_index === MOUSE_BUTTON_LEFT) {
      const st = new InputEventScreenTouch();
      st.pressed = ev.pressed;
      st.canceled = ev.canceled;
      st.position = ev._position;
      st.double_tap = ev.double_click;
      st.device = DEVICE_ID_EMULATION;
      _dispatch(st);
    }
  } else if (t === 'mm') {
    S.mouse_pos = ev._global_position.copy();
    S.mouse_velocity.update(ev._relative);
    if (S.emulate_touch_from_mouse && !emulated && (ev.button_mask & MOUSE_BUTTON_MASK_LEFT)) {
      const sd = new InputEventScreenDrag();
      sd.position = ev._global_position;
      sd.relative = ev._relative;
      sd.screen_relative = ev._screen_relative;
      sd.velocity = S.mouse_velocity.velocity;
      sd.device = DEVICE_ID_EMULATION;
      _dispatch(sd);
    }
  } else if (t === 'st') {
    if (ev.pressed) {
      const tr = new VelocityTrack();
      S.touch_velocity.set(ev.index, tr);
      S.touches.set(ev.index, ev._position.copy());
    } else {
      S.touch_velocity.delete(ev.index);
      S.touches.delete(ev.index);
    }
    if (S.emulate_mouse_from_touch) {
      let translate = false;
      if (ev.pressed) { if (S.mouse_from_touch_index === -1) { translate = true; S.mouse_from_touch_index = ev.index; } }
      else if (ev.index === S.mouse_from_touch_index) { translate = true; S.mouse_from_touch_index = -1; }
      if (translate) {
        const mb = new InputEventMouseButton();
        mb.device = DEVICE_ID_EMULATION;
        mb.position = ev._position;
        mb.global_position = ev._position;
        mb.pressed = ev.pressed;
        mb.canceled = ev.canceled;
        mb.button_index = MOUSE_BUTTON_LEFT;
        mb.double_click = ev.double_tap;
        mb.button_mask = ev.pressed ? (S.button_mask | 1) : (S.button_mask & ~1);
        mb._emulated = true;
        _parse_impl(mb, true);
      }
    }
  } else if (t === 'sd') {
    let tr = S.touch_velocity.get(ev.index);
    if (!tr) { tr = new VelocityTrack(); S.touch_velocity.set(ev.index, tr); }
    tr.update(ev._relative);
    ev._velocity = tr.velocity.copy();
    S.touches.set(ev.index, ev._position.copy());
    if (S.emulate_mouse_from_touch && ev.index === S.mouse_from_touch_index) {
      const mm = new InputEventMouseMotion();
      mm.device = DEVICE_ID_EMULATION;
      mm.position = ev._position;
      mm.global_position = ev._position;
      mm.relative = ev._relative;
      mm.screen_relative = ev._screen_relative;
      mm.velocity = ev._velocity;
      mm.button_mask = S.button_mask;
      mm._emulated = true;
      _parse_impl(mm, true);
    }
  }
  _dispatch(ev);
}

// ------------------------------------------------------------------ viewport dispatch
function call_input(vp, method, flag, ev) {
  const list = [];
  const walk = (n) => {
    if (n[flag] && n !== vp) list.push(n);
    for (const c of n._children) if (!c.is_viewport) walk(c);
  };
  walk(vp);
  for (let i = list.length - 1; i >= 0; i--) {
    if (vp._input_handled) break;
    const n = list[i];
    if (n._freed || !n._tree || !n[flag] || typeof n[method] !== 'function' || !n.can_process()) continue;
    try { n[method](ev); } catch (e) { console.error(e); }
  }
}

/** Viewport.push_input in Godot's order. */
export function push_input(vp, ev) {
  vp._input_handled = false;
  vp._gui_event_accepted = false;
  const t = ev._gd_type;
  if (t === 'mb' || t === 'mm') {
    vp._mouse_pos = ev._position.copy();
    if (!vp.gui_disable_input) update_mouse_over(vp, ev._position);
  }
  call_input(vp, '_input', '_inp', ev);
  if (!vp._input_handled) {
    if (!vp.gui_disable_input) gui_input_event(vp, ev);
  } else gui_cleanup(vp, ev);
  if (!vp._input_handled) call_input(vp, '_unhandled_input', '_uinp', ev);
}
Viewport._push_input_impl = (vp, ev) => push_input(vp, ev);
// Input.parse_input_event (platform.js) feeds this queue, like Godot's buffered input.
// Game code (Input.parse_input_event) passes WINDOW pixels, as in Godot; the root
// viewport makes them local with its final transform's inverse (Viewport::push_input
// -> _make_input_local). Browser events are translated straight to canvas units.
function from_window(ev) {
  const tree = SceneTree.instance;
  if (!tree || !tree.root || typeof ev.xformed_by !== 'function') return ev;
  return ev.xformed_by(tree.root.get_final_transform().affine_inverse());
}
if (Input && typeof Input._set_parse_hook === 'function') Input._set_parse_hook((ev) => parse_input_event(from_window(ev)));

function gui_cleanup(vp, ev) {
  if (ev._gd_type === 'mb' && !ev.pressed) {
    vp._gui_mouse_focus_mask &= ~(1 << (ev.button_index - 1));
    if (!vp._gui_mouse_focus_mask) vp._gui_mouse_focus = null;
  }
}

/** GUI roots of `vp`, top-most first (canvas layer, then tree order). */
function sorted_roots(vp) {
  const arr = [];
  for (const c of gui_roots) {
    if (c._freed || !c._tree) continue;
    let layer = 0, owner = null;
    for (let p = c._parent; p; p = p._parent) {
      if (p.is_canvas_layer && owner === null && layer === 0) { layer = p._layer; owner = p; }
      if (p.is_viewport) { if (p !== vp) layer = null; break; }
    }
    if (layer === null) continue;
    arr.push({ c, layer, key: tree_key(c) });
  }
  arr.sort((a, b) => (b.layer - a.layer) || cmp_keys(b.key, a.key));
  return arr.map(e => e.c);
}
function tree_key(n) {
  const k = [];
  for (let c = n; c._parent; c = c._parent) { k.push(c._parent._children.indexOf(c)); if (c._parent.is_viewport) break; }
  return k.reverse();
}
function cmp_keys(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

function find_at(node, g, xf) {
  if (!node._visible) return null;
  const m = xf.mul(node.get_transform());
  if (m.basis_determinant() === 0) return null;
  const c = node.is_control ? node : null;
  if (!c || !c._clip_contents || c.has_point(m.affine_inverse().xform(g))) {
    for (let i = node._children.length - 1; i >= 0; i--) {
      const ch = node._children[i];
      if (!ch.is_canvas_item || ch._top_level) continue;
      const r = find_at(ch, g, m);
      if (r) return r;
    }
  }
  if (!c || c._mouse_filter === 2) return null;
  if (!c.has_point(m.affine_inverse().xform(g))) return null;
  return c;
}
/** The top-most control under `pos` that takes mouse events (Viewport::gui_find_control). */
export function gui_find_control(vp, pos) {
  for (const r of sorted_roots(vp)) {
    if (!r.is_visible_in_tree()) continue;
    const pi = r.get_parent_item();
    const xf = pi ? pi.get_global_transform_with_canvas() : r.get_canvas_transform();
    const hit = find_at(r, pos, xf);
    if (hit) return hit;
  }
  return null;
}

function localize(ctl, ev) {
  const inv = ctl.get_global_transform_with_canvas().affine_inverse();
  const e = ev._clone();
  if (ev._position) e._position = inv.xform(ev._position);
  if (ev._relative) e._relative = inv.basis_xform(ev._relative);
  if (ev._velocity) e._velocity = inv.basis_xform(ev._velocity);
  if (ev._delta) e._delta = inv.basis_xform(ev._delta);
  if (ev._global_position) e._global_position = ev._position.copy();
  return e;
}

/** Viewport::_gui_call_input: up the parents while PASS; true when stopped. */
function gui_call_input(vp, ctl, ev) {
  const t = ev._gd_type;
  const pointer = t === 'mb' || t === 'mm' || t === 'st' || t === 'sd' || t === 'mag' || t === 'pan';
  const scroll = t === 'mb' && ev.button_index >= 4 && ev.button_index <= 7;
  let ci = ctl, e = ev, stopped = false;
  while (ci) {
    if (ci.is_control) {
      if (ci._mouse_filter !== 2) ci._call_gui_input(e);
      if (!ci._tree || ci._top_level) break;
      if (vp._gui_event_accepted) { stopped = true; break; }
      if (ci._mouse_filter === 0 && pointer && !(scroll && ci.mouse_force_pass_scroll_events)) { stopped = true; break; }
    }
    if (vp._input_handled) break;
    if (ci._top_level) break;
    e = e.xformed_by(ci.get_transform());
    ci = ci.get_parent_item();
  }
  return stopped;
}

function gui_input_event(vp, ev) {
  const t = ev._gd_type;
  if (t === 'mb') {
    const pos = ev._position;
    const bit = 1 << (ev.button_index - 1);
    if (ev.pressed) {
      if (vp._gui_mouse_focus_mask && !(vp._gui_mouse_focus_mask & bit)) {
        vp._gui_mouse_focus_mask |= bit;
      } else {
        const f = gui_find_control(vp, pos);
        vp._gui_mouse_focus = f;
        if (!f) { vp._gui_mouse_focus_mask = 0; return; }
        vp._gui_mouse_focus_mask |= bit;
      }
      const f = vp._gui_mouse_focus;
      if (!f) return;
      if (ev.button_index === MOUSE_BUTTON_LEFT) {
        if (f.focus_mode === 1 || f.focus_mode === 2) f.grab_focus();
        else if (vp._gui_focus && vp._gui_focus !== f && vp._gui_focus.release_focus) vp._gui_focus.release_focus();
      }
      const stopped = f.can_process() && gui_call_input(vp, f, localize(f, ev));
      if (stopped) vp.set_input_as_handled();
    } else {
      const f = vp._gui_mouse_focus;
      if (!f) return;
      vp._gui_mouse_focus_mask &= ~bit;
      if (!vp._gui_mouse_focus_mask) vp._gui_mouse_focus = null;
      const stopped = f._tree && f.can_process() && gui_call_input(vp, f, localize(f, ev));
      if (stopped) vp.set_input_as_handled();
    }
    return;
  }
  if (t === 'mm') {
    const over = vp._gui_mouse_focus || gui_find_control(vp, ev._position);
    update_cursor(over, ev._position);
    if (!over) return;
    const stopped = over.can_process() && gui_call_input(vp, over, localize(over, ev));
    if (stopped) vp.set_input_as_handled();
    return;
  }
  if (t === 'st') {
    if (ev.pressed) {
      const over = gui_find_control(vp, ev._position);
      if (!over) return;
      vp._gui_touch_focus.set(ev.index, over);
      if (over.can_process()) {
        const stopped = gui_call_input(vp, over, localize(over, ev));
        if (stopped) vp.set_input_as_handled();
      }
    } else {
      const over = vp._gui_touch_focus.get(ev.index);
      vp._gui_touch_focus.delete(ev.index);
      if (over && over._tree && over.can_process()) {
        const stopped = gui_call_input(vp, over, localize(over, ev));
        if (stopped) vp.set_input_as_handled();
      }
    }
    return;
  }
  if (t === 'sd') {
    let over = vp._gui_touch_focus.get(ev.index);
    if (over && !over._tree) over = null;
    if (!over) over = gui_find_control(vp, ev._position);
    if (!over) return;
    if (over.can_process()) {
      const stopped = gui_call_input(vp, over, localize(over, ev));
      if (stopped) vp.set_input_as_handled();
    }
    return;
  }
  if (t === 'mag' || t === 'pan') {
    const over = gui_find_control(vp, ev._position);
    if (!over) return;
    if (over.can_process()) {
      const stopped = gui_call_input(vp, over, localize(over, ev));
      if (stopped) vp.set_input_as_handled();
    }
    return;
  }
  if (t === 'key') {
    const f = vp._gui_focus;
    if (f && f._tree && f.can_process()) {
      f._call_gui_input(ev);
      if (vp._gui_event_accepted) vp.set_input_as_handled();
    }
  }
}

// ------------------------------------------------------------------ hover (mouse_entered / mouse_exited)
const NOTIF_MOUSE_ENTER = 41, NOTIF_MOUSE_EXIT = 42, NOTIF_MOUSE_ENTER_SELF = 60, NOTIF_MOUSE_EXIT_SELF = 61;
function drop_mouse_over(vp, common) {
  const mo = vp._gui_mouse_over;
  vp._gui_mouse_over = null;
  if (mo && mo._tree) mo._send_notification(NOTIF_MOUSE_EXIT_SELF);
  const h = vp._gui_mouse_over_hierarchy;
  const idx = common ? h.indexOf(common) : -1;
  for (let i = h.length - 1; i > idx; i--) {
    const c = h[i];
    h.length = i;
    if (c && c._tree && !c._freed) c._mouse_notify(NOTIF_MOUSE_EXIT);
  }
  h.length = Math.max(0, idx + 1);
}
/** Viewport::_update_mouse_over. */
export function update_mouse_over(vp, pos) {
  const over = gui_find_control(vp, pos);
  const h = vp._gui_mouse_over_hierarchy;
  if (over === vp._gui_mouse_over && (over || !h.length)) return;
  let common = null;
  const anc = [];
  if (over) {
    let a = over;
    while (a) {
      if (a.is_control) {
        if (a._mouse_filter !== 2) {
          if (h.includes(a)) { common = a; break; }
          anc.push(a);
        }
        if (a._mouse_filter === 0) break;
      }
      if (a._top_level) break;
      a = a.get_parent_item();
    }
  }
  if (vp._gui_mouse_over || h.length) drop_mouse_over(vp, common);
  if (over) {
    vp._gui_mouse_over = over;
    for (let i = anc.length - 1; i >= 0; i--) {
      h.push(anc[i]);
      anc[i]._mouse_notify(NOTIF_MOUSE_ENTER);
    }
    if (vp._gui_mouse_over === over) over._send_notification(NOTIF_MOUSE_ENTER_SELF);
  }
}
/** The pointer left the window. */
export function mouse_left_window(vp) {
  if (vp._gui_mouse_over || vp._gui_mouse_over_hierarchy.length) drop_mouse_over(vp, null);
}

function update_cursor(over, pos) {
  let shape = 0;
  let c = over;
  let cpos = over ? over.get_global_transform_with_canvas().affine_inverse().xform(pos) : null;
  while (c) {
    shape = c.get_cursor_shape(cpos);
    cpos = c.get_transform().xform(cpos);
    if (shape !== 0) break;
    if (c._mouse_filter === 0) break;
    if (c._top_level) break;
    c = c.get_parent_control();
  }
  const css = CURSOR_CSS[shape] || 'default';
  if (css !== input_state.cursor) {
    input_state.cursor = css;
    if (input_state.canvas && input_state.canvas.style) input_state.canvas.style.cursor = css;
  }
}

// ------------------------------------------------------------------ browser events
const _touch_ids = new Map();   // pointerId -> touch index
const _last_tap = { t: -1, x: 0, y: 0 };
let _rect = null, _rect_frame = -1;
function to_canvas(e) {
  const tree = SceneTree.instance;
  const vp = tree && tree.root;
  const cv = input_state.canvas || e.currentTarget || e.target;
  let r = null;
  if (cv && cv.getBoundingClientRect) {
    const f = tree ? tree._frames : 0;
    if (!_rect || _rect_frame !== f || _rect._cv !== cv) { _rect = cv.getBoundingClientRect(); _rect._cv = cv; _rect_frame = f; }
    r = _rect;
  }
  const lx = e.clientX - (r ? r.left : 0), ly = e.clientY - (r ? r.top : 0);
  if (!vp || !r || !r.width) return new Vector2(lx, ly);
  const dpr = vp._win.x / r.width;
  return new Vector2(lx * dpr / vp._scale, ly * dpr / vp._scale);
}
const BTN = [MOUSE_BUTTON_LEFT, MOUSE_BUTTON_MIDDLE, MOUSE_BUTTON_RIGHT, MOUSE_BUTTON_XBUTTON1, MOUSE_BUTTON_XBUTTON2];
function mods(dst, e) {
  dst.shift_pressed = !!e.shiftKey; dst.ctrl_pressed = !!e.ctrlKey; dst.alt_pressed = !!e.altKey; dst.meta_pressed = !!e.metaKey;
}
function key_code(e) {
  const map = { Escape: KEY_ESCAPE, Tab: KEY_TAB, Backspace: KEY_BACKSPACE, Enter: KEY_ENTER, Delete: KEY_DELETE,
    Home: KEY_HOME, End: KEY_END, ArrowLeft: KEY_LEFT, ArrowUp: KEY_UP, ArrowRight: KEY_RIGHT, ArrowDown: KEY_DOWN,
    PageUp: KEY_PAGEUP, PageDown: KEY_PAGEDOWN, Shift: KEY_SHIFT, Control: KEY_CTRL, Meta: KEY_META, Alt: KEY_ALT, ' ': KEY_SPACE };
  if (map[e.key] !== undefined) return map[e.key];
  if (/^F([1-9]|1[0-2])$/.test(e.key)) return KEY_F1 + parseInt(e.key.slice(1), 10) - 1;
  if (e.key && e.key.length === 1) return e.key.toUpperCase().codePointAt(0);
  return 0;
}

/** engine.js: hand every DOM pointer / wheel / key event of the #ui canvas here. */
export function push_browser_event(e) {
  const type = e.type;
  if (type === 'pointerdown' || type === 'pointerup' || type === 'pointercancel' || type === 'pointermove') {
    const touch = e.pointerType === 'touch' || e.pointerType === 'pen';
    const pos = to_canvas(e);
    if (e.cancelable && type !== 'pointermove') e.preventDefault?.();
    if (touch) {
      if (type === 'pointerdown') {
        let idx = 0;
        const used = new Set(_touch_ids.values());
        while (used.has(idx)) idx++;
        _touch_ids.set(e.pointerId, idx);
        try { e.target?.setPointerCapture?.(e.pointerId); } catch (_) {}
        const st = new InputEventScreenTouch();
        st.index = idx; st.pressed = true; st.position = pos;
        const t = now_s();
        st.double_tap = idx === 0 && t - _last_tap.t < 0.3 && Math.hypot(pos.x - _last_tap.x, pos.y - _last_tap.y) < 30;
        if (idx === 0) { _last_tap.t = t; _last_tap.x = pos.x; _last_tap.y = pos.y; }
        _pending_pos.set(idx, pos.copy());
        parse_input_event(st);
      } else if (type === 'pointermove') {
        const idx = _touch_ids.get(e.pointerId);
        if (idx === undefined) return;
        const prev = _pending_pos.get(idx) || input_state.touches.get(idx) || pos;
        const sd = new InputEventScreenDrag();
        sd.index = idx; sd.position = pos; sd.relative = pos.sub(prev); sd.screen_relative = sd._relative;
        sd.pressure = e.pressure || 0;
        _pending_pos.set(idx, pos.copy());
        parse_input_event(sd);
      } else {
        const idx = _touch_ids.get(e.pointerId);
        if (idx === undefined) return;
        _touch_ids.delete(e.pointerId);
        _pending_pos.delete(idx);
        const st = new InputEventScreenTouch();
        st.index = idx; st.pressed = false; st.canceled = type === 'pointercancel'; st.position = pos;
        parse_input_event(st);
      }
      return;
    }
    // mouse
    if (type === 'pointermove') {
      const prev = _last_mouse || pos;
      const mm = new InputEventMouseMotion();
      mm.position = pos; mm.global_position = pos;
      mm.relative = pos.sub(prev); mm.screen_relative = mm._relative;
      mm.button_mask = mouse_mask_of(e);
      mods(mm, e);
      _last_mouse = pos.copy();
      parse_input_event(mm);
      return;
    }
    const bi = BTN[e.button] || MOUSE_BUTTON_LEFT;
    const mb = new InputEventMouseButton();
    mb.position = pos; mb.global_position = pos;
    mb.button_index = bi;
    mb.pressed = type === 'pointerdown';
    mb.canceled = type === 'pointercancel';
    mb.double_click = mb.pressed && e.detail === 2;
    mb.button_mask = mouse_mask_of(e);
    mods(mb, e);
    _last_mouse = pos.copy();
    if (type === 'pointerdown') { try { e.target?.setPointerCapture?.(e.pointerId); } catch (_) {} }
    parse_input_event(mb);
    return;
  }
  if (type === 'wheel') {
    e.preventDefault?.();
    const pos = to_canvas(e);
    let bi = 0;
    if (e.deltaY < 0) bi = MOUSE_BUTTON_WHEEL_UP;
    else if (e.deltaY > 0) bi = MOUSE_BUTTON_WHEEL_DOWN;
    else if (e.deltaX > 0) bi = MOUSE_BUTTON_WHEEL_LEFT;
    else if (e.deltaX < 0) bi = MOUSE_BUTTON_WHEEL_RIGHT;
    if (!bi) return;
    for (const pressed of [true, false]) {
      const mb = new InputEventMouseButton();
      mb.position = pos; mb.global_position = pos;
      mb.button_index = bi; mb.pressed = pressed; mb.factor = 1;
      mb.button_mask = pressed ? (input_state.button_mask | (1 << (bi - 1))) : input_state.button_mask;
      mods(mb, e);
      parse_input_event(mb);
    }
    return;
  }
  if (type === 'pointerleave' || type === 'mouseleave') {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const tree = SceneTree.instance;
    if (tree && tree.root) mouse_left_window(tree.root);
    return;
  }
  if (type === 'keydown' || type === 'keyup') {
    const k = new InputEventKey();
    k.pressed = type === 'keydown';
    k.echo = !!e.repeat;
    k.keycode = key_code(e);
    k.physical_keycode = k.keycode;
    k.key_label = k.keycode;
    k.unicode = e.key && [...e.key].length === 1 ? e.key.codePointAt(0) : 0;
    mods(k, e);
    parse_input_event(k);
  }
}
const _pending_pos = new Map();
let _last_mouse = null;
function mouse_mask_of(e) {
  const b = e.buttons | 0;
  return ((b & 1) ? 1 : 0) | ((b & 2) ? 2 : 0) | ((b & 4) ? 4 : 0) | ((b & 8) ? 128 : 0) | ((b & 16) ? 256 : 0);
}

/** Convenience for engine.js: listens on the #ui canvas and feeds push_browser_event. */
export function attach_input(canvas) {
  input_state.canvas = canvas;
  if (canvas.style) { canvas.style.touchAction = 'none'; canvas.style.userSelect = 'none'; }
  const h = (e) => push_browser_event(e);
  for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'pointerleave']) canvas.addEventListener(t, h);
  canvas.addEventListener('wheel', h, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', h);
    window.addEventListener('keyup', h);
  }
  return () => {
    for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'pointerleave']) canvas.removeEventListener(t, h);
    canvas.removeEventListener('wheel', h);
    if (typeof window !== 'undefined') { window.removeEventListener('keydown', h); window.removeEventListener('keyup', h); }
  };
}

export { Transform2D };
