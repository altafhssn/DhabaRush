// Port of scripts/v3/world/construction_site.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node3D, Vector3, PI, TAU, dget, dhas, dempty, str, float, int, randf, maxf, clampf, lerpf, sin, atan2,
  is_instance_valid,
} from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { Models } from '../../world/models.js';
import { CharacterRig } from './character_rig.js';

// Dhaba growth step 3 (6 Nov, docs/growth/plan.md): the building site shown
// while Game.build_job() runs, added by the Sim (its child; the scene reloads
// when the job ends). Per kind:
//  - "shack" (on the cart): bamboo scaffolds along the back and left walls,
//    bricks, sand, cement and a barrow on the empty tandoor slab, a mason
//    hammering at the back wall and a labourer carrying a basin of bricks
//    from the stack to him (behind table set 0, clear of every walk line).
//  - "dhaba" (in the shack): the shack's tin walls come down
//    (growth_shack_tin hidden) and brick walls rise on the same lines with
//    the timer (growth_wall_rising, 25 % -> 100 % of their height), scaffolds
//    behind them, materials in the empty kitchen annex, two masons and the
//    labourer.
//  - "renovation": the AC hall's plot east of the courtyard, the same set.
//  - "move": the KAAM CHALU HAI board by the door (the new dhaba is down the
//    highway, out of sight).
// Every piece stays outside the walk lines and obstacle rects (Layout3);
// nothing here touches the Sim's state. The site board stands on the front
// strip. Workers animate in _process: hammering (arm_r swing + a small body
// bob), carrying (a ping-pong walk with swinging legs, both arms up holding
// the basin).

const PIECES = {
  'shack': [
    ['growth_scaffold', new Vector3(2.2, 0.0, -0.55), 0.0], ['growth_scaffold', new Vector3(5.0, 0.0, -0.55), 0.0],
    ['growth_scaffold', new Vector3(-0.55, 0.0, 5.6), PI * 0.5], ['growth_bricks', new Vector3(6.3, 0.0, 2.7), 0.3],
    ['growth_sand', new Vector3(7.3, 0.0, 3.0), 0.0], ['growth_cement', new Vector3(6.2, 0.0, 1.1), -0.4],
    ['growth_barrow', new Vector3(5.6, 0.0, 3.25), 1.2], ['growth_ladder', new Vector3(3.6, 0.0, -0.35), 0.0],
    ['growth_site_board', new Vector3(7.6, 0.0, 9.7), 0.0],
  ],
  'dhaba': [
    ['growth_scaffold', new Vector3(2.0, 0.0, -0.9), 0.0], ['growth_scaffold', new Vector3(6.0, 0.0, -0.9), 0.0],
    ['growth_scaffold', new Vector3(-0.9, 0.0, 4.0), PI * 0.5], ['growth_bricks', new Vector3(10.1, 0.0, 1.0), 0.2],
    ['growth_bricks', new Vector3(11.2, 0.0, 1.2), -0.3], ['growth_sand', new Vector3(12.6, 0.0, 1.6), 0.0],
    ['growth_cement', new Vector3(11.6, 0.0, 2.7), 0.3], ['growth_barrow', new Vector3(13.4, 0.0, 3.0), 1.2],
    ['growth_ladder', new Vector3(4.0, 0.0, -0.55), 0.0], ['growth_site_board', new Vector3(7.6, 0.0, 9.7), 0.0],
  ],
  'renovation': [
    ['growth_scaffold', new Vector3(17.0, 0.0, 0.2), 0.0], ['growth_scaffold', new Vector3(20.0, 0.0, 0.2), 0.0],
    ['growth_bricks', new Vector3(16.6, 0.0, 6.5), 0.2], ['growth_bricks', new Vector3(17.8, 0.0, 6.7), -0.3],
    ['growth_sand', new Vector3(20.6, 0.0, 6.2), 0.0], ['growth_cement', new Vector3(19.4, 0.0, 6.9), 0.3],
    ['growth_barrow', new Vector3(18.6, 0.0, 4.6), 1.2], ['growth_site_board', new Vector3(18.6, 0.0, 8.2), 0.0],
  ],
  'move': [
    ['growth_site_board', new Vector3(7.6, 0.0, 9.7), 0.0],
  ],
};
/** Rising wall pieces (2 m each): [x, z, yaw]. */
const WALLS = {
  'dhaba': [[1.0, -0.16, 0.0], [3.0, -0.16, 0.0], [5.0, -0.16, 0.0], [7.0, -0.16, 0.0],
    [-0.16, 1.0, PI * 0.5], [-0.16, 3.0, PI * 0.5], [-0.16, 5.0, PI * 0.5], [-0.16, 7.0, PI * 0.5]],
  'renovation': [[16.4, 0.6, 0.0], [18.4, 0.6, 0.0], [20.4, 0.6, 0.0], [15.6, 2.4, PI * 0.5], [15.6, 4.4, PI * 0.5]],
};
/** Hammering masons: [position, yaw]. */
const MASONS = {
  'shack': [[new Vector3(4.4, 0.0, 0.35), PI]],
  'dhaba': [[new Vector3(3.0, 0.0, 0.45), PI], [new Vector3(0.45, 0.0, 6.0), -PI * 0.5]],
  'renovation': [[new Vector3(18.0, 0.0, 1.3), PI], [new Vector3(16.3, 0.0, 3.4), -PI * 0.5]],
};
/** The labourer's carry run: [from (the brick stack), to (the wall)]. */
const CARRY = {
  'shack': [new Vector3(6.4, 0.0, 2.1), new Vector3(5.45, 0.0, 0.3)],
  'dhaba': [new Vector3(10.0, 0.0, 1.9), new Vector3(12.4, 0.0, 0.6)],
  'renovation': [new Vector3(17.0, 0.0, 5.7), new Vector3(18.8, 0.0, 1.5)],
};
const WALL_START = 0.25;
const HAMMER_HZ = 1.6;
const WALK_SPEED = 0.75;
const PAUSE_S = 1.2;

