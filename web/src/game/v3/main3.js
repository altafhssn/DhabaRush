// Port of scripts/v3/main3.gd @ 4d42830 + friend visits step 2 (uncommitted, 29 Nov 2026) (Godot 4.7.2). Keep in step.
import {
  Node3D, Node, Vector2, Vector3, Color, Control, BaseButton, Area3D, CollisionShape3D, GObject,
  Label3D, Environment, WorldEnvironment, DirectionalLight3D, GeometryInstance3D, StandardMaterial3D,
  BaseMaterial3D, QuadMesh, MeshInstance3D, Viewport, InputEventMouseButton, InputEventMouseMotion,
  MOUSE_BUTTON_LEFT, MOUSE_BUTTON_MASK_LEFT, HORIZONTAL_ALIGNMENT_LEFT,
  NOTIFICATION_WM_GO_BACK_REQUEST, NOTIFICATION_APPLICATION_PAUSED, NOTIFICATION_APPLICATION_RESUMED,
  NOTIFICATION_APPLICATION_FOCUS_OUT, NOTIFICATION_APPLICATION_FOCUS_IN, NOTIFICATION_WM_CLOSE_REQUEST,
  AudioServer, Engine, OS, Time, DisplayServer, ProjectSettings, Performance, Input,
  load, print, fmt, str, int, float, bool, dget, dhas, dkeys, dempty, is_dict, is_instance_valid,
  maxi, maxf, minf, clampi, fposmod,
} from '../../gd/index.js';
import { Game, Refs, Fx, Sfx, Analytics } from '../autoload.js';
import { GfxQuality } from './core/gfx_quality.js';
import { CameraRig } from './world/camera_rig.js';
import { Sim } from './world/sim.js';
import { WorldInput } from './world/world_input.js';
import { Layout3 } from './world/layout3.js';
import { FairyLights } from './world/fairy_lights.js';
import { DayNight } from './world/day_night.js';
import { UiRoot } from './ui/ui_root.js';
import { DialogueBox } from './tutorial/dialogue_box.js';
import { Director } from './tutorial/director.js';
import { MunshiNotes } from './tutorial/munshi_notes.js';
import { FatherVisits } from './story/father_visits.js';
import { FxTex } from './fx/fx_tex.js';
import { RadialTimer } from './fx/radial_timer.js';

// v0.3 entry scene (scenes/main3.tscn). Builds the whole game in code:
//   environment + warm daylight sun, Sim (static world, traffic + truck
//   parking, stations, gallas, staff, table sets + ghost, waiter stand +
//   waiters), the fairy-light driver and the rooftop signboard text,
//   CameraRig, WorldInput, UiRoot (+ Hud, STAFF / BUILD panels, the 2-tap
//   card, ghost-waiter and ghost-table tags, ghost build pad price tag,
//   "Seats full!" pill), DialogueBox,
//   the tutorial Director and MunshiNotes (free-play build lines).
//   Refs fields are set BEFORE each module enters the tree, so every module's
//   _ready already sees its peers.
//
// Debug command-line flags (debug builds only, after `--`; on the web:
// ?debug=1&args=--a,--b=1 in the page URL):
//   --lang=hi|en        play in Hindi / English this run (not saved; read by
//                       the Loc autoload before anything is built)
//   --fresh             wipe the save and start a new game
//   --skip-tutorial     mark the tutorial done (free play, full HUD)
//   --money=N           set cash to N (reference units; the HUD shows x10)
//   --speed=N           Engine.time_scale = N
//   --auto              autopilot: advances dialogue and performs every
//                       tutorial gate with real taps where the hand / marker
//                       points (falls back to the handler a tap would call);
//                       its free-play purchases and first claim are timed
//                       from the tutorial's free step; at "step -> done" it
//                       prints "[auto] <t> done state: chai L<n> cash <c>
//                       waiters <n> tables <n>"; 1 s after the tutorial it
//                       prints an "[auto] ... home check" line (camera
//                       distance to the home view, NEXT chip); with
//                       --consent=ask it answers the consent card ALLOW once
//                       it has been open 1.5 s ("[auto] <t> consent answered")
//   --shots=t1,t2,...   save viewport PNGs at these game-time seconds…
//   --shot-dir=PATH     …into this folder (default user://shots)
//                       (web: not supported, see _parse_cmdline)
//   --quit-at=SEC       quit at this game time (web: SceneTree.quit stops the
//                       frame loop)
//   --open=NAME         open a panel at start for UI review: chai (any
//                       station id), staff (the tab STAFF picks itself),
//                       staff:waiters / staff:cashiers / staff:cooks, build
//                       (= daftar), stats (= hisaab), tables (the ghost
//                       table's 2-tap card, else BUILD › TABLES),
//                       quick:waiters, quick:tables, vip, settings, phone
//                       (story: Simran's chat), menu (every counter); the old
//                       names galla / waiters / seating still work (STAFF ›
//                       CASHIERS / STAFF › WAITERS / tables) (use with
//                       --skip-tutorial)
//   --stats=SEC         print a one-line sim summary every SEC game seconds
//                       (core and feel: "| door max | passed | held (max) |
//                       trip orders | home walks | cap | hall seated (%) |
//                       hall food .. road food .." from the Sim's getters,
//                       "-" where this build's Sim has none)
//   --buy=a,b,...       purchases at start: galla, waiter, table, waiter_up,
//                       galla_up (galla 1 level), grow (start the next stage's
//                       paid build), a station id to build it
//                       (tandoor, lassi, kadai), <id>_up (level up),
//                       <id>_hire (hire a cook), <id>_speed (processing),
//                       <id>_lvl<N> (set the level outright, station menus:
//                       milestone dish unlocks fire as on LEVEL UP taps),
//                       waiter_lvl<N> (every waiter to level N; prints
//                       "[game] waiter tray <i> orders <k>"),
//                       e.g. chai_up, lassi_hire, kadai_up, chai_lvl24
//   --no-notes          MunshiNotes off (measurement runs)
//   --seed=N            fixed pacing seed N (tutorial and free play) for
//                       repeatable / varied measurement runs
//   --arrivals=N        force the arrival ramp's target to N travellers/min
//   --window=SEC        print a [window] line (arrivals/min, lost, travellers
//                       who drove past, takings/min = sales only, food
//                       waits; event guests while the baraat is on) for the
//                       first SEC sim seconds after the tutorial ends (from
//                       the start if it is already done); no --stats needed
//   --capture=free      free-play review shots (use with --skip-tutorial
//                       --money=N --shot-dir=DIR): home view with seated
//                       travellers / Raju carrying / both gallas, the ghost
//                       table + price tag, SEATING and WAITERS panels, the
//                       exterior, a lorry reversing in and one pulling out
//   --capture=bus       BUS STOP shots into DIR/bus_*.png (same flags): a bus
//                       pulling in, riders stepping off, the waiting line
//                       under the shelter, the line climbing aboard, the bus
//                       pulling away, then reaching the zebra crossing
//                       (bus_xing*); quits when done
//   --capture=tray      whole-order shot (with --skip-tutorial --money=N
//                       --buy=tandoor --shot-dir=DIR): Raju close up with a
//                       kulhad + roti on his tray -> DIR/waiter_whole_order.png
//                       (+ _serve as they hop onto the table); quits
//   --capture=menu      menu-expansion / station-menus review shots (with
//                       --skip-tutorial --money=N --shot-dir=DIR): prints
//                       "MODELS missing: [...]" (new glbs not imported yet),
//                       then DIR/menu_*.png: ghost_lassi_needs, daftar_w1,
//                       note_lassi_waiters (one waiter: the lassi needs 2),
//                       ghost_lassi, note_lassi, lassi_home, lassi (close up),
//                       cooks_lassi, ghost_kadai (NEEDS 3 WAITERS), daftar
//                       (BUILD rows with their MENU lines), ghost_kadai_ready,
//                       note_kadai, buildpads (the 2 pads stacked), kadai
//                       (close up), annex (the kadai cooking, a waiter at a
//                       pickup, table 4), cooks_annex (Shera, Kamla, Kallu),
//                       unlock_pop (chai L24 + one LEVEL UP with the sheet
//                       open: the NEW ON THE MENU pop), chai_sheet (the same
//                       sheet once the pop is gone: coffee unlocked, green
//                       tea + kesar doodh locked), unlock_props (home
//                       view, chai and lassi at L100: the props), sheet_kadai
//                       (the kadai sheet at L50: 2 chips unlocked, 2 locked),
//                       bubbles (two-icon bubbles with the new dish icons),
//                       tray (every ticket forced to coffee / naan / chaas /
//                       paneer: a waiter with coffee + naan and one with
//                       chaas + paneer in one mid-zoom frame), tablefood (new
//                       dishes on the tables), full (all four stations, every
//                       cook, mixed orders); quits
//   --tap-check         menu-expansion tap test (docs/v3-station-menus.md
//                       §11.6; with --skip-tutorial --money=1e12 on a fresh
//                       save): stages A, B (lassi), C (the kadai pad, 5
//                       tables) and D (kadai built, 3 cooks, L100 props;
//                       also from the kadai and annex views), one TAPCHECK
//                       line per world point,
//                       then "TAPCHECK fails=<n>"; quits with exit code n.
//                       In the family layout (after --renovate) only stage E
//                       runs: the hall's ghost waiter, waiter 4 and tables
//                       2-7, from the home view and the hall view
//   --time=P            day / night cycle phase 0..1 at start (0 = dawn,
//                       0.25 bright day, 0.62 dusk, 0.84 night); the cycle
//                       runs on from there once the tutorial is done
//   --capture=daynight  day / night review shots (with --skip-tutorial
//                       --money=N --shot-dir=DIR): the cycle frozen at
//                       daynight.shots dawn / day / dusk / night, a wide
//                       front view -> DIR/daynight_<band>.png and the home
//                       view -> DIR/daynight_<band>_home.png; quits
//   --capture=zoom      DIR/zoom_in.png (player zoom at camera.zoom_min on
//                       the chai counter) and DIR/zoom_out.png (zoom_max,
//                       the whole dhaba and parking); quits
//   --capture=munshi    Munshi-ji bust review (with --skip-tutorial
//                       --shot-dir=DIR): DIR/munshi_models.png (every pose
//                       glb side by side, front view, no rig: the pure
//                       models) and DIR/munshi_<pose>_<enter>.png, each bust
//                       pose x entrance (right, bottom, left = right with
//                       the box on the left, bottomright = bottom_right with
//                       the box on the right) with a sample line, shot
//                       mid-entrance (_mid) and settled; quits
//   --zoom-test         pinch / wheel / magnify test: synthetic
//                       InputEventScreenTouch + Drag pairs, wheel notches
//                       and InputEventMagnifyGesture through Input; checks
//                       the zoom direction, the anchor staying under the
//                       pinch midpoint / cursor, the limits, no tap, no
//                       drag-pan jump, no inertia; "ZOOMTEST fails=<n>",
//                       quits with exit code n (with --skip-tutorial)
//   --tap-zoom=M        --tap-check at player zoom M (min, max or a number)
//                       instead of the game zoom
//   (web: --capture=*, --tap-check, --tap-zoom, --zoom-test, --promo-check,
//    --shots and --shot-dir are the desktop harness: parsed, they print
//    "[main3] web: <flag> not supported" and change nothing.)
//   (--stats also prints arrivals/min, lorry vs bus, the bus-stop line, the
//    measured whole-order trips per order key, the demand shares, each
//    station's queue / pass and, at --quit-at, a [summary] line with run
//    averages, the order mix seen and the serves per dish + dish mismatches)
// Core and feel (build plan 2.7):
//   --reno-ready        Game.debug_reno_ready(): every counter built and at
//                       L100, the Family Dhaba unlocked (cash untouched);
//                       prints "[promo] renovation ready: dishes n/16 cost c"
//   --renovate-paid     --reno-ready, then a paid Game.renovate() (dhaba
//                       growth step 3: starts the timed construction; give
//                       cash with --money; --build-dur=SEC shortens it)
//   --renovate          --reno-ready, then Game.renovate(true) once the scene
//                       is up: the scene reloads (the production path) and
//                       the run goes on in the family layout
//   --move=nh48         --renovate, then on the reloaded scene
//                       debug_reno_ready() + move_highway("nh48", true): a
//                       second reload, the run goes on at NH 48
//   --signboard=N       Game.debug_set_signboard(N); prints
//                       "[game] signboard N cap <ramp cap>"
//   --claims=N          Game.debug_set_claims(N) (task claims so far)
//   --sessions=N        Game.debug_set_sessions(N) (--open=vip then prints
//                       "[offer] variant <v>")
//   --special=DISH|none|auto  the daily special: that dish (validated by
//                       Game), none, or the real rules (a debug run with flags
//                       has no special without --special or --date)
//   --phone=ID,ID,...   story: Simran's messages now (story.gd MESSAGES ids;
//                       debug builds)
//   --visit=N           story: the father's visit N (1-4; 4 = Holi) at the next calm
//   --event=on|off|auto the weekend baraat (debug runs with flags: off
//                       unless --event or --date)
//   --event-guests=N    N baraat guests counted at once
//   --event-claim       claims every done goal step, now and whenever one
//                       completes
//   --fx-log            Fx.debug_log on (spend flight log lines)
//   --promo-check       promotions end to end (with --fresh --skip-tutorial
//                       --money=1e12): renovate -> reload -> family checks,
//                       NH 48 -> reload -> NH 48 checks; one "PROMOCHECK
//                       <phase> <check> ok|FAIL|SKIP" line per check, then
//                       "PROMOCHECK fails=<n>"; quits with exit code n
//   Applied once per process (static, so they survive the promotion's scene
//   reload): --fresh, --skip-tutorial, --money; then the promotion flags,
//   one reload each; then, on the final scene only and in this order:
//   --buy, --signboard, --claims, --sessions, --special, --event,
//   --event-guests, --event-claim, --open, the checks (--tap-check,
//   --zoom-test, --promo-check, --capture). --arrivals, --stats, --window
//   and --quit-at count from the scene they run in.
//   Parsed elsewhere: --lang (Loc); --consent=ask|allow|deny|reset and
//   --sdk-test (Analytics); --date=YYYY-MM-DD and --away=SEC (Game);
//   --layout=family (Layout3: the family layout without a renovation);
//   --tray=N (Sim: every waiter carries N orders); --ads=nofill (Ads: the
//   stub never fills).

// const GfxQuality := preload("res://scripts/v3/core/gfx_quality.gd") -> the import (static getter below).
const SHADOW_DISTANCE = 60.0;
const AMBIENT_ENERGY = 0.40;
const SUN_ENERGY = 0.42;
/** Name board text area on dhaba_v3 (ART report): centre (3.8, 2.33, 10.112),
 *  2.4 x 0.44 m, facing +Z. Core and feel C8.2: two lines, "DHABA RUSH" (as
 *  big as before, raised) over the Hindi line (plan 5.5, BI fixed text). */
