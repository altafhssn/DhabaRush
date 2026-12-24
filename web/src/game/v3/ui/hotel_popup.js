// Port of scripts/v3/ui/hotel_popup.gd @ c53206d+ (22 Dec 2026, Stage 4, Godot 4.7.2). Keep in step.
//
// Year one, Stage 4 (22 Dec 2026): the HIGHWAY HOTEL card. UiRoot creates it
// on the popup layer and opens it with open_hotel() as popup "hotel" (from
// the month card's HOTEL button on a hotel / rooms goal, and from a tap on
// the hotel in the world). (No class_name: UiRoot preloads it.)
//  - Closed hotel: what it is, why it is locked (needs the Family Dhaba /
//    opens in NOVEMBER) or OPEN with its price (Game.hotel_buy_open()).
//  - Open hotel: tonight's guests and the dawn pay, one line per room (its
//    look, level, UPGRADE with its price, Game.hotel_buy_level(i)) and ADD
//    ROOM (Game.hotel_buy_room()) while the month allows more rooms.
// Signals: close_pressed (X), bought(what).
import {
  Control, Panel, Node, Vector2, Color, OS, TextServer, HORIZONTAL_ALIGNMENT_CENTER, HORIZONTAL_ALIGNMENT_LEFT,
  print, fmt, str, int, float, bool, dget, is_dict, mini, minf, clampi, snappedf,
} from '../../../gd/index.js';
import { Sfx } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiButton } from './ui_button.js';
import { Fmt } from '../core/fmt.js';

const DESIGN = new Vector2(600, 900);
const HEAD_H = 92.0;
const PAD = 26.0;
const ROW_H = 96.0;
const LOOKS = ['CHARPAI ON THE ROOF', 'COT UNDER A TIN ROOF', 'ROOM WITH A FAN'];

export class HotelPopup extends Control {
  static DESIGN = DESIGN;
  static HEAD_H = HEAD_H;
  static PAD = PAD;
  static ROW_H = ROW_H;
  static LOOKS = LOOKS;

  close_button = null;
  open_button = null;
  room_button = null;
  level_buttons = [];

  _body = null;
  _text = null;
  _status = null;
  _rows_root = null;
  _rows = [];
  _sig = '';

  constructor() {
    super();
    this.add_signals('close_pressed');
    this.add_signals('bought'); // (what: String)
    this.visible = false;
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    UiKit.gconnect('hotel_changed', this.cb('_on_changed'));
    UiKit.gconnect('cash_changed', this.cb('_on_changed'));
    this._layout();
  }

  open() {
    this._sig = '';
    this.refresh();
    UiKit.kill_fade(this);
    this.visible = true;
    this.modulate = this.modulate.with_a(1.0);
    if (OS.is_debug_build()) {
      const st = this._state();
      print(fmt('[ui] hotel card: open %s, rooms %d', str(dget(st, 'open', false)), (dget(st, 'rooms', []) || []).length));
    }
  }

  close() {
    if (this.visible) {
      UiKit.fade(this, 0.0, 0.1);
    }
  }

  is_open() {
    return this.visible && this.modulate.a > 0.0;
  }

  _state() {
    const v = UiKit.gcall('hotel_state', [], {});
    return is_dict(v) ? v : {};
  }

