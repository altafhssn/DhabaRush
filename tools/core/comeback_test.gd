extends SceneTree
## 8 Dec 2026: the CHOWKIDAR (the away limit, module "watch") and the daily
## gift (module "gift"). Run in a QA slot only (never on the real project or
## the real save):
##   build/tools/gdtest.sh SLOT tools/core/comeback_test.gd LOG 240 -- --gift
## (--gift keeps the 12-month year off: with no game args a new game starts
## April, which locks the CHOWKIDAR; the year has its own year_test.gd.)
## Part 1 checks the rules on Game alone; part 2 loads the scene, skips the
## tutorial and checks the GIFT button, the GIFT card and the BUILD row.

const DAY := 86400
const T0 := 1765000000      # a pinned "now" (Dec 2025); days are steps of DAY

var fails := 0
var game: Node
var refs: Node
var watch: Object
var gift: Object


func ok(name: String, cond: bool, extra: String = "") -> void:
	var line: String = ("PASS " if cond else "FAIL ") + name + ((" | " + extra) if extra != "" else "")
	print(line)
	printerr(line)
	if not cond:
		fails += 1


func frames(n: int) -> void:
	for i in n:
		await process_frame


func cash() -> float:
	return float(game.get("cash"))


func ws() -> Dictionary:
	return game.call("watch_state")


func gs() -> Dictionary:
	return game.call("gift_state")


func near(a: float, b: float) -> bool:
	return absf(a - b) <= 0.011 + absf(b) * 0.000001


func reload() -> bool:
	game.call("_reset_state")
	return bool(game.call("load_game"))


