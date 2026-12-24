extends SceneTree
## Year one, Stage 1 (17 Dec 2026): how long April takes in the real game.
## The autopilot plays the tutorial (--auto), then a simple test player plays
## April without stopping: every second it claims finished task cards and
## festival steps, pays the Baisakhi bonus when it can, and saves for the
## level goal (the cheapest Level Up of a counter below it), buying anything
## else (cooks, SPEED, waiter and cashier upgrades, waiters, tables,
## cashiers) only while it costs at most a quarter of that. No adverts.
## It is cruder than the Stage 0 test player (which bought what paid back
## soonest), so read its minutes as a rough check, not a measurement.
## Run in a QA slot only, at fixed fps (game time):
##   gdtest (with --fixed-fps 60) SLOT tools/core/year_pace.gd LOG 1800 -- --fresh --auto --seed=1 --year
## Prints one "[pace]" line a minute and "YEAR_PACE ..." at the end.
## Stage 3 (17 Dec 2026): with --pace-months=N it plays on to month N of the year
## (closing each month's books at once) and prints one "YEAR_PACE" line a
## month. It saves for the month's purchase goals first (a counter, the
## dhaba, the CHOWKIDAR, tables, waiters, cashiers, the signboard, the Family
## Dhaba), then for its level goal. Moments: the first answer it can afford.
##   ... LOG 12000 -- --fresh --auto --seed=1 --year --pace-months=6

const MAX_MIN := 110.0
var months_n: int = 1
var gaps: Dictionary = {}     # month -> longest wait between buys (s)

var game: Node
var refs: Node
var buys: int = 0
var buys_min: int = 0
var spent: float = 0.0
var last_buy_s: float = 0.0
var longest_gap: float = 0.0
var goal_t: Dictionary = {}
var t0: float = -1.0


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	for a: String in OS.get_cmdline_user_args():
		if a.begins_with("--pace-months="):
			months_n = maxi(1, int(a.substr(14)))
	game = root.get_node("Game")
	refs = root.get_node("Refs")
	change_scene_to_file("res://scenes/main3.tscn")
	var w := 0.0
	while w < 600.0 and not bool(game.call("is_tutorial_done")):
		await create_timer(0.5).timeout
		w += 0.5
	print("[pace] tutorial done at %.1f s, year on %s" % [w, str(game.call("year_on"))])
	if not bool(game.call("year_on")):
		await create_timer(2.0).timeout
	var st: Dictionary = game.call("year_state")
	print("[pace] start: month %d, cash %.2f, chai L%d, tandoor %s, tables %d, waiters %d, cashiers %d, stage %d" % [
			int(st.get("month", 0)), float(game.get("cash")), int(game.call("station_level", "chai")),
			str(game.call("is_built", "tandoor")), int(game.call("table_count")), int(game.call("waiter_count")),
			int(game.call("galla_count")), int(game.call("stage"))])
	t0 = 0.0
	var minute: int = 0
	var el := 0.0
	var month_no: int = int(st.get("month", 1))
	var m_buys0: int = 0
	var m_el0: float = 0.0
	while el < MAX_MIN * 60.0 * float(months_n):
		await create_timer(1.0).timeout
		el += 1.0
		_close_boxes()
		_claims()
		_shop(el)
		st = game.call("year_state")
		for g in (st.get("goals", []) as Array):
			var gd: Dictionary = g
			if bool(gd.get("done", false)) and not goal_t.has(str(gd["id"])):
				goal_t[str(gd["id"])] = float(st.get("play_s", 0.0)) / 60.0
		if int(el) % 60 == 0:
			minute += 1
			var ev: Dictionary = game.call("event_state")
			var sim: Node = refs.get("sim")
			print("[pace] min %d | month %.1f min | cash %.0f | rate %.0f/min | goals %d/%d | chai L%d tandoor L%d | mela %d %s | buys %d (+%d) | bus passed %s" % [
					minute, float(st.get("play_s", 0.0)) / 60.0, float(game.get("cash")), float(game.call("rate_per_min")),
					int(st.get("met", 0)), int(st.get("total", 0)), int(game.call("station_level", "chai")),
					int(game.call("station_level", "tandoor")), int(ev.get("served", 0)), str(ev.get("active", false)),
					buys, buys_min, str(sim.get("baraat_passed")) if sim != null else "-"])
			buys_min = 0
		if bool(st.get("done", false)):
			var mb: int = buys - m_buys0
			var pm: float = float(st.get("play_s", 0.0)) / 60.0
			print("YEAR_PACE %s (month %d) %.1f min, done true, buys %d (%.1f a minute), longest wait between buys %.1f s, goals at %s, wall %.1f min" % [
					str(st.get("name", "")), month_no, pm, mb, float(mb) / maxf(1.0, pm), longest_gap, str(goal_t), (el - m_el0) / 60.0])
			if month_no >= months_n:
				break
			game.call("year_close_month")
			# (the hisaab card Rani opened stays up otherwise, and a finished
			# build waits for a calm screen: close it as a player would)
			var ui2: Node = refs.get("ui")
			if ui2 != null and str(ui2.get("current_popup")) != "":
				ui2.call("_hide_popup")
			await create_timer(1.0).timeout
			st = game.call("year_state")
			month_no = int(st.get("month", month_no + 1))
			print("[pace] month %d (%s) opens: cash %.0f, stage %d, renovations %d" % [month_no, str(st.get("name", "")),
					float(game.get("cash")), int(game.call("stage")), int(game.call("renovations"))])
			goal_t = {}
			longest_gap = 0.0
			last_buy_s = el
			m_buys0 = buys
			m_el0 = el
	st = game.call("year_state")
	if not bool(st.get("done", false)):
		print("YEAR_PACE %s (month %d) %.1f min, done false, buys %d, goals %d/%d %s" % [str(st.get("name", "")), month_no,
				float(st.get("play_s", 0.0)) / 60.0, buys - m_buys0, int(st.get("met", 0)), int(st.get("total", 0)), str(st.get("goals", []))])
	printerr("YEAR_PACE done")
	quit(0)


