// Port of scripts/v3/ui/phone_popup.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, Panel, PanelContainer, ScrollContainer, VBoxContainer, TextureRect, TextServer, ResourceLoader, Time,
  Vector2, Color, TAU, HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_RIGHT, HORIZONTAL_ALIGNMENT_CENTER, CanvasItem,
  str, int, float, bool, fmt, minf, sin, cos, pow, dget, load, is_instance_valid,
} from '../../../gd/index.js';
import { UiKit } from './ui_kit.js';

// Story (owner's design, 4 Nov 2026): the PHONE popup, Simran's chat. UiRoot
// creates it on the popup layer and opens it with open_phone() as popup
// "phone" (50 % dim; an outside tap or the X closes it).
//  - Header (teal): Simran's round picture (AVATAR_PATH when it exists, else
//    a pink disc with an "S"), "SIMRAN" and a small "online" line.
//  - Under it the story card: "IMPRESS HER FATHER" with three hearts, one
//    filled per visit of her father (Game.story_visits()).
//  - Her messages, oldest first, as white bubbles on the left with their
//    time (Game.phone_inbox()), scrolled to the newest; "No messages yet."
//    while there are none. A message with a reply (Story.REPLIES) gets the
//    player's answer under it: a green bubble on the right, typed in
//    REPLY_DELAY s after the popup opens while the message is new.
// Opening it reads everything (Game.phone_read_all()).
// Signal: close_pressed (X). Captions and messages are English msgids the
// labels auto-translate.

const DESIGN = new Vector2(600, 900);
const HEAD_H = 112.0;
const CARD_H = 72.0;
const PAD = 24.0;
const BUBBLE_W = 430.0;
const AVATAR = 72.0;
const AVATAR_PATH = 'res://assets/textures/story/simran_avatar.png';
const HEART_PINK = new Color(0.93, 0.3, 0.45);
const BUBBLE_INK = new Color(0.2, 0.15, 0.13);
const MINE_FILL = new Color(0.86, 0.96, 0.82);
const MINE_EDGE = new Color(0.55, 0.78, 0.5);
const REPLY_DELAY = 0.9;

export class PhonePopup extends Control {
  static DESIGN = DESIGN;
  static HEAD_H = HEAD_H;
  static CARD_H = CARD_H;
  static PAD = PAD;
  static BUBBLE_W = BUBBLE_W;
  static AVATAR = AVATAR;
  static AVATAR_PATH = AVATAR_PATH;
  static HEART_PINK = HEART_PINK;
  static BUBBLE_INK = BUBBLE_INK;
  static MINE_FILL = MINE_FILL;
  static MINE_EDGE = MINE_EDGE;
  static REPLY_DELAY = REPLY_DELAY;
  static get _Hearts() { return _Hearts; }

  close_button = null;
  _body = null;
  _scroll = null;
  _list = null;
  _empty = null;
  _hearts = null;

  constructor() {
    super();
    this.add_signals('close_pressed');
    this.visible = false;
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    this._layout();
  }

  open() {
    this._refresh();
    UiKit.kill_fade(this);
    this.visible = true;
    this.modulate = this.modulate.with_a(1.0);
    UiKit.gcall('phone_read_all', []);
    this.call_deferred('_scroll_to_end');
  }

  close() {
    if (this.visible) {
      UiKit.fade(this, 0.0, 0.1);
    }
  }

  is_open() {
    return this.visible && this.modulate.a > 0.0;
  }

  /** Tests: the bubbles' texts, top to bottom. */
  bubble_texts() {
    const out = [];
    for (const c of this._list.get_children()) {
      const l = c.get_meta('text', null);
      if (l != null) {
        out.append(str(l));
      }
    }
    return out;
  }

