# Web runtime: layout and contracts

A small Godot 4.7-like runtime in plain ES modules (no build step, no npm),
on three.js 0.187 (`web/lib`, import map name `three`, addons at
`three/addons/...`). Game code is ported per `PORTING.md`. Everything must work
from a static web host (plain files, no server code).

## Files

| File | Owner | Holds |
| --- | --- | --- |
| `gd/math.js` | core (done) | Vector2/3(i), Rect2, AABB, scalar helpers (lerpf, clampf, ease, wrapf ...) |
| `gd/color.js` | core (done) | Color |
| `gd/object.js` | core (done) | GObject (call/get/set/set_indexed/meta/cb), Signal, callables, call_deferred, print, is_instance_valid, RefCounted, Resource |
| `gd/tween.js` | core (done) | Tween + tweeners (checked against Godot, tests/core_test.js) |
| `gd/node.js` | core (done) | Node, SceneTree (frame loop, timers, tweens, deferred, delete queue), SceneTreeTimer, Timer |
| `gd/builtins.js` | core (done) | Array/String additions, dict helpers, fmt, str, range, typeof_, hash, RandomNumberGenerator (PCG32, Godot-exact), JSON_ |
| `gd/texture.js` | core (done) | Texture2D interface (`_source()` for 2D, `_three()` for 3D, `_version`), CanvasTexture2D, make_canvas |
| `gd/viewport.js` | 2D layer | Viewport (root): visible rect, canvas scale, input handled flag, `_camera3d` |
| `gd/text.js` | 2D layer | Font, FontFile, FontVariation, SystemFont, TextLine, TextParagraph, TextServer consts |
| `gd/canvas.js` | 2D layer | CanvasItem, Node2D, Sprite2D, Line2D, CanvasLayer, Control and every control type, StyleBox*, theme overrides, the Canvas2D renderer |
| `gd/input.js` | 2D layer | InputEvent classes, browser event translation, dispatch (`_input` -> GUI -> `_unhandled_input`) |
| `gd/node3d.js` (+ `mesh.js`, `material.js`, `label3d.js`, `picking.js`) | 3D layer | Node3D over THREE.Object3D, MeshInstance3D, meshes, materials + the ported shaders, lights, Camera3D, WorldEnvironment, Label3D, Sprite3D, Area3D picking, Curve3D, SubViewport rendering, the glTF model loader |
| `gd/platform.js` | platform layer | OS, Time, Engine, DisplayServer, Input (singleton state), ProjectSettings, RenderingServer, Performance, ClassDB, ThemeDB, Geometry2D |
| `gd/resources.js` | platform layer | load / preload / ResourceLoader (registry by `res://` path, preloaded at boot), FileAccess (`user://` -> localStorage), DirAccess, ConfigFile, Image, ImageTexture, TranslationServer + `.po` loader, `tr()` wiring |
| `gd/audio.js` | platform layer | AudioServer (buses, dB, mute, effects), AudioStreamPlayer, AudioStream* (WebAudio) |
| `gd/engine.js` | core | boot: canvases, THREE.WebGLRenderer, resize, the requestAnimationFrame loop |
| `gd/index.js` | core | the barrel game code imports from |
| `tools/web/*.py` | assets | asset packing (models, palette, audio, fonts, data) into `web/assets/` + `manifest.json` |

A layer may add small helpers to another layer's class only through that
layer's owner. Shared interfaces:

- **Textures:** any texture-like object answers `_source()` (Canvas2D image or
  null), `_three()` (THREE.Texture or null) and `get_size()`.
- **Fonts:** `font.get_string_size(text, align, width, size)` -> Vector2 (canvas
  units), `font.get_height(size)`, `font.get_ascent(size)`, `font._css(size)` ->
  CSS font string for Canvas2D (`800 64px "Baloo 2", ...`). Label3D draws its
  text with these into a canvas texture.
- **3D in the UI:** a SubViewport renders its own scene with the shared
  WebGLRenderer into a render target; its `get_texture()` is a ViewportTexture
  whose `_source()` is a canvas copy (readback) the 2D layer can draw.
- **Camera:** `Camera3D.make_current()` sets `viewport._camera3d`;
  `unproject_position`, `project_ray_origin/normal` work in canvas units.

## A frame

`engine.js`, on each `requestAnimationFrame`:

1. Reads the window size (CSS px x devicePixelRatio, capped at 2) and calls
   `root._set_window_size(w, h)` if it changed; resizes the WebGL and 2D canvases.
2. Delivers queued browser input events through `input.js` (Godot order:
   `_input` on all nodes from the last to the first in tree order, then GUI
   controls top-most first, then `_unhandled_input`).
3. `tree.iteration(dt)` (physics ticks at 30 Hz, `_process`, timers, tweens,
   deferred calls, frees).
4. Renders SubViewports that need it, then the 3D world with the current
   camera, then the 2D canvas (CanvasLayers by layer, the default canvas at 0,
   items in tree order, `z_index` respected, modulate inherited).

Two stacked canvases: `#gl` (WebGL, 3D) under `#ui` (Canvas2D, all 2D). The UI
canvas takes the pointer events.

## Fidelity rules

- Same names as Godot for every class, method, property, signal and constant
  the game uses (the inventory in the session scratchpad lists them: section 1
  for classes, 2 for inherited API, 5 for built-in types).
- Value properties (`position`, `rotation`, `scale`, `size`, `modulate`,
  `global_position`, `basis`, colours ...) return copies and take copies.
- Light: Godot's energy maps to three.js intensity x pi (Godot folds pi into
  light energy), linear tonemapping, sRGB output; palette textures are sRGB.
- Rotation order YXZ (Godot's default), right-handed Y-up as in three.js;
  Godot's `look_at` points -Z at the target for every node.
- Never block on a missing asset: log once and fall back (as `Models.make` does
  with its pink box).

## Tests

- `tests/core_test.js` (JavaScriptCore, no browser): core vs Godot's own values
  (`tests/ref/core_ref.gd` -> `core_ref.json`). Run:
  `/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m web/tests/core_test.js -- web/tests/ref/core_ref.json`
- Browser pages under `tests/` exercise the 2D and 3D layers; serve `web/` with
  `python3 -m http.server` from `web/`.
