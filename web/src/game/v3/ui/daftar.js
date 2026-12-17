// Port of scripts/v3/ui/daftar.gd @ d9433ed+ (17 Dec 2026, Godot 4.7.2). Keep in step.
import {
  Control, Panel, ColorRect, RichTextLabel, HBoxContainer, VBoxContainer, BoxContainer,
  Color, Vector2, TextServer,
  HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_RIGHT, VERTICAL_ALIGNMENT_CENTER, NOTIFICATION_TRANSLATION_CHANGED,
  OS, print, str, int, float, bool, fmt, dget, dhas, dkeys, dclear, dempty, is_dict, is_bool, is_instance_valid,
  callable_valid, bindv, maxf, roundf,
} from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiButton } from './ui_button.js';
import { UiPattern } from './ui_pattern.js';
import { UiScroll } from './ui_scroll.js';
import { Fmt } from '../core/fmt.js';
import { Funnel } from '../core/funnel.js';

// DAFTAR (office) full-screen panel (spec 3.9, 3.13, 4.5, J14, J17, J18).
// Maroon bahi-khata header with ledger / abacus / stamp doodles and a
// truck-art trim, a tab row (wide pill = selected tab, round = the other),
// red X. Tabs:
//  BUILD  - intro card, then one row per station: check box when built,
//           "BUILD [note] cost" (grey when unaffordable), otherwise a lock and
//           the reason (Game.build_block_reason): "AFTER <NAME>", "NEEDS <n>
//           WAITERS" or "SOON" (menu expansion: right-aligned under the lock,
//           x 470..680, 18 px, stepping down to 16 / 14 px to fit 206 px).
//           Station menus (docs/v3-station-menus.md §8.2): a MENU line at
//           the bottom of each row ("MENU: Chai · Coffee (L25) · ...", the
//           locked dishes at 70 % alpha), drawn only once the tutorial is
//           done, so the tutorial's Daftar is unchanged.
//  HISAAB - colour-coded stat rows (Game.stats() tones; TOP DISH is a plain
//           text row) and a summary card per built station. Scrolls with
//           rubber-band overscroll.
//
// UX fix (docs/ux_audit/build-contract.md 4.7, A1.3 / A5 / D1): the title is
// the English function word with the Hindi as a small subtitle ("BUILD
// daftar" / "STATS hisaab"), the tabs are two equal captioned pills (BUILD,
// STATS; tab ids stay "build" / "hisaab"), plain intros, "(Lv 25)" in the
// MENU lines, CASHIER for galla in the stat rows and PRICE / MAX INCOME /
// MAX SERVED on the station cards. A row whose build waits on waiters
// ("waiters:<n>") keeps its greyed BUILD price (a tap shakes), adds the red
// "Needs 2 waiters (you have 1)" line and a teal HIRE WAITER › button that
// emits action("open_waiters") (UiRoot closes BUILD and opens WAITERS).
//
// Round 2 step 2 (docs/round2/ui-proposal.md §3.5; owner decisions 4 and 5):
// BUILD covers counters AND tables (the SEATING panel is retired).
//  - A TABLES row right under the intro: "TABLES" / "2 of 5 built · 4 seats
//    each" / BUILD + price (a check and "All 5 tables built" at the cap).
//    action("seating_add") after a table is built (UiRoot closes BUILD and
//    shows the new table); anchor table_button() ("daftar_build_table");
//    focus_tables() flashes it (BUILD › TABLES from the counter sheet's
//    seats banner, the NEXT chip, a built table, the "Seats full!" pill).
//  - A waiter-blocked row reads "Needs 3 waiters (you have 2)" with a teal
//    STAFF › (still action "open_waiters": UiRoot opens STAFF › WAITERS).
//  - STATS (the tab inside BUILD until the kadai) gains SEATS IN USE next to
//    SEATS FULL and TRAVELLERS LOST (the old SEATING panel's three numbers).
//
// Core and feel (W2-ROOT, build plan C2.1 / C5.2 / C5.3 / C6.1 / C6.3):
//  - STATS: TRAVELLERS LOST (nobody leaves unpaid any more, C2.1) is now the
//    neutral "ONE MORE TABLE · +{money}/min" (Game.preview_table(); "MAX"
//    once every table is built).
//  - BUILD gains rows after the counters: HIGHWAY SIGNBOARD (C5.3: "Level
//    {n}/{max}", the honest "+{money}/min" or "Not the bottleneck now", lock
//    "AFTER KADAI", "BIGGEST BOARD ON THE HIGHWAY" at the top level; BUILD /
//    UPGRADE + price, action "signboard_buy"), then FAMILY DHABA before the
//    renovation (C5.2 / C6.1: shown from the start, the tutorial's BUILD beat
//    included, "Dishes {n}/{total}", SEE + price, action "see_renovation")
//    or NH 48 · RAJASTHAN after it until the move (C6.3: "Counters at Lv
//    100: {n}/4", action "see_move"). UiRoot opens the carry-over popup.
//    Anchors row_button("signboard" | "renovation" | "move"); focus_row()
//    flashes a row like focus_tables(). Gate ids: "signboard_buy",
//    "build_row_renovation", "build_row_move".
//  - Prints "[ui] build rows: <id> <state>, ..." each time the BUILD tab
//    opens (debug).
//
// Language (launch blockers track B): English literals on labels are msgids
// (auto-translated); composed lines use tr() / UiKit.t(); in Hindi the title
// is the Hindi word alone ("दफ़्तर" / "हिसाब", UiKit.TitleGroup). The panel
// rebuilds its rows on every open and tab change, so a language switch
// shows on the next open (and at once if it is open: _notification).

const HEADER_EXTRA = 240.0;
// Soft launch analytics: once-per-install funnel events.
// (const Funnel := preload("res://scripts/v3/core/funnel.gd"): the import above.)
// Lock reason label in a station row (menu expansion §6): card rect, sizes.
const REASON_POS = new Vector2(470.0, 70.0);
const REASON_SIZE = new Vector2(210.0, 40.0);
const REASON_PX = [18, 16, 14];
const REASON_MAX_W = 206.0;
const ROW_TITLE_W = 360.0;
// MENU line of a BUILD row (station menus §8.2): below the two description
// lines, the full card width up to the check / lock column, 14 px stepping
// down to 12 so the longest line ("MENU: Egg Bhurji · Dal Makhani (L25) ·
// ...") never clips; the row grows ROW_H -> ROW_H_MENU while it shows.
const ROW_H = 128.0;
const ROW_H_MENU = 148.0;
// Waiter-blocked row (A1.3): +44 px for the red line and HIRE WAITER ›.
const ROW_H_BLOCKED = ROW_H_MENU + 44.0;
const NEED_POS = new Vector2(103.0, 151.0);
const NEED_PX = 20;
const HIRE_W_POS = new Vector2(471.0, 137.0);
const HIRE_W_SIZE = new Vector2(196.0, 46.0);
const BUILD_POS = new Vector2(471.0, 17.0);
const BUILD_SIZE = new Vector2(196.0, 62.0);
// Tabs (A5): two equal pills.
const TAB_SIZE = new Vector2(262, 66);
const TAB_BUILD_X = 60.0;
const TAB_STATS_X = 338.0;
const TAB_Y = 264.0;
const TAB_OFF = new Color(1.0, 0.93, 0.85);
const MENU_POS = new Vector2(118.0, 108.0);
const MENU_SIZE = new Vector2(546.0, 24.0);
const MENU_PX = [14, 13, 12];
const MENU_LOCKED_ALPHA = 0.7;
// [Game.stats() key(s) ("a|b" = first present wins), label, icon, format].
// A row whose keys are all missing shows "--" (CORE adds the seating /
// waiter stats in parallel).
const STAT_ROWS = [
  ['earning_per_traveller', 'EARNING PER TRAVELLER', 'note', 'money'],
  ['travellers_inside', 'TRAVELLERS INSIDE', 'people', 'int'],
  ['serving_capacity', 'SERVING CAPACITY', 'people', 'per_min'],
  ['parking_usage', 'TRUCK PARKING', 'truck', 'pct'],
  ['seats_in_use', 'SEATS IN USE', 'charpai', 'seats'],
  ['seats_full|seats_full_pct|seats_busy', 'SEATS FULL', 'charpai', 'pct'],
  ['avg_food_wait|food_wait|avg_serve_wait', 'AVG FOOD WAIT', 'tray', 'wait'],
  ['top_dish', 'TOP DISH', 'tray', 'text'],
  ['avg_galla_line', 'AVG CASHIER LINE', 'people', 'dec1'],
  ['avg_galla_wait', 'AVG CASHIER WAIT', 'clock', 'secs'],
  // C2.1: nobody is lost any more; what one more table would add instead
  // (Game.preview_table(), neutral tone).
  ['one_more_table', 'ONE MORE TABLE', 'table_plus', 'table_gain'],
];
// Local tone thresholds [warn, bad] for rows Game.stats() has no tone for.
const FALLBACK_TONES = {
  'seats_full': [0.5, 0.85],
  'seats_full_pct': [0.5, 0.85],
  'seats_busy': [0.5, 0.85],
  'avg_food_wait': [8.0, 15.0],
  'food_wait': [8.0, 15.0],
  'avg_serve_wait': [8.0, 15.0],
  'travellers_lost': [1.0, 1.0e9],
  'lost': [1.0, 1.0e9],
  'lost_travellers': [1.0, 1.0e9],
};

