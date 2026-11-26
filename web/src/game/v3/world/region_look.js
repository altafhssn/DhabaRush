// Port of scripts/v3/world/region_look.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node, Node3D, Label3D, MeshInstance3D, BaseMaterial3D, GeometryInstance3D, ResourceLoader, OS, Vector3, Color,
  HORIZONTAL_ALIGNMENT_LEFT, load, fmt, str, float, mini, minf, dget, print,
} from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { Layout3 } from './layout3.js';
import { CharacterRig } from './character_rig.js';
import { Models } from '../../world/models.js';

/**
 * Core and feel C6.3 (W2-WORLD): the look of a highway other than the first.
 * Sim adds one in _ready and calls apply(sim, Game.palette_override()):
 *  - the palette: every MeshInstance3D of dhaba_v3, street_v3 and the AC
 *    family hall (not the fairy_bulb_* / fairy_wire_* strings) gets, per
 *    instance, a surface override: a duplicate of its shared palette material
 *    (Models._share_palette) with the region's atlas as the albedo
 *    (palette_nh48.png: sandstone walls, sand ground, dusty olive trees).
 *    People, props, vehicles and dishes keep the usual palette. A missing or
 *    unloadable PNG keeps the default look.
 *  - the milestone: street_v3's baked "NH 44 / DELHI / 120 km"
 *    (`milestone_text`) hides; Label3Ds at Layout3.MILESTONE_LABEL show
 *    Game.location_signs().milestone ("NH 48 · JAIPUR 80 km": the highway on
 *    the yellow dome, the town and the distance on the white face).
 *  - the camel cart at Layout3.CAMEL_CART, turned CAMEL_CART_YAW (it faces
 *    the highway from the lot's overflow strip).
 * Called with palette_path "" (the first highway) it changes nothing.
 * Prints (debug builds): "[world] region look <id>: palette applied|default",
 * "[world] milestone <text>". Board text is fixed art: never translated.
 * No class_name (loaded by path).
 */

const FONT_PATH = 'res://ui/main_font.tres';
const FONT_SIZE = 96;
const CAP_EM = 0.68;              // cap height / em of the project font (= gate_board.gd)
/** Models whose palette the region recolours (Sim's child node names). */
const WORLD_NODES = ['dhaba_v3', 'street_v3', 'FamilyHall', 'family_hall'];
const SKIP_PREFIXES = ['fairy_bulb_', 'fairy_wire_'];
/** Milestone face (W1-ART1): 0.48 m wide, white body y 0..0.6, yellow dome
 *  0.6..0.84; the baked lines sat at y 0.69, 0.45 and 0.30. */
const MS_MAX_W = 0.42;
const MS_TOP_DY = 0.07;           // the highway line: y 0.69 (MILESTONE_LABEL.y 0.62 + 0.07)
const MS_TOP_CAP = 0.075;
const MS_LINE_DY = [-0.17, -0.32];   // the town / distance lines: y 0.45 and 0.30
const MS_LINE_CAP = 0.062;
const MS_INK = new Color(0.1, 0.1, 0.13);
const MS_DZ = 0.004;

export class RegionLook extends Node3D {
  static FONT_PATH = FONT_PATH;
  static FONT_SIZE = FONT_SIZE;
  static CAP_EM = CAP_EM;
  static WORLD_NODES = WORLD_NODES;
  static SKIP_PREFIXES = SKIP_PREFIXES;
  static MS_MAX_W = MS_MAX_W;
  static MS_TOP_DY = MS_TOP_DY;
  static MS_TOP_CAP = MS_TOP_CAP;
  static MS_LINE_DY = MS_LINE_DY;
  static MS_LINE_CAP = MS_LINE_CAP;
  static get MS_INK() { return MS_INK.copy(); }
  static MS_DZ = MS_DZ;

  region_id = '';
  palette_applied = false;
  milestone_text = '';
  camel_cart = null;
  _font = null;
  _dups = new Map();        // source material instance id -> region duplicate


  _ready() {
    this.name = 'RegionLook';
  }


  /** Applies the region's look to the world under `root` (the Sim). */
  apply(root, palette_path) {
    this.region_id = Game.has_method('location_id') ? str(Game.location_id()) : '';
    if (palette_path === '') {
      this._log(fmt('[world] region look %s: default', this.region_id));
      return;
    }
    if (ResourceLoader.exists(FONT_PATH)) {
      this._font = load(FONT_PATH);
    }
    let tex = null;
    if (ResourceLoader.exists(palette_path)) {
      tex = load(palette_path);
    }
    let n = 0;
    if (tex != null) {
      for (const c of root.get_children()) {
        if (WORLD_NODES.has(str(c.name))) {
          n += this._recolour(c, tex);
        }
      }
    }
    this.palette_applied = n > 0;
    this._log(fmt('[world] region look %s: %s', this.region_id, this.palette_applied ? 'palette applied' : 'default'));
    this._milestone(root);
    this._camel_cart();
  }


