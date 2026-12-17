extends Control
## Daily gift (8 Dec 2026, owner): the GIFT card; since Stage 2 (17 Dec) Rani's
## MORNING SALAAM: her face and a greeting for the day replace the line
## "Come back every day. The gifts grow!". UiRoot creates it on the
## popup layer and opens it with open_gift() as popup "gift" (50 % dim; an
## outside tap or the X closes it).
## (No class_name: UiRoot preloads it, like QuitPopup.)
##  - Header (maroon): "DAILY GIFT" and the X.
##  - "Come back every day. The gifts grow!"
##  - One tile per day of the card (Game.gift_state(): 7), four in the first
##    row, the rest in the second with the last day wider: "DAY n", the bill
##    icon and what the day pays now (Fmt.money, never ₹). Days already
##    claimed are green with a tick, the next day has a marigold border.
##  - CLAIM (saffron) while today's gift waits: Game.claim_gift() pays it
##    through add_reward, the reward burst flies from the button, and the
##    line "Come back tomorrow for DAY n!" takes the button's place.
## Signals: close_pressed (X), claimed(amount).

signal close_pressed
signal claimed(amount: float)

const DESIGN := Vector2(600, 640)
const HEAD_H := 92.0
const PAD := 30.0
const GAP := 12.0
const TILE := Vector2(126, 138)
const TILES_Y := 178.0
const DONE_FILL := Color(0.86, 0.96, 0.82)
const DONE_EDGE := Color(0.55, 0.78, 0.5)
## Stage 2: Rani's greeting for each day of the card (English msgids).
const GREETINGS := [
	"Salaam, Bhaiya! A new day on the highway. Here's a little something.",
	"Salaam! The chai is on. Take this for the till.",
	"Good morning, Bhaiya. Day three: the regulars noticed you came back.",
	"Salaam! Halfway through the week. The staff are in good spirits.",
	"Morning, Bhaiya. Five days running! Papa-ji would call that discipline.",
	"Salaam! Almost a full week. Something bigger is coming tomorrow.",
	"A full week, Bhaiya! Here's your gift, and one for the whole staff.",
]

## Set by UiRoot (the reward burst).
var hud: Hud
var close_button: UiButton
var claim_button: UiButton

var _body: Control
var _tiles_root: Control
var _tiles: Array = []      # [{panel, sb, amount, tick, note}]
var _tomorrow: Label
var _greet: Label
var _sig: int = -1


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
		print("[ui] gift card: day %d of %d, ready %s" % [int(st.get("day", 0)) + 1, int(st.get("days", 0)),
				str(bool(st.get("ready", false)))])


func close() -> void:
	if visible:
		UiKit.fade(self, 0.0, 0.1)


func is_open() -> bool:
	return visible and modulate.a > 0.0


static func _state() -> Dictionary:
	var v: Variant = UiKit.gcall("gift_state", [], {})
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
	UiKit.label_in(head, "MORNING SALAAM", Vector2(0, 12), Vector2(DESIGN.x, 64), 32, Color.WHITE,
			HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK)
	close_button = UiKit.close_button(52.0)
	close_button.position = Vector2(DESIGN.x - 68.0, (HEAD_H - 52.0) * 0.5)
	close_button.tapped.connect(_on_close)
	head.add_child(close_button)
	# Stage 2: Rani's face and her greeting for the card's day.
	var face: Control = NarratorFace.make(64.0)
	face.position = Vector2(PAD, HEAD_H + 10.0)
	_body.add_child(face)
	_greet = UiKit.label_in(_body, "", Vector2(PAD + 78.0, HEAD_H + 6.0), Vector2(DESIGN.x - PAD * 2.0 - 78.0, 72), 22,
			UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, "body")
	_greet.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_greet.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_greet.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	_tiles_root = Control.new()
	_tiles_root.name = "Tiles"
	_tiles_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_body.add_child(_tiles_root)
	UiKit.place(_tiles_root, Vector2.ZERO, DESIGN)
	claim_button = UiButton.new("CLAIM", UiKit.SAFFRON, Vector2(440, 90))
	claim_button.name = "ClaimGift"
	claim_button.set_font_sizes(30)
	claim_button.big_ring = true
	claim_button.position = Vector2((DESIGN.x - 440.0) * 0.5, DESIGN.y - 90.0 - 44.0)
	claim_button.tapped.connect(_on_claim)
	_body.add_child(claim_button)
	_tomorrow = UiKit.label_in(_body, "", Vector2(20, DESIGN.y - 90.0 - 44.0), Vector2(DESIGN.x - 40.0, 90), 26,
			UiKit.MAROON, HORIZONTAL_ALIGNMENT_CENTER)
	_tomorrow.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	_tomorrow.visible = false


