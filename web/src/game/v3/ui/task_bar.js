// Port of scripts/v3/ui/task_bar.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, Color, Vector2, Rect2, StyleBoxFlat, TextServer, Tween, InputEventMouseButton,
  HORIZONTAL_ALIGNMENT_LEFT, VERTICAL_ALIGNMENT_CENTER, MOUSE_BUTTON_LEFT, NOTIFICATION_TRANSLATION_CHANGED,
  str, float, bool, fmt, dget, is_dict,
  clampf, maxf, maxi, mini, absf, sin, randf, randf_range, PI,
} from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiButton } from './ui_button.js';
import { Hud } from './hud.js';
import { Fmt } from '../core/fmt.js';

// TASK strip (round 2 step 2, docs/round2/ui-proposal.md §3.9, mockups 01 /
// 02; owner decision 5: one task at a time), 696 x 78 at our 720 base: a
// peacock-teal painted strip with a marigold trim holding
//  - "TASK" (24 px) at the left,
//  - ONE task card (StripCard, 20 px text, a striped progress bar, the note
//    + reward greyed until it is done; done = the gold CLAIM card "CLAIM
//    [note] 700 · Pour 20 cups of chai"),
//  - "1/3": drops the other tasks (today's cards) as a view under the strip
//    for VIEW_S s or until tapped again; they can be claimed there too,
//  - the steel chest from the 3rd claim (Hud.revealed("chest")).
// Featured task: the first claimable task, else the one closest to done; it
// stays featured until it is claimed or another one can be claimed (no
// jumping while the progress of two tasks crosses). The slot order of
// Game.tasks is unchanged (the save is untouched).
// Emits claim_requested(slot) (Hud claims) and chest_tapped.
// FLOW track (2026-10-26, UX plan B4): an unfinished card is tappable too:
// goto_requested(slot) (Hud -> UiRoot opens the panel that does that task,
// with the coach hand when the player can pay for it).
// Language: "TASK" / "CLAIM" are drawn with tr() (redrawn on a language
// change); the task texts come translated from Game (Game.relocalize()).

const BAR_SIZE = new Vector2(696, 78);
const CARD_X = 84.0;
const CARD_Y = 10.0;
const CARD_H = 58.0;
const TITLE_PX = 24;
const ONE_SIZE = new Vector2(58, 52);
const CHEST_SIZE = new Vector2(66, 60);
const VIEW_Y = 84.0;
const VIEW_H = 112.0;
const VIEW_CARD = new Vector2(330, 92);
const VIEW_S = 6.0;

// StripCard constants (inner class TaskBar.StripCard).
const TEXT_PX = 20;
const TEXT_MIN_PX = 15;
const CLAIM_PX = 16;
const CLAIM_MIN_PX = 13;
const REWARD_PX = 20;
const REWARD_W = 128.0;
// The text's right edge keeps this gap to the reward note.
const NOTE_GAP = 10.0;

// TaskCard constants (inner class TaskBar.TaskCard).
const SPARKS = 5;

export class TaskBar extends Control {
  static BAR_SIZE = BAR_SIZE;
  static CARD_X = CARD_X;
  static CARD_Y = CARD_Y;
  static CARD_H = CARD_H;
  static TITLE_PX = TITLE_PX;
  static ONE_SIZE = ONE_SIZE;
  static CHEST_SIZE = CHEST_SIZE;
  static VIEW_Y = VIEW_Y;
  static VIEW_H = VIEW_H;
  static VIEW_CARD = VIEW_CARD;
  static VIEW_S = VIEW_S;

  /** The strip's card (the featured task). */
  strip_card = null;
  /** The 3-task view's cards, one per Game.tasks slot. */
  cards = [];
  chest = null;
  featured = -1;

  _chest_icon = null;
  _one = null;
  _view = null;
  _view_t = 0.0;
  _chest_pulse = 0.0;
  _chest_ready = false;
  _chest_on = false;
  // web: GDScript `_dirty`; renamed because CanvasItem (gd/canvas_item.js) keeps its redraw flag in this._dirty.
  _dirty_gd = false;
  _feat_key = '';

