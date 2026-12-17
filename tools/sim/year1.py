#!/usr/bin/env python3
"""year1.py - Stage 0 paper test for docs/year-one/build-plan.md; not used by the game.

Models the agreed 12-month year (design of 23 Nov 2026) on top of the content
prototype (tools/sim/content10h.py, itself on tools/sim/pacing_v3.py). It never
writes into data/ and changes neither of those files.

What it adds (all numbers in the overlay, tools/sim/year1/<name>.json, under
content.year):
  months: a list of 12. Each month says what is open in it:
    name, festival;
    stations [ids that may be built], grow (highest growth stage: 1 shack,
    2 dhaba), level_cap, tables_max, waiters_max, galla_max, sign_max,
    promo [promotion kinds that may be bought: renovation, hotel, move],
    rooms_max (hotel), watch_max (CHOWKIDAR levels), partners (junior partners
    by the end of the month, each paid for when affordable), stars (true:
    recipe stars start in this month and stay on);
    band_from (levels above it cost x year.steep each, on top of today's
    price), reset (a rule, for a month with a rebuild: until it holds the
    band starts at band_pre and the dial is dial_pre, last month's);
    dial (x every dialled cost bought in this month and the hotel's rooms;
    the stand-in for re-priced level bands and builds; a promotion's price is
    set by promo_cost alone unless year.dial_promos is true);
    goals: the month ends when every goal holds. A goal is a rule of
    content10h (all_dishes, renovated, hotel, rooms:N, counters_level:L,
    stars:N) or one of: built:<id>, level:<id>:<L>, levels:L (every counter
    the month allows), tables:N, waiters:N,
    gallas:N, sign:N, grow:N, at:<highway>, watch:N, partners:N, paid (every
    staff payment of the month is paid), event (the festival's last step),
    live (the month's live serves);
    live_serves: travellers served with the game open in this month;
    event {steps [guests], rate (guests a minute of play), start_min,
    reward_minutes [per step]}: the festival guest track (baraat machinery);
    sinks [{name, minutes}]: staff payments, each `minutes` of the reward rate
    (takings), paid as soon as the cash is there.
  galla {cap_hours, rate, partner_hours, partner_rate, cap_max, rate_max}:
    the away rule. The CHOWKIDAR (offline.watch_hours / watch_costs) replaces
    cap_hours level by level; each partner adds partner_hours and partner_rate.
  partner {minutes (the one-off, in minutes of takings), cut (share of the
    partner's counter sales), counters [whose counter, in order]}.
  branch {month (1-based), share}: after the move, the old dhaba pays `share`
    of its takings a minute at the move, with the game open and (by the away
    rule) closed.
  gift {minutes [7]}: the daily gift / morning salaam, minutes of takings.
  promo_cost {renovation, hotel, move}: x on that promotion's cost.

What it does NOT model (said in the result too):
  - time spent reading: the dhaba keeps running under Rani's lines and the
    staff cards, so they add no minutes here;
  - loyalty effects (5 % speed at 3 hearts, 5 % tips at 4): under 10 % of
    takings in all;
  - a festival's own rules (30 kulhads in 3 minutes, no onion): only the
    number of guests to serve and how fast they come;
  - players who fail or skip things. The bot always takes the x2 away advert
    and every wall advert until the cap.

Players: --sessions none (never stops, no away pay), or NxMIN a day (1x60,
5x8, 3x20), as content10h.

Usage (python3 -I):
  year1.py --overlay tools/sim/year1/as_designed.json [--sessions 1x60]
           [--max-hours 40] [--dt 1] [--set PATH=JSON] [--quiet] [--log]
"""
import argparse
import copy
import json
import math
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
import content10h as C                  # noqa: E402

P = C.P
YEAR_TOKENS = ("built", "level", "levels", "tables", "waiters", "gallas", "sign", "grow", "at", "watch",
               "partners", "paid", "event", "live")
