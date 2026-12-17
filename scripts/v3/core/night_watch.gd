extends RefCounted
## Module "watch" (8 Dec 2026, owner): the CHOWKIDAR, a night watchman
## bought in BUILD. Each level raises the time the dhaba keeps earning while
## the player is away (economy "offline": level 0 = cap_hours, level n =
## watch_hours[n - 1], cost watch_costs[n - 1] x the difficulty dial).
## Kept for good: a renovation or a move never resets it; only a wiped save
## does. Opens with the end of the tutorial. Empty lists in the economy
## switch it off (max_level 0: the BUILD row hides).
## Game delegates offline_cap_s / watch_state / buy_watch here and emits
## watch_changed(level).
## No class_name: Game loads this by path. Saved under save["sys"]["watch"]:
## {level}.

var game: Node
var level: int = 0


# ================================================================ module interface
func setup(g: Node) -> void:
	game = g


func save_dict() -> Dictionary:
	return {"level": level} if level > 0 else {}


func load_dict(d: Dictionary) -> void:
	level = clampi(int(d.get("level", 0)), 0, max_level())


func reset() -> void:
	level = 0


# ================================================================ public (Game delegates here)
## Levels on sale (the shorter of the two economy lists).
func max_level() -> int:
	var n: int = mini(_list("watch_hours").size(), _list("watch_costs").size())
	# Year one, Stage 2 (owner 17 Dec, Stage 0 numbers): a year game's
	# CHOWKIDAR stops after economy year.watch_levels (2: 3 h, 4 h); the
	# junior partners add the rest.
	if game != null and game.has_method("year_on") and bool(game.call("year_on")):
		var e: Variant = game.get("eco")
		if e is Dictionary and (e as Dictionary).get("year") is Dictionary:
			n = mini(n, int(((e as Dictionary)["year"] as Dictionary).get("watch_levels", n)))
	return n


func maxed() -> bool:
	return level >= max_level()


func unlocked() -> bool:
	return game != null and game.is_tutorial_done() and not _visiting() and opens() == ""


## Year one (17 Dec): the month that sells the next level while this month
## does not (watch_max), else "".
func opens() -> String:
	if game == null or maxed() or not game.has_method("year_cap"):
		return ""
	if int(game.year_cap("watch_max", 99)) > level:
		return ""
	var m: String = str(game.year_opens("watch_max", level + 1))
	return m if m != "" else "LATER"


## Hours the dhaba earns while away at `lv` (-1 = the current level).
func cap_hours(lv: int = -1) -> float:
	var n: int = clampi(level if lv < 0 else lv, 0, max_level())
	var base: float = float(_odef().get("cap_hours", 2.0))
	if n <= 0:
		return base
	return maxf(base, float(_list("watch_hours")[n - 1]))


func cap_s() -> float:
	return cap_hours() * 3600.0


## The next level's price (0 when maxed).
func cost() -> float:
	if maxed():
		return 0.0
	# (Stage 0: the year's month dial leaves the CHOWKIDAR alone)
	var mult: float = 1.0
	if game != null:
		mult = float(game.difficulty_base_mult()) if game.has_method("difficulty_base_mult") else float(game.difficulty_cost_mult())
	return snappedf(float(_list("watch_costs")[level]) * mult, 0.01)


## {level, max, hours, next_hours, cost, unlocked, maxed, opens}.
func state() -> Dictionary:
	return {"level": level, "max": max_level(), "hours": cap_hours(), "next_hours": cap_hours(level + 1),
			"cost": cost(), "unlocked": unlocked(), "maxed": maxed(), "opens": opens()}


func buy() -> bool:
	if game == null or not unlocked() or maxed():
		return false
	var c: float = cost()
	if not game.spend(c, "watch"):
		return false
	level += 1
	Analytics.event("upgrade_bought", {"id": "watch", "kind": "watch", "level": level, "value": cap_hours(), "cost": c})
	print("[watch] level %d: away limit %.1f h (cost %.2f)" % [level, cap_hours(), c])
	if game.has_signal("watch_changed"):
		game.emit_signal("watch_changed", level)
	game.save_game()
	return true


## Debug / tests: the level outright (clamped), no cost.
func debug_set(n: int) -> void:
	level = clampi(n, 0, max_level())
	if game != null and game.has_signal("watch_changed"):
		game.emit_signal("watch_changed", level)


# ================================================================ helpers
## A friend's dhaba is on screen (visit mode): nothing is sold there.
func _visiting() -> bool:
	return game != null and game.has_method("visiting") and bool(game.call("visiting"))


func _odef() -> Dictionary:
	var e: Variant = game.get("eco") if game != null else null
	if e is Dictionary:
		var o: Variant = (e as Dictionary).get("offline", null)
		if o is Dictionary:
			return o
	return {}


func _list(key: String) -> Array:
	var v: Variant = _odef().get(key, null)
	return v if v is Array else []
