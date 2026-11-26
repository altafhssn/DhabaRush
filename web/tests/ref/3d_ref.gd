## Godot 4.7.2 reference values for web/tests/3d_test.js (3D layer).
## From the repo root:
##   HOME=<scratch> REF_OUT=$PWD/web/tests/ref/3d_ref.json MODELS=$PWD/assets/models \
##     /Applications/Godot.app/Contents/MacOS/Godot --headless --script web/tests/ref/3d_ref.gd
extends SceneTree

var _frame := 0
var out := {}
var _areas: Array = []
var _labels: Array = []


func _process(_delta: float) -> bool:
	_frame += 1
	if _frame == 1:
		setup()
	elif _frame == 4:
		late()
		var f := FileAccess.open(OS.get_environment("REF_OUT"), FileAccess.WRITE)
		f.store_string(JSON.stringify(out))
		f.close()
		return true
	return false


# ---------------------------------------------------------------- helpers
func v3(v: Vector3) -> Array:
	return [v.x, v.y, v.z]


func v2(v: Vector2) -> Array:
	return [v.x, v.y]


func bas(b: Basis) -> Array:
	return [b.x.x, b.x.y, b.x.z, b.y.x, b.y.y, b.y.z, b.z.x, b.z.y, b.z.z]


func xf(t: Transform3D) -> Array:
	return bas(t.basis) + v3(t.origin)


func box(a: AABB) -> Array:
	return v3(a.position) + v3(a.size)


func flat3(arr) -> Array:
	var o := []
	for v in arr:
		o.append_array([v.x, v.y, v.z])
	return o


func flat2(arr) -> Array:
	var o := []
	for v in arr:
		o.append_array([v.x, v.y])
	return o


func mesh_arrays(m: PrimitiveMesh) -> Dictionary:
	var a := m.get_mesh_arrays()
	var d := {}
	d["v"] = flat3(a[Mesh.ARRAY_VERTEX])
	d["n"] = flat3(a[Mesh.ARRAY_NORMAL])
	d["uv"] = flat2(a[Mesh.ARRAY_TEX_UV])
	d["i"] = Array(a[Mesh.ARRAY_INDEX]) if a[Mesh.ARRAY_INDEX] != null else []
	d["aabb"] = box(m.get_aabb())
	return d


