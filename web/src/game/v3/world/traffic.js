// Port of scripts/v3/world/traffic.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node3D, Vector2, Vector2i, Vector3, Color, Rect2, MeshInstance3D, StandardMaterial3D, BaseMaterial3D,
  GeometryInstance3D, BoxMesh, QuadMesh, Label3D, ResourceLoader, load, OS, RandomNumberGenerator,
  INF, PI, TAU, sin, cos, sqrt, pow, exp, atan2, floorf, ceili, absf, minf, maxf, mini, maxi, clampf, clampi, lerpf,
  wrapf, signf, move_toward, fmod, randf_range, float, int, bool, str, fmt, print,
  dget, dhas, dkeys, dempty, is_dict, is_instance_valid,
} from '../../../gd/index.js';
import { Game, Refs, Sfx } from '../../autoload.js';
import { CharacterRig } from './character_rig.js';
import { Layout3 } from './layout3.js';
import { Traveller } from './traveller.js';
import { Sim } from './sim.js';
import { NightGlow } from './night_glow.js';
import { Models } from '../../world/models.js';
import { FxModel } from '../fx/fx_model.js';
import { FxTex } from '../fx/fx_tex.js';

/**
 * Highway life (spec 3.2 + user request 2026-10-19 #11), always running
 * (ignores Game.sim_paused):
 * - Through traffic in two fixed lanes (z 12.0 driving +X, z 14.5 driving -X)
 *   at one constant speed (~1.8 x traveller walk speed); vehicles queue
 *   behind a slower / stopped vehicle in their own lane (a lorry reversing
 *   into a bay holds up the -X lane).
 * - EVERY VEHICLE GIVES WAY at the zebra crossing (2026-10-22, owner: "people
 *   crossing the road pass through vehicles"; before, only buses did,
 *   _xing_target): a vehicle brakes smoothly to a stop line short of the
 *   crossing while someone on the road is in / near its lane band or would
 *   still be in it when it gets to his walk line, and - unless it has already
 *   committed (Car.xing_go, closer than _commit_dist) - for someone stepping
 *   off a kerb or waiting there (the -X lane after XING_PED_PATIENCE s); it
 *   never stops on the crossing (room beyond). People (ped_must_wait, called
 *   by Traveller) step off only when no committed vehicle, vehicle standing
 *   on the crossing or manoeuvre would be on their walk line while they cross
 *   its lane band (_xing_closed_for); nobody ever stops ON the road (those on
 *   it walk on across). The far kerb is Layout3.FAR_KERB_Z. VEHICLES' TURN:
 *   a vehicle held at the line by people XING_MAX_HOLD s closes the crossing
 *   for the traffic (XING_VEH_MIN..MAX s), then people get it back
 *   (XING_PED_MIN s at least): a stream of people never stops the traffic
 *   for ever. Seconds a vehicle stood at the line for room beyond count
 *   toward its turn too.
 * - NOBODY IS LEFT STANDING ON THE ROAD (QA round 2, 2026-10-22): no lane
 *   vehicle comes to rest with its body over the crossing's walk strip
 *   (XING_STRIP). One committed to / on the crossing drives on through a
 *   lane claim that would stop it there (_would_trap, _ignores_claim); a
 *   pull-out never starts in front of such a vehicle, nor while another
 *   pull-out that ends on the strip would be stopped there (_pull_end_trapped);
 *   one that ends on the strip itself (bay 3, a lorry of bay 2) starts only
 *   with room beyond it (_room_past_strip); a bay 0 / 1 lorry claims the lane
 *   only with nobody between the crossing and its bay (_claim_would_trap). A
 *   parker of bay 2 / 3 that holds the crossing counts as standing on it
 *   (people wait), and so does a vehicle going over it without room beyond.
 *   People also look again at the far road edge itself (someone held between
 *   the kerb line and the road), and judge a vehicle's band PED_LOOK wider
 *   (they stop that far short of a body in their way).
 * - People step out briskly on the carriageway (Traveller.ROAD_HURRY) and
 *   out of a manoeuvre area that is on (Traveller.AREA_HURRY, villagers
 *   AREA_HURRY_VILLAGER, in_area_on): the traffic waits less for them.
 * - MANOEUVRE AREAS (2026-10-22): reverse-ins / pull-outs sweep the far
 *   shoulder, the lot front and (bays 2 and 3) the crossing. One starts only
 *   when its whole swept path is empty of people (those on the road part of
 *   the crossing: out of its way by the time it gets there, _zone_road_clear,
 *   QA round 2); while it runs (or claims its area to empty it) people wait
 *   at its edge (ped_must_wait, villagers too) - those caught in a claimed
 *   area walk on out, over the crossing too - and riders do not step down
 *   inside it (ped_spawn_blocked); a per-frame guard stops the curve short of
 *   anyone inside. A parker already claims its reverse area on its way to its
 *   stop point (pre-claim). A lorry waiting to pull out claims its area while
 *   people are in it, but the lane only once they are out (PEOPLE FIRST). A
 *   parker of bay 2 / 3 (it stops on / by the crossing) drives onto the
 *   crossing only when the lane to its stop point is free (a lane claim
 *   short of it counts), nobody on the crossing will be in its way and its
 *   whole area is empty, and holds the area until it has reversed in. A lane
 *   vehicle that has stood CLAIM_PATIENCE s drives on through lane claims.
 *   Lane vehicles stop dead rather than touch a person (last-resort guard,
 *   debug_ped_guard: 0 in every measured run).
 * - BODY EXTENTS (lorry / bus clipping fix, 2026-10-20): a reverse-in or
 *   pull-out starts only when its whole swept curve (oriented boxes) is clear
 *   of every other body, now and where moving vehicles can get to meanwhile
 *   (_manoeuvre_clear); a per-frame guard pauses the curve before it touches
 *   anything (_pose_blocked). No forced merges: a lane claim that finds no
 *   room for MERGE_RETRY s is dropped (traffic flows) and made again. The
 *   curves pivot PARK_KERB_SHIFT toward the far kerb so a lorry's corners
 *   stay out of the +X lane; a +X bus keeps BUS_KERB_SHIFT to its kerb.
 * - TRUCK PARKING: 4 bays on the dusty lot across the highway
 *   (Layout3.PARK_BAYS_X). Sim calls request_arrival() at the traveller
 *   arrival rate: if a bay is free a lorry / bus / auto / car (Game traffic
 *   "vehicle_mix") comes down the -X lane, indicates, slows, stops past its
 *   bay and REVERSES IN along a smooth curve, bobs on its suspension with a
 *   brake-dust puff, opens its door and emits vehicle_parked -> Sim lets its
 *   riders (Game traffic "riders") climb down. The vehicle waits until every
 *   rider is back (rider_back), honks, puffs dark exhaust, waits for a gap,
 *   pulls out and accelerates away. With every bay taken the arrival drives
 *   past honking (no riders). Buses never park (the bays are lorries,
 *   tempos and cars only).
 * - BUS STOP ("Buses drop & go", user decision 2026-10-20): Sim calls
 *   request_bus(riders) from its arrival account; while a bus stands at the
 *   stop the next may already come and wait behind it. The bus joins the -X
 *   lane upstream, indicates, pulls toward the far kerb and stops at
 *   Layout3.BUS_STOP_X with its front door (kerb side) at the east end of
 *   the lot, bobs with a brake-dust puff and emits bus_stopped(visit, door,
 *   riders): Sim lets the riders step off and walks the waiting line aboard
 *   (bus_expect / bus_boarded). It pulls away (bus_departed: honk, exhaust,
 *   indicator) only once its riders are off, everyone expected is aboard,
 *   every rider it dropped has crossed the road (_bus_riders_clear) and
 *   nobody is on the crossing ahead within its band (bus_xing_wait_s at most;
 *   then it gives way at the line), after a polite bus_polite_s. It holds the
 *   door up to bus_late_hold_s for EACH returning rider walking within
 *   bus_late_radius_m of the stop (_late_rider; bus_late_total_s a stop),
 *   takes new passengers for bus_accept_s after the door opens and adds no
 *   courtesy waits after bus_courtesy_s. It never holds the crossing from the
 *   stop. Sharing the stop's stretch of lane with the lorries of a bay whose
 *   manoeuvre crosses it (bay 3): a lorry does not reverse in while a stop
 *   bus is in its corridor, nor pull out while one is moving there or about
 *   to leave (_bus_blocks); otherwise the bus waits behind its manoeuvre or
 *   lane claim like any vehicle, so the two never wait for each other. The
 *   shelter is built here in code (_build_bus_stop). Lane -X through traffic
 *   carries no buses (every bus that comes that way stops).
 * - Ambient villagers strolling the shoulders (the far one detours behind
 *   the bus shelter, Layout3.ambient_far_z; they wait at manoeuvre areas;
 *   core and feel C2.1: the near one runs in front of the door line and
 *   turns back rather than walk through people standing in it), the cow on
 *   the divider, a sleeping dog (if its glb exists) and, C8.3, a sitting dog
 *   that watches passers-by and barks at a drive-past (_update_dog_sit).
 * - Core and feel C6.4 (W2-WORLD): request_bus(riders, "bus_baraat") sends
 *   the decorated baraat bus to the stop; drive_past(n, "baraat") sends it by.
 * Vehicles face +X in their glbs. Puffs and indicator lamps are pooled; the
 * per-frame update allocates nothing.
 */

const SPEED = 3.4;                      // m/s (~1.8 x 1.9 m/s walk, ~3.2 heights/s)
const ACCEL = 2.4;
const BRAKE = 8.0;
const PARK_BRAKE = 1.5;                 // gentle stop past the bay
const PARK_BRAKE_XING = 2.6;            // ... once it holds the crossing (bays 2, 3)
const LANE_GAP = 2.5;                   // min bumper gap when a vehicle enters a lane
const FOLLOW_GAP = 1.6;                 // bumper gap kept behind a stopped vehicle
const FOLLOW_K = 1.2;
const MAX_HALF_LEN = 3.5;               // half the longest vehicle (bus)
const SPAWN_INTERVAL = new Vector2(2.2, 6.0);
const SIGNAL_DIST = 24.0;               // m before its stop point a parker starts indicating
const APPROACH_DIST = 7.0;              // m before its stop point a parker starts braking
const STOP_PAUSE = 0.35;
const REVERSE_TIME = 3.4;
const SETTLE_TIME = 0.75;
const LEAVE_PAUSE = 0.6;
const PULL_TIME = 3.0;
// A vehicle called for a bay joins the -X lane this far upstream of its bay
// (off camera in every gameplay view) instead of at the far end of the
// highway: bays turn over faster (fixer, throughput toward the reference's
// ~18 travellers/min).
const PARK_SPAWN_AHEAD = 18.0;
// After waiting this long for a natural gap, a vehicle pulling out "claims"
// the lane: upstream -X traffic stops short of its bay and lets it out.
const MERGE_YIELD = 1.5;
// A claim that still has not found room after this long is dropped for
// MERGE_YIELD s (through traffic flows on), then made again. A manoeuvre
// never starts into an occupied stretch of lane (no forced merge).
const MERGE_RETRY = 10.0;
// A claim it holds while only people (in its manoeuvre area) keep it in its
// bay is dropped after this long, like MERGE_RETRY (2026-10-22).
const MERGE_PEOPLE_MAX = 3.0;
// A lane vehicle that has stood this long drives on through lane claims
// (it no longer stops for a lorry about to pull out) for CLAIM_IGNORE_S s;
// the lorry waits for it (2026-10-22 r2: standstill tail).
const CLAIM_PATIENCE = 10.0;
const CLAIM_IGNORE_S = 6.0;
// ---- body-extent checks (lorry / bus clipping fix, 2026-10-20)
// Samples along a reverse-in / pull-out curve checked before it starts.
const SWEEP_N = 12;
// Margins (m) of the swept boxes: along the vehicle / across it.
const SWEEP_PAD_L = 0.45;
const SWEEP_PAD_W = 0.3;
// ... against a vehicle standing in a neighbouring bay (the reverse / pull-out
// curves clear a parked lorry next door by >= 0.14 m across, 0.58 m along).
const SWEEP_PAD_BAY = 0.05;
// Pull-out run-out: the box this far past the curve's end (it drives on).
const SWEEP_RUN_OUT = 2.0;
// Per-frame guard during a manoeuvre: the next pose (padded this much) must
// not touch another body, else the curve waits this frame.
const GUARD_PAD = 0.08;
// s between two clearance checks of a vehicle waiting to manoeuvre.
const CHECK_EVERY = 0.15;
// Reverse-ins start from / pull-outs end this far toward the far kerb (the
// curve's corner stays on the lane centre): a lorry's corners then keep
// >= 0.16 m out of the +X lane's vehicles through the whole swing (they
// crossed into it by up to 0.15 m) and still clear a lorry parked next door
// by >= 0.12 m (measured).
const PARK_KERB_SHIFT = 0.4;
const LANE_SETTLE = 0.3;                // m/s a pulled-out vehicle drifts back to the lane centre
const KERB_EASE = 0.6;                  // m/s at most a parker drifts toward the kerb
// Followers keep clear of a parking manoeuvre up to bay x + this.
const BLOCK_MARGIN = 3.3;
// A reversing / pulling-out vehicle blocks the lane while its centre is this close to it.
const LANE_BAND = 2.6;
const MAX_PARK_WAIT = 240.0;            // s: leave even if riders are still out
const IDLE_DWELL = new Vector2(40.0, 75.0); // s a parked vehicle without riders stays
const RIDERS_BACK_PAUSE = 0.6;          // s after the last rider climbed in
// Tutorial pre-parked vehicles wait (riders still aboard) until Sim releases
// the arrival hold, then unload (unload_waiting) - the first normal
// travellers after the transfer come from vehicles already in the lot.
const HELD_DWELL = 100000.0;
const INDICATOR_HZ = 1.6;
const PUFFS = 72;
const DOOR_OPEN = 1.1;                  // rad, if the glb has a "door" node
const EXHAUST_SIZE = 1.35;              // puff size scale (m at strength 1)
// ---- BUS STOP
const BUS_SPAWN_AHEAD = 18.0;           // a called bus joins the -X lane this far upstream of the stop
const BUS_STOP_TOL = 1.5;               // held up this close to the stop point: stop where it is
const BUS_ALL_ABOARD = 0.45;            // s after the last boarder before the honk
const BUS_GO_TIME = 1.6;                // s easing back from the kerb into the lane
const BUS_MAX_STOP = 30.0;              // s of unpaused standing at the stop (failsafe)
const BUS_MAX_STOP_ABS = 90.0;          // s at the stop even while the sim is paused (failsafe)
// bus glb: the front passenger door is on the model's -Z side (the kerb when
// driving -X) at model x 2.95; riders step on / off this far out from it.
const BUS_DOOR_LOCAL = new Vector3(2.95, 0.0, -1.1);
const BUS_DOOR_STEP = 0.3;
const BUS_KERB_SHIFT = 0.15;            // m: a +X lane bus drives this far toward its kerb
// Lorry length used to work out which bays' manoeuvres cross the stop.
const CORRIDOR_LEN = 4.8;
// Fallbacks for traffic "bus_*" in economy_v3.json (stop bus manners):
const BUS_POLITE = 0.6;                 // s pause once the crossing is clear before pulling away
const BUS_LATE_RADIUS = 3.0;            // m: a returning rider this close to the stop is waited for
const BUS_LATE_HOLD = 2.0;              // s at most the door is held for EACH such rider
const BUS_LATE_TOTAL = 5.0;             // s at most the door is held for late riders per stop
// s at most a ready stop bus waits for the crossing ahead to clear before it
// pulls away anyway (it still gives way at the line).
const BUS_XING_WAIT = 2.5;
// s after its door opens a stop bus stops taking new passengers (those
// already expected still board).
const BUS_ACCEPT = 10.0;
// s after its door opens a stop bus stops adding courtesy waits (late riders,
// the crossing ahead): it goes once its own riders are out of its way.
const BUS_COURTESY = 15.0;
// ---- ZEBRA CROSSING: EVERY vehicle gives way (2026-10-22, owner: "people
// crossing the road pass through vehicles"; replaces the buses-only rule of
// QA round 1). See _xing_target / ped_must_wait.
// Crossing footprint for vehicles = Layout3.CROSSING_X +- this (x): a vehicle
// that gives way stops with its nose XING_STOP_GAP short of it.
const XING_MARGIN = 0.5;
const XING_STOP_GAP = 0.15;
// (XING_CX reads Layout3: a static getter on Traffic, see the class.)
// People walk the crossing within Layout3.CROSSING_X +- this (x; walk lines,
// jitter and body): a vehicle body over that strip of road keeps the kerbs.
const XING_PED_X = 0.1;
// Someone on the road this close (z) to a vehicle's lane band (or walking
// toward it) makes it wait.
const XING_Z_MARGIN = 0.45;
const XING_LOOK = 14.0;                 // m ahead a vehicle starts watching the crossing
const XING_SOFT_BRAKE = 3.0;            // m/s^2 a vehicle plans its stop at the line with
// People step off only in front of a vehicle that can still stop at the line
// braking XING_PED_BRAKE after XING_REACT s, with XING_COMMIT_PAD m to spare
// (_commit_dist). Closer than that a vehicle "goes" (Car.xing_go): it no
// longer stops for someone walking up to the kerb, who waits for it.
const XING_PED_BRAKE = 3.0;
const XING_REACT = 0.25;
const XING_COMMIT_PAD = 0.3;
// s to spare between a vehicle that will not stop leaving the walk strip and
// someone stepping off reaching its lane band (and the other way round), and
// m around its body (beyond PED_BODY_R) those times are taken at.
const XING_SAFE_T = 0.25;
const XING_GAP_PAD = 0.1;
// s someone stands at a kerb before every vehicle that can still stop does
// so for him (until then he takes a gap).
const XING_PED_PATIENCE = 4.0;
// ... someone on his way in (off a bus - it waits until its riders are out
// of its way - or a lorry): the far lane stops for him sooner.
const XING_PED_PATIENCE_IN = 0.8;
// VEHICLES' TURN (no deadlock): a vehicle held at the line (nose within
// XING_HOLD_DIST) by people this long gives the crossing to the traffic:
// nobody new steps off (those on the road walk on across), the vehicles
// drive through for XING_VEH_MIN..XING_VEH_MAX s (until no vehicle within
// XING_QUEUE_D of the line is still waiting), then people get it back for at
// least XING_PED_MIN s before the next vehicles' turn.
const XING_HOLD_DIST = 1.5;
const XING_MAX_HOLD = 3.0;
// ... for the +X lane (no lot / bus stop traffic queues there): people get
// longer before its vehicles take a turn.
const XING_MAX_HOLD_NEAR = 6.0;
const XING_VEH_MIN = 2.0;
const XING_VEH_MAX = 7.0;
const XING_PED_MIN = 3.0;
const XING_QUEUE_D = 8.0;
// People: radius for the crossing bands, look-ahead of a step. Nobody ever
// stops ON the road: a closed crossing keeps people at the kerbs (the far
// one is Layout3.FAR_KERB_Z, clear of every bay's manoeuvre), those already
// on the road walk on across.
const PED_R = 0.25;
const PED_LOOK = 0.4;
// Someone at the kerb walking toward the road within this distance of it is
// "about to step on": a vehicle that has not committed yet waits for him.
const PED_KERB_LOOK = 0.9;
// Body radius of a person against vehicle bodies / manoeuvre areas.
const PED_BODY_R = 0.2;
// The crossing's walk strip on the road (x): people's walk lines, jitter and
// body. A lane vehicle never comes to rest with its body over it (_would_trap).
// (XING_STRIP reads Layout3: a static getter on Traffic, see the class.)
// MANOEUVRE AREAS (reverse-ins, pull-outs across the far shoulder, the lot
// front and, for bays 2 and 3, the crossing): a manoeuvre starts only when
// its whole swept path (padded PED_BODY_R + ZONE_PAD) is empty of people;
// while it runs - and while one waits for its area to empty: the CLAIM, one
// at a time, at most ZONE_CLAIM_MAX s (ZONE_CLAIM_STOP for a parker standing
// at its reverse point: it blocks the lane anyway), then ZONE_CLAIM_GAP s
// off; and from the line on for a parker of bay 2 / 3 that drove onto the
// crossing (zone_commit) - people keep out of the area (they wait at its
// edge), those inside walk on out. The area only shrinks as the manoeuvre
// goes, so nobody is ever caught in it.
const ZONE_PAD = 0.25;
const ZONE_N = 36;
const ZONE_CLAIM_MAX = 5.0;
const ZONE_CLAIM_STOP = 6.0;
const ZONE_CLAIM_GAP = 3.0;
// STALL BREAKER (4 Dec 2026). Every standstill found that day was a ring of
// waits: a bay 3 lorry stopped on the crossing for people who stood on the
// road waiting for that lorry; a car pulling out held by people at its own
// area's edge; a lorry stopped to reverse in for people in its area while the
// lorry it blocked waited to pull out. The road then jammed, the bus never
// reached the stop and the dhaba got no travellers until a relaunch. Long
// frames (a slow phone, a hidden tab) made them far more likely. A vehicle
// manoeuvring (STOP / WAIT_MERGE / REVERSE / PULL_OUT) that has not moved for
// STALL_PEOPLE_S s lets go of its area (people at its edge walk on) and stops
// waiting for people's areas and the crossing (it still never drives into
// someone: the per-pose guard stays); after STALL_FORCE_S s it goes whatever
// is in the way (one vehicle at a time), to the end of that manoeuvre.
// Normal play stays below both: in 9 game hours at 60 fps (headless, 4 Dec)
// the longest bay wait was 64 s; real standstills ran for thousands of s
// (old code jammed at 10 fps in 2 of 2 runs, at 15 fps in 1 of 2).
const STALL_PEOPLE_S = 90.0;
const STALL_FORCE_S = 150.0;
// LONG FRAMES (5 Dec 2026): a frame longer than this is driven as several
// equal steps. Lane vehicles follow each other by speed and gap; one step of
// ~2 s (debug --speed=8 in a throttled tab, or a long hitch on a phone) let a
// follower drive 6+ m before it saw the gap close, and road vehicles drove
// into each other. At 0.25 s (4 fps) the gaps hold (headless runs, 4 Dec).
const MAX_STEP = 0.25;
const OUT_PEOPLE = 96;                  // people tracked outside the dhaba per frame
// Someone caught in a manoeuvre area that is on walks on out of it this
// much faster (villagers: they stroll; Traveller.AREA_HURRY).
const AREA_HURRY_VILLAGER = 1.6;

// Vehicle kinds (index = kind).
const K_TRUCK = 0;
const K_BUS = 1;
const K_AUTO = 2;
const K_CAR = 3;
const K_BIKE = 4;
const K_TRACTOR = 5;
const K_MODELS = [
  ['truck', 'truck_green'], ['bus'], ['auto'],
  ['car', 'car_red', 'car_blue', 'car_taxi'], ['bike'], ['tractor'],
];
const K_WEIGHT = [3.0, 1.2, 2.2, 3.0, 1.6, 0.6];
const K_SIZE = [
  new Vector3(4.4, 2.5, 1.8), new Vector3(6.5, 2.7, 2.2), new Vector3(1.8, 1.4, 1.1),
  new Vector3(2.4, 1.1, 1.2), new Vector3(1.4, 0.9, 0.5), new Vector3(3.2, 1.8, 1.6),
];
const K_COLOR = [
  new Color(0.95, 0.55, 0.15), new Color(0.2, 0.55, 0.85), new Color(0.15, 0.6, 0.3),
  new Color(0.85, 0.2, 0.2), new Color(0.2, 0.2, 0.25), new Color(0.75, 0.15, 0.12),
];
const THROUGH_KINDS = [K_TRUCK, K_BUS, K_AUTO, K_CAR, K_BIKE, K_TRACTOR];
const MODEL_KIND = {
  truck: K_TRUCK, truck_green: K_TRUCK, bus: K_BUS, auto: K_AUTO,
  car: K_CAR, car_red: K_CAR, car_blue: K_CAR, car_taxi: K_CAR,
  bike: K_BIKE, tractor: K_TRACTOR,
};
// Fallbacks when economy_v3.json has no "vehicle_mix" / "riders".
const PARK_MIX_DEFAULT = { truck: 0.33, truck_green: 0.24, bus: 0.15, auto: 0.12, car: 0.16 };
const DEFAULT_RIDERS = [new Vector2i(2, 3), new Vector2i(3, 6), new Vector2i(1, 3), new Vector2i(2, 4), new Vector2i(1, 1), new Vector2i(1, 2)];

const WALKERS = 3;
const WALKER_MODELS = [
  ['villager_a', 'trav_family_m', 'customer_a'],
  ['villager_b', 'trav_family_f', 'customer_b'],
  ['villager_c', 'trav_student', 'customer_d'],
];
const WALKER_SPEED_K = 1.4;             // x height per second (a stroll)
const WALKER_RESPAWN = new Vector2(3.0, 10.0);
// Core and feel C2.1 (W2-WORLD, lead decision 7): a near-line villager
// never walks through the door line. When a traveller standing in it is
// within WALKER_LINE_LOOK m ahead of him and WALKER_LINE_CLEAR m of his line
// (the sidewalk slots 3-6 at z 9.85, 0.27 m from the line at z 10.12), he
// stands WALKER_TURN_PAUSE s, then turns back. The turn-back draws no rng;
// vehicles and the seats-beat fill (villager_beside) still give way to
// villagers.
// W2-FIX-world: the line is where its travellers stand and the slots they
// walk to (_door_line_points). A villager with any of it within
// WALKER_LINE_NEAR m along x (bodies touch below ~0.31 m at the 0.27 m gap)
// walks off at once out past the line's nearer end, hurrying
// (AREA_HURRY_VILLAGER), and heeds the line again once WALKER_LINE_LOOK m
// clear of it: a joiner never steps into a slot beside him.
const WALKER_LINE_LOOK = 0.75;
const WALKER_LINE_CLEAR = 0.45;
const WALKER_LINE_NEAR = 0.45;
const WALKER_FLEE_REACH = 3.0;       // (the door line is 2.15 m long; Lohri's bonfire is another stretch)
const WALKER_TURN_PAUSE = 1.2;
const WALKER_LINE_RECHECK = 0.5;
// W3-FIX-look: the far line's east end (AMBIENT_WALK_X.y, AMBIENT_FAR_BACK_Z)
// stands beside the hoarding, in the signboard fly's frame
// (Layout3.hoarding_view()). While that end is on screen or within
// WALKER_END_MARGIN px of it, no far villager appears or vanishes there: one
// who would start there walking west starts at the line's west end instead
// (no other rng draw), and one who reaches it stands WALKER_TURN_PAUSE s and
// strolls back west. Villagers draw only from _walker_rng, never rng.
// Vehicles still give way to them (_zone_people_clear, and _people_in_way
// while reversing or pulling out), so while that end is on screen the
// walk-backs can shift lot traffic timings slightly (lead decision 11).
const WALKER_END_MARGIN = 40.0;
// C8.3 sitting dog (W2-WORLD): its head turns toward the nearest person
// within DOG_LOOK_R m (at most DOG_LOOK_MAX rad off its facing), its tail
// wags; it barks (dog_bark) at a vehicle that drives past for want of seats
// as it reaches the gate (W4-FIX-world), at most once every DOG_BARK_GAP s.
const DOG_LOOK_R = 3.0;
const DOG_LOOK_MAX = 0.9;
const DOG_BARK_GAP = 45.0;

const Ph = Object.freeze({
  DRIVE: 0, APPROACH: 1, STOP: 2, REVERSE: 3, SETTLE: 4, PARKED: 5, LEAVING: 6, WAIT_MERGE: 7, PULL_OUT: 8,
  BUS_APPROACH: 9, BUS_STOP: 10, BUS_GO: 11,
});

// Story hold window (declared with the story fields in the .gd).
const STORY_HOLD_X = new Vector2(-9.5, 4.5);
const STORY_ROAD_Z = new Vector2(10.6, 16.2);
const PASS_SEED_OFFSET = 7919;
// Horns (declared with the horn section in the .gd).
const HORN_GAP = 13.0;
const HORN_OF_KIND = new Map([[K_TRUCK, 'horn_truck'], [K_BUS, 'horn_truck'], [K_AUTO, 'horn_auto'], [K_BIKE, 'bike']]);
const HONK_EVERY = 4;