export class Daftar extends Control {
  static HEADER_EXTRA = HEADER_EXTRA;
  static get Funnel() { return Funnel; }
  static REASON_POS = REASON_POS;
  static REASON_SIZE = REASON_SIZE;
  static REASON_PX = REASON_PX;
  static REASON_MAX_W = REASON_MAX_W;
  static ROW_TITLE_W = ROW_TITLE_W;
  static ROW_H = ROW_H;
  static ROW_H_MENU = ROW_H_MENU;
  static ROW_H_BLOCKED = ROW_H_BLOCKED;
  static NEED_POS = NEED_POS;
  static NEED_PX = NEED_PX;
  static HIRE_W_POS = HIRE_W_POS;
  static HIRE_W_SIZE = HIRE_W_SIZE;
  static BUILD_POS = BUILD_POS;
  static BUILD_SIZE = BUILD_SIZE;
  static TAB_SIZE = TAB_SIZE;
  static TAB_BUILD_X = TAB_BUILD_X;
  static TAB_STATS_X = TAB_STATS_X;
  static TAB_Y = TAB_Y;
  static TAB_OFF = TAB_OFF;
  static MENU_POS = MENU_POS;
  static MENU_SIZE = MENU_SIZE;
  static MENU_PX = MENU_PX;
  static MENU_LOCKED_ALPHA = MENU_LOCKED_ALPHA;
  static STAT_ROWS = STAT_ROWS;
  static FALLBACK_TONES = FALLBACK_TONES;

  gate = null;
  tab = 'build';
  close_button = null;
  build_tab = null;
  hisaab_tab = null;

  _bg = null;
  _header = null;
  _header_pat = null;
  _band = null;
  _title = null;
  _tab_badge = null;
  _scroll = null;
  _build_rows = {};   // id -> {btn, check, card}
  _stat_rows = [];    // [{key, kind, sb, value}]
  _summary_rows = {}; // id -> {value, profit, cap, lvl}
  /** The TABLES row: {card, sb, btn, check, sub}. */
  _table_row = {};
  /** Core and feel: the rows after the counters, kind ("signboard" |
   *  "renovation" | "move") -> {card, sb, btn, lock, soon, line, gain, kind}. */
  _extra_rows = {};
  _poll = 0.0;
  _fade_tw = null;
  _top = 40.0;
  _closing = false;

  constructor() {
    super();
    // Emitted after a successful build: "build_<id>" (action).
    this.add_signals('close_pressed', 'action', 'tab_changed');
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.visible = false;
  }

  _notification(what) {
    if (what === NOTIFICATION_TRANSLATION_CHANGED && this.is_node_ready() && this.visible) {
      this._rebuild_content();
    }
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    this._layout();
    Game.cash_changed.connect(this.cb('_on_cash_changed'));
    Game.building_built.connect(this.cb('_on_built'));
    Game.waiter_changed.connect(this.cb('_on_waiters_changed'));
    Game.station_changed.connect(this.cb('_on_station_changed'));
    Game.menu_unlocked.connect(this.cb('_on_menu_unlocked'));
    UiKit.gconnect('seating_changed', this.cb('_on_seating_changed'));
    Game.signboard_changed.connect(this.cb('_on_signboard_changed'));
    UiKit.gconnect('watch_changed', this.cb('_on_watch_changed'));
    this.set_process(false);
  }

  // ================================================================ open / close
  open(p_tab = 'build') {
    this._closing = false;
    this.visible = true;
    if (this._fade_tw != null && this._fade_tw.is_valid()) {
      this._fade_tw.kill();
    }
    this.modulate = this.modulate.with_a(0.0);
    this._fade_tw = this.create_tween();
    this._fade_tw.tween_property(this, 'modulate:a', 1.0, 0.12);
    this.select_tab(p_tab === 'hisaab' ? p_tab : 'build', true);
    this.set_process(true);
    if (this.tab === 'build' && OS.is_debug_build()) {
      print(fmt('[ui] build rows: %s', this.build_rows_line()));
    }
  }

  close() {
    if (!this.visible || this._closing) {
      return;
    }
    this._closing = true;
    if (this._fade_tw != null && this._fade_tw.is_valid()) {
      this._fade_tw.kill();
    }
    this._fade_tw = this.create_tween();
    this._fade_tw.tween_property(this, 'modulate:a', 0.0, 0.15);
    this._fade_tw.tween_callback(this.cb('_on_closed'));
  }

  is_open() {
    return this.visible && !this._closing;
  }

  _on_closed() {
    this.visible = false;
    this._closing = false;
    this.set_process(false);
  }

  select_tab(p_tab, staged = false) {
    this.tab = p_tab;
    this._layout_tabs();
    this._rebuild_content();
    this._scroll.scroll_to_top();
    const rows = this._scroll.content.get_children();
    for (let i = 0; i < rows.size(); i++) {
      const c = rows[i] instanceof Control ? rows[i] : null;
      if (c == null) {
        continue;
      }
      c.modulate = c.modulate.with_a(0.0);
      const d = staged ? (i === 0 ? 0.0 : 0.17 + 0.1 * float(i - 1)) : 0.03 * float(i);
      c.create_tween().tween_property(c, 'modulate:a', 1.0, 0.12).set_delay(d);
    }
    this.tab_changed.emit(this.tab);
  }

  /** Tutorial anchor: the BUILD button of a station row. */
  build_button(id) {
    if (dhas(this._build_rows, id)) {
      const d = this._build_rows[id];
      const b = d['btn'];
      if (b != null && b.visible) {
        return b;
      }
    }
    return null;
  }

  /** The TABLES row's BUILD button (null on STATS or at the cap). */
  table_button() {
    if (dempty(this._table_row) || this.tab !== 'build') {
      return null;
    }
    const b = this._table_row['btn'];
    return b != null && b.visible ? b : null;
  }

  /** BUILD › TABLES: the BUILD tab, scrolled to the top, the TABLES row's
   *  border flashing marigold. */
  focus_tables() {
    if (this.tab !== 'build') {
      this.select_tab('build');
    }
    if (dempty(this._table_row)) {
      return;
    }
    const card = this._table_row['card'];
    const sb = this._table_row['sb'];
    sb.set_border_width_all(4);
    sb.border_width_bottom = 6;
    sb.border_color = UiKit.MARIGOLD;
    this.get_tree().create_timer(0.3).timeout.connect(() => {
      if (is_instance_valid(card) && card.is_visible_in_tree()) {
        UiKit.punch(card, 1.03);
      }
    });
    this.get_tree().create_timer(2.4).timeout.connect(() => {
      if (is_instance_valid(card)) {
        sb.set_border_width_all(0);
        sb.border_width_bottom = 5;
        sb.border_color = UiKit.CARD.darkened(0.16);
      }
    });
  }

  /** The waiter-blocked row's STAFF › button (null when not shown). */
  hire_waiter_button(id) {
    if (dhas(this._build_rows, id)) {
      const d = this._build_rows[id];
      const b = dget(d, 'hire', null);
      if (b != null && b.visible) {
        return b;
      }
    }
    return null;
  }

  // ================================================================ build
  _build() {
    this._bg = UiKit.panel(UiKit.BODY, 0.0, 0, new Color(0, 0, 0, 0), true);
    this.add_child(this._bg);
    this._header = UiKit.panel(UiKit.MAROON, 0.0);
    this.add_child(this._header);
    this._header_pat = new UiPattern('doodles', ['ledger', 'abacus', 'stamp', 'inkpot', 'coin'], new Color(1, 1, 1, 0.1), 112.0);
    this._header_pat.bake = true;
    this._header.add_child(this._header_pat);
    this._band = new UiPattern('truck_band');
    this._band.bake = true;
    this._header.add_child(this._band);
    this._title = new UiKit.TitleGroup('BUILD', 'daftar', 46, UiKit.MAROON_DARK);
    this.add_child(this._title);

    this.build_tab = this._make_tab('BUILD', 'hammer');
    this.build_tab.tapped.connect(bindv(this.cb('_on_tab'), 'build'));
    this.hisaab_tab = this._make_tab('STATS', 'hisaab');
    this.hisaab_tab.tapped.connect(bindv(this.cb('_on_tab'), 'hisaab'));
    this._tab_badge = new UiIcon('excl', new Vector2(28, 28), Color.WHITE, UiKit.BADGE_RED);
    this._tab_badge.pad = 0.25;
    this._tab_badge.position = new Vector2(-6, -8);
    this.build_tab.add_child(this._tab_badge);

    this.close_button = UiKit.close_button(58.0);
    this.close_button.tapped.connect(this.cb('_on_close'));
    this.add_child(this.close_button);

    this._scroll = new UiScroll();
    this.add_child(this._scroll);
  }

