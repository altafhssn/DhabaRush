extends SceneTree
## Friend visits: the module's rules, against an in-memory server (no network).
## Run in a QA slot only:
##   build/tools/gdtest.sh SLOT tools/visits/tests/visits_logic_test.gd LOG
## Prints PASS / FAIL lines and "RESULT: PASS|FAIL"; exit code = fails.

var fails := 0


func ok(name: String, cond: bool, extra: String = "") -> void:
	var line: String = ("PASS " if cond else "FAIL ") + name + ((" | " + extra) if extra != "" else "")
	print(line)
	printerr("[%6.1f s] %s" % [Time.get_ticks_msec() / 1000.0, line])
	if not cond:
		fails += 1


## The server's rules in memory, answering at once (same rules as
## tools/visits/local_server.py). mode: "ok" | "down" | "junk".
class FakeServer extends RefCounted:
	var dhabas: Dictionary = {}
	var visits: Dictionary = {}
	var day: int = 0
	var mode: String = "ok"
	var calls: Array = []

	func request(_server: String, method: String, path: String, body: Dictionary, cb: Callable) -> void:
		calls.append(method + " " + path)
		if mode == "down":
			cb.call(0, {})
			return
		if mode == "junk":
			cb.call(200, {"total": "many", "counted": "yes", "summary": 7})
			return
		if method == "GET":
			var c: String = path.get_slice("/", 3)
			if not dhabas.has(c):
				cb.call(404, {"error": "closed"})
				return
			cb.call(200, {"summary": (dhabas[c]["summary"] as Dictionary).duplicate(true)})
			return
		var code: String = str(body.get("code", ""))
		if path == "/v1/dhaba":
			if dhabas.has(code) and dhabas[code]["secret"] != body.get("secret"):
				cb.call(403, {})
				return
			var total: int = int(dhabas[code]["total"]) if dhabas.has(code) else 0
			var taps: int = int(dhabas[code].get("taps", 0)) if dhabas.has(code) else 0
			dhabas[code] = {"secret": body.get("secret"), "summary": body.get("summary"), "total": total, "taps": taps}
			cb.call(200, {"ok": true})
		elif path == "/v1/visit":
			if not dhabas.has(code):
				cb.call(404, {})
				return
			var key: String = "%s|%s|%d" % [code, str(body.get("visitor", "")), day]
			if visits.has(key):
				cb.call(200, {"counted": false})
				return
			visits[key] = 1
			dhabas[code]["total"] = int(dhabas[code]["total"]) + 1
			dhabas[code]["taps"] = int(dhabas[code].get("taps", 0)) + int(body.get("taps", 0))
			cb.call(200, {"counted": true})
		elif path == "/v1/visits":
			if not dhabas.has(code):
				cb.call(404, {})
				return
			if dhabas[code]["secret"] != body.get("secret"):
				cb.call(403, {})
				return
			cb.call(200, {"total": float(dhabas[code]["total"]), "taps": float(dhabas[code].get("taps", 0))})
		else:
			cb.call(404, {})

	func add_dhaba(code: String, summary: Dictionary) -> void:
		dhabas[code] = {"secret": "x", "summary": summary, "total": 0}

	func bump(code: String, n: int) -> void:
		dhabas[code]["total"] = int(dhabas[code]["total"]) + n


