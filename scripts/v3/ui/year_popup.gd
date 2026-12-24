extends Control
## Year one, Stage 1 (17 Dec 2026): the month card. UiRoot creates it on the
## popup layer and opens it with open_year(mode) as popup "year" (50 % dim;
## the X or an outside tap closes it).
## (No class_name: UiRoot preloads it, like the GIFT card.)
## Mode "goals" (the HUD's month chip):
##  - Header (maroon): the month's name and the X; under it "Month n of 12"
##    and the festival's title.
##  - One row per goal of Game.year_state(): a tick (green once met), the
##    goal's text and its progress ("12/25"); a pay goal has PAY with its
##    price (Game.year_pay) until paid; a bonus goal (Stage 2) has DECIDE
##    (signal decide: UiRoot opens the TEAM card's festival bonus).
##  - "Played this month: n min"; once every goal is met, CLOSE THE BOOKS
##    turns the card to the hisaab.
## Mode "hisaab" (Rani's month-end books; also opened by MunshiNotes once
## the month's goals are met):
##  - Header "<MONTH> KA HISAAB", Rani's face and her line for the month.
##  - Time played, money earned, bills paid, festival guests.
##  - START <NEXT MONTH> (CONTINUE past the data): Game.year_close_month(),
##    then started(next month's number) and the card closes.
## Signals: close_pressed (X), started(month).

signal close_pressed
signal started(month: int)
## Stage 2: DECIDE on a "bonus" goal (UiRoot opens the TEAM card's bonus);
## Stage 3: TEAM on a "kept" goal (kind "kept": the TEAM card).
signal decide(kind: String)
## Stage 5: MOVE on the "moved" goal (kind "moved": the BUILD panel's move row)
## and OLD DHABA in the action button's place while a month is not done and
## the branch runs (kind "branch": the old dhaba's card).
var branch_button: UiButton
## Stage 4: the header's IZZAT button (visible once Izzat is open).
var izzat_button: UiButton

const DESIGN := Vector2(600, 760)
const HEAD_H := 92.0
const PAD := 30.0
const ROW_H := 104.0
const ROWS_Y := 176.0
## Stage 3 (17 Dec): more than COMPACT_FROM goals use COMPACT_ROW_H rows, and
## the card grows below its goals (July has six; May's four overlapped the foot).
const COMPACT_FROM := 5
const COMPACT_ROW_H := 88.0
const ROW_GAP := 12.0
const DONE_FILL := Color(0.86, 0.96, 0.82)
const DONE_EDGE := Color(0.55, 0.78, 0.5)

var close_button: UiButton
var action_button: UiButton
var mode: String = "goals"

var _body: Control
var _title: Label
var _sub: Label
var _rows_root: Control
var _rows: Array = []        # [{panel, sb, tick, ring, text, prog, pay, id}]
var _foot: Label
var _his_root: Control
var _his_line: Label
var _his_vals: Array = []    # [Label] x 4
var _sig: String = ""


func _init() -> void:
	visible = false
	mouse_filter = Control.MOUSE_FILTER_IGNORE


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_build()
	get_viewport().size_changed.connect(_layout)
	UiKit.gconnect("year_changed", _on_year_changed)
	UiKit.gconnect("cash_changed", _on_cash)
	_layout()


func open(m: String = "goals") -> void:
	mode = m if m in ["goals", "hisaab"] else "goals"
	_sig = ""
	refresh()
	UiKit.kill_fade(self)
	visible = true
	modulate.a = 1.0
	if OS.is_debug_build():
		var st: Dictionary = _state()
		print("[ui] year card (%s): month %d %s, goals %d/%d" % [mode, int(st.get("month", 0)), str(st.get("name", "")),
				int(st.get("met", 0)), int(st.get("total", 0))])


func close() -> void:
	if visible:
		UiKit.fade(self, 0.0, 0.1)


func is_open() -> bool:
	return visible and modulate.a > 0.0


