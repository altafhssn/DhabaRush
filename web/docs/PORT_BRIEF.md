# Brief for every game-port batch

You are translating part of Dhaba Rush's GDScript (Godot 4.7.2, repo
`/Users/almeer/Documents/HighwayDhaba`, source commit 4d42830) into JavaScript
for the web build. A Godot-like runtime already exists in `web/src/gd/`, checked
against Godot itself (core 128/131, platform 284/284, 3D 397/397). Your job is a
faithful, nearly line-by-line port of the files your batch lists, so timings,
tuning, text and behaviour stay identical to the phone game. Eight other batches
port the rest of the game in parallel.

## Read first

1. `web/docs/PORTING.md`: the translation rules. The value-semantics section
   matters most: Vector2/Vector3/Color/Rect2 are values in GDScript, objects in JS.
2. `web/docs/PORT_NOTES.md`: runtime facts (loading, Rani's poses, notifications, models).
3. `web/docs/PORT_MAP.md`: every `.gd` file's JS path and exported name. Import other
   game classes from exactly those paths and names, even when that file is not
   written yet (another batch is writing it).
4. `web/src/gd/EXPORTS.txt`: every name the runtime barrel `gd/index.js` exports.
   When you need to see how a runtime class behaves, read its source in `web/src/gd/`.
5. `web/docs/RUNTIME.md` for how a frame runs.

## Output

- One JS module per `.gd`, at the path in PORT_MAP, starting with
  `// Port of scripts/<path>.gd @ 4d42830 (Godot 4.7.2). Keep in step.`
- Same members in the same order, same names. Keep the `##` doc comments (as `//`
  or `/** */`): they carry the design reasons. Shorten nothing.
- Engine API from `gd/index.js` only; autoloads from `game/autoload.js`
  (`Game`, `Refs`, `Fx`, `Sfx`, `Loc`, `Analytics`, `Ads`, `Iap`); other game
  classes from their own modules. Never import `three` in game code.
- A file whose class registers itself by path is fine as is: `game/registry.js`
  (written later) maps every `res://scripts/...gd` path to its class for `load()`.

## When the runtime lacks something

Keep the call exactly as Godot names it (so the runtime can add it), and list it
in your report: the class, the member, and the `file:line` that needs it. Don't
build private workarounds in game code. If a GDScript behaviour can't be kept
(for example a desktop-only test path), leave a one-line `// web:` comment saying
what was left out and why.

## Check before you finish

Run on your files until no file FAILs (missing runtime names you report are the
only accepted failures):

```
python3 tools/web/check_port.py <your .js files or folder>
```

It runs JavaScriptCore's syntax check, checks every imported name against the
barrel and the port map, and runs `tools/web/lint_port.py`. Look at every lint
warning; silence one you checked with `// lint-ok: <code>` on that line.

Then re-read each file against its `.gd` side by side for the classic slips:

- field writes through properties (`node.position.y = ...`), `==` on vectors or dicts;
- `int / int` division (use `idiv`), and `%` formatting (use `fmt`);
- dictionary `get`, `has` and `keys` on plain objects;
- `await` without `.wait()`;
- method references without `this.cb()`;
- lambdas capturing a variable that changes afterwards;
- `for k in dict`;
- `match` fall-through;
- forgotten `async`.

## Rules

- Only create the files your batch lists (plus nothing else). Don't edit the
  runtime, the docs, other batches' files or anything outside `web/src/game/`.
- Don't commit. Don't run long servers. Don't install anything.

## Report back

1. Each file with its line count.
2. Every deviation from the GDScript, with the reason.
3. Missing runtime API, each with its `file:line`.
4. What you assumed about other batches' classes that isn't plain from their
   `.gd` (for example a method you call that is defined in another file).
5. Lint warnings you left, with why.
6. The final `check_port.py` summary line.
