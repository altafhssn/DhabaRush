extends RefCounted
## Module "visits": friend visits, step 1 (docs/visits/design.md and
## docs/visits/build-plan-step1.md, 29 Nov 2026).
##
## HOST: "Show my dhaba" makes a link holding a random dhaba code. The module
## uploads a small summary of the dhaba (numbers and built-in ids, nothing
## about the player) and, at each launch and resume, asks the server for the
## code's visit total. Every new visit is one FRIEND GUEST: the Sim takes
## them one at a time (take_guest()), they sit and eat like anyone, and when
## they pay (guest_paid()) the host gets visits.host_minutes of the reward
## rate, visits.host_per_day times a local day. Later guests that day pay
## their bill only. A guest who has not paid when the game closes is still
## in `guests` and comes again.
##
## VISITOR: a link opened on this phone lands in open_link(code); the module
## fetches that dhaba's summary for the card (card()) and namaste() counts
## the visit and pays visits.visitor_minutes of the VISITOR's own reward
## rate, once per dhaba per local day, visits.visitor_per_day dhabas a day.
##
## The server is reached through a transport object (request(method, path,
## body, callback)); callback(status, data) with status 0 = no answer.
## scripts/v3/core/visits_http.gd is the real one; tests set their own with
## set_transport(). Every failure is silent: nothing is paid, nothing is
## lost, and the next launch or resume tries again. Nothing here ever waits.
##
## Off (enabled() false, no button, no calls) when config [visits]
## server_url is empty. A debug run may pass --visits-server=URL.
## No class_name: Game loads this by path. Saved under save["sys"]["visits"].

const SUMMARY_VERSION := 1
const HTTP_PATH := "res://scripts/v3/core/visits_http.gd"
const Config := preload("res://scripts/v3/monetization/monetization_config.gd")
const APP_LINK := "dhabarush://d/"
const CODE_CHARS := "abcdefghijklmnopqrstuvwxyz234567"
const CODE_LEN := 16
## Visits kept for the server while it cannot be reached.
const UNSENT_MAX := 8
## Defaults of economy "visits" (used when the economy has no block).
const DEF := {"host_minutes": 2.0, "host_min": 100.0, "host_per_day": 5,
		"visitor_minutes": 1.0, "visitor_min": 50.0, "visitor_per_day": 3,
		"guest_gap_s": 60.0, "guests_max": 20, "push_s": 3600.0, "unlock_stage": 1,
		"help_taps": 5, "help_minutes": 0.2, "help_min": 10.0, "neighbours_max": 20}

## Card states (card()["state"]).
const CARD_NONE := ""
const CARD_LOADING := "loading"
const CARD_READY := "ready"
const CARD_DONE := "done"            # Namaste paid just now
const CARD_ALREADY := "already"      # visited this dhaba today
const CARD_LIMIT := "limit"          # visitor_per_day reached
const CARD_OWN := "own"
const CARD_OFFLINE := "offline"
const CARD_CLOSED := "closed"
const CARD_UPDATE := "update"        # the summary is from a newer game

var game: Node

# ---- saved
var code: String = ""            # this dhaba's public code ("" = never shared)
var secret: String = ""          # proves the code is ours to the server
var visitor: String = ""         # this phone's code as a visitor
var seen_total: int = 0          # server total already turned into guests
var guests: int = 0              # friend guests still to arrive and pay
var day: String = ""             # local date the two counts below belong to
var tips_today: int = 0          # host tips paid on `day`
var visited: Array = []          # dhaba codes this phone visited on `day`
var last_push: int = 0           # unix time of the last summary upload
var said_day: String = ""        # local date Rani last announced a guest
# Step 3 (helping taps and neighbours)
var unsent: Array = []           # visits not yet told to the server: [{code, taps}]
var neighbours: Array = []       # dhabas visited, newest first: [{code, summary}]
var seen_taps: int = 0           # the server's helping-tap total already heard of
var new_taps: int = 0            # helping taps friends made since Rani last said so