## Pays out an absence of `secs` from a clean slate; returns [pay, seconds].
func away(secs: float) -> Array:
	game.set("pending_offline", 0.0)
	game.set("offline_seconds", 0.0)
	game.call("_grant_offline", secs)
	return [float(game.get("pending_offline")), float(game.get("offline_seconds"))]


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	game = root.get_node("Game")
	refs = root.get_node("Refs")
	await process_frame
	ok("Game loaded and may save (a QA slot)", bool(game.get("_loaded")) and not bool(game.call("save_locked")))
	game.call("wipe_save")
	watch = game.call("system", "watch")
	gift = game.call("system", "gift")
	ok("both modules loaded", watch != null and gift != null)
	if watch == null or gift == null:
		quit(1)
		return
	gift.call("debug_now", T0)

	# ================================================================ before the tutorial ends
	ok("tutorial running: the watchman is locked", not bool(ws()["unlocked"]) and not bool(game.call("buy_watch")))
	game.set("free_play_s", 999.0)
	ok("tutorial running: no gift", not bool(game.call("gift_ready")) and is_zero_approx(float(game.call("claim_gift"))))
	(game.get("tutorial") as Dictionary)["done"] = true
	game.set("free_play_s", 0.0)

	# ================================================================ the watchman
	var hours: Array = (game.get("eco") as Dictionary)["offline"]["watch_hours"]
	var costs: Array = (game.get("eco") as Dictionary)["offline"]["watch_costs"]
	var s: Dictionary = ws()
	ok("level 0: 2 h, next %s h, %d levels on sale" % [str(hours[0]), hours.size()],
			int(s["level"]) == 0 and near(float(s["hours"]), 2.0) and near(float(s["next_hours"]), float(hours[0]))
			and int(s["max"]) == hours.size() and bool(s["unlocked"]) and not bool(s["maxed"]), str(s))
	ok("level 0: the away limit is 2 h", near(float(game.call("offline_cap_s")), 7200.0))
	var base: Array = away(5.0 * 3600.0)
	ok("level 0: 5 h away pays 2 h", near(base[1], 7200.0) and base[0] > 0.0, str(base))
	ok("level 0: under 10 min away pays nothing", is_zero_approx(away(300.0)[0]))

	game.call("debug_set_cash", float(costs[0]) - 1.0)
	ok("too little cash: no hire, cash kept", not bool(game.call("buy_watch")) and int(ws()["level"]) == 0
			and near(cash(), float(costs[0]) - 1.0))
	game.call("debug_set_cash", 1.0e7)
	var before: float = cash()
	var seen: Array = []
	game.connect("watch_changed", func(lv: int) -> void: seen.append(lv))
	ok("hire: level 1, the price is taken, the signal fires", bool(game.call("buy_watch")) and int(ws()["level"]) == 1
			and near(before - cash(), float(costs[0])) and seen == [1], "paid %s, signal %s" % [before - cash(), seen])
	ok("level 1: the away limit is %s h" % str(hours[0]), near(float(game.call("offline_cap_s")), float(hours[0]) * 3600.0))
	var l1: Array = away(5.0 * 3600.0)
	ok("level 1: 5 h away pays %s h (x%.2f of level 0)" % [str(hours[0]), float(hours[0]) / 2.0],
			near(l1[1], float(hours[0]) * 3600.0) and absf(l1[0] / base[0] - float(hours[0]) / 2.0) < 0.001, "%s vs %s" % [l1, base])
	ok("level 1: 1 h away pays 1 h (the limit only cuts long absences)", near(away(3600.0)[1], 3600.0))
	for i in range(1, hours.size()):
		before = cash()
		var bought: bool = bool(game.call("buy_watch"))
		ok("level %d: %s h for %s" % [i + 1, str(hours[i]), str(costs[i])], bought and near(before - cash(), float(costs[i]))
				and near(float(game.call("offline_cap_s")), float(hours[i]) * 3600.0))
	s = ws()
	before = cash()
	ok("maxed: nothing more to buy", bool(s["maxed"]) and near(float(s["cost"]), 0.0) and not bool(game.call("buy_watch"))
			and near(before, cash()))
	var top: Array = away(40.0 * 3600.0)
	ok("maxed: 40 h away pays %s h" % str(hours[hours.size() - 1]), near(top[1], float(hours[hours.size() - 1]) * 3600.0))
	game.set("pending_offline", 0.0)
	game.set("offline_seconds", 0.0)
	game.call("save_game")
	ok("the level is saved and loaded", reload() and int(ws()["level"]) == hours.size())
	watch = game.call("system", "watch")
	gift = game.call("system", "gift")
	gift.call("debug_now", T0)

	# ================================================================ the daily gift
	game.set("free_play_s", 0.0)
	ok("just after the tutorial: no gift yet", not bool(game.call("gift_ready")))
	game.set("free_play_s", 200.0)
	ok("after 3 min of free play: day 1 is ready", bool(game.call("gift_ready")))
	var g: Dictionary = gs()
	var rw: Array = g["rewards"]
	var rising: bool = rw.size() == 7
	for i in range(1, rw.size()):
		rising = rising and float(rw[i]) > float(rw[i - 1])
	ok("the card: 7 days, each pays more than the one before", int(g["days"]) == 7 and int(g["day"]) == 0 and rising
			and float(rw[0]) >= 30.0, str(rw))
	var changed: Array = [0]
	game.connect("gift_changed", func() -> void: changed[0] += 1)
	before = cash()
	var got: float = float(game.call("claim_gift"))
	ok("claim: pays what the card showed, the signal fires", near(got, float(rw[0])) and near(cash() - before, got)
			and changed[0] == 1, "got %s, card %s" % [got, rw[0]])
	g = gs()
	ok("same day: nothing more, the card is on day 2", not bool(g["ready"]) and bool(g["claimed_today"]) and int(g["day"]) == 1
			and is_zero_approx(float(game.call("claim_gift"))))
	gift.call("debug_now", T0 + DAY)
	g = gs()
	ok("next day: day 2 is ready", bool(g["ready"]) and int(g["day"]) == 1 and not bool(g["claimed_today"]))
	got = float(game.call("claim_gift"))
	ok("day 2 pays its own amount", near(got, float((g["rewards"] as Array)[1])) and got > float(rw[0]))
	gift.call("debug_now", T0 + DAY * 5)
	g = gs()
	ok("three days missed: the card waits at day 3, nothing lost", bool(g["ready"]) and int(g["day"]) == 2)
	ok("day 3 claimed", float(game.call("claim_gift")) > 0.0)
	gift.call("debug_now", T0 + DAY * 2)
	ok("clock moved back: no gift", not bool(game.call("gift_ready")) and is_zero_approx(float(game.call("claim_gift"))))
	gift.call("debug_now", T0 + DAY * 5 + 3600)
	ok("clock back on the claimed day: still no second gift", not bool(game.call("gift_ready")))
	game.call("save_game")
	ok("the gift's day is saved and loaded", reload())
	gift = game.call("system", "gift")
	gift.call("debug_now", T0 + DAY * 5 + 3600)
	game.set("free_play_s", 200.0)
	g = gs()
	ok("after a reload: same day, still claimed, card on day 4", not bool(g["ready"]) and bool(g["claimed_today"])
			and int(g["day"]) == 3 and int(g["total"]) == 3, str(g))
	for i in 4:
		gift.call("debug_now", T0 + DAY * (6 + i))
		ok("day %d claimed" % (4 + i), float(game.call("claim_gift")) > 0.0)
	g = gs()
	ok("after day 7: the card is back at day 1, claimed today", int(g["total"]) == 7 and int(g["day"]) == 0
			and bool(g["claimed_today"]) and not bool(g["ready"]))
	gift.call("debug_now", T0 + DAY * 10)
	g = gs()
	ok("the day after: a new card starts at day 1", bool(g["ready"]) and int(g["day"]) == 0)
	gift.call("debug_now", T0 + DAY * 40)
	ok("clock 30 days ahead: one gift only", float(game.call("claim_gift")) > 0.0 and is_zero_approx(float(game.call("claim_gift"))))
	gift.call("debug_now", T0 + DAY * 11)
	ok("clock put back: no gift until the real date passes it", not bool(game.call("gift_ready")))
	gift.call("debug_now", T0 + DAY * 41)
	ok("...and one again the day after it", bool(game.call("gift_ready")))

	game.call("wipe_save")
	ok("a wiped save: watchman level 0, gift card empty", int(ws()["level"]) == 0 and int(gs().get("total", -1)) == 0)

	# ================================================================ the screens
	await _screens()

	print("COMEBACK_TEST fails=%d" % fails)
	printerr("COMEBACK_TEST fails=%d" % fails)
	quit(fails)


