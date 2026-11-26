// Port of scripts/v3/tutorial/dialogue_box.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  CanvasLayer, Control, Panel, Label, RichTextLabel, StyleBoxFlat, FontVariation, ThemeDB, TextServer, Tween,
  InputEventMouseButton, InputEventScreenTouch, OS, DisplayServer, load, bindv, Vector2, Color, Rect2,
  HORIZONTAL_ALIGNMENT_CENTER, HORIZONTAL_ALIGNMENT_LEFT, VERTICAL_ALIGNMENT_CENTER, MOUSE_BUTTON_LEFT,
  TYPE_OBJECT, typeof_, is_instance_valid, ne, str, int, float, bool, dget, absf, maxf, minf, roundf, cos, TAU,
} from '../../../gd/index.js';
import { Game, Refs, Sfx } from '../../autoload.js';
import { MunshiBust } from './munshi_bust.js';
import { UiKit } from '../ui/ui_kit.js';

// Munshi-ji's dialogue (spec J15 + critic notes), CanvasLayer 30: scene dim,
// the 3D bust, a khata-paper box (ruled lines + red margin), a brass
// "MUNSHI-JI" name plaque, typewriter text and the ▼ continue mark.
//
// play(lines) runs a session (one line or several); say(line) = play([line]).
// Taps anywhere: while typing → complete the line; when typed → next line,
// or close after the last one. Signals: line_started(id) at each line's D0,
// line_typed(id), line_finished(id) on the advancing tap, closed when the
// group has faded and the sim has resumed (+0.2 s after the last tap).
//
// Open choreography (D0 = play()):
//   +0.017 dim → 0.11 over 0.15 s; box + ▼ fade in 0.14 s (cubic out);
//          pause_sim lines freeze the sim now
//   +0.30  Munshi-ji enters (MunshiBust.enter, per-line `enter`)
//   +0.50  ▼ hidden
//   +0.52  name plaque + text fade in 0.18 s (linear)
//   +0.53  typing at 30 cps (spaces count, no punctuation pauses)
//   done   +0.06 s → ▼ fades in 0.15 s (no bob)
// Next line: text fades out 0.15 s, ▼ hidden at +0.22, new text from +0.25;
// the bust plays the line's `trans` (MunshiBust.transition).
// Dismiss: bust + box + plaque + text + ▼ fade as one 0.15 s (quad out); the
// dim fades with an expo ease-out over 0.55 s; sim resumes 0.05 s after.
// Lines with dim=false keep the scene undimmed (ad-deal lines 14–16).
// set_highlight([controls], pulse) cuts a hole in the dim over those controls
// (the TASKS bar during line 12); with `pulse` a 4 px marigold ring pulses
// around the hole (alpha 0.35 <-> 1.0 at 1.2 Hz).
// UX fix A9 (2026-10-22): the first TAP_HINT_LINES lines of each app session
// show "tap to continue" beside the ▼ once the line is typed.
// Round 2 step 2 (0.3.4): a line's "box_side" ("right" / "left") narrows the
// box to BOX_W_SIDE and pushes it to that side, so the bottom-left STAFF (or
// bottom-right BUILD) button the line names stays in view beside it: its
// gold reveal burst and the highlight ring are not hidden under the box. A
// session keeps one side per line group (a change re-lays the box out while
// the text is swapped).

const LAYER = 30;
const CPS = 30.0;
const DIM_ALPHA = 0.11;
const BOX_W = 650.0;
const BOX_H = 190.0;
const BOX_BOTTOM = 35.0;
const BOX_RADIUS = 14;
const TAG_SIZE = new Vector2(238.0, 39.0);
const TAG_INSET = 30.0;
const TAG_OVERLAP = 16.0;
const TEXT_PAD_X = 35.0;
const CAP_TOP = 60.0;
const LINE_PITCH = 31.0;
const FONT_SIZE = 25;
const TAG_FONT_SIZE = 20;
const ARROW_SIZE = new Vector2(35.0, 26.0);
// The bust is clipped this many px below the box top (hidden by the box).
const BUST_CLIP_OVERLAP = 2.0;
// Design width (project viewport_width): on a phone the narrator stands at
// MunshiBust.HEAD_X of it; wider windows keep that offset from the box.
const BUST_BASE_W = 720.0;
const MAIN_FONT = "res://ui/main_font.tres";
const WGHT = 2003265652;  // OpenType 'wght'
const TAP_GUARD_OPEN = 0.25;
const TAP_GUARD_ADVANCE = 0.12;
const TAP_DEDUPE = 0.08;