# ---- not saved
var _transport: Object = null
var _server: String = ""
var _link_base: String = ""
var _walking: int = 0            # guests in the scene now
var _gap_left: float = 0.0
var _busy_sync: bool = false
var _pending_link: String = ""   # a link that arrived before the UI was ready
var _card: Dictionary = {"state": CARD_NONE}
var _card_seq: int = 0
var _rng := RandomNumberGenerator.new()
var _pin: int = -1               # debug_now()
var _dbg_guests: int = 0         # --friend-guests=N
# Step 3: the visit in progress (Game.visiting()).
var _help_code: String = ""      # the dhaba being visited
var _help_left: int = 0          # helping taps left in this visit
var _help_taps: int = 0          # helping taps made in this visit
var _help_why: String = ""       # why there are none: "" | "already" | "limit"
var _posting: bool = false


# ================================================================ module interface
func setup(g: Node) -> void:
	game = g
	_rng.randomize()
	var cfg: Dictionary = Config.section("visits")
	_server = str(cfg.get("server_url", "")).strip_edges().trim_suffix("/")
	_link_base = str(cfg.get("link_base", "")).strip_edges()
	if OS.is_debug_build():
		for a: String in OS.get_cmdline_user_args():
			if a.begins_with("--visits-server="):
				_server = a.get_slice("=", 1).strip_edges().trim_suffix("/")
			elif a.begins_with("--visit="):
				_pending_link = _code_of(a.get_slice("=", 1))
			elif a.begins_with("--friend-guests="):
				# Debug: N friend guests owed, as if N friends had visited.
				_dbg_guests = maxi(0, int(a.get_slice("=", 1)))


func save_dict() -> Dictionary:
	if code == "" and visitor == "" and guests == 0 and visited.is_empty() and unsent.is_empty() and neighbours.is_empty():
		return {}
	return {"code": code, "secret": secret, "visitor": visitor, "seen_total": seen_total,
			"guests": guests, "day": day, "tips_today": tips_today, "visited": visited.duplicate(),
			"last_push": last_push, "said_day": said_day, "unsent": unsent.duplicate(true),
			"neighbours": neighbours.duplicate(true), "seen_taps": seen_taps, "new_taps": new_taps}


func load_dict(d: Dictionary) -> void:
	code = str(d.get("code", ""))
	secret = str(d.get("secret", ""))
	if not _is_code(code) or secret.length() != 32:
		code = ""
		secret = ""
	visitor = str(d.get("visitor", ""))
	if not _is_code(visitor):
		visitor = ""
	seen_total = maxi(0, int(d.get("seen_total", 0)))
	guests = clampi(int(d.get("guests", 0)), 0, int(_cfg("guests_max")))
	day = str(d.get("day", ""))
	tips_today = maxi(0, int(d.get("tips_today", 0)))
	visited = []
	var vv: Variant = d.get("visited", [])
	if vv is Array:
		for c in (vv as Array):
			if _is_code(str(c)) and not visited.has(str(c)):
				visited.append(str(c))
	last_push = maxi(0, int(d.get("last_push", 0)))
	said_day = str(d.get("said_day", ""))
	unsent = []
	var uv: Variant = d.get("unsent", [])
	if uv is Array:
		for u in (uv as Array):
			if u is Dictionary and _is_code(str((u as Dictionary).get("code", ""))) and unsent.size() < UNSENT_MAX:
				unsent.append({"code": str(u["code"]), "taps": clampi(_int((u as Dictionary).get("taps", 0)), 0, int(_cfg("help_taps")))})
	neighbours = []
	var nv: Variant = d.get("neighbours", [])
	if nv is Array:
		for n in (nv as Array):
			if not (n is Dictionary) or not _is_code(str((n as Dictionary).get("code", ""))):
				continue
			if neighbours.size() >= int(_cfg("neighbours_max")):
				break
			var ns: Variant = (n as Dictionary).get("summary", null)
			var cs: Dictionary = clean_summary(ns) if ns is Dictionary and game != null else {}
			if not cs.is_empty():
				neighbours.append({"code": str(n["code"]), "summary": cs})
	seen_taps = maxi(0, _int(d.get("seen_taps", 0)))
	new_taps = maxi(0, _int(d.get("new_taps", 0)))
	_walking = 0


