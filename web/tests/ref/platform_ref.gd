## Godot 4.7.2 reference values for web/tests/platform_test.js (platform layer:
## Time, ConfigFile, .po translations, FileAccess md5, Image, Geometry2D, audio,
## engine constants). Run from web/tests/ref (no project here):
##   HOME=<scratch> REPO=<repo root> REF_OUT=$PWD/platform_ref.json \
##     /Applications/Godot.app/Contents/MacOS/Godot --headless --script platform_ref.gd
extends SceneTree

var _done := false


func _process(_delta: float) -> bool:
	if _done:
		return true
	_done = true
	run()
	return true


func v2(v: Vector2) -> Array:
	return [v.x, v.y]


func v2a(a: PackedVector2Array) -> Array:
	var o := []
	for v in a:
		o.append([v.x, v.y])
	return o


func col(c: Color) -> Array:
	return [c.r, c.g, c.b, c.a]


func rrect_pts(r: Rect2, radius: float, seg: int) -> PackedVector2Array:
	# Same construction as the JS test: corners as quarter arcs, clockwise on screen.
	var pts := PackedVector2Array()
	var centers := [Vector2(r.end.x - radius, r.position.y + radius), Vector2(r.end.x - radius, r.end.y - radius),
		Vector2(r.position.x + radius, r.end.y - radius), Vector2(r.position.x + radius, r.position.y + radius)]
	for k in 4:
		for s in seg + 1:
			var a: float = -PI / 2.0 + (k + float(s) / seg) * PI / 2.0
			pts.append(centers[k] + Vector2(cos(a), sin(a)) * radius)
	return pts


func cfg_dump(cf: ConfigFile) -> Dictionary:
	var vals := {}
	for s in cf.get_sections():
		var d := {}
		for k in cf.get_section_keys(s):
			var v = cf.get_value(s, k)
			d[k] = [typeof(v), var_to_str(v)]
		vals[s] = d
	return {"sections": cf.get_sections(), "values": vals}


