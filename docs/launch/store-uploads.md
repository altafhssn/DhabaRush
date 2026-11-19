# Store uploads: TestFlight and Google Play test tracks

Written 19 Nov 2026. Two scripts build and upload test builds, using key files you create and keep. You make the keys; Claude only points the tools at where they are.

| Script | What it does |
|---|---|
| `tools/release/build_ios.sh` | Builds a signed iPhone app (`export/ios/DhabaRush-<version>-<build>.ipa`) from the last commit. With `--upload --yes` it also sends that build to App Store Connect, where it appears in TestFlight. |
| `tools/release/export_aab.sh` | (already there) Builds the signed Play bundle with your upload key. See [release.md](release.md). |
| `tools/release/upload_play.py` | Uploads a bundle to a Play **test** track: Internal, Closed or Open testing. It refuses Production. |

**Rules both scripts follow:**
- No password, key or token is ever typed by Claude, printed or stored in the project. Both scripts stop if a key file is inside the project folder.
- Nothing is uploaded without `--yes`, and Claude adds it only after you say yes to that specific upload.
- A public release (App Store review or Play Production) stays your own click in the store's website.
- The iPhone build uses the last commit, built in a temporary folder with its own Godot home. Your project folder, editor settings and game save are never touched.

**What stays yours:** creating accounts and apps, agreements, payments and tax, the content-rating, data-safety and privacy forms (Claude can draft the answers), and every public release.

---

## 1. The settings file (once)

Both stores share one settings file outside the project, the one `export_aab.sh` already reads. In Terminal:

```bash
mkdir -p ~/.dhaba-rush && chmod 700 ~/.dhaba-rush && touch ~/.dhaba-rush/release.env && chmod 600 ~/.dhaba-rush/release.env && open -e ~/.dhaba-rush/release.env
```

Fill it in as you go through sections 2 and 3. When everything is done it looks like this; none of these lines is a secret, as each one only names an ID or the place a key is kept:

```
# Google Play: the upload key (release.md, section 1)
KEYSTORE_PATH=~/DhabaRushKeys/dhabarush-upload.p12
KEY_ALIAS=upload
# Google Play: the service account key (section 3)
PLAY_SERVICE_ACCOUNT_JSON=~/.config/dhabarush/play-service-account.json
# Apple (section 2)
APPLE_TEAM_ID=ABCDE12345
ASC_KEY_ID=XXXXXXXXXX
ASC_ISSUER_ID=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
```

## 2. Apple: TestFlight

1. **Sign in to Xcode:** Xcode > Settings > Accounts > **+** > Apple Account. Signing needs this; Xcode then makes the certificates and profiles itself.
2. **Team ID:** in the same Accounts pane, or developer.apple.com/account > Membership details. Put it in `APPLE_TEAM_ID`.
3. **Create the app:** App Store Connect > Apps > **+** > New App.
   - Platform iOS, name "Dhaba Rush".
   - Bundle ID `com.littletagartstudios.dhabarush`. If the list doesn't show it, run `tools/release/build_ios.sh` once first: Xcode registers the ID during that build.
   - SKU: anything, for example `dhabarush`.
4. **API key for uploads:** App Store Connect > Users and Access > Integrations > App Store Connect API > Team Keys > **+**.
   - Name it "Dhaba uploads" and give it the **App Manager** role.
   - Download the `.p8` file. Apple lets you download it only once, so keep a copy in your password manager.
   - Then run:

   ```bash
   mkdir -p ~/.appstoreconnect/private_keys && chmod 700 ~/.appstoreconnect && mv ~/Downloads/AuthKey_*.p8 ~/.appstoreconnect/private_keys/ && chmod 600 ~/.appstoreconnect/private_keys/AuthKey_*.p8
   ```

   - Put the Key ID in `ASC_KEY_ID` and the Issuer ID (shown above the keys list) in `ASC_ISSUER_ID`.
