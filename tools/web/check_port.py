#!/usr/bin/env python3
"""Checks ported game modules before the whole game can run.

    python3 tools/web/check_port.py web/src/game/v3/world/sim.js [more files or folders]

For each file:
  1. syntax: JavaScriptCore's checkModuleSyntax (no imports resolved);
  2. imports: every name imported from gd/index.js must be a barrel export
     (web/src/gd/EXPORTS.txt; refresh it with --refresh-exports), and every
     import of a game module must point at a path listed in web/docs/PORT_MAP.md
     and, if that file exists already, at a name it exports;
  3. tools/web/lint_port.py (errors fail, warnings are listed).
Exit code: number of failing files.
"""
import os
import re
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
JSC = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc"
GD = os.path.join(ROOT, "web/src/gd")
EXPORTS = os.path.join(GD, "EXPORTS.txt")
PORT_MAP = os.path.join(ROOT, "web/docs/PORT_MAP.md")
LINT = os.path.join(ROOT, "tools/web/lint_port.py")

IMPORT_RX = re.compile(r"import\s*(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*(?:\*\s+as\s+\w+\s*)?from\s*['\"]([^'\"]+)['\"]", re.S)
EXPORT_RX = re.compile(r"^export\s+(?:default\s+)?(?:async\s+)?(?:class|function\*?|const|let|var)\s+([A-Za-z_$][\w$]*)", re.M)
EXPORT_LIST_RX = re.compile(r"^export\s*\{([^}]*)\}", re.M)


def refresh_exports():
    """Links gd/index.js in JSC (bare 'three' rewritten) and writes its export names."""
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "web")
        os.makedirs(os.path.join(out, "src/gd"))
        os.makedirs(os.path.join(out, "lib/addons/loaders"))
        os.makedirs(os.path.join(out, "lib/addons/utils"))

        def fix(src, dst):
            s = open(src, encoding="utf-8").read()
            s = s.replace("from 'three'", "from '%s/lib/three.module.js'" % out)
            s = s.replace("from 'three/addons/", "from '%s/lib/addons/" % out)
            open(dst, "w", encoding="utf-8").write(s)

        for f in os.listdir(GD):
            if f.endswith(".js"):
                fix(os.path.join(GD, f), os.path.join(out, "src/gd", f))
        for f in ("three.module.js", "three.core.js"):
            fix(os.path.join(ROOT, "web/lib", f), os.path.join(out, "lib", f))
        fix(os.path.join(ROOT, "web/lib/addons/loaders/GLTFLoader.js"), os.path.join(out, "lib/addons/loaders/GLTFLoader.js"))
        for f in ("BufferGeometryUtils.js", "SkeletonUtils.js"):
            fix(os.path.join(ROOT, "web/lib/addons/utils", f), os.path.join(out, "lib/addons/utils", f))
        shim = os.path.join(ROOT, "web/tests/jsc_shim.js")
        probe = os.path.join(tmp, "probe.js")
        open(probe, "w").write(
            ("import '%s';\n" % shim if os.path.exists(shim) else "") +
            "import * as G from '%s/src/gd/index.js';\nprint(Object.keys(G).sort().join('\\n'));\n" % out)
        r = subprocess.run([JSC, "-m", probe], capture_output=True, text=True)
        if r.returncode != 0 or "Exception" in r.stdout + r.stderr:
            sys.exit("barrel failed to link:\n" + r.stdout[-2000:] + r.stderr[-2000:])
        names = [n for n in r.stdout.split("\n") if n.strip()]
        open(EXPORTS, "w").write("\n".join(names) + "\n")
        print("EXPORTS.txt: %d names" % len(names))


def port_map_paths():
    paths = set()
    for line in open(PORT_MAP, encoding="utf-8"):
        m = re.match(r"\|\s*scripts/\S+\s*\|\s*(web/src/game/\S+\.js)\s*\|", line)
        if m:
            paths.add(os.path.join(ROOT, m.group(1)))
    for extra in ("autoload.js", "registry.js"):
        paths.add(os.path.join(ROOT, "web/src/game", extra))
    return paths


