// Port of scripts/v3/ui/narrator_face.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  RefCounted, Control, CanvasItem, TextureRect, AtlasTexture, Vector2, Rect2, Color, ResourceLoader, load,
} from '../../../gd/index.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';

// Story (4 Nov): the narrator's face as a round icon, cut from the 2D
// narrator art (MunshiBust.SPRITE_PATH's idle pose: head centre x 425, hair
// top 58 on its 748 x 517 canvas). Used where the old 2D "munshi" glyph was:
// Rani's chip (ReactChip) and her row in STAFF › WAITERS. Without the art it
// falls back to that glyph.
// 3D Rani (5 Nov): her face rendered from the idle bust (FACE_3D, square,
// transparent) wins over the 2D cut when it exists.

const SPRITE = 'res://assets/textures/narrator/narrator_idle.png';
/** Her face on the idle sprite: a square from the hair top to the chin. */
const FACE = new Rect2(330, 72, 190, 190);
const FACE_3D = 'res://assets/textures/narrator/rani_face.png';

export class NarratorFace extends RefCounted {
  static SPRITE = SPRITE;
  static FACE = FACE;
  static FACE_3D = FACE_3D;

  /** A `sz` px round face on `bg` with a `ring` border. */
  static make(sz, bg = UiKit.MARIGOLD_PALE, ring = Color.WHITE) {
    const three_d = ResourceLoader.exists(FACE_3D);
    if (!three_d && !ResourceLoader.exists(SPRITE)) {
      const ic = new UiIcon('munshi', new Vector2(sz, sz), Color.WHITE, bg);
      ic.pad = 0.08;
      return ic;
    }
    const disc = UiKit.panel(bg, sz * 0.5, 2, ring);
    disc.name = 'NarratorFace';
    disc.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    disc.custom_minimum_size = new Vector2(sz, sz);
    disc.size = new Vector2(sz, sz);
    disc.clip_children = CanvasItem.CLIP_CHILDREN_AND_DRAW;
    const pic = new TextureRect();
    if (three_d) {
      pic.texture = load(FACE_3D);
    } else {
      const at = new AtlasTexture();
      at.atlas = load(SPRITE);
      at.region = FACE.copy();
      pic.texture = at;
    }
    pic.expand_mode = TextureRect.EXPAND_IGNORE_SIZE;
    pic.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED;
    pic.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    disc.add_child(pic);
    pic.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    return disc;
  }
}
