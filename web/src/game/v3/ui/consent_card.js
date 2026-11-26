// Port of scripts/v3/ui/consent_card.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Control, Node, Panel, ColorRect, LinkButton, Tween, TextServer, Vector2, Color, OS, OK,
  NOTIFICATION_TRANSLATION_CHANGED, HORIZONTAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_TOP, str, int, maxf,
} from '../../../gd/index.js';
import { Sfx } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiButton } from './ui_button.js';
import { SdkNotice } from './sdk_notice.js';

// (No class_name: the Analytics autoload loads it by path when it is needed,
// so the first autoload never pulls UI scripts in at startup.)
// First-launch analytics consent card (soft launch, docs/legal/checks.md F1,
// owner decision 4, 27 Oct 2026): "HELP US IMPROVE", what GameAnalytics
// would receive in plain words, the privacy policy link when the URL is set,
// and two buttons of equal size and weight, NO THANKS and ALLOW. Nothing is
// sent until ALLOW (Analytics.set_consent). The dim swallows taps but never
// answers for the player; Android back opens the "LEAVE THE DHABA?" question
// above it (UiRoot.LAYER_QUIT 40 > Analytics.CARD_LAYER 36), so leaving
// without an answer asks again on the next launch.
// Analytics mounts it on its own CanvasLayer once the game scene is up and
// Google's consent form (EEA / UK / CH only) is out of the way. The game
// keeps running under it. Captions are English msgids (auto-translated;
// Hindi in i18n/hi.po); the card re-lays itself out when the language
// changes, because the Hindi lines wrap differently.

const WIDTH = 560.0;
const HEAD_H = 92.0;
const PAD = 36.0;
const ICON = 76.0;
const BTN = new Vector2(230, 84);
const DIM_ALPHA = 0.55;
const TITLE = 'HELP US IMPROVE';
const LEAD = 'Can we send game statistics to GameAnalytics? They show us how the dhaba is played, so we can fix problems and balance the game.';
const DETAIL = 'Sent: what you do in the game, phone model, country, a random Player ID and, if your phone allows it, the advertising ID. Never your name, contacts or exact location.';
const FOOT = 'Say no and nothing is sent to GameAnalytics; the game plays the same. Change it any time in Settings › ANALYTICS.';

export class ConsentCard extends Control {
  static WIDTH = WIDTH;
  static HEAD_H = HEAD_H;
  static PAD = PAD;
  static ICON = ICON;
  static BTN = BTN;
  static DIM_ALPHA = DIM_ALPHA;
  static TITLE = TITLE;
  static LEAD = LEAD;
  static DETAIL = DETAIL;
  static FOOT = FOOT;

  allow_button = null;
  deny_button = null;

  _dim = null;
  _body = null;
  _card = null;
  _icon = null;
  _title = null;
  _lead = null;
  _detail = null;
  _foot = null;
  _link = null;
  _design = new Vector2(WIDTH, 600);
  _tw = null;
  _open = false;

