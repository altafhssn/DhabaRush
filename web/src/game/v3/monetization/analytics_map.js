// Port of scripts/v3/monetization/analytics_map.gd @ 4d42830 (Godot 4.7.2). Keep in step.
//
// Maps the game's Analytics.event(name, params) calls (docs/GDD.md §11 and
// the events added since) to GameAnalytics calls. Pure functions, so the
// --sdk-test harness checks them without the SDK.
//
// A mapped call is a Dictionary:
//   {"kind": "design", "id": "a:b:c", ["value": float], "fields": {}}
//   {"kind": "resource", "flow": "source"|"sink", "currency", "amount",
//    "item_type", "item_id"}
//   {"kind": "progression", "status": "start"|"complete"|"fail", "p1",
//    "p2", "p3"}
// Design ids stay low-cardinality (never amounts or free text in the id);
// numbers go in "value", everything else in the custom fields. No event
// carries personal data: the game never passes any.
// Core and feel (build plan 2.8): rewards from the starter pack ("iap"), the
// baraat event ("reward") and an owed rewarded ad ("ad"); progression for the
// renovation (complete renovation:<n>), the move to a new highway (complete
// location:<id>) and the weekend event (start event:<id>, complete
// event:<id> at its last goal). traveller_lost stays mapped (old builds).
// (On the web no GameAnalytics backend runs, so nothing calls this; it is
// ported whole for parity.)
import {
  RefCounted, fmt, dget, dkeys, dsize, str, int, float, bool, is_num, is_str, is_finite, snappedf, typeof_,
  TYPE_BOOL, TYPE_INT, TYPE_FLOAT, TYPE_STRING, TYPE_STRING_NAME,
} from '../../../gd/index.js';

// GameAnalytics needs these declared before init.
const CURRENCIES = ['cash', 'sikke'];
const ITEM_TYPES = ['upgrade', 'hire', 'build', 'reward', 'ad', 'offline', 'task', 'chest', 'gift', 'iap'];
// Game.add_reward(source) -> resource item type.
const REWARD_TYPES = {
  wall_ad: 'ad',
  offline: 'offline',
  task: 'task',
  chest: 'chest',
  munshi_gift: 'gift',
  starter: 'iap',
  event: 'reward',
  ad_owed: 'ad',
};
const MAX_PART = 64;
const MAX_FIELDS = 10;
// Soft launch funnel: station levels that also send a milestone design event
// (10 = the tutorial's goal; 25 / 50 / 100 open a new dish; then every 50).
const LEVEL_MILESTONES = [10, 25, 50, 100, 150, 200, 250, 300];
// The weekend event's last goal (event.baraat.steps has 3): its event_goal
// completes the event:<id> progression.
const EVENT_LAST_STEP = 3;

export class AnalyticsMap extends RefCounted {
  static CURRENCIES = CURRENCIES;
  static ITEM_TYPES = ITEM_TYPES;
  static REWARD_TYPES = REWARD_TYPES;
  static MAX_PART = MAX_PART;
  static MAX_FIELDS = MAX_FIELDS;
  static LEVEL_MILESTONES = LEVEL_MILESTONES;
  static EVENT_LAST_STEP = EVENT_LAST_STEP;

