# Porting GDScript to the web runtime

Each `scripts/**/X.gd` becomes `web/src/game/**/X.js` (same folders, same file
name), translated nearly line by line so timings, tuning and behaviour stay
identical. Keep every name (classes, methods, fields, signals, constants)
exactly as in GDScript: the game calls methods and reads properties by name
(`call`, `has_method`, `get`, `has_signal`), and nothing is minified.

Source of truth: the `.gd` file at the commit named in the JS file's header:

```js
// Port of scripts/v3/world/sim.gd @ 4d42830 (Godot 4.7.2). Keep in step.
```

## Modules and imports

- One ES module per `.gd`. A `class_name Foo` file does `export class Foo extends <Base>`.
  A file without `class_name` exports its class under the file's CamelCase name
  (`ui_full_panel.gd` -> `export class UiFullPanel`) and as `default`.
- Engine API: `import { Node3D, Vector3, Color, fmt, dget, ... } from '<rel>/gd/index.js'`
  (one barrel; import only what the file uses).
- Game classes: import them from their own modules. Import cycles are fine as
  long as a class is only *used* inside methods. Anything evaluated while the
  module loads (an `extends`, a static field initialiser) must not depend on a
  module in a cycle. A class constant that reads another class's constant
  becomes a static getter:
  `static get HOME_OFFSET() { return CameraRig.HOME_OFFSET; }`
- Autoloads (`Game`, `Refs`, `Fx`, `Sfx`, `Loc`, `Analytics`, `Ads`, `Iap`):
  `import { Game, Refs } from '<rel>/game/autoload.js'` (live bindings, created at boot).
- `preload("res://...gd")` / `load("res://...gd")` of a script -> the import.
  `ResourceLoader.exists("res://x.gd")` -> `ResourceLoader.exists(...)` still
  works (scripts are registered by path in `game/registry.js`).
- `load()` / `preload()` of a resource (png, glb, wav, tres, json) ->
  `load("res://...")`: synchronous from the startup preload.

## Class structure

| GDScript | JavaScript |
| --- | --- |
| `extends Node3D` | `export class Foo extends Node3D` |
| member `var x: int = 3` | field `x = 3;` (class field, same order) |
| `const K := 4` | module `const K = 4;` + `static K = K;` (bare `K` inside, `Foo.K` outside) |
| `static var s := 0` | `static s = 0;` (use `Foo.s`) |
| `static func f()` | `static f()` (call as `Foo.f()`, also from inside) |
| `enum Kind { A, B }` | `static Kind = Object.freeze({ A: 0, B: 1 });` + module consts if used bare |
| `signal changed(a)` | in the constructor: `this.add_signals('changed');` |
| `func _init(a):` | `constructor(a) { super(); ... }` |
| `@export var` / `@onready var` | plain field / set in `_ready` |
| `var x: set = _set_x, get = _get_x` | `get x() {...}` / `set x(v) {...}` with a backing `_x_v` |
| inner `class Bar` | a separate class in the same module (exported if used outside) |
| `super._ready()` / `super.f(a)` | same |
| `self` | `this` |

Callbacks keep their names: `_ready`, `_process(delta)`, `_physics_process`,
`_input(event)`, `_unhandled_input(event)`, `_gui_input(event)`, `_draw()`,
`_notification(what)`, `_enter_tree`, `_exit_tree`. `_process` runs only if the
class defines it (or after `set_process(true)`), as in Godot.

## Statements