const NAME_BOARD_POS = Object.freeze(new Vector3(3.8, 2.42, 10.13));
const NAME_BOARD_TEXT = 'DHABA RUSH';
/** The Hindi line under it: its centre, cap / headline height (m), max width. */
const NAME_BOARD_HI_POS = Object.freeze(new Vector3(3.8, 2.20, 10.13));
const NAME_BOARD_HI_CAP = 0.11;
const NAME_BOARD_HI_MAX_W = 2.3;
const NAME_BOARD_HI_TEXT = 'ढाबा · होटल';
/** Rooftop signboard text (ART v3_exterior.SIGN_TEXT): text, centre (faces
 *  +Z), max width (m), cap height (m), colour. Board model only in the glb.
 *  Entry 3 (the small English line) is set per scene: Game's location line
 *  (NH 48 "RAJASTHANI DHABA"), else SIGN_EN_FAMILY after the renovation, else
 *  SIGN_EN_ROADSIDE (core and feel C8.2 / C6.3, plan 5.5). */
const SIGN_TEXT = [
  ['ढाबा रश', new Vector3(4.5, 4.36, -0.105), 2.6, 0.34, new Color('FFFFFF')],
  ['DHABA RUSH', new Vector3(4.5, 3.86, -0.105), 4.4, 0.44, new Color('FFD23F')],
  ['24 घंटे खुला', new Vector3(3.0, 3.36, -0.105), 2.3, 0.17, new Color('FFFFFF')],
  ['HOTEL & DHABA', new Vector3(6.0, 3.36, -0.105), 2.3, 0.17, new Color('FFFFFF')],
];
const SIGN_EN_INDEX = 3;
const SIGN_EN_ROADSIDE = 'HOTEL & DHABA';
const SIGN_EN_FAMILY = 'AC FAMILY HALL';
const SIGN_FONT_SIZE = 128;
/** Cap height / em of Baloo 2 (and the Devanagari headline height). */
const SIGN_CAP_EM = 0.68;
// home_view() = galla 1 focus + this (matches Director.GALLA_VIEW_OFFSET):
// Pinky, both table sets, galla 1 and most of galla 2 (fixer re-layout).
// UX fix D9: an alias; the home framing lives in CameraRig (HOME_OFFSET,
// HOME size, home_point()).
// const HOME_OFFSET := CameraRig.HOME_OFFSET -> static getter (CameraRig is in an import cycle).

// --- autopilot tuning (game seconds)
const AUTO_READ = 1.4;          // "reading" time after a line finished typing
const AUTO_TYPE_TIMEOUT = 9.0;  // line never reported typed -> tap anyway
const AUTO_HAND_SETTLE = 0.5;   // hand must be visible this long before a tap
const AUTO_TAP_GAP = 0.7;       // between two taps on the same target
const AUTO_MARKER_WAIT = 0.9;   // marker visible this long before tapping it
const AUTO_FALLBACK_AFTER = 3;  // real taps without progress before calling handlers
const AUTO_CLAIM_AFTER = 3.0;   // task ready this long before the autopilot claims
/** The first claim not before this long after the tutorial's free step began
 *  (ref: free step at 88.0, claimed at 136.5). */
const AUTO_CLAIM_NOT_BEFORE = 48.0;
/** Reference dwell per line (open -> dismissing tap, from the video). A tap
 *  at the dwell completes a line that is still typing; the next one advances.
 *  UX fix lines (lw*, lt*): 0.9 s + 0.25 s per word. Round 2 step 2: no L12
 *  (TASKS left the chain); L10 keeps its reference dwell (it gained "All your
 *  staff are in STAFF.", 11 words = 3.65 s by the rule). */
const AUTO_DWELL = {
  'l1': 7.4, 'l2': 2.0, 'l3': 2.8, 'l4': 5.1, 'l5': 2.0, 'l6': 2.0, 'l7': 2.0,
  'l8': 1.7, 'l9': 1.8, 'l10': 5.0,
  'lw1': 2.9, 'lw2': 2.65, 'lw3': 2.65, 'lt1': 2.9, 'lt2': 2.65,
  'l14': 4.4, 'l15': 4.3, 'l16': 4.4, 'l17': 3.0,
  // Step 4 (the cart): 0.9 s + 0.25 s per word, like the UX fix lines.
  'l1c': 7.4, 'g1': 3.4, 'g2': 2.65, 'g3': 3.15, 'shack_done': 3.65,
  // 9 Nov, the cart's L3 / L4 (Chhotu, the cash box): L3 / L4's dwell, so the
  // tutorial's beat times stay on the baseline.
  'l3c': 2.8, 'l4c': 5.1,
};
/** Reference reaction time per hand gate (hand shown -> tap, from the video);
 *  other gates use AUTO_HAND_SETTLE. */
const AUTO_HAND_DWELL = {
  'tap_out': 2.4, 'hire': 1.0, 'close_galla': 1.0, 'bubble': 1.0, 'vip': 1.5,
  'build_btn': 2.0, 'build_row': 1.0, 'build_close': 1.3,
  'tap_staff': 1.0, 'hire_waiter': 1.0, 'close_waiters': 1.0, 'tap_table': 1.0, 'add_table': 1.0,
  'grow_btn': 2.0, 'grow_row': 1.0, 'grow_site': 1.0,
};
/** Free-play purchases the reference player made (seconds after the
 *  tutorial's free step began, action; ref: free step at 88.0 s). */
const AUTO_FREE_SCRIPT = [
  [17.9, 'open_galla'], [18.9, 'galla_upgrade_0'], [20.4, 'close_panel'],
  [32.3, 'open_chai'], [33.0, 'processing'], [34.6, 'level_up'], [35.4, 'level_up'], [39.6, 'close_sheet'],
  [41.6, 'open_galla'], [42.6, 'galla_upgrade_0'], [43.6, 'galla_upgrade_1'], [45.6, 'close_panel'],
];

/** Menu-expansion + station-menus models (docs/v3-station-menus.md §10.1)
 *  and the core-and-feel models of build plan section 4 (props, buildings,
 *  people, NH 48 dishes); --capture=menu lists the missing ones. */
const MENU_MODELS = ['lassi_station', 'kadai_station', 'pass_lassi', 'pass_bhurji', 'pass_dal',
  'pass_coffee', 'pass_green_tea', 'pass_kesar_doodh', 'pass_naan', 'pass_keema_paratha', 'pass_kulcha',
  'pass_chaas', 'pass_mango_lassi', 'pass_patiala', 'pass_paneer', 'pass_chole',
  'prop_coffee_kettle', 'prop_green_tea_jar', 'prop_milk_can', 'prop_naan_basket', 'prop_keema_pot',
  'prop_kulcha_board', 'prop_chaas_jug', 'prop_mango_crate', 'prop_patiala_glass', 'prop_dal_handi',
  'prop_paneer_block', 'prop_chole_sack',
  'lassi_wala', 'bhurji_wala', 'dal_wala', 'neetu', 'bittu', 'kallu',
  'seats_board', 'plate_stool', 'tray_wide', 'family_hall', 'family_table', 'hoarding', 'tv_set',
  'dog_sit', 'bus_baraat', 'deco_baraat', 'camel_cart', 'pass_kulhad',
  'trav_elder', 'trav_sardar', 'trav_farmer', 'trav_techie', 'trav_baraati_m', 'trav_baraati_f',
  'gopal', 'lakhan', 'balwant', 'sonu',
  'pass_missi_roti', 'pass_lahsun_roti', 'pass_baati', 'pass_rabri', 'pass_dal_baati', 'pass_gatte',
  'pass_ker_sangri', 'pass_laal_maas', 'pass_shikanji'];

/** --consent=ask: game time the consent card was first seen open, and when
 *  the autopilot tapped ALLOW (-1 = not yet). */
const AUTO_CONSENT_DWELL = 1.5;
const AUTO_CONSENT_RETRY = 1.0;

// ================================================================ app audio
/** Master bus level while in the foreground (dB) and the fade back in. */
const APP_AUDIO_DB = 0.0;
const APP_AUDIO_SILENT_DB = -80.0;
const APP_AUDIO_FADE_IN = 0.35;

export class Main3 extends Node3D {
  static get GfxQuality() { return GfxQuality; }
  static SHADOW_DISTANCE = SHADOW_DISTANCE;
  static AMBIENT_ENERGY = AMBIENT_ENERGY;
  static SUN_ENERGY = SUN_ENERGY;
  static NAME_BOARD_POS = NAME_BOARD_POS;
  static NAME_BOARD_TEXT = NAME_BOARD_TEXT;
  static NAME_BOARD_HI_POS = NAME_BOARD_HI_POS;
  static NAME_BOARD_HI_CAP = NAME_BOARD_HI_CAP;
  static NAME_BOARD_HI_MAX_W = NAME_BOARD_HI_MAX_W;
  static NAME_BOARD_HI_TEXT = NAME_BOARD_HI_TEXT;
  static SIGN_TEXT = SIGN_TEXT;
  static SIGN_EN_INDEX = SIGN_EN_INDEX;
  static SIGN_EN_ROADSIDE = SIGN_EN_ROADSIDE;
  static SIGN_EN_FAMILY = SIGN_EN_FAMILY;
  static SIGN_FONT_SIZE = SIGN_FONT_SIZE;
  static SIGN_CAP_EM = SIGN_CAP_EM;
  static get HOME_OFFSET() { return CameraRig.HOME_OFFSET; }
  static AUTO_READ = AUTO_READ;
  static AUTO_TYPE_TIMEOUT = AUTO_TYPE_TIMEOUT;
  static AUTO_HAND_SETTLE = AUTO_HAND_SETTLE;
  static AUTO_TAP_GAP = AUTO_TAP_GAP;
  static AUTO_MARKER_WAIT = AUTO_MARKER_WAIT;
  static AUTO_FALLBACK_AFTER = AUTO_FALLBACK_AFTER;
  static AUTO_CLAIM_AFTER = AUTO_CLAIM_AFTER;
  static AUTO_CLAIM_NOT_BEFORE = AUTO_CLAIM_NOT_BEFORE;
  static AUTO_DWELL = AUTO_DWELL;
  static AUTO_HAND_DWELL = AUTO_HAND_DWELL;
  static AUTO_FREE_SCRIPT = AUTO_FREE_SCRIPT;

  sim = null;
  camera_rig = null;
  world_input = null;
  ui = null;
  dialogue = null;
  director = null;
  munshi_notes = null;
  sun = null;
  env = null;
  fairy_lights = null;
  day_night = null;
  low_tier = false;
  _time_force = -1.0;
  _zoom_test = false;
  _tap_zoom = '';
  _tap_mult = CameraRig.GAME;

  _game_t = 0.0;
  _skip_tutorial = false;
  _shots = [];
  _shot_dir = 'user://shots';
  _quit_at = -1.0;
  _quitting = false;
  _open_at_start = '';
  _stats_every = 0.0;
  _stats_next = 0.0;
  _buy = [];
  _capture = '';
  /** --stats run averages: time-weighted mean galla line, arrivals at the last print. */
  _line_area = 0.0;
  _line_time = 0.0;
  _arr_last = 0;
  _arr_last_t = 0.0;
  _busq_max = 0;
  _busq_wait_max = 0.0;
  _arrivals_force = -1.0;
  /** --window: length (sim s), start snapshot (-1 = not started) and done flag. */
  _window = 0.0;
  _win_t0 = -1.0;
  _win_arr0 = 0;
  _win_lost0 = 0;
  _win_fw_sum0 = 0.0;
  _win_fw_n0 = 0;
  _win_buses0 = 0;
  _win_bus_riders0 = 0;
  _win_done = false;

  _tap_check = false;
  static MENU_MODELS = MENU_MODELS;

  // --- core and feel debug flags (build plan 2.7). Static: they survive the
  // promotion's get_tree().reload_current_scene() (one process = one run).
  /** --fresh / --skip-tutorial / --money / --reno-ready already applied. */
  static _once_done = false;
  /** Promotion steps still to run, one per scene: "renovate", "move:<id>". */
  static _promo_steps = [];
  /** --promo-check: the phase the next scene runs (1 = the first scene) and the
   *  fails so far. */
  static _pc_phase = 1;
  static _pc_fails = 0;
  /** session_settings is sent once per app start, not again after a reload. */
  static _session_settings_sent = false;
  /** A final scene ran its debug flags (_start_debug_flags): a later scene (a
   *  promotion reload) does not apply the one-shot flags (--buy, --open, the
   *  game-state flags) again (plan 2.7). */
  static _final_done = false;
  /** Step 4: the game clock carried over a promotion's reload (the tutorial's
   *  shack beat reloads mid-run; logs keep one timeline). -1 = none. */
  static _game_t_carry = -1.0;
  /** This scene only runs a promotion flag's step and reloads (debug). */
  _promo_scene = false;
  /** The promoted signal arrived: this scene is about to be replaced. */
  _reloading = false;
  _promo_check = false;
  _fx_log = false;
  _signboard_n = -1;
  _claims_n = -1;
  _sessions_n = -1;
  _special_arg = '';
  /** Story (4 Nov): --phone=id,id,... sends Simran's messages at start (debug). */
  _phone_arg = '';
  _event_mode = '';
  _event_guests = -1;
  _event_claim = false;
  /** The two sign lines set this scene (C8.2 / C6.3): name board Hindi, rooftop English. */
  _sign_hi = '';
  _sign_en = '';
  /** --window extras: passed and takings (sales only: lifetime earnings minus
   *  rewards) and baraat guests at the window start. */
  _win_passed0 = 0;
  _win_life0 = 0.0;
  _win_reward0 = 0.0;
  _win_event0 = 0;
  _rewards_seen = 0.0;

  _auto = false;
  _auto_next = 0.0;
  _auto_sig = '';
  _auto_tries = 0;
  _auto_line = '';
  _auto_line_t = 0.0;
  _auto_typed_t = -1.0;
  _auto_hand_since = -1.0;
  _auto_marker_t = 0.0;
  _auto_ready_t = -1.0;
  _auto_free_i = 0;
  _auto_done_t = -1.0;
  _auto_drag_done = false;
  _auto_log_step = '';
  /** Game time the tutorial's free step was first entered (-1 = not yet). */
  _auto_free_t0 = -1.0;
  _auto_home_checked = false;
  static AUTO_CONSENT_DWELL = AUTO_CONSENT_DWELL;
  static AUTO_CONSENT_RETRY = AUTO_CONSENT_RETRY;
  _auto_card_t = -1.0;
  _auto_card_tap_t = -1.0;
  /** 0 = not answered yet, 1 = ALLOW tapped, 2 = answered by its handler. */
  _auto_card_stage = 0;

