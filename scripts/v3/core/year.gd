extends RefCounted
## Module "year" (Stage 1 of docs/year-one/build-plan.md, 17 Dec 2026): the
## month frame of the 12-month year. Economy "year": {steep, months: [...]};
## each month is a dict (numbers from the Stage 0 paper test,
## docs/year-one/stage0-result.md and tools/sim/year1/tuned.json):
##   id, name ("APRIL"), festival (an economy "event" id, "" = none),
##   dial (x every post-tutorial cost, on top of difficulty.cost_mult),
##   band_from (each level above it costs x steep more), level_cap,
##   stations (the counters that may be built and count for "levels"),
##   grow (the highest growth stage: 1 shack, 2 dhaba), tables_max,
##   waiters_max, gallas_max, sign_max, watch_max (caps on what can be
##   bought; nothing already owned is ever taken away),
##   goals: [{kind, ...}] (below), hisaab (Rani's month-end line).
## Goal kinds: "event" (the month's festival track complete), "levels" n
## (every built counter of `stations` at Lv n), "pay" id minutes (a one-off
## payment of `minutes` of takings), "bonus" (Stage 2: the month's festival
## bonus decided, any choice; the month names it in "bonus"), "built" id,
## "tables" n, "waiters" n, "gallas" n, "sign" n, "grow" n, "watch" n;
## Stage 3 (17 Dec 2026): "renovated" (the Family Dhaba bought), "father" n
## (Simran's father's visit n played), "kept" (the month's story_stay worker
## kept: module "staff"); Stage 4 (22 Dec 2026): "partners" n (junior
## partners, module "staff"), "hotel" (the highway hotel open, module
## "hotel"), "rooms" n (hotel rooms).
## Stage 5 (23 Dec 2026): "moved" (the dhaba stands on the next highway).
## A goal with after_reset: true counts nothing until the month's reset
## happened (January: Lv 50 means the new dhaba's counters, not the old ones).
## ("built" names its counter in "station"; "id" is always the goal's own id.)
## Stage 3 month keys: renovate (true: the Family Dhaba may be bought this
## month; in a year game it is locked otherwise, as is the move to the next
## highway while the month is in the data), stars (recipe stars switch on, and
## stay on), story_stay (module "staff"), and reset "renovated" with dial_pre,
## band_pre, level_cap_pre: the prices and level cap until the Family Dhaba is
## bought (Stage 0: last month's prices carry on until the rebuild).
## Stage 5 month keys: move (true: the move to the next highway may be bought
## this month), reset "moved" (as "renovated": the "_pre" prices hold until the
## move), hotel_wait (the new highway's hotel opens in a later month), scene
## ("holi": once this month's goals are met FatherVisits plays the closing
## scene before Rani's hisaab). Past the data the year is over(): the year
## review ("MY JOURNEY") opens once and play goes on freely.
## Goals are checked only while the game is open (CHECK_S); all of them must
## hold at the same moment. Then the month is done: Rani's hisaab card
## (UiRoot) waits for "START <next month>" (close_month()). Past the last
## month in the data the year holds: no locks, no goals, the last month's
## prices (the rest of the year comes in later stages).
## Who gets the year: a game whose tutorial ends with this module present.
## An old save (tutorial done, no "year" block) never starts it (legacy).
## Off in debug runs with user args unless they hold --year (the QA
## baselines stay as they were): --year=on also starts it on an old save,
## --year-month=N starts at month N, --year=off switches it off.
## Game delegates year_* here and emits year_changed().
## No class_name: Game loads this by path. Saved under save["sys"]["year"]:
## {on, m, s, done, paid, sales0, earned0, guests, hist, scene, rev}.

const CHECK_S := 1.0
## A pay goal's price floor (reference money a minute), like daily_gift's.
const RATE_FLOOR := 30.0

