#!/usr/bin/env python3
"""Friend visits: checks that a visits server follows the rules.

    python3 tools/visits/api_check.py http://127.0.0.1:8710 [--local]

Runs against the local stand-in today and against the live server once it
exists (the same calls, so both must behave the same). --local also checks
the day rollover through the stand-in's test-only calls. Uses throwaway
random codes; it leaves a few test rows behind that the server's own
clean-up removes.
"""
import json
import secrets
import sys
import urllib.error
import urllib.request

A = "abcdefghijklmnopqrstuvwxyz234567"


def code() -> str:
    return "".join(secrets.choice(A) for _ in range(16))


def call(base: str, method: str, path: str, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(base + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b"{}")
        except ValueError:
            return e.code, {}


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    base = sys.argv[1].rstrip("/")
    local = "--local" in sys.argv
    fails = 0

    def check(name: str, ok: bool, got=None) -> None:
        nonlocal fails
        print("%s  %s%s" % ("PASS" if ok else "FAIL", name, "" if ok else "  got %r" % (got,)))
        if not ok:
            fails += 1

    if local:
        call(base, "POST", "/_test/reset", {})
    c, s, v1, v2 = code(), secrets.token_hex(16), code(), code()
    summary = {"v": 1, "stage": 2, "loc": "nh44", "dishes": 9}

    r = call(base, "GET", "/v1/dhaba/" + c)
    check("unknown dhaba reads as closed (404)", r[0] == 404, r)
    r = call(base, "POST", "/v1/visit", {"code": c, "visitor": v1})
    check("visit to an unknown dhaba is refused (404)", r[0] == 404, r)
    r = call(base, "POST", "/v1/dhaba", {"code": c, "secret": s, "summary": summary})
    check("save a summary", r[0] == 200 and r[1].get("ok") is True, r)
    r = call(base, "GET", "/v1/dhaba/" + c)
    check("read it back unchanged", r[0] == 200 and r[1].get("summary") == summary, r)
    r = call(base, "POST", "/v1/dhaba", {"code": c, "secret": secrets.token_hex(16), "summary": summary})
    check("another secret cannot overwrite it (403)", r[0] == 403, r)
    r = call(base, "POST", "/v1/dhaba", {"code": c, "secret": s, "summary": {"v": 1, "pad": "x" * 2000}})
    check("an oversized summary is refused (400)", r[0] == 400, r)
    r = call(base, "POST", "/v1/dhaba", {"code": "SHORT", "secret": s, "summary": summary})
    check("a malformed code is refused (400)", r[0] == 400, r)
    r = call(base, "POST", "/v1/dhaba", {"code": c, "secret": s, "summary": {"stage": 1}})
    check("a summary without a version is refused (400)", r[0] == 400, r)

    r = call(base, "POST", "/v1/visits", {"code": c, "secret": s})
    check("no visits yet", r[0] == 200 and r[1].get("total") == 0, r)
    r = call(base, "POST", "/v1/visit", {"code": c, "visitor": v1})
    check("first visit is counted", r[0] == 200 and r[1].get("counted") is True, r)
    r = call(base, "POST", "/v1/visit", {"code": c, "visitor": v1})
    check("same visitor, same day: not counted again", r[0] == 200 and r[1].get("counted") is False, r)
    r = call(base, "POST", "/v1/visit", {"code": c, "visitor": v2, "taps": 3})
    check("a second visitor, with 3 helping taps, is counted", r[0] == 200 and r[1].get("counted") is True, r)
    r = call(base, "POST", "/v1/visit", {"code": c, "visitor": v2, "taps": 5})
    check("the same visitor again: not counted", r[0] == 200 and r[1].get("counted") is False, r)
    r = call(base, "POST", "/v1/visit", {"code": c, "visitor": code(), "taps": "many"})
    check("taps that are not a number are refused (400)", r[0] == 400, r)
    r = call(base, "POST", "/v1/visit", {"code": c, "visitor": "bad"})
    check("a malformed visitor is refused (400)", r[0] == 400, r)
    r = call(base, "POST", "/v1/visits", {"code": c, "secret": s})
    check("total is 2, helping taps 3 (the uncounted visit's taps are not added)",
          r[0] == 200 and r[1].get("total") == 2 and r[1].get("taps") == 3, r)
    r = call(base, "POST", "/v1/visits", {"code": c, "secret": s})
    check("reading does not reset the total", r[0] == 200 and r[1].get("total") == 2, r)
    r = call(base, "POST", "/v1/visits", {"code": c, "secret": secrets.token_hex(16)})
    check("another secret cannot read the visits (403)", r[0] == 403, r)

    if local:
        call(base, "POST", "/_test/day", {"offset": 1})
        r = call(base, "POST", "/v1/visit", {"code": c, "visitor": v1, "taps": 99})
        check("next day: the same visitor counts again", r[0] == 200 and r[1].get("counted") is True, r)
        r = call(base, "POST", "/v1/visits", {"code": c, "secret": s})
        check("total is 3, taps 8 (99 taps count as 5)", r[1].get("total") == 3 and r[1].get("taps") == 8, r)
        call(base, "POST", "/_test/day", {"offset": 95})
        r = call(base, "GET", "/v1/dhaba/" + c)
        check("after 90 days unopened the dhaba is closed (404)", r[0] == 404, r)
        call(base, "POST", "/_test/reset", {})

    print("RESULT: %s (%d failed)" % ("PASS" if fails == 0 else "FAIL", fails))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
