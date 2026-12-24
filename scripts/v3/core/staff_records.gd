extends RefCounted
## Module "staff": a personal record for every worker (Stage 1, 17 Dec 2026)
## and, from Stage 2 (17 Dec 2026, docs/year-one/build-plan.md; the agreed
## design "Dhaba Rush: 12-Month Story, Progression and Staff", "Staff
## careers"), their careers. Careers run only while the 12-month year runs
## (Game.year_on()); an old save keeps today's staff.
## Records: workers are keyed by their place: "cook:<station>:<n>",
## "waiter:<i>", "galla:<i>" (the game names staff by place, and a name can
## repeat). Every SYNC_S s the roster is compared with Game: a new place gets
## a record; a place that is gone keeps its record with on = false.
## Record: {name, role, station, joined_month, joined_day, on, loy, hikes [Lv
## milestones paid], ask_m (year month of the last hike ask), ask_after (unix:
## no ask before), leave_until (unix), partner, day_last, wk, wk_n}.
## Loyalty 0..100, five hearts (one per 20); a new hire starts at 1 heart.
##  - 2 hearts: asks for a hike at its level milestones (Lv 25, 50, 100; a
##    cook's level is its counter's, a waiter's and a cashier's their own),
##    at most one ask a year month. Owner, 17 Dec: a hike never blocks
##    levelling. PAY (hike_minutes of takings) +10; NOT NOW -10 and it asks
##    again after 3 days.
##  - 3 hearts: works 5 % faster (a cook: its counter's share of cooks).
##  - 4 hearts: brings a regular: tips worth 5 % of an equal share of the
##    takings (income x 1 + 0.05 x hearts-4 workers / all workers).
##  - 5 hearts: can be offered junior partnership with Lv 100 and 6 year
##    months served, while the month allows partners (partners_max; month 7
##    on), at most MAX_PARTNERS. MAKE PARTNER costs partner_minutes and the
##    partner keeps partner_cut of their counter's sales (a waiter or cashier
##    partner: of the whole takings' equal share); each partner adds 2 h to
##    the away limit (up to 10 h) and 10 % to the away rate (up to 55 %).
## Loyalty grows by 1 for each real local day on the floor (also while away),
## at most WEEK_DAYS a week. Payday (local Saturday) +5 for everyone; the
## festival bonus none -5 / standard +10 / generous +20 (generous also +10 %
## speed for the rest of the month and a gift box: GIFT_BOX_MIN of takings).
## Staff moments: one a local day, waiting for an answer (the HUD's TEAM
## button, UiRoot's moment card): payday on Saturdays; else a hike ask that
## is due; else a partner offer; else, at most once a week, a stay incentive
## (a hotel offers a job to a worker under 3 hearts: PAY TO STAY stay_minutes
## +15, RANI TALKS free if the worker has 2 hearts, LET GO = 2 days' leave
## and a 20 % slower place; a stay left unanswered for 24 h is LET GO); else
## a thank-you (+3). The first moment comes MOMENT_AFTER_S into the year's
## first day. Payday ends with its Saturday (no bonus, nothing lost). No one
## quits for good.
## The clock is Game.now_unix() (Stage 2's clock guard: it never runs back).
## Prices in minutes of Game.reward_rate_per_min() (at least RATE_FLOOR a
## minute), economy "year.staff" (Stage 0 numbers: hike 5, partner 20).
## Stage 3 (17 Dec 2026): a month's story_stay {name, station, from} (July:
## a big city hotel wants Pinky) is a scripted stay offer, given STORY_AFTER_S
## into the month's play whatever the day's moment, hearts or the weekly
## limit: PAY TO STAY (+15) or RANI TALKS (free, always: the story's
## answer, +5); no LET GO and no time limit. The answer is kept in "kept"
## {month: opt}; the month's goal kind "kept" reads kept().
## Stage 4 (22 Dec 2026): a month's story_partner ({name, station}: Pinky in
## October; {pick: "loyal"}: the most loyal worker who is not a partner, in
## December) is a scripted partner offer, given STORY_AFTER_S into the
## month's play while partners() is under the month's partners_max, whatever
## hearts, level or months served: MAKE PARTNER (story_partner_minutes) or NOT YET
## (asked again STORY_AGAIN_S of play later). It replaces a waiting thank-you.
## Saved under save["sys"]["staff"]: {w, m (the moment), md (its day),
## stay_day, bonus {month: choice}, gen_m, kept {month: opt}, sp_next}.
## No class_name: Game loads this by path.

