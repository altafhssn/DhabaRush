extends Control
## Year one, Stage 2 (17 Dec 2026): the TEAM card. UiRoot creates it on the
## popup layer and opens it with open_team() as popup "team" (50 % dim; the
## X or an outside tap closes it). (No class_name: UiRoot preloads it.)
##  - Header (maroon): "TEAM" and the X.
##  - The moment, when one waits (Game.staff_moment(); or the month's
##    festival bonus, open_bonus()): the worker's name, role and hearts, the
##    text, and one to three answers (a price under a paid one; an answer
##    that cannot be taken now is greyed). Answering calls
##    Game.staff_answer(kind, option); the moment goes and the list stays.
##  - The team: one line per worker on the floor (Game.staff_team()): name,
##    role, five hearts, "ON LEAVE" / "PARTNER".
## Signals: close_pressed (X), answered(kind, option).

signal close_pressed
signal answered(kind: String, option: String)

const DESIGN := Vector2(600, 980)
const HEAD_H := 92.0
const PAD := 26.0
const MOMENT_H := 330.0
const LINE_H := 54.0
const HEART_PINK := Color(0.93, 0.3, 0.45)
const ROLE_TEXT := {"cook": "COOK", "waiter": "WAITER", "cashier": "CASHIER"}

var close_button: UiButton
var mode: String = "team"        # "team" | "bonus"
var option_buttons: Array = []   # UiButton per answer shown

var _body: Control
var _moment: Panel
var _m_title: Label
var _m_role: Label
var _m_hearts: Control
var _m_text: Label
var _m_opts: Control
var _list_title: Label
var _list: Control
var _empty: Label
var _kind: String = ""
var _sig: String = ""


func _init() -> void:
	visible = false
	mouse_filter = Control.MOUSE_FILTER_IGNORE


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_build()
	get_viewport().size_changed.connect(_layout)
	UiKit.gconnect("staff_changed", _on_changed)
	UiKit.gconnect("cash_changed", _on_changed)
	_layout()


## m: "team" (the waiting moment, if any, and the team) or "bonus" (the
## month's festival bonus, then the team).
func open(m: String = "team") -> void:
	mode = m if m in ["team", "bonus"] else "team"
	_sig = ""
	refresh()
	UiKit.kill_fade(self)
	visible = true
	modulate.a = 1.0
	if OS.is_debug_build():
		print("[ui] team card (%s): moment %s, %d workers" % [mode, _kind if _kind != "" else "none",
				(UiKit.gcall("staff_team", [], []) as Array).size()])


func close() -> void:
	if visible:
		UiKit.fade(self, 0.0, 0.1)


func is_open() -> bool:
	return visible and modulate.a > 0.0


func _cur() -> Dictionary:
	var v: Variant = UiKit.gcall("staff_bonus_state" if mode == "bonus" else "staff_moment", [], {})
	return v if v is Dictionary else {}


