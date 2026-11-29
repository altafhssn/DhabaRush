extends Control
## (No class_name: UiRoot preloads it.)
## Friend visits, step 1 (docs/visits/build-plan-step1.md, part D): the card
## a friend's link opens. It shows Game.visit_card(): the friend's dhaba
## (stage, highway, dishes, counter level, signboard, takings) and VISIT,
## which walks into it (step 2: Game.visit_enter_card(); NAMASTE, the visit
## count and the tip moved into the dhaba, visit_hud.gd). One line of
## status covers every other state (loading, already visited, daily limit,
## own link, no internet, closed dhaba, update needed).
## Like the quit question it sits on its own CanvasLayer and does not touch
## UiRoot.current_popup; UiRoot opens it while a card is waiting and free
## play is on, and handle_back() closes it. The game keeps running under it.
## Step 2 replaces this card with the walk-in visit.
## Captions are English only (Hindi is frozen; they join the Hindi backlog).

signal closed()

const DESIGN := Vector2(560, 720)
const BTN := Vector2(300, 88)
const DIM_ALPHA := 0.5
const POLL_S := 0.2
const ROW_Y := 228.0
const ROW_H := 56.0
const STAGE_NAMES := ["Chai cart", "Shack", "Dhaba"]
## Card states from which the dhaba can be walked into.
const VISITABLE := ["ready", "already", "limit", "done"]
const STATUS := {
	"loading": "Finding the dhaba…",
	"ready": "Walk in, look around and lend a hand for tips.",
	"done": "Namaste! Your friend will know you came by.",
	"already": "You have visited this dhaba today. You can still look around.",
	"limit": "You have visited %d dhabas today. You can still look around.",
	"own": "This is your own dhaba. Send the link to a friend.",
	"offline": "No internet. Try again in a bit.",
	"closed": "This dhaba has closed.",
	"update": "Update the game to see this dhaba.",
}

var namaste_button: UiButton   # step 2: the primary button, "VISIT" (walks in)
var close_button: UiButton

var _dim: ColorRect
var _body: Control
var _title: Label
var _status: Label
var _rows: Array = []        # [{name: Label, value: Label}]
var _tw: Tween
var _open: bool = false
var _poll: float = 0.0
var _sig: String = ""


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
	_sig = ""
	_refresh()
	_layout()
	if _tw != null and _tw.is_valid():
		_tw.kill()
	_dim.color.a = 0.0
	_body.modulate.a = 0.0
	_body.scale = Vector2.ONE * _fit() * 0.86
	_tw = create_tween().set_parallel(true)
	_tw.tween_property(_dim, "color:a", DIM_ALPHA, 0.15)
	_tw.tween_property(_body, "modulate:a", 1.0, 0.12)
	_tw.tween_property(_body, "scale", Vector2.ONE * _fit(), 0.25).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	Sfx.play("pop", 0.02)


func close() -> void:
	if not _open:
		return
	_open = false
	Game.visit_close_card()
	if _tw != null and _tw.is_valid():
		_tw.kill()
	_tw = create_tween().set_parallel(true)
	_tw.tween_property(_dim, "color:a", 0.0, 0.1)
	_tw.tween_property(_body, "modulate:a", 0.0, 0.1)
	_tw.chain().tween_callback(hide)
	closed.emit()


func _process(delta: float) -> void:
	if not _open:
		return
	_poll += delta
	if _poll >= POLL_S:
		_poll = 0.0
		_refresh()


## The card's lines for a summary: [[caption, value], …]. Static so tests
## and the web port read the same text.
static func lines_for(s: Dictionary) -> Array:
	return [
		["Dishes on the menu", str(int(s.get("dishes", 0)))],
		["Counters at least", "Lv %d" % int(s.get("low", 0))],
		["Signboard", ("Lv %d" % int(s.get("board", 0))) if int(s.get("board", 0)) > 0 else "Not yet"],
		["Takings", "₹%s / min" % Fmt.per_min(float(s.get("rate", 0.0)))],
	]


## "Family Dhaba · NH 44" for a summary.
static func title_for(s: Dictionary) -> String:
	var stage: int = clampi(int(s.get("stage", 0)), 0, STAGE_NAMES.size() - 1)
	var kind: String = "Family Dhaba" if int(s.get("reno", 0)) > 0 else str(STAGE_NAMES[stage])
	var loc: String = str(Game.location_def(str(s.get("loc", ""))).get("name", ""))
	return kind if loc == "" else "%s · %s" % [kind, loc]


