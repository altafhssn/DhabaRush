extends RefCounted
## Module "izzat" (Year one, Stage 4, 22 Dec 2026; owner: "small perks"):
## Izzat stars, "respect on the highway" (content-10h X2.1, cut down). They
## run only in a year game, from the first month whose data holds izzat: true
## (December), and stay on. Earned (economy year.izzat):
##  - each festival step claimed: step_izzat[k] (1 / 2 / 3), through
##    Game.event_step_claimed -> on_event_step(k);
##  - each month's books closed: month_izzat (3), through on_month_closed();
##  - each recipe star: star_izzat (1), counted from the stars module's total.
## On the day Izzat opens, every month already closed and every star already
## earned is paid once (the back pay), so there is something to spend at once.
## Never sold, never lost. Spent on three perks, 3 levels each (costs[L]):
##  cooks   x (1 + cook_pct x L) on the counters' cooking speed,
##  waiters x (1 + waiter_pct x L) on the waiters' speed,
##  prices  x (1 + price_pct x L) on every price (through Game.income_mult()).
## No class_name: Game loads this by path. Saved under save["sys"]["izzat"]:
## {on, pts, spent, perks {id: level}, stars_paid}.

const PERKS := ["cooks", "waiters", "prices"]
const DEF := {"step_izzat": [1, 2, 3], "month_izzat": 3, "star_izzat": 1, "costs": [10, 20, 40],
		"cook_pct": 0.04, "waiter_pct": 0.04, "price_pct": 0.03}
const CHECK_S := 1.0

var game: Node
var on: bool = false
var pts: int = 0                 # Izzat to spend
var earned: int = 0              # Izzat ever earned
var perks: Dictionary = {}       # perk id -> level
var stars_paid: int = 0          # recipe stars already paid for
var _t: float = 0.0


# ================================================================ module interface
func setup(g: Node) -> void:
	game = g


func save_dict() -> Dictionary:
	if not on:
		return {}
	return {"on": true, "pts": pts, "earned": earned, "perks": perks.duplicate(), "stars_paid": stars_paid}


func load_dict(d: Dictionary) -> void:
	on = bool(d.get("on", false))
	pts = maxi(0, int(d.get("pts", 0)))
	earned = maxi(pts, int(d.get("earned", pts)))
	perks = {}
	var pv: Variant = d.get("perks", {})
	if pv is Dictionary:
		for k in (pv as Dictionary).keys():
			if PERKS.has(str(k)):
				perks[str(k)] = clampi(int((pv as Dictionary)[k]), 0, _costs().size())
	stars_paid = maxi(0, int(d.get("stars_paid", 0)))
	_t = 0.0


func reset() -> void:
	on = false
	pts = 0
	earned = 0
	perks = {}
	stars_paid = 0
	_t = 0.0


func tick(delta: float) -> void:
	_t += delta
	if _t < CHECK_S:
		return
	_t = 0.0
	if game == null or not _live():
		return
	if not on:
		_switch_on()
		return
	var st: int = _stars()
	if st > stars_paid:
		_earn((st - stars_paid) * int(_cfg("star_izzat")), "star")
		stars_paid = st


# ================================================================ public (Game delegates here)
func is_on() -> bool:
	return on and _live()


## A festival step k (0-based) was claimed.
func on_event_step(k: int) -> void:
	if not is_on():
		return
	var arr: Array = _cfg("step_izzat") if _cfg("step_izzat") is Array else [1, 2, 3]
	_earn(int(arr[clampi(k, 0, arr.size() - 1)]), "festival")


## A month's books were closed.
func on_month_closed() -> void:
	if is_on():
		_earn(int(_cfg("month_izzat")), "month")


func level(id: String) -> int:
	return int(perks.get(id, 0)) if is_on() else 0


## The perk's next level's cost (0 = maxed).
func cost(id: String) -> int:
	var c: Array = _costs()
	var lv: int = int(perks.get(id, 0))
	return int(c[lv]) if lv < c.size() else 0


func buy(id: String) -> bool:
	if not is_on() or not PERKS.has(id):
		return false
	var c: int = cost(id)
	if c <= 0 or pts < c:
		return false
	pts -= c
	perks[id] = int(perks.get(id, 0)) + 1
	print("[izzat] %s to level %d (%d Izzat, %d left)" % [id, int(perks[id]), c, pts])
	Analytics.event("izzat_perk", {"perk": id, "level": int(perks[id]), "cost": c})
	_changed()
	if game.has_signal("rate_changed") and game.has_method("rate_per_min"):
		game.emit_signal("rate_changed", game.call("rate_per_min"))
	return true


## x on a cook's speed (cooks), a waiter's speed (waiters) or prices (prices).
func mult(id: String) -> float:
	var lv: int = level(id)
	if lv <= 0:
		return 1.0
	var pct: float = float(_cfg({"cooks": "cook_pct", "waiters": "waiter_pct", "prices": "price_pct"}.get(id, "price_pct")))
	return 1.0 + pct * float(lv)


## {on, pts, earned, perks [{id, level, max, cost, can, pct}]}.
func state() -> Dictionary:
	var ps: Array = []
	for id: String in PERKS:
		var pct: float = float(_cfg({"cooks": "cook_pct", "waiters": "waiter_pct", "prices": "price_pct"}[id]))
		ps.append({"id": id, "level": level(id), "max": _costs().size(), "cost": cost(id),
				"can": is_on() and cost(id) > 0 and pts >= cost(id), "pct": pct})
	return {"on": is_on(), "pts": pts, "earned": earned, "perks": ps}


## Debug / tests.
func debug_add(n: int) -> void:
	_earn(n, "debug")


# ================================================================ inside
func _live() -> bool:
	return game != null and game.has_method("year_flag_on") and bool(game.call("year_flag_on", "izzat"))


func _switch_on() -> void:
	on = true
	var ys: Object = game.call("system", "year")
	var closed: int = (ys.get("history") as Array).size() if ys != null and ys.get("history") is Array else 0
	stars_paid = _stars()
	var back: int = closed * int(_cfg("month_izzat")) + stars_paid * int(_cfg("star_izzat"))
	print("[izzat] Izzat opens: back pay %d (%d months, %d stars)" % [back, closed, stars_paid])
	Analytics.event("izzat_on", {"back": back})
	_earn(back, "back")


func _earn(n: int, why: String) -> void:
	if n <= 0:
		return
	pts += n
	earned += n
	if OS.is_debug_build():
		print("[izzat] +%d (%s) = %d" % [n, why, pts])
	_changed()


func _stars() -> int:
	return int(game.call("stars_total")) if game.has_method("stars_total") else 0


func _costs() -> Array:
	var c: Variant = _cfg("costs")
	return c if c is Array else DEF["costs"]


func _changed() -> void:
	if game.has_signal("izzat_changed"):
		game.emit_signal("izzat_changed")
	game.request_save()


func _cfg(key: String) -> Variant:
	var e: Variant = game.get("eco") if game != null else null
	if e is Dictionary:
		var y: Variant = (e as Dictionary).get("year", null)
		if y is Dictionary and (y as Dictionary).get("izzat") is Dictionary and ((y as Dictionary)["izzat"] as Dictionary).has(key):
			return ((y as Dictionary)["izzat"] as Dictionary)[key]
	return DEF[key]
