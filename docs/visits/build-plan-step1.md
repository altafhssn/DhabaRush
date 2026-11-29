# Friend visits, step 1: build plan

27 Nov 2026. Follows [design.md](design.md) (approved 27 Nov).
Status: **plan for the owner to approve. Nothing is built.**

## Progress (29 Nov 2026)

| Part | State |
|---|---|
| A. Trials (Android link and share sheet) | **Not started.** Needs the owner's OK for test APKs |
| B. Server | Written (`server/visits/`), **never deployed or run**: no hosting account yet. The local stand-in (`tools/visits/local_server.py`) passes the 21-point rules check (`tools/visits/api_check.py`), including the helping-tap counts added in step 3 |
| C. Visits module | Built and tested (61 rule checks, headless) |
| D. Button and card | Built and tested. **Changed from this plan:** the button is in Settings, not the MENU sheet (MENU is the food menu). The first look uses a plain card, not a bottom sheet |
| E. Friend guest | Built and tested in the real scene over HTTP to the local stand-in (21 checks). The marker is a gold "FRIEND" tag over the head for now |
| F. Phones | **Not started.** Today the button copies the invitation on every platform, and a link reaches the game only through the debug flag `--visit=` |
| G. Web version | Ported; 150 new checks in `web/tests/platform_test.js` (438 of 438 pass). **Never run in a browser.** `web/tests/ref/platform_ref.json` was edited by hand for the new config section and should be regenerated in a QA slot. A web link form (`?d=CODE`) is read, but nothing makes such links yet |
| H. Tests and paperwork | Three test scripts in `tools/visits/tests/`; privacy policy section 4.5, a Data safety row and a GDD section drafted. The pacing simulator was not re-run: it has no way to add a daily reward |

Not seen on a screen yet: every check so far is headless. The card and the FRIEND tag need a look in a windowed run or a test build, which need the owner's OK.

The feature is **off in every build** until `config/monetization.cfg` `[visits] server_url` is filled in.

## What step 1 delivers

At the end of step 1 a player can:

1. tap **Show my dhaba** and send a link from the phone's share sheet;
2. a friend with the game taps the link, the game opens on a **dhaba card**
   (stage, location, dishes, takings) with a **Namaste** button;
3. Namaste pays the friend a small tip and counts the visit;
4. the host's game, next time it is online, sends in a **friend guest** who
   eats and leaves the big tip, and Rani says a friend sent them.

Not in step 1: walking into the dhaba, helping taps, the neighbours list.
The card is replaced by the walk-in visit in step 2; everything else built
here stays.

One size differs from the design note for this step only: with no helping
taps yet, Namaste pays the visitor the full **1 minute of takings** at once.

## Needed from the owner before the build starts

| # | What | Why | Blocks |
|---|---|---|---|
| 1 | An account to run the server (my suggestion: Cloudflare Workers, free tier; limits to be checked on the day) | The server must belong to the studio, not to me | Part B going live. Not parts A, C to H, which run against a local copy |
| 2 | A web address the studio owns for links, e.g. `littletagartstudios.com/dhaba/...` or a subdomain | Links must open the game on Android | Part F going live |
| 3 | The app-signing fingerprint from Play Console (App integrity page) | Android checks it before letting a web link open the game | Part F going live |
| 4 | Approval for test APKs during parts A and F | Links and the share sheet can only be tested on a real phone | Parts A and F |

Until 1 to 3 arrive, everything is built and tested against a local server
and a plain `dhabarush://` link.

## Parts

### A. Two quick trials first (half a day)

Both are things the game has never done, so they are tried in a scratch
copy before anything else is built on them.

- **Read the link that opened the game on Android**, from GDScript, at
  launch and when the game comes back to the front.
- **Open the Android share sheet** with a line of text, from GDScript.
- Add the link filter to the Android manifest from the export plugin
  (`addons/dhaba_export_guard` is already an export plugin; the manifest
  itself is in `android/build`, which git ignores, so it must not be edited
  by hand).

If either trial fails, the fallback is a small Android plugin (about one
extra day). The rest of the plan does not change.

### B. Server (1 day)

- New folder `server/visits/`. The repo is public, so it holds no keys or
  addresses of the live server; those live in the hosting account.
- Four calls, as in the design note: save a summary, read a summary, add a
  visit, read visits.
- The link page: what a phone without the game sees. One static page with
  the game's name and the two store buttons. No scripts, no trackers.
- The two small files that let Android and iOS open the game from the link.
- Rules: one visit per visitor per dhaba per day; visit rows deleted after
  two days; dhabas deleted after 90 days unopened; a per-address rate
  limit; bodies over 2 KB refused.
- `tools/visits/local_server.py`: a stand-in with the same four calls for
  tests, so no test ever touches the live server.

### C. Game: the visits module (1.5 days)

- New `scripts/v3/core/visits.gd`, registered as a seventh module in
  `Game.SYSTEM_PATHS`, in the same shape as the daily special
  (`setup`, `save_dict`, `load_dict`, `tick`, `on_launch`, `on_resume`).
- It keeps in the save, under `sys.visits`: the dhaba code and its secret,
  the visitor code, guests waiting to arrive, the day's counts for both
  limits, and the dhabas visited today.
- Network: one `HTTPRequest` node, 5-second timeout, never awaited by the
  game loop. Every failure is silent and retried on the next launch or
  resume.
