# Dhaba Rush: full audit, 4 Dec 2026

Checked at commit `4af24b3`. Nothing in the game was changed.

## How this was done, and how far to trust it

- Six checkers each read one area of the project: game code, newest features
  and web-vs-phone differences, balance, release readiness, art and screens,
  the web engine.
- Every item marked **checked twice** below was then re-read in the code by a
  second pass. Items without that mark rest on one checker's reading.
- The automatic tests were run: Godot quick suite PASS (real save untouched),
  web tests 626/626, 136/139 (the 3 known), 1559/1559, 428/428.
- **Nobody looked at a phone.** Nothing here says how the game looks, sounds,
  feels or how fast it runs on a real device. The balance times come from a
  calculation, not from play.

The six detailed reports, with file and line for every item, are in
[detail/](detail/).

## The short version

The game's code is in good shape: the tests pass, and the checkers found no
way to get paid twice, lose a purchase, or get stuck for good. The problems
are elsewhere:

1. **A save can be lost in two rare cases** and there is no backup copy.
2. **The web version has an open back door**: a link can switch on every
   cheat, and can wipe the save of whoever opens it.
3. **The game is short and lopsided right now**: about 1.5 hours of new
   things, each later stage is over seconds after it opens, and two things on
   sale do little or nothing.
4. **It is not ready for the store**, mostly for reasons outside the code
   (real ad ids, privacy page, store pictures, tester round).
5. **Most of the November art and screen findings are still open** (73 of
   126), because they need new art or owner decisions.

## 1. Fix first: things that can cost a player their progress

| # | What happens | When | Status |
|---|---|---|---|
| A1 | The save is replaced by a broken one; next launch starts from zero | The phone's storage is full (or the write fails) while saving | checked twice, `scripts/autoload/game.gd:6704` |
| A2 | A save the game cannot read is thrown away and overwritten within seconds; no backup is kept | Damaged file, or a save from a different version | checked twice, `game.gd:6803`, `:753` |
| A3 | Web: a link ending in `?debug=1&args=--fresh` wipes the save of anyone who opens it | Any player, any link | checked twice, `web/src/gd/platform.js:288`, `web/src/game/v3/main3.js:1074` |
| A4 | Web: the same `?debug=1` gives free purchases, free money, free ad rewards and about 60 other developer switches | Any player who learns the trick | checked twice, `store_backend_stub.js:67` |
| A5 | Web: the save can vanish quietly (iPhone Safari clears it after 7 days away; private mode keeps nothing) and the player is never told | Normal use on iPhone | one checker, likely |
| A6 | Web: two tabs open overwrite each other's save | Two tabs | one checker |

A1 and A2 are small fixes (check the write worked; keep the last good save as
a backup). A3 and A4 are one fix: the debug switch must not be reachable on
the public page.

## 2. Bugs a player would notice

| # | What happens | Status |
|---|---|---|
| B1 | After FINISH NOW (watch an ad) on a building, sound can stay silent or very quiet until the app is reopened | one checker, traced (`main3.gd:629`, `:854`) |
| B2 | Saying no to the tutorial's FREE BONUS leaves the 100-coin bubble up all session and blocks the normal ad bubbles | one checker, traced (`director.gd:1531`) |
| B3 | HIRE / UPGRADE buttons in the STAFF, MENU and BARAAT panels act on touch-down, so starting a scroll on one can spend cash | one checker, likely |
| B4 | Moving the phone clock forward pays away-earnings and finishes buildings at once, again and again | one checker, traced |
| B5 | Web: memory only grows over a long session; every finished timer and animation is kept forever | checked twice (`web/src/gd/object.js:27`); how fast it hurts a phone is not measured |
| B6 | Web: after an update, players can get old and new files mixed, because file addresses never change | one checker; depends on the host |
| B7 | Web: one lost finger-lift makes all taps dead until reload | one checker; how often it happens is unknown |
| B8 | Web: iPhones older than iOS 16.4 sit at 0 % with no message | one checker, likely |
| B9 | Web: the game is about 17.7 MB, not the 15.4 MB the size sheet says (headroom to 20 MB is about 2.3 MB) | one checker |

## 3. Balance and pacing

From a calculation with a tidy "always buys the best thing" player. Real
players are slower. One big unknown: nobody has measured how many travellers
arrive now that the road follows the dhaba.

| Milestone | Calculated | Planned in the docs |
|---|---|---|
| Dhaba opens | about 0:11 | 0:12 |
| All 16 dishes | about 0:38 | 0:42 |
| Family Dhaba opens | about 1:02 | not stated |
| NH 48 opens, end of new things | about 1:32 | 1:32 |
| Every counter at level 300 | about 8 h | not stated |

So the game has about 1.5 hours of new things today. The 10-hour content plan
from 3 Nov is designed but not built.

