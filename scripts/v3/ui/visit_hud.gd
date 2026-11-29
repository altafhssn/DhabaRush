extends Control
## (No class_name: UiRoot preloads it.)
## Friend visits, steps 2 and 3 (docs/visits/design.md): the only UI on
## screen while the player stands in a friend's dhaba (Game.visiting()).
## UiRoot hides its HUD, tags, panels and popups and shows this on the visit
## layer:
##  - a banner on top: "VISITING" and the dhaba ("Family Dhaba · NH 44");
##  - HELPING HANDS (step 3): three steady hand buttons, BILL, COOK and
##    CARRY, floating over the cash counter, a counter and a waiter
##    (Sim.help_targets()). A tap does the help now, or on the very next
##    payment, dish or trip (Sim.help()), and pays the visitor's tip for it
##    (Game.visit_help_tap()); "+₹" floats up from the hand. They show only
##    while taps are left;
##  - at the bottom: one status line, the taps left ("Helping taps 3 of 5")
##    and BACK TO MY DHABA (Game.visit_end(): the player's own dhaba comes
##    back and the scene reloads).
## It reads Game.visit_help_state() every POLL_S. The world under it runs as
## usual and the camera pans and zooms; world taps are off (Main3). The root
## lets touches through; only the banner, the foot and the hands take them.
## Captions are English only (Hindi is frozen; they join the Hindi backlog).

const VisitCard := preload("res://scripts/v3/ui/visit_card.gd")

const DESIGN_W := 720.0
const BANNER_H := 132.0
const BTN := Vector2(330, 84)
const POLL_S := 0.2
const HAND := 92.0               # a hand button's size (design px)
const HANDS_MAX := 3
const FLOAT_S := 1.0
const KIND_COLOR := {"pay": Color(0.24, 0.62, 0.29), "cook": Color(0.95, 0.55, 0.16), "carry": Color(0.05, 0.49, 0.53)}
const KIND_TEXT := {"pay": "BILL", "cook": "COOK", "carry": "CARRY"}
## Hand i is always the hand of KIND_ORDER[i], so a button never turns into
## another kind of help (and jumps) between two frames under a finger.
const KIND_ORDER := ["pay", "cook", "carry"]

var back_button: UiButton
var hands: Array = []            # [{btn: UiButton, kind, id}]

var _banner: Control
var _foot: Control
var _title: Label
var _status: Label
var _count: Label
var _poll: float = 0.0
var _sig: String = ""
var _leaving: bool = false
var _earned: float = 0.0


func _init() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_build()
	get_viewport().size_changed.connect(_layout)
	_layout()
	_refresh()


func _process(delta: float) -> void:
	_poll += delta
	if _poll >= POLL_S:
		_poll = 0.0
		_refresh()
	_place_hands()


## The player's own dhaba comes back (also Android back).
func leave() -> void:
	if _leaving:
		return
	_leaving = true
	back_button.set_affordable(false)
	for h in hands:
		(h["btn"] as Control).visible = false
	Game.visit_end()


## The status line for a helping state (static: tests and the web port read
## the same text).
static func status_for(hs: Dictionary, earned: float) -> String:
	var left: int = int(hs.get("left", 0))
	var taps: int = int(hs.get("taps", 0))
	var why: String = str(hs.get("why", ""))
	if left > 0:
		return "Tap a hand to help out. Each one earns you a tip."
	if taps > 0:
		return "Thank you for the help! ₹%s is waiting for you at home." % Fmt.money(earned)
	if why == "already":
		return "You have helped here today. Look around!"
	if why == "limit":
		return "You have visited %d dhabas today. Look around!" % int(Game.visits_state().get("visits_max", 3))
	return "Look around!"


func _refresh() -> void:
	var hs: Dictionary = Game.visit_help_state()
	var sig: String = "%d|%d|%s" % [int(hs.get("left", 0)), int(hs.get("taps", 0)), str(hs.get("why", ""))]
	if sig == _sig:
		return
	_sig = sig
	var info: Dictionary = Game.visit_info()
	var sv: Variant = info.get("summary", null)
	_title.text = VisitCard.title_for(sv) if sv is Dictionary else "A friend's dhaba"
	_status.text = status_for(hs, _earned)
	var mx: int = int(hs.get("max", 0))
	_count.visible = int(hs.get("left", 0)) > 0 or int(hs.get("taps", 0)) > 0
	_count.text = "Helping taps  %d of %d" % [int(hs.get("left", 0)), mx]