const C_PAPER = new Color("#F7EDD5");
const C_PAPER_EDGE = new Color("#D8C49B");
const C_RULE = new Color(0.42, 0.6, 0.78, 0.26);
const C_MARGIN = new Color(0.8, 0.25, 0.22, 0.5);
const C_INK = new Color("#3A2A1E");
const C_BRASS = new Color("#D2A043");
const C_BRASS_HI = new Color("#F2CF7A");
const C_BRASS_DARK = new Color("#8A5E1E");
const C_BRASS_TEXT = new Color("#3B1F0A");
const C_ARROW = new Color("#8E2B2B");
// "tap to continue" (A9): first lines per app session, box-local rect, size.
const TAP_HINT_LINES = 3;
const TAP_HINT_RECT = new Rect2(365.0, 146.0, 200.0, 24.0);
const TAP_HINT_PX = 19;
const TAP_HINT_TEXT = "tap to continue";
const RING_PX = 4.0;
const RING_HZ = 1.2;
const RING_PAD = 4.0;
// "box_side" lines: box width and the gap to the screen edge on that side.
const BOX_W_SIDE = 570.0;
const BOX_SIDE_MARGIN = 15.0;

export class DialogueBox extends CanvasLayer {
  static LAYER = LAYER;
  static CPS = CPS;
  static DIM_ALPHA = DIM_ALPHA;
  static BOX_W = BOX_W;
  static BOX_H = BOX_H;
  static BOX_BOTTOM = BOX_BOTTOM;
  static BOX_RADIUS = BOX_RADIUS;
  static get TAG_SIZE() { return TAG_SIZE.copy(); }
  static TAG_INSET = TAG_INSET;
  static TAG_OVERLAP = TAG_OVERLAP;
  static TEXT_PAD_X = TEXT_PAD_X;
  static CAP_TOP = CAP_TOP;
  static LINE_PITCH = LINE_PITCH;
  static FONT_SIZE = FONT_SIZE;
  static TAG_FONT_SIZE = TAG_FONT_SIZE;
  static get ARROW_SIZE() { return ARROW_SIZE.copy(); }
  static BUST_CLIP_OVERLAP = BUST_CLIP_OVERLAP;
  static BUST_BASE_W = BUST_BASE_W;
  static MAIN_FONT = MAIN_FONT;
  static WGHT = WGHT;
  static TAP_GUARD_OPEN = TAP_GUARD_OPEN;
  static TAP_GUARD_ADVANCE = TAP_GUARD_ADVANCE;
  static TAP_DEDUPE = TAP_DEDUPE;
  static get C_PAPER() { return C_PAPER.copy(); }
  static get C_PAPER_EDGE() { return C_PAPER_EDGE.copy(); }
  static get C_RULE() { return C_RULE.copy(); }
  static get C_MARGIN() { return C_MARGIN.copy(); }
  static get C_INK() { return C_INK.copy(); }
  static get C_BRASS() { return C_BRASS.copy(); }
  static get C_BRASS_HI() { return C_BRASS_HI.copy(); }
  static get C_BRASS_DARK() { return C_BRASS_DARK.copy(); }
  static get C_BRASS_TEXT() { return C_BRASS_TEXT.copy(); }
  static get C_ARROW() { return C_ARROW.copy(); }
  static TAP_HINT_LINES = TAP_HINT_LINES;
  static get TAP_HINT_RECT() { return TAP_HINT_RECT.copy(); }
  static TAP_HINT_PX = TAP_HINT_PX;
  static TAP_HINT_TEXT = TAP_HINT_TEXT;
  static RING_PX = RING_PX;
  static RING_HZ = RING_HZ;
  static RING_PAD = RING_PAD;
  static BOX_W_SIDE = BOX_W_SIDE;
  static BOX_SIDE_MARGIN = BOX_SIDE_MARGIN;

  /** Lines started this app session (the tap hint shows on the first ones). */
  static _session_lines = 0;

  _root = null;
  _dim = null;
  _bust_clip = null;
  _bust = null;
  _group = null;
  _box = null;
  _paper = null;
  _text = null;
  _tag = null;
  _arrow = null;
  _tap_hint = null;
  _hint_this_line = false;
  _ring_t = 0.0;

  _body_font = null;
  /** _body_font without its fallbacks: the line metrics of the Latin text. */
  _metric_font = null;
  _bold_font = null;
  _tag_font = null;
  _text_y = 44.0;