var game: Node
var started: bool = false       # the year runs for this save
var legacy: bool = false        # an old save: the year never starts
var month: int = 0              # 1-based; 0 = not started
var month_s: float = 0.0        # foreground play seconds in this month
var done: bool = false          # every goal met: the hisaab waits
var paid: Dictionary = {}       # pay goal id -> amount paid
var sales0: int = 0             # Game.sales_total when the month began
var earned0: float = 0.0        # Game.lifetime_earned when the month began
var history: Array = []         # closed months: {m, id, name, play_s, earned, sales, guests}
var scene_seen: bool = false     # Stage 5: the closing scene (Holi) has played
var rev_seen: bool = false       # Stage 5: the year review was shown
var _args_allow: bool = true
var _args_force: bool = false
var _args_off: bool = false
var _args_month: int = 1
var _check_t: float = 0.0
var _quotes: Dictionary = {}    # pay goal id -> the price as last shown (paid as shown)


# ================================================================ module interface
func setup(g: Node) -> void:
	game = g
	var args: PackedStringArray = OS.get_cmdline_user_args()
	_args_allow = args.is_empty()
	for a: String in args:
		if a.begins_with("--year"):
			_args_allow = true
		if a == "--year=on":
			_args_force = true
		elif a == "--year=off":
			_args_off = true
		elif a.begins_with("--year-month="):
			_args_month = maxi(1, int(a.substr(13)))


func save_dict() -> Dictionary:
	if not started:
		return {}
	return {"on": true, "m": month, "s": snappedf(month_s, 0.1), "done": done, "paid": paid.duplicate(),
			"sales0": sales0, "earned0": earned0, "hist": history.duplicate(true),
			"scene": scene_seen, "rev": rev_seen}


func load_dict(d: Dictionary) -> void:
	_quotes = {}
	if d.is_empty():
		reset()
		# An old save: its tutorial ended before the year existed.
		legacy = game != null and game.is_tutorial_done()
		return
	started = bool(d.get("on", false))
	legacy = false
	month = maxi(1, int(d.get("m", 1)))
	month_s = maxf(0.0, float(d.get("s", 0.0)))
	done = bool(d.get("done", false))
	var pv: Variant = d.get("paid", {})
	paid = (pv as Dictionary).duplicate() if pv is Dictionary else {}
	sales0 = int(d.get("sales0", 0))
	earned0 = float(d.get("earned0", 0.0))
	var hv: Variant = d.get("hist", [])
	history = (hv as Array).duplicate(true) if hv is Array else []
	scene_seen = bool(d.get("scene", false))
	rev_seen = bool(d.get("rev", false))


func reset() -> void:
	started = false
	legacy = false
	month = 0
	month_s = 0.0
	done = false
	paid = {}
	sales0 = 0
	earned0 = 0.0
	history = []
	scene_seen = false
	rev_seen = false
	_quotes = {}


func tick(delta: float) -> void:
	if game == null:
		return
	if not started:
		_try_start()
		return
	if _visiting():
		return
	if bool(game.get("_foreground")) and not done:
		month_s += delta
	_check_t += delta
	if _check_t < CHECK_S:
		return
	_check_t = 0.0
	_check_goals()


# ================================================================ public (Game delegates here)
## The year runs (also past the last month in the data).
func active() -> bool:
	return started and not _args_off and month > 0


## The month (1-based; 0 while the year is off).
func month_now() -> int:
	return month if active() else 0


## The current month's data ({} when off or past the data).
func md() -> Dictionary:
	if not active():
		return {}
	var ms: Array = _months()
	if month < 1 or month > ms.size():
		return {}
	var v: Variant = ms[month - 1]
	return v if v is Dictionary else {}


## The month's data or, past the data, the last month's (prices only).
func _price_md() -> Dictionary:
	if not active():
		return {}
	var ms: Array = _months()
	if ms.is_empty():
		return {}
	var k: int = clampi(month, 1, ms.size())
	var v: Variant = ms[k - 1]
	return v if v is Dictionary else {}