static func _state() -> Dictionary:
	var v: Variant = UiKit.gcall("year_state", [], {})
	return v if v is Dictionary else {}


## Stage 3: the card's height now (DESIGN.y, or taller for many goals).
var _h: float = DESIGN.y
var _card: Panel = null
var _row_h: float = ROW_H


func _build() -> void:
	_body = Control.new()
	_body.mouse_filter = Control.MOUSE_FILTER_STOP
	_body.size = DESIGN
	add_child(_body)
	var card: Panel = UiKit.panel(UiKit.PAPER, 26.0, 4, UiKit.MAROON)
	_body.add_child(card)
	UiKit.place(card, Vector2.ZERO, DESIGN)
	_card = card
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
	_title = UiKit.label_in(head, "", Vector2(70, 12), Vector2(DESIGN.x - 140.0, 64), 32, Color.WHITE,
			HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK)
	_title.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	close_button = UiKit.close_button(52.0)
	close_button.position = Vector2(DESIGN.x - 68.0, (HEAD_H - 52.0) * 0.5)
	close_button.tapped.connect(_on_close)
	head.add_child(close_button)
	# Stage 4: IZZAT (the perks card), left of the title, once Izzat is open.
	izzat_button = UiButton.new("IZZAT", UiKit.MARIGOLD, Vector2(128, 56))
	izzat_button.name = "IzzatButton"
	izzat_button.set_font_sizes(20)
	izzat_button.position = Vector2(16, (HEAD_H - 56.0) * 0.5)
	izzat_button.visible = false
	izzat_button.tapped.connect(func() -> void: decide.emit("izzat"))
	head.add_child(izzat_button)
	_sub = UiKit.label_in(_body, "", Vector2(20, HEAD_H + 18.0), Vector2(DESIGN.x - 40.0, 56), 23,
			UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_CENTER, 0, UiKit.INK, "body")
	_sub.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	_sub.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_rows_root = Control.new()
	_rows_root.name = "Goals"
	_rows_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_body.add_child(_rows_root)
	UiKit.place(_rows_root, Vector2.ZERO, DESIGN)
	_foot = UiKit.label_in(_body, "", Vector2(20, DESIGN.y - 90.0 - 44.0 - 50.0), Vector2(DESIGN.x - 40.0, 40), 22,
			UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_CENTER, 0, UiKit.INK, "body")
	_foot.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	_build_hisaab()
	action_button = UiButton.new("", UiKit.SAFFRON, Vector2(440, 90))
	action_button.name = "YearAction"
	action_button.set_font_sizes(28)
	action_button.big_ring = true
	action_button.position = Vector2((DESIGN.x - 440.0) * 0.5, DESIGN.y - 90.0 - 44.0)
	action_button.tapped.connect(_on_action)
	_body.add_child(action_button)
	branch_button = UiButton.new("THE OLD DHABA", UiKit.TEAL, Vector2(360, 76))
	branch_button.name = "BranchButton"
	branch_button.set_font_sizes(24)
	branch_button.position = Vector2((DESIGN.x - 360.0) * 0.5, DESIGN.y - 76.0 - 50.0)
	branch_button.visible = false
	branch_button.tapped.connect(func() -> void: decide.emit("branch"))
	_body.add_child(branch_button)