  constructor() {
    super();
    this.add_signals('claim_requested', 'chest_tapped', 'goto_requested');
    this.custom_minimum_size = BAR_SIZE;
    this.size = BAR_SIZE;
    this.mouse_filter = Control.MOUSE_FILTER_STOP;
    this.strip_card = new StripCard();
    this.strip_card.position = new Vector2(CARD_X, CARD_Y);
    this.strip_card.size = new Vector2(468, CARD_H);
    this.strip_card.pressed_card.connect(this.cb('_on_card_pressed'));
    this.add_child(this.strip_card);
    this._one = new UiButton('1/3', UiKit.TEAL_DARK, ONE_SIZE);
    this._one.name = 'OneOfThree';
    this._one.radius = 14.0;
    this._one.lip_px = 4.0;
    this._one.highlight = false;
    this._one.press_sound = 'tap';
    this._one.set_font_sizes(20);
    this._one.tapped.connect(this.cb('_toggle_view'));
    this.add_child(this._one);
    this._chest_icon = new UiIcon('peti', CHEST_SIZE);
    this._chest_icon.position = new Vector2(BAR_SIZE.x - 72.0, -4.0);
    this.add_child(this._chest_icon);
    this.chest = new Control();
    this.chest.mouse_filter = Control.MOUSE_FILTER_STOP;
    this.chest.position = this._chest_icon.position;
    this.chest.size = this._chest_icon.size;
    this.chest.gui_input.connect(this.cb('_on_chest_input'));
    this.add_child(this.chest);
    this._view = UiKit.panel(UiKit.TEAL, 18.0, 3, UiKit.MARIGOLD, true);
    this._view.name = 'TaskView';
    this._view.visible = false;
    this.add_child(this._view);
    UiKit.place(this._view, new Vector2(0, VIEW_Y), new Vector2(BAR_SIZE.x, VIEW_H));
    for (let i = 0; i < 3; i++) {
      const c = new TaskCard();
      c.slot = i;
      c.size = VIEW_CARD;
      c.visible = false;
      c.pressed_card.connect(this.cb('_on_card_pressed'));
      this._view.add_child(c);
      this.cards.append(c);
    }
    this._layout_strip();
    this.set_process(false);
  }

  _ready() {
    this.visibility_changed.connect(this.cb('_on_visibility_changed'));
    Game.tasks_changed.connect(this.cb('refresh'));
    Game.task_completed.connect(this.cb('_on_task_completed'));
    Game.task_claimed.connect(this.cb('_on_task_claimed'));
    // The chest (and the strip) come with Game's per-element reveal.
    UiKit.gconnect('hud_element_revealed', this.cb('refresh'));
    this.refresh();
  }

  /** The card that shows task `slot` right now (the strip's when it features
   *  it, else the 3-task view's; the strip's while the view is closed). */
  card_for_slot(slot) {
    if (slot === this.featured || !this._view.visible) {
      return this.strip_card;
    }
    if (slot >= 0 && slot < this.cards.size() && this.cards[slot].visible) {
      return this.cards[slot];
    }
    return this.strip_card;
  }

  is_view_open() {
    return this._view.visible;
  }

  refresh() {
    // Game.tasks_changed fires on every pour / sale: a hidden bar (under a
    // sheet or before its reveal) catches up when it shows again.
    if (!this.is_visible_in_tree()) {
      this._dirty_gd = true;
      return;
    }
    this._dirty_gd = false;
    const tasks = Game.tasks;
    this.featured = this._pick_featured(tasks);
    if (this.featured >= 0) {
      this.strip_card.slot = this.featured;
      this.strip_card.visible = true;
      this.strip_card.set_task(tasks[this.featured]);
    } else {
      this.strip_card.visible = false;
    }
    let n = 0;
    for (const t of tasks) {
      if (is_dict(t)) {
        n += 1;
      }
    }
    this._one.set_caption(fmt('%d/%d', mini(1, n), n));
    this._one.visible = n > 1;
    this._fill_view(tasks);
    this._chest_on = Hud.revealed('chest');
    this._chest_ready = Game.chest_ready();
    this._chest_icon.visible = this._chest_on;
    this.chest.visible = this._chest_on;
    this._layout_strip();
    this.set_process(this._chest_ready || this._view.visible || this.strip_card.done);
    if (!this._chest_ready) {
      this._chest_icon.scale = Vector2.ONE;
      this._chest_icon.rotation = 0.0;
    }
    this.queue_redraw();
  }

  /** First claimable, else keep the current one (unless it is gone), else the
   *  one closest to done. */
  _pick_featured(tasks) {
    for (let i = 0; i < tasks.size(); i++) {
      if (is_dict(tasks[i]) && bool(dget(tasks[i], 'done', false))) {
        this._feat_key = TaskBar._key(tasks[i]);
        return i;
      }
    }
    if (this.featured >= 0 && this.featured < tasks.size() && is_dict(tasks[this.featured]) && TaskBar._key(tasks[this.featured]) === this._feat_key) {
      return this.featured;
    }
    let best = -1;
    let best_r = -1.0;
    for (let i = 0; i < tasks.size(); i++) {
      if (!is_dict(tasks[i])) {
        continue;
      }
      const d = tasks[i];
      const r = float(dget(d, 'progress', 0.0)) / maxf(float(dget(d, 'target', 1.0)), 0.0001);
      if (r > best_r) {
        best_r = r;
        best = i;
      }
    }
    this._feat_key = best >= 0 ? TaskBar._key(tasks[best]) : '';
    return best;
  }