## Stage 3: month key `key`, or its "<key>_pre" while the month waits for
## its reset (the Family Dhaba not bought yet).
func _pv(d: Dictionary, key: String, fallback: Variant) -> Variant:
	if _pre(d) and d.has(key + "_pre"):
		return d[key + "_pre"]
	return d.get(key, fallback)


func _pre(d: Dictionary) -> bool:
	match str(d.get("reset", "")):
		"renovated":
			return game != null and int(game.renovations()) < 1
		"moved":
			return not moved()
	return false


## Stage 5: the dhaba stands on a highway after the first.
func moved() -> bool:
	return game != null and str(game.location_id()) != str((game.location_ids() as Array)[0])


## Stage 5: the year runs and every month in the data is closed.
func over() -> bool:
	return active() and month > _months().size() and not _months().is_empty()


## x every post-tutorial cost this month (1.0 when off).
func cost_mult() -> float:
	return maxf(0.01, float(_pv(_price_md(), "dial", 1.0))) if active() else 1.0


## Extra Level Up factor for a counter at `lvl`: steep^(lvl - band_from)
## above the month's band start (1.0 when off).
func level_mult(lvl: int) -> float:
	var d: Dictionary = _price_md()
	if d.is_empty():
		return 1.0
	var over: int = lvl - int(_pv(d, "band", d.get("band_from", 0)))
	var steep: float = float(_ydef().get("steep", 1.0))
	if over <= 0 or steep == 1.0:
		return 1.0
	return pow(steep, float(over))


## The month's cap on `key` ("tables_max", "waiters_max", "gallas_max",
## "sign_max", "watch_max", "grow", "level_cap"), else `fallback`.
func cap(key: String, fallback: int) -> int:
	var d: Dictionary = md()
	if d.is_empty() or not d.has(key):
		return fallback
	return mini(fallback, int(_pv(d, key, d[key])))


## Stage 3: the Family Dhaba may be bought now (always when off or past the data).
func renovate_ok() -> bool:
	var d: Dictionary = md()
	return d.is_empty() or bool(d.get("renovate", false))


## Stage 3: the move to the next highway may be bought now (locked while the
## month is in the data; the move's month comes in Stage 5).
func move_ok() -> bool:
	return md().is_empty() or bool(md().get("move", false))


## Stage 3: the first month (name) after this one with `flag` true ("" = none).
func opens_flag(flag: String) -> String:
	var ms: Array = _months()
	for k in range(maxi(month, 1), ms.size()):
		var d: Variant = ms[k]
		if d is Dictionary and bool((d as Dictionary).get(flag, false)):
			return str((d as Dictionary).get("name", ""))
	return ""


## Stage 3: recipe stars run: some month so far (this one included) has
## stars: true. Past the data they stay on.
func stars_on() -> bool:
	return flag_on("stars")


## Stage 3 / 4: some month so far (this one included) has `flag` true
## ("stars", "izzat"); past the data it stays on.
func flag_on(flag: String) -> bool:
	if not active():
		return false
	var ms: Array = _months()
	for k in mini(month, ms.size()):
		if ms[k] is Dictionary and bool((ms[k] as Dictionary).get(flag, false)):
			return true
	return false


## Stage 4: the highway hotel may be opened and built on this month (some
## month so far allowed it; always past the data).
func hotel_ok() -> bool:
	if not active():
		return false
	var d: Dictionary = md()
	return d.is_empty() or (flag_on("hotel") and not (bool(d.get("hotel_wait", false)) and moved()))


## Stage 5: the first later month (name) a hotel can be opened in ("" = none).
func hotel_opens() -> String:
	var ms: Array = _months()
	for k in range(maxi(month, 1), ms.size()):
		var d: Variant = ms[k]
		if d is Dictionary and bool((d as Dictionary).get("hotel", false)) and not bool((d as Dictionary).get("hotel_wait", false)):
			return str((d as Dictionary).get("name", ""))
	return ""


