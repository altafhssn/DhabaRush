// Port of scripts/v3/ui/gift_popup.gd @ 393558f+ (17 Dec 2026, Stage 2, Godot 4.7.2). Keep in step.
import {
  Control, Panel, Node, Vector2, Color, OS, HORIZONTAL_ALIGNMENT_CENTER,
  print, fmt, str, int, float, bool, dget, is_dict, is_array, clampi, TextServer, HORIZONTAL_ALIGNMENT_LEFT,
  VERTICAL_ALIGNMENT_CENTER,
} from '../../../gd/index.js';
import { NarratorFace } from './narrator_face.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiButton } from './ui_button.js';
import { Fmt } from '../core/fmt.js';

// Daily gift (8 Dec 2026, owner): the GIFT card; since Stage 2 (17 Dec) Rani's
// MORNING SALAAM: her face and a greeting for the day replace the line
// "Come back every day. The gifts grow!". UiRoot creates it on the
// popup layer and opens it with open_gift() as popup "gift" (50 % dim; an
// outside tap or the X closes it).
// (No class_name: UiRoot preloads it, like QuitPopup.)
//  - Header (maroon): "DAILY GIFT" and the X.
//  - "Come back every day. The gifts grow!"
//  - One tile per day of the card (Game.gift_state(): 7), four in the first
//    row, the rest in the second with the last day wider: "DAY n", the bill
//    icon and what the day pays now (Fmt.money, never ₹). Days already
//    claimed are green with a tick, the next day has a marigold border.
//  - CLAIM (saffron) while today's gift waits: Game.claim_gift() pays it
//    through add_reward, the reward burst flies from the button, and the
//    line "Come back tomorrow for DAY n!" takes the button's place.
// Signals: close_pressed (X), claimed(amount).

const DESIGN = new Vector2(600, 640);
const HEAD_H = 92.0;
const PAD = 30.0;
const GAP = 12.0;
const TILE = new Vector2(126, 138);
const TILES_Y = 178.0;
const DONE_FILL = new Color(0.86, 0.96, 0.82);
const DONE_EDGE = new Color(0.55, 0.78, 0.5);
// Stage 2: Rani's greeting for each day of the card (English msgids).
const GREETINGS = [
  "Salaam, Bhaiya! A new day on the highway. Here's a little something.",
  'Salaam! The chai is on. Take this for the till.',
  'Good morning, Bhaiya. Day three: the regulars noticed you came back.',
  'Salaam! Halfway through the week. The staff are in good spirits.',
  'Morning, Bhaiya. Five days running! Papa-ji would call that discipline.',
  'Salaam! Almost a full week. Something bigger is coming tomorrow.',
  "A full week, Bhaiya! Here's your gift, and one for the whole staff.",
];

export class GiftPopup extends Control {
  static DESIGN = DESIGN;
  static HEAD_H = HEAD_H;
  static PAD = PAD;
  static GAP = GAP;
  static TILE = TILE;
  static TILES_Y = TILES_Y;
  static DONE_FILL = DONE_FILL;
  static DONE_EDGE = DONE_EDGE;
  static GREETINGS = GREETINGS;

  // Set by UiRoot (the reward burst).
  hud = null;
  close_button = null;
  claim_button = null;

  _body = null;
  _tiles_root = null;
  _tiles = [];      // [{panel, sb, amount, tick, note}]
  _tomorrow = null;
  _greet = null;
  _sig = -1;

  constructor() {
    super();
    this.add_signals('close_pressed');
    this.add_signals('claimed'); // (amount: float)
    this.visible = false;
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    this._layout();
  }

  open() {
    this.refresh();
    UiKit.kill_fade(this);
    this.visible = true;
    this.modulate = this.modulate.with_a(1.0);
    if (OS.is_debug_build()) {
      const st = GiftPopup._state();
      print(fmt('[ui] gift card: day %d of %d, ready %s', int(dget(st, 'day', 0)) + 1, int(dget(st, 'days', 0)),
        str(bool(dget(st, 'ready', false)))));
    }
  }

