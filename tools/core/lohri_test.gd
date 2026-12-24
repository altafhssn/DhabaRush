extends SceneTree
## Year one, Stage 5: Lohri's bonfire (scripts/v3/world/festival_deco.gd,
## assets/models/deco_lohri.glb) stands on the footpath while Lohri's look is
## on, its three flames move, and it goes away with the look.
## Run in a QA slot only (a world test, about 20 s):
##   build/tools/gdtest.sh SLOT tools/core/lohri_test.gd LOG 90 -- --fresh --skip-tutorial --layout=family --year --year-month=10 --event=on

var fails: int = 0


func _initialize() -> void:
	_run.call_deferred()


func ok(what: String, good: bool, more: String = "") -> void:
	print("%s %s %s" % ["PASS" if good else "FAIL", what, more])
	if not good:
		fails += 1


func _run() -> void:
	var game: Node = root.get_node("Game")
	var refs: Node = root.get_node("Refs")
	change_scene_to_file("res://scenes/main3.tscn")
	var t := 0.0
	while t < 30.0 and (refs.get("sim") == null or refs.get("sim").get("festival_deco") == null):
		await create_timer(0.25).timeout
		t += 0.25
	var deco: Node3D = refs.get("sim").get("festival_deco")
	ok("the world has its festival things", deco != null)
	await create_timer(3.0).timeout
	var look: String = str((game.call("event_look") as Dictionary).get("look", ""))
	ok("Lohri's look is on", look == "lohri", look)
	var fire: Node3D = deco.get("fire")
	ok("the bonfire stands on the footpath", fire != null and fire.position.is_equal_approx(Vector3(8.7, 0.0, 9.8))
			and is_equal_approx(fire.scale.y, 0.85), str(fire.scale) if fire != null else "no fire")
	var flames: Array = deco.get("_flames")
	ok("three flames are lit", flames.size() == 3)
	if flames.size() == 3:
		var a: float = (flames[1] as Node3D).scale.y
		await create_timer(0.3).timeout
		ok("the flames move", absf((flames[1] as Node3D).scale.y - a) > 0.001)
	# villagers on the near line: one walking up to it from each side, one caught
	# where it stands; nobody's middle comes within 0.9 m of the fire's
	var tr: Node = refs.get("sim").get("traffic")
	var ws: Array = tr.get("_walkers")
	var starts: Array = [[10.6, -1.0], [6.9, 1.0], [8.5, 1.0]]
	var used: Array = []
	for k in mini(ws.size(), starts.size()):
		var w: Object = ws[k]
		w.set("active", true)
		w.set("far", false)
		w.set("flee", false)
		w.set("turn_t", 0.0)
		w.set("halted", false)
		w.set("base_z", 10.12)
		w.set("dir", starts[k][1])
		(w.get("node") as Node3D).position = Vector3(float(starts[k][0]), 0.0, 10.12)
		(w.get("node") as Node3D).visible = true
		used.append(w)
	ok("villagers to try", used.size() >= 2, str(used.size()))
	var nearest: Array = [9.0, 9.0, 9.0]
	var turned: Array = [false, false, false]
	for _i in 100:
		await create_timer(0.1).timeout
		for k in used.size():
			if not bool(used[k].get("active")):
				continue
			var x: float = (used[k].get("node") as Node3D).position.x
			if k < 2:
				nearest[k] = minf(nearest[k], absf(x - 8.7))
				if float(used[k].get("dir")) != float(starts[k][1]):
					turned[k] = true
	ok("nobody walks into the fire", nearest[0] > 0.9 and nearest[1] > 0.9, str(nearest))
	ok("they turn back from both sides", turned[0] and turned[1], str(turned))
	if used.size() > 2:
		ok("one standing in it walks off", absf((used[2].get("node") as Node3D).position.x - 8.7) > 0.9,
				str((used[2].get("node") as Node3D).position.x))
	var year: Object = game.call("system", "year")
	year.call("debug_start", 11)
	await create_timer(2.5).timeout
	var look2: String = str((game.call("event_look") as Dictionary).get("look", ""))
	ok("it goes when Lohri is over", look2 != "lohri" and deco.get("fire") == null, look2)
	ok("the sidewalk is free again", (deco.call("walk_block") as PackedVector3Array).is_empty())
	print("LOHRI_TEST fails=%d" % fails)
	quit(fails)
