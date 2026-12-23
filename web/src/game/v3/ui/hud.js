// Port of scripts/v3/ui/hud.gd @ d9433ed+ (17 Dec 2026, Godot 4.7.2). Keep in step.
// Year one, Stage 1 (17 Dec): the month chip (year_chip.js, year_chip())
//  under the meter at x 12 while Game.year_on() (after the tutorial); the
//  festival button moves under it. A tap emits button_pressed("year_chip")
//  after the gate allows "year_chip" (UiRoot opens the goals or hisaab card).
// Stage 2 (17 Dec): TEAM (team_button) under SALAAM at the right edge while
//  Game.staff_on(); a red "!" while a staff moment or the festival bonus
//  waits; a tap opens the TEAM card (UiRoot.open_team()). GIFT's caption
//  reads SALAAM.
/**
 * v0.3 HUD (spec 4.1 / 4.2, J11, J12 receive side, J13, J16, J17).
 * Layer 10. The money and Sikke pills live on their own CanvasLayer that
 * sits at 11 (under the FX layer 15, so reward bills fly over them) and is
 * raised to 22 while a sheet/panel is open (pills render above panels).
 *
 * Reveal follows Game.hud_reveal (Game.HUD_* levels):
 *   1 no money pill (it was an empty 1-row pill until the C1 review),
 *   2 money value (2-row pill, J13), 3 "/min" row
 *   + Sikke pill (J11), 4 Munshi-ji + Tamgha, 5 KAAM bar, 6 HISAAB, DUKAAN,
 *   build hammer, settings.
 * Visibility of the extras follows set_mode():
 *   "gameplay"/"popup": all revealed extras; "sheet"/"panel": pills only;
 *   "dialogue": pills + the extras named in `keep` ("*" = keep all revealed).
 * Rewards: Game.reward_added holds the reward back from the shown cash; the
 * reward burst's chunks (or a local fallback count-up) release it (J12).
 *
 * UX fix (docs/ux_audit/build-contract.md 4.2, A2 / A3 / A5 / A7 / D5 / D10):
 *  - Unshipped features stay hidden (Game.feature_on "managers" / "medals" /
 *    "shop" / "sikke"; all off in v0.3): no manager / medal / shop button,
 *    no Sikke pill (Sikke are still granted into the save).
 *  - One-word captions inside the live buttons: STATS, BUILD (the gear stays
 *    icon-only), and a HOME button (house + "HOME") in the shop slot, shown
 *    only while the home view is more than 120 px off screen.
 *  - The NEXT chip (NextChip) on the pill layer, right of the money pill.
 *  - show_float(): a rising label ("+400 from Munshi-ji" on a Munshi-ji gift).
 *
 * Round 2 step 2 (docs/round2/ui-proposal.md §3.2 / §3.3, mockups 01 / 02;
 * owner decisions 4 and 5):
 *  - STAFF (bottom-left, the old shop slot): 100 x 100, two-tone people glyph,
 *    caption STAFF; a red "!" while staff are the problem, a green "+" while a
 *    useful hire is affordable (StaffRows.staff_alert(): Game.staff_alert()
 *    when CORE has it). Tap -> UiRoot.open_staff().
 *  - HOME is a pill at the bottom centre (bottom-left is STAFF now).
 *  - TASKS is the 78 px one-task strip (TaskBar), STATS sits under it.
 *  - Each control appears when first needed: revealed(el) per element
 *    ("staff", "build", "tasks", "chest", "stats", "gear") reads
 *    Game.hud_revealed(el) when CORE has it, else the note "hud_<el>", else
 *    the old linear rule (tasks at HUD_TASKS, the rest at HUD_FULL), so
 *    nothing changes before CORE lands. A control the Director names in
 *    UiRoot.allowed_buttons (not "*") or points its hand at shows too, so a
 *    beat can never point at a hidden button. Game marks the notes (the Director: STAFF at the cashier
 *    beat, BUILD at L16; Game: the tutorial's end, the first finished task,
 *    the 3rd claim, the kadai); a control that appears while playing gets
 *    the gold reveal burst (Game.hud_element_revealed, plus a poll).
 *
 * Core and feel (W2-HUD; C2.6, C2.7, C3.1, C6.1, C6.4, C6.5):
 *  - The bottleneck meter (BottleneckMeter, meter()): x 12, y = task strip
 *    bottom + 16 (from _task_y), 226 x 128; an extra revealed with
 *    Game.hud_revealed("meter") (after the tutorial; W3-TUT reveals it at
 *    LW1), hidden in sheet / panel modes, kept in dialogue mode while the
 *    Director's lesson_stage() names a row. Rows and caption taps go out as
 *    the meter's row_tapped / road_tapped signals (UiRoot routes them).
 *  - The BARAAT button (EventButton, event_button()): x 15, meter bottom +
 *    12, only while Game.event_active(); pressed_event() after the gate
 *    allows "event_button".
 *  - HOME in the family layout: always shown in gameplay; a tap while the
 *    camera is already home (<= HOME_EPS m) flies to Layout3.hall_view()
 *    (gate "home_hall"); the next tap flies home as usual.
 *  - Game.task_auto_claimed (Munshi-ji's delegation): the CLAIM burst and
 *    the toast "Munshi-ji claimed it for you".
 * Story (4 Nov): PHONE (phone_button) under STATS at the right edge (in
 *  STATS's place while STATS is hidden), revealed with Simran's first
 *  message (Game "hud_phone"). A red count badge shows her unread messages
 *  (Game.phone_unread()); a new message (Game.phone_message) buzzes it: a
 *  short wiggle and the "phone_buzz" sound. A tap opens the PHONE popup
 *  (UiRoot.open_phone(), button id "phone_button").
 *  - Debug prints: "[hud] meter revealed at <t>", "[hud] rate <before> ->
 *    <after> in <s> s (<what>)" for the first rise of the "/min" within
 *    RATE_RISE_S after a hire, table or signboard (also the rate_rose
 *    signal and last_rate_rise, for tests); the meter prints its own lines.
 */
import {
  CanvasLayer, Control, HBoxContainer, PanelContainer, Vector2, Color, Rect2, Tween, TextServer, OS,
  HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_CENTER,
  fmt, dget, dhas, dkeys, dempty, bindv, callable_valid, is_instance_valid, is_dict,
  print, str, int, float, bool, maxf, absf, deg_to_rad,
} from '../../../gd/index.js';
import { Game, Refs, Sfx } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiButton } from './ui_button.js';
import { UiJuice } from './ui_juice.js';
import { TaskBar } from './task_bar.js';
import { NextChip } from './next_chip.js';
import { BottleneckMeter } from './bottleneck_meter.js';
import { EventButton } from './event_button.js';
import { YearChip } from './year_chip.js';
import { StaffRows } from './staff_rows.js';
import { Fmt } from '../core/fmt.js';
import { Layout3 } from '../world/layout3.js';
import { CameraRig } from '../world/camera_rig.js';
import { Main3 } from '../main3.js';

const EXTRAS = ['task_bar', 'manager_button', 'medal_button', 'stats_button',
  'shop_button', 'staff_button', 'build_button', 'settings_button', 'home_button',
  'bottleneck_meter', 'event_button', 'phone_button', 'menu_button', 'gift_button', 'year_chip', 'team_button'];
// Round 2 step 2: HUD control -> reveal element (revealed()).
const REVEAL_EL = {
  task_bar: 'tasks', staff_button: 'staff', build_button: 'build',
  stats_button: 'stats', settings_button: 'gear', bottleneck_meter: 'meter',
  phone_button: 'phone', menu_button: 'build',
};
// Core and feel C2.6: the meter sits this far under the task strip.
const METER_GAP = 16.0;
// C6.4: the BARAAT button sits this far under the meter.
const EVENT_GAP = 12.0;
const EVENT_X = 15.0;
// C6.1: HOME's hall stop needs the camera within this of the home point.
const HOME_EPS = 0.3;
// C3.1: the rate print watches this long after a hire.
const RATE_RISE_S = 5.0;
// cash_spent kinds that start the rate watch (plan 2.4: hires, a table,
// the signboard).
const RATE_WATCH_KINDS = ['waiter_hire', 'galla_hire', 'table', 'signboard'];
const RATE_WATCH_PREFIX = ['hire:', 'staff_hire:'];
const STAFF_SIZE = new Vector2(100, 100);
const HOME_PILL = new Vector2(184, 64);
const BADGE_POLL = 0.5;
const PILL_W = 175.0;
const PILL_H1 = 40.0;
const PILL_H2 = 78.0;
const SIKKE_SIZE = new Vector2(150, 40);
const HOME_POLL = 0.25;
// The home view counts as "in view" while its centre (CameraRig.home_point())
// projects inside the screen grown by this margin. Integration re-walk: the
// plan's -120 kept HOME hidden after a pan that took the gallas, the chai
// counter and the door off screen (home point ~40 px past the left edge), so
// HOME now shows as soon as the home point leaves the screen.
const HOME_MARGIN = 0.0;
const CAPTION_PX = 21;
// 5 Nov: MENU sits this far right of STAFF.
const MENU_GAP = 14.0;
// Story: PHONE sits this far under STATS's caption; its wiggle on a new
// message (degrees, seconds).
const PHONE_GAP = 18.0;
const BUZZ_DEG = 12.0;
const BUZZ_S = 0.5;
// The float starts GIFT_FLOAT_DY below the burst centre (re-walk: at -60 it
// sat inside the bill ring, RewardBurst RY 75, and was unreadable while the
// bills held there); it rises 60 px, clear of the bills flying up-left.
const GIFT_FLOAT_DY = 140.0;
// The toast's own CanvasLayer (above popups 25 and Fx's top layer 28).
const TOAST_LAYER = 30;