  _make_tab(caption, glyph) {
    const b = new UiButton(caption, UiKit.CARD, TAB_SIZE);
    b.set_caption_color(UiKit.TEAL_DARK, new Color(0, 0, 0, 0), 0);
    b.set_font_sizes(26);
    b.set_glyph_inline(glyph, new Vector2(40, 40));
    b.lip_px = 5.0;
    b.press_sound = 'tap';
    this.add_child(b);
    return b;
  }

  _layout() {
    const vp = this.get_viewport().get_visible_rect().size;
    this._top = UiKit.hud_top(this.get_viewport());
    const head_h = this._top + HEADER_EXTRA;
    UiKit.place(this._bg, Vector2.ZERO, vp);
    UiKit.place(this._header, Vector2.ZERO, new Vector2(vp.x, head_h));
    UiKit.place(this._header_pat, Vector2.ZERO, new Vector2(vp.x, head_h));
    UiKit.place(this._band, new Vector2(0, head_h - 14.0), new Vector2(vp.x, 14));
    UiKit.place(this._title, new Vector2(0, this._top + 70.0), new Vector2(vp.x, 60));
    this.close_button.position = new Vector2(vp.x - 66.0 - 29.0, this._top + 190.0 - 29.0);
    const cx = (vp.x - UiKit.DESIGN_W) * 0.5;
    UiKit.place(this._scroll, new Vector2(cx + 15.0, head_h + 16.0), new Vector2(690, maxf(vp.y - head_h - 16.0, 100.0)));
    this._layout_tabs();
  }

  /** A5: two equal captioned pills, BUILD (60, 264) and STATS (338, 264); the
   *  selected one is white, the other cream. The title follows the tab (D1). */
  _layout_tabs() {
    const vp = this.get_viewport().get_visible_rect().size;
    const cx = (vp.x - UiKit.DESIGN_W) * 0.5;
    const y = this._top + (TAB_Y - 110.0);
    this._shape_tab(this.build_tab, this.tab === 'build', new Vector2(cx + TAB_BUILD_X, y), TAB_SIZE);
    this._shape_tab(this.hisaab_tab, this.tab === 'hisaab', new Vector2(cx + TAB_STATS_X, y), TAB_SIZE);
    if (this.tab === 'build') {
      this._title.set_text('BUILD', 'daftar');
    } else {
      this._title.set_text('STATS', 'hisaab');
    }
    this._refresh_badge();
  }

  _shape_tab(b, selected, pos, sz) {
    b.custom_minimum_size = sz;
    b.size = sz;
    b.position = pos;
    b.radius = sz.y * 0.5;
    b.set_caption(this._tab_caption(b));
    b.set_face(selected ? UiKit.CARD : TAB_OFF);
  }

  _tab_caption(b) {
    return b === this.build_tab ? 'BUILD' : 'STATS';
  }

  // ================================================================ content
  _rebuild_content() {
    for (const c of this._scroll.content.get_children()) {
      this._scroll.content.remove_child(c);
      c.queue_free();
    }
    dclear(this._build_rows);
    this._stat_rows.clear();
    dclear(this._summary_rows);
    this._table_row = {};
    dclear(this._extra_rows);
    if (this.tab === 'build') {
      this._build_tab_content();
    } else {
      this._hisaab_tab_content();
      this._refresh_stats();
    }
  }

  _intro_card(title, icon_name, text, h) {
    const card = UiKit.card(UiKit.CARD, 18.0, 5);
    card.custom_minimum_size = new Vector2(690, h);
    const tile = UiKit.panel(UiKit.TEAL_LIGHT, 18.0);
    card.add_child(tile);
    UiKit.place(tile, new Vector2(20, 22), new Vector2(120, 120));
    const ic = new UiIcon(icon_name, new Vector2(100, 100));
    ic.position = new Vector2(10, 10);
    tile.add_child(ic);
    const t = UiKit.label_in(card, title, new Vector2(164, 10), new Vector2(300, 52), 36, UiKit.TEAL_DARK, HORIZONTAL_ALIGNMENT_LEFT);
    const underline = new ColorRect();
    underline.color = UiKit.SAFFRON;
    underline.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    card.add_child(underline);
    const tw = UiKit.font_bold().get_string_size(this.tr(title), HORIZONTAL_ALIGNMENT_LEFT, -1, 36).x;
    UiKit.place(underline, new Vector2(166, t.position.y + 50.0), new Vector2(tw, 5));
    UiKit.para(card, text, new Vector2(164, 70), 500.0, 19, UiKit.INK_SOFT, 3);
    return card;
  }

  _build_tab_content() {
    this._scroll.content.add_child(this._intro_card('BUILD', 'blueprint',
      'Build new counters and tables. Each counter adds a dish to every order.', 172.0));
    // Dhaba growth step 3 (6 Nov): before the dhaba, the next stage leads the list.
    if (bool(dget(Game.growth_state(), 'shown', false))) {
      this._scroll.content.add_child(this._grow_row());
    }
    this._scroll.content.add_child(this._tables_row());
    for (const id of Game.station_ids()) {
      this._scroll.content.add_child(this._station_row(id));
    }
    // Core and feel: after the counters, the signboard, then the next promotion
    // (rows below the tandoor's, so the tutorial's BUILD beat is unchanged).
    this._scroll.content.add_child(this._signboard_row());
    // 8 Dec: the CHOWKIDAR (the away limit), when the economy sells it.
    if (int(dget(Daftar._watch_state(), 'max', 0)) > 0) {
      this._scroll.content.add_child(this._watch_row());
    }
    const pk = Daftar.promo_kind();
    if (pk !== '') {
      this._scroll.content.add_child(this._promo_row(pk));
    }
  }

  _station_row(id) {
    const card = UiKit.card(UiKit.CARD, 16.0, 5);
    card.custom_minimum_size = new Vector2(690, ROW_H);
    const col = UiKit.station_color(id);
    const ui = UiKit.station_ui(id);
    const ic = new UiIcon(str(dget(ui, 'icon', 'kulhad')), new Vector2(86, 86), Color.WHITE, col.lerp(Color.WHITE, 0.55));
    ic.position = new Vector2(16, 21);
    card.add_child(ic);
    const title = UiKit.station_title(id);
    UiKit.label_in(card, title, new Vector2(118, 8), new Vector2(ROW_TITLE_W, 44), Daftar._fit_px(title, [24, 22, 20, 18], ROW_TITLE_W - 4.0),
      UiKit.TEAL_DARK, HORIZONTAL_ALIGNMENT_LEFT);
    const desc = UiKit.station_build_desc(id);
    UiKit.para(card, desc, new Vector2(118, 50), 345.0, Daftar._desc_px(desc, 345.0), UiKit.INK_SOFT, 3);
    const check = new UiIcon('check', new Vector2(66, 66), Color.WHITE, UiKit.GAIN);
    check.bg_shape = 'rounded';
    check.pad = 0.18;
    check.position = new Vector2(690.0 - 66.0 - 30.0, 31.0);
    card.add_child(check);
    // (Created at its final size: a Control outside the tree keeps its cached
    // minimum size, so shrinking it later would not take before it enters.)
    const blocked_now = Game.build_block_reason(id).begins_with('waiters:');
    const btn = new UiButton('BUILD', UiKit.SAFFRON, blocked_now ? BUILD_SIZE : new Vector2(196, 72));
    btn.set_font_sizes(20, 24);
    btn.big_ring = true;
    btn.press_sound = 'build_done';
    card.add_child(btn);
    btn.position = new Vector2(690.0 - 196.0 - 18.0, 28.0);
    btn.tapped.connect(bindv(this.cb('_on_build'), id));
    // A1.3: the waiter-blocked extras (hidden unless "waiters:<n>").
    const need = UiKit.label_in(card, '', NEED_POS.sub(new Vector2(0, 4)), new Vector2(360, 30), NEED_PX, UiKit.BAD,
      HORIZONTAL_ALIGNMENT_LEFT);
    need.visible = false;
    const hire = new UiButton('STAFF ›', UiKit.TEAL, HIRE_W_SIZE);
    hire.set_font_sizes(20);
    hire.lip_px = 5.0;
    hire.radius = 14.0;
    hire.press_sound = 'tap';
    card.add_child(hire);
    hire.position = HIRE_W_POS;
    hire.visible = false;
    hire.tapped.connect(bindv(this.cb('_on_hire_waiter'), id));
    const lock = new UiIcon('lock', new Vector2(50, 50));
    lock.position = new Vector2(690.0 - 50.0 - 38.0, 22.0);
    card.add_child(lock);
    const soon = UiKit.label_in(card, 'SOON', REASON_POS, REASON_SIZE, int(REASON_PX[0]), UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_RIGHT);
    soon.clip_text = true;
    // Station menus §8.2: the MENU line (hidden until the tutorial is done).
    const menu = new RichTextLabel();
    menu.name = 'MenuLine';
    menu.bbcode_enabled = true;
    menu.fit_content = false;
    menu.scroll_active = false;
    menu.autowrap_mode = TextServer.AUTOWRAP_OFF;
    menu.clip_contents = true;
    menu.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    menu.add_theme_font_override('normal_font', UiKit.font_body());
    menu.add_theme_font_size_override('normal_font_size', int(MENU_PX[0]));
    menu.add_theme_color_override('default_color', UiKit.INK_SOFT);
    menu.visible = false;
    card.add_child(menu);
    UiKit.place(menu, MENU_POS, MENU_SIZE);
    this._build_rows[id] = { 'btn': btn, 'check': check, 'lock': lock, 'soon': soon, 'card': card, 'menu': menu,
      'need': need, 'hire': hire };
    this._refresh_build_row(id);
    return card;
  }