- Server address in `config/monetization.cfg` under a new `[visits]`
  section. Empty address = the whole feature is hidden. That is also the
  off switch if the server ever has to be taken down.
- New numbers in `data/economy_v3.json` under `visits`: host tip minutes
  and floor, visitor tip minutes and floor, the two daily limits, the
  gap between guests.
- Tips go through `Game.add_reward()` with sources `friend_tip` and
  `visit_tip`, so analytics and tasks see them like every other reward.
- Analytics events: `visit_share`, `visit_made`, `friend_guest`.

### D. Game: button and card (1 day)

- **Show my dhaba** row in the MENU sheet (`scripts/v3/ui/menu_panel.gd`),
  shown from the first shack onwards, once the tutorial is done.
- First use shows one line under the button: what is sent (a random code
  and the dhaba's numbers, nothing about the player).
- The dhaba card: a bottom sheet in the house style, built from the
  summary, with Namaste and a close button. Card states: loading, ready,
  already visited today, daily limit reached, no internet, dhaba closed,
  update needed.
- All new text English only, added to the Hindi backlog list.

### E. Game: the friend guest (1.5 days)

- A new scripted arrival in `scripts/v3/world/sim.gd`, in the manner of
  `spawn_scripted()`: one traveller with a marker (a gift box over the
  head as a first look; the owner's open question 2 decides the final
  look), who takes a seat like anyone else.
- Arrives only after the tutorial, one at a time, at least a minute apart,
  never during a father's visit or while Rani is speaking.
- The tip is paid when the guest pays the bill. A guest not yet paid when
  the game closes stays in the save and comes again.
- Rani's chip line before the first guest of a session, added to
  `script_lines.gd` and `munshi_notes.gd` in the same way as the
  invitation line.
- Visits over the day's limit arrive as friend guests without the big tip.

### F. Phones (2 days Android, half a day iOS)

- Android: the link filter, reading the link at launch and on resume, the
  share sheet. Tested on a real phone with test APKs (needs approval 4).
- iOS, step 1 only: the share button **copies the link** and says so,
  because a share sheet on iOS needs a native plugin. Links open the game
  through `dhabarush://` only. Web links on iOS wait for the Apple
  developer account. The iOS build stays Simulator-only as today.

### G. Web version (1 day)

- The same module, card, guest and limits mirrored in `web/src/game`.
- Sharing uses the browser's own share where it exists, else copies the
  link. A visit link is read from the page address.
- New cases in the four web test files; the port checker and lint stay
  clean.

### H. Tests and paperwork (1 day)

- New headless tests, run on QA slot copies only, with the local server:
  - a visit is counted once per friend per day;
  - the host limit of five tips and the visitor limit of three hold, and
    reset on the next day;
  - a guest unpaid at close arrives again and pays once;
  - the game's own code is ignored;
  - server down, slow, or sending rubbish: the game plays on and nothing
    is lost or paid twice;
  - an old save without `sys.visits` loads cleanly.
- The full quick QA suite before and after, with `savecheck.sh` printing
  SAVE OK both times.
- The pacing simulator is run once with 10 extra minutes of takings a day
  to confirm the milestones in the GDD move by seconds, not minutes.
- Privacy policy paragraph drafted in `docs/legal/privacy-policy.html`
  and a note for the Play data-safety form in `docs/legal/play-console.md`.
- GDD: a short "Friend visits" section.

## Order and check-points

| Order | Part | The owner can see |
|---|---|---|
| 1 | A | A yes or no on the two trials |
| 2 | B, C | Nothing on screen yet; tests pass against the local server |
| 3 | E | **Check-point 1:** a friend guest walks in and tips, in a debug run |
| 4 | D | **Check-point 2:** the button and the card, in the web preview |
| 5 | F | **Check-point 3:** a test APK; a link sent by WhatsApp opens the game |
| 6 | G, H | The web version matches; all tests green |

Each check-point ends with a commit on `main` only when the owner asks.
Nothing is pushed and no store build is made without a separate request.

## Days

| Part | Days |
|---|---|
| A. Trials | 0.5 |
| B. Server | 1 |
| C. Visits module | 1.5 |
| D. Button and card | 1 |
| E. Friend guest | 1.5 |
| F. Phones | 2.5 |
| G. Web version | 1 |
| H. Tests and paperwork | 1 |
| **Total** | **10** |

This is above the 6 to 8 days in the design note. The two reasons: the
trials and Android link work are larger than I first allowed once I saw
the manifest cannot be edited directly, and the tests list is longer.
A fallback plugin after part A would add one more day.

## What could go wrong

| Risk | What I will do |
|---|---|
| The link or share trial fails from GDScript | A small Android plugin; one extra day |
| Web links open the browser, not the game, on some phones | The link page shows an "Open in Dhaba Rush" button that uses `dhabarush://` |
| The free hosting tier changes or runs out | The server is four small calls with no special features; it can move to another host in under a day |
| A summary from a newer game version reaches an older one | Each summary carries a version; an older game shows "Update to see this dhaba" |
| Players paste links publicly to farm tips | The daily limit of five; visits beyond it pay nothing |
| The feature must be turned off quickly | An empty server address in the config hides it; the server can also answer "closed" and the game hides the button |

## Not decided here

- The final look of the friend guest (open question 2 in the design note).
- Whether the button unlocks at the shack or the dhaba (open question 3;
  the plan assumes the shack).
- Steps 2 and 3 get their own plans after step 1 is played.