export class Hud extends CanvasLayer {
  static EXTRAS = EXTRAS;
  static REVEAL_EL = REVEAL_EL;
  static METER_GAP = METER_GAP;
  static EVENT_GAP = EVENT_GAP;
  static EVENT_X = EVENT_X;
  static HOME_EPS = HOME_EPS;
  static RATE_RISE_S = RATE_RISE_S;
  static RATE_WATCH_KINDS = RATE_WATCH_KINDS;
  static RATE_WATCH_PREFIX = RATE_WATCH_PREFIX;
  static get STAFF_SIZE() { return STAFF_SIZE.copy(); }
  static get HOME_PILL() { return HOME_PILL.copy(); }
  static BADGE_POLL = BADGE_POLL;
  static PILL_W = PILL_W;
  static PILL_H1 = PILL_H1;
  static PILL_H2 = PILL_H2;
  static get SIKKE_SIZE() { return SIKKE_SIZE.copy(); }
  static HOME_POLL = HOME_POLL;
  static HOME_MARGIN = HOME_MARGIN;
  static CAPTION_PX = CAPTION_PX;
  static MENU_GAP = MENU_GAP;
  static PHONE_GAP = PHONE_GAP;
  static BUZZ_DEG = BUZZ_DEG;
  static BUZZ_S = BUZZ_S;
  static GIFT_FLOAT_DY = GIFT_FLOAT_DY;

  /** (id: String) -> bool, set by UiRoot (tutorial button gating). */
  gate = null;
  task_bar = null;
  mode = 'gameplay';
  /** UX fix A7: the NEXT chip (free play guidance). */
  next_chip = null;
  /** Core and feel C3.1: the last "/min" rise after a hire ({before, after,
   *  secs, what}; {} until one). */
  last_rate_rise = {};

  _root = null;
  _pill_layer = null;
  _pill_root = null;
  _money_pill = null;
  _money_note = null;
  _money_label = null;
  _rate_icon = null;
  _rate_row = null;
  _rate_num = null;
  _rate_unit = null;
  _sikke_pill = null;
  _sikke_icon = null;
  _sikke_label = null;
  _sikke_plus = null;
  _buttons = {};       // id -> UiButton
  _build_badge = null;
  _staff_alert_badge = null;
  _staff_plus_badge = null;
  /** Story: PHONE's unread count badge. */
  _phone_badge = null;
  _phone_count = null;
  _buzz_pending = false;
  /** 5 Nov: the rush kind last seen ("" = none), for the rush toast. */
  _rush_kind = '';
  _badge_t = 0.0;
  /** Element reveal states seen so far (id -> bool) and the poll timer. */
  _rev = {};
  _rev_t = 0.0;
  /** The toast's own CanvasLayer (above popups 25 and Fx's top layer 28). */
  static TOAST_LAYER = TOAST_LAYER;

  _toast = null;
  _toast_y = 0.62;
  _toast_label = null;
  _toast_tw = null;
  _keep = [];
  _reveal = -1;
  _extra_on = {};      // id -> bool
  _extra_tw = {};      // id -> Tween
  _top = 40.0;
  _bottom = 1240.0;
  _task_y = 0.0;
  _home_poll = 0.0;
  _home_wanted = false;
  /** Core and feel widgets. */
  _meter = null;
  _event_btn = null;
  // Year one: the month chip.
  _year_chip = null;
  // Stage 2: TEAM's red "!".
  _team_badge = null;
  _rate_shown = 0.0;
  _rate_watch = {};    // {t0, before, what} while a hire is watched

  // reward count-up (J12): entries {id, remaining, chunk, left, attached}
  _held = 0.0;
  _rewards = [];
  _reward_seq = 0;

  constructor() {
    super();
    this.add_signals('button_pressed', 'rate_rose');
  }

  _ready() {
    this.layer = 10;
    this._root = new Control();
    this._root.name = 'HudRoot';
    this._root.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.add_child(this._root);
    this._root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._pill_layer = new CanvasLayer();
    this._pill_layer.name = 'HudPills';
    this._pill_layer.layer = 11;
    this.add_child(this._pill_layer);
    this._pill_root = new Control();
    this._pill_root.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._pill_layer.add_child(this._pill_root);
    this._pill_root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);

    this._build_pills();
    this.task_bar = new TaskBar();
    this.task_bar.name = 'TaskBar';
    this._root.add_child(this.task_bar);
    this.task_bar.claim_requested.connect(this.cb('_on_claim'));
    this.task_bar.goto_requested.connect(this.cb('_on_task_goto'));
    this.task_bar.chest_tapped.connect(this.cb('_on_chest'));
    this._build_meter();
    this._build_buttons();
    this._build_toast();
    this.add_child(new UiJuice());
    this._pill_layer.add_child(new UiJuice());

