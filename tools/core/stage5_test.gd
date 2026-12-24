extends SceneTree
## Year one, Stage 5 (23 Dec 2026): months 10 to 12 (January to March) - the
## move to NH 48 (locked until January, the year's price and building time,
## the prices before and after it, what resets and what carries over: staff
## records, partners, recipe stars by menu place, Izzat), the old dhaba as a
## branch run by Pinky (module "branch"), NH 48's own hotel (closed until
## February), the third partner, the Holi bonus, the closing scene and the
## year review, free play after March, and save / load. QA slot only:
##   build/tools/gdtest.sh SLOT tools/core/stage5_test.gd LOG 300

var fails := 0
var n_ok := 0
var game: Node
var year: Object
var staff: Object
var hotel: Object
var izzat: Object
var stars: Object
var branch: Object


func ok(name: String, cond: bool, extra: String = "") -> void:
	var line: String = ("PASS " if cond else "FAIL ") + name + ((" | " + extra) if extra != "" else "")
	print(line)
	printerr(line)
	if cond:
		n_ok += 1
	else:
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


func mods() -> void:
	year = game.call("system", "year")
	staff = game.call("system", "staff")
	hotel = game.call("system", "hotel")
	izzat = game.call("system", "izzat")
	stars = game.call("system", "stars")
	branch = game.call("system", "branch")


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	game = root.get_node("Game")
	await process_frame
	game.call("wipe_save")
	mods()
	ok("module branch loads", branch != null)
	if branch == null:
		quit(1)
		return
	var eco: Dictionary = game.get("eco")
	(game.get("tutorial") as Dictionary)["done"] = true
	year.call("tick", 0.1)

	# ================================================================ the data
	var ids: Array = []
	for m in (eco["year"]["months"] as Array):
		ids.append(str((m as Dictionary)["id"]))
	ok("twelve months: April to March", ids.size() == 12 and ids[9] == "january" and ids[10] == "february" and ids[11] == "march", str(ids))
	for f in ["lohri", "basant", "holi"]:
		ok("festival %s is a full guest rush" % f, ((eco["event"] as Dictionary).get(f, {}) as Dictionary).get("steps", []) == [24.0, 60.0, 126.0]
				or str(((eco["event"] as Dictionary).get(f, {}) as Dictionary).get("steps", [])) .contains("126"))

	# ================================================================ December: a grown first dhaba
	game.set("_renovations", 1)
	game.call("set_stage", 2)
	game.set("cash", 1.0e9)
	month(9)
	for id in ["chai", "tandoor", "lassi", "kadai"]:
		var s: Dictionary = game.call("_state", id)
		s["built"] = true
		s["level"] = 180
		s["employees"] = 3
	for _i in 3:
		game.call("buy_waiter_hire")
		game.call("buy_table")
	game.call("buy_galla_hire")
	staff.call("sync")
	stars.call("tick", 1.1)   # the snapshot
	var dc: Dictionary = game.get("dish_counts")
	dc["chai." + _key("chai", 0)] = 5000
	dc["kadai." + _key("kadai", 3)] = 700
	stars.call("tick", 1.1)
	izzat.call("tick", 1.1)
	izzat.call("tick", 1.1)
	izzat.call("debug_add", 40)
	game.call("izzat_buy", "cooks")
	game.call("hotel_buy_open")
	game.call("hotel_buy_room")
	(( staff.get("workers") as Dictionary)["cook:chai:0"] as Dictionary)["partner"] = true
	((staff.get("workers") as Dictionary)["waiter:0"] as Dictionary)["partner"] = true
	staff.call("debug_loyalty", "cook:chai:0", 90)
	staff.call("debug_loyalty", "cook:chai:2", 77)
	staff.call("debug_loyalty", "cook:kadai:0", 66)
	var pinky: String = str(((staff.get("workers") as Dictionary)["cook:chai:0"] as Dictionary)["name"])
	ok("Pinky cooks the chai on the first highway", pinky == "Pinky" and str(game.call("station_staff_name", "chai", 0)) == "Pinky")
	ok("the move is locked in December, opens in January", str((game.call("location_state", "nh48") as Dictionary)["reason"]) == "month"
			and str((game.call("location_state", "nh48") as Dictionary)["reason_text"]).contains("JANUARY"))
	ok("no branch before the move", not bool(game.call("branch_on")))

	# ================================================================ January before the move
	month(10)
	ok("January: Lohri, four goals", str(ys()["festival"]) == "lohri" and int(ys()["total"]) == 4)
	ok("the old prices hold until the move", rel(float(game.call("year_dial")), 0.342) and rel(float(year.call("level_mult", 180)), 1.0)
			and int(game.call("year_cap", "level_cap", 350)) == 280)
	ok("nothing of the old dhaba counts for the new one", not bool(goal("nh48")["done"]) and not bool(goal("kadai48")["done"])
			and not bool(goal("lv50j")["done"]) and int(goal("lv50j")["have"]) == 0)
	var ls: Dictionary = game.call("location_state", "nh48")
	ok("the move is open and costs 57,500", bool(ls["unlocked"]) and rel(float(ls["cost"]), 57500.0)
			and rel(float((game.call("move_preview", "nh48") as Dictionary)["cost"]), 57500.0), str(ls))
	ok("the move card says Pinky stays", str((game.call("move_preview", "nh48") as Dictionary)["adds"]).contains("Pinky")
			and not str((game.call("move_preview", "nh48") as Dictionary)["keeps"]).contains("Pinky"))
	ok("built in 3 minutes in a year game", rel(float(game.call("build_dur", "move")), 180.0))
	var old_total: int = int(game.call("stars_total"))
	var chai_stars: int = int(game.call("dish_stars", "chai." + _key("chai", 0)))
	var kadai_stars: int = int(game.call("dish_stars", "kadai." + _key("kadai", 3)))
	ok("the old menu has stars", chai_stars > 0 and kadai_stars > 0 and old_total == chai_stars + kadai_stars, "%d + %d" % [chai_stars, kadai_stars])
	var old_kadai_key: String = _key("kadai", 3)
	var izz0: Dictionary = (game.call("izzat_state") as Dictionary).duplicate(true)
	var partners0: int = int(game.call("staff_partners"))
	var hp: float = float(game.call("hotel_per_min"))
	var take0: float = float(game.call("real_income_per_min")) - hp
	var cash0: float = float(game.get("cash"))

	ok("MOVE starts the building", bool(game.call("move_highway", "nh48")) and str(game.call("build_job_kind")) == "move"
			and rel(float(game.get("cash")), cash0 - 57500.0, 0.0001))
	ok("the old dhaba trades while it is built", str(game.call("location_id")) == "nh44" and int(game.call("station_level", "chai")) == 180)
	take0 = float(game.call("real_income_per_min")) - float(game.call("hotel_per_min"))
	game.call("finish_build_job_now", "test")
	await process_frame

	# ================================================================ after the move
	ok("the dhaba stands on NH 48", str(game.call("location_id")) == "nh48" and bool(goal("nh48")["done"]))
	ok("the counters start again", int(game.call("station_level", "chai")) == 1 and not bool(game.call("is_built", "kadai")))
	ok("January's own prices now", rel(float(game.call("year_dial")), 8.542) and int(game.call("year_cap", "level_cap", 350)) == 150)
	ok("the branch opened with Pinky", bool(game.call("branch_on")) and str((game.call("branch_state") as Dictionary)["manager"]) == "Pinky")
	var bpm: float = float(branch.call("per_min"))
	ok("it pays a quarter of the old takings and hotel", hp > 0.0 and rel(bpm, 0.25 * (take0 + hp), 0.01), "%.1f of %.1f + %.1f" % [bpm, take0, hp])
	ok("its pay is in the HUD rate and the away pay", float(game.call("rate_per_min")) > bpm and float(game.call("real_income_per_min")) > bpm)
	ok("but not in the reward rate", float(game.call("reward_rate_per_min")) < bpm, "%.2f" % float(game.call("reward_rate_per_min")))
	game.set("_foreground", true)
	var c1: float = float(game.get("cash"))
	for _i in 31:
		branch.call("tick", 1.0)
	ok("Pinky sends the money every 30 s", rel(float(game.get("cash")) - c1, bpm * 0.5, 0.01) and float((game.call("branch_state") as Dictionary)["galla"]) < bpm * 0.05,
			"%.2f" % (float(game.get("cash")) - c1))
	ok("Sonu makes the chai on NH 48", str(game.call("station_staff_name", "chai", 0)) == "Sonu"
			and str(game.call("station_staff_name", "tandoor", 0)) == "Balwant")
	staff.call("sync")
	var w: Dictionary = staff.get("workers")
	ok("Pinky's record is with the branch, still a partner", w.has("branch:chai") and str((w["branch:chai"] as Dictionary)["name"]) == "Pinky"
			and bool((w["branch:chai"] as Dictionary)["partner"]) and int((w["branch:chai"] as Dictionary)["loy"]) == 90
			and int(game.call("staff_partners")) == partners0, str(partners0))
	ok("Sonu keeps his hearts at the first slot", str((w["cook:chai:0"] as Dictionary)["name"]) == "Sonu" and int((w["cook:chai:0"] as Dictionary)["loy"]) == 77)
	ok("the kadai's cook waits with his hearts", w.has("cook:kadai:0") and int((w["cook:kadai:0"] as Dictionary)["loy"]) == 66
			and not bool((w["cook:kadai:0"] as Dictionary)["on"]))
	ok("the stars moved to the same menu places", int(game.call("dish_stars", "chai." + _key("chai", 0))) == chai_stars
			and int(game.call("dish_stars", "kadai." + _key("kadai", 3))) == kadai_stars and _key("kadai", 3) != old_kadai_key,
			"%s -> %s" % [old_kadai_key, _key("kadai", 3)])
	ok("every star still counts", int(game.call("stars_total")) == old_total)
	stars.call("tick", 1.1)
	ok("and none is given twice", int(game.call("stars_total")) == old_total)
	izzat.call("tick", 1.1)
	ok("Izzat and its perks carry over", int((game.call("izzat_state") as Dictionary)["pts"]) == int(izz0["pts"]) and int(izzat.call("level", "cooks")) == 1)
	ok("the old hotel stayed behind; the new one waits for February", not bool(game.call("hotel_open")) and not bool(game.call("hotel_available"))
			and str(game.call("year_hotel_opens")) == "FEBRUARY" and float(game.call("hotel_per_min")) == 0.0)

	# ================================================================ save and load on NH 48
	game.call("save_game")
	game.call("_reset_state")
	ok("load_game", bool(game.call("load_game")))
	mods()
	ok("the branch, the stars and the records survive a reload", bool(game.call("branch_on")) and rel(float(branch.call("per_min")), bpm, 0.001)
			and int(game.call("stars_total")) == old_total and (staff.get("workers") as Dictionary).has("branch:chai")
			and str(game.call("station_staff_name", "chai", 0)) == "Sonu")

	# ================================================================ February
	month(11)
	ok("February: Basant, six goals", str(ys()["festival"]) == "basant" and int(ys()["total"]) == 6)
	ok("the prices of February", rel(float(game.call("year_dial")), 2.271))
	ok("NH 48's hotel can open now", bool(game.call("hotel_available")) and not bool(goal("hotel48")["done"]))
	game.set("cash", 1.0e9)
	ok("a room on NH 48 pays 2.5 times the usual night (owner, 24 Dec)",
			rel(float(hotel.call("room_rate", 1)), 2.5 * 600.0 * float(hotel.call("_mult")), 0.001), "%.0f" % float(hotel.call("room_rate", 1)))
	ok("it opens with one room, no more this month", bool(game.call("hotel_buy_open")) and int(game.call("hotel_rooms")) == 1
			and not bool(game.call("hotel_buy_room")) and bool(goal("hotel48")["done"]))
	staff.set("moment", {})
	year.set("month_s", 130.0)
	staff.set("sp_next", 0.0)
	staff.call("sync")
	staff.call("tick", 2.1)
	var mo: Dictionary = game.call("staff_moment")
	ok("a third partner is offered", str(mo.get("kind", "")) == "partner" and bool(mo.get("story", false)), str(mo.get("name", "")))
	ok("the third partner meets the goal", bool(game.call("staff_answer", "partner", "make")) and int(game.call("staff_partners")) == 3
			and bool(goal("partner3")["done"]))

	# ================================================================ March and the end
	month(12)
	ok("March: Holi, four goals and the Holi bonus", str(ys()["festival"]) == "holi" and int(ys()["total"]) == 4
			and str((game.call("staff_bonus_state") as Dictionary).get("title", "")).begins_with("HOLI"))
	for _i in 3:
		game.call("hotel_buy_room")
	ok("four rooms may be built", int(game.call("hotel_rooms")) == 4 and bool(goal("rooms3")["done"]))
	ok("no scene before the goals are met", not bool(game.call("year_scene_due")) and not bool(game.call("year_review_due")))
	game.call("debug_year_finish")
	ok("the Holi scene is due once March is done", bool(game.call("year_scene_due")))
	ok("the books can be closed", not (game.call("year_close_month") as Dictionary).is_empty())
	ok("the year is over", bool(game.call("year_over")) and bool(ys()["over"]) and bool(game.call("year_on")))
	ok("the review waits for the scene", bool(game.call("year_scene_due")) and not bool(game.call("year_review_due")))
	game.call("year_scene_done")
	ok("then the review is due", not bool(game.call("year_scene_due")) and bool(game.call("year_review_due")))
	var rv: Dictionary = game.call("year_review")
	ok("the review holds March's books, partners and stars", (rv["months"] as Array).size() == 1
			and str(((rv["months"] as Array)[0] as Dictionary)["name"]) == "MARCH" and int(rv["partners"]) == 3 and int(rv["stars"]) == old_total, str(rv))
	game.call("year_review_seen")
	ok("it opens by itself only once", not bool(game.call("year_review_due")))
	ok("free play: no goals, no locks, the branch and the hotel still pay", (ys()["goals"] as Array).is_empty() and bool(game.call("branch_on"))
			and float(game.call("hotel_per_min")) > 0.0 and int(game.call("year_cap", "level_cap", 350)) == 350
			and rel(float(game.call("year_dial")), 1.415))
	ok("no festival, the weekend baraat may come back", str(game.call("year_festival")) == "" and not bool((game.call("system", "event") as Object).call("_year_on")))
	game.call("save_game")
	game.call("_reset_state")
	game.call("load_game")
	mods()
	ok("the finished year survives a reload", bool(game.call("year_over")) and not bool(game.call("year_review_due")) and not bool(game.call("year_scene_due")))

	# ================================================================ without the year
	year.set("_args_off", true)
	ok("with the year off: no branch pay, Pinky back at the counter", float(branch.call("per_min")) == 0.0
			and str(game.call("station_staff_name", "chai", 0)) == "Pinky")
	ok("and the plain price and time of the move", rel(float(game.call("year_promo_cost", "move")), 1.0) and rel(float(game.call("build_dur", "move")), 1800.0))
	year.set("_args_off", false)

	game.call("wipe_save")
	print("STAGE5_TEST fails=%d ok=%d" % [fails, n_ok])
	printerr("STAGE5_TEST fails=%d ok=%d" % [fails, n_ok])
	quit(fails)


func _key(sid: String, k: int) -> String:
	return str((game.call("dish_ids", sid) as Array)[k]).get_slice(".", 1)