  static _key(t) {
    if (!is_dict(t)) {
      return '';
    }
    const d = t;
    return fmt('%s|%s', dget(d, 'id', ''), dget(d, 'text', ''));
  }

  _layout_strip() {
    let right = BAR_SIZE.x - 10.0;
    if (this._chest_on) {
      right = BAR_SIZE.x - 78.0;
    }
    const one_x = right - ONE_SIZE.x;
    this._one.position = new Vector2(one_x, (BAR_SIZE.y - ONE_SIZE.y) * 0.5 - 1.0);
    const w = (this._one.visible ? one_x - 10.0 : right) - CARD_X;
    if (absf(this.strip_card.size.x - w) > 0.5) {
      this.strip_card.size = new Vector2(w, CARD_H);
      this.strip_card._fit();
      this.strip_card.queue_redraw();
    }
  }

  _fill_view(tasks) {
    const others = [];
    for (let i = 0; i < this.cards.size(); i++) {
      const c = this.cards[i];
      if (i < tasks.size() && is_dict(tasks[i]) && i !== this.featured) {
        c.visible = true;
        c.set_task(tasks[i]);
        others.append(c);
      } else {
        c.visible = false;
      }
    }
    const gap = 12.0;
    const cw = (BAR_SIZE.x - 24.0 - gap * float(maxi(others.size() - 1, 0))) / float(maxi(others.size(), 1));
    for (let k = 0; k < others.size(); k++) {
      const c = others[k];
      c.size = new Vector2(cw, VIEW_CARD.y);
      c.position = new Vector2(12.0 + float(k) * (cw + gap), 10.0);
    }
    if (others.is_empty()) {
      this._view.visible = false;
    }
  }

  _toggle_view() {
    if (this._view.visible) {
      this._view.visible = false;
      this.set_process(this._chest_ready || this.strip_card.done);
      return;
    }
    this._fill_view(Game.tasks);
    this._view.visible = true;
    this._view.modulate = this._view.modulate.with_a(0.0);
    this._view.set_indexed('position:y', VIEW_Y - 8.0);
    const tw = this._view.create_tween().set_parallel(true);
    tw.tween_property(this._view, 'modulate:a', 1.0, 0.12);
    tw.tween_property(this._view, 'position:y', VIEW_Y, 0.15).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT);
    this._view_t = VIEW_S;
    this.set_process(true);
  }

  _on_visibility_changed() {
    if (!this.is_visible_in_tree()) {
      this._view.visible = false;
    }
    if (this._dirty_gd && this.is_visible_in_tree()) {
      this.refresh();
    }
  }

  _on_task_completed(_slot) {
    this.refresh();
  }

  _on_task_claimed(_slot, _reward) {
    this.refresh();
  }

  _on_card_pressed(slot) {
    const t = slot >= 0 && slot < Game.tasks.size() ? Game.tasks[slot] : null;
    if (is_dict(t) && !bool(dget(t, 'done', false))) {
      this.goto_requested.emit(slot);
      return;
    }
    this.claim_requested.emit(slot);
  }

  _on_chest_input(event) {
    if (event instanceof InputEventMouseButton) {
      const mb = event;
      if (mb.pressed && mb.button_index === MOUSE_BUTTON_LEFT) {
        this.chest.accept_event();
        this.chest_tapped.emit();
      }
    }
  }

  _process(delta) {
    if (this._view.visible) {
      this._view_t -= delta;
      if (this._view_t <= 0.0) {
        this._view.visible = false;
      }
    }
    if (this.strip_card.done) {
      this.strip_card.tick(delta);
    }
    if (this._chest_ready && this._chest_on) {
      // Ready chest: a gentle wobble so it asks to be opened.
      this._chest_pulse += delta;
      this._chest_icon.pivot_offset = this._chest_icon.size.mul(new Vector2(0.5, 0.9));
      const w = sin(this._chest_pulse * 9.0) * 0.06 * maxf(0.0, sin(this._chest_pulse * 2.2));
      this._chest_icon.rotation = w;
      this._chest_icon.scale = Vector2.ONE.mul(1.0 + absf(w) * 0.8);
    }
    if (!this._view.visible && !this._chest_ready && !this.strip_card.done) {
      this.set_process(false);
    }
  }

  _draw() {
    const r = new Rect2(Vector2.ZERO, this.size);
    UiIcon.fill(this, UiIcon.rrect_pts(r, 18.0), UiKit.TEAL);
    UiIcon.outline(this, UiIcon.rrect_pts(r.grow(-4.0), 14.0), UiKit.MARIGOLD, 2.5);
    const f = UiKit.font_bold();
    const base = this.size.y * 0.5 + (f.get_ascent(TITLE_PX) - f.get_descent(TITLE_PX)) * 0.5;
    const title = this.tr('TASK');
    this.draw_string_outline(f, new Vector2(16, base), title, HORIZONTAL_ALIGNMENT_LEFT, -1, TITLE_PX, 4, UiKit.TEAL_DARK);
    this.draw_string(f, new Vector2(16, base), title, HORIZONTAL_ALIGNMENT_LEFT, -1, TITLE_PX, Color.WHITE);
  }

  _notification(what) {
    if (what === NOTIFICATION_TRANSLATION_CHANGED) {
      this.queue_redraw();
      this.strip_card.queue_redraw();
      for (const c of this.cards) {
        c.queue_redraw();
      }
    }
  }
}

