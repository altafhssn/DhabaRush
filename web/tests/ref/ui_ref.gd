## Godot 4.7.2 reference values for web/tests/ui_test.js (2D/UI layer).
##
## Needs the game's theme font, so it runs inside a scratch copy of the project
## settings (no autoloads) that has the fonts imported:
##   P=<scratch>/uiproj; mkdir -p $P/ui $P/assets/fonts
##   cp ui/main_font.tres $P/ui/; cp assets/fonts/*.ttf assets/fonts/*.ttf.import $P/assets/fonts/
##   project.godot = the game's minus [autoload], [editor_plugins], [internationalization],
##                   run/main_scene, boot_splash/image, config/icon
##   (cd $P && HOME=<scratch> Godot --headless --import)
##   (cd $P && HOME=<scratch> REF_OUT=<repo>/web/tests/ref/ui_ref.json Godot --headless --script <repo>/web/tests/ref/ui_ref.gd)
##
## Every case records its parameters next to Godot's result, so ui_test.js
## replays the cases from the JSON alone.
extends SceneTree

const FONT_DIR := "res://assets/fonts/"
var _frame := 0
var _out := {}
var _fonts := {}
var _built := {}
var _log: Array = []
var _steps: Array = []
var _step_i := 0


class LogCtl extends Control:
	var tag := ""
	var log: Array
	func _gui_input(e: InputEvent) -> void:
		log.append(["_gui_input", tag, _ev(e)])
	static func _ev(e: InputEvent) -> String:
		if e is InputEventMouseButton:
			var m := e as InputEventMouseButton
			return "mb%d%s@%d,%d" % [m.button_index, "+" if m.pressed else "-", roundi(m.position.x), roundi(m.position.y)]
		if e is InputEventMouseMotion:
			var mm := e as InputEventMouseMotion
			return "mm@%d,%d" % [roundi(mm.position.x), roundi(mm.position.y)]
		if e is InputEventScreenTouch:
			var t := e as InputEventScreenTouch
			return "st%d%s@%d,%d" % [t.index, "+" if t.pressed else "-", roundi(t.position.x), roundi(t.position.y)]
		if e is InputEventScreenDrag:
			var d := e as InputEventScreenDrag
			return "sd%d@%d,%d" % [d.index, roundi(d.position.x), roundi(d.position.y)]
		return e.get_class()


class LogNode extends Node:
	var tag := ""
	var log: Array
	var handle_touch := false
	func _input(e: InputEvent) -> void:
		log.append(["_input", tag, LogCtl._ev(e)])
	func _unhandled_input(e: InputEvent) -> void:
		log.append(["_unhandled_input", tag, LogCtl._ev(e)])
		if handle_touch and e is InputEventScreenTouch:
			get_viewport().set_input_as_handled()


func _process(_delta: float) -> bool:
	_frame += 1
	if _frame == 1:
		_make_fonts()
		_fonts_out()
		_strings_out()
		_paragraphs_out()
		_build_layout()
		_build_containers()
		_build_labels()
		_build_misc()
		_build_input()
	elif _frame == 4:
		_read_layout()
		_read_containers()
		_read_labels()
		_read_misc()
		# Only the input test's own layer may take events from here on.
		for n in root.get_children():
			if n is CanvasLayer and (n as CanvasLayer).layer != 2:
				(n as CanvasLayer).visible = false
	elif _frame >= 6 and _step_i < _steps.size():
		_do_step(_steps[_step_i])
		_step_i += 1
	elif _frame >= 6 and _step_i >= _steps.size() and not _out.has("input"):
		_out["input"] = {"steps": _steps_json(), "log": _log, "final_xform": [root.get_final_transform().x.x, root.get_final_transform().origin.x], "window": v2(Vector2(root.size))}
		_write()
		quit()
	return false


func _write() -> void:
	var path := OS.get_environment("REF_OUT")
	if path == "":
		path = "ui_ref.json"
	var f := FileAccess.open(path, FileAccess.WRITE)
	f.store_string(JSON.stringify(_out, " ", false))
	f.close()
	print("wrote ", path)


static func v2(v: Vector2) -> Array:
	return [v.x, v.y]


static func r2(r: Rect2) -> Array:
	return [r.position.x, r.position.y, r.size.x, r.size.y]


# ================================================================ fonts
func _ff(file: String) -> Font:
	return load(FONT_DIR + file) as Font


