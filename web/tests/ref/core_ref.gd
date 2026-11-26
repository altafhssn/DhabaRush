## Godot 4.7.2 reference values for web/tests/core_test.js.
## HOME=<scratch> REF_OUT=$PWD/core_ref.json Godot --headless --script core_ref.gd
extends SceneTree

var _done := false


## Runs on the first frame: the root is only inside the tree once the main loop runs.
func _process(_delta: float) -> bool:
	if _done:
		return true
	_done = true
	run()
	return true


func run() -> void:
	var out := {}
	# --- RNG
	var rng := RandomNumberGenerator.new()
	rng.seed = 42
	var r := []
	for i in 5: r.append(rng.randi())
	for i in 5: r.append(rng.randf())
	for i in 5: r.append(rng.randi_range(-3, 10))
	for i in 3: r.append(rng.randf_range(2.0, 5.0))
	out["rng42"] = r
	rng.seed = 7
	out["rng7"] = [rng.randi(), rng.randf(), rng.randi_range(0, 99)]
	# --- formatting
	out["fmt"] = [
		"%d" % 42, "%5d|" % 42, "%-5d|" % 42, "%05d" % 42, "%.2f" % 3.14159, "%8.3f|" % -2.5,
		"%02d:%02d" % [5, 7], "%s and %s" % ["a", 3], "%x" % 255, "%X" % 255, "%+d" % 5,
		"%.1f%%" % 12.345, "%.0f" % 2.5, "%.0f" % 3.5, "%d" % 3.9, "%s" % 1.0, "%s" % 0.1,
		"%s" % Vector2(1.5, 2), "%s" % [[1, 2]], "%3s|" % "ab", "%-4s|" % "ab", "%c" % 65]
	# --- maths helpers
	out["math"] = [ease(0.3, 2.0), ease(0.3, 0.5), ease(0.3, -2.0), ease(0.7, -2.0), smoothstep(0.0, 2.0, 0.5),
		wrapf(-1.5, 0.0, 1.0), wrapf(7.25, 2.0, 5.0), fposmod(-7.5, 2.0), posmod(-7, 3), snappedf(0.37, 0.25),
		move_toward(1.0, 5.0, 0.3), pingpong(5.5, 2.0), lerp_angle(0.1, 6.2, 0.5), angle_difference(0.1, 6.2),
		hash("chai"), hash("Dhaba Rush"), str(3.0), str(0.1 + 0.2), str(100.0), roundf(-2.5), roundf(2.5)]
	# --- sort_custom / sort with ties (Godot's introsort is not stable)
	var sorts := {}
	for n in [10, 17, 40, 100]:
		var arr := []
		for i in n:
			arr.append({"k": (i * 7) % 5, "id": i})
		arr.sort_custom(func(a, b): return a["k"] < b["k"])
		var ids := []
		for d in arr:
			ids.append(d["id"])
		sorts["custom_%d" % n] = ids
		var nums := []
		for i in n:
			nums.append(float((i * 37) % 11) * 0.5)
		nums.sort()
		sorts["plain_%d" % n] = nums
	out["sorts"] = sorts
	# --- tween curves: one property per transition type, EASE_OUT and IN_OUT
	var vals := {}
	for tr in [Tween.TRANS_LINEAR, Tween.TRANS_SINE, Tween.TRANS_QUINT, Tween.TRANS_QUART, Tween.TRANS_QUAD,
			Tween.TRANS_EXPO, Tween.TRANS_ELASTIC, Tween.TRANS_CUBIC, Tween.TRANS_CIRC, Tween.TRANS_BOUNCE,
			Tween.TRANS_BACK, Tween.TRANS_SPRING]:
		for ea in [Tween.EASE_IN, Tween.EASE_OUT, Tween.EASE_IN_OUT, Tween.EASE_OUT_IN]:
			var key := "%d_%d" % [tr, ea]
			var a := []
			for k in 11:
				a.append(Tween.interpolate_value(0.0, 1.0, k * 0.1, 1.0, tr, ea))
			vals[key] = a
	out["curves"] = vals
	# --- a sequenced tween: two steps, parallel pair, callback, interval, stepped by 0.07
	var n := Node2D.new()
	root.add_child(n)
	var log := []
	var t := n.create_tween()
	t.tween_property(n, "position", Vector2(100, 50), 0.3).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	t.tween_callback(func() -> void: log.append("cb1"))
	t.set_parallel(true)
	t.tween_property(n, "modulate:a", 0.0, 0.2)
	t.tween_property(n, "rotation", 1.0, 0.25).set_delay(0.05)
	t.chain().tween_interval(0.1)
	t.tween_property(n, "position:y", -20.0, 0.2).as_relative()
	t.finished.connect(func() -> void: log.append("finished"))
	t.pause()
	var steps := []
	for i in 20:
		t.custom_step(0.07)
		steps.append([snappedf(n.position.x, 0.0001), snappedf(n.position.y, 0.0001), snappedf(n.modulate.a, 0.0001), snappedf(n.rotation, 0.0001), t.is_valid(), log.size()])
	out["seq"] = steps
	out["seq_log"] = log
	var f := FileAccess.open(OS.get_environment("REF_OUT"), FileAccess.WRITE)
	f.store_string(JSON.stringify(out))
	f.close()
