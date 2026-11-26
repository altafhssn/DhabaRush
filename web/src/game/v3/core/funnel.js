// Port of scripts/v3/core/funnel.gd @ 4d42830 (Godot 4.7.2). Keep in step.
//
// Soft launch analytics helpers (no class_name: preload it).
//
// once(event, key, params): sends Analytics.event(event, params) only the
// first time `key` is seen on this install (a saved Game counter "af_<key>",
// so a wiped save starts over). Used for the funnel's first purchase attempt
// and first purchase success; GameAnalytics counts users per design id, so
// repeated events need no such guard.
//
// Every event the game sends, and what it carries, is listed in
// docs/softlaunch/analytics.md. No event carries personal data.
import { RefCounted, Engine, SceneTree, int } from '../../../gd/index.js';

const PREFIX = 'af_';

export class Funnel extends RefCounted {
  static PREFIX = PREFIX;

  static once(event, key, params = {}) {
    const game = Funnel._autoload('Game');
    if (game === null || !game.has_method('counter') || !game.has_method('bump_counter')) {
      return false;
    }
    if (int(game.call('counter', PREFIX + key)) > 0) {
      return false;
    }
    game.call('bump_counter', PREFIX + key, 1);
    const a = Funnel._autoload('Analytics');
    if (a !== null) {
      a.call('event', event, params);
    }
    return true;
  }

  static _autoload(n) {
    const ml = Engine.get_main_loop();
    if (ml instanceof SceneTree) {
      return ml.root.get_node_or_null(n);   // NodePath(n): node paths are strings here
    }
    return null;
  }
}

export default Funnel;
