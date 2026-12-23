extends Control
## Year one, Stage 4 (22 Dec 2026): the IZZAT card. UiRoot creates it on the
## popup layer and opens it with open_izzat() as popup "izzat" (from the month
## card's IZZAT button once Izzat is open, December). (No class_name.)
##  - "Respect on the highway": the Izzat to spend and how it is earned.
##  - Three perks (Game.izzat_state()): cooks faster, waiters faster, better
##    prices; each 3 levels, its level pips and a BUY button with the Izzat
##    price (Game.izzat_buy(id)).
## Signals: close_pressed (X), bought(id).

signal close_pressed
signal bought(id: String)

const DESIGN := Vector2(600, 860)
const HEAD_H := 92.0
const PAD := 26.0
const ROW_H := 130.0
const NAMES := {"cooks": "QUICK HANDS", "waiters": "FAST FEET", "prices": "GOOD NAME"}
const WHAT := {"cooks": "Cooks work {p} % faster per level", "waiters": "Waiters walk {p} % faster per level",
		"prices": "Travellers pay {p} % more per level"}

var close_button: UiButton
var buy_buttons: Dictionary = {}   # perk id -> UiButton

var _body: Control
var _pts: Label
var _how: Label
var _rows: Dictionary = {}         # perk id -> {sub, pips}


func _init() -> void:
	visible = false
	mouse_filter = Control.MOUSE_FILTER_IGNORE


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_build()
	get_viewport().size_changed.connect(_layout)
	UiKit.gconnect("izzat_changed", _on_changed)
	_layout()


func open() -> void:
	refresh()
	UiKit.kill_fade(self)
	visible = true
	modulate.a = 1.0
	if OS.is_debug_build():
		print("[ui] izzat card: %d Izzat" % int((UiKit.gcall("izzat_state", [], {}) as Dictionary).get("pts", 0)))


func close() -> void:
	if visible:
		UiKit.fade(self, 0.0, 0.1)


func is_open() -> bool:
	return visible and modulate.a > 0.0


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
	UiKit.label_in(head, "IZZAT", Vector2(0, 12), Vector2(DESIGN.x, 64), 32, Color.WHITE,
			HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK)
	close_button = UiKit.close_button(52.0)
	close_button.position = Vector2(DESIGN.x - 68.0, (HEAD_H - 52.0) * 0.5)
	close_button.tapped.connect(_on_close)
	head.add_child(close_button)
	var star := UiIcon.new("star", Vector2(54, 54), UiKit.MARIGOLD)
	star.position = Vector2(DESIGN.x * 0.5 - 110.0, HEAD_H + 22.0)
	_body.add_child(star)
	_pts = UiKit.label_in(_body, "", Vector2(DESIGN.x * 0.5 - 50.0, HEAD_H + 18.0), Vector2(220, 60), 38, UiKit.MAROON,
			HORIZONTAL_ALIGNMENT_LEFT)
	_pts.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	var how: Label = UiKit.label_in(_body, "", Vector2(PAD, HEAD_H + 86.0), Vector2(DESIGN.x - PAD * 2.0, 70), 21, UiKit.INK_SOFT,
			HORIZONTAL_ALIGNMENT_CENTER, 0, UiKit.INK, "body")
	how.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_how = how
	var w: float = DESIGN.x - PAD * 2.0
	var k: int = 0
	for id: String in ["cooks", "waiters", "prices"]:
		var p: Panel = UiKit.panel(UiKit.CARD, 16.0, 3, UiKit.CARD.darkened(0.16))
		p.name = "Perk_" + id
		p.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_body.add_child(p)
		UiKit.place(p, Vector2(PAD, HEAD_H + 176.0 + float(k) * (ROW_H + 14.0)), Vector2(w, ROW_H))
		UiKit.label_in(p, str(NAMES[id]), Vector2(18, 10), Vector2(w - 220.0, 36), 26, UiKit.MAROON, HORIZONTAL_ALIGNMENT_LEFT)
		var sub: Label = UiKit.label_in(p, "", Vector2(18, 50), Vector2(w - 220.0, 30), 19, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_LEFT,
				0, UiKit.INK, "body")
		sub.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
		var pips := Pips.new()
		pips.mouse_filter = Control.MOUSE_FILTER_IGNORE
		p.add_child(pips)
		UiKit.place(pips, Vector2(18, 88), Vector2(120, 26))
		var b := UiButton.new("BUY", UiKit.SAFFRON, Vector2(180, 84))
		b.name = "Buy_" + id
		b.set_font_sizes(22)
		b.position = Vector2(w - 192.0, (ROW_H - 84.0) * 0.5)
		var pid: String = id
		b.tapped.connect(func() -> void: _on_buy(pid, b))
		p.add_child(b)
		buy_buttons[id] = b
		_rows[id] = {"sub": sub, "pips": pips}
		k += 1


## Re-reads Game.izzat_state().
func refresh() -> void:
	var v: Variant = UiKit.gcall("izzat_state", [], {})
	var st: Dictionary = v if v is Dictionary else {}
	# (set here, not at build: the web port wraps a label's text set once it is in the tree)
	_how.text = tr("Earned from festivals, month books and recipe stars.")
	_pts.text = tr("{n} Izzat").replace("{n}", str(int(st.get("pts", 0))))
	var pv: Variant = st.get("perks", [])
	for pd in (pv if pv is Array else []):
		var d: Dictionary = pd
		var id: String = str(d.get("id", ""))
		if not _rows.has(id):
			continue
		var r: Dictionary = _rows[id]
		(r["sub"] as Label).text = tr(str(WHAT[id])).replace("{p}", str(int(round(float(d.get("pct", 0.0)) * 100.0))))
		var pips: Pips = r["pips"]
		pips.filled = int(d.get("level", 0))
		pips.total = int(d.get("max", 3))
		pips.queue_redraw()
		var b: UiButton = buy_buttons[id]
		var c: int = int(d.get("cost", 0))
		b.visible = c > 0
		if c > 0:
			b.set_cost(tr("{n} Izzat").replace("{n}", str(c)), false)
			b.set_affordable(bool(d.get("can", false)))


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


func _on_buy(id: String, b: UiButton) -> void:
	if not bool(UiKit.gcall("izzat_buy", [id], false)):
		b.deny()
		return
	b.juice()
	Sfx.play("claim")
	refresh()
	bought.emit(id)


## Level pips: `filled` of `total` stars.
class Pips:
	extends Control
	var filled: int = 0
	var total: int = 3

	func _draw() -> void:
		var s: float = minf(size.y, size.x / float(maxi(1, total)))
		for i in total:
			var r := Rect2(Vector2(float(i) * s, 0.0), Vector2(s, s))
			UiIcon.paint(self, "star", r, UiKit.MARIGOLD if i < filled else Color(0.82, 0.76, 0.66))