/** Inner class Car of traffic.gd. */
export class Car {
  root = null;       // positioned + yawed (centre of the vehicle)
  body = null;       // the model (suspension bob)
  body_base = Vector3.ZERO;
  ind_f = null;
  ind_r = null;
  door = null;
  door_rest = 0.0;
  door_w = 0.0;
  door_t = 0.0;
  model = '';
  kind = 0;
  length = 4.4;
  width = 1.8;
  height = 2.0;
  lane = 0;             // 0: +X (z 12.0), 1: -X (z 14.5)
  phase = 0;
  speed = 3.4;
  slot = -1;            // parking bay, -1 = through traffic
  visit = 0;
  out = 0;              // riders currently away
  riders_total = 0;
  parked_t = 0.0;
  dwell = 40.0;
  t = 0.0;
  stop_x = 0.0;
  p0 = Vector3.ZERO;
  p1 = Vector3.ZERO;
  p2 = Vector3.ZERO;
  prev = Vector3.ZERO;
  signal_on = false;
  honk_x = INF;
  pass_cue = '';     // C2.7: a drive_past() vehicle's kind until it reaches the gate ("" = none)
  pass_n = 0;           // ... and its riders (pass_at_gate)
  puff_t = 0.0;
  merge_t = 0.0;
  unloaded = false;    // riders of this visit already climbed down
  t_reserved = 0.0;   // (stats) when the bay was taken
  t_parked = 0.0;     // (stats) when it stopped in the bay
  // ---- BUS STOP run (stop_bus: on its way to / standing at the stop)
  stop_bus = false;
  bus_tag = '';      // C6.4: the model Sim asked for ("bus_baraat"), "" = a plain bus
  bus_riders = 0;       // riders who will step off at the stop
  alight_s = 0.0;     // s from door open until its riders are off
  open_t = -1.0;      // c.t when the door opened (-1 = not yet)
  late_t = 0.0;       // s the door was held for late riders (this stop)
  late_id = 0;          // instance id of the rider it holds the door for now
  late_each = 0.0;    // s held for him
  xbusy_t = 0.0;      // s ready to leave the stop but the crossing ahead was busy (capped: bus_xing_wait_s)
  closing = false;     // door closing: takes nobody new, goes once the crossing ahead is clear
  window_closed = false;   // bus_accept_s passed: only a rider it holds the door for still gets on
  late_holding = false;    // holding the door for a late rider right now
  // ---- the zebra crossing (every vehicle)
  xing_go = false;     // drives through now (too close to stop softly / on it): people wait for it
  xing_wait = 0.0;    // s waiting at the line (people / room beyond; -> vehicles' turn)
  xing_ped = false;    // ... held there by people right now
  still_t = 0.0;      // s standing in the lane (DRIVE / APPROACH / BUS_APPROACH / BUS_GO)
  impatient_t = 0.0;  // s it still drives on through lane claims (CLAIM_PATIENCE)
  // ---- its manoeuvre area (reverse-in / pull-out swept path, people keep out)
  zone = [];  // poses (x, z, cos yaw, -sin yaw) of the swept path
  zone_n = 0;
  zone_k0 = 0;          // first pose still ahead (the manoeuvre under way)
  zone_on = false;     // people keep out (under way, or claimed to empty it)
  zone_xing = false;   // the area covers the crossing's walk strip
  zone_xk = new Vector2i(-1, -1);   // first / last pose on the walk strip
  zone_xz = Vector2.ZERO;        // z range those poses cover
  zone_box = new Rect2(); // padded bounds (x, z)
  zone_t = 0.0;       // s claimed before the manoeuvre started (held: s standing still)
  zone_commit = false; // a parker of bay 2 / 3 holds its area from the line until it reverses in
  zone_cool = 0.0;    // s until it may claim again (claim timed out)
  park_xing = false;   // a parker whose reverse-in uses the crossing (bays 2, 3)
  wait_people_t = 0.0;  // s it held the lane, ready to pull out, waiting for people
  xroom = true;        // _xing_room, worked out once a frame when asked (_xing_closed_for)
  xroom_f = -1;         // ... the frame it was
  claim_chk = 0.0;    // s until a parker on its way re-checks its area (pre-claim)
  // ---- manoeuvres
  guard_t = 0.0;      // s the curve waited for another body (this manoeuvre)
  wait_total = 0.0;   // (debug) s waiting in its bay to pull out (all retries)
  t_still = 0.0;      // (debug) s standing still outside a bay / the stop
  // ---- stall breaker (STALL_PEOPLE_S / STALL_FORCE_S)
  stall_t = 0.0;      // s manoeuvring without moving
  stall_pos = Vector3.ZERO.copy();   // where it stood last frame
  stall_go = false;    // forced: ignores every block to the end of this manoeuvre
  why = '';          // (debug) what the last manoeuvre check waited for
  // ---- day / night: head- and tail-light glows + beam (NightGlow, one mesh)
  lights = null;
}

/** Inner class Puff of traffic.gd. */
export class Puff {
  mi = null;
  mat = null;
  vel = Vector3.ZERO;
  life = 1.0;
  t = 0.0;
  s0 = 0.2;
  s1 = 0.6;
  a0 = 0.6;
  col = Color.WHITE;
  active = false;
}

/** Inner class Walker of traffic.gd. */
export class Walker {
  node = null;
  rig = null;
  dir = 1.0;
  speed = 1.4;
  wait = 0.0;
  active = false;
  far = false;         // on the far shoulder line (detours behind the bus shelter)
  base_z = 10.12;     // his line (z)
  halted = false;      // standing at the edge of a manoeuvre area / by a vehicle
  turn_t = 0.0;       // s left standing before he turns back from the door line (C2.1)
  flee = false;        // walking off the door line (W2-FIX-world): no door-line stop
}

export class Traffic extends Node3D {
  static SPEED = SPEED;
  static ACCEL = ACCEL;
  static BRAKE = BRAKE;
  static PARK_BRAKE = PARK_BRAKE;
  static PARK_BRAKE_XING = PARK_BRAKE_XING;
  static LANE_GAP = LANE_GAP;
  static FOLLOW_GAP = FOLLOW_GAP;
  static FOLLOW_K = FOLLOW_K;
  static MAX_HALF_LEN = MAX_HALF_LEN;
  static SPAWN_INTERVAL = SPAWN_INTERVAL;
  static SIGNAL_DIST = SIGNAL_DIST;
  static APPROACH_DIST = APPROACH_DIST;
  static STOP_PAUSE = STOP_PAUSE;
  static REVERSE_TIME = REVERSE_TIME;
  static SETTLE_TIME = SETTLE_TIME;
  static LEAVE_PAUSE = LEAVE_PAUSE;
  static PULL_TIME = PULL_TIME;
  static PARK_SPAWN_AHEAD = PARK_SPAWN_AHEAD;
  static MERGE_YIELD = MERGE_YIELD;
  static MERGE_RETRY = MERGE_RETRY;
  static MERGE_PEOPLE_MAX = MERGE_PEOPLE_MAX;
  static CLAIM_PATIENCE = CLAIM_PATIENCE;
  static CLAIM_IGNORE_S = CLAIM_IGNORE_S;
  static SWEEP_N = SWEEP_N;
  static SWEEP_PAD_L = SWEEP_PAD_L;
  static SWEEP_PAD_W = SWEEP_PAD_W;
  static SWEEP_PAD_BAY = SWEEP_PAD_BAY;
  static SWEEP_RUN_OUT = SWEEP_RUN_OUT;
  static GUARD_PAD = GUARD_PAD;
  static CHECK_EVERY = CHECK_EVERY;
  static PARK_KERB_SHIFT = PARK_KERB_SHIFT;
  static LANE_SETTLE = LANE_SETTLE;
  static KERB_EASE = KERB_EASE;
  static BLOCK_MARGIN = BLOCK_MARGIN;
  static LANE_BAND = LANE_BAND;
  static MAX_PARK_WAIT = MAX_PARK_WAIT;
  static IDLE_DWELL = IDLE_DWELL;
  static RIDERS_BACK_PAUSE = RIDERS_BACK_PAUSE;
  static HELD_DWELL = HELD_DWELL;
  static INDICATOR_HZ = INDICATOR_HZ;
  static PUFFS = PUFFS;
  static DOOR_OPEN = DOOR_OPEN;
  static EXHAUST_SIZE = EXHAUST_SIZE;
  static BUS_SPAWN_AHEAD = BUS_SPAWN_AHEAD;
  static BUS_STOP_TOL = BUS_STOP_TOL;
  static BUS_ALL_ABOARD = BUS_ALL_ABOARD;
  static BUS_GO_TIME = BUS_GO_TIME;
  static BUS_MAX_STOP = BUS_MAX_STOP;
  static BUS_MAX_STOP_ABS = BUS_MAX_STOP_ABS;
  static BUS_DOOR_LOCAL = BUS_DOOR_LOCAL;
  static BUS_DOOR_STEP = BUS_DOOR_STEP;
  static BUS_KERB_SHIFT = BUS_KERB_SHIFT;
  static CORRIDOR_LEN = CORRIDOR_LEN;
  static BUS_POLITE = BUS_POLITE;
  static BUS_LATE_RADIUS = BUS_LATE_RADIUS;
  static BUS_LATE_HOLD = BUS_LATE_HOLD;
  static BUS_LATE_TOTAL = BUS_LATE_TOTAL;
  static BUS_XING_WAIT = BUS_XING_WAIT;
  static BUS_ACCEPT = BUS_ACCEPT;
  static BUS_COURTESY = BUS_COURTESY;
  static XING_MARGIN = XING_MARGIN;
  static XING_STOP_GAP = XING_STOP_GAP;
  /** (x) centre of the crossing: const XING_CX := (Layout3.CROSSING_X.x + Layout3.CROSSING_X.y) * 0.5 */
  static get XING_CX() { return (Layout3.CROSSING_X.x + Layout3.CROSSING_X.y) * 0.5; }
  static XING_PED_X = XING_PED_X;
  static XING_Z_MARGIN = XING_Z_MARGIN;
  static XING_LOOK = XING_LOOK;
  static XING_SOFT_BRAKE = XING_SOFT_BRAKE;
  static XING_PED_BRAKE = XING_PED_BRAKE;
  static XING_REACT = XING_REACT;
  static XING_COMMIT_PAD = XING_COMMIT_PAD;
  static XING_SAFE_T = XING_SAFE_T;
  static XING_GAP_PAD = XING_GAP_PAD;
  static XING_PED_PATIENCE = XING_PED_PATIENCE;
  static XING_PED_PATIENCE_IN = XING_PED_PATIENCE_IN;
  static XING_HOLD_DIST = XING_HOLD_DIST;
  static XING_MAX_HOLD = XING_MAX_HOLD;
  static XING_MAX_HOLD_NEAR = XING_MAX_HOLD_NEAR;
  static XING_VEH_MIN = XING_VEH_MIN;
  static XING_VEH_MAX = XING_VEH_MAX;
  static XING_PED_MIN = XING_PED_MIN;
  static XING_QUEUE_D = XING_QUEUE_D;
  static PED_R = PED_R;
  static PED_LOOK = PED_LOOK;
  static PED_KERB_LOOK = PED_KERB_LOOK;
  static PED_BODY_R = PED_BODY_R;
  /** The crossing's walk strip on the road (x): const XING_STRIP := Vector2(Layout3.CROSSING_X.x -
   *  XING_PED_X - PED_BODY_R, Layout3.CROSSING_X.y + XING_PED_X + PED_BODY_R) */
  static get XING_STRIP() {
    return new Vector2(Layout3.CROSSING_X.x - XING_PED_X - PED_BODY_R, Layout3.CROSSING_X.y + XING_PED_X + PED_BODY_R);
  }
  static ZONE_PAD = ZONE_PAD;
  static ZONE_N = ZONE_N;
  static ZONE_CLAIM_MAX = ZONE_CLAIM_MAX;
  static ZONE_CLAIM_STOP = ZONE_CLAIM_STOP;
  static ZONE_CLAIM_GAP = ZONE_CLAIM_GAP;
  static OUT_PEOPLE = OUT_PEOPLE;
  static AREA_HURRY_VILLAGER = AREA_HURRY_VILLAGER;
  static K_TRUCK = K_TRUCK;
  static K_BUS = K_BUS;
  static K_AUTO = K_AUTO;
  static K_CAR = K_CAR;
  static K_BIKE = K_BIKE;
  static K_TRACTOR = K_TRACTOR;
  static K_MODELS = K_MODELS;
  static K_WEIGHT = K_WEIGHT;
  static K_SIZE = K_SIZE;
  static K_COLOR = K_COLOR;
  static THROUGH_KINDS = THROUGH_KINDS;
  static MODEL_KIND = MODEL_KIND;
  static PARK_MIX_DEFAULT = PARK_MIX_DEFAULT;
  static DEFAULT_RIDERS = DEFAULT_RIDERS;
  static WALKERS = WALKERS;
  static WALKER_MODELS = WALKER_MODELS;
  static WALKER_SPEED_K = WALKER_SPEED_K;
  static WALKER_RESPAWN = WALKER_RESPAWN;
  static WALKER_LINE_LOOK = WALKER_LINE_LOOK;
  static WALKER_LINE_CLEAR = WALKER_LINE_CLEAR;
  static WALKER_LINE_NEAR = WALKER_LINE_NEAR;
  static WALKER_TURN_PAUSE = WALKER_TURN_PAUSE;
  static WALKER_LINE_RECHECK = WALKER_LINE_RECHECK;
  static WALKER_END_MARGIN = WALKER_END_MARGIN;
  static DOG_LOOK_R = DOG_LOOK_R;
  static DOG_LOOK_MAX = DOG_LOOK_MAX;
  static DOG_BARK_GAP = DOG_BARK_GAP;

  static Ph = Ph;
  static Car = Car;
  static Puff = Puff;
  static Walker = Walker;

  _active = [];                 // of Car
  /** Story (owner, 9 Nov: the father's car was hidden behind buses): while
   *  FatherVisits plays, the road in front of his car is kept clear. The +X
   *  lane spawns nothing (his car drives in on it), the -X lane holds at
   *  STORY_HOLD_X.y, no lorry is called for a bay, a parked vehicle in a bay
   *  inside the window waits to leave and drive-pasts are skipped.
   *  story_view_clear() says when the vehicles already there have driven off. */
  story_hold = false;
  static STORY_HOLD_X = STORY_HOLD_X;
  static STORY_ROAD_Z = STORY_ROAD_Z;
  _free = {};              // model id -> Array of Car
  _dims = {};              // model id -> PackedFloat32Array [len, width, height, cx, cz]
  _kind_models = [];            // kind -> Array of existing model ids
  _through_kinds = [];
  _through_kinds_west = [];     // -X lane: no buses (every bus there stops)
  _bus_car = null;                // the bus on its BUS STOP run (at the stop, or the next to get there)
  _bus_next = null;               // a second stop bus waiting behind the stopped one
  _bay_hits_stop = [];          // per bay: its manoeuvre crosses the stop's stretch of lane
  _bus_stops = 0;                 // (stats) buses that stopped
  _bus_dwell_sum = 0.0;         // (stats) s standing at the stop
  _bus_held_sum = 0.0;          // (stats) s standing still on the way to the stop
  _bus_hold_t = 0.0;
  _bus_trip_avg = 0.0;          // running mean s from request_bus() to the door opening
  _lane_timer = [0.5, 1.6];
  _lane_last = [null, null];    // last Car that entered each lane
  _slots = [];                  // per bay: Car or null (reserved, arriving, parked, leaving)
  _visit_seq = 0;
  _park_models = [];
  _park_weights = [];
  /** Day / night (DayNight.set_night): the day odds above / K_WEIGHT are kept
   *  here and blended toward the "daynight.night_mix" ones by `night`; at
   *  night 0 they are the day values exactly (the tutorial is unchanged). */
  _park_w_day = [];
  _park_w_night = [];
  _kind_w = [];
  _kind_night_mult = [];
  _night = 0.0;
  _lights_on = false;
  _light_mat = null;
  _light_meshes = {};      // model id -> ArrayMesh
  _all_cars = [];               // every Car ever built (active + pooled)
  _beam_m = 4.5;
  /** (stats) vehicles by day / night band: band -> {key: count}, see mix_line(). */
  mix_band = 'day';
  mix_counts = {};
  _riders = {};            // model id -> Vector2i(min, max)
  _puffs = [];                  // of Puff
  _puff_i = 0;
  _puff_quad = null;
  _ind_mesh = null;
  _ind_mat = null;
  _walkers = [];                // of Walker
  _cow = null;
  _cow_tail = null;
  _cow_head = null;
  _cow_tail_rest = Vector3.ZERO;
  _cow_head_rest = Vector3.ZERO;
  _cow_flick_in = 2.0;
  _cow_flick_t = -1.0;
  _dog = null;
  /** C8.3: the sitting dog and its head / tail (dog_sit glb), its head's yaw
   *  offset now, the rest poses and the last bark (Traffic._t). */
  _dog_sit = null;
  _dog_sit_head = null;
  _dog_sit_tail = null;
  _dog_sit_head_rest = Vector3.ZERO;
  _dog_sit_tail_rest = Vector3.ZERO;
  _dog_look = 0.0;
  _bark_t = -1000.0;
  _t = 0.0;
  _passes = 0;
  /** Stats (debug_bays): finished bay visits, summed bay time / parked time / riders. */
  _visits = 0;
  _occ_sum = 0.0;
  _park_sum = 0.0;
  _rider_sum = 0;
  /** Sim.travellers (same array): vehicles give way to them on the crossing,
   *  manoeuvres keep clear of them and the stop bus waits until its own riders
   *  are out of its way. */
  peds = [];
  /** Everyone outside the dhaba this frame (_collect_people): position, walking
   *  direction (unit, zero when not walking; set for those on the crossing list
   *  only), standing (1 = waiting at a kerb / a manoeuvre's edge, 3 = ...
   *  XING_PED_PATIENCE s and more, 2 = frozen: sim paused), the Traveller (null:
   *  villager), walking speed (m/s). */
  _pp = [];
  _pd = [];
  _pw = [];
  _pt = [];
  _ps = [];
  _pn = 0;
  /** ... of them, those by / on the road (indices; what lane vehicles can meet)
   *  and those at / on the crossing (what its rules look at). */
  _ri = [];
  _rn = 0;
  _xi = [];
  _xn = 0;
  /** Per active vehicle (same order as _active), refreshed once the vehicles
   *  have moved this frame (_refresh_boxes): the x / z bounds where a person's
   *  step could meet its body or its manoeuvre area (4 floats per vehicle). */
  _boxes = [];
  _boxes_n = 0;
  _xing_open = true;             // the crossing is not shut to people this frame (_xing_shut)
  _xing_veh = false;             // vehicles' turn: nobody steps off
  _xing_phase_t = 0.0;          // s into the current turn (vehicles' / people's)
  _zone_claim = null;             // the one manoeuvre claiming its area before it starts
  _frame = 0;                     // frames processed (per-frame memos)
  _zones_on = [];               // vehicles whose manoeuvre area is on (_refresh_boxes; in_area_on)
  _sw_a = [];       // swept poses (x, z, yaw) of the manoeuvre being checked
  _sw_b = [];       // ... of another manoeuvre
  _zone_buf = [];   // poses of a manoeuvre area being filled (ZONE_N steps)
  /** (stats) merge claims dropped and retried, guard waits, longest guard wait.
   *  Bay the last successful request_arrival() reserved. */
  last_request_bay = -1;
  merge_retries = 0;
  /** Stall breaker (debug / stats): areas let go, forced manoeuvres, the
   *  longest stall and the last forced one. */
  stall_breaks = 0;
  stall_forces = 0;
  stall_max = 0.0;
  stall_desc = '';
  _stall_forcing = null;
  guard_waits = 0;
  guard_max = 0.0;
  /** Pacing randomness (which bay, vehicle, riders, dwell, lane gaps). Seeded
   *  with Sim.TUTORIAL_SEED while the tutorial runs so its timings repeat;
   *  random afterwards. (Puffs and the cow use the global RNG.) */
  rng = new RandomNumberGenerator();
  /** The ambient villagers' own RNG (line, side, start x, respawn wait), seeded
   *  like `rng` but apart from it: since 2026-10-22 villagers make manoeuvres
   *  wait (manoeuvre areas), so with the global RNG a --seed run no longer
   *  repeated (QA); a stream of their own keeps `rng`'s draws as they were. */
  _walker_rng = new RandomNumberGenerator();
  /** C2.1 (core-and-feel W1-WORLDA): the vehicle a drive_past() sends by (its
   *  model pick) draws from its own stream, seeded from rng's seed + 7919, so
   *  a drive-past never shifts rng's draws (the tutorial's timings). */
  _pass_rng = new RandomNumberGenerator();
  static PASS_SEED_OFFSET = PASS_SEED_OFFSET;
  /** Kind of the last drive_past() vehicle: "lorry" | "car" | "auto" | "bus" |
   *  "baraat" ("" before the first). */
  last_pass_kind = '';
  /** (stats) drive_past() vehicles sent. */
  drive_pasts = 0;

  constructor() {
    super();
    this.add_signals(
      'vehicle_parked',   // (slot, visit, model_id, riders)
      'vehicle_left',     // (slot, visit)
      'drove_past',       // (model_id)
      // C2.7 (W4-FIX-world): a drive_past() vehicle reached the gate it does not
      // stop at (Layout3.DOOR.x, where it honks): `kind` as last_pass_kind was
      // when it was sent, `riders` as Sim gave drive_past(). Sim flashes its cue.
      'pass_at_gate',     // (kind, riders)
      // A bus stopped at the BUS STOP and opened its door at `door` (riders step
      // off there, boarders climb in there).
      'bus_stopped',      // (visit, door, riders)
      // The bus of `visit` closed its door and pulls away.
      'bus_departed');    // (visit)
  }

  _ready() {
    if (Sim.debug_seed >= 0) {
      this.rng.seed = Sim.TUTORIAL_SEED + 7 + 101 * Sim.debug_seed;
      this._walker_rng.seed = Sim.TUTORIAL_SEED + 11 + 101 * Sim.debug_seed;
    } else if (Game.is_tutorial_done()) {
      this.rng.randomize();
      this._walker_rng.randomize();
    } else {
      this.rng.seed = Sim.TUTORIAL_SEED + 7;
      this._walker_rng.seed = Sim.TUTORIAL_SEED + 11;
    }
    this._pass_rng.seed = this.rng.seed + PASS_SEED_OFFSET;
    this._pp.resize(OUT_PEOPLE);
    this._pd.resize(OUT_PEOPLE);
    this._pw.resize(OUT_PEOPLE);
    this._pt.resize(OUT_PEOPLE);
    this._ps.resize(OUT_PEOPLE);
    this._ri.resize(OUT_PEOPLE);
    this._xi.resize(OUT_PEOPLE);
    this._sw_a.resize((SWEEP_N + 2) * 3);
    this._sw_b.resize((SWEEP_N + 2) * 3);
    this._zone_buf.resize((ZONE_N + 2) * 3);
    for (let k = 0; k < K_MODELS.size(); k++) {
      const ok = [];
      for (const v of K_MODELS[k]) {
        const mid = str(v);
        if (CharacterRig.model_exists(mid)) ok.append(mid);
      }
      this._kind_models.append(ok);
    }
    for (const v of THROUGH_KINDS) {
      const k = int(v);
      // The tractor has no fallback-worthy look: only use it when its glb exists.
      if (k === K_TRACTOR && this._kind_models[k].is_empty()) continue;
      this._through_kinds.append(k);
      if (k !== K_BUS) this._through_kinds_west.append(k);
    }
    this._load_park_mix();
    // Bays in play: Game.parking_bays() (4 at this stage), at most the Layout3 bays.
    this._slots.resize(clampi(Game.parking_bays(), 1, Layout3.bay_count()));
    this._slots.fill(null);
    this._bay_hits_stop.resize(this._slots.size());
    const bus_half = K_SIZE[K_BUS].x * 0.5 + 0.3;
    for (let b = 0; b < this._slots.size(); b++) {
      const r = this._bay_corridor(b, CORRIDOR_LEN);
      this._bay_hits_stop[b] = r.y > Layout3.BUS_STOP_X - bus_half && r.x < Layout3.BUS_STOP_X + bus_half;
    }
    this._make_shared();
    this._build_bus_stop();
    this._prefill_lane(0);
    this._prefill_lane(1);
    this._prepark_initial();
    this._spawn_cow();
    this._spawn_dog();
    for (let i = 0; i < WALKERS; i++) this._add_walker(i);
  }

  // ================================================================ parking API (Sim)
  /** A vehicle should arrive now (Sim calls this at the traveller arrival rate).
   *  A free bay: a parker is dispatched down the -X lane (bay reserved now) ->
   *  true. All bays taken: a lorry drives past honking -> false. */
  request_arrival() {
    if (this.story_hold) return false;
    const free = [];
    for (let i = 0; i < this._slots.size(); i++) {
      if (this._slots[i] == null) free.append(i);
    }
    if (free.is_empty()) {
      this._dispatch_pass();
      return false;
    }
    const bay = free[this.rng.randi() % free.size()];
    this.last_request_bay = bay;
    const mid = this._pick_park_model();
    const kind = int(dget(MODEL_KIND, mid, K_TRUCK));
    this._mix_count(kind === K_TRUCK ? 'park_lorry' : 'park_other');
    const c = this._get_car(kind, mid);
    c.slot = bay;
    c.stop_x = Layout3.bay_x(bay) - Layout3.PARK_REVERSE_DX;
    this._place(c, 1, this._parker_entry_x(bay, c.length));
    // Does its reverse-in (stop point + curve) cross the crossing's walk strip?
    this._zone_fill(c, new Vector3(c.stop_x, 0.0, Layout3.LANE_WEST_Z + PARK_KERB_SHIFT),
      new Vector3(Layout3.bay_x(bay), 0.0, Layout3.LANE_WEST_Z), Layout3.bay_center(bay, c.length), true);
    c.park_xing = c.zone_xing;
    c.t_reserved = this._t;
    this._slots[bay] = c;
    this._active.append(c);
    this._lane_last[1] = c;
    return true;
  }

  /** Parked vehicles whose riders are still aboard (the tutorial's pre-parked
   *  bus / car / lorry) let them climb down now (vehicle_parked again). Sim
   *  calls this when it releases the arrival hold. Returns the vehicles unloaded. */
  unload_waiting() {
    let n = 0;
    for (const v of this._slots) {
      const c = v;
      if (c == null || c.phase !== Ph.PARKED || c.unloaded) continue;
      c.unloaded = true;
      c.dwell = this.rng.randf_range(IDLE_DWELL.x, IDLE_DWELL.y);
      c.parked_t = 0.0;
      n += 1;
      this.vehicle_parked.emit(c.slot, c.visit, c.model, this._riders_for(c));
    }
    return n;
  }

  /** Bays reserved, arriving, parked or leaving (TRUCK PARKING = this / bay_count()). */
  bays_in_use() {
    let n = 0;
    for (const v of this._slots) {
      if (v != null) n += 1;
    }
    return n;
  }

  bay_count() {
    return this._slots.size();
  }

  free_bays() {
    return this._slots.size() - this.bays_in_use();
  }

  /** Vehicles standing parked (riders can get on / off). */
  parked_count() {
    let n = 0;
    for (const v of this._slots) {
      const c = v;
      if (c != null && c.phase === Ph.PARKED) n += 1;
    }
    return n;
  }

  /** (compat) = bay_count(). */
  slot_count() {
    return this._slots.size();
  }

  /** Bay of the lorry the tutorial's first traveller climbs down from (the
   *  pre-parked one), else any parked bay, else -1. */
  tutorial_slot() {
    const c = this._slot_car(Layout3.TUTORIAL_BAY);
    if (c !== null && c.phase === Ph.PARKED) return Layout3.TUTORIAL_BAY;
    for (let i = 0; i < this._slots.size(); i++) {
      const o = this._slots[i];
      if (o != null && o.phase === Ph.PARKED) return i;
    }
    return -1;
  }

  /** Registers `count` riders who left the vehicle in `slot` (it waits for them). */
  add_riders(slot, visit, count) {
    const c = this._slot_car(slot);
    if (c === null || c.visit !== visit || count <= 0) return;
    c.out += count;
    c.riders_total += count;
    c.door_t = maxf(c.door_t, 0.6 + 0.45 * count);
  }

  /** Picks a random parked vehicle for `count` extra riders (tutorial injection,
   *  returning players). Returns its slot, or -1 when nothing is parked. */
  take_rider(count = 1) {
    const n = this.parked_count();
    if (n === 0) return -1;
    let pick = this.rng.randi() % n;
    for (let i = 0; i < this._slots.size(); i++) {
      const c = this._slots[i];
      if (c != null && c.phase === Ph.PARKED) {
        if (pick === 0) {
          c.out += count;
          c.riders_total += count;
          return i;
        }
        pick -= 1;
      }
    }
    return -1;
  }

  /** Visit id of the vehicle now in `slot` (-1 if none). */
  rider_visit(slot) {
    const c = this._slot_car(slot);
    return c !== null ? c.visit : -1;
  }

  /** Where riders of `slot` step off / back on (beside the cab door). */
  rider_door(slot) {
    const c = this._slot_car(slot);
    if (c === null) return Layout3.SPAWN.copy();
    return Layout3.bay_door(slot, c.width);
  }

  /** The vehicle of that visit is still standing in its bay (riders can board). */
  is_visit_parked(slot, visit) {
    const c = this._slot_car(slot);
    return c !== null && c.visit === visit && (c.phase === Ph.PARKED || c.phase === Ph.SETTLE);
  }

  /** A rider is back (or gave up): the vehicle leaves once all are back. */
  rider_back(slot, visit) {
    const c = this._slot_car(slot);
    if (c !== null && c.visit === visit) {
      c.out = maxi(0, c.out - 1);
      if (c.out === 0) c.door_t = maxf(c.door_t, 0.5);
    }
  }

