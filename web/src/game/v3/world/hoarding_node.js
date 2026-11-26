// Port of scripts/v3/world/hoarding_node.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node, Node3D, Label3D, GeometryInstance3D, ResourceLoader, Tween, OS, Vector3, Color,
  HORIZONTAL_ALIGNMENT_LEFT, load, fmt, str, float, int, maxi, minf, print,
} from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { Layout3 } from './layout3.js';
import { CharacterRig } from './character_rig.js';
import { Models } from '../../world/models.js';

/**
 * Core and feel C5.3 (W2-WORLD): the highway hoarding shows the signboard
 * level. W1-ART1's `hoarding` (a billboard on two poles, faces +Z, origin
 * between the poles) stands at Layout3.HOARDING on the far shoulder east of
 * the bus stop (W3-LOOK, lead decision 9; the signboard fly frames it with
 * Layout3.hoarding_view()). Each signboard level shows one more part: level 1 `hoarding_l1`
 * (the board, its text on the cream panel: "DHABA RUSH · 1 KM" over
 * "← ढाबा रश होटल"; the arrow points west, at the dhaba: the board stands
 * east of it since W3-LOOK, and the node is never yawed, so the line reads
 * along world +X, screen right), 2 `hoarding_l2` (the strip under it: "PARKING · 24 HRS"
 * on the roadside, "AC FAMILY HALL" in the family layout), 3 `hoarding_l3`
 * (frame lights, fairy_bulb_hoarding), 4 `hoarding_l4` (the small top
 * board), 5 and 6 `hoarding_star_1` / `_2` (after the Family Dhaba).
 * Hidden at level 0. A part that appears pops in. The text Label3Ds hang
 * on the glb's `text_l1` / `text_l2` sockets, so hiding a level hides its
 * text. Bilingual board art (plan 5.5): never translated. Follows
 * Game.signboard_changed. Prints (debug builds) "[world] hoarding level <n>".
 * No class_name (Sim loads it by path): setup(sim).
 */

const FONT_PATH = 'res://ui/main_font.tres';
const FONT_SIZE = 96;
const CAP_EM = 0.68;
const PARTS = ['hoarding_l1', 'hoarding_l2', 'hoarding_l3', 'hoarding_l4', 'hoarding_star_1', 'hoarding_star_2'];
const TEXT_L1 = ['DHABA RUSH · 1 KM', '← ढाबा रश होटल'];
const TEXT_L2_ROADSIDE = 'PARKING · 24 HRS';
const TEXT_L2_FAMILY = 'AC FAMILY HALL';
/** Cream panel of l1: 2.24 x 0.88 m (text_l1 at its centre); strip of l2:
 *  1.8 x 0.34 m. Cap heights and widths of the lines on them. */
const L1_CAPS = [0.2, 0.17];
const L1_DY = [0.17, -0.19];
const L1_MAX_W = 2.05;
const L2_CAP = 0.15;
const L2_MAX_W = 1.66;
const INK = new Color(0.46, 0.06, 0.08);
const POP = 0.35;

export class HoardingNode extends Node3D {
  static FONT_PATH = FONT_PATH;
  static FONT_SIZE = FONT_SIZE;
  static CAP_EM = CAP_EM;
  static PARTS = PARTS;
  static TEXT_L1 = TEXT_L1;
  static TEXT_L2_ROADSIDE = TEXT_L2_ROADSIDE;
  static TEXT_L2_FAMILY = TEXT_L2_FAMILY;
  static L1_CAPS = L1_CAPS;
  static L1_DY = L1_DY;
  static L1_MAX_W = L1_MAX_W;
  static L2_CAP = L2_CAP;
  static L2_MAX_W = L2_MAX_W;
  static get INK() { return INK.copy(); }
  static POP = POP;

  level = -1;
  _model = null;
  _parts = [];
  _font = null;


  setup(_sim) {
    this.name = 'Hoarding';
    this.position = Layout3.HOARDING;
    if (!CharacterRig.model_exists('hoarding')) {
      this.visible = false;
      return;
    }
    if (ResourceLoader.exists(FONT_PATH)) {
      this._font = load(FONT_PATH);
    }
    this._model = Models.make('hoarding');
    this._model.name = 'Model';
    this.add_child(this._model);
    for (const p of PARTS) {
      this._parts.append(this._model.find_child(p, true, false));
    }
    const s1 = this._model.find_child('text_l1', true, false);
    if (s1 != null) {
      for (let k = 0; k < TEXT_L1.length; k++) {
        s1.add_child(this._label(fmt('Line%d', k + 1), str(TEXT_L1[k]), float(L1_CAPS[k]), L1_MAX_W, float(L1_DY[k])));
      }
    }
    const s2 = this._model.find_child('text_l2', true, false);
    if (s2 != null) {
      const family = Layout3.is_family();
      s2.add_child(this._label('Strip', family ? TEXT_L2_FAMILY : TEXT_L2_ROADSIDE, L2_CAP, L2_MAX_W, 0.0));
    }
    this._apply(int(Game.signboard_level()), false);
    Game.signboard_changed.connect(this.cb('_on_signboard_changed'));
  }


  _on_signboard_changed(lv) {
    this._apply(lv, true);
  }


  _apply(lv, pop) {
    lv = maxi(0, lv);
    if (lv === this.level) {
      return;
    }
    const was = this.level;
    this.level = lv;
    this.visible = lv > 0;
    for (let k = 0; k < this._parts.length; k++) {
      const p = this._parts[k];
      if (p == null) {
        continue;
      }
      const show = lv >= k + 1;
      const appears = show && !p.visible;
      p.visible = show;
      if (appears && pop && was >= 0) {
        p.scale = Vector3.ONE.mul(0.01);
        const tw = p.create_tween();
        tw.tween_property(p, 'scale', Vector3.ONE, POP).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
      }
    }
    if (OS.is_debug_build() && (was >= 0 || lv > 0)) {
      print(fmt('[world] hoarding level %d', lv));
    }
  }


  _label(n, text, cap, max_w, dy) {
    const l = new Label3D();
    l.name = n;
    l.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    l.text = text;
    if (this._font != null) {
      l.font = this._font;
    }
    l.font_size = FONT_SIZE;
    l.outline_size = 0;
    l.modulate = INK;
    l.shaded = false;
    l.double_sided = false;
    l.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;
    l.position = new Vector3(0.0, dy, 0.002);
    let px = cap / (CAP_EM * FONT_SIZE);
    if (this._font != null) {
      const w = this._font.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, FONT_SIZE).x;
      if (w > 0.0) {
        px = minf(px, max_w / w);
      }
    }
    l.pixel_size = px;
    return l;
  }
}

export default HoardingNode;
