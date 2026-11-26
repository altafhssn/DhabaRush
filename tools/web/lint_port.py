#!/usr/bin/env python3
"""Flags the GDScript-to-JS slips listed in web/docs/PORTING.md.

    python3 tools/web/lint_port.py web/src/game            # whole tree
    python3 tools/web/lint_port.py web/src/game/v3/world/sim.js

Exit code = number of errors (warnings don't count). Each finding:
    path:line: ERROR|WARN code: message | the line
Silence a reviewed line with a trailing comment `// lint-ok: <code>`.
"""
import os
import re
import sys

VALUE_PROPS = ("position|global_position|rotation|rotation_degrees|global_rotation|scale|size|"
               "modulate|self_modulate|custom_minimum_size|pivot_offset|basis|transform|global_transform|"
               "offset|velocity|albedo_color|light_color|background_color|ambient_light_color|"
               "outline_modulate|bg_color|border_color|shadow_color|font_color")
RULES = [
    # (code, severity, regex, message)
    ("value-write", "ERROR",
     re.compile(r"\.(%s)\.(x|y|z|r|g|b|a|w|h)\s*(\+|-|\*|/)?=(?!=)" % VALUE_PROPS),
     "field write through a value property does nothing in JS: use set_indexed('prop:x', v) or prop = prop.with_x(v)"),
    ("vec-eq", "ERROR",
     re.compile(r"(===?|!==?)\s*(new\s+)?(Vector[23]i?|Color|Rect2)\b|\b(Vector[23]i?|Color)\.[A-Z_]+\s*(===?|!==?)"),
     "== on vectors / colours compares identity in JS: use eq(a, b) / ne(a, b)"),
    ("vec-op", "ERROR",
     re.compile(r"\b(Vector[23]i?|Color)\([^()]*\)\s*[-+*/](?![=/*])|\b(Vector[23]i?|Color)\.[A-Z_]+\s*[-+*/](?![=/*])"),
     "arithmetic operator on a vector / colour: use .add / .sub / .mul / .div"),
    ("gd-syntax", "ERROR",
     re.compile(r"^\s*(func |elif |var |@onready|@export|signal |extends |class_name )|\bself\.|:=|\bnot\s+[a-z_(]|\s(and|or)\s"),
     "GDScript syntax left in a JS file"),
    ("gd-format", "ERROR", re.compile(r"[\"']\s+%\s*(\[|[A-Za-z_(])"), "GDScript % formatting: use fmt(format, ...args)"),
    ("str-length", "WARN", re.compile(r"\.length\(\)"), "String.length() is the .length property in JS (Vector2/3.length() is fine)"),
    ("await-signal", "ERROR",
     re.compile(r"\bawait\s+[\w.()]*\.(timeout|finished|process_frame|physics_frame|ready|frame_post_draw|tree_exited)\s*[;)]"),
     "awaiting a Signal needs .wait(): await sig.wait()"),
    ("callable-call", "WARN", re.compile(r"\b(?!this\b)\w+\.call\((?!\s*['\"`])"),
     "Callable.call(args) is a plain call in JS: cb(args) (GObject.call('name', ...) is fine)"),
    ("callable-bind", "WARN", re.compile(r"\.bind\((?!\s*this\b)"), "Callable.bind(x) appends args: use bindv(cb, x)"),
    ("replace", "WARN", re.compile(r"\.replace\((?!\s*/)"), "GDScript replace() replaces every match: use replaceAll()"),
    ("sort", "WARN", re.compile(r"\.sort\(\s*\)"), "GDScript sort() is numeric for numbers: use gsort()"),
    ("dict-get", "WARN", re.compile(r"\.get\(\s*['\"][^'\"]+['\"]\s*,"), "Dictionary.get(k, def) on a plain object: use dget(d, k, def)"),
    ("dict-keys", "WARN", re.compile(r"\.(keys|values)\(\)"), "Dictionary.keys()/values(): use dkeys(d) / dvalues(d)"),
    ("dict-has", "WARN", re.compile(r"\.has\(\s*['\"]"), "has('key') on a dictionary: use dhas(d, 'key') (fine on arrays)"),
    ("array-find", "WARN", re.compile(r"\.find\(\s*(?!\(|function|\w+\s*=>|['\"])"),
     "Array.find(value) is gfind(value) in JS (String.find is fine)"),
]


def lint_file(path):
    findings = []
    try:
        with open(path, encoding="utf-8") as f:
            lines = f.readlines()
    except OSError as e:
        return [(path, 0, "ERROR", "io", str(e), "")]
    in_block_comment = False
    for i, raw in enumerate(lines, 1):
        line = raw.rstrip("\n")
        stripped = line.strip()
        if in_block_comment:
            if "*/" in stripped:
                in_block_comment = False
            continue
        if stripped.startswith("/*"):
            in_block_comment = "*/" not in stripped
            continue
        if stripped.startswith("//") or stripped.startswith("*"):
            continue
        code = re.sub(r"//.*$", "", line)                      # drop trailing comments
        code_nostr = re.sub(r"'(?:\\.|[^'\\])*'|\"(?:\\.|[^\"\\])*\"|`(?:\\.|[^`\\])*`", "''", code)
        ok = set(re.findall(r"lint-ok:\s*([\w-]+)", line))
        for rule, sev, rx, msg in RULES:
            if rule in ok:
                continue
            target = code if rule in ("gd-format", "dict-get", "dict-has") else code_nostr
            if rx.search(target):
                findings.append((path, i, sev, rule, msg, stripped[:140]))
    return findings


def main(argv):
    targets = argv[1:] or ["web/src/game"]
    files = []
    for t in targets:
        if os.path.isdir(t):
            for root, _dirs, names in os.walk(t):
                files += [os.path.join(root, n) for n in sorted(names) if n.endswith(".js")]
        else:
            files.append(t)
    errors = warns = 0
    for path in files:
        for p, ln, sev, rule, msg, src in lint_file(path):
            print(f"{p}:{ln}: {sev} {rule}: {msg} | {src}")
            if sev == "ERROR":
                errors += 1
            else:
                warns += 1
    print(f"lint_port: {len(files)} files, {errors} errors, {warns} warnings")
    return min(errors, 255)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
