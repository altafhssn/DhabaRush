// Port of scripts/v3/ui/staff_panel.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, Label, Panel, RichTextLabel, Color, Vector2, TextServer,
  HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_CENTER,
  str, int, float, bool, fmt, dget, dhas, dempty, dclear, is_instance_valid, bindv,
  maxi, maxf, clampi, roundf,
} from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { UiFullPanel } from './ui_full_panel.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiButton } from './ui_button.js';
import { StaffRows } from './staff_rows.js';
import { NarratorFace } from './narrator_face.js';
import { Fmt } from '../core/fmt.js';

// STAFF full-screen panel (round 2 step 2, docs/round2/ui-proposal.md §3.4,
// mockup 03 B / C / G / H; owner decision 4): every person in one place.
// Peacock-teal header "STAFF", red X, then top to bottom:
//  1. Role tabs WAITERS "2 of 3" · CASHIERS "2 of 2" · COOKS "3 counters"
//     (selected = teal, the others cream); a red "!" marks a tab whose people
//     are the problem (StaffRows.role_problem).
//  2. One status line in words on the tone colour: "FOOD WAIT 12 s · slow:
//     food waits for a waiter", "BILL LINE 1 · fine", "KITCHEN · fine: the
//     cooks keep up".
//  3. The HIRE card FIRST (waiters / cashiers): "HIRE WAITER 3", the avatar
//     with a green "+", the effect in seconds ("Food waits 12 s now. / With 3
//     waiters: about 7 s.") and HIRE + price. It glows marigold with a BEST
//     NOW ribbon while it is StaffRows.best_hire(). At the cap a dashed note:
//     "All 3 waiters hired (max). Upgrade them to walk faster."
//  4. "YOUR WAITERS": one row per person, "Lv 1" · "WAITER 1 · Raju" ·
//     "Walks 5% faster each level" · UPGRADE + price (cashiers: "Bills 12.0 →
//     12.2 a minute"). A person hired here pops in with a marigold border and
//     "NEW · Food wait 12 s → 7 s".
//  COOKS: "COOKS AT EACH COUNTER", one row per built counter: "Lv 40" ·
//  "CHAI · cooks 1 of 3" · "+1 cook: more cups at once" · HIRE COOK + price
//  (the counter sheet keeps its COOKS shortcut); BEST NOW on the counter
//  best_hire() names.
//
// Opened by UiRoot.open_staff(tab, opts) from every door (HUD STAFF, NEXT
// chip, cash counter, rack, any waiter, the sheet banner, BUILD's STAFF ›).
// Action ids (UiRoot relays them as button_pressed) keep the old panels':
// "waiter_hire", "galla_hire", "waiter_upgrade_<i>", "galla_upgrade_<i>",
// "hire" (a cook, as on the counter sheet) and "staff_tab_<role>" on a tab
// tap. Gate ids are the same strings.
// Anchors (UiRoot.anchor): staff_tab_<role>, staff_hire_<role> (the open
// tab's HIRE), staff_hire_cooks_<station>, staff_upgrade_<role>_<i>,
// staff_close.
//
// Core and feel (W2-PANELS):
//  - C2.4: the WAITERS HIRE card says what one waiter carries against what
//    the dhaba needs (StaffRows.waiter_need_text(), from Game.waiter_need()),
//    in at most two lines; "[ui] waiter card: <text>" when it changes.
//  - C2.5: STAFF › COOKS rows carry the grey "Not the bottleneck now" pill
//    when a cook at that counter will not raise the takings now
//    (Game.station_help(id, "cook")).
//  - C3.4: each waiter row has a tray line ("Bigger tray at Lv 15" /
//    "Tray: 2 orders a trip").
//  - C6.5: after the tutorial, STAFF › WAITERS starts with the Munshi-ji row
//    (Game.delegation_state("munshi_claims")): "MUNSHI-JI · Claims finished
//    task cards for you", a progress bar "12/20 claims" until it unlocks,
//    then an ON / OFF switch (Game.delegate_set; action / gate id
//    "munshi_toggle"). Anchor: munshi_toggle().

const ROLES = ['waiters', 'cashiers', 'cooks'];
const TAB_Y = 194.0;
const TAB_SIZE = new Vector2(218, 74);
const TAB_GAP = 12.0;
const TAB_OFF = new Color(1.0, 0.95, 0.84);
const STATUS_Y = 286.0;
const STATUS_H = 52.0;
const HIRE_Y = 366.0;
const GAP = 14.0;
const STATS_EVERY = 2;
// C2.4: the HIRE card's effect paragraph (2 lines) and its font sizes.
const EFFECT_W = 350.0;
const EFFECT_PX = [19, 18, 17, 16, 15];
// C6.5: the Munshi-ji row (above the HIRE card on WAITERS).
const MUNSHI_KEY = 'munshi_claims';
const MUNSHI_H = 88.0;
const MUNSHI_GAP = 16.0;
const MUNSHI_ICON = 64.0;
const MUNSHI_TEXT_X = 94.0;
const MUNSHI_RIGHT_W = 196.0;
const MUNSHI_SEG = new Vector2(96, 58);
const MUNSHI_BAR_H = 18.0;
const MUNSHI_OFF = new Color(0.6, 0.57, 0.53);
// C6.5 msgids (plan 5.3).
const MUNSHI_TITLE = 'RANI';
const MUNSHI_LINE = 'Claims finished task cards for you';
const MUNSHI_PROGRESS = '{n}/{total} claims';