  _ready() {
    if (Main3._game_t_carry >= 0.0) {
      this._game_t = Main3._game_t_carry;
      Main3._game_t_carry = -1.0;
    }
    this._parse_cmdline();
    this._detect_tier();
    // B1: the sound level this app should have now (see _app_audio_on). Already
    // back in front: the "back" notice went to the old scene, so sound is on.
    // (An ad still open keeps the bus muted through Ads' MUTE flag anyway.)
    if (!this._app_audio_on && DisplayServer.window_is_focused()) {
      this._app_audio_on = true;
    }
    AudioServer.set_bus_volume_db(0, this._app_audio_on ? APP_AUDIO_DB : APP_AUDIO_SILENT_DB);
    Refs.world = this;
    // Core and feel C6.1 / C6.3 (production): a renovation or a move resets
    // Game, which saves and emits promoted; this scene then reloads.
    if (Game.has_signal('promoted') && !Game.is_connected('promoted', this.cb('_on_promoted'))) {
      Game.connect('promoted', this.cb('_on_promoted'));
    }
    // Friend visits step 2: Game swapped the dhaba (a friend's in, or the
    // player's own back); the scene reloads exactly as for a promotion.
    if (Game.has_signal('visit_changed') && !Game.is_connected('visit_changed', this.cb('_on_visit_changed'))) {
      Game.connect('visit_changed', this.cb('_on_visit_changed'));
    }
    const visiting = Game.has_method('visiting') && bool(Game.call('visiting'));
    this._build_environment();

    // Modules: Refs first, then into the tree (Sim builds the world in _ready).
    this.camera_rig = new CameraRig();
    Refs.camera = this.camera_rig;
    this.sim = new Sim();
    this.sim.name = 'Sim';
    Refs.sim = this.sim;
    this.world_input = new WorldInput();
    this.world_input.name = 'WorldInput';
    this.world_input.camera_rig = this.camera_rig;
    Refs.world_input = this.world_input;
    this.ui = new UiRoot();
    this.ui.name = 'UiRoot';
    Refs.ui = this.ui;
    this.dialogue = new DialogueBox();
    this.dialogue.name = 'DialogueBox';
    Refs.dialogue = this.dialogue;
    // A friend's dhaba has no tutorial, no notes from Rani and no father's
    // visits: those nodes are not made (Refs.director is cleared, it still
    // pointed at the old scene's).
    Refs.director = null;
    if (!visiting) {
      this.director = new Director();
      this.director.name = 'Director';
      Refs.director = this.director;
    }

    this.add_child(this.sim);
    this.add_child(this.camera_rig);
    // The Director snaps its own intro view; free play starts on the gallas
    // (the same view the tutorial's transfer ends on).
    this.camera_rig.snap(Game.is_tutorial_done() ? Main3.home_view() : Layout3.CAM_START,
      Game.is_tutorial_done() ? CameraRig.HOME : CameraRig.GAME);
    this._prewarm_puff_shader();
    this.add_child(this.world_input);
    this.add_child(this.ui);
    Refs.hud = this.ui.hud;
    this.add_child(this.dialogue);
    if (visiting) {
      this.world_input.taps_enabled = false;   // pan and zoom stay; nothing opens
    } else {
      this.add_child(this.director);
      this.munshi_notes = new MunshiNotes();
      this.munshi_notes.name = 'MunshiNotes';
      this.add_child(this.munshi_notes);
      // Story (4 Nov): Simran's father's visits.
      const visits = new FatherVisits();
      visits.name = 'FatherVisits';
      this.add_child(visits);
    }
    const signs = this._sign_lines();
    this._sign_hi = str(signs[0]);
    this._sign_en = str(signs[1]);
    // Dhaba growth (6 Nov): the cart and the shack have no dhaba front, so no
    // "DHABA RUSH" board over the door and no rooftop signboard text.
    if (Layout3.stage_id() === 'dhaba') {
      this._add_name_board();
      this._add_signboard();
    }
    print(fmt('[main3] signs: %s | %s', this._sign_hi, this._sign_en));
    this.fairy_lights = new FairyLights();
    this.fairy_lights.name = 'FairyLights';
    this.add_child(this.fairy_lights);
    const strings = int(this.fairy_lights.attach(this.sim));
    this.day_night = new DayNight();
    this.day_night.name = 'DayNight';
    this.day_night.forced = this._time_force;
    this.day_night.low = this.low_tier;
    this.add_child(this.day_night);
    this.day_night.setup(this.env, this.sun, this.sim, this.fairy_lights);
    if (Game.is_tutorial_done()) {
      this.sim.prewarm(6);   // returning player: travellers already on their way in
    }
    if (OS.is_debug_build() && OS.get_cmdline_user_args().has('--traffic-debug') && this.sim.traffic != null) {  // lint-ok: dict-has
      this.sim.traffic.debug_overlaps = true;
    }
    if (this._promo_scene) {
      // Debug: this scene only runs the next promotion flag, then reloads.
      this.call_deferred('_run_promo_step');
    } else {
      this._start_debug_flags();
    }
    // web: the --shots folder (DirAccess.make_dir_recursive_absolute(_globalize(_shot_dir))) is not made: --shots is not supported.
    print(fmt('[main3] ready (low_tier=%s, auto=%s, shots=%d, fairy strings=%d, graphics=%s, max_fps=%d)',
      this.low_tier, this._auto, this._shots.size(), strings, GfxQuality.mode(), Engine.max_fps));
    // Soft launch analytics: the settings this session plays with (language,
    // graphics, sound), for splitting the funnel by them. Once per app start
    // (a promotion reloads this scene within the same session).
    if (!Main3._session_settings_sent) {
      Main3._session_settings_sent = true;
      const loc = this.get_node_or_null('/root/Loc');
      Analytics.event('session_settings', {
        'lang': loc != null ? str(loc.get('lang')) : 'en',
        'gfx': GfxQuality.mode(), 'low': this.low_tier, 'music': Sfx.music_on, 'sound': Sfx.sound_on,
      });
    }
  }

  /** The final scene's debug flags (plan 2.7 order): --arrivals, --stats and
   *  --window measure from this scene's start (as in 0.3.7); --buy, then the
   *  game-state flags, then --open run in one deferred sequence; the checks and
   *  captures start deferred as before. */
  _start_debug_flags() {
    Main3._final_done = true;
    if (this._arrivals_force > 0.0) {
      this.sim.debug_arrivals_tpm = this._arrivals_force;
    }
    if (this._window > 0.0 && Game.has_signal('reward_added')) {
      Game.reward_added.connect(this.cb('_on_reward_seen'));
    }
    if (this._fx_log) {
      if ('debug_log' in Fx) {
        Fx.set('debug_log', true);
        print('[main3] --fx-log: Fx.debug_log on');
      } else {
        print('[main3] --fx-log: SKIP (no Fx.debug_log)');
      }
    }
    if (!this._buy.is_empty() || this._open_at_start !== '' || this._has_state_flags()) {
      this.call_deferred('_debug_sequence');
    }
    // web: the --capture=* runs (free / lorry / bus / tray / menu / daynight / zoom / munshi) are left out (desktop screenshot harness; _capture stays "").
    // web: --zoom-test (_run_zoom_test) and --tap-check (_run_tap_check) are left out (desktop test harness; never set).
    if (this._auto) {
      this.dialogue.line_typed.connect(this.cb('_on_auto_line_typed'));
      this.ui.panel_opened.connect((n) => print(fmt('[auto] %.2f panel opened: %s', this._game_t, n)));
      this.ui.panel_closed.connect((n) => print(fmt('[auto] %.2f panel closed: %s', this._game_t, n)));
      this.ui.button_pressed.connect((b) => print(fmt('[auto] %.2f button: %s', this._game_t, b)));
      this.dialogue.line_started.connect((l) => print(fmt('[auto] %.2f line %s', this._game_t, l)));
    }
    // web: --promo-check (_run_promo_check) is left out (desktop test harness; never set).
  }

  _process(delta) {
    this._game_t += delta;
    if (this._promo_scene) {
      return;   // debug: a promotion flag's scene; it reloads in a moment
    }
    // web: --shots (_take_shot at the listed game times) is left out (desktop screenshot harness; _shots stays empty).
    if (this._auto) {
      this._auto_tick(delta);
    }
    // (--window no longer needs --stats: it ticks on its own.)
    if (this._window > 0.0 && !this._win_done) {
      this._tick_window();
    }
    if (this._stats_every > 0.0) {
      if (!Game.sim_paused) {
        this._line_area += this.sim.avg_galla_line() * delta;
        this._line_time += delta;
      }
      this._busq_max = maxi(this._busq_max, this.sim.bus_line.size());
      this._busq_wait_max = maxf(this._busq_wait_max, this.sim.bus_wait_oldest());
      if (this._game_t >= this._stats_next) {
        this._stats_next = this._game_t + this._stats_every;
        this._print_stats();
      }
    }
    if (this._quit_at > 0.0 && this._game_t >= this._quit_at && !this._quitting) {
      this._quitting = true;
      if (this._stats_every > 0.0) {
        this._print_summary();
      }
      print(fmt('[main3] quit at game time %.2f (tutorial step: %s)', this._game_t, this._dir_step()));
      Game.save_game();
      // web: SceneTree.quit() stops the frame loop (engine.js) instead of ending a process.
      this.get_tree().quit();
    }
  }

  _notification(what) {
    if (what === NOTIFICATION_WM_GO_BACK_REQUEST) {
      // quit_on_go_back is off, so Android back comes here. UiRoot answers
      // every back: it closes the top popup / panel / sheet, else asks
      // "LEAVE THE DHABA?" (docs/launch/release.md §4.7). The old "press
      // back twice" toast fallback was never reached and is gone (C1).
      if (this.ui != null) {
        this.ui.handle_back();
      }
      return;
    }
    switch (what) {
      // Soft launch audio pass: silent while the app is in the background
      // (home button, another app, a full-screen ad, the store sheet). On a
      // phone losing focus counts too (notification shade, system dialogs);
      // on desktop it does not, so a dev build keeps playing behind the
      // editor.
      case NOTIFICATION_APPLICATION_PAUSED:
        this.set_app_audio(false);
        break;
      case NOTIFICATION_APPLICATION_RESUMED:
        this.set_app_audio(true);
        break;
      case NOTIFICATION_APPLICATION_FOCUS_OUT:
        if (OS.has_feature('mobile')) {
          this.set_app_audio(false);
        }
        break;
      case NOTIFICATION_APPLICATION_FOCUS_IN:
        if (OS.has_feature('mobile')) {
          this.set_app_audio(true);
        }
        break;
      case NOTIFICATION_WM_CLOSE_REQUEST:
        this._session_end('close');
        break;
    }
  }

  // ================================================================ app audio
  static APP_AUDIO_DB = APP_AUDIO_DB;
  static APP_AUDIO_SILENT_DB = APP_AUDIO_SILENT_DB;
  static APP_AUDIO_FADE_IN = APP_AUDIO_FADE_IN;

  // Static (audit 4 Dec 2026, B1): survives the scene reload after a build, a
  // move or a visit. A full-screen ad (FINISH NOW) pauses the app; its reward
  // reloads the scene, and the "back" notification may land on the old scene
  // (whose fade never runs) or on the new one (which used to start out "on" and
  // ignore it), leaving the game silent. _ready() applies this level again.
  static _app_audio_on_s = true;
  get _app_audio_on() { return Main3._app_audio_on_s; }
  set _app_audio_on(v) { Main3._app_audio_on_s = v; }
  _app_audio_tw = null;

  /** Background silence on the Master bus VOLUME (Ads mutes the same bus with
   *  its MUTE flag while an ad is open and restores that flag itself, so the
   *  two never undo each other). Sfx's music and sound toggles stay as they
   *  are; the music keeps its place and fades back in. */
  set_app_audio(on) {
    if (on === this._app_audio_on) {
      return;
    }
    this._app_audio_on = on;
    if (this._app_audio_tw != null && this._app_audio_tw.is_valid()) {
      this._app_audio_tw.kill();
    }
    if (!on) {
      AudioServer.set_bus_volume_db(0, APP_AUDIO_SILENT_DB);
      return;
    }
    AudioServer.set_bus_volume_db(0, -30.0);
    this._app_audio_tw = this.create_tween();
    this._app_audio_tw.tween_method(this.cb('_set_master_db'), -30.0, APP_AUDIO_DB, APP_AUDIO_FADE_IN);
  }

  app_audio_on() {
    return this._app_audio_on;
  }

  _set_master_db(db) {
    AudioServer.set_bus_volume_db(0, db);
  }

  /** Soft launch analytics: the player closed the window. (A LEAVE on the back
   *  question sends its own session_end {reason: back} from UiRoot.)
   *  Backgrounding is Analytics' app_background; GameAnalytics also ends its
   *  own session there. */
  _session_end(reason) {
    Analytics.event('session_end', {
      'reason': reason, 'app_sec': int(float(Time.get_ticks_msec()) / 1000.0),
      'tutorial_done': Game.is_tutorial_done(),
    });
  }

  /** Free-play camera target: both gallas, their lines and the gate in view
   *  (CameraRig.home_point(); free play starts on it at CameraRig.HOME). */
  static home_view() {
    return CameraRig.home_point();
  }

  /** Game time (scaled by --speed) since the scene started. */
  game_time() {
    return this._game_t;
  }

  // ================================================================ build
  /** Graphics tier (GfxQuality: Settings GRAPHICS AUTO / HIGH / LOW). AUTO keeps
   *  the 0.3 rule (a phone with < 4.5 GB RAM is low tier); weak GPUs only count
   *  when GfxQuality.AUTO_WEAK_GPU is on (off, see there). */
  _detect_tier() {
    this.low_tier = GfxQuality.is_low();
    this._apply_viewport_quality();
  }

  /** Applies the GRAPHICS setting live (Settings): MSAA and 3D scale of the
   *  world view, the frame cap, sun shadows and DayNight's LOW light balance;
   *  Munshi-ji's bust follows when it next renders. */
  apply_graphics() {
    this.low_tier = GfxQuality.is_low();
    this._apply_viewport_quality();
    if (this.sun != null) {
      this.sun.shadow_enabled = !this.low_tier;
    }
    if (this.day_night != null) {
      this.day_night.set_low(this.low_tier);
    }
    print(fmt('[main3] graphics %s (low_tier=%s, max_fps=%d)', GfxQuality.mode(), this.low_tier, Engine.max_fps));
  }

  _apply_viewport_quality() {
    const vp = this.get_viewport();
    const msaa = int(ProjectSettings.get_setting('rendering/anti_aliasing/quality/msaa_3d', Viewport.MSAA_2X));
    vp.msaa_3d = this.low_tier ? Viewport.MSAA_DISABLED : msaa;
    const win = DisplayServer.window_get_size();
    vp.scaling_3d_scale = GfxQuality.scale_3d(this.low_tier, float(win.x) * float(win.y));
    // LOW: the 30 fps battery saver (GfxQuality.LOW_MAX_FPS).
    Engine.max_fps = GfxQuality.max_fps(this.low_tier);
  }

  _build_environment() {
    this.env = new Environment();
    this.env.background_mode = Environment.BG_COLOR;
    this.env.background_color = new Color(0.60, 0.74, 0.50);
    this.env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR;
    this.env.ambient_light_color = new Color(0.96, 0.96, 0.94);
    // Tuned down 2026-10-19 after "looks very bright": the palette atlas already
    // carries the colour, so light should sit near 1.0 combined, not ~1.25.
    this.env.ambient_light_energy = AMBIENT_ENERGY;
    this.env.tonemap_mode = Environment.TONE_MAPPER_LINEAR;
    const we = new WorldEnvironment();
    we.name = 'WorldEnvironment';
    we.environment = this.env;
    this.add_child(we);

    // Same direction as the Blender review renders (SUN_TO_LIGHT_BL).
    this.sun = new DirectionalLight3D();
    this.sun.name = 'Sun';
    this.sun.rotation_degrees = new Vector3(-50.0, -45.0, 0.0);
    this.sun.light_color = new Color(1.0, 0.95, 0.86);
    this.sun.light_energy = SUN_ENERGY;
    this.sun.shadow_enabled = !this.low_tier;
    this.sun.shadow_opacity = 0.5;
    this.sun.shadow_blur = 1.0;
    this.sun.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL;
    this.sun.directional_shadow_max_distance = SHADOW_DISTANCE;
    this.add_child(this.sun);
  }

