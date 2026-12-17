// Port of scripts/v3/ui/station_sheet.gd @ 4d42830+ (Stage 3, 17 Dec 2026, Godot 4.7.2). Keep in step.
import {
  Node, Control, CanvasItem, Panel, Label, ColorRect, RichTextLabel, TextureRect, HBoxContainer, BoxContainer,
  Color, Vector2, Vector2i, Rect2, TextServer, Tween, InputEventMouseButton,
  HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_CENTER, MOUSE_BUTTON_LEFT,
  NOTIFICATION_TRANSLATION_CHANGED,
  OS, print, str, int, float, bool, fmt, dget, ddup, dempty, is_dict, is_instance_valid, callable_valid, bindv,
  maxi, mini, maxf, absf, roundf, is_equal_approx,
} from '../../../gd/index.js';
import { Game, Refs, Analytics } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiButton } from './ui_button.js';
import { UiPattern } from './ui_pattern.js';
import { UiLevelBar } from './ui_level_bar.js';
import { StaffRows } from './staff_rows.js';
import { Fmt } from '../core/fmt.js';
import { DishArt } from '../world/dish_art.js';

// Station bottom sheet (spec 4.3, J5-J7, J14). A tap on the world above it
// closes it (the `catcher`, also the tutorial's "sheet_outside" anchor), as
// does the red X on the title ribbon. Per-station frame colour
// (Game.station_color) with original line-art doodles, a darker title
// ribbon, the product card and the three upgrade cards: COOKS (hire), LEVEL
// UP (centre, taller) and SPEED. Purchases apply on the tap frame; LEVEL UP
// also repeats while held.
//
// Round 2 step 2: the BEGINNER sheet (docs/round2/ui-proposal.md §3.6,
// mockup 04; owner decision 5: about 9 numbers, the details behind "i"):
//  - The sheet starts at y 520 at 720 x 1280 (0.594 of the screen; 425
//    before), so the counter, its cook and the pass stay in view. It grows
//    only when the limit banner AND the MENU chips both show.
//  - Product card: icon (the newest dish's DishArt from the 2nd dish on),
//    dish name, one line, the level bar ("Lv 12" ... "Lv 25: COFFEE") and ONE
//    number in words: "Sells for [note] 17.70 a cup" ("Avg [note] 21.40 a
//    plate" once 2+ dishes are on the menu). The four stat circles are gone.
//  - Three cards, one gain each: COOKS "+1 cook" HIRE, LEVEL UP "+0.70 a cup"
//    UPGRADE, SPEED "2.0 s → 1.9 s" UPGRADE.
//  - One limit banner when another stage limits the takings (round 2 step 1):
//    "Waiters can't keep up." / "More cooks or speed won't help yet." [HIRE
//    WAITER ›]; COOKS and SPEED stay buyable, their gains turn grey. Its
//    button emits action("goto_limit") with `limit_target` = "waiters",
//    "cashiers" (STAFF tabs), "tables" (the ghost table's card or BUILD ›
//    TABLES) or "station:<id>". Hidden during the Director's chain.
//  - MENU chips on the sheet only after the counter's first new dish (Lv 25);
//    until then the menu lives in "i".
//  - "i" is the advanced view: HOW THIS COUNTER EARNS (4 lines), NUMBERS (Max
//    income (cooks only), Cook time, Cooks, Price) and the MENU (4 chips).
//    Any tap closes it (action "sheet_info" when it opens).
// Kept: set_goal_level(n) ("GOAL Lv n", the tutorial's level gate), the
// anchors btn_level / btn_hire / btn_proc / catcher / close_button /
// limit_btn, the MENU chip tap toast (name_hi + joke), sheet_top().
// Language (launch blockers track B): static captions are msgids the labels
// auto-translate; composed text uses tr() and is rebuilt by refresh() (also
// on NOTIFICATION_TRANSLATION_CHANGED while open). Hindi shows the Hindi dish
// and counter names alone.
//
// Core and feel (W2-PANELS, plan C2.5 / C6.2):
//  - One source: the banner and the ribbons read the readout module through
//    Game.bottleneck_state() / bottleneck_fix() / station_help(). While the
//    limit is not this counter's own kitchen, the banner names the limit and
//    its button is the saffron primary with the fix and its price ("HIRE
//    WAITER" + 1,200); `fix_target` = that bottleneck_fix() dict and the
//    button emits action("fix") (gate id "fix"; UiRoot.do_fix opens the
//    card). With no fix (a maxed stage, or no readout) the old banner and its
//    action("goto_limit") stay. LEVEL UP drops its marigold hero border while
//    a fix button shows; the coach hand points at it the first 2 times
//    (UiRoot.coach_hand kind "sheet_fix", which counts itself).
//  - COOKS and SPEED carry a grey "Not the bottleneck now" pill straddling
//    their top edge when Game.station_help(id, "cook" / "speed") says so
//    (same _banner_allowed() gate as the banner; never on LEVEL UP; never on
//    a maxed card). The honest gains stay (greyed).
//  - The MENU chip (and the "i" card's chip) of today's special carries a
//    "×2 TODAY" tag (Game.special_dish()); a one-dish counter (no MENU row)
//    shows it at the right end of its "Sells for" row.
//  - Debug: "[ui] sheet <id> ribbons: <cooks,speed|none> fix=<label|none>"
//    when a sheet opens.

// Sheet content height (content-local px): the beginner sheet, and with the
// banner AND the MENU chips.
const CONTENT_H = 760.0;
const CONTENT_H_FULL = 846.0;
const SHEET_FRAC = 0.594;
// Close X on the ribbon, content-local.
const CLOSE_AT = new Vector2(620, 22);
const CLOSE_D = 58.0;
// Product card (content-local) and its "Sells for" row (card-local).
const CARD_POS = new Vector2(30, 105);
const CARD_SIZE = new Vector2(660, 232);
const SELL_RECT = new Rect2(22, 172, 616, 46);
// The limit banner (content-local), between the product card and the cards.
const BANNER_Y = 352.0;
const BANNER_SIZE = new Vector2(660, 84);
const BANNER_BG = new Color(1.0, 0.95, 0.82);
const BANNER_BTN = new Vector2(232, 58);
const BANNER_BTN_PX = [19, 18, 17, 16];
const BANNER_TEXT_X = 76.0;
// Upgrade cards: x, width; the centre card is 8 px higher and 24 px taller.
const SIDE_SIZE = new Vector2(200, 234);
const MID_SIZE = new Vector2(204, 258);
const CARD_XS = [40.0, 258.0, 480.0];
// Inside the cards: icon size / top, the gain row (side) and pill (centre).
const SIDE_ICON = 64.0;
const MID_ICON = 70.0;
const SIDE_DELTA_Y = 110.0;
const MID_DELTA_Y = 124.0;
// LEVEL UP card top per layout: banner / chips only / neither.
const CARDS_Y_BANNER = 454.0;
const CARDS_Y_CHIPS = 358.0;
const CARDS_Y_PLAIN = 412.0;
// MENU row chips.
const CHIP_XS = [40.0, 200.0, 360.0, 520.0];
const CHIP_SIZE = new Vector2(150, 78);
const CHIP_Y_PLAIN = 640.0;
const CHIP_Y_FULL = 728.0;
const CHIP_NAME_POS = new Vector2(52, 8);
// The name is shrunk until it fits (C1 review: "KESAR DO…", "KADAI PAN…"
// were cut): one line at the largest CHIP_NAME_PX size that fits the
// label's width (CHIP_NAME_SIZE.x on the sheet), else two lines at
// CHIP_NAME_2L_PX with tight line spacing (KEEMA PARATHA, AMRITSARI
// KULCHA); only a single word too long even then would get an ellipsis.
const CHIP_NAME_SIZE = new Vector2(92, 34);
const CHIP_NAME_PX = [18, 16, 15, 14, 13];
const CHIP_NAME_2L_PX = 14;
const CHIP_NAME_2L_SPACING = -12;
const CHIP_NAME_2L_H = 46.0;
const CHIP_SUB_PX = 16;
const CHIP_LOCKED_FACE = new Color(0.9, 0.88, 0.84);
// Info card ("i"), content-local; its mini MENU chips.
const INFO_RECT = new Rect2(34, 96, 652, 560);
const INFO_PX = 19;
const MINI_CHIP = new Vector2(146, 70);
const DELTA_PX = 22;
// Greyed gain (COOKS / SPEED while another stage is the limit).
const GAIN_GREY = new Color(0.64, 0.6, 0.56);
// C2.5: the fix button (saffron, caption + price on two lines) and the old
// navigation button (teal, one line).
const FIX_BTN = new Vector2(232, 68);
const FIX_BTN_PX = [19, 18, 17, 16, 15];
const FIX_COST_PX = 19;
// C2.5: the grey ribbon on a side card (straddles its top edge).
const RIBBON_INSET = 6.0;
// C6.2: the special's MENU chip tag (plan 5.3 msgid) and its size.
const SPECIAL_TAG = '×2 TODAY';
const SPECIAL_TAG_SIZE = new Vector2(98, 24);
const SPECIAL_TAG_PX = [14, 13, 12, 11];

