# Dhaba Rush: how the assets are made

Written 1 Dec 2026 for anyone on the team who adds or changes art, so new
work matches what is already in the game. It describes what the files in
this project show. Where something has never been tried in this project,
it says so.

Most of this page is about the 3D models. Sound, fonts and pictures are at
the end.

## 1. The one thing to know first

**No model in this game was drawn by hand.** There are no `.blend` files.
Every model is written as a Python script, and Blender runs the scripts
without opening a window and writes the finished files.

| What | Where |
|---|---|
| The scripts (the real source of the art) | `tools/blender/` |
| The finished models the game loads | `assets/models/<name>.glb` (174 files today) |
| Review pictures | `docs/art/` |
| Tool versions | Blender 5.2.2 LTS, Godot 4.7.2 |

What follows from this:

- To change a model, change its script and rebuild. Never edit a `.glb`
  directly: the next rebuild would throw the edit away.
- The models match each other because they all come from the same small
  set of building blocks and the same colour sheet, not because someone
  matched them by eye.
- A model made by hand in Blender **can** fit in, if it follows the rules
  in section 9. Nobody has done that in this project yet, so the first one
  should be checked carefully in the game.

## 2. The look

A toy diorama: chunky shapes, few and deliberate flat faces, warm strong
colours, seen from far away on a phone held upright. Detail is suggested,
not modelled.

Rules that every model here follows:

1. **Three layers, in this order.** First the one to three big shapes that
   say what the thing is. Then what breaks the outline (an awning, a
   handle, wheels). Then small accents (trim, beads, bolts). Stop when the
   next layer would not show at game distance.
2. **Exaggerate the part that identifies it** by 10 to 30 percent and
   simplify the rest. A kettle is a spout and a lid. A truck is a cab, a
   grille and big wheels.
3. **Squat and rounded.** Big boxes get a small bevel so they look moulded,
   not cut. People have big heads.
4. **Nothing thinner than about 2 cm**, and nothing smaller than about 4 cm
   if it has to be recognised. Smaller than that, use a flat patch of a
   contrasting colour instead of real shape.
5. **Brightness first.** Tops lightest, sides middle, undersides darkest.
   A good model still reads in black and white.
6. **Strong colour for things the player uses**; ground and background get
   duller versions of the same colours.
7. **Clutter in threes**: three cups, three sacks, slightly offset, one
   turned.
8. **Only model what the camera sees.** The camera never turns, so backs
   and undersides of buildings are left out.

How big things are on screen: the camera looks down at 50 degrees, turned
45 degrees, with no perspective. A person one metre tall is about 53
pixels high on a 640 pixel wide screen (measured in the 4 Nov art audit).
Judge every model at that size, not close up.

## 3. Colour: one shared colour sheet

Every normal model uses **one material and one small picture of flat
colour squares**, called the palette.

| Fact | Value |
|---|---|
| File | `assets/models/palette.png`, made by the build |
| Size | 128 x 192 pixels: 8 columns x 12 rows of 16 pixel squares |
| Colours | 96, each with a name in `build_assets.py` (`WOOD`, `STEEL`, `SAFFRON`, `MARIGOLD`, `SKIN_L`, `WALL_PINK`, `NEEM` ...) |
| How a face gets its colour | every corner of the face points at the **centre** of one square |
| Filtering | nearest (no blending between squares) |
| Material | roughness 0.9, almost no shine |

There are no painted textures, no seams and no per-model materials. That
is why two models made months apart sit together.

Rules:

- **Reuse a colour before adding one.** Wood, steel, plaster, dust, greens
  and skin already come as light, middle and dark sets. The accent colours
  (saffron, teal, red, pink) are shared across models on purpose.
- **Skin, hair and eyes** always come from the shared set: `SKIN1`, `SKIN2`,
  `SKIN_L`, `SKIN_M`, `HAIR`.
- **The sheet is full.** The 4 Nov audit found all 96 squares in use. A new
  colour means adding a row, which moves where every square sits. All
  models then have to be rebuilt, the Rajasthan colour sheet
  (`palette_nh48.png`, made by `tools/blender/make_palette_variant.py`)
  has to be made again, and any hand-made model has to be re-mapped. Ask
  before adding a colour.
- A new colour goes at the **end** of the list, with a note of the date
  and the reason, like the existing rows.

The second highway (NH 48, Rajasthan) is the same world with a recoloured
sheet: wall paints become sandstone, greens become khaki, dust becomes
sand. People, food and vehicles keep their colours.

## 4. Size, direction and where the model's zero point is

