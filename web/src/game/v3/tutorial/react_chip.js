// Port of scripts/v3/tutorial/react_chip.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  PanelContainer, HBoxContainer, BoxContainer, Label, Control, StyleBoxFlat, TextServer, Vector2, Color, Rect2,
  HORIZONTAL_ALIGNMENT_LEFT, VERTICAL_ALIGNMENT_CENTER, int, str, maxf, dget, is_dict, is_instance_valid,
} from '../../../gd/index.js';
import { Refs } from '../../autoload.js';
import { HintChip } from './hint_chip.js';
import { ScriptLines } from './script_lines.js';
import { UiKit } from '../ui/ui_kit.js';
import { NarratorFace } from '../ui/narrator_face.js';

// Munshi-ji's non-blocking chip (core and feel C4.3, W3-TUT): a HintChip
// with his glyph, for his reactions to the player's own fixes and the
// free-play chip lines of ScriptLines ("chip": true: react_*, reno_tease,
// event_start, delegation_on). A cream rounded chip with the narrator's
// round face (NarratorFace; story, 4 Nov: Rani's art, else the 2D "munshi"
// glyph) left of one or two lines of 20 px INK text, centred at the
// bottom above the HOME pill, on the hand's layer (32). It never takes
// input, is no launch pop-up and no dialogue (no box, no dim, no pause);
// shows for SHOW_S (or the given time), fading in and out in FADE s.
// MunshiNotes creates it (by path, no class_name) and decides when it may
// show: tutorial done, nothing open, never with the drag hint or the task
// chip.
// Text: the line's English msgid through UiKit.t (Hindi from hi.po, as for
// dialogue lines), with the [k] / [n] markup stripped: a plain Label, so no
// RichTextLabel engine quirk with Devanagari.

const SHOW_S = 2.5;
const MAX_W = 460.0;
const GLYPH = 40.0;
const CHIP_TEXT_PX = 20;
const GAP = 10.0;
// The chip's bottom sits this far above the HOME pill's top.
const HOME_GAP = 14.0;
// HOME pill top above the screen bottom when the HUD cannot say (720 x 1280:
// y 1150).
const FALLBACK_BOTTOM = 130.0;

export class ReactChip extends HintChip {
  static SHOW_S = SHOW_S;
  static MAX_W = MAX_W;
  static GLYPH = GLYPH;
  static CHIP_TEXT_PX = CHIP_TEXT_PX;
  static GAP = GAP;
  /** The chip's bottom sits this far above the HOME pill's top. */
  static HOME_GAP = HOME_GAP;
  /** HOME pill top above the screen bottom when the HUD cannot say. */
  static FALLBACK_BOTTOM = FALLBACK_BOTTOM;

  line_id = "";
  _panel = null;
  _icon = null;
  _text = null;
  _left = 0.0;
  _ptw = null;

  _ready() {
    super._ready();   // (the base's plain label stays hidden)
    this._panel = new PanelContainer();
    this._panel.name = "ReactChip";
    this._panel.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    const sb = new StyleBoxFlat();
    sb.bg_color = UiKit.CREAM_BTN;
    sb.set_corner_radius_all(HintChip.RADIUS);
    sb.content_margin_left = 12.0;
    sb.content_margin_right = HintChip.PAD.x;
    sb.content_margin_top = 8.0;
    sb.content_margin_bottom = 8.0;
    sb.shadow_color = new Color(0.0, 0.0, 0.0, 0.25);
    sb.shadow_size = 6;
    sb.shadow_offset = new Vector2(0.0, 3.0);
    sb.anti_aliasing = true;
    this._panel.add_theme_stylebox_override("panel", sb);
    const row = new HBoxContainer();
    row.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    row.add_theme_constant_override("separation", int(GAP));
    row.alignment = BoxContainer.ALIGNMENT_CENTER;
    this._panel.add_child(row);
    this._icon = NarratorFace.make(GLYPH);
    this._icon.size_flags_vertical = Control.SIZE_SHRINK_CENTER;
    row.add_child(this._icon);
    this._text = new Label();
    this._text.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._text.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this._text.size_flags_vertical = Control.SIZE_SHRINK_CENTER;
    this._text.add_theme_font_override("font", UiKit.font_bold());
    this._text.add_theme_font_size_override("font_size", CHIP_TEXT_PX);
    this._text.add_theme_color_override("font_color", UiKit.INK);
    row.add_child(this._text);
    this._panel.set_indexed("modulate:a", 0.0);
    this._panel.visible = false;
    this.add_child(this._panel);
    this.set_process(false);
  }