func _refresh() -> void:
	var card: Dictionary = Game.visit_card()
	var state: String = str(card.get("state", ""))
	var sig: String = state + "|" + str(card.get("code", "")) + "|" + str(card.get("tip", ""))
	if sig == _sig:
		return
	_sig = sig
	if state == "":
		close()
		return
	var sv: Variant = card.get("summary", null)
	var has: bool = sv is Dictionary and not (sv as Dictionary).is_empty()
	_title.text = title_for(sv) if has else "A friend's dhaba"
	var lines: Array = lines_for(sv) if has else []
	for i in _rows.size():
		var r: Dictionary = _rows[i]
		(r["name"] as Label).visible = has
		(r["value"] as Label).visible = has
		if has:
			(r["name"] as Label).text = str(lines[i][0])
			(r["value"] as Label).text = str(lines[i][1])
	var text: String = str(STATUS.get(state, ""))
	if state == "limit":
		text = text % int(Game.visits_state().get("visits_max", 3))
	if state == "done" and float(card.get("tip", 0.0)) > 0.0:
		text = "Namaste! You got ₹%s for dropping in." % Fmt.money(float(card["tip"]))
	_status.text = text
	# Step 2: the card's button walks in; NAMASTE is said inside the dhaba
	# (visit_hud.gd). A dhaba already visited today, or over today's limit,
	# can still be looked at.
	var can_visit: bool = has and VISITABLE.has(state) and not ((sv as Dictionary).get("st", {}) as Dictionary).is_empty() \
			and Game.visit_block_reason() == ""
	namaste_button.visible = can_visit or state == "loading"
	namaste_button.set_affordable(can_visit)
	namaste_button.set_caption("VISIT")
	close_button.set_caption("CLOSE")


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
	UiKit.label_in(head, "A FRIEND'S DHABA", Vector2(0, 12), Vector2(DESIGN.x, 64), 32, Color.WHITE,
			HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK)
	_title = UiKit.label_in(_body, "", Vector2(24, 116), Vector2(DESIGN.x - 48.0, 48), 34, UiKit.MAROON)
	_status = UiKit.para(_body, "", Vector2(40, 168), DESIGN.x - 80.0, 22, UiKit.INK_SOFT, 2)
	_status.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	for i in 4:
		var y: float = ROW_Y + 12.0 + float(i) * ROW_H
		var n: Label = UiKit.label_in(_body, "", Vector2(48, y), Vector2(300, 40), 24, UiKit.INK_SOFT,
				HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, "body")
		var v: Label = UiKit.label_in(_body, "", Vector2(DESIGN.x - 268.0, y), Vector2(220, 40), 26, UiKit.INK,
				HORIZONTAL_ALIGNMENT_RIGHT)
		_rows.append({"name": n, "value": v})
	namaste_button = UiButton.new("VISIT", UiKit.SAFFRON, BTN)
	namaste_button.name = "VisitNamaste"
	namaste_button.set_font_sizes(28)
	namaste_button.big_ring = true
	namaste_button.position = Vector2((DESIGN.x - BTN.x) * 0.5, DESIGN.y - BTN.y * 2.0 - 46.0)
	namaste_button.tapped.connect(_on_namaste)
	_body.add_child(namaste_button)
	close_button = UiButton.new("CLOSE", UiKit.TEAL_DARK, Vector2(BTN.x, 68))
	close_button.name = "VisitClose"
	close_button.set_font_sizes(24)
	close_button.press_sound = "tap"
	close_button.position = Vector2((DESIGN.x - BTN.x) * 0.5, DESIGN.y - 68.0 - 28.0)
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


## VISIT: walks into the dhaba. Game swaps the dhabas and the scene
## reloads; this card (and the whole UI) goes with the old scene.
func _on_namaste() -> void:
	if not VISITABLE.has(str(Game.visit_card().get("state", ""))):
		return
	namaste_button.juice()
	if Game.visit_enter_card():
		_open = false
		visible = false


func _on_close() -> void:
	close_button.juice()
	close()
