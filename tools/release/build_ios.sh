#!/bin/bash
# Dhaba Rush: build the signed iPhone app (.ipa) and, only when asked, upload
# it to App Store Connect (TestFlight). Guide: docs/launch/store-uploads.md
#
#   tools/release/build_ios.sh --check-only      # settings and tools only
#   tools/release/build_ios.sh                   # build export/ios/DhabaRush-<version>-<build>.ipa
#   tools/release/build_ios.sh --build=308       # same, with build number 308
#   tools/release/build_ios.sh --debug ...       # Godot debug template instead of release
#   tools/release/build_ios.sh --upload --yes    # build, then upload to App Store Connect
#   tools/release/build_ios.sh --install=<UDID>  # build for a cable-connected iPhone/iPad
#                                                # (Developer Mode on), install and launch it
#                                                # (UDID: xcrun devicectl list devices)
#
# Settings (plain KEY=value lines) in $DHABA_RELEASE_ENV, else
# ~/.dhaba-rush/release.env (the file export_aab.sh also reads):
#   APPLE_TEAM_ID=ABCDE12345        10 characters, developer.apple.com > Membership
#   ASC_KEY_ID=XXXXXXXXXX           App Store Connect API key (Users and Access >
#   ASC_ISSUER_ID=xxxxxxxx-xxxx-... Integrations > Keys, role App Manager)
#   ASC_KEY_PATH=...                optional; default
#                                   ~/.appstoreconnect/private_keys/AuthKey_<ASC_KEY_ID>.p8
# Without the API key, Xcode's own signed-in account (Xcode > Settings >
# Accounts) is used for signing and upload.
#
# The key file is handed to xcodebuild by path. This script never reads,
# copies or prints it.
#
# It builds the LAST COMMIT (git archive) in a temporary folder with its own
# HOME, so the project folder, the Godot editor settings and the game save are
# never touched. Uncommitted changes are not in the build.
set -euo pipefail

PROJ="$(cd "$(dirname "$0")/../.." && pwd)"
GODOT="${GODOT:-/Applications/Godot.app/Contents/MacOS/Godot}"
PRESET="iOS"
GODOT_DATA="$HOME/Library/Application Support/Godot"

CHECK_ONLY=0; UPLOAD=0; YES=0; BUILD=""; KEEP=0; DEVICE=""; WORKTREE=0; GODOT_MODE="release"
for a in "$@"; do
  case "$a" in
    --debug) GODOT_MODE="debug" ;;   # Godot debug template (engine errors logged, debug-only switches on)
    --worktree) WORKTREE=1 ;;   # build the working tree (uncommitted changes too), not the last commit
    --check-only) CHECK_ONLY=1 ;;
    --upload) UPLOAD=1 ;;
    --yes) YES=1 ;;
    --build=*) BUILD="${a#--build=}" ;;
    --install=*) DEVICE="${a#--install=}" ;;
    --keep) KEEP=1 ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) printf 'unknown option: %s\n' "$a" >&2; exit 2 ;;
  esac
done

say() { printf '[build-ios] %s\n' "$*"; }
die() { printf '[build-ios] STOP: %s\n' "$*" >&2; exit 1; }

# ---- settings
ENV_FILE="${DHABA_RELEASE_ENV:-$HOME/.dhaba-rush/release.env}"
read_setting() { # KEY -> value (plain KEY=value lines only; nothing is executed)
  [[ -f "$ENV_FILE" ]] || return 0
  sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" "$ENV_FILE" | tail -n 1 | sed 's/^"//; s/"$//'
}
TEAM="${APPLE_TEAM_ID:-$(read_setting APPLE_TEAM_ID)}"
KEY_ID="${ASC_KEY_ID:-$(read_setting ASC_KEY_ID)}"
ISSUER="${ASC_ISSUER_ID:-$(read_setting ASC_ISSUER_ID)}"
KEY_PATH="${ASC_KEY_PATH:-$(read_setting ASC_KEY_PATH)}"
[[ -z "$KEY_PATH" && -n "$KEY_ID" ]] && KEY_PATH="$HOME/.appstoreconnect/private_keys/AuthKey_${KEY_ID}.p8"
KEY_PATH="${KEY_PATH/#\~/$HOME}"

