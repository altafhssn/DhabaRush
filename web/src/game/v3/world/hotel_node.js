// Port of scripts/v3/world/hotel_node.gd @ c53206d+ (22 Dec 2026, Stage 4, Godot 4.7.2). Keep in step.
import { Node3D, Tween, OS, Vector3, fmt, print, dget, int, bool, float, str } from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { CharacterRig } from './character_rig.js';
import { StationNode } from './station_node.js';
import { Models } from '../../world/models.js';

/**
 * Year one, Stage 4 (22 Dec 2026): the highway hotel's rooms in the world.
 * On the rear terrace behind the rooftop signboard (content-10h X6.1): room i
 * stands at (ROOM_XS[i], ROOM_Y, ROOM_Z), its model `hotel_room_<look>`
 * (tools/blender/v3_hotel.py: 1 charpai on the roof, 2 cot under a tin roof,
 * 3 a room with a door). Only in the family layout on the first highway.
 * Follows Game.hotel_changed (re-checked every POLL_S s: the hotel's month
 * opens by the year); a room that is new or changes look pops in. While the
 * hotel can be seen (available or open) a tap on the terrace strip opens the
 * hotel card (tap id "hotel", UiRoot). Missing models (not built yet): no
 * rooms, the tap still works. No class_name (Sim loads it by path): setup(sim).
 */

const ROOM_XS = [2.0, 4.0, 6.0, 8.0];
/** The model for each look (1 to 3), written out so the web packer finds them. */
const LOOK_MODELS = ['hotel_room_1', 'hotel_room_2', 'hotel_room_3'];
const ROOM_Y = 2.82;
const ROOM_Z = -2.6;
const TAP_CENTRE = new Vector3(5.0, 2.82, -2.6);
const TAP_SIZE = new Vector3(8.2, 2.4, 1.6);
const POLL_S = 1.0;
const POP = 0.35;

export class HotelNode extends Node3D {
  static ROOM_XS = ROOM_XS;
  static LOOK_MODELS = LOOK_MODELS;
  static ROOM_Y = ROOM_Y;
  static ROOM_Z = ROOM_Z;
  static POLL_S = POLL_S;

  _rooms = [];
  _looks = [];
  _tap = null;
  _poll = 0.0;

  setup(_sim) {
    this.name = 'HotelRooms';
    for (let i = 0; i < ROOM_XS.length; i++) {
      this._rooms.push(null);
      this._looks.push(0);
    }
    if (Game.has_signal('hotel_changed')) {
      Game.hotel_changed.connect(this.cb('_refresh'));
    }
    this._refresh();
  }

  _process(delta) {
    this._poll -= delta;
    if (this._poll <= 0.0) {
      this._poll = POLL_S;
      this._refresh();
    }
  }

  _refresh() {
    const st = Game.has_method('hotel_state') ? Game.hotel_state() : {};
    const show = bool(dget(st, 'available', false)) || bool(dget(st, 'open', false));
    this._set_tap(show);
    const rv = dget(st, 'rooms', []);
    const rooms = Array.isArray(rv) && bool(dget(st, 'open', false)) ? rv : [];
    for (let i = 0; i < ROOM_XS.length; i++) {
      const want = i < rooms.length ? int(dget(rooms[i], 'look', 1)) : 0;
      if (want === int(this._looks[i])) {
        continue;
      }
      const first = int(this._looks[i]) === 0 && want > 0;
      this._looks[i] = want;
      if (this._rooms[i] != null) {
        this.remove_child(this._rooms[i]); // frees the name RoomN at once
        this._rooms[i].queue_free();
        this._rooms[i] = null;
      }
      const id = want >= 1 && want <= LOOK_MODELS.length ? str(LOOK_MODELS[want - 1]) : '';
      if (id === '' || !CharacterRig.model_exists(id)) {
        continue;
      }
      const m = Models.make(id);
      m.name = fmt('Room%d', i + 1);
      m.position = new Vector3(float(ROOM_XS[i]), ROOM_Y, ROOM_Z);
      this.add_child(m);
      this._rooms[i] = m;
      m.scale = new Vector3(1.0, 0.01, 1.0);
      const tw = m.create_tween();
      tw.tween_property(m, 'scale', Vector3.ONE, POP).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
      if (OS.is_debug_build()) {
        print(fmt('[world] hotel room %d look %d%s', i + 1, want, first ? ' (new)' : ''));
      }
    }
  }

  _set_tap(on) {
    if (on && this._tap == null) {
      this._tap = StationNode.make_tap_area(TAP_SIZE, 'hotel');
      this._tap.position = TAP_CENTRE;
      this.add_child(this._tap);
    } else if (!on && this._tap != null) {
      this._tap.queue_free();
      this._tap = null;
    }
  }
}

export default HotelNode;