func _close_boxes() -> void:
	var dlg: Node = refs.get("dialogue")
	if dlg != null and is_instance_valid(dlg) and bool(dlg.call("is_open")):
		dlg.call("close")
	var ui: Node = refs.get("ui")
	if ui != null and str(ui.get("current_popup")) != "" and str(ui.get("current_popup")) != "year":
		ui.call("_hide_popup")


func _claims() -> void:
	var tasks: Array = game.get("tasks")
	for i in tasks.size():
		var td: Variant = tasks[i]
		if td is Dictionary and bool((td as Dictionary).get("done", false)):
			game.call("claim_task", i)
	var ev: Dictionary = game.call("event_state")
	var steps: Array = ev.get("steps", []) if ev.get("steps", []) is Array else []
	for i in steps.size():
		var s: Dictionary = steps[i]
		if bool(s.get("done", false)) and not bool(s.get("claimed", false)):
			game.call("claim_event_step", i)
	for g in (game.call("year_state").get("goals", []) as Array):
		var gd: Dictionary = g
		if bool(gd.get("can_pay", false)):
			game.call("year_pay", str(gd["id"]))
	# Stage 2: the standard festival bonus once affordable; every staff moment
	# answered (pay when it can, else the free answer).
	var bs: Dictionary = game.call("staff_bonus_state") if game.has_method("staff_bonus_state") else {}
	if not bs.is_empty():
		var std: Dictionary = (bs.get("options", []) as Array)[1]
		if bool(std.get("can", false)) and bool(game.call("staff_answer", "bonus", "standard")):
			print("[pace] bonus standard at %.1f min" % (float(game.call("year_state").get("play_s", 0.0)) / 60.0))
	# Stage 4: spend Izzat on the cheapest perk it can
	if game.has_method("izzat_state"):
		for p in ((game.call("izzat_state") as Dictionary).get("perks", []) as Array):
			if bool((p as Dictionary).get("can", false)) and bool(game.call("izzat_buy", str((p as Dictionary)["id"]))):
				print("[pace] izzat perk %s" % str((p as Dictionary)["id"]))
	var m: Dictionary = game.call("staff_moment") if game.has_method("staff_moment") else {}
	if not m.is_empty():
		var opts: Array = m.get("options", [])
		var pick: String = ""
		for o in opts:
			if bool((o as Dictionary).get("can", false)):
				pick = str((o as Dictionary)["id"])
				break
		# Stage 4: a partner offer during a partners goal waits while it saves up
		if str(m["kind"]) == "partner" and pick != "make" and _partner_goal_open():
			pick = ""
		if pick != "" and bool(game.call("staff_answer", str(m["kind"]), pick)):
			print("[pace] moment %s -> %s" % [str(m["kind"]), pick])


func _partner_goal_open() -> bool:
	for g in ((game.call("year_state") as Dictionary).get("goals", []) as Array):
		if str((g as Dictionary).get("kind", "")) == "partners" and not bool((g as Dictionary).get("done", false)):
			return true
	return false


