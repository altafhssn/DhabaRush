// Node, SceneTree and timers with Godot's ordering rules:
//   add_child: _enter_tree parent-first, then _ready children-first (once);
//   per frame: physics ticks, process_frame signal, _process in tree order
//   (process_priority first), timers, tweens, deferred calls, queue_free.
import { GObject, Signal, flush_deferred, is_instance_valid, push_error, report_error } from './object.js';
import { Tween } from './tween.js';

export const NOTIFICATION_PREDELETE = 1;
export const NOTIFICATION_ENTER_TREE = 10, NOTIFICATION_EXIT_TREE = 11, NOTIFICATION_MOVED_IN_PARENT = 12,
  NOTIFICATION_READY = 13, NOTIFICATION_PAUSED = 14, NOTIFICATION_UNPAUSED = 15,
  NOTIFICATION_PHYSICS_PROCESS = 16, NOTIFICATION_PROCESS = 17, NOTIFICATION_PARENTED = 18,
  NOTIFICATION_UNPARENTED = 19, NOTIFICATION_CHILD_ORDER_CHANGED = 24;
export const NOTIFICATION_WM_MOUSE_ENTER = 1002, NOTIFICATION_WM_MOUSE_EXIT = 1003,
  NOTIFICATION_WM_WINDOW_FOCUS_IN = 1004, NOTIFICATION_WM_WINDOW_FOCUS_OUT = 1005,
  NOTIFICATION_WM_CLOSE_REQUEST = 1006, NOTIFICATION_WM_GO_BACK_REQUEST = 1007,
  NOTIFICATION_WM_SIZE_CHANGED = 1008;
export const NOTIFICATION_TRANSLATION_CHANGED = 2010, NOTIFICATION_APPLICATION_RESUMED = 2014,
  NOTIFICATION_APPLICATION_PAUSED = 2015, NOTIFICATION_APPLICATION_FOCUS_IN = 2016,
  NOTIFICATION_APPLICATION_FOCUS_OUT = 2017;

export const PROCESS_MODE_INHERIT = 0, PROCESS_MODE_PAUSABLE = 1, PROCESS_MODE_WHEN_PAUSED = 2,
  PROCESS_MODE_ALWAYS = 3, PROCESS_MODE_DISABLED = 4;
export const INTERNAL_MODE_DISABLED = 0, INTERNAL_MODE_FRONT = 1, INTERNAL_MODE_BACK = 2;
export const AUTO_TRANSLATE_MODE_INHERIT = 0, AUTO_TRANSLATE_MODE_ALWAYS = 1, AUTO_TRANSLATE_MODE_DISABLED = 2;

const wildcard = (pattern) => new RegExp('^' + String(pattern).replace(/[.+^${}()|[\]\\]/g, '\\$&')
  .replace(/\*/g, '.*').replace(/\?/g, '.') + '$');

export class Node extends GObject {
  static NOTIFICATION_PREDELETE = NOTIFICATION_PREDELETE;
  static NOTIFICATION_ENTER_TREE = NOTIFICATION_ENTER_TREE;
  static NOTIFICATION_EXIT_TREE = NOTIFICATION_EXIT_TREE;
  static NOTIFICATION_READY = NOTIFICATION_READY;
  static NOTIFICATION_TRANSLATION_CHANGED = NOTIFICATION_TRANSLATION_CHANGED;
  static NOTIFICATION_APPLICATION_RESUMED = NOTIFICATION_APPLICATION_RESUMED;
  static NOTIFICATION_APPLICATION_PAUSED = NOTIFICATION_APPLICATION_PAUSED;
  static NOTIFICATION_APPLICATION_FOCUS_IN = NOTIFICATION_APPLICATION_FOCUS_IN;
  static NOTIFICATION_APPLICATION_FOCUS_OUT = NOTIFICATION_APPLICATION_FOCUS_OUT;
  static NOTIFICATION_WM_CLOSE_REQUEST = NOTIFICATION_WM_CLOSE_REQUEST;
  static NOTIFICATION_WM_GO_BACK_REQUEST = NOTIFICATION_WM_GO_BACK_REQUEST;
  static NOTIFICATION_WM_WINDOW_FOCUS_OUT = NOTIFICATION_WM_WINDOW_FOCUS_OUT;
  static PROCESS_MODE_INHERIT = 0; static PROCESS_MODE_PAUSABLE = 1; static PROCESS_MODE_WHEN_PAUSED = 2;
  static PROCESS_MODE_ALWAYS = 3; static PROCESS_MODE_DISABLED = 4;
  static INTERNAL_MODE_DISABLED = 0; static INTERNAL_MODE_FRONT = 1; static INTERNAL_MODE_BACK = 2;
  static AUTO_TRANSLATE_MODE_INHERIT = 0; static AUTO_TRANSLATE_MODE_ALWAYS = 1; static AUTO_TRANSLATE_MODE_DISABLED = 2;

