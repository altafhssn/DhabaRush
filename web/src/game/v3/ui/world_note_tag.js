// Port of scripts/v3/ui/world_note_tag.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, GObject, Vector2, Vector3, Rect2, Color, HORIZONTAL_ALIGNMENT_LEFT, str, int, bool, fmt, maxf, minf, clampf,
  absf, ceilf, dget, print, is_instance_valid, callable_valid,
} from '../../../gd/index.js';
import { Game, Refs } from '../../autoload.js';
import { UiWorldTag } from './ui_world_tag.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { Layout3 } from '../world/layout3.js';
import { StationNode } from '../world/station_node.js';

// Core and feel (W2-ROOT, build plan C3.5 / C6.2 / C2.7): small, non-blocking
// note tags in the world. UiRoot loads this script by path (no class_name)
// and puts one per counter plus one at the gate on its bubble layer.
//  - mode "counter": "NEW: {dish}" over the counter from a dish unlock's
//    showcase (Game.showcase_left(id) > 0, the next 8 tickets are the new
//    dish) until its showcase plates are served (C3.5: the tag keeps the
//    plates still out when the 8th ticket is rolled and stays up until each
//    is SERVED, at most NEW_HOLD_MAX_S), else "AAJ KA SPECIAL" over the
//    special's counter for the rest of the session once UiRoot announced it
//    (special_fn).
//    W2-FIX-ui: a counter tag stays clear of the HUD: below the task strip
//    (clamp_y, clamp_top = the live strip bottom + STRIP_GAP while its tip is
//    on screen) and beside the readout and the BARAAT button (Hud.meter() /
//    Hud.event_button(), by name); its pointer stays on the counter.
//  - mode "gate": next to the seats board at the gate (Layout3.GATE_BOARD),
//    the drive-past line ("A lorry drove past: seats full", bus, car, auto,
//    baraat) for FLASH_S s on Sim.vehicle_drove_past (the same text the
//    readout's caption flashes).
// Ghost-dark body with a marigold border and a pointer, like the NEW ON THE
// MENU pop (MenuPop); the gate tag has a red border (seats full). Shown only
// while allowed_fn says yes (UiRoot: free play, no panel or popup open).
// Debug prints: "[ui] note tag <station>: <text>" when a counter tag's text
// changes, "[ui] gate tag: <text>" on a flash.

const BODY_H = 38.0;
const PTR = 9.0;
const PAD_X = 16.0;
const FONT_PX = 18;
const BORDER = 3.0;
const RADIUS = 12.0;
/** Seconds the gate tag shows a drive-past line. */
const FLASH_S = 3.0;
/** Height of the counter tag's tip over Layout3.station_pos (above the
 *  counter's props and the NEW ON THE MENU pop's tip at 1.3 m). */
const COUNTER_Y = 2.35;
/** Tip of the gate tag: above the seats board (board top ~1.3 m), a little
 *  inward so it clears the HUD's bottom buttons. */
const GATE_OFFSET = new Vector3(-0.35, 1.55, 0.0);
const SPECIAL_COL = new Color(1.0, 0.86, 0.5);
/** Gap (px) under the HUD task strip and around the HUD readout / BARAAT
 *  button that a counter tag keeps clear. */
const STRIP_GAP = 6.0;
const HUD_GAP = 4.0;
/** The NEW tag waits at most this long for the showcase plates still out. */
const NEW_HOLD_MAX_S = 120.0;
/** msgids of build plan 5.1 (road_line), by Sim.vehicle_drove_past kind. */
const PASS_TEXT = {
  'lorry': 'A lorry drove past: seats full',
  'bus': 'A bus drove past: seats full',
  'car': 'A car drove past: seats full',
  'auto': 'An auto drove past: seats full',
  'baraat': 'The baraat drove past: seats full',
};

export class WorldNoteTag extends UiWorldTag {
  static BODY_H = BODY_H;
  static PTR = PTR;
  static PAD_X = PAD_X;
  static FONT_PX = FONT_PX;
  static BORDER = BORDER;
  static RADIUS = RADIUS;
  static FLASH_S = FLASH_S;
  static COUNTER_Y = COUNTER_Y;
  static GATE_OFFSET = GATE_OFFSET;
  static SPECIAL_COL = SPECIAL_COL;
  static STRIP_GAP = STRIP_GAP;
  static HUD_GAP = HUD_GAP;
  static NEW_HOLD_MAX_S = NEW_HOLD_MAX_S;
  static PASS_TEXT = PASS_TEXT;

