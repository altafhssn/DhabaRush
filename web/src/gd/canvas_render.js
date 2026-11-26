// The Canvas2D renderer for every CanvasItem: render_canvas(viewport, ctx).
//
// Per frame: pending queue_redraw()s are rebuilt, then the tree is walked
// once. The root canvas is layer 0; each CanvasLayer is its own canvas,
// drawn in (layer, tree) order. Inside a canvas, items are drawn in tree
// order sorted by their absolute z (z_index summed through z_as_relative),
// with show_behind_parent children before their parent. Each item draws with
// its global transform (Controls snapped to whole pixels), the modulate it
// inherits times its self_modulate, and the clip rect of every clipping
// ancestor (clip_contents / clip_text: an axis-aligned rect in device pixels,
// as Godot's final_clip_rect). clip_children renders the subtree offscreen and
// masks it with the parent's own drawing.
//
// Materials: CanvasItemMaterial ADD / MUL / SUB map to composite modes;
// PREMULT_ALPHA draws normally (canvas-backed textures already hold straight
// alpha). The two canvas_item shaders the game uses are hand-ported:
// ui_pattern's premultiplied blit = a plain texture draw, fx_shine's pill
// sweep = a rounded-rect clip filled with a linear gradient whose stops follow
// the shader's smoothstep band (max'ed with the whiten flash).
import { m_mul, M_IDENT, redraw_queue, canvas_roots, canvas_layers, OP_RECT, OP_CIRCLE, OP_LINE, OP_POLYLINE, OP_POLYGON, OP_STYLE, OP_TEXTURE,
  OP_XFORM, OP_MULTILINE, OP_DASHED, Transform2D } from './canvas_item.js';
import { OP_TEXT, letter_spacing_supported, measure_raw, graphemes } from './text.js';

const HAS_PATH2D = typeof Path2D !== 'undefined';

/** Hooks other layers fill (canvas_wire.js): draw_shader(mat, ctx, rect{x,y,w,h}, src, modulate) -> handled. */
export const canvas_hooks = { draw_shader: null };
if (typeof document !== 'undefined') {
  // SubViewport / Label3D / material.js wiring (three.js modules): see canvas_wire.js.
  import('./canvas_wire.js').catch((e) => console.error('canvas_wire', e));
}
let _warned_shader = new Set();

// ------------------------------------------------------------------ colours
function css_mod(c, mod, white) {
  if (white) return c._css || (c._css = c.css());
  const r = Math.round(Math.min(1, Math.max(0, c.r * mod.r)) * 255);
  const g = Math.round(Math.min(1, Math.max(0, c.g * mod.g)) * 255);
  const b = Math.round(Math.min(1, Math.max(0, c.b * mod.b)) * 255);
  return `rgba(${r},${g},${b},${Math.min(1, Math.max(0, c.a))})`;
}
const mod_mul = (a, b) => ({ r: a.r * b.r, g: a.g * b.g, b: a.b * b.b, a: a.a * b.a });
const WHITE = { r: 1, g: 1, b: 1, a: 1 };

// ------------------------------------------------------------------ offscreen pool
const _pool = [];
function get_canvas(w, h) {
  let c = _pool.pop();
  if (!c) {
    if (typeof document !== 'undefined') c = document.createElement('canvas');
    else if (typeof OffscreenCanvas !== 'undefined') c = new OffscreenCanvas(1, 1);
    else return null;
  }
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  const x = c.getContext('2d');
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.globalAlpha = 1;
  x.globalCompositeOperation = 'source-over';
  x.clearRect(0, 0, w, h);
  return c;
}
function put_canvas(c) { if (c && _pool.length < 8) _pool.push(c); }

// Tinted texture copies (modulate with RGB != 1), keyed per texture.
const _tints = new WeakMap();
function tinted(img, key_obj, version, r, g, b) {
  let m = _tints.get(key_obj);
  if (!m) { m = new Map(); _tints.set(key_obj, m); }
  const k = `${version}|${Math.round(r * 255)}|${Math.round(g * 255)}|${Math.round(b * 255)}`;
  let c = m.get(k);
  if (c) return c;
  if (m.size > 16) m.clear();
  const w = img.width || img.naturalWidth || 1, h = img.height || img.naturalHeight || 1;
  c = typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(w, h);
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  x.globalCompositeOperation = 'multiply';
  x.fillStyle = `rgb(${Math.round(Math.min(1, r) * 255)},${Math.round(Math.min(1, g) * 255)},${Math.round(Math.min(1, b) * 255)})`;
  x.fillRect(0, 0, w, h);
  x.globalCompositeOperation = 'destination-in';
  x.drawImage(img, 0, 0);
  m.set(k, c);
  return c;
}