func _build_hisaab() -> void:
	_his_root = Control.new()
	_his_root.name = "Hisaab"
	_his_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_body.add_child(_his_root)
	UiKit.place(_his_root, Vector2.ZERO, DESIGN)
	var face: Control = NarratorFace.make(104.0)
	face.position = Vector2(PAD, HEAD_H + 24.0)
	_his_root.add_child(face)
	var bubble: Panel = UiKit.panel(UiKit.CARD, 18.0, 3, UiKit.CARD.darkened(0.16))
	bubble.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_his_root.add_child(bubble)
	UiKit.place(bubble, Vector2(PAD + 120.0, HEAD_H + 18.0), Vector2(DESIGN.x - PAD * 2.0 - 120.0, 150))
	_his_line = UiKit.label_in(bubble, "", Vector2(16, 10), Vector2(DESIGN.x - PAD * 2.0 - 152.0, 130), 22,
			UiKit.INK, HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, "body")
	_his_line.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	_his_line.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_his_line.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	var names: Array = ["Time played", "Money earned", "Bills paid", "Festival guests"]
	for k in names.size():
		var y: float = HEAD_H + 196.0 + float(k) * 78.0
		var row: Panel = UiKit.panel(UiKit.CARD, 16.0, 3, UiKit.CARD.darkened(0.16))
		row.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_his_root.add_child(row)
		UiKit.place(row, Vector2(PAD, y), Vector2(DESIGN.x - PAD * 2.0, 66))
		var nl: Label = UiKit.label_in(row, str(names[k]), Vector2(20, 0), Vector2(300, 66), 24, UiKit.INK,
				HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, "body")
		nl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		var v: Label = UiKit.label_in(row, "", Vector2(DESIGN.x - PAD * 2.0 - 240.0, 0), Vector2(220, 66), 26,
				UiKit.MAROON, HORIZONTAL_ALIGNMENT_RIGHT)
		v.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		v.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
		_his_vals.append(v)


## Stage 3: the card's height, its foot and its button for `n` goal rows
## (n < 0: the hisaab, always DESIGN.y).
func _fit_height(n: int) -> void:
	_row_h = COMPACT_ROW_H if n >= COMPACT_FROM else ROW_H
	var h: float = DESIGN.y
	var foot_y: float = DESIGN.y - 90.0 - 44.0 - 50.0
	if n > 0:
		var rows_end: float = ROWS_Y + float(n) * (_row_h + ROW_GAP) - ROW_GAP
		foot_y = maxf(foot_y, rows_end + 16.0)
		h = maxf(DESIGN.y, foot_y + 50.0 + 90.0 + 44.0)
	_h = h
	_body.size = Vector2(DESIGN.x, h)
	if _card != null:
		_card.size = Vector2(DESIGN.x, h)
	_foot.position.y = foot_y
	action_button.position.y = h - 90.0 - 44.0
	branch_button.position.y = h - 76.0 - 50.0
	_layout()