# ---------------------------------------------------------------- Stage 5: the end of the year
## The closing scene waits: its month's goals are met (or the year is over)
## and it has not played.
func scene_due() -> bool:
	if not active() or scene_seen:
		return false
	if over():
		var ms: Array = _months()
		return ms.back() is Dictionary and str((ms.back() as Dictionary).get("scene", "")) != ""
	return done and str(md().get("scene", "")) != ""


func scene_done() -> void:
	if scene_seen:
		return
	scene_seen = true
	print("[year] closing scene played")
	_emit_changed()
	game.request_save()


## The year review waits: the books of the last month are closed, the scene
## played, the card not shown yet.
func review_due() -> bool:
	return over() and not rev_seen and not scene_due()


func review_seen() -> void:
	if rev_seen:
		return
	rev_seen = true
	Analytics.event("year_review", {"play_min": snappedf(float(review()["play_s"]) / 60.0, 0.1)})
	_emit_changed()
	game.request_save()


## The year review's numbers: {months [{name, play_s, earned, guests}], play_s,
## earned, sales, guests, partners, stars}. A month this save never played
## (a debug start in the middle) is left out.
func review() -> Dictionary:
	var rows: Array = []
	var out: Dictionary = {"play_s": 0.0, "earned": 0.0, "sales": 0, "guests": 0}
	for h in history:
		if not (h is Dictionary):
			continue
		var r: Dictionary = h
		rows.append({"name": str(r.get("name", "")), "play_s": float(r.get("play_s", 0.0)),
				"earned": float(r.get("earned", 0.0)), "guests": int(r.get("guests", 0))})
		out["play_s"] = float(out["play_s"]) + float(r.get("play_s", 0.0))
		out["earned"] = float(out["earned"]) + float(r.get("earned", 0.0))
		out["sales"] = int(out["sales"]) + int(r.get("sales", 0))
		out["guests"] = int(out["guests"]) + int(r.get("guests", 0))
	out["months"] = rows
	out["partners"] = int(game.staff_partners()) if game.has_method("staff_partners") else 0
	out["stars"] = int(game.stars_total()) if game.has_method("stars_total") else 0
	return out


## Counter `id` may be built this month.
func station_ok(id: String) -> bool:
	var d: Dictionary = md()
	if d.is_empty():
		return true
	var sv: Variant = d.get("stations", null)
	return not (sv is Array) or (sv as Array).has(id)


## The first month (name) whose stations hold `id` after this one ("" = none).
func opens_in(id: String) -> String:
	var ms: Array = _months()
	for k in range(maxi(month, 1), ms.size()):
		var d: Variant = ms[k]
		if d is Dictionary and (d as Dictionary).get("stations", []) is Array \
				and ((d as Dictionary)["stations"] as Array).has(id):
			return str((d as Dictionary).get("name", ""))
	return ""


## The first later month (name) whose `key` cap reaches `need` ("" = none;
## a month without the key has no cap on it).
func opens_cap(key: String, need: int) -> String:
	var ms: Array = _months()
	for k in range(maxi(month, 1), ms.size()):
		var d: Variant = ms[k]
		if d is Dictionary and (not (d as Dictionary).has(key) or int((d as Dictionary)[key]) >= need):
			return str((d as Dictionary).get("name", ""))
	return ""


## The name of the month after this one ("" past the data).
func next_name() -> String:
	var ms: Array = _months()
	if month >= 1 and month < ms.size() and ms[month] is Dictionary:
		return str((ms[month] as Dictionary).get("name", ""))
	return ""


## The festival event id while the month has one ("" = none).
func festival() -> String:
	return str(md().get("festival", ""))


## The festival runs: the month has one and its start_s of play has passed.
func festival_open() -> bool:
	var f: String = festival()
	if f == "" or game == null or not game.is_tutorial_done():
		return false
	return month_s >= float(_event_def(f).get("start_s", 0.0))