func _make_fonts() -> void:
	var main: FontVariation = load("res://ui/main_font.tres") as FontVariation
	_fonts["bold"] = main
	var body := FontVariation.new()
	body.base_font = main.base_font
	body.fallbacks = main.fallbacks
	body.variation_opentype = {2003265652: 500}
	_fonts["body"] = body
	var metric := FontVariation.new()
	metric.base_font = main.base_font
	metric.variation_opentype = {2003265652: 560}
	_fonts["metric"] = metric
	_fonts["plain"] = main.base_font
	var spaced := FontVariation.new()
	spaced.base_font = main.base_font
	spaced.variation_opentype = {2003265652: 800}
	spaced.spacing_glyph = 10
	_fonts["spaced"] = spaced


func _fonts_out() -> void:
	var m := {}
	for k in _fonts:
		var f: Font = _fonts[k]
		var rows := []
		for s in [10, 12, 14, 16, 17, 18, 20, 21, 23, 24, 25, 28, 31, 32, 40, 48, 64, 96]:
			rows.append([s, f.get_ascent(s), f.get_descent(s), f.get_height(s)])
		m[k] = rows
	_out["font_metrics"] = m


const STRINGS := ["Hello", "Hello World", "LEVEL UP", "₹1,250", "12:05", "Chai · Coffee (Lv 25)",
	"ढाबा रश", "राजस्थानी ढाबा · होटल", "WWW", "iiii", "The quick brown fox jumps over the lazy dog",
	"+₹16.30", "›", "AVATAR", "Tea", "T.V.", "1/3", "50%", "x", " ", "a b", "MAX"]


func _strings_out() -> void:
	var rows := []
	for fk in ["bold", "body", "plain", "spaced"]:
		var f: Font = _fonts[fk]
		for t in STRINGS:
			for s in [12, 14, 16, 18, 20, 22, 24, 28, 32, 40]:
				var sz := f.get_string_size(t, HORIZONTAL_ALIGNMENT_LEFT, -1, s)
				rows.append([fk, t, s, sz.x, sz.y])
	_out["strings"] = rows
	var ml := []
	for c in [["body", "The quick brown fox jumps over the lazy dog and keeps running", 20, 200.0],
			["body", "The quick brown fox jumps over the lazy dog and keeps running", 18, 330.0],
			["bold", "A", 24, 300.0], ["bold", "Two lines\nexactly", 22, 400.0]]:
		var sz: Vector2 = (_fonts[c[0]] as Font).get_multiline_string_size(c[1], HORIZONTAL_ALIGNMENT_LEFT, c[3], c[2])
		ml.append({"font": c[0], "text": c[1], "size": c[2], "width": c[3], "result": v2(sz)})
	_out["multiline"] = ml


func _paragraphs_out() -> void:
	var rows := []
	var flags := TextServer.BREAK_MANDATORY | TextServer.BREAK_WORD_BOUND | TextServer.BREAK_ADAPTIVE
	for c in [["body", "Hire a waiter to carry orders to the tables", 20, 260.0],
			["body", "Hire a waiter to carry orders to the tables", 20, 120.0],
			["body", "Short", 20, 300.0],
			["bold", "Supercalifragilistic word", 24, 120.0],
			["body", "One\nTwo three four", 18, 400.0],
			["body", "चाय बनाने वाला नया कारीगर रखो", 20, 150.0]]:
		var p := TextParagraph.new()
		p.width = c[3]
		p.break_flags = flags
		p.add_string(c[1], _fonts[c[0]], c[2])
		rows.append({"font": c[0], "text": c[1], "size": c[2], "width": c[3], "lines": p.get_line_count(), "psize": v2(p.get_size())})
	_out["paragraphs"] = rows
	var tl_rows := []
	for c in [["bold", "BOTTLENECK: WAITERS", 22, 200.0, HORIZONTAL_ALIGNMENT_CENTER, TextServer.OVERRUN_TRIM_ELLIPSIS],
			["bold", "OK", 22, 200.0, HORIZONTAL_ALIGNMENT_CENTER, TextServer.OVERRUN_TRIM_ELLIPSIS]]:
		var tl := TextLine.new()
		tl.add_string(c[1], _fonts[c[0]], c[2])
		tl.width = c[3]
		tl.alignment = c[4]
		tl.text_overrun_behavior = c[5]
		tl_rows.append({"font": c[0], "text": c[1], "size": c[2], "width": c[3], "align": c[4], "overrun": c[5],
				"tsize": v2(tl.get_size()), "ascent": tl.get_line_ascent()})
	_out["textlines"] = tl_rows


# ================================================================ Control layout
var _lay_parent: Control
var _lay_cases: Array = []


