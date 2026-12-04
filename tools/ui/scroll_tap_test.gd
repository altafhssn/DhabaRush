extends SceneTree
## Audit 4 Dec 2026 (B3): a finger that lands on HIRE / UPGRADE in a scrolling
## panel (STAFF, MENU, BARAAT use a plain ScrollContainer) and then drags to
## scroll must not buy anything; a plain tap still buys. Run in a QA slot only:
##   build/tools/gdtest.sh SLOT tools/ui/scroll_tap_test.gd LOG 180 -- --skip-tutorial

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


func _initialize() -> void:
	_run.call_deferred()


## Window position of a control's centre.
func screen_point(c: Control) -> Vector2:
	var p: Vector2 = c.get_global_transform_with_canvas() * (c.size * 0.5)
	return root.get_final_transform() * p


## A move in game units (the design size) as window pixels.
func units(v: Vector2) -> Vector2:
	return root.get_final_transform().basis_xform(v)


func mouse_button(at: Vector2, pressed: bool) -> void:
	var e := InputEventMouseButton.new()
	e.button_index = MOUSE_BUTTON_LEFT
	e.button_mask = MOUSE_BUTTON_MASK_LEFT if pressed else 0
	e.pressed = pressed
	e.position = at
	e.global_position = at
	Input.parse_input_event(e)


## Finger down at a, moved to b in steps, lifted at b.
func drag(a: Vector2, b: Vector2) -> void:
	mouse_button(a, true)
	await frames(3)
	var steps: int = 10
	for i in steps:
		var mm := InputEventMouseMotion.new()
		mm.button_mask = MOUSE_BUTTON_MASK_LEFT
		var pt: Vector2 = a.lerp(b, float(i + 1) / float(steps))
		mm.position = pt
		mm.global_position = pt
		mm.relative = (b - a) / float(steps)
		Input.parse_input_event(mm)
		await frames(2)
	mouse_button(b, false)
	await frames(6)


func tap(a: Vector2) -> void:
	mouse_button(a, true)
	await frames(3)
	mouse_button(a, false)
	await frames(6)


func _run() -> void:
	change_scene_to_file("res://scenes/main3.tscn")
	refs = root.get_node("Refs")
	game = root.get_node("Game")
	var t := 0.0
	while t < 30.0 and (refs.get("ui") == null or not is_instance_valid(refs.get("ui"))):
		await create_timer(0.1).timeout
		t += 0.1
	await frames(120)
	var ui: Node = refs.get("ui")
	ok("scene up, tutorial done", ui != null and bool(game.call("is_tutorial_done")))
	game.call("debug_set_cash", 1.0e9)

	# ---- STAFF > WAITERS: HIRE
	ui.call("open_staff", "waiters")
	await frames(30)
	var btn: Control = ui.get("staff_panel").call("hire_button", "waiters")
	ok("STAFF open with a HIRE button", btn != null and btn.is_visible_in_tree())
	if btn == null:
		_end()
		return
	var w0: int = int(game.call("waiter_count"))
	var cash0: float = float(game.get("cash"))
	var a: Vector2 = screen_point(btn)
	print("button %s game units; the test window is %.3fx the game size" % [btn.size, root.get_final_transform().get_scale().y])
	# 25 units: past the 14-unit drag distance, but the finger stays on the button.
	var short_up: Vector2 = units(Vector2(0.0, -25.0))
	ok("the short drag ends on the button", btn.get_global_rect().has_point(btn.get_global_rect().get_center() + Vector2(0.0, -25.0)),
			"button height %s" % btn.size.y)
	await drag(a, a + short_up)
	ok("a short drag on HIRE (finger lifted on the button) buys nothing", int(game.call("waiter_count")) == w0
			and float(game.get("cash")) == cash0, "waiters %d -> %d, cash %s -> %s" % [w0, int(game.call("waiter_count")), cash0, game.get("cash")])
	await drag(a, a + units(Vector2(0.0, -300.0)))
	ok("a long swipe up from HIRE buys nothing", int(game.call("waiter_count")) == w0)
	await drag(a, a + units(Vector2(0.0, 300.0)))
	ok("a long swipe down from HIRE buys nothing", int(game.call("waiter_count")) == w0)

	btn = ui.get("staff_panel").call("hire_button", "waiters")
	if btn == null:
		ok("HIRE still there after the drags", false)
		_end()
		return
	a = screen_point(btn)
	var wt: int = int(game.call("waiter_count"))
	await tap(a)
	ok("a plain tap on HIRE still hires", int(game.call("waiter_count")) == wt + 1,
			"waiters %d -> %d" % [wt, int(game.call("waiter_count"))])

	btn = ui.get("staff_panel").call("hire_button", "waiters")
	if btn == null:
		print("(no HIRE left after one hire: the wobble check is skipped)")
	else:
		a = screen_point(btn)
		var w1: int = int(game.call("waiter_count"))
		# 7 game units: half the drag distance.
		await drag(a, a + units(Vector2(0.0, -7.0)))
		ok("a small wobble (under the drag distance) still counts as a tap", int(game.call("waiter_count")) == w1 + 1,
				"waiters %d -> %d" % [w1, int(game.call("waiter_count"))])
	_end()


func _end() -> void:
	print("SCROLL_TAP_TEST fails=%d" % fails)
	printerr("SCROLL_TAP_TEST fails=%d" % fails)
	quit(fails)
