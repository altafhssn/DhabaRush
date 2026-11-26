// Autoload singletons (project.godot [autoload] order). Game code imports the
// instances (Game, Refs ...) from this module; they are live bindings.
//
// As in Godot's main.cpp: every autoload is instantiated and published first
// (in order), then all are added to the root, so each _ready can reach every
// autoload. Each instance also mirrors its class's static constants and
// functions, so `Game.SOME_CONST` / `Game.static_fn()` work as in GDScript.
import { AnalyticsAutoload } from './autoload/analytics.js';
import { AdsAutoload } from './autoload/ads.js';
import { IapAutoload } from './autoload/iap.js';
import { LocAutoload } from './autoload/loc.js';
import { SfxAutoload } from './autoload/sfx.js';
import { GameAutoload } from './autoload/game.js';
import { FxAutoload } from './autoload/fx.js';
import { RefsAutoload } from './autoload/refs.js';

export let Analytics = null;
export let Ads = null;
export let Iap = null;
export let Loc = null;
export let Sfx = null;
export let Game = null;
export let Fx = null;
export let Refs = null;

function mirror_statics(inst, cls) {
  for (let k = cls; k && k !== Function.prototype; k = Object.getPrototypeOf(k)) {
    for (const key of Object.getOwnPropertyNames(k)) {
      if (key === 'length' || key === 'name' || key === 'prototype' || key in inst) continue;
      Object.defineProperty(inst, key, {
        get: () => (typeof k[key] === 'function' ? k[key].bind(k) : k[key]),
        set: (v) => { k[key] = v; },
        configurable: true,
      });
    }
  }
}

/** Creates every autoload and adds them to the root (call once at boot). */
export function create_autoloads(root) {
  const made = [];
  const make = (name, cls) => {
    const inst = new cls();
    inst.name = name;
    mirror_statics(inst, cls);
    made.push(inst);
    return inst;
  };
  Analytics = make('Analytics', AnalyticsAutoload);
  Ads = make('Ads', AdsAutoload);
  Iap = make('Iap', IapAutoload);
  Loc = make('Loc', LocAutoload);
  Sfx = make('Sfx', SfxAutoload);
  Game = make('Game', GameAutoload);
  Fx = make('Fx', FxAutoload);
  Refs = make('Refs', RefsAutoload);
  for (const n of made) root.add_child(n);
  return made;
}
