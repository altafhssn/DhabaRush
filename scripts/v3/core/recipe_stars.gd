extends RefCounted
## Module "stars" (Year one, Stage 3, 17 Dec 2026; owner: "simple stars"):
## recipe stars, the 3 Nov content plan's X3.1-X3.5 without Izzat and without
## the set bonus. They run only in a year game, from the first month whose
## data holds stars: true (September), and stay on (Game.year_stars_on()).
## Every dish on the menu has a track: serves counted from the moment stars
## switched on (a snapshot of Game.dish_counts, "base", so the months before
## do not land as a lump of stars on the first day), plus the salaam's gift
## serves ("bonus"). A star at each of economy year.stars.tiers serves x the
## counter's factor (station_mult) x the dish's menu slot factor (slot_mult),
## rounded. Each star adds pct (1 %) to that dish's price (Game.dish_price and
## Game.price_mean read dish_mult()). Tracks are kept per full dish id. The
## move to another highway (Stage 5, on_promoted("move")) hands each dish's
## serves and stars to the dish in the same slot of the new menu (X3.1); a
## slot that is locked again keeps its stars for when it is back.
## A new star: Game.star_earned(dish id, stars) and rate_changed (prices
## moved); the HUD shows a toast. Checked every CHECK_S s.
## The salaam's star (gift()): the next star of the least-starred dish on the
## menu, filled with bonus serves.
## No class_name: Game loads this by path. Saved under save["sys"]["stars"]:
## {on, base {dish: count}, bonus {dish: serves}, seen {dish: stars}}.

const CHECK_S := 1.0
const DEF := {"tiers": [40, 100, 200, 400, 650, 950, 1300, 1700, 2200, 2800],
		"station_mult": {"chai": 1.0, "lassi": 1.15, "tandoor": 0.9, "kadai": 1.05},
		"slot_mult": [0.85, 1.0, 1.15, 1.35], "pct": 0.01, "salaam_day": 4}

var game: Node
var on: bool = false            # stars switched on for this save (the snapshot is taken)
var base: Dictionary = {}       # dish id -> Game.dish_counts when stars switched on
var bonus: Dictionary = {}      # dish id -> extra serves (the salaam's stars)
var seen: Dictionary = {}       # dish id -> stars already announced
var _t: float = 0.0


# ================================================================ module interface
func setup(g: Node) -> void:
	game = g


func save_dict() -> Dictionary:
	if not on:
		return {}
	return {"on": true, "base": base.duplicate(), "bonus": bonus.duplicate(), "seen": seen.duplicate()}


func load_dict(d: Dictionary) -> void:
	on = bool(d.get("on", false))
	base = _ints(d.get("base", {}))
	bonus = _ints(d.get("bonus", {}))
	seen = _ints(d.get("seen", {}))
	_t = 0.0


func reset() -> void:
	on = false
	base = {}
	bonus = {}
	seen = {}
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
	_check_new()


## Stage 5: the move to the next highway changes every menu. The dish in slot k
## of a counter takes over the serves and stars of the old menu's slot k.
func on_promoted(kind: String) -> void:
	if kind != "move" or not on or game == null:
		return
	var done: Array = game.get("_locations_done")
	if done.is_empty():
		return
	var dc: Variant = game.get("dish_counts")
	var nb: Dictionary = {}
	var nx: Dictionary = {}
	var ns: Dictionary = {}
	var kept: int = 0
	for sid in game.station_ids():
		var id: String = str(sid)
		var old: Array = game.call("location_dish_ids", str(done.back()), id)
		var cur: Array = game.dish_ids(id)
		for k in mini(old.size(), cur.size()):
			var a: String = str(old[k])
			var b: String = str(cur[k])
			nb[b] = int((dc as Dictionary).get(b, 0)) if dc is Dictionary else 0
			var n: int = _serves(a)
			if n > 0:
				nx[b] = n
			if int(seen.get(a, 0)) > 0:
				ns[b] = int(seen[a])
				kept += int(seen[a])
	base = nb
	bonus = nx
	seen = ns
	print("[stars] the move keeps %d stars by menu place" % kept)


# ================================================================ public (Game delegates here)
## A dish's stars (0 while off). Read from the once-a-second count (seen):
## prices read this on every sale and every rate sample.
func stars_of(dish: String) -> int:
	if not on or not _live():
		return 0
	return int(seen.get(dish, 0))


## A dish's stars counted from its serves now.
func _count(dish: String) -> int:
	var n: int = _serves(dish)
	var out: int = 0
	for t in _tiers(dish):
		if n >= int(t):
			out += 1
	return out


## x the dish's price for its stars.
func dish_mult(dish: String) -> float:
	var n: int = stars_of(dish)
	return 1.0 + float(_cfg("pct")) * float(n) if n > 0 else 1.0


## Some unlocked dish of counter `id` has a star.
func any(id: String) -> bool:
	if not on or seen.is_empty() or not _live():
		return false
	for k in int(game.dishes_unlocked(id)):
		if int(seen.get(str(game.dish_at(id, k)), 0)) > 0:
			return true
	return false