Units are metres. One unit in Blender is one metre in the game.

| Thing | Rule |
|---|---|
| Up | Blender Z is up; the export turns it into the game's Y |
| Front of people and props | faces Blender -Y (toward the camera side in the game) |
| Front of vehicles | faces Blender +X |
| Zero point of people | on the ground between the feet |
| Zero point of props and vehicles | on the ground at the centre of the footprint |
| Zero point of dishes | bottom centre |
| World pieces (`dhaba_v3`, `street_v3`, `growth_shack`) | zero point is the world's zero; the shapes are built at their real places |
| A person | about 1.0 m tall (0.94 to 1.12) |
| Kitchen counter top | 0.72 m; the ledge where dishes wait is at 0.80 m |
| Chai cart counter top | 0.92 m |
| Staff stand | about 0.9 m behind a counter's zero point |
| Customer stands | 1.0 to 1.1 m in front of it |

The scripts work in game positions and convert with `B(x, y, z)`, which
turns a game position into a Blender one as `(x, -z, y)`.

## 5. The building blocks

A model is built by adding simple shapes to an `Asset`, each painted with
one palette colour.

| Block | What it is |
|---|---|
| `box`, `block` | plain box; `block` stands on its base and drops the hidden bottom |
| `rbox` | box with bevelled edges (the main "toy" shape) |
| `cyl`, `tube`, `rod`, `beam` | cylinders, tapered tubes, thin round and square bars |
| `ball`, `ell`, `ico` | sphere, stretched sphere, faceted bead |
| `wheel` | a vehicle wheel |
| `face`, `decal`, `disc` | flat shapes; a decal sits 1 to 2 mm off a surface |
| `limb` | a chain of tapered tubes with a ball at each joint |
| `text_geo` | English letters turned into flat shapes (big signs only) |
| `place` | reuse a small builder at another spot, turned or scaled |

Round things keep to the same number of sides so models match:

| Shape | Sides |
|---|---|
| Small round things | 6 to 8 |
| Important cylinders | 10 to 14 |
| A character's head | 12 around, 8 up |
| Beads and fruit | faceted bead, lowest or second lowest detail |
| Wires and ropes | 3 sides, no end caps |
| A light bulb | a 12 triangle bead |

Round or organic things that are seen up close (the neem tree, kettles,
clay pots, Rani) are "lofted": a smooth skin stretched over a row of
cross-sections, using `_bridge`, `_catmull`, `_tube_path` and `_ribbon`
in `v3_chars.py`. Carpentry stays bevelled boxes.

Hindi text is never modelled. The model has a blank board and the game
writes the text on it.

## 6. Flat or smooth shading

| Model type | Shading |
|---|---|
| Buildings, crates, signs, the older vehicles | flat (every face shows) |
| People | smooth, but any edge sharper than 40 degrees stays crisp |
| Most newer props and stations | the same, 40 degrees |
| Light strings and wires | 30 degrees |
| The Munshi-ji busts | 50 degrees |

Never leave a boxy model fully smooth (it goes blotchy), and never
flat-shade a head (it looks like a cut gem).

Things that glow (bulbs) use a material that ignores light and takes its
colour from the model's own stored colours.

## 7. People

All walking people come from **one builder**, `chibi()` in
`tools/blender/v3_chars.py`. A new person is that builder plus a list of
colours (`Look`) plus a few extra shapes. Do not build a person from
scratch.

**Proportions** (for a person of height 1):

| Part | Shape and size |
|---|---|
| Head | a stretched sphere 0.38 wide, centre at height 0.83; about 36% of the height bare, 42 to 47% with a turban |
| Eyes | two dark ovals; no mouth |
| Nose, ears | small skin-coloured ovals |
| Neck | short tube, hardly seen |
| Body | a bevelled box about 0.36 wide, 0.25 deep, 0.34 tall, on a hip band |
| Arms | two tapered tubes with a ball at shoulder, elbow and hand; slightly spread |
| Legs | a bevelled box each, 0.25 tall, with a rounded block for the shoe |
| Hair | a cap over the skull; styles `short`, `side`, `long`, or none under headwear |

