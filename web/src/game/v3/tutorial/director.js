// Port of scripts/v3/tutorial/director.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node, Node3D, Control, Area3D, GObject, Vector2, Vector3, Rect2, Transform3D, TYPE_OBJECT, print, push_warning,
  fmt, str, int, float, bool, bindv, load, dget, dhas, dkeys, dvalues, derase, dset, dclear, dempty, is_dict,
  is_bool, is_int, is_num, is_str, typeof_, is_instance_valid, maxf, maxi, mini, snappedf,
} from '../../../gd/index.js';
import { Game, Refs, Fx, Analytics, Ads } from '../../autoload.js';
import { DialogueBox } from './dialogue_box.js';
import { HandPointer } from './hand_pointer.js';
import { ScriptLines } from './script_lines.js';
import { CameraRig } from '../world/camera_rig.js';
import { CharacterRig } from '../world/character_rig.js';
import { GallaNode } from '../world/galla_node.js';
import { Layout3 } from '../world/layout3.js';
import { StationNode } from '../world/station_node.js';
import { Traveller } from '../world/traveller.js';
import { BuildSiteTag } from '../ui/build_site_tag.js';
import { HireSlot } from '../ui/hire_slot.js';
import { TableTag } from '../ui/table_tag.js';
import { TargetMarker } from '../fx/target_marker.js';

// Tutorial step machine (spec §2 timeline + §7 script + critic corrections).
// Reproduces the reference's first ~162 s beat for beat with Munshi-ji, with
// the seated-dhaba flow (user change 2026-10-19: travellers sit on charpais,
// the cook brews a ticket, waiter Raju carries it from the pass):
//
//   intro (L1–L2) → fly to the parked lorry + FOLLOW the scripted traveller
//   to a free seat → he sits (traveller_seated) → Pinky starts his ticket
//   (ticket_started): SETTLE ×1.14 on the chai counter (seat kept in frame
//   when close), gate on settle + 0.05 s → L3 (pause_sim, Pinky + Raju) →
//   zoom back in, hold on the counter → kulhad on the pass / Raju dispatched
//   (item_ready / waiter_picked): FOLLOW Raju to the charpai → served
//   (item_served): FOLLOW the traveller (eats 3 s, walks to the galla) →
//   galla timer pops: SETTLE ×1.12 →
//   L4 (pause_sim) → first sale → +0.3 s L5–L6 → TUTORIAL FOCUS on the chai
//   counter, marker +0.2 s → G1 tap → sheet (HUD reveal 3) → +0.45 s hand on
//   LEVEL UP with the "n/10" caption, the sheet's bar reads "GOAL Lv 10" → G2
//   level 10 → L7 over the sheet → G3 hand on the sheet's X → close →
//   TRANSFER (inject 5 into galla 1, spawns resume, HUD reveal 4) → arrival
//   + 0.05 s → L8–L9 → marker on the cash counter → G4 tap → cash floor 100
//   → hand on HIRE → G5 hired → hand on X → closed → +0.5 s L10 →
//   WAITER BEAT (UX fix A9 / D3, checkpoint "waiter"): fly to the tray rack →
//   LW1–LW2 → the WAITERS rack tag appears (it already shows during LW2),
//   hand on the tag (a marker over the rack only if the tag is missing) →
//   WAITERS opens → cash floor = the hire cost (a visible "+n from
//   Munshi-ji" gift only when the cash is short) → hand on HIRE → hired →
//   hand on X → closed → fly home → LW3, L12 (TASKS bar drops in with a
//   pulsing ring; the hand only on a claimable card) → chain end: HUD
//   reveal 6, free play.
//   SEATS BEAT (free play, checkpoint "seats"): the first door line that
//   lasts 2 s (a prewarm of 6 at 45 s if none came, skipped at 90 s) → LT1
//   over the home view (full seats, the door line) → LT2 while the camera
//   flies to the next ghost table and its ADD TABLE tag pops in → hand on
//   the tag → SEATING opens → cash floor = the table cost → hand on ADD →
//   table added → the new table pops in, then the camera flies home.
//   First task claim (+0.17 s; remembered until the seats beat is done;
//   fallback if the player never claims) → L14 (no dim, HUD extras hidden) →
//   ad bubble (looping countdown) → hand on it → FREE CASH popup (no ₹299
//   offer in session 1, D7) → hand on ▶ WATCH AD → reward → +0.3 s L15–L16 →
//   HUD back → hand on BUILD → BUILD › TANDOOR → built → hand on X → closed →
//   fly home → +0.2 s L17 → done (free play, auto ad bubbles on; the NEXT
//   chip shows itself, MunshiNotes runs the drag hint).
//   Round 2 step 1: allows_next_chip() lets the NEXT chip show its goal
//   ("NEXT: TANDOOR · Save …") in the free step whenever no line is up, so
//   there is no stretch without a goal. If the player builds the tandoor
//   from it before the ad chain, L16 ("We can afford a TANDOOR now") is
//   left out and the chain goes from L15 straight to L17.
//   Round 2 step 2 (0.3.4, docs/round2/ui-proposal.md §3.7; owner decisions
//   4 and 5: STAFF for people, BUILD for things, controls appear when first
//   needed). Supersedes the waiter / L12 / seats parts above:
//   - Cashier beat: the cash counter opens STAFF › CASHIERS (panel kind
//     "staff"; only HIRE and the X work there). As it closes, Game.reveal_hud
//     ("staff") brings the STAFF button in with its gold burst, and L10
//     ("… All your staff are in STAFF.") rings it.
//   - Waiter beat, problem first: Sim.inject_orders(3) seats three
//     travellers at once (as many as there are free seats); LW1 waits
//     until WAITER_PLATES plates sit on the pass with orange wait rings
//     (WAITER_PLATES_TIMEOUT at most). No pause_sim (it would freeze
//     travellers on the road crossing while the traffic runs). LW2 "Tap
//     STAFF and HIRE a second waiter." rings STAFF; then the hand on STAFF
//     (S_TAP_STAFF; a tap on the rack or a waiter opens it too) -> STAFF ›
//     WAITERS (switched there if it opened on another tab) -> hand on HIRE
//     -> hired -> hand on X -> home, LW3. No rack tag, no S_TAP_RACK.
//   - TASKS are out of the chain (no L12): in the free step the first
//     claimable task reveals the one-task strip (Game.reveal_hud("tasks");
//     MunshiNotes shows the non-blocking "Task done! Tap CLAIM" chip). Its
//     claim still starts the ad chain.
//   - Seats beat: LT2 "Tap the new TABLE: four more seats." over the ghost
//     table's "+ TABLE" tag -> its 2-tap card (panel "quick:tables"; BUILD ›
//     TABLES when the player goes there) -> hand on BUILD -> the table.
//     The 45 s nudge prewarms the free seats + SEATS_NUDGE_EXTRA, so a
//     door line forms every time (was a fixed 6: skipped in about half).
//     Fix round 1: when diners who finish free their seats as the nudged
//     travellers walk in (seed 74: 7 sent, door line 0 for 45 s), a
//     top-up nudge follows every SEATS_RENUDGE_S (it also counts half the
//     seated diners), SEATS_NUDGES in all; the skip moves to
//     SEATS_SKIP_AT = 110 s.
//   - BUILD appears as L16 says "Tap BUILD" (Game.reveal_hud("build"), the
//     HUD keeps that button through the line, so its burst is seen).
//   - The gear, and STAFF / BUILD when a beat was skipped, come with the
//     tutorial's end (Game's own reveal rules).
//   Core and feel (W3-TUT, build plan revision 2). Supersedes the waiter,
//   seats and ad parts above where they differ:
//   - C2.6: the bottleneck meter is revealed as the waiter beat starts
//     (Game.reveal_hud("meter") on entering waiter_lines, ~1:17; the HUD
//     prints "[hud] meter revealed at <t>"); lesson_stage() says which row
//     it pulses: "waiters" from waiter_lines to waiter_done, "seats" from
//     seats_lines to seats_done, else "".
//   - C3.1: the waiter is hired in the world. LW2 ("Tap the new WAITER,
//     then HIRE.") unlocks UiRoot's "+ WAITER" tag over the ghost waiter and
//     rings it; tap_staff points the hand at the tag; the tag opens the
//     2-tap card (panel "quick:waiters") by the oldest waiting plate; the
//     hand goes on its HIRE. A card hire skips close_waiters (UiRoot closes
//     the card itself): the camera holds on the pass WAITER_HIRE_HOLD s
//     while the new waiter takes the oldest plate, then flies home for LW3
//     ("[tutorial] waiter beat: hired via card"). STAFF, the rack and the
//     waiters still open STAFF › WAITERS, and that path is unchanged.
//   - C2.3: plates held on the plate stool count as waiting plates.
//   - C4.1: the seats lesson always fires. SEATS_FILL_AT s into the free
//     step with no door line and the player idle,
//     Sim.fill_for_seats_beat(SEATS_FILL_DOOR) fills every free seat and
//     stands travellers at the gate (the line waits: C2.1); the door-line
//     trigger then plays LT1 / LT2 within free + 8 s ("[tutorial] seats
//     beat: filled <n>"). A gate line that drains first (diners leave, or a
//     panel was open) is filled again once the player is idle, up to
//     SEATS_FILLS fills (W3-FIX). No prewarm nudges and no "no_door_line"
//     skip any more: tutorial_seats_skipped {why: "fill_failed"} only from
//     SEATS_FAILSAFE_AT on, with no door line, once the fill placed nobody
//     or every fill is spent (or at the SEATS_GIVEUP_AT backstop); the
//     "tables_max" skip stays.
//   - C7.2: with no rewarded ad ready at the ad beat, L14, L15 and the
//     bubble are left out ("[tutorial] ad beat skipped: no ad"): ad_deal
//     goes straight to the BUILD beat, which says L16 itself.
//   - The meter's taps (meter_row, meter_road), event_button and home_hall
//     are never in a beat's allow list (they work only where "*" is).
// W4-FIX (final review):
//   - Munshi-ji's top-up before the waiter, table and tandoor purchases
//     (_gift_once, tutorial keys "gift_waiter" / "gift_table" /
//     "gift_tandoor") is given at most once per beat and save: re-entering
//     the beat (the card closed, the cash spent in a sheet) does not grant
//     it again. The Sim keeps selling, so the purchase stays reachable.
//   - waiter_lines and ad_deal close a panel the player opened during their
//     waits before the lines (LW1 / LW2, L14) play; ad_deal also blocks the
//     HUD buttons during its wait (up to 1 s + AD_READY_WAIT on a relaunch).
//   - The free step does not count the analytics consent card as idle, so
//     the nudge hand and the fallback ad chain wait for its answer.
//   - Closing FREE BONUS without the video is a decline (rewarded ads are
//     opt-in): the beat moves on to L15 / L16 and the BUILD beat ("[tutorial]
//     ad beat: FREE BONUS closed without the video").
// Dhaba growth step 4 (7 Nov, docs/growth/plan.md; owner: a 3-minute shack
// build with one free FINISH NOW). A new game starts on the chai cart
// (Game.stage() 0): L1c instead of L1, the first traveller, the first sale
// and the chai lesson run as before, then (instead of the transfer) the
// GROW BEAT, checkpoint "grow": spawns resume and the camera goes home, G1
// ("Chai is selling fast! This cart needs a roof now."), G2 brings BUILD in
// and names it -> hand on BUILD -> hand on THE SHACK's BUILD (a one-time
// top-up "gift_shack" keeps it affordable) -> the construction starts
// (Game.build_job_changed) -> fly to the site, G3 -> hand on the tag's
// "FINISH NOW · FREE" -> Game finishes the build, saves and the scene reloads
// as the shack -> checkpoint "shack": the reveal plays, then "shack_done",
// then the transfer and every later beat exactly as before (the shack has a
// second cash counter, waiter and table). If the player waits instead, the
// build finishes by time and the same reload follows. A game that starts on
// the dhaba (old saves) never sees the grow beat.
//
// hold_spawns is on from the start until the transfer (nobody else walks in
// between the first sale and the transfer — critic). Pause dialogues are
// gated on the camera's settle + 0.05 s, not on a timer percentage. Line 14
// does not wait for the claim count-up. Tutorial-chain dialogue keeps the
// already-revealed HUD extras; only the post-claim chain hides them.
//
// Save/resume: Game.tutorial["step"] holds the last checkpoint (CHECKPOINTS);
// a resumed game re-enters at that beat (derived from the economy state
// where possible). Game.tutorial["done"] ends it for good.
//
// Every other module is reached through Refs and tolerated when null.
// Resume (UX fix): "hired" / "waiter" land in the waiter beat while fewer
// than 2 waiters are hired (an old save from before the fix at "hired" or
// "free" too), else LW3/L12 is skipped to L12 only; "seats" resumes free play
// with the seats beat done.
//
// Sim signals the walk beats listen to (each connected only if it exists;
// argument lists may vary — handlers take up to 6 Variants and find the
// Traveller / waiter among them, or inside a ticket object / Dictionary via
// its `traveller` / `customer` / `waiter` field):
//   traveller_seated(...)            → he sat down (also traveller_sat, and
//                                      the Traveller's own seated / sat_down)
//   ticket_started(...)              → the cook started his ticket (also
//                                      station_service_started, and the chai
//                                      StationNode's service_started)
//   item_ready(...)                  → the item is on the pass (also
//                                      item_cooked, ticket_done,
//                                      StationNode.service_done)
//   waiter_assigned / waiter_dispatched(...) → a waiter is heading for it
//   waiter_picked(...)               → the waiter lifted it onto his tray
//                                      (also item_picked)
//   item_served(...)                 → the item is on his table (also
//                                      item_delivered, waiter_served, and the
//                                      Traveller's food_served / item_served /
//                                      got_food)
//   galla_service_started(...)       → the galla timer popped (also galla 1's
//                                      GallaNode.service_started)
//   sale(...) / first_sale / Traveller.paid → the first bill is in
// Watchdogs behind the signals (a missing or renamed signal degrades to the
// old timing instead of soft-locking the tutorial):
//   - the traveller's FSM state name, read at runtime from his script's `S`
//     enum (SEATED_STATES / FED_STATES / PAY_STATES);
//   - Traveller.is_seated() or a bool `seated` property; the chai
//     StationNode's is_busy() once he is seated (= his ticket is cooking);
//   - positions: still inside the dhaba at a Layout3.SEATS spot (read at
//     runtime) = seated; Raju walking during the brew = dispatched; the
//     traveller sitting still then walking = served; still at the galla pay
//     spot = at the galla;
//   - per-beat timeouts.
// The waiter to follow comes from the signal args, else Sim.waiters[0], else
// Sim.get_waiter(0), else a character under the Sim named / classed "waiter"
// or Game.waiter_staff_name(0) ("Raju"); searched again every 0.5 s while
// missing.

// ------------------------------------------------------------------ steps
const S_IDLE = "idle";
const S_INTRO = "intro";
const S_FOLLOW = "follow";
const S_SEATED = "seated";
const S_CHAI_PAUSE = "chai_pause";
const S_BREW = "brew";
const S_DELIVER = "deliver";
const S_TO_GALLA = "to_galla";
const S_GALLA_PAUSE = "galla_pause";
const S_WAIT_SALE = "wait_sale";
const S_FIRST_SALE = "first_sale";
const S_TAP_CHAI = "tap_chai";
const S_LEVEL = "level";
const S_LINE7 = "line7";
const S_TAP_OUT = "tap_out";
const S_TRANSFER = "transfer";
const S_GROW_LINES = "grow_lines";
const S_GROW_BTN = "grow_btn";
const S_GROW_ROW = "grow_row";
const S_GROW_SITE = "grow_site";
const S_SHACK_OPEN = "shack_open";
const S_TAP_GALLA = "tap_galla";
const S_HIRE = "hire";
const S_CLOSE_GALLA = "close_galla";
const S_WRAP = "wrap";
const S_WAITER_LINES = "waiter_lines";
// Round 2 step 2: the hand on the HUD STAFF button (was S_TAP_RACK).
const S_TAP_STAFF = "tap_staff";
const S_HIRE_WAITER = "hire_waiter";
const S_CLOSE_WAITERS = "close_waiters";
const S_WAITER_DONE = "waiter_done";
const S_FREE = "free";
const S_SEATS_LINES = "seats_lines";
const S_TAP_TABLE = "tap_table";
const S_ADD_TABLE = "add_table";
const S_SEATS_DONE = "seats_done";
const S_AD_DEAL = "ad_deal";
const S_BUBBLE = "bubble";
const S_VIP = "vip";
const S_AD_LINES = "ad_lines";
const S_BUILD_BTN = "build_btn";
const S_BUILD_ROW = "build_row";
const S_BUILD_CLOSE = "build_close";
const S_OUTRO = "outro";
const S_DONE = "done";

