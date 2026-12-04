// Platform layer (platform.js, resources.js, audio.js) checked against values
// Godot 4.7.2 printed (tests/ref/platform_ref.json, made by tests/ref/platform_ref.gd),
// plus self-checks where Godot has nothing to print (localStorage, shells, unlock).
// Last section: friend visits (docs/visits). It is the one place the tests load
// ported GAME files (web/src/game/v3/core/visits*.js, the card, the visit HUD,
// the settings popup and, for visit mode, autoload/game.js, analytics.js and
// iap.js): they import the gd/index.js barrel, which needs three.js, so they are
// copied to the same scratch folder with a barrel of the modules below.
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
  // audit 4 Dec 2026 (A3, A4): on a public address ?debug= and ?args= do nothing
  {
    const had = 'location' in globalThis, old = globalThis.location;
    const at = (hostname, search) => {
      globalThis.location = { hostname, search, hash: '' };
      OS._set_query(search);
      return [OS.is_debug_build(), OS.get_cmdline_user_args()];
    };
    check('os_debug_public', [at('dhabarush.example', '?debug=1&args=--fresh,--money=500'), at('192.168.1.5', '?debug=1&args=--fresh'),
      at('localhost', '?debug=1&args=--fresh'), at('127.0.0.1', '?debug=1&args=--fresh'), at('game.localhost', '?debug=1')],
      [[false, []], [false, []], [true, ['--fresh']], [true, ['--fresh']], [true, []]], 0);
    if (had) globalThis.location = old; else delete globalThis.location;
  }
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