## One row per goal.
func _build_rows(goals: Array) -> void:
	for r in _rows:
		((r as Dictionary)["panel"] as Node).queue_free()
	_rows.clear()
	_fit_height(goals.size())
	var rh: float = _row_h
	for k in goals.size():
		var g: Dictionary = goals[k]
		var w: float = DESIGN.x - PAD * 2.0
		var p: Panel = UiKit.panel(UiKit.CARD, 16.0, 3, UiKit.CARD.darkened(0.16))
		p.name = "Goal%d" % (k + 1)
		p.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_rows_root.add_child(p)
		UiKit.place(p, Vector2(PAD, ROWS_Y + float(k) * (rh + ROW_GAP)), Vector2(w, rh))
		var ring: Panel = UiKit.panel(Color.WHITE, 22.0, 4, UiKit.CARD.darkened(0.3))
		ring.mouse_filter = Control.MOUSE_FILTER_IGNORE
		p.add_child(ring)
		UiKit.place(ring, Vector2(18, (rh - 44.0) * 0.5), Vector2(44, 44))
		var tick := UiIcon.new("check", Vector2(44, 44), Color.WHITE, UiKit.GAIN)
		tick.pad = 0.22
		tick.position = Vector2(18, (rh - 44.0) * 0.5)
		tick.visible = false
		p.add_child(tick)
		var txt: Label = UiKit.label_in(p, "", Vector2(78, 8), Vector2(w - 78.0 - 170.0, rh - 16.0), 23, UiKit.INK,
				HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, "body")
		txt.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
		txt.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		txt.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		var prog: Label = UiKit.label_in(p, "", Vector2(w - 170.0, 0), Vector2(150, rh), 26, UiKit.MAROON,
				HORIZONTAL_ALIGNMENT_RIGHT)
		prog.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		prog.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
		var pay: UiButton = null
		if str(g.get("kind", "")) in ["bonus", "kept", "partners", "hotel", "rooms", "moved"]:
			# Stage 3: a "kept" goal's TEAM opens the TEAM card (the job offer);
			# Stage 4: "partners" TEAM too, "hotel" / "rooms" HOTEL (the hotel card).
			var gk: String = str(g.get("kind", ""))
			var cap: String = "DECIDE" if gk == "bonus" else ("HOTEL" if gk in ["hotel", "rooms"] else ("MOVE" if gk == "moved" else "TEAM"))
			pay = UiButton.new(cap, UiKit.SAFFRON, Vector2(150, 76))
			pay.name = cap.capitalize() + str(k + 1)
			pay.set_font_sizes(22)
			pay.position = Vector2(w - 166.0, (rh - 76.0) * 0.5)
			pay.tapped.connect(func() -> void: decide.emit(gk))
			p.add_child(pay)
		elif str(g.get("kind", "")) == "pay":
			pay = UiButton.new("PAY", UiKit.SAFFRON, Vector2(150, 76))
			pay.name = "Pay%d" % (k + 1)
			pay.set_font_sizes(22)
			pay.position = Vector2(w - 166.0, (rh - 76.0) * 0.5)
			var gid: String = str(g.get("id", ""))
			pay.tapped.connect(func() -> void: _on_pay(gid, pay))
			p.add_child(pay)
		_rows.append({"panel": p, "sb": p.get_theme_stylebox("panel"), "tick": tick, "ring": ring, "text": txt,
				"prog": prog, "pay": pay, "id": str(g.get("id", ""))})


## Re-reads Game.year_state() (and the hisaab numbers in that mode).
func refresh() -> void:
	var st: Dictionary = _state()
	if not bool(st.get("on", false)):
		return
	var gv: Variant = st.get("goals", [])
	var goals: Array = gv if gv is Array else []
	var hisaab: bool = mode == "hisaab"
	_rows_root.visible = not hisaab
	_foot.visible = not hisaab
	_his_root.visible = hisaab
	var nm: String = str(st.get("name", ""))
	if hisaab:
		izzat_button.visible = false
		branch_button.visible = false
		if _h != DESIGN.y:
			_sig = ""
			_fit_height(-1)
		_refresh_hisaab(st)
		return
	_title.text = nm if nm != "" else tr("THE YEAR")
	izzat_button.visible = bool((UiKit.gcall("izzat_state", [], {}) as Dictionary).get("on", false))
	var sub: String = tr("Month {n} of 12").replace("{n}", str(int(st.get("month", 0))))
	if str(st.get("festival_title", "")) != "":
		sub += "  ·  " + str(st["festival_title"])
	if bool(st.get("past_data", false)):
		sub = tr("The next months are on their way.")
	_sub.text = sub
	var sig: String = str(goals.size()) + "|" + nm
	if sig != _sig:
		_sig = sig
		_build_rows(goals)
	for k in mini(goals.size(), _rows.size()):
		var g: Dictionary = goals[k]
		var r: Dictionary = _rows[k]
		var done: bool = bool(g.get("done", false))
		var kind: String = str(g.get("kind", ""))
		var text: String = tr(str(g.get("text", ""))).replace("{n}", str(int(g.get("n", 0)))) \
				.replace("{name}", str(g.get("name", "")))
		(r["text"] as Label).text = text
		(r["tick"] as Control).visible = done
		(r["ring"] as Control).visible = not done
		var sb: StyleBoxFlat = r["sb"]
		sb.bg_color = DONE_FILL if done else UiKit.CARD
		sb.border_color = DONE_EDGE if done else UiKit.CARD.darkened(0.16)
		var prog: Label = r["prog"]
		var pay: UiButton = r["pay"]
		if kind in ["bonus", "kept", "hotel", "moved"]:
			prog.visible = done
			prog.text = tr("DONE")
			if pay != null:
				pay.visible = not done
		elif kind in ["partners", "rooms"]:
			# Stage 4: progress beside the button while it is not done
			prog.visible = done
			prog.text = "%d/%d" % [int(g.get("have", 0)), int(g.get("need", 1))]
			if pay != null:
				pay.visible = not done
		elif kind == "pay":
			prog.visible = done
			prog.text = tr("PAID")
			if pay != null:
				pay.visible = not done
				pay.set_cost(Fmt.price(float(g.get("cost", 0.0))))
				pay.set_affordable(bool(g.get("can_pay", false)))
		else:
			prog.visible = true
			prog.text = "%d/%d" % [int(g.get("have", 0)), int(g.get("need", 1))]
			prog.add_theme_color_override("font_color", UiKit.GAIN if done else UiKit.MAROON)
	var mins: int = int(float(st.get("play_s", 0.0)) / 60.0)
	_foot.text = tr("Played this month: {n} min").replace("{n}", str(mins))
	var month_done: bool = bool(st.get("done", false))
	action_button.visible = month_done
	branch_button.visible = not month_done and bool(UiKit.gcall("branch_on", [], false))
	action_button.set_caption(tr("CLOSE THE BOOKS"))