  constructor() {
    super();
    // signal answered(allow: bool); signal closed: the close fade finished
    // (Analytics frees the layer).
    this.add_signals('answered', 'closed');
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.process_mode = Node.PROCESS_MODE_ALWAYS;
    this.visible = false;
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    this._relayout();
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
    this._relayout();
    if (this._tw != null && this._tw.is_valid()) {
      this._tw.kill();
    }
    this._dim.color = this._dim.color.with_a(0.0);
    this._body.modulate = this._body.modulate.with_a(0.0);
    this._body.scale = Vector2.ONE.mul(this._fit() * 0.86);
    this._tw = this.create_tween().set_parallel(true);
    this._tw.tween_property(this._dim, 'color:a', DIM_ALPHA, 0.18);
    this._tw.tween_property(this._body, 'modulate:a', 1.0, 0.14);
    this._tw.tween_property(this._body, 'scale', Vector2.ONE.mul(this._fit()), 0.28).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT);
    Sfx.play('pop', 0.02);
  }

  /** ALLOW (true) or NO THANKS (false). Emits answered, then closed after the
   *  fade. */
  answer(allow) {
    if (!this._open) {
      return;
    }
    this._open = false;
    if (this._tw != null && this._tw.is_valid()) {
      this._tw.kill();
    }
    this._tw = this.create_tween().set_parallel(true);
    this._tw.tween_property(this._dim, 'color:a', 0.0, 0.12);
    this._tw.tween_property(this._body, 'modulate:a', 0.0, 0.12);
    this._tw.chain().tween_callback(this.cb('_on_faded'));
    this.answered.emit(allow);
  }

  _on_faded() {
    this.hide();
    this.closed.emit();
  }

  _build() {
    this._dim = new ColorRect();
    this._dim.name = 'ConsentDim';
    this._dim.color = new Color(0, 0, 0, 0);
    this._dim.mouse_filter = Control.MOUSE_FILTER_STOP;
    this.add_child(this._dim);
    this._dim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._body = new Control();
    this._body.mouse_filter = Control.MOUSE_FILTER_STOP;
    this.add_child(this._body);
    this._card = UiKit.panel(UiKit.PAPER, 26.0, 4, UiKit.MAROON);
    this._body.add_child(this._card);
    const head = new Panel();
    head.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    const hsb = UiKit.box(UiKit.MAROON, 0.0);
    hsb.corner_radius_top_left = 26;
    hsb.corner_radius_top_right = 26;
    hsb.border_width_bottom = 5;
    hsb.border_color = UiKit.MARIGOLD;
    head.add_theme_stylebox_override('panel', hsb);
    this._body.add_child(head);
    UiKit.place(head, Vector2.ZERO, new Vector2(WIDTH, HEAD_H));
    this._title = UiKit.label_in(head, TITLE, new Vector2(16, 12), new Vector2(WIDTH - 32.0, 64), 32, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK);
    this._title.name = 'ConsentTitle';
    // The STATS (hisaab) ledger: the same picture as the HUD's STATS button.
    const badge = UiKit.panel(UiKit.MARIGOLD_PALE, ICON * 0.5, 3, UiKit.MARIGOLD);
    this._body.add_child(badge);
    UiKit.place(badge, new Vector2(PAD, HEAD_H + 26.0), new Vector2(ICON, ICON));
    this._icon = new UiIcon('hisaab', new Vector2(ICON - 20.0, ICON - 20.0));
    this._icon.position = new Vector2(10, 10);
    badge.add_child(this._icon);
    this._lead = this._text(LEAD, 23, UiKit.INK, 'bold');
    this._lead.name = 'ConsentLead';
    this._detail = this._text(DETAIL, 19, UiKit.INK_SOFT, 'body');
    this._detail.name = 'ConsentDetail';
    this._foot = this._text(FOOT, 19, UiKit.INK, 'body');
    this._foot.name = 'ConsentFoot';
    this._link = new LinkButton();
    this._link.name = 'ConsentPolicyLink';
    this._link.text = 'Privacy policy';
    this._link.focus_mode = Control.FOCUS_NONE;
    this._link.underline = LinkButton.UNDERLINE_MODE_ALWAYS;
    this._link.add_theme_font_override('font', UiKit.font_for('bold'));
    this._link.add_theme_font_size_override('font_size', 22);
    for (const k of ['font_color', 'font_hover_color', 'font_pressed_color', 'font_focus_color', 'font_hover_pressed_color']) {
      this._link.add_theme_color_override(k, UiKit.TEAL_DARK);
    }
    this._link.pressed.connect(this.cb('_on_policy'));
    this._body.add_child(this._link);
    this.deny_button = new UiButton('NO THANKS', UiKit.TEAL_DARK, BTN);
    this.deny_button.name = 'ConsentNoThanks';
    this.deny_button.set_font_sizes(26);
    this.deny_button.press_sound = 'tap';
    this.deny_button.tapped.connect(this.cb('_on_deny'));
    this._body.add_child(this.deny_button);
    this.allow_button = new UiButton('ALLOW', UiKit.SAFFRON, BTN);
    this.allow_button.name = 'ConsentAllow';
    this.allow_button.set_font_sizes(26);
    this.allow_button.press_sound = 'tap';
    this.allow_button.tapped.connect(this.cb('_on_allow'));
    this._body.add_child(this.allow_button);
  }

  _text(msg, px, color, weight) {
    const l = UiKit.label(msg, px, color, 0, UiKit.INK, weight);
    l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART;
    l.vertical_alignment = VERTICAL_ALIGNMENT_TOP;
    // A little looser than UiKit's -32 %: Devanagari marks need the room over
    // 3-4 lines.
    l.add_theme_constant_override('line_spacing', -int(px * 0.24));
    this._body.add_child(l);
    return l;
  }

  /** Wrapped height of `l` at width `w` (in the current language). */
  _wrap(l, pos, w) {
    l.position = pos;
    l.size = new Vector2(w, 10);
    const h = l.get_minimum_size().y;
    l.size = new Vector2(w, h);
    return h;
  }

  /** Stacks the texts (their wrapped heights differ per language) and sizes
   *  the card. */
  _relayout() {
    if (this._body == null) {
      return;
    }
    const x2 = PAD + ICON + 18.0;
    let y = HEAD_H + 24.0;
    const lead_h = this._wrap(this._lead, new Vector2(x2, y), WIDTH - x2 - PAD);
    y += maxf(lead_h, ICON + 4.0) + 16.0;
    y += this._wrap(this._detail, new Vector2(PAD, y), WIDTH - PAD * 2.0) + 14.0;
    y += this._wrap(this._foot, new Vector2(PAD, y), WIDTH - PAD * 2.0) + 8.0;
    this._link.visible = this._policy_url() !== '';
    if (this._link.visible) {
      this._link.reset_size();
      const lw = this._link.get_minimum_size().x;
      this._link.position = new Vector2((WIDTH - lw) * 0.5, y);
      this._link.size = new Vector2(lw, 44);
      y += 44.0;
    }
    y += 14.0;
    this.deny_button.position = new Vector2(WIDTH * 0.5 - BTN.x - 12.0, y);
    this.allow_button.position = new Vector2(WIDTH * 0.5 + 12.0, y);
    y += BTN.y + 30.0;
    this._design = new Vector2(WIDTH, y);
    this._body.size = this._design;
    this._body.pivot_offset = this._design.mul(0.5);
    UiKit.place(this._card, Vector2.ZERO, this._design);
    this._layout();
  }

  _fit() {
    return UiKit.fit_scale(this.get_viewport(), this._design, new Vector2(40, 80));
  }

  _layout() {
    if (this._body == null) {
      return;
    }
    const vp = this.get_viewport().get_visible_rect().size;
    const s = this._fit();
    if (this._open && (this._tw == null || !this._tw.is_valid())) {
      this._body.scale = new Vector2(s, s);
    }
    // The pivot sits at the card's centre, so the scaled card stays centred.
    this._body.position = vp.sub(this._design).mul(0.5).round();
  }

  _notification(what) {
    if (what === NOTIFICATION_TRANSLATION_CHANGED && this.is_node_ready()) {
      this.call_deferred('_relayout');
    }
  }

  _policy_url() {
    const ads = UiKit.autoload('Ads');
    if (ads != null && ads.has_method('privacy_policy_url')) {
      return str(ads.call('privacy_policy_url'));
    }
    return '';
  }

  _on_policy() {
    const url = this._policy_url();
    if (url !== '' && OS.shell_open(url) !== OK) {
      SdkNotice.toast(SdkNotice.link_failed_text());
    }
  }

  _on_allow() {
    this.allow_button.juice();
    this.answer(true);
  }

  _on_deny() {
    this.deny_button.juice();
    this.answer(false);
  }
}
export default ConsentCard;