const SYNC_S := 2.0
const HEART := 20
const START_LOY := 20
const MILESTONES := [25, 50, 100]
const WEEK_DAYS := 5
const MAX_PARTNERS := 3
const LEAVE_S := 2 * 86400
const STAY_ANSWER_S := 86400
const ASK_AGAIN_S := 3 * 86400
## A worker is never offered a job elsewhere before this many days on the floor.
const STAY_MIN_DAYS := 3
const MOMENT_AFTER_S := 600.0
## Stage 3: a month's scripted stay offer comes this far into its play.
const STORY_AFTER_S := 120.0
## Stage 4: a declined story partner offer comes back this much later (play).
const STORY_AGAIN_S := 240.0
const RATE_FLOOR := 30.0
const DEF := {"hike_minutes": 5.0, "partner_minutes": 20.0, "story_partner_minutes": 12.0, "partner_cut": 0.1, "stay_minutes": 5.0,
		"bonus_minutes": [0.0, 3.0, 6.0], "gift_box_minutes": 2.0, "partner_hours": 2.0, "partner_rate": 0.1,
		"cap_hours_max": 10.0, "rate_max": 0.55}
## Thank-you lines ({name}); English msgids (Hindi frozen).
const THANKS := [
	"{name} says thank you for the new kulhads.",
	"{name} brought sweets from home for everyone.",
	"{name}'s mother sent her blessings for the dhaba.",
	"{name} stayed late to scrub the counter till it shone.",
	"{name} says the travellers asked for you by name today.",
	"{name} taught the new boy how to carry four glasses at once.",
]
const ROLE_NAMES := {"cook": "COOK", "waiter": "WAITER", "cashier": "CASHIER"}

var game: Node
var workers: Dictionary = {}     # key -> record
var moment: Dictionary = {}      # the moment waiting for an answer ({} = none)
var moment_day: int = -1         # local day of the last moment given
var stay_day: int = -100000      # local day of the last stay incentive
var bonus: Dictionary = {}       # year month (str) -> "none" | "standard" | "generous"
var gen_month: int = 0           # the month a generous bonus speeds up (0 = none)
var kept_m: Dictionary = {}        # Stage 3: year month (str) -> the story stay's answer
var sp_next: float = 0.0           # Stage 4: month play seconds before the next story partner offer
var _t: float = 0.0
var _quote: Dictionary = {}      # option id -> price as last shown


func setup(g: Node) -> void:
	game = g


func save_dict() -> Dictionary:
	if workers.is_empty() and moment.is_empty() and bonus.is_empty():
		return {}
	return {"w": workers.duplicate(true), "m": moment.duplicate(true), "md": moment_day, "stay_day": stay_day,
			"bonus": bonus.duplicate(), "gen_m": gen_month, "kept": kept_m.duplicate(), "sp_next": sp_next}


func load_dict(d: Dictionary) -> void:
	var wv: Variant = d.get("w", {})
	workers = (wv as Dictionary).duplicate(true) if wv is Dictionary else {}
	for k in workers.keys():
		if workers[k] is Dictionary:
			_fill(workers[k])
	var mv: Variant = d.get("m", {})
	moment = (mv as Dictionary).duplicate(true) if mv is Dictionary else {}
	moment_day = int(d.get("md", -1))
	stay_day = int(d.get("stay_day", -100000))
	var bv: Variant = d.get("bonus", {})
	bonus = (bv as Dictionary).duplicate() if bv is Dictionary else {}
	gen_month = int(d.get("gen_m", 0))
	var kv: Variant = d.get("kept", {})
	kept_m = (kv as Dictionary).duplicate() if kv is Dictionary else {}
	sp_next = float(d.get("sp_next", 0.0))
	_quote = {}
	_t = SYNC_S   # sync at the first tick


func reset() -> void:
	workers = {}
	moment = {}
	moment_day = -1
	stay_day = -100000
	bonus = {}
	gen_month = 0
	kept_m = {}
	sp_next = 0.0
	_quote = {}
	_t = SYNC_S


## Stage 5: the move to the next highway. The branch's manager (Pinky) stays at
## the old dhaba: her record leaves the counter ("branch:<counter>", off the
## floor; a partner stays a partner), and the counter's other cooks keep their
## records under the names of the new line-up (module "branch" cook_name()).
func on_promoted(kind: String) -> void:
	if kind != "move" or not game.has_method("branch_on") or not bool(game.call("branch_on")):
		return
	var boss: String = str((game.call("branch_state") as Dictionary).get("manager", ""))
	for sid in game.station_ids():
		var id: String = str(sid)
		var old: Dictionary = {}
		var mine: bool = false
		for key in workers.keys():
			if not str(key).begins_with("cook:%s:" % id):
				continue
			var r: Dictionary = workers[key]
			if str(r.get("name", "")) == boss:
				mine = true
			old[str(r.get("name", ""))] = r
		if not mine:
			continue
		for key in workers.keys():
			if str(key).begins_with("cook:%s:" % id):
				workers.erase(key)
		var b: Dictionary = old[boss]
		b["on"] = false
		workers["branch:" + id] = b
		for k in 3:
			var nm: String = str(game.station_staff_name(id, k))
			if old.has(nm) and nm != boss:
				workers["cook:%s:%d" % [id, k]] = old[nm]
				old.erase(nm)
		if str(moment.get("key", "")).begins_with("cook:%s:" % id):
			moment = {}
		print("[staff] %s stays to run the old dhaba" % boss)


