// Platform singletons with Godot 4.7 names: OS, Time, Engine, DisplayServer,
// Input (the singleton's state), ProjectSettings, RenderingServer, Performance,
// ClassDB, ThemeDB, Geometry2D. Owned by the platform layer.
//
// Web specifics (PORTING.md, "Platform differences"):
//   OS.get_name() == "Web"; has_feature("web") and "web_android" / "web_ios" /
//   "web_macos" / "web_windows" / "web_linuxbsd"; "mobile" on a touch-first
//   device, else "pc" (?mobile=1 / ?mobile=0 forces it); "debug" with ?debug=1,
//   else "release". Command-line user args come from ?args=--a,--b=1 (commas
//   before "--", or spaces, separate the flags, so --buy=a,b stays whole).
//
// Hooks for other layers (all optional):
//   engine.js:   Engine._frame_drawn(now_ms) after each rendered frame, honours
//                Engine.max_fps, emits RenderingServer.frame_pre_draw /
//                frame_post_draw around rendering, sets RenderingServer._gl (the
//                WebGL context) and RenderingServer._render_info({draw_calls,
//                primitives, objects, texture_mem, buffer_mem}), and
//                Performance._process_time (seconds) per frame.
//   input.js:    sets Input._parse_hook = (event) => {...} so
//                Input.parse_input_event() reaches its dispatch; calls
//                Input._note_event(event) for real events so the singleton's
//                button / key state follows them (window listeners also track it).
//   2D layer:    ThemeDB.fallback_font falls back to ThemeDB._default_font.
//   resources.js: ProjectSettings._class_list_provider, ThemeDB._font_provider.
import { GObject, push_error, push_warning, OK, FAILED } from './object.js';
import { SceneTree } from './node.js';
import { Vector2, Vector2i, Rect2i } from './math.js';
import { Color } from './color.js';

const G = globalThis;
const HAS_DOM = typeof G.window !== 'undefined' && typeof G.document !== 'undefined';
const nav = () => G.navigator || null;
const warned = new Set();
const warn_once = (k, msg) => { if (!warned.has(k)) { warned.add(k); push_warning(msg); } };

// ------------------------------------------------------------------ URL query
let _query = null;
function parse_query(search) {
  const out = new Map();
  const s = String(search || '').replace(/^\?/, '');
  if (!s) return out;
  for (const part of s.split('&')) {
    if (!part) continue;
    const i = part.indexOf('=');
    const dec = (x) => { try { return decodeURIComponent(x.replace(/\+/g, ' ')); } catch { return x; } };
    const k = dec(i < 0 ? part : part.slice(0, i));
    const v = i < 0 ? '' : dec(part.slice(i + 1));
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(v);
  }
  return out;
}
function query() {
  if (_query === null) _query = parse_query(G.location ? G.location.search : '');
  return _query;
}
const qget = (k) => { const v = query().get(k); return v ? v[v.length - 1] : null; };
/** Audit 4 Dec 2026 (A3, A4): ?debug= and ?args= are developer switches (free
 *  purchases, --fresh wipes the save, ...). They work only on a local test
 *  address (localhost, 127.0.0.1, [::1], *.localhost) or with no page address
 *  at all (the headless tests). On the public page a player who adds them gets
 *  the normal game. */
function dev_host() {
  const loc = G.location;
  if (!loc || typeof loc.hostname !== 'string') return true;
  const h = loc.hostname.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1' || h.endsWith('.localhost');
}
const qflag = (k) => { const v = qget(k); return v === null ? null : !(v === '0' || v === 'false' || v === 'no' || v === 'off'); };

// ------------------------------------------------------------------ storage (localStorage with a memory fallback)
const _mem_store = new Map();
let _ls = undefined;
function ls() {
  if (_ls === undefined) {
    _ls = null;
    try {
      const s = G.localStorage;
      if (s) { const k = '__gd_probe__'; s.setItem(k, '1'); s.removeItem(k); _ls = s; }
    } catch { _ls = null; }
  }
  return _ls;
}
/** Key/value storage for user:// files and OS ids: localStorage when it works
 *  (not in some private windows), else memory for this page only. */
export const Storage = {
  persistent() { return !!ls(); },
  get(k) {
    const s = ls();
    if (s) { try { return s.getItem(k); } catch { /* fall through */ } }
    return _mem_store.has(k) ? _mem_store.get(k) : null;
  },
  set(k, v) {
    const s = ls();
    if (s) {
      try { s.setItem(k, v); return true; } catch (e) {
        push_error(`Storage: could not write "${k}" (${e && e.name || e}); kept in memory only.`);
      }
    }
    _mem_store.set(k, v);
    return !s;
  },
  remove(k) {
    const s = ls();
    if (s) { try { s.removeItem(k); } catch { /* ignore */ } }
    _mem_store.delete(k);
  },
  keys(prefix = '') {
    const out = new Set();
    const s = ls();
    if (s) {
      try { for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k !== null && k.startsWith(prefix)) out.add(k); } } catch { /* ignore */ }
    }
    for (const k of _mem_store.keys()) if (k.startsWith(prefix)) out.add(k);
    return [...out];
  },
  /** Tests: wipe every key with this prefix. */
  clear(prefix) { for (const k of this.keys(prefix)) this.remove(k); },
};

// ------------------------------------------------------------------ ProjectSettings
// Values from project.godot @ 4d42830 (resources.js overlays the real file when
// the manifest lists res://project.godot) and engine defaults for the keys the
// game reads that the project leaves at their defaults.
const PROJECT = {
  'application/config/name': 'Dhaba Rush',
  'application/config/description': 'Dhaba Rush: Highway Idle Tycoon',
  'application/config/version': '0.3.7',
  'application/run/main_scene': 'res://scenes/main3.tscn',
  'application/config/quit_on_go_back': false,
  'application/config/features': ['4.7', 'GL Compatibility'],
  'application/boot_splash/bg_color': new Color(0.96, 0.63, 0.29, 1),
  'application/boot_splash/image': 'res://assets/splash/boot_splash.png',
  'application/config/icon': 'res://icon.svg',
  'autoload/Analytics': '*res://scripts/autoload/analytics.gd',
  'autoload/Ads': '*res://scripts/autoload/ads.gd',
  'autoload/Iap': '*res://scripts/autoload/iap.gd',
  'autoload/Loc': '*res://scripts/autoload/loc.gd',
  'autoload/Sfx': '*res://scripts/autoload/sfx.gd',
  'autoload/Game': '*res://scripts/autoload/game.gd',
  'autoload/Fx': '*res://scripts/autoload/fx.gd',
  'autoload/Refs': '*res://scripts/autoload/refs.gd',
  'display/window/size/viewport_width': 720,
  'display/window/size/viewport_height': 1280,
  'display/window/size/window_width_override': 405,
  'display/window/size/window_height_override': 720,
  'display/window/stretch/mode': 'canvas_items',
  'display/window/stretch/aspect': 'expand',
  'display/window/handheld/orientation': 1,
  'editor_plugins/enabled': ['res://addons/GameAnalytics/plugin.cfg', 'res://addons/GodotGooglePlayBilling/plugin.cfg',
    'res://addons/admob/plugin.cfg', 'res://addons/dhaba_export_guard/plugin.cfg'],
  'gui/theme/custom_font': 'res://ui/main_font.tres',
  'input_devices/pointing/emulate_touch_from_mouse': true,
  'internationalization/locale/translations': ['res://i18n/hi.po'],
  'physics/common/physics_ticks_per_second': 30,
  'rendering/renderer/rendering_method': 'gl_compatibility',
  'rendering/renderer/rendering_method.mobile': 'gl_compatibility',
  'rendering/textures/vram_compression/import_etc2_astc': true,
  'rendering/lights_and_shadows/directional_shadow/size': 1024,
  'rendering/lights_and_shadows/directional_shadow/soft_shadow_filter_quality': 0,
  'rendering/anti_aliasing/quality/msaa_3d': 1,
  'rendering/environment/defaults/default_clear_color': new Color(0.62, 0.82, 0.93, 1),
};
const ENGINE_DEFAULTS = {
  'application/run/max_fps': 0,
  'application/run/low_processor_mode': false,
  'application/config/use_custom_user_dir': false,
  'application/config/custom_user_dir_name': '',
  'application/config/use_hidden_project_data_directory': true,
  'audio/driver/mix_rate': 44100,
  'audio/buses/default_bus_layout': 'res://default_bus_layout.tres',
  'debug/settings/fps/force_fps': 0,
  'display/window/stretch/scale': 1.0,
  'display/window/vsync/vsync_mode': 1,
  'gui/theme/custom': '',
  'gui/theme/default_font_antialiasing': 1,
  'internationalization/locale/fallback': 'en',
  'internationalization/locale/test': '',
  'internationalization/pseudolocalization/use_pseudolocalization': false,
  'physics/common/max_physics_steps_per_frame': 8,
  'physics/common/physics_jitter_fix': 0.5,
  'rendering/textures/canvas_textures/default_texture_filter': 1,
  'rendering/anti_aliasing/quality/msaa_2d': 0,
  'rendering/scaling_3d/scale': 1.0,
};

