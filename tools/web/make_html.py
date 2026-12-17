#!/usr/bin/env python3
"""Packs the web build into ONE html file that opens with a double-click.

    python3 tools/web/make_html.py [out.html]   # default export/web/DhabaRush-<date>.html

A browser will not let a page opened from disk load other files, so everything
(the game's code, three.js, models, sounds, pictures, the font) travels inside
the page as one gzip-compressed block. A small starter script at the bottom
unpacks it, hands the code to the browser as in-memory modules and answers the
game's own file requests from memory. The game's source is not changed; only
three things are rewritten in the packed copy of each code file:
  - import paths ('./x.js', 'three')  ->  names the starter's import map knows
  - import.meta.url                   ->  the file's address under PACK_BASE
  - import(<variable>)                ->  the same, through __dr_spec()
The same file also works when uploaded to a web host.
"""
import base64
import datetime
import gzip
import json
import os
import posixpath
import re
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WEB = os.path.join(ROOT, "web")
CODE_DIRS = ("src", "lib")
ASSET_DIRS = ("assets",)
SKIP_NAMES = (".DS_Store",)
PACK_BASE = "https://dhaba-rush.invalid/"   # never reached: the starter answers these from memory
KEY = "dr/"                                  # import-map prefix
BARE = {"three": "lib/three.module.js"}
BARE_PREFIX = {"three/addons/": "lib/addons/"}

IDENTS = r"[\w\s{},*$]*?"
RE_FROM = re.compile(r"""((?:^|;|\n)[ \t]*(?:import|export)\b""" + IDENTS + r"""\bfrom\s*)(['"])([^'"\n]+)\2""")
RE_SIDE = re.compile(r"""((?:^|;|\n)[ \t]*import\s*)(['"])([^'"\n]+)\2""")
RE_DYN = re.compile(r"""(\bimport\(\s*)(['"])([^'"\n]+)\2(\s*\))""")
RE_DYN_VAR = re.compile(r"""\bimport\(\s*([A-Za-z_$][\w$.]*)\s*\)""")
RE_LEFT = re.compile(r"""^[ \t]*(?:import\b[^\n(]*|export\b[^\n]*|\}[ \t]*)\bfrom\s*['"](?!dr/)[^'"\n]+['"]|^[ \t]*import\s*['"](?!dr/)""", re.M)


def walk(top):
    p = os.path.join(WEB, top)
    out = []
    for d, _, fs in os.walk(p):
        for f in fs:
            if f in SKIP_NAMES:
                continue
            out.append(os.path.relpath(os.path.join(d, f), WEB).replace(os.sep, "/"))
    return sorted(out)


def resolve(spec, here, known):
    """Import path as written in `here` -> path under web/, or None."""
    if spec in BARE:
        t = BARE[spec]
    elif spec.startswith("./") or spec.startswith("../"):
        t = posixpath.normpath(posixpath.join(posixpath.dirname(here), spec))
    else:
        t = None
        for pre, to in BARE_PREFIX.items():
            if spec.startswith(pre):
                t = to + spec[len(pre):]
    return t if t in known else None


def rewrite(src, here, known, notes):
    def sub(m):
        t = resolve(m.group(3), here, known)
        if t is None:
            notes.append("%s: left as it is: %s" % (here, m.group(0).strip()[:90]))
            return m.group(0)
        tail = m.group(4) if m.lastindex >= 4 else ""
        return m.group(1) + m.group(2) + KEY + t + m.group(2) + tail
    out = RE_FROM.sub(sub, src)
    out = RE_SIDE.sub(sub, out)
    out = RE_DYN.sub(sub, out)
    out = RE_DYN_VAR.sub(lambda m: "import(globalThis.__dr_spec(%s, %s))" % (m.group(1), json.dumps(here)), out)
    out = out.replace("import.meta.url", json.dumps(PACK_BASE + here))
    for m in RE_LEFT.finditer(out):
        notes.append("%s: NOT REWRITTEN: %s" % (here, m.group(0).strip()[:90]))
    return out + "\n//# sourceURL=" + KEY + here + "\n"