def module_exports(path):
    s = open(path, encoding="utf-8").read()
    names = set(EXPORT_RX.findall(s))
    for m in EXPORT_LIST_RX.finditer(s):
        for part in m.group(1).split(","):
            part = part.strip()
            if part:
                names.add(part.split(" as ")[-1].strip())
    if re.search(r"^export\s+default\b", s, re.M):
        names.add("default")
    return names


def check_syntax(files):
    script = "".join(
        "try { checkModuleSyntax(read(%r)); } catch (e) { print('SYNTAX %s: ' + e); }\n" % (f, f) for f in files)
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False) as t:
        t.write(script)
    r = subprocess.run([JSC, t.name], capture_output=True, text=True)
    os.unlink(t.name)
    bad = {}
    for line in (r.stdout + r.stderr).splitlines():
        m = re.match(r"SYNTAX (.+?): (.*)", line)
        if m:
            bad[m.group(1)] = m.group(2)
    return bad


def main(argv):
    args = argv[1:]
    if "--refresh-exports" in args:
        refresh_exports()
        args = [a for a in args if a != "--refresh-exports"]
        if not args:
            return 0
    if not os.path.exists(EXPORTS):
        refresh_exports()
    barrel = set(open(EXPORTS).read().split())
    known = port_map_paths()
    files = []
    for t in args or ["web/src/game"]:
        t = os.path.abspath(t)
        if os.path.isdir(t):
            for root, _d, names in os.walk(t):
                files += [os.path.join(root, n) for n in sorted(names) if n.endswith(".js")]
        else:
            files.append(t)
    syntax = check_syntax(files)
    failing = 0
    for f in files:
        rel = os.path.relpath(f, ROOT)
        problems = []
        if f in syntax:
            problems.append("syntax: " + syntax[f])
        src = open(f, encoding="utf-8").read()
        for default_name, names, spec in IMPORT_RX.findall(src):
            target = os.path.normpath(os.path.join(os.path.dirname(f), spec)) if spec.startswith(".") else None
            wanted = [n.strip().split(" as ")[0].strip() for n in names.split(",") if n.strip()]
            if default_name:
                wanted.append("default")
            if target is None:
                if spec != "three" and not spec.startswith("three/"):
                    problems.append("import from bare '%s'" % spec)
                continue
            if target == os.path.join(GD, "index.js"):
                for n in wanted:
                    if n != "default" and n not in barrel:
                        problems.append("'%s' is not exported by gd/index.js" % n)
            elif target.startswith(os.path.join(ROOT, "web/src/game")):
                if target not in known:
                    problems.append("imports %s, which is not in PORT_MAP.md" % os.path.relpath(target, ROOT))
                elif os.path.exists(target):
                    have = module_exports(target)
                    for n in wanted:
                        if n not in have:
                            problems.append("'%s' is not exported by %s" % (n, os.path.relpath(target, ROOT)))
            elif target.startswith(GD):
                problems.append("import game code from gd/index.js, not %s" % os.path.relpath(target, ROOT))
        lint = subprocess.run([sys.executable, LINT, f], capture_output=True, text=True)
        lint_lines = [l for l in lint.stdout.splitlines() if ": ERROR " in l or ": WARN " in l]
        errs = [l for l in lint_lines if ": ERROR " in l]
        problems += ["lint " + l.split(": ", 1)[1] for l in errs]
        warns = len(lint_lines) - len(errs)
        status = "FAIL" if problems else "ok"
        if problems:
            failing += 1
        print("%-4s %s%s" % (status, rel, " (%d lint warnings)" % warns if warns else ""))
        for p in problems:
            print("     " + p)
    print("check_port: %d files, %d failing" % (len(files), failing))
    return min(failing, 255)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
