extends SceneTree
## Year one, Stage 2 (17 Dec 2026): staff careers (module "staff"), the clock
## guard, the salaam's staff gift, Simran's daily notes, the partners' away
## pay, the CHOWKIDAR's two levels, the shift report, and the TEAM button and
## card. Run in a QA slot only (never on the real project or the real save):
##   build/tools/gdtest.sh SLOT tools/core/staff_test.gd LOG 300
## Time is moved with Game's debug date pin (_date_pin).

const DAY := 86400

var fails := 0
var game: Node
var refs: Node
var staff: Object
var year: Object


func ok(name: String, cond: bool, extra: String = "") -> void:
	var line: String = ("PASS " if cond else "FAIL ") + name + ((" | " + extra) if extra != "" else "")
	print(line)
	printerr(line)
	if not cond:
		fails += 1


func frames(n: int) -> void:
	for i in n:
		await process_frame


func rel(a: float, b: float, tol: float = 0.002) -> bool:
	return absf(a - b) <= absf(b) * tol + 0.011


func pin(unix: int) -> void:
	game.set("_date_pin", unix)
	game.set("_date_pin_ticks", Time.get_ticks_msec())


func now() -> int:
	return int(game.call("now_unix"))


func step() -> void:
	staff.call("tick", 2.1)


func rec(key: String) -> Dictionary:
	return (staff.call("records") as Dictionary).get(key, {})


func loy(key: String) -> int:
	return int(rec(key).get("loy", -1))


func moment() -> Dictionary:
	return game.call("staff_moment")


