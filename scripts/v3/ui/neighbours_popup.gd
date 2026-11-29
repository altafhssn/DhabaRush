extends Control
## (No class_name: UiRoot preloads it.)
## Friend visits, step 3 (docs/visits/design.md): NEIGHBOURS, the dhabas this
## player has visited before (Game.visit_neighbours(), newest first, up to
## visits.neighbours_max). One row each: the kind of dhaba and its highway,
## its dishes, "Visited today" when it was, and VISIT, which opens that
## dhaba's card with fresh numbers from the server (Game.visit_open_link);
## the card's own VISIT then walks in. So one shared link is enough: after
## the first visit the friend's dhaba is always one tap away.
## Opened from Settings (NEIGHBOURS, under SHOW MY DHABA) through
## UiRoot.open_neighbours(). Like the card it sits on the visit layer and
## does not touch UiRoot.current_popup; back or CLOSE closes it.
## Captions are English only (Hindi is frozen; they join the Hindi backlog).

signal closed()

const VisitCard := preload("res://scripts/v3/ui/visit_card.gd")

const DESIGN := Vector2(600, 860)
const ROW := Vector2(552, 112)
const LIST_TOP := 108.0
const LIST_H := 640.0
const VISIT_BTN := Vector2(150, 68)
const DIM_ALPHA := 0.5
const EMPTY_TEXT := "No neighbours yet. Open a friend's link to visit their dhaba, and it will be kept here."

var close_button: UiButton
var rows: Array = []             # [{code, visit: UiButton, card: Control}]

var _dim: ColorRect
var _body: Control
var _scroll: UiScroll
var _empty: Label
var _tw: Tween
var _open: bool = false


func _init() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	visible = false


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_build()
	get_viewport().size_changed.connect(_layout)
	_layout()


func is_open() -> bool:
	return _open


func open() -> void:
	if _open:
		return
	_open = true
	visible = true
	_rebuild()
	_layout()
	if _tw != null and _tw.is_valid():
		_tw.kill()
	_dim.color.a = 0.0
	_body.modulate.a = 0.0
	_tw = create_tween().set_parallel(true)
	_tw.tween_property(_dim, "color:a", DIM_ALPHA, 0.15)
	_tw.tween_property(_body, "modulate:a", 1.0, 0.12)
	Sfx.play("pop", 0.02)


func close() -> void:
	if not _open:
		return
	_open = false
	if _tw != null and _tw.is_valid():
		_tw.kill()
	_tw = create_tween().set_parallel(true)
	_tw.tween_property(_dim, "color:a", 0.0, 0.1)
	_tw.tween_property(_body, "modulate:a", 0.0, 0.1)
	_tw.chain().tween_callback(hide)
	closed.emit()


## One row's second line (static: tests and the web port read the same text).
static func detail_for(n: Dictionary) -> String:
	var s: Dictionary = n.get("summary", {})
	var text: String = "%d dishes" % int(s.get("dishes", 0))
	if bool(n.get("today", false)):
		text += " · Visited today"
	return text


func _rebuild() -> void:
	for r in rows:
		(r["card"] as Node).queue_free()
	rows.clear()
	var list: Array = Game.visit_neighbours()
	_empty.visible = list.is_empty()
	for v in list:
		var n: Dictionary = v
		var card: Panel = UiKit.panel(UiKit.CARD, 18.0, 3, UiKit.MARIGOLD)
		card.custom_minimum_size = ROW
		_scroll.content.add_child(card)
		UiKit.label_in(card, VisitCard.title_for(n.get("summary", {})), Vector2(22, 16), Vector2(ROW.x - VISIT_BTN.x - 60.0, 40), 26,
				UiKit.MAROON, HORIZONTAL_ALIGNMENT_LEFT)
		UiKit.label_in(card, detail_for(n), Vector2(22, 60), Vector2(ROW.x - VISIT_BTN.x - 60.0, 34), 20,
				UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, "body")
		var b := UiButton.new("VISIT", UiKit.SAFFRON, VISIT_BTN)
		b.name = "NeighbourVisit"
		b.set_font_sizes(24)
		b.position = Vector2(ROW.x - VISIT_BTN.x - 18.0, (ROW.y - VISIT_BTN.y) * 0.5)
		var c: String = str(n.get("code", ""))
		b.tapped.connect(_on_visit.bind(c))
		card.add_child(b)
		rows.append({"code": c, "visit": b, "card": card})
	_scroll.scroll_to_top()


func _build() -> void:
	_dim = ColorRect.new()
	_dim.color = Color(0, 0, 0, 0)
	_dim.mouse_filter = Control.MOUSE_FILTER_STOP
	add_child(_dim)
	_dim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_body = Control.new()
	_body.mouse_filter = Control.MOUSE_FILTER_STOP
	_body.size = DESIGN
	_body.pivot_offset = DESIGN * 0.5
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
	UiKit.place(head, Vector2.ZERO, Vector2(DESIGN.x, 92))
	UiKit.label_in(head, "NEIGHBOURS", Vector2(0, 12), Vector2(DESIGN.x, 64), 32, Color.WHITE,
			HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK)
	_scroll = UiScroll.new()
	_scroll.name = "List"
	_body.add_child(_scroll)
	UiKit.place(_scroll, Vector2((DESIGN.x - ROW.x) * 0.5, LIST_TOP), Vector2(ROW.x, LIST_H))
	_scroll.content.add_theme_constant_override("separation", 12)
	_empty = UiKit.para(_body, EMPTY_TEXT, Vector2(48, LIST_TOP + 60.0), DESIGN.x - 96.0, 24, UiKit.INK_SOFT, 4)
	_empty.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	close_button = UiButton.new("CLOSE", UiKit.TEAL_DARK, Vector2(300, 68))
	close_button.name = "NeighboursClose"
	close_button.set_font_sizes(24)
	close_button.press_sound = "tap"
	close_button.position = Vector2((DESIGN.x - 300.0) * 0.5, DESIGN.y - 68.0 - 24.0)
	close_button.tapped.connect(_on_close)
	_body.add_child(close_button)


func _fit() -> float:
	return UiKit.fit_scale(get_viewport(), DESIGN, Vector2(40, 80))


func _layout() -> void:
	if _body == null:
		return
	var vp: Vector2 = get_viewport().get_visible_rect().size
	var s: float = _fit()
	_body.scale = Vector2(s, s)
	_body.position = ((vp - DESIGN) * 0.5).round()


## VISIT on a row: this list closes and that dhaba's card opens (UiRoot
## shows it as soon as the module has it).
func _on_visit(code: String) -> void:
	close()
	Game.visit_open_link(code)


func _on_close() -> void:
	close_button.juice()
	close()