  // ================================================================ bus stop API (Sim)
  /** Sends a bus to the BUS STOP: it drops `riders` there and takes everyone
   *  Sim walks aboard (bus_stopped -> bus_expect / bus_boarded). While a bus
   *  stands at the stop the next one may already come (it waits behind it and
   *  pulls up when it leaves); false (nothing sent) while a bus is still on its
   *  way to the stop or one already waits behind the stopped one.
   *  C6.4 (W2-WORLD): `model_id` "bus_baraat" sends the decorated baraat bus
   *  (falls back to the plain bus when its glb is missing); bus_model(visit)
   *  tells Sim which one opened its door. */
  request_bus(riders, model_id = '') {
    if (!this.bus_can_take_request()) return false;
    const mid = model_id !== '' && CharacterRig.model_exists(model_id) ? model_id : this._first_model(['bus'], K_BUS);
    const c = this._get_car(K_BUS, mid);
    this._mix_count('stop_bus');
    c.slot = -1;
    c.stop_bus = true;
    c.bus_tag = model_id;
    c.bus_riders = maxi(0, riders);
    c.open_t = -1.0;
    c.unloaded = false;
    c.out = 0;
    c.riders_total = 0;
    c.stop_x = Layout3.BUS_STOP_X;
    this._place(c, 1, this._lane1_entry_x(Layout3.BUS_STOP_X + BUS_SPAWN_AHEAD, c.length));
    c.t_reserved = this._t;
    this._active.append(c);
    this._lane_last[1] = c;
    if (this._bus_car === null) {
      this._bus_car = c;
      this._bus_hold_t = 0.0;
    } else {
      this._bus_next = c;
    }
    return true;
  }

  /** request_bus() would send one now: no stop bus, or the stop bus stands at
   *  the stop and nobody waits behind it yet. */
  bus_can_take_request() {
    return this._bus_car === null || (this._bus_next === null && this._bus_car.phase === Ph.BUS_STOP);
  }

  /** A bus is on its way to, or standing at, the stop. */
  bus_active() {
    return this._bus_car !== null;
  }

  /** Riders still on their way: vehicles called for a bay that have not parked
   *  yet (`per_vehicle` each) plus the riders of a bus not at its stop yet. */
  en_route_riders(per_vehicle) {
    let n = 0.0;
    for (const v of this._slots) {
      const c = v;
      if (c != null && (c.phase === Ph.DRIVE || c.phase === Ph.APPROACH || c.phase === Ph.STOP || c.phase === Ph.REVERSE || c.phase === Ph.SETTLE)) {
        n += per_vehicle;
      }
    }
    if (this._bus_car !== null && this._bus_car.open_t < 0.0) n += this._bus_car.bus_riders;
    if (this._bus_next !== null) n += this._bus_next.bus_riders;
    return n;
  }

  /** Seconds from request_bus() until the bus opens its door on a clear road
   *  (drive from its entry point, braking, the bob). Real trips run longer when
   *  lorries merging out of the bays stop the lane (bus_trip_avg()). */
  bus_lead_time() {
    const run = minf(Layout3.TRAFFIC_X.y, Layout3.BUS_STOP_X + BUS_SPAWN_AHEAD) - Layout3.BUS_STOP_X;
    return maxf(0.0, run) / SPEED + SPEED / (2.0 * PARK_BRAKE) * 0.5 + SETTLE_TIME;
  }

  /** (stats) Running mean of the measured trips, request -> door open. */
  bus_trip_avg() {
    return this._bus_trip_avg;
  }

  /** The bus of `visit` stands at the stop with its door open (it still takes
   *  passengers). */
  bus_accepting(visit) {
    const c = this._stop_bus(visit);
    return c !== null && c.phase === Ph.BUS_STOP && c.open_t >= 0.0 && c.visit === visit
      && (!(c.closing || c.window_closed) || c.late_holding);
  }

  /** Passengers the bus of `visit` still waits for (expected, not aboard yet). */
  bus_boarders_left(visit) {
    const c = this._stop_bus(visit);
    return c !== null && c.phase === Ph.BUS_STOP ? c.out : 0;
  }

  /** Sim: `n` more passengers will climb aboard the bus of `visit` (it waits for
   *  them); `alight_s` >= 0 sets how long its own riders need to step off. */
  bus_expect(visit, n, alight_s = -1.0) {
    const c = this._stop_bus(visit);
    if (c === null || c.visit !== visit || c.phase !== Ph.BUS_STOP) return;
    c.out += maxi(0, n);
    c.riders_total += maxi(0, n);
    if (alight_s >= 0.0) c.alight_s = alight_s;
  }

  /** Sim: a passenger climbed aboard the bus of `visit`. */
  bus_boarded(visit) {
    const c = this._stop_bus(visit);
    if (c !== null) c.out = maxi(0, c.out - 1);
  }

  /** C6.4: model id of the stop bus of `visit`: the one Sim asked for
   *  ("bus_baraat", even when its glb is missing and a plain bus came), else
   *  the bus's own ("bus"); "" when no stop bus has that visit. */
  bus_model(visit) {
    const c = this._stop_bus(visit);
    if (c === null) return '';
    return c.bus_tag !== '' ? c.bus_tag : c.model;
  }

  /** The stop bus (at the stop or the one behind it) of `visit`, or null. */
  _stop_bus(visit) {
    if (visit <= 0) return null;
    if (this._bus_car !== null && this._bus_car.visit === visit) return this._bus_car;
    if (this._bus_next !== null && this._bus_next.visit === visit) return this._bus_next;
    return null;
  }

  /** Debug / capture: the bus on its stop run (null if none) and its phase name. */
  bus_node() {
    return this._bus_car !== null ? this._bus_car.root : null;
  }

  bus_phase() {
    return this._bus_car !== null ? str(dkeys(Ph)[this._bus_car.phase]) : '';
  }

  /** Where riders of a stopped bus step off / on (kerb side, front door). */
  bus_door(c) {
    const local = c.body_base.add(BUS_DOOR_LOCAL).add(new Vector3(0.0, 0.0, -BUS_DOOR_STEP));
    const p = c.root.transform.xform(local);
    p.y = 0.0;
    return p;
  }

  /** Debug (main3 --traffic-debug): every frame, every pair of vehicles (all
   *  kinds and phases): frames in which two bodies overlap (XZ boxes at full
   *  size -> debug_hits, at 85 % size -> debug_hits85, last pair in
   *  debug_hit_desc); frames in which a bus body overlaps a person on the
   *  crossing (feet within 0.15 m -> debug_ped_hits / debug_ped_desc); the
   *  longest any vehicle outside a bay / the stop stood still (debug_still_max). */
  debug_overlaps = false;
  debug_hits = 0;
  debug_hits85 = 0;
  debug_hit_desc = '';
  debug_ped_hits = 0;
  debug_ped_desc = '';
  debug_still_max = 0.0;
  debug_still_desc = '';
  /** Longest a ready stop bus (everyone aboard, its riders over the road) waited
   *  for the crossing ahead of it to clear. */
  debug_bus_xbusy_max = 0.0;
  /** Longest a lorry waited in its bay to pull out (all retries) and why. */
  debug_merge_max = 0.0;
  debug_merge_desc = '';
  /** (always counted) The crossing and manoeuvre areas (2026-10-22): frames a
   *  vehicle / manoeuvre was held by its last-resort guard against a person
   *  (should stay 0: the rules keep people out of the way), vehicles' turns
   *  given, the longest a vehicle was held at the line by people, area claims
   *  / holds let go before the manoeuvre started. */
  debug_ped_guard = 0;
  debug_ped_guard_desc = '';
  debug_veh_turns = 0;
  debug_hold_max = 0.0;
  debug_claim_timeouts = 0;
  debug_claim_desc = '';
  debug_why = '';              // (debug) why the last ped_must_wait said wait

  _debug_overlap(delta) {
    let hit = false;
    let hit85 = false;
    const n = this._active.size();
    for (let i = 0; i < n; i++) {
      const a = this._active[i];
      const moving_phase = a.phase !== Ph.PARKED && a.phase !== Ph.SETTLE && a.phase !== Ph.LEAVING
        && a.phase !== Ph.WAIT_MERGE && a.phase !== Ph.BUS_STOP;
      if (moving_phase && a.speed < 0.05) {
        a.t_still += delta;
        if (a.t_still > this.debug_still_max) {
          this.debug_still_max = a.t_still;
          this.debug_still_desc = fmt('%s %s@%.1f,%.1f', a.model, dkeys(Ph)[a.phase], a.root.position.x, a.root.position.z);
        }
      } else {
        a.t_still = 0.0;
      }
      for (let j = i + 1; j < n; j++) {
        const b = this._active[j];
        const reach = (new Vector2(a.length, a.width).length() + new Vector2(b.length, b.width).length()) * 0.5;  // lint-ok: str-length
        if (absf(a.root.position.x - b.root.position.x) > reach || absf(a.root.position.z - b.root.position.z) > reach) continue;
        if (Traffic._cars_hit(a, b, 1.0, 0.0)) {
          if (!hit) {
            this.debug_hit_desc = fmt('%s %s@%.1f,%.1f vs %s %s@%.1f,%.1f', a.model, dkeys(Ph)[a.phase], a.root.position.x,
              a.root.position.z, b.model, dkeys(Ph)[b.phase], b.root.position.x, b.root.position.z);
          }
          hit = true;
          if (Traffic._cars_hit(a, b, 0.85, 0.0)) hit85 = true;
        }
      }
    }
    if (hit) this.debug_hits += 1;
    if (hit85) this.debug_hits85 += 1;
    // (the QA round 1 metric, unchanged: a bus over someone on / by the crossing)
    const cx0 = Layout3.CROSSING_X.x - XING_MARGIN - 1.0;
    const cx1 = Layout3.CROSSING_X.y + XING_MARGIN + 1.0;
    for (const v of this._active) {
      const c = v;
      if (c.kind !== K_BUS) continue;
      for (let k = 0; k < this._pn; k++) {
        if (this._pt[k] == null) continue;
        const p = this._pp[k];
        if (p.x < cx0 || p.x > cx1 || p.z < Layout3.HIGHWAY_Z.x - 0.3 || p.z > Layout3.HIGHWAY_Z.y + 0.3) continue;
        if (Traffic._point_in_car(c, p.x, p.z, 0.15)) {
          this.debug_ped_hits += 1;
          this.debug_ped_desc = fmt('%s %s@%.1f,%.1f v%.1f go %s vs person @%.2f,%.2f', c.model, dkeys(Ph)[c.phase],
            c.root.position.x, c.root.position.z, c.speed, c.xing_go, p.x, p.z);
          return;
        }
      }
    }
  }

  /** Two vehicle bodies overlap (boxes scaled by k, grown by pad metres). */
  static _cars_hit(a, b, k, pad) {
    const ap = a.root.position;
    const bp = b.root.position;
    return Traffic._obb_hit(ap.x, ap.z, a.root.rotation.y, a.length * 0.5 * k + pad, a.width * 0.5 * k + pad,
      bp.x, bp.z, b.root.rotation.y, b.length * 0.5 * k + pad, b.width * 0.5 * k + pad);
  }

  /** XZ oriented boxes (centre, vehicle yaw, half length, half width) overlap
   *  (separating axis test on the four box axes; no allocation). */
  static _obb_hit(ax, az, ay, ahl, ahw, bx, bz, by, bhl, bhw) {
    const aux = cos(ay);
    const auz = -sin(ay);
    const bux = cos(by);
    const buz = -sin(by);
    const dx = bx - ax;
    const dz = bz - az;
    // axes: au, av = (-au.z, au.x), bu, bv
    if (Traffic._separated(aux, auz, dx, dz, aux, auz, ahl, ahw, bux, buz, bhl, bhw)) return false;
    if (Traffic._separated(-auz, aux, dx, dz, aux, auz, ahl, ahw, bux, buz, bhl, bhw)) return false;
    if (Traffic._separated(bux, buz, dx, dz, aux, auz, ahl, ahw, bux, buz, bhl, bhw)) return false;
    if (Traffic._separated(-buz, bux, dx, dz, aux, auz, ahl, ahw, bux, buz, bhl, bhw)) return false;
    return true;
  }

  static _separated(nx, nz, dx, dz, aux, auz, ahl, ahw, bux, buz, bhl, bhw) {
    const ra = absf(aux * nx + auz * nz) * ahl + absf(-auz * nx + aux * nz) * ahw;
    const rb = absf(bux * nx + buz * nz) * bhl + absf(-buz * nx + bux * nz) * bhw;
    return absf(dx * nx + dz * nz) > ra + rb;
  }

  /** Point (x, z) within the vehicle's body grown by r. */
  static _point_in_car(c, x, z, r) {
    const y = c.root.rotation.y;
    const ux = cos(y);
    const uz = -sin(y);
    const cp = c.root.position;
    const dx = x - cp.x;
    const dz = z - cp.z;
    return absf(dx * ux + dz * uz) <= c.length * 0.5 + r && absf(-dx * uz + dz * ux) <= c.width * 0.5 + r;
  }

  /** Debug: "[n stops: dwell s, held s] phase/out@x" for the stop bus (main3 --stats). */
  debug_bus() {
    let out = '';
    if (this._bus_stops > 0) {
      out = fmt('[%d stops: trip %.1f s, dwell %.1f s, held %.1f s] ', this._bus_stops, this._bus_trip_avg,
        this._bus_dwell_sum / this._bus_stops, this._bus_held_sum / this._bus_stops);
    }
    if (this._bus_car !== null) {
      const b = this._bus_car;
      out += fmt('%s/out %d@%.1f,%.1f go %s wait %.1f busy %s', dkeys(Ph)[b.phase], b.out,
        b.root.position.x, b.root.position.z, b.xing_go, b.xing_wait, this._xing_road_busy(b));
    } else {
      out += '--';
    }
    out += fmt(' | crossing %s %.1f s, area claim %s | people out %d:', this._xing_veh ? 'VEHICLES' : 'people', this._xing_phase_t,
      this._zone_claim === null ? '-' : fmt('%s bay %d', this._zone_claim.model, this._zone_claim.slot), this._pn);
    for (let k = 0; k < mini(this._pn, 6); k++) {
      out += fmt(' %.1f,%.1f%s', this._pp[k].x, this._pp[k].z, this._pw[k] === 1 || this._pw[k] === 3 ? 'w' : '');
    }
    return out;
  }

  /** Debug: "phase/out/total@x,z" per bay (main3 --stats). */
  debug_bays() {
    let out = '';
    if (this._visits > 0) {
      out = fmt('[%d visits: bay %.1f s, parked %.1f s, riders %.2f, passes %d] ', this._visits, this._occ_sum / this._visits,
        this._park_sum / this._visits, this._rider_sum / this._visits, this._passes);
    }
    for (let i = 0; i < this._slots.size(); i++) {
      const c = this._slots[i];
      if (c == null) {
        out += '-- ';
      } else {
        out += fmt('%s/%d/%d@%.1f,%.1f%s ', dkeys(Ph)[c.phase], c.out, c.riders_total, c.root.position.x, c.root.position.z,
          (c.phase === Ph.STOP || c.phase === Ph.WAIT_MERGE) && c.why !== '' ? (' [' + c.why + ']') : '');
      }
    }
    return out;
  }

  /** Debug / capture: centre of the first parking vehicle in phase `phase_name`
   *  (a Ph key, e.g. "REVERSE", "PULL_OUT"), else Vector3.INF. */
  find_phase(phase_name) {
    const want = dkeys(Ph).gfind(phase_name);
    for (const v of this._active) {
      const c = v;
      if (c.phase === want) return c.root.position;
    }
    return Vector3.INF;
  }

  /** Debug / capture: the root node of the first parking vehicle in phase
   *  `phase_name`, or null (the camera can follow it). */
  find_phase_node(phase_name) {
    const want = dkeys(Ph).gfind(phase_name);
    for (const v of this._active) {
      const c = v;
      if (c.phase === want && c.slot >= 0) return c.root;
    }
    return null;
  }

  /** Debug / capture: phase name of the vehicle whose root is `node` ("" if gone). */
  phase_of(node) {
    for (const v of this._active) {
      const c = v;
      if (c.root === node) return str(dkeys(Ph)[c.phase]);
    }
    return '';
  }

  /** Debug: a burst of exhaust puffs at `pos` (capture / tuning). */
  debug_puffs(pos) {
    for (let k = 0; k < 4; k++) {
      this._emit_puff(pos.add(new Vector3(0.2 * k, 0.0, 0.0)), new Vector3(0.0, 0.5, 0.6), new Color(0.18, 0.18, 0.2), 0.3, 1.0, 1.0, 0.72);
    }
  }

  /** Debug: every active vehicle "phase lane x speed slot". */
  debug_active() {
    let out = '';
    for (const v of this._active) {
      const c = v;
      out += fmt('%s/L%d/%.1f/v%.1f/s%d%s ', dkeys(Ph)[c.phase].substr(0, 4), c.lane, c.root.position.x, c.speed, c.slot, c.signal_on ? '*' : '');
    }
    return out;
  }

  _slot_car(slot) {
    if (slot < 0 || slot >= this._slots.size()) return null;
    const c = this._slots[slot];
    return c ?? null;
  }

  // ================================================================ horns
  /** Soft launch audio pass: the horn is the loudest ambient sound (louder than
   *  the sale chime) and came about every 12 s in free play, sometimes two
   *  within 3 s. Now at most one every HORN_GAP s of traffic time, wherever
   *  the camera is (the highway is part of the mood even when it is off
   *  screen). Sound only: the vehicles behave the same (no random numbers are
   *  drawn here). 10 s until the C1 horn-by-vehicle change; 13 s since, as the
   *  passing cars, autos and bikes add honks: 65-70 horns in a 23 min seeded
   *  run (60-64 before), about 3 a minute as before. */
  static HORN_GAP = HORN_GAP;
  /** Horn by vehicle (owner decision 9, 27 Oct; audio hook 2 in
   *  docs/polish/audio.md): a lorry or a bus sounds the two-note air horn, an
   *  auto its bulb horn, a bike its thin beep, a car (and anything else) the
   *  electric double honk. Each file has its own level in Sfx. */
  static HORN_OF_KIND = HORN_OF_KIND;
  /** Lorries and buses honk as they leave and a lorry passing a full lot
   *  honks; of the cars, autos and bikes going past, every HONK_EVERY-th does. */
  static HONK_EVERY = HONK_EVERY;
  _horn_t = -999.0;
  _honk_n = 0;

  _horn(c) {
    if (this._t - this._horn_t < HORN_GAP) return;
    this._horn_t = this._t;
    Sfx.play(c !== null ? str(dget(HORN_OF_KIND, c.kind, 'horn')) : 'horn');
  }

  // ================================================================ per frame
  _process(delta) {
    // A long frame is driven as equal steps of at most MAX_STEP s (normal
    // frames are one step: no change), so a vehicle never moves further in
    // one step than it can brake for.
    const n = maxi(1, ceili(delta / MAX_STEP - 0.0001));
    for (let k = 0; k < n; k++) this._step(delta / n);
    // (debug counts stay per frame: what is on screen)
    if (this.debug_overlaps) this._debug_overlap(delta);
    this._update_puffs(delta);
    this._update_walkers(delta);
    this._update_cow(delta);
    if (this._dog !== null) this._dog.scale = new Vector3(1.0, 1.0 + sin(this._t * 1.7) * 0.035, 1.0);
    if (this._dog_sit !== null) this._update_dog_sit(delta);
  }

  /** One traffic step (see _process). */
  _step(delta) {
    this._t += delta;
    this._frame += 1;
    this._collect_people();
    this._tick_crossing(delta);
    for (let lane = 0; lane < 2; lane++) {
      this._lane_timer[lane] -= delta;
      if (this._lane_timer[lane] <= 0.0 && this._try_spawn_lane(lane)) {
        this._lane_timer[lane] = this.rng.randf_range(SPAWN_INTERVAL.x, SPAWN_INTERVAL.y);
      }
    }
    const blink = fmod(this._t * INDICATOR_HZ, 1.0) < 0.5;
    let i = this._active.size() - 1;
    while (i >= 0) {
      const c = this._active[i];
      let gone = false;
      this._tick_zone(c, delta);
      switch (c.phase) {
        case Ph.DRIVE:
          gone = this._tick_drive(c, delta);
          break;
        case Ph.APPROACH:
          this._tick_approach(c, delta);
          break;
        case Ph.STOP:
          this._tick_stop(c, delta);
          break;
        case Ph.REVERSE:
          this._tick_reverse(c, delta);
          break;
        case Ph.SETTLE:
          this._tick_settle(c, delta);
          break;
        case Ph.PARKED:
          this._tick_parked(c, delta);
          break;
        case Ph.LEAVING:
          this._tick_leaving(c, delta);
          break;
        case Ph.WAIT_MERGE:
          this._tick_wait_merge(c, delta);
          break;
        case Ph.PULL_OUT:
          this._tick_pull_out(c, delta);
          break;
        case Ph.BUS_APPROACH:
          this._tick_bus_approach(c, delta);
          break;
        case Ph.BUS_STOP:
          this._tick_bus_stop(c, delta);
          break;
        case Ph.BUS_GO:
          this._tick_bus_go(c, delta);
          break;
        default:
          break;
      }
      if (gone) {
        this._active.remove_at(i);
        if (this._stall_forcing === c) this._stall_forcing = null;
        this._release(c);
      } else {
        this._tick_stall(c, delta);
        if ((c.phase === Ph.DRIVE || c.phase === Ph.APPROACH || c.phase === Ph.BUS_APPROACH || c.phase === Ph.BUS_GO) && c.speed < 0.05) {
          c.still_t += delta;
        } else {
          c.still_t = 0.0;
        }
        if (c.impatient_t > 0.0) c.impatient_t -= delta;
        const lit = c.signal_on && blink;
        if (c.ind_f.visible !== lit) {
          c.ind_f.visible = lit;
          c.ind_r.visible = lit;
        }
        if (c.door !== null) this._tick_door(c, delta);
      }
      i -= 1;
    }
    this._refresh_boxes();
  }

  // ---------------------------------------------------------------- phases
  /** Returns true when the vehicle left the world (release it). */
  _tick_drive(c, delta) {
    const dir = c.lane === 0 ? 1.0 : -1.0;
    if (c.stop_bus && c.lane === 1) {
      const db = c.root.position.x - c.stop_x;
      if (db <= SIGNAL_DIST) c.signal_on = true;
      if (db <= APPROACH_DIST) {
        c.phase = Ph.BUS_APPROACH;
        c.t = 0.0;
        return false;
      }
      this._accel(c, this._bus_target(c, delta), delta);
      c.root.set_indexed('position:x', c.root.position.x - c.speed * delta);
      return false;
    }
    if (c.slot >= 0 && c.lane === 1) {
      const d = c.root.position.x - c.stop_x;
      if (d <= SIGNAL_DIST) c.signal_on = true;
      if (d <= APPROACH_DIST) c.phase = Ph.APPROACH;
    }
    const target = minf(this._follow_target(c), this._xing_target(c, delta));
    this._accel(c, target, delta);
    const rp = c.root.position;
    const x = rp.x + dir * c.speed * delta;
    let z = rp.z;
    if (c.lane === 1 && z !== Layout3.LANE_WEST_Z) {
      // Just pulled out (kerb side of the lane): drift back to the lane centre.
      z = move_toward(z, Layout3.LANE_WEST_Z, LANE_SETTLE * delta);
    }
    const pk = this._people_in_way(c, x, z, c.root.rotation.y, 0.0);
    if (pk >= 0) {
      // (drifting back to the lane centre can wait a frame)
      if (z === rp.z || this._people_in_way(c, x, rp.z, c.root.rotation.y, 0.0) >= 0) {
        this._ped_guard_hold(c, pk);
        c.speed = 0.0;
        return false;
      }
      z = rp.z;
    }
    c.root.position = new Vector3(x, rp.y, z);
    if (c.honk_x < INF && ((dir < 0.0 && x <= c.honk_x) || (dir > 0.0 && x >= c.honk_x))) {
      c.honk_x = INF;
      this._horn(c);
      if (c.pass_cue !== '') {
        // C2.7 / C8.3 (W4-FIX-world): a drive-past vehicle at the gate: the
        // dog barks and Sim flashes the cue now, while it is on screen.
        const cue = c.pass_cue;
        const cue_n = c.pass_n;
        c.pass_cue = '';
        c.pass_n = 0;
        this._dog_bark();
        this.pass_at_gate.emit(cue, cue_n);
      }
    }
    if (c.slot < 0 && ((dir > 0.0 && x > Layout3.TRAFFIC_X.y) || (dir < 0.0 && x < Layout3.TRAFFIC_X.x))) return true;
    return false;
  }

  _tick_approach(c, delta) {
    const x = c.root.position.x;
    const d = maxf(0.0, x - c.stop_x);
    // (one that holds the crossing for its reverse-in pulls up to its stop
    // point briskly: people wait meanwhile)
    const brake = c.park_xing && c.zone_commit ? PARK_BRAKE_XING : PARK_BRAKE;
    // PRE-CLAIM (2026-10-22 r2): on its way to its stop point it already
    // claims its reverse area while anyone is in it (one claim at a time), so
    // the area has emptied by the time it gets there - it holds the lane
    // meanwhile. A parker of bay 2 / 3 only once nothing ahead keeps it from
    // its stop point (its area covers the crossing).
    c.claim_chk -= delta;
    if (c.claim_chk <= 0.0 && !c.zone_on && c.zone_cool <= 0.0 && this._zone_claim === null && !c.xing_go
      && (!c.park_xing || this._stop_point_free(c))) {
      c.claim_chk = CHECK_EVERY;
      this._zone_fill(c, new Vector3(c.stop_x, 0.0, Layout3.LANE_WEST_Z + PARK_KERB_SHIFT),
        new Vector3(Layout3.bay_x(c.slot), 0.0, Layout3.LANE_WEST_Z), Layout3.bay_center(c.slot, c.length), true);
      if (!this._zone_people_clear(c)) this._zone_try_claim(c);
    }
    const target = minf(minf(this._follow_target(c), sqrt(2.0 * brake * d) + 0.05), this._xing_target(c, delta));
    this._accel(c, target, delta);
    const nx = maxf(c.stop_x, x - c.speed * delta);
    // Ease toward the far kerb while braking: the reverse curve pivots from
    // there so the lorry's corners keep out of the +X lane.
    const u = clampf(1.0 - (nx - c.stop_x) / APPROACH_DIST, 0.0, 1.0);
    const rp = c.root.position;
    const nz = move_toward(rp.z,
      Layout3.LANE_WEST_Z + PARK_KERB_SHIFT * u * u * (3.0 - 2.0 * u), KERB_EASE * delta);
    const pk = this._people_in_way(c, nx, nz, c.root.rotation.y, 0.0);
    if (pk >= 0) {
      this._ped_guard_hold(c, pk);
      c.speed = 0.0;
      return;
    }
    c.root.position = new Vector3(nx, rp.y, nz);
    if (nx - c.stop_x < 0.03) {
      c.root.set_indexed('position:x', c.stop_x);
      c.speed = 0.0;
      c.phase = Ph.STOP;
      c.t = 0.0;
    }
  }

  /** Stopped past its bay: reverses in once the bus is out of its corridor and
   *  the whole reverse curve is clear of every other body (_manoeuvre_clear). */
  _tick_stop(c, delta) {
    c.t += delta;
    const kerb_z = Layout3.LANE_WEST_Z + PARK_KERB_SHIFT;
    c.root.set_indexed('position:z', move_toward(c.root.position.z, kerb_z, KERB_EASE * delta));
    if (c.t < STOP_PAUSE || c.root.position.z < kerb_z - 0.001) return;
    c.merge_t -= delta;    // (re-check timer while stopped)
    if (c.merge_t > 0.0) return;
    c.merge_t = CHECK_EVERY;
    const p0 = c.root.position;
    const p1 = new Vector3(Layout3.bay_x(c.slot), 0.0, Layout3.LANE_WEST_Z);
    const p2 = Layout3.bay_center(c.slot, c.length);
    const force = this._stall_force(c);
    if (!force && (this._bus_blocks(c) || !this._manoeuvre_clear(c, p0, p1, p2, true, true))) return;
    // ... and its whole area is empty of people; while it is not, it claims
    // the area (people keep out, those in it walk on). (Stalled: it goes.)
    this._zone_fill(c, p0, p1, p2, true);
    if (!force && !this._stall_people(c) && !this._zone_people_clear(c, true, this._zone_window(c, true))) {
      this._zone_try_claim(c);
      return;
    }
    this._zone_start(c);
    c.p0 = p0;
    c.p1 = p1;
    c.p2 = p2;
    c.phase = Ph.REVERSE;
    c.t = 0.0;
    c.merge_t = 0.0;
    c.guard_t = 0.0;
  }