# ---------------------------------------------------------------- frame 1
func setup() -> void:
	# --- Basis / Transform3D maths
	var b := Basis.from_euler(Vector3(0.3, -0.7, 0.2))
	var b2 := Basis(Vector3(1, 2, 3).normalized(), 0.8)
	var t := Transform3D(b.scaled(Vector3(1.5, 1.5, 1.5)), Vector3(3, -1, 2))
	out["basis_from_euler"] = bas(b)
	out["basis_euler_back"] = v3(b.get_euler())
	out["basis_axis_angle"] = bas(b2)
	out["basis_mul"] = bas(b * b2)
	out["basis_inverse"] = bas(b2.scaled(Vector3(2, 3, 0.5)).inverse())
	out["basis_xform"] = v3(b * Vector3(1, -2, 0.5))
	out["basis_scaled"] = bas(b.scaled(Vector3(2, 3, 4)))
	out["basis_get_scale"] = v3(b.scaled(Vector3(2, 3, 4)).get_scale())
	out["basis_euler_xyz"] = bas(Basis.from_euler(Vector3(0.3, -0.7, 0.2), EULER_ORDER_XYZ))
	out["basis_euler_gimbal"] = v3(Basis.from_euler(Vector3(PI / 2, 0.4, 0.1)).get_euler())
	out["basis_euler_wide"] = v3(Basis.from_euler(Vector3(2.5, 0.3, -2.8)).get_euler())
	var q := b.get_rotation_quaternion()
	out["quat"] = [q.x, q.y, q.z, q.w]
	out["basis_from_quat"] = bas(Basis(Quaternion(Vector3(0, 1, 0), 0.5)))
	out["basis_ortho"] = bas(b.scaled(Vector3(2, 1, 3)).orthonormalized())
	out["basis_looking_at"] = bas(Basis.looking_at(Vector3(1, -0.5, -2), Vector3.UP))
	out["basis_rotated"] = bas(b.rotated(Vector3(0, 0, 1), 0.7))
	out["basis_slerp"] = bas(b.slerp(b2, 0.3))
	out["t_inverse"] = xf(t.affine_inverse())
	out["t_xform"] = v3(t * Vector3(0.5, 1, -2))
	out["t_xform_inv"] = v3(Vector3(0.5, 1, -2) * t)
	out["t_mul"] = xf(t * Transform3D(b2, Vector3(1, 0, 0)))
	out["t_aabb"] = box(t * AABB(Vector3(-1, 0, -0.5), Vector3(2, 1, 1)))
	out["t_looking_at"] = xf(Transform3D(Basis(), Vector3(1, 2, 3)).looking_at(Vector3(4, 0, -1), Vector3.UP))
	out["t_translated"] = xf(t.translated(Vector3(1, 2, 3)))
	out["t_translated_local"] = xf(t.translated_local(Vector3(1, 2, 3)))
	out["t_rotated"] = xf(t.rotated(Vector3(0, 1, 0), 0.4))
	out["t_scaled"] = xf(t.scaled(Vector3(2, 2, 2)))
	out["t_interp"] = xf(t.interpolate_with(Transform3D(b2, Vector3(0, 5, 0)), 0.25))

	# --- Node3D
	var p := Node3D.new()
	p.name = "P"
	root.add_child(p)
	p.position = Vector3(1, 2, 3)
	p.rotation = Vector3(0.2, 0.5, -0.1)
	p.scale = Vector3(2, 2, 2)
	var c := Node3D.new()
	p.add_child(c)
	c.position = Vector3(0.5, 0, -1)
	c.rotation_degrees = Vector3(10, 20, 30)
	out["n_basis"] = bas(p.basis)
	out["n_quat"] = [p.quaternion.x, p.quaternion.y, p.quaternion.z, p.quaternion.w]
	out["n_c_global_pos"] = v3(c.global_position)
	out["n_c_global_xf"] = xf(c.global_transform)
	out["n_c_global_rot"] = v3(c.global_rotation)
	out["n_c_global_basis"] = bas(c.global_basis)
	out["n_to_global"] = v3(c.to_global(Vector3(1, 1, 1)))
	out["n_to_local"] = v3(c.to_local(Vector3(0, 0, 0)))
	c.global_position = Vector3(5, 5, 5)
	out["n_c_local_after_gp"] = v3(c.position)
	c.global_rotation = Vector3(0.1, 0.2, 0.3)
	out["n_c_rot_after_gr"] = v3(c.rotation)
	var l := Node3D.new()
	root.add_child(l)
	l.position = Vector3(1, 1, 1)
	l.look_at(Vector3(3, 0, -2))
	out["n_look_at_rot"] = v3(l.rotation)
	out["n_look_at_basis"] = bas(l.basis)
	l.look_at(Vector3(3, 0, -2), Vector3.UP, true)
	out["n_look_at_front"] = bas(l.basis)
	l.scale = Vector3(2, 2, 2)
	l.look_at(Vector3(0, 5, 0))
	out["n_look_at_scaled"] = bas(l.basis)
	l.look_at_from_position(Vector3(-1, 2, 0), Vector3(0, 0, 0))
	out["n_look_at_from"] = xf(l.transform)
	var r := Node3D.new()
	root.add_child(r)
	r.rotate_x(0.3)
	r.rotate_y(0.5)
	r.rotate_object_local(Vector3(0, 0, 1), 0.4)
	r.translate(Vector3(1, 0, 0))
	r.rotate_z(-0.2)
	r.global_translate(Vector3(0, 1, 0))
	r.scale_object_local(Vector3(1, 2, 1))
	out["n_rotate_xf"] = xf(r.transform)
	out["n_rotate_euler"] = v3(r.rotation)
	out["n_rotate_scale"] = v3(r.scale)
	var q3 := Node3D.new()
	q3.transform = Transform3D(Basis.from_euler(Vector3(2.5, 0.3, -2.8)).scaled(Vector3(1, 3, 2)), Vector3(1, 2, 3))
	out["n_rot_from_xf"] = v3(q3.rotation)
	out["n_scale_from_xf"] = v3(q3.scale)
	q3.rotation = Vector3(4.0, -5.0, 7.0)
	out["n_rot_raw"] = v3(q3.rotation)
	out["n_rot_raw_basis"] = bas(q3.basis)
	q3.basis = Basis(Vector3(0, 0, 1), 0.5).scaled(Vector3(-1, 1, 1))
	out["n_neg_scale"] = v3(q3.scale)
	out["n_neg_rot"] = v3(q3.rotation)
	var mid := Node.new()
	p.add_child(mid)
	var g := Node3D.new()
	mid.add_child(g)
	g.position = Vector3(1, 0, 0)
	out["n_through_node_global"] = v3(g.global_position)
	p.visible = false
	out["n_vis_through_node"] = g.is_visible_in_tree()
	out["n_vis_child"] = c.is_visible_in_tree()
	p.visible = true
	var tl := Node3D.new()
	c.add_child(tl)
	tl.top_level = true
	tl.position = Vector3(1, 1, 1)
	out["n_top_level_global"] = v3(tl.global_position)
	var tl2 := Node3D.new()
	c.add_child(tl2)
	tl2.position = Vector3(1, 1, 1)
	var before := tl2.global_position
	tl2.top_level = true
	out["n_top_level_switch"] = v3(before) + v3(tl2.global_position) + v3(tl2.position)

	# --- primitive meshes
	var pm := {}
	var bm := BoxMesh.new()
	bm.size = Vector3(1, 2, 3)
	pm["box"] = mesh_arrays(bm)
	var bm2 := BoxMesh.new()
	bm2.size = Vector3(0.6, 0.4, 0.2)
	bm2.subdivide_width = 1
	bm2.subdivide_height = 2
	pm["box_sub"] = mesh_arrays(bm2)
	var cm := CylinderMesh.new()
	cm.top_radius = 0.3
	cm.bottom_radius = 0.5
	cm.height = 1.2
	cm.radial_segments = 6
	cm.rings = 2
	pm["cyl"] = mesh_arrays(cm)
	var cm2 := CylinderMesh.new()
	cm2.top_radius = 0.0
	cm2.bottom_radius = 0.5
	cm2.height = 1.0
	cm2.radial_segments = 5
	cm2.rings = 0
	cm2.cap_bottom = false
	pm["cone"] = mesh_arrays(cm2)
	var sm := SphereMesh.new()
	sm.radius = 0.26
	sm.height = 0.5
	sm.radial_segments = 6
	sm.rings = 4
	pm["sphere"] = mesh_arrays(sm)
	var sm2 := SphereMesh.new()
	sm2.radius = 0.4
	sm2.height = 0.4
	sm2.radial_segments = 5
	sm2.rings = 3
	sm2.is_hemisphere = true
	pm["hemi"] = mesh_arrays(sm2)
	var plm := PlaneMesh.new()
	plm.size = Vector2(1, 1)
	pm["plane"] = mesh_arrays(plm)
	var plm2 := PlaneMesh.new()
	plm2.size = Vector2(2, 1)
	plm2.subdivide_width = 1
	plm2.subdivide_depth = 2
	plm2.center_offset = Vector3(0.1, 0.2, 0.3)
	pm["plane_sub"] = mesh_arrays(plm2)
	var plm3 := PlaneMesh.new()
	plm3.size = Vector2(2, 1)
	plm3.orientation = PlaneMesh.FACE_X
	pm["plane_x"] = mesh_arrays(plm3)
	var qm := QuadMesh.new()
	qm.size = Vector2(0.346, 0.5)
	pm["quad"] = mesh_arrays(qm)
	var cap := CapsuleMesh.new()
	cap.radius = 0.4
	cap.height = 1.15
	cap.radial_segments = 6
	cap.rings = 2
	pm["capsule"] = mesh_arrays(cap)
	var tm := TorusMesh.new()
	tm.inner_radius = 0.125
	tm.outer_radius = 0.19
	tm.rings = 6
	tm.ring_segments = 4
	pm["torus"] = mesh_arrays(tm)
	var prm := PrismMesh.new()
	prm.size = Vector3(1, 2, 0.5)
	prm.left_to_right = 0.3
	pm["prism"] = mesh_arrays(prm)
	# defaults: counts and boxes only
	var defs := {}
	for k in ["BoxMesh", "CylinderMesh", "SphereMesh", "PlaneMesh", "QuadMesh", "CapsuleMesh", "TorusMesh", "PrismMesh"]:
		var m: PrimitiveMesh = ClassDB.instantiate(k)
		var a := m.get_mesh_arrays()
		defs[k] = [a[Mesh.ARRAY_VERTEX].size(), a[Mesh.ARRAY_INDEX].size()] + box(m.get_aabb())
	pm["defaults"] = defs
	out["prim"] = pm

	# SurfaceTool generate_normals + index
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for vv in [Vector3(0, 0, 0), Vector3(1, 0, 0), Vector3(0, 1, 0), Vector3(1, 0, 0), Vector3(1, 1, 0.5), Vector3(0, 1, 0)]:
		st.set_color(Color(1, 0, 0))
		st.set_uv(Vector2(vv.x, vv.y))
		st.add_vertex(vv)
	st.generate_normals()
	var am := st.commit()
	var sa := am.surface_get_arrays(0)
	out["st_normals"] = flat3(sa[Mesh.ARRAY_NORMAL])
	out["st_vcount"] = sa[Mesh.ARRAY_VERTEX].size()
	out["st_index"] = Array(sa[Mesh.ARRAY_INDEX]) if sa[Mesh.ARRAY_INDEX] != null else []
	out["st_aabb"] = box(am.get_aabb())
	var st2 := SurfaceTool.new()
	st2.begin(Mesh.PRIMITIVE_TRIANGLES)
	for vv in [Vector3(0, 0, 0), Vector3(1, 0, 0), Vector3(0, 1, 0), Vector3(1, 0, 0), Vector3(1, 1, 0.5), Vector3(0, 1, 0)]:
		st2.add_vertex(vv)
	st2.index()
	st2.generate_normals()
	var sa2 := st2.commit_to_arrays()
	out["st2_vcount"] = sa2[Mesh.ARRAY_VERTEX].size()
	out["st2_index"] = Array(sa2[Mesh.ARRAY_INDEX])
	out["st2_normals"] = flat3(sa2[Mesh.ARRAY_NORMAL])

	# --- cameras (in SubViewports of known size)
	var vp := SubViewport.new()
	vp.size = Vector2i(720, 1280)
	root.add_child(vp)
	var cam := Camera3D.new()
	vp.add_child(cam)
	var cb := Basis.from_euler(Vector3(deg_to_rad(-50.0), deg_to_rad(45.0), 0.0))
	cam.projection = Camera3D.PROJECTION_ORTHOGONAL
	cam.keep_aspect = Camera3D.KEEP_HEIGHT
	cam.near = 0.05
	cam.far = 120.0
	cam.size = 12.0
	cam.transform = Transform3D(cb, Vector3(2, 0, 3) + cb.z * 30.0)
	cam.make_current()
	var pts := [Vector3(2, 0, 3), Vector3(0, 0, 0), Vector3(5, 1.5, -2), Vector3(-4, 0, 6), Vector3(2, 20, 3)]
	var scr := [Vector2(360, 640), Vector2(0, 0), Vector2(100, 1000), Vector2(700, 50)]
	out["cam_ortho"] = cam_dump(cam, pts, scr)
	var cam2 := Camera3D.new()
	vp.add_child(cam2)
	cam2.fov = 50.0
	cam2.near = 0.1
	cam2.far = 200.0
	cam2.position = Vector3(1, 6, 9)
	cam2.rotation = Vector3(-0.5, 0.2, 0.05)
	cam2.make_current()
	out["cam_persp"] = cam_dump(cam2, pts, scr)
	cam2.h_offset = 0.5
	cam2.v_offset = -0.3
	out["cam_persp_off"] = cam_dump(cam2, pts, scr)
	var vp2 := SubViewport.new()
	vp2.size = Vector2i(748, 517)
	root.add_child(vp2)
	var cam3 := Camera3D.new()
	vp2.add_child(cam3)
	var k := 0.5 / 5.5
	cam3.keep_aspect = Camera3D.KEEP_HEIGHT
	cam3.set_frustum(1.52 * k, Vector2(-0.15, 0.71 - 1.05) * k, 0.5, 9.5)
	cam3.position = Vector3(0.1, 1.05, 5.5)
	cam3.current = true
	out["cam_frustum"] = cam_dump(cam3, [Vector3(0, 1, 0), Vector3(-0.5, 0.4, 0.2), Vector3(0.6, 1.4, -0.3)], [Vector2(374, 258), Vector2(0, 0), Vector2(700, 400)])
	var vp3 := SubViewport.new()
	vp3.size = Vector2i(1280, 720)
	root.add_child(vp3)
	var cam4 := Camera3D.new()
	vp3.add_child(cam4)
	cam4.keep_aspect = Camera3D.KEEP_WIDTH
	cam4.fov = 70.0
	cam4.position = Vector3(0, 2, 5)
	cam4.current = true
	out["cam_keep_width"] = cam_dump(cam4, pts, [Vector2(640, 360), Vector2(10, 700)])

	# --- Curve3D (father_visits.gd shapes)
	var cv := Curve3D.new()
	cv.add_point(Vector3(-30.0, 0.0, 4.6))
	cv.add_point(Vector3(4.0 - 4.1, 0.0, 4.6), Vector3.ZERO, Vector3(1.6, 0.0, 0.0))
	cv.add_point(Vector3(4.0, 0.0, 2.2), Vector3(-1.6, 0.0, 0.0))
	var cd := {}
	cd["length"] = cv.get_baked_length()
	cd["count"] = cv.get_baked_points().size()
	var lin := []
	var cub := []
	for o in [0.0, 0.1, 5.0, 17.3, 28.0, 29.5, 30.0, 31.2, 31.9, 32.5, 99.0, -1.0]:
		lin.append_array(v3(cv.sample_baked(o, false)))
		cub.append_array(v3(cv.sample_baked(o, true)))
	cd["lin"] = lin
	cd["cub"] = cub
	cd["closest"] = [cv.get_closest_offset(Vector3(1.0, 0.0, 4.0)), cv.get_closest_offset(Vector3(-10.0, 3.0, 4.0))]
	cd["closest_pt"] = v3(cv.get_closest_point(Vector3(1.0, 0.0, 4.0)))
	cd["sample"] = v3(cv.sample(1, 0.5))
	cd["points"] = flat3(cv.get_baked_points()).slice(0, 30)
	var cv2 := Curve3D.new()
	cv2.bake_interval = 0.5
	cv2.add_point(Vector3(4.0, 0.0, 2.2), Vector3.ZERO, Vector3(1.6, 0.0, 0.0))
	cv2.add_point(Vector3(8.1, 0.0, 4.6), Vector3(-1.6, 0.0, 0.0))
	cd["length2"] = cv2.get_baked_length()
	cd["count2"] = cv2.get_baked_points().size()
	cd["cub2"] = v3(cv2.sample_baked(2.0, true))
	cd["tess"] = cv2.tessellate().size()
	out["curve"] = cd

	# --- ray picking: two areas, the first rotated and scaled
	var a1 := Area3D.new()
	a1.name = "A1"
	a1.monitoring = false
	a1.monitorable = false
	var cs1 := CollisionShape3D.new()
	var bs1 := BoxShape3D.new()
	bs1.size = Vector3(1, 2, 1.5)
	cs1.shape = bs1
	cs1.position.y = 1.0
	a1.add_child(cs1)
	root.add_child(a1)
	a1.position = Vector3(2, 0, 3)
	a1.rotation = Vector3(0, 0.6, 0)
	a1.scale = Vector3(1.2, 1, 1)
	var a2 := Area3D.new()
	a2.name = "A2"
	a2.collision_layer = 2
	var cs2 := CollisionShape3D.new()
	var bs2 := BoxShape3D.new()
	bs2.size = Vector3(4, 0.5, 4)
	cs2.shape = bs2
	var cs2b := CollisionShape3D.new()
	var bs2b := BoxShape3D.new()
	bs2b.size = Vector3(0.5, 0.5, 0.5)
	cs2b.shape = bs2b
	cs2b.position = Vector3(0, 3, 0)
	a2.add_child(cs2)
	a2.add_child(cs2b)
	root.add_child(a2)
	a2.position = Vector3(2, -0.25, 3)
	_areas = [a1, a2]

	# --- GradientTexture2D (character_rig.gd blob shadow)
	var gr := Gradient.new()
	gr.offsets = PackedFloat32Array([0.0, 0.55, 1.0])
	gr.colors = PackedColorArray([Color(0, 0, 0, 0.35), Color(0, 0, 0, 0.35), Color(0, 0, 0, 0)])
	var gt := GradientTexture2D.new()
	gt.gradient = gr
	gt.fill = GradientTexture2D.FILL_RADIAL
	gt.fill_from = Vector2(0.5, 0.5)
	gt.fill_to = Vector2(1.0, 0.5)
	gt.width = 64
	gt.height = 64
	var gimg := gt.get_image()
	var grow := []
	for x in range(0, 64, 4):
		grow.append(gimg.get_pixel(x, 32).a)
	grow.append(gimg.get_pixel(0, 0).a)
	grow.append(gimg.get_pixel(63, 63).a)
	out["grad_row"] = grow
	var gr2 := Gradient.new()
	gr2.add_point(0.3, Color(1, 0, 0))
	out["grad_sample"] = [gr2.sample(0.0).r, gr2.sample(0.15).g, gr2.sample(0.3).r, gr2.sample(0.65).g, gr2.get_point_count()]
	var gt2 := GradientTexture2D.new()
	gt2.gradient = gr2
	gt2.width = 8
	gt2.height = 2
	var gimg2 := gt2.get_image()
	var row2 := []
	for x in 8:
		row2.append(gimg2.get_pixel(x, 0).r)
	out["grad_linear"] = row2

	# --- Label3D layout with Baloo 2 (wght 800), as main3.gd's name board
	var models: String = OS.get_environment("MODELS")
	var ff := FontFile.new()
	ff.load_dynamic_font(models.path_join("../fonts/Baloo2.ttf"))
	var fv := FontVariation.new()
	fv.base_font = ff
	fv.variation_opentype = {2003265652: 800}
	out["font_metrics"] = [fv.get_ascent(96), fv.get_descent(96), fv.get_height(96), fv.get_string_size("DHABA RUSH", HORIZONTAL_ALIGNMENT_LEFT, -1, 96).x]
	for spec in [["DHABA RUSH", 96, 0.0028, 14], ["+₹120", 56, 0.0045, 14], ["Two\nlines", 80, 0.01, 0], ["W", 128, 0.004, 18]]:
		var lb := Label3D.new()
		lb.font = fv
		lb.text = spec[0]
		lb.font_size = spec[1]
		lb.pixel_size = spec[2]
		lb.outline_size = spec[3]
		root.add_child(lb)
		_labels.append(lb)

	# --- glTF import structure (runtime GLTFDocument, same importer as the editor)
	var gl := {}
	for id in ["bablu", "rani_idle", "hoarding", "tv_set", "car"]:
		var path: String = models.path_join(id + ".glb")
		var doc := GLTFDocument.new()
		var state := GLTFState.new()
		if doc.append_from_file(path, state) != OK:
			continue
		var scene := doc.generate_scene(state)
		var nodes := []
		_dump_tree(scene, scene, nodes)
		gl[id] = nodes
		scene.free()
	out["gltf"] = gl


