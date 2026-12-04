# Dhaba Rush: balance and pacing audit (audit 3)

4 Dec 2026, commit 4af24b3. Read-only. Nothing in the project folder was changed. Godot was not run.

**How far to trust this, in one paragraph.** The numbers below come from a small model I wrote from the game's own formulas (`scripts/autoload/game.gd`, `scripts/v3/world/sim.gd`) and `data/economy_v3.json`. It is a calculation, not a playtest. Where it can be compared with the project's own pacing tool it lands within 2 to 6 % (see "Cross-check"). One big thing is uncertain: since 5 Nov the road has no limit in the game, and nobody has measured how many travellers really arrive in that case. So I ran every case twice: "road follows" (what the code does today, my best guess of the numbers) and "road capped at 19.5" (what the docs and the pacing tool still assume). The truth is most likely between the two. Findings marked "from the code" do not depend on the model at all.

All money is in the JSON's reference units (the screen shows ×10). All times are after the tutorial, which takes about 3 minutes.

## 1. Timeline

| Milestone | Model, road follows, no ads, builds wait | Model, road follows, ads + FINISH NOW | Model, road capped, ads + FINISH NOW | Intended (GDD section 4-5, pacing tool run 26 Nov; capped road, ads, builds counted as instant) |
|---|---|---|---|---|
| Lassi built | 0:01:41 | 0:01:41 | 0:01:41 | 0:02:26 |
| Dhaba bought (450) | 0:05:39 | 0:04:56 | 0:04:58 | 0:07:28 |
| Dhaba opens | 0:10:39 | 0:04:57 | 0:04:59 | 0:12:28 |
| Kadai built | 0:13:19 | 0:10:43 | 0:11:28 | 0:15:56 |
| All 16 dishes (every counter Lv 100) | 0:38:19 | 0:35:24 | 0:39:59 | 0:42:20 |
| Family Dhaba bought (10,000) | 0:41:34 | 0:38:12 | 0:45:40 | 0:47:28 |
| Family Dhaba opens | 1:01:34 | 0:38:13 | 0:45:41 | not counted |
| Family: every counter Lv 100 again | 1:01:41 (7 s later) | 0:54:30 | 1:04:59 | 1:07:00 |
| NH 48 move bought (25,000) | 1:01:41 | 0:58:27 | 1:09:59 | 1:14:41 |
| NH 48 opens | 1:31:41 | 0:58:28 | 1:10:00 | not counted |
| End of new content (NH 48, 16 dishes) | 1:31:48 (7 s later) | 1:18:19 | 1:29:58 | 1:32:05 |
| Every counter at the Lv 300 cap | about 8:00 | about 7:40 | over 15 h | not stated (docs: about Lv 282 at 10 h) |

Other cases (model, road follows):

| Case | End of new content | Note |
|---|---|---|
| Road capped, no ads, builds wait | 1:48:49 | Family stage done 6 s after it opens (24 s for a player who buys nothing during the build), NH 48 6 s after |
| 3 sessions of 20 min a day, wall ads, ×2 welcome-back ad | 1:00 of play, start of session 4 | Offline pay = 88 % of all money from sales |
| 5 sessions of 8 min a day, no ads at all | 0:32 of play, start of session 5 | Offline pay = 110 % of sales |
| VIP ×2 from the start, no ads, builds wait | 1:12:24 | 50 of those minutes are the two build waits |
| Starter pack 1 min after the tutorial | 1:23:35 | Saves 8 min |
| Starter pack at 20 min | 1:30:13 | Saves 1.5 min |