## The next local Saturday at noon on or after `from`.
func saturday_after(from: int) -> int:
	var bias: int = int(Time.get_time_zone_from_system().get("bias", 0)) * 60
	var t: int = from
	for i in 8:
		var wd: int = int(Time.get_date_dict_from_unix_time(t + bias)["weekday"])
		if wd == 6:
			var day0: int = int(floor(float(t + bias) / DAY)) * DAY - bias
			return day0 + 12 * 3600
		t += DAY
	return from


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	game = root.get_node("Game")
	refs = root.get_node("Refs")
	await process_frame
	game.call("wipe_save")
	staff = game.call("system", "staff")
	year = game.call("system", "year")
	var sat: int = saturday_after(1765000000)
	pin(sat - DAY)    # a Friday
	(game.get("tutorial") as Dictionary)["done"] = true

	# ================================================================ off without the year
	staff.call("sync")
	ok("careers are off while the year is off", not bool(game.call("staff_on")))
	year.call("load_dict", {})          # an old save: the year never starts
	year.call("tick", 0.1)
	step()
	ok("no moment, no multipliers on an old save", moment().is_empty() and rel(float(staff.call("income_mult")), 1.0)
			and rel(float(staff.call("station_mult", "chai")), 1.0))

	# ================================================================ start
	year.call("debug_start", 1)
	staff.call("sync")
	ok("careers run with the year", bool(game.call("staff_on")))
	var team: Array = game.call("staff_team")
	ok("every worker starts at 1 heart", team.size() >= 2 and int((team[0] as Dictionary)["hearts"]) == 1
			and loy("cook:chai:0") == 20, str(team))
	var base_proc: float = float(game.call("processing_time", "chai"))
	var base_inc: float = float(game.call("income_mult"))

	# ================================================================ hearts
	staff.call("debug_loyalty", "cook:chai:0", 60)
	ok("3 hearts: the counter works 5 % faster", rel(float(game.call("processing_time", "chai")), base_proc / 1.05),
			"%f vs %f" % [float(game.call("processing_time", "chai")), base_proc])
	for k in (staff.call("records") as Dictionary).keys():
		staff.call("debug_loyalty", str(k), 80)
	ok("4 hearts for all: the regulars tip 5 %", rel(float(game.call("income_mult")), base_inc * 1.05))
	var w0: float = float(game.call("waiter_speed_mult", 0))
	ok("a waiter at 3+ hearts is 5 % faster", rel(w0, pow(float((game.get("eco") as Dictionary)["waiters"].get("speed_step", 1.05)),
			float(int(game.call("waiter_level", 0)) - 1)) * 1.05))
	for k in (staff.call("records") as Dictionary).keys():
		staff.call("debug_loyalty", str(k), 20)

	# ================================================================ days
	step()
	var l0: int = loy("cook:chai:0")
	pin(sat)
	step()
	ok("a real day on the floor: +1 heart point", loy("cook:chai:0") == l0 + 1, "%d -> %d" % [l0, loy("cook:chai:0")])
	pin(sat + 20 * DAY)
	step()
	ok("a long absence counts at most 5 days a week", loy("cook:chai:0") <= l0 + 1 + 5, str(loy("cook:chai:0")))
	pin(sat)                            # (the guard keeps max_seen; the pin is the debug clock)

	# ================================================================ moments
	staff.set("moment", {})
	staff.set("moment_day", -1)
	year.set("month_s", 100.0)
	step()
	ok("the year's first moment waits 10 minutes into April", moment().is_empty())
	year.set("month_s", 700.0)
	step()
	var m: Dictionary = moment()
	ok("Saturday's moment is payday", str(m.get("kind", "")) == "payday" and (m["options"] as Array).size() == 1, str(m))
	var before: int = loy("waiter:0")
	ok("PAY WAGES: +5 for everyone", bool(game.call("staff_answer", "payday", "pay")) and loy("waiter:0") == before + 5
			and moment().is_empty())
	step()
	ok("one moment a day", moment().is_empty())

	# hike
	pin(sat + DAY)
	game.call("debug_set_level", "chai", 25)
	staff.call("debug_loyalty", "cook:chai:0", 40)
	step()
	m = moment()
	ok("a 2-heart worker at Lv 25 asks for a raise", str(m.get("kind", "")) == "hike" and str(m.get("key", "")) == "cook:chai:0", str(m))
	var price: float = float(((m.get("options", [{}]) as Array)[0] as Dictionary).get("cost", 0.0))
	game.call("debug_set_cash", price + 50.0)
	ok("PAY RAISE: +10, paid at the price shown", bool(game.call("staff_answer", "hike", "pay")) and loy("cook:chai:0") == 50
			and rel(float(game.get("cash")), 50.0) and (rec("cook:chai:0")["hikes"] as Array).has(25))
	ok("a hike never blocks levelling", not bool(game.call("level_maxed", "chai")))
	# decline
	staff.call("debug_loyalty", "galla:0", 40)
	game.call("debug_set_level", "chai", 50)
	staff.set("moment", {})
	((staff.get("workers") as Dictionary)["cook:chai:0"] as Dictionary)["ask_m"] = 0
	staff.call("debug_moment", "hike")
	m = moment()
	var hk: String = str(m.get("key", ""))
	var hl: int = loy(hk)
	ok("NOT NOW: -10 and asks again after 3 days", bool(game.call("staff_answer", "hike", "no")) and loy(hk) == hl - 10
			and int(rec(hk)["ask_after"]) >= now() + 3 * DAY - 5, hk)

	# stay incentive
	for k in (staff.call("records") as Dictionary).keys():
		staff.call("debug_loyalty", str(k), 70)
	staff.call("debug_loyalty", "cook:chai:0", 25)
	staff.set("moment", {})
	staff.call("debug_moment", "stay")
	ok("nobody is offered a job in their first 3 days", str(moment().get("kind", "")) != "stay")
	for k in (staff.get("workers") as Dictionary).keys():
		((staff.get("workers") as Dictionary)[k] as Dictionary)["joined_day"] = int(staff.call("_today")) - 5
	staff.call("debug_moment", "stay")
	m = moment()
	ok("a hotel's offer goes to the least loyal worker under 3 hearts", str(m.get("kind", "")) == "stay"
			and str(m.get("key", "")) == "cook:chai:0" and (m["options"] as Array).size() == 3, str(m))
	ok("RANI TALKS needs 2 hearts", not bool(((m["options"] as Array)[1] as Dictionary)["can"])
			and not bool(game.call("staff_answer", "stay", "talk")))
	var p0: float = float(game.call("processing_time", "chai"))
	ok("LET GO: two days' leave", bool(game.call("staff_answer", "stay", "go"))
			and int(rec("cook:chai:0")["leave_until"]) >= now() + 2 * DAY - 5)
	ok("on leave the counter is 20 % slower", rel(float(game.call("processing_time", "chai")), p0 / 0.8),
			"%f vs %f" % [float(game.call("processing_time", "chai")), p0])
	pin(sat + 4 * DAY)
	ok("back after two days", rel(float(game.call("processing_time", "chai")), p0))

	# festival bonus: generous
	var bs: Dictionary = game.call("staff_bonus_state")
	var gen: float = float(((bs["options"] as Array)[2] as Dictionary)["cost"])
	game.call("debug_set_cash", gen + 10.0)
	var lw: int = loy("waiter:0")
	var pg: float = float(game.call("processing_time", "chai"))
	ok("GENEROUS: +20, a gift box back, 10 % faster this month", bool(game.call("staff_answer", "bonus", "generous"))
			and loy("waiter:0") == mini(100, lw + 20) and float(game.get("cash")) > 10.0
			and rel(float(game.call("processing_time", "chai")), pg / 1.1))

	# partner
	ok("no partner offer before a month allows partners", str(staff.call("_partner_due")) == "")
	var md: Dictionary = (game.get("eco") as Dictionary)["year"]["months"][0]
	md["partners_max"] = 1
	game.call("debug_set_level", "chai", 100)
	staff.call("debug_loyalty", "cook:chai:0", 100)
	rec("cook:chai:0")
	((staff.get("workers") as Dictionary)["cook:chai:0"] as Dictionary)["joined_month"] = -6
	ok("5 hearts, Lv 100 and 6 months: a partner offer", str(staff.call("_partner_due")) == "cook:chai:0")
	var cap0: float = float(game.call("offline_cap_s"))
	var inc0: float = float(game.call("income_mult"))
	staff.set("moment", {})
	staff.call("debug_moment", "partner")
	game.call("debug_set_cash", 1.0e7)
	ok("MAKE PARTNER", bool(game.call("staff_answer", "partner", "make")) and int(staff.call("partners")) == 1)
	ok("a partner adds 2 h to the away limit", rel(float(game.call("offline_cap_s")), cap0 + 7200.0))
	ok("a partner takes 10 % of their counter", float(game.call("income_mult")) < inc0)
	md.erase("partners_max")

	# ================================================================ CHOWKIDAR, salaam, Simran, report
	ok("a year game's CHOWKIDAR has 2 levels", int((game.call("watch_state") as Dictionary)["max"]) == 2)
	var gift: Object = game.call("system", "gift")
	gift.set("claimed", 6)
	gift.set("last_day", -1)
	gift.call("debug_now", now())
	game.set("free_play_s", 999.0)
	var lg: int = loy("waiter:0")
	ok("the salaam's day 7 brings a staff gift", float(game.call("claim_gift")) > 0.0 and loy("waiter:0") == mini(100, lg + 10))
	var story: Object = game.call("system", "story")
	story.call("debug_send", "day1")
	story.set("_daily_day", -1)
	ok("Simran's daily note: none on the first day", not bool(story.call("_daily_check")))
	pin(sat + 5 * DAY)
	ok("Simran's daily note the next day", bool(story.call("_daily_check")) and bool(story.call("has", "daily_1")))
	ok("only one a day", not bool(story.call("_daily_check")))
	ok("Rani's shift report", str(game.call("shift_report", 500.0)).contains("travellers"), str(game.call("shift_report", 500.0)))

	# ================================================================ clock guard and save
	game.set("_date_pin", -1)
	var real: float = Time.get_unix_time_from_system()
	game.set("max_seen", real + 50000.0)
	ok("the clock guard: the date never runs back", int(game.call("now_unix")) >= int(real + 49999.0))
	game.set("max_seen", 0.0)
	pin(sat + 5 * DAY)
	staff.call("debug_moment", "thanks")
	game.call("save_game")
	var l_before: int = loy("waiter:0")
	game.call("_reset_state")
	ok("load_game", bool(game.call("load_game")))
	staff = game.call("system", "staff")
	ok("careers survive a reload", loy("waiter:0") == l_before and str(moment().get("kind", "")) == "thanks"
			and int(staff.call("partners")) == 1)

	game.call("wipe_save")
	game.set("_date_pin", -1)
	await _screens()

	print("STAFF_TEST fails=%d" % fails)
	printerr("STAFF_TEST fails=%d" % fails)
	quit(fails)


