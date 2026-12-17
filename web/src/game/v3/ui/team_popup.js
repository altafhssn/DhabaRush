// Port of scripts/v3/ui/team_popup.gd @ 393558f+ (17 Dec 2026, Stage 2, Godot 4.7.2). Keep in step.
//
// Year one, Stage 2 (17 Dec 2026): the TEAM card. UiRoot creates it on the
// popup layer and opens it with open_team() as popup "team" (50 % dim; the
// X or an outside tap closes it). (No class_name: UiRoot preloads it.)
//  - Header (maroon): "TEAM" and the X.
//  - The moment, when one waits (Game.staff_moment(); or the month's
//    festival bonus, open_bonus()): the worker's name, role and hearts, the
//    text, and one to three answers (a price under a paid one; an answer
//    that cannot be taken now is greyed). Answering calls
//    Game.staff_answer(kind, option); the moment goes and the list stays.
//  - The team: one line per worker on the floor (Game.staff_team()): name,
//    role, five hearts, "ON LEAVE" / "PARTNER".
// Signals: close_pressed (X), answered(kind, option).
import {
  Control, Panel, Node, Vector2, Color, OS, TextServer, TAU, HORIZONTAL_ALIGNMENT_CENTER, HORIZONTAL_ALIGNMENT_LEFT,
  VERTICAL_ALIGNMENT_CENTER, print, fmt, str, int, float, bool, dget, dempty, is_dict, mini, maxi, minf, sin, cos, pow,
} from '../../../gd/index.js';
import { UiKit } from './ui_kit.js';
import { UiButton } from './ui_button.js';
import { Fmt } from '../core/fmt.js';

const DESIGN = new Vector2(600, 980);
const HEAD_H = 92.0;
const PAD = 26.0;
const MOMENT_H = 330.0;
const LINE_H = 54.0;
const HEART_PINK = new Color(0.93, 0.3, 0.45);
const ROLE_TEXT = { cook: 'COOK', waiter: 'WAITER', cashier: 'CASHIER' };

/** Five hearts in a row (`filled` of them pink). (GDScript inner class Hearts.) */
export class Hearts extends Control {
  filled = 0;

  _draw() {
    const r = minf(this.size.y * 0.5, this.size.x / 10.0);
    for (let i = 0; i < 5; i++) {
      const c = new Vector2(this.size.x * (float(i) + 0.5) / 5.0, this.size.y * 0.5);
      this._heart(c, r * 0.95, i < this.filled);
    }
  }

  _heart(c, r, on) {
    const pts = [];
    for (let k = 0; k < 40; k++) {
      const t = TAU * float(k) / 40.0;
      const x = 16.0 * pow(sin(t), 3);
      const y = -(13.0 * cos(t) - 5.0 * cos(2.0 * t) - 2.0 * cos(3.0 * t) - cos(4.0 * t));
      pts.push(c.add(new Vector2(x, y).mul(r / 17.0)));
    }
    if (on) {
      this.draw_colored_polygon(pts, new Color(0.93, 0.3, 0.45));
    }
    pts.push(pts[0]);
    this.draw_polyline(pts, on ? new Color(0.93, 0.3, 0.45).darkened(0.2) : new Color(0.85, 0.62, 0.68), 2.5, true);
  }
}

export class TeamPopup extends Control {
  static DESIGN = DESIGN;
  static HEAD_H = HEAD_H;
  static PAD = PAD;
  static MOMENT_H = MOMENT_H;
  static LINE_H = LINE_H;
  static HEART_PINK = HEART_PINK;
  static ROLE_TEXT = ROLE_TEXT;
  static Hearts = Hearts;

  close_button = null;
  mode = 'team';          // "team" | "bonus"
  option_buttons = [];    // UiButton per answer shown

  _body = null;
  _moment = null;
  _m_title = null;
  _m_role = null;
  _m_hearts = null;
  _m_text = null;
  _m_opts = null;
  _list_title = null;
  _list = null;
  _empty = null;
  _kind = '';
  _sig = '';

  constructor() {
    super();
    this.add_signals('close_pressed');
    this.add_signals('answered'); // (kind: String, option: String)
    this.visible = false;
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    UiKit.gconnect('staff_changed', this.cb('_on_changed'));
    UiKit.gconnect('cash_changed', this.cb('_on_changed'));
    this._layout();
  }

