// Port of scripts/v3/world/gate_board.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node, Node3D, Label3D, MeshInstance3D, BoxMesh, StandardMaterial3D, GeometryInstance3D, ResourceLoader, Basis,
  Vector2, Vector3, Color, HORIZONTAL_ALIGNMENT_LEFT, load, is_instance_valid, fmt, int, maxi, minf,
} from '../../../gd/index.js';
import { Layout3 } from './layout3.js';
import { Models } from '../../world/models.js';

/**
 * Core-and-feel C2.2: the SEATS board at the gate (a world object, not
 * tappable). W1-ART1's `seats_board` glb (a 1.0 x 0.6 m chalk board on a
 * short post, tilted back 25 deg, faces +Z; nodes `board`, `full_plate` and
 * the empty `text_socket` at the face centre) stands at Layout3.GATE_BOARD on
 * the low front-wall cap right of the door, yawed 45 deg to face the camera.
 * Label3Ds on the socket: a small bilingual "SEATS · सीटें" line and, biggest,
 * the live count "{in use}/{total}" (glyphs >= 0.25 m tall: ~24 px at the
 * home zoom). When every seat is taken the red `full_plate` shows over the
 * number area with "FULL · भरा" in white (colour plus a word). Refreshed every
 * REFRESH_S s from sim.seats_in_use() / sim.seats_total(). Board text is
 * fixed bilingual art (build plan 5.5): never auto-translated.
 * Without the glb a code board of the same size stands in (same node names).
 *
 * W2-WORLD adds it to the Sim: `load("res://scripts/v3/world/gate_board.gd")
 * .new()`, add_child, then setup(sim). No class_name (build plan 2.3).
 */

const REFRESH_S = 0.25;
const FONT_PATH = 'res://ui/main_font.tres';
/** Board face (m) and the tilt baked in the model (top leans away from the road). */
const BOARD_SIZE = new Vector2(1.0, 0.6);
const TILT = 0.4363323;   // 25 deg
/** Fallback board: post height under the board's bottom edge. */
const POST_H = 0.12;
const FONT_SIZE = 128;
/** Cap height / em of the project font (Baloo 2; = Main3.SIGN_CAP_EM). */
const CAP_EM = 0.68;
/** Big number: cap height (m) and the widest it may get (m) on the 1.0 m face. */
const NUMBER_CAP = 0.27;
const NUMBER_MAX_W = 0.9;
const NUMBER_Y = -0.07;
/** Small "SEATS · सीटें" line over it. */
const LABEL_TEXT = 'SEATS · सीटें';
const LABEL_CAP = 0.07;
const LABEL_MAX_W = 0.86;
const LABEL_Y = 0.2;
/** Full: white words on the red plate (over the number area). */
const FULL_TEXT = 'FULL · भरा';
const FULL_CAP = 0.16;
const FULL_MAX_W = 0.86;
/** Lift off the face (no z-fighting). */
const TEXT_DZ = 0.012;
const CHALK = new Color(0.98, 0.96, 0.86);
const CHALK_OUTLINE = new Color(0.08, 0.16, 0.1);
const LABEL_COL = new Color(1.0, 0.84, 0.3);
const FULL_COL = new Color(1.0, 1.0, 1.0);
const FULL_OUTLINE = new Color(0.45, 0.04, 0.04);
const BOARD_GREEN = new Color(0.11, 0.3, 0.2);
const FRAME_WOOD = new Color(0.5, 0.32, 0.17);
const PLATE_RED = new Color(0.82, 0.12, 0.1);

