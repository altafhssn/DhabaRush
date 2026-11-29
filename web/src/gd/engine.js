// Boot and the frame loop (web/docs/RUNTIME.md, "A frame").
//
//   const host = new EngineHost({ gl_canvas, ui_canvas, frame });
//   await host.boot((fraction, info) => ...);       // preload the manifest's boot set
//   host.start(() => new Main3(), () => create_autoloads(host.root));
//
// Page lifecycle -> Godot notifications, sent to the whole tree as Godot does:
//   tab hidden -> APPLICATION_PAUSED, shown -> APPLICATION_RESUMED;
//   window blur/focus -> APPLICATION_FOCUS_OUT/IN and WM_WINDOW_FOCUS_OUT/IN;
//   Escape -> WM_GO_BACK_REQUEST (the game's Android back);
//   page closing -> WM_CLOSE_REQUEST, then saves are flushed to localStorage.
import { SceneTree, NOTIFICATION_APPLICATION_PAUSED, NOTIFICATION_APPLICATION_RESUMED,
  NOTIFICATION_APPLICATION_FOCUS_IN, NOTIFICATION_APPLICATION_FOCUS_OUT, NOTIFICATION_WM_WINDOW_FOCUS_IN,
  NOTIFICATION_WM_WINDOW_FOCUS_OUT, NOTIFICATION_WM_GO_BACK_REQUEST, NOTIFICATION_WM_CLOSE_REQUEST } from './node.js';
import { report_error } from './object.js';
import { Viewport } from './viewport.js';
import { create_renderer, render_world } from './render3d.js';
import { render_subviewports } from './subviewport.js';
import { render_canvas } from './canvas_render.js';
import { attach_input, flush_input } from './input.js';
import { advance_shader_time } from './material.js';
import { Engine, RenderingServer } from './platform.js';
import { preload_all, flush_user_files } from './resources.js';

/** Portrait frame: the game is made for phones (720 x 1280 base, "expand"). A
 *  window wider than 3:4 shows the game in a centred 9:16 column. */
const MAX_ASPECT = 0.75;
const COLUMN_ASPECT = 9 / 16;
const MAX_DPR = 2;

export class EngineHost {
  constructor({ gl_canvas, ui_canvas, frame = null, on_quit = null }) {
    this.gl_canvas = gl_canvas;
    this.ui_canvas = ui_canvas;
    this.frame = frame;
    this.on_quit = on_quit;
    this.root = new Viewport();
    this.root.name = 'root';
    this.tree = new SceneTree(this.root);
    this.tree.on_quit = (code) => this.quit(code);
    this.renderer = create_renderer(gl_canvas, { msaa: 1 });
    RenderingServer._gl = this.renderer.getContext();
    this.ui_ctx = ui_canvas.getContext('2d');
    this._last = -1;
    this._acc_ms = 0;
    this._running = false;
    this._size_key = '';
    this._raf = 0;
    this.errors = 0;
  }

  /** Preloads the manifest's boot files; resolves to preload_all's result. */
  async boot(on_progress = null) {
    this._resize(true);
    return preload_all(undefined, on_progress);
  }

  /** Creates the autoloads and the main scene, then runs the loop. */
  start(make_scene, make_autoloads = null) {
    attach_input(this.ui_canvas);
    if (make_autoloads) make_autoloads();
    this.tree.scene_factory = make_scene;
    const scene = make_scene();
    this.tree.current_scene = scene;
    this.root.add_child(scene);
    this._hook_page();
    this._running = true;
    this._raf = requestAnimationFrame((t) => this._frame(t));
  }

  quit(code = 0) {
    if (!this._running) return;
    this._running = false;
    cancelAnimationFrame(this._raf);
    try { flush_user_files(); } catch (e) { report_error(e); }
    if (this.on_quit) this.on_quit(code);
  }

  notify_all(what) {
    try { this.root.propagate_notification(what); } catch (e) { report_error(e); }
  }

  // ---------------------------------------------------------------- sizing
  _resize(force = false) {
    const vw = window.innerWidth, vh = window.innerHeight;
    // Hidden at load (0 x 0): wait for a real size (see Viewport._set_window_size).
    if (!(vw > 0) || !(vh > 0)) return;
    let w = vw, h = vh;
    if (w / h > MAX_ASPECT) w = Math.round(h * COLUMN_ASPECT);
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const s3d = Math.max(0.25, Math.min(1, this.root.scaling_3d_scale || 1));
    const key = `${w}x${h}@${dpr}/${s3d}`;
    if (!force && key === this._size_key) return;
    this._size_key = key;
    if (this.frame) {
      this.frame.style.width = `${w}px`;
      this.frame.style.height = `${h}px`;
    }
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    for (const c of [this.gl_canvas, this.ui_canvas]) {
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
    }
    this.ui_canvas.width = pw;
    this.ui_canvas.height = ph;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(Math.round(pw * s3d), Math.round(ph * s3d), false);
    this.root._set_window_size(pw, ph);
  }

  // ---------------------------------------------------------------- the frame
  _frame(t) {
    if (!this._running) return;
    this._raf = requestAnimationFrame((n) => this._frame(n));
    if (this._last < 0) { this._last = t; return; }
    let ms = t - this._last;
    const cap = Engine.max_fps > 0 ? 1000 / Engine.max_fps : 0;
    if (cap && ms < cap - 2) return;        // honour Engine.max_fps (LOW graphics: 30)
    this._last = t;
    ms = Math.min(ms, 250);
    try {
      this._resize();
      flush_input();
      this.tree.iteration(ms / 1000);
      advance_shader_time((ms / 1000) * this.tree.time_scale);
      RenderingServer.frame_pre_draw.emit();
      render_subviewports(this.renderer);
      render_world(this.root, this.renderer);
      render_canvas(this.root, this.ui_ctx);
      RenderingServer.frame_post_draw.emit();
      Engine._frame_drawn(t);
    } catch (e) {
      this.errors++;
      report_error(e);
      if (this.errors > 50) { console.error('[engine] too many frame errors, stopping'); this.quit(1); }
    }
  }

  // ---------------------------------------------------------------- page lifecycle
  _hook_page() {
    window.addEventListener('resize', () => this._resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.notify_all(NOTIFICATION_APPLICATION_PAUSED);
        try { flush_user_files(); } catch (e) { report_error(e); }
      } else {
        this._last = -1;   // no giant delta after a hidden tab
        this.notify_all(NOTIFICATION_APPLICATION_RESUMED);
      }
    });
    window.addEventListener('blur', () => {
      this.notify_all(NOTIFICATION_WM_WINDOW_FOCUS_OUT);
      this.notify_all(NOTIFICATION_APPLICATION_FOCUS_OUT);
    });
    window.addEventListener('focus', () => {
      this.notify_all(NOTIFICATION_WM_WINDOW_FOCUS_IN);
      this.notify_all(NOTIFICATION_APPLICATION_FOCUS_IN);
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.notify_all(NOTIFICATION_WM_GO_BACK_REQUEST);
    });
    let closed = false;
    const closing = () => {
      if (closed) return;
      closed = true;
      this.notify_all(NOTIFICATION_WM_CLOSE_REQUEST);
      try { flush_user_files(); } catch (e) { report_error(e); }
    };
    window.addEventListener('pagehide', closing);
    window.addEventListener('beforeunload', closing);
  }
}
