// glTF model loader: preloads glbs (async, with progress), then
// GltfModels.make(id) synchronously builds a Node3D tree like Godot's import:
// root Node3D named after the file, one node per glTF node with Godot's names
// (validate_node_name + unique suffixes), MeshInstance3D for mesh nodes, every
// node owned by the root (find_child works), TRS kept so code can rotate
// head / arm_l / leg_r / tail on their pivots.
//
// Packed glbs (web/assets/models, tools/web/pack_assets.py): a quantised mesh
// sits on a child `<name>__mesh` with extras.dequant; that child is folded into
// the named node's MeshInstance3D (its transform becomes the surface matrix)
// and never appears as a node.
//
// Materials: one shared StandardMaterial3D per distinct (texture, settings)
// across all glbs, as Models._share_palette does. Geometry and materials are
// shared by every instance of a model (mesh resources, as in Godot).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Resource, push_warning } from './object.js';
import { Vector3 } from './math.js';
import { Color } from './color.js';
import { Basis, Quaternion } from './transform.js';
import { Texture2D } from './texture.js';
import { Node3D } from './node3d.js';
import { ArrayMesh, MeshInstance3D, BoxMesh, PRIMITIVE_TRIANGLES, PRIMITIVE_LINES, PRIMITIVE_LINE_STRIP, PRIMITIVE_POINTS } from './mesh.js';
import { StandardMaterial3D, SHADING_MODE_UNSHADED, CULL_DISABLED, CULL_BACK, TRANSPARENCY_ALPHA,
  TRANSPARENCY_ALPHA_SCISSOR } from './material.js';

export const MODEL_DIR = 'res://assets/models/';

/** A texture decoded by GLTFLoader (Texture2D interface for both layers). */
export class GltfTexture extends Texture2D {
  constructor(tex, res_path) {
    super();
    this._t = tex;
    this.resource_path = res_path;
  }
  get_width() { const i = this._t.image; return i ? i.width : 0; }
  get_height() { const i = this._t.image; return i ? i.height : 0; }
  _source() { return this._t.image || null; }
  _three() { return this._t; }
}

// ------------------------------------------------------------------ PackedScene
export class PackedScene extends Resource {
  static GEN_EDIT_STATE_DISABLED = 0; static GEN_EDIT_STATE_INSTANCE = 1; static GEN_EDIT_STATE_MAIN = 2;
  static GEN_EDIT_STATE_MAIN_INHERITED = 3;
  constructor(tmpl = null, name = '', path = '') {
    super();
    this._tmpl = tmpl;
    this._name = name;
    this.resource_path = path;
  }
  can_instantiate() { return !!this._tmpl; }
  get_state() { return this; }
  instantiate(_edit_state = 0) {
    if (!this._tmpl) return null;
    const root = new Node3D();
    root.name = this._name;
    root.scene_file_path = this.resource_path;
    const build = (t, parent) => {
      const n = t.mesh ? new MeshInstance3D() : new Node3D();
      n.name = t.name;
      const o = n._obj;
      o.position.set(t.pos.x, t.pos.y, t.pos.z);
      o.rotation.set(t.rot.x, t.rot.y, t.rot.z);
      o.scale.set(t.scale.x, t.scale.y, t.scale.z);
      if (t.mesh) n.mesh = t.mesh;
      parent.add_child(n);
      n.owner = root;
      for (const c of t.children) build(c, n);
    };
    for (const c of this._tmpl.children) build(c, root);
    return root;
  }
}