  _queue = [];
  _pending = [];       // play() calls that arrived during the close fade
  _line = {};
  /** The laid-out box side ("", "right", "left"). */
  _box_side = "";
  _is_open = false;
  _closing = false;
  _typing = false;
  _text_live = false;   // typing has started for the current line
  _chars_f = 0.0;
  _total = 0;
  _last_tick = 0;
  _opened_at = 0.0;
  _typed_at = 0.0;
  _last_tap = -1.0;
  _paused_by_me = false;
  _highlights = [];
  _hole = new Rect2();

  _seq_tw = null;
  _dim_tw = null;
  _fade_tw = null;
  _text_tw = null;
  _arrow_tw = null;

  constructor() {
    super();
    this.add_signals("line_started", "line_typed", "line_finished", "closed");
  }

  _ready() {
    this.layer = LAYER;
    this._make_fonts();
    this._root = new Control();
    this._root.name = "DialogueRoot";
    this._root.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.add_child(this._root);
    this._root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._root.gui_input.connect(this.cb("_on_input"));

    this._dim = new _DimRect();
    this._dim.name = "Dim";
    this._dim.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._dim.alpha = DIM_ALPHA;
    this._root.add_child(this._dim);
    this._dim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._dim.set_indexed("modulate:a", 0.0);

    // The bust is cut at the box top (ref): rises / dips happen behind that edge.
    this._bust_clip = new Control();
    this._bust_clip.name = "BustClip";
    this._bust_clip.clip_contents = true;
    this._bust_clip.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._root.add_child(this._bust_clip);
    this._bust = new MunshiBust();
    this._bust.name = "Munshi";
    this._bust_clip.add_child(this._bust);

    this._group = new Control();
    this._group.name = "Group";
    this._group.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._root.add_child(this._group);
    this._group.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);

    this._box = new Panel();
    this._box.name = "Box";
    this._box.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    const sb = new StyleBoxFlat();
    sb.bg_color = C_PAPER;
    sb.set_corner_radius_all(BOX_RADIUS);
    sb.border_color = C_PAPER_EDGE;
    sb.border_width_bottom = 5;
    sb.anti_aliasing = true;
    this._box.add_theme_stylebox_override("panel", sb);
    this._group.add_child(this._box);

