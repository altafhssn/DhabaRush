extends SceneTree
## Year one, Stage 4 (22 Dec 2026): months 7 to 9 (October to December) - the
## month data and festivals, the scripted partner offers (Pinky in October,
## the most loyal worker in December), the highway hotel (module "hotel":
## opening, rooms, levels, the night's pay at dawn, the HUD and away rate),
## Izzat (module "izzat": back pay, earning, perks and their effects), and
## save / load. Run in a QA slot only (never on the real project or save):
##   build/tools/gdtest.sh SLOT tools/core/stage4_test.gd LOG 300

var fails := 0
var game: Node
var year: Object
var staff: Object
var hotel: Object
var izzat: Object
var event: Object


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
	hotel = game.call("system", "hotel")
	izzat = game.call("system", "izzat")
	event = game.call("system", "event")
	ok("modules hotel and izzat load", hotel != null and izzat != null)
	if hotel == null or izzat == null:
		quit(1)
		return
	var eco: Dictionary = game.get("eco")
	(game.get("tutorial") as Dictionary)["done"] = true
	year.call("tick", 0.1)

	# ================================================================ the data
	var ids: Array = []
	for m in (eco["year"]["months"] as Array):
		ids.append(str((m as Dictionary)["id"]))
	ok("twelve months: April to March (Stage 5)", ids.size() == 12 and ids[6] == "october" and ids[8] == "december", str(ids))
	month(7)
	ok("October opens with Navratri and five goals", str(ys()["festival"]) == "navratri" and int(ys()["total"]) == 5)

	# ================================================================ October: Pinky the partner
	game.set("_renovations", 1)
	game.call("set_stage", 2)
	staff.call("sync")
	staff.set("moment", {"kind": "thanks", "key": "waiter:0", "line": 0})
	staff.set("moment_day", int(staff.call("_today")))
	year.set("month_s", 130.0)
	staff.call("tick", 2.1)
	var mo: Dictionary = game.call("staff_moment")
	ok("two minutes into October Pinky is offered partnership", str(mo.get("kind", "")) == "partner"
			and bool(mo.get("story", false)) and str(mo.get("name", "")) == "Pinky", str(mo))
	ok("NOT YET is taken", bool(game.call("staff_answer", "partner", "no")))
	staff.call("tick", 2.1)
	ok("no new offer right away", str((game.call("staff_moment") as Dictionary).get("kind", "")) != "partner")
	year.set("month_s", 130.0 + 245.0)
	staff.set("moment", {})
	staff.call("tick", 2.1)
	ok("asked again 4 minutes later", str((game.call("staff_moment") as Dictionary).get("kind", "")) == "partner")
	game.set("cash", 1.0e7)
	var pc: float = float((((game.call("staff_moment") as Dictionary)["options"] as Array)[0] as Dictionary)["cost"])
	ok("the scripted offer costs 12 minutes of takings", rel(pc, 12.0 * maxf(float(game.call("reward_rate_per_min")), 30.0), 0.05), "%.0f" % pc)
	ok("MAKE PARTNER makes her a partner", bool(game.call("staff_answer", "partner", "make")) and int(game.call("staff_partners")) == 1)
	ok("the partner goal is met", bool(goal("partner1").get("done", false)))
	staff.call("tick", 2.1)
	ok("no second offer in October (partners_max 1)", str((game.call("staff_moment") as Dictionary).get("kind", "")) != "partner"
			or not bool((game.call("staff_moment") as Dictionary).get("story", false)))

	# ================================================================ November: the hotel
	ok("no hotel in October", not bool(game.call("hotel_available")))
	month(8)
	ok("November: Diwali, the hotel goal and the Diwali bonus", str(ys()["festival"]) == "diwali" and not goal("hotel").is_empty()
			and str((game.call("staff_bonus_state") as Dictionary).get("title", "")).begins_with("DIWALI"))
	game.set("_renovations", 0)
	ok("no hotel before the Family Dhaba", not bool(game.call("hotel_available")))
	game.set("_renovations", 1)
	var hs: Dictionary = game.call("hotel_state")
	var want: float = float(hotel.call("_nice", 3000.0 * float(game.call("fame_mult")) * 4.0))
	ok("the hotel can open; opening = 3000 x the price multiplier x 4", bool(hs["available"]) and rel(float(hs["cost"]), want),
			"%.0f want %.0f (fame %.2f)" % [float(hs["cost"]), want, float(game.call("fame_mult"))])
	var rate0: float = float(game.call("rate_per_min"))
	var off0: float = float(game.call("real_income_per_min"))
	ok("OPEN works", bool(game.call("hotel_buy_open")) and bool(game.call("hotel_open")) and int(game.call("hotel_rooms")) == 1)
	ok("the hotel goal is met", bool(goal("hotel").get("done", false)))
	ok("one room only in November", not bool(game.call("hotel_buy_room")))
	var pm: float = float(hotel.call("per_min"))
	ok("the hotel's pay joins the HUD rate and the away pay", pm > 0.0 and rel(float(game.call("rate_per_min")), rate0 + pm, 0.01)
			and rel(float(game.call("real_income_per_min")), off0 + pm, 0.01), "pm %.2f" % pm)
	var g: float = float(hotel.call("guests"))
	ok("a night's guests = 0.35 x the travellers a minute", rel(g, 0.35 * float(game.call("travellers_per_min"))))
	var lv_cost: float = float(hotel.call("level_cost", 0))
	ok("room level 2 = 2,000 x the price multiplier x the month's dial", rel(lv_cost, float(hotel.call("_nice",
			2000.0 * float(game.call("fame_mult")) * float(game.call("year_dial")))), 0.01), "%.1f" % lv_cost)
	var ni0: float = float(hotel.call("night_income"))
	ok("UPGRADE raises the room and the night's pay", bool(game.call("hotel_buy_level", 0)) and float(hotel.call("night_income")) > ni0)
	ok("the room's look changes at level 3", int(hotel.call("look_of", 1)) == 1 and int(hotel.call("look_of", 3)) == 2
			and int(hotel.call("look_of", 5)) == 3)
	var paid_signal: Array = []
	game.connect("hotel_paid", func(a: float, gg: float) -> void: paid_signal.append([a, gg]))
	var cash0: float = float(game.get("cash"))
	var amt: float = float(hotel.call("debug_dawn"))
	ok("at dawn the guests pay the night's income", amt > 0.0 and rel(float(game.get("cash")), cash0 + amt, 0.001)
			and paid_signal.size() == 1, "%.2f" % amt)

	# ================================================================ December: rooms, the second partner, Izzat
	month(9)
	ok("December: the fog, four rooms allowed", str(ys()["festival"]) == "fog" and int((game.call("hotel_state") as Dictionary)["rooms_max"]) == 4)
	for _i in 3:
		game.call("hotel_buy_room")
	ok("four rooms meet the rooms goal", int(game.call("hotel_rooms")) == 4 and bool(goal("rooms4").get("done", false)))
	ok("no fifth room", not bool(game.call("hotel_buy_room")))
	var best_key: String = ""
	var best: int = -1
	for k in (staff.call("records") as Dictionary).keys():
		var r: Dictionary = (staff.call("records") as Dictionary)[k]
		if bool(r.get("on", false)) and not bool(r.get("partner", false)) and int(r.get("loy", 0)) > best:
			best = int(r.get("loy", 0))
			best_key = str(k)
	staff.call("debug_loyalty", "waiter:0", 95)
	staff.set("moment", {})
	year.set("month_s", 130.0)
	staff.set("sp_next", 0.0)
	staff.call("tick", 2.1)
	mo = game.call("staff_moment")
	ok("December's offer goes to the most loyal worker (Raju at 95)", str(mo.get("kind", "")) == "partner"
			and str(mo.get("key", "")) == "waiter:0", str(mo))
	ok("the second partner meets the goal", bool(game.call("staff_answer", "partner", "make"))
			and bool(goal("partner2").get("done", false)))
	izzat.call("tick", 1.1)
	var hist: int = (year.get("history") as Array).size()
	var stars: int = int(game.call("stars_total"))
	ok("Izzat opens in December with the back pay", bool((game.call("izzat_state") as Dictionary)["on"])
			and int((game.call("izzat_state") as Dictionary)["pts"]) == hist * 3 + stars,
			"%d (hist %d stars %d)" % [int((game.call("izzat_state") as Dictionary)["pts"]), hist, stars])
	izzat.call("debug_add", 100)
	var pt0: float = float(game.call("processing_time", "chai"))
	var im0: float = float(game.call("income_mult"))
	var ws0: float = float(game.call("waiter_speed_mult", 0))
	ok("QUICK HANDS: cooks 4 % faster", bool(game.call("izzat_buy", "cooks")) and rel(float(game.call("processing_time", "chai")), pt0 / 1.04, 0.001))
	ok("FAST FEET: waiters 4 % faster", bool(game.call("izzat_buy", "waiters")) and rel(float(game.call("waiter_speed_mult", 0)), ws0 * 1.04, 0.001))
	ok("GOOD NAME: prices 3 % up", bool(game.call("izzat_buy", "prices")) and rel(float(game.call("income_mult")), im0 * 1.03, 0.001))
	var p0: int = int((game.call("izzat_state") as Dictionary)["pts"])
	izzat.call("on_event_step", 2)
	ok("a festival step pays Izzat (step 3: 3)", int((game.call("izzat_state") as Dictionary)["pts"]) == p0 + 3)
	izzat.call("on_month_closed")
	ok("closing a month pays 3", int((game.call("izzat_state") as Dictionary)["pts"]) == p0 + 6)
	for _i in 4:
		game.call("izzat_buy", "cooks")
	ok("a perk stops at level 3", int(izzat.call("level", "cooks")) == 3)

	# ================================================================ save and load
	var rooms_before: Array = (hotel.get("rooms") as Array).duplicate()
	var izz_before: Dictionary = (game.call("izzat_state") as Dictionary).duplicate(true)
	game.call("save_game")
	game.call("_reset_state")
	ok("load_game", bool(game.call("load_game")))
	hotel = game.call("system", "hotel")
	izzat = game.call("system", "izzat")
	ok("the hotel survives a reload", bool(game.call("hotel_open")) and (hotel.get("rooms") as Array) == rooms_before)
	ok("Izzat and the perks survive a reload", int((game.call("izzat_state") as Dictionary)["pts"]) == int(izz_before["pts"])
			and int(izzat.call("level", "cooks")) == 3)

	# ================================================================ without the year
	year.set("_args_off", true)
	ok("with the year off: no hotel pay in the rate, no perks", not bool(game.call("hotel_available"))
			and rel(float(game.call("income_mult")), 1.0 * float(game.call("_sys_float", "staff", "income_mult", [], 1.0)), 0.001)
			and int(izzat.call("level", "cooks")) == 0)
	year.set("_args_off", false)

	game.call("wipe_save")
	print("STAGE4_TEST fails=%d" % fails)
	printerr("STAGE4_TEST fails=%d" % fails)
	quit(fails)