func tick(delta: float) -> void:
	_t += delta
	if _t < SYNC_S:
		return
	_t = 0.0
	sync()
	if careers_on():
		_days()
		_check_moment()


# ================================================================ records
## Records every worker on the floor now; returns how many were new.
func sync() -> int:
	if game == null or not game.is_tutorial_done():
		return 0
	if _visiting():
		return 0
	var here: Dictionary = {}
	for sid in game.station_ids():
		var id: String = str(sid)
		if not game.is_built(id):
			continue
		for n in int(game.station_employees(id)):
			here["cook:%s:%d" % [id, n]] = {"name": str(game.station_staff_name(id, n)), "role": "cook", "station": id}
	for i in int(game.waiter_count()):
		here["waiter:%d" % i] = {"name": str(game.waiter_staff_name(i)), "role": "waiter", "station": ""}
	for i in int(game.galla_count()):
		here["galla:%d" % i] = {"name": str(game.galla_staff_name(i)), "role": "cashier", "station": ""}
	var added: int = 0
	for key in here.keys():
		var h: Dictionary = here[key]
		if workers.has(key) and workers[key] is Dictionary:
			var r: Dictionary = workers[key]
			r["on"] = true
			r["name"] = h["name"]
			continue
		var rec: Dictionary = {"name": h["name"], "role": h["role"], "station": h["station"],
				"joined_month": int(game.year_month()) if game.has_method("year_month") else 0,
				"joined_day": _today(), "on": true}
		_fill(rec)
		workers[key] = rec
		added += 1
	for key in workers.keys():
		if not here.has(key) and workers[key] is Dictionary:
			(workers[key] as Dictionary)["on"] = false
	if added > 0:
		if OS.is_debug_build():
			print("[staff] %d new worker record(s), %d in all" % [added, workers.size()])
		game.request_save()
	return added


## {key: record} (a copy; the tests read it).
func records() -> Dictionary:
	return workers.duplicate(true)


## The career fields a record from Stage 1 (or a new hire) lacks.
func _fill(r: Dictionary) -> void:
	if not r.has("loy"):
		r["loy"] = START_LOY
	if not r.has("hikes"):
		r["hikes"] = []
	for k in ["ask_m", "ask_after", "leave_until", "wk", "wk_n"]:
		if not r.has(k):
			r[k] = 0
	if not r.has("partner"):
		r["partner"] = false
	if not r.has("day_last"):
		r["day_last"] = int(r.get("joined_day", _today()))


# ================================================================ public (Game delegates here)
## Careers run (the 12-month year runs).
func careers_on() -> bool:
	return game != null and game.has_method("year_on") and bool(game.call("year_on"))


static func hearts_of(loy: int) -> int:
	return clampi(int(floor(float(loy) / float(HEART))), 0, 5)


## The workers on the floor: [{key, name, role, station, hearts, loy, leave,
## partner, level}], cooks first.
func team() -> Array:
	var out: Array = []
	for key in workers.keys():
		var r: Dictionary = workers[key]
		if not bool(r.get("on", false)):
			continue
		out.append({"key": key, "name": str(r["name"]), "role": str(r["role"]), "station": str(r["station"]),
				"hearts": hearts_of(int(r["loy"])), "loy": int(r["loy"]), "leave": _on_leave(r),
				"partner": bool(r["partner"]), "level": _level(str(key))})
	out.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return str(a["key"]) < str(b["key"]))
	return out


## The moment waiting for an answer, ready for the card: {id, kind, key,
## name, role, hearts, title, text, options: [{id, caption, cost, can}]};
## {} when none (or careers are off).
func moment_state() -> Dictionary:
	if not careers_on() or moment.is_empty():
		return {}
	return _present(moment)


## The month's festival bonus as a moment for the card ({} when the month
## has no bonus or it was decided).
func bonus_state() -> Dictionary:
	var title: String = _bonus_title()
	if not careers_on() or title == "" or bonus_decided():
		return {}
	return _present({"kind": "bonus", "key": "", "title": title})


func bonus_decided() -> bool:
	return bonus.has(str(_month()))


## Stage 3: the month's story_stay worker was kept (true when the month has none).
func kept() -> bool:
	if _story_def().is_empty():
		return true
	return kept_m.has(str(_month()))


