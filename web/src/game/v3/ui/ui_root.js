// Port of scripts/v3/ui/ui_root.gd @ 4d42830 + friend visits steps 1-3 (29 Nov 2026) + year one Stage 1 (17 Dec 2026) (Godot 4.7.2). Keep in step.
import {
  CanvasLayer, CanvasItem, Control, ColorRect, Node, GObject, Vector2, Vector3, Rect2, Color,
  InputEventMouseButton, InputEventScreenTouch, MOUSE_BUTTON_LEFT, CONNECT_ONE_SHOT,
  NOTIFICATION_APPLICATION_RESUMED, INF, OS, Time,
  print, fmt, str, int, float, bool, dget, derase, dempty, is_dict, is_str, is_num, is_instance_valid, bindv, maxi,
} from '../../../gd/index.js';
import { Game, Refs, Fx, Sfx, Analytics, Ads, Iap } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiPattern } from './ui_pattern.js';
import { UiJuice } from './ui_juice.js';
import { UiButton } from './ui_button.js';
import { Hud } from './hud.js';
import { StationSheet } from './station_sheet.js';
import { StaffPanel } from './staff_panel.js';
import { StaffRows } from './staff_rows.js';
import { Daftar } from './daftar.js';
import { VipPopup } from './vip_popup.js';
import { AdBubble } from './ad_bubble.js';
import { HireSlot } from './hire_slot.js';
import { BuildTag } from './build_tag.js';
import { SeatsFullPill } from './seats_full_pill.js';
import { BuildSiteTag } from './build_site_tag.js';
import { QuickBuy } from './quick_buy.js';
import { OfflinePopup } from './offline_popup.js';
import { SettingsPopup } from './settings_popup.js';
import { PhonePopup } from './phone_popup.js';
import { MenuPop } from './menu_pop.js';
import { QuitPopup } from './quit_popup.js';
import { GiftPopup } from './gift_popup.js';
import { YearPopup } from './year_popup.js';
import { TeamPopup } from './team_popup.js';
import { HotelPopup } from './hotel_popup.js';
import { IzzatPopup } from './izzat_popup.js';
import { BranchPopup } from './branch_popup.js';
import { ReviewPopup } from './review_popup.js';
import { VisitCard } from './visit_card.js';
import { VisitHud } from './visit_hud.js';
import { NeighboursPopup } from './neighbours_popup.js';
import { PromoPopup } from './promo_popup.js';
import { EventPanel } from './event_panel.js';
import { MenuPanel } from './menu_panel.js';
import { WorldNoteTag } from './world_note_tag.js';
import { TableTag } from './table_tag.js';
import { SdkNotice } from './sdk_notice.js';
import { BottleneckMeter } from './bottleneck_meter.js';
import { Funnel } from '../core/funnel.js';
import { Fmt } from '../core/fmt.js';
import { Layout3 } from '../world/layout3.js';
import { CameraRig } from '../world/camera_rig.js';
import { Main3 } from '../main3.js';

// v0.3 UI root (architecture "UI"; spec section 4, J14). Builds and owns:
//   Hud (CanvasLayer 10, its pills on 11/22), AdBubble (layer 12) + BuildTag
//   (price tag over the next station's ghost build pad) + the two HireSlots
//   ("+ WAITER" over the ghost waiter, "+ TABLE" over the next ghost table)
//   + SeatsFullPill (over the door) (layer 9), the QuickBuy card (layer 13),
//   StationSheet / StaffPanel / Daftar (this layer, 20), VipPopup /
//   OfflinePopup / SettingsPopup + 50% dim and the non-blocking MenuPop (NEW
//   ON THE MENU, kept above the open station sheet via sheet_top()) (layer 25),
//   QuitPopup ("LEAVE THE DHABA?", Android back with nothing to close; layer 40).
// Opens sheets and panels from world taps (Refs.world_input.tapped), relays
// every UI action as button_pressed(id) and gives the tutorial anchors.
//
// Round 2 step 2 (docs/round2/ui-proposal.md §3.2-3.8, mockups 01-04; owner
// decisions 4 and 5): people vs things.
//  - STAFF (StaffPanel) is the one place for every person: tabs WAITERS /
//    CASHIERS / COOKS, the HIRE card first. open_staff(tab, opts); tab "" =
//    the tab of StaffRows.best_hire() (else the problem role, else waiters).
//    Every door leads here: the HUD STAFF button, the NEXT chip, the cash
//    counter ("galla*" taps -> CASHIERS), the tray rack and ANY waiter
//    ("waiters" / "waiter_<i>" taps -> WAITERS), the counter sheet's banner
//    and BUILD's "STAFF ›" on a waiter-blocked row. open_waiters() /
//    open_galla() are wrappers (Director, autopilot and probes keep working).
//  - From the world, 2 taps (D2-a): the ghost waiter's "+ WAITER" tag (or a
//    tap on the ghost, "ghost_waiter") and a ghost table's "+ TABLE" tag (or
//    "ghost_table") open the QuickBuy card there; one more tap buys.
//  - BUILD (Daftar) covers counters AND tables: its TABLES row. The SEATING
//    panel is retired: open_seating() -> open_tables(): the ghost table's
//    card when the ghost is on screen, else BUILD with the TABLES row
//    highlighted. A tap on a built table opens BUILD › TABLES.
//  - One world tag (§3.8): in free play the build tag, the ghost waiter, the
//    ghost table and the "Seats full!" pill show only for tag_target(), the
//    NEXT chip's target ("build:<id>", "waiters", "tables"). In the tutorial
//    the hire slots / pill show only while the Director names their tap
//    family in allowed_taps (not "*").
//
// Panel names (panel_opened / panel_closed): "station:<id>",
// "staff:<tab>" (tab = waiters / cashiers / cooks; a tab switch inside the
// panel updates current_panel and emits button_pressed("staff_tab_<tab>")),
// "quick:waiters" / "quick:tables" (the 2-tap card), "daftar", "vip",
// "offline", "settings".
// button_pressed ids (emitted AFTER the action succeeded): "level_up",
// "hire" (a cook: counter sheet or STAFF › COOKS), "processing",
// "galla_upgrade_<i>", "galla_hire", "waiter_upgrade_<i>", "waiter_hire",
// "seating_add" (a table: quick card or BUILD's TABLES row), "build_<id>",
// "task_claim_<n>", "vip_free", "vip_unlock", "panel_close" (any X /
// outside-tap close), "ad_bubble", "table_tag" / "hire_slot_waiters" (a
// hire slot tag tapped), "build_tag", "seats_full_pill", "peti",
// "daftar_build_tab", "daftar_hisaab_tab", "staff_tab_<role>",
// "open_waiters" (BUILD's STAFF ›), "quick_buy_link", "goto_limit",
// "next_chip_<hint id>", "sheet_info", and the HUD buttons "staff_button",
// "stats_button", "build_button", "settings_button", "home_button".
//
// World tap ids: "station:<id>", "galla*", "waiters" (the tray rack),
// "waiter_<i>" (a waiter), "ghost_waiter", "tables" / "table*" / "seat*" /
// "charpai*" (a built table), "ghost_table*", "ad_bubble", "*_slab",
// "build:<id>". Gating families: every waiter id gates as "waiters", every
// table id as "tables", "build:*" as "build".
//
// Tutorial gating: `allowed_taps` filters world tap ids, `allowed_buttons`
// filters button ids (plus "panel_close" for X / outside taps); "*" allows
// everything. `lock_close` keeps panels open.
//
// Anchors (anchor()): staff_button, staff_tab_<role>, staff_hire_<role>,
// staff_hire_cooks_<id>, staff_upgrade_<role>_<i>, staff_close,
// quick_buy_button, quick_buy_link, ghost_waiter (the "+ WAITER" tag),
// table_tag (the "+ TABLE" tag), daftar_build_table, sheet_limit_button,
// sheet_close, next_chip, home_button, and the step-1 names kept as aliases:
// waiter_hire_button (the quick card's HIRE on a waiter card, else STAFF ›
// WAITERS' HIRE), galla_hire_button, waiter_close / galla_close (STAFF's X),
// waiter_upgrade_<i>, galla_upgrade_<i>, seating_add_button (the quick card's
// BUILD on a table card, else BUILD's TABLES button), rack_tag (= the ghost
// waiter tag), daftar_hire_waiter_<id> (BUILD's STAFF ›).
//
// Kept from the UX fix: the coach hand (coach_hand / clear_coach, first 2
// uses per kind), the ad bubble above the HUD, HOME -> CameraRig.fly_home(),
// open_vip(reward, free_only) with the VIP offer at most once per session,
// the offline popup queue.
//
// Launch integration (SDKs, docs/launch/sdk.md):
//  - every Iap.purchase_result becomes a toast in the current language
//    (SdkNotice: payment pending, cancelled, failed, store unavailable, a
//    pending payment granted later, purchases restored at launch);
//  - interstitial call site, a "natural pause" (GDD §6): "upgrade" when a
//    counter sheet / STAFF panel closes back to the game after an upgrade or
//    hire bought in it (not builds, tables or the quick card's hire: the
//    camera flies to those / a "+1 WAITER" float plays). Never in the
//    tutorial or while anything else is open; Ads applies the caps (core and
//    feel C7.1: interstitials off for the soft launch; session 4+, 180 s
//    apart, never within 60 s of a purchase, a reward or a rewarded video,
//    Remove Ads) and config [ads] interstitial_triggers says which call
//    sites are live (none today). The WELCOME BACK popup is never a call
//    site (the return screen: hard-coded in Ads).
//
// Core and feel (W1-MONEY):
//  - C4.4, one launch pop-up budget: can_interrupt(kind) / note_interrupt(kind)
//    for the analytics consent card, WELCOME BACK and Munshi-ji's "New
//    prices!" line (at most one per launch; the count lives in Game, so a
//    scene reload keeps it). A WELCOME BACK refused by the budget is paid
//    silently with a toast; is_any_open() also counts the consent card.
//  - C7.2: the FREE / VIP popup holds the wall-ad bubble while open
//    (Game.set_ad_hold) and FREE always consumes it; a rewarded ad owed from a
//    previous run (Game.ad_pending_paid) and the starter pack
//    (Game.starter_paid) arrive as a toast plus the usual burst.
//  - C7.4: open_vip() takes the popup variant ("free" | "starter" | "vip")
//    from Game.offer_variant() and marks it shown.
//
// Story (4 Nov): popup "phone" (PhonePopup, Simran's chat), opened by the
// HUD's PHONE (open_phone(); it reads every message); an outside tap or the
// X closes it, then PHONE's unread badge refreshes.
//
// Core and feel (W2-ROOT, build plan section 1 / 2.3):
//  - One fix router, do_fix(fix): the Game.bottleneck_fix() dict (also a
//    readout row's fix) opens the card that fixes it: hire waiter -> the
//    quick waiter card, upgrade waiter / hire or upgrade cashier -> STAFF,
//    table -> open_tables("fix"), cook / speed / level -> that counter's
//    sheet, signboard -> BUILD at the signboard row (coach hand on the
//    button while affordable). Sources: the counter sheet's banner
//    (action "fix" + StationSheet.fix_target, read by name), the readout's
//    rows and caption (BottleneckMeter.row_tapped / road_tapped, connected by
//    name), the NEXT chip's new panels ("quick:waiters", "promo:renovation",
//    "promo:move", "daftar:signboard", "event").
//  - C3.1: the quick waiter card sits next to Sim.oldest_waiting_plate() when
//    that projects on screen, else at the ghost waiter; when neither is on
//    screen the camera flies to the ghost first. A STAFF › WAITERS hire
//    closes STAFF 0.3 s later and shows the new waiter (fly and return, 2.5
//    s) only when the readout's limit was "waiters" just before the hire, at
//    most once a session and never while the Director is active; the same
//    rule (limit "seats") for a table bought in BUILD in free play.
//  - Popup "promo" (PromoPopup: the carry-over card of the Family Dhaba and
//    the NH 48 move, open_promo(kind, target)) and full panel "event"
//    (EventPanel: the weekend baraat, open_event(), also from the HUD's
//    BARAAT button). Both are registered in _show_popup / _hide_popup,
//    handle_back, _close_panel and _sync_world_cover.
//  - C6.2 Aaj ka special: at launch / resume (and on Game.special_changed)
//    a special that is active and not yet announced gets the band in WELCOME
//    BACK when that opens, else MenuPop's AAJ KA SPECIAL card over its
//    counter for 4 s once nothing covers the screen; then
//    Game.mark_special_announced() (which starts its 8-ticket showcase). Not
//    a launch pop-up (no budget).
//  - World note tags (world_note_tag.gd): "NEW: {dish}" over a counter
//    from its showcase until its showcase plates are served, "AAJ KA
//    SPECIAL" over the special's counter for the
//    rest of the session, and the drive-past line at the gate for 3 s.
//  - last_press_rect(): the last pressed button's rect (W2-FX aims the spend
//    notes there while a panel covers the world).
//  - Debug prints: "[ui] quick waiters: near plates|flew to ghost|on screen",
//    "[ui] special announced: <dish> (<where>)", "[ui] promo popup <kind>
//    ready=<bool>", "[ui] staff hire: closed and flew|stayed (<why>)", "[ui]
//    build table: ...", "[ui] fix <kind> (<source>)", "[ui] build rows: ..."
//    (Daftar), "[ui] event panel: ..." (EventPanel).

const LAYER_BUBBLE = 9;
const LAYER_AD = 12;
const LAYER_QUICK = 13;
const COACH_MAX = 2;
const COACH_DELAY = 0.35;
const COACH_RESOLVE_S = 1.0;
const LAYER_PANELS = 20;
const LAYER_POPUP = 25;
/** The quit question (Android back): over everything, the dialogue box too. */
const LAYER_QUIT = 40;
const VISIT_POLL_S = 0.5;
const DOOR_WAIT_METHODS = ['seats_waiting', 'door_waiting_count', 'seat_wait_count',
  'waiting_for_seat', 'door_queue_length', 'door_waiting'];
const DOOR_WAIT_PROPS = ['door_queue', 'seat_queue', 'door_line', 'seat_waiters'];
const GHOST_POLL = 0.2;
/** A ghost table counts as on screen inside these margins (px): clear of the
 *  HUD band at the top and the buttons at the bottom. */
const ON_SCREEN_TOP = 260.0;
const ON_SCREEN_BOTTOM = 200.0;
const ON_SCREEN_SIDE = 40.0;
/** button_pressed ids that are an upgrade / hire bought in a sheet or panel
 *  (prefixes): the "upgrade" interstitial waits for that panel to close. */
const UPGRADE_IDS = ['level_up', 'hire', 'processing', 'galla_upgrade_', 'galla_hire',
  'waiter_upgrade_', 'waiter_hire'];
/** Seconds after the close before an interstitial may show (close animation,
 *  camera restore). */
const INTERSTITIAL_DELAY = 0.6;
/** C4.4: a WELCOME BACK held back by something open is retried this often. */
const OFFLINE_POLL_S = 0.5;
/** C4.4: chai's level before the consent card may open (the first counter
 *  levelled, the change list's "none before the first counter is levelled"). */
const CONSENT_MIN_CHAI = 10;
// Soft launch analytics: once-per-install funnel events.
//   const Funnel := preload("res://scripts/v3/core/funnel.gd")  -> the import (static getter below)
// Android back's "LEAVE THE DHABA?" (FLOW track).
//   const QuitPopupScript := preload("res://scripts/v3/ui/quit_popup.gd")  -> QuitPopup
//   const VisitCardScript := preload("res://scripts/v3/ui/visit_card.gd")  -> VisitCard
//   const VisitHudScript := preload("res://scripts/v3/ui/visit_hud.gd")  -> VisitHud
//   const NeighboursScript := preload("res://scripts/v3/ui/neighbours_popup.gd")  -> NeighboursPopup
// Core and feel (W2-ROOT): no class_name, loaded by path.
//   const PromoPopupScript / EventPanelScript  -> PromoPopup / EventPanel
// 5 Nov (owner): MENU, every counter's dish upgrades.
//   const MenuPanelScript / WorldNoteTagScript  -> MenuPanel / WorldNoteTag
/** C3.1: the quick waiter card's tip this high over the oldest waiting plate. */
const PLATE_CARD_Y = 0.55;
/** C3.1: the longest wait for the camera's fly to the ghost waiter (s). */
const QUICK_FLY_MAX_S = 2.2;
/** C3.1: STAFF closes this long after the hire that fixes the limit. */
const STAFF_CLOSE_DELAY = 0.3;
/** C6.2: how often a special waiting for its announcement re-checks (s). */
const SPECIAL_POLL_S = 0.5;
/** C6.2: how long the card waits for a WELCOME BACK still to decide (the
 *  band rides in it) before it shows on its own (s). */
const SPECIAL_OFFLINE_WAIT_S = 3.0;
/** C3.1: how often the readout's limit is sampled while STAFF / BUILD is open. */
const LIMIT_POLL_S = 0.25;
/** C3.1: the camera holds on the new waiter / table this long. */
const SHOW_HOLD_S = 2.5;
/** Half size of the rect around a press with no button under it (px). */
const PRESS_HALF = 40.0;
/** The readout widgets' hooks are re-checked this often (s). */
const HUD_HOOK_POLL = 0.5;