export class StaffPanel extends UiFullPanel {
  static ROLES = ROLES;
  static TAB_Y = TAB_Y;
  static TAB_SIZE = TAB_SIZE;
  static TAB_GAP = TAB_GAP;
  static TAB_OFF = TAB_OFF;
  static STATUS_Y = STATUS_Y;
  static STATUS_H = STATUS_H;
  static HIRE_Y = HIRE_Y;
  static GAP = GAP;
  static STATS_EVERY = STATS_EVERY;
  static EFFECT_W = EFFECT_W;
  static EFFECT_PX = EFFECT_PX;
  static MUNSHI_KEY = MUNSHI_KEY;
  static MUNSHI_H = MUNSHI_H;
  static MUNSHI_GAP = MUNSHI_GAP;
  static MUNSHI_ICON = MUNSHI_ICON;
  static MUNSHI_TEXT_X = MUNSHI_TEXT_X;
  static MUNSHI_RIGHT_W = MUNSHI_RIGHT_W;
  static MUNSHI_SEG = MUNSHI_SEG;
  static MUNSHI_BAR_H = MUNSHI_BAR_H;
  static MUNSHI_OFF = MUNSHI_OFF;
  static MUNSHI_TITLE = MUNSHI_TITLE;
  static MUNSHI_LINE = MUNSHI_LINE;
  static MUNSHI_PROGRESS = MUNSHI_PROGRESS;

  tab = 'waiters';

  _tab_row = null;
  _tabs = {};          // role -> {btn, name, sub, badge}
  _status = null;
  _status_sb = null;
  _status_text = null;
  _hire = {};          // {card, sb, btn, effect, ribbon, title}
  _max_note = null;
  _section = null;
  _rows = [];          // [{card, kind, index|station, btn, lvl, title, desc, new}]
  /** role -> {"index", "text"}: the person hired while the panel is open. */
  _new = {};
  _sig = '';
  _poll_n = 0;
  _pulse_hire = false;
  /** C6.5: {card, bar_bg, bar_fill, progress, on_btn, off_btn, sig} or {}. */
  _munshi = {};
  /** C2.4: the last waiter HIRE text printed ("[ui] waiter card"). */
  _logged_card = '';

  constructor() {
    super();
    this.add_signals('tab_changed');
  }

  _configure() {
    this.title_text = 'STAFF';
    this.header_color = UiKit.TEAL;
    this.header_dark = UiKit.TEAL_DARK;
    this.tile_color = UiKit.TEAL_LIGHT;
    this.doodles = ['tray', 'kulhad', 'cashbox', 'coin'];
  }

  _build_body() {
    this._tab_row = new Control();
    this._tab_row.name = 'Tabs';
    this._tab_row.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._body.add_child(this._tab_row);
    const w = 3.0 * TAB_SIZE.x + 2.0 * TAB_GAP;
    UiKit.place(this._tab_row, new Vector2((UiKit.DESIGN_W - w) * 0.5, TAB_Y), new Vector2(w, TAB_SIZE.y));
    for (let k = 0; k < ROLES.size(); k++) {
      const role = ROLES[k];
      this._tabs[role] = this._make_tab(role, new Vector2(float(k) * (TAB_SIZE.x + TAB_GAP), 0.0));
    }
    this._status = new Panel();
    this._status.name = 'Status';
    this._status.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._status_sb = UiKit.box(UiKit.FINE, 12.0);
    this._status.add_theme_stylebox_override('panel', this._status_sb);
    this._body.add_child(this._status);
    UiKit.place(this._status, new Vector2(15, STATUS_Y), new Vector2(690, STATUS_H));
    this._status_text = new RichTextLabel();
    this._status_text.bbcode_enabled = true;
    this._status_text.fit_content = true;
    this._status_text.scroll_active = false;
    this._status_text.autowrap_mode = TextServer.AUTOWRAP_OFF;
    this._status_text.clip_contents = true;
    this._status_text.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._status_text.add_theme_font_override('normal_font', UiKit.font_body());
    this._status_text.add_theme_font_override('bold_font', UiKit.font_bold());
    this._status_text.add_theme_font_size_override('normal_font_size', 18);
    this._status_text.add_theme_font_size_override('bold_font_size', 20);
    this._status_text.add_theme_color_override('default_color', Color.WHITE);
    this._status.add_child(this._status_text);
    UiKit.place(this._status_text, new Vector2(18, 12), new Vector2(654, 30));
  }

  _make_tab(role, pos) {
    const b = new UiButton('', TAB_OFF, TAB_SIZE);
    b.name = 'Tab_' + role;
    b.radius = 16.0;
    b.lip_px = 5.0;
    b.highlight = false;
    b.press_sound = 'tap';
    this._tab_row.add_child(b);
    b.position = pos;
    // "WAITERS" / "CASHIERS" / "COOKS": msgids the label auto-translates.
    const name_l = UiKit.label_in(b, role.to_upper(), new Vector2(0, 6), new Vector2(TAB_SIZE.x, 32), 21, UiKit.TEAL_DARK);
    const sub_l = UiKit.label_in(b, '', new Vector2(0, 36), new Vector2(TAB_SIZE.x, 26), 16, UiKit.TEAL_DARK, HORIZONTAL_ALIGNMENT_CENTER,
      0, UiKit.INK, 'body');
    const badge = new UiIcon('excl', new Vector2(30, 30), Color.WHITE, UiKit.BADGE_RED);
    badge.pad = 0.25;
    badge.position = new Vector2(TAB_SIZE.x - 22.0, -12.0);
    badge.visible = false;
    b.add_child(badge);
    b.tapped.connect(bindv(this.cb('_on_tab'), role));
    return { 'btn': b, 'name': name_l, 'sub': sub_l, 'badge': badge };
  }

