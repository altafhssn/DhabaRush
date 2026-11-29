extends SceneTree
## Friend visits step 2: walking into a friend's dhaba and coming home, in the
## real scene with an in-memory server. Run in a QA slot only:
##   build/tools/gdtest.sh SLOT tools/visits/tests/visits_mode_test.gd LOG 300 -- --skip-tutorial
## The point of this test: the player's save is never written while Game
## holds the friend's dhaba (but for the visitor's own tips, banked into the
## player's own save), and the player's dhaba comes back exactly. Step 3:
## the three helps, the five helping taps and the neighbours list.

const SAVE := "user://save3.json"
## Save keys that must come back byte for byte after a visit.
const SAME := ["v", "eco", "sikke", "vip", "remove_ads", "sessions", "hud_reveal", "tutorial", "stations", "gallas",
		"waiters", "tables", "renovations", "stage", "location", "locations_done", "dish_floor", "signboard",
		"notes", "menu_seen", "num_format", "build_job", "chest_claims", "claims_total", "task_used"]

var fails := 0


func ok(name: String, cond: bool, extra: String = "") -> void:
	var line: String = ("PASS " if cond else "FAIL ") + name + ((" | " + extra) if extra != "" else "")
	print(line)
	printerr("[%6.1f s] %s" % [Time.get_ticks_msec() / 1000.0, line])
	if not cond:
		fails += 1


class Fake extends RefCounted:
	var dhabas: Dictionary = {}
	var visits: int = 0
	var uploads: int = 0
	var last_taps: int = -1
	var down: bool = false

	func request(_server: String, method: String, path: String, body: Dictionary, cb: Callable) -> void:
		if method == "GET":
			var c: String = path.get_slice("/", 3)
			if dhabas.has(c):
				cb.call(200, {"summary": (dhabas[c] as Dictionary).duplicate(true)})
			else:
				cb.call(404, {})
		elif path == "/v1/dhaba":
			uploads += 1
			dhabas[str(body["code"])] = body["summary"]
			cb.call(200, {"ok": true})
		elif path == "/v1/visit":
			if down:
				cb.call(0, {})
				return
			visits += 1
			last_taps = int(body.get("taps", -1))
			cb.call(200, {"counted": true})
		else:
			cb.call(200, {"total": 0})


var refs: Node
var game: Node


func disk() -> String:
	return FileAccess.get_file_as_string(SAVE)


## Same text for the same data, whether it came from memory (ints) or from
## a JSON file (floats).
func norm(v: Variant) -> String:
	return JSON.stringify(JSON.parse_string(JSON.stringify(v)))


func frames(n: int) -> void:
	for i in n:
		await process_frame


