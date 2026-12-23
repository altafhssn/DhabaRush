"""Year one, Stage 4 (22 Dec 2026): the highway hotel's rooms (owner: "simple 3D rooms").

Four rooms stand side by side on the rear terrace behind the rooftop signboard (Godot
x 1.0-9.0, z -1.9 to -3.3, terrace top y 2.82; content-10h X6.1), one model per look:

  hotel_room_1  a charpai on the open roof: a durrie, the cot with a folded blanket and a
                pillow, a clay water pot and a small steel trunk
  hotel_room_2  a cot under a tin roof on four bamboo posts, a side curtain and a bulb
  hotel_room_3  a small whitewashed room: concrete roof slab, a teal door, a barred window
                with a desert cooler, a room-number plate and a lamp over the door

Each is 2.0 m (Godot X) x 1.4 m (Godot Z) with its origin on the floor at the centre and
its front (door, open side) facing Godot +Z (Blender -Y), toward the camera. Loaded by
build_assets.py's _load_helper (palette constants, Asset, B injected), or alone by
tools/blender/hotel_build.py.
"""
W, D = 2.0, 1.4            # room footprint (Blender X, Blender Y)


def _charpai(a, cx=0.0, cy=0.05):
    """The Stage 0 charpai, slightly smaller (1.5 x 0.8, seat 0.40), with bedding."""
    L, Wc, H = 1.5, 0.8, 0.40
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = cx + sx * (L / 2 - 0.05), cy + sy * (Wc / 2 - 0.05)
            a.tube((x, y, 0.0), (x, y, H - 0.04), 0.045, TRUNK, r1=0.04, seg=6, caps=False)
            a.tube((x, y, 0.1), (x, y, 0.16), 0.052, RED, seg=6, caps=False)
            a.ball(0.05, (x, y, H - 0.02), WOOD, seg=6, rings=3)
    for sy in (-1, 1):
        a.box((L, 0.07, 0.07), (cx, cy + sy * (Wc / 2 - 0.05), H - 0.06), WOOD)
    for sx in (-1, 1):
        a.box((0.07, Wc - 0.06, 0.07), (cx + sx * (L / 2 - 0.05), cy, H - 0.06), WOOD)
    a.rbox((L - 0.16, Wc - 0.17, 0.03), (cx, cy, H - 0.05), ROPE, bevel=0.01)
    for k in range(7):
        x = cx - (L - 0.3) / 2 + k * (L - 0.3) / 6
        a.decal((x, cy, H - 0.033), 0.03, Wc - 0.2, "+z", ROTI)
    # bedding: a folded maroon blanket at the foot, a white pillow at the head
    a.rbox((0.42, Wc - 0.24, 0.09), (cx + 0.42, cy, H - 0.01), MAROON, bevel=0.03)
    a.decal((cx + 0.42, cy - (Wc - 0.24) / 2 - 0.002, H + 0.03), 0.42, 0.025, "-y", PAINT_YELLOW)
    a.rbox((0.28, 0.42, 0.08), (cx - 0.56, cy, H), WHITE, bevel=0.035)
    return a


def _durrie(a):
    """A striped cotton durrie under the cot (flat, lifted 1 cm)."""
    a.box((1.8, 1.15, 0.012), (0, 0.0, 0.006), NAVY)
    for k in range(5):
        y = -0.46 + k * 0.23
        a.decal((0, y, 0.0135), 1.72, 0.05, "+z", (MARIGOLD, WHITE, RED, WHITE, MARIGOLD)[k])


def build_room_1(mat):
    """Look 1: a charpai on the open roof."""
    a = Asset("hotel_room_1")
    _durrie(a)
    _charpai(a)
    # clay matka on a ring stand at the head end, a steel trunk at the back
    a.cyl(0.11, 0.05, (-0.86, -0.38, 0.0), CLAY, seg=8)
    a.ball(0.15, (-0.86, -0.38, 0.2), CLAY, seg=8, rings=5)
    a.cyl(0.06, 0.06, (-0.86, -0.38, 0.33), CLAY, seg=8, r2=0.075)
    a.rbox((0.5, 0.3, 0.26), (0.55, -0.5, 0.13), STEEL, bevel=0.02)
    a.decal((0.55, -0.651, 0.16), 0.46, 0.04, "-y", DARK_STEEL)
    a.box((0.06, 0.02, 0.08), (0.55, -0.656, 0.21), GOLD)
    return a.finish(mat)


def _posts_roof(a, h_front=1.85, h_back=1.65):
    """Four bamboo posts and a sloping corrugated tin roof (falls toward the back)."""
    for x in (-W / 2 + 0.08, W / 2 - 0.08):
        a.tube((x, -D / 2 + 0.08, 0.0), (x, -D / 2 + 0.08, h_front), 0.045, BAMBOO, seg=6, caps=False)
        a.tube((x, D / 2 - 0.08, 0.0), (x, D / 2 - 0.08, h_back), 0.045, BAMBOO, seg=6, caps=False)
        for z in (0.5, 1.2):
            a.tube((x, -D / 2 + 0.08, z), (x, -D / 2 + 0.08, z + 0.03), 0.05, TRUNK, seg=6, caps=False)
    # roof sheet: a tilted slab with ribs on top, an overhang all round
    import math
    tilt = math.atan2(h_front - h_back, D - 0.16)
    zc = (h_front + h_back) / 2 + 0.04
    a.rbox((W + 0.24, D + 0.3, 0.04), (0, 0, zc), TIN, rot=(-tilt, 0, 0), bevel=0.01)
    for k in range(7):
        x = -W / 2 - 0.06 + k * (W + 0.12) / 6
        a.box((0.035, D + 0.28, 0.03), (x, 0, zc + 0.035), TIN_BLUE, rot=(-tilt, 0, 0))
    a.decal((0, -(D + 0.3) / 2 - 0.004, h_front + 0.06), W + 0.2, 0.05, "-y", RUST)