| # | What the player feels | Status |
|---|---|---|
| C1 | Each later stage is finished seconds after it opens: the 20 and 30 minute build waits earn far more than the whole next stage costs | calculation; holds in both road cases |
| C2 | Being away pays as much as or more than playing | calculation |
| C3 | REMOVE ADS (₹149) is on sale and changes nothing: forced ads are already off and its income bonus is set to ×1.0 | checked twice (`config/monetization.cfg:54`, `data/economy_v3.json:14`) |
| C4 | The starter pack (₹49) is offered when its cash is worth about two minutes of play | calculation |
| C5 | The "/min" number on screen, rewards and away-pay still use the old road limit, so upgrades stop moving the number and real takings are well above what it shows | formula checked twice (`game.gd:2666`, `sim.gd:1687`); size of the gap is a guess |
| C6 | The signboard probably adds almost nothing | read from code; needs one measured run |
| C7 | Minutes 2 to 10 have stretches with nothing worth buying | calculation |
| C8 | Levels 100 to 300 give no gain a player can feel; cashier and waiter levels 60 to 100 cannot be reached | arithmetic |
| C9 | SPEED upgrade and tables 4 to 8 are weak buys; the cash counter is the limit most of the game | calculation; tables need one measured run |

Checked and fine: no missing ids, the unlock order works, no number gets too
big for the screen.

## 4. Ready for the store? No.

**Secrets: clean.** No password, key or signing file is in the public
repository or its history. `keystore/` is ignored and was never committed
(checked twice).

Cannot release without:

1. Real ad ids (only Google's test ids are in the file).
2. Analytics keys (empty, so a soft launch would measure nothing).
3. A hosted privacy policy and its link in the game; 10 blanks in the policy,
   7 in the terms.
4. Store products (VIP, Remove Ads, Starter Pack) created in Play Console; no
   file shows this was done.
5. Fresh store screenshots and feature graphic; the current ones show the old
   narrator.
6. The 12-tester, 14-day closed test; no file shows it has started. If it has
   not, the 15 Dec date in the launch checklist cannot be met.
7. A release build proven on a phone installed from Play.

Should fix before release:

- The public repository holds everything: source, all numbers, and the
  launch, legal and competitor plans (`docs/` is about 460 MB). There is no
  licence file. Worth deciding whether it should stay public.
- The Mac login name appears in folder paths in at least 81 tracked files.
- `web/` is probably being packed into the Android build (about 13 MB of
  duplicates). Read from the settings, not from a build.
- The version is still 0.3.7 after a month of features.
- The app icon and start screen show Munshi-ji, who is no longer in the game.
- "FINISH NOW" starts a video ad without saying it is an ad.
- No licences screen in the game; three.js is missing from the third-party
  list.
- No tests run automatically on GitHub.

## 5. Friend visits (switched off today; fix before switching on)

| # | What happens | Status |
|---|---|---|
| D1 | The server counts days by world time, the game by phone time: in India a repeat visit between midnight and 5:30 looks counted but gives the host no guest | checked twice (`worker.js:42`, `visits.gd:717`) |
| D2 | Any "not found" answer, even a server hiccup, is taken as "dhaba gone": the count resets and old visits are paid again | checked twice (`visits.gd:263`) |
| D3 | Sharing with no network still says "Link copied", but the friend sees "closed" | one checker, traced |
| D4 | A real link will most likely show "Not found" instead of the get-the-game page | one checker; the server has never been run |
| D5 | The server stores whatever it is sent; the "no names" promise is kept only by the game, not the server | checked twice (`worker.js:100`) |
| D6 | The privacy policy says "we have no game server"; there is no way to delete a shared dhaba | one checker |
| D7 | No single link form works for both the phone game and the web page | one checker |
| D8 | Visit screens skip the shared screen patterns (own frame, own notch maths, no text fitting) | one checker |

Found sound: the player's own save during a visit, code and secret making,
the server's database calls. The web and Godot versions use identical
numbers, and no game function is missing from either.

## 6. Art and screens: what is left from November

Of 126 earlier findings: **33 fixed, 73 still open, 16 cannot tell from
files, 4 dropped.** The quick fixes (colours, light, skin tones, jackets, two
sounds) are in. Almost nothing that needs new art or new models was done, and
none of the 35 owner decisions (OD1 to OD35) is recorded as decided.

Biggest still open:

- Hired cooks are copies of each other (no models for Rinku, Gurmeet, Jassi).
- Plates vanish on table tops; name signs are cut by the frame; empty floor
  with no dressing.
- Six NH 48 dishes reuse NH 44 pictures; banknote art is copied.
- Very small text (10 to 15 px) in the meter and BUILD screens.
- The colour sheet is now stored 168 times (was 115).

New:

- Many buttons are well under fingertip size (the "i", the gear, meter rows,
  every close X). Read from sizes in code; needs eyes on a phone.
- Green gain text on cream cards is hard to read (contrast about 3.2 to 1).
- Simran's avatar picture is missing (shows an "S").
- Models: all 174 are within their triangle limits and all 31 walkers have
  the six named pieces.

## 7. What this audit did not cover

- Anything seen or felt on a real phone: looks, sound, speed, heat, battery.
- About 40 % of the biggest code file (`game.gd`) and the developer test
  harness were not read line by line.
- Line-by-line comparison of web and Godot game rules (numbers and function
  lists were compared; a few spots were checked by hand).
- Hindi text (frozen on purpose).
- Real ad, store and network behaviour.

## Suggested order

1. A1 to A4: save safety and the web back door. Small, and they protect
   players.
2. C3: decide what REMOVE ADS should do, or take it off sale.
3. B1 to B3: the three player-facing bugs.
4. C1, C2, C5: the pacing problems. These tie into the 10-hour content plan,
   so they are an owner decision first.
5. The store list in section 4, most of which only the owner can do.
6. D1 to D8 before friend visits is switched on.