  _add_name_board() {
    const l = new Label3D();
    l.name = 'NameBoard';
    l.text = NAME_BOARD_TEXT;
    l.font = load('res://ui/main_font.tres');
    l.font_size = 96;
    l.pixel_size = 0.0028;
    l.outline_size = 14;
    l.modulate = new Color(1.0, 0.86, 0.32);
    l.outline_modulate = new Color(0.35, 0.08, 0.06);
    l.position = NAME_BOARD_POS;
    l.shaded = false;
    l.double_sided = false;
    l.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    this.add_child(l);
    // C8.2: the Hindi line under it ("ढाबा · होटल"; NH 48 "राजस्थानी ढाबा ·
    // होटल"), same colours, fixed text (never translated).
    const h = new Label3D();
    h.name = 'NameBoardHi';
    h.text = this._sign_hi;
    h.font = l.font;
    h.font_size = 96;
    let px = NAME_BOARD_HI_CAP / (SIGN_CAP_EM * 96.0);
    if (h.font != null) {
      const w = h.font.get_string_size(this._sign_hi, HORIZONTAL_ALIGNMENT_LEFT, -1, 96).x;
      if (w > 0.0) {
        px = minf(px, NAME_BOARD_HI_MAX_W / w);
      }
    }
    h.pixel_size = px;
    h.outline_size = 14;
    h.modulate = l.modulate;
    h.outline_modulate = l.outline_modulate;
    h.position = NAME_BOARD_HI_POS;
    h.shaded = false;
    h.double_sided = false;
    h.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    h.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    this.add_child(h);
  }