## The three hand buttons, one per kind of help, shown while taps are left.
## Each floats on what it helps (Sim.help_targets(): the thing that is ready
## now, else that kind's steady home), kept on screen between the banner and
## the foot, and pushed apart when two would overlap.
func _place_hands() -> void:
	var sim: Variant = Refs.sim
	var left: int = int(Game.visit_help_state().get("left", 0))
	var targets: Array = []
	if not _leaving and left > 0 and sim != null and is_instance_valid(sim) and (sim as Object).has_method("help_targets"):
		targets = (sim as Object).call("help_targets")
	var vp: Vector2 = get_viewport().get_visible_rect().size
	var s: float = minf(1.0, vp.x / DESIGN_W)
	var top: float = _banner.position.y + _banner.size.y * s
	var bottom: float = _foot.position.y
	var half: float = HAND * s * 0.5
	var placed: Array = []          # centres of the hands placed so far
	for i in hands.size():
		var h: Dictionary = hands[i]
		var btn: UiButton = h["btn"]
		var t: Dictionary = {}
		for tv in targets:
			if i < KIND_ORDER.size() and str((tv as Dictionary).get("kind", "")) == str(KIND_ORDER[i]):
				t = tv
				break
		var shown: bool = false
		if not t.is_empty():
			var sp: Vector2 = Fx.screen_point(t["pos"])
			if not sp.is_finite():
				sp = Vector2(vp.x * 0.5, (top + bottom) * 0.5)   # behind the camera: the middle
			var c := Vector2(clampf(sp.x, half + 6.0, vp.x - half - 6.0), clampf(sp.y - half, top + half + 6.0, bottom - half - 6.0))
			# Two hands never overlap: the later one moves down (or up, at the foot).
			for guard in 4:
				var moved := false
				for pv in placed:
					var o: Vector2 = pv
					if absf(c.x - o.x) < half * 2.0 + 6.0 and absf(c.y - o.y) < half * 2.0 + 6.0:
						var down: float = o.y + half * 2.0 + 8.0
						c.y = down if down <= bottom - half - 6.0 else o.y - half * 2.0 - 8.0
						moved = true
				if not moved:
					break
			placed.append(c)
			btn.scale = Vector2(s, s)
			btn.position = c - Vector2(half, half)
			var kind: String = str(t["kind"])
			if str(h["kind"]) != kind:
				btn.set_caption(str(KIND_TEXT.get(kind, "HELP")))
				btn.set_face(KIND_COLOR.get(kind, UiKit.SAFFRON))
			h["kind"] = kind
			h["id"] = t["id"]
			shown = true
		btn.visible = shown
		if not shown:
			h["kind"] = ""


func _on_hand(i: int) -> void:
	if _leaving or i < 0 or i >= hands.size():
		return
	var h: Dictionary = hands[i]
	var sim: Variant = Refs.sim
	if str(h["kind"]) == "" or sim == null or not is_instance_valid(sim):
		return
	if int(Game.visit_help_state().get("left", 0)) <= 0:
		return
	if not bool((sim as Object).call("help", str(h["kind"]), h["id"])):
		return   # a kind this Sim does not know: the tap is not used up
	var btn: UiButton = h["btn"]
	btn.juice()
	var tip: float = Game.visit_help_tap()
	_earned += tip
	if tip > 0.0:
		_float("+₹%s" % Fmt.money(tip), btn.position + Vector2(HAND, 0.0) * btn.scale * 0.5)
	Sfx.play("sale_chime")
	_sig = ""
	_refresh()


## "+₹" rising from a hand.
func _float(text: String, at: Vector2) -> void:
	var l: Label = UiKit.label(text, 34, UiKit.GAIN_LIGHT, 8, UiKit.NOTE_DARK)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(l)
	l.reset_size()
	l.position = at - Vector2(l.size.x * 0.5, 20.0)
	var tw: Tween = l.create_tween().set_parallel(true)
	tw.tween_property(l, "position:y", l.position.y - 90.0, FLOAT_S).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
	tw.tween_property(l, "modulate:a", 0.0, FLOAT_S * 0.5).set_delay(FLOAT_S * 0.5)
	tw.chain().tween_callback(l.queue_free)