func run() -> void:
	var repo := OS.get_environment("REPO")
	var out := {}

	# --- Time
	var times := [0, 1, 59, 86399, 86400, 951782400, 951868800, 1709251199, 1735689599, 1735689600,
		1763900000, -1, -86400, -86401, -2208988800, 4102444800, 1234567890, -62135596800]
	var td := []
	for t in times:
		td.append([Time.get_datetime_dict_from_unix_time(t), Time.get_date_dict_from_unix_time(t),
			Time.get_time_dict_from_unix_time(t), Time.get_datetime_string_from_unix_time(t),
			Time.get_datetime_string_from_unix_time(t, true), Time.get_date_string_from_unix_time(t),
			Time.get_time_string_from_unix_time(t)])
	out["time_times"] = times
	out["time_dicts"] = td
	var dts := [{"year": 2026, "month": 11, "day": 23, "hour": 12, "minute": 0, "second": 0},
		{"year": 2024, "month": 2, "day": 29}, {"year": 1969, "month": 12, "day": 31, "hour": 23, "minute": 59, "second": 59},
		{}, {"year": 2000}, {"month": 3, "day": 1}, {"year": 1900, "month": 1, "day": 1},
		{"year": 2023, "month": 2, "day": 29}, {"year": 2026, "month": 13, "day": 1},
		{"year": 2026, "month": 1, "day": 1, "hour": 24}, {"year": 2026, "month": 11, "day": 23, "weekday": 3}]
	var r := []
	for d in dts:
		r.append(Time.get_unix_time_from_datetime_dict(d))
	out["unix_from_dict"] = r
	out["offset_str"] = [Time.get_offset_string_from_offset_minutes(330), Time.get_offset_string_from_offset_minutes(-300),
		Time.get_offset_string_from_offset_minutes(0), Time.get_offset_string_from_offset_minutes(-90),
		Time.get_offset_string_from_offset_minutes(345)]
	var strs := ["2026-11-23T12:34:56", "2024-02-29 01:02:03", "2026-11-23", "12:34:56", "1970-01-01T00:00:00",
		"-0001-01-01T00:00:00", "2026-11-23T12:34:56Z"]
	var us := []
	var ds := []
	var ds2 := []
	for s in strs:
		us.append(Time.get_unix_time_from_datetime_string(s))
		ds.append(Time.get_datetime_dict_from_datetime_string(s, true))
		ds2.append(Time.get_datetime_dict_from_datetime_string(s, false))
	out["unix_from_str"] = us
	out["dict_from_str"] = ds
	out["dict_from_str_nowd"] = ds2
	var dd := {"year": 2026, "month": 11, "day": 23, "hour": 1, "minute": 2, "second": 3}
	out["str_from_dict"] = [Time.get_datetime_string_from_datetime_dict(dd, false), Time.get_datetime_string_from_datetime_dict(dd, true)]

	# --- ConfigFile
	var cf := ConfigFile.new()
	var err := cf.load(repo + "/config/monetization.cfg")
	var c1 := cfg_dump(cf)
	c1["err"] = err
	out["cfg_monetization"] = c1
	var cf2 := ConfigFile.new()
	var text := FileAccess.get_file_as_string(repo + "/web/tests/ref/platform_cfg.txt")
	out["cfg_synthetic_err"] = cf2.parse(text)
	out["cfg_synthetic"] = cfg_dump(cf2)
	var cf3 := ConfigFile.new()
	cf3.set_value("a", "int", 3)
	cf3.set_value("a", "str", "q\"uote\\ and\nnewline")
	cf3.set_value("a", "arr", [1, "x", Vector2(1.5, 2)])
	cf3.set_value("b", "dict", {"k": Color(1, 0, 0, 1), "n": null})
	cf3.set_value("b", "psa", PackedStringArray(["p", "q"]))
	cf3.set_value("b", "gone", 5)
	cf3.set_value("b", "gone", null)
	out["cfg_encoded"] = cf3.encode_to_text()
	out["cfg_missing_err"] = ConfigFile.new().load(repo + "/config/nope.cfg")

	# --- translations
	var po: Translation = load(repo + "/i18n/hi.po")
	out["po_locale"] = po.get_locale()
	out["po_count"] = po.get_message_count()
	TranslationServer.add_translation(po)
	var msgs := [["MUNSHI-JI", ""], ["tap to continue", ""], ["CLAIM", ""], ["SETTINGS", ""], ["STAFF", "title"],
		["STAFF", ""], ["cup", "unit"], ["cup", ""], ["not in the po file", ""], ["CLAIM", "unit"],
		["Food waits {now} now.\nWith {n} waiters: about {after}.", ""], ["", ""]]
	var res := {}
	for loc in ["hi", "hi_IN", "en", "en_US", "fr"]:
		TranslationServer.set_locale(loc)
		var a := []
		for m in msgs:
			a.append(String(TranslationServer.translate(m[0], m[1])))
		a.append(TranslationServer.get_locale())
		a.append(String(TranslationServer.translate_plural("apple", "apples", 1)))
		a.append(String(TranslationServer.translate_plural("apple", "apples", 2)))
		res[loc] = a
	out["tr"] = res
	TranslationServer.set_locale("EN-us")
	out["locale_std"] = [TranslationServer.get_locale()]
	TranslationServer.set_locale("hi")
	out["obj_tr"] = [String(tr("CLAIM")), String(root.tr("SETTINGS")), String(root.tr("STAFF", "title"))]

	var lc := []
	for s in ["EN-us", "en-US", "hi_in", "zh-Hant-TW", "zh_hant_tw", "pt_BR", "en_US_POSIX", "iw", "in_ID", "pt-br", "de_DE@euro", "hi"]:
		lc.append([s, TranslationServer.standardize_locale(s)])
	out["locale_cases"] = lc
	var cl := []
	for p in [["hi", "hi"], ["hi", "hi_IN"], ["hi_IN", "hi"], ["hi_IN", "hi_PK"], ["zh_Hant_TW", "zh_Hant_HK"],
			["zh_Hans_CN", "zh_Hant_CN"], ["en", "fr"], ["en_US", "en"], ["EN", "en"], ["en_US_POSIX", "en_US"]]:
		cl.append([p[0], p[1], TranslationServer.compare_locales(p[0], p[1])])
	out["locale_compare"] = cl

	# --- FileAccess (user:// lives in the scratch HOME)
	var fw := FileAccess.open("user://t.txt", FileAccess.WRITE)
	fw.store_string("{\"a\":1}\n")
	fw.store_line("line2")
	fw.store_string("h\u00e9llo \u2713\r\nlast\n")
	fw.close()
	var fr := FileAccess.open("user://t.txt", FileAccess.READ)
	var lines := []
	var poss := []
	while not fr.eof_reached():
		lines.append(fr.get_line())
		poss.append(fr.get_position())
	var fa := {"lines": lines, "pos": poss, "len": fr.get_length()}
	fr.seek(3)
	fa["text_keeps_pos"] = [fr.get_as_text(), fr.get_position()]
	fr.seek(0)
	fa["buf"] = [Array(fr.get_buffer(4)), fr.eof_reached(), fr.get_position()]
	fr.seek_end(-2)
	fa["buf_end"] = [Array(fr.get_buffer(8)), fr.eof_reached(), fr.get_position()]
	var fb := FileAccess.open("user://b.bin", FileAccess.WRITE)
	fb.store_8(250)
	fb.store_16(0xBEEF)
	fb.store_32(0xDEADBEEF)
	fb.store_buffer(PackedByteArray([0, 255, 10, 13]))
	fb.close()
	fb = FileAccess.open("user://b.bin", FileAccess.READ)
	fa["bin"] = [fb.get_length(), fb.get_8(), fb.get_16(), fb.get_32(), Array(fb.get_buffer(10)), fb.eof_reached()]
	var rw := FileAccess.open("user://t.txt", FileAccess.READ_WRITE)
	rw.seek(1)
	rw.store_string("XY")
	rw.close()
	fa["rw"] = FileAccess.get_file_as_string("user://t.txt")
	fa["missing"] = [FileAccess.open("user://none.txt", FileAccess.READ) == null, FileAccess.get_open_error()]
	DirAccess.rename_absolute(ProjectSettings.globalize_path("user://t.txt"), ProjectSettings.globalize_path("user://u.txt"))
	fa["renamed"] = [FileAccess.file_exists("user://t.txt"), FileAccess.file_exists("user://u.txt")]
	fa["removed"] = [DirAccess.remove_absolute(ProjectSettings.globalize_path("user://u.txt")), FileAccess.file_exists("user://u.txt"),
		DirAccess.remove_absolute(ProjectSettings.globalize_path("user://u.txt"))]
	DirAccess.remove_absolute(ProjectSettings.globalize_path("user://b.bin"))
	out["file"] = fa

	# --- FileAccess md5
	out["md5"] = [FileAccess.get_md5(repo + "/config/monetization.cfg"), FileAccess.get_md5(repo + "/i18n/hi.po")]

	# --- Image
	var img := Image.create_empty(5, 4, false, Image.FORMAT_RGBA8)
	img.fill(Color(0.1, 0.2, 0.3, 0.4))
	img.set_pixel(0, 0, Color(0.5, 0.25, 1.0, 0.5))
	img.set_pixel(1, 0, Color(1.2, -0.1, 0.999, 0.004))
	img.set_pixel(2, 0, Color(0.3333, 0.6667, 0.0019, 1.0))
	img.fill_rect(Rect2i(3, 1, 5, 2), Color(1, 0, 0, 1))
	img.fill_rect(Rect2i(-1, 3, 2, 5), Color(0, 1, 0, 0.5))
	out["img_a"] = Array(img.get_data())
	out["img_px"] = [col(img.get_pixel(0, 0)), col(img.get_pixel(1, 0)), col(img.get_pixel(4, 2))]
	var src := Image.create_empty(3, 3, false, Image.FORMAT_RGBA8)
	src.fill(Color(0, 0, 1, 0.5))
	src.set_pixel(1, 1, Color(1, 1, 1, 0))
	src.set_pixel(2, 2, Color(0.2, 0.9, 0.1, 1))
	img.blit_rect(src, Rect2i(-1, 0, 3, 2), Vector2i(3, 2))
	out["img_blit"] = Array(img.get_data())
	img.blit_rect(src, Rect2i(1, 1, 5, 5), Vector2i(-1, -1))
	out["img_blit2"] = Array(img.get_data())
	img.blend_rect(src, Rect2i(0, 0, 3, 3), Vector2i(0, 1))
	out["img_blend"] = Array(img.get_data())
	var reg := img.get_region(Rect2i(1, 1, 3, 2))
	out["img_region"] = [reg.get_width(), reg.get_height(), Array(reg.get_data())]
	var u := Image.create_empty(6, 5, false, Image.FORMAT_RGBA8)
	var empty_used := u.get_used_rect()
	u.set_pixel(2, 1, Color(1, 1, 1, 0.5))
	u.set_pixel(4, 3, Color(1, 0, 0, 1))
	var ur := u.get_used_rect()
	out["img_used"] = [ur.position.x, ur.position.y, ur.size.x, ur.size.y, empty_used.size.x, empty_used.size.y]
	var opaque := Image.create_empty(2, 2, false, Image.FORMAT_RGBA8)
	opaque.fill(Color(1, 1, 1, 1))
	var bit := Image.create_empty(2, 2, false, Image.FORMAT_RGBA8)
	bit.fill(Color(1, 1, 1, 1))
	bit.set_pixel(0, 0, Color(0, 0, 0, 0))
	out["img_alpha"] = [u.detect_alpha(), img.detect_alpha(), opaque.detect_alpha(), bit.detect_alpha()]
	var conv := {}
	for f in [Image.FORMAT_L8, Image.FORMAT_LA8, Image.FORMAT_RGB8, Image.FORMAT_R8, Image.FORMAT_RG8]:
		var c := img.duplicate() as Image
		c.convert(f)
		conv[str(f)] = Array(c.get_data())
	var back := img.duplicate() as Image
	back.convert(Image.FORMAT_LA8)
	back.convert(Image.FORMAT_RGBA8)
	conv["la8_back"] = Array(back.get_data())
	out["img_convert"] = conv
	var rs := img.duplicate() as Image
	rs.resize(7, 3, Image.INTERPOLATE_BILINEAR)
	var rs2 := img.duplicate() as Image
	rs2.resize(3, 7, Image.INTERPOLATE_NEAREST)
	var rs3 := img.duplicate() as Image
	rs3.resize(10, 8)
	var rs4 := img.duplicate() as Image
	rs4.resize(2, 2, Image.INTERPOLATE_BILINEAR)
	out["img_resize"] = [Array(rs.get_data()), Array(rs2.get_data()), Array(rs3.get_data()), Array(rs4.get_data())]
	var fl := img.duplicate() as Image
	fl.flip_x()
	var fl2 := img.duplicate() as Image
	fl2.flip_y()
	var ro := img.duplicate() as Image
	ro.rotate_90(CLOCKWISE)
	var ro2 := img.duplicate() as Image
	ro2.rotate_90(COUNTERCLOCKWISE)
	out["img_flip"] = [Array(fl.get_data()), Array(fl2.get_data()), [ro.get_width(), ro.get_height(), Array(ro.get_data())],
		[ro2.get_width(), ro2.get_height(), Array(ro2.get_data())]]
	var l8 := Image.create_empty(2, 2, false, Image.FORMAT_L8)
	l8.set_pixel(0, 0, Color(0.2, 0.9, 0.4))
	l8.fill_rect(Rect2i(1, 1, 1, 1), Color(0.5, 0.1, 0.1))
	out["img_l8"] = [Array(l8.get_data()), col(l8.get_pixel(0, 0))]
	var tex := ImageTexture.create_from_image(img)
	out["img_tex"] = [tex.get_width(), tex.get_height(), tex.get_image().get_format()]
	var cd := Image.create_from_data(2, 1, false, Image.FORMAT_RGB8, PackedByteArray([1, 2, 3, 4, 5, 6]))
	out["img_from_data"] = [col(cd.get_pixel(1, 0)), cd.is_empty(), Image.new().is_empty()]

	# --- Geometry2D
	var poly := PackedVector2Array([Vector2(0, 0), Vector2(10, 0), Vector2(10, 10), Vector2(5, 4), Vector2(0, 10)])
	var pts := [Vector2(5, 1), Vector2(5, 5), Vector2(2, 8), Vector2(10, 5), Vector2(0, 0), Vector2(11, 5), Vector2(5, 4),
		Vector2(7.5, 7), Vector2(2.5, 7), Vector2(5, 0)]
	var pip := []
	for p in pts:
		pip.append(Geometry2D.is_point_in_polygon(p, poly))
	out["geo_pip"] = pip
	var rpoly := poly.duplicate()
	rpoly.reverse()
	var hexa := PackedVector2Array()
	for k in 6:
		hexa.append(Vector2(cos(k * TAU / 6.0), sin(k * TAU / 6.0)) * 3.0)
	var comb := PackedVector2Array([Vector2(0, 0), Vector2(8, 0), Vector2(8, 6), Vector2(6, 6), Vector2(6, 2), Vector2(4, 2),
		Vector2(4, 6), Vector2(2, 6), Vector2(2, 2), Vector2(0, 2)])
	var line3 := PackedVector2Array([Vector2(0, 0), Vector2(1, 0), Vector2(2, 0), Vector2(2, 2)])
	out["geo_tri"] = [Array(Geometry2D.triangulate_polygon(poly)), Array(Geometry2D.triangulate_polygon(rpoly)),
		Array(Geometry2D.triangulate_polygon(hexa)), Array(Geometry2D.triangulate_polygon(comb)),
		Array(Geometry2D.triangulate_polygon(line3))]
	var cloud := PackedVector2Array([Vector2(0, 0), Vector2(3, 1), Vector2(1, 1), Vector2(2, 5), Vector2(4, 4), Vector2(0, 4),
		Vector2(2, 2), Vector2(4, 0), Vector2(2, 0)])
	out["geo_hull"] = v2a(Geometry2D.convex_hull(cloud))
	var ss := []
	for q in [[Vector2(0, 0), Vector2(4, 4), Vector2(0, 4), Vector2(4, 0)], [Vector2(0, 0), Vector2(1, 0), Vector2(0, 1), Vector2(1, 1)],
			[Vector2(0, 0), Vector2(4, 0), Vector2(2, -1), Vector2(2, 3)], [Vector2(0, 0), Vector2(4, 0), Vector2(5, -1), Vector2(5, 3)],
			[Vector2(0, 0), Vector2(4, 0), Vector2(1, 0), Vector2(3, 0)]]:
		var x = Geometry2D.segment_intersects_segment(q[0], q[1], q[2], q[3])
		ss.append(null if x == null else v2(x))
	out["geo_ssi"] = ss
	var ll = Geometry2D.line_intersects_line(Vector2(0, 0), Vector2(1, 1), Vector2(0, 4), Vector2(1, -1))
	var ll2 = Geometry2D.line_intersects_line(Vector2(0, 0), Vector2(1, 1), Vector2(0, 4), Vector2(2, 2))
	out["geo_lli"] = [v2(ll), ll2 == null]
	out["geo_closest"] = [v2(Geometry2D.get_closest_point_to_segment(Vector2(3, 5), Vector2(0, 0), Vector2(10, 0))),
		v2(Geometry2D.get_closest_point_to_segment(Vector2(-3, 5), Vector2(0, 0), Vector2(10, 0))),
		v2(Geometry2D.get_closest_point_to_segment_uncapped(Vector2(-3, 5), Vector2(0, 0), Vector2(10, 0)))]
	out["geo_cw"] = [Geometry2D.is_polygon_clockwise(poly), Geometry2D.is_polygon_clockwise(rpoly)]
	out["geo_tri_in"] = [Geometry2D.point_is_inside_triangle(Vector2(1, 1), Vector2(0, 0), Vector2(4, 0), Vector2(0, 4)),
		Geometry2D.point_is_inside_triangle(Vector2(3, 3), Vector2(0, 0), Vector2(4, 0), Vector2(0, 4))]
	var rect := Rect2(10, 20, 200, 60)
	var clip := rrect_pts(rect, 14.0, 4)
	var inter := []
	for xq in [-50.0, 30.0, 120.0, 190.0, 260.0]:
		var bw := 60.0
		var dx := 60.0 * 0.4
		var quad := PackedVector2Array([Vector2(xq, rect.end.y), Vector2(xq + dx, rect.position.y),
			Vector2(xq + dx + bw, rect.position.y), Vector2(xq + bw, rect.end.y)])
		var parts := Geometry2D.intersect_polygons(quad, clip)
		var pa := []
		for pp in parts:
			pa.append(v2a(pp))
		inter.append(pa)
	var sq1 := PackedVector2Array([Vector2(0, 0), Vector2(4, 0), Vector2(4, 4), Vector2(0, 4)])
	var sq2 := PackedVector2Array([Vector2(2, 2), Vector2(6, 2), Vector2(6, 6), Vector2(2, 6)])
	var ip := []
	for pp in Geometry2D.intersect_polygons(sq1, sq2):
		ip.append(v2a(pp))
	inter.append(ip)
	var ip2 := []
	for pp in Geometry2D.intersect_polygons(comb, sq2):
		ip2.append(v2a(pp))
	inter.append(ip2)
	out["geo_intersect"] = inter

	# --- audio
	out["db"] = [linear_to_db(0.5), linear_to_db(2.0), db_to_linear(-6.0), db_to_linear(3.0), linear_to_db(0.0001)]
	var bus := {}
	bus["count0"] = AudioServer.bus_count
	AudioServer.add_bus()
	AudioServer.add_bus()
	AudioServer.add_bus(1)
	var names := []
	for i in AudioServer.bus_count:
		names.append(AudioServer.get_bus_name(i))
	bus["names1"] = names
	bus["send_new"] = AudioServer.get_bus_send(1)
	AudioServer.set_bus_name(1, "Music")
	AudioServer.set_bus_name(2, "Music")
	AudioServer.set_bus_name(0, "Main")
	AudioServer.set_bus_name(3, "UI")
	names = []
	for i in AudioServer.bus_count:
		names.append(AudioServer.get_bus_name(i))
	bus["names2"] = names
	AudioServer.set_bus_volume_db(1, -6.5)
	AudioServer.set_bus_mute(2, true)
	AudioServer.add_bus_effect(1, AudioEffectLowPassFilter.new())
	AudioServer.add_bus_effect(1, AudioEffectAmplify.new(), 0)
	AudioServer.set_bus_effect_enabled(1, 1, false)
	bus["fx"] = [AudioServer.get_bus_effect_count(1), AudioServer.get_bus_effect(1, 0).get_class(),
		AudioServer.get_bus_effect(1, 1).get_class(), AudioServer.is_bus_effect_enabled(1, 0), AudioServer.is_bus_effect_enabled(1, 1)]
	bus["vol"] = [AudioServer.get_bus_volume_db(1), AudioServer.is_bus_mute(2), AudioServer.is_bus_mute(1),
		AudioServer.get_bus_index("Music"), AudioServer.get_bus_index("Music 2"), AudioServer.get_bus_index("Nope")]
	AudioServer.move_bus(1, 3)
	names = []
	for i in AudioServer.bus_count:
		names.append(AudioServer.get_bus_name(i))
	bus["names_moved"] = names
	AudioServer.remove_bus(2)
	names = []
	for i in AudioServer.bus_count:
		names.append(AudioServer.get_bus_name(i))
	bus["names3"] = names
	AudioServer.bus_count = 2
	bus["count_set"] = AudioServer.bus_count
	out["bus"] = bus
	var lpf := AudioEffectLowPassFilter.new()
	var lim: AudioEffect = ClassDB.instantiate("AudioEffectHardLimiter")
	out["fx_defaults"] = [lpf.cutoff_hz, lpf.resonance, lpf.gain, lpf.db, ClassDB.class_exists("AudioEffectHardLimiter"),
		lim.get("ceiling_db"), lim.get("pre_gain_db"), lim.get("release")]
	var pl := AudioStreamPlayer.new()
	out["player_defaults"] = [pl.volume_db, pl.pitch_scale, String(pl.bus), pl.max_polyphony, pl.autoplay, pl.playing, pl.stream_paused]
	pl.free()
	var wavs := {}
	for f in ["tap", "sale_chime", "baraat_band", "typewriter", "music_loop", "amb_day"]:
		var wp: String = repo + "/assets/audio/" + f + ".wav"
		var op: String = repo + "/assets/audio/" + f + ".ogg"
		if FileAccess.file_exists(wp):
			var w := AudioStreamWAV.load_from_file(wp)
			wavs[f] = [w.get_length(), w.mix_rate, w.stereo, w.format, w.loop_mode]
		elif FileAccess.file_exists(op):
			var o := AudioStreamOggVorbis.load_from_file(op)
			wavs[f] = [o.get_length(), o.loop]
	out["streams"] = wavs

	# --- constants
	out["consts"] = {
		"Image.FORMAT_L8": Image.FORMAT_L8, "Image.FORMAT_RGB8": Image.FORMAT_RGB8, "Image.FORMAT_RGBA8": Image.FORMAT_RGBA8,
		"Image.FORMAT_RGBAF": Image.FORMAT_RGBAF, "Image.FORMAT_DXT5": Image.FORMAT_DXT5, "Image.FORMAT_ETC2_RGBA8": Image.FORMAT_ETC2_RGBA8,
		"Image.FORMAT_ASTC_4x4": Image.FORMAT_ASTC_4x4,
		"Image.INTERPOLATE_BILINEAR": Image.INTERPOLATE_BILINEAR, "Image.INTERPOLATE_LANCZOS": Image.INTERPOLATE_LANCZOS,
		"Image.ALPHA_BLEND": Image.ALPHA_BLEND,
		"FileAccess.READ": FileAccess.READ, "FileAccess.WRITE": FileAccess.WRITE, "FileAccess.READ_WRITE": FileAccess.READ_WRITE,
		"FileAccess.WRITE_READ": FileAccess.WRITE_READ,
		"AudioStreamWAV.LOOP_FORWARD": AudioStreamWAV.LOOP_FORWARD, "AudioStreamWAV.LOOP_BACKWARD": AudioStreamWAV.LOOP_BACKWARD,
		"AudioStreamWAV.FORMAT_QOA": AudioStreamWAV.FORMAT_QOA, "AudioEffectFilter.FILTER_24DB": AudioEffectFilter.FILTER_24DB,
		"Time.WEEKDAY_SATURDAY": Time.WEEKDAY_SATURDAY, "Time.MONTH_DECEMBER": Time.MONTH_DECEMBER,
		"Performance.TIME_FPS": Performance.TIME_FPS, "Performance.OBJECT_NODE_COUNT": Performance.OBJECT_NODE_COUNT,
		"Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME": Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME,
		"Performance.RENDER_BUFFER_MEM_USED": Performance.RENDER_BUFFER_MEM_USED,
		"Performance.AUDIO_OUTPUT_LATENCY": Performance.AUDIO_OUTPUT_LATENCY,
		"DisplayServer.SCREEN_PORTRAIT": DisplayServer.SCREEN_PORTRAIT, "DisplayServer.SCREEN_SENSOR": DisplayServer.SCREEN_SENSOR,
		"DisplayServer.WINDOW_MODE_FULLSCREEN": DisplayServer.WINDOW_MODE_FULLSCREEN,
		"DisplayServer.SCREEN_WITH_KEYBOARD_FOCUS": DisplayServer.SCREEN_WITH_KEYBOARD_FOCUS,
		"DisplayServer.FEATURE_TOUCHSCREEN": DisplayServer.FEATURE_TOUCHSCREEN, "DisplayServer.FEATURE_CLIPBOARD": DisplayServer.FEATURE_CLIPBOARD,
		"DisplayServer.FEATURE_VIRTUAL_KEYBOARD": DisplayServer.FEATURE_VIRTUAL_KEYBOARD,
		"DisplayServer.KEYBOARD_TYPE_URL": DisplayServer.KEYBOARD_TYPE_URL,
		"Input.MOUSE_MODE_CAPTURED": Input.MOUSE_MODE_CAPTURED, "Input.MOUSE_MODE_CONFINED_HIDDEN": Input.MOUSE_MODE_CONFINED_HIDDEN,
		"Input.CURSOR_POINTING_HAND": Input.CURSOR_POINTING_HAND, "Input.CURSOR_HELP": Input.CURSOR_HELP,
		"ResourceLoader.THREAD_LOAD_LOADED": ResourceLoader.THREAD_LOAD_LOADED, "ResourceLoader.CACHE_MODE_REPLACE_DEEP": ResourceLoader.CACHE_MODE_REPLACE_DEEP,
		"RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME": RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME,
		"RenderingServer.RENDERING_INFO_VIDEO_MEM_USED": RenderingServer.RENDERING_INFO_VIDEO_MEM_USED,
		"Geometry2D.OPERATION_XOR": Geometry2D.OPERATION_XOR, "Geometry2D.END_ROUND": Geometry2D.END_ROUND,
		"AudioServer.SPEAKER_SURROUND_71": AudioServer.SPEAKER_SURROUND_71,
		"ERR_UNAVAILABLE": ERR_UNAVAILABLE, "ERR_FILE_NOT_FOUND": ERR_FILE_NOT_FOUND, "ERR_FILE_CANT_OPEN": ERR_FILE_CANT_OPEN,
		"ERR_FILE_CANT_WRITE": ERR_FILE_CANT_WRITE, "ERR_FILE_EOF": ERR_FILE_EOF, "ERR_CANT_OPEN": ERR_CANT_OPEN,
		"ERR_INVALID_DATA": ERR_INVALID_DATA, "ERR_PARSE_ERROR": ERR_PARSE_ERROR, "ERR_FILE_NO_PERMISSION": ERR_FILE_NO_PERMISSION,
		"ERR_DOES_NOT_EXIST": ERR_DOES_NOT_EXIST,
	}
	out["version_info"] = Engine.get_version_info()

	var f := FileAccess.open(OS.get_environment("REF_OUT"), FileAccess.WRITE)
	f.store_string(JSON.stringify(out, " "))
	f.close()
	print("wrote ", OS.get_environment("REF_OUT"))
	quit()