## A fresh game (wipe): a new dhaba, so a new code the next time it is shared.
## The visitor code and today's visits stay: a wipe must not reset the
## visitor's daily limit.
func reset() -> void:
	code = ""
	secret = ""
	seen_total = 0
	guests = 0
	tips_today = 0
	last_push = 0
	said_day = ""
	seen_taps = 0
	new_taps = 0
	_walking = 0
	_gap_left = 0.0
	if _dbg_guests > 0:
		guests = maxi(guests, mini(_dbg_guests, int(_cfg("guests_max"))))


func tick(delta: float) -> void:
	if _gap_left > 0.0:
		_gap_left -= delta


func on_launch() -> void:
	if _dbg_guests > 0:
		guests = maxi(guests, mini(_dbg_guests, int(_cfg("guests_max"))))
	sync()


func on_resume(_away_s: float) -> void:
	sync()


# ================================================================ public: state
## The feature exists in this build (a server is configured).
func enabled() -> bool:
	return _server != ""


## The share button shows: enabled, the tutorial done, the stage reached.
func can_share() -> bool:
	return enabled() and game != null and game.is_tutorial_done() \
			and int(game.stage()) >= int(_cfg("unlock_stage"))


func has_code() -> bool:
	return code != ""


func state() -> Dictionary:
	_roll_day()
	return {"enabled": enabled(), "can_share": can_share(), "shared": has_code(), "guests": guests,
			"tips_today": tips_today, "tips_max": int(_cfg("host_per_day")),
			"visited_today": visited.size(), "visits_max": int(_cfg("visitor_per_day"))}


# ================================================================ public: host
## The link to share. Makes the code on first use and uploads the summary.
## "" when the feature is off or not unlocked.
func share_link() -> String:
	if not can_share() or game.visiting():
		return ""
	if code == "":
		code = _new_code()
		secret = _new_secret()
		seen_total = 0
		game.request_save()
		_event("visit_share", {"first": true})
	else:
		_event("visit_share", {"first": false})
	_push_summary(true)
	return link_for(code)


func link_for(c: String) -> String:
	return (_link_base if _link_base != "" else APP_LINK) + c


## Upload the summary when due and read the visit total. Called at launch and
## resume; safe to call any time (one round at a time).
func sync() -> void:
	if not enabled() or game == null or game.visiting():
		return
	_post_unsent()
	if code == "" or _busy_sync:
		return
	_busy_sync = true
	_push_summary(false)
	_request("POST", "/v1/visits", {"code": code, "secret": secret}, _on_total)


func _on_total(status: int, data: Dictionary) -> void:
	_busy_sync = false
	if game.visiting():
		return   # an answer that landed during a visit: asked again on the way home
	if status == 404:
		# The server no longer knows this dhaba (90 days unopened, or a new
		# server): upload again; the count starts over.
		seen_total = 0
		last_push = 0
		_push_summary(true)
		return
	if status != 200 or not (data.get("total", null) is float or data.get("total", null) is int):
		return
	var total: int = maxi(0, int(data["total"]))
	# Step 3: how many helping taps those friends made (an older server sends none).
	var taps_total: int = maxi(0, _int(data.get("taps", 0)))
	if taps_total > seen_taps and total >= seen_total:
		new_taps += taps_total - seen_taps
	seen_taps = taps_total
	if total < seen_total:
		seen_total = total
		new_taps = 0
		game.request_save()
		return
	var fresh: int = total - seen_total
	if fresh <= 0:
		return
	seen_total = total
	var room: int = maxi(0, int(_cfg("guests_max")) - guests)
	guests += mini(fresh, room)
	game.request_save()
	print("[visits] %d new visit(s), %d guest(s) waiting" % [fresh, guests])