func _screens() -> void:
	change_scene_to_file("res://scenes/main3.tscn")
	var t := 0.0
	while t < 30.0 and (refs.get("ui") == null or refs.get("world") == null):
		await create_timer(0.1).timeout
		t += 0.1
	var ui: Node = refs.get("ui")
	if ui == null:
		ok("the scene loads", false)
		return
	await frames(30)
	var d: Node = refs.get("director")
	if d != null and bool(d.call("is_active")):
		d.call("skip")
	await create_timer(3.0).timeout
	var dlg: Node = refs.get("dialogue")
	if dlg != null and bool(dlg.call("is_open")):
		dlg.call("close")
	await create_timer(1.0).timeout
	staff = game.call("system", "staff")
	staff.call("sync")
	var hud: Node = ui.get("hud")
	var tb: Control = hud.call("anchor", "team_button")
	await create_timer(1.0).timeout
	ok("TEAM shows in a year game", tb != null and tb.visible and tb.modulate.a > 0.5)
	(tb as Object).emit_signal("tapped")
	await frames(20)
	var pop: Control = ui.get("team_popup")
	ok("TEAM opens the team card with every worker", pop != null and bool(pop.call("is_open"))
			and (pop.get("_list") as Control).get_child_count() >= 2)
	(pop.get("close_button") as Object).emit_signal("tapped")
	await create_timer(0.6).timeout
	staff.call("debug_moment", "payday")
	await create_timer(1.0).timeout
	ui.call("open_team")
	await frames(20)
	var btns: Array = pop.get("option_buttons")
	ok("the card shows payday with PAY WAGES", btns.size() == 1 and str(pop.get("_kind")) == "payday")
	if btns.size() == 1:
		(btns[0] as Object).emit_signal("tapped")
		await frames(10)
	ok("answering clears the moment", (game.call("staff_moment") as Dictionary).is_empty())
	(pop.get("close_button") as Object).emit_signal("tapped")
	await create_timer(0.6).timeout
	# The month card's DECIDE opens the bonus.
	ui.call("open_year", "goals")
	await frames(20)
	var yp: Control = ui.get("year_popup")
	var decide: Control = null
	for r in (yp.get("_rows") as Array):
		var b: Variant = (r as Dictionary).get("pay")
		if b is Control and str((b as Control).name).begins_with("Decide"):
			decide = b
	ok("the April card has DECIDE on the bonus", decide != null and decide.visible)
	if decide != null:
		(decide as Object).emit_signal("tapped")
		await create_timer(0.5).timeout
		ok("DECIDE opens the TEAM card's bonus", str(ui.get("current_popup")) == "team" and str(pop.get("mode")) == "bonus"
				and (pop.get("option_buttons") as Array).size() == 3)
		((pop.get("option_buttons") as Array)[0] as Object).emit_signal("tapped")
		await frames(10)
		ok("NONE decides it", bool(game.call("staff_bonus_decided")))
