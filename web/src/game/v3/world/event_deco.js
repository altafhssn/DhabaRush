// Port of scripts/v3/world/event_deco.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import { Node3D, Tween, OS, Vector3, fmt, print } from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { CharacterRig } from './character_rig.js';
import { Models } from '../../world/models.js';

/**
 * Core and feel C6.4 (W2-WORLD): the SHAADI GATE. W1-ART1's `deco_baraat`
 * (world coordinates: a marigold arch over the dhaba's door, marigold
 * curtains on the front wall either side, fairy_bulb_baraat) shows while the
 * weekend baraat runs (Game.event_active()) and, once owned, forever
 * (Game.shaadi_gate_owned(): the permanent reward of step 2). Follows
 * Game.event_changed, re-checked every POLL_S s (the window opens and closes
 * by the clock). The door gap stays walkable (art). It pops in when it first
 * shows. Prints (debug builds) "[world] shaadi gate on|off".
 * No class_name (Sim loads it by path): setup(sim).
 */

const POLL_S = 1.0;
const POP = 0.4;

export class EventDeco extends Node3D {
  static POLL_S = POLL_S;
  static POP = POP;

  shown = false;
  _model = null;
  _poll = 0.0;
  _first = true;


  setup(_sim) {
    this.name = 'ShaadiGate';
    if (!CharacterRig.model_exists('deco_baraat')) {
      return;
    }
    this._model = Models.make('deco_baraat');
    this._model.name = 'Model';
    this.add_child(this._model);
    this._model.visible = false;
    Game.event_changed.connect(this.cb('_refresh'));
    this._refresh();
  }


  _process(delta) {
    if (this._model == null) {
      return;
    }
    this._poll -= delta;
    if (this._poll <= 0.0) {
      this._poll = POLL_S;
      this._refresh();
    }
  }


  _refresh() {
    if (this._model == null) {
      return;
    }
    const want = !!(Game.event_active() || Game.shaadi_gate_owned());
    if (want === this.shown && !this._first) {
      return;
    }
    const first = this._first;
    this._first = false;
    this.shown = want;
    this._model.visible = want;
    if (want && !first) {
      // (world-coord model on the ground: it grows up from y 0)
      this._model.scale = new Vector3(1.0, 0.01, 1.0);
      const tw = this._model.create_tween();
      tw.tween_property(this._model, 'scale', Vector3.ONE, POP).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
    }
    if (OS.is_debug_build() && (want || !first)) {
      print(fmt('[world] shaadi gate %s', want ? 'on' : 'off'));
    }
  }
}

export default EventDeco;
