// Port of scripts/v3/world/staff.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import { Node3D, Vector3 } from '../../../gd/index.js';
import { CharacterRig } from './character_rig.js';

/**
 * A counter worker: Pinky (and later helpers) at the chai counter, the
 * tandoor cook, Munna / Bablu at the gallas. Stands behind the counter with a
 * small idle sway, loops a "serve" pose while a timer runs and, at a station,
 * turns ~90 deg and back when an order completes (spec 3.4).
 */
export class Staff extends Node3D {
  rig = null;
  staff_name = '';
  yaw = 0.0;

  /** `model_ids`: candidates, first existing glb wins. `p_yaw`: facing (toward
   *  the customers). */
  setup(model_ids, p_yaw, p_name = '') {
    this.staff_name = p_name;
    this.yaw = p_yaw;
    this.rig = new CharacterRig();
    this.rig.name = 'Rig';
    this.rig.idle_amount = 0.5;
    this.rig.idle_glance = true;
    this.add_child(this.rig);
    const id = CharacterRig.first_existing(model_ids);
    this.rig.setup(id, CharacterRig.height_of(id));
    this.rig.set_yaw(this.yaw);
  }

  /** Loops `pose` while a timer runs ("serve"; the tandoor cook "slap", C8.1),
   *  idle when `on` is false. */
  serve(on, pose = 'serve') {
    if (this.rig != null) {
      this.rig.play(on ? pose : 'idle');
    }
  }

  /** The station clerk's ~90 deg turn-and-back after handing over an order. */
  turn_back() {
    if (this.rig != null) {
      this.rig.play('turn90');
    }
  }

  head_position() {
    const h = this.rig != null ? this.rig.height : 1.0;
    return this.global_position.add(new Vector3(0.0, h, 0.0));
  }
}