PROBLEMS=0
problem() { PROBLEMS=$((PROBLEMS + 1)); printf '[build-ios] MISSING: %s\n' "$*"; }

[[ -x "$GODOT" ]] || problem "Godot not found at $GODOT (set GODOT=...)"
command -v xcodebuild >/dev/null || problem "Xcode command line tools"
[[ -d "$GODOT_DATA/export_templates" ]] || problem "Godot export templates in $GODOT_DATA/export_templates"
[[ -f "$ENV_FILE" ]] || problem "settings file $ENV_FILE"
if [[ -z "$TEAM" ]]; then
  problem "APPLE_TEAM_ID in $ENV_FILE"
elif ! [[ "$TEAM" =~ ^[A-Z0-9]{10}$ ]]; then
  problem "APPLE_TEAM_ID '$TEAM' is not 10 capital letters or digits"
fi
if [[ -n "$KEY_ID" || -n "$ISSUER" ]]; then
  [[ -n "$KEY_ID" ]] || problem "ASC_KEY_ID (ASC_ISSUER_ID is set)"
  [[ -n "$ISSUER" ]] || problem "ASC_ISSUER_ID (ASC_KEY_ID is set)"
  [[ -f "$KEY_PATH" ]] || problem "API key file $KEY_PATH"
  case "$KEY_PATH" in "$PROJ"/*) problem "the API key file is inside the project folder: move it out" ;; esac
  AUTH_KIND="App Store Connect API key $KEY_ID"
else
  AUTH_KIND="Xcode's signed-in account (no ASC_KEY_ID set)"
  if [[ "$UPLOAD" == "1" ]]; then
    say "note: uploading without an API key uses the Apple account signed in to Xcode"
  fi
fi
if [[ -n "$BUILD" ]] && ! [[ "$BUILD" =~ ^[0-9]+$ ]]; then
  problem "--build must be a whole number, got '$BUILD'"
fi
[[ "$UPLOAD" == "1" && "$YES" != "1" ]] && problem "--upload sends the build to Apple: add --yes once the owner has said yes"
[[ "$UPLOAD" == "1" && -n "$DEVICE" ]] && problem "--install and --upload are separate builds: run them one at a time"
if [[ -n "$DEVICE" ]]; then
  DINFO="$(xcrun devicectl device info details --device "$DEVICE" 2>&1 || true)"
  if ! grep -q "Pairing State: paired" <<< "$DINFO"; then
    problem "device $DEVICE is not connected and paired (cable it in, unlock it, tap Trust)"
  elif grep -q "Developer Mode Status: Disabled" <<< "$DINFO"; then
    problem "Developer Mode is off on the device: Settings > Privacy & Security > Developer Mode, then restart it"
  else
    say "device: $(sed -n 's/.*Marketing Name: //p' <<< "$DINFO" | head -n 1), iOS $(sed -n 's/.*OS Version: //p' <<< "$DINFO" | head -n 1)"
  fi
fi

IDS="$(security find-identity -v -p codesigning 2>/dev/null | tail -n 1 | sed 's/^ *//')"
say "signing certificates on this Mac: $IDS (Xcode makes one on the first build if none)"
say "signing with: $AUTH_KIND"
say "settings file: $ENV_FILE"

if [[ "$PROBLEMS" -gt 0 ]]; then
  die "$PROBLEMS thing(s) missing (above). Guide: docs/launch/store-uploads.md"
fi
if [[ "$CHECK_ONLY" == "1" ]]; then
  say "check only: everything needed is present; nothing built"
  exit 0
fi