  _connect_game() {
    UiKit.gconnect('waiter_changed', this.cb('_on_game_changed'));
    UiKit.gconnect('galla_changed', this.cb('_on_game_changed'));
    UiKit.gconnect('station_changed', this.cb('_on_game_changed'));
    UiKit.gconnect('building_built', this.cb('_on_game_changed'));
    // C3.4 tray line, C6.5 Munshi-ji row.
    UiKit.gconnect('waiter_tray_changed', this.cb('_on_game_changed'));
    UiKit.gconnect('delegation_changed', this.cb('_on_game_changed'));
    UiKit.gconnect('task_claimed', this.cb('_on_claims_changed'));
  }

  // ================================================================ open / tabs
  /** Opens on `p_tab` ("waiters", "cashiers" or "cooks"; anything else =
   *  waiters). opts.highlight "hire" gives the HIRE card a small punch once it
   *  is in (the BEST NOW glow does the pointing). */
  open_tab(p_tab, opts = {}) {
    this.tab = ROLES.has(p_tab) ? p_tab : 'waiters';
    this._pulse_hire = str(dget(opts, 'highlight', '')) === 'hire';
    this.open();
    if (this._pulse_hire && !dempty(this._hire)) {
      const card = this._hire['card'];
      this.get_tree().create_timer(0.32).timeout.connect(() => {
        if (is_instance_valid(card) && card.is_visible_in_tree()) {
          UiKit.punch(card, 1.04);
        }
      });
    }
  }

  _before_open() {
    this._poll_n = 0;
    dclear(this._new);
    this._logged_card = '';
    this._rebuild();
  }

  _staged_controls() {
    const staged = [this._tab_row, this._status];
    if (!dempty(this._munshi)) {
      staged.append(this._munshi['card']);
    }
    if (!dempty(this._hire)) {
      staged.append(this._hire['card']);
    }
    if (this._max_note != null) {
      staged.append(this._max_note);
    }
    if (this._section != null) {
      staged.append(this._section);
    }
    for (const r of this._rows) {
      staged.append(r['card']);
    }
    return staged;
  }

  /** Switches tab in place (rows fade in quickly). */
  select_tab(p_tab) {
    if (!ROLES.has(p_tab) || p_tab === this.tab) {
      return;
    }
    this.tab = p_tab;
    this._rebuild();
    const staged = this._staged_controls().slice(2);
    for (let i = 0; i < staged.size(); i++) {
      const c = staged[i] instanceof Control ? staged[i] : null;
      if (c == null) {
        continue;
      }
      c.modulate = c.modulate.with_a(0.0);
      c.create_tween().tween_property(c, 'modulate:a', 1.0, 0.12).set_delay(0.03 * float(i));
    }
    this.tab_changed.emit(this.tab);
  }

  _on_tab(role) {
    if (role === this.tab) {
      return;
    }
    const id = 'staff_tab_' + role;
    if (!this._allowed(id)) {
      return;
    }
    this._tabs[role]['btn'].juice();
    this.select_tab(role);
    this.action.emit(id);
  }

  // ================================================================ anchors
  tab_button(role) {
    return dhas(this._tabs, role) ? this._tabs[role]['btn'] : null;
  }

  /** The open tab's HIRE button (null on another tab, at the cap or on COOKS). */
  hire_button(role = '') {
    if (dempty(this._hire)) {
      return null;
    }
    if (role !== '' && role !== this.tab) {
      return null;
    }
    return this._hire['btn'];
  }

  /** A cook row's HIRE COOK (COOKS tab only). */
  cook_hire_button(station) {
    for (const r of this._rows) {
      const d = r;
      if (str(dget(d, 'kind', '')) === 'cook' && str(dget(d, 'station', '')) === station) {
        return d['btn'];
      }
    }
    return null;
  }

  /** C6.5: the Munshi-ji ON / OFF switch's button that turns it the other way
   *  (null while the row or the switch is not shown). */
  munshi_toggle() {
    if (dempty(this._munshi) || !(dget(this._munshi, 'on_btn') instanceof UiButton)) {
      return null;
    }
    const on = bool(dget(Game.delegation_state(MUNSHI_KEY), 'on', true));
    return on ? this._munshi['off_btn'] : this._munshi['on_btn'];
  }

  /** Person i's UPGRADE on the open tab (role must match it). */
  upgrade_button(role, i) {
    if (role !== this.tab) {
      return null;
    }
    for (const r of this._rows) {
      const d = r;
      if (str(dget(d, 'kind', '')) === 'person' && int(dget(d, 'index', -1)) === i) {
        return d['btn'];
      }
    }
    return null;
  }