  /** Hindi + English text on ART's rooftop signboard (board only in dhaba_v3).
   *  The small English line (SIGN_EN_INDEX) is this scene's _sign_en (C8.2). */
  _add_signboard() {
    const font = load('res://ui/main_font.tres');
    for (let i = 0; i < SIGN_TEXT.size(); i++) {
      const e = SIGN_TEXT[i];
      const text = i === SIGN_EN_INDEX ? this._sign_en : str(e[0]);
      const l = new Label3D();
      l.name = 'Sign_' + str(this.get_child_count());
      l.text = text;
      l.font = font;
      l.font_size = SIGN_FONT_SIZE;
      const cap = float(e[3]);
      let px = cap / (SIGN_CAP_EM * float(SIGN_FONT_SIZE));
      if (font != null) {
        const w = font.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, SIGN_FONT_SIZE).x;
        if (w > 0.0) {
          px = minf(px, float(e[2]) / w);
        }
      }
      l.pixel_size = px;
      l.outline_size = 18;
      l.modulate = e[4];
      l.outline_modulate = new Color(0.24, 0.05, 0.06);
      l.position = e[1];
      l.shaded = false;
      l.double_sided = false;
      if (i === SIGN_EN_INDEX) {
        l.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
      }
      l.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
      this.add_child(l);
    }
  }

  /** C8.2 / C6.3 (plan 5.5, BI fixed text): [name board Hindi line, rooftop
   *  English small line] for this scene: Game.location_signs() (NH 48) when it
   *  has them, else the layout's lines (by name: W1-CORE's Game, rule 5). */
  _sign_lines() {
    let signs = {};
    if (Game.has_method('location_signs')) {
      const v = Game.call('location_signs');
      if (is_dict(v)) {
        signs = v;
      }
    }
    let hi = str(dget(signs, 'sign_hi', ''));
    if (hi === '') {
      hi = NAME_BOARD_HI_TEXT;
    }
    let en = str(dget(signs, 'sign_en', ''));
    if (en === '') {
      en = this._layout_variant() === 'family' ? SIGN_EN_FAMILY : SIGN_EN_ROADSIDE;
    }
    return [hi, en];
  }

  /** The layout this scene shows, resolved as Layout3 and the Sim do: "family"
   *  with a debug run's --layout=family, else Game.layout_variant() (W1-CORE,
   *  by name: "family" after the renovation), else "roadside". */
  _layout_variant() {
    if (OS.is_debug_build() && OS.get_cmdline_user_args().has('--layout=family')) {  // lint-ok: dict-has
      return 'family';
    }
    if (Game.has_method('layout_variant')) {
      return str(Game.call('layout_variant'));
    }
    return 'roadside';
  }

  // ================================================================ promotions (core and feel C6.1 / C6.3)
  /** Production, every build: Game reset itself for a renovation or a move and
   *  saved (W1-CORE's _promote_reset). The old scene must not run another frame
   *  on the reset state, so it stops here and the whole scene reloads: the Sim,
   *  the world and the UI rebuild from Game's state, as for a loaded save. */
  /** The tutorial step for debug prints ("-" in a friend's dhaba: no Director). */
  _dir_step() {
    return this.director != null && is_instance_valid(this.director) ? this.director.current_step() : '-';
  }

  /** Friend visits step 2: same reload as a promotion. */
  _on_visit_changed(on) {
    this._on_promoted(on ? 'visit_in' : 'visit_out', 0);
  }

  _on_promoted(kind, count) {
    if (this._reloading) {
      return;
    }
    this._reloading = true;
    Main3._game_t_carry = this._game_t;
    print(fmt('[promo] %s %d: reloading scene', kind, count));
    const tree = this.get_tree();
    if (tree == null) {
      return;
    }
    if (tree.current_scene != null) {
      tree.current_scene.process_mode = Node.PROCESS_MODE_DISABLED;
    }
    // UiRoot turns the root viewport's 3D off while STAFF / BUILD cover the
    // screen; the root Window survives the reload and the disabled old UiRoot
    // never turns it back on, so the new scene would draw no world.
    const vp = this.get_viewport();
    if (vp != null) {
      vp.disable_3d = false;
    }
    tree.call_deferred('reload_current_scene');
  }

  /** Debug (--reno-ready, --renovate, --move, --promo-check): every counter
   *  built and at L100 (Game.debug_reno_ready, by name; cash untouched) and the
   *  plan 2.7 line. False when this build's Game lacks it. */
  _reno_ready_now() {
    if (!Game.has_method('debug_reno_ready')) {
      print('[main3] reno-ready: SKIP (no Game.debug_reno_ready)');
      return false;
    }
    Game.call('debug_reno_ready');
    const rs = this._game_dict('renovation_state');
    print(fmt('[promo] renovation ready: dishes %d/%d cost %.2f', int(dget(rs, 'dishes', 0)),
      int(dget(rs, 'dishes_total', 0)), float(dget(rs, 'cost', 0.0))));
    return true;
  }

  /** Debug: the next promotion flag's step on this scene, once it is up (two
   *  frames: the Sim and the UI are in the tree). Game's promoted signal then
   *  reloads the scene and the next scene goes on. When the step cannot run
   *  (an API missing in this build, a refusal) this scene becomes the final one. */
  async _run_promo_step() {
    await this.get_tree().process_frame.wait();
    if (!is_instance_valid(this)) return;
    await this.get_tree().process_frame.wait();
    if (!is_instance_valid(this)) return;
    if (Main3._promo_steps.is_empty()) {
      this._promo_scene = false;
      this._start_debug_flags();
      return;
    }
    const step = str(Main3._promo_steps.pop_front());
    let ok = false;
    if (step === 'renovate') {
      if (Game.has_method('renovate')) {
        ok = bool(Game.call('renovate', true));
      }
    } else if (step === 'renovate_paid') {
      ok = bool(Game.call('renovate', false));
      print(fmt('[main3] paid renovation: %s, job %s', str(ok), str(Game.call('build_job'))));
    } else if (step.begins_with('move:')) {
      if (Game.has_method('move_highway')) {
        this._reno_ready_now();
        ok = bool(Game.call('move_highway', step.substr(5), true));
      }
    }
    if (ok && this._reloading) {
      return;
    }
    print(fmt('[main3] promotion flag %s: %s; this scene is the final one', step,
      ok ? 'no reload' : (Game.has_method('renovate') ? 'refused' : 'SKIP (no promotion API in this build)')));
    Main3._promo_steps.clear();
    this._promo_scene = false;
    this._start_debug_flags();
  }

  // web: _run_promo_check (--promo-check: renovate -> reload -> family checks -> NH 48) left out: desktop test harness that quits with an exit code.
  // web: _pc (one PROMOCHECK line + fail count) left out with --promo-check.
  // web: _pc_skip (a PROMOCHECK SKIP line) left out with --promo-check.
  // web: _pc_end (PROMOCHECK fails=<n>, quit with exit code n) left out with --promo-check.
  // web: _pc_needs (SKIP lines for missing Game methods) left out with --promo-check.
  // web: _promo_check_1 (phase 1: renovation) left out with --promo-check.
  // web: _promo_check_2 (phase 2: family layout checks, then NH 48) left out with --promo-check.
  // web: _promo_check_3 (phase 3: NH 48 checks) left out with --promo-check.

  /** A Game method returning a Dictionary, by name ({} when missing). */
  _game_dict(m, args = []) {
    if (!Game.has_method(m)) {
      return {};
    }
    const v = Game.callv(m, args);
    if (is_dict(v)) {
      return v;
    }
    return {};
  }

  // ================================================================ debug flags
  /** Every scene parses the flags again (a promotion reloads it); --fresh,
   *  --skip-tutorial, --money, --reno-ready and the promotion steps are applied
   *  only on the first scene of the process (static _once_done). */
  _parse_cmdline() {
    if (!OS.is_debug_build()) {
      return;
    }
    const first = !Main3._once_done;
    let money = -1.0;
    let reno_ready = false;
    const steps = [];
    for (const arg of OS.get_cmdline_user_args()) {
      if (arg === '--fresh') {
        if (first) {
          Game.wipe_save();
        }
      } else if (arg === '--reno-ready') {
        reno_ready = true;
      } else if (arg === '--renovate') {
        reno_ready = true;
        if (!steps.has('renovate')) {  // lint-ok: dict-has
          steps.push_front('renovate');
        }
      } else if (arg === '--renovate-paid') {
        // Dhaba growth step 3: a paid (timed) renovation, as the BUILD button
        // starts it (give cash with --money).
        reno_ready = true;
        steps.append('renovate_paid');
      } else if (arg.begins_with('--move=')) {
        reno_ready = true;
        if (!steps.has('renovate')) {  // lint-ok: dict-has
          steps.push_front('renovate');
        }
        steps.append('move:' + arg.get_slice('=', 1));
      } else if (arg.begins_with('--signboard=')) {
        this._signboard_n = maxi(0, int(arg.get_slice('=', 1)));
      } else if (arg.begins_with('--claims=')) {
        this._claims_n = maxi(0, int(arg.get_slice('=', 1)));
      } else if (arg.begins_with('--sessions=')) {
        this._sessions_n = maxi(0, int(arg.get_slice('=', 1)));
      } else if (arg.begins_with('--special=')) {
        this._special_arg = arg.get_slice('=', 1);
      } else if (arg.begins_with('--phone=')) {
        this._phone_arg = arg.get_slice('=', 1);
      } else if (arg.begins_with('--visit=')) {
        FatherVisits.debug_visit = clampi(int(arg.get_slice('=', 1)), 1, 4);
      } else if (arg.begins_with('--event=')) {
        this._event_mode = arg.get_slice('=', 1);
      } else if (arg.begins_with('--event-guests=')) {
        this._event_guests = maxi(0, int(arg.get_slice('=', 1)));
      } else if (arg === '--event-claim') {
        this._event_claim = true;
      } else if (arg === '--fx-log') {
        this._fx_log = true;
      } else if (arg === '--promo-check') {
        // web: --promo-check (_promo_check = true, MunshiNotes off) is the desktop test harness.
        print(fmt('[main3] web: %s not supported', arg));
      } else if (arg === '--skip-tutorial') {
        this._skip_tutorial = true;
      } else if (arg.begins_with('--money=')) {
        money = float(arg.get_slice('=', 1));
      } else if (arg.begins_with('--speed=')) {
        Engine.time_scale = maxf(0.05, float(arg.get_slice('=', 1)));
      } else if (arg === '--auto') {
        this._auto = true;
      } else if (arg.begins_with('--shots=')) {
        // web: --shots (viewport PNGs at game times) is the desktop screenshot harness.
        print(fmt('[main3] web: %s not supported', arg));
      } else if (arg.begins_with('--shot-dir=')) {
        // web: --shot-dir (_shot_dir = the folder) goes with --shots / --capture.
        print(fmt('[main3] web: %s not supported', arg));
      } else if (arg.begins_with('--quit-at=')) {
        this._quit_at = float(arg.get_slice('=', 1));
      } else if (arg.begins_with('--open=')) {
        this._open_at_start = arg.get_slice('=', 1);
      } else if (arg.begins_with('--stats=')) {
        this._stats_every = maxf(0.5, float(arg.get_slice('=', 1)));
      } else if (arg.begins_with('--buy=')) {
        this._buy = arg.get_slice('=', 1).gsplit(',', false);
      } else if (arg.begins_with('--capture=')) {
        // web: --capture=* (_capture = the run) is the desktop screenshot harness.
        print(fmt('[main3] web: %s not supported', arg));
      } else if (arg.begins_with('--seed=')) {
        Sim.debug_seed = maxi(0, int(arg.get_slice('=', 1)));
      } else if (arg.begins_with('--arrivals=')) {
        this._arrivals_force = float(arg.get_slice('=', 1));
      } else if (arg.begins_with('--window=')) {
        this._window = maxf(1.0, float(arg.get_slice('=', 1)));
      } else if (arg === '--no-notes') {
        MunshiNotes.enabled = false;
      } else if (arg === '--tap-check') {
        // web: --tap-check (_tap_check = true, MunshiNotes off) is the desktop test harness.
        print(fmt('[main3] web: %s not supported', arg));
      } else if (arg.begins_with('--time=')) {
        this._time_force = fposmod(float(arg.get_slice('=', 1)), 1.0);
      } else if (arg === '--zoom-test') {
        // web: --zoom-test (_zoom_test = true, MunshiNotes off) is the desktop test harness.
        print(fmt('[main3] web: %s not supported', arg));
      } else if (arg.begins_with('--tap-zoom=')) {
        // web: --tap-zoom (_tap_zoom = the zoom) goes with --tap-check.
        print(fmt('[main3] web: %s not supported', arg));
      }
    }
    if (this._capture !== '' && this._capture !== 'menu') {
      MunshiNotes.enabled = false;
    }
    if (!first) {
      // A promotion reloaded the scene: the run goes on with the next step.
      // Game time carries over, so shots already taken are dropped.
      while (!this._shots.is_empty() && this._shots[0] <= this._game_t) {
        this._shots.pop_front();
      }
      this._promo_scene = !Main3._promo_steps.is_empty();
      if (Main3._final_done) {
        // Plan 2.7: a reload never re-applies --buy (nor --open and the
        // game-state flags); --event-claim re-hooks this scene, and the
        // measures (--arrivals, --stats, --window, --quit-at) and
        // --promo-check's later phases go on.
        const had = !this._buy.is_empty() || this._open_at_start !== '' || this._signboard_n >= 0
          || this._claims_n >= 0 || this._sessions_n >= 0 || this._special_arg !== '' || this._event_mode !== ''
          || this._event_guests >= 0 || this._phone_arg !== '';
        this._buy = [];
        this._open_at_start = '';
        this._signboard_n = -1;
        this._claims_n = -1;
        this._sessions_n = -1;
        this._special_arg = '';
        this._phone_arg = '';
        this._event_mode = '';
        this._event_guests = -1;
        if (had) {
          print('[main3] reload: one-shot flags not re-applied');
        }
      }
      return;
    }
    Main3._once_done = true;
    // Step 4: tests that skip the tutorial expect today's dhaba (a new game
    // now starts on the cart); --stage= still picks the stage.
    if (this._skip_tutorial && Game.stage() < Game.STAGE_DHABA && int(Game.get('_debug_stage')) < 0) {
      Game.set_stage(Game.STAGE_DHABA);
    }
    if (this._skip_tutorial && !Game.is_tutorial_done()) {
      Game.tutorial_set('step', 'done');
      Game.tutorial_set('done', true);
      Game.hud_reveal = Game.HUD_FULL;
      Game.enable_ad_bubbles(true);
    }
    if (money >= 0.0) {
      Game.cash = money;
    }
    // Core and feel promotion flags: every counter at L100 before the world
    // is built (so no counter is revealed live), then (deferred, once the
    // scene is up) renovate / move. --promo-check's phase 1 likewise.
    if (reno_ready || (this._promo_check && Main3._pc_phase === 1)) {
      this._reno_ready_now();
    }
    Main3._promo_steps = steps;
    this._promo_scene = !Main3._promo_steps.is_empty();
  }

  async _debug_open(what) {
    await this.get_tree().create_timer(0.5).timeout.wait();
    if (!is_instance_valid(this)) return;
    switch (what) {
      case 'staff':
        this.ui.open_staff();
        break;
      case 'galla': case 'cashiers':
        this.ui.open_galla();
        break;
      case 'daftar': case 'build':
        this.ui.open_daftar('build');
        break;
      case 'hisaab': case 'stats':
        this.ui.open_daftar('hisaab');
        break;
      case 'vip':
        // C7.4: which offer this open shows (W1-MONEY's UiRoot marks it shown).
        print(fmt('[offer] variant %s', this._offer_variant()));
        this.ui.open_vip(100.0);
        break;
      case 'settings':
        this.ui.open_settings();
        break;
      case 'phone':
        this.ui.open_phone();
        break;
      case 'menu':
        this.ui.open_menu();
        break;
      case 'waiters':
        this.ui.open_waiters();
        break;
      case 'seating': case 'tables':
        print(fmt('[main3] --open=%s -> %s', what, this.ui.open_tables('debug')));
        break;
      default:
        if (what.begins_with('staff:')) {
          this.ui.open_staff(what.substr(6));
        } else if (what.begins_with('quick:')) {
          this.ui.open_quick(what.substr(6));
        } else {
          this.ui.open_station(what);
        }
    }
  }

  /** C7.4: Game.offer_variant() (W1-CORE, by name), else the 0.3.7 rule. */
  _offer_variant() {
    if (Game.has_method('offer_variant')) {
      return str(Game.call('offer_variant'));
    }
    return Game.vip_offer_visible() ? 'vip' : 'free';
  }

  /** The final scene's --buy, game-state flags and --open, in the plan 2.7
   *  order (each waits for the one before it). */
  async _debug_sequence() {
    if (!this._buy.is_empty()) {
      await this._debug_buy();
      if (!is_instance_valid(this)) return;
    }
    this._apply_state_flags();
    if (this._open_at_start !== '') {
      await this._debug_open(this._open_at_start);
    }
  }

  _has_state_flags() {
    return this._signboard_n >= 0 || this._claims_n >= 0 || this._sessions_n >= 0 || this._special_arg !== ''
      || this._event_mode !== '' || this._event_guests >= 0 || this._event_claim || this._phone_arg !== '';
  }

  /** --signboard, --claims, --sessions, --special, --event, --event-guests,
   *  --event-claim (plan 2.7), each through Game by name (W1-CORE; SKIP when
   *  this build's Game lacks the method). */
  _apply_state_flags() {
    if (this._signboard_n >= 0) {
      if (this._game_has('debug_set_signboard', '--signboard')) {
        Game.call('debug_set_signboard', this._signboard_n);
        const lv = Game.has_method('signboard_level') ? int(Game.call('signboard_level')) : this._signboard_n;
        print(fmt('[game] signboard %d cap %.1f', lv, this._ramp_cap_formula()));
      }
    }
    if (this._claims_n >= 0 && this._game_has('debug_set_claims', '--claims')) {
      Game.call('debug_set_claims', this._claims_n);
      print(fmt('[main3] --claims=%d (claims_total %d)', this._claims_n, Game.claims_total));
    }
    if (this._sessions_n >= 0 && this._game_has('debug_set_sessions', '--sessions')) {
      Game.call('debug_set_sessions', this._sessions_n);
      print(fmt('[main3] --sessions=%d (sessions %d)', this._sessions_n, Game.sessions));
    }
    if (this._special_arg !== '') {
      switch (this._special_arg) {
        case 'auto':
          print('[main3] --special=auto: the special follows its real rules this run');
          break;
        case 'none':
          print('[main3] --special=none: no special this run');
          break;
        default:
          if (this._game_has('debug_set_special', '--special')) {
            const ok = bool(Game.call('debug_set_special', this._special_arg));
            print(fmt('[main3] --special=%s -> %s', this._special_arg, ok));
          }
      }
    }
    if (this._phone_arg !== '' && this._game_has('debug_phone', '--phone')) {
      for (const id of this._phone_arg.gsplit(',', false)) {
        print(fmt('[main3] --phone=%s -> %s', id, bool(Game.call('debug_phone', id))));
      }
    }
    if (this._event_mode !== '' && this._game_has('debug_event', '--event')) {
      Game.call('debug_event', this._event_mode);
    }
    if (this._event_guests >= 0 && this._game_has('debug_event_served', '--event-guests')) {
      Game.call('debug_event_served', this._event_guests);
    }
    if (this._event_claim) {
      if (Game.has_signal('event_changed') && Game.has_method('claim_event_step')) {
        Game.connect('event_changed', this.cb('_on_event_changed_claim'));
        this._event_claim_pass();
      } else {
        print('[main3] --event-claim: SKIP (no Game.event_changed / claim_event_step)');
      }
    }
  }

  /** True when Game has `m`; else prints the flag's SKIP line (plan: every new
   *  flag parses on a Game without the API and says so). */
  _game_has(m, flag) {
    if (Game.has_method(m)) {
      return true;
    }
    print(fmt('[main3] %s: SKIP (no Game.%s)', flag, m));
    return false;
  }

  /** The Sim's arrival ramp cap: traffic ramp_max_tpm (19.5) + the signboard's
   *  travellers/min (C5.3, 1.5 a level; 0 in the tutorial). */
  _ramp_cap_formula() {
    let hi = float(Game.traffic_value('ramp_max_tpm', 19.5));
    if (Game.has_method('signboard_bonus_tpm')) {
      hi += float(Game.call('signboard_bonus_tpm'));
    }
    return hi;
  }

  /** --event-claim: Game's event_changed (also emitted by a claim) -> one
   *  deferred pass over the goal steps. */
  _on_event_changed_claim() {
    this.call_deferred('_event_claim_pass');
  }

  _event_claim_pass() {
    const st = this._game_dict('event_state');
    const steps = dget(st, 'steps', []);
    for (let i = 0; i < steps.size(); i++) {
      const s = steps[i];
      if (is_dict(s) && bool(dget(s, 'done', false)) && !bool(dget(s, 'claimed', false))) {
        Game.call('claim_event_step', i);
      }
    }
  }

  _on_reward_seen(amount, _source = '') {
    this._rewards_seen += amount;
  }

  async _debug_buy() {
    await this._game_wait(0.5);
    if (!is_instance_valid(this)) return;
    for (const b of this._buy) {
      let ok = false;
      switch (b) {
        case 'galla':
          ok = bool(Game.buy_galla_hire());
          break;
        case 'waiter':
          ok = bool(Game.buy_waiter_hire());
          break;
        case 'table':
          ok = bool(Game.buy_table());
          break;
        case 'waiter_up':
          ok = bool(Game.buy_waiter_upgrade(0));
          break;
        case 'galla_up':
          ok = bool(Game.buy_galla_upgrade(0));
          break;
        case 'grow':
          // Growth step 3: starts the next stage's paid build.
          ok = bool(Game.start_growth_build());
          break;
        default:
          if (b.begins_with('waiter_lvl') && b.substr(10).is_valid_int()) {
            ok = this._debug_waiter_levels(int(b.substr(10)));
          } else {
            ok = this._debug_buy_station(b);
          }
      }
      print(fmt('[main3] buy %s -> %s (cash %.2f)', b, ok, Game.cash));
    }
  }

  /** --buy=waiter_lvl<N> (C3.4): every waiter to level N (Game, by name), then
   *  each waiter's tray size. */
  _debug_waiter_levels(level) {
    if (!this._game_has('debug_set_waiter_levels', fmt('--buy=waiter_lvl%d', level))) {
      return false;
    }
    Game.call('debug_set_waiter_levels', level);
    for (let i = 0; i < Game.waiter_count(); i++) {
      const k = Game.has_method('waiter_tray_orders') ? int(Game.call('waiter_tray_orders', i)) : 1;
      print(fmt('[game] waiter tray %d orders %d', i, k));
    }
    return true;
  }

  /** --buy station keys: "<id>" builds it, "<id>_up" levels it, "<id>_hire"
   *  hires a cook, "<id>_speed" buys a processing step, "<id>_lvl<N>" sets the
   *  level outright (Game.debug_set_level; station menus). */
  _debug_buy_station(b) {
    if (!dempty(Game.station_def(b))) {
      return bool(Game.build(b));
    }
    const li = b.rfind('_lvl');
    if (li > 0 && b.substr(li + 4).is_valid_int()) {
      const sid = b.substr(0, li);
      if (dempty(Game.station_def(sid)) || !Game.is_built(sid)) {
        return false;
      }
      Game.debug_set_level(sid, int(b.substr(li + 4)));
      return true;
    }
    for (const suffix of ['_up', '_hire', '_speed']) {
      const sfx = suffix;
      if (b.ends_with(sfx)) {
        const id = b.trim_suffix(sfx);
        if (dempty(Game.station_def(id))) {
          return false;
        }
        switch (sfx) {
          case '_up':
            return bool(Game.buy_level(id));
          case '_hire':
            return bool(Game.buy_hire(id));
          case '_speed':
            return bool(Game.buy_processing(id));
        }
      }
    }
    print(fmt("[main3] buy: unknown key '%s'", b));
    return false;
  }

  // Waits `sec` of game time (follows --speed).
  /** The billboard puff material (traffic exhaust / dust, the kadai
   *  steam) compiles its shader the first time a puff is drawn: a one-off
   *  120-290 ms frame mid-play, e.g. when the annex first comes on screen (QA
   *  round 1, windowed probe). Draw one invisible puff (same material flags =
   *  the same shader) in front of the camera for the first half second
   *  instead, inside the start-up load (that annex frame: 118 ms -> 7-8 ms).
   *  Rendering only: the simulation never sees it. */
  _prewarm_puff_shader() {
    if (this.camera_rig == null || this.camera_rig.camera == null || DisplayServer.get_name() === 'headless') {
      return;
    }
    const mat = new StandardMaterial3D();
    mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED;
    mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA;
    mat.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED;
    mat.billboard_keep_scale = true;
    mat.cull_mode = BaseMaterial3D.CULL_DISABLED;
    mat.albedo_texture = FxTex.glow();
    mat.albedo_color = new Color(1.0, 1.0, 1.0, 0.0);
    const quad = new QuadMesh();
    quad.size = new Vector2(0.05, 0.05);
    const mi = new MeshInstance3D();
    mi.name = 'PuffShaderWarm';
    mi.mesh = quad;
    mi.material_override = mat;
    mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    mi.position = new Vector3(0.0, 0.0, -(this.camera_rig.camera.near + 1.0));
    this.camera_rig.camera.add_child(mi);
    this.get_tree().create_timer(0.5, true).timeout.connect(mi.cb('queue_free'));
  }

  async _game_wait(sec) {
    const until = this._game_t + sec;
    while (this._game_t < until) {
      await this.get_tree().process_frame.wait();
      if (!is_instance_valid(this)) return;
    }
  }

  // web: _free_capture (--capture=free / lorry: free-play review shots) left out: desktop screenshot harness.
  // web: _tray_capture (--capture=tray: the whole-order shots) left out: desktop screenshot harness.
  // web: _capture_lorries (a lorry reversing in and one pulling out, for --capture=free / lorry) left out: desktop screenshot harness.
  // web: _bus_capture (--capture=bus: the BUS STOP shots) left out: desktop screenshot harness.
  // web: _xing_debug (--capture=bus: the bus and the people on the crossing, log) left out with --capture=bus.
  // web: _bus_to_stop (--capture=bus: metres the stop bus still has to go) left out with --capture=bus.
  // web: _wait_for (the captures' wait for a condition with a timeout) left out with --capture=*.
  // web: _named_shot (saves <shot-dir>/<prefix>_<label>.png) left out: desktop screenshot harness.

  /** --stats: one line of sim state (debug only; walks the tree, so not per frame). */
  _print_stats() {
    let ws = '';
    for (const w of this.sim.waiters) {
      ws += fmt('%s:%d ', w.staff_name, w.state);
    }
    const chai = this.sim.get_station('chai');
    let timers = 0;
    const stack = [this];
    while (!stack.is_empty()) {
      const n = stack.pop_back();
      if (n instanceof RadialTimer) {
        timers += 1;
      }
      for (const c of n.get_children()) {
        stack.append(c);
      }
    }
    let gl = '';
    for (const g of this.sim.gallas) {
      gl += fmt('%d ', g.line_count());
    }
    const cap = this.sim.capacity_estimate();
    print(fmt('[stats] %.1f cash %.2f sales %d trav %d inside %d seats %d/%d door %d lost %d park %.2f | chai q %d pass %d | gallas %s| waiters %s| served %d foodwait %.1f | nodes %d timers %d step %s%s',
      this._game_t, Game.cash, this.sim.sales_count, this.sim.travellers.size(), this.sim.travellers_inside(),
      this.sim.seats_in_use(), this.sim.seats_total(), this.sim.seats_waiting(), Game.lost_session, this.sim.parking_usage(),
      chai != null ? chai.queue_length() : -1, chai != null ? chai.pass_used() : -1,
      gl, ws, Game.served_total, float(dget(Game.stats(), 'avg_food_wait', -1.0)),
      this.get_tree().get_node_count(), timers, this._dir_step(), this._stats_core_feel(cap)));
    const vp = this.get_viewport();
    print(fmt('[stats]    draw calls: canvas %d, 3d %d | fps %.0f',
      vp.get_render_info(Viewport.RENDER_INFO_TYPE_CANVAS, Viewport.RENDER_INFO_DRAW_CALLS_IN_FRAME),
      vp.get_render_info(Viewport.RENDER_INFO_TYPE_VISIBLE, Viewport.RENDER_INFO_DRAW_CALLS_IN_FRAME),
      Performance.get_monitor(Performance.TIME_FPS)));
    if (this.sim.traffic != null) {
      print(fmt('[stats]    bays %s', this.sim.traffic.debug_bays()));
      print(fmt('[stats]    bus %s | line %d (oldest %.1f s, max %d / %.1f s) boarded %d', this.sim.traffic.debug_bus(),
        this.sim.bus_line.size(), this.sim.bus_wait_oldest(), this._busq_max, this._busq_wait_max, this.sim.boarded_total));
      if (OS.get_cmdline_user_args().has('--traffic-debug')) {  // lint-ok: dict-has
        print(fmt('[stats]    cars %s', this.sim.traffic.debug_active()));
        print(fmt('[stats]    %s', this._overlap_line()));
      }
    }
    print(fmt('[stats]    ramp %.1f/min (raw %.1f, lorries measured %.1f) bus every %.0f s | capacity seats %.1f waiters %.1f stations %.1f gallas %.1f (items %.2f, expected waiter order trip %.2f s, chai %.1f s chai+tandoor %.1f s) | backlog %.1f s damp %.2f',
      this.sim.arrivals_target, this.sim.arrivals_raw, this.sim.lorry_supply(),
      minf(9999.0, this.sim.bus_interval()), float(dget(cap, 'seats')), float(dget(cap, 'waiters')), float(dget(cap, 'stations')),
      float(dget(cap, 'gallas')), float(dget(cap, 'items')), float(dget(cap, 'order_trip')), this.sim.waiter_trip_s('chai'), this.sim.waiter_trip_s('chai+tandoor'),
      float(dget(cap, 'backlog_s')), float(dget(cap, 'damp'))));
    // Menu expansion: measured trips per order key, demand shares, stations.
    let trips = '';
    for (const k of dkeys(this.sim._trip_s)) {
      trips += fmt('%s %.2f s, ', str(k), float(dget(this.sim._trip_s, k)));
    }
    let shares = '';
    const shd = dget(cap, 'shares', {});
    for (const k of dkeys(shd)) {
      shares += fmt('%s %.1f%% ', str(k), 100.0 * float(dget(shd, k)));
    }
    print(fmt('[stats]    order trips (measured): %s| shares: %s', trips !== '' ? trips : '- ', shares));
    let sts = '';
    for (const id of Game.built_station_ids()) {
      const st = this.sim.get_station(id);
      if (st == null) {
        continue;
      }
      let busy = 0;
      for (const v of st.slots) {
        if (v.ticket != null) {   // (v as StationNode.Slot).ticket
          busy += 1;
        }
      }
      sts += fmt('%s q %d cooking %d/%d pass %d/%d cooked %d dishes %d props %d%s | ', id, st.queue_length(), busy, st.slots.size(),
        st.pass_used(), st.pass_items.size(), st.cooked_count, Game.dishes_unlocked(id), st.unlock_prop_count(),
        st.reveal_pending ? ' (reveal pending)' : '');
    }
    print(fmt('[stats]    stations: %s', sts));
    const arr = this.sim.arrivals_lorry + this.sim.arrivals_bus;
    const span = maxf(0.001, this.sim.sim_clock - this._arr_last_t);
    print(fmt('[stats]    arrivals %d (lorry %d, bus %d, %d buses) | last %.0f s: %.1f/min | run: %.1f/min | account %.1f (called %.1f, dropped at cap %.1f)',
      arr, this.sim.arrivals_lorry, this.sim.arrivals_bus, this.sim.buses_stopped, span,
      float(arr - this._arr_last) * 60.0 / span, float(arr) * 60.0 / maxf(0.001, this.sim.sim_clock), this.sim.debug_credit(),
      this.sim.debug_inflight(), this.sim.debug_credit_lost));
    this._arr_last = arr;
    this._arr_last_t = this.sim.sim_clock;
    print(fmt('[stats]    %s', this._daynight_line()));
  }

  /** --window: snapshot when the tutorial is done (or at once), then one
   *  [window] line SEC sim seconds later. */
  _tick_window() {
    if (this._win_t0 < 0.0) {
      if (!Game.is_tutorial_done()) {
        return;
      }
      this._win_t0 = this.sim.sim_clock;
      this._win_arr0 = this.sim.arrivals_lorry + this.sim.arrivals_bus;
      this._win_lost0 = Game.lost_session;
      this._win_fw_sum0 = this.sim.food_wait_sum;
      this._win_fw_n0 = this.sim.food_wait_n;
      this._win_buses0 = this.sim.buses_stopped;
      this._win_bus_riders0 = this.sim.arrivals_bus;
      this._win_passed0 = this._game_int('passed_session');
      this._win_life0 = Game.lifetime_earned;
      this._win_reward0 = this._rewards_seen;
      this._win_event0 = int(dget(this._game_dict('event_state'), 'served', 0));
      this.sim.food_wait_max = 0.0;
      print(fmt('[window] start at game %.1f s (sim %.1f s): waiters %d, tables %d, gallas %d, stations %s, ramp %.1f/min',
        this._game_t, this.sim.sim_clock, Game.waiter_count(), Game.table_count(), Game.galla_count(),
        str(Game.built_station_ids()), this.sim.arrivals_target));
      return;
    }
    const span = this.sim.sim_clock - this._win_t0;
    if (span < this._window) {
      return;
    }
    this._win_done = true;
    const arr = this.sim.arrivals_lorry + this.sim.arrivals_bus - this._win_arr0;
    const fn = this.sim.food_wait_n - this._win_fw_n0;
    // Core and feel (plan 2.7): travellers who drove past (C2.1), takings =
    // sales only (lifetime earnings minus rewards) per minute, and the baraat
    // guests while the event is on (C6.4).
    const passed = ('passed_session' in Game) ? fmt('%d', this._game_int('passed_session') - this._win_passed0) : '-';
    const takings = (Game.lifetime_earned - this._win_life0 - (this._rewards_seen - this._win_reward0)) * 60.0 / span;
    let ev = '';
    if (Game.has_method('event_active') && bool(Game.call('event_active'))) {
      ev = fmt('event guests %d | ', maxi(0, int(dget(this._game_dict('event_state'), 'served', 0)) - this._win_event0));
    }
    print(fmt('[window] %.0f s after start | arrivals %d = %.1f/min | buses %d (bringing %d riders) | lost %d | passed %s | takings %.1f/min | %sfood wait mean %.1f s (n %d), max %.1f s | HISAAB avg food wait %.1f s | ramp %.1f/min (raw %.1f), bus every %.0f s',
      span, arr, float(arr) * 60.0 / span, this.sim.buses_stopped - this._win_buses0, this.sim.arrivals_bus - this._win_bus_riders0,
      Game.lost_session - this._win_lost0,
      passed, takings, ev, (this.sim.food_wait_sum - this._win_fw_sum0) / maxf(1.0, float(fn)), fn, this.sim.food_wait_max,
      float(dget(Game.stats(), 'avg_food_wait', -1.0)), this.sim.arrivals_target, this.sim.arrivals_raw, minf(9999.0, this.sim.bus_interval())));
  }

  /** A Game int property by name (W1-CORE's new vars), 0 when missing. */
  _game_int(p) {
    if (p in Game) {
      return int(Game.get(p));
    }
    return 0;
  }

  /** --stats: the core-and-feel fields of plan 2.7 from the wave-1 Sim's getters
   *  (by name: "-" where this build's Sim has none). */
  _stats_core_feel(cap) {
    let held = '-';
    if (this.sim.has_method('held_plates') && this.sim.has_method('held_plates_max')) {
      held = fmt('%d (max %d)', int(this.sim.call('held_plates')), int(this.sim.call('held_plates_max')));
    }
    let hall = '-';
    if (this.sim.has_method('hall_seated_total') && this.sim.has_method('seated_total_scene')) {
      const h = int(this.sim.call('hall_seated_total'));
      hall = fmt('%d (%.1f%%)', h, 100.0 * float(h) / maxf(1.0, float(this.sim.call('seated_total_scene'))));
    }
    const ramp_cap = dhas(cap, 'cap') ? float(dget(cap, 'cap')) : this._ramp_cap_formula();
    return fmt(' | door max %s | passed %s | held %s | trip orders %s | home walks %s | cap %.1f | hall seated %s | hall food %s road food %s | linger %s',
      this._sim_val('door_line_max_seen', '%d'), ('passed_session' in Game) ? fmt('%d', this._game_int('passed_session')) : '-',
      held, this._sim_val('trip_orders_mean', '%.2f'), this._sim_val('home_walks', '%d'), ramp_cap,
      hall, this._sim_val('hall_food_wait_mean', '%.1f'), this._sim_val('road_food_wait_mean', '%.1f'), this._sim_val('lingering_count', '%d'));
  }

  /** A wave-1 Sim getter by name, formatted; "-" when this build's Sim lacks it.
   *  (web: the GDScript parameter `fmt` is `format` here: fmt() is the formatter.) */
  _sim_val(m, format) {
    if (this.sim != null && this.sim.has_method(m)) {
      return fmt(format, this.sim.call(m));  // lint-ok: callable-call
    }
    return '-';
  }

  /** --stats + --quit-at: one line of run averages (arrivals over unpaused sim time). */
  _print_summary() {
    const t = maxf(0.001, this.sim.sim_clock);
    const arr = this.sim.arrivals_lorry + this.sim.arrivals_bus;
    print(fmt('[summary] sim %.0f s | arrivals %d = %.1f/min (lorry %.1f/min, bus %.1f/min, %d buses) | lost %d | avg galla line %.2f (time-avg), avg galla wait %.1f s | avg food wait %.1f s (n %d) | sales %d | bus line max %d, longest wait for a bus %.1f s (to boarding %.1f s), boarded %d',
      t, arr, float(arr) * 60.0 / t, float(this.sim.arrivals_lorry) * 60.0 / t, float(this.sim.arrivals_bus) * 60.0 / t,
      this.sim.buses_stopped, Game.lost_session, this._line_area / maxf(0.001, this._line_time),
      this.sim.galla_wait_sum / maxf(1.0, float(this.sim.galla_wait_n)),
      this.sim.food_wait_sum / maxf(1.0, float(this.sim.food_wait_n)), this.sim.food_wait_n, this.sim.sales_count,
      this._busq_max, this.sim.bus_wait_max, this._busq_wait_max, this.sim.boarded_total));
    print(fmt('[summary] %s', this._order_mix_line()));
    print(fmt('[summary] %s', this._dish_line()));
    if (this.sim.traffic != null && this.sim.traffic.debug_overlaps) {
      print(fmt('[summary] %s', this._overlap_line()));
    }
    print(fmt('[summary] %s', this._daynight_line()));
  }

  /** Station menus: serves per full dish id this run (every dish of every
   *  built station, zeros included) and the dish mismatches seen at pick-up /
   *  serve (item model or bubble key vs the ticket's dish). */
  _dish_line() {
    const parts = [];
    let total = 0;
    for (const id of Game.built_station_ids()) {
      for (const did of Game.dish_ids(id)) {
        const n = int(dget(this.sim.dish_served, did, 0));
        total += n;
        parts.append(fmt('%s %d', did, n));
      }
    }
    return fmt('dishes %d: %s | mismatch %d (of %d checks)', total, parts.join(' '), this.sim.dish_mismatch, this.sim.dish_checks);
  }

  /** Orders seen this run by key (Sim.order_counts) vs the expected mix now. */
  _order_mix_line() {
    let total = 0;
    for (const k of dkeys(this.sim.order_counts)) {
      total += int(dget(this.sim.order_counts, k));
    }
    let seen = '';
    for (const k of dkeys(this.sim.order_counts)) {
      seen += fmt('%s %d (%.1f%%) ', str(k), int(dget(this.sim.order_counts, k)),
        100.0 * float(dget(this.sim.order_counts, k)) / maxf(1.0, float(total)));
    }
    let want = '';
    for (const cv of Game.order_mix()) {
      const c = cv;
      want += fmt('%s %.1f%% ', Sim.order_key(dget(c, 'ids')), 100.0 * float(dget(c, 'p')));
    }
    return fmt('orders %d: %s| expected now: %s', total, seen, want);
  }

  /** --traffic-debug: vehicle-vehicle and bus-person overlap frames, manoeuvre
   *  waits, the longest any vehicle stood still on the road. */
  _overlap_line() {
    const tr = this.sim.traffic;
    return fmt('overlap frames (all vehicles): %d full-size, %d at 85%% [%s] | bus over a person on the crossing: %d frames [%s] | merge retries %d, guard waits %d (max %.1f s), longest bay wait to pull out %.1f s [%s] | longest standstill %.1f s [%s] | ready stop bus waited for the crossing max %.1f s | longest manoeuvre stall %.1f s, areas let go %d, forced %d [%s]',
      tr.debug_hits, tr.debug_hits85, tr.debug_hit_desc, tr.debug_ped_hits, tr.debug_ped_desc,
      tr.merge_retries, tr.guard_waits, tr.guard_max, tr.debug_merge_max, tr.debug_merge_desc,
      tr.debug_still_max, tr.debug_still_desc, tr.debug_bus_xbusy_max, tr.stall_max, tr.stall_breaks, tr.stall_forces, tr.stall_desc);
  }

  /** Day / night: phase, band, night factor, seconds per band and the vehicles
   *  seen per band (Traffic.mix_line). */
  _daynight_line() {
    if (this.day_night == null) {
      return 'daynight -';
    }
    let bt = '';
    for (const b of dkeys(this.day_night.band_time)) {
      bt += fmt('%s %.0f s ', str(b), float(dget(this.day_night.band_time, b)));
    }
    return fmt('daynight phase %.3f band %s night %.2f | time: %s| vehicles: %s', this.day_night.phase, this.day_night.band(),
      this.day_night.night, bt, this.sim.traffic != null ? this.sim.traffic.mix_line() : '-');
  }

  static _globalize(p) {
    if (p.begins_with('res://') || p.begins_with('user://')) {
      return ProjectSettings.globalize_path(p);
    }
    return p;
  }

  // web: _take_shot (--shots: saves <shot-dir>/t<t>.png after the frame is drawn) left out: desktop screenshot harness.

  // ================================================================ autopilot (--auto)
  _on_auto_line_typed(_id) {
    this._auto_typed_t = this._game_t;
  }

  /** The analytics consent card (--consent=ask) is open: true while the
   *  autopilot leaves everything else alone. After AUTO_CONSENT_DWELL s it taps
   *  ALLOW (a real tap at the button); if the card is still open
   *  AUTO_CONSENT_RETRY s later, it calls the card's own answer (the handler the
   *  tap reaches), else Analytics.set_consent(true, "auto"). */
  _auto_consent_tick() {
    if (!Analytics.is_card_open()) {
      this._auto_card_t = -1.0;
      this._auto_card_stage = 0;
      return false;
    }
    if (this._auto_card_t < 0.0) {
      this._auto_card_t = this._game_t;
      this._auto_card_stage = 0;
    }
    if (this._auto_card_stage === 2) {
      return false;   // answered by hand already and still open: carry on
    }
    if (this._game_t - this._auto_card_t < AUTO_CONSENT_DWELL) {
      return true;
    }
    const card = Analytics.get('_card');
    if (this._auto_card_stage === 0) {
      this._auto_card_stage = 1;
      this._auto_card_tap_t = this._game_t;
      print(fmt('[auto] %.2f consent answered', this._game_t));
      let btn = null;
      if (card instanceof Control && is_instance_valid(card) && ('allow_button' in card)) {
        const b = card.get('allow_button');
        btn = b instanceof Control ? b : null;
      }
      if (btn != null && btn.is_visible_in_tree()) {
        this._send_tap(btn.get_global_transform_with_canvas().xform(btn.size.mul(0.5)));
        return true;
      }
    } else if (this._game_t - this._auto_card_tap_t < AUTO_CONSENT_RETRY) {
      return true;
    }
    this._auto_card_stage = 2;
    if (card instanceof GObject && is_instance_valid(card) && card.has_method('answer')) {
      print(fmt('[auto] %.2f consent: the tap did not land; answering through the card', this._game_t));
      card.call('answer', true);
    } else {
      print(fmt('[auto] %.2f consent: no card button; Analytics.set_consent(true, auto)', this._game_t));
      Analytics.set_consent(true, 'auto');
    }
    return true;
  }

  _auto_tick(delta) {
    if (this.director == null || !is_instance_valid(this.director)) {
      return;   // a friend's dhaba has no Director: nothing for the autopilot to do
    }
    const step = this._dir_step();
    if (step !== this._auto_log_step) {
      this._auto_log_step = step;
      print(fmt('[auto] %.2f step -> %s (cash %.2f)', this._game_t, step, Game.cash));
      if (step === Director.S_FREE && this._auto_free_t0 < 0.0) {
        this._auto_free_t0 = this._game_t;
      }
      if (step === Director.S_DONE) {
        print(fmt('[auto] %.2f done state: chai L%d cash %.2f waiters %d tables %d', this._game_t,
          Game.station_level('chai'), Game.cash, Game.waiter_count(), Game.table_count()));
      }
    }
    // --consent=ask: the consent card covers the game (its dim swallows taps);
    // nothing else is tapped while it is up, and it is answered ALLOW.
    if (this._auto_consent_tick()) {
      return;
    }
    // Progress signature: any change resets the no-progress counter.
    const sig = fmt('%s|%s|%s|%s|%s|%d|%d|%d|%d|%d|%d', step, this.dialogue.current_id(), str(this.dialogue.is_open()),
      this.ui.current_panel, this.ui.current_popup, Game.station_level('chai'), Game.galla_count(),
      Game.claims_total, int(Game.is_built('tandoor')), Game.waiter_count(), Game.table_count());
    if (sig !== this._auto_sig) {
      this._auto_sig = sig;
      this._auto_tries = 0;
    }
    const hand = this.director.hand();
    const hand_on = hand != null && hand.is_showing();
    if (!hand_on) {
      this._auto_hand_since = -1.0;
    } else if (this._auto_hand_since < 0.0) {
      this._auto_hand_since = this._game_t;
    }
    // Line timing starts when the line does (before the tap-gap early-out).
    if (this.dialogue.is_open() && this.dialogue.current_id() !== this._auto_line) {
      this._auto_line = this.dialogue.current_id();
      this._auto_line_t = this._game_t;
      this._auto_typed_t = -1.0;
    }
    if (this._game_t < this._auto_next) {
      return;
    }
    // 1) Dialogue: read the typed line, then tap the box.
    if (this.dialogue.is_open()) {
      const id = this.dialogue.current_id();
      const typed = this._auto_typed_t >= this._auto_line_t;
      const dwell = float(dget(AUTO_DWELL, id, -1.0));
      const due = dwell > 0.0 ? (this._game_t - this._auto_line_t >= dwell)
        : (typed && this._game_t - this._auto_typed_t >= AUTO_READ);
      if (due || this._game_t - this._auto_line_t > AUTO_TYPE_TIMEOUT) {
        this._auto_tap_dialogue();
        if (!typed) {
          this._auto_next = this._game_t + 0.25;
        }
      }
      return;
    }
    this._auto_line = '';
    // 2) The hand points at something: tap exactly there. (In free play the
    // hand only nudges a ready TASKS card; the ref player claimed at 136.5 s.)
    if (hand_on && !(step === Director.S_FREE && this._free_rel() < AUTO_CLAIM_NOT_BEFORE)) {
      if (this._game_t - this._auto_hand_since >= float(dget(AUTO_HAND_DWELL, step, AUTO_HAND_SETTLE))) {
        this._auto_tap_hand(hand);
      }
      return;
    }
    // 3) Marker gates (no hand) and free play.
    switch (step) {
      case Director.S_TAP_CHAI:
        this._auto_marker_t += delta;
        if (this._auto_marker_t >= AUTO_MARKER_WAIT) {
          this._auto_tap_world('station:chai');
        }
        break;
      case Director.S_TAP_GALLA:
        this._auto_marker_t += delta;
        if (this._auto_marker_t >= AUTO_MARKER_WAIT) {
          this._auto_tap_world('galla');
        }
        break;
      case Director.S_FREE: case Director.S_DONE:
        this._auto_marker_t = 0.0;
        this._auto_free(step);
        break;
      default:
        this._auto_marker_t = 0.0;
    }
  }

  /** Seconds since the tutorial's free step first began (game time if it never ran). */
  _free_rel() {
    return this._game_t - maxf(0.0, this._auto_free_t0);
  }

  _auto_free(step) {
    // Scripted purchases (ref 105.9 – 133.6 s = free step + 17.9 – 45.6 s),
    // only in the tutorial's free play.
    if (step === Director.S_FREE && this._auto_free_i < AUTO_FREE_SCRIPT.size()) {
      const e = AUTO_FREE_SCRIPT[this._auto_free_i];
      if (this._free_rel() >= float(e[0])) {
        this._auto_free_i += 1;
        this._auto_free_action(str(e[1]));
        return;
      }
    }
    if (step === Director.S_DONE && this._auto_done_t < 0.0) {
      this._auto_done_t = this._game_t;
    }
    // 1 s after the tutorial: where the camera is and what the NEXT chip says.
    if (step === Director.S_DONE && !this._auto_home_checked && this._game_t - this._auto_done_t >= 1.0) {
      this._auto_home_checked = true;
      this._auto_home_check();
    }
    // Once the tutorial is over: one real drag gesture (camera pan + inertia).
    if (step === Director.S_DONE && !this._auto_drag_done) {
      if (this._game_t - this._auto_done_t > 3.0 && this.ui.current_panel === '' && this.ui.current_popup === '') {
        this._auto_drag_done = true;
        this._auto_drag_test();
        return;
      }
    }
    // Claim a ready task (ref: ready ~128.7, claimed 136.5).
    if (this.ui.current_panel !== '' || this.ui.current_popup !== '') {
      this._auto_ready_t = -1.0;
      return;
    }
    let slot = -1;
    for (let i = 0; i < Game.tasks.size(); i++) {
      const t = Game.tasks[i];
      if (is_dict(t) && bool(dget(t, 'done', false))) {
        slot = i;
        break;
      }
    }
    if (slot < 0) {
      this._auto_ready_t = -1.0;
      return;
    }
    if (this._auto_ready_t < 0.0) {
      this._auto_ready_t = this._game_t;
    }
    if (this._game_t - this._auto_ready_t >= AUTO_CLAIM_AFTER && this._free_rel() >= AUTO_CLAIM_NOT_BEFORE) {
      const card = this.ui.anchor(fmt('task_card_%d', slot));
      if (card != null) {
        this._auto_tap_control(card, new Vector2(0.5, 0.5));
      }
    }
  }

  /** T3 (UX fix): the tutorial ends on the home view with the NEXT chip up. */
  _auto_home_check() {
    const tp = this.camera_rig.target_point();
    const hp = CameraRig.home_point();
    const d = new Vector2(tp.x - hp.x, tp.z - hp.z).length(); // lint-ok: str-length
    const chip = this.ui.hud != null ? this.ui.hud.next_chip : null;
    const vis = chip != null && chip.is_showing();
    const hid = chip != null ? str(dget(chip.hint, 'id', '')) : '';
    print(fmt("[auto] %.2f home check: dist %.2f m, in view %s, next chip %s '%s'", this._game_t, d,
      this.camera_rig.is_home_in_view(), vis, hid));
  }

  _auto_free_action(a) {
    print(fmt('[auto] %.2f free-play: %s', this._game_t, a));
    switch (a) {
      case 'open_galla':
        if (this.ui.current_panel === '') {
          this._auto_tap_world('galla');
        }
        break;
      case 'open_chai':
        if (this.ui.current_panel === '') {
          this._auto_tap_world('station:chai');
        }
        break;
      case 'close_panel':
        if (this.ui.current_panel.begins_with('staff:') || this.ui.current_panel === 'galla') {
          this._auto_tap_control(this.ui.anchor('staff_close'), new Vector2(0.5, 0.5));
        } else if (this.ui.current_panel.begins_with('quick:')) {
          this.ui.close_all();
        } else if (this.ui.current_panel === 'daftar') {
          this._auto_tap_control(this.ui.anchor('daftar_close'), new Vector2(0.5, 0.5));
        }
        break;
      case 'close_sheet':
        if (this.ui.current_panel.begins_with('station:')) {
          this._auto_tap_control(this.ui.anchor('sheet_outside'), new Vector2(0.5, 0.6));
        }
        break;
      case 'processing':
        if (this._auto_affords(Game.proc_cost(this._auto_sheet_id()), a)) {
          this._auto_tap_control(this.ui.anchor('processing_button'), new Vector2(0.5, 0.5));
        }
        break;
      case 'level_up':
        if (this._auto_affords(Game.level_cost(this._auto_sheet_id()), a)) {
          this._auto_tap_control(this.ui.anchor('level_up_button'), new Vector2(0.5, 0.5));
        }
        break;
      default:
        if (a.begins_with('galla_upgrade_')) {
          if (this._auto_affords(Game.galla_upgrade_cost(int(a.substr(14))), a)) {
            this._auto_tap_control(this.ui.anchor(a), new Vector2(0.5, 0.5));
          }
        }
    }
  }

  /** The open counter sheet's station id ("chai" when none is open). */
  _auto_sheet_id() {
    return this.ui.current_panel.begins_with('station:') ? this.ui.current_panel.substr(8) : 'chai';
  }

  /** Round 2 step 2: a player does not tap a price he cannot pay (the seats
   *  beat may now come right after the waiter beat and spend the cash first),
   *  so a scripted purchase is skipped instead of counted as a stalled tap. */
  _auto_affords(cost, what) {
    if (Game.can_afford(cost)) {
      return true;
    }
    print(fmt('[auto] %.2f free-play: %s skipped (cash %.2f < %.2f)', this._game_t, what, Game.cash, cost));
    return false;
  }

  _auto_fallback() {
    this._auto_tries += 1;
    return this._auto_tries > AUTO_FALLBACK_AFTER;
  }

  /** Printed once per stall (the progress signature resets the counter). */
  _auto_warn(msg) {
    if (this._auto_tries === AUTO_FALLBACK_AFTER + 1) {
      print(fmt('[auto] WARNING %.2f: %s', this._game_t, msg));
    }
  }

  _auto_tap_dialogue() {
    this._auto_next = this._game_t + AUTO_TAP_GAP;
    const bx = this.dialogue.get('_box');
    const box = bx instanceof Control ? bx : null;
    let p = this.get_viewport().get_visible_rect().size.mul(new Vector2(0.5, 0.88));
    if (box != null && box.is_visible_in_tree()) {
      p = box.get_global_transform_with_canvas().xform(box.size.mul(0.5));
    }
    if (this._auto_fallback()) {
      this._auto_warn(fmt("dialogue '%s' ignored real taps; calling its input handler", this.dialogue.current_id()));
      const ev = new InputEventMouseButton();
      ev.button_index = MOUSE_BUTTON_LEFT;
      ev.pressed = true;
      ev.position = p;
      this.dialogue.call('_on_input', ev);
      return;
    }
    this._send_tap(p);
  }

  _auto_tap_hand(hand) {
    this._auto_next = this._game_t + AUTO_TAP_GAP;
    const target = hand.current_target();
    const p = hand.call('_screen_point');
    if (!(p instanceof Vector2)) {
      return;
    }
    if (this._auto_fallback()) {
      this._auto_warn(fmt('step %s: real taps at the hand did not advance; calling handlers', this._dir_step()));
      if (target instanceof Control) {
        this._handler_for_control(target, p);
      } else if (this.ui.ad_bubble != null && this.ui.ad_bubble.is_showing()) {
        this.ui.call('_on_bubble_tapped');
      }
      return;
    }
    this._send_tap(p);
  }

  _auto_tap_control(c, rel) {
    this._auto_next = this._game_t + AUTO_TAP_GAP;
    if (c == null || !c.is_visible_in_tree()) {
      return;
    }
    const p = c.get_global_transform_with_canvas().xform(c.size.mul(rel));
    if (this._auto_fallback()) {
      this._auto_warn(fmt('control %s ignored real taps; calling its handler', c.name));
      this._handler_for_control(c, p);
      return;
    }
    this._send_tap(p);
  }

  _auto_tap_world(tap_id) {
    this._auto_next = this._game_t + AUTO_TAP_GAP;
    const area = this._find_tap_area(tap_id);
    let pos = Vector3.ZERO;
    if (area != null) {
      pos = area.global_position;
      // Aim at the middle of the box shape, not its floor origin.
      for (const c of area.get_children()) {
        if (c instanceof CollisionShape3D) {
          pos = c.global_position;
          break;
        }
      }
    } else if (tap_id === 'galla') {
      pos = Layout3.galla_focus(0);
    } else {
      pos = Layout3.station_focus(tap_id.trim_prefix('station:'));
    }
    if (this._auto_fallback()) {
      this._auto_warn(fmt("world tap '%s' ignored; emitting WorldInput.tapped", tap_id));
      this.world_input.tapped.emit(tap_id, pos);
      return;
    }
    const cam = this.camera_rig.get_camera();
    this._send_tap(cam.unproject_position(pos));
  }

  _find_tap_area(tap_id) {
    const stack = [this.sim];
    while (!stack.is_empty()) {
      const n = stack.pop_back();
      if (n instanceof Area3D && str(n.get_meta('tap_id', '')) === tap_id) {
        if (tap_id !== 'galla' || int(n.get_meta('galla_index', 0)) === 0) {
          return n;
        }
      }
      for (const c of n.get_children()) {
        stack.append(c);
      }
    }
    return null;
  }

  /** The handler a real tap on `c` would reach. */
  _handler_for_control(c, p) {
    if (c instanceof BaseButton) {
      c.pressed.emit();
      return;
    }
    const ev = new InputEventMouseButton();
    ev.button_index = MOUSE_BUTTON_LEFT;
    ev.pressed = true;
    ev.position = c.get_global_transform_with_canvas().affine_inverse().xform(p);
    ev.global_position = p;
    c.gui_input.emit(ev);
    if (c.has_method('_gui_input')) {
      c.call('_gui_input', ev);
    }
  }

  /** A real one-finger drag (mouse with the button held, which the project
   *  also turns into ScreenDrag): 200 px up-left over 0.3 s, then release. */
  async _auto_drag_test() {
    this._auto_next = this._game_t + 2.0;
    const vp = this.get_viewport().get_visible_rect().size;
    const a = vp.mul(new Vector2(0.6, 0.55));
    const b = a.add(new Vector2(-160.0, -120.0));
    const before = this.camera_rig.target_point();
    const xf = this.get_viewport().get_final_transform();
    const down = new InputEventMouseButton();
    down.button_index = MOUSE_BUTTON_LEFT;
    down.button_mask = MOUSE_BUTTON_MASK_LEFT;
    down.pressed = true;
    down.position = xf.xform(a);
    down.global_position = down.position;
    Input.parse_input_event(down);
    const steps = 10;
    for (let i = 0; i < steps; i++) {
      await this.get_tree().create_timer(0.03, true, false, true).timeout.wait();
      if (!is_instance_valid(this)) return;
      const mm = new InputEventMouseMotion();
      mm.button_mask = MOUSE_BUTTON_MASK_LEFT;
      const pt = a.lerp(b, float(i + 1) / float(steps));
      mm.position = xf.xform(pt);
      mm.global_position = mm.position;
      mm.relative = xf.basis_xform(b.sub(a).div(float(steps)));
      Input.parse_input_event(mm);
    }
    const up = down.duplicate();
    up.pressed = false;
    up.button_mask = 0;
    up.position = xf.xform(b);
    up.global_position = up.position;
    Input.parse_input_event(up);
    const mid = this.camera_rig.target_point();
    await this.get_tree().create_timer(1.0, true, false, true).timeout.wait();
    if (!is_instance_valid(this)) return;
    const after = this.camera_rig.target_point();
    print(fmt('[auto] %.2f drag test: camera %s -> %s (release) -> %s (after inertia), mode %s', this._game_t,
      before, mid, after, this.camera_rig.mode_name()));
  }

  /** A real tap at a canvas (viewport) position: mouse press + release, which
   *  the project turns into a touch as well (emulate_touch_from_mouse). */
  async _send_tap(canvas_pos) {
    const wp = this.get_viewport().get_final_transform().xform(canvas_pos);
    const down = new InputEventMouseButton();
    down.button_index = MOUSE_BUTTON_LEFT;
    down.button_mask = MOUSE_BUTTON_MASK_LEFT;
    down.pressed = true;
    down.position = wp;
    down.global_position = wp;
    const move = new InputEventMouseMotion();
    move.position = wp;
    move.global_position = wp;
    Input.parse_input_event(move);
    Input.parse_input_event(down);
    const up = down.duplicate();
    up.pressed = false;
    up.button_mask = 0;
    await this.get_tree().create_timer(0.06, true, false, true).timeout.wait();
    if (!is_instance_valid(this)) return;
    Input.parse_input_event(up);
  }

  // ================================================================ menu expansion (capture + tap check)
  // (web: the data below is kept for parity; the tap check and the captures that use it are left out.)
  /** §15.10 tap test points: [label, world point, expected UiRoot.current_panel].
   *  Round 2 step 2: the rack and every waiter open STAFF › WAITERS, the cash
   *  counters STAFF › CASHIERS, a built table BUILD › TABLES ("daftar"; the
   *  SEATING panel is retired). */
  static TAP_A = [
    ['chai_top', new Vector3(1.70, 0.80, 1.75), 'station:chai'],
    ['chai_pass0_item', new Vector3(2.04, 0.85, 2.59), 'station:chai'],
    ['chai_pass_end', new Vector3(2.10, 0.80, 2.90), 'station:chai'],
    ['pinky', new Vector3(0.70, 0.70, 1.75), 'station:chai'],
    ['lassi_pad_top', new Vector3(1.75, 0.80, 4.20), 'daftar'],
    ['matka_mouth', new Vector3(1.52, 1.02, 3.95), 'daftar'],
    ['tray_rack', new Vector3(1.60, 0.60, 3.42), 'staff:waiters'],
    ['raju_spot', new Vector3(2.45, 0.70, 3.55), 'staff:waiters'],
    ['raju_free_spot', new Vector3(2.20, 0.70, 3.32), 'staff:waiters'],
    ['idle_spot_2', new Vector3(3.65, 0.70, 4.55), 'staff:waiters'],
    ['idle_spot_1', new Vector3(3.10, 0.70, 4.50), 'staff:waiters'],
    ['galla1_desk', new Vector3(2.20, 0.85, 5.40), 'staff:cashiers'],
    ['galla1_cashier', new Vector3(1.30, 0.70, 5.40), 'staff:cashiers'],
    ['galla2_desk', new Vector3(2.20, 0.85, 7.20), 'staff:cashiers'],
    ['galla2_cashier', new Vector3(1.30, 0.70, 7.20), 'staff:cashiers'],
    ['table0_top', new Vector3(3.95, 0.50, 2.00), 'daftar'],
    ['table0_front_charpai', new Vector3(3.95, 0.42, 2.95), 'daftar'],
  ];
  static TAP_B_EXTRA = [
    ['lassi_pass0_item', new Vector3(2.04, 0.85, 4.20), 'station:lassi'],
    ['lassi_cook0', new Vector3(0.95, 0.70, 4.20), 'station:lassi'],
    ['lassi_cook1', new Vector3(0.70, 0.70, 3.30), 'station:lassi'],
    ['lassi_cook2', new Vector3(0.25, 0.70, 4.15), 'station:lassi'],
    ['lassi_cook1_head', new Vector3(0.70, 1.00, 3.30), 'station:lassi'],
    ['lassi_cook2_head', new Vector3(0.25, 1.00, 4.15), 'station:lassi'],
  ];
  /** C: the kadai pad (lassi built, 5 table sets): the pad opens the Daftar,
   *  table 4 beside it opens BUILD › TABLES (also the Daftar). */
  static TAP_C = [
    ['kadai_pad_top', new Vector3(10.70, 0.85, 2.20), 'daftar'],
    ['table4_top', new Vector3(13.60, 0.50, 2.00), 'daftar'],
    ['table4_back_charpai', new Vector3(13.20, 0.42, 1.05), 'daftar'],
  ];
  /** D: the kadai built with 3 cooks and every unlock prop up (L100): counter,
   *  rim, side counter, pass item, the chole sack, the cooks and their heads
   *  open the kadai; also tapped from the kadai focus and the annex view. */
  static TAP_D = [
    ['kadai_counter_top', new Vector3(10.70, 0.85, 2.20), 'station:kadai'],
    ['kadai_rim', new Vector3(10.48, 0.96, 2.18), 'station:kadai'],
    ['kadai_side_counter', new Vector3(11.15, 0.75, 2.20), 'station:kadai'],
    ['kadai_pass0_item', new Vector3(10.40, 0.85, 2.64), 'station:kadai'],
    ['kadai_chole_sack', new Vector3(11.60, 0.32, 2.30), 'station:kadai'],
    ['kadai_cook0', new Vector3(10.70, 0.70, 1.20), 'station:kadai'],
    ['kadai_cook0_head', new Vector3(10.70, 1.00, 1.20), 'station:kadai'],
    ['kadai_cook1', new Vector3(10.25, 0.70, 1.65), 'station:kadai'],
    ['kadai_cook1_head', new Vector3(10.25, 1.00, 1.65), 'station:kadai'],
    ['kadai_cook2', new Vector3(11.15, 0.70, 0.75), 'station:kadai'],
    ['kadai_cook2_head', new Vector3(11.15, 1.00, 0.75), 'station:kadai'],
    ['table4_top', new Vector3(13.60, 0.50, 2.00), 'daftar'],
  ];
  static TAP_D_VIEWS = [['kadai_focus', new Vector3(10.7, 0.0, 2.2)], ['annex', new Vector3(11.0, 0.0, 3.4)]];
  // E (family layout, core and feel C6.1): waiter 4's hall home and the hall
  // view. Wave 1 reaches no new Layout3 name (build plan rule 5):
  static WAITER_HOME_HALL = new Vector3(15.85, 0.0, 3.35);   // = Layout3.WAITER_HOME_HALL (frozen, plan 2.3)
  static HALL_CENTER = new Vector3(18.6, 0.0, 4.1);          // = Layout3.HALL_CENTER (frozen, plan 2.3)
  /** --capture=menu: camera target offset from a ghost pad (pad + tag in view). */
  static GHOST_VIEW_OFFSET = new Vector3(0.5, 0.0, 0.5);
  static TAP_SETTLE = 0.25;
  static TAP_RESULT = 0.35;
  static TAP_CENTRE = 0.7;

  // web: _run_tap_check (--tap-check: stages A-D, or E in the family layout; quits with the fail count) left out: desktop test harness.
  // web: _tap_stage_e (--tap-check stage E: the family layout's hall points) left out with --tap-check.
  // web: _show_ghost_waiter (--tap-check stage E: sim.show_ghost_waiter(true)) left out with --tap-check.
  // web: _tap_points_views (--tap-check: points tapped from several views) left out with --tap-check.
  // web: _tap_stage (--tap-check: one stage from the home view) left out with --tap-check.
  // web: _tap_stage_views (--tap-check: one stage from each listed view) left out with --tap-check.
  // web: _tap_on_screen (--tap-check: a point 24 px inside the screen) left out with --tap-check.
  // web: _gui_cover (--tap-check: the HUD control over a point) left out with --tap-check.
  // web: _menu_capture (--capture=menu: menu-expansion review shots) left out: desktop screenshot harness.

  /** --capture=menu framings (integration review shots): world points that
   *  _frame_points fits between the KAAM bar and the bottom of the screen. */
  static MENU_TOP_PX = 372.0;
  static MENU_BOTTOM_PX = 1272.0;
  /** Close-up zoom per new station (the station's own points are centred). */
  static MENU_STATION_ZOOM = 0.66;
  /** The LASSI board's frame corners (polish round 2: on the wall left of Bittu,
   *  v3_props.LASSI_BOARD_C), framed with the lassi close-ups. */
  static MENU_LASSI_BOARD_POINTS = [new Vector3(0.045, 0.88, 4.36), new Vector3(0.045, 0.23, 5.38)];
  /** The whole dhaba: Pinky and Gopi (heads + timers), the lassi counter's
   *  front and its board's words (polish round 2), the kadai cooks and its
   *  side counter, tables 1 and 2. */
  static MENU_FULL_POINTS = [new Vector3(0.7, 1.75, 1.75), new Vector3(0.7, 1.75, 4.2), new Vector3(2.2, 0.0, 4.7), new Vector3(0.045, 0.5, 5.1),
    new Vector3(10.25, 1.75, 1.3), new Vector3(11.15, 1.75, 1.3), new Vector3(11.8, 0.0, 2.95),
    new Vector3(6.9, 0.0, 7.5), new Vector3(11.0, 0.0, 7.5)];
  /** Build-pad sheet: band height per pad (2 bands + 1 gap; was 3 pads). */
  static PAD_BAND_H = 424;
  static PAD_BAND_GAP = 4;

  // web: _menu_station_shot (--capture=menu: a station close-up) left out: desktop screenshot harness.
  // web: _station_points (--capture=menu: a station's close-up points) left out with --capture=menu.
  // web: _frame_points (--capture=menu: snaps the camera to fit points) left out with --capture=menu.
  // web: _menu_station_moment (--capture=menu: a station's shot moment) left out with --capture=menu.
  // web: _menu_full_moment (--capture=menu: the full-dhaba shot moment) left out with --capture=menu.
  // web: _set_overlays (--capture=menu: HUD on / off for review sheets) left out with --capture=menu.
  // web: _overlay_free_frame (--capture=menu: the frame without HUD, an Image) left out with --capture=menu.
  // web: _overlay_free_band (--capture=menu: rows of that frame) left out with --capture=menu.
  // web: _pad_band (--capture=menu: a ghost pad band for the build-pad sheet) left out with --capture=menu.
  // web: _save_pad_sheet (--capture=menu: menu_buildpads.png) left out with --capture=menu.
  // web: _save_sheet (--capture=menu: stacks image bands into a PNG) left out with --capture=menu.
  // web: _no_cash_burst (--capture=menu: no galla cash burst in flight) left out with --capture=menu.
  // web: _menu_lassi_moment (--capture=menu: the lassi shot moment) left out with --capture=menu.
  // web: _menu_annex_moment (--capture=menu: the annex shot moment) left out with --capture=menu.
  // web: _menu_bubbles_moment (--capture=menu: the two-icon bubbles moment) left out with --capture=menu.
  // web: _new_dishes_in (--capture=menu: dishes beyond each station's dish 1) left out with --capture=menu.
  // web: _menu_tablefood_moment (--capture=menu: new dishes on the tables) left out with --capture=menu.
  // web: _order_has (--capture=menu: an order holding these ids) left out with --capture=menu.
  // web: _waiter_alone (--capture=menu: no other waiter within 0.9 m) left out with --capture=menu.

  /** The tray mix (integration brief): with every new ticket forced to coffee /
   *  naan / chaas / kadai paneer (Game.debug_force_dish, cleared after), a
   *  mid-zoom floor view shot when one waiter carries coffee + naan and another
   *  chaas + paneer at the same time, both walking to a table on screen and
   *  clear of each other; after TRAY_MIX_WAIT s without that frame, the
   *  single-waiter close-up of _menu_tray_follow_shot instead. */
  static TRAY_MIX_WAIT = 150.0;
  static TRAY_MIX_FOCUS = new Vector3(6.3, 0.0, 5.0);
  static TRAY_MIX_ZOOM = 0.56;
  static TRAY_MIX_PAIRS = [['chai.coffee', 'tandoor.naan'], ['lassi.chaas', 'kadai.paneer']];

  // web: _menu_tray_shot (--capture=menu: the tray-mix shot) left out with --capture=menu.
  // web: _menu_tray_mix_moment (--capture=menu: the tray-mix moment) left out with --capture=menu.
  // web: _menu_tray_follow_shot (--capture=menu: the single-waiter tray close-up) left out with --capture=menu.
  // web: _tray_wanted (--capture=menu: a tray order worth the shot) left out with --capture=menu.

  // ================================================================ day / night + zoom (captures, test)
  /** --capture=daynight framing: a wide front view (gate, signboard, road,
   *  parking) and the home view. */
  static DN_WIDE_VIEW = new Vector3(5.2, 0.0, 7.4);
  static DN_WIDE_MULT = 1.75;
  static DN_SETTLE = 1.5;

  // web: _daynight_capture (--capture=daynight: the day / night review shots) left out: desktop screenshot harness.
  // web: _zoom_capture (--capture=zoom: the player zoom at its limits) left out: desktop screenshot harness.

  static ZOOM_OUT_VIEW = new Vector3(5.6, 0.0, 10.4);

  _zt_taps = 0;
  _zt_fails = 0;

  // web: _zt_check (--zoom-test: one ZOOMTEST line) left out with --zoom-test.
  // web: _to_win (--zoom-test: canvas point -> window point) left out with --zoom-test.
  // web: _zt_touch (--zoom-test: a synthetic touch) left out with --zoom-test.
  // web: _zt_drag (--zoom-test: one finger dragged) left out with --zoom-test.
  // web: _zt_drag2 (--zoom-test: two fingers dragged) left out with --zoom-test.
  // web: _zt_wheel (--zoom-test: a wheel notch) left out with --zoom-test.
  // web: _zt_err (--zoom-test: pixels between a ground point and a screen point) left out with --zoom-test.
  // web: _run_zoom_test (--zoom-test: pinch / wheel / magnify test, quits with the fail count) left out: desktop test harness.

  // ================================================================ Munshi-ji bust (capture)
  /** --capture=munshi: pose -> sample line id (its text), entrances
   *  [label, enter, box_side]. */
  static MUNSHI_SHOT_LINES = {
    'idle': 'l1', 'cheer': 'l10', 'worried': 'lw1', 'point': 'lw2',
    'namaste': 'l1', 'ledger': 'l4', 'chai': 'l7',
  };
  static MUNSHI_SHOT_ENTERS = [['right', 'right', ''], ['bottom', 'bottom', ''], ['left', 'right', 'left'],
    ['bottomright', 'bottom_right', 'right']];

  // web: _munshi_capture (--capture=munshi: the bust pose x entrance shots) left out: desktop screenshot harness.
  // web: _munshi_contact_sheets (--capture=munshi: the contact sheets) left out with --capture=munshi.
  // web: _munshi_model_sheet (--capture=munshi: the pose glbs side by side) left out with --capture=munshi.
}

export default Main3;