## Answers the moment (`kind` "bonus" answers the festival bonus) with
## option `opt`. False when the option cannot be taken (not affordable,
## RANI TALKS without 2 hearts).
func answer(kind: String, opt: String) -> bool:
	if not careers_on():
		return false
	if kind == "bonus":
		return _answer_bonus(opt)
	if moment.is_empty() or str(moment.get("kind", "")) != kind:
		return false
	var key: String = str(moment.get("key", ""))
	var r: Dictionary = workers.get(key, {}) if workers.get(key) is Dictionary else {}
	match kind:
		"payday":
			for k in workers.keys():
				if bool((workers[k] as Dictionary).get("on", false)):
					_add(workers[k], 5)
		"hike":
			if r.is_empty():
				return _drop("no worker")
			var m: int = int(moment.get("lv", 25))
			if opt == "pay":
				if not _spend("hike", "hike:" + key):
					return false
				(r["hikes"] as Array).append(m)
				_add(r, 10)
			else:
				_add(r, -10)
				r["ask_after"] = _now() + ASK_AGAIN_S
				r["ask_m"] = 0
		"stay":
			if r.is_empty():
				return _drop("no worker")
			var story: bool = bool(moment.get("story", false))
			if opt == "pay":
				if not _spend("stay", "stay:" + key):
					return false
				_add(r, 15)
			elif opt == "talk":
				if story:
					_add(r, 5)
				elif hearts_of(int(r["loy"])) < 2:
					return false
			elif story:
				return false   # the story offer has no LET GO
			else:
				r["leave_until"] = _now() + LEAVE_S
			if story:
				kept_m[str(int(moment.get("m", _month())))] = opt
		"partner":
			if r.is_empty():
				return _drop("no worker")
			if opt == "make":
				if partners() >= MAX_PARTNERS or not _spend("partner", "partner:" + key):
					return false
				r["partner"] = true
				print("[staff] %s is a junior partner (%d)" % [str(r["name"]), partners()])
			elif bool(moment.get("story", false)):
				sp_next = float(game.call("year_state").get("play_s", 0.0)) + STORY_AGAIN_S
		"thanks":
			if not r.is_empty():
				_add(r, 3)
	Analytics.event("staff_moment", {"kind": kind, "answer": opt, "month": _month()})
	print("[staff] moment %s answered %s" % [kind, opt])
	moment = {}
	_quote = {}
	_emit()
	game.request_save()
	return true


## The salaam's day-7 staff gift: +amount loyalty for everyone on the floor.
func gift(amount: int) -> void:
	if not careers_on():
		return
	for k in workers.keys():
		if bool((workers[k] as Dictionary).get("on", false)):
			_add(workers[k], amount)
	print("[staff] staff gift +%d" % amount)
	_emit()
	game.request_save()


func partners() -> int:
	var n: int = 0
	for k in workers.keys():
		if bool((workers[k] as Dictionary).get("partner", false)):
			n += 1
	return n


## x the counter's speed (1.0 when careers are off): 5 % x the share of its
## cooks at 3+ hearts, -20 % x the share on leave, +10 % in a generous month.
func station_mult(id: String) -> float:
	if not careers_on():
		return 1.0
	var n: int = 0
	var good: int = 0
	var away: int = 0
	for k in workers.keys():
		var r: Dictionary = workers[k]
		if not bool(r.get("on", false)) or str(r.get("role", "")) != "cook" or str(r.get("station", "")) != id:
			continue
		n += 1
		if hearts_of(int(r["loy"])) >= 3:
			good += 1
		if _on_leave(r):
			away += 1
	if n == 0:
		return _gen()
	return (1.0 + 0.05 * float(good) / float(n)) * (1.0 - 0.2 * float(away) / float(n)) * _gen()


## x a waiter's / cashier's speed (role "waiter" / "galla", index i).
func person_mult(role: String, i: int) -> float:
	if not careers_on():
		return 1.0
	var r: Variant = workers.get("%s:%d" % [role, i], null)
	if not (r is Dictionary):
		return _gen()
	var m: float = 1.05 if hearts_of(int((r as Dictionary)["loy"])) >= 3 else 1.0
	if _on_leave(r):
		m *= 0.8
	return m * _gen()


## x the takings (1.0 when off): the 4-heart regulars' tips less the
## partners' cut.
func income_mult() -> float:
	if not careers_on():
		return 1.0
	var n: int = 0
	var tips: int = 0
	var cut: float = 0.0
	var c: float = float(_cfg("partner_cut"))
	for k in workers.keys():
		var r: Dictionary = workers[k]
		if not bool(r.get("on", false)):
			continue
		n += 1
		if hearts_of(int(r["loy"])) >= 4:
			tips += 1
	for k in workers.keys():
		var r: Dictionary = workers[k]
		if not bool(r.get("partner", false)) or not bool(r.get("on", false)):
			continue
		if str(r.get("role", "")) == "cook" and game.has_method("order_share"):
			cut += c * float(game.order_share(str(r["station"])))
		else:
			cut += c / float(maxi(1, n))
	return maxf(0.1, 1.0 + 0.05 * float(tips) / float(maxi(1, n)) - cut)


