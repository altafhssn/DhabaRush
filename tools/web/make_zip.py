#!/usr/bin/env python3
"""Packs the web build into a zip ready to upload to a web host.

    python3 tools/web/make_zip.py [out.zip]     # default export/web/DhabaRush-web-<date>.zip

The zip holds index.html at its top level (what itch.io and most hosts want)
plus assets/, lib/ and src/. Tests and docs are left out.
"""
import datetime
import os
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WEB = os.path.join(ROOT, "web")
KEEP = ("index.html", "assets", "lib", "src")
SKIP_NAMES = (".DS_Store",)

README = """Dhaba Rush - web version

To put it online: upload everything in this zip to any web host, keeping the
folders as they are. index.html is the page to open.
  - itch.io: New project > Kind of project: HTML > upload this zip as it is,
    tick "This file will be played in the browser". Portrait, 540 x 960 works.
  - Netlify / Cloudflare Pages / GitHub Pages / your own site: unzip and
    upload the folder.

It does not run by double-clicking index.html: browsers block games that load
their own files from disk. To try it on a computer first, open a terminal in
the unzipped folder and run:   python3 -m http.server 8000
then open http://localhost:8000 in a browser.

Progress is saved in the player's browser.
"""


def main():
    stamp = datetime.date.today().isoformat()
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "export", "web", "DhabaRush-web-%s.zip" % stamp)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    n = 0
    raw = 0
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for top in KEEP:
            p = os.path.join(WEB, top)
            files = [p] if os.path.isfile(p) else sorted(
                os.path.join(d, f) for d, _, fs in os.walk(p) for f in fs)
            for f in files:
                if os.path.basename(f) in SKIP_NAMES:
                    continue
                z.write(f, os.path.relpath(f, WEB))
                n += 1
                raw += os.path.getsize(f)
        z.writestr("README.txt", README)
    print("%s: %d files, %.1f MB unzipped, %.1f MB zip" % (out, n, raw / 1e6, os.path.getsize(out) / 1e6))


if __name__ == "__main__":
    main()