| GDScript | JavaScript |
| --- | --- |
| `not a` / `a and b` / `a or b` | `!a` / `a && b` / `a \|\| b` |
| `a if c else b` | `c ? a : b` |
| `for i in n:` / `for i in range(a, b, s):` | `for (let i = 0; i < n; i++)` / a counting loop |
| `for x in arr:` | `for (const x of arr)` |
| `for k in dict:` | `for (const k of dkeys(dict))` |
| `match x:` | `switch` with `break`s, or an `if` chain (array / dict / binding patterns) |
| `pass` | `;` or an empty block |
| `x is Foo` (class) | `x instanceof Foo` |
| `x is int / float / String / Array / Dictionary` | `is_int(x)` / `is_num(x)` / `is_str(x)` / `Array.isArray(x)` / `is_dict(x)` |
| `x as Foo` | `x` (or `x instanceof Foo ? x : null` where the cast's null result matters) |
| `typeof(x) == TYPE_X` | `typeof_(x) === TYPE_X` |
| `x in arr` / `k in dict` / `s in str` | `arr.has(x)` / `dhas(dict, k)` / `str.contains(s)` |
| `assert(c)` | `console.assert(c)` |
| `print(a, b)` | `print(a, b)` (runtime) |

## Values: GDScript copies, JS shares

`Vector2`, `Vector3`, `Color`, `Rect2`, `Transform3D`, `Basis` are **values** in
GDScript. In JS they are objects, so:

1. Node properties already return copies (`node.position` is a fresh Vector3).
2. **Field writes through a property must be rewritten**, or they silently do nothing:
   `node.position.y = 2` -> `node.set_indexed('position:y', 2)` or
   `node.position = node.position.with_y(2)`;
   `modulate.a = 0.5` -> `this.modulate = this.modulate.with_a(0.5)`;
   `node.position.x += d` -> `node.set_indexed('position:x', node.position.x + d)`.
3. A local that aliases another vector and is then changed field by field takes a
   copy: `var p := q` + `p.y = 0` -> `let p = q.copy(); p.y = 0;`. Vectors kept in
   arrays / dicts / fields and changed in place the same way.
4. Operators become methods: `a + b` -> `a.add(b)`, `a - b` -> `a.sub(b)`,
   `a * 2.0` / `a * b` -> `a.mul(2)` / `a.mul(b)`, `a / s` -> `a.div(s)`, `-a` -> `a.neg()`,
   `2.0 * a` -> `a.mul(2)`. `Color * Color` -> `c.mul(d)`.
5. `==` / `!=` on vectors, colours, arrays and dictionaries -> `eq(a, b)` / `ne(a, b)`
   (`===` only for numbers, strings, bools, objects, null).

`tools/web/lint_port.py` flags leftover `.x =` / `.a =` writes on properties,
`==` between vectors, `.replace(` and other traps listed below.

## Numbers and text

- `int / int` division -> `idiv(a, b)` (truncates). `%` on ints is the same in JS.
- `int(x)`, `float(x)`, `str(x)`: runtime functions. JS has one number type, so
  `str(3.0)` gives `"3"` (Godot: `"3.0"`); where `.0` must show, use `fmt('%.1f', x)`.
- `"%d / %s" % [a, b]` -> `fmt('%d / %s', a, b)`; `"%s" % x` -> `fmt('%s', x)`.
- Strings: `replace` -> `replaceAll` (JS `replace` changes only the first match);
  `split(d)` -> `split(d)` when allow_empty is the default, else `gsplit(d, false)`;
  `match("a*")` -> `gmatch("a*")`; `length()` -> `.length`; `", ".join(arr)` ->
  `arr.join(', ')`; `s.find(x)` stays; `String.num(x, d)` stays.
- Arrays: `size/append/has/erase/is_empty/back/front/pop_back/pop_front/remove_at/
  insert/duplicate/sort_custom/pick_random/shuffle/any/all/filter/map/reduce` work
  as written. `arr.find(x)` -> `arr.gfind(x)`; `arr.sort()` -> `arr.gsort()`;
  `arr.slice(a, b, step)` with negatives or a step -> `arr.gslice(...)`.
  Typed / packed arrays are plain arrays.
- Dictionaries are plain objects. Keys that are ints or objects need a `Map`
  (helpers accept both). `d.get(k, def)` -> `dget(d, k, def)`; `d.has(k)` ->
  `dhas(d, k)`; `keys/values/size/erase/merge/duplicate/is_empty/clear` ->
  `dkeys/dvalues/dsize/derase/dmerge/ddup/dempty/dclear`; `d[k]` reads stay
  `d[k]` only where the key is known to exist (a missing key is `undefined`, not
  an error); `d[k] = v` stays.

## Callables, signals, await

| GDScript | JavaScript |
| --- | --- |
| `_on_x` (method as a value) | `this.cb('_on_x')` (same function every time: disconnect works) |
| `Callable(obj, "m")` / `Callable()` | `callable(obj, 'm')` / `null` |
| `func(a): return a + 1` | `(a) => a + 1` |
| `cb.call(a)` / `cb.callv([a])` | `cb(a)` / `cb(...[a])` |
| `cb.bind(x)` / `cb.unbind(1)` | `bindv(cb, x)` / `unbind(cb, 1)` |
| `cb.call_deferred(a)` / `call_deferred("m")` | `call_deferred(cb, a)` / `this.call_deferred('m')` |
| `cb.is_valid()` | `callable_valid(cb)` |
| `sig.connect(cb, CONNECT_ONE_SHOT)` | same |
| `sig.emit(a)` / `emit_signal("s", a)` | same |
| `await sig` | `await sig.wait()` (the function becomes `async`) |
| `await get_tree().create_timer(t).timeout` | `await this.get_tree().create_timer(t).timeout.wait()` |
| `await get_tree().process_frame` | `await this.get_tree().process_frame.wait()` |

GDScript lambdas capture locals **by value** when created; JS closures capture
the variable. If a captured local is reassigned after the lambda is made, copy
it into a `const` first.

Godot drops a coroutine whose object was freed while it waited. After each
`await` in a node method, add `if (!is_instance_valid(this)) return;` when the
node can be freed meanwhile.

## Platform differences

- `OS.get_name()` is `"Web"`; `OS.has_feature("web")` is true, `"mobile"` is
  true on phones and tablets (touch device), `"editor"` false.
  `OS.is_debug_build()` follows `?debug=1` in the page URL.
- Debug flags: `OS.get_cmdline_user_args()` reads `?args=--fresh,--skip-tutorial`.
  Keep the flags that help testing (`--fresh`, `--skip-tutorial`, `--money`,
  `--speed`, `--seed`, `--buy`, `--open`, `--stats`, `--auto`, `--lang`,
  `--stage`); skip code that only writes screenshots or runs the desktop test
  harness (`--capture=*`, `--shots`, `--tap-check`, `--zoom-test`, `--promo-check`),
  leaving a one-line comment where it was.
- Ads, purchases and analytics run on their stub backends (no SDKs on the web).
- Saves (`user://...`) go to `localStorage` through `FileAccess`.
