extends Node3D
## Year one, Stage 4 (22 Dec 2026): the highway hotel's rooms in the world.
## On the rear terrace behind the rooftop signboard (content-10h X6.1): room i
## stands at (ROOM_XS[i], ROOM_Y, ROOM_Z), its model `hotel_room_<look>`
## (tools/blender/v3_hotel.py: 1 charpai on the roof, 2 cot under a tin roof,
## 3 a room with a door). Only in the family layout on the first highway.
## Follows Game.hotel_changed (re-checked every POLL_S s: the hotel's month
## opens by the year); a room that is new or changes look pops in. While the
## hotel can be seen (available or open) a tap on the terrace strip opens the
## hotel card (tap id "hotel", UiRoot). Missing models (not built yet): no
## rooms, the tap still works. No class_name (Sim loads it by path): setup(sim).

const ROOM_XS := [2.0, 4.0, 6.0, 8.0]
## The model for each look (1 to 3), written out so the web packer finds them.
const LOOK_MODELS := ["hotel_room_1", "hotel_room_2", "hotel_room_3"]
const ROOM_Y := 2.82
const ROOM_Z := -2.6
const TAP_CENTRE := Vector3(5.0, 2.82, -2.6)
const TAP_SIZE := Vector3(8.2, 2.4, 1.6)
const POLL_S := 1.0
const POP := 0.35

var _rooms: Array = []         # Node3D or null per room place
var _looks: Array = []         # look shown per room place (0 = none)
var _tap: Area3D = null
var _poll: float = 0.0


func setup(_sim: Node) -> void:
	name = "HotelRooms"
	for _i in ROOM_XS.size():
		_rooms.append(null)
		_looks.append(0)
	if Game.has_signal("hotel_changed"):
		Game.hotel_changed.connect(_refresh)
	_refresh()


func _process(delta: float) -> void:
	_poll -= delta
	if _poll <= 0.0:
		_poll = POLL_S
		_refresh()


func _refresh() -> void:
	var st: Dictionary = Game.hotel_state() if Game.has_method("hotel_state") else {}
	var show: bool = bool(st.get("available", false)) or bool(st.get("open", false))
	_set_tap(show)
	var rv: Variant = st.get("rooms", [])
	var rooms: Array = rv if (rv is Array and bool(st.get("open", false))) else []
	for i in ROOM_XS.size():
		var want: int = int((rooms[i] as Dictionary).get("look", 1)) if i < rooms.size() else 0
		if want == int(_looks[i]):
			continue
		var first: bool = int(_looks[i]) == 0 and want > 0
		_looks[i] = want
		if _rooms[i] != null:
			remove_child(_rooms[i] as Node)   # frees the name RoomN at once
			(_rooms[i] as Node).queue_free()
			_rooms[i] = null
		var id: String = str(LOOK_MODELS[want - 1]) if want >= 1 and want <= LOOK_MODELS.size() else ""
		if id == "" or not CharacterRig.model_exists(id):
			continue
		var m: Node3D = Models.make(id)
		m.name = "Room%d" % (i + 1)
		m.position = Vector3(float(ROOM_XS[i]), ROOM_Y, ROOM_Z)
		add_child(m)
		_rooms[i] = m
		m.scale = Vector3(1.0, 0.01, 1.0)
		var tw := m.create_tween()
		tw.tween_property(m, "scale", Vector3.ONE, POP).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
		if OS.is_debug_build():
			print("[world] hotel room %d look %d%s" % [i + 1, want, " (new)" if first else ""])


func _set_tap(on: bool) -> void:
	if on and _tap == null:
		_tap = StationNode.make_tap_area(TAP_SIZE, "hotel")
		_tap.position = TAP_CENTRE
		add_child(_tap)
	elif not on and _tap != null:
		_tap.queue_free()
		_tap = null