  _build() {
    this._body = new Control();
    this._body.mouse_filter = Control.MOUSE_FILTER_STOP;
    this._body.size = DESIGN;
    this.add_child(this._body);
    const card = UiKit.panel(UiKit.PAPER, 26.0, 4, UiKit.MAROON);
    this._body.add_child(card);
    UiKit.place(card, Vector2.ZERO, DESIGN);
    const head = new Panel();
    head.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    const hsb = UiKit.box(UiKit.MAROON, 0.0);
    hsb.corner_radius_top_left = 26;
    hsb.corner_radius_top_right = 26;
    hsb.border_width_bottom = 5;
    hsb.border_color = UiKit.MARIGOLD;
    head.add_theme_stylebox_override('panel', hsb);
    this._body.add_child(head);
    UiKit.place(head, Vector2.ZERO, new Vector2(DESIGN.x, HEAD_H));
    UiKit.label_in(head, 'HIGHWAY HOTEL', new Vector2(0, 12), new Vector2(DESIGN.x, 64), 32, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK);
    this.close_button = UiKit.close_button(52.0);
    this.close_button.position = new Vector2(DESIGN.x - 68.0, (HEAD_H - 52.0) * 0.5);
    this.close_button.tapped.connect(this.cb('_on_close'));
    head.add_child(this.close_button);
    this._text = UiKit.label_in(this._body, '', new Vector2(PAD, HEAD_H + 16.0), new Vector2(DESIGN.x - PAD * 2.0, 84), 22, UiKit.INK,
      HORIZONTAL_ALIGNMENT_CENTER, 0, UiKit.INK, 'body');
    this._text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
    this._status = UiKit.label_in(this._body, '', new Vector2(PAD, HEAD_H + 104.0), new Vector2(DESIGN.x - PAD * 2.0, 60), 24, UiKit.MAROON,
      HORIZONTAL_ALIGNMENT_CENTER);
    this._status.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this._status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
    this._rows_root = new Control();
    this._rows_root.name = 'Rooms';
    this._rows_root.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._body.add_child(this._rows_root);
    UiKit.place(this._rows_root, Vector2.ZERO, DESIGN);
    this.open_button = new UiButton('OPEN THE HOTEL', UiKit.SAFFRON, new Vector2(420, 96));
    this.open_button.name = 'HotelOpen';
    this.open_button.set_font_sizes(26);
    this.open_button.big_ring = true;
    this.open_button.position = new Vector2((DESIGN.x - 420.0) * 0.5, DESIGN.y - 96.0 - 40.0);
    this.open_button.tapped.connect(this.cb('_on_open'));
    this._body.add_child(this.open_button);
    this.room_button = new UiButton('ADD A ROOM', UiKit.TEAL, new Vector2(420, 90));
    this.room_button.name = 'HotelRoom';
    this.room_button.set_font_sizes(24);
    this.room_button.position = new Vector2((DESIGN.x - 420.0) * 0.5, DESIGN.y - 90.0 - 40.0);
    this.room_button.tapped.connect(this.cb('_on_room'));
    this._body.add_child(this.room_button);
  }

  _build_rows(n) {
    for (const r of this._rows) {
      r['panel'].queue_free();
    }
    this._rows = [];
    this.level_buttons = [];
    const w = DESIGN.x - PAD * 2.0;
    for (let i = 0; i < n; i++) {
      const p = UiKit.panel(UiKit.CARD, 16.0, 3, UiKit.CARD.darkened(0.16));
      p.name = fmt('Room%d', i + 1);
      p.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      this._rows_root.add_child(p);
      UiKit.place(p, new Vector2(PAD, HEAD_H + 176.0 + float(i) * (ROW_H + 12.0)), new Vector2(w, ROW_H));
      const t = UiKit.label_in(p, '', new Vector2(18, 10), new Vector2(w - 220.0, 34), 19, UiKit.MAROON, HORIZONTAL_ALIGNMENT_LEFT);
      t.clip_text = true;
      t.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
      const sub = UiKit.label_in(p, '', new Vector2(18, 48), new Vector2(w - 220.0, 34), 19, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_LEFT,
        0, UiKit.INK, 'body');
      sub.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
      const b = new UiButton('UPGRADE', UiKit.SAFFRON, new Vector2(180, 76));
      b.name = fmt('RoomUp%d', i + 1);
      b.set_font_sizes(20);
      b.position = new Vector2(w - 192.0, (ROW_H - 76.0) * 0.5);
      const idx = i;
      b.tapped.connect(() => this._on_level(idx, b));
      p.add_child(b);
      this.level_buttons.push(b);
      this._rows.push({panel: p, title: t, sub: sub, button: b});
    }
  }