  _build() {
    this._body = new Control();
    this._body.mouse_filter = Control.MOUSE_FILTER_STOP;
    this._body.size = DESIGN;
    this.add_child(this._body);
    const card = UiKit.panel(UiKit.PAPER, 26.0, 4, UiKit.TEAL_DARK);
    this._body.add_child(card);
    UiKit.place(card, Vector2.ZERO, DESIGN);

    const head = new Panel();
    head.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    const hsb = UiKit.box(UiKit.TEAL_DARK, 0.0);
    hsb.corner_radius_top_left = 26;
    hsb.corner_radius_top_right = 26;
    hsb.border_width_bottom = 5;
    hsb.border_color = HEART_PINK;
    head.add_theme_stylebox_override('panel', hsb);
    this._body.add_child(head);
    UiKit.place(head, Vector2.ZERO, new Vector2(DESIGN.x, HEAD_H));
    head.add_child(this._avatar());
    UiKit.label_in(head, 'SIMRAN', new Vector2(PAD + AVATAR + 18.0, 18), new Vector2(320, 46), 34, Color.WHITE,
      HORIZONTAL_ALIGNMENT_LEFT, 5, UiKit.TEAL_DARK);
    UiKit.label_in(head, 'online', new Vector2(PAD + AVATAR + 20.0, 62), new Vector2(320, 30), 21, UiKit.TEAL_LIGHT,
      HORIZONTAL_ALIGNMENT_LEFT);
    this.close_button = UiKit.close_button(52.0);
    this.close_button.position = new Vector2(DESIGN.x - 68.0, (HEAD_H - 52.0) * 0.5);
    this.close_button.tapped.connect(this.cb('_on_close'));
    head.add_child(this.close_button);

    // The story card: her father, won over one visit at a time.
    const sc = UiKit.panel(new Color(1.0, 0.92, 0.93), 16.0, 2, new Color(0.93, 0.6, 0.68));
    sc.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._body.add_child(sc);
    UiKit.place(sc, new Vector2(PAD, HEAD_H + 16.0), new Vector2(DESIGN.x - PAD * 2.0, CARD_H));
    UiKit.label_in(sc, 'IMPRESS HER FATHER', new Vector2(20, 0), new Vector2(330, CARD_H), 25, UiKit.MAROON,
      HORIZONTAL_ALIGNMENT_LEFT);
    this._hearts = new _Hearts();
    this._hearts.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    sc.add_child(this._hearts);
    UiKit.place(this._hearts, new Vector2(sc.size.x - 172.0, 12), new Vector2(152, CARD_H - 24.0));

    const top = HEAD_H + 16.0 + CARD_H + 14.0;
    this._scroll = new ScrollContainer();
    this._scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED;
    this._scroll.mouse_filter = Control.MOUSE_FILTER_PASS;
    this._body.add_child(this._scroll);
    UiKit.place(this._scroll, new Vector2(PAD, top), new Vector2(DESIGN.x - PAD * 2.0, DESIGN.y - top - PAD));
    this._list = new VBoxContainer();
    this._list.size_flags_horizontal = Control.SIZE_EXPAND_FILL;
    this._list.add_theme_constant_override('separation', 14);
    this._scroll.add_child(this._list);
    this._empty = UiKit.label_in(this._body, 'No messages yet.', new Vector2(0, top + 40.0), new Vector2(DESIGN.x, 40), 24,
      UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_CENTER);
  }

  /** Simran's picture in a circle; a pink disc with an "S" until the art lands. */
  _avatar() {
    const holder = new Control();
    holder.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    UiKit.place(holder, new Vector2(PAD, (HEAD_H - AVATAR) * 0.5), new Vector2(AVATAR, AVATAR));
    const disc = UiKit.panel(HEART_PINK, AVATAR * 0.5, 3, Color.WHITE);
    disc.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    disc.clip_children = CanvasItem.CLIP_CHILDREN_AND_DRAW;
    holder.add_child(disc);
    UiKit.place(disc, Vector2.ZERO, new Vector2(AVATAR, AVATAR));
    if (ResourceLoader.exists(AVATAR_PATH)) {
      const pic = new TextureRect();
      pic.texture = load(AVATAR_PATH);
      pic.expand_mode = TextureRect.EXPAND_IGNORE_SIZE;
      pic.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED;
      pic.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      disc.add_child(pic);
      UiKit.place(pic, Vector2.ZERO, new Vector2(AVATAR, AVATAR));
    } else {
      UiKit.label_in(disc, 'S', Vector2.ZERO, new Vector2(AVATAR, AVATAR - 4.0), 40, Color.WHITE,
        HORIZONTAL_ALIGNMENT_CENTER, 4, new Color(0.7, 0.18, 0.3));
    }
    return holder;
  }

  _layout() {
    const vp = this.get_viewport().get_visible_rect().size;
    const s = UiKit.fit_scale(this.get_viewport(), DESIGN, new Vector2(40, 80));
    this._body.scale = new Vector2(s, s);
    this._body.position = vp.sub(DESIGN.mul(s)).mul(0.5).round();
  }

  _refresh() {
    this._hearts.filled = int(UiKit.gcall('story_visits', [], 0));
    this._hearts.queue_redraw();
    for (const c of this._list.get_children()) {
      this._list.remove_child(c);
      c.queue_free();
    }
    const inbox = UiKit.gcall('phone_inbox', [], []);
    const msgs = Array.isArray(inbox) ? inbox : [];
    this._empty.visible = msgs.is_empty();
    for (const mv of msgs) {
      const m = mv;
      const fresh = !bool(dget(m, 'read', true));
      this._list.add_child(this._bubble(str(dget(m, 'text', '')), float(dget(m, 'unix', 0.0)), fresh));
      const reply = str(dget(m, 'reply', ''));
      if (reply !== '') {
        const mine = this._bubble(reply, float(dget(m, 'unix', 0.0)), false, true);
        this._list.add_child(mine);
        if (fresh) {
          mine.modulate = mine.modulate.with_a(0.0);
          const tw = mine.create_tween();
          tw.tween_interval(REPLY_DELAY);
          tw.tween_property(mine, 'modulate:a', 1.0, 0.2);
          tw.tween_callback(this.cb('_scroll_to_end'));
        }
      }
    }
  }