// ================================================================ strip card
/** The one task on the strip: text, striped progress bar and the reward
 *  (greyed until done); done = the gold CLAIM card. A tap on a done card
 *  emits pressed_card(slot).
 *  The task text is never cut (round 2 step 2 QA: "Build the lassi counter
 *  (needs 2 w…" lost its last word, and the strip is the only place that
 *  shows the featured task): it takes all the room up to the reward note,
 *  then shrinks from TEXT_PX to TEXT_MIN_PX; on the CLAIM card it wraps to
 *  two lines at CLAIM_PX, then shrinks to CLAIM_MIN_PX. An ellipsis is left
 *  only as a last resort for a text no task can produce today
 *  (text_fits() = false; the QA measure lists every task text).
 *  (Inner class TaskBar.StripCard.) */
export class StripCard extends Control {
  static TEXT_PX = TEXT_PX;
  static TEXT_MIN_PX = TEXT_MIN_PX;
  static CLAIM_PX = CLAIM_PX;
  static CLAIM_MIN_PX = CLAIM_MIN_PX;
  static REWARD_PX = REWARD_PX;
  static REWARD_W = REWARD_W;
  static NOTE_GAP = NOTE_GAP;

  slot = 0;
  done = false;
  progress = 0.0;
  target = 1.0;
  prog_text = '';
  reward_text = '';
  text = '';
  /** Font size of the task text in the progress state. */
  text_px = TEXT_PX;
  /** The CLAIM card's text: 1 or 2 lines at claim_px. */
  claim_lines = [];
  claim_px = CLAIM_PX;
  _text_fits = true;
  _claim_fits = true;
  _label = null;
  _sb = null;
  _press_t = 0.0;
  _glow_t = 0.0;
  /** The CLAIM card's pulsing outer ring, drawn once; tick() pulses its
   *  modulate.a instead of redrawing the whole card every frame (build
   *  optimisation, docs/optimise/report.md; same pixels). */
  _glow = null;

  constructor() {
    super();
    this.add_signals('pressed_card');
    this.mouse_filter = Control.MOUSE_FILTER_STOP;
    this.set_meta('ui_radius', 12.0);
    this._sb = new StyleBoxFlat();
    this._sb.set_corner_radius_all(12);
    this._sb.anti_aliasing = true;
    this._label = UiKit.label('', TEXT_PX, UiKit.INK, 0, UiKit.INK, 'body');
    this._label.autowrap_mode = TextServer.AUTOWRAP_OFF;
    this._label.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS;
    this._label.clip_text = true;
    this._label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this.add_child(this._label);
    this._glow = new Control();
    this._glow.name = 'ClaimGlow';
    this._glow.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._glow.visible = false;
    this._glow.draw.connect(this.cb('_draw_glow'));
    this.add_child(this._glow);
    this.resized.connect(this.cb('_fit'));
    this.resized.connect(this.cb('_size_glow'));
  }

  _ready() {
    this._fit();
    this._size_glow();
  }

  /** True when the whole task text shows in both states at this size. */
  text_fits() {
    return this._text_fits && this._claim_fits;
  }

