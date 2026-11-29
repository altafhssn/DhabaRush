// 3D layer check against values Godot 4.7.2 printed (tests/ref/3d_ref.json,
// made by tests/ref/3d_ref.gd). JavaScriptCore, no WebGL:
//   sh web/tests/run_3d_test.sh
import './jsc_shim.js';
import { Vector2, Vector3, AABB } from '../src/gd/math.js';
import { Color } from '../src/gd/color.js';
import { Node, SceneTree } from '../src/gd/node.js';
import { Viewport } from '../src/gd/viewport.js';
import { Basis, Transform3D, Quaternion, EULER_ORDER_XYZ } from '../src/gd/transform.js';
import { Node3D, run_pre_render } from '../src/gd/node3d.js';
import { BoxMesh, CylinderMesh, SphereMesh, PlaneMesh, QuadMesh, CapsuleMesh, TorusMesh, PrismMesh, SurfaceTool,
  MeshInstance3D, ARRAY_VERTEX, ARRAY_NORMAL, ARRAY_TEX_UV, ARRAY_INDEX, PRIMITIVE_TRIANGLES } from '../src/gd/mesh.js';
import { Camera3D } from '../src/gd/render3d.js';
import { SubViewport } from '../src/gd/subviewport.js';
import { Curve3D } from '../src/gd/curve3d.js';
import { Area3D, CollisionShape3D, BoxShape3D, PhysicsRayQueryParameters3D } from '../src/gd/picking.js';
import { Gradient, GradientTexture2D } from '../src/gd/texture_types.js';
import { Label3D } from '../src/gd/label3d.js';
import { parse_glb, GltfModels } from '../src/gd/gltf_models.js';
import { StandardMaterial3D, ShaderMaterial, Shader } from '../src/gd/material.js';