Income per minute in the model (reference units; real / what the HUD's formula can show):

| Time | Road follows, no ads | Road capped, no ads |
|---|---|---|
| 0:00 | 67 / 68 | 67 / 68 |
| 0:10 | 354 / 267 | 267 / 268 |
| 0:20 | 1,005 / 639 | 605 / 607 |
| 0:40 | 2,914 / 1,489 | 1,167 / 1,171 |
| 1:40 | 19,866 / 8,733 (NH 48) | 3,875 / 3,888 (Family) |
| 3:00 | 39,877 / 14,290 | about 9,500 |
| 8:00 | 109,615 / 29,621 (all Lv 300) | about 17,300 |

## 2. Findings

### HIGH

**H1. After each timed build the next stage is over in seconds.**
- Where: `growth.builds.renovation.dur_s` (1200), `growth.builds.move.dur_s` (1800), `renovation.cost` (10000), `locations.nh48.cost` (25000), every `stations.*.level_cost_base`. Costs never grow with the ×2 and ×3 price multipliers (`game.gd:1539-1548` level cost, `game.gd:1685` build cost; no fame multiplier in either). Cash is kept through both resets (`game.gd:5240`, `5246`).
- Feel: "I waited 20 minutes for my Family Dhaba, it opened, and ten seconds later the game told me I had finished it."
- Numbers: taking all four counters from Lv 1 to Lv 100 costs 37,013, plus 1,370 for the three rebuilds. While the renovation is being built the old dhaba keeps earning: 20 min × 1,500 to 2,900 a minute = 30,000 to 58,000. While the move is being built: 30 min × 3,000 to 10,000 = 90,000 to 300,000. Model: Family stage finished 7 s (road follows) or 6 to 24 s (capped) after it opens; NH 48 finished 6 to 7 s after it opens. With FINISH NOW ads instead of waiting the stages last 16 and 20 minutes, against 35 to 40 for the first dhaba. This holds in both road cases, so I trust it.
- The GDD says the build waits "make it slower". The model says they make the next stage disappear. This was not re-run after the timed builds went in (6-7 Nov).
- Suggested change: make costs follow the price multiplier (a per-stage cost multiplier of about ×2 for the Family Dhaba and ×3 to ×4 for NH 48 on level, hire, speed, staff and table costs), and price the move from the Family Dhaba's real income. Or cut the two build times to about 5 minutes. Doing both is safest.

**H2. Time away pays more than playing, so session players finish everything on day 1.**
- Where: `offline.rate` 0.25, `offline.cap_hours` 2.0, `offline.ad_mult` 2.0; `game.gd:4785-4840`. Builds also finish while away (`game.gd:884-885`).
- Feel: "Every time I open the game I am handed enough cash to buy everything in sight, so I never have to earn anything."
- Numbers (from the code): 2 hours away pays 30 minutes of the HUD's takings, 60 with the ad. At the "all 16 dishes" moment that is 44,700 or 89,300, against 10,000 for the renovation and 37,013 for the whole Family ladder. Model: 3 × 20 min a day ends the content after 1:00 of play; 5 × 8 min a day with no ads at all ends it after 0:32 of play. Offline pay is 88 to 110 % of all sales money. The GDD already says this from a 3 Nov run (0:37 and 0:24); it is still true with the growth stages.
- Suggested change: `offline.rate` 0.25 to about 0.10, or cap one welcome-back at a share (say half) of the next goal's cost. This matters more than any other number if session players are the target.

**H3. REMOVE ADS (₹149) can be bought and does nothing today.** (From the code, no model.)
- Where: `scripts/v3/ui/settings_popup.gd:207-212` shows the button; `config/monetization.cfg:54` `interstitials_enabled=false` and `:71` no triggers; `income.remove_ads_mult` 1.0; the only place the purchase is read is the forced-ad rule (`scripts/autoload/ads.gd:194`, `:402`). It does not skip rewarded ads.
- Feel: "I paid to remove ads and nothing changed, because there were no forced ads to remove."
- Suggested change: hide the button until forced ads are switched on, or give the purchase a real benefit (for example rewards without watching, or `remove_ads_mult` 1.25).

**H4. The starter pack (₹49) is almost worthless by the time it can be offered.**
- Where: `offers.starter.amount` 1500 (fixed); offered only from session 2 (`scripts/v3/core/offers.gd:207-216`).
- Feel: "I paid ₹49 and it bought about two minutes of what my dhaba earns anyway."
- Numbers: 1,500 = 22 min of income at the end of the tutorial, 4 to 6 min at 0:10, 1.5 to 2.5 min at 0:20, under 1 min at 0:30. One free wall ad pays 1 minute. The first free welcome-back pays 8,000 to 38,000. Model: bought at 1 min it saves 8 minutes of a 92-minute game; at 20 min it saves 1.5.
- Suggested change: size it in minutes of takings when first shown (for example 60 minutes of the reward rate, never under 1,500), like every other reward.

**H5. The "/min" number, the ad, card and chest rewards and the offline pay still use the old road limit of 18 travellers a minute.** (The cap is from the code; how much is lost is from the model.)
- Where: `game.gd:2666-2678` (`_takings_thr`, `arrivals_cap_per_min` = `traffic.travellers_per_min` 18), `game.gd:5111-5114` (the signboard adds 0 once the road follows), `game.gd:2640` (reward rate), `game.gd:2838` (offline). The world itself has no limit since 5 Nov (`sim.gd:1687-1694`, `FOLLOW_CAP_TPM` 999). The helper in `scripts/v3/core/readout.gd:271` was updated for this; these functions were not.
- Feel: "I upgraded my cashier, more people are paying, but the number at the top did not move."
- Numbers: the Sim's arrival target passes 18 a minute within the first minutes of free play (two waiters and two cashiers already allow 19 to 24). From then on the HUD figure can only grow with prices. In the model real takings are ×1.3 the HUD figure at 0:10, ×2.0 at 0:40 and ×3 or more late. Rewards and offline pay are sized on the smaller number, so they are worth less than designed (rewards 7 to 13 % of sales in the model, against the GDD's 37 %).
- Also: `tools/sim/pacing_v3.py:1437` still caps arrivals at 19.5, so every timing in the docs describes a game that no longer exists (the GDD admits this in section 4).
- Suggested change: when the road follows the dhaba, drop the 18 cap in `_takings_thr` and `real_income_per_min` (use the slowest stage), teach the pacing tool the same rule, then measure real arrivals in the game once and re-run the timings.