  /** Lays out the text for the current size, text and reward: the label
   *  runs up to the reward note (whose x depends on the reward's width) and
   *  takes the largest font size that fits; the CLAIM card's lines are
   *  wrapped here too, so _draw only draws. */
  _fit() {
    const fb = UiKit.font_body();
    const rw = UiKit.font_bold().get_string_size(this.reward_text, HORIZONTAL_ALIGNMENT_LEFT, -1, REWARD_PX).x;
    const w = maxf(this._note_x(rw) - NOTE_GAP - 12.0, 40.0);
    this.text_px = TEXT_PX;
    while (this.text_px > TEXT_MIN_PX && StripCard._width(fb, this.text, this.text_px) > w - 1.0) {
      this.text_px -= 1;
    }
    this._text_fits = StripCard._width(fb, this.text, this.text_px) <= w - 1.0;
    this._label.add_theme_font_size_override('font_size', this.text_px);
    UiKit.place(this._label, new Vector2(12, 2), new Vector2(w, 30));
    this._fit_claim(fb);
  }

  /** x of the greyed reward note in the progress state (reward width `rw`). */
  _note_x(rw) {
    return this.size.x - 14.0 - rw - 34.0;
  }

  /** x where the CLAIM card's text starts, after "CLAIM [note] <reward>". */
  _claim_text_x() {
    const tw = UiKit.font_bold().get_string_size(this.reward_text, HORIZONTAL_ALIGNMENT_LEFT, -1, 22).x;
    return 126.0 + 36.0 + tw + 16.0;
  }

  _fit_claim(fb) {
    this.claim_lines = [];
    this.claim_px = CLAIM_PX;
    this._claim_fits = true;
    const room = this.size.x - this._claim_text_x() - 10.0;
    if (this.text === '' || room <= 40.0) {
      this._claim_fits = this.text === '';
      return;
    }
    if (StripCard._width(fb, this.text, CLAIM_PX) <= room) {
      this.claim_lines = [this.text];
      return;
    }
    let px = CLAIM_PX;
    while (px >= CLAIM_MIN_PX) {
      const lines = StripCard._wrap2(fb, this.text, px, room);
      if (lines.size() > 0) {
        this.claim_lines = lines;
        this.claim_px = px;
        return;
      }
      px -= 1;
    }
    // Last resort (no task text needs it): two lines, the second cut.
    this._claim_fits = false;
    this.claim_px = CLAIM_MIN_PX;
    const words = this.text.gsplit(' ', false);
    let first = '';
    let k = 0;
    while (k < words.size()) {
      const trial = first === '' ? words[k] : first + ' ' + words[k];
      if (first !== '' && StripCard._width(fb, trial, this.claim_px) > room) {
        break;
      }
      first = trial;
      k += 1;
    }
    const rest = words.slice(k).join(' ');
    this.claim_lines = [StripCard._fit_text(fb, first, this.claim_px, room)];
    if (rest !== '') {
      this.claim_lines.append(StripCard._fit_text(fb, rest, this.claim_px, room));
    }
  }

  /** Greedy word wrap into at most two lines of width `w`; empty when the
   *  text needs more (or one word alone is wider than `w`). */
  static _wrap2(f, s, px, w) {
    const words = s.gsplit(' ', false);
    const lines = [];
    let cur = '';
    for (const word of words) {
      const trial = cur === '' ? word : cur + ' ' + word;
      if (StripCard._width(f, trial, px) <= w) {
        cur = trial;
        continue;
      }
      if (cur === '' || lines.size() >= 1) {
        return [];
      }
      lines.append(cur);
      cur = word;
      if (StripCard._width(f, cur, px) > w) {
        return [];
      }
    }
    if (cur !== '') {
      lines.append(cur);
    }
    return lines.size() <= 2 ? lines : [];
  }

  static _width(f, s, px) {
    return f.get_string_size(s, HORIZONTAL_ALIGNMENT_LEFT, -1, px).x;
  }

  set_task(t) {
    if (this._label.size.x < 1.0) {
      this._fit();
    }
    const new_done = bool(dget(t, 'done', false));
    const new_prog = float(dget(t, 'progress', 0.0));
    const new_target = maxf(float(dget(t, 'target', 1.0)), 0.0001);
    const new_text = str(dget(t, 'text', ''));
    const new_reward = Fmt.price(float(dget(t, 'reward', 0.0)));
    if (new_done === this.done && new_prog === this.progress && new_target === this.target && new_text === this.text
        && new_reward === this.reward_text && this.prog_text !== '') {
      return;
    }
    const refit = new_text !== this.text || new_reward !== this.reward_text || this.prog_text === '';
    this.done = new_done;
    this.progress = new_prog;
    this.target = new_target;
    this.text = new_text;
    this.reward_text = new_reward;
    this.prog_text = Fmt.progress(this.progress, this.target, bool(dget(t, 'money', false)));
    this._label.text = this.text;
    this._label.visible = !this.done;
    this._glow.visible = this.done;
    this._pulse_glow();
    if (refit) {
      this._fit();
    }
    this.queue_redraw();
  }