  // ================================================================ rows
  _signature() {
    return fmt('%s|%d|%d|%s|%s|%s|%s', this.tab, StaffRows.count('waiters'), Game.galla_count(),
      Game.built_station_ids().join(','), str(StaffRows.can_hire('waiters')), str(Game.can_hire_galla()),
      this._munshi_mode());
  }

  _clear() {
    for (const r of this._rows) {
      r['card'].queue_free();
    }
    this._rows.clear();
    if (!dempty(this._munshi)) {
      this._munshi['card'].queue_free();
      this._munshi = {};
    }
    if (!dempty(this._hire)) {
      this._hire['card'].queue_free();
      this._hire = {};
    }
    if (this._max_note != null) {
      this._max_note.queue_free();
      this._max_note = null;
    }
    if (this._section != null) {
      this._section.queue_free();
      this._section = null;
    }
  }

  _rebuild() {
    this._clear();
    let y = HIRE_Y;
    if (this.tab === 'cooks') {
      y = STATUS_Y + STATUS_H + 18.0;
      this._section = StaffRows.section(this._body, 'COOKS AT EACH COUNTER', y);
      y += 36.0;
      for (const sid of Game.built_station_ids()) {
        this._rows.append(this._make_cook_row(sid, y));
        y += StaffRows.COOK_ROW_H + GAP;
      }
    } else {
      if (this._munshi_mode() !== '') {
        this._make_munshi(y);
        y += MUNSHI_H + MUNSHI_GAP;
      }
      if (StaffRows.can_hire(this.tab)) {
        this._make_hire(y);
        y += StaffRows.HIRE_H + 22.0;
      } else {
        this._make_max_note(y);
        y += StaffRows.MAX_NOTE_H + 18.0;
      }
      this._section = StaffRows.section(this._body, this.tab === 'waiters' ? 'YOUR WAITERS' : 'YOUR CASHIERS', y);
      y += 36.0;
      const n = StaffRows.count(this.tab);
      for (let i = 0; i < n; i++) {
        this._rows.append(this._make_person_row(i, y));
        y += StaffRows.ROW_H + GAP;
      }
    }
    this._sig = this._signature();
    this._refresh_tabs();
    this._refresh_live(Game.stats());
    this.refresh();
  }

  _make_hire(y) {
    const card = this._row_card(y, StaffRows.HIRE_H);
    card.name = 'Hire_' + this.tab;
    const sb = card.get_theme_stylebox('panel');
    const ribbon = UiKit.pill(UiKit.MARIGOLD, new Vector2(122, 30));
    ribbon.name = 'BestNow';
    card.add_child(ribbon);
    ribbon.position = new Vector2(14, -15);
    UiKit.label_in(ribbon, StaffRows.RIBBON, new Vector2(0, -6), new Vector2(122, 42), 16, UiKit.MAROON_DARK);
    StaffRows.avatar(card, this.tab, new Vector2(18, 34), 84.0, 'plus');
    const title = this.tr('HIRE {role} {n}').format({ 'role': StaffRows.noun(this.tab), 'n': StaffRows.count(this.tab) + 1 });
    UiKit.label_in(card, title, new Vector2(118, 16), new Vector2(350, 40), StaffRows.fit_px(title, [26, 25, 24, 22], 346.0),
      UiKit.TEAL_DARK, HORIZONTAL_ALIGNMENT_LEFT);
    const eff = UiKit.para(card, '', new Vector2(118, 58), EFFECT_W, int(EFFECT_PX[0]), UiKit.INK, 2);
    eff.name = 'Effect';
    const btn = StaffRows.buy_button(card, 'HIRE', (StaffRows.HIRE_H - StaffRows.BTN_SIZE.y) * 0.5 - 2.0);
    btn.name = 'HireButton';
    btn.tapped.connect(this.cb('_on_hire'));
    this._hire = { 'card': card, 'sb': sb, 'btn': btn, 'effect': eff, 'ribbon': ribbon };
  }

  _make_max_note(y) {
    const n = new StaffRows.DashedNote(StaffRows.max_text(this.tab));
    n.name = 'MaxNote';
    this._body.add_child(n);
    UiKit.place(n, new Vector2(15, y), new Vector2(690, StaffRows.MAX_NOTE_H));
    this._max_note = n;
  }

  // ================================================================ Munshi-ji (C6.5)
  /** "" (no row: another tab, the tutorial, no delegation module), "locked"
   *  (the progress bar) or "unlocked" (the ON / OFF switch). */
  _munshi_mode() {
    if (this.tab !== 'waiters' || !Game.is_tutorial_done()) {
      return '';
    }
    const st = Game.delegation_state(MUNSHI_KEY);
    if (dempty(st)) {
      return '';
    }
    return bool(dget(st, 'unlocked', false)) ? 'unlocked' : 'locked';
  }