5. **One registered device.** Xcode's automatic signing only makes a profile once the team has at least one device, even for a TestFlight build. With your yes, register one; find the UDID with `xcrun devicectl list devices`. It uses one of the 100 yearly slots per device type:

   ```bash
   /usr/bin/python3 -I tools/release/asc_devices.py --register <UDID> --name "iPad Air" --yes
   ```

6. **Check:**

   ```bash
   tools/release/build_ios.sh --check-only
   ```

**Each TestFlight build:** `tools/release/build_ios.sh --build=<number> --upload --yes` (add `--worktree` to include uncommitted changes). The first upload was 0.3.7 (307) on 19 Nov 2026, so the next one needs `--build=308` or higher. If Xcode's own Apple Account sign-in isn't seen by the command line ("No Accounts"), the API key settings are enough. The build number must go up with every upload. Processing takes 5-30 minutes, and then the build appears under TestFlight. Testers in your team ("internal testers") can install it right away; outside testers need Apple's quick beta review once.

**Before the App Store (not needed for TestFlight):**
- In-app purchases do nothing on iOS until the StoreKit plugin is built for Godot 4.7.2 (`scripts/v3/monetization/store_backend_appstore.gd`, docs/launch/sdk.md).
- iOS ads use Google's test units (`ios_rewarded` / `ios_interstitial` in `config/monetization.cfg`). They need real AdMob iOS units.
- GameAnalytics on iOS needs its keys, like Android.

## 3. Google Play: test tracks

1. **Upload key:** follow [release.md](release.md), section 1. It creates `~/DhabaRushKeys/dhabarush-upload.p12` and the two `KEYSTORE_PATH` / `KEY_ALIAS` lines.
2. **Create the app** in Play Console if it isn't there yet. Its package name will be `com.littletagartstudios.dhabarush`, and that can never change.
3. **First upload by hand.** Google's API can't make an app's first upload, so you do it once:
   - Run `tools/release/export_aab.sh`.
   - In Play Console go to Test and release > Testing > Internal testing > Create new release, and drag in the `.aab`.
   - Accept Play App Signing (the Google-managed key).
4. **Service account, the key the upload script uses:**
   - In console.cloud.google.com, pick or create a project and enable **Google Play Android Developer API**.
   - Go to IAM and admin > Service accounts > **Create service account** (name it "dhaba-uploads"). It needs no Cloud roles.
   - On that account, open Keys > Add key > **JSON**, and save the file:

   ```bash
   mkdir -p ~/.config/dhabarush && chmod 700 ~/.config/dhabarush && mv ~/Downloads/<the-downloaded-file>.json ~/.config/dhabarush/play-service-account.json && chmod 600 ~/.config/dhabarush/play-service-account.json
   ```

   - In Play Console > Users and permissions > **Invite new users**, enter the service account's email (it ends in `iam.gserviceaccount.com`). Under App permissions, add **Dhaba Rush only** and tick **Release apps to testing tracks**. Leave account-wide permissions off.
   - Add the `PLAY_SERVICE_ACCOUNT_JSON=` line to the settings file.
5. **Check** (this signs in to Google and lists the tracks; it uploads nothing):

   ```bash
   /usr/bin/python3 -I tools/release/upload_play.py --check-only
   ```

**Each Play test build:** `export_aab.sh`, then `upload_play.py export/android/<bundle>.aab --track internal --notes "..." --yes`.
- Until the app has been published once, Google allows only draft releases. Add `--draft`, then press **Start rollout** in Play Console.
- Tracks: `internal` (Internal testing, up to 100 testers, no review), `alpha` (Closed testing: the 12-tester, 14-day test a personal account needs before Production), `beta` (Open testing).

## 4. If a key leaks or a laptop is lost

- **Apple API key:** App Store Connect > Integrations > Revoke. Make a new one and update `ASC_KEY_ID`.
- **Play service account:** Google Cloud > Service accounts > Keys > delete the key, then add a new one. Or remove the account in Play Console > Users and permissions.
- **Upload keystore:** see release.md, section 3 (Google resets the upload key).