## One tile per day: four in the first row, the rest in the second, the last
## day as wide as two.
func _build_tiles(n: int) -> void:
	for t in _tiles:
		((t as Dictionary)["panel"] as Node).queue_free()
	_tiles.clear()
	_sig = n
	for k in n:
		var row: int = 0 if k < 4 else 1
		var col: int = k if k < 4 else k - 4
		var w: float = TILE.x
		if k == n - 1 and row == 1 and col < 3:
			w = TILE.x * float(4 - col) + GAP * float(3 - col)
		var p: Panel = UiKit.panel(UiKit.CARD, 16.0, 3, UiKit.CARD.darkened(0.16))
		p.name = "Day%d" % (k + 1)
		p.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_tiles_root.add_child(p)
		UiKit.place(p, Vector2(PAD + float(col) * (TILE.x + GAP), TILES_Y + float(row) * (TILE.y + GAP)), Vector2(w, TILE.y))
		var dl: Label = UiKit.label_in(p, tr("DAY {n}").replace("{n}", str(k + 1)), Vector2(0, 8), Vector2(w, 30), 20,
				UiKit.MAROON, HORIZONTAL_ALIGNMENT_CENTER)
		dl.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
		var note := UiIcon.new("note", Vector2(54, 36))
		note.position = Vector2((w - 54.0) * 0.5, 46)
		p.add_child(note)
		# Year one, Stage 3: the recipe-star day shows a star beside the note.
		var star := UiIcon.new("star", Vector2(34, 34), UiKit.MARIGOLD)
		star.position = Vector2(w * 0.5 + 14.0, 30)
		star.visible = false
		p.add_child(star)
		var tick := UiIcon.new("check", Vector2(44, 44), Color.WHITE, UiKit.GAIN)
		tick.pad = 0.22
		tick.position = Vector2((w - 44.0) * 0.5, 42)
		tick.visible = false
		p.add_child(tick)
		var amt: Label = UiKit.label_in(p, "", Vector2(4, 90), Vector2(w - 8.0, 40), 22, UiKit.GAIN, HORIZONTAL_ALIGNMENT_CENTER)
		amt.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
		amt.clip_text = true
		_tiles.append({"panel": p, "sb": p.get_theme_stylebox("panel"), "amount": amt, "tick": tick, "note": note, "star": star})


## Re-reads Game.gift_state(): the tiles, CLAIM or the "tomorrow" line.
func refresh() -> void:
	var st: Dictionary = _state()
	var n: int = int(st.get("days", 0))
	if n != _sig:
		_build_tiles(n)
	var day: int = int(st.get("day", 0))
	var ready: bool = bool(st.get("ready", false))
	var today_done: bool = bool(st.get("claimed_today", false))
	# After today's claim the card has moved on: every day before `day` is
	# done (all of them when the card has just wrapped round to day 1).
	var done_to: int = day
	if today_done and day == 0 and int(st.get("total", 0)) > 0:
		done_to = n
	_greet.text = tr(str(GREETINGS[clampi(day, 0, GREETINGS.size() - 1)]))
	var rv: Variant = st.get("rewards", [])
	var rewards: Array = rv if rv is Array else []
	for k in _tiles.size():
		var t: Dictionary = _tiles[k]
		var sb: StyleBoxFlat = t["sb"]
		var done: bool = k < done_to
		var is_next: bool = k == day and not done
		(t["tick"] as Control).visible = done
		(t["note"] as Control).visible = not done
		(t["star"] as Control).visible = not done and k == int(st.get("star_day", -1))
		(t["amount"] as Label).text = Fmt.money(float(rewards[k])) if k < rewards.size() else ""
		(t["amount"] as Label).add_theme_color_override("font_color", UiKit.INK_SOFT if done else UiKit.GAIN)
		sb.bg_color = DONE_FILL if done else (UiKit.MARIGOLD_PALE if is_next else UiKit.CARD)
		sb.set_border_width_all(5 if is_next else 3)
		sb.border_color = UiKit.MARIGOLD.darkened(0.08) if is_next else (DONE_EDGE if done else UiKit.CARD.darkened(0.16))
	claim_button.visible = ready
	_tomorrow.visible = not ready
	if not ready:
		var next_day: int = (day if not (today_done and done_to == n) else 0) + 1
		_tomorrow.text = tr("Come back tomorrow for DAY {n}!").replace("{n}", str(next_day)) if today_done \
				else tr("Your next gift is on its way.")


func _layout() -> void:
	var vp: Vector2 = get_viewport().get_visible_rect().size
	var s: float = UiKit.fit_scale(get_viewport(), DESIGN, Vector2(40, 80))
	_body.scale = Vector2(s, s)
	_body.position = ((vp - DESIGN * s) * 0.5).round()


func _on_close() -> void:
	close_button.juice()
	close_pressed.emit()


func _on_claim() -> void:
	if not claim_button.visible:
		return
	var at: Vector2 = claim_button.get_global_rect().get_center()
	var got: float = float(UiKit.gcall("claim_gift", [], 0.0))
	if got <= 0.0:
		claim_button.deny()
		refresh()
		return
	claim_button.juice()
	if hud != null:
		hud.play_reward_burst(at, got)
	refresh()
	claimed.emit(got)