  /** One message: a white bubble (pale pink while new) and its time under it;
   *  `mine`: the player's reply, a green bubble on the right. */
  _bubble(text, unix, fresh, mine = false) {
    const row = new VBoxContainer();
    row.add_theme_constant_override('separation', 2);
    row.set_meta('text', text);
    const pc = new PanelContainer();
    pc.size_flags_horizontal = mine ? Control.SIZE_SHRINK_END : Control.SIZE_SHRINK_BEGIN;
    const fill = mine ? MINE_FILL : (fresh ? new Color(1.0, 0.94, 0.95) : UiKit.CARD);
    const edge = mine ? MINE_EDGE : (fresh ? new Color(0.93, 0.6, 0.68) : new Color(0.86, 0.8, 0.72));
    const sb = UiKit.box(fill, 20.0, 2, edge);
    if (mine) {
      sb.corner_radius_top_right = 6;
    } else {
      sb.corner_radius_top_left = 6;
    }
    sb.content_margin_left = 20;
    sb.content_margin_right = 20;
    sb.content_margin_top = 12;
    sb.content_margin_bottom = 14;
    pc.add_theme_stylebox_override('panel', sb);
    const l = UiKit.label(text, 25, BUBBLE_INK);
    l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
    l.custom_minimum_size = new Vector2(BUBBLE_W - 40.0, 0);
    pc.add_child(l);
    row.add_child(pc);
    const t = UiKit.label(PhonePopup._clock(unix), 18, UiKit.INK_SOFT);
    t.horizontal_alignment = mine ? HORIZONTAL_ALIGNMENT_RIGHT : HORIZONTAL_ALIGNMENT_LEFT;
    row.add_child(t);
    // A short message gets a narrower bubble (the label's minimum width is
    // its one-line width when that is smaller).
    const one_line = l.get_theme_font('font').get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1,
      l.get_theme_font_size('font_size')).x;
    if (one_line < BUBBLE_W - 40.0) {
      l.custom_minimum_size = new Vector2(one_line + 2.0, 0);
      l.autowrap_mode = TextServer.AUTOWRAP_OFF;
    }
    return row;
  }

  /** "14:05" in the phone's own time zone. */
  static _clock(unix) {
    if (unix <= 0.0) {
      return '';
    }
    const bias = int(dget(Time.get_time_zone_from_system(), 'bias', 0));
    const d = Time.get_datetime_dict_from_unix_time(int(unix) + bias * 60);
    return fmt('%02d:%02d', int(dget(d, 'hour', 0)), int(dget(d, 'minute', 0)));
  }

  async _scroll_to_end() {
    if (this._scroll == null) {
      return;
    }
    await this.get_tree().process_frame.wait();
    if (!is_instance_valid(this)) return;
    this._scroll.scroll_vertical = int(this._scroll.get_v_scroll_bar().max_value);
  }

  _on_close() {
    this.close_button.juice();
    this.close_pressed.emit();
  }
}

/** Three hearts, `filled` of them pink, the rest outlined. */
class _Hearts extends Control {
  filled = 0;

  _draw() {
    const sz = this.size;
    const r = minf(sz.y * 0.5, sz.x / 6.0);
    for (let i = 0; i < 3; i++) {
      const c = new Vector2(sz.x * (float(i) + 0.5) / 3.0, sz.y * 0.5);
      this._heart(c, r * 0.95, i < this.filled);
    }
  }

  _heart(c, r, on) {
    const pts = [];
    for (let k = 0; k < 48; k++) {
      const t = TAU * float(k) / 48.0;
      // The classic heart curve, scaled to radius r.
      const x = 16.0 * pow(sin(t), 3);
      const y = -(13.0 * cos(t) - 5.0 * cos(2.0 * t) - 2.0 * cos(3.0 * t) - cos(4.0 * t));
      pts.append(c.add(new Vector2(x, y).mul(r / 17.0)));
    }
    if (on) {
      this.draw_colored_polygon(pts, PhonePopup.HEART_PINK);
    }
    pts.append(pts[0].copy());
    this.draw_polyline(pts, on ? PhonePopup.HEART_PINK.darkened(0.2) : new Color(0.85, 0.62, 0.68), 3.0, true);
  }
}