  constructor() {
    super();
    this.add_signals('ready', 'tree_entered', 'tree_exiting', 'tree_exited', 'child_entered_tree',
      'child_exiting_tree', 'renamed', 'child_order_changed');
    this._name = '';
    this._parent = null;
    this._children = [];
    this._internal = 0;
    this._tree = null;
    this._ready_done = false;
    this._queued_free = false;
    this.owner = null;
    this.process_mode = PROCESS_MODE_INHERIT;
    this.process_priority = 0;
    this._atm = AUTO_TRANSLATE_MODE_INHERIT;
    this.unique_name_in_owner = false;
    this.scene_file_path = '';
    // _process / _physics_process / _input run only when the subclass defines them,
    // unless switched off with set_process(false) (Godot's default).
    this._proc = null;
    this._phys = null;
    this._inp = null;
    this._uinp = null;
  }
  get name() { return this._name; }
  set name(v) {
    v = String(v);
    if (v === this._name) return;
    this._name = v;
    if (this._parent) this._parent._unique_name(this);
    this.renamed.emit();
  }
  toString() { return `${this._name || this.get_class()}:<${this.get_class()}#${this._iid}>`; }
  get auto_translate_mode() { return this._atm; }
  set auto_translate_mode(m) {
    if (m === this._atm) return;
    this._atm = m;
    // Godot re-sends TRANSLATION_CHANGED when the mode changes in the tree.
    if (this._tree && this._notification) {
      try { this._notification(NOTIFICATION_TRANSLATION_CHANGED); } catch (e) { report_error(e); }
    }
  }