export class GateBoard extends Node3D {
  static REFRESH_S = REFRESH_S;
  static FONT_PATH = FONT_PATH;
  static get BOARD_SIZE() { return BOARD_SIZE.copy(); }
  static TILT = TILT;
  static POST_H = POST_H;
  static FONT_SIZE = FONT_SIZE;
  static CAP_EM = CAP_EM;
  static NUMBER_CAP = NUMBER_CAP;
  static NUMBER_MAX_W = NUMBER_MAX_W;
  static NUMBER_Y = NUMBER_Y;
  static LABEL_TEXT = LABEL_TEXT;
  static LABEL_CAP = LABEL_CAP;
  static LABEL_MAX_W = LABEL_MAX_W;
  static LABEL_Y = LABEL_Y;
  static FULL_TEXT = FULL_TEXT;
  static FULL_CAP = FULL_CAP;
  static FULL_MAX_W = FULL_MAX_W;
  static TEXT_DZ = TEXT_DZ;
  static get CHALK() { return CHALK.copy(); }
  static get CHALK_OUTLINE() { return CHALK_OUTLINE.copy(); }
  static get LABEL_COL() { return LABEL_COL.copy(); }
  static get FULL_COL() { return FULL_COL.copy(); }
  static get FULL_OUTLINE() { return FULL_OUTLINE.copy(); }
  static get BOARD_GREEN() { return BOARD_GREEN.copy(); }
  static get FRAME_WOOD() { return FRAME_WOOD.copy(); }
  static get PLATE_RED() { return PLATE_RED.copy(); }

  _sim = null;
  _model = null;
  _socket = null;
  _full_plate = null;
  _label = null;
  _number = null;
  _full = null;
  _font = null;
  _t = 0.0;
  _used = -1;
  _total = -1;
  _is_full = false;


  setup(sim) {
    this._sim = sim;
    this.name = 'GateBoard';
    this.position = Layout3.GATE_BOARD;
    this.set_indexed('rotation:y', Layout3.GATE_BOARD_YAW);
    if (ResourceLoader.exists(FONT_PATH)) {
      this._font = load(FONT_PATH);
    }
    if (ResourceLoader.exists(Models.DIR + 'seats_board.glb')) {
      this._model = Models.make('seats_board');
    } else {
      this._model = this._make_fallback();
    }
    this._model.name = 'SeatsBoard';
    this.add_child(this._model);
    GateBoard._no_shadows(this._model);
    this._full_plate = this._model.find_child('full_plate', true, false);
    if (this._full_plate != null) {
      this._full_plate.visible = false;
    }
    let sock = this._model.find_child('text_socket', true, false);
    if (sock == null) {
      sock = new Node3D();
      sock.name = 'text_socket';
      sock.position = new Vector3(0.0, POST_H + BOARD_SIZE.y * 0.5 * Math.cos(TILT), -BOARD_SIZE.y * 0.5 * Math.sin(TILT));
      this._model.add_child(sock);
    }
    this._socket = sock;
    // The text lies on the tilted face: if the socket carries no tilt of its
    // own (an empty exported upright), tilt a child frame back by TILT.
    const up = this._model.transform.basis.inverse().mul(this._socket_basis_in_model()).y.normalized();
    if (up.dot(Vector3.UP) > 0.99) {
      const tilt = new Node3D();
      tilt.name = 'TextFrame';
      tilt.set_indexed('rotation:x', -TILT);
      this._socket.add_child(tilt);
      this._socket = tilt;
    }
    this._label = this._make_label('Label', LABEL_TEXT, LABEL_CAP, LABEL_MAX_W, LABEL_Y, LABEL_COL, CHALK_OUTLINE);
    this._number = this._make_label('Number', '0/0', NUMBER_CAP, NUMBER_MAX_W, NUMBER_Y, CHALK, CHALK_OUTLINE);
    this._full = this._make_label('Full', FULL_TEXT, FULL_CAP, FULL_MAX_W, NUMBER_Y, FULL_COL, FULL_OUTLINE);
    this._full.visible = false;
    this._refresh(true);
  }


  /** The text the board shows now: "6/8", or "FULL · भरा" while every seat is taken. */
  board_text() {
    return this._is_full ? FULL_TEXT : (fmt('%d/%d', maxi(this._used, 0), maxi(this._total, 0)));
  }


  is_full() {
    return this._is_full;
  }


  /** The big number's Label3D (the glyph-height check projects it). */
  number_label() {
    return this._number;
  }


  /** World height (m) of a capital / digit of the big number. */
  number_cap_m() {
    if (this._number == null) {
      return 0.0;
    }
    return CAP_EM * this._number.font_size * this._number.pixel_size;
  }


  _process(delta) {
    this._t += delta;
    if (this._t < REFRESH_S) {
      return;
    }
    this._t = 0.0;
    this._refresh(false);
  }