func _refresh_hisaab(st: Dictionary) -> void:
	var h: Variant = UiKit.gcall("year_hisaab", [], {})
	var hd: Dictionary = h if h is Dictionary else {}
	_title.text = tr("{m} KA HISAAB").replace("{m}", str(hd.get("name", st.get("name", ""))))
	_sub.text = ""
	_his_line.text = tr(str(hd.get("line", "")))
	var mins: int = int(round(float(hd.get("play_s", 0.0)) / 60.0))
	(_his_vals[0] as Label).text = tr("{n} min").replace("{n}", str(mins))
	(_his_vals[1] as Label).text = Fmt.money(float(hd.get("earned", 0.0)))
	(_his_vals[2] as Label).text = str(int(hd.get("sales", 0)))
	(_his_vals[3] as Label).text = str(int(hd.get("guests", 0)))
	var nx: String = str(hd.get("next", ""))
	action_button.visible = bool(st.get("done", false))
	action_button.set_caption(tr("START {m}").replace("{m}", nx) if nx != "" else tr("CONTINUE"))


func _layout() -> void:
	var vp: Vector2 = get_viewport().get_visible_rect().size
	var sz := Vector2(DESIGN.x, _h)
	var s: float = UiKit.fit_scale(get_viewport(), sz, Vector2(40, 80))
	_body.scale = Vector2(s, s)
	_body.position = ((vp - sz * s) * 0.5).round()


func _on_year_changed(_v: Variant = null) -> void:
	if is_open():
		refresh()


func _on_cash(_c: Variant = null) -> void:
	if is_open() and mode == "goals":
		refresh()


func _on_close() -> void:
	close_button.juice()
	close_pressed.emit()


func _on_pay(id: String, b: UiButton) -> void:
	if b == null or not b.visible:
		return
	if not bool(UiKit.gcall("year_pay", [id], false)):
		b.deny()
		refresh()
		return
	b.juice()
	refresh()


func _on_action() -> void:
	if not action_button.visible:
		return
	if mode == "goals":
		action_button.juice()
		mode = "hisaab"
		refresh()
		return
	var rec: Variant = UiKit.gcall("year_close_month", [], {})
	if not (rec is Dictionary) or (rec as Dictionary).is_empty():
		action_button.deny()
		refresh()
		return
	action_button.juice()
	started.emit(int(UiKit.gcall("year_month", [], 0)))
