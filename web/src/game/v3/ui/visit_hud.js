// Port of scripts/v3/ui/visit_hud.gd @ df58165 + friend visits steps 2-3 (uncommitted, 29 Nov 2026; re-ported for step 3) (Godot 4.7.2). Keep in step.
import {
  Control, DisplayServer, Tween, Vector2, Rect2, Color, HORIZONTAL_ALIGNMENT_CENTER, fmt, dget, is_dict,
  is_instance_valid, bindv, str, int, bool, minf, maxf, clampf,
} from '../../../gd/index.js';
import { Game, Refs, Fx, Sfx } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiButton } from './ui_button.js';
import { VisitCard } from './visit_card.js';
import { Fmt } from '../core/fmt.js';

// (No class_name: UiRoot preloads it.)
// Friend visits, steps 2 and 3 (docs/visits/design.md): the only UI on
// screen while the player stands in a friend's dhaba (Game.visiting()).
// UiRoot hides its HUD, tags, panels and popups and shows this on the visit
// layer:
//  - a banner on top: "VISITING" and the dhaba ("Family Dhaba · NH 44");
//  - HELPING HANDS (step 3): up to three round hand buttons that float over
//    the world where help is possible right now (Sim.help_targets(): a
//    payment at the cash counter, a dish being cooked, a waiter on a trip).
//    A tap does the help (Sim.help()) and pays the visitor's tip for it
//    (Game.visit_help_tap()); "+₹" floats up from the hand. They show only
//    while taps are left;
//  - at the bottom: one status line, the taps left ("Helping taps 3 of 5")
//    and BACK TO MY DHABA (Game.visit_end(): the player's own dhaba comes
//    back and the scene reloads).
// It reads Game.visit_help_state() every POLL_S. The world under it runs as
// usual and the camera pans and zooms; world taps are off (Main3). The root
// lets touches through; only the banner, the foot and the hands take them.
// Captions are English only (Hindi is frozen; they join the Hindi backlog).

//   const VisitCard := preload("res://scripts/v3/ui/visit_card.gd")  -> the import

const DESIGN_W = 720.0;
const BANNER_H = 132.0;
const BTN = new Vector2(330, 84);
const POLL_S = 0.2;
const HAND = 92.0;               // a hand button's size (design px)
const HANDS_MAX = 3;
const FLOAT_S = 1.0;
const KIND_COLOR = {
  'pay': new Color(0.24, 0.62, 0.29), 'cook': new Color(0.95, 0.55, 0.16), 'carry': new Color(0.05, 0.49, 0.53),
};
const KIND_TEXT = { 'pay': 'BILL', 'cook': 'COOK', 'carry': 'CARRY' };
const KIND_ORDER = ['pay', 'cook', 'carry'];

export class VisitHud extends Control {
  static get VisitCard() { return VisitCard; }
  static DESIGN_W = DESIGN_W;
  static BANNER_H = BANNER_H;
  static BTN = BTN;
  static POLL_S = POLL_S;
  static HAND = HAND;
  static HANDS_MAX = HANDS_MAX;
  static FLOAT_S = FLOAT_S;
  static KIND_COLOR = KIND_COLOR;
  static KIND_TEXT = KIND_TEXT;

  back_button = null;
  hands = [];            // [{btn: UiButton, kind, id}]

  _banner = null;
  _foot = null;
  _title = null;
  _status = null;
  _count = null;
  _poll = 0.0;
  _sig = '';
  _leaving = false;
  _earned = 0.0;

  constructor() {
    super();
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    this._layout();
    this._refresh();
  }

  _process(delta) {
    this._poll += delta;
    if (this._poll >= POLL_S) {
      this._poll = 0.0;
      this._refresh();
    }
    this._place_hands();
  }

  /** The player's own dhaba comes back (also Android back). */
  leave() {
    if (this._leaving) {
      return;
    }
    this._leaving = true;
    this.back_button.set_affordable(false);
    for (const h of this.hands) {
      h['btn'].visible = false;
    }
    Game.visit_end();
  }

  /** The status line for a helping state (static: tests and the web port read
   *  the same text). */
  static status_for(hs, earned) {
    const left = int(dget(hs, 'left', 0));
    const taps = int(dget(hs, 'taps', 0));
    const why = str(dget(hs, 'why', ''));
    if (left > 0) {
      return 'Tap a hand to help out. Each one earns you a tip.';
    }
    if (taps > 0) {
      return fmt('Thank you for the help! ₹%s is waiting for you at home.', Fmt.money(earned));
    }
    if (why === 'already') {
      return 'You have helped here today. Look around!';
    }
    if (why === 'limit') {
      return fmt('You have visited %d dhabas today. Look around!', int(dget(Game.visits_state(), 'visits_max', 3)));
    }
    return 'Look around!';
  }