## Away limit seconds with the partners' hours (up to cap_hours_max).
func cap_s(base_s: float) -> float:
	if not careers_on() or partners() <= 0:
		return base_s
	return minf(base_s + float(partners()) * float(_cfg("partner_hours")) * 3600.0,
			maxf(base_s, float(_cfg("cap_hours_max")) * 3600.0))


## The away rate with the partners' share (up to rate_max).
func away_rate(base: float) -> float:
	if not careers_on() or partners() <= 0:
		return base
	return minf(base + float(partners()) * float(_cfg("partner_rate")), maxf(base, float(_cfg("rate_max"))))


## Debug / tests: set a worker's loyalty; make a moment of `kind` now.
func debug_loyalty(key: String, loy: int) -> void:
	if workers.get(key) is Dictionary:
		(workers[key] as Dictionary)["loy"] = clampi(loy, 0, 100)
		_emit()


func debug_moment(kind: String) -> bool:
	var m: Dictionary = _make(kind)
	if m.is_empty():
		return false
	moment = m
	moment_day = _today()
	_emit()
	return true


# ================================================================ days and moments
func _days() -> void:
	var today: int = _today()
	var changed: bool = false
	for k in workers.keys():
		var r: Dictionary = workers[k]
		if not bool(r.get("on", false)):
			r["day_last"] = maxi(int(r["day_last"]), today)
			continue
		var gain: int = today - int(r["day_last"])
		if gain <= 0:
			continue
		r["day_last"] = today
		@warning_ignore("integer_division")
		var wk: int = today / 7
		if int(r["wk"]) != wk:
			r["wk"] = wk
			r["wk_n"] = 0
		var add: int = mini(gain, WEEK_DAYS - int(r["wk_n"]))
		if add > 0:
			r["wk_n"] = int(r["wk_n"]) + add
			_add(r, add)
			changed = true
	# A payday left unanswered ends with its Saturday; a stay left 24 h is
	# a LET GO.
	if not moment.is_empty():
		var kind: String = str(moment.get("kind", ""))
		if kind == "payday" and today > int(moment.get("day", today)):
			print("[staff] payday missed")
			moment = {}
			changed = true
		elif kind == "stay" and not bool(moment.get("story", false)) and _now() >= int(moment.get("until", 0)):
			var r: Variant = workers.get(str(moment.get("key", "")), null)
			if r is Dictionary:
				(r as Dictionary)["leave_until"] = _now() + LEAVE_S
			print("[staff] stay unanswered: two days' leave")
			moment = {}
			changed = true
	if changed:
		_emit()
		game.request_save()


func _check_moment() -> void:
	if _visiting() or workers.is_empty():
		return
	# Stage 3: the month's story offer may replace a waiting thank-you (an
	# unanswered thank-you must not hold up the month's goal).
	if (moment.is_empty() or str(moment.get("kind", "")) == "thanks") and (_story_due() or _story_partner_due()):
		return
	if not moment.is_empty():
		return
	var today: int = _today()
	if today <= moment_day:
		return
	if moment_day < 0 and float(game.call("year_state").get("play_s", 0.0)) < MOMENT_AFTER_S \
			and int(game.year_month()) <= 1:
		return
	var kind: String = "thanks"
	if _weekday() == 6:
		kind = "payday"
	elif _hike_due() != "":
		kind = "hike"
	elif _partner_due() != "":
		kind = "partner"
	elif today - stay_day >= 7 and _stay_pick() != "":
		kind = "stay"
	var m: Dictionary = _make(kind)
	if m.is_empty() and kind != "thanks":
		m = _make("thanks")
	if m.is_empty():
		return
	moment = m
	moment_day = today
	if str(m["kind"]) == "stay":
		stay_day = today
	if str(m["kind"]) == "hike":
		(workers[str(m["key"])] as Dictionary)["ask_m"] = _month()
	print("[staff] moment %s (%s)" % [str(m["kind"]), str(m.get("key", ""))])
	Analytics.event("staff_moment_new", {"kind": str(m["kind"]), "month": _month()})
	_emit()
	game.request_save()


func _make(kind: String) -> Dictionary:
	var today: int = _today()
	match kind:
		"payday":
			return {"kind": "payday", "key": "", "day": today}
		"hike":
			var k: String = _hike_due()
			if k == "":
				return {}
			return {"kind": "hike", "key": k, "lv": _due_milestone(k)}
		"partner":
			var k2: String = _partner_due()
			return {} if k2 == "" else {"kind": "partner", "key": k2}
		"stay":
			var k3: String = _stay_pick()
			return {} if k3 == "" else {"kind": "stay", "key": k3, "until": _now() + STAY_ANSWER_S}
		"thanks":
			var on: Array = []
			for k4 in workers.keys():
				if bool((workers[k4] as Dictionary).get("on", false)):
					on.append(k4)
			if on.is_empty():
				return {}
			on.sort()
			return {"kind": "thanks", "key": on[posmod(today, on.size())], "line": posmod(today, THANKS.size())}
	return {}


