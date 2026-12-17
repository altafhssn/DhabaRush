"""Sets each month's dial so the never-stopping player finishes the month's money goals at
about TARGET minutes. Months are tuned in order (a month's dial does not change the months before).
Usage (python3 -I): Y1_DT=1 autotune.py <target minutes> <variant> [first month]   (about 15 minutes)"""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
sys.dont_write_bytecode = True
sys.path.insert(0, ROOT + "/tools/sim")
sys.path.insert(0, HERE)
import year1 as Y   # noqa: E402
import make_overlays as gen   # noqa: E402

TARGET = float(sys.argv[1]) if len(sys.argv) > 1 else 50.0
VARIANT = sys.argv[2] if len(sys.argv) > 2 else "tuned"
DT = float(os.environ.get("Y1_DT", "2"))
_tag = "_".join(x for x in VARIANT.split("-") if x[0] in "ghs" and x[1:].isdigit())
DIALS = os.path.join(HERE, "dials_" + _tag + ".json") if _tag else os.path.join(HERE, "dials.json")
import tempfile   # noqa: E402
TMPDIR = tempfile.mkdtemp(prefix="year1_")
TMP = os.path.join(TMPDIR, "overlay.json")
RUN = None


def money_min(dials, k):
    """Minutes into month k (0-based) when its last non-live goal held; None if the month did not end."""
    global RUN
    json.dump(dials, open(DIALS, "w"))
    json.dump(gen.overlay(VARIANT), open(TMP, "w"))
    eco, content, hwconf, _ = Y.load(TMP)
    if RUN is None:
        RUN, _i = Y.C.pick_start_run(eco, 40, 0, True)
    m = Y.make_year_model(eco, content, hwconf, RUN, {"ads": True, "dt": DT}, sessions=None)
    end = 60.0 * 60.0 * 80
    m._ad_left = 0.0
    m.m_due += [[s.get("name", "staff"), float(s.get("minutes", 0.0))] for s in m.md().get("sinks", [])]
    while m.t < end and m.year_done is None and len(m.month_log) <= k:
        m.step(m.dt)
        m.act()
        if m.t - m.m_start > 400 * 60.0:
            break
    if len(m.month_log) <= k:
        return None, m
    r = m.month_log[k]
    vals = [v for g, v in r["goal_min"].items() if g not in ("event", "live")]
    return (max(vals) if vals else 0.0), m


dials = json.load(open(DIALS)) if os.path.exists(DIALS) else [1.0] * 12
start = int(sys.argv[3]) - 1 if len(sys.argv) > 3 else 0
for k in range(start, 12):
    lo, hi = math.log(0.11), math.log(20000.0)
    best = None
    for it in range(14):
        mid = (lo + hi) / 2.0
        dials[k] = round(math.exp(mid), 3)
        mm, m = money_min(dials, k)
        if mm is None or mm > TARGET:
            hi = mid
        else:
            lo = mid
        if mm is not None and (best is None or abs(mm - TARGET) < abs(best[0] - TARGET)):
            best = (mm, dials[k])
        if mm is not None and abs(mm - TARGET) <= 1.5:
            break
    if best is None:
        print(f"month {k + 1}: no dial ends the month; open goals:",
              [str(g) for i, g in enumerate(m.md().get('goals', [])) if i not in m.m_goal_t], flush=True)
        break
    dials[k] = best[1]
    print(f"month {k + 1}: dial {best[1]:g} -> money goals at {best[0]:.1f} min", flush=True)
json.dump(dials, open(DIALS, "w"))
print("dials", dials)
