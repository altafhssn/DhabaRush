// Platform layer (platform.js, resources.js, audio.js) checked against values
// Godot 4.7.2 printed (tests/ref/platform_ref.json, made by tests/ref/platform_ref.gd),
// plus self-checks where Godot has nothing to print (localStorage, shells, unlock).
//
// JavaScriptCore cannot import the bare 'three' specifier that texture.js uses,
// so this test copies web/src/gd/*.js into a scratch folder (an absolute path,
// which must exist) with 'three' pointed at a stub, then imports from there.
// Run from the repo root:
//   mkdir -p /tmp/gdweb_test && /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc \
//     -m web/tests/platform_test.js -- web/tests/ref/platform_ref.json /tmp/gdweb_test
const log = (typeof print === 'function') ? print : console.log;
const ARGS = globalThis.arguments || (typeof scriptArgs !== 'undefined' ? scriptArgs : []);   // jsc: arguments after --
const ref_path = ARGS[0] || 'web/tests/ref/platform_ref.json';
const build = (ARGS[1] || '/tmp/gdweb_test').replace(/\/$/, '');
const repo = ref_path.replace(/web\/tests\/ref\/platform_ref\.json$/, '');   // '' when run from the repo root
const ref = JSON.parse(read(ref_path));

// ------------------------------------------------------------------ environment
const store = new Map();
globalThis.localStorage = {
  get length() { return store.size; },
  key(i) { return [...store.keys()][i] ?? null; },
  getItem(k) { return store.has(k) ? store.get(k) : null; },
  setItem(k, v) { store.set(k, String(v)); },
  removeItem(k) { store.delete(k); },
  clear() { store.clear(); },
};
// jsc has no console: engine errors and warnings are collected and listed at the end
const logged = [];
globalThis.console = { log: (...a) => log(a.join(' ')), info: (...a) => log(a.join(' ')), debug() {}, assert() {},
  error: (...a) => logged.push('E ' + a.map(String).join(' ')), warn: (...a) => logged.push('W ' + a.map(String).join(' ')) };
const MODULES = ['math.js', 'color.js', 'object.js', 'tween.js', 'node.js', 'builtins.js', 'texture.js', 'transform.js',
  'platform.js', 'resources.js', 'audio.js'];
for (const m of MODULES) writeFile(`${build}/${m}`, read(`${repo}web/src/gd/${m}`).replace(/from 'three'/g, "from './three_stub.js'"));
writeFile(`${build}/three_stub.js`, 'export class Texture {}\nexport const SRGBColorSpace = "srgb", LinearFilter = 1, LinearMipmapLinearFilter = 2;\n');
const P = await import(`${build}/platform.js`);
const R = await import(`${build}/resources.js`);
const A = await import(`${build}/audio.js`);
const { Vector2, Vector2i, Vector3, Rect2, Rect2i } = await import(`${build}/math.js`);
const { Color } = await import(`${build}/color.js`);
const { GObject } = await import(`${build}/object.js`);
const { Node, SceneTree } = await import(`${build}/node.js`);
const { eq } = await import(`${build}/builtins.js`);
const { OS, Time, Engine, DisplayServer, Input, ProjectSettings, RenderingServer, Performance, ClassDB, ThemeDB, Geometry2D } = P;
const { ConfigFile, FileAccess, DirAccess, Image, ImageTexture, TranslationServer, ResourceLoader, load, parse_po,
  compile_plural, str_to_var, register_script, Script, Crypto, Marshalls, md5_hex, utf8_encode } = R;
const { AudioServer, AudioStreamPlayer, AudioStreamWAV, AudioStreamOggVorbis, AudioEffectLowPassFilter, AudioEffectAmplify,
  linear_to_db, db_to_linear, parse_wav, parse_ogg } = A;

