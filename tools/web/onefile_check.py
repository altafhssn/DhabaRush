#!/usr/bin/env python3
"""Opens the one-file build from disk (file://) in a hidden Chrome and plays it.

    python3 tools/web/onefile_check.py <game.html> <work_dir>

Checks: it starts with no error, Rani's first line types out, taps move the
story on, sound wakes on the first tap, the save lands in the browser's storage
and is still there after the page is opened again. Pictures go to <work_dir>.
Chrome runs with its own empty profile in <work_dir>; your own Chrome is not
touched. The file must sit outside Documents/Desktop/Downloads (macOS privacy).
"""
import base64
import json
import os
import socket
import struct
import subprocess
import sys
import time
import urllib.request

CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
PORT = 9377


class Cdp:
    """A very small Chrome DevTools client (text frames over one websocket)."""

    def __init__(self, ws_url):
        host_port, path = ws_url[len("ws://"):].split("/", 1)
        host, port = host_port.split(":")
        self.s = socket.create_connection((host, int(port)), timeout=60)
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall(("GET /%s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                        "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n" % (path, host_port, key)).encode())
        buf = b""
        while b"\r\n\r\n" not in buf:
            buf += self.s.recv(4096)
        if b" 101 " not in buf.split(b"\r\n", 1)[0]:
            raise RuntimeError("websocket refused: %r" % buf[:80])
        self.buf = buf.split(b"\r\n\r\n", 1)[1]
        self.n = 0
        self.events = []

    def _read(self, n):
        while len(self.buf) < n:
            chunk = self.s.recv(1 << 16)
            if not chunk:
                raise RuntimeError("Chrome closed the connection")
            self.buf += chunk
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def _recv(self):
        data = b""
        while True:
            b0, b1 = self._read(2)
            ln = b1 & 0x7F
            if ln == 126:
                ln = struct.unpack(">H", self._read(2))[0]
            elif ln == 127:
                ln = struct.unpack(">Q", self._read(8))[0]
            payload = self._read(ln)
            op = b0 & 0x0F
            if op == 9:      # ping -> pong
                self._send(payload, 10)
                continue
            if op == 8:
                raise RuntimeError("Chrome closed the websocket")
            data += payload
            if b0 & 0x80:
                return json.loads(data.decode("utf-8"))

    def _send(self, payload, op=1):
        mask = os.urandom(4)
        head = bytes([0x80 | op])
        n = len(payload)
        head += bytes([0x80 | n]) if n < 126 else (bytes([0x80 | 126]) + struct.pack(">H", n) if n < 65536 else bytes([0x80 | 127]) + struct.pack(">Q", n))
        self.s.sendall(head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))

    def call(self, method, **params):
        self.n += 1
        me = self.n
        self._send(json.dumps({"id": me, "method": method, "params": params}).encode())
        while True:
            m = self._recv()
            if m.get("id") == me:
                if "error" in m:
                    raise RuntimeError("%s: %s" % (method, m["error"]))
                return m.get("result", {})
            self.events.append(m)

    def js(self, expr):
        r = self.call("Runtime.evaluate", expression=expr, awaitPromise=True, returnByValue=True)
        if "exceptionDetails" in r:
            raise RuntimeError("page error: %s" % json.dumps(r["exceptionDetails"])[:400])
        return r["result"].get("value")

    def shot(self, path):
        with open(path, "wb") as f:
            f.write(base64.b64decode(self.call("Page.captureScreenshot", format="png")["data"]))

    def tap(self, x, y):
        for kind in ("mousePressed", "mouseReleased"):
            self.call("Input.dispatchMouseEvent", type=kind, x=x, y=y, button="left", clickCount=1)

    def problems(self):
        out = []
        for e in self.events:
            if e.get("method") == "Runtime.exceptionThrown":
                out.append("exception: " + json.dumps(e["params"]["exceptionDetails"])[:300])
            elif e.get("method") == "Runtime.consoleAPICalled" and e["params"]["type"] in ("error", "warning"):
                out.append(e["params"]["type"] + ": " + " ".join(str(a.get("value", a.get("description", ""))) for a in e["params"]["args"])[:300])
            elif e.get("method") == "Log.entryAdded" and e["params"]["entry"]["level"] == "error":
                out.append("log: " + e["params"]["entry"]["text"][:300])
        return out


GAME = "(await import('dr/src/game/autoload.js'))"
STATE = """(async () => { const m = %s; const a = await import('dr/src/gd/audio.js'); const d = m.Refs.dialogue;
  return { cash: m.Game.cash, tutorial_done: m.Game.is_tutorial_done(), sessions: m.Game.sessions,
    dialogue_open: !!(d && d.is_open()), line: d && d._text ? String(d._text.text).slice(0, 48) : '',
    shown: d && d._text ? d._text.visible_characters : null, sound_awake: a.audio_unlocked(),
    storage: Object.keys(localStorage).map(k => k + '=' + localStorage.getItem(k).length),
    origin: location.origin, loading_hidden: document.getElementById('loading').hidden,
    error_hidden: document.getElementById('error').hidden, error_text: document.getElementById('error-text').textContent }; })()""" % GAME


def wait_ready(c, limit=60):
    t0 = time.time()
    while time.time() - t0 < limit:
        r = c.js("(() => { const g = (i) => document.getElementById(i); return g('loading') ? {l: g('loading').hidden, e: g('error').hidden, t: g('error-text').textContent} : null; })()")
        if r is None:      # the page itself has not arrived yet
            time.sleep(0.25)
            continue
        if not r["e"]:
            raise RuntimeError("the page shows its error screen: " + r["t"])
        if r["l"]:
            return time.time() - t0
        time.sleep(0.25)
    raise RuntimeError("still loading after %d s" % limit)


def main():
    page, work = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
    os.makedirs(work, exist_ok=True)
    prof = os.path.join(work, "profile-live")
    subprocess.run(["rm", "-rf", prof])
    chrome = subprocess.Popen([CHROME, "--headless=new", "--user-data-dir=" + prof, "--no-first-run", "--disable-extensions",
                               "--remote-debugging-port=%d" % PORT, "--window-size=540,960", "about:blank"],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    fails = 0

    def check(name, ok, detail=""):
        nonlocal fails
        fails += 0 if ok else 1
        print("%s %s %s" % ("ok  " if ok else "FAIL", name, detail))

    try:
        tabs = None
        for _ in range(60):
            try:
                tabs = json.load(urllib.request.urlopen("http://127.0.0.1:%d/json" % PORT, timeout=2))
                break
            except Exception:
                time.sleep(0.25)
        c = Cdp([t for t in tabs if t["type"] == "page"][0]["webSocketDebuggerUrl"])
        for d in ("Page", "Runtime", "Log"):
            c.call(d + ".enable")
        c.call("Emulation.setDeviceMetricsOverride", width=540, height=960, deviceScaleFactor=1, mobile=False)
        c.call("Page.navigate", url="file://" + page)
        took = wait_ready(c)
        check("starts from disk", True, "(ready in %.1f s)" % took)
        time.sleep(16)
        s = c.js(STATE)
        c.shot(os.path.join(work, "live1_rani.png"))
        check("page address is a file", s["origin"] in ("file://", "null"), s["origin"])
        check("Rani's first line is typed out", s["dialogue_open"] and (s["shown"] or 0) != 0, "%r shown=%s" % (s["line"], s["shown"]))
        first = s["line"]
        c.tap(270, 860)
        time.sleep(1.2)
        c.tap(270, 860)
        time.sleep(3.0)
        s2 = c.js(STATE)
        c.shot(os.path.join(work, "live2_after_taps.png"))
        check("taps move the story on", s2["line"] != first or not s2["dialogue_open"], "%r" % s2["line"])
        check("sound wakes after the first tap", s2["sound_awake"])
        c.js("(async () => { const m = %s; m.Game.add_reward(250, 'onefile_check'); m.Game.save_game(); return true; })()" % GAME)
        time.sleep(1.0)
        s3 = c.js(STATE)
        check("the save is in the browser's storage", any("save" in k for k in s3["storage"]), ", ".join(s3["storage"]))
        cash = s3["cash"]
        c.call("Page.reload")
        time.sleep(1.0)
        wait_ready(c)
        time.sleep(4)
        s4 = c.js(STATE)
        c.shot(os.path.join(work, "live3_reopened.png"))
        check("money is still there after reopening", abs(s4["cash"] - cash) < 1.0 or s4["cash"] > cash, "before %s, after %s" % (cash, s4["cash"]))
        check("it counts as a second visit", s4["sessions"] >= 2, "sessions=%s" % s4["sessions"])
        probs = c.problems()
        check("no errors or warnings on the page", not probs, "" if not probs else "\n       " + "\n       ".join(probs[:12]))
    finally:
        chrome.terminate()
    print("ONEFILE_CHECK fails=%d" % fails)
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