STARTER = r"""
(async () => {
  const BASE = %(base)s, KEY = %(key)s;
  const $ = (id) => document.getElementById(id);
  const tick = () => new Promise((r) => setTimeout(r, 0));
  try {
    if (typeof DecompressionStream !== 'function') throw new Error('This browser is too old for the game. Please update it and try again.');
    $('pct').textContent = 'Unpacking…';
    await tick();
    // base64 -> bytes, a slice at a time so the page stays alive
    const holder = $('dr-pack');
    const b64 = holder.textContent;
    const n = b64.length;
    const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
    const zipped = new Uint8Array(n / 4 * 3 - pad);
    const STEP = 1 << 20;
    for (let i = 0, o = 0; i < n; i += STEP) {
      const s = atob(b64.slice(i, i + STEP));
      for (let j = 0; j < s.length; j++) zipped[o++] = s.charCodeAt(j);
      await tick();
    }
    holder.remove();
    const raw = new Uint8Array(await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    const ilen = new DataView(raw.buffer).getUint32(0, true);
    const index = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + ilen)));
    const data0 = 4 + ilen;
    const files = new Map();
    const imports = {};
    for (const [path, off, len, code] of index) {
      const bytes = raw.subarray(data0 + off, data0 + off + len);
      if (code) imports[KEY + path] = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
      else files.set(path, bytes);
    }
    const MIME = { glb: 'model/gltf-binary', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', png: 'image/png',
      jpg: 'image/jpeg', svg: 'image/svg+xml', json: 'application/json', ttf: 'font/ttf' };
    const mime = (p) => MIME[p.slice(p.lastIndexOf('.') + 1).toLowerCase()] || 'text/plain';
    // address under BASE -> path in the pack, or null for any other address
    const packed = (u) => {
      u = String(u);
      if (!u.startsWith(BASE)) return null;
      try { u = new URL(u).href; } catch { /* keep as written */ }   // folds 'models/../textures/x.png'
      if (!u.startsWith(BASE)) return null;
      let p = u.slice(BASE.length);
      const cut = p.search(/[?#]/);
      if (cut >= 0) p = p.slice(0, cut);
      try { p = decodeURIComponent(p); } catch { /* keep as written */ }
      return p;
    };
    const real_fetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
    window.fetch = (input, init) => {
      const p = packed(typeof input === 'string' ? input : (input && input.url) || input);
      if (p === null) return real_fetch ? real_fetch(input, init) : Promise.reject(new Error('no fetch'));
      const b = files.get(p);
      if (!b) return Promise.resolve(new Response('', { status: 404, statusText: 'Not Found' }));
      return Promise.resolve(new Response(b.slice(), { status: 200, headers: { 'Content-Type': mime(p), 'Content-Length': String(b.length) } }));
    };
    // pictures the game asks for by address (img.src = ...)
    const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      configurable: true, enumerable: d.enumerable, get: d.get,
      set(v) {
        const p = packed(v);
        const b = p === null ? null : files.get(p);
        d.set.call(this, b ? URL.createObjectURL(new Blob([b], { type: mime(p) })) : v);
      },
    });
    // import(<variable>) inside the packed code comes through here
    globalThis.__dr_spec = (spec, from) => {
      spec = String(spec);
      if (!spec.startsWith('.')) return spec;
      const parts = from.split('/').slice(0, -1);
      for (const s of spec.split('/')) { if (s === '..') parts.pop(); else if (s !== '.' && s !== '') parts.push(s); }
      return KEY + parts.join('/');
    };
    const map = document.createElement('script');
    map.type = 'importmap';
    map.textContent = JSON.stringify({ imports });
    document.head.appendChild(map);
    $('pct').textContent = '0%%';
    await import(KEY + 'src/main.js');
  } catch (err) {
    console.error(err);
    dhabaBootFailed(String((err && err.message) || err));
  }
})();
"""


def data_uri(rel, mime):
    with open(os.path.join(WEB, rel), "rb") as f:
        return "data:%s;base64,%s" % (mime, base64.b64encode(f.read()).decode("ascii"))


def swap_once(text, old, new, what):
    if text.count(old) != 1:
        sys.exit("make_html: index.html changed, cannot find exactly one: %s" % what)
    return text.replace(old, new)


def main():
    stamp = datetime.date.today().isoformat()
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "export", "web", "DhabaRush-%s.html" % stamp)
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)

    code = [p for top in CODE_DIRS for p in walk(top) if p.endswith(".js")]
    assets = [p for top in ASSET_DIRS for p in walk(top)]
    known = set(code)
    notes = []
    index = []
    blob = bytearray()
    for p in code:
        with open(os.path.join(WEB, p), encoding="utf-8") as f:
            b = rewrite(f.read(), p, known, notes).encode("utf-8")
        index.append([p, len(blob), len(b), 1])
        blob += b
    for p in assets:
        with open(os.path.join(WEB, p), "rb") as f:
            b = f.read()
        index.append([p, len(blob), len(b), 0])
        blob += b
    head = json.dumps(index, separators=(",", ":")).encode("utf-8")
    raw = struct.pack("<I", len(head)) + head + bytes(blob)
    packed = base64.b64encode(gzip.compress(raw, compresslevel=9, mtime=0)).decode("ascii")

    with open(os.path.join(WEB, "index.html"), encoding="utf-8") as f:
        page = f.read()
    page = swap_once(page, 'href="assets/textures/icon.svg"', 'href="%s"' % data_uri("assets/textures/icon.svg", "image/svg+xml"), "icon link")
    page = swap_once(page, 'url("assets/textures/boot_splash.png")', 'url("%s")' % data_uri("assets/textures/boot_splash.png", "image/png"), "splash picture")
    m = re.search(r'<script type="importmap">.*?</script>\n?', page, re.S)
    if not m:
        sys.exit("make_html: index.html changed, cannot find the import map")
    page = page[:m.start()] + page[m.end():]
    m = re.search(r'<script type="module" src="src/main\.js"[^>]*></script>', page)
    if not m:
        sys.exit("make_html: index.html changed, cannot find the main.js script tag")
    starter = STARTER % {"base": json.dumps(PACK_BASE), "key": json.dumps(KEY)}
    assert "</script" not in starter and "<" not in packed
    page = (page[:m.start()]
            + '<script type="text/plain" id="dr-pack">' + packed + "</script>\n"
            + "<script>" + starter + "</script>"
            + page[m.end():])
    with open(out, "w", encoding="utf-8") as f:
        f.write(page)

    for n in notes:
        print("note: " + n)
    bad = [n for n in notes if "NOT REWRITTEN" in n]
    print("%s: %d code files, %d asset files, %.1f MB unpacked, %.1f MB html" % (
        out, len(code), len(assets), len(raw) / 1e6, os.path.getsize(out) / 1e6))
    if bad:
        sys.exit("make_html: %d import lines were not rewritten (see notes)" % len(bad))


if __name__ == "__main__":
    main()