  /** "MENU: Chai · Coffee (Lv 25) · Green Tea (Lv 50) · Kesar Doodh (Lv 100)"
   *  as BBCode; the locked dishes at MENU_LOCKED_ALPHA. */
  static menu_line_bbcode(id) {
    return str(Daftar._menu_line(id)[1]);
  }

  /** [plain text, BBCode] of the MENU line ("" / "" without a menu). */
  static _menu_line(id) {
    const ids = Game.dish_ids(id);
    if (ids.is_empty()) {
      return ['', ''];
    }
    const n = Game.dishes_unlocked(id);
    const faded = UiKit.INK_SOFT.copy();
    faded.a = MENU_LOCKED_ALPHA;
    const plain = [];
    const parts = [];
    for (let k = 0; k < ids.size(); k++) {
      const title = UiKit.dish_title(id, ids[k]);
      if (k < n) {
        plain.append(title);
        parts.append(title);
      } else {
        const locked = fmt('%s (%s)', title, Fmt.level(Game.dish_unlock_level(id, ids[k])));
        plain.append(locked);
        parts.append(fmt('[color=#%s]%s[/color]', faded.to_html(true), locked));
      }
    }
    const head = UiKit.t('MENU:') + ' ';
    return [head + plain.join(' · '), head + parts.join(' · ')];
  }

  /** Largest of MENU_PX at which the plain MENU line fits MENU_SIZE.x. */
  static _menu_px(plain) {
    const f = UiKit.font_body();
    for (const v of MENU_PX) {
      const px = int(v);
      if (f == null || f.get_string_size(plain, HORIZONTAL_ALIGNMENT_LEFT, -1, px).x <= MENU_SIZE.x - 4.0) {
        return px;
      }
    }
    return int(MENU_PX[MENU_PX.size() - 1]);
  }

  _refresh_build_row(id) {
    if (!dhas(this._build_rows, id)) {
      return;
    }
    const d = this._build_rows[id];
    const btn = d['btn'];
    const check = d['check'];
    const lock = d['lock'];
    const soon = d['soon'];
    const built = Game.is_built(id);
    const can = Game.can_build(id);
    const reason = Game.build_block_reason(id);
    const waiters = reason.begins_with('waiters:');
    const need = dget(d, 'need', null);
    const hire = dget(d, 'hire', null);
    check.visible = built;
    btn.visible = can || waiters;
    lock.visible = !built && !can && !waiters;
    soon.visible = lock.visible;
    if (soon.visible) {
      const txt = Daftar.reason_text(id);
      if (soon.text !== txt) {
        soon.text = txt;
        soon.add_theme_font_size_override('font_size', Daftar._fit_px(txt, REASON_PX, REASON_MAX_W));
      }
    }
    if (can || waiters) {
      const cost = Game.build_cost(id);
      btn.set_cost(Fmt.price(cost));
      btn.set_affordable(can && Game.can_afford(cost));
    }
    if (waiters) {
      btn.position = BUILD_POS;
      btn.custom_minimum_size = BUILD_SIZE;
      btn.size = BUILD_SIZE;
    } else {
      btn.custom_minimum_size = new Vector2(196, 72);
      btn.size = new Vector2(196, 72);
      btn.position = new Vector2(690.0 - 196.0 - 18.0, 28.0);
    }
    if (need != null) {
      need.visible = waiters;
      if (waiters) {
        need.text = this.tr('Needs {n} waiters (you have {have})').format({ 'n': int(reason.substr(8)), 'have': Game.waiter_count() });
      }
    }
    if (hire != null) {
      hire.visible = waiters;
    }
    const menu = dget(d, 'menu', null);
    if (menu != null) {
      const show = Game.is_tutorial_done();
      menu.visible = show;
      const card = d['card'];
      card.set_indexed('custom_minimum_size:y', waiters ? ROW_H_BLOCKED : (show ? ROW_H_MENU : ROW_H));
      if (show) {
        const line = Daftar._menu_line(id);
        const bb = str(line[1]);
        if (menu.text !== bb) {
          menu.add_theme_font_size_override('normal_font_size', Daftar._menu_px(str(line[0])));
          menu.text = bb;
        }
      }
    }
  }

  /** TABLES (round 2 step 2): "TABLES" / "2 of 5 built · 4 seats each" /
   *  BUILD + price; a check at the cap. */
  _tables_row() {
    const card = UiKit.card(UiKit.CARD, 16.0, 5);
    card.name = 'TablesRow';
    card.custom_minimum_size = new Vector2(690, ROW_H);
    const ic = new UiIcon('table_set', new Vector2(86, 86), Color.WHITE, UiKit.MEHNDI_LIGHT);
    ic.pad = 0.1;
    ic.position = new Vector2(16, 21);
    card.add_child(ic);
    UiKit.label_in(card, 'TABLES', new Vector2(118, 8), new Vector2(ROW_TITLE_W, 44), 24, UiKit.TEAL_DARK, HORIZONTAL_ALIGNMENT_LEFT);
    const sub = UiKit.label_in(card, '', new Vector2(118, 50), new Vector2(345, 28), 18, UiKit.INK, HORIZONTAL_ALIGNMENT_LEFT,
      0, UiKit.INK, 'body');
    // C2.1: nobody leaves any more (travellers wait at the gate, passing
    // vehicles drive on); the line is seating.info's first sentence (plan 5.1).
    UiKit.label_in(card, 'More tables, more travellers.', new Vector2(118, 80), new Vector2(345, 26), 16, UiKit.INK_SOFT,
      HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
    const check = new UiIcon('check', new Vector2(66, 66), Color.WHITE, UiKit.GAIN);
    check.bg_shape = 'rounded';
    check.pad = 0.18;
    check.position = new Vector2(690.0 - 66.0 - 30.0, 31.0);
    card.add_child(check);
    const btn = new UiButton('BUILD', UiKit.SAFFRON, new Vector2(196, 72));
    btn.name = 'BuildTable';
    btn.set_font_sizes(20, 24);
    btn.big_ring = true;
    btn.press_sound = 'build_done';
    card.add_child(btn);
    btn.position = new Vector2(690.0 - 196.0 - 18.0, 28.0);
    btn.tapped.connect(this.cb('_on_build_table'));
    this._table_row = { 'card': card, 'sb': card.get_theme_stylebox('panel'), 'btn': btn, 'check': check, 'sub': sub };
    this._refresh_table_row();
    return card;
  }

  _refresh_table_row() {
    if (dempty(this._table_row)) {
      return;
    }
    const n = UiKit.gint('table_count', [], 0);
    const m = UiKit.gint('table_max', [], 5);
    const per = UiKit.seats_per_table();
    const btn = this._table_row['btn'];
    const maxed = n >= m;
    this._table_row['check'].visible = maxed;
    btn.visible = !maxed;
    const sub = this._table_row['sub'];
    if (maxed) {
      sub.text = this.tr('All {m} tables built · {s} seats').format({ 'm': m, 's': n * per });
    } else {
      sub.text = this.tr('{n} of {m} built · {per} seats each').format({ 'n': n, 'm': m, 'per': per });
      const c = UiKit.gfloat('table_cost', [], 0.0);
      btn.set_cost(Fmt.price(c));
      btn.set_affordable(Game.can_afford(c));
    }
  }

  /** Lock text of a station row: "AFTER TANDOOR", "AFTER LASSI", "NEEDS 3
   *  WAITERS", "NEEDS THE SHACK" / "NEEDS THE DHABA" (growth stage) or "SOON"
   *  (not enabled). */
  static reason_text(id) {
    const r = Game.build_block_reason(id);
    if (r === 'stage:shack') {
      return UiKit.t('NEEDS THE SHACK');
    }
    if (r === 'stage:dhaba') {
      return UiKit.t('NEEDS THE DHABA');
    }
    if (r.begins_with('requires:')) {
      return fmt(UiKit.t('AFTER %s'), UiKit.station_name(r.substr(9)));
    }
    if (r.begins_with('waiters:')) {
      return fmt(UiKit.t('NEEDS %d WAITERS'), int(r.substr(8)));
    }
    // Year one: a later month opens it ("month:<NAME>", "" = past the data).
    if (r.begins_with('month:')) {
      return r.length > 6 ? fmt(UiKit.t('OPENS IN %s'), UiKit.t(r.substr(6))) : UiKit.t('OPENS LATER');
    }
    if (r === 'disabled') {
      return UiKit.t('SOON');
    }
    return '';
  }

  /** Row description size: 17 px (as before), stepping down to 16 / 15 px so a
   *  longer menu-expansion text (every build_desc is <= 85 characters) stays
   *  within the row's two lines (the MENU line sits below them at y 108). */
  static _desc_px(text, width) {
    const f = UiKit.font_body();
    if (f == null) {
      return 17;
    }
    for (const px of [17, 16, 15]) {
      const h = f.get_multiline_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, width, px).y;
      const h1 = f.get_multiline_string_size('A', HORIZONTAL_ALIGNMENT_LEFT, width, px).y;
      if (int(roundf(h / maxf(1.0, h1))) <= 2) {
        return px;
      }
    }
    return 15;
  }

