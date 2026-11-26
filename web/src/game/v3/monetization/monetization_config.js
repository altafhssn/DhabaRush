// Port of scripts/v3/monetization/monetization_config.gd @ 4d42830 (Godot 4.7.2). Keep in step.
//
// Monetisation config shared by the Ads, Iap and Analytics facades.
// Reads res://config/monetization.cfg (committed: Google TEST ids and empty
// placeholders) and then res://config/monetization.local.cfg (git-ignored,
// owner-filled). A non-empty value in the local file overrides the base one.
// Missing or broken files fall back to the defaults the facades pass in, so
// the game never depends on these files to start.
//
// web: OS.get_name() is "Web", so platform() falls through to "desktop" exactly
// as the .gd's match does: Ads and Iap pick their stub backends.
import {
  RefCounted, ConfigFile, FileAccess, OS, OK, push_warning, fmt, dget, dhas, ddup, dmerge, is_str, str, float,
  int, bool, typeof_, TYPE_NIL, TYPE_STRING, TYPE_STRING_NAME, TYPE_PACKED_STRING_ARRAY, TYPE_ARRAY,
} from '../../../gd/index.js';

const BASE_PATH = 'res://config/monetization.cfg';
const LOCAL_PATH = 'res://config/monetization.local.cfg';
// Prefix of every Google sample ad unit / app id.
const GOOGLE_TEST_PUBLISHER = 'ca-app-pub-3940256099942544';

export class MonetizationConfig extends RefCounted {
  static BASE_PATH = BASE_PATH;
  static LOCAL_PATH = LOCAL_PATH;
  static GOOGLE_TEST_PUBLISHER = GOOGLE_TEST_PUBLISHER;

  static _data = {};             // section -> {key -> value}
  static _loaded = false;
  static _has_local = false;
  static _errors = [];
  static _overrides = {};        // sdk test: section -> {key -> value}
  static platform_override = ''; // sdk test: "android" / "ios" / "desktop"

  static reload() {
    MonetizationConfig._data = {};
    MonetizationConfig._errors = [];
    MonetizationConfig._has_local = false;
    MonetizationConfig._merge_file(BASE_PATH, false);
    if (FileAccess.file_exists(LOCAL_PATH)) {
      MonetizationConfig._has_local = MonetizationConfig._merge_file(LOCAL_PATH, true);
    }
    MonetizationConfig._loaded = true;
  }

  static _merge_file(path, skip_empty) {
    if (!FileAccess.file_exists(path)) {
      MonetizationConfig._errors.append(fmt('%s missing', path));
      return false;
    }
    const cf = new ConfigFile();
    const err = cf.load(path);
    if (err !== OK) {
      MonetizationConfig._errors.append(fmt('%s unreadable (error %d)', path, err));
      push_warning(fmt('[monetization] %s unreadable (error %d), using defaults', path, err));
      return false;
    }
    for (const section of cf.get_sections()) {
      const sec = dget(MonetizationConfig._data, section, {});
      for (const key of cf.get_section_keys(section)) {
        const v = cf.get_value(section, key);
        if (skip_empty && MonetizationConfig._is_empty(v)) {
          continue;
        }
        sec[key] = v;
      }
      MonetizationConfig._data[section] = sec;
    }
    return true;
  }

  static _is_empty(v) {
    switch (typeof_(v)) {
      case TYPE_NIL:
        return true;
      case TYPE_STRING: case TYPE_STRING_NAME:
        return str(v).strip_edges() === '';
      case TYPE_PACKED_STRING_ARRAY:
        return v.is_empty();
      case TYPE_ARRAY:
        return v.is_empty();
    }
    return false;
  }

  static _ensure() {
    if (!MonetizationConfig._loaded) {
      MonetizationConfig.reload();
    }
  }

  /** Whole section (merged), with any sdk-test overrides applied. */
  static section(name) {
    MonetizationConfig._ensure();
    const out = ddup(dget(MonetizationConfig._data, name, {}));
    if (dhas(MonetizationConfig._overrides, name)) {
      dmerge(out, MonetizationConfig._overrides[name], true);
    }
    return out;
  }

  static value(sec, key, default_ = null) {
    const s = MonetizationConfig.section(sec);
    return dget(s, key, default_);
  }

  static get_bool(sec, key, default_) {
    return bool(MonetizationConfig.value(sec, key, default_));
  }

  static get_float(sec, key, default_) {
    return float(MonetizationConfig.value(sec, key, default_));
  }

  static get_int(sec, key, default_) {
    return int(MonetizationConfig.value(sec, key, default_));
  }

  static get_string(sec, key, default_ = '') {
    return str(MonetizationConfig.value(sec, key, default_));
  }

  static get_strings(sec, key) {
    const v = MonetizationConfig.value(sec, key, []);
    const out = [];
    if (Array.isArray(v)) {
      // (PackedStringArray and Array are one JS Array: both branches of the .gd.)
      for (const e of v) {
        out.append(str(e));
      }
    } else if (is_str(v) && str(v) !== '') {
      out.append(str(v));
    }
    return out;
  }

  static has_local() {
    MonetizationConfig._ensure();
    return MonetizationConfig._has_local;
  }

  static errors() {
    MonetizationConfig._ensure();
    return MonetizationConfig._errors;
  }

  /** "android", "ios" or "desktop". */
  static platform() {
    if (MonetizationConfig.platform_override !== '') {
      return MonetizationConfig.platform_override;
    }
    switch (OS.get_name()) {
      case 'Android':
        return 'android';
      case 'iOS':
        return 'ios';
    }
    return 'desktop';
  }

  static is_mobile() {
    return MonetizationConfig.platform() !== 'desktop';
  }

  static is_test_ad_id(id) {
    return id.begins_with(GOOGLE_TEST_PUBLISHER);
  }

  /** sdk test only: temporary values on top of the files. */
  static set_override(sec, key, v) {
    const s = dget(MonetizationConfig._overrides, sec, {});
    s[key] = v;
    MonetizationConfig._overrides[sec] = s;
  }

  static clear_overrides() {
    MonetizationConfig._overrides = {};
    MonetizationConfig.platform_override = '';
  }
}

export default MonetizationConfig;