## The Sim asks: may a friend guest walk in now? True at most once per
## visits.guest_gap_s, while a guest is still owed. The guest stays owed
## until guest_paid().
func take_guest() -> bool:
	if game == null or not game.is_tutorial_done() or game.visiting():
		return false   # no friend guests in a friend's dhaba
	if guests - _walking <= 0 or _gap_left > 0.0:
		return false
	_walking += 1
	_gap_left = float(_cfg("guest_gap_s"))
	return true


## Rani's line is due: a guest is about to arrive and she has not said it
## on this local day. Marks it said.
func take_announce() -> bool:
	if guests <= 0 or game.visiting():
		return false
	var today: String = _date_key(_now())
	if said_day == today:
		return false
	said_day = today
	game.request_save()
	return true


## Which of Rani's lines take_announce() is for: "friend_helped" when the
## friends who came made helping taps, else "friend_guest". Reading it
## clears the taps count.
func take_announce_id() -> String:
	var id: String = "friend_helped" if new_taps > 0 else "friend_guest"
	new_taps = 0
	return id


## A friend guest paid at the cash counter. Returns the tip paid (0 once the
## day's host_per_day tips are used: that guest paid the bill only).
func guest_paid() -> float:
	if guests <= 0 or game.visiting():
		return 0.0
	guests -= 1
	_walking = maxi(0, _walking - 1)
	_roll_day()
	var tip: float = 0.0
	if tips_today < int(_cfg("host_per_day")):
		tips_today += 1
		tip = _reward(float(_cfg("host_minutes")), float(_cfg("host_min")))
		game.add_reward(tip, "friend_tip")
	_event("friend_guest", {"tip": tip, "n_today": tips_today})
	game.request_save()
	return tip


## A friend guest left without paying (no seat): still owed, comes again.
func guest_lost() -> void:
	_walking = maxi(0, _walking - 1)


## A new scene: no guest is walking any more.
func scene_reset() -> void:
	_walking = 0


## What the next tip would be (0 when the day's tips are used).
func next_tip() -> float:
	_roll_day()
	if tips_today >= int(_cfg("host_per_day")):
		return 0.0
	return _reward(float(_cfg("host_minutes")), float(_cfg("host_min")))


# ================================================================ public: visitor
## A link (or bare code) was opened on this phone. The UI shows the card
## while card()["state"] != "".
func open_link(link: String) -> void:
	var c: String = _code_of(link)
	_card_seq += 1
	if c == "" or not enabled():
		_card = {"state": CARD_NONE}
		return
	if c == code:
		_card = {"state": CARD_OWN, "code": c}
		return
	_card = {"state": CARD_LOADING, "code": c}
	var seq: int = _card_seq
	_request("GET", "/v1/dhaba/" + c, {}, func(status: int, data: Dictionary) -> void:
		_on_summary(seq, c, status, data))


func _on_summary(seq: int, c: String, status: int, data: Dictionary) -> void:
	if seq != _card_seq:
		return
	if status == 404:
		_card = {"state": CARD_CLOSED, "code": c}
		return
	var sv: Variant = data.get("summary", null)
	if status != 200 or not (sv is Dictionary):
		_card = {"state": CARD_OFFLINE, "code": c}
		return
	var s: Dictionary = clean_summary(sv)
	if s.is_empty():
		_card = {"state": CARD_UPDATE, "code": c}
		return
	_roll_day()
	var st: String = CARD_READY
	if visited.has(c):
		st = CARD_ALREADY
	elif visited.size() >= int(_cfg("visitor_per_day")):
		st = CARD_LIMIT
	_card = {"state": st, "code": c, "summary": s,
			"tip": _reward(float(_cfg("visitor_minutes")), float(_cfg("visitor_min")))}