## {on, month, months, id, name, festival, festival_title, goals: [goal
## states], met, total, done, play_s, next, past_data}. goal state: {id, kind,
## text, done, have, need, cost (pay goals), can_pay}.
func state() -> Dictionary:
	if not active():
		return {"on": false}
	var d: Dictionary = md()
	var goals: Array = []
	var met: int = 0
	var gv: Variant = d.get("goals", [])
	if gv is Array:
		for k in (gv as Array).size():
			var g: Variant = (gv as Array)[k]
			if g is Dictionary:
				var st: Dictionary = _goal_state(g as Dictionary, k)
				goals.append(st)
				if bool(st["done"]):
					met += 1
	var f: String = str(d.get("festival", ""))
	return {"on": true, "month": month, "months": _months().size(), "id": str(d.get("id", "")),
			"name": str(d.get("name", "")), "festival": f, "festival_title": str(_event_def(f).get("title", "")),
			"goals": goals, "met": met, "total": goals.size(), "done": done, "play_s": month_s,
			"next": next_name(), "past_data": d.is_empty(), "over": over()}


## Pays pay goal `id` at the price shown; false when not affordable or done.
func pay(id: String) -> bool:
	var g: Dictionary = _goal_by_id(id)
	if g.is_empty() or str(g.get("kind", "")) != "pay" or paid.has(id) or done:
		return false
	var cost: float = float(_quotes.get(id, -1.0))
	if cost <= 0.0:
		cost = _pay_cost(g)
	if not game.spend(cost, "pay:" + id):
		return false
	paid[id] = cost
	_quotes.erase(id)
	Analytics.event("year_pay", {"month": month, "id": id, "amount": cost})
	print("[year] paid %s: %.2f" % [id, cost])
	_emit_changed()
	_check_goals()
	game.request_save()
	return true


## The month's numbers for the hisaab card: {month, id, name, next, play_s,
## earned, sales, guests, line, goals}.
func hisaab() -> Dictionary:
	var d: Dictionary = md()
	var ev: Dictionary = game.event_state() if game.has_method("event_state") else {}
	return {"month": month, "id": str(d.get("id", "")), "name": str(d.get("name", "")), "next": next_name(),
			"play_s": month_s, "earned": maxf(0.0, float(game.get("lifetime_earned")) - earned0),
			"sales": maxi(0, int(game.get("sales_total")) - sales0), "guests": int(ev.get("served", 0)),
			"line": str(d.get("hisaab", "")), "goals": int(state().get("total", 0))}


## Closes a done month: the record goes to the history and the next month
## opens. Returns the closed month's record ({} when not done).
func close_month() -> Dictionary:
	if not active() or not done:
		return {}
	var rec: Dictionary = hisaab()
	rec.erase("line")
	history.append(rec)
	# Stage 4: Izzat for the month's books (module "izzat", once it is open).
	if game.has_method("system") and game.call("system", "izzat") != null:
		(game.call("system", "izzat") as Object).call("on_month_closed")
	Analytics.event("year_month_end", {"month": month, "play_min": snappedf(month_s / 60.0, 0.1),
			"sales": int(rec["sales"]), "guests": int(rec["guests"])})
	print("[year] month %d (%s) closed after %.1f min" % [month, str(rec["name"]), month_s / 60.0])
	_open_month(month + 1)
	game.save_game()
	return rec


## Debug / tests: start the year now at month m (also on an old save).
func debug_start(m: int) -> void:
	_args_off = false
	started = true
	legacy = false
	history = []
	scene_seen = false
	rev_seen = false
	_open_month(maxi(1, m))
	game.request_save()


## Debug / tests: every goal of the month counts as met at the next check.
func debug_finish() -> void:
	if not active():
		return
	done = true
	print("[year] month %d done (debug)" % month)
	_emit_changed()
	game.request_save()


# ================================================================ month
func _try_start() -> void:
	if legacy or not _allowed() or not game.is_tutorial_done() or _visiting():
		return
	started = true
	_open_month(_args_month)
	game.request_save()