func _dump_tree(n: Node, scene: Node, acc: Array) -> void:
	var e := {"name": str(n.name), "class": n.get_class(), "path": str(scene.get_path_to(n)),
		"owner": n.owner == scene}
	if n is Node3D:
		var n3 := n as Node3D
		e["pos"] = v3(n3.position)
		e["rot"] = v3(n3.rotation)
		e["scale"] = v3(n3.scale)
	if n is MeshInstance3D or n is ImporterMeshInstance3D:
		var mesh = n.mesh
		e["surfaces"] = mesh.get_surface_count()
		if mesh is ImporterMesh:
			e["aabb"] = box((mesh as ImporterMesh).get_mesh().get_aabb())
		else:
			e["aabb"] = box(mesh.get_aabb())
		var mats := []
		for si in mesh.get_surface_count():
			var m: Material = mesh.get_surface_material(si) if mesh is ImporterMesh else mesh.surface_get_material(si)
			var md := {"class": m.get_class() if m else "null"}
			if m is BaseMaterial3D:
				var bm := m as BaseMaterial3D
				md["albedo"] = [bm.albedo_color.r, bm.albedo_color.g, bm.albedo_color.b, bm.albedo_color.a]
				md["roughness"] = bm.roughness
				md["metallic"] = bm.metallic
				md["specular"] = bm.metallic_specular
				md["cull"] = bm.cull_mode
				md["filter"] = bm.texture_filter
				md["shading"] = bm.shading_mode
				md["transparency"] = bm.transparency
				md["vcol"] = bm.vertex_color_use_as_albedo
				md["vcol_srgb"] = bm.vertex_color_is_srgb
				md["tex"] = bm.albedo_texture != null
				md["tex_name"] = bm.albedo_texture.resource_name if bm.albedo_texture else ""
				md["diffuse"] = bm.diffuse_mode
				md["spec_mode"] = bm.specular_mode
			mats.append(md)
		e["mats"] = mats
	acc.append(e)
	for ch in n.get_children():
		_dump_tree(ch, scene, acc)


