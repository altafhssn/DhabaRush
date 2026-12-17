# What a standard idle simulator should be

Written 7 Dec 2026. A plain checklist of what players expect from an idle
simulator (AdVenture Capitalist, Eatventure, Idle Miner Tycoon, My Perfect
Hotel and games like them).

The numbers here are rules of thumb from how the well-known games in the genre
behave. They are starting points to tune from, not measurements from our own
players. For how Dhaba Rush compares with specific hit games, see
[benchmark/report.md](benchmark/report.md).

## 1. The promise

An idle simulator makes one promise: **your business keeps growing, and every
visit moves it forward.** The player sets things up, the business earns on its
own, and the player comes back to spend what it earned on something that makes
it earn faster.

Three things follow from that promise:

- **Always a next thing to buy.** The player should never open the game and
  find nothing worth doing.
- **Numbers that go up.** Income, levels and counts should rise visibly, every
  session.
- **Progress while away.** Closing the game must not feel like losing.

## 2. The core loop

Every idle simulator runs on the same four steps.

1. **Earn.** Customers or machines produce money without the player doing much.
2. **Spend.** The player buys an upgrade, a worker or a new station.
3. **Earn faster.** That purchase visibly raises income.
4. **Unlock.** Enough growth opens something new: a station, an area, a place.

The loop should take seconds at the start and stretch slowly. A good test: at
any moment, can the player say what they are saving up for and roughly how long
it will take?

## 3. The first five minutes

Most players who leave do so here, so this part matters more than any other.

| By this time | The player should have |
|---|---|
| 10 seconds | Tapped something and seen money appear |
| 30 seconds | Bought a first upgrade and seen income rise |
| 2 minutes | Unlocked a second thing (station, worker or product) |
| 5 minutes | Hired the first helper that works without tapping |
| End of first session | Seen a big goal ahead (new area, new place) and how to reach it |

Rules for the opening:

- **Play first, explain later.** Let the player tap before any long text.
- **One instruction at a time**, with a pointing hand, and never more than a
  line or two of reading.
- **No dead waits.** Nothing in the first minutes should take longer than a
  few seconds to afford.
- **Every step is a win.** Each tutorial step should end with a reward or a
  visible change.

## 4. Growth and numbers

The feel of the whole game comes from how costs and income grow.

- **Costs grow by a fixed percentage per level.** The usual range is 7 % to
  15 % more per level. Lower feels generous, higher slows the player down.
- **Income per level grows more slowly than cost.** This is what makes each
  item eventually "run out" and pushes the player to the next one.
- **Milestones give jumps.** At set levels (for example 10, 25, 50, 100) the
  item gets a big boost such as double income or double speed. These are the
  moments players remember and aim for.
- **Waits stretch gradually.** Seconds in the first session, minutes on day
  one, hours by the end of the first week. A sudden wall with no warning is
  where players quit.
- **Big numbers need short names.** Use 1.2K, 3.4M, 5.6B, and keep the same
  style everywhere.
- **One clear bottleneck.** At any time one thing should be holding the
  business back, and the game should show which one. Fixing it should feel
  good straight away.

## 5. Automation

The "idle" part is earned, not given at the start.

- **Start hands-on.** Tapping at first teaches what each part does.
- **Then hand over.** Managers, workers or helpers take over each job, one at
  a time. Each hand-over should feel like a relief.
- **The player's job changes.** From doing the work, to deciding what to
  improve, to planning the next place.
- **Tapping stays useful but never required.** A tap boost or speed-up is
  fine. A game that needs constant tapping late on is not idle.

## 6. Earnings while away

This is the feature the genre is named after. It is not optional.

- **The business earns while the game is closed.** Usually at a lower rate
  than active play, or up to a time limit.
- **A time limit that can be upgraded.** A common pattern is a few hours at
  first, growing to 8 to 12 hours or more through upgrades. The limit gives a
  reason to come back and something to improve.
- **A welcome-back screen.** Show how long the player was away and how much
  was earned, with one button to collect.
- **A doubling offer.** Watching an advert to double the away earnings is the
  most accepted advert in the genre.
- **The away amount should buy something.** If the player returns and still
  cannot afford the next thing, coming back felt pointless.

## 7. The long game: new places and starting over

One location cannot hold a player for weeks. Standard games use one or both of
these.

- **New locations.** Finish one business, move to a bigger one with a new look
  and bigger numbers. The first move should come inside the first session or
  the first day, so the player learns that this is how the game works.
- **Starting over with a bonus (often called prestige).** The player resets
  progress in exchange for a permanent boost that makes the next run much
  faster. The second run should feel clearly quicker than the first.

Either way, something must be permanent across places or resets: a boost,
special workers, a collection. That permanent layer is what long-term players
are really building.

## 8. Reasons to come back

A standard idle game is played in many short visits: a few minutes each,
several times a day. Each visit needs a reason.

- **Collect away earnings** (the main one).
- **Timed builds or research** that finish while away.
- **Daily rewards** that grow over a streak of days.
- **Tasks or goals** with rewards: a short list of what to do next.
- **Limited-time events.** A side business or themed event lasting a few
  days, with its own rewards.
- **Notifications, used gently.** "Your storage is full" or "Your build is
  done" is welcome. Nagging is not.

