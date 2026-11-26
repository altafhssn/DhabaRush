#!/usr/bin/env python3
"""Local dev server for the web build: serves web/ with caching off, so a reload
always picks up edited modules.

    python3 tools/web/serve.py [port]        # default 8700, http://127.0.0.1:8700/
"""
import functools
import http.server
import os
import sys

WEB = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "web")


class NoCache(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".mjs": "text/javascript", ".glb": "model/gltf-binary",
                      ".json": "application/json", ".wasm": "application/wasm", ".ttf": "font/ttf",
                      ".svg": "image/svg+xml", ".po": "text/plain; charset=utf-8"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        if args and str(args[1]) not in ("200", "304"):
            super().log_message(fmt, *args)


class Server(http.server.ThreadingHTTPServer):
    # The page imports ~130 modules at once; the default backlog of 5 made the
    # OS reset connections during that burst (seen as ERR_CONNECTION_RESET).
    request_queue_size = 256
    daemon_threads = True


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8700
    handler = functools.partial(NoCache, directory=WEB)
    with Server(("127.0.0.1", port), handler) as srv:
        print("serving %s at http://127.0.0.1:%d/" % (WEB, port), flush=True)
        srv.serve_forever()


if __name__ == "__main__":
    main()