func _screens() -> void:
	change_scene_to_file("res://scenes/main3.tscn")
	var t := 0.0
	while t < 30.0 and (refs.get("ui") == null or refs.get("world") == null):
		await create_timer(0.1).timeout
		t += 0.1
	var ui: Node = refs.get("ui")
	ok("scene up", ui != null)
	if ui == null:
		return
	await frames(30)
	var d: Node = refs.get("director")
	if d != null and bool(d.call("is_active")):
		d.call("skip")
	await frames(30)
	ok("the tutorial is done", bool(game.call("is_tutorial_done")))
	gift = game.call("system", "gift")
	gift.call("debug_now", T0)
	var hud: Node = ui.get("hud")
	var gb: Control = hud.call("anchor", "gift_button")
	ok("GIFT button exists and is hidden before 3 min of free play", gb != null and not bool(game.call("gift_ready"))
			and (not gb.visible or gb.modulate.a < 0.05))
	game.set("free_play_s", 200.0)
	await create_timer(2.5).timeout
	ok("GIFT button shows when the gift is ready", gb.visible and gb.modulate.a > 0.9, "visible %s a %.2f" % [gb.visible, gb.modulate.a])
	var phone: Control = hud.call("anchor", "phone_button")
	var stats: Control = hud.call("anchor", "stats_button")
	var vp: Vector2 = root.get_visible_rect().size
	var r: Rect2 = gb.get_global_rect()
	var clash: bool = false
	for o: Control in [phone, stats]:
		if o != null and o.visible and o.modulate.a > 0.5 and o.get_global_rect().intersects(r):
			clash = true
	ok("GIFT button is on screen and clear of STATS and PHONE", not clash and r.position.x >= 0.0 and r.end.x <= vp.x
			and r.end.y <= vp.y, str(r))

	(gb as Object).emit_signal("tapped")
	await frames(20)
	var pop: Control = ui.get("gift_popup")
	ok("a tap opens the GIFT card", str(ui.get("current_popup")) == "gift" and pop != null and bool(pop.call("is_open")))
	var claim: Control = pop.get("claim_button")
	var want: float = float((gs()["rewards"] as Array)[0])
	var before: float = float(game.get("cash"))
	ok("CLAIM shows with 7 day tiles", claim.visible and (pop.get("_tiles") as Array).size() == 7)
	(claim as Object).emit_signal("tapped")
	await frames(20)
	ok("CLAIM pays day 1", near(float(game.get("cash")) - before, want), "paid %s, card %s" % [float(game.get("cash")) - before, want])
	var tom: Label = pop.get("_tomorrow")
	ok("the card then says to come back tomorrow for day 2", not claim.visible and tom.visible and tom.text.contains("2"), tom.text)
	(pop.get("close_button") as Object).emit_signal("tapped")
	await create_timer(2.5).timeout
	ok("the card closes and the GIFT button goes", str(ui.get("current_popup")) == "" and (not gb.visible or gb.modulate.a < 0.05))

	# ---- BUILD: the CHOWKIDAR row
	game.call("debug_set_cash", 1.0e6)
	ui.call("open_daftar", "build")
	await frames(30)
	var daftar: Node = ui.get("daftar")
	var wb: Control = daftar.call("row_button", "watch")
	ok("BUILD has the CHOWKIDAR row with a HIRE button", wb != null and wb.visible)
	if wb != null:
		before = float(game.get("cash"))
		(wb as Object).emit_signal("tapped")
		await frames(10)
		var row: Dictionary = (daftar.get("_extra_rows") as Dictionary)["watch"]
		ok("HIRE hires him: level 1, the row shows the new limit", int(ws()["level"]) == 1 and float(game.get("cash")) < before
				and ((row["line"] as Label).text).contains("3"), (row["line"] as Label).text + " " + (row["gain"] as Label).text)
	ui.call("close_all")
	await frames(20)

	# ---- WELCOME BACK and the quit card show the limit
	game.set("pending_offline", 0.0)
	game.set("offline_seconds", 0.0)
	game.call("_grant_offline", 9.0 * 3600.0)
	await frames(30)
	var off: Control = ui.get("offline_popup")
	var shown: bool = str(ui.get("current_popup")) == "offline"
	ok("WELCOME BACK opens after a long absence", shown)
	if shown:
		var msg: Label = off.get("_msg")
		var aw: Label = off.get("_away")
		ok("it names the new limit and points at the CHOWKIDAR", msg.text.contains("3 h") and aw.text.contains("CHOWKIDAR"),
				msg.text + " / " + aw.text)
