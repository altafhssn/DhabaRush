# Friend visits: design note

27 Nov 2026, third version (walk-in visits with helping taps, code
investigated and sized).
Status: **design for the owner to approve. Nothing is built.**

## Where it stands (29 Nov 2026)

| Step | What | State |
|---|---|---|
| 1 | Server, sharing, the card, the friend guest | Built and tested in the game and the web version. Off until a server exists. Opening the game from a link and the Android share sheet are not built (they need test builds on a phone). See [build-plan-step1.md](build-plan-step1.md) |
| 2 | Walking into a friend's dhaba, Namaste inside, the way home | Built and tested in the game (headless). See "Step 2 as built" below |
| 3 | Helping taps, the neighbours list | Built and tested in the game (headless). See "Step 3 as built" below |

**Seen on a screen, 29 Nov, in the web version** (preview pane, local test
server): the card, walking in, the three hands and a tap, going home with
the "Back home!" line, and the server hearing of the visit. That look found
and fixed three things: the web UI losing its layout when the page loads
hidden, the card's button covering its last row, and hands vanishing before
they could be tapped. **The Godot game itself has still not been seen on a
screen**, and nothing has been tried on a phone.

To try it in the preview: start `visits-test-server` and `dhaba-web` from
`.claude/launch.json`, add a dhaba to the test server (see
`tools/visits/local_server.py`), and open
`http://localhost:8700/?debug=1&args=--skip-tutorial,--visits-server=http://127.0.0.1:8710&d=<code>`.

## The goal

A player shows off their dhaba to friends. A friend with the game walks into
that dhaba, helps out for a minute, and the player gets a reward for it. The
reward is the reason to ask friends to visit.

## What the owner has decided

| Question | Decision |
|---|---|
| How does the host's game learn of a visit? | A small server |
| What does the friend see? | The host's dhaba itself, to walk into (changed from a picture card) |
| What does the friend do there? | Helps with taps |
| Who counts as a visitor? | Only a friend who has the game |
| What does the host get? | A friend guest walks in and leaves a big tip |

## How it works

### Sharing

1. From the first shack onwards, the MENU sheet has a **Show my dhaba** button.
2. It opens the phone's share sheet with a short line and a link.
3. The link holds a random dhaba code. The code is made on the phone the
   first time the button is used and kept in the save. It is not tied to a
   name, an account or the phone.
4. From then on, the game sends a small **summary** of the dhaba to the
   server when it opens online (at most once an hour): stage, location,
   counters built and their levels, dishes unlocked, tables, waiters,
   signboard level and takings per minute. Numbers only.

### Visiting

1. A friend taps the link. On a phone with the game, the game opens and
   asks: "Visit this dhaba?"
2. Their game fetches the summary and builds the host's dhaba from it, the
   same way it builds their own. It is a snapshot from when the host last
   played, not live.