const DAY0 := 1795000000     # a pinned clock (the module's debug_now)
const OTHER := ["aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb", "cccccccccccccccc", "dddddddddddddddd"]


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	var game: Node = root.get_node("Game")
	for i in 5:
		await process_frame
	var m: Object = game.system("visits")
	ok("module loaded", m != null)
	if m == null:
		_end()
		return

	# A slot's save may hold visits state from an earlier run: start clean.
	m.load_dict({})

	# ---- off without a server
	ok("off with no server address", not bool(m.enabled()) and str(m.share_link()) == "")
	ok("Game.visits_enabled() false", not bool(game.visits_enabled()))

	var srv := FakeServer.new()
	m.set_transport(srv)
	m.debug_set_server("http://test.invalid")
	m.debug_now(DAY0)

	# ---- locked until the tutorial is done and the shack stands
	game.tutorial = {}
	game.set("_stage", 0)
	ok("no button during the tutorial", not bool(m.can_share()))
	game.tutorial = {"done": true}
	ok("no button on the cart", not bool(m.can_share()) and str(m.share_link()) == "")
	game.set("_stage", 2)
	ok("button from the shack on", bool(m.can_share()))

	# ---- sharing
	var link: String = str(m.share_link())
	var code: String = str(m.get("code"))
	ok("share makes a 16-letter code", code.length() == 16 and link.ends_with(code), link)
	ok("plain app link by default", link.begins_with("dhabarush://d/"))
	ok("summary uploaded", srv.dhabas.has(code) and int(srv.dhabas[code]["summary"].get("v", 0)) == 1)
	var up: Dictionary = srv.dhabas[code]["summary"]
	ok("summary holds no text but ids", str(up.get("loc", "")) == str(game.location_id()) and up.has("st") and up.has("rate"))
	ok("summary is small", JSON.stringify(up).length() < 1536, str(JSON.stringify(up).length()))
	var link2: String = str(m.share_link())
	ok("sharing again keeps the code", link2 == link)

	# ---- visits become guests, once
	m.sync()
	ok("no visits, no guests", int(m.get("guests")) == 0)
	srv.bump(code, 2)
	m.sync()
	ok("two visits, two guests", int(m.get("guests")) == 2, str(m.get("guests")))
	m.sync()
	ok("a second sync adds none", int(m.get("guests")) == 2)

	# ---- one at a time, a gap apart
	ok("first guest may walk in", bool(m.take_guest()))
	ok("not two at once", not bool(m.take_guest()))
	m.tick(61.0)
	ok("second after the gap", bool(m.take_guest()))
	m.tick(61.0)
	ok("none beyond those owed", not bool(m.take_guest()))

	# ---- the tip
	game.debug_set_cash(0.0)
	var want: float = maxf(100.0, float(m.call("_nice", float(game.reward_rate_per_min()) * 2.0)))
	var tip: float = float(m.guest_paid())
	ok("tip = 2 min of takings, at least 100", is_equal_approx(tip, want), "%.2f want %.2f" % [tip, want])
	ok("tip credited to cash", is_equal_approx(float(game.cash), tip), str(game.cash))
	ok("one guest still owed", int(m.get("guests")) == 1)

	# ---- a guest who leaves unpaid comes again
	m.guest_lost()
	m.tick(61.0)
	ok("lost guest may walk in again", bool(m.take_guest()))
	m.guest_paid()
	ok("no guests left", int(m.get("guests")) == 0 and float(m.guest_paid()) == 0.0)

	# ---- five tips a day
	srv.bump(code, 6)
	m.sync()
	ok("six more guests", int(m.get("guests")) == 6)
	var tips: Array = []
	for i in 6:
		tips.append(float(m.guest_paid()) > 0.0)
	ok("tips 3, 4, 5 paid; the rest pay the bill only", tips == [true, true, true, false, false, false], str(tips))
	ok("next_tip is 0 when the day is used", float(m.next_tip()) == 0.0)
	m.debug_now(DAY0 + 86400)
	ok("next day the tip is back", float(m.next_tip()) > 0.0 and int(m.state().get("tips_today", -1)) == 0)

	# ---- Rani's line, once a day
	srv.bump(code, 1)
	m.sync()
	ok("announce when a guest is owed", bool(m.take_announce()))
	ok("not twice the same day", not bool(m.take_announce()))
	m.guest_paid()
	ok("no announce with no guest", not bool(m.take_announce()))

	# ---- save and load
	srv.bump(code, 3)
	m.sync()
	var saved: Dictionary = m.save_dict()
	var text: String = JSON.stringify(saved)
	m.load_dict({})
	ok("an old save (no block) loads clean", str(m.get("code")) == "" and int(m.get("guests")) == 0)
	m.load_dict(JSON.parse_string(text))
	ok("guests survive a save and load", int(m.get("guests")) == 3 and str(m.get("code")) == code)
	m.load_dict({"code": "NOT A CODE", "secret": "zz", "guests": 999, "visited": ["bad", 7]})
	ok("a damaged block is clamped", str(m.get("code")) == "" and int(m.get("guests")) <= 20 and (m.get("visited") as Array).is_empty())
	m.load_dict(JSON.parse_string(text))

	# ---- server trouble: nothing paid, nothing lost
	var before: int = int(m.get("guests"))
	srv.mode = "down"
	srv.bump(code, 1)
	m.sync()
	ok("server down: guests unchanged", int(m.get("guests")) == before)
	srv.mode = "junk"
	m.sync()
	ok("rubbish answer: guests unchanged", int(m.get("guests")) == before)
	srv.mode = "ok"
	m.sync()
	ok("back up: the missed visit arrives", int(m.get("guests")) == before + 1)
	srv.dhabas[code]["total"] = 0
	m.sync()
	ok("a server total below ours adds no guests", int(m.get("guests")) == before + 1 and int(m.get("seen_total")) == 0)
	srv.dhabas.erase(code)
	m.sync()
	ok("a forgotten dhaba is uploaded again", srv.dhabas.has(code))

	# ---- guests are capped
	srv.bump(code, 500)
	m.sync()
	ok("at most 20 guests wait", int(m.get("guests")) == 20, str(m.get("guests")))

	# ---- visitor
	var their := {"v": 1, "stage": 2, "loc": str(game.location_id()), "reno": 1, "st": {"chai": [40, 2, 3, 4], "nonsense": [1, 1, 1, 1]},
			"gal": [5, 6], "wai": [3], "tab": 6, "board": 2, "dishes": 9, "low": 40, "rate": 250.0}
	for c: String in OTHER:
		srv.add_dhaba(c, their)
	m.open_link(link)
	ok("own link shows 'own'", str(m.card().get("state", "")) == "own")
	m.open_link("https://example.test/d/" + OTHER[0] + "?x=1")
	var card: Dictionary = m.card()
	ok("a friend's link shows the card", str(card.get("state", "")) == "ready" and int(card["summary"]["dishes"]) == 9, str(card))
	ok("unknown counters are dropped", not (card["summary"]["st"] as Dictionary).has("nonsense") and (card["summary"]["st"] as Dictionary).has("chai"))
	game.debug_set_cash(0.0)
	var vwant: float = maxf(50.0, float(m.call("_nice", float(game.reward_rate_per_min()) * 1.0)))
	m.namaste()
	ok("Namaste pays 1 min of the visitor's takings", str(m.card().get("state", "")) == "done" and is_equal_approx(float(game.cash), vwant), "%.2f want %.2f" % [float(game.cash), vwant])
	ok("the host's total moved", int(srv.dhabas[OTHER[0]]["total"]) == 1)
	m.namaste()
	ok("a second tap pays nothing", is_equal_approx(float(game.cash), vwant))
	m.open_link(OTHER[0])
	ok("same dhaba, same day: 'already'", str(m.card().get("state", "")) == "already")
	m.namaste()
	ok("and pays nothing", is_equal_approx(float(game.cash), vwant) and int(srv.dhabas[OTHER[0]]["total"]) == 1)
	for i in [1, 2]:
		m.open_link(OTHER[i])
		m.namaste()
	ok("three dhabas paid", is_equal_approx(float(game.cash), vwant * 3.0), str(game.cash))
	m.open_link(OTHER[3])
	ok("the fourth shows 'limit'", str(m.card().get("state", "")) == "limit")
	m.namaste()
	ok("and pays nothing", is_equal_approx(float(game.cash), vwant * 3.0) and int(srv.dhabas[OTHER[3]]["total"]) == 0)
	m.debug_now(DAY0 + 2 * 86400)
	srv.day += 1
	m.open_link(OTHER[3])
	ok("next day the limit is back", str(m.card().get("state", "")) == "ready")

	srv.mode = "down"
	m.namaste()
	ok("server down: Namaste pays nothing and says so", str(m.card().get("state", "")) == "offline" and is_equal_approx(float(game.cash), vwant * 3.0))
	m.open_link(OTHER[2])
	ok("server down: the card says offline", str(m.card().get("state", "")) == "offline")
	srv.mode = "junk"
	m.open_link(OTHER[2])
	ok("rubbish answer: offline, not a crash", str(m.card().get("state", "")) == "offline")
	srv.mode = "ok"
	m.open_link("zzzzzzzzzzzzzzzz")
	ok("an unknown dhaba shows 'closed'", str(m.card().get("state", "")) == "closed")
	srv.add_dhaba("eeeeeeeeeeeeeeee", {"v": 2, "loc": str(game.location_id())})
	m.open_link("eeeeeeeeeeeeeeee")
	ok("a newer summary shows 'update'", str(m.card().get("state", "")) == "update")
	srv.add_dhaba("ffffffffffffffff", {"v": 1, "loc": "atlantis"})
	m.open_link("ffffffffffffffff")
	ok("an unknown location shows 'update'", str(m.card().get("state", "")) == "update")
	m.open_link("not a link at all")
	ok("a bad link shows nothing", str(m.card().get("state", "")) == "")
	m.close_card()
	ok("close hides the card", str(m.card().get("state", "")) == "")

	# ---- step 3: a walk-in visit is queued, sent on the way home, retried
	m.load_dict({})
	m.debug_now(DAY0 + 10 * 86400)
	srv.day += 10
	srv.mode = "ok"
	m.share_link()
	var c2: String = str(m.get("code"))
	for c: String in OTHER:
		srv.add_dhaba(c, their)
	m.open_link(OTHER[0])
	m.visit_started(OTHER[0], m.card()["summary"])
	ok("walking in marks the visit and queues it", (m.get("visited") as Array).has(OTHER[0]) and (m.get("unsent") as Array).size() == 1
			and int(m.help_state().get("left", 0)) == 5)
	ok("not on the server yet", int(srv.dhabas[OTHER[0]]["total"]) == 0)
	ok("a helping tap outside a visit pays nothing", float(m.help_tap()) == 0.0)
	srv.mode = "down"
	m.visit_left()
	ok("server down on the way home: the visit stays queued", (m.get("unsent") as Array).size() == 1)
	var kept: String = JSON.stringify(m.save_dict())
	m.load_dict(JSON.parse_string(kept))
	ok("the queue survives a save and load", (m.get("unsent") as Array).size() == 1 and (m.get("neighbours") as Array).size() == 1)
	srv.mode = "ok"
	m.sync()
	ok("the next sync sends it", (m.get("unsent") as Array).is_empty() and int(srv.dhabas[OTHER[0]]["total"]) == 1)
	m.sync()
	ok("and only once", int(srv.dhabas[OTHER[0]]["total"]) == 1)
	m.open_link(OTHER[0])
	m.visit_started(OTHER[0], m.card()["summary"])
	ok("the same dhaba again today: a look only", int(m.help_state().get("left", -1)) == 0 and str(m.help_state().get("why", "")) == "already"
			and (m.get("unsent") as Array).is_empty())
	m.visit_left()
	for i in [1, 2]:
		m.open_link(OTHER[i])
		m.visit_started(OTHER[i], m.card()["summary"])
		m.visit_left()
	m.open_link(OTHER[3])
	m.visit_started(OTHER[3], m.card()["summary"])
	ok("the fourth dhaba of the day: a look only ('limit')", int(m.help_state().get("left", -1)) == 0 and str(m.help_state().get("why", "")) == "limit")
	m.visit_left()
	ok("three visits reached the server", int(srv.dhabas[OTHER[1]]["total"]) == 1 and int(srv.dhabas[OTHER[2]]["total"]) == 1 and int(srv.dhabas[OTHER[3]]["total"]) == 0)

	# ---- step 3: neighbours
	var nl: Array = m.neighbour_list()
	ok("neighbours: newest first, each once", nl.size() == 4 and str(nl[0]["code"]) == OTHER[3] and str(nl[3]["code"]) == OTHER[0], str(nl.size()))
	ok("neighbours know today's visits", bool(nl[3]["today"]) and not bool(nl[0]["today"]))
	ok("a neighbour keeps a line's worth, not the counters", int(nl[0]["summary"]["dishes"]) == 9 and (nl[0]["summary"]["st"] as Dictionary).is_empty())
	for i in 30:
		var cc: String = "a".repeat(14) + "abcdefghijklmnopqrstuvwxyz234567"[i] + "z"
		m.call("_remember", cc, their)
	ok("at most 20 neighbours are kept", m.neighbour_list().size() == 20)
	m.call("_remember", c2, their)
	ok("our own dhaba is never a neighbour", str(m.neighbour_list()[0]["code"]) != c2)

	# ---- step 3: the queue is capped while the server cannot be reached
	var keep_unsent: Array = (m.get("unsent") as Array).duplicate(true)
	for i in 12:
		(m.get("unsent") as Array).append({"code": OTHER[0], "taps": i % 6})
	m.set("visited", [])
	m.open_link(OTHER[1])
	srv.mode = "down"
	m.visit_started(OTHER[1], m.card()["summary"])
	ok("at most 8 visits wait for the server", (m.get("unsent") as Array).size() == 8
			and str(((m.get("unsent") as Array)[7] as Dictionary)["code"]) == OTHER[1], str((m.get("unsent") as Array).size()))
	m.visit_left()
	m.set("unsent", keep_unsent)
	srv.mode = "ok"

	# ---- step 3: the host hears of helping taps
	srv.dhabas[c2]["total"] = 2
	srv.dhabas[c2]["taps"] = 7
	m.sync()
	ok("two guests, and Rani's line is the helping one", int(m.get("guests")) == 2 and bool(m.take_announce()) and str(m.take_announce_id()) == "friend_helped")
	ok("said once: the plain line next time", str(m.take_announce_id()) == "friend_guest")
	srv.dhabas[c2]["total"] = 3
	m.sync()
	ok("a visit with no taps: the plain line", int(m.get("guests")) == 3 and str(m.take_announce_id()) == "friend_guest")

	# ---- a wipe keeps the visitor's day, drops the dhaba's code
	var vis: int = (m.get("visited") as Array).size()
	m.reset()
	ok("wipe: new dhaba code next time, visitor limit kept", str(m.get("code")) == "" and (m.get("visited") as Array).size() == vis)

	_end()


func _end() -> void:
	print("RESULT: %s (%d failed)" % ["PASS" if fails == 0 else "FAIL", fails])
	quit(fails)