    Game.cash_changed.connect(this.cb('_on_cash_changed'));
    Game.sikke_changed.connect(this.cb('_on_sikke_changed'));
    Game.rate_changed.connect(this.cb('_on_rate_changed'));
    Game.hud_reveal_changed.connect(this.cb('_on_reveal_changed'));
    Game.reward_added.connect(this.cb('_on_reward_added'));
    Game.building_built.connect(this.cb('_on_building_built'));
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    this._layout();
    this._apply_reveal(Game.hud_reveal, false);
    this._on_sikke_changed(Game.sikke);
    this._on_rate_changed(Game.rate_per_min());
    this._refresh_money();
    UiKit.gconnect('number_format_changed', this.cb('_refresh_money'));
    // Round 2 step 2: CORE's per-element reveal and the STAFF badge.
    UiKit.gconnect('hud_element_revealed', this.cb('_poll_reveal'));
    UiKit.gconnect('staff_alert_changed', this.cb('_on_staff_alert_changed'));
    // Core and feel (wave 1 is merged: direct).
    Game.task_auto_claimed.connect(this.cb('_on_task_auto_claimed'));
    Game.cash_spent.connect(this.cb('_on_cash_spent'));
    Game.event_changed.connect(this.cb('_on_event_changed'));
    this.call_deferred('_show_event_auto_paid', false);
    // Story: Simran's messages.
    UiKit.gconnect('phone_message', this.cb('_on_phone_message'));
    UiKit.gconnect('gift_changed', this.cb('_sync_gift'));
    UiKit.gconnect('year_changed', this.cb('_sync_year'));
    UiKit.gconnect('staff_changed', this.cb('_sync_team'));
    // (directly: UiKit.gconnect drops a signal's arguments)
    if (Game.has_signal('star_earned')) {
      Game.star_earned.connect(this.cb('_on_star_earned'));
    }
    if (Game.has_signal('hotel_paid')) {
      Game.hotel_paid.connect(this.cb('_on_hotel_paid'));
    }
    this.refresh_phone();
    this.set_process(true);
  }

  // ================================================================ public API
  /** Visibility state (see the class doc). keep: extra ids or "*". */
  set_mode(p_mode, keep = []) {
    const prev = this.mode;
    this.mode = p_mode;
    this._keep = keep.duplicate();
    this._pill_layer.layer = (this.mode === 'sheet' || this.mode === 'panel') ? 22 : 11;
    const delay = (prev === 'panel' && this.mode === 'gameplay') ? 0.5 : 0.0;
    const dur_in = prev === 'sheet' ? 0.2 : 0.15;
    this._apply_extras(true, delay, dur_in);
  }

  /** Core and feel C2.6: the bottleneck readout (a BottleneckMeter; row_control
   *  (stage), road_control(), signals row_tapped(stage) / road_tapped()). */
  meter() {
    return this._meter;
  }

  /** Core and feel C6.4: the BARAAT button (an EventButton; signal
   *  pressed_event()). */
  event_button() {
    return this._event_btn;
  }

  /** Year one: the month chip (null before it is built). */
  year_chip() {
    return this._year_chip;
  }

  /** Year one: the month chip under the meter while it shows, then the festival
   *  button under it (or under the meter). */
  _place_event() {
    let y = this._meter.position.y + BottleneckMeter.SIZE.y + EVENT_GAP;
    if (this._year_chip != null) {
      this._year_chip.position = new Vector2(12.0, y);
      if (bool(dget(this._extra_on, 'year_chip', false))) {
        y += float(this._year_chip.size.y) + EVENT_GAP;
      }
    }
    this._event_btn.position = new Vector2(EVENT_X, y);
  }

  /** The screen rect the wall-ad bubble keeps clear of (the BARAAT button
   *  while it shows; Rect2() otherwise). */
  bubble_avoid_rect() {
    if (this._event_btn == null || !this._event_btn.is_visible_in_tree()) {
      return new Rect2();
    }
    return this._event_btn.get_global_rect();
  }

  /** Tutorial hand anchors: money_pill, money_icon, sikke_pill, task_bar,
   *  task_card_0..2 (the strip's card when it shows that task, else the
   *  3-task view's), peti, staff_button, manager_button, medal_button,
   *  stats_button, shop_button, build_button, settings_button, home_button,
   *  next_chip (null while hidden); core and feel: bottleneck_meter,
   *  meter_row_<stage>, meter_road, event_button. */
  anchor(n) {
    switch (n) {
      case 'bottleneck_meter':
        return this._meter;
      case 'meter_road':
        return this._meter != null ? this._meter.road_control() : null;
      case 'event_button':
        return this._event_btn;
      case 'year_chip':
        return this._year_chip;
      case 'money_pill':
        return this._money_pill;
      case 'next_chip':
        return this.next_chip != null && this.next_chip.is_showing() ? this.next_chip : null;
      case 'money_icon':
        return this._money_note;
      case 'sikke_pill':
        return this._sikke_pill;
      case 'task_bar':
        return this.task_bar;
      case 'peti':
        return this.task_bar.chest;
    }
    if (n.begins_with('task_card_')) {
      return this.task_bar.card_for_slot(int(n.substr(10)));
    }
    if (n.begins_with('meter_row_') && this._meter != null) {
      return this._meter.row_control(n.substr(10));
    }
    if (dhas(this._buttons, n)) {
      return this._buttons[n];
    }
    return null;
  }

  /** Short centred message (callers pass it in the current language; a plain
   *  English msgid is auto-translated). Wider than the screen: it wraps.
   *  y_frac: its top as a fraction of the screen height (SdkNotice uses a lower
   *  spot so a toast over a popup does not hide the button just tapped). */
  toast(text, y_frac = 0.62) {
    if (OS.is_debug_build()) {
      print('[toast] ' + text.replaceAll('\n', ' / '));
    }
    this._toast_label.autowrap_mode = TextServer.AUTOWRAP_OFF;
    this._toast_label.custom_minimum_size = Vector2.ZERO;
    this._toast_label.text = text;
    const max_w = this.get_viewport().get_visible_rect().size.x - 84.0;
    if (this._toast_label.get_minimum_size().x > max_w) {
      this._toast_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
      this._toast_label.custom_minimum_size = new Vector2(max_w, 0.0);
      // Wrap at the final width now (a wrapped label measures its height at
      // its current width: a narrow old size made the panel far too tall).
      this._toast_label.size = new Vector2(max_w, 0.0);
    }
    this._toast_y = y_frac;
    this._place_toast();
    // Once more after the container's layout pass (the wrapped height).
    this.call_deferred('_place_toast');
    if (this._toast_tw != null && this._toast_tw.is_valid()) {
      this._toast_tw.kill();
    }
    this._toast.visible = true;
    this._toast.modulate = this._toast.modulate.with_a(0.0);
    this._toast_tw = this.create_tween();
    this._toast_tw.tween_property(this._toast, 'modulate:a', 1.0, 0.15);
    this._toast_tw.tween_interval(1.6);
    this._toast_tw.tween_property(this._toast, 'modulate:a', 0.0, 0.3);
    this._toast_tw.tween_callback(this._toast.cb('hide'));
  }

  _place_toast() {
    this._toast.reset_size();
    const vp = this.get_viewport().get_visible_rect().size;
    this._toast.position = new Vector2((vp.x - this._toast.size.x) * 0.5, Math.min(vp.y * this._toast_y, vp.y - this._toast.size.y - 24.0));
  }

  /** Plays the J12 reward burst from a screen point to the cash icon and binds
   *  its chunks to the oldest pending reward. Game must already have credited
   *  the reward (reward_added holds it back). Falls back to a local count-up. */
  play_reward_burst(from_screen, amount, is_ad = false) {
    const e = this._first_unattached();
    if (!dempty(e)) {
      e['attached'] = true;
    }
    const ok = UiKit.fx_call('reward_burst', [from_screen, this._money_note, amount, this.cb('_on_reward_chunk'), is_ad]);
    if (!ok && !dempty(e)) {
      this._local_countup(e);
    }
  }

  /** Default burst centre: the screen-centre area C of J12. */
  burst_center() {
    const vp = this.get_viewport().get_visible_rect().size;
    return new Vector2(vp.x * 0.475, vp.y * 0.455);
  }

  /** Screen centre of the cash icon (reward stream target). */
  cash_icon_center() {
    return this._money_note.get_global_rect().get_center();
  }

  shown_cash() {
    return maxf(Game.cash - this._held, 0.0);
  }

  /** A label on the pill layer, centred on `at`, that rises 60 px over 1.2 s
   *  and fades out in the last 0.4 s ("+400 from Munshi-ji"). */
  show_float(text, at, color = UiKit.GAIN_LIGHT) {
    const l = UiKit.label(text, 24, color, 6, UiKit.INK);
    l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER;
    l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this._pill_root.add_child(l);
    const sz = l.get_combined_minimum_size();
    l.size = sz;
    l.position = at.sub(sz.mul(0.5)).round();
    const tw = l.create_tween().set_parallel(true);
    tw.tween_property(l, 'position:y', l.position.y - 60.0, 1.2).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT);
    tw.tween_property(l, 'modulate:a', 0.0, 0.4).set_delay(0.8);
    tw.chain().tween_callback(l.cb('queue_free'));
  }

  // ================================================================ build
  _build_pills() {
    this._money_pill = UiKit.panel(UiKit.PILL_BG, 20.0);
    this._money_pill.name = 'MoneyPill';
    this._money_pill.size = new Vector2(PILL_W, PILL_H1);
    this._pill_root.add_child(this._money_pill);
    this._money_note = new UiIcon('note', new Vector2(40, 27));
    this._money_note.position = new Vector2(13, 7);
    this._money_pill.add_child(this._money_note);
    this._money_label = UiKit.label_in(this._money_pill, '', new Vector2(60, -6), new Vector2(110, 52), 30,
      Color.WHITE, HORIZONTAL_ALIGNMENT_LEFT);
    this._rate_icon = new UiIcon('rate', new Vector2(26, 26));
    this._rate_icon.position = new Vector2(20, 45);
    this._money_pill.add_child(this._rate_icon);
    this._rate_row = new HBoxContainer();
    this._rate_row.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._rate_row.add_theme_constant_override('separation', 0);
    this._money_pill.add_child(this._rate_row);
    this._rate_row.position = new Vector2(56, 34);
    this._rate_row.size = new Vector2(116, 46);
    this._rate_num = UiKit.label('0', 25, UiKit.GAIN_LIGHT, 0, UiKit.INK, 'bold_italic');
    this._rate_num.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this._rate_row.add_child(this._rate_num);
    this._rate_unit = UiKit.label(' /min', 19, Color.WHITE, 0, UiKit.INK, 'body_italic');
    this._rate_unit.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this._rate_row.add_child(this._rate_unit);

    this._sikke_pill = UiKit.panel(UiKit.PILL_BG, 20.0);
    this._sikke_pill.name = 'SikkePill';
    this._sikke_pill.size = SIKKE_SIZE;
    this._pill_root.add_child(this._sikke_pill);
    this._sikke_icon = new UiIcon('sikka', new Vector2(36, 36));
    this._sikke_icon.position = new Vector2(5, 2);
    this._sikke_pill.add_child(this._sikke_icon);
    this._sikke_label = UiKit.label_in(this._sikke_pill, '30', new Vector2(46, -6), new Vector2(70, 52), 26,
      Color.WHITE, HORIZONTAL_ALIGNMENT_LEFT);
    this._sikke_plus = new UiButton('', UiKit.SAFFRON, new Vector2(42, 42));
    this._sikke_plus.radius = 21.0;
    this._sikke_plus.lip_px = 3.0;
    this._sikke_plus.highlight = false;
    this._sikke_plus.set_glyph('plus', new Vector2(26, 26));
    this._sikke_plus.position = new Vector2(SIKKE_SIZE.x - 28.0, -1.0);
    this._sikke_plus.tapped.connect(bindv(this.cb('_on_hud_button'), 'sikke_plus', this._sikke_plus));
    this._sikke_pill.add_child(this._sikke_plus);
    this._sikke_pill.visible = false;

    this.next_chip = new NextChip();
    this.next_chip.name = 'NextChip';
    this.next_chip.mode_fn = () => this.mode;
    this.next_chip.cash_fn = this.cb('shown_cash');
    this._pill_root.add_child(this.next_chip);
  }

  /** Core and feel C2.6 / C6.4: the meter and the BARAAT button (extras, hidden
   *  until revealed / an event is on). */
  _build_meter() {
    this._meter = new BottleneckMeter();
    this._meter.name = 'bottleneck_meter';
    this._meter.gate = this.cb('_allowed');
    this._meter.chip = this.next_chip;
    this._meter.visible = false;
    this._meter.modulate = this._meter.modulate.with_a(0.0);
    this._root.add_child(this._meter);
    // W2-FIX-ui: before the TaskBar in HudRoot, so the strip's open "1/3"
    // view (TaskBar.VIEW_Y, a STOP panel over the meter's rect) draws above
    // the meter and takes the taps first (input picks by tree order).
    this._root.move_child(this._meter, this.task_bar.get_index());
    this._event_btn = new EventButton();
    this._event_btn.name = 'event_button';
    this._event_btn.gate = this.cb('_allowed');
    this._event_btn.visible = false;
    this._event_btn.modulate = this._event_btn.modulate.with_a(0.0);
    this._root.add_child(this._event_btn);
    this._year_chip = new YearChip();
    this._year_chip.name = 'year_chip';
    this._year_chip.gate = this.cb('_allowed');
    this._year_chip.visible = false;
    this._year_chip.modulate = this._year_chip.modulate.with_a(0.0);
    this._year_chip.pressed.connect(() => this.button_pressed.emit('year_chip'));
    this._root.add_child(this._year_chip);
  }

  _build_buttons() {
    this._square('manager_button', 'munshi', UiKit.CREAM_BTN, new Vector2(68, 68), new Vector2(58, 58));
    this._square('medal_button', 'tamgha', UiKit.CREAM_BTN, new Vector2(68, 68), new Vector2(50, 50));
    this._square('stats_button', 'hisaab', UiKit.CREAM_BTN, new Vector2(68, 68), new Vector2(48, 48));
    this._square('shop_button', 'dukaan', UiKit.TEAL, new Vector2(100, 102), new Vector2(66, 66));
    this._square('build_button', 'hammer', UiKit.CREAM_BTN, new Vector2(104, 98), new Vector2(66, 66));
    const gear = this._square('settings_button', 'gear', UiKit.SETTINGS_BG, new Vector2(48, 48), new Vector2(34, 34));
    gear.radius = 24.0;
    gear.lip_px = 3.0;
    gear.highlight = false;
    const gi = gear.set_glyph('gear', new Vector2(34, 34));
    gi.alt = UiKit.SETTINGS_BG;
    for (const id of ['manager_button', 'medal_button']) {
      const b = this._buttons[id];
      const plus = new UiIcon('plus', new Vector2(24, 24), Color.WHITE, UiKit.TEAL);
      plus.pad = 0.3;
      plus.position = new Vector2(b.size.x - 18.0, b.size.y - 22.0);
      b.add_child(plus);
    }
    const bb = this._buttons['build_button'];
    this._build_badge = new UiIcon('excl', new Vector2(26, 26), Color.WHITE, UiKit.BADGE_RED);
    this._build_badge.pad = 0.25;
    this._build_badge.position = new Vector2(-7, -7);
    this._build_badge.visible = false;
    bb.add_child(this._build_badge);
    // A5: one-word captions inside the button nodes (they fade with them).
    this._caption(this._buttons['stats_button'], 'STATS', new Rect2(-10, 70, 88, 26));
    this._build_phone_button();
    this._build_gift_button();
    this._build_team_button();
    this._caption(bb, 'BUILD', new Rect2(0, 100, 104, 26));
    this._build_staff_button();
    this._build_menu_button();
    // Round 2 step 2: HOME is a pill at the bottom centre.
    const home = new UiButton('HOME', UiKit.CREAM_BTN, HOME_PILL);
    home.name = 'home_button';
    home.radius = HOME_PILL.y * 0.5;
    home.lip_px = 5.0;
    home.set_caption_color(UiKit.TEAL_DARK, new Color(0, 0, 0, 0), 0);
    home.set_font_sizes(24);
    home.set_glyph_inline('house', new Vector2(40, 40), UiKit.TEAL);
    home.tapped.connect(bindv(this.cb('_on_hud_button'), 'home_button', home));
    home.visible = false;
    home.modulate = home.modulate.with_a(0.0);
    this._root.add_child(home);
    this._buttons['home_button'] = home;
  }

  /** STAFF (round 2 step 2): cream square, a saffron person in front of a teal
   *  one, caption STAFF below, red "!" / green "+" badges at the top-left. */
  _build_staff_button() {
    const b = new UiButton('', UiKit.CREAM_BTN, STAFF_SIZE);
    b.name = 'staff_button';
    b.radius = 18.0;
    b.lip_px = 6.0;
    b.tapped.connect(bindv(this.cb('_on_hud_button'), 'staff_button', b));
    b.visible = false;
    b.modulate = b.modulate.with_a(0.0);
    this._root.add_child(b);
    this._buttons['staff_button'] = b;
    const glyph = new Control();
    glyph.name = 'People';
    glyph.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    b.add_child(glyph);
    UiKit.place(glyph, new Vector2(14, 10), new Vector2(72, 72));
    const back = new UiIcon('staff', new Vector2(50, 50), UiKit.TEAL);
    back.position = new Vector2(26, 2);
    glyph.add_child(back);
    const front = new UiIcon('staff', new Vector2(58, 58), UiKit.SAFFRON);
    front.position = new Vector2(2, 14);
    glyph.add_child(front);
    this._caption(b, 'STAFF', new Rect2(0, 102, STAFF_SIZE.x, 26));
    this._staff_alert_badge = new UiIcon('excl', new Vector2(28, 28), Color.WHITE, UiKit.BADGE_RED);
    this._staff_alert_badge.pad = 0.25;
    this._staff_alert_badge.position = new Vector2(-8, -8);
    this._staff_alert_badge.visible = false;
    b.add_child(this._staff_alert_badge);
    this._staff_plus_badge = new UiIcon('plus', new Vector2(28, 28), Color.WHITE, UiKit.GAIN);
    this._staff_plus_badge.pad = 0.24;
    this._staff_plus_badge.position = new Vector2(-8, -8);
    this._staff_plus_badge.visible = false;
    b.add_child(this._staff_plus_badge);
  }

  /** 5 Nov (owner): MENU, a cream square like STAFF right of it (the menu card
   *  glyph, caption MENU); shows with BUILD. Tap -> UiRoot.open_menu(). */
  _build_menu_button() {
    const b = this._square('menu_button', 'menu', UiKit.CREAM_BTN, STAFF_SIZE, new Vector2(72, 72));
    this._caption(b, 'MENU', new Rect2(0, 102, STAFF_SIZE.x, 26));
  }

  /** Story: PHONE, a cream square like STATS with the phone glyph, caption
   *  PHONE and a red unread count at its top-left corner. */
  _build_phone_button() {
    const b = this._square('phone_button', 'phone', UiKit.CREAM_BTN, new Vector2(68, 68), new Vector2(56, 56));
    b.pivot_offset = b.size.mul(0.5);
    this._caption(b, 'PHONE', new Rect2(-10, 70, 88, 26));
    this._phone_badge = UiKit.panel(UiKit.BADGE_RED, 15.0, 2, Color.WHITE);
    this._phone_badge.name = 'Unread';
    this._phone_badge.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    b.add_child(this._phone_badge);
    UiKit.place(this._phone_badge, new Vector2(-9, -9), new Vector2(30, 30));
    this._phone_count = UiKit.label_in(this._phone_badge, '1', Vector2.ZERO, new Vector2(30, 28), 19, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER);
    this._phone_badge.visible = false;
  }

  /** Daily gift (8 Dec): GIFT, a cream square like PHONE with the chest glyph,
   *  caption GIFT and a red "!" (it only shows while a gift waits). */
  _build_gift_button() {
    const b = this._square('gift_button', 'peti', UiKit.CREAM_BTN, new Vector2(68, 68), new Vector2(54, 54));
    b.pivot_offset = b.size.mul(0.5);
    this._caption(b, 'SALAAM', new Rect2(-16, 70, 100, 26));
    const badge = new UiIcon('excl', new Vector2(26, 26), Color.WHITE, UiKit.BADGE_RED);
    badge.pad = 0.25;
    badge.position = new Vector2(-7, -7);
    b.add_child(badge);
  }

  /** Year one, Stage 2: TEAM, a cream square with the staff glyph and caption
   *  TEAM; a red "!" while a staff moment or the festival bonus waits. */
  _build_team_button() {
    const b = this._square('team_button', 'staff', UiKit.CREAM_BTN, new Vector2(68, 68), new Vector2(54, 54));
    b.pivot_offset = b.size.mul(0.5);
    this._caption(b, 'TEAM', new Rect2(-10, 70, 88, 26));
    this._team_badge = new UiIcon('excl', new Vector2(26, 26), Color.WHITE, UiKit.BADGE_RED);
    this._team_badge.pad = 0.25;
    this._team_badge.position = new Vector2(-7, -7);
    this._team_badge.visible = false;
    b.add_child(this._team_badge);
  }

  _caption(b, text, r) {
    const l = UiKit.label_in(b, text, r.position, r.size, CAPTION_PX, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 5, UiKit.INK);
    l.name = 'Caption';
    return l;
  }

  _square(id, glyph, face, sz, glyph_size) {
    const b = new UiButton('', face, sz);
    b.name = id;
    b.radius = 18.0;
    b.lip_px = 6.0;
    b.set_glyph(glyph, glyph_size);
    b.tapped.connect(bindv(this.cb('_on_hud_button'), id, b));
    b.visible = false;
    b.modulate = b.modulate.with_a(0.0);
    this._root.add_child(b);
    this._buttons[id] = b;
    return b;
  }

  _build_toast() {
    this._toast = new PanelContainer();
    const sb = UiKit.box(UiKit.PILL_BG, 22.0);
    sb.content_margin_left = 22;
    sb.content_margin_right = 22;
    sb.content_margin_top = 8;
    sb.content_margin_bottom = 10;
    this._toast.add_theme_stylebox_override('panel', sb);
    this._toast.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._toast.visible = false;
    this._toast_label = UiKit.label('', 24, Color.WHITE);
    this._toast_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER;
    this._toast.add_child(this._toast_label);
    // Launch integration: its own layer (30) above sheets, panels, popups and
    // the FX layers, so ad / purchase messages (SdkNotice) show over the
    // VIP, WELCOME BACK and Settings popups too.
    const tl = new CanvasLayer();
    tl.name = 'HudToast';
    tl.layer = TOAST_LAYER;
    this.add_child(tl);
    const tr_root = new Control();
    tr_root.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    tl.add_child(tr_root);
    tr_root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    tr_root.add_child(this._toast);
  }

  _layout() {
    const vp = this.get_viewport().get_visible_rect().size;
    this._top = UiKit.hud_top(this.get_viewport());
    this._bottom = UiKit.hud_bottom(this.get_viewport());
    const w = vp.x;
    this._money_pill.position = new Vector2(12, this._top);
    this._sikke_pill.position = new Vector2(w - SIKKE_SIZE.x - 22.0, this._top + 5.0);
    this._task_y = this._top + 96.0;
    this.task_bar.position = new Vector2((w - TaskBar.BAR_SIZE.x) * 0.5, this._task_y);
    this._buttons['manager_button'].position = new Vector2(15, this._side_y());
    this._buttons['medal_button'].position = new Vector2(97, this._side_y());
    // STATS under the one-task strip (78 px), at the right edge.
    this._buttons['stats_button'].position = new Vector2(w - 15.0 - 68.0, this._task_y + TaskBar.BAR_SIZE.y + 22.0);
    this._place_phone();
    // Core and feel: the meter under the strip (left), BARAAT under the meter.
    this._meter.position = new Vector2(12.0, this._task_y + TaskBar.BAR_SIZE.y + METER_GAP);
    this._place_event();
    this._buttons['shop_button'].position = new Vector2(15, this._bottom - 102.0);
    this._buttons['staff_button'].position = new Vector2(15, this._bottom - 102.0 - 4.0);
    this._buttons['menu_button'].position = new Vector2(15 + STAFF_SIZE.x + MENU_GAP, this._bottom - 102.0 - 4.0);
    this._buttons['home_button'].position = new Vector2((w - HOME_PILL.x) * 0.5, this._bottom - HOME_PILL.y - 6.0);
    this._buttons['build_button'].position = new Vector2(w - 15.0 - 104.0, this._bottom - 98.0);
    this._buttons['settings_button'].position = new Vector2(w - 41.0 - 24.0, this._bottom - 148.0 - 24.0);
    this._place_chip();
  }

  // ================================================================ reveal / visibility
  _on_reveal_changed(level) {
    this._apply_reveal(level, true);
  }

  _apply_reveal(level, animate) {
    const prev = this._reveal;
    this._reveal = level;
    const two_rows = level >= 2;
    this._money_pill.size = new Vector2(this._money_pill.size.x, two_rows ? PILL_H2 : PILL_H1);
    this._money_note.visible = two_rows;
    // Store / launch review (C1): the empty 1-row pill of HUD_PILL (the
    // tutorial's first lines, before the first sale) looked like a bug, so
    // the pill only shows once it has a value.
    this._money_pill.visible = two_rows;
    if (two_rows && prev >= 0 && prev < 2 && animate) {
      // J13: the pill appears at once; the value shows 1-3 frames later.
      this._money_pill.modulate = this._money_pill.modulate.with_a(0.0);
      UiKit.fade(this._money_pill, 1.0, 0.12);
      this._money_label.visible = false;
      this.get_tree().create_timer(0.035).timeout.connect(this.cb('_show_money_label'));
    } else {
      this._money_label.visible = two_rows;
    }
    const rate_on = level >= 3;
    if (rate_on && prev >= 0 && prev < 3 && animate) {
      for (const c of [this._rate_row, this._rate_icon]) {
        const ci = c;
        ci.modulate = ci.modulate.with_a(0.0);
        UiKit.fade(ci, 1.0, 0.1);
      }
      // D5: the Sikke pill (and its gem burst) only once the shop ships.
      if (Hud._feature('sikke')) {
        this._sikke_pill.modulate = this._sikke_pill.modulate.with_a(0.0);
        UiKit.fade(this._sikke_pill, 1.0, 0.15);
        if (!UiKit.fx_call('gem_reveal', [this._sikke_pill])) {
          this._gem_reveal_local();
        }
      }
    } else {
      this._rate_row.visible = rate_on;
      this._rate_icon.visible = rate_on;
      this._rate_row.modulate = this._rate_row.modulate.with_a(1.0);
      this._rate_icon.modulate = this._rate_icon.modulate.with_a(1.0);
      this._sikke_pill.visible = rate_on && Hud._feature('sikke');
      this._sikke_pill.modulate = this._sikke_pill.modulate.with_a(1.0);
    }
    this._apply_extras(animate && prev >= 0, 0.0, 0.15);
    this._place_side_buttons(animate && prev >= 0 && prev < 5 && level >= 5);
    this._refresh_money();
    this._refresh_badge();
  }

  /** Manager + medal sit right under the money pill until the KAAM bar is
   *  revealed, then drop below it (ref 58-79.5 s vs 80 s). */
  _side_y() {
    return this._reveal >= 5 ? (this._top + 267.0) : this._task_y;
  }

  /** Story: PHONE under STATS (68 + its 26 px caption + PHONE_GAP), or in
   *  STATS's place while STATS is hidden. */
  _place_phone() {
    const st = this._buttons['stats_button'];
    let y = st.position.y;
    if (this._revealed('stats_button')) {
      y += 68.0 + 26.0 + PHONE_GAP;
    }
    this._buttons['phone_button'].position = new Vector2(st.position.x, y);
    // Daily gift: GIFT under PHONE, or in its place while PHONE is hidden.
    if (dhas(this._buttons, 'gift_button')) {
      if (this._revealed('phone_button')) {
        y += 68.0 + 26.0 + PHONE_GAP;
      }
      this._buttons['gift_button'].position = new Vector2(st.position.x, y);
    }
    // Stage 2: TEAM under SALAAM (or in its place while SALAAM is hidden).
    if (dhas(this._buttons, 'team_button')) {
      if (bool(dget(this._extra_on, 'gift_button', false))) {
        y += 68.0 + 26.0 + PHONE_GAP;
      } else if (!dhas(this._buttons, 'gift_button') && this._revealed('phone_button')) {
        y += 68.0 + 26.0 + PHONE_GAP;
      }
      this._buttons['team_button'].position = new Vector2(st.position.x, y);
    }
  }

  _place_side_buttons(animate) {
    for (const id of ['manager_button', 'medal_button']) {
      const c = this._buttons[id];
      const y = this._side_y();
      if (animate) {
        const tw = c.create_tween();
        tw.tween_property(c, 'position:y', y, 0.15).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT);
      } else {
        c.set_indexed('position:y', y);
      }
    }
  }

  _show_money_label() {
    this._money_label.visible = this._reveal >= 2;
  }

  /** D5 feature flag (Game.feature_on; missing = off). */
  static _feature(f) {
    return UiKit.gbool('feature_on', [f], false);
  }

  /** Round 2 step 2: is HUD element `el` ("staff", "build", "tasks", "chest",
   *  "stats", "gear") revealed? Game.hud_revealed(el) when CORE has it, else
   *  its note "hud_<el>", else the old linear rule (see the class doc). */
  static revealed(el) {
    const g = UiKit.autoload('Game');
    if (g == null) {
      return true;
    }
    if (g.has_method('hud_revealed')) {
      return bool(g.call('hud_revealed', el));
    }
    if (Game.note_seen('hud_' + el)) {
      return true;
    }
    if (el === 'tasks' || el === 'chest') {
      return Game.hud_reveal >= Game.HUD_TASKS;
    }
    return Game.hud_reveal >= Game.HUD_FULL;
  }

  /** The Director's hand points at this control (a beat must never point at a
   *  hidden button: the reveal note may come later than the beat). */
  _pointed_at(id) {
    const d = Refs.director;
    if (d == null || !is_instance_valid(d) || !d.has_method('hand')) {
      return false;
    }
    const h = d.call('hand');
    if (h == null || !is_instance_valid(h) || !h.has_method('current_target')) {
      return false;
    }
    const t = h.call('current_target');
    return t != null && is_instance_valid(t) && t === dget(this._buttons, id, null);
  }

  /** The Director gates a beat on this button by name (so it must be visible). */
  static _named_by_tutorial(id) {
    const ui = Refs.ui;
    if (ui == null || !is_instance_valid(ui)) {
      return false;
    }
    const ab = ui.get('allowed_buttons');
    return Array.isArray(ab) && !ab.has('*') && ab.has(id);  // lint-ok: dict-has (allowed_buttons is an Array)
  }

  _revealed(id) {
    switch (id) {
      case 'manager_button':
        return this._reveal >= 4 && Hud._feature('managers');
      case 'medal_button':
        return this._reveal >= 4 && Hud._feature('medals');
      case 'shop_button':
        return this._reveal >= 6 && Hud._feature('shop');
      case 'home_button':
        return (Hud.revealed('staff') || Game.is_tutorial_done()) && this._home_wanted;
      case 'event_button':
        return Game.is_tutorial_done() && Game.event_active();
      case 'gift_button':
        return Game.is_tutorial_done() && UiKit.gbool('gift_ready', [], false);
      case 'year_chip':
        return Game.is_tutorial_done() && UiKit.gbool('year_on', [], false);
      case 'team_button':
        return Game.is_tutorial_done() && UiKit.gbool('staff_on', [], false);
    }
    if (dhas(REVEAL_EL, id)) {
      return Hud.revealed(str(REVEAL_EL[id])) || Hud._named_by_tutorial(id) || this._pointed_at(id);
    }
    return this._reveal >= 6;
  }

  /** Polls the per-element reveal (CORE's notes have no signal): a control that
   *  turns on while playing fades in with the gold burst. */
  _poll_reveal(_key = null) {
    const g = UiKit.autoload('Game');
    const per_element = g != null && g.has_method('hud_revealed');
    let changed = false;
    for (const id of dkeys(REVEAL_EL)) {
      const on = this._revealed(id);
      const had = dget(this._rev, id, null);
      if (id === 'bottleneck_meter') {
        this._meter.active = on;
      }
      if (had == null) {
        this._rev[id] = on;
        continue;
      }
      if (bool(had) !== on) {
        this._rev[id] = on;
        changed = true;
        if (on && id === 'bottleneck_meter' && OS.is_debug_build()) {
          print(fmt('[hud] meter revealed at %.2f', this._game_time()));
        }
        if (on && per_element) {
          this.call_deferred('_reveal_burst', id);
        }
      }
    }
    if (changed) {
      this._place_phone();
      this._apply_extras(true, 0.0, 0.2);
      this._refresh_badge();
    }
  }

  _reveal_burst(id) {
    const c = this._extra_node(id);
    if (c == null || !c.visible) {
      return;
    }
    if (UiKit.fx_call('gem_reveal', [c])) {
      return;
    }
    const j = UiKit.juice_for(c);
    if (j == null) {
      return;
    }
    const p = c.get_global_rect().get_center();
    j.glow(p, 10.0, 120.0, 0.25, new Color(1.0, 0.9, 0.63), 0.2);
    j.ring(p, 40.0, 180.0, 0.25, 3.0, new Color(1.0, 0.8, 0.3), 0.9, 0.1);
    j.spark(p, new Vector2(80, 80), 10, new Vector2(4, 6), new Vector2(20, 20), 0.3);
  }

  _wanted(id) {
    if (!this._revealed(id)) {
      return false;
    }
    if (id === 'home_button') {
      return this.mode === 'gameplay';
    }
    switch (this.mode) {
      case 'gameplay':
      case 'popup':
        return true;
      case 'dialogue':
        // C2.6: the meter stays up while the Director's lesson names a row.
        if (id === 'bottleneck_meter' && BottleneckMeter._lesson_stage() !== '') {
          return true;
        }
        return this._keep.has('*') || this._keep.has(id);  // lint-ok: dict-has (_keep is an Array)
    }
    return false;
  }

  _apply_extras(animate, delay, dur_in) {
    for (let i = 0; i < EXTRAS.length; i++) {
      const id = EXTRAS[i];
      this._set_extra(id, this._wanted(id), animate, delay, dur_in);
    }
  }

  _extra_node(id) {
    switch (id) {
      case 'task_bar':
        return this.task_bar;
      case 'bottleneck_meter':
        return this._meter;
      case 'event_button':
        return this._event_btn;
      case 'year_chip':
        return this._year_chip;
    }
    return this._buttons[id];
  }

  _set_extra(id, on, animate, delay, dur_in) {
    if (dhas(this._extra_on, id) && bool(this._extra_on[id]) === on) {
      return;
    }
    this._extra_on[id] = on;
    const c = this._extra_node(id);
    if (dhas(this._extra_tw, id)) {
      const old = this._extra_tw[id];
      if (old != null && old.is_valid()) {
        old.kill();
      }
    }
    const is_bar = id === 'task_bar';
    if (!animate) {
      c.visible = on;
      c.modulate = c.modulate.with_a(on ? 1.0 : 0.0);
      if (is_bar) {
        c.set_indexed('position:y', this._task_y);
      }
      return;
    }
    const tw = c.create_tween().set_parallel(true);
    if (on) {
      c.visible = true;
      if (is_bar) {
        // The KAAM bar slides down ~7 px as it fades in.
        if (c.modulate.a < 0.05) {
          c.set_indexed('position:y', this._task_y - 7.0);
        }
        tw.tween_property(c, 'position:y', this._task_y, dur_in).set_delay(delay).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT);
      }
      tw.tween_property(c, 'modulate:a', 1.0, dur_in).set_delay(delay);
    } else {
      if (is_bar) {
        tw.tween_property(c, 'position:y', this._task_y - 8.0, 0.12);
      }
      tw.tween_property(c, 'modulate:a', 0.0, 0.12);
      tw.chain().tween_callback(c.cb('hide'));
    }
    this._extra_tw[id] = tw;
  }

  _gem_reveal_local() {
    const j = UiKit.juice_for(this._sikke_pill);
    if (j == null) {
      return;
    }
    const c = this._sikke_pill.get_global_rect().get_center();
    j.glow(c, 10.0, 90.0, 0.25, new Color(1.0, 0.9, 0.63), 0.2);
    j.ring(c, 40.0, 150.0, 0.25, 3.0, new Color(1.0, 0.8, 0.3), 0.9, 0.1);
    j.spark(c, new Vector2(50, 50), 8, new Vector2(4, 6), new Vector2(20, 20), 0.3);
  }

  // ================================================================ values
  _on_cash_changed(_cash) {
    this._refresh_money();
    this._refresh_badge();
  }

  _refresh_money() {
    if (this._reveal < 2) {
      this._money_label.text = '';
      return;
    }
    this._money_label.text = Fmt.money(this.shown_cash());
    const need = 60.0 + this._money_label.get_combined_minimum_size().x + 12.0;
    const w = maxf(PILL_W, need);
    if (absf(w - this._money_pill.size.x) > 0.5) {
      this._money_pill.size = new Vector2(w, this._money_pill.size.y);
      this._money_label.size = new Vector2(w - 64.0, this._money_label.size.y);
    }
    this._place_chip();
  }

  /** The NEXT chip starts 12 px right of the money pill (at least NextChip.MIN_X). */
  _place_chip() {
    if (this.next_chip != null && this._money_pill != null) {
      this.next_chip.set_left(maxf(NextChip.MIN_X, this._money_pill.position.x + this._money_pill.size.x + 12.0));
    }
  }

  /** A2.4: HOME shows while the home view is off screen (polled; unchanged
   *  while the camera moves by script). */
  _process(delta) {
    this._badge_t += delta;
    if (this._badge_t >= BADGE_POLL) {
      this._badge_t = 0.0;
      this._refresh_staff_badge();
      this.refresh_phone();
      if (this._buzz_pending) {
        this._buzz();
      }
      this._check_rush();
    }
    this._rev_t += delta;
    if (this._rev_t >= HOME_POLL) {
      this._rev_t = 0.0;
      this._poll_reveal();
      // Core and feel: BARAAT follows the event window; the meter follows
      // the Director's lesson in dialogue mode (no signal for either).
      this._sync_year();
      this._set_extra('event_button', this._wanted('event_button'), true, 0.0, 0.15);
      this._sync_gift();
      this._sync_team();
      if (this.mode === 'dialogue') {
        this._set_extra('bottleneck_meter', this._wanted('bottleneck_meter'), true, 0.0, 0.15);
      }
      this._check_rate_watch(this._rate_shown);
    }
    this._home_poll += delta;
    if (this._home_poll < HOME_POLL) {
      return;
    }
    this._home_poll = 0.0;
    if (this._cam_scripted()) {
      // A sheet's focus / restore or a pending fly-and-return keeps the
      // current state: no HOME flash while the camera comes back by itself.
      return;
    }
    const want = this._home_off_screen() || this._family_home();
    if (want !== this._home_wanted) {
      this._home_wanted = want;
      this._set_extra('home_button', this._wanted('home_button'), true, 0.0, 0.15);
    }
  }

  /** The camera will come back by itself: a sheet's focus / restore
   *  (CameraRig modes "panel" / "panel_restore") or a pending
   *  fly_to_and_return (a build, a new table, a Munshi-ji note). A plain fly
   *  (HOME's own fly_home) still updates the button. */
  _cam_scripted() {
    const cam = Refs.camera;
    if (cam == null || !is_instance_valid(cam)) {
      return false;
    }
    const o = cam;
    if (o.has_method('mode_name') && ['panel', 'panel_restore'].has(str(o.call('mode_name')))) {
      return true;
    }
    return o.has_method('has_pending_return') && bool(o.call('has_pending_return'));
  }

  /** C6.1: in the family layout HOME stays up in free play (at home a tap
   *  flies to the hall, see _hall_stop()). */
  _family_home() {
    if (!Game.is_tutorial_done() || !Layout3.is_family()) {
      return false;
    }
    const d = Refs.director;
    if (d != null && is_instance_valid(d) && d.has_method('in_chain') && bool(d.call('in_chain'))) {
      return false;
    }
    const cam = Refs.camera;
    return cam != null && is_instance_valid(cam);
  }

  /** C6.1: a HOME tap now goes to the hall: the family layout, free play, the
   *  camera already at home (within HOME_EPS of CameraRig.home_point()). */
  _hall_stop() {
    if (!this._family_home()) {
      return false;
    }
    const o = Refs.camera;
    if (!o.has_method('target_point') || !o.has_method('fly_to')) {
      return false;
    }
    const at = o.call('target_point');
    const home = CameraRig.home_point();
    return new Vector2(at.x, at.z).distance_to(new Vector2(home.x, home.z)) <= HOME_EPS;
  }

  _home_off_screen() {
    if (!(Hud.revealed('staff') || Game.is_tutorial_done())) {
      return false;
    }
    const d = Refs.director;
    if (d != null && is_instance_valid(d) && d.has_method('in_chain') && bool(d.call('in_chain'))) {
      return false;
    }
    const cam = Refs.camera;
    if (cam == null || !is_instance_valid(cam)) {
      return false;
    }
    const o = cam;
    if (o.has_method('is_home_in_view')) {
      return !bool(o.call('is_home_in_view', HOME_MARGIN));
    }
    if (o.has_method('is_on_screen')) {
      return !bool(o.call('is_on_screen', Main3.home_view(), HOME_MARGIN));
    }
    return false;
  }

  _on_rate_changed(per_min) {
    this._rate_num.text = Fmt.per_min(per_min);
    this._rate_shown = per_min;
    this._check_rate_watch(per_min);
  }

  /** C3.1: a hire, a table or the signboard starts the watch of the "/min"
   *  (the rate shown before the purchase). */
  _on_cash_spent(_amount, what) {
    let watch = RATE_WATCH_KINDS.has(what);
    for (const pre of RATE_WATCH_PREFIX) {
      if (what.begins_with(pre)) {
        watch = true;
      }
    }
    if (!watch) {
      return;
    }
    this._rate_watch = { t0: Refs.clock, before: this._rate_shown, what: what };
  }

  /** The first rise of the "/min" within RATE_RISE_S of the purchase: print
   *  "[hud] rate <before> -> <after> in <s> s (<what>)" once. */
  _check_rate_watch(per_min) {
    if (dempty(this._rate_watch)) {
      return;
    }
    const secs = Refs.clock - float(this._rate_watch['t0']);
    if (secs > RATE_RISE_S) {
      this._rate_watch = {};
      return;
    }
    const before = float(this._rate_watch['before']);
    if (per_min <= before + maxf(0.005, before * 0.002)) {
      return;
    }
    const what = str(this._rate_watch['what']);
    this._rate_watch = {};
    this.last_rate_rise = { before: before, after: per_min, secs: secs, what: what };
    if (OS.is_debug_build()) {
      print(fmt('[hud] rate %.2f -> %.2f in %.2f s (%s)', before, per_min, secs, what));
    }
    this.rate_rose.emit(before, per_min, secs, what);
  }

  _on_sikke_changed(n) {
    this._sikke_label.text = Fmt.count(n);
  }

  _on_building_built(_id) {
    this._refresh_badge();
  }

  _on_staff_alert_changed(_alert = null) {
    this._refresh_staff_badge();
  }

  /** Round 2 step 2: STAFF's red "!" (staff are the problem) or green "+" (a
   *  useful hire is affordable), StaffRows.staff_alert(). */
  _refresh_staff_badge() {
    if (this._staff_alert_badge == null) {
      return;
    }
    const b = dget(this._buttons, 'staff_button', null);
    if (b == null || !b.visible) {
      return;
    }
    const a = StaffRows.staff_alert();
    this._staff_alert_badge.visible = a === 'problem';
    this._staff_plus_badge.visible = a === 'hire';
  }

  /** J17: red "!" on the hammer while any building is affordable. */
  _refresh_badge() {
    if (this._build_badge != null) {
      this._build_badge.visible = Game.any_building_affordable();
    }
  }

  // ================================================================ rewards (J12)
  _on_reward_added(amount, source) {
    if (amount <= 0.0) {
      return;
    }
    if (source === 'munshi_gift') {
      // A9.4: a visible top-up (burst + float) instead of a silent jump.
      this.call_deferred('_play_gift', amount);
    }
    this._reward_seq += 1;
    const k = amount < 50.0 ? 8 : 10;
    const e = { id: this._reward_seq, remaining: amount, chunk: amount / k, left: k, attached: false };
    this._rewards.append(e);
    this._held += amount;
    // Nobody plays a burst for it within a moment -> count it up locally.
    this.get_tree().create_timer(0.2).timeout.connect(bindv(this.cb('_check_attached'), this._reward_seq));
    // Safety net: never keep money hidden for long.
    this.get_tree().create_timer(3.0).timeout.connect(bindv(this.cb('_flush_reward'), this._reward_seq));
  }

  _play_gift(amount) {
    const c = this.burst_center();
    this.play_reward_burst(c, amount);
    this.show_float(fmt(this.tr('+%s from Rani'), Fmt.money(amount)), c.add(new Vector2(0, GIFT_FLOAT_DY)));
  }

  _first_unattached() {
    for (const e of this._rewards) {
      const d = e;
      if (!bool(d['attached'])) {
        return d;
      }
    }
    return {};
  }

  _find_reward(id) {
    for (const e of this._rewards) {
      const d = e;
      if (int(d['id']) === id) {
        return d;
      }
    }
    return {};
  }

  _check_attached(id) {
    const e = this._find_reward(id);
    if (!dempty(e) && !bool(e['attached'])) {
      e['attached'] = true;
      this._local_countup(e);
    }
  }

  _local_countup(e) {
    const k = int(e['left']);
    for (let i = 0; i < k; i++) {
      this.get_tree().create_timer(0.35 + 0.1 * i).timeout.connect(bindv(this.cb('_release_chunk'), int(e['id']), -1.0));
    }
  }

  /** Chunk callback for Fx.reward_burst: called once per payload bill landing,
   *  with the chunk amount (or no argument). */
  _on_reward_chunk(amount = -1.0) {
    for (const e of this._rewards) {
      const d = e;
      if (bool(d['attached'])) {
        this._release_chunk(int(d['id']), amount);
        return;
      }
    }
    if (!this._rewards.is_empty()) {
      this._release_chunk(int(this._rewards[0]['id']), amount);
    }
  }

  _release_chunk(id, amount) {
    const e = this._find_reward(id);
    if (dempty(e)) {
      return;
    }
    const rem = float(e['remaining']);
    const left = int(e['left']) - 1;
    let c = amount > 0.0 ? amount : float(e['chunk']);
    if (left <= 0 || c >= rem - 0.0001) {
      c = rem;
    }
    e['left'] = left;
    e['remaining'] = rem - c;
    this._held = maxf(this._held - c, 0.0);
    if (float(e['remaining']) <= 0.0001) {
      this._rewards.erase(e);
    }
    if (this._rewards.is_empty()) {
      this._held = 0.0;
    }
    this._refresh_money();
  }

  _flush_reward(id) {
    const e = this._find_reward(id);
    if (dempty(e)) {
      return;
    }
    this._held = maxf(this._held - float(e['remaining']), 0.0);
    this._rewards.erase(e);
    if (this._rewards.is_empty()) {
      this._held = 0.0;
    }
    this._refresh_money();
  }

  // ================================================================ input
  _allowed(id) {
    return !callable_valid(this.gate) || bool(this.gate(id));
  }

  _on_hud_button(id, b) {
    if (id === 'home_button' && this._hall_stop()) {
      // C6.1: already home in the family layout -> the AC family hall.
      if (!this._allowed('home_hall')) {
        return;
      }
      b.juice();
      // W3-FIX-look: wider on a phone taller than 16:9 (Layout3.hall_view_mult).
      Refs.camera.call('fly_to', Layout3.hall_view(), CameraRig.GAME * Layout3.hall_view_mult());
      if (OS.is_debug_build()) {
        print('[hud] home -> hall view');
      }
      this.button_pressed.emit('home_hall');
      return;
    }
    if (!this._allowed(id)) {
      return;
    }
    b.juice();
    this.button_pressed.emit(id);
  }

  // ================================================================ rush hours (5 Nov)
  /** A toast when the signboard's lunch or dinner rush starts (Game.rush_now()). */
  _check_rush() {
    const r = UiKit.gcall('rush_now', [], {});
    const kind = is_dict(r) && bool(dget(r, 'active', false)) ? str(dget(r, 'kind', '')) : '';
    if (kind === this._rush_kind) {
      return;
    }
    this._rush_kind = kind;
    if (kind === '' || this.mode !== 'gameplay') {
      return;
    }
    this.toast(kind === 'lunch' ? this.tr('LUNCH RUSH! The highway is busy') : this.tr('DINNER RUSH! The highway is busy'), 0.3);
    Sfx.play('horn', 0.0);
  }

  // ================================================================ story: PHONE
  /** The unread count on PHONE (UiRoot calls this after the popup read them). */
  refresh_phone() {
    if (this._phone_badge == null) {
      return;
    }
    const n = int(UiKit.gcall('phone_unread', [], 0));
    this._phone_badge.visible = n > 0;
    this._phone_count.text = n < 10 ? str(n) : '9+';
  }

  _on_phone_message(_id = '') {
    this.refresh_phone();
    // PHONE may be revealed by this very message (the reveal poll runs every
    // HOME_POLL): the buzz waits until it shows.
    this._buzz_pending = true;
    this.call_deferred('_buzz');
  }

  /** The buzz: a short wiggle and the phone sound, once PHONE shows. */
  _buzz() {
    const b = this._buttons['phone_button'];
    if (!this._buzz_pending || !b.is_visible_in_tree() || b.modulate.a < 0.5) {
      return;
    }
    this._buzz_pending = false;
    Sfx.play('phone_buzz', 0.0);
    b.pivot_offset = b.size.mul(0.5);
    const tw = b.create_tween();
    const step = BUZZ_S / 6.0;
    for (let k = 0; k < 5; k++) {
      tw.tween_property(b, 'rotation', deg_to_rad(BUZZ_DEG * (k % 2 === 0 ? 1.0 : -1.0)), step);
    }
    tw.tween_property(b, 'rotation', 0.0, step);
    if (OS.is_debug_build()) {
      print(fmt('[hud] phone buzz (%d unread)', int(UiKit.gcall('phone_unread', [], 0))));
    }
  }

  /** FLOW (2026-10-26): an unfinished TASK card was tapped; UiRoot opens the
   *  panel that does it ("task_goto_<slot>", gated like every HUD button). */
  _on_task_goto(slot) {
    const id = fmt('task_goto_%d', slot);
    if (!this._allowed(id)) {
      return;
    }
    Sfx.play('tap', 0.02);
    this.button_pressed.emit(id);
  }

  _on_claim(slot) {
    const id = fmt('task_claim_%d', slot);
    if (!this._allowed(id)) {
      return;
    }
    if (slot < 0 || slot >= Game.tasks.size()) {
      return;
    }
    const card = this.task_bar.card_for_slot(slot);
    const from = this.burst_center();
    const got = Game.claim_task(slot);
    if (got <= 0.0) {
      return;
    }
    UiKit.ripple(card, true);
    Sfx.play('claim', 0.0);
    this.play_reward_burst(from, got);
    this.button_pressed.emit(id);
  }

  /** C6.5: Munshi-ji claimed a finished card (Game already paid it): the
   *  CLAIM burst of _on_claim and a toast. */
  _on_task_auto_claimed(slot, reward) {
    if (reward <= 0.0) {
      return;
    }
    const card = this.task_bar.card_for_slot(slot);
    if (card != null && card.is_visible_in_tree()) {
      UiKit.ripple(card, true);
    }
    Sfx.play('claim', 0.0);
    this.play_reward_burst(this.burst_center(), reward);
    this.toast(this.tr('Rani claimed it for you'));
  }

  /** Daily gift: GIFT follows Game.gift_ready() (polled with BARAAT, and on
   *  Game.gift_changed), under PHONE wherever PHONE is now. */
  _sync_gift(_v = null) {
    if (!dhas(this._buttons, 'gift_button')) {
      return;
    }
    const on = this._wanted('gift_button');
    const was = bool(dget(this._extra_on, 'gift_button', false));
    if (on && !was) {
      this._place_phone();
      if (OS.is_debug_build()) {
        print('[hud] gift button shown');
      }
    }
    this._set_extra('gift_button', on, true, 0.0, 0.15);
    // Stage 2: TEAM sits under SALAAM, so it moves when SALAAM comes or goes.
    if (on !== was && dhas(this._buttons, 'team_button')) {
      this._place_phone();
    }
  }

  /** Year one, Stage 3: a recipe star (Game.star_earned): a toast with the dish. */
  _on_star_earned(dish, n) {
    const nm = str(UiKit.gcall('dish_name', [dish.get_slice('.', 0), dish], dish));
    const t = n > 1 ? this.tr('Recipe star! {dish}: star {n}.') : this.tr('Recipe star! {dish} earned its first star.');
    this.toast(t.replaceAll('{dish}', nm).replaceAll('{n}', str(n)));
  }

  /** Year one, Stage 4: the hotel's guests paid at dawn (Game.hotel_paid). */
  _on_hotel_paid(amount, _guests) {
    this.toast(this.tr('Dawn: the hotel guests paid {money}.').replaceAll('{money}', Fmt.money(amount)));
  }

  /** Stage 2: TEAM follows Game.staff_on(); its "!" while a moment or the
   *  festival bonus waits. */
  _sync_team(_v = null) {
    if (!dhas(this._buttons, 'team_button')) {
      return;
    }
    const on = this._wanted('team_button');
    const was = bool(dget(this._extra_on, 'team_button', false));
    this._set_extra('team_button', on, true, 0.0, 0.15);
    if (on !== was) {
      this._place_phone();
    }
    if (this._team_badge != null) {
      const m = UiKit.gcall('staff_moment', [], {});
      const b = UiKit.gcall('staff_bonus_state', [], {});
      this._team_badge.visible = (is_dict(m) && !dempty(m)) || (is_dict(b) && !dempty(b));
    }
  }

  /** Year one: the month chip follows Game.year_on() (polled with BARAAT, and on
   *  Game.year_changed); the festival button moves under it. */
  _sync_year(_v = null) {
    if (this._year_chip == null) {
      return;
    }
    const on = this._wanted('year_chip');
    const was = bool(dget(this._extra_on, 'year_chip', false));
    this._set_extra('year_chip', on, true, 0.0, 0.15);
    if (on !== was) {
      this._place_event();
      if (OS.is_debug_build()) {
        print(fmt('[hud] month chip %s', on ? 'shown' : 'hidden'));
      }
    }
  }

  /** C6.4: the event window opened or closed, or its track moved. */
  _on_event_changed() {
    this._set_extra('event_button', this._wanted('event_button'), true, 0.0, 0.15);
    if (this._event_btn != null) {
      this._event_btn.refresh();
    }
    this._show_event_auto_paid(true);
  }

  /** W4-FIX-core (C6.4): baraat steps paid without a CLAIM (the weekend window
   *  closed, or a promotion settled them) get a toast; mid-session also the
   *  burst that releases the held count-up. At launch and after a promotion's
   *  reload the cash is already shown, so the toast alone gives the reason. */
  _show_event_auto_paid(burst) {
    if (!Game.has_method('take_event_auto_paid')) {
      return;
    }
    const amt = float(Game.call('take_event_auto_paid'));
    if (amt <= 0.0) {
      return;
    }
    this.toast(this.tr('Baraat reward: +{money} dhaba cash').format({ money: Fmt.money(amt) }));
    if (burst) {
      this.play_reward_burst(this.burst_center(), amt);
    }
  }

  /** main3's game time (the "[auto] <t>" clock), else Refs.clock. */
  _game_time() {
    const cs = this.is_inside_tree() ? this.get_tree().current_scene : null;
    if (cs != null && cs.has_method('game_time')) {
      return float(cs.call('game_time'));
    }
    return Refs.clock;
  }

  _on_chest() {
    if (!this._allowed('peti')) {
      return;
    }
    if (Game.chest_ready()) {
      const from = this.task_bar.chest.get_global_rect().get_center();
      const gift = Game.open_chest();
      const cash = float(dget(gift, 'cash', 0.0));
      if (cash > 0.0) {
        this.play_reward_burst(from, cash);
      }
      Sfx.play('claim', 0.0);
      this.toast(fmt(this.tr('Chest opened! +%s cash'), Fmt.money(cash)));
    } else {
      this.toast(fmt(this.tr('Finish tasks to fill the chest (%d/%d)'), UiKit.gint('chest_claims_count', [], 0),
        UiKit.gint('chest_claims_needed', [], 10)));
    }
    this.button_pressed.emit('peti');
  }
}

export default Hud;
