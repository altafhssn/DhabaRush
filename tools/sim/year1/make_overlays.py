"""Builds the year-one overlays (Stage 0 of docs/year-one/build-plan.md) from one table.
Usage (python3 -I): make_overlays.py <variant> <out.json>
  as_designed            the design of 23 Nov as written, on today's prices
  tuned-s30-h100         the tuned year (tuned.json); add -flat, -today, -small, -noad for other away rules
The tuned variants read the month price factors from dials_<tag>.json or dials.json here
(written by autotune.py)."""
import copy
import json
import sys

import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
final = json.load(open(ROOT + "/tools/sim/content10h/design_final.json"))["content"]
eco = json.load(open(ROOT + "/data/economy_v3.json"))

NAMES = ["April", "May", "June", "July", "August", "September", "October", "November", "December", "January", "February", "March"]
FEST = ["Baisakhi", "Loo afternoon", "Monsoon power cut", "Teej", "Raksha Bandhan, 15 August", "Ganesh Chaturthi",
        "Navratri", "Diwali", "Fog night", "Lohri", "Basant Panchami", "Holi"]
HIKE = {"name": "salary hike", "minutes": 10.0}


def base_months():
    m = [dict(name=NAMES[i], festival=FEST[i]) for i in range(12)]
    st2, st3, st4 = ["chai", "tandoor"], ["chai", "tandoor", "lassi"], ["chai", "tandoor", "lassi", "kadai"]
    # what is open, month by month (the design's "New to build" column on today's game)
    m[0].update(stations=st2, grow=1, tables_max=3, waiters_max=2, galla_max=1, sign_max=0, promo=[], watch_max=0, partners=0,
                goals=["level:chai:25", "event"], sinks=[{"name": "Baisakhi bonus", "minutes": 3.0}])
    m[1].update(stations=st3, grow=1, tables_max=3, waiters_max=2, galla_max=1, sign_max=0, promo=[], watch_max=0, partners=0,
                goals=["built:lassi", "tables:3", "event"])
    m[2].update(stations=st3, grow=2, tables_max=3, waiters_max=2, galla_max=1, sign_max=0, promo=[], watch_max=2, partners=0,
                goals=["grow:2", "watch:2", "event"])
    m[3].update(stations=st4, grow=2, tables_max=3, waiters_max=3, galla_max=1, sign_max=1, promo=[], watch_max=2, partners=0,
                goals=["built:kadai", "sign:1", "waiters:3", "paid", "event"], sinks=[{"name": "stay incentive", "minutes": 5.0}])
    m[4].update(stations=st4, grow=2, tables_max=5, waiters_max=3, galla_max=2, sign_max=4, promo=[], watch_max=2, partners=0,
                goals=["tables:5", "gallas:2", "all_dishes", "paid", "event"],
                sinks=[{"name": "Raksha Bandhan bonus", "minutes": 3.0}, HIKE, HIKE])
    m[5].update(stations=st4, grow=2, tables_max=5, waiters_max=3, galla_max=2, sign_max=6, promo=["renovation"], watch_max=2, partners=0,
                goals=["renovated", "paid", "event"], sinks=[HIKE, HIKE], stars=True)
    m[6].update(stations=st4, grow=2, tables_max=8, waiters_max=4, galla_max=2, sign_max=6, promo=["renovation"], watch_max=2, partners=1,
                goals=["tables:8", "waiters:4", "partners:1", "paid", "event"], sinks=[HIKE, HIKE, HIKE])
    m[7].update(stations=st4, grow=2, tables_max=8, waiters_max=4, galla_max=2, sign_max=6, promo=["renovation", "hotel"], rooms_max=1,
                watch_max=2, partners=1, goals=["hotel", "paid", "event"],
                sinks=[{"name": "Diwali bonus", "minutes": 6.0}, HIKE, HIKE, HIKE])
    m[8].update(stations=st4, grow=2, tables_max=8, waiters_max=4, galla_max=2, sign_max=6, promo=["renovation", "hotel"], rooms_max=4,
                watch_max=2, partners=2, goals=["rooms:4", "partners:2", "paid", "event"], sinks=[HIKE, HIKE])
    m[9].update(stations=st4, grow=2, tables_max=8, waiters_max=4, galla_max=2, sign_max=6, promo=["renovation", "hotel", "move"], rooms_max=4,
                watch_max=2, partners=2, goals=["at:nh48", "built:kadai", "paid", "event"], sinks=[HIKE, HIKE])
    m[10].update(stations=st4, grow=2, tables_max=8, waiters_max=4, galla_max=2, sign_max=6, promo=["renovation", "hotel", "move"], rooms_max=4,
                 watch_max=2, partners=3, goals=["at:nh48", "tables:8", "partners:3", "paid", "event"], sinks=[HIKE, HIKE])
    m[11].update(stations=st4, grow=2, tables_max=8, waiters_max=4, galla_max=2, sign_max=6, promo=["renovation", "hotel", "move"], rooms_max=4,
                 watch_max=2, partners=3, goals=["at:nh48", "all_dishes", "paid", "event"],
                 sinks=[{"name": "Holi bonus", "minutes": 3.0}, HIKE, HIKE])
    for x in m:
        x.setdefault("sinks", [])
        x.setdefault("rooms_max", 0)
        x["dial"] = 1.0
        x["level_cap"] = 300
        # the design's "15 minutes of the festival event": guests at the baraat's pace
        x["event"] = {"steps": [12, 24, 36], "rate": 2.4, "start_min": 5.0, "reward_minutes": [2.0, 3.0, 5.0]}
    return m


sys.dont_write_bytecode = True
if HERE not in sys.path:
    sys.path.insert(0, HERE)


def overlay(variant):
    hotel = copy.deepcopy(final["hotel"])
    hotel.update(enabled=True, phase=None, rooms_start=1, rooms_max=4, done="rooms_all")
    mastery = copy.deepcopy(final["mastery"])
    mastery.update(enabled=False)        # switched on by the month that has "stars": true
    for d in (hotel, mastery):
        d.pop("_comment", None)
    months = base_months()
    year = {
        "months": months,
        "galla": {"cap_hours": 2.0, "rate": 0.25, "partner_hours": 2.0, "partner_rate": 0.10, "cap_max": 10.0, "rate_max": 0.55},
        "partner": {"minutes": 60.0, "cut": 0.10, "counters": ["chai", "tandoor", "lassi"]},
        "branch": {"month": 11, "share": 0.25},
        "gift": {"minutes": eco["daily_gift"]["minutes"]},
        "promo_cost": {},
    }
    over = {"_comment": "Year one, " + variant + ". Made for docs/year-one (Stage 0). Read by tools/sim/year1.py only.",
            "offline": {"watch_hours": [3.0, 4.0], "watch_costs": [250.0, 1500.0]},
            "content": {"hotel": hotel, "mastery": mastery, "year": year}}
    if variant == "as_designed":
        pass
    else:
        import tuning
        tuning.apply(variant, over, months, year)
    return over


if __name__ == "__main__":
    json.dump(overlay(sys.argv[1]), open(sys.argv[2], "w"), indent=1)
    print("wrote", sys.argv[2])