// Saved checkpoints, in order.
const CHECKPOINTS = ["intro", "first_sale", "grow", "shack", "transfer", "hired", "waiter", "free", "seats", "ad_deal", "build", "done"];
// Steps that keep the marker alive (it is cleared on any other step).
const KEEP_MARKER = ["tap_chai", "level", "tap_galla", "hire"];
// The seats beat's steps (a claim during them is remembered).
const SEATS_STEPS = ["seats_lines", "tap_table", "add_table", "seats_done"];
// The scripted first-traveller beats: Sim events only count while one of
// these runs (nobody else is in the dhaba then — hold_spawns).
const WALK_STEPS = ["follow", "seated", "chai_pause", "brew", "deliver", "to_galla", "galla_pause", "wait_sale"];
// Fields of a ticket object / Dictionary that may hold its traveller / waiter.
const TRAV_KEYS = ["traveller", "customer", "for_traveller", "guest", "diner", "owner"];
const WAITER_KEYS = ["waiter", "carrier", "runner", "assigned_waiter"];
// Traveller FSM state names (Traveller.S keys, read at runtime) that mean
// "sitting at a charpai" / "has his food (or is past it)" / "the galla timer
// runs". Used only as watchdogs behind the Sim signals.
const SEATED_STATES = ["SEATED", "SITTING", "SIT", "AT_SEAT", "ORDERED", "ORDERING",
  "WAIT_FOOD", "WAITING_FOOD", "WAIT_ITEM", "WAITING_ITEM"];
const FED_STATES = ["EATING", "EAT", "TO_GALLA", "GALLA_QUEUE"];
const PAY_STATES = ["PAYING"];
const LAYOUT_PATH = "res://scripts/v3/world/layout3.gd";

// ------------------------------------------------------------------ HUD reveal (spec 4.1)
const REVEAL_PILL = 1;
const REVEAL_MONEY = 2;
const REVEAL_RATE = 3;
const REVEAL_MANAGER = 4;
const REVEAL_TASKS = 5;
const REVEAL_FULL = 6;

// ------------------------------------------------------------------ tuning
const LEVEL_GATE = 10;
const HIRE_FLOOR = 100.0;
const INJECT_COUNT = 5;
// The injected galla line appears this long into the transfer flight.
const INJECT_DELAY = 0.5;
const INTRO_DELAY = 0.25;
// Fly starts 0.69 s after the dismissing tap; `closed` arrives 0.2 s after it.
const FLY_DELAY = 0.49;
const FLY_TIMEOUT = 0.9;
const SETTLE_GATE = 0.05;
const SETTLE_TIMEOUT = 0.8;
const STATION_SETTLE_ZOOM = 1.14;
const GALLA_SETTLE_ZOOM = 1.12;
const TRANSFER_TIMEOUT = 1.3;
const AFTER_SALE = 0.3;
const MARKER_DELAY = 0.2;
const HAND_DELAY = 0.45;
const RETARGET_PAUSE = 0.15;
const WRAP_DELAY = 0.5;
const CLAIM_TO_LINE = 0.17;
const REWARD_TO_LINE = 0.3;
const OUTRO_DELAY = 0.2;
// Outro after the BUILD beat: how long the camera stays on the new tandoor
// before flying home, and where on screen the tandoor sits meanwhile.
const OUTRO_TANDOOR_S = 2.0;
const OUTRO_TANDOOR_SCREEN = new Vector2(0.5, 0.32);
const BUBBLE_HAND_DELAY = 0.5;
const BUILD_HAND_DELAY = 0.4;
const TASK_HAND_DELAY = 0.35;
// Free play before the ad chain: nudge a claimable card, then fall back.
const NUDGE_AFTER = 25.0;
const FALLBACK_READY = 35.0;
const FALLBACK_FREE = 120.0;
const IDLE_BEFORE_CHAIN = 1.0;
// Scripted traveller watchdogs (signals normally arrive first).
const STILL_SPEED = 0.05;
const STILL_TIME = 0.35;
const MOVE_SPEED = 0.4;
const MOVE_TIME = 0.2;
const ARRIVE_RADIUS = 0.9;
const SEAT_RADIUS = 1.0;
const WALK_TIMEOUT = 30.0;
const SALE_TIMEOUT = 14.0;
// Seated beat: let the sit pose + order bubble read before the camera swings
// to the counter; never wait longer than SEAT_COOK_TIMEOUT for the ticket.
const SEAT_DWELL = 0.15;
const SEAT_COOK_TIMEOUT = 2.5;
// After L3: wait for the kulhad on the pass / Raju (then follow him).
const BREW_TIMEOUT = 10.0;
// Raju walking it over; then the traveller eats (3 s) and leaves his seat.
const DELIVER_TIMEOUT = 20.0;
// How often (s) to look for Raju again while he cannot be found.
const WAITER_SCAN_EVERY = 0.5;
// Chai-pause framing: the counter, pulled toward the seated traveller when
// he sits within SEAT_FRAME_MAX m (so his order bubble stays in frame).
const SEAT_FRAME_W = 0.4;
const SEAT_FRAME_MAX = 6.5;
// Camera framing (fixer re-layout 2026-10-20; targets checked with an
// ortho projection of Layout3: intro = the whole interior above the dialogue,
// galla view / free-play home = Pinky (back corner, top), both table sets,
// galla 1 and galla 2's desk, the gate at the bottom-left).
const INTRO_OFFSET = new Vector3(1.3, 0.0, 0.9);
const GALLA_VIEW_OFFSET = new Vector3(0.4, 0.0, -1.4);
// Camera target relative to the wall-ad anchor (y cancels the anchor height).
// UX fix A4 (2026-10-22): the anchor projects at about (496, 637), so the
// 104 x 156 bubble sits unclamped inside the safe band (x 70..650, y
// 560..950) with Pinky at the chai counter below-left of it (the old
// (-1.3, -1.9, 2.2) put it at y 458: clamped under the HUD buttons). The view
// is restored after the ad lines.
const BUBBLE_VIEW_OFFSET = new Vector3(-2.0, -1.9, -0.2);
// L10 ("two cashiers"): both cashiers and their lines in
// frame (Bablu sits at the left edge of the home view), Pinky above them.
const GALLA_PAIR_VIEW = new Vector3(2.25, 0.0, 4.7);
const SHEET_HAND_REL = new Vector2(0.5, 0.8);
// World tags (rack, ADD TABLE): the fingertip near the bottom-right corner,
// so the glove (below-right of the tip) leaves the label readable.
const TAG_HAND_REL = new Vector2(0.9, 0.8);
const GALLA_MARKER_TIP = 2.1;
const TASK_CARD_MIDDLE = 1;
// Waiter beat (A9): camera target relative to the tray rack (the rack and
// the chai pass at about screen y 420, above Munshi-ji's bust).
const WAITER_VIEW_OFFSET = new Vector3(1.6, 0.0, 1.6);
// Round 2 step 2 waiter beat (problem first): orders injected at once, the
// plates that must wait on the pass before LW1 opens, and the longest wait
// for them (s; LW1 opens anyway after it).
const WAITER_INJECT = 3;
const WAITER_PLATES = 2;
const WAITER_PLATES_TIMEOUT = 9.0;
// C3.1: after a hire from the 2-tap card the camera stays on the pass this
// long (the new waiter pops in and takes the oldest plate), then flies home
// (0.5 s before LW3, so the pass stays in view about 1.7 s). 1.2 s is what
// the STAFF path spent on its X, so free play starts when it did.
const WAITER_HIRE_HOLD = 1.2;
// The ad bubble: fingertip on the bubble's lower right, so the glove leaves
// "+1,000 / ▶ WATCH AD" readable.
const BUBBLE_HAND_REL = new Vector2(0.8, 0.8);
// Seats beat (A9): camera target relative to the next ghost table (the table
// at about screen y 548, its ADD TABLE tag's top below the TASKS bar at
// y ~400; the spec's (1.6, 0, 1.6) put the tag under the bar); a door
// line must last SEATS_DOOR_S.
// Core and feel C4.1 (replaces the 45 s prewarm nudges, which left the
// beat at free + 50 s on the 30 fps seeds 41 and 46: 5 of 8 seats were
// still free when the free step began and the arrivals never outran them
// before the nudge): SEATS_FILL_AT s into the free step with no door line
// and the player idle (IDLE_BEFORE_CHAIN: the trigger needs that too),
// Sim.fill_for_seats_beat(SEATS_FILL_DOOR) seats a traveller on every free
// seat and stands SEATS_FILL_DOOR more at the gate (fixed models, no rng
// draw); the trigger then fires 2 s later. W3-FIX: the gate line can drain
// before that (earlier diners leave and the travellers at the gate take
// their seats, often while a panel is open), so with no door line the fill
// runs again once the player is idle, SEATS_REFILL_S after the last one,
// SEATS_FILLS times a session at most. From SEATS_FAILSAFE_AT on, with no
// door line, the beat is skipped (tutorial_seats_skipped {why:
// "fill_failed"}) only when the fill placed nobody (no Sim hook) or every
// fill is spent and SEATS_REFILL_S has passed since the last; a door line
// always waits for the player's calm. SEATS_GIVEUP_AT (wave 2's last skip
// time) is the backstop for a player who is never idle.
// SEATS_SHOW_S = how long the new table is shown before home.
const SEATS_VIEW_OFFSET = new Vector3(0.8, 0.0, 0.8);
const SEATS_DOOR_S = 2.0;
const SEATS_FILL_AT = 3.0;
const SEATS_FILL_DOOR = 3;
const SEATS_FILLS = 3;
const SEATS_REFILL_S = 2.0;
const SEATS_FAILSAFE_AT = 20.0;
const SEATS_GIVEUP_AT = 110.0;
const SEATS_SHOW_S = 2.0;
// The bubble view (S_BUBBLE) is flown to unless the wall-ad anchor already
// projects inside this rect (the 104x156 bubble is then not clamped).
const BUBBLE_SAFE = new Rect2(70.0, 560.0, 580.0, 390.0);
// Anchors that appear with a short delay (world tags poll at 0.2 s and pop
// in): resolved for up to this long.
const ANCHOR_WAIT = 1.0;
// C7.2 (W3-FIX): on a relaunch at the ad beat, the longest wait (s) for the
// first rewarded load before the beat is left out.
const AD_READY_WAIT = 8.0;
// Step 4: where the camera looks at the shack's building site (the tag hangs
// at BuildSiteTag.POINTS["shack"]), the pause before G3, and the longest
// wait for the shack's reveal after the reload.
const GROW_SITE_VIEW = new Vector3(4.2, 0.0, 2.2);
const GROW_SITE_DELAY = 1.0;
const SHACK_REVEAL_MAX = 6.0;
const SHACK_OPEN_DELAY = 0.8;
// Soft launch analytics: every beat in its canonical order. tutorial_step
// carries its 1-based index "i" (GameAnalytics design id
// tutorial:step:<ii>_<step>, so the funnel sorts in play order) and "t", the
// seconds of play since the tutorial started or resumed this session.
const STEP_ORDER = ["intro", "follow", "seated", "chai_pause", "brew", "deliver", "to_galla", "galla_pause",
  "wait_sale", "first_sale", "tap_chai", "level", "line7", "tap_out", "grow_lines", "grow_btn", "grow_row",
  "grow_site", "shack_open", "transfer", "tap_galla", "hire",
  "close_galla", "wrap", "waiter_lines", "tap_staff", "hire_waiter", "close_waiters", "waiter_done", "free",
  "seats_lines", "tap_table", "add_table", "seats_done", "ad_deal", "bubble", "vip", "ad_lines", "build_btn",
  "build_row", "build_close", "outro", "done"];

export class Director extends Node {
  static S_IDLE = S_IDLE;
  static S_INTRO = S_INTRO;
  static S_FOLLOW = S_FOLLOW;
  static S_SEATED = S_SEATED;
  static S_CHAI_PAUSE = S_CHAI_PAUSE;
  static S_BREW = S_BREW;
  static S_DELIVER = S_DELIVER;
  static S_TO_GALLA = S_TO_GALLA;
  static S_GALLA_PAUSE = S_GALLA_PAUSE;
  static S_WAIT_SALE = S_WAIT_SALE;
  static S_FIRST_SALE = S_FIRST_SALE;
  static S_TAP_CHAI = S_TAP_CHAI;
  static S_LEVEL = S_LEVEL;
  static S_LINE7 = S_LINE7;
  static S_TAP_OUT = S_TAP_OUT;
  static S_TRANSFER = S_TRANSFER;
  static S_GROW_LINES = S_GROW_LINES;
  static S_GROW_BTN = S_GROW_BTN;
  static S_GROW_ROW = S_GROW_ROW;
  static S_GROW_SITE = S_GROW_SITE;
  static S_SHACK_OPEN = S_SHACK_OPEN;
  static S_TAP_GALLA = S_TAP_GALLA;
  static S_HIRE = S_HIRE;
  static S_CLOSE_GALLA = S_CLOSE_GALLA;
  static S_WRAP = S_WRAP;
  static S_WAITER_LINES = S_WAITER_LINES;
  static S_TAP_STAFF = S_TAP_STAFF;
  static S_HIRE_WAITER = S_HIRE_WAITER;
  static S_CLOSE_WAITERS = S_CLOSE_WAITERS;
  static S_WAITER_DONE = S_WAITER_DONE;
  static S_FREE = S_FREE;
  static S_SEATS_LINES = S_SEATS_LINES;
  static S_TAP_TABLE = S_TAP_TABLE;
  static S_ADD_TABLE = S_ADD_TABLE;
  static S_SEATS_DONE = S_SEATS_DONE;
  static S_AD_DEAL = S_AD_DEAL;
  static S_BUBBLE = S_BUBBLE;
  static S_VIP = S_VIP;
  static S_AD_LINES = S_AD_LINES;
  static S_BUILD_BTN = S_BUILD_BTN;
  static S_BUILD_ROW = S_BUILD_ROW;
  static S_BUILD_CLOSE = S_BUILD_CLOSE;
  static S_OUTRO = S_OUTRO;
  static S_DONE = S_DONE;
  static get CHECKPOINTS() { return CHECKPOINTS; }
  static get KEEP_MARKER() { return KEEP_MARKER; }
  static get SEATS_STEPS() { return SEATS_STEPS; }
  static get WALK_STEPS() { return WALK_STEPS; }
  static get TRAV_KEYS() { return TRAV_KEYS; }
  static get WAITER_KEYS() { return WAITER_KEYS; }
  static get SEATED_STATES() { return SEATED_STATES; }
  static get FED_STATES() { return FED_STATES; }
  static get PAY_STATES() { return PAY_STATES; }
  static LAYOUT_PATH = LAYOUT_PATH;
  static REVEAL_PILL = REVEAL_PILL;
  static REVEAL_MONEY = REVEAL_MONEY;
  static REVEAL_RATE = REVEAL_RATE;
  static REVEAL_MANAGER = REVEAL_MANAGER;
  static REVEAL_TASKS = REVEAL_TASKS;
  static REVEAL_FULL = REVEAL_FULL;
  static LEVEL_GATE = LEVEL_GATE;
  static HIRE_FLOOR = HIRE_FLOOR;
  static INJECT_COUNT = INJECT_COUNT;
  static INJECT_DELAY = INJECT_DELAY;
  static INTRO_DELAY = INTRO_DELAY;
  static FLY_DELAY = FLY_DELAY;
  static FLY_TIMEOUT = FLY_TIMEOUT;
  static SETTLE_GATE = SETTLE_GATE;
  static SETTLE_TIMEOUT = SETTLE_TIMEOUT;
  static STATION_SETTLE_ZOOM = STATION_SETTLE_ZOOM;
  static GALLA_SETTLE_ZOOM = GALLA_SETTLE_ZOOM;
  static TRANSFER_TIMEOUT = TRANSFER_TIMEOUT;
  static AFTER_SALE = AFTER_SALE;
  static MARKER_DELAY = MARKER_DELAY;
  static HAND_DELAY = HAND_DELAY;
  static RETARGET_PAUSE = RETARGET_PAUSE;
  static WRAP_DELAY = WRAP_DELAY;
  static CLAIM_TO_LINE = CLAIM_TO_LINE;
  static REWARD_TO_LINE = REWARD_TO_LINE;
  static OUTRO_DELAY = OUTRO_DELAY;
  static OUTRO_TANDOOR_S = OUTRO_TANDOOR_S;
  static get OUTRO_TANDOOR_SCREEN() { return OUTRO_TANDOOR_SCREEN.copy(); }
  static BUBBLE_HAND_DELAY = BUBBLE_HAND_DELAY;
  static BUILD_HAND_DELAY = BUILD_HAND_DELAY;
  static TASK_HAND_DELAY = TASK_HAND_DELAY;
  static NUDGE_AFTER = NUDGE_AFTER;
  static FALLBACK_READY = FALLBACK_READY;
  static FALLBACK_FREE = FALLBACK_FREE;
  static IDLE_BEFORE_CHAIN = IDLE_BEFORE_CHAIN;
  static STILL_SPEED = STILL_SPEED;
  static STILL_TIME = STILL_TIME;
  static MOVE_SPEED = MOVE_SPEED;
  static MOVE_TIME = MOVE_TIME;
  static ARRIVE_RADIUS = ARRIVE_RADIUS;
  static SEAT_RADIUS = SEAT_RADIUS;
  static WALK_TIMEOUT = WALK_TIMEOUT;
  static SALE_TIMEOUT = SALE_TIMEOUT;
  static SEAT_DWELL = SEAT_DWELL;
  static SEAT_COOK_TIMEOUT = SEAT_COOK_TIMEOUT;
  static BREW_TIMEOUT = BREW_TIMEOUT;
  static DELIVER_TIMEOUT = DELIVER_TIMEOUT;
  static WAITER_SCAN_EVERY = WAITER_SCAN_EVERY;
  static SEAT_FRAME_W = SEAT_FRAME_W;
  static SEAT_FRAME_MAX = SEAT_FRAME_MAX;
  static get INTRO_OFFSET() { return INTRO_OFFSET.copy(); }
  static get GALLA_VIEW_OFFSET() { return GALLA_VIEW_OFFSET.copy(); }
  static get BUBBLE_VIEW_OFFSET() { return BUBBLE_VIEW_OFFSET.copy(); }
  static get GALLA_PAIR_VIEW() { return GALLA_PAIR_VIEW.copy(); }
  static get SHEET_HAND_REL() { return SHEET_HAND_REL.copy(); }
  static get TAG_HAND_REL() { return TAG_HAND_REL.copy(); }
  static GALLA_MARKER_TIP = GALLA_MARKER_TIP;
  static TASK_CARD_MIDDLE = TASK_CARD_MIDDLE;
  static get WAITER_VIEW_OFFSET() { return WAITER_VIEW_OFFSET.copy(); }
  static WAITER_INJECT = WAITER_INJECT;
  static WAITER_PLATES = WAITER_PLATES;
  static WAITER_PLATES_TIMEOUT = WAITER_PLATES_TIMEOUT;
  static WAITER_HIRE_HOLD = WAITER_HIRE_HOLD;
  static get BUBBLE_HAND_REL() { return BUBBLE_HAND_REL.copy(); }
  static get SEATS_VIEW_OFFSET() { return SEATS_VIEW_OFFSET.copy(); }
  static SEATS_DOOR_S = SEATS_DOOR_S;
  static SEATS_FILL_AT = SEATS_FILL_AT;
  static SEATS_FILL_DOOR = SEATS_FILL_DOOR;
  static SEATS_FILLS = SEATS_FILLS;
  static SEATS_REFILL_S = SEATS_REFILL_S;
  static SEATS_FAILSAFE_AT = SEATS_FAILSAFE_AT;
  static SEATS_GIVEUP_AT = SEATS_GIVEUP_AT;
  static SEATS_SHOW_S = SEATS_SHOW_S;
  static get BUBBLE_SAFE() { return BUBBLE_SAFE.copy(); }
  static ANCHOR_WAIT = ANCHOR_WAIT;
  static AD_READY_WAIT = AD_READY_WAIT;
  static get GROW_SITE_VIEW() { return GROW_SITE_VIEW.copy(); }
  static GROW_SITE_DELAY = GROW_SITE_DELAY;
  static SHACK_REVEAL_MAX = SHACK_REVEAL_MAX;
  static SHACK_OPEN_DELAY = SHACK_OPEN_DELAY;
  static get STEP_ORDER() { return STEP_ORDER; }