func _build() -> void:
	_body = Control.new()
	_body.mouse_filter = Control.MOUSE_FILTER_STOP
	_body.size = DESIGN
	add_child(_body)
	var card: Panel = UiKit.panel(UiKit.PAPER, 26.0, 4, UiKit.MAROON)
	_body.add_child(card)
	UiKit.place(card, Vector2.ZERO, DESIGN)
	var head := Panel.new()
	head.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var hsb: StyleBoxFlat = UiKit.box(UiKit.MAROON, 0.0)
	hsb.corner_radius_top_left = 26
	hsb.corner_radius_top_right = 26
	hsb.border_width_bottom = 5
	hsb.border_color = UiKit.MARIGOLD
	head.add_theme_stylebox_override("panel", hsb)
	_body.add_child(head)
	UiKit.place(head, Vector2.ZERO, Vector2(DESIGN.x, HEAD_H))
	UiKit.label_in(head, "TEAM", Vector2(0, 12), Vector2(DESIGN.x, 64), 32, Color.WHITE,
			HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK)
	close_button = UiKit.close_button(52.0)
	close_button.position = Vector2(DESIGN.x - 68.0, (HEAD_H - 52.0) * 0.5)
	close_button.tapped.connect(_on_close)
	head.add_child(close_button)
	# The moment.
	_moment = UiKit.panel(UiKit.CARD, 18.0, 4, UiKit.MARIGOLD)
	_moment.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_body.add_child(_moment)
	UiKit.place(_moment, Vector2(PAD, HEAD_H + 18.0), Vector2(DESIGN.x - PAD * 2.0, MOMENT_H))
	var w: float = DESIGN.x - PAD * 2.0
	_m_title = UiKit.label_in(_moment, "", Vector2(18, 10), Vector2(w - 200.0, 40), 28, UiKit.MAROON, HORIZONTAL_ALIGNMENT_LEFT)
	_m_title.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	_m_role = UiKit.label_in(_moment, "", Vector2(18, 46), Vector2(w - 200.0, 26), 18, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_LEFT,
			0, UiKit.INK, "body")
	_m_role.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	_m_hearts = Hearts.new()
	_m_hearts.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_moment.add_child(_m_hearts)
	UiKit.place(_m_hearts, Vector2(w - 190.0, 18), Vector2(170, 34))
	_m_text = UiKit.label_in(_moment, "", Vector2(18, 78), Vector2(w - 36.0, 110), 23, UiKit.INK, HORIZONTAL_ALIGNMENT_LEFT,
			0, UiKit.INK, "body")
	_m_text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_m_text.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_m_text.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	_m_opts = Control.new()
	_m_opts.name = "Options"
	_m_opts.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_moment.add_child(_m_opts)
	UiKit.place(_m_opts, Vector2(0, 196), Vector2(w, 120))
	# The team.
	_list_title = UiKit.label_in(_body, "YOUR STAFF", Vector2(PAD, HEAD_H + 30.0 + MOMENT_H), Vector2(300, 34), 22,
			UiKit.MAROON, HORIZONTAL_ALIGNMENT_LEFT)
	_list = Control.new()
	_list.name = "Team"
	_list.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_body.add_child(_list)
	_empty = UiKit.label_in(_body, "No staff moment today. Check back tomorrow.", Vector2(PAD, HEAD_H + 20.0),
			Vector2(DESIGN.x - PAD * 2.0, 40), 21, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_CENTER, 0, UiKit.INK, "body")


## Re-reads the moment and the team.
func refresh() -> void:
	var m: Dictionary = _cur()
	_kind = str(m.get("kind", ""))
	var has_m: bool = not m.is_empty()
	_moment.visible = has_m
	_empty.visible = not has_m
	var top: float = HEAD_H + 30.0 + (MOMENT_H if has_m else 40.0)
	_list_title.position = Vector2(PAD, top)
	if has_m:
		_m_title.text = tr(str(m.get("title", "")))
		var role: String = str(m.get("role", ""))
		_m_role.text = tr(role) if role != "" else ""
		var h: int = int(m.get("hearts", -1))
		_m_hearts.visible = h >= 0
		(_m_hearts as Hearts).filled = maxi(0, h)
		_m_hearts.queue_redraw()
		_m_text.text = tr(str(m.get("text", "")))
		_build_options(m.get("options", []) if m.get("options", []) is Array else [])
	_build_list(top + 40.0)


func _build_options(opts: Array) -> void:
	var sig: String = _kind + "|" + str(opts.size())
	for o in opts:
		sig += "|" + str((o as Dictionary).get("id", ""))
	if sig != _sig:
		_sig = sig
		for b in option_buttons:
			(b as Node).queue_free()
		option_buttons.clear()
		var w: float = DESIGN.x - PAD * 2.0
		var n: int = maxi(1, opts.size())
		var gap: float = 12.0
		var bw: float = minf(320.0, (w - 36.0 - gap * float(n - 1)) / float(n))
		var x0: float = (w - (bw * float(n) + gap * float(n - 1))) * 0.5
		for i in opts.size():
			var o: Dictionary = opts[i]
			var col: Color = UiKit.SAFFRON if i == 0 else UiKit.TEAL
			var b := UiButton.new(str(o.get("caption", "")), col, Vector2(bw, 100))
			b.name = "Opt_" + str(o.get("id", ""))
			b.set_font_sizes(20 if n >= 3 else 24)
			b.position = Vector2(x0 + float(i) * (bw + gap), 8)
			var oid: String = str(o.get("id", ""))
			b.tapped.connect(func() -> void: _on_option(oid, b))
			_m_opts.add_child(b)
			option_buttons.append(b)
	for i in mini(opts.size(), option_buttons.size()):
		var o: Dictionary = opts[i]
		var b: UiButton = option_buttons[i]
		var cost: float = float(o.get("cost", 0.0))
		if cost > 0.0:
			b.set_cost(Fmt.price(cost))
		b.set_affordable(bool(o.get("can", true)))