const log = (typeof print === 'function') ? print : console.log;
const ROOT = ((typeof scriptArgs !== 'undefined' && scriptArgs[0]) || '/Users/almeer/Documents/HighwayDhaba') + '/';
const ref = JSON.parse(read(ROOT + 'web/tests/ref/3d_ref.json'));
let fails = 0, checks = 0;
const groups = {};
const close = (a, b, tol) => (typeof a === 'number' && typeof b === 'number') ? Math.abs(a - b) <= tol : a === b;
function check(name, got, want, tol = 1e-4) {
  checks++;
  const g = name.split(/[.[ ]/)[0];
  groups[g] ??= [0, 0];
  groups[g][0]++;
  const ok = Array.isArray(want) ? (Array.isArray(got) && got.length === want.length && want.every((w, i) => close(got[i], w, tol)))
    : close(got, want, tol);
  if (!ok) {
    fails++; groups[g][1]++;
    if (fails < 60) log(`FAIL ${name}\n  got  ${JSON.stringify(Array.isArray(got) ? got.slice(0, 40) : got)}\n  want ${JSON.stringify(Array.isArray(want) ? want.slice(0, 40) : want)}`);
  }
}
const v3 = (v) => [v.x, v.y, v.z];
const v2 = (v) => [v.x, v.y];
const bas = (b) => [b.x.x, b.x.y, b.x.z, b.y.x, b.y.y, b.y.z, b.z.x, b.z.y, b.z.z];
const xf = (t) => bas(t.basis).concat(v3(t.origin));
const box = (a) => v3(a.position).concat(v3(a.size));
const flat3 = (a) => a.flatMap(v => [v.x, v.y, v.z]);
const flat2 = (a) => a.flatMap(v => [v.x, v.y]);

// ---------------------------------------------------------------- Basis / Transform3D
{
  const b = Basis.from_euler(new Vector3(0.3, -0.7, 0.2));
  const b2 = new Basis(new Vector3(1, 2, 3).normalized(), 0.8);
  const t = new Transform3D(b.scaled(new Vector3(1.5, 1.5, 1.5)), new Vector3(3, -1, 2));
  check('basis.from_euler', bas(b), ref.basis_from_euler);
  check('basis.euler_back', v3(b.get_euler()), ref.basis_euler_back);
  check('basis.axis_angle', bas(b2), ref.basis_axis_angle);
  check('basis.mul', bas(b.mul(b2)), ref.basis_mul);
  check('basis.inverse', bas(b2.scaled(new Vector3(2, 3, 0.5)).inverse()), ref.basis_inverse);
  check('basis.xform', v3(b.mul(new Vector3(1, -2, 0.5))), ref.basis_xform);
  check('basis.scaled', bas(b.scaled(new Vector3(2, 3, 4))), ref.basis_scaled);
  check('basis.get_scale', v3(b.scaled(new Vector3(2, 3, 4)).get_scale()), ref.basis_get_scale);
  check('basis.euler_xyz', bas(Basis.from_euler(new Vector3(0.3, -0.7, 0.2), EULER_ORDER_XYZ)), ref.basis_euler_xyz);
  check('basis.euler_gimbal', v3(Basis.from_euler(new Vector3(Math.PI / 2, 0.4, 0.1)).get_euler()), ref.basis_euler_gimbal);
  check('basis.euler_wide', v3(Basis.from_euler(new Vector3(2.5, 0.3, -2.8)).get_euler()), ref.basis_euler_wide);
  const q = b.get_rotation_quaternion();
  check('basis.quat', [q.x, q.y, q.z, q.w], ref.quat);
  check('basis.from_quat', bas(new Basis(new Quaternion(new Vector3(0, 1, 0), 0.5))), ref.basis_from_quat);
  check('basis.ortho', bas(b.scaled(new Vector3(2, 1, 3)).orthonormalized()), ref.basis_ortho);
  check('basis.looking_at', bas(Basis.looking_at(new Vector3(1, -0.5, -2), Vector3.UP)), ref.basis_looking_at);
  check('basis.rotated', bas(b.rotated(new Vector3(0, 0, 1), 0.7)), ref.basis_rotated);
  check('basis.slerp', bas(b.slerp(b2, 0.3)), ref.basis_slerp);
  check('xform.inverse', xf(t.affine_inverse()), ref.t_inverse);
  check('xform.xform', v3(t.mul(new Vector3(0.5, 1, -2))), ref.t_xform);
  check('xform.xform_inv', v3(t.xform_inv(new Vector3(0.5, 1, -2))), ref.t_xform_inv);
  check('xform.mul', xf(t.mul(new Transform3D(b2, new Vector3(1, 0, 0)))), ref.t_mul);
  check('xform.aabb', box(t.mul(new AABB(new Vector3(-1, 0, -0.5), new Vector3(2, 1, 1)))), ref.t_aabb);
  check('xform.looking_at', xf(new Transform3D(new Basis(), new Vector3(1, 2, 3)).looking_at(new Vector3(4, 0, -1), Vector3.UP)), ref.t_looking_at);
  check('xform.translated', xf(t.translated(new Vector3(1, 2, 3))), ref.t_translated);
  check('xform.translated_local', xf(t.translated_local(new Vector3(1, 2, 3))), ref.t_translated_local);
  check('xform.rotated', xf(t.rotated(new Vector3(0, 1, 0), 0.4)), ref.t_rotated);
  check('xform.scaled', xf(t.scaled(new Vector3(2, 2, 2))), ref.t_scaled);
  check('xform.interpolate', xf(t.interpolate_with(new Transform3D(b2, new Vector3(0, 5, 0)), 0.25)), ref.t_interp);
}

// ---------------------------------------------------------------- Node3D
const tree = new SceneTree(new Viewport());
const root = tree.root;
{
  const p = new Node3D(); p.name = 'P';
  root.add_child(p);
  p.position = new Vector3(1, 2, 3);
  p.rotation = new Vector3(0.2, 0.5, -0.1);
  p.scale = new Vector3(2, 2, 2);
  const c = new Node3D();
  p.add_child(c);
  c.position = new Vector3(0.5, 0, -1);
  c.rotation_degrees = new Vector3(10, 20, 30);
  check('node.basis', bas(p.basis), ref.n_basis);
  const pq = p.quaternion;
  check('node.quat', [pq.x, pq.y, pq.z, pq.w], ref.n_quat);
  check('node.c_global_pos', v3(c.global_position), ref.n_c_global_pos);
  check('node.c_global_xf', xf(c.global_transform), ref.n_c_global_xf);
  check('node.c_global_rot', v3(c.global_rotation), ref.n_c_global_rot);
  check('node.c_global_basis', bas(c.global_basis), ref.n_c_global_basis);
  check('node.to_global', v3(c.to_global(new Vector3(1, 1, 1))), ref.n_to_global);
  check('node.to_local', v3(c.to_local(new Vector3(0, 0, 0))), ref.n_to_local);
  c.global_position = new Vector3(5, 5, 5);
  check('node.local_after_gp', v3(c.position), ref.n_c_local_after_gp);
  c.global_rotation = new Vector3(0.1, 0.2, 0.3);
  check('node.rot_after_gr', v3(c.rotation), ref.n_c_rot_after_gr);
  const l = new Node3D();
  root.add_child(l);
  l.position = new Vector3(1, 1, 1);
  l.look_at(new Vector3(3, 0, -2));
  check('node.look_at_rot', v3(l.rotation), ref.n_look_at_rot);
  check('node.look_at_basis', bas(l.basis), ref.n_look_at_basis);
  l.look_at(new Vector3(3, 0, -2), Vector3.UP, true);
  check('node.look_at_front', bas(l.basis), ref.n_look_at_front);
  l.scale = new Vector3(2, 2, 2);
  l.look_at(new Vector3(0, 5, 0));
  check('node.look_at_scaled', bas(l.basis), ref.n_look_at_scaled);
  l.look_at_from_position(new Vector3(-1, 2, 0), new Vector3(0, 0, 0));
  check('node.look_at_from', xf(l.transform), ref.n_look_at_from);
  const r = new Node3D();
  root.add_child(r);
  r.rotate_x(0.3); r.rotate_y(0.5); r.rotate_object_local(new Vector3(0, 0, 1), 0.4); r.translate(new Vector3(1, 0, 0));
  r.rotate_z(-0.2); r.global_translate(new Vector3(0, 1, 0)); r.scale_object_local(new Vector3(1, 2, 1));
  check('node.rotate_xf', xf(r.transform), ref.n_rotate_xf);
  check('node.rotate_euler', v3(r.rotation), ref.n_rotate_euler);
  check('node.rotate_scale', v3(r.scale), ref.n_rotate_scale);
  const q3 = new Node3D();
  q3.transform = new Transform3D(Basis.from_euler(new Vector3(2.5, 0.3, -2.8)).scaled(new Vector3(1, 3, 2)), new Vector3(1, 2, 3));
  check('node.rot_from_xf', v3(q3.rotation), ref.n_rot_from_xf);
  check('node.scale_from_xf', v3(q3.scale), ref.n_scale_from_xf);
  q3.rotation = new Vector3(4, -5, 7);
  check('node.rot_raw', v3(q3.rotation), ref.n_rot_raw);
  check('node.rot_raw_basis', bas(q3.basis), ref.n_rot_raw_basis);
  q3.basis = new Basis(new Vector3(0, 0, 1), 0.5).scaled(new Vector3(-1, 1, 1));
  check('node.neg_scale', v3(q3.scale), ref.n_neg_scale);
  check('node.neg_rot', v3(q3.rotation), ref.n_neg_rot);
  const mid = new Node();
  p.add_child(mid);
  const g = new Node3D();
  mid.add_child(g);
  g.position = new Vector3(1, 0, 0);
  check('node.through_node_global', v3(g.global_position), ref.n_through_node_global);
  p.visible = false;
  check('node.vis_through_node', g.is_visible_in_tree(), ref.n_vis_through_node);
  check('node.vis_child', c.is_visible_in_tree(), ref.n_vis_child);
  p.visible = true;
  const tl = new Node3D();
  c.add_child(tl);
  tl.top_level = true;
  tl.position = new Vector3(1, 1, 1);
  check('node.top_level_global', v3(tl.global_position), ref.n_top_level_global);
  const tl2 = new Node3D();
  c.add_child(tl2);
  tl2.position = new Vector3(1, 1, 1);
  const before = tl2.global_position;
  tl2.top_level = true;
  check('node.top_level_switch', v3(before).concat(v3(tl2.global_position), v3(tl2.position)), ref.n_top_level_switch);
}

// ---------------------------------------------------------------- primitive meshes
{
  const mk = (C, props) => { const m = new C(); for (const k in props) m[k] = props[k]; return m; };
  const meshes = {
    box: mk(BoxMesh, { size: new Vector3(1, 2, 3) }),
    box_sub: mk(BoxMesh, { size: new Vector3(0.6, 0.4, 0.2), subdivide_width: 1, subdivide_height: 2 }),
    cyl: mk(CylinderMesh, { top_radius: 0.3, bottom_radius: 0.5, height: 1.2, radial_segments: 6, rings: 2 }),
    cone: mk(CylinderMesh, { top_radius: 0, bottom_radius: 0.5, height: 1, radial_segments: 5, rings: 0, cap_bottom: false }),
    sphere: mk(SphereMesh, { radius: 0.26, height: 0.5, radial_segments: 6, rings: 4 }),
    hemi: mk(SphereMesh, { radius: 0.4, height: 0.4, radial_segments: 5, rings: 3, is_hemisphere: true }),
    plane: mk(PlaneMesh, { size: new Vector2(1, 1) }),
    plane_sub: mk(PlaneMesh, { size: new Vector2(2, 1), subdivide_width: 1, subdivide_depth: 2, center_offset: new Vector3(0.1, 0.2, 0.3) }),
    plane_x: mk(PlaneMesh, { size: new Vector2(2, 1), orientation: 0 }),
    quad: mk(QuadMesh, { size: new Vector2(0.346, 0.5) }),
    capsule: mk(CapsuleMesh, { radius: 0.4, height: 1.15, radial_segments: 6, rings: 2 }),
    torus: mk(TorusMesh, { inner_radius: 0.125, outer_radius: 0.19, rings: 6, ring_segments: 4 }),
    prism: mk(PrismMesh, { size: new Vector3(1, 2, 0.5), left_to_right: 0.3 }),
  };
  for (const [k, m] of Object.entries(meshes)) {
    const a = m.get_mesh_arrays(), w = ref.prim[k];
    check(`prim.${k}.v`, flat3(a[ARRAY_VERTEX]), w.v);
    check(`prim.${k}.n`, flat3(a[ARRAY_NORMAL]), w.n, 2e-4);
    check(`prim.${k}.uv`, flat2(a[ARRAY_TEX_UV]), w.uv);
    check(`prim.${k}.i`, a[ARRAY_INDEX], w.i);
    check(`prim.${k}.aabb`, box(m.get_aabb()), w.aabb);
  }
  const classes = { BoxMesh, CylinderMesh, SphereMesh, PlaneMesh, QuadMesh, CapsuleMesh, TorusMesh, PrismMesh };
  for (const [k, C] of Object.entries(classes)) {
    const m = new C(), a = m.get_mesh_arrays();
    check(`prim.default ${k}`, [a[ARRAY_VERTEX].length, a[ARRAY_INDEX].length].concat(box(m.get_aabb())), ref.prim.defaults[k]);
  }
  // SurfaceTool
  const pts = [new Vector3(0, 0, 0), new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(1, 0, 0), new Vector3(1, 1, 0.5), new Vector3(0, 1, 0)];
  const st = new SurfaceTool();
  st.begin(PRIMITIVE_TRIANGLES);
  for (const p of pts) { st.set_color(new Color(1, 0, 0)); st.set_uv(new Vector2(p.x, p.y)); st.add_vertex(p); }
  st.generate_normals();
  const am = st.commit();
  const sa = am.surface_get_arrays(0);
  check('surface.normals', flat3(sa[ARRAY_NORMAL]), ref.st_normals, 2e-4);
  check('surface.vcount', sa[ARRAY_VERTEX].length, ref.st_vcount);
  check('surface.aabb', box(am.get_aabb()), ref.st_aabb);
  const st2 = new SurfaceTool();
  st2.begin(PRIMITIVE_TRIANGLES);
  for (const p of pts) st2.add_vertex(p);
  st2.index();
  st2.generate_normals();
  const sa2 = st2.commit_to_arrays();
  check('surface.indexed_vcount', sa2[ARRAY_VERTEX].length, ref.st2_vcount);
  check('surface.indexed_index', sa2[ARRAY_INDEX], ref.st2_index);
  check('surface.indexed_normals', flat3(sa2[ARRAY_NORMAL]), ref.st2_normals, 1e-5);
  // a MeshInstance3D builds its THREE surfaces before render (counter-clockwise for three.js)
  const mi = new MeshInstance3D();
  mi.mesh = meshes.box;
  root.add_child(mi);
  run_pre_render();
  const g = mi._surf3[0].geometry;
  const gi = Array.from(g.getIndex().array).slice(0, 6);
  check('surface.flipped_winding', gi, [0, 4, 2, 2, 4, 6]);
}

// ---------------------------------------------------------------- cameras
function cam_dump(cam, pts, scr) {
  const d = { unproject: [], behind: [], in_frustum: [], ray_origin: [], ray_normal: [], project_position: [] };
  for (const p of pts) { d.unproject.push(...v2(cam.unproject_position(p))); d.behind.push(cam.is_position_behind(p)); d.in_frustum.push(cam.is_position_in_frustum(p)); }
  for (const s of scr) {
    d.ray_origin.push(...v3(cam.project_ray_origin(s)));
    d.ray_normal.push(...v3(cam.project_ray_normal(s)));
    d.project_position.push(...v3(cam.project_position(s, 7.5)));
  }
  d.proj = cam.get_camera_projection().m;
  d.cam_xf = xf(cam.get_camera_transform());
  d.frustum = cam.get_frustum().flatMap(p => [p.normal.x, p.normal.y, p.normal.z, p.d]);
  return d;
}
// Godot computes cameras in float32: compare relatively, and the far plane's d
// (recovered from a float32 matrix with near / far up to 1:80000) loosely.
function check_cam(name, got, want) {
  for (const k of Object.keys(want)) {
    let g = got[k], w = want[k];
    if (k === 'frustum') { g = g.slice(); w = w.slice(); g[7] = Math.abs(g[7] / w[7] - 1) < 2e-3 ? 1 : g[7] / w[7]; w[7] = 1; }
    const rel = (Array.isArray(w) ? w : [w]).map((x, i) => typeof x === 'number' ? Math.abs(x) : 0);
    checks++;
    const tol = k === 'proj' ? 1e-5 : 5e-5;
    const ok = Array.isArray(w) && Array.isArray(g) && g.length === w.length &&
      w.every((x, i) => typeof x === 'number' ? Math.abs(g[i] - x) <= tol * Math.max(1, rel[i]) : g[i] === x);
    const grp = 'camera';
    groups[grp] ??= [0, 0]; groups[grp][0]++;
    if (!ok) { fails++; groups[grp][1]++; log(`FAIL camera.${name}.${k}\n  got  ${JSON.stringify(g)}\n  want ${JSON.stringify(w)}`); }
  }
}
{
  const vp = new SubViewport();
  vp.size = new Vector2(720, 1280);
  root.add_child(vp);
  const cam = new Camera3D();
  vp.add_child(cam);
  const cb = Basis.from_euler(new Vector3(-50 * Math.PI / 180, 45 * Math.PI / 180, 0));
  cam.projection = Camera3D.PROJECTION_ORTHOGONAL;
  cam.keep_aspect = Camera3D.KEEP_HEIGHT;
  cam.near = 0.05; cam.far = 120; cam.size = 12;
  cam.transform = new Transform3D(cb, new Vector3(2, 0, 3).add(cb.z.mul(30)));
  cam.make_current();
  const pts = [new Vector3(2, 0, 3), new Vector3(0, 0, 0), new Vector3(5, 1.5, -2), new Vector3(-4, 0, 6), new Vector3(2, 20, 3)];
  const scr = [new Vector2(360, 640), new Vector2(0, 0), new Vector2(100, 1000), new Vector2(700, 50)];
  check_cam('ortho', cam_dump(cam, pts, scr), ref.cam_ortho);
  check('camera.current', vp.get_camera_3d() === cam, true);
  const cam2 = new Camera3D();
  vp.add_child(cam2);
  cam2.fov = 50; cam2.near = 0.1; cam2.far = 200;
  cam2.position = new Vector3(1, 6, 9);
  cam2.rotation = new Vector3(-0.5, 0.2, 0.05);
  cam2.make_current();
  check_cam('persp', cam_dump(cam2, pts, scr), ref.cam_persp);
  cam2.h_offset = 0.5; cam2.v_offset = -0.3;
  check_cam('persp_off', cam_dump(cam2, pts, scr), ref.cam_persp_off);
  const vp2 = new SubViewport();
  vp2.size = new Vector2(748, 517);
  root.add_child(vp2);
  const cam3 = new Camera3D();
  vp2.add_child(cam3);
  const k = 0.5 / 5.5;
  cam3.keep_aspect = Camera3D.KEEP_HEIGHT;
  cam3.set_frustum(1.52 * k, new Vector2(-0.15, 0.71 - 1.05).mul(k), 0.5, 9.5);
  cam3.position = new Vector3(0.1, 1.05, 5.5);
  cam3.current = true;
  check_cam('frustum', cam_dump(cam3, [new Vector3(0, 1, 0), new Vector3(-0.5, 0.4, 0.2), new Vector3(0.6, 1.4, -0.3)],
    [new Vector2(374, 258), new Vector2(0, 0), new Vector2(700, 400)]), ref.cam_frustum);
  const vp3 = new SubViewport();
  vp3.size = new Vector2(1280, 720);
  root.add_child(vp3);
  const cam4 = new Camera3D();
  vp3.add_child(cam4);
  cam4.keep_aspect = Camera3D.KEEP_WIDTH;
  cam4.fov = 70;
  cam4.position = new Vector3(0, 2, 5);
  cam4.current = true;
  check_cam('keep_width', cam_dump(cam4, pts, [new Vector2(640, 360), new Vector2(10, 700)]), ref.cam_keep_width);
}

// ---------------------------------------------------------------- Curve3D
{
  const cv = new Curve3D();
  cv.add_point(new Vector3(-30, 0, 4.6));
  cv.add_point(new Vector3(4 - 4.1, 0, 4.6), Vector3.ZERO, new Vector3(1.6, 0, 0));
  cv.add_point(new Vector3(4, 0, 2.2), new Vector3(-1.6, 0, 0));
  const R = ref.curve;
  check('curve.length', cv.get_baked_length(), R.length, 1e-3);
  check('curve.count', cv.get_baked_points().length, R.count);
  const lin = [], cub = [];
  for (const o of [0, 0.1, 5, 17.3, 28, 29.5, 30, 31.2, 31.9, 32.5, 99, -1]) {
    lin.push(...v3(cv.sample_baked(o, false)));
    cub.push(...v3(cv.sample_baked(o, true)));
  }
  check('curve.sample_linear', lin, R.lin, 1e-3);
  check('curve.sample_cubic', cub, R.cub, 1e-3);
  check('curve.closest', [cv.get_closest_offset(new Vector3(1, 0, 4)), cv.get_closest_offset(new Vector3(-10, 3, 4))], R.closest, 1e-3);
  check('curve.closest_pt', v3(cv.get_closest_point(new Vector3(1, 0, 4))), R.closest_pt, 1e-3);
  check('curve.sample', v3(cv.sample(1, 0.5)), R.sample);
  check('curve.points', flat3(cv.get_baked_points()).slice(0, 30), R.points, 1e-3);
  const cv2 = new Curve3D();
  cv2.bake_interval = 0.5;
  cv2.add_point(new Vector3(4, 0, 2.2), Vector3.ZERO, new Vector3(1.6, 0, 0));
  cv2.add_point(new Vector3(8.1, 0, 4.6), new Vector3(-1.6, 0, 0));
  check('curve.length2', cv2.get_baked_length(), R.length2, 1e-3);
  check('curve.count2', cv2.get_baked_points().length, R.count2);
  check('curve.cubic2', v3(cv2.sample_baked(2, true)), R.cub2, 1e-3);
  check('curve.tessellate', cv2.tessellate().length, R.tess);
}

// ---------------------------------------------------------------- ray picking
{
  const a1 = new Area3D(); a1.name = 'A1'; a1.monitoring = false; a1.monitorable = false;
  const cs1 = new CollisionShape3D(); const bs1 = new BoxShape3D(); bs1.size = new Vector3(1, 2, 1.5); cs1.shape = bs1;
  cs1.position = new Vector3(0, 1, 0);
  a1.add_child(cs1); root.add_child(a1);
  a1.position = new Vector3(2, 0, 3); a1.rotation = new Vector3(0, 0.6, 0); a1.scale = new Vector3(1.2, 1, 1);
  const a2 = new Area3D(); a2.name = 'A2'; a2.collision_layer = 2;
  const cs2 = new CollisionShape3D(); const bs2 = new BoxShape3D(); bs2.size = new Vector3(4, 0.5, 4); cs2.shape = bs2;
  const cs2b = new CollisionShape3D(); const bs2b = new BoxShape3D(); bs2b.size = new Vector3(0.5, 0.5, 0.5); cs2b.shape = bs2b;
  cs2b.position = new Vector3(0, 3, 0);
  a2.add_child(cs2); a2.add_child(cs2b); root.add_child(a2);
  a2.position = new Vector3(2, -0.25, 3);
  const areas = [a1, a2];
  const space = root.get_world_3d ? null : null;
  const world = a1.get_world_3d();
  const specs = [
    [new Vector3(2, 10, 3), new Vector3(2, -10, 3), 0xFFFFFFFF, false, []],
    [new Vector3(-5, 1, 3), new Vector3(10, 1, 3), 0xFFFFFFFF, false, []],
    [new Vector3(2, 10, 3), new Vector3(2, -10, 3), 2, false, []],
    [new Vector3(2, 10, 3), new Vector3(2, -10, 3), 0xFFFFFFFF, false, [0]],
    [new Vector3(2, 1, 3), new Vector3(2, 1, 13), 0xFFFFFFFF, true, []],
    [new Vector3(2, 1, 3), new Vector3(2, 1, 13), 0xFFFFFFFF, false, []],
    [new Vector3(30, 10, 3), new Vector3(31, -10, 3), 0xFFFFFFFF, false, []],
    [new Vector3(1.4, 5, 2.2), new Vector3(3.3, -1, 3.7), 0xFFFFFFFF, false, []],
  ];
  specs.forEach((s, i) => {
    const q = new PhysicsRayQueryParameters3D();
    q.from = s[0]; q.to = s[1]; q.collision_mask = s[2]; q.collide_with_areas = true; q.collide_with_bodies = false;
    q.hit_from_inside = s[3]; q.exclude = s[4].map(k => areas[k].get_rid());
    const hit = world.direct_space_state.intersect_ray(q);
    const got = hit.position ? v3(hit.position).concat(v3(hit.normal), [hit.collider.name, hit.shape]) : [];
    check(`ray[${i}]`, got, ref.rays[i], 1e-4);
  });
}

// ---------------------------------------------------------------- gradients
{
  const gr = new Gradient();
  gr.offsets = [0, 0.55, 1];
  gr.colors = [new Color(0, 0, 0, 0.35), new Color(0, 0, 0, 0.35), new Color(0, 0, 0, 0)];
  const gt = new GradientTexture2D();
  gt.gradient = gr; gt.fill = GradientTexture2D.FILL_RADIAL; gt.fill_from = new Vector2(0.5, 0.5); gt.fill_to = new Vector2(1, 0.5);
  gt.width = 64; gt.height = 64;
  const row = [];
  for (let x = 0; x < 64; x += 4) row.push(gt._get_pixel(x, 32).a);
  row.push(gt._get_pixel(0, 0).a, gt._get_pixel(63, 63).a);
  check('gradient.radial_row', row, ref.grad_row, 1e-6);
  const gr2 = new Gradient();
  gr2.add_point(0.3, new Color(1, 0, 0));
  check('gradient.sample', [gr2.sample(0).r, gr2.sample(0.15).g, gr2.sample(0.3).r, gr2.sample(0.65).g, gr2.get_point_count()], ref.grad_sample, 1e-6);
  const gt2 = new GradientTexture2D();
  gt2.gradient = gr2; gt2.width = 8; gt2.height = 2;
  const r2 = [];
  for (let x = 0; x < 8; x++) r2.push(gt2._get_pixel(x, 0).r);
  check('gradient.linear_row', r2, ref.grad_linear, 1e-6);
}

// ---------------------------------------------------------------- Label3D layout (Godot's Baloo 2 metrics as a stub Font)
{
  const [asc, desc, , w] = ref.font_metrics;
  const font = { get_ascent: () => asc, get_descent: () => desc, get_height: () => asc + desc,
    get_string_size: () => new Vector2(w, asc + desc), _css: (s) => `800 ${s}px sans-serif`, _iid: 1 };
  const l = new Label3D();
  l.font = font; l.text = 'DHABA RUSH'; l.font_size = 96; l.pixel_size = 0.0028; l.outline_size = 14;
  l._layout('DHABA RUSH'.length ? 'DHABA RUSH' : '', font, 96, 0);
  check('label.aabb', box(l._box), ref.label_aabb[0], 1e-5);
}

// ---------------------------------------------------------------- materials
{
  const m = new StandardMaterial3D();
  m.albedo_color = new Color(1, 0, 0, 0.5);
  const d = m.duplicate();
  d.no_depth_test = true;
  check('material.duplicate_independent', [m.no_depth_test, d.no_depth_test, d.albedo_color.r], [false, true, 1]);
  check('material.property_list', m.get_property_list().some(p => p.name === 'albedo_color' && (p.usage & 2)), true);
  const sh = new Shader();
  sh.code = 'shader_type spatial;\nrender_mode unshaded, blend_mix, depth_draw_never, cull_disabled, shadows_disabled;\n' +
    'uniform float progress = 0.0;\nuniform vec4 band_color : source_color = vec4(0.494, 0.827, 0.435, 1.0);\nuniform float band_in = 0.42;\nvoid fragment() {}';
  const sm = new ShaderMaterial();
  sm.shader = sh;
  sm.set_shader_parameter('progress', 0.5);
  check('material.shader_port', sh._port, 'radial_timer');
  check('material.shader_param', [sm.get_shader_parameter('progress'), sm.get_shader_parameter('band_in')], [0.5, null]);
  const t3 = sm._three();
  const bc = t3.uniforms.band_color.value;
  check('material.source_color_linear', [bc.x, bc.w], [new Color(0.494, 0.827, 0.435).srgb_to_linear().r, 1], 1e-6);
}

// ---------------------------------------------------------------- glTF loader vs Godot's import
{
  const gl = ref.gltf;
  for (const id of Object.keys(gl)) {
    const path = 'res://assets/models/' + id + '.glb';
    const u8 = readFile(ROOT + 'web/assets/models/' + id + '.glb', 'binary');
    const buf = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
    await parse_glb(buf, path, ROOT + 'web/assets/models/');
    const n = GltfModels.make(id);
    const list = [];
    const walk = (x, rootn) => {
      list.push(x);
      for (const c of x.get_children()) walk(c, rootn);
    };
    walk(n, n);
    const want = gl[id];
    check(`gltf.${id}.count`, list.length, want.length);
    for (let i = 0; i < Math.min(list.length, want.length); i++) {
      const g = list[i], w = want[i];
      const path_g = i === 0 ? '.' : String(n.get_path_to ? n.get_path_to(g) : g.name);
      check(`gltf.${id}[${i}].name`, i === 0 ? '.' : g.name, i === 0 ? '.' : w.name);
      const cls = g instanceof MeshInstance3D ? 'MeshInstance3D' : 'Node3D';
      check(`gltf.${id}[${i}].class`, cls, w.class === 'ImporterMeshInstance3D' ? 'MeshInstance3D' : w.class);
      if (i > 0) check(`gltf.${id}[${i}].owner`, g.owner === n, true);
      if (w.pos) check(`gltf.${id}[${i}].trs`, v3(g.position).concat(v3(g.rotation), v3(g.scale)), w.pos.concat(w.rot, w.scale), 1e-5);
      if (w.surfaces !== undefined && g instanceof MeshInstance3D) {
        check(`gltf.${id}[${i}].surfaces`, g.mesh.get_surface_count(), w.surfaces);
        check(`gltf.${id}[${i}].aabb`, box(g.get_aabb()), w.aabb, 1.5e-3);
        const m = g.get_active_material(0), wm = w.mats[0];
        check(`gltf.${id}[${i}].material`, [m.roughness, m.metallic, m.metallic_specular, m.cull_mode, m.texture_filter, m.shading_mode,
          m.transparency, m.vertex_color_use_as_albedo, !!m.albedo_texture],
          [wm.roughness, wm.metallic, wm.specular, wm.cull, wm.filter, wm.shading, wm.transparency, wm.vcol, wm.tex], 1e-6);
        if (wm.tex) check(`gltf.${id}[${i}].palette_path`, m.albedo_texture.resource_path.endsWith('_' + wm.tex_name + '.png'), true);
      }
    }
    // find_child (owned) reaches the named parts
    if (id === 'bablu') check('gltf.find_child', ['head', 'arm_l', 'leg_r'].map(k => !!n.find_child(k)).concat([n.find_child('head__mesh')]), [true, true, true, null]);
  }
  check('gltf.shared_palette_material', GltfModels._materials.size <= 4, true);
}

// ---------------------------------------------------------------- friend visits step 3: helping taps in the world
// The real galla_node.js, station_node.js, waiter.js and sim.js (run_3d_test.sh
// copies web/src/game beside the runtime). No autoload is booted and no scene is
// built: the objects are made with `new` and their state set by hand, so this
// covers help_ready() / help_now() and Sim.help() / help_targets() only. What a
// help does next (_complete() on the next frame, the waiter's faster walk in
// _process, the reset in go_home() / _after_serve()) needs Game and a scene and
// is NOT run here. Not compared with Godot numbers: the rules are checked directly.
{
  const { GallaNode } = await import('../src/game/v3/world/galla_node.js');
  const { StationNode, Slot } = await import('../src/game/v3/world/station_node.js');
  const { Waiter } = await import('../src/game/v3/world/waiter.js');
  const { Sim } = await import('../src/game/v3/world/sim.js');
  const T = (name, cond) => check('help.' + name, !!cond, true);

  // -- the cash counter
  const g = new GallaNode();
  T('galla.const', GallaNode.HELP_MIN_LEFT === 0.4);
  T('galla.idle_not_ready', !g.help_ready() && !g.help_now());
  g._phase = GallaNode.P.RUN;
  g._duration = 2.0;
  g._elapsed = 0.5;
  T('galla.no_client_not_ready', !g.help_ready());
  g.client = new Node3D();
  T('galla.ready', g.help_ready());
  g._elapsed = 1.7;
  T('galla.under_min_left_not_ready', !g.help_ready() && !g.help_now() && g._elapsed === 1.7);
  g._elapsed = 0.5;
  g._phase = GallaNode.P.DELAY;
  T('galla.delay_not_ready', !g.help_ready());
  g._phase = GallaNode.P.RUN;
  T('galla.help_now', g.help_now() === true && g._elapsed === g._duration && g._phase === GallaNode.P.RUN);
  T('galla.once', !g.help_ready() && g.help_now() === false);

  // -- a food counter: the dish with the longest wait left
  const st = new StationNode();
  const slot = (phase, duration, elapsed, ticket = {}) => { const s = new Slot(); s.phase = phase; s.duration = duration; s.elapsed = elapsed; s.ticket = ticket; return s; };
  T('station.const', StationNode.HELP_MIN_LEFT === 0.4);
  T('station.no_slots_not_ready', !st.help_ready() && !st.help_now());
  const a = slot(StationNode.P.RUN, 3.0, 2.0), b = slot(StationNode.P.RUN, 6.0, 1.0), c = slot(StationNode.P.DELAY, 9.0, 0.0),
    d = slot(StationNode.P.RUN, 9.0, 0.0, null), e = slot(StationNode.P.RUN, 2.0, 1.7);
  st.slots = [a, b, c, d, e];
  T('station.ready', st.help_ready() && st._help_slot() === b);
  T('station.help_now_longest', st.help_now() === true && b.elapsed === 6.0 && a.elapsed === 2.0 && c.elapsed === 0.0 && d.elapsed === 0.0);
  T('station.next_longest', st._help_slot() === a && st.help_now() === true && a.elapsed === 3.0);
  T('station.rest_not_ready', !st.help_ready() && st.help_now() === false && e.elapsed === 1.7 && d.elapsed === 0.0);

  // -- a waiter: once per trip, on the way to the pass or to a table
  const w = new Waiter();
  T('waiter.const', Waiter.HELP_BOOST === 3.0 && w.help_boost === 1.0);
  const by_state = {};
  for (const k of Object.keys(Waiter.W)) { w.state = Waiter.W[k]; by_state[k] = w.help_ready(); }
  T('waiter.ready_states', Object.keys(by_state).filter(k => by_state[k]).sort().join() === 'TO_PASS,TO_TABLE');
  w.state = Waiter.W.IDLE;
  T('waiter.idle_refused', w.help_now() === false && w.help_boost === 1.0);
  w.state = Waiter.W.TO_PASS;
  T('waiter.help_now', w.help_now() === true && w.help_boost === 3.0);
  w.state = Waiter.W.TO_TABLE;
  T('waiter.once_per_trip', !w.help_ready() && w.help_now() === false && w.help_boost === 3.0);
  w.help_boost = 1.0;
  T('waiter.ready_again_after_reset', w.help_ready());

  // -- Sim.help() and Sim.help_targets() over those objects (_station_order() asks
  // Game, which is not booted here: it is replaced by the list of ids)
  const sim = new Sim();
  const g0 = new GallaNode(), g1 = new GallaNode();
  g0.index = 0; g1.index = 1;
  g1._phase = GallaNode.P.RUN; g1._duration = 2.0; g1._elapsed = 0.0; g1.client = new Node3D();
  const s_chai = new StationNode(), s_tan = new StationNode();
  s_chai.id = 'chai'; s_tan.id = 'tandoor';
  const ts = slot(StationNode.P.RUN, 4.0, 0.0);
  s_tan.slots = [ts];
  const w0 = new Waiter(), w1 = new Waiter();
  w0.index = 0; w1.index = 1;
  w1.state = Waiter.W.TO_TABLE;
  sim.gallas = [g0, g1];
  sim.stations = { chai: s_chai, tandoor: s_tan };
  sim.waiters = [w0, w1];
  sim._station_order = () => ['chai', 'tandoor', 'lassi'];
  const tg = sim.help_targets();
  T('sim.targets', tg.length === 3 && tg.map(t => t.kind + ':' + t.id).join() === 'pay:1,cook:tandoor,carry:1');
  const gf = g1.focus_point(), sf = s_tan.focus_point(), wh = w1.head_position();
  check('help.sim.target_pos', v3(tg[0].pos).concat(v3(tg[1].pos), v3(tg[2].pos)),
    [gf.x, gf.y + 0.5, gf.z, sf.x, sf.y + 0.5, sf.z, wh.x, wh.y + 0.25, wh.z], 1e-9);
  T('sim.targets_ready', tg.every(t => t.ready === true));
  T('sim.help_unknown', sim.help('sweep', 0) === false && sim.help_waiting('sweep') === 0);
  // A help goes to the first thing of its kind that is ready, now.
  T('sim.help_pay', sim.help('pay') === true && g1._elapsed === 2.0 && sim.help_waiting('pay') === 0);
  T('sim.help_cook', sim.help('cook') === true && ts.elapsed === 4.0 && sim.help_waiting('cook') === 0);
  T('sim.help_carry', sim.help('carry') === true && w1.help_boost === 3.0 && sim.help_waiting('carry') === 0);
  // With nothing ready the hands keep a steady home (the first of each kind)
  // and a tap waits for the next payment / dish / trip.
  const tg2 = sim.help_targets();
  T('sim.targets_home', tg2.length === 3 && tg2.map(t => t.kind + ':' + t.id + ':' + t.ready).join() === 'pay:0:false,cook:chai:false,carry:0:false');
  T('sim.help_waits', sim.help('pay') === true && sim.help('pay') === true && sim.help_waiting('pay') === 2);
  sim._tick_help();
  T('sim.help_still_waits', sim.help_waiting('pay') === 2);
  g0._phase = g1._phase; g0.client = g1.client; g0._duration = 2.0; g0._elapsed = 0.0;
  sim._tick_help();
  T('sim.help_goes_to_the_next', g0._elapsed === 2.0 && sim.help_waiting('pay') === 1);
}

const summary = Object.entries(groups).map(([g, [n, f]]) => `${g} ${n - f}/${n}`).join(', ');
log(`3d_test: ${checks - fails}/${checks} match Godot${fails ? `, ${fails} FAILED` : ''}\n  ${summary}`);
if (__warn.length) log('warnings: ' + __warn.slice(0, 5).join(' | '));
