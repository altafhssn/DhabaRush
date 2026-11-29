#!/usr/bin/env python3
"""Friend visits: local stand-in for the visits server (tests only).

Same four calls and the same rules as server/visits/worker.js, kept in
memory. Nothing here is ever deployed; tests and debug runs point the game
at http://127.0.0.1:<port>.

    python3 tools/visits/local_server.py [port]        (default 8710)

Calls (JSON in, JSON out):
    POST /v1/dhaba        {code, secret, summary}  -> {ok}
    GET  /v1/dhaba/<code>                          -> {summary}
    POST /v1/visit        {code, visitor, taps?}   -> {counted}
    POST /v1/visits       {code, secret}           -> {total, taps}
(taps = helping taps made in that visit, 0 to 5; a missing one counts as 0.)

Test-only extras (the live server has none of these):
    POST /_test/day       {offset}   move the server's day forward
    POST /_test/reset     {}         forget everything
    POST /_test/mode      {mode}     "ok" | "down" (500) | "junk" | "slow"
"""
import json
import re
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MAX_BODY = 2048
MAX_SUMMARY = 1536
RATE_PER_MIN = 60
CODE_RE = re.compile(r"^[a-z2-7]{16}$")
SECRET_RE = re.compile(r"^[0-9a-f]{32}$")

MAX_TAPS = 5
DHABAS = {}      # code -> {"secret", "summary", "total", "taps", "seen_day"}
VISITS = {}      # (code, visitor, day) -> 1
RATE = {}        # (addr, minute) -> count
STATE = {"day_offset": 0, "mode": "ok"}


def today() -> int:
    return int(time.time() // 86400) + STATE["day_offset"]


def clean() -> None:
    day = today()
    for k in [k for k in VISITS if k[2] < day - 1]:
        del VISITS[k]
    for c in [c for c, d in DHABAS.items() if d["seen_day"] < day - 90]:
        del DHABAS[c]


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *_args):
        pass

    def _send(self, status: int, obj) -> None:
        body = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(body)

    def _raw(self, status: int, body: bytes) -> None:
        self.send_response(status)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _limited(self) -> bool:
        key = (self.client_address[0], int(time.time() // 60))
        RATE[key] = RATE.get(key, 0) + 1
        return RATE[key] > RATE_PER_MIN

    def _body(self):
        n = int(self.headers.get("Content-Length", "0") or 0)
        if n > MAX_BODY:
            self.rfile.read(n)
            return None
        try:
            obj = json.loads(self.rfile.read(n) or b"{}")
        except ValueError:
            return None
        return obj if isinstance(obj, dict) else None

    def _mode(self) -> bool:
        """True when a test mode already answered."""
        m = STATE["mode"]
        if m == "down":
            self._send(500, {"error": "down"})
            return True
        if m == "junk":
            self._raw(200, b"<html>not json</html>")
            return True
        if m == "slow":
            time.sleep(8.0)
        return False

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        if self._mode():
            return
        if self._limited():
            return self._send(429, {"error": "slow down"})
        m = re.match(r"^/v1/dhaba/([a-z2-7]{16})$", self.path)
        if not m:
            return self._send(404, {"error": "not found"})
        clean()
        d = DHABAS.get(m.group(1))
        if d is None:
            return self._send(404, {"error": "closed"})
        self._send(200, {"summary": d["summary"]})

    def do_POST(self):
        if self.path.startswith("/_test/"):
            b = self._body() or {}
            if self.path == "/_test/day":
                STATE["day_offset"] += int(b.get("offset", 1))
            elif self.path == "/_test/reset":
                DHABAS.clear(); VISITS.clear(); RATE.clear()
                STATE["day_offset"] = 0; STATE["mode"] = "ok"
            elif self.path == "/_test/mode":
                STATE["mode"] = str(b.get("mode", "ok"))
            return self._send(200, {"ok": True})
        if self._mode():
            return
        if self._limited():
            self._body()
            return self._send(429, {"error": "slow down"})
        b = self._body()
        if b is None:
            return self._send(400, {"error": "bad body"})
        clean()
        code = b.get("code")
        if not isinstance(code, str) or not CODE_RE.match(code):
            return self._send(400, {"error": "bad code"})
        if self.path == "/v1/dhaba":
            secret = b.get("secret")
            summary = b.get("summary")
            if not isinstance(secret, str) or not SECRET_RE.match(secret):
                return self._send(400, {"error": "bad secret"})
            if not isinstance(summary, dict) or not isinstance(summary.get("v"), int) \
                    or len(json.dumps(summary)) > MAX_SUMMARY:
                return self._send(400, {"error": "bad summary"})
            d = DHABAS.get(code)
            if d is None:
                DHABAS[code] = {"secret": secret, "summary": summary, "total": 0, "taps": 0, "seen_day": today()}
            elif d["secret"] != secret:
                return self._send(403, {"error": "not yours"})
            else:
                d["summary"] = summary
                d["seen_day"] = today()
            return self._send(200, {"ok": True})
        if self.path == "/v1/visit":
            visitor = b.get("visitor")
            if not isinstance(visitor, str) or not CODE_RE.match(visitor):
                return self._send(400, {"error": "bad visitor"})
            taps = b.get("taps", 0)
            if isinstance(taps, bool) or not isinstance(taps, (int, float)):
                return self._send(400, {"error": "bad taps"})
            taps = max(0, min(MAX_TAPS, int(taps)))
            d = DHABAS.get(code)
            if d is None:
                return self._send(404, {"error": "closed"})
            key = (code, visitor, today())
            if key in VISITS:
                return self._send(200, {"counted": False})
            VISITS[key] = 1
            d["total"] += 1
            d["taps"] += taps
            return self._send(200, {"counted": True})
        if self.path == "/v1/visits":
            secret = b.get("secret")
            d = DHABAS.get(code)
            if d is None:
                return self._send(404, {"error": "closed"})
            if d["secret"] != secret:
                return self._send(403, {"error": "not yours"})
            d["seen_day"] = today()
            return self._send(200, {"total": d["total"], "taps": d["taps"]})
        self._send(404, {"error": "not found"})


def main() -> None:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8710
    srv = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print("visits local server on http://127.0.0.1:%d" % port, flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
