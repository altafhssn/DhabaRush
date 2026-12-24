extends Node3D
## Year one, Stage 5 (23 Dec 2026; owner: "two small new pieces"): what a
## festival adds to the yard besides the bulbs and the marigold gate. Follows
## Game.event_look() (re-checked every POLL_S s):
##  - "lohri": the bonfire (model LOHRI_MODEL, tools/blender/v3_lohri.py) on the
##    footpath in front of the yard wall; its three flames (nodes flame_1..3)
##    are lit (unshaded) and flicker. A missing model: nothing shows.
##  - "holi": puffs of colour go up in the yard every PUFF_EVERY s.
## burst(at) (also FatherVisits' Holi scene): one puff, a handful of small
## coloured balls that swell, drift up and shrink away (no transparency).
## No rng of the Sim is used. No class_name (Sim loads it by path): setup(sim).

const LOHRI_MODEL := "deco_lohri"
const LOHRI_SPOT := Vector3(8.7, 0.0, 9.8)
const LOHRI_SCALE := 0.85
## Villagers on the near sidewalk line (z 10.12) would walk through the fire:
## while it burns Traffic gives them these points as it does the door line's,
## so they stop short of it and turn back (Traffic._door_line_points).
const LOHRI_BLOCK_X := [-0.5, 0.0, 0.5]
const FLAMES := ["flame_1", "flame_2", "flame_3"]
const FLAME_COLS := [Color("ff8a24"), Color("ffb627"), Color("fff07a")]
const POLL_S := 1.0
const POP := 0.4
const PUFF_EVERY := Vector2(1.1, 2.6)
## Where Holi's puffs go up (clear floor and the gate, Layout3 yard).
const PUFF_SPOTS := [Vector3(5.2, 0.0, 6.4), Vector3(3.8, 0.0, 9.6), Vector3(6.2, 0.0, 8.2), Vector3(3.9, 0.0, 4.6),
		Vector3(9.4, 0.0, 8.4), Vector3(12.6, 0.0, 6.6), Vector3(2.9, 0.0, 9.9)]
const HOLI_COLS := [Color("ff3d8b"), Color("2fa8ff"), Color("3ddc5a"), Color("ffd21f"), Color("a24bff"), Color("ff8a1f")]
const PUFF_BALLS := 7
const PUFF_S := 1.15

var look: String = ""
var fire: Node3D = null
var puffs: int = 0              # puffs so far (tests)
var _flames: Array = []
var _poll: float = 0.0
var _puff_in: float = 1.0
var _clock: float = 0.0
var _rng := RandomNumberGenerator.new()
var _mats: Dictionary = {}
var _ball: SphereMesh = null


func setup(_sim: Node) -> void:
	name = "FestivalDeco"
	_rng.seed = 5
	_refresh()


func _process(delta: float) -> void:
	_poll -= delta
	if _poll <= 0.0:
		_poll = POLL_S
		_refresh()
	_clock += delta
	if fire != null:
		for k in _flames.size():
			var f: Node3D = _flames[k]
			var t: float = _clock * (5.2 + 1.7 * float(k)) + float(k) * 2.1
			var s: float = 1.0 + 0.09 * sin(t) + 0.06 * sin(t * 1.73 + 0.8)
			f.scale = Vector3(2.0 - s, s, 2.0 - s) if k == 0 else Vector3(1.0, s, 1.0)
	if look == "holi":
		_puff_in -= delta
		if _puff_in <= 0.0:
			_puff_in = _rng.randf_range(PUFF_EVERY.x, PUFF_EVERY.y)
			burst(PUFF_SPOTS[_rng.randi_range(0, PUFF_SPOTS.size() - 1)])


func _refresh() -> void:
	var lk: String = str(Game.event_look().get("look", ""))
	if lk == look:
		return
	look = lk
	if look == "lohri":
		_light_fire()
	elif fire != null:
		remove_child(fire)
		fire.queue_free()
		fire = null
		_flames = []


func _light_fire() -> void:
	if fire != null or not CharacterRig.model_exists(LOHRI_MODEL):
		return
	fire = Models.make(LOHRI_MODEL)
	fire.name = "Lohri"
	fire.position = LOHRI_SPOT
	add_child(fire)
	_flames = []
	for k in FLAMES.size():
		var n: Node = fire.find_child(str(FLAMES[k]), true, false)
		if n is MeshInstance3D:
			(n as MeshInstance3D).material_override = _mat(FLAME_COLS[k])
			(n as MeshInstance3D).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			_flames.append(n)
	fire.scale = Vector3(LOHRI_SCALE, 0.01, LOHRI_SCALE)
	var tw := fire.create_tween()
	tw.tween_property(fire, "scale", Vector3.ONE * LOHRI_SCALE, POP).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	if OS.is_debug_build():
		print("[world] lohri bonfire lit (%d flames)" % _flames.size())


## Points on the sidewalk nobody may walk through (none without the fire).
func walk_block() -> PackedVector3Array:
	var out := PackedVector3Array()
	if fire != null:
		for dx in LOHRI_BLOCK_X:
			out.append(LOHRI_SPOT + Vector3(float(dx), 0.0, 0.0))
	return out


## One puff of colour going up from `at` (the ground under it); `up` = the
## height it starts at, `size` = its scale.
func burst(at: Vector3, up: float = 0.75, size: float = 1.0) -> void:
	puffs += 1
	if _ball == null:
		_ball = SphereMesh.new()
		_ball.radius = 0.5
		_ball.height = 1.0
		_ball.radial_segments = 8
		_ball.rings = 4
	var c0: int = _rng.randi_range(0, HOLI_COLS.size() - 1)
	for k in PUFF_BALLS:
		var m := MeshInstance3D.new()
		m.mesh = _ball
		# (two colours a puff)
		m.material_override = _mat(HOLI_COLS[(c0 + (1 if k % 3 == 0 else 0)) % HOLI_COLS.size()])
		m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(m)
		var a: float = TAU * float(k) / float(PUFF_BALLS) + _rng.randf_range(-0.3, 0.3)
		var r: float = _rng.randf_range(0.22, 0.6) * size
		var from: Vector3 = at + Vector3(cos(a) * 0.08, up, sin(a) * 0.08)
		var to: Vector3 = at + Vector3(cos(a) * r, up + _rng.randf_range(0.35, 1.05) * size, sin(a) * r)
		m.position = from
		m.scale = Vector3.ONE * 0.03
		var d: float = _rng.randf_range(0.26, 0.46) * size
		var secs: float = PUFF_S * _rng.randf_range(0.8, 1.15)
		var tw := m.create_tween()
		tw.set_parallel(true)
		tw.tween_property(m, "position", to, secs).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
		tw.tween_property(m, "scale", Vector3.ONE * d, secs * 0.3).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
		tw.tween_property(m, "scale", Vector3.ONE * 0.01, secs * 0.62).set_delay(secs * 0.38).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN)
		tw.chain().tween_callback(m.queue_free)


func _mat(c: Color) -> StandardMaterial3D:
	if _mats.has(c):
		return _mats[c]
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_mats[c] = m
	return m