Each visit should follow the same shape: collect, spend, start something that
takes time, leave satisfied.

## 9. Depth

Once the main loop is understood, players need more than one way to grow.

- **Several upgrade types.** Station levels, worker speed, prices, capacity,
  permanent boosts. The player chooses where money goes.
- **Collectable helpers or items** with rarity levels, which can be upgraded
  over time.
- **A second currency** earned slowly and spent on permanent things. Keep it
  to two or three currencies in total; more than that confuses.
- **Meaningful choices.** At least sometimes, two good options and not enough
  money for both.

## 10. Feel

Idle games are simple, so the small touches carry a lot of weight.

- **Every tap answers back.** A bounce, a sound, a number flying up.
- **Money is visible.** Coins fly to the counter, the total ticks upward.
- **The world shows progress.** Upgrades change how things look: busier,
  bigger, shinier. A level 50 station should not look like level 1.
- **Big moments are celebrated.** Unlocks and milestones get a pause, an
  effect and a sound.
- **It is pleasant to just watch.** Customers, workers and small details
  moving on their own.
- **Sound can be turned off** easily, and the game plays fine without it.

## 11. Screen and controls

- **Portrait, one thumb.** Playable with one hand on a phone.
- **Money and income rate always in view** at the top.
- **The next best purchase is one tap away**, and affordable items are
  clearly marked (colour, badge or arrow).
- **Buy in bulk.** Buttons for x1, x10 and "max" once levels get high.
- **Few menus, shallow.** Nothing important more than two taps deep.
- **Readable at a glance.** Large numbers, clear icons, little text.

## 12. Earning money from the game

Idle games earn mostly from adverts the player chooses to watch, with
purchases on top.

- **Chosen adverts, always for a reward.** Double away earnings, a short
  income boost, a free speed-up, a free gift. The player presses the button;
  the advert is never a surprise.
- **Forced adverts are a risk.** They raise income per player in the short
  term and push players out. If used at all, keep them rare and never in the
  first sessions.
- **Standard purchases.** Remove adverts, a permanent income doubler, a
  starter pack with clear value, and packs of the second currency.
- **Fair to free players.** Everything should be reachable without paying.
  Paying saves time; it does not open a locked door.
- **Offers appear when they help.** A speed-up offer when the player is
  waiting, not at random.

## 13. How much game there must be

- **Hours, not minutes, of fresh content at launch.** Players who like the
  game will play many short sessions a day and finish thin games in two days.
  A common target is enough new things to last at least the first one to two
  weeks of normal play.
- **Something new regularly.** Every session early on, every day later.
- **An end that loops.** When hand-made content runs out, new places, resets
  and events keep it going.

## 14. Technical basics

Players never notice these when they work and leave at once when they fail.

- **Saving is safe.** Save often and on close. A lost save is the worst thing
  that can happen in this genre.
- **Away time is worked out correctly**, including after the phone restarts,
  and cannot be cheated easily by changing the phone's clock.
- **Starts fast.** Into play within a few seconds.
- **Runs on cheap phones.** Smooth on low-cost devices, without heating the
  phone or draining the battery.
- **Small download.** Smaller games get more installs.
- **Works without internet** for the main game.
- **Never gets stuck.** No state where income stops and the player cannot
  recover without restarting.

## 15. How to tell if it is working

These are the usual measures, with rough levels that are considered healthy
for a casual mobile game. Treat them as a guide.

| Measure | What it means | Healthy level (rough) |
|---|---|---|
| Day 1 return | Players who come back the day after installing | About 35 to 40 % or more |
| Day 7 return | Still playing after a week | About 12 to 15 % or more |
| Day 30 return | Still playing after a month | About 4 to 6 % or more |
| Session length | Minutes per visit | About 3 to 8 |
| Sessions per day | Visits per active player | About 4 to 6 or more |
| Chosen adverts watched | Per active player per day | Several |

Low day 1 return usually points at the first five minutes. Low day 7 usually
points at too little content or weak reasons to come back.

## 16. Common mistakes

- A long tutorial before the player gets to tap anything.
- A sudden wall where the next purchase is hours away, early on.
- Away earnings so small that coming back feels pointless.
- Nothing left to buy after a couple of hours.
- Too many currencies, menus or systems shown at once.
- Upgrades that change a number but nothing the player can see.
- Adverts that interrupt play.
- Constant tapping needed late in the game.
- Lost saves, or the game getting stuck.

## 17. One-page checklist

- [ ] First tap and first reward within 10 seconds
- [ ] First helper working on its own within 5 minutes
- [ ] Always something to save up for, with the wait visible
- [ ] Costs rise steadily, with milestone jumps to aim for
- [ ] The current bottleneck is shown, and fixing it feels good
- [ ] Earns while closed, with a welcome-back screen and a doubling offer
- [ ] The away limit can be upgraded
- [ ] A new place or a reset-with-bonus within the first day
- [ ] Something permanent carries across places or resets
- [ ] Daily reward, tasks and at least one kind of event
- [ ] Every tap gives feedback; the world visibly improves with upgrades
- [ ] Playable with one thumb; buy x10 and max
- [ ] Adverts are chosen and rewarded; purchases save time only
- [ ] Enough content for the first one to two weeks
- [ ] Safe saves, fast start, runs on cheap phones, never gets stuck