  static map_event(name, params) {
    const out = [];
    const design = AnalyticsMap.design;
    const resource = AnalyticsMap.resource;
    const progression = AnalyticsMap.progression;
    switch (name) {
      case 'session_start':
        out.append(design('session:start', dget(params, 'n')));
        break;
      case 'tutorial_step': {
        // Soft launch: "i" (the beat's place in Director.STEP_ORDER) leads
        // the id so the funnel sorts in play order; value = seconds since
        // the tutorial started or resumed this session.
        const step = str(dget(params, 'step', ''));
        const i = int(dget(params, 'i', 0));
        if (step === 'intro') {
          out.append(progression('start', 'tutorial'));
        }
        out.append(design('tutorial:step:' + (i > 0 ? fmt('%02d_%s', i, step) : step), dget(params, 't')));
        break;
      }
      case 'tutorial_done': {
        const skipped = bool(dget(params, 'skipped', false));
        out.append(progression('complete', 'tutorial'));
        out.append(design('tutorial:done:' + (skipped ? 'skipped' : 'played'), dget(params, 't')));
        break;
      }
      case 'upgrade_bought': {
        const kind = str(dget(params, 'kind', 'upgrade'));
        const base = AnalyticsMap.base_id(str(dget(params, 'id', '')));
        const item_type = kind.ends_with('hire') ? 'hire' : 'upgrade';
        out.append(resource('sink', 'cash', dget(params, 'cost'), item_type, AnalyticsMap.item_id(base, kind)));
        out.append(design(fmt('upgrade:%s:%s', kind, base), dget(params, 'value')));
        const lvl = is_num(dget(params, 'value')) ? int(dget(params, 'value', 0)) : 0;
        if (kind === 'level' && LEVEL_MILESTONES.has(lvl)) {
          out.append(design(fmt('level:milestone:%s:%d', base, lvl)));
        }
        break;
      }
      case 'building_built': {
        const id = str(dget(params, 'id', ''));
        out.append(resource('sink', 'cash', dget(params, 'cost'), 'build', id));
        out.append(progression('complete', 'build', id));
        out.append(design('build:built:' + id, dget(params, 'min_since_tutorial')));
        break;
      }
      case 'reward': {
        const src = str(dget(params, 'source', 'reward'));
        out.append(resource('source', 'cash', dget(params, 'amount'), str(dget(REWARD_TYPES, src, 'reward')), src));
        break;
      }
      case 'chest_opened':
        out.append(resource('source', 'sikke', dget(params, 'sikke'), 'chest', 'chest'));
        out.append(design('chest:opened', dget(params, 'cash')));
        break;
      case 'offline_claim': {
        const doubled = float(dget(params, 'mult', 1.0)) > 1.0;
        out.append(design('offline:claim:' + (doubled ? 'x2' : 'x1'), dget(params, 'hours')));
        break;
      }
      case 'task_claimed':
        out.append(design('task:claimed', dget(params, 'reward')));
        break;
      case 'task_goto':
        // FLOW: an unfinished TASK card tapped (opened its panel, or the
        // "fills up as you play" toast for a counting task).
        out.append(design(fmt('task:goto:%s:%s', str(dget(params, 'kind', '')),
          bool(dget(params, 'opened', false)) ? 'opened' : 'toast')));
        break;
      case 'vip':
        out.append(design('vip:' + (bool(dget(params, 'on', false)) ? 'on' : 'off')));
        break;
      case 'menu_unlocked':
        out.append(design(fmt('menu:unlocked:%s:%s', str(dget(params, 'station', '')), str(dget(params, 'dish', ''))),
          dget(params, 'level')));
        break;
      case 'ad_bubble_shown': case 'ad_bubble_tapped':
        out.append(design('ad_bubble:' + name.trim_prefix('ad_bubble_'), dget(params, 'reward')));
        break;
      case 'traveller_lost':
        out.append(design('traveller:lost', dget(params, 'seats')));
        break;
      // ---- core and feel progression (build plan 2.8)
      case 'renovation_done': {
        const n = str(int(dget(params, 'n', 1)));
        out.append(progression('complete', 'renovation', n));
        out.append(design('renovation:done:' + n, dget(params, 'min_since_tutorial')));
        break;
      }
      case 'location_move': {
        const to = str(dget(params, 'to', ''));
        out.append(progression('complete', 'location', to));
        out.append(design('location:move:' + to, dget(params, 'min_since_tutorial')));
        break;
      }
      case 'event_start': {
        const eid = str(dget(params, 'id', ''));
        out.append(progression('start', 'event', eid));
        out.append(design('event:start:' + eid));
        break;
      }
      case 'event_goal': {
        const gid = str(dget(params, 'id', ''));
        const step = int(dget(params, 'step', 0));
        if (step >= EVENT_LAST_STEP) {
          out.append(progression('complete', 'event', gid));
        }
        out.append(design(fmt('event:goal:%s:%d', gid, step)));
        break;
      }
      case 'event_reward':
        out.append(design(fmt('event:reward:%s:%d', str(dget(params, 'id', '')), int(dget(params, 'step', 0)))));
        break;
      case 'rewarded_started': case 'rewarded_completed': case 'rewarded_skipped': case 'rewarded_failed':
      case 'rewarded_unavailable':
        out.append(design(fmt('ad:rewarded:%s:%s', name.trim_prefix('rewarded_'), str(dget(params, 'placement', '')))));
        break;
      case 'interstitial_shown':
        out.append(design('ad:interstitial:shown:' + str(dget(params, 'trigger', ''))));
        break;
      case 'ad_load_failed':
        out.append(design(fmt('ad:load_failed:%s:%s', str(dget(params, 'type', '')), str(dget(params, 'reason', ''))),
          dget(params, 'attempt')));
        break;
      case 'ad_consent':
        out.append(design('ad:consent:' + (bool(dget(params, 'can_request', false)) ? 'ok' : 'denied')));
        break;
      case 'iap_finished': {
        const ok = bool(dget(params, 'ok', false));
        out.append(design(fmt('iap:%s:%s', ok ? 'finished_ok' : 'finished_fail', str(dget(params, 'id', '')))));
        break;
      }
      case 'iap_started': case 'iap_pending': case 'iap_cancelled': case 'iap_failed': case 'iap_already_owned':
      case 'iap_timeout':
        out.append(design(fmt('iap:%s:%s', name.trim_prefix('iap_'), str(dget(params, 'id', '')))));
        break;
      case 'iap_restore_started':
        out.append(design('iap:restore:started'));
        break;
      case 'iap_restore_finished':
        out.append(design('iap:restore:' + (bool(dget(params, 'ok', false)) ? 'ok' : 'fail'), dget(params, 'restored')));
        break;
      case 'app_background':
        out.append(design('app:background', dget(params, 'session_sec')));
        break;
      case 'app_foreground':
        out.append(design('app:foreground', dget(params, 'away_sec')));
        break;
      // ---- soft launch funnel (docs/softlaunch/analytics.md)
      case 'session_end':
        out.append(design('session:end:' + str(dget(params, 'reason', '')), dget(params, 'app_sec')));
        break;
      case 'quit_prompt':
        // Android back with nothing to close: "LEAVE THE DHABA?" shown /
        // stay / leave (UiRoot.ask_quit).
        out.append(design('session:quit_prompt:' + str(dget(params, 'choice', ''))));
        break;
      case 'session_settings':
        out.append(design('session:lang:' + str(dget(params, 'lang', ''))));
        out.append(design(fmt('session:gfx:%s:%s', str(dget(params, 'gfx', '')), bool(dget(params, 'low', false)) ? 'low' : 'high')));
        break;
      case 'settings_open':
        out.append(design('settings:open'));
        break;
      case 'settings_toggle':
        out.append(design(fmt('settings:%s:%s', str(dget(params, 'id', '')), bool(dget(params, 'on', false)) ? 'on' : 'off')));
        break;
      case 'number_format':
        out.append(design('settings:numbers:' + str(dget(params, 'mode', ''))));
        break;
      case 'language_changed':
        // Loc.set_language (the Settings LANGUAGE button).
        out.append(design('settings:language:' + str(dget(params, 'lang', ''))));
        break;
      case 'settings_graphics':
        out.append(design('settings:graphics:' + str(dget(params, 'mode', ''))));
        break;
      case 'analytics_consent':
        // Consent track (F1): sent right after the player allows analytics
        // (source "card" = the first-launch card, "settings" = the ANALYTICS
        // row). Never sent for a "no": nothing goes out after one.
        out.append(design('privacy:analytics:on:' + str(dget(params, 'source', ''))));
        break;
      case 'offline_return':
        out.append(design('offline:return:' + (bool(dget(params, 'x2', false)) ? 'x2_offered' : 'x1'), dget(params, 'away_min')));
        break;
      case 'ad_offer_shown':
        out.append(design(fmt('ad:offer:%s:%s', str(dget(params, 'placement', '')), str(dget(params, 'variant', '')))));
        break;
      case 'interstitial_finished':
        out.append(design(fmt('ad:interstitial:%s:%s', bool(dget(params, 'shown', false)) ? 'closed' : 'failed',
          str(dget(params, 'trigger', '')))));
        break;
      case 'iap_offer_shown':
        out.append(design(fmt('iap:offer:%s:%s', str(dget(params, 'id', '')), str(dget(params, 'source', '')))));
        break;
      case 'iap_first_attempt': case 'iap_first_success':
        out.append(design(fmt('iap:%s:%s', name.trim_prefix('iap_'), str(dget(params, 'id', '')))));
        break;
      default: {
        const id2 = dget(params, 'id');
        if (is_str(id2) && str(id2).length <= 32 && str(id2) !== '') {
          out.append(design(fmt('%s:%s', name, str(id2))));
        } else {
          out.append(design(name));
        }
      }
    }
    const f = AnalyticsMap.fields(params);
    for (const c of out) {
      if (c['kind'] === 'design') {
        c['fields'] = f;
      }
    }
    // Drop resource events without a positive amount (GameAnalytics rejects them).
    return out.filter((c) => c['kind'] !== 'resource' || float(c['amount']) > 0.0);
  }