func _build_layout() -> void:
	var holder := CanvasLayer.new()
	root.add_child(holder)
	_lay_parent = Control.new()
	_lay_parent.position = Vector2(0, 0)
	_lay_parent.size = Vector2(400, 300)
	holder.add_child(_lay_parent)
	# Every preset, PRESET_MODE_MINSIZE / KEEP_SIZE, margin 0 / 5.
	for p in 16:
		for mode in [Control.PRESET_MODE_MINSIZE, Control.PRESET_MODE_KEEP_SIZE]:
			for margin in [0, 5]:
				var c := Control.new()
				c.custom_minimum_size = Vector2(50, 40)
				_lay_parent.add_child(c)
				c.size = Vector2(80, 60)
				c.position = Vector2(10, 20)
				c.set_anchors_and_offsets_preset(p, mode, margin)
				_lay_cases.append({"kind": "preset", "preset": p, "mode": mode, "margin": margin, "node": c})
	# set_anchors_preset only (keeps offsets).
	for p in [Control.PRESET_FULL_RECT, Control.PRESET_CENTER, Control.PRESET_BOTTOM_RIGHT, Control.PRESET_TOP_WIDE]:
		var c := Control.new()
		_lay_parent.add_child(c)
		c.size = Vector2(80, 60)
		c.position = Vector2(10, 20)
		c.set_anchors_preset(p)
		_lay_cases.append({"kind": "anchors_only", "preset": p, "node": c})
	# Size below the minimum is clamped.
	var cm := Control.new()
	cm.custom_minimum_size = Vector2(120, 90)
	_lay_parent.add_child(cm)
	cm.size = Vector2(10, 10)
	_lay_cases.append({"kind": "min_clamp", "node": cm})
	# Grow directions: right-anchored, too small for its minimum.
	for g in [Control.GROW_DIRECTION_BEGIN, Control.GROW_DIRECTION_END, Control.GROW_DIRECTION_BOTH]:
		var c := Control.new()
		_lay_parent.add_child(c)
		c.anchor_left = 1.0
		c.anchor_right = 1.0
		c.anchor_top = 0.5
		c.anchor_bottom = 0.5
		c.offset_left = -40
		c.offset_right = -20
		c.offset_top = -10
		c.offset_bottom = 10
		c.grow_horizontal = g
		c.grow_vertical = g
		c.custom_minimum_size = Vector2(60, 50)
		_lay_cases.append({"kind": "grow", "grow": g, "node": c})
	# Full rect set while outside the tree, then added.
	var o := Control.new()
	var oc := Control.new()
	o.add_child(oc)
	oc.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	o.size = Vector2(150, 70)
	_lay_parent.add_child(o)
	_lay_cases.append({"kind": "outside_full", "node": oc})
	# Transforms: pivot, scale, rotation.
	var t := Control.new()
	_lay_parent.add_child(t)
	t.position = Vector2(100, 50)
	t.size = Vector2(80, 40)
	t.pivot_offset = Vector2(40, 20)
	t.scale = Vector2(1.5, 0.5)
	t.rotation = 0.3
	var tc := Control.new()
	t.add_child(tc)
	tc.position = Vector2(10, 5)
	tc.size = Vector2(20, 10)
	_lay_cases.append({"kind": "xform", "node": t, "child": tc})
	# Control under a Node2D anchors to a zero rect.
	var n2 := Node2D.new()
	n2.position = Vector2(30, 40)
	_lay_parent.add_child(n2)
	var c2 := Control.new()
	n2.add_child(c2)
	c2.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_lay_cases.append({"kind": "under_node2d", "node": c2})


func _read_layout() -> void:
	var rows := []
	for e in _lay_cases:
		var c: Control = e["node"]
		var r := {}
		for k in e:
			if k != "node" and k != "child":
				r[k] = e[k]
		r["anchors"] = [c.anchor_left, c.anchor_top, c.anchor_right, c.anchor_bottom]
		r["offsets"] = [c.offset_left, c.offset_top, c.offset_right, c.offset_bottom]
		r["position"] = v2(c.position)
		r["size"] = v2(c.size)
		r["global_rect"] = r2(c.get_global_rect())
		if e["kind"] == "xform":
			var ch: Control = e["child"]
			var xf := ch.get_global_transform()
			r["child_xform"] = [xf.x.x, xf.x.y, xf.y.x, xf.y.y, xf.origin.x, xf.origin.y]
			r["child_global_rect"] = r2(ch.get_global_rect())
			r["child_global_position"] = v2(ch.global_position)
		rows.append(r)
	# Parent resize: anchored children follow synchronously.
	_lay_parent.size = Vector2(500, 360)
	var after := []
	for e in _lay_cases:
		if e["kind"] == "preset" and e["mode"] == Control.PRESET_MODE_KEEP_SIZE and e["margin"] == 5:
			after.append({"preset": e["preset"], "position": v2((e["node"] as Control).position), "size": v2((e["node"] as Control).size)})
	_out["layout"] = rows
	_out["layout_resized"] = after