3. A banner at the top says whose kind of place it is ("A Family Dhaba on
   NH 44") and shows the helping taps left.
4. Customers come and eat as usual. The visitor has **five helping taps**:
   - carry a plate that is waiting on the pass to its table,
   - take a payment from the line at the cash counter,
   - seat a guest who is waiting at the door.
   (These are the three waits the game really has. It has no dirty tables
   to clear, so that help is dropped.)
   A hand marker shows what can be helped. Each tap pays the visitor a small
   tip.
5. After the fifth tap, or when the visitor taps **Back to my dhaba**, the
   visit is sent to the server and the visitor goes home.
6. A friend without the game lands on the store page. Their visit counts
   once they install and tap the link again.

During a visit nothing in the host's dhaba can be bought, upgraded or
changed, and nothing is written to the host's save. The visitor's own dhaba
keeps earning while they are away, at its normal takings rate.

The game ignores a link that holds its own code.

### Neighbours

Every dhaba a player has visited is kept in a **Neighbours** list in the
MENU sheet (up to 20). Each row shows the stage, the location and a VISIT
button that works once a day. So one shared link is enough; after that
friends can keep visiting each other without sending links again.

A visit is one-way: visiting a dhaba does not put the visitor in the host's
list. The host sees them as a friend guest, and can ask for their link back.

### The reward

1. When the game opens or comes back, and is online, it asks the server for
   new visits to its own code.
2. For each new visit, a **friend guest** walks in, eats, and pays a normal
   bill plus a big tip. Friend guests arrive one at a time, about a minute
   apart, and look different from ordinary travellers (a garland or a gift
   box; an art choice for later).
3. Before the first one of a session, Rani says a line such as
   "A friend came by and served three tables, Bhaiya!"
4. The tip is paid when the guest pays the bill. If the game closes first,
   the guest comes again next time; nothing is lost.

Offline play is unchanged. Without internet the share button still works,
visiting says "needs internet", and waiting visits are picked up the next
time the game is online.

## Sizes

All rewards are sized in minutes of takings, on the same basis as every
other reward (`Game.reward_rate_per_min()`, without VIP). A visitor's tips
are sized on the **visitor's own** takings, so visiting a rich friend does
not pay a new player a fortune.

| Reward | Size | Floor (on screen) | Limit |
|---|---|---|---|
| Host: friend guest tip | 2 minutes of takings | ₹1,000 | 5 a day |
| Visitor: each helping tap | 0.2 minutes of takings | ₹100 | 5 taps a visit, one visit per dhaba per day, 3 dhabas a day |

So the most a host can earn is **10 minutes of takings a day**. A visitor
earns 1 minute for a full visit, at most 3 minutes a day.

The host's tip is the same whether the friend used one tap or five. The taps
are for the visitor's fun and tips; the host is rewarded for the visit.

How that compares with what the game already pays:

| Source | Pays |
|---|---|
| One wall ad | 1 minute, up to 10 in a session |
| Baraat weekend, all three steps | 12 minutes |
| Two hours away | 30 minutes (60 with the ad) |
| **Friend visits, a full day** | **10 minutes** |

One friend guest is worth two wall ads, so a visit feels better than an ad
without replacing them. A full day of visits is less than one weekend
baraat, so it cannot carry a player through the game.

A day is the phone's local day. Visits over the daily limit still arrive as
friend guests and pay a normal bill, with no big tip, so no friend's visit
is invisible.

## Cheating, and why the limits are enough

- **Two phones in one house** can visit each other once a day: 2 minutes of
  takings for the host, 1 for the visitor. Not worth stopping.
- **A faked visit sent straight to the server** is possible, because there
  are no accounts. The daily limit of five caps the gain at 10 minutes a
  day, and the server limits how fast one address can send visits.
- **A faked summary** (a dhaba that looks grander than it is) is possible
  for the same reason. It earns nothing: tips are sized on each player's
  own takings.
- **Changing the phone's clock** gains at most one more day's limit; the
  server counts by its own clock.

Nothing here can be bought or sold, so there is no money reason to cheat.

## The server

Four calls:

| Call | What it does |
|---|---|
| Save a summary | Takes a dhaba code, a secret made with it, and the summary. Only the phone holding the secret can change its own dhaba. |
| Read a summary | Takes a dhaba code and returns the summary. |
| Add a visit | Takes a dhaba code, a random visitor code and the number of taps. Counted once per visitor per dhaba per day. |
| Read visits | Takes a dhaba code and its secret, returns the visits since the last read. |

What it stores:

- per dhaba code: the summary (numbers only) and the visits not yet read;
- per visit: dhaba code + visitor code + date + taps, deleted after two days.
- A dhaba not opened for 90 days is deleted; its links then say
  "this dhaba has closed".

It stores no names, contacts, device ids, locations or save data. Addresses
are used only for the rate limit and are not kept.

If the server is down, the game works as now and tries again later.

## Privacy and store forms

- The game already has the internet permission (for ads), so no new
  permission is added.
- The privacy policy needs a new paragraph: random codes, the dhaba
  summary, visit counts, nothing personal, how long each is kept.
- The Play data-safety form needs a check. Game progress sent to a server
  is a listed data type ("app activity"), even when it is not linked to a
  person, so this version most likely has to be declared. To be confirmed
  when the form is filled in.
- A child-safety point in its favour: the game never shows one player's
  typed text to another. A visit shows only numbers and built-in names.

## What it needs from the owner

1. **An account to run the server.** A free-tier cloud service is enough at
   this size.
2. **A web address the studio owns** for the links, with two small files on
   it so that Android and iOS open the game from a link.
3. **Approval of this note**, then of the build plan that follows.

## What gets built

| Part | Work |
|---|---|
| Server | Four calls, the secret check, the rate limit, the clean-ups |
| Game: sharing | Dhaba code and secret in the save, the button, the share sheet (needs a small native piece on Android and iOS), sending the summary |
| Game: opening a link | Reading the link on launch and on resume, on both platforms |
| Game: visit mode | **The big piece.** Building a second dhaba from a summary while the player's own is set aside, read-only, with every buy and upgrade control hidden and the save untouched |
| Game: helping taps | Hand markers, the three helps, the tap counter, visitor tips |
| Game: neighbours | The list, the once-a-day rule |
| Game: friend guest | A new guest type, the tip, Rani's line, the daily limits |
| Game: network | First gameplay network calls in the game; must never block or stall play |
| Web version | The same rules mirrored; the share button can use the browser's own share |
| Tests | QA suite cases for the limits, the offline path, a guest left unpaid at close, and proof that a visit never changes either save |
| Legal | Privacy policy paragraph, data-safety form |

## Investigation: can the game show another dhaba? (27 Nov)

Yes. Not two dhabas side by side, but by swapping: put the player's own
dhaba away, load the friend's, and swap back on the way home.

### What the code shows

| Finding | Where | What it means |
|---|---|---|
| All dhaba state lives in one global object, `Game`: about 170 values, read in 1,489 places across 65 files | `scripts/autoload/game.gd` | A second dhaba cannot run next to the first. Swapping is the only sensible way. |
| The whole scene already rebuilds itself from `Game`'s state | `scripts/v3/main3.gd:848` (used today after a renovation or a move) | The same reload can show a friend's dhaba, and then the player's own again. No new world-building code. |
| Saving goes through one function with one lock | `Game.save_game()`, `Game.save_locked()` | One flag keeps the player's save untouched for the whole visit. |
| Spending goes through one function | `Game.spend()` | One check blocks every purchase during a visit. |
| The scene is put together from about ten parts | `main3.gd` `_ready` | A visit can leave out the tutorial director, Rani's notes, the father's visits and the normal HUD, and add a small visit HUD instead. |
| Loading reads the save file directly | `Game.load_game()` | It must be split so the same code can load a friend's summary. A contained change, but in the most sensitive code in the game. |
| Android is built with gradle and its own manifest | `export_presets.cfg`, `android/build` | Opening the game from a link, and the share sheet, are possible without a new plugin. |

### What has to be switched off during a visit

Each of these runs from `Game` every frame today and would act on the
friend's dhaba as if it were the player's:

- autosave and the save-soon timer;
- analytics events and the play-time funnel;
- the wall-ad bubble, the starter pack and VIP offers;
- the story, the daily special, the baraat event and the staff helpers
  (the six `sys` modules);
- the build timer;
- **a purchase delivered by the store mid-visit.** This is the one that
  could lose real money: it must wait and be applied after the swap back.

### Safety

- The player's save file is never written during a visit. If the game is
  closed or crashes mid-visit, the next launch opens the player's own dhaba
  exactly as it was.
- The swap back reloads the save from disk, then adds the tips earned and
  the takings for the minutes away (a new small credit, capped at 3
  minutes, because the normal away-pay starts only after 10 minutes).
- A summary is a cut-down save: stage, location, renovations, counters,
  cash counters, waiters, tables, signboard and dishes. About 1 KB.

### Limits found

- **iPhone links cannot be fully tested yet.** The iOS build runs only in
  the Simulator because there is no Apple developer team. A plain
  `dhabarush://` link can be tested there; a web link that opens the game
  needs the Apple account.
- **Every game change is made twice**, once in the Godot game and once in
  the web version.
- The pacing simulator knows nothing of visits. With a cap of 10 minutes a
  day that is acceptable, but the GDD pacing tables will not include them.

## Step 2 as built (29 Nov)

- **The card's button is now VISIT.** It walks in; NAMASTE moved inside the
  dhaba. A dhaba already greeted today can still be walked into, to look.
- **Inside:** a banner on top ("VISITING · Family Dhaba · NH 44") and, at
  the bottom, NAMASTE and BACK TO MY DHABA. The player's own HUD, tags,
  panels and pop-ups are hidden. The camera pans and zooms; tapping the
  world does nothing. Android back goes home.
- **What runs:** travellers, cooks, waiters, traffic, day and night, on the
  friend's counters, levels, staff, tables and signboard. No tutorial, no
  Rani, no father's visits, no ads, offers, special, baraat or friend guests.
- **The swap:** `Game.visit_begin()` saves the player's dhaba, keeps it in
  memory, loads the friend's summary through the normal load path
  (`Game._apply_save()`), and the scene reloads. `Game.visit_end()` puts the
  player's dhaba back from memory and reloads again.
- **Safety, each one tested** (`tools/visits/tests/visits_mode_test.gd`,
  59 checks):
  - nothing saves while visiting: not the 10-second autosave, not a pause,
    not a close request, not a direct call;
  - nothing can be bought;
  - the save on disk stays the player's own the whole time, so a crash or a
    kill mid-visit loses nothing;
  - the Namaste tip is written into the player's own save the moment it is
    earned, because the server has already counted the visit;
  - a store delivery that arrives mid-visit is held and released at home;
  - analytics events are not sent for the friend's dhaba;
  - the friend's dhaba is never uploaded under the player's code;
  - back home, the player's counters, staff, tables, story, offers and
    notes are exactly as they were.
- **Pay for the time away:** the player's dhaba earns its normal takings for
  up to 3 minutes of a visit. A visit that lasted over 10 minutes (the game
  was left in the background) is paid by the usual away rule instead. A
  build in progress keeps going.
- **Back home:** one line on screen, "Back home! +₹… from your visit".
- **Web version:** mirrored; 535 checks pass in `web/tests/platform_test.js`,
  including the swap on the real game code. The scene reload into visit
  mode has never run in a browser.
- **Known small gaps:** a Namaste tip earned inside a dhaba does not count
  towards "earn ₹X" tasks, and the `visit_made` analytics event is not sent
  from inside a visit (`visit_leave` carries the tip instead).
- **Not in step 2:** the helping taps and the neighbours list (step 3). The
  visit is a snapshot: it shows the friend's counters and staff, not their
  decorations from events (the Shaadi gate) or their Today's Special.

**Changed from the earlier text of this note:** the visitor's dhaba is
credited for at most 3 minutes away, not "its normal takings rate" without
limit.

## Step 3 as built (29 Nov)

**Helping taps.** A visit that counts (first time at that dhaba today, and
within three dhabas a day) gives five helping taps.

- **The three helps are not the ones first written in this note.** Carrying
  a plate and seating a guest would have meant reaching deep into the
  waiters' and seats' logic. The helps built are simple and safe, each one
  just finishes or speeds something that is already happening:

  | Hand | What it does |
  |---|---|
  | BILL | The payment being taken at the cash counter finishes now |
  | COOK | The dish a cook is on is done now |
  | CARRY | A waiter on a trip walks three times as fast until that trip ends |

- **Hands, not world taps.** Three steady round hand buttons, BILL, COOK
  and CARRY, float over the cash counter, a counter and a waiter. A tap
  helps now if a payment, dish or trip is in progress, and otherwise goes
  to the very next one. It pays the tip and floats "+₹" up from the hand.
  (Changed on 29 Nov after the first look on a screen: hands that showed
  only while something could be helped were gone before a finger reached
  them.)
- **Tips:** 0.2 minutes of the visitor's own takings per tap (at least
  ₹100), so 1 minute for all five. Each tip is written into the visitor's
  own save the moment it is earned.