func _open_month(m: int) -> void:
	month = m
	month_s = 0.0
	done = false
	paid = {}
	_quotes = {}
	sales0 = int(game.get("sales_total"))
	earned0 = float(game.get("lifetime_earned"))
	var d: Dictionary = md()
	if d.is_empty():
		print("[year] month %d: past the data (no goals, no locks)" % m)
	else:
		print("[year] month %d (%s) open: %d goals, festival %s, dial %.3f" % [m, str(d.get("name", "")),
				(d.get("goals", []) as Array).size() if d.get("goals", []) is Array else 0,
				str(d.get("festival", "")), cost_mult()])
		Analytics.event("year_month_start", {"month": m, "id": str(d.get("id", ""))})
	_emit_changed()
	# Prices and caps moved: every cost getter reads them, the UI re-reads.
	if game.has_signal("rate_changed") and game.has_method("rate_per_min"):
		game.emit_signal("rate_changed", game.call("rate_per_min"))


func _check_goals() -> void:
	if done or md().is_empty():
		return
	var st: Dictionary = state()
	var total: int = int(st.get("total", 0))
	if total <= 0 or int(st.get("met", 0)) < total:
		return
	done = true
	print("[year] month %d (%s) goals met at %.1f min" % [month, str(st.get("name", "")), month_s / 60.0])
	Analytics.event("year_goals_met", {"month": month, "play_min": snappedf(month_s / 60.0, 0.1)})
	_emit_changed()
	game.request_save()


# ================================================================ goals
func _goal_id(g: Dictionary, k: int) -> String:
	return str(g.get("id", "%s_%d" % [str(g.get("kind", "")), k]))


func _goal_by_id(id: String) -> Dictionary:
	var gv: Variant = md().get("goals", [])
	if gv is Array:
		for k in (gv as Array).size():
			var g: Variant = (gv as Array)[k]
			if g is Dictionary and _goal_id(g as Dictionary, k) == id:
				return g
	return {}