# ================================================================ containers
var _cont: Array = []


func _box_kids(box: BoxContainer, specs: Array) -> Array:
	var kids := []
	for s in specs:
		var c := Control.new()
		c.custom_minimum_size = Vector2(s[0], s[1])
		c.size_flags_horizontal = s[2]
		c.size_flags_vertical = s[3]
		if s.size() > 4:
			c.size_flags_stretch_ratio = s[4]
		if s.size() > 5:
			c.visible = s[5]
		box.add_child(c)
		kids.append(c)
	return kids


func _build_containers() -> void:
	var layer := CanvasLayer.new()
	root.add_child(layer)
	var base := Control.new()
	layer.add_child(base)
	base.size = Vector2(720, 1280)
	var F := Control.SIZE_FILL
	var EF := Control.SIZE_EXPAND_FILL
	var E := Control.SIZE_EXPAND
	var SC := Control.SIZE_SHRINK_CENTER
	var SE := Control.SIZE_SHRINK_END
	var specs_a := [[50, 30, F, F], [60, 40, EF, F], [40, 20, F, SC], [30, 10, F, SE]]
	var specs_b := [[50, 30, F, F], [60, 40, F, F], [40, 20, F, SC]]
	var specs_c := [[50, 30, EF, EF, 1.0], [60, 40, EF, F, 2.0], [40, 20, E, SC], [10, 10, F, F, 1.0, false]]
	var cases := [
		["hbox_expand", "h", specs_a, 0, -1, Vector2(400, 80)],
		["hbox_begin", "h", specs_b, BoxContainer.ALIGNMENT_BEGIN, -1, Vector2(400, 80)],
		["hbox_center", "h", specs_b, BoxContainer.ALIGNMENT_CENTER, 8, Vector2(400, 80)],
		["hbox_end", "h", specs_b, BoxContainer.ALIGNMENT_END, 0, Vector2(400, 80)],
		["hbox_ratio", "h", specs_c, 0, 6, Vector2(500, 90)],
		["hbox_negsep", "h", specs_b, BoxContainer.ALIGNMENT_CENTER, -8, Vector2(300, 60)],
		["vbox_expand", "v", specs_a, 0, -1, Vector2(120, 400)],
		["vbox_center", "v", specs_b, BoxContainer.ALIGNMENT_CENTER, 0, Vector2(120, 400)],
		["vbox_ratio", "v", specs_c, BoxContainer.ALIGNMENT_END, 3, Vector2(150, 500)],
		["hbox_small", "h", specs_a, 0, -1, Vector2(10, 10)],
	]
	for cs in cases:
		var box: BoxContainer = HBoxContainer.new() if cs[1] == "h" else VBoxContainer.new()
		box.alignment = cs[3]
		if cs[4] >= -100 and cs[4] != -1:
			box.add_theme_constant_override("separation", cs[4])
		base.add_child(box)
		var kids := _box_kids(box, cs[2])
		box.size = cs[5]
		_cont.append({"name": cs[0], "kind": "box", "dir": cs[1], "specs": cs[2], "align": cs[3], "sep": cs[4],
				"set_size": v2(cs[5]), "node": box, "kids": kids})
	# PanelContainer with content margins around a fixed child.
	var pc := PanelContainer.new()
	var sb := StyleBoxFlat.new()
	sb.content_margin_left = 12
	sb.content_margin_top = 8
	sb.content_margin_right = 20
	sb.content_margin_bottom = 6
	pc.add_theme_stylebox_override("panel", sb)
	base.add_child(pc)
	var pck := Control.new()
	pck.custom_minimum_size = Vector2(70, 30)
	pc.add_child(pck)
	pc.position = Vector2(5, 5)
	_cont.append({"name": "panel_container", "kind": "panel", "node": pc, "kids": [pck]})
	# PanelContainer whose stylebox has only borders (margins from borders).
	var pc2 := PanelContainer.new()
	var sb2 := StyleBoxFlat.new()
	sb2.set_border_width_all(3)
	sb2.border_width_bottom = 6
	pc2.add_theme_stylebox_override("panel", sb2)
	base.add_child(pc2)
	var pck2 := Control.new()
	pck2.custom_minimum_size = Vector2(40, 20)
	pck2.size_flags_horizontal = SC
	pc2.add_child(pck2)
	pc2.size = Vector2(100, 50)
	_cont.append({"name": "panel_container_border", "kind": "panel2", "node": pc2, "kids": [pck2]})
	# MarginContainer.
	var mc := MarginContainer.new()
	mc.add_theme_constant_override("margin_left", 10)
	mc.add_theme_constant_override("margin_top", 4)
	mc.add_theme_constant_override("margin_right", 6)
	mc.add_theme_constant_override("margin_bottom", 2)
	base.add_child(mc)
	var mck := Control.new()
	mck.custom_minimum_size = Vector2(30, 30)
	mc.add_child(mck)
	mc.size = Vector2(100, 60)
	_cont.append({"name": "margin", "kind": "margin", "node": mc, "kids": [mck]})
	# CenterContainer.
	var cc := CenterContainer.new()
	base.add_child(cc)
	var cck := Control.new()
	cck.custom_minimum_size = Vector2(51, 40)
	cc.add_child(cck)
	cc.size = Vector2(200, 101)
	_cont.append({"name": "center", "kind": "center", "node": cc, "kids": [cck]})
	# GridContainer.
	var gc := GridContainer.new()
	gc.columns = 3
	base.add_child(gc)
	var gk := []
	for s in [[30, 20], [50, 10], [20, 40], [60, 25], [10, 10]]:
		var c := Control.new()
		c.custom_minimum_size = Vector2(s[0], s[1])
		gc.add_child(c)
		gk.append(c)
	(gk[1] as Control).size_flags_horizontal = EF
	gc.size = Vector2(300, 120)
	_cont.append({"name": "grid", "kind": "grid", "node": gc, "kids": gk})
	# ScrollContainer with a VBox list.
	var sc := ScrollContainer.new()
	sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	base.add_child(sc)
	sc.position = Vector2(10, 300)
	sc.size = Vector2(300, 200)
	var list := VBoxContainer.new()
	list.size_flags_horizontal = EF
	list.add_theme_constant_override("separation", 14)
	sc.add_child(list)
	var lk := []
	for i in 6:
		var c := Control.new()
		c.custom_minimum_size = Vector2(100, 60)
		list.add_child(c)
		lk.append(c)
	_cont.append({"name": "scroll", "kind": "scroll", "node": sc, "list": list, "kids": lk})
	# Nested: VBox of HBoxes (minimum size propagation).
	var outer := VBoxContainer.new()
	base.add_child(outer)
	var nk := []
	for i in 2:
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 6)
		outer.add_child(row)
		for j in 3:
			var c := Control.new()
			c.custom_minimum_size = Vector2(20 + 10 * j, 10 + 5 * i)
			row.add_child(c)
			nk.append(c)
	_cont.append({"name": "nested", "kind": "nested", "node": outer, "kids": nk})


