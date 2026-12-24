extends Control
## Year one, Stage 5 (23 Dec 2026): MY JOURNEY, the year review. UiRoot
## creates it on the popup layer and opens it with open_review() as popup
## "review": by itself once March's books are closed and the Holi scene has
## played (MunshiNotes), later from the month chip, which reads MY JOURNEY
## from then on. (No class_name: UiRoot preloads it.) Game.year_review():
##  - Rani's words, every month with its minutes (two columns of six), the
##    year's totals (time, money, bills, festival guests, junior partners,
##    recipe stars), a hint at the next region, KEEP PLAYING.
## Signals: close_pressed (X), keep_playing.

signal close_pressed
signal keep_playing

const DESIGN := Vector2(620, 1088)
const HEAD_H := 92.0
const PAD := 26.0
const M_H := 44.0
const T_H := 54.0
const TOTALS := ["Time played", "Money earned", "Bills paid", "Festival guests", "Junior partners", "Recipe stars"]

var close_button: UiButton
var keep_button: UiButton

var _body: Control
var _line: Label
var _next: Label
var _months: Array = []        # [{name, val}] x 12
var _vals: Array = []


func _init() -> void:
	visible = false
	mouse_filter = Control.MOUSE_FILTER_IGNORE


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_build()
	get_viewport().size_changed.connect(_layout)
	_layout()


func open() -> void:
	refresh()
	UiKit.kill_fade(self)
	visible = true
	modulate.a = 1.0
	if OS.is_debug_build():
		print("[ui] year review: %d months" % (_review().get("months", []) as Array).size())


func close() -> void:
	if visible:
		UiKit.fade(self, 0.0, 0.1)


func is_open() -> bool:
	return visible and modulate.a > 0.0


func _review() -> Dictionary:
	var v: Variant = UiKit.gcall("year_review", [], {})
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
	UiKit.label_in(head, "MY JOURNEY", Vector2(0, 12), Vector2(DESIGN.x, 64), 34, Color.WHITE,
			HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK)
	close_button = UiKit.close_button(52.0)
	close_button.position = Vector2(DESIGN.x - 68.0, (HEAD_H - 52.0) * 0.5)
	close_button.tapped.connect(_on_close)
	head.add_child(close_button)
	var face: Control = NarratorFace.make(104.0)
	face.position = Vector2(PAD, HEAD_H + 36.0)
	_body.add_child(face)
	var w: float = DESIGN.x - PAD * 2.0
	var bubble: Panel = UiKit.panel(UiKit.CARD, 18.0, 3, UiKit.CARD.darkened(0.16))
	bubble.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_body.add_child(bubble)
	UiKit.place(bubble, Vector2(PAD + 118.0, HEAD_H + 18.0), Vector2(w - 118.0, 142))
	_line = UiKit.label_in(bubble, "", Vector2(16, 6), Vector2(w - 150.0, 130), 22, UiKit.INK,
			HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, "body")
	_line.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	_line.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_line.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	# the twelve months, two columns of six
	var cw: float = (w - 12.0) * 0.5
	var y0: float = HEAD_H + 176.0
	for k in 12:
		var col: int = 0 if k < 6 else 1
		var row: Panel = UiKit.panel(UiKit.CARD, 12.0, 2, UiKit.CARD.darkened(0.12))
		row.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_body.add_child(row)
		UiKit.place(row, Vector2(PAD + float(col) * (cw + 12.0), y0 + float(k % 6) * (M_H + 6.0)), Vector2(cw, M_H))
		var nl: Label = UiKit.label_in(row, "", Vector2(14, 0), Vector2(cw - 120.0, M_H), 20, UiKit.INK, HORIZONTAL_ALIGNMENT_LEFT)
		nl.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
		var vl: Label = UiKit.label_in(row, "", Vector2(cw - 112.0, 0), Vector2(98, M_H), 20, UiKit.TEAL_DARK, HORIZONTAL_ALIGNMENT_RIGHT)
		vl.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
		_months.append({"name": nl, "val": vl})
	# the year's totals
	var y1: float = y0 + 6.0 * (M_H + 6.0) + 10.0
	for k in TOTALS.size():
		var row2: Panel = UiKit.panel(UiKit.MARIGOLD_PALE, 14.0, 3, UiKit.MARIGOLD)
		row2.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_body.add_child(row2)
		var cx: int = k % 2
		@warning_ignore("integer_division")
		var ry: int = k / 2
		UiKit.place(row2, Vector2(PAD + float(cx) * (cw + 12.0), y1 + float(ry) * (T_H + 34.0)), Vector2(cw, T_H + 26.0))
		UiKit.label_in(row2, str(TOTALS[k]), Vector2(0, 2), Vector2(cw, 30), 19, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_CENTER,
				0, UiKit.INK, "body")
		var v: Label = UiKit.label_in(row2, "", Vector2(0, 28), Vector2(cw, 44), 28, UiKit.MAROON)
		v.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
		_vals.append(v)
	_next = UiKit.label_in(_body, "", Vector2(PAD, y1 + 3.0 * (T_H + 34.0) + 2.0), Vector2(w, 90), 21, UiKit.INK_SOFT,
			HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, "body")
	_next.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	_next.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	keep_button = UiButton.new("KEEP PLAYING", UiKit.SAFFRON, Vector2(420, 90))
	keep_button.name = "KeepPlaying"
	keep_button.set_font_sizes(28)
	keep_button.big_ring = true
	keep_button.position = Vector2((DESIGN.x - 420.0) * 0.5, DESIGN.y - 90.0 - 34.0)
	keep_button.tapped.connect(_on_keep)
	_body.add_child(keep_button)