  tick(delta) {
    this._glow_t += delta;
    if (this._press_t > 0.0) {
      this._press_t = maxf(0.0, this._press_t - delta);
      if (this._press_t <= 0.0) {
        this.queue_redraw();
      }
    }
    this._pulse_glow();
  }

  _pulse_glow() {
    const k = 0.5 + 0.5 * sin(this._glow_t * 4.0);
    this._glow.modulate = this._glow.modulate.with_a(0.25 + 0.4 * k);
  }

  _size_glow() {
    this._glow.position = Vector2.ZERO;
    this._glow.size = this.size;
    this._glow.queue_redraw();
  }

  /** The outer ring at full alpha (its modulate.a carries the pulse). */
  _draw_glow() {
    const r = new Rect2(Vector2.ZERO, this._glow.size);
    UiIcon.outline(this._glow, UiIcon.rrect_pts(r.grow(2.0), 14.0), new Color(1.0, 0.88, 0.5, 1.0), 3.0);
  }

  _gui_input(event) {
    if (event instanceof InputEventMouseButton) {
      const mb = event;
      if (mb.pressed && mb.button_index === MOUSE_BUTTON_LEFT) {
        this.accept_event();
        if (this.done) {
          this._press_t = 0.1;
          this.queue_redraw();
        } else {
          // FLOW: an unfinished card leads to its button (TaskBar).
          UiKit.ripple(this);
        }
        this.pressed_card.emit(this.slot);
      }
    }
  }

  _draw() {
    const r = new Rect2(Vector2.ZERO, this.size);
    const f = UiKit.font_bold();
    if (this.done) {
      this._sb.bg_color = this._press_t > 0.0 ? UiKit.CLAIM_DARK : UiKit.CLAIM;
      this.draw_style_box(this._sb, r);
      UiIcon.outline(this, UiIcon.rrect_pts(r.grow(-1.5), 11.0), new Color(1.0, 0.92, 0.66, 0.95), 2.0);
      // (The pulsing outer ring is the _glow child.)
      const cy = this.size.y * 0.5;
      UiIcon.glyph(this, this.tr('CLAIM'), new Vector2(62.0, cy), 25.0, UiKit.CLAIM_TEXT);
      const tw = f.get_string_size(this.reward_text, HORIZONTAL_ALIGNMENT_LEFT, -1, 22).x;
      const x0 = 126.0;
      UiIcon.note(this, new Rect2(x0, cy - 10.0, 30.0, 20.0));
      UiIcon.glyph(this, this.reward_text, new Vector2(x0 + 36.0 + tw * 0.5, cy), 22.0, UiKit.CLAIM_TEXT);
      // The text (laid out by _fit_claim): one line, or two centred on cy.
      const tx = this._claim_text_x();
      const fb = UiKit.font_body();
      const asc = fb.get_ascent(this.claim_px);
      const desc = fb.get_descent(this.claim_px);
      // The body font's ascent + descent is about 2x its size: lines
      // are spaced by the size itself so two fit the 58 px card.
      const adv = float(this.claim_px) * 1.2;
      const n = this.claim_lines.size();
      let base = cy + (asc - desc) * 0.5 - adv * 0.5 * float(maxi(n - 1, 0));
      for (const line of this.claim_lines) {
        this.draw_string(fb, new Vector2(tx, base), line, HORIZONTAL_ALIGNMENT_LEFT, -1, this.claim_px, UiKit.CLAIM_TEXT);
        base += adv;
      }
      return;
    }
    this._sb.bg_color = UiKit.CARD;
    this.draw_style_box(this._sb, r);
    this.draw_line(new Vector2(12.0, this.size.y - 1.0), new Vector2(this.size.x - 12.0, this.size.y - 1.0), new Color(0, 0, 0, 0.12), 2.0);
    // striped progress bar
    const bar = new Rect2(12.0, 34.0, this.size.x - REWARD_W - 24.0, 16.0);
    const rr = UiIcon.rrect_pts(bar, 8.0);
    UiIcon.fill(this, rr, UiKit.TEAL_DARK);
    const ratio = clampf(this.progress / this.target, 0.0, 1.0);
    if (ratio > 0.0) {
      const fw = maxf(bar.size.y, bar.size.x * ratio);
      UiIcon.fill(this, UiIcon.rrect_pts(new Rect2(bar.position, new Vector2(fw, bar.size.y)), 8.0), UiKit.TEAL_LIGHT);
    }
    UiIcon.glyph(this, this.prog_text, bar.get_center(), 12.0, Color.WHITE, 3, UiKit.TEAL_DARK);
    // The reward, greyed until the task is done.
    const cy2 = this.size.y * 0.5;
    const rw = f.get_string_size(this.reward_text, HORIZONTAL_ALIGNMENT_LEFT, -1, 20).x;
    const x1 = this.size.x - 14.0 - rw - 34.0;
    const n_rect = new Rect2(x1, cy2 - 9.0, 28.0, 18.0);
    UiIcon.note(this, n_rect);
    this.draw_rect(n_rect.grow(1.0), new Color(UiKit.CARD, 0.45));
    UiIcon.glyph(this, this.reward_text, new Vector2(x1 + 34.0 + rw * 0.5, cy2), 20.0, new Color(UiKit.INK_SOFT, 0.75));
  }

