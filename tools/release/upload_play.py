#!/usr/bin/env python3
"""Dhaba Rush: upload a signed .aab to a Google Play TEST track.

Guide: docs/launch/store-uploads.md. Build the bundle first with
tools/release/export_aab.sh.

    python3 -I tools/release/upload_play.py --check-only
    python3 -I tools/release/upload_play.py BUNDLE.aab --track internal --notes "Rani polish" --yes
    python3 -I tools/release/upload_play.py BUNDLE.aab --track alpha --draft --yes

Tracks: internal (Internal testing), alpha (Closed testing), beta (Open
testing). Production is refused: releasing to the public is the owner's own
click in Play Console.

Settings (plain KEY=value lines) in $DHABA_RELEASE_ENV, else
~/.dhaba-rush/release.env:
    PLAY_SERVICE_ACCOUNT_JSON=~/.config/dhabarush/play-service-account.json

The service account's key is read only to sign a short-lived Google access
token. It is never printed, logged or copied anywhere except a private
temporary file that openssl signs with and that is deleted straight after.

Google limits: the Play Developer API cannot create an app or make its very
first upload. The first .aab goes through Play Console by hand (that is also
where Play App Signing is accepted). While the app has never been published,
Google only accepts DRAFT releases: use --draft, then press "Start rollout"
in Play Console.

Python standard library and /usr/bin/openssl only (no pip installs).
"""
import argparse
import base64
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

PACKAGE = "com.littletagartstudios.dhabarush"
SCOPE = "https://www.googleapis.com/auth/androidpublisher"
API = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/" + PACKAGE
UPLOAD_API = "https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/" + PACKAGE
TRACKS = {"internal": "Internal testing", "alpha": "Closed testing", "beta": "Open testing"}


def say(msg):
    print("[upload-play] " + msg, flush=True)


def stop(msg):
    print("[upload-play] STOP: " + msg, file=sys.stderr, flush=True)
    sys.exit(1)