### MEDIUM

**M1. The signboard probably does next to nothing.** (From reading the code; not measured.)
- Where: `signboard.cost_base` 250, `cost_growth` 1.6, `rush_per_level` 0.25, `rush_windows`; `game.gd:5148-5163`; `sim.gd:1692-1694`.
- Feel: "I bought four signboard levels and my takings look the same."
- Numbers: 4 levels cost 2,314; 6 levels cost 6,574. The rush multiplies an arrival target that is already equal to what the dhaba can serve, so extra travellers only stand at the gate. The code's own comment calls its 5 % per level estimate "an upper bound", yet the NEXT chip offers the signboard on that estimate. My reading: at best about 2 % from level 1 (it fills the 8 to 10 % slack) and nothing from levels 2 to 6. `signboard.tpm_per_level` and `offer_payback_min` describe the old rule.
- Suggested change: measure takings with signboard 0 and 4 in a fixed-length headless run. If it is flat, make the rush raise the bill (for example +10 % prices per level during rush hours) instead of arrivals.

**M2. Minutes 2 to 10 of free play are thin.**
- Where: `growth.builds.dhaba.cost` 450, `dur_s` 300; shack caps in `growth.stages[1]` (3 tables, 2 waiters).
- Feel: "I built the lassi, and then for several minutes the only thing to do was watch the cash bar fill."
- Numbers: in every model run the player buys nothing useful from about 0:01:45 to 0:05:40 (3 to 4 min; purchases per minute in the first ten: 1, 3, 0, 0, 0, 11, 47, 39, 25, 25). LEVEL UPs can be afforded but each pays back in 10 minutes or more, so they only delay the dhaba. The project's own tool shows the same gap, 2:26 to 7:28. Then comes the 5-minute build (an ad skips it), then 2.7 to 5.8 minutes saving 1,120 for the kadai and its waiter. Nothing new is unlocked between the lassi (0:01:41) and the dhaba opening (0:10:39) except the Lv 25 dishes.
- Suggested change: dhaba cost 450 to about 250, or a fixed card reward of about 150 for building the lassi; and make the first dhaba build 120 s or give it a free FINISH NOW like the shack's.

