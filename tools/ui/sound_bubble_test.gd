extends SceneTree
## Audit 4 Dec 2026, two player bugs. Run in a QA slot only (a fresh save, the
## tutorial running):
##   build/tools/gdtest.sh SLOT tools/ui/sound_bubble_test.gd LOG 240
## B1: after FINISH NOW (a full-screen ad pauses the app, its reward reloads the
##     scene) the sound must come back, whichever scene gets the "back" notice.
## B2: closing the tutorial's FREE BONUS without the video takes its
##     never-ending bubble away; so does the end of the tutorial.

const ON_DB := 0.0
const OFF_DB := -80.0

var fails := 0
var refs: Node
var game: Node


func ok(name: String, cond: bool, extra: String = "") -> void:
	var line: String = ("PASS " if cond else "FAIL ") + name + ((" | " + extra) if extra != "" else "")
	print(line)
	printerr(line)
	if not cond:
		fails += 1


func frames(n: int) -> void:
	for i in n:
		await process_frame


func master_db() -> float:
	return AudioServer.get_bus_volume_db(0)


## Waits for a new scene (a different Refs.world) after a reload.
func new_world(old: Node) -> Node:
	var t := 0.0
	while t < 30.0:
		var w: Variant = refs.get("world")
		if w != null and is_instance_valid(w) and w != old and (w as Node).is_inside_tree() and refs.get("ui") != null:
			await frames(10)
			return w
		await create_timer(0.1).timeout
		t += 0.1
	return null


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	change_scene_to_file("res://scenes/main3.tscn")
	refs = root.get_node("Refs")
	game = root.get_node("Game")
	var w: Node = await new_world(null)
	ok("scene up", w != null)
	await frames(60)
	print("headless window focused: %s" % DisplayServer.window_is_focused())

	# ---- B2 first, while the tutorial runs
	var d: Node = refs.get("director")
	ok("the tutorial is running", d != null and bool(d.call("is_active")))
	game.call("show_ad_bubble", -1.0, -1.0, true)
	ok("the tutorial's never-ending bubble is up", bool(game.call("ad_bubble_ready")) and bool(game.get("_ad_loop")))
	d.set("_step", "vip")
	d.set("_vip_taken", false)
	d.call("_on_panel_closed", "vip")
	await frames(5)
	ok("FREE BONUS closed without the video: the bubble goes", not bool(game.call("ad_bubble_ready")) and not bool(game.get("_ad_loop")))

	game.call("show_ad_bubble", -1.0, -1.0, true)
	d.call("skip")
	await frames(5)
	ok("the tutorial ends (skipped) with the bubble up: the bubble goes", not bool(game.call("ad_bubble_ready")) and not bool(game.get("_ad_loop")))
	ok("timed bubbles are on after the tutorial", bool(game.get("ad_bubbles_auto")) and float(game.get("_ad_next_in")) > 0.0)

	game.call("show_ad_bubble", -1.0, -1.0, false)
	game.call("enable_ad_bubbles", true)
	ok("an ordinary timed bubble is not taken away by enable_ad_bubbles", bool(game.call("ad_bubble_ready")))
	game.call("hide_ad_bubble")

	# ---- B1, order A: the "back" notice reaches the OLD scene after the reload started
	w.call("set_app_audio", false)
	ok("app in the background: silent", is_equal_approx(master_db(), OFF_DB))
	w.call("_on_promoted", "test_a", 0)
	w.call("set_app_audio", true)   # lands on the old, disabled scene
	var w2: Node = await new_world(w)
	ok("A: new scene after the reload", w2 != null)
	await create_timer(0.6).timeout
	ok("A: the sound is back after the reload", is_equal_approx(master_db(), ON_DB), "master %s dB" % master_db())

	# ---- B1, order B: the "back" notice reaches the NEW scene
	w2.call("set_app_audio", false)
	w2.call("_on_promoted", "test_b", 0)
	var w3: Node = await new_world(w2)
	ok("B: new scene after the reload", w3 != null)
	w3.call("set_app_audio", true)   # the app comes back in front now
	await create_timer(0.6).timeout
	ok("B: the sound is back after the reload", is_equal_approx(master_db(), ON_DB), "master %s dB" % master_db())

	print("SOUND_BUBBLE_TEST fails=%d" % fails)
	printerr("SOUND_BUBBLE_TEST fails=%d" % fails)
	quit(fails)