// ------------------------------------------------------------------ loader state
const _scenes = new Map();        // res path -> PackedScene
const _pending = new Map();       // res path -> Promise
const _textures = new Map();      // texture key -> GltfTexture
const _materials = new Map();     // material key -> StandardMaterial3D
let _loader = null;
function loader() {
  if (_loader) return _loader;
  THREE.Cache.enabled = true;    // the shared palette PNG is fetched once for all glbs
  _loader = new GLTFLoader();
  // Godot ignores KHR_materials_specular; a no-op plugin keeps three.js on MeshStandardMaterial.
  _loader.register(() => ({ name: 'KHR_materials_specular' }));
  return _loader;
}
const INVALID = /[.:@/"%]/g;
const godot_name = (s) => String(s).replace(INVALID, '_');
function fnv(u8) {
  let h = 0x811c9dc5;
  for (let i = 0; i < u8.length; i++) { h ^= u8[i]; h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16) + ':' + u8.length;
}
/** uri against base, normalising ../ (works without a DOM base URL). */
function resolve_url(uri, base) {
  try { return new URL(uri, base).href; } catch (e) { /* relative base */ }
  if (/^[a-z]+:/i.test(uri) || uri.startsWith('/')) return uri;
  const dir = base.endsWith('/') ? base : base.slice(0, base.lastIndexOf('/') + 1);
  const parts = (dir + uri).split('/');
  const out = [];
  for (const p of parts) { if (p === '..' && out.length && out[out.length - 1] !== '..') out.pop(); else if (p !== '.') out.push(p); }
  return out.join('/');
}
const lin2srgb = (x) => (x < 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);

/** Godot's material for a glTF material (+ whether the primitive has COLOR_0). */
async function shared_material(parser, mat_index, three_mat, id) {
  const json = parser.json;
  if (mat_index === undefined) {
    const key = 'default';
    if (!_materials.has(key)) _materials.set(key, new StandardMaterial3D());
    return _materials.get(key);
  }
  const md = json.materials[mat_index];
  const pbr = md.pbrMetallicRoughness || {};
  const bcf = pbr.baseColorFactor || [1, 1, 1, 1];
  let tex_key = '', filter = 3, gtex = null;
  if (pbr.baseColorTexture) {
    const tdef = json.textures[pbr.baseColorTexture.index];
    const src = tdef.source;
    const img = json.images[src];
    if (img.uri) tex_key = 'uri:' + resolve_url(img.uri, parser.options.path || '');
    else if (img.bufferView !== undefined) tex_key = 'bv:' + fnv(new Uint8Array(await parser.getDependency('bufferView', img.bufferView)));
    const smp = tdef.sampler !== undefined ? json.samplers[tdef.sampler] : {};
    const mag = smp.magFilter ?? 9729, min = smp.minFilter ?? 9987;
    const lin = mag !== 9728;
    const mip = min >= 9984;
    filter = mip ? (lin ? 3 : 2) : (lin ? 1 : 0);
    gtex = _textures.get(tex_key);
    if (!gtex && three_mat && three_mat.map) {
      gtex = new GltfTexture(three_mat.map, `${MODEL_DIR}${id}_${img.name || 'texture'}.png`);
      _textures.set(tex_key, gtex);
    }
  }
  const unlit = !!(md.extensions && md.extensions.KHR_materials_unlit);
  const s = {
    tex: tex_key, color: bcf.map(Number), metallic: pbr.metallicFactor ?? 1, roughness: pbr.roughnessFactor ?? 1,
    unlit, double: !!md.doubleSided, alpha: md.alphaMode || 'OPAQUE', cutoff: md.alphaCutoff ?? 0.5, filter,
  };
  const key = JSON.stringify(s);
  let m = _materials.get(key);
  if (!m) {
    m = new StandardMaterial3D();
    m.resource_name = md.name || '';
    m.albedo_color = new Color(lin2srgb(bcf[0]), lin2srgb(bcf[1]), lin2srgb(bcf[2]), bcf[3]);
    if (gtex) m.albedo_texture = gtex;
    m.metallic = s.metallic;
    m.roughness = s.roughness;
    m.cull_mode = s.double ? CULL_DISABLED : CULL_BACK;
    m.texture_filter = filter;
    if (unlit) m.shading_mode = SHADING_MODE_UNSHADED;
    if (s.alpha === 'BLEND') m.transparency = TRANSPARENCY_ALPHA;
    else if (s.alpha === 'MASK') { m.transparency = TRANSPARENCY_ALPHA_SCISSOR; m.alpha_scissor_threshold = s.cutoff; }
    _materials.set(key, m);
  }
  return m;
}
const PRIM = { 0: PRIMITIVE_POINTS, 1: PRIMITIVE_LINES, 3: PRIMITIVE_LINE_STRIP, 4: PRIMITIVE_TRIANGLES };

/** glTF -> template tree {name, pos, rot, scale, mesh, children}. */
async function build_template(gltf, id) {
  const parser = gltf.parser, json = parser.json;
  const scene = json.scenes[json.scene ?? 0];
  // Godot names nodes in glTF index order, unique across the file (_gen_unique_name).
  const used = new Set(), names = new Map();
  json.nodes.forEach((nd, i) => {
    if (nd.extras && nd.extras.dequant) return;
    let base = godot_name(nd.name || (nd.mesh !== undefined ? (json.meshes[nd.mesh].name || 'Mesh') : 'Node'));
    let n = base, k = 1;
    while (used.has(n)) { k++; n = base + k; }
    used.add(n);
    names.set(i, n);
  });
  const mesh_cache = new Map();
  const trs = (nd) => {
    if (nd.matrix) {
      const m = new THREE.Matrix4().fromArray(nd.matrix);
      const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      m.decompose(p, q, s);
      return { pos: new Vector3(p.x, p.y, p.z), q: [q.x, q.y, q.z, q.w], scale: new Vector3(s.x, s.y, s.z) };
    }
    const t = nd.translation || [0, 0, 0], r = nd.rotation || [0, 0, 0, 1], s = nd.scale || [1, 1, 1];
    return { pos: new Vector3(t[0], t[1], t[2]), q: r, scale: new Vector3(s[0], s[1], s[2]) };
  };
  const array_mesh = async (mi, matrix) => {
    const ck = mi + (matrix ? ':' + matrix.elements.join(',') : '');
    if (mesh_cache.has(ck)) return mesh_cache.get(ck);
    const dep = await parser.getDependency('mesh', mi);
    const prims = dep.isMesh ? [dep] : dep.children.filter(c => c.isMesh || c.isLine || c.isPoints);
    const am = new ArrayMesh();
    am.resource_name = json.meshes[mi].name || '';
    for (let k = 0; k < prims.length; k++) {
      const pdef = json.meshes[mi].primitives[k];
      const mat = await shared_material(parser, pdef.material, prims[k].material, id);
      am._add_geometry_surface(prims[k].geometry, mat, matrix, '', PRIM[pdef.mode ?? 4] ?? PRIMITIVE_TRIANGLES);
    }
    mesh_cache.set(ck, am);
    return am;
  };
  const node = async (i) => {
    const nd = json.nodes[i];
    const { pos, q, scale } = trs(nd);
    const rot = new Basis(new Quaternion(q[0], q[1], q[2], q[3])).get_euler();
    const t = { name: names.get(i), pos, rot, scale, mesh: null, children: [] };
    const kids = nd.children || [];
    let mesh_i = nd.mesh, matrix = null, skip = -1;
    if (mesh_i === undefined) {
      for (const k of kids) {
        const c = json.nodes[k];
        if (c.extras && c.extras.dequant && c.mesh !== undefined) {
          mesh_i = c.mesh; skip = k;
          const ct = trs(c);
          matrix = new THREE.Matrix4().compose(new THREE.Vector3(ct.pos.x, ct.pos.y, ct.pos.z),
            new THREE.Quaternion(ct.q[0], ct.q[1], ct.q[2], ct.q[3]), new THREE.Vector3(ct.scale.x, ct.scale.y, ct.scale.z));
          break;
        }
      }
    }
    if (mesh_i !== undefined) t.mesh = await array_mesh(mesh_i, matrix);
    for (const k of kids) if (k !== skip) t.children.push(await node(k));
    return t;
  };
  const root = { name: id, children: [] };
  for (const i of scene.nodes) root.children.push(await node(i));
  return root;
}

async function fetch_bytes(url, on_bytes) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  if (!res.body || !on_bytes) { const b = await res.arrayBuffer(); on_bytes?.(b.byteLength); return b; }
  const reader = res.body.getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); n += value.length; on_bytes(value.length);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out.buffer;
}