  /** Per-instance overrides on every palette surface under `node`; returns how
   *  many surfaces it recoloured. */
  _recolour(node, tex) {
    let n = 0;
    if (node instanceof MeshInstance3D && !RegionLook._skip(str(node.name))) {
      const mi = node;
      if (mi.mesh != null) {
        for (let si = 0; si < mi.mesh.get_surface_count(); si++) {
          const m = mi.get_active_material(si);
          const d = this._region_mat(m, tex);
          if (d != null) {
            mi.set_surface_override_material(si, d);
            n += 1;
          }
        }
      }
    }
    for (const c of node.get_children()) {
      n += this._recolour(c, tex);
    }
    return n;
  }


  static _skip(nm) {
    for (const p of SKIP_PREFIXES) {
      if (nm.begins_with(p)) {
        return true;
      }
    }
    return false;
  }


  /** The region duplicate of palette material `m` (null when `m` is not a
   *  palette material: its albedo is not an "*_palette.png" atlas). */
  _region_mat(m, tex) {
    if (!(m instanceof BaseMaterial3D)) {
      return null;
    }
    const bm = m;
    const at = bm.albedo_texture;
    if (at == null || !at.resource_path.get_file().ends_with('_palette.png')) {
      return null;
    }
    const key = bm.get_instance_id();
    if (!this._dups.has(key)) {
      const d = bm.duplicate();
      d.albedo_texture = tex;
      this._dups.set(key, d);
    }
    return this._dups.get(key);
  }


  /** Hides street_v3's baked milestone text and labels the stone with the
   *  region's milestone line. */
  _milestone(root) {
    const signs = Game.has_method('location_signs') ? Game.location_signs() : {};
    this.milestone_text = str(dget(signs, 'milestone', ''));
    if (this.milestone_text === '') {
      return;
    }
    const street = root.get_node_or_null('street_v3');
    if (street != null) {
      const baked = street.find_child('milestone_text', true, false);
      if (baked instanceof Node3D) {
        baked.visible = false;
      }
    }
    const holder = new Node3D();
    holder.name = 'MilestoneLabel';
    holder.position = Layout3.MILESTONE_LABEL;
    this.add_child(holder);
    // "NH 48 · JAIPUR 80 km": the highway on the dome, then the town and the
    // distance (the first word with a digit starts the last line).
    const parts = this.milestone_text.gsplit(' · ', false, 1);
    const top = parts.length > 0 ? parts[0] : this.milestone_text;
    const rest = parts.length > 1 ? parts[1] : '';
    holder.add_child(this._label('Highway', top, MS_TOP_CAP, MS_TOP_DY));
    const lines = RegionLook._split_rest(rest);
    for (let k = 0; k < mini(lines.length, MS_LINE_DY.length); k++) {
      holder.add_child(this._label(fmt('Line%d', k + 1), str(lines[k]), MS_LINE_CAP, float(MS_LINE_DY[k])));
    }
    this._log(fmt('[world] milestone %s', this.milestone_text));
  }


  /** "JAIPUR 80 km" -> ["JAIPUR", "80 km"]; one line when there is no number. */
  static _split_rest(rest) {
    if (rest === '') {
      return [];
    }
    const words = rest.gsplit(' ', false);
    for (let k = 1; k < words.length; k++) {
      const w = words[k];
      if (w.length > 0 && w.unicode_at(0) >= 48 && w.unicode_at(0) <= 57) {
        return [words.slice(0, k).join(' '), words.slice(k).join(' ')];
      }
    }
    return [rest];
  }


  _label(n, text, cap, dy) {
    const l = new Label3D();
    l.name = n;
    l.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    l.text = text;
    if (this._font != null) {
      l.font = this._font;
    }
    l.font_size = FONT_SIZE;
    l.outline_size = 0;
    l.modulate = MS_INK;
    l.shaded = false;
    l.double_sided = false;
    l.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    l.position = new Vector3(0.0, dy, MS_DZ);
    let px = cap / (CAP_EM * FONT_SIZE);
    if (this._font != null) {
      const w = this._font.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, FONT_SIZE).x;
      if (w > 0.0) {
        px = minf(px, MS_MAX_W / w);
      }
    }
    l.pixel_size = px;
    return l;
  }


  _camel_cart() {
    if (!CharacterRig.model_exists('camel_cart')) {
      return;
    }
    this.camel_cart = Models.make('camel_cart');
    this.camel_cart.name = 'CamelCart';
    this.camel_cart.position = Layout3.CAMEL_CART;
    this.camel_cart.set_indexed('rotation:y', Layout3.CAMEL_CART_YAW);
    this.add_child(this.camel_cart);
  }


  _log(s) {
    if (OS.is_debug_build()) {
      print(s);
    }
  }
}

export default RegionLook;