  _refresh(force) {
    if (this._sim == null || !is_instance_valid(this._sim)) {
      return;
    }
    const used = this._sim.has_method('seats_in_use') ? int(this._sim.call('seats_in_use')) : 0;
    const total = this._sim.has_method('seats_total') ? int(this._sim.call('seats_total')) : 0;
    if (!force && used === this._used && total === this._total) {
      return;
    }
    this._used = used;
    this._total = total;
    this._is_full = total > 0 && used >= total;
    if (this._number != null) {
      this._number.text = fmt('%d/%d', used, total);
      this._fit(this._number, NUMBER_CAP, NUMBER_MAX_W);
      this._number.visible = !this._is_full;
    }
    if (this._full != null) {
      this._full.visible = this._is_full;
    }
    if (this._full_plate != null) {
      this._full_plate.visible = this._is_full;
    }
  }


  _socket_basis_in_model() {
    let b = Basis.IDENTITY;
    let n = this._socket;
    while (n != null && n !== this) {
      if (n instanceof Node3D) {
        b = n.transform.basis.mul(b);
      }
      n = n.get_parent();
    }
    return b;
  }


  _make_label(n, text, cap, max_w, y, col, outline) {
    const l = new Label3D();
    l.name = n;
    // Fixed bilingual board art (build plan 5.5): never translated.
    l.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    l.text = text;
    if (this._font != null) {
      l.font = this._font;
    }
    l.font_size = FONT_SIZE;
    l.outline_size = 14;
    l.modulate = col;
    l.outline_modulate = outline;
    l.shaded = false;
    l.double_sided = false;
    l.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    l.position = new Vector3(0.0, y, TEXT_DZ);
    this._fit(l, cap, max_w);
    this._socket.add_child(l);
    return l;
  }


  /** Cap height `cap` (m), shrunk so the text stays within `max_w` (m). */
  _fit(l, cap, max_w) {
    let px = cap / (CAP_EM * FONT_SIZE);
    if (this._font != null) {
      const w = this._font.get_string_size(l.text, HORIZONTAL_ALIGNMENT_LEFT, -1, FONT_SIZE).x;
      if (w > 0.0) {
        px = minf(px, max_w / w);
      }
    }
    l.pixel_size = px;
  }


  /** A code board of the glb's size and node names (no glb yet): post, frame,
   *  chalk face tilted back TILT, a hidden red full_plate and the text_socket. */
  _make_fallback() {
    const root = new Node3D();
    const post = this._box(new Vector3(0.08, POST_H + 0.1, 0.08), FRAME_WOOD);
    post.position = new Vector3(0.0, (POST_H + 0.1) * 0.5, 0.0);
    root.add_child(post);
    const face = new Node3D();
    face.name = 'board';
    face.position = new Vector3(0.0, POST_H, 0.0);
    face.set_indexed('rotation:x', -TILT);
    root.add_child(face);
    const frame = this._box(new Vector3(BOARD_SIZE.x + 0.06, BOARD_SIZE.y + 0.06, 0.04), FRAME_WOOD);
    frame.position = new Vector3(0.0, BOARD_SIZE.y * 0.5, -0.025);
    face.add_child(frame);
    const chalk = this._box(new Vector3(BOARD_SIZE.x, BOARD_SIZE.y, 0.02), BOARD_GREEN);
    chalk.position = new Vector3(0.0, BOARD_SIZE.y * 0.5, 0.0);
    face.add_child(chalk);
    const plate = this._box(new Vector3(BOARD_SIZE.x - 0.08, 0.34, 0.01), PLATE_RED);
    plate.name = 'full_plate';
    plate.position = new Vector3(0.0, BOARD_SIZE.y * 0.5 + NUMBER_Y, 0.012);
    plate.visible = false;
    face.add_child(plate);
    const sock = new Node3D();
    sock.name = 'text_socket';
    sock.position = new Vector3(0.0, BOARD_SIZE.y * 0.5, 0.0);
    face.add_child(sock);
    return root;
  }


  _box(size, col) {
    const mi = new MeshInstance3D();
    const bm = new BoxMesh();
    bm.size = size;
    const m = new StandardMaterial3D();
    m.albedo_color = col;
    bm.material = m;
    mi.mesh = bm;
    return mi;
  }


  static _no_shadows(n) {
    if (n instanceof GeometryInstance3D) {
      n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    }
    for (const c of n.get_children()) {
      GateBoard._no_shadows(c);
    }
  }
}

export default GateBoard;
