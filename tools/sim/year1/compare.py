"""Runs variants x players and prints one line each.
Usage (python3 -I): compare.py variant[,variant...] [players] [dt]
players: none, NxMIN (1x60, 5x8, 3x20); a trailing ! is a player who never watches an advert."""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
sys.dont_write_bytecode = True
sys.path.insert(0, ROOT + "/tools/sim")
sys.path.insert(0, HERE)
import year1 as Y   # noqa: E402
import make_overlays as gen   # noqa: E402

variants = sys.argv[1].split(",")
players = (sys.argv[2] if len(sys.argv) > 2 else "none,1x60,5x8").split(",")
DT = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
import tempfile   # noqa: E402
TMPDIR = tempfile.mkdtemp(prefix="year1_")
RUN = None
out = {}
print(f"{'variant':<22}{'player':<8}{'months':>7}{'hours':>7}{'days':>6}{'visits':>7}{'min/month lo-hi':>17}{'dry 5-min':>11}{'no buy':>9}{'wait max':>9}{'>5m wait':>9}{'sold out':>9}{'away %':>8}")
for v in variants:
    tmp = os.path.join(TMPDIR, "mx_" + v + ".json")
    over = gen.overlay(v)
    json.dump(over, open(tmp, "w"))
    eco, content, hwconf, _ = Y.load(tmp)
    if RUN is None:
        RUN, _i = Y.C.pick_start_run(eco, 40, 0, True)
    for pl in players:
        ads = not pl.endswith("!")       # "1x60!": a player who never watches an advert
        base = pl.rstrip("!")
        sess = None if base == "none" else Y.C.parse_sessions(base, content)
        m = Y.make_year_model(eco, content, hwconf, RUN, {"ads": ads, "dt": DT}, sessions=sess)
        m.run_year(60.0 * 40)
        r = Y.report(m, v + " " + pl, quiet=True)
        rows = r["months"]
        caps = [md["level_cap"] for md in over["content"]["year"]["months"]]
        atcap = sum(1 for row in rows if row["levels"] and min(row["levels"]) >= caps[row["month"] - 1])
        dry = sum(x["dry_windows"] for x in rows)
        win = sum(x["windows"] for x in rows)
        pm = [x["play_min"] for x in rows] or [0]
        print(f"{v:<22}{pl:<8}{len(rows):>7}{r['play_h']:>7.2f}{r.get('days', 0):>6}{r.get('sittings', 0):>7}"
              f"{min(pm):>9.1f}-{max(pm):<7.1f}{str(dry) + '/' + str(win):>11}{max(x['gap_max_min'] for x in rows) if rows else 0:>8.1f}m"
              f"{max(x['wait_max_min'] for x in rows) if rows else 0:>8.1f}m{sum(x['wait_over_min'] for x in rows):>8.0f}m"
              f"{sum(x['capped_min'] for x in rows):>8.0f}m{100 * r['offline_share']:>7.0f}%", flush=True)
        out[v + "|" + pl] = r
json.dump(out, open(os.path.join(TMPDIR, "compare_last.json"), "w"), indent=1)
print("details:", os.path.join(TMPDIR, "compare_last.json"))
