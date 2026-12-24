extends SceneTree
## Year one, Stage 3 (17 Dec 2026): months 2 to 6 (May to September) - the
## month data and festivals, the Family Dhaba's month lock, price and the
## prices before it, the move's lock, the new goal kinds (renovated, father,
## kept), July's scripted job offer for Pinky, the festival looks, recipe
## stars (module "stars") and the salaam's star day. Run in a QA slot only
## (never on the real project or the real save):
##   build/tools/gdtest.sh SLOT tools/core/stage3_test.gd LOG 300

var fails := 0
var game: Node
var year: Object
var staff: Object
var event: Object
var stars: Object
var gift: Object
var heard: Array = []


func ok(name: String, cond: bool, extra: String = "") -> void:
	var line: String = ("PASS " if cond else "FAIL ") + name + ((" | " + extra) if extra != "" else "")
	print(line)
	printerr(line)
	if not cond:
		fails += 1


func ys() -> Dictionary:
	return game.call("year_state")


func goal(id: String) -> Dictionary:
	for g in (ys().get("goals", []) as Array):
		if str((g as Dictionary).get("id", "")) == id:
			return g
	return {}


func rel(a: float, b: float, tol: float = 0.002) -> bool:
	return absf(a - b) <= absf(b) * tol + 0.011