  _refresh() {
    const hs = Game.visit_help_state();
    const sig = fmt('%d|%d|%s', int(dget(hs, 'left', 0)), int(dget(hs, 'taps', 0)), str(dget(hs, 'why', '')));
    if (sig === this._sig) {
      return;
    }
    this._sig = sig;
    const info = Game.visit_info();
    const sv = dget(info, 'summary', null);
    this._title.text = is_dict(sv) ? VisitCard.title_for(sv) : "A friend's dhaba";
    this._status.text = VisitHud.status_for(hs, this._earned);
    const mx = int(dget(hs, 'max', 0));
    this._count.visible = int(dget(hs, 'left', 0)) > 0 || int(dget(hs, 'taps', 0)) > 0;
    this._count.text = fmt('Helping taps  %d of %d', int(dget(hs, 'left', 0)), mx);
  }

  /** The hand buttons follow what can be helped right now. */
  _place_hands() {
    const sim = Refs.sim;
    const left = int(dget(Game.visit_help_state(), 'left', 0));
    let targets = [];
    if (!this._leaving && left > 0 && sim != null && is_instance_valid(sim) && sim.has_method('help_targets')) {
      targets = sim.call('help_targets');
    }
    const vp = this.get_viewport().get_visible_rect().size;
    const s = minf(1.0, vp.x / DESIGN_W);
    const top = this._banner.position.y + this._banner.size.y * s;
    const bottom = this._foot.position.y;
    const half = HAND * s * 0.5;
    const placed = [];          // centres of the hands placed so far
    for (let i = 0; i < this.hands.size(); i++) {
      const h = this.hands[i];
      const btn = h['btn'];
      // Hand i is always the hand of KIND_ORDER[i], so a button never turns
      // into another kind of help (and jumps) between two frames under a finger.
      let t = null;
      for (const tv of targets) {
        if (i < KIND_ORDER.length && str(dget(tv, 'kind', '')) === KIND_ORDER[i]) {
          t = tv;
          break;
        }
      }
      let shown = false;
      if (t != null) {
        let sp = Fx.screen_point(t['pos']);
        if (!sp.is_finite()) {
          sp = new Vector2(vp.x * 0.5, (top + bottom) * 0.5);   // behind the camera: the middle
        }
        const c = new Vector2(clampf(sp.x, half + 6.0, vp.x - half - 6.0), clampf(sp.y - half, top + half + 6.0, bottom - half - 6.0));
        // Two hands never overlap: the later one moves down (or up, at the foot).
        for (let guard = 0; guard < 4; guard++) {
          let moved = false;
          for (const o of placed) {
            if (Math.abs(c.x - o.x) < half * 2.0 + 6.0 && Math.abs(c.y - o.y) < half * 2.0 + 6.0) {
              const down = o.y + half * 2.0 + 8.0;
              c.y = down <= bottom - half - 6.0 ? down : o.y - half * 2.0 - 8.0;
              moved = true;
            }
          }
          if (!moved) {
            break;
          }
        }
        placed.push(c);
        btn.scale = new Vector2(s, s);
        btn.position = c.sub(new Vector2(half, half));
        const kind = str(t['kind']);
        if (str(h['kind']) !== kind) {
          btn.set_caption(str(dget(KIND_TEXT, kind, 'HELP')));
          btn.set_face(dget(KIND_COLOR, kind, UiKit.SAFFRON));
        }
        h['kind'] = kind;
        h['id'] = t['id'];
        shown = true;
      }
      btn.visible = shown;
      if (!shown) {
        h['kind'] = '';
      }
    }
  }

  _on_hand(i) {
    if (this._leaving || i < 0 || i >= this.hands.size()) {
      return;
    }
    const h = this.hands[i];
    const sim = Refs.sim;
    if (str(h['kind']) === '' || sim == null || !is_instance_valid(sim)) {
      return;
    }
    if (int(dget(Game.visit_help_state(), 'left', 0)) <= 0) {
      return;
    }
    if (!bool(sim.call('help', str(h['kind']), h['id']))) {
      return;   // no longer possible (it finished by itself): the tap is not used up
    }
    const btn = h['btn'];
    btn.juice();
    const tip = Game.visit_help_tap();
    this._earned += tip;
    if (tip > 0.0) {
      this._float(fmt('+₹%s', Fmt.money(tip)), btn.position.add(new Vector2(HAND, 0.0).mul(btn.scale).mul(0.5)));
    }
    Sfx.play('sale_chime');
    this._sig = '';
    this._refresh();
  }

