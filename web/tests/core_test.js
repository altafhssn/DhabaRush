// Runtime core check against values Godot 4.7.2 printed (tests/ref/core_ref.json,
// made by tests/ref/core_ref.gd). Run with macOS JavaScriptCore:
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m web/tests/core_test.js
import { Vector2, ease, smoothstep, wrapf, fposmod, posmod, snappedf, move_toward, pingpong, lerp_angle,
  angle_difference, roundf } from '../src/gd/math.js';
import { Color } from '../src/gd/color.js';
import { GObject } from '../src/gd/object.js';
import { Node, SceneTree } from '../src/gd/node.js';
import { Tween } from '../src/gd/tween.js';
import { RandomNumberGenerator, fmt, hash, str } from '../src/gd/builtins.js';

const log = (typeof print === 'function') ? print : console.log;
const here = (typeof scriptArgs !== 'undefined' && scriptArgs[0]) || 'web/tests/ref/core_ref.json';
const ref = JSON.parse(read(here));
// Known, accepted differences: JS has one number type, so str() of an integral
// float prints "3" where Godot prints "3.0" (porting guide: use fmt('%.1f')).
const KNOWN = new Set(['fmt[15]', 'math[16]', 'math[18]']);
let fails = 0, checks = 0, known = 0;
const close = (a, b, tol) => (typeof a === 'number' && typeof b === 'number') ? Math.abs(a - b) <= tol : a === b;
function check(name, got, want, tol = 1e-5) {
  checks++;
  const ok = Array.isArray(want) ? (Array.isArray(got) && got.length === want.length && want.every((w, i) => close(got[i], w, tol))) : close(got, want, tol);
  if (!ok && KNOWN.has(name)) { known++; return; }
  if (!ok) { fails++; log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); }
}

// RNG
{
  const rng = new RandomNumberGenerator();
  rng.seed = 42;
  const r = [];
  for (let i = 0; i < 5; i++) r.push(rng.randi());
  for (let i = 0; i < 5; i++) r.push(rng.randf());
  for (let i = 0; i < 5; i++) r.push(rng.randi_range(-3, 10));
  for (let i = 0; i < 3; i++) r.push(rng.randf_range(2.0, 5.0));
  r.forEach((v, i) => check(`rng42[${i}]`, v, ref.rng42[i], 1e-6));
  rng.seed = 7;
  check('rng7', [rng.randi(), rng.randf(), rng.randi_range(0, 99)], ref.rng7, 1e-6);
}

// formatting
{
  const got = [fmt('%d', 42), fmt('%5d|', 42), fmt('%-5d|', 42), fmt('%05d', 42), fmt('%.2f', 3.14159),
    fmt('%8.3f|', -2.5), fmt('%02d:%02d', [5, 7]), fmt('%s and %s', ['a', 3]), fmt('%x', 255), fmt('%X', 255),
    fmt('%+d', 5), fmt('%.1f%%', 12.345), fmt('%.0f', 2.5), fmt('%.0f', 3.5), fmt('%d', 3.9), fmt('%s', 1.0),
    fmt('%s', 0.1), fmt('%s', new Vector2(1.5, 2)), fmt('%s', [[1, 2]]), fmt('%3s|', 'ab'), fmt('%-4s|', 'ab'),
    fmt('%c', 65)];
  got.forEach((v, i) => check(`fmt[${i}]`, v, ref.fmt[i]));
}

// maths helpers
{
  const got = [ease(0.3, 2.0), ease(0.3, 0.5), ease(0.3, -2.0), ease(0.7, -2.0), smoothstep(0.0, 2.0, 0.5),
    wrapf(-1.5, 0.0, 1.0), wrapf(7.25, 2.0, 5.0), fposmod(-7.5, 2.0), posmod(-7, 3), snappedf(0.37, 0.25),
    move_toward(1.0, 5.0, 0.3), pingpong(5.5, 2.0), lerp_angle(0.1, 6.2, 0.5), angle_difference(0.1, 6.2),
    hash('chai'), hash('Dhaba Rush'), str(3.0), str(0.1 + 0.2), str(100.0), roundf(-2.5), roundf(2.5)];
  got.forEach((v, i) => check(`math[${i}]`, v, ref.math[i]));
}

// Godot's unstable introsort: same order for ties
for (const n of [10, 17, 40, 100]) {
  const arr = [];
  for (let i = 0; i < n; i++) arr.push({ k: (i * 7) % 5, id: i });
  arr.sort_custom((a, b) => a.k < b.k);
  check(`sort custom_${n}`, arr.map(d => d.id), ref.sorts[`custom_${n}`], 0);
  const nums = [];
  for (let i = 0; i < n; i++) nums.push(((i * 37) % 11) * 0.5);
  nums.gsort();
  check(`sort plain_${n}`, nums, ref.sorts[`plain_${n}`], 0);
}

// tween curves
for (const key of Object.keys(ref.curves)) {
  const [tr, ea] = key.split('_').map(Number);
  const a = [];
  for (let k = 0; k < 11; k++) a.push(Tween.interpolate_value(0, 1, k * 0.1, 1, tr, ea));
  check(`curve ${key}`, a, ref.curves[key], 2e-5);
}

// sequenced tween on a node with Vector2 / Color properties (value semantics)
{
  class N2 extends Node {
    constructor() { super(); this._p = new Vector2(); this._m = new Color(1, 1, 1, 1); this.rotation = 0; }
    get position() { return this._p.copy(); }
    set position(v) { this._p = v.copy(); }
    get modulate() { return this._m.copy(); }
    set modulate(v) { this._m = v.copy(); }
  }
  const tree = new SceneTree(new Node());
  const n = new N2();
  tree.root.add_child(n);
  const events = [];
  const t = n.create_tween();
  t.tween_property(n, 'position', new Vector2(100, 50), 0.3).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
  t.tween_callback(() => events.push('cb1'));
  t.set_parallel(true);
  t.tween_property(n, 'modulate:a', 0.0, 0.2);
  t.tween_property(n, 'rotation', 1.0, 0.25).set_delay(0.05);
  t.chain().tween_interval(0.1);
  t.tween_property(n, 'position:y', -20.0, 0.2).as_relative();
  t.finished.connect(() => events.push('finished'));
  t.pause();
  const snap = (x) => Math.round(x / 0.0001) * 0.0001;
  for (let i = 0; i < 20; i++) {
    t.custom_step(0.07);
    const row = [snap(n.position.x), snap(n.position.y), snap(n.modulate.a), snap(n.rotation), t.is_valid(), events.length];
    check(`seq[${i}]`, row, ref.seq[i], 2e-4);
  }
  check('seq_log', events.join(','), ref.seq_log.join(','));
}

log(`core_test: ${checks - fails - known}/${checks} match Godot, ${known} known differences${fails ? `, ${fails} FAILED` : ''}`);
