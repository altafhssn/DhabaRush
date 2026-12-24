# Builds ONLY the Lohri bonfire (tools/blender/v3_lohri.py) and the old dhaba's card picture,
# without the full asset build. Year one, Stage 5 (23 Dec 2026).
#
#   Blender -b --factory-startup -P tools/blender/lohri_build.py -- OUTDIR [--render=DIR]
#     OUTDIR         where deco_lohri.glb goes (a scratch folder, then copy to assets/models/)
#     --render=DIR   review pictures (the bonfire close up by day and by night, and at its place
#                    on the footpath from the game camera) and branch_card.png (Pinky at the old
#                    chai counter, for scripts/v3/ui/branch_popup.gd)
import os, sys, math, bpy
from mathutils import Vector, Euler

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
plain = [a for a in argv if not a.startswith("--")]
if not plain:
    raise SystemExit("usage: lohri_build.py -- OUTDIR [--render=DIR]")
OUTDIR = os.path.abspath(plain[0])
RENDER = next((os.path.abspath(f.split("=", 1)[1]) for f in argv if f.startswith("--render=")), None)
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "build_assets.py")
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
code = open(SRC).read()
code = code[:code.rstrip().rfind("main()")]            # everything but the full build
BA = {"__file__": SRC, "__name__": "build_assets_lohri"}
exec(compile(code, SRC, "exec"), BA)
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)
mat = BA["make_material"](BA["build_palette_image"]())
H = BA["_load_helper"]("v3_lohri", dict(BA))
BUDGET = 1700
SPOT = (8.7, 0.0, 9.8)           # Godot, = festival_deco.gd LOHRI_SPOT
SCALE = 0.85

parts = [H.build_lohri_parts().finish(mat)] + [f.finish(mat) for f in H.build_flames()]
os.makedirs(OUTDIR, exist_ok=True)
bpy.ops.object.select_all(action="DESELECT")
for o in parts:
    o.select_set(True)
path = os.path.join(OUTDIR, "deco_lohri.glb")
bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=True,
                          export_texcoords=True, export_normals=True, export_materials="EXPORT", export_image_format="AUTO",
                          export_draco_mesh_compression_enable=False, export_animations=False, export_cameras=False,
                          export_lights=False)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in parts)
vs = [v.co for o in parts for v in o.data.vertices]
print("[asset] deco_lohri %d tris, %d KB, %.2f x %.2f x %.2f m, parts %s%s" % (
    tris, os.path.getsize(path) // 1024, max(v.x for v in vs) - min(v.x for v in vs), max(v.y for v in vs) - min(v.y for v in vs),
    max(v.z for v in vs), [o.name for o in parts], "" if tris <= BUDGET else "  OVER BUDGET"))

if RENDER:
    os.makedirs(RENDER, exist_ok=True)
    B = BA["B"]
    R = BA["_load_helper"]("v3_render", dict(BA))

    def imp(name, at=None, yaw=0.0):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "assets", "models", name + ".glb"))
        new = [o for o in bpy.data.objects if o not in before]
        if at is not None:
            e = bpy.data.objects.new(name + "_at", None)
            bpy.context.scene.collection.objects.link(e)
            for o in new:
                if o.parent is None:
                    o.parent = e
            e.location = Vector(B(*at))
            e.rotation_euler = Euler((0, 0, yaw))
        return new

    # the flames glow in the pictures as they do in the game (unshaded there)
    glow = []
    for o, c in zip(parts[1:], ((1.0, 0.36, 0.05), (1.0, 0.62, 0.08), (1.0, 0.9, 0.3))):
        m = bpy.data.materials.new("glow_" + o.name)
        BA["ensure_nodes"](m) if "ensure_nodes" in BA else None
        nt = m.node_tree
        for n in list(nt.nodes):
            nt.nodes.remove(n)
        em = nt.nodes.new("ShaderNodeEmission")
        em.inputs[0].default_value = (*c, 1.0)
        em.inputs[1].default_value = 1.0
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        nt.links.new(em.outputs[0], out.inputs[0])
        o.data.materials.clear()
        o.data.materials.append(m)
    ground = bpy.data.meshes.new("g")
    ground.from_pydata([(-6, -6, 0), (6, -6, 0), (6, 6, 0), (-6, 6, 0)], [], [(0, 1, 2, 3)])
    gm = bpy.data.materials.new("gm"); gm.diffuse_color = (0.9, 0.75, 0.5, 1)
    BA["ensure_nodes"](gm) if "ensure_nodes" in BA else None
    gm.node_tree.nodes["Principled BSDF"].inputs[0].default_value = (0.75, 0.55, 0.3, 1) if "Principled BSDF" in gm.node_tree.nodes else (1, 1, 1, 1)
    go = bpy.data.objects.new("g", ground); ground.materials.append(gm)
    bpy.context.scene.collection.objects.link(go)
    cam = R._ortho_cam("c1", (0.0, 0.5, 0.0), 3.0)
    R._render(cam, os.path.join(RENDER, "lohri_close.png"), 900, 900)
    R._render_night(cam, os.path.join(RENDER, "lohri_night.png"), 900, 900)
    bpy.data.objects.remove(go, do_unlink=True)
    for o in parts:
        o.location = Vector(B(*SPOT))
        o.scale = (SCALE,) * 3
    world = imp("dhaba_v3") + imp("street_v3")
    fam = imp("trav_family_f", (9.7, 0, 10.55), math.radians(-150)) + imp("trav_sardar", (7.7, 0, 10.6), math.radians(160))
    cam = R._ortho_cam("c2", (7.6, 0.4, 8.6), 9.0)
    R._render(cam, os.path.join(RENDER, "lohri_place.png"), 900, 900)
    R._render_night(cam, os.path.join(RENDER, "lohri_place_night.png"), 900, 900)
    for o in fam + parts:
        o.hide_render = True
    # the card: Pinky behind the old chai counter, lower and closer than the game camera
    p = imp("pinky", (0.78, 0, 1.3), math.radians(70))
    imp("chai_counter_v3", (1.6, 0, 1.75), math.radians(90))
    rot = Euler((math.radians(62), 0.0, math.radians(52)))
    cam = R._ortho_cam("c3", (1.05, 0.82, 1.7), 3.1, rot=rot)
    R._render(cam, os.path.join(RENDER, "branch_card.png"), 720, 400)
    print("[render] done")