  /** Reverse-in: the centre follows a quadratic curve from the stop point into
   *  the bay; the vehicle faces against the direction of travel. The curve
   *  waits a frame whenever its next pose would touch another body. */
  _tick_reverse(c, delta) {
    const nt = c.t + delta;
    const s = clampf(nt / REVERSE_TIME, 0.0, 1.0);
    const u = s * s * (3.0 - 2.0 * s);
    const np = Traffic._bez(c.p0, c.p1, c.p2, u);
    const nyaw = Layout3.vehicle_yaw_of(Traffic._bez_tan(c.p0, c.p1, c.p2, u).neg());
    const force = this._stall_force(c);
    const pk = force ? -1 : this._people_in_way(c, np.x, np.z, nyaw, GUARD_PAD);
    if (pk >= 0) {
      this._ped_guard_hold(c, pk);
      return;
    }
    if (!force && this._pose_blocked(c, np, nyaw)) {
      this._guard_wait(c, delta);
      return;
    }
    c.t = nt;
    c.root.position = np;
    c.root.set_indexed('rotation:y', nyaw);
    if (s >= 1.0) {
      c.root.position = c.p2;
      c.root.set_indexed('rotation:y', PI * 0.5);
      c.signal_on = false;
      this._zone_end(c);
      c.phase = Ph.SETTLE;
      c.t = 0.0;
      this._brake_dust(c);
    }
  }

  /** Suspension bob after stopping, then the door opens and riders climb down. */
  _tick_settle(c, delta) {
    c.t += delta;
    const e = exp(-5.0 * c.t);
    c.body.position = c.body_base.add(new Vector3(0.0, -0.07 * e * sin(c.t * 14.0), 0.0));
    c.body.set_indexed('rotation:z', 0.025 * e * sin(c.t * 12.0));
    if (c.t < SETTLE_TIME) return;
    c.body.position = c.body_base;
    c.body.set_indexed('rotation:z', 0.0);
    c.phase = Ph.PARKED;
    c.parked_t = 0.0;
    c.t_parked = this._t;
    c.t = 0.0;
    c.out = 0;
    c.riders_total = 0;
    c.dwell = this.rng.randf_range(IDLE_DWELL.x, IDLE_DWELL.y);
    this._visit_seq += 1;
    c.visit = this._visit_seq;
    c.unloaded = true;
    this.vehicle_parked.emit(c.slot, c.visit, c.model, this._riders_for(c));
  }

  _tick_parked(c, delta) {
    c.parked_t += delta;
    let leave = false;
    if (c.parked_t >= MAX_PARK_WAIT) {
      leave = true;
    } else if (c.riders_total > 0) {
      if (c.out <= 0) {
        c.t += delta;
        leave = c.t >= RIDERS_BACK_PAUSE;
      } else {
        c.t = 0.0;
      }
    } else {
      leave = c.parked_t >= c.dwell;
    }
    if (leave && this.story_hold && c.slot >= 0
      && absf(Layout3.bay_x(c.slot) - clampf(Layout3.bay_x(c.slot), STORY_HOLD_X.x, STORY_HOLD_X.y)) < c.length * 0.5 + 0.5) {
      leave = false;
    }
    if (leave) {
      c.phase = Ph.LEAVING;
      c.t = 0.0;
      c.door_t = 0.0;
      c.signal_on = true;
      this._horn(c);
      this._exhaust(c, 8, 1.0);
    }
  }

  _tick_leaving(c, delta) {
    c.t += delta;
    c.puff_t -= delta;
    if (c.puff_t <= 0.0) {
      c.puff_t = 0.18;
      this._exhaust(c, 1, 0.6);
    }
    if (c.t >= LEAVE_PAUSE) {
      c.phase = Ph.WAIT_MERGE;
      c.merge_t = 0.0;
      c.wait_total = 0.0;
      c.t = 0.0;
    }
  }

  /** Waiting in the bay for room to pull out. First for a natural gap; after
   *  MERGE_YIELD s it claims the lane (upstream traffic stops short of the bay).
   *  It pulls out only when the whole curve plus a run-out is clear of every
   *  other body, now and where moving vehicles can get to meanwhile
   *  (_manoeuvre_clear) - never forced into an occupied stretch of lane. A claim
   *  that finds no room for MERGE_RETRY s is dropped (the lane flows on) and
   *  made again. PEOPLE FIRST (2026-10-22 r2): while people are in its area it
   *  claims the area (they keep out, those in it walk on out) but not the lane
   *  - its MERGE_YIELD clock waits - so traffic flows meanwhile (a lane held
   *  for people made the long -X lane standstills); and it claims neither while
   *  a vehicle is in its way that a lane claim would not stop. */
  _tick_wait_merge(c, delta) {
    c.merge_t += delta;
    // (a bay 0 / 1 lorry claims the lane only with nobody between the
    // crossing and its bay: one stopping there for the claim could leave the
    // vehicle behind it standing on the crossing)
    if (c.merge_t >= MERGE_YIELD && c.merge_t - delta < MERGE_YIELD && this._claim_would_trap(c)) {
      c.merge_t = MERGE_YIELD - 0.01;
    }
    c.wait_total += delta;
    if (c.wait_total > this.debug_merge_max) {
      this.debug_merge_max = c.wait_total;
      this.debug_merge_desc = fmt('%s bay %d at %.0f s: %s', c.model, c.slot, this._t, this._bus_blocks(c, true) ? 'bus in corridor' : c.why);
    }
    // The stop bus never waits for a lorry whose corridor it is in.
    const force = this._stall_force(c);
    if (!force && this._bus_blocks(c, true)) return;
    c.t -= delta;    // (re-check timer)
    if (c.t > 0.0) return;
    c.t = CHECK_EVERY;
    const p0 = c.root.position;
    const p1 = new Vector3(p0.x, 0.0, Layout3.LANE_WEST_Z);
    const p2 = new Vector3(p0.x - Layout3.PARK_EXIT_DX, 0.0, Layout3.LANE_WEST_Z + PARK_KERB_SHIFT);
    // (in the way even if it held the lane: no claims - people flow)
    if (!force && !this._manoeuvre_clear(c, p0, p1, p2, false, true)) {
      if (c.zone_on) this._zone_end(c);
      if (c.merge_t >= MERGE_RETRY) {
        c.merge_t = 0.0;
        this.merge_retries += 1;
      }
      return;
    }
    // Its whole area empty of people (those on the crossing: out of its way
    // by the time it gets there); while it is not, it claims the area. A lane
    // it already holds is kept for them at most MERGE_PEOPLE_MAX s (then let
    // go: traffic flows; claimed again later).
    this._zone_fill(c, p0, p1, p2, false);
    if (!force && !this._stall_people(c) && !this._zone_people_clear(c, true, this._zone_window(c, false))) {
      this._zone_try_claim(c);
      if (c.merge_t < MERGE_YIELD) {
        c.merge_t = minf(c.merge_t, MERGE_YIELD - CHECK_EVERY);
        return;
      }
      c.wait_people_t += CHECK_EVERY;
      if (c.wait_people_t >= MERGE_PEOPLE_MAX) {
        c.wait_people_t = 0.0;
        c.merge_t = 0.0;
        this.merge_retries += 1;
      }
      return;
    }
    c.wait_people_t = 0.0;
    // ... then a natural gap, or the lane it claims after MERGE_YIELD s
    // (the area claim, if any, is kept meanwhile).
    if (!force && c.merge_t < MERGE_YIELD && !this._manoeuvre_clear(c, p0, p1, p2, false, false)) return;
    this._zone_start(c);
    c.p0 = p0;
    c.p1 = p1;
    c.p2 = p2;
    c.prev = c.p0.copy();
    c.phase = Ph.PULL_OUT;
    c.t = 0.0;
    c.guard_t = 0.0;
    this._exhaust(c, 4, 1.2);
  }

  /** Pull-out: accelerating curve from the bay into the -X lane (waits a frame
   *  whenever its next pose would touch another body). */
  _tick_pull_out(c, delta) {
    const nt = c.t + delta;
    const s = clampf(nt / PULL_TIME, 0.0, 1.0);
    const u = pow(s, 1.35);
    const p = Traffic._bez(c.p0, c.p1, c.p2, u);
    const nyaw = Layout3.vehicle_yaw_of(Traffic._bez_tan(c.p0, c.p1, c.p2, maxf(u, 0.0001)));
    const force = this._stall_force(c);
    const pk = force ? -1 : this._people_in_way(c, p.x, p.z, nyaw, GUARD_PAD);
    if (pk >= 0) {
      this._ped_guard_hold(c, pk);
      c.speed = 0.0;
      c.prev = c.root.position;
      return;
    }
    if (!force && this._pose_blocked(c, p, nyaw)) {
      this._guard_wait(c, delta);
      c.speed = 0.0;
      c.prev = c.root.position;
      return;
    }
    c.t = nt;
    c.root.position = p;
    c.root.set_indexed('rotation:y', nyaw);
    c.speed = c.prev.distance_to(p) / maxf(delta, 0.0001);
    c.prev = p;
    c.puff_t -= delta;
    if (c.puff_t <= 0.0 && s < 0.6) {
      c.puff_t = 0.12;
      this._exhaust(c, 1, 0.8);
    }
    if (s < 1.0) return;
    this._zone_end(c);
    if (c.slot >= 0 && c.slot < this._slots.size() && this._slots[c.slot] === c) {
      this._slots[c.slot] = null;
      if (c.t_reserved > 0.0) {
        this._visits += 1;
        this._occ_sum += this._t - c.t_reserved;
        this._park_sum += this._t - c.t_parked;
        this._rider_sum += c.riders_total;
      }
      this.vehicle_left.emit(c.slot, c.visit);
    }
    c.slot = -1;
    c.lane = 1;
    c.phase = Ph.DRIVE;
    c.signal_on = false;
    c.root.set_indexed('rotation:y', PI);
    c.speed = minf(c.speed, SPEED);
  }

  // ---------------------------------------------------------------- bus stop phases
  /** Speed for a bus on its way to the stop: follow the lane (see
   *  _follow_target for how it shares the stop's stretch of lane with the
   *  lorries of the bays whose manoeuvres cross it). Counts the time it stands
   *  still on the way (stats). */
  _bus_target(c, delta) {
    const target = this._follow_target(c);
    if (c.speed < 0.2 && target < 0.2) this._bus_hold_t += delta;
    return target;
  }

  /** A stop bus is in the way of `c`'s reverse-in / pull-out corridor RIGHT
   *  NOW (where it is, not where it is going): `c` waits. The bus in turn
   *  respects `c`'s manoeuvre / lane claim whenever it does not overlap that
   *  corridor (_follow_target), so the two never wait for each other. A
   *  pull-out (`pulling_out`) does not wait for a bus standing at the stop with
   *  its door open (only for one about to leave): its curve clears the stopped
   *  bus (the swept boxes decide, _manoeuvre_clear), and the bus does not
   *  leave while the lorry swings out (_follow_target) - bay 3 no longer waits
   *  out every dwell. */
  _bus_blocks(c, pulling_out = false) {
    if (c.slot < 0) return false;
    return this._stop_bus_blocks(this._bus_car, c, pulling_out) || this._stop_bus_blocks(this._bus_next, c, pulling_out);
  }

  _stop_bus_blocks(b, c, pulling_out) {
    if (b === null || b === c || !b.stop_bus) return false;
    if (pulling_out && b.phase === Ph.BUS_STOP && !b.closing) return false;
    return this._overlaps_corridor(b, c.slot, c.length);
  }

  _overlaps_corridor(b, bay, length) {
    const half = b.length * 0.5 + 0.3;
    const x = b.root.position.x;
    const r = this._bay_corridor(bay, length);
    return x + half > r.x && x - half < r.y;
  }

  _bay_conflicts_stop(bay) {
    return bay >= 0 && bay < this._bay_hits_stop.size() && bool(this._bay_hits_stop[bay]);
  }

  /** Lane x range a lorry of `length` sweeps reversing into / pulling out of `bay`. */
  _bay_corridor(bay, length) {
    const bx = Layout3.bay_x(bay);
    return new Vector2(bx - maxf(Layout3.PARK_EXIT_DX, Layout3.PARK_REVERSE_DX) - length * 0.5 - 0.5, bx + length * 0.5 + 0.8);
  }

  /** Braking toward the stop while easing over to the kerb; brake dust and a
   *  bob when it stops. */
  _tick_bus_approach(c, delta) {
    const x = c.root.position.x;
    const d = maxf(0.0, x - c.stop_x);
    const target = minf(this._follow_target(c), sqrt(2.0 * PARK_BRAKE * d) + 0.05);
    this._accel(c, target, delta);
    let nx = maxf(c.stop_x, x - c.speed * delta);
    const u = clampf(1.0 - (nx - c.stop_x) / APPROACH_DIST, 0.0, 1.0);
    let nz = lerpf(Layout3.LANE_WEST_Z, Layout3.BUS_STOP_Z, u * u * (3.0 - 2.0 * u));
    const pk = this._people_in_way(c, nx, nz, c.root.rotation.y, 0.0);
    if (pk >= 0) {
      this._ped_guard_hold(c, pk);
      c.speed = 0.0;
      nx = x;
      nz = c.root.position.z;
    }
    c.root.position = new Vector3(nx, c.root.position.y, nz);
    let arrived = nx - c.stop_x < 0.03;
    if (!arrived && c.speed < 0.05 && nx - c.stop_x < BUS_STOP_TOL) {
      // Held up just short of the mark (a lorry turning in ahead): stop here.
      c.t += delta;
      arrived = c.t >= 0.4;
    } else if (!arrived) {
      c.t = 0.0;
    }
    if (!arrived) return;
    c.root.set_indexed('position:z', Layout3.BUS_STOP_Z);
    c.speed = 0.0;
    c.signal_on = false;
    c.phase = Ph.BUS_STOP;
    c.t = 0.0;
    c.parked_t = 0.0;
    c.merge_t = 0.0;
    c.open_t = -1.0;
    c.t_parked = this._t;
    this._bus_held_sum += this._bus_hold_t;
    this._bus_hold_t = 0.0;
    this._brake_dust(c);
  }

  /** Bob, open the door (bus_stopped), wait for the riders to step off and the
   *  expected boarders to climb in, then honk + exhaust and pull away. Its
   *  timers stand still while the sim is paused (the passengers do too). */
  _tick_bus_stop(c, delta) {
    c.parked_t += delta;
    if (!Game.sim_paused) c.t += delta;
    if (c.open_t < 0.0) {
      const e = exp(-5.0 * c.t);
      c.body.position = c.body_base.add(new Vector3(0.0, -0.06 * e * sin(c.t * 14.0), 0.0));
      c.body.set_indexed('rotation:x', 0.02 * e * sin(c.t * 12.0));
      if (c.t < SETTLE_TIME) return;
      c.body.position = c.body_base;
      c.body.rotation = Vector3.ZERO;
      c.open_t = c.t;
      this._visit_seq += 1;
      c.visit = this._visit_seq;
      c.unloaded = true;
      c.out = 0;
      c.riders_total = 0;
      c.alight_s = 0.0;
      c.late_t = 0.0;
      c.late_id = 0;
      c.late_each = 0.0;
      c.xbusy_t = 0.0;
      c.closing = false;
      c.window_closed = false;
      c.late_holding = false;
      c.xing_wait = 0.0;
      this._bus_stops += 1;
      const trip = this._t - c.t_reserved;
      this._bus_trip_avg = this._bus_stops === 1 ? trip : lerpf(this._bus_trip_avg, trip, 0.3);
      this.bus_stopped.emit(c.visit, this.bus_door(c), c.bus_riders);
      return;
    }
    // Failsafe departures still give way at the crossing (_xing_target).
    let leave = (c.t - c.open_t) >= BUS_MAX_STOP || c.parked_t >= BUS_MAX_STOP_ABS;
    const dt = Game.sim_paused ? 0.0 : delta;
    if (!c.window_closed && c.t - c.open_t >= this._bus_param('bus_accept_s', BUS_ACCEPT)) {
      // Boarding closes: whoever reaches the stop from now on takes the
      // next bus (the lane behind it is not held up for ever) - except a
      // rider it holds the door for.
      c.window_closed = true;
    }
    if (!leave && c.t - c.open_t >= c.alight_s && c.out <= 0) {
      // A returning rider is just reaching the stop: hold the door for him
      // (up to bus_late_hold_s for each such rider, bus_late_total_s a stop).
      let held = false;
      // (Courtesy waits - late riders, the crossing ahead - only until the door
      // has been open bus_courtesy_s: the lane behind is not held up longer.)
      const courteous = c.t - c.open_t < this._bus_param('bus_courtesy_s', BUS_COURTESY);
      const late = courteous && c.late_t < this._bus_param('bus_late_total_s', BUS_LATE_TOTAL) ? this._late_rider(c) : null;
      if (late !== null) {
        const id = late.get_instance_id();
        if (id !== c.late_id) {
          c.late_id = id;
          c.late_each = 0.0;
        }
        if (c.late_each < this._bus_param('bus_late_hold_s', BUS_LATE_HOLD)) {
          c.late_each += dt;
          c.late_t += dt;
          held = true;
        }
      }
      c.late_holding = held;
      if (held) {
        c.merge_t = 0.0;
      } else if (this._bus_riders_clear(c)) {
        c.closing = true;
        if (!courteous || !this._xing_road_busy(c, true) || c.xbusy_t >= this._bus_param('bus_xing_wait_s', BUS_XING_WAIT)) {
          // Everyone aboard, its riders out of its way, nobody on the
          // crossing ahead of it (or it has waited bus_xing_wait_s for
          // that: it gives way at the line instead, _xing_target): a
          // short polite pause, then go.
          c.merge_t += dt;
          leave = c.merge_t >= maxf(BUS_ALL_ABOARD, this._bus_param('bus_polite_s', BUS_POLITE));
        } else {
          c.merge_t = 0.0;
          c.xbusy_t += dt;
          if (c.xbusy_t > this.debug_bus_xbusy_max) this.debug_bus_xbusy_max = c.xbusy_t;
        }
      } else {
        c.merge_t = 0.0;
      }
    } else {
      c.merge_t = 0.0;
    }
    if (!leave) return;
    this._bus_dwell_sum += this._t - c.t_parked;
    if (this.debug_overlaps) {
      let own = '';
      for (const v of this.peds) {
        if (is_instance_valid(v) && v.bus_rider && v.drop_visit === c.visit) {
          const vp = v.position;
          own += fmt('%s@%.1f,%.1f ', dkeys(Traveller.S)[v.state], vp.x, vp.z);
        }
      }
      print(fmt('[bus] t %.1f visit %d leaves: dwell %.1f s (door open %.1f s, late hold %.1f s, crossing wait %.1f s, failsafe %s) own riders: %s',
        this._t, c.visit, this._t - c.t_parked, c.t - c.open_t, c.late_t, c.xbusy_t,
        (c.t - c.open_t) >= BUS_MAX_STOP || c.parked_t >= BUS_MAX_STOP_ABS, own));
    }
    c.phase = Ph.BUS_GO;
    c.t = 0.0;
    c.puff_t = 0.0;
    c.signal_on = true;
    this._horn(c);
    this._exhaust(c, 8, 1.0);
    this.bus_departed.emit(c.visit);
  }

  /** Pulls away: accelerates down the lane while easing back off the kerb
   *  (giving way at the crossing). */
  _tick_bus_go(c, delta) {
    c.t += delta;
    this._accel(c, minf(this._follow_target(c), this._xing_target(c, delta)), delta);
    const u = clampf(c.t / BUS_GO_TIME, 0.0, 1.0);
    const nx = c.root.position.x - c.speed * delta;
    const nz = lerpf(Layout3.BUS_STOP_Z, Layout3.LANE_WEST_Z, u * u * (3.0 - 2.0 * u));
    const pk = this._people_in_way(c, nx, nz, c.root.rotation.y, 0.0);
    if (pk >= 0) {
      this._ped_guard_hold(c, pk);
      c.speed = 0.0;
      c.t -= delta;
      return;
    }
    c.root.position = new Vector3(nx, c.root.position.y, nz);
    c.puff_t -= delta;
    if (c.puff_t <= 0.0 && c.t < 1.2) {
      c.puff_t = 0.14;
      this._exhaust(c, 1, 0.8);
    }
    if (u < 1.0) return;
    c.root.set_indexed('position:z', Layout3.LANE_WEST_Z);
    c.phase = Ph.DRIVE;
    c.signal_on = false;
    c.stop_bus = false;
    c.visit = 0;          // its stop run is over: a through bus from here on
    if (this._bus_car === c) {
      this._bus_car = this._bus_next;
      this._bus_next = null;
      this._bus_hold_t = 0.0;
    }
  }

  _tick_door(c, delta) {
    if (c.door_t > 0.0) c.door_t -= delta;
    const want = c.door_t > 0.0 && c.phase === Ph.PARKED ? 1.0 : 0.0;
    if (absf(c.door_w - want) < 0.001) return;
    c.door_w = move_toward(c.door_w, want, delta / 0.25);
    c.door.set_indexed('rotation:y', c.door_rest + DOOR_OPEN * c.door_w);
  }

  // ---------------------------------------------------------------- lane logic
  _in_lane(o, lane) {
    switch (o.phase) {
      case Ph.DRIVE:
        return o.lane === lane;
      case Ph.APPROACH:
      case Ph.STOP:
        return lane === 1;
      case Ph.REVERSE:
        return lane === 1 && o.root.position.z < Layout3.LANE_WEST_Z + LANE_BAND;
      case Ph.PULL_OUT:
        // Coming out into the lane: a block from its first metre (the
        // claim that let it out holds until it is a lane vehicle).
        return lane === 1;
      case Ph.WAIT_MERGE:
        return lane === 1 && o.merge_t >= MERGE_YIELD;
      case Ph.BUS_APPROACH:
      case Ph.BUS_STOP:
      case Ph.BUS_GO:
        return lane === 1;
      default:
        break;
    }
    return false;
  }

  /** A parker manoeuvring near its bay (followers keep clear of the whole swing,
   *  pull-outs included). */
  _is_parking_block(o) {
    if (o.slot < 0) return false;
    return o.phase === Ph.APPROACH || o.phase === Ph.STOP || o.phase === Ph.REVERSE || o.phase === Ph.PULL_OUT
      || (o.phase === Ph.DRIVE && o.signal_on)
      || (o.phase === Ph.WAIT_MERGE && o.merge_t >= MERGE_YIELD);
  }

  /** Speed to drive at behind whatever is ahead in the same lane. */
  _follow_target(c) {
    const lane = c.phase === Ph.DRIVE ? c.lane : 1;
    const x = c.root.position.x;
    const half = c.length * 0.5;
    let best_gap = INF;
    let lead_speed = SPEED;
    let claim_gap = INF;          // the nearest lane claim ahead (WAIT_MERGE)
    for (const v of this._active) {
      const o = v;
      if (o === c) continue;
      // Only vehicles ahead count (lane 0 drives +x, lane 1 -x). Checked
      // first because it is the cheapest test and every path below skips a
      // vehicle that is not ahead (build optimisation: about half the lane
      // checks per frame; same result, the tests below have no side effects).
      const ox = o.root.position.x;
      if (lane === 0 ? ox <= x : ox >= x) continue;
      // The stop bus vs a lorry of a bay whose manoeuvre crosses the stop:
      // it keeps clear of the whole pull-out (even before the lorry is in
      // the lane), and when it is itself already in that lorry's corridor
      // it drives on past its lane claim / stop point (the lorry waits for
      // it: _bus_blocks) - otherwise it respects them like everyone else.
      const conflict = c.stop_bus && o.slot >= 0 && this._bay_conflicts_stop(o.slot);
      const pull_block = conflict && o.phase === Ph.PULL_OUT;
      if (!pull_block && !this._in_lane(o, lane)) continue;
      if (conflict && (o.phase === Ph.WAIT_MERGE || o.phase === Ph.STOP) && this._overlaps_corridor(c, o.slot, o.length)) continue;
      let gap = INF;
      if (lane === 0) {
        gap = (ox - o.length * 0.5) - (x + half);
      } else {
        let edge = ox + o.length * 0.5;
        if (this._is_parking_block(o) || pull_block) edge = maxf(edge, Layout3.bay_x(o.slot) + BLOCK_MARGIN);
        gap = (x - half) - edge;
        if (o.phase === Ph.WAIT_MERGE) {
          // Already alongside a bay whose vehicle claims the lane: drive
          // on. Also when committed to / on the crossing where stopping
          // for the claim would leave it standing on the walk strip
          // (people would be stuck on the road behind it - QA
          // 2026-10-22), or a parker of bay 2 / 3 holding the crossing
          // on its way to its stop point: the pull-out waits for it
          // (_manoeuvre_clear).
          if (gap < -0.2 || this._ignores_claim(c, edge)) continue;
          claim_gap = minf(claim_gap, gap);
          continue;
        }
      }
      if (gap < best_gap) {
        best_gap = gap;
        if (this._is_parking_block(o) || pull_block) {
          lead_speed = 0.0;
        } else if (o.phase === Ph.DRIVE || o.phase === Ph.PULL_OUT || o.phase === Ph.BUS_APPROACH || o.phase === Ph.BUS_GO) {
          lead_speed = o.speed;
        } else {
          lead_speed = 0.0;
        }
      }
    }
    // A lane claim it is held by: obeyed - until it has stood CLAIM_PATIENCE s
    // (it then drives on through claims for CLAIM_IGNORE_S s; the lorry waits).
    if (claim_gap < best_gap) {
      if (c.impatient_t <= 0.0 && c.still_t >= CLAIM_PATIENCE) c.impatient_t = CLAIM_IGNORE_S;
      if (c.impatient_t <= 0.0) {
        best_gap = claim_gap;
        lead_speed = 0.0;
      }
    }
    // Story hold: the -X lane stops short of the father's car (only a vehicle
    // still wholly east of the window; one already in it drives on out).
    if (this.story_hold && lane === 1 && (c.phase === Ph.DRIVE || c.phase === Ph.BUS_GO)) {
      const hold_gap = (x - half) - STORY_HOLD_X.y;
      if (hold_gap >= -0.05 && hold_gap < best_gap) {
        best_gap = maxf(hold_gap, 0.0);
        lead_speed = 0.0;
      }
    }
    if (best_gap === INF) return SPEED;
    if (best_gap <= FOLLOW_GAP) return 0.0;
    return clampf(lead_speed + (best_gap - FOLLOW_GAP) * FOLLOW_K, 0.0, SPEED);
  }

  /** Story hold on / off (FatherVisits). */
  set_story_hold(on) {
    this.story_hold = on;
  }

  /** No vehicle on the road between the camera and the father's car: none
   *  overlapping STORY_HOLD_X along x within the lanes' z band, and none in
   *  the +X lane anywhere short of the window's east end (his way in). */
  story_view_clear() {
    for (const v of this._active) {
      const c = v;
      if (c.root === null) continue;
      const p = c.root.position;
      const r = c.length * 0.5 + 0.3;
      // The +X lane all the way from its entry: the father's car drives in on it.
      const x0 = absf(p.z - Layout3.LANE_EAST_Z) < 1.0 ? Layout3.TRAFFIC_X.x - 10.0 : STORY_HOLD_X.x;
      if (p.x + r < x0 || p.x - r > STORY_HOLD_X.y) continue;
      if (p.z < STORY_ROAD_Z.x || p.z > STORY_ROAD_Z.y) continue;
      return false;
    }
    return true;
  }

  _accel(c, target, delta) {
    const rate = target > c.speed ? ACCEL : BRAKE;
    c.speed = move_toward(c.speed, target, rate * delta);
  }