func _hike_due() -> String:
	var keys: Array = workers.keys()
	keys.sort()
	for k in keys:
		var r: Dictionary = workers[k]
		if not bool(r.get("on", false)) or hearts_of(int(r["loy"])) < 2 or _now() < int(r["ask_after"]):
			continue
		if int(r["ask_m"]) == _month() and _month() > 0:
			continue
		if _due_milestone(str(k)) > 0:
			return str(k)
	return ""


func _due_milestone(key: String) -> int:
	var r: Dictionary = workers.get(key, {})
	var lv: int = _level(key)
	for m in MILESTONES:
		if lv >= int(m) and not (r.get("hikes", []) as Array).has(int(m)):
			return int(m)
	return 0


func _partner_due() -> String:
	# The month's partners_max (a month without it allows none).
	var md: Dictionary = game.call("year_month_data") if game.has_method("year_month_data") else {}
	if partners() >= mini(MAX_PARTNERS, int(md.get("partners_max", 0))):
		return ""
	var keys: Array = workers.keys()
	keys.sort()
	for k in keys:
		var r: Dictionary = workers[k]
		if not bool(r.get("on", false)) or bool(r["partner"]) or hearts_of(int(r["loy"])) < 5:
			continue
		if _level(str(k)) >= 100 and _month() - int(r.get("joined_month", 0)) >= 6:
			return str(k)
	return ""


func _stay_pick() -> String:
	var keys: Array = workers.keys()
	keys.sort()
	var low: String = ""
	for k in keys:
		var r: Dictionary = workers[k]
		if not bool(r.get("on", false)) or bool(r["partner"]) or _on_leave(r) or hearts_of(int(r["loy"])) >= 3:
			continue
		# Nobody is poached in their first days (17 Dec pace run: a stay offer
		# on the year's first day sent a worker on leave at once).
		if _today() - int(r.get("joined_day", 0)) < STAY_MIN_DAYS:
			continue
		if low == "" or int(r["loy"]) < int((workers[low] as Dictionary)["loy"]):
			low = str(k)
	return low


## Stage 3: the month's story_stay {name, station, from} ({} = none).
func _story_def() -> Dictionary:
	var md: Dictionary = game.call("year_month_data") if game != null and game.has_method("year_month_data") else {}
	var v: Variant = md.get("story_stay", null)
	return v if v is Dictionary else {}


## Stage 3: gives the month's scripted stay offer when it is due (true = given).
func _story_due() -> bool:
	var sd: Dictionary = _story_def()
	if sd.is_empty() or kept_m.has(str(_month())):
		return false
	if float(game.call("year_state").get("play_s", 0.0)) < STORY_AFTER_S:
		return false
	var key: String = _story_worker(str(sd.get("name", "")), str(sd.get("station", "")))
	if key == "":
		return false
	var r: Dictionary = workers[key]
	r["leave_until"] = 0
	moment = {"kind": "stay", "key": key, "story": true, "m": _month(), "from": str(sd.get("from", "")), "until": 0}
	print("[staff] story stay offer for %s (%s)" % [str(r["name"]), key])
	Analytics.event("staff_moment_new", {"kind": "story_stay", "month": _month()})
	_emit()
	game.request_save()
	return true


## Stage 4: gives the month's scripted partner offer when it is due (true = given).
func _story_partner_due() -> bool:
	var md: Dictionary = game.call("year_month_data") if game.has_method("year_month_data") else {}
	var sp: Variant = md.get("story_partner", null)
	if not (sp is Dictionary):
		return false
	if partners() >= mini(MAX_PARTNERS, int(md.get("partners_max", 0))):
		return false
	var play: float = float(game.call("year_state").get("play_s", 0.0))
	if play < STORY_AFTER_S or play < sp_next:
		return false
	var key: String = ""
	if str((sp as Dictionary).get("pick", "")) == "loyal":
		var best: int = -1
		var keys: Array = workers.keys()
		keys.sort()
		for k in keys:
			var r0: Dictionary = workers[k]
			if bool(r0.get("on", false)) and not bool(r0.get("partner", false)) and int(r0.get("loy", 0)) > best:
				best = int(r0.get("loy", 0))
				key = str(k)
	else:
		key = _story_worker(str((sp as Dictionary).get("name", "")), str((sp as Dictionary).get("station", "")))
		if key != "" and bool((workers[key] as Dictionary).get("partner", false)):
			key = ""
	if key == "":
		return false
	moment = {"kind": "partner", "key": key, "story": true, "m": _month()}
	print("[staff] story partner offer for %s (%s)" % [str((workers[key] as Dictionary)["name"]), key])
	Analytics.event("staff_moment_new", {"kind": "story_partner", "month": _month()})
	_emit()
	game.request_save()
	return true


