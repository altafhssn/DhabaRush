# Builds ONLY the highway hotel's room models (tools/blender/v3_hotel.py) without the full
# asset build, which would re-export every model. Year one, Stage 4 (22 Dec 2026).
#
#   Blender -b --factory-startup -P tools/blender/hotel_build.py -- OUTDIR [--render=DIR]
#     OUTDIR         where hotel_room_1..3.glb go (a scratch folder, then copy to assets/models/)
#     --render=DIR   review renders: the rooms on the real dhaba (dhaba_v3 + family_hall + street_v3
#                    from assets/models) from the game camera, one per look, and a close-up sheet
import os, sys, math, bpy
from mathutils import Vector, Euler

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
flags = [a for a in argv if a.startswith("--")]
plain = [a for a in argv if not a.startswith("--")]
if not plain:
    raise SystemExit("usage: hotel_build.py -- OUTDIR [--render=DIR]")
OUTDIR = os.path.abspath(plain[0])
RENDER = next((os.path.abspath(f.split("=", 1)[1]) for f in flags if f.startswith("--render=")), None)

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "build_assets.py")
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
code = open(SRC).read()
code = code[:code.rstrip().rfind("main()")]            # everything but the full build
BA = {"__file__": SRC, "__name__": "build_assets_hotel"}
exec(compile(code, SRC, "exec"), BA)
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)
mat = BA["make_material"](BA["build_palette_image"]())
H = BA["_load_helper"]("v3_hotel", dict(BA))
BUDGET = 1600

rooms = H.build_hotel_rooms(mat)
os.makedirs(OUTDIR, exist_ok=True)
for o in rooms:
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    path = BA["export"](o, OUTDIR)
    xs = [v.co.x for v in o.data.vertices]; ys = [v.co.y for v in o.data.vertices]; zs = [v.co.z for v in o.data.vertices]
    print("[asset] %-13s %5d tris  %3d KB  size %.2f x %.2f x %.2f m%s" % (
        o.name, tris, os.path.getsize(path) // 1024, max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs),
        "" if tris <= BUDGET else "  OVER BUDGET (%d)" % BUDGET))

if RENDER:
    os.makedirs(RENDER, exist_ok=True)
    B = BA["B"]
    def imp(name):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "assets", "models", name + ".glb"))
        return [o for o in bpy.data.objects if o not in before]
    world = imp("dhaba_v3") + imp("family_hall") + imp("street_v3")
    # the rooms at their four places, one look per render (plus a mixed one)
    placed = []
    def place(looks):
        for o in placed:
            bpy.data.objects.remove(o, do_unlink=True)
        placed.clear()
        for k, lk in enumerate(looks):
            src = rooms[lk - 1]
            c = src.copy()
            c.data = src.data
            bpy.context.collection.objects.link(c)
            c.location = Vector(B(H.ROOM_XS[k], H.ROOM_Y, H.ROOM_Z))
            c.hide_render = False
            placed.append(c)
    for o in rooms:
        o.hide_render = True
    R = BA["_load_helper"]("v3_render", dict(BA))
    for name, looks in (("hotel_look1", (1, 1, 1, 1)), ("hotel_look2", (2, 2, 2, 2)), ("hotel_look3", (3, 3, 3, 3)),
                        ("hotel_mixed", (3, 2, 1, 1))):
        place(looks)
        cam = R._ortho_cam("cam_" + name, (5.0, 2.8, -1.5), 9.0)
        R._render(cam, os.path.join(RENDER, name + ".png"), 900, 900)
        print("[render]", name)
    # the game's home view (the whole family dhaba), mixed looks
    place((3, 2, 1, 1))
    cam = R._ortho_cam("cam_home", (6.0, 0.0, 3.0), 24.0)
    R._render(cam, os.path.join(RENDER, "hotel_home.png"), 720, 1280)
    print("[render] hotel_home")
