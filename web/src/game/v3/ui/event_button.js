// Port of scripts/v3/ui/event_button.gd @ d9433ed+ (17 Dec 2026, Godot 4.7.2). Keep in step.
import {
  Control, Vector2, Color, HORIZONTAL_ALIGNMENT_CENTER, PI, TAU, int, float, bool, maxi, maxf, clampf, absf, dget,
  is_dict, callable_valid, str,
} from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiButton } from './ui_button.js';

// Core and feel C6.4 (W2-HUD): the BARAAT button on the HUD, under the
// bottleneck meter (Hud places it at x 15, meter bottom + 12; SIZE 68 x 94 =
// a round 68 px button plus the caption, like STATS). Hud shows it only
// while Game.event_active() (a weekend window, or --event=on) and hides it
// with the other HUD extras in sheet and panel modes.
// The marigold ring around the button = progress toward the next goal of
// the event track (served / goal; full once every step is done); a red "!"
// while a finished step waits for its CLAIM. A tap, when the gate allows
// "event_button", emits pressed_event() (UiRoot opens the event panel,
// W2-ROOT; Hud.event_button() returns this control).

const SIZE = new Vector2(68, 94);
const FACE = new Vector2(68, 68);
const RING_W = 5.0;
const CAPTION = 'BARAAT';
const CAPTION_PX = 21;
const POLL_S = 1.0;

export class EventButton extends Control {
  static SIZE = SIZE;
  static FACE = FACE;
  static RING_W = RING_W;
  static CAPTION = CAPTION;
  static CAPTION_PX = CAPTION_PX;
  static POLL_S = POLL_S;

  /** (id: String) -> bool: Hud's gate (UiRoot.can_press). */
  gate = null;

  _btn = null;
  _ring = null;
  _badge = null;
  _caption = null;
  _progress = 0.0;
  _claimable = false;
  _poll = 0.0;

  constructor() {
    super();
    this.add_signals('pressed_event');
    this.custom_minimum_size = SIZE;
    this.size = SIZE;
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._btn = new UiButton('', UiKit.MAROON, FACE);
    this._btn.name = 'BaraatFace';
    this._btn.radius = FACE.y * 0.5;
    this._btn.lip_px = 5.0;
    this._btn.set_glyph('baraat', new Vector2(50, 50));
    this._btn.tapped.connect(this.cb('_on_tapped'));
    this.add_child(this._btn);
    this._ring = new Control();
    this._ring.name = 'Ring';
    this._ring.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._ring.size = FACE;
    this._ring.draw.connect(this.cb('_draw_ring'));
    this.add_child(this._ring);
    // Auto-translated like the STATS caption (the Label translates its msgid).
    this._caption = UiKit.label_in(this, CAPTION, new Vector2(-14, 70), new Vector2(SIZE.x + 28.0, 26), CAPTION_PX, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 5, UiKit.INK);
    this._caption.name = 'Caption';
    this._badge = new UiIcon('excl', new Vector2(26, 26), Color.WHITE, UiKit.BADGE_RED);
    this._badge.pad = 0.25;
    this._badge.position = new Vector2(-6, -6);
    this._badge.visible = false;
    this.add_child(this._badge);
    this.set_process(true);
  }

  _ready() {
    UiKit.gconnect('event_changed', this.cb('refresh'));
    this.refresh();
  }

  /** The round button face (the coach-hand / anchor target). */
  face() {
    return this._btn;
  }

  /** Re-reads Game.event_state(): ring progress and the CLAIM badge. */
  refresh(_v = null) {
    const st = Game.event_state();
    // Year one: a festival names its own button ("MELA").
    const cap = str(dget(st, 'button', CAPTION));
    if (cap !== '' && this._caption.text !== cap) {
      this._caption.text = cap;
    }
    const served = int(dget(st, 'served', 0));
    let p = 1.0;
    let claim = false;
    let prev_goal = 0;
    let found = false;
    const sv = dget(st, 'steps', []);
    if (Array.isArray(sv)) {
      for (const v of sv) {
        if (!is_dict(v)) {
          continue;
        }
        const step = v;
        if (bool(dget(step, 'done', false)) && !bool(dget(step, 'claimed', false))) {
          claim = true;
        }
        const goal = int(dget(step, 'goal', 0));
        if (!found && !bool(dget(step, 'done', false)) && goal > 0) {
          found = true;
          p = clampf(float(served - prev_goal) / maxf(1.0, float(goal - prev_goal)), 0.0, 1.0);
        }
        prev_goal = goal;
      }
    }
    if (!found && !(Array.isArray(sv) && !sv.is_empty())) {
      p = 0.0;
    }
    if (absf(p - this._progress) > 0.001 || claim !== this._claimable) {
      this._progress = p;
      this._claimable = claim;
      this._badge.visible = claim;
      this._ring.queue_redraw();
    }
  }

  _process(delta) {
    if (!this.is_visible_in_tree()) {
      return;
    }
    this._poll += delta;
    if (this._poll >= POLL_S) {
      this._poll = 0.0;
      this.refresh();
    }
  }

  _draw_ring() {
    const c = FACE.mul(0.5).sub(new Vector2(0.0, 2.0));
    const r = FACE.y * 0.5 - RING_W * 0.5 - 1.0;
    this._ring.draw_arc(c, r, 0.0, TAU, 48, new Color(0.0, 0.0, 0.0, 0.35), RING_W, true);
    if (this._progress > 0.005) {
      this._ring.draw_arc(c, r, -PI * 0.5, -PI * 0.5 + TAU * this._progress, maxi(6, int(48.0 * this._progress)), UiKit.MARIGOLD, RING_W, true);
    }
  }

  _on_tapped() {
    if (callable_valid(this.gate) && !bool(this.gate('event_button'))) {
      return;
    }
    this._btn.juice();
    this.pressed_event.emit();
  }
}