// ------------------------------------------------------------------ paths
function poly_path(pts, closed = true) {
  if (HAS_PATH2D) {
    const p = new Path2D();
    p.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i], pts[i + 1]);
    if (closed) p.closePath();
    return p;
  }
  return pts;
}
function trace(ctx, pts, closed = true) {
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  if (closed) ctx.closePath();
}

// ------------------------------------------------------------------ the frame
/** Draws every CanvasItem under `viewport` into `ctx`.
 *  opts.scale: canvas units -> pixels (default viewport._scale);
 *  opts.clear: clear first (default true). */
export function render_canvas(viewport, ctx, opts = {}) {
  flush_redraws();
  const scale = opts.scale ?? viewport._scale ?? 1;
  const W = ctx.canvas.width, H = ctx.canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (opts.clear !== false) ctx.clearRect(0, 0, W, H);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const base = [scale, 0, 0, scale, 0, 0];
  const ct = viewport.canvas_transform;
  const root_m = ct ? m_mul(base, [ct.x.x, ct.x.y, ct.y.x, ct.y.y, ct.origin.x, ct.origin.y]) : base;
  const layers = [];
  let order = 0;
  const new_layer = (node, layer, m, visible) => {
    const L = { node, layer, order: order++, m, visible, entries: [], seq: 0 };
    layers.push(L);
    return L;
  };
  const by_node = new Map();
  by_node.set(viewport, new_layer(viewport, 0, root_m, true));
  for (const cl of canvas_layers) {
    if (cl._freed || !cl._tree || owner_of(cl).vp !== viewport) continue;
    by_node.set(cl, new_layer(cl, cl._layer, m_mul(base, cl._layer_m()), cl._visible));
  }
  // Layers with the same number keep tree order.
  const lkeys = new Map();
  for (const L of layers) lkeys.set(L, L.node === viewport ? [] : tree_key(L.node));
  layers.sort((a, b) => (a.layer - b.layer) || (a.node === viewport ? -1 : b.node === viewport ? 1 : cmp_keys(lkeys.get(a), lkeys.get(b))));
  const roots = [];
  for (const r of canvas_roots) {
    if (r._freed || !r._tree) continue;
    const o = owner_of(r);
    if (o.vp !== viewport) continue;
    const L = by_node.get(o.layer || viewport);
    if (L) roots.push({ r, L, key: tree_key(r) });
  }
  roots.sort((a, b) => cmp_keys(a.key, b.key));
  const st = { W, H, scale, base, stats: { items: 0, cmds: 0 } };
  for (const { r, L } of roots) visit_item(r, L, null, st, L.entries);
  const R = { ctx, font: '', ls: 0, scale, W, H, stats: st.stats };
  for (const L of layers) {
    if (!L.visible || !L.entries.length) continue;
    L.entries.sort((a, b) => (a.z - b.z) || (a.seq - b.seq));
    draw_entries(R, L.entries, 0, 0);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  return st.stats;
}

/** SubViewport.render_2d hook (subviewport.js): draws the SubViewport's CanvasItems
 *  over what it already holds. Wire it once: SubViewport.render_2d = render_subviewport_2d. */
export function render_subviewport_2d(svp, canvas) {
  const ctx = canvas.getContext('2d');
  const stats = render_canvas(svp, ctx, { scale: 1, clear: false });
  return stats.items > 0;
}

/** Rebuilds every item that called queue_redraw() (Godot runs these from the message queue). */
export function flush_redraws() {
  for (let guard = 0; guard < 8 && redraw_queue.size; guard++) {
    const list = [...redraw_queue];
    redraw_queue.clear();
    for (const it of list) {
      if (it._freed || !it._tree) { it.__rdirty = false; continue; }
      it._redraw();
    }
  }
}

/** The viewport and CanvasLayer a node draws in. */
function owner_of(n) {
  let layer = null;
  for (let p = n._parent; p; p = p._parent) {
    if (p.is_viewport) return { vp: p, layer };
    if (p.is_canvas_layer && !layer) layer = p;
  }
  return { vp: null, layer };
}
function tree_key(n) {
  const k = [];
  for (let c = n; c._parent; c = c._parent) {
    k.push(c._parent._children.indexOf(c));
    if (c._parent.is_viewport) break;
  }
  return k.reverse();
}
function cmp_keys(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

function clip_aabb(m, r) {
  const xs = [], ys = [];
  for (const [x, y] of [[r[0], r[1]], [r[0] + r[2], r[1]], [r[0], r[1] + r[3]], [r[0] + r[2], r[1] + r[3]]]) {
    xs.push(m[0] * x + m[2] * y + m[4]);
    ys.push(m[1] * x + m[3] * y + m[5]);
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
function clip_and(a, b) {
  if (!a) return b;
  return [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
}

function visit_item(item, L, pst, st, out) {
  if (!item._visible) return;
  const local = item.is_control ? item._render_m() : item._local_m();
  const m = m_mul(pst ? pst.m : L.m, local);
  const mm = item._modulate;
  const pmod = pst ? pst.mod : WHITE;
  const mod = (mm.r === 1 && mm.g === 1 && mm.b === 1 && mm.a === 1) ? pmod : mod_mul(pmod, mm);
  let z = item._z_index;
  if (item.z_as_relative && pst) z += pst.z;
  if (z < -4096) z = -4096; else if (z > 4096) z = 4096;
  let clip = pst ? pst.clip : null;
  const cr = item._clip_rect ? item._clip_rect() : null;
  if (cr) clip = clip_and(clip, clip_aabb(m, cr));
  const sm = item._self_modulate;
  const smod = (sm.r === 1 && sm.g === 1 && sm.b === 1 && sm.a === 1) ? mod : mod_mul(mod, sm);
  const me = { m, mod, z, clip };
  const entry = item._cmds.length ? { item, m, mod: smod, z, clip, seq: L.seq++, mat: item._effective_material() } : null;
  if (item._clip_children && item._clip_children !== 0) {
    // Subtree rendered offscreen and masked by this item's own drawing.
    const kids = [];
    const sub = { m, mod, z, clip: null };
    const tmpL = { m: L.m, entries: kids, seq: 0 };
    for (const c of item._children) {
      if (!c.is_canvas_item) continue;
      if (c._top_level) visit_item(c, L, null, st, out);
      else visit_item(c, tmpL, sub, st, kids);
    }
    kids.sort((a, b) => (a.z - b.z) || (a.seq - b.seq));
    out.push({ item, m, mod: smod, z, clip, seq: L.seq++, mat: item._effective_material(), group: item._clip_children, kids,
      own: !!entry, rect: item.is_control ? [0, 0, item._size_cache.x, item._size_cache.y] : null });
    return;
  }
  for (const c of item._children) if (c.is_canvas_item && c.show_behind_parent && !c._top_level) visit_item(c, L, me, st, out);
  if (entry) out.push(entry);
  for (const c of item._children) {
    if (!c.is_canvas_item) continue;
    if (c._top_level) visit_item(c, L, null, st, out);
    else if (!c.show_behind_parent) visit_item(c, L, me, st, out);
  }
}

// ------------------------------------------------------------------ drawing
function apply_clip(R, clip, ox, oy) {
  const ctx = R.ctx;
  if (R.clip === clip) return;
  if (R.clip) ctx.restore();
  R.clip = clip;
  R.font = '';
  R.ls = -1;
  if (clip) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    const x0 = Math.floor(clip[0] - ox + 1e-4), y0 = Math.floor(clip[1] - oy + 1e-4);
    const x1 = Math.ceil(clip[2] - ox - 1e-4), y1 = Math.ceil(clip[3] - oy - 1e-4);
    ctx.rect(x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
    ctx.clip();
    R.font = '';
  }
}

function draw_entries(R, entries, ox, oy) {
  R.clip = null;
  for (const e of entries) {
    if (e.clip && (e.clip[2] <= e.clip[0] || e.clip[3] <= e.clip[1])) continue;
    apply_clip(R, e.clip, ox, oy);
    if (e.group) draw_group(R, e, ox, oy);
    else draw_item(R, e, ox, oy);
  }
  if (R.clip) { R.ctx.restore(); R.clip = null; R.font = ''; R.ls = -1; }
}

function draw_group(R, e, ox, oy) {
  const ctx = R.ctx;
  const W = R.ctx.canvas.width, H = R.ctx.canvas.height;
  let bb = e.rect ? clip_aabb(e.m, e.rect) : [0, 0, W, H];
  bb = [Math.max(0, Math.floor(bb[0] - ox) - 2), Math.max(0, Math.floor(bb[1] - oy) - 2), Math.min(W, Math.ceil(bb[2] - ox) + 2), Math.min(H, Math.ceil(bb[3] - oy) + 2)];
  const w = bb[2] - bb[0], h = bb[3] - bb[1];
  if (w <= 0 || h <= 0) return;
  const A = get_canvas(w, h), B = get_canvas(w, h);
  if (!A || !B) { if (e.own) draw_item(R, e, ox, oy); return; }
  const ax = A.getContext('2d'), bx = B.getContext('2d');
  const sub_ox = ox + bb[0], sub_oy = oy + bb[1];
  const RA = { ctx: ax, font: '', ls: 0, scale: R.scale, stats: R.stats };
  if (e.own) draw_item(RA, Object.assign({}, e, { clip: null }), sub_ox, sub_oy);
  const RB = { ctx: bx, font: '', ls: 0, scale: R.scale, stats: R.stats };
  draw_entries(RB, e.kids, sub_ox, sub_oy);
  bx.setTransform(1, 0, 0, 1, 0, 0);
  bx.globalAlpha = 1;
  bx.globalCompositeOperation = 'destination-in';
  bx.drawImage(A, 0, 0);
  bx.globalCompositeOperation = 'source-over';
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  if (e.group === 2 && e.own) ctx.drawImage(A, bb[0], bb[1]);
  ctx.drawImage(B, bb[0], bb[1]);
  R.font = '';
  put_canvas(A); put_canvas(B);
}

function shader_kind(mat) {
  if (!mat) return null;
  if (mat.blend_mode !== undefined) {
    switch (mat.blend_mode) {
      case 1: return 'add';
      case 2: return 'sub';
      case 3: return 'mul';
      default: return null;
    }
  }
  const code = mat.shader && mat.shader.code;
  if (!code) return null;
  if (mat._gd2d_kind !== undefined && mat._gd2d_code === code) return mat._gd2d_kind;
  let k = null;
  if (code.includes('band_pos') && code.includes('rr_sdf')) k = 'shine';
  else if (code.includes('blend_premul_alpha')) k = null;
  else if (code.includes('canvas_item')) {
    if (!_warned_shader.has(code)) { _warned_shader.add(code); console.warn('canvas_item shader not ported; drawn without it'); }
  }
  mat._gd2d_kind = k;
  mat._gd2d_code = code;
  return k;
}
function sparam(mat, name, def) {
  let v = null;
  try { v = mat.get_shader_parameter ? mat.get_shader_parameter(name) : null; } catch (e) { v = null; }
  return v === null || v === undefined ? def : v;
}

function draw_item(R, e, ox, oy) {
  const ctx = R.ctx;
  const m = e.m;
  const base = [m[0], m[1], m[2], m[3], m[4] - ox, m[5] - oy];
  let cur = base;
  ctx.setTransform(base[0], base[1], base[2], base[3], base[4], base[5]);
  let sc = Math.sqrt(Math.abs(base[0] * base[3] - base[1] * base[2])) || 1;
  const mod = e.mod;
  const white = mod.r === 1 && mod.g === 1 && mod.b === 1;
  ctx.globalAlpha = Math.max(0, Math.min(1, mod.a));
  const kind = shader_kind(e.mat);
  ctx.globalCompositeOperation = kind === 'add' ? 'lighter' : kind === 'mul' ? 'multiply' : kind === 'sub' ? 'difference' : 'source-over';
  const smooth = e.item.texture_filter !== 1 && e.item.texture_filter !== 3;
  if (ctx.imageSmoothingEnabled !== smooth) ctx.imageSmoothingEnabled = smooth;
  const cmds = e.item._cmds;
  R.stats.items++;
  for (let i = 0; i < cmds.length; i++) {
    const c = cmds[i];
    R.stats.cmds++;
    switch (c.op) {
      case OP_XFORM: {
        cur = c.m ? m_mul(base, c.m) : base;
        ctx.setTransform(cur[0], cur[1], cur[2], cur[3], cur[4], cur[5]);
        sc = Math.sqrt(Math.abs(cur[0] * cur[3] - cur[1] * cur[2])) || 1;
        break;
      }
      case OP_RECT: {
        const col = css_mod(c.c, mod, white);
        if (c.f) { ctx.fillStyle = col; ctx.fillRect(c.x, c.y, c.wd, c.ht); }
        else {
          ctx.strokeStyle = col;
          ctx.lineWidth = c.w > 0 ? c.w : 1 / sc;
          ctx.lineJoin = 'miter';
          ctx.strokeRect(c.x, c.y, c.wd, c.ht);
        }
        break;
      }
      case OP_CIRCLE: {
        if (c.r <= 0) break;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
        const col = css_mod(c.c, mod, white);
        if (c.f) { ctx.fillStyle = col; ctx.fill(); }
        else { ctx.strokeStyle = col; ctx.lineWidth = c.w > 0 ? c.w : 1 / sc; ctx.stroke(); }
        break;
      }
      case OP_LINE: {
        ctx.beginPath();
        ctx.moveTo(c.p[0], c.p[1]);
        ctx.lineTo(c.p[2], c.p[3]);
        ctx.strokeStyle = css_mod(c.c, mod, white);
        ctx.lineWidth = c.w > 0 ? c.w : 1 / sc;
        ctx.lineCap = 'butt';
        ctx.stroke();
        break;
      }
      case OP_MULTILINE: case OP_DASHED: {
        const p = c.p;
        ctx.lineWidth = c.w > 0 ? c.w : 1 / sc;
        ctx.lineCap = 'butt';
        if (!c.cs) {
          ctx.beginPath();
          for (let k = 0; k + 3 < p.length; k += 4) { ctx.moveTo(p[k], p[k + 1]); ctx.lineTo(p[k + 2], p[k + 3]); }
          ctx.strokeStyle = css_mod(c.c, mod, white);
          ctx.stroke();
        } else {
          for (let k = 0, s = 0; k + 3 < p.length; k += 4, s++) {
            ctx.beginPath(); ctx.moveTo(p[k], p[k + 1]); ctx.lineTo(p[k + 2], p[k + 3]);
            ctx.strokeStyle = css_mod(c.cs[s] || c.c, mod, white);
            ctx.stroke();
          }
        }
        break;
      }
      case OP_POLYLINE: {
        const p = c.p;
        ctx.lineWidth = c.w > 0 ? c.w : 1 / sc;
        ctx.lineJoin = c.join || 'round';
        ctx.lineCap = c.cap || 'butt';
        if (!c.cs) {
          ctx.beginPath();
          trace(ctx, p, !!c.closed);
          ctx.strokeStyle = css_mod(c.c, mod, white);
          ctx.stroke();
        } else {
          for (let k = 0; k + 3 < p.length; k += 2) {
            const c0 = c.cs[k / 2] || c.c, c1 = c.cs[k / 2 + 1] || c0;
            ctx.beginPath(); ctx.moveTo(p[k], p[k + 1]); ctx.lineTo(p[k + 2], p[k + 3]);
            if (c0 === c1 || (c0.r === c1.r && c0.g === c1.g && c0.b === c1.b && c0.a === c1.a)) ctx.strokeStyle = css_mod(c0, mod, white);
            else {
              const g = ctx.createLinearGradient(p[k], p[k + 1], p[k + 2], p[k + 3]);
              g.addColorStop(0, css_mod(c0, mod, white));
              g.addColorStop(1, css_mod(c1, mod, white));
              ctx.strokeStyle = g;
            }
            ctx.stroke();
          }
        }
        break;
      }
      case OP_POLYGON: {
        if (c.tex && c.uv) { draw_textured_polygon(ctx, c, mod, white); break; }
        ctx.fillStyle = css_mod(c.c, mod, white);
        if (HAS_PATH2D) ctx.fill(c._path || (c._path = poly_path(c.p)));
        else { ctx.beginPath(); trace(ctx, c.p); ctx.fill(); }
        break;
      }
      case OP_STYLE: draw_style(R, c, mod, white, sc, cur); break;
      case OP_TEXTURE: {
        if (e.mat && e.mat._shader && canvas_hooks.draw_shader && !c.nine) {
          const src = tex_source(c.tex);
          const tm = c.c;
          const m4 = { r: tm.r * mod.r, g: tm.g * mod.g, b: tm.b * mod.b, a: tm.a * mod.a };
          const prev = ctx.globalAlpha;
          ctx.globalAlpha = 1;
          const done = canvas_hooks.draw_shader(e.mat, ctx, { x: c.d[0], y: c.d[1], w: c.d[2], h: c.d[3] }, src ? src.img : null, m4);
          ctx.globalAlpha = prev;
          if (done) break;
        }
        if (kind === 'shine') draw_shine(ctx, c, e.mat);
        else draw_texture(ctx, c, mod, white);
        break;
      }
      case OP_TEXT: draw_text(R, c, mod, white); break;
    }
  }
  ctx.globalCompositeOperation = 'source-over';
}

function draw_style(R, c, mod, white, sc, cur) {
  const ctx = R.ctx;
  if (c.shadow) {
    const s = c.shadow;
    const OFF = 100000;
    ctx.save();
    ctx.setTransform(cur[0], cur[1], cur[2], cur[3], cur[4] - OFF, cur[5]);
    ctx.shadowOffsetX = OFF;
    ctx.shadowOffsetY = 0;
    ctx.shadowBlur = Math.max(0, s.blur * sc);
    ctx.shadowColor = css_mod(s.c, mod, white);
    ctx.fillStyle = '#000';
    if (HAS_PATH2D) ctx.fill(s._path || (s._path = poly_path(s.pts)));
    else { ctx.beginPath(); trace(ctx, s.pts); ctx.fill(); }
    ctx.restore();
    R.font = '';
    R.ls = -1;
  }
  const outer = HAS_PATH2D ? (c._po || (c._po = poly_path(c.outer))) : null;
  if (c.bc) {
    const inner_same = c.inner === c.outer;
    if (c.bg && c.bg.a >= 1 && c.bc.a > 0) {
      ctx.fillStyle = css_mod(c.bc, mod, white);
      if (outer) ctx.fill(outer); else { ctx.beginPath(); trace(ctx, c.outer); ctx.fill(); }
    } else if (c.bc.a > 0 && !inner_same) {
      ctx.fillStyle = css_mod(c.bc, mod, white);
      if (HAS_PATH2D) {
        if (!c._ring) { c._ring = new Path2D(); c._ring.addPath(outer); c._ring.addPath(poly_path(c.inner)); }
        ctx.fill(c._ring, 'evenodd');
      } else { ctx.beginPath(); trace(ctx, c.outer); trace(ctx, c.inner); ctx.fill('evenodd'); }
    }
  }
  if (c.bg && c.bg.a > 0) {
    ctx.fillStyle = css_mod(c.bg, mod, white);
    if (c.inner === c.outer || !c.inner) { if (outer) ctx.fill(outer); else { ctx.beginPath(); trace(ctx, c.outer); ctx.fill(); } }
    else if (HAS_PATH2D) ctx.fill(c._pi || (c._pi = poly_path(c.inner)));
    else { ctx.beginPath(); trace(ctx, c.inner); ctx.fill(); }
  }
}

function tex_source(tex) {
  // AtlasTexture-like: {atlas, region}
  if (tex && tex.atlas && tex.region && !tex._source_own) {
    const img = tex.atlas._source ? tex.atlas._source() : null;
    const r = tex.region;
    return { img, sx: r.position.x, sy: r.position.y, sw: r.size.x, sh: r.size.y, key: tex.atlas, ver: tex.atlas._version || 0 };
  }
  const img = tex && tex._source ? tex._source() : null;
  if (!img) return null;
  const s = tex.get_size ? tex.get_size() : { x: img.width, y: img.height };
  return { img, sx: 0, sy: 0, sw: s.x, sh: s.y, key: tex, ver: tex._version || 0 };
}

function draw_texture(ctx, c, mod, white) {
  const src = tex_source(c.tex);
  if (!src || !src.img) return;
  let img = src.img;
  const tm = c.c;
  const r = tm.r * (white ? 1 : mod.r), g = tm.g * (white ? 1 : mod.g), b = tm.b * (white ? 1 : mod.b);
  const alpha_before = ctx.globalAlpha;
  if (tm.a !== 1) ctx.globalAlpha = Math.max(0, Math.min(1, alpha_before * tm.a));
  if (r !== 1 || g !== 1 || b !== 1) img = tinted(img, src.key, src.ver, r, g, b);
  // source rect in image pixels (textures may be backed by a larger canvas: scale to it)
  const iw = img.width || img.naturalWidth, ih = img.height || img.naturalHeight;
  const tsx = src.key && src.key.get_size ? src.key.get_size() : { x: iw, y: ih };
  const kx = iw / (tsx.x || iw), ky = ih / (tsx.y || ih);
  let sx = src.sx, sy = src.sy, sw = src.sw, sh = src.sh;
  if (c.s) { sx += c.s[0]; sy += c.s[1]; sw = c.s[2]; sh = c.s[3]; }
  let [dx, dy, dw, dh] = c.d;
  if (c.nine) { draw_nine(ctx, img, c, sx * kx, sy * ky, sw * kx, sh * ky, kx, ky); ctx.globalAlpha = alpha_before; return; }
  const flip_x = dw < 0, flip_y = dh < 0;
  if (flip_x || flip_y) {
    ctx.save();
    ctx.translate(flip_x ? dx * 2 - dw : 0, flip_y ? dy * 2 - dh : 0);
    ctx.scale(flip_x ? -1 : 1, flip_y ? -1 : 1);
    if (flip_x) dw = -dw;
    if (flip_y) dh = -dh;
  }
  if (c.tile) {
    const pat = ctx.createPattern(img, 'repeat');
    if (pat) {
      ctx.save();
      ctx.translate(dx, dy);
      if (kx !== 1 || ky !== 1) ctx.scale(1 / kx, 1 / ky);
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, dw * kx, dh * ky);
      ctx.restore();
    }
  } else if (sw > 0 && sh > 0 && dw !== 0 && dh !== 0) {
    ctx.drawImage(img, sx * kx, sy * ky, sw * kx, sh * ky, dx, dy, dw, dh);
  }
  if (flip_x || flip_y) ctx.restore();
  ctx.globalAlpha = alpha_before;
}

function draw_nine(ctx, img, c, sx, sy, sw, sh, kx, ky) {
  const [l, t, r, b] = c.nine;
  const [dx, dy, dw, dh] = c.d;
  const L = l * kx, T = t * ky, Rr = r * kx, B = b * ky;
  const cols = [[sx, L, dx, l], [sx + L, sw - L - Rr, dx + l, dw - l - r], [sx + sw - Rr, Rr, dx + dw - r, r]];
  const rows = [[sy, T, dy, t], [sy + T, sh - T - B, dy + t, dh - t - b], [sy + sh - B, B, dy + dh - b, b]];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
    if (i === 1 && j === 1 && !c.center) continue;
    const C = cols[i], Rw = rows[j];
    if (C[1] <= 0 || Rw[1] <= 0 || C[3] <= 0 || Rw[3] <= 0) continue;
    ctx.drawImage(img, C[0], Rw[0], C[1], Rw[1], C[2], Rw[2], C[3], Rw[3]);
  }
}

function draw_textured_polygon(ctx, c, mod, white) {
  const src = tex_source(c.tex);
  if (!src || !src.img) return;
  const p = c.p, uv = c.uv;
  ctx.save();
  ctx.beginPath();
  trace(ctx, p);
  ctx.clip();
  // Affine map from the first triangle's UVs (pixels) to its points.
  const [x0, y0, x1, y1, x2, y2] = [p[0], p[1], p[2], p[3], p[4], p[5]];
  const [u0, v0, u1, v1, u2, v2] = [uv[0], uv[1], uv[2], uv[3], uv[4], uv[5]];
  const det = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
  if (Math.abs(det) > 1e-9) {
    const a = ((x1 - x0) * (v2 - v0) - (x2 - x0) * (v1 - v0)) / det;
    const b2 = ((y1 - y0) * (v2 - v0) - (y2 - y0) * (v1 - v0)) / det;
    const c2 = ((x2 - x0) * (u1 - u0) - (x1 - x0) * (u2 - u0)) / det;
    const d2 = ((y2 - y0) * (u1 - u0) - (y1 - y0) * (u2 - u0)) / det;
    const e2 = x0 - a * u0 - c2 * v0, f2 = y0 - b2 * u0 - d2 * v0;
    ctx.transform(a, b2, c2, d2, e2, f2);
    ctx.drawImage(src.img, 0, 0);
  }
  ctx.restore();
}

function smoothstep(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
/** fx_shine.gd's canvas_item shader on Canvas2D. */
function draw_shine(ctx, c, mat) {
  const rs = sparam(mat, 'rect_size', { x: 100, y: 40 });
  const W = rs.x, H = rs.y;
  if (W <= 0 || H <= 0) return;
  const radius = Math.max(0, Math.min(sparam(mat, 'radius', 20), Math.min(W, H) * 0.5));
  const band_pos = sparam(mat, 'band_pos', -1);
  const band_width = sparam(mat, 'band_width', 0.3);
  const skew = sparam(mat, 'skew', 0.364);
  const band_alpha = sparam(mat, 'band_alpha', 0.8);
  const whiten = sparam(mat, 'whiten', 0);
  const [dx, dy, dw, dh] = c.d;
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = 1;   // the shader writes COLOR: modulate does not reach it
  ctx.save();
  ctx.translate(dx, dy);
  ctx.scale(dw / W, dh / H);
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(0, 0, W, H, radius);
  else ctx.rect(0, 0, W, H);
  ctx.clip();
  const hw = band_width * 0.5;
  const umax_shape = 1 + Math.max(0, skew) * H / Math.max(W, 1);
  const umin = Math.min(0, band_pos - hw) - 0.01, umax = Math.max(umax_shape, band_pos + hw) + 0.01;
  const k = W / (1 + skew * skew);
  const g = ctx.createLinearGradient(umin * k, umin * k * skew, umax * k, umax * k * skew);
  const stops = new Set([umin, umax]);
  for (const f of [0, 0.6, 0.7, 0.8, 0.9, 1.0]) { stops.add(band_pos - hw * f); stops.add(band_pos + hw * f); }
  for (const u of [...stops].sort((a, b) => a - b)) {
    if (u < umin || u > umax) continue;
    const bnd = 1 - smoothstep(hw * 0.6, hw, Math.abs(u - band_pos));
    const a = Math.max(bnd * band_alpha, whiten);
    g.addColorStop((u - umin) / (umax - umin), `rgba(255,255,255,${Math.max(0, Math.min(1, a))})`);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  ctx.globalAlpha = prev;
}

function draw_text(R, c, mod, white) {
  const ctx = R.ctx;
  if (R.font !== c.f) { ctx.font = c.f; R.font = c.f; }
  const lsok = letter_spacing_supported(ctx);
  const ls = c.ls || 0;
  if (lsok && R.ls !== ls) { ctx.letterSpacing = ls + 'px'; R.ls = ls; }
  const col = css_mod(c.c, mod, white);
  let x = c.x, y = c.y;
  const skewed = !!c.k;
  if (skewed) { ctx.save(); ctx.translate(x, y); ctx.transform(1, 0, -c.k, 1, 0, 0); x = 0; y = 0; }
  const put = (t, px) => {
    if (c.o > 0) {
      ctx.strokeStyle = col;
      ctx.lineWidth = c.o;
      ctx.lineJoin = 'round';
      ctx.strokeText(t, px, y);
    } else {
      ctx.fillStyle = col;
      ctx.fillText(t, px, y);
    }
  };
  if (ls && !lsok) {
    // Per-cluster placement when ctx.letterSpacing is missing.
    let px = x;
    for (const [a, b] of graphemes(c.s)) {
      const ch = c.s.slice(a, b);
      put(ch, px);
      px += measure_raw(c.f, ch, 0, 0) + ls;
    }
  } else put(c.s, x);
  if (skewed) { ctx.restore(); R.font = ''; R.ls = -1; }
}

export { Transform2D };