  // ---------------------------------------------------------------- body-extent checks
  /** Room for `c` to reverse into its bay (rev) / pull out of it along the
   *  curve p0 -> p1 -> p2: the curve's swept boxes (padded SWEEP_PAD_L/W, plus a
   *  run-out for a pull-out) touch no other body, now or where it can get to
   *  meanwhile:
   *   - another reverse-in / pull-out: its remaining curve;
   *   - a parker on its way to (or stopped at) its own reverse point: its
   *     reverse curve too, unless it is upstream and stops for this manoeuvre;
   *   - a moving -X lane vehicle upstream: stretched by its braking distance
   *     if it stops for this manoeuvre (`claimed`: the lane claim / a stopped
   *     parker holds the lane), else by everything it can drive meanwhile;
   *   - everything else (parked, waiting, standing, downstream): where it is.
   *  The +X lane never meets a manoeuvre (lane geometry). */
  _manoeuvre_clear(c, p0, p1, p2, rev, claimed) {
    const na = this._fill_sweep(this._sw_a, p0, p1, p2, rev, 0.0);
    const hl = c.length * 0.5 + SWEEP_PAD_L;
    const hw = c.width * 0.5 + SWEEP_PAD_W;
    const dur = rev ? REVERSE_TIME : PULL_TIME;
    const yield_line = Layout3.bay_x(c.slot) + BLOCK_MARGIN;
    // x extent of the sweep (quick rejects)
    let x0 = INF;
    let x1 = -INF;
    for (let k = 0; k < na; k++) {
      x0 = minf(x0, this._sw_a[k * 3]);
      x1 = maxf(x1, this._sw_a[k * 3]);
    }
    x0 -= hl + hw;
    x1 += hl + hw;
    // A pull-out that ends with its body over the crossing's walk strip (bay
    // 3; a lorry of bay 2) drives on over it: only with room beyond the strip
    // (as _xing_room) - else it would stand there, people stuck behind it.
    const strip = Traffic.XING_STRIP;
    if (!rev && p2.x - c.length * 0.5 < strip.y && p2.x + c.length * 0.5 > strip.x
      && !this._room_past_strip(c, p2.x)) {
      return false;
    }
    const cx_now = c.root.position.x;
    for (const v of this._active) {
      const o = v;
      if (o === c) continue;
      if (o.phase === Ph.DRIVE && o.lane === 0) continue;
      // (another pull-out that ends on the crossing, upstream: it goes first
      // when this one's lane block would stop it there)
      if (!rev && o.phase === Ph.PULL_OUT && o.p2.x > p0.x && this._pull_end_trapped(o, yield_line)) {
        return this._blocked(c, o, 'trap', 0.0);
      }
      const ohl = o.length * 0.5;
      const ohw = o.width * 0.5;
      const op = o.root.position;
      const ox = op.x;
      if (o.phase === Ph.REVERSE || o.phase === Ph.PULL_OUT) {
        const od = o.phase === Ph.REVERSE ? REVERSE_TIME : PULL_TIME;
        const nb = this._fill_sweep(this._sw_b, o.p0, o.p1, o.p2, o.phase === Ph.REVERSE, clampf(o.t / od, 0.0, 1.0));
        if (this._sweeps_hit(na, hl, hw, nb, ohl, ohw)) return this._blocked(c, o, 'sweep', 0.0);
        continue;
      }
      const lane_mover = o.phase === Ph.DRIVE || o.phase === Ph.APPROACH || o.phase === Ph.BUS_APPROACH || o.phase === Ph.BUS_GO;
      const upstream = lane_mover && ox > cx_now;
      // (a vehicle on / committed to the crossing that would have to stop
      // on its walk strip behind this pull-out: it goes first)
      if (upstream && !rev && this._ignores_claim(o, yield_line)) return this._blocked(c, o, 'trap', 0.0);
      // (one out of patience drives on through a pull-out's lane claim - not
      // past a parker standing at its reverse point)
      const stops = upstream && claimed && (rev || o.impatient_t <= 0.0) && (ox - ohl) - o.speed * o.speed / (2.0 * BRAKE) >= yield_line - 0.2;
      // A parker heading for its own reverse point (downstream of here, or
      // not stopping for us): keep clear of its reverse curve as well.
      if (o.slot >= 0 && (o.phase === Ph.STOP || o.phase === Ph.APPROACH || (o.phase === Ph.DRIVE && o.signal_on)) && !stops) {
        const q0 = o.phase === Ph.STOP ? op : new Vector3(o.stop_x, 0.0, Layout3.LANE_WEST_Z + PARK_KERB_SHIFT);
        const q1 = new Vector3(Layout3.bay_x(o.slot), 0.0, Layout3.LANE_WEST_Z);
        const nq = this._fill_sweep(this._sw_b, q0, q1, Layout3.bay_center(o.slot, o.length), true, 0.0);
        if (this._sweeps_hit(na, hl, hw, nq, ohl, ohw)) return this._blocked(c, o, 'parker', 0.0);
      }
      let ext = 0.0;
      if (upstream) ext = stops ? o.speed * o.speed / (2.0 * BRAKE) + 0.2 : o.speed * dur + 0.5;
      if (ox + ohl + ohw < x0 - ext || ox - ohl - ohw > x1 + ext) continue;
      // A vehicle standing in a neighbouring bay: the curves clear it by
      // 0.14 m+ (measured), so only a hair of padding there.
      const in_bay = o.phase === Ph.PARKED || o.phase === Ph.SETTLE || o.phase === Ph.LEAVING || o.phase === Ph.WAIT_MERGE;
      const phl = in_bay ? c.length * 0.5 + SWEEP_PAD_BAY : hl;
      const phw = in_bay ? c.width * 0.5 + SWEEP_PAD_BAY : hw;
      // its body stretched forward (-X, the lane's way) by ext
      const y = o.root.rotation.y;
      const cx = ox + cos(y) * ext * 0.5;
      const cz = op.z - sin(y) * ext * 0.5;
      for (let k = 0; k < na; k++) {
        if (Traffic._obb_hit(this._sw_a[k * 3], this._sw_a[k * 3 + 1], this._sw_a[k * 3 + 2], phl, phw, cx, cz, y, ohl + ext * 0.5, ohw)) {
          return this._blocked(c, o, 'body', ext);
        }
      }
    }
    return true;
  }

  /** A manoeuvre check failed on `o` (debug: remembered in c.why). -> false. */
  _blocked(c, o, rule, ext) {
    if (this.debug_overlaps) {
      c.why = fmt('%s %s %s@%.1f,%.1f v%.1f +%.1f', rule, o.model, dkeys(Ph)[o.phase], o.root.position.x, o.root.position.z, o.speed, ext);
    }
    return false;
  }

  /** Poses (x, z, yaw) along a reverse-in (rev) / pull-out curve from progress
   *  s0 to the end (`steps` intervals) into `buf` (pull-outs get a run-out pose
   *  past the end).
   *  Returns the pose count. */
  _fill_sweep(buf, p0, p1, p2, rev, s0, steps = SWEEP_N) {
    let n = 0;
    for (let k = 0; k < steps + 1; k++) {
      const s = lerpf(s0, 1.0, k / steps);
      let p;
      let yaw;
      if (rev) {
        const u = s * s * (3.0 - 2.0 * s);
        p = Traffic._bez(p0, p1, p2, u);
        yaw = Layout3.vehicle_yaw_of(Traffic._bez_tan(p0, p1, p2, u).neg());
      } else {
        const u2 = pow(s, 1.35);
        p = Traffic._bez(p0, p1, p2, u2);
        yaw = Layout3.vehicle_yaw_of(Traffic._bez_tan(p0, p1, p2, maxf(u2, 0.0001)));
      }
      buf[n * 3] = p.x;
      buf[n * 3 + 1] = p.z;
      buf[n * 3 + 2] = yaw;
      n += 1;
    }
    if (!rev) {
      buf[n * 3] = p2.x - SWEEP_RUN_OUT;
      buf[n * 3 + 1] = p2.z;
      buf[n * 3 + 2] = PI;
      n += 1;
    }
    return n;
  }

  /** Any pose of sweep A (_sw_a, half sizes ahl / ahw) touches any pose of
   *  sweep B (_sw_b). */
  _sweeps_hit(na, ahl, ahw, nb, bhl, bhw) {
    const reach = ahl + ahw + bhl + bhw;
    for (let i = 0; i < na; i++) {
      const ax = this._sw_a[i * 3];
      const az = this._sw_a[i * 3 + 1];
      for (let j = 0; j < nb; j++) {
        const bx = this._sw_b[j * 3];
        const bz = this._sw_b[j * 3 + 1];
        if (absf(ax - bx) > reach || absf(az - bz) > reach) continue;
        if (Traffic._obb_hit(ax, az, this._sw_a[i * 3 + 2], ahl, ahw, bx, bz, this._sw_b[j * 3 + 2], bhl, bhw)) return true;
      }
    }
    return false;
  }

  /** Per-frame guard of a manoeuvre: its next pose (padded GUARD_PAD) would
   *  touch another body it is closing in on. */
  _pose_blocked(c, p, yaw) {
    const hl = c.length * 0.5 + GUARD_PAD;
    const hw = c.width * 0.5 + GUARD_PAD;
    const cur = c.root.position;
    for (const v of this._active) {
      const o = v;
      if (o === c) continue;
      const reach = hl + hw + (o.length + o.width) * 0.5;
      const op = o.root.position;
      if (absf(p.x - op.x) > reach || absf(p.z - op.z) > reach) continue;
      if (!Traffic._obb_hit(p.x, p.z, yaw, hl, hw, op.x, op.z, o.root.rotation.y, o.length * 0.5, o.width * 0.5)) continue;
      const d_next = new Vector2(p.x - op.x, p.z - op.z).length_squared();
      const d_cur = new Vector2(cur.x - op.x, cur.z - op.z).length_squared();
      if (d_next < d_cur || !Traffic._obb_hit(cur.x, cur.z, c.root.rotation.y, hl, hw, op.x, op.z, o.root.rotation.y, o.length * 0.5, o.width * 0.5)) {
        return true;
      }
    }
    return false;
  }

  /** Stall breaker, per frame after the vehicle's tick: s manoeuvring without
   *  moving (STALL_PEOPLE_S: lets go of its area once; the forced flag ends
   *  with the manoeuvre). */
  _tick_stall(c, delta) {
    const manoeuvre = c.phase === Ph.STOP || c.phase === Ph.WAIT_MERGE || c.phase === Ph.REVERSE || c.phase === Ph.PULL_OUT;
    if (!manoeuvre) {
      c.stall_t = 0.0;
      c.stall_go = false;
    } else if (c.root.position.distance_squared_to(c.stall_pos) < 0.000001) {
      const was = c.stall_t;
      c.stall_t += delta;
      this.stall_max = maxf(this.stall_max, c.stall_t);
      if (was < STALL_PEOPLE_S && c.stall_t >= STALL_PEOPLE_S) {
        this.stall_breaks += 1;
        if (c.zone_on) this._zone_end(c);
      }
    } else {
      c.stall_t = 0.0;
    }
    if (this._stall_forcing === c && !c.stall_go) this._stall_forcing = null;
    c.stall_pos = c.root.position.copy();
  }

  /** Stalled STALL_PEOPLE_S s: it no longer waits for people's areas. */
  _stall_people(c) {
    return c.stall_go || c.stall_t >= STALL_PEOPLE_S;
  }

  /** Stalled STALL_FORCE_S s (and no other vehicle is being forced): it goes
   *  whatever is in the way, to the end of this manoeuvre. */
  _stall_force(c) {
    if (c.stall_go) return true;
    if (c.stall_t < STALL_FORCE_S || (this._stall_forcing !== null && this._stall_forcing !== c)) return false;
    c.stall_go = true;
    this._stall_forcing = c;
    this.stall_forces += 1;
    this.stall_desc = fmt('t %.0f %s %s bay %d @%.1f,%.1f after %.0f s', this._t, c.model, dkeys(Ph)[c.phase], c.slot,
      c.root.position.x, c.root.position.z, c.stall_t);
    return true;
  }

  _guard_wait(c, delta) {
    if (c.guard_t <= 0.0) this.guard_waits += 1;
    c.guard_t += delta;
    this.guard_max = maxf(this.guard_max, c.guard_t);
  }

  // ---------------------------------------------------------------- people outside (crossing, manoeuvres)
  /** Everyone outside the dhaba this frame, before the vehicles move: travellers
   *  on the street / crossing / lot (not the ones climbing into a vehicle) and
   *  the ambient villagers (_pp, _pd, _pw, _pt, _ps above). */
  _collect_people() {
    this._pn = 0;
    this._rn = 0;
    this._xn = 0;
    const paused = Game.sim_paused;
    for (const v of this.peds) {
      if (!is_instance_valid(v)) continue;
      const t = v;
      if (!t.visible || t.state === Traveller.S.GONE) continue;
      const p = t.position;
      if (p.z < Layout3.STORE_MAX.y) continue;
      if (this._pn >= OUT_PEOPLE) return;
      this._pp[this._pn] = p;
      const patience = t.state === Traveller.S.ARRIVING ? XING_PED_PATIENCE_IN : XING_PED_PATIENCE;
      this._pw[this._pn] = t.kerb_wait ? (t.kerb_wait_t >= patience ? 3 : 1) : (paused ? 2 : 0);
      this._pt[this._pn] = t;
      this._ps[this._pn] = t.road_speed();
      if (this._sort_person(p)) this._pd[this._pn] = t.walk_direction();
      this._pn += 1;
    }
    for (const v of this._walkers) {
      const w = v;
      if (!w.active || this._pn >= OUT_PEOPLE) continue;
      const wp = w.node.position;
      this._pp[this._pn] = wp;
      this._pd[this._pn] = new Vector3(w.dir, 0.0, 0.0);     // (villagers never cross)
      this._pw[this._pn] = w.halted ? 1 : 0;
      this._pt[this._pn] = null;
      this._ps[this._pn] = w.speed;
      this._sort_person(wp);
      this._pn += 1;
    }
  }

  /** Files person _pn (at p) in the road / crossing lists: a lane vehicle's body
   *  (+ PED_BODY_R + GUARD_PAD) never leaves z 10.25 .. 16.4 (the road list
   *  takes z 10.15 .. 16.45: not the bus-stop line nor the near villagers'
   *  line - per-frame cost, 2026-10-22 r2); the crossing rules
   *  look at x CROSSING_X +- (XING_MARGIN + PED_R), z within the kerb reach
   *  (only they need a walking direction, _pd). -> on the crossing list. */
  _sort_person(p) {
    if (p.z > Layout3.HIGHWAY_Z.x - 0.35 && p.z < Layout3.HIGHWAY_Z.y + 0.45) {
      this._ri[this._rn] = this._pn;
      this._rn += 1;
    }
    if (p.x >= Layout3.CROSSING_X.x - XING_MARGIN - PED_R && p.x <= Layout3.CROSSING_X.y + XING_MARGIN + PED_R
      && p.z > Layout3.HIGHWAY_Z.x - PED_R - PED_KERB_LOOK - PED_LOOK - 0.1
      && p.z < Layout3.HIGHWAY_Z.y + PED_R + PED_KERB_LOOK + PED_LOOK + 0.1) {
      this._xi[this._xn] = this._pn;
      this._xn += 1;
      return true;
    }
    return false;
  }

  /** z range a vehicle covers on the crossing (its body; at / leaving the stop
   *  also the lane it pulls back into). */
  _xing_band(c) {
    const hw = c.width * 0.5;
    const z = c.root.position.z;
    if (c.phase === Ph.BUS_STOP || c.phase === Ph.BUS_GO) {
      return new Vector2(minf(z, Layout3.LANE_WEST_Z) - hw, maxf(z, Layout3.LANE_WEST_Z) + hw);
    }
    return new Vector2(z - hw, z + hw);
  }

  /** Someone on the road part of the crossing on / near the lane band of `c`, or
   *  walking toward it (`in_band_only`: only on / near it - the stop bus about
   *  to pull away; it gives way at the line for the rest). */
  _xing_road_busy(c, in_band_only = false) {
    const band = this._xing_band(c);
    const pad = XING_Z_MARGIN + PED_R;
    const x0 = Layout3.CROSSING_X.x - XING_MARGIN - PED_R;
    const x1 = Layout3.CROSSING_X.y + XING_MARGIN + PED_R;
    const r0 = Layout3.HIGHWAY_Z.x - PED_R;
    const r1 = Layout3.HIGHWAY_Z.y + PED_R;
    for (let i = 0; i < this._xn; i++) {
      const k = this._xi[i];
      if (this._pt[k] == null) continue;
      const p = this._pp[k];
      if (p.x < x0 || p.x > x1 || p.z <= r0 || p.z >= r1) continue;
      if (p.z >= band.x - pad && p.z <= band.y + pad) return true;
      if (in_band_only) continue;
      const dz = this._pd[k].z;
      if ((p.z > band.y && dz < -0.01) || (p.z < band.x && dz > 0.01)) return true;
    }
    return false;
  }

  /** People on the crossing a vehicle `c` short of it must give way to:
   *   2 - someone on the road part on / near its lane band, or walking toward it
   *       and still in it when `c` could get to his walk line (at SPEED,
   *       XING_SAFE_T s to spare; while the sim is paused, whenever he walks
   *       toward it);
   *   1 - (with `kerb`) no one like that, but someone at a kerb who wants to
   *       cross - walking up to step off, or standing there (XING_PED_PATIENCE
   *       s for the -X lane, where the lot's and the bus stop's traffic queues)
   *       - and would be in its band when `c` could get there;
   *   0 - nobody: it drives on (those further off cross behind it).
   *  A vehicle that gets there only after they have crossed its band does not
   *  brake for them (a driver's judgement, not a dead stop for everyone). */
  _xing_conflict(c, kerb) {
    const band = this._xing_band(c);
    const pad = XING_Z_MARGIN + PED_R;
    const b0 = band.x - pad;
    const b1 = band.y + pad;
    const x0 = Layout3.CROSSING_X.x - XING_MARGIN - PED_R;
    const x1 = Layout3.CROSSING_X.y + XING_MARGIN + PED_R;
    const r0 = Layout3.HIGHWAY_Z.x - PED_R;
    const r1 = Layout3.HIGHWAY_Z.y + PED_R;
    const hx = c.length * 0.5;
    const east = this._drives_east(c);
    const cx = c.root.position.x;
    let res = 0;
    for (let i = 0; i < this._xn; i++) {
      const k = this._xi[i];
      if (this._pt[k] == null) continue;
      const p = this._pp[k];
      if (p.x < x0 || p.x > x1) continue;
      // earliest it could reach his walk line (it may speed up to SPEED)
      const d_line = east ? ((p.x - PED_BODY_R) - (cx + hx)) : ((cx - hx) - (p.x + PED_BODY_R));
      const t_c = maxf(0.0, d_line) / SPEED;
      const dz = this._pd[k].z;
      const vp = maxf(0.3, this._ps[k]);
      if (p.z > r0 && p.z < r1) {
        if (p.z >= b0 && p.z <= b1) return 2;
        const toward = (p.z > b1 && dz < -0.01) || (p.z < b0 && dz > 0.01);
        if (!toward) continue;
        if (this._pw[k] === 2) return 2;
        const t_out = (dz > 0.0 ? (b1 - p.z) : (p.z - b0)) / vp;
        if (t_c < t_out + XING_SAFE_T) return 2;
        continue;
      }
      // (the near lane stops for anyone waiting at once; the far lane - the
      // lot's and the bus stop's - after XING_PED_PATIENCE s)
      if (!kerb || res === 1 || this._pw[k] === 2 || (this._pw[k] === 1 && !this._drives_east(c))) continue;
      const reach = this._pw[k] === 0 ? PED_KERB_LOOK : PED_KERB_LOOK + PED_LOOK;
      const up = (p.z <= r0 && dz > 0.01 && r0 - p.z <= reach) || (p.z >= r1 && dz < -0.01 && p.z - r1 <= reach);
      if (!up) continue;
      const t_out2 = (dz > 0.0 ? (b1 - p.z) : (p.z - b0)) / vp;
      if (t_c < t_out2 + XING_SAFE_T) res = 1;
    }
    return res;
  }

  /** Once per frame: is the crossing shut to people anyway (_xing_shut: then
   *  vehicles do not stop for people at the kerbs); the vehicles' turn (a vehicle held
   *  at the line by people XING_MAX_HOLD s, not within XING_PED_MIN s of the
   *  last turn) and its end (XING_VEH_MIN s and no vehicle waiting at the line
   *  any more, or XING_VEH_MAX s). */
  _tick_crossing(delta) {
    this._xing_open = !this._xing_shut();
    this._xing_phase_t += delta;
    if (this._xing_veh) {
      if ((this._xing_phase_t >= XING_VEH_MIN && !this._xing_queue()) || this._xing_phase_t >= XING_VEH_MAX) {
        this._xing_veh = false;
        this._xing_phase_t = 0.0;
      }
      return;
    }
    if (this._xing_phase_t < XING_PED_MIN) return;
    for (const v of this._active) {
      const c = v;
      if (c.xing_ped && c.xing_wait >= (this._drives_east(c) ? XING_MAX_HOLD_NEAR : XING_MAX_HOLD)) {
        this._xing_veh = true;
        this._xing_phase_t = 0.0;
        this.debug_veh_turns += 1;
        for (const w of this._active) w.xing_wait = 0.0;
        return;
      }
    }
  }

  /** The crossing is shut to people for a while whatever the approaching
   *  vehicles do: the vehicles' turn, a manoeuvre area over the walk strip, or
   *  a vehicle standing / manoeuvring on it (not a lane vehicle driving over).
   *  Vehicles then do not stop for people at the kerbs (they could not go). */
  _xing_shut() {
    if (this._xing_veh) return true;
    for (const v of this._active) {
      const c = v;
      if ((c.zone_on && c.zone_xing) || (!this._xing_mover(c) && this._body_on_strip(c))) return true;
    }
    return false;
  }

  /** A vehicle still waits at / just short of the crossing (vehicles' turn). */
  _xing_queue() {
    for (const v of this._active) {
      const c = v;
      if (!this._xing_mover(c) || c.speed >= 1.2) continue;
      const d = this._xing_dist(c);
      if (d >= 0.0 && d <= XING_QUEUE_D && (c.park_xing || this._xing_room(c))) return true;
    }
    return false;
  }

  /** A vehicle that drives over the crossing along its lane (not a stop bus on
   *  its way to the stop: the crossing is beyond the stop). */
  _xing_mover(c) {
    if (c.phase === Ph.DRIVE) return !c.stop_bus;
    return c.phase === Ph.APPROACH || c.phase === Ph.BUS_GO;
  }

  _drives_east(c) {
    return c.phase === Ph.DRIVE && c.lane === 0;
  }

  /** Metres from the vehicle's nose to the near edge of the crossing footprint
   *  along its way (< 0: nose in it); INF once its tail is past it. */
  _xing_dist(c) {
    const half = c.length * 0.5;
    const x = c.root.position.x;
    const lo = Layout3.CROSSING_X.x - XING_MARGIN;
    const hi = Layout3.CROSSING_X.y + XING_MARGIN;
    if (this._drives_east(c)) {
      if (x - half > hi) return INF;
      return lo - (x + half);
    }
    if (x + half < lo) return INF;
    return (x - half) - hi;
  }

  /** Distance from the line inside which a vehicle at `v` m/s "goes": people
   *  would need it to brake harder than XING_PED_BRAKE (after XING_REACT s, with
   *  XING_COMMIT_PAD to spare) to stop for them. */
  static _commit_dist(v) {
    return v * v / (2.0 * XING_PED_BRAKE) + v * XING_REACT + XING_COMMIT_PAD + XING_STOP_GAP;
  }

  /** A -X lane vehicle `c` brought to a stop by a block whose edge is at x =
   *  `edge` (a lane claim, a pull-out) would stand with its body over the
   *  crossing's walk strip (XING_STRIP): it is committed to / on the crossing
   *  or cannot stop short of it, and cannot stop short of the strip either
   *  (it would brake to edge + FOLLOW_GAP, or as hard as BRAKE allows). One
   *  that can still stop at the line stops there instead (_xing_room: no room). */
  _would_trap(c, edge) {
    if (!this._xing_mover(c) || this._drives_east(c)) return false;
    const d = this._xing_dist(c);
    if (d === INF) return false;
    const brake = c.speed * c.speed / (2.0 * BRAKE);
    if (!c.xing_go && d >= 0.0 && brake <= d) return false;
    const nose = c.root.position.x - c.length * 0.5;
    let stop_nose = edge + FOLLOW_GAP;
    if (nose - brake < stop_nose) stop_nose = nose - brake;
    const strip = Traffic.XING_STRIP;
    return stop_nose < strip.y && stop_nose + c.length > strip.x;
  }

  /** A lane claim by lorry `c` (in its bay) could bring a -X lane vehicle to a
   *  stop with its body - or the body of one following it - over the walk
   *  strip: its bay's yield line lies just past the crossing (bays 0, 1) and a
   *  vehicle is committed to / on the crossing or between it and that line. */
  _claim_would_trap(c) {
    const edge = Layout3.bay_x(c.slot) + BLOCK_MARGIN;
    const strip = Traffic.XING_STRIP;
    if (edge - 0.2 > strip.y + FOLLOW_GAP) return false;
    for (const v of this._active) {
      const o = v;
      if (o === c || !this._xing_mover(o) || this._drives_east(o)) continue;
      const nose = o.root.position.x - o.length * 0.5;
      if (o.xing_go && this._xing_dist(o) !== INF) return true;
      if (nose > edge - 0.2 && nose < strip.y + FOLLOW_GAP) return true;
    }
    return false;
  }

  /** Pull-out `o` (under way) ends at o.p2, then drives on down the -X lane:
   *  a lane block whose edge is at `edge` would stop it with its body over the
   *  walk strip. */
  _pull_end_trapped(o, edge) {
    const nose = o.p2.x - o.length * 0.5;
    let stop_nose = edge + FOLLOW_GAP;
    const brake = SPEED * SPEED / (2.0 * BRAKE);
    if (nose - brake < stop_nose) stop_nose = nose - brake;
    const strip = Traffic.XING_STRIP;
    return stop_nose < strip.y && stop_nose + o.length > strip.x;
  }

  /** Room for pull-out `c` (ending at x_end in the -X lane) to drive on until
   *  its tail is past the walk strip: nothing ahead in the lane standing / no
   *  parking block (with its margin) short of that; a lane claim does not count
   *  (it drives on through one, _ignores_claim, and the claim waits for it). */
  _room_past_strip(c, x_end) {
    const need = Traffic.XING_STRIP.x - c.length;
    for (const v of this._active) {
      const o = v;
      if (o === c || o.phase === Ph.WAIT_MERGE || !this._in_lane(o, 1) || o.root.position.x >= x_end) continue;
      let edge = o.root.position.x + o.length * 0.5;
      const block = this._is_parking_block(o);
      if (block) edge = maxf(edge, Layout3.bay_x(o.slot) + BLOCK_MARGIN);
      if ((o.speed < 1.0 || block) && edge + FOLLOW_GAP > need) {
        if (this.debug_overlaps) c.why = fmt('no room past the crossing: %s %s', o.model, dkeys(Ph)[o.phase]);
        return false;
      }
    }
    return true;
  }

  /** -X lane vehicle `c` drives on through a lane claim whose edge is at
   *  `edge` (_follow_target): it would be trapped on the walk strip
   *  (_would_trap), or it is a parker of bay 2 / 3 that holds the crossing on
   *  its way to a stop point beyond the claim's edge (it would stand on the
   *  crossing, holding it). */
  _ignores_claim(c, edge) {
    if (c.park_xing && c.slot >= 0 && c.xing_go && (c.phase === Ph.DRIVE || c.phase === Ph.APPROACH)
      && c.stop_x - c.length * 0.5 < edge + FOLLOW_GAP) {
      return true;
    }
    return this._would_trap(c, edge);
  }

  /** Room for the whole vehicle beyond the crossing (never stop on it): the
   *  vehicle ahead is moving or stands clear of it by this one's length. A lorry
   *  still in its bay claiming the lane counts only while this vehicle has not
   *  reached its yield line yet: once alongside, the lorry's pull-out is not
   *  clear and it waits (as in _follow_target) - counting it here made the two
   *  wait for each other (QA deadlock). */
  _xing_room(c) {
    const east = this._drives_east(c);
    const lane = east ? 0 : 1;
    const x = c.root.position.x;
    const half = c.length * 0.5;
    const lo = Layout3.CROSSING_X.x - XING_MARGIN;
    const hi = Layout3.CROSSING_X.y + XING_MARGIN;
    for (const v of this._active) {
      const o = v;
      if (o === c || !this._in_lane(o, lane)) continue;
      const ox = o.root.position.x;
      if (east) {
        if (ox <= x) continue;
        if (o.speed < 1.0 && ox - o.length * 0.5 < hi + c.length + FOLLOW_GAP) return false;
      } else {
        if (ox >= x) continue;
        let edge = ox + o.length * 0.5;
        if (this._is_parking_block(o)) edge = maxf(edge, Layout3.bay_x(o.slot) + BLOCK_MARGIN);
        if (o.phase === Ph.WAIT_MERGE) {
          if ((x - half) - edge < -0.2 || c.impatient_t > 0.0) continue;
          // (stood at the line CLAIM_PATIENCE s: it drives on through it)
          if (c.still_t >= CLAIM_PATIENCE && c.speed < 0.3 && (x - half) - hi < XING_HOLD_DIST) {
            c.impatient_t = CLAIM_IGNORE_S;
            continue;
          }
        }
        if ((o.speed < 1.0 || this._is_parking_block(o)) && edge > lo - c.length - FOLLOW_GAP) return false;
      }
    }
    return true;
  }

  _xing_release(c) {
    c.xing_go = false;
    c.xing_wait = 0.0;
  }