## {stars, max, have (serves so far), next_at (serves for the next star; 0 at
## the last), on}.
func dish_state(dish: String) -> Dictionary:
	var ts: Array = _tiers(dish)
	var n: int = _count(dish) if on and _live() else 0
	return {"on": _live() and on, "stars": n, "max": ts.size(), "have": _serves(dish) if on else 0,
			"next_at": int(ts[n]) if n < ts.size() else 0}


## Every star earned so far.
func total() -> int:
	if not _live() or not on:
		return 0
	var out: int = 0
	# (every dish of the menus: after a move the locked places keep theirs)
	for sid in game.station_ids():
		for d in game.dish_ids(str(sid)):
			out += stars_of(str(d))
	return out


## The salaam's star: bonus serves fill the next star of the least-starred
## dish on the menu (unlocked, on a built counter). Returns that dish's name
## ("" = none: stars off, or every dish has every star).
func gift() -> String:
	if not _live() or not on:
		return ""
	var best: String = ""
	var best_n: int = 1000
	for sid in game.station_ids():
		var id: String = str(sid)
		if not game.is_built(id):
			continue
		for k in int(game.dishes_unlocked(id)):
			var dish: String = str(game.dish_at(id, k))
			var n: int = _count(dish)
			if n < _tiers(dish).size() and n < best_n:
				best_n = n
				best = dish
	if best == "":
		return ""
	var need: int = int(_tiers(best)[best_n]) - _serves(best)
	bonus[best] = int(bonus.get(best, 0)) + maxi(0, need)
	print("[stars] salaam star: %s (+%d serves)" % [best, need])
	_check_new()
	game.request_save()
	return str(game.dish_name(best.get_slice(".", 0), best))


# ================================================================ inside
func _live() -> bool:
	return game != null and game.has_method("year_stars_on") and bool(game.call("year_stars_on"))


func _switch_on() -> void:
	on = true
	base = {}
	var dc: Variant = game.get("dish_counts")
	if dc is Dictionary:
		for k in (dc as Dictionary).keys():
			base[str(k)] = int((dc as Dictionary)[k])
	bonus = {}
	seen = {}
	print("[stars] recipe stars on (%d dishes counted from now)" % base.size())
	Analytics.event("stars_on", {"month": int(game.year_month())})
	game.request_save()


func _check_new() -> void:
	var moved: bool = false
	for d in _dishes():
		var dish: String = str(d)
		var n: int = _count(dish)
		if n > int(seen.get(dish, 0)):
			seen[dish] = n
			moved = true
			print("[stars] %s star %d" % [dish, n])
			Analytics.event("recipe_star", {"dish": dish, "stars": n})
			if game.has_signal("star_earned"):
				game.emit_signal("star_earned", dish, n)
	if moved:
		if game.has_signal("rate_changed") and game.has_method("rate_per_min"):
			game.emit_signal("rate_changed", game.call("rate_per_min"))
		game.request_save()


## Every dish with a track: the current menus' unlocked dishes.
func _dishes() -> Array:
	var out: Array = []
	for sid in game.station_ids():
		var id: String = str(sid)
		for k in int(game.dishes_unlocked(id)):
			var dish: String = str(game.dish_at(id, k))
			if dish != "" and not out.has(dish):
				out.append(dish)
	return out


func _serves(dish: String) -> int:
	var dc: Variant = game.get("dish_counts")
	var have: int = int((dc as Dictionary).get(dish, 0)) if dc is Dictionary else 0
	return maxi(0, have - int(base.get(dish, 0))) + int(bonus.get(dish, 0))


## The dish's tiers: year.stars.tiers x its counter's factor x its slot's factor.
func _tiers(dish: String) -> Array:
	var sid: String = dish.get_slice(".", 0)
	var sm: Variant = _cfg("station_mult")
	var f: float = float((sm as Dictionary).get(sid, 1.0)) if sm is Dictionary else 1.0
	var slots: Variant = _cfg("slot_mult")
	var k: int = int(game.dish_index(sid, dish))
	if slots is Array and k >= 0 and k < (slots as Array).size():
		f *= float((slots as Array)[k])
	var out: Array = []
	var tv: Variant = _cfg("tiers")
	for t in (tv if tv is Array else DEF["tiers"]):
		out.append(maxi(1, int(round(float(t) * f))))
	return out


func _cfg(key: String) -> Variant:
	var e: Variant = game.get("eco") if game != null else null
	if e is Dictionary:
		var y: Variant = (e as Dictionary).get("year", null)
		if y is Dictionary and (y as Dictionary).get("stars") is Dictionary and ((y as Dictionary)["stars"] as Dictionary).has(key):
			return ((y as Dictionary)["stars"] as Dictionary)[key]
	return DEF[key]


static func _ints(v: Variant) -> Dictionary:
	var out: Dictionary = {}
	if v is Dictionary:
		for k in (v as Dictionary).keys():
			out[str(k)] = int((v as Dictionary)[k])
	return out