## [cost, callable] for everything on sale now.
func _offers() -> Array:
	var out: Array = []
	for sid in game.call("station_ids"):
		var id: String = str(sid)
		if not bool(game.call("is_built", id)):
			continue
		if not bool(game.call("level_maxed", id)):
			out.append([float(game.call("level_cost", id)), func() -> bool: return bool(game.call("buy_level", id))])
		if not bool(game.call("hire_maxed", id)):
			out.append([float(game.call("hire_cost", id)), func() -> bool: return bool(game.call("buy_hire", id))])
		if not bool(game.call("proc_maxed", id)):
			out.append([float(game.call("proc_cost", id)), func() -> bool: return bool(game.call("buy_processing", id))])
	for i in int(game.call("waiter_count")):
		if not bool(game.call("waiter_level_maxed", i)):
			var k: int = i
			out.append([float(game.call("waiter_upgrade_cost", k)), func() -> bool: return bool(game.call("buy_waiter_upgrade", k))])
	for i in int(game.call("galla_count")):
		if not bool(game.call("galla_level_maxed", i)):
			var k: int = i
			out.append([float(game.call("galla_upgrade_cost", k)), func() -> bool: return bool(game.call("buy_galla_upgrade", k))])
	if bool(game.call("can_hire_waiter")):
		out.append([float(game.call("waiter_hire_cost")), func() -> bool: return bool(game.call("buy_waiter_hire"))])
	if bool(game.call("can_buy_table")):
		out.append([float(game.call("table_cost")), func() -> bool: return bool(game.call("buy_table"))])
	if bool(game.call("can_hire_galla")):
		out.append([float(game.call("galla_hire_cost")), func() -> bool: return bool(game.call("buy_galla_hire"))])
	# Stage 4: hotel room levels
	var hs: Dictionary = game.call("hotel_state") if game.has_method("hotel_state") else {}
	var rooms: Array = hs.get("rooms", []) if hs.get("rooms", []) is Array else []
	for i in rooms.size():
		if not bool((rooms[i] as Dictionary).get("maxed", true)):
			var ri: int = i
			out.append([float((rooms[i] as Dictionary).get("cost", 0.0)), func() -> bool: return bool(game.call("hotel_buy_level", ri))])
	return out


## Saves for the month's level goal like a player chasing it: the target is
## the cheapest Level Up among counters below the goal level (else the
## cheapest Level Up of all); anything else is bought only while it costs at
## most SMALL_SHARE of the target. Up to 20 buys a second.
const SMALL_SHARE := 0.25
## Stage 3: while saving for a purchase goal (a counter, the dhaba, the
## Family Dhaba...) only things under this share of it are bought (17 Dec
## pace run: at 0.25 it never saved up for the lassi or the dhaba).
const GOAL_SHARE := 0.05
var _goal_target: bool = false


func _target() -> Array:
	var st: Dictionary = game.call("year_state")
	var lvl_goal: int = 0
	for g in (st.get("goals", []) as Array):
		if str((g as Dictionary).get("kind", "")) == "levels":
			lvl_goal = int((g as Dictionary).get("n", 0))
	# Stage 3: the month's purchase goals come first.
	var buy_goal: Array = _goal_buy(st)
	_goal_target = not buy_goal.is_empty()
	if _goal_target:
		return buy_goal
	var best: Array = []
	var best_any: Array = []
	for sid in game.call("station_ids"):
		var id: String = str(sid)
		if not bool(game.call("is_built", id)) or bool(game.call("level_maxed", id)):
			continue
		var c: float = float(game.call("level_cost", id))
		var o: Array = [c, func() -> bool: return bool(game.call("buy_level", id))]
		if best_any.is_empty() or c < float(best_any[0]):
			best_any = o
		if int(game.call("station_level", id)) < lvl_goal and (best.is_empty() or c < float(best[0])):
			best = o
	# Stage 5: before a month's reset the old counters' levels do not count.
	if bool((game.call("system", "year") as Object).call("_pre", game.call("year_month_data"))):
		return best_any
	return best if not best.is_empty() else best_any