  /** EVERY VEHICLE GIVES WAY at the zebra crossing: speed limit (INF = none) for
   *  `c` moving along its lane. While someone on the road is on / near / walking
   *  toward its lane band (and it can still stop at all), or someone walks up to
   *  a kerb to step off and it has not committed yet (Car.xing_go: closer than
   *  _commit_dist, people wait for it), or there is no room beyond it, it brakes
   *  smoothly (XING_SOFT_BRAKE) to stop XING_STOP_GAP short of the footprint;
   *  once its nose is in, it drives on through. Held at the line by people it
   *  counts toward the vehicles' turn (xing_wait). A parker whose reverse-in
   *  uses the crossing (bays 2 and 3: Car.park_xing) drives onto it only as
   *  _parker_enter allows. */
  _xing_target(c, delta) {
    if (c.stop_bus && c.phase === Ph.DRIVE) return INF;
    if (!c.xing_go && absf(c.root.position.x - Traffic.XING_CX) > XING_LOOK + MAX_HALF_LEN + 3.0) {
      return INF;      // (far from it: nothing to decide)
    }
    const d = this._xing_dist(c);
    if (d === INF) {
      this._xing_release(c);
      return INF;
    }
    if (d < 0.0) {
      c.xing_go = true;
      c.xing_wait = 0.0;
      return INF;
    }
    if (d > XING_LOOK) return INF;
    const v = c.speed;
    let stop = false;
    let held = false;
    const conflict = this._xing_conflict(c, this._xing_open && !c.xing_go);
    if (conflict === 2) {
      stop = v * v / (2.0 * BRAKE) <= d;     // (still able to stop short of it)
      held = true;
    } else if (conflict === 1) {
      stop = true;
      held = true;
    } else if (c.park_xing && c.slot >= 0) {
      // (it decides before it would commit: _parker_enter alone lets it on)
      if (!c.xing_go && d <= Traffic._commit_dist(v) + 1.0) {
        stop = !this._parker_enter(c);
        held = stop;
      }
    } else if (!this._xing_room(c)) {
      stop = v * v / (2.0 * BRAKE) <= d;
    }
    if (!stop) {
      if (!c.xing_go && d <= Traffic._commit_dist(v) && !(c.park_xing && c.slot >= 0)) c.xing_go = true;
      c.xing_wait = 0.0;
      c.xing_ped = false;
      return INF;
    }
    if (v < 0.5) c.xing_go = false;
    if (v < 0.3 && d < XING_HOLD_DIST) {
      // (seconds it stood at the line for room beyond count too: once
      // people hold it, the vehicles' turn may come at once)
      c.xing_wait += delta;
      c.xing_ped = held;
      if (held) this.debug_hold_max = maxf(this.debug_hold_max, c.xing_wait);
    } else if (!held) {
      c.xing_wait = 0.0;
      c.xing_ped = false;
    }
    return sqrt(2.0 * XING_SOFT_BRAKE * maxf(0.0, d - XING_STOP_GAP));
  }

  /** A parker of bay 2 / 3 at its decision point short of the crossing (its stop
   *  point is on / by the walk strip and its reverse curve sweeps it): it drives
   *  on only when the lane up to its stop point is free (_stop_point_free),
   *  nobody is on the road part of the crossing and its whole manoeuvre area
   *  (stop point + reverse curve) is empty of people; it then holds that area
   *  (zone_commit: people keep out until it has reversed in) and goes
   *  (xing_go). Otherwise it stops at the line (claiming the area, one claim at
   *  a time, so it empties once the lane is free). -> may drive on. */
  _parker_enter(c) {
    if (!this._stop_point_free(c)) return false;
    this._zone_fill(c, new Vector3(c.stop_x, 0.0, Layout3.LANE_WEST_Z + PARK_KERB_SHIFT),
      new Vector3(Layout3.bay_x(c.slot), 0.0, Layout3.LANE_WEST_Z), Layout3.bay_center(c.slot, c.length), true);
    if (this._zone_people_clear(c, true)) {
      if (this._zone_claim === c) this._zone_claim = null;
      c.zone_on = true;
      c.zone_commit = true;
      c.zone_t = 0.0;
      c.xing_go = true;
      return true;
    }
    if (c.speed < 0.3) this._zone_try_claim(c);
    return false;
  }

  /** Nothing ahead in the -X lane keeps parker `c` from its stop point (a
   *  vehicle standing there, another parker's manoeuvre with its margin, or a
   *  lorry in its bay claiming the lane short of it - one it has not drawn
   *  alongside yet: it pulls out first):
   *  else holding the crossing for it would only make people wait. */
  _stop_point_free(c) {
    const nose = c.stop_x - c.length * 0.5;
    const cx = c.root.position.x;
    for (const v of this._active) {
      const o = v;
      if (o === c || !this._in_lane(o, 1) || o.root.position.x >= cx) continue;
      let edge = o.root.position.x + o.length * 0.5;
      if (this._is_parking_block(o)) edge = maxf(edge, Layout3.bay_x(o.slot) + BLOCK_MARGIN);
      // (a lane claim in the way: it pulls out first - once this one holds
      // the crossing it would drive on through the claim, _ignores_claim)
      if (o.phase === Ph.WAIT_MERGE) {
        if (edge + FOLLOW_GAP > nose && (cx - c.length * 0.5) - edge >= -0.2) return false;
        continue;
      }
      if (o.speed < 1.0 && edge > nose - FOLLOW_GAP) return false;
    }
    return true;
  }

  /** A person at (px, pz) walking across at `vp` m/s (dz: +1 from the near
   *  side, -1 from the far side) may not step off the kerb now: the vehicles'
   *  turn; a manoeuvre area over the walk strip (under way / held / claimed)
   *  that will not be off it in time; or a vehicle that will not stop for him -
   *  one that goes (xing_go) / could not stop at the line in time, or stands /
   *  manoeuvres on the crossing - would be over his walk line (x = px) while he
   *  crosses its lane band (XING_SAFE_T s to spare; one slower than 1 m/s
   *  counts as staying there). A vehicle that can still stop gives way to him
   *  once he steps off. */
  _xing_closed_for(px, pz, dz, vp) {
    if (this._xing_veh) {
      if (this.debug_overlaps) this.debug_why = "xing: vehicles' turn";
      return true;
    }
    // (his walk line across: he walks straight over at this x)
    const sx0 = px - PED_BODY_R - XING_GAP_PAD;
    const sx1 = px + PED_BODY_R + XING_GAP_PAD;
    const v_p = maxf(0.5, vp);
    for (const v of this._active) {
      const c = v;
      if (c.zone_on && c.zone_xing && !this._zone_passes(c, pz, dz, v_p)
        && !(c.phase !== Ph.REVERSE && c.phase !== Ph.PULL_OUT && this._in_zone(c, px, pz))) {
        // (someone caught in an area claimed / held before its manoeuvre
        // starts walks on out of it - over the crossing too, it waits
        // for him: before, the claim that closed the crossing kept him in
        // its own area until it timed out)
        if (this.debug_overlaps) this.debug_why = fmt('xing: area of %s %s', c.model, dkeys(Ph)[c.phase]);
        return true;
      }
      const mover = this._xing_mover(c);
      let goes = false;
      if (mover) {
        const d = this._xing_dist(c);
        if (d === INF) continue;
        goes = d < 0.0 || c.xing_go || (c.speed > 0.5 && c.speed * c.speed / (2.0 * XING_SOFT_BRAKE) + XING_STOP_GAP > d);
        if (!goes && d > XING_LOOK) continue;
        if (goes && c.park_xing && c.slot >= 0 && (c.phase === Ph.DRIVE || c.phase === Ph.APPROACH)) {
          // (a parker of bay 2 / 3 stops on the crossing: as if standing there)
          if (this.debug_overlaps) this.debug_why = fmt('xing: parker %s', c.model);
          return true;
        }
        if (goes && !this._drives_east(c) && c.xroom_f !== this._frame) {
          c.xroom = this._xing_room(c);
          c.xroom_f = this._frame;
        }
        if (goes && !this._drives_east(c) && !c.xroom) {
          // (it might come to rest on the crossing: as if standing there)
          if (this.debug_overlaps) this.debug_why = fmt('xing: no room %s', c.model);
          return true;
        }
      }
      const y = c.root.rotation.y;
      const hx = absf(cos(y)) * c.length * 0.5 + absf(sin(y)) * c.width * 0.5;
      const cp = c.root.position;
      const x = cp.x;
      if (!goes && !(x + hx > sx0 && x - hx < sx1 && this._body_on_strip(c))) continue;
      // his time window in its band (body z +- half width, + PED_BODY_R +
      // XING_GAP_PAD, + PED_LOOK: he stands that far short of a body in his
      // way - on the road, if he got there too soon)
      const hz = absf(sin(y)) * c.length * 0.5 + absf(cos(y)) * c.width * 0.5 + PED_BODY_R + XING_GAP_PAD + PED_LOOK;
      let b0 = cp.z - hz;
      const b1 = cp.z + hz;
      if (c.phase === Ph.BUS_GO) b0 = minf(b0, Layout3.LANE_WEST_Z - c.width * 0.5 - PED_BODY_R - XING_GAP_PAD);
      let t_in;
      let t_out;
      if (dz > 0.0) {
        t_in = (b0 - pz) / v_p;
        t_out = (b1 - pz) / v_p;
      } else {
        t_in = (pz - b1) / v_p;
        t_out = (pz - b0) / v_p;
      }
      if (t_out < 0.0) continue;
      t_in = maxf(0.0, t_in);
      if (!mover || c.speed < 1.0) {
        if (this.debug_overlaps) this.debug_why = fmt('xing: standing %s %s', c.model, dkeys(Ph)[c.phase]);
        return true;          // standing / manoeuvring over the strip, or crawling
      }
      // its time over his walk line at its speed (at most SPEED on the way in)
      let d_in;
      let d_out;
      if (this._drives_east(c)) {
        d_in = sx0 - (x + hx);
        d_out = sx1 - (x - hx);
      } else {
        d_in = (x - hx) - sx1;
        d_out = (x + hx) - sx0;
      }
      if (d_out <= 0.0) continue;
      const tv_in = maxf(0.0, d_in) / SPEED;
      const tv_out = d_out / c.speed;
      if (tv_in < t_out + XING_SAFE_T && tv_out > t_in - XING_SAFE_T) {
        if (this.debug_overlaps) this.debug_why = fmt('xing: going %s lane %d', c.model, this._drives_east(c) ? 0 : 1);
        return true;
      }
    }
    return false;
  }

  /** A manoeuvre under way over the walk strip will be off it before someone
   *  stepping off at (pz, walking dz at vp) reaches the z range it covers there,
   *  or he will be through that range before it gets there (XING_SAFE_T s
   *  either way; a manoeuvre is never held up once under way but by its
   *  guards). A claimed / held area that has not started: no. */
  _zone_passes(c, pz, dz, vp) {
    if ((c.phase !== Ph.REVERSE && c.phase !== Ph.PULL_OUT) || c.zone_xk.x < 0) return false;
    const step = (c.phase === Ph.REVERSE ? REVERSE_TIME : PULL_TIME) / ZONE_N;
    const t_first = this._zone_pose_t(c, c.zone_xk.x) - step;
    const t_last = this._zone_pose_t(c, c.zone_xk.y) + step;
    const b0 = c.zone_xz.x;
    const b1 = c.zone_xz.y;
    const t_in = (dz > 0.0 ? (b0 - pz) : (pz - b1)) / vp;
    const t_out = (dz > 0.0 ? (b1 - pz) : (pz - b0)) / vp;
    if (t_out < 0.0) return true;
    // (a pull-out that ends on the strip drives on over it at its own pace:
    // only before it gets there - after, the crossing rules for a lane
    // vehicle take over)
    if (c.phase === Ph.PULL_OUT && c.zone_xk.y >= ZONE_N) return t_out + XING_SAFE_T < t_first;
    return maxf(0.0, t_in) > t_last + XING_SAFE_T || t_out + XING_SAFE_T < t_first;
  }

  /** (debug) Why the crossing is closed to people now ("" = open). */
  debug_xing_closed_why() {
    if (this._xing_veh) return fmt("vehicles' turn %.1f s", this._xing_phase_t);
    for (const v of this._active) {
      const c = v;
      const tag = fmt('%s %s slot %d @%.1f,%.1f v%.1f', c.model, dkeys(Ph)[c.phase], c.slot, c.root.position.x, c.root.position.z, c.speed);
      if (c.zone_on && c.zone_xing) {
        return 'area of ' + tag + (c.zone_commit ? fmt(' (commit %.1f s)', c.zone_t) : fmt(' (claim %.1f s)', c.zone_t));
      }
      if (this._body_on_strip(c)) return 'body of ' + tag;
      if (!this._xing_mover(c)) continue;
      const d = this._xing_dist(c);
      if (d === INF || d < 0.0 || d > XING_LOOK) continue;
      if (c.xing_go || (c.speed > 0.5 && c.speed * c.speed / (2.0 * XING_SOFT_BRAKE) + XING_STOP_GAP > d)) {
        return fmt('coming %s d %.1f go %s', tag, d, c.xing_go);
      }
    }
    return '';
  }

  /** The vehicle's body (its x / z bounds) covers part of the crossing's walk
   *  strip on the road (grown by PED_BODY_R). */
  _body_on_strip(c) {
    const y = c.root.rotation.y;
    const cy = absf(cos(y));
    const sy = absf(sin(y));
    const hx = cy * c.length * 0.5 + sy * c.width * 0.5;
    const hz = sy * c.length * 0.5 + cy * c.width * 0.5;
    const p = c.root.position;
    return p.x + hx > Layout3.CROSSING_X.x - XING_PED_X - PED_BODY_R && p.x - hx < Layout3.CROSSING_X.y + XING_PED_X + PED_BODY_R
      && p.z + hz > Layout3.HIGHWAY_Z.x && p.z - hz < Layout3.HIGHWAY_Z.y;
  }

  /** A person at `pos` walking toward `to` must stand now (Traveller calls this
   *  every frame while walking; `t` = him):
   *   - stepping off a kerb of the crossing (onto the road on the near side;
   *     over Layout3.FAR_KERB_Z on the far side) while it is closed
   *     (_xing_closed) - nobody stops ON the road: once past the kerb he walks
   *     on across and the vehicles wait for him;
   *   - his next step enters a manoeuvre area he is not in yet, or the body of a
   *     vehicle he is not touching yet (_ped_blocked). */
  ped_must_wait(pos, to, t = null) {
    if (pos.z < Layout3.STORE_MAX.y - 0.3) return false;
    const dx = to.x - pos.x;
    const dz = to.z - pos.z;
    const l = sqrt(dx * dx + dz * dz);
    if (l < 0.0001) return false;
    const nx = pos.x + dx / l * PED_LOOK;
    const nz = pos.z + dz / l * PED_LOOK;
    if (this._xing_step_off(pos.x, pos.z, nx, nz) && this._xing_closed_for(pos.x, pos.z, signf(dz), t !== null ? t.road_speed() : 2.1)) {
      return true;
    }
    return this._ped_blocked(pos.x, pos.z, nx, nz, t);
  }

  /** A step from (px, pz) to (nx, nz) leaves a kerb of the crossing: onto the
   *  road from the near pavement, or over the far kerb line (Layout3.FAR_KERB_Z,
   *  clear of every bay's manoeuvre area) or onto the road from the far side. */
  _xing_step_off(px, pz, nx, nz) {
    const cx0 = Layout3.CROSSING_X.x - XING_MARGIN - PED_R - PED_LOOK;
    const cx1 = Layout3.CROSSING_X.y + XING_MARGIN + PED_R + PED_LOOK;
    if (px < cx0 || px > cx1) return false;
    const r0 = Layout3.HIGHWAY_Z.x - PED_R;
    if (pz <= r0 && nz > r0) return true;
    // (on the far side also at the road's edge itself: someone held between
    // the kerb line and the road - at a manoeuvre area's edge - looks again)
    const r1 = Layout3.HIGHWAY_Z.y + PED_R;
    return (pz >= Layout3.FAR_KERB_Z && nz < Layout3.FAR_KERB_Z) || (pz >= r1 && nz < r1);
  }

  /** The step from (px, pz) to (nx, nz) enters a manoeuvre area (under way /
   *  held / claimed) the person is not in yet, or comes into / deeper into the
   *  body (+ PED_BODY_R + 5 cm) of a vehicle - one on the road, manoeuvring or
   *  standing at the bus stop (vehicles standing in their bays do not count:
   *  the lot's walkways run between them; bus riders walk up to the stop bus's
   *  door). */
  _ped_blocked(px, pz, nx, nz, t) {
    const r = PED_BODY_R + 0.05;
    // (on the road he walks on across: a manoeuvre over the crossing only
    // starts with nobody on it, its claim only keeps the kerbs)
    const on_road = pz > Layout3.HIGHWAY_Z.x && pz < Layout3.HIGHWAY_Z.y;
    const n = this._active.size();
    for (let i = 0; i < n; i++) {
      if (i < this._boxes_n && (nx < this._boxes[i * 4] || nx > this._boxes[i * 4 + 1] || nz < this._boxes[i * 4 + 2] || nz > this._boxes[i * 4 + 3])) {
        continue;
      }
      const c = this._active[i];
      if (c.zone_on && !on_road && this._in_zone(c, nx, nz) && !this._in_zone(c, px, pz)) {
        if (this.debug_overlaps) this.debug_why = fmt('area edge %s %s bay %d', c.model, dkeys(Ph)[c.phase], c.slot);
        return true;
      }
      if (c.slot >= 0 && (c.phase === Ph.PARKED || c.phase === Ph.SETTLE || c.phase === Ph.LEAVING || c.phase === Ph.WAIT_MERGE)) continue;
      if (c.phase === Ph.BUS_STOP && t !== null && t.bus_rider) continue;
      const cp = c.root.position;
      if (absf(cp.x - nx) > c.length * 0.5 + c.width * 0.5 + r || absf(cp.z - nz) > c.length * 0.5 + c.width * 0.5 + r) continue;
      const y = c.root.rotation.y;
      const ux = cos(y);
      const uz = -sin(y);
      const dn = Traffic._box_depth(nx - cp.x, nz - cp.z, ux, uz, c.length * 0.5 + r, c.width * 0.5 + r);
      if (dn >= 0.0 && dn > Traffic._box_depth(px - cp.x, pz - cp.z, ux, uz, c.length * 0.5 + r, c.width * 0.5 + r) + 0.001) {
        if (this.debug_overlaps) this.debug_why = fmt('body %s %s', c.model, dkeys(Ph)[c.phase]);
        return true;      // (closer to it, or deeper in: he may only step away)
      }
    }
    return false;
  }

  /** Per active vehicle: the bounds a person's next step must be inside to meet
   *  its body (+ PED_BODY_R + 5 cm) or its manoeuvre area (_ped_blocked's quick
   *  reject). */
  _refresh_boxes() {
    const n = this._active.size();
    if (this._boxes.size() < n * 4) this._boxes.resize(n * 8);
    const r = PED_BODY_R + 0.05;
    this._zones_on.clear();
    for (let i = 0; i < n; i++) {
      const c = this._active[i];
      if (c.zone_on) this._zones_on.append(c);
      const p = c.root.position;
      const e = c.length * 0.5 + c.width * 0.5 + r;
      let x0 = p.x - e;
      let x1 = p.x + e;
      let z0 = p.z - e;
      let z1 = p.z + e;
      if (c.zone_on) {
        const zb_end = c.zone_box.end;
        x0 = minf(x0, c.zone_box.position.x);
        x1 = maxf(x1, zb_end.x);
        z0 = minf(z0, c.zone_box.position.y);
        z1 = maxf(z1, zb_end.y);
      }
      this._boxes[i * 4] = x0;
      this._boxes[i * 4 + 1] = x1;
      this._boxes[i * 4 + 2] = z0;
      this._boxes[i * 4 + 3] = z1;
    }
    this._boxes_n = n;
  }

  /** No vehicle on the crossing, none coming that goes or is near it (every
   *  one could still stop softly, 3 m to spare), no manoeuvre area over it:
   *  someone may be put on the road there right now (Sim.prewarm) - the
   *  vehicles stop for him. */
  crossing_quiet() {
    if (this._xing_veh) return false;
    for (const v of this._active) {
      const c = v;
      if ((c.zone_on && c.zone_xing) || this._body_on_strip(c)) return false;
      if (this._xing_mover(c)) {
        const d = this._xing_dist(c);
        if (d !== INF && (c.xing_go || d < Traffic._commit_dist(c.speed) + 3.0)) return false;
      }
    }
    return true;
  }

  /** Someone at `p` is inside a manoeuvre area that is on (claimed / held /
   *  under way): he hurries on out of it (Traveller, villagers). */
  in_area_on(p) {
    for (const v of this._zones_on) {
      const c = v;
      if (c.zone_on && this._in_zone(c, p.x, p.z)) return true;
    }
    return false;
  }

