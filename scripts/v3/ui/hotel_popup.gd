extends Control
## Year one, Stage 4 (22 Dec 2026): the HIGHWAY HOTEL card. UiRoot creates it
## on the popup layer and opens it with open_hotel() as popup "hotel" (from
## the month card's HOTEL button on a hotel / rooms goal, and from a tap on
## the hotel in the world). (No class_name: UiRoot preloads it.)
##  - Closed hotel: what it is, why it is locked (needs the Family Dhaba /
##    opens in NOVEMBER) or OPEN with its price (Game.hotel_buy_open()).
##  - Open hotel: tonight's guests and the dawn pay, one line per room (its
##    look, level, UPGRADE with its price, Game.hotel_buy_level(i)) and ADD
##    ROOM (Game.hotel_buy_room()) while the month allows more rooms.
## Signals: close_pressed (X), bought(what).

signal close_pressed
signal bought(what: String)

const DESIGN := Vector2(600, 900)
const HEAD_H := 92.0
const PAD := 26.0
const ROW_H := 96.0
const LOOKS := ["CHARPAI ON THE ROOF", "COT UNDER A TIN ROOF", "ROOM WITH A FAN"]

var close_button: UiButton
var open_button: UiButton
var room_button: UiButton
var level_buttons: Array = []

var _body: Control
var _text: Label
var _status: Label
var _rows_root: Control
var _rows: Array = []
var _sig: String = ""


func _init() -> void:
	visible = false
	mouse_filter = Control.MOUSE_FILTER_IGNORE


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_build()
	get_viewport().size_changed.connect(_layout)
	UiKit.gconnect("hotel_changed", _on_changed)
	UiKit.gconnect("cash_changed", _on_changed)
	_layout()


func open() -> void:
	_sig = ""
	refresh()
	UiKit.kill_fade(self)
	visible = true
	modulate.a = 1.0
	if OS.is_debug_build():
		var st: Dictionary = _state()
		print("[ui] hotel card: open %s, rooms %d" % [str(st.get("open", false)), (st.get("rooms", []) as Array).size()])


func close() -> void:
	if visible:
		UiKit.fade(self, 0.0, 0.1)


func is_open() -> bool:
	return visible and modulate.a > 0.0


func _state() -> Dictionary:
	var v: Variant = UiKit.gcall("hotel_state", [], {})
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
	UiKit.label_in(head, "HIGHWAY HOTEL", Vector2(0, 12), Vector2(DESIGN.x, 64), 32, Color.WHITE,
			HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK)
	close_button = UiKit.close_button(52.0)
	close_button.position = Vector2(DESIGN.x - 68.0, (HEAD_H - 52.0) * 0.5)
	close_button.tapped.connect(_on_close)
	head.add_child(close_button)
	_text = UiKit.label_in(_body, "", Vector2(PAD, HEAD_H + 16.0), Vector2(DESIGN.x - PAD * 2.0, 84), 22, UiKit.INK,
			HORIZONTAL_ALIGNMENT_CENTER, 0, UiKit.INK, "body")
	_text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_status = UiKit.label_in(_body, "", Vector2(PAD, HEAD_H + 104.0), Vector2(DESIGN.x - PAD * 2.0, 60), 24, UiKit.MAROON,
			HORIZONTAL_ALIGNMENT_CENTER)
	_status.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	_status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_rows_root = Control.new()
	_rows_root.name = "Rooms"
	_rows_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_body.add_child(_rows_root)
	UiKit.place(_rows_root, Vector2.ZERO, DESIGN)
	open_button = UiButton.new("OPEN THE HOTEL", UiKit.SAFFRON, Vector2(420, 96))
	open_button.name = "HotelOpen"
	open_button.set_font_sizes(26)
	open_button.big_ring = true
	open_button.position = Vector2((DESIGN.x - 420.0) * 0.5, DESIGN.y - 96.0 - 40.0)
	open_button.tapped.connect(_on_open)
	_body.add_child(open_button)
	room_button = UiButton.new("ADD A ROOM", UiKit.TEAL, Vector2(420, 90))
	room_button.name = "HotelRoom"
	room_button.set_font_sizes(24)
	room_button.position = Vector2((DESIGN.x - 420.0) * 0.5, DESIGN.y - 90.0 - 40.0)
	room_button.tapped.connect(_on_room)
	_body.add_child(room_button)