  static _fit_text(f, s, px, w) {
    if (f.get_string_size(s, HORIZONTAL_ALIGNMENT_LEFT, -1, px).x <= w) {
      return s;
    }
    let t = s;
    while (t.length > 1 && f.get_string_size(t + '…', HORIZONTAL_ALIGNMENT_LEFT, -1, px).x > w) {
      t = t.substr(0, t.length - 1);
    }
    return t.strip_edges() + '…';
  }
}
TaskBar.StripCard = StripCard;

// ================================================================ view card
/** One task in the 3-task view (and the shape of the old KAAM card): text,
 *  striped progress bar; done = saffron-gold "CLAIM" + note + reward with
 *  edge sparkles; pressing it darkens it for 0.1 s.
 *  (Inner class TaskBar.TaskCard.) */
export class TaskCard extends Control {
  static SPARKS = SPARKS;

  slot = 0;
  done = false;
  progress = 0.0;
  target = 1.0;
  prog_text = '';
  reward_text = '';
  _reward = -1.0;
  _label = null;
  _press_t = 0.0;
  _sp_t = [];
  _sp_x = [];
  _sp_top = [];
  _sb = null;
  /** J16 sparkles live on their own child so only it redraws every frame. */
  _sparks = null;

  constructor() {
    super();
    this.add_signals('pressed_card');
    this.mouse_filter = Control.MOUSE_FILTER_STOP;
    this.set_meta('ui_radius', 12.0);
    this._sb = new StyleBoxFlat();
    this._sb.set_corner_radius_all(12);
    this._sb.anti_aliasing = true;
    this._label = UiKit.label('', 17, UiKit.INK_SOFT, 0, UiKit.INK, 'body');
    this._label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
    this._label.max_lines_visible = 2;
    this._label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this._label.add_theme_constant_override('line_spacing', -7);
    this.add_child(this._label);
    this._label.position = new Vector2(10, 2);
    this._label.size = new Vector2(199, 50);
    this._sparks = new Control();
    this._sparks.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.add_child(this._sparks);
    this._sparks.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._sparks.draw.connect(this.cb('_draw_sparks'));
    this._sp_t.resize(SPARKS);
    this._sp_x.resize(SPARKS);
    this._sp_top.resize(SPARKS);
    for (let i = 0; i < SPARKS; i++) {
      this._reset_spark(i, true);
    }
    this.resized.connect(this.cb('_fit'));
    this.set_process(false);
  }

  _fit() {
    this._label.size = new Vector2(maxf(this.size.x - 20.0, 20.0), 50);
  }

  set_task(t) {
    const was_done = this.done;
    const new_done = bool(dget(t, 'done', false));
    const new_prog = float(dget(t, 'progress', 0.0));
    const new_target = maxf(float(dget(t, 'target', 1.0)), 0.0001);
    const new_text = str(dget(t, 'text', ''));
    const new_reward = float(dget(t, 'reward', 0.0));
    if (new_done === this.done && new_prog === this.progress && new_target === this.target && new_text === this._label.text
        && new_reward === this._reward && this.prog_text !== '') {
      return;   // nothing visible changed: no redraw
    }
    this._reward = new_reward;
    this.done = new_done;
    if (this.done && !was_done) {
      for (let i = 0; i < SPARKS; i++) {
        this._reset_spark(i, true);
      }
    }
    this.progress = new_prog;
    this.target = new_target;
    this.prog_text = Fmt.progress(this.progress, this.target, bool(dget(t, 'money', false)));
    this.reward_text = Fmt.price(new_reward);
    this._label.text = new_text;
    this._label.visible = !this.done;
    this.set_process(this.done || this._press_t > 0.0);
    this.queue_redraw();
  }

  _reset_spark(i, first) {
    // negative t = waiting; each sparkle twinkles for 0.4 s at a random spot
    this._sp_t[i] = first ? -randf_range(0.0, 0.9) : -randf_range(0.05, 0.6);
    this._sp_x[i] = randf_range(0.08, 0.92);
    this._sp_top[i] = randf() < 0.5 ? 1 : 0;
  }