export class StationSheet extends Control {
  static CONTENT_H = CONTENT_H;
  static CONTENT_H_FULL = CONTENT_H_FULL;
  static SHEET_FRAC = SHEET_FRAC;
  static CLOSE_AT = CLOSE_AT;
  static CLOSE_D = CLOSE_D;
  static CARD_POS = CARD_POS;
  static CARD_SIZE = CARD_SIZE;
  static SELL_RECT = SELL_RECT;
  static BANNER_Y = BANNER_Y;
  static BANNER_SIZE = BANNER_SIZE;
  static BANNER_BG = BANNER_BG;
  static BANNER_BTN = BANNER_BTN;
  static BANNER_BTN_PX = BANNER_BTN_PX;
  static BANNER_TEXT_X = BANNER_TEXT_X;
  static SIDE_SIZE = SIDE_SIZE;
  static MID_SIZE = MID_SIZE;
  static CARD_XS = CARD_XS;
  static SIDE_ICON = SIDE_ICON;
  static MID_ICON = MID_ICON;
  static SIDE_DELTA_Y = SIDE_DELTA_Y;
  static MID_DELTA_Y = MID_DELTA_Y;
  static CARDS_Y_BANNER = CARDS_Y_BANNER;
  static CARDS_Y_CHIPS = CARDS_Y_CHIPS;
  static CARDS_Y_PLAIN = CARDS_Y_PLAIN;
  static CHIP_XS = CHIP_XS;
  static CHIP_SIZE = CHIP_SIZE;
  static CHIP_Y_PLAIN = CHIP_Y_PLAIN;
  static CHIP_Y_FULL = CHIP_Y_FULL;
  static CHIP_NAME_POS = CHIP_NAME_POS;
  static CHIP_NAME_SIZE = CHIP_NAME_SIZE;
  static CHIP_NAME_PX = CHIP_NAME_PX;
  static CHIP_NAME_2L_PX = CHIP_NAME_2L_PX;
  static CHIP_NAME_2L_SPACING = CHIP_NAME_2L_SPACING;
  static CHIP_NAME_2L_H = CHIP_NAME_2L_H;
  static CHIP_SUB_PX = CHIP_SUB_PX;
  static CHIP_LOCKED_FACE = CHIP_LOCKED_FACE;
  static INFO_RECT = INFO_RECT;
  static INFO_PX = INFO_PX;
  static MINI_CHIP = MINI_CHIP;
  static DELTA_PX = DELTA_PX;
  static GAIN_GREY = GAIN_GREY;
  static FIX_BTN = FIX_BTN;
  static FIX_BTN_PX = FIX_BTN_PX;
  static FIX_COST_PX = FIX_COST_PX;
  static RIBBON_INSET = RIBBON_INSET;
  static SPECIAL_TAG = SPECIAL_TAG;
  static SPECIAL_TAG_SIZE = SPECIAL_TAG_SIZE;
  static SPECIAL_TAG_PX = SPECIAL_TAG_PX;

  /** (id: String) -> bool, set by UiRoot. */
  gate = null;
  /** (text: String) -> void, set by UiRoot (HUD toast). */
  toast_fn = null;
  station_id = '';
  catcher = null;
  btn_hire = null;
  btn_level = null;
  btn_proc = null;
  close_button = null;
  /** The limit banner's button (anchor "sheet_limit_button") and what it opens:
   *  "waiters", "cashiers", "tables", "station:<id>" or "" (no button). */
  limit_btn = null;
  limit_target = '';
  /** C2.5 (plan 2.3): the Game.bottleneck_fix() dict the banner's fix button
   *  shows ({} while it shows none). UiRoot reads it on action("fix"). */
  fix_target = {};

  _frame = null;
  _frame_sb = null;
  _pattern = null;
  _bottom = null;
  _content = null;
  _ribbon_sb = null;
  _title = null;
  _card_sb = null;
  _prod_icon = null;
  /** The newest dish's DishArt icon on the product card (2+ dishes unlocked). */
  _prod_tex = null;
  /** MENU chips: [{panel, sb, icon, lock, name, sub}] per dish slot (sheet). */
  _chips = [];
  /** The same in the "i" card. */
  _mini_chips = [];
  _prod_title = null;
  _prod_desc = null;
  _info_btn = null;
  _level_bar = null;
  _sell_lead = null;
  _sell_value = null;
  _sell_unit = null;
  _sell_row = null;
  /** C6.2: {tag, tag_text} of the "Sells for" row's "×2 TODAY" (one dish). */
  _sell_tag = {};
  _cards = [];
  _delta_hire = null;
  _delta_hire_icon = null;
  _delta_pill = null;
  _delta_level = null;
  _delta_level_icon = null;
  _delta_proc = null;
  _delta_proc_icon = null;
  _info_dim = null;
  _info_card = null;
  _info_rows = [];
  _num_values = [];
  _card = null;
  _limit_banner = null;
  _limit_title = null;
  _limit_sub = null;
  _banner_on = false;
  _chips_on = false;
  _layout_key = '';
  _limit_key = '';
  _gate_was = true;
  _goal_level = 0;
  _sheet_top = 520.0;
  _content_h = CONTENT_H;
  _fade_tw = null;
  _top_tw = null;
  _closing = false;
  /** C2.5: LEVEL UP's style box (its hero border), the grey ribbons on COOKS /
   *  SPEED, whether a fix button showed at the last refresh, the banner button
   *  mode, the poll timer and the open print. */
  _lvl_sb = null;
  _rib_hire = null;
  _rib_proc = null;
  _fix_was = false;
  _btn_fix_mode = -1;
  _poll_t = 0.0;
  _open_logged = true;
  /** C2.5 analytics not_bottleneck_shown: once a session. */
  static _nb_sent = false;

  constructor() {
    super();
    // outside_tapped(screen_pos); action(id): emitted after a successful
    // action: "level_up", "hire", "processing", "sheet_info" when the info
    // card opens, "fix" when the banner's fix button is tapped
    // (UiRoot.do_fix(fix_target)), and "goto_limit" when the old banner's
    // button is tapped (UiRoot opens `limit_target`); close_pressed: the red
    // X on the title ribbon was tapped (UiRoot closes the sheet).
    this.add_signals('outside_tapped', 'action', 'close_pressed');
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.visible = false;
  }

  _notification(what) {
    if (what === NOTIFICATION_TRANSLATION_CHANGED && this.is_node_ready() && this.visible && this.station_id !== '') {
      this._limit_key = '';
      this._apply_theme(this.station_id);
      this.refresh();
    }
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    this._layout();
    Game.station_changed.connect(this.cb('_on_station_changed'));
    Game.cash_changed.connect(this.cb('_on_cash_changed'));
    Game.rate_changed.connect(this.cb('_on_rate_changed'));
    Game.menu_unlocked.connect(this.cb('_on_menu_unlocked'));
    // The limit banner follows the waiters, seats and cashiers too.
    for (const sig of ['waiter_changed', 'seating_changed', 'galla_changed', 'signboard_changed']) {
      UiKit.gconnect(sig, this.cb('_on_limits_changed'));
    }
    // C6.2: the "×2 TODAY" chip tag.
    UiKit.gconnect('special_changed', this.cb('_on_special_changed'));
  }

  /** C2.5: the readout's limit moves with the Sim's live sample (every 0.5 s)
   *  without a signal, so the banner and the ribbons re-read it while open. */
  _process(delta) {
    if (!this.visible || this._closing || this.station_id === '') {
      return;
    }
    this._poll_t += delta;
    if (this._poll_t >= 0.5) {
      this._poll_t = 0.0;
      this._refresh_deltas();
    }
  }

  /** Top edge of the sheet frame (canvas px; 520 at 720 x 1280). The MenuPop
   *  keeps above it while the sheet is open. */
  sheet_top() {
    return this._sheet_top;
  }

  // ================================================================ open / close
  open(id) {
    this.station_id = id;
    this._closing = false;
    this._show_info(false);
    this._apply_theme(id);
    this._layout_key = '';
    this._limit_key = '';
    this._fix_was = false;
    this._poll_t = 0.0;
    this._open_logged = false;
    this.refresh();
    this.visible = true;
    this.catcher.visible = true;
    if (this._fade_tw != null && this._fade_tw.is_valid()) {
      this._fade_tw.kill();
    }
    // J14: frame alpha 0 -> 1 in 0.12 s (no slide); inner content by +0.3 s.
    this.modulate = this.modulate.with_a(0.0);
    this._content.modulate = this._content.modulate.with_a(0.0);
    this._fade_tw = this.create_tween().set_parallel(true);
    this._fade_tw.tween_property(this, 'modulate:a', 1.0, 0.12);
    this._fade_tw.tween_property(this._content, 'modulate:a', 1.0, 0.3);
  }

  close() {
    if (!this.visible || this._closing) {
      return;
    }
    this._closing = true;
    this.catcher.visible = false;
    if (this._fade_tw != null && this._fade_tw.is_valid()) {
      this._fade_tw.kill();
    }
    this._fade_tw = this.create_tween();
    this._fade_tw.tween_property(this, 'modulate:a', 0.0, 0.13).set_ease(Tween.EASE_OUT);
    this._fade_tw.tween_callback(this.cb('_on_closed'));
  }

  is_open() {
    return this.visible && !this._closing;
  }

  _on_closed() {
    this.visible = false;
    this._closing = false;
    this._show_info(false);
  }

  /** Tutorial level gate (A6.5): n > 0 shows "GOAL Lv n" with a marigold tick
   *  on the level bar; 0 restores the milestone label. */
  set_goal_level(level) {
    this._goal_level = maxi(level, 0);
    if (this.station_id !== '') {
      this._refresh_level_bar();
    }
  }

  /** The "i" card: open / close it. */
  toggle_info() {
    this._show_info(!this.is_info_open());
    if (this.is_info_open()) {
      this.action.emit('sheet_info');
    }
  }

  is_info_open() {
    return this._info_card != null && this._info_card.visible;
  }

