// Port of scripts/v3/ui/year_popup.gd @ d9433ed+ (17 Dec 2026, Godot 4.7.2). Keep in step.
//
// Year one, Stage 1 (17 Dec 2026): the month card. UiRoot creates it on the
// popup layer and opens it with open_year(mode) as popup "year" (50 % dim;
// the X or an outside tap closes it).
// (No class_name: UiRoot preloads it, like the GIFT card.)
// Mode "goals" (the HUD's month chip):
//  - Header (maroon): the month's name and the X; under it "Month n of 12"
//    and the festival's title.
//  - One row per goal of Game.year_state(): a tick (green once met), the
//    goal's text and its progress ("12/25"); a pay goal has PAY with its
//    price (Game.year_pay) until paid; a bonus goal (Stage 2) has DECIDE
//    (signal decide: UiRoot opens the TEAM card's festival bonus).
//  - "Played this month: n min"; once every goal is met, CLOSE THE BOOKS
//    turns the card to the hisaab.
// Mode "hisaab" (Rani's month-end books; also opened by MunshiNotes once
// the month's goals are met):
//  - Header "<MONTH> KA HISAAB", Rani's face and her line for the month.
//  - Time played, money earned, bills paid, festival guests.
//  - START <NEXT MONTH> (CONTINUE past the data): Game.year_close_month(),
//    then started(next month's number) and the card closes.
// Signals: close_pressed (X), started(month).
import {
  Control, Panel, Node, Vector2, Color, OS, TextServer, HORIZONTAL_ALIGNMENT_CENTER, HORIZONTAL_ALIGNMENT_LEFT,
  HORIZONTAL_ALIGNMENT_RIGHT, VERTICAL_ALIGNMENT_CENTER, print, fmt, str, int, float, bool, roundf, dget, dempty,
  is_dict, mini, maxf,
} from '../../../gd/index.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiButton } from './ui_button.js';
import { NarratorFace } from './narrator_face.js';
import { Fmt } from '../core/fmt.js';

const DESIGN = new Vector2(600, 760);
const HEAD_H = 92.0;
const PAD = 30.0;
const ROW_H = 104.0;
const ROWS_Y = 176.0;
// Stage 3 (17 Dec): more than COMPACT_FROM goals use COMPACT_ROW_H rows, and
// the card grows below its goals (July has six; May's four overlapped the foot).
const COMPACT_FROM = 5;
const COMPACT_ROW_H = 88.0;
const ROW_GAP = 12.0;
const DONE_FILL = new Color(0.86, 0.96, 0.82);
const DONE_EDGE = new Color(0.55, 0.78, 0.5);

export class YearPopup extends Control {
  static DESIGN = DESIGN;
  static HEAD_H = HEAD_H;
  static PAD = PAD;
  static ROW_H = ROW_H;
  static ROWS_Y = ROWS_Y;
  static DONE_FILL = DONE_FILL;
  static DONE_EDGE = DONE_EDGE;

  close_button = null;
  // Stage 4: the header's IZZAT button (visible once Izzat is open).
  izzat_button = null;
  // Stage 5: MOVE on the "moved" goal (decide 'moved': BUILD's move row) and OLD
  // DHABA in the action button's place while a month is not done and the branch
  // runs (decide 'branch': the old dhaba's card).
  branch_button = null;
  action_button = null;
  mode = 'goals';

  _body = null;
  _title = null;
  _sub = null;
  _rows_root = null;
  _rows = [];        // [{panel, sb, tick, ring, text, prog, pay, id}]
  _foot = null;
  // Stage 3: the card's height now (DESIGN.y, or taller for many goals).
  _h = DESIGN.y;
  _card = null;
  _row_h = ROW_H;
  _his_root = null;
  _his_line = null;
  _his_vals = [];    // [Label] x 4
  _sig = '';

  constructor() {
    super();
    this.add_signals('close_pressed');
    this.add_signals('started'); // (month: int)
    // Stage 2: DECIDE on a "bonus" goal (UiRoot opens the TEAM card's bonus).
    this.add_signals('decide'); // (kind: String)
    this.visible = false;
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    UiKit.gconnect('year_changed', this.cb('_on_year_changed'));
    UiKit.gconnect('cash_changed', this.cb('_on_cash'));
    this._layout();
  }