func _build_list(y0: float) -> void:
	for c in _list.get_children():
		c.queue_free()
	var tv: Variant = UiKit.gcall("staff_team", [], [])
	var team: Array = tv if tv is Array else []
	var w: float = DESIGN.x - PAD * 2.0
	var shown: int = mini(team.size(), int((DESIGN.y - y0 - 20.0) / LINE_H))
	for i in shown:
		var t: Dictionary = team[i]
		var y: float = y0 + float(i) * LINE_H
		var row: Panel = UiKit.panel(UiKit.CARD, 12.0, 2, UiKit.CARD.darkened(0.12))
		row.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_list.add_child(row)
		UiKit.place(row, Vector2(PAD, y), Vector2(w, LINE_H - 6.0))
		var nm: Label = UiKit.label_in(row, str(t.get("name", "")), Vector2(14, 0), Vector2(170, LINE_H - 6.0), 21, UiKit.INK,
				HORIZONTAL_ALIGNMENT_LEFT)
		nm.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		nm.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
		nm.clip_text = true
		var tag: String = str(ROLE_TEXT.get(str(t.get("role", "")), ""))
		if bool(t.get("partner", false)):
			tag = "PARTNER"
		elif bool(t.get("leave", false)):
			tag = "ON LEAVE"
		var rl: Label = UiKit.label_in(row, tag, Vector2(186, 0), Vector2(150, LINE_H - 6.0), 16, UiKit.INK_SOFT,
				HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, "body")
		rl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		var hs := Hearts.new()
		hs.filled = int(t.get("hearts", 0))
		hs.mouse_filter = Control.MOUSE_FILTER_IGNORE
		row.add_child(hs)
		UiKit.place(hs, Vector2(w - 186.0, 9), Vector2(170, LINE_H - 24.0))


func _layout() -> void:
	var vp: Vector2 = get_viewport().get_visible_rect().size
	var s: float = UiKit.fit_scale(get_viewport(), DESIGN, Vector2(40, 80))
	_body.scale = Vector2(s, s)
	_body.position = ((vp - DESIGN * s) * 0.5).round()


func _on_changed(_v: Variant = null) -> void:
	if is_open():
		refresh()


func _on_close() -> void:
	close_button.juice()
	close_pressed.emit()


func _on_option(oid: String, b: UiButton) -> void:
	if b == null or not b.visible:
		return
	var kind: String = _kind
	if not bool(UiKit.gcall("staff_answer", [kind, oid], false)):
		b.deny()
		refresh()
		return
	b.juice()
	if mode == "bonus":
		mode = "team"
	_sig = ""
	refresh()
	answered.emit(kind, oid)


## Five hearts in a row (`filled` of them pink).
class Hearts:
	extends Control
	var filled: int = 0

	func _draw() -> void:
		var r: float = minf(size.y * 0.5, size.x / 10.0)
		for i in 5:
			var c := Vector2(size.x * (float(i) + 0.5) / 5.0, size.y * 0.5)
			_heart(c, r * 0.95, i < filled)

	func _heart(c: Vector2, r: float, on: bool) -> void:
		var pts := PackedVector2Array()
		for k in 40:
			var t: float = TAU * float(k) / 40.0
			var x: float = 16.0 * pow(sin(t), 3)
			var y: float = -(13.0 * cos(t) - 5.0 * cos(2.0 * t) - 2.0 * cos(3.0 * t) - cos(4.0 * t))
			pts.append(c + Vector2(x, y) * (r / 17.0))
		if on:
			draw_colored_polygon(pts, Color(0.93, 0.3, 0.45))
		pts.append(pts[0])
		draw_polyline(pts, Color(0.93, 0.3, 0.45).darkened(0.2) if on else Color(0.85, 0.62, 0.68), 2.5, true)