  /** A rider about to step down at `p` (a parked vehicle's door, the bus door)
   *  waits: a manoeuvre area (under way / held / claimed) covers the spot; so
   *  does someone about to appear on the road (Sim.prewarm) while the crossing
   *  is not quiet. */
  ped_spawn_blocked(p) {
    if (p.z > Layout3.HIGHWAY_Z.x && p.z < Layout3.HIGHWAY_Z.y && absf(p.x - Traffic.XING_CX) < XING_MARGIN + 1.0
      && !this.crossing_quiet()) {
      return true;
    }
    for (const v of this._active) {
      const c = v;
      if (c.zone_on && this._in_zone(c, p.x, p.z)) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- manoeuvre areas
  /** c.zone = the poses of the manoeuvre p0 -> p1 -> p2 (rev: reverse-in, else a
   *  pull-out with its run-out) as x, z, cos(yaw), -sin(yaw); its bounds grown
   *  by the body's half diagonal + PED_BODY_R + ZONE_PAD; c.zone_xing = it
   *  covers the crossing's walk strip on the road. */
  _zone_fill(c, p0, p1, p2, rev) {
    const n = this._fill_sweep(this._zone_buf, p0, p1, p2, rev, 0.0, ZONE_N);
    if (c.zone.size() < n * 4) c.zone.resize((ZONE_N + 2) * 4);
    const grow = new Vector2(c.length * 0.5, c.width * 0.5).length() + PED_BODY_R + ZONE_PAD;  // lint-ok: str-length
    let x0 = INF;
    let x1 = -INF;
    let z0 = INF;
    let z1 = -INF;
    for (let k = 0; k < n; k++) {
      const x = this._zone_buf[k * 3];
      const z = this._zone_buf[k * 3 + 1];
      const y = this._zone_buf[k * 3 + 2];
      c.zone[k * 4] = x;
      c.zone[k * 4 + 1] = z;
      c.zone[k * 4 + 2] = cos(y);
      c.zone[k * 4 + 3] = -sin(y);
      x0 = minf(x0, x);
      x1 = maxf(x1, x);
      z0 = minf(z0, z);
      z1 = maxf(z1, z);
    }
    c.zone_n = n;
    c.zone_k0 = 0;
    c.zone_box = new Rect2(x0 - grow, z0 - grow, x1 - x0 + 2.0 * grow, z1 - z0 + 2.0 * grow);
    this._zone_update_xing(c);
  }

  /** c.zone_xing: a pose still ahead (padded PED_BODY_R) overlaps the walk strip.
   *  Also the first / last of those poses (zone_xk) and the z range they cover
   *  there (zone_xz): when an area under way is off the walk strip (_xing_closed_for). */
  _zone_update_xing(c) {
    const sx = (Layout3.CROSSING_X.x + Layout3.CROSSING_X.y) * 0.5;
    const shx = (Layout3.CROSSING_X.y - Layout3.CROSSING_X.x) * 0.5 + XING_PED_X + XING_GAP_PAD;
    const sz = (Layout3.HIGHWAY_Z.x + Layout3.HIGHWAY_Z.y) * 0.5;
    const shz = (Layout3.HIGHWAY_Z.y - Layout3.HIGHWAY_Z.x) * 0.5;
    c.zone_xing = false;
    c.zone_xk = new Vector2i(-1, -1);
    c.zone_xz = new Vector2(INF, -INF);
    const reach = new Vector2(c.length * 0.5, c.width * 0.5).length() + PED_BODY_R + XING_GAP_PAD + PED_LOOK;  // lint-ok: str-length
    for (let k = c.zone_k0; k < c.zone_n; k++) {
      const y = atan2(-c.zone[k * 4 + 3], c.zone[k * 4 + 2]);
      if (Traffic._obb_hit(c.zone[k * 4], c.zone[k * 4 + 1], y, c.length * 0.5 + PED_BODY_R, c.width * 0.5 + PED_BODY_R,
        sx, sz, 0.0, shx, shz)) {
        if (!c.zone_xing) c.zone_xk.x = k;
        c.zone_xing = true;
        c.zone_xk.y = k;
        c.zone_xz = new Vector2(minf(c.zone_xz.x, c.zone[k * 4 + 1] - reach), maxf(c.zone_xz.y, c.zone[k * 4 + 1] + reach));
      }
    }
  }

  /** Seconds from now until pose `k` of c's manoeuvre under way (the run-out
   *  pose past a pull-out's end: as it drives on at SPEED). */
  _zone_pose_t(c, k) {
    const dur = c.phase === Ph.REVERSE ? REVERSE_TIME : PULL_TIME;
    const s_now = clampf(c.t / dur, 0.0, 1.0);
    if (k > ZONE_N) return (1.0 - s_now) * dur + SWEEP_RUN_OUT / SPEED;
    return (k / ZONE_N - s_now) * dur;
  }

  /** (x, z) lies in c's manoeuvre area still ahead (its poses from zone_k0, each
   *  grown by PED_BODY_R + ZONE_PAD), whether or not it is on. */
  _in_zone(c, x, z) {
    if (c.zone_n === 0 || !c.zone_box.has_point(new Vector2(x, z))) return false;
    const hl = c.length * 0.5 + PED_BODY_R + ZONE_PAD;
    const hw = c.width * 0.5 + PED_BODY_R + ZONE_PAD;
    for (let k = c.zone_k0; k < c.zone_n; k++) {
      const i = k * 4;
      const dx = x - c.zone[i];
      const dz = z - c.zone[i + 1];
      const ux = c.zone[i + 2];
      const uz = c.zone[i + 3];
      if (absf(dx * ux + dz * uz) <= hl && absf(-dx * uz + dz * ux) <= hw) return true;
    }
    return false;
  }

  /** Nobody is in c's manoeuvre area (those walking up to it stop at its edge
   *  once it is on); for an area over the crossing's walk strip (`starting`: it
   *  is about to be used) also nobody on the road part of the crossing - he
   *  walks on across (nobody stops on the road) into its lane. */
  _zone_people_clear(c, starting = false, win = new Vector2(0.0, INF)) {
    const xr = starting && c.zone_xing;
    if (xr && !this._zone_road_clear(c, win)) {
      if (this.debug_overlaps) c.why = 'people on the crossing';
      return false;
    }
    for (let k = 0; k < this._pn; k++) {
      const p = this._pp[k];
      if (xr && this._pt[k] != null && this._on_xing_road(p)) continue;        // (_zone_road_clear)
      if (this._in_zone(c, p.x, p.z)) {
        if (this.debug_overlaps) {
          c.why = fmt('people in its area: %s @%.1f,%.1f', this._pt[k] == null ? 'villager' : str(dkeys(Traveller.S)[this._pt[k].state]), p.x, p.z);
        }
        return false;
      }
    }
    if (this.debug_overlaps) c.why = '';
    return true;
  }

  /** Someone walking on the road part of the crossing at p. */
  _on_xing_road(p) {
    return p.x >= Layout3.CROSSING_X.x - XING_MARGIN - PED_R && p.x <= Layout3.CROSSING_X.y + XING_MARGIN + PED_R
      && p.z > Layout3.HIGHWAY_Z.x - PED_R && p.z < Layout3.HIGHWAY_Z.y + PED_R;
  }

  /** Nobody on the road part of the crossing will be in the z range c's area
   *  covers on the walk strip (zone_xz) while c's manoeuvre - starting now - is
   *  over the strip: `win` = from / until when (s from now; Vector2(0, INF): it
   *  stands there until further notice, e.g. a parker of bay 2 / 3 driving onto
   *  it), XING_SAFE_T s to spare. People on the road walk on at their pace
   *  (2026-10-22 r2: before, anyone anywhere on the road part of the crossing
   *  kept a manoeuvre over it waiting - also those walking away from it). */
  _zone_road_clear(c, win) {
    if (c.zone_xk.x < 0) return true;
    const b0 = c.zone_xz.x;
    const b1 = c.zone_xz.y;
    for (let i = 0; i < this._xn; i++) {
      const k = this._xi[i];
      if (this._pt[k] == null) continue;
      const p = this._pp[k];
      if (!this._on_xing_road(p)) continue;
      const dz = this._pd[k].z;
      const inside = p.z >= b0 && p.z <= b1;
      const standing = this._pw[k] !== 0 || absf(dz) < 0.01;
      if (standing) {
        if (inside) return false;
        continue;
      }
      const toward = (p.z < b0 && dz > 0.0) || (p.z > b1 && dz < 0.0);
      if (!inside && !toward) continue;
      const vp = maxf(0.3, this._ps[k]);
      const t_in = inside ? 0.0 : (dz > 0.0 ? (b0 - p.z) : (p.z - b1)) / vp;
      const t_out = (dz > 0.0 ? (b1 - p.z) : (p.z - b0)) / vp;
      if (t_in < win.y + XING_SAFE_T && t_out + XING_SAFE_T > win.x) return false;
    }
    return true;
  }

  /** The time window (s from its start) a manoeuvre `c` about to start (its
   *  area filled from progress 0, rev: reverse-in) is over the walk strip. */
  _zone_window(c, rev) {
    if (c.zone_xk.x < 0) return new Vector2(INF, INF);
    const dur = rev ? REVERSE_TIME : PULL_TIME;
    const step = dur / ZONE_N;
    const t0 = c.zone_xk.x / ZONE_N * dur - step;
    // (one that ends on the strip stays there until further notice: it
    // drives on at its own pace)
    const t1 = (!rev && c.zone_xk.y >= ZONE_N) ? INF : c.zone_xk.y / ZONE_N * dur + step;
    return new Vector2(maxf(0.0, t0), t1);
  }

  /** Claims c's (filled) manoeuvre area so it empties: people keep out of it,
   *  those inside walk on out. One claim at a time; not while c's last claim
   *  timed out recently. -> claimed. */
  _zone_try_claim(c) {
    if (c.zone_on) return true;
    if (c.zone_cool > 0.0 || (this._zone_claim !== null && this._zone_claim !== c)) return false;
    this._zone_claim = c;
    c.zone_on = true;
    c.zone_commit = false;
    c.zone_t = 0.0;
    return true;
  }

  /** The manoeuvre starts: its area stays on (people keep out) until it ends;
   *  the remaining part shrinks as it goes (zone_k0). */
  _zone_start(c) {
    if (this._zone_claim === c) this._zone_claim = null;
    c.zone_on = true;
    c.zone_commit = false;
    c.zone_t = 0.0;
    c.zone_k0 = 0;
  }

  _zone_end(c) {
    if (this._zone_claim === c) this._zone_claim = null;
    c.zone_on = false;
    c.zone_commit = false;
    c.zone_t = 0.0;
  }

  /** Per frame: a held / claimed area that has not started in time is let go
   *  (ZONE_CLAIM_MAX; ZONE_CLAIM_STOP for a parker standing at its reverse
   *  point; then ZONE_CLAIM_GAP s before it claims again) - a parker's hold on
   *  the crossing lasts until it reverses in; the part of a manoeuvre still
   *  ahead shrinks as it goes. */
  _tick_zone(c, delta) {
    if (c.zone_cool > 0.0) c.zone_cool -= delta;
    if (!c.zone_on) return;
    if (c.phase === Ph.REVERSE || c.phase === Ph.PULL_OUT) {
      const s = clampf(c.t / (c.phase === Ph.REVERSE ? REVERSE_TIME : PULL_TIME), 0.0, 1.0);
      const k0 = clampi(int(floorf(s * ZONE_N)), 0, maxi(0, c.zone_n - 1));
      if (k0 !== c.zone_k0) {
        c.zone_k0 = k0;
        if (c.zone_xing) this._zone_update_xing(c);
      }
      return;
    }
    if (c.zone_commit) {
      // (a hold that is not getting anywhere - the parker stuck behind
      // other traffic - is let go after ZONE_CLAIM_STOP s, so people
      // waiting at its edge are not part of a standstill)
      c.zone_t = c.speed < 0.05 ? c.zone_t + delta : 0.0;
      if (c.zone_t >= ZONE_CLAIM_STOP) {
        this._zone_end(c);
        c.zone_cool = ZONE_CLAIM_GAP;
        this.debug_claim_timeouts += 1;
      }
      return;
    }
    if (this._zone_claim !== c) {
      this._zone_end(c);
      return;
    }
    c.zone_t += delta;
    if (c.zone_t >= (c.phase === Ph.STOP ? ZONE_CLAIM_STOP : ZONE_CLAIM_MAX)) {
      if (this.debug_overlaps) this.debug_claim_desc = fmt('t %.1f %s %s bay %d: %s', this._t, c.model, dkeys(Ph)[c.phase], c.slot, c.why);
      this._zone_end(c);
      c.zone_cool = ZONE_CLAIM_GAP;
      this.debug_claim_timeouts += 1;
    }
  }

  // ---------------------------------------------------------------- people guards (last resort)
  /** Depth of (dx, dz) inside a box (axis ux, uz; half sizes hl, hw); < 0 outside. */
  static _box_depth(dx, dz, ux, uz, hl, hw) {
    return minf(hl - absf(dx * ux + dz * uz), hw - absf(-dx * uz + dz * ux));
  }

  /** The body of `c` at (x, z, yaw), grown by PED_BODY_R + pad, would touch a
   *  person it is closing in on (deeper than at its current pose): his index
   *  in the people arrays, else -1. The crossing / manoeuvre rules keep people
   *  out of the way: this only catches what they did not foresee
   *  (_ped_guard_hold counts it). */
  _people_in_way(c, x, z, yaw, pad) {
    // (a lane vehicle only ever meets those by / on the road)
    const road = c.phase !== Ph.REVERSE && c.phase !== Ph.PULL_OUT;
    const n = road ? this._rn : this._pn;
    if (n === 0) return -1;
    const hl = c.length * 0.5 + PED_BODY_R + pad;
    const hw = c.width * 0.5 + PED_BODY_R + pad;
    const reach = hl + hw;
    let ux = 0.0;
    let uz = 0.0;
    let cux = 0.0;
    let cuz = 0.0;
    let trig = false;
    const cur = c.root.position;
    for (let i = 0; i < n; i++) {
      const k = road ? this._ri[i] : i;
      const p = this._pp[k];
      if (absf(p.x - x) > reach || absf(p.z - z) > reach) continue;
      if (!trig) {
        trig = true;
        ux = cos(yaw);
        uz = -sin(yaw);
        const cyaw = c.root.rotation.y;
        cux = cos(cyaw);
        cuz = -sin(cyaw);
      }
      const dn = Traffic._box_depth(p.x - x, p.z - z, ux, uz, hl, hw);
      if (dn < 0.0) continue;
      const dc = Traffic._box_depth(p.x - cur.x, p.z - cur.z, cux, cuz, hl, hw);
      if (dc >= 0.0 && dn <= dc + 0.0001) continue;
      return k;
    }
    return -1;
  }

  /** A vehicle stands this frame for person `k` (its last-resort guard). */
  _ped_guard_hold(c, k) {
    this.debug_ped_guard += 1;
    const p = this._pp[k];
    this.debug_ped_guard_desc = fmt('t %.1f %s %s slot %d @%.2f,%.2f v%.1f vs %s @%.2f,%.2f', this._t, c.model, dkeys(Ph)[c.phase], c.slot,
      c.root.position.x, c.root.position.z, c.speed, this._pt[k] == null ? 'villager' : str(dkeys(Traveller.S)[this._pt[k].state]), p.x, p.z);
  }

  // ---------------------------------------------------------------- stop bus manners
  _bus_param(key, fallback) {
    return float(Game.traffic_value(key, fallback));
  }

  /** The stop bus pulls away only once none of the riders it dropped is still
   *  on the road in / walking toward its lane band at the crossing (since
   *  2026-10-22, when every vehicle gives way, it need not wait until they are
   *  over the road: those still on the shoulder or at the kerb cross behind it,
   *  or it stops for them at the line) - and then only while nobody is on the
   *  crossing ahead of it within its lane band (_xing_road_busy). It never holds
   *  the crossing from the stop; on its way it gives way at the line like any
   *  vehicle (_xing_target). */
  _bus_riders_clear(c) {
    const band = this._xing_band(c);
    const b0 = band.x - XING_Z_MARGIN - PED_R;
    const r0 = Layout3.HIGHWAY_Z.x;
    const r1 = Layout3.HIGHWAY_Z.y;
    for (const v of this.peds) {
      if (!is_instance_valid(v)) continue;
      const t = v;
      if (!t.bus_rider || t.drop_visit !== c.visit || t.state !== Traveller.S.ARRIVING) continue;
      const tz = t.position.z;
      if (tz > r0 && tz < r1 && tz > b0) return false;
    }
    return true;
  }

  /** The nearest bus rider walking back to the stop within "bus_late_radius_m"
   *  of it, or null. */
  _late_rider(_c) {
    const r = this._bus_param('bus_late_radius_m', BUS_LATE_RADIUS);
    const stop = Layout3.BUS_JOIN;
    let best = null;
    let best_d = r;
    for (const v of this.peds) {
      if (!is_instance_valid(v)) continue;
      const t = v;
      if (!t.bus_rider || !t.is_walking()) continue;
      if (t.state !== Traveller.S.LEAVING && t.state !== Traveller.S.GIVING_UP) continue;
      const p = t.position;
      const d = new Vector2(p.x - stop.x, p.z - stop.z).length();  // lint-ok: str-length
      if (d <= best_d) {
        best_d = d;
        best = t;
      }
    }
    return best;
  }

  _lane_z(lane) {
    return lane === 0 ? Layout3.LANE_EAST_Z : Layout3.LANE_WEST_Z;
  }

  _lane_start_x(lane) {
    return lane === 0 ? Layout3.TRAFFIC_X.x : Layout3.TRAFFIC_X.y;
  }

  /** Room to spawn at the lane's start: every vehicle in that lane, not only
   *  the last one that entered it (a parker or the stop bus can join the lane
   *  downstream of an earlier one). */
  _lane_clear(lane) {
    const start = this._lane_start_x(lane);
    for (const v of this._active) {
      const o = v;
      if (!((o.phase === Ph.DRIVE && o.lane === lane) || this._in_lane(o, lane))) continue;
      if (absf(o.root.position.x - start) < o.length * 0.5 + MAX_HALF_LEN + LANE_GAP) return false;
    }
    return true;
  }

  /** Entry x for a vehicle joining a lane now (behind the last one if needed;
   *  past the spawn point is off camera either way). */
  _lane_entry_x(lane) {
    const start = this._lane_start_x(lane);
    const last = this._lane_last[lane];
    if (last == null || last.phase !== Ph.DRIVE || last.lane !== lane) return start;
    const need = last.length * 0.5 + MAX_HALF_LEN + LANE_GAP;
    if (lane === 1) return maxf(start, last.root.position.x + need);
    return minf(start, last.root.position.x - need);
  }

  /** Entry x in the -X lane for a vehicle heading to `bay`: PARK_SPAWN_AHEAD
   *  upstream of its bay, pushed further back past any vehicle already there. */
  _parker_entry_x(bay, length) {
    return this._lane1_entry_x(Layout3.bay_x(bay) + PARK_SPAWN_AHEAD, length);
  }

  /** Entry x in the -X lane at `x0` (capped at the spawn end), pushed further
   *  upstream past any vehicle already there. */
  _lane1_entry_x(x0, length) {
    let x = minf(Layout3.TRAFFIC_X.y, x0);
    let guard = 0;
    let moved = true;
    while (moved && guard < 12) {
      moved = false;
      guard += 1;
      for (const v of this._active) {
        const o = v;
        if (!this._in_lane(o, 1) && !(o.phase === Ph.DRIVE && o.lane === 1)) continue;
        const need = (o.length + length) * 0.5 + LANE_GAP;
        const ox = o.root.position.x;
        if (absf(ox - x) < need) {
          x = ox + need;
          moved = true;
        }
      }
    }
    return maxf(x, minf(Layout3.TRAFFIC_X.y, x0));
  }

  static _bez(a, b, c, u) {
    const v = 1.0 - u;
    return a.mul(v * v).add(b.mul(2.0 * v * u)).add(c.mul(u * u));
  }

  static _bez_tan(a, b, c, u) {
    return b.sub(a).mul(2.0 * (1.0 - u)).add(c.sub(b).mul(2.0 * u));
  }

  // ================================================================ vehicles
  _pick_kind(kinds) {
    let total = 0.0;
    for (const v of kinds) total += this._kind_w[int(v)];
    let r = this.rng.randf() * total;
    for (const v of kinds) {
      r -= this._kind_w[int(v)];
      if (r <= 0.0) return int(v);
    }
    return int(kinds[0]);
  }

  _pick_model(kind) {
    const ok = this._kind_models[kind];
    if (!ok.is_empty()) return str(ok[this.rng.randi() % ok.size()]);
    const all = K_MODELS[kind];
    return str(all[0]);
  }

  _load_park_mix() {
    const mv = Game.traffic_value('vehicle_mix', null);
    let mix = PARK_MIX_DEFAULT;
    if (is_dict(mv) && !dempty(mv)) mix = mv;
    for (const k of dkeys(mix)) {
      const mid = str(k);
      if (!dhas(MODEL_KIND, mid)) continue;
      const w = float(dget(mix, k));
      if (w <= 0.0) continue;
      this._park_models.append(mid);
      this._park_weights.append(w);
    }
    if (this._park_models.is_empty()) {
      this._park_models.append('truck');
      this._park_weights.append(1.0);
    }
    this._load_night_mix();
    const rv = Game.traffic_value('riders', null);
    if (is_dict(rv)) {
      const rd = rv;
      for (const k of dkeys(rd)) {
        const a = dget(rd, k);
        if (Array.isArray(a) && a.size() >= 2) {
          const arr = a;
          const lo = maxi(1, int(arr[0]));
          this._riders[str(k)] = new Vector2i(lo, maxi(lo, int(arr[1])));
        }
      }
    }
  }

  /** Day / night: the night park mix (models missing from the day mix are
   *  appended with day odds 0, so a day pick is unchanged) and the through
   *  traffic's per-kind night multipliers; also the headlight beam length. */
  _load_night_mix() {
    this._park_w_day = this._park_weights.duplicate();
    this._kind_w.resize(K_WEIGHT.size());
    this._kind_night_mult.resize(K_WEIGHT.size());
    for (let k = 0; k < K_WEIGHT.size(); k++) {
      this._kind_w[k] = float(K_WEIGHT[k]);
      this._kind_night_mult[k] = 1.0;
    }
    const dn = Game.daynight_cfg();
    const nm = is_dict(dget(dn, 'night_mix', {})) ? dget(dn, 'night_mix', {}) : {};
    const lights = dget(dn, 'lights', {});
    if (is_dict(lights)) this._beam_m = float(dget(lights, 'headlight_beam_m', this._beam_m));
    const pm = dget(nm, 'park_mix', null);
    if (is_dict(pm)) {
      for (const k of dkeys(pm)) {
        const mid = str(k);
        if (dhas(MODEL_KIND, mid) && !this._park_models.has(mid) && float(dget(pm, k)) > 0.0) {
          this._park_models.append(mid);
          this._park_weights.append(0.0);
          this._park_w_day.append(0.0);
        }
      }
    }
    this._park_w_night = this._park_w_day.duplicate();
    if (is_dict(pm)) {
      for (let i = 0; i < this._park_models.size(); i++) {
        this._park_w_night[i] = maxf(0.0, float(dget(pm, this._park_models[i], 0.0)));
      }
    }
    const tm = dget(nm, 'through_mult', null);
    if (is_dict(tm)) {
      for (const k of dkeys(tm)) {
        const mid = str(k);
        const kind = int(dget(MODEL_KIND, mid, -1));
        if (kind >= 0) this._kind_night_mult[kind] = maxf(0.0, float(dget(tm, k)));
      }
    }
  }

  /** DayNight: night factor 0..1 (0 = bright day) and the band name for the
   *  mix stats. Blends the vehicle odds, sets the lights' shared material and
   *  shows / hides every vehicle's lights when crossing 0. */
  set_night(f, band = '') {
    if (band !== '') this.mix_band = band;
    f = clampf(f, 0.0, 1.0);
    if (f === this._night && this._light_mat !== null) return;
    this._night = f;
    for (let i = 0; i < this._park_weights.size(); i++) {
      this._park_weights[i] = lerpf(this._park_w_day[i], this._park_w_night[i], f);
    }
    for (let k = 0; k < this._kind_w.size(); k++) {
      this._kind_w[k] = float(K_WEIGHT[k]) * lerpf(1.0, this._kind_night_mult[k], f);
    }
    if (this._light_mat !== null) this._light_mat.set_shader_parameter('night', f);
    const on = f > 0.01;
    if (on !== this._lights_on) {
      this._lights_on = on;
      for (const v of this._all_cars) {
        const c = v;
        if (c.lights !== null) c.lights.visible = on;
      }
    }
  }

  /** (stats) one line of vehicles seen per band: parked lorries / other
   *  parkers, through lorries / buses / other, stop buses. */
  mix_line() {
    let out = '';
    for (const b of dkeys(this.mix_counts)) {
      const d = this.mix_counts[b];
      out += fmt('%s: park lorry %d other %d, through lorry %d bus %d other %d, stop bus %d | ', b,
        int(dget(d, 'park_lorry', 0)), int(dget(d, 'park_other', 0)), int(dget(d, 'thru_lorry', 0)),
        int(dget(d, 'thru_bus', 0)), int(dget(d, 'thru_other', 0)), int(dget(d, 'stop_bus', 0)));
    }
    return out;
  }

  _mix_count(key) {
    if (!dhas(this.mix_counts, this.mix_band)) this.mix_counts[this.mix_band] = {};
    const d = this.mix_counts[this.mix_band];
    d[key] = int(dget(d, key, 0)) + 1;
  }

  /** Head lights (front, +X local), tail lights and a beam on the road, sized
   *  from the vehicle's measured length / width / height; one mesh per model. */
  _make_car_lights(c) {
    if (this._light_mat === null) {
      this._light_mat = NightGlow.make_material(1.0);
      this._light_mat.set_shader_parameter('night', this._night);
    }
    let mesh = dget(this._light_meshes, c.model, null);
    if (mesh === null) {
      const b = new NightGlow.Builder();
      const L = c.length;
      const W = c.width;
      const h = clampf(c.height * 0.3, 0.4, 0.85);
      const big = c.kind === K_TRUCK || c.kind === K_BUS || c.kind === K_TRACTOR;
      const one = c.kind === K_BIKE || c.kind === K_AUTO;
      const head = new Color(1.0, 0.9, 0.62);
      const tail = new Color(0.85, 0.06, 0.03);
      const hr = big ? 0.42 : 0.32;
      if (one) {
        b.glow(new Vector3(L * 0.5 + 0.02, h, 0.0), hr, head);
      } else {
        for (const sz of [-1.0, 1.0]) b.glow(new Vector3(L * 0.5 + 0.02, h, sz * W * 0.32), hr, head);
      }
      for (const sz of (one ? [0.0] : [-1.0, 1.0])) b.glow(new Vector3(-L * 0.5 - 0.02, h, float(sz) * W * 0.36), 0.2, tail);
      const bl = this._beam_m * (c.kind === K_BIKE ? 0.65 : 1.0);
      b.beam(new Vector3(L * 0.5 - 0.1, 0.06, 0.0), bl, W * 0.7, W * 1.6 + 1.2, new Color(0.85, 0.74, 0.45));
      mesh = b.commit();
      this._light_meshes[c.model] = mesh;
    }
    const mi = NightGlow.make_instance(mesh, this._light_mat, 1.0);
    mi.name = 'Lights';
    mi.visible = this._lights_on;
    return mi;
  }

  _pick_park_model() {
    let total = 0.0;
    for (const w of this._park_weights) total += w;
    let r = this.rng.randf() * total;
    for (let i = 0; i < this._park_models.size(); i++) {
      r -= this._park_weights[i];
      if (r <= 0.0) return str(this._park_models[i]);
    }
    return str(this._park_models[0]);
  }

  _riders_for(c) {
    if (dhas(this._riders, c.model)) {
      const r = this._riders[c.model];
      return this.rng.randi_range(r.x, r.y);
    }
    const d = DEFAULT_RIDERS[clampi(c.kind, 0, DEFAULT_RIDERS.size() - 1)];
    return this.rng.randi_range(d.x, d.y);
  }

  _get_car(kind, model_id = '') {
    const mid = model_id !== '' ? model_id : this._pick_model(kind);
    if (dhas(this._free, mid)) {
      const pool = this._free[mid];
      if (!pool.is_empty()) {
        const reused = pool.pop_back();
        reused.kind = kind;
        reused.root.visible = true;
        return reused;
      }
    }
    const c = new Car();
    c.kind = kind;
    c.model = mid;
    c.root = new Node3D();
    c.root.name = 'Vehicle_' + mid;
    c.body = Models.make(mid, K_SIZE[kind], K_COLOR[kind]);
    const dims = this._measure(mid, kind, c.body);
    c.length = dims[0];
    c.width = dims[1];
    c.height = dims[2];
    c.body_base = new Vector3(-dims[3], 0.0, -dims[4]);
    c.body.position = c.body_base;
    c.root.add_child(c.body);
    c.ind_f = this._make_indicator(new Vector3(c.length * 0.5 - 0.1, c.height * 0.36, -c.width * 0.5 - 0.02));
    c.ind_r = this._make_indicator(new Vector3(-c.length * 0.5 + 0.1, c.height * 0.36, -c.width * 0.5 - 0.02));
    c.root.add_child(c.ind_f);
    c.root.add_child(c.ind_r);
    const door = c.body.find_child('door', true, false);
    c.door = door instanceof Node3D ? door : null;
    if (c.door !== null) c.door_rest = c.door.rotation.y;
    c.lights = this._make_car_lights(c);
    c.root.add_child(c.lights);
    this._all_cars.append(c);
    this.add_child(c.root);
    return c;
  }

  /** Length (x), width (z), height and centre offset of a model, measured once. */
  _measure(mid, kind, body) {
    if (dhas(this._dims, mid)) {
      const cached = this._dims[mid];
      return cached;
    }
    const box = FxModel.model_aabb(body);
    const out = [];
    if (box.size.x < 0.3 || box.size.z < 0.2) {
      const s = K_SIZE[kind];
      out.append_array([s.x, s.z, s.y, 0.0, 0.0]);
    } else {
      out.append_array([box.size.x, box.size.z, box.size.y,
        box.position.x + box.size.x * 0.5, box.position.z + box.size.z * 0.5]);
    }
    this._dims[mid] = out;
    return out;
  }

  _make_indicator(local) {
    const mi = new MeshInstance3D();
    mi.mesh = this._ind_mesh;
    mi.material_override = this._ind_mat;
    mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    mi.position = local;
    mi.visible = false;
    return mi;
  }

  _release(c) {
    for (let lane = 0; lane < 2; lane++) {
      if (this._lane_last[lane] === c) this._lane_last[lane] = null;
    }
    for (let i = 0; i < this._slots.size(); i++) {
      if (this._slots[i] === c) this._slots[i] = null;
    }
    if (this._bus_car === c) {
      this._bus_car = this._bus_next;
      this._bus_next = null;
    }
    if (this._bus_next === c) this._bus_next = null;
    this._xing_release(c);
    this._zone_end(c);
    c.zone_n = 0;
    c.zone_cool = 0.0;
    c.park_xing = false;
    c.wait_people_t = 0.0;
    c.late_t = 0.0;
    c.late_id = 0;
    c.late_each = 0.0;
    c.xbusy_t = 0.0;
    c.closing = false;
    c.window_closed = false;
    c.late_holding = false;
    c.visit = 0;
    c.guard_t = 0.0;
    c.t_still = 0.0;
    c.root.visible = false;
    c.slot = -1;
    c.phase = Ph.DRIVE;
    c.out = 0;
    c.riders_total = 0;
    c.signal_on = false;
    c.honk_x = INF;
    c.pass_cue = '';
    c.pass_n = 0;
    c.merge_t = 0.0;
    c.unloaded = false;
    c.stop_bus = false;
    c.bus_riders = 0;
    c.open_t = -1.0;
    c.ind_f.visible = false;
    c.ind_r.visible = false;
    c.body.position = c.body_base;
    c.body.rotation = Vector3.ZERO;
    if (c.door !== null) {
      c.door_w = 0.0;
      c.door_t = 0.0;
      c.door.set_indexed('rotation:y', c.door_rest);
    }
    if (!dhas(this._free, c.model)) this._free[c.model] = [];
    const pool = this._free[c.model];
    pool.append(c);
  }

  _place(c, lane, x) {
    c.lane = lane;
    c.phase = Ph.DRIVE;
    c.speed = SPEED;
    c.root.position = new Vector3(x, 0.0, this._lane_z(lane));
    if (c.kind === K_BUS && lane === 0) {
      // A bus (2.63 m over its mirrors) keeps to its kerb so it never
      // brushes the stop bus in the 2.5 m-apart -X lane.
      c.root.set_indexed('position:z', c.root.position.z - BUS_KERB_SHIFT);
    }
    c.root.rotation = new Vector3(0.0, lane === 0 ? 0.0 : PI, 0.0);
  }

  /** Through-traffic kinds for a lane (the -X lane carries no buses: every bus
   *  coming that way is a BUS STOP run). */
  _lane_kinds(lane) {
    return lane === 1 ? this._through_kinds_west : this._through_kinds;
  }

  _try_spawn_lane(lane) {
    if (this.story_hold && lane === 0) return false;
    if (this._lane_kinds(lane).is_empty() || !this._lane_clear(lane)) return false;
    const c = this._get_car(this._pick_kind(this._lane_kinds(lane)));
    this._mix_count(c.kind === K_TRUCK ? 'thru_lorry' : (c.kind === K_BUS ? 'thru_bus' : 'thru_other'));
    c.slot = -1;
    this._place(c, lane, this._lane_start_x(lane));
    // Horn by vehicle: every HONK_EVERY-th car, auto or bike going past honks
    // as it passes the lot, so their horns are heard too, not only the
    // lorries' and buses' (sound only: a counter, no random numbers).
    if (c.kind === K_CAR || c.kind === K_AUTO || c.kind === K_BIKE) {
      this._honk_n += 1;
      if (this._honk_n % HONK_EVERY === 0) c.honk_x = (Layout3.PARK_LOT_MIN.x + Layout3.PARK_LOT_MAX.x) * 0.5 + 2.0;
    }
    this._active.append(c);
    this._lane_last[lane] = c;
    return true;
  }

  /** Every bay taken: a decorated lorry drives past, honking as it passes the lot. */
  _dispatch_pass() {
    if (!this._lane_clear(1)) return;
    const c = this._get_car(K_TRUCK);
    this._mix_count('thru_lorry');
    c.slot = -1;
    this._place(c, 1, this._lane_start_x(1));
    c.honk_x = (Layout3.PARK_LOT_MIN.x + Layout3.PARK_LOT_MAX.x) * 0.5 + 2.0;
    this._active.append(c);
    this._lane_last[1] = c;
    this._passes += 1;
    this.drove_past.emit(c.model);
  }

  /** C2.1 lossless door line (core-and-feel W1-WORLDA): the vehicle the arrival
   *  account would have called drives past without stopping because the dhaba
   *  has no room for its riders (Sim gates arrivals on free seats + door-line
   *  slots). `kind` "" = a parker drawn from the account's vehicle_mix (lorry,
   *  tempo or car, as request_arrival() would have called), "lorry" / "car" /
   *  "auto" = that kind, "bus" / "baraat" = a bus. Every draw is on _pass_rng.
   *  It drives the +X lane (the dhaba's side; through buses run there too).
   *  `riders` is informational (nobody climbs down): pass_at_gate carries it
   *  when the vehicle reaches the gate, where it honks and the dog barks
   *  (W4-FIX-world: both fired at the off-camera spawn, 7 to 20 s early).
   *  Always sent: true. */
  drive_past(riders = -1, kind = '') {
    if (this.story_hold) {
      // Counted, not drawn: nothing drives between the camera and the
      // father's car (story_hold).
      this._passes += 1;
      this.drive_pasts += 1;
      return true;
    }
    let mid = '';
    let k = K_TRUCK;
    switch (kind) {
      case 'bus':
        k = K_BUS;
        mid = this._pass_pick(K_BUS);
        break;
      case 'baraat':
        k = K_BUS;
        mid = CharacterRig.model_exists('bus_baraat') ? 'bus_baraat' : this._pass_pick(K_BUS);
        break;
      case 'lorry':
        k = K_TRUCK;
        mid = this._pass_pick(K_TRUCK);
        break;
      case 'car':
        k = K_CAR;
        mid = this._pass_pick(K_CAR);
        break;
      case 'auto':
        k = K_AUTO;
        mid = this._pass_pick(K_AUTO);
        break;
      default:
        mid = this._pass_park_model();
        k = int(dget(MODEL_KIND, mid, K_TRUCK));
        break;
    }
    // The +X lane, on the dhaba's side of the road: it never queues the
    // parkers and the stop buses of the -X lane (a drive-past there held
    // called vehicles back, so even fewer could come). It joins the lane
    // upstream of anything already there, off camera: always sent.
    const lane = 0;
    const c = this._get_car(k, mid);
    this._mix_count(k === K_TRUCK ? 'thru_lorry' : (k === K_BUS ? 'thru_bus' : 'thru_other'));
    c.slot = -1;
    this._place(c, lane, this._lane_entry_x(lane));
    // Honks as it passes the gate it did not stop at.
    c.honk_x = Layout3.DOOR.x;
    this._active.append(c);
    this._lane_last[lane] = c;
    this._passes += 1;
    this.drive_pasts += 1;
    this.last_pass_kind = kind === 'baraat' ? kind : Traffic.pass_kind_of(k);
    c.pass_cue = this.last_pass_kind;
    c.pass_n = maxi(1, riders);
    this.drove_past.emit(c.model);
    return true;
  }

  /** "lorry" | "car" | "auto" | "bus" for a vehicle kind (Car.kind). */
  static pass_kind_of(k) {
    switch (k) {
      case K_BUS:
        return 'bus';
      case K_AUTO:
        return 'auto';
      case K_CAR:
        return 'car';
      default:
        return 'lorry';
    }
  }

  /** A model of `kind` drawn on _pass_rng (first existing of K_MODELS). */
  _pass_pick(kind) {
    const ok = this._kind_models[kind];
    if (!ok.is_empty()) return str(ok[this._pass_rng.randi() % ok.size()]);
    return str(K_MODELS[kind][0]);
  }

  /** A parker of the account's vehicle_mix (_pick_park_model's odds), drawn
   *  on _pass_rng; buses never park, so a "bus" in the mix maps to a lorry. */
  _pass_park_model() {
    let total = 0.0;
    for (const w of this._park_weights) total += w;
    let pick = !this._park_models.is_empty() ? str(this._park_models[0]) : 'truck';
    let r = this._pass_rng.randf() * total;
    for (let i = 0; i < this._park_models.size(); i++) {
      r -= this._park_weights[i];
      if (r <= 0.0) {
        pick = str(this._park_models[i]);
        break;
      }
    }
    if (int(dget(MODEL_KIND, pick, K_TRUCK)) === K_BUS) return this._pass_pick(K_TRUCK);
    return pick;
  }

  /** Spreads a few vehicles along a lane so the highway is busy from frame one. */
  _prefill_lane(lane) {
    if (this._lane_kinds(lane).is_empty()) return;
    let x = Layout3.TRAFFIC_X.x + this.rng.randf_range(3.0, 9.0);
    let nearest = null;
    let nearest_d = INF;
    const lo = Layout3.CROSSING_X.x - XING_MARGIN;
    const hi = Layout3.CROSSING_X.y + XING_MARGIN;
    while (x < Layout3.TRAFFIC_X.y - 4.0) {
      let kind = this._pick_kind(this._lane_kinds(lane));
      // Nothing appears on the crossing or on its approach (returning
      // players' travellers start out on it): vehicles come from further
      // off and give way.
      if ((lane === 0 && x > lo - XING_LOOK - MAX_HALF_LEN && x < hi + MAX_HALF_LEN + 1.0)
        || (lane === 1 && x > lo - MAX_HALF_LEN - 1.0 && x < hi + XING_LOOK + MAX_HALF_LEN)) {
        x += this.rng.randf_range(9.0, 18.0);
        continue;
      }
      if (kind === K_BUS && absf(x - (Layout3.CROSSING_X.x + Layout3.CROSSING_X.y) * 0.5) < XING_LOOK) kind = K_TRUCK;
      const c = this._get_car(kind);
      c.slot = -1;
      this._place(c, lane, x);
      this._active.append(c);
      const d = absf(x - this._lane_start_x(lane));
      if (d < nearest_d) {
        nearest_d = d;
        nearest = c;
      }
      x += this.rng.randf_range(9.0, 18.0);
    }
    this._lane_last[lane] = nearest;
  }

  // ================================================================ initial parking
  /** The lot starts busy: during the tutorial a decorated lorry stands in the
   *  tutorial bay (the first traveller climbs down from it) plus a second lorry
   *  and a car (buses no longer park: they use the BUS STOP); returning players
   *  find two or three random vehicles. */
  _prepark_initial() {
    if (!Game.is_tutorial_done()) {
      // Riders stay aboard until the transfer (Sim -> unload_waiting()).
      this._prepark(Layout3.TUTORIAL_BAY, this._first_model(['truck', 'truck_green'], K_TRUCK), HELD_DWELL);
      this._prepark(2, this._first_model(['truck_green', 'truck'], K_TRUCK), HELD_DWELL);
      this._prepark(3, this._first_model(['car', 'car_red'], K_CAR), HELD_DWELL);
      return;
    }
    const n = this.rng.randi_range(2, 3);
    for (let k = 0; k < n; k++) {
      const bay = this.rng.randi() % this._slots.size();
      if (this._slots[bay] != null) continue;
      const mid = this._pick_park_model();
      this._prepark(bay, mid, this.rng.randf_range(15.0, 45.0));
      const pc = this._slots[bay];
      if (pc != null) pc.unloaded = true;
    }
  }

  _first_model(ids, kind) {
    for (const v of ids) {
      if (CharacterRig.model_exists(str(v))) return str(v);
    }
    return this._pick_model(kind);
  }

  _prepark(bay, mid, dwell) {
    if (bay < 0 || bay >= this._slots.size() || this._slots[bay] != null) return;
    const kind = int(dget(MODEL_KIND, mid, K_TRUCK));
    const c = this._get_car(kind, mid);
    c.slot = bay;
    c.lane = 1;
    c.phase = Ph.PARKED;
    c.speed = 0.0;
    c.parked_t = 0.0;
    c.t = 0.0;
    c.out = 0;
    c.riders_total = 0;
    c.dwell = dwell;
    this._visit_seq += 1;
    c.visit = this._visit_seq;
    c.root.position = Layout3.bay_center(bay, c.length);
    c.root.rotation = new Vector3(0.0, PI * 0.5, 0.0);
    this._slots[bay] = c;
    this._active.append(c);
  }

  // ================================================================ bus stop shelter
  /** Roadside shelter on the far shoulder (built here in code; there is no ART
   *  model for it): concrete plinth, two steel posts at the back corners (none
   *  at the front, so nothing stands between the line and the kerb), a teal tin
   *  roof sloping down toward the road with a yellow fascia, a wooden bench and
   *  a blue "बस स्टॉप / BUS STOP" board on the roof's camera side. ~12 nodes,
   *  built once. */
  _build_bus_stop() {
    const root = new Node3D();
    root.name = 'BusStop';
    this.add_child(root);
    const x0 = Layout3.BUS_SHELTER_X.x;
    const x1 = Layout3.BUS_SHELTER_X.y;
    const z0 = Layout3.BUS_SHELTER_Z.x;
    const z1 = Layout3.BUS_SHELTER_Z.y;
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const w = x1 - x0;
    const concrete = this._flat_mat(new Color(0.8, 0.78, 0.73));
    const steel = this._flat_mat(new Color(0.24, 0.27, 0.31));
    const tin = this._flat_mat(new Color(0.13, 0.56, 0.63));
    const trim = this._flat_mat(new Color(1.0, 0.8, 0.17));
    const wood = this._flat_mat(new Color(0.66, 0.42, 0.22));
    const blue = this._flat_mat(new Color(0.12, 0.3, 0.62));
    this._shelter_box(root, new Vector3(w + 0.3, 0.1, z1 - z0 + 0.3), new Vector3(cx, 0.03, cz), concrete);
    const post_z = z1 - 0.07;
    for (const px of [x0 + 0.1, x1 - 0.1]) {
      this._shelter_box(root, new Vector3(0.09, 2.4, 0.09), new Vector3(px, 1.2, post_z), steel);
      this._shelter_box(root, new Vector3(0.07, 0.07, z1 - z0 + 0.2), new Vector3(px, 2.3, cz - 0.05), steel);   // roof arm
    }
    const roof = this._shelter_box(root, new Vector3(w + 0.35, 0.07, z1 - z0 + 0.32), new Vector3(cx, 2.38, cz - 0.05), tin);
    roof.set_indexed('rotation:x', -0.09);
    const front_z = cz - 0.05 - (z1 - z0 + 0.32) * 0.5;
    this._shelter_box(root, new Vector3(w + 0.37, 0.13, 0.04), new Vector3(cx, 2.31, front_z), trim);
    // bench: seat on three legs + one back slat
    const bz = z1 - 0.22;
    this._shelter_box(root, new Vector3(w - 0.6, 0.06, 0.26), new Vector3(cx, 0.44, bz), wood);
    for (const lx of [x0 + 0.45, cx, x1 - 0.45]) {
      this._shelter_box(root, new Vector3(0.06, 0.41, 0.2), new Vector3(lx, 0.205, bz), steel);
    }
    this._shelter_box(root, new Vector3(w - 0.6, 0.08, 0.04), new Vector3(cx, 0.74, post_z), wood);
    // BUS STOP board above the roof's camera side
    const board_y = 2.74;
    const board_z = z1 + 0.08;
    this._shelter_box(root, new Vector3(1.9, 0.5, 0.05), new Vector3(cx, board_y, board_z), blue);
    for (const sx of [-0.7, 0.7]) {
      this._shelter_box(root, new Vector3(0.05, 0.12, 0.05), new Vector3(cx + sx, board_y - 0.29, board_z - 0.02), steel);
    }
    let font = null;
    if (ResourceLoader.exists('res://ui/main_font.tres')) font = load('res://ui/main_font.tres');
    this._shelter_label(root, 'बस स्टॉप', new Vector3(cx, board_y + 0.11, board_z + 0.03), 0.13, new Color(1.0, 0.86, 0.3), font);
    this._shelter_label(root, 'BUS STOP', new Vector3(cx, board_y - 0.1, board_z + 0.03), 0.17, Color.WHITE, font);
  }

  _flat_mat(col) {
    const m = new StandardMaterial3D();
    m.albedo_color = col;
    m.roughness = 1.0;
    return m;
  }

  _shelter_box(parent, size, pos, mat) {
    const mi = new MeshInstance3D();
    const bm = new BoxMesh();
    bm.size = size;
    mi.mesh = bm;
    mi.material_override = mat;
    mi.position = pos;
    parent.add_child(mi);
    return mi;
  }

  /** Text on the board (faces +Z), cap height `cap` metres. */
  _shelter_label(parent, text, pos, cap, col, font) {
    const l = new Label3D();
    l.text = text;
    if (font != null) l.font = font;
    l.font_size = 96;
    l.pixel_size = cap / (0.68 * 96.0);
    l.outline_size = 10;
    l.modulate = col;
    l.outline_modulate = new Color(0.05, 0.1, 0.25);
    l.position = pos;
    l.shaded = false;
    l.double_sided = false;
    l.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    parent.add_child(l);
  }

  // ================================================================ puffs (dust / exhaust)
  _make_shared() {
    this._ind_mesh = new BoxMesh();
    this._ind_mesh.size = new Vector3(0.16, 0.12, 0.08);
    this._ind_mat = new StandardMaterial3D();
    this._ind_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED;
    this._ind_mat.albedo_color = new Color(1.0, 0.62, 0.08);
    this._puff_quad = new QuadMesh();
    this._puff_quad.size = new Vector2(1.0, 1.0);
    const tex = FxTex.glow();
    for (let i = 0; i < PUFFS; i++) {
      const p = new Puff();
      p.mat = new StandardMaterial3D();
      p.mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED;
      p.mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA;
      p.mat.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED;
      p.mat.billboard_keep_scale = true;
      p.mat.cull_mode = BaseMaterial3D.CULL_DISABLED;
      p.mat.albedo_texture = tex;
      p.mi = new MeshInstance3D();
      p.mi.mesh = this._puff_quad;
      p.mi.material_override = p.mat;
      p.mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
      p.mi.visible = false;
      this.add_child(p.mi);
      this._puffs.append(p);
    }
  }

  _emit_puff(pos, vel, col, s0, s1, life, a0) {
    const p = this._puffs[this._puff_i];
    this._puff_i = (this._puff_i + 1) % this._puffs.size();
    p.active = true;
    p.t = 0.0;
    p.vel = vel.copy();
    p.col = col.copy();
    p.s0 = s0;
    p.s1 = s1;
    p.life = life;
    p.a0 = a0;
    p.mi.position = pos;
    p.mi.scale = new Vector3(s0, s0, s0);
    p.mat.albedo_color = new Color(col.r, col.g, col.b, a0);
    p.mi.visible = true;
  }

  _update_puffs(delta) {
    for (const v of this._puffs) {
      const p = v;
      if (!p.active) continue;
      p.t += delta;
      const u = p.t / p.life;
      if (u >= 1.0) {
        p.active = false;
        p.mi.visible = false;
        continue;
      }
      p.mi.position = p.mi.position.add(p.vel.mul(delta));
      p.vel = p.vel.mul(maxf(0.0, 1.0 - 1.8 * delta));
      p.vel.y += 0.25 * delta;
      const e = 1.0 - (1.0 - u) * (1.0 - u);
      const s = lerpf(p.s0, p.s1, e);
      p.mi.scale = new Vector3(s, s, s);
      p.mat.albedo_color = new Color(p.col.r, p.col.g, p.col.b, p.a0 * (1.0 - u));
    }
  }

  /** Dark exhaust at the tail pipe (rear, low, left side). */
  _exhaust(c, n, strength) {
    const xf = c.root.transform;
    const back = xf.basis.xform(new Vector3(-1.0, 0.0, 0.0));
    for (let k = 0; k < n; k++) {
      const local = new Vector3(-c.length * 0.5 - 0.1, 0.35, -c.width * 0.3);
      const pos = xf.xform(local);
      const vel = back.mul(randf_range(0.5, 1.1)).mul(strength).add(new Vector3(randf_range(-0.2, 0.2), randf_range(0.25, 0.55), randf_range(-0.2, 0.2)));
      const g = randf_range(0.12, 0.22);
      // Big enough to read at gameplay zoom (the soft glow texture only fills
      // the middle of its quad): ~0.4 m growing to ~1.3 m, near-opaque core.
      this._emit_puff(pos, vel.add(new Vector3(0.0, 0.25, 0.0)), new Color(g, g, g * 1.08), EXHAUST_SIZE * 0.3 * strength,
        randf_range(0.95, 1.3) * EXHAUST_SIZE * strength, randf_range(0.9, 1.3), 0.9);
    }
  }

  /** Tan dust at the rear wheels when a vehicle stops in its bay. */
  _brake_dust(c) {
    const xf = c.root.transform;
    for (const side of [-1.0, 1.0]) {
      const sd = side;
      for (let k = 0; k < 2; k++) {
        const local = new Vector3(-c.length * 0.5 + 0.55 + k * 0.4, 0.12, sd * c.width * 0.5);
        const pos = xf.xform(local);
        const out_dir = xf.basis.xform(new Vector3(0.0, 0.0, sd));
        const vel = out_dir.mul(randf_range(0.4, 0.8)).add(new Vector3(0.0, randf_range(0.15, 0.35), 0.0));
        this._emit_puff(pos, vel, new Color(0.8, 0.68, 0.5), 0.3, randf_range(0.8, 1.1), randf_range(0.6, 0.85), 0.55);
      }
    }
  }

  // ================================================================ ambient walkers
  _add_walker(i) {
    const w = new Walker();
    w.node = new Node3D();
    w.node.name = fmt('Villager%d', i);
    this.add_child(w.node);
    w.rig = new CharacterRig();
    w.node.add_child(w.rig);
    const ids = WALKER_MODELS[i % WALKER_MODELS.size()];
    const mid = CharacterRig.first_existing(ids);
    w.rig.setup(mid);
    w.speed = WALKER_SPEED_K * w.rig.height;
    this._walkers.append(w);
    this._start_walker(w, true);
  }

  _start_walker(w, anywhere) {
    w.active = true;
    w.halted = false;
    w.turn_t = 0.0;
    w.flee = false;
    w.dir = this._walker_rng.randf() < 0.5 ? 1.0 : -1.0;
    const zs = Layout3.AMBIENT_WALK_Z;
    const line = this._walker_rng.randi() % zs.size();
    w.far = float(zs[line]) > Layout3.DIVIDER_Z;
    // The far line keeps clear of the -X lane's vehicles and the stop bus; the
    // near one (C2.1) of Traffic's road list (z > HIGHWAY_Z.x - 0.35).
    const jit = w.far ? Layout3.AMBIENT_FAR_JITTER : Layout3.AMBIENT_NEAR_JITTER;
    w.base_z = float(zs[line]) + this._walker_rng.randf_range(-jit, jit);
    let x = w.dir > 0.0 ? Layout3.AMBIENT_WALK_X.x : Layout3.AMBIENT_WALK_X.y;
    if (anywhere) {
      x = this._walker_rng.randf_range(Layout3.AMBIENT_WALK_X.x, Layout3.AMBIENT_WALK_X.y);
    } else if (w.far && w.dir < 0.0 && this._walk_end_seen(x, this._walker_z(w, x))
      && !this._walk_end_seen(Layout3.AMBIENT_WALK_X.x, w.base_z)) {
      // W3-FIX-look: not popping in beside the hoarding in view.
      w.dir = 1.0;
      x = Layout3.AMBIENT_WALK_X.x;
    }
    w.node.position = new Vector3(x, 0.0, this._walker_z(w, x));
    w.node.visible = true;
    w.rig.set_yaw(w.dir > 0.0 ? PI * 0.5 : -PI * 0.5);
    w.rig.walk(true);
  }

  /** His line's z at x (the far line detours behind the bus shelter). */
  _walker_z(w, x) {
    return w.far ? Layout3.ambient_far_z(x, w.base_z) : w.base_z;
  }

  /** W3-FIX-look: a villager at the line end (x, z) would show on screen (his
   *  middle within WALKER_END_MARGIN px of the view). */
  _walk_end_seen(x, z) {
    const cam = Refs.camera;
    if (cam == null || !is_instance_valid(cam) || !cam.has_method('is_on_screen')) return false;
    return bool(cam.call('is_on_screen', new Vector3(x, 0.6, z), -WALKER_END_MARGIN));
  }

  /** Villagers stroll their shoulder line; one stands while his next step would
   *  enter a manoeuvre area or a vehicle body (_ped_blocked), like travellers. */
  _update_walkers(delta) {
    let line_pts = [];
    let have_pts = false;
    for (const v of this._walkers) {
      const w = v;
      if (!w.active) {
        w.wait -= delta;
        if (w.wait <= 0.0) this._start_walker(w, false);
        continue;
      }
      const p = w.node.position;
      // C2.1: never through the door line - stand, then turn back (walk on
      // if the line moved off; keep standing while it hems him in on both
      // sides, so he never paces to and fro). W2-FIX-world: the line closing
      // on him (a joiner walking to the slot beside him, standing or not)
      // sends him off at once (_walker_flee).
      if (!w.far) {
        if (!have_pts) {
          line_pts = this._door_line_points();
          have_pts = true;
        }
        if (w.flee && !this._line_within(p, WALKER_LINE_LOOK, line_pts)) {
          w.flee = false;
        } else if (!w.flee && this._line_within(p, WALKER_LINE_NEAR, line_pts)) {
          this._walker_flee(w, p, line_pts);
        }
      }
      if (w.turn_t > 0.0) {
        w.turn_t -= delta;
        if (w.turn_t <= 0.0) {
          if (this._line_ahead(p, w.dir, line_pts)) {
            if (this._line_ahead(p, -w.dir, line_pts)) {
              w.turn_t = WALKER_LINE_RECHECK;
              continue;
            }
            w.dir = -w.dir;
            w.rig.set_yaw(w.dir > 0.0 ? PI * 0.5 : -PI * 0.5);
          }
          w.halted = false;
          w.rig.walk(true);
        }
        continue;
      }
      if (!w.far && !w.flee && this._line_ahead(p, w.dir, line_pts)) {
        w.turn_t = WALKER_TURN_PAUSE;
        w.halted = true;
        w.rig.walk(false);
        continue;
      }
      const lx = p.x + w.dir * PED_LOOK;
      const hold = this._ped_blocked(p.x, p.z, lx, this._walker_z(w, lx), null);
      if (hold !== w.halted) {
        w.halted = hold;
        w.rig.walk(!hold);
      }
      if (hold) continue;
      // (one caught in a manoeuvre area that is on, or walking off the door
      // line, hurries out of it)
      const x = p.x + w.dir * w.speed * (w.flee || this.in_area_on(p) ? AREA_HURRY_VILLAGER : 1.0) * delta;
      const z = this._walker_z(w, x);
      if (w.far) {
        // (facing along the detour; straight along the line elsewhere)
        w.rig.set_yaw(Layout3.yaw_of(new Vector3(x - p.x, 0.0, z - p.z)));
      }
      w.node.position = new Vector3(x, 0.0, z);
      if ((w.dir > 0.0 && x > Layout3.AMBIENT_WALK_X.y) || (w.dir < 0.0 && x < Layout3.AMBIENT_WALK_X.x)) {
        const ex = Layout3.AMBIENT_WALK_X.y;
        if (w.far && w.dir > 0.0 && this._walk_end_seen(ex, this._walker_z(w, ex))) {
          // W3-FIX-look: not vanishing beside the hoarding in view:
          // stand at the line's end, then stroll back west.
          w.node.position = new Vector3(ex, 0.0, this._walker_z(w, ex));
          w.dir = -1.0;
          w.rig.set_yaw(-PI * 0.5);
          w.turn_t = WALKER_TURN_PAUSE;
          w.halted = true;
          w.rig.walk(false);
          continue;
        }
        w.active = false;
        w.halted = false;
        w.node.visible = false;
        w.rig.walk(false);
        w.wait = this._walker_rng.randf_range(WALKER_RESPAWN.x, WALKER_RESPAWN.y);
      }
    }
  }

  /** C2.1: a traveller standing in (or stepping into) the door line, or the
   *  slot one is walking to, within WALKER_LINE_LOOK m ahead of a near villager
   *  at `p` walking `dir`, and within WALKER_LINE_CLEAR m of his line. */
  _door_line_ahead(p, dir) {
    return this._line_ahead(p, dir, this._door_line_points());
  }

  /** The door line's points (C2.1): every DOOR_WAIT traveller where he is now
   *  and (W2-FIX-world) every slot of Sim.door_queue, where each one is walking
   *  to (Layout3.door_wait_slot; Traffic is the Sim's child). */
  _door_line_points() {
    const out = [];
    for (const v of this.peds) {
      if (!is_instance_valid(v)) continue;
      const t = v;
      if (t.state === Traveller.S.DOOR_WAIT) out.append(t.position);
    }
    const sim = this.get_parent();
    const dq = sim !== null ? sim.get('door_queue') : null;
    if (Array.isArray(dq)) {
      for (let i = 0; i < dq.size(); i++) out.append(Layout3.door_wait_slot(i));
    }
    // Year one, Stage 5: Lohri's bonfire on the sidewalk (FestivalDeco).
    const deco = sim !== null ? sim.get('festival_deco') : null;
    if (deco instanceof Node3D && deco.has_method('walk_block')) {
      for (const q of deco.walk_block()) out.append(q);
    }
    return out;
  }

  _line_ahead(p, dir, pts) {
    for (const q of pts) {
      const dx = (q.x - p.x) * dir;
      if (dx > 0.0 && dx < WALKER_LINE_LOOK && absf(q.z - p.z) < WALKER_LINE_CLEAR) return true;
    }
    return false;
  }

  /** A door-line point within `r` m of `p` along x (and WALKER_LINE_CLEAR in z). */
  _line_within(p, r, pts) {
    for (const q of pts) {
      if (absf(q.x - p.x) < r && absf(q.z - p.z) < WALKER_LINE_CLEAR) return true;
    }
    return false;
  }

  /** W4-WORLD (lead decision 9): a near villager has door-line slot `pos`
   *  within WALKER_LINE_NEAR m along x and WALKER_LINE_CLEAR m in z (the
   *  reach that sends him off the line, _walker_flee). The seats-beat fill
   *  (Sim.fill_for_seats_beat) pops no traveller in there: one popping in on
   *  him overlapped him while he walked off. Slots 0-2 inside the gate are
   *  never within it (0.55 m from his line in z). */
  villager_beside(pos) {
    for (const v of this._walkers) {
      const w = v;
      if (!w.active || w.far) continue;
      const p = w.node.position;
      if (absf(p.x - pos.x) < WALKER_LINE_NEAR && absf(p.z - pos.z) < WALKER_LINE_CLEAR) return true;
    }
    return false;
  }

  /** W2-FIX-world: the door line closes on a villager, standing or walking (a
   *  joiner is walking to the slot beside him, or the seats-beat fill pops
   *  travellers in on the slots): he walks off at once, out past the
   *  line's nearer end (its points form one stretch along the sidewalk), and
   *  stops for it again only once WALKER_LINE_LOOK m clear of it. */
  _walker_flee(w, p, pts) {
    let lo = INF;
    let hi = -INF;
    for (const q of pts) {
      if (absf(q.z - p.z) < WALKER_LINE_CLEAR && absf(q.x - p.x) < WALKER_FLEE_REACH) {
        lo = minf(lo, q.x);
        hi = maxf(hi, q.x);
      }
    }
    w.dir = p.x - lo < hi - p.x ? -1.0 : 1.0;
    w.turn_t = 0.0;
    w.flee = true;
    w.halted = false;
    w.rig.set_yaw(w.dir > 0.0 ? PI * 0.5 : -PI * 0.5);
    w.rig.walk(true);
  }

  // ================================================================ cow + dog
  _spawn_cow() {
    this._cow = Models.make('cow', new Vector3(1.3, 0.8, 0.55), new Color(0.93, 0.92, 0.86));
    this._cow.name = 'Cow';
    this._cow.position = Layout3.COW;
    this._cow.set_indexed('rotation:y', PI * 0.5 + 0.25);
    this.add_child(this._cow);
    const tail = this._cow.find_child('tail', true, false);
    const head = this._cow.find_child('head', true, false);
    this._cow_tail = tail instanceof Node3D ? tail : null;
    this._cow_head = head instanceof Node3D ? head : null;
    if (this._cow_tail !== null) this._cow_tail_rest = this._cow_tail.rotation;
    if (this._cow_head !== null) this._cow_head_rest = this._cow_head.rotation;
  }

  /** A sleeping dog on the near shoulder (only when ART ships a `dog` glb) and,
   *  C8.3, a sitting dog beside it at Layout3.DOG_SIT (`dog_sit` glb: head and
   *  tail on their own pivots), facing the road. */
  _spawn_dog() {
    if (CharacterRig.model_exists('dog')) {
      this._dog = Models.make('dog');
      this._dog.name = 'Dog';
      this._dog.position = Layout3.DOG;
      this._dog.set_indexed('rotation:y', 0.6);
      this.add_child(this._dog);
    }
    if (CharacterRig.model_exists('dog_sit')) {
      this._dog_sit = Models.make('dog_sit');
      this._dog_sit.name = 'DogSit';
      this._dog_sit.position = Layout3.DOG_SIT;
      this.add_child(this._dog_sit);
      const head = this._dog_sit.find_child('head', true, false);
      const tail = this._dog_sit.find_child('tail', true, false);
      this._dog_sit_head = head instanceof Node3D ? head : null;
      this._dog_sit_tail = tail instanceof Node3D ? tail : null;
      if (this._dog_sit_head !== null) this._dog_sit_head_rest = this._dog_sit_head.rotation;
      if (this._dog_sit_tail !== null) this._dog_sit_tail_rest = this._dog_sit_tail.rotation;
    }
  }

  /** C8.3: the sitting dog's head follows the nearest person within DOG_LOOK_R
   *  (this frame's people outside the dhaba, _collect_people) and comes back to
   *  a slow look-around; its tail wags, faster while someone is near. Global
   *  time only (no rng). */
  _update_dog_sit(delta) {
    const dp = this._dog_sit.position;
    let best = DOG_LOOK_R * DOG_LOOK_R;
    let want = sin(this._t * TAU / 9.0) * 0.25;
    let near = false;
    for (let i = 0; i < this._pn; i++) {
      const q = this._pp[i];
      const dx = q.x - dp.x;
      const dz = q.z - dp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < best && d2 > 0.04) {
        best = d2;
        near = true;
        want = clampf(wrapf(atan2(dx, dz) - this._dog_sit.rotation.y, -PI, PI), -DOG_LOOK_MAX, DOG_LOOK_MAX);
      }
    }
    this._dog_look = lerpf(this._dog_look, want, 1.0 - exp(-delta * 6.0));
    if (this._dog_sit_head !== null) this._dog_sit_head.rotation = this._dog_sit_head_rest.add(new Vector3(0.0, this._dog_look, 0.0));
    if (this._dog_sit_tail !== null) {
      this._dog_sit_tail.rotation = this._dog_sit_tail_rest.add(new Vector3(0.0, sin(this._t * (near ? 11.0 : 6.0)) * 0.45, 0.0));
    }
  }

  /** C8.3: the sitting dog barks at a vehicle that drives past (drive_past) as
   *  it reaches the gate (_tick_drive, pass_at_gate), at most once every
   *  DOG_BARK_GAP s. */
  _dog_bark() {
    if (this._dog_sit === null || this._t - this._bark_t < DOG_BARK_GAP) return;
    this._bark_t = this._t;
    Sfx.play('dog_bark');
    if (OS.is_debug_build()) print('[world] dog bark');
  }

  /** Idle tail flick every few seconds and a slow head turn (only if the cow
   *  glb has "tail" / "head" nodes). */
  _update_cow(delta) {
    if (this._cow_head !== null) this._cow_head.rotation = this._cow_head_rest.add(new Vector3(0.0, sin(this._t * TAU / 7.0) * 0.18, 0.0));
    if (this._cow_tail === null) return;
    if (this._cow_flick_t < 0.0) {
      this._cow_flick_in -= delta;
      if (this._cow_flick_in <= 0.0) this._cow_flick_t = 0.0;
      return;
    }
    this._cow_flick_t += delta;
    const u = this._cow_flick_t / 0.7;
    if (u >= 1.0) {
      this._cow_flick_t = -1.0;
      this._cow_flick_in = randf_range(2.5, 5.5);
      this._cow_tail.rotation = this._cow_tail_rest;
      return;
    }
    this._cow_tail.rotation = this._cow_tail_rest.add(new Vector3(0.0, 0.0, sin(u * TAU * 2.0) * 0.6 * (1.0 - u)));
  }
}