// ------------------------------------------------------------------ friend visits (docs/visits): the game module's rules
// The real web/src/game/v3/core/visits*.js and monetization_config.js, copied
// to the scratch folder beside the runtime with their imports pointed at a
// barrel of the modules above (the real gd/index.js pulls in three.js). The
// server is the in-memory FakeServer of tools/visits/tests/visits_logic_test.gd;
// the cases follow that test, plus the web's transport, sharing and page link.
{
  // (the 2D runtime joins the barrel for the card and the settings popup below;
  // SubViewport, which UiIcon imports and these tests never reach, is a stand-in)
  const UI_MODULES = ['canvas.js', 'canvas_containers.js', 'canvas_control.js', 'canvas_item.js', 'canvas_render.js', 'canvas_style.js',
    'canvas_widgets.js', 'text.js', 'viewport.js', 'input.js'];
  for (const f of UI_MODULES) writeFile(`${build}/${f}`, read(`${repo}web/src/gd/${f}`));
  writeFile(`${build}/gd_index.js`, MODULES.concat(UI_MODULES).map(f => `export * from './${f}';`).join('\n') + '\n'
    + "export { HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_CENTER, HORIZONTAL_ALIGNMENT_RIGHT, HORIZONTAL_ALIGNMENT_FILL,\n"
    + "  VERTICAL_ALIGNMENT_TOP, VERTICAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_BOTTOM, VERTICAL_ALIGNMENT_FILL } from './text.js';\n"
    + "export { JSON_ as GDJSON } from './builtins.js';\nexport class SubViewport {}\n");
  // the autoloads the UI files import: whatever the test put in globalThis.__visits_ui
  // (live bindings: the visit-mode part at the end swaps in the real Game and Analytics with __set)
  writeFile(`${build}/autoload.js`, ['Game', 'Sfx', 'Refs', 'Analytics', 'Ads', 'Iap', 'Fx'].map(n => `export let ${n} = globalThis.__visits_ui?.${n};`).join('\n')
    + '\nexport function __set(o) { ({ Game, Sfx, Refs, Analytics, Ads, Iap, Fx } = { Game, Sfx, Refs, Analytics, Ads, Iap, Fx, ...o }); }\n');
  const port = (file, from) => {
    const src = read(`${repo}web/src/game/${from}/${file}`)
      .replace(/from '(?:\.\.\/)+gd\/index\.js'/g, "from './gd_index.js'")
      .replace(/from '(?:\.\.\/)+autoload\.js'/g, "from './autoload.js'")
      .replace(/from '\.\.\/(?:monetization|core)\/(\w+)\.js'/g, "from './$1.js'");
    writeFile(`${build}/${file}`, src);
  };
  port('monetization_config.js', 'v3/monetization');
  port('visits.js', 'v3/core');
  port('visits_http.js', 'v3/core');
  port('visits_platform.js', 'v3/core');
  const { Visits } = await import(`${build}/visits.js`);
  const { VisitsHttp } = await import(`${build}/visits_http.js`);
  const { VisitsPlatform } = await import(`${build}/visits_platform.js`);
  const { MonetizationConfig } = await import(`${build}/monetization_config.js`);
  const vfail0 = fails, vchecks0 = checks;
  const ok = (name, cond, extra = '') => check(`visits: ${name}${cond || extra === '' ? '' : ' | ' + extra}`, !!cond, true, 0);
  const near = (a, b) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));

  // The server's rules in memory, answering at once. mode: "ok" | "down" | "junk".
  class FakeServer {
    dhabas = {}; visits = {}; day = 0; mode = 'ok'; calls = []; posts = [];    // posts: every POST /v1/visit body (step 3)
    request(_server, method, path, body, cb) {
      this.calls.push(method + ' ' + path);
      if (path === '/v1/visit') this.posts.push(JSON.parse(JSON.stringify(body)));
      if (this.mode === 'down') { cb(0, {}); return; }
      if (this.mode === 'error') { cb(500, {}); return; }
      if (this.mode === 'junk') { cb(200, { total: 'many', counted: 'yes', summary: 7 }); return; }
      if (method === 'GET') {
        const c = path.split('/')[3];
        if (!(c in this.dhabas)) { cb(404, { error: 'closed' }); return; }
        cb(200, { summary: JSON.parse(JSON.stringify(this.dhabas[c].summary)) });
        return;
      }
      const code = String(body.code ?? '');
      if (path === '/v1/dhaba') {
        if (code in this.dhabas && this.dhabas[code].secret !== body.secret) { cb(403, {}); return; }
        const total = code in this.dhabas ? this.dhabas[code].total : 0;
        const taps = code in this.dhabas ? this.dhabas[code].taps : 0;
        this.dhabas[code] = { secret: body.secret, summary: body.summary, total, taps };
        cb(200, { ok: true });
      } else if (path === '/v1/visit') {
        if (!(code in this.dhabas)) { cb(404, {}); return; }
        const key = `${code}|${body.visitor ?? ''}|${this.day}`;
        if (key in this.visits) { cb(200, { counted: false }); return; }
        this.visits[key] = 1;
        this.dhabas[code].total += 1;
        // step 3: the helping taps of that visit, 0 to 5 (tools/visits/local_server.py)
        this.dhabas[code].taps += Math.max(0, Math.min(5, Math.trunc(Number(body.taps ?? 0)) || 0));
        cb(200, { counted: true });
      } else if (path === '/v1/visits') {
        if (!(code in this.dhabas)) { cb(404, {}); return; }
        if (this.dhabas[code].secret !== body.secret) { cb(403, {}); return; }
        cb(200, { total: this.dhabas[code].total, taps: this.dhabas[code].taps });
      } else {
        cb(404, {});
      }
    }
    add_dhaba(code, summary) { this.dhabas[code] = { secret: 'x', summary, total: 0, taps: 0 }; }
    bump(code, n) { this.dhabas[code].total += n; }
  }

  // What the module asks of Game (scripts/autoload/game.gd), on the real economy.
  const eco = load('res://data/economy_v3.json').data;
  class FakeGame extends Node {
    eco = eco; tutorial_done = false; _stage = 0; cash = 0; rate = 30.0; saves = 0; rewards = [];
    is_tutorial_done() { return this.tutorial_done; }
    stage() { return this._stage; }
    request_save() { this.saves += 1; }
    add_reward(amount, source) { this.cash += amount; this.rewards.push(source); }
    reward_rate_per_min() { return this.rate; }
    location_id() { return 'nh44'; }
    location_ids() { return ['nh44', 'nh48']; }
    station_ids() { return ['chai', 'tandoor', 'lassi', 'kadai']; }
    built_station_ids() { return ['chai', 'tandoor']; }
    station_level(id) { return id === 'chai' ? 40 : 12; }
    dishes_unlocked(id) { return id === 'chai' ? 4 : 2; }
    station_employees() { return 2; }
    station_proc_level() { return 3; }
    galla_count() { return 2; }
    galla_level(i) { return 5 + i; }
    waiter_count() { return 1; }
    waiter_level() { return 3; }
    renovations() { return 0; }
    table_count() { return 6; }
    signboard_level() { return 2; }
    // step 2 (visit mode): Game holds a friend's dhaba while _v is true
    _v = false; home_rate = 0.0; set_aside = [];
    visiting() { return this._v; }
    visit_home_rate() { return this.home_rate; }
    visit_add_tip(amount) { if (this._v && amount > 0.0) this.set_aside.push(amount); }
  }
  class FakeAnalytics extends Node {
    events = [];
    event(name, params) { this.events.push([name, params]); }
  }
  const root = new Node();
  root.name = 'root';
  new SceneTree(root);
  const analytics = new FakeAnalytics();
  analytics.name = 'Analytics';
  root.add_child(analytics);
  const game = new FakeGame();
  game.name = 'Game';
  root.add_child(game);

  const DAY0 = 1795000000;     // a pinned clock (the module's debug_now)
  const OTHER = ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb', 'cccccccccccccccc', 'dddddddddddddddd'];

  // ---- the economy block and the config section reach the web build
  ok('economy has the visits block', eco.visits && eco.visits.host_per_day === 5 && eco.visits.visitor_per_day === 3 && eco.visits.guest_gap_s === 60);
  ok('economy has the step 3 numbers', eco.visits.help_taps === 5 && eco.visits.help_minutes === 0.2 && eco.visits.help_min === 10 && eco.visits.neighbours_max === 20
    && deq([Visits.DEF.help_taps, Visits.DEF.help_minutes, Visits.DEF.help_min, Visits.DEF.neighbours_max], [5, 0.2, 10, 20], 0), show(eco.visits));
  ok('config has [visits], both empty', deq(MonetizationConfig.section('visits'), { server_url: '', link_base: '' }, 0), show(MonetizationConfig.section('visits')));

  // ---- off without a server
  OS._set_query('');
  const m = new Visits();
  m.setup(game);
  ok('off with no server address', !m.enabled() && m.share_link() === '' && m.state().enabled === false && m.state().can_share === false);
  m.sync();
  m.open_link(OTHER[0]);
  ok('off: a link shows nothing, nothing is asked', m.card().state === '' && game.get_child_count() === 0);
  ok('off: nothing to save', deq(m.save_dict(), {}, 0));

  const srv = new FakeServer();
  m.set_transport(srv);
  m.debug_set_server('http://test.invalid/');
  m.debug_now(DAY0);
  ok('debug_set_server turns it on, slash trimmed', m.enabled() && m._server === 'http://test.invalid');

  // ---- locked until the tutorial is done and the shack stands
  ok('no button during the tutorial', !m.can_share());
  game.tutorial_done = true;
  ok('no button on the cart', !m.can_share() && m.share_link() === '');
  game._stage = 2;
  ok('button from the shack on', m.can_share() && m.state().can_share === true);

  // ---- sharing
  const link = m.share_link();
  const code = m.code;
  ok('share makes a 16-letter code', code.length === 16 && /^[a-z2-7]{16}$/.test(code) && link.endsWith(code), link);
  ok('the secret is 32 hex digits', /^[0-9a-f]{32}$/.test(m.secret));
  ok('plain app link by default', link.startsWith('dhabarush://d/'));
  ok('summary uploaded', code in srv.dhabas && srv.dhabas[code].summary.v === 1 && srv.dhabas[code].secret === m.secret);
  const up = srv.dhabas[code].summary;
  ok('summary holds no text but ids', up.loc === 'nh44' && 'st' in up && 'rate' in up);
  ok('summary numbers', deq(up, { v: 1, stage: 2, loc: 'nh44', reno: 0, st: { chai: [40, 2, 3, 4], tandoor: [12, 2, 3, 2] }, gal: [5, 6], wai: [3],
    tab: 6, board: 2, dishes: 6, low: 12, rate: 30 }, 1e-9), show(up));
  ok('summary is small', JSON.stringify(up).length < 1536, String(JSON.stringify(up).length));
  ok('sharing again keeps the code', m.share_link() === link);
  ok('share events', deq(analytics.events.map(e => [e[0], e[1].first]), [['visit_share', true], ['visit_share', false]], 0), show(analytics.events));
  ok('link_base from the config is used', (() => { m._link_base = 'https://example.test/d/'; const l = m.link_for(code); m._link_base = ''; return l === 'https://example.test/d/' + code; })());

  // ---- visits become guests, once
  m.sync();
  ok('no visits, no guests', m.guests === 0);
  srv.bump(code, 2);
  m.sync();
  ok('two visits, two guests', m.guests === 2 && m.state().guests === 2, String(m.guests));
  m.sync();
  ok('a second sync adds none', m.guests === 2);

  // ---- one at a time, a gap apart
  ok('first guest may walk in', m.take_guest());
  ok('not two at once', !m.take_guest());
  m.tick(59.0);
  ok('not before the gap', !m.take_guest());
  m.tick(2.0);
  ok('second after the gap', m.take_guest());
  m.tick(61.0);
  ok('none beyond those owed', !m.take_guest());

  // ---- the tip
  game.cash = 0;
  const want = Math.max(100.0, Visits._nice(game.rate * 2.0));
  const tip = m.guest_paid();
  ok('tip = 2 min of takings, at least 100', near(tip, want) && tip === 100, `${tip} want ${want}`);
  ok('tip credited to cash', near(game.cash, tip) && game.rewards.at(-1) === 'friend_tip', String(game.cash));
  ok('one guest still owed', m.guests === 1);
  game.rate = 1234.0;
  ok('a bigger dhaba: 2 min, two significant digits', m.next_tip() === 2500, String(m.next_tip()));
  game.rate = 30.0;

  // ---- a guest who leaves unpaid comes again
  m.guest_lost();
  m.tick(61.0);
  ok('lost guest may walk in again', m.take_guest());
  m.scene_reset();
  m.tick(61.0);
  ok('a new scene: the walking guest is owed again', m.take_guest());
  m.guest_paid();
  ok('no guests left', m.guests === 0 && m.guest_paid() === 0);

  // ---- five tips a day
  srv.bump(code, 6);
  m.sync();
  ok('six more guests', m.guests === 6);
  const tips = [];
  for (let i = 0; i < 6; i++) tips.push(m.guest_paid() > 0);
  ok('tips 3, 4, 5 paid; the rest pay the bill only', deq(tips, [true, true, true, false, false, false], 0), show(tips));
  ok('next_tip is 0 when the day is used', m.next_tip() === 0 && m.state().tips_today === 5 && m.state().tips_max === 5);
  m.debug_now(DAY0 + 86400);
  ok('next day the tip is back', m.next_tip() > 0 && m.state().tips_today === 0);

  // ---- Rani's line, once a day
  srv.bump(code, 1);
  m.sync();
  ok('announce when a guest is owed', m.take_announce());
  ok('not twice the same day', !m.take_announce());
  m.guest_paid();
  ok('no announce with no guest', !m.take_announce());

  // ---- save and load
  srv.bump(code, 3);
  m.sync();
  const text = JSON.stringify(m.save_dict());
  m.load_dict({});
  ok('an old save (no block) loads clean', m.code === '' && m.guests === 0);
  m.load_dict(JSON.parse(text));
  ok('guests survive a save and load', m.guests === 3 && m.code === code && m.seen_total === 12 && m.tips_today === 1 && m.said_day === m.day);
  m.load_dict({ code: 'NOT A CODE', secret: 'zz', guests: 999, visited: ['bad', 7] });
  ok('a damaged block is clamped', m.code === '' && m.secret === '' && m.guests <= 20 && m.visited.length === 0);
  m.load_dict(JSON.parse(text));

  // ---- server trouble: nothing paid, nothing lost
  const before = m.guests;
  srv.mode = 'down';
  srv.bump(code, 1);
  m.sync();
  ok('server down: guests unchanged', m.guests === before);
  m.sync();
  ok('server down: the next sync still asks', srv.calls.at(-1) === 'POST /v1/visits' && m._busy_sync === false);
  srv.mode = 'junk';
  m.sync();
  ok('rubbish answer: guests unchanged', m.guests === before);
  srv.mode = 'ok';
  m.sync();
  ok('back up: the missed visit arrives', m.guests === before + 1);
  srv.dhabas[code].total = 0;
  m.sync();
  ok('a server total below ours adds no guests', m.guests === before + 1 && m.seen_total === 0);
  delete srv.dhabas[code];
  m.sync();
  ok('a forgotten dhaba is uploaded again', code in srv.dhabas);

  // ---- the summary upload waits push_s between two (a forced one does not)
  {
    const n0 = srv.calls.filter(c => c === 'POST /v1/dhaba').length;
    m.sync();
    const n1 = srv.calls.filter(c => c === 'POST /v1/dhaba').length;
    m.debug_now(DAY0 + 86400 + 3601);
    m.sync();
    const n2 = srv.calls.filter(c => c === 'POST /v1/dhaba').length;
    m.debug_now(DAY0 + 86400);
    ok('summary upload at most once an hour', n1 === n0 && n2 === n1 + 1, `${n0} ${n1} ${n2}`);
  }

  // ---- guests are capped
  srv.bump(code, 500);
  m.sync();
  ok('at most 20 guests wait', m.guests === 20, String(m.guests));

  // ---- visitor
  const their = { v: 1, stage: 2, loc: 'nh44', reno: 1, st: { chai: [40, 2, 3, 4], nonsense: [1, 1, 1, 1] },
    gal: [5, 6], wai: [3], tab: 6, board: 2, dishes: 9, low: 40, rate: 250.0 };
  for (const c of OTHER) srv.add_dhaba(c, their);
  m.open_link(link);
  ok("own link shows 'own'", m.card().state === 'own');
  m.open_link('https://example.test/d/' + OTHER[0] + '?x=1');
  const card = m.card();
  ok("a friend's link shows the card", card.state === 'ready' && card.summary.dishes === 9 && card.code === OTHER[0], show(card));
  ok('unknown counters are dropped', !('nonsense' in card.summary.st) && 'chai' in card.summary.st);
  game.cash = 0;
  const vwant = Math.max(50.0, Visits._nice(game.rate * 1.0));
  ok('the card names the tip', near(card.tip, vwant));
  m.namaste();
  ok("Namaste pays 1 min of the visitor's takings", m.card().state === 'done' && near(game.cash, vwant) && game.rewards.at(-1) === 'visit_tip', `${game.cash} want ${vwant}`);
  ok('a visitor code was made', /^[a-z2-7]{16}$/.test(m.visitor) && m.visitor !== m.code);
  ok("the host's total moved", srv.dhabas[OTHER[0]].total === 1);
  m.namaste();
  ok('a second tap pays nothing', near(game.cash, vwant));
  m.open_link(OTHER[0]);
  ok("same dhaba, same day: 'already'", m.card().state === 'already');
  m.namaste();
  ok('and pays nothing', near(game.cash, vwant) && srv.dhabas[OTHER[0]].total === 1);
  for (const i of [1, 2]) {
    m.open_link('dhabarush://d/' + OTHER[i] + '/');
    m.namaste();
  }
  ok('three dhabas paid', near(game.cash, vwant * 3.0) && m.state().visited_today === 3 && m.state().visits_max === 3, String(game.cash));
  m.open_link(OTHER[3]);
  ok("the fourth shows 'limit'", m.card().state === 'limit');
  m.namaste();
  ok('and pays nothing', near(game.cash, vwant * 3.0) && srv.dhabas[OTHER[3]].total === 0);
  {
    const again = new Visits();
    again.setup(game);
    again.set_transport(srv);
    again.debug_set_server('http://test.invalid');
    again.debug_now(DAY0 + 86400);
    again.load_dict(JSON.parse(JSON.stringify(m.save_dict())));
    again.open_link(OTHER[3]);
    ok('the day\'s visits survive a save and load', again.visited.length === 3 && again.card().state === 'limit' && again.visitor === m.visitor);
  }
  m.debug_now(DAY0 + 2 * 86400);
  srv.day += 1;
  m.open_link(OTHER[3]);
  ok('next day the limit is back', m.card().state === 'ready');

  srv.mode = 'down';
  m.namaste();
  ok('server down: Namaste pays nothing and says so', m.card().state === 'offline' && near(game.cash, vwant * 3.0) && m.visited.length === 0);
  m.open_link(OTHER[2]);
  ok('server down: the card says offline', m.card().state === 'offline');
  srv.mode = 'junk';
  m.open_link(OTHER[2]);
  ok('rubbish answer: offline, not a crash', m.card().state === 'offline');
  srv.mode = 'ok';
  m.open_link(OTHER[2]);
  srv.mode = 'junk';
  m.namaste();
  ok('rubbish answer to Namaste: offline, nothing paid', m.card().state === 'offline' && near(game.cash, vwant * 3.0));
  srv.mode = 'ok';
  m.open_link('zzzzzzzzzzzzzzzz');
  ok("an unknown dhaba shows 'closed'", m.card().state === 'closed');
  srv.add_dhaba('eeeeeeeeeeeeeeee', { v: 2, loc: 'nh44' });
  m.open_link('eeeeeeeeeeeeeeee');
  ok("a newer summary shows 'update'", m.card().state === 'update');
  srv.add_dhaba('ffffffffffffffff', { v: 1, loc: 'atlantis' });
  m.open_link('ffffffffffffffff');
  ok("an unknown location shows 'update'", m.card().state === 'update');
  srv.add_dhaba('gggggggggggggggg', { v: 1, loc: 'nh48', stage: 99, reno: -4, st: { chai: [1e9, 'x', 3] , lassi: [5, 500, -1, 4.9] }, gal: 'no',
    wai: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18], tab: 1e12, board: null, dishes: '9', rate: -5 });
  m.open_link('gggggggggggggggg');
  ok('a wild summary is clamped', m.card().state === 'ready' && deq(m.card().summary, { v: 1, stage: 2, loc: 'nh48', reno: 0, st: { lassi: [5, 99, 0, 4] },
    gal: [], wai: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], tab: 99, board: 0, dishes: 0, low: 0, rate: 0 }, 0), show(m.card().summary));
  m.open_link('not a link at all');
  ok('a bad link shows nothing', m.card().state === '');
  m.open_link(OTHER[2]);
  m.close_card();
  ok('close hides the card', m.card().state === '');

  // ---- an answer that comes after the card was closed or replaced is dropped
  {
    const held = [];
    const slow = { request: (_s, method, path, body, cb) => held.push(() => srv.request(_s, method, path, body, cb)) };
    m.set_transport(slow);
    m.open_link(OTHER[2]);
    ok('loading while the server has not answered', m.card().state === 'loading');
    m.close_card();
    held.shift()();
    ok('a late summary does not reopen a closed card', m.card().state === '');
    m.open_link(OTHER[2]);
    held.shift()();
    const cash0 = game.cash;
    m.namaste();
    ok('Namaste shows loading until the server answers', m.card().state === 'loading' && game.cash === cash0);
    m.close_card();
    held.shift()();
    ok('a visit counted after the card closed is still paid, once', near(game.cash, cash0 + vwant) && m.card().state === '' && m.visited.includes(OTHER[2]));
    m.set_transport(srv);
  }

  // ---- the pending link (launch from a link)
  m.set_pending_link('https://example.test/d/' + OTHER[1]);
  ok('a pending link is kept as its code, returned once', m.take_pending_link() === OTHER[1] && m.take_pending_link() === '');
  m.set_pending_link('rubbish');
  ok('a bad pending link is nothing', m.take_pending_link() === '');

  // ---- a wipe keeps the visitor's day, drops the dhaba's code
  const vis = m.visited.length;
  m.reset();
  ok('wipe: new dhaba code next time, visitor limit kept', m.code === '' && m.visited.length === vis && vis > 0 && m.visitor !== '');
  ok('wipe: a new code on the next share', m.share_link() !== link && m.code !== code && m.code.length === 16);

  // ---- debug flags (?debug=1&args=...), ignored in a release page
  OS._set_query('?args=--visits-server=http://dbg.invalid/,--visit=' + OTHER[0] + ',--friend-guests=3');
  const rel = new Visits();
  rel.setup(game);
  rel.on_launch();
  ok('release page: the flags do nothing', !rel.enabled() && rel.take_pending_link() === '' && rel.guests === 0);
  OS._set_query('?debug=1&args=--visits-server=http://dbg.invalid/,--visit=' + OTHER[0] + ',--friend-guests=3');
  const dbg = new Visits();
  dbg.setup(game);
  dbg.set_transport(srv);
  dbg.on_launch();
  ok('debug page: --visits-server, --visit and --friend-guests', dbg.enabled() && dbg._server === 'http://dbg.invalid' && dbg.guests === 3
    && dbg.take_pending_link() === OTHER[0]);
  dbg.reset();
  ok('debug page: the guests come back after a wipe', dbg.guests === 3);
  OS._set_query('');

  // ---- the page address (web): ?d=<code> or #d=<code>
  {
    const had = 'location' in globalThis, old = globalThis.location;
    const page = (search, hash) => { globalThis.location = { search, hash }; return VisitsPlatform.page_link(); };
    ok('page link: ?d=', page('?d=' + OTHER[0], '') === OTHER[0]);
    ok('page link: among other keys', page('?debug=1&d=' + OTHER[1] + '&args=--fresh', '') === OTHER[1]);
    ok('page link: #d=', page('', '#d=' + OTHER[2]) === OTHER[2]);
    ok('page link: the query wins over the hash', page('?d=' + OTHER[0], '#d=' + OTHER[2]) === OTHER[0]);
    ok('page link: a whole link, percent-encoded', page('?d=' + encodeURIComponent('https://example.test/d/' + OTHER[3]), '') === 'https://example.test/d/' + OTHER[3]);
    ok('page link: none', page('?debug=1&dd=x', '#top') === '' && page('', '') === '' && page('?d=', '') === '');
    m.set_pending_link(page('?d=' + OTHER[3], ''));
    ok('page link: reaches the module as a code', m.take_pending_link() === OTHER[3]);
    m.set_pending_link(page('?d=<script>', ''));
    ok('page link: junk in the address is nothing', m.take_pending_link() === '');
    if (had) globalThis.location = old; else delete globalThis.location;
    ok('page link: no location object (this shell)', had || VisitsPlatform.page_link() === '');
  }

  // ---- sharing (web): the browser's share sheet, else the clipboard
  {
    const had = 'navigator' in globalThis, old = globalThis.navigator;
    const msg = 'Come and see my dhaba in Dhaba Rush! ' + link;
    try { delete globalThis.navigator; } catch (e) { /* keep */ }
    if (!('navigator' in globalThis)) {
      ok('share: no link, nothing', VisitsPlatform.share('') === '');
      ok('share: no share sheet -> copied', VisitsPlatform.share(link) === 'copied' && DisplayServer.clipboard_get() === msg, DisplayServer.clipboard_get());
      const shared = [];
      globalThis.navigator = { share: (d) => { shared.push(d); return Promise.resolve(); } };
      DisplayServer.clipboard_set('untouched');
      ok('share: the share sheet gets the invitation', VisitsPlatform.share(link) === 'shared' && deq(shared, [{ text: msg }], 0) && DisplayServer.clipboard_get() === 'untouched');
      let copied = 0;
      globalThis.navigator = { share: () => Promise.reject({ name: 'AbortError' }) };
      const r1 = VisitsPlatform.share(link, () => { copied++; });
      await sleep(0);
      ok('share: the player closed the sheet -> nothing', r1 === 'shared' && copied === 0 && DisplayServer.clipboard_get() === 'untouched');
      globalThis.navigator = { share: () => Promise.reject({ name: 'NotAllowedError' }) };
      const r2 = VisitsPlatform.share(link, () => { copied++; });
      await sleep(0);
      ok('share: the browser refused the sheet -> copied, and says so', r2 === 'shared' && copied === 1 && DisplayServer.clipboard_get() === msg);
      globalThis.navigator = { share: () => { throw new Error('no'); } };
      DisplayServer.clipboard_set('untouched');
      ok('share: a share() that throws -> copied', VisitsPlatform.share(link) === 'copied' && DisplayServer.clipboard_get() === msg);
    }
    if (had) globalThis.navigator = old; else delete globalThis.navigator;
  }

  // ---- the real transport (web): fetch() behind the same contract
  {
    const had = 'fetch' in globalThis, old = globalThis.fetch;
    const http = new VisitsHttp();
    const got = [];
    const cb = (status, data) => got.push([status, data]);
    const answer = (status, text) => Promise.resolve({ status, text: () => Promise.resolve(text) });
    delete globalThis.fetch;
    http.request('http://s.invalid', 'GET', '/v1/dhaba/x', {}, cb);
    ok('http: no fetch in this shell -> status 0 at once', deq(got, [[0, {}]], 0));
    const seen = [];
    let reply = () => answer(200, '{"total": 3}');
    globalThis.fetch = (url, opt) => { seen.push([url, opt]); return reply(); };
    got.length = 0;
    http.request('', 'GET', '/v1/dhaba/x', {}, cb);
    ok('http: no server -> status 0, nothing sent', deq(got, [[0, {}]], 0) && seen.length === 0);
    got.length = 0;
    http.request('http://s.invalid', 'POST', '/v1/visits', { secret: 's', code: 'c' }, cb);
    ok('http: never answers inside request()', got.length === 0 && http._live === 1);
    await sleep(0);
    ok('http: a JSON answer', deq(got, [[200, { total: 3 }]], 0) && http._live === 0, show(got));
    ok('http: POST sends JSON', seen[0][0] === 'http://s.invalid/v1/visits' && seen[0][1].method === 'POST'
      && seen[0][1].headers['Content-Type'] === 'application/json' && deq(JSON.parse(seen[0][1].body), { code: 'c', secret: 's' }, 0)
      && seen[0][1].redirect === 'error', show(seen[0]));
    got.length = 0;
    http.request('http://s.invalid', 'GET', '/v1/dhaba/abc', { ignored: 1 }, cb);
    await sleep(0);
    ok('http: GET has no body', seen[1][0] === 'http://s.invalid/v1/dhaba/abc' && seen[1][1].method === 'GET' && !('body' in seen[1][1]) && got.length === 1);
    const one = async (r) => { reply = r; got.length = 0; http.request('http://s.invalid', 'GET', '/x', {}, cb); await sleep(0); return got.slice(); };
    ok('http: 404 with a JSON body keeps its status', deq(await one(() => answer(404, '{"error":"closed"}')), [[404, { error: 'closed' }]], 0));
    ok('http: 404 with no JSON keeps its status', deq(await one(() => answer(404, 'Not found')), [[404, {}]], 0));
    ok('http: a 200 that is not JSON is no answer', deq(await one(() => answer(200, '<html>Sign in to the Wi-Fi</html>')), [[0, {}]], 0));
    ok('http: a 200 with a JSON list is no answer', deq(await one(() => answer(200, '[1,2]')), [[0, {}]], 0));
    ok('http: an answer over 4096 characters is no answer', deq(await one(() => answer(200, '{"a":"' + 'x'.repeat(5000) + '"}')), [[0, {}]], 0));
    ok('http: a failed fetch is no answer', deq(await one(() => Promise.reject(new TypeError('offline'))), [[0, {}]], 0));
    ok('http: a fetch that throws is no answer', deq(await one(() => { throw new Error('blocked'); }), [[0, {}]], 0) && http._live === 0);
    ok('http: a body that cannot be read is no answer', deq(await one(() => Promise.resolve({ status: 200, text: () => Promise.reject(new Error('cut')) })), [[0, {}]], 0));
    // timeout: the call is answered 0 once, a late answer is dropped
    const t_old = VisitsHttp.TIMEOUT_S;
    VisitsHttp.TIMEOUT_S = 0.02;
    let late = null, aborted = 0;
    const AC_had = 'AbortController' in globalThis, AC_old = globalThis.AbortController;
    globalThis.AbortController = class { constructor() { this.signal = {}; } abort() { aborted++; } };
    reply = () => new Promise((res) => { late = res; });
    got.length = 0;
    http.request('http://s.invalid', 'GET', '/slow', {}, cb);
    await sleep(60);
    ok('http: no answer in time -> status 0, the call aborted', deq(got, [[0, {}]], 0) && aborted === 1 && http._live === 0 && 'signal' in seen.at(-1)[1], show(got));
    late({ status: 200, text: () => Promise.resolve('{"total": 9}') });
    await sleep(0);
    ok('http: a late answer is dropped', got.length === 1);
    if (AC_had) globalThis.AbortController = AC_old; else delete globalThis.AbortController;
    // at most MAX_LIVE calls at once
    reply = () => new Promise(() => {});
    got.length = 0;
    VisitsHttp.TIMEOUT_S = 0.05;
    for (let i = 0; i < 6; i++) http.request('http://s.invalid', 'GET', '/hang', {}, cb);
    ok('http: the fifth and sixth call at once are refused', deq(got, [[0, {}], [0, {}]], 0) && http._live === 4);
    await sleep(120);
    ok('http: the four time out', got.length === 6 && got.every(g => g[0] === 0) && http._live === 0);
    VisitsHttp.TIMEOUT_S = t_old;

    // the module makes this transport itself when none was set (Game's child "VisitsHttp")
    register_script(Visits.HTTP_PATH, VisitsHttp, '');
    const own = new Visits();
    own.setup(game);
    own.debug_set_server('http://own.invalid');
    own.debug_now(DAY0);
    reply = () => answer(200, JSON.stringify({ summary: their }));
    const n_seen = seen.length;
    own.open_link(OTHER[0]);
    ok('module: makes its own transport, the card loads meanwhile', own.card().state === 'loading' && game.get_node_or_null('VisitsHttp') instanceof VisitsHttp);
    await sleep(0);
    ok('module: the card through fetch', own.card().state === 'ready' && seen.length === n_seen + 1 && seen.at(-1)[0] === 'http://own.invalid/v1/dhaba/' + OTHER[0], show(own.card()));
    reply = () => Promise.reject(new TypeError('offline'));
    own.open_link(OTHER[1]);
    await sleep(0);
    ok('module: offline through fetch', own.card().state === 'offline');
    if (had) globalThis.fetch = old; else delete globalThis.fetch;
  }
  // ---- step 2: in a friend's dhaba (game.visiting()) the module is quiet
  {
    const v = new Visits();
    v.setup(game);
    v.set_transport(srv);
    v.debug_set_server('http://test.invalid');
    v.debug_now(DAY0 + 20 * 86400);
    srv.day = 20;
    srv.mode = 'ok';
    game.tutorial_done = true;
    game._stage = 2;
    game.rate = 30.0;
    const vlink = v.share_link();
    const vcode = v.code;
    srv.bump(vcode, 2);
    v.sync();
    ok('mode: at home two guests wait', vlink !== '' && v.guests === 2);
    v.open_link(OTHER[0]);
    ok('mode: at home the card names the tip at the own rate', v.card().state === 'ready' && near(v.card().tip, 50));
    v.close_card();
    ok('mode: at home close_card closes', v.card().state === '');

    // walk in: Game now holds the friend's dhaba (rate 9999); the player's own rate was 600
    game._v = true;
    game.home_rate = 600.0;
    game.rate = 9999.0;
    game.set_aside = [];
    game.cash = 0;
    game.rewards = [];
    const upload0 = JSON.stringify(srv.dhabas[vcode]);
    let n0 = srv.calls.length;
    const ev0 = analytics.events.length;
    ok('mode: no share from a friend\'s dhaba', v.share_link() === '' && srv.calls.length === n0 && analytics.events.length === ev0);
    srv.bump(vcode, 3);
    v.sync();
    ok('mode: sync asks nothing', srv.calls.length === n0 && v.guests === 2 && v._busy_sync === false);
    v._push_summary(true);
    ok('mode: the friend\'s dhaba is never uploaded as ours', srv.calls.length === n0 && JSON.stringify(srv.dhabas[vcode]) === upload0.replace(/"total":\d+/, '"total":' + srv.dhabas[vcode].total));
    ok('mode: no friend guests', !v.take_guest() && v._walking === 0);
    ok('mode: no announce', !v.take_announce() && v.said_day === '');
    ok('mode: guest_paid pays nothing and keeps the guest', v.guest_paid() === 0 && v.guests === 2 && game.cash === 0 && v.tips_today === 0);
    {
      // a /v1/visits answer that was on its way when the visit began is dropped
      game._v = false;
      const held = [];
      v.set_transport({ request: (_s, method, path, body, cb) => held.push(() => srv.request(_s, method, path, body, cb)) });
      v.sync();
      game._v = true;
      while (held.length) held.shift()();
      v.set_transport(srv);
      ok('mode: a total that lands during the visit adds no guests', v.guests === 2 && v._busy_sync === false, String(v.guests));
    }

    // the visit screen's card
    v.open_link(OTHER[0]);
    ok('mode: the tip is sized by the visitor\'s own rate', v.card().state === 'ready' && near(v.card().tip, 600), String(v.card().tip));
    v.close_card();
    ok('mode: close_card does nothing during a visit', v.card().state === 'ready' && v.card().code === OTHER[0]);
    const total0 = srv.dhabas[OTHER[0]].total;
    v.namaste();
    ok('mode: Namaste counts the visit', srv.dhabas[OTHER[0]].total === total0 + 1 && v.card().state === 'done' && near(v.card().tip, 600));
    ok('mode: the tip is set aside (visit_add_tip), not paid into this dhaba', deq(game.set_aside, [600], 1e-9) && game.cash === 0 && game.rewards.length === 0, show(game.set_aside));
    v.namaste();
    ok('mode: a second Namaste sets nothing aside', game.set_aside.length === 1);
    {
      // Namaste answered after the card was replaced: still set aside, once
      const held = [];
      v.open_link(OTHER[1]);
      v.set_transport({ request: (_s, method, path, body, cb) => held.push(() => srv.request(_s, method, path, body, cb)) });
      v.namaste();
      ok('mode: loading while the server has not answered', v.card().state === 'loading');
      v.end_card();
      ok('mode: end_card closes the card during a visit', v.card().state === '');
      held.shift()();
      ok('mode: a visit counted after end_card is still set aside, the card stays closed', game.set_aside.length === 2 && v.card().state === '' && v.visited.includes(OTHER[1]));
      v.open_link(OTHER[2]);
      ok('mode: loading', v.card().state === 'loading');
      v.end_card();
      held.shift()();
      ok('mode: a summary that lands after end_card does not reopen it', v.card().state === '');
      v.set_transport(srv);
    }

    // home again
    game._v = false;
    game.rate = 30.0;
    n0 = srv.calls.length;
    v.sync();
    ok('mode: at home the sync asks again and the missed visits arrive', srv.calls.length > n0 && v.guests === 5, String(v.guests));
    ok('mode: at home guests walk in again', v.take_guest());
    v.open_link(OTHER[2]);
    v.namaste();
    ok('mode: at home Namaste pays cash at the own rate', near(game.cash, 50) && game.rewards.at(-1) === 'visit_tip' && game.set_aside.length === 2);
    v.end_card();
    ok('mode: end_card also closes at home', v.card().state === '');
  }

  // ---- step 3: helping taps and neighbours (the cases of visits_logic_test.gd, on a
  // module and a server of their own, plus help_tap() and the queue's corners)
  {
    const s3 = new FakeServer();
    const h = new Visits();
    h.setup(game);
    h.set_transport(s3);
    h.debug_set_server('http://test.invalid');
    h.debug_now(DAY0 + 50 * 86400);
    game._v = false;
    game.tutorial_done = true;
    game._stage = 2;
    game.rate = 30.0;
    game.set_aside = [];
    h.share_link();
    const c2 = h.code;
    for (const c of OTHER) s3.add_dhaba(c, their);
    const walk_in = (c) => { h.open_link(c); h.visit_started(c, h.card().summary); };

    // -- a walk-in visit is queued, sent on the way home, retried
    const ev0 = analytics.events.length;
    walk_in(OTHER[0]);
    ok('step 3: walking in marks the visit and queues it', h.visited.includes(OTHER[0]) && deq(h.unsent, [{ code: OTHER[0], taps: 0 }], 0)
      && h.help_state().left === 5, show([h.visited, h.unsent, h.help_state()]));
    ok('step 3: help_state names max, taps, why and the tip', deq(h.help_state(), { left: 5, max: 5, taps: 0, why: '', tip: 10 }, 1e-9), show(h.help_state()));
    ok('step 3: the card says done, with no tip of its own', h.card().state === 'done' && h.card().tip === 0 && h.card().code === OTHER[0]);
    ok('step 3: a visitor code was made', /^[a-z2-7]{16}$/.test(h.visitor) && h.visitor !== c2);
    ok('step 3: visit_made is reported', deq(analytics.events.slice(ev0).filter(e => e[0] === 'visit_made').map(e => e[1]), [{ counts: true, n_today: 1 }], 0),
      show(analytics.events.slice(ev0)));
    ok('step 3: not on the server yet', s3.dhabas[OTHER[0]].total === 0 && s3.posts.length === 0);
    ok('step 3: a helping tap outside a visit pays nothing', h.help_tap() === 0 && h.help_state().left === 5 && game.set_aside.length === 0);
    s3.mode = 'down';
    h.visit_left();
    ok('step 3: server down on the way home: the visit stays queued', h.unsent.length === 1 && s3.posts.length === 1 && h._posting === false);
    ok('step 3: home again there are no taps to give', deq(h.help_state(), { left: 0, max: 5, taps: 0, why: '', tip: 10 }, 1e-9));
    s3.mode = 'error';
    h.sync();
    ok('step 3: a server error keeps it queued too', h.unsent.length === 1 && s3.posts.length === 2);
    const kept = JSON.stringify(h.save_dict());
    h.load_dict(JSON.parse(kept));
    ok('step 3: the queue survives a save and load', deq(h.unsent, [{ code: OTHER[0], taps: 0 }], 0) && h.neighbours.length === 1 && h.neighbours[0].code === OTHER[0]);
    s3.mode = 'ok';
    h.sync();
    ok('step 3: the next sync sends it', h.unsent.length === 0 && s3.dhabas[OTHER[0]].total === 1
      && deq(s3.posts.at(-1), { code: OTHER[0], visitor: h.visitor, taps: 0 }, 0), show(s3.posts.at(-1)));
    const n_posts = s3.posts.length;
    h.sync();
    ok('step 3: and only once', s3.dhabas[OTHER[0]].total === 1 && s3.posts.length === n_posts);
    walk_in(OTHER[0]);
    ok("step 3: the same dhaba again today: a look only ('already')", h.help_state().left === 0 && h.help_state().why === 'already' && h.unsent.length === 0
      && h.card().state === 'already');
    h.visit_left();
    for (const i of [1, 2]) { walk_in(OTHER[i]); h.visit_left(); }
    walk_in(OTHER[3]);
    ok("step 3: the fourth dhaba of the day: a look only ('limit')", h.help_state().left === 0 && h.help_state().why === 'limit' && h.card().state === 'limit'
      && !h.visited.includes(OTHER[3]));
    h.visit_left();
    ok('step 3: three visits reached the server', s3.dhabas[OTHER[1]].total === 1 && s3.dhabas[OTHER[2]].total === 1 && s3.dhabas[OTHER[3]].total === 0
      && h.unsent.length === 0);

    // -- neighbours
    const nl = h.neighbour_list();
    ok('step 3: neighbours: newest first, each once', nl.length === 4 && nl[0].code === OTHER[3] && nl[3].code === OTHER[0], show(nl.map(n => n.code)));
    ok("step 3: neighbours know today's visits", nl[3].today === true && nl[0].today === false);
    ok("step 3: a neighbour keeps a line's worth, not the counters", nl[0].summary.dishes === 9 && deq(nl[0].summary.st, {}, 0) && deq(nl[0].summary.gal, [], 0)
      && deq(nl[0].summary.wai, [], 0) && nl[0].summary.loc === 'nh44' && nl[0].summary.stage === 2);
    nl[0].summary.dishes = 1;
    ok('step 3: the list is a copy', h.neighbour_list()[0].summary.dishes === 9);
    for (let i = 0; i < 30; i++) h._remember('a'.repeat(14) + 'abcdefghijklmnopqrstuvwxyz234567'[i] + 'z', their);
    ok('step 3: at most 20 neighbours are kept', h.neighbour_list().length === 20 && h.neighbours.length === 20);
    const top = h.neighbour_list()[0].code;
    h._remember(c2, their);
    ok('step 3: our own dhaba is never a neighbour', h.neighbour_list()[0].code === top && !h.neighbour_list().some(n => n.code === c2));
    h._remember('not a code', their);
    h._remember('zzzzzzzzzzzzzzzz', { v: 2, loc: 'nh44' });
    ok('step 3: a bad code or a summary that cannot be shown is not kept', h.neighbour_list()[0].code === top && h.neighbours.length === 20);
    {
      const back = new Visits();
      back.setup(game);
      back.debug_now(DAY0 + 50 * 86400);
      const blk = JSON.parse(JSON.stringify(h.save_dict()));
      back.load_dict(blk);
      ok('step 3: neighbours survive a save and load, in order', deq(back.neighbour_list(), h.neighbour_list(), 0));
      blk.neighbours = blk.neighbours.concat(blk.neighbours).concat([{ code: 'bad' }, 7, { code: OTHER[0], summary: { v: 9 } }]);
      blk.unsent = [{ code: OTHER[0], taps: 99 }, { code: 'bad', taps: 1 }, 5, { code: OTHER[1], taps: -3 }, { code: OTHER[2] }].concat(
        Array.from({ length: 10 }, () => ({ code: OTHER[3], taps: 2 })));
      blk.seen_taps = -4; blk.new_taps = 'many';
      back.load_dict(blk);
      ok('step 3: a damaged block is clamped', back.neighbours.length === 20 && back.unsent.length === 8
        && deq(back.unsent.slice(0, 3), [{ code: OTHER[0], taps: 5 }, { code: OTHER[1], taps: 0 }, { code: OTHER[2], taps: 0 }], 0)
        && back.seen_taps === 0 && back.new_taps === 0, show([back.neighbours.length, back.unsent]));
      const lone = new Visits();
      lone.setup(game);
      lone.debug_now(DAY0 + 50 * 86400);
      ok('step 3: nothing to save before any visit', deq(lone.save_dict(), {}, 0));
      lone._remember(OTHER[0], their);
      ok('step 3: a neighbour alone is saved', lone.save_dict().neighbours?.length === 1 && deq(lone.save_dict().unsent, [], 0));
    }

    // -- the host hears of helping taps
    s3.dhabas[c2].total = 2;
    s3.dhabas[c2].taps = 7;
    h.sync();
    ok("step 3: two guests, and Rani's line is the helping one", h.guests === 2 && h.new_taps === 7 && h.seen_taps === 7 && h.take_announce() && h.take_announce_id() === 'friend_helped');
    ok('step 3: said once: the plain line next time', h.take_announce_id() === 'friend_guest' && h.new_taps === 0);
    s3.dhabas[c2].total = 3;
    h.sync();
    ok('step 3: a visit with no taps: the plain line', h.guests === 3 && h.take_announce_id() === 'friend_guest');
    s3.dhabas[c2].taps = 9;
    h.sync();
    const blk2 = JSON.parse(JSON.stringify(h.save_dict()));
    ok('step 3: taps heard of are saved', blk2.seen_taps === 9 && blk2.new_taps === 2);
    s3.dhabas[c2].total = 1;
    s3.dhabas[c2].taps = 20;
    h.sync();
    ok('step 3: a server total below ours: no helping line', h.new_taps === 0 && h.seen_taps === 20 && h.seen_total === 1);
    h.load_dict(blk2);
    h.reset();
    ok('step 3: a wipe forgets the taps heard of, keeps the neighbours', h.seen_taps === 0 && h.new_taps === 0 && h.neighbours.length === 20 && h.code === '');

    // -- help_tap(): 0.2 min of the visitor's own takings (at least 10), through visit_add_tip
    const t3 = new FakeServer();
    const k = new Visits();
    k.setup(game);
    k.set_transport(t3);
    k.debug_set_server('http://test.invalid');
    k.debug_now(DAY0 + 51 * 86400);
    for (const c of OTHER) t3.add_dhaba(c, their);
    game.set_aside = [];
    game.cash = 0;
    game.rewards = [];
    k.open_link(OTHER[0]);
    game.rate = 30.0;
    k.visit_started(OTHER[0], k.card().summary);
    game._v = true;              // Game.visit_begin(): the swap comes after visit_started
    game.home_rate = 600.0;
    game.rate = 9999.0;          // the friend's dhaba: must not size the tip
    ok('step 3: in the visit a tap is worth 0.2 min at the home rate', deq(k.help_state(), { left: 5, max: 5, taps: 0, why: '', tip: 120 }, 1e-9), show(k.help_state()));
    const tip1 = k.help_tap();
    ok('step 3: help_tap pays it through visit_add_tip, not into this dhaba', near(tip1, 120) && deq(game.set_aside, [120], 1e-9) && game.cash === 0 && game.rewards.length === 0);
    ok('step 3: the queued visit carries the tap', deq(k.unsent, [{ code: OTHER[0], taps: 1 }], 0) && k.help_state().left === 4 && k.help_state().taps === 1);
    game.home_rate = 20.0;
    ok('step 3: a small dhaba: at least 10 a tap', k.help_tap() === 10 && deq(game.set_aside, [120, 10], 1e-9));
    game.home_rate = 600.0;
    const saved_mid = JSON.parse(JSON.stringify(k.save_dict()));
    ok('step 3: the taps so far are in the block that is banked', deq(saved_mid.unsent, [{ code: OTHER[0], taps: 2 }], 0) && saved_mid.visited.includes(OTHER[0]));
    k.sync();
    k._post_unsent();
    ok('step 3: nothing is told to the server during the visit', t3.posts.length === 0 && k.unsent.length === 1);
    for (let i = 0; i < 3; i++) k.help_tap();
    ok('step 3: five taps, then none', k.help_state().left === 0 && k.help_state().taps === 5 && k.help_tap() === 0 && game.set_aside.length === 5
      && deq(k.unsent, [{ code: OTHER[0], taps: 5 }], 0), show([k.help_state(), game.set_aside]));
    game._v = false;             // Game.visit_end(): the player's dhaba is back, then visit_left
    game.rate = 30.0;
    {
      const held = [];
      k.set_transport({ request: (_s, method, path, body, cb) => held.push(() => t3.request(_s, method, path, body, cb)) });
      k.visit_left();
      k.sync();
      k._post_unsent();
      ok('step 3: one call at a time while the server has not answered', held.length === 1 && k._posting === true && k.unsent.length === 1);
      held.shift()();
      ok('step 3: the visit reaches the server with its 5 taps, once', deq(t3.posts, [{ code: OTHER[0], visitor: k.visitor, taps: 5 }], 0) && t3.dhabas[OTHER[0]].total === 1
        && t3.dhabas[OTHER[0]].taps === 5 && k.unsent.length === 0 && k._posting === false, show(t3.posts));
      k.set_transport(t3);
    }
    ok('step 3: visit_left clears the visit in progress', deq(k.help_state(), { left: 0, max: 5, taps: 0, why: '', tip: 10 }, 1e-9) && k._help_code === '');
    // a dhaba that closed meanwhile is dropped from the queue (404), and the next one goes
    k.open_link(OTHER[1]);
    k.visit_started(OTHER[1], k.card().summary);
    k.open_link(OTHER[2]);
    k.visit_started(OTHER[2], k.card().summary);
    delete t3.dhabas[OTHER[1]];
    k.visit_left();
    ok('step 3: a closed dhaba leaves the queue, the next visit is sent after it', k.unsent.length === 0 && t3.dhabas[OTHER[2]].total === 1
      && deq(t3.posts.slice(-2).map(b => b.code), [OTHER[1], OTHER[2]], 0), show(t3.posts));
    // a player who never shared still tells the server (sync no longer needs a code of our own)
    ok('step 3: no code of our own was needed', k.code === '' && !t3.calls.includes('POST /v1/visits'));
    game.set_aside = [];
  }
  root.free();

  // ---- the card (visit_card.js), the visit HUD (visit_hud.js) and SHOW MY DHABA
  // (settings_popup.js): the real files on the real UiKit / UiButton / Fmt, over
  // the real module and the fake server. Game, Sfx, Refs and Analytics are small
  // stand-ins.
  {
    const GD = await import(`${build}/gd_index.js`);
    const uroot = new GD.Viewport();
    uroot.name = 'root';
    const utree = new SceneTree(uroot);
    uroot._set_window_size(720, 1280);
    const frames = (n) => { for (let i = 0; i < n; i++) utree.iteration(1 / 60); };
    const vm = new Visits();
    class UiGame extends FakeGame {
      remove_ads = false; vip = false;
      constructor() { super(); this.add_signals('remove_ads_changed'); }
      location_def(id) { return eco.locations[id] && typeof eco.locations[id] === 'object' ? { name: id === 'nh44' ? 'NH 44' : 'NH 48' } : {}; }
      visits_state() { return vm.state(); }
      visit_share_link() { return vm.share_link(); }
      visit_card() { return vm.card(); }
      visit_close_card() { vm.close_card(); }
      visit_namaste() { vm.namaste(); }
      // step 2
      block = ''; entered = []; enter_ok = true; ended = 0; info = {};
      visit_block_reason() { return this.block; }
      visit_enter_card() { this.entered.push(vm.card().code); return this.enter_ok; }
      visit_info() { return this.info; }
      visit_end() { this.ended += 1; }
      // step 3
      nb_on = false; opened = [];
      visits_enabled() { return vm.enabled(); }
      visit_help_state() { return vm.help_state(); }
      visit_help_tap() { return vm.help_tap(); }
      visit_neighbours() { return this.nb_on ? vm.neighbour_list() : []; }
      visit_open_link(link) { this.opened.push(link); vm.open_link(link); }
    }
    const ugame = new UiGame();
    ugame.name = 'Game';
    uroot.add_child(ugame);
    const toasts = [];
    class Hud extends Node { toast(t) { toasts.push(t); } }
    class RefsNode extends Node { hud = new Hud(); director = null; world = null; sim = null; }
    // step 3: the Sim as the visit HUD sees it (help_targets / help), and Fx.screen_point
    // (here a target's world x, y are its screen point)
    class FakeSim extends Node {
      targets = []; accept = true; helped = [];
      help_targets() { return this.targets; }
      help(kind, id) { this.helped.push([kind, id]); return this.accept; }
    }
    const chimes = [];
    const urefs = new RefsNode();
    urefs.name = 'Refs';
    uroot.add_child(urefs);
    globalThis.__visits_ui = { Game: ugame, Refs: urefs, Analytics: { event() {} },
      Fx: { screen_point: (p) => new GD.Vector2(p.x, p.y) },
      Sfx: { play(id) { chimes.push(id); }, play_pitched() {}, music_on: true, sound_on: true, vibration_on: true } };
    for (const f of ['ui_kit.js', 'ui_button.js', 'ui_icon.js', 'ui_scroll.js', 'ui_level_bar.js', 'ui_juice.js', 'sdk_notice.js',
      'visit_card.js', 'visit_hud.js', 'neighbours_popup.js', 'settings_popup.js']) port(f, 'v3/ui');
    for (const f of ['fmt.js', 'gfx_quality.js', 'funnel.js']) port(f, 'v3/core');
    const { UiKit } = await import(`${build}/ui_kit.js`);
    const { VisitCard } = await import(`${build}/visit_card.js`);
    const { VisitHud } = await import(`${build}/visit_hud.js`);
    const { NeighboursPopup } = await import(`${build}/neighbours_popup.js`);
    const { Fmt } = await import(`${build}/fmt.js`);
    const { SettingsPopup } = await import(`${build}/settings_popup.js`);
    const font = GD.FontFile.from_known('Baloo2.ttf');     // metrics only: this shell measures no glyphs
    GD.set_default_font(font);
    UiKit._font_bold = font; UiKit._font_body = font; UiKit._font_bold_italic = font; UiKit._font_body_italic = font;
    vm.setup(ugame);
    vm.set_transport(srv);
    vm.debug_set_server('http://test.invalid');
    vm.debug_now(DAY0 + 10 * 86400);
    srv.mode = 'ok';
    srv.day = 10;
    ugame.cash = 0;

    // -- the card's text
    ok('card: lines for a summary', deq(VisitCard.lines_for(their), [['Dishes on the menu', '9'], ['Counters at least', 'Lv 40'], ['Signboard', 'Lv 2'],
      ['Takings', '₹2,500 / min']], 0), show(VisitCard.lines_for(their)));
    ok('card: lines for an empty summary', deq(VisitCard.lines_for({}), [['Dishes on the menu', '0'], ['Counters at least', 'Lv 0'], ['Signboard', 'Not yet'],
      ['Takings', '₹0 / min']], 0), show(VisitCard.lines_for({})));
    ok('card: titles', deq([VisitCard.title_for(their), VisitCard.title_for({ stage: 0, loc: 'nh44' }), VisitCard.title_for({ stage: 1, loc: 'nh48' }),
      VisitCard.title_for({ stage: 2, loc: 'atlantis' }), VisitCard.title_for({ stage: 7 })],
      ['Family Dhaba · NH 44', 'Chai cart · NH 44', 'Shack · NH 48', 'Dhaba', 'Dhaba'], 0));

    const layer = new GD.CanvasLayer();
    uroot.add_child(layer);
    const card = new VisitCard();
    layer.add_child(card);
    frames(3);
    const look = () => [card._title.text, card._status.text, card._rows.map(r => r.name.visible && r.value.visible ? r.value.text : null),
      card.namaste_button.visible, card.namaste_button._caption.text, card.namaste_button.affordable, card.close_button._caption.text];
    ok('card: built, hidden', !card.is_open() && !card.visible && card._rows.length === 4 && card.namaste_button.name === 'VisitNamaste'
      && card.close_button.name === 'VisitClose');
    const NONE = [null, null, null, null];
    ugame.tutorial_done = true;
    ugame._stage = 2;
    const mine = vm.share_link();
    vm.open_link(mine);
    card.open();
    frames(30);
    ok('card: own link', card.is_open() && card.visible && deq(look(), ["A friend's dhaba", 'This is your own dhaba. Send the link to a friend.', NONE, false, 'VISIT', false, 'CLOSE'], 0), show(look()));
    const ROWS = ['9', 'Lv 40', 'Lv 2', '₹2,500 / min'];
    const again = () => { card._sig = ''; frames(15); };     // the card redraws on a change of state, code or tip
    vm.open_link(OTHER[0]);
    frames(15);
    ok('card: ready shows VISIT', deq(look(), ['Family Dhaba · NH 44', 'Walk in, look around and lend a hand for tips.', ROWS, true, 'VISIT', true, 'CLOSE'], 0), show(look()));
    ugame.block = 'tutorial';
    again();
    ok('card: no VISIT while Game says a visit cannot start', look()[3] === false && look()[5] === false && look()[4] === 'VISIT', show(look()));
    ugame.block = 'visiting';
    again();
    ok('card: nor from inside a visit', look()[3] === false && look()[5] === false);
    ugame.block = '';
    again();
    const t0 = srv.dhabas[OTHER[0]].total;
    ugame.enter_ok = false;
    card.namaste_button.tapped.emit();
    ok('card: VISIT asks Game to walk in; refused, the card stays', deq(ugame.entered, [OTHER[0]], 0) && card.is_open() && card.visible);
    ugame.enter_ok = true;
    card.namaste_button.tapped.emit();
    ok('card: VISIT walks in: the card goes, the module keeps its card for the visit', ugame.entered.length === 2 && !card.is_open() && !card.visible
      && vm.card().state === 'ready' && vm.card().code === OTHER[0]);
    ok('card: VISIT itself counts no visit and pays nothing', near(ugame.cash, 0) && srv.dhabas[OTHER[0]].total === t0);
    card.open();
    vm.namaste();
    frames(15);
    ok('card: after a namaste the dhaba can still be walked into', deq(look(), ['Family Dhaba · NH 44', 'Namaste! You got ₹500 for dropping in.', ROWS, true, 'VISIT', true, 'CLOSE'], 0)
      && near(ugame.cash, 50), show(look()));
    vm.open_link(OTHER[0]);
    frames(15);
    ok('card: already visited, still visitable', deq(look(), ['Family Dhaba · NH 44', 'You have visited this dhaba today. You can still look around.', ROWS, true, 'VISIT', true, 'CLOSE'], 0), show(look()));
    srv.add_dhaba('hhhhhhhhhhhhhhhh', { v: 1, stage: 1, loc: 'nh48', dishes: 3, low: 5, rate: 20.0 });
    vm.open_link('hhhhhhhhhhhhhhhh');
    frames(15);
    ok('card: a summary with no counters shows, without VISIT', vm.card().state === 'ready' && look()[0] === 'Shack · NH 48' && look()[3] === false && look()[5] === false, show([vm.card(), look()]));
    const n_ent = ugame.entered.length;
    vm.open_link('zzzzzzzzzzzzzzzz');
    frames(15);
    ok('card: closed dhaba', deq(look(), ["A friend's dhaba", 'This dhaba has closed.', NONE, false, 'VISIT', false, 'CLOSE'], 0), show(look()));
    card.namaste_button.tapped.emit();
    ok('card: a tap on a card that cannot be visited asks nothing', ugame.entered.length === n_ent && card.is_open());
    vm.open_link('eeeeeeeeeeeeeeee');
    frames(15);
    ok('card: update needed', look()[1] === 'Update the game to see this dhaba.' && look()[3] === false);
    srv.mode = 'down';
    vm.open_link(OTHER[1]);
    frames(15);
    ok('card: no internet', look()[1] === 'No internet. Try again in a bit.' && look()[3] === false);
    srv.mode = 'ok';
    {
      const held = [];
      vm.set_transport({ request: (_s, method, path, body, cb) => held.push(() => srv.request(_s, method, path, body, cb)) });
      vm.open_link(OTHER[1]);
      frames(15);
      ok('card: loading', deq(look(), ["A friend's dhaba", 'Finding the dhaba…', NONE, true, 'VISIT', false, 'CLOSE'], 0), show(look()));
      held.shift()();
      frames(15);
      ok('card: the answer shows on its own', look()[3] === true && look()[5] === true && look()[4] === 'VISIT');
      vm.set_transport(srv);
    }
    for (const c of [OTHER[1], OTHER[2]]) { vm.open_link(c); vm.namaste(); }
    vm.open_link(OTHER[3]);
    frames(15);
    ok('card: the daily limit, still visitable', look()[1] === 'You have visited 3 dhabas today. You can still look around.' && look()[3] === true && look()[5] === true
      && near(ugame.cash, 150), show(look()));
    let closed = 0;
    card.closed.connect(() => { closed++; });
    card.close_button.tapped.emit();
    ok('card: CLOSE closes it and clears the module\'s card', !card.is_open() && closed === 1 && vm.card().state === '');
    frames(30);
    ok('card: hidden once the fade is over', !card.visible);
    vm.open_link(OTHER[3]);
    card.open();
    frames(15);
    vm.close_card();
    frames(15);
    ok('card: closes itself when the card is gone', !card.is_open() && closed === 2);
    card.close();
    ok('card: closing twice is nothing', closed === 2);

    // -- steps 2 and 3: the visit HUD (the only UI in a friend's dhaba). Step 3 rewrote
    // it: no NAMASTE button; hand buttons over what the Sim says can be helped, the
    // taps counter, BACK TO MY DHABA.
    {
      vm.debug_now(DAY0 + 11 * 86400);
      srv.day = 11;
      const V2 = (x, y) => new GD.Vector2(x, y), V3 = (x, y, z = 0) => new GD.Vector3(x, y, z);
      ok('hud: status_for', deq([VisitHud.status_for({ left: 3, taps: 2, why: '' }, 40), VisitHud.status_for({ left: 0, taps: 5, why: '' }, 2500),
        VisitHud.status_for({ left: 0, taps: 0, why: 'already' }, 0), VisitHud.status_for({ left: 0, taps: 0, why: 'limit' }, 0),
        VisitHud.status_for({ left: 0, taps: 0, why: '' }, 0), VisitHud.status_for({}, 0)],
        ['Tap a hand to help out. Each one earns you a tip.', 'Thank you for the help! ₹' + Fmt.money(2500) + ' is waiting for you at home.',
          'You have helped here today. Look around!', 'You have visited 3 dhabas today. Look around!', 'Look around!', 'Look around!'], 0)
        && Fmt.money(2500) === '25,000');
      const cash0 = ugame.cash;
      const sim = new FakeSim();
      urefs.sim = sim;
      vm.open_link(OTHER[0]);
      vm.visit_started(OTHER[0], vm.card().summary);     // Game.visit_begin() does this at the door
      ugame._v = true;              // the stand-in for Game.visiting(): the module sets tips aside
      ugame.home_rate = 2500.0;
      ugame.rate = 9999.0;
      ugame.set_aside = [];
      ugame.info = { code: OTHER[0], summary: their };
      const hud = new VisitHud();
      layer.add_child(hud);
      frames(3);
      const hands = () => hud.hands.map(h => h.btn.visible ? h.btn._caption.text : null);
      const hlook = () => [hud._title.text, hud._status.text, hud._count.visible, hud._count.text, hud.back_button.visible, hud.back_button._caption.text,
        hud.back_button.affordable];
      const redraw = () => { hud._sig = ''; frames(15); };
      ok('hud: built; the root lets touches through, banner and foot take them', hud.back_button.name === 'VisitHudBack'
        && hud.mouse_filter === GD.Control.MOUSE_FILTER_IGNORE && hud._banner.mouse_filter === GD.Control.MOUSE_FILTER_STOP
        && hud._foot.mouse_filter === GD.Control.MOUSE_FILTER_STOP);
      ok('hud: no NAMASTE button any more; three hand buttons, hidden', !('namaste_button' in hud) && hud.get_node_or_null('VisitHudNamaste') === null
        && hud._foot.find_child?.('VisitHudNamaste', true, false) == null
        && deq(hud.hands.map(h => [h.btn.name, h.btn.visible, h.kind, h.id, h.btn.size.x, h.btn.size.y]),
          [['VisitHand0', false, '', null, 92, 92], ['VisitHand1', false, '', null, 92, 92], ['VisitHand2', false, '', null, 92, 92]], 0)
        && VisitHud.HANDS_MAX === 3 && VisitHud.HAND === 92, show(hud.hands.map(h => [h.btn.name, h.btn.visible, h.kind, h.id])));
      const tip_txt = Fmt.money(500);
      ok('hud: taps to give', deq(hlook(), ['Family Dhaba · NH 44', 'Tap a hand to help out. Each one earns you a tip.', true, 'Helping taps  5 of 5', true, 'BACK TO MY DHABA', true], 0),
        show(hlook()));
      ok('hud: the counter sits left of BACK', hud._count.position.x === 14 && hud._count.position.y === 78 && hud.back_button.position.x === 360
        && hud.back_button.position.y === 78 && hud._foot.size.x === 704 && hud._banner.size.x === 720, `${hud._count.position.x} ${hud.back_button.position.x}`);
      ok('hud: the banner captions', hud._banner.get_node('Cap').text === 'VISITING' && hud._banner.get_node('Cap').position.y === 12 + (hud._banner.size.y - 132)
        && hud._title.position.y === 38 + (hud._banner.size.y - 132), `${hud._banner.get_node('Cap').position.y} ${hud._title.position.y} ${hud._banner.size.y}`);
      ok('hud: nothing to help with, no hands', deq(hands(), [null, null, null], 0));

      // hands follow Sim.help_targets()
      const top = hud._banner.position.y + hud._banner.size.y, bottom = hud._foot.position.y;
      sim.targets = [{ kind: 'pay', id: 1, pos: V3(300, 600) }, { kind: 'cook', id: 'tandoor', pos: V3(-50, 5) }, { kind: 'carry', id: 2, pos: V3(5000, 5000) }];
      frames(1);
      ok('hud: one hand per target, named by kind', deq(hands(), ['BILL', 'COOK', 'CARRY'], 0) && deq(hud.hands.map(h => [h.kind, h.id]), [['pay', 1], ['cook', 'tandoor'], ['carry', 2]], 0),
        show(hands()));
      ok('hud: a hand sits on its target, its bottom edge at the point', deq([hud.hands[0].btn.position.x, hud.hands[0].btn.position.y], [300 - 46, 600 - 46 - 46], 1e-9)
        && top + 52 < 554 && bottom - 52 > 554, show([hud.hands[0].btn.position, top, bottom]));
      ok('hud: hands are kept on screen, between the banner and the foot', deq([hud.hands[1].btn.position.x, hud.hands[1].btn.position.y], [6, top + 6], 1e-9)
        && deq([hud.hands[2].btn.position.x, hud.hands[2].btn.position.y], [720 - 92 - 6, bottom - 92 - 6], 1e-9),
        show([hud.hands[1].btn.position, hud.hands[2].btn.position, top, bottom]));
      const face = (i) => hud.hands[i].btn._face_color ?? hud.hands[i].btn.face ?? null;
      sim.targets = [{ kind: 'dance', id: 0, pos: V3(300, 600) }, { kind: 'pay', id: 0, pos: V3(NaN, 600) }];
      frames(1);
      ok('hud: an unknown kind gets no hand; a target behind the camera keeps its hand, in the middle', deq(hands(), ['BILL', null, null], 0)
        && deq(hud.hands.map(h => h.kind), ['pay', '', ''], 0)
        && deq([hud.hands[0].btn.position.x, hud.hands[0].btn.position.y], [360 - 46, (top + bottom) * 0.5 - 92], 1e-9), show([hands(), hud.hands[0].btn.position, top, bottom]));
      // Each kind keeps its own button: with "pay" gone, "cook" stays on hand 1.
      sim.targets = [{ kind: 'cook', id: 'chai', pos: V3(300, 600) }];
      frames(1);
      ok('hud: a kind never moves to another button', deq(hud.hands.map(h => h.kind), ['', 'cook', ''], 0), show(hud.hands.map(h => h.kind)));

      // a helping tap
      sim.targets = [{ kind: 'pay', id: 1, pos: V3(300, 600) }, { kind: 'cook', id: 'tandoor', pos: V3(400, 700) }];
      frames(1);
      const kids0 = hud.get_child_count();
      chimes.length = 0;
      hud.hands[1].btn.tapped.emit();
      ok('hud: a hand tap asks the Sim for that help', deq(sim.helped, [['cook', 'tandoor']], 0));
      ok("hud: and pays the visitor's tip for it at the home rate, set aside", deq(ugame.set_aside, [500], 1e-9) && ugame.cash === cash0 && hud._earned === 500
        && tip_txt === '5,000', show(ugame.set_aside));
      ok('hud: the counter moves at once, +₹ floats up, the chime plays', hlook()[3] === 'Helping taps  4 of 5' && hlook()[1] === 'Tap a hand to help out. Each one earns you a tip.'
        && hud.get_child_count() === kids0 + 1 && hud.get_child(hud.get_child_count() - 1).text === '+₹' + tip_txt && deq(chimes.filter(c => c === 'sale_chime'), ['sale_chime'], 0),     // (the button's own press sound plays too)
        show([hlook(), hud.get_child_count(), kids0, chimes]));
      frames(90);
      ok('hud: the float is gone after a second', hud.get_child_count() === kids0);
      sim.accept = false;
      sim.helped.length = 0;
      chimes.length = 0;
      hud.hands[0].btn.tapped.emit();
      ok('hud: a help the Sim refuses is not used up and pays nothing', deq(sim.helped, [['pay', 1]], 0) && vm.help_state().left === 4 && ugame.set_aside.length === 1
        && hlook()[3] === 'Helping taps  4 of 5' && chimes.length === 0, show([sim.helped, vm.help_state()]));
      sim.accept = true;
      sim.helped.length = 0;
      hud._on_hand(2);
      hud._on_hand(-1);
      hud._on_hand(7);
      ok('hud: a hidden hand, or one that is not there, does nothing', sim.helped.length === 0 && vm.help_state().left === 4);
      urefs.sim = null;
      frames(1);
      hud._on_hand(0);
      ok('hud: no Sim, no hands', deq(hands(), [null, null, null], 0) && sim.helped.length === 0);
      urefs.sim = sim;
      frames(1);
      for (let i = 0; i < 4; i++) { hud.hands[0].btn.tapped.emit(); frames(1); }
      ok('hud: five taps made', vm.help_state().left === 0 && vm.help_state().taps === 5 && deq(ugame.set_aside, [500, 500, 500, 500, 500], 1e-9)
        && deq(vm.unsent.filter(u => u.code === OTHER[0]), [{ code: OTHER[0], taps: 5 }], 0), show([vm.help_state(), ugame.set_aside, vm.unsent]));
      ok('hud: then it says thank you, with what waits at home', deq(hlook(), ['Family Dhaba · NH 44', 'Thank you for the help! ₹' + Fmt.money(2500) + ' is waiting for you at home.', true,
        'Helping taps  0 of 5', true, 'BACK TO MY DHABA', true], 0), show(hlook()));
      frames(2);
      ok('hud: no hands once the taps are used, whatever the Sim offers', sim.targets.length === 2 && deq(hands(), [null, null, null], 0));
      sim.helped.length = 0;
      hud._on_hand(0);
      ok('hud: a sixth tap does nothing', sim.helped.length === 0 && ugame.set_aside.length === 5);
      ok('hud: nothing was told to the server during the visit', !srv.posts.some(b => b.code === OTHER[0] && b.taps > 0));

      // a look only: the same dhaba again, then the daily limit
      vm.visit_started(OTHER[0], their);
      frames(15);
      ok('hud: already helped here today: a look only', deq(hlook().slice(1, 4), ['You have helped here today. Look around!', false, 'Helping taps  0 of 5'], 0)
        && deq(hands(), [null, null, null], 0), show(hlook()));
      ugame._v = false;
      for (const c of [OTHER[1], OTHER[2]]) { vm.open_link(c); vm.visit_started(c, vm.card().summary); }
      vm.open_link(OTHER[3]);
      vm.visit_started(OTHER[3], vm.card().summary);
      ugame._v = true;
      frames(15);
      ok('hud: the daily limit: a look only', deq(hlook().slice(1, 3), ['You have visited 3 dhabas today. Look around!', false], 0) && deq(hands(), [null, null, null], 0), show(hlook()));
      vm.close_card();
      ok('hud: the card cannot be closed under it', vm.card().state === 'limit');
      ugame.info = {};
      redraw();
      ok('hud: no summary, a plain title', hlook()[0] === "A friend's dhaba");
      ugame.info = { code: OTHER[0], summary: their };
      redraw();
      ok('hud: nothing reached this dhaba\'s cash', ugame.cash === cash0 && ugame.ended === 0);

      // BACK TO MY DHABA (a fresh visit with taps left, so hands are up)
      vm.debug_now(DAY0 + 12 * 86400);
      srv.day = 12;
      ugame._v = false;
      vm.open_link(OTHER[1]);
      vm.visit_started(OTHER[1], vm.card().summary);
      ugame._v = true;
      frames(15);
      ok('hud: a new visit, hands up again', hlook()[3] === 'Helping taps  5 of 5' && deq(hands(), ['BILL', 'COOK', null], 0), show([hlook(), hands()]));
      hud.back_button.tapped.emit();
      ok('hud: BACK TO MY DHABA calls Game.visit_end()', ugame.ended === 1 && hud.back_button.affordable === false && hud._leaving === true);
      ok('hud: the hands go at once and stay away', deq(hands(), [null, null, null], 0) && (frames(3), deq(hands(), [null, null, null], 0)));
      sim.helped.length = 0;
      hud._on_hand(0);
      ok('hud: no help on the way out', sim.helped.length === 0);
      hud.back_button.tapped.emit();
      hud.leave();
      hud._on_back();
      ok('hud: once only', ugame.ended === 1);
      hud.queue_free();
      frames(2);
      ugame._v = false;
      ugame.rate = 30.0;
      urefs.sim = null;
      vm.visit_left();
      vm.end_card();
    }

    // -- step 3: the neighbours list (neighbours_popup.js)
    {
      ok('neighbours: detail_for', deq([NeighboursPopup.detail_for({ summary: { dishes: 9 }, today: true }), NeighboursPopup.detail_for({ summary: { dishes: 3 }, today: false }),
        NeighboursPopup.detail_for({})], ['9 dishes · Visited today', '3 dishes', '0 dishes'], 0));
      const np = new NeighboursPopup();
      np.name = 'NeighboursPopup';
      layer.add_child(np);
      frames(3);
      let nclosed = 0;
      np.closed.connect(() => { nclosed++; });
      ok('neighbours: built, hidden', !np.is_open() && !np.visible && np.close_button.name === 'NeighboursClose' && np.close_button._caption.text === 'CLOSE'
        && np._scroll.name === 'List' && np.rows.length === 0);
      np.open();
      frames(30);
      ok('neighbours: none yet: the empty line', np.is_open() && np.visible && np.rows.length === 0 && np._empty.visible
        && np._empty.text === "No neighbours yet. Open a friend's link to visit their dhaba, and it will be kept here.");
      np.close_button.tapped.emit();
      ok('neighbours: CLOSE closes it', !np.is_open() && nclosed === 1);
      frames(30);
      ok('neighbours: hidden once the fade is over', !np.visible);
      ugame.nb_on = true;
      const want_rows = vm.neighbour_list();
      np.open();
      frames(30);
      const texts = (r) => r.card.get_children().filter(c => c instanceof GD.Label).map(c => c.text);
      ok('neighbours: a row per dhaba, newest first', want_rows.length === 4 && deq(np.rows.map(r => r.code), [OTHER[1], OTHER[3], OTHER[2], OTHER[0]], 0)
        && deq(np.rows.map(r => r.code), want_rows.map(n => n.code), 0) && !np._empty.visible && np._scroll.content.get_child_count() === 4,
        show(np.rows.map(r => r.code)));
      ok('neighbours: a row names the dhaba, its dishes and today\'s visit', deq(texts(np.rows[0]), ['Family Dhaba · NH 44', '9 dishes · Visited today'], 0)
        && deq(np.rows.map(r => texts(r)[1]), want_rows.map(n => NeighboursPopup.detail_for(n)), 0)
        && deq(want_rows.map(n => n.today), [true, false, false, false], 0), show(np.rows.map(texts)));
      ok('neighbours: each row has VISIT', np.rows.every(r => r.visit.name === 'NeighbourVisit' && r.visit._caption.text === 'VISIT' && r.visit.position.x === 552 - 150 - 18
        && r.visit.position.y === (112 - 68) / 2 && r.card.custom_minimum_size.x === 552 && r.card.custom_minimum_size.y === 112));
      np.open();
      ok('neighbours: opening twice builds nothing twice', np.rows.length === 4);
      ugame.opened.length = 0;
      np.rows[2].visit.tapped.emit();
      ok("neighbours: VISIT closes the list and opens that dhaba's card with fresh numbers", !np.is_open() && nclosed === 2 && deq(ugame.opened, [OTHER[2]], 0)
        && vm.card().code === OTHER[2] && vm.card().state === 'ready' && srv.calls.at(-1) === 'GET /v1/dhaba/' + OTHER[2], show([ugame.opened, vm.card()]));
      np.close();
      ok('neighbours: closing twice is nothing', nclosed === 2);
      vm.close_card();
      frames(30);
      np.open();
      frames(5);
      ok('neighbours: opened again, the rows are rebuilt once', np.rows.length === 4 && (frames(2), np._scroll.content.get_child_count() === 4));
      np.close();
      frames(30);
      ugame.nb_on = false;
    }

    // -- Settings: SHOW MY DHABA
    const had_nav = 'navigator' in globalThis, old_nav = globalThis.navigator;
    try { delete globalThis.navigator; } catch (e) { /* keep */ }
    const pop = new SettingsPopup();
    layer.add_child(pop);
    frames(3);
    ugame._stage = 0;
    pop.open();
    ok('settings: no button on the cart', pop._share_btn.name === 'ShowMyDhabaButton' && !pop._share_btn.visible && !pop._share_note.visible);
    ok('settings: no NEIGHBOURS button before any visit', pop._neighbours_btn.name === 'NeighboursButton' && pop._neighbours_btn._caption.text === 'NEIGHBOURS'
      && !pop._neighbours_btn.visible && pop.has_signal('neighbours_pressed'));
    const y_other = pop._ver.position.y;
    ugame._stage = 1;
    pop.open();
    ok('settings: SHOW MY DHABA from the shack on, with its note', pop._share_btn.visible && pop._share_note.visible
      && pop._share_btn._caption.text === 'SHOW MY DHABA'
      && pop._share_note.text === "Sends a link with a random code and your dhaba's numbers. Nothing about you.");
    ok('settings: the note sits under the button, the rest moves down', pop._share_note.position.y === pop._share_btn.position.y + 64 + 6
      && pop._ver.position.y === y_other + 64 + 6 + 52 + 22, `${pop._share_btn.position.y} ${pop._share_note.position.y} ${pop._ver.position.y} ${y_other}`);
    if (!('navigator' in globalThis)) {
      toasts.length = 0;
      DisplayServer.clipboard_set('');
      pop._share_btn.tapped.emit();
      ok('settings: a tap copies the invitation and says so', DisplayServer.clipboard_get() === 'Come and see my dhaba in Dhaba Rush! ' + mine
        && deq(toasts, ['Link copied. Send it to a friend!'], 0), `${DisplayServer.clipboard_get()} ${show(toasts)}`);
      const shared = [];
      globalThis.navigator = { share: (d) => { shared.push(d.text); return Promise.resolve(); } };
      toasts.length = 0;
      pop._share_btn.tapped.emit();
      await sleep(0);
      ok('settings: with a share sheet, the sheet gets it and no toast shows', deq(shared, ['Come and see my dhaba in Dhaba Rush! ' + mine], 0) && toasts.length === 0);
      globalThis.navigator = { share: () => Promise.reject({ name: 'NotAllowedError' }) };
      pop._share_btn.tapped.emit();
      await sleep(0);
      ok('settings: a refused share sheet falls back to the copy and the toast', deq(toasts, ['Link copied. Send it to a friend!'], 0));
    }
    if (had_nav) globalThis.navigator = old_nav; else delete globalThis.navigator;
    // step 3: NEIGHBOURS, under SHOW MY DHABA, once a dhaba was visited
    {
      const y_ver = pop._ver.position.y;
      ugame.nb_on = true;
      pop.open();
      ok('settings: NEIGHBOURS shows once there is one, under the note; the rest moves down', pop._neighbours_btn.visible
        && pop._neighbours_btn.position.y === pop._share_note.position.y + 52 + 22 && pop._neighbours_btn.position.x === pop._share_btn.position.x
        && pop._ver.position.y === y_ver + 64 + 22, `${pop._neighbours_btn.position.y} ${pop._share_note.position.y} ${pop._ver.position.y} ${y_ver}`);
      let pressed = 0;
      pop.neighbours_pressed.connect(() => { pressed++; });
      pop._neighbours_btn.tapped.emit();
      ok('settings: a tap asks for the list (neighbours_pressed)', pressed === 1);
      ugame._stage = 0;
      pop.open();
      ok('settings: NEIGHBOURS also on the cart (a visitor need not have a shack)', pop._neighbours_btn.visible && !pop._share_btn.visible
        && pop._ver.position.y === y_other + 64 + 22, `${pop._ver.position.y} ${y_other}`);
      ugame.tutorial_done = false;
      pop.open();
      ok('settings: not during the tutorial', !pop._neighbours_btn.visible);
      ugame.tutorial_done = true;
      ugame._stage = 1;
    }
    vm.debug_set_server('');
    pop.open();
    ok('settings: no button when the feature is off', !pop._share_btn.visible && !pop._share_note.visible && !pop._neighbours_btn.visible);
    uroot.free();
    delete globalThis.__visits_ui;
  }

  // ---- step 2, visit mode in the real Game (web/src/game/autoload/game.js), with the
  // real Analytics and Iap autoloads and the real visits module on the fake server.
  // No scene: there is no Sim, UiRoot or Main3 here, so the reload itself is not run
  // (visit_changed is only counted). Stand-ins: StationNode and Traveller (3D classes
  // Game only names when it scans a Sim), Ads, and Analytics._ready / _route (nothing
  // is sent; routed events are listed). Every module but "visits" is absent, as for a
  // build without those files.
  {
    const GD = await import(`${build}/gd_index.js`);
    const AL = await import(`${build}/autoload.js`);
    const port2 = (path) => writeFile(`${build}/${path.split('/').pop()}`, read(`${repo}web/src/game/${path}`)
      .replace(/from '(?:\.\.\/)+gd\/index\.js'/g, "from './gd_index.js'")
      .replace(/from '(?:\.\.\/)+autoload\.js'/g, "from './autoload.js'")
      .replace(/from '(?:\.\.?\/)+(?:v3\/)?(?:monetization|core|ui|world)\/(\w+)\.js'/g, "from './$1.js'"));
    writeFile(`${build}/station_node.js`, 'export class StationNode { static Ticket = class {}; static TK = {}; }\n');
    writeFile(`${build}/traveller.js`, 'export class Traveller { static S = {}; }\n');
    for (const f of ['autoload/game.js', 'autoload/analytics.js', 'autoload/iap.js', 'v3/ui/consent_card.js',
      'v3/monetization/store_backend_base.js', 'v3/monetization/store_backend_stub.js']) port2(f);
    const { GameAutoload } = await import(`${build}/game.js`);
    const { AnalyticsAutoload } = await import(`${build}/analytics.js`);
    const { IapAutoload } = await import(`${build}/iap.js`);
    register_script('res://scripts/v3/core/visits.gd', Visits, '');

    const SAVE = 'user://save3.json';
    const disk = () => FileAccess.get_file_as_string(SAVE);
    const same = (a, b) => deq(JSON.parse(JSON.stringify(a ?? null)), JSON.parse(JSON.stringify(b ?? null)), 1e-9);
    // the player's own save, as a launch would find it
    const own_save = { v: 3, eco: 4, cash: 777.0, sikke: 12, sessions: 5, hud_reveal: 6, tutorial: { done: true, step: 'done' },
      stations: { chai: { built: true, level: 25, employees: 2, proc: 1 }, tandoor: { built: true, level: 7, employees: 1, proc: 0 } },
      gallas: [3], waiters: [2], tables: 2, stage: 2, location: 'nh44', signboard: 1, lifetime: 5000.0,
      last_seen: Time.get_unix_time_from_system() };
    const sf = FileAccess.open(SAVE, FileAccess.WRITE);
    sf.store_string(JSON.stringify(own_save));
    sf.close();

    OS._set_query('');
    const groot = new GD.Viewport();
    groot.name = 'root';
    const gtree = new SceneTree(groot);
    const gframes = (n, dt = 1 / 60) => { for (let i = 0; i < n; i++) gtree.iteration(dt); };
    const an = new AnalyticsAutoload();
    an.name = 'Analytics';
    an.verbose = false;
    const routed = [];
    an._ready = () => {};
    an._route = (e) => routed.push(e);
    const iap = new IapAutoload();
    iap.name = 'Iap';
    const g = new GameAutoload();
    g.name = 'Game';
    AL.__set({ Game: g, Analytics: an, Iap: iap, Ads: { is_rewarded_ready: () => false, has_method: () => false },
      Sfx: { play() {}, play_pitched() {} }, Refs: null });
    for (const n of [an, iap, g]) groot.add_child(n);
    gframes(3);
    const m = g.system('visits');
    ok('game: game.js boots on the save with the visits module', m instanceof Visits && g.is_tutorial_done() && near(g.cash, 777) && g.station_level('chai') === 25
      && g.station_level('tandoor') === 7 && g.stage() === 2 && g.has_signal('visit_changed') && GameAutoload.VISIT_AWAY_CAP_S === 180,
      show([g.cash, g.station_level('chai'), g.stage()]));

    // -- Analytics.set_muted (the real analytics.js)
    routed.length = 0;
    an.event('probe', { a: 1 });
    an.set_muted(true);
    an.event('probe_muted', {});
    an.set_muted(false);
    an.event('probe', { a: 2 });
    ok('analytics: a muted event() is dropped, unmuted it is routed again', deq(routed, [['event', 'probe', { a: 1 }], ['event', 'probe', { a: 2 }]], 0), show(routed));

    m.load_dict({});
    m.set_transport(srv);
    m.debug_set_server('http://test.invalid');
    m.debug_now(DAY0 + 30 * 86400);
    srv.day = 30;
    srv.mode = 'ok';
    const glink = m.share_link();
    const own = m.code;
    ok('game: own dhaba shared', own.length === 16 && glink !== '' && own in srv.dhabas);
    const own_upload = JSON.stringify(srv.dhabas[own].summary);
    const friend = 'kkkkkkkkkkkkkkkk';
    const theirs = { v: 1, stage: 2, loc: 'nh44', reno: 1, st: { chai: [60, 3, 4, 4], tandoor: [45, 2, 2, 3], lassi: [30, 2, 1, 2], kadai: [20, 1, 0, 1] },
      gal: [9, 7], wai: [5, 4, 3], tab: 6, board: 2, dishes: 10, low: 20, rate: 900.0 };
    srv.add_dhaba(friend, theirs);
    gframes(120);
    g.save_game();
    const before = JSON.parse(disk());
    ok('game: own save on disk', before.cash === 777 && before.stations.chai.level === 25);

    // -- when a visit may start
    const changed = [];
    g.visit_changed.connect((on) => changed.push(on));
    g.tutorial['done'] = false;
    ok("game: no visit during the tutorial", g.visit_block_reason() === 'tutorial' && !g.visit_begin(friend, theirs) && !g.visiting());
    g.tutorial['done'] = true;
    ok('game: at home a visit can start', g.visit_block_reason() === '' && !g.visiting() && deq(g.visit_info(), {}, 0) && g.visit_tip() === 0);
    ok('game: cannot enter without a card', !g.visit_enter_card());
    ok('game: no counters, no visit', !g.visit_begin('cccccccccccccccc', { v: 1, loc: 'nh44', st: {} }) && !g.visiting());
    ok('game: unknown highway, no visit', !g.visit_begin('cccccccccccccccc', { v: 1, loc: 'atlantis', st: { chai: [1, 1, 0, 1] } }) && !g.visiting() && changed.length === 0);
    g.visit_add_tip(99.0);
    ok('game: visit_add_tip at home is nothing', g.visit_tip() === 0 && near(g.cash, 777));

    // -- walk in
    m.open_link(friend);
    ok('game: card ready', m.card().state === 'ready');
    const rate0 = g.reward_rate_per_min();
    const writes = [];
    const fa_open = FileAccess.open;
    FileAccess.open = (path, mode) => { if (mode !== FileAccess.READ) writes.push(path); return fa_open.call(FileAccess, path, mode); };
    routed.length = 0;
    ok('game: visit begins', g.visit_enter_card() === true && g.visiting() && deq(changed, [true], 0));
    const at_door = JSON.parse(disk());
    ok("game: the save written at the door is the player's own", at_door.cash === 777 && same(at_door.stations, before.stations) && writes.length > 0);
    ok("game: Game holds the friend's dhaba", g.renovations() === 1 && g.station_level('chai') === 60 && g.station_level('kadai') === 20 && g.galla_count() === 2
      && g.waiter_count() === 3 && g.stage() === 2 && g.location_id() === 'nh44',
      show([g.renovations(), g.station_level('chai'), g.station_level('kadai'), g.galla_count(), g.waiter_count()]));
    ok('game: it starts with no cash and no VIP; the tutorial stays done', g.cash === 0 && !g.vip && g.is_tutorial_done() && g.sikke === 12 && g.sessions === before.sessions);
    ok('game: visit_info, home rate, block reason', g.visit_info().code === friend && g.visit_info().summary.dishes === 10 && near(g.visit_home_rate(), rate0)
      && g.visit_block_reason() === 'visiting' && !g.visit_begin(friend, theirs), show([g.visit_home_rate(), rate0]));
    ok('game: visit_enter is reported, then Analytics is muted', deq(routed.filter(e => e[1] === 'visit_enter'), [['event', 'visit_enter', { stage: 2, reno: 1 }]], 0)
      && an._muted === true && routed.at(-1)[1] === 'visit_enter', show(routed.map(e => e[1])));
    ok('game: the module survived the swap; its card says the visit counts', m.code === own && m.card().state === 'done' && m.card().code === friend);
    // step 3: visit_begin marks and queues the visit before the save at the door
    ok('game: the save at the door already holds the visit (today, the queue, the neighbours)', at_door.sys.visits.visited.includes(friend)
      && deq(at_door.sys.visits.unsent, [{ code: friend, taps: 0 }], 0) && at_door.sys.visits.neighbours.length === 1
      && at_door.sys.visits.neighbours[0].code === friend && at_door.sys.visits.neighbours[0].summary.dishes === 10
      && /^[a-z2-7]{16}$/.test(at_door.sys.visits.visitor) && at_door.sys.visits.code === own, show(at_door.sys.visits));
    ok('game: the server has not heard of it yet', srv.dhabas[friend].total === 0 && !srv.posts.some(b => b.code === friend));
    ok('game: the neighbours are reachable through Game', deq(g.visit_neighbours().map(n => [n.code, n.today]), [[friend, true]], 0));

    // -- nothing is bought, nothing is saved
    g.debug_set_cash(100000.0);
    ok('game: spend refuses', !g.spend(1.0, 'test') && !g.spend(0.0, 'free') && !g.spend_sikke(1) && !g.spend_sikke(0) && g.cash === 100000 && g.sikke === 12);
    ok('game: a level cannot be bought', !g.buy_level('chai') && g.station_level('chai') === 60);
    const text0 = disk();
    const w0 = writes.length;
    g.save_game();
    g.request_save();
    gframes(60);
    ok('game: save_game and request_save write nothing', disk() === text0 && writes.length === w0);
    g.notification(GD.NOTIFICATION_APPLICATION_PAUSED);
    g._paused_at -= 3600.0;
    g.notification(GD.NOTIFICATION_APPLICATION_RESUMED);
    g.notification(GD.NOTIFICATION_WM_CLOSE_REQUEST);
    ok('game: pause, resume and close write nothing; no WELCOME BACK for the friend\'s dhaba', disk() === text0 && writes.length === w0 && g.pending_offline === 0 && g._paused_at === 0);
    const ev0 = routed.length;
    gframes(13 * 60);
    ok('game: 13 s of _process (autosave is 10 s) write nothing and report nothing', disk() === text0 && writes.length === w0 && routed.length === ev0
      && g._save_soon === -1.0, show(routed.slice(ev0).map(e => e[1])));
    let n0 = srv.calls.length;
    m.sync();
    ok("game: the friend's dhaba is not uploaded as ours", srv.calls.length === n0 && JSON.stringify(srv.dhabas[own].summary) === own_upload);
    ok('game: no friend guests, no share from here', !m.take_guest() && m.share_link() === '');

    // -- a store delivery waits (the real iap.js)
    iap._on_purchase_update({ store_id: 'test.unknown.product', state: 'purchased' });
    ok('iap: a store delivery is held back during the visit', iap._held_updates.length === 1 && iap._held_hooked === true && iap._game_visiting() === true);

    // -- step 3: five helping taps; each tip is banked into the player's own save at once
    // (step 2's NAMASTE is gone from the visit: the card says "done" from the door on)
    const total0 = srv.dhabas[friend].total;
    g.visit_namaste();
    ok('game: Namaste in a visit that already counts does nothing', g.visit_tip() === 0 && srv.dhabas[friend].total === total0);
    const hs = g.visit_help_state();
    const per_tap = Math.max(10.0, Visits._nice(rate0 * 0.2));
    ok("game: five helping taps to give, each 0.2 min of the visitor's own takings (at least 10)", hs.left === 5 && hs.max === 5 && hs.taps === 0 && hs.why === ''
      && near(hs.tip, per_tap), `tip ${hs.tip} want ${per_tap} rate ${rate0}`);
    ok('game: the first tap pays', near(g.visit_help_tap(), per_tap) && near(g.visit_tip(), per_tap) && g.cash === 100000);
    const banked1 = JSON.parse(disk());
    ok('game: and is on disk at once, with the queued visit at 1 tap', near(banked1.cash, 777 + per_tap) && deq(banked1.sys.visits.unsent, [{ code: friend, taps: 1 }], 0)
      && writes.length > w0, show([banked1.cash, banked1.sys.visits.unsent]));
    for (let i = 0; i < 4; i++) g.visit_help_tap();
    const tip = g.visit_tip();
    ok('game: five taps = five tips, not paid into the friend\'s dhaba', near(tip, per_tap * 5) && tip > 0 && g.cash === 100000 && g.visit_help_state().left === 0
      && g.visit_help_state().taps === 5, `tip ${tip}`);
    ok('game: a sixth tap pays nothing', g.visit_help_tap() === 0 && near(g.visit_tip(), tip));
    const banked = JSON.parse(disk());
    ok("game: the tips are on disk in the player's own save", near(banked.cash, 777 + tip) && near(banked.lifetime, before.lifetime + tip)
      && same(banked.stations, before.stations) && banked.sys.visits.visited.includes(friend) && banked.sys.visits.code === own,
      show([banked.cash, banked.lifetime, banked.sys]));
    ok('game: with the visit still queued, 5 taps', deq(banked.sys.visits.unsent, [{ code: friend, taps: 5 }], 0));
    ok('game: the server still has not heard of it', srv.dhabas[friend].total === total0 && !srv.posts.some(b => b.code === friend));
    const text1 = disk();
    const w1 = writes.length;
    g.save_game();
    gframes(60);
    ok('game: and nothing else is saved', disk() === text1 && writes.length === w1);

    // -- home (the visit is made 100 s old: the clock is the real one)
    const rewards = [];
    g.reward_added.connect((amount, source) => rewards.push([source, amount]));
    g._visit_since -= 100.0;
    routed.length = 0;
    n0 = srv.calls.length;
    const p0 = srv.posts.length;
    g.visit_end();
    ok('game: visit_end tells the server of the visit, once, with its 5 taps', deq(srv.posts.slice(p0), [{ code: friend, visitor: m.visitor, taps: 5 }], 0)
      && srv.dhabas[friend].total === total0 + 1 && srv.dhabas[friend].taps === 5 && m.unsent.length === 0, show(srv.posts.slice(p0)));
    ok('game: the save written on the way home has an empty queue', deq(JSON.parse(disk()).sys.visits.unsent, [], 0));
    ok('game: home again', !g.visiting() && deq(changed, [true, false], 0) && deq(g.visit_info(), {}, 0) && g.visit_tip() === 0 && g.visit_home_rate() === 0);
    const after = g._save_dict();
    const SAME = ['v', 'eco', 'sikke', 'vip', 'remove_ads', 'sessions', 'hud_reveal', 'tutorial', 'stations', 'gallas', 'waiters', 'tables', 'renovations',
      'stage', 'location', 'locations_done', 'dish_floor', 'signboard', 'notes', 'menu_seen', 'num_format', 'build_job', 'chest_claims', 'claims_total', 'task_used'];
    const diff = SAME.filter(k => !same(after[k], before[k]));
    ok("game: the player's dhaba is back exactly", diff.length === 0, diff.join(', '));
    const rate1 = g.reward_rate_per_min();
    const gain = g.cash - 777;
    const away = gain - tip;
    ok('game: cash = own cash + tip + pay for 100 s away', near(rate1, rate0) && away >= rate1 * 100 / 60 - 0.011 && away <= rate1 * 101 / 60 + 0.011,
      `gain ${gain} tip ${tip} away ${away} rate ${rate1}`);
    ok('game: the tip is shown once (reward_added), the away pay is a reward', deq(rewards.filter(r => r[0] === 'visit_tip'), [['visit_tip', tip]], 1e-9)
      && (rate1 <= 0 || rewards.some(r => r[0] === 'visit_away' && near(r[1], away))), show(rewards));
    ok('game: lifetime earnings hold the tip and the away pay once', near(g.lifetime_earned, before.lifetime + tip + away), `${g.lifetime_earned} ${before.lifetime}`);
    ok('game: the visit is remembered for today, the card is closed', m.visited.includes(friend) && m.code === own && m.card().state === '');
    const now_disk = JSON.parse(disk());
    ok('game: the save was written after coming home', near(now_disk.cash, g.cash) && same(now_disk.stations, before.stations) && writes.length > w1);
    ok('game: Analytics is back, visit_leave reported', an._muted === false && routed.some(e => e[1] === 'visit_leave' && near(e[2].tip, tip) && e[2].seconds >= 100 && e[2].seconds <= 101),
      show(routed.filter(e => e[0] === 'event').map(e => [e[1], e[2]])));
    ok('game: the module syncs on the way home', srv.calls.slice(n0).includes('POST /v1/visits'), show(srv.calls.slice(n0)));
    ok('iap: the held store delivery was released', iap._held_updates.length === 0);
    ok('game: spend works again', g.spend(1.0, 'test') && near(g.cash, 777 + gain - 1));
    g.visit_end();
    ok('game: visit_end at home is nothing', deq(changed, [true, false], 0));

    // -- a second visit, long: no second tip, the normal offline rule
    const cash2 = g.cash;
    g.save_game();
    const home_text = disk();
    m.open_link(friend);
    ok("game: same dhaba later: 'already', still visitable", m.card().state === 'already' && g.visit_enter_card() && g.visiting() && g.station_level('chai') === 60);
    const p1 = srv.posts.length;
    ok('game: a look only: no helping taps', g.visit_help_state().left === 0 && g.visit_help_state().why === 'already' && g.visit_help_tap() === 0);
    g.visit_namaste();
    ok('game: no second tip', g.visit_tip() === 0);
    const door2 = JSON.parse(disk());
    ok("game: the disk still holds the player's dhaba (a kill here loses nothing)", near(door2.cash, cash2) && same(door2.stations, before.stations)
      && door2.renovations === (before.renovations ?? 0) && same(JSON.parse(home_text).stations, door2.stations));
    rewards.length = 0;
    g._visit_since -= 1200.0;
    g.visit_end();
    ok('game: 20 min away: WELCOME BACK pay is offered (the offline rule), no tip, no away reward', !g.visiting() && g.pending_offline > 0 && near(g.cash, cash2)
      && rewards.length === 0 && g.station_level('chai') === 25, `pending ${g.pending_offline} cash ${g.cash} was ${cash2} ${show(rewards)}`);
    ok('game: four swaps announced', deq(changed, [true, false, true, false], 0));
    ok('game: the second visit was not told to the server', srv.posts.length === p1 && srv.dhabas[friend].total === total0 + 1);
    ok("game: Rani's line id reaches Game", g.take_friend_announce_id() === 'friend_guest');

    FileAccess.open = fa_open;

    // -- audit 4 Dec 2026 (A1, A2): the save keeps a backup; a damaged or
    //    half-written save never wipes the player's progress
    {
      const BAK = SAVE + '.bak', BROKEN = SAVE + '.broken';
      const write = (p, s) => { const f = FileAccess.open(p, FileAccess.WRITE); f.store_string(s); f.close(); };
      const reload = () => { g._reset_state(); return g.load_game(); };
      g.save_game();
      const good1 = disk();
      g.debug_set_cash(4321.0);
      g.save_game();
      ok('save: the save before the last one is kept as .bak', FileAccess.get_file_as_string(BAK) === good1 && JSON.parse(disk()).cash === 4321);
      const text_now = disk(), bak_now = FileAccess.get_file_as_string(BAK);
      const store0 = FileAccess.prototype.store_string;
      FileAccess.prototype.store_string = function (s) { store0.call(this, s.slice(0, s.length >> 1)); return true; };
      g.debug_set_cash(99.0);
      g.save_game();
      FileAccess.prototype.store_string = store0;
      ok('save: a half-written save is thrown away; the save and the backup stay as they were', disk() === text_now
        && FileAccess.get_file_as_string(BAK) === bak_now && !FileAccess.file_exists(SAVE + '.tmp'));
      write(SAVE, '{"v":3,"cash":12');
      ok('save: a damaged save -> the backup loads, the damaged file is kept aside', reload() === true && near(g.cash, JSON.parse(bak_now).cash)
        && !FileAccess.file_exists(SAVE) && FileAccess.get_file_as_string(BROKEN) === '{"v":3,"cash":12', show([g.cash]));
      g.save_game();
      ok('save: the next save is good and does not copy the damaged file over the backup', JSON.parse(disk()).v === 3
        && FileAccess.get_file_as_string(BAK) === bak_now);
      write(SAVE, '{"v":3,"cash":7');
      g.save_game();
      ok('save: a save damaged while the game runs never becomes the backup', FileAccess.get_file_as_string(BAK) === bak_now
        && JSON.parse(disk()).cash === JSON.parse(bak_now).cash);
      write(SAVE, JSON.stringify({ v: 99, cash: 5 }));
      write(BAK, 'garbage');
      ok('save: another save version and a bad backup -> a fresh game, the old file is kept', reload() === false
        && FileAccess.get_file_as_string(BROKEN) === '{"v":99,"cash":5}' && !FileAccess.file_exists(SAVE));
      write(BAK, good1);
      ok('save: no save but a backup -> still a fresh game (tools delete save3.json to start fresh)', reload() === false);
      g.wipe_save();
      ok('save: wipe_save deletes the backup too', !FileAccess.file_exists(BAK) && FileAccess.file_exists(SAVE));
    }
    groot.free();
    AL.__set({ Game: undefined, Analytics: undefined, Iap: undefined, Ads: undefined, Sfx: undefined, Refs: undefined });
  }
  log(`friend visits: ${(checks - vchecks0) - (fails - vfail0)}/${checks - vchecks0} checks passed`);
}

log(`engine messages during the test (${logged.length}, expected ones included):`);
for (const m of [...new Set(logged)]) log('  ' + m.slice(0, 200));
log(`platform_test: ${checks - fails}/${checks} checks passed${fails ? `, ${fails} FAILED` : ''}`);
