// Port of scripts/v3/ui/visit_card.gd @ df58165 + friend visits steps 1-2 (uncommitted, 29 Nov 2026) (Godot 4.7.2). Keep in step.
import {
  Control, Panel, ColorRect, Tween, Vector2, Color, HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_CENTER,
  HORIZONTAL_ALIGNMENT_RIGHT, fmt, dget, dempty, is_dict, str, int, float, clampi,
} from '../../../gd/index.js';
import { Game, Sfx } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiButton } from './ui_button.js';
import { Fmt } from '../core/fmt.js';

// (No class_name: UiRoot preloads it.)
// Friend visits, step 1 (docs/visits/build-plan-step1.md, part D): the card
// a friend's link opens. It shows Game.visit_card(): the friend's dhaba
// (stage, highway, dishes, counter level, signboard, takings) and VISIT,
// which walks into it (step 2: Game.visit_enter_card(); NAMASTE, the visit
// count and the tip moved into the dhaba, visit_hud.gd). One line of
// status covers every other state (loading, already visited, daily limit,
// own link, no internet, closed dhaba, update needed).
// Like the quit question it sits on its own CanvasLayer and does not touch
// UiRoot.current_popup; UiRoot opens it while a card is waiting and free
// play is on, and handle_back() closes it. The game keeps running under it.
// Step 2 replaces this card with the walk-in visit.
// Captions are English only (Hindi is frozen; they join the Hindi backlog).

const DESIGN = new Vector2(560, 640);
const BTN = new Vector2(300, 88);
const DIM_ALPHA = 0.5;
const POLL_S = 0.2;
const ROW_Y = 228.0;
const ROW_H = 56.0;
const STAGE_NAMES = ['Chai cart', 'Shack', 'Dhaba'];
// Card states from which the dhaba can be walked into.
const VISITABLE = ['ready', 'already', 'limit', 'done'];
const STATUS = {
  'loading': 'Finding the dhaba…',
  'ready': 'Walk in, look around and say namaste for a tip.',
  'done': 'Namaste! Your friend will know you came by.',
  'already': 'You have said namaste here today. You can still look around.',
  'limit': 'You have visited %d dhabas today. You can still look around.',
  'own': 'This is your own dhaba. Send the link to a friend.',
  'offline': 'No internet. Try again in a bit.',
  'closed': 'This dhaba has closed.',
  'update': 'Update the game to see this dhaba.',
};

export class VisitCard extends Control {
  static DESIGN = DESIGN;
  static BTN = BTN;
  static DIM_ALPHA = DIM_ALPHA;
  static POLL_S = POLL_S;
  static ROW_Y = ROW_Y;
  static ROW_H = ROW_H;
  static STAGE_NAMES = STAGE_NAMES;
  static VISITABLE = VISITABLE;
  static STATUS = STATUS;

  namaste_button = null;   // step 2: the primary button, "VISIT" (walks in)
  close_button = null;

  _dim = null;
  _body = null;
  _title = null;
  _status = null;
  _rows = [];        // [{name: Label, value: Label}]
  _tw = null;
  _open = false;
  _poll = 0.0;
  _sig = '';

  constructor() {
    super();
    // signal closed()
    this.add_signals('closed');
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.visible = false;
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    this._layout();
  }

  is_open() {
    return this._open;
  }

  open() {
    if (this._open) {
      return;
    }
    this._open = true;
    this.visible = true;
    this._sig = '';
    this._refresh();
    this._layout();
    if (this._tw != null && this._tw.is_valid()) {
      this._tw.kill();
    }
    this._dim.color = this._dim.color.with_a(0.0);
    this._body.modulate = this._body.modulate.with_a(0.0);
    this._body.scale = Vector2.ONE.mul(this._fit() * 0.86);
    this._tw = this.create_tween().set_parallel(true);
    this._tw.tween_property(this._dim, 'color:a', DIM_ALPHA, 0.15);
    this._tw.tween_property(this._body, 'modulate:a', 1.0, 0.12);
    this._tw.tween_property(this._body, 'scale', Vector2.ONE.mul(this._fit()), 0.25).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
    Sfx.play('pop', 0.02);
  }