  _gui_input(event) {
    if (event instanceof InputEventMouseButton) {
      const mb = event;
      if (mb.pressed && mb.button_index === MOUSE_BUTTON_LEFT) {
        this.accept_event();
        if (this.done) {
          this._press_t = 0.1;
          this.set_process(true);
          this.queue_redraw();
        } else {
          // FLOW: an unfinished card leads to its button (TaskBar).
          UiKit.ripple(this);
        }
        this.pressed_card.emit(this.slot);
      }
    }
  }

  _process(delta) {
    if (this._press_t > 0.0) {
      this._press_t = maxf(0.0, this._press_t - delta);
      if (this._press_t <= 0.0) {
        this.queue_redraw();
      }
    }
    if (this.done) {
      for (let i = 0; i < SPARKS; i++) {
        this._sp_t[i] = this._sp_t[i] + delta;
        if (this._sp_t[i] >= 0.4) {
          this._reset_spark(i, false);
        }
      }
      this._sparks.queue_redraw();
    } else if (this._press_t <= 0.0) {
      this.set_process(false);
      this._sparks.queue_redraw();
    }
  }

  _draw_sparks() {
    if (!this.done) {
      return;
    }
    const w = this._sparks.size.x;
    const h = this._sparks.size.y;
    for (let i = 0; i < SPARKS; i++) {
      const t = this._sp_t[i];
      if (t < 0.0) {
        continue;
      }
      const k = sin(clampf(t / 0.4, 0.0, 1.0) * PI);
      const s = 5.0 + 3.0 * k;
      const p = new Vector2(this._sp_x[i] * w, this._sp_top[i] === 1 ? 1.0 : h - 1.0);
      this._sparks.draw_rect(new Rect2(p.sub(new Vector2(s, s).mul(0.5)), new Vector2(s, s)), new Color(1, 1, 1, k));
      this._sparks.draw_rect(new Rect2(p.sub(new Vector2(s * 0.2, s * 1.1)), new Vector2(s * 0.4, s * 2.2)), new Color(1, 1, 1, k * 0.7));
    }
  }

  _draw() {
    const r = new Rect2(Vector2.ZERO, this.size);
    if (this.done) {
      const face = this._press_t > 0.0 ? UiKit.CLAIM_DARK : UiKit.CLAIM;
      this._sb.bg_color = face;
      this.draw_style_box(this._sb, r);
      UiIcon.outline(this, UiIcon.rrect_pts(r.grow(-1.5), 11.0), new Color(1.0, 0.92, 0.66, 0.95), 2.0);
      UiIcon.outline(this, UiIcon.rrect_pts(r.grow(1.0), 13.0), new Color(1.0, 0.88, 0.5, 0.45), 3.0);
      UiIcon.glyph(this, this.tr('CLAIM'), new Vector2(this.size.x * 0.5, this.size.y * 0.34), 26.0, UiKit.CLAIM_TEXT);
      const f = UiKit.font_bold();
      const tw = f.get_string_size(this.reward_text, HORIZONTAL_ALIGNMENT_LEFT, -1, 22).x;
      const total = 30.0 + 6.0 + tw;
      const x0 = (this.size.x - total) * 0.5;
      UiIcon.note(this, new Rect2(x0, this.size.y * 0.7 - 10.0, 30.0, 20.0));
      UiIcon.glyph(this, this.reward_text, new Vector2(x0 + 36.0 + tw * 0.5, this.size.y * 0.7), 22.0, UiKit.CLAIM_TEXT);
      return;
    }
    this._sb.bg_color = UiKit.CARD;
    this.draw_style_box(this._sb, r);
    this.draw_line(new Vector2(12.0, this.size.y - 1.0), new Vector2(this.size.x - 12.0, this.size.y - 1.0), new Color(0, 0, 0, 0.12), 2.0);
    const bar = new Rect2(10.0, this.size.y - 32.0, this.size.x - 20.0, 22.0);
    const rr = UiIcon.rrect_pts(bar, 11.0);
    UiIcon.fill(this, rr, UiKit.TEAL_DARK);
    const ratio = clampf(this.progress / this.target, 0.0, 1.0);
    if (ratio > 0.0) {
      const fw = maxf(bar.size.y, bar.size.x * ratio);
      UiIcon.fill(this, UiIcon.rrect_pts(new Rect2(bar.position, new Vector2(fw, bar.size.y)), 11.0), UiKit.TEAL_LIGHT);
    }
    UiIcon.glyph(this, this.prog_text, bar.get_center(), 15.0, Color.WHITE, 4, UiKit.TEAL_DARK);
  }
}
TaskBar.TaskCard = TaskCard;