  open(m = 'goals') {
    this.mode = ['goals', 'hisaab'].has(m) ? m : 'goals';
    this._sig = '';
    this.refresh();
    UiKit.kill_fade(this);
    this.visible = true;
    this.modulate = this.modulate.with_a(1.0);
    if (OS.is_debug_build()) {
      const st = YearPopup._state();
      print(fmt('[ui] year card (%s): month %d %s, goals %d/%d', this.mode, int(dget(st, 'month', 0)), str(dget(st, 'name', '')),
        int(dget(st, 'met', 0)), int(dget(st, 'total', 0))));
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

  static _state() {
    const v = UiKit.gcall('year_state', [], {});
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
    this._card = card;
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
    this._title = UiKit.label_in(head, '', new Vector2(70, 12), new Vector2(DESIGN.x - 140.0, 64), 32, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK);
    this._title.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this.close_button = UiKit.close_button(52.0);
    this.close_button.position = new Vector2(DESIGN.x - 68.0, (HEAD_H - 52.0) * 0.5);
    this.close_button.tapped.connect(this.cb('_on_close'));
    head.add_child(this.close_button);
    // Stage 4: IZZAT (the perks card), left of the title, once Izzat is open.
    this.izzat_button = new UiButton('IZZAT', UiKit.MARIGOLD, new Vector2(128, 56));
    this.izzat_button.name = 'IzzatButton';
    this.izzat_button.set_font_sizes(20);
    this.izzat_button.position = new Vector2(16, (HEAD_H - 56.0) * 0.5);
    this.izzat_button.visible = false;
    this.izzat_button.tapped.connect(() => this.decide.emit('izzat'));
    head.add_child(this.izzat_button);
    this._sub = UiKit.label_in(this._body, '', new Vector2(20, HEAD_H + 18.0), new Vector2(DESIGN.x - 40.0, 56), 23,
      UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_CENTER, 0, UiKit.INK, 'body');
    this._sub.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this._sub.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
    this._rows_root = new Control();
    this._rows_root.name = 'Goals';
    this._rows_root.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._body.add_child(this._rows_root);
    UiKit.place(this._rows_root, Vector2.ZERO, DESIGN);
    this._foot = UiKit.label_in(this._body, '', new Vector2(20, DESIGN.y - 90.0 - 44.0 - 50.0), new Vector2(DESIGN.x - 40.0, 40), 22,
      UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_CENTER, 0, UiKit.INK, 'body');
    this._foot.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this._build_hisaab();
    this.action_button = new UiButton('', UiKit.SAFFRON, new Vector2(440, 90));
    this.action_button.name = 'YearAction';
    this.action_button.set_font_sizes(28);
    this.action_button.big_ring = true;
    this.action_button.position = new Vector2((DESIGN.x - 440.0) * 0.5, DESIGN.y - 90.0 - 44.0);
    this.action_button.tapped.connect(this.cb('_on_action'));
    this._body.add_child(this.action_button);
    this.branch_button = new UiButton('THE OLD DHABA', UiKit.TEAL, new Vector2(360, 76));
    this.branch_button.name = 'BranchButton';
    this.branch_button.set_font_sizes(24);
    this.branch_button.position = new Vector2((DESIGN.x - 360.0) * 0.5, DESIGN.y - 76.0 - 50.0);
    this.branch_button.visible = false;
    this.branch_button.tapped.connect(() => this.decide.emit('branch'));
    this._body.add_child(this.branch_button);
  }

  _build_hisaab() {
    this._his_root = new Control();
    this._his_root.name = 'Hisaab';
    this._his_root.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._body.add_child(this._his_root);
    UiKit.place(this._his_root, Vector2.ZERO, DESIGN);
    const face = NarratorFace.make(104.0);
    face.position = new Vector2(PAD, HEAD_H + 24.0);
    this._his_root.add_child(face);
    const bubble = UiKit.panel(UiKit.CARD, 18.0, 3, UiKit.CARD.darkened(0.16));
    bubble.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._his_root.add_child(bubble);
    UiKit.place(bubble, new Vector2(PAD + 120.0, HEAD_H + 18.0), new Vector2(DESIGN.x - PAD * 2.0 - 120.0, 150));
    this._his_line = UiKit.label_in(bubble, '', new Vector2(16, 10), new Vector2(DESIGN.x - PAD * 2.0 - 152.0, 130), 22,
      UiKit.INK, HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
    this._his_line.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this._his_line.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
    this._his_line.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    const names = ['Time played', 'Money earned', 'Bills paid', 'Festival guests'];
    for (let k = 0; k < names.size(); k++) {
      const y = HEAD_H + 196.0 + float(k) * 78.0;
      const row = UiKit.panel(UiKit.CARD, 16.0, 3, UiKit.CARD.darkened(0.16));
      row.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      this._his_root.add_child(row);
      UiKit.place(row, new Vector2(PAD, y), new Vector2(DESIGN.x - PAD * 2.0, 66));
      const nl = UiKit.label_in(row, str(names[k]), new Vector2(20, 0), new Vector2(300, 66), 24, UiKit.INK,
        HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
      nl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
      const v = UiKit.label_in(row, '', new Vector2(DESIGN.x - PAD * 2.0 - 240.0, 0), new Vector2(220, 66), 26,
        UiKit.MAROON, HORIZONTAL_ALIGNMENT_RIGHT);
      v.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
      v.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
      this._his_vals.append(v);
    }
  }

  /** Stage 3: the card's height, its foot and its button for `n` goal rows
   *  (n < 0: the hisaab, always DESIGN.y). */
  _fit_height(n) {
    this._row_h = n >= COMPACT_FROM ? COMPACT_ROW_H : ROW_H;
    let h = DESIGN.y;
    let foot_y = DESIGN.y - 90.0 - 44.0 - 50.0;
    if (n > 0) {
      const rows_end = ROWS_Y + float(n) * (this._row_h + ROW_GAP) - ROW_GAP;
      foot_y = maxf(foot_y, rows_end + 16.0);
      h = maxf(DESIGN.y, foot_y + 50.0 + 90.0 + 44.0);
    }
    this._h = h;
    this._body.size = new Vector2(DESIGN.x, h);
    if (this._card !== null) {
      this._card.size = new Vector2(DESIGN.x, h);
    }
    this._foot.position = new Vector2(this._foot.position.x, foot_y);
    this.action_button.position = new Vector2(this.action_button.position.x, h - 90.0 - 44.0);
    this.branch_button.position = new Vector2(this.branch_button.position.x, h - 76.0 - 50.0);
    this._layout();
  }

  /** One row per goal. */
  _build_rows(goals) {
    for (const r of this._rows) {
      r['panel'].queue_free();
    }
    this._rows.clear();
    this._fit_height(goals.size());
    const rh = this._row_h;
    for (let k = 0; k < goals.size(); k++) {
      const g = goals[k];
      const w = DESIGN.x - PAD * 2.0;
      const p = UiKit.panel(UiKit.CARD, 16.0, 3, UiKit.CARD.darkened(0.16));
      p.name = fmt('Goal%d', k + 1);
      p.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      this._rows_root.add_child(p);
      UiKit.place(p, new Vector2(PAD, ROWS_Y + float(k) * (rh + ROW_GAP)), new Vector2(w, rh));
      const ring = UiKit.panel(Color.WHITE, 22.0, 4, UiKit.CARD.darkened(0.3));
      ring.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      p.add_child(ring);
      UiKit.place(ring, new Vector2(18, (rh - 44.0) * 0.5), new Vector2(44, 44));
      const tick = new UiIcon('check', new Vector2(44, 44), Color.WHITE, UiKit.GAIN);
      tick.pad = 0.22;
      tick.position = new Vector2(18, (rh - 44.0) * 0.5);
      tick.visible = false;
      p.add_child(tick);
      const txt = UiKit.label_in(p, '', new Vector2(78, 8), new Vector2(w - 78.0 - 170.0, rh - 16.0), 23, UiKit.INK,
        HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
      txt.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
      txt.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
      txt.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
      const prog = UiKit.label_in(p, '', new Vector2(w - 170.0, 0), new Vector2(150, rh), 26, UiKit.MAROON,
        HORIZONTAL_ALIGNMENT_RIGHT);
      prog.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
      prog.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
      let pay = null;
      if (['bonus', 'kept', 'partners', 'hotel', 'rooms', 'moved'].includes(str(dget(g, 'kind', '')))) {
        // Stage 3: a "kept" goal's TEAM opens the TEAM card (the job offer);
        // Stage 4: "partners" TEAM too, "hotel" / "rooms" HOTEL (the hotel card).
        const gk = str(dget(g, 'kind', ''));
        const cap = gk === 'bonus' ? 'DECIDE' : (['hotel', 'rooms'].includes(gk) ? 'HOTEL' : (gk === 'moved' ? 'MOVE' : 'TEAM'));
        pay = new UiButton(cap, UiKit.SAFFRON, new Vector2(150, 76));
        pay.name = cap.charAt(0) + cap.slice(1).toLowerCase() + str(k + 1);
        pay.set_font_sizes(22);
        pay.position = new Vector2(w - 166.0, (rh - 76.0) * 0.5);
        pay.tapped.connect(() => this.decide.emit(gk));
        p.add_child(pay);
      } else if (str(dget(g, 'kind', '')) === 'pay') {
        pay = new UiButton('PAY', UiKit.SAFFRON, new Vector2(150, 76));
        pay.name = fmt('Pay%d', k + 1);
        pay.set_font_sizes(22);
        pay.position = new Vector2(w - 166.0, (rh - 76.0) * 0.5);
        const gid = str(dget(g, 'id', ''));
        const pb = pay;
        pay.tapped.connect(() => this._on_pay(gid, pb));
        p.add_child(pay);
      }
      this._rows.append({
        panel: p, sb: p.get_theme_stylebox('panel'), tick: tick, ring: ring, text: txt,
        prog: prog, pay: pay, id: str(dget(g, 'id', '')),
      });
    }
  }

  /** Re-reads Game.year_state() (and the hisaab numbers in that mode). */
  refresh() {
    const st = YearPopup._state();
    if (!bool(dget(st, 'on', false))) {
      return;
    }
    const gv = dget(st, 'goals', []);
    const goals = Array.isArray(gv) ? gv : [];
    const hisaab = this.mode === 'hisaab';
    this._rows_root.visible = !hisaab;
    this._foot.visible = !hisaab;
    this._his_root.visible = hisaab;
    const nm = str(dget(st, 'name', ''));
    if (hisaab) {
      this.izzat_button.visible = false;
      this.branch_button.visible = false;
      if (this._h !== DESIGN.y) {
        this._sig = '';
        this._fit_height(-1);
      }
      this._refresh_hisaab(st);
      return;
    }
    this._title.text = nm !== '' ? nm : this.tr('THE YEAR');
    this.izzat_button.visible = bool(dget(UiKit.gcall('izzat_state', [], {}), 'on', false));
    let sub = this.tr('Month {n} of 12').replaceAll('{n}', str(int(dget(st, 'month', 0))));
    if (str(dget(st, 'festival_title', '')) !== '') {
      sub += '  ·  ' + str(st['festival_title']);
    }
    if (bool(dget(st, 'past_data', false))) {
      sub = this.tr('The next months are on their way.');
    }
    this._sub.text = sub;
    const sig = str(goals.size()) + '|' + nm;
    if (sig !== this._sig) {
      this._sig = sig;
      this._build_rows(goals);
    }
    for (let k = 0; k < mini(goals.size(), this._rows.size()); k++) {
      const g = goals[k];
      const r = this._rows[k];
      const done = bool(dget(g, 'done', false));
      const kind = str(dget(g, 'kind', ''));
      const text = this.tr(str(dget(g, 'text', ''))).replaceAll('{n}', str(int(dget(g, 'n', 0))))
        .replaceAll('{name}', str(dget(g, 'name', '')));
      r['text'].text = text;
      r['tick'].visible = done;
      r['ring'].visible = !done;
      const sb = r['sb'];
      sb.bg_color = done ? DONE_FILL : UiKit.CARD;
      sb.border_color = done ? DONE_EDGE : UiKit.CARD.darkened(0.16);
      const prog = r['prog'];
      const pay = r['pay'];
      if (['bonus', 'kept', 'hotel', 'moved'].includes(kind)) {
        prog.visible = done;
        prog.text = this.tr('DONE');
        if (pay != null) {
          pay.visible = !done;
        }
      } else if (['partners', 'rooms'].includes(kind)) {
        // Stage 4: progress beside the button while it is not done
        prog.visible = done;
        prog.text = fmt('%d/%d', int(dget(g, 'have', 0)), int(dget(g, 'need', 1)));
        if (pay != null) {
          pay.visible = !done;
        }
      } else if (kind === 'pay') {
        prog.visible = done;
        prog.text = this.tr('PAID');
        if (pay != null) {
          pay.visible = !done;
          pay.set_cost(Fmt.price(float(dget(g, 'cost', 0.0))));
          pay.set_affordable(bool(dget(g, 'can_pay', false)));
        }
      } else {
        prog.visible = true;
        prog.text = fmt('%d/%d', int(dget(g, 'have', 0)), int(dget(g, 'need', 1)));
        prog.add_theme_color_override('font_color', done ? UiKit.GAIN : UiKit.MAROON);
      }
    }
    const mins = int(float(dget(st, 'play_s', 0.0)) / 60.0);
    this._foot.text = this.tr('Played this month: {n} min').replaceAll('{n}', str(mins));
    const month_done = bool(dget(st, 'done', false));
    this.action_button.visible = month_done;
    this.branch_button.visible = !month_done && bool(UiKit.gcall('branch_on', [], false));
    this.action_button.set_caption(this.tr('CLOSE THE BOOKS'));
  }

  _refresh_hisaab(st) {
    const h = UiKit.gcall('year_hisaab', [], {});
    const hd = is_dict(h) ? h : {};
    this._title.text = this.tr('{m} KA HISAAB').replaceAll('{m}', str(dget(hd, 'name', dget(st, 'name', ''))));
    this._sub.text = '';
    this._his_line.text = this.tr(str(dget(hd, 'line', '')));
    const mins = int(roundf(float(dget(hd, 'play_s', 0.0)) / 60.0));
    this._his_vals[0].text = this.tr('{n} min').replaceAll('{n}', str(mins));
    this._his_vals[1].text = Fmt.money(float(dget(hd, 'earned', 0.0)));
    this._his_vals[2].text = str(int(dget(hd, 'sales', 0)));
    this._his_vals[3].text = str(int(dget(hd, 'guests', 0)));
    const nx = str(dget(hd, 'next', ''));
    this.action_button.visible = bool(dget(st, 'done', false));
    this.action_button.set_caption(nx !== '' ? this.tr('START {m}').replaceAll('{m}', nx) : this.tr('CONTINUE'));
  }

  _layout() {
    const vp = this.get_viewport().get_visible_rect().size;
    const sz = new Vector2(DESIGN.x, this._h);
    const s = UiKit.fit_scale(this.get_viewport(), sz, new Vector2(40, 80));
    this._body.scale = new Vector2(s, s);
    this._body.position = vp.sub(sz.mul(s)).mul(0.5).round();
  }

  _on_year_changed(_v = null) {
    if (this.is_open()) {
      this.refresh();
    }
  }

  _on_cash(_c = null) {
    if (this.is_open() && this.mode === 'goals') {
      this.refresh();
    }
  }

  _on_close() {
    this.close_button.juice();
    this.close_pressed.emit();
  }

  _on_pay(id, b) {
    if (b == null || !b.visible) {
      return;
    }
    if (!bool(UiKit.gcall('year_pay', [id], false))) {
      b.deny();
      this.refresh();
      return;
    }
    b.juice();
    this.refresh();
  }

  _on_action() {
    if (!this.action_button.visible) {
      return;
    }
    if (this.mode === 'goals') {
      this.action_button.juice();
      this.mode = 'hisaab';
      this.refresh();
      return;
    }
    const rec = UiKit.gcall('year_close_month', [], {});
    if (!is_dict(rec) || dempty(rec)) {
      this.action_button.deny();
      this.refresh();
      return;
    }
    this.action_button.juice();
    this.started.emit(int(UiKit.gcall('year_month', [], 0)));
  }
}

export default YearPopup;
