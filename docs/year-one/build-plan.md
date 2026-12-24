# Dhaba Rush: build plan for the 12-month year and the staff careers

Written 16 Dec 2026. It turns the design you agreed on 23 Nov ("Dhaba Rush:
12-Month Story, Progression and Staff") into build steps. Nothing in this plan
is built yet. Game as it is at commit `1330ec8` plus the uncommitted work of
8 Dec (daily gift, CHOWKIDAR, one-file web build).

## 1. The answer on one page

**Will it work?** Partly, as it stands.

- **12 sittings: yes.** Each month has goals that can only be done with the
  game open, so nobody can skip a month with money earned while away.
- **12 hours: not proven.** The design wants each month to take about 60
  minutes. It also wants away pay to grow from 25 % for 2 hours to 55 % for
  10 hours. Your own 10-hour study (3 Nov) measured that away money is why
  today's stages pass in seconds. With both rules as written, a player who
  comes back once a day will probably finish a month in about 25 minutes, not
  60. Stage 0 below tests this on paper first and fixes the numbers before
  anything is built.
- **Staff upgrades: yes.** Loyalty, hike, stay incentive, festival bonus and
  junior partner can all be built. They need each worker to have a personal
  record first; today the game only counts staff per counter.

**How big is it?** About one and a half times the biggest build this project
has done so far. That is a rough figure (section 6). It is cut into six stages
so you can stop and look after each one.

**What I recommend doing first.** Stage 0 (the paper test, no change to the
game), then Stage 1 (month one, April, playable from start to finish in the
browser). You look at month one before the other eleven are built.

## 2. What the game already has that this plan reuses

| Needed for the year | Already in the game | What is missing |
|---|---|---|
| A story with Rani, Simran and her father | Rani's lines, Simran's phone, the father's three visits | Twelve monthly story turns; the ending moved to Holi |
| Festival events | The weekend baraat: a guest rush with three goal steps and a HUD button | It runs one event only. It has to become a list of events, one per month |
| Things to build, stage by stage | Cart, shack, dhaba, Family Dhaba, NH 48 | Month locks; the highway hotel; the branch |
| Away pay and a welcome-back card | WELCOME BACK, ×2 advert, CHOWKIDAR (2 h to 8 h) | A "galla full" signal; Rani's shift report; the partner bonuses |
| A reason to come back daily | Daily gift (7-day card), daily special dish, daily tasks | Rani's morning salaam, Simran's daily message, the daily staff moment |
| Named workers | Names and models for every cook, waiter and cashier | A personal record for each (loyalty, hikes, leave, partner) |
| A pacing calculator | `tools/sim/content10h.py`, with a visits-per-day mode | Months, live goals, staff and the galla rules |
| A web version | The whole current game, ported file by file | The year itself |

## 3. Where the agreed design clashes with what is built or measured

Each of these needs your decision (section 8). My recommendation is given.

| # | The clash | My recommendation |
|---|---|---|
| 1 | **Web first, or both together.** On 23 Nov you chose "web first, phone catches up". The web version did not exist then. It is now a full copy of the Godot game, and every change since has been made in Godot and copied to the web in the same step. The test robots also live on the Godot side. | Keep doing each step in both. Web-only work would let the two games drift apart and would lose the robots. You still see each stage in the browser first. |
| 2 | **CHOWKIDAR and the galla.** The design raises the away limit with a galla upgrade (to 4 h in month 3) and then 2 h per junior partner, up to 10 h. On 8 Dec the CHOWKIDAR was built and already goes to 8 h on its own. | Keep the CHOWKIDAR as the month-3 upgrade, cut it to two levels (3 h, 4 h), and let each partner add 2 h, up to 10 h. |
| 3 | **Daily gift and morning salaam.** The design has a 7-day salaam with Rani. The daily gift built on 8 Dec is the same idea paying cash only. | Turn the gift into the salaam: same card, Rani greets, later days give a recipe star and a staff gift. One system, not two. |
| 4 | **Away pay against 60-minute months.** Described in section 1. | Month goals count things done with the game open (travellers served, plates, stars), never cash. Stage 0 then sets the away numbers. Expect them to come out lower than 55 % and 10 h. |
| 5 | **The branch.** Month 11 has Pinky running the Haryana dhaba while you play NH 48. The save holds one dhaba; two running dhabas would mean rebuilding how the game is saved. | The branch is an income line with its own galla and a card showing Pinky at work. It is not a second dhaba you can walk around. |
| 6 | **The 10-hour plan of 3 Nov.** It has more highways (NH 19, NH 44 South) and Izzat perks. It was never approved. | Year one borrows only its recipe stars, Izzat stars, hotel, year review and clock guard. More highways wait for year two. |

## 4. The stages

Every stage ends with something you can play in the browser, the full test
runs, and a stop for your look. Stages 1 to 5 are built in the Godot game and
the web version together.

### Stage 0: prove the year on paper

**Done 16 Dec 2026: passes on paper. Result and final numbers:
[stage0-result.md](stage0-result.md).**

No change to the game.

- Add months, live goals, festival events, staff payments, the galla limit
  and the partner bonuses to the pacing calculator.
- Run three kinds of player through all 12 months: one who never stops, one
  who plays one sitting a day, and one who makes five short visits a day.
- **Pass mark:** every month takes 45 to 75 minutes for the first two
  players, the year takes 12 sittings or more for all three, and there is
  something affordable every 3 to 5 minutes.
- If it fails, the costs, goals and away numbers are changed until it passes.
  If it cannot pass, I stop and tell you before any building.
- **You get:** one page with the minutes per month for each player, and the
  final numbers.

### Stage 1: month one, playable

**Built 17 Dec 2026, pushed 393558f.** April plays from the tutorial's end to
Rani's hisaab card and START MAY, in the phone game and the web game. A test
player finished April in 61 minutes in the real game (paper: 55). What was
built and measured: [GDD-v3.md, "The 12-month year"](../GDD-v3.md). Owner's
choices of 17 Dec: the tutorial stays and April starts at its end; both games
together; the baraat bus stands in for the tractor. Not done: the web build
was not slimmed (no new art came in, so it stayed at 10.6 MB as one file).

April, Baisakhi: the chai cart and the shack.

- The month frame: a month counter, 3 to 5 goals a month, a goals chip on the
  screen, month locks on what can be built, and Rani's month-end hisaab
  screen that closes the month and opens the next.
- The festival list: the baraat code becomes a list of events. The first new
  event is the Baisakhi tractor convoy (30 kulhads in 3 minutes).
- Rani's lines for month one, and Simran's father's "no".
- A personal record for every worker (nothing shown yet).
- The web version is slimmed so the year's new art fits (section 7).
- **You get:** month one from first tap to the hisaab screen. This is the
  point to say whether a month feels right.

### Stage 2: staff careers and coming back

**Built 17 Dec 2026, pushed 6463124.** Hearts, payday, raises, stay offers,
the festival bonus, junior partners (built, open from month 7), one staff
moment a day under TEAM, the morning salaam, Simran's daily note, Rani's
shift report, the galla-full line and the clock guard, in both games. What
was built: [GDD-v3.md, "Staff careers and coming back"](../GDD-v3.md). Owner's
choices of 17 Dec: gift becomes salaam; hikes never block levelling; Stage 0
prices; any bonus choice meets the goal. Not built: phone notifications,
recipe stars (the salaam's star waits for Stage 3).

This is point 3 of your list, complete.

- **Loyalty:** five hearts per worker, with the effects in the design (hike
  requests at 2, 5 % faster at 3, a regular's tips at 4, partner at 5).
- **Payday** every Saturday, **salary hikes** at Lv 25, 50 and 100, the
  **stay incentive** (pay, or Rani talks them round, or two days' leave),
  the **festival bonus** (none, standard, generous), and the **junior
  partner** (built now, opens in month 7).
- One **staff moment** a day, waiting on the phone for an answer.
- **Coming back:** the morning salaam, Simran's daily message, the galla
  limit with a "galla full" signal, and Rani's shift report on the
  welcome-back card.
- While away: loyalty grows by 1 for each real day served, up to a weekly
  limit, and builds finish as they do today.
- A clock guard, so moving the phone's date cannot farm paydays or loyalty.
- **You get:** a dhaba whose workers ask for things, and four reasons a day
  to open the game.

### Stage 3: months 2 to 6, the first half-year

**Built and pushed 17 Dec 2026.** May to September play in both games:
five festivals with their own names, looks and lines on the tested guest
rush, the month locks below, Pinky's July job offer, Rani's rakhi scene,
recipe stars from September, the Family Dhaba at 12,000 and locked to
September. What was built: [GDD-v3.md, "Months 2 to 6"](../GDD-v3.md).
Owner's choices of 17 Dec: guest rush with a new look (not new rules);
simple stars (no Izzat); Rani's say is story only; reuse existing art.

May to September: the shack, the dhaba, Lv 100, the Family Dhaba.

- Five festival events: the loo afternoon, the power-cut night with lanterns,
  the offer for Pinky, the Tiranga rush, serving the father in the new hall.
- The story turns for each month, among them Rani's rakhi at Raksha Bandhan,
  when she asks for a say in the business. The father's visits 1 and 2 fall
  in months 2 and 6 without new code, because they already follow what you
  build.
- Today's things to build are locked to their month as in the design's
  table: tandoor, lassi and tables 1 to 3 in May; the dhaba in June; kadai,
  signboard and the third waiter in July; tables 4 to 5 and the second
  cashier in August; the Family Dhaba in September.
- Recipe stars (month 6).
- Prices and costs for months 1 to 6 set from Stage 0.
- **You get:** six sittings of the year.

### Stage 4: months 7 to 9

**Built 22 and 23 Dec 2026.** October to December play
in both games: Navratri, Diwali and the fog night on the tested guest rush,
Pinky's scripted partnership and a second partner, the hotel with four
rooms in three looks, and Izzat with three small perks. What was built and
measured: [GDD-v3.md, "Months 7 to 9"](../GDD-v3.md). Changed from the plan
below: no vrat thali menu, and hotel rooms are bought at once instead of
taking time to build.

October to December: Navratri, Diwali, the fog.

- Three festival events: the vrat thali, Diwali night, the fog night.
- Pinky becomes the first junior partner.
- The AC hall's tables 6 to 8 and the fourth waiter, locked to October.
- The highway hotel with its night shift, then rooms 2 to 4. This is the
  largest single piece in the plan.
- Izzat stars.
- Hotel rooms finish building while you are away, like the other builds.
- **You get:** nine sittings of the year.

### Stage 5: months 10 to 12 and the finish

**Built 23 and 24 Dec 2026.** January to March play in both games: the
move to NH 48, the old dhaba run by Pinky, a new hotel, three festivals, the
Holi scene and the year review. What was built and measured:
[GDD-v3.md, "Months 10 to 12"](../GDD-v3.md). Changed from the plan below:
Basant has yellow lights and no yellow menu.

January to March: NH 48, the branch, Holi.

- The move to NH 48 in month 10, with the father's visit 3.
- The branch, run by Pinky.
- Three festival events: the Lohri bonfire, the Basant yellow menu, the Holi
  rush.
- The ending: the year's books closed, the roka fixed at Holi, the year
  review, and the next region teased.
- "Galla full!" in the browser tab title. Phone notifications are a separate
  later step: they need a phone build, and a phone build needs your approval.
- **You get:** the whole year.

## 5. What each stage is checked with

- The existing test robots (tutorial, tapping, zoom, save safety) must still
  pass after every stage, with your real save untouched.
- Each stage adds its own test of the new rules, as the 8 Dec work did.
- Each stage is played in the browser on this Mac and checked against the
  Godot game.
- The pacing calculator is run again on the real numbers after Stages 3, 4
  and 5.
- **Not covered by any of this:** a real phone, and Hindi. Nothing in this
  project has been judged on a phone by me.

## 6. Size, roughly

Counted in the same "packages" as the earlier builds. The last big build
planned 21 packages and ran 45 once fixes and checks were counted, so the
right-hand column doubles the plan.

| Stage | Planned | With fixes and checks |
|---|---|---|
| 0 Paper test | 2 | 3 to 4 |
| 1 Month one | 4 | 8 |
| 2 Staff and coming back | 7 | 14 |
| 3 Months 2 to 6 | 8 | 16 |
| 4 Months 7 to 9 | 10 | 20 |
| 5 Months 10 to 12 | 7 | 14 |
| **All** | **38** | **about 75** |

These are estimates from the design, not from a count of the work. Stage 0
will sharpen them. I have not turned them into days, because the earlier
builds give me package counts and not reliable day counts.

## 7. Risks

| Risk | What the plan does about it |
|---|---|
| The year is shorter than 12 hours for real players | Stage 0 before any building; goals count live play; the calculator is run again after Stages 3, 4 and 5 |
| The build is too big to finish | Six stages, each a stopping point. Stages 0 to 2 alone give month one and all the staff upgrades |
| A lot of new art: 12 festivals, the hotel, the branch card | Each stage lists its art first; each new look is shown to you before it goes in. Festivals reuse the baraat's bus and decorations where they can |
| The web version passes 20 MB | Today it is about 18 MB unpacked and 8 MB as a download. The year adds an estimated 2 to 3 MB. Stage 1 removes about 2 MB of notes from the shipped code, and Rani's extra poses (3.7 MB with her first one) can load after the game has started. See decision 6 |
| Rules that follow real days (payday, loyalty, the daily moment) can be farmed by changing the phone's date | The clock guard in Stage 2. Today the gift is guarded; away pay is not |
| Old saves | New data is added beside the old and read with safe defaults. The save version is not raised |
| Hindi | Every new line is English only until you unfreeze Hindi. The year adds several hundred lines to translate later |

## 8. Decisions for you

| # | Question | Recommended | Other option |
|---|---|---|---|
| 1 | Build each step in Godot and the web together, or the web alone first? | Both together | Web alone first, as agreed on 23 Nov: quicker to show, but the two games drift and the robots are lost |
| 2 | What happens to the CHOWKIDAR? | Two levels (3 h, 4 h) from month 3; partners add 2 h each, up to 10 h | Leave it as built (to 8 h) and drop the partner hours |
| 3 | Daily gift or morning salaam? | The gift becomes the salaam | Keep both |
| 4 | What is the branch? | An income line with its own galla and a card | A second dhaba you can visit: a rebuild of how the game is saved |
| 5 | If Stage 0 shows 55 % and 10 h of away pay break the 60-minute month, may I lower them? | Yes, and show you the numbers | Keep them and accept shorter months |
| 6 | Is "under 20 MB" the download or the unpacked size? | The download (8 MB today) | Unpacked (18 MB today, tight once the year is in) |
| 7 | Where will the web game be published, and will it show adverts? | Not needed until Stage 5. Until then the ×2 offers are free on the web | |

## 9. Notes for the builder

Assumptions made where the design is silent:

- "6 months served" for a junior partner means six in-game months, not six
  real months.
- A month's goals are checked only while the game is open; away time never
  ticks a goal.
- The father's visits keep their present triggers (third table set, Family
  Dhaba, NH 48). Month locks on those purchases place the visits in months
  2, 6 and 10.

Where things go, following the existing pattern (modules in
`scripts/v3/core/`, listed in `SYSTEM_PATHS`, state under `save["sys"]`,
ported to `web/src/game/v3/core/` and listed in `web/docs/PORT_MAP.md`):

| Piece | Module key | Notes |
|---|---|---|
| Month frame | `year` | Month index, goal counters, month locks read by the build checks (`requires` is a plain string today, `game.gd:1724`), hisaab data. Never reset by a renovation or a move |
| Festival list | `event` | `baraat_event.gd` holds one event and the HUD one slot. Generalise to a table; keep loading today's `sys.event` shape |
| Worker records | `staff` | Keyed by worker name: loyalty, hikes taken, leave until, partner flag. No per-worker state exists today |
| Staff moments | `staff` | One a day, keyed by local day like `daily_gift.gd`; shown through the phone popup |
| Clock guard | top-level `max_seen` | From the 10-hour plan (X9.2); not built. Guards away pay, payday, loyalty, salaam |
| Galla limit | `watch` | `night_watch.gd` cut to two levels; partner hours and rate added through `Game.offline_cap_s()` and the offline rate |
| Salaam | `gift` | `daily_gift.gd` and `gift_popup.gd` extended, not replaced |
| Recipe stars, Izzat | `stars`, `izzat` | As X3.1 to X3.5 and X2.1; perks (X2.3) are out of scope |
| Hotel | `hotel` | As X6.1 to X6.4: an add-on module and world node, never a third layout; income on every rate path |
| Branch | `branch` | A rate line and a galla, no second simulation |

Tools: `tools/sim/content10h.py` with a new overlay for the year
(`--sessions 1x60`, `5x8`, and non-stop); `~/DhabaRushQA/qa` suites and
`gdtest.sh` for Godot; `check_port.py`, `lint_port.py` and the four web test
sets; `tools/web/make_html.py` for the build you look at.
