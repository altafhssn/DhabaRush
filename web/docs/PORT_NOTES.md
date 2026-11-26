# Port notes: runtime facts the game-file ports must respect

Collected from the runtime layer reports (23 Nov 2026). Read with PORTING.md.

## Loading and resources (platform layer: gd/resources.js)

- Game modules register themselves by path: `register_script('res://scripts/v3/world/sim.gd', Sim, 'Sim')`
  (pass `''` as the global name for a file without `class_name`). `load('res://x.gd')` then returns the
  class, and `ResourceLoader.exists()` works on it. `game/registry.js` does all the registrations.
- Everything in `web/assets/manifest.json` marked `boot` is loaded before the game starts, so `load()` is
  synchronous for it. Every model is a boot file (all six Rani poses too: `munshi_bust` builds them together
  and calls `find_child` at once). Lazy entries (`boot: false`: promo pictures, the icon, all audio) return
  an object that fills in when the file arrives; `await ResourceLoader.when_ready(path)` waits for one.
- A path missing from the manifest does not exist (`textures/story/simran_avatar.png` is missing on purpose:
  the game draws an avatar instead). Ids the game asks for with no glb (`tractor`, `prop_kadai_4`) get the
  pink fallback box, as in Godot.
- `OS.get_cmdline_args()` is `[]`; user flags come from `?args=--a,--b=1` via `OS.get_cmdline_user_args()`.
- `linear_to_db` / `db_to_linear` live in `gd/audio.js`; `load`, `preload`, `ResourceLoader` and the `ERR_*`
  codes in `gd/resources.js` (all re-exported by `gd/index.js`).

## Nodes

- Every node gets `NOTIFICATION_TRANSLATION_CHANGED` each time it enters the tree, just before `_ready`
  (unless auto-translate is disabled), and again when its `auto_translate_mode` changes, as in Godot 4.7.
  Port `_notification` handlers as they are; they already cope with this in Godot.

## Models (3D layer + asset packer)

- Packed glbs keep every node name, order and transform. Each quantised mesh is drawn by an internal child
  that is not a Godot node: game code sees the named node (`head`, `arm_l`, `tv_screen` ...) as the
  MeshInstance3D, exactly as in Godot.