  // ================================================================ build
  _build() {
    this.catcher = new Control();
    this.catcher.name = 'SheetOutside';
    this.catcher.mouse_filter = Control.MOUSE_FILTER_STOP;
    this.catcher.gui_input.connect(this.cb('_on_catcher_input'));
    this.add_child(this.catcher);

    this._frame = new Panel();
    this._frame.mouse_filter = Control.MOUSE_FILTER_STOP;
    this._frame_sb = UiKit.box(new Color(0.77, 0.33, 0.18), 0.0);
    this._frame_sb.corner_radius_top_left = 26;
    this._frame_sb.corner_radius_top_right = 26;
    this._frame.add_theme_stylebox_override('panel', this._frame_sb);
    this.add_child(this._frame);
    this._pattern = new UiPattern('doodles', ['kettle', 'kulhad'], new Color(1, 1, 1, 0.12), 120.0);
    this._pattern.bake = true;
    this._frame.add_child(this._pattern);
    this._bottom = UiKit.panel(UiKit.BODY, 0.0);
    this._frame.add_child(this._bottom);

    this._content = new Control();
    this._content.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._frame.add_child(this._content);
    this._content.size = new Vector2(UiKit.DESIGN_W, CONTENT_H_FULL);

    // title ribbon
    const ribbon = new Panel();
    ribbon.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._ribbon_sb = UiKit.box(new Color(0.4, 0.15, 0.08), 14.0, 3, new Color(1.0, 0.78, 0.35, 0.9));
    ribbon.add_theme_stylebox_override('panel', this._ribbon_sb);
    this._content.add_child(ribbon);
    UiKit.place(ribbon, new Vector2(35, 15), new Vector2(650, 75));
    this._title = UiKit.label_in(ribbon, '', new Vector2(0, -4), new Vector2(650, 80), 34, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 6, new Color(0, 0, 0, 0.35));
    this.close_button = UiKit.close_button(CLOSE_D);
    this.close_button.name = 'SheetClose';
    this.close_button.position = CLOSE_AT;
    this.close_button.tapped.connect(this.cb('_on_close'));
    this._content.add_child(this.close_button);

    this._build_product_card();

    // upgrade cards
    const c_hire = this._upgrade_card(SIDE_SIZE, 'staff_plus', UiKit.MAROON, 'COOKS');
    const c_level = this._upgrade_card(MID_SIZE, 'arrow_up', UiKit.SAFFRON, 'LEVEL UP');
    const c_proc = this._upgrade_card(SIDE_SIZE, 'clock', UiKit.TEAL, 'SPEED');
    this._cards = [c_hire, c_level, c_proc];
    this._lvl_sb = c_level.get_theme_stylebox('panel');
    this._set_level_hero(true);
    // C2.5: "Not the bottleneck now" over COOKS and SPEED (hidden).
    this._rib_hire = StaffRows.grey_ribbon(c_hire, new Vector2(RIBBON_INSET, -StaffRows.GREY_RIBBON_H * 0.5 - 1.0),
      SIDE_SIZE.x - 2.0 * RIBBON_INSET);
    this._rib_proc = StaffRows.grey_ribbon(c_proc, new Vector2(RIBBON_INSET, -StaffRows.GREY_RIBBON_H * 0.5 - 1.0),
      SIDE_SIZE.x - 2.0 * RIBBON_INSET);

    // deltas
    const hrow = this._delta_row(c_hire, 'people', UiKit.WARN, SIDE_DELTA_Y);
    this._delta_hire = hrow.get_node('Text');
    this._delta_hire_icon = hrow.get_child(0);
    this._delta_pill = UiKit.pill(UiKit.TEAL, new Vector2(180, 38));
    c_level.add_child(this._delta_pill);
    this._delta_pill.position = new Vector2((MID_SIZE.x - 180.0) * 0.5, MID_DELTA_Y);
    const prow = new HBoxContainer();
    prow.alignment = BoxContainer.ALIGNMENT_CENTER;
    prow.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    prow.add_theme_constant_override('separation', 4);
    this._delta_pill.add_child(prow);
    UiKit.place(prow, new Vector2(0, 0), new Vector2(180, 38));
    this._delta_level_icon = new UiIcon('income', new Vector2(22, 22), Color.WHITE);
    this._delta_level_icon.size_flags_vertical = Control.SIZE_SHRINK_CENTER;
    this._delta_level_icon.visible = false;
    prow.add_child(this._delta_level_icon);
    this._delta_level = UiKit.label('+0', 21, Color.WHITE);
    this._delta_level.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    prow.add_child(this._delta_level);
    const srow = this._delta_row(c_proc, 'clock', UiKit.FINE, SIDE_DELTA_Y);
    this._delta_proc = srow.get_node('Text');
    this._delta_proc_icon = srow.get_child(0);

    // buttons
    this.btn_hire = this._card_button(c_hire, new Vector2(176, 66), 'HIRE');
    this.btn_hire.tapped.connect(this.cb('_on_hire'));
    this.btn_level = this._card_button(c_level, new Vector2(182, 72), 'UPGRADE');
    this.btn_level.hold_repeat = true;
    this.btn_level.tapped.connect(this.cb('_on_level'));
    this.btn_proc = this._card_button(c_proc, new Vector2(176, 66), 'UPGRADE');
    this.btn_proc.tapped.connect(this.cb('_on_proc'));

    // MENU row (station menus §8.1): shown after the first new dish.
    for (let k = 0; k < CHIP_XS.size(); k++) {
      this._chips.append(this._menu_chip(this._content, new Vector2(float(CHIP_XS[k]), CHIP_Y_PLAIN), CHIP_SIZE, k, true));
    }

    this._build_limit_banner();
    this._build_info();
    this._apply_layout(false, false, false);
  }

  /** Product card: icon, dish name, one line, the level bar and "Sells for
   *  [note] 17.70 a cup". */
  _build_product_card() {
    const card = new Panel();
    card.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._card_sb = UiKit.box(new Color(1.0, 0.94, 0.9), 16.0);
    this._card_sb.border_width_bottom = 4;
    this._card_sb.border_color = new Color(0, 0, 0, 0.12);
    card.add_theme_stylebox_override('panel', this._card_sb);
    this._content.add_child(card);
    UiKit.place(card, CARD_POS, CARD_SIZE);
    this._card = card;
    this._prod_icon = new UiIcon('kettle', new Vector2(104, 104), Color.WHITE, Color.WHITE);
    this._prod_icon.pad = 0.26;
    this._prod_icon.position = new Vector2(16, 14);
    card.add_child(this._prod_icon);
    this._prod_tex = new TextureRect();
    this._prod_tex.name = 'ProductDish';
    this._prod_tex.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._prod_tex.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED;
    this._prod_tex.expand_mode = TextureRect.EXPAND_IGNORE_SIZE;
    this._prod_tex.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS;
    this._prod_tex.visible = false;
    card.add_child(this._prod_tex);
    UiKit.place(this._prod_tex, new Vector2(16, 14), new Vector2(104, 104));
    this._prod_title = UiKit.label_in(card, '', new Vector2(136, 12), new Vector2(450, 46), 30, UiKit.MAROON,
      HORIZONTAL_ALIGNMENT_LEFT);
    this._prod_desc = UiKit.para(card, '', new Vector2(136, 58), 455.0, 18, UiKit.INK_SOFT, 2);
    this._info_btn = new UiButton('', UiKit.TEAL, new Vector2(44, 44));
    this._info_btn.name = 'InfoButton';
    this._info_btn.radius = 22.0;
    this._info_btn.lip_px = 3.0;
    this._info_btn.highlight = false;
    this._info_btn.set_glyph('info', new Vector2(26, 26));
    this._info_btn.position = new Vector2(CARD_SIZE.x - 58.0, 12);
    this._info_btn.tapped.connect(this.cb('_on_info'));
    card.add_child(this._info_btn);
    this._level_bar = new UiLevelBar(new Vector2(616, 28));
    this._level_bar.position = new Vector2(22, 130);
    card.add_child(this._level_bar);
    const sell = UiKit.panel(new Color(1, 1, 1, 0.75), 12.0);
    sell.name = 'SellsFor';
    card.add_child(sell);
    UiKit.place(sell, SELL_RECT.position, SELL_RECT.size);
    this._sell_row = new HBoxContainer();
    this._sell_row.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._sell_row.add_theme_constant_override('separation', 8);
    sell.add_child(this._sell_row);
    UiKit.place(this._sell_row, new Vector2(16, 0), new Vector2(SELL_RECT.size.x - 32.0, SELL_RECT.size.y));
    this._sell_lead = UiKit.label('Sells for', 20, UiKit.INK_SOFT, 0, UiKit.INK, 'body');
    this._sell_lead.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this._sell_row.add_child(this._sell_lead);
    const note = new UiIcon('note', new Vector2(33, 22));
    note.size_flags_vertical = Control.SIZE_SHRINK_CENTER;
    this._sell_row.add_child(note);
    this._sell_value = UiKit.label('', 25, UiKit.GAIN);
    this._sell_value.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this._sell_row.add_child(this._sell_value);
    this._sell_unit = UiKit.label('', 20, UiKit.INK_SOFT, 0, UiKit.INK, 'body');
    this._sell_unit.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this._sell_row.add_child(this._sell_unit);
    // C6.2: a one-dish counter has no MENU row, so its "×2 TODAY" sits at the
    // right end of the "Sells for" row.
    this._sell_tag = this._special_pill(sell, new Vector2(SELL_RECT.size.x - SPECIAL_TAG_SIZE.x - 12.0,
      (SELL_RECT.size.y - SPECIAL_TAG_SIZE.y) * 0.5));
  }

