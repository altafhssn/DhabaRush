#!/usr/bin/env python3
"""List or register test devices in the Apple developer team (App Store Connect API).

    python3 -I tools/release/asc_devices.py --list
    python3 -I tools/release/asc_devices.py --register 00008101-0009308C3C85001E --name "iPad Air" --yes

Xcode's automatic signing only makes a profile once the team has at least
one registered device; a cable-installed build also needs the device in it.
Registering uses one of the team's yearly device slots (100 per device type),
so it needs the owner's yes (--yes).

Settings (plain KEY=value lines) in $DHABA_RELEASE_ENV, else
~/.dhaba-rush/release.env: ASC_KEY_ID, ASC_ISSUER_ID, optional ASC_KEY_PATH
(default ~/.appstoreconnect/private_keys/AuthKey_<ASC_KEY_ID>.p8).
The key file is handed to /usr/bin/openssl by path to sign a 20-minute token;
it is never printed or copied. Python standard library only.
Guide: docs/launch/store-uploads.md
"""
import argparse
import base64
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.appstoreconnect.apple.com/v1"


def say(msg):
    print("[asc-devices] " + msg, flush=True)


def stop(msg):
    print("[asc-devices] STOP: " + msg, file=sys.stderr, flush=True)
    sys.exit(1)


def setting(env_file, key):
    val = os.environ.get(key, "")
    if val or not os.path.isfile(env_file):
        return val
    with open(env_file, encoding="utf-8") as f:
        for line in f:
            if "=" in line and line.split("=", 1)[0].strip() == key:
                val = line.split("=", 1)[1].strip().strip('"')
    return val


def b64url(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def der_to_raw(der):
    """ECDSA DER signature -> 64-byte r||s, as JWT ES256 wants."""
    def read_int(buf, i):
        assert buf[i] == 0x02
        n = buf[i + 1]
        v = buf[i + 2:i + 2 + n]
        return int.from_bytes(v, "big"), i + 2 + n
    assert der[0] == 0x30
    i = 2 if der[1] < 0x80 else 2 + (der[1] & 0x7F)
    r, i = read_int(der, i)
    s, _ = read_int(der, i)
    return r.to_bytes(32, "big") + s.to_bytes(32, "big")


def token(key_path, key_id, issuer):
    now = int(time.time())
    head = b64url(json.dumps({"alg": "ES256", "kid": key_id, "typ": "JWT"}).encode())
    body = b64url(json.dumps({"iss": issuer, "iat": now, "exp": now + 1200, "aud": "appstoreconnect-v1"}).encode())
    signing_input = (head + "." + body).encode()
    sig = subprocess.run(["/usr/bin/openssl", "dgst", "-sha256", "-sign", key_path],
                         input=signing_input, capture_output=True)
    if sig.returncode != 0:
        stop("openssl could not sign with the API key file")
    return signing_input.decode() + "." + b64url(der_to_raw(sig.stdout))


def call(tok, method, url, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method,
                                 headers={"Authorization": "Bearer " + tok, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        try:
            errs = json.loads(e.read()).get("errors", [])
            msg = "; ".join("%s: %s" % (x.get("title", ""), x.get("detail", "")) for x in errs)
        except Exception:
            msg = e.reason
        stop("Apple answered HTTP %d: %s" % (e.code, msg))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--register", metavar="UDID")
    ap.add_argument("--name", default="")
    ap.add_argument("--yes", action="store_true")
    a = ap.parse_args()
    env_file = os.environ.get("DHABA_RELEASE_ENV", os.path.expanduser("~/.dhaba-rush/release.env"))
    key_id, issuer = setting(env_file, "ASC_KEY_ID"), setting(env_file, "ASC_ISSUER_ID")
    key_path = setting(env_file, "ASC_KEY_PATH") or os.path.expanduser(
        "~/.appstoreconnect/private_keys/AuthKey_%s.p8" % key_id)
    key_path = os.path.expanduser(key_path)
    if not key_id or not issuer:
        stop("ASC_KEY_ID and ASC_ISSUER_ID are needed in " + env_file)
    if not os.path.isfile(key_path):
        stop("API key file not found: " + key_path)
    tok = token(key_path, key_id, issuer)

    if a.register:
        udid = a.register.strip()
        found = call(tok, "GET", API + "/devices?" + urllib.parse.urlencode({"filter[udid]": udid}))
        if found.get("data"):
            d = found["data"][0]["attributes"]
            say("already registered: %s (%s, %s)" % (d.get("name"), d.get("udid"), d.get("status")))
            return
        if not a.yes:
            stop("registering uses one of the team's yearly device slots: add --yes once the owner has said yes")
        res = call(tok, "POST", API + "/devices", {"data": {"type": "devices", "attributes": {
            "name": a.name or "Test device", "platform": "IOS", "udid": udid}}})
        d = res["data"]["attributes"]
        say("registered: %s (%s, %s, %s)" % (d.get("name"), d.get("udid"), d.get("deviceClass"), d.get("status")))
        return

    res = call(tok, "GET", API + "/devices?limit=200")
    say("%d device(s) in the team" % len(res.get("data", [])))
    for x in res.get("data", []):
        d = x["attributes"]
        say("  %-24s %-10s %-8s %s" % (d.get("name"), d.get("deviceClass"), d.get("status"), d.get("udid")))


if __name__ == "__main__":
    main()
