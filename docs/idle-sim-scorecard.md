# Dhaba Rush against the idle simulator standard

Scored 8 Dec 2026, against the 15-line checklist in
[idle-sim-standard.md](idle-sim-standard.md). Game as it is at commit
`1330ec8`.

**Score: 10.5 out of 15** after the daily gift and the watchman were built
later on 8 Dec (it was 9 before). Eight lines are met, five are half met, two
are not met. (Yes = 1, Partly = half, No = 0.)

## How far to trust this

- Every line was checked against the game's code or settings, or against the
  game's own measured reports (the design document of 26 Nov, the audit of
  4 Dec, the benchmark of 7 Nov).
- Times in the first minutes come from the test robot that plays the
  tutorial. Later times come from a calculation, not from real play.
- **Nothing here was judged on a phone by me.** Lines about feel and speed
  say so.
- The standard's own numbers are rules of thumb, so a "No" means "below what
  the well-known games do", not "proven to lose players".

## The scorecard

| # | Checklist line | Score | What the game does today |
|---|---|---|---|
| 1 | First tap and first reward within 10 seconds | **No** | The opening is Rani's greeting and a camera ride with the first traveller. The first money appears at about 0:44 and the player's first purchase is at 0:49. Before that the only taps are to move Rani's lines along. |
| 2 | First helper working on its own within 5 minutes | **Yes** | The dhaba runs by itself from the first second (Pinky cooks, Chhotu serves). The first hires come at 1:31 (cashier) and 1:47 (waiter). |
| 3 | Always something to save up for, with the wait visible | **Partly** | The NEXT chip always names one goal and shows a savings bar. Missing: the bar shows money, not time left; the audit calculated stretches with nothing worth buying in minutes 2 to 10; after about 1.5 hours nothing new is left. |
| 4 | Costs rise steadily, with milestone jumps to aim for | **Yes** | Each level costs 2 % more, with jumps and a new dish at levels 25, 50 and 100. Weak spot: levels 100 to 300 give no gain a player can feel. |
| 5 | The current bottleneck is shown, and fixing it feels good | **Yes** | This is the game's strongest point: the meter, the red PROBLEM on the NEXT chip and the fix banner all name the slow stage. Weak spot: the "/min" number still uses the old road limit, so it shows less than the dhaba really takes. |
| 6 | Earns while closed, with a welcome-back screen and a doubling offer | **Yes** | WELCOME BACK pays a quarter of the takings and offers ×2 for an advert. It pays nothing under 10 minutes away, and the ×2 only shows after 30 minutes. |
| 7 | The away limit can be upgraded | **Yes** (was No) | Built 8 Dec: BUILD › CHOWKIDAR raises the limit from 2 hours to 3, 4, 6 and 8, kept for good. Warning: this adds away money to a game that already ends too fast (the 10-hour plan rejected a smaller version). No pacing run has been made with it. |
| 8 | A new place or a reset-with-bonus within the first day | **Yes** | The Family Dhaba (reset, prices ×2 for good) comes at about 47 minutes, the move to NH 48 at about 1:15. The opposite problem exists: each later stage is over seconds after it opens. |
| 9 | Something permanent carries across places or resets | **Partly** | The ×2 and ×1.5 prices, the wedding gate and VIP stay for good. There is nothing to collect or build up over weeks. Izzat and recipe stars are designed, not built. |
| 10 | Daily reward, tasks and at least one kind of event | **Yes** (was Partly) | Tasks: yes (3 active, a chest every 10). Events: yes (weekend baraat, a daily special dish). Daily reward: built 8 Dec, a GIFT button and a 7-day card that grows; a missed day loses nothing. Notifications: still none. |
| 11 | Every tap gives feedback; the world visibly improves | **Partly** | The place changes clearly at each stage (cart, shack, dhaba, family hall, Rajasthan look) and each new dish adds a prop. Between those, a level changes a number and not the look, and hired cooks are copies of each other. How taps feel was not judged on a phone. |
| 12 | Playable with one thumb; buy x10 and max | **Partly** | Portrait, with the main buttons along the bottom. There are no x10 or max buttons; LEVEL UP repeats while held, which does a similar job. Many small buttons (close X, gear, "i") are under fingertip size by their sizes in code. |
| 13 | Adverts are chosen and rewarded; purchases save time only | **Yes** | No forced adverts; three chosen ones (bonus bubble, ×2 away pay, finish a build). Nothing paid opens content. Two loose ends: REMOVE ADS is on sale and removes nothing, and FINISH NOW does not say it plays an advert. |
| 14 | Enough content for the first one to two weeks | **No** | About 1.5 hours of new things. A player doing five short visits a day reaches the end on day 1. The 10-hour plan is designed, not built. |
| 15 | Safe saves, fast start, runs on cheap phones, never gets stuck | **Partly** | Saves are now checked and a backup copy is kept (5 Dec). The known traffic jam is fixed (5 Dec). Still open: no copy of the save off the phone, so a new phone means a new game; moving the phone's clock forward pays away money again and again; start time and smoothness on a cheap phone have not been measured. |

## The player measures (section 15 of the standard)

**Not known.** Return rates, visit length and adverts watched can only come
from real players. The game has not had a tester round or a soft launch, and
its analytics keys are still empty, so today a launch would measure nothing.

## Other gaps the checklist does not ask about

- **Hands-on start.** The standard says start hands-on, then hand over. Dhaba
  Rush is hands-off from the first second; the player only buys and claims.
- **A second currency.** Sikke exist in the code and are switched off.
- **The first sale is later than it was.** The benchmark of 7 Nov measured it
  at 0:37; with the cart opening it is now about 0:44.

## What would raise the score most

In order of how much each matters to a player. All but the first are already
designed or listed in the benchmark; none is new.

1. **More game (line 14).** The biggest gap by far. Everything else matters
   less if the game ends on day 1. This is the 10-hour plan, waiting on the
   owner's decisions.
2. **Reasons to come back (lines 7 and 10).** The daily reward and the
   growing away limit were built on 8 Dec. Still missing: gentle
   notifications ("your build is done").
3. **Something that lasts (line 9).** Izzat or recipe stars from the 10-hour
   plan.
4. **A faster first reward (line 1).** Let the player tap and earn in the
   first 10 seconds, and move Rani's greeting after it. Small work, but it
   changes the tutorial, so it needs a fresh tutorial check.
5. **Small fixes (lines 12, 13, 15).** Bigger small buttons, decide what
   REMOVE ADS does, stop the clock trick, a save that survives a new phone.
6. **A phone test.** It does not raise the score by itself, but lines 11, 12
   and 15 cannot become a full Yes without one.