  close() {
    if (this.visible) {
      UiKit.fade(this, 0.0, 0.1);
    }
  }

  is_open() {
    return this.visible && this.modulate.a > 0.0;
  }

  static _state() {
    const v = UiKit.gcall('gift_state', [], {});
    return is_dict(v) ? v : {};
  }

  _build() {
    this._body = new Control();
    this._body.mouse_filter = Control.MOUSE_FILTER_STOP;
    this._body.size = DESIGN;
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
    UiKit.place(head, Vector2.ZERO, new Vector2(DESIGN.x, HEAD_H));
    UiKit.label_in(head, 'MORNING SALAAM', new Vector2(0, 12), new Vector2(DESIGN.x, 64), 32, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK);
    this.close_button = UiKit.close_button(52.0);
    this.close_button.position = new Vector2(DESIGN.x - 68.0, (HEAD_H - 52.0) * 0.5);
    this.close_button.tapped.connect(this.cb('_on_close'));
    head.add_child(this.close_button);
    // Stage 2: Rani's face and her greeting for the card's day.
    const face = NarratorFace.make(64.0);
    face.position = new Vector2(PAD, HEAD_H + 10.0);
    this._body.add_child(face);
    this._greet = UiKit.label_in(this._body, '', new Vector2(PAD + 78.0, HEAD_H + 6.0), new Vector2(DESIGN.x - PAD * 2.0 - 78.0, 72), 22,
      UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
    this._greet.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
    this._greet.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    this._greet.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this._tiles_root = new Control();
    this._tiles_root.name = 'Tiles';
    this._tiles_root.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this._body.add_child(this._tiles_root);
    UiKit.place(this._tiles_root, Vector2.ZERO, DESIGN);
    this.claim_button = new UiButton('CLAIM', UiKit.SAFFRON, new Vector2(440, 90));
    this.claim_button.name = 'ClaimGift';
    this.claim_button.set_font_sizes(30);
    this.claim_button.big_ring = true;
    this.claim_button.position = new Vector2((DESIGN.x - 440.0) * 0.5, DESIGN.y - 90.0 - 44.0);
    this.claim_button.tapped.connect(this.cb('_on_claim'));
    this._body.add_child(this.claim_button);
    this._tomorrow = UiKit.label_in(this._body, '', new Vector2(20, DESIGN.y - 90.0 - 44.0), new Vector2(DESIGN.x - 40.0, 90), 26,
      UiKit.MAROON, HORIZONTAL_ALIGNMENT_CENTER);
    this._tomorrow.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this._tomorrow.visible = false;
  }

  /** One tile per day: four in the first row, the rest in the second, the last
   *  day as wide as two. */
  _build_tiles(n) {
    for (const t of this._tiles) {
      t['panel'].queue_free();
    }
    this._tiles.clear();
    this._sig = n;
    for (let k = 0; k < n; k++) {
      const row = k < 4 ? 0 : 1;
      const col = k < 4 ? k : k - 4;
      let w = TILE.x;
      if (k === n - 1 && row === 1 && col < 3) {
        w = TILE.x * float(4 - col) + GAP * float(3 - col);
      }
      const p = UiKit.panel(UiKit.CARD, 16.0, 3, UiKit.CARD.darkened(0.16));
      p.name = fmt('Day%d', k + 1);
      p.mouse_filter = Control.MOUSE_FILTER_IGNORE;
      this._tiles_root.add_child(p);
      UiKit.place(p, new Vector2(PAD + float(col) * (TILE.x + GAP), TILES_Y + float(row) * (TILE.y + GAP)), new Vector2(w, TILE.y));
      const dl = UiKit.label_in(p, this.tr('DAY {n}').replaceAll('{n}', str(k + 1)), new Vector2(0, 8), new Vector2(w, 30), 20,
        UiKit.MAROON, HORIZONTAL_ALIGNMENT_CENTER);
      dl.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
      const note = new UiIcon('note', new Vector2(54, 36));
      note.position = new Vector2((w - 54.0) * 0.5, 46);
      p.add_child(note);
      // Year one, Stage 3: the recipe-star day shows a star beside the note.
      const star = new UiIcon('star', new Vector2(34, 34), UiKit.MARIGOLD);
      star.position = new Vector2(w * 0.5 + 14.0, 30);
      star.visible = false;
      p.add_child(star);
      const tick = new UiIcon('check', new Vector2(44, 44), Color.WHITE, UiKit.GAIN);
      tick.pad = 0.22;
      tick.position = new Vector2((w - 44.0) * 0.5, 42);
      tick.visible = false;
      p.add_child(tick);
      const amt = UiKit.label_in(p, '', new Vector2(4, 90), new Vector2(w - 8.0, 40), 22, UiKit.GAIN, HORIZONTAL_ALIGNMENT_CENTER);
      amt.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
      amt.clip_text = true;
      this._tiles.append({ panel: p, sb: p.get_theme_stylebox('panel'), amount: amt, tick: tick, note: note, star: star });
    }
  }

  /** Re-reads Game.gift_state(): the tiles, CLAIM or the "tomorrow" line. */
  refresh() {
    const st = GiftPopup._state();
    const n = int(dget(st, 'days', 0));
    if (n !== this._sig) {
      this._build_tiles(n);
    }
    const day = int(dget(st, 'day', 0));
    const ready = bool(dget(st, 'ready', false));
    const today_done = bool(dget(st, 'claimed_today', false));
    // After today's claim the card has moved on: every day before `day` is
    // done (all of them when the card has just wrapped round to day 1).
    let done_to = day;
    if (today_done && day === 0 && int(dget(st, 'total', 0)) > 0) {
      done_to = n;
    }
    this._greet.text = this.tr(str(GREETINGS[clampi(day, 0, GREETINGS.size() - 1)]));
    const rv = dget(st, 'rewards', []);
    const rewards = is_array(rv) ? rv : [];
    for (let k = 0; k < this._tiles.size(); k++) {
      const t = this._tiles[k];
      const sb = t['sb'];
      const done = k < done_to;
      const is_next = k === day && !done;
      t['tick'].visible = done;
      t['note'].visible = !done;
      t['star'].visible = !done && k === int(dget(st, 'star_day', -1));
      t['amount'].text = k < rewards.size() ? Fmt.money(float(rewards[k])) : '';
      t['amount'].add_theme_color_override('font_color', done ? UiKit.INK_SOFT : UiKit.GAIN);
      sb.bg_color = done ? DONE_FILL : (is_next ? UiKit.MARIGOLD_PALE : UiKit.CARD);
      sb.set_border_width_all(is_next ? 5 : 3);
      sb.border_color = is_next ? UiKit.MARIGOLD.darkened(0.08) : (done ? DONE_EDGE : UiKit.CARD.darkened(0.16));
    }
    this.claim_button.visible = ready;
    this._tomorrow.visible = !ready;
    if (!ready) {
      const next_day = (!(today_done && done_to === n) ? day : 0) + 1;
      this._tomorrow.text = today_done ? this.tr('Come back tomorrow for DAY {n}!').replaceAll('{n}', str(next_day))
        : this.tr('Your next gift is on its way.');
    }
  }

  _layout() {
    const vp = this.get_viewport().get_visible_rect().size;
    const s = UiKit.fit_scale(this.get_viewport(), DESIGN, new Vector2(40, 80));
    this._body.scale = new Vector2(s, s);
    this._body.position = vp.sub(DESIGN.mul(s)).mul(0.5).round();
  }

  _on_close() {
    this.close_button.juice();
    this.close_pressed.emit();
  }

  _on_claim() {
    if (!this.claim_button.visible) {
      return;
    }
    const at = this.claim_button.get_global_rect().get_center();
    const got = float(UiKit.gcall('claim_gift', [], 0.0));
    if (got <= 0.0) {
      this.claim_button.deny();
      this.refresh();
      return;
    }
    this.claim_button.juice();
    if (this.hud != null) {
      this.hud.play_reward_burst(at, got);
    }
    this.refresh();
    this.claimed.emit(got);
  }
}