func _goal_state(g: Dictionary, k: int) -> Dictionary:
	var kind: String = str(g.get("kind", ""))
	var n: int = int(g.get("n", 0))
	var have: int = 0
	var need: int = maxi(1, n)
	var text: String = ""
	var out: Dictionary = {"id": _goal_id(g, k), "kind": kind}
	match kind:
		"event":
			var ev: Dictionary = game.event_state() if game.has_method("event_state") else {}
			var steps: Array = ev.get("steps", []) if ev.get("steps", []) is Array else []
			need = int((steps.back() as Dictionary).get("goal", 1)) if not steps.is_empty() else 1
			var mine: bool = str(ev.get("id", "")) == festival()
			have = int(ev.get("served", 0)) if mine else 0
			text = str(_event_def(festival()).get("goal_text", "Serve {n} festival guests"))
		"levels":
			have = 1000000
			var sv: Variant = md().get("stations", [])
			for sid in (sv if sv is Array else game.station_ids()):
				if game.is_built(str(sid)):
					have = mini(have, int(game.station_level(str(sid))))
			if have == 1000000:
				have = 0
			text = str(g.get("text", "Every counter to Lv {n}"))
		"pay":
			have = 1 if paid.has(out["id"]) else 0
			need = 1
			text = str(g.get("text", "Pay the staff a bonus"))
			var cost: float = float(paid.get(out["id"], -1.0))
			if cost < 0.0:
				cost = _pay_cost(g)
				_quotes[out["id"]] = cost
			out["cost"] = cost
			out["can_pay"] = have == 0 and not done and game.can_afford(cost)
		"bonus":
			# Stage 2: the month's festival bonus decided (any choice, owner 17 Dec).
			have = 1 if (game.has_method("staff_bonus_decided") and bool(game.staff_bonus_decided())) else 0
			need = 1
			text = str(g.get("text", "Decide the festival bonus"))
		"built":
			var bid: String = str(g.get("station", ""))
			have = 1 if game.is_built(bid) else 0
			need = 1
			text = str(g.get("text", "Build the {name}"))
			out["name"] = str(game.station_def(bid).get("name", bid)).to_upper()
		"tables":
			have = int(game.table_count())
			text = "{n} tables"
		"waiters":
			have = int(game.waiter_count())
			text = "{n} waiters"
		"gallas":
			have = int(game.galla_count())
			text = "{n} cashiers"
		"sign":
			have = int(game.signboard_level())
			text = "Signboard Lv {n}"
		"grow":
			have = int(game.stage())
			text = "Build the dhaba" if n >= 2 else "Build the shack"
		"watch":
			var ws: Dictionary = game.watch_state() if game.has_method("watch_state") else {}
			have = int(ws.get("level", 0))
			text = "CHOWKIDAR Lv {n}"
		"renovated":
			have = 1 if int(game.renovations()) > 0 else 0
			need = 1
			text = str(g.get("text", "Build the Family Dhaba"))
		"father":
			have = 1 if int(game.story_visits()) >= maxi(1, n) else 0
			need = 1
			text = str(g.get("text", "Papa-ji's visit"))
		"kept":
			have = 1 if (game.has_method("staff_kept") and bool(game.staff_kept())) else 0
			need = 1
			text = str(g.get("text", "Keep your worker"))
		"partners":
			have = int(game.staff_partners()) if game.has_method("staff_partners") else 0
			text = str(g.get("text", "{n} junior partners"))
		"hotel":
			have = 1 if (game.has_method("hotel_open") and bool(game.hotel_open())) else 0
			need = 1
			text = str(g.get("text", "Open the highway hotel"))
		"moved":
			have = 1 if moved() else 0
			need = 1
			text = str(g.get("text", "Open the dhaba on NH 48"))
		"rooms":
			have = int(game.hotel_rooms()) if game.has_method("hotel_rooms") else 0
			text = str(g.get("text", "{n} hotel rooms"))
		_:
			text = kind
	# Stage 5: nothing of the old dhaba counts toward the new one's goals.
	if bool(g.get("after_reset", false)) and _pre(md()):
		have = 0
	out["have"] = mini(have, need)
	out["need"] = need
	out["done"] = have >= need
	out["text"] = text
	out["n"] = n if kind != "event" else need
	return out


## nice(minutes x the takings a minute, at least RATE_FLOOR a minute).
func _pay_cost(g: Dictionary) -> float:
	var rate: float = maxf(float(game.reward_rate_per_min()), RATE_FLOOR)
	return _nice(rate * float(g.get("minutes", 3.0)))


# ================================================================ helpers
func _allowed() -> bool:
	if _args_off:
		return false
	if not OS.is_debug_build():
		return true
	return _args_allow or _args_force


func _visiting() -> bool:
	return game.has_method("visiting") and bool(game.call("visiting"))


func _emit_changed() -> void:
	if game != null and game.has_signal("year_changed"):
		game.emit_signal("year_changed")


func _ydef() -> Dictionary:
	var e: Variant = game.get("eco") if game != null else null
	if e is Dictionary:
		var y: Variant = (e as Dictionary).get("year", null)
		if y is Dictionary:
			return y
	return {}


func _months() -> Array:
	var v: Variant = _ydef().get("months", null)
	return v if v is Array else []


func _event_def(id: String) -> Dictionary:
	if id == "" or game == null:
		return {}
	var e: Variant = game.get("eco")
	if e is Dictionary:
		var ev: Variant = (e as Dictionary).get("event", null)
		if ev is Dictionary and (ev as Dictionary).get(id) is Dictionary:
			return (ev as Dictionary)[id]
	return {}


## = Game._nice: rounds to 2 significant figures (1234 -> 1200).
static func _nice(v: float) -> float:
	if v <= 0.0:
		return 0.0
	var mag: float = pow(10.0, floorf(log(v) / log(10.0)) - 1.0)
	return roundf(v / mag) * mag
