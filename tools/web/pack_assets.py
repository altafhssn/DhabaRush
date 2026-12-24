#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Dhaba Rush web asset packer: the Godot project's runtime files -> web/assets/.

Rebuild everything (from any working directory):

    /Applications/Blender.app/Contents/Resources/5.2/python/bin/python3.13 -I tools/web/pack_assets.py

That runs every step. The MP3 copies of the three Ogg beds need Blender's
`aud` module (its bundled FFmpeg + LAME), so for that one step the script
starts Blender in background mode on itself:

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/web/pack_assets.py -- --mp3-only <job.json>

Options (after the script path):
    --validate      only re-check web/assets/models/*.glb against the repo glbs
    --list-models   only print the model resolver's result (what loads, why)
    --no-mp3        keep the MP3s already in web/assets/audio (no Blender run)

Writes (and owns) web/assets/{models,textures,audio,fonts,data}/,
web/assets/manifest.json and web/assets/SIZES.md. Stale files in those
folders are removed. Reads the repo; never writes outside web/assets/.
Needs numpy (Blender's Python 3.13 has it); no other third-party module.

What each glb gets (see web/assets/README.md):
  * KHR_mesh_quantization: POSITION -> normalized SHORT (one uniform scale +
    per-axis offset per mesh, put on a new child node that carries the mesh,
    so the named node keeps its own TRS, pivot and children), NORMAL ->
    normalized BYTE, TEXCOORD_n -> normalized UNSIGNED_SHORT when in [0, 1].
    COLOR_0 and the uint16 indices are copied unchanged. A mesh whose 16-bit
    positions would miss the original by more than 1 mm keeps float positions.
  * KHR_materials_specular removed (extensionsUsed and every material).
  * The palette atlas embedded in most glbs becomes {"uri": "../textures/palette.png"}.
"""
import argparse
import gzip
import hashlib
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import unicodedata
import wave
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "web"
OUT = WEB / "assets"
BLENDER = Path("/Applications/Blender.app/Contents/MacOS/Blender")
BUDGET = 20_000_000          # whole web build, bytes on disk (20 MB, decimal)
CODE_ESTIMATE = 1_500_000    # ported game code (estimate until it exists)
POS_TOL = 0.001              # 1 mm: max world-space error of a dequantised vertex
MP3_RATES = [48, 56, 64, 80, 96, 112, 128]   # kbps tried for the beds (MPEG-2 at 22.05 kHz)
MP3_SNR_SLACK = 1.0          # dB below the 128 kbps encode that still counts as "the same"
OWNED_DIRS = ["models", "textures", "audio", "fonts", "data"]

# Scripts that never run in the web build (test tools, native SDK backends):
# their string literals are not looked at. Same list as the asset inventory.
EXCL_SCRIPTS = {"sdk_test.gd", "ad_backend_admob.gd", "store_backend_play.gd",
                "store_backend_appstore.gd", "analytics_backend_ga.gd", "abi_guard.gd"}

# Literals that equal a glb id but are not model loads (checked by hand: UI
# icon names / offer ids). A real Models.make("<id>") still wins over this.
NOT_MODEL_WORDS = {
    "cash": "currency / offer reason string (ui), not a model",
    "sikka": "UiIcon name (hud.gd:426), not a model",
    "signboard": "offer / UiIcon name (ui), not a model",
    "road": "bottleneck kind / rates key (game.gd, bottleneck_meter.gd), not a model",
}

# ---------------------------------------------------------------- resolver rules
# Every rule names the code that makes the id; values are read live from the
# source, so a changed list or economy entry flows through on the next run.
#
# Calls whose first argument is a model id (a literal or a const of the file).
MODEL_CALL = r"\b(?:Models\.make|model_exists|_place|_spawn_model|_spawn_actor)\(\s*"
# Functions whose `return` literals are model ids (every branch can happen:
# the stage, the layout and the tray size change during play).
RETURN_FUNCS = [("scripts/v3/world/layout3.gd", ["station_model", "stage_world_models", "galla_model",
                                                 "tray_rack_model", "set_models", "table_model"]),
                ("scripts/v3/world/waiter.gd", ["_wanted_tray"])]
# Lists of which every existing id is used (random or per-kind picks).
PICK_CONSTS = [("scripts/v3/world/traffic.gd", ["K_MODELS"]),
               ("scripts/v3/world/layout3.gd", ["PASS_ITEM_MODELS"]),
               ("scripts/v3/world/hotel_node.gd", ["LOOK_MODELS"])]
# Fallback lists: CharacterRig.first_existing() -> only the first existing id loads.
FALLBACK_CONSTS = [("scripts/v3/world/sim.gd", ["TRAVELLER_MODELS", "MORE_TRAVELLERS", "FILL_MODELS",
                                                "BARAAT_MODELS", "SCRIPTED_MODELS"]),
                   ("scripts/v3/world/traffic.gd", ["WALKER_MODELS"]),
                   ("scripts/v3/world/waiter.gd", ["MODELS"]),
                   ("scripts/v3/world/layout3.gd", ["GALLA_STAFF_MODELS"])]
FALLBACK_FUNCS = [("scripts/v3/world/layout3.gd", ["station_staff_models", "galla_staff_models"])]
# construction_site.gd PIECES: [model, position, yaw] per stage.
PIECE_CONSTS = [("scripts/v3/world/construction_site.gd", ["PIECES"])]
# Economy staff names (lower-cased) go in front of the fallback lists.
NAME_PATHS = [("stations", "*", "staff"), ("year", "branch", "staff", "*"), ("waiters", "names"), ("galla", "staff"),
              ("growth", "stages", "*", "waiter_names")]
# Economy keys whose values are model ids (menus of every location, fans).
DATA_MODEL_KEYS = {"item", "prop", "fan"}
# Rani's busts: MODEL_PREFIX + pose, else munshi_<pose> (munshi_bust.gd:507-517).
NARRATOR = ("scripts/v3/tutorial/munshi_bust.gd", "POSES", "MODEL_PREFIX", "munshi_")
LAZY_POSES_KEEP = "idle"     # the only bust pose needed before the first frame

# Files the web build never needs although a path to them appears in code.
OMIT_PATHS = {
    "res://config/monetization.local.cfg": "git-ignored owner file (may hold real keys); never shipped",
    "res://export_presets.cfg": "export settings, read only by test tools",
}


# ================================================================ small helpers
def log(*a):
    print(*a, flush=True)


def rel(p):
    try:
        return str(Path(p).relative_to(ROOT))
    except ValueError:
        return str(p)


def gz_len(data):
    return len(gzip.compress(data, compresslevel=9, mtime=0))


def md5(data):
    return hashlib.md5(data).hexdigest()


def write_bytes(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and path.read_bytes() == data:
        return
    path.write_bytes(data)


# ================================================================ GDScript scanning
_ESC = {"n": "\n", "t": "\t", "r": "\r", "a": "\a", "b": "\b", "f": "\f", "v": "\v",
        "\\": "\\", "\"": "\"", "'": "'", "\n": ""}


def gd_unescape(s):
    out, i = [], 0
    while i < len(s):
        c = s[i]
        if c == "\\" and i + 1 < len(s):
            e = s[i + 1]
            if e == "u" and re.fullmatch(r"[0-9a-fA-F]{4}", s[i + 2:i + 6] or ""):
                out.append(chr(int(s[i + 2:i + 6], 16)))
                i += 6
                continue
            if e == "U" and re.fullmatch(r"[0-9a-fA-F]{6}", s[i + 2:i + 8] or ""):
                out.append(chr(int(s[i + 2:i + 8], 16)))
                i += 8
                continue
            out.append(_ESC.get(e, "\\" + e))
            i += 2
            continue
        out.append(c)
        i += 1
    return "".join(out)


def gd_string_at(text, i):
    """String literal starting at text[i] (optional r prefix). -> (value, end) or None."""
    raw = False
    k = i
    if text[k] == "r" and k + 1 < len(text) and text[k + 1] in "\"'":
        raw = True
        k += 1
    if k >= len(text) or text[k] not in "\"'":
        return None
    q = text[k:k + 3] if text[k:k + 3] in ('"""', "'''") else text[k]
    j = k + len(q)
    buf = []
    while j < len(text):
        if text[j] == "\\" and j + 1 < len(text):
            buf.append(text[j:j + 2])
            j += 2
            continue
        if text.startswith(q, j):
            body = "".join(buf)
            return (body if raw else gd_unescape(body)), j + len(q)
        if len(q) == 1 and text[j] == "\n":
            break
        buf.append(text[j])
        j += 1
    return "".join(buf), j


def gd_scan(text):
    """(code with comments blanked, [(string value, line)]). Strings stay in the code."""
    out, strings = [], []
    i, n, line = 0, len(text), 1
    while i < n:
        c = text[i]
        if c == "#":
            j = text.find("\n", i)
            j = n if j < 0 else j
            out.append(" " * (j - i))
            i = j
            continue
        is_str = c in "\"'" or (c == "r" and i + 1 < n and text[i + 1] in "\"'"
                                and (i == 0 or not (text[i - 1].isalnum() or text[i - 1] == "_")))
        if is_str:
            val, j = gd_string_at(text, i)
            strings.append((val, line))
            seg = text[i:j]
            out.append(seg)
            line += seg.count("\n")
            i = j
            continue
        if c == "\n":
            line += 1
        out.append(c)
        i += 1
    return "".join(out), strings


class Atom(str):
    """A non-literal expression inside a parsed GDScript value (Vector3(...), PI * 0.5 ...)."""


def gd_parse_value(s, i):
    def ws(i):
        while i < len(s) and s[i] in " \t\r\n\\":
            i += 1
        return i
    i = ws(i)
    if i >= len(s):
        return None, i
    c = s[i]
    if c == "[":
        items, i = [], i + 1
        while True:
            i = ws(i)
            if i >= len(s) or s[i] == "]":
                return items, i + 1
            v, i = gd_parse_value(s, i)
            items.append(v)
            i = ws(i)
            if i < len(s) and s[i] == ",":
                i += 1
    if c == "{":
        d, i = {}, i + 1
        while True:
            i = ws(i)
            if i >= len(s) or s[i] == "}":
                return d, i + 1
            k, i = gd_parse_value(s, i)
            i = ws(i)
            if i < len(s) and s[i] in ":=":
                i += 1
            v, i = gd_parse_value(s, i)
            d[k] = v
            i = ws(i)
            if i < len(s) and s[i] == ",":
                i += 1
    if c in "&^" and i + 1 < len(s) and s[i + 1] in "\"'":
        i += 1
        c = s[i]
    if c in "\"'" or (c == "r" and i + 1 < len(s) and s[i + 1] in "\"'"):
        v, j = gd_string_at(s, i)
        return v, j
    # atom: up to a top-level , ] } : or end of line
    depth, j = 0, i
    while j < len(s):
        ch = s[j]
        if ch in "([{":
            depth += 1
        elif ch in ")]}":
            if depth == 0:
                break
            depth -= 1
        elif ch in ",:" and depth == 0:
            break
        elif ch == "\n" and depth == 0:
            break
        elif ch in "\"'":
            _, j = gd_string_at(s, j)
            continue
        j += 1
    return Atom(s[i:j].strip()), j


def gd_const(code, name):
    m = re.search(r"^[ \t]*(?:static\s+)?const\s+" + re.escape(name) + r"\b[^=\n]*?=", code, re.M)
    if not m:
        return None
    return gd_parse_value(code, m.end())[0]


def gd_consts_bool(code):
    return {m.group(1): m.group(2) == "true"
            for m in re.finditer(r"^[ \t]*const\s+(\w+)\s*(?::\s*bool\s*)?:?=\s*(true|false)\b", code, re.M)}


def gd_func_body(code, name):
    m = re.search(r"^(?:static\s+)?func\s+" + re.escape(name) + r"\s*\(", code, re.M)
    if not m:
        return None
    end = re.compile(r"^\S", re.M).search(code, code.find("\n", m.start()) + 1)
    return code[m.start(): end.start() if end else len(code)]


def string_lists(value):
    """Innermost lists of plain strings inside a parsed value (or a code body)."""
    out = []
    if isinstance(value, str) and not isinstance(value, Atom):
        # a code body: parse every [ ... ] that holds only string literals
        for m in re.finditer(r"\[([^\[\]]*)\]", value):
            v, _ = gd_parse_value(value, m.start())
            if isinstance(v, list) and v and all(isinstance(x, str) and not isinstance(x, Atom) for x in v):
                out.append(v)
        return out
    if isinstance(value, list):
        if value and all(isinstance(x, str) and not isinstance(x, Atom) for x in value):
            return [value]
        for x in value:
            out += string_lists(x)
    elif isinstance(value, dict):
        for x in value.values():
            out += string_lists(x)
    return out


# ================================================================ project sources
class Project:
    def __init__(self):
        self.scripts = {}      # rel path -> (code, strings)
        for p in sorted((ROOT / "scripts").rglob("*.gd")):
            if p.name in EXCL_SCRIPTS:
                continue
            self.scripts[rel(p)] = gd_scan(p.read_text(encoding="utf-8"))
        self.eco_path = "data/economy_v3.json"
        self.eco = json.loads((ROOT / self.eco_path).read_text(encoding="utf-8"))
        self.glbs = {p.name[:-4] for p in (ROOT / "assets/models").iterdir() if p.name.endswith(".glb")}

    def code(self, relpath):
        return self.scripts[relpath][0]


def json_walk(o, path=()):
    if isinstance(o, dict):
        for k, v in o.items():
            yield from json_walk(v, path + (k,))
    elif isinstance(o, list):
        for i, v in enumerate(o):
            yield from json_walk(v, path + (i,))
    else:
        yield path, o


def json_glob(o, pattern):
    if not pattern:
        yield o
        return
    head, rest = pattern[0], pattern[1:]
    if head == "*":
        vals = o.values() if isinstance(o, dict) else (o if isinstance(o, list) else [])
        for v in vals:
            yield from json_glob(v, rest)
    elif isinstance(o, dict) and head in o:
        yield from json_glob(o[head], rest)


# ================================================================ model resolver
class ModelSet:
    def __init__(self, existing):
        self.exists = existing
        self.loaded = {}          # id -> first reason
        self.fallback_only = {}   # existing id that only ever stands behind another existing id
        self.missing = {}         # id the game asks for without a glb -> (what happens, reason)
        self.ignored = {}

    def use(self, mid, why, missing_kind="placeholder box"):
        if not mid:
            return
        if mid in self.exists:
            self.loaded.setdefault(mid, why)
        else:
            self.missing.setdefault(mid, (missing_kind, why))

    def chain(self, ids, why):
        first = next((x for x in ids if x in self.exists), None)
        for x in ids:
            if x == first:
                self.use(x, why)
                break
            self.missing.setdefault(x, ("falls through to the next id", why))
        if first is None:
            self.missing.setdefault(ids[0], ("placeholder box", why))
            return
        for x in ids[ids.index(first) + 1:]:
            if x in self.exists:
                self.fallback_only.setdefault(x, "behind %s (%s)" % (first, why))

    def finish(self):
        for k in list(self.fallback_only):
            if k in self.loaded:
                del self.fallback_only[k]
        for k in list(self.ignored):
            if k in self.loaded:
                del self.ignored[k]


def guarded_off(code, pos, false_flags):
    """True when the code at `pos` only runs under `if <FALSE_CONST> ...`."""
    lines = code[:pos].split("\n")
    cur = lines[-1]
    indent = len(cur) - len(cur.lstrip())
    conds = [cur]
    for ln in reversed(lines[:-1]):
        if not ln.strip():
            continue
        ind = len(ln) - len(ln.lstrip())
        if ind < indent:
            if re.match(r"\s*(if|elif)\b", ln):
                conds.append(ln)
            indent = ind
            if ind == 0:
                break
    for c in conds:
        for f in false_flags:
            if re.search(r"(?<!not )\b" + re.escape(f) + r"\b", c):
                return f
    return None


def resolve_models(pj):
    ms = ModelSet(pj.glbs)
    # 1. literal / const arguments of the model-making calls, in every script
    for path, (code, _) in pj.scripts.items():
        consts = {m.group(1): gd_string_at(code, m.end())[0]
                  for m in re.finditer(r"^[ \t]*const\s+(\w+)\s*(?::\s*String\s*)?:?=\s*(?=\")", code, re.M)}
        false_flags = [k for k, v in gd_consts_bool(code).items() if not v]
        for m in re.finditer(MODEL_CALL, code):
            j = m.end()
            line = code.count("\n", 0, m.start()) + 1
            why = "%s:%d" % (path[len("scripts/"):], line)
            if code[j] in "\"'":
                val, k = gd_string_at(code, j)
                if re.match(r"\s*[,)]", code[k:]):     # a lone literal argument
                    ms.use(val, why)
                continue
            cm = re.match(r"([A-Z][A-Z0-9_]*)\b", code[j:])
            if cm and cm.group(1) in consts:
                mid = consts[cm.group(1)]
                flag = guarded_off(code, m.start(), false_flags)
                if flag:
                    if mid in pj.glbs:
                        ms.ignored.setdefault(mid, "%s: only under %s := false" % (why, flag))
                else:
                    ms.use(mid, why)
    # 2. functions whose return literals are model ids
    for path, names in RETURN_FUNCS:
        code = pj.code(path)
        for fn in names:
            body = gd_func_body(code, fn)
            if body is None:
                log("  WARNING: %s has no func %s (resolver rule is stale)" % (path, fn))
                continue
            why = "%s %s()" % (Path(path).name, fn)
            for ln in body.split("\n"):
                if not ln.strip().startswith("return"):
                    continue
                # literals compared in a condition ("cart" in `stage_id() == "cart"`) are not models
                ln = re.sub(r"[=!]=\s*\"[^\"]*\"|\"[^\"]*\"\s*[=!]=", "", ln)
                _, strs = gd_scan(ln)
                suffix = re.search(r"return\s+(\w+)\s*\+\s*\"(\w+)\"", ln)
                if suffix:
                    arms = set(re.findall(r"^\s*\"(\w+)\"\s*:", body, re.M))
                    for st in pj.eco.get("stations", {}):
                        if st not in arms:
                            ms.use(st + suffix.group(2), why + " (economy station %s)" % st)
                    continue
                for v, _ in strs:
                    ms.use(v, why)
    # 3. pick lists: every existing id loads
    for path, names in PICK_CONSTS:
        code = pj.code(path)
        for nm in names:
            val = gd_const(code, nm)
            why = "%s %s" % (Path(path).name, nm)
            if val is None:
                log("  WARNING: %s has no const %s (resolver rule is stale)" % (path, nm))
                continue
            groups = string_lists(val) if isinstance(val, list) else [[v] for v in (val.values() if isinstance(val, dict) else [])
                                                                       if isinstance(v, str)]
            for g in groups:
                hit = [x for x in g if x in pj.glbs]
                for x in hit:
                    ms.use(x, why)
                if not hit:
                    ms.missing.setdefault(g[0], ("placeholder box", why))
    # 4. economy names first, then the fallback lists
    for pat in NAME_PATHS:
        for names in json_glob(pj.eco, pat):
            for nm in names if isinstance(names, list) else []:
                ms.use(str(nm).lower(), "economy name %s (%s)" % (nm, ".".join(pat)), "falls through to the code's list")
    for path, names in FALLBACK_CONSTS:
        code = pj.code(path)
        for nm in names:
            val = gd_const(code, nm)
            if val is None:
                log("  WARNING: %s has no const %s (resolver rule is stale)" % (path, nm))
                continue
            for g in string_lists(val):
                ms.chain(g, "%s %s" % (Path(path).name, nm))
    for path, names in FALLBACK_FUNCS:
        code = pj.code(path)
        for fn in names:
            body = gd_func_body(code, fn)
            if body is None:
                log("  WARNING: %s has no func %s (resolver rule is stale)" % (path, fn))
                continue
            for g in string_lists(body):
                ms.chain(g, "%s %s()" % (Path(path).name, fn))
    # 5. construction pieces
    for path, names in PIECE_CONSTS:
        code = pj.code(path)
        for nm in names:
            val = gd_const(code, nm)
            for stage in (val or {}).values():
                for piece in stage or []:
                    if isinstance(piece, list) and piece and isinstance(piece[0], str):
                        ms.use(piece[0], "%s %s" % (Path(path).name, nm), "skipped (nothing built)")
    # 6. economy data: dish items, unlock props (and their built-in default name), fans
    for p, v in json_walk(pj.eco):
        if isinstance(v, str) and p and p[-1] in DATA_MODEL_KEYS and (v in pj.glbs or "menu" in p):
            ms.use(v, "%s %s" % (pj.eco_path, ".".join(str(x) for x in p)))
    for path, menu in _menus(pj.eco):
        st = path[-2]
        for k, dish in enumerate(menu):
            if k >= 1 and isinstance(dish, dict) and not dish.get("prop"):
                ms.use("prop_%s_%d" % (st, k + 1), "%s %s.menu[%d] has no prop (station_node.gd prop_%%s_%%d)"
                       % (pj.eco_path, ".".join(str(x) for x in path[:-1]), k))
    # 7. narrator busts
    path, poses_c, prefix_c, old = NARRATOR
    code = pj.code(path)
    poses, prefix = gd_const(code, poses_c) or [], gd_const(code, prefix_c) or "rani_"
    for pose in poses:
        ms.chain([prefix + pose, old + pose], "%s %s" % (Path(path).name, poses_c))
    # 8. scenes
    for p in sorted((ROOT / "scenes").glob("*.tscn")):
        for m in re.finditer(r'path="res://assets/models/(\w+)\.glb"', p.read_text(encoding="utf-8")):
            ms.use(m.group(1), rel(p))
    # 9. cross-check: every glb id written anywhere in the code or the economy
    ms.finish()
    seen = {}
    for path, (_, strings) in pj.scripts.items():
        for v, line in strings:
            if v in pj.glbs:
                seen.setdefault(v, "%s:%d" % (path[len("scripts/"):], line))
    for p, v in json_walk(pj.eco):
        if isinstance(v, str) and v in pj.glbs:
            seen.setdefault(v, pj.eco_path)
    unclassified = {}
    for v, where in sorted(seen.items()):
        if v in ms.loaded or v in ms.fallback_only or v in ms.ignored:
            continue
        if v in NOT_MODEL_WORDS:
            ms.ignored[v] = "%s (%s)" % (NOT_MODEL_WORDS[v], where)
            continue
        unclassified[v] = where
        ms.use(v, "UNCLASSIFIED literal at %s: kept to be safe" % where)
    ms.finish()
    ms.unclassified = unclassified
    return ms


def _menus(eco, path=()):
    """(path to a station's 'menu', the menu list) for the base and every location."""
    if isinstance(eco, dict):
        for k, v in eco.items():
            if k == "menu" and isinstance(v, list) and len(path) >= 2 and path[-2] == "stations":
                yield path + (k,), v
            else:
                yield from _menus(v, path + (k,))


def print_model_report(ms, pj, verbose=False):
    log("models: %d of %d glbs load" % (len(ms.loaded), len(pj.glbs)))
    if verbose:
        for k in sorted(ms.loaded):
            log("  load   %-22s %s" % (k, ms.loaded[k]))
        for k in sorted(ms.fallback_only):
            log("  never  %-22s %s" % (k, ms.fallback_only[k]))
        for k in sorted(ms.ignored):
            log("  never  %-22s %s" % (k, ms.ignored[k]))
    if ms.unclassified:
        log("  WARNING unclassified glb ids (kept; add a resolver rule): %s" % ", ".join(sorted(ms.unclassified)))
    if ms.missing:
        log("  ids the game asks for that have no glb (%d):" % len(ms.missing))
        for k in sorted(ms.missing):
            kind, why = ms.missing[k]
            log("    %-20s -> %s  [%s]" % (k, kind, why))
    unused = sorted(pj.glbs - set(ms.loaded))
    log("  not packed (%d): %s" % (len(unused), " ".join(unused)))


# ================================================================ glb read/write
CT = {5120: ("i1", 1), 5121: ("u1", 1), 5122: ("i2", 2), 5123: ("u2", 2), 5125: ("u4", 4), 5126: ("f4", 4)}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4, "MAT3": 9, "MAT4": 16}
NORM_DIV = {5120: 127.0, 5121: 255.0, 5122: 32767.0, 5123: 65535.0}


def glb_read(data):
    magic, ver, length = struct.unpack("<4sII", data[:12])
    if magic != b"glTF" or ver != 2 or length != len(data):
        raise ValueError("bad glb header (magic %r version %d length %d/%d)" % (magic, ver, length, len(data)))
    off, js, binb = 12, None, b""
    while off < len(data):
        cl, ct = struct.unpack("<II", data[off:off + 8])
        chunk = data[off + 8: off + 8 + cl]
        if len(chunk) != cl:
            raise ValueError("truncated chunk")
        if ct == 0x4E4F534A:
            js = json.loads(chunk.decode("utf-8"))
        elif ct == 0x004E4942:
            binb = chunk
        off += 8 + cl
    if js is None:
        raise ValueError("no JSON chunk")
    return js, binb


def glb_write(js, binb):
    j = json.dumps(js, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    j += b" " * (-len(j) % 4)
    b = bytes(binb) + b"\0" * (-len(binb) % 4)
    total = 12 + 8 + len(j) + (8 + len(b) if b else 0)
    out = struct.pack("<4sII", b"glTF", 2, total) + struct.pack("<II", len(j), 0x4E4F534A) + j
    if b:
        out += struct.pack("<II", len(b), 0x004E4942) + b
    return out


def accessor_array(js, binb, i, check=None):
    """Accessor i as an (count, n) numpy array of its stored values (no normalisation)."""
    import numpy as np
    a = js["accessors"][i]
    bv = js["bufferViews"][a["bufferView"]]
    dt, cs = CT[a["componentType"]]
    nc = NC[a["type"]]
    es = cs * nc
    stride = bv.get("byteStride", es)
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    cnt = a["count"]
    if check is not None:
        need = a.get("byteOffset", 0) + (stride * (cnt - 1) + es if cnt else 0)
        if need > bv["byteLength"]:
            check.append("accessor %d overruns bufferView %d (%d > %d)" % (i, a["bufferView"], need, bv["byteLength"]))
        if bv.get("byteOffset", 0) + bv["byteLength"] > len(binb):
            check.append("bufferView %d overruns the BIN chunk" % a["bufferView"])
        if off % cs:
            check.append("accessor %d misaligned (offset %d, component %d)" % (i, off, cs))
        if "byteStride" in bv and (bv["byteStride"] % 4 or bv["byteStride"] < es):
            check.append("bufferView %d bad byteStride %d" % (a["bufferView"], bv["byteStride"]))
        if check:
            return None
    arr = np.ndarray(shape=(cnt, nc), dtype=np.dtype("<" + dt), buffer=binb, offset=off, strides=(stride, cs))
    return arr.copy()


def accessor_float(js, binb, i, check=None):
    import numpy as np
    a = js["accessors"][i]
    arr = accessor_array(js, binb, i, check)
    if arr is None:
        return None
    arr = arr.astype(np.float64)
    if a.get("normalized"):
        arr = arr / NORM_DIV[a["componentType"]]
        if a["componentType"] in (5120, 5122):
            arr = np.maximum(arr, -1.0)
    return arr


def node_world(js):
    import numpy as np
    nodes = js.get("nodes", [])
    parent = {}
    for i, n in enumerate(nodes):
        for c in n.get("children", []):
            parent[c] = i

    def local(n):
        if "matrix" in n:
            return np.array(n["matrix"], dtype=np.float64).reshape(4, 4).T
        t = n.get("translation", [0, 0, 0])
        x, y, z, w = n.get("rotation", [0, 0, 0, 1])
        s = n.get("scale", [1, 1, 1])
        r = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        m = np.eye(4)
        m[:3, :3] = r * np.array(s)[None, :]
        m[:3, 3] = t
        return m
    cache = {}

    def world(i):
        if i not in cache:
            m = local(nodes[i])
            cache[i] = world(parent[i]) @ m if i in parent else m
        return cache[i]
    return [world(i) for i in range(len(nodes))]


# ================================================================ glb transform
def f32(x):
    return struct.unpack("<f", struct.pack("<f", float(x)))[0]


def pack_glb(src_bytes, palette_png):
    """-> (new glb bytes, info dict)."""
    import numpy as np
    js, binb = glb_read(src_bytes)
    acc, views = js.get("accessors", []), js.get("bufferViews", [])
    new_bin = bytearray()
    new_views, new_acc = [], []
    info = {"float_meshes": [], "palette": False, "wrappers": 0, "quantized": False}

    def add_view(data, stride=None, target=None):
        new_bin.extend(b"\0" * (-len(new_bin) % 4))
        v = {"buffer": 0, "byteOffset": len(new_bin), "byteLength": len(data)}
        if stride:
            v["byteStride"] = stride
        if target:
            v["target"] = target
        new_bin.extend(data)
        new_views.append(v)
        return len(new_views) - 1

    def add_acc(view, ctype, count, typ, normalized=False, mn=None, mx=None):
        a = {"bufferView": view, "componentType": ctype, "count": int(count), "type": typ}
        if normalized:
            a["normalized"] = True
        if mn is not None:
            a["min"], a["max"] = mn, mx
        new_acc.append(a)
        return len(new_acc) - 1

    def copy_acc(i, target):
        a = acc[i]
        arr = accessor_array(js, binb, i)
        data = arr.tobytes()
        es = CT[a["componentType"]][1] * NC[a["type"]]
        stride = None
        if target == 34962 and es % 4:      # vertex attributes stay 4-byte aligned
            pad = np.zeros((arr.shape[0], (es + 3) // 4 * 4 // CT[a["componentType"]][1]), dtype=arr.dtype)
            pad[:, :arr.shape[1]] = arr
            data, stride = pad.tobytes(), pad.shape[1] * CT[a["componentType"]][1]
        out = add_acc(add_view(data, stride, target), a["componentType"], a["count"], a["type"],
                      a.get("normalized", False), a.get("min"), a.get("max"))
        return out

    # mesh -> nodes that use it, and each node's world matrix (for the 1 mm test)
    worlds = node_world(js)
    mesh_nodes = {}
    for ni, n in enumerate(js.get("nodes", [])):
        if "mesh" in n:
            mesh_nodes.setdefault(n["mesh"], []).append(ni)

    memo = {}
    dequant = {}   # mesh index -> (offset xyz, scale)
    for mi, mesh in enumerate(js.get("meshes", [])):
        prims = mesh["primitives"]
        P = [accessor_float(js, binb, p["attributes"]["POSITION"]) for p in prims]
        allp = np.concatenate(P)
        mn, mx = allp.min(0), allp.max(0)
        center = [f32(c) for c in (mn + mx) / 2.0]
        half = f32(max(float((mx - mn).max()) / 2.0, 1e-6) * (1 + 1e-6))
        c_arr = np.array(center)
        qP = [np.clip(np.round((p - c_arr) / half * 32767.0), -32767, 32767).astype(np.int16) for p in P]
        # worst world-space error over every node that shows this mesh
        err = 0.0
        for ni in mesh_nodes.get(mi, []):
            lin = worlds[ni][:3, :3]
            for p, q in zip(P, qP):
                d = (np.maximum(q / 32767.0, -1.0) * half + c_arr) - p
                err = max(err, float(np.sqrt(((d @ lin.T) ** 2).sum(1)).max()) if len(d) else 0.0)
        quant_pos = err <= POS_TOL * 0.999
        if quant_pos:
            dequant[mi] = (center, half)
        else:
            info["float_meshes"].append("%s (%.2f mm)" % (mesh.get("name", mi), err * 1000))
        for p, q, prim in zip(P, qP, prims):
            attrs = prim["attributes"]
            new_attrs = {}
            for sem, ai in attrs.items():
                key = (ai, sem, mi if sem == "POSITION" else None)
                if key in memo:
                    new_attrs[sem] = memo[key]
                    continue
                a = acc[ai]
                if sem == "POSITION" and quant_pos:
                    buf = np.zeros((len(q), 4), dtype=np.int16)
                    buf[:, :3] = q
                    out = add_acc(add_view(buf.tobytes(), 8, 34962), 5122, len(q), "VEC3", True,
                                  [int(x) for x in q.min(0)], [int(x) for x in q.max(0)])
                    info["quantized"] = True
                elif sem == "NORMAL" and a["componentType"] == 5126:
                    n = accessor_float(js, binb, ai)
                    ln = np.linalg.norm(n, axis=1, keepdims=True)
                    n = np.where(ln > 1e-12, n / np.maximum(ln, 1e-12), 0.0)
                    buf = np.zeros((len(n), 4), dtype=np.int8)
                    buf[:, :3] = np.clip(np.round(n * 127.0), -127, 127).astype(np.int8)
                    out = add_acc(add_view(buf.tobytes(), 4, 34962), 5120, len(n), "VEC3", True)
                    info["quantized"] = True
                elif sem.startswith("TEXCOORD_") and a["componentType"] == 5126:
                    u = accessor_float(js, binb, ai)
                    if len(u) and u.min() >= 0.0 and u.max() <= 1.0:
                        qu = np.round(u * 65535.0).astype(np.uint16)
                        out = add_acc(add_view(qu.tobytes(), None, 34962), 5123, len(u), "VEC2", True)
                        info["quantized"] = True
                    else:
                        out = copy_acc(ai, 34962)
                else:
                    out = copy_acc(ai, 34962)
                memo[key] = new_attrs[sem] = out
            prim["attributes"] = new_attrs
            if "indices" in prim:
                key = (prim["indices"], "INDICES", None)
                if key not in memo:
                    memo[key] = copy_acc(prim["indices"], 34963)
                prim["indices"] = memo[key]
            if prim.get("targets"):
                raise ValueError("morph targets are not handled")

    # images: the shared palette goes external, others are copied
    for im in js.get("images", []):
        if "bufferView" in im:
            bv = views[im["bufferView"]]
            data = binb[bv.get("byteOffset", 0): bv.get("byteOffset", 0) + bv["byteLength"]]
            if data == palette_png:
                for k in ("bufferView",):
                    im.pop(k)
                im["uri"] = "../textures/palette.png"
                im["mimeType"] = "image/png"
                info["palette"] = True
            else:
                im["bufferView"] = add_view(data)
                info.setdefault("embedded_images", []).append((im.get("name"), len(data), md5(data)))

    # mesh nodes: the mesh moves to a child node that holds the dequantisation
    nodes = js.get("nodes", [])
    n_orig = len(nodes)
    for ni in range(n_orig):
        n = nodes[ni]
        if "mesh" not in n or n["mesh"] not in dequant:
            continue
        center, half = dequant[n["mesh"]]
        w = {"name": (n.get("name") or "node%d" % ni) + "__mesh", "mesh": n.pop("mesh"),
             "translation": center, "scale": [half, half, half], "extras": {"dequant": True}}
        nodes.append(w)
        n.setdefault("children", []).append(len(nodes) - 1)
        info["wrappers"] += 1

    # materials: drop KHR_materials_specular
    for m in js.get("materials", []):
        ext = m.get("extensions", {})
        ext.pop("KHR_materials_specular", None)
        if not ext:
            m.pop("extensions", None)
    used = [e for e in js.get("extensionsUsed", []) if e != "KHR_materials_specular"]
    req = [e for e in js.get("extensionsRequired", []) if e != "KHR_materials_specular"]
    if info["quantized"]:
        used.append("KHR_mesh_quantization")
        req.append("KHR_mesh_quantization")
    js["extensionsUsed"] = used
    if req:
        js["extensionsRequired"] = req
    else:
        js.pop("extensionsRequired", None)
    if not used:
        js.pop("extensionsUsed", None)
    js["accessors"], js["bufferViews"] = new_acc, new_views
    new_bin.extend(b"\0" * (-len(new_bin) % 4))
    js["buffers"] = [{"byteLength": len(new_bin)}]
    return glb_write(js, new_bin), info


# ================================================================ glb validator
def validate_glb(src_bytes, out_bytes, out_path, palette_png):
    """Independent re-read of a packed glb against its source. -> (errors, stats)."""
    import numpy as np
    errs = []
    stats = {"pos": 0.0, "normal_deg": 0.0, "uv": 0.0}
    try:
        o_js, o_bin = glb_read(src_bytes)
        n_js, n_bin = glb_read(out_bytes)
    except Exception as e:      # JSON chunk must parse
        return ["parse: %s" % e], stats
    used, req = n_js.get("extensionsUsed", []), n_js.get("extensionsRequired", [])
    if any(n_js["accessors"][i]["componentType"] != 5126 for m in n_js["meshes"] for p in m["primitives"]
           for s, i in p["attributes"].items() if s in ("POSITION", "NORMAL") or s.startswith("TEXCOORD")):
        if "KHR_mesh_quantization" not in req or "KHR_mesh_quantization" not in used:
            errs.append("KHR_mesh_quantization missing from extensionsRequired/Used")
    if not set(req) <= set(used):
        errs.append("extensionsRequired not a subset of extensionsUsed")
    if "KHR_materials_specular" in json.dumps(n_js):
        errs.append("KHR_materials_specular still present")
    if n_js["buffers"][0]["byteLength"] > len(n_bin):
        errs.append("buffer byteLength %d > BIN chunk %d" % (n_js["buffers"][0]["byteLength"], len(n_bin)))
    chk = []
    for i in range(len(n_js.get("accessors", []))):
        accessor_array(n_js, n_bin, i, chk)
    if chk:
        return errs + chk, stats
    # node structure: same names, TRS and children (plus appended mesh wrappers)
    on, nn = o_js["nodes"], n_js["nodes"]
    holder = {}   # orig node index -> node index that now carries its mesh
    for i, a in enumerate(on):
        b = nn[i]
        for k in ("name", "translation", "rotation", "scale", "matrix", "camera", "skin"):
            if a.get(k) != b.get(k):
                errs.append("node %d (%s): %s changed" % (i, a.get("name"), k))
        ac, bc = a.get("children", []), b.get("children", [])
        if bc[:len(ac)] != ac:
            errs.append("node %d (%s): children reordered" % (i, a.get("name")))
        extra = bc[len(ac):]
        for c in extra:
            if not nn[c].get("extras", {}).get("dequant"):
                errs.append("node %d: unexpected new child %d" % (i, c))
        if "mesh" in a:
            if b.get("mesh") == a["mesh"]:
                holder[i] = i
            else:
                hits = [c for c in extra if nn[c].get("mesh") == a["mesh"]]
                if len(hits) != 1 or "mesh" in b:
                    errs.append("node %d (%s): mesh not found on the node or one wrapper" % (i, a.get("name")))
                else:
                    holder[i] = hits[0]
    if [s.get("nodes") for s in o_js.get("scenes", [])] != [s.get("nodes") for s in n_js.get("scenes", [])]:
        errs.append("scene root nodes changed")
    if len(o_js["meshes"]) != len(n_js["meshes"]) or len(o_js.get("materials", [])) != len(n_js.get("materials", [])):
        errs.append("mesh or material count changed")
    ow, nw = node_world(o_js), node_world(n_js)
    for i, hi in holder.items():
        mi = on[i]["mesh"]
        for op, np_ in zip(o_js["meshes"][mi]["primitives"], n_js["meshes"][mi]["primitives"]):
            if set(op["attributes"]) != set(np_["attributes"]):
                errs.append("mesh %d: attribute set changed" % mi)
                continue
            if op.get("material") != np_.get("material") or op.get("mode", 4) != np_.get("mode", 4):
                errs.append("mesh %d: material or mode changed" % mi)
            P0 = accessor_float(o_js, o_bin, op["attributes"]["POSITION"])
            P1 = accessor_float(n_js, n_bin, np_["attributes"]["POSITION"])
            a = n_js["accessors"][np_["attributes"]["POSITION"]]
            q = accessor_array(n_js, n_bin, np_["attributes"]["POSITION"])
            if a["componentType"] != 5126 and (a.get("min") != [int(x) for x in q.min(0)]
                                               or a.get("max") != [int(x) for x in q.max(0)]):
                errs.append("mesh %d: POSITION min/max wrong" % mi)
            W0 = (np.c_[P0, np.ones(len(P0))] @ ow[i].T)[:, :3]
            W1 = (np.c_[P1, np.ones(len(P1))] @ nw[hi].T)[:, :3]
            stats["pos"] = max(stats["pos"], float(np.sqrt(((W0 - W1) ** 2).sum(1)).max()) if len(P0) else 0.0)
            for sem in op["attributes"]:
                if sem == "POSITION":
                    continue
                A0 = accessor_float(o_js, o_bin, op["attributes"][sem])
                A1 = accessor_float(n_js, n_bin, np_["attributes"][sem])
                if A0.shape != A1.shape:
                    errs.append("mesh %d %s: shape changed" % (mi, sem))
                elif sem == "NORMAL":
                    l0 = np.linalg.norm(A0, axis=1)
                    l1 = np.linalg.norm(A1, axis=1)
                    ok = (l0 > 1e-9) & (l1 > 1e-9)
                    cosv = (A0[ok] * A1[ok]).sum(1) / (l0[ok] * l1[ok])
                    if ok.any():
                        stats["normal_deg"] = max(stats["normal_deg"],
                                                  float(np.degrees(np.arccos(np.clip(cosv.min(), -1, 1)))))
                elif sem.startswith("TEXCOORD"):
                    stats["uv"] = max(stats["uv"], float(np.abs(A0 - A1).max()) if len(A0) else 0.0)
                elif not np.array_equal(A0, A1):
                    errs.append("mesh %d %s: values changed" % (mi, sem))
            if "indices" in op:
                I0 = accessor_array(o_js, o_bin, op["indices"])
                I1 = accessor_array(n_js, n_bin, np_["indices"])
                if not np.array_equal(I0, I1):
                    errs.append("mesh %d: indices changed" % mi)
                elif len(I1) and int(I1.max()) >= len(P1):
                    errs.append("mesh %d: index out of range" % mi)
    if stats["pos"] > POS_TOL:
        errs.append("position error %.3f mm > %.1f mm" % (stats["pos"] * 1000, POS_TOL * 1000))
    # images: external palette identical to the embedded original
    for oi, (a, b) in enumerate(zip(o_js.get("images", []), n_js.get("images", []))):
        bv = o_js["bufferViews"][a["bufferView"]]
        orig = o_bin[bv.get("byteOffset", 0): bv.get("byteOffset", 0) + bv["byteLength"]]
        if "uri" in b:
            target = (Path(out_path).parent / b["uri"]).resolve()
            if not target.exists() or target.read_bytes() != orig:
                errs.append("image %d: %s missing or differs from the embedded original" % (oi, b["uri"]))
        else:
            nbv = n_js["bufferViews"][b["bufferView"]]
            if n_bin[nbv.get("byteOffset", 0): nbv.get("byteOffset", 0) + nbv["byteLength"]] != orig:
                errs.append("image %d: embedded bytes differ" % oi)
    return errs, stats


# ================================================================ models step
def step_models(pj, ms, palette_png, validate_only=False):
    out_dir = OUT / "models"
    results = {}
    worst = {"pos": (0.0, ""), "normal_deg": (0.0, ""), "uv": (0.0, "")}
    bad = 0
    floats = []
    for mid in sorted(ms.loaded):
        src = (ROOT / "assets/models" / (mid + ".glb")).read_bytes()
        dst = out_dir / (mid + ".glb")
        if validate_only:
            if not dst.exists():
                log("  MISSING %s" % rel(dst))
                bad += 1
                continue
            data, info = dst.read_bytes(), {}
        else:
            data, info = pack_glb(src, palette_png)
            write_bytes(dst, data)
            floats += ["%s: %s" % (mid, f) for f in info["float_meshes"]]
        errs, st = validate_glb(src, data, dst, palette_png)
        for k in worst:
            if st[k] > worst[k][0]:
                worst[k] = (st[k], mid)
        if errs:
            bad += 1
            log("  INVALID %s: %s" % (mid, "; ".join(errs[:6])))
        results[mid] = {"bytes": len(data), "src_bytes": len(src), "info": info}
    log("  validated %d glbs: %d with errors" % (len(results), bad))
    log("  worst position error %.4f mm (%s), normal %.3f deg (%s), uv %.2e (%s)"
        % (worst["pos"][0] * 1000, worst["pos"][1], worst["normal_deg"][0], worst["normal_deg"][1],
           worst["uv"][0], worst["uv"][1]))
    if floats:
        log("  meshes kept with float positions (16 bits would miss by > 1 mm): %s" % "; ".join(floats))
    return results, worst, bad, floats


# ================================================================ PNG tools
def png_chunks(data):
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG")
    o, out = 8, []
    while o < len(data):
        n, t = struct.unpack(">I4s", data[o:o + 8])
        out.append((t, data[o + 8:o + 8 + n]))
        o += 12 + n
    return out


def png_info(data):
    ch = png_chunks(data)
    w, h, bd, ct, cm, fm, il = struct.unpack(">IIBBBBB", ch[0][1])
    return {"w": w, "h": h, "bitdepth": bd, "ctype": ct, "interlace": il}


def _paeth(a, b, c):
    import numpy as np
    a, b, c = a.astype(np.int16), b.astype(np.int16), c.astype(np.int16)
    p = a + b - c
    pa, pb, pc = np.abs(p - a), np.abs(p - b), np.abs(p - c)
    return np.where((pa <= pb) & (pa <= pc), a, np.where(pb <= pc, b, c)).astype(np.uint8)


def png_unfilter(raw, h, rowbytes, bpp):
    """Filtered scanlines -> (pixels [h, rowbytes] uint8, filter types)."""
    import numpy as np
    src = np.frombuffer(raw, dtype=np.uint8).reshape(h, rowbytes + 1)
    ftypes = src[:, 0].copy()
    out = np.zeros((h, rowbytes), dtype=np.uint8)
    prev = np.zeros(rowbytes, dtype=np.uint8)
    for y in range(h):
        f, line = int(ftypes[y]), src[y, 1:]
        if f == 0:
            cur = line.copy()
        elif f == 2:
            cur = (line.astype(np.uint16) + prev).astype(np.uint8)
        elif f == 1:
            pad = (-rowbytes) % bpp
            v = np.concatenate([line, np.zeros(pad, np.uint8)]).reshape(-1, bpp).astype(np.uint32)
            cur = (np.cumsum(v, axis=0) % 256).astype(np.uint8).reshape(-1)[:rowbytes]
        elif f in (3, 4):
            cur = bytearray(rowbytes)
            ln, pv = line.tolist(), prev.tolist()
            for x in range(rowbytes):
                a = cur[x - bpp] if x >= bpp else 0
                b = pv[x]
                if f == 3:
                    cur[x] = (ln[x] + ((a + b) >> 1)) & 255
                else:
                    c = pv[x - bpp] if x >= bpp else 0
                    p = a + b - c
                    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                    pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                    cur[x] = (ln[x] + pr) & 255
            cur = np.frombuffer(bytes(cur), dtype=np.uint8)
        else:
            raise ValueError("bad PNG filter %d" % f)
        out[y] = cur
        prev = cur
    return out, ftypes


def png_filter(pix, bpp, ftypes):
    """Pixels [h, rowbytes] -> filtered scanlines with one filter type per row (vectorised)."""
    import numpy as np
    h, rb = pix.shape
    a = np.zeros_like(pix)
    a[:, bpp:] = pix[:, :-bpp]
    b = np.zeros_like(pix)
    b[1:] = pix[:-1]
    c = np.zeros_like(pix)
    c[1:, bpp:] = pix[:-1, :-bpp]
    cand = [pix, pix - a, pix - b,
            pix - ((a.astype(np.uint16) + b) >> 1).astype(np.uint8),
            pix - _paeth(a, b, c)]
    if isinstance(ftypes, str) and ftypes == "adaptive":
        score = np.stack([np.abs(x.view(np.int8).astype(np.int32)).sum(1) for x in cand])
        ftypes = score.argmin(0)
    elif isinstance(ftypes, int):
        ftypes = np.full(h, ftypes)
    rows = np.stack(cand)[np.asarray(ftypes), np.arange(h)]
    out = np.zeros((h, rb + 1), dtype=np.uint8)
    out[:, 0] = ftypes
    out[:, 1:] = rows
    return out.tobytes()


KEEP_PNG_CHUNKS = {b"PLTE", b"tRNS", b"sRGB", b"gAMA", b"cHRM", b"iCCP", b"sBIT"}


def png_recompress(data):
    """Smallest lossless re-encode (same pixels, colour chunks kept) -> (bytes, note)."""
    import numpy as np
    ch = png_chunks(data)
    ihdr = ch[0][1]
    w, h, bd, ct, cm, fm, il = struct.unpack(">IIBBBBB", ihdr)
    if il:
        return data, "interlaced: kept"
    chans = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[ct]
    bits = chans * bd
    bpp = max(1, bits // 8)
    rowbytes = (w * bits + 7) // 8
    raw = zlib.decompress(b"".join(d for t, d in ch if t == b"IDAT"))
    pix, ftypes = png_unfilter(raw, h, rowbytes, bpp)
    # self-check of the decoder: filtering the pixels again with the file's own
    # filter types must give back the file's exact scanlines
    if png_filter(pix, bpp, ftypes) != raw:
        return data, "decoder self-check failed: kept"
    best = None
    for mode in ["orig", 0, 1, 2, 3, 4, "adaptive"]:
        filt = raw if mode == "orig" else png_filter(pix, bpp, mode)
        for strat in (zlib.Z_DEFAULT_STRATEGY, zlib.Z_FILTERED):
            co = zlib.compressobj(9, zlib.DEFLATED, 15, 9, strat)
            z = co.compress(filt) + co.flush()
            if best is None or len(z) < len(best[0]):
                best = (z, filt, mode)
    z, filt, mode = best

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    out = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
    out += b"".join(chunk(t, d) for t, d in ch[1:] if t in KEEP_PNG_CHUNKS)
    out += chunk(b"IDAT", z) + chunk(b"IEND", b"")
    # lossless check: decode the result and compare every pixel
    pix2, _ = png_unfilter(zlib.decompress(z), h, rowbytes, bpp)
    if not np.array_equal(pix, pix2):
        return data, "re-encode not lossless: kept"
    return out, "filter %s" % mode


# ================================================================ textures step
def find_runtime_files(pj, ms):
    """Every non-model, non-audio file the game can load: {res path: why}, plus omitted / missing."""
    found, omitted, missing = {}, {}, {}
    fallback_sprites = []

    def add(res, why):
        if res in OMIT_PATHS:
            omitted[res] = OMIT_PATHS[res]
            return
        if not (ROOT / res[len("res://"):]).exists():
            missing[res] = why
            return
        found.setdefault(res, why)
    # literal res:// paths in the code
    for path, (code, strings) in pj.scripts.items():
        for v, line in strings:
            if not v.startswith("res://"):
                continue
            why = "%s:%d" % (path[len("scripts/"):], line)
            if v.endswith("/") or v == "res://" or v.endswith(".gd") or v.startswith("res://addons/") \
                    or v.endswith(".gdextension") or "/assets/models/%s.glb" in v or v.endswith(".glb"):
                continue
            if "%s" in v:
                fallback_sprites.append((v, why))
                continue
            add(v, why)
    # project.godot: boot splash, icon, theme font, translations
    proj = (ROOT / "project.godot").read_text(encoding="utf-8")
    found["res://project.godot"] = "engine settings (ProjectSettings)"
    for m in re.finditer(r'^([\w/.]+)=.*?"(res://[^"]+)"', proj, re.M):
        if m.group(1) in ("run/main_scene",) or m.group(2).endswith(".gd") or "addons/" in m.group(2):
            continue
        for p in re.findall(r'"(res://[^"]+)"', m.group(0)):
            add(p, "project.godot " + m.group(1))
    # resources inside .tres files (font fallbacks, shaders)
    queue = [p for p in list(found) if p.endswith(".tres")]
    while queue:
        t = queue.pop()
        txt = (ROOT / t[len("res://"):]).read_text(encoding="utf-8")
        for p in re.findall(r'path="(res://[^"]+)"', txt):
            add(p, "used by " + t[len("res://"):])
            if p.endswith(".tres") and p in found:
                queue.append(p)
    # economy values that are resource paths (the NH 48 palette)
    for p, v in json_walk(pj.eco):
        if isinstance(v, str) and v.startswith("res://"):
            add(v, "%s %s" % (pj.eco_path, ".".join(str(x) for x in p)))
    # narrator sprites: only used when Rani's glbs are missing (munshi_bust.gd:131, narrator_face.gd)
    code = pj.code(NARRATOR[0])
    poses = gd_const(code, NARRATOR[1]) or []
    prefix = gd_const(code, NARRATOR[2]) or "rani_"
    rani_ok = all((prefix + p) in ms.loaded for p in poses)
    for pat, why in fallback_sprites:
        for pose in poses:
            res = pat.replace("%s", pose)
            if rani_ok:
                omitted[res] = "2D narrator fallback; Rani's 3D busts exist (%s)" % why
            else:
                add(res, why)
    face = pj.code("scripts/v3/ui/narrator_face.gd")
    if rani_ok and "res://assets/textures/narrator/narrator_idle.png" in found \
            and "res://assets/textures/narrator/rani_face.png" in found and "FACE_3D" in face:
        omitted["res://assets/textures/narrator/narrator_idle.png"] = \
            "narrator_face.gd uses rani_face.png (FACE_3D) when it exists"
        del found["res://assets/textures/narrator/narrator_idle.png"]
    return found, omitted, missing


def texture_url(res):
    p = res[len("res://"):]
    if p.startswith("assets/textures/"):
        return "assets/textures/" + p[len("assets/textures/"):]
    return "assets/textures/" + Path(p).name


def step_textures(found, palette_png):
    out = {}
    write_bytes(OUT / "textures/palette.png", palette_png)
    out["res://assets/models/palette.png"] = {"url": "assets/textures/palette.png", "bytes": len(palette_png),
                                              "src_bytes": len(palette_png), "note": "shared glb atlas, byte-identical"}
    for res in sorted(found):
        if not res.endswith((".png", ".svg", ".jpg", ".webp")):
            continue
        src = (ROOT / res[len("res://"):]).read_bytes()
        url = texture_url(res)
        data, note = src, "copied"
        if res.endswith(".png"):
            new, how = png_recompress(src)
            if len(new) < 0.9 * len(src):
                data, note = new, "lossless re-encode (%s): %d -> %d B" % (how, len(src), len(new))
            else:
                note = "copied (best lossless re-encode %d B, %.1f%% smaller: under 10%%)" % (
                    len(new), 100.0 * (1 - len(new) / len(src)))
        write_bytes(WEB / url, data)
        out[res] = {"url": url, "bytes": len(data), "src_bytes": len(src), "note": note}
    return out


# ================================================================ fonts step
def font_tables(b):
    n = struct.unpack(">H", b[4:6])[0]
    return {b[12 + 16 * i:16 + 16 * i].decode("latin-1"): struct.unpack(">II", b[20 + 16 * i:28 + 16 * i])
            for i in range(n)}


def font_cmap(b):
    tabs = font_tables(b)
    if "cmap" not in tabs:
        return set()
    off = tabs["cmap"][0]
    nt = struct.unpack(">H", b[off + 2:off + 4])[0]
    cps = set()
    for i in range(nt):
        pid, eid, so = struct.unpack(">HHI", b[off + 4 + 8 * i:off + 12 + 8 * i])
        s = off + so
        fmt = struct.unpack(">H", b[s:s + 2])[0]
        if fmt == 4:
            segx2 = struct.unpack(">H", b[s + 6:s + 8])[0]
            seg = segx2 // 2
            ends = struct.unpack(">%dH" % seg, b[s + 14:s + 14 + segx2])
            starts = struct.unpack(">%dH" % seg, b[s + 16 + segx2:s + 16 + 2 * segx2])
            deltas = struct.unpack(">%dh" % seg, b[s + 16 + 2 * segx2:s + 16 + 3 * segx2])
            ro_off = s + 16 + 3 * segx2
            ros = struct.unpack(">%dH" % seg, b[ro_off:ro_off + segx2])
            for k, (a, e) in enumerate(zip(starts, ends)):
                if a == 0xFFFF:
                    continue
                for cp in range(a, e + 1):
                    if ros[k] == 0:
                        g = (cp + deltas[k]) & 0xFFFF
                    else:
                        gi = ro_off + 2 * k + ros[k] + 2 * (cp - a)
                        g = struct.unpack(">H", b[gi:gi + 2])[0]
                        g = (g + deltas[k]) & 0xFFFF if g else 0
                    if g:
                        cps.add(cp)
        elif fmt == 12:
            ng = struct.unpack(">I", b[s + 12:s + 16])[0]
            for g in range(ng):
                a, e, sg = struct.unpack(">III", b[s + 16 + 12 * g:s + 28 + 12 * g])
                cps.update(range(a, e + 1))
    return cps


def font_axes(b):
    """{tag: [min, default, max]} of a variable font's fvar table ({} for a static font)."""
    tabs = font_tables(b)
    if "fvar" not in tabs:
        return {}
    off = tabs["fvar"][0]
    _, _, axoff, _, axc, axs = struct.unpack(">HHHHHH", b[off:off + 12])
    out = {}
    for i in range(axc):
        o = off + axoff + i * axs
        mn, de, mx = struct.unpack(">iii", b[o + 4:o + 16])
        out[b[o:o + 4].decode("latin-1")] = [mn / 65536.0, de / 65536.0, mx / 65536.0]
    return out


def font_gsub_scripts(b):
    tabs = font_tables(b)
    if "GSUB" not in tabs:
        return []
    off = tabs["GSUB"][0]
    sl = off + struct.unpack(">H", b[off + 4:off + 6])[0]
    n = struct.unpack(">H", b[sl:sl + 2])[0]
    return [b[sl + 2 + 6 * i:sl + 6 + 6 * i].decode("latin-1") for i in range(n)]


def po_strings(text):
    out, cur, line_no = [], None, 0
    for i, ln in enumerate(text.split("\n"), 1):
        s = ln.strip()
        m = re.match(r'^(msgid|msgstr|msgctxt|msgid_plural|msgstr\[\d+\])\s+"(.*)"$', s)
        if m:
            if cur is not None:
                out.append(cur)
            cur = [m.group(1), gd_unescape(m.group(2)), i]
        elif s.startswith('"') and s.endswith('"') and cur is not None:
            cur[1] += gd_unescape(s[1:-1])
    if cur is not None:
        out.append(cur)
    return [(v, "i18n/hi.po:%d (%s)" % (ln, kind)) for kind, v, ln in out]


def game_text(pj):
    """(string, where) for every string the game can draw: code literals, economy, hi.po."""
    out = []
    for path, (_, strings) in pj.scripts.items():
        out += [(v, "%s:%d" % (path, ln)) for v, ln in strings]
    out += [(v, "%s %s" % (pj.eco_path, ".".join(str(x) for x in p)))
            for p, v in json_walk(pj.eco) if isinstance(v, str)]
    out += po_strings((ROOT / "i18n/hi.po").read_text(encoding="utf-8"))
    return out


def step_fonts(pj, found):
    base = (ROOT / "assets/fonts/Baloo2.ttf").read_bytes()
    base_cmap = font_cmap(base)
    used = {}
    for s, where in game_text(pj):
        for ch in s:
            cp = ord(ch)
            if cp < 0x20 or cp in (0x7F,) or 0x80 <= cp < 0xA0:
                continue
            used.setdefault(cp, []).append(where)
    missing = {cp: w for cp, w in used.items() if cp not in base_cmap}
    report = {"used": len(used), "deva_used": sum(1 for c in used if 0x900 <= c <= 0x97F),
              "missing": missing, "gsub_scripts": font_gsub_scripts(base), "fallbacks": {}}
    out = {}
    write_bytes(OUT / "fonts/Baloo2.ttf", base)
    lic = ROOT / "assets/fonts/Baloo2-OFL.txt"
    if lic.exists():
        write_bytes(OUT / "fonts/Baloo2-OFL.txt", lic.read_bytes())
    out["res://assets/fonts/Baloo2.ttf"] = {"url": "assets/fonts/Baloo2.ttf", "bytes": len(base), "family": "Baloo 2",
                                            "axes": font_axes(base), "license": "assets/fonts/Baloo2-OFL.txt"}
    omitted = {}
    for res in sorted(found):
        if not res.endswith((".ttf", ".otf")) or res.endswith("Baloo2.ttf"):
            continue
        b = (ROOT / res[len("res://"):]).read_bytes()
        cm = font_cmap(b)
        adds = sorted(cp for cp in used if cp in cm and cp not in base_cmap)
        report["fallbacks"][res] = (len(cm), adds)
        if not cm:
            omitted[res] = "empty stub font (no cmap entries): adds no glyphs"
        elif not adds:
            omitted[res] = "adds no glyph the game uses: Baloo2.ttf already maps all %d game codepoints it has" % \
                           sum(1 for cp in used if cp in cm)
        else:
            url = "assets/fonts/" + Path(res).name
            write_bytes(WEB / url, b)
            out[res] = {"url": url, "bytes": len(b), "note": "fallback for %d codepoints" % len(adds)}
    return out, omitted, report


# ================================================================ data step
def step_data(found):
    out = {}
    for res in sorted(found):
        if res.endswith((".png", ".svg", ".jpg", ".webp", ".ttf", ".otf")):
            continue
        p = res[len("res://"):]
        data = (ROOT / p).read_bytes()
        url = "assets/data/" + p
        write_bytes(WEB / url, data)
        out[res] = {"url": url, "bytes": len(data), "type": "json" if p.endswith(".json") else "text"}
    return out


# ================================================================ audio step
def import_params(path):
    imp = Path(str(path) + ".import")
    params = {}
    if imp.exists():
        sect = None
        for ln in imp.read_text(encoding="utf-8").split("\n"):
            if ln.startswith("["):
                sect = ln.strip("[] \r")
            elif sect == "params" and "=" in ln:
                k, v = ln.split("=", 1)
                params[k.strip()] = v.strip()
    return params


def wav_smpl_loop(data):
    o = 12
    while o + 8 <= len(data):
        cid, n = struct.unpack("<4sI", data[o:o + 8])
        if cid == b"smpl" and n >= 36 + 24:
            nloops = struct.unpack("<I", data[o + 8 + 28:o + 8 + 32])[0]
            if nloops:
                _, typ, start, end = struct.unpack("<IIII", data[o + 8 + 36:o + 8 + 52])
                return {"start": start, "end": end}
        o += 8 + n + (n & 1)
    return None


def ogg_info(data):
    i = data.find(b"\x01vorbis")
    ch = data[i + 11]
    rate = struct.unpack("<I", data[i + 12:i + 16])[0]
    j = data.rfind(b"OggS")
    gp = struct.unpack("<q", data[j + 6:j + 14])[0]
    return rate, ch, gp


def mp3_info(data):
    """Bitrate, frames and the gapless (LAME/Info) delay and padding of an MP3."""
    o = 0
    if data[:3] == b"ID3":
        sz = data[6:10]
        o = 10 + ((sz[0] << 21) | (sz[1] << 14) | (sz[2] << 7) | sz[3])
    hdr = struct.unpack(">I", data[o:o + 4])[0]
    ver = (hdr >> 19) & 3          # 3 = MPEG-1, 2 = MPEG-2, 0 = MPEG-2.5
    br_idx = (hdr >> 12) & 15
    sr_idx = (hdr >> 10) & 3
    mono = ((hdr >> 6) & 3) == 3
    tables = {3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
              2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]}
    rates = {3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000]}
    info = {"rate": rates[ver][sr_idx], "channels": 1 if mono else 2,
            "frame_samples": 1152 if ver == 3 else 576}
    i = data.find(b"Info", o, o + 200)
    if i < 0:
        i = data.find(b"Xing", o, o + 200)
    if i >= 0:
        flags = struct.unpack(">I", data[i + 4:i + 8])[0]
        k = i + 8
        if flags & 1:
            info["frames"] = struct.unpack(">I", data[k:k + 4])[0]
            k += 4
        if flags & 2:
            k += 4
        if flags & 4:
            k += 100
        if flags & 8:
            k += 4
        lame = data[k:k + 36]
        d = lame[21:24]
        info["enc_delay"] = (d[0] << 4) | (d[1] >> 4)
        info["enc_padding"] = ((d[1] & 15) << 8) | d[2]
        info["encoder"] = lame[:9].rstrip(b"\0").decode("latin-1", "replace")
    # the first audio frame's bitrate (after the Info frame)
    flen = lambda h: (72 if ver != 3 else 144) * tables[2 if ver != 3 else 3][(h >> 12) & 15] * 1000 \
        // info["rate"] + ((h >> 9) & 1)
    o2 = o + flen(hdr)
    if o2 + 4 <= len(data):
        h2 = struct.unpack(">I", data[o2:o2 + 4])[0]
        info["kbps"] = tables[2 if ver != 3 else 3][(h2 >> 12) & 15]
    else:
        info["kbps"] = tables[2 if ver != 3 else 3][br_idx]
    return info


def mp3_job(job_path):
    """Runs inside Blender (needs `aud`): encodes each bed at the smallest bitrate whose SNR
    against the decoded Ogg is within MP3_SNR_SLACK dB of the 128 kbps encode."""
    import aud
    import numpy as np
    job = json.loads(Path(job_path).read_text())
    res = {}
    tmp = Path(tempfile.mkdtemp(prefix="dhaba_mp3_"))
    for item in job["beds"]:
        s = aud.Sound(item["src"])
        d = s.data().astype(np.float64)
        rate, ch = s.specs
        if ch == 2 and float(np.abs(d[:, 0] - d[:, 1]).max()) < 1e-6:
            ch = 1
            s = s.rechannel(1)
            d = d[:, :1]
        chans = aud.CHANNELS_MONO if ch == 1 else aud.CHANNELS_STEREO
        snrs = {}
        for br in MP3_RATES:
            out = tmp / ("%s_%d.mp3" % (item["id"], br))
            s.write(str(out), int(rate), chans, aud.FORMAT_S16, aud.CONTAINER_MP3, aud.CODEC_MP3, br * 1000, 4096)
            t = aud.Sound(str(out)).data().astype(np.float64)
            m = min(len(t), len(d))
            err = d[:m] - t[:m, :d.shape[1]]
            snrs[br] = 10 * math.log10(float((d[:m] ** 2).sum()) / max(float((err ** 2).sum()), 1e-20))
        top = snrs[max(MP3_RATES)]
        pick = min(br for br in MP3_RATES if snrs[br] >= top - MP3_SNR_SLACK)
        shutil.copyfile(tmp / ("%s_%d.mp3" % (item["id"], pick)), item["dst"])
        res[item["id"]] = {"kbps": pick, "snr_db": {str(k): round(v, 2) for k, v in snrs.items()},
                           "channels": int(ch), "decoded_samples": int(len(d))}
    shutil.rmtree(tmp, ignore_errors=True)
    Path(job["result"]).write_text(json.dumps(res))


def step_audio(no_mp3=False):
    src_dir = ROOT / "assets/audio"
    out = {}
    beds = []
    for p in sorted(src_dir.iterdir()):
        if p.suffix not in (".wav", ".ogg"):
            continue
        data = p.read_bytes()
        url = "assets/audio/" + p.name
        write_bytes(WEB / url, data)
        prm = import_params(p)
        e = {"url": url, "bytes": len(data)}
        if p.suffix == ".wav":
            with wave.open(str(p)) as w:
                e.update(rate=w.getframerate(), channels=w.getnchannels(), samples=w.getnframes(),
                         duration=round(w.getnframes() / w.getframerate(), 4))
            mode = int(prm.get("edit/loop_mode", "0") or 0)
            smpl = wav_smpl_loop(data)
            # Godot WAV import loop_mode: 0 detect from the file, 1 off, 2 forward, 3 ping-pong, 4 backward
            if mode >= 2 or (mode == 0 and smpl):
                e["loop"] = True
                e["loop_begin"] = int(prm.get("edit/loop_begin", "0")) if mode >= 2 else smpl["start"]
                e["loop_end"] = int(prm.get("edit/loop_end", "-1")) if mode >= 2 else smpl["end"]
                e["loop_mode"] = {0: "file", 2: "forward", 3: "pingpong", 4: "backward"}[mode]
            else:
                e["loop"] = False
        else:
            rate, ch, gp = ogg_info(data)
            e.update(rate=rate, channels=ch, samples=gp, duration=round(gp / rate, 4),
                     loop=prm.get("loop", "false") == "true", loop_offset=float(prm.get("loop_offset", "0") or 0))
            beds.append({"id": p.stem, "src": str(p), "dst": str(OUT / ("audio/%s.mp3" % p.stem))})
        out["res://assets/audio/" + p.name] = e
    mp3res = {}
    if beds and not no_mp3:
        tmp = Path(tempfile.mkdtemp(prefix="dhaba_pack_"))
        job = tmp / "job.json"
        job.write_text(json.dumps({"beds": beds, "result": str(tmp / "result.json")}))
        cmd = [str(BLENDER), "-b", "--factory-startup", "-noaudio", "--python", str(Path(__file__).resolve()),
               "--", "--mp3-only", str(job)]
        log("  encoding MP3s in Blender: %s" % " ".join(cmd[:5]) + " ...")
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode != 0 or not (tmp / "result.json").exists():
            log(r.stdout[-2000:], r.stderr[-2000:])
            raise SystemExit("MP3 step failed")
        mp3res = json.loads((tmp / "result.json").read_text())
        shutil.rmtree(tmp, ignore_errors=True)
    for b in beds:
        res = "res://assets/audio/%s.ogg" % b["id"]
        mp3 = Path(b["dst"])
        if not mp3.exists():
            log("  WARNING: %s missing (run without --no-mp3)" % rel(mp3))
            continue
        data = mp3.read_bytes()
        mi = mp3_info(data)
        e = out[res]
        e["alt"] = "assets/audio/%s.mp3" % b["id"]
        e["alt_bytes"] = len(data)
        n = e["samples"]
        e["mp3"] = {"kbps": mi.get("kbps"), "channels": mi["channels"], "rate": mi["rate"],
                    "enc_delay": mi.get("enc_delay"), "enc_padding": mi.get("enc_padding"),
                    "frames": mi.get("frames"), "frame_samples": mi["frame_samples"],
                    # gapless: an untrimmed decode starts the real audio after enc_delay + 529
                    # samples (LAME convention); a trimming decoder returns exactly `samples`
                    "skip_samples": (mi.get("enc_delay") or 0) + 529, "samples": n}
        if b["id"] in mp3res:
            e["mp3"]["snr_db"] = mp3res[b["id"]]["snr_db"]
    return out


# ================================================================ manifest + report
# Every model loads at boot: munshi_bust.gd builds all six Rani poses together when the
# dialogue box is made and looks inside them with find_child at once (23 Nov decision).
LAZY_MODEL = lambda mid: False
LAZY_TEXTURES = {"res://assets/textures/reno_before.png", "res://assets/textures/reno_after.png",
                 "res://assets/textures/nh48_preview.png", "res://icon.svg"}


def shared_info(textures):
    out = {"palette": "assets/textures/palette.png"}
    proj = (ROOT / "project.godot").read_text(encoding="utf-8")
    m = re.search(r'^boot_splash/image="(res://[^"]+)"', proj, re.M)
    if m and m.group(1) in textures:
        out["splash"] = textures[m.group(1)]["url"]
    m = re.search(r"^boot_splash/bg_color=Color\(([^)]*)\)", proj, re.M)
    if m:
        rgb = [float(x) for x in m.group(1).split(",")[:3]]
        out["splash_bg"] = "#" + "".join("%02x" % int(round(c * 255)) for c in rgb)
    return out


def build_manifest(ms, models, textures, fonts, data, audio, omitted, missing):
    files = {}
    for mid, r in sorted(models.items()):
        files["res://assets/models/%s.glb" % mid] = {
            "url": "assets/models/%s.glb" % mid, "type": "glb", "bytes": r["bytes"], "boot": not LAZY_MODEL(mid),
            "palette": r["info"].get("palette", False), "from": ms.loaded[mid]}
    for res, e in sorted(textures.items()):
        files[res] = {"url": e["url"], "type": "icon" if res == "res://icon.svg" else "texture", "bytes": e["bytes"],
                      "boot": res not in LAZY_TEXTURES}
        if res.endswith("palette_nh48.png") or res.endswith("models/palette.png"):
            files[res]["sampler"] = {"mag": "nearest", "min": "nearest_mipmap_nearest", "flipY": False,
                                     "colorSpace": "srgb"}
    for res, e in sorted(fonts.items()):
        files[res] = dict(e, type="font", boot=True)
    for res, e in sorted(data.items()):
        files[res] = dict(e, boot=True)
    for res, e in sorted(audio.items()):
        files[res] = dict(e, type="audio", boot=False)
    allb = sum(e["bytes"] + e.get("alt_bytes", 0) for e in files.values())
    bootb = sum(e["bytes"] for e in files.values() if e["boot"])
    h = hashlib.sha1()
    for res in sorted(files):
        h.update(res.encode())
        h.update((WEB / files[res]["url"]).read_bytes())
        if "alt" in files[res]:
            h.update((WEB / files[res]["alt"]).read_bytes())
    try:
        head = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--short", "HEAD"], capture_output=True,
                              text=True).stdout.strip()
    except OSError:
        head = ""
    man = {
        "format": 1,
        "version": (head + "-" if head else "") + h.hexdigest()[:10],
        "base": "urls are relative to web/ (the page's folder)",
        "total_bytes": allb,
        "boot_bytes": bootb,
        "count": len(files),
        "shared": shared_info(textures),
        "files": files,
        "omitted": dict(sorted(omitted.items())),
        "missing": dict(sorted(missing.items())),
    }
    write_bytes(OUT / "manifest.json", (json.dumps(man, indent=1, ensure_ascii=False) + "\n").encode("utf-8"))
    return man


def size_report(man, extras):
    rows = {}
    biggest = []
    for p in sorted(OUT.rglob("*")):
        if not p.is_file() or p.name in ("SIZES.md",) or p.name.startswith("."):
            continue
        d = p.read_bytes()
        top = p.relative_to(OUT).parts[0] if len(p.relative_to(OUT).parts) > 1 else "(root)"
        r = rows.setdefault(top, [0, 0, 0])
        g = gz_len(d)
        r[0] += 1
        r[1] += len(d)
        r[2] += g
        biggest.append((len(d), g, "web/assets/" + str(p.relative_to(OUT))))
    biggest.sort(reverse=True)
    tot = [sum(r[i] for r in rows.values()) for i in range(3)]
    lib = [0, 0]
    for p in (ROOT / "web/lib").rglob("*.js"):
        d = p.read_bytes()
        lib[0] += len(d)
        lib[1] += gz_len(d)
    mp3 = sum(e.get("alt_bytes", 0) for e in man["files"].values())
    build = tot[1] + lib[0] + CODE_ESTIMATE
    gzf = {n[len("web/"):]: g for b, g, n in biggest}
    fl = man["files"].values()
    boot_gz = sum(gzf[e["url"]] for e in fl if e["boot"])
    ogg_way = sum(gzf[e["url"]] for e in fl)
    mp3_way = sum(gzf[e["alt"]] if "alt" in e else gzf[e["url"]] for e in fl)
    L = []
    L.append("# Web asset sizes")
    L.append("")
    L.append("Written by `tools/web/pack_assets.py` (manifest version `%s`). gzip = Python gzip level 9 per file "
             "(about what an HTTP gzip transfer costs)." % man["version"])
    L.append("")
    L.append("| folder | files | raw bytes | gzip bytes |")
    L.append("|---|---:|---:|---:|")
    for k in sorted(rows):
        L.append("| %s | %d | %s | %s |" % (k, rows[k][0], format(rows[k][1], ","), format(rows[k][2], ",")))
    L.append("| **web/assets total** | **%d** | **%s** | **%s** |" % (tot[0], format(tot[1], ","), format(tot[2], ",")))
    L.append("")
    L.append("Boot set (`\"boot\": true`, needed before the first frame): %s B raw. The MP3 copies (%s B) are a "
             "fallback: a browser downloads either the .ogg or the .mp3 of each bed, not both."
             % (format(man["boot_bytes"], ","), format(mp3, ",")))
    L.append("")
    L.append("Download (gzip): boot set %s B; everything with the Ogg beds %s B (Chrome, Firefox, Edge); "
             "everything with the MP3 beds instead %s B (a browser without Vorbis)."
             % (format(boot_gz, ","), format(ogg_way, ","), format(mp3_way, ",")))
    L.append("")
    L.append("## 10 biggest files")
    L.append("")
    L.append("| file | raw bytes | gzip bytes |")
    L.append("|---|---:|---:|")
    for b, g, n in biggest[:10]:
        L.append("| %s | %s | %s |" % (n, format(b, ","), format(g, ",")))
    L.append("")
    L.append("## Against the 20 MB budget")
    L.append("")
    L.append("| part | raw bytes | gzip bytes |")
    L.append("|---|---:|---:|")
    L.append("| web/assets (this packer) | %s | %s |" % (format(tot[1], ","), format(tot[2], ",")))
    L.append("| web/lib (three.js 0.187 + addons, measured) | %s | %s |" % (format(lib[0], ","), format(lib[1], ",")))
    L.append("| ported game code (estimate) | %s | ~%s |" % (format(CODE_ESTIMATE, ","), format(CODE_ESTIMATE // 4, ",")))
    L.append("| **web build** | **%s** | |" % format(build, ","))
    L.append("| budget | %s | |" % format(BUDGET, ","))
    L.append("| **headroom** | **%s** (%.1f %%) | |" % (format(BUDGET - build, ","), 100.0 * (BUDGET - build) / BUDGET))
    L.append("")
    for x in extras:
        L.append(x)
    text = "\n".join(L) + "\n"
    write_bytes(OUT / "SIZES.md", text.encode("utf-8"))
    return text, rows, tot, biggest, lib, build


def clean_stale(produced):
    keep = {Path(OUT / p).resolve() for p in produced}
    removed = []
    for d in OWNED_DIRS:
        for p in sorted((OUT / d).rglob("*")) if (OUT / d).exists() else []:
            if p.is_file() and p.resolve() not in keep:
                p.unlink()
                removed.append(rel(p))
    for d in OWNED_DIRS:
        for p in sorted((OUT / d).rglob("*"), reverse=True) if (OUT / d).exists() else []:
            if p.is_dir() and not any(p.iterdir()):
                p.rmdir()
    return removed


# ================================================================ main
def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--validate", action="store_true")
    ap.add_argument("--list-models", action="store_true")
    ap.add_argument("--no-mp3", action="store_true")
    ap.add_argument("--mp3-only", metavar="JOB")
    a = ap.parse_args(argv)
    if a.mp3_only:
        mp3_job(a.mp3_only)
        return 0
    try:
        import numpy  # noqa: F401
    except ImportError:
        raise SystemExit("numpy missing: run with /Applications/Blender.app/Contents/Resources/5.2/python/bin/python3.13 -I")
    pj = Project()
    ms = resolve_models(pj)
    print_model_report(ms, pj, verbose=a.list_models)
    if a.list_models:
        return 0
    palette_png = (ROOT / "assets/models/palette.png").read_bytes()
    if not a.validate:
        write_bytes(OUT / "textures/palette.png", palette_png)     # the glbs point at it
    log("glb models -> web/assets/models")
    models, worst, bad, floats = step_models(pj, ms, palette_png, validate_only=a.validate)
    if a.validate:
        return 1 if bad else 0
    found, omitted, missing = find_runtime_files(pj, ms)
    log("textures -> web/assets/textures")
    textures = step_textures(found, palette_png)
    for res, e in sorted(textures.items()):
        log("  %-48s %8d B  %s" % (res, e["bytes"], e["note"]))
    log("fonts -> web/assets/fonts")
    fonts, f_omit, frep = step_fonts(pj, found)
    omitted.update(f_omit)
    log("  game strings use %d codepoints (%d Devanagari); Baloo2 GSUB scripts: %s"
        % (frep["used"], frep["deva_used"], " ".join(frep["gsub_scripts"])))
    for res, (ncp, adds) in frep["fallbacks"].items():
        log("  %s: %d cmap entries, adds %d game codepoints -> %s" % (res, ncp, len(adds), "kept" if adds else "dropped"))
    if frep["missing"]:
        log("  codepoints the game uses that Baloo2 lacks (%d):" % len(frep["missing"]))
        for cp in sorted(frep["missing"]):
            w = frep["missing"][cp]
            log("    U+%04X %s %s  x%d e.g. %s" % (cp, chr(cp), unicodedata.name(chr(cp), "?"), len(w),
                                                 ", ".join(sorted(set(w))[:3])))
    else:
        log("  every codepoint the game uses is in Baloo2's cmap")
    log("data -> web/assets/data")
    data = step_data({k: v for k, v in found.items() if k not in fonts})
    for res, e in sorted(data.items()):
        log("  %-48s %8d B" % (res, e["bytes"]))
    log("audio -> web/assets/audio")
    audio = step_audio(no_mp3=a.no_mp3)
    for res, e in sorted(audio.items()):
        if "alt" in e:
            log("  %s: ogg %d B + mp3 %d B (%s kbps, %d ch, loop %s, snr %s)" % (
                res, e["bytes"], e["alt_bytes"], e["mp3"]["kbps"], e["mp3"]["channels"], e["loop"],
                e["mp3"].get("snr_db")))
    # stale files from an older run
    produced = [e["url"] for d in (textures, fonts, data, audio) for e in d.values()] + \
               ["models/%s.glb" % m for m in models] + ["fonts/Baloo2-OFL.txt"] + \
               [e["alt"] for e in audio.values() if "alt" in e]
    produced = [p[len("assets/"):] if p.startswith("assets/") else p for p in produced]
    removed = clean_stale(produced)
    if removed:
        log("  removed stale: %s" % " ".join(removed))
    man = build_manifest(ms, models, textures, fonts, data, audio, omitted,
                         dict({("res://assets/models/%s.glb" % k): "%s [%s]" % v for k, v in ms.missing.items()},
                              **missing))
    extras = ["## Notes", "",
              "- Models: %d glbs, worst dequantised vertex error %.3f mm (%s), worst normal error %.2f deg, "
              "worst UV error %.1e." % (len(models), worst["pos"][0] * 1000, worst["pos"][1],
                                        worst["normal_deg"][0], worst["uv"][0]),
              "- Meshes kept with float positions: %s." % ("; ".join(floats) if floats else "none"),
              "- Repo glbs packed: %s B raw before -> %s B after." % (
                  format(sum(r["src_bytes"] for r in models.values()), ","),
                  format(sum(r["bytes"] for r in models.values()), ","))]
    text, rows, tot, biggest, lib, build = size_report(man, extras)
    log("")
    log(text)
    log("manifest: %d entries, version %s, %d bytes total, %d boot" % (man["count"], man["version"],
                                                                       man["total_bytes"], man["boot_bytes"]))
    return 1 if bad else 0


if __name__ == "__main__":
    args = sys.argv[1:]
    if "--" in sys.argv:        # running inside Blender: our args follow "--"
        args = sys.argv[sys.argv.index("--") + 1:]
    sys.exit(main(args))