## The card to show: {"state", "code", "summary", "tip"}; state "" = none.
func card() -> Dictionary:
	return _card


func close_card() -> void:
	if game != null and game.visiting():
		return   # the visit screen reads this card; visit_end() closes it
	_card_seq += 1
	_card = {"state": CARD_NONE}


## The visit is over: the card goes.
func end_card() -> void:
	_card_seq += 1
	_card = {"state": CARD_NONE}


# ================================================================ step 3: helping taps
## Game.visit_begin(): the player is about to walk into dhaba `c` (the open
## card's). When the card says "ready" the visit counts: it is marked for
## today, queued for the server (unsent) and the visitor gets
## visits.help_taps helping taps. A dhaba already visited today, or one over
## today's limit, can be looked at only. Either way it joins the neighbours.
func visit_started(c: String, summary: Dictionary) -> void:
	_help_code = c
	_help_taps = 0
	_help_left = 0
	_help_why = ""
	_roll_day()
	var st: String = str(_card.get("state", "")) if str(_card.get("code", "")) == c else ""
	if st == CARD_READY and not visited.has(c) and visited.size() < int(_cfg("visitor_per_day")):
		if visitor == "":
			visitor = _new_code()
		visited.append(c)
		unsent.append({"code": c, "taps": 0})
		while unsent.size() > UNSENT_MAX:
			unsent.pop_front()   # days without the server: the oldest visit is given up
		_help_left = int(_cfg("help_taps"))
		_card["state"] = CARD_DONE
		_card["tip"] = 0.0
	elif visited.has(c):
		_help_why = CARD_ALREADY
	else:
		_help_why = CARD_LIMIT
	_remember(c, summary)
	_event("visit_made", {"counts": _help_left > 0, "n_today": visited.size()})


## {left, max, taps, why, tip}: the helping taps of the visit in progress.
## tip = what one tap pays now.
func help_state() -> Dictionary:
	return {"left": _help_left, "max": int(_cfg("help_taps")), "taps": _help_taps, "why": _help_why,
			"tip": _reward(float(_cfg("help_minutes")), float(_cfg("help_min")))}


## One helping tap was made (the Sim did the help). Pays the visitor's tip
## into their own dhaba (Game.visit_add_tip banks it and this module's state
## to disk at once). Returns the tip (0 = no taps left, or not visiting).
func help_tap() -> float:
	if game == null or not game.visiting() or _help_left <= 0:
		return 0.0
	_help_left -= 1
	_help_taps += 1
	# This visit's entry is the newest one for the dhaba (an older one, still
	# queued from a day the server was down, keeps its own taps).
	for i in range(unsent.size() - 1, -1, -1):
		if str((unsent[i] as Dictionary).get("code", "")) == _help_code:
			(unsent[i] as Dictionary)["taps"] = _help_taps
			break
	var tip: float = _reward(float(_cfg("help_minutes")), float(_cfg("help_min")))
	game.visit_add_tip(tip)
	return tip


## Game.visit_end(): home again. The visit is told to the server now (and
## again at every later sync until it gets through).
func visit_left() -> void:
	_help_code = ""
	_help_left = 0
	_help_taps = 0
	_help_why = ""
	_post_unsent()


