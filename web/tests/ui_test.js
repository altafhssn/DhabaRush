// 2D/UI layer check against values Godot 4.7.2 produced (tests/ref/ui_ref.json,
// made by tests/ref/ui_ref.gd: see its header for the scratch project it needs).
// Every case's parameters come from the JSON, so the two sides cannot drift.
//
// JavaScriptCore (no canvas: font metrics, layout, containers, styleboxes,
// input dispatch; text widths are skipped):
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m web/tests/ui_test.js -- web/tests/ref/ui_ref.json assets/fonts
// Browser (everything, real glyph widths): web/tests/ui_test.html
import { Vector2, Rect2 } from '../src/gd/math.js';
import { Color } from '../src/gd/color.js';
import { Node, SceneTree } from '../src/gd/node.js';
import { Viewport } from '../src/gd/viewport.js';
import { FontFile, FontVariation, TextParagraph, TextLine, can_measure_text, TextServer } from '../src/gd/text.js';
import { Control, CanvasLayer, Node2D, Label, Button, LinkButton, RichTextLabel, StyleBoxFlat, StyleBoxEmpty,
  HBoxContainer, VBoxContainer, PanelContainer, MarginContainer, CenterContainer, GridContainer, ScrollContainer,
  Panel, ColorRect, TextureRect, set_default_font } from '../src/gd/canvas.js';
import { InputEventMouseButton, InputEventMouseMotion, InputEventScreenTouch, InputEventScreenDrag,
  inject_event, input_state } from '../src/gd/input.js';

const FONT_FILES = ['Baloo2.ttf', 'NotoSans.ttf', 'NotoSansDevanagari.ttf', 'NotoSansSymbols2.ttf', 'NotoSansSymbols.ttf'];