- **NAMASTE is gone.** Walking in is the visit. A visitor who helps with
  nothing still counts for the host, and earns no tip.
- **When the server is told.** On the way home, with the number of taps.
  If there is no internet then, or the game is killed inside the visit, the
  visit stays queued in the save and is sent at the next launch or return.
  The host is never told twice.
- **The host** gets the same friend guest and tip as before, whatever the
  taps. When the friends who came made helping taps, Rani says: "A friend
  came by and lent a hand, Bhaiya! They sent someone over too."
- **A second visit the same day,** or a fourth dhaba, is a look around
  only: no hands, no tips, and the server is not told.

**Neighbours.** Every dhaba walked into is kept (newest first, up to 20):
the kind of dhaba, its highway and its dishes. Settings shows a NEIGHBOURS
button once there is one. A row's VISIT opens that dhaba's card with fresh
numbers from the server, and the card's VISIT walks in. A neighbour whose
dhaba has closed on the server shows "This dhaba has closed" on its card;
it is not removed from the list by itself.

**Web version:** mirrored; 626 checks pass in `web/tests/platform_test.js`
and 28 for the three helps in `web/tests/3d_test.js`. Never run in a
browser.

**Known limits of step 3:**

- At most 8 visits wait for the server while it cannot be reached; an older
  one is given up.