  close() {
    if (!this._open) {
      return;
    }
    this._open = false;
    Game.visit_close_card();
    if (this._tw != null && this._tw.is_valid()) {
      this._tw.kill();
    }
    this._tw = this.create_tween().set_parallel(true);
    this._tw.tween_property(this._dim, 'color:a', 0.0, 0.1);
    this._tw.tween_property(this._body, 'modulate:a', 0.0, 0.1);
    this._tw.chain().tween_callback(this.cb('hide'));
    this.closed.emit();
  }

  _process(delta) {
    if (!this._open) {
      return;
    }
    this._poll += delta;
    if (this._poll >= POLL_S) {
      this._poll = 0.0;
      this._refresh();
    }
  }

  /** The card's lines for a summary: [[caption, value], …]. Static so tests
   *  and the web port read the same text. */
  static lines_for(s) {
    return [
      ['Dishes on the menu', str(int(dget(s, 'dishes', 0)))],
      ['Counters at least', fmt('Lv %d', int(dget(s, 'low', 0)))],
      ['Signboard', int(dget(s, 'board', 0)) > 0 ? fmt('Lv %d', int(dget(s, 'board', 0))) : 'Not yet'],
      ['Takings', fmt('₹%s / min', Fmt.per_min(float(dget(s, 'rate', 0.0))))],
    ];
  }

  /** "Family Dhaba · NH 44" for a summary. */
  static title_for(s) {
    const stage = clampi(int(dget(s, 'stage', 0)), 0, STAGE_NAMES.size() - 1);
    const kind = int(dget(s, 'reno', 0)) > 0 ? 'Family Dhaba' : str(STAGE_NAMES[stage]);
    const loc = str(dget(Game.location_def(str(dget(s, 'loc', ''))), 'name', ''));
    return loc === '' ? kind : fmt('%s · %s', kind, loc);
  }

  _refresh() {
    const card = Game.visit_card();
    const state = str(dget(card, 'state', ''));
    const sig = state + '|' + str(dget(card, 'code', '')) + '|' + str(dget(card, 'tip', ''));
    if (sig === this._sig) {
      return;
    }
    this._sig = sig;
    if (state === '') {
      this.close();
      return;
    }
    const sv = dget(card, 'summary', null);
    const has = is_dict(sv) && !dempty(sv);
    this._title.text = has ? VisitCard.title_for(sv) : "A friend's dhaba";
    const lines = has ? VisitCard.lines_for(sv) : [];
    for (let i = 0; i < this._rows.size(); i++) {
      const r = this._rows[i];
      r['name'].visible = has;
      r['value'].visible = has;
      if (has) {
        r['name'].text = str(lines[i][0]);
        r['value'].text = str(lines[i][1]);
      }
    }
    let text = str(dget(STATUS, state, ''));
    if (state === 'limit') {
      text = fmt(text, int(dget(Game.visits_state(), 'visits_max', 3)));
    }
    if (state === 'done' && float(dget(card, 'tip', 0.0)) > 0.0) {
      text = fmt('Namaste! You got ₹%s for dropping in.', Fmt.money(float(card['tip'])));
    }
    this._status.text = text;
    // Step 2: the card's button walks in; NAMASTE is said inside the dhaba
    // (visit_hud.gd). A dhaba already visited today, or over today's limit,
    // can still be looked at.
    const can_visit = has && VISITABLE.has(state) && !dempty(dget(sv, 'st', {}))
      && Game.visit_block_reason() === '';
    this.namaste_button.visible = can_visit || state === 'loading';
    this.namaste_button.set_affordable(can_visit);
    this.namaste_button.set_caption('VISIT');
    this.close_button.set_caption('CLOSE');
  }

