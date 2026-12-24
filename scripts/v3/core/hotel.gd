extends RefCounted
## Module "hotel" (Year one, Stage 4, 22 Dec 2026; owner: "simple 3D rooms"):
## the highway hotel, a small storey of rooms behind the rooftop sign. Runs
## only in a year game, after the Family Dhaba, from the first month whose
## data holds hotel: true (November; module "year" hotel_ok()). Numbers in
## economy year.hotel (the Stage 0 paper test, tools/sim/year1/tuned.json):
##  - OPEN: cost x the price multiplier (Game.fame_mult()) x year.promo_cost
##    .hotel; it comes with rooms_start rooms at level 1.
##  - a room: room_costs[n - rooms_start] for room n + 1; a room's level L ->
##    L + 1: level_cost_base x level_cost_growth^(L - 1); both x the price
##    multiplier x the month's dial. Rooms up to the month's rooms_max (and
##    year.hotel.rooms_max), levels up to level_max. A room's look (the 3D
##    model) changes at each of `looks` (levels 1, 3, 5).
##  - a night: guests = guests_per_tpm x Game.travellers_per_min(), filling
##    the best rooms first (a part guest pays part of the next room); a room
##    at level L pays rate_base x rate_growth^(L - 1) x the price multiplier.
##    A night is one day cycle (daynight cycle_s, 600 s); the pay lands at
##    dawn (Game.day_phase wraps past 0) as a reward ("hotel"), and
##    Game.hotel_paid(amount, guests) fires for the toast. per_min() goes into
##    the HUD rate and the away pay (Game.rate_per_min / real_income_per_min),
##    never into the reward rate.
## Stage 5 (23 Dec 2026; owner: "build a new one"): the move to the next highway
## leaves the hotel with the old dhaba (its pay is part of the branch, module
## "branch") and the new highway gets its own to open from the month without
## hotel_wait. year.hotel.at.<location id> may replace any number above for
## that highway.
## No class_name: Game loads this by path. Saved under save["sys"]["hotel"]:
## {open, rooms [levels], paid}.

const DEF := {"cost": 3000.0, "rooms_start": 1, "rooms_max": 4, "room_costs": [13000.0, 20000.0, 32000.0],
		"level_cost_base": 2000.0, "level_cost_growth": 1.6, "level_max": 5, "rate_base": 600.0,
		"rate_growth": 1.5, "guests_per_tpm": 0.35, "looks": [1, 3, 5]}
const CHECK_S := 0.5

var game: Node
var opened: bool = false
var rooms: Array = []          # one level per room
var paid: float = 0.0          # everything the hotel has paid so far
var _last_phase: float = -1.0
var _t: float = 0.0


# ================================================================ module interface
func setup(g: Node) -> void:
	game = g


func save_dict() -> Dictionary:
	if not opened:
		return {}
	return {"open": true, "rooms": rooms.duplicate(), "paid": snappedf(paid, 0.01)}


func load_dict(d: Dictionary) -> void:
	opened = bool(d.get("open", false))
	rooms = []
	var rv: Variant = d.get("rooms", [])
	if rv is Array:
		for v in rv:
			rooms.append(clampi(int(v), 1, int(_cfg("level_max"))))
	if opened and rooms.is_empty():
		for _i in int(_cfg("rooms_start")):
			rooms.append(1)
	paid = float(d.get("paid", 0.0))
	_last_phase = -1.0


func reset() -> void:
	opened = false
	rooms = []
	paid = 0.0
	_last_phase = -1.0


## Stage 5: the old hotel stays behind with the old dhaba.
func on_promoted(kind: String) -> void:
	if kind == "move" and _year():
		if opened:
			print("[hotel] the old hotel stays with the old dhaba (%d rooms)" % rooms.size())
		reset()


func tick(delta: float) -> void:
	_t += delta
	if _t < CHECK_S:
		return
	_t = 0.0
	if not opened or game == null or not _year():
		return
	if game.has_method("visiting") and bool(game.call("visiting")):
		return
	var ph: float = float(game.get("day_phase"))
	if _last_phase >= 0.0 and ph < _last_phase - 0.5:
		_pay_night()
	_last_phase = ph


# ================================================================ public (Game delegates here)
## The hotel can be seen and bought this month (open or not).
func available() -> bool:
	return game != null and game.has_method("year_on") and bool(game.call("year_on")) \
			and int(game.renovations()) > 0 and bool(game.call("year_hotel_ok"))


func is_open() -> bool:
	return opened


func room_count() -> int:
	return rooms.size() if opened else 0


func open_cost() -> float:
	return _nice(float(_cfg("cost")) * _mult() * float(game.call("year_promo_cost", "hotel")))


## Opens the hotel; false when not available, already open or not affordable.
func open_hotel() -> bool:
	if opened or not available():
		return false
	var c: float = open_cost()
	if not game.spend(c, "hotel"):
		return false
	opened = true
	rooms = []
	for _i in int(_cfg("rooms_start")):
		rooms.append(1)
	_last_phase = float(game.get("day_phase"))
	print("[hotel] opened: %.2f, %d room(s)" % [c, rooms.size()])
	Analytics.event("hotel_open", {"cost": c, "month": int(game.year_month())})
	_changed()
	return true


## Rooms allowed now (the month's rooms_max, at most year.hotel.rooms_max).
func rooms_max() -> int:
	return int(game.call("year_cap", "rooms_max", int(_cfg("rooms_max"))))


func room_cost() -> float:
	var k: int = rooms.size() - int(_cfg("rooms_start"))
	var costs: Array = _cfg("room_costs") if _cfg("room_costs") is Array else [0.0]
	var c: float = float(costs[clampi(k, 0, costs.size() - 1)]) * pow(1.5, maxf(0.0, float(k - costs.size() + 1)))
	return _nice(c * _mult() * _dial())