- The server counts a visit on the day it hears of it. A visit sent a day
  late can make that day's own visit to the same dhaba not count for the
  host (the host loses one guest; the visitor loses nothing).
- A hurried waiter walks three times as fast with the same walking
  animation; how that looks has not been seen.
- Tips from helping taps do not count towards "earn ₹X" tasks.

**Server:** a visit now carries its number of taps (0 to 5), and the host's
count comes back with the total of taps. Nothing else is stored.

**Tests:** `tools/visits/tests/` — rules 80 checks, the real scene with
visit mode and helping taps 80, the card, button and neighbours list 21,
friend guests over HTTP 21; `tools/visits/api_check.py` 21 server rules.

## Build size

In working days, the same measure as the optimisation report. Rough, and
each step ends with the full QA suite.

| Step | What you can do at the end | Days |
|---|---|---|
| 1. Server and sharing | Share a link; a friend's tap is counted; the friend guest arrives with the tip | 6 to 8 |
| 2. Visit mode | Walk into a friend's dhaba, tap Namaste, go home | 6 to 8 |
| 3. Helping taps and neighbours | The five taps, visitor tips, the neighbours list | 5 to 6 |
| **Total** | | **17 to 22** |

Step 1 alone already delivers the owner's first goal (a friend visits, the
host is rewarded), with the friend seeing a simple card. Steps 2 and 3 turn
that card into the walk-in visit.