func _read_containers() -> void:
	var rows := []
	for e in _cont:
		var r := {}
		for k in e:
			if not (k in ["node", "kids", "list"]):
				r[k] = e[k]
		var n: Control = e["node"]
		r["min"] = v2(n.get_combined_minimum_size())
		r["rect"] = [n.position.x, n.position.y, n.size.x, n.size.y]
		var kr := []
		for c in e["kids"]:
			var cc := c as Control
			kr.append([cc.position.x, cc.position.y, cc.size.x, cc.size.y])
		r["kids"] = kr
		if e["kind"] == "scroll":
			var sc := n as ScrollContainer
			var lst: Control = e["list"]
			var vb := sc.get_v_scroll_bar()
			r["list"] = [lst.position.x, lst.position.y, lst.size.x, lst.size.y]
			r["vbar"] = [vb.visible, vb.max_value, vb.page, vb.value, vb.size.x]
			sc.scroll_vertical = 100
			r["after_100"] = [sc.scroll_vertical, lst.position.y]
			sc.scroll_vertical = 100000
			r["after_max"] = [sc.scroll_vertical, lst.position.y]
		rows.append(r)
	_out["containers"] = rows


# ================================================================ Labels
var _labels: Array = []

## [name, text, font, font_size, size (or null), h_align, v_align, autowrap, max_lines, clip, overrun, line_spacing (null = theme), uppercase]
const LABELS := [
	["single", "Hello World", "bold", 24, null, 0, 0, 0, -1, false, 0, null, false],
	["center", "LEVEL UP", "bold", 24, [200, 60], 1, 1, 0, -1, false, 0, null, false],
	["right_bottom", "₹1,250", "bold", 20, [150, 50], 2, 2, 0, -1, false, 0, null, false],
	["kit_center", "BUILD", "bold", 25, [300, 46], 1, 1, 0, -1, false, 0, -8, false],
	["wrap_smart", "The quick brown fox jumps over the lazy dog", "body", 20, [180, 10], 0, 0, 3, -1, false, 0, null, false],
	["wrap_word_long", "Supercalifragilisticexpialidocious word here", "body", 20, [150, 10], 0, 0, 2, -1, false, 0, null, false],
	["wrap_smart_long", "Supercalifragilisticexpialidocious word here", "body", 20, [150, 10], 0, 0, 3, -1, false, 0, null, false],
	["wrap_max2", "The quick brown fox jumps over the lazy dog", "body", 20, [180, 10], 0, 0, 3, 2, false, 0, null, false],
	["ls_neg", "Line one\nLine two", "bold", 24, null, 1, 1, 0, -1, false, 0, -8, false],
	["clip", "A very long label text here", "bold", 20, [100, 40], 0, 1, 0, -1, true, 0, null, false],
	["ellipsis", "A very long label text here", "bold", 20, [100, 40], 0, 1, 0, -1, true, 3, null, false],
	["upper", "chai stall", "bold", 18, null, 0, 0, 0, -1, false, 0, null, true],
	["hindi", "राजस्थानी ढाबा · होटल", "bold", 24, null, 0, 0, 0, -1, false, 0, null, false],
	["multi_center", "TWO\nLINES", "bold", 22, [160, 120], 1, 1, 0, -1, false, 0, null, false],
	["para", "Hire a waiter and the orders reach the tables much faster than before", "body", 18, [300, 73], 0, 0, 3, 3, false, 0, -5, false],
	["empty", "", "bold", 20, null, 0, 0, 0, -1, false, 0, null, false],
	["wrap_center", "Tap the counter to serve the next traveller", "body", 20, [200, 10], 1, 1, 3, -1, false, 0, -6, false],
	["fill_v", "Top", "bold", 20, [100, 80], 0, 3, 0, -1, false, 0, null, false],
	["wrap_ellipsis_max", "The quick brown fox jumps over the lazy dog", "body", 20, [180, 10], 0, 0, 3, 2, true, 3, null, false],
	["default_font", "Hello", "", 0, null, 0, 0, 0, -1, false, 0, null, false],
]