class _ProjectSettings extends GObject {
  constructor() {
    super();
    this.add_signals('settings_changed');
    this._values = new Map(Object.entries(ENGINE_DEFAULTS));
    for (const [k, v] of Object.entries(PROJECT)) this._values.set(k, v);
    this._class_list_provider = null;   // resources.js: () => [{class, path, base, language, icon}]
  }
  get_setting(name, default_value = null) {
    return this._values.has(name) ? this._values.get(name) : default_value;
  }
  get_setting_with_override(name) { return this.get_setting(name); }
  has_setting(name) { return this._values.has(name); }
  set_setting(name, value) {
    if (value === null || value === undefined) this._values.delete(name);
    else this._values.set(name, value);
    this.settings_changed.emit();
  }
  clear(name) { this._values.delete(name); }
  /** resources.js: overlay a parsed project.godot ({"section/key": value}). */
  _apply(values) { for (const k of Object.keys(values)) this._values.set(k, values[k]); }
  set_initial_value() {}
  set_as_basic() {}
  set_restart_if_changed() {}
  add_property_info() {}
  save() { return OK; }
  /** res:// -> "/res/...", user:// -> "/userfs/..." (Godot's web user dir);
   *  FileAccess / DirAccess take both forms. */
  globalize_path(path) {
    path = String(path);
    if (path.startsWith('user://')) return '/userfs/' + path.slice(7);
    if (path.startsWith('res://')) return '/res/' + path.slice(6);
    return path;
  }
  localize_path(path) {
    path = String(path);
    if (path.startsWith('/userfs/')) return 'user://' + path.slice(8);
    if (path === '/userfs') return 'user://';
    if (path.startsWith('/res/')) return 'res://' + path.slice(5);
    return path;
  }
  get_global_class_list() {
    return this._class_list_provider ? this._class_list_provider() : [];
  }
  get_order() { return -1; }
}
export const ProjectSettings = new _ProjectSettings();

// ------------------------------------------------------------------ device detection
let _dev = null;
function device() {
  if (_dev) return _dev;
  const n = nav();
  const ua = n && n.userAgent ? String(n.userAgent) : '';
  const touch_points = n && n.maxTouchPoints ? n.maxTouchPoints : 0;
  const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && touch_points > 1);
  const android = /Android/i.test(ua);
  const mac = !ios && /Mac OS X|Macintosh/.test(ua);
  const windows = /Windows/.test(ua);
  const linux = !android && /Linux|X11|BSD|CrOS/.test(ua);
  let coarse = false;
  try { coarse = !!(G.matchMedia && G.matchMedia('(pointer: coarse)').matches); } catch { coarse = false; }
  let mobile = android || ios || (coarse && touch_points > 0);
  const forced = qflag('mobile');
  if (forced !== null) mobile = forced;
  _dev = { ua, ios, android, mac, windows, linux, mobile, touch: touch_points > 0 || coarse };
  return _dev;
}

// ------------------------------------------------------------------ OS
const _boot_ms = (G.performance && G.performance.now) ? G.performance.now() : Date.now();
const now_ms = () => ((G.performance && G.performance.now) ? G.performance.now() : Date.now()) - _boot_ms;

/** Split ?args= into flags: spaces, or commas that start a new "--" / "++" flag. */
export function split_cmdline(s) {
  if (s === null || s === undefined) return [];
  return String(s).split(/\s+|,(?=--|\+\+)/).map(x => x.trim()).filter(x => x !== '');
}

class _OS extends GObject {
  constructor() {
    super();
    this.low_processor_usage_mode = false;
    this.low_processor_usage_mode_sleep_usec = 6900;
    this.delta_smoothing = true;
    this._args = null;
    this._debug = null;
    // RenderingDriver / system dir constants used by Godot scripts
    this.SYSTEM_DIR_DESKTOP = 0; this.SYSTEM_DIR_DCIM = 1; this.SYSTEM_DIR_DOCUMENTS = 2;
    this.SYSTEM_DIR_DOWNLOADS = 3; this.SYSTEM_DIR_MOVIES = 4; this.SYSTEM_DIR_MUSIC = 5;
    this.SYSTEM_DIR_PICTURES = 6; this.SYSTEM_DIR_RINGTONES = 7;
    this.RENDERING_DRIVER_VULKAN = 0; this.RENDERING_DRIVER_OPENGL3 = 1; this.RENDERING_DRIVER_D3D12 = 2;
    this.RENDERING_DRIVER_METAL = 3;
  }
  get_name() { return 'Web'; }
  get_distribution_name() { return ''; }
  get_version() { return ''; }
  get_version_alias() { return ''; }
  get_model_name() { return 'GenericDevice'; }
  get_processor_count() { const n = nav(); return n && n.hardwareConcurrency ? n.hardwareConcurrency : 1; }
  get_processor_name() { return ''; }
  get_video_adapter_driver_info() { return []; }
  get_executable_path() { return ''; }
  get_user_data_dir() { return '/userfs'; }
  get_data_dir() { return '/userfs'; }
  get_config_dir() { return '/home/web_user/.config'; }
  get_cache_dir() { return '/home/web_user/.cache'; }
  get_system_dir() { return ''; }
  get_temp_dir() { return '/tmp'; }
  is_userfs_persistent() { return Storage.persistent(); }
  is_sandboxed() { return true; }
  is_stdout_verbose() { return false; }
  is_debug_build() {
    if (this._debug === null) this._debug = qflag('debug') === true && dev_host();
    return this._debug;
  }
  /** Feature tags (Godot's web export set plus the platform / form factor). */
  has_feature(tag) {
    const d = device();
    switch (String(tag)) {
      case 'web': case 'wasm32': case 'template': case '32': return true;
      case 'web_android': return d.android;
      case 'web_ios': return d.ios;
      case 'web_macos': return d.mac;
      case 'web_windows': return d.windows;
      case 'web_linuxbsd': return d.linux;
      case 'mobile': return d.mobile;
      case 'pc': return !d.mobile;
      case 'debug': case 'template_debug': return this.is_debug_build();
      case 'release': case 'template_release': return !this.is_debug_build();
      case 'nothreads': return true;
      case 'threads': return false;
      case 'etc2': case 'astc': return d.mobile;
      case 's3tc': case 'bptc': return !d.mobile;
      default: {
        const feats = ProjectSettings.get_setting('application/config/features', []);
        return Array.isArray(feats) && feats.includes(String(tag));
      }
    }
  }
  /** Engine arguments: none on the web (the flags live in ?args=, see get_cmdline_user_args). */
  get_cmdline_args() { return []; }
  /** ?args=--fresh,--skip-tutorial (or ?args=--fresh --money=500). A new array each call. */
  get_cmdline_user_args() {
    if (this._args === null) {
      const raw = dev_host() ? query().get('args') || [] : [];
      this._args = raw.flatMap(split_cmdline);
    }
    return this._args.slice();
  }
  /** Tests: set the page query (for example "?debug=1&args=--fresh"). */
  _set_query(search) { _query = parse_query(search); this._args = null; this._debug = null; _dev = null; }
  /** Godot's form: language_COUNTRY ("en_US"), from navigator.languages[0]. */
  get_locale() {
    const n = nav();
    const l = (n && ((n.languages && n.languages[0]) || n.language)) || 'en';
    return String(l).replace(/-/g, '_');
  }
  get_locale_language() {
    return this.get_locale().split('_')[0].toLowerCase();
  }
  /** A random id kept in localStorage (stable for this browser profile). */
  get_unique_id() {
    const key = storage_prefix() + 'os_unique_id';
    let id = Storage.get(key);
    if (!id) {
      id = random_hex(16);
      Storage.set(key, id);
    }
    return id;
  }
  get_memory_info() {
    const n = nav();
    const phys = n && n.deviceMemory ? Math.round(n.deviceMemory * 1073741824) : -1;
    const pm = G.performance && G.performance.memory;
    return { physical: phys, free: -1, available: -1, stack: pm ? pm.jsHeapSizeLimit : -1 };
  }
  get_static_memory_usage() { const pm = G.performance && G.performance.memory; return pm ? pm.usedJSHeapSize : 0; }
  get_static_memory_peak_usage() { const pm = G.performance && G.performance.memory; return pm ? pm.totalJSHeapSize : 0; }
  get_ticks_msec() { return Time.get_ticks_msec(); }
  get_ticks_usec() { return Time.get_ticks_usec(); }
  /** Opens a URL in a new tab. Works when it runs within a few seconds of a tap
   *  (browser transient activation; the engine delivers taps in the next frame).
   *  FAILED when the browser blocked the popup. */
  shell_open(uri) {
    uri = String(uri);
    if (!HAS_DOM || typeof G.open !== 'function') return FAILED;
    try {
      const w = G.open(uri, '_blank');
      if (!w) return FAILED;
      try { w.opener = null; } catch { /* cross-origin */ }
      return OK;
    } catch { return FAILED; }
  }
  shell_show_in_file_manager(_path) { return FAILED; }
  request_permission(_name) { return true; }
  request_permissions() { return true; }
  get_granted_permissions() { return []; }
  revoke_granted_permissions() {}
  get_environment(_var) { return ''; }
  has_environment(_var) { return false; }
  set_environment() {}
  unset_environment() {}
  execute() { return -1; }
  execute_with_pipe() { return {}; }
  create_process() { return -1; }
  create_instance() { return -1; }
  kill() { return FAILED; }
  is_process_running() { return false; }
  get_process_id() { return 1; }
  get_main_thread_id() { return 1; }
  get_thread_caller_id() { return 1; }
  delay_msec() {}
  delay_usec() {}
  alert(text, title = 'Alert!') { if (HAS_DOM && G.alert) G.alert(`${title}\n${text}`); }
  crash(message) { throw new Error(message); }
  open_midi_inputs() {}
  close_midi_inputs() {}
  get_connected_midi_inputs() { return []; }
  is_keycode_unicode(code) { return code >= 32 && code < 0x400000; }
  get_keycode_string(code) { return code >= 32 && code < 0x110000 ? String.fromCodePoint(code) : ''; }
  set_restart_on_exit() {}
  is_restart_on_exit_set() { return false; }
  move_to_trash() { return FAILED; }
  set_use_file_access_save_and_swap() {}
  get_system_fonts() { return []; }
  get_stdin_type() { return 0; }
}
export const OS = new _OS();

let _prefix = null;
/** "dhaba_rush:" from application/config/name: the key prefix for user:// files. */
export function storage_prefix() {
  if (_prefix === null) {
    const name = String(ProjectSettings.get_setting('application/config/name', 'godot'));
    _prefix = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') + ':';
  }
  return _prefix;
}
export function random_bytes(n) {
  const out = new Uint8Array(n);
  const c = G.crypto;
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(out);
  else for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
  return out;
}
function random_hex(n) { return [...random_bytes(n)].map(b => b.toString(16).padStart(2, '0')).join(''); }