Where the days go:

- Step 1: server 1, network code in the game 1, share sheet and links on
  Android 2, on iOS 1, friend guest and limits 2, web version 1.
- Step 2: splitting save and load 2, visit scene and HUD 1.5, switching the
  list above off 1.5, web version 1.5, tests that neither save changes 1.
- Step 3: the three helps and hand markers 1.5, neighbours 1, web version
  1.5, tests 1.

The remaining risks, largest first:

1. **Visit mode.** Feasible (see the investigation above), but it touches
   save and load, the most sensitive code in the game.
2. **The share sheet and opening from a link.** The game has no native code
   of its own for either today.
3. **Old and new versions.** A summary from a newer version of the game may
   name dishes or stages an older one does not have. Each summary carries a
   version, and an older game says "update to visit this dhaba".

A sensible order is: server and sharing first, then visit mode with a plain
Namaste button, then helping taps and neighbours. Each step can be tested
on its own.

## Left out of the first version

- Live visits (seeing the friend play at that moment).
- Visits from friends without the game.
- Gifts, a visitor book, decorations for visit counts, leaderboards.
- Hindi text (frozen; the new lines are English only and join the Hindi
  backlog).

## Open questions for the owner

1. **Dhaba name.** A visit can show only built-in names today (stage and
   location). Letting players name their dhaba would make it more personal,
   but typed names need a bad-word filter. Leave out for now?
2. **Friend guest look.** A garland, a gift box, or a different colour of
   kurta?
3. **When the button unlocks.** First shack (proposed), or only from the
   dhaba, when there is more to show?