## Re-reads Game.year_review().
func refresh() -> void:
	var rv: Dictionary = _review()
	_line.text = tr("One chai counter to two dhabas, Bhaiya. And Papa-ji put the colour on your face himself. What a year!")
	_next.text = tr("NEXT: truckers keep talking about the road to Gujarat. No good dhaba for 90 km, they say. One day, Bhaiya...")
	var mv: Variant = rv.get("months", [])
	var ms: Array = mv if mv is Array else []
	for k in _months.size():
		var row: Dictionary = _months[k]
		if k < ms.size():
			var m: Dictionary = ms[k]
			(row["name"] as Label).text = str(m.get("name", ""))
			(row["val"] as Label).text = tr("{n} min").replace("{n}", str(int(round(float(m.get("play_s", 0.0)) / 60.0))))
		else:
			(row["name"] as Label).text = "-"
			(row["val"] as Label).text = ""
	var mins: int = int(round(float(rv.get("play_s", 0.0)) / 60.0))
	@warning_ignore("integer_division")
	(_vals[0] as Label).text = tr("{h} h {m} min").replace("{h}", str(mins / 60)).replace("{m}", str(mins % 60))
	(_vals[1] as Label).text = Fmt.money(float(rv.get("earned", 0.0)))
	(_vals[2] as Label).text = Fmt.count(int(rv.get("sales", 0)))
	(_vals[3] as Label).text = Fmt.count(int(rv.get("guests", 0)))
	(_vals[4] as Label).text = str(int(rv.get("partners", 0)))
	(_vals[5] as Label).text = str(int(rv.get("stars", 0)))


func _layout() -> void:
	var vp: Vector2 = get_viewport().get_visible_rect().size
	var s: float = UiKit.fit_scale(get_viewport(), DESIGN, Vector2(40, 60))
	_body.scale = Vector2(s, s)
	_body.position = ((vp - DESIGN * s) * 0.5).round()


func _on_close() -> void:
	close_button.juice()
	close_pressed.emit()


func _on_keep() -> void:
	keep_button.juice()
	keep_playing.emit()