func cam_dump(cam: Camera3D, pts: Array, scr: Array) -> Dictionary:
	var d := {}
	var up := []
	var behind := []
	var infr := []
	for p in pts:
		up.append_array(v2(cam.unproject_position(p)))
		behind.append(cam.is_position_behind(p))
		infr.append(cam.is_position_in_frustum(p))
	d["unproject"] = up
	d["behind"] = behind
	d["in_frustum"] = infr
	var ro := []
	var rn := []
	var pp := []
	for s in scr:
		ro.append_array(v3(cam.project_ray_origin(s)))
		rn.append_array(v3(cam.project_ray_normal(s)))
		pp.append_array(v3(cam.project_position(s, 7.5)))
	d["ray_origin"] = ro
	d["ray_normal"] = rn
	d["project_position"] = pp
	var pr := cam.get_camera_projection()
	d["proj"] = [pr.x.x, pr.x.y, pr.x.z, pr.x.w, pr.y.x, pr.y.y, pr.y.z, pr.y.w, pr.z.x, pr.z.y, pr.z.z, pr.z.w, pr.w.x, pr.w.y, pr.w.z, pr.w.w]
	d["cam_xf"] = xf(cam.get_camera_transform())
	var planes := []
	for pl in cam.get_frustum():
		planes.append_array([pl.normal.x, pl.normal.y, pl.normal.z, pl.d])
	d["frustum"] = planes
	return d