    this._paper = new _RuledPaper();
    this._paper.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._box.add_child(this._paper);
    this._paper.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);

    this._text = new RichTextLabel();
    this._text.name = "Text";
    this._text.bbcode_enabled = true;
    this._text.scroll_active = false;
    this._text.fit_content = false;
    this._text.clip_contents = false;
    this._text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
    this._text.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._text.visible_characters_behavior = TextServer.VC_CHARS_AFTER_SHAPING;
    this._text.add_theme_font_override("normal_font", this._body_font);
    this._text.add_theme_font_override("bold_font", this._bold_font);
    this._text.add_theme_font_size_override("normal_font_size", FONT_SIZE);
    this._text.add_theme_font_size_override("bold_font_size", FONT_SIZE);
    this._text.add_theme_color_override("default_color", C_INK);
    this._box.add_child(this._text);

    this._tag = new _Plaque();
    this._tag.name = "Plaque";
    this._tag.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._group.add_child(this._tag);
    const lbl = new Label();
    lbl.text = "RANI";
    lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER;
    lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    lbl.add_theme_font_override("font", this._tag_font);
    lbl.add_theme_font_size_override("font_size", TAG_FONT_SIZE);
    lbl.add_theme_color_override("font_color", C_BRASS_TEXT);
    lbl.add_theme_color_override("font_shadow_color", new Color(C_BRASS_HI, 0.8));
    lbl.add_theme_constant_override("shadow_offset_x", 0);
    lbl.add_theme_constant_override("shadow_offset_y", 1);
    this._tag.add_child(lbl);
    lbl.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);

    this._arrow = new _Arrow();
    this._arrow.name = "Continue";
    this._arrow.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._group.add_child(this._arrow);

    this._tap_hint = new Label();
    this._tap_hint.name = "TapHint";
    this._tap_hint.text = TAP_HINT_TEXT;
    this._tap_hint.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._tap_hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT;
    this._tap_hint.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this._tap_hint.add_theme_font_override("font", this._body_font);
    this._tap_hint.add_theme_font_size_override("font_size", TAP_HINT_PX);
    this._tap_hint.add_theme_color_override("font_color", new Color(C_INK, 0.6));
    this._tap_hint.position = TAP_HINT_RECT.position;
    this._tap_hint.size = TAP_HINT_RECT.size;
    this._tap_hint.set_indexed("modulate:a", 0.0);
    this._box.add_child(this._tap_hint);

    this._apply_metrics();
    this._layout();
    this.get_viewport().size_changed.connect(this.cb("_layout"));
    this._root.visible = false;
    this.set_process(false);
  }

  // ================================================================ public API
  /** Runs a session. If the box is open, the lines queue after the current one. */
  play(lines) {
    if (lines.is_empty()) {
      return;
    }
    if (this._is_open && !this._closing) {
      for (const l of lines) {
        this._queue.append(l);
      }
      return;
    }
    if (this._is_open && this._closing) {
      // Let the closing session finish (and emit `closed`) first.
      this._pending.append_array(lines);
      return;
    }
    this._queue = lines.duplicate();
    const first = this._queue.pop_front();
    this._open(first);
  }

  /** One line (opens the box, or follows the current line). */
  say(line) {
    this.play([line]);
  }

  /** Closes now (fade as on the last tap). Pending lines are dropped. */
  close() {
    if (!this._is_open || this._closing) {
      return;
    }
    this._queue.clear();
    this._dismiss();
  }

  is_open() {
    return this._is_open;
  }

  current_id() {
    return str(dget(this._line, "id", ""));
  }

  /** Holes in the dim over these Controls (union rect). [] clears. `pulse`
   *  adds the pulsing marigold ring around the hole. */
  set_highlight(controls, pulse = false) {
    this._highlights = controls.duplicate();
    this._dim.ring = pulse && !this._highlights.is_empty();
    this._ring_t = 0.0;
    if (this._highlights.is_empty()) {
      this._hole = new Rect2();
      this._dim.hole = this._hole;
      this._dim.queue_redraw();
    }
  }

  bust() {
    return this._bust;
  }

  // ================================================================ open / next / close
  _open(line) {
    this._kill_all();
    this._line = line;
    this._is_open = true;
    this._closing = false;
    this._typing = false;
    this._text_live = false;
    this._opened_at = this._now();
    this._layout();
    this._root.visible = true;
    this._root.mouse_filter = Control.MOUSE_FILTER_STOP;
    this.set_process(true);
    this._group.set_indexed("modulate:a", 0.0);
    this._tag.set_indexed("modulate:a", 0.0);
    this._text.set_indexed("modulate:a", 0.0);
    this._arrow.set_indexed("modulate:a", 0.0);
    this._set_text(line);
    this._bust.set_indexed("modulate:a", 0.0);
    this._begin_tap_hint();
    this.line_started.emit(str(dget(line, "id", "")));
    this._seq_tw = this.create_tween();
    this._seq_tw.tween_interval(0.017);
    this._seq_tw.tween_callback(bindv(this.cb("_open_box"), line));
    this._seq_tw.tween_interval(0.283);
    this._seq_tw.tween_callback(bindv(this.cb("_bust_enter"), line));
    this._seq_tw.tween_interval(0.2);
    this._seq_tw.tween_callback(this.cb("_hide_arrow"));
    this._seq_tw.tween_interval(0.02);
    this._seq_tw.tween_callback(this.cb("_fade_text_in"));
    this._seq_tw.tween_interval(0.01);
    this._seq_tw.tween_callback(this.cb("_start_typing"));
  }

  _open_box(line) {
    this._apply_pause(line);
    this._fade_dim(bool(dget(line, "dim", true)) ? 1.0 : 0.0, 0.15, Tween.TRANS_LINEAR, Tween.EASE_OUT);
    this._fade_tw = this.create_tween().set_parallel(true);
    this._fade_tw.tween_property(this._group, "modulate:a", 1.0, 0.14).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT);
    this._fade_tw.tween_property(this._arrow, "modulate:a", 1.0, 0.14).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT);
  }

  _bust_enter(line) {
    this._bust.enter(str(dget(line, "enter", "right")), str(dget(line, "pose", "idle")), DialogueBox._arr(dget(line, "chain", [])),
      str(dget(line, "then_pose", "")), float(dget(line, "then_delay", 0.0)) - 0.3);
  }

  _hide_arrow() {
    this._kill(this._arrow_tw);
    this._arrow.set_indexed("modulate:a", 0.0);
    this._tap_hint.set_indexed("modulate:a", 0.0);
  }

  /** A9: count the line; the first TAP_HINT_LINES of the session get the hint. */
  _begin_tap_hint() {
    this._hint_this_line = DialogueBox._session_lines < TAP_HINT_LINES;
    DialogueBox._session_lines += 1;
    this._tap_hint.set_indexed("modulate:a", 0.0);
  }

  _fade_text_in() {
    this._kill(this._text_tw);
    this._text_tw = this.create_tween().set_parallel(true);
    this._text_tw.tween_property(this._tag, "modulate:a", 1.0, 0.18);
    this._text_tw.tween_property(this._text, "modulate:a", 1.0, 0.18);
  }

  /** Next line in the same session. */
  _next(line) {
    this._kill(this._seq_tw);
    this._kill(this._text_tw);
    this._kill(this._arrow_tw);
    this._line = line;
    this._typing = false;
    this._text_live = false;
    this._opened_at = this._now();   // a double tap must not skip the next line's typing
    this._bust.set_talking(false);
    this._apply_pause(line);
    const want_dim = bool(dget(line, "dim", true)) ? 1.0 : 0.0;
    if (absf(this._dim.modulate.a - want_dim) > 0.01) {
      this._fade_dim(want_dim, 0.2, Tween.TRANS_LINEAR, Tween.EASE_OUT);
    }
    this._begin_tap_hint();
    this.line_started.emit(str(dget(line, "id", "")));
    this._text_tw = this.create_tween();
    this._text_tw.tween_property(this._text, "modulate:a", 0.0, 0.15).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT);
    this._bust.transition(str(dget(line, "trans", "swap")), str(dget(line, "pose", "idle")), DialogueBox._arr(dget(line, "chain", [])),
      str(dget(line, "then_pose", "")), float(dget(line, "then_delay", 0.0)));
    this._seq_tw = this.create_tween();
    this._seq_tw.tween_interval(0.22);
    this._seq_tw.tween_callback(this.cb("_hide_arrow"));
    this._seq_tw.tween_interval(0.03);
    this._seq_tw.tween_callback(bindv(this.cb("_swap_text"), line));
    this._seq_tw.tween_callback(this.cb("_start_typing"));
  }

  _swap_text(line) {
    this._kill(this._text_tw);
    if (str(dget(line, "box_side", "")) !== this._box_side) {
      this._layout();
    }
    this._set_text(line);
    this._text.set_indexed("modulate:a", 1.0);
    this._tag.set_indexed("modulate:a", 1.0);
  }

  _advance() {
    const done_id = str(dget(this._line, "id", ""));
    if (done_id !== "") {
      this.line_finished.emit(done_id);
    }
    if (!this._is_open || this._closing) {
      return;   // a listener closed or restarted the box
    }
    if (this._queue.is_empty()) {
      this._dismiss();
      return;
    }
    const nxt = this._queue.pop_front();
    this._next(nxt);
  }

  _dismiss() {
    this._kill(this._seq_tw);
    this._kill(this._text_tw);
    this._kill(this._arrow_tw);
    this._kill(this._fade_tw);
    this._closing = true;
    this._typing = false;
    this._text_live = false;
    this._bust.set_talking(false);
    this._fade_tw = this.create_tween().set_parallel(true);
    this._fade_tw.tween_property(this._group, "modulate:a", 0.0, 0.15).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT);
    this._fade_tw.tween_property(this._bust, "modulate:a", 0.0, 0.15).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT);
    this._fade_dim(0.0, 0.55, Tween.TRANS_EXPO, Tween.EASE_OUT);
    this._seq_tw = this.create_tween();
    this._seq_tw.tween_interval(0.15);
    this._seq_tw.tween_callback(this.cb("_after_fade"));
    this._seq_tw.tween_interval(0.05);
    this._seq_tw.tween_callback(this.cb("_finish_close"));
  }

  _after_fade() {
    this._bust.deactivate();
    this._root.mouse_filter = Control.MOUSE_FILTER_IGNORE;
  }

  _finish_close() {
    this._seq_tw = null;
    this._is_open = false;
    this._closing = false;
    this._release_pause();
    this._highlights.clear();
    this._hole = new Rect2();
    this._dim.hole = this._hole;
    this._dim.ring = false;
    this._dim.queue_redraw();
    this._line = {};
    this.closed.emit();
    if (!this._is_open && !this._pending.is_empty()) {
      const lines = this._pending.duplicate();
      this._pending.clear();
      this.play(lines);
    }
    // Hide the layer once the dim has finished (unless a new line reopened it).
    if (!this._is_open) {
      const tw = this.create_tween();
      tw.tween_interval(0.4);
      tw.tween_callback(this.cb("_hide_if_idle"));
    }
  }

  _hide_if_idle() {
    if (!this._is_open) {
      this._root.visible = false;
      this.set_process(false);
    }
  }

  // ================================================================ typing
  _set_text(line) {
    this._text.text = str(dget(line, "text", ""));
    this._text.visible_characters = 0;
    this._total = this._text.get_total_character_count();
    if (this._total <= 0) {
      this._total = this._text.get_parsed_text().length;
    }
    this._chars_f = 0.0;
    this._last_tick = 0;
  }

  _start_typing() {
    this._seq_tw = null;
    this._text_live = true;
    this._typing = true;
    this._chars_f = 0.0;
    this._text.visible_characters = 0;
    this._bust.set_talking(true);
    if (this._total <= 0) {
      this._finish_typing();
    }
  }

  _finish_typing() {
    this._typing = false;
    this._text_live = true;
    this._text.visible_characters = -1;
    this._bust.set_talking(false);
    this._typed_at = this._now();
    this.line_typed.emit(str(dget(this._line, "id", "")));
    this._kill(this._arrow_tw);
    this._arrow_tw = this.create_tween();
    this._arrow_tw.tween_interval(0.06);
    this._arrow_tw.tween_property(this._arrow, "modulate:a", 1.0, 0.15);
    if (this._hint_this_line) {
      this._arrow_tw.parallel().tween_property(this._tap_hint, "modulate:a", 1.0, 0.15);
    }
  }

  _process(delta) {
    if (this._typing) {
      this._chars_f += delta * CPS;
      const n = int(this._chars_f);
      if (n >= this._total) {
        this._finish_typing();
      } else if (n !== this._text.visible_characters) {
        this._text.visible_characters = n;
        if (n - this._last_tick >= 2) {
          this._last_tick = n;
          Sfx.play("typewriter", 0.08);
        }
      }
    }
    if (!this._highlights.is_empty()) {
      this._update_hole();
      if (this._dim.ring) {
        this._ring_t += delta;
        this._dim.ring_alpha = 0.675 - 0.325 * cos(TAU * RING_HZ * this._ring_t);
        this._dim.queue_redraw();
      }
    }
  }

  // ================================================================ input
  _on_input(e) {
    let pressed = false;
    if (e instanceof InputEventMouseButton) {
      const mb = e;
      pressed = mb.pressed && mb.button_index === MOUSE_BUTTON_LEFT;
    } else if (e instanceof InputEventScreenTouch) {
      pressed = e.pressed;
    }
    if (!pressed) {
      return;
    }
    this._root.accept_event();
    const now = this._now();
    if (now - this._last_tap < TAP_DEDUPE) {
      return;
    }
    this._last_tap = now;
    if (!this._is_open || this._closing) {
      return;
    }
    if (now - this._opened_at < TAP_GUARD_OPEN) {
      return;
    }
    if (!this._text_live) {
      // Still in the lead-in: run the remaining choreography at once.
      if (this._seq_tw != null && this._seq_tw.is_valid()) {
        this._seq_tw.custom_step(5.0);
      }
      if (!this._text_live) {
        this._start_typing();
      }
      this._finish_typing();
      this._typed_at = now;
      return;
    }
    if (this._typing) {
      this._finish_typing();
      this._typed_at = now;
      return;
    }
    if (now - this._typed_at < TAP_GUARD_ADVANCE) {
      return;
    }
    this._advance();
  }

  // ================================================================ sim pause
  _apply_pause(line) {
    if (bool(dget(line, "pause_sim", false))) {
      if (!Game.sim_paused) {
        Game.sim_paused = true;
        this._paused_by_me = true;
      }
    } else {
      this._release_pause();
    }
  }

  _release_pause() {
    if (this._paused_by_me) {
      this._paused_by_me = false;
      Game.sim_paused = false;
    }
  }

  // ================================================================ dim
  _fade_dim(to, dur, trans, ease_type) {
    this._kill(this._dim_tw);
    this._dim_tw = this.create_tween();
    this._dim_tw.tween_property(this._dim, "modulate:a", to, dur).set_trans(trans).set_ease(ease_type);
  }

  _update_hole() {
    let r = new Rect2();
    let first = true;
    for (const c of this._highlights) {
      if (typeof_(c) !== TYPE_OBJECT || !is_instance_valid(c) || !(c instanceof Control)) {
        continue;
      }
      const ctl = c;
      if (!ctl.is_visible_in_tree()) {
        continue;
      }
      const xf = ctl.get_global_transform_with_canvas();
      const cr = new Rect2(xf.origin, ctl.size.mul(xf.get_scale()));
      if (first) {
        r = cr;
        first = false;
      } else {
        r = r.merge(cr);
      }
    }
    if (ne(r, this._hole)) {
      this._hole = r;
      this._dim.hole = r;
      this._dim.queue_redraw();
    }
  }

  // ================================================================ layout
  _layout() {
    if (this._root == null) {
      return;
    }
    const vp = this.get_viewport().get_visible_rect().size;
    this._box_side = str(dget(this._line, "box_side", ""));
    const span = this._box_span(vp.x);
    const bx = span.x;
    const w = span.y;
    const by = vp.y - BOX_BOTTOM - this._safe_bottom() - BOX_H;
    this._box.position = new Vector2(bx, by);
    this._box.size = new Vector2(w, BOX_H);
    this._tag.position = new Vector2(bx + TAG_INSET, by - TAG_OVERLAP);
    this._tag.size = TAG_SIZE;
    this._text.position = new Vector2(TEXT_PAD_X, this._text_y);
    this._text.size = new Vector2(w - TEXT_PAD_X * 2.0 + 8.0, LINE_PITCH * 3.0 + 12.0);
    this._arrow.size = ARROW_SIZE;
    this._arrow.position = new Vector2(bx + w * 0.5 - ARROW_SIZE.x * 0.5, by + BOX_H - ARROW_SIZE.y * 0.5);
    this._bust_clip.position = Vector2.ZERO;
    this._bust_clip.size = new Vector2(vp.x, by + BUST_CLIP_OVERLAP);
    // The narrator keeps her phone-width offset from the box's right edge, so
    // her cut-off waist always sits on the box: a wide window (desktop, tablet)
    // keeps the box phone-sized in the middle, where HEAD_X of the width put
    // her past the box's end with the cut line floating in mid-air (9 Nov).
    const base = this._box_span(BUST_BASE_W);
    const head_x = bx + w - (base.x + base.y - BUST_BASE_W * MunshiBust.HEAD_X);
    this._bust.layout_for(by, vp, head_x);
    this._paper.margin_x = TEXT_PAD_X - 12.0;
    this._paper.queue_redraw();
  }

  /** Box (x, width) for a viewport `vw` px wide and the current _box_side. */
  _box_span(vw) {
    let w = minf(BOX_W, vw - 70.0);
    let bx = (vw - w) * 0.5;
    if (this._box_side === "right" || this._box_side === "left") {
      w = minf(BOX_W_SIDE, vw - 2.0 * BOX_SIDE_MARGIN);
      bx = this._box_side === "right" ? vw - BOX_SIDE_MARGIN - w : BOX_SIDE_MARGIN;
    }
    return new Vector2(bx, w);
  }

  _safe_bottom() {
    if (!OS.has_feature("mobile")) {
      return 0.0;
    }
    const vp = this.get_viewport().get_visible_rect().size;
    const win = new Vector2(DisplayServer.window_get_size());
    const safe = new Rect2(DisplayServer.get_display_safe_area());
    const sy = vp.y / maxf(win.y, 1.0);
    return maxf((win.y - safe.end.y) * sy, 0.0);
  }

  _apply_metrics() {
    // Line pitch 31 px whatever Baloo 2's vertical metrics are; cap top at 60 px.
    // Measured on Baloo 2 alone: the body font's fallbacks (Devanagari) have
    // taller metrics, so measuring the font with them made the separation
    // about 11 px too tight (wrapped lines 20 px apart, crossing the rules).
    const asc = this._metric_font.get_ascent(FONT_SIZE);
    const h = this._metric_font.get_height(FONT_SIZE);
    const sep = int(roundf(LINE_PITCH - h));
    this._text.add_theme_constant_override("line_separation", sep);
    const cap = FONT_SIZE * 0.7;
    this._text_y = CAP_TOP - (asc - cap);
    this._paper.first_baseline = this._text_y + asc + 3.0;
    this._paper.pitch = LINE_PITCH;
    this._paper.lines = 3;
  }

  // ================================================================ fonts
  _make_fonts() {
    const main = load(MAIN_FONT);
    let base = main;
    let fallbacks = [];
    const mv = main instanceof FontVariation ? main : null;
    if (mv != null && mv.base_font != null) {
      base = mv.base_font;
      fallbacks = mv.fallbacks;
    }
    if (base == null) {
      base = ThemeDB.fallback_font;
    }
    this._body_font = this._variation(base, fallbacks, 560, 0);
    this._metric_font = this._variation(base, [], 560, 0);
    this._bold_font = this._variation(base, fallbacks, 800, 0);
    this._tag_font = this._variation(base, fallbacks, 800, 3);
  }

  _variation(base, fallbacks, weight, spacing) {
    const fv = new FontVariation();
    fv.base_font = base;
    fv.fallbacks = fallbacks;
    fv.variation_opentype = { [WGHT]: weight };
    fv.spacing_glyph = spacing;
    return fv;
  }

  // ================================================================ helpers
  _kill_all() {
    this._kill(this._seq_tw);
    this._kill(this._dim_tw);
    this._kill(this._fade_tw);
    this._kill(this._text_tw);
    this._kill(this._arrow_tw);
    this._seq_tw = null;
  }

  _kill(tw) {
    if (tw != null && tw.is_valid()) {
      tw.kill();
    }
  }

  _now() {
    return Refs.clock;
  }

  static _arr(v) {
    if (Array.isArray(v)) {
      return v;
    }
    return [];
  }
}