  /** "+₹" rising from a hand. */
  _float(text, at) {
    const l = UiKit.label(text, 34, UiKit.GAIN_LIGHT, 8, UiKit.NOTE_DARK);
    l.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.add_child(l);
    l.reset_size();
    l.position = at.sub(new Vector2(l.size.x * 0.5, 20.0));
    const tw = l.create_tween().set_parallel(true);
    tw.tween_property(l, 'position:y', l.position.y - 90.0, FLOAT_S).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT);
    tw.tween_property(l, 'modulate:a', 0.0, FLOAT_S * 0.5).set_delay(FLOAT_S * 0.5);
    tw.chain().tween_callback(l.cb('queue_free'));
  }

  _build() {
    this._banner = new Control();
    this._banner.mouse_filter = Control.MOUSE_FILTER_STOP;
    this.add_child(this._banner);
    const bp = UiKit.panel(UiKit.MAROON, 0.0, 0);
    const bsb = UiKit.box(UiKit.MAROON, 0.0);
    bsb.corner_radius_bottom_left = 26;
    bsb.corner_radius_bottom_right = 26;
    bsb.border_width_bottom = 5;
    bsb.border_color = UiKit.MARIGOLD;
    bp.add_theme_stylebox_override('panel', bsb);
    bp.name = 'Back';
    this._banner.add_child(bp);
    const cap = UiKit.label_in(this._banner, 'VISITING', new Vector2(0, 46), new Vector2(DESIGN_W, 30), 20, UiKit.MARIGOLD_PALE);
    cap.name = 'Cap';
    this._title = UiKit.label_in(this._banner, '', new Vector2(0, 72), new Vector2(DESIGN_W, 48), 32, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK);

    for (let i = 0; i < HANDS_MAX; i++) {
      const hb = new UiButton('HELP', UiKit.SAFFRON, new Vector2(HAND, HAND));
      hb.name = fmt('VisitHand%d', i);
      hb.set_font_sizes(20);
      hb.big_ring = true;
      hb.visible = false;
      hb.tapped.connect(bindv(this.cb('_on_hand'), i));
      this.add_child(hb);
      this.hands.append({ 'btn': hb, 'kind': '', 'id': null });
    }

    this._foot = new Control();
    this._foot.mouse_filter = Control.MOUSE_FILTER_STOP;
    this.add_child(this._foot);
    const fp = UiKit.panel(UiKit.PAPER, 26.0, 4, UiKit.MAROON);
    fp.name = 'Back';
    this._foot.add_child(fp);
    this._status = UiKit.para(this._foot, '', new Vector2(24, 14), DESIGN_W - 48.0 - 16.0, 22, UiKit.INK_SOFT, 2);
    this._status.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER;
    this._count = UiKit.label_in(this._foot, '', new Vector2(24, 0), new Vector2(BTN.x, BTN.y), 24, UiKit.MAROON);
    this.back_button = new UiButton('BACK TO MY DHABA', UiKit.TEAL_DARK, BTN);
    this.back_button.name = 'VisitHudBack';
    this.back_button.set_font_sizes(22);
    this.back_button.press_sound = 'tap';
    this.back_button.tapped.connect(this.cb('_on_back'));
    this._foot.add_child(this.back_button);
  }

  _layout() {
    if (this._banner == null) {
      return;
    }
    const vp = this.get_viewport().get_visible_rect().size;
    const s = minf(1.0, vp.x / DESIGN_W);
    let safe_top = 0.0;
    let safe_bottom = 0.0;
    if (DisplayServer.get_name() !== 'headless') {
      const win = new Vector2(DisplayServer.window_get_size());
      const safe = new Rect2(DisplayServer.get_display_safe_area());
      if (win.y > 0.0 && safe.size.y > 0.0) {
        safe_top = maxf(0.0, safe.position.y) * vp.y / win.y;
        safe_bottom = maxf(0.0, win.y - safe.end.y) * vp.y / win.y;
      }
    }
    const lift = safe_top / s;
    this._banner.scale = new Vector2(s, s);
    this._banner.size = new Vector2(DESIGN_W, BANNER_H + lift);
    this._banner.position = new Vector2((vp.x - DESIGN_W * s) * 0.5, 0.0);
    this._banner.get_node('Back').position = Vector2.ZERO;
    this._banner.get_node('Back').size = this._banner.size;
    this._banner.get_node('Cap').set_indexed('position:y', 12.0 + lift);
    this._title.set_indexed('position:y', 38.0 + lift);
    const foot_h = 14.0 + 64.0 + BTN.y + 22.0;
    const foot_w = DESIGN_W - 16.0;
    this._foot.scale = new Vector2(s, s);
    this._foot.size = new Vector2(foot_w, foot_h);
    this._foot.position = new Vector2((vp.x - foot_w * s) * 0.5, vp.y - safe_bottom - (foot_h + 10.0) * s);
    this._foot.get_node('Back').position = Vector2.ZERO;
    this._foot.get_node('Back').size = this._foot.size;
    const y = 14.0 + 64.0;
    this._count.position = new Vector2(foot_w * 0.5 - BTN.x - 8.0, y);
    this.back_button.position = new Vector2(foot_w * 0.5 + 8.0, y);
  }

  _on_back() {
    this.back_button.juice();
    this.leave();
  }
}
export default VisitHud;