## Tells the server about the visits it has not heard of, one at a time. A
## visit stays queued until the server answers (200; 404: that dhaba has
## closed; 400: the server will never take it); "no answer" and server
## errors keep it for the next sync. The server counts a visit on the day it
## hears of it, so one sent a day late can make that day's own visit to the
## same dhaba uncounted for the host: rare, and it costs the host one guest.
func _post_unsent() -> void:
	if _posting or unsent.is_empty() or not enabled() or visitor == "" or game == null or game.visiting():
		return
	_posting = true
	var u: Dictionary = unsent[0]
	var c: String = str(u.get("code", ""))
	_request("POST", "/v1/visit", {"code": c, "visitor": visitor, "taps": int(u.get("taps", 0))},
			func(status: int, _data: Dictionary) -> void:
				_posting = false
				if status != 200 and status != 404 and status != 400:
					return
				for i in range(unsent.size()):
					if str((unsent[i] as Dictionary).get("code", "")) == c:
						unsent.remove_at(i)
						break
				game.request_save()
				_post_unsent())


# ================================================================ step 3: neighbours
## The dhabas this player has visited, newest first: [{code, summary,
## today}] (today = already visited on this local day).
func neighbour_list() -> Array:
	_roll_day()
	var out: Array = []
	for n in neighbours:
		out.append({"code": str(n["code"]), "summary": (n["summary"] as Dictionary).duplicate(true),
				"today": visited.has(str(n["code"]))})
	return out


func _remember(c: String, summary: Dictionary) -> void:
	if not _is_code(c) or c == code:
		return
	var s: Dictionary = clean_summary(summary)
	if s.is_empty():
		return
	# The list shows a line per dhaba: keep what the card needs, not the counters.
	s["st"] = {}
	s["gal"] = []
	s["wai"] = []
	for i in range(neighbours.size() - 1, -1, -1):
		if str((neighbours[i] as Dictionary).get("code", "")) == c:
			neighbours.remove_at(i)
	neighbours.push_front({"code": c, "summary": s})
	while neighbours.size() > int(_cfg("neighbours_max")):
		neighbours.pop_back()


## The Namaste button. Counts the visit on the server, then pays the tip.
func namaste() -> void:
	if str(_card.get("state", "")) != CARD_READY:
		return
	var c: String = str(_card.get("code", ""))
	_roll_day()
	if visited.has(c) or visited.size() >= int(_cfg("visitor_per_day")):
		return
	if visitor == "":
		visitor = _new_code()
		game.request_save()
	var seq: int = _card_seq
	var keep: Dictionary = _card.duplicate()
	_card["state"] = CARD_LOADING
	_request("POST", "/v1/visit", {"code": c, "visitor": visitor}, func(status: int, data: Dictionary) -> void:
		_on_visit(seq, c, keep, status, data))


func _on_visit(seq: int, c: String, keep: Dictionary, status: int, data: Dictionary) -> void:
	var showing: bool = seq == _card_seq
	if status == 404:
		if showing:
			_card = {"state": CARD_CLOSED, "code": c}
		return
	if status != 200 or not (data.get("counted", null) is bool):
		if showing:
			keep["state"] = CARD_OFFLINE
			_card = keep
		return
	_roll_day()
	if visited.has(c):
		return
	visited.append(c)
	var paid: float = 0.0
	if bool(data["counted"]) and visited.size() <= int(_cfg("visitor_per_day")):
		paid = _reward(float(_cfg("visitor_minutes")), float(_cfg("visitor_min")))
		if game.visiting():
			game.visit_add_tip(paid)   # paid into the player's own dhaba on the way home
		else:
			game.add_reward(paid, "visit_tip")
	_event("visit_made", {"tip": paid, "n_today": visited.size()})
	game.request_save()
	if showing:
		keep["state"] = CARD_DONE if paid > 0.0 else CARD_ALREADY
		keep["tip"] = paid
		_card = keep


## A link that arrived before the UI could show it (launch from a link, or
## a debug run's --visit=CODE). Returned once.
func take_pending_link() -> String:
	var c: String = _pending_link
	_pending_link = ""
	return c


func set_pending_link(link: String) -> void:
	_pending_link = _code_of(link)