func _build_labels() -> void:
	var layer := CanvasLayer.new()
	root.add_child(layer)
	var base := Control.new()
	layer.add_child(base)
	base.size = Vector2(720, 1280)
	for c in LABELS:
		var l := Label.new()
		l.text = c[1]
		if c[2] != "":
			l.add_theme_font_override("font", _fonts[c[2]])
			l.add_theme_font_size_override("font_size", c[3])
		l.horizontal_alignment = c[5]
		l.vertical_alignment = c[6]
		l.autowrap_mode = c[7]
		l.max_lines_visible = c[8]
		l.clip_text = c[9]
		l.text_overrun_behavior = c[10]
		if c[11] != null:
			l.add_theme_constant_override("line_spacing", c[11])
		l.uppercase = c[12]
		base.add_child(l)
		var min_before := l.get_minimum_size()
		if c[4] != null:
			l.size = Vector2(c[4][0], c[4][1])
		_labels.append({"case": c, "node": l, "min_before": min_before})


func _read_labels() -> void:
	var rows := []
	for e in _labels:
		var l: Label = e["node"]
		var c: Array = e["case"]
		var chars := []
		for i in l.text.length():
			chars.append(r2(l.get_character_bounds(i)))
		rows.append({"case": c, "min_before": v2(e["min_before"]), "min": v2(l.get_minimum_size()),
				"size": v2(l.size), "lines": l.get_line_count(), "visible_lines": l.get_visible_line_count(),
				"line_height": l.get_line_height(), "chars": chars})
	_out["labels"] = rows


# ================================================================ misc controls
var _misc: Dictionary = {}