DEFAULT_YEAR = {
    "months": [],
    "galla": {"cap_hours": 2.0, "rate": 0.25, "partner_hours": 0.0, "partner_rate": 0.0,
              "cap_max": 99.0, "rate_max": 1.0},
    "partner": {"minutes": 60.0, "cut": 0.10, "counters": ["chai", "tandoor", "lassi"]},
    "branch": {"month": None, "share": 0.0},
    "gift": {"minutes": []},
    "promo_cost": {},
}


class YearGame(C.C10Game):
    """C10Game + the month's locks."""

    def __init__(self, eco, content):
        self.y = content["year"]
        self.month = 0
        super().__init__(eco, content)

    def md(self):
        ms = self.y["months"]
        return ms[min(self.month, len(ms) - 1)]

    def can_build(self, sid):
        if sid not in self.md().get("stations", []):
            return False
        return super().can_build(sid)

    def waiters_max(self):
        return min(super().waiters_max(), int(self.md().get("waiters_max", 99)))

    def tables_max(self):
        return min(super().tables_max(), int(self.md().get("tables_max", 99)))

    def sign_max(self):
        return min(super().sign_max(), int(self.md().get("sign_max", 99)))

    def sign_unlocked(self):
        return int(self.md().get("sign_max", 99)) > 0 and super().sign_unlocked()

    def dhaba_build(self):
        cost, dur, ok = super().dhaba_build()
        return cost, dur, ok and int(self.md().get("grow", 2)) >= 2

    # level prices inside the month's band: today's price x the month's dial x `steep` for
    # every level above the band's first level (so extra money buys few extra levels)
    def level_cost(self, sid):
        base = super().level_cost(sid)
        steep = float(self.y.get("steep", 1.0))
        over = self.st[sid]["level"] - int(getattr(self, "band_from", 0))
        return base * steep ** over if steep != 1.0 and over > 0 else base

    # the month's dial also prices the hotel's rooms (they sit outside the dialled getters)
    def room_cost(self, h):
        return super().room_cost(h) * float(getattr(self, "month_dial", 1.0))

    def room_level_cost(self, h, lvl):
        return super().room_level_cost(h, lvl) * float(getattr(self, "month_dial", 1.0))