## The record of the worker called `nm` (on the floor; a cook of `station`
## first), else the first cook of `station` ("" = none).
func _story_worker(nm: String, station: String) -> String:
	var keys: Array = workers.keys()
	keys.sort()
	var fallback: String = ""
	for k in keys:
		var r: Dictionary = workers[k]
		if not bool(r.get("on", false)):
			continue
		if str(r.get("name", "")) == nm and (station == "" or str(r.get("station", "")) == station):
			return str(k)
		if fallback == "" and str(k).begins_with("cook:%s:" % station):
			fallback = str(k)
	for k in keys:
		var r2: Dictionary = workers[k]
		if bool(r2.get("on", false)) and str(r2.get("name", "")) == nm:
			return str(k)
	return fallback


## The moment as the card shows it.
func _present(m: Dictionary) -> Dictionary:
	var kind: String = str(m.get("kind", ""))
	var key: String = str(m.get("key", ""))
	var r: Dictionary = workers.get(key, {}) if workers.get(key) is Dictionary else {}
	var nm: String = str(r.get("name", ""))
	var out: Dictionary = {"kind": kind, "key": key, "name": nm, "role": str(ROLE_NAMES.get(str(r.get("role", "")), "")),
			"hearts": hearts_of(int(r.get("loy", 0))) if not r.is_empty() else -1, "title": "", "text": "", "options": [],
			"story": bool(m.get("story", false))}
	var opts: Array = []
	match kind:
		"payday":
			out["title"] = "PAYDAY"
			out["text"] = "It's Saturday, Bhaiya: payday! Pay everyone on time and they'll remember it."
			opts = [_opt("pay", "PAY WAGES", "")]
		"hike":
			out["title"] = nm.to_upper()
			out["text"] = "%s asks for a raise now that %s at Lv %d." % [nm, _place_text(key), int(m.get("lv", 25))]
			opts = [_opt("pay", "PAY RAISE", "hike"), _opt("no", "NOT NOW", "")]
		"stay":
			out["title"] = nm.to_upper()
			if bool(m.get("story", false)):
				# Stage 3: the month's story offer (no LET GO, no time limit).
				out["text"] = "%s wants %s for its kitchen, and %s is thinking about it. Keep %s, Bhaiya?" % [
						str(m.get("from", "A big hotel in the city")), nm, nm, nm]
				opts = [_opt("pay", "PAY TO STAY", "stay"), _opt("talk", "RANI TALKS", "")]
			else:
				out["text"] = "A hotel up the highway offered %s a job. Keep %s?" % [nm, nm]
				opts = [_opt("pay", "PAY TO STAY", "stay"), _opt("talk", "RANI TALKS", ""), _opt("go", "LET GO", "")]
				(opts[1] as Dictionary)["can"] = hearts_of(int(r.get("loy", 0))) >= 2
		"partner":
			out["title"] = nm.to_upper()
			out["text"] = "%s has run %s for six months. Make %s a junior partner?" % [nm, _place_text(key, false), nm]
			if bool(m.get("story", false)):
				out["text"] = "%s has been with us through every rush, Bhaiya. Make %s a junior partner? Partners keep 10 %% of the takings they earn and keep things running while you're away." % [nm, nm]
			opts = [_opt("make", "MAKE PARTNER", "partner"), _opt("no", "NOT YET", "")]
		"thanks":
			out["title"] = nm.to_upper()
			out["text"] = str(THANKS[clampi(int(m.get("line", 0)), 0, THANKS.size() - 1)]).replace("{name}", nm)
			opts = [_opt("ok", "THAT'S NICE", "")]
		"bonus":
			out["title"] = str(m.get("title", "")).to_upper() + " BONUS"
			out["text"] = "%s! The staff are hoping for a festival bonus, Bhaiya." % str(m.get("title", ""))
			opts = [_opt("none", "NONE", ""), _opt("standard", "STANDARD", "bonus1"), _opt("generous", "GENEROUS", "bonus2")]
	out["options"] = opts
	return out


func _opt(id: String, caption: String, price: String) -> Dictionary:
	var cost: float = 0.0
	if price != "":
		cost = _price(price)
		_quote[price] = cost
	return {"id": id, "caption": caption, "cost": cost, "can": cost <= 0.0 or game.can_afford(cost)}


