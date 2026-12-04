# Release readiness audit: Dhaba Rush (commit 4af24b3, read on 4 Dec 2026)

Read-only. Nothing in the project was changed, nothing was run, built or sent anywhere.
No secret value is printed below: only paths, lines and the kind of thing.

**Plain answer: it will not be ready to publish as it stands.** The game code and the release tooling are in good shape, and no secret has leaked. What is missing is almost all outside the code: real ad / analytics ids, a hosted privacy policy, fresh store pictures, and a release build proven on a phone installed from Play. The checklist's 15 Dec date also depends on a 14-day closed test that the files show no sign of having started.

Marks: **BLOCKER** = cannot release without it. **SHOULD FIX** = release is possible but risky or untidy. **FINE** = checked, nothing to do.

---

## 1. Secrets and private things in a public repo (top priority)

| Mark | Item | Evidence | In plain words |
|---|---|---|---|
| FINE | `keystore/` holds one file, a debug keystore; it is ignored and was never committed | `keystore/debug.keystore` (on disk only); `.gitignore:9`; `git ls-files keystore` is empty; no keystore-like file name was ever added in any of the 30 commits | The test signing key is only on this Mac, not on GitHub. It is a throwaway debug key anyway. |
| FINE | No release (upload) key or its settings in the project folder | No `*.jks`, `*.keystore`, `*.p12`, `*.p8`, `*.pem`, `release.env`, `wrangler.toml`, `.env` on disk apart from the debug keystore; `.gitignore:9-15,25` | The real Play upload key lives outside the project, as planned. |
| FINE | No passwords, private keys, API keys or tokens in the files or in history | Pattern counts over all history = 0 for private-key blocks, Google / GitHub / Slack / AWS key shapes, filled GameAnalytics keys, Cloudflare ids, keystore passwords | Nothing password-like has ever been pushed. |
| FINE | Export presets carry no signing details | `export_presets.cfg` has no `keystore/` lines at all; `export_presets.cfg:77` team id is empty; history of the file shows no non-empty signing field | The export settings file is safe to be public. |
| FINE | Ad unit ids in the repo are Google's public sample ids only | `config/monetization.cfg:17-20`; no other publisher id anywhere in tree or history | Only Google's test ads are named; no real ad account id is exposed. |
| FINE | Analytics keys are empty; the only "keys" in code are fake test strings | `config/monetization.cfg:108-113`; `scripts/autoload/analytics.gd:357`; `scripts/v3/monetization/sdk_test.gd:274,419,425` | No analytics secret is committed. |
| FINE | The local settings file is ignored, never committed, and holds no ids | `config/.gitignore:2`; `config/monetization.local.cfg` (one switch for the fake store, no keys) | The private settings file stayed private, and has nothing secret in it yet. |
| FINE | Friend-visits server: only an example settings file, with a "FILL-IN" placeholder | `server/visits/wrangler.toml.example:15`; `.gitignore:25`; `server/visits/README.md:37` | No hosting account id or live address is in the repo. |
| FINE | iOS helper scripts read their Apple key from outside the project | `tools/release/asc_devices.py:14,109`; `tools/release/build_ios.sh:16-20,66` (comment lines only show placeholders) | Apple keys are not in the repo. |
| SHOULD FIX | The whole project is public: full source, economy numbers, design docs, competitor notes, legal drafts, launch plan and marketing plan | 3,570 tracked files; `docs/` = 1,591 files, 482 MB; e.g. `docs/launch/soft-launch-checklist.md`, `docs/benchmark/`, `docs/name-and-competitors.md`, `data/economy_v3.json` | Anyone can copy the game and read the business plan. This is a choice, not a leak, but worth a deliberate yes or no before launch. |
| SHOULD FIX | No licence file at the top of the public repo | no `LICENSE*` at the root | Without one, the law says "all rights reserved", but stating it plainly avoids arguments. |
| SHOULD FIX | The Mac user name appears in 145 tracked files as a folder path | `git grep -l '/Users/<name>'`: 36 in `docs/ui-feel`, 20 in `docs/art-audit` (e.g. `docs/art-audit/characters/work/render.log`, 174 hits), 9 in `tools/testkit`, `.claude/launch.json`, `web/docs`, `web/tests` | A small personal detail (the computer's login name) is public. Harmless, but easy to scrub going forward. |
| SHOULD FIX | Studio contact email and a testers' group address are public | studio address in 28 places (e.g. `docs/legal/privacy-policy.html:112`); tester group address once in `docs/launch/`; opt-in link pattern at `docs/launch/tester-kit.md:24` | The studio email is meant to be public. The tester group address invites strangers and spam: fine if intended. |
| FINE | Git author identity is the studio address, not a personal one | all 30 commits, one author | No personal email in the history. |
| FINE | Local build outputs are not committed | `.gitignore:3-6`; `export/` untracked (holds 7 debug APKs, one signed AAB of 21 Nov, one IPA) | Built apps stay on the Mac. |
| NOTE | Legal placeholders mean no private address or name is published yet | `docs/legal/privacy-policy.html:141,292,294` (unfilled) | When the Grievance Officer's name and postal address are filled in, they become public in this repo too. Decide which address you are happy to show. |

---

## 2. Export settings

| Mark | Item | Evidence | In plain words |
|---|---|---|---|
| FINE | Package name, same on Android and iOS | `export_presets.cfg:34,78,120` | The app's permanent id is set and consistent. |
| SHOULD FIX | Version is still 0.3.7 (code 307) although a month of features was added since; the plan said 0.3.8 for tests and 0.4.0 for launch | `project.godot:15`; `export_presets.cfg:28-29,114-115`; plan at `docs/launch/release.md:343`; a local IPA is already labelled 308 | The version number must go up before anything is uploaded, or builds get confused. |
| FINE | Android levels: min 24, target 36; 64-bit only | `export_presets.cfg:21-27,107-113`; reason in `addons/dhaba_export_guard/plugin.gd:3-15` | Meets Google's current rule. Very old 32-bit phones cannot install it (known, accepted). |
| FINE | Permissions asked = permissions used | `export_presets.cfg:54-57,140-143` (internet, network state, vibrate, advertising id); `docs/legal/checks.md:34` | The game asks for nothing it does not need. |
| FINE | Play preset is a signed App Bundle; phone backup off; portrait; full screen | `export_presets.cfg:106,122,129,139`; `project.godot:38` | Settings match what Play expects. |
| FINE | Icons and splash exist | `export_presets.cfg:30-33,84-85,116-119`; `project.godot:19-20`; `assets/icon/`, `assets/splash/boot_splash.png` | Icon and loading screen are in place. |
| SHOULD FIX | Icon, splash and feature graphic still show Munshi-ji, who is no longer the narrator (Rani is) | `docs/store/play-listing.md:219`; `docs/launch/release.md:16-17` | The face on the store and home screen is not the face in the game. The doc calls it the owner's call: make it on purpose. |
| FINE | Debug and cheat switches are closed in release builds | 60+ switches (`--money=`, `--skip-tutorial`, `--time=`, `--stage=` ...) parsed only behind a debug check: `scripts/v3/main3.gd:1066`, `scripts/autoload/game.gd:6568,6600,6625`, `scripts/autoload/loc.gd:124`, `scripts/autoload/analytics.gd:427`, `scripts/v3/core/visits.gd:103`; and Android players cannot pass switches at all | Players cannot cheat through start-up switches on Android or iOS. |
| SHOULD FIX | Web build: adding `?debug=1` to the page address turns debug mode on for anyone, which opens every cheat switch and makes the fake store "sell" for free | `web/src/gd/platform.js:288-291,319-325`; `web/src/game/v3/monetization/store_backend_stub.js:67` | On the web version, any visitor can give themselves money or VIP by editing the link. Must be closed before the web version is public. |
| SHOULD FIX | About 300 log lines are not behind a debug check | 340 `print(` lines in `scripts/`, e.g. 107 in `scripts/v3/main3.gd`; the purchase one is properly hidden (`scripts/autoload/iap.gd:376`) | The release app will chatter into the phone's log. No secret is printed, but it is noise and a little wasted work. |
| FINE | Test ads forced in debug; release warns loudly if ids are samples | `config/monetization.cfg:23`; `scripts/autoload/ads.gd:374-381`; `addons/dhaba_export_guard/release_check.gd:149-151` | Testers cannot hurt the ad account, and a release with test ids is flagged. |
| SHOULD FIX | Self-test code ships inside the release app | `scripts/v3/monetization/sdk_test.gd` present in the 21 Nov bundle (2 entries); start is debug-only (`scripts/autoload/analytics.gd:136`) | Harmless dead weight; players cannot start it. |
| SHOULD FIX | README is out of date | `README.md:7-10` (says ads and analytics are stubs, names files that no longer exist) | A newcomer, or a public reader, gets a wrong picture. |
| FINE | iOS preset exists but has no Apple team | `export_presets.cfg:77,81` | iOS is "later", as planned; nothing to do now. |

---

## 3. Monetization and privacy

| Mark | Item | Evidence | In plain words |
|---|---|---|---|
| BLOCKER | No real ad ids: ad units are Google samples and the ad app id is unset | `config/monetization.cfg:17-20`; no `[admob]` section in `project.godot`; `docs/launch/sdk.md:116-117,648` | A release built today shows only test ads and earns nothing. Needs the owner's AdMob account. |
| BLOCKER | No analytics keys | `config/monetization.cfg:108-109` | Without them the soft launch measures nothing (no retention, no funnels), which is its whole purpose. |
| BLOCKER | Privacy policy is not hosted and its link is empty in the game | `config/monetization.cfg:128`; `docs/legal/checks.md:100` (finding F3 still open) | Google Play requires a public policy page and a link inside the game. |
| BLOCKER | Privacy policy and terms still have unfilled blanks | 10 in `docs/legal/privacy-policy.html` (lines 99, 141, 207, 246, 292, 294, 314, 319), 7 in `docs/legal/terms.html` (76, 80, 132, 136, 138, 142) | The legal pages cannot go live with "[postal address]" and "[Grievance Officer]" in them. |
| BLOCKER | Store products not confirmed to exist in Play Console | `config/monetization.cfg:90-95`; `docs/launch/soft-launch-checklist.md` B2 | VIP, Remove Ads and the Starter Pack only sell once the owner creates them in Play. No file shows this was done. |
| FINE | Real SDK code is in place: ads with Google's consent form, Play Billing, GameAnalytics behind an "allow" card | `scripts/autoload/ads.gd`, `iap.gd`, `analytics.gd`; `scripts/v3/monetization/`; `docs/legal/checks.md:19,58,77` | The plumbing is real, not a stub. Only the ids are missing. |
| FINE | Forced ads are off | `config/monetization.cfg:54,71` | No interstitials for the soft launch, as decided. |
| SHOULD FIX | Nothing about ads, consent or purchases has been checked on a real phone build | `docs/launch/sdk.md:429,441`; `docs/legal/checks.md:32,52` | It works in self-tests on the Mac only. The first Play test build must prove it. |
| SHOULD FIX | Play forms (data safety, age rating, target audience) are drafted, not filed | `docs/legal/play-console.md` sections 1-13 (data safety at line 92, rating at line 33) | The answers are written and look complete; someone still has to type them into Play Console. |
| SHOULD FIX | No lawyer has read the policy and terms | `docs/legal/README.md:3`; checklist risk 17 | They are careful drafts, not legal advice. |
| SHOULD FIX | India's new data law needs an age question and notice by 13 May 2027 | `docs/legal/checks.md:116-122` | Not needed for launch, but it has a date. |
| FINE | Ad age settings and "13+" audience are consistent with the forms | `config/monetization.cfg:36-41`; `docs/legal/checks.md:124` | Decided and written down. |
| SHOULD FIX | iOS has no working purchase plugin for this engine version | `docs/launch/third-party.md` last section | iOS cannot sell anything yet. Fine while iOS is "later". |

**Friend visits versus the legal pages** (feature is switched off: `config/monetization.cfg:137`)

| Mark | Item | Evidence | In plain words |
|---|---|---|---|
| FINE | What the policy says is stored matches what the server stores | policy `docs/legal/privacy-policy.html:206-207,245`; server `server/visits/schema.sql:2-16`, `server/visits/worker.js:26,153-157`; what the game sends `scripts/v3/core/visits.gd:608-628` | Codes, a numbers-only summary, a visit count; visits kept 2 days, dhabas 90 days. The words and the code agree. |
| SHOULD FIX (before switching on) | The policy's short summary says "We have no game server" | `docs/legal/privacy-policy.html:107` | That sentence becomes untrue the day friend visits is on. |
| SHOULD FIX (before switching on) | "Where data is processed" names only Google and GameAnalytics; hosting provider is a blank | `docs/legal/privacy-policy.html:207,238` | The visits host must be named and added to the list of places data goes. |
| SHOULD FIX (before switching on) | No way to delete a shared dhaba before the 90 days; the "Deleting your data" section does not mention visits | `server/visits/worker.js` (no delete call); `docs/legal/privacy-policy.html:258-266` | A player who asks "remove my dhaba" has no button and the studio has no documented way. |
| SHOULD FIX (before switching on) | Data safety answers and the listing's "no network code of its own" line must change | `docs/legal/play-console.md:104`; `docs/store/play-listing.md` claims table ("Nothing more to download") | The Play form and the store text were written for a game with no server. |
| SHOULD FIX (before switching on) | Server never deployed or run; phone links and the two app-link files do not exist | `server/visits/README.md:6-8,19-21`; `docs/visits/build-plan-step1.md:11,16` | The feature has only run against a stand-in on the Mac. |

---

## 4. Store readiness

| Mark | Item | Evidence | In plain words |
|---|---|---|---|
| BLOCKER | All store screenshots and the feature graphic are out of date and must be retaken | `docs/store/play-listing.md:195` ("These frames are stale"), `:219` (they predate the story and the chai-cart start); files in `export/store/play/` dated 20-28 Oct | The pictures show an older game with a different guide character. Play can reject a misleading listing, and the project's own rule says retake first. |
| BLOCKER | The closed test Google demands of a personal account (12 testers for 14 days, then a review) shows no sign of having started | `docs/launch/soft-launch-checklist.md` dates table, B9-B10; version never moved to 0.3.8; no ids, no hosted policy | If it has not started, 15 Dec cannot happen: 14 days plus Google's review come first. |
| FINE | Listing text exists in English (and Hindi, frozen) with a claims table tying each promise to code | `docs/store/play-listing.md` sections 1a, 5 | The words for the store page are ready. |
| SHOULD FIX | Two listing promises are unproven: "small download" and "works without internet" | `docs/store/play-listing.md:265-266` | Check both on a phone or delete the lines. |
| SHOULD FIX | Captions and caption 7 name Munshi-ji; captions 3 and 8 changed but pictures were not rebuilt | `docs/store/play-listing.md` caption table and the paragraph above it | Text on the pictures does not match the game any more. |
| SHOULD FIX | Promo video: only a script, no video | `docs/store/promo-video.md` | Optional for Play, but planned. |
| SHOULD FIX | Trademark search for the name not done | `docs/launch/soft-launch-checklist.md` risk 7 | "Indian Idle" sounds like "Indian Idol"; a 30-minute search was planned. |
| SHOULD FIX | App Store pictures are older still (20 Oct) and there is no iOS listing text for this build | `export/store/appstore/`; `docs/aso.md` (2 Nov) | Fine while iOS is later. |
| FINE | Store icon files (512 and 1024) exist | `export/store/play/icon_512.png`, `icon_1024_master.png` | Present (local, not in the repo). |
| FINE | Hindi is postponed on purpose | `i18n/` frozen | One line only, as asked: the Hindi listing and strings are not reviewed and are not counted here. |
| SHOULD FIX | Launch plan is dated 27 Oct and its dates have passed | `docs/launch/soft-launch-checklist.md:3,17-28` | The plan needs new dates before anyone relies on it. |

---

## 5. Built but unfinished or switched off; still unverified

| Mark | Item | Evidence | In plain words |
|---|---|---|---|
| FINE | Friend visits: built, off until a server exists | `config/monetization.cfg:130-138`; `scripts/v3/core/visits.gd:27,203` | Hidden from players. Safe to ship switched off. |
| FINE | Interstitial ads: built, off | `config/monetization.cfg:54` | Off by choice. |
| FINE | Sikke (coins) shop: defined, hidden, product not to be created | `config/monetization.cfg:94`; `docs/legal/checks.md:128` | Hidden by choice. |
| FINE | Weak-phone auto rule: written, off | `docs/optimise/report.md:94` | Waiting for real phone numbers. |
| FINE | No TODO / FIXME / HACK notes in `scripts/`, `web/src`, `server/`, `tools/` | word search returned nothing | The code has no "fix me later" notes left in it. |
| BLOCKER | A release build has never been proven on a phone installed from Play | `docs/launch/release.md:321-327`; checklist "Not done yet" and risks 3-4. A signed bundle was built locally on 21 Nov (`export/android/DhabaRush-0.3.7-307.aab`) but no file records it being uploaded or run | Debug test builds ran on phones; the shrunk, signed release version that players would get has not been shown to start, show ads, or sell. |
| SHOULD FIX | Not yet checked on a phone: icon and splash on a real launcher, back gesture, 30 fps LOW mode, brightness, the music | `docs/launch/release.md:321-334`; `docs/optimise/report.md:56`; `docs/polish/audio.md:68` | All measured on the Mac only. |
| SHOULD FIX | What GameAnalytics really receives has never been checked | `docs/legal/checks.md:52` | The policy describes it from the code; a real capture is still owed. |
| SHOULD FIX | Web version: friend visits never run in a browser; one test reference file edited by hand | `docs/visits/build-plan-step1.md:16`; `docs/visits/design.md:312,370` | Web is tested by scripts only. |
| SHOULD FIX | Web version runs ads, purchases and analytics on stand-ins | `web/docs/PORTING.md:159` | The web game cannot earn or measure anything yet. |
| SHOULD FIX | The old narrator's name is still a code key | `docs/store/play-listing.md` ("the code key is still `munshi_claims`") | Invisible to players; a tidy-up item. |

---

## 6. Size and performance (from files only)

| Mark | Item | Evidence | In plain words |
|---|---|---|---|
| FINE | Android: the signed bundle of 21 Nov is 46 MB on disk; debug APKs are 96-105 MB; docs estimate about 83 MB installed and about 34 MB download (before the story and growth content) | `export/android/`; `docs/launch/soft-launch-checklist.md` ("Release build about 83 MB"); `docs/store/play-listing.md:265` | Reasonable for the genre. The true download size is only known once Play shows it. |
| FINE | Biggest thing in the bundle is the engine itself (71 MB before squeezing); biggest game files are the street, the six Rani poses (about 0.75 MB each) and the dhaba | bundle listing; `assets/models/street_v3.glb` 2.5 MB, `rani_*.glb` 0.63 MB each | Nothing oversized. Six near-identical Rani models (about 4.5 MB) are the obvious saving if size ever matters. |
| FINE | Web: 12.9 MB of assets, 15.4 MB total against a 20 MB budget | `web/assets/SIZES.md` | Inside the budget with 23 % spare. |
| SHOULD FIX | The `web/` folder is not hidden from the engine, so its 12.9 MB copy of models, sounds and fonts is likely to be pulled into the next Android build | no `.gdignore` in `web/` (other side folders have one: `docs/`, `server/`, `tools/testkit/`); `export_presets.cfg:8-10` ships every imported resource and does not exclude `web/*`; the last bundle (21 Nov) predates `web/` (23 Nov) | The phone app may grow by about 13 MB of duplicate files that it never uses. One small hidden-folder marker fixes it. Worth confirming on the next build. |
| FINE | Old unused models are excluded from builds | `export_presets.cfg:10,68,96` (long exclude list; old Munshi models, `data/economy.json`, `tools/*`, `docs/*`) | Dead art does not ship (the 21 Nov bundle still has the Munshi models because the exclusion was added on 26 Nov). |
| FINE | Speed measured on the Mac only: full dhaba 12.7 ms a frame; LOW mode 30 fps with about half the energy use | `docs/optimise/report.md:20-27,176-183` | Good numbers, but from a Mac standing in for a cheap phone. |
| SHOULD FIX | The repository itself is heavy: 501 MB, of which 482 MB is docs pictures and about 100 MB is two iOS library files | `.git` size; `docs/` 1,133 PNGs; `addons/GameAnalytics/lib/ios/*.a` (52 MB and 47 MB) | Slow to clone and close to GitHub's 100 MB per-file limit. Not a release problem. |

---

## 7. Tests and safety nets

| Mark | Item | Evidence | In plain words |
|---|---|---|---|
| FINE | Ads / purchases / analytics / consent self-test (173 checks) | `scripts/v3/monetization/sdk_test.gd`; `docs/launch/release.md` section 6 | The money and privacy code has a strong automatic check. |
| FINE | Tutorial, tap, zoom and back-button checks with saved baselines; five old save files for load tests | `tools/testkit/qa/suite.sh`, `tutcheck.py`; `tools/testkit/build/fixtures`; `tools/release/probe_back_button.gd` | First-minutes play and old saves are covered. |
| FINE | Release pre-flight (version, signing, SDK level, ids) that stops a bad build | `tools/release/check_release.gd`; `addons/dhaba_export_guard/release_check.gd`; `tools/release/export_aab.sh` | A wrong release build is caught before it is made. |
| FINE | Friend visits: four game tests and a 21-point server rules check | `tools/visits/tests/`; `tools/visits/api_check.py` | Covered, but only against the Mac stand-in server. |
| FINE | Web: four script test files (438 checks in the largest) | `web/tests/core_test.js`, `ui_test.js`, `3d_test.js`, `platform_test.js` | The web runtime is well covered by scripts. |
| FINE | Saves are written safely (temp file, then swap) with old-save conversion | `scripts/autoload/game.gd:6708,6821,7004` | A crash while saving should not destroy progress. |
| SHOULD FIX | Nothing runs by itself: no automatic test run on GitHub | no `.github/` folder | Every check depends on someone remembering to run it by hand in a scratch copy. |
| SHOULD FIX | No test on a real phone or a real browser, and none for the real visits server | sections 3 and 5 above | The areas with no safety net are exactly the ones that only exist on real devices: real ads, real purchases, the consent form, low-end speed. |
| SHOULD FIX | The test kit has the owner's Mac path built in | `tools/testkit/README.md` ("The project path defaults to ...") | It only works on this Mac without edits. |

---

## 8. Licences

| Mark | Item | Evidence | In plain words |
|---|---|---|---|
| FINE | Ad, billing and analytics add-ons: MIT, licence files kept, downloads recorded with checksums | `addons/admob/LICENSE`, `addons/GodotGooglePlayBilling/LICENSE`, `addons/GameAnalytics/LICENSE`; `docs/launch/third-party.md` | Free for commercial use, and properly recorded. |
| FINE | Fonts: Baloo 2 and Noto, both under the Open Font Licence, licence texts kept | `assets/fonts/Baloo2-OFL.txt`, `assets/fonts/OFL.txt`, `web/assets/fonts/Baloo2-OFL.txt` | Free for commercial use. |
| FINE | Sounds and music are made by the project's own script, not downloaded | `tools/audio/make_sfx.py`; `docs/polish/audio.md:68,135,175` | The studio owns them outright. |
| FINE | 3D models are made by the project's own Blender scripts | `tools/blender/`; `README.md:10` | The studio owns them outright; no asset-pack licence to track. |
| SHOULD FIX | three.js (web port) is not in the third-party record | `web/lib/three.module.js:1-8` (version 0.187, licence note kept in the file); absent from `docs/launch/third-party.md` | It is MIT and fine to sell with, but it should be written down like the others, with where it came from. |
| SHOULD FIX | No credits / licences screen in the game | no such screen in `scripts/v3/ui/` (`settings_popup.gd` has none) | The engine (Godot) and the fonts ask that their licence notice travels with the game. A short "Licences" page in Settings, or on the website, covers it. |
| FINE | A Chinese font bundled with the ad add-on is kept out of builds | `export_presets.cfg:10` (`addons/admob/assets/*`) | Not shipped. |
| SHOULD FIX | The repo has no licence of its own (also listed under heading 1) | no root `LICENSE` | Say plainly whether others may reuse the public code and art. |