  /** The largest of `sizes` (bold font) at which `text` fits `max_w` px. */
  static _fit_px(text, sizes, max_w) {
    const f = UiKit.font_bold();
    for (const v of sizes) {
      const px = int(v);
      if (f == null || f.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, px).x <= max_w) {
        return px;
      }
    }
    return int(sizes[sizes.size() - 1]);
  }

  _hisaab_tab_content() {
    const card = this._intro_card('STATS', 'hisaab', 'How the dhaba is doing right now.', 160.0 + float(STAT_ROWS.size()) * 52.0 + 18.0);
    this._scroll.content.add_child(card);
    for (let i = 0; i < STAT_ROWS.size(); i++) {
      const def = STAT_ROWS[i];
      const p = new Panel();
      p.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      const sb = UiKit.box(UiKit.FINE, 22.0);
      p.add_theme_stylebox_override('panel', sb);
      card.add_child(p);
      UiKit.place(p, new Vector2(18, 160.0 + 52.0 * float(i)), new Vector2(654, 44));
      UiKit.label_in(p, str(def[1]), new Vector2(18, -4), new Vector2(420, 52), 19, Color.WHITE, HORIZONTAL_ALIGNMENT_LEFT);
      const row = new HBoxContainer();
      row.alignment = BoxContainer.ALIGNMENT_END;
      row.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      row.add_theme_constant_override('separation', 6);
      p.add_child(row);
      UiKit.place(row, new Vector2(420, 0), new Vector2(216, 44));
      const ic = new UiIcon(str(def[2]), new Vector2(26, 26));
      ic.size_flags_vertical = Control.SIZE_SHRINK_CENTER;
      row.add_child(ic);
      const v = UiKit.label('', 20, Color.WHITE);
      v.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
      row.add_child(v);
      this._stat_rows.append({ 'keys': str(def[0]).split('|'), 'kind': str(def[3]), 'sb': sb, 'value': v });
    }
    for (const id of Game.built_station_ids()) {
      this._scroll.content.add_child(this._summary_card(id));
    }
  }

  _summary_card(id) {
    const card = UiKit.card(UiKit.CARD, 16.0, 5);
    card.custom_minimum_size = new Vector2(690, 132);
    const col = UiKit.station_color(id);
    const ui = UiKit.station_ui(id);
    const ic = new UiIcon(str(dget(ui, 'icon', 'kulhad')), new Vector2(80, 80), Color.WHITE, col.lerp(Color.WHITE, 0.55));
    ic.position = new Vector2(16, 34);
    card.add_child(ic);
    const lp = UiKit.pill(UiKit.TEAL, new Vector2(60, 30));
    card.add_child(lp);
    lp.position = new Vector2(26, 8);
    const lvl = UiKit.label_in(lp, '1', new Vector2(0, -6), new Vector2(60, 42), 19, Color.WHITE);
    UiKit.label_in(card, UiKit.station_title(id), new Vector2(112, 6), new Vector2(400, 40), 23, UiKit.TEAL_DARK, HORIZONTAL_ALIGNMENT_LEFT);
    const prod = UiKit.label_in(card, '', new Vector2(112, 38), new Vector2(400, 30), 18, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
    const cols = [];
    const caps = ['PRICE', 'MAX INCOME', 'MAX SERVED'];
    for (let i = 0; i < 3; i++) {
      const c = new VBoxContainer();
      c.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      c.add_theme_constant_override('separation', -6);
      card.add_child(c);
      UiKit.place(c, new Vector2(112.0 + 190.0 * float(i), 70), new Vector2(186, 56));
      c.add_child(UiKit.label(str(caps[i]), 14, UiKit.INK_SOFT));
      const v = UiKit.label('', 21, i < 2 ? UiKit.GAIN : UiKit.FINE);
      if (i < 2) {
        // Money values carry the note icon, like the HISAAB rows (ref 88 s).
        const hb = new HBoxContainer();
        hb.mouse_filter = Control.MOUSE_FILTER_IGNORE;
        hb.add_theme_constant_override('separation', 6);
        const note = new UiIcon('note', new Vector2(26, 18));
        note.size_flags_vertical = Control.SIZE_SHRINK_CENTER;
        hb.add_child(note);
        hb.add_child(v);
        c.add_child(hb);
      } else {
        c.add_child(v);
      }
      cols.append(v);
    }
    this._summary_rows[id] = { 'lvl': lvl, 'prod': prod, 'value': cols[0], 'profit': cols[1], 'cap': cols[2] };
    return card;
  }

  _refresh_stats() {
    const st = Game.stats();
    const tones = dget(st, 'tones', {});
    for (const r of this._stat_rows) {
      const d = r;
      if (str(d['kind']) === 'table_gain') {
        d['value'].text = Daftar.table_gain_text();
        d['sb'].bg_color = UiKit.FINE;
        continue;
      }
      const key = UiKit.stat_key(st, d['keys']);
      if (key === '') {
        d['value'].text = '--';
        d['sb'].bg_color = UiKit.FINE;
        continue;
      }
      const kind = str(d['kind']);
      if (kind === 'text') {
        d['value'].text = this.tr(str(dget(st, key, '--')));
        d['sb'].bg_color = UiKit.FINE;
        continue;
      }
      const v = float(dget(st, key, 0.0));
      d['value'].text = this._fmt_stat(kind, v);
      let tone = str(dget(tones, key, ''));
      if (tone === '') {
        tone = this._fallback_tone(key, kind === 'pct' ? UiKit.as_ratio(v) : v);
      }
      d['sb'].bg_color = this._tone_color(tone);
    }
    for (const s of dget(st, 'stations', [])) {
      if (!is_dict(s)) {
        continue;
      }
      const sd = s;
      const id = str(dget(sd, 'id', ''));
      if (!dhas(this._summary_rows, id)) {
        continue;
      }
      const row = this._summary_rows[id];
      row['lvl'].text = str(int(dget(sd, 'level', 1)));
      row['prod'].text = this.tr(str(dget(sd, 'product', '')));
      // Same money rules as the chai sheet: price + 2-decimal income per min.
      row['value'].text = Fmt.price(float(dget(sd, 'value', 0.0)));
      row['profit'].text = Fmt.income(float(dget(sd, 'profits_per_min', 0.0))) + Fmt.unit_min();
      row['cap'].text = Fmt.int_floor(float(dget(sd, 'capacity_per_min', 0.0))) + Fmt.unit_min();
    }
  }

  _fmt_stat(kind, v) {
    switch (kind) {
      case 'money':
        return Fmt.price(v);
      case 'int':
        return Fmt.count(int(roundf(v)));
      case 'per_min':
        return Fmt.int_floor(v) + Fmt.unit_min();
      case 'pct':
        return Fmt.pct(v <= 1.0 ? v : v / 100.0);
      case 'dec1':
        return fmt('%.1f', v);
      case 'secs':
        return fmt('%d', int(roundf(v))) + Fmt.unit_s();
      case 'wait':
        return Fmt.wait_secs(v);
      case 'seats':
        return fmt('%d/%d', int(roundf(v)), UiKit.gint('seats_total', [], 0));
    }
    return str(v);
  }

  _fallback_tone(key, v) {
    if (!dhas(FALLBACK_TONES, key)) {
      return 'ok';
    }
    const th = FALLBACK_TONES[key];
    if (v >= float(th[1])) {
      return 'bad';
    }
    if (v >= float(th[0])) {
      return 'warn';
    }
    return 'ok';
  }

  _tone_color(t) {
    switch (t) {
      case 'gain':
        return UiKit.GAIN;
      case 'warn':
        return UiKit.WARN;
      case 'bad':
        return UiKit.BAD;
    }
    return UiKit.FINE;
  }

  // ================================================================ live updates
  _process(delta) {
    if (this.tab === 'build') {
      // Audit fix (7 Nov): the grow row's BUILDING countdown runs on its own
      // (sales no longer have to refresh it).
      if (this.visible && Game.build_job_active()) {
        this._poll += delta;
        if (this._poll >= 0.5) {
          this._poll = 0.0;
          this._refresh_grow_row();
        }
      }
      return;
    }
    if (this.tab !== 'hisaab') {
      return;
    }
    this._poll += delta;
    if (this._poll >= 0.5) {
      this._poll = 0.0;
      this._refresh_stats();
    }
  }

  _on_cash_changed(_cash) {
    this._refresh_rows_visible();
  }

  /** Signboard levels (C5.3) change its row. */
  _on_signboard_changed(_level) {
    this._refresh_rows_visible();
  }

  /** The CHOWKIDAR's level (8 Dec) changes its row. */
  _on_watch_changed() {
    this._refresh_rows_visible();
  }

  /** Waiter hires change "NEEDS <n> WAITERS" rows (and the badge) too. */
  _on_waiters_changed() {
    this._refresh_rows_visible();
  }

  /** Station menus: a level change can unlock a dish (the MENU lines). */
  _on_station_changed(_id) {
    this._refresh_rows_visible();
  }

  _on_menu_unlocked(_id, _dish) {
    this._refresh_rows_visible();
  }

  _refresh_rows_visible() {
    if (!this.visible) {
      return;
    }
    this._refresh_badge();
    if (this.tab === 'build') {
      this._refresh_table_row();
      for (const id of dkeys(this._build_rows)) {
        this._refresh_build_row(str(id));
      }
      this._refresh_extra_rows();
    }
  }

  _on_seating_changed() {
    this._refresh_rows_visible();
  }

  _on_built(id) {
    if (this.visible && this.tab === 'build') {
      for (const k of dkeys(this._build_rows)) {
        this._refresh_build_row(str(k));
      }
      this._refresh_extra_rows();
    }
    this._refresh_badge();
    if (this.visible && dhas(this._build_rows, id)) {
      // J18: the BUILD pill becomes a check box fading 0.4 -> 1 over 0.1 s.
      const check = this._build_rows[id]['check'];
      check.modulate = check.modulate.with_a(0.4);
      check.create_tween().tween_property(check, 'modulate:a', 1.0, 0.1);
    }
  }

  /** J17: red "!" on the BUILD tab while any building is affordable. */
  _refresh_badge() {
    if (this._tab_badge != null) {
      this._tab_badge.visible = Game.any_building_affordable();
    }
  }

  // ================================================================ actions
  _allowed(id) {
    return !callable_valid(this.gate) || bool(this.gate(id));
  }

  _on_tab(t) {
    if (t === this.tab) {
      return;
    }
    const b = t === 'build' ? this.build_tab : this.hisaab_tab;
    if (!this._allowed('daftar_' + t + '_tab')) {
      return;
    }
    b.juice();
    this.select_tab(t);
  }

  _on_build(id) {
    const aid = 'build_' + id;
    if (!this._allowed(aid)) {
      return;
    }
    const b = this.build_button(id);
    if (b == null) {
      return;
    }
    if (!Game.build_affordable(id)) {
      b.deny();
      return;
    }
    // Juice first: building hides the button in the same frame (check box).
    b.juice();
    if (Game.build(id)) {
      this.action.emit(aid);
    }
  }

  /** Round 2 step 2: BUILD on the TABLES row (action "seating_add", the old
   *  SEATING panel's id). */
  _on_build_table() {
    if (!this._allowed('seating_add')) {
      return;
    }
    const b = this.table_button();
    if (b == null) {
      return;
    }
    const c = UiKit.gfloat('table_cost', [], 0.0);
    if (!Game.can_afford(c) || !UiKit.gbool('can_buy_table', [], true)) {
      b.deny();
      return;
    }
    b.juice();
    if (UiKit.gbool('buy_table', [], false)) {
      this._refresh_table_row();
      this.action.emit('seating_add');
    }
  }

  /** A1.3: STAFF › on a waiter-blocked row. */
  _on_hire_waiter(id) {
    if (!this._allowed('open_waiters')) {
      return;
    }
    const b = this.hire_waiter_button(id);
    if (b == null) {
      return;
    }
    b.juice();
    this.action.emit('open_waiters');
  }

  _on_close() {
    if (!this._allowed('panel_close')) {
      return;
    }
    this.close_button.juice();
    this.close_pressed.emit();
  }

  // ================================================================ core and feel: rows after the counters
  /** The next promotion's BUILD row: "renovation" before the Family Dhaba,
   *  "move" after it while a next highway exists, else "". */
  static promo_kind() {
    if (bool(dget(Game.renovation_state(), 'shown', false))) {
      return 'renovation';
    }
    if (Daftar.move_target() !== '') {
      return 'move';
    }
    return '';
  }

  /** The next highway of the ladder (Game.location_ids() after the current
   *  one; "" at the last). */
  static move_target() {
    const ids = Game.location_ids();
    const k = ids.gfind(Game.location_id());
    if (k < 0 || k + 1 >= ids.size()) {
      return '';
    }
    return str(ids[k + 1]);
  }

  /** STATS: what one more table adds now ("+1,250/min"), "MAX" at the cap. */
  static table_gain_text() {
    const pv = Game.preview_table();
    if (dempty(pv)) {
      return '--';
    }
    if (bool(dget(pv, 'maxed', false))) {
      return UiKit.t('MAX');
    }
    const g = maxf(0.0, float(dget(pv, 'gain_per_min', 0.0)));
    return UiKit.t('+{money}/min').replaceAll('{money}', Fmt.money(g));
  }

  /** A row card for the extras, like a counter row (icon, title, two lines of
   *  description, the info line at MENU_POS and a button / lock on the right). */
  _extra_card(kind, icon_name, tile, title, desc) {
    const card = UiKit.card(UiKit.CARD, 16.0, 5);
    card.name = 'Row_' + kind;
    card.custom_minimum_size = new Vector2(690, ROW_H_MENU);
    const ic = new UiIcon(icon_name, new Vector2(86, 86), Color.WHITE, tile);
    ic.pad = 0.12;
    ic.position = new Vector2(16, 21);
    card.add_child(ic);
    UiKit.label_in(card, title, new Vector2(118, 8), new Vector2(ROW_TITLE_W, 44), Daftar._fit_px(this.tr(title), [24, 22, 20, 18], ROW_TITLE_W - 4.0),
      UiKit.TEAL_DARK, HORIZONTAL_ALIGNMENT_LEFT);
    UiKit.para(card, desc, new Vector2(118, 50), 345.0, Daftar._desc_px(this.tr(desc), 345.0), UiKit.INK_SOFT, 3);
    const row = new HBoxContainer();
    row.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    row.add_theme_constant_override('separation', 10);
    card.add_child(row);
    UiKit.place(row, MENU_POS.sub(new Vector2(0, 4)), new Vector2(MENU_SIZE.x, 30));
    const line = UiKit.label('', 16, UiKit.TEAL_DARK);
    line.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    row.add_child(line);
    const gain = UiKit.label('', 16, UiKit.GAIN);
    gain.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    row.add_child(gain);
    const lock = new UiIcon('lock', new Vector2(50, 50));
    lock.position = new Vector2(690.0 - 50.0 - 38.0, 22.0);
    card.add_child(lock);
    const soon = UiKit.label_in(card, '', REASON_POS, REASON_SIZE, int(REASON_PX[0]), UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_RIGHT);
    soon.clip_text = true;
    const d = { 'card': card, 'sb': card.get_theme_stylebox('panel'), 'lock': lock, 'soon': soon,
      'line': line, 'gain': gain, 'kind': kind };
    this._extra_rows[kind] = d;
    return d;
  }

  /** C5.3: HIGHWAY SIGNBOARD. */
  _signboard_row() {
    const d = this._extra_card('signboard', 'signboard', UiKit.MARIGOLD_PALE, 'HIGHWAY SIGNBOARD',
      'A painted board up the highway. More lorries stop.');
    const card = d['card'];
    const btn = new UiButton('BUILD', UiKit.SAFFRON, new Vector2(196, 72));
    btn.name = 'SignboardButton';
    btn.set_font_sizes(20, 24);
    btn.big_ring = true;
    btn.press_sound = 'build_done';
    card.add_child(btn);
    btn.position = new Vector2(690.0 - 196.0 - 18.0, 28.0);
    btn.tapped.connect(this.cb('_on_signboard'));
    d['btn'] = btn;
    this._refresh_signboard_row();
    return card;
  }

  /** 8 Dec (owner): CHOWKIDAR, the night watchman. Each level lets the dhaba
   *  earn for longer while the player is away (Game.watch_state(): "Earns
   *  while you are away: 2 h", then "→ 3 h" in green). HIRE at level 0,
   *  UPGRADE after, a lock and "AFTER THE TUTORIAL" before the tutorial ends,
   *  "WATCHES ALL NIGHT" when maxed. Action and gate id "watch_buy". */
  _watch_row() {
    const d = this._extra_card('watch', 'clock', UiKit.TEAL_LIGHT, 'CHOWKIDAR',
      'A night watchman. The dhaba earns for longer while you are away.');
    const card = d['card'];
    const btn = new UiButton('HIRE', UiKit.SAFFRON, new Vector2(196, 72));
    btn.name = 'WatchButton';
    btn.set_font_sizes(20, 24);
    btn.big_ring = true;
    btn.press_sound = 'build_done';
    card.add_child(btn);
    btn.position = new Vector2(690.0 - 196.0 - 18.0, 28.0);
    btn.tapped.connect(this.cb('_on_watch'));
    d['btn'] = btn;
    this._refresh_watch_row();
    return card;
  }

  static _watch_state() {
    const v = UiKit.gcall('watch_state', [], {});
    return is_dict(v) ? v : {};
  }

  /** "2 h", "2.5 h" (no trailing zeros). */
  static hours_text(h) {
    return UiKit.t('{n} h').replaceAll('{n}', Daftar._mult_text(h));
  }

  _refresh_watch_row() {
    if (!dhas(this._extra_rows, 'watch')) {
      return;
    }
    const d = this._extra_rows['watch'];
    const st = Daftar._watch_state();
    const btn = d['btn'];
    const lock = d['lock'];
    const soon = d['soon'];
    const line = d['line'];
    const gain = d['gain'];
    const unlocked = bool(dget(st, 'unlocked', false));
    const maxed = bool(dget(st, 'maxed', true));
    btn.visible = unlocked && !maxed;
    lock.visible = !unlocked;
    soon.visible = !unlocked;
    if (!unlocked) {
      let txt = UiKit.t('AFTER THE TUTORIAL');
      // Year one: a later month sells it.
      const op = str(dget(st, 'opens', ''));
      if (op === 'LATER') {
        txt = UiKit.t('OPENS LATER');
      } else if (op !== '') {
        txt = fmt(UiKit.t('OPENS IN %s'), UiKit.t(op));
      }
      if (soon.text !== txt) {
        soon.text = txt;
        soon.add_theme_font_size_override('font_size', Daftar._fit_px(txt, REASON_PX, REASON_MAX_W));
      }
    }
    line.text = UiKit.t('Earns while you are away: {h}').replaceAll('{h}', Daftar.hours_text(float(dget(st, 'hours', 2.0))));
    if (maxed) {
      gain.text = UiKit.t('WATCHES ALL NIGHT');
      gain.add_theme_color_override('font_color', UiKit.MAROON);
    } else {
      gain.text = '→ ' + Daftar.hours_text(float(dget(st, 'next_hours', 0.0)));
      gain.add_theme_color_override('font_color', UiKit.GAIN);
    }
    if (btn.visible) {
      btn.set_caption(int(dget(st, 'level', 0)) === 0 ? 'HIRE' : 'UPGRADE');
      const c = float(dget(st, 'cost', 0.0));
      btn.set_cost(Fmt.price(c));
      btn.set_affordable(Game.can_afford(c));
    }
    this._mark_ready(d, false);
  }

  _on_watch() {
    if (!this._allowed('watch_buy')) {
      return;
    }
    const b = this.row_button('watch');
    if (b == null) {
      return;
    }
    if (!Game.can_afford(float(dget(Daftar._watch_state(), 'cost', 0.0)))) {
      b.deny();
      return;
    }
    b.juice();
    if (bool(UiKit.gcall('buy_watch', [], false))) {
      this._refresh_extra_rows();
      this.action.emit('watch_buy');
    }
  }

  /** Dhaba growth step 3: THE SHACK (on the cart) or THE DHABA (in the shack).
   *  BUILD with the price when its needs are met, the need ("CHAI AT LV 10")
   *  with a lock before, "BUILDING · m:ss" while it is being built. */
  _grow_row() {
    const gs = Game.growth_state();
    const shack = str(dget(gs, 'kind', '')) === 'shack';
    const d = this._extra_card('grow', 'blueprint', UiKit.MARIGOLD_PALE, str(dget(gs, 'title', 'THE SHACK')),
      shack ? 'A tin roof, tables, a tandoor and lassi. Built while the cart keeps selling.'
        : 'Brick walls, a painted front and a kadai. Built while the shack keeps serving.');
    const card = d['card'];
    const btn = new UiButton('BUILD', UiKit.SAFFRON, new Vector2(196, 72));
    btn.name = 'GrowButton';
    btn.set_font_sizes(20, 24);
    btn.big_ring = true;
    btn.press_sound = 'build_done';
    card.add_child(btn);
    btn.position = new Vector2(690.0 - 196.0 - 18.0, 28.0);
    btn.tapped.connect(this.cb('_on_grow'));
    d['btn'] = btn;
    this._refresh_grow_row();
    return card;
  }

  _refresh_grow_row() {
    if (!dhas(this._extra_rows, 'grow')) {
      return;
    }
    const d = this._extra_rows['grow'];
    const gs = Game.growth_state();
    const btn = d['btn'];
    const lock = d['lock'];
    const soon = d['soon'];
    const line = d['line'];
    const gain = d['gain'];
    const reason = str(dget(gs, 'reason', ''));
    btn.visible = reason === '' || reason === 'cash';
    lock.visible = reason === 'needs';
    soon.visible = reason === 'needs' || reason === 'building';
    let txt = '';
    if (reason === 'needs') {
      txt = UiKit.t(str(dget(gs, 'needs', ''))).replaceAll('{n}', str(int(dget(gs, 'needs_n', 0))))
        .replaceAll('{name}', UiKit.t(str(dget(gs, 'needs_name', '')))).to_upper();
    } else if (reason === 'building') {
      txt = fmt(UiKit.t('BUILDING · %s'), Fmt.clock(Game.build_job_left()));
    }
    if (soon.text !== txt) {
      soon.text = txt;
      soon.add_theme_font_size_override('font_size', Daftar._fit_px(txt, REASON_PX, REASON_MAX_W));
    }
    line.text = UiKit.t('Builds in {t}').replaceAll('{t}', Fmt.clock(float(dget(gs, 'dur', 0.0))));
    gain.text = '';
    if (btn.visible) {
      btn.set_cost(Fmt.price(float(dget(gs, 'cost', 0.0))));
      btn.set_affordable(reason === '');
    }
    this._mark_ready(d, reason === '');
  }

  _on_grow() {
    if (!this._allowed('grow_start')) {
      return;
    }
    const b = this.row_button('grow');
    if (b == null) {
      return;
    }
    if (str(dget(Game.growth_state(), 'reason', '')) !== '') {
      b.deny();
      return;
    }
    b.juice();
    if (Game.start_growth_build()) {
      this._refresh_extra_rows();
      this.action.emit('grow_start');
    }
  }

  /** C6.1 / C6.3: FAMILY DHABA ("renovation") or NH 48 · RAJASTHAN ("move"). */
  _promo_row(kind) {
    const reno = kind === 'renovation';
    let d;
    if (reno) {
      d = this._extra_card(kind, 'family_hall', UiKit.TEAL_LIGHT, 'FAMILY DHABA',
        'AC family hall, 3 more tables, a 4th waiter. Prices ×2 forever.');
    } else {
      d = this._extra_card(kind, 'highway', UiKit.MARIGOLD_PALE, 'NH 48 · RAJASTHAN',
        'A second dhaba with a Rajasthani menu. Prices ×3 forever.');
    }
    const card = d['card'];
    const btn = new UiButton('SEE', UiKit.TEAL, new Vector2(196, 72));
    btn.name = 'SeeButton';
    btn.set_font_sizes(20, 24);
    btn.big_ring = true;
    btn.press_sound = 'tap';
    card.add_child(btn);
    btn.position = new Vector2(690.0 - 196.0 - 18.0, 28.0);
    btn.tapped.connect(bindv(this.cb('_on_see'), kind));
    d['btn'] = btn;
    d['lock'].visible = false;
    d['soon'].visible = false;
    this._refresh_promo_row(kind);
    if (reno) {
      Funnel.once('renovation_card_shown', 'renovation_card_shown', { 'tutorial': !Game.is_tutorial_done() });
    }
    return card;
  }

  _refresh_extra_rows() {
    this._refresh_grow_row();
    this._refresh_signboard_row();
    this._refresh_watch_row();
    for (const k of ['renovation', 'move']) {
      this._refresh_promo_row(k);
    }
  }

  _refresh_signboard_row() {
    if (!dhas(this._extra_rows, 'signboard')) {
      return;
    }
    const d = this._extra_rows['signboard'];
    const btn = d['btn'];
    const lock = d['lock'];
    const soon = d['soon'];
    const line = d['line'];
    const gain = d['gain'];
    const lv = Game.signboard_level();
    const mx = Game.signboard_max();
    const unlocked = Game.signboard_unlocked() && Game.is_tutorial_done();
    const maxed = Game.signboard_maxed();
    btn.visible = unlocked && !maxed;
    lock.visible = !unlocked;
    soon.visible = !unlocked;
    if (!unlocked) {
      const txt = UiKit.t('AFTER KADAI');
      if (soon.text !== txt) {
        soon.text = txt;
        soon.add_theme_font_size_override('font_size', Daftar._fit_px(txt, REASON_PX, REASON_MAX_W));
      }
    }
    line.text = UiKit.t('Level {n}/{max}').replaceAll('{n}', str(lv)).replaceAll('{max}', str(mx));
    if (maxed) {
      gain.text = UiKit.t('BIGGEST BOARD ON THE HIGHWAY');
      gain.add_theme_color_override('font_color', UiKit.MAROON);
    } else if (unlocked && bool(UiKit.gcall('road_follows', [], false))) {
      // 5 Nov (owner): the signboard makes the lunch and dinner rushes bigger.
      const a = float(UiKit.gcall('rush_mult', [lv], 1.0));
      const b = float(UiKit.gcall('rush_mult', [lv + 1], 1.0));
      gain.text = lv > 0 ? UiKit.t('Bigger rush: x{a} → x{b}').replaceAll('{a}', Daftar._mult_text(a)).replaceAll('{b}', Daftar._mult_text(b))
        : UiKit.t('Lunch and dinner rush: x{b}').replaceAll('{b}', Daftar._mult_text(b));
      gain.add_theme_color_override('font_color', UiKit.GAIN);
    } else if (unlocked) {
      const g = Game.signboard_gain_per_min();
      if (g > 0.005) {
        gain.text = UiKit.t('+{money}/min').replaceAll('{money}', Fmt.money(g));
        gain.add_theme_color_override('font_color', UiKit.GAIN);
      } else {
        gain.text = UiKit.t('Not the bottleneck now');
        gain.add_theme_color_override('font_color', UiKit.INK_SOFT);
      }
    } else {
      gain.text = '';
    }
    if (btn.visible) {
      btn.set_caption(lv === 0 ? 'BUILD' : 'UPGRADE');
      const c = Game.signboard_cost();
      btn.set_cost(Fmt.price(c));
      btn.set_affordable(Game.can_afford(c));
    }
    this._mark_ready(d, unlocked && !maxed && bool(dget(Game.signboard_offer(), 'offer', false)));
  }

  /** "1.25", "1.5", "2" (no trailing zeros). */
  static _mult_text(m) {
    let t = fmt('%.2f', m);
    while (t.ends_with('0')) {
      t = t.left(t.length - 1);
    }
    return t.trim_suffix('.');
  }

  _refresh_promo_row(kind) {
    if (!dhas(this._extra_rows, kind)) {
      return;
    }
    const d = this._extra_rows[kind];
    const btn = d['btn'];
    const line = d['line'];
    const gain = d['gain'];
    const st = kind === 'renovation' ? Game.renovation_state() : Game.location_state(Daftar.move_target());
    if (kind === 'renovation') {
      line.text = UiKit.t('Dishes {n}/{total}').replaceAll('{n}', str(int(dget(st, 'dishes', 0))))
        .replaceAll('{total}', str(int(dget(st, 'dishes_total', 16))));
    } else {
      line.text = UiKit.t('Counters at Lv 100: {n}/4').replaceAll('{n}', str(int(dget(st, 'counters_at_100', 0))));
    }
    gain.text = '';
    btn.set_cost(Fmt.price(float(dget(st, 'cost', 0.0))));
    btn.set_affordable(true);
    this._mark_ready(d, bool(dget(st, 'unlocked', false)));
  }

  /** A row that is ready (an affordable signboard offer, an unlocked
   *  promotion) gets the marigold border, like focus_tables(). */
  _mark_ready(d, on, force = false) {
    const sb = d['sb'];
    if (!force && is_bool(dget(d, 'ready', null)) && bool(d['ready']) === on) {
      return;
    }
    d['ready'] = on;
    if (on) {
      sb.set_border_width_all(3);
      sb.border_width_bottom = 5;
      sb.border_color = UiKit.MARIGOLD;
    } else {
      sb.set_border_width_all(0);
      sb.border_width_bottom = 5;
      sb.border_color = UiKit.CARD.darkened(0.16);
    }
  }

  /** Anchor: the button of the "signboard", "renovation" or "move" row (null
   *  when that row or its button is not shown). */
  row_button(kind) {
    if (this.tab !== 'build' || !dhas(this._extra_rows, kind)) {
      return null;
    }
    const b = dget(this._extra_rows[kind], 'btn', null);
    if (b instanceof UiButton && b.visible) {
      return b;
    }
    return null;
  }

  /** BUILD at the `kind` row: scrolled into view, its border flashing marigold. */
  focus_row(kind) {
    if (this.tab !== 'build') {
      this.select_tab('build');
    }
    if (!dhas(this._extra_rows, kind)) {
      return;
    }
    const d = this._extra_rows[kind];
    const card = d['card'];
    const sb = d['sb'];
    sb.set_border_width_all(4);
    sb.border_width_bottom = 6;
    sb.border_color = UiKit.MARIGOLD;
    // One tween owned by the card (0.05 s scroll, after the list has laid the
    // rows out; 0.3 s punch; 2.4 s border back): a rebuild of the list (a tab
    // switch or a reopen) frees the card and kills the tween with it, so no
    // callback runs on a freed card (tree timers printed "Lambda capture at
    // index 0 was freed").
    const tw = card.create_tween();
    tw.tween_interval(0.05);
    tw.tween_callback(() => {
      if (card.is_visible_in_tree()) {
        this._scroll_to(card);
      }
    });
    tw.tween_interval(0.25);
    tw.tween_callback(() => {
      if (card.is_visible_in_tree()) {
        UiKit.punch(card, 1.03);
      }
    });
    tw.tween_interval(2.1);
    tw.tween_callback(() => {
      this._mark_ready(d, bool(dget(d, 'ready', false)), true);
    });
  }

  /** Scrolls the BUILD list so `card` sits in view (UiScroll has no helper:
   *  its offset is set and re-fitted, which clamps it to the list). */
  _scroll_to(card) {
    if (this._scroll == null || !('_offset' in this._scroll)) {
      return;
    }
    this._scroll.set('_offset', -maxf(0.0, card.position.y - 16.0));
    this._scroll.call('_fit');
  }

  /** "[ui] build rows: ..." (debug): every BUILD row with its state. */
  build_rows_line() {
    const parts = [];
    parts.append(fmt('tables %d/%d', UiKit.gint('table_count', [], 0), UiKit.gint('table_max', [], 5)));
    for (const id of Game.station_ids()) {
      const r = Game.build_block_reason(id);
      const stv = Game.is_built(id) ? 'built' : (r === '' ? 'open' : (r.begins_with('waiters:') ? 'waiters' : 'locked'));
      parts.append(fmt('%s %s', id, stv));
    }
    let sbs = 'locked';
    if (Game.signboard_maxed()) {
      sbs = 'maxed';
    } else if (Game.signboard_unlocked() && Game.is_tutorial_done()) {
      sbs = bool(dget(Game.signboard_offer(), 'offer', false)) ? 'offer' : 'open';
    }
    parts.append(fmt('signboard %d/%d %s', Game.signboard_level(), Game.signboard_max(), sbs));
    switch (Daftar.promo_kind()) {
      case 'renovation':
        parts.append(fmt('family_dhaba %s', bool(dget(Game.renovation_state(), 'unlocked', false)) ? 'unlocked' : 'locked'));
        break;
      case 'move': {
        const tgt = Daftar.move_target();
        parts.append(fmt('%s %s', tgt, bool(dget(Game.location_state(tgt), 'unlocked', false)) ? 'unlocked' : 'locked'));
        break;
      }
    }
    return parts.join(', ');
  }

  _on_signboard() {
    if (!this._allowed('signboard_buy')) {
      return;
    }
    const b = this.row_button('signboard');
    if (b == null) {
      return;
    }
    if (!Game.can_afford(Game.signboard_cost())) {
      b.deny();
      return;
    }
    b.juice();
    if (Game.buy_signboard()) {
      this._refresh_extra_rows();
      this.action.emit('signboard_buy');
    }
  }

  /** SEE on a promotion row: UiRoot opens the carry-over popup over BUILD. */
  _on_see(kind) {
    if (!this._allowed('build_row_' + kind)) {
      return;
    }
    const b = this.row_button(kind);
    if (b == null) {
      return;
    }
    b.juice();
    this.action.emit('see_' + kind);
  }
}