func _build() -> void:
	_banner = Control.new()
	_banner.mouse_filter = Control.MOUSE_FILTER_STOP
	add_child(_banner)
	var bp: Panel = UiKit.panel(UiKit.MAROON, 0.0, 0)
	var bsb: StyleBoxFlat = UiKit.box(UiKit.MAROON, 0.0)
	bsb.corner_radius_bottom_left = 26
	bsb.corner_radius_bottom_right = 26
	bsb.border_width_bottom = 5
	bsb.border_color = UiKit.MARIGOLD
	bp.add_theme_stylebox_override("panel", bsb)
	bp.name = "Back"
	_banner.add_child(bp)
	var cap: Label = UiKit.label_in(_banner, "VISITING", Vector2(0, 46), Vector2(DESIGN_W, 30), 20, UiKit.MARIGOLD_PALE)
	cap.name = "Cap"
	_title = UiKit.label_in(_banner, "", Vector2(0, 72), Vector2(DESIGN_W, 48), 32, Color.WHITE,
			HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK)

	for i in HANDS_MAX:
		var hb := UiButton.new("HELP", UiKit.SAFFRON, Vector2(HAND, HAND))
		hb.name = "VisitHand%d" % i
		hb.set_font_sizes(20)
		hb.big_ring = true
		hb.visible = false
		hb.tapped.connect(_on_hand.bind(i))
		add_child(hb)
		hands.append({"btn": hb, "kind": "", "id": null})

	_foot = Control.new()
	_foot.mouse_filter = Control.MOUSE_FILTER_STOP
	add_child(_foot)
	var fp: Panel = UiKit.panel(UiKit.PAPER, 26.0, 4, UiKit.MAROON)
	fp.name = "Back"
	_foot.add_child(fp)
	_status = UiKit.para(_foot, "", Vector2(24, 14), DESIGN_W - 48.0 - 16.0, 22, UiKit.INK_SOFT, 2)
	_status.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_count = UiKit.label_in(_foot, "", Vector2(24, 0), Vector2(BTN.x, BTN.y), 24, UiKit.MAROON)
	back_button = UiButton.new("BACK TO MY DHABA", UiKit.TEAL_DARK, BTN)
	back_button.name = "VisitHudBack"
	back_button.set_font_sizes(22)
	back_button.press_sound = "tap"
	back_button.tapped.connect(_on_back)
	_foot.add_child(back_button)


func _layout() -> void:
	if _banner == null:
		return
	var vp: Vector2 = get_viewport().get_visible_rect().size
	var s: float = minf(1.0, vp.x / DESIGN_W)
	var safe_top: float = 0.0
	var safe_bottom: float = 0.0
	if DisplayServer.get_name() != "headless":
		var win: Vector2 = Vector2(DisplayServer.window_get_size())
		var safe: Rect2 = Rect2(DisplayServer.get_display_safe_area())
		if win.y > 0.0 and safe.size.y > 0.0:
			safe_top = maxf(0.0, safe.position.y) * vp.y / win.y
			safe_bottom = maxf(0.0, win.y - safe.end.y) * vp.y / win.y
	var lift: float = safe_top / s
	_banner.scale = Vector2(s, s)
	_banner.size = Vector2(DESIGN_W, BANNER_H + lift)
	_banner.position = Vector2((vp.x - DESIGN_W * s) * 0.5, 0.0)
	(_banner.get_node("Back") as Control).position = Vector2.ZERO
	(_banner.get_node("Back") as Control).size = _banner.size
	(_banner.get_node("Cap") as Control).position.y = 12.0 + lift
	_title.position.y = 38.0 + lift
	var foot_h: float = 14.0 + 64.0 + BTN.y + 22.0
	var foot_w: float = DESIGN_W - 16.0
	_foot.scale = Vector2(s, s)
	_foot.size = Vector2(foot_w, foot_h)
	_foot.position = Vector2((vp.x - foot_w * s) * 0.5, vp.y - safe_bottom - (foot_h + 10.0) * s)
	(_foot.get_node("Back") as Control).position = Vector2.ZERO
	(_foot.get_node("Back") as Control).size = _foot.size
	var y: float = 14.0 + 64.0
	_count.position = Vector2(foot_w * 0.5 - BTN.x - 8.0, y)
	back_button.position = Vector2(foot_w * 0.5 + 8.0, y)


func _on_back() -> void:
	back_button.juice()
	leave()
