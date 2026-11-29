extends SceneTree
## Friend visits: the share button and the dhaba card in the real UI, with an
## in-memory server (no network). Run in a QA slot only:
##   build/tools/gdtest.sh SLOT tools/visits/tests/visits_ui_test.gd LOG 120 -- --skip-tutorial
## Checks: no button and no card while the feature is off; the button shows
## in Settings once it is on and makes the dhaba's code; a waiting link opens
## the card with the friend's numbers and VISIT; back closes it. (Walking in,
## NAMASTE and the way home: visits_mode_test.gd.)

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

	func request(_server: String, method: String, path: String, body: Dictionary, cb: Callable) -> void:
		if method == "GET":
			var c: String = path.get_slice("/", 3)
			if dhabas.has(c):
				cb.call(200, {"summary": dhabas[c]})
			else:
				cb.call(404, {})
		elif path == "/v1/dhaba":
			dhabas[str(body["code"])] = body["summary"]
			cb.call(200, {"ok": true})
		elif path == "/v1/visit":
			visits += 1
			cb.call(200, {"counted": true})
		else:
			cb.call(200, {"total": 0})


func frames(n: int) -> void:
	for i in n:
		await process_frame


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	change_scene_to_file("res://scenes/main3.tscn")
	var refs: Node = root.get_node("Refs")
	var game: Node = root.get_node("Game")
	var t := 0.0
	while (refs.get("ui") == null or not is_instance_valid(refs.get("ui")) or refs.get("sim") == null) and t < 30.0:
		await create_timer(0.25).timeout
		t += 0.25
	await frames(120)
	var ui: Node = refs.get("ui")
	var m: Object = game.system("visits")
	var card: Control = ui.get("visit_card")
	ok("UI up, card built", ui != null and card != null and m != null)

	# ---- off: nothing shows
	ui.open_settings()
	await frames(30)
	var share: Control = ui.get("settings_popup").get("_share_btn")
	ok("feature off: no SHOW MY DHABA button", share != null and not share.visible)
	ui.handle_back()
	await frames(30)
	m.set_pending_link("aaaaaaaaaaaaaaaa")
	await create_timer(1.2).timeout
	ok("feature off: a link opens no card", not bool(card.is_open()))
	m.take_pending_link()

	# ---- on
	var fake := Fake.new()
	m.set_transport(fake)
	m.debug_set_server("http://test.invalid")
	if int(game.stage()) < 1:
		game.set("_stage", 1)
	ui.open_settings()
	await frames(30)
	ok("feature on: the button shows", share.visible)
	var note: Control = ui.get("settings_popup").get("_share_note")
	ok("with the line saying what is sent", note != null and note.visible)
	ui.get("settings_popup").call("_on_share")
	await frames(5)
	var code: String = str(m.get("code"))
	ok("tapping it makes the code and uploads", code.length() == 16 and fake.dhabas.has(code))
	ui.handle_back()
	await frames(40)

	# ---- a friend's link
	var their := {"v": 1, "stage": 2, "loc": str(game.location_id()), "reno": 1, "st": {}, "gal": [], "wai": [],
			"tab": 6, "board": 2, "dishes": 11, "low": 55, "rate": 300.0}
	fake.dhabas["bbbbbbbbbbbbbbbb"] = their
	m.set_pending_link("dhabarush://d/bbbbbbbbbbbbbbbb")
	await create_timer(1.5).timeout
	ok("the link opens the card", bool(card.is_open()))
	var title: Label = card.get("_title")
	ok("title names the dhaba", title.text.begins_with("Family Dhaba"), title.text)
	var rows: Array = card.get("_rows")
	ok("rows show the numbers", str(rows[0]["value"].text) == "11" and str(rows[1]["value"].text) == "Lv 55",
			"%s / %s" % [rows[0]["value"].text, rows[1]["value"].text])
	var nb: Control = card.get("namaste_button")
	ok("no counters in the summary: no VISIT button", not nb.visible)
	card.call("_on_close")
	await frames(30)
	their["st"] = {"chai": [55, 2, 1, 3]}
	fake.dhabas["bbbbbbbbbbbbbbbb"] = their
	m.set_pending_link("dhabarush://d/bbbbbbbbbbbbbbbb")
	await create_timer(1.5).timeout
	ok("with counters: VISIT is offered", bool(card.is_open()) and nb.visible)
	ok("the card pays nothing by itself", fake.visits == 0)
	ok("back closes the card", bool(ui.handle_back()) and not bool(card.is_open()))
	await frames(40)
	ok("and it stays closed", not bool(card.is_open()) and str(game.visit_card().get("state", "")) == "")

	# ---- own link
	m.set_pending_link(code)
	await create_timer(1.5).timeout
	ok("own link: card without NAMASTE", bool(card.is_open()) and not nb.visible)
	card.call("_on_close")
	await frames(20)

	# ---- step 3: the neighbours list
	var np: Control = ui.get("neighbours_popup")
	var nbtn: Control = ui.get("settings_popup").get("_neighbours_btn")
	ui.open_settings()
	await frames(30)
	ok("no NEIGHBOURS button before any visit", not nbtn.visible)
	ui.handle_back()
	await frames(30)
	m.call("_remember", "bbbbbbbbbbbbbbbb", their)
	ui.open_settings()
	await frames(30)
	ok("NEIGHBOURS shows once there is one", nbtn.visible)
	ui.get("settings_popup").call("_on_neighbours")
	await frames(40)
	ok("it closes Settings and opens the list", bool(np.is_open()) and str(ui.get("current_popup")) == "")
	var nrows: Array = np.get("rows")
	ok("one row for the dhaba", nrows.size() == 1 and str(nrows[0]["code"]) == "bbbbbbbbbbbbbbbb")
	ok("back closes the list", bool(ui.handle_back()) and not bool(np.is_open()))
	await frames(30)
	ui.call("open_neighbours")
	await frames(30)
	np.call("_on_visit", "bbbbbbbbbbbbbbbb")
	await create_timer(1.5).timeout
	ok("VISIT on a row opens that dhaba's card", not bool(np.is_open()) and bool(card.is_open())
			and str(game.visit_card().get("code", "")) == "bbbbbbbbbbbbbbbb")
	card.call("_on_close")
	await frames(20)

	print("RESULT: %s (%d failed)" % ["PASS" if fails == 0 else "FAIL", fails])
	quit(fails)