def build_room_2(mat):
    """Look 2: a cot under a tin roof on posts."""
    a = Asset("hotel_room_2")
    _durrie(a)
    _charpai(a)
    _posts_roof(a)
    # a saffron curtain hung on the left side, a bulb under the roof
    a.box((0.03, D - 0.25, 1.2), (-W / 2 + 0.1, 0.02, 0.85), SAFFRON)
    for k in range(4):
        a.decal((-W / 2 + 0.081, -0.4 + k * 0.27, 0.85), 0.04, 1.15, "-x", MARIGOLD_DARK)
    a.rod((0.0, 0.0, 1.78), (0.0, 0.0, 1.55), 0.01, DARK_STEEL)
    a.ico(0.06, (0.0, 0.0, 1.5), BULB, subdiv=1)
    a.cyl(0.11, 0.05, (-0.86, -0.38, 0.0), CLAY, seg=8)
    a.ball(0.15, (-0.86, -0.38, 0.2), CLAY, seg=8, rings=5)
    return a.finish(mat)


def build_room_3(mat):
    """Look 3: a small whitewashed room with a door, a window and a desert cooler."""
    a = Asset("hotel_room_3")
    H = 1.9
    # walls (one closed box, no bottom), a brick-red dado, the roof slab with an overhang
    a.block((W - 0.06, D - 0.06, H), (0, 0, 0.0), WHITEWASH)
    a.decal((0, -(D - 0.06) / 2 - 0.003, 0.16), W - 0.06, 0.32, "-y", BRICK_RED)
    for sx in (-1, 1):
        a.decal((sx * ((W - 0.06) / 2 + 0.003), 0, 0.16), D - 0.06, 0.32, "+x" if sx > 0 else "-x", BRICK_RED)
    a.rbox((W + 0.16, D + 0.16, 0.1), (0, 0, H + 0.05), CONCRETE, bevel=0.02)
    a.decal((0, -(D + 0.16) / 2 - 0.003, H + 0.05), W + 0.14, 0.03, "-y", MARIGOLD)
    # door (left of centre): teal leaf, frame, handle, a number plate above
    fy = -(D - 0.06) / 2 - 0.004
    a.decal((-0.42, fy - 0.002, 0.72), 0.62, 1.44, "-y", WOOD)
    a.decal((-0.42, fy - 0.004, 0.72), 0.54, 1.38, "-y", TRUCK_TEAL)
    a.decal((-0.42, fy - 0.006, 0.95), 0.4, 0.42, "-y", TEAL)
    a.decal((-0.42, fy - 0.006, 0.42), 0.4, 0.42, "-y", TEAL)
    a.ball(0.03, (-0.24, fy - 0.02, 0.72), GOLD, seg=6, rings=3)
    a.decal((-0.42, fy - 0.006, 1.6), 0.22, 0.13, "-y", NAVY)
    a.decal((-0.42, fy - 0.008, 1.6), 0.16, 0.07, "-y", WHITE)
    # lamp bracket over the door
    a.rod((-0.42, fy, 1.76), (-0.42, fy - 0.16, 1.76), 0.015, DARK_STEEL)
    a.ico(0.05, (-0.42, fy - 0.18, 1.72), BULB, subdiv=1)
    # window (right): frame, glass, bars, a pink curtain inside
    a.decal((0.48, fy - 0.002, 1.05), 0.62, 0.56, "-y", WOOD)
    a.decal((0.48, fy - 0.004, 1.05), 0.54, 0.48, "-y", GLASS)
    a.decal((0.48, fy - 0.005, 1.17), 0.54, 0.22, "-y", NEON_PINK)
    for k in range(4):
        a.decal((0.27 + k * 0.14, fy - 0.007, 1.05), 0.02, 0.48, "-y", DARK_STEEL)
    # desert cooler under the window: cream box, wood-wool grille, a steel top
    a.rbox((0.56, 0.36, 0.5), (0.48, fy - 0.2, 0.25), CREAM, bevel=0.02)
    a.decal((0.48, fy - 0.381, 0.27), 0.44, 0.34, "-y", KHAKI)
    for k in range(5):
        a.decal((0.48, fy - 0.383, 0.14 + k * 0.065), 0.42, 0.012, "-y", DUST_DARK)
    a.box((0.58, 0.38, 0.03), (0.48, fy - 0.2, 0.51), STEEL)
    # a marigold toran over the door and a small step
    for k in range(7):
        a.ball(0.03, (-0.7 + k * 0.093, fy - 0.03, 1.5 - (0.03 if k % 2 else 0.0)), (MARIGOLD, PAINT_YELLOW)[k % 2], seg=6, rings=3)
    a.block((0.7, 0.2, 0.06), (-0.42, fy - 0.1, 0.0), CONCRETE)
    return a.finish(mat)


def build_hotel_rooms(mat):
    """The three looks (single meshes)."""
    return [build_room_1(mat), build_room_2(mat), build_room_3(mat)]


# Godot positions of the four rooms (floor centres) on the rear terrace.
ROOM_Y = 2.82
ROOM_XS = (2.0, 4.0, 6.0, 8.0)
ROOM_Z = -2.6
