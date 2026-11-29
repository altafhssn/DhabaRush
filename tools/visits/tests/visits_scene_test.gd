extends SceneTree
## Friend visits in the real scene, over real HTTP to the local stand-in.
## Run in a QA slot only, with tools/visits/local_server.py listening:
##   build/tools/gdtest.sh SLOT tools/visits/tests/visits_scene_test.gd LOG 400 -- \
##       --skip-tutorial --friend-guests=2 --visits-server=http://127.0.0.1:PORT
## Checks: two debug friend guests walk in a minute apart, pay, and tip; a
## shared link uploads the summary; a visit posted to the server (curl, as
## another phone would) becomes a third guest after sync(); the card and
## Namaste work over HTTP against a second dhaba.

var fails := 0


func ok(name: String, cond: bool, extra: String = "") -> void:
	var line: String = ("PASS " if cond else "FAIL ") + name + ((" | " + extra) if extra != "" else "")
	print(line)
	printerr("[%6.1f s] %s" % [Time.get_ticks_msec() / 1000.0, line])
	if not cond:
		fails += 1


var _http: Node = null
var _answer: Array = []


## A call to the server as another phone would make it (the game's own
## transport, so that is exercised too). Returns the status code as text
## plus the JSON body.
func curl(server: String, path: String, body: Dictionary) -> String:
	if _http == null:
		_http = (load("res://scripts/v3/core/visits_http.gd") as Script).new()
		root.add_child(_http)
	_answer = []
	_http.call("request", server, "POST", path, body, func(status: int, data: Dictionary) -> void:
		_answer = [status, data])
	var t := 0.0
	while _answer.is_empty() and t < 8.0:
		await create_timer(0.1).timeout
		t += 0.1
	return "none" if _answer.is_empty() else "%d %s" % [int(_answer[0]), JSON.stringify(_answer[1])]


func wait_for(cond: Callable, limit_s: float) -> bool:
	var t := 0.0
	while t < limit_s:
		if bool(cond.call()):
			return true
		await create_timer(0.25).timeout
		t += 0.25
	return bool(cond.call())


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	var server := ""
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--visits-server="):
			server = a.get_slice("=", 1)
	change_scene_to_file("res://scenes/main3.tscn")
	var refs: Node = root.get_node("Refs")
	var game: Node = root.get_node("Game")
	await wait_for(func() -> bool: return refs.get("sim") != null and is_instance_valid(refs.get("sim")), 30.0)
	for i in 120:
		await process_frame
	var sim: Node = refs.get("sim")
	var m: Object = game.system("visits")
	ok("scene up, module on", sim != null and m != null and bool(m.enabled()), server)
	print("stage ", game.stage(), " tutorial done ", game.is_tutorial_done(), " guests ", m.get("guests"))
	ok("two debug guests owed", int(m.get("guests")) == 2)

	# ---- guests walk in, pay, tip
	var cash0: float = float(game.cash)
	var got: bool = await wait_for(func() -> bool: return int(sim.get("friends_arrived")) >= 1, 30.0)
	ok("first friend guest walks in", got)
	ok("only one at a time", int(sim.get("friends_arrived")) == 1)
	var tagged := 0
	for t in sim.get("travellers"):
		if bool(t.get("friend_guest")) and t.get_node_or_null("FriendTag") != null:
			tagged += 1
	ok("the guest wears the FRIEND tag", tagged == 1, str(tagged))
	got = await wait_for(func() -> bool: return int(m.get("guests")) <= 1, 150.0)
	ok("first guest paid", got)
	ok("tip counted for the day", int(m.get("tips_today")) == 1)
	got = await wait_for(func() -> bool: return int(sim.get("friends_arrived")) >= 2, 90.0)
	ok("second guest walks in after the gap", got)
	got = await wait_for(func() -> bool: return int(m.get("guests")) == 0, 150.0)
	ok("second guest paid", got and int(m.get("tips_today")) == 2)
	ok("cash went up", float(game.cash) > cash0)

	# ---- over HTTP: share, a visit from "another phone", sync
	if int(game.stage()) < 1:
		game.set("_stage", 1)
	var link: String = str(m.share_link())
	var code: String = str(m.get("code"))
	ok("share gives a link", link != "" and code.length() == 16, link)
	got = await wait_for(func() -> bool: return int(m.get("last_push")) > 0, 8.0)
	ok("summary reached the server", got)
	var r: String = await curl(server, "/v1/visit", {"code": code, "visitor": "abcdefghijklmnop"})
	ok("another phone's visit is counted", r.contains("true"), r)
	m.sync()
	got = await wait_for(func() -> bool: return int(m.get("guests")) == 1, 8.0)
	ok("the visit became a guest", got, str(m.get("guests")))
	got = await wait_for(func() -> bool: return int(sim.get("friends_arrived")) >= 3, 90.0)
	ok("that guest walks in", got)

	# ---- over HTTP: the card and Namaste on a second dhaba
	var other := "qqqqqqqqqqqqqqqq"
	await curl(server, "/v1/dhaba", {"code": other, "secret": "00112233445566778899aabbccddeeff",
			"summary": {"v": 1, "stage": 2, "loc": str(game.location_id()), "dishes": 7, "low": 12, "board": 1, "rate": 90.0}})
	m.open_link("dhabarush://d/" + other)
	ok("card loads first", str(m.card().get("state", "")) == "loading")
	got = await wait_for(func() -> bool: return str(m.card().get("state", "")) == "ready", 8.0)
	ok("card ready over HTTP", got, str(m.card()))
	var c1: float = float(game.cash)
	m.namaste()
	got = await wait_for(func() -> bool: return str(m.card().get("state", "")) == "done", 8.0)
	ok("Namaste counted and paid", got and float(game.cash) > c1, str(m.card().get("state", "")))

	# ---- the server goes away: the game plays on
	await curl(server, "/_test/mode", {"mode": "down"})
	m.open_link("dhabarush://d/" + other)
	got = await wait_for(func() -> bool: return str(m.card().get("state", "")) == "offline", 8.0)
	ok("server down: the card says offline", got, str(m.card().get("state", "")))
	await curl(server, "/_test/mode", {"mode": "ok"})
	m.close_card()

	# ---- a friend guest who gives up at the door is still owed
	m.debug_add_guests(1)
	var owed: int = int(m.get("guests"))
	var walking: int = int(m.get("_walking"))   # the guest from the visit above may still be inside
	ok("a guest may be taken", bool(m.take_guest()) and int(m.get("_walking")) == walking + 1)
	var lost: Node = sim.call("_make_traveller", Vector3(0, 0, 40), "")
	lost.call("mark_friend")
	sim.call("_mark_unpaid", lost)
	sim.call("_on_t_left", lost)
	lost.queue_free()
	ok("gave up unpaid: still owed, no longer walking", int(m.get("guests")) == owed and int(m.get("_walking")) == walking,
			"guests %d walking %d" % [int(m.get("guests")), int(m.get("_walking"))])

	game.save_game()
	print("RESULT: %s (%d failed)" % ["PASS" if fails == 0 else "FAIL", fails])
	quit(fails)
