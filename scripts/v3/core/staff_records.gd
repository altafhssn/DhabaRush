extends RefCounted
## Module "staff" (Stage 1 of docs/year-one/build-plan.md, 17 Dec 2026): a
## personal record for every worker, ready for Stage 2's careers (loyalty,
## hikes, leave, partner). Nothing reads or shows it yet.
## Workers are keyed by their place: "cook:<station>:<n>", "waiter:<i>",
## "galla:<i>" (the game names staff by place, and a name can repeat). Every
## SYNC_S s the roster is compared with Game: a new place gets a record
## {name, role, station, joined_month (Game.year_month(), 0 = before or
## without the year), joined_day (local day number), on}; a place that is
## gone (a renovation or a move resets the staff) keeps its record with
## on = false, and a hire into it again turns it back on. Stage 2 adds the
## career fields beside these.
## Saved under save["sys"]["staff"]: {"w": {key: record}}.
## No class_name: Game loads this by path.

const SYNC_S := 2.0

var game: Node
var workers: Dictionary = {}     # key -> record
var _t: float = 0.0


func setup(g: Node) -> void:
	game = g


func save_dict() -> Dictionary:
	if workers.is_empty():
		return {}
	return {"w": workers.duplicate(true)}


func load_dict(d: Dictionary) -> void:
	var wv: Variant = d.get("w", {})
	workers = (wv as Dictionary).duplicate(true) if wv is Dictionary else {}
	_t = SYNC_S   # sync at the first tick


func reset() -> void:
	workers = {}
	_t = SYNC_S


func tick(delta: float) -> void:
	_t += delta
	if _t < SYNC_S:
		return
	_t = 0.0
	sync()


## Records every worker on the floor now; returns how many were new.
func sync() -> int:
	if game == null or not game.is_tutorial_done():
		return 0
	if game.has_method("visiting") and bool(game.call("visiting")):
		return 0
	var here: Dictionary = {}
	for sid in game.station_ids():
		var id: String = str(sid)
		if not game.is_built(id):
			continue
		for n in int(game.station_employees(id)):
			here["cook:%s:%d" % [id, n]] = {"name": str(game.station_staff_name(id, n)), "role": "cook", "station": id}
	for i in int(game.waiter_count()):
		here["waiter:%d" % i] = {"name": str(game.waiter_staff_name(i)), "role": "waiter", "station": ""}
	for i in int(game.galla_count()):
		here["galla:%d" % i] = {"name": str(game.galla_staff_name(i)), "role": "cashier", "station": ""}
	var added: int = 0
	for key in here.keys():
		var h: Dictionary = here[key]
		if workers.has(key) and workers[key] is Dictionary:
			var r: Dictionary = workers[key]
			r["on"] = true
			r["name"] = h["name"]
			continue
		workers[key] = {"name": h["name"], "role": h["role"], "station": h["station"],
				"joined_month": int(game.year_month()) if game.has_method("year_month") else 0,
				"joined_day": _today(), "on": true}
		added += 1
	for key in workers.keys():
		if not here.has(key) and workers[key] is Dictionary:
			(workers[key] as Dictionary)["on"] = false
	if added > 0:
		if OS.is_debug_build():
			print("[staff] %d new worker record(s), %d in all" % [added, workers.size()])
		game.request_save()
	return added


## {key: record} (a copy; Stage 2 and the tests read it).
func records() -> Dictionary:
	return workers.duplicate(true)


func _today() -> int:
	var now: int = int(game.call("now_unix")) if game.has_method("now_unix") else int(Time.get_unix_time_from_system())
	var local: int = now + int(Time.get_time_zone_from_system().get("bias", 0)) * 60
	return int(floor(float(local) / 86400.0))