  /** "counter" | "gate". */
  mode = 'counter';
  station_id = '';
  /** () -> bool (UiRoot): may the tag show now. */
  allowed_fn = null;
  /** () -> String (UiRoot): the special announced this session ("" = none). */
  special_fn = null;
  /** () -> String (UiRoot): the counter under the NEW ON THE MENU / AAJ KA
   *  SPECIAL card on show ("" = none); that counter's tag waits for it. */
  busy_fn = null;

  _text = '';
  _kind = '';
  _w = 120.0;
  _flash_left = 0.0;
  _flash_text = '';
  _sim = null;
  _logged = '';
  /** C3.5: the counter's showcase dish ("" = none), kept after its last ticket
   *  was rolled while those plates are still out (_new_plates: the
   *  StationNode.Ticket refs not yet served). */
  _new_dish = '';
  _new_plates = [];
  _new_snap = false;
  _new_hold = 0.0;
  /** Card-local x of the pointer (the projected counter); < 0 = the centre. */
  _ptr_x = -1.0;

  _setup() {
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.tappable = false;
    this.clamp_x = true;
    this.anchor_frac = new Vector2(0.5, 1.0);
    this.tag_size = new Vector2(this._w, BODY_H + PTR);
    if (this.mode === 'gate') {
      this.world_point = Layout3.GATE_BOARD.add(GATE_OFFSET);
    } else {
      this.world_point = Layout3.station_pos(this.station_id).add(new Vector3(0.0, COUNTER_Y, 0.0));
      this.bob_px = 2.0;
      this.bob_hz = 0.7;
    }
  }

  /** Gate mode: shows `text` (a msgid) for FLASH_S s (a new drive-past restarts it). */
  flash(text) {
    this._flash_text = text;
    this._flash_left = FLASH_S;
    print(fmt('[ui] gate tag: %s', text));
    this.poll_now();
  }

  /** The drive-past line of a Sim.vehicle_drove_past kind. */
  static pass_text(kind) {
    return str(dget(PASS_TEXT, kind, PASS_TEXT['lorry']));
  }

  _process(delta) {
    if (this.mode === 'gate') {
      this._connect_sim();
      if (this._flash_left > 0.0) {
        this._flash_left -= delta;
        if (this._flash_left <= 0.0) {
          this.poll_now();
        }
      }
    } else {
      this._track_showcase(delta);
      this.clamp_top = this._strip_bottom();
    }
    super._process(delta);
  }

  /** Counter mode: the base placement, but kept below the task strip (only
   *  while the counter itself projects on screen, so an off-screen counter's
   *  tag stays off screen) and beside the readout / BARAAT button; the pointer
   *  follows the counter. */
  _follow() {
    if (this.mode !== 'counter') {
      super._follow();
      return;
    }
    const cam = this.get_viewport().get_camera_3d();
    const vs = this.get_viewport().get_visible_rect().size;
    let tip = new Vector2(-1.0, -1.0);
    if (cam != null && !cam.is_position_behind(this.world_point)) {
      tip = cam.unproject_position(this.world_point);
    }
    this.clamp_y = tip.y > 0.0 && tip.y < vs.y && this.clamp_top > 0.0;
    super._follow();
    if (this.position.x <= -1000.0) {
      return;
    }
    this._avoid_hud(vs);
    const s = maxf(0.01, this.scale.x);
    const pivot = this.pivot_offset;
    let px = pivot.x + (tip.x - this.position.x - pivot.x) / s;
    px = clampf(px, RADIUS + PTR, maxf(RADIUS + PTR, this._w - RADIUS - PTR));
    if (absf(px - this._ptr_x) > 0.5) {
      this._ptr_x = px;
      this.queue_redraw();
    }
  }

