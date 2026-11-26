// Port of scripts/autoload/loc.gd @ 4d42830 (Godot 4.7.2). Keep in step.
//
// Language (autoload "Loc", launch blockers track B): English or Hindi for
// every player-facing string.
//
// English is the source text, written in code and data as the gettext msgid;
// Hindi comes from res://i18n/hi.po (loaded by TranslationServer from
// project.godot internationalization/locale/translations; the template for
// more languages is res://i18n/dhaba_rush.pot). docs/launch/hindi.md has the
// glossary and the native-speaker review list.
//
// How the UI uses it:
//  - a Label / Button caption / RichTextLabel whose text is a plain English
//    literal is translated by Godot itself (auto-translate) and re-translated
//    live when the language changes: nothing else to do;
//  - composed text (numbers, names, placeholders) is built with tr() (nodes)
//    or UiKit.t() (static code) and rebuilt on NOTIFICATION_TRANSLATION_CHANGED
//    (Godot sends it to every node when the locale changes) or on
//    `language_changed`;
//  - custom-drawn text calls tr() inside _draw() and queue_redraw()s on the
//    notification;
//  - "English label + small Hindi subtitle" pairs show the Hindi alone, as the
//    main label, in Hindi (UiKit.is_hindi()).
//
// The choice is saved as "lang" in user://settings.json (Sfx keeps the other
// keys). First launch: the device language (hi -> Hindi, anything else ->
// English). Debug builds: --lang=hi / --lang=en (after `--`) overrides it for
// that run without saving.
import { Node, OS, FileAccess, TranslationServer, GDJSON, dget, is_dict, str } from '../../gd/index.js';
import { Fmt } from '../v3/core/fmt.js';

const LANGS = ['en', 'hi'];
// Each language in its own script (the Settings LANGUAGE toggle).
const NATIVE = { en: 'English', hi: 'हिंदी' };
const SETTINGS_PATH = 'user://settings.json';

export class LocAutoload extends Node {
  static LANGS = LANGS;
  static NATIVE = NATIVE;
  static SETTINGS_PATH = SETTINGS_PATH;

  lang = 'en';

  constructor() {
    super();
    this.add_signals('language_changed');
  }

  _ready() {
    this.process_mode = Node.PROCESS_MODE_ALWAYS;
    let code = LocAutoload.saved_language();
    if (code === '') {
      code = LocAutoload.device_language();
    }
    const flag = LocAutoload._flag_language();
    if (flag !== '') {
      code = flag;
    }
    this._apply(code);
  }

  /** "hi" when the device's language is Hindi (hi, hi_IN), else "en". */
  static device_language() {
    return OS.get_locale_language() === 'hi' ? 'hi' : 'en';
  }

  is_hindi() {
    return this.lang === 'hi';
  }

  /** Native name of a language code ("हिंदी"). */
  static native_name(code) {
    return str(dget(NATIVE, code, code));
  }

  /** The next language in LANGS (the Settings toggle cycles through them). */
  next_language() {
    const i = LANGS.gfind(this.lang);
    return LANGS[(i + 1) % LANGS.size()];
  }

  /** Switches live: TranslationServer locale (every node gets
   *  NOTIFICATION_TRANSLATION_CHANGED), Fmt's unit words, Game's task texts and
   *  numbers, then `language_changed`. Saved for the next launch. */
  set_language(code) {
    if (!LANGS.has(code) || code === this.lang) {
      return;
    }
    this._apply(code);
    this._save(code);
    const g = this.get_node_or_null('/root/Game');
    if (g !== null && g.has_method('relocalize')) {
      g.call('relocalize');
    }
    const a = this.get_node_or_null('/root/Analytics');
    if (a !== null && a.has_method('event')) {
      a.call('event', 'language_changed', { lang: code });
    }
    this.language_changed.emit(code);
  }

  /** The saved choice ("" when none or unknown). */
  static saved_language() {
    if (!FileAccess.file_exists(SETTINGS_PATH)) {
      return '';
    }
    const f = FileAccess.open(SETTINGS_PATH, FileAccess.READ);
    if (f === null) {
      return '';
    }
    const d = GDJSON.parse_string(f.get_as_text());
    if (!is_dict(d)) {
      return '';
    }
    const code = str(dget(d, 'lang', ''));
    return LANGS.has(code) ? code : '';
  }

  _apply(code) {
    this.lang = LANGS.has(code) ? code : 'en';
    TranslationServer.set_locale(this.lang);
    Fmt.set_hindi(this.lang === 'hi');
  }

  /** Read-modify-write: the sound / music / vibration keys stay as they are. */
  _save(code) {
    let d = {};
    if (FileAccess.file_exists(SETTINGS_PATH)) {
      const r = FileAccess.open(SETTINGS_PATH, FileAccess.READ);
      if (r !== null) {
        const v = GDJSON.parse_string(r.get_as_text());
        if (is_dict(v)) {
          d = v;
        }
      }
    }
    d['lang'] = code;
    const f = FileAccess.open(SETTINGS_PATH, FileAccess.WRITE);
    if (f !== null) {
      f.store_string(GDJSON.stringify(d));
    }
  }

  /** --lang=hi / --lang=en (debug builds only; "" when absent or unknown). */
  static _flag_language() {
    if (!OS.is_debug_build()) {
      return '';
    }
    for (const arg of OS.get_cmdline_user_args()) {
      if (arg.begins_with('--lang=')) {
        const code = arg.get_slice('=', 1).to_lower();
        if (LANGS.has(code)) {
          return code;
        }
      }
    }
    return '';
  }
}

export default LocAutoload;