  auto_start = true;

  _dialogue = null;
  _hand = null;
  _trav = null;

  _started = false;
  _step = S_IDLE;
  _gen = 0;
  _step_t = 0.0;
  _resume_once = false;
  // Seconds of play since the tutorial started or resumed this session
  // (analytics; counts only while the game runs, not while it is in the
  // background).
  _tut_s = 0.0;

  _cam_done = false;
  _cam_expect = "";
  _marker_on = false;
  _open_panels = {};
  _vip_taken = false;
  // The tandoor was built in the BUILD beat (not earlier from the NEXT chip):
  // the outro shows it popping in before flying home.
  _show_tandoor = false;
  _ad_delay = CLAIM_TO_LINE;
  // Camera target before the wall-ad beat flew to the painted ad (restored
  // when the HUD comes back after L16). INF = nothing to restore.
  _bubble_return = Vector3.INF;

  // First-traveller events seen so far (latched; reset on spawn).
  _ev_seated = false;
  _ev_cooking = false;
  _ev_ready = false;
  _ev_dispatched = false;
  _ev_picked = false;
  _ev_served = false;
  _ev_galla = false;
  _waiter = null;

  // Scripted traveller motion (XZ), reset on every step.
  _last_pos = Vector3.ZERO;
  _still_t = 0.0;
  _move_t = 0.0;
  _was_still = false;
  _seen_move = false;
  // Waiter motion (S_BREW fallback for a missed dispatch / pick-up signal).
  _w_last = Vector3.ZERO;
  _w_move_t = 0.0;
  _w_seen = false;
  _w_scan_t = 0.0;
  // Traveller.S value -> key name (read once from the traveller's script).
  // (int keys: a Map.)
  _state_names = new Map();
  _state_names_read = false;

  _layout_map = {};
  _layout_loaded = false;
  _seats_cache = [];
  _seats_loaded = false;

  _free_t = 0.0;
  _ready_t = 0.0;
  _idle_t = 0.0;
  // Seats beat: free-play seconds before it is done, the door line's run,
  // tables when it started, a claim that came before it was done.
  _seats_t = 0.0;
  _door_t = 0.0;
  _tables0 = 0;
  _claim_pending = false;
  // C4.1: seats-beat fills this session, the _seats_t of the last one and
  // how many travellers it placed (-1 = none yet).
  _seats_fills = 0;
  _seats_fill_t = 0.0;
  _seats_fill_n = -1;
  // C3.1: the waiter beat's hire came from the 2-tap card (waiter_done holds
  // on the pass before it flies home).
  _hired_via_card = false;
  // C7.2: the ad beat was left out (no rewarded ad): the BUILD beat says L16.
  _ad_skipped = false;
  // W3-FIX (C7.2): resumed at "ad_deal": the beat waits for the first
  // rewarded load (AD_READY_WAIT) before it decides there is no ad.
  _ad_wait_load = false;
  // Step 4: WorldJuice's promotion reveal is playing (Fx.reveal_started /
  // reveal_finished).
  _reveal_on = false;

  constructor() {
    super();
    this.add_signals("step_changed", "finished", "ad_bubble_requested");
  }

  _ready() {
    this.set_process(false);
    this._ensure_nodes();
    if (this.auto_start) {
      this.call_deferred("_auto_start");
    }
  }

  async _auto_start() {
    let tries = 0;
    while (tries < 120 && (Refs.camera == null || Refs.sim == null || Refs.ui == null || Refs.hud == null)) {
      await this.get_tree().process_frame.wait();
      if (!is_instance_valid(this)) return;
      tries += 1;
    }
    this.start();
  }

  // ================================================================ public API
  /** Starts (or resumes) the tutorial. Safe to call more than once. */
  start() {
    if (this._started) {
      return;
    }
    this._started = true;
    this._ensure_nodes();
    this._wire();
    if (Game.is_tutorial_done() || Game.is_built("tandoor")) {
      // Returning player: free play, nothing to replay.
      this._step = S_DONE;
      this._reveal(REVEAL_FULL);
      this._hold_spawns(false);
      this._allow_taps([]);
      this._lock_input(false);
      if (!Game.is_tutorial_done()) {
        Game.tutorial_set("step", "done");
        Game.tutorial_set("done", true);
      }
      return;
    }
    this.set_process(true);
    this._tut_s = 0.0;
    this._resume(str(Game.tutorial_get("step", "intro")));
  }

  /** Debug / settings: end the tutorial now and reveal everything. */
  skip() {
    if (this._step === S_DONE) {
      return;
    }
    if (this._dialogue != null && this._dialogue.is_open()) {
      this._dialogue.close();
    }
    if (this._hand != null) {
      this._hand.hide_now();
    }
    Game.sim_paused = false;
    this._finish(false);
  }

  current_step() {
    return this._step;
  }

  /** True from start until done (other modules: no offline popup / auto ads). */
  is_active() {
    return this._started && this._step !== S_DONE;
  }

  /** True while a scripted beat runs (not during the free-play wait for a claim). */
  in_chain() {
    return this.is_active() && this._step !== S_FREE && this._step !== S_IDLE;
  }

  /** Round 2 step 1 (docs/round2/ui-proposal.md §3.8): the NEXT chip may show
   *  during the tutorial. True only in the free step (from the end of L12, about
   *  1:30, until the seats beat or the ad chain starts) with no Munshi-ji line
   *  up, so the player always has a goal on screen and never two instructions. */
  allows_next_chip() {
    return this.is_active() && this._step === S_FREE && !(this._dialogue != null && this._dialogue.is_open());
  }

  dialogue() {
    return this._dialogue;
  }

  hand() {
    return this._hand;
  }

  /** Core and feel C2.6: the bottleneck meter's row the tutorial's lesson is
   *  about ("waiters" from waiter_lines to waiter_done, "seats" from
   *  seats_lines to seats_done, else ""). While it is not "", the meter pulses
   *  that row (and nothing else) and stays up in dialogue mode (W2-HUD reads it
   *  by name). */
  lesson_stage() {
    if (!this.is_active()) {
      return "";
    }
    switch (this._step) {
      case S_WAITER_LINES: case S_TAP_STAFF: case S_HIRE_WAITER: case S_CLOSE_WAITERS: case S_WAITER_DONE:
        return "waiters";
      case S_SEATS_LINES: case S_TAP_TABLE: case S_ADD_TABLE: case S_SEATS_DONE:
        return "seats";
    }
    return "";
  }

  // ================================================================ flow control
  _goto(step) {
    if (this._step === S_LEVEL && step !== S_LEVEL) {
      this._level_goal(false);
    }
    this._gen += 1;
    this._step = step;
    this._step_t = 0.0;
    this._still_t = 0.0;
    this._move_t = 0.0;
    this._was_still = false;
    this._seen_move = false;
    this._w_move_t = 0.0;
    this._w_seen = false;
    this._w_scan_t = 0.0;
    if (this._trav_ok()) {
      this._last_pos = this._trav.global_position;
    }
    this._wire();   // idempotent; picks up modules that registered late
    if (!KEEP_MARKER.has(step)) {
      this._marker_off();
    }
    if (this._hand != null) {
      this._hand.hide_hand();
    }
    this.step_changed.emit(step);
    Analytics.event("tutorial_step", { "step": step, "i": STEP_ORDER.gfind(step) + 1, "t": this._elapsed_s() });
    const m = "_enter_" + step;
    if (this.has_method(m)) {
      this.call(m);
    }
  }

  _checkpoint(cp) {
    Game.tutorial_set("step", cp);
  }

  _resume(cp) {
    if (!CHECKPOINTS.has(cp)) {
      cp = "intro";
    }
    // Derive from the economy where the save lags behind.
    const order = CHECKPOINTS.gfind(cp);
    if (order < CHECKPOINTS.gfind("hired") && Game.galla_count() >= 2) {
      cp = "hired";
    } else if (cp === "intro" && Game.station_level("chai") >= LEVEL_GATE) {
      cp = Game.stage() === 0 ? "grow" : "transfer";
    }
    // Step 4: the grow beat follows the stage (the build may have finished
    // while the game was closed, or the save is older than the reload).
    if (cp === "grow" && Game.stage() >= 1) {
      cp = "shack";
    } else if (cp === "shack" && Game.stage() === 0) {
      cp = "grow";
    }
    // Only the re-entry beat shortens its lines (L6 only / no LW3 / L16 only).
    this._resume_once = cp === "first_sale" || cp === "hired" || cp === "waiter" || cp === "build";
    Game.sim_paused = false;
    if (CHECKPOINTS.gfind(cp) >= CHECKPOINTS.gfind("hired")) {
      // The cashier beat is behind: STAFF stays on the HUD.
      this._reveal_staff();
    }
    if (CHECKPOINTS.gfind(cp) >= CHECKPOINTS.gfind("free")) {
      // C2.6: the waiter beat is behind: the meter stays on the HUD.
      this._reveal_meter();
    }
    switch (cp) {
      case "intro":
        this._goto(S_INTRO);
        break;
      case "first_sale":
        this._reveal(REVEAL_MONEY);
        this._hold_spawns(true);
        this._goto(S_FIRST_SALE);
        break;
      case "grow":
        this._reveal(REVEAL_RATE);
        this._goto(S_GROW_LINES);
        break;
      case "shack":
        this._reveal(REVEAL_RATE);
        this._goto(S_SHACK_OPEN);
        break;
      case "transfer":
        this._reveal(REVEAL_RATE);
        this._goto(S_TRANSFER);
        break;
      case "hired": case "waiter":
        this._reveal(REVEAL_MANAGER);
        this._hold_spawns(false);
        this._goto(Game.waiter_count() < 2 ? S_WAITER_LINES : S_WAITER_DONE);
        break;
      case "free": case "seats":
        if (cp === "seats") {
          Game.tutorial_set("seats_done", true);
        }
        if (Game.waiter_count() < 2) {
          // An old save from before the waiter beat.
          this._reveal(REVEAL_MANAGER);
          this._hold_spawns(false);
          this._goto(S_WAITER_LINES);
        } else {
          this._end_chain();
        }
        break;
      case "ad_deal":
        this._reveal(REVEAL_FULL);
        this._hold_spawns(false);
        this._ad_delay = 1.0;
        this._ad_wait_load = true;
        this._goto(S_AD_DEAL);
        break;
      case "build":
        this._reveal(REVEAL_FULL);
        this._hold_spawns(false);
        this._goto(S_AD_LINES);
        break;
      default:
        this._finish(false);
        break;
    }
  }

  _end_chain() {
    this._reveal(REVEAL_FULL);
    this._hold_spawns(false);
    this._allow_taps([]);
    this._allow_buttons(["*"]);
    this._lock_input(false);
    this._checkpoint("free");
    this._goto(S_FREE);
  }

  /** completed = the player reached the end (false = skipped from debug/settings). */
  _finish(completed) {
    const from_step = this._step;
    this._gen += 1;
    this._step = S_DONE;
    if (this._hand != null) {
      this._hand.hide_hand();
      this._hand.set_caption("");
    }
    this._level_goal(false);
    this._marker_off();
    if (this._dialogue != null) {
      this._dialogue.set_highlight([]);
    }
    this._reveal(REVEAL_FULL);
    this._hold_spawns(false);
    this._allow_taps([]);
    this._allow_buttons(["*"]);
    this._lock_input(false);
    const cam = this._cam();
    if (cam != null) {
      cam.panel_min_size_mult = 0.0;
    }
    if (dempty(this._open_panels)) {
      this._hud_mode("gameplay");
    }
    Game.tutorial_set("step", "done");
    Game.tutorial_set("done", true);
    Game.enable_ad_bubbles(true);
    Game.save_game();
    this.set_process(false);
    this.step_changed.emit(S_DONE);
    this.finished.emit();
    Analytics.event("tutorial_done", { "skipped": !completed, "from": from_step, "t": this._elapsed_s() });
  }

  /** Seconds since the tutorial started or resumed this session (analytics). */
  _elapsed_s() {
    return int(this._tut_s);
  }