func month(m: int) -> void:
	game.call("debug_year_start", m)


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	game = root.get_node("Game")
	await process_frame
	game.call("wipe_save")
	year = game.call("system", "year")
	staff = game.call("system", "staff")
	event = game.call("system", "event")
	stars = game.call("system", "stars")
	gift = game.call("system", "gift")
	ok("modules year, staff, event, stars and gift load", year != null and staff != null and event != null and stars != null
			and gift != null)
	if year == null or stars == null:
		quit(1)
		return
	var eco: Dictionary = game.get("eco")
	var months: Array = eco["year"]["months"]
	(game.get("tutorial") as Dictionary)["done"] = true
	year.call("tick", 0.1)

	# ================================================================ the data
	var ids: Array = []
	for m in months:
		ids.append(str((m as Dictionary)["id"]))
	ok("months 1 to 6: April to September (Stage 4 adds more after)", ids.slice(0, 6) == ["april", "may", "june", "july", "august", "september"], str(ids))
	var fests_ok: bool = true
	for m in months:
		var f: String = str((m as Dictionary).get("festival", ""))
		if not ((eco["event"] as Dictionary).get(f) is Dictionary):
			fests_ok = false
	ok("every month's festival is in the event table", fests_ok)
	month(3)
	var st: Dictionary = ys()
	ok("June opens with the power-cut festival and four goals", str(st["name"]) == "JUNE" and str(st["festival"]) == "powercut"
			and int(st["total"]) == 4, str(st))

	# ================================================================ the Family Dhaba's lock and price
	var rs: Dictionary = game.call("renovation_state")
	ok("the Family Dhaba is locked in June (Opens in SEPTEMBER)", str(rs["reason"]) == "month"
			and str(rs["reason_text"]) == "Opens in SEPTEMBER" and not bool(rs["unlocked"]), str(rs))
	ok("the Family Dhaba costs 12,000 in a year game (Stage 0)", rel(float(rs["cost"]), 12000.0), str(rs["cost"]))
	year.set("_args_off", true)
	ok("and 10,000 without the year", rel(float(game.call("renovation_cost")), 10000.0))
	var m_off: float = float(game.call("difficulty_cost_mult"))
	year.set("_args_off", false)
	month(6)
	rs = game.call("renovation_state")
	ok("in September only the counters hold it back", str(rs["reason"]) == "dishes", str(rs["reason"]))
	ok("the move to NH 48 is locked while the month is in the data", not bool(year.call("move_ok"))
			and str(game.call("_month_reason", "move")) == "Opens in JANUARY")
	var sep: Dictionary = months[5]
	ok("September before the Family Dhaba: August's prices (dial_pre)", rel(float(game.call("difficulty_cost_mult")),
			m_off * float(sep["dial_pre"])), "%.3f" % float(game.call("difficulty_cost_mult")))
	ok("and August's level cap (200)", int(game.call("year_cap", "level_cap", 9999)) == 200)
	ok("the goal 'Build the Family Dhaba' is open", not bool(goal("family").get("done", true)))
	game.set("_renovations", 1)
	ok("after it: September's own dial", rel(float(game.call("difficulty_cost_mult")), m_off * float(sep["dial"])))
	ok("and level cap (150)", int(game.call("year_cap", "level_cap", 9999)) == 150)
	ok("the renovated goal is met", bool(goal("family").get("done", false)))
	ok("the father goal waits for visit 2", not bool(goal("papa_meal").get("done", true)), str(goal("papa_meal")))
	game.call("story_visit_done", 1)
	game.call("story_visit_done", 2)
	ok("the father goal is met after visit 2", bool(goal("papa_meal").get("done", false)), str(goal("papa_meal")))
	game.set("_renovations", 0)

	# ================================================================ July: Pinky's job offer
	month(4)
	staff.call("sync")
	# a waiting thank-you: the story offer replaces it (Stage 3 fix, 17 Dec)
	staff.set("moment", {"kind": "thanks", "key": "waiter:0", "line": 0})
	staff.set("moment_day", int(staff.call("_today")))
	ok("July's keep-Pinky goal is open", not bool(goal("keep_pinky").get("done", true)) and not bool(game.call("staff_kept")))
	year.set("month_s", 60.0)
	staff.call("tick", 2.1)
	ok("no offer before two minutes of July", str((game.call("staff_moment") as Dictionary).get("kind", "")) == "thanks")
	year.set("month_s", 130.0)
	staff.call("tick", 2.1)
	var mo: Dictionary = game.call("staff_moment")
	var opt_ids: Array = []
	for o in (mo.get("options", []) as Array):
		opt_ids.append(str((o as Dictionary)["id"]))
	ok("the offer comes for Pinky, with PAY TO STAY and RANI TALKS only", str(mo.get("kind", "")) == "stay"
			and bool(mo.get("story", false)) and str(mo.get("name", "")) == "Pinky" and opt_ids == ["pay", "talk"], str(mo))
	ok("LET GO is refused", not bool(game.call("staff_answer", "stay", "go")))
	var key: String = str(mo.get("key", ""))
	var loy0: int = int(((staff.call("records") as Dictionary)[key] as Dictionary)["loy"])
	ok("RANI TALKS keeps her (+5)", bool(game.call("staff_answer", "stay", "talk"))
			and int(((staff.call("records") as Dictionary)[key] as Dictionary)["loy"]) == mini(100, loy0 + 5))
	ok("the keep-Pinky goal is met and the moment is gone", bool(goal("keep_pinky").get("done", false))
			and (game.call("staff_moment") as Dictionary).is_empty() and bool(game.call("staff_kept")))
	staff.call("tick", 2.1)
	ok("the offer does not come again this month", str((game.call("staff_moment") as Dictionary).get("kind", "")) != "stay"
			or not bool((game.call("staff_moment") as Dictionary).get("story", false)))

	# ================================================================ festival looks
	month(3)
	year.set("month_s", 200.0)
	event.call("tick", 1.1)
	var lk: Dictionary = game.call("event_look")
	ok("June's festival look is the power cut", str(lk.get("look", "")) == "powercut", str(lk))
	month(5)
	year.set("month_s", 200.0)
	event.call("tick", 1.1)
	lk = game.call("event_look")
	ok("August's Tiranga look has three bulb colours", str(lk.get("look", "")) == "tiranga"
			and (lk.get("bulbs", []) as Array).size() == 3, str(lk))
	ok("August asks for the Raksha Bandhan bonus", not (game.call("staff_bonus_state") as Dictionary).is_empty()
			and str((game.call("staff_bonus_state") as Dictionary).get("title", "")).begins_with("RAKSHA BANDHAN"))

	# ================================================================ recipe stars
	stars.call("tick", 1.1)
	ok("no stars in August", not bool(game.call("year_stars_on")) and not bool(stars.get("on"))
			and int(gift.call("star_day")) == -1)
	var dish: String = str(game.call("dish_at", "chai", 0))
	var dc: Dictionary = game.get("dish_counts")
	dc[dish] = 500
	month(6)
	stars.call("tick", 1.1)
	ok("stars switch on in September, counting from now", bool(stars.get("on")) and int((stars.get("base") as Dictionary).get(dish, -1)) == 500
			and int(game.call("dish_stars", dish)) == 0)
	ok("the salaam's star day is day 4", int(gift.call("star_day")) == 3)
	game.connect("star_earned", func(d: String, n: int) -> void: heard.append([d, n]))
	var p0: float = float(game.call("dish_price", "chai", dish))
	var mean0: float = float(game.call("price_mean", "chai"))
	var t0: int = int((stars.call("_tiers", dish) as Array)[0])
	ok("the first tier of the first chai dish is 40 x 1.0 x 0.85 = 34", t0 == 34, str(t0))
	dc[dish] = 500 + t0
	stars.call("tick", 1.1)
	ok("serving it earns star 1 (and the signal)", int(game.call("dish_stars", dish)) == 1 and heard.size() == 1
			and str((heard[0] as Array)[0]) == dish, str(heard))
	ok("the star adds 1 % to the dish's price", rel(float(game.call("dish_price", "chai", dish)), p0 * 1.01, 0.002),
			"%.3f -> %.3f" % [p0, float(game.call("dish_price", "chai", dish))])
	var n: int = int(game.call("dishes_unlocked", "chai"))
	var w: PackedFloat64Array = game.call("menu_weights", "chai")
	var want: float = 0.0
	for k in n:
		var dk: String = str(game.call("dish_at", "chai", k))
		want += w[k] * float(game.call("price", "chai")) * (game.call("dish_eff", "chai", dk) as Vector2).x * float(game.call("star_mult", dk))
	ok("price_mean is the mix-weighted dish prices", rel(float(game.call("price_mean", "chai")), want, 0.001)
			and float(game.call("price_mean", "chai")) > mean0, "%.4f want %.4f (was %.4f)" % [float(game.call("price_mean", "chai")), want, mean0])
	var ss: Dictionary = game.call("dish_star_state", dish)
	ok("the dish's star state counts serves to the next star", int(ss["stars"]) == 1 and int(ss["have"]) == t0
			and int(ss["next_at"]) == int((stars.call("_tiers", dish) as Array)[1]), str(ss))
	var tot0: int = int(game.call("stars_total"))
	var gname: String = str(game.call("stars_gift"))
	ok("the salaam's star fills one more star", gname != "" and int(game.call("stars_total")) == tot0 + 1, "%s %d" % [gname, int(game.call("stars_total"))])

	# ================================================================ save and load
	staff.call("sync")
	var kept_before: Dictionary = (staff.get("kept_m") as Dictionary).duplicate()
	var dish_before: int = int(game.call("dish_stars", dish))
	game.call("save_game")
	game.call("_reset_state")
	ok("load_game", bool(game.call("load_game")))
	stars = game.call("system", "stars")
	staff = game.call("system", "staff")
	ok("stars survive a reload", bool(stars.get("on")) and int(game.call("dish_stars", dish)) == dish_before
			and int(game.call("stars_total")) == tot0 + 1, "%d %d" % [int(game.call("dish_stars", dish)), int(game.call("stars_total"))])
	ok("the kept answer survives a reload", (staff.get("kept_m") as Dictionary) == kept_before, str(staff.get("kept_m")))

	# ================================================================ without the year
	year.set("_args_off", true)
	ok("with the year off: no stars, no star price", int(game.call("dish_stars", dish)) == 0
			and rel(float(game.call("star_mult", dish)), 1.0) and int(gift.call("star_day")) == -1)
	year.set("_args_off", false)

	game.call("wipe_save")
	print("STAGE3_TEST fails=%d" % fails)
	printerr("STAGE3_TEST fails=%d" % fails)
	quit(fails)