export class ConstructionSite extends Node3D {
  static PIECES = PIECES;
  static WALLS = WALLS;
  static MASONS = MASONS;
  static CARRY = CARRY;
  static WALL_START = WALL_START;
  static HAMMER_HZ = HAMMER_HZ;
  static WALK_SPEED = WALK_SPEED;
  static PAUSE_S = PAUSE_S;

  kind = '';
  _walls = [];
  _masons = [];      // {root, arm, body, phase}
  _carrier = {};     // {root, legs: [l, r], a, b, t, dir, wait}
  _hidden = [];
  _t = 0.0;
  _poll = 0.0;

  /** Builds the site of `k` under `sim` (the world nodes live there). */
  setup(k, sim) {
    this.kind = k;
    this.name = 'ConstructionSite';
    if (this.kind === 'dhaba' || this.kind === 'renovation') {
      const tin = this.kind === 'dhaba' ? sim.get_node_or_null('growth_shack_tin') : null;
      if (tin instanceof Node3D) {
        tin.visible = false;
        this._hidden.append(tin);
      }
    }
    for (const p of dget(PIECES, this.kind, [])) {
      this._place(str(p[0]), p[1], float(p[2]));
    }
    for (const w of dget(WALLS, this.kind, [])) {
      const n = this._place('growth_wall_rising', new Vector3(float(w[0]), 0.0, float(w[1])), float(w[2]));
      if (n != null) {
        this._walls.append(n);
      }
    }
    for (const m of dget(MASONS, this.kind, [])) {
      const root = this._place('worker_mistri', m[0], float(m[1]));
      if (root != null) {
        this._masons.append({ 'root': root, 'arm': ConstructionSite._part(root, 'arm_r'), 'body': ConstructionSite._part(root, 'body'),
          'phase': randf() * TAU });
      }
    }
    if (dhas(CARRY, this.kind)) {
      const c = CARRY[this.kind];
      const root2 = this._place('worker_majdoorin', c[0], 0.0);
      if (root2 != null) {
        for (const an of ['arm_l', 'arm_r']) {
          const arm = ConstructionSite._part(root2, an);
          if (arm != null) {
            arm.set_indexed('rotation:z', an === 'arm_l' ? 2.55 : -2.55);
          }
        }
        this._carrier = { 'root': root2, 'legs': [ConstructionSite._part(root2, 'leg_l'), ConstructionSite._part(root2, 'leg_r')],
          'a': c[0], 'b': c[1], 't': 0.0, 'dir': 1, 'wait': 0.0 };
      }
    }
    this._update_walls();
  }

  _exit_tree() {
    for (const n of this._hidden) {
      if (is_instance_valid(n)) {
        n.visible = true;
      }
    }
  }

  _place(model, at, yaw) {
    if (!CharacterRig.model_exists(model)) {
      return null;
    }
    const n = Models.make(model);
    n.position = at;
    n.set_indexed('rotation:y', yaw);
    this.add_child(n);
    return n;
  }

  static _part(root, nm) {
    const f = root.find_child(nm, true, false);
    return f instanceof Node3D ? f : null;
  }

  _process(delta) {
    this._t += delta;
    for (const m of this._masons) {
      const arm = m['arm'];
      const ph = this._t * TAU * HAMMER_HZ + float(m['phase']);
      if (arm != null) {
        arm.set_indexed('rotation:x', -0.9 - 0.75 * maxf(0.0, sin(ph)));
      }
      const body = m['body'];
      if (body != null) {
        body.set_indexed('rotation:x', 0.08 * maxf(0.0, sin(ph)));
      }
    }
    this._tick_carrier(delta);
    this._poll += delta;
    if (this._poll >= 1.0) {
      this._poll = 0.0;
      this._update_walls();
    }
  }

  _tick_carrier(delta) {
    if (dempty(this._carrier)) {
      return;
    }
    const root = this._carrier['root'];
    if (float(this._carrier['wait']) > 0.0) {
      this._carrier['wait'] = float(this._carrier['wait']) - delta;
      return;
    }
    const a = this._carrier['a'];
    const b = this._carrier['b'];
    const length = maxf(0.1, a.distance_to(b));
    let t = float(this._carrier['t']) + float(this._carrier['dir']) * delta * WALK_SPEED / length;
    if (t >= 1.0 || t <= 0.0) {
      t = clampf(t, 0.0, 1.0);
      this._carrier['dir'] = -int(this._carrier['dir']);
      this._carrier['wait'] = PAUSE_S;
    }
    this._carrier['t'] = t;
    root.position = a.lerp(b, t);
    const dir = b.sub(a).mul(float(this._carrier['dir']));
    root.set_indexed('rotation:y', atan2(dir.x, dir.z));
    const swing = 0.5 * sin(this._t * TAU * 1.8);
    const legs = this._carrier['legs'];
    if (legs[0] != null) {
      legs[0].set_indexed('rotation:x', swing);
    }
    if (legs[1] != null) {
      legs[1].set_indexed('rotation:x', -swing);
    }
  }

  /** Walls rise with the construction's progress. */
  _update_walls() {
    const p = Game.has_method('build_job_progress') ? Game.build_job_progress() : 1.0;
    const h = lerpf(WALL_START, 1.0, p);
    for (const w of this._walls) {
      if (is_instance_valid(w)) {
        w.scale = new Vector3(1.0, h, 1.0);
      }
    }
  }
}