  /** The one "<stage> can't keep up" banner (hidden until a limit shows). */
  _build_limit_banner() {
    this._limit_banner = new Panel();
    this._limit_banner.name = 'LimitBanner';
    this._limit_banner.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    const sb = UiKit.box(BANNER_BG, 16.0, 3, UiKit.WARN);
    sb.border_width_bottom = 5;
    this._limit_banner.add_theme_stylebox_override('panel', sb);
    this._limit_banner.visible = false;
    this._content.add_child(this._limit_banner);
    UiKit.place(this._limit_banner, new Vector2(30, BANNER_Y), BANNER_SIZE);
    const ic = new UiIcon('excl', new Vector2(50, 50), Color.WHITE, UiKit.WARN);
    ic.position = new Vector2(14, (BANNER_SIZE.y - 50.0) * 0.5 - 1.0);
    this._limit_banner.add_child(ic);
    this._limit_title = UiKit.label_in(this._limit_banner, '', new Vector2(BANNER_TEXT_X, 10), new Vector2(330, 32), 21, UiKit.INK,
      HORIZONTAL_ALIGNMENT_LEFT);
    this._limit_title.clip_text = true;
    this._limit_sub = UiKit.label_in(this._limit_banner, '', new Vector2(BANNER_TEXT_X, 41), new Vector2(330, 28), 17, UiKit.INK_SOFT,
      HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
    this._limit_sub.clip_text = true;
    this.limit_btn = new UiButton('HIRE WAITER ›', UiKit.TEAL, BANNER_BTN);
    this.limit_btn.name = 'LimitButton';
    this.limit_btn.set_font_sizes(int(BANNER_BTN_PX[0]));
    this.limit_btn.lip_px = 5.0;
    this.limit_btn.radius = 14.0;
    this.limit_btn.press_sound = 'tap';
    this.limit_btn.position = new Vector2(BANNER_SIZE.x - BANNER_BTN.x - 12.0, (BANNER_SIZE.y - BANNER_BTN.y) * 0.5 - 2.0);
    this.limit_btn.tapped.connect(this.cb('_on_limit'));
    this._limit_banner.add_child(this.limit_btn);
  }

  /** "i": HOW THIS COUNTER EARNS, NUMBERS and MENU over a 35 % dim of the sheet. */
  _build_info() {
    this._info_dim = new ColorRect();
    this._info_dim.name = 'InfoDim';
    this._info_dim.color = new Color(0, 0, 0, 0.35);
    this._info_dim.mouse_filter = Control.MOUSE_FILTER_STOP;
    this._info_dim.gui_input.connect(this.cb('_on_info_input'));
    this._info_dim.visible = false;
    this._frame.add_child(this._info_dim);
    this._info_card = UiKit.panel(UiKit.CARD, 20.0, 3, UiKit.TEAL, true);
    this._info_card.name = 'InfoCard';
    this._info_card.gui_input.connect(this.cb('_on_info_input'));
    this._info_card.visible = false;
    this._frame.add_child(this._info_card);
    this._info_card.size = INFO_RECT.size;
    UiKit.label_in(this._info_card, 'HOW THIS COUNTER EARNS', new Vector2(28, 12), new Vector2(560, 36), 21, UiKit.TEAL,
      HORIZONTAL_ALIGNMENT_LEFT);
    for (let i = 0; i < 4; i++) {
      const t = new RichTextLabel();
      t.bbcode_enabled = true;
      t.fit_content = true;
      t.scroll_active = false;
      t.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
      t.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      t.add_theme_font_override('normal_font', UiKit.font_body());
      t.add_theme_font_override('bold_font', UiKit.font_bold());
      t.add_theme_font_size_override('normal_font_size', INFO_PX);
      t.add_theme_font_size_override('bold_font_size', INFO_PX);
      t.add_theme_color_override('default_color', UiKit.INK);
      this._info_card.add_child(t);
      UiKit.place(t, new Vector2(28, 52.0 + 34.0 * float(i)), new Vector2(596, 32));
      this._info_rows.append(t);
    }
    const div = new ColorRect();
    div.color = new Color(0, 0, 0, 0.1);
    div.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._info_card.add_child(div);
    UiKit.place(div, new Vector2(28, 196), new Vector2(596, 2));
    UiKit.label_in(this._info_card, 'NUMBERS', new Vector2(28, 204), new Vector2(300, 30), 17, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_LEFT);
    const caps = ['Max income (cooks only)', 'Cook time', 'Cooks', 'Price'];
    for (let i = 0; i < caps.size(); i++) {
      const y = 236.0 + 32.0 * float(i);
      UiKit.label_in(this._info_card, str(caps[i]), new Vector2(28, y), new Vector2(330, 30), 19, UiKit.INK, HORIZONTAL_ALIGNMENT_LEFT,
        0, UiKit.INK, 'body');
      const v = UiKit.label_in(this._info_card, '', new Vector2(360, y), new Vector2(264, 30), 19, UiKit.TEAL_DARK,
        HORIZONTAL_ALIGNMENT_LEFT);
      this._num_values.append(v);
    }
    UiKit.label_in(this._info_card, 'MENU', new Vector2(28, 370), new Vector2(300, 30), 17, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_LEFT);
    for (let k = 0; k < 4; k++) {
      this._mini_chips.append(this._menu_chip(this._info_card, new Vector2(28.0 + float(k) * (MINI_CHIP.x + 4.0), 402.0), MINI_CHIP, k, false));
    }
    UiKit.label_in(this._info_card, 'Tap anywhere to close', new Vector2(28, 500), new Vector2(400, 28), 17, UiKit.INK_SOFT,
      HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
  }

  /** The card's four lines, NUMBERS and MENU for the open station. */
  _fill_info() {
    const id = this.station_id;
    const u = UiKit.station_unit(id);
    const us = UiKit.station_unit_plural(id);
    const lines = [
      [UiKit.SAFFRON.darkened(0.1), this.tr('LEVEL UP'), fmt(this.tr('every %s sells for more.'), u)],
      [UiKit.MAROON, this.tr('COOKS'), fmt(this.tr('one more cook, more %s at once.'), us)],
      [UiKit.TEAL, this.tr('SPEED'), fmt(this.tr('each %s is made faster.'), u)],
      [UiKit.MARIGOLD.darkened(0.2), Fmt.level(25) + ' · 50 · 100', fmt(this.tr('price ×%s and a new dish.'), StationSheet._milestone_mult_text())],
    ];
    for (let i = 0; i < this._info_rows.size(); i++) {
      const l = lines[i];
      this._info_rows[i].text = fmt('[color=#%s][b]%s[/b][/color][b]:[/b] %s', l[0].to_html(false), l[1], l[2]);
    }
    if (id === '') {
      return;
    }
    const emp = int(Game.station_employees(id));
    this._num_values[0].text = Fmt.per_min(Game.station_income_per_min(id)) + ' ' + Fmt.unit_min();
    this._num_values[1].text = this.tr('{v} a {unit}').format({ 'v': Fmt.secs(Game.processing_time(id)), 'unit': u });
    this._num_values[2].text = this.tr('{n} of {max}').format({ 'n': emp, 'max': UiKit.max_employees(id) });
    this._num_values[3].text = this.tr('{v} a {unit}').format({ 'v': Fmt.price(Game.price(id)), 'unit': u });
    this._refresh_chips(this._mini_chips);
  }

  /** The milestone price jump as the economy has it ("1.3", "2"). */
  static _milestone_mult_text() {
    const g = UiKit.autoload('Game');
    let m = 2.0;
    if (g != null) {
      const e = g.get('eco');
      if (is_dict(e)) {
        m = float(dget(e, 'milestone_price_mult', 2.0));
      }
    }
    if (is_equal_approx(m, roundf(m))) {
      return fmt('%d', int(roundf(m)));
    }
    return fmt('%.2f', m).rstrip('0').rstrip('.');
  }

  _show_info(on) {
    if (this._info_card == null) {
      return;
    }
    if (on) {
      this._fill_info();
    }
    this._info_dim.visible = on;
    this._info_card.visible = on;
    if (on) {
      this._info_card.modulate = this._info_card.modulate.with_a(0.0);
      this._info_card.create_tween().tween_property(this._info_card, 'modulate:a', 1.0, 0.12);
    }
  }

  _on_info_input(event) {
    if (event instanceof InputEventMouseButton) {
      const mb = event;
      if (mb.pressed && mb.button_index === MOUSE_BUTTON_LEFT) {
        this._info_dim.accept_event();
        this._show_info(false);
      }
    }
  }

  /** One MENU chip: a small card with the dish icon (or a lock), the EN name
   *  and the price (or "at Lv 25"). On the sheet a tap toasts the Hindi name +
   *  joke (`tappable`); the "i" card's chips just show. */
  _menu_chip(parent, pos, sz, k, tappable) {
    const c = UiKit.card(UiKit.CARD, 12.0, 3);
    c.name = fmt('MenuChip%d', k);
    c.mouse_filter = tappable ? Control.MOUSE_FILTER_STOP : Control.MOUSE_FILTER_IGNORE;
    if (tappable) {
      c.gui_input.connect(bindv(this.cb('_on_chip_input'), k));
    }
    parent.add_child(c);
    UiKit.place(c, pos, sz);
    const sb = c.get_theme_stylebox('panel');
    const icon = new TextureRect();
    icon.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    icon.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED;
    icon.expand_mode = TextureRect.EXPAND_IGNORE_SIZE;
    icon.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS;
    c.add_child(icon);
    UiKit.place(icon, new Vector2(8, (sz.y - 45.0) * 0.5 + 1.0), new Vector2(40, 45));
    const lock = new UiIcon('lock', new Vector2(28, 28));
    lock.position = new Vector2(14, (sz.y - 28.0) * 0.5);
    c.add_child(lock);
    const name_l = UiKit.label_in(c, '', CHIP_NAME_POS.sub(new Vector2(0, (CHIP_SIZE.y - sz.y) * 0.5)), new Vector2(sz.x - 58.0, 34),
      int(CHIP_NAME_PX[0]), UiKit.TEAL_DARK, HORIZONTAL_ALIGNMENT_LEFT);
    name_l.autowrap_mode = TextServer.AUTOWRAP_OFF;
    name_l.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS;
    name_l.clip_text = true;
    const sub = UiKit.label_in(c, '', new Vector2(CHIP_NAME_POS.x, sz.y - 32.0), new Vector2(sz.x - 58.0, 26), CHIP_SUB_PX, UiKit.GAIN,
      HORIZONTAL_ALIGNMENT_LEFT);
    sub.clip_text = true;
    // C6.2: "×2 TODAY" on today's special, straddling the chip's top edge
    // on the sheet, its bottom edge in the "i" card (under the MENU caption).
    const ty = tappable ? -SPECIAL_TAG_SIZE.y * 0.5 : sz.y - SPECIAL_TAG_SIZE.y * 0.5 + 4.0;
    const tag = this._special_pill(c, new Vector2(sz.x - SPECIAL_TAG_SIZE.x - 4.0, ty));
    // Year one, Stage 3: the dish's recipe stars (a star and the count), bottom right.
    const star = new UiIcon('star', new Vector2(22, 22), UiKit.MARIGOLD);
    star.position = new Vector2(sz.x - 48.0, sz.y - 29.0);
    star.visible = false;
    c.add_child(star);
    const stars_l = UiKit.label_in(c, '', new Vector2(sz.x - 26.0, sz.y - 32.0), new Vector2(24, 26), CHIP_SUB_PX, UiKit.MAROON,
      HORIZONTAL_ALIGNMENT_LEFT);
    stars_l.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    stars_l.visible = false;
    return { 'panel': c, 'sb': sb, 'icon': icon, 'lock': lock, 'name': name_l, 'sub': sub, 'tag': tag['tag'],
      'tag_text': tag['tag_text'], 'name_y': name_l.position.y, 'name_h': name_l.size.y, 'star': star, 'stars': stars_l };
  }

  /** C6.2: a hidden "×2 TODAY" pill (maroon, marigold rim) at `pos` in
   *  `parent`: {tag, tag_text} for _set_special_tag(). */
  _special_pill(parent, pos) {
    const tag = UiKit.pill(UiKit.MAROON, SPECIAL_TAG_SIZE);
    tag.name = 'SpecialTag';
    tag.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    const sbt = tag.get_theme_stylebox('panel');
    if (sbt != null) {
      sbt.set_border_width_all(2);
      sbt.border_color = UiKit.MARIGOLD;
    }
    parent.add_child(tag);
    tag.position = pos;
    const tl = UiKit.label_in(tag, '', new Vector2(4, -6), new Vector2(SPECIAL_TAG_SIZE.x - 8.0, SPECIAL_TAG_SIZE.y + 12.0),
      int(SPECIAL_TAG_PX[0]), Color.WHITE);
    tl.name = 'Text';
    tl.clip_text = true;
    tag.visible = false;
    return { 'tag': tag, 'tag_text': tl };
  }

  /** The largest of CHIP_NAME_PX at which `name` fits `w` on one line, as
   *  (px, 1); else (CHIP_NAME_2L_PX, 2): two lines (see CHIP_NAME_PX). */
  static _chip_name_fit(name, w = CHIP_NAME_SIZE.x) {
    const f = UiKit.font_bold();
    for (const v of CHIP_NAME_PX) {
      const px = int(v);
      if (f == null || f.get_string_size(name, HORIZONTAL_ALIGNMENT_LEFT, -1, px).x <= w) {
        return new Vector2i(px, 1);
      }
    }
    return new Vector2i(CHIP_NAME_2L_PX, 2);
  }

  /** Sets a chip's name label to its fitted size, on one line or two. */
  static _fit_chip_name(ch) {
    const name_l = ch['name'];
    const fit = StationSheet._chip_name_fit(name_l.text, name_l.size.x);
    name_l.add_theme_font_size_override('font_size', fit.x);
    const two = fit.y > 1;
    name_l.autowrap_mode = two ? TextServer.AUTOWRAP_WORD : TextServer.AUTOWRAP_OFF;
    name_l.max_lines_visible = two ? 2 : -1;
    name_l.add_theme_constant_override('line_spacing', two ? CHIP_NAME_2L_SPACING : -int(fit.x * 0.32));
    const h = two ? CHIP_NAME_2L_H : float(ch['name_h']);
    name_l.set_indexed('position:y', float(ch['name_y']) - (h - float(ch['name_h'])) * 0.5);
    name_l.set_indexed('size:y', h);
  }

  /** Fills a row of MENU chips for the open station (prices, locks). */
  _refresh_chips(chips) {
    const id = this.station_id;
    const ids = id !== '' ? Game.dish_ids(id) : [];
    const n = id !== '' ? Game.dishes_unlocked(id) : 0;
    const special = id !== '' ? Game.special_dish() : '';
    for (let k = 0; k < chips.size(); k++) {
      const ch = chips[k];
      const panel = ch['panel'];
      if (k >= ids.size()) {
        panel.visible = false;
        continue;
      }
      panel.visible = true;
      const dish = ids[k];
      const unlocked = k < n;
      this._set_special_tag(ch, unlocked && special !== '' && dish === special);
      const sb = ch['sb'];
      const icon = ch['icon'];
      const lock = ch['lock'];
      const name_l = ch['name'];
      const sub = ch['sub'];
      name_l.text = this.tr(Game.dish_name(id, dish));
      StationSheet._fit_chip_name(ch);
      if (unlocked) {
        sb.bg_color = UiKit.CARD;
        sb.border_color = k === n - 1 ? UiKit.MARIGOLD : UiKit.CARD.darkened(0.16);
        sb.set_border_width_all(k === n - 1 ? 3 : 0);
        sb.border_width_bottom = 3;
        icon.texture = DishArt.icon_texture(dish);
        icon.visible = true;
        lock.visible = false;
        name_l.add_theme_color_override('font_color', UiKit.TEAL_DARK);
        sub.text = Fmt.price(Game.dish_price(id, dish));
        sub.add_theme_color_override('font_color', UiKit.GAIN);
        const ns = Game.dish_stars(dish);
        ch['star'].visible = ns > 0;
        ch['stars'].visible = ns > 0;
        ch['stars'].text = str(ns);
      } else {
        sb.bg_color = CHIP_LOCKED_FACE;
        sb.set_border_width_all(0);
        sb.border_width_bottom = 3;
        sb.border_color = CHIP_LOCKED_FACE.darkened(0.16);
        icon.visible = false;
        lock.visible = true;
        name_l.add_theme_color_override('font_color', UiKit.INK_SOFT);
        sub.text = this.tr('at {lv}').format({ 'lv': Fmt.level(Game.dish_unlock_level(id, dish)) });
        ch['star'].visible = false;
        ch['stars'].visible = false;
        sub.add_theme_color_override('font_color', UiKit.INK_SOFT);
      }
      sub.add_theme_font_size_override('font_size', CHIP_SUB_PX);
    }
  }

  _on_chip_input(event, k) {
    if (!(event instanceof InputEventMouseButton)) {
      return;
    }
    const mb = event;
    if (!mb.pressed || mb.button_index !== MOUSE_BUTTON_LEFT || this.station_id === '') {
      return;
    }
    const ids = Game.dish_ids(this.station_id);
    if (k >= ids.size()) {
      return;
    }
    const ch = this._chips[k];
    ch['panel'].accept_event();
    UiKit.ripple(ch['panel']);
    const dish = ids[k];
    const hi = Game.dish_name_hi(this.station_id, dish);
    let head = Game.dish_name(this.station_id, dish) + (hi !== '' ? ' / ' + hi : '');
    if (UiKit.is_hindi()) {
      head = this.tr(Game.dish_name(this.station_id, dish));
    }
    let body = this.tr(Game.dish_desc(this.station_id, dish));
    // Year one, Stage 3: serves to the dish's next recipe star.
    const ss = Game.dish_star_state(dish);
    if (bool(dget(ss, 'on', false)) && k < Game.dishes_unlocked(this.station_id)) {
      if (int(dget(ss, 'next_at', 0)) > 0) {
        body += '\n' + this.tr('Recipe stars {s}: {have} / {need} serves to the next.').format({ 's': int(dget(ss, 'stars', 0)),
          'have': Fmt.count(int(dget(ss, 'have', 0))), 'need': Fmt.count(int(dget(ss, 'next_at', 0))) });
      } else {
        body += '\n' + this.tr('Every recipe star earned!');
      }
    }
    if (callable_valid(this.toast_fn)) {
      this.toast_fn(head + '\n' + body);
    }
  }

  /** C6.2: a chip's "×2 TODAY" tag (text re-read for a language change). */
  _set_special_tag(ch, on) {
    const tv = dget(ch, 'tag');
    const tag = tv instanceof Control ? tv : null;
    if (tag == null) {
      return;
    }
    if (on) {
      const tl = ch['tag_text'];
      const t = this.tr(SPECIAL_TAG);
      if (tl.text !== t) {
        tl.text = t;
        tl.add_theme_font_size_override('font_size', StationSheet._fit_px(t, SPECIAL_TAG_PX, SPECIAL_TAG_SIZE.x - 10.0, false));
      }
    }
    tag.visible = on;
  }

  _on_special_changed() {
    if (this.visible && this.station_id !== '') {
      this.refresh();
    }
  }

  _on_menu_unlocked(id, _dish) {
    if (this.visible && id === this.station_id) {
      this.refresh();
    }
  }

  _upgrade_card(sz, icon_name, icon_bg, caption) {
    const c = UiKit.card(UiKit.CARD, 16.0, 5);
    this._content.add_child(c);
    c.size = sz;
    const d = sz.y < 250.0 ? SIDE_ICON : MID_ICON;
    const ic = new UiIcon(icon_name, new Vector2(d, d), Color.WHITE, icon_bg);
    ic.position = new Vector2((sz.x - d) * 0.5, sz.y < 250.0 ? 10.0 : 14.0);
    c.add_child(ic);
    UiKit.label_in(c, caption, new Vector2(0, ic.position.y + d), new Vector2(sz.x, 32), 22, UiKit.TEAL_DARK);
    return c;
  }

  _delta_row(card, icon_name, col, y) {
    const row = new HBoxContainer();
    row.alignment = BoxContainer.ALIGNMENT_CENTER;
    row.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    row.add_theme_constant_override('separation', 4);
    card.add_child(row);
    UiKit.place(row, new Vector2(0, y), new Vector2(card.size.x, 38));
    const ic = new UiIcon(icon_name, new Vector2(26, 26), col);
    ic.size_flags_vertical = Control.SIZE_SHRINK_CENTER;
    row.add_child(ic);
    const l = UiKit.label('', 22, col);
    l.name = 'Text';
    l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    row.add_child(l);
    return row;
  }

  _card_button(card, sz, caption) {
    const b = new UiButton(caption, UiKit.SAFFRON, sz);
    b.set_font_sizes(20, 24);
    b.big_ring = true;
    card.add_child(b);
    b.position = new Vector2((card.size.x - sz.x) * 0.5, card.size.y - sz.y - 12.0);
    return b;
  }

  // ================================================================ layout
  _layout() {
    const vp = this.get_viewport().get_visible_rect().size;
    const sheet_h = maxf(vp.y * SHEET_FRAC, this._content_h);
    this._sheet_top = maxf(vp.y - sheet_h, 0.0);
    this._place_frame(this._sheet_top);
  }

  _place_frame(top) {
    const vp = this.get_viewport().get_visible_rect().size;
    UiKit.place(this.catcher, Vector2.ZERO, new Vector2(vp.x, top));
    UiKit.place(this._frame, new Vector2(0, top), new Vector2(vp.x, vp.y - top));
    UiKit.place(this._pattern, Vector2.ZERO, new Vector2(vp.x, this._content_h));
    UiKit.place(this._bottom, new Vector2(0, this._content_h), new Vector2(vp.x, maxf(vp.y - top - this._content_h, 0.0)));
    this._content.position = new Vector2((vp.x - UiKit.DESIGN_W) * 0.5, 0.0);
    if (this._info_dim != null) {
      UiKit.place(this._info_dim, Vector2.ZERO, new Vector2(vp.x, vp.y - top));
      this._info_card.position = this._content.position.add(INFO_RECT.position);
    }
  }

  /** Places the banner, the upgrade cards and the MENU chips for the mode:
   *  banner (a limit), chips (2+ dishes); the sheet grows only with both. */
  _apply_layout(banner, chips, animate) {
    const key = fmt('%s|%s', banner, chips);
    if (key === this._layout_key) {
      return;
    }
    this._layout_key = key;
    this._banner_on = banner;
    this._chips_on = chips;
    let y = CARDS_Y_PLAIN;
    if (banner) {
      y = CARDS_Y_BANNER;
    } else if (chips) {
      y = CARDS_Y_CHIPS;
    }
    for (let i = 0; i < this._cards.size(); i++) {
      const c = this._cards[i];
      const mid = i === 1;
      UiKit.place(c, new Vector2(float(CARD_XS[i]), y + (mid ? 0.0 : 8.0)), mid ? MID_SIZE : SIDE_SIZE);
    }
    const chip_y = banner ? CHIP_Y_FULL : CHIP_Y_PLAIN;
    for (let k = 0; k < this._chips.size(); k++) {
      const ch = this._chips[k]['panel'];
      ch.position = new Vector2(float(CHIP_XS[k]), chip_y);
      if (!chips) {
        ch.visible = false;
      }
    }
    this._limit_banner.visible = banner;
    if (banner && animate && this.visible && !this._closing) {
      this._limit_banner.modulate = this._limit_banner.modulate.with_a(0.0);
      this._limit_banner.create_tween().tween_property(this._limit_banner, 'modulate:a', 1.0, 0.15);
    } else {
      this._limit_banner.modulate = this._limit_banner.modulate.with_a(1.0);
    }
    const h = (banner && chips) ? CONTENT_H_FULL : CONTENT_H;
    if (absf(h - this._content_h) > 0.5) {
      this._content_h = h;
      const vp = this.get_viewport().get_visible_rect().size;
      const top = maxf(vp.y - maxf(vp.y * SHEET_FRAC, this._content_h), 0.0);
      if (animate && this.visible && !this._closing) {
        if (this._top_tw != null && this._top_tw.is_valid()) {
          this._top_tw.kill();
        }
        this._top_tw = this.create_tween();
        this._top_tw.tween_method(this.cb('_place_frame'), this._sheet_top, top, 0.18).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT);
        this._sheet_top = top;
      } else {
        this._sheet_top = top;
        this._place_frame(top);
      }
    }
  }

  _apply_theme(id) {
    const col = UiKit.station_color(id);
    const ui = UiKit.station_ui(id);
    this._frame_sb.bg_color = col;
    this._ribbon_sb.bg_color = col.darkened(0.48);
    this._card_sb.bg_color = col.lerp(Color.WHITE, 0.87);
    this._pattern.set_motifs(dget(ui, 'doodles', ['leaf']).map((m) => str(m)));
    this._title.text = UiKit.station_title(id);
    this._prod_icon.set_icon(str(dget(ui, 'icon', 'kulhad')));
    this._prod_title.add_theme_color_override('font_color', col.darkened(0.45));
    this._level_bar.set_colors(col.lerp(Color.WHITE, 0.62), col.darkened(0.2));
  }

  // ================================================================ refresh
  refresh() {
    if (this.station_id === '') {
      return;
    }
    const id = this.station_id;
    const p = Game.product(id);
    this._prod_title.text = this.tr(str(dget(p, 'name', ''))).to_upper();
    this._prod_desc.text = this.tr(str(dget(p, 'desc', '')));
    // Station menus: from the second dish on, the card's picture is the dish.
    const many = Game.dishes_unlocked(id) > 1;
    this._prod_icon.visible = !many;
    this._prod_tex.visible = many;
    if (many) {
      this._prod_tex.texture = DishArt.icon_texture(Game.newest_dish(id));
    }
    this._refresh_sells(many);
    this._refresh_level_bar();
    this._refresh_deltas();
    this._refresh_buttons();
    if (many) {
      this._refresh_chips(this._chips);
    }
    if (this.is_info_open()) {
      this._fill_info();
    }
  }

  /** "Sells for [note] 17.70 a cup" / "Avg [note] 21.40 a plate" (the menu
   *  price, weighted by how often each unlocked dish is ordered). */
  _refresh_sells(many) {
    const id = this.station_id;
    const u = UiKit.station_unit(id);
    let v = Game.price(id);
    if (many) {
      let t = 0.0;
      const w = Game.menu_weights(id);
      const ids = Game.dish_ids(id);
      const n = mini(Game.dishes_unlocked(id), ids.size());
      let sw = 0.0;
      for (let k = 0; k < n; k++) {
        const wk = k < w.size() ? float(w[k]) : 1.0;
        t += wk * Game.dish_price(id, ids[k]);
        sw += wk;
      }
      if (sw > 0.0) {
        v = t / sw;
      }
    }
    this._sell_lead.text = many ? 'Avg' : 'Sells for';
    this._sell_value.text = Fmt.price(v);
    this._sell_unit.text = fmt(this.tr('a %s'), u);
    // C6.2: with a MENU row the special's chip carries the tag instead.
    const dids = Game.dish_ids(id);
    const special = Game.special_dish();
    this._set_special_tag(this._sell_tag, !many && special !== '' && !dids.is_empty() && dids[0] === special);
  }

  /** Level bar labels (A6.5): "Lv 12" ... "Lv 25: COFFEE" / "MAX" / "GOAL Lv n". */
  _refresh_level_bar() {
    const id = this.station_id;
    const lvl = int(Game.station_level(id));
    const ms = int(Game.level_milestone(id));
    this._level_bar.set_values(lvl, ms, float(Game.level_bar_fill(id)));
    let right;
    if (this._goal_level > 0) {
      right = fmt(this.tr('GOAL %s'), Fmt.level(this._goal_level));
      this._level_bar.set_goal_tick(float(this._goal_level) / float(maxi(ms, 1)));
    } else {
      this._level_bar.set_goal_tick(-1.0);
      if (Game.level_maxed(id)) {
        right = this.tr('MAX');
      } else {
        right = Fmt.level(ms);
        for (const dish of Game.dish_ids(id)) {
          if (Game.dish_unlock_level(id, dish) === ms) {
            right = fmt('%s: %s', Fmt.level(ms), this.tr(Game.dish_name(id, dish)).to_upper());
            break;
          }
        }
      }
    }
    this._level_bar.set_labels(Fmt.level(lvl), right);
  }

  /** LEVEL UP "+0.70 a cup", COOKS "+1 cook", SPEED "2.0 s → 1.9 s"; the COOKS
   *  and SPEED gains turn grey while another stage limits the takings, and the
   *  limit banner says which. */
  _refresh_deltas() {
    const id = this.station_id;
    const unit = UiKit.station_unit(id);
    if (Game.level_maxed(id)) {
      this._delta_level.text = this.tr('MAX');
      this._delta_level_icon.visible = false;
    } else {
      const gain = UiKit.gfloat('level_up_price_gain', [id], -1.0);
      if (gain >= 0.0) {
        this._delta_level.text = this.tr('+{v} a {unit}').format({ 'v': Fmt.price(gain), 'unit': unit });
        this._delta_level_icon.visible = false;
      } else {
        this._delta_level.text = '+' + Fmt.income(Game.level_up_gain(id));
        this._delta_level_icon.visible = true;
      }
    }
    this._delta_level.add_theme_font_size_override('font_size', StationSheet._fit_px(this._delta_level.text, [21, 20, 19, 18], 168.0, false));
    const limit = UiKit.gstr('station_limit', [id], '');
    // C2.5: one source. With the readout, COOKS and SPEED grey (and carry the
    // ribbon) each when Game.station_help says it will not help; without it,
    // both grey while station_limit names another stage (0.3.7).
    const st = Game.bottleneck_state();
    const allowed = this._banner_allowed();
    let grey_hire = limit !== '' && allowed;
    let grey_proc = grey_hire;
    let rib_hire = false;
    let rib_proc = false;
    if (!dempty(st)) {
      rib_hire = allowed && StaffRows.help_ribbon(id, 'cook') !== '';
      rib_proc = allowed && StaffRows.help_ribbon(id, 'speed') !== '';
      grey_hire = rib_hire;
      grey_proc = rib_proc;
    }
    if (Game.hire_maxed(id)) {
      this._set_delta(this._delta_hire, this._delta_hire_icon, this.tr('{n}/{max} cooks').format({ 'n': int(Game.station_employees(id)),
        'max': UiKit.max_employees(id) }), grey_hire, UiKit.WARN);
    } else {
      this._set_delta(this._delta_hire, this._delta_hire_icon, this.tr('+1 cook'), grey_hire, UiKit.WARN);
    }
    if (Game.proc_maxed(id)) {
      this._set_delta(this._delta_proc, this._delta_proc_icon, this.tr('MAX'), grey_proc, UiKit.FINE);
    } else {
      const t = Game.processing_time(id);
      const nxt = t / (1.0 + float(Game.processing_step_pct(id)) / 100.0);
      this._set_delta(this._delta_proc, this._delta_proc_icon, StationSheet.secs_pair(t, nxt), grey_proc, UiKit.FINE);
    }
    // No ribbon on a maxed card (nothing to buy there).
    this._set_ribbon(this._rib_hire, rib_hire && !Game.hire_maxed(id));
    this._set_ribbon(this._rib_proc, rib_proc && !Game.proc_maxed(id));
    if (dempty(st)) {
      this._refresh_banner(limit);
    } else {
      this._refresh_banner_fix(st);
    }
    this._log_open();
  }

  /** C2.5: shows / hides a grey ribbon (text re-read for a language change);
   *  not_bottleneck_shown {button, station} once a session. */
  _set_ribbon(p, on) {
    if (p == null) {
      return;
    }
    if (on && !p.visible) {
      const lv = p.get_node_or_null('Text');
      const l = lv instanceof Label ? lv : null;
      const t = this.tr(StaffRows.NOT_BOTTLENECK);
      if (l != null && l.text !== t) {
        l.text = t;
        l.add_theme_font_size_override('font_size', StaffRows.fit_px(t, StaffRows.GREY_RIBBON_PX, p.size.x - 16.0));
      }
      if (!StationSheet._nb_sent) {
        StationSheet._nb_sent = true;
        Analytics.event('not_bottleneck_shown', { 'button': p === this._rib_hire ? 'cooks' : 'speed', 'station': this.station_id });
      }
    }
    p.visible = on;
  }

  /** Debug: "[ui] sheet <id> ribbons: cooks,speed fix=HIRE WAITER" once per open. */
  _log_open() {
    if (this._open_logged) {
      return;
    }
    this._open_logged = true;
    if (!OS.is_debug_build()) {
      return;
    }
    const ribs = [];
    if (this._rib_hire != null && this._rib_hire.visible) {
      ribs.append('cooks');
    }
    if (this._rib_proc != null && this._rib_proc.visible) {
      ribs.append('speed');
    }
    const fl = !dempty(this.fix_target) ? str(dget(this.fix_target, 'label', '')) : '';
    print(fmt('[ui] sheet %s ribbons: %s fix=%s', this.station_id, !ribs.is_empty() ? ribs.join(',') : 'none',
      fl !== '' ? fl : 'none'));
  }

  /** "2.0 s → 1.9 s": one decimal, two when one would not show the change. */
  static secs_pair(a, b) {
    let fa = fmt('%.1f', a);
    let fb = fmt('%.1f', b);
    if (fa === fb) {
      fa = fmt('%.2f', a);
      fb = fmt('%.2f', b);
    }
    return fa + Fmt.unit_s() + ' → ' + fb + Fmt.unit_s();
  }

  /** greyed: another stage is the limit, so this gain will not show in the
   *  takings yet (the button stays buyable). */
  _set_delta(l, icon, text, greyed, col) {
    l.text = text;
    icon.visible = true;
    icon.set_tint(greyed ? GAIN_GREY : col);
    l.add_theme_font_size_override('font_size', StationSheet._fit_px(text, [DELTA_PX, 20, 19, 18], 150.0, false));
    l.add_theme_color_override('font_color', greyed ? GAIN_GREY : col);
  }

  /** The banner for `limit` (Game.station_limit label; "" hides it). Shown only
   *  while its button may be pressed and no tutorial beat runs; then places the
   *  layout (banner, MENU chips). */
  _refresh_banner(limit) {
    this._gate_was = this._banner_allowed();
    const info = limit !== '' && this._gate_was ? this._limit_info(limit) : {};
    this._apply_banner(info);
  }

  /** C2.5: the banner from the readout state (Game.bottleneck_state()). */
  _refresh_banner_fix(st) {
    this._gate_was = this._banner_allowed();
    const info = this._gate_was ? this._fix_info(st) : {};
    this._apply_banner(info);
  }

  /** Shows `info` ({title, sub, button, target, fix, cost}; {} hides the
   *  banner): a fix button (saffron, caption + price, action "fix") when
   *  info.fix is set, else the old teal "goto_limit" button (or none). Then
   *  LEVEL UP's hero border, the coach hand and the layout. */
  _apply_banner(info) {
    const show = !dempty(info);
    const btn = show ? str(dget(info, 'button', '')) : '';
    const fv = dget(info, 'fix', {});
    const fix = is_dict(fv) && btn !== '' ? fv : {};
    this.fix_target = ddup(fix, true);
    if (show) {
      this.limit_target = btn !== '' ? str(dget(info, 'target', '')) : '';
      const cost = !dempty(fix) ? str(dget(info, 'cost', '')) : '';
      const key = fmt('%s|%s|%s|%s|%s|%s', dget(info, 'title', ''), dget(info, 'sub', ''), btn, this.limit_target, cost,
        str(dget(fix, 'kind', '')));
      if (key !== this._limit_key) {
        this._limit_key = key;
        this._limit_title.text = str(dget(info, 'title', ''));
        this._limit_sub.text = str(dget(info, 'sub', ''));
        this.limit_btn.visible = btn !== '';
        let text_w = BANNER_SIZE.x - BANNER_TEXT_X - 16.0;
        if (btn !== '') {
          this._set_btn_mode(!dempty(fix));
          this.limit_btn.set_caption(btn);
          this.limit_btn.set_cost(cost);
          this.limit_btn.set_font_sizes(this._fit_btn_px(btn), FIX_COST_PX);
          text_w = this.limit_btn.position.x - BANNER_TEXT_X - 10.0;
        }
        this._limit_title.set_indexed('size:x', text_w);
        this._limit_sub.set_indexed('size:x', text_w);
        this._limit_title.add_theme_font_size_override('font_size', StationSheet._fit_px(this._limit_title.text, [21, 20, 19, 18], text_w, false));
        this._limit_sub.add_theme_font_size_override('font_size', StationSheet._fit_px(this._limit_sub.text, [17, 16, 15], text_w, true));
      }
    } else {
      this.limit_target = '';
      this._limit_key = '';
    }
    this._refresh_fix_afford();
    const fix_now = !dempty(this.fix_target);
    // LEVEL UP is not the hero while the banner offers the real fix.
    this._set_level_hero(!fix_now);
    if (fix_now && !this._fix_was) {
      this._coach_fix();
    }
    this._fix_was = fix_now;
    const chips = this.station_id !== '' && Game.dishes_unlocked(this.station_id) > 1;
    this._apply_layout(show, chips, true);
  }

  /** C2.5: the banner for the readout state: {} when the limit is this
   *  counter's own kitchen (COOKS and SPEED here are the fix) or nothing
   *  limits; else the limit's title and line, and the fix (Game's
   *  bottleneck_fix(), the state's "fix") as the button, except LEVEL UP on
   *  this very counter (the hero card is right below) and a maxed stage. */
  _fix_info(st) {
    const id = this.station_id;
    const capped = bool(dget(st, 'road_capped', false));
    const limit = capped ? 'road' : str(dget(st, 'limit', ''));
    const slow = str(dget(st, 'station', ''));
    if (limit === '' || id === '') {
      return {};
    }
    if (limit === 'cooks' && (slow === '' || slow === id)) {
      return {};
    }
    const fv = dget(st, 'fix', {});
    const fix = is_dict(fv) ? fv : {};
    const kind = str(dget(fix, 'kind', 'none'));
    const info = { 'title': '', 'sub': this.tr("More cooks or speed won't help yet."), 'button': '', 'target': '',
      'fix': {}, 'cost': '' };
    let target = '';
    switch (limit) {
      case 'waiters':
        info['title'] = this.tr("Waiters can't keep up.");
        target = 'waiters';
        break;
      case 'cashiers':
        info['title'] = this.tr("Cashiers can't keep up.");
        target = 'cashiers';
        break;
      case 'seats':
        info['title'] = this.tr('All seats are full.');
        target = 'tables';
        if (kind === 'none') {
          info['sub'] = this.tr('Every table is built. LEVEL UP pays more.');
        }
        break;
      case 'cooks':
        info['title'] = fmt(this.tr("The %s can't keep up."), this.tr(Game.station_name(slow)));
        target = 'station:' + slow;
        break;
      case 'road':
        info['title'] = this.tr('Every traveller is served.');
        if (kind !== 'signboard') {
          info['sub'] = this.tr('LEVEL UP: each one pays more.');
        }
        break;
      default:
        return {};
    }
    if (kind === 'none' || str(dget(fix, 'label', '')) === '') {
      return info;
    }
    const fst = str(dget(fix, 'station', ''));
    if (kind === 'level') {
      if (fst === id || fst === '') {
        return info;
      }
      target = 'station:' + fst;
    } else if (kind === 'signboard') {
      target = '';
    } else if (kind === 'cook' || kind === 'speed') {
      target = fst !== '' ? 'station:' + fst : target;
    }
    info['button'] = this.tr(str(fix['label']));
    info['cost'] = Fmt.price(float(dget(fix, 'cost', 0.0)));
    info['target'] = target;
    info['fix'] = fix;
    return info;
  }

  /** The banner button: the saffron fix button (caption + price) or the old
   *  teal navigation button. */
  _set_btn_mode(fix) {
    const m = fix ? 1 : 0;
    if (m === this._btn_fix_mode) {
      return;
    }
    this._btn_fix_mode = m;
    const sz = fix ? FIX_BTN : BANNER_BTN;
    this.limit_btn.custom_minimum_size = sz;
    this.limit_btn.size = sz;
    this.limit_btn.position = new Vector2(BANNER_SIZE.x - sz.x - 12.0, (BANNER_SIZE.y - sz.y) * 0.5 - 2.0);
    this.limit_btn.set_face(fix ? UiKit.SAFFRON : UiKit.TEAL);
    this.limit_btn.big_ring = fix;
    if (!fix) {
      this.limit_btn.set_cost('');
      this.limit_btn.set_affordable(true);
    }
  }

  /** The fix button greys while its price is out of reach (it still opens the
   *  card: a tap is navigation). */
  _refresh_fix_afford() {
    if (dempty(this.fix_target)) {
      return;
    }
    this.limit_btn.set_affordable(Game.can_afford(float(dget(this.fix_target, 'cost', 0.0))));
  }

  /** LEVEL UP's marigold hero border (off while the banner offers a fix). */
  _set_level_hero(on) {
    if (this._lvl_sb == null) {
      return;
    }
    this._lvl_sb.set_border_width_all(on ? 3 : 0);
    this._lvl_sb.border_width_bottom = 5;
    this._lvl_sb.border_color = on ? UiKit.MARIGOLD : UiKit.CARD.darkened(0.16);
  }

  /** The first 2 times a fix banner shows: the coach hand on its button
   *  (UiRoot.coach_hand counts "coach_sheet_fix" and stays quiet while the
   *  Director runs). */
  _coach_fix() {
    const ui = Refs.ui;
    if (ui == null || !is_instance_valid(ui) || !ui.has_method('coach_hand')) {
      return;
    }
    ui.call('coach_hand', this.limit_btn, { 'kind': 'sheet_fix' });
  }

  /** Title, line and button for a limit label ("WAITERS", "CASHIERS",
   *  "SEATS", "TRAVELLERS" or a station's name such as "TANDOOR"). */
  _limit_info(limit) {
    const nope = this.tr("More cooks or speed won't help yet.");
    switch (limit) {
      case 'WAITERS': {
        const can_w = UiKit.gbool('can_hire_waiter', [], false);
        return { 'title': this.tr("Waiters can't keep up."), 'sub': nope,
          'button': can_w ? this.tr('HIRE WAITER ›') : this.tr('UPGRADE WAITERS ›'), 'target': 'waiters' };
      }
      case 'CASHIERS': {
        const can_g = UiKit.gbool('can_hire_galla', [], false);
        return { 'title': this.tr("Cashiers can't keep up."), 'sub': nope,
          'button': can_g ? this.tr('HIRE CASHIER ›') : this.tr('UPGRADE CASHIERS ›'), 'target': 'cashiers' };
      }
      case 'SEATS':
        if (UiKit.gbool('can_buy_table', [], false)) {
          return { 'title': this.tr('All seats are full.'), 'sub': nope, 'button': this.tr('BUILD TABLE ›'), 'target': 'tables' };
        }
        return { 'title': this.tr('All seats are full.'), 'sub': this.tr('Every table is built. LEVEL UP pays more.'), 'button': '', 'target': '' };
      case 'TRAVELLERS':
        return { 'title': this.tr('Every traveller is served.'), 'sub': this.tr('LEVEL UP: each one pays more.'), 'button': '', 'target': '' };
    }
    let sid = '';
    const info = UiKit.gcall('bottleneck_info', [], {});
    if (is_dict(info)) {
      sid = str(dget(info, 'station', ''));
    }
    if (sid === '' || sid === this.station_id) {
      return { 'title': fmt(this.tr("The %s can't keep up."), this.tr(limit)), 'sub': nope, 'button': '', 'target': '' };
    }
    return { 'title': fmt(this.tr("The %s can't keep up."), this.tr(limit)), 'sub': nope, 'button': fmt(this.tr('UPGRADE %s ›'), this.tr(sid.to_upper())),
      'target': 'station:' + sid };
  }

  _fit_btn_px(text) {
    const f = UiKit.font_bold();
    for (const v of BANNER_BTN_PX) {
      if (f == null || f.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, int(v)).x <= BANNER_BTN.x - 22.0) {
        return int(v);
      }
    }
    return int(BANNER_BTN_PX[BANNER_BTN_PX.size() - 1]);
  }