  static design(id, value = null) {
    const parts = id.split(':');
    const clean = [];
    for (const p of parts) {
      clean.append(AnalyticsMap.part(p));
    }
    while (clean.size() > 5) {
      clean[3] = clean[3] + '_' + clean[4];
      clean.remove_at(4);
    }
    const c = { kind: 'design', id: clean.join(':'), fields: {} };
    if (value !== null && is_num(value) && is_finite(float(value))) {
      c['value'] = float(value);
    }
    return c;
  }

  static resource(flow, currency, amount, type, id) {
    let a = is_num(amount) ? float(amount) : 0.0;
    if (!is_finite(a)) {
      a = 0.0;
    }
    return {
      kind: 'resource', flow: flow, currency: currency, amount: a,
      item_type: AnalyticsMap.part(type), item_id: AnalyticsMap.part(id),
    };
  }

  static progression(status, p1, p2 = '', p3 = '') {
    return {
      kind: 'progression', status: status, p1: AnalyticsMap.part(p1),
      p2: p2 !== '' ? AnalyticsMap.part(p2) : '', p3: p3 !== '' ? AnalyticsMap.part(p3) : '',
    };
  }

  /** One GameAnalytics id part: [A-Za-z0-9 -_.()!?], 1..64 chars. */
  static part(s) {
    let out = '';
    for (const ch of s) {
      const c = ch.unicode_at(0);
      const ok = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)
        || [' ', '-', '_', '.', '(', ')', '!', '?'].has(ch);
      out += ok ? ch : '_';
    }
    out = out.strip_edges().left(MAX_PART);
    return out !== '' ? out : 'none';
  }

  /** "galla_0" -> "galla", "chai" -> "chai". */
  static base_id(id) {
    const i = id.rfind('_');
    if (i > 0 && id.substr(i + 1).is_valid_int()) {
      return id.left(i);
    }
    return id !== '' ? id : 'none';
  }

  /** Resource item id: "chai_level", "galla_hire", "table". */
  static item_id(base, kind) {
    if (kind === base || kind.begins_with(base + '_')) {
      return kind;
    }
    return fmt('%s_%s', base, kind);
  }

  /** Custom fields: numbers and short strings only, sanitized keys. */
  static fields(params) {
    const out = {};
    for (const k of dkeys(params)) {
      if (dsize(out) >= MAX_FIELDS) {
        break;
      }
      let key = '';
      for (const ch of str(k)) {
        const c = ch.unicode_at(0);
        const ok = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || ch === '_';
        key += ok ? ch : '_';
      }
      key = key.left(64);
      if (key === '') {
        continue;
      }
      const v = dget(params, k);
      switch (typeof_(v)) {
        case TYPE_BOOL:
          out[key] = bool(v) ? 1 : 0;
          break;
        case TYPE_INT:
          out[key] = v;
          break;
        case TYPE_FLOAT:
          if (is_finite(float(v))) {
            out[key] = snappedf(float(v), 0.001);
          }
          break;
        case TYPE_STRING: case TYPE_STRING_NAME:
          out[key] = str(v).left(64);
          break;
      }
    }
    return out;
  }
}

export default AnalyticsMap;