## Stage 3: [cost, callable] for the first open purchase goal ([] = none or
## not on sale yet).
func _goal_buy(st: Dictionary) -> Array:
	for g in (st.get("goals", []) as Array):
		var gd: Dictionary = g
		if bool(gd.get("done", false)):
			continue
		var n: int = int(gd.get("n", 0))
		match str(gd.get("kind", "")):
			"built":
				var md: Dictionary = game.call("year_month_data")
				for gg in (md.get("goals", []) as Array):
					if str((gg as Dictionary).get("id", "")) == str(gd["id"]):
						var bid: String = str((gg as Dictionary).get("station", ""))
						# Stage 5: on NH 48 the counters before it are not built yet
						var why: String = str(game.call("build_block_reason", bid))
						while why.begins_with("requires:"):
							bid = why.substr(9)
							why = str(game.call("build_block_reason", bid))
						if bool(game.call("can_build", bid)):
							return [float(game.call("build_cost", bid)), func() -> bool: return bool(game.call("build", bid))]
						# a counter that needs another waiter first (Rani says so in play)
						if str(game.call("build_block_reason", bid)).begins_with("waiters:") and bool(game.call("can_hire_waiter")):
							return [float(game.call("waiter_hire_cost")), func() -> bool: return bool(game.call("buy_waiter_hire"))]
			"grow":
				var gs: Dictionary = game.call("growth_state")
				if bool(gs.get("unlocked", false)) and not bool(gs.get("building", false)):
					return [float(gs.get("cost", 0.0)), func() -> bool: return bool(game.call("start_growth_build"))]
			"watch":
				var ws: Dictionary = game.call("watch_state")
				if bool(ws.get("unlocked", false)) and not bool(ws.get("maxed", false)):
					return [float(ws.get("cost", 0.0)), func() -> bool: return bool(game.call("buy_watch"))]
			"tables":
				if bool(game.call("can_buy_table")):
					return [float(game.call("table_cost")), func() -> bool: return bool(game.call("buy_table"))]
			"waiters":
				if bool(game.call("can_hire_waiter")):
					return [float(game.call("waiter_hire_cost")), func() -> bool: return bool(game.call("buy_waiter_hire"))]
			"gallas":
				if bool(game.call("can_hire_galla")):
					return [float(game.call("galla_hire_cost")), func() -> bool: return bool(game.call("buy_galla_hire"))]
			"sign":
				if not bool(game.call("signboard_maxed")) and bool(game.call("signboard_unlocked")):
					return [float(game.call("signboard_cost")), func() -> bool: return bool(game.call("buy_signboard"))]
			"renovated":
				var rs: Dictionary = game.call("renovation_state")
				if bool(rs.get("unlocked", false)):
					return [float(rs.get("cost", 0.0)), func() -> bool: return bool(game.call("renovate"))]
			# Stage 5: the move to NH 48
			"moved":
				var mv: Dictionary = game.call("location_state", "nh48")
				if bool(mv.get("unlocked", false)):
					return [float(mv.get("cost", 0.0)), func() -> bool: return bool(game.call("move_highway", "nh48"))]
			# Stage 4: the hotel and its rooms
			"hotel":
				var hs: Dictionary = game.call("hotel_state")
				if bool(hs.get("available", false)) and not bool(hs.get("open", false)):
					return [float(hs.get("cost", 0.0)), func() -> bool: return bool(game.call("hotel_buy_open"))]
			"partners":
				# the scripted partner offer: save up its price, then say yes
				var pm: Dictionary = game.call("staff_moment")
				if str(pm.get("kind", "")) == "partner":
					for o in (pm.get("options", []) as Array):
						if str((o as Dictionary)["id"]) == "make":
							return [float((o as Dictionary)["cost"]), func() -> bool: return bool(game.call("staff_answer", "partner", "make"))]
			"rooms":
				var hs2: Dictionary = game.call("hotel_state")
				if bool(hs2.get("open", false)) and float(hs2.get("room_cost", 0.0)) > 0.0:
					return [float(hs2.get("room_cost", 0.0)), func() -> bool: return bool(game.call("hotel_buy_room"))]
	return []


func _buy(o: Array, el: float) -> bool:
	if not bool(game.call("can_afford", float(o[0]))) or not bool((o[1] as Callable).call()):
		return false
	buys += 1
	buys_min += 1
	spent += float(o[0])
	longest_gap = maxf(longest_gap, el - last_buy_s)
	last_buy_s = el
	return true


func _shop(el: float) -> void:
	# Stage 5: nobody spends on the old dhaba while the new one is being built.
	if str(game.call("build_job_kind")) == "move":
		return
	for _n in 20:
		var tgt: Array = _target()
		if not tgt.is_empty() and _buy(tgt, el):
			continue
		var cap: float = float(tgt[0]) * (GOAL_SHARE if _goal_target else SMALL_SHARE) if not tgt.is_empty() else INF
		var offers: Array = _offers()
		offers.sort_custom(func(a: Array, b: Array) -> bool: return float(a[0]) < float(b[0]))
		if offers.is_empty() or float(offers[0][0]) > cap or not _buy(offers[0], el):
			return
