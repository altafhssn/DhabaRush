extends Control
## Year one, Stage 5 (23 Dec 2026): the OLD DHABA card. UiRoot creates it on
## the popup layer and opens it with open_branch() as popup "branch" (the
## month card's OLD DHABA button, once the dhaba moved to NH 48). (No
## class_name: UiRoot preloads it.) Pinky at work at the old chai counter
## (PICTURE, tools/blender/lohri_build.py), and what the branch does
## (Game.branch_state()): sends a minute, in her galla now, sent so far.
## Nothing to buy or collect: she sends the money over by herself.
## Signal: close_pressed (X).

signal close_pressed

const DESIGN := Vector2(600, 760)
const HEAD_H := 92.0
const PAD := 28.0
const PIC := Vector2(544, 302)
const ROW_H := 66.0
const PICTURE := "res://assets/textures/branch_card.png"

var close_button: UiButton

var _body: Control
var _text: Label
var _vals: Array = []
var _poll: float = 0.0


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
		var st: Dictionary = _state()
		print("[ui] old dhaba card: %.2f a minute, sent %.2f" % [float(st.get("per_min", 0.0)), float(st.get("paid", 0.0))])


func close() -> void:
	if visible:
		UiKit.fade(self, 0.0, 0.1)


func is_open() -> bool:
	return visible and modulate.a > 0.0


func _state() -> Dictionary:
	var v: Variant = UiKit.gcall("branch_state", [], {})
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
	UiKit.label_in(head, "THE OLD DHABA", Vector2(0, 12), Vector2(DESIGN.x, 64), 32, Color.WHITE,
			HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK)
	close_button = UiKit.close_button(52.0)
	close_button.position = Vector2(DESIGN.x - 68.0, (HEAD_H - 52.0) * 0.5)
	close_button.tapped.connect(_on_close)
	head.add_child(close_button)
	var frame: Panel = UiKit.panel(UiKit.TEAL_LIGHT, 14.0, 3, UiKit.MAROON)
	frame.clip_contents = true
	frame.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_body.add_child(frame)
	UiKit.place(frame, Vector2(PAD, HEAD_H + 20.0), PIC)
	if ResourceLoader.exists(PICTURE):
		var pic := TextureRect.new()
		pic.texture = load(PICTURE) as Texture2D
		pic.mouse_filter = Control.MOUSE_FILTER_IGNORE
		pic.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		pic.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
		frame.add_child(pic)
		UiKit.place(pic, Vector2(3, 3), PIC - Vector2(6, 6))
	_text = UiKit.label_in(_body, "", Vector2(PAD, HEAD_H + 326.0), Vector2(DESIGN.x - PAD * 2.0, 88), 22, UiKit.INK,
			HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, "body")
	_text.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	_text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var names: Array = ["Sends you every minute", "In the galla now", "Sent so far"]
	for k in names.size():
		var row: Panel = UiKit.panel(UiKit.CARD, 16.0, 3, UiKit.CARD.darkened(0.16))
		row.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_body.add_child(row)
		UiKit.place(row, Vector2(PAD, HEAD_H + 416.0 + float(k) * (ROW_H + 10.0)), Vector2(DESIGN.x - PAD * 2.0, ROW_H))
		var nl: Label = UiKit.label_in(row, str(names[k]), Vector2(20, 0), Vector2(320, ROW_H), 24, UiKit.INK,
				HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, "body")
		nl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		var v: Label = UiKit.label_in(row, "", Vector2(DESIGN.x - PAD * 2.0 - 220.0, 0), Vector2(200, ROW_H), 26,
				UiKit.MAROON, HORIZONTAL_ALIGNMENT_RIGHT)
		v.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		v.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
		_vals.append(v)


## Re-reads Game.branch_state().
func refresh() -> void:
	var st: Dictionary = _state()
	_text.text = tr("{name} runs it now. A quarter of what it took on the day you moved comes to you, day and night.") \
			.replace("{name}", str(st.get("manager", "Pinky")))
	(_vals[0] as Label).text = Fmt.money(float(st.get("per_min", 0.0)))
	(_vals[1] as Label).text = Fmt.money(float(st.get("galla", 0.0)))
	(_vals[2] as Label).text = Fmt.money(float(st.get("paid", 0.0)))


func _process(delta: float) -> void:
	if not is_open():
		return
	_poll += delta
	if _poll >= 0.5:
		_poll = 0.0
		refresh()


func _layout() -> void:
	var vp: Vector2 = get_viewport().get_visible_rect().size
	var s: float = UiKit.fit_scale(get_viewport(), DESIGN, Vector2(40, 80))
	_body.scale = Vector2(s, s)
	_body.position = ((vp - DESIGN * s) * 0.5).round()


func _on_close() -> void:
	close_button.juice()
	close_pressed.emit()