## Waits for the scene to be rebuilt (a new UiRoot and Sim).
func reloaded(old_ui: Node) -> bool:
	var t := 0.0
	while t < 30.0:
		var ui: Variant = refs.get("ui")
		var sim: Variant = refs.get("sim")
		if ui != null and is_instance_valid(ui) and ui != old_ui and sim != null and is_instance_valid(sim) \
				and (ui as Node).is_inside_tree():
			await frames(90)
			return true
		await create_timer(0.1).timeout
		t += 0.1
	return false


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	change_scene_to_file("res://scenes/main3.tscn")
	refs = root.get_node("Refs")
	game = root.get_node("Game")
	ok("scene up", await reloaded(null))
	var m: Object = game.system("visits")
	var iap: Node = root.get_node("Iap")
	var fake := Fake.new()
	m.load_dict({})
	m.set_transport(fake)
	m.debug_set_server("http://test.invalid")
	game.debug_set_cash(777.0)
	var link: String = str(m.share_link())
	var own: String = str(m.get("code"))
	ok("own dhaba shared", own.length() == 16 and link != "")
	var own_upload: String = JSON.stringify(fake.dhabas[own])
	var uploads0: int = fake.uploads

	var loc: String = str(game.location_id())
	var their := {"v": 1, "stage": 2, "loc": loc, "reno": 1, "st": {"chai": [60, 3, 4, 4], "tandoor": [45, 2, 2, 3],
			"lassi": [30, 2, 1, 2], "kadai": [20, 1, 0, 1]}, "gal": [9, 7], "wai": [5, 4, 3], "tab": 6, "board": 2,
			"dishes": 10, "low": 20, "rate": 900.0}
	var friend := "bbbbbbbbbbbbbbbb"
	fake.dhabas[friend] = their

	# Let the player's own funnel notes for this cash settle first (a note
	# like "evt_afford_tandoor" is the player's own, written at home).
	await create_timer(1.5).timeout
	game.save_game()
	var before_text: String = disk()
	var before: Dictionary = JSON.parse_string(before_text)
	ok("own save on disk", before is Dictionary and float(before.get("cash", 0.0)) == 777.0)
	var own_levels: String = norm(before.get("stations", {}))

	# ---- walk in
	ok("cannot enter without a card", not bool(game.visit_enter_card()))
	m.open_link(friend)
	ok("card ready", str(m.card().get("state", "")) == "ready")
	var ui0: Node = refs.get("ui")
	ok("visit begins", bool(game.visit_enter_card()) and bool(game.visiting()))
	# visit_begin() saved the player's dhaba once more before the swap: that
	# is the copy that must now stay untouched.
	before_text = disk()
	var at_start: Variant = JSON.parse_string(before_text)
	ok("the save written at the door is the player's own", at_start is Dictionary and float(at_start.get("cash", 0.0)) == 777.0
			and norm(at_start.get("stations", {})) == own_levels)
	var door_v: Dictionary = (at_start.get("sys", {}) as Dictionary).get("visits", {})
	ok("the visit is marked and queued for the server in that save", (door_v.get("visited", []) as Array).has(friend)
			and (door_v.get("unsent", []) as Array).size() == 1 and (door_v.get("neighbours", []) as Array).size() == 1)
	ok("the server is not told before the visitor leaves", fake.visits == 0)
	ok("scene rebuilt for the visit", await reloaded(ui0))
	var ui: Node = refs.get("ui")
	var sim: Node = refs.get("sim")
	ok("Game holds the friend's dhaba", int(game.renovations()) == 1 and int(game.station_level("chai")) == 60
			and int(game.station_level("kadai")) == 20 and int(game.galla_count()) == 2 and int(game.waiter_count()) == 3,
			"reno %d chai %d kadai %d gallas %d waiters %d" % [int(game.renovations()), int(game.station_level("chai")),
			int(game.station_level("kadai")), int(game.galla_count()), int(game.waiter_count())])
	ok("it starts with no cash and no VIP", float(game.cash) == 0.0 and not bool(game.vip))
	ok("UI is in visit mode", bool(ui.get("visit_mode")) and ui.get("visit_hud") != null)
	ok("own HUD hidden", not ui.get("hud").visible and not ui.get("hud").get("_pill_layer").visible)
	ok("no tutorial, notes or father", refs.get("director") == null and root.find_child("MunshiNotes", true, false) == null
			and root.find_child("FatherVisits", true, false) == null)
	ok("world taps off, camera input on", not bool(refs.get("world_input").get("taps_enabled")) and bool(refs.get("world_input").get("enabled")))
	var title: Label = ui.get("visit_hud").get("_title")
	ok("banner names the dhaba", title.text.begins_with("Family Dhaba"), title.text)

	# ---- nothing can be bought, nothing is saved
	game.debug_set_cash(100000.0)
	ok("spend refuses", not bool(game.spend(1.0, "test")) and not bool(game.spend_sikke(1)))
	ok("a level cannot be bought", not bool(game.buy_level("chai")) and int(game.station_level("chai")) == 60)
	game.debug_set_cash(0.0)
	game.save_game()
	game.request_save()
	ok("save_game does nothing", disk() == before_text)
	game.notification(MainLoop.NOTIFICATION_APPLICATION_PAUSED)
	ok("pause does not save", disk() == before_text)
	game.notification(MainLoop.NOTIFICATION_APPLICATION_RESUMED)
	game.notification(Node.NOTIFICATION_WM_CLOSE_REQUEST)
	ok("close request does not save", disk() == before_text)
	ok("no WELCOME BACK from the pause", float(game.pending_offline) == 0.0)
	await create_timer(13.0).timeout
	ok("autosave (10 s) does not save", disk() == before_text)
	ok("the world runs: travellers came", (sim.get("travellers") as Array).size() > 0, str((sim.get("travellers") as Array).size()))
	ok("no popup, panel or card opened", str(ui.get("current_popup")) == "" and str(ui.get("current_panel")) == ""
			and not bool(ui.get("visit_card").is_open()))
	ok("consent card and launch pop-ups are blocked", str(ui.interrupt_block_reason("consent")) == "visit"
			and str(ui.interrupt_block_reason("offline")) == "visit")
	m.sync()
	ok("the friend's dhaba is not uploaded as ours", fake.uploads == uploads0 and JSON.stringify(fake.dhabas[own]) == own_upload)
	ok("no friend guests here", not bool(m.take_guest()))
	ok("no share from here", str(m.share_link()) == "")

	# ---- a store delivery waits
	iap.call("_on_purchase_update", {"store_id": "test.unknown.product", "state": "purchased"})
	ok("a store delivery is held back", (iap.get("_held_updates") as Array).size() == 1)

	# ---- helping taps (step 3)
	var hud: Node = ui.get("visit_hud")
	var hs: Dictionary = game.visit_help_state()
	ok("five helping taps to give", int(hs.get("left", -1)) == 5 and int(hs.get("max", 0)) == 5)
	var per_tap: float = float(hs.get("tip", 0.0))
	var want_tap: float = maxf(10.0, float(m.call("_nice", float(game.visit_home_rate()) * 0.2)))
	ok("a tap pays 0.2 min of the visitor's own takings (at least 10)", is_equal_approx(per_tap, want_tap), "%.2f want %.2f" % [per_tap, want_tap])
	# Each kind of help once, straight on the Sim, to see that it does its job.
	var did: Dictionary = {}
	var t := 0.0
	while t < 60.0 and did.size() < 3:
		for tg in sim.call("help_targets"):
			var kind: String = str(tg["kind"])
			if did.has(kind) or not bool(tg.get("ready", false)):
				continue
			if kind == "pay":
				var g: Node = sim.call("get_galla", int(tg["id"]))
				var sales0: int = int(g.get("sales"))
				ok("help: a payment", bool(sim.call("help", kind, tg["id"])))
				await frames(3)
				ok("the payment finished at once", int(g.get("sales")) == sales0 + 1)
			elif kind == "cook":
				var st: Node = sim.call("get_station", str(tg["id"]))
				var cooked0: int = int(st.get("cooked_count"))
				ok("help: a dish", bool(sim.call("help", kind, tg["id"])))
				await frames(3)
				ok("the dish was done at once", int(st.get("cooked_count")) == cooked0 + 1)
			else:
				var w: Node = sim.call("get_waiter", int(tg["id"]))
				ok("help: a waiter", bool(sim.call("help", kind, tg["id"])))
				ok("the waiter hurries, once per trip", float(w.get("help_boost")) > 1.0 and not bool(w.call("help_ready")))
			did[kind] = true
		await create_timer(0.25).timeout
		t += 0.25
	ok("all three kinds of help came up within a minute", did.size() == 3, str(did.keys()))
	ok("a kind of help the Sim does not know is refused", not bool(sim.call("help", "sweep", 0)))
	ok("there is always one hand per kind, each with a place", (sim.call("help_targets") as Array).size() == 3)
	# A tap with nothing to help this frame waits for the next payment.
	var gw: Node = sim.call("get_galla", 0)
	var tw := 0.0
	while tw < 20.0 and bool(gw.call("help_ready")):
		await process_frame
		tw += 0.016
	var sales_w: int = 0
	for gi in int(game.galla_count()):
		sales_w += int(sim.call("get_galla", gi).get("sales"))
	var was_ready := false
	for gi in int(game.galla_count()):
		was_ready = was_ready or bool(sim.call("get_galla", gi).call("help_ready"))
	if not was_ready:
		ok("a tap with no payment in progress is taken and waits", bool(sim.call("help", "pay")) and int(sim.call("help_waiting", "pay")) == 1)
		tw = 0.0
		while tw < 40.0 and int(sim.call("help_waiting", "pay")) > 0:
			await create_timer(0.1).timeout
			tw += 0.1
		ok("it goes to the next payment", int(sim.call("help_waiting", "pay")) == 0, "waited %.1f s" % tw)
	else:
		print("note: a payment was always in progress; the waiting help was not exercised")
	# The five taps through the HUD's hand buttons.
	var taps := 0
	t = 0.0
	while t < 90.0 and taps < 5:
		await process_frame
		var hands: Array = hud.get("hands")
		for i in hands.size():
			if (hands[i]["btn"] as Control).visible and taps < 5:
				var left0: int = int(game.visit_help_state().get("left", 0))
				hud.call("_on_hand", i)
				if int(game.visit_help_state().get("left", 0)) == left0 - 1:
					taps += 1
				await frames(4)
		t += 0.1
		await create_timer(0.1).timeout
	ok("five helping taps made through the hand buttons", taps == 5 and int(game.visit_help_state().get("left", -1)) == 0, str(taps))
	var tip: float = float(game.visit_tip())
	ok("tips = 5 taps", is_equal_approx(tip, per_tap * 5.0), "%.2f" % tip)
	await frames(10)
	var any_hand := false
	for h in hud.get("hands"):
		any_hand = any_hand or (h["btn"] as Control).visible
	ok("no hands once the taps are used", not any_hand)
	ok("a sixth tap pays nothing", float(game.visit_help_tap()) == 0.0 and is_equal_approx(float(game.visit_tip()), tip))
	# The tips are written into the player's own save as they are earned.
	var banked: Variant = JSON.parse_string(disk())
	ok("the tips are banked into the player's own save at once", banked is Dictionary
			and is_equal_approx(float(banked.get("cash", 0.0)), 777.0 + tip)
			and norm(banked.get("stations", {})) == own_levels,
			"cash on disk %.2f" % float(banked.get("cash", 0.0)) if banked is Dictionary else "unreadable")
	var bank_v: Dictionary = (banked.get("sys", {}) as Dictionary).get("visits", {})
	ok("with the visit still queued, 5 taps", (bank_v.get("unsent", []) as Array).size() == 1
			and int(((bank_v.get("unsent", []) as Array)[0] as Dictionary).get("taps", -1)) == 5)
	before_text = disk()
	game.save_game()
	ok("and nothing else is saved", disk() == before_text)
	ok("the status line thanks the visitor", str((hud.get("_status") as Label).text).begins_with("Thank you"), (hud.get("_status") as Label).text)

	# ---- home
	var ui1: Node = ui
	ok("back goes home", bool(ui.handle_back()))
	ok("no longer visiting", not bool(game.visiting()))
	ok("scene rebuilt at home", await reloaded(ui1))
	ui = refs.get("ui")
	ok("own UI is back", not bool(ui.get("visit_mode")) and ui.get("hud").visible and refs.get("director") != null
			and bool(refs.get("world_input").get("taps_enabled")))
	var after: Dictionary = game.call("_save_dict")
	var diff: PackedStringArray = PackedStringArray()
	for k: String in SAME:
		if norm(after.get(k, null)) != norm(before.get(k, null)):
			diff.append(k)
	if diff.has("notes"):
		# Notes only ever grow; list what is new or gone to judge it.
		var nb2: Array = before.get("notes", [])
		var na: Array = after.get("notes", [])
		var added: Array = na.filter(func(n): return not nb2.has(n))
		var gone: Array = nb2.filter(func(n): return not na.has(n))
		printerr("notes added %s gone %s" % [str(added), str(gone)])
	ok("the player's dhaba is back exactly", diff.is_empty(), ", ".join(diff))
	ok("counters and levels are the player's own", norm(after.get("stations", {})) == own_levels)
	var sys_b: Dictionary = (before.get("sys", {}) as Dictionary).duplicate(true)
	var sys_a: Dictionary = (after.get("sys", {}) as Dictionary).duplicate(true)
	sys_b.erase("visits")
	sys_a.erase("visits")
	ok("story, offers, special, baraat state is back", norm(sys_a) == norm(sys_b))
	var gain: float = float(game.cash) - 777.0
	var rate: float = float(game.reward_rate_per_min())
	ok("cash = own cash + tip + pay for the time away (at most 3 min)", gain >= tip - 0.01 and gain <= tip + rate * 3.0 + 0.5,
			"gain %.2f tip %.2f rate %.2f" % [gain, tip, rate])
	ok("the visit is remembered for today", (m.get("visited") as Array).has(friend) and str(m.get("code")) == own)
	ok("the server was told on the way home: one visit, 5 taps", fake.visits == 1 and fake.last_taps == 5 and (m.get("unsent") as Array).is_empty())
	var nl: Array = game.visit_neighbours()
	ok("the dhaba is in the neighbours list", nl.size() == 1 and str(nl[0]["code"]) == friend and bool(nl[0]["today"]))
	ok("the card is closed", str(m.card().get("state", "")) == "")
	await create_timer(1.2).timeout
	var toast: Variant = ui.get("hud").get("_toast_label") if "_toast_label" in ui.get("hud") else null
	ok("what the visit brought is said once at home", (game.take_visit_return() as Dictionary).is_empty()
			and str(ui.visit_return_text({"tip": 50.0, "away": 2.5})).begins_with("Back home! +₹")
			and str(ui.visit_return_text({"tip": 0.0, "away": 0.0})) == "",
			str(ui.visit_return_text({"tip": 50.0, "away": 2.5})))
	var now_disk: Variant = JSON.parse_string(disk())
	ok("the save was written after coming home", now_disk is Dictionary and is_equal_approx(float(now_disk.get("cash", 0.0)), float(game.cash))
			and norm(now_disk.get("stations", {})) == own_levels)
	ok("the held store delivery was released", (iap.get("_held_updates") as Array).is_empty())
	await create_timer(1.5).timeout
	ok("no card reopens at home", not bool(ui.get("visit_card").is_open()))

	# ---- a second visit, and "the app was killed inside it"
	var home_text: String = disk()
	m.open_link(friend)
	ok("same dhaba later: 'already', still visitable", str(m.card().get("state", "")) == "already")
	ui1 = ui
	ok("second visit begins", bool(game.visit_enter_card()))
	home_text = disk()
	ok("scene rebuilt", await reloaded(ui1))
	ui = refs.get("ui")
	ok("no helping taps the second time", int(game.visit_help_state().get("left", -1)) == 0
			and str(game.visit_help_state().get("why", "")) == "already")
	ok("the disk still holds the player's dhaba (a kill here loses nothing)", disk() == home_text)
	var killed: Variant = JSON.parse_string(disk())
	ok("and it is the player's, not the friend's", norm(killed.get("stations", {})) == own_levels and int(killed.get("renovations", -1)) == int(before.get("renovations", 0)))
	ui1 = ui
	ui.get("visit_hud").call("_on_back")
	ok("home again", await reloaded(ui1) and not bool(game.visiting()))
	ok("no second tip", float(game.cash) - 777.0 <= gain + rate * 3.0 + 0.5)
	ok("the server heard of one visit only", fake.visits == 1)

	# ---- bad summaries never start a visit
	ok("no counters: no visit", not bool(game.visit_begin("cccccccccccccccc", {"v": 1, "loc": loc, "st": {}})))
	ok("unknown highway: no visit", not bool(game.visit_begin("cccccccccccccccc", {"v": 1, "loc": "atlantis", "st": {"chai": [1, 1, 0, 1]}})))
	ok("still at home", not bool(game.visiting()) and int(game.station_level("chai")) == int((before["stations"]["chai"] as Dictionary)["level"]))

	print("RESULT: %s (%d failed)" % ["PASS" if fails == 0 else "FAIL", fails])
	quit(fails)
