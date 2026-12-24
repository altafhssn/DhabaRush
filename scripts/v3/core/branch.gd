extends RefCounted
## Module "branch" (Year one, Stage 5, 23 Dec 2026): the old dhaba on the
## first highway after the move to NH 48. Pinky stays behind and runs it as a
## branch (plan decision 4: an income line with its own galla and a card, not
## a second dhaba to walk around). Runs only in a year game. Economy
## year.branch: {share, send_s, manager, staff}.
##  - before_move() (Game._apply_move(), while the old dhaba still stands)
##    remembers what it took a minute: its takings and its hotel's pay.
##  - From then on the branch earns `share` of that a minute (x the VIP
##    multiplier, like every sale). The money lands in the branch's own galla
##    and Pinky sends it over every send_s seconds of play as a reward
##    ("branch"). per_min() also goes into the HUD rate and the away pay
##    (Game.rate_per_min / real_income_per_min), never into the reward rate.
##  - It never grows: the player's work is on NH 48 now.
##  - staff {counter: [names]}: who cooks at a counter on NH 48 now that the
##    manager stayed (Game.station_staff_name()); her worker record moves out
##    of the counter's list (module "staff").
## No class_name: Game loads this by path. Saved under save["sys"]["branch"]:
## {on, take, hotel, m, galla, paid}.

const DEF := {"share": 0.25, "send_s": 30.0, "manager": "Pinky", "staff": {"chai": ["Sonu", "Rinku", "Meenu"]}}

var game: Node
var on: bool = false
var take: float = 0.0          # the old dhaba's takings a minute at the move (without VIP)
var hotel: float = 0.0         # its hotel's pay a minute at the move
var since_m: int = 0           # the year month of the move
var galla: float = 0.0         # waiting in the branch's galla
var paid: float = 0.0          # everything sent so far
var _t: float = 0.0


# ================================================================ module interface
func setup(g: Node) -> void:
	game = g


func save_dict() -> Dictionary:
	if not on:
		return {}
	return {"on": true, "take": take, "hotel": hotel, "m": since_m, "galla": snappedf(galla, 0.01),
			"paid": snappedf(paid, 0.01)}


func load_dict(d: Dictionary) -> void:
	on = bool(d.get("on", false))
	take = maxf(0.0, float(d.get("take", 0.0)))
	hotel = maxf(0.0, float(d.get("hotel", 0.0)))
	since_m = int(d.get("m", 0))
	galla = maxf(0.0, float(d.get("galla", 0.0)))
	paid = maxf(0.0, float(d.get("paid", 0.0)))
	_t = 0.0


func reset() -> void:
	on = false
	take = 0.0
	hotel = 0.0
	since_m = 0
	galla = 0.0
	paid = 0.0
	_t = 0.0


func tick(delta: float) -> void:
	if not is_on() or not bool(game.get("_foreground")):
		return
	if game.has_method("visiting") and bool(game.call("visiting")):
		return
	galla += per_min() * delta / 60.0
	_t += delta
	if _t >= maxf(1.0, float(_cfg("send_s"))):
		_t = 0.0
		_send()


# ================================================================ public (Game delegates here)
func is_on() -> bool:
	return on and _year()


## The move to the next highway is about to reset the dhaba: what it takes a
## minute now is what the branch pays a share of.
func before_move() -> void:
	if on or not _year():
		return
	var h: float = float(game.call("hotel_per_min"))
	take = maxf(0.0, float(game.call("real_income_per_min")) - h) / _vip()
	hotel = maxf(0.0, h)
	since_m = int(game.call("year_month"))
	galla = 0.0
	paid = 0.0
	_t = 0.0
	on = true
	print("[branch] open: the old dhaba took %.2f a minute and its hotel %.2f; the branch pays %.2f" % [take, hotel, per_min()])
	Analytics.event("branch_open", {"month": since_m, "per_min": per_min()})


## The branch's pay a minute.
func per_min() -> float:
	return float(_cfg("share")) * (take + hotel) * _vip() if is_on() else 0.0


func manager() -> String:
	return str(_cfg("manager"))


## The cook of slot `n` at counter `id` while the manager runs the branch
## ("" = the usual list).
func cook_name(id: String, n: int) -> String:
	if not is_on() or _home():
		return ""
	var sv: Variant = _cfg("staff")
	var names: Variant = (sv as Dictionary).get(id, []) if sv is Dictionary else []
	if not (names is Array) or (names as Array).is_empty():
		return ""
	return str((names as Array)[clampi(n, 0, (names as Array).size() - 1)])


## {on, manager, share, per_min, galla, paid, since (month number)}.
func state() -> Dictionary:
	return {"on": is_on(), "manager": manager(), "share": float(_cfg("share")), "per_min": per_min(), "galla": galla,
			"paid": paid, "since": since_m}


## Debug / tests: Pinky sends the galla now.
func debug_send() -> float:
	return _send()


# ================================================================ inside
func _send() -> float:
	var amt: float = galla
	if amt <= 0.0:
		return 0.0
	galla = 0.0
	paid += amt
	game.add_reward(amt, "branch")
	if game.has_signal("branch_changed"):
		game.emit_signal("branch_changed")
	return amt


func _home() -> bool:
	return str(game.call("location_id")) == str((game.call("location_ids") as Array)[0])


func _year() -> bool:
	return game != null and game.has_method("year_on") and bool(game.call("year_on"))


func _vip() -> float:
	if not bool(game.get("vip")):
		return 1.0
	var e: Variant = game.get("eco")
	var inc: Variant = (e as Dictionary).get("income", {}) if e is Dictionary else {}
	return maxf(1.0, float((inc as Dictionary).get("vip_mult", 2.0))) if inc is Dictionary else 2.0


func _cfg(key: String) -> Variant:
	var e: Variant = game.get("eco") if game != null else null
	if e is Dictionary:
		var y: Variant = (e as Dictionary).get("year", null)
		if y is Dictionary and (y as Dictionary).get("branch") is Dictionary and ((y as Dictionary)["branch"] as Dictionary).has(key):
			return ((y as Dictionary)["branch"] as Dictionary)[key]
	return DEF[key]