  /** The bottom of the HUD task strip (screen px) + STRIP_GAP while it shows,
   *  else 0 (no clamp). Read from the live HUD (follows _task_y and the safe
   *  area), never a constant. */
  _strip_bottom() {
    const hv = Refs.hud;
    if (!is_instance_valid(hv)) {
      return 0.0;
    }
    const tb = hv.get('task_bar');
    if (tb instanceof Control && is_instance_valid(tb) && tb.is_visible_in_tree()) {
      return tb.get_global_rect().end.y + STRIP_GAP;
    }
    return 0.0;
  }

  /** Slides the tag right of the HUD readout and the BARAAT button when its
   *  drawn rect would sit under one (the HUD is drawn above this layer).
   *  Hud.meter() / Hud.event_button() are reached by name (W2-HUD; rule 5). */
  _avoid_hud(vs) {
    const hv = Refs.hud;
    if (!is_instance_valid(hv)) {
      return;
    }
    const h = hv;
    for (const m of ['meter', 'event_button']) {
      if (!h.has_method(m)) {
        continue;
      }
      const cv = h.call(m);  // lint-ok: callable-call (GObject.call by name)
      if (!(cv instanceof Control) || !is_instance_valid(cv)) {
        continue;
      }
      const c = cv;
      if (!c.is_visible_in_tree() || c.modulate.a <= 0.01) {
        continue;
      }
      const hr = c.get_global_rect().grow(HUD_GAP);
      const s = this.scale.x;
      const r = new Rect2(this.position.add(this.pivot_offset.mul(1.0 - s)), this.tag_size.mul(s));
      if (!r.intersects(hr)) {
        continue;
      }
      const room = vs.x - this.clamp_margin - r.end.x;
      this.position = this.position.with_x(this.position.x + minf(hr.end.x - r.position.x, maxf(room, 0.0)));
    }
  }

  /** C3.5: follows the counter's showcase. While it runs the dish is kept; on
   *  the frame its last ticket was rolled (Game.showcase_dish() turns "") the
   *  counter's tickets of that dish not yet served are kept, and the tag stays
   *  until every one is SERVED (or cancelled, or its traveller is gone), at
   *  most NEW_HOLD_MAX_S. */
  _track_showcase(delta) {
    if (this.station_id === '') {
      return;
    }
    const sc = Game.showcase_dish(this.station_id);
    if (sc !== '') {
      this._new_dish = sc;
      this._new_snap = false;
      this._new_plates = [];
      this._new_hold = 0.0;
      return;
    }
    if (this._new_dish === '') {
      return;
    }
    if (!this._new_snap) {
      this._new_snap = true;
      this._new_plates = this._plates_out(this._new_dish);
    }
    this._new_hold += delta;
    const out = [];
    for (const tk of this._new_plates) {
      if (WorldNoteTag._plate_out(tk)) {
        out.append(tk);
      }
    }
    this._new_plates = out;
    if (this._new_plates.is_empty() || this._new_hold >= NEW_HOLD_MAX_S) {
      this._new_dish = '';
      this._new_plates = [];
      this._new_snap = false;
      this.poll_now();
    }
  }

  /** The counter's tickets of `dish` still out (ordered, not yet served). */
  _plates_out(dish) {
    const res = [];
    const sv = Refs.sim;
    if (!is_instance_valid(sv)) {
      return res;
    }
    const tv = sv.get('travellers');
    if (!Array.isArray(tv)) {
      return res;
    }
    for (const t of tv) {
      if (!is_instance_valid(t)) {
        continue;
      }
      const tks = t.get('tickets');
      if (!Array.isArray(tks)) {
        continue;
      }
      for (const tk of tks) {
        if (tk instanceof GObject && str(tk.get('station_id')) === this.station_id &&
            str(tk.get('dish_id')) === dish && WorldNoteTag._plate_out(tk)) {
          res.append(tk);
        }
      }
    }
    return res;
  }

  static _plate_out(tk) {
    if (!(tk instanceof GObject)) {
      return false;
    }
    const o = tk;
    const tr_v = o.get('traveller');
    return int(o.get('state')) < StationNode.TK.SERVED && is_instance_valid(tr_v);
  }

  /** Follows the current Sim (a new one after a promotion's scene reload). */
  _connect_sim() {
    const sv = Refs.sim;
    if (!is_instance_valid(sv) || !(sv instanceof GObject)) {
      return;
    }
    const s = sv;
    if (s === this._sim) {
      return;
    }
    this._sim = s;
    if (s.has_signal('vehicle_drove_past') && !s.is_connected('vehicle_drove_past', this.cb('_on_drove_past'))) {
      s.connect('vehicle_drove_past', this.cb('_on_drove_past'));
    }
  }