  _build() {
    this._dim = new ColorRect();
    this._dim.color = new Color(0, 0, 0, 0);
    this._dim.mouse_filter = Control.MOUSE_FILTER_STOP;
    this.add_child(this._dim);
    this._dim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._body = new Control();
    this._body.mouse_filter = Control.MOUSE_FILTER_STOP;
    this._body.size = DESIGN;
    this._body.pivot_offset = DESIGN.mul(0.5);
    this.add_child(this._body);
    const card = UiKit.panel(UiKit.PAPER, 26.0, 4, UiKit.MAROON);
    this._body.add_child(card);
    UiKit.place(card, Vector2.ZERO, DESIGN);
    const head = new Panel();
    head.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    const hsb = UiKit.box(UiKit.MAROON, 0.0);
    hsb.corner_radius_top_left = 26;
    hsb.corner_radius_top_right = 26;
    hsb.border_width_bottom = 5;
    hsb.border_color = UiKit.MARIGOLD;
    head.add_theme_stylebox_override('panel', hsb);
    this._body.add_child(head);
    UiKit.place(head, Vector2.ZERO, new Vector2(DESIGN.x, 92));
    UiKit.label_in(head, "A FRIEND'S DHABA", new Vector2(0, 12), new Vector2(DESIGN.x, 64), 32, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK);
    this._title = UiKit.label_in(this._body, '', new Vector2(24, 116), new Vector2(DESIGN.x - 48.0, 48), 34, UiKit.MAROON);
    this._status = UiKit.para(this._body, '', new Vector2(40, 168), DESIGN.x - 80.0, 22, UiKit.INK_SOFT, 2);
    this._status.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER;
    for (let i = 0; i < 4; i++) {
      const y = ROW_Y + 12.0 + float(i) * ROW_H;
      const n = UiKit.label_in(this._body, '', new Vector2(48, y), new Vector2(300, 40), 24, UiKit.INK_SOFT,
        HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
      const v = UiKit.label_in(this._body, '', new Vector2(DESIGN.x - 268.0, y), new Vector2(220, 40), 26, UiKit.INK,
        HORIZONTAL_ALIGNMENT_RIGHT);
      this._rows.append({ 'name': n, 'value': v });
    }
    this.namaste_button = new UiButton('VISIT', UiKit.SAFFRON, BTN);
    this.namaste_button.name = 'VisitNamaste';
    this.namaste_button.set_font_sizes(28);
    this.namaste_button.big_ring = true;
    this.namaste_button.position = new Vector2((DESIGN.x - BTN.x) * 0.5, DESIGN.y - BTN.y * 2.0 - 46.0);
    this.namaste_button.tapped.connect(this.cb('_on_namaste'));
    this._body.add_child(this.namaste_button);
    this.close_button = new UiButton('CLOSE', UiKit.TEAL_DARK, new Vector2(BTN.x, 68));
    this.close_button.name = 'VisitClose';
    this.close_button.set_font_sizes(24);
    this.close_button.press_sound = 'tap';
    this.close_button.position = new Vector2((DESIGN.x - BTN.x) * 0.5, DESIGN.y - 68.0 - 28.0);
    this.close_button.tapped.connect(this.cb('_on_close'));
    this._body.add_child(this.close_button);
  }

  _fit() {
    return UiKit.fit_scale(this.get_viewport(), DESIGN, new Vector2(40, 80));
  }

  _layout() {
    if (this._body == null) {
      return;
    }
    const vp = this.get_viewport().get_visible_rect().size;
    const s = this._fit();
    this._body.scale = new Vector2(s, s);
    this._body.position = vp.sub(DESIGN).mul(0.5).round();
  }

  /** VISIT: walks into the dhaba. Game swaps the dhabas and the scene
   *  reloads; this card (and the whole UI) goes with the old scene. */
  _on_namaste() {
    if (!VISITABLE.has(str(dget(Game.visit_card(), 'state', '')))) {
      return;
    }
    this.namaste_button.juice();
    if (Game.visit_enter_card()) {
      this._open = false;
      this.visible = false;
    }
  }

  _on_close() {
    this.close_button.juice();
    this.close();
  }
}
export default VisitCard;