# ---------------------------------------------------------------- frame 4
func late() -> void:
	var space := root.get_world_3d().direct_space_state
	var rays := []
	var specs := [
		[Vector3(2, 10, 3), Vector3(2, -10, 3), 0xFFFFFFFF, false, []],
		[Vector3(-5, 1, 3), Vector3(10, 1, 3), 0xFFFFFFFF, false, []],
		[Vector3(2, 10, 3), Vector3(2, -10, 3), 2, false, []],
		[Vector3(2, 10, 3), Vector3(2, -10, 3), 0xFFFFFFFF, false, [0]],
		[Vector3(2, 1, 3), Vector3(2, 1, 13), 0xFFFFFFFF, true, []],
		[Vector3(2, 1, 3), Vector3(2, 1, 13), 0xFFFFFFFF, false, []],
		[Vector3(30, 10, 3), Vector3(31, -10, 3), 0xFFFFFFFF, false, []],
		[Vector3(1.4, 5, 2.2), Vector3(3.3, -1, 3.7), 0xFFFFFFFF, false, []],
	]
	for s in specs:
		var q := PhysicsRayQueryParameters3D.new()
		q.from = s[0]
		q.to = s[1]
		q.collision_mask = s[2]
		q.collide_with_areas = true
		q.collide_with_bodies = false
		q.hit_from_inside = s[3]
		var ex := []
		for i in s[4]:
			ex.append((_areas[i] as Area3D).get_rid())
		q.exclude = ex
		var hit := space.intersect_ray(q)
		if hit.is_empty():
			rays.append([])
		else:
			rays.append(v3(hit["position"]) + v3(hit["normal"]) + [str((hit["collider"] as Node).name), hit["shape"]])
	out["rays"] = rays
	var lab := []
	for lb in _labels:
		lab.append(box((lb as Label3D).get_aabb()))
	out["label_aabb"] = lab