func _build_misc() -> void:
	var layer := CanvasLayer.new()
	root.add_child(layer)
	var base := Control.new()
	layer.add_child(base)
	base.size = Vector2(720, 1280)
	var b := Button.new()
	b.text = "OK"
	base.add_child(b)
	_misc["button_ok"] = b
	var b2 := Button.new()
	b2.text = "Play now"
	b2.add_theme_font_size_override("font_size", 24)
	base.add_child(b2)
	_misc["button_play24"] = b2
	var b3 := Button.new()
	var empty := StyleBoxEmpty.new()
	for k in ["normal", "hover", "pressed", "disabled", "focus", "hover_pressed"]:
		b3.add_theme_stylebox_override(k, empty)
	b3.custom_minimum_size = Vector2(200, 72)
	base.add_child(b3)
	_misc["button_empty"] = b3
	var b4 := Button.new()
	b4.text = "Flat"
	b4.flat = true
	base.add_child(b4)
	_misc["button_flat"] = b4
	var lb := LinkButton.new()
	lb.text = "Privacy policy"
	lb.add_theme_font_size_override("font_size", 20)
	lb.underline = LinkButton.UNDERLINE_MODE_ALWAYS
	base.add_child(lb)
	_misc["linkbutton"] = lb
	# RichTextLabels.
	var rtl_cases := [
		["rtl_plain", "Hire a waiter and orders reach the tables faster", 20, 300, true, TextServer.AUTOWRAP_WORD_SMART, 0],
		["rtl_bbcode", "[color=#0E7C86][b]Chai[/b][/color][b]:[/b] serves 3 cups a minute to every traveller", 20, 300, true, TextServer.AUTOWRAP_WORD_SMART, -3],
		["rtl_nowrap", "[b]Waiters[/b]  · 2 of 3 hired", 18, 600, true, TextServer.AUTOWRAP_OFF, 0],
		["rtl_sep", "One two three four five six seven eight nine ten eleven twelve", 20, 200, false, TextServer.AUTOWRAP_WORD_SMART, 6],
	]
	for rc in rtl_cases:
		var t := RichTextLabel.new()
		t.bbcode_enabled = true
		t.fit_content = rc[4]
		t.scroll_active = false
		t.autowrap_mode = rc[5]
		t.add_theme_font_override("normal_font", _fonts["body"])
		t.add_theme_font_override("bold_font", _fonts["bold"])
		t.add_theme_font_size_override("normal_font_size", rc[2])
		t.add_theme_font_size_override("bold_font_size", rc[2])
		t.add_theme_constant_override("line_separation", rc[6])
		base.add_child(t)
		t.size = Vector2(rc[3], 20)
		t.text = rc[1]
		_misc[rc[0]] = t
		_misc[rc[0] + "_case"] = rc
	# StyleBoxes.
	var s1 := StyleBoxFlat.new()
	s1.set_border_width_all(2)
	s1.border_width_bottom = 5
	var s2 := StyleBoxFlat.new()
	s2.set_border_width_all(2)
	s2.content_margin_left = 10
	s2.content_margin_top = 0
	var s3 := StyleBoxEmpty.new()
	s3.content_margin_right = 7
	_misc["sb"] = [s1, s2, s3]
	# Default mouse filters / size flags / focus modes.
	var kinds := {"Control": Control.new(), "Label": Label.new(), "Panel": Panel.new(), "PanelContainer": PanelContainer.new(),
		"HBoxContainer": HBoxContainer.new(), "VBoxContainer": VBoxContainer.new(), "ScrollContainer": ScrollContainer.new(),
		"ColorRect": ColorRect.new(), "TextureRect": TextureRect.new(), "Button": Button.new(), "LinkButton": LinkButton.new(),
		"RichTextLabel": RichTextLabel.new(), "MarginContainer": MarginContainer.new(), "CenterContainer": CenterContainer.new(),
		"GridContainer": GridContainer.new()}
	_misc["kinds"] = kinds


func _read_misc() -> void:
	var r := {}
	for k in ["button_ok", "button_play24", "button_empty", "button_flat", "linkbutton"]:
		var c: Control = _misc[k]
		r[k] = {"min": v2(c.get_minimum_size()), "size": v2(c.size)}
	var rt := []
	for k in ["rtl_plain", "rtl_bbcode", "rtl_nowrap", "rtl_sep"]:
		var t: RichTextLabel = _misc[k]
		rt.append({"case": _misc[k + "_case"], "min": v2(t.get_minimum_size()), "size": v2(t.size),
				"content_h": t.get_content_height(), "content_w": t.get_content_width(), "lines": t.get_line_count(),
				"total_chars": t.get_total_character_count(), "parsed": t.get_parsed_text()})
	r["rtl"] = rt
	var sbs := []
	for sb: StyleBox in _misc["sb"]:
		sbs.append({"min": v2(sb.get_minimum_size()), "margins": [sb.get_margin(SIDE_LEFT), sb.get_margin(SIDE_TOP),
				sb.get_margin(SIDE_RIGHT), sb.get_margin(SIDE_BOTTOM)], "offset": v2(sb.get_offset())})
	r["styleboxes"] = sbs
	var kd := {}
	var kinds: Dictionary = _misc["kinds"]
	for k in kinds:
		var c: Control = kinds[k]
		kd[k] = [c.mouse_filter, c.size_flags_horizontal, c.size_flags_vertical, c.focus_mode, c.clip_contents]
		c.free()
	r["defaults"] = kd
	_out["misc"] = r


# ================================================================ input dispatch
var _btn: Button