def read_setting(env_file, key):
    if not os.path.isfile(env_file):
        return ""
    val = ""
    with open(env_file, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line.startswith(key) and "=" in line and line.split("=", 1)[0].strip() == key:
                val = line.split("=", 1)[1].strip().strip('"')
    return val


def b64url(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def access_token(sa_path):
    """Sign a JWT with the service account key (openssl) and trade it for a token."""
    with open(sa_path, encoding="utf-8") as f:
        sa = json.load(f)
    for k in ("client_email", "private_key", "token_uri"):
        if not sa.get(k):
            stop("the service account file has no '%s' field (is it the JSON key from Google Cloud?)" % k)
    now = int(time.time())
    header = b64url(json.dumps({"alg": "RS256", "typ": "JWT"}).encode())
    claims = b64url(json.dumps({"iss": sa["client_email"], "scope": SCOPE, "aud": sa["token_uri"],
                                "iat": now, "exp": now + 1800}).encode())
    signing_input = (header + "." + claims).encode()
    tmp = tempfile.mkdtemp(prefix="dhaba-play-")
    try:
        os.chmod(tmp, 0o700)
        key_file = os.path.join(tmp, "k.pem")
        fd = os.open(key_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(sa["private_key"])
        sig = subprocess.run(["/usr/bin/openssl", "dgst", "-sha256", "-sign", key_file],
                             input=signing_input, capture_output=True)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    if sig.returncode != 0:
        stop("openssl could not sign with the service account key")
    jwt = signing_input.decode() + "." + b64url(sig.stdout)
    body = ("grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=" + jwt).encode()
    req = urllib.request.Request(sa["token_uri"], data=body,
                                 headers={"Content-Type": "application/x-www-form-urlencoded"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            tok = json.load(r).get("access_token", "")
    except urllib.error.HTTPError as e:
        stop("Google refused the service account (HTTP %d). Check the key is current and the "
             "Google Play Android Developer API is enabled in its Cloud project" % e.code)
    if not tok:
        stop("Google returned no access token")
    return tok, sa["client_email"]


def call(token, method, url, body=None, data=None, ctype="application/json", timeout=120):
    headers = {"Authorization": "Bearer " + token}
    if body is not None:
        data = json.dumps(body).encode()
    if data is not None:
        headers["Content-Type"] = ctype
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        try:
            msg = json.loads(e.read()).get("error", {}).get("message", "")
        except Exception:
            msg = ""
        raise RuntimeError("HTTP %d: %s" % (e.code, msg or e.reason))


def hint(err):
    text = str(err)
    if "HTTP 404" in text or "not found" in text.lower():
        return ("Google does not know the app yet, or the service account has no access to it: "
                "make the first upload by hand in Play Console, and give the service account "
                "Release permissions on Dhaba Rush (Users and permissions)")
    if "draft" in text.lower():
        return "the app has never been published, so only draft releases are allowed: add --draft"
    if "version code" in text.lower() and "used" in text.lower():
        return "this version code is already on Play: raise application/config/version and rebuild"
    if "HTTP 403" in text:
        return "the service account lacks permission: Play Console > Users and permissions > its Release rights"
    return ""


def main():
    ap = argparse.ArgumentParser(description="Upload a .aab to a Google Play test track.")
    ap.add_argument("aab", nargs="?", help="the signed bundle from export_aab.sh")
    ap.add_argument("--track", default="internal", help="internal | alpha | beta (never production)")
    ap.add_argument("--notes", default="", help="what's new, shown to testers")
    ap.add_argument("--notes-lang", default="en-US", help="a language the Play listing has")
    ap.add_argument("--draft", action="store_true", help="create the release as a draft")
    ap.add_argument("--check-only", action="store_true", help="check settings and Google access only")
    ap.add_argument("--yes", action="store_true", help="the owner said yes to this upload")
    a = ap.parse_args()

    env_file = os.environ.get("DHABA_RELEASE_ENV", os.path.expanduser("~/.dhaba-rush/release.env"))
    sa_path = os.environ.get("PLAY_SERVICE_ACCOUNT_JSON") or read_setting(env_file, "PLAY_SERVICE_ACCOUNT_JSON")
    sa_path = os.path.expanduser(sa_path) if sa_path else ""
    proj = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

    missing = []
    if not os.path.isfile(env_file):
        missing.append("settings file " + env_file)
    if not sa_path:
        missing.append("PLAY_SERVICE_ACCOUNT_JSON in " + env_file)
    elif not os.path.isfile(sa_path):
        missing.append("service account key file " + sa_path)
    elif os.path.abspath(sa_path).startswith(proj + os.sep):
        missing.append("the service account key is inside the project folder: move it out")
    if a.track not in TRACKS:
        stop("track '%s' is not a test track (%s). Production is released by hand in Play Console"
             % (a.track, ", ".join(TRACKS)))
    if not a.check_only:
        if not a.aab:
            missing.append("the .aab to upload")
        elif not os.path.isfile(a.aab) or not a.aab.endswith(".aab"):
            missing.append("bundle file " + a.aab)
        if not a.yes:
            missing.append("--yes (the upload sends the build to Google: only after the owner says yes)")
    say("package %s, track %s (%s)" % (PACKAGE, a.track, TRACKS[a.track]))
    say("settings file: " + env_file)
    if missing:
        for m in missing:
            say("MISSING: " + m)
        stop("%d thing(s) missing. Guide: docs/launch/store-uploads.md" % len(missing))

    token, who = access_token(sa_path)
    say("signed in to Google as the service account " + who)
    try:
        edit = call(token, "POST", API + "/edits", body={})
    except RuntimeError as e:
        stop("could not open an edit: %s. %s" % (e, hint(e)))
    eid = edit["id"]
    try:
        if a.check_only:
            tracks = call(token, "GET", API + "/edits/%s/tracks" % eid)
            for t in tracks.get("tracks", []):
                rel = t.get("releases", [])
                codes = sorted({c for r in rel for c in r.get("versionCodes", [])})
                say("  track %-10s releases %d, version codes %s" % (t.get("track"), len(rel), ", ".join(codes) or "-"))
            say("check only: Google access works; nothing uploaded")
            return
        size = os.path.getsize(a.aab)
        say("uploading %s (%.1f MB)" % (os.path.basename(a.aab), size / 1e6))
        with open(a.aab, "rb") as f:
            data = f.read()
        bundle = call(token, "POST", UPLOAD_API + "/edits/%s/bundles?uploadType=media" % eid,
                      data=data, ctype="application/octet-stream", timeout=1800)
        vc = str(bundle.get("versionCode"))
        say("bundle accepted: version code " + vc)
        release = {"versionCodes": [vc], "status": "draft" if a.draft else "completed"}
        if a.notes:
            release["releaseNotes"] = [{"language": a.notes_lang, "text": a.notes[:500]}]
        call(token, "PUT", API + "/edits/%s/tracks/%s" % (eid, a.track),
             body={"track": a.track, "releases": [release]})
        call(token, "POST", API + "/edits/%s:validate" % eid)
        call(token, "POST", API + "/edits/%s:commit" % eid)
        eid = None
        say("done: version code %s is on %s as a %s release"
            % (vc, TRACKS[a.track], "draft" if a.draft else "live test"))
        if a.draft:
            say("next: Play Console > %s > review the draft > Start rollout" % TRACKS[a.track])
    except RuntimeError as e:
        stop("%s. %s" % (e, hint(e)))
    finally:
        if eid:
            try:
                call(token, "DELETE", API + "/edits/%s" % eid)
            except RuntimeError:
                pass


if __name__ == "__main__":
    main()