# ---- work folder: the last commit, its own HOME
COMMIT="$(git -C "$PROJ" rev-parse --short HEAD)"
if [[ "$WORKTREE" == "1" ]]; then
  COMMIT="$COMMIT + uncommitted changes"
elif [[ -n "$(git -C "$PROJ" status --porcelain)" ]]; then
  say "note: the project has uncommitted changes; they are NOT in this build (it uses the last commit; --worktree includes them)"
fi
WORK="$(mktemp -d -t dhaba-ios)"
cleanup() { if [[ "$KEEP" == "1" ]]; then say "work folder kept: $WORK"; else rm -rf "$WORK"; fi; }
trap cleanup EXIT
mkdir -p "$WORK/proj" "$WORK/out" "$WORK/home/Library/Application Support/Godot"
if [[ "$WORKTREE" == "1" ]]; then
  # tracked + untracked files, minus everything .gitignore excludes (keys, exports, .godot)
  (cd "$PROJ" && git ls-files -co --exclude-standard -z | tar -cf - --null -T -) | tar -xf - -C "$WORK/proj"
else
  git -C "$PROJ" archive HEAD | tar -x -C "$WORK/proj"
fi
cp -p "$GODOT_DATA/editor_settings-4.7.tres" "$WORK/home/Library/Application Support/Godot/" 2>/dev/null || true
ln -s "$GODOT_DATA/export_templates" "$WORK/home/Library/Application Support/Godot/export_templates"

# Team ID (and the build number) go into the work copy's preset only.
CFG="$WORK/proj/export_presets.cfg"
sed -i '' "s/^application\/app_store_team_id=\".*\"/application\/app_store_team_id=\"$TEAM\"/" "$CFG"
[[ -n "$BUILD" ]] && sed -i '' "/^\[preset\.1\.options\]/,/^\[preset\.2\]/ s/^application\/version=\".*\"/application\/version=\"$BUILD\"/" "$CFG"
VERSION="$(sed -n '/^\[preset\.1\.options\]/,/^\[preset\.2\]/ s/^application\/short_version="\(.*\)"/\1/p' "$CFG")"
BUILDNO="$(sed -n '/^\[preset\.1\.options\]/,/^\[preset\.2\]/ s/^application\/version="\(.*\)"/\1/p' "$CFG")"
say "building $VERSION ($BUILDNO) from commit $COMMIT"

# ---- Godot: import, then write the Xcode project
say "Godot import (a few minutes on a fresh copy)"
HOME="$WORK/home" "$GODOT" --headless --path "$WORK/proj" --import > "$WORK/import.log" 2>&1 || die "Godot import failed: $WORK/import.log (run with --keep)"
say "Godot export ($PRESET, $GODOT_MODE template)"
HOME="$WORK/home" "$GODOT" --headless --path "$WORK/proj" --export-$GODOT_MODE "$PRESET" "$WORK/out/DhabaRush.ipa" > "$WORK/export.log" 2>&1 \
  || { grep -E "^ERROR" -A2 "$WORK/export.log" | head -20; die "Godot export failed (run with --keep to see $WORK/export.log)"; }
[[ -d "$WORK/out/DhabaRush.xcodeproj" ]] || die "Godot wrote no Xcode project"

AUTH=()
if [[ -n "$KEY_ID" ]]; then
  AUTH=(-authenticationKeyPath "$KEY_PATH" -authenticationKeyID "$KEY_ID" -authenticationKeyIssuerID "$ISSUER")
fi

