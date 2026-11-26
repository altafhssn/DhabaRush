// Port of scripts/v3/fx/fx_model.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  RefCounted, AABB, Transform3D, Basis, Vector3, Node3D, MeshInstance3D, GeometryInstance3D,
  StandardMaterial3D, BaseMaterial3D, maxf,
} from '../../../gd/index.js';

/** Helpers for the 3D FX models (ART glbs or code-built fallbacks). */
export class FxModel extends RefCounted {
  /**
   * Merged mesh AABB of `root` and its descendants, in root's local space
   * (root's own transform is treated as identity). Works outside the tree.
   */
  static model_aabb(root) {
    let out = new AABB();
    let first = true;
    const nodes = [root];
    const xforms = [Transform3D.IDENTITY];
    while (!nodes.is_empty()) {
      const n = nodes.pop_back();
      const xf = xforms.pop_back();
      if (n instanceof MeshInstance3D) {
        const mi = n;
        if (mi.mesh != null) {
          const box = xf.mul(mi.get_aabb());
          if (first) {
            out = box;
            first = false;
          } else {
            out = out.merge(box);
          }
        }
      }
      for (const c of n.get_children()) {
        nodes.append(c);
        if (c instanceof Node3D) {
          xforms.append(xf.mul(c.transform));
        } else {
          xforms.append(xf);
        }
      }
    }
    return out;
  }

  /**
   * Scales `model` uniformly so its longest side equals `longest`, and moves it
   * so the AABB point picked by `anchor` (in 0..1 per axis of the box, e.g.
   * (0.5, 0.5, 0.5) = centre, (0.5, 0, 0.5) = bottom centre) sits at the
   * parent's origin. Returns the scale applied (0 if the model has no mesh).
   */
  static normalise(model, longest, anchor = new Vector3(0.5, 0.5, 0.5)) {
    const box = FxModel.model_aabb(model);
    const side = maxf(box.size.x, maxf(box.size.y, box.size.z));
    if (side < 0.0001) {
      return 0.0;
    }
    const s = longest / side;
    const pivot = box.position.add(box.size.mul(anchor));
    model.transform = new Transform3D(Basis.IDENTITY.scaled(new Vector3(s, s, s)), pivot.neg().mul(s));
    return s;
  }

  /**
   * Like normalise() but fits the horizontal (x/z) extent instead of the
   * longest side (used for the marker, whose height may exceed its width).
   */
  static normalise_width(model, width, anchor = new Vector3(0.5, 0.0, 0.5)) {
    const box = FxModel.model_aabb(model);
    const side = maxf(box.size.x, box.size.z);
    if (side < 0.0001) {
      return 0.0;
    }
    const s = width / side;
    const pivot = box.position.add(box.size.mul(anchor));
    model.transform = new Transform3D(Basis.IDENTITY.scaled(new Vector3(s, s, s)), pivot.neg().mul(s));
    return s;
  }

  /** FX geometry never casts shadows (bills fly next to the camera). */
  static no_shadows(n) {
    if (n instanceof GeometryInstance3D) {
      n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    }
    for (const c of n.get_children()) {
      FxModel.no_shadows(c);
    }
  }

  /** Unit-sized lit material for code-built fallbacks. */
  static mat(color, unshaded = false) {
    const m = new StandardMaterial3D();
    m.albedo_color = color;
    m.roughness = 0.9;
    if (unshaded) {
      m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED;
    }
    return m;
  }
}

export default FxModel;