  /** Re-reads Game.hotel_state(). */
  refresh() {
    // (set here, not at build: the web port wraps a label's text set once it is in the tree)
    this._text.text = this.tr('Rooms for night truckers. Guests pay at dawn.');
    const st = this._state();
    const is_open = bool(dget(st, 'open', false));
    const rv = dget(st, 'rooms', []);
    const rooms = Array.isArray(rv) ? rv : [];
    const sig = str(is_open) + '|' + str(rooms.length);
    if (sig !== this._sig) {
      this._sig = sig;
      this._build_rows(is_open ? rooms.length : 0);
    }
    this.open_button.visible = !is_open;
    if (!is_open) {
      if (bool(dget(st, 'available', false))) {
        this._status.text = this.tr('Opens with one room for {money}.').replaceAll('{money}', Fmt.money(float(dget(st, 'cost', 0.0))));
        this.open_button.set_cost(Fmt.price(float(dget(st, 'cost', 0.0))));
        this.open_button.set_affordable(bool(UiKit.gcall('can_afford', [float(dget(st, 'cost', 0.0))], false)));
      } else {
        // (Stage 5: the month comes from the year's data: NOVEMBER, or FEBRUARY on NH 48)
        const om = str(UiKit.gcall('year_hotel_opens', [], ''));
        this._status.text = om !== '' ? this.tr('Opens in {m}.').replaceAll('{m}', om) : this.tr('Opens after the Family Dhaba.');
        this.open_button.set_cost('');
        this.open_button.set_affordable(false);
      }
      this.room_button.visible = false;
      return;
    }
    const nights = float(dget(st, 'night_income', 0.0));
    this._status.text = this.tr("Tonight's guests will pay {money} at dawn.").replaceAll('{money}', Fmt.money(nights));
    const lmax = int(dget(st, 'level_max', 5));
    for (let i = 0; i < mini(rooms.length, this._rows.length); i++) {
      const rd = rooms[i];
      const r = this._rows[i];
      const look = clampi(int(dget(rd, 'look', 1)), 1, LOOKS.length);
      r['title'].text = this.tr('ROOM {n}').replaceAll('{n}', str(i + 1)) + '  ·  ' + this.tr(LOOKS[look - 1]);
      r['sub'].text = this.tr('Level {l} of {m}  ·  {money} a night').replaceAll('{l}', str(int(dget(rd, 'level', 1))))
        .replaceAll('{m}', str(lmax)).replaceAll('{money}', Fmt.money(float(dget(rd, 'rate', 0.0))));
      const b = r['button'];
      const maxed = bool(dget(rd, 'maxed', false));
      b.visible = !maxed;
      if (!maxed) {
        b.set_cost(Fmt.price(float(dget(rd, 'cost', 0.0))));
        b.set_affordable(bool(UiKit.gcall('can_afford', [float(dget(rd, 'cost', 0.0))], false)));
      }
    }
    const can_more = rooms.length < int(dget(st, 'rooms_max', 1));
    this.room_button.visible = true;
    if (can_more) {
      this.room_button.set_caption(this.tr('ADD A ROOM'));
      this.room_button.set_cost(Fmt.price(float(dget(st, 'room_cost', 0.0))));
      this.room_button.set_affordable(bool(UiKit.gcall('can_afford', [float(dget(st, 'room_cost', 0.0))], false)));
    } else {
      const rm = str(UiKit.gcall('year_opens', ['rooms_max', rooms.length + 1], ''));
      this.room_button.set_caption(rm !== '' ? this.tr('MORE ROOMS IN {m}').replaceAll('{m}', rm) : this.tr('EVERY ROOM BUILT'));
      this.room_button.set_cost('');
      this.room_button.set_affordable(false);
    }
  }

  _layout() {
    const vp = this.get_viewport().get_visible_rect().size;
    const s = UiKit.fit_scale(this.get_viewport(), DESIGN, new Vector2(40, 80));
    this._body.scale = new Vector2(s, s);
    this._body.position = vp.sub(DESIGN.mul(s)).mul(0.5).round();
  }

  _on_changed(_v = null) {
    if (this.is_open()) {
      this.refresh();
    }
  }

  _on_close() {
    this.close_button.juice();
    this.close_pressed.emit();
  }

  _on_open() {
    if (!bool(UiKit.gcall('hotel_buy_open', [], false))) {
      this.open_button.deny();
      return;
    }
    this.open_button.juice();
    Sfx.play('build_done');
    this.refresh();
    this.bought.emit('open');
  }

  _on_room() {
    if (!bool(UiKit.gcall('hotel_buy_room', [], false))) {
      this.room_button.deny();
      return;
    }
    this.room_button.juice();
    Sfx.play('build_done');
    this.refresh();
    this.bought.emit('room');
  }

  _on_level(i, b) {
    if (!bool(UiKit.gcall('hotel_buy_level', [i], false))) {
      b.deny();
      return;
    }
    b.juice();
    Sfx.play('upgrade');
    this.refresh();
    this.bought.emit('level');
  }
}