  // ================================================================ step entries
  async _enter_intro() {
    const g = this._gen;
    this._checkpoint("intro");
    this._hold_spawns(true);
    this._reveal(REVEAL_PILL);
    this._lock_input(true);
    this._allow_taps(["none"]);
    const cam = this._cam();
    if (cam != null) {
      cam.snap(Layout3.CAM_START.add(INTRO_OFFSET), CameraRig.INTRO);
    }
    await this._wait(INTRO_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    // Step 4: on the chai cart Rani says "Our stall is open!" (L1c).
    await this._say([Game.stage() === 0 ? "l1c" : "l1", "l2"]);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._goto(S_FOLLOW);
  }

  async _enter_follow() {
    const g = this._gen;
    this._wire_world();
    this._spawn_traveller();
    await this._wait(FLY_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._adopt_scripted();   // Sim may place him (at its parked lorry) a little later
    const cam = this._cam();
    let at = Layout3.SPAWN;
    if (this._trav_ok()) {
      // The head, as FOLLOW tracks it: no re-centring drift after the fly.
      at = this._trav.head_position();
    }
    if (cam != null) {
      this._cam_wait_for("fly");
      cam.fly_to(at, CameraRig.FOLLOW);
      await this._await_cam(FLY_TIMEOUT);
      if (!is_instance_valid(this)) return;
      if (g !== this._gen) return;
    }
    if (!this._trav_ok()) {
      this._adopt_scripted();
    }
    if (!this._trav_ok()) {
      // Sim could not spawn the scripted traveller: skip the walk.
      push_warning("Director: no scripted traveller; skipping the walk beats.");
      this._goto(S_FIRST_SALE);
      return;
    }
    if (cam != null) {
      cam.follow(this._trav);
    }
    // Events that arrived during the fly (a very short walk) move us on now.
    this._advance_walk();
  }

  /** He is on a charpai (or the cook already took his ticket). The camera keeps
   *  following him; _process moves on once the ticket is cooking (+SEAT_DWELL)
   *  or after SEAT_COOK_TIMEOUT. */
  _enter_seated() {
    const cam = this._cam();
    if (cam != null && this._trav_ok()) {
      cam.follow(this._trav);   // no jump: FOLLOW lerps from the current view
    }
    this._advance_walk();
  }

  /** Pinky's timer popped: settle on the chai counter (the seat stays in frame
   *  when it is close), gate on settle + 0.05 s, L3 (pause_sim), zoom back in. */
  async _enter_chai_pause() {
    const g = this._gen;
    let focus = Director._floor(Layout3.station_focus("chai"));
    if (this._trav_ok()) {
      const tp = Director._floor(this._trav.global_position);
      if (new Vector2(tp.x - focus.x, tp.z - focus.z).length() <= SEAT_FRAME_MAX) {  // lint-ok: str-length
        focus = focus.lerp(tp, SEAT_FRAME_W);
      }
    }
    const cam = this._cam();
    if (cam != null) {
      this._cam_wait_for("settle");
      cam.settle_on(focus, STATION_SETTLE_ZOOM);
      await this._await_cam(SETTLE_TIMEOUT);
      if (!is_instance_valid(this)) return;
      if (g !== this._gen) return;
    }
    await this._wait(SETTLE_GATE);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    await this._say([Game.stage() === 0 ? "l3c" : "l3"]);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    if (cam != null) {
      cam.zoom_by(1.0 / STATION_SETTLE_ZOOM);
    }
    this._goto(S_BREW);
  }

  /** Camera holds on the counter while the kulhad brews; the item reaching the
   *  pass (or Raju being sent / picking it up) starts the delivery follow. */
  _enter_brew() {
    this._advance_walk();
  }

  /** FOLLOW Raju from the pass to the charpai. */
  _enter_deliver() {
    this._follow_waiter(this._find_waiter());
    this._advance_walk();
  }

  /** Served: FOLLOW the traveller (eats, stands, walks to the galla line). */
  _enter_to_galla() {
    const cam = this._cam();
    if (cam != null && this._trav_ok()) {
      cam.follow(this._trav);
    }
    this._advance_walk();
  }

  async _enter_galla_pause() {
    const g = this._gen;
    let focus = Layout3.galla_view(0);
    if (this._trav_ok()) {
      focus = focus.add(this._trav.global_position).mul(0.5);
    }
    const cam = this._cam();
    if (cam != null) {
      this._cam_wait_for("settle");
      cam.settle_on(focus, GALLA_SETTLE_ZOOM);
      await this._await_cam(SETTLE_TIMEOUT);
      if (!is_instance_valid(this)) return;
      if (g !== this._gen) return;
    }
    await this._wait(SETTLE_GATE);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    await this._say([Game.stage() === 0 ? "l4c" : "l4"]);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    // Stay on the galla at the settle zoom (ref 32-35.5 s: no zoom-in after L4;
    // the TUTORIAL FOCUS then zooms 1.4x from here).
    this._goto(S_WAIT_SALE);
  }

  async _enter_first_sale() {
    const g = this._gen;
    this._checkpoint("first_sale");
    this._reveal(REVEAL_MONEY);
    this._lock_input(true);
    this._allow_taps(["none"]);
    await this._wait(AFTER_SALE);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    if (this._resume_once) {
      this._resume_once = false;
      await this._say(["l6"]);
      if (!is_instance_valid(this)) return;
    } else {
      await this._say(["l5", "l6"]);
      if (!is_instance_valid(this)) return;
    }
    if (g !== this._gen) return;
    this._goto(S_TAP_CHAI);
  }

  async _enter_tap_chai() {
    const g = this._gen;
    this._allow_taps(["station:chai"]);
    const cam = this._cam();
    if (cam != null) {
      // The ref's tutorial sheet zooms out from FOCUS to ~PANEL on open.
      cam.panel_min_size_mult = CameraRig.PANEL;
    }
    if (this._panel_open("chai")) {
      this._goto(S_LEVEL);
      return;
    }
    if (cam != null) {
      cam.focus(Layout3.station_focus("chai"));
    }
    await this._wait(MARKER_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._marker_at(Director._floor(Layout3.marker_station("chai")));
  }

  async _enter_level() {
    const g = this._gen;
    this._reveal(REVEAL_RATE);
    this._allow_taps(["none"]);
    this._level_goal(true);
    await this._wait(HAND_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._marker_off();
    if (this._chai_gate_met()) {
      this._goto(S_LINE7);
      return;
    }
    this._hand.point_at(this._anchor(["level_up_button"]));
  }

  async _enter_line7() {
    const g = this._gen;
    // Level 10 reached: a held LEVEL UP must stop repeating under the line
    // (only the tap-outside close stays allowed until the transfer).
    this._allow_buttons(["panel_close"]);
    await this._say(["l7"]);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._goto(S_TAP_OUT);
  }

  _enter_tap_out() {
    if (!this._panel_open("chai")) {
      this._goto(this._after_chai());
      return;
    }
    // The sheet closes on its X (A6.1) or a tap above it (whether UiRoot routes
    // that through WorldInput or its own catcher), so world taps stay allowed.
    this._allow_taps([]);
    const x = this._anchor(["sheet_close"]);
    if (x != null) {
      this._hand.point_at(x);
    } else {
      this._hand.point_at(this._anchor(["sheet_outside"]), SHEET_HAND_REL);
    }
  }

  /** Step 4: after the chai lesson, the cart builds the shack; a game that
   *  started on the dhaba goes straight to the transfer. */
  _after_chai() {
    return Game.stage() === 0 ? S_GROW_LINES : S_TRANSFER;
  }

  /** The grow beat (cart): travellers come back and chai sells while G1 / G2
   *  set the goal; BUILD comes in as G2 names it. */
  async _enter_grow_lines() {
    const g = this._gen;
    this._checkpoint("grow");
    if (Game.stage() > 0) {
      this._goto(S_SHACK_OPEN);
      return;
    }
    if (Game.build_job_active()) {
      this._goto(S_GROW_SITE);
      return;
    }
    this._reveal(REVEAL_RATE);
    this._allow_taps(["none"]);
    this._allow_buttons(["*"]);
    this._lock_input(true);
    this._hold_spawns(false);
    const cam = this._cam();
    if (cam != null) {
      cam.panel_min_size_mult = 0.0;
      cam.fly_home();
    }
    await this._wait(WRAP_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    await this._say(["g1", "g2"]);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._goto(S_GROW_BTN);
  }

  /** Hand on BUILD (the shack's price topped up once per save: "gift_shack"). */
  async _enter_grow_btn() {
    const g = this._gen;
    if (Game.build_job_active() || Game.stage() > 0) {
      this._goto(S_GROW_SITE);
      return;
    }
    Game.reveal_hud("build");
    this._allow_taps(["none"]);
    this._allow_buttons(["*"]);
    this._lock_input(true);
    this._hud_mode("gameplay");
    this._gift_once("shack", float(dget(Game.growth_state(), "cost", 0.0)));
    if (this._panel_open("daftar")) {
      this._goto(S_GROW_ROW);
      return;
    }
    await this._wait(BUILD_HAND_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._hand.point_at(this._anchor(["build_button"], true));
  }

  /** BUILD is open: hand on THE SHACK's BUILD. Never soft-lock: when the chai
   *  lesson was cut short (an unaffordable level) and the shack is still
   *  locked, it is built free. */
  async _enter_grow_row() {
    const g = this._gen;
    if (Game.build_job_active()) {
      this._goto(S_GROW_SITE);
      return;
    }
    const ui = Refs.ui;
    if (ui != null && is_instance_valid(ui)) {
      const df = ui.get("daftar");
      if (df instanceof GObject && df.has_method("focus_row")) {
        df.call("focus_row", "grow");
      }
    }
    if (str(dget(Game.growth_state(), "reason", "")) === "needs") {
      print(fmt("[tutorial] grow beat: the shack is locked (chai L%d); building it free", Game.station_level("chai")));
      Game.start_growth_build(true);
      return;
    }
    await this._wait(HAND_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._hand.point_at(this._anchor(["build_row_grow"]));
  }

  /** The construction runs: fly to the site, G3, hand on the tag's free
   *  FINISH NOW. The build finishing (that tap, or the 3 minutes) saves and
   *  reloads the scene as the shack (checkpoint "shack"). */
  async _enter_grow_site() {
    const g = this._gen;
    this._checkpoint("grow");
    if (Game.stage() > 0) {
      this._goto(S_SHACK_OPEN);
      return;
    }
    if (!Game.build_job_active()) {
      this._goto(S_GROW_BTN);
      return;
    }
    if (!dempty(this._open_panels)) {
      this._call(Refs.ui, "close_all");
    }
    this._allow_taps(["none"]);
    this._allow_buttons(["*"]);
    this._lock_input(true);
    const cam = this._cam();
    if (cam != null) {
      this._cam_wait_for("fly");
      cam.fly_to(GROW_SITE_VIEW, CameraRig.GAME);
      await this._await_cam(FLY_TIMEOUT);
      if (!is_instance_valid(this)) return;
      if (g !== this._gen) return;
    }
    await this._wait(GROW_SITE_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    if (!Game.build_free_skip_ready()) {
      // The free skip is spent: the workers just keep going.
      this._lock_input(false);
      return;
    }
    await this._say(["g3"]);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    const tag = await this._anchor_soon(["build_site_tag"]);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    if (tag != null) {
      this._hand.point_at(tag, BuildSiteTag.capsule_rel());
    } else {
      this._lock_input(false);
    }
  }

  /** The new scene (the shack): WorldJuice's reveal plays, then "shack_done",
   *  then the transfer and the rest of the tutorial as before. */
  async _enter_shack_open() {
    const g = this._gen;
    this._checkpoint("shack");
    this._reveal(REVEAL_RATE);
    Game.reveal_hud("build");
    this._allow_taps(["none"]);
    this._allow_buttons(["*"]);
    this._lock_input(true);
    this._hold_spawns(false);
    await this._wait(0.1);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    let t = 0.0;
    while ((this._reveal_on || Game.promo_reveal_pending()) && t < SHACK_REVEAL_MAX) {
      await this.get_tree().process_frame.wait();
      if (!is_instance_valid(this)) return;
      if (g !== this._gen) return;
      t += this.get_process_delta_time();
    }
    await this._wait(SHACK_OPEN_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    if (Game.stage() === 1 && !Game.note_seen("shack_done")) {
      Game.mark_note("shack_done");
      await this._say(["shack_done"]);
      if (!is_instance_valid(this)) return;
      if (g !== this._gen) return;
    }
    this._goto(S_TRANSFER);
  }

  async _enter_transfer() {
    const g = this._gen;
    this._checkpoint("transfer");
    this._reveal(REVEAL_MANAGER);
    this._allow_taps(["none"]);
    this._allow_buttons(["*"]);
    this._lock_input(true);
    this._wire_world();
    const cam = this._cam();
    if (cam != null) {
      cam.panel_min_size_mult = 0.0;
    }
    // One frame later, so this wins over UiRoot's panel_restore on close.
    await this.get_tree().process_frame.wait();
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    if (cam != null) {
      this._cam_wait_for("transfer");
      cam.transfer_to(Layout3.galla_focus(0).add(GALLA_VIEW_OFFSET), CameraRig.GAME);
    }
    // Ref: no line at +0.4 s, five standing at +0.9 s (the first bill starts
    // ~+0.65 s). Only the first run credits them to "Serve 20" (a relaunch in
    // this window re-shows the line without counting it again).
    await this._wait(INJECT_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    const first = !bool(Game.tutorial_get("injected", false));
    this._call(Refs.sim, "inject_galla_queue", [INJECT_COUNT, first]);
    Game.tutorial_set("injected", true);
    this._hold_spawns(false);
    if (cam != null) {
      await this._await_cam(TRANSFER_TIMEOUT - INJECT_DELAY);
      if (!is_instance_valid(this)) return;
      if (g !== this._gen) return;
    }
    await this._wait(SETTLE_GATE);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    await this._say(["l8", "l9"]);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._goto(S_TAP_GALLA);
  }

  _enter_tap_galla() {
    this._allow_taps(["galla"]);
    this._allow_buttons(["*"]);
    if (this._panel_open("staff")) {
      this._goto(S_HIRE);
      return;
    }
    // Tip ~one character height above Munna's head, clear of the running
    // galla timer (ref 62.0 s).
    this._marker_at(Director._floor(Layout3.marker_galla(0)), GALLA_MARKER_TIP);
  }

  /** STAFF › CASHIERS is open: only its HIRE (and the X) work; hand on HIRE. */
  async _enter_hire() {
    const g = this._gen;
    Game.grant_cash_floor(HIRE_FLOOR);
    this._allow_taps(["none"]);
    if (Game.galla_count() >= 2) {
      this._goto(S_CLOSE_GALLA);
      return;
    }
    this._staff_tab("cashiers");
    this._allow_buttons(["galla_hire", "panel_close"]);
    await this._wait(HAND_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._marker_off();
    this._hand.point_at(this._anchor(["staff_hire_cashiers", "galla_hire_button"]));
  }

  async _enter_close_galla() {
    const g = this._gen;
    this._allow_buttons(["*"]);
    if (!this._panel_open("staff")) {
      this._goto(S_WRAP);
      return;
    }
    await this._wait(RETARGET_PAUSE);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._hand.point_at(this._anchor(["staff_close", "galla_close", "panel_close"]));
  }

  /** STAFF › CASHIERS closed with two cashiers: the STAFF button comes in with
   *  its burst (round 2 step 2), L10 names it and rings it. */
  async _enter_wrap() {
    const g = this._gen;
    this._checkpoint("hired");
    this._reveal_staff();
    this._allow_taps(["none"]);
    this._lock_input(true);
    const cam = this._cam();
    if (cam != null && Game.galla_count() >= 2) {
      cam.fly_to(GALLA_PAIR_VIEW, CameraRig.GAME);
    }
    await this._wait(WRAP_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    await this._say(["l10"]);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._dialogue.set_highlight([]);
    this._goto(S_WAITER_LINES);
  }

  /** Waiter beat, problem first (round 2 step 2, ui-proposal §3.7): fly to the
   *  tray rack and the chai pass, seat WAITER_INJECT travellers at once, wait
   *  for their plates to wait on the pass (orange rings), then LW1–LW2.
   *  Core and feel C2.6: the bottleneck meter comes in as the beat starts
   *  (its WAITERS row pulses: lesson_stage()). */
  async _enter_waiter_lines() {
    const g = this._gen;
    this._checkpoint("waiter");
    this._resume_once = false;
    this._reveal_staff();
    this._reveal_meter();
    if (Game.waiter_count() >= 2) {
      this._goto(S_WAITER_DONE);
      return;
    }
    this._lock_input(true);
    this._allow_taps(["none"]);
    const cam = this._cam();
    if (cam != null) {
      cam.fly_to(Layout3.TRAY_RACK.add(WAITER_VIEW_OFFSET), CameraRig.GAME);
    }
    const n = this._call(Refs.sim, "inject_orders", [WAITER_INJECT]);
    await this._wait(WRAP_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    let t = 0.0;
    while (this._plates_waiting() < WAITER_PLATES && t < WAITER_PLATES_TIMEOUT) {
      await this._wait(0.1);
      if (!is_instance_valid(this)) return;
      if (g !== this._gen) return;
      t += 0.1;
    }
    print(fmt("[tutorial] waiter beat: %s orders injected, %d plates waiting after %.1f s", str(n), this._plates_waiting(), t));
    Analytics.event("tutorial_waiter_problem", { "plates": this._plates_waiting(), "wait_s": snappedf(t, 0.1) });
    if (!dempty(this._open_panels)) {
      // W4-FIX: STAFF (ringed by L10) or the meter's card opened during the
      // plate wait: LW1 shows the plates on the pass and LW2 rings the
      // "+ WAITER" tag, which UiRoot hides while a panel is open, so the
      // screen is reset first (as seats_done does).
      print(fmt("[tutorial] waiter beat: closed %s before LW1", str(dkeys(this._open_panels))));
      this._call(Refs.ui, "close_all");
    }
    await this._say(["lw1", "lw2"]);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._goto(S_TAP_STAFF);
  }

  /** Core and feel C3.1: the hand on the new waiter's "+ WAITER" tag over the
   *  ghost by the rack (it opens the 2-tap card). STAFF, the rack or a waiter
   *  still open STAFF › WAITERS, and that path goes on as before. */
  async _enter_tap_staff() {
    const g = this._gen;
    this._dialogue.set_highlight([]);
    this._reveal_staff();
    if (Game.waiter_count() >= 2) {
      this._goto(S_WAITER_DONE);
      return;
    }
    if (this._panel_open("staff") || this._panel_open("quick_waiters")) {
      this._goto(S_HIRE_WAITER);
      return;
    }
    this._unlock_waiter_tag(true);
    this._allow_buttons(["*"]);
    print(fmt("[tutorial] tap the WAITER tag: %d plates still waiting", this._plates_waiting()));
    await this._wait(HAND_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    const a = await this._anchor_soon(["waiter_tag"]);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    if (a != null) {
      this._hand.point_at(a, TAG_HAND_REL);
    } else {
      this._hand.point_at(Layout3.waiter_home(Game.waiter_count()).add(new Vector3(0.0, HireSlot.WAITER_TAG_Y, 0.0)));
    }
  }

  /** The 2-tap card (or STAFF › WAITERS, switched there if STAFF opened on
   *  another tab) is open: top the cash up to the hire cost (visible gift,
   *  once: _gift_once), hand on its HIRE. */
  async _enter_hire_waiter() {
    const g = this._gen;
    this._gift_once("waiter", Game.waiter_hire_cost());
    this._allow_taps(["none"]);
    const card = this._panel_open("quick_waiters");
    if (Game.waiter_count() >= 2) {
      this._goto(card ? S_WAITER_DONE : S_CLOSE_WAITERS);
      return;
    }
    if (!card) {
      this._staff_tab("waiters");
    }
    this._allow_buttons(["waiter_hire", "panel_close"]);
    await this._wait(HAND_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._marker_off();
    if (card && this._panel_open("quick_waiters")) {
      this._hand.point_at(this._anchor(["quick_buy_button", "waiter_hire_button"]));
    } else {
      this._hand.point_at(this._anchor(["staff_hire_waiters", "waiter_hire_button"]));
    }
  }

  async _enter_close_waiters() {
    const g = this._gen;
    this._allow_buttons(["*"]);
    if (!this._panel_open("staff")) {
      this._goto(S_WAITER_DONE);
      return;
    }
    await this._wait(RETARGET_PAUSE);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._hand.point_at(this._anchor(["staff_close", "waiter_close", "panel_close"]));
  }

  /** Two waiters: back home, LW3, then free play (round 2 step 2: no L12; the
   *  task strip comes with the first claimable task, _tick_tasks). C3.1: after
   *  a card hire the camera first holds on the pass for WAITER_HIRE_HOLD s
   *  while the new waiter pops in and takes the oldest plate. */
  async _enter_waiter_done() {
    const g = this._gen;
    this._allow_taps(["none"]);
    this._allow_buttons(["*"]);
    this._lock_input(true);
    this._unlock_waiter_tag(false);
    this._reveal_meter();
    if (this._hired_via_card) {
      this._hired_via_card = false;
      await this._wait(WAITER_HIRE_HOLD);
      if (!is_instance_valid(this)) return;
      if (g !== this._gen) return;
    }
    const cam = this._cam();
    if (cam != null) {
      cam.fly_home();
    }
    await this._wait(WRAP_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    let ids = ["lw3"];
    if (this._resume_once) {
      this._resume_once = false;
      ids = [];
    }
    await this._say(ids);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._dialogue.set_highlight([]);
    this._end_chain();
  }

  _enter_free() {
    this._free_t = 0.0;
    this._ready_t = 0.0;
    this._idle_t = 0.0;
    this._door_t = 0.0;
    this._allow_taps([]);
    this._lock_input(false);
  }

  /** Seats beat (A9): the first door line. LT1 over the home view (the full
   *  seats and the door line; the camera flies home first if the player had
   *  panned away), LT2 at the next ghost table (see _on_line_started). */
  async _enter_seats_lines() {
    const g = this._gen;
    this._tables0 = Game.table_count();
    this._lock_input(true);
    // "tables" taps on (the box takes every tap while it is open): the
    // "Seats full!" pill keeps showing over the door line during LT1.
    this._allow_taps(["tables"]);
    this._allow_buttons(["panel_close"]);
    const cam = this._cam();
    if (cam != null && !cam.is_home_in_view(60.0)) {
      cam.fly_home();
      await this._wait(WRAP_DELAY);
      if (!is_instance_valid(this)) return;
      if (g !== this._gen) return;
    }
    await this._say(["lt1", "lt2"]);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._goto(S_TAP_TABLE);
  }

  /** The "+ TABLE" tag over the ghost table; the hand on it. */
  async _enter_tap_table() {
    const g = this._gen;
    if (Game.table_count() > this._tables0) {
      this._goto(S_SEATS_DONE);
      return;
    }
    if (this._tables_open()) {
      this._goto(S_ADD_TABLE);
      return;
    }
    this._allow_taps(["tables"]);
    this._allow_buttons(["*"]);
    await this._wait(HAND_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    const a = await this._anchor_soon(["table_tag"]);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    if (a != null) {
      this._hand.point_at(a, TAG_HAND_REL);
    } else {
      this._hand.point_at(TableTag.table_point(Game.table_count()).add(new Vector3(0.0, TableTag.HOVER_Y, 0.0)));
    }
  }

  /** The table's 2-tap card (or BUILD › TABLES) is open: top the cash up to the
   *  table cost (once: _gift_once), hand on its BUILD. */
  async _enter_add_table() {
    const g = this._gen;
    this._gift_once("table", Game.table_cost());
    this._allow_taps(["none"]);
    if (Game.table_count() > this._tables0) {
      this._goto(S_SEATS_DONE);
      return;
    }
    this._allow_buttons(["seating_add", "panel_close"]);
    await this._wait(HAND_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._hand.point_at(this._anchor(["seating_add_button", "quick_buy_button"]));
  }

  /** Table added: UiRoot closes the card (or BUILD) and shows the new table
   *  popping in; then the camera flies home and free play (or the remembered
   *  claim's ad chain) goes on. */
  async _enter_seats_done() {
    const g = this._gen;
    this._checkpoint("seats");
    Game.tutorial_set("seats_done", true);
    this._allow_taps([]);
    this._allow_buttons(["*"]);
    await this._wait(0.5);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    if (this._tables_open()) {
      this._call(Refs.ui, "close_all");
    }
    await this._wait(SEATS_SHOW_S);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    const cam = this._cam();
    if (cam != null) {
      this._cam_wait_for("fly");
      cam.fly_home();
      await this._await_cam(FLY_TIMEOUT + 0.6);
      if (!is_instance_valid(this)) return;
      if (g !== this._gen) return;
    }
    this._lock_input(false);
    if (this._claim_pending) {
      this._claim_pending = false;
      this._start_ad_chain(CLAIM_TO_LINE, "claim");
    } else {
      this._goto(S_FREE);
    }
  }

  /** C7.2: with no rewarded ad ready (offline, no fill, consent), L14, L15 and
   *  the bubble are left out and the BUILD beat follows at once (it says L16).
   *  W3-FIX: on a relaunch at this checkpoint the check comes 1 s after the
   *  launch, while the first rewarded load (AdMob: UMP, initialize, load) is
   *  usually still in flight: it waits up to AD_READY_WAIT s for that load,
   *  only while it is pending (no failure yet), so no fill / offline / consent
   *  still skip at once and the fresh path is unchanged. */
  async _enter_ad_deal() {
    const g = this._gen;
    this._checkpoint("ad_deal");
    this._allow_taps(["none"]);
    // W4-FIX: no HUD button during the wait (on a relaunch 1 s plus up to
    // AD_READY_WAIT): STAFF opened here put L14 to L16 and the bubble's hand
    // over the full-screen panel. "*" comes back before L14 / the BUILD beat.
    this._allow_buttons([]);
    await this._wait(this._ad_delay);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._ad_delay = CLAIM_TO_LINE;
    this._lock_input(true);
    if (this._ad_wait_load) {
      this._ad_wait_load = false;
      let t = 0.0;
      while (!Ads.is_rewarded_ready("wall_ad") && t < AD_READY_WAIT
          && Ads.rewarded_block_reason() === "loading" && Ads.last_load_failure() === "") {
        await this._wait(0.1);
        if (!is_instance_valid(this)) return;
        if (g !== this._gen) return;
        t += 0.1;
      }
      if (t > 0.0) {
        print(fmt("[tutorial] ad beat: waited %.1f s for the first ad (ready %s)", t, Ads.is_rewarded_ready("wall_ad")));
      }
    }
    this._allow_buttons(["*"]);
    if (!dempty(this._open_panels)) {
      // W4-FIX: a panel or popup still open from before the beat: the lines
      // and the bubble's hand need the world in view.
      print(fmt("[tutorial] ad beat: closed %s before the beat", str(dkeys(this._open_panels))));
      this._call(Refs.ui, "close_all");
    }
    if (!Ads.is_rewarded_ready("wall_ad")) {
      this._ad_skipped = true;
      print("[tutorial] ad beat skipped: no ad");
      this._goto(S_BUILD_BTN);
      return;
    }
    await this._say(["l14"]);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._goto(S_BUBBLE);
  }

  async _enter_bubble() {
    const g = this._gen;
    this._vip_taken = false;
    this._hud_mode("dialogue");
    this._allow_taps(["ad_bubble"]);
    this._lock_input(true);
    if (!Game.ad_bubble_ready()) {
      Game.show_ad_bubble(-1.0, -1.0, true);
    }
    this.ad_bubble_requested.emit();
    const cam = this._cam();
    if (cam != null && !this._bubble_in_view(cam)) {
      // Frame the painted-ad wall so the bubble sits unclamped above the
      // dialogue, and remember the view: it comes back with the HUD after L16.
      if (!this._bubble_return.is_finite()) {
        this._bubble_return = cam.target_point();
      }
      cam.fly_to(Layout3.WALL_AD.add(BUBBLE_VIEW_OFFSET), CameraRig.GAME);
    }
    await this._wait(BUBBLE_HAND_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    const a = this._anchor(["ad_bubble"]);
    if (a != null) {
      this._hand.point_at(a, BUBBLE_HAND_REL);
    } else {
      this._hand.point_at(Layout3.WALL_AD);
    }
  }

  async _enter_vip() {
    const g = this._gen;
    await this._wait(HAND_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._hand.point_at(this._anchor(["vip_free_button", "vip_free"]));
  }

  async _enter_ad_lines() {
    const g = this._gen;
    await this._wait(REWARD_TO_LINE);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    let ids = ["l15", "l16"];
    if (this._resume_once) {
      this._resume_once = false;
      ids = ["l16"];
    }
    if (Game.is_built("tandoor")) {
      // Round 2: built early from the NEXT chip; L16 would ask for it again.
      ids.erase("l16");
    }
    await this._say(ids);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._hud_mode("gameplay");
    this._restore_bubble_view();
    this._goto(S_BUILD_BTN);
  }

  async _enter_build_btn() {
    const g = this._gen;
    this._checkpoint("build");
    if (Game.is_built("tandoor")) {
      this._goto(S_OUTRO);
      return;
    }
    // Normally L16 revealed it; a resumed beat without L16 still needs it.
    Game.reveal_hud("build");
    this._allow_taps(["none"]);
    this._lock_input(true);
    // Keep the beat completable: the ref arrived here with 215 >= 200. Once
    // per save (_gift_once): a player who spends it elsewhere earns it back.
    this._gift_once("tandoor", Game.build_cost("tandoor"));
    if (this._panel_open("daftar")) {
      this._goto(S_BUILD_ROW);
      return;
    }
    if (this._ad_skipped) {
      // C7.2: the ad lines were left out, so L16 ("We can afford a TANDOOR
      // now. Tap BUILD.") is said here, BUILD coming in as it names it.
      this._ad_skipped = false;
      await this._say(["l16"]);
      if (!is_instance_valid(this)) return;
      if (g !== this._gen) return;
      this._hud_mode("gameplay");
      if (this._panel_open("daftar")) {
        this._goto(S_BUILD_ROW);
        return;
      }
    }
    await this._wait(BUILD_HAND_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._hand.point_at(this._anchor(["build_button"], true));
  }

  async _enter_build_row() {
    const g = this._gen;
    if (Game.is_built("tandoor")) {
      this._goto(S_BUILD_CLOSE);
      return;
    }
    await this._wait(HAND_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._hand.point_at(this._anchor(["daftar_build_tandoor"]));
  }

  async _enter_build_close() {
    const g = this._gen;
    if (!this._panel_open("daftar")) {
      this._goto(S_OUTRO);
      return;
    }
    await this._wait(RETARGET_PAUSE);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._hand.point_at(this._anchor(["daftar_close", "panel_close"]));
  }

  async _enter_outro() {
    const g = this._gen;
    this._allow_taps(["none"]);
    const cam = this._cam();
    if (cam != null) {
      if (this._show_tandoor) {
        // C1 review: the new tandoor pops in once BUILD has closed
        // (WorldJuice holds it while the panel covers the world), but it
        // sits right of the home view. Show it while L17 ("Roti + chai =
        // a bigger bill!") starts, then fly home, where free play starts
        // (A2.1), well before the line ends.
        this._show_tandoor = false;
        cam.fly_to(this._tandoor_view(cam));
        this.get_tree().create_timer(OUTRO_TANDOOR_S).timeout.connect(bindv(this.cb("_outro_home"), g));
      } else {
        // A2.1: L17 is said over the home view; free play starts there.
        cam.fly_home();
      }
    }
    await this._wait(OUTRO_DELAY);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    await this._say(["l17"]);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen) return;
    this._finish(true);
  }

  /** Camera target that puts the tandoor at OUTRO_TANDOOR_SCREEN (above
   *  Munshi-ji's bust and box) at the current zoom. */
  _tandoor_view(cam) {
    const vp = cam.get_viewport().get_visible_rect().size;
    const shift = cam.screen_to_ground(vp.mul(0.5)).sub(cam.screen_to_ground(vp.mul(OUTRO_TANDOOR_SCREEN)));
    return Layout3.station_focus("tandoor").add(new Vector3(shift.x, 0.0, shift.z));
  }

  _outro_home(g) {
    if (g !== this._gen) {
      return;
    }
    const cam = this._cam();
    if (cam != null) {
      cam.fly_home();
    }
  }

  // ================================================================ per frame
  _process(delta) {
    this._step_t += delta;
    this._tut_s += delta;
    switch (this._step) {
      case S_FOLLOW:
        this._track_motion(delta);
        if (!this._trav_ok()) {
          this._adopt_scripted();
        }
        if (this._poll_state()) {
          return;
        }
        this._poll_seat();
        break;
      case S_SEATED:
        if (this._step_t > SEAT_COOK_TIMEOUT) {
          this._goto(S_CHAI_PAUSE);
        } else if (!this._poll_state()) {
          this._poll_cook();
          this._advance_walk();
        }
        break;
      case S_BREW:
        this._track_motion(delta);
        if (this._step_t > BREW_TIMEOUT) {
          this._goto(S_DELIVER);
        } else if (!this._poll_state()) {
          this._poll_left_seat();
          this._poll_waiter_moving(delta);
        }
        break;
      case S_DELIVER:
        this._track_motion(delta);
        if (this._step_t > DELIVER_TIMEOUT) {
          this._goto(S_TO_GALLA);
        } else if (!this._poll_state()) {
          this._poll_left_seat();
          this._retry_waiter_follow(delta);
        }
        break;
      case S_TO_GALLA:
        this._track_motion(delta);
        if (!this._poll_state()) {
          this._poll_arrival(Layout3.galla_pay(0), S_GALLA_PAUSE);
        }
        break;
      case S_WAIT_SALE:
        if (this._step_t > SALE_TIMEOUT) {
          this._goto(S_FIRST_SALE);
        }
        break;
      case S_FREE:
        this._tick_free(delta);
        break;
    }
  }

  /** Scripted traveller XZ motion: _still_t / _move_t run while he is still /
   *  walking; _was_still and _seen_move latch for the current step. Frozen
   *  while the sim is paused (a pause line is up). */
  _track_motion(delta) {
    if (!this._trav_ok()) {
      return;
    }
    const p = this._trav.global_position;
    const d = new Vector2(p.x - this._last_pos.x, p.z - this._last_pos.z).length();  // lint-ok: str-length
    this._last_pos = p;
    if (Game.sim_paused) {
      return;
    }
    const speed = d / maxf(delta, 0.0001);
    if (speed < STILL_SPEED) {
      this._still_t += delta;
      this._move_t = 0.0;
      if (this._still_t >= STILL_TIME) {
        this._was_still = true;
      }
    } else if (speed > MOVE_SPEED) {
      this._move_t += delta;
      this._still_t = 0.0;
      if (this._move_t >= MOVE_TIME) {
        this._seen_move = true;
      }
    } else {
      this._still_t = 0.0;
      this._move_t = 0.0;
    }
  }

  /** Seat watchdog (S_FOLLOW): the traveller says he is seated, or he walked in
   *  and has stood still inside the dhaba (at a Layout3.SEATS spot when that
   *  constant exists) — or a long timeout. */
  _poll_seat() {
    if (this._step_t > WALK_TIMEOUT) {
      this._goto(S_CHAI_PAUSE);
      return;
    }
    if (!this._trav_ok() || Game.sim_paused) {
      return;
    }
    if (this._trav_reports_seated()) {
      this._ev_seated = true;
      this._advance_walk();
      return;
    }
    if (this._step_t < 0.5 || this._still_t < STILL_TIME) {
      return;
    }
    const p = this._trav.global_position;
    if (Layout3.is_inside(p) && this._near_seat(p)) {
      this._ev_seated = true;
      this._advance_walk();
    }
  }

  /** S_BREW / S_DELIVER watchdog: he sat still, then got up and walked = he was
   *  served and has eaten (the item_served signal was missed). */
  _poll_left_seat() {
    if (this._was_still && this._move_t >= MOVE_TIME) {
      this._ev_served = true;
      this._advance_walk();
    }
  }

  /** State watchdog: the scripted traveller's FSM state name (when it matches
   *  SEATED_STATES / FED_STATES / PAY_STATES) latches the walk events a missed
   *  or renamed Sim signal would have set. Returns true when the step changed. */
  _poll_state() {
    if (Game.sim_paused) {
      return false;
    }
    const s = this._trav_state();
    if (s === "") {
      return false;
    }
    if (PAY_STATES.has(s)) {
      this._ev_galla = true;
    } else if (FED_STATES.has(s)) {
      this._ev_seated = true;
      this._ev_served = true;
    } else if (SEATED_STATES.has(s)) {
      this._ev_seated = true;
    } else {
      return false;
    }
    const before = this._gen;
    this._advance_walk();
    return this._gen !== before;
  }

  /** S_SEATED watchdog: the chai StationNode reports is_busy() = his ticket is
   *  cooking (nobody else is inside during the walk), for a missed
   *  ticket_started / service_started. */
  _poll_cook() {
    if (this._ev_cooking || Game.sim_paused) {
      return;
    }
    const st = this._station_node("chai");
    if (st == null || !is_instance_valid(st) || !st.has_method("is_busy")) {
      return;
    }
    const r = st.call("is_busy");
    if (is_bool(r) && bool(r)) {
      this._ev_cooking = true;
    }
  }

  /** S_DELIVER: keep looking for Raju (throttled) when he was not found on entry. */
  _retry_waiter_follow(delta) {
    if (is_instance_valid(this._waiter) && this._waiter.is_inside_tree()) {
      return;
    }
    this._w_scan_t -= delta;
    if (this._w_scan_t > 0.0) {
      return;
    }
    this._w_scan_t = WAITER_SCAN_EVERY;
    const w = this._find_waiter();
    if (w != null) {
      this._follow_waiter(w);
    }
  }

  /** S_BREW watchdog: the waiter starts walking (to or from the pass) = he is
   *  on his way with the kulhad, even if no dispatch / pick-up signal came. */
  _poll_waiter_moving(delta) {
    if (this._step !== S_BREW) {
      return;
    }
    if (!(is_instance_valid(this._waiter) && this._waiter.is_inside_tree())) {
      this._w_seen = false;
      this._w_scan_t -= delta;
      if (this._w_scan_t > 0.0) {
        return;
      }
      this._w_scan_t = WAITER_SCAN_EVERY;
      this._waiter = this._find_waiter();
      if (this._waiter == null) {
        return;
      }
    }
    const p = this._waiter.global_position;
    if (this._w_seen && !Game.sim_paused) {
      const d = new Vector2(p.x - this._w_last.x, p.z - this._w_last.z).length();  // lint-ok: str-length
      if (d / maxf(delta, 0.0001) > MOVE_SPEED) {
        this._w_move_t += delta;
      } else {
        this._w_move_t = 0.0;
      }
      if (this._w_move_t >= MOVE_TIME) {
        this._ev_dispatched = true;
        this._advance_walk();
        return;
      }
    }
    this._w_last = p;
    this._w_seen = true;
  }

  /** Galla watchdog: after walking, standing still at the pay spot (or a long
   *  timeout) moves on even if the galla service signal was missed. */
  _poll_arrival(spot, next) {
    if (this._step_t > WALK_TIMEOUT) {
      this._goto(next);
      return;
    }
    if (!this._trav_ok() || Game.sim_paused || !this._seen_move) {
      return;
    }
    const p = this._trav.global_position;
    const d = new Vector2(p.x - spot.x, p.z - spot.z).length();  // lint-ok: str-length
    if (d < ARRIVE_RADIUS && this._still_t >= STILL_TIME && this._step_t > 0.5) {
      this._goto(next);
    }
  }

  /** Moves the scripted walk on from the latched events (idempotent; called by
   *  every event handler, step entry and the S_SEATED tick). */
  _advance_walk() {
    switch (this._step) {
      case S_FOLLOW:
        if (this._ev_galla) {
          this._goto(S_GALLA_PAUSE);
        } else if (this._ev_seated || this._ev_cooking) {
          this._goto(S_SEATED);
        }
        break;
      case S_SEATED:
        if (this._ev_galla) {
          this._goto(S_GALLA_PAUSE);
        } else if (this._ev_served) {
          this._goto(S_TO_GALLA);   // (a very fast sim: his food is already there)
        } else if (this._ev_cooking && this._step_t >= SEAT_DWELL) {
          this._goto(S_CHAI_PAUSE);
        }
        break;
      case S_BREW:
        if (this._ev_galla) {
          this._goto(S_GALLA_PAUSE);
        } else if (this._ev_served) {
          this._goto(S_TO_GALLA);
        } else if (this._ev_ready || this._ev_dispatched || this._ev_picked) {
          this._goto(S_DELIVER);
        }
        break;
      case S_DELIVER:
        if (this._ev_galla) {
          this._goto(S_GALLA_PAUSE);
        } else if (this._ev_served) {
          this._goto(S_TO_GALLA);
        }
        break;
      case S_TO_GALLA:
        if (this._ev_galla) {
          this._goto(S_GALLA_PAUSE);
        }
        break;
    }
  }

  _tick_free(delta) {
    this._free_t += delta;
    // W4-FIX: the analytics consent card (layer 36, C4.4) is not idle either:
    // the nudge hand and the fallback ad chain wait for its answer.
    const idle = dempty(this._open_panels) && !(this._dialogue != null && this._dialogue.is_open())
      && !Analytics.is_card_open();
    if (idle) {
      this._idle_t += delta;
    } else {
      this._idle_t = 0.0;
    }
    this._tick_tasks();
    if (!this._seats_done()) {
      // The seats beat comes first; nudges and the ad chain count from it.
      this._tick_seats(delta);
      return;
    }
    const slot = this._ready_slot();
    if (slot >= 0) {
      this._ready_t += delta;
    } else {
      this._ready_t = 0.0;
      if (this._hand.is_showing()) {
        this._hand.hide_hand();
      }
    }
    if (slot >= 0 && this._ready_t > NUDGE_AFTER && this._idle_t > IDLE_BEFORE_CHAIN && !this._hand.is_showing()) {
      this._hand.point_at(this._anchor([fmt("task_card_%d", slot)], true));
    }
    if (this._idle_t > IDLE_BEFORE_CHAIN && ((slot >= 0 && this._ready_t > FALLBACK_READY) || this._free_t > FALLBACK_FREE)) {
      this._start_ad_chain(REWARD_TO_LINE, "fallback");
    }
  }

  /** Seats trigger: a door line for SEATS_DOOR_S while idle. Core and feel
   *  C4.1: SEATS_FILL_AT s into the free step with no door line and the
   *  player idle, the Sim fills every free seat and stands SEATS_FILL_DOOR
   *  travellers at the gate (the door line waits for a seat, C2.1), so the
   *  trigger fires about 2 s later. W3-FIX: a gate line that drained before
   *  the trigger (diners leaving, a panel open) gets another fill once the
   *  player is idle again (SEATS_REFILL_S after the last, SEATS_FILLS in
   *  all). Skipped only when the tables are maxed, or (failsafe, from
   *  SEATS_FAILSAFE_AT, no door line) when the fill placed nobody or every
   *  fill is spent, or at the SEATS_GIVEUP_AT backstop. A door line with the
   *  player busy in a panel just waits for the calm. */
  _tick_seats(delta) {
    this._seats_t += delta;
    const door = this._call(Refs.ui, "door_waiting");
    if (is_num(door) && int(door) > 0) {
      this._door_t += delta;
    } else {
      this._door_t = 0.0;
    }
    if (Game.table_count() >= Game.table_max()) {
      this._seats_skip("tables_max");
      return;
    }
    if (this._door_t >= SEATS_DOOR_S && this._idle_t > IDLE_BEFORE_CHAIN) {
      this._goto(S_SEATS_LINES);
      return;
    }
    if (this._door_t > 0.0) {
      return;   // a door line: it waits for the player's calm
    }
    if (this._seats_t >= SEATS_GIVEUP_AT || (this._seats_t >= SEATS_FAILSAFE_AT && this._seats_fill_spent())) {
      this._seats_skip("fill_failed");
      return;
    }
    if (this._seats_t >= SEATS_FILL_AT && this._idle_t > IDLE_BEFORE_CHAIN && this._seats_fills < SEATS_FILLS
        && (this._seats_fills === 0 || (this._seats_fill_n > 0 && this._seats_t - this._seats_fill_t >= SEATS_REFILL_S))) {
      this._seats_fills += 1;
      this._seats_fill_t = this._seats_t;
      const free_n = this._seats_free();
      const r = this._call(Refs.sim, "fill_for_seats_beat", [SEATS_FILL_DOOR]);
      this._seats_fill_n = is_num(r) ? int(r) : 0;
      print(fmt("[tutorial] seats beat: filled %d (%d seats were free) at free +%.1f s (fill %d of %d)",
        this._seats_fill_n, free_n, this._seats_t, this._seats_fills, SEATS_FILLS));
    }
  }

  /** C4.1 failsafe: the fill placed nobody (no Sim hook), or every fill ran
   *  and SEATS_REFILL_S has passed since the last with no door line. */
  _seats_fill_spent() {
    if (this._seats_fills <= 0) {
      return false;
    }
    if (this._seats_fill_n <= 0) {
      return true;
    }
    return this._seats_fills >= SEATS_FILLS && this._seats_t - this._seats_fill_t >= SEATS_REFILL_S;
  }

  /** Free seats right now (Sim, else Game's copy of the seat counts). */
  _seats_free() {
    const v = this._call(Refs.sim, "seats_free");
    if (is_num(v)) {
      return maxi(int(v), 0);
    }
    return maxi(Game.seats_total() - Game.seats_in_use(), 0);
  }

  /** Round 2 step 2: TASKS are out of the chain. The first claimable task in
   *  the free step reveals the one-task strip (its "Task done! Tap CLAIM" chip
   *  is MunshiNotes'); the claim then starts the ad chain as before. */
  _tick_tasks() {
    if (this._ready_slot() < 0 || Game.hud_revealed("tasks")) {
      return;
    }
    if (Game.reveal_hud("tasks")) {
      print(fmt("[tutorial] task strip revealed (first claimable task) at free +%.1f s", this._free_t));
    }
  }

  _seats_skip(why) {
    Game.tutorial_set("seats_done", true);
    this._free_t = 0.0;
    this._ready_t = 0.0;
    Analytics.event("tutorial_seats_skipped", { "why": why });
    print(fmt("[tutorial] seats beat skipped (%s)", why));
    if (this._claim_pending) {
      this._claim_pending = false;
      this._start_ad_chain(CLAIM_TO_LINE, "claim");
    }
  }

  _seats_done() {
    return bool(Game.tutorial_get("seats_done", false));
  }

  _start_ad_chain(delay, why) {
    this._ad_delay = delay;
    Analytics.event("tutorial_ad_chain", { "trigger": why });
    this._goto(S_AD_DEAL);
  }

  _ready_slot() {
    let i = 0;
    for (const t of Game.tasks) {
      if (is_dict(t) && bool(dget(t, "done", false))) {
        return i;
      }
      i += 1;
    }
    return -1;
  }

  /** W4-FIX: Munshi-ji's visible top-up (Game.grant_cash_floor) before a
   *  purchase the tutorial walks through, at most once per beat and save
   *  (tutorial key "gift_<key>", set only when it added something). Re-entering
   *  the beat (the card closed, the cash spent in a sheet the meter opened) no
   *  longer grants it again, so it cannot be farmed; the Sim keeps selling. */
  _gift_once(key, amount) {
    const k = "gift_" + key;
    if (bool(Game.tutorial_get(k, false))) {
      return;
    }
    if (Game.grant_cash_floor(amount) > 0.0) {
      Game.tutorial_set(k, true);
    }
  }

  // ================================================================ event handlers
  _on_line_started(id = "") {
    switch (id) {
      case "l10":
        // Round 2 step 2: the line names STAFF; a pulsing ring around the
        // button through the dim (it came in as STAFF › CASHIERS closed).
        if (this._step === S_WRAP) {
          this._reveal_staff();
          const sb = this._anchor(["staff_button"], true);
          if (sb != null) {
            this._dialogue.set_highlight([sb], true);
          }
        }
        break;
      case "lw2":
        // Core and feel C3.1: the line names the new waiter; his "+ WAITER"
        // tag pops in over the ghost by the rack (like LT2's "+ TABLE")
        // and a pulsing ring shows it through the dim.
        if (this._step === S_WAITER_LINES) {
          this._unlock_waiter_tag(true);
          this._ring_waiter_tag(this._gen);
        }
        break;
      case "lt2":
        // LT1 is said where the problem shows (the full seats, the door
        // line and its "Seats full!" pill); LT2 flies to the next ghost
        // table and its "+ TABLE" tag shows while the line names it.
        if (this._step === S_SEATS_LINES) {
          const cam = this._cam();
          if (cam != null) {
            cam.fly_to(TableTag.table_point(Game.table_count()).add(SEATS_VIEW_OFFSET), CameraRig.GAME);
          }
          this._allow_taps(["tables"]);
        }
        break;
      case "g2":
        // Step 4: BUILD comes in as G2 names it, as with L16.
        if (this._step === S_GROW_LINES) {
          this._call(Refs.hud, "set_mode", ["dialogue", ["build_button"]]);
          Game.reveal_hud("build");
        }
        break;
      case "l16":
        // Round 2 step 2: BUILD appears as the line says "Tap BUILD". The
        // HUD keeps that one button through the hidden-HUD line, so its
        // gold reveal burst is seen.
        this._call(Refs.hud, "set_mode", ["dialogue", ["build_button"]]);
        Game.reveal_hud("build");
        break;
    }
  }

  // ---- first-traveller walk events (Sim / StationNode / GallaNode). Each
  // takes up to 6 Variant args (the signal shapes vary) and only counts during
  // the scripted walk, for the scripted traveller (or when no traveller can be
  // read from the args — nobody else is inside then).
  _on_ev_seated(a = null, b = null, c = null, d = null, e = null, f = null) {
    if (this._mine([a, b, c, d, e, f])) {
      this._ev_seated = true;
      this._advance_walk();
    }
  }

  _on_ev_cook(a = null, b = null, c = null, d = null, e = null, f = null) {
    if (this._mine([a, b, c, d, e, f])) {
      this._ev_cooking = true;
      this._advance_walk();
    }
  }

  _on_ev_ready(a = null, b = null, c = null, d = null, e = null, f = null) {
    if (this._mine([a, b, c, d, e, f])) {
      this._ev_ready = true;   // (args may hold the pass-slot prop: never a waiter)
      this._advance_walk();
    }
  }

  _on_ev_dispatch(a = null, b = null, c = null, d = null, e = null, f = null) {
    if (this._mine([a, b, c, d, e, f])) {
      this._ev_dispatched = true;
      this._note_waiter([a, b, c, d, e, f]);
      this._advance_walk();
    }
  }

  _on_ev_picked(a = null, b = null, c = null, d = null, e = null, f = null) {
    if (this._mine([a, b, c, d, e, f])) {
      this._ev_picked = true;
      this._note_waiter([a, b, c, d, e, f]);
      this._advance_walk();
    }
  }

  _on_ev_served(a = null, b = null, c = null, d = null, e = null, f = null) {
    if (this._mine([a, b, c, d, e, f])) {
      this._ev_served = true;
      this._advance_walk();
    }
  }

  _on_ev_galla(a = null, b = null, c = null, d = null, e = null, f = null) {
    if (this._mine([a, b, c, d, e, f])) {
      this._ev_galla = true;
      this._advance_walk();
    }
  }

  _on_trav_paid(_a = null, _b = null, _c = null, _d = null, _e = null, _f = null) {
    if (this._step === S_WAIT_SALE || this._step === S_GALLA_PAUSE || this._step === S_TO_GALLA) {
      this._goto(S_FIRST_SALE);
    }
  }

  _on_sim_sale(_a = null, _b = null, _c = null, _d = null, _e = null, _f = null) {
    if (this._step === S_WAIT_SALE) {
      this._goto(S_FIRST_SALE);
    }
  }

  _on_cam_finished(mode = "") {
    if (this._cam_expect === "" || mode === this._cam_expect) {
      this._cam_done = true;
    }
  }

  _on_panel_opened(panel = "") {
    const k = Director._panel_kind(str(panel));
    this._open_panels[k] = true;
    switch (this._step) {
      case S_TAP_CHAI:
        if (k === "chai") {
          this._goto(S_LEVEL);
        }
        break;
      case S_TAP_GALLA:
        if (k === "staff") {
          this._goto(S_HIRE);
        }
        break;
      case S_TAP_STAFF:
        // C3.1: the tag's 2-tap card, or STAFF › WAITERS (STAFF, the rack
        // or a waiter).
        if (k === "staff" || k === "quick_waiters") {
          this._goto(S_HIRE_WAITER);
        }
        break;
      case S_TAP_TABLE:
        if (k === "quick_tables" || k === "daftar") {
          this._goto(S_ADD_TABLE);
        }
        break;
      case S_BUBBLE:
        if (k === "vip") {
          this._goto(S_VIP);
        }
        break;
      case S_BUILD_BTN:
        if (k === "daftar") {
          this._goto(S_BUILD_ROW);
        }
        break;
      case S_GROW_BTN:
        if (k === "daftar") {
          this._goto(S_GROW_ROW);
        }
        break;
      case S_FREE:
        this._hand.hide_hand();
        break;
    }
  }

  _on_panel_closed(panel = "") {
    const k = Director._panel_kind(str(panel));
    derase(this._open_panels, k);
    switch (this._step) {
      case S_LEVEL:
        if (k === "chai") {
          this._goto(S_TAP_CHAI);
        }
        break;
      case S_TAP_OUT:
        if (k === "chai") {
          this._goto(this._after_chai());
        }
        break;
      case S_GROW_ROW:
        if (k === "daftar" && !Game.build_job_active()) {
          this._goto(S_GROW_BTN);
        }
        break;
      case S_HIRE:
        if (k === "staff") {
          this._goto(S_TAP_GALLA);
        }
        break;
      case S_CLOSE_GALLA:
        if (k === "staff") {
          this._goto(S_WRAP);
        }
        break;
      case S_HIRE_WAITER:
        // Closed without a hire (a tap outside the card, STAFF's X): back
        // to the tag. (The card's "STAFF ›" link closes it and opens STAFF
        // › WAITERS, which comes straight back here.)
        if (k === "staff" || k === "quick_waiters") {
          this._goto(Game.waiter_count() < 2 ? S_TAP_STAFF : S_WAITER_DONE);
        }
        break;
      case S_CLOSE_WAITERS:
        if (k === "staff" || k === "quick_waiters") {
          this._goto(S_WAITER_DONE);
        }
        break;
      case S_ADD_TABLE:
        if ((k === "quick_tables" || k === "daftar") && Game.table_count() <= this._tables0) {
          this._goto(S_TAP_TABLE);
        }
        break;
      case S_VIP:
        if (k === "vip") {
          // W4-FIX: closed without the video (its X; the popup cannot
          // close while the ad plays) is a decline, since rewarded ads
          // are opt-in (C7.4): move on to L15 / L16 and the BUILD beat,
          // whose top-up keeps the tandoor reachable, instead of looping
          // bubble -> popup -> X. (No ad fill moved on here before too.)
          if (!this._vip_taken) {
            print("[tutorial] ad beat: FREE BONUS closed without the video");
            // Audit 4 Dec 2026 (B2): the never-ending tutorial bubble
            // goes too, or it stays all session and blocks the timed ones.
            Game.hide_ad_bubble();
          }
          this._goto(S_AD_LINES);
        }
        break;
      case S_BUILD_ROW:
        if (k === "daftar") {
          this._goto(S_BUILD_BTN);
        }
        break;
      case S_BUILD_CLOSE:
        if (k === "daftar") {
          this._goto(S_OUTRO);
        }
        break;
    }
  }

  _on_button(id = "") {
    const b = str(id);
    switch (this._step) {
      case S_LEVEL:
        if (b === "level_up" && this._chai_gate_met()) {
          this._goto(S_LINE7);
        }
        break;
      case S_VIP:
        if (b === "vip_free" || b === "vip_unlock") {
          this._vip_taken = true;
          this._hand.hide_hand();
          // The reward is in the bank: a relaunch must not replay it.
          this._checkpoint("build");
          Game.save_game();
        }
        break;
      case S_BUILD_ROW:
        if (b === "build_tandoor") {
          this._hand.hide_hand();
        }
        break;
    }
  }

  _on_station_changed(id = "") {
    if (this._step === S_LEVEL && id === "chai") {
      if (this._chai_gate_met()) {
        this._goto(S_LINE7);
      } else {
        this._level_goal(true);
      }
    }
  }

  /** C3.1: a hire from the 2-tap card skips close_waiters (UiRoot closes the
   *  card itself, 0.15 s later); STAFF's hire still asks for its X. W3-FIX: a
   *  hire made before the lesson asks for it (the meter's pulsing WAITERS row
   *  or STAFF during the plate wait of waiter_lines, or in tap_staff) ends the
   *  beat the same way, so LW1 / LW2 never teach a hire that is already done
   *  (nor ring the tag of a third waiter). */
  _on_waiter_hired(_index = 0) {
    if (Game.waiter_count() < 2) {
      return;
    }
    if (this._step === S_HIRE_WAITER || this._step === S_WAITER_LINES || this._step === S_TAP_STAFF) {
      if (this._step !== S_HIRE_WAITER) {
        print(fmt("[tutorial] waiter beat: hired early (step %s)", this._step));
      }
      if (this._panel_open("quick_waiters")) {
        this._hired_via_card = true;
        print("[tutorial] waiter beat: hired via card");
        this._goto(S_WAITER_DONE);
      } else {
        this._goto(S_CLOSE_WAITERS);
      }
    }
  }

  _on_table_added(_index = 0) {
    if ((this._step === S_ADD_TABLE || this._step === S_TAP_TABLE) && Game.table_count() > this._tables0) {
      this._goto(S_SEATS_DONE);
    }
  }

  _on_galla_changed(_index = 0) {
    if (this._step === S_HIRE && Game.galla_count() >= 2) {
      this._goto(S_CLOSE_GALLA);
    }
  }

  _on_building_built(id = "") {
    if (id === "tandoor") {
      Game.tutorial_set("built", true);
      if (this._step === S_BUILD_ROW || this._step === S_BUILD_BTN) {
        this._show_tandoor = true;
        this._goto(S_BUILD_CLOSE);
      }
    }
  }

  /** Step 4: the shack's construction started from BUILD (or the free
   *  fallback): on to the site. Its end saves the checkpoint for the reload. */
  _on_build_job_changed(kind = "") {
    if (kind === "shack" && (this._step === S_GROW_BTN || this._step === S_GROW_ROW || this._step === S_GROW_LINES)) {
      this._hand.hide_hand();
      this._goto(S_GROW_SITE);
    } else if (kind === "" && this._step === S_GROW_SITE) {
      this._hand.hide_hand();
      this._checkpoint("shack");
    }
  }

  _on_reveal_started(_kind = "") {
    this._reveal_on = true;
  }

  _on_reveal_finished(_kind = "") {
    this._reveal_on = false;
  }

  _on_task_claimed(_slot = -1, _reward = 0.0) {
    Game.tutorial_set("claimed", true);
    if (this._step === S_FREE && this._seats_done()) {
      this._start_ad_chain(CLAIM_TO_LINE, "claim");
    } else if (this._step === S_FREE || SEATS_STEPS.has(this._step)) {
      // The seats beat comes first; the ad chain starts right after it.
      this._claim_pending = true;
    }
  }

  // ================================================================ wiring
  _ensure_nodes() {
    if (this._dialogue == null) {
      const existing = Refs.dialogue instanceof DialogueBox ? Refs.dialogue : null;
      if (existing != null) {
        this._dialogue = existing;
      } else {
        this._dialogue = new DialogueBox();
        this._dialogue.name = "DialogueBox";
        this.add_child(this._dialogue);
        Refs.dialogue = this._dialogue;
      }
    }
    if (this._hand == null) {
      this._hand = new HandPointer();
      this._hand.name = "HandPointer";
      this.add_child(this._hand);
    }
    if (Refs.director == null) {
      Refs.director = this;
    }
  }

  _wire() {
    this._connect(Game, "station_changed", this.cb("_on_station_changed"));
    this._connect(Game, "galla_changed", this.cb("_on_galla_changed"));
    this._connect(Game, "building_built", this.cb("_on_building_built"));
    this._connect(Game, "task_claimed", this.cb("_on_task_claimed"));
    this._connect(Game, "waiter_hired", this.cb("_on_waiter_hired"));
    this._connect(Game, "table_added", this.cb("_on_table_added"));
    this._connect(Game, "build_job_changed", this.cb("_on_build_job_changed"));
    this._connect(Fx, "reveal_started", this.cb("_on_reveal_started"));
    this._connect(Fx, "reveal_finished", this.cb("_on_reveal_finished"));
    this._connect(this._dialogue, "line_started", this.cb("_on_line_started"));
    this._connect(Refs.camera, "move_finished", this.cb("_on_cam_finished"));
    this._connect(Refs.ui, "panel_opened", this.cb("_on_panel_opened"));
    this._connect(Refs.ui, "panel_closed", this.cb("_on_panel_closed"));
    this._connect(Refs.ui, "button_pressed", this.cb("_on_button"));
    this._connect(Refs.sim, "sale", this.cb("_on_sim_sale"));
    this._connect(Refs.sim, "first_sale", this.cb("_on_sim_sale"));
    // Seated-dhaba flow (every name is optional; aliases are harmless).
    this._connect(Refs.sim, "traveller_seated", this.cb("_on_ev_seated"));
    this._connect(Refs.sim, "traveller_sat", this.cb("_on_ev_seated"));
    this._connect(Refs.sim, "ticket_started", this.cb("_on_ev_cook"));
    this._connect(Refs.sim, "station_service_started", this.cb("_on_ev_cook"));
    this._connect(Refs.sim, "item_ready", this.cb("_on_ev_ready"));
    this._connect(Refs.sim, "item_cooked", this.cb("_on_ev_ready"));
    this._connect(Refs.sim, "ticket_done", this.cb("_on_ev_ready"));
    this._connect(Refs.sim, "waiter_assigned", this.cb("_on_ev_dispatch"));
    this._connect(Refs.sim, "waiter_dispatched", this.cb("_on_ev_dispatch"));
    this._connect(Refs.sim, "waiter_picked", this.cb("_on_ev_picked"));
    this._connect(Refs.sim, "item_picked", this.cb("_on_ev_picked"));
    this._connect(Refs.sim, "item_served", this.cb("_on_ev_served"));
    this._connect(Refs.sim, "item_delivered", this.cb("_on_ev_served"));
    this._connect(Refs.sim, "waiter_served", this.cb("_on_ev_served"));
    this._connect(Refs.sim, "galla_service_started", this.cb("_on_ev_galla"));
    this._wire_world();
  }

  /** Station / galla node signals (the nodes exist once Sim has built the world). */
  _wire_world() {
    const st = this._station_node("chai");
    if (st != null) {
      this._connect(st, "service_started", this.cb("_on_ev_cook"));
      this._connect(st, "service_done", this.cb("_on_ev_ready"));
    }
    const gn = this._galla_node(0);
    if (gn != null) {
      this._connect(gn, "service_started", this.cb("_on_ev_galla"));
    }
  }

  _connect(obj, sig, c) {
    if (obj == null || !is_instance_valid(obj) || !obj.has_signal(sig)) {
      return;
    }
    if (!obj.is_connected(sig, c)) {
      obj.connect(sig, c);
    }
  }

  /** The tutorial's first traveller. No arguments: Sim places him at its parked
   *  lorry (point 11) and routes him to the nearest free seat. */
  _spawn_traveller() {
    this._trav = null;
    this._state_names_read = false;
    this._reset_walk_events();
    const r = this._call(Refs.sim, "spawn_scripted", []);
    if (is_instance_valid(r) && r instanceof Traveller) {
      this._set_trav(r);
    } else {
      this._adopt_scripted();
    }
  }

  /** Picks up Sim.scripted_traveller when spawn_scripted() returned nothing (or
   *  the Sim places him at its parked lorry a little later). */
  _adopt_scripted() {
    if (this._trav_ok()) {
      return;
    }
    const s = Refs.sim;
    if (s == null || !is_instance_valid(s)) {
      return;
    }
    const r = s.get("scripted_traveller");
    if (is_instance_valid(r) && r instanceof Traveller) {
      this._set_trav(r);
    }
  }

  _set_trav(t) {
    if (t === this._trav) {
      return;
    }
    this._trav = t;
    this._state_names_read = false;
    this._connect(this._trav, "paid", this.cb("_on_trav_paid"));
    // Traveller-level mirrors of the seated flow (optional; harmless if absent).
    this._connect(this._trav, "seated", this.cb("_on_ev_seated"));
    this._connect(this._trav, "sat_down", this.cb("_on_ev_seated"));
    this._connect(this._trav, "food_served", this.cb("_on_ev_served"));
    this._connect(this._trav, "item_served", this.cb("_on_ev_served"));
    this._connect(this._trav, "got_food", this.cb("_on_ev_served"));
    this._last_pos = this._trav.is_inside_tree() ? this._trav.global_position : Layout3.SPAWN;
  }

  _reset_walk_events() {
    this._ev_seated = false;
    this._ev_cooking = false;
    this._ev_ready = false;
    this._ev_dispatched = false;
    this._ev_picked = false;
    this._ev_served = false;
    this._ev_galla = false;
    this._waiter = null;
  }

  // ================================================================ helpers
  async _say(ids) {
    const lines = ScriptLines.lines(ids);
    if (lines.is_empty() || this._dialogue == null) {
      return;
    }
    const first = lines[0];
    if (bool(dget(first, "hide_hud", false))) {
      this._hud_mode("dialogue");
    }
    this._dialogue.play(lines);
    await this._dialogue.closed.wait();
  }

  async _wait(sec) {
    if (sec <= 0.0) {
      return;
    }
    await this.get_tree().create_timer(sec).timeout.wait();
  }

  _cam_wait_for(mode) {
    this._cam_expect = mode;
    this._cam_done = false;
  }

  async _await_cam(timeout) {
    let t = 0.0;
    while (!this._cam_done && t < timeout) {
      await this.get_tree().process_frame.wait();
      if (!is_instance_valid(this)) return;
      t += this.get_process_delta_time();
    }
    this._cam_expect = "";
  }

  _cam() {
    return Refs.camera instanceof CameraRig ? Refs.camera : null;
  }

  _trav_ok() {
    return this._trav != null && is_instance_valid(this._trav) && this._trav.is_inside_tree();
  }

  /** A Sim event counts for the scripted walk: we are in it, and the event is
   *  about our traveller (or names none — nobody else is inside then). */
  _mine(args) {
    if (!WALK_STEPS.has(this._step)) {
      return false;
    }
    const t = this._event_traveller(args);
    if (t == null) {
      return true;
    }
    return is_instance_valid(this._trav) && t === this._trav;
  }

  /** The Traveller an event is about: a Traveller arg, or the `traveller`-like
   *  field of a ticket object / Dictionary arg. */
  _event_traveller(args) {
    for (const a of args) {
      if (is_dict(a)) {
        const dict = a;
        for (const k of TRAV_KEYS) {
          const dv = dget(dict, k, null);
          if (is_instance_valid(dv) && dv instanceof Traveller) {
            return dv;
          }
        }
        continue;
      }
      if (!is_instance_valid(a)) {
        continue;
      }
      if (a instanceof Traveller) {
        return a;
      }
    }
    for (const a of args) {
      // web: `a instanceof GObject` added: the runtime's is_instance_valid() is
      // true for ints / strings / dicts (Godot: false), and `k in o` throws on them.
      if (!is_instance_valid(a) || !(a instanceof GObject) || a instanceof Traveller || a instanceof StationNode || a instanceof GallaNode) {
        continue;
      }
      const o = a;
      for (const k of TRAV_KEYS) {
        if (k in o) {
          const v = o.get(k);
          if (is_instance_valid(v) && v instanceof Traveller) {
            return v;
          }
        }
      }
    }
    return null;
  }

  /** The waiter an event names: a Node3D arg that is not a traveller / station /
   *  galla (and is in Sim.waiters when that list exists), or a ticket's
   *  `waiter` field. */
  _event_waiter(args) {
    for (const a of args) {
      if (is_dict(a)) {
        const dict = a;
        for (const k of WAITER_KEYS) {
          const dv = dget(dict, k, null);
          if (this._is_waiter_node(dv)) {
            return dv;
          }
        }
        continue;
      }
      if (!is_instance_valid(a)) {
        continue;
      }
      if (this._is_waiter_node(a)) {
        return a;
      }
    }
    for (const a of args) {
      // web: `a instanceof GObject` added (see _event_traveller).
      if (!is_instance_valid(a) || !(a instanceof GObject) || a instanceof Traveller) {
        continue;
      }
      const o = a;
      for (const k of WAITER_KEYS) {
        if (k in o) {
          const v = o.get(k);
          if (this._is_waiter_node(v)) {
            return v;
          }
        }
      }
    }
    return null;
  }

  /** A waiter named by an event: one of Sim.waiters when that list exists,
   *  else any character node (has a CharacterRig) that is not a traveller —
   *  never a plain prop such as the kulhad on the pass. */
  _is_waiter_node(v) {
    if (!is_instance_valid(v) || !(v instanceof Node3D)) {
      return false;
    }
    if (v instanceof Traveller || v instanceof StationNode || v instanceof GallaNode) {
      return false;
    }
    const list = this._sim_waiters();
    if (list.is_empty()) {
      return Director._is_character(v);
    }
    for (const e of list) {   // (no Array.has: a typed Array[Waiter] logs on a foreign type)
      if (e === v) {
        return true;
      }
    }
    return false;
  }

  /** Sim.waiters filtered to live Node3Ds in the tree (empty when Sim has no
   *  such list, or keeps something else in it). */
  _sim_waiters() {
    const out = [];
    const s = Refs.sim;
    if (s == null || !is_instance_valid(s)) {
      return out;
    }
    const v = s.get("waiters");
    if (!Array.isArray(v)) {
      return out;
    }
    for (const e of v) {
      if (is_instance_valid(e) && e instanceof Node3D && e.is_inside_tree()) {
        out.append(e);
      }
    }
    return out;
  }

  /** A walking character: a CharacterRig itself, or a node holding one (a
   *  `rig` property or a CharacterRig child). */
  static _is_character(n) {
    if (n == null || !is_instance_valid(n)) {
      return false;
    }
    if (n instanceof CharacterRig) {
      return true;
    }
    const o = n;
    const r = o.get("rig");
    if (is_instance_valid(r) && r instanceof CharacterRig) {
      return true;
    }
    for (const c of n.get_children()) {
      if (c instanceof CharacterRig) {
        return true;
      }
    }
    return false;
  }

  /** Raju-looking node: name, script class or staff_name says "waiter" or the
   *  first waiter's name, and it is a character (not the tray rack or its tap
   *  area). */
  _looks_like_waiter(n) {
    if (!is_instance_valid(n) || !(n instanceof Node3D) || n instanceof Traveller || n instanceof Area3D) {
      return false;
    }
    let label = str(n.name).to_lower();
    const scr = n.get_script();
    if (scr != null) {
      label += " " + str(scr.get_global_name()).to_lower();
    }
    const o = n;
    const sn = o.get("staff_name");
    if (is_str(sn)) {
      label += " " + str(sn).to_lower();
    }
    const raju = Game.waiter_staff_name(0).to_lower();
    if (!(label.contains("waiter") || (raju !== "" && label.contains(raju)))) {
      return false;
    }
    return Director._is_character(n);
  }

  /** Remember the waiter an event names; re-target the delivery follow to him. */
  _note_waiter(args) {
    const w = this._event_waiter(args);
    if (w == null) {
      return;
    }
    if (is_instance_valid(this._waiter) && w === this._waiter) {
      return;
    }
    this._waiter = w;
    if (this._step === S_DELIVER) {
      this._follow_waiter(w);
    }
  }

  /** The waiter carrying the first kulhad: the one an event named, else the
   *  first of Sim.waiters (Raju — one waiter during the tutorial), else
   *  Sim.get_waiter(0), else a Raju-looking character under the Sim (name or
   *  class "waiter" / Game.waiter_staff_name(0)). Callers throttle this. */
  _find_waiter() {
    if (is_instance_valid(this._waiter) && this._waiter.is_inside_tree()) {
      return this._waiter;
    }
    const list = this._sim_waiters();
    if (!list.is_empty()) {
      return list[0];
    }
    const s = Refs.sim;
    if (s == null || !is_instance_valid(s)) {
      return null;
    }
    if (s.has_method("get_waiter") && s.get_method_argument_count("get_waiter") >= 1) {
      const r = s.call("get_waiter", 0);
      if (is_instance_valid(r) && r instanceof Node3D && r.is_inside_tree()) {
        return r;
      }
    }
    const raju = Game.waiter_staff_name(0);
    const patterns = ["*aiter*"];
    if (raju.length > 1) {
      patterns.append("*" + raju.substr(1) + "*");   // "*aju*": either case of the initial
    }
    for (const pat of patterns) {
      for (const n of s.find_children(pat, "Node3D", true, false)) {
        if (this._looks_like_waiter(n)) {
          return n;
        }
      }
    }
    return null;
  }

  _follow_waiter(w) {
    if (!is_instance_valid(w) || !w.is_inside_tree()) {
      return;
    }
    this._waiter = w;
    const cam = this._cam();
    if (cam != null) {
      cam.follow(w);
    }
  }

  /** Traveller-side seated flag, when Traveller exposes one (is_seated() or a
   *  `seated` property). */
  _trav_reports_seated() {
    if (!this._trav_ok()) {
      return false;
    }
    const o = this._trav;
    if (o.has_method("is_seated") && o.get_method_argument_count("is_seated") === 0) {
      const r = o.call("is_seated");
      return is_bool(r) && bool(r);
    }
    const v = o.get("seated");   // (a `seated` signal reads as a Signal: ignored)
    return is_bool(v) && bool(v);
  }

  /** The scripted traveller's FSM state as an upper-case name ("" if unknown):
   *  an int `state` is named through the `S` enum of his script's constant map
   *  (read once), so states the SIM module adds need no compile-time reference. */
  _trav_state() {
    if (!this._trav_ok()) {
      return "";
    }
    const o = this._trav;
    const sv = o.get("state");
    if (is_str(sv)) {
      return str(sv).to_upper();
    }
    if (!is_int(sv)) {
      return "";
    }
    if (!this._state_names_read) {
      this._state_names_read = true;
      dclear(this._state_names);
      const scr = this._trav.get_script();
      if (scr != null) {
        const e = dget(scr.get_script_constant_map(), "S", null);
        if (is_dict(e)) {
          const ed = e;
          for (const k of dkeys(ed)) {
            const val = dget(ed, k);
            if (is_int(val)) {
              dset(this._state_names, int(val), str(k).to_upper());
            }
          }
        }
      }
    }
    return str(dget(this._state_names, int(sv), ""));
  }

  /** True when p is at one of Layout3.SEATS (or when that constant is missing). */
  _near_seat(p) {
    const seats = this._seat_points();
    if (seats.is_empty()) {
      return true;
    }
    for (const s of seats) {
      const q = s;
      if (new Vector2(p.x - q.x, p.z - q.z).length() <= SEAT_RADIUS) {  // lint-ok: str-length
        return true;
      }
    }
    return false;
  }

  /** Layout3.SEATS flattened to Vector3s (accepts a flat list, one list per
   *  table, or {pos: Vector3} entries); read once, then cached. */
  _seat_points() {
    if (this._seats_loaded) {
      return this._seats_cache;
    }
    this._seats_loaded = true;
    this._seats_cache.clear();
    const v = this._layout_const("SEATS");
    if (Array.isArray(v)) {
      for (const e of v) {
        this._add_seat_point(e);
        if (Array.isArray(e)) {
          for (const e2 of e) {
            this._add_seat_point(e2);
          }
        }
      }
    }
    return this._seats_cache;
  }

  _add_seat_point(e) {
    if (e instanceof Vector3) {
      this._seats_cache.append(e);
    } else if (e instanceof Transform3D) {
      const tf = e;
      this._seats_cache.append(tf.origin);
    } else if (is_dict(e)) {
      const d = e;
      for (const k of ["pos", "position", "at"]) {
        const p = dget(d, k, null);
        if (p instanceof Vector3) {
          this._seats_cache.append(p);
          return;
        }
      }
    }
  }

  /** A Layout3 constant by name, or null (read at runtime so a constant the SIM
   *  module has not added yet is not a compile error here). */
  _layout_const(const_name) {
    if (!this._layout_loaded) {
      this._layout_loaded = true;
      const scr = load(LAYOUT_PATH);
      if (scr != null) {
        this._layout_map = scr.get_script_constant_map();
      }
    }
    return dget(this._layout_map, const_name, null);
  }

  _station_node(id) {
    const s = Refs.sim;
    if (s == null) {
      return null;
    }
    const d = s.get("stations");
    if (is_dict(d) && dhas(d, id)) {
      const v = dget(d, id);
      return v instanceof StationNode ? v : null;
    }
    return null;
  }

  _galla_node(i) {
    const s = Refs.sim;
    if (s == null) {
      return null;
    }
    const a = s.get("gallas");
    if (Array.isArray(a) && i >= 0 && i < a.size()) {
      return a[i] instanceof GallaNode ? a[i] : null;
    }
    return null;
  }

  /** First Control any of `names` resolves to (UiRoot first, or Hud first). */
  _anchor(names, hud_first = false) {
    const srcs = hud_first ? [Refs.hud, Refs.ui] : [Refs.ui, Refs.hud];
    for (const n of names) {
      for (const src of srcs) {
        if (typeof_(src) !== TYPE_OBJECT || !is_instance_valid(src)) {
          continue;
        }
        const o = src;
        if (!o.has_method("anchor")) {
          continue;
        }
        const c = o.call("anchor", str(n));
        if (c instanceof Control) {
          return c;
        }
      }
    }
    return null;
  }

  /** Like _anchor, but waits up to ANCHOR_WAIT s for a world tag that is
   *  still popping in (null if it never shows). */
  async _anchor_soon(names) {
    const g = this._gen;
    let t = 0.0;
    let a = this._anchor(names);
    while (a == null && t < ANCHOR_WAIT && g === this._gen) {
      await this.get_tree().process_frame.wait();
      if (!is_instance_valid(this)) return null;
      t += this.get_process_delta_time();
      a = this._anchor(names);
    }
    return a;
  }

  _panel_open(kind) {
    return dhas(this._open_panels, kind);
  }

  /** The seats beat's buy screens: the ghost table's 2-tap card or BUILD. */
  _tables_open() {
    return this._panel_open("quick_tables") || this._panel_open("daftar");
  }

  /** STAFF on the HUD for good (gold burst the first time; Game saves it). */
  _reveal_staff() {
    Game.reveal_hud("staff");
  }

  /** Core and feel C2.6: the bottleneck meter on the HUD for good, from the
   *  waiter beat on (the HUD prints "[hud] meter revealed at <t>"). */
  _reveal_meter() {
    Game.reveal_hud("meter");
  }

  /** C3.1: UiRoot shows the ghost waiter's "+ WAITER" tag in the tutorial only
   *  while rack_tag_unlocked and "waiters" taps are named; off again after the
   *  waiter beat ("waiters" taps alone still let the rack and the waiters open
   *  STAFF › WAITERS). */
  _unlock_waiter_tag(on) {
    this._set_prop(Refs.ui, "rack_tag_unlocked", on);
    if (on) {
      this._allow_taps(["waiters"]);
    }
  }

  /** C3.1: once the tag has popped in (UiRoot polls it), a pulsing ring around
   *  it through LW2's dim. */
  async _ring_waiter_tag(g) {
    const a = await this._anchor_soon(["waiter_tag"]);
    if (!is_instance_valid(this)) return;
    if (g !== this._gen || a == null || this._dialogue == null || !this._dialogue.is_open() || this._dialogue.current_id() !== "lw2") {
      return;
    }
    this._dialogue.set_highlight([a], true);
  }

  /** The open STAFF panel on `tab` (STAFF opens on the tab that needs it most,
   *  which during a beat may be another one): switched in place. */
  _staff_tab(tab) {
    const ui = Refs.ui;
    if (ui == null || !is_instance_valid(ui)) {
      return;
    }
    const cur = str(ui.get("current_panel"));
    if (cur.begins_with("staff:") && cur !== "staff:" + tab) {
      this._call(ui, "open_staff", [tab, { "highlight": "hire" }]);
    }
  }

  /** Plates on a pass waiting for a waiter (cooked, nobody coming for them):
   *  the ones the Sim draws orange wait rings under. Core and feel C2.3: the
   *  plates held on the counter's plate stool (pass full) count too. */
  _plates_waiting() {
    const s = Refs.sim;
    if (s == null || !is_instance_valid(s)) {
      return 0;
    }
    const d = s.get("stations");
    if (!is_dict(d)) {
      return 0;
    }
    let n = 0;
    for (const sv of dvalues(d)) {
      const st = sv instanceof StationNode ? sv : null;
      if (st == null || !is_instance_valid(st)) {
        continue;
      }
      for (const list of [st.pass_items, st.held_tickets]) {
        for (const v of list) {
          const tk = v instanceof StationNode.Ticket ? v : null;
          if (tk != null && tk.state === StationNode.TK.READY && tk.waiter == null) {
            n += 1;
          }
        }
      }
    }
    return n;
  }

  /** A6.5: the chai sheet's bar shows "GOAL Lv 10" and the hand carries the
   *  "n/10" caption while the level gate runs. */
  _level_goal(on) {
    const ui = Refs.ui;
    const sheet = ui != null && is_instance_valid(ui) ? ui.get("station_sheet") : null;
    if (sheet instanceof GObject && is_instance_valid(sheet) && sheet.has_method("set_goal_level")) {
      sheet.call("set_goal_level", on ? LEVEL_GATE : 0);
    }
    if (this._hand != null) {
      this._hand.set_caption(on ? fmt("%d/%d", mini(Game.station_level("chai"), LEVEL_GATE), LEVEL_GATE) : "");
    }
  }

  /** The wall-ad anchor projects inside BUBBLE_SAFE (the bubble is unclamped).
   *  Canvas x is taken relative to a centred 720 px column (a wider "expand"
   *  viewport adds equal space both sides); the bottom edge follows a taller one. */
  _bubble_in_view(cam) {
    const c = cam.get_camera();
    if (c == null || c.is_position_behind(Layout3.WALL_AD)) {
      return false;
    }
    const vp = this.get_viewport().get_visible_rect().size;
    const sp = c.unproject_position(Layout3.WALL_AD);
    sp.x -= (vp.x - 720.0) * 0.5;
    const r = BUBBLE_SAFE.copy();
    r.size.y += maxf(0.0, vp.y - 1280.0);  // lint-ok: value-write (r is a local Rect2 copy; size is a plain field)
    return r.has_point(sp);
  }

  /** Round 2 step 2: every STAFF tab is one kind, "staff" (a tab switch inside
   *  the panel emits no open / close, so the kind must not follow the tab);
   *  the 2-tap cards are "quick_waiters" / "quick_tables". */
  static _panel_kind(panel) {
    const n = panel.to_lower();
    if (n.begins_with("staff:") || n === "staff") {
      return "staff";
    }
    if (n.begins_with("quick:")) {
      return "quick_" + n.substr(6);
    }
    if (n.contains("vip")) {
      return "vip";
    }
    if (n.contains("daftar") || n.contains("hisaab") || n.contains("management")) {
      return "daftar";
    }
    if (n.contains("galla")) {
      return "galla";
    }
    if (n.contains("waiter")) {
      return "waiters";
    }
    if (n.contains("seat") || n.contains("table")) {
      return "seating";
    }
    if (n.contains("tandoor")) {
      return "tandoor";
    }
    if (n.contains("chai") || n.contains("station") || n.contains("sheet")) {
      return "chai";
    }
    return n;
  }

  _chai_gate_met() {
    if (Game.station_level("chai") >= LEVEL_GATE || Game.level_maxed("chai")) {
      return true;
    }
    // Never soft-lock: if the next level is unaffordable, move on.
    return !Game.can_afford(Game.level_cost("chai"));
  }

  _reveal(level) {
    if (Game.hud_reveal < level) {
      Game.hud_reveal = level;
    }
  }

  _hold_spawns(on) {
    this._set_prop(Refs.sim, "hold_spawns", on);
  }

  _lock_input(on) {
    const cam = this._cam();
    if (cam != null) {
      cam.input_locked = on;
    }
  }

  /** UiRoot.allowed_taps: [] = every world tap allowed; ["none"] = none.
   *  (UiRoot's own convention is the opposite: ["*"] = all, [] = none — mapped here.) */
  _allow_taps(ids) {
    const typed = [];
    if (ids.is_empty()) {
      typed.append("*");
    } else {
      for (const i of ids) {
        if (str(i) !== "none") {
          typed.append(str(i));
        }
      }
    }
    this._set_prop(Refs.ui, "allowed_taps", typed);
  }

  _hud_mode(mode) {
    this._call(Refs.hud, "set_mode", [mode]);
  }

  /** UiRoot.allowed_buttons (same convention as UiRoot: ["*"] = all). */
  _allow_buttons(ids) {
    const typed = [];
    for (const i of ids) {
      typed.append(str(i));
    }
    this._set_prop(Refs.ui, "allowed_buttons", typed);
  }

  /** Back to the view the wall-ad beat left (or the free-play home view when
   *  the beat was resumed from a save). */
  _restore_bubble_view() {
    const cam = this._cam();
    if (cam == null) {
      return;
    }
    const back = this._bubble_return;
    this._bubble_return = Vector3.INF;
    if (!back.is_finite()) {
      cam.fly_home();
      return;
    }
    cam.fly_to(back, CameraRig.GAME);
  }

  /** TargetMarker.show_at takes a FLOOR point (tip `tip` m above it; default
   *  level with the clerk's head). */
  _marker_at(floor_pos, tip = TargetMarker.TIP_HEIGHT) {
    Fx.marker_show(floor_pos, tip);
    this._marker_on = true;
  }

  _marker_off() {
    if (this._marker_on) {
      this._marker_on = false;
      Fx.marker_hide();
    }
  }

  static _floor(p) {
    return new Vector3(p.x, 0.0, p.z);
  }

  _call(obj, method, args = []) {
    if (obj == null || !is_instance_valid(obj)) {
      return null;
    }
    if (!obj.has_method(method)) {
      push_warning(fmt("Director: %s has no %s()", obj.get_class(), method));
      return null;
    }
    return obj.callv(method, args);
  }

  _set_prop(obj, prop, value) {
    if (obj == null || !is_instance_valid(obj)) {
      return;
    }
    if (prop in obj) {
      obj.set(prop, value);
    }
  }
}

export default Director;