export class UiRoot extends CanvasLayer {
  static LAYER_BUBBLE = LAYER_BUBBLE;
  static LAYER_AD = LAYER_AD;
  static LAYER_QUICK = LAYER_QUICK;
  static COACH_MAX = COACH_MAX;
  static COACH_DELAY = COACH_DELAY;
  static COACH_RESOLVE_S = COACH_RESOLVE_S;
  static LAYER_PANELS = LAYER_PANELS;
  static LAYER_POPUP = LAYER_POPUP;
  static LAYER_QUIT = LAYER_QUIT;
  static VISIT_POLL_S = VISIT_POLL_S;
  static DOOR_WAIT_METHODS = DOOR_WAIT_METHODS;
  static DOOR_WAIT_PROPS = DOOR_WAIT_PROPS;
  static GHOST_POLL = GHOST_POLL;
  static ON_SCREEN_TOP = ON_SCREEN_TOP;
  static ON_SCREEN_BOTTOM = ON_SCREEN_BOTTOM;
  static ON_SCREEN_SIDE = ON_SCREEN_SIDE;
  static UPGRADE_IDS = UPGRADE_IDS;
  static INTERSTITIAL_DELAY = INTERSTITIAL_DELAY;
  static OFFLINE_POLL_S = OFFLINE_POLL_S;
  static CONSENT_MIN_CHAI = CONSENT_MIN_CHAI;
  static get Funnel() { return Funnel; }
  static get QuitPopupScript() { return QuitPopup; }
  // Daily gift (8 Dec): the GIFT card (no class_name, like QuitPopup).
  static get GiftPopupScript() { return GiftPopup; }
  // Year one, Stage 1 (17 Dec): the month card (goals / hisaab; no class_name).
  static get YearPopupScript() { return YearPopup; }
  // Year one, Stage 2 (17 Dec): the TEAM card (staff moments, hearts).
  static get TeamPopupScript() { return TeamPopup; }
  static get HotelPopupScript() { return HotelPopup; }
  static get IzzatPopupScript() { return IzzatPopup; }
  static get BranchPopupScript() { return BranchPopup; }
  static get ReviewPopupScript() { return ReviewPopup; }
  static get VisitCardScript() { return VisitCard; }
  static get VisitHudScript() { return VisitHud; }
  static get NeighboursScript() { return NeighboursPopup; }
  static get PromoPopupScript() { return PromoPopup; }
  static get EventPanelScript() { return EventPanel; }
  static get MenuPanelScript() { return MenuPanel; }
  static get WorldNoteTagScript() { return WorldNoteTag; }
  static PLATE_CARD_Y = PLATE_CARD_Y;
  static QUICK_FLY_MAX_S = QUICK_FLY_MAX_S;
  static STAFF_CLOSE_DELAY = STAFF_CLOSE_DELAY;
  static SPECIAL_POLL_S = SPECIAL_POLL_S;
  static SPECIAL_OFFLINE_WAIT_S = SPECIAL_OFFLINE_WAIT_S;
  static LIMIT_POLL_S = LIMIT_POLL_S;
  static SHOW_HOLD_S = SHOW_HOLD_S;
  static PRESS_HALF = PRESS_HALF;
  static HUD_HOOK_POLL = HUD_HOOK_POLL;

  hud = null;
  station_sheet = null;
  /** Round 2 step 2: every person (waiters, cashiers, cooks). */
  staff_panel = null;
  daftar = null;
  vip_popup = null;
  ad_bubble = null;
  /** "+ TABLE" over the next ghost table (was the "ADD TABLE" TableTag). */
  table_tag = null;
  /** "+ WAITER" over the ghost waiter (was the "WAITERS 1/3" RackTag). */
  waiter_tag = null;
  /** Old name of waiter_tag (MunshiNotes reads it). */
  rack_tag = null;
  build_tag = null;
  seats_pill = null;
  /** Dhaba growth step 3: the timer tag over a building site. */
  build_site_tag = null;
  /** The 2-tap card on a ghost (layer 13). */
  quick_buy = null;
  /** The old tutorial's waiter beat lets the ghost-waiter tag show before the
   *  tutorial is done (with "waiters" named in allowed_taps); ignored once the
   *  tutorial is done. */
  rack_tag_unlocked = false;
  offline_popup = null;
  settings_popup = null;
  phone_popup = null;
  // Daily gift (8 Dec): popup "gift", opened by the HUD's GIFT (open_gift()).
  gift_popup = null;
  // Year one: popup "year", opened by the HUD's month chip (open_year()) and
  // by MunshiNotes once the month's goals are met (open_year("hisaab")).
  year_popup = null;
  // Stage 2: popup "team", opened by the HUD's TEAM (open_team()) and by the
  // month card's DECIDE on the festival bonus (open_team("bonus")).
  team_popup = null;
  // Stage 5: popups "branch" (open_branch()) and "review" (open_review()).
  branch_popup = null;
  review_popup = null;
  menu_pop = null;
  /** "LEAVE THE DHABA?" (handle_back with nothing to close; layer LAYER_QUIT;
   *  scripts/v3/ui/quit_popup.gd). */
  quit_popup = null;
  /** Friend visits (docs/visits): the card a friend's link opens, on its own
   *  layer just under the quit question; like it, neither a panel nor a popup. */
  visit_card = null;
  /** Step 2: this scene shows a FRIEND's dhaba (Game.visiting() when it was
   *  built). Everything of the player's own UI is hidden and inert; visit_hud
   *  (banner, NAMASTE, BACK TO MY DHABA) is the only thing on screen. */
  visit_mode = false;
  visit_hud = null;
  /** Step 3: NEIGHBOURS, the dhabas visited before (opened from Settings). */
  neighbours_popup = null;
  _visit_poll_t = 0.0;
  /** Core and feel: the promotion carry-over popup ("promo") and the weekend
   *  baraat panel ("event"). */
  promo_popup = null;
  event_panel = null;
  menu_panel = null;
  /** World note tags: one per counter, then the gate tag. */
  note_tags = [];
  gate_tag = null;

  allowed_taps = ['*'];
  allowed_buttons = ['*'];
  lock_close = false;
  /** After a table is built (quick card or BUILD): close it and fly the camera
   *  to the new table so the J18 pop-in is seen (skipped while `lock_close`). */
  close_seating_on_add = true;

  /** "" or the open panel / popup name. */
  current_panel = '';
  current_popup = '';

  _panel_root = null;
  _bubble_layer = null;
  _quick_layer = null;
  _popup_layer = null;
  _popup_root = null;
  _popup_dim = null;
  _dim_tw = null;
  _world_connected = false;
  _queued_offline = false;
  _door_waiting_push = -1;
  _ad_layer = null;
  _ghost_t = 0.0;
  _ghost_waiter_on = false;
  // coach hand state (coach_hand)
  _coach_seq = 0;
  _coach_shown = false;
  _coach_control = null;
  _coach_panel = '';
  _coach_popup = '';
  /** Fallback use counts while Game has no counter() (a session only). */
  _coach_local = {};
  /** An upgrade / hire was bought in the open panel (the "upgrade" interstitial). */
  _bought_in_panel = false;
  /** The 3D world is switched off under a full-screen panel (_sync_world_cover).
   *  True at first: the first _process writes disable_3d = false (W1-FIX-money). */
  _world_covered = true;
  /** C4.4: launch pop-ups counted here only while Game has no popup budget
   *  (before core and feel's game.gd). */
  _local_popups = 0;
  /** C4.4: WELCOME BACK waits for the screen to be free (polled). */
  _offline_waiting = false;
  _offline_poll_t = 0.0;
  /** C3.1: the readout's limit just before the last "waiter_hire" / "table"
   *  spend (Game.cash_spent fires before the purchase changes anything). */
  _limit_at_spend = {};
  /** C3.1: STAFF hire / BUILD table "closed and flew" used this session. */
  static _staff_close_used = false;
  static _table_close_used = false;
  /** C3.1: the readout's limit sampled while STAFF or BUILD is open (copied into
   *  _limit_at_spend when the purchase spends; read from the cache, never from
   *  inside Game.spend()). */
  _limit_seen = '';
  _limit_t = 0.0;
  /** C3.1: the quick waiter card waiting for the camera's fly (its sequence). */
  _quick_fly_seq = 0;
  _quick_flying = false;
  /** [anchor, kind] of the coach hand the next quick waiter card gets. */
  _quick_coach = [];
  /** upgrade_bought's source for the next quick waiter card (plan 2.8, C3.1):
   *  "chip" when the NEXT chip asked for it, else "world_card" (set on QuickBuy
   *  by name, rule 5). */
  _quick_source = 'world_card';
  /** C6.2: a special waits for its announcement (polled), and the one announced
   *  this session (its counter's tag). */
  _special_wait = false;
  _special_poll_t = 0.0;
  _special_wait_t = 0.0;
  static _special_tag_dish = '';
  /** The readout widgets (W2-HUD) whose signals are connected here. */
  _meter_hooked = null;
  _event_btn_hooked = null;
  _hud_hook_t = HUD_HOOK_POLL;
  /** last_press_rect(): the last press (canvas px), and the rect found for it. */
  _press_pos = new Vector2(0, 0);
  _press_seen = false;
  _press_id = 0;
  _press_rect = new Rect2();
  _press_rect_id = -1;
  /** A debug `--open` of BUILD / STATS refused by an open popup (WELCOME BACK
   *  at launch): opened when the popup closes (free play only). */
  _queued_daftar = '';

  constructor() {
    super();
    this.add_signals('panel_opened', 'panel_closed', 'button_pressed',
      // The coach hand (coach_hand) went away.
      'coach_cleared');
  }

  _ready() {
    this.layer = LAYER_PANELS;
    this._panel_root = new Control();
    this._panel_root.name = 'Panels';
    this._panel_root.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.add_child(this._panel_root);
    this._panel_root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    UiPattern.prewarm(this._panel_root);

    this.hud = new Hud();
    this.hud.name = 'Hud';
    this.add_child(this.hud);
    this.hud.gate = this.cb('can_press');
    this.hud.button_pressed.connect(this.cb('_on_hud_button'));

    this._bubble_layer = new CanvasLayer();
    this._bubble_layer.name = 'AdBubbleLayer';
    this._bubble_layer.layer = LAYER_BUBBLE;
    this.add_child(this._bubble_layer);
    // A4.2: the ad bubble above the HUD buttons and pills, below the panels.
    this._ad_layer = new CanvasLayer();
    this._ad_layer.name = 'AdLayer';
    this._ad_layer.layer = LAYER_AD;
    this.add_child(this._ad_layer);
    this.ad_bubble = new AdBubble();
    this.ad_bubble.name = 'AdBubble';
    this._ad_layer.add_child(this.ad_bubble);
    this.ad_bubble.tapped.connect(this.cb('_on_bubble_tapped'));
    this._ad_layer.add_child(new UiJuice());
    this.table_tag = new HireSlot();
    this.table_tag.kind = 'tables';
    this.table_tag.name = 'TableSlot';
    this.table_tag.allowed_fn = this.cb('_table_tag_allowed');
    this._bubble_layer.add_child(this.table_tag);
    this.table_tag.tapped.connect(this.cb('_on_table_tag_tapped'));
    this.build_tag = new BuildTag();
    this.build_tag.name = 'BuildTag';
    this.build_tag.allowed_fn = this.cb('_build_tag_allowed');
    this._bubble_layer.add_child(this.build_tag);
    this.build_tag.tapped.connect(this.cb('_on_build_tag_tapped'));
    this.seats_pill = new SeatsFullPill();
    this.seats_pill.name = 'SeatsFullPill';
    this.seats_pill.count_fn = this.cb('_seats_pill_count');
    this._bubble_layer.add_child(this.seats_pill);
    this.seats_pill.tapped.connect(this.cb('_on_seats_pill_tapped'));
    this.waiter_tag = new HireSlot();
    this.waiter_tag.kind = 'waiters';
    this.waiter_tag.name = 'WaiterSlot';
    this.waiter_tag.allowed_fn = this.cb('_waiter_tag_allowed');
    this._bubble_layer.add_child(this.waiter_tag);
    this.waiter_tag.tapped.connect(this.cb('_on_waiter_tag_tapped'));
    this.rack_tag = this.waiter_tag;
    this.build_site_tag = new BuildSiteTag();
    this.build_site_tag.name = 'BuildSiteTag';
    this.build_site_tag.ad_ready_fn = () => Ads.is_rewarded_ready('build_skip');
    this.build_site_tag.free_fn = () => Game.build_free_skip_ready();
    this._bubble_layer.add_child(this.build_site_tag);
    this.build_site_tag.tapped.connect(this.cb('_on_build_site_tapped'));
    this.hud.next_chip.tapped.connect(this.cb('_on_next_chip_tapped'));

    this._quick_layer = new CanvasLayer();
    this._quick_layer.name = 'QuickLayer';
    this._quick_layer.layer = LAYER_QUICK;
    this.add_child(this._quick_layer);
    this.quick_buy = new QuickBuy();
    this.quick_buy.name = 'QuickBuy';
    this.quick_buy.gate = this.cb('can_press');
    this._quick_layer.add_child(this.quick_buy);
    this.quick_buy.action.connect(this.cb('_on_quick_action'));
    this.quick_buy.link.connect(this.cb('_on_quick_link'));
    this.quick_buy.outside_tapped.connect(this.cb('_on_quick_outside'));
    this._quick_layer.add_child(new UiJuice());

    this.station_sheet = new StationSheet();
    this.station_sheet.name = 'StationSheet';
    this._panel_root.add_child(this.station_sheet);
    this.station_sheet.gate = this.cb('can_press');
    this.station_sheet.toast_fn = this.hud.cb('toast');
    this.station_sheet.outside_tapped.connect(this.cb('_on_sheet_outside'));
    this.station_sheet.close_pressed.connect(this.cb('_on_sheet_x'));
    this.station_sheet.action.connect(this.cb('_on_sheet_action'));

    this.staff_panel = new StaffPanel();
    this.staff_panel.name = 'StaffPanel';
    this._panel_root.add_child(this.staff_panel);
    this.staff_panel.gate = this.cb('can_press');
    this.staff_panel.close_pressed.connect(this.cb('_on_panel_x'));
    this.staff_panel.action.connect(this.cb('_on_staff_action'));
    this.staff_panel.tab_changed.connect(this.cb('_on_staff_tab'));

    this.daftar = new Daftar();
    this.daftar.name = 'Daftar';
    this._panel_root.add_child(this.daftar);
    this.daftar.gate = this.cb('can_press');
    this.daftar.close_pressed.connect(this.cb('_on_panel_x'));
    this.daftar.action.connect(this.cb('_on_daftar_action'));

    // C6.4: the weekend baraat panel (a full panel like STAFF).
    this.event_panel = new EventPanel();
    this.event_panel.name = 'EventPanel';
    this._panel_root.add_child(this.event_panel);
    this.event_panel.gate = this.cb('can_press');
    this.event_panel.hud = this.hud;
    this.event_panel.close_pressed.connect(this.cb('_on_panel_x'));
    this.event_panel.action.connect(this.cb('_relay'));
    this.menu_panel = new MenuPanel();
    this.menu_panel.name = 'MenuPanel';
    this._panel_root.add_child(this.menu_panel);
    this.menu_panel.gate = this.cb('can_press');
    this.menu_panel.close_pressed.connect(this.cb('_on_panel_x'));
    this.menu_panel.action.connect(this.cb('_on_menu_action'));

    this.add_child(new UiJuice());

    this._popup_layer = new CanvasLayer();
    this._popup_layer.name = 'Popups';
    this._popup_layer.layer = LAYER_POPUP;
    this.add_child(this._popup_layer);
    this._popup_root = new Control();
    this._popup_root.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._popup_layer.add_child(this._popup_root);
    this._popup_root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._popup_dim = new ColorRect();
    this._popup_dim.color = new Color(0, 0, 0, 0.0);
    this._popup_dim.mouse_filter = Control.MOUSE_FILTER_STOP;
    this._popup_dim.visible = false;
    this._popup_dim.gui_input.connect(this.cb('_on_dim_input'));
    this._popup_root.add_child(this._popup_dim);
    this._popup_dim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);

    this.vip_popup = new VipPopup();
    this.vip_popup.name = 'VipPopup';
    this._popup_root.add_child(this.vip_popup);
    this.vip_popup.gate = this.cb('can_press');
    this.vip_popup.hud = this.hud;
    this.vip_popup.close_pressed.connect(this.cb('_on_popup_x'));
    this.vip_popup.action.connect(this.cb('_on_vip_action'));

    this.offline_popup = new OfflinePopup();
    this.offline_popup.name = 'OfflinePopup';
    this._popup_root.add_child(this.offline_popup);
    this.offline_popup.hud = this.hud;
    this.offline_popup.closed.connect(this.cb('_on_offline_closed'));

    this.settings_popup = new SettingsPopup();
    this.settings_popup.name = 'SettingsPopup';
    this._popup_root.add_child(this.settings_popup);
    this.settings_popup.close_pressed.connect(this.cb('_on_popup_x'));
    this.settings_popup.neighbours_pressed.connect(this.cb('open_neighbours'));

    this.phone_popup = new PhonePopup();
    this.phone_popup.name = 'PhonePopup';
    this._popup_root.add_child(this.phone_popup);
    this.phone_popup.close_pressed.connect(this.cb('_on_popup_x'));

    this.gift_popup = new GiftPopup();
    this.gift_popup.name = 'GiftPopup';
    this._popup_root.add_child(this.gift_popup);
    this.gift_popup.hud = this.hud;
    this.gift_popup.close_pressed.connect(this.cb('_on_popup_x'));
    this.gift_popup.claimed.connect(this.cb('_on_gift_claimed'));

    this.year_popup = new YearPopup();
    this.year_popup.name = 'YearPopup';
    this._popup_root.add_child(this.year_popup);
    this.year_popup.close_pressed.connect(this.cb('_on_popup_x'));
    this.year_popup.started.connect(this.cb('_on_year_started'));
    this.year_popup.decide.connect(this.cb('_on_year_decide'));

