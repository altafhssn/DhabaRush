// Port of scripts/world/models.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  RefCounted, Node3D, MeshInstance3D, BoxMesh, CylinderMesh, BoxShape3D, CollisionShape3D, Area3D,
  StandardMaterial3D, BaseMaterial3D, CompressedTexture2D, GeometryInstance3D, ResourceLoader, FileAccess,
  Vector3, Color, load, dhas, dclear, eq, fmt, str, int,
} from '../../gd/index.js';

/** Loads Blender-exported .glb models from res://assets/models/.
 *  Falls back to a coloured box so the game runs before an asset exists. */

const DIR = 'res://assets/models/';
// web: @GlobalScope.PROPERTY_USAGE_STORAGE (2) is not in the runtime barrel yet; only _mat_key reads it,
// and _mat_key never runs on the web (_share_palette is a no-op).
const PROPERTY_USAGE_STORAGE = 2;

export class Models extends RefCounted {
  static DIR = DIR;

  static _cache = {};
  /** Palette material sharing (build optimisation, docs/optimise/report.md):
   *  every glb comes with its own copy of the same palette atlas
   *  (<id>_palette.png, one atlas from tools/blender/build_assets.py) and so its
   *  own material. The first time a model is made, its palette materials are
   *  swapped, in the shared mesh resources, for ONE material per distinct set of
   *  material settings and imported atlas data (_tex_storage): the renderer
   *  switches materials far less often and the duplicate atlases are freed.
   *  Same imported texture bytes, same settings: same pixels. */
  static _shared_mats = new Map();
  static _shared_done = {};
  /** Material instance id -> its shared material, for the model being shared
   *  (a glb's meshes all use the same palette material: one key per model). */
  static _seen = new Map();


  static make(id, fallback_size = new Vector3(0.6, 0.6, 0.6), fallback_color = Color.HOT_PINK) {
    if (!dhas(Models._cache, id)) {
      const path = DIR + id + '.glb';
      Models._cache[id] = ResourceLoader.exists(path) ? load(path) : null;
    }
    const ps = Models._cache[id];
    if (ps != null) {
      const n = ps.instantiate();
      n.name = id;
      if (!dhas(Models._shared_done, id)) {
        Models._shared_done[id] = true;
        Models._share_palette(n);
        dclear(Models._seen);
      }
      return n;
    }
    const root = new Node3D();
    root.name = id;
    const mi = new MeshInstance3D();
    const bm = new BoxMesh();
    bm.size = fallback_size;
    const mat = new StandardMaterial3D();
    mat.albedo_color = fallback_color;
    bm.material = mat;
    mi.mesh = bm;
    mi.set_indexed('position:y', fallback_size.y * 0.5);
    root.add_child(mi);
    return root;
  }


  /** Swaps the palette materials of every mesh under `n` (the mesh resources
   *  are shared by all instances of the model) for the shared ones. */
  static _share_palette(_n) {
    // web: a no-op. The runtime's glb loader (gd/gltf_models.js) already gives every glb
    // ONE shared StandardMaterial3D per distinct (texture, settings), and the packed glbs all
    // point at the one external palette.png, so there is nothing left to share here.
    // _share_mesh / _shared_for / _find_shared / _tex_storage / _mat_key are kept for parity.
  }


  static _share_mesh(m) {
    for (let si = 0; si < m.get_surface_count(); si++) {
      const cur = m.surface_get_material(si);
      const s = Models._shared_for(cur);
      if (s != null && s !== cur) {
        m.surface_set_material(si, s);
      }
    }
  }


  /** The shared material for palette material `m` (null when `m` is not one). */
  static _shared_for(m) {
    if (m == null) {
      return null;
    }
    const mid = m.get_instance_id();
    if (!Models._seen.has(mid)) {
      Models._seen.set(mid, Models._find_shared(m));
    }
    return Models._seen.get(mid);
  }


  static _find_shared(m) {
    if (!(m instanceof BaseMaterial3D)) {
      return null;
    }
    const bm = m;
    const tex = bm.albedo_texture;
    if (tex == null || !tex.resource_path.get_file().ends_with('_palette.png')) {
      return null;
    }
    const key = Models._mat_key(bm, Models._tex_storage(tex));
    // (Array keys compare by value in GDScript: look the key up with eq().)
    for (const [k, v] of Models._shared_mats) {
      if (eq(k, key)) {
        return v;
      }
    }
    Models._shared_mats.set(key, bm);
    return bm;
  }