  static _fit_px(text, sizes, max_w, body) {
    const f = body ? UiKit.font_body() : UiKit.font_bold();
    for (const v of sizes) {
      if (f == null || f.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, int(v)).x <= max_w) {
        return int(v);
      }
    }
    return int(sizes[sizes.size() - 1]);
  }

  _gate_ok(id) {
    return !callable_valid(this.gate) || bool(this.gate(id));
  }

  /** The banner's button may be pressed and the Director runs no scripted beat
   *  (in the tutorial's LEVEL UP beat every button is open, but a detour to
   *  the cash counter would leave the beat). */
  _banner_allowed() {
    if (!this._gate_ok('goto_limit')) {
      return false;
    }
    const d = Refs.director;
    if (d != null && is_instance_valid(d) && d.has_method('in_chain') && bool(d.call('in_chain'))) {
      return false;
    }
    return true;
  }

  /** Fmt.secs without its unit ("1.95 s" / "1.95S" -> "1.95"). */
  static _secs_num(v) {
    const s = Fmt.secs(v).strip_edges();
    for (const suf of [' से॰', ' s', 's', 'S']) {
      if (s.ends_with(suf)) {
        return s.substr(0, s.length - str(suf).length).strip_edges();
      }
    }
    return s;
  }

  _refresh_buttons() {
    const id = this.station_id;
    if (id === '') {
      return;
    }
    if (Game.hire_maxed(id)) {
      this.btn_hire.set_caption('MAX');
      this.btn_hire.set_cost('');
      this.btn_hire.set_affordable(false);
    } else {
      const hc = Game.hire_cost(id);
      this.btn_hire.set_caption('HIRE');
      this.btn_hire.set_cost(Fmt.price(hc));
      this.btn_hire.set_affordable(Game.can_afford(hc));
    }
    if (Game.level_maxed(id)) {
      this.btn_level.set_caption('MAX');
      this.btn_level.set_cost('');
      this.btn_level.set_affordable(false);
    } else {
      const lc = Game.level_cost(id);
      this.btn_level.set_caption('UPGRADE');
      this.btn_level.set_cost(Fmt.price(lc));
      this.btn_level.set_affordable(Game.can_afford(lc));
    }
    if (Game.proc_maxed(id)) {
      this.btn_proc.set_caption('MAX');
      this.btn_proc.set_cost('');
      this.btn_proc.set_affordable(false);
    } else {
      const pc = Game.proc_cost(id);
      this.btn_proc.set_caption('UPGRADE');
      this.btn_proc.set_cost(Fmt.price(pc));
      this.btn_proc.set_affordable(Game.can_afford(pc));
    }
    this._refresh_fix_afford();
  }

  _on_station_changed(id) {
    if (this.visible && id === this.station_id) {
      this.refresh();
    }
  }

  _on_cash_changed(_cash) {
    if (this.visible) {
      this._refresh_buttons();
      // The tutorial may have opened the banner's gate since the last refresh.
      if (this.station_id !== '' && this._banner_allowed() !== this._gate_was) {
        this._refresh_deltas();
      }
    }
  }

  _on_rate_changed(_per_min) {
    if (this.visible && this.station_id !== '') {
      this.refresh();
    }
  }

  _on_limits_changed() {
    if (this.visible && this.station_id !== '') {
      this._refresh_deltas();
    }
  }

  // ================================================================ actions
  _allowed(id) {
    return !callable_valid(this.gate) || bool(this.gate(id));
  }

  _on_level() {
    if (!this._allowed('level_up')) {
      return;
    }
    if (Game.buy_level(this.station_id)) {
      this.refresh();
      this.btn_level.juice();
      UiKit.shine(this._delta_pill);
      this._level_bar.glint();
      this.action.emit('level_up');
    } else {
      this.btn_level.deny();
    }
  }

  _on_hire() {
    if (!this._allowed('hire')) {
      return;
    }
    if (Game.buy_hire(this.station_id)) {
      this.refresh();
      this.btn_hire.juice();
      this.action.emit('hire');
    } else {
      this.btn_hire.deny();
    }
  }

  _on_proc() {
    if (!this._allowed('processing')) {
      return;
    }
    if (Game.buy_processing(this.station_id)) {
      this.refresh();
      this.btn_proc.juice();
      UiKit.shine(this._delta_pill);
      this.action.emit('processing');
    } else {
      this.btn_proc.deny();
    }
  }

  /** The limit banner's button. A fix (C2.5): action("fix"), UiRoot opens the
   *  card for `fix_target` (UiRoot.do_fix, W2-ROOT); a UiRoot without do_fix
   *  still gets the old "goto_limit" to `limit_target`. Otherwise the old
   *  button: UiRoot opens `limit_target`. */
  _on_limit() {
    if (!dempty(this.fix_target)) {
      if (!this._allowed('fix')) {
        return;
      }
      this.limit_btn.juice();
      // Same `fix` value as UiRoot.do_fix sends for the meter / caption
      // ("<kind>" or "<kind>:<role>", e.g. "hire:waiters"; W2-INT).
      const fk = str(dget(this.fix_target, 'kind', ''));
      const fr = str(dget(this.fix_target, 'role', ''));
      Analytics.event('bottleneck_fix_tap', { 'fix': fk + (fr !== '' ? ':' + fr : ''), 'source': 'sheet' });
      this.action.emit('fix');
      const ui = Refs.ui;
      const has_fix = ui != null && is_instance_valid(ui) && ui.has_method('do_fix');
      if (!has_fix && this.limit_target !== '' && this.visible && !this._closing) {
        this.action.emit('goto_limit');
      }
      return;
    }
    if (this.limit_target === '' || !this._allowed('goto_limit')) {
      return;
    }
    this.limit_btn.juice();
    this.action.emit('goto_limit');
  }

  _on_info() {
    this._info_btn.juice();
    this.toggle_info();
  }

  _on_close() {
    if (!this._allowed('panel_close')) {
      return;
    }
    this.close_button.juice();
    this.close_pressed.emit();
  }

  _on_catcher_input(event) {
    if (event instanceof InputEventMouseButton) {
      const mb = event;
      if (mb.pressed && mb.button_index === MOUSE_BUTTON_LEFT) {
        this.catcher.accept_event();
        this.outside_tapped.emit(mb.global_position);
      }
    }
  }
}