    this.team_popup = new TeamPopup();
    this.team_popup.name = 'TeamPopup';
    this._popup_root.add_child(this.team_popup);
    this.team_popup.close_pressed.connect(this.cb('_on_popup_x'));
    this.team_popup.answered.connect(this.cb('_on_team_answered'));
    // Year one, Stage 4 (22 Dec): the HIGHWAY HOTEL and IZZAT cards.
    this.hotel_popup = new HotelPopup();
    this.hotel_popup.name = 'HotelPopup';
    this._popup_root.add_child(this.hotel_popup);
    this.hotel_popup.close_pressed.connect(this.cb('_on_popup_x'));
    this.hotel_popup.bought.connect((what) => this.button_pressed.emit('hotel_' + what));
    this.branch_popup = new BranchPopup();
    this.branch_popup.name = 'BranchPopup';
    this._popup_root.add_child(this.branch_popup);
    this.branch_popup.close_pressed.connect(this.cb('_on_popup_x'));
    this.review_popup = new ReviewPopup();
    this.review_popup.name = 'ReviewPopup';
    this._popup_root.add_child(this.review_popup);
    this.review_popup.close_pressed.connect(this.cb('_on_popup_x'));
    this.review_popup.keep_playing.connect(this.cb('_on_popup_x'));
    this.izzat_popup = new IzzatPopup();
    this.izzat_popup.name = 'IzzatPopup';
    this._popup_root.add_child(this.izzat_popup);
    this.izzat_popup.close_pressed.connect(this.cb('_on_popup_x'));
    this.izzat_popup.bought.connect((id) => this.button_pressed.emit('izzat_' + id));

    // C5.2 / C6.1 / C6.3: the promotion carry-over popup.
    this.promo_popup = new PromoPopup();
    this.promo_popup.name = 'PromoPopup';
    this._popup_root.add_child(this.promo_popup);
    this.promo_popup.gate = this.cb('can_press');
    this.promo_popup.close_pressed.connect(this.cb('_on_popup_x'));
    this.promo_popup.action.connect(this.cb('_on_promo_action'));
    this._popup_layer.add_child(new UiJuice());

    // Station menus §7.2: the NEW ON THE MENU pop, over everything, non-blocking.
    this.menu_pop = new MenuPop();
    this.menu_pop.name = 'MenuPop';
    this.menu_pop.sheet_top_fn = this.cb('sheet_top');
    this._popup_root.add_child(this.menu_pop);
    Game.menu_unlocked.connect(this.cb('_on_menu_unlocked'));

    // Android back with nothing to close: "LEAVE THE DHABA?", above
    // Munshi-ji's box (30) and the hand (32).
    const quit_layer = new CanvasLayer();
    quit_layer.name = 'QuitLayer';
    quit_layer.layer = LAYER_QUIT;
    this.add_child(quit_layer);
    this.quit_popup = new QuitPopup();
    this.quit_popup.name = 'QuitPopup';
    quit_layer.add_child(this.quit_popup);
    this.quit_popup.answered.connect(this.cb('_on_quit_answered'));
    quit_layer.add_child(new UiJuice());

    // Friend visits: the dhaba card, just under the quit question.
    const visit_layer = new CanvasLayer();
    visit_layer.name = 'VisitLayer';
    visit_layer.layer = LAYER_QUIT - 1;
    this.add_child(visit_layer);
    this.visit_card = new VisitCard();
    this.visit_card.name = 'VisitCard';
    visit_layer.add_child(this.visit_card);
    this.neighbours_popup = new NeighboursPopup();
    this.neighbours_popup.name = 'NeighboursPopup';
    visit_layer.add_child(this.neighbours_popup);
    if (Game.visiting()) {
      this.visit_mode = true;
      this.visit_hud = new VisitHud();
      this.visit_hud.name = 'VisitHud';
      visit_layer.add_child(this.visit_hud);
    }
    visit_layer.add_child(new UiJuice());

    // C3.5 / C6.2 / C2.7: the world note tags (below the panels, with the
    // other world tags).
    for (const sid of Game.station_ids()) {
      const nt = new WorldNoteTag();
      nt.mode = 'counter';
      nt.station_id = sid;
      nt.name = 'NoteTag_' + sid;
      nt.allowed_fn = this.cb('_note_tags_allowed');
      nt.special_fn = this.cb('_special_tag');
      nt.busy_fn = this.cb('_menu_pop_station');
      this._bubble_layer.add_child(nt);
      this.note_tags.append(nt);
    }
    this.gate_tag = new WorldNoteTag();
    this.gate_tag.mode = 'gate';
    this.gate_tag.name = 'GateTag';
    this.gate_tag.allowed_fn = this.cb('_note_tags_allowed');
    this._bubble_layer.add_child(this.gate_tag);