// ------------------------------------------------------------------ harness
let fails = 0, checks = 0;
const KNOWN = new Map();   // name -> why the difference is accepted
function deq(a, b, tol) {
  if (typeof a === 'number' && typeof b === 'number') return a === b || Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
  if (a === b) return true;
  if (a == null || b == null) return a == b;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => deq(x, b[i], tol));
  if (a instanceof Map) a = Object.fromEntries(a);
  if (b instanceof Map) b = Object.fromEntries(b);
  if (typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
    return deq(ka, kb, 0) && ka.every(k => deq(a[k], b[k], tol));
  }
  return false;
}
const show = (v) => JSON.stringify(v, (k, x) => (x instanceof Map ? Object.fromEntries(x) : x));
function check(name, got, want, tol = 1e-6) {
  checks++;
  if (deq(got, want, tol)) return;
  if (KNOWN.has(name)) { log(`known  ${name}: ${KNOWN.get(name)}`); return; }
  fails++;
  log(`FAIL ${name}\n  got  ${show(got)}\n  want ${show(want)}`);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const v2 = (v) => [v.x, v.y];
const col = (c) => [c.r, c.g, c.b, c.a];

// ------------------------------------------------------------------ Time
ref.time_times.forEach((t, i) => {
  check(`time[${t}]`, [Time.get_datetime_dict_from_unix_time(t), Time.get_date_dict_from_unix_time(t), Time.get_time_dict_from_unix_time(t),
    Time.get_datetime_string_from_unix_time(t), Time.get_datetime_string_from_unix_time(t, true), Time.get_date_string_from_unix_time(t),
    Time.get_time_string_from_unix_time(t)], ref.time_dicts[i], 0);
});
{
  const dts = [{ year: 2026, month: 11, day: 23, hour: 12, minute: 0, second: 0 }, { year: 2024, month: 2, day: 29 },
    { year: 1969, month: 12, day: 31, hour: 23, minute: 59, second: 59 }, {}, { year: 2000 }, { month: 3, day: 1 },
    { year: 1900, month: 1, day: 1 }, { year: 2023, month: 2, day: 29 }, { year: 2026, month: 13, day: 1 },
    { year: 2026, month: 1, day: 1, hour: 24 }, { year: 2026, month: 11, day: 23, weekday: 3 }];
  check('unix_from_dict', dts.map(d => Time.get_unix_time_from_datetime_dict(d)), ref.unix_from_dict, 0);
  check('offset_str', [330, -300, 0, -90, 345].map(m => Time.get_offset_string_from_offset_minutes(m)), ref.offset_str, 0);
  const strs = ['2026-11-23T12:34:56', '2024-02-29 01:02:03', '2026-11-23', '12:34:56', '1970-01-01T00:00:00',
    '-0001-01-01T00:00:00', '2026-11-23T12:34:56Z'];
  check('unix_from_str', strs.map(s => Time.get_unix_time_from_datetime_string(s)), ref.unix_from_str, 0);
  check('dict_from_str', strs.map(s => Time.get_datetime_dict_from_datetime_string(s, true)), ref.dict_from_str, 0);
  check('dict_from_str_nowd', strs.map(s => Time.get_datetime_dict_from_datetime_string(s, false)), ref.dict_from_str_nowd, 0);
  const dd = { year: 2026, month: 11, day: 23, hour: 1, minute: 2, second: 3 };
  check('str_from_dict', [Time.get_datetime_string_from_datetime_dict(dd, false), Time.get_datetime_string_from_datetime_dict(dd, true)], ref.str_from_dict, 0);
  // system clock vs the unix conversions
  const now = Math.floor(Time.get_unix_time_from_system());
  const bias = Time.get_time_zone_from_system().bias;
  const sys = Time.get_datetime_dict_from_system(false), local = Time.get_datetime_dict_from_unix_time(now + bias * 60);
  check('system_local', [sys.year, sys.month, sys.day, sys.weekday, sys.hour], [local.year, local.month, local.day, local.weekday, local.hour], 0);
  const u = Time.get_datetime_dict_from_system(true), uu = Time.get_datetime_dict_from_unix_time(now);
  check('system_utc', [u.year, u.month, u.day, u.weekday, u.hour, u.dst], [uu.year, uu.month, uu.day, uu.weekday, uu.hour, false], 0);
  check('system_keys', Object.keys(sys), ['year', 'month', 'day', 'weekday', 'hour', 'minute', 'second', 'dst'], 0);
}

// ------------------------------------------------------------------ ConfigFile
const TYPE_KIND = { 1: 'bool', 2: 'num', 3: 'num', 4: 'str', 21: 'str', 5: 'Vector2', 6: 'Vector2i', 7: 'Rect2', 9: 'Vector3',
  20: 'Color', 27: 'dict', 28: 'array', 29: 'array', 30: 'array', 32: 'array', 34: 'array', 35: 'array' };
const kind_of = (v) => typeof v === 'boolean' ? 'bool' : typeof v === 'number' ? 'num' : typeof v === 'string' ? 'str'
  : v instanceof Vector2i ? 'Vector2i' : v instanceof Vector2 ? 'Vector2' : v instanceof Rect2 ? 'Rect2' : v instanceof Vector3 ? 'Vector3'
  : v instanceof Color ? 'Color' : Array.isArray(v) ? 'array' : (v instanceof Map || (v && v.constructor === Object)) ? 'dict' : String(v);
function check_cfg(name, cf, want) {
  check(`${name}.sections`, cf.get_sections(), want.sections, 0);
  for (const s of Object.keys(want.values)) {
    for (const k of Object.keys(want.values[s])) {
      const [t, text] = want.values[s][k];
      const v = cf.has_section_key(s, k) ? cf.get_value(s, k) : undefined;
      check(`${name}[${s}][${k}].type`, kind_of(v), TYPE_KIND[t] || `type ${t}`, 0);
      checks++;
      if (!eq(v, str_to_var(text))) { fails++; log(`FAIL ${name}[${s}][${k}] value\n  got  ${show(v)}\n  want ${text}`); }
    }
  }
}
{
  const cf = new ConfigFile();
  check('cfg_monetization.err', cf.parse(read(`${repo}config/monetization.cfg`)), ref.cfg_monetization.err, 0);
  check_cfg('cfg_monetization', cf, ref.cfg_monetization);
  const cf2 = new ConfigFile();
  check('cfg_synthetic.err', cf2.parse(read(`${repo}web/tests/ref/platform_cfg.txt`)), ref.cfg_synthetic_err, 0);
  check_cfg('cfg_synthetic', cf2, ref.cfg_synthetic);
  const cf3 = new ConfigFile();
  cf3.set_value('a', 'int', 3);
  cf3.set_value('a', 'str', 'q"uote\\ and\nnewline');
  cf3.set_value('a', 'arr', [1, 'x', new Vector2(1.5, 2)]);
  cf3.set_value('b', 'dict', { k: new Color(1, 0, 0, 1), n: null });
  cf3.set_value('b', 'gone', 5);
  cf3.set_value('b', 'gone', null);
  // JS has no PackedStringArray, so the Godot text without its psa= line must match exactly
  check('cfg_encoded', cf3.encode_to_text(), ref.cfg_encoded.replace(/psa=.*\n/, ''), 0);
  const cf4 = new ConfigFile();
  check('cfg_encoded.parse', [cf4.parse(ref.cfg_encoded), cf4.get_value('a', 'str'), cf4.get_value('b', 'psa'), cf4.get_value('b', 'dict').k.r], [0, 'q"uote\\ and\nnewline', ['p', 'q'], 1], 0);
  check('cfg_missing_err', new ConfigFile().load('user://nope.cfg'), ref.cfg_missing_err, 0);
  check('cfg_get_default', [cf.get_value('ads', 'nope', 42), cf.get_value('nope', 'x', 'd')], [42, 'd'], 0);
}

// ------------------------------------------------------------------ translations
{
  const po = parse_po(read(`${repo}i18n/hi.po`), 'res://i18n/hi.po');
  check('po_locale', po.get_locale(), ref.po_locale, 0);
  check('po_count', po.get_message_count(), ref.po_count, 0);
  TranslationServer.add_translation(po);
  const msgs = [['MUNSHI-JI', ''], ['tap to continue', ''], ['CLAIM', ''], ['SETTINGS', ''], ['STAFF', 'title'], ['STAFF', ''],
    ['cup', 'unit'], ['cup', ''], ['not in the po file', ''], ['CLAIM', 'unit'],
    ['Food waits {now} now.\nWith {n} waiters: about {after}.', ''], ['', '']];
  for (const loc of Object.keys(ref.tr)) {
    TranslationServer.set_locale(loc);
    const got = msgs.map(([m, c]) => TranslationServer.translate(m, c));
    got.push(TranslationServer.get_locale(), TranslationServer.translate_plural('apple', 'apples', 1), TranslationServer.translate_plural('apple', 'apples', 2));
    check(`tr[${loc}]`, got, ref.tr[loc], 0);
  }
  check('locale_cases', ref.locale_cases.map(([s]) => [s, TranslationServer.standardize_locale(s)]), ref.locale_cases, 0);
  check('locale_compare', ref.locale_compare.map(([a, b]) => [a, b, TranslationServer.compare_locales(a, b)]), ref.locale_compare, 0);
  TranslationServer.set_locale('EN-us');
  check('locale_std', [TranslationServer.get_locale()], ref.locale_std, 0);
  TranslationServer.set_locale('hi');
  // Godot's own root.tr() in a --script run uses the editor's translation domain,
  // so only the Object tr() is compared; a game Node translates like an Object here.
  check('obj_tr', [new GObject().tr('CLAIM'), new Node().tr('SETTINGS'), new Node().tr('STAFF', 'title')], [ref.obj_tr[0], 'सेटिंग्स', 'स्टाफ़'], 0);
  // NOTIFICATION_TRANSLATION_CHANGED: at once, every node, parents first, only on a change
  const seen = [];
  class L extends Node { constructor(t) { super(); this.t = t; } _notification(w) { if (w === 2010) seen.push(this.t); } }
  const root = new Node();
  root.name = 'root';
  const tree = new SceneTree(root);
  const a = new L('a'), b = new L('b');
  a.add_child(b); root.add_child(a);
  seen.length = 0;
  TranslationServer.set_locale('en');
  TranslationServer.set_locale('en');
  TranslationServer.set_locale('hi');
  check('tr_notification', seen, ['a', 'b', 'a', 'b'], 0);
  // plural forms
  const p1 = compile_plural('(n > 1)');
  const ru = compile_plural('(n%10==1 && n%100!=11 ? 0 : n%10>=2 && n%10<=4 && (n%100<10 || n%100>=20) ? 1 : 2)');
  check('plural_rules', [[0, 1, 2, 5].map(p1), [1, 2, 5, 11, 21, 22, 25, 111].map(ru)], [[0, 0, 1, 1], [0, 1, 2, 2, 0, 1, 2, 2]], 0);
  const pl = parse_po('msgid ""\nmsgstr ""\n"Language: ru\\n"\n"Plural-Forms: nplurals=3; plural=(n%10==1 && n%100!=11 ? 0 : n%10>=2 && n%10<=4 && (n%100<10 || n%100>=20) ? 1 : 2);\\n"\n\n' +
    '#, fuzzy\nmsgid "fuzzy one"\nmsgstr "nope"\n\nmsgctxt "c"\nmsgid "%d apple"\nmsgid_plural "%d apples"\nmsgstr[0] "%d яблоко"\nmsgstr[1] "%d яблока"\nmsgstr[2] "%d яблок"\n\nmsgid "empty"\nmsgstr ""\n');
  TranslationServer.add_translation(pl);
  TranslationServer.set_locale('ru_RU');
  check('plural_tr', [1, 3, 5, 21].map(n => TranslationServer.translate_plural('%d apple', '%d apples', n, 'c')).concat(
    [TranslationServer.translate('fuzzy one'), TranslationServer.translate('empty'), TranslationServer.translate_plural('%d apple', '%d apples', 2)]),
    ['%d яблоко', '%d яблока', '%d яблок', '%d яблоко', 'fuzzy one', 'empty', '%d apples'], 0);
  TranslationServer.remove_translation(pl);
  TranslationServer.set_locale('hi');
  root.free();
}

// ------------------------------------------------------------------ FileAccess / DirAccess (user:// in localStorage)
{
  R._reset_user_files();
  let f = FileAccess.open('user://t.txt', FileAccess.WRITE);
  f.store_string('{"a":1}\n'); f.store_line('line2'); f.store_string('héllo ✓\r\nlast\n'); f.close();
  const r = FileAccess.open('user://t.txt', FileAccess.READ);
  const lines = [], pos = [];
  while (!r.eof_reached()) { lines.push(r.get_line()); pos.push(r.get_position()); }
  const fa = { lines, pos, len: r.get_length() };
  r.seek(3);
  fa.text_keeps_pos = [r.get_as_text(), r.get_position()];
  r.seek(0);
  fa.buf = [r.get_buffer(4).slice(), r.eof_reached(), r.get_position()];
  r.seek_end(-2);
  fa.buf_end = [r.get_buffer(8).slice(), r.eof_reached(), r.get_position()];
  let b = FileAccess.open('user://b.bin', FileAccess.WRITE);
  b.store_8(250); b.store_16(0xBEEF); b.store_32(0xDEADBEEF); b.store_buffer([0, 255, 10, 13]); b.close();
  b = FileAccess.open('user://b.bin', FileAccess.READ);
  fa.bin = [b.get_length(), b.get_8(), b.get_16(), b.get_32(), b.get_buffer(10).slice(), b.eof_reached()];
  const rw = FileAccess.open('user://t.txt', FileAccess.READ_WRITE);
  rw.seek(1); rw.store_string('XY'); rw.close();
  fa.rw = FileAccess.get_file_as_string('user://t.txt');
  fa.missing = [FileAccess.open('user://none.txt', FileAccess.READ) === null, FileAccess.get_open_error()];
  DirAccess.rename_absolute(ProjectSettings.globalize_path('user://t.txt'), ProjectSettings.globalize_path('user://u.txt'));
  fa.renamed = [FileAccess.file_exists('user://t.txt'), FileAccess.file_exists('user://u.txt')];
  fa.removed = [DirAccess.remove_absolute(ProjectSettings.globalize_path('user://u.txt')), FileAccess.file_exists('user://u.txt'),
    DirAccess.remove_absolute(ProjectSettings.globalize_path('user://u.txt'))];
  check('file', fa, ref.file, 0);
  // persistence: the next task writes localStorage (text as text, bytes as base64)
  const s = FileAccess.open('user://save3.json', FileAccess.WRITE);
  s.store_string('{"cash":12.5,"name":"ढाबा"}');
  check('ls_before_flush', store.get('dhaba_rush:user://save3.json') ?? null, null, 0);
  await Promise.resolve();
  check('ls_text', store.get('dhaba_rush:user://save3.json'), '{"cash":12.5,"name":"ढाबा"}', 0);
  check('ls_binary', store.get('dhaba_rush:user://b.bin').startsWith('\u0001b64:'), true, 0);
  check('ls_removed', store.has('dhaba_rush:user://u.txt'), false, 0);
  store.set('dhaba_rush:user://settings.json', '{"lang":"hi","sound":false}');
  store.set('dhaba_rush:user://raw.bin', '\u0001b64:AP8KDQ==');
  check('ls_read', [FileAccess.file_exists('user://settings.json'), FileAccess.get_file_as_string('user://settings.json'),
    FileAccess.get_file_as_bytes('user://raw.bin').slice()], [true, '{"lang":"hi","sound":false}', [0, 255, 10, 13]], 0);
  check('mtime', FileAccess.get_modified_time('user://save3.json') > 1.7e9, true, 0);
  check('open_errors', [FileAccess.open('res://nope.txt', FileAccess.WRITE), FileAccess.get_open_error(),
    FileAccess.open('/etc/hosts', FileAccess.READ), FileAccess.get_open_error()], [null, 12, null, 12], 0);
  check('dir', [DirAccess.make_dir_recursive_absolute('user://shots/a'), DirAccess.dir_exists_absolute('user://shots'),
    DirAccess.get_files_at('user://').includes('save3.json'), DirAccess.get_directories_at('user://').includes('shots'),
    DirAccess.dir_exists_absolute('user://nope')], [0, true, true, true, false], 0);
  // game.gd's save: write .tmp, rename over the save
  const tmp = FileAccess.open('user://save3.json.tmp', FileAccess.WRITE);
  tmp.store_string('{"v":3}'); tmp.close();
  check('save_rename', [DirAccess.rename_absolute('user://save3.json.tmp', 'user://save3.json'), FileAccess.get_file_as_string('user://save3.json'),
    FileAccess.file_exists('user://save3.json.tmp')], [0, '{"v":3}', false], 0);
  check('md5_known', [md5_hex(new Uint8Array(0)), md5_hex(utf8_encode('abc')), md5_hex(utf8_encode('The quick brown fox jumps over the lazy dog'.repeat(3)))],
    ['d41d8cd98f00b204e9800998ecf8427e', '900150983cd24fb0d6963f7d28e17f72', '4e67db4a7a406b0cfdadd887cde7888e'], 0);
}

// ------------------------------------------------------------------ Image
{
  const img = Image.create_empty(5, 4, false, Image.FORMAT_RGBA8);
  img.fill(new Color(0.1, 0.2, 0.3, 0.4));
  img.set_pixel(0, 0, new Color(0.5, 0.25, 1.0, 0.5));
  img.set_pixel(1, 0, new Color(1.2, -0.1, 0.999, 0.004));
  img.set_pixel(2, 0, new Color(0.3333, 0.6667, 0.0019, 1.0));
  img.fill_rect(new Rect2i(3, 1, 5, 2), new Color(1, 0, 0, 1));
  img.fill_rect(new Rect2i(-1, 3, 2, 5), new Color(0, 1, 0, 0.5));
  check('img_a', img.get_data().slice(), ref.img_a, 0);
  check('img_px', [col(img.get_pixel(0, 0)), col(img.get_pixel(1, 0)), col(img.get_pixel(4, 2))], ref.img_px, 1e-6);
  const src = Image.create_empty(3, 3, false, Image.FORMAT_RGBA8);
  src.fill(new Color(0, 0, 1, 0.5));
  src.set_pixel(1, 1, new Color(1, 1, 1, 0));
  src.set_pixel(2, 2, new Color(0.2, 0.9, 0.1, 1));
  img.blit_rect(src, new Rect2i(-1, 0, 3, 2), new Vector2i(3, 2));
  check('img_blit', img.get_data().slice(), ref.img_blit, 0);
  img.blit_rect(src, new Rect2i(1, 1, 5, 5), new Vector2i(-1, -1));
  check('img_blit2', img.get_data().slice(), ref.img_blit2, 0);
  img.blend_rect(src, new Rect2i(0, 0, 3, 3), new Vector2i(0, 1));
  check('img_blend', img.get_data().slice(), ref.img_blend, 0);
  const reg = img.get_region(new Rect2i(1, 1, 3, 2));
  check('img_region', [reg.get_width(), reg.get_height(), reg.get_data().slice()], ref.img_region, 0);
  const u = Image.create_empty(6, 5, false, Image.FORMAT_RGBA8);
  const eu = u.get_used_rect();
  u.set_pixel(2, 1, new Color(1, 1, 1, 0.5));
  u.set_pixel(4, 3, new Color(1, 0, 0, 1));
  const ur = u.get_used_rect();
  check('img_used', [ur.position.x, ur.position.y, ur.size.x, ur.size.y, eu.size.x, eu.size.y], ref.img_used, 0);
  const opaque = Image.create_empty(2, 2, false, Image.FORMAT_RGBA8); opaque.fill(new Color(1, 1, 1, 1));
  const bit = Image.create_empty(2, 2, false, Image.FORMAT_RGBA8); bit.fill(new Color(1, 1, 1, 1)); bit.set_pixel(0, 0, new Color(0, 0, 0, 0));
  check('img_alpha', [u.detect_alpha(), img.detect_alpha(), opaque.detect_alpha(), bit.detect_alpha()], ref.img_alpha, 0);
  const conv = {};
  for (const f of [Image.FORMAT_L8, Image.FORMAT_LA8, Image.FORMAT_RGB8, Image.FORMAT_R8, Image.FORMAT_RG8]) {
    const c = img.duplicate(); c.convert(f); conv[String(f)] = c.get_data().slice();
  }
  const back = img.duplicate(); back.convert(Image.FORMAT_LA8); back.convert(Image.FORMAT_RGBA8);
  conv.la8_back = back.get_data().slice();
  check('img_convert', conv, ref.img_convert, 0);
  const rs = img.duplicate(); rs.resize(7, 3, Image.INTERPOLATE_BILINEAR);
  const rs2 = img.duplicate(); rs2.resize(3, 7, Image.INTERPOLATE_NEAREST);
  const rs3 = img.duplicate(); rs3.resize(10, 8);
  const rs4 = img.duplicate(); rs4.resize(2, 2, Image.INTERPOLATE_BILINEAR);
  check('img_resize', [rs.get_data().slice(), rs2.get_data().slice(), rs3.get_data().slice(), rs4.get_data().slice()], ref.img_resize, 0);
  const fl = img.duplicate(); fl.flip_x();
  const fl2 = img.duplicate(); fl2.flip_y();
  const ro = img.duplicate(); ro.rotate_90(0);
  const ro2 = img.duplicate(); ro2.rotate_90(1);
  check('img_flip', [fl.get_data().slice(), fl2.get_data().slice(), [ro.get_width(), ro.get_height(), ro.get_data().slice()],
    [ro2.get_width(), ro2.get_height(), ro2.get_data().slice()]], ref.img_flip, 0);
  const l8 = Image.create_empty(2, 2, false, Image.FORMAT_L8);
  l8.set_pixel(0, 0, new Color(0.2, 0.9, 0.4));
  l8.fill_rect(new Rect2i(1, 1, 1, 1), new Color(0.5, 0.1, 0.1));
  check('img_l8', [l8.get_data().slice(), col(l8.get_pixel(0, 0))], ref.img_l8, 1e-6);
  const tex = ImageTexture.create_from_image(img);
  check('img_tex', [tex.get_width(), tex.get_height(), tex.get_image().get_format()], ref.img_tex, 0);
  const cd = Image.create_from_data(2, 1, false, Image.FORMAT_RGB8, [1, 2, 3, 4, 5, 6]);
  check('img_from_data', [col(cd.get_pixel(1, 0)), cd.is_empty(), new Image().is_empty()], ref.img_from_data, 1e-6);
  // ImageTexture keeps its own copy (Godot): changing the Image later needs update()
  const before = tex.get_image().get_pixel(0, 0);
  img.set_pixel(0, 0, new Color(0, 0, 0, 1));
  check('img_tex_copy', col(tex.get_image().get_pixel(0, 0)), col(before), 0);
  const v0 = tex._version;
  tex.update(img);
  check('img_tex_update', [tex._version > v0, col(tex.get_image().get_pixel(0, 0))], [true, [0, 0, 0, 1]], 0);
}

// ------------------------------------------------------------------ Geometry2D
{
  const V = (x, y) => new Vector2(x, y);
  const poly = [V(0, 0), V(10, 0), V(10, 10), V(5, 4), V(0, 10)];
  const pts = [V(5, 1), V(5, 5), V(2, 8), V(10, 5), V(0, 0), V(11, 5), V(5, 4), V(7.5, 7), V(2.5, 7), V(5, 0)];
  check('geo_pip', pts.map(p => Geometry2D.is_point_in_polygon(p, poly)), ref.geo_pip, 0);
  const rpoly = poly.slice().reverse();
  const hexa = [];
  for (let k = 0; k < 6; k++) hexa.push(V(Math.cos(k * Math.PI * 2 / 6) * 3, Math.sin(k * Math.PI * 2 / 6) * 3));
  const comb = [V(0, 0), V(8, 0), V(8, 6), V(6, 6), V(6, 2), V(4, 2), V(4, 6), V(2, 6), V(2, 2), V(0, 2)];
  const line3 = [V(0, 0), V(1, 0), V(2, 0), V(2, 2)];
  check('geo_tri', [poly, rpoly, hexa, comb, line3].map(p => Geometry2D.triangulate_polygon(p)), ref.geo_tri, 0);
  const cloud = [V(0, 0), V(3, 1), V(1, 1), V(2, 5), V(4, 4), V(0, 4), V(2, 2), V(4, 0), V(2, 0)];
  check('geo_hull', Geometry2D.convex_hull(cloud).map(v2), ref.geo_hull, 0);
  const qs = [[V(0, 0), V(4, 4), V(0, 4), V(4, 0)], [V(0, 0), V(1, 0), V(0, 1), V(1, 1)], [V(0, 0), V(4, 0), V(2, -1), V(2, 3)],
    [V(0, 0), V(4, 0), V(5, -1), V(5, 3)], [V(0, 0), V(4, 0), V(1, 0), V(3, 0)]];
  check('geo_ssi', qs.map(q => { const x = Geometry2D.segment_intersects_segment(...q); return x ? v2(x) : null; }), ref.geo_ssi, 1e-6);
  check('geo_lli', [v2(Geometry2D.line_intersects_line(V(0, 0), V(1, 1), V(0, 4), V(1, -1))),
    Geometry2D.line_intersects_line(V(0, 0), V(1, 1), V(0, 4), V(2, 2)) === null], ref.geo_lli, 1e-6);
  check('geo_closest', [v2(Geometry2D.get_closest_point_to_segment(V(3, 5), V(0, 0), V(10, 0))),
    v2(Geometry2D.get_closest_point_to_segment(V(-3, 5), V(0, 0), V(10, 0))),
    v2(Geometry2D.get_closest_point_to_segment_uncapped(V(-3, 5), V(0, 0), V(10, 0)))], ref.geo_closest, 1e-6);
  check('geo_cw', [Geometry2D.is_polygon_clockwise(poly), Geometry2D.is_polygon_clockwise(rpoly)], ref.geo_cw, 0);
  check('geo_tri_in', [Geometry2D.point_is_inside_triangle(V(1, 1), V(0, 0), V(4, 0), V(0, 4)),
    Geometry2D.point_is_inside_triangle(V(3, 3), V(0, 0), V(4, 0), V(0, 4))], ref.geo_tri_in, 0);
  // intersect_polygons: same polygons as Godot, compared as cyclic vertex lists (Clipper's start vertex)
  const rrect_pts = (r, radius, seg) => {
    const c = [V(r.end.x - radius, r.position.y + radius), V(r.end.x - radius, r.end.y - radius),
      V(r.position.x + radius, r.end.y - radius), V(r.position.x + radius, r.position.y + radius)];
    const out = [];
    for (let k = 0; k < 4; k++) for (let s = 0; s <= seg; s++) {
      const a = -Math.PI / 2 + (k + s / seg) * Math.PI / 2;
      out.push(V(c[k].x + Math.cos(a) * radius, c[k].y + Math.sin(a) * radius));
    }
    return out;
  };
  const cyc_eq = (a, b, tol) => {
    if (a.length !== b.length) return false;
    if (!a.length) return true;
    for (let s = 0; s < b.length; s++) if (a.every((p, i) => deq(p, b[(i + s) % b.length], tol))) return true;
    return false;
  };
  const rect = new Rect2(10, 20, 200, 60);
  const clip = rrect_pts(rect, 14, 4);
  const got = [];
  for (const xq of [-50, 30, 120, 190, 260]) {
    const bw = 60, dx = 60 * 0.4;
    const quad = [V(xq, rect.end.y), V(xq + dx, rect.position.y), V(xq + dx + bw, rect.position.y), V(xq + bw, rect.end.y)];
    got.push(Geometry2D.intersect_polygons(quad, clip).map(p => p.map(v2)));
  }
  got.push(Geometry2D.intersect_polygons([V(0, 0), V(4, 0), V(4, 4), V(0, 4)], [V(2, 2), V(6, 2), V(6, 6), V(2, 6)]).map(p => p.map(v2)));
  got.push(Geometry2D.intersect_polygons(comb, [V(2, 2), V(6, 2), V(6, 6), V(2, 6)]).map(p => p.map(v2)));
  ref.geo_intersect.forEach((want, i) => {
    checks++;
    const g = got[i];
    const ok = g.length === want.length && want.every((w, j) => cyc_eq(g[j], w, 2e-3));
    if (!ok) { fails++; log(`FAIL geo_intersect[${i}]\n  got  ${JSON.stringify(g)}\n  want ${JSON.stringify(want)}`); }
  });
}

// ------------------------------------------------------------------ audio
{
  check('db', [linear_to_db(0.5), linear_to_db(2.0), db_to_linear(-6.0), db_to_linear(3.0), linear_to_db(0.0001)], ref.db, 1e-12);
  const bus = {};
  const names = () => Array.from({ length: AudioServer.bus_count }, (_, i) => AudioServer.get_bus_name(i));
  bus.count0 = AudioServer.bus_count;
  AudioServer.add_bus(); AudioServer.add_bus(); AudioServer.add_bus(1);
  bus.names1 = names();
  bus.send_new = AudioServer.get_bus_send(1);
  AudioServer.set_bus_name(1, 'Music'); AudioServer.set_bus_name(2, 'Music'); AudioServer.set_bus_name(0, 'Main'); AudioServer.set_bus_name(3, 'UI');
  bus.names2 = names();
  AudioServer.set_bus_volume_db(1, -6.5);
  AudioServer.set_bus_mute(2, true);
  AudioServer.add_bus_effect(1, new AudioEffectLowPassFilter());
  AudioServer.add_bus_effect(1, new AudioEffectAmplify(), 0);
  AudioServer.set_bus_effect_enabled(1, 1, false);
  bus.fx = [AudioServer.get_bus_effect_count(1), AudioServer.get_bus_effect(1, 0).get_class(), AudioServer.get_bus_effect(1, 1).get_class(),
    AudioServer.is_bus_effect_enabled(1, 0), AudioServer.is_bus_effect_enabled(1, 1)];
  bus.vol = [AudioServer.get_bus_volume_db(1), AudioServer.is_bus_mute(2), AudioServer.is_bus_mute(1),
    AudioServer.get_bus_index('Music'), AudioServer.get_bus_index('Music 2'), AudioServer.get_bus_index('Nope')];
  AudioServer.move_bus(1, 3);
  bus.names_moved = names();
  AudioServer.remove_bus(2);
  bus.names3 = names();
  AudioServer.bus_count = 2;
  bus.count_set = AudioServer.bus_count;
  check('bus', bus, ref.bus, 0);
  AudioServer.bus_count = 1;
  const lpf = new AudioEffectLowPassFilter();
  const lim = ClassDB.instantiate('AudioEffectHardLimiter');
  check('fx_defaults', [lpf.cutoff_hz, lpf.resonance, lpf.gain, lpf.db, ClassDB.class_exists('AudioEffectHardLimiter'),
    lim.get('ceiling_db'), lim.get('pre_gain_db'), lim.get('release')], ref.fx_defaults, 1e-6);
  const pl = new AudioStreamPlayer();
  check('player_defaults', [pl.volume_db, pl.pitch_scale, pl.bus, pl.max_polyphony, pl.autoplay, pl.playing, pl.stream_paused], ref.player_defaults, 0);
  pl.free();
  const streams = {};
  for (const f of Object.keys(ref.streams)) {
    const wav = `${repo}assets/audio/${f}.wav`, ogg = `${repo}assets/audio/${f}.ogg`;
    if (ref.streams[f].length === 5) {   // Godot loaded a .wav
      const s = new AudioStreamWAV(); s._set_data(readFile(wav, 'binary'));
      streams[f] = [s.get_length(), s.mix_rate, s.stereo, s.format, s.loop_mode];
    } else {
      const s = new AudioStreamOggVorbis(); s._set_data(readFile(ogg, 'binary'));
      streams[f] = [s.get_length(), s.loop];
    }
  }
  check('streams', streams, ref.streams, 1e-6);
}

// ------------------------------------------------------------------ OS, Engine, misc
{
  OS._set_query('?debug=1&args=--fresh,--buy=chai,tandoor,--lang=hi%20--money=500&mobile=1');
  check('os_args', [OS.get_cmdline_user_args(), OS.get_cmdline_args(), OS.is_debug_build()],
    [['--fresh', '--buy=chai,tandoor', '--lang=hi', '--money=500'], [], true], 0);
  check('os_features', ['web', 'mobile', 'pc', 'debug', 'release', '4.7', 'editor', 'web_android'].map(t => OS.has_feature(t)),
    [true, true, false, true, false, true, false, false], 0);
  OS._set_query('?args=--speed=4');
  check('os_release', [OS.is_debug_build(), OS.get_cmdline_user_args(), OS.has_feature('release'), OS.has_feature('pc')], [false, ['--speed=4'], true, true], 0);
  OS._set_query('');
  const id = OS.get_unique_id();
  check('os_misc', [OS.get_name(), /^[0-9a-f]{32}$/.test(id), OS.get_unique_id() === id, OS.get_locale_language(), DisplayServer.get_name(),
    OS.get_memory_info().physical, OS.shell_open('https://example.com')], ['Web', true, true, 'en', 'web', -1, 1], 0);
  check('version_info', Engine.get_version_info(), ref.version_info, 0);
  check('singletons', ['AudioServer', 'TranslationServer', 'ResourceLoader', 'OS', 'GodotGooglePlayBilling', 'GodotGameAnalytics'].map(n => Engine.has_singleton(n)),
    [true, true, true, true, false, false], 0);
  const root = new Node();
  const tree = new SceneTree(root);
  Engine.time_scale = 2.5;
  tree.iteration(0.016); tree.iteration(0.016);
  check('engine', [tree.time_scale, Engine.time_scale, Engine.get_process_frames(), Engine.get_main_loop() === tree, Engine.is_editor_hint()],
    [2.5, 2.5, 2, true, false], 0);
  Engine.time_scale = 1;
  check('globalize', [ProjectSettings.globalize_path('user://save3.json'), ProjectSettings.localize_path('/userfs/save3.json'),
    ProjectSettings.get_setting('application/run/max_fps', 99), ProjectSettings.get_setting('dhaba_rush/debug/test_reset_tag', ''),
    ProjectSettings.get_setting('rendering/anti_aliasing/quality/msaa_3d', 2)], ['/userfs/save3.json', 'user://save3.json', 0, '', 1], 0);
  const LOOK = { Image, FileAccess, AudioStreamWAV, AudioEffectFilter: A.AudioEffectFilter, Time, Performance, DisplayServer, Input,
    ResourceLoader, RenderingServer, Geometry2D, AudioServer };
  const consts = {};
  for (const k of Object.keys(ref.consts)) {
    const [cls, name] = k.includes('.') ? k.split('.') : [null, k];
    consts[k] = cls ? (LOOK[cls] ? LOOK[cls][name] : undefined) : R[name];
  }
  check('consts', consts, ref.consts, 0);
  // scripts by path
  class Foo extends Node { static K = 3; static Kind = Object.freeze({ A: 0, B: 1 }); static count = 0; static _cache = 1; }
  class Bar extends GObject {}
  register_script('res://scripts/v3/foo.gd', Foo, 'Foo');
  register_script('res://scripts/v3/bar_thing.gd', Bar, '');
  const scr = load('res://scripts/v3/foo.gd');
  check('script', [scr === Foo, ResourceLoader.exists('res://scripts/v3/foo.gd'), scr instanceof Script, scr.can_instantiate(),
    scr.new() instanceof Foo, scr.get_script_constant_map(), scr.get_global_name(), new Foo().get_script().get_global_name(),
    load('res://scripts/v3/bar_thing.gd').get_global_name(), scr.resource_path, ({}) instanceof Script, FileAccess.file_exists('res://scripts/v3/foo.gd')],
    [true, true, true, true, true, { K: 3, Kind: { A: 0, B: 1 } }, 'Foo', 'Foo', '', 'res://scripts/v3/foo.gd', false, true], 0);
  check('class_list', ProjectSettings.get_global_class_list().filter(e => e.class === 'Foo'),
    [{ class: 'Foo', path: 'res://scripts/v3/foo.gd', base: 'Node', language: 'GDScript', icon: '', is_abstract: false, is_tool: false }], 0);
  const hex = new Crypto().generate_random_bytes(8).hex_encode();
  check('crypto', [/^[0-9a-f]{16}$/.test(hex), Marshalls.base64_to_utf8(Marshalls.utf8_to_base64('ढाबा ✓')), Marshalls.raw_to_base64([0, 255, 10, 13])],
    [true, 'ढाबा ✓', 'AP8KDQ=='], 0);
  check('geo_input', [Input.is_mouse_button_pressed(1), Input.is_action_pressed('ui_accept'), Input.get_vector().x], [false, false, 0], 0);
  root.free();
}

// ------------------------------------------------------------------ the asset manifest through preload_all
{
  TranslationServer.clear();
  const base = `${repo}web/`;
  const fetcher = async (url, as) => {
    if (as === 'text') return read(url);
    if (as === 'json') return JSON.parse(read(url));
    if (as === 'blob') return readFile(url, 'binary');
    return readFile(url, 'binary').buffer;
  };
  let progress = 0, last = null;
  const res = await R.preload_all(`${base}assets/manifest.json`, (f, info) => { progress++; last = [f, info.files_done, info.files_total]; },
    { fetch: fetcher, base_url: base, modules: [] });
  check('preload', [res.failed, last[0], last[1] === last[2], progress > 100], [[], 1, true, true], 0);
  check('exists', ['res://ui/main_font.tres', 'res://assets/fonts/NotoSans.ttf', 'res://assets/models/tractor.glb', 'res://assets/audio/tap.wav',
    'res://assets/audio/music_loop.ogg', 'res://assets/audio/music_loop.wav', 'res://config/monetization.local.cfg', 'res://data/economy_v3.json',
    'res://assets/textures/story/simran_avatar.png'].map(p => ResourceLoader.exists(p)),
    [true, false, false, true, true, false, false, true, false], 0);
  const font = load('res://ui/main_font.tres');
  check('main_font', [font.get_class(), font.base_font.font_name, font.base_font.data.length, font.fallbacks.length,
    font.variation_opentype instanceof Map ? font.variation_opentype.get(2003265652) : null, font.resource_path, load('res://ui/main_font.tres') === font,
    ThemeDB.fallback_font === font, load('res://assets/fonts/NotoSans.ttf')],
    ['FontVariationStandIn', 'Baloo 2', 683200, 0, 800, 'res://ui/main_font.tres', true, true, null], 0);
  const eco = load('res://data/economy_v3.json');
  check('json', [typeof eco.data, eco.get_data() !== null, eco.resource_path], ['object', true, 'res://data/economy_v3.json'], 0);
  const mf = FileAccess.open('res://config/monetization.cfg', FileAccess.READ);
  const cf = new ConfigFile();
  check('res_files', [mf.get_as_text() === read(`${repo}config/monetization.cfg`), cf.load('res://config/monetization.cfg'), cf.get_value('ads', 'enabled'),
    FileAccess.get_md5('res://config/monetization.cfg'), FileAccess.get_md5('res://i18n/hi.po'), FileAccess.file_exists('res://i18n/hi.po'),
    DirAccess.get_files_at('res://assets/audio').includes('tap.wav'), DirAccess.get_directories_at('res://assets').includes('models')],
    [true, 0, true, ref.md5[0], ref.md5[1], true, true, true], 0);
  TranslationServer.set_locale('en');
  TranslationServer.set_locale('hi');
  check('project_translation', [TranslationServer.translate('CLAIM'), TranslationServer.get_loaded_locales()], ['इनाम लें', ['hi']], 0);
  check('project_settings', [ProjectSettings.get_setting('application/config/version'), ProjectSettings.get_setting('config_version'),
    ProjectSettings.get_setting('internationalization/locale/translations'), col(ProjectSettings.get_setting('rendering/environment/defaults/default_clear_color'))],
    ['0.3.7', 5, ['res://i18n/hi.po'], [0.62, 0.82, 0.93, 1]], 1e-9);
  const fairy = load('res://assets/models/fairy_bulb_material.tres');
  check('fairy_tres', [fairy.shader && fairy.shader.code.includes('shader_type'), fairy['shader_parameter/low'], fairy.render_priority],
    [true, 0.6, 0], 0);
  // lazy audio: a shell at once (length from the manifest), filled in the background
  const tap = load('res://assets/audio/tap.wav');
  const music = load('res://assets/audio/music_loop.ogg');
  check('audio_shell', [tap instanceof AudioStreamWAV, tap.get_length(), music instanceof AudioStreamOggVorbis, music.get_length(), music.loop,
    load('res://assets/audio/tap.wav') === tap], [true, ref.streams.tap[0], true, ref.streams.music_loop[0], true, true], 1e-5);
  await res.lazy;
  check('audio_loaded', [ResourceLoader.load_threaded_get_status('res://assets/audio/tap.wav'), tap.mix_rate, tap.get_length(), tap.loop_mode,
    music.loop, music.loop_offset, parse_ogg(readFile(`${repo}assets/audio/amb_day.ogg`, 'binary')).frames],
    [3, 22050, ref.streams.tap[0], 0, true, 0, 352800], 1e-6);
  const glb = load('res://assets/models/auto.glb');
  check('glb_pending', [glb.get_class(), glb._bytes.length > 1000, glb.resource_path], ['PendingScene', true, 'res://assets/models/auto.glb'], 0);
  check('texture_shell', [load('res://assets/models/palette.png').get_class(), load('res://assets/models/palette.png').load_path.endsWith('assets/textures/palette.png')],
    ['CompressedTexture2D', true], 0);

  // AudioStreamPlayer without WebAudio: silent voices keep Godot's timing and signals
  const root = new Node();
  const tree = new SceneTree(root);
  const p = new AudioStreamPlayer();
  root.add_child(p);
  let finished = 0;
  p.finished.connect(() => finished++);
  p.stream = tap;
  p.bus = 'SFX';
  p.volume_db = -3.1;
  p.pitch_scale = 1.04;
  p.play();
  const playing0 = p.playing;
  await sleep(20);
  const pos = p.get_playback_position();
  await sleep(120);
  tree.iteration(0.016);
  check('player_oneshot', [playing0, pos > 0.01 && pos < 0.06, p.playing, finished, p.get_bus()], [true, true, false, 1, 'Master'], 0);
  p.stream = music;
  p.play(10.0);
  await sleep(30);
  tree.iteration(0.016);
  const mpos = p.get_playback_position();
  p.stop();
  tree.iteration(0.016);
  check('player_loop', [mpos, p.playing, finished], [10, false, 1], 0);
  p.stream = tap;
  p.play(); p.play();
  check('player_polyphony', [p._voices.length, p.playing], [1, true], 0);
  p.stream = null;
  check('player_set_stream_stops', p.playing, false, 0);
  const off = new AudioStreamPlayer();
  off.stream = tap;
  off.play();
  check('player_outside_tree', off.playing, false, 0);
  root.free();
}

log(`engine messages during the test (${logged.length}, expected ones included):`);
for (const m of [...new Set(logged)]) log('  ' + m.slice(0, 200));
log(`platform_test: ${checks - fails}/${checks} checks passed${fails ? `, ${fails} FAILED` : ''}`);