# ---- Xcode: archive (signed, automatic signing). Building for a named device
# lets Xcode register that device in the team and put it in the profile.
DEST='generic/platform=iOS'
[[ -n "$DEVICE" ]] && DEST="id=$DEVICE"
say "Xcode archive (signing team $TEAM)"
xcodebuild -project "$WORK/out/DhabaRush.xcodeproj" -scheme DhabaRush -configuration Release \
  -destination "$DEST" -archivePath "$WORK/DhabaRush.xcarchive" \
  -allowProvisioningUpdates ${AUTH[@]+"${AUTH[@]}"} \
  DEVELOPMENT_TEAM="$TEAM" CODE_SIGN_STYLE=Automatic CODE_SIGN_IDENTITY="Apple Development" \
  PROVISIONING_PROFILE_SPECIFIER="" \
  archive > "$WORK/archive.log" 2>&1 \
  || { grep -E "error:|requires a provisioning|No Accounts|No profiles" "$WORK/archive.log" | sort -u | head -15
       grep -q "no devices from which to generate" "$WORK/archive.log" \
         && say "the team needs one registered device first: python3 -I tools/release/asc_devices.py --register <UDID> --name <name> --yes (owner's yes)"
       die "Xcode archive failed (run with --keep to see $WORK/archive.log)"; }

export_ipa() { # DESTINATION (export | upload)
  cat > "$WORK/ExportOptions-$1.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>$1</string>
  <key>teamID</key><string>$TEAM</string>
  <key>signingStyle</key><string>automatic</string>
  <key>uploadSymbols</key><true/>
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict>
</plist>
PLIST
  xcodebuild -exportArchive -archivePath "$WORK/DhabaRush.xcarchive" \
    -exportOptionsPlist "$WORK/ExportOptions-$1.plist" -exportPath "$WORK/ipa-$1" \
    -allowProvisioningUpdates ${AUTH[@]+"${AUTH[@]}"} > "$WORK/export-$1.log" 2>&1
}

if [[ -n "$DEVICE" ]]; then
  APP="$WORK/DhabaRush.xcarchive/Products/Applications/DhabaRush.app"
  codesign -dv "$APP" 2>&1 | grep -E "^(Authority|TeamIdentifier)=" | head -2 | sed 's/^/[build-ios]   /'
  say "installing on $DEVICE"
  xcrun devicectl device install app --device "$DEVICE" "$APP" > "$WORK/install.log" 2>&1 \
    || { grep -iE "error|not|denied|untrusted" "$WORK/install.log" | head -8; die "install failed (run with --keep)"; }
  say "launching"
  xcrun devicectl device process launch --device "$DEVICE" com.littletagartstudios.dhabarush > "$WORK/launch.log" 2>&1 \
    || { grep -iE "error|trust|profile|denied" "$WORK/launch.log" | head -6
         say "installed but not launched: if iPadOS says the developer is untrusted, open Settings > General > VPN & Device Management > the Apple Development entry > Trust, then tap the app"; exit 0; }
  say "installed and launched $VERSION ($BUILDNO) on the device"
  exit 0
fi

say "Xcode export (.ipa)"
export_ipa export || { grep -E "error:" "$WORK/export-export.log" | sort -u | head -15; die "Xcode export failed (run with --keep)"; }
IPA_SRC="$(ls "$WORK"/ipa-export/*.ipa | head -n 1)"
mkdir -p "$PROJ/export/ios"
IPA="$PROJ/export/ios/DhabaRush-$VERSION-$BUILDNO.ipa"
cp -p "$IPA_SRC" "$IPA"
say "ipa: $IPA ($(du -h "$IPA" | cut -f1))"
codesign -dv "$WORK/DhabaRush.xcarchive/Products/Applications/DhabaRush.app" 2>&1 | grep -E "^(Authority|TeamIdentifier)=" | head -3 | sed 's/^/[build-ios]   /'

if [[ "$UPLOAD" == "1" ]]; then
  say "uploading $VERSION ($BUILDNO) to App Store Connect"
  export_ipa upload || { grep -E "error:|ERROR|already been used|bundle version" "$WORK/export-upload.log" | sort -u | head -15; die "upload failed (run with --keep)"; }
  say "uploaded. Apple processes it for 5-30 minutes; then it shows in App Store Connect > TestFlight"
else
  say "not uploaded (add --upload --yes after the owner says yes)"
fi