class YearModel(C.C10Model):
    """C10Model + months: locks, goals, the festival track, staff payments, the
    galla rule, partners, the branch, the dhaba's growth, and a month report."""

    def __init__(self, g, content, hwconf, **kw):
        self.y = content["year"]
        self.m_start = 0.0
        self.m_serves = 0.0
        self.m_event = {"guests": 0.0, "steps": 0}
        self.m_goal_t = {}
        self.m_capped = 0.0              # seconds with nothing on sale at all
        self.m_wait = 0.0                # seconds since something was last affordable
        self.m_wait_max = 0.0
        self.m_wait_over = 0.0           # seconds spent past 5 minutes of waiting
        self.m_due = []                  # [name, minutes] staff payments still to pay
        self.m_sess0 = 0
        self.month_log = []
        self.year_done = None
        self.watch = 0
        self.partners = 0
        self.partner_paid_t = []
        self.branch_rate = 0.0
        self.branch_paid = 0.0
        self.sink_paid = 0.0
        self.gift_paid = 0.0
        self.gift_day = -1
        self.gift_n = 0
        self._last_sales = 0.0
        self.offline_paid = 0.0
        self._orig = {"galla_max": int(g.e["galla"]["max"]),
                      "max_level": {s: int(g.e["stations"][s]["max_level"]) for s in g.station_ids()}}
        self._hw_dial = float(g.cost_mult)
        super().__init__(g, content, hwconf, **kw)
        self._last_sales = g.sales_sum
        self.apply_month()

    # ---------------------------------------------------------- the month's state
    def md(self):
        return self.g.md()

    def apply_month(self):
        g, e, md = self.g, self.g.e, self.md()
        cap = int(md.get("level_cap", 9999))
        for s in g.station_ids():
            e["stations"][s]["max_level"] = min(self._orig["max_level"][s], cap)
        e["galla"]["max"] = min(self._orig["galla_max"], int(md.get("galla_max", 99)))
        reset = md.get("reset")          # a month with a rebuild: until it, last month's prices go on
        before = bool(reset) and not self.rule_ok(reset)
        g.month_dial = float(md.get("dial_pre", 1.0)) if before else float(md.get("dial", 1.0))
        g.cost_mult = self._hw_dial * g.month_dial
        g.band_from = int(md.get("band_pre", 0)) if before else int(md.get("band_from", 0))
        if g.hotel is not None:
            g.hotel["conf"]["rooms_max"] = min(int(self.c["hotel"].get("rooms_max", 1)), int(md.get("rooms_max", 99)))
        if md.get("stars") and not self.c["mastery"].get("enabled"):
            self.c["mastery"]["enabled"] = True      # recipe stars start in this month
            self.refresh_factors()
        self.apply_galla()
        C.reset_caches()

    def apply_galla(self):
        e, ga = self.g.e, self.y["galla"]
        hours = float(ga.get("cap_hours", 2.0))
        wh = e.get("offline", {}).get("watch_hours", [])
        if self.watch > 0 and wh:
            hours = float(wh[min(self.watch, len(wh)) - 1])
        hours += float(ga.get("partner_hours", 0.0)) * self.partners
        rate = float(ga.get("rate", 0.25)) + float(ga.get("partner_rate", 0.0)) * self.partners
        e["offline"]["cap_hours"] = min(hours, float(ga.get("cap_max", 99.0)))
        e["offline"]["rate"] = min(rate, float(ga.get("rate_max", 1.0)))

    def hotel_open(self, hc):
        hc = copy.deepcopy(hc)
        hc["rooms_max"] = min(int(hc.get("rooms_max", 1)), int(self.md().get("rooms_max", 99)))
        hc["rooms_start"] = min(int(hc.get("rooms_start", 1)), hc["rooms_max"])
        super().hotel_open(hc)

    def next_build(self):
        s = super().next_build()
        return s if s is not None and s in self.md().get("stations", []) else None

    def next_promotion(self):
        nxt = super().next_promotion()
        if nxt is None:
            return None
        nxt = dict(nxt)
        nxt["cost"] = nxt["cost"] * float(self.y.get("promo_cost", {}).get(nxt["kind"], 1.0)) \
            * (float(self.md().get("dial", 1.0)) if self.y.get("dial_promos", False) else 1.0)
        if nxt["kind"] not in self.md().get("promo", []):
            nxt["unlocked"] = False
        return nxt

    def promote(self, nxt):
        was = self.real_per_min()
        super().promote(nxt)
        if nxt["kind"] == "move":
            self._hw_dial = float(self.hwc().get("cost_mult", 1.0))
            self.branch_rate = was * float(self.y.get("branch", {}).get("share", 0.0) or 0.0)
        self.apply_month()               # a move re-reads the station blocks; the caps go back on

    # ---------------------------------------------------------- rules
    def rule_ok(self, rule):
        toks = list(rule) if isinstance(rule, list) else [x.strip() for x in str(rule).split("+") if x.strip()]
        rest = []
        g = self.g
        for t in toks:
            name, _, arg = t.partition(":")
            if name not in YEAR_TOKENS:
                rest.append(t)
                continue
            if name == "built":
                ok = g.st[arg]["built"]
            elif name == "level":
                sid, _, lv = arg.partition(":")
                ok = g.st[sid]["built"] and g.st[sid]["level"] >= int(lv)
            elif name == "levels":      # every counter the month allows: built and at this level
                ok = all(g.st[s]["built"] and g.st[s]["level"] >= int(arg) for s in self.md().get("stations", []))
            elif name == "tables":
                ok = g.tables >= int(arg)
            elif name == "waiters":
                ok = len(g.waiters) >= int(arg)
            elif name == "gallas":
                ok = len(g.gallas) >= int(arg)
            elif name == "sign":
                ok = g.sign >= int(arg)
            elif name == "grow":
                ok = g.grow >= int(arg)
            elif name == "at":
                ok = g.location == arg
            elif name == "watch":
                ok = self.watch >= int(arg)
            elif name == "partners":
                ok = self.partners >= int(arg)
            elif name == "paid":
                ok = not self.m_due
            elif name == "event":
                ok = self.m_event["steps"] >= len(self.md().get("event", {}).get("steps", []))
            else:   # live
                ok = self.m_serves >= float(self.md().get("live_serves", 0.0))
            if not ok:
                return False
        return super().rule_ok(rest) if rest else True

    # ---------------------------------------------------------- the bot
    def act(self):
        g, e, t = self.g, self.g.e, self.t
        hold = 0.0
        # the dhaba's growth (pacing_v3 SeatedModel.act; content10h's act leaves it out)
        if g.grow < 2:
            if self.grow_open_at is not None:
                if t >= self.grow_open_at - 1e-9:
                    g.grow = 2
                    self.grow_open_at = None
                    self.grow_marks["opened"] = t
                    self.log("DHABA OPEN")
                    C.reset_caches()
            else:
                cost, dur, ok = g.dhaba_build()
                if ok:
                    if g.cash >= cost:
                        g.cash -= cost
                        self.grow_marks["bought"] = t
                        self.grow_open_at = t + dur
                        self._rec("build", "dhaba", cost)
                        self.log(f"DHABA BOUGHT ({P.rupees(cost)})")
                    else:
                        hold = cost
        # staff payments, the partner, the CHOWKIDAR: the cheapest one first, saved for
        wants = []
        for i, (name, mins) in enumerate(self.m_due):
            wants.append((g.reward_rate() * mins, "sink", i))
        if self.partners < int(self.md().get("partners", 0)):
            wants.append((g.reward_rate() * float(self.y["partner"].get("minutes", 60.0)), "partner", None))
        wc = e.get("offline", {}).get("watch_costs", [])
        if self.watch < min(int(self.md().get("watch_max", 0)), len(wc)):
            wants.append((float(wc[self.watch]) * P.Game.dial(g), "watch", None))   # the month dial leaves it alone
        # things the month's goals ask for that the base bot buys only when they pay
        # back (a table set, a waiter, a cashier, a signboard level)
        for rule in self.md().get("goals", []):
            for tok in ([rule] if isinstance(rule, str) else rule):
                for part in str(tok).split("+"):
                    name, _, arg = part.strip().partition(":")
                    if name == "built" and not g.st[arg]["built"] and g.can_build(arg):
                        wants.append((g.build_cost(arg), "build", arg))
                    elif name == "tables" and g.tables < min(int(arg), g.tables_max()):
                        wants.append((g.table_cost(), "table", None))
                    elif name == "waiters" and len(g.waiters) < min(int(arg), g.waiters_max()):
                        wants.append((g.waiter_hire_cost(), "waiter_hire", None))
                    elif name == "gallas" and len(g.gallas) < min(int(arg), int(e["galla"]["max"])):
                        wants.append((g.galla_hire_cost(), "galla_hire", None))
                    elif name == "sign" and g.sign < min(int(arg), g.sign_max()) and g.sign_unlocked():
                        wants.append((g.sign_cost(), "sign", None))
        if wants and not hold:
            cost, kind, i = min(wants, key=lambda w: w[0])
            if g.cash >= cost:
                if kind in ("table", "waiter_hire", "galla_hire"):
                    g.buy(kind)
                    kind = None
                elif kind == "build":
                    g.buy("build", i)
                    self.built_at[i] = t
                    kind = None
                elif kind == "sign":
                    g.cash -= cost
                    g.sign += 1
                    self.sign_log.append((t, g.stage, g.sign, cost))
                    self._rec("sign", g.sign, cost)
                    C.reset_caches()
                    kind = None
                else:
                    g.cash -= cost
                if kind is None:
                    pass
                elif kind == "sink":
                    self.sink_paid += cost
                    self._rec("staff", self.m_due.pop(i)[0], cost)
                elif kind == "partner":
                    self.partners += 1
                    self.partner_paid_t.append(t)
                    self._rec("partner", self.partners, cost)
                    self.apply_galla()
                else:
                    self.watch += 1
                    self._rec("watch", self.watch, cost)
                    self.apply_galla()
            else:
                hold = cost
        saved = min(g.cash, hold)
        g.cash -= saved
        n0 = len(self.purchases)
        super().act()
        g.cash += saved
        # was there anything to buy? (the pass mark: something affordable every 3 to 5 minutes)
        costs = self.shop()
        if not costs:
            self.m_capped += self.dt
        if len(self.purchases) > n0 or (costs and min(costs) <= g.cash):
            self.m_wait = 0.0
        else:
            self.m_wait += self.dt
            self.m_wait_max = max(self.m_wait_max, self.m_wait)
            if self.m_wait > C.WINDOW_S:
                self.m_wait_over += self.dt
        self.year_tick()

    def shop(self):
        """Prices of everything on sale now that the bot buys: levels, tables, waiters, the cashier,
        the signboard, builds, the promotion, the month's own payments. (Cooks and speed are left
        out: the bot buys them only when a counter is the bottleneck.)"""
        g, e = self.g, self.g.e
        out = []
        for sid in g.built():
            if g.st[sid]["level"] < int(g.sdef(sid)["max_level"]):
                out.append(g.level_cost(sid))
        if g.tables < g.tables_max():
            out.append(g.table_cost())
        if len(g.waiters) < g.waiters_max():
            out.append(g.waiter_hire_cost())
        if len(g.gallas) < int(e["galla"]["max"]):
            out.append(g.galla_hire_cost())
        if g.sign_unlocked() and g.sign < g.sign_max():
            out.append(g.sign_cost())
        nb = self.next_build()
        if nb is not None and g.can_build(nb):
            out.append(g.build_cost(nb))
        for name, mins in self.m_due:
            out.append(g.reward_rate() * mins)
        nxt = self.next_promotion()
        if nxt is not None and nxt.get("unlocked"):
            out.append(nxt["cost"])
        return out

    def year_tick(self):
        g, md, dt = self.g, self.md(), self.dt
        if self.year_done is not None:
            return
        self.m_serves += self.arrivals() * dt / 60.0
        # the partners' cut of their counters' sales
        earned = g.sales_sum - self._last_sales
        self._last_sales = g.sales_sum
        if self.partners and earned > 0:
            inc = {s: g.station_income(s) for s in g.built()}
            tot = sum(inc.values())
            if tot > 0:
                who = self.y["partner"].get("counters", [])[:self.partners]
                g.cash -= earned * float(self.y["partner"].get("cut", 0.0)) * sum(inc.get(s, 0.0) for s in who) / tot
        # the branch, with the game open
        if self.branch_rate > 0 and self.month + 1 >= int(self.y["branch"].get("month") or 99):
            pay = self.branch_rate * dt / 60.0
            g.cash += pay
            g.lifetime += pay
            self.branch_paid += pay
        # the festival guest track
        ev = md.get("event")
        if ev and self.t - self.m_start >= float(ev.get("start_min", 0.0)) * 60.0:
            steps = ev.get("steps", [])
            st = self.m_event
            if st["steps"] < len(steps):
                n = float(ev.get("rate", 2.4)) * dt / 60.0
                st["guests"] += n
                bill = n * g.basket()
                g.cash += bill
                g.sales_sum += bill
                g.lifetime += bill
                self._last_sales = g.sales_sum
                while st["steps"] < len(steps) and st["guests"] >= float(steps[st["steps"]]):
                    k = st["steps"]
                    rm = ev.get("reward_minutes", [])
                    r = P.nice(g.reward_rate() * float(rm[k] if k < len(rm) else 0.0))
                    g.add_reward(r, "festival")
                    st["steps"] += 1
                    self.fresh_events.append((self.t, "festival"))
        # the month's goals
        # (a goal a promotion undoes, such as a level after the renovation, has to be met again:
        # every goal must hold at the same moment; m_goal_t keeps when each last became true)
        done = True
        for k, rule in enumerate(md.get("goals", [])):
            if self.rule_ok(rule):
                self.m_goal_t.setdefault(k, self.t)
            else:
                self.m_goal_t.pop(k, None)
                done = False
        if done:
            self.end_month()

    def end_month(self):
        md = self.md()
        t0, t1 = self.m_start, self.t
        buys = [p[0] for p in self.purchases if t0 <= p[0] <= t1]
        pts = [t0] + buys + [t1]
        gaps = [b - a for a, b in zip(pts, pts[1:])]
        dry = 0
        w = t0
        while w + C.WINDOW_S <= t1 + 1e-9:
            if not any(w <= b < w + C.WINDOW_S for b in buys):
                dry += 1
            w += C.WINDOW_S
        goals = md.get("goals", [])
        last = max(self.m_goal_t, key=lambda k: self.m_goal_t[k]) if self.m_goal_t else None
        rec = {"month": self.g.month + 1, "name": md.get("name", ""), "start": t0, "end": t1, "play_min": (t1 - t0) / 60.0,
               "buys": len(buys), "gap_max_min": max(gaps) / 60.0 if gaps else 0.0, "dry_windows": dry,
               "windows": int((t1 - t0) // C.WINDOW_S),
               "goal_min": {str(goals[k]): (self.m_goal_t[k] - t0) / 60.0 for k in sorted(self.m_goal_t)},
               "last_goal": str(goals[last]) if last is not None else "",
               "levels": [self.g.st[s]["level"] for s in self.g.station_ids() if self.g.st[s]["built"]],
               "capped_min": self.m_capped / 60.0, "wait_max_min": self.m_wait_max / 60.0,
               "wait_over_min": self.m_wait_over / 60.0,
               "cash_end_min": self.g.cash / max(1e-9, self.real_per_min()),
               "real_per_min": self.real_per_min(), "unpaid": len(self.m_due)}
        if self.sess:
            rec["day"] = self.day() + 1
            rec["sittings"] = self.s_idx - self.m_sess0 + 1
        self.month_log.append(rec)
        self.log(f"MONTH {rec['month']} {rec['name']} done in {rec['play_min']:.1f} min")
        if self.g.month + 1 >= len(self.y["months"]):
            self.year_done = self.t
            return
        self.g.month += 1
        self.m_start = self.t
        self.m_serves = 0.0
        self.m_event = {"guests": 0.0, "steps": 0}
        self.m_goal_t = {}
        self.m_capped = self.m_wait = self.m_wait_max = self.m_wait_over = 0.0
        self.m_sess0 = self.s_idx if self.sess else 0
        self.m_due += [[s.get("name", "staff"), float(s.get("minutes", 0.0))] for s in self.md().get("sinks", [])]
        self.apply_month()

    # ---------------------------------------------------------- coming back
    def session_tick(self):
        k = self.s_idx
        super().session_tick()
        if self.s_idx == k:
            return
        g, e = self.g, self.g.e
        last = self.session_log[-1]
        away = last["away_h"] * 3600.0
        self.offline_paid += last["offline"]
        od = e.get("offline", {})
        if self.grow_open_at is not None:
            self.grow_open_at = max(self.t, self.grow_open_at - away)      # builds finish while away
        if self.branch_rate > 0 and self.month + 1 >= int(self.y["branch"].get("month") or 99) \
                and away >= float(od.get("min_away_s", 60.0)):
            pay = self.branch_rate * float(od.get("rate", 0.25)) * min(away, float(od.get("cap_hours", 2.0)) * 3600.0) / 60.0
            g.add_reward(pay, "branch_offline")
            self.branch_paid += pay
        mins = self.y.get("gift", {}).get("minutes", [])
        day = self.day()
        if mins and day != self.gift_day:
            self.gift_day = day
            r = P.nice(g.reward_rate() * float(mins[self.gift_n % len(mins)]))
            self.gift_n += 1
            g.add_reward(r, "gift")
            self.gift_paid += r

    @property
    def month(self):
        return self.g.month

    def run_year(self, max_minutes, every_min=30.0):
        end = max_minutes * 60.0
        self._ad_left = 0.0
        nxt_tl = 0.0
        self.m_due += [[s.get("name", "staff"), float(s.get("minutes", 0.0))] for s in self.md().get("sinks", [])]
        while self.t < end - 1e-9 and self.year_done is None:
            if self.sess:
                self.session_tick()
            self.step(self.dt)
            if self.sess:
                self.baraat_tick(self.dt)
            self.act()
            if self.t >= nxt_tl - 1e-9:
                self.timeline.append(self.tl_snap())
                nxt_tl += every_min * 60.0


# =============================================================== setup
def make_year_model(eco, content, hwconf, run, opts, sessions=None, label=""):
    """content10h.make_model's start state (the tutorial's end), in the tin shack."""
    C.reset_caches()
    content = copy.deepcopy(content)     # a month may switch a block on (recipe stars)
    g0 = run["game"]
    g = YearGame(copy.deepcopy(eco), content)
    g.cash = P.INGAME_TUTORIAL_END_CASH
    for s in g0.st:
        g.st[s] = dict(g0.st[s])
    g.gallas = list(g0.gallas)
    g.task_used = set(g0.task_used)
    g.tasks = [g._new_task(t["id"], g.e["tasks"]["defs"].get(t["id"], {"kind": t["kind"], "target": t["target"],
                                                                          "reward": t["reward"]})) for t in g0.tasks]
    for t, t0 in zip(g.tasks, g0.tasks):
        t["progress"] = t0["progress"] if t["kind"] not in P.TASK_ABS else g._abs_progress(t)
    g.chest_claims, g.claims, g.task_gen = g0.chest_claims, g0.claims, g0.task_gen
    g.ad_auto = True
    g.st["tandoor"]["built"] = True
    g.grow = 1                           # the tutorial ends in the shack (growth step 4)
    g.waiters = [1] * P.TUT_END_WAITERS[0]
    g.tables = P.TUT_END_TABLES[0]
    g._refresh_abs()
    g._check()
    g.cost_mult = float(hwconf.get(g.location, {}).get("cost_mult", 1.0))
    m = YearModel(g, content, hwconf, ads=opts.get("ads", True), realized=opts.get("realized", P.REALIZED),
                  dt=opts.get("dt", 0.5), sessions=sessions, label=label)
    m.verbose = bool(opts.get("log"))
    if content["mastery"].get("enabled"):
        m.refresh_factors()
    return m


def load(overlay, sets=()):
    eco, content, hwconf, name = C.load_setup(overlay, str(P.ECO_PATH), sets)
    content["year"] = C.deep_merge(DEFAULT_YEAR, content.get("year", {}))
    for i, md in enumerate(content["year"]["months"]):
        for rule in md.get("goals", []):
            toks = list(rule) if isinstance(rule, list) else [x.strip() for x in str(rule).split("+") if x.strip()]
            C.rule_tokens([t for t in toks if t.partition(":")[0] not in YEAR_TOKENS])
    return eco, content, hwconf, name


def fmt(mins):
    return f"{int(mins // 60)}:{int(mins % 60):02d}"


def report(m, label, quiet=False):
    rows = m.month_log
    out = {"player": label, "months_done": len(rows), "year_done_h": (m.year_done / 3600.0) if m.year_done else None,
           "play_h": m.t / 3600.0, "months": rows, "offline_paid": m.offline_paid, "lifetime": m.g.lifetime,
           "offline_share": m.offline_paid / max(1e-9, m.g.lifetime), "sink_paid": m.sink_paid,
           "branch_paid": m.branch_paid, "gift_paid": m.gift_paid}
    if m.sess:
        out["days"] = m.day() + 1
        out["sittings"] = m.s_idx + 1
    if quiet:
        return out
    print("=" * 110)
    print(f"{label}: {len(rows)} of {len(m.y['months'])} months done in {m.t / 3600.0:.2f} h of play"
          + (f", {out['days']} days, {out['sittings']} sittings, away pay {100 * out['offline_share']:.0f} % of all money" if m.sess else ""))
    print(f"{'month':<13}{'play':>6}{'total':>7}{'buys':>6}{'no buy':>8}{'wait':>7}{'sold out':>9}{'levels at end':>22}  last goal to finish"
          + ("   day  sittings" if m.sess else ""))
    for r in rows:
        print(f"{str(r['month']) + ' ' + r['name']:<13}{r['play_min']:>6.1f}{fmt(r['end'] / 60.0):>7}{r['buys']:>6}"
              f"{r['gap_max_min']:>7.1f}m{r['wait_max_min']:>6.1f}m{r['capped_min']:>8.1f}m{str(r['levels']):>22}  "
              f"{r['last_goal']:<28}" + (f"{r['day']:>5}{r['sittings']:>8}" if m.sess else ""))
    if m.year_done is None:
        md = m.md()
        open_goals = [str(gl) for k, gl in enumerate(md.get("goals", [])) if k not in m.m_goal_t]
        print(f"  STOPPED in month {m.g.month + 1}; goals still open: {open_goals}; cash {P.rupees(m.g.cash)}, "
              f"takings {P.rupees(m.real_per_min())}/min, levels {[m.g.st[s]['level'] for s in m.g.station_ids()]}")
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--overlay", required=True)
    ap.add_argument("--sessions", default="none", help="none, or NxMIN a day; several with commas (none,1x60,5x8)")
    ap.add_argument("--max-hours", type=float, default=40.0, help="stop after this much play")
    ap.add_argument("--dt", type=float, default=1.0)
    ap.add_argument("--seeds", type=int, default=40)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--no-ads", action="store_true")
    ap.add_argument("--set", action="append", default=[], metavar="PATH=JSON")
    ap.add_argument("--quiet", action="store_true")
    ap.add_argument("--log", action="store_true", help="print the bot's log lines")
    ap.add_argument("--json-out", default=None)
    args = ap.parse_args()
    eco, content, hwconf, name = load(args.overlay, args.set)
    run, _info = C.pick_start_run(eco, args.seeds, args.seed, not args.no_ads)
    outs = []
    for mode in [x.strip() for x in args.sessions.split(",") if x.strip()]:
        sess = None if mode == "none" else C.parse_sessions(mode, content)
        m = make_year_model(eco, content, hwconf, run, {"ads": not args.no_ads, "dt": args.dt, "log": args.log},
                            sessions=sess, label=mode)
        t0 = time.time()
        m.run_year(args.max_hours * 60.0)
        label = "never stops" if mode == "none" else mode + " a day"
        o = report(m, f"[{name}] {label}", args.quiet)
        o["wall_s"] = time.time() - t0
        outs.append(o)
    if args.json_out:
        Path(args.json_out).write_text(json.dumps(outs, indent=1))


if __name__ == "__main__":
    main()