// ================================================================ drawing
/** Full-screen dim with an optional rectangular hole (4 rects, no shader)
 *  and an optional pulsing marigold ring around the hole. */
class _DimRect extends Control {
  alpha = 0.11;
  hole = new Rect2();
  ring = false;
  ring_alpha = 1.0;
  _ring_sb = null;

  _draw() {
    const size = this.size;
    const c = new Color(0.0, 0.0, 0.0, this.alpha);
    const full = new Rect2(Vector2.ZERO, size);
    if (this.hole.size.x <= 0.0 || this.hole.size.y <= 0.0) {
      this.draw_rect(full, c);
      return;
    }
    const h = this.hole.intersection(full);
    this.draw_rect(new Rect2(0.0, 0.0, size.x, h.position.y), c);
    this.draw_rect(new Rect2(0.0, h.end.y, size.x, size.y - h.end.y), c);
    this.draw_rect(new Rect2(0.0, h.position.y, h.position.x, h.size.y), c);
    this.draw_rect(new Rect2(h.end.x, h.position.y, size.x - h.end.x, h.size.y), c);
    if (this.ring) {
      if (this._ring_sb == null) {
        this._ring_sb = new StyleBoxFlat();
        this._ring_sb.draw_center = false;
        this._ring_sb.set_border_width_all(int(DialogueBox.RING_PX));
        this._ring_sb.set_corner_radius_all(18);
        this._ring_sb.anti_aliasing = true;
      }
      this._ring_sb.border_color = new Color(UiKit.MARIGOLD, this.ring_alpha);
      this.draw_style_box(this._ring_sb, h.grow(DialogueBox.RING_PAD));
    }
  }
}