# ================================================================ the summary
## This dhaba as a summary: numbers and built-in ids only.
func build_summary() -> Dictionary:
	var st: Dictionary = {}
	var dishes: int = 0
	var low: int = -1
	for id: String in game.built_station_ids():
		var lv: int = int(game.station_level(id))
		var n: int = int(game.dishes_unlocked(id))
		st[id] = [lv, int(game.station_employees(id)), int(game.station_proc_level(id)), n]
		dishes += n
		low = lv if low < 0 else mini(low, lv)
	var gal: Array = []
	for i in range(int(game.galla_count())):
		gal.append(int(game.galla_level(i)))
	var wai: Array = []
	for i in range(int(game.waiter_count())):
		wai.append(int(game.waiter_level(i)))
	return {"v": SUMMARY_VERSION, "stage": int(game.stage()), "loc": str(game.location_id()),
			"reno": int(game.renovations()), "st": st, "gal": gal, "wai": wai,
			"tab": int(game.table_count()), "board": int(game.signboard_level()),
			"dishes": dishes, "low": maxi(0, low),
			"rate": snappedf(float(game.reward_rate_per_min()), 0.01)}


## A summary from the server, checked and clamped; {} when it cannot be
## shown by this game (a newer version, or not a summary at all). Nothing
## from the server is trusted: unknown counters and locations are dropped.
func clean_summary(raw: Dictionary) -> Dictionary:
	var v: Variant = raw.get("v", null)
	if not (v is float or v is int) or int(v) != SUMMARY_VERSION:
		return {}
	var loc: String = str(raw.get("loc", ""))
	if not (game.location_ids() as Array).has(loc):
		return {}
	var known: Array = game.station_ids()
	var st: Dictionary = {}
	var rs: Variant = raw.get("st", {})
	if rs is Dictionary:
		for k in (rs as Dictionary).keys():
			var a: Variant = (rs as Dictionary)[k]
			if not known.has(str(k)) or not (a is Array) or (a as Array).size() < 4:
				continue
			st[str(k)] = [clampi(_int(a[0]), 0, 100000), clampi(_int(a[1]), 0, 99),
					clampi(_int(a[2]), 0, 100000), clampi(_int(a[3]), 0, 99)]
	return {"v": SUMMARY_VERSION, "stage": clampi(_int(raw.get("stage", 0)), 0, 2), "loc": loc,
			"reno": clampi(_int(raw.get("reno", 0)), 0, 99), "st": st,
			"gal": _int_list(raw.get("gal", []), 8), "wai": _int_list(raw.get("wai", []), 16),
			"tab": clampi(_int(raw.get("tab", 0)), 0, 99), "board": clampi(_int(raw.get("board", 0)), 0, 99),
			"dishes": clampi(_int(raw.get("dishes", 0)), 0, 999), "low": clampi(_int(raw.get("low", 0)), 0, 100000),
			"rate": clampf(_num(raw.get("rate", 0.0)), 0.0, 1.0e15)}


func _push_summary(force: bool) -> void:
	# Never during a visit: Game holds the friend's dhaba, which must not be
	# uploaded under this player's code.
	if not enabled() or code == "" or game == null or game.visiting():
		return
	var now: int = _now()
	if not force and last_push > 0 and now - last_push < int(_cfg("push_s")) and now >= last_push:
		return
	_request("POST", "/v1/dhaba", {"code": code, "secret": secret, "summary": build_summary()},
			func(status: int, _data: Dictionary) -> void:
				if status == 200:
					last_push = _now()
					game.request_save())


# ================================================================ helpers
func set_transport(o: Object) -> void:
	_transport = o


## Debug / tests: the server address (also turns the feature on).
func debug_set_server(url: String) -> void:
	_server = url.strip_edges().trim_suffix("/")


## Debug / tests: pin the clock (unix seconds; -1 = the real clock).
func debug_now(unix: int) -> void:
	_pin = unix