    Game.offline_earnings_ready.connect(this.cb('_on_offline_ready'));
    if (Refs.ui == null) {
      Refs.ui = this;
    }
    if (Refs.hud == null) {
      Refs.hud = this.hud;
    }
    this.button_pressed.connect(this.cb('_on_any_button_for_coach'));
    // Launch integration: purchase messages and interstitial call sites.
    this.button_pressed.connect(this.cb('_note_purchase'));
    this.panel_closed.connect(this.cb('_on_closed_for_interstitial'));
    const iap = UiKit.autoload('Iap');
    if (iap != null && iap.has_signal('purchase_result')) {
      iap.connect('purchase_result', this.cb('_on_purchase_result'));
    }
    const ads = UiKit.autoload('Ads');
    if (ads != null && ads.has_signal('interstitial_finished')) {
      ads.connect('interstitial_finished', this.cb('_on_interstitial_finished'));
    }
    // C7.2 / C7.4: money that arrives on its own (core and feel's Game signals,
    // connected by name).
    if (Game.has_signal('ad_pending_paid') && !Game.is_connected('ad_pending_paid', this.cb('_on_ad_pending_paid'))) {
      Game.connect('ad_pending_paid', this.cb('_on_ad_pending_paid'));
    }
    if (Game.has_signal('starter_paid') && !Game.is_connected('starter_paid', this.cb('_on_starter_paid'))) {
      Game.connect('starter_paid', this.cb('_on_starter_paid'));
    }
    // Core and feel (wave 1 merged): the limit before a hire / table (C3.1)
    // and the special's announcement (C6.2).
    Game.cash_spent.connect(this.cb('_on_cash_spent'));
    Game.special_changed.connect(this.cb('_on_special_changed'));
    // C6.4: the weekend window closing shuts the baraat panel.
    Game.event_changed.connect(this.cb('_on_event_window'));
    // No popup is open in a new UI (a scene reload after a promotion keeps Game).
    this._set_ad_hold(false);
    this.call_deferred('_try_connect_world');
    this.call_deferred('_check_pending_offline');
    // C6.2: after WELCOME BACK has decided (the band rides in it), else the card.
    this._queue_special_check();
    this.set_process(true);
    if (this.visit_mode) {
      this._enter_visit_mode();
    }
  }

  // ================================================================ gating
  can_press(id) {
    return this.allowed_buttons.has('*') || this.allowed_buttons.has(id); // lint-ok: dict-has
  }

  _tap_allowed(tap_id) {
    return this.allowed_taps.has('*') || this.allowed_taps.has(tap_id); // lint-ok: dict-has
  }

  /** The Director names this tap family on purpose (not just "*"). */
  _tap_named(tap_id) {
    return !this.allowed_taps.has('*') && this.allowed_taps.has(tap_id); // lint-ok: dict-has
  }

  /** Convenience for the tutorial: [] blocks all, ["*"] allows all. */
  set_allowed_taps(ids) {
    this.allowed_taps.clear();
    for (const v of ids) {
      this.allowed_taps.append(str(v));
    }
  }

  set_allowed_buttons(ids) {
    this.allowed_buttons.clear();
    for (const v of ids) {
      this.allowed_buttons.append(str(v));
    }
  }

  // ================================================================ panels
  open_station(id) {
    // Core and feel: main3's --open=<name> sends unknown names here; "event"
    // and "promo:<kind>" are panels / popups, not counters.
    if (id === 'event') {
      this.open_event();
      return;
    }
    if (id.begins_with('promo:')) {
      this.open_promo(id.substr(6));
      return;
    }
    if (this.current_popup !== '' || !Game.is_built(id)) {
      return;
    }
    const pname = 'station:' + id;
    if (this.current_panel === pname) {
      return;
    }
    if (this.current_panel !== '') {
      this._close_panel(false);
    }
    this.station_sheet.open(id);
    this.hud.set_mode('sheet');
    this._cam_call('panel_focus', [this._station_focus(id)]);
    this.current_panel = pname;
    Sfx.play('tap', 0.02);
    this.panel_opened.emit(pname);
  }

  /** STAFF on `tab` ("waiters", "cashiers", "cooks"; "" = the tab that needs
   *  it most). opts.highlight "hire": the HIRE card gets a small punch. */
  open_staff(tab = '', opts = {}) {
    if (this.current_popup !== '') {
      return;
    }
    const t = StaffPanel.ROLES.has(tab) ? tab : this.default_staff_tab();
    if (this.current_panel.begins_with('staff:')) {
      this.staff_panel.select_tab(t);
      return;
    }
    if (this.current_panel !== '') {
      this._close_panel(true);
    }
    this.staff_panel.open_tab(t, opts);
    this.hud.set_mode('panel');
    this.current_panel = 'staff:' + t;
    this._sample_limit();
    Sfx.play('tap', 0.02);
    this.panel_opened.emit(this.current_panel);
  }

  /** The tab STAFF opens on by itself (Game.staff_tab(): the badge's tab, the
   *  best hire's role, the limiting stage's role, else WAITERS). */
  default_staff_tab() {
    return StaffRows.default_tab();
  }

  /** Wrappers kept for the Director, the autopilot and probes. */
  open_galla() {
    this.open_staff('cashiers');
  }

  open_waiters() {
    this.open_staff('waiters');
  }

  /** The SEATING panel is retired: tables are built from the ghost table's
   *  card or BUILD › TABLES (open_tables). */
  open_seating() {
    this.open_tables('seating');
  }

  /** The ghost table's 2-tap card when the ghost is on screen, else BUILD with
   *  the TABLES row highlighted. Returns "quick", "daftar" or "". */
  open_tables(source = '') {
    if (this.current_popup !== '') {
      return '';
    }
    if (this._ghost_table_on_screen()) {
      this.open_quick('tables');
      return 'quick';
    }
    this.open_daftar('build');
    this.daftar.focus_tables();
    if (source !== '') {
      Analytics.event('tables_open', { source: source });
    }
    return 'daftar';
  }

  /** The 2-tap card on a ghost: "waiters" (the ghost waiter) or "tables" (the
   *  next ghost table). Core and feel C3.1: the waiter card sits by the oldest
   *  waiting plate when that is on screen, else at the ghost waiter, and the
   *  camera flies to the ghost first when neither is on screen.
   *  `source` "tap" / "tag" (the player tapped the ghost or its tag: never a
   *  camera fly) or anything else ("open", "chip", "fix"). */
  open_quick(kind, source = 'open') {
    if (this.current_popup !== '') {
      return;
    }
    if (kind !== 'tables') {
      this._open_quick_waiters(source);
      return;
    }
    const n = UiKit.gint('table_count', [], 0);
    if (n >= UiKit.gint('table_max', [], 0) || !TableTag.has_table_point(n)) {
      return;
    }
    if (this.current_panel !== '') {
      this._close_panel(true);
    }
    this.quick_buy.set('source', 'world_card');
    this.quick_buy.open_for('tables', TableTag.table_point(n).add(new Vector3(0.0, HireSlot.TABLE_TAG_Y, 0.0)), n);
    this.current_panel = 'quick:' + kind;
    Sfx.play('pop', 0.02);
    this.panel_opened.emit(this.current_panel);
  }

  /** C3.1: the quick waiter card. `source` "tap" / "tag" (the player tapped the
   *  ghost or its tag, so the ghost is on screen: never a fly) or anything else.
   *  `coach` / `coach_kind`: a coach hand for the card's HIRE once it shows
   *  (after a camera fly too). An open counter sheet closes first and its view
   *  comes back, so the on-screen tests see the view the card will sit in. */
  async _open_quick_waiters(source, coach = '', coach_kind = '') {
    if (this.current_popup !== '') {
      return;
    }
    if (!StaffRows.can_hire('waiters')) {
      this.open_staff('waiters');
      return;
    }
    this._quick_fly_seq += 1;
    const seq = this._quick_fly_seq;
    this._quick_flying = false;
    this._quick_coach = coach !== '' ? [coach, coach_kind] : [];
    this._quick_source = source === 'chip' ? 'chip' : 'world_card';
    if (this.current_panel.begins_with('station:')) {
      this._close_panel(true);
      await this._camera_settled(seq, QUICK_FLY_MAX_S);
      if (!is_instance_valid(this)) return;
      if (seq !== this._quick_fly_seq || this.current_panel !== '' || this.current_popup !== '' || this._quit_open()) {
        return;
      }
    }
    const i = StaffRows.count('waiters');
    const ghost = Layout3.waiter_home(i).add(new Vector3(0.0, HireSlot.WAITER_TAG_Y, 0.0));
    const plate = this._oldest_plate();
    if (plate.is_finite() && this._point_on_screen(plate.add(new Vector3(0.0, PLATE_CARD_Y, 0.0)))) {
      print('[ui] quick waiters: near plates');
      this._show_quick_waiters(plate.add(new Vector3(0.0, PLATE_CARD_Y, 0.0)), i);
      return;
    }
    if (source === 'tap' || source === 'tag' || this._point_on_screen(ghost) || Refs.camera == null) {
      print('[ui] quick waiters: on screen');
      this._show_quick_waiters(ghost, i);
      return;
    }
    print('[ui] quick waiters: flew to ghost');
    if (this.current_panel !== '') {
      this._close_panel(false);
    }
    this._fly_then_quick(seq, ghost, i);
  }

  _show_quick_waiters(at, i) {
    if (this.current_panel !== '') {
      this._close_panel(true);
    }
    this.quick_buy.set('source', this._quick_source);
    this.quick_buy.open_for('waiters', at, i);
    this.current_panel = 'quick:waiters';
    Sfx.play('pop', 0.02);
    this.panel_opened.emit(this.current_panel);
    if (!this._quick_coach.is_empty()) {
      const c = this._quick_coach;
      this._quick_coach = [];
      this.coach_hand(str(c[0]), { kind: str(c[1]) !== '' ? str(c[1]) : str(c[0]) });
    }
  }

  /** Flies the camera to the ghost waiter, then opens his card there (unless
   *  something else opened meanwhile, Android back asked to quit, or a newer
   *  request replaced this one). */
  async _fly_then_quick(seq, ghost, i) {
    this._quick_flying = true;
    this._cam_call('fly_to', [new Vector3(ghost.x, 0.0, ghost.z), -1.0]);
    await this._camera_settled(seq, QUICK_FLY_MAX_S);
    if (!is_instance_valid(this)) return;
    if (seq !== this._quick_fly_seq) {
      return;
    }
    this._quick_flying = false;
    if (this.current_panel !== '' || this.current_popup !== '' || this._quit_open()) {
      return;
    }
    this._show_quick_waiters(ghost, i);
  }

  /** W2-FIX-ui: the quit question ("LEAVE THE DHABA?") is up. A back press
   *  during a deferred quick card open (camera fly, sheet close) cancels the
   *  card: it is neither a panel nor a popup, so the guards ask for it. */
  _quit_open() {
    return this.quit_popup != null && this.quit_popup.is_open();
  }

  /** Waits (at most `max_s`) until the camera stops moving, or a newer quick
   *  card request replaces `seq`. */
  async _camera_settled(seq, max_s) {
    const cam = Refs.camera;
    let left = max_s;
    await this.get_tree().process_frame.wait();
    if (!is_instance_valid(this)) return;
    while (left > 0.0 && seq === this._quick_fly_seq) {
      if (cam == null || !is_instance_valid(cam) || !cam.has_method('is_busy') || !bool(cam.call('is_busy'))) {
        return;
      }
      await this.get_tree().process_frame.wait();
      if (!is_instance_valid(this)) return;
      left -= this.get_process_delta_time();
    }
  }

  /** Sim.oldest_waiting_plate() (Vector3.INF when none or no Sim). */
  _oldest_plate() {
    const sv = Refs.sim;
    if (!is_instance_valid(sv) || !sv.has_method('oldest_waiting_plate')) {
      return Vector3.INF;
    }
    const p = sv.call('oldest_waiting_plate');
    return p instanceof Vector3 ? p : Vector3.INF;
  }

  /** A world point projects inside the screen margins (a card above it fits). */
  _point_on_screen(p) {
    const cam = this.get_viewport().get_camera_3d();
    if (cam == null || !p.is_finite() || cam.is_position_behind(p)) {
      return false;
    }
    const sp = cam.unproject_position(p);
    const vs = this.get_viewport().get_visible_rect().size;
    return sp.x > ON_SCREEN_SIDE && sp.x < vs.x - ON_SCREEN_SIDE && sp.y > ON_SCREEN_TOP
        && sp.y < vs.y - ON_SCREEN_BOTTOM;
  }

  /** BUILD (tab "build") or STATS ("hisaab"). Refused while a popup is open;
   *  in free play the request then waits for that popup to close (a debug
   *  --open=build at launch under WELCOME BACK; real taps never get here with a
   *  popup up), and debug builds print the BUILD rows it will show. */
  open_daftar(tab = 'build') {
    if (this.current_popup !== '') {
      if (Game.is_tutorial_done() && !this._tutorial_active()) {
        this._queued_daftar = tab;
        if (tab === 'build' && OS.is_debug_build()) {
          print(fmt('[ui] build rows: %s (opens after the %s popup)', this.daftar.build_rows_line(), this.current_popup));
        }
      }
      return;
    }
    if (this.current_panel === 'daftar') {
      this.daftar.select_tab(tab);
      return;
    }
    if (this.current_panel !== '') {
      this._close_panel(true);
    }
    this.daftar.open(tab);
    this.hud.set_mode('panel');
    this.current_panel = 'daftar';
    this._sample_limit();
    Sfx.play('tap', 0.02);
    this.panel_opened.emit('daftar');
  }

  /** C5.2 / C6.1 / C6.3: the carry-over popup of a promotion, kind
   *  "renovation" or "move" (target: the location id; "" = the next highway).
   *  Opens over BUILD when it is open (popup "promo"). */
  open_promo(kind, target = '') {
    if (this.current_popup !== '') {
      return;
    }
    const k = kind === 'move' ? 'move' : 'renovation';
    let tgt = target;
    if (k === 'move' && tgt === '') {
      tgt = Daftar.move_target();
    }
    if (k === 'move' && tgt === '') {
      return;
    }
    this.promo_popup.open(k, tgt);
    this._show_popup('promo');
    print(fmt('[ui] promo popup %s ready=%s', k, str(this.promo_popup.unlocked_now)));
    Analytics.event('renovation_preview', { kind: k, ready: this.promo_popup.unlocked_now });
  }

  /** C6.4: the weekend baraat panel (full panel "event").
   *  5 Nov: MENU (every counter's dish upgrades) as panel "menu". */
  open_menu() {
    if (this.current_popup !== '' || this.current_panel === 'menu') {
      return;
    }
    if (this.current_panel !== '') {
      this._close_panel(true);
    }
    this.menu_panel.open();
    this.hud.set_mode('panel');
    this.current_panel = 'menu';
    Sfx.play('tap', 0.02);
    this.panel_opened.emit('menu');
    Analytics.event('menu_open', {});
  }

  /** MENU's actions: a level bought (relayed as button_pressed), or MORE ›:
   *  MENU closes and that counter's sheet opens. */
  _on_menu_action(id) {
    if (id.begins_with('menu_open_')) {
      const st = id.substr(10);
      this._close_panel(false);
      this.open_station(st);
    }
    this.button_pressed.emit(id);
  }

  open_event() {
    if (this.current_popup !== '') {
      return;
    }
    if (this.current_panel === 'event') {
      return;
    }
    if (this.current_panel !== '') {
      this._close_panel(true);
    }
    this.event_panel.open();
    this.hud.set_mode('panel');
    this.current_panel = 'event';
    Sfx.play('tap', 0.02);
    this.panel_opened.emit('event');
  }

  /** C6.4: the weekend window closed while the baraat panel was open (the event
   *  module's close emits event_changed once event_active() is false): close
   *  the panel, so it never shows an empty event with a fresh "Ends in". */
  _on_event_window() {
    if (this.current_panel === 'event' && !Game.event_active()) {
      print('[ui] event panel closed: the weekend window ended');
      this._close_panel(true);
    }
  }

  /** reward <= 0 uses the current wall-ad reward. free_only (D7): true = the
   *  FREE BONUS variant (no offer), false = the full VIP offer, null = the
   *  variant Game.offer_variant() gives (C7.4: "free" in session 1, in the
   *  tutorial, after any purchase and once an offer was shown this session;
   *  else the STARTER PACK once ever, then VIP once a session). */
  open_vip(reward = -1.0, free_only = null) {
    if (this.current_popup !== '') {
      return;
    }
    const variant = free_only == null ? this.offer_variant() : (bool(free_only) ? 'free' : 'vip');
    this.vip_popup.open(reward > 0.0 ? reward : Game.ad_bubble_reward(), variant);
    if (variant !== 'free') {
      // The offer at most once per session (Round 2; C7.4: one offer).
      if (Game.has_method('mark_offer_shown')) {
        Game.call('mark_offer_shown', variant);
      } else if (variant === 'vip') {
        Game.mark_vip_offer_shown();
      }
    }
    // C7.2: the bubble is never hidden under this popup (FREE consumes it).
    this._set_ad_hold(true);
    this._show_popup('vip');
    // Soft launch analytics: offers seen (the funnel's first step per placement).
    Analytics.event('ad_offer_shown', { placement: 'wall_ad', variant: variant });
    if (variant === 'vip' && !Game.vip) {
      Analytics.event('iap_offer_shown', { id: 'vip_x2', source: 'wall_ad' });
    } else if (variant === 'starter') {
      Analytics.event('iap_offer_shown', { id: Iap.STARTER, source: 'wall_ad' });
    }
  }

  /** C7.4: "free" | "starter" | "vip" for the next bubble tap (Game's offer rule;
   *  before core and feel's game.gd, the 0.3.7 VIP rule). */
  offer_variant() {
    if (Game.has_method('offer_variant')) {
      const v = str(Game.call('offer_variant'));
      if (['free', 'starter', 'vip'].has(v)) {
        return v;
      }
    }
    return Game.vip_offer_visible() ? 'vip' : 'free';
  }

  /** Story: Simran's chat (reads every message). */
  open_phone() {
    if (this.current_popup !== '') {
      return;
    }
    const unread = Game.phone_unread();
    this.phone_popup.open();
    this._show_popup('phone');
    this.hud.refresh_phone();
    Analytics.event('phone_open', { unread: unread, visits: Game.story_visits() });
  }

  /** Daily gift (8 Dec): the 7-day GIFT card. */
  open_gift() {
    if (this.current_popup !== '') {
      return;
    }
    this.gift_popup.open();
    this._show_popup('gift');
  }

  _on_gift_claimed(_amount) {
    this.button_pressed.emit('gift_claim');
  }

  /** Year one: the month card, "goals" (the HUD chip; the hisaab once the
   *  month is done) or "hisaab". False when another popup is open. */
  open_year(mode = '') {
    if (this.current_popup !== '') {
      return false;
    }
    // Stage 5: past March the chip is MY JOURNEY, the year review.
    if (Game.year_over()) {
      return this.open_review();
    }
    let m = mode;
    if (m === '') {
      m = bool(dget(Game.year_state(), 'done', false)) ? 'hisaab' : 'goals';
    }
    this.year_popup.open(m);
    this._show_popup('year');
    return true;
  }

  /** Year one: START <MONTH> closed the books; the card goes and the next
   *  month's line follows from MunshiNotes. */
  _on_year_started(month) {
    this._hide_popup();
    this.button_pressed.emit(fmt('year_start_%d', month));
  }

  /** Stage 2: the month card's DECIDE (the festival bonus) swaps it for the
   *  TEAM card's bonus. */
  _on_year_decide(kind) {
    this._hide_popup();
    // Stage 4: HOTEL on a hotel / rooms goal, IZZAT on the card's header.
    if (kind === 'hotel' || kind === 'rooms') {
      this.call_deferred('open_hotel');
    } else if (kind === 'izzat') {
      this.call_deferred('open_izzat');
    } else if (kind === 'branch') {
      this.call_deferred('open_branch');
    } else if (kind === 'moved') {
      // Stage 5: MOVE opens BUILD at the next highway's row.
      this.call_deferred('_open_move_row');
    } else {
      this.call_deferred('open_team', kind === 'bonus' ? 'bonus' : 'team');
    }
  }

  /** Stage 4: the HIGHWAY HOTEL card (also a tap on the hotel in the world). */
  open_hotel() {
    if (this.current_popup !== '') {
      return false;
    }
    this.hotel_popup.open();
    this._show_popup('hotel');
    return true;
  }

  /** Stage 5: BUILD at the next highway's row (the month card's MOVE). */
  _open_move_row() {
    this.open_daftar('build');
    this.daftar.focus_row('move');
  }

  /** Stage 5: the old dhaba's card (the branch Pinky runs). */
  open_branch() {
    if (this.current_popup !== '') {
      return false;
    }
    this.branch_popup.open();
    this._show_popup('branch');
    return true;
  }

  /** Stage 5: the year review, MY JOURNEY. */
  open_review() {
    if (this.current_popup !== '') {
      return false;
    }
    this.review_popup.open();
    this._show_popup('review');
    if (Game.year_review_due()) {
      Game.year_review_seen();
    }
    return true;
  }

  /** Stage 4: the IZZAT card. */
  open_izzat() {
    if (this.current_popup !== '') {
      return false;
    }
    this.izzat_popup.open();
    this._show_popup('izzat');
    return true;
  }

  /** Stage 2: the TEAM card; "bonus" shows the month's festival bonus first. */
  open_team(mode = 'team') {
    if (this.current_popup !== '') {
      return false;
    }
    this.team_popup.open(mode);
    this._show_popup('team');
    return true;
  }

  _on_team_answered(kind, option) {
    this.button_pressed.emit(fmt('team_%s_%s', kind, option));
  }

  open_settings() {
    if (this.current_popup !== '') {
      return;
    }
    this.settings_popup.open();
    this._show_popup('settings');
    Analytics.event('settings_open', { remove_ads_offer: !Game.remove_ads });
  }

  open_offline(amount, seconds) {
    if (amount <= 0.0) {
      return;
    }
    if (this.current_popup === 'offline') {
      // Already showing: Game's amount is cumulative, just refresh it.
      if (!this.offline_popup.is_busy()) {
        this.offline_popup.open(amount, seconds);
      }
      return;
    }
    if (this.current_popup !== '') {
      this._queued_offline = true;
      return;
    }
    // C6.2: a special waiting for its announcement rides in as the band.
    const sp = this._special_due();
    this.offline_popup.set_special(sp !== '' ? this._special_dish_text(sp) : '');
    this.offline_popup.open(amount, seconds);
    this._show_popup('offline');
    if (sp !== '') {
      this._announce_special(sp, 'welcome back');
    }
    // Soft launch analytics: the WELCOME BACK popup (an offline return that
    // pays; under offline.min_away nothing shows and nothing is sent here).
    // C7.2: x2 is offered only while its ad is ready; `x2` here is the state
    // at the open. OfflinePopup sends ad_offer_shown {offline_double} itself
    // the first time x2 shows (often a few seconds later on a cold launch).
    const x2 = this.offline_popup.double_button.visible;
    Analytics.event('offline_return', { away_min: int(seconds / 60.0), amount: amount, x2: x2 });
  }

  /** Closes popups and panels (the tutorial uses it to reset the screen). */
  close_all() {
    if (this.current_popup !== '') {
      this._hide_popup();
    }
    if (this.current_panel !== '') {
      this._close_panel(true);
    }
  }

  /** A panel or popup is open, or the analytics consent card (C4.4). */
  is_any_open() {
    return this.current_panel !== '' || this.current_popup !== '' || Analytics.is_card_open();
  }

  /** Audit fix (7 Nov): why a construction finished by the clock must wait
   *  before Game reloads the scene ("" = it may finish): a pop-up, the consent
   *  card, the quit question, a Rani line or a reward burst. Panels do not hold
   *  it (closing them loses nothing). */
  build_finish_blocked() {
    if (this.current_popup !== '') {
      return 'popup ' + this.current_popup;
    }
    if (Analytics.is_card_open()) {
      return 'card';
    }
    if (is_instance_valid(this.quit_popup) && this.quit_popup.has_method('is_open') && bool(this.quit_popup.call('is_open'))) {
      return 'quit question';
    }
    const dlg = Refs.dialogue;
    if (dlg != null && is_instance_valid(dlg) && dlg.has_method('is_open') && bool(dlg.call('is_open'))) {
      return 'dialogue';
    }
    if (Fx.reward_playing()) {
      return 'reward';
    }
    return '';
  }

  // ================================================================ C4.4 launch pop-up budget
  /** kinds "consent" | "offline" | "eco_note": true when that launch pop-up may
   *  open now: none shown yet this launch (Game.popup_budget_used() < 1),
   *  nothing open (panel, popup, dialogue, reward burst, consent card, the quit
   *  question); "consent" also needs chai Lv 10+ and the tutorial done, or its
   *  calm free step after the seats beat (tutorial.seats_done and the Director
   *  in step "free"); "offline" and "eco_note" need the tutorial done. */
  can_interrupt(kind) {
    return this.interrupt_block_reason(kind) === '';
  }

  /** Why `kind` may not open now ("" = it may): "tutorial" (or "level" for the
   *  consent card under chai Lv 10), "budget" (another launch pop-up showed this
   *  launch, or, for "offline" / "eco_note", the consent card still wants this
   *  launch's pop-up: lead decision 6(c)), "open" (something is on screen). */
  interrupt_block_reason(kind) {
    if (this.visit_mode) {
      return 'visit';   // nothing interrupts a visit (the consent card, launch pop-ups)
    }
    if (kind === 'consent') {
      if (Game.station_level('chai') < CONSENT_MIN_CHAI) {
        return 'level';
      }
      if (!Game.is_tutorial_done() && !this._tutorial_calm_free()) {
        return 'tutorial';
      }
    } else if (!Game.is_tutorial_done()) {
      return 'tutorial';
    } else if (this._consent_card_first()) {
      // Lead decision 6(c): the consent card owns this launch's pop-up;
      // WELCOME BACK is paid silently with its toast.
      return 'budget';
    }
    if (this._popup_budget_used() >= 1) {
      return 'budget';
    }
    if (this._screen_busy(kind !== 'consent')) {
      return 'open';
    }
    return '';
  }

  /** Lead decision 6(c): analytics consent is still unknown on a launch past
   *  the tutorial and the card may open here (chai Lv 10+), so WELCOME BACK and
   *  the eco note give way to it. */
  _consent_card_first() {
    if (Game.station_level('chai') < CONSENT_MIN_CHAI) {
      return false;
    }
    return Analytics.has_method('card_pending') && bool(Analytics.call('card_pending'));
  }

  /** A launch pop-up of `kind` opened: Game counts it (the budget) and the
   *  funnel gets launch_popup {kind}. */
  note_interrupt(kind) {
    if (Game.has_method('note_popup')) {
      Game.call('note_popup', kind);
    } else {
      this._local_popups += 1;
      print(fmt('[ui] launch popup %s (local count)', kind));
    }
    Analytics.event('launch_popup', { kind: kind });
  }

  _popup_budget_used() {
    if (Game.has_method('popup_budget_used')) {
      return int(Game.call('popup_budget_used'));
    }
    return this._local_popups;
  }

  /** Anything on screen a launch pop-up must not cover: a panel, a popup, the
   *  quit question, Munshi-ji's box, a reward burst, the consent card. */
  _screen_busy(count_card = true) {
    if (this.current_panel !== '' || this.current_popup !== '') {
      return true;
    }
    if (this.visit_card != null && this.visit_card.is_open()) {
      return true;
    }
    if (this.neighbours_popup != null && this.neighbours_popup.is_open()) {
      return true;
    }
    if (this.quit_popup != null && this.quit_popup.is_open()) {
      return true;
    }
    if (count_card && Analytics.is_card_open()) {
      return true;
    }
    const dlg = Refs.dialogue;
    if (dlg != null && is_instance_valid(dlg) && dlg.has_method('is_open')
        && bool(dlg.call('is_open'))) {
      return true;
    }
    const fx = UiKit.autoload('Fx');
    if (fx != null && fx.has_method('reward_playing') && bool(fx.call('reward_playing'))) {
      return true;
    }
    return false;
  }

  /** The tutorial's calm free step after the seats beat (~1:50): the consent
   *  card's place in the first session. */
  _tutorial_calm_free() {
    if (!bool(Game.tutorial_get('seats_done', false))) {
      return false;
    }
    const d = Refs.director;
    if (d == null || !is_instance_valid(d) || !d.has_method('current_step')) {
      return false;
    }
    return str(d.call('current_step')) === 'free';
  }

  /** C7.2: Game holds the wall-ad bubble while the FREE / VIP popup is open. */
  _set_ad_hold(on) {
    if (Game.has_method('set_ad_hold')) {
      Game.call('set_ad_hold', on);
    }
  }

  /** Top of the open station sheet's frame (canvas px); INF while it is closed. */
  sheet_top() {
    if (this.station_sheet != null && this.station_sheet.visible) {
      return this.station_sheet.sheet_top();
    }
    return INF;
  }

  _on_menu_unlocked(station_id, dish_id) {
    if (this.menu_pop != null) {
      this.menu_pop.show_unlock(station_id, dish_id);
    }
  }

  /** Step 3: NEIGHBOURS (Settings). Settings closes first; the list is on the
   *  visit layer, above everything but the quit question. */
  open_neighbours() {
    if (this.visit_mode || this.neighbours_popup == null || !Game.visits_enabled()) {
      return;
    }
    if (this.current_popup !== '') {
      this._on_popup_x();
    }
    this.neighbours_popup.open();
  }

  /** Step 2 (docs/visits): the scene shows a friend's dhaba. The player's own
   *  HUD, pills, world tags, ad bubble, quick cards, panels and popups are
   *  hidden (each CanvasLayer on its own: a hidden parent does not hide a
   *  child layer) and no button or world tap is allowed. The toast layer stays. */
  _enter_visit_mode() {
    this.hud.visible = false;
    this.hud._pill_layer.visible = false;
    for (const l of [this._bubble_layer, this._ad_layer, this._quick_layer, this._popup_layer]) {
      if (l != null) {
        l.visible = false;
      }
    }
    this._panel_root.visible = false;
    this.allowed_buttons = [];
    this.allowed_taps = [];
    this.lock_close = true;
    print('[ui] visit mode: own UI hidden');
  }

  /** Friend visits: a link that opened the game becomes a card once free play
   *  is on and nothing else covers the screen; a waiting card opens. */
  // Back from a visit: one toast with what it brought (the Namaste tip and
  // the takings for the time away). Static so tests read the same text.
  static visit_return_text(r) {
    const total = float(dget(r, 'tip', 0.0)) + float(dget(r, 'away', 0.0));
    if (total <= 0.0) {
      return '';
    }
    return fmt('Back home! +₹%s from your visit', Fmt.money(total));
  }

  _say_visit_return() {
    const text = this.constructor.visit_return_text(Game.take_visit_return());
    if (text !== '' && this.hud != null) {
      this.hud.toast(text);
    }
  }

  _poll_visit_card() {
    if (this.visit_mode || this.visit_card == null || this.visit_card.is_open() || !Game.visits_enabled()) {
      return;
    }
    this._say_visit_return();
    if (!Game.is_tutorial_done() || this._screen_busy()) {
      return;
    }
    const link = Game.visit_take_pending_link();
    if (link !== '') {
      Game.visit_open_link(link);
    }
    if (str(dget(Game.visit_card(), 'state', '')) !== '') {
      this.visit_card.open();
    }
  }

  /** Android back (soft launch FLOW track): closes the top thing, else asks to
   *  quit; nothing else. Order: the quit question itself (= STAY), a popup
   *  (WELCOME BACK collects without the ad), a panel / sheet / 2-tap card;
   *  with nothing to close, or one the tutorial keeps open (lock_close), the
   *  "LEAVE THE DHABA?" question. Back while a rewarded ad is being fetched
   *  for the VIP / FREE CASH popup waits for it. Always true: Main3's own
   *  top-level fallback (press back twice) is no longer reached. */
  handle_back() {
    if (this.quit_popup != null && this.quit_popup.is_open()) {
      this.quit_popup.answer(false);
      return true;
    }
    if (this.visit_card != null && this.visit_card.is_open()) {
      this.visit_card.close();
      return true;
    }
    if (this.neighbours_popup != null && this.neighbours_popup.is_open()) {
      this.neighbours_popup.close();
      return true;
    }
    if (this.visit_mode) {
      // Back in a friend's dhaba = go home (never the quit question: leaving
      // the game from here is still safe, the save on disk is the player's own).
      this.visit_hud.leave();
      return true;
    }
    if (this.current_popup !== '' && !this.lock_close) {
      if (this.current_popup === 'vip' && this.vip_popup.is_busy()) {
        return true;
      }
      if (this.current_popup === 'offline') {
        this.offline_popup.collect_plain();
      } else {
        this._hide_popup();
      }
      return true;
    }
    if (this.current_panel !== '' && !this.lock_close) {
      this._close_panel(true);
      return true;
    }
    this.ask_quit();
    return true;
  }

  /** "LEAVE THE DHABA?" (Android back with nothing to close). */
  ask_quit() {
    if (this.quit_popup == null || this.quit_popup.is_open()) {
      return;
    }
    this.quit_popup.open();
    Analytics.event('quit_prompt', { choice: 'shown', tutorial_done: Game.is_tutorial_done() });
  }

  /** LEAVE: the same session_end Main3 sends for a back quit, a save, quit. */
  _on_quit_answered(leave) {
    Analytics.event('quit_prompt', { choice: leave ? 'leave' : 'stay', tutorial_done: Game.is_tutorial_done() });
    if (!leave) {
      return;
    }
    Analytics.event('session_end', { reason: 'back', app_sec: int(float(Time.get_ticks_msec()) / 1000.0),
      tutorial_done: Game.is_tutorial_done() });
    Game.save_game();
    this.get_tree().quit();
  }

  _close_panel(restore_cam) {
    const pname = this.current_panel;
    if (pname === '') {
      return;
    }
    this.current_panel = '';
    if (pname.begins_with('station:')) {
      this.station_sheet.close();
      if (restore_cam) {
        this._cam_call('panel_restore', []);
      }
    } else if (pname.begins_with('staff:')) {
      this.staff_panel.close();
    } else if (pname.begins_with('quick:')) {
      this.quick_buy.close();
    } else if (pname === 'daftar') {
      this.daftar.close();
    } else if (pname === 'event') {
      this.event_panel.close();
    } else if (pname === 'menu') {
      this.menu_panel.close();
    }
    this.hud.set_mode('gameplay');
    this.panel_closed.emit(pname);
  }

  _show_popup(pname) {
    this.current_popup = pname;
    this._popup_dim.visible = true;
    if (this._dim_tw != null && this._dim_tw.is_valid()) {
      this._dim_tw.kill();
    }
    this._dim_tw = this.create_tween();
    this._dim_tw.tween_property(this._popup_dim, 'color:a', 0.5, 0.15);
    Sfx.play('pop', 0.02);
    this.panel_opened.emit(pname);
  }

  _hide_popup() {
    const pname = this.current_popup;
    if (pname === '') {
      return;
    }
    this.current_popup = '';
    switch (pname) {
      case 'vip':
        this.vip_popup.close();
        this._set_ad_hold(false);
        break;
      case 'offline':
        this.offline_popup.close();
        break;
      case 'settings':
        this.settings_popup.close();
        break;
      case 'phone':
        this.phone_popup.close();
        this.hud.refresh_phone();
        break;
      case 'gift':
        this.gift_popup.close();
        break;
      case 'year':
        this.year_popup.close();
        break;
      case 'team':
        this.team_popup.close();
        break;
      case 'hotel':
        this.hotel_popup.close();
        break;
      case 'izzat':
        this.izzat_popup.close();
        break;
      case 'branch':
        this.branch_popup.close();
        break;
      case 'review':
        this.review_popup.close();
        break;
      case 'promo':
        this.promo_popup.close();
        break;
    }
    if (this._dim_tw != null && this._dim_tw.is_valid()) {
      this._dim_tw.kill();
    }
    this._dim_tw = this.create_tween();
    this._dim_tw.tween_property(this._popup_dim, 'color:a', 0.0, 0.1);
    this._dim_tw.tween_callback(this._popup_dim.cb('hide'));
    this.panel_closed.emit(pname);
    if (this._queued_offline) {
      this._queued_offline = false;
      this.call_deferred('_check_pending_offline');
    } else if (this._queued_daftar !== '') {
      this.call_deferred('_open_queued_daftar');
    }
  }

  /** The BUILD / STATS open that waited for a popup (open_daftar). */
  _open_queued_daftar() {
    const t = this._queued_daftar;
    this._queued_daftar = '';
    if (t === '' || this.current_popup !== '' || this.current_panel !== '') {
      return;
    }
    this.open_daftar(t);
  }

  // ================================================================ anchors
  /** Tutorial hand anchors (see the class doc); anything else goes to
   *  Hud.anchor(). */
  anchor(n) {
    const c = this._anchor(n);
    // Bottom-sheet panels scroll (9 Nov): bring the anchored row into view.
    if (c != null) {
      for (const pnl of [this.staff_panel, this.menu_panel, this.event_panel]) {
        if (pnl != null && is_instance_valid(pnl) && pnl.visible && pnl.is_ancestor_of(c)) {
          pnl.call('reveal', c);
        }
      }
    }
    return c;
  }

  _anchor(n) {
    const staff_open = this.current_panel.begins_with('staff:') && this.staff_panel.is_open();
    const quick = this.quick_buy.is_open() ? this.quick_buy.kind : '';
    switch (n) {
      case 'rack_tag': case 'ghost_waiter': case 'waiter_tag':
        return this.waiter_tag.is_showing() ? this.waiter_tag : null;
      case 'table_tag':
        return this.table_tag.is_showing() ? this.table_tag : null;
      case 'sheet_close':
        return this.station_sheet.is_open() ? this.station_sheet.close_button : null;
      case 'sheet_limit_button': case 'sheet_fix_button': {
        const lb = this.station_sheet.limit_btn;
        return this.station_sheet.is_open() && lb != null && lb.is_visible_in_tree() ? lb : null;
      }
      case 'promo_button': {
        const pb = this.promo_popup.primary_button;
        return this.current_popup === 'promo' && pb != null && pb.is_visible_in_tree() ? pb : null;
      }
      case 'build_site_tag':
        return this.build_site_tag.is_showing() ? this.build_site_tag : null;
      case 'build_row_renovation': case 'build_row_signboard': case 'build_row_move': case 'build_row_grow':
        return this.daftar.is_open() ? this.daftar.row_button(n.substr(10)) : null;
      case 'event_button': {
        const eb = this._hud_widget('event_button');
        return eb instanceof Control ? eb : null;
      }
      case 'next_chip': case 'home_button': case 'staff_button':
        return this.hud.anchor(n);
      case 'staff_close': case 'waiter_close': case 'galla_close':
        return staff_open ? this.staff_panel.close_button : null;
      case 'waiter_hire_button':
        if (quick === 'waiters') {
          return this.quick_buy.buy_button;
        }
        return staff_open ? this.staff_panel.hire_button('waiters') : null;
      case 'galla_hire_button':
        return staff_open ? this.staff_panel.hire_button('cashiers') : null;
      case 'quick_buy_button':
        return quick !== '' ? this.quick_buy.buy_button : null;
      case 'quick_buy_link':
        return quick !== '' ? this.quick_buy.link_button : null;
      case 'seating_add_button':
        if (quick === 'tables') {
          return this.quick_buy.buy_button;
        }
        return this.daftar.is_open() ? this.daftar.table_button() : null;
      case 'seating_close':
        return this.daftar.is_open() ? this.daftar.close_button : null;
      case 'daftar_build_table': case 'daftar_tables_button':
        return this.daftar.is_open() ? this.daftar.table_button() : null;
      case 'build_tag':
        return this.build_tag.is_showing() ? this.build_tag : null;
      case 'seats_full_pill':
        return this.seats_pill.is_showing() ? this.seats_pill : null;
      case 'level_up_button':
        return this.station_sheet.btn_level;
      case 'hire_button':
        return this.station_sheet.btn_hire;
      case 'processing_button':
        return this.station_sheet.btn_proc;
      case 'sheet_outside':
        return this.station_sheet.catcher;
      case 'daftar_build_tab':
        return this.daftar.build_tab;
      case 'daftar_hisaab_tab':
        return this.daftar.hisaab_tab;
      case 'daftar_close':
        return this.daftar.close_button;
      case 'vip_free':
        return this.vip_popup.free_button;
      case 'vip_unlock':
        return this.vip_popup.unlock_button;
      case 'vip_close':
        return this.vip_popup.close_button;
      case 'ad_bubble':
        return this.ad_bubble;
    }
    if (n.begins_with('staff_tab_')) {
      return staff_open ? this.staff_panel.tab_button(n.substr(10)) : null;
    }
    if (n.begins_with('staff_hire_cooks_')) {
      return staff_open ? this.staff_panel.cook_hire_button(n.substr(17)) : null;
    }
    if (n.begins_with('staff_hire_')) {
      return staff_open ? this.staff_panel.hire_button(n.substr(11)) : null;
    }
    if (n.begins_with('staff_upgrade_')) {
      const rest = n.substr(14);
      const cut = rest.rfind('_');
      if (cut > 0 && staff_open) {
        return this.staff_panel.upgrade_button(rest.substr(0, cut), int(rest.substr(cut + 1)));
      }
      return null;
    }
    if (n.begins_with('galla_upgrade_')) {
      return staff_open ? this.staff_panel.upgrade_button('cashiers', int(n.substr(14))) : null;
    }
    if (n.begins_with('waiter_upgrade_')) {
      return staff_open ? this.staff_panel.upgrade_button('waiters', int(n.substr(15))) : null;
    }
    if (n.begins_with('daftar_build_')) {
      return this.daftar.build_button(n.substr(13));
    }
    if (n.begins_with('meter_row_')) {
      const m = this._hud_widget('meter');
      if (m != null && m.has_method('row_control')) {
        const rc = m.call('row_control', n.substr(10));
        return rc instanceof Control ? rc : null;
      }
      return null;
    }
    if (n.begins_with('event_claim_')) {
      return this.current_panel === 'event' ? this.event_panel.claim_button(int(n.substr(12))) : null;
    }
    if (n.begins_with('daftar_hire_waiter_')) {
      return this.daftar.hire_waiter_button(n.substr(19));
    }
    return this.hud != null ? this.hud.anchor(n) : null;
  }

  // ================================================================ coach hand (A7)
  /** Points the Director's hand at `target` (an anchor name or a Control) for
   *  the first opts.max (2) uses of opts.kind (default: the anchor name; Game
   *  counter "coach_<kind>"), after opts.delay (0.35 s, the panel fade-in) at
   *  opts.rel of the control. Not while the Director runs a beat unless
   *  opts.force. Cleared by the first button press, panel / popup change or
   *  dialogue after it shows, or clear_coach(). A new call replaces the old
   *  hand. Returns true when scheduled. (Round 2: after the first two times the
   *  HIRE card's BEST NOW glow does the pointing, with no hand.)
   *  W2-FIX-ui: a use is counted when the hand actually points (_coach_run), so
   *  a hand that a newer call or clear_coach() cancels during its delay (e.g.
   *  the sheet's fix banner hand under a task / chip route's own hand) costs
   *  nothing. */
  coach_hand(target, opts = {}) {
    const force = bool(dget(opts, 'force', false));
    const d = Refs.director;
    if (!force && d != null && is_instance_valid(d) && d.has_method('is_active')
        && bool(d.call('is_active'))) {
      return false;
    }
    const kind = str(dget(opts, 'kind', is_str(target) ? target : 'control'));
    const key = 'coach_' + kind;
    if (!force && this._coach_count(key) >= int(dget(opts, 'max', COACH_MAX))) {
      return false;
    }
    if (this._director_hand() == null) {
      return false;
    }
    this.clear_coach();
    this._coach_seq += 1;
    this._coach_run(this._coach_seq, target, float(dget(opts, 'delay', COACH_DELAY)), dget(opts, 'rel', new Vector2(0.5, 0.5)), key);
    return true;
  }

  clear_coach() {
    this._coach_seq += 1;
    if (!this._coach_shown) {
      this._coach_control = null;
      return;
    }
    this._coach_shown = false;
    const h = this._director_hand();
    if (h != null && this._coach_control != null && is_instance_valid(this._coach_control)) {
      const o = h;
      if (o.has_method('current_target') && o.call('current_target') === this._coach_control) {
        o.call('hide_hand');
      }
    }
    this._coach_control = null;
    this.coach_cleared.emit();
  }

  is_coaching() {
    return this._coach_shown;
  }

  async _coach_run(seq, target, delay, rel, key = '') {
    if (delay > 0.0) {
      await this.get_tree().create_timer(delay).timeout.wait();
      if (!is_instance_valid(this)) return;
    }
    let c = null;
    let left = COACH_RESOLVE_S;
    while (seq === this._coach_seq) {
      c = this._coach_resolve(target);
      if (c != null || left <= 0.0) {
        break;
      }
      await this.get_tree().process_frame.wait();
      if (!is_instance_valid(this)) return;
      left -= this.get_process_delta_time();
    }
    if (seq !== this._coach_seq || c == null) {
      return;
    }
    const h = this._director_hand();
    if (h == null) {
      return;
    }
    h.call('point_at', c, rel instanceof Vector2 ? rel : new Vector2(0.5, 0.5));
    if (key !== '') {
      this._coach_bump(key);
    }
    this._coach_control = c;
    this._coach_shown = true;
    this._coach_panel = this.current_panel;
    this._coach_popup = this.current_popup;
  }

  _coach_resolve(target) {
    if (target instanceof Control) {
      const tc = target;
      return is_instance_valid(tc) && tc.is_visible_in_tree() ? tc : null;
    }
    if (is_str(target)) {
      const a = this.anchor(str(target));
      return a != null && a.is_visible_in_tree() ? a : null;
    }
    return null;
  }

  _director_hand() {
    const d = Refs.director;
    if (d == null || !is_instance_valid(d) || !d.has_method('hand')) {
      return null;
    }
    const h = d.call('hand');
    return h != null && is_instance_valid(h) ? h : null;
  }

  _coach_count(key) {
    const g = UiKit.autoload('Game');
    if (g != null && g.has_method('counter')) {
      return UiKit.gint('counter', [key], 0);
    }
    return int(dget(this._coach_local, key, 0));
  }

  _coach_bump(key) {
    const g = UiKit.autoload('Game');
    if (g != null && g.has_method('bump_counter')) {
      UiKit.gcall('bump_counter', [key, 1]);
    } else {
      this._coach_local[key] = int(dget(this._coach_local, key, 0)) + 1;
    }
  }

  _on_any_button_for_coach(_id) {
    if (this._coach_shown) {
      this.clear_coach();
    }
  }

  _process(delta) {
    this._sync_world_cover();
    this._visit_poll_t += delta;
    if (this._visit_poll_t >= VISIT_POLL_S) {
      this._visit_poll_t = 0.0;
      this._poll_visit_card();
    }
    this._ghost_t += delta;
    if (this._ghost_t >= GHOST_POLL) {
      this._ghost_t = 0.0;
      this._sync_ghost_waiter();
    }
    this._hud_hook_t += delta;
    if (this._hud_hook_t >= HUD_HOOK_POLL) {
      this._hud_hook_t = 0.0;
      this._hook_hud_widgets();
    }
    // C3.1: the limit before a STAFF hire / BUILD table (free play only).
    if (this.current_panel.begins_with('staff:') || this.current_panel === 'daftar') {
      this._limit_t += delta;
      if (this._limit_t >= LIMIT_POLL_S) {
        this._sample_limit();
      }
    }
    if (this._special_wait) {
      this._special_poll_t += delta;
      if (this._special_poll_t >= SPECIAL_POLL_S) {
        this._special_poll_t = 0.0;
        this._check_special();
      }
    }
    if (this._offline_waiting) {
      this._offline_poll_t += delta;
      if (this._offline_poll_t >= OFFLINE_POLL_S) {
        this._offline_poll_t = 0.0;
        this._check_pending_offline();
      }
    }
    if (!this._coach_shown) {
      return;
    }
    const dlg = Refs.dialogue;
    const talking = dlg != null && is_instance_valid(dlg) && dlg.has_method('is_open')
        && bool(dlg.call('is_open'));
    if (this.current_panel !== this._coach_panel || this.current_popup !== this._coach_popup || talking
        || this._coach_control == null || !is_instance_valid(this._coach_control)) {
      this.clear_coach();
    }
  }

  /** Build optimisation (docs/optimise/report.md): STAFF, BUILD and STATS cover
   *  the whole screen with an opaque body, so while one of them is fully faded
   *  in, the 3D world is not drawn at all (same pixels; the sim, the camera and
   *  the world tags keep running). Off from the end of the 0.12 s fade-in, back
   *  on the frame a close starts, so the fades still show the world. */
  _sync_world_cover() {
    // _world_covered starts true, so a new UiRoot (a promotion's scene reload
    // keeps the root viewport) always writes disable_3d once.
    // STAFF, MENU and the baraat panel are bottom sheets since 9 Nov: the world
    // shows above them, so only BUILD / STATS (the Daftar) still cover it.
    const covered = this.visible && UiRoot._covers(this.daftar);
    if (covered === this._world_covered) {
      return;
    }
    this._world_covered = covered;
    const vp = this.get_viewport();
    if (vp != null) {
      vp.disable_3d = covered;
    }
  }

  static _covers(p) {
    return p != null && p.is_visible_in_tree() && p.modulate.a >= 0.999 && p.has_method('is_open')
        && bool(p.call('is_open'));
  }

  /** The cyan ghost waiter (Sim.show_ghost_waiter) stands at the next waiter's
   *  spot while his "+ WAITER" tag is up (and while his quick card is open). */
  _sync_ghost_waiter() {
    const want = this.waiter_tag.is_showing() || (this.quick_buy.is_open() && this.quick_buy.kind === 'waiters');
    if (!want && !this._ghost_waiter_on) {
      return;
    }
    const sv = Refs.sim;
    if (!is_instance_valid(sv) || !sv.has_method('show_ghost_waiter')) {
      return;
    }
    // (Idempotent while on: Sim moves the ghost on after a hire.)
    sv.call('show_ghost_waiter', want);
    this._ghost_waiter_on = want;
  }

  // ================================================================ world taps
  _try_connect_world() {
    if (this._world_connected || !this.is_inside_tree()) {
      return;
    }
    const wi = Refs.world_input;
    if (wi != null && wi.has_signal('tapped')) {
      wi.connect('tapped', this.cb('_on_world_tapped'));
      this._world_connected = true;
    } else {
      this.get_tree().create_timer(0.25).timeout.connect(this.cb('_try_connect_world'));
    }
  }

  _on_world_tapped(tap_id, _world_pos = Vector3.ZERO) {
    if (this.visit_mode || this.current_popup !== '' || this.current_panel !== '') {
      return;
    }
    const canon = this._canonical_tap(tap_id);
    if (!this._tap_allowed(tap_id) && !this._tap_allowed(canon)) {
      return;
    }
    if (tap_id.begins_with('station:')) {
      this.open_station(tap_id.substr(8));
    } else if (tap_id.begins_with('ghost_waiter')) {
      this.open_quick('waiters', 'tap');
    } else if (canon === 'waiters') {
      this.open_staff('waiters');
    } else if (tap_id.begins_with('ghost_table')) {
      this.open_quick('tables');
    } else if (canon === 'tables') {
      // A built table: BUILD › TABLES (the SEATING panel is retired).
      this.open_daftar('build');
      this.daftar.focus_tables();
    } else if (tap_id === 'galla' || tap_id.begins_with('galla')) {
      this.open_staff('cashiers');
    } else if (tap_id === 'ad_bubble') {
      this._on_bubble_tapped();
    } else if (tap_id === 'tandoor_slab' || tap_id.ends_with('_slab')) {
      this.open_daftar('build');
    } else if (tap_id === 'hotel') {
      this.open_hotel();   // Year one, Stage 4: the hotel on the rear terrace
    } else if (tap_id.begins_with('build:')) {
      this.open_daftar('build');
      Game.log_build_prompt(tap_id.substr(6), 'pad');
    }
  }

  /** Tap-id families: every waiter id (the rack, a waiter, the ghost waiter)
   *  gates as "waiters", every table / ghost-table id as "tables"; anything
   *  else is itself. */
  _canonical_tap(tap_id) {
    if (tap_id === 'waiters' || tap_id.begins_with('waiter') || tap_id.begins_with('ghost_waiter')) {
      return 'waiters';
    }
    if (tap_id === 'tables' || tap_id.begins_with('table') || tap_id.begins_with('ghost_table')
        || tap_id.begins_with('seat') || tap_id.begins_with('charpai')) {
      return 'tables';
    }
    if (tap_id.begins_with('build:')) {
      return 'build';
    }
    return tap_id;
  }

  _station_focus(id) {
    return Layout3.station_focus(id);
  }

  /** Calls CameraRig.<method>(args) when it has it; returns true if called. */
  _cam_call(method, args) {
    const cam = Refs.camera;
    if (cam != null && cam.has_method(method)) {
      cam.callv(method, args);
      return true;
    }
    return false;
  }

  // ================================================================ handlers
  _relay(id) {
    this.button_pressed.emit(id);
  }

  _on_staff_tab(tab) {
    if (this.current_panel.begins_with('staff:')) {
      this.current_panel = 'staff:' + tab;
    }
  }

  /** Station sheet actions; "goto_limit" opens what limits the takings, as the
   *  banner's button says. Core and feel C2.5: "fix" (the banner's saffron fix
   *  button) opens the card that fixes the limit: do_fix(StationSheet.fix_target)
   *  (W2-PANELS' property, read by name; Game.bottleneck_fix() when it is
   *  missing or empty, which is the same dict the banner shows). */
  _on_sheet_action(id) {
    this.button_pressed.emit(id);
    if (id === 'fix') {
      let fix = {};
      if ('fix_target' in this.station_sheet) {
        const fv = this.station_sheet.get('fix_target');
        if (is_dict(fv)) {
          fix = fv;
        }
      }
      if (dempty(fix) || str(dget(fix, 'kind', 'none')) === 'none') {
        fix = Game.bottleneck_fix();
      }
      this.do_fix(fix, 'sheet');
      return;
    }
    if (id !== 'goto_limit') {
      return;
    }
    const target = this.station_sheet.limit_target;
    Analytics.event('sheet_limit_tap', { station: this.station_sheet.station_id, target: target });
    switch (target) {
      case 'waiters': case 'staff:waiters':
        this.open_staff('waiters', { highlight: 'hire' });
        if (StaffRows.can_hire('waiters')) {
          this.coach_hand('staff_hire_waiters', { kind: 'sheet_waiters' });
        }
        break;
      case 'galla': case 'cashiers': case 'staff:cashiers':
        this.open_staff('cashiers', { highlight: 'hire' });
        if (Game.can_hire_galla()) {
          this.coach_hand('staff_hire_cashiers', { kind: 'sheet_galla' });
        }
        break;
      case 'seating': case 'tables':
        if (this.open_tables('sheet') !== '') {
          this.coach_hand('seating_add_button', { kind: 'sheet_seating' });
        }
        break;
      default:
        if (target.begins_with('station:')) {
          this.open_station(target.substr(8));
        }
    }
  }

  _on_hud_button(id) {
    switch (id) {
      case 'staff_button': {
        const hot = StaffRows.staff_alert() !== '';
        this.open_staff('', hot ? { highlight: 'hire' } : {});
        break;
      }
      case 'build_button':
        this.open_daftar('build');
        break;
      case 'stats_button':
        this.open_daftar('hisaab');
        break;
      case 'settings_button':
        this.open_settings();
        break;
      case 'phone_button':
        this.open_phone();
        break;
      case 'gift_button':
        this.open_gift();
        break;
      case 'year_chip':
        this.open_year();
        break;
      case 'team_button':
        this.open_team();
        break;
      case 'menu_button':
        this.open_menu();
        break;
      case 'home_button':
        if (!this._cam_call('fly_home', [])) {
          this._cam_call('fly_to', [Main3.home_view(), CameraRig.GAME]);
        }
        break;
      default:
        if (id.begins_with('task_goto_')) {
          this._on_task_goto(int(id.substr(10)));
        }
        // shop_button / manager_button / medal_button / sikke_plus: hidden
        // until Game.feature_on() says the feature ships (D5); no toasts.
    }
    this.button_pressed.emit(id);
  }

  _on_sheet_outside(screen_pos) {
    if (this.lock_close || !this.can_press('panel_close')) {
      return;
    }
    if (this.current_panel.begins_with('station:')) {
      // J8: ripple where the finger landed, with the larger close ring.
      const j = UiKit.juice_for(this.station_sheet);
      if (j != null) {
        UiKit.ripple_at(j, screen_pos, 100.0, true);
      }
      this._close_panel(true);
      this.button_pressed.emit('panel_close');
    }
  }

  /** The station sheet's red X (A6.1): like a tap outside the sheet. */
  _on_sheet_x() {
    if (this.lock_close || !this.can_press('panel_close')) {
      return;
    }
    if (this.current_panel.begins_with('station:')) {
      this._close_panel(true);
      this.button_pressed.emit('panel_close');
    }
  }

  _on_panel_x() {
    if (this.lock_close) {
      return;
    }
    this._close_panel(true);
    this.button_pressed.emit('panel_close');
  }

  _on_popup_x() {
    if (this.lock_close) {
      return;
    }
    this._hide_popup();
    this.button_pressed.emit('panel_close');
  }

  _on_dim_input(event) {
    if (event instanceof InputEventMouseButton) {
      const mb = event;
      if (mb.pressed && mb.button_index === MOUSE_BUTTON_LEFT) {
        this._popup_dim.accept_event();
        // Only settings and the phone close on an outside tap; offers need their X.
        if (['settings', 'phone', 'gift', 'year', 'team', 'hotel', 'izzat', 'branch'].has(this.current_popup) && !this.lock_close) {
          this._hide_popup();
        }
      }
    }
  }

  _on_bubble_tapped() {
    if (this.current_popup !== '' || !this._tap_allowed('ad_bubble')) {
      return;
    }
    if (!Game.ad_bubble_ready()) {
      return;
    }
    // Looking at the offer does not spend the bubble: it is consumed only when
    // FREE pays out (or it expires on its own once the popup is closed).
    // VipPopup keeps the reward.
    const reward = Game.ad_bubble_reward();
    this.open_vip(reward);
    this.button_pressed.emit('ad_bubble');
  }

  // ================================================================ quick card
  _on_quick_action(id) {
    this.button_pressed.emit(id);
    if (id === 'seating_add') {
      this.table_tag.poll_now();
      if (this.close_seating_on_add && !this.lock_close) {
        this.get_tree().create_timer(0.12).timeout.connect(this.cb('_after_table_added'));
      }
    } else if (id === 'waiter_hire') {
      const at = this._quick_tip();
      this.get_tree().create_timer(0.15).timeout.connect(bindv(this.cb('_after_quick_waiter'), at));
    }
  }

  _quick_tip() {
    const cam = this.get_viewport().get_camera_3d();
    if (cam == null || cam.is_position_behind(this.quick_buy.world_point)) {
      return this.hud.burst_center();
    }
    return cam.unproject_position(this.quick_buy.world_point);
  }

  /** The new waiter pops in at his spot (Sim); "+1 WAITER" rises there. */
  _after_quick_waiter(at) {
    if (this.current_panel === 'quick:waiters' && !this.lock_close) {
      this._close_panel(false);
    }
    this.hud.show_float('+1 WAITER', at.add(new Vector2(0.0, 40.0)));
  }

  _on_quick_link(kind) {
    this.button_pressed.emit('quick_buy_link');
    if (kind === 'build') {
      this.open_daftar('build');
      this.daftar.focus_tables();
    } else {
      this.open_staff('waiters', { highlight: 'hire' });
    }
  }

  _on_quick_outside() {
    if (this.lock_close || !this.can_press('panel_close')) {
      return;
    }
    if (this.current_panel.begins_with('quick:')) {
      this._close_panel(false);
      this.button_pressed.emit('panel_close');
    }
  }

  // ================================================================ seating / waiters
  /** Sim push API for the Seats-full pill: travellers waiting just inside the
   *  door for a free seat. Once pushed, polling Refs.sim stops. */
  set_door_waiting(n) {
    this._door_waiting_push = maxi(n, 0);
  }

  /** The "Seats full!" pill's count: the door line, but only while it is the
   *  one world tag (free play: the NEXT chip points at the seats and the ghost
   *  table is off screen; tutorial: "tables" taps named by the Director). */
  _seats_pill_count() {
    if (this.current_popup !== '' || this.current_panel !== '' || !this._tap_allowed('tables')) {
      return 0;
    }
    if (!Game.is_tutorial_done()) {
      return this._tap_named('tables') ? this.door_waiting() : 0;
    }
    if (this.tag_target() !== 'tables' || this._slot_on_screen(this.table_tag)) {
      return 0;
    }
    return this.door_waiting();
  }

  /** Travellers waiting at the door for a seat (pushed value or polled Sim). */
  door_waiting() {
    if (this._door_waiting_push >= 0) {
      return this._door_waiting_push;
    }
    const sv = Refs.sim;
    if (is_instance_valid(sv) && sv instanceof Node) {
      const sim = sv;
      for (const m of DOOR_WAIT_METHODS) {
        if (sim.has_method(m)) {
          return this._as_count(sim.call(m)); // lint-ok: callable-call
        }
      }
      for (const p of DOOR_WAIT_PROPS) {
        const v = sim.get(p);
        if (v != null) {
          return this._as_count(v);
        }
      }
    }
    // Game's copy (report_seats() pushes / its own 0.5 s Sim poll).
    return UiKit.gint('seats_waiting', [], 0);
  }

  _as_count(v) {
    if (is_num(v)) {
      return int(v);
    }
    if (Array.isArray(v)) {
      return v.size();
    }
    if (typeof v === 'boolean') {
      return v ? 1 : 0;
    }
    return 0;
  }

  /** One-tag rule (§3.8): the NEXT chip's target ("build:<id>", "waiters",
   *  "tables", "cashiers" or ""); "" in the tutorial (the Director gates its
   *  tags itself). */
  tag_target() {
    if (!Game.is_tutorial_done() || this.hud == null || this.hud.next_chip == null) {
      return '';
    }
    return this.hud.next_chip.target();
  }

  _tags_blocked() {
    return this.current_popup !== '' || this.current_panel.begins_with('quick:');
  }

  /** "+ TABLE": free play while the NEXT chip points at the seats; in the
   *  tutorial while the Director names "tables" (its seats beat). */
  _table_tag_allowed() {
    if (this._tags_blocked() || this.current_panel !== '' || !this._tap_allowed('tables')) {
      return false;
    }
    if (!Game.is_tutorial_done()) {
      return this._tap_named('tables');
    }
    return this.tag_target() === 'tables';
  }

  _on_table_tag_tapped() {
    if (this.current_popup !== '' || this.current_panel !== '' || !this._tap_allowed('tables')) {
      return;
    }
    this.open_quick('tables');
    this.button_pressed.emit('table_tag');
  }

  /** "+ WAITER": free play while the NEXT chip points at the waiters; in the
   *  (old) tutorial's waiter beat while "waiters" taps are named. */
  _waiter_tag_allowed() {
    if (this._tags_blocked() || this.current_panel !== '' || !this._tap_allowed('waiters')) {
      return false;
    }
    if (!Game.is_tutorial_done()) {
      return this.rack_tag_unlocked && this._tap_named('waiters');
    }
    return this.tag_target() === 'waiters';
  }

  _on_waiter_tag_tapped() {
    if (this.current_popup !== '' || this.current_panel !== '' || !this._tap_allowed('waiters')) {
      return;
    }
    this.open_quick('waiters', 'tag');
    this.button_pressed.emit('hire_slot_waiters');
    // Old id kept for the step-1 listeners.
    this.button_pressed.emit('rack_tag');
  }

  /** Ghost build pad price tag: free play only, "build" taps allowed, no popup,
   *  and the NEXT chip points at that pad. */
  _build_tag_allowed() {
    if (this._tags_blocked() || !this._tap_allowed('build') || !Game.is_tutorial_done()) {
      return false;
    }
    const sv = Refs.sim;
    let pad = '';
    if (is_instance_valid(sv) && sv.has_method('ghost_station_id')) {
      pad = str(sv.call('ghost_station_id'));
    }
    return pad !== '' && this.tag_target() === 'build:' + pad;
  }

  /** Build pads only build: every pad tag opens BUILD (a waiter-gated row's
   *  STAFF › leads on to STAFF › WAITERS). */
  _on_build_tag_tapped() {
    if (this.current_popup !== '' || this.current_panel !== '' || !this._tap_allowed('build')) {
      return;
    }
    const id = this.build_tag.station_id;
    this.open_daftar('build');
    if (id !== '' && Game.build_block_reason(id).begins_with('waiters:')) {
      this.coach_hand('daftar_hire_waiter_' + id, { kind: 'tag_waiters' });
    }
    this.button_pressed.emit('build_tag');
    if (id !== '') {
      Game.log_build_prompt(id, 'tag');
    }
  }

  /** The tag is on screen (inside the margins). */
  _slot_on_screen(tag) {
    if (tag == null || !tag.is_showing()) {
      return false;
    }
    const vs = this.get_viewport().get_visible_rect().size;
    const r = tag.get_global_rect();
    return r.end.x > ON_SCREEN_SIDE && r.position.x < vs.x - ON_SCREEN_SIDE && r.end.y > ON_SCREEN_TOP
        && r.position.y < vs.y - ON_SCREEN_BOTTOM;
  }

  /** The next ghost table projects inside the screen margins (its card fits). */
  _ghost_table_on_screen() {
    const n = UiKit.gint('table_count', [], 0);
    if (n >= UiKit.gint('table_max', [], 0) || !TableTag.has_table_point(n)) {
      return false;
    }
    const cam = this.get_viewport().get_camera_3d();
    const p = TableTag.table_point(n).add(new Vector3(0.0, HireSlot.TABLE_TAG_Y, 0.0));
    if (cam == null || cam.is_position_behind(p)) {
      return false;
    }
    const sp = cam.unproject_position(p);
    const vs = this.get_viewport().get_visible_rect().size;
    return sp.x > ON_SCREEN_SIDE && sp.x < vs.x - ON_SCREEN_SIDE && sp.y > ON_SCREEN_TOP
        && sp.y < vs.y - ON_SCREEN_BOTTOM;
  }

  /** NEXT chip (A7): the matching panel (or the ghost table's card), then the
   *  coach hand on the fix (first 2 times; then the BEST NOW glow points). */
  _on_next_chip_tapped(hint) {
    if (this.current_popup !== '' || this.current_panel !== '' || !this.can_press('next_chip')) {
      return;
    }
    const id = str(dget(hint, 'id', ''));
    if (id === '') {
      return;
    }
    const panel = str(dget(hint, 'panel', ''));
    let coach = str(dget(hint, 'coach', ''));
    // Plan 2.8: a PROBLEM hint is the chip's fix tap (bottleneck_fix_tap
    // {fix, source: chip}, the "<kind>[:<role>]" format of do_fix). The chip
    // opens its panel itself (below); the fix comes from the hint, since the
    // seats PROBLEM is a door line, not the readout's limit.
    if (bool(dget(hint, 'problem', false))) {
      let fx = str(dget({ 'quick:waiters': 'hire:waiters', 'staff:waiters': 'upgrade:waiters',
        tables: 'table', seating: 'table' }, panel, ''));
      if (panel === 'staff:cashiers' || panel === 'cashiers' || panel === 'galla') {
        fx = coach.begins_with('staff_hire') ? 'hire:cashiers' : 'upgrade:cashiers';
      }
      if (fx !== '') {
        Analytics.event('bottleneck_fix_tap', { fix: fx, source: 'chip' });
      }
    }
    // FLOW: no hand on a button the player cannot pay for yet ("Save x / y").
    if (bool(dget(hint, 'saving', false))) {
      coach = '';
    }
    switch (panel) {
      case 'quick:waiters':
        // Core and feel C3.1: the 2-tap card in the world (by the oldest
        // waiting plate, else the ghost; a fly to the ghost when neither is
        // on screen); its coach hand comes once the card shows.
        this._open_quick_waiters('chip', coach, 'next_' + id);
        coach = '';
        break;
      case 'promo:renovation':
        this.open_promo('renovation');
        break;
      case 'promo:move':
        this.open_promo('move', str(dget(hint, 'target', '')));
        break;
      case 'daftar:signboard':
        this.open_daftar('build');
        this.daftar.focus_row('signboard');
        break;
      case 'daftar:grow':
        this.open_daftar('build');
        this.daftar.focus_row('grow');
        break;
      case 'event':
        this.open_event();
        break;
      case 'seating': case 'tables':
        this.open_tables('next');
        break;
      case 'waiters': case 'staff:waiters':
        this.open_staff('waiters', { highlight: 'hire' });
        break;
      case 'galla': case 'cashiers': case 'staff:cashiers':
        this.open_staff('cashiers', { highlight: 'hire' });
        break;
      case 'staff:cooks':
        this.open_staff('cooks', { highlight: 'hire' });
        break;
      case 'staff':
        this.open_staff('', { highlight: 'hire' });
        break;
      case 'daftar':
        this.open_daftar('build');
        break;
      default:
        // Soft launch polish: the endless goals' counter sheet (dish
        // milestone, SPEED, level milestone).
        if (panel.begins_with('station:')) {
          this.open_station(panel.substr(8));
        }
    }
    if (coach !== '') {
      this.coach_hand(coach, { kind: 'next_' + id });
    }
    this.button_pressed.emit('next_chip_' + id);
    Analytics.event('next_chip_tap', { id: id });
  }

  /** FLOW track (2026-10-26, UX plan B4): an unfinished TASK card leads to
   *  the button that does it: LEVEL UP / SPEED on the counter's sheet, STAFF
   *  (cooks, cashiers, waiters: HIRE or that person's UPGRADE), BUILD (a
   *  counter) or the next table; the coach hand goes on it when the player can
   *  pay (the first 2 times per kind, "coach_task_<kind>"). Tasks that count
   *  up by themselves (serve, earn, bill, seat) say so in a toast. Free play
   *  only (the tutorial keeps its own beats). */
  _on_task_goto(slot) {
    if (this.current_popup !== '' || this.current_panel !== '' || !Game.is_tutorial_done()) {
      return;
    }
    if (slot < 0 || slot >= Game.tasks.size() || !is_dict(Game.tasks[slot])) {
      return;
    }
    const t = Game.tasks[slot];
    let kind = str(dget(t, 'kind', ''));
    const st = str(dget(t, 'station', ''));
    let coach = '';
    let cost = -1.0;
    switch (kind) {
      case 'level': case 'processing':
        if (st === '' || !Game.is_built(st)) {
          kind = '';
        } else {
          this.open_station(st);
          coach = kind === 'level' ? 'level_up_button' : 'processing_button';
          cost = kind === 'level' ? Game.level_cost(st) : Game.proc_cost(st);
        }
        break;
      case 'hire':
        if (st === '' || !Game.is_built(st) || Game.hire_maxed(st)) {
          kind = '';
        } else {
          this.open_staff('cooks', { highlight: 'hire' });
          coach = 'staff_hire_cooks_' + st;
          cost = Game.hire_cost(st);
        }
        break;
      case 'galla_level': {
        const g = int(dget(t, 'galla', 0));
        if (g >= Game.galla_count() && Game.can_hire_galla()) {
          this.open_staff('cashiers', { highlight: 'hire' });
          coach = 'staff_hire_cashiers';
          cost = Game.galla_hire_cost();
        } else if (g < Game.galla_count()) {
          this.open_staff('cashiers');
          coach = fmt('staff_upgrade_cashiers_%d', g);
          cost = Game.galla_upgrade_cost(g);
        } else {
          kind = '';
        }
        break;
      }
      case 'waiters':
        this.open_staff('waiters', { highlight: 'hire' });
        coach = 'staff_hire_waiters';
        cost = Game.waiter_hire_cost();
        break;
      case 'waiter_level': {
        const w = int(dget(t, 'waiter', 0));
        if (w < Game.waiter_count()) {
          this.open_staff('waiters');
          coach = fmt('staff_upgrade_waiters_%d', w);
          cost = Game.waiter_upgrade_cost(w);
        } else {
          this.open_staff('waiters', { highlight: 'hire' });
          coach = 'staff_hire_waiters';
          cost = Game.waiter_hire_cost();
        }
        break;
      }
      case 'tables':
        this.open_tables('task');
        coach = 'seating_add_button';
        cost = Game.table_cost();
        break;
      case 'build':
        this.open_daftar('build');
        if (st !== '' && Game.can_build(st)) {
          coach = 'daftar_build_' + st;
          cost = Game.build_cost(st);
        }
        break;
      default:
        kind = '';
    }
    if (kind === '') {
      // Serve / earn / bill / seat tasks fill up by themselves.
      this.hud.toast(UiKit.t('This task fills up as you play.'));
      Analytics.event('task_goto', { kind: str(dget(t, 'kind', '')), opened: false });
      return;
    }
    if (coach !== '' && cost >= 0.0 && Game.can_afford(cost)) {
      this.coach_hand(coach, { kind: 'task_' + kind });
    }
    Analytics.event('task_goto', { kind: kind, opened: true });
  }

  /** Daftar actions: "build_<id>" (a station built from a ghost pad closes BUILD
   *  0.12 s later and flies the camera to it, where the Sim pops it in),
   *  "seating_add" (a table: likewise to the new table), "open_waiters" (a
   *  waiter-blocked row's STAFF ›).
   *  Core and feel: "see_renovation" / "see_move" (a promotion row's SEE) open
   *  the carry-over popup over BUILD; "signboard_buy" (C5.3) only relays (the
   *  world feedback is W2-FX's, on Game.signboard_changed). A table bought in
   *  BUILD in free play closes BUILD and shows it only under the C3.1 rule
   *  (_show_purchase_rule: the readout's limit was "seats" just before, once a
   *  session, never while the Director runs); in the tutorial BUILD still
   *  closes and shows every table (0.3.7, the seats beat relies on it). */
  _on_daftar_action(id) {
    this.button_pressed.emit(id);
    if (id === 'open_waiters') {
      this._close_panel(true);
      this.open_staff('waiters', { highlight: 'hire' });
      this.coach_hand('staff_hire_waiters', { kind: 'daftar_waiters' });
      return;
    }
    if (id === 'see_renovation') {
      this.open_promo('renovation');
      return;
    }
    if (id === 'grow_start') {
      // Dhaba growth step 3: back to the world, where the site goes up.
      this.close_all();
      return;
    }
    if (id === 'see_move') {
      this.open_promo('move', Daftar.move_target());
      return;
    }
    if (id === 'seating_add') {
      this.table_tag.poll_now();
      if (!this.close_seating_on_add || this.lock_close) {
        return;
      }
      if (!Game.is_tutorial_done() || this._director_active()) {
        this.get_tree().create_timer(0.12).timeout.connect(this.cb('_after_table_added'));
        return;
      }
      const why = this._show_purchase_rule('table', 'seats');
      if (why !== '') {
        print(fmt('[ui] build table: stayed (%s)', why));
        return;
      }
      UiRoot._table_close_used = true;
      print('[ui] build table: closed and flew (limit seats)');
      this.get_tree().create_timer(STAFF_CLOSE_DELAY).timeout.connect(this.cb('_after_table_added'));
      return;
    }
    if (!id.begins_with('build_')) {
      return;
    }
    const sid = id.substr(6);
    if (this.lock_close) {
      return;
    }
    // C1 review: the tandoor too (it pops in once BUILD has closed, see
    // WorldJuice), except in the tutorial's BUILD beat, whose outro shows it.
    if (Layout3.BUILD_PAD_IDS.has(sid) || (sid === 'tandoor' && !this._tutorial_build_beat())) {
      this.get_tree().create_timer(0.12).timeout.connect(bindv(this.cb('_after_station_built'), sid));
    }
  }

  /** The tutorial's BUILD beat (the Director closes BUILD and shows the tandoor). */
  _tutorial_build_beat() {
    const d = Refs.director;
    if (d == null || !is_instance_valid(d) || !d.has_method('current_step')) {
      return false;
    }
    return ['build_btn', 'build_row', 'build_close'].has(str(d.call('current_step')));
  }

  _after_station_built(sid) {
    if (this.current_panel !== 'daftar' || this.lock_close) {
      return;
    }
    this._close_panel(false);
    this._fly_and_return(Layout3.station_focus(sid));
  }

  /** A2.2: show the new thing, then come back to the view the player had. */
  _fly_and_return(pos) {
    if (!this._cam_call('fly_to_and_return', [pos, -1.0, 2.5])) {
      this._cam_call('fly_to', [pos, -1.0]);
    }
  }

  _on_seats_pill_tapped() {
    if (this.current_popup !== '' || this.current_panel !== '' || !this._tap_allowed('tables')) {
      return;
    }
    this.open_tables('pill');
    this.button_pressed.emit('seats_full_pill');
  }

  /** Shows the new table popping in (J18 is played by the world on
   *  Game.seating_changed): closes the card / BUILD and flies the camera there. */
  _after_table_added() {
    if (this.lock_close || !(this.current_panel === 'daftar' || this.current_panel === 'quick:tables')) {
      return;
    }
    const from_quick = this.current_panel === 'quick:tables';
    this._close_panel(false);
    const i = UiKit.gint('table_count', [], 0) - 1;
    if (i >= 0 && TableTag.has_table_point(i)) {
      if (from_quick) {
        return;   // the table is already in view under the card
      }
      this._fly_and_return(TableTag.table_point(i));
    }
  }

  _on_vip_action(id) {
    // Report the action first: listeners (the Director) must know FREE was
    // taken before they see the popup close.
    if (id === 'vip_free') {
      // C7.2: FREE paid, so the bubble is spent (and the next one waits the
      // full interval) even if it already went away under the popup.
      Game.consume_ad_bubble();
    }
    this.button_pressed.emit(id);
    if (id === 'vip_free' && this.current_popup === 'vip') {
      this._hide_popup();
    } else if (id === 'vip_unlock' && this.current_popup === 'vip' && this.vip_popup.variant === 'starter') {
      // C7.4: the starter pack is paid by Game once nothing is open.
      this._hide_popup();
    }
  }

  _on_offline_ready(_amount, _seconds) {
    // The signal is deferred by Game: read the live values (a debug wipe in
    // between zeroes them) and never interrupt the tutorial.
    this._check_pending_offline();
  }

  /** WELCOME BACK when the launch pop-up budget allows it (C4.4); refused by
   *  the budget alone, the pay is collected at once with a toast; held back by
   *  something on screen, it is retried (OFFLINE_POLL_S). */
  _check_pending_offline() {
    if (this.visit_mode) {
      return;
    }
    if (Game.pending_offline <= 0.0) {
      this._offline_waiting = false;
      return;
    }
    if (this.current_popup === 'offline') {
      // Already showing: Game's amount is cumulative, open_offline refreshes.
      this.open_offline(Game.pending_offline, Game.offline_seconds);
      this._offline_waiting = false;
      return;
    }
    if (this._tutorial_active()) {
      const d = Refs.director;
      if (d != null && d.has_signal('finished') && !d.is_connected('finished', this.cb('_check_pending_offline'))) {
        d.connect('finished', this.cb('_check_pending_offline'), CONNECT_ONE_SHOT);
      }
      return;
    }
    const why = this.interrupt_block_reason('offline');
    // W1-FIX-core (C4.4): Munshi-ji's one-time "New prices!" line outranks
    // WELCOME BACK: the pay arrives silently with the toast, and the line
    // takes the launch budget once the toast and burst end (munshi_notes).
    if (why === '' && Game.has_method('economy_note_due') && bool(Game.call('economy_note_due'))) {
      this._offline_waiting = false;
      print('[ui] welcome back gives way: eco note due');
      this._collect_offline_silently();
      return;
    }
    if (why === 'budget') {
      if (this._screen_busy()) {
        // Collect once the screen is free, so the toast is seen.
        this._offline_waiting = true;
        return;
      }
      this._offline_waiting = false;
      this._collect_offline_silently();
      return;
    }
    if (why !== '') {
      this._offline_waiting = true;
      if (this.current_popup !== '') {
        this._queued_offline = true;
      }
      return;
    }
    this._offline_waiting = false;
    this.note_interrupt('offline');
    this.open_offline(Game.pending_offline, Game.offline_seconds);
  }

  /** C4.4: WELCOME BACK refused by the budget: paid now, said in a toast. */
  _collect_offline_silently() {
    const got = Game.claim_offline(1.0);
    Analytics.event('popup_suppressed', { kind: 'offline' });
    if (got <= 0.0) {
      return;
    }
    print(fmt('[ui] welcome back paid silently: +%.2f', got));
    SdkNotice.toast(SdkNotice.welcome_back_text(got));
    if (this.hud != null) {
      this.hud.play_reward_burst(this.hud.burst_center(), got);
    }
  }

  /** C7.2: the rewarded ad that was on screen when the app died last time paid
   *  now (offers module, on the first frame the UI exists). */
  _on_ad_pending_paid(amount) {
    SdkNotice.toast(SdkNotice.owed_bonus_text(amount));
    if (this.hud != null) {
      this.hud.play_reward_burst(this.hud.burst_center(), amount, true);
    }
  }

  /** C7.4: the starter pack's dhaba cash (paid once, after the tutorial). */
  _on_starter_paid(amount) {
    SdkNotice.toast(SdkNotice.starter_paid_text(amount));
    if (this.hud != null) {
      this.hud.play_reward_burst(this.hud.burst_center(), amount);
    }
  }

  _tutorial_active() {
    // The Director may not have started yet on the first frame: an unfinished
    // tutorial counts as active whenever a Director exists.
    const d = Refs.director;
    return d != null && is_instance_valid(d) && !Game.is_tutorial_done();
  }

  _on_offline_closed() {
    if (this.current_popup === 'offline') {
      this._hide_popup();
    }
  }

  // ================================================================ core and feel: fix routing (W2-ROOT)
  /** C2.5 / C2.6: opens the card that fixes `fix` (a Game.bottleneck_fix() dict,
   *  or a readout row's fix): hire waiter -> the quick waiter card (by the
   *  oldest waiting plate, else the ghost; a fly when neither is on screen);
   *  upgrade waiter -> STAFF › WAITERS; table -> open_tables("fix") (the ghost
   *  table's card, else BUILD › TABLES); hire / upgrade cashier -> STAFF ›
   *  CASHIERS; cook / speed / level -> that counter's sheet; signboard -> BUILD
   *  at the signboard row. A coach hand points at the button the first 2 times
   *  per kind while it is affordable. `source` ("sheet" | "meter" | "caption" |
   *  "chip" | "") goes to bottleneck_fix_tap (not for "sheet" or "": the sheet
   *  sends it on its own press). Prints "[ui] fix <kind> [<role|station>]
   *  (<source>)". */
  do_fix(fix, source = '') {
    const kind = str(dget(fix, 'kind', 'none'));
    const role = str(dget(fix, 'role', ''));
    const sid = str(dget(fix, 'station', ''));
    const idx = int(dget(fix, 'index', -1));
    const paid = bool(dget(fix, 'affordable', false));
    const what = role !== '' ? role : sid;
    print(fmt('[ui] fix %s%s (%s)', kind, what !== '' ? ' ' + what : '', source !== '' ? source : '-'));
    if (kind === '' || kind === 'none' || this.current_popup !== '') {
      return;
    }
    // The sheet sends bottleneck_fix_tap on its own press (W2-PANELS); the
    // meter's readout_tap is the HUD's (W2-HUD).
    if (source !== '' && source !== 'sheet') {
      Analytics.event('bottleneck_fix_tap', { fix: kind + (role !== '' ? ':' + role : ''), source: source });
    }
    let coach = '';
    switch (kind) {
      case 'hire':
        if (role === 'cashiers') {
          this.open_staff('cashiers', { highlight: 'hire' });
          coach = 'staff_hire_cashiers';
        } else {
          this._open_quick_waiters('fix', paid ? 'quick_buy_button' : '', 'fix_hire_waiters');
        }
        break;
      case 'upgrade': {
        const tab = role === 'cashiers' ? 'cashiers' : 'waiters';
        this.open_staff(tab);
        if (idx >= 0) {
          coach = fmt('staff_upgrade_%s_%d', tab, idx);
        }
        break;
      }
      case 'table':
        if (this.open_tables('fix') !== '') {
          coach = 'seating_add_button';
        }
        break;
      case 'cook': case 'speed': case 'level':
        if (sid === '' || !Game.is_built(sid)) {
          return;
        }
        if (this.current_panel !== 'station:' + sid) {
          if (this.current_panel !== '' && !this.current_panel.begins_with('station:')) {
            this._close_panel(true);
          }
          this.open_station(sid);
        }
        switch (kind) {
          case 'cook':
            coach = 'hire_button';
            break;
          case 'speed':
            coach = 'processing_button';
            break;
          default:
            coach = 'level_up_button';
        }
        break;
      case 'signboard':
        this.open_daftar('build');
        this.daftar.focus_row('signboard');
        coach = 'build_row_signboard';
        break;
    }
    if (coach !== '' && paid) {
      this.coach_hand(coach, { kind: fmt('fix_%s_%s', kind, role !== '' ? role : 'x') });
    }
  }

  /** C2.6: a readout row tapped (BottleneckMeter.row_tapped, W2-HUD; connected
   *  by name): that row's fix. */
  _on_meter_row(stage) {
    if (!this.can_press('meter_row') || this.current_popup !== '' || this.current_panel !== '') {
      return;
    }
    // W4-FIX (onboarding_1): during a tutorial lesson only the lesson's row
    // acts (the waiter beat's SEATS row opened BUILD > TABLES before L16
    // brings BUILD in; its COOKS row opened a counter sheet mid-lesson).
    const lesson = BottleneckMeter._lesson_stage();
    if (lesson !== '' && stage !== lesson) {
      return;
    }
    let fix = {};
    for (const rv of Game.bottleneck_rows()) {
      if (is_dict(rv) && str(dget(rv, 'stage', '')) === stage) {
        const fv = dget(rv, 'fix', {});
        fix = is_dict(fv) ? fv : {};
        break;
      }
    }
    // (readout_tap {row} is sent by the meter itself.)
    this.button_pressed.emit('meter_row');
    this.do_fix(fix, 'meter');
  }

  /** C2.7: the readout's road caption tapped (road_tapped): the state's fix
   *  (SIGNBOARD or LEVEL UP while the road is the limit). */
  _on_meter_road() {
    if (!this.can_press('meter_road') || this.current_popup !== '' || this.current_panel !== '') {
      return;
    }
    const fv = dget(Game.bottleneck_state(), 'fix', {});
    this.button_pressed.emit('meter_road');
    this.do_fix(is_dict(fv) ? fv : {}, 'caption');
  }

  /** C6.4: the HUD's BARAAT button (EventButton.pressed_event). */
  _on_event_button() {
    if (!this.can_press('event_button') || this.current_popup !== '' || this.current_panel !== '') {
      return;
    }
    this.open_event();
    this.button_pressed.emit('event_button');
  }

  /** The HUD widget `n` ("meter" | "event_button", W2-HUD's Hud methods,
   *  called by name), or null. */
  _hud_widget(n) {
    if (this.hud == null || !this.hud.has_method(n)) {
      return null;
    }
    const v = this.hud.call(n); // lint-ok: callable-call
    if (v instanceof GObject && is_instance_valid(v)) {
      return v;
    }
    return null;
  }

  /** Connects the readout's and the event button's signals once they exist
   *  (by name, plan rule 5). */
  _hook_hud_widgets() {
    const m = this._hud_widget('meter');
    if (m != null && m !== this._meter_hooked) {
      this._meter_hooked = m;
      if (m.has_signal('row_tapped') && !m.is_connected('row_tapped', this.cb('_on_meter_row'))) {
        m.connect('row_tapped', this.cb('_on_meter_row'));
      }
      if (m.has_signal('road_tapped') && !m.is_connected('road_tapped', this.cb('_on_meter_road'))) {
        m.connect('road_tapped', this.cb('_on_meter_road'));
      }
    }
    const e = this._hud_widget('event_button');
    if (e != null && e !== this._event_btn_hooked) {
      this._event_btn_hooked = e;
      if (e.has_signal('pressed_event') && !e.is_connected('pressed_event', this.cb('_on_event_button'))) {
        e.connect('pressed_event', this.cb('_on_event_button'));
      }
    }
  }

  // ================================================================ core and feel: staff / table show rule (C3.1)
  _director_active() {
    const d = Refs.director;
    return d != null && is_instance_valid(d) && d.has_method('is_active')
        && bool(d.call('is_active'));
  }

  /** The readout's limit now ("road" while the road is the limit; cached by
   *  the readout, so cheap). */
  _limit_now() {
    const st = Game.bottleneck_state();
    if (bool(dget(st, 'road_capped', false))) {
      return 'road';
    }
    return str(dget(st, 'limit', ''));
  }

  /** Samples the readout's limit (free play: the C3.1 rule never applies while
   *  the Director runs, and the tutorial's numbers stay untouched). */
  _sample_limit() {
    this._limit_t = 0.0;
    if (Game.is_tutorial_done() && !this._director_active()) {
      this._limit_seen = this._limit_now();
    }
  }

  /** Game.cash_spent: a waiter hire or a table keeps the limit seen just before
   *  it (C3.1's "the hire fixes the current limit"). */
  _on_cash_spent(_amount, what) {
    if (what === 'waiter_hire' || what === 'table') {
      this._limit_at_spend[what] = this._limit_seen;
    }
  }

  /** Why a purchase does NOT close its panel and show the new thing ("" = it
   *  does): the Director runs, close is locked, used once this session, or the
   *  limit just before was not `stage`. */
  _show_purchase_rule(what, stage) {
    const before = str(dget(this._limit_at_spend, what, ''));
    derase(this._limit_at_spend, what);
    if (this._director_active()) {
      return 'director';
    }
    if (this.lock_close) {
      return 'lock';
    }
    if (what === 'waiter_hire' ? UiRoot._staff_close_used : UiRoot._table_close_used) {
      return 'once a session';
    }
    if (before !== stage) {
      return fmt('limit %s', before !== '' ? before : 'none');
    }
    return '';
  }

  /** STAFF actions (relayed as button_pressed). C3.1: a STAFF › WAITERS hire
   *  that fixes the limit closes STAFF 0.3 s later and shows the new waiter
   *  (fly and return, 2.5 s); otherwise STAFF stays open. */
  _on_staff_action(id) {
    this.button_pressed.emit(id);
    if (id !== 'waiter_hire' || !this.current_panel.begins_with('staff:')) {
      return;
    }
    const why = this._show_purchase_rule('waiter_hire', 'waiters');
    if (why !== '') {
      print(fmt('[ui] staff hire: stayed (%s)', why));
      return;
    }
    UiRoot._staff_close_used = true;
    print('[ui] staff hire: closed and flew (limit waiters)');
    this.get_tree().create_timer(STAFF_CLOSE_DELAY).timeout.connect(bindv(this.cb('_close_staff_and_show'), Game.waiter_count() - 1));
  }

  _close_staff_and_show(i) {
    if (!this.current_panel.begins_with('staff:') || this.lock_close || this.current_popup !== '') {
      return;
    }
    this._close_panel(false);
    if (i >= 0) {
      const p = Layout3.waiter_home(i);
      if (!this._cam_call('fly_to_and_return', [p, -1.0, SHOW_HOLD_S])) {
        this._cam_call('fly_to', [p, -1.0]);
      }
    }
  }

  // ================================================================ dhaba growth step 3: construction
  /** The site tag's FINISH NOW: a rewarded ad ("build_skip"); its reward finishes
   *  the construction (Game reloads the scene for a new stage, or applies the
   *  renovation / move). No ad ready: a toast. If the app dies mid-ad nothing
   *  is owed: the construction just runs on by the clock. */
  _on_build_site_tapped() {
    if (this.current_popup !== '' || this.current_panel !== '' || !Game.build_job_active()) {
      return;
    }
    if (Game.build_free_skip_ready()) {
      // Step 4: the shack's one free skip (no ad).
      Analytics.event('build_skip_free', { kind: Game.build_job_kind() });
      this.button_pressed.emit('build_skip_free');
      Game.finish_build_job_now('free');
      return;
    }
    if (!Ads.is_rewarded_ready('build_skip')) {
      this.hud.toast(this.tr('No video right now. The workers keep going!'));
      return;
    }
    Analytics.event('ad_offer_tapped', { placement: 'build_skip', kind: Game.build_job_kind() });
    Ads.show_rewarded('build_skip', this.cb('_on_build_skip_done'));
  }

  _on_build_skip_done(ok) {
    print(fmt('[ui] build_skip ad -> %s', str(ok)));
    if (ok) {
      Game.finish_build_job_now('ad');
    }
  }

  // ================================================================ core and feel: promotions (C5.2, C6.1, C6.3)
  /** PromoPopup's primary button on a ready, affordable promotion: everything
   *  closes, then Game.renovate() / Game.move_highway(id) (Game saves and the
   *  scene reloads, main3's production hook). */
  _on_promo_action(id) {
    const tgt = this.promo_popup.target;
    this.button_pressed.emit(id);
    this.close_all();
    let ok = false;
    if (id === 'promo_renovate') {
      ok = Game.renovate();
    } else if (id === 'promo_move') {
      ok = Game.move_highway(tgt);
    }
    print(fmt('[ui] promo %s -> %s', id, str(ok)));
  }

  // ================================================================ core and feel: Aaj ka special (C6.2)
  /** The special waits for its announcement: the first check after
   *  SPECIAL_POLL_S, so a WELCOME BACK at launch (deferred) decides first. */
  _queue_special_check() {
    this._special_wait = true;
    this._special_poll_t = 0.0;
    this._special_wait_t = 0.0;
  }

  _on_special_changed(dish_id) {
    if (dish_id !== '') {
      this._queue_special_check();
    }
  }

  /** The active special's dish id when it still waits for its announcement,
   *  else "". */
  _special_due() {
    const st = Game.special_state();
    if (dempty(st) || !bool(dget(st, 'active', false)) || bool(dget(st, 'announced', false))) {
      return '';
    }
    return str(dget(st, 'dish', ''));
  }

  /** The dish name as shown (title case; Hindi: the translated name). */
  _special_dish_text(dish_id) {
    return UiKit.dish_title(dish_id.get_slice('.', 0), dish_id);
  }

  /** Polled while a special waits: once WELCOME BACK has decided (it carries
   *  the band when it opens) and nothing covers the screen, MenuPop's AAJ KA
   *  SPECIAL card over the counter for 4 s. Not a launch pop-up (no budget). */
  _check_special() {
    if (this.visit_mode) {
      this._special_wait = false;
      return;
    }
    const sp = this._special_due();
    if (sp === '') {
      this._special_wait = false;
      return;
    }
    this._special_wait_t += SPECIAL_POLL_S;
    if (this._tutorial_active() || this.current_popup === 'offline') {
      return;
    }
    if (Game.pending_offline > 0.0 && (this._offline_waiting || this._special_wait_t < SPECIAL_OFFLINE_WAIT_S)) {
      return;
    }
    if (this._screen_busy() || this.menu_pop == null) {
      return;
    }
    this._special_wait = false;
    this.menu_pop.show_special(sp.get_slice('.', 0), sp);
    this._announce_special(sp, 'card');
  }

  /** The announcement showed (band or card): Game marks it and starts the
   *  counter's 8-ticket showcase; the counter's tag shows for the session. */
  _announce_special(dish_id, where) {
    Game.mark_special_announced();
    UiRoot._special_tag_dish = dish_id;
    this._special_wait = false;
    print(fmt('[ui] special announced: %s (%s)', dish_id, where));
    for (const nt of this.note_tags) {
      if (is_instance_valid(nt)) {
        nt.poll_now();
      }
    }
  }

  // ================================================================ core and feel: world note tags
  /** The note tags show in free play while nothing is open. */
  _note_tags_allowed() {
    return !this.visit_mode && Game.is_tutorial_done() && this.current_panel === '' && this.current_popup === '';
  }

  /** The special announced this session ("" = none). */
  _special_tag() {
    return UiRoot._special_tag_dish;
  }

  /** The counter under MenuPop's card on show ("" = none). */
  _menu_pop_station() {
    return this.menu_pop != null ? this.menu_pop.showing_station() : '';
  }

  // ================================================================ core and feel: last press (W2-FX)
  /** The rect (canvas px) of the button under the last press; around the press
   *  point when no button was under it; Rect2() before any press. W2-FX aims the
   *  spend notes there while a panel covers the world. */
  last_press_rect() {
    if (!this._press_seen) {
      return new Rect2();
    }
    if (this._press_rect_id !== this._press_id) {
      this._press_rect_id = this._press_id;
      const b = this._button_at(this._press_pos);
      if (b != null) {
        this._press_rect = b.get_global_rect();
      } else {
        this._press_rect = new Rect2(this._press_pos.sub(new Vector2(PRESS_HALF, PRESS_HALF)), new Vector2(PRESS_HALF, PRESS_HALF).mul(2.0));
      }
    }
    return this._press_rect.copy();
  }

  /** The topmost visible UiButton under `p` in the open popup, panel or card. */
  _button_at(p) {
    const roots = [];
    if (this.current_popup !== '') {
      roots.append(this._popup_root);
    }
    if (this.current_panel.begins_with('quick:')) {
      roots.append(this.quick_buy);
    } else if (this.current_panel !== '') {
      roots.append(this._panel_root);
    }
    roots.append(this.hud);
    for (const r of roots) {
      const hit = this._find_button(r, p);
      if (hit != null) {
        return hit;
      }
    }
    return null;
  }

  _find_button(n, p) {
    if (n instanceof CanvasItem && !n.visible) {
      return null;
    }
    // Children drawn later sit on top: search them last-first.
    for (let k = n.get_child_count() - 1; k > -1; k--) {
      const hit = this._find_button(n.get_child(k), p);
      if (hit != null) {
        return hit;
      }
    }
    if (n instanceof UiButton && n.get_global_rect().has_point(p)) {
      return n;
    }
    return null;
  }

  _input(event) {
    let down = false;
    let pos = new Vector2(0, 0);
    if (event instanceof InputEventMouseButton) {
      const mb = event;
      down = mb.pressed && mb.button_index === MOUSE_BUTTON_LEFT;
      pos = mb.position;
    } else if (event instanceof InputEventScreenTouch) {
      const st = event;
      down = st.pressed;
      pos = st.position;
    }
    if (down) {
      this._press_pos = pos;
      this._press_seen = true;
      this._press_id += 1;
    }
  }

  _notification(what) {
    // C6.2: a resume may pick a special (Game's module) or bring one that was
    // never announced.
    if (what === NOTIFICATION_APPLICATION_RESUMED && this.is_node_ready()) {
      this._queue_special_check();
    }
  }

  // ================================================================ SDK messages / interstitials
  /** Iap.purchase_result -> a toast (SdkNotice; "" for a plain success). */
  _on_purchase_result(product_id, result) {
    SdkNotice.toast(SdkNotice.purchase_text(result));
    if (result === 'purchased' || result === 'granted') {
      Funnel.once('iap_first_success', 'iap_success', { id: product_id, result: result });
    }
  }

  /** Soft launch analytics: the interstitial's close (Ads logs its open as
   *  interstitial_shown). */
  _on_interstitial_finished(trigger, shown) {
    Analytics.event('interstitial_finished', { trigger: trigger, shown: shown });
  }

  _note_purchase(id) {
    if (this.current_panel === '') {
      return;
    }
    for (const p of UPGRADE_IDS) {
      if (id === p || (p.ends_with('_') && id.begins_with(p))) {
        this._bought_in_panel = true;
        return;
      }
    }
  }

  _on_closed_for_interstitial(pname) {
    const is_panel = pname.begins_with('station:') || pname.begins_with('staff:')
        || pname.begins_with('quick:') || pname === 'daftar';
    let trigger = '';
    // C7.1: never on the return screen (WELCOME BACK is no call site).
    if (this._bought_in_panel && (pname.begins_with('station:') || pname.begins_with('staff:'))) {
      // Not the quick card: its hire ends on the "+1 WAITER" float.
      trigger = 'upgrade';
    }
    if (is_panel) {
      this._bought_in_panel = false;
    }
    if (trigger === '') {
      return;
    }
    this.get_tree().create_timer(INTERSTITIAL_DELAY).timeout.connect(bindv(this.cb('_try_interstitial'), trigger));
  }

  /** A natural pause: only back in plain gameplay (nothing open, no tutorial,
   *  no dialogue); Ads decides the rest (caps, Remove Ads, trigger list). */
  _try_interstitial(trigger) {
    if (this.current_panel !== '' || this.current_popup !== '' || this._tutorial_active() || this.lock_close) {
      return;
    }
    if (Refs.dialogue != null && is_instance_valid(Refs.dialogue) && Refs.dialogue.has_method('is_open')
        && bool(Refs.dialogue.call('is_open'))) {
      return;
    }
    const ads = UiKit.autoload('Ads');
    if (ads != null && ads.has_method('maybe_show_interstitial')) {
      ads.call('maybe_show_interstitial', trigger);
    }
  }
}

export default UiRoot;