  /** The atlas's imported bytes (md5 of the .ctex the texture was loaded from):
   *  the source PNGs are identical, but the editor's detect-3D step switched some
   *  imports to VRAM compression and some were compressed by an older encoder,
   *  so only atlases with identical imported data are shared and every model
   *  keeps its exact pixels. One small file read per atlas, once. */
  static _tex_md5 = {};


  static _tex_storage(tex) {
    const lp = tex instanceof CompressedTexture2D ? tex.load_path : '';
    if (lp === '') {
      return fmt('id%d', tex.get_instance_id());
    }
    if (!dhas(Models._tex_md5, lp)) {
      Models._tex_md5[lp] = FileAccess.get_md5(lp);
    }
    return str(Models._tex_md5[lp]);
  }


  /** Stored property names per material class (all but the name / path and
   *  albedo_texture), read once. */
  static _prop_names = {};


  /** Every stored setting of the material except its name and its albedo
   *  texture (the palette, given as `tex_key`), as an Array (compared by value;
   *  resources by identity). */
  static _mat_key(m, tex_key) {
    const cls = m.get_class();
    if (!dhas(Models._prop_names, cls)) {
      const names = [];
      for (const p of m.get_property_list()) {
        if ((int(p['usage']) & PROPERTY_USAGE_STORAGE) === 0) {
          continue;
        }
        const pn = str(p['name']);
        if (pn === 'albedo_texture' || pn.begins_with('resource_') || pn === 'script') {
          continue;
        }
        names.append(pn);
      }
      Models._prop_names[cls] = names;
    }
    const key = [cls, tex_key];
    for (const pn of Models._prop_names[cls]) {
      key.append(m.get(pn));
    }
    return key;
  }


  /** Makes every mesh under `n` draw on top of the world (UI-like 3D icons). */
  static overlay(n, priority = 12) {
    if (n instanceof MeshInstance3D) {
      const mi = n;
      mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
      if (mi.mesh) {
        for (let i = 0; i < mi.mesh.get_surface_count(); i++) {
          const m = mi.get_active_material(i);
          if (m instanceof BaseMaterial3D) {
            const key = fmt('_overlay_%d', priority);
            if (!m.has_meta(key)) {
              const d = m.duplicate();
              d.no_depth_test = true;
              d.render_priority = priority;
              m.set_meta(key, d);
            }
            mi.set_surface_override_material(i, m.get_meta(key));
          }
        }
      }
    }
    for (const c of n.get_children()) {
      Models.overlay(c, priority);
    }
  }


  /** A flat unshaded disc, used for unlock pads and progress rings. */
  static disc(radius, color) {
    const mi = new MeshInstance3D();
    const cm = new CylinderMesh();
    cm.top_radius = radius;
    cm.bottom_radius = radius;
    cm.height = 0.04;
    cm.radial_segments = 24;
    cm.rings = 1;
    const mat = new StandardMaterial3D();
    mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED;
    mat.albedo_color = color;
    if (color.a < 1.0) {
      mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA;
    }
    cm.material = mat;
    mi.mesh = cm;
    mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    return mi;
  }


  /** Thin bar (for patience / cook progress), anchored at its left edge. */
  static bar(width, color) {
    const mi = new MeshInstance3D();
    const bm = new BoxMesh();
    bm.size = new Vector3(width, 0.08, 0.08);
    const mat = new StandardMaterial3D();
    mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED;
    mat.albedo_color = color;
    bm.material = mat;
    mi.mesh = bm;
    mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    return mi;
  }


  static tap_area(size, target) {
    const a = new Area3D();
    a.input_ray_pickable = true;
    a.monitoring = false;
    a.monitorable = false;
    const cs = new CollisionShape3D();
    const bs = new BoxShape3D();
    bs.size = size;
    cs.shape = bs;
    cs.set_indexed('position:y', size.y * 0.5);
    a.add_child(cs);
    a.set_meta('tap_target', target);
    return a;
  }
}