## Debug (--friend-guests=N): N guests owed, as if N friends had visited.
func debug_add_guests(n: int) -> void:
	guests = clampi(guests + n, 0, int(_cfg("guests_max")))
	_gap_left = 0.0


func _request(method: String, path: String, body: Dictionary, cb: Callable) -> void:
	if _transport == null and game != null and ResourceLoader.exists(HTTP_PATH):
		var scr: Variant = load(HTTP_PATH)
		if scr is Script and (scr as Script).can_instantiate():
			var n: Variant = (scr as Script).new()
			if n is Node:
				(n as Node).name = "VisitsHttp"
				game.add_child(n)
				_transport = n
	if _transport == null or not _transport.has_method("request"):
		cb.call(0, {})
		return
	_transport.call("request", _server, method, path, body, cb)


func _reward(minutes: float, floor_v: float) -> float:
	var rate: float = float(game.reward_rate_per_min()) if game != null else 0.0
	if game != null and game.visiting():
		rate = float(game.visit_home_rate())   # the visitor's own takings, not the host's
	return maxf(floor_v, _nice(rate * minutes))


func _roll_day() -> void:
	var today: String = _date_key(_now())
	if day == today:
		return
	day = today
	tips_today = 0
	visited = []


func _event(name: String, params: Dictionary) -> void:
	var a: Node = game.get_node_or_null("/root/Analytics") if game != null and game.is_inside_tree() else null
	if a != null and a.has_method("event"):
		a.call("event", name, params)


func _cfg(key: String) -> Variant:
	var d: Variant = game.eco.get("visits", null) if game != null else null
	if d is Dictionary and (d as Dictionary).has(key):
		return (d as Dictionary)[key]
	return DEF[key]


func _now() -> int:
	if _pin >= 0:
		return _pin
	if game != null and game.has_method("now_unix"):
		return int(game.call("now_unix"))
	return int(Time.get_unix_time_from_system())


func _new_code() -> String:
	var s: String = ""
	var bytes: PackedByteArray = Crypto.new().generate_random_bytes(CODE_LEN)
	for b in bytes:
		s += CODE_CHARS[int(b) % CODE_CHARS.length()]
	return s


func _new_secret() -> String:
	return Crypto.new().generate_random_bytes(16).hex_encode()


## Two significant digits, as Game._nice (rewards read as round numbers).
static func _nice(v: float) -> float:
	if v <= 0.0:
		return 0.0
	var mag: float = pow(10.0, floorf(log(v) / log(10.0)) - 1.0)
	return roundf(v / mag) * mag


static func _is_code(s: String) -> bool:
	if s.length() != CODE_LEN:
		return false
	for i in range(s.length()):
		if CODE_CHARS.find(s[i]) < 0:
			return false
	return true


## The dhaba code inside a link ("https://…/d/<code>", "dhabarush://d/<code>"
## or a bare code); "" when there is none.
static func _code_of(link: String) -> String:
	var s: String = link.strip_edges()
	var q: int = s.find("?")
	if q >= 0:
		s = s.substr(0, q)
	s = s.trim_suffix("/")
	var c: String = s.get_slice("/", s.get_slice_count("/") - 1)
	return c if _is_code(c) else ""


static func _int(v: Variant) -> int:
	return int(v) if (v is float or v is int) else 0


static func _num(v: Variant) -> float:
	return float(v) if (v is float or v is int) else 0.0


static func _int_list(v: Variant, cap: int) -> Array:
	var out: Array = []
	if v is Array:
		for x in (v as Array):
			if out.size() >= cap:
				break
			out.append(clampi(_int(x), 0, 100000))
	return out


static func _date_key(unix: int) -> String:
	var bias: int = int(Time.get_time_zone_from_system().get("bias", 0)) * 60
	var d: Dictionary = Time.get_date_dict_from_unix_time(unix + bias)
	return "%04d-%02d-%02d" % [int(d["year"]), int(d["month"]), int(d["day"])]