func _place_text(key: String, at: bool = true) -> String:
	var r: Dictionary = workers.get(key, {})
	if str(r.get("role", "")) == "cook":
		var st: String = str(game.station_def(str(r["station"])).get("name", r["station"])).to_lower()
		return ("the %s is" % st) if at else ("the %s" % st)
	return "%s is" % str(r.get("name", "")) if at else "the floor"


func _answer_bonus(opt: String) -> bool:
	if _bonus_title() == "" or bonus_decided():
		return false
	var add: int = -5
	if opt == "standard" or opt == "generous":
		var p: String = "bonus1" if opt == "standard" else "bonus2"
		if not _spend(p, "bonus:" + opt):
			return false
		add = 10 if opt == "standard" else 20
	elif opt != "none":
		return false
	bonus[str(_month())] = opt
	for k in workers.keys():
		if bool((workers[k] as Dictionary).get("on", false)):
			_add(workers[k], add)
	if opt == "generous":
		gen_month = _month()
		var box: float = _nice(_rate() * float(_cfg("gift_box_minutes")))
		game.add_reward(box, "staff_gift_box")
		print("[staff] gift box from the staff +%.2f" % box)
	Analytics.event("staff_bonus", {"month": _month(), "choice": opt})
	print("[staff] festival bonus: %s" % opt)
	_quote = {}
	_emit()
	game.request_save()
	return true


# ================================================================ helpers
func _add(r: Dictionary, n: int) -> void:
	r["loy"] = clampi(int(r.get("loy", START_LOY)) + n, 0, 100)


func _on_leave(r: Dictionary) -> bool:
	return int(r.get("leave_until", 0)) > _now()


func _gen() -> float:
	return 1.1 if gen_month > 0 and gen_month == _month() else 1.0


func _level(key: String) -> int:
	var parts: PackedStringArray = key.split(":")
	if parts.size() >= 2 and parts[0] == "cook":
		return int(game.station_level(parts[1]))
	if parts.size() >= 2 and parts[0] == "waiter":
		return int(game.waiter_level(int(parts[1])))
	if parts.size() >= 2 and parts[0] == "galla":
		return int(game.galla_level(int(parts[1])))
	return 0


func _drop(why: String) -> bool:
	print("[staff] moment dropped: %s" % why)
	moment = {}
	_emit()
	return true


func _spend(price: String, what: String) -> bool:
	var cost: float = float(_quote.get(price, -1.0))
	if cost <= 0.0:
		cost = _price(price)
	return game.spend(cost, what)


func _price(which: String) -> float:
	var mins: float = 0.0
	match which:
		"hike":
			mins = float(_cfg("hike_minutes"))
		"stay":
			mins = float(_cfg("stay_minutes"))
		"partner":
			mins = float(_cfg("story_partner_minutes" if bool(moment.get("story", false)) else "partner_minutes"))
		"bonus1", "bonus2":
			var bm: Variant = _cfg("bonus_minutes")
			var arr: Array = bm if bm is Array else [0.0, 3.0, 6.0]
			mins = float(arr[1 if which == "bonus1" else 2]) if arr.size() > 2 else 3.0
	return _nice(_rate() * mins)


func _rate() -> float:
	return maxf(float(game.reward_rate_per_min()), RATE_FLOOR)


func _bonus_title() -> String:
	var md: Dictionary = game.call("year_month_data") if game.has_method("year_month_data") else {}
	return str(md.get("bonus", ""))


func _month() -> int:
	return int(game.year_month()) if game != null and game.has_method("year_month") else 0


func _cfg(key: String) -> Variant:
	var e: Variant = game.get("eco") if game != null else null
	if e is Dictionary:
		var y: Variant = (e as Dictionary).get("year", null)
		if y is Dictionary and (y as Dictionary).get("staff") is Dictionary and ((y as Dictionary)["staff"] as Dictionary).has(key):
			return ((y as Dictionary)["staff"] as Dictionary)[key]
	return DEF[key]


func _visiting() -> bool:
	return game.has_method("visiting") and bool(game.call("visiting"))


func _emit() -> void:
	if game != null and game.has_signal("staff_changed"):
		game.emit_signal("staff_changed")


func _now() -> int:
	return int(game.call("now_unix")) if game.has_method("now_unix") else int(Time.get_unix_time_from_system())


func _today() -> int:
	var local: int = _now() + int(Time.get_time_zone_from_system().get("bias", 0)) * 60
	return int(floor(float(local) / 86400.0))


## Local weekday now (0 = Sunday .. 6 = Saturday).
func _weekday() -> int:
	return int(Time.get_date_dict_from_unix_time(_now() + int(Time.get_time_zone_from_system().get("bias", 0)) * 60)["weekday"])


static func _nice(v: float) -> float:
	if v <= 0.0:
		return 0.0
	var mag: float = pow(10.0, floorf(log(v) / log(10.0)) - 1.0)
	return roundf(v / mag) * mag