/** Khata page: faint blue rules under each text line and a red margin line. */
class _RuledPaper extends Control {
  first_baseline = 70.0;
  pitch = 31.0;
  lines = 3;
  margin_x = 23.0;

  _draw() {
    const size = this.size;
    for (let i = 0; i < this.lines; i++) {
      const y = this.first_baseline + this.pitch * float(i);
      this.draw_line(new Vector2(14.0, y), new Vector2(size.x - 14.0, y), DialogueBox.C_RULE, 1.5, true);
    }
    this.draw_line(new Vector2(this.margin_x, 10.0), new Vector2(this.margin_x, size.y - 12.0), DialogueBox.C_MARGIN, 2.0, true);
  }
}

/** Brass name plaque with two rivets and a top highlight. */
class _Plaque extends Control {
  _sb = new StyleBoxFlat();

  constructor() {
    super();
    this._sb.bg_color = DialogueBox.C_BRASS;
    this._sb.set_corner_radius_all(8);
    this._sb.border_color = DialogueBox.C_BRASS_DARK;
    this._sb.set_border_width_all(2);
    this._sb.border_width_bottom = 4;
    this._sb.anti_aliasing = true;
  }

  _draw() {
    const size = this.size;
    this.draw_style_box(this._sb, new Rect2(Vector2.ZERO, size));
    this.draw_line(new Vector2(10.0, 5.0), new Vector2(size.x - 10.0, 5.0), new Color(DialogueBox.C_BRASS_HI, 0.85), 2.0, true);
    const ry = size.y * 0.5;
    this.draw_circle(new Vector2(11.0, ry), 3.5, DialogueBox.C_BRASS_DARK, true, -1.0, true);
    this.draw_circle(new Vector2(size.x - 11.0, ry), 3.5, DialogueBox.C_BRASS_DARK, true, -1.0, true);
    this.draw_circle(new Vector2(10.4, ry - 0.8), 1.4, DialogueBox.C_BRASS_HI, true, -1.0, true);
    this.draw_circle(new Vector2(size.x - 11.6, ry - 0.8), 1.4, DialogueBox.C_BRASS_HI, true, -1.0, true);
  }
}

/** ▼ continue mark (rounded maroon triangle; static, no bob). */
class _Arrow extends Control {
  _draw() {
    const w = this.size.x;
    const h = this.size.y;
    const pts = [new Vector2(3.0, 3.0), new Vector2(w - 3.0, 3.0), new Vector2(w * 0.5, h - 3.0)];
    this.draw_colored_polygon(pts, DialogueBox.C_ARROW);
    const ring = [pts[0], pts[1], pts[2], pts[0]];
    this.draw_polyline(ring, DialogueBox.C_ARROW, 5.0, true);
  }
}

export default DialogueBox;
