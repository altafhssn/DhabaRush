"""Year one, Stage 5 (23 Dec 2026): the Lohri bonfire (owner: "two small new pieces").

deco_lohri: a winter evening's bonfire on the footpath in front of the yard wall (Godot
LOHRI_SPOT, scripts/v3/world/festival_deco.gd). Multi-part, so the fire can flicker:

  body      a ring of stones on ash, split logs leaning into a cone, a bundle of sugarcane, a steel
            thali of peanuts and rewri (sesame sweets) on a low stool, two spare logs
  flame_1   the big outer flame (saffron)      origin on the ground at the fire's centre
  flame_2   the middle flame (marigold)
  flame_3   the bright heart (yellow)

Origin on the ground at the fire's centre; about 1.7 x 1.2 m, 1.45 m tall; the thali faces Godot
+Z (Blender -Y), toward the camera. Loaded by lohri_build.py (palette constants and Asset injected).
"""
import math


def _flame(name, tongues, col):
    """Flame tongues: tapered six-sided leaves (a wide low belly, a sharp tip), leaning a little."""
    a = Asset(name)
    for (x, y, r, h, lx, ly) in tongues:
        zb = 0.12
        a.tube((x, y, zb), (x + lx * 0.35, y + ly * 0.35, zb + h * 0.38), r * 0.72, col, r1=r, seg=6, caps=False)
        a.tube((x + lx * 0.35, y + ly * 0.35, zb + h * 0.38), (x + lx, y + ly, zb + h), r, col, r1=0.012, seg=6, caps=False)
    return a


def build_lohri_parts():
    a = Asset("body")
    # ash bed and the ring of stones
    a.cyl(0.5, 0.03, (0, 0, 0.0), DARK_STEEL, seg=12)
    a.cyl(0.34, 0.02, (0, 0, 0.03), RUST, seg=10)
    for k in range(9):
        t = 2 * math.pi * k / 9 + 0.1
        s = 0.105 + 0.022 * ((k * 7) % 3)
        a.rbox((s * 1.7, s * 1.25, s * 1.15), (0.54 * math.cos(t), 0.54 * math.sin(t), s * 0.5),
               (CONCRETE, DUST_DARK, STEEL)[k % 3], rot=(0, 0, t + math.pi / 2 + 0.3 * (k % 2)), bevel=0.03)
    # split logs leaning together, pale cut ends out
    for k in range(7):
        t = 2 * math.pi * k / 7 + 0.35
        bx, by = 0.40 * math.cos(t), 0.40 * math.sin(t)
        tx, ty = -0.05 * math.cos(t + 0.5), -0.05 * math.sin(t + 0.5)
        h = 0.62 + 0.07 * (k % 3)
        a.tube((bx, by, 0.05), (tx, ty, h), 0.075, (TRUNK, WOOD)[k % 2], r1=0.05, seg=6)
        a.ball(0.055, (tx, ty, h), ROTI, seg=6, rings=3)
    # spare logs on the left
    for k, (y, z) in enumerate(((-0.18, 0.075), (0.0, 0.075), (-0.09, 0.2))):
        a.tube((-1.02, y, z), (-0.68, y + 0.05, z), 0.07, (WOOD, TRUNK, WOOD)[k], seg=6)
        a.tube((-0.68, y + 0.05, z), (-0.672, y + 0.052, z), 0.056, ROTI, seg=6)
        a.tube((-1.028, y - 0.001, z), (-1.02, y, z), 0.056, ROTI, seg=6)
    # sugarcane standing behind: jointed canes with leaves
    for k in range(4):
        x0, y0 = 0.5 + 0.075 * k, 0.45 + 0.05 * (k % 2)
        x1, y1 = x0 + 0.10 - 0.05 * k, y0 + 0.05
        H = 1.22 + 0.1 * (k % 3)
        n = 4
        for j in range(n):
            u0, u1 = j / n, (j + 1) / n - 0.012
            a.tube((x0 + (x1 - x0) * u0, y0 + (y1 - y0) * u0, H * u0), (x0 + (x1 - x0) * u1, y0 + (y1 - y0) * u1, H * u1),
                   0.034, (GRASS, NEEM_LT)[j % 2], seg=6, caps=(j == n - 1))
        for s in (-1, 1):
            a.tube((x1, y1, H - 0.02), (x1 + s * 0.2, y1 - 0.03, H + 0.06), 0.03, NEEM, r1=0.006, seg=4, caps=False)
    a.cyl(0.155, 0.05, (0.62, 0.49, 0.55), RED, seg=8)
    # a low stool with the thali: peanuts, rewri and popcorn
    a.block((0.42, 0.34, 0.05), (0.72, -0.34, 0.2), WOOD)
    for sx in (-1, 1):
        for sy in (-1, 1):
            a.block((0.05, 0.05, 0.2), (0.72 + sx * 0.16, -0.34 + sy * 0.12, 0.0), TRUNK)
    a.cyl(0.165, 0.03, (0.72, -0.34, 0.25), STEEL, seg=12, r2=0.18)
    for (dx, dy, c) in ((-0.06, 0.03, ROTI), (0.06, 0.04, WHITE), (0.0, -0.07, GOLD_DARK)):
        a.ball(0.062, (0.72 + dx, -0.34 + dy, 0.29), c, seg=7, rings=4, scale=(1, 1, 0.62))
    return a


FLAMES = (
    ("flame_1", ((0.0, 0.0, 0.27, 1.25, 0.05, 0.0), (-0.2, -0.08, 0.16, 0.8, -0.08, -0.03), (0.2, -0.05, 0.16, 0.86, 0.09, 0.0),
                 (0.02, 0.2, 0.15, 0.82, 0.0, 0.07)), "SAFFRON"),
    ("flame_2", ((0.02, -0.12, 0.19, 0.92, -0.02, -0.02), (-0.13, -0.2, 0.11, 0.55, -0.05, -0.04), (0.15, -0.19, 0.11, 0.6, 0.06, -0.03)), "MARIGOLD"),
    ("flame_3", ((0.03, -0.23, 0.12, 0.6, 0.0, -0.03),), "PAINT_YELLOW"),
)


def build_flames():
    return [_flame(n, t, globals()[c]) for (n, t, c) in FLAMES]