  _on_drove_past(kind, _riders) {
    if (!Game.is_tutorial_done()) {
      return;
    }
    this.flash(WorldNoteTag.pass_text(kind));
  }

  _want() {
    if (callable_valid(this.allowed_fn) && !bool(this.allowed_fn())) {
      return false;
    }
    if (this.mode === 'gate') {
      return this._flash_left > 0.0 && this._flash_text !== '';
    }
    if (callable_valid(this.busy_fn) && str(this.busy_fn()) === this.station_id) {
      return false;
    }
    return this._counter_kind() !== '';
  }

  /** "new" (a dish unlock's showcase), "special" (the announced special's
   *  counter) or "". */
  _counter_kind() {
    if (this.station_id === '' || !Game.is_built(this.station_id)) {
      return '';
    }
    const sp = callable_valid(this.special_fn) ? str(this.special_fn()) : '';
    if (this._new_dish !== '' && this._new_dish !== sp) {
      return 'new';
    }
    if (sp !== '' && sp.get_slice('.', 0) === this.station_id && Game.special_dish() === sp) {
      return 'special';
    }
    return '';
  }

  _update_content() {
    let txt = '';
    let kind = this.mode;
    if (this.mode === 'gate') {
      txt = UiKit.t(this._flash_text);
    } else {
      kind = this._counter_kind();
      if (kind === 'new') {
        txt = UiKit.t('NEW: {dish}').replaceAll('{dish}', UiKit.dish_title(this.station_id, this._new_dish));
      } else if (kind === 'special') {
        txt = UiKit.t('AAJ KA SPECIAL');
      }
    }
    if (txt === this._text && kind === this._kind) {
      return;
    }
    this._text = txt;
    this._kind = kind;
    const f = UiKit.font_bold();
    const tw = f != null ? f.get_string_size(this._text, HORIZONTAL_ALIGNMENT_LEFT, -1, FONT_PX).x : 100.0;
    this._w = ceilf(tw + PAD_X * 2.0);
    this.tag_size = new Vector2(this._w, BODY_H + PTR);
    if (this.mode !== 'gate' && this._text !== '' && this._text !== this._logged) {
      this._logged = this._text;
      print(fmt('[ui] note tag %s: %s', this.station_id, this._text));
    }
    this.queue_redraw();
  }

  _relocalize() {
    this._text = '';
    this._kind = '';
    this._logged = '';
  }

  _draw() {
    if (this._text === '') {
      return;
    }
    const body = new Rect2(Vector2.ZERO, new Vector2(this._w, BODY_H));
    const edge = this.mode === 'gate' ? UiKit.BAD : UiKit.MARIGOLD;
    UiIcon.fill(this, UiIcon.rrect_pts(body, RADIUS), edge);
    UiIcon.fill(this, UiIcon.rrect_pts(body.grow(-BORDER), RADIUS - BORDER), UiKit.GHOST_BG);
    let px = this._w * 0.5;
    if (this.mode === 'counter' && this._ptr_x >= 0.0 && this._w - RADIUS - PTR > RADIUS + PTR) {
      px = clampf(this._ptr_x, RADIUS + PTR, this._w - RADIUS - PTR);
    }
    const pts = [new Vector2(px - PTR, BODY_H - 1.0), new Vector2(px + PTR, BODY_H - 1.0),
      new Vector2(px, BODY_H + PTR)];
    UiIcon.fill(this, pts, edge);
    const f = UiKit.font_bold();
    if (f == null) {
      return;
    }
    const col = this._kind === 'special' ? SPECIAL_COL : Color.WHITE;
    const base_y = BODY_H * 0.5 + (f.get_ascent(FONT_PX) - f.get_descent(FONT_PX)) * 0.5;
    this.draw_string(f, new Vector2(PAD_X, base_y), this._text, HORIZONTAL_ALIGNMENT_LEFT, this._w - PAD_X * 2.0 + 2.0, FONT_PX, col);
  }
}
export default WorldNoteTag;