/** env: { ref, font_bytes: {file: ArrayBuffer|Uint8Array}, log(fn), text: bool } -> {fails, checks, report} */
export async function run_ui_tests(env) {
  const log = env.log || ((s) => console.log(s));
  const ref = env.ref;
  let fails = 0, checks = 0, skipped = 0;
  const notes = [];
  const close = (a, b, tol) => (typeof a === 'number' && typeof b === 'number') ? Math.abs(a - b) <= tol + 1e-9 : a === b;
  function check(name, got, want, tol = 1e-3) {
    checks++;
    const ok = Array.isArray(want) ? (Array.isArray(got) && got.length === want.length && want.every((w, i) => close(got[i], w, tol))) : close(got, want, tol);
    if (!ok) { fails++; log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); }
    return ok;
  }
  const v2 = (v) => [v.x, v.y];
  const r2 = (r) => [r.position.x, r.position.y, r.size.x, r.size.y];
  const text = !!env.text && can_measure_text();

  // ---------------------------------------------------------------- fonts (as ui/main_font.tres)
  const files = {};
  for (const f of FONT_FILES) files[f] = env.font_bytes[f] ? FontFile.from_buffer(env.font_bytes[f], f) : FontFile.from_known(f);
  if (env.await_fonts) await Promise.all(Object.values(files).map(f => f._ready));
  const main = new FontVariation();
  main.base_font = files['Baloo2.ttf'];
  main.fallbacks = [files['NotoSans.ttf'], files['NotoSansDevanagari.ttf'], files['NotoSansSymbols2.ttf'], files['NotoSansSymbols.ttf']];
  main.variation_opentype = { 2003265652: 800 };
  const body = new FontVariation();
  body.base_font = main.base_font; body.fallbacks = main.fallbacks; body.variation_opentype = { 2003265652: 500 };
  const metric = new FontVariation();
  metric.base_font = main.base_font; metric.variation_opentype = { 2003265652: 560 };
  const spaced = new FontVariation();
  spaced.base_font = main.base_font; spaced.variation_opentype = { 2003265652: 800 }; spaced.spacing_glyph = 10;
  const fonts = { bold: main, body, metric, plain: files['Baloo2.ttf'], spaced };
  set_default_font(main);

  // ---------------------------------------------------------------- tree
  const root = new Viewport();
  root.name = 'root';
  const tree = new SceneTree(root);
  root._set_window_size(720, 1280);
  const frames = (n = 3) => { for (let i = 0; i < n; i++) tree.iteration(1 / 60); };

  // ---------------------------------------------------------------- a window with no size
  // A tab that loads hidden reports 0 x 0: the viewport must keep its last
  // size, not turn into NaN (which every anchored Control would then keep).
  {
    const v2 = new Viewport();
    v2._set_window_size(0, 0);
    check('viewport.zero_window.before_any_size', [v2.get_visible_rect().size.x, v2.get_visible_rect().size.y], [720, 1280], 0);
    v2._set_window_size(864, 1536);
    v2._set_window_size(0, 1536);
    v2._set_window_size(864, 0);
    v2._set_window_size(NaN, NaN);
    check('viewport.zero_window.keeps_last', [v2.get_visible_rect().size.x, v2.get_visible_rect().size.y], [720, 1280], 0);
  }

  // ---------------------------------------------------------------- font metrics
  for (const k of Object.keys(ref.font_metrics)) {
    for (const [s, asc, desc, h] of ref.font_metrics[k]) {
      check(`metrics.${k}.${s}`, [fonts[k].get_ascent(s), fonts[k].get_descent(s), fonts[k].get_height(s)], [asc, desc, h], 0);
    }
  }
  // string sizes: heights always, widths with a canvas
  const wstats = { n: 0, exact: 0, within1: 0, max: 0, worst: null };
  for (const [fk, t, s, w, h] of ref.strings) {
    const sz = fonts[fk].get_string_size(t, 0, -1, s);
    check(`strh.${fk}.${s}.${t}`, sz.y, h, 0);
    if (text) {
      const d = Math.abs(sz.x - w);
      wstats.n++;
      if (d === 0) wstats.exact++;
      if (d <= 1) wstats.within1++;
      if (d > wstats.max) { wstats.max = d; wstats.worst = `${fk} ${s} "${t}" got ${sz.x} want ${w}`; }
      check(`strw.${fk}.${s}.${t}`, sz.x, w, 2);
    } else skipped++;
  }
  if (text) notes.push(`string widths: ${wstats.exact}/${wstats.n} exact, ${wstats.within1}/${wstats.n} within 1 px, worst ${wstats.max} (${wstats.worst})`);
  for (const c of ref.multiline) {
    const sz = fonts[c.font].get_multiline_string_size(c.text, 0, c.width, c.size);
    if (text) check(`multiline.${c.text.slice(0, 12)}.${c.size}`, v2(sz), c.result, 2); else skipped++;
  }
  for (const c of ref.paragraphs) {
    const p = new TextParagraph();
    p.width = c.width;
    p.break_flags = TextServer.BREAK_MANDATORY | TextServer.BREAK_WORD_BOUND | TextServer.BREAK_ADAPTIVE;
    p.add_string(c.text, fonts[c.font], c.size);
    if (text) { check(`para.lines.${c.text.slice(0, 14)}.${c.width}`, p.get_line_count(), c.lines, 0); check(`para.size.${c.text.slice(0, 14)}.${c.width}`, v2(p.get_size()), c.psize, 2); }
    else skipped += 2;
  }
  for (const c of ref.textlines) {
    const tl = new TextLine();
    tl.add_string(c.text, fonts[c.font], c.size);
    tl.width = c.width; tl.alignment = c.align; tl.text_overrun_behavior = c.overrun;
    check(`textline.ascent.${c.text}`, tl.get_line_ascent(), c.ascent, 0);
    if (text) check(`textline.size.${c.text}`, v2(tl.get_size()), c.tsize, 2); else skipped++;
  }

  // ---------------------------------------------------------------- Control layout
  {
    const holder = new CanvasLayer();
    root.add_child(holder);
    const parent = new Control();
    parent.position = new Vector2(0, 0);
    parent.size = new Vector2(400, 300);
    holder.add_child(parent);
    const made = [];
    for (const c of ref.layout) {
      let n = null, child = null;
      if (c.kind === 'preset') {
        n = new Control();
        n.custom_minimum_size = new Vector2(50, 40);
        parent.add_child(n);
        n.size = new Vector2(80, 60);
        n.position = new Vector2(10, 20);
        n.set_anchors_and_offsets_preset(c.preset, c.mode, c.margin);
      } else if (c.kind === 'anchors_only') {
        n = new Control();
        parent.add_child(n);
        n.size = new Vector2(80, 60);
        n.position = new Vector2(10, 20);
        n.set_anchors_preset(c.preset);
      } else if (c.kind === 'min_clamp') {
        n = new Control();
        n.custom_minimum_size = new Vector2(120, 90);
        parent.add_child(n);
        n.size = new Vector2(10, 10);
      } else if (c.kind === 'grow') {
        n = new Control();
        parent.add_child(n);
        n.anchor_left = 1; n.anchor_right = 1; n.anchor_top = 0.5; n.anchor_bottom = 0.5;
        n.offset_left = -40; n.offset_right = -20; n.offset_top = -10; n.offset_bottom = 10;
        n.grow_horizontal = c.grow; n.grow_vertical = c.grow;
        n.custom_minimum_size = new Vector2(60, 50);
      } else if (c.kind === 'outside_full') {
        const o = new Control();
        n = new Control();
        o.add_child(n);
        n.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
        o.size = new Vector2(150, 70);
        parent.add_child(o);
      } else if (c.kind === 'xform') {
        n = new Control();
        parent.add_child(n);
        n.position = new Vector2(100, 50);
        n.size = new Vector2(80, 40);
        n.pivot_offset = new Vector2(40, 20);
        n.scale = new Vector2(1.5, 0.5);
        n.rotation = 0.3;
        child = new Control();
        n.add_child(child);
        child.position = new Vector2(10, 5);
        child.size = new Vector2(20, 10);
      } else if (c.kind === 'under_node2d') {
        const n2 = new Node2D();
        n2.position = new Vector2(30, 40);
        parent.add_child(n2);
        n = new Control();
        n2.add_child(n);
        n.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
      }
      made.push({ c, n, child });
    }
    frames(3);
    for (const { c, n, child } of made) {
      const tag = `layout.${c.kind}.${c.preset ?? c.grow ?? ''}.${c.mode ?? ''}.${c.margin ?? ''}`;
      check(`${tag}.anchors`, [n.anchor_left, n.anchor_top, n.anchor_right, n.anchor_bottom], c.anchors);
      check(`${tag}.offsets`, [n.offset_left, n.offset_top, n.offset_right, n.offset_bottom], c.offsets);
      check(`${tag}.position`, v2(n.position), c.position);
      check(`${tag}.size`, v2(n.size), c.size);
      check(`${tag}.global_rect`, r2(n.get_global_rect()), c.global_rect, 1e-3);
      if (child) {
        const xf = child.get_global_transform();
        check(`${tag}.child_xform`, [xf.x.x, xf.x.y, xf.y.x, xf.y.y, xf.origin.x, xf.origin.y], c.child_xform, 1e-4);
        check(`${tag}.child_global_rect`, r2(child.get_global_rect()), c.child_global_rect, 1e-3);
        check(`${tag}.child_global_position`, v2(child.global_position), c.child_global_position, 1e-3);
      }
    }
    parent.size = new Vector2(500, 360);
    let k = 0;
    for (const { c, n } of made) {
      if (c.kind === 'preset' && c.mode === Control.PRESET_MODE_KEEP_SIZE && c.margin === 5) {
        const want = ref.layout_resized[k++];
        check(`layout_resized.${want.preset}`, [...v2(n.position), ...v2(n.size)], [...want.position, ...want.size]);
      }
    }
    holder.visible = false;
  }

  // ---------------------------------------------------------------- containers
  {
    const layer = new CanvasLayer();
    root.add_child(layer);
    const base = new Control();
    layer.add_child(base);
    base.size = new Vector2(720, 1280);
    const built = [];
    for (const c of ref.containers) {
      let node = null, kids = [], list = null;
      if (c.kind === 'box') {
        node = c.dir === 'h' ? new HBoxContainer() : new VBoxContainer();
        node.alignment = c.align;
        if (c.sep !== -1) node.add_theme_constant_override('separation', c.sep);
        base.add_child(node);
        for (const s of c.specs) {
          const k = new Control();
          k.custom_minimum_size = new Vector2(s[0], s[1]);
          k.size_flags_horizontal = s[2];
          k.size_flags_vertical = s[3];
          if (s.length > 4) k.size_flags_stretch_ratio = s[4];
          if (s.length > 5) k.visible = s[5];
          node.add_child(k);
          kids.push(k);
        }
        node.size = new Vector2(c.set_size[0], c.set_size[1]);
      } else if (c.kind === 'panel') {
        node = new PanelContainer();
        const sb = new StyleBoxFlat();
        sb.content_margin_left = 12; sb.content_margin_top = 8; sb.content_margin_right = 20; sb.content_margin_bottom = 6;
        node.add_theme_stylebox_override('panel', sb);
        base.add_child(node);
        const k = new Control(); k.custom_minimum_size = new Vector2(70, 30); node.add_child(k); kids.push(k);
        node.position = new Vector2(5, 5);
      } else if (c.kind === 'panel2') {
        node = new PanelContainer();
        const sb = new StyleBoxFlat();
        sb.set_border_width_all(3); sb.border_width_bottom = 6;
        node.add_theme_stylebox_override('panel', sb);
        base.add_child(node);
        const k = new Control(); k.custom_minimum_size = new Vector2(40, 20); k.size_flags_horizontal = Control.SIZE_SHRINK_CENTER;
        node.add_child(k); kids.push(k);
        node.size = new Vector2(100, 50);
      } else if (c.kind === 'margin') {
        node = new MarginContainer();
        node.add_theme_constant_override('margin_left', 10); node.add_theme_constant_override('margin_top', 4);
        node.add_theme_constant_override('margin_right', 6); node.add_theme_constant_override('margin_bottom', 2);
        base.add_child(node);
        const k = new Control(); k.custom_minimum_size = new Vector2(30, 30); node.add_child(k); kids.push(k);
        node.size = new Vector2(100, 60);
      } else if (c.kind === 'center') {
        node = new CenterContainer();
        base.add_child(node);
        const k = new Control(); k.custom_minimum_size = new Vector2(51, 40); node.add_child(k); kids.push(k);
        node.size = new Vector2(200, 101);
      } else if (c.kind === 'grid') {
        node = new GridContainer();
        node.columns = 3;
        base.add_child(node);
        for (const s of [[30, 20], [50, 10], [20, 40], [60, 25], [10, 10]]) {
          const k = new Control(); k.custom_minimum_size = new Vector2(s[0], s[1]); node.add_child(k); kids.push(k);
        }
        kids[1].size_flags_horizontal = Control.SIZE_EXPAND_FILL;
        node.size = new Vector2(300, 120);
      } else if (c.kind === 'scroll') {
        node = new ScrollContainer();
        node.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED;
        base.add_child(node);
        node.position = new Vector2(10, 300);
        node.size = new Vector2(300, 200);
        list = new VBoxContainer();
        list.size_flags_horizontal = Control.SIZE_EXPAND_FILL;
        list.add_theme_constant_override('separation', 14);
        node.add_child(list);
        for (let i = 0; i < 6; i++) { const k = new Control(); k.custom_minimum_size = new Vector2(100, 60); list.add_child(k); kids.push(k); }
      } else if (c.kind === 'nested') {
        node = new VBoxContainer();
        base.add_child(node);
        for (let i = 0; i < 2; i++) {
          const row = new HBoxContainer();
          row.add_theme_constant_override('separation', 6);
          node.add_child(row);
          for (let j = 0; j < 3; j++) { const k = new Control(); k.custom_minimum_size = new Vector2(20 + 10 * j, 10 + 5 * i); row.add_child(k); kids.push(k); }
        }
      }
      built.push({ c, node, kids, list });
    }
    frames(3);
    for (const { c, node, kids, list } of built) {
      check(`cont.${c.name}.min`, v2(node.get_combined_minimum_size()), c.min);
      check(`cont.${c.name}.rect`, [...v2(node.position), ...v2(node.size)], c.rect);
      kids.forEach((k, i) => check(`cont.${c.name}.kid${i}`, [...v2(k.position), ...v2(k.size)], c.kids[i]));
      if (c.kind === 'scroll') {
        const vb = node.get_v_scroll_bar();
        check(`cont.${c.name}.list`, [...v2(list.position), ...v2(list.size)], c.list);
        check(`cont.${c.name}.vbar`, [vb.visible, vb.max_value, vb.page, vb.value, vb.size.x], c.vbar);
        node.scroll_vertical = 100;
        check(`cont.${c.name}.after_100`, [node.scroll_vertical, list.position.y], c.after_100);
        node.scroll_vertical = 100000;
        check(`cont.${c.name}.after_max`, [node.scroll_vertical, list.position.y], c.after_max);
      }
    }
    layer.visible = false;
  }

  // ---------------------------------------------------------------- labels
  {
    const layer = new CanvasLayer();
    root.add_child(layer);
    const base = new Control();
    layer.add_child(base);
    base.size = new Vector2(720, 1280);
    const built = [];
    for (const row of ref.labels) {
      const c = row.case;
      const l = new Label();
      l.text = c[1];
      if (c[2] !== '') { l.add_theme_font_override('font', fonts[c[2]]); l.add_theme_font_size_override('font_size', c[3]); }
      l.horizontal_alignment = c[5]; l.vertical_alignment = c[6]; l.autowrap_mode = c[7]; l.max_lines_visible = c[8];
      l.clip_text = c[9]; l.text_overrun_behavior = c[10];
      if (c[11] !== null) l.add_theme_constant_override('line_spacing', c[11]);
      l.uppercase = c[12];
      base.add_child(l);
      const min_before = l.get_minimum_size();
      if (c[4] !== null) l.size = new Vector2(c[4][0], c[4][1]);
      built.push({ row, l, min_before });
    }
    frames(3);
    for (const { row, l, min_before } of built) {
      const c = row.case;
      const name = `label.${c[0]}`;
      const wraps = c[7] !== 0;
      const width_free = !wraps;   // heights of non-wrapping labels do not depend on glyph widths
      if (text || (width_free && (c[9] || c[10] || true))) {
        if (text) {
          check(`${name}.min_before`, v2(min_before), row.min_before, 1);
          check(`${name}.min`, v2(l.get_minimum_size()), row.min, 1);
          check(`${name}.size`, v2(l.size), row.size, 1);
        } else {
          check(`${name}.min_h`, l.get_minimum_size().y, row.min[1], 0);
        }
      }
      if (text || !wraps) {
        check(`${name}.lines`, l.get_line_count(), row.lines, 0);
        check(`${name}.visible_lines`, l.get_visible_line_count(), row.visible_lines, 0);
      } else skipped += 2;
      check(`${name}.line_height`, l.get_line_height(), row.line_height, 0);
      if (text) {
        // character placement: line tops exactly, x within 1 px
        row.chars.forEach((want, i) => {
          if (want[2] === 0 && want[3] === 0) return;  // trimmed / invisible
          const got = r2(l.get_character_bounds(i));
          check(`${name}.char${i}.y`, [got[1], got[3]], [want[1], want[3]], 0);
          check(`${name}.char${i}.x`, got[0], want[0], 1.01);
        });
      }
    }
    layer.visible = false;
  }

  // ---------------------------------------------------------------- misc controls
  {
    const layer = new CanvasLayer();
    root.add_child(layer);
    const base = new Control();
    layer.add_child(base);
    base.size = new Vector2(720, 1280);
    const m = ref.misc;
    const b = new Button(); b.text = 'OK'; base.add_child(b);
    const b2 = new Button(); b2.text = 'Play now'; b2.add_theme_font_size_override('font_size', 24); base.add_child(b2);
    const b3 = new Button();
    const empty = new StyleBoxEmpty();
    for (const k of ['normal', 'hover', 'pressed', 'disabled', 'focus', 'hover_pressed']) b3.add_theme_stylebox_override(k, empty);
    b3.custom_minimum_size = new Vector2(200, 72);
    base.add_child(b3);
    const b4 = new Button(); b4.text = 'Flat'; b4.flat = true; base.add_child(b4);
    const lb = new LinkButton(); lb.text = 'Privacy policy'; lb.add_theme_font_size_override('font_size', 20); lb.underline = LinkButton.UNDERLINE_MODE_ALWAYS; base.add_child(lb);
    const rtls = [];
    for (const r of m.rtl) {
      const [name, txt, fs, w, fit, wrap, sep] = r.case;
      const t = new RichTextLabel();
      t.bbcode_enabled = true; t.fit_content = fit; t.scroll_active = false; t.autowrap_mode = wrap;
      t.add_theme_font_override('normal_font', fonts.body); t.add_theme_font_override('bold_font', fonts.bold);
      t.add_theme_font_size_override('normal_font_size', fs); t.add_theme_font_size_override('bold_font_size', fs);
      t.add_theme_constant_override('line_separation', sep);
      base.add_child(t);
      t.size = new Vector2(w, 20);
      t.text = txt;
      rtls.push({ r, t });
    }
    frames(3);
    const btn = { button_ok: b, button_play24: b2, button_empty: b3, button_flat: b4, linkbutton: lb };
    for (const k of Object.keys(btn)) {
      if (text) { check(`misc.${k}.min`, v2(btn[k].get_minimum_size()), m[k].min, 1); check(`misc.${k}.size`, v2(btn[k].size), m[k].size, 1); }
      else { check(`misc.${k}.min_h`, btn[k].get_minimum_size().y, m[k].min[1], 0); }
    }
    for (const { r, t } of rtls) {
      const name = `rtl.${r.case[0]}`;
      check(`${name}.parsed`, t.get_parsed_text(), r.parsed);
      check(`${name}.total_chars`, t.get_total_character_count(), r.total_chars, 0);
      if (text) {
        check(`${name}.lines`, t.get_line_count(), r.lines, 0);
        check(`${name}.content_h`, t.get_content_height(), r.content_h, 0);
        check(`${name}.content_w`, t.get_content_width(), r.content_w, 2);
        check(`${name}.min`, v2(t.get_minimum_size()), r.min, 2);
        check(`${name}.size`, v2(t.size), r.size, 2);
      } else skipped += 5;
    }
    const s1 = new StyleBoxFlat(); s1.set_border_width_all(2); s1.border_width_bottom = 5;
    const s2 = new StyleBoxFlat(); s2.set_border_width_all(2); s2.content_margin_left = 10; s2.content_margin_top = 0;
    const s3 = new StyleBoxEmpty(); s3.content_margin_right = 7;
    [s1, s2, s3].forEach((sb, i) => {
      const w = m.styleboxes[i];
      check(`stylebox${i}.min`, v2(sb.get_minimum_size()), w.min);
      check(`stylebox${i}.margins`, [sb.get_margin(0), sb.get_margin(1), sb.get_margin(2), sb.get_margin(3)], w.margins);
      check(`stylebox${i}.offset`, v2(sb.get_offset()), w.offset);
    });
    const kinds = { Control, Label, Panel, PanelContainer, HBoxContainer, VBoxContainer, ScrollContainer, ColorRect,
      TextureRect, Button, LinkButton, RichTextLabel, MarginContainer, CenterContainer, GridContainer };
    for (const k of Object.keys(m.defaults)) {
      const c = new kinds[k]();
      check(`defaults.${k}`, [c.mouse_filter, c.size_flags_horizontal, c.size_flags_vertical, c.focus_mode, c.clip_contents], m.defaults[k]);
      c.free();
    }
    layer.visible = false;
  }

  // ---------------------------------------------------------------- input dispatch
  {
    const L = [];
    const ev_str = (e) => {
      const p = e.position;
      if (e instanceof InputEventMouseButton) return `mb${e.button_index}${e.pressed ? '+' : '-'}@${Math.round(p.x)},${Math.round(p.y)}`;
      if (e instanceof InputEventMouseMotion) return `mm@${Math.round(p.x)},${Math.round(p.y)}`;
      if (e instanceof InputEventScreenTouch) return `st${e.index}${e.pressed ? '+' : '-'}@${Math.round(p.x)},${Math.round(p.y)}`;
      if (e instanceof InputEventScreenDrag) return `sd${e.index}@${Math.round(p.x)},${Math.round(p.y)}`;
      return e.get_class();
    };
    class LogCtl extends Control {
      constructor(tag) { super(); this.tag = tag; }
      _gui_input(e) { L.push(['_gui_input', this.tag, ev_str(e)]); }
    }
    class LogNode extends Node {
      constructor(tag, handle_touch = false) { super(); this.tag = tag; this.handle_touch = handle_touch; }
      _input(e) { L.push(['_input', this.tag, ev_str(e)]); }
      _unhandled_input(e) {
        L.push(['_unhandled_input', this.tag, ev_str(e)]);
        if (this.handle_touch && e instanceof InputEventScreenTouch) this.get_viewport().set_input_as_handled();
      }
    }
    const layer = new CanvasLayer();
    layer.layer = 2;
    root.add_child(layer);
    const p = new LogCtl('P');
    p.mouse_filter = Control.MOUSE_FILTER_STOP;
    p.position = new Vector2(0, 0);
    p.size = new Vector2(200, 200);
    layer.add_child(p);
    const btn = new Button();
    btn.name = 'B';
    btn.position = new Vector2(20, 20);
    btn.size = new Vector2(100, 50);
    p.add_child(btn);
    const c = new LogCtl('C');
    c.mouse_filter = Control.MOUSE_FILTER_PASS;
    c.position = new Vector2(20, 100);
    c.size = new Vector2(100, 50);
    p.add_child(c);
    const d = new LogCtl('D');
    d.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    d.position = new Vector2(10, 10);
    d.size = new Vector2(30, 30);
    c.add_child(d);
    const r = new LogCtl('R');
    r.mouse_filter = Control.MOUSE_FILTER_PASS;
    r.position = new Vector2(250, 0);
    r.size = new Vector2(150, 400);
    root.add_child(r);
    root.add_child(new LogNode('N'));
    root.add_child(new LogNode('M', true));
    for (const sig of ['pressed', 'button_down', 'button_up', 'mouse_entered', 'mouse_exited']) btn[sig].connect(() => L.push(['signal', 'B', sig]));
    for (const ctl of [p, c, r]) {
      ctl.gui_input.connect((e) => L.push(['gui_input', ctl.tag, ev_str(e)]));
      ctl.mouse_entered.connect(() => L.push(['signal', ctl.tag, 'mouse_entered']));
      ctl.mouse_exited.connect(() => L.push(['signal', ctl.tag, 'mouse_exited']));
    }
    frames(2);
    let t = 0;
    input_state.clock = () => t;
    ref.input.steps.forEach((s, i) => {
      t += 1 / 60;
      L.push(['step', String(i), `${s[0]} ${s[1]} ${s[2]} ${s[3]},${s[4]}`]);
      const pos = new Vector2(s[3], s[4]);
      let e;
      if (s[0] === 'mm') { e = new InputEventMouseMotion(); e.position = pos; e.global_position = pos; e.button_mask = s[5]; }
      else if (s[0] === 'mb') { e = new InputEventMouseButton(); e.position = pos; e.global_position = pos; e.button_index = s[1]; e.pressed = s[2]; e.button_mask = s[5]; e.factor = 1; }
      else if (s[0] === 'st') { e = new InputEventScreenTouch(); e.index = s[1]; e.pressed = s[2]; e.position = pos; }
      else { e = new InputEventScreenDrag(); e.index = s[1]; e.position = pos; e.relative = new Vector2(20, 20); }
      inject_event(e);
      frames(1);
    });
    input_state.clock = null;
    const want = ref.input.log;
    const n = Math.max(want.length, L.length);
    let first_bad = -1;
    for (let i = 0; i < n; i++) {
      const a = JSON.stringify(L[i] || null), b = JSON.stringify(want[i] || null);
      if (a !== b) { first_bad = i; break; }
    }
    checks++;
    if (first_bad >= 0) {
      fails++;
      log(`FAIL input log differs at entry ${first_bad}`);
      for (let i = Math.max(0, first_bad - 3); i < Math.min(n, first_bad + 6); i++) log(`  ${i}: got ${JSON.stringify(L[i] || null)}  want ${JSON.stringify(want[i] || null)}`);
    } else notes.push(`input log: ${want.length} entries identical`);
  }

  const report = `${checks - fails}/${checks} checks passed, ${fails} failed, ${skipped} text-width checks skipped${text ? '' : ' (no canvas)'}`;
  log(report);
  for (const n of notes) log('  ' + n);
  return { fails, checks, skipped, report, notes };
}

// ------------------------------------------------------------------ JavaScriptCore entry
if (typeof read === 'function' && typeof document === 'undefined') {
  const args = (typeof scriptArgs !== 'undefined') ? scriptArgs : [];
  const ref_path = args[0] || 'web/tests/ref/ui_ref.json';
  const font_dir = args[1] || 'assets/fonts';
  const ref = JSON.parse(read(ref_path));
  const font_bytes = {};
  for (const f of FONT_FILES) font_bytes[f] = read(`${font_dir}/${f}`, 'binary');
  run_ui_tests({ ref, font_bytes, log: print, text: false }).then((r) => {
    if (r.fails) print(`UI TEST FAILED (${r.fails})`);
  }, (e) => { print('ERROR ' + e + '\n' + e.stack); });
}
