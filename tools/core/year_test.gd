extends SceneTree
## Year one, Stage 1 (17 Dec 2026): the month frame (module "year"), the
## festival list (module "event"), the worker records (module "staff"), the
## month chip, the goals card and Rani's hisaab card. Run in a QA slot only
## (never on the real project or the real save):
##   build/tools/gdtest.sh SLOT tools/core/year_test.gd LOG 300
## Part 1 checks the rules on Game alone; part 2 loads the scene, skips the
## tutorial and walks April from the chip to START MAY.

var fails := 0
var game: Node
var refs: Node
var year: Object
var event: Object


func ok(name: String, cond: bool, extra: String = "") -> void:
	var line: String = ("PASS " if cond else "FAIL ") + name + ((" | " + extra) if extra != "" else "")
	print(line)
	printerr(line)
	if not cond:
		fails += 1


func frames(n: int) -> void:
	for i in n:
		await process_frame


func ys() -> Dictionary:
	return game.call("year_state")


func goal(id: String) -> Dictionary:
	for g in (ys().get("goals", []) as Array):
		if str((g as Dictionary).get("id", "")) == id:
			return g
	return {}


func rel(a: float, b: float, tol: float = 0.002) -> bool:
	return absf(a - b) <= absf(b) * tol + 0.011


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	game = root.get_node("Game")
	refs = root.get_node("Refs")
	await process_frame
	game.call("wipe_save")
	year = game.call("system", "year")
	event = game.call("system", "event")
	ok("modules year, event and staff load", year != null and event != null and game.call("system", "staff") != null)
	if year == null or event == null:
		quit(1)
		return
	var eco: Dictionary = game.get("eco")
	var april: Dictionary = (eco["year"]["months"] as Array)[0]

	# ================================================================ start
	year.call("tick", 0.1)
	ok("the year is off before the tutorial ends", not bool(game.call("year_on")) and int(game.call("year_month")) == 0)
	(game.get("tutorial") as Dictionary)["done"] = true
	year.call("tick", 0.1)
	var st: Dictionary = ys()
	ok("April opens when the tutorial is done", bool(game.call("year_on")) and int(st["month"]) == 1
			and str(st["name"]) == "APRIL" and int(st["total"]) == 3 and str(st["festival"]) == "baisakhi", str(st))

	# ================================================================ prices
	var c_on: float = float(game.call("level_cost", "chai"))
	year.set("_args_off", true)
	var c_off: float = float(game.call("level_cost", "chai"))
	var m_off: float = float(game.call("difficulty_cost_mult"))
	year.set("_args_off", false)
	var lv: int = int(game.call("station_level", "chai"))
	ok("Level Up below Lv 25 costs today's price x the dial x 1.03 per level (no tutorial exemption)",
			rel(c_on / c_off, float(april["dial"]) * pow(1.03, lv), 0.01), "lv %d on %.2f off %.2f" % [lv, c_on, c_off])
	game.call("debug_set_level", "chai", 30)
	c_on = float(game.call("level_cost", "chai"))
	year.set("_args_off", true)
	c_off = float(game.call("level_cost", "chai"))
	year.set("_args_off", false)
	ok("Level Up at Lv 30 costs x dial x 1.03^30", rel(c_on / c_off, float(april["dial"]) * pow(1.03, 30), 0.01),
			"on %.2f off %.2f" % [c_on, c_off])
	ok("the dial multiplies the other costs", rel(float(game.call("difficulty_cost_mult")), m_off * float(april["dial"])))
	ok("the CHOWKIDAR keeps the plain dial", rel(float(game.call("difficulty_base_mult")), m_off))

	# ================================================================ locks
	game.call("set_stage", 1)
	ok("the lassi waits for May", str(game.call("build_block_reason", "lassi")) == "month:MAY",
			str(game.call("build_block_reason", "lassi")))
	ok("the kadai still needs the dhaba first", str(game.call("build_block_reason", "kadai")).begins_with("stage:"))
	var gr: Dictionary = game.call("growth_state")
	ok("the dhaba build opens in June (Stage 3)", str(gr.get("reason", "")) == "needs" and str(gr.get("needs_name", "")) == "JUNE", str(gr))
	ok("April caps: 3 tables, 2 waiters, 1 cashier (never below what is owned)",
			int(game.call("table_max")) == maxi(3, int(game.call("table_count")))
			and int(game.call("waiter_max")) == maxi(2, int(game.call("waiter_count")))
			and int(game.call("galla_max")) == maxi(1, int(game.call("galla_count"))),
			"tables %d waiters %d gallas %d" % [game.call("table_max"), game.call("waiter_max"), game.call("galla_max")])
	var ws: Dictionary = game.call("watch_state")
	ok("the CHOWKIDAR is locked in April (opens in June)", not bool(ws["unlocked"]) and str(ws.get("opens", "")) == "JUNE", str(ws))
	ok("the level limit is April's", int(game.call("level_cap", "chai")) == int(april["level_cap"]))
	ok("the next build skips month-locked counters", str(game.call("next_build_id")) != "lassi")

	# ================================================================ goals
	game.call("debug_set_level", "chai", 24)
	ok("Lv 24 does not meet the level goal", not bool(goal("lv25").get("done", true)))
	game.call("debug_set_level", "chai", 25)
	ok("Lv 25 meets the level goal (every built counter)", bool(goal("lv25").get("done", false)), str(goal("lv25")))
	# Stage 2: the bonus goal is the festival bonus, met by any choice.
	var staff0: Object = game.call("system", "staff")
	staff0.call("sync")
	var bs: Dictionary = game.call("staff_bonus_state")
	ok("the Baisakhi bonus waits with three choices", not bs.is_empty() and (bs["options"] as Array).size() == 3
			and not bool(goal("baisakhi_bonus")["done"]), str(bs))
	var std: float = float(((bs["options"] as Array)[1] as Dictionary)["cost"])
	game.call("debug_set_cash", std - 1.0)
	ok("STANDARD needs the cash", not bool(game.call("staff_answer", "bonus", "standard")) and not bool(goal("baisakhi_bonus")["done"]))
	game.call("debug_set_cash", std + 100.0)
	ok("STANDARD pays the price shown and meets the goal", bool(game.call("staff_answer", "bonus", "standard"))
			and rel(float(game.get("cash")), 100.0) and bool(goal("baisakhi_bonus")["done"]))
	ok("a bonus decided once cannot be decided again", not bool(game.call("staff_answer", "bonus", "none"))
			and (game.call("staff_bonus_state") as Dictionary).is_empty())

	# ================================================================ the festival
	event.call("tick", 1.1)
	ok("the mela waits for the month's first 3 minutes", not bool(game.call("event_active")))
	year.set("month_s", 181.0)
	event.call("tick", 1.1)
	var es: Dictionary = game.call("event_state")
	ok("Baisakhi opens at 3 minutes, never the weekend baraat", bool(es["active"]) and str(es["id"]) == "baisakhi"
			and float(es["ends_in_s"]) < 0.0 and str(es["button"]) == "MELA" and str(es["week"]) == "y1:baisakhi", str(es))
	var bc: Dictionary = game.call("event_bus_cfg")
	ok("the mela bus brings farmers", str(bc.get("bus", "")) == "bus_baraat" and (bc.get("guests", []) as Array).size() == 2
			and is_equal_approx(float(bc["bus_interval_s"]), 150.0), str(bc))
	event.call("debug_served", 125)
	ok("125 guests: still wants guests, goal not met", bool(game.call("event_wants_guests")) and not bool(goal("mela")["done"]))
	ok("no Shaadi gate from a festival", not bool(game.call("shaadi_gate_owned")))
	var got: float = float(game.call("claim_event_step", 0))
	ok("a festival step pays on CLAIM", got > 0.0)
	event.call("debug_served", 1)
	ok("126 guests: the bus stops, the goal is met", not bool(game.call("event_wants_guests")) and bool(goal("mela")["done"]))

	# ================================================================ the month closes
	ok("goals are checked only on the tick", not bool(ys()["done"]))
	year.call("tick", 1.1)
	st = ys()
	ok("every goal met: the month is done", bool(st["done"]) and int(st["met"]) == 3, str(st))
	var h: Dictionary = game.call("year_hisaab")
	ok("the hisaab has the month's numbers", str(h["name"]) == "APRIL" and str(h["next"]) == "MAY" and int(h["guests"]) == 126
			and str(h["line"]).length() > 20, str(h))
	var sales_before: int = int(game.get("sales_total"))
	var rec: Dictionary = game.call("year_close_month")
	st = ys()
	ok("START MAY opens May", not rec.is_empty() and int(st["month"]) == 2 and str(st["name"]) == "MAY" and not bool(st["done"])
			and float(st["play_s"]) == 0.0, str(st))
	event.call("tick", 1.1)
	ok("the old festival closes and pays its unclaimed steps", not bool(game.call("event_active"))
			and float(game.call("take_event_auto_paid")) > 0.0)
	ok("May opens the lassi (its waiters rule still applies)",
			not str(game.call("build_block_reason", "lassi")).begins_with("month:"), str(game.call("build_block_reason", "lassi")))
	ok("May's dial", rel(float(game.call("difficulty_cost_mult")), m_off * float(((eco["year"]["months"] as Array)[1])["dial"])))
	ok("the closed month is in the history", (year.get("history") as Array).size() == 1 and int(year.get("sales0")) == sales_before)

	# ================================================================ save and load
	year.set("month_s", 321.0)
	game.call("save_game")
	game.call("_reset_state")
	ok("load_game", bool(game.call("load_game")))
	year = game.call("system", "year")
	st = ys()
	ok("the month survives a reload", int(st["month"]) == 2 and is_equal_approx(float(st["play_s"]), 321.0)
			and (year.get("history") as Array).size() == 1, str(st))

	# ================================================================ past the data, old saves
	# Stage 3: the data now runs to September; jump to its last month and close it.
	var months_n: int = (eco["year"]["months"] as Array).size()
	game.call("debug_year_start", months_n)
	year.set("done", true)
	game.call("year_close_month")
	st = ys()
	var last_m: Dictionary = (eco["year"]["months"] as Array)[months_n - 1]
	var last_dial: float = float(last_m.get("dial_pre", last_m["dial"])) if int(game.call("renovations")) < 1 else float(last_m["dial"])
	ok("past the last month: no goals, no locks, last month's prices", bool(st["on"]) and bool(st["past_data"])
			and int(st["total"]) == 0 and str(game.call("build_block_reason", "lassi")) != "month:"
			and rel(float(game.call("difficulty_cost_mult")), m_off * last_dial), "%s dial %.3f want %.3f" % [str(st.get("month")),
			float(game.call("difficulty_cost_mult")), m_off * last_dial])
	year.call("load_dict", {})
	year.call("tick", 1.0)
	ok("an old save (tutorial done, no year block) never starts the year", not bool(game.call("year_on"))
			and bool(year.get("legacy")))
	ok("with the year off every cap is today's", int(game.call("galla_max"))
			== int(game.call("_stage_cap", "gallas_max", int((eco["galla"] as Dictionary).get("max", 2)))))

	# ================================================================ worker records
	var staff: Object = game.call("system", "staff")
	staff.call("sync")
	var recs: Dictionary = staff.call("records")
	ok("every worker has a record", recs.has("cook:chai:0") and recs.has("waiter:0")
			and str((recs["waiter:0"] as Dictionary).get("role", "")) == "waiter", str(recs.keys()))

	game.call("wipe_save")
	await _screens()

	print("YEAR_TEST fails=%d" % fails)
	printerr("YEAR_TEST fails=%d" % fails)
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
	await create_timer(2.0).timeout
	year = game.call("system", "year")
	ok("a new game's tutorial end starts April", bool(game.call("year_on")) and int(game.call("year_month")) == 1)
	var hud: Node = ui.get("hud")
	var chip: Control = hud.call("anchor", "year_chip")
	await create_timer(1.0).timeout
	ok("the month chip shows", chip != null and chip.visible and chip.modulate.a > 0.5)
	var meter: Control = hud.call("anchor", "bottleneck_meter")
	if chip != null and meter != null and meter.visible:
		ok("the chip sits under the meter", chip.get_global_rect().position.y >= meter.get_global_rect().end.y - 1.0,
				"%s vs %s" % [chip.get_global_rect(), meter.get_global_rect()])
	# Rani's April line plays first; close it.
	await create_timer(2.0).timeout
	var dlg: Node = refs.get("dialogue")
	ok("Rani's April line plays", dlg != null and (bool(dlg.call("is_open")) and str(dlg.call("current_id")) == "year_april"
			or game.call("note_seen", "year_april")), str(dlg.call("current_id")) if dlg != null else "")
	if dlg != null and bool(dlg.call("is_open")):
		dlg.call("close")
	await create_timer(1.0).timeout
	(chip.call("face") as Object).emit_signal("tapped")
	await frames(20)
	var pop: Control = ui.get("year_popup")
	ok("the chip opens the goals card", pop != null and pop.call("is_open") and str(pop.get("mode")) == "goals"
			and (pop.get("_rows") as Array).size() == 3)
	(pop.get("close_button") as Object).emit_signal("tapped")
	await create_timer(1.0).timeout
	ok("X closes it", not bool(pop.call("is_open")) and str(ui.get("current_popup")) == "")
	# Every goal met: the hisaab opens by itself once things are calm.
	game.call("debug_year_finish")
	var w := 0.0
	while w < 8.0 and not bool(pop.call("is_open")):
		await create_timer(0.25).timeout
		w += 0.25
	ok("the hisaab card opens by itself", bool(pop.call("is_open")) and str(pop.get("mode")) == "hisaab", "waited %.1f s" % w)
	var act: Control = pop.get("action_button")
	ok("its button shows", act.visible)
	(act as Object).emit_signal("tapped")
	await create_timer(1.0).timeout
	ok("START MAY: May opens and the card goes", int(game.call("year_month")) == 2 and not bool(pop.call("is_open")))
	await create_timer(3.0).timeout
	ok("Rani's May line plays", bool(game.call("note_seen", "year_may")))
	if dlg != null and bool(dlg.call("is_open")):
		dlg.call("close")
	# BUILD shows the month locks.
	game.call("debug_set_cash", 1.0e6)
	ui.call("open_daftar", "build")
	await frames(30)
	var reason: String = str(load("res://scripts/v3/ui/daftar.gd").call("reason_text", "kadai"))
	ok("BUILD names a month lock or the stage lock for the kadai", reason != "", reason)
	if ui.has_method("close_panel"):
		ui.call("close_panel")
	await frames(10)