// ------------------------------------------------------------------ Time
const SECONDS_PER_DAY = 86400;
const MONTH_DAYS = [[31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31], [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]];
const is_leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const floor_div = (a, b) => Math.floor(a / b);
const pmod = (a, b) => ((a % b) + b) % b;
// Proleptic Gregorian <-> days since 1970-01-01 (H. Hinnant's algorithms).
function days_from_civil(y, m, d) {
  y -= m <= 2 ? 1 : 0;
  const era = floor_div(y, 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}
function civil_from_days(z) {
  z += 719468;
  const era = floor_div(z, 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  return [y + (m <= 2 ? 1 : 0), m, d];
}
const pad = (v, n) => (v < 0 ? '-' + String(-v).padStart(n - 1, '0') : String(v).padStart(n, '0'));
const to_int = (v) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? n : 0; };

/** Godot's checks (VALIDATE_YMDHMS): an error message, or '' when the fields are valid. */
function validate_ymdhms(year, month, day, hour, minute, second) {
  if (month === 0) return `Invalid month value of: ${month}, months are 1-indexed and cannot be 0. See the Time.Month enum for valid values.`;
  if (month < 0) return `Invalid month value of: ${month}.`;
  if (month > 12) return `Invalid month value of: ${month}.`;
  if (hour > 23 || hour < 0) return `Invalid hour value of: ${hour}.`;
  if (minute > 59 || minute < 0) return `Invalid minute value of: ${minute}.`;
  if (second > 59 || second < 0) return `Invalid second value of: ${second}.`;
  if (day === 0) return `Invalid day value of: ${day}, days are 1-indexed and cannot be 0.`;
  if (day > MONTH_DAYS[is_leap(year) ? 1 : 0][month - 1]) return `Invalid day value of: ${day} which is larger than the maximum for this month.`;
  return '';
}
function parse_iso(s) {
  s = String(s);
  let year = 1970, month = 1, day = 1, hour = 0, minute = 0, second = 0;
  let date = '', time = '', has_date = false, has_time = false;
  const split_ints = (x, d) => x.split(d).filter(p => p !== '').map(p => { const m = /^[-+]?\d+/.exec(p.trim()); return m ? parseInt(m[0], 10) : 0; });
  if (s.indexOf('T') > 0) { has_date = has_time = true; const a = s.split('T'); if (a.length < 2) return null; date = a[0]; time = a[1]; }
  else if (s.indexOf(' ') > 0) { has_date = has_time = true; const a = s.split(' '); if (a.length < 2) return null; date = a[0]; time = a[1]; }
  else if (s.indexOf('-', 1) > 0) { has_date = true; date = s; }
  else if (s.indexOf(':') > 0) { has_time = true; time = s; }
  if (has_date) {
    const a = split_ints(date, '-');
    if (a.length < 3) { push_error('Invalid ISO 8601 date string.'); return null; }
    [year, month, day] = a;
    if (s.indexOf('-') === 0) year = -year;
  }
  if (has_time) {
    const a = split_ints(time, ':');
    if (a.length < 3) { push_error('Invalid ISO 8601 time string.'); return null; }
    [hour, minute, second] = a;
  }
  return { year, month, day, hour, minute, second };
}

class _Time extends GObject {
  constructor() {
    super();
    Object.assign(this, {
      MONTH_JANUARY: 1, MONTH_FEBRUARY: 2, MONTH_MARCH: 3, MONTH_APRIL: 4, MONTH_MAY: 5, MONTH_JUNE: 6,
      MONTH_JULY: 7, MONTH_AUGUST: 8, MONTH_SEPTEMBER: 9, MONTH_OCTOBER: 10, MONTH_NOVEMBER: 11, MONTH_DECEMBER: 12,
      WEEKDAY_SUNDAY: 0, WEEKDAY_MONDAY: 1, WEEKDAY_TUESDAY: 2, WEEKDAY_WEDNESDAY: 3, WEEKDAY_THURSDAY: 4,
      WEEKDAY_FRIDAY: 5, WEEKDAY_SATURDAY: 6,
    });
  }
  get_ticks_msec() { return Math.floor(now_ms()); }
  get_ticks_usec() { return Math.floor(now_ms() * 1000); }
  /** Seconds since the epoch, with the fraction (Godot: double). */
  get_unix_time_from_system() { return Date.now() / 1000; }

  get_datetime_dict_from_unix_time(unix) {
    unix = to_int(unix);
    const day_number = floor_div(unix, SECONDS_PER_DAY);
    const t = unix - day_number * SECONDS_PER_DAY;
    const [y, m, d] = civil_from_days(day_number);
    return { year: y, month: m, day: d, weekday: pmod(day_number + 4, 7),
      hour: Math.floor(t / 3600), minute: Math.floor(t / 60) % 60, second: t % 60 };
  }
  get_date_dict_from_unix_time(unix) {
    const dt = this.get_datetime_dict_from_unix_time(unix);
    return { year: dt.year, month: dt.month, day: dt.day, weekday: dt.weekday };
  }
  get_time_dict_from_unix_time(unix) {
    const dt = this.get_datetime_dict_from_unix_time(unix);
    return { hour: dt.hour, minute: dt.minute, second: dt.second };
  }
  get_datetime_string_from_unix_time(unix, use_space = false) {
    const d = this.get_datetime_dict_from_unix_time(unix);
    return `${pad(d.year, 4)}-${pad(d.month, 2)}-${pad(d.day, 2)}${use_space ? ' ' : 'T'}${pad(d.hour, 2)}:${pad(d.minute, 2)}:${pad(d.second, 2)}`;
  }
  get_date_string_from_unix_time(unix) {
    const d = this.get_datetime_dict_from_unix_time(unix);
    return `${pad(d.year, 4)}-${pad(d.month, 2)}-${pad(d.day, 2)}`;
  }
  get_time_string_from_unix_time(unix) {
    const d = this.get_datetime_dict_from_unix_time(unix);
    return `${pad(d.hour, 2)}:${pad(d.minute, 2)}:${pad(d.second, 2)}`;
  }
  /** Missing keys default to 1970-01-01 00:00:00; invalid fields -> error and 0. */
  get_unix_time_from_datetime_dict(dt) {
    if (dt == null || (dt instanceof Map ? dt.size === 0 : Object.keys(dt).length === 0)) {
      push_error('Invalid datetime Dictionary: Dictionary is empty');
      return 0;
    }
    const g = (k, def) => (dt != null && (dt instanceof Map ? dt.has(k) : Object.prototype.hasOwnProperty.call(dt, k)))
      ? to_int(dt instanceof Map ? dt.get(k) : dt[k]) : def;
    const year = g('year', 1970), month = g('month', 1), day = g('day', 1);
    const hour = g('hour', 0), minute = g('minute', 0), second = g('second', 0);
    const err = validate_ymdhms(year, month, day, hour, minute, second);
    if (err) { push_error(err); return 0; }
    return days_from_civil(year, month, day) * SECONDS_PER_DAY + hour * 3600 + minute * 60 + second;
  }
  get_datetime_dict_from_datetime_string(s, weekday = true) {
    const p = parse_iso(s);
    if (!p) return {};
    const out = { year: p.year, month: p.month, day: p.day };
    if (weekday) {
      const err = validate_ymdhms(p.year, p.month, p.day, 0, 0, 0);
      if (err) { push_error(err); return {}; }
      out.weekday = pmod(days_from_civil(p.year, p.month, p.day) + 4, 7);
    }
    out.hour = p.hour; out.minute = p.minute; out.second = p.second;
    return out;
  }
  get_datetime_string_from_datetime_dict(dt, use_space) {
    if (dt == null || Object.keys(dt).length === 0) { push_error('Invalid datetime Dictionary: Dictionary is empty'); return ''; }
    const g = (k, def) => (dt != null && Object.prototype.hasOwnProperty.call(dt, k)) ? to_int(dt[k]) : def;
    const year = g('year', 1970), month = g('month', 1), day = g('day', 1);
    const hour = g('hour', 0), minute = g('minute', 0), second = g('second', 0);
    const err = validate_ymdhms(year, month, day, hour, minute, second);
    if (err) { push_error(err); return ''; }
    return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}${use_space ? ' ' : 'T'}${pad(hour, 2)}:${pad(minute, 2)}:${pad(second, 2)}`;
  }
  get_unix_time_from_datetime_string(s) {
    const p = parse_iso(s);
    if (!p) return 0;
    const err = validate_ymdhms(p.year, p.month, p.day, p.hour, p.minute, p.second);
    if (err) { push_error(err); return 0; }
    return days_from_civil(p.year, p.month, p.day) * SECONDS_PER_DAY + p.hour * 3600 + p.minute * 60 + p.second;
  }
  get_offset_string_from_offset_minutes(m) {
    m = to_int(m);
    const sign = m < 0 ? '-' : '+';
    m = Math.abs(m);
    return `${sign}${pad(Math.floor(m / 60), 2)}:${pad(m % 60, 2)}`;
  }

  _sys(utc) {
    const d = new Date();
    if (utc) {
      return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: d.getUTCDay(),
        hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds(), dst: false };
    }
    const jan = new Date(d.getFullYear(), 0, 1).getTimezoneOffset();
    const jul = new Date(d.getFullYear(), 6, 1).getTimezoneOffset();
    return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), weekday: d.getDay(),
      hour: d.getHours(), minute: d.getMinutes(), second: d.getSeconds(), dst: d.getTimezoneOffset() < Math.max(jan, jul) };
  }
  get_datetime_dict_from_system(utc = false) { return this._sys(utc); }
  get_date_dict_from_system(utc = false) {
    const s = this._sys(utc);
    return { year: s.year, month: s.month, day: s.day, weekday: s.weekday };
  }
  get_time_dict_from_system(utc = false) {
    const s = this._sys(utc);
    return { hour: s.hour, minute: s.minute, second: s.second };
  }
  get_datetime_string_from_system(utc = false, use_space = false) {
    const s = this._sys(utc);
    return `${pad(s.year, 4)}-${pad(s.month, 2)}-${pad(s.day, 2)}${use_space ? ' ' : 'T'}${pad(s.hour, 2)}:${pad(s.minute, 2)}:${pad(s.second, 2)}`;
  }
  get_date_string_from_system(utc = false) {
    const s = this._sys(utc);
    return `${pad(s.year, 4)}-${pad(s.month, 2)}-${pad(s.day, 2)}`;
  }
  get_time_string_from_system(utc = false) {
    const s = this._sys(utc);
    return `${pad(s.hour, 2)}:${pad(s.minute, 2)}:${pad(s.second, 2)}`;
  }
  /** {bias: minutes east of UTC (IST = 330), name}. */
  get_time_zone_from_system() {
    const bias = -new Date().getTimezoneOffset();
    let name = '';
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(new Date());
      const tz = parts.find(p => p.type === 'timeZoneName');
      if (tz) name = tz.value;
    } catch { name = ''; }
    if (!name) name = 'UTC' + this.get_offset_string_from_offset_minutes(bias);
    return { bias, name };
  }
}
export const Time = new _Time();

// ------------------------------------------------------------------ Engine
class _Engine extends GObject {
  constructor() {
    super();
    this.max_fps = 0;                  // engine.js caps the frame loop when > 0
    this.print_error_messages = true;
    this.print_to_stdout = true;
    this.physics_jitter_fix = 0.5;
    this._ts = 1;
    this._tps = 30;
    this._max_steps = 8;
    this._frames_drawn = 0;
    this._fps = 0;
    this._fps_n = 0;
    this._fps_t0 = -1;
    this._singletons = new Map();
    this._phys_frames = 0;
    this._phys_hooked = null;
  }
  /** Engine.time_scale lives on SceneTree.time_scale. */
  get time_scale() { const t = SceneTree.instance; return t ? t.time_scale : this._ts; }
  set time_scale(v) { this._ts = +v; const t = SceneTree.instance; if (t) t.time_scale = +v; }
  get physics_ticks_per_second() { const t = SceneTree.instance; return t ? t.physics_ticks_per_second : this._tps; }
  set physics_ticks_per_second(v) { this._tps = v | 0; const t = SceneTree.instance; if (t) t.physics_ticks_per_second = v | 0; }
  get max_physics_steps_per_frame() { const t = SceneTree.instance; return t ? t.max_physics_steps : this._max_steps; }
  set max_physics_steps_per_frame(v) { this._max_steps = v | 0; const t = SceneTree.instance; if (t) t.max_physics_steps = v | 0; }
  set_time_scale(v) { this.time_scale = v; }
  get_time_scale() { return this.time_scale; }
  set_max_fps(v) { this.max_fps = v | 0; }
  get_max_fps() { return this.max_fps; }
  get_main_loop() { return SceneTree.instance; }
  get_process_frames() { const t = SceneTree.instance; return t ? t._frames : 0; }
  get_physics_frames() {
    const t = SceneTree.instance;
    if (t && this._phys_hooked !== t) {
      this._phys_hooked = t;
      t.physics_frame.connect(() => { this._phys_frames++; });
    }
    return this._phys_frames;
  }
  get_frames_drawn() { return this._frames_drawn; }
  get_frames_per_second() { return this._fps; }
  get_physics_interpolation_fraction() {
    const t = SceneTree.instance;
    return t ? Math.min(1, Math.max(0, t._physics_acc * t.physics_ticks_per_second)) : 0;
  }
  is_in_physics_frame() { return false; }
  /** engine.js: one rendered frame (now in ms); keeps a 1 s FPS average. */
  _frame_drawn(now = now_ms()) {
    this._frames_drawn++;
    if (this._fps_t0 < 0) { this._fps_t0 = now; this._fps_n = 0; return; }
    this._fps_n++;
    const dt = now - this._fps_t0;
    if (dt >= 1000) { this._fps = Math.round(this._fps_n * 1000 / dt); this._fps_t0 = now; this._fps_n = 0; }
  }
  has_singleton(name) { return this._singletons.has(String(name)); }
  get_singleton(name) {
    const s = this._singletons.get(String(name));
    if (!s) { push_error(`Failed to retrieve non-existent singleton '${name}'.`); return null; }
    return s;
  }
  register_singleton(name, obj) { this._singletons.set(String(name), obj); }
  unregister_singleton(name) { this._singletons.delete(String(name)); }
  get_singleton_list() { return [...this._singletons.keys()]; }
  is_editor_hint() { return false; }
  is_embedded_in_editor() { return false; }
  is_printing_error_messages() { return this.print_error_messages; }
  get_architecture_name() { return 'wasm32'; }
  get_version_info() {
    return { major: 4, minor: 7, patch: 2, hex: 0x040702, status: 'stable', build: 'official',
      hash: 'ed1daf0bf001b61586d9930840f2f1394092c079',
      timestamp: 0, string: '4.7.2-stable (official)' };
  }
  get_author_info() { return {}; }
  get_copyright_info() { return []; }
  get_donor_info() { return {}; }
  get_license_info() { return {}; }
  get_license_text() { return ''; }
  get_write_movie_path() { return ''; }
  get_script_language_count() { return 1; }
  capture_script_backtraces() { return []; }
}
export const Engine = new _Engine();

// ------------------------------------------------------------------ DisplayServer
let _safe_probe = null;
function safe_insets_css() {
  if (!HAS_DOM || !G.document.body) return { l: 0, t: 0, r: 0, b: 0 };
  try {
    if (!_safe_probe) {
      _safe_probe = G.document.createElement('div');
      _safe_probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
        'padding-top:env(safe-area-inset-top,0px);padding-right:env(safe-area-inset-right,0px);' +
        'padding-bottom:env(safe-area-inset-bottom,0px);padding-left:env(safe-area-inset-left,0px);';
      G.document.body.appendChild(_safe_probe);
    }
    const cs = G.getComputedStyle(_safe_probe);
    return { l: parseFloat(cs.paddingLeft) || 0, t: parseFloat(cs.paddingTop) || 0,
      r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0 };
  } catch { return { l: 0, t: 0, r: 0, b: 0 }; }
}
const css_size = () => (HAS_DOM ? [G.innerWidth || 0, G.innerHeight || 0] : [720, 1280]);
/** Device pixels per CSS pixel as the engine uses it (devicePixelRatio, capped at 2). */
function px_ratio() {
  const t = SceneTree.instance;
  const [cw] = css_size();
  if (t && t.root && t.root._win && cw > 0) return t.root._win.x / cw;
  return Math.min(G.devicePixelRatio || 1, 2);
}

class _DisplayServer extends GObject {
  constructor() {
    super();
    Object.assign(this, {
      SCREEN_LANDSCAPE: 0, SCREEN_PORTRAIT: 1, SCREEN_REVERSE_LANDSCAPE: 2, SCREEN_REVERSE_PORTRAIT: 3,
      SCREEN_SENSOR_LANDSCAPE: 4, SCREEN_SENSOR_PORTRAIT: 5, SCREEN_SENSOR: 6,
      WINDOW_MODE_WINDOWED: 0, WINDOW_MODE_MINIMIZED: 1, WINDOW_MODE_MAXIMIZED: 2, WINDOW_MODE_FULLSCREEN: 3,
      WINDOW_MODE_EXCLUSIVE_FULLSCREEN: 4,
      MAIN_WINDOW_ID: 0, INVALID_WINDOW_ID: -1, SCREEN_OF_MAIN_WINDOW: -1, SCREEN_PRIMARY: -2,
      SCREEN_WITH_MOUSE_FOCUS: -4, SCREEN_WITH_KEYBOARD_FOCUS: -3,
      KEYBOARD_TYPE_DEFAULT: 0, KEYBOARD_TYPE_MULTILINE: 1, KEYBOARD_TYPE_NUMBER: 2,
      KEYBOARD_TYPE_NUMBER_DECIMAL: 3, KEYBOARD_TYPE_PHONE: 4, KEYBOARD_TYPE_EMAIL_ADDRESS: 5,
      KEYBOARD_TYPE_PASSWORD: 6, KEYBOARD_TYPE_URL: 7,
      VSYNC_DISABLED: 0, VSYNC_ENABLED: 1, VSYNC_ADAPTIVE: 2, VSYNC_MAILBOX: 3,
      FEATURE_GLOBAL_MENU: 0, FEATURE_SUBWINDOWS: 1, FEATURE_TOUCHSCREEN: 2, FEATURE_MOUSE: 3, FEATURE_MOUSE_WARP: 4,
      FEATURE_CLIPBOARD: 5, FEATURE_VIRTUAL_KEYBOARD: 6, FEATURE_CURSOR_SHAPE: 7, FEATURE_CUSTOM_CURSOR_SHAPE: 8,
      FEATURE_HIDPI: 12, FEATURE_ORIENTATION: 15,
    });
    this._clip = '';
    this._title = '';
    this._keep_on = true;
    this._orientation = 1;
  }
  get_name() { return 'web'; }
  has_feature(f) {
    switch (f) {
      case this.FEATURE_TOUCHSCREEN: return device().touch;
      case this.FEATURE_CLIPBOARD: return true;
      case this.FEATURE_VIRTUAL_KEYBOARD: return device().mobile;
      case this.FEATURE_MOUSE: case this.FEATURE_CURSOR_SHAPE: return !device().mobile;
      case this.FEATURE_HIDPI: return true;
      default: return false;
    }
  }
  /** Window size in device pixels (what the engine renders at). */
  window_get_size(_id = 0) {
    const t = SceneTree.instance;
    if (t && t.root && t.root._win) return new Vector2i(t.root._win.x, t.root._win.y);
    const [w, h] = css_size();
    const r = px_ratio();
    return new Vector2i(Math.round(w * r), Math.round(h * r));
  }
  window_get_size_with_decorations(id = 0) { return this.window_get_size(id); }
  window_get_position(_id = 0) { return new Vector2i(0, 0); }
  window_set_size() {}
  window_set_position() {}
  window_get_mode() { return HAS_DOM && G.document.fullscreenElement ? 3 : 0; }
  window_set_mode(mode) {
    if (!HAS_DOM) return;
    try {
      if (mode === 3 || mode === 4) G.document.documentElement.requestFullscreen?.();
      else if (G.document.fullscreenElement) G.document.exitFullscreen?.();
    } catch { /* needs a gesture */ }
  }
  window_set_title(title) { this._title = String(title); if (HAS_DOM) G.document.title = this._title; }
  window_get_title() { return HAS_DOM ? G.document.title : this._title; }
  window_set_vsync_mode() {}
  window_get_vsync_mode() { return 1; }
  window_is_focused() { return HAS_DOM ? G.document.hasFocus() : true; }
  window_request_attention() {}
  window_move_to_foreground() {}
  window_set_min_size() {}
  window_get_min_size() { return new Vector2i(0, 0); }
  window_get_safe_title_margins() { return new Vector2i(0, 0); }
  window_set_input_event_callback() {}
  get_screen_count() { return 1; }
  get_primary_screen() { return 0; }
  get_keyboard_focus_screen() { return 0; }
  screen_get_size(_s = -1) {
    const r = Math.min(G.devicePixelRatio || 1, 2);
    const sc = G.screen;
    const [w, h] = css_size();
    return new Vector2i(Math.round((sc ? sc.width : w) * r), Math.round((sc ? sc.height : h) * r));
  }
  screen_get_usable_rect(s = -1) { const z = this.screen_get_size(s); return new Rect2i(0, 0, z.x, z.y); }
  screen_get_position() { return new Vector2i(0, 0); }
  screen_get_scale(_s = -1) { return G.devicePixelRatio || 1; }
  screen_get_max_scale() { return G.devicePixelRatio || 1; }
  screen_get_dpi(_s = -1) { return Math.round(96 * (G.devicePixelRatio || 1)); }
  screen_get_refresh_rate() { return 60; }
  screen_is_touchscreen() { return device().touch; }
  screen_set_orientation(o) { this._orientation = o; }
  screen_get_orientation() {
    try {
      const t = G.screen && G.screen.orientation && G.screen.orientation.type;
      if (t) return t.startsWith('portrait') ? (t.endsWith('secondary') ? 3 : 1) : (t.endsWith('secondary') ? 2 : 0);
    } catch { /* ignore */ }
    const [w, h] = css_size();
    return h >= w ? 1 : 0;
  }
  screen_set_keep_on(on) {
    this._keep_on = !!on;
    try {
      const n = nav();
      if (on && n && n.wakeLock && !this._lock) n.wakeLock.request('screen').then(l => { this._lock = l; }, () => {});
      else if (!on && this._lock) { this._lock.release(); this._lock = null; }
    } catch { /* ignore */ }
  }
  screen_is_kept_on() { return this._keep_on; }
  /** The safe area in window pixels (from CSS env(safe-area-inset-*)). */
  get_display_safe_area() {
    const win = this.window_get_size();
    const [cw] = css_size();
    const s = cw > 0 ? win.x / cw : 1;
    const i = safe_insets_css();
    const l = Math.round(i.l * s), t = Math.round(i.t * s);
    const r = Math.round(i.r * s), b = Math.round(i.b * s);
    return new Rect2i(l, t, Math.max(0, win.x - l - r), Math.max(0, win.y - t - b));
  }
  get_display_cutouts() { return []; }
  clipboard_set(text) {
    this._clip = String(text);
    const n = nav();
    try {
      if (n && n.clipboard && n.clipboard.writeText) { n.clipboard.writeText(this._clip).catch(() => this._copy_fallback()); return; }
    } catch { /* fall back */ }
    this._copy_fallback();
  }
  _copy_fallback() {
    if (!HAS_DOM) return;
    try {
      const ta = G.document.createElement('textarea');
      ta.value = this._clip;
      ta.style.cssText = 'position:fixed;left:-1000px;top:0;opacity:0;';
      G.document.body.appendChild(ta);
      ta.select();
      G.document.execCommand('copy');
      ta.remove();
    } catch { /* ignore */ }
  }
  clipboard_get() { return this._clip; }
  clipboard_has() { return this._clip !== ''; }
  clipboard_set_primary(t) { this._clip = String(t); }
  clipboard_get_primary() { return this._clip; }
  virtual_keyboard_show() {}
  virtual_keyboard_hide() {}
  virtual_keyboard_get_height() { return 0; }
  mouse_set_mode(m) { Input.mouse_mode = m; }
  mouse_get_mode() { return Input.mouse_mode; }
  mouse_get_position() { return new Vector2i(Input._mouse_px.x, Input._mouse_px.y); }
  mouse_get_button_state() { return Input._buttons; }
  cursor_set_shape(s) { Input.set_default_cursor_shape(s); }
  cursor_get_shape() { return Input._cursor; }
  get_swap_cancel_ok() { return false; }
  tts_is_speaking() { return false; }
  tts_get_voices() { return []; }
  tts_speak() {}
  tts_stop() {}
  is_dark_mode_supported() { return HAS_DOM && !!G.matchMedia; }
  is_dark_mode() { try { return !!(G.matchMedia && G.matchMedia('(prefers-color-scheme: dark)').matches); } catch { return false; } }
  get_accent_color() { return new Color(0, 0, 0, 0); }
  process_events() {}
  force_process_and_drop_events() {}
}
export const DisplayServer = new _DisplayServer();

// ------------------------------------------------------------------ Input (singleton state)
const CURSORS = ['default', 'text', 'pointer', 'crosshair', 'wait', 'progress', 'move', 'ns-resize', 'ew-resize',
  'nesw-resize', 'nwse-resize', 'move', 'row-resize', 'col-resize', 'not-allowed', 'help'];

class _Input extends GObject {
  constructor() {
    super();
    this.add_signals('joy_connection_changed');
    Object.assign(this, {
      MOUSE_MODE_VISIBLE: 0, MOUSE_MODE_HIDDEN: 1, MOUSE_MODE_CAPTURED: 2, MOUSE_MODE_CONFINED: 3,
      MOUSE_MODE_CONFINED_HIDDEN: 4,
      CURSOR_ARROW: 0, CURSOR_IBEAM: 1, CURSOR_POINTING_HAND: 2, CURSOR_CROSS: 3, CURSOR_WAIT: 4, CURSOR_BUSY: 5,
      CURSOR_DRAG: 6, CURSOR_CAN_DROP: 7, CURSOR_FORBIDDEN: 8, CURSOR_VSIZE: 9, CURSOR_HSIZE: 10,
      CURSOR_BDIAGSIZE: 11, CURSOR_FDIAGSIZE: 12, CURSOR_MOVE: 13, CURSOR_VSPLIT: 14, CURSOR_HSPLIT: 15, CURSOR_HELP: 16,
    });
    this._mouse_mode = 0;
    this.use_accumulated_input = true;
    this.emulate_touch_from_mouse = !!ProjectSettings.get_setting('input_devices/pointing/emulate_touch_from_mouse', false);
    this.emulate_mouse_from_touch = true;
    this._buttons = 0;          // MouseButtonMask
    this._keys = new Set();     // keycodes / physical codes
    this._mouse_px = new Vector2(0, 0);
    this._vel = new Vector2(0, 0);
    this._last_move_t = 0;
    this._cursor = 0;
    this._parse_hook = null;    // input.js: (event) => void
    this._pending = [];
    this._listening = false;
    this._listen();
  }
  get mouse_mode() { return this._mouse_mode; }
  set mouse_mode(m) {
    this._mouse_mode = m | 0;
    if (!HAS_DOM) return;
    try {
      const c = G.document.querySelector('#ui') || G.document.body;
      if (m === 2 && c.requestPointerLock) c.requestPointerLock();
      else if (G.document.pointerLockElement) G.document.exitPointerLock();
      if (c && c.style) c.style.cursor = (m === 1 || m === 4) ? 'none' : CURSORS[this._cursor] || 'default';
    } catch { /* ignore */ }
  }
  set_mouse_mode(m) { this.mouse_mode = m; }
  get_mouse_mode() { return this.mouse_mode; }
  set_default_cursor_shape(shape = 0) {
    this._cursor = shape | 0;
    if (!HAS_DOM) return;
    try {
      const c = G.document.querySelector('#ui') || G.document.body;
      if (c && c.style && this._mouse_mode !== 1) c.style.cursor = CURSORS[this._cursor] || 'default';
    } catch { /* ignore */ }
  }
  get_current_cursor_shape() { return this._cursor; }
  set_custom_mouse_cursor() {}
  is_mouse_button_pressed(button) { return button >= 1 && button <= 32 ? !!(this._buttons & (1 << (button - 1))) : false; }
  get_mouse_button_mask() { return this._buttons; }
  /** Pointer velocity in window pixels per second (last motion, decays to 0 after 100 ms still). */
  get_last_mouse_velocity() {
    if (now_ms() - this._last_move_t > 100) return new Vector2(0, 0);
    return this._vel.copy();
  }
  get_last_mouse_screen_velocity() { return this.get_last_mouse_velocity(); }
  is_key_pressed(code) { return this._keys.has(code); }
  is_physical_key_pressed(code) { return this._keys.has(code); }
  is_key_label_pressed(code) { return this._keys.has(code); }
  is_anything_pressed() { return this._buttons !== 0 || this._keys.size > 0; }
  // No InputMap actions in this project.
  is_action_pressed() { return false; }
  is_action_just_pressed() { return false; }
  is_action_just_released() { return false; }
  get_action_strength() { return 0; }
  get_action_raw_strength() { return 0; }
  get_axis() { return 0; }
  get_vector() { return new Vector2(0, 0); }
  action_press() {}
  action_release() {}
  is_joy_button_pressed() { return false; }
  get_connected_joypads() { return []; }
  get_joy_axis() { return 0; }
  get_accelerometer() { return new Vector2(0, 0); }
  get_gravity() { return new Vector2(0, 0); }
  get_gyroscope() { return new Vector2(0, 0); }
  get_magnetometer() { return new Vector2(0, 0); }
  warp_mouse() {}
  flush_buffered_events() {}
  /** Haptics: navigator.vibrate (Android browsers; iOS Safari has none). */
  vibrate_handheld(duration_ms = 500, _amplitude = -1.0) {
    const n = nav();
    try { if (n && typeof n.vibrate === 'function') n.vibrate(Math.max(0, duration_ms | 0)); } catch { /* ignore */ }
  }
  /** Synthetic input (Godot: feeds the event through the normal dispatch).
   *  input.js installs Input._parse_hook; events sent before that wait for it. */
  parse_input_event(event) {
    if (!event) return;
    this._note_event(event);
    if (typeof this._parse_hook === 'function') this._parse_hook(event);
    else {
      this._pending.push(event);
      warn_once('input_hook', 'Input.parse_input_event: no input.js hook yet (Input._parse_hook); event queued.');
    }
  }
  /** input.js: set the hook and receive the queued events. */
  _set_parse_hook(fn) {
    this._parse_hook = fn;
    const q = this._pending.splice(0);
    for (const e of q) fn(e);
  }
  /** Keeps the button / key state in step with an InputEvent (duck-typed). */
  _note_event(e) {
    if (e.button_index !== undefined && e.pressed !== undefined) {
      const bit = 1 << (e.button_index - 1);
      if (e.button_index >= 1 && e.button_index <= 5) this._buttons = e.pressed ? (this._buttons | bit) : (this._buttons & ~bit);
    } else if (e.button_mask !== undefined && e.relative !== undefined) {
      this._buttons = e.button_mask | 0;
    }
    if (e.keycode !== undefined && e.pressed !== undefined) {
      if (e.pressed) this._keys.add(e.keycode); else this._keys.delete(e.keycode);
    }
  }
  _listen() {
    if (this._listening || !HAS_DOM || typeof G.addEventListener !== 'function') return;
    this._listening = true;
    const opt = { capture: true, passive: true };
    const btn = (b) => (b === 0 ? 1 : b === 1 ? 3 : b === 2 ? 2 : b + 1);   // DOM -> Godot MouseButton
    G.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' || e.isPrimary) this._buttons |= 1 << (btn(e.button) - 1); }, opt);
    G.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse' || e.isPrimary) this._buttons &= ~(1 << (btn(e.button) - 1)); }, opt);
    G.addEventListener('pointercancel', () => { this._buttons = 0; }, opt);
    G.addEventListener('blur', () => { this._buttons = 0; this._keys.clear(); }, opt);
    G.addEventListener('pointermove', (e) => {
      const r = px_ratio();
      const p = new Vector2(e.clientX * r, e.clientY * r);
      const t = now_ms();
      const dt = (t - this._last_move_t) / 1000;
      if (dt > 0 && dt < 0.25) {
        const v = new Vector2((p.x - this._mouse_px.x) / dt, (p.y - this._mouse_px.y) / dt);
        this._vel = this._vel.mul(0.5).add(v.mul(0.5));
      } else this._vel = new Vector2(0, 0);
      this._mouse_px = p;
      this._last_move_t = t;
    }, opt);
    G.addEventListener('keydown', (e) => { this._keys.add(e.keyCode); }, opt);
    G.addEventListener('keyup', (e) => { this._keys.delete(e.keyCode); }, opt);
  }
}
export const Input = new _Input();

// ------------------------------------------------------------------ RenderingServer
class _RenderingServer extends GObject {
  constructor() {
    super();
    this.add_signals('frame_pre_draw', 'frame_post_draw');
    Object.assign(this, {
      RENDERING_INFO_TOTAL_OBJECTS_IN_FRAME: 0, RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME: 1,
      RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME: 2, RENDERING_INFO_TEXTURE_MEM_USED: 3,
      RENDERING_INFO_BUFFER_MEM_USED: 4, RENDERING_INFO_VIDEO_MEM_USED: 5,
      RENDERING_INFO_PIPELINE_COMPILATIONS_CANVAS: 6, RENDERING_INFO_PIPELINE_COMPILATIONS_MESH: 7,
      RENDERING_INFO_PIPELINE_COMPILATIONS_SURFACE: 8, RENDERING_INFO_PIPELINE_COMPILATIONS_DRAW: 9,
      RENDERING_INFO_PIPELINE_COMPILATIONS_SPECIALIZATION: 10,
    });
    this._gl = null;           // engine.js: the WebGL context
    this._adapter = null;
    this._info = { objects: 0, primitives: 0, draw_calls: 0, texture_mem: 0, buffer_mem: 0 };
    this._clear_color = ProjectSettings.get_setting('rendering/environment/defaults/default_clear_color', new Color(0.3, 0.3, 0.3, 1));
    this.render_loop_enabled = true;
  }
  _adapter_info() {
    if (this._adapter) return this._adapter;
    let gl = this._gl, temp = null;
    if (!gl && HAS_DOM) {
      try { temp = G.document.createElement('canvas'); gl = temp.getContext('webgl2') || temp.getContext('webgl'); } catch { gl = null; }
    }
    let name = '', vendor = '';
    if (gl) {
      try {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '');
        vendor = String(ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR) || '');
      } catch { /* ignore */ }
      if (temp) { try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* ignore */ } }
    }
    if (!gl) return { name: '', vendor: '' };   // not cached: the engine may set _gl later
    this._adapter = { name, vendor };
    return this._adapter;
  }
  /** The GL renderer string (unmasked when the browser allows it), e.g. "ANGLE (ARM, Mali-G52 ...)". */
  get_video_adapter_name() { return this._adapter_info().name; }
  get_video_adapter_vendor() { return this._adapter_info().vendor; }
  get_video_adapter_type() { return 0; }
  get_video_adapter_api_version() { return this._gl && typeof G.WebGL2RenderingContext !== 'undefined' && this._gl instanceof G.WebGL2RenderingContext ? '3.0' : '2.0'; }
  get_current_rendering_driver_name() { return 'opengl3'; }
  get_current_rendering_method() { return 'gl_compatibility'; }
  get_rendering_device() { return null; }
  create_local_rendering_device() { return null; }
  /** engine.js: per-frame numbers from THREE.WebGLRenderer.info. */
  _render_info(info) { Object.assign(this._info, info); }
  get_rendering_info(what) {
    switch (what) {
      case 0: return this._info.objects;
      case 1: return this._info.primitives;
      case 2: return this._info.draw_calls;
      case 3: return this._info.texture_mem;
      case 4: return this._info.buffer_mem;
      case 5: return this._info.texture_mem + this._info.buffer_mem;
      default: return 0;
    }
  }
  set_default_clear_color(c) { this._clear_color = c.copy ? c.copy() : c; }
  get_default_clear_color() { return this._clear_color.copy ? this._clear_color.copy() : this._clear_color; }
  force_draw() {}
  force_sync() {}
  has_changed() { return true; }
  is_on_render_thread() { return true; }
  call_on_render_thread(fn) { fn(); }
  get_frame_setup_time_cpu() { return 0; }
  set_debug_generate_wireframes() {}
}
export const RenderingServer = new _RenderingServer();

// ------------------------------------------------------------------ Performance
const MONITORS = ['TIME_FPS', 'TIME_PROCESS', 'TIME_PHYSICS_PROCESS', 'TIME_NAVIGATION_PROCESS', 'MEMORY_STATIC',
  'MEMORY_STATIC_MAX', 'MEMORY_MESSAGE_BUFFER_MAX', 'OBJECT_COUNT', 'OBJECT_RESOURCE_COUNT', 'OBJECT_NODE_COUNT',
  'OBJECT_ORPHAN_NODE_COUNT', 'RENDER_TOTAL_OBJECTS_IN_FRAME', 'RENDER_TOTAL_PRIMITIVES_IN_FRAME',
  'RENDER_TOTAL_DRAW_CALLS_IN_FRAME', 'RENDER_VIDEO_MEM_USED', 'RENDER_TEXTURE_MEM_USED', 'RENDER_BUFFER_MEM_USED',
  'PHYSICS_2D_ACTIVE_OBJECTS', 'PHYSICS_2D_COLLISION_PAIRS', 'PHYSICS_2D_ISLAND_COUNT', 'PHYSICS_3D_ACTIVE_OBJECTS',
  'PHYSICS_3D_COLLISION_PAIRS', 'PHYSICS_3D_ISLAND_COUNT', 'AUDIO_OUTPUT_LATENCY'];
class _Performance extends GObject {
  constructor() {
    super();
    MONITORS.forEach((n, i) => { this[n] = i; });
    this._process_time = 0;      // engine.js: seconds spent in the last frame's process step
    this._physics_time = 0;
    this._custom = new Map();
    this._audio_latency = () => 0;   // audio.js
  }
  get_monitor(m) {
    const pm = G.performance && G.performance.memory;
    const t = SceneTree.instance;
    switch (m) {
      case 0: return Engine.get_frames_per_second();
      case 1: return this._process_time;
      case 2: return this._physics_time;
      case 4: return pm ? pm.usedJSHeapSize : 0;
      case 5: return pm ? pm.totalJSHeapSize : 0;
      case 9: return t ? t.get_node_count() : 0;
      case 11: return RenderingServer.get_rendering_info(0);
      case 12: return RenderingServer.get_rendering_info(1);
      case 13: return RenderingServer.get_rendering_info(2);
      case 14: return RenderingServer.get_rendering_info(5);
      case 15: return RenderingServer.get_rendering_info(3);
      case 16: return RenderingServer.get_rendering_info(4);
      case 23: return this._audio_latency();
      default: return 0;
    }
  }
  add_custom_monitor(id, fn, args = []) { this._custom.set(id, [fn, args]); }
  remove_custom_monitor(id) { this._custom.delete(id); }
  has_custom_monitor(id) { return this._custom.has(id); }
  get_custom_monitor(id) { const c = this._custom.get(id); return c ? c[0](...c[1]) : null; }
  get_custom_monitor_names() { return [...this._custom.keys()]; }
  get_monitor_modification_time() { return 0; }
}
export const Performance = new _Performance();

// ------------------------------------------------------------------ ClassDB
class _ClassDB extends GObject {
  constructor() {
    super();
    this._classes = new Map();
  }
  /** Layers register their engine classes: ClassDB.register_class(AudioEffectLowPassFilter). */
  register_class(cls, name = null) {
    if (typeof cls !== 'function') return;
    this._classes.set(name || cls.gd_class || cls.name, cls);
  }
  /** Registers every exported class of a module namespace (other layers' files). */
  register_module(mod) {
    for (const k of Object.keys(mod)) {
      const v = mod[k];
      if (typeof v === 'function' && v.prototype && v.prototype instanceof GObject && !this._classes.has(v.gd_class || k)) {
        this._classes.set(v.gd_class || k, v);
      }
    }
  }
  _get(name) { return this._classes.get(String(name)) || null; }
  class_exists(name) { return this._classes.has(String(name)); }
  can_instantiate(name) { return this._classes.has(String(name)); }
  is_class_enabled(name) { return this._classes.has(String(name)); }
  instantiate(name) {
    const c = this._get(name);
    if (!c) { push_error(`ClassDB.instantiate: class '${name}' does not exist.`); return null; }
    return new c();
  }
  get_class_list() { return [...this._classes.keys()]; }
  get_parent_class(name) {
    const c = this._get(name);
    if (!c) return '';
    const p = Object.getPrototypeOf(c);
    return p && p !== Function.prototype ? (p.gd_class || p.name || '') : '';
  }
  is_parent_class(name, parent) {
    for (let c = this._get(name); c && c !== Function.prototype; c = Object.getPrototypeOf(c)) {
      if ((c.gd_class || c.name) === parent) return true;
    }
    return false;
  }
  get_inheriters_from_class(parent) { return this.get_class_list().filter(n => n !== parent && this.is_parent_class(n, parent)); }
  class_has_method(name, method) { const c = this._get(name); return !!c && typeof c.prototype[method] === 'function'; }
  class_has_signal() { return false; }
  class_get_method_list(name) {
    const c = this._get(name);
    const out = [];
    for (let p = c && c.prototype; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
      for (const k of Object.getOwnPropertyNames(p)) if (k !== 'constructor' && typeof Object.getOwnPropertyDescriptor(p, k).value === 'function') out.push({ name: k });
    }
    return out;
  }
  class_get_property_list() { return []; }
  class_has_integer_constant(name, c) { const k = this._get(name); return !!k && typeof k[c] === 'number'; }
  class_get_integer_constant(name, c) { const k = this._get(name); return k && typeof k[c] === 'number' ? k[c] : 0; }
}
export const ClassDB = new _ClassDB();

// ------------------------------------------------------------------ ThemeDB
class _ThemeDB extends GObject {
  constructor() {
    super();
    this.add_signals('fallback_changed');
    this._fallback_font = null;      // set by game / 2D layer (fallback_font = x)
    this._font_provider = null;      // resources.js: project gui/theme/custom_font (main_font.tres)
    this._default_font = null;       // 2D layer: its built-in default Font
    this.fallback_font_size = 16;
    this.fallback_base_scale = 1.0;
    this.fallback_icon = null;
    this.fallback_stylebox = null;
  }
  /** Godot sets the fallback font from gui/theme/custom_font when the project has one. */
  get fallback_font() {
    if (this._fallback_font) return this._fallback_font;
    const f = this._font_provider ? this._font_provider() : null;
    return f || this._default_font || null;
  }
  set fallback_font(f) { this._fallback_font = f; this.fallback_changed.emit(); }
  get_default_theme() { return null; }
  get_project_theme() { return null; }
}
export const ThemeDB = new _ThemeDB();

// ------------------------------------------------------------------ Geometry2D
const CMP_EPSILON = 0.00001;
const approx = (a, b) => a === b || Math.abs(a - b) < Math.max(CMP_EPSILON * Math.abs(a), CMP_EPSILON);
const V = (x, y) => new Vector2(x, y);
const cross3 = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
const poly_area2 = (p) => { let a = 0; for (let i = 0, n = p.length; i < n; i++) { const q = p[i], r = p[(i + 1) % n]; a += q.x * r.y - r.x * q.y; } return a; };

function seg_seg(fa, ta, fb, tb) {
  const Bx = ta.x - fa.x, By = ta.y - fa.y;
  let Cx = fb.x - fa.x, Cy = fb.y - fa.y;
  let Dx = tb.x - fa.x, Dy = tb.y - fa.y;
  const ab_len = Bx * Bx + By * By;
  if (ab_len <= 0) return null;
  const bnx = Bx / ab_len, bny = By / ab_len;
  const cx = Cx * bnx + Cy * bny, cy = Cy * bnx - Cx * bny;
  const dx = Dx * bnx + Dy * bny, dy = Dy * bnx - Dx * bny;
  Cx = cx; Cy = cy; Dx = dx; Dy = dy;
  if ((Cy < -CMP_EPSILON && Dy < -CMP_EPSILON) || (Cy > CMP_EPSILON && Dy > CMP_EPSILON)) return null;
  if (approx(Cy, Dy)) return null;
  const ab_pos = Dx + (Cx - Dx) * Dy / (Dy - Cy);
  if (ab_pos < 0 || ab_pos > 1) return null;
  return V(fa.x + Bx * ab_pos, fa.y + By * ab_pos);
}
function is_convex(p) {
  const n = p.length;
  if (n < 4) return true;
  let sign = 0;
  for (let i = 0; i < n; i++) {
    const c = cross3(p[i], p[(i + 1) % n], p[(i + 2) % n]);
    if (Math.abs(c) < 1e-12) continue;
    const s = c > 0 ? 1 : -1;
    if (sign === 0) sign = s; else if (s !== sign) return false;
  }
  return true;
}
/** Sutherland-Hodgman: subject clipped by a convex polygon. */
function clip_convex(subject, clip) {
  const ccw = poly_area2(clip) > 0;
  let out = subject.slice();
  for (let i = 0, n = clip.length; i < n && out.length; i++) {
    const a = clip[i], b = clip[(i + 1) % n];
    const inside = (p) => { const c = cross3(a, b, p); return ccw ? c >= -1e-12 : c <= 1e-12; };
    const inter = (p, q) => {
      const r = { x: q.x - p.x, y: q.y - p.y }, s = { x: b.x - a.x, y: b.y - a.y };
      const den = r.x * s.y - r.y * s.x;
      if (den === 0) return V(q.x, q.y);
      const t = ((a.x - p.x) * s.y - (a.y - p.y) * s.x) / den;
      return V(p.x + r.x * t, p.y + r.y * t);
    };
    const inp = out;
    out = [];
    for (let j = 0, m = inp.length; j < m; j++) {
      const cur = inp[j], prev = inp[(j + m - 1) % m];
      const ci = inside(cur), pi = inside(prev);
      if (ci) { if (!pi) out.push(inter(prev, cur)); out.push(cur); } else if (pi) out.push(inter(prev, cur));
    }
  }
  return out;
}
/** Clipper2-like output: points on a 1e-5 grid, no duplicates or collinear points. */
function tidy(poly) {
  const q = (x) => Math.round(x * 1e5) / 1e5;
  let p = poly.map(v => V(q(v.x), q(v.y)));
  let changed = true;
  while (changed && p.length >= 3) {
    changed = false;
    for (let i = 0; i < p.length && p.length >= 3; i++) {
      const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length];
      if ((b.x === a.x && b.y === a.y) || Math.abs(cross3(a, b, c)) < 1e-10) { p.splice(i, 1); changed = true; i--; }
    }
  }
  return p.length >= 3 && Math.abs(poly_area2(p)) > 1e-10 ? p : null;
}

function tri_inside(ax, ay, bx, by, cx, cy, px, py, include_edges) {
  const aX = cx - bx, aY = cy - by, bX = ax - cx, bY = ay - cy, cX = bx - ax, cY = by - ay;
  const apx = px - ax, apy = py - ay, bpx = px - bx, bpy = py - by, cpx = px - cx, cpy = py - cy;
  const a_bp = aX * bpy - aY * bpx, c_ap = cX * apy - cY * apx, b_cp = bX * cpy - bY * cpx;
  return include_edges ? (a_bp > 0 && b_cp > 0 && c_ap > 0) : (a_bp >= 0 && b_cp >= 0 && c_ap >= 0);
}
/** Godot's Triangulate::triangulate (ear clipping, John W. Ratcliff), index for index. */
function triangulate(contour) {
  const n = contour.length;
  if (n < 3) return null;
  const Vx = new Array(n);
  let area = 0;
  for (let p = n - 1, q = 0; q < n; p = q++) area += contour[p].x * contour[q].y - contour[p].y * contour[q].x;
  if (area * 0.5 > 0) for (let v = 0; v < n; v++) Vx[v] = v; else for (let v = 0; v < n; v++) Vx[v] = n - 1 - v;
  let nv = n, relaxed = false, count = 2 * nv;
  const result = [];
  const snip = (u, v, w, nn) => {
    const A = contour[Vx[u]], B = contour[Vx[v]], C = contour[Vx[w]];
    const threshold = relaxed ? -CMP_EPSILON : CMP_EPSILON;
    if (threshold > ((B.x - A.x) * (C.y - A.y)) - ((B.y - A.y) * (C.x - A.x))) return false;
    for (let p = 0; p < nn; p++) {
      if (p === u || p === v || p === w) continue;
      const P = contour[Vx[p]];
      if (tri_inside(A.x, A.y, B.x, B.y, C.x, C.y, P.x, P.y, relaxed)) return false;
    }
    return true;
  };
  for (let v = nv - 1; nv > 2;) {
    if (0 >= (count--)) {
      if (relaxed) return null;
      count = 2 * nv;
      relaxed = true;
    }
    let u = v; if (nv <= u) u = 0;
    v = u + 1; if (nv <= v) v = 0;
    let w = v + 1; if (nv <= w) w = 0;
    if (snip(u, v, w, nv)) {
      result.push(Vx[u], Vx[v], Vx[w]);
      for (let s = v, t = v + 1; t < nv; s++, t++) Vx[s] = Vx[t];
      nv--;
      count = 2 * nv;
    }
  }
  return result;
}

class _Geometry2D extends GObject {
  constructor() {
    super();
    Object.assign(this, { OPERATION_UNION: 0, OPERATION_DIFFERENCE: 1, OPERATION_INTERSECTION: 2, OPERATION_XOR: 3,
      JOIN_SQUARE: 0, JOIN_ROUND: 1, JOIN_MITER: 2, END_POLYGON: 0, END_JOINED: 1, END_BUTT: 2, END_SQUARE: 3, END_ROUND: 4 });
  }
  /** Godot's ray-crossing test (a point on an edge counts as inside). */
  is_point_in_polygon(point, polygon) {
    const c = polygon.length;
    if (c < 3) return false;
    let fx = -1e20, fy = -1e20, ox = 1e20, oy = 1e20;
    for (const p of polygon) { fx = Math.max(fx, p.x); fy = Math.max(fy, p.y); ox = Math.min(ox, p.x); oy = Math.min(oy, p.y); }
    const far = V(fx + (fx - ox) * 1.221313, fy + (fy - oy) * 1.512312);
    let hits = 0;
    for (let i = 0; i < c; i++) {
      const r = seg_seg(polygon[i], polygon[(i + 1) % c], point, far);
      if (r) {
        hits++;
        if (r.is_equal_approx ? r.is_equal_approx(point) : (approx(r.x, point.x) && approx(r.y, point.y))) return true;
      }
    }
    return (hits & 1) === 1;
  }
  is_polygon_clockwise(polygon) {
    const c = polygon.length;
    if (c < 3) return false;
    let sum = 0;
    for (let i = 0; i < c; i++) { const a = polygon[i], b = polygon[(i + 1) % c]; sum += (b.x - a.x) * (b.y + a.y); }
    return sum > 0;
  }
  point_is_inside_triangle(s, a, b, c) {
    const an = { x: a.x - s.x, y: a.y - s.y }, bn = { x: b.x - s.x, y: b.y - s.y }, cn = { x: c.x - s.x, y: c.y - s.y };
    const orientation = an.x * bn.y - an.y * bn.x > 0;
    if ((bn.x * cn.y - bn.y * cn.x > 0) !== orientation) return false;
    return (cn.x * an.y - cn.y * an.x > 0) === orientation;
  }
  /** The intersection point, or null. */
  segment_intersects_segment(from_a, to_a, from_b, to_b) { return seg_seg(from_a, to_a, from_b, to_b); }
  line_intersects_line(from_a, dir_a, from_b, dir_b) {
    const denom = dir_b.y * dir_a.x - dir_b.x * dir_a.y;
    if (Math.abs(denom) < CMP_EPSILON) return null;
    const vx = from_a.x - from_b.x, vy = from_a.y - from_b.y;
    const t = (dir_b.x * vy - dir_b.y * vx) / denom;
    return V(from_a.x + t * dir_a.x, from_a.y + t * dir_a.y);
  }
  get_closest_point_to_segment(point, s1, s2) {
    const px = point.x - s1.x, py = point.y - s1.y, nx = s2.x - s1.x, ny = s2.y - s1.y;
    const l2 = nx * nx + ny * ny;
    if (l2 < 1e-20) return s1.copy();
    const d = (nx * px + ny * py) / l2;
    if (d <= 0) return s1.copy();
    if (d >= 1) return s2.copy();
    return V(s1.x + nx * d, s1.y + ny * d);
  }
  get_closest_point_to_segment_uncapped(point, s1, s2) {
    const px = point.x - s1.x, py = point.y - s1.y, nx = s2.x - s1.x, ny = s2.y - s1.y;
    const l2 = nx * nx + ny * ny;
    if (l2 < 1e-20) return s1.copy();
    const d = (nx * px + ny * py) / l2;
    return V(s1.x + nx * d, s1.y + ny * d);
  }
  get_closest_points_between_segments(p1, q1, p2, q2) {
    // Real-Time Collision Detection 5.1.9 (as Godot).
    const d1 = q1.sub(p1), d2 = q2.sub(p2), r = p1.sub(p2);
    const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r);
    let s, t;
    if (a <= CMP_EPSILON && e <= CMP_EPSILON) return [p1.copy(), p2.copy()];
    if (a <= CMP_EPSILON) { s = 0; t = Math.min(1, Math.max(0, f / e)); }
    else {
      const c = d1.dot(r);
      if (e <= CMP_EPSILON) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
      else {
        const b = d1.dot(d2), denom = a * e - b * b;
        s = denom !== 0 ? Math.min(1, Math.max(0, (b * f - c * e) / denom)) : 0;
        t = (b * s + f) / e;
        if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
      }
    }
    return [p1.add(d1.mul(s)), p2.add(d2.mul(t))];
  }
  is_point_in_circle(point, center, radius) { const dx = point.x - center.x, dy = point.y - center.y; return dx * dx + dy * dy <= radius * radius; }
  segment_intersects_circle(from, to, center, radius) {
    const lx = to.x - from.x, ly = to.y - from.y, cx = from.x - center.x, cy = from.y - center.y;
    const a = lx * lx + ly * ly, b = 2 * (cx * lx + cy * ly), c = cx * cx + cy * cy - radius * radius;
    const sq = b * b - 4 * a * c;
    if (sq < 0) return -1;
    const s = Math.sqrt(sq), r1 = (-b - s) / (2 * a), r2 = (-b + s) / (2 * a);
    if (r1 >= 0 && r1 <= 1) return r1;
    if (r2 >= 0 && r2 <= 1) return r2;
    return -1;
  }
  /** Indices of triangles (PackedInt32Array), empty when it fails. */
  triangulate_polygon(polygon) { return triangulate(polygon) || []; }
  triangulate_delaunay(points) {
    warn_once('delaunay', 'Geometry2D.triangulate_delaunay is not implemented on the web (falls back to a fan).');
    const out = [];
    for (let i = 1; i + 1 < points.length; i++) out.push(0, i, i + 1);
    return out;
  }
  /** Godot's monotone chain: lexicographic sort, closed hull (first point repeated). */
  convex_hull(points) {
    const P = points.map(p => V(p.x, p.y)).sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
    const n = P.length;
    const H = [];
    let k = 0;
    for (let i = 0; i < n; i++) {
      while (k >= 2 && cross3(H[k - 2], H[k - 1], P[i]) <= 0) k--;
      H[k++] = P[i];
    }
    for (let i = n - 2, t = k + 1; i >= 0; i--) {
      while (k >= t && cross3(H[k - 2], H[k - 1], P[i]) <= 0) k--;
      H[k++] = P[i];
    }
    H.length = k;
    return H;
  }
  /** Intersection of two polygons. Exact (up to Clipper's 1e-5 grid and the start
   *  vertex) when one of them is convex: the game clips convex shapes only. */
  intersect_polygons(a, b) {
    if (a.length < 3 || b.length < 3) return [];
    let subject = a, clip = b;
    if (!is_convex(clip)) {
      if (is_convex(a)) { subject = b; clip = a; } else warn_once('clip', 'Geometry2D.intersect_polygons: two concave polygons are clipped approximately on the web.');
    }
    const out = tidy(clip_convex(subject, clip));
    if (!out) return [];
    // Clipper2 returns positive-area outer paths (counter-clockwise in y-up maths, clockwise on screen).
    if (poly_area2(out) < 0) out.reverse();
    return [out];
  }
  merge_polygons(a, b) {
    warn_once('merge', 'Geometry2D.merge_polygons is not implemented on the web.');
    return [a.slice(), b.slice()];
  }
  clip_polygons(a, _b) {
    warn_once('clipp', 'Geometry2D.clip_polygons is not implemented on the web.');
    return [a.slice()];
  }
  exclude_polygons(a, b) {
    warn_once('excl', 'Geometry2D.exclude_polygons is not implemented on the web.');
    return [a.slice(), b.slice()];
  }
  offset_polygon(polygon, _delta) {
    warn_once('offset', 'Geometry2D.offset_polygon is not implemented on the web.');
    return [polygon.slice()];
  }
  decompose_polygon_in_convex(polygon) { return is_convex(polygon) ? [polygon.slice()] : []; }
  make_atlas(sizes) {
    // Simple shelf packing: {points, size}.
    let x = 0, y = 0, row = 0, w = 0;
    const width = Math.max(...sizes.map(s => s.x), Math.ceil(Math.sqrt(sizes.reduce((t, s) => t + s.x * s.y, 0))));
    const points = sizes.map(s => {
      if (x + s.x > width) { x = 0; y += row; row = 0; }
      const p = new Vector2i(x, y);
      x += s.x; row = Math.max(row, s.y); w = Math.max(w, x);
      return p;
    });
    return { points, size: new Vector2i(w, y + row) };
  }
}
export const Geometry2D = new _Geometry2D();

// ------------------------------------------------------------------ singletons by name
for (const [n, s] of Object.entries({ OS, Time, Engine, DisplayServer, Input, ProjectSettings, RenderingServer,
  Performance, ClassDB, ThemeDB, Geometry2D })) Engine.register_singleton(n, s);