**Parts and turning points.** A person is six separate pieces so the game
can swing them. The names must be exactly these, and each piece turns
about the point given (game directions, `s` = the person's height scale):

| Piece | Turns about |
|---|---|
| `body` | the hips: (0, 0.30 s, 0) |
| `head` | the neck: (0, 0.64 s, 0) |
| `arm_l` | the left shoulder: (+0.20 s, 0.585 s, 0) |
| `arm_r` | the right shoulder: (-0.20 s, 0.585 s, 0) |
| `leg_l` | the left hip: (+0.085 s, 0.30 s, 0) |
| `leg_r` | the right hip: (-0.085 s, 0.30 s, 0) |

Something carried that must hide or move by itself is its own piece (the
elder's and the father's `stick`, attached to `arm_l`).

**How to tell people apart.** At game size a person reads by blocks of
clothing colour plus **one** headwear or prop: a saffron turban, a red
helmet, a yellow backpack, a steel tray. Before adding someone, check the
cast table in `docs/art-audit/characters/findings.md` so the new person
does not look like an existing one. That audit found pairs that were too
alike (two people in sky blue at the lassi counter, for example).

**Budget:** 1,800 triangles per person. The existing ones are 1,380 to
1,800.

There is no skeleton and no saved animation in any file. All movement is
done by the game turning these pieces.

### Rani is the exception

Rani, the narrator, is shown large and alone, so she is built differently
(`tools/blender/v3_rani.py`):

- a sculpted head, real eyes, shaped hands;
- her own 512 pixel texture, not just the shared sheet;
- soft shading baked into the model itself;
- about 23,700 triangles per pose, six poses, each its own file with the
  pose built in (`rani_<pose>.glb`, pieces `body`, `head`, `arm_l`, `arm_r`).

Her look follows the owner's reference sheet,
`docs/art/narrator/narrator_sheet.webp`. The choices and numbers are in
`docs/art/narrator/README.md`. Do not use her as the pattern for anyone
else in the game.

## 8. Triangle budgets

Every model has a limit, listed in `build_assets.py` (`V3_BUDGETS`). The
build prints `OVER BUDGET` for any model that passes its limit.

| Type | Limit |
|---|---|
| A person | 1,800 |
| The story father / Simran | 2,600 / 2,000 |
| A Munshi-ji bust | 3,000 |
| Rani, per pose | 24,500 |
| A dish on a plate | 400 to 600 |
| A small unlock prop | 250 |
| A cooking station or the cash desk | 3,000 to 4,000 |
| A table or charpai | 900 to 1,200 |
| A vehicle | 2,600 (older rule), 1,800 to 2,000 for the newer ones |
| The dhaba building | 24,000 |
| The street and surroundings | 38,000 |
| The chai cart / the tin shack | 2,800 / 4,200 |

A new model needs its own line there.

## 9. If you model by hand in Blender

This has not been done in this project, so treat the first one as a test.
To fit in, a hand-made model must:

1. Use `assets/models/palette.png` as its only texture, on one material,
   with nearest filtering, roughness 0.9.
2. Have every face's corners placed on the centre of one colour square.
   No painting, no gradients, no second texture.
3. Follow the size, direction and zero point rules in section 4.
4. Use the same number of sides and the same shading as section 5 and 6.
5. Stay inside the budget for its type.
6. For a person: the six pieces with the exact names and turning points in
   section 7, each piece's own zero point sitting on its turning point.
7. Have no skeleton, no animation, no cameras, no lights, and no leftover
   scale or rotation on any piece.

Export as a `.glb` with these settings (they are the ones the scripts use):

| Setting | Value |
|---|---|
| Format | glTF Binary (.glb) |
| Y up | on |
| Apply modifiers | on |
| UVs, normals | on |
| Materials | export |
| Compression (Draco) | off |
| Animations, cameras, lights | off |
| Vertex colours | active (only matters for bulbs) |

Tell whoever writes the game code the file name, the piece names and
where each piece turns.

One warning: the full build rewrites every model it knows about. A
hand-made file with the same name as a scripted one would be overwritten.
Give hand-made models their own names.

## 10. Rebuilding the models

One command builds everything. On 4 Nov the models took 18 seconds; that
was before Rani and the growth models were added, so expect longer now.
The review pictures take a few minutes more.

```bash
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/build_assets.py -- /path/to/a/scratch/folder --sheet /path/to/a/scratch/folder/v3_sheet.png
```

Things that have gone wrong before, so please follow these:

- **Build into a scratch folder, then copy only the models you changed**
  into `assets/models/`. The build is all or nothing, and a rebuilt file
  is not identical byte for byte even when the model is the same. Building
  straight into the project marks dozens of unchanged files as changed.
- **Never load `build_assets.py` from another script while sitting in the
  project folder.** It starts building as soon as it is loaded. On 5 Nov
  this re-exported 76 models by accident.
- To build only Rani, use `docs/art/narrator/rani_build.py`.
- Read the `[asset]` lines the build prints: name, triangles, size, pieces,
  and `OVER BUDGET` if it is too heavy.
- Look at the review picture at game size before calling it done.

Which script builds what:

| Script | Builds |
|---|---|
| `build_assets.py` | the colour sheet, the building blocks, the export, the older models, and it runs all the others |
| `v3_common.py` | multi-piece models, sign text, light strings |
| `v3_chars.py` | travellers, staff, waiters, story people, Munshi-ji busts |
| `v3_rani.py` | Rani |
| `v3_props.py` | cooking stations, dishes (`pass_<dish>`), unlock props (`prop_<name>`), money, the cow |
| `v3_dishes_nh48.py` | the nine Rajasthan dishes |
| `v3_world.py` | the dhaba building and inside |
| `v3_exterior.py` | highway, truck parking, trees, poles, light strings, the dog |
| `v3_growth.py` | chai cart, tin shack, building-site set, the two workers |
| `v3_render.py` | review pictures |

## 11. Getting a model into the game

1. Copy the `.glb` into `assets/models/`.
2. Godot has to import it once. Do this on a test copy of the project (the
   QA kit's `import.sh`), not by running the real project.
3. The import makes two more files next to the model: `<name>.glb.import`
   and `<name>_palette.png` (Godot pulls the colour sheet out of each
   model). Commit all of them with the model.
4. The game loads a model by name with `Models.make("name")`. A missing
   file shows as a hot pink box, so a pink box means a wrong name or a
   model that was never imported.
5. Add the new model's budget line, and tell the code owner the piece
   names.
6. The web version has its own packed copy of the models. After any model
   change, repack it:

   ```bash
   /Applications/Blender.app/Contents/Resources/5.2/python/bin/python3.13 -I tools/web/pack_assets.py --no-mp3
   ```

Known weak spot: every model carries its own copy of the same colour
sheet, and the game merges them back into one while running. It works,
but it is wasteful, and it has been on the to-do list since the 4 Nov
audit (`docs/art-audit/models/findings.md`, item M2).

## 12. Checks before a model is called done

1. As a black shape with no colour, can you tell what it is?
2. In black and white, do the faces separate?
3. At game size (a person about 53 pixels tall), can you tell what it is?
4. Triangles under budget, one material, no stray points, faces pointing
   outward.
5. Zero point, size and direction match section 4.
6. For a person: six pieces, right names, and they do not look like
   someone already in the cast.
7. Seen in the game on a test copy, in daylight and at night.

Helper scripts that read model files and report triangles, pieces and
materials are in `docs/art-audit/models/work/` and
`docs/art-audit/verification-work/`.

## 13. The other assets

**Sound.** Every sound is made by a script, `tools/audio/make_sfx.py`.
Nothing is recorded or bought, so there are no licences to track. Effects
are 22,050 Hz, mono, 16 bit `.wav`. Music and background sound are
`.ogg`. The music is in the key of D, and every effect with a pitch uses
notes from D major, so a chime never clashes with the music. A new sound
should keep to that.

**Fonts.** Baloo 2 for English and Noto Sans Devanagari for Hindi, plus
Noto Sans and two Noto symbol fonts, all in `assets/fonts/` with their
open licence files.

**Pictures.** There are very few picture files. The screens and buttons
are drawn by the game's code, not from image files.

| File | How it was made |
|---|---|
| `assets/textures/nh48_preview.png`, `reno_before.png`, `reno_after.png` | rendered from the 3D models by `v3_render.py` |
| `assets/textures/narrator/rani_face.png` | rendered from Rani's idle pose by `rani_build.py` |
| `assets/textures/narrator/` 2D pictures | the owner's own 2D art of Rani, kept as a fallback (see `docs/art/narrator/README.md`) |
| `assets/icon/*.svg`, `assets/splash/boot_splash.png` | app icon and start screen; how they were first made is not recorded in the project |

## 14. Where to read more

| Topic | File |
|---|---|
| Full style rules | `.claude/skills/lowpoly-env-artist/references/style-guide.md` |
| The scripts' own reference | `.claude/skills/lowpoly-env-artist/references/dhaba-pipeline.md` |
| The cast, with what makes each person recognisable | `docs/art-audit/characters/findings.md` |
| Health check of every model file (4 Nov) | `docs/art-audit/models/findings.md` |
| Health check of the build (4 Nov) | `docs/art-audit/pipeline/findings.md` |
| Rani | `docs/art/narrator/README.md` |
| Review pictures | `docs/art/v3_*.png` |

The two audits are from 4 Nov. Counts in them (145 models then, 174 now)
are out of date; the rules and findings still apply.
