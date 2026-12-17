"""The tuned variants of the year (called by make_overlays.overlay)."""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
# level goal and cap per month: (goal rule, cap)
LEVELS = [
    (["levels:25"], 40),
    (["built:lassi", "tables:3", "levels:40"], 60),
    (["grow:2", "watch:2", "levels:55"], 70),
    (["built:kadai", "sign:1", "waiters:3", "levels:70"], 85),
    (["tables:5", "gallas:2", "levels:100"], 100),
    (["renovated", "levels:50"], 75),
    (["tables:8", "waiters:4", "partners:1", "levels:100"], 120),
    (["hotel", "levels:140"], 160),
    (["rooms:4", "partners:2", "levels:180"], 200),
    (["at:nh48", "built:kadai", "levels:50"], 75),
    (["at:nh48", "tables:8", "waiters:4", "partners:3", "levels:100"], 130),
    (["at:nh48", "levels:150"], 300),
]
BAND_FROM = [0, 25, 40, 55, 70, 0, 50, 100, 140, 0, 50, 100]
RESET = {5: ("renovated", 100), 9: ("at:nh48", 180)}


def apply(variant, over, months, year):
    parts = variant.split("-")
    for i, md in enumerate(months):
        goals, cap = LEVELS[i]
        md["goals"] = list(goals) + (["paid"] if md.get("sinks") else []) + ["event"]
        md["level_cap"] = cap
        # the festival runs most of the sitting: three steps, the last after about 55 minutes
        md["event"] = {"steps": [24, 60, 126], "rate": 2.4, "start_min": 3.0, "reward_minutes": [2.0, 3.0, 5.0]}
    year["partner"]["minutes"] = 20.0
    # staff payments: a hike is 5 minutes of takings (18 in the year), so that a month's
    # payments stay near half of what a non-stop player takes in that month
    hikes = [0, 0, 0, 0, 2, 2, 2, 3, 2, 2, 2, 3]
    for i, md in enumerate(months):
        keep = [x for x in md["sinks"] if x["name"] != "salary hike"]
        md["sinks"] = keep + [{"name": "salary hike", "minutes": 5.0} for _ in range(hikes[i])]
    year["branch"]["month"] = 10         # the old dhaba sends money from the day of the move
    # the tutorial's protected chai levels are re-priced with the rest (the tutorial is re-cut for the year)
    over.setdefault("difficulty", {})["exempt_levels_below"] = {"chai": 0}
    dials = os.path.join(HERE, "dials_" + "_".join(x for x in parts if x[0] in "ghs" and x[1:].isdigit()) + ".json")
    if not os.path.exists(dials):
        dials = os.path.join(HERE, "dials.json")
    if os.path.exists(dials):
        for i, d in enumerate(json.load(open(dials))):
            months[i]["dial"] = d
    for i, md in enumerate(months):
        md["band_from"] = BAND_FROM[i]
        if i in RESET:
            md["reset"], md["band_pre"] = RESET[i]
            md["dial_pre"] = months[i - 1]["dial"]
    # the Family Dhaba, the hotel and the move: about 6, 5 and 6 minutes of a non-stop player's takings
    year["promo_cost"] = {"renovation": 1.2, "hotel": 4.0, "move": 2.3}
    for x in parts:            # sNN: inside a month's band each level costs NN tenths of a percent more again
        if x[0] == "s" and x[1:].isdigit():
            year["steep"] = 1.0 + int(x[1:]) / 1000.0
    for x in parts:            # gNN: level prices rise NN tenths of a percent a level; hNN: limit = goal + NN levels
        if x[0] == "g" and x[1:].isdigit():
            for sid in ("chai", "tandoor", "lassi", "kadai"):
                over.setdefault("stations", {}).setdefault(sid, {})["level_cost_growth"] = 1.0 + int(x[1:]) / 1000.0
        if x[0] == "h" and x[1:].isdigit():
            for i, md in enumerate(months):
                goal = max([int(g.split(":")[-1]) for g in md["goals"] if g.split(":")[0] in ("level", "levels", "counters_level")] + [100 if "all_dishes" in md["goals"] else 0])
                md["level_cap"] = min(300, goal + int(x[1:]))
    if "loose" in parts:       # level limits only where the game has them (Lv 100 before the Family Dhaba, Lv 300)
        for i, md in enumerate(months):
            md["level_cap"] = 100 if i < 5 else 300
    if "today" in parts:       # away pay exactly as the game has it now: a quarter for 2 hours, no upgrades
        year["galla"].update(partner_hours=0.0, partner_rate=0.0, cap_max=2.0, rate_max=0.25)
        for md in months:
            md["watch_max"] = 0
            md["goals"] = [g for g in md["goals"] if not g.startswith("watch")]
    if "small" in parts:       # an eighth for up to 4 hours
        year["galla"].update(rate=0.125, partner_hours=0.0, partner_rate=0.0, cap_max=4.0, rate_max=0.125)
    if "noad" in parts:        # no x2 advert on the away pay
        over.setdefault("offline", {})["ad_mult"] = 1.0
    if "flat" in parts:        # away pay: the CHOWKIDAR's 3 h and 4 h only, a quarter throughout
        year["galla"].update(partner_hours=0.0, partner_rate=0.0, cap_max=4.0, rate_max=0.25)
    if "hours" in parts:       # partners add hours (to 10 h) but not rate
        year["galla"].update(partner_hours=2.0, partner_rate=0.0, cap_max=10.0, rate_max=0.25)