  /** Shows ScriptLines line `id` (a "chip" line) for `secs` s. */
  show_line(id, secs = SHOW_S) {
    this.line_id = id;
    this._show(ReactChip.chip_text(id), Vector2.INF, secs);
  }

  /** HintChip's API: `text` centred on `center` (canvas px), with the glyph,
   *  for SHOW_S. */
  show_text(text, center) {
    this.line_id = "";
    this._show(text, center, SHOW_S);
  }

  hide_chip() {
    this.set_process(false);
    this._left = 0.0;
    if (this._panel == null || !this._panel.visible) {
      return;
    }
    this._kill_panel();
    this._ptw = this.create_tween();
    this._ptw.tween_property(this._panel, "modulate:a", 0.0, HintChip.FADE);
    this._ptw.tween_callback(this._panel.cb("hide"));
  }

  is_showing() {
    return this._panel != null && this._panel.visible && this._left > 0.0;
  }

  /** The chip's rect on screen (canvas px; tests). */
  chip_rect() {
    return this._panel != null ? this._panel.get_global_rect() : new Rect2();
  }

  /** The line's text in the current language, markup stripped. */
  static chip_text(id) {
    const d = dget(ScriptLines.LINES, id, null);
    if (!is_dict(d)) {
      return "";
    }
    let s = UiKit.t(str(dget(d, "text", "")));
    for (const tag of ["[k]", "[/k]", "[n]", "[/n]"]) {
      s = s.replaceAll(tag, "");
    }
    return s;
  }

  _process(delta) {
    this._left -= delta;
    if (this._left <= 0.0) {
      this.hide_chip();
    }
  }

  _show(text, center, secs) {
    this._text.text = text;
    const font = UiKit.font_bold();
    const w = font.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, CHIP_TEXT_PX).x + 2.0;
    if (w > MAX_W) {
      // Two lines (or more). Story fix (4 Nov): the label wraps nothing
      // itself; an autowrapping label measured its height at width 0 (a
      // 2112 px chip for the first long line), so the breaks are put in here.
      this._text.text = ReactChip._wrapped(text, font);
    }
    this._text.autowrap_mode = TextServer.AUTOWRAP_OFF;
    this._text.custom_minimum_size = Vector2.ZERO;
    this._text.reset_size();
    this._panel.reset_size();
    const sz = this._panel.get_combined_minimum_size();
    this._panel.size = sz;
    const vp = this.get_viewport().get_visible_rect().size;
    let pos;
    if (center.is_finite()) {
      pos = center.sub(sz.mul(0.5));
    } else {
      pos = new Vector2((vp.x - sz.x) * 0.5, this._home_top(vp) - HOME_GAP - sz.y);
    }
    this._panel.position = pos.round();
    this._panel.visible = true;
    this._kill_panel();
    this._ptw = this.create_tween();
    this._ptw.tween_property(this._panel, "modulate:a", 1.0, HintChip.FADE);
    this._left = maxf(secs, HintChip.FADE);
    this.set_process(true);
  }

  /** `text` broken into lines of at most MAX_W px (whole words). */
  static _wrapped(text, font) {
    const lines = [];
    let cur = "";
    for (const word of text.gsplit(" ", false)) {
      const t = cur === "" ? word : cur + " " + word;
      if (cur !== "" && font.get_string_size(t, HORIZONTAL_ALIGNMENT_LEFT, -1, CHIP_TEXT_PX).x > MAX_W) {
        lines.append(cur);
        cur = word;
      } else {
        cur = t;
      }
    }
    if (cur !== "") {
      lines.append(cur);
    }
    return lines.join("\n");
  }

  /** Top of the HUD's HOME pill (canvas px), visible or not. */
  _home_top(vp) {
    const hud = Refs.hud;
    if (hud != null && is_instance_valid(hud) && hud.has_method("anchor")) {
      const c = hud.call("anchor", "home_button");
      if (c instanceof Control && is_instance_valid(c)) {
        const r = c.get_global_rect();
        if (r.size.y > 0.0 && r.position.y > vp.y * 0.5) {
          return r.position.y;
        }
      }
    }
    return vp.y - FALLBACK_BOTTOM;
  }

  _kill_panel() {
    if (this._ptw != null && this._ptw.is_valid()) {
      this._ptw.kill();
    }
    this._ptw = null;
  }
}

export default ReactChip;