  /** m: "team" (the waiting moment, if any, and the team) or "bonus". */
  open(m = 'team') {
    this.mode = ['team', 'bonus'].has(m) ? m : 'team';
    this._sig = '';
    this.refresh();
    UiKit.kill_fade(this);
    this.visible = true;
    this.modulate = this.modulate.with_a(1.0);
    if (OS.is_debug_build()) {
      const tv = UiKit.gcall('staff_team', [], []);
      print(fmt('[ui] team card (%s): moment %s, %d workers', this.mode, this._kind !== '' ? this._kind : 'none',
        Array.isArray(tv) ? tv.size() : 0));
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

  _cur() {
    const v = UiKit.gcall(this.mode === 'bonus' ? 'staff_bonus_state' : 'staff_moment', [], {});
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
    UiKit.label_in(head, 'TEAM', new Vector2(0, 12), new Vector2(DESIGN.x, 64), 32, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK);
    this.close_button = UiKit.close_button(52.0);
    this.close_button.position = new Vector2(DESIGN.x - 68.0, (HEAD_H - 52.0) * 0.5);
    this.close_button.tapped.connect(this.cb('_on_close'));
    head.add_child(this.close_button);
    // The moment.
    this._moment = UiKit.panel(UiKit.CARD, 18.0, 4, UiKit.MARIGOLD);
    this._moment.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._body.add_child(this._moment);
    UiKit.place(this._moment, new Vector2(PAD, HEAD_H + 18.0), new Vector2(DESIGN.x - PAD * 2.0, MOMENT_H));
    const w = DESIGN.x - PAD * 2.0;
    this._m_title = UiKit.label_in(this._moment, '', new Vector2(18, 10), new Vector2(w - 200.0, 40), 28, UiKit.MAROON, HORIZONTAL_ALIGNMENT_LEFT);
    this._m_title.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this._m_role = UiKit.label_in(this._moment, '', new Vector2(18, 46), new Vector2(w - 200.0, 26), 18, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_LEFT,
      0, UiKit.INK, 'body');
    this._m_role.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this._m_hearts = new Hearts();
    this._m_hearts.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._moment.add_child(this._m_hearts);
    UiKit.place(this._m_hearts, new Vector2(w - 190.0, 18), new Vector2(170, 34));
    this._m_text = UiKit.label_in(this._moment, '', new Vector2(18, 78), new Vector2(w - 36.0, 110), 23, UiKit.INK, HORIZONTAL_ALIGNMENT_LEFT,
      0, UiKit.INK, 'body');
    this._m_text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
    this._m_text.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this._m_text.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this._m_opts = new Control();
    this._m_opts.name = 'Options';
    this._m_opts.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._moment.add_child(this._m_opts);
    UiKit.place(this._m_opts, new Vector2(0, 196), new Vector2(w, 120));
    // The team.
    this._list_title = UiKit.label_in(this._body, 'YOUR STAFF', new Vector2(PAD, HEAD_H + 30.0 + MOMENT_H), new Vector2(300, 34), 22,
      UiKit.MAROON, HORIZONTAL_ALIGNMENT_LEFT);
    this._list = new Control();
    this._list.name = 'Team';
    this._list.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._body.add_child(this._list);
    this._empty = UiKit.label_in(this._body, 'No staff moment today. Check back tomorrow.', new Vector2(PAD, HEAD_H + 20.0),
      new Vector2(DESIGN.x - PAD * 2.0, 40), 21, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_CENTER, 0, UiKit.INK, 'body');
  }

  /** Re-reads the moment and the team. */
  refresh() {
    const m = this._cur();
    this._kind = str(dget(m, 'kind', ''));
    const has_m = !dempty(m);
    this._moment.visible = has_m;
    this._empty.visible = !has_m;
    const top = HEAD_H + 30.0 + (has_m ? MOMENT_H : 40.0);
    this._list_title.position = new Vector2(PAD, top);
    if (has_m) {
      this._m_title.text = this.tr(str(dget(m, 'title', '')));
      const role = str(dget(m, 'role', ''));
      this._m_role.text = role !== '' ? this.tr(role) : '';
      const h = int(dget(m, 'hearts', -1));
      this._m_hearts.visible = h >= 0;
      this._m_hearts.filled = maxi(0, h);
      this._m_hearts.queue_redraw();
      this._m_text.text = this.tr(str(dget(m, 'text', '')));
      this._build_options(Array.isArray(dget(m, 'options', [])) ? m['options'] : []);
    }
    this._build_list(top + 40.0);
  }

  _build_options(opts) {
    let sig = this._kind + '|' + str(opts.size());
    for (const o of opts) {
      sig += '|' + str(dget(o, 'id', ''));
    }
    if (sig !== this._sig) {
      this._sig = sig;
      for (const b of this.option_buttons) {
        b.queue_free();
      }
      this.option_buttons.clear();
      const w = DESIGN.x - PAD * 2.0;
      const n = maxi(1, opts.size());
      const gap = 12.0;
      const bw = minf(320.0, (w - 36.0 - gap * float(n - 1)) / float(n));
      const x0 = (w - (bw * float(n) + gap * float(n - 1))) * 0.5;
      for (let i = 0; i < opts.size(); i++) {
        const o = opts[i];
        const col = i === 0 ? UiKit.SAFFRON : UiKit.TEAL;
        const b = new UiButton(str(dget(o, 'caption', '')), col, new Vector2(bw, 100));
        b.name = 'Opt_' + str(dget(o, 'id', ''));
        b.set_font_sizes(n >= 3 ? 20 : 24);
        b.position = new Vector2(x0 + float(i) * (bw + gap), 8);
        const oid = str(dget(o, 'id', ''));
        b.tapped.connect(() => this._on_option(oid, b));
        this._m_opts.add_child(b);
        this.option_buttons.append(b);
      }
    }
    for (let i = 0; i < mini(opts.size(), this.option_buttons.size()); i++) {
      const o = opts[i];
      const b = this.option_buttons[i];
      const cost = float(dget(o, 'cost', 0.0));
      if (cost > 0.0) {
        b.set_cost(Fmt.price(cost));
      }
      b.set_affordable(bool(dget(o, 'can', true)));
    }
  }

  _build_list(y0) {
    for (const c of this._list.get_children()) {
      c.queue_free();
    }
    const tv = UiKit.gcall('staff_team', [], []);
    const team = Array.isArray(tv) ? tv : [];
    const w = DESIGN.x - PAD * 2.0;
    const shown = mini(team.size(), int((DESIGN.y - y0 - 20.0) / LINE_H));
    for (let i = 0; i < shown; i++) {
      const t = team[i];
      const y = y0 + float(i) * LINE_H;
      const row = UiKit.panel(UiKit.CARD, 12.0, 2, UiKit.CARD.darkened(0.12));
      row.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      this._list.add_child(row);
      UiKit.place(row, new Vector2(PAD, y), new Vector2(w, LINE_H - 6.0));
      const nm = UiKit.label_in(row, str(dget(t, 'name', '')), new Vector2(14, 0), new Vector2(170, LINE_H - 6.0), 21, UiKit.INK,
        HORIZONTAL_ALIGNMENT_LEFT);
      nm.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
      nm.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
      nm.clip_text = true;
      let tag = str(dget(ROLE_TEXT, str(dget(t, 'role', '')), ''));
      if (bool(dget(t, 'partner', false))) {
        tag = 'PARTNER';
      } else if (bool(dget(t, 'leave', false))) {
        tag = 'ON LEAVE';
      }
      const rl = UiKit.label_in(row, tag, new Vector2(186, 0), new Vector2(150, LINE_H - 6.0), 16, UiKit.INK_SOFT,
        HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
      rl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
      const hs = new Hearts();
      hs.filled = int(dget(t, 'hearts', 0));
      hs.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      row.add_child(hs);
      UiKit.place(hs, new Vector2(w - 186.0, 9), new Vector2(170, LINE_H - 24.0));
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

  _on_option(oid, b) {
    if (b == null || !b.visible) {
      return;
    }
    const kind = this._kind;
    if (!bool(UiKit.gcall('staff_answer', [kind, oid], false))) {
      b.deny();
      this.refresh();
      return;
    }
    b.juice();
    if (this.mode === 'bonus') {
      this.mode = 'team';
    }
    this._sig = '';
    this.refresh();
    this.answered.emit(kind, oid);
  }
}

export default TeamPopup;