func _build_input() -> void:
	var layer := CanvasLayer.new()
	layer.layer = 2
	root.add_child(layer)
	var p := LogCtl.new()
	p.tag = "P"
	p.log = _log
	p.mouse_filter = Control.MOUSE_FILTER_STOP
	p.position = Vector2(0, 0)
	p.size = Vector2(200, 200)
	layer.add_child(p)
	_btn = Button.new()
	_btn.name = "B"
	_btn.position = Vector2(20, 20)
	_btn.size = Vector2(100, 50)
	p.add_child(_btn)
	var c := LogCtl.new()
	c.tag = "C"
	c.log = _log
	c.mouse_filter = Control.MOUSE_FILTER_PASS
	c.position = Vector2(20, 100)
	c.size = Vector2(100, 50)
	p.add_child(c)
	var d := LogCtl.new()
	d.tag = "D"
	d.log = _log
	d.mouse_filter = Control.MOUSE_FILTER_IGNORE
	d.position = Vector2(10, 10)
	d.size = Vector2(30, 30)
	c.add_child(d)
	var r := LogCtl.new()
	r.tag = "R"
	r.log = _log
	r.mouse_filter = Control.MOUSE_FILTER_PASS
	r.position = Vector2(250, 0)
	r.size = Vector2(150, 400)
	root.add_child(r)
	var n := LogNode.new()
	n.tag = "N"
	n.log = _log
	root.add_child(n)
	var n2 := LogNode.new()
	n2.tag = "M"
	n2.log = _log
	n2.handle_touch = true
	root.add_child(n2)
	for sig in ["pressed", "button_down", "button_up", "mouse_entered", "mouse_exited"]:
		_btn.connect(sig, func() -> void: _log.append(["signal", "B", sig]))
	for ctl in [p, c, r]:
		var tag: String = (ctl as LogCtl).tag
		(ctl as Control).gui_input.connect(func(e: InputEvent) -> void: _log.append(["gui_input", tag, LogCtl._ev(e)]))
		(ctl as Control).mouse_entered.connect(func() -> void: _log.append(["signal", tag, "mouse_entered"]))
		(ctl as Control).mouse_exited.connect(func() -> void: _log.append(["signal", tag, "mouse_exited"]))
	# One event per frame: [kind, a, b, x, y, mask] ; mm = motion, mb = button (a=index, b=pressed), st = touch (a=index, b=pressed), sd = drag
	_steps = [
		["mm", 0, false, 50, 40, 0],
		["mb", 1, true, 50, 40, 1],
		["mm", 0, false, 60, 45, 1],
		["mb", 1, false, 60, 45, 0],
		["mb", 1, true, 50, 120, 1],
		["mb", 1, false, 50, 120, 0],
		["mb", 1, true, 300, 300, 1],
		["mb", 1, false, 300, 300, 0],
		["mb", 1, true, 500, 500, 1],
		["mm", 0, false, 520, 510, 1],
		["mb", 1, false, 520, 510, 0],
		["mb", 4, true, 50, 40, 0],
		["mb", 4, false, 50, 40, 0],
		["mm", 0, false, 600, 700, 0],
		["st", 0, true, 50, 40, 0],
		["st", 0, false, 50, 40, 0],
		["st", 0, true, 500, 600, 0],
		["st", 1, true, 600, 650, 0],
		["sd", 1, false, 620, 670, 0],
		["sd", 0, false, 490, 590, 0],
		["st", 1, false, 620, 670, 0],
		["st", 0, false, 490, 590, 0],
		["mb", 1, true, 50, 40, 1],
		["mm", 0, false, 150, 150, 1],
		["mb", 1, false, 150, 150, 0],
	]


func _steps_json() -> Array:
	return _steps


func _do_step(s: Array) -> void:
	_log.append(["step", str(_step_i), "%s %s %s %d,%d" % [s[0], s[1], s[2], s[3], s[4]]])
	# Events enter in window pixels; the root's stretch transform maps canvas -> window.
	var xf := root.get_final_transform()
	var pos: Vector2 = xf * Vector2(s[3], s[4])
	match s[0]:
		"mm":
			var e := InputEventMouseMotion.new()
			e.position = pos
			e.global_position = pos
			e.button_mask = s[5]
			Input.parse_input_event(e)
		"mb":
			var e := InputEventMouseButton.new()
			e.position = pos
			e.global_position = pos
			e.button_index = s[1]
			e.pressed = s[2]
			e.button_mask = s[5]
			e.factor = 1.0
			Input.parse_input_event(e)
		"st":
			var e := InputEventScreenTouch.new()
			e.index = s[1]
			e.pressed = s[2]
			e.position = pos
			Input.parse_input_event(e)
		"sd":
			var e := InputEventScreenDrag.new()
			e.index = s[1]
			e.position = pos
			e.relative = xf.basis_xform(Vector2(20, 20))
			Input.parse_input_event(e)
