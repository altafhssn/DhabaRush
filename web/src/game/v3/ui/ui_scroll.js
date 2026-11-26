// Port of scripts/v3/ui/ui_scroll.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, VBoxContainer, InputEventMouseButton, InputEventMouseMotion, Time, Vector2,
  MOUSE_BUTTON_LEFT, NOTIFICATION_RESIZED, clampf, lerpf, minf, maxf, absf, exp,
} from '../../../gd/index.js';

// Vertical scroll list for the DAFTAR tabs (J14): 1:1 drag, inertia with
// tau = 0.2 s, rubber-band overscroll with resistance, and a spring back that
// settles in about 0.5 s. Buttons inside switch to release mode and ignore a
// release that ended a drag (UiButton checks drag_moved()).
// Add rows to `content` (a VBoxContainer).

const DRAG_THRESHOLD = 14.0;
const INERTIA_TAU = 0.2;
const SPRING_K = 10.0;

export class UiScroll extends Control {
  static DRAG_THRESHOLD = DRAG_THRESHOLD;
  static INERTIA_TAU = INERTIA_TAU;
  static SPRING_K = SPRING_K;

  content = null;
  pad_bottom = 40.0;

  _offset = 0.0;
  _vel = 0.0;
  _pressing = false;
  _dragging = false;
  _moved = false;
  _press_y = 0.0;
  _last_y = 0.0;
  _last_us = 0;


  constructor() {
    super();
    this.clip_contents = true;
    this.mouse_filter = Control.MOUSE_FILTER_PASS;
    this.content = new VBoxContainer();
    this.content.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.content.add_theme_constant_override('separation', 20);
    this.add_child(this.content);
    this.content.minimum_size_changed.connect(this.cb('_queue_fit'));
    this.set_process(false);
  }


  _notification(what) {
    if (what === NOTIFICATION_RESIZED) {
      this._fit();
    }
  }


  _queue_fit() {
    this.call_deferred('_fit');
  }


  _fit() {
    const h = this.content.get_combined_minimum_size().y;
    this.content.size = new Vector2(this.size.x, h);
    this._offset = clampf(this._offset, this._min_offset(), 0.0);
    this.content.position = new Vector2(0.0, this._offset);
  }


  scroll_to_top() {
    this._offset = 0.0;
    this._vel = 0.0;
    this.set_process(false);
    this._fit();
  }


  /** True if the current/last gesture moved past the drag threshold. */
  drag_moved() {
    return this._moved;
  }


  _min_offset() {
    return minf(0.0, this.size.y - this.content.size.y - this.pad_bottom);
  }


  _input(event) {
    if (!this.is_visible_in_tree()) {
      return;
    }
    if (event instanceof InputEventMouseButton) {
      const mb = event;
      if (mb.button_index !== MOUSE_BUTTON_LEFT) {
        return;
      }
      if (mb.pressed) {
        if (this.get_global_rect().has_point(mb.position)) {
          this._pressing = true;
          this._dragging = false;
          this._moved = false;
          this._press_y = mb.position.y;
          this._last_y = mb.position.y;
          this._last_us = Time.get_ticks_usec();
          this._vel = 0.0;
          this.set_process(false);
        }
      } else if (this._pressing) {
        this._pressing = false;
        if (this._dragging) {
          this._dragging = false;
          if (Time.get_ticks_usec() - this._last_us > 80000) {
            this._vel = 0.0;
          }
          this.set_process(true);
        }
      }
    } else if (event instanceof InputEventMouseMotion && this._pressing) {
      const mm = event;
      const y = mm.position.y;
      if (!this._dragging && absf(y - this._press_y) > DRAG_THRESHOLD) {
        this._dragging = true;
        this._moved = true;
        this._last_y = y;
        this._last_us = Time.get_ticks_usec();
      }
      if (this._dragging) {
        const now = Time.get_ticks_usec();
        const dt = maxf((now - this._last_us) / 1000000.0, 0.001);
        const dy = y - this._last_y;
        this._last_y = y;
        this._last_us = now;
        this._drag_by(dy);
        this._vel = lerpf(this._vel, dy / dt, 0.5);
      }
    }
  }


  _drag_by(dy) {
    const lo = this._min_offset();
    if ((this._offset > 0.0 && dy > 0.0) || (this._offset < lo && dy < 0.0)) {
      const over = this._offset > 0.0 ? this._offset : lo - this._offset;
      dy *= 0.45 / (1.0 + over / 120.0);
    }
    this._offset += dy;
    this.content.position = this.content.position.with_y(this._offset);
  }


  _process(delta) {
    const lo = this._min_offset();
    if (this._offset > 0.0 || this._offset < lo) {
      const target = this._offset > 0.0 ? 0.0 : lo;
      this._vel *= exp(-delta / 0.05);
      this._offset += this._vel * delta;
      this._offset = lerpf(this._offset, target, 1.0 - exp(-SPRING_K * delta));
      if (absf(this._offset - target) < 0.5 && absf(this._vel) < 20.0) {
        this._offset = target;
        this._vel = 0.0;
        this.set_process(false);
      }
    } else {
      this._offset += this._vel * delta;
      this._vel *= exp(-delta / INERTIA_TAU);
      if (absf(this._vel) < 8.0 && this._offset <= 0.0 && this._offset >= lo) {
        this._vel = 0.0;
        this.set_process(false);
      }
    }
    this.content.position = this.content.position.with_y(this._offset);
  }
}

export default UiScroll;