func _build_rows(n: int) -> void:
	for r in _rows:
		((r as Dictionary)["panel"] as Node).queue_free()
	_rows.clear()
	level_buttons.clear()
	var w: float = DESIGN.x - PAD * 2.0
	for i in n:
		var p: Panel = UiKit.panel(UiKit.CARD, 16.0, 3, UiKit.CARD.darkened(0.16))
		p.name = "Room%d" % (i + 1)
		p.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_rows_root.add_child(p)
		UiKit.place(p, Vector2(PAD, HEAD_H + 176.0 + float(i) * (ROW_H + 12.0)), Vector2(w, ROW_H))
		var t: Label = UiKit.label_in(p, "", Vector2(18, 10), Vector2(w - 220.0, 34), 19, UiKit.MAROON, HORIZONTAL_ALIGNMENT_LEFT)
		t.clip_text = true
		t.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
		var sub: Label = UiKit.label_in(p, "", Vector2(18, 48), Vector2(w - 220.0, 34), 19, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_LEFT,
				0, UiKit.INK, "body")
		sub.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
		var b := UiButton.new("UPGRADE", UiKit.SAFFRON, Vector2(180, 76))
		b.name = "RoomUp%d" % (i + 1)
		b.set_font_sizes(20)
		b.position = Vector2(w - 192.0, (ROW_H - 76.0) * 0.5)
		var idx: int = i
		b.tapped.connect(func() -> void: _on_level(idx, b))
		p.add_child(b)
		level_buttons.append(b)
		_rows.append({"panel": p, "title": t, "sub": sub, "button": b})


## Re-reads Game.hotel_state().
func refresh() -> void:
	# (set here, not at build: the web port wraps a label's text set once it is in the tree)
	_text.text = tr("Rooms for night truckers. Guests pay at dawn.")
	var st: Dictionary = _state()
	var is_open: bool = bool(st.get("open", false))
	var rv: Variant = st.get("rooms", [])
	var rooms: Array = rv if rv is Array else []
	var sig: String = str(is_open) + "|" + str(rooms.size())
	if sig != _sig:
		_sig = sig
		_build_rows(rooms.size() if is_open else 0)
	open_button.visible = not is_open
	if not is_open:
		if bool(st.get("available", false)):
			_status.text = tr("Opens with one room for {money}.").replace("{money}", Fmt.money(float(st.get("cost", 0.0))))
			open_button.set_cost(Fmt.price(float(st.get("cost", 0.0))))
			open_button.set_affordable(bool(UiKit.gcall("can_afford", [float(st.get("cost", 0.0))], false)))
		else:
			# (Stage 5: the month comes from the year's data: NOVEMBER, or FEBRUARY on NH 48)
			var om: String = str(UiKit.gcall("year_hotel_opens", [], ""))
			_status.text = tr("Opens in {m}.").replace("{m}", om) if om != "" else tr("Opens after the Family Dhaba.")
			open_button.set_cost("")
			open_button.set_affordable(false)
		room_button.visible = false
		return
	var nights: float = float(st.get("night_income", 0.0))
	_status.text = tr("Tonight's guests will pay {money} at dawn.").replace("{money}", Fmt.money(nights))
	var lmax: int = int(st.get("level_max", 5))
	for i in mini(rooms.size(), _rows.size()):
		var rd: Dictionary = rooms[i]
		var r: Dictionary = _rows[i]
		var look: int = clampi(int(rd.get("look", 1)), 1, LOOKS.size())
		(r["title"] as Label).text = tr("ROOM {n}").replace("{n}", str(i + 1)) + "  ·  " + tr(str(LOOKS[look - 1]))
		(r["sub"] as Label).text = tr("Level {l} of {m}  ·  {money} a night").replace("{l}", str(int(rd.get("level", 1)))) \
				.replace("{m}", str(lmax)).replace("{money}", Fmt.money(float(rd.get("rate", 0.0))))
		var b: UiButton = r["button"]
		var maxed: bool = bool(rd.get("maxed", false))
		b.visible = not maxed
		if not maxed:
			b.set_cost(Fmt.price(float(rd.get("cost", 0.0))))
			b.set_affordable(bool(UiKit.gcall("can_afford", [float(rd.get("cost", 0.0))], false)))
	var can_more: bool = rooms.size() < int(st.get("rooms_max", 1))
	room_button.visible = true
	if can_more:
		room_button.set_caption(tr("ADD A ROOM"))
		room_button.set_cost(Fmt.price(float(st.get("room_cost", 0.0))))
		room_button.set_affordable(bool(UiKit.gcall("can_afford", [float(st.get("room_cost", 0.0))], false)))
	else:
		var rm: String = str(UiKit.gcall("year_opens", ["rooms_max", rooms.size() + 1], ""))
		room_button.set_caption(tr("MORE ROOMS IN {m}").replace("{m}", rm) if rm != "" else tr("EVERY ROOM BUILT"))
		room_button.set_cost("")
		room_button.set_affordable(false)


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


func _on_open() -> void:
	if not bool(UiKit.gcall("hotel_buy_open", [], false)):
		open_button.deny()
		return
	open_button.juice()
	Sfx.play("build_done")
	refresh()
	bought.emit("open")


func _on_room() -> void:
	if not bool(UiKit.gcall("hotel_buy_room", [], false)):
		room_button.deny()
		return
	room_button.juice()
	Sfx.play("build_done")
	refresh()
	bought.emit("room")


func _on_level(i: int, b: UiButton) -> void:
	if not bool(UiKit.gcall("hotel_buy_level", [i], false)):
		b.deny()
		return
	b.juice()
	Sfx.play("upgrade")
	refresh()
	bought.emit("level")