func buy_room() -> bool:
	if not opened or rooms.size() >= rooms_max():
		return false
	var c: float = room_cost()
	if not game.spend(c, "hotel_room"):
		return false
	rooms.append(1)
	print("[hotel] room %d bought: %.2f" % [rooms.size(), c])
	Analytics.event("hotel_room", {"rooms": rooms.size(), "cost": c})
	_changed()
	return true


func level_cost(i: int) -> float:
	if i < 0 or i >= rooms.size():
		return 0.0
	var lv: int = int(rooms[i])
	return _nice(float(_cfg("level_cost_base")) * pow(float(_cfg("level_cost_growth")), float(lv - 1)) * _mult() * _dial())


func level_maxed(i: int) -> bool:
	return i < 0 or i >= rooms.size() or int(rooms[i]) >= int(_cfg("level_max"))


func buy_level(i: int) -> bool:
	if not opened or level_maxed(i):
		return false
	var c: float = level_cost(i)
	if not game.spend(c, "hotel_level"):
		return false
	rooms[i] = int(rooms[i]) + 1
	print("[hotel] room %d to level %d: %.2f" % [i + 1, int(rooms[i]), c])
	_changed()
	return true


## The look (1..3) of a room at level `lv`.
func look_of(lv: int) -> int:
	var lk: Array = _cfg("looks") if _cfg("looks") is Array else [1, 3, 5]
	var out: int = 1
	for k in lk.size():
		if lv >= int(lk[k]):
			out = k + 1
	return out


func room_rate(lv: int) -> float:
	return float(_cfg("rate_base")) * pow(float(_cfg("rate_growth")), float(lv - 1)) * _mult()


## Tonight's guests (a fraction counts as a part guest).
func guests() -> float:
	return float(_cfg("guests_per_tpm")) * float(game.travellers_per_min())


## What tonight's guests will pay (best rooms first).
func night_income() -> float:
	if not opened or rooms.is_empty():
		return 0.0
	var rates: Array = []
	for lv in rooms:
		rates.append(room_rate(int(lv)))
	rates.sort()
	rates.reverse()
	var g: float = guests()
	var full: int = mini(rates.size(), int(floor(g)))
	var inc: float = 0.0
	for k in full:
		inc += float(rates[k])
	if full < rates.size():
		inc += float(rates[full]) * (g - float(full))
	return inc


## The hotel's pay a minute (a night is one day cycle).
func per_min() -> float:
	return night_income() * 60.0 / _night_s() if opened and _year() else 0.0


## {available, open, cost, rooms [{level, look, maxed, cost}], rooms_max,
## room_cost, guests, night_income, per_min, paid, night_s}.
func state() -> Dictionary:
	var rs: Array = []
	for i in rooms.size():
		rs.append({"level": int(rooms[i]), "look": look_of(int(rooms[i])), "maxed": level_maxed(i), "cost": level_cost(i),
				"rate": room_rate(int(rooms[i]))})
	return {"available": available(), "open": opened, "cost": open_cost(), "rooms": rs, "rooms_max": rooms_max(),
			"room_cost": room_cost() if opened and rooms.size() < rooms_max() else 0.0, "guests": guests(),
			"night_income": night_income(), "per_min": per_min(), "paid": paid, "night_s": _night_s(),
			"level_max": int(_cfg("level_max"))}


## Debug / tests: dawn now (the night's pay lands).
func debug_dawn() -> float:
	return _pay_night()


# ================================================================ inside
func _pay_night() -> float:
	var amt: float = night_income()
	if amt <= 0.0:
		return 0.0
	var g: float = minf(guests(), float(rooms.size()))
	paid += amt
	game.add_reward(amt, "hotel")
	print("[hotel] dawn: %.1f guests paid %.2f" % [g, amt])
	if game.has_signal("hotel_paid"):
		game.emit_signal("hotel_paid", amt, g)
	game.request_save()
	return amt


func _year() -> bool:
	return game.has_method("year_on") and bool(game.call("year_on"))


func _changed() -> void:
	if game.has_signal("hotel_changed"):
		game.emit_signal("hotel_changed")
	if game.has_signal("rate_changed") and game.has_method("rate_per_min"):
		game.emit_signal("rate_changed", game.call("rate_per_min"))
	game.save_game()


func _mult() -> float:
	return maxf(0.01, float(game.fame_mult()))


func _dial() -> float:
	return maxf(0.01, float(game.call("year_dial")))


func _night_s() -> float:
	var cfg: Variant = game.call("daynight_cfg") if game.has_method("daynight_cfg") else {}
	return maxf(60.0, float((cfg as Dictionary).get("cycle_s", 600.0)) if cfg is Dictionary else 600.0)


func _cfg(key: String) -> Variant:
	var e: Variant = game.get("eco") if game != null else null
	if e is Dictionary:
		var y: Variant = (e as Dictionary).get("year", null)
		if y is Dictionary and (y as Dictionary).get("hotel") is Dictionary:
			var h: Dictionary = (y as Dictionary)["hotel"]
			var at: Variant = h.get("at", null)
			if at is Dictionary and game.has_method("location_id"):
				var here: Variant = (at as Dictionary).get(str(game.call("location_id")), null)
				if here is Dictionary and (here as Dictionary).has(key):
					return (here as Dictionary)[key]
			if h.has(key):
				return h[key]
	return DEF[key]


## = Game._nice: rounds to 2 significant figures (1234 -> 1200).
static func _nice(v: float) -> float:
	if v <= 0.0:
		return 0.0
	var mag: float = pow(10.0, floorf(log(v) / log(10.0)) - 1.0)
	return roundf(v / mag) * mag