**M3. From Lv 100 to Lv 300 a LEVEL UP shows no gain the player can feel.**
- Where: `milestone_cost_mult` 1.8 against `milestone_price_mult` 1.3; `stations.*.max_level` 300.
- Feel: "Level 101 costs twice as much as level 99 and adds five paise to a cup."
- Numbers (one LEVEL UP's payback at 18 travellers a minute): the level just before a milestone pays back in 1 to 3 min; the level just after pays back in 9 to 23 min at Lv 25, about 50 at Lv 50, 155 to 188 at Lv 100, 645 to 753 at Lv 150, 2,279 to 2,628 at Lv 200, about 9,800 at Lv 250 (almost 7 days). Only the ×1.3 step every 50 levels is worth anything. Reaching the cap takes about 8 hours non-stop if the road follows and more than 15 if it is capped, with nothing new after 1:18 to 1:32. The docs already say this; it is the size of the gap that matters for "10 hours".
- Suggested change: no number fixes an empty stretch; until more content is built, consider stopping at Lv 150 or putting a price step every 25 levels so each goal is 2 to 5 minutes away.

**M4. Cashier and waiter levels 60 to 100 cannot be reached, and waiter speed has no ceiling.**
- Where: `galla.max_level` 100, `galla.upgrade_cost_growth` 1.2, `waiters.max_level` 100, `waiters.upgrade_cost_growth` 1.2, `waiters.speed_step` 1.05; `game.gd:2191`, `scripts/v3/world/waiter.gd:413` (no clamp).
- Feel: "The bar says 100 levels but each one costs more than a day's takings", and for anyone who pushes: "my waiters teleport".
- Numbers: one cashier level costs 30,335 at Lv 50, 187,825 at Lv 60, 7.2 million at Lv 80, 276 million at Lv 100, each for +2 %. One waiter level costs 45,502 at Lv 50, 281,738 at Lv 60, 414 million at Lv 100. The best end-game income in the model is 25,000 to 110,000 a minute. The model's player stops at cashiers Lv 62 to 70 and waiters Lv 19 to 20. Waiter walk speed is ×2 at Lv 15, ×4.1 at Lv 30, ×10.9 at Lv 50 (about 34 m/s), ×125 at Lv 100.
- Suggested change: `max_level` 40 to 50 for both, or cost growth 1.12; cap the walk speed at about ×3 and let later levels add tray size instead.

**M5. With the road following the dhaba, the two cashiers decide almost everything.** (Model, road-follows case.)
- Where: `galla.max` 2 (also in the Family Dhaba with 8 tables and 4 waiters), `galla.service_div` 1.02.
- Feel: "Whatever I buy, the line at the cash counter is the problem, and each fix is 2 %."
- Numbers: the cashiers are the slowest stage from about minute 8 to the end in both road-follows runs. In 8 hours the model's player bought 247 cashier levels, 100 waiter levels, 10 cook hires, 19 SPEED levels and 3 tables. With the road capped it is the opposite: at NH 48 the dhaba runs at full takings with every cook, waiter and cashier at level 1, so everything except LEVEL UP is dead.
- Suggested change: decide which of the two games is wanted. If the road follows: a third cashier in the Family Dhaba and `service_div` about 1.03.

**M6. SPEED costs the same as a second cook and does a fortieth of the job.**
- Where: `stations.*.proc_cost_base` equals `hire_cost_base` (10, 20, 50, 150); `processing_div` 1.025; `processing_max` 30.
- Feel: "I tapped SPEED three times for a task and nothing got faster."
- Numbers: cook 2 doubles the counter for 10 to 150; SPEED level 1 adds 2.5 % for the same price. All 30 SPEED levels cost 11,819 (chai) to 177,282 (kadai) for ×2.1. The fixed card `chai_proc3` asks for it, and the tutorial buys one.
- Suggested change: SPEED base price about a third of the cook's, or `processing_div` 1.05 with 15 levels.

**M7. Tables 4 to 8 barely pay by the game's own seat formula.** (Lower confidence.)
- Where: `seating.table_costs` 30, 75, 180 then ×2.4 (432, 1,037 in the Family Dhaba).
- Numbers: 12 seats can turn over 43 to 58 travellers a minute by the formula in `sim.gd:1646-1647`; nothing else allows more than about 24 early and 35 to 65 late. The model bought 3 tables in 8 hours (road follows) and none (capped). Real buses arrive in bursts of up to 18, which the model does not see, so tables may matter more in play. Worth one measured run.

**M8. Task cards will clog late in the game.** (Arithmetic, not simulated.)
- Where: `tasks.generators.rotation` (galla_level, waiter_level, level), `galla_level_step` 5, `waiter_level_step` 5, `reward_minutes` 0.25; `game.gd:3967-4046`. No card can be swapped.
- Feel: "All three task cards ask for things that cost an hour of takings and pay fifteen seconds."
- Numbers: each new cashier or waiter card costs about ×2.5 the last one (1.2^5). After about 200 claims (5 to 6 hours) a cashier card costs 226,000 to 565,000 and pays about a quarter-minute of takings. A "10 more levels" card for the kadai past Lv 250 costs about 1.4 million.
- Suggested change: skip a generated card whose cost is more than about 5 minutes of the reward rate, or allow one free swap.

### LOW

- **L1. Free boost during the renovation and move builds.** `game.gd:2579-2588` pays back everything spent on levels, staff and tables when the build finishes, while the extra income and the task-card progress stay. The model's player took chai to Lv 200 for free during the wait. Harmless next to H1; fix H1 first.
- **L2. The phone's clock.** Offline pay and build timers read the device clock (`game.gd:870`, `7026`). Setting it 2 hours ahead gives 30 to 60 minutes of takings and finishes any build. Normal for an offline game; worth a thought before friend visits show dhabas to other people.
- **L3. Ad cap.** The 10-ads cap resets only on a relaunch, and a relaunch brings the next bubble after 120 s instead of 240 s (`ad_bubble.first_delay_s` against `interval_s`). The GDD lists this as an open question.
- **L4. Hidden coins.** Every chest pays 10 Sikke (`tasks.chest_reward.sikke`), but the coin feature is off and nothing in the game spends them.
- **L5. Stale or unused numbers.** `signboard.tpm_per_level`, `signboard.offer_payback_min` and the signboard comment (old road rule); two different road limits, `traffic.travellers_per_min` 18 and `traffic.ramp_max_tpm` 19.5; `tasks.defs.tandoor_l10` is never handed out; the lassi and kadai comments still quote old prices (600, 25,000), marked as history.
- **L6. Very large numbers.** No overflow found. The largest price in the data is 573 Cr on screen (cashier 2, Lv 100). Prices at Lv 300 on NH 48 are under ₹20,000 a plate on screen. Cash passes 999 Cr only after well over 100 hours; the Indian format then switches to "10.0B" (already listed as XD14).

### Checked and found fine

- Every task id in `tasks.start` and `tasks.sequence` is defined; every dish key and counter id in the cards exists; every dish model and prop named in both menus has a file; the NH 48 palette exists.
- The unlock order works: the lassi needs 2 waiters and the shack allows 2; the kadai needs 3 and the dhaba allows 3; the dhaba needs the lassi and 3 tables and the shack allows 3; after the move the three counters can be rebuilt in order.
- LEVEL UP value is even across the four counters once all are built (payback times within about 20 % of each other at the same level), so no counter is a trap.
- The fixed early card rewards (53, 70, 150) and the reward floors (card 20, ad 50) are in proportion to early income (67 a minute at the start).
- Aaj ka special (+3 to 15 % of the bill), the weekend baraat (12 minutes of takings over three steps) and friend visits (off; at most about 13 minutes of takings a day) are small next to offline pay.

## 3. Cross-check against the project's own pacing tool

I ran `tools/sim/pacing_v3.py --growth --promo --seeds 40 --minutes 120` read-only (no files written). It gave the GDD's numbers: lassi 2:25.50, dhaba bought 7:28, open 12:28, kadai 15:56, all 16 dishes 42:19.50, renovated 47:27.50, Lv 100 again 67:00, moved 74:41, end 92:04.50. My model in the nearest setup (road capped, ads, builds instant) gives 39:59, 45:40, 1:04:59, 1:09:59 and 1:29:58: 2 to 6 % earlier from the dishes mark on, and 25 to 30 % earlier in the first 15 minutes because my player hires the second tandoor cook at once and takes a FINISH NOW on the dhaba.

## 4. The model's assumptions and limits

- **What it is.** One-second steps, expected values, no randomness, no travellers walking. Prices, level, hire, speed, staff, table, signboard, build, renovation and move costs, the order shares and the reset rules are copied from `game.gd`. The serving limits follow `Sim.capacity_estimate()`: waiters, cooks (at 0.9), seats, cashiers.
- **Start.** The end of the tutorial as the pacing tool has it: cash 3.54 plus the 53 card, chai Lv 12 with SPEED 1, tandoor built, cashiers Lv 3 and 2, 2 waiters, 3 tables, in the shack. The tutorial itself was not modelled.
- **Arrivals.** Travellers arrive at 0.92 × the slowest stage (0.92 is the project's own measured figure, taken with the old road limit). "Road follows" has no other limit; "capped" adds 19.5 a minute. Nobody has measured the game without the limit, and parked lorries, buses, the crossing and the gate line may hold real arrivals below my figure. This is the model's largest unknown and it moves every road-follows number.
- **Waiter trips** are an estimate: 6.2 s for a two-item order at 3 tables, +0.55 s per extra table, divided by waiter speed. The pacing tool's figures are 6.2 to 8.0 s.
- **Seats.** I added the arrival-room rule with a guessed 12 s to arrive and walk in. Lingering is ignored.
- **The player** buys whatever pays back fastest, aims at the next price step or tray level, saves for a build when nothing pays back before it could be afforded, and pushes every counter to Lv 100 before going higher. Real players are slower and less tidy, so real times are longer.
- **Rewards** are rough: one task card every 100 s paying a quarter-minute of the HUD rate (at least 20), a chest every 10 cards, wall ads every 240 s up to 10 per hour-long sitting. The 36 fixed cards are not followed one by one.
- **Not modelled:** the signboard's effect (treated as zero), the daily special, the baraat, friend visits, the story, the day and night cycle, the price and payment delay of about 20 to 40 s per traveller.
- **Sessions:** each break is 3 or 4 hours, so every return hits the 2-hour cap.
- **Not a playtest.** Nothing here says how the game feels. The model can say "nothing worth buying for 4 minutes"; only a person can say whether those 4 minutes are boring.

Model and outputs: `model.py`, `scenarios.py`, `checks.py`, `extra.py`, `sc_*.txt`, `pacing_growth_promo.txt` in this folder.