  // ---------------------------------------------------------------- tree structure
  add_child(node, _readable = false, internal = INTERNAL_MODE_DISABLED) {
    if (!node || node === this) { push_error('add_child: invalid node'); return; }
    if (node._parent) { push_error(`add_child: '${node.name}' already has a parent '${node._parent.name}'. Use remove_child() first.`); return; }
    if (node._freed) { push_error('add_child: node was freed'); return; }
    node._internal = internal;
    if (internal === INTERNAL_MODE_FRONT) {
      const i = this._children.findIndex(c => c._internal !== INTERNAL_MODE_FRONT);
      this._children.splice(i < 0 ? this._children.length : i, 0, node);
    } else if (internal === INTERNAL_MODE_BACK) this._children.push(node);
    else {
      const i = this._children.findIndex(c => c._internal === INTERNAL_MODE_BACK);
      this._children.splice(i < 0 ? this._children.length : i, 0, node);
    }
    node._parent = this;
    this._unique_name(node);
    node._notification?.(NOTIFICATION_PARENTED);
    this._child_added(node);
    if (this._tree) {
      node._propagate_enter(this._tree);
      this.child_order_changed.emit();
      node._propagate_ready();
    }
  }
  _child_added(_node) {}      // hooks for Node3D / CanvasItem attachment
  _child_removed(_node) {}
  add_sibling(node) {
    if (!this._parent) return;
    this._parent.add_child(node);
    this._parent.move_child(node, this.get_index() + 1);
  }
  _unique_name(node) {
    if (!node._name) node._name = node.get_class();
    const clash = (n) => this._children.some(c => c !== node && c._name === n);
    if (!clash(node._name)) return;
    const base = node._name.replace(/\d+$/, '');
    let i = 2;
    while (clash(base + i)) i++;
    node._name = base + i;
  }
  remove_child(node) {
    const i = this._children.indexOf(node);
    if (i < 0) { push_error(`remove_child: '${node && node.name}' is not a child of '${this.name}'`); return; }
    if (node._tree) node._propagate_exit();
    this._children.splice(i, 1);
    node._parent = null;
    this._child_removed(node);
    node._notification?.(NOTIFICATION_UNPARENTED);
    if (this._tree) this.child_order_changed.emit();
  }
  reparent(new_parent, _keep_global = true) {
    if (this._parent) this._parent.remove_child(this);
    new_parent.add_child(this);
  }
  move_child(node, to) {
    const i = this._children.indexOf(node);
    if (i < 0) return;
    this._children.splice(i, 1);
    if (to < 0) to = this._children.length + 1 + to;
    to = Math.max(0, Math.min(to, this._children.length));
    this._children.splice(to, 0, node);
    this._child_moved(node);
    node._notification?.(NOTIFICATION_MOVED_IN_PARENT);
    if (this._tree) this.child_order_changed.emit();
  }
  _child_moved(_node) {}
  get_parent() { return this._parent; }
  get_children(include_internal = false) {
    return include_internal ? this._children.slice() : this._children.filter(c => c._internal === 0);
  }
  get_child_count(include_internal = false) { return this.get_children(include_internal).length; }
  get_child(i, include_internal = false) {
    const list = this.get_children(include_internal);
    if (i < 0) i += list.length;
    return list[i] ?? null;
  }
  get_index(include_internal = false) {
    if (!this._parent) return -1;
    return this._parent.get_children(include_internal).indexOf(this);
  }
  is_ancestor_of(n) {
    for (let p = n ? n._parent : null; p; p = p._parent) if (p === this) return true;
    return false;
  }
  is_inside_tree() { return !!this._tree; }
  is_node_ready() { return this._ready_done; }
  get_tree() { return this._tree ?? SceneTree.instance; }
  get_viewport() {
    for (let p = this; p; p = p._parent) if (p.is_viewport) return p;
    return SceneTree.instance ? SceneTree.instance.root : null;
  }
  get_window() { return this.get_tree().root; }
  get_path() {
    const parts = [];
    for (let p = this; p && p._parent; p = p._parent) parts.unshift(p._name);
    return '/root/' + parts.slice(1).join('/');
  }
  get_node_or_null(path) {
    path = String(path);
    let cur = this;
    if (path.startsWith('/')) {
      cur = this.get_tree().root;
      path = path.replace(/^\/root\/?/, '').replace(/^\//, '');
    }
    if (path === '' || path === '.') return cur;
    for (const part of path.split('/')) {
      if (!cur) return null;
      if (part === '' || part === '.') continue;
      if (part === '..') { cur = cur._parent; continue; }
      if (part.startsWith('%')) { cur = cur.find_child(part.slice(1), true, false); continue; }
      cur = cur._children.find(c => c._name === part) ?? null;
    }
    return cur;
  }
  get_node(path) {
    const n = this.get_node_or_null(path);
    if (!n) push_error(`Node not found: "${path}" (relative to "${this.name}").`);
    return n;
  }
  has_node(path) { return !!this.get_node_or_null(path); }
  find_child(pattern, recursive = true, owned = true) {
    const re = wildcard(pattern);
    const visit = (n) => {
      for (const c of n._children) {
        if (re.test(c._name) && (!owned || c.owner)) return c;
        if (recursive) { const r = visit(c); if (r) return r; }
      }
      return null;
    };
    return visit(this);
  }
  find_children(pattern, type = '', recursive = true, owned = true) {
    const re = wildcard(pattern);
    const out = [];
    const visit = (n) => {
      for (const c of n._children) {
        if (re.test(c._name) && (!owned || c.owner) && (!type || c.is_class(type))) out.push(c);
        if (recursive) visit(c);
      }
    };
    visit(this);
    return out;
  }
  find_parent(pattern) {
    const re = wildcard(pattern);
    for (let p = this._parent; p; p = p._parent) if (re.test(p._name)) return p;
    return null;
  }

  // ---------------------------------------------------------------- lifecycle
  _propagate_enter(tree) {
    this._tree = tree;
    tree._node_count++;
    this._notification?.(NOTIFICATION_ENTER_TREE);
    this._on_enter_tree();
    if (this._enter_tree) this._enter_tree();
    this.tree_entered.emit();
    if (this._parent) this._parent.child_entered_tree.emit(this);
    if (this._proc === null && typeof this._process === 'function') this._proc = true;
    if (this._phys === null && typeof this._physics_process === 'function') this._phys = true;
    if (this._inp === null && typeof this._input === 'function') this._inp = true;
    if (this._uinp === null && typeof this._unhandled_input === 'function') this._uinp = true;
    tree._order_dirty = true;
    for (const c of this._children.slice()) if (c._parent === this) c._propagate_enter(tree);
  }
  _on_enter_tree() {}
  _on_exit_tree() {}
  _propagate_ready() {
    for (const c of this._children.slice()) if (c._parent === this && c._tree) c._propagate_ready();
    if (!this._tree) return;
    // Godot 4.7 (POST_ENTER_TREE): every time a node enters the tree, before
    // its _ready, it gets TRANSLATION_CHANGED unless auto-translate is off.
    if (this._notification && this.can_auto_translate()) {
      try { this._notification(NOTIFICATION_TRANSLATION_CHANGED); } catch (e) { report_error(e); }
    }
    if (!this._ready_done) {
      this._ready_done = true;
      this._notification?.(NOTIFICATION_READY);
      if (this._ready) {
        try {
          const r = this._ready();
          if (r && typeof r.catch === 'function') r.catch(report_error);
        } catch (e) { report_error(e); }
      }
      this.ready.emit();
    }
  }
  _propagate_exit() {
    if (this._parent) this._parent.child_exiting_tree.emit(this);
    this.tree_exiting.emit();
    for (let i = this._children.length - 1; i >= 0; i--) {
      const c = this._children[i];
      if (c._tree) c._propagate_exit();
    }
    if (this._exit_tree) {
      try { this._exit_tree(); } catch (e) { report_error(e); }
    }
    this._notification?.(NOTIFICATION_EXIT_TREE);
    this._on_exit_tree();
    const tree = this._tree;
    this._tree = null;
    if (tree) { tree._node_count--; tree._order_dirty = true; }
    this.tree_exited.emit();
  }
  queue_free() {
    if (this._queued_free || this._freed) return;
    this._queued_free = true;
    SceneTree.instance?._delete_queue.push(this);
  }
  is_queued_for_deletion() { return this._queued_free; }
  free() {
    if (this._freed) return;
    if (this._parent) this._parent.remove_child(this);
    for (const c of this._children.slice()) { c._parent = null; c.free(); }
    this._children.length = 0;
    super.free();
  }

  // ---------------------------------------------------------------- processing
  set_process(b) { this._proc = !!b; if (this._tree) this._tree._order_dirty = true; }
  is_processing() { return !!this._proc; }
  set_physics_process(b) { this._phys = !!b; if (this._tree) this._tree._order_dirty = true; }
  is_physics_processing() { return !!this._phys; }
  set_process_input(b) { this._inp = !!b; }
  is_processing_input() { return !!this._inp; }
  set_process_unhandled_input(b) { this._uinp = !!b; }
  set_process_internal() {}
  set_process_mode(m) { this.process_mode = m; }
  _effective_mode() {
    for (let n = this; n; n = n._parent) if (n.process_mode !== PROCESS_MODE_INHERIT) return n.process_mode;
    return PROCESS_MODE_PAUSABLE;
  }
  can_process() {
    if (!this._tree) return false;
    const m = this._effective_mode();
    if (m === PROCESS_MODE_DISABLED) return false;
    if (m === PROCESS_MODE_ALWAYS) return true;
    if (this._tree.paused) return m === PROCESS_MODE_WHEN_PAUSED;
    return m !== PROCESS_MODE_WHEN_PAUSED;
  }
  get_process_delta_time() { return this.get_tree()._process_delta; }
  get_physics_process_delta_time() { return this.get_tree()._physics_delta; }
  create_tween() {
    const t = new Tween(this.get_tree());
    t.bind_node(this);
    return t;
  }
  // Translation: Godot's auto-translate on Controls lives in the canvas layer;
  // nodes translate on demand through tr() (Object).
  can_auto_translate() {
    for (let n = this; n; n = n._parent) {
      if (n.auto_translate_mode === AUTO_TRANSLATE_MODE_ALWAYS) return true;
      if (n.auto_translate_mode === AUTO_TRANSLATE_MODE_DISABLED) return false;
    }
    return true;
  }
  /** Godot: this node first, then every child (tree order). */
  propagate_notification(what) {
    if (this._notification) {
      try { this._notification(what); } catch (e) { report_error(e); }
    }
    for (const c of this._children.slice()) if (c._parent === this) c.propagate_notification(what);
  }
  propagate_call(method, args = [], parent_first = false) {
    if (parent_first && typeof this[method] === 'function') this[method](...args);
    for (const c of this._children.slice()) if (c._parent === this) c.propagate_call(method, args, parent_first);
    if (!parent_first && typeof this[method] === 'function') this[method](...args);
  }
  print_tree_pretty() {
    const walk = (n, d) => { console.log(' '.repeat(d * 2) + n.name); n._children.forEach(c => walk(c, d + 1)); };
    walk(this, 0);
  }
}

// ------------------------------------------------------------------ timers
export class SceneTreeTimer extends GObject {
  constructor(sec, always, physics, ignore_ts) {
    super();
    this.add_signals('timeout');
    this.time_left = sec;
    this.process_always = always;
    this.process_in_physics = physics;
    this.ignore_time_scale = ignore_ts;
  }
}

/** Node-based Timer (wait_time, one_shot, autostart, start/stop, timeout). */
export class Timer extends Node {
  constructor() {
    super();
    this.add_signals('timeout');
    this.wait_time = 1;
    this.one_shot = false;
    this.autostart = false;
    this.paused = false;
    this.time_left = 0;
    this._running = false;
  }
  _ready() { if (this.autostart) this.start(); }
  start(t = -1) { if (t > 0) this.wait_time = t; this.time_left = this.wait_time; this._running = true; }
  stop() { this._running = false; this.time_left = 0; }
  is_stopped() { return !this._running; }
  _process(delta) {
    if (!this._running || this.paused) return;
    this.time_left -= delta;
    if (this.time_left <= 0) {
      if (this.one_shot) { this._running = false; this.time_left = 0; } else this.time_left += this.wait_time;
      this.timeout.emit();
    }
  }
}

// ------------------------------------------------------------------ SceneTree
export class SceneTree extends GObject {
  static instance = null;
  constructor(root) {
    super();
    this.add_signals('process_frame', 'physics_frame', 'node_added', 'node_removed', 'tree_changed');
    SceneTree.instance = this;
    this.root = root;
    this.current_scene = null;
    this.paused = false;
    this.time_scale = 1;          // Engine.time_scale lives here
    this.physics_ticks_per_second = 30;
    this.max_physics_steps = 8;
    this._node_count = 0;
    this._frames = 0;
    this._process_delta = 0;
    this._physics_delta = 1 / 30;
    this._physics_acc = 0;
    this._timers = [];
    this._tweens = [];
    this._delete_queue = [];
    this._order_dirty = true;
    this._proc_list = [];
    this._phys_list = [];
    this.scene_factory = null;    // () => Node, for reload_current_scene()
    this.on_quit = null;
    root._propagate_enter(this);
    root._propagate_ready();
  }
  get_node_count() { return this._node_count; }
  get_frame() { return this._frames; }
  create_timer(sec, process_always = true, process_in_physics = false, ignore_time_scale = false) {
    const t = new SceneTreeTimer(sec, process_always, process_in_physics, ignore_time_scale);
    this._timers.push(t);
    return t;
  }
  create_tween() { return new Tween(this); }
  _add_tween(t) { this._tweens.push(t); }
  get_processed_tweens() { return this._tweens.filter(t => !t.dead); }
  quit(code = 0) { if (this.on_quit) this.on_quit(code); }
  change_scene_to_node(node) {
    if (this.current_scene) this.current_scene.queue_free();
    this.current_scene = node;
    this.root.add_child(node);
  }
  reload_current_scene() {
    if (!this.scene_factory) { push_error('reload_current_scene: no scene factory'); return 1; }
    const old = this.current_scene;
    call_after_frame(() => {
      if (old && !old._freed) old.free();
      this.current_scene = this.scene_factory();
      this.root.add_child(this.current_scene);
    });
    return 0;
  }
  _rebuild_lists() {
    const proc = [], phys = [];
    const walk = (n) => {
      if (n._proc) proc.push(n);
      if (n._phys) phys.push(n);
      for (const c of n._children) walk(c);
    };
    walk(this.root);
    const byPri = (a, b) => a.process_priority - b.process_priority;
    proc.sort(byPri);   // Array.prototype.sort is stable: tree order within a priority
    phys.sort(byPri);
    this._proc_list = proc;
    this._phys_list = phys;
    this._order_dirty = false;
  }
  /** One frame. real_dt in seconds. */
  iteration(real_dt) {
    this._frames++;
    real_dt = Math.min(real_dt, 0.25);
    const ts = this.time_scale;
    // physics ticks
    const pstep = 1 / this.physics_ticks_per_second;
    this._physics_acc += real_dt * ts;
    let steps = 0;
    while (this._physics_acc >= pstep && steps < this.max_physics_steps) {
      this._physics_acc -= pstep;
      steps++;
      this._physics_delta = pstep;
      this.physics_frame.emit();
      if (this._order_dirty) this._rebuild_lists();
      for (const n of this._phys_list) {
        if (n._freed || !n._tree || !n._phys || !n.can_process()) continue;
        try { n._physics_process(pstep); } catch (e) { report_error(e); }
      }
      this._step_timers(pstep, real_dt / Math.max(steps, 1), true);
      flush_deferred();
    }
    if (steps >= this.max_physics_steps) this._physics_acc = 0;
    // idle process
    const dt = real_dt * ts;
    this._process_delta = dt;
    this.process_frame.emit();
    flush_deferred();
    if (this._order_dirty) this._rebuild_lists();
    for (const n of this._proc_list) {
      if (n._freed || !n._tree || !n._proc || !n.can_process()) continue;
      try { n._process(dt); } catch (e) { report_error(e); }
    }
    flush_deferred();
    this._step_timers(dt, real_dt, false);
    this._step_tweens(dt, real_dt);
    flush_deferred();
    this._flush_delete();
    for (const f of _after_frame.splice(0)) { try { f(); } catch (e) { report_error(e); } }
  }
  _step_timers(dt, real_dt, physics) {
    if (!this._timers.length) return;
    for (const t of this._timers.slice()) {
      if (t.process_in_physics !== physics) continue;
      if (this.paused && !t.process_always) continue;
      t.time_left -= t.ignore_time_scale ? real_dt : dt;
      if (t.time_left <= 0) {
        t.time_left = 0;
        this._timers.splice(this._timers.indexOf(t), 1);
        t.timeout.emit();
      }
    }
  }
  _step_tweens(dt, real_dt) {
    if (!this._tweens.length) return;
    const list = this._tweens.slice();
    for (const t of list) {
      if (t.dead) continue;
      if (this.paused && t.pause_mode !== 2 && !t.bound) continue;
      let ok;
      try { ok = t.step(t.ignore_time_scale ? real_dt : dt); } catch (e) { report_error(e); ok = false; t.kill(); }
      if (!ok) t.kill();
    }
    for (const t of this._tweens) if (t.dead) t.valid = false;
    this._tweens = this._tweens.filter(t => !t.dead);
  }
  _flush_delete() {
    while (this._delete_queue.length) {
      const n = this._delete_queue.shift();
      if (!n._freed) n.free();
    }
  }
}

const _after_frame = [];
function call_after_frame(f) { _after_frame.push(f); }

export function get_tree() { return SceneTree.instance; }