/** Parses one glb buffer into a PackedScene registered at `path`. `base` resolves external images. */
export async function parse_glb(buffer, path, base) {
  const id = path.slice(path.lastIndexOf('/') + 1).replace(/\.glb$/, '');
  const gltf = await new Promise((res, rej) => loader().parse(buffer, base, res, rej));
  const tmpl = await build_template(gltf, id);
  const ps = new PackedScene(tmpl, id, path);
  _scenes.set(path, ps);
  return ps;
}

const _base_url = resolve_url('../../', import.meta.url);   // web/
export const GltfModels = {
  /** URL of web/ (manifest urls are relative to it). */
  base_url: _base_url,
  /** Loads glbs. entries: [{path: 'res://assets/models/x.glb', url: 'assets/models/x.glb', bytes}]
   *  (or plain URL strings). on_progress({loaded_bytes, total_bytes, done, total, path}). */
  async preload(entries, on_progress = null, concurrency = 6) {
    const list = entries.map(e => typeof e === 'string'
      ? { path: MODEL_DIR + e.slice(e.lastIndexOf('/') + 1), url: e, bytes: 0 } : e);
    const total_bytes = list.reduce((s, e) => s + (e.bytes || 0), 0);
    let loaded = 0, done = 0;
    const report = (path) => on_progress?.({ loaded_bytes: loaded, total_bytes, done, total: list.length, path });
    const queue = list.slice();
    const worker = async () => {
      while (queue.length) {
        const e = queue.shift();
        try { await this.load(e.path, e.url, (n) => { loaded += n; report(e.path); }); }
        catch (err) { push_warning(`model ${e.path}: ${err.message || err}`); }
        done++;
        report(e.path);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, worker));
  },
  /** Loads the glbs listed in web/assets/manifest.json (boot ones, or the lazy rest with boot = false). */
  async preload_manifest(manifest = 'assets/manifest.json', { boot = true, on_progress = null } = {}) {
    const m = typeof manifest === 'string' ? await (await fetch(resolve_url(manifest, this.base_url))).json() : manifest;
    const entries = Object.entries(m.files).filter(([, f]) => f.type === 'glb' && (boot === null || !!f.boot === boot))
      .map(([path, f]) => ({ path, url: resolve_url(f.url, this.base_url), bytes: f.bytes || 0 }));
    for (const p of Object.keys(m.missing || {})) this.missing.add(p);
    await this.preload(entries, on_progress);
    return m;
  },
  /** Loads one glb (shared promise per path). */
  load(path, url, on_bytes = null) {
    if (_scenes.has(path)) return Promise.resolve(_scenes.get(path));
    if (_pending.has(path)) return _pending.get(path);
    const abs = resolve_url(url, this.base_url);
    const base = abs.slice(0, abs.lastIndexOf('/') + 1);
    const p = fetch_bytes(abs, on_bytes).then(buf => parse_glb(buf, path, base)).finally(() => _pending.delete(path));
    _pending.set(path, p);
    return p;
  },
  missing: new Set(),
  /** The PackedScene for a res:// path (null if not loaded). resources.js: load()/exists() of glbs. */
  get_scene(path) { return _scenes.get(path) ?? null; },
  has(path) { return _scenes.has(path); },
  exists(id) { return _scenes.has(MODEL_DIR + id + '.glb'); },
  loaded_paths() { return [..._scenes.keys()]; },
  /** Models.make(id): the model, or a coloured box when the glb is missing. */
  make(id, fallback_size = new Vector3(0.6, 0.6, 0.6), fallback_color = Color.HOT_PINK) {
    const ps = _scenes.get(MODEL_DIR + id + '.glb');
    if (ps) { const n = ps.instantiate(); n.name = id; return n; }
    const root = new Node3D();
    root.name = id;
    const mi = new MeshInstance3D();
    const bm = new BoxMesh();
    bm.size = fallback_size;
    const mat = new StandardMaterial3D();
    mat.albedo_color = fallback_color;
    bm.material = mat;
    mi.mesh = bm;
    mi.position = new Vector3(0, fallback_size.y * 0.5, 0);
    root.add_child(mi);
    return root;
  },
  /** Shared materials and textures (stats / debugging). */
  _materials, _textures,
};