  /** The Munshi-ji row (story, 4 Nov: Rani's face and "RANI"): glyph, "MUNSHI-JI", "Claims finished task cards for
   *  you", then a progress bar with "12/20 claims" (locked) or the ON / OFF
   *  switch (unlocked). */
  _make_munshi(y) {
    const card = this._row_card(y, MUNSHI_H);
    card.name = 'Munshi';
    const ic = NarratorFace.make(MUNSHI_ICON);
    ic.position = new Vector2(16, (MUNSHI_H - MUNSHI_ICON) * 0.5 - 2.0);
    card.add_child(ic);
    const right_x = 690.0 - MUNSHI_RIGHT_W - 18.0;
    const text_w = right_x - MUNSHI_TEXT_X - 10.0;
    const title = UiKit.t(MUNSHI_TITLE);
    UiKit.label_in(card, title, new Vector2(MUNSHI_TEXT_X, 8), new Vector2(text_w, 36),
      StaffRows.fit_px(title, [23, 22, 21, 20], text_w), UiKit.TEAL_DARK, HORIZONTAL_ALIGNMENT_LEFT);
    const line = UiKit.t(MUNSHI_LINE);
    const lp = StaffRows.fit_lines_px(line, [18, 17, 16, 15], text_w, 1);
    const ll = UiKit.label_in(card, line, new Vector2(MUNSHI_TEXT_X, 44), new Vector2(text_w, 30), lp, UiKit.INK_SOFT,
      HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
    ll.clip_text = true;
    const m = { 'card': card, 'mode': this._munshi_mode() };
    if (str(m['mode']) === 'unlocked') {
      const seg_y = (MUNSHI_H - MUNSHI_SEG.y) * 0.5 - 2.0;
      const on_b = this._munshi_seg('ON', new Vector2(right_x, seg_y));
      const off_b = this._munshi_seg('OFF', new Vector2(right_x + MUNSHI_RIGHT_W - MUNSHI_SEG.x, seg_y));
      card.add_child(on_b);
      card.add_child(off_b);
      on_b.name = 'MunshiOn';
      off_b.name = 'MunshiOff';
      on_b.tapped.connect(bindv(this.cb('_on_munshi_toggle'), true));
      off_b.tapped.connect(bindv(this.cb('_on_munshi_toggle'), false));
      m['on_btn'] = on_b;
      m['off_btn'] = off_b;
    } else {
      const prog = UiKit.label_in(card, '', new Vector2(right_x, 10), new Vector2(MUNSHI_RIGHT_W, 30), 19, UiKit.TEAL_DARK);
      prog.name = 'Progress';
      const bg = UiKit.panel(new Color(0, 0, 0, 0.1), MUNSHI_BAR_H * 0.5);
      bg.name = 'Bar';
      card.add_child(bg);
      UiKit.place(bg, new Vector2(right_x, 48), new Vector2(MUNSHI_RIGHT_W, MUNSHI_BAR_H));
      const fill = UiKit.panel(UiKit.TEAL, MUNSHI_BAR_H * 0.5);
      bg.add_child(fill);
      UiKit.place(fill, Vector2.ZERO, new Vector2(MUNSHI_BAR_H, MUNSHI_BAR_H));
      m['progress'] = prog;
      m['bar_bg'] = bg;
      m['bar_fill'] = fill;
    }
    this._munshi = m;
    this._refresh_munshi();
  }

  _munshi_seg(caption, pos) {
    const b = new UiButton(caption, UiKit.TEAL, MUNSHI_SEG);
    b.set_font_sizes(20);
    b.radius = 14.0;
    b.lip_px = 5.0;
    b.press_sound = 'tap';
    b.position = pos;
    return b;
  }

  /** Progress "12/20 claims" and its bar, or which side of the switch is lit. */
  _refresh_munshi() {
    if (dempty(this._munshi)) {
      return;
    }
    const st = Game.delegation_state(MUNSHI_KEY);
    if (dhas(this._munshi, 'on_btn')) {
      const on = bool(dget(st, 'on', true));
      const on_b = this._munshi['on_btn'];
      const off_b = this._munshi['off_btn'];
      on_b.set_face(on ? UiKit.TEAL : TAB_OFF, on ? UiKit.TEAL_DARK : TAB_OFF.darkened(0.18));
      on_b.set_caption_color(on ? Color.WHITE : UiKit.TEAL_DARK, new Color(0, 0, 0, 0), on ? 7 : 0);
      off_b.set_face(!on ? MUNSHI_OFF : TAB_OFF, !on ? MUNSHI_OFF.darkened(0.3) : TAB_OFF.darkened(0.18));
      off_b.set_caption_color(!on ? Color.WHITE : UiKit.INK_SOFT, new Color(0, 0, 0, 0), !on ? 7 : 0);
      return;
    }
    const need = maxi(1, int(dget(st, 'needed', 20)));
    const n = clampi(int(dget(st, 'progress', 0)), 0, need);
    const t = UiKit.t(MUNSHI_PROGRESS).format({ 'n': n, 'total': need });
    const prog = this._munshi['progress'];
    if (prog.text !== t) {
      prog.text = t;
      prog.add_theme_font_size_override('font_size', StaffRows.fit_px(t, [19, 18, 17, 16], MUNSHI_RIGHT_W));
    }
    const fill = this._munshi['bar_fill'];
    const w = maxf(MUNSHI_BAR_H, MUNSHI_RIGHT_W * float(n) / float(need));
    fill.size = new Vector2(w, MUNSHI_BAR_H);
  }

  _on_munshi_toggle(on) {
    const id = 'munshi_toggle';
    if (dempty(this._munshi) || !this._allowed(id)) {
      return;
    }
    const bv = dget(this._munshi, on ? 'on_btn' : 'off_btn');
    const b = bv instanceof UiButton ? bv : null;
    const was = bool(dget(Game.delegation_state(MUNSHI_KEY), 'on', true));
    if (was === on) {
      return;
    }
    Game.delegate_set(MUNSHI_KEY, on);
    if (b != null) {
      b.juice();
    }
    this._refresh_munshi();
    this.action.emit(id);
  }

  _on_claims_changed(_v = null) {
    if (this.visible) {
      this._refresh_munshi();
    }
  }

  _make_person_row(i, y) {
    const card = this._row_card(y, StaffRows.ROW_H);
    const lvl = StaffRows.level_pill(card, Fmt.level(1), new Vector2(16, 9));
    StaffRows.avatar(card, this.tab, new Vector2(16, 40), 66.0, 'arrow_up');
    const nm = UiKit.person(this.tab === 'waiters' ? UiKit.waiter_name(i) : Game.galla_staff_name(i));
    const t = fmt('%s %d · %s', StaffRows.noun(this.tab), i + 1, nm);
    UiKit.label_in(card, t, new Vector2(100, 10), new Vector2(370, 38), StaffRows.fit_px(t, [23, 22, 21, 20], 366.0), UiKit.TEAL_DARK,
      HORIZONTAL_ALIGNMENT_LEFT);
    const desc = UiKit.label_in(card, '', new Vector2(100, 46), new Vector2(370, 28), 18, UiKit.INK_SOFT,
      HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
    const nl = UiKit.label_in(card, '', new Vector2(100, 74), new Vector2(370, 26), 17, StaffRows.NEW_COL, HORIZONTAL_ALIGNMENT_LEFT);
    nl.visible = false;
    // C3.4: "Bigger tray at Lv 15" / "Tray: 2 orders a trip" in the same slot
    // (the NEW line wins while it shows).
    const tray = UiKit.label_in(card, '', new Vector2(100, 74), new Vector2(370, 26), 17, StaffRows.TRAY_COL,
      HORIZONTAL_ALIGNMENT_LEFT);
    tray.name = 'Tray';
    tray.clip_text = true;
    tray.visible = false;
    const nd = dget(this._new, this.tab, {});
    if (!dempty(nd) && int(dget(nd, 'index', -1)) === i) {
      nl.text = str(dget(nd, 'text', 'NEW'));
      nl.add_theme_font_size_override('font_size', StaffRows.fit_px(nl.text, [17, 16, 15], 366.0));
      nl.visible = true;
      const sb = card.get_theme_stylebox('panel');
      sb.set_border_width_all(3);
      sb.border_width_bottom = 5;
      sb.border_color = UiKit.MARIGOLD;
    }
    const btn = StaffRows.buy_button(card, 'UPGRADE', (StaffRows.ROW_H - StaffRows.BTN_SIZE.y) * 0.5 - 2.0);
    btn.tapped.connect(bindv(this.cb('_on_upgrade'), i));
    return { 'card': card, 'kind': 'person', 'index': i, 'btn': btn, 'lvl': lvl, 'desc': desc, 'new': nl, 'tray': tray };
  }

  _make_cook_row(sid, y) {
    const card = this._row_card(y, StaffRows.COOK_ROW_H);
    card.name = 'Cooks_' + sid;
    const lvl = StaffRows.level_pill(card, Fmt.level(Game.station_level(sid)), new Vector2(16, 9));
    const col = UiKit.station_color(sid);
    const ic = new UiIcon(str(dget(UiKit.station_ui(sid), 'icon', 'kulhad')), new Vector2(66, 66), Color.WHITE, col.lerp(Color.WHITE, 0.55));
    ic.pad = 0.12;
    ic.position = new Vector2(16, 40);
    card.add_child(ic);
    const title = UiKit.label_in(card, '', new Vector2(100, 10), new Vector2(370, 38), 23, UiKit.TEAL_DARK, HORIZONTAL_ALIGNMENT_LEFT);
    const desc = UiKit.label_in(card, fmt(this.tr('+1 cook: more %s at once'), UiKit.station_unit_plural(sid)), new Vector2(100, 46),
      new Vector2(370, 28), 18, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
    const ribbon = UiKit.pill(UiKit.MARIGOLD, new Vector2(122, 30));
    card.add_child(ribbon);
    ribbon.position = new Vector2(470, -15);
    UiKit.label_in(ribbon, StaffRows.RIBBON, new Vector2(0, -6), new Vector2(122, 42), 16, UiKit.MAROON_DARK);
    ribbon.visible = false;
    // C2.5: the grey "Not the bottleneck now" pill over the title (left of
    // BEST NOW, so both can show).
    const grey = StaffRows.grey_ribbon(card, new Vector2(100, -StaffRows.GREY_RIBBON_H * 0.5), 250.0);
    const btn = StaffRows.buy_button(card, 'HIRE COOK', (StaffRows.COOK_ROW_H - StaffRows.BTN_SIZE.y) * 0.5 - 2.0);
    btn.tapped.connect(bindv(this.cb('_on_cook_hire'), sid));
    return { 'card': card, 'kind': 'cook', 'station': sid, 'btn': btn, 'lvl': lvl, 'title': title, 'desc': desc,
      'ribbon': ribbon, 'grey': grey, 'sb': card.get_theme_stylebox('panel') };
  }

  // ================================================================ refresh
  refresh() {
    for (const r of this._rows) {
      const d = r;
      if (str(d['kind']) === 'person') {
        const i = int(d['index']);
        if (this.tab === 'waiters') {
          d['lvl'].text = Fmt.level(UiKit.gint('waiter_level', [i], 1));
          d['desc'].text = fmt(this.tr('Walks %d%% faster each level'), int(roundf((StaffRows.speed_step() - 1.0) * 100.0)));
          this._refresh_tray(d);
        } else {
          d['lvl'].text = Fmt.level(Game.galla_level(i));
          d['desc'].text = this.tr('Bills {a} → {b} a minute').format(
            { 'a': fmt('%.1f', Game.galla_rate(i)), 'b': fmt('%.1f', StaffRows.galla_next_rate(i)) });
        }
      } else {
        const sid = str(d['station']);
        d['lvl'].text = Fmt.level(Game.station_level(sid));
        const t = this.tr('{counter} · cooks {n} of {max}').format({ 'counter': StaffRows.counter_word(sid),
          'n': int(Game.station_employees(sid)), 'max': UiKit.max_employees(sid) });
        const tl = d['title'];
        tl.text = t;
        tl.add_theme_font_size_override('font_size', StaffRows.fit_px(t, [23, 22, 21, 20], 366.0));
        this._refresh_cook_ribbon(d);
      }
    }
    this._refresh_munshi();
    this._refresh_buttons();
  }

  /** C3.4: a waiter row's tray line (hidden while the row's NEW line shows). */
  _refresh_tray(d) {
    const tv = dget(d, 'tray');
    const tl = tv instanceof Label ? tv : null;
    if (tl == null) {
      return;
    }
    const t = this.tab === 'waiters' ? StaffRows.tray_line(int(d['index'])) : '';
    if (tl.text !== t) {
      tl.text = t;
      tl.add_theme_font_size_override('font_size', StaffRows.fit_px(t, [17, 16, 15, 14], 366.0));
    }
    const nv = dget(d, 'new');
    const nl = nv instanceof Label ? nv : null;
    tl.visible = t !== '' && !(nl != null && nl.visible);
  }

  /** C2.5: the cook row's grey pill while a cook at that counter will not
   *  raise the takings (not on a counter whose cooks are all hired). */
  _refresh_cook_ribbon(d) {
    const gv = dget(d, 'grey');
    const g = gv instanceof Control ? gv : null;
    if (g == null) {
      return;
    }
    const sid = str(d['station']);
    g.visible = !Game.hire_maxed(sid) && StaffRows.help_ribbon(sid, 'cook') !== '';
  }

  _refresh_buttons() {
    for (const r of this._rows) {
      const d = r;
      const b = d['btn'];
      if (str(d['kind']) === 'person') {
        const i = int(d['index']);
        const maxed = this.tab === 'waiters' ? UiKit.gbool('waiter_level_maxed', [i], false) : Game.galla_level_maxed(i);
        if (maxed) {
          b.set_caption('MAX');
          b.set_cost('');
          b.set_affordable(false);
        } else {
          const c = this.tab === 'waiters' ? UiKit.gfloat('waiter_upgrade_cost', [i], 0.0) : Game.galla_upgrade_cost(i);
          b.set_caption('UPGRADE');
          b.set_cost(Fmt.price(c));
          b.set_affordable(Game.can_afford(c));
        }
      } else {
        const sid = str(d['station']);
        if (Game.hire_maxed(sid)) {
          b.set_caption('MAX');
          b.set_cost('');
          b.set_affordable(false);
        } else {
          const hc = Game.hire_cost(sid);
          b.set_caption('HIRE COOK');
          b.set_cost(Fmt.price(hc));
          b.set_affordable(Game.can_afford(hc));
        }
      }
    }
    if (!dempty(this._hire)) {
      const hb = this._hire['btn'];
      const cost = StaffRows.hire_cost(this.tab);
      hb.set_cost(Fmt.price(cost));
      hb.set_affordable(Game.can_afford(cost));
    }
  }

  _refresh_tabs(st = {}) {
    for (const role of ROLES) {
      const d = this._tabs[role];
      const b = d['btn'];
      const on = role === this.tab;
      b.set_face(on ? UiKit.TEAL : TAB_OFF, on ? UiKit.TEAL_DARK : TAB_OFF.darkened(0.18));
      const txt = on ? Color.WHITE : UiKit.TEAL_DARK;
      d['name'].add_theme_color_override('font_color', txt);
      const sub = d['sub'];
      sub.add_theme_color_override('font_color', on ? new Color(1, 1, 1, 0.9) : UiKit.INK_SOFT);
      sub.text = StaffRows.tab_sub(role);
      d['badge'].visible = StaffRows.role_problem(role, st);
    }
  }

  /** Status line, tab badges, the HIRE card's effect and its BEST NOW glow. */
  _refresh_live(st) {
    const s = StaffRows.status(this.tab, st);
    const eff = !dempty(this._hire) ? StaffRows.hire_effect(this.tab) : {};
    let head = str(s['head']);
    if (this.tab === 'waiters' && str(dget(eff, 'kind', '')) === 'wait') {
      // One number on the screen: the HIRE card's "Food waits 12 s now".
      head = fmt(this.tr('FOOD WAIT %s'), StaffRows.secs_word(float(eff['now'])));
    }
    this._status_sb.bg_color = StaffRows.tone_color(str(s['tone']));
    const t = fmt('[b]%s[/b]  · %s', head, s['tail']);
    if (this._status_text.text !== t) {
      this._status_text.text = t;
    }
    const best = StaffRows.best_hire();
    const best_role = str(dget(best, 'role', ''));
    if (!dempty(this._hire)) {
      const el = this._hire['effect'];
      const et = str(eff['text']);
      if (el.text !== et) {
        el.text = et;
        // C2.4: two lines at most (the font steps down for long Hindi).
        el.add_theme_font_size_override('font_size', StaffRows.fit_lines_px(et, EFFECT_PX, EFFECT_W, 2));
      }
      if (this.tab === 'waiters' && et !== this._logged_card) {
        this._logged_card = et;
        StaffRows.log_waiter_card(et);
      }
      const hot = best_role === this.tab;
      const sb = this._hire['sb'];
      sb.set_border_width_all(hot ? 3 : 0);
      sb.border_width_bottom = 5;
      sb.border_color = hot ? UiKit.MARIGOLD : UiKit.CARD.darkened(0.16);
      this._hire['ribbon'].visible = hot;
    }
    for (const r of this._rows) {
      const d = r;
      if (str(d['kind']) !== 'cook') {
        continue;
      }
      const on = best_role === 'cooks' && str(dget(best, 'station', '')) === str(d['station']);
      d['ribbon'].visible = on;
      const csb = d['sb'];
      csb.set_border_width_all(on ? 3 : 0);
      csb.border_width_bottom = 5;
      csb.border_color = on ? UiKit.MARIGOLD : UiKit.CARD.darkened(0.16);
      this._refresh_cook_ribbon(d);
    }
    this._refresh_munshi();
  }

  _on_poll() {
    this._poll_n += 1;
    if (this._poll_n % STATS_EVERY !== 1) {
      return;
    }
    if (this._signature() !== this._sig) {
      this._rebuild();
      return;
    }
    const st = Game.stats();
    this._refresh_tabs(st);
    this._refresh_live(st);
  }

  _on_game_changed(_v = null) {
    if (!this.visible) {
      return;
    }
    if (this._signature() !== this._sig) {
      this._rebuild();
    } else {
      this.refresh();
    }
  }

  // ================================================================ actions
  _on_hire() {
    if (dempty(this._hire)) {
      return;
    }
    const id = this.tab === 'waiters' ? 'waiter_hire' : 'galla_hire';
    if (!this._allowed(id)) {
      return;
    }
    const b = this._hire['btn'];
    const eff = StaffRows.hire_effect(this.tab);
    const ok = UiKit.gbool(this.tab === 'waiters' ? 'buy_waiter_hire' : 'buy_galla_hire', ['staff'], false);
    if (!ok) {
      b.deny();
      return;
    }
    b.juice();
    this._new[this.tab] = { 'index': StaffRows.count(this.tab) - 1, 'text': StaffRows.new_line(this.tab, eff) };
    this._rebuild();
    // The new row and the HIRE slot pop in.
    const fade = [];
    if (!this._rows.is_empty()) {
      fade.append(this._rows[this._rows.size() - 1]['card']);
    }
    fade.append(!dempty(this._hire) ? this._hire['card'] : this._max_note);
    for (const c of fade) {
      const cc = c instanceof Control ? c : null;
      if (cc == null) {
        continue;
      }
      cc.modulate = cc.modulate.with_a(0.0);
      cc.create_tween().tween_property(cc, 'modulate:a', 1.0, 0.15);
    }
    if (!this._rows.is_empty()) {
      const last = this._rows[this._rows.size() - 1]['card'];
      this.get_tree().create_timer(0.16).timeout.connect(() => {
        if (is_instance_valid(last)) {
          UiKit.punch(last, 1.03);
        }
      });
    }
    this.action.emit(id);
  }

  _on_upgrade(i) {
    const id = fmt(this.tab === 'waiters' ? 'waiter_upgrade_%d' : 'galla_upgrade_%d', i);
    if (!this._allowed(id)) {
      return;
    }
    const b = this.upgrade_button(this.tab, i);
    const ok = UiKit.gbool(this.tab === 'waiters' ? 'buy_waiter_upgrade' : 'buy_galla_upgrade', [i, 'staff'], false);
    if (ok) {
      this.refresh();
      if (b != null) {
        b.juice();
      }
      for (const r of this._rows) {
        const d = r;
        if (str(d['kind']) === 'person' && int(d['index']) === i) {
          this._flicker(d['lvl']);
          this._flicker(d['desc']);
        }
      }
      this.action.emit(id);
    } else if (b != null) {
      b.deny();
    }
  }

  _on_cook_hire(sid) {
    if (!this._allowed('hire')) {
      return;
    }
    const b = this.cook_hire_button(sid);
    if (Game.buy_hire(sid)) {
      this.refresh();
      if (b != null) {
        b.juice();
      }
      for (const r of this._rows) {
        const d = r;
        if (str(dget(d, 'station', '')) === sid) {
          this._flicker(d['title']);
        }
      }
      this.action.emit('hire');
    } else if (b != null) {
      b.deny();
    }
  }
}
