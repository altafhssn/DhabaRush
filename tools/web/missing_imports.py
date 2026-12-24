#!/usr/bin/env python3
"""Runtime helpers (web/src/gd) used in web/src/game without an import.

lint_port.py and check_port.py cannot see a call to a helper that was never imported:
it only fails when that line runs (23 Dec 2026: the WELCOME BACK card's str, the
move's mini). Run after every port:  python3 -I tools/web/missing_imports.py
Exit code 1 when something is missing."""
import glob
import os
import re
import sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")) + "/"
OK = {"Math", "String", "Object"}


def exported():
    out = set()
    for f in glob.glob(ROOT + "web/src/gd/*.js"):
        s = open(f).read()
        out |= set(re.findall(r"^export (?:async )?(?:function|const|let|class) (\w+)", s, re.M))
        for m in re.findall(r"export \{([^}]*)\}", s):
            out |= {x.split(" as ")[-1].strip() for x in m.split(",") if x.strip()}
    return out


def main():
    helpers = exported()
    bad = 0
    files = sorted(glob.glob(ROOT + "web/src/game/**/*.js", recursive=True))
    for f in files:
        s = open(f).read()
        imp = set()
        for m in re.findall(r"import (?:(\w+),? ?)?(?:\{([^}]*)\})? ?from", s):
            if m[0]:
                imp.add(m[0])
            imp |= {x.split(" as ")[-1].strip() for x in m[1].split(",")}
        b = re.sub(r"/\*.*?\*/", "", s, flags=re.S)
        b = re.sub(r"//.*", "", b)
        b = re.sub(r"`(?:\\.|[^`\\])*`", '""', b)   # shader code
        b = re.sub(r"'(?:\\.|[^'\\\n])*'|\"(?:\\.|[^\"\\\n])*\"", '""', b)
        b = re.sub(r"import [^;]*;", "", b)
        used = set(re.findall(r"(?<![\w.$#])([A-Za-z_]\w*)(?=\s*[(.])", b))
        used |= set(re.findall(r"(?<![\w.$#])([A-Z][A-Z0-9_]+)\b", b))
        loc = set(re.findall(r"(?:const|let|var|function|class) (\w+)", b))
        loc |= set(re.findall(r"^\s*(?:static |async |get |set )*(\w+)\([^)]*\) \{", b, re.M))
        for m in re.findall(r"(?:const|let) \{([^}]*)\} =", b):
            loc |= {x.split(":")[-1].strip() for x in m.split(",")}
        miss = sorted((used & helpers) - imp - loc - OK)
        if miss:
            bad += 1
            print("%s: %s" % (f[len(ROOT):], ", ".join(miss)))
    print("missing_imports: %d files, %d with a missing import" % (len(files), bad))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
