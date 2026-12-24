extends Control
## Year one, Stage 1 (17 Dec 2026): the month chip on the HUD. Hud places it
## under the bottleneck meter (x 12; the festival button moves under it) and
## shows it while the year runs (Game.year_on(), after the tutorial). A
## maroon pill with a marigold edge: the month's name ("APRIL") and
## "GOALS 1/3" (or "BOOKS READY" once every goal is met, "MY JOURNEY" past
## the data). A red "!" while the hisaab waits or a pay goal is affordable.
## A tap, when the gate allows "year_chip", emits pressed() (UiRoot opens the
## goals card, or the hisaab card once the month is done).
## (No class_name: Hud preloads it.)

signal pressed()

const SIZE := Vector2(178, 66)
const POLL_S := 1.0

## (id: String) -> bool: Hud's gate (UiRoot.can_press).
var gate: Callable = Callable()

var _btn: UiButton
var _month_lbl: Label
var _sub: Label
var _badge: UiIcon
var _poll: float = 0.0
var _sig: String = ""


func _init() -> void:
	custom_minimum_size = SIZE
	size = SIZE
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_btn = UiButton.new("", UiKit.MAROON, SIZE)
	_btn.name = "YearFace"
	_btn.radius = 18.0
	_btn.lip_px = 5.0
	_btn.tapped.connect(_on_tapped)
	add_child(_btn)
	var edge := Panel.new()
	edge.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var sb: StyleBoxFlat = UiKit.box(Color(0, 0, 0, 0), 18.0)
	sb.set_border_width_all(3)
	sb.border_color = UiKit.MARIGOLD
	edge.add_theme_stylebox_override("panel", sb)
	UiKit.place(edge, Vector2.ZERO, SIZE - Vector2(0, 5))
	add_child(edge)
	var cal := UiIcon.new("clock", Vector2(34, 34), UiKit.MARIGOLD)
	cal.position = Vector2(10, 13)
	cal.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(cal)
	_month_lbl = UiKit.label_in(self, "", Vector2(50, 4), Vector2(SIZE.x - 58.0, 32), 25, Color.WHITE,
			HORIZONTAL_ALIGNMENT_LEFT, 4, UiKit.MAROON_DARK)
	_month_lbl.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	_sub = UiKit.label_in(self, "", Vector2(50, 33), Vector2(SIZE.x - 58.0, 24), 17, UiKit.MARIGOLD_PALE,
			HORIZONTAL_ALIGNMENT_LEFT, 3, UiKit.MAROON_DARK)
	_sub.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	_badge = UiIcon.new("excl", Vector2(26, 26), Color.WHITE, UiKit.BADGE_RED)
	_badge.pad = 0.25
	_badge.position = Vector2(SIZE.x - 18.0, -8)
	_badge.visible = false
	add_child(_badge)
	set_process(true)


func _ready() -> void:
	UiKit.gconnect("year_changed", refresh)
	UiKit.gconnect("cash_changed", _on_cash)
	refresh()


## The pill (the coach-hand / anchor target).
func face() -> Control:
	return _btn


static func _state() -> Dictionary:
	var v: Variant = UiKit.gcall("year_state", [], {})
	return v if v is Dictionary else {}


## Re-reads Game.year_state(): name, goals count, the "!".
func refresh(_v: Variant = null) -> void:
	var st: Dictionary = _state()
	if not bool(st.get("on", false)):
		return
	var nm: String = str(st.get("name", ""))
	var sub: String = ""
	var alert: bool = false
	if bool(st.get("past_data", false)):
		# (Stage 5: past March the chip opens the year review)
		nm = tr("MY JOURNEY")
		sub = tr("THE YEAR")
	elif bool(st.get("done", false)):
		sub = tr("BOOKS READY")
		alert = true
	else:
		sub = tr("GOALS {a}/{b}").replace("{a}", str(int(st.get("met", 0)))).replace("{b}", str(int(st.get("total", 0))))
		var gv: Variant = st.get("goals", [])
		if gv is Array:
			for g in (gv as Array):
				if g is Dictionary and bool((g as Dictionary).get("can_pay", false)):
					alert = true
	# "SEPTEMBER" and "MY JOURNEY" do not fit at the full size
	_month_lbl.add_theme_font_size_override("font_size", 25 if nm.length() <= 8 else 20)
	var sig: String = "%s|%s|%s" % [nm, sub, str(alert)]
	if sig == _sig:
		return
	_sig = sig
	_month_lbl.text = nm
	_sub.text = sub
	_badge.visible = alert


func _on_cash(_c: Variant = null) -> void:
	_poll = maxf(_poll, POLL_S - 0.25)


func _process(delta: float) -> void:
	if not is_visible_in_tree():
		return
	_poll += delta
	if _poll >= POLL_S:
		_poll = 0.0
		refresh()


func _on_tapped() -> void:
	if gate.is_valid() and not bool(gate.call("year_chip")):
		return
	_btn.juice()
	pressed.emit()
