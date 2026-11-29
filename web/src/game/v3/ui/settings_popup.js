// Port of scripts/v3/ui/settings_popup.gd @ 4d42830 + friend visits steps 1-3 (uncommitted, 29 Nov 2026) (Godot 4.7.2). Keep in step.
import {
  Control, Node, Panel, Button, LinkButton, Vector2, Color, OS, OK, DisplayServer, ProjectSettings, CONNECT_ONE_SHOT,
  HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_CENTER, str, float, bool, fmt, mini, minf, dget, callable,
  bindv, unbind, is_instance_valid,
} from '../../../gd/index.js';
import { Game, Refs, Sfx, Analytics } from '../../autoload.js';
import { UiKit } from './ui_kit.js';
import { UiButton } from './ui_button.js';
import { SdkNotice } from './sdk_notice.js';
import { GfxQuality } from '../core/gfx_quality.js';
import { Funnel } from '../core/funnel.js';
import { VisitsPlatform } from '../core/visits_platform.js';

// Settings popup (reuses the v0.2 toggles: music, sound, vibration) plus
// Remove Ads (Iap "remove_ads") and the version line.
// UX fix (D2 / D6): an INDIAN NUMBERS toggle (Game.indian_numbers() /
// set_number_format; the row hides while Game lacks it) and, only while
// the tutorial runs, SKIP TUTORIAL (a second tap within 3 s skips it:
// Director.skip()).
// Launch blockers track B: a LANGUAGE row (English / हिंदी, Loc) that switches
// the whole game live; its label is bilingual so either reader finds it.
// Captions are English msgids the labels auto-translate.
// Launch integration (SDKs, docs/launch/sdk.md section 6), each shown only
// when it applies, the card growing to fit:
//  - PRIVACY OPTIONS while Ads.privacy_options_required() (Google UMP: EEA /
//    UK users must be able to change their consent); re-checked on open and
//    on Ads.consent_updated;
//  - RESTORE PURCHASES while Iap.restore_button_needed() (the App Store
//    requires one; Play restores by itself at launch and on resume);
//  - a "Privacy policy" link while Ads.privacy_policy_url() is set
//    (config [legal] privacy_policy_url).
// Their results are toasts (SdkNotice), in the current language.
// Build optimisation (docs/optimise/report.md): a GRAPHICS row under
// LANGUAGE cycles AUTO / HIGH / LOW (GfxQuality; LOW = no MSAA, no sun
// shadows with the light rebalanced to HIGH's brightness, 30 fps, a lighter
// Munshi-ji bust for cheap phones), applied at once (Main3.apply_graphics)
// and saved.
// Consent + Settings track (soft launch, docs/legal/checks.md F1 / F4, owner
// decisions 4 and 6): an ANALYTICS ON / OFF row under GRAPHICS (with a small
// "Helps us improve the game" line) that starts / stops GameAnalytics live
// (Analytics.set_consent; the first-launch card asks the same question), and
// a "Player ID: XXXX-XXXX-XXXX-XXXX · tap to copy" line above the version:
// Analytics.player_id(), copied to the clipboard on tap with a toast, so a
// player can quote it in a deletion request (privacy policy section 11).
// Core and feel C7.4 (W1-MONEY): under REMOVE ADS (placeholder ₹149; it
// removes every interstitial, which are off for the soft launch) a small line
// "One-time, forever. Optional bonus videos stay."; once bought, "No forced
// ads. Thank you!".

const DESIGN = new Vector2(600, 902);
const ROW_Y = [110.0, 192.0, 274.0, 356.0, 438.0];
/** GRAPHICS sits one row (82 px) under LANGUAGE. */
const ROW_STEP = 82.0;
/** REMOVE ADS sits this far under the last row (612 under GRAPHICS at 520). */
const REMOVE_ADS_GAP = 92.0;
const SKIP_CONFIRM_S = 3.0;
/** Vertical rhythm below REMOVE ADS (design px). */
const GAP = 22.0;
const SKIP_H = 72.0;
const SDK_BTN = new Vector2(440, 64);
const SDK_GAP = 16.0;
const SHARE_NOTE_H = 52.0;
const LINK_H = 44.0;
const PID_H = 40.0;
const VER_H = 40.0;
/** C7.4: the line under REMOVE ADS (height, gap above). */
const ADS_LINE_H = 30.0;
const ADS_LINE_GAP = 8.0;
const BOTTOM_PAD = 26.0;

export class SettingsPopup extends Control {
  static get GfxQuality() { return GfxQuality; }
  /** Soft launch analytics: once-per-install funnel events. */
  static get Funnel() { return Funnel; }
  static get VisitsPlatform() { return VisitsPlatform; }
  static DESIGN = DESIGN;
  static ROW_Y = ROW_Y;
  static ROW_STEP = ROW_STEP;
  static REMOVE_ADS_GAP = REMOVE_ADS_GAP;
  static SKIP_CONFIRM_S = SKIP_CONFIRM_S;
  static GAP = GAP;
  static SKIP_H = SKIP_H;
  static SDK_BTN = SDK_BTN;
  static SDK_GAP = SDK_GAP;
  static SHARE_NOTE_H = SHARE_NOTE_H;
  static LINK_H = LINK_H;
  static PID_H = PID_H;
  static VER_H = VER_H;
  static ADS_LINE_H = ADS_LINE_H;
  static ADS_LINE_GAP = ADS_LINE_GAP;
  static BOTTOM_PAD = BOTTOM_PAD;

  close_button = null;
  _body = null;
  _card = null;
  _design = DESIGN;
  _toggles = [];     // [{btn, getter, setter}]
  _lang_btn = null;
  _gfx_btn = null;
  _remove_ads = null;
  _ads_done = null;
  /** C7.4: "One-time, forever. Optional bonus videos stay." under REMOVE ADS. */
  _ads_line = null;
  _busy = false;
  _skip = null;
  _skip_armed = false;
  _skip_seq = 0;
  _privacy_btn = null;
  _restore_btn = null;
  /** Friend visits (docs/visits): SHOW MY DHABA and the line saying what is sent. */
  _share_btn = null;
  _share_note = null;
  /** Step 3: NEIGHBOURS, the dhabas visited before (shown once there is one). */
  _neighbours_btn = null;
  _policy_link = null;
  _ver = null;
  /** ANALYTICS row (hidden when the Analytics autoload has no consent API). */
  _analytics_btn = null;
  _pid_btn = null;
  _remove_y = 612.0;
  _restoring = false;
  _privacy_busy = false;

  constructor() {
    super();
    // (.gd: signal neighbours_pressed() is declared with the step 3 button below)
    this.add_signals('close_pressed', 'neighbours_pressed');
    this.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    this.visible = false;
  }

  _ready() {
    this.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);
    this._build();
    this.get_viewport().size_changed.connect(this.cb('_layout'));
    this._layout();
    Game.remove_ads_changed.connect(this.cb('_on_remove_ads_changed'));
    const ads = UiKit.autoload('Ads');
    if (ads != null && ads.has_signal('consent_updated')) {
      ads.connect('consent_updated', unbind(this.cb('_on_sdk_changed'), 1));
    }
    const iap = UiKit.autoload('Iap');
    if (iap != null && iap.has_signal('products_updated')) {
      iap.connect('products_updated', this.cb('_on_sdk_changed'));
    }
    const an = UiKit.autoload('Analytics');
    if (an != null && an.has_signal('consent_changed')) {
      an.connect('consent_changed', unbind(this.cb('_on_sdk_changed'), 1));
    }
  }

  open() {
    this._refresh();
    UiKit.kill_fade(this);
    this.visible = true;
    this.modulate = this.modulate.with_a(1.0);
  }

  close() {
    if (this.visible) {
      UiKit.fade(this, 0.0, 0.1);
    }
  }

  _build() {
    this._body = new Control();
    this._body.mouse_filter = Control.MOUSE_FILTER_STOP;
    this._body.size = DESIGN;
    this.add_child(this._body);
    const card = UiKit.panel(UiKit.PAPER, 26.0, 4, UiKit.MAROON);
    this._body.add_child(card);
    UiKit.place(card, Vector2.ZERO, DESIGN);
    this._card = card;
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
    UiKit.label_in(head, 'SETTINGS', new Vector2(0, 12), new Vector2(DESIGN.x, 64), 34, Color.WHITE,
      HORIZONTAL_ALIGNMENT_CENTER, 6, UiKit.MAROON_DARK);
    this.close_button = UiKit.close_button(52.0);
    this.close_button.position = new Vector2(DESIGN.x - 68.0, 20.0);
    this.close_button.tapped.connect(this.cb('_on_close'));
    head.add_child(this.close_button);

    const rows = [
      ['MUSIC', callable(this, '_get_music'), callable(Sfx, 'set_music')],
      ['SOUND', callable(this, '_get_sound'), callable(Sfx, 'set_sound')],
      ['VIBRATION', callable(this, '_get_vibration'), callable(Sfx, 'set_vibration')],
    ];
    // D6: hidden while Game has no number format (before CORE lands).
    const g = UiKit.autoload('Game');
    if (g != null && g.has_method('set_number_format')) {
      rows.append(['INDIAN NUMBERS', callable(this, '_get_indian'), callable(this, '_set_indian')]);
    }
    for (let i = 0; i < rows.size(); i++) {
      const r = rows[i];
      const y = float(ROW_Y[i]);
      UiKit.label_in(this._body, str(r[0]), new Vector2(48, y), new Vector2(330, 70), 28, UiKit.INK, HORIZONTAL_ALIGNMENT_LEFT);
      this._add_toggle(str(r[0]), r[1], r[2], y);
    }
    // LANGUAGE: the button shows the current language in its own script; a tap
    // switches to the other one at once (Loc.set_language).
    const ly = float(ROW_Y[mini(rows.size(), ROW_Y.size() - 1)]);
    UiKit.label_in(this._body, 'LANGUAGE / भाषा', new Vector2(48, ly), new Vector2(330, 70), 28, UiKit.INK, HORIZONTAL_ALIGNMENT_LEFT);
    this._lang_btn = new UiButton('', UiKit.SAFFRON, new Vector2(160, 66));
    this._lang_btn.name = 'LanguageButton';
    this._lang_btn.set_font_sizes(26);
    this._lang_btn.press_sound = 'tap';
    this._lang_btn.position = new Vector2(DESIGN.x - 160.0 - 48.0, ly + 2.0);
    this._lang_btn.tapped.connect(this.cb('_on_language'));
    this._body.add_child(this._lang_btn);
    // GRAPHICS: AUTO / HIGH / LOW, one tap moves to the next (GfxQuality).
    const gy = ly + ROW_STEP;
    UiKit.label_in(this._body, 'GRAPHICS', new Vector2(48, gy), new Vector2(330, 70), 28, UiKit.INK, HORIZONTAL_ALIGNMENT_LEFT);
    this._gfx_btn = new UiButton(GfxQuality.caption(GfxQuality.mode()), UiKit.TEAL, new Vector2(160, 66));
    this._gfx_btn.name = 'GraphicsButton';
    this._gfx_btn.set_font_sizes(26);
    this._gfx_btn.press_sound = 'tap';
    this._gfx_btn.position = new Vector2(DESIGN.x - 160.0 - 48.0, gy + 2.0);
    this._gfx_btn.tapped.connect(this.cb('_on_graphics'));
    this._body.add_child(this._gfx_btn);
    let last_y = gy;
    // ANALYTICS (F1): the consent card's question, ON / OFF at any time.
    const an = UiKit.autoload('Analytics');
    if (an != null && an.has_method('set_consent')) {
      const ay = gy + ROW_STEP;
      UiKit.label_in(this._body, 'ANALYTICS', new Vector2(48, ay - 4.0), new Vector2(330, 50), 28, UiKit.INK, HORIZONTAL_ALIGNMENT_LEFT);
      const sub = UiKit.label_in(this._body, 'Helps us improve the game', new Vector2(48, ay + 38.0), new Vector2(340, 28), 17,
        UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
      sub.name = 'AnalyticsHint';
      this._analytics_btn = this._add_toggle('ANALYTICS', callable(this, '_get_analytics'), callable(this, '_set_analytics'), ay);
      this._analytics_btn.name = 'AnalyticsButton';
      last_y = ay;
    }
    this._remove_y = last_y + REMOVE_ADS_GAP;
    this._remove_ads = new UiButton('REMOVE ADS', UiKit.MAROON, new Vector2(440, 84));
    this._remove_ads.set_font_sizes(26, 20);
    this._remove_ads.big_ring = true;
    this._remove_ads.position = new Vector2((DESIGN.x - 440.0) * 0.5, this._remove_y);
    this._remove_ads.tapped.connect(this.cb('_on_remove_ads'));
    this._body.add_child(this._remove_ads);
    this._ads_done = UiKit.label_in(this._body, 'No forced ads. Thank you!', new Vector2(0, this._remove_y + 10.0), new Vector2(DESIGN.x, 60), 24, UiKit.GAIN);
    this._ads_line = UiKit.label_in(this._body, 'One-time, forever. Optional bonus videos stay.',
      new Vector2(24, this._remove_y + 84.0 + ADS_LINE_GAP), new Vector2(DESIGN.x - 48.0, ADS_LINE_H), 18, UiKit.INK_SOFT,
      HORIZONTAL_ALIGNMENT_CENTER, 0, UiKit.INK, 'body');
    this._ads_line.name = 'RemoveAdsLine';
    // D2: the only way to skip the tutorial.
    this._skip = new UiButton('SKIP TUTORIAL', UiKit.TEAL_DARK, new Vector2(440, SKIP_H));
    this._skip.set_font_sizes(26);
    this._skip.press_sound = 'tap';
    this._skip.position = new Vector2((DESIGN.x - 440.0) * 0.5, 718);
    this._skip.tapped.connect(this.cb('_on_skip'));
    this._skip.visible = false;
    this._body.add_child(this._skip);
    // Friend visits: shown once the feature is on and the shack stands.
    this._share_btn = new UiButton('SHOW MY DHABA', UiKit.SAFFRON, SDK_BTN);
    this._share_btn.name = 'ShowMyDhabaButton';
    this._share_btn.set_font_sizes(24);
    this._share_btn.press_sound = 'tap';
    this._share_btn.tapped.connect(this.cb('_on_share'));
    this._share_btn.visible = false;
    this._body.add_child(this._share_btn);
    this._share_note = UiKit.para(this._body, "Sends a link with a random code and your dhaba's numbers. Nothing about you.",
      new Vector2(40, 0), DESIGN.x - 80.0, 18, UiKit.INK_SOFT, 2);
    this._share_note.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER;
    this._share_note.visible = false;
    this._neighbours_btn = new UiButton('NEIGHBOURS', UiKit.TEAL, SDK_BTN);
    this._neighbours_btn.name = 'NeighboursButton';
    this._neighbours_btn.set_font_sizes(24);
    this._neighbours_btn.press_sound = 'tap';
    this._neighbours_btn.tapped.connect(this.cb('_on_neighbours'));
    this._neighbours_btn.visible = false;
    this._body.add_child(this._neighbours_btn);
    // Launch integration: consent and store buttons (shown when they apply).
    this._privacy_btn = new UiButton('PRIVACY OPTIONS', UiKit.TEAL, SDK_BTN);
    this._privacy_btn.name = 'PrivacyOptionsButton';
    this._privacy_btn.set_font_sizes(24);
    this._privacy_btn.press_sound = 'tap';
    this._privacy_btn.tapped.connect(this.cb('_on_privacy'));
    this._privacy_btn.visible = false;
    this._body.add_child(this._privacy_btn);
    this._restore_btn = new UiButton('RESTORE PURCHASES', UiKit.TEAL, SDK_BTN);
    this._restore_btn.name = 'RestorePurchasesButton';
    this._restore_btn.set_font_sizes(24);
    this._restore_btn.press_sound = 'tap';
    this._restore_btn.tapped.connect(this.cb('_on_restore'));
    this._restore_btn.visible = false;
    this._body.add_child(this._restore_btn);
    this._policy_link = new LinkButton();
    this._policy_link.name = 'PrivacyPolicyLink';
    this._policy_link.text = 'Privacy policy';
    this._policy_link.focus_mode = Control.FOCUS_NONE;
    this._policy_link.underline = LinkButton.UNDERLINE_MODE_ALWAYS;
    this._policy_link.add_theme_font_override('font', UiKit.font_for('bold'));
    this._policy_link.add_theme_font_size_override('font_size', 22);
    for (const k of ['font_color', 'font_hover_color', 'font_pressed_color', 'font_focus_color', 'font_hover_pressed_color']) {
      this._policy_link.add_theme_color_override(k, UiKit.TEAL_DARK);
    }
    this._policy_link.pressed.connect(this.cb('_on_policy'));
    this._policy_link.visible = false;
    this._body.add_child(this._policy_link);
    // Player ID (F4): small, tap to copy (for deletion requests).
    this._pid_btn = new Button();
    this._pid_btn.name = 'PlayerIdButton';
    this._pid_btn.flat = true;
    this._pid_btn.focus_mode = Control.FOCUS_NONE;
    this._pid_btn.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this._pid_btn.add_theme_font_override('font', UiKit.font_for('body'));
    this._pid_btn.add_theme_font_size_override('font_size', 18);
    for (const k of ['font_color', 'font_hover_color', 'font_pressed_color', 'font_focus_color', 'font_hover_pressed_color']) {
      this._pid_btn.add_theme_color_override(k, UiKit.INK_SOFT);
    }
    this._pid_btn.pressed.connect(this.cb('_on_player_id'));
    this._pid_btn.visible = false;
    this._body.add_child(this._pid_btn);
    const ver = str(ProjectSettings.get_setting('application/config/version', ''));
    this._ver = UiKit.label_in(this._body, fmt('Dhaba Rush  v%s', ver), new Vector2(0, 822), new Vector2(DESIGN.x, VER_H), 18, UiKit.INK_SOFT,
      HORIZONTAL_ALIGNMENT_CENTER, 0, UiKit.INK, 'body');
  }

  _layout() {
    const vp = this.get_viewport().get_visible_rect().size;
    const s = UiKit.fit_scale(this.get_viewport(), this._design, new Vector2(40, 80));
    this._body.scale = new Vector2(s, s);
    this._body.position = vp.sub(this._design.mul(s)).mul(0.5).round();
  }

  /** One ON / OFF toggle row's button at `y` (the caption is set by _refresh). */
  _add_toggle(caption, getter, setter, y) {
    const b = new UiButton('ON', UiKit.TEAL, new Vector2(160, 66));
    b.set_font_sizes(26);
    b.press_sound = 'tap';
    b.position = new Vector2(DESIGN.x - 160.0 - 48.0, y + 2.0);
    this._body.add_child(b);
    const entry = { 'btn': b, 'getter': getter, 'setter': setter, 'id': caption.to_lower().replaceAll(' ', '_') };
    b.tapped.connect(bindv(this.cb('_on_toggle'), entry));
    this._toggles.append(entry);
    return b;
  }

  /** Stacks what is visible below REMOVE ADS (skip, privacy options, restore,
   *  the policy link, the Player ID, the version line) and sizes the card. */
  _stack() {
    let y = this._remove_y + 84.0 + GAP;
    if (this._ads_line != null && this._ads_line.visible) {
      this._ads_line.position = new Vector2(24, this._remove_y + 84.0 + ADS_LINE_GAP);
      y = this._ads_line.position.y + ADS_LINE_H + GAP;
    }
    const x = (DESIGN.x - SDK_BTN.x) * 0.5;
    if (this._skip.visible) {
      this._skip.position = new Vector2(x, y);
      y += SKIP_H + GAP;
    }
    if (this._share_btn.visible) {
      this._share_btn.position = new Vector2(x, y);
      y += SDK_BTN.y + 6.0;
      this._share_note.position = new Vector2(40, y);
      y += SHARE_NOTE_H + GAP;
    }
    if (this._neighbours_btn.visible) {
      this._neighbours_btn.position = new Vector2(x, y);
      y += SDK_BTN.y + GAP;
    }
    for (const b of [this._privacy_btn, this._restore_btn]) {
      if (b.visible) {
        b.position = new Vector2(x, y);
        y += SDK_BTN.y + SDK_GAP;
      }
    }
    if (this._privacy_btn.visible || this._restore_btn.visible) {
      y += GAP - SDK_GAP;
    }
    if (this._policy_link.visible) {
      this._policy_link.reset_size();
      const lw = this._policy_link.get_minimum_size().x;
      this._policy_link.position = new Vector2((DESIGN.x - lw) * 0.5, y);
      this._policy_link.size = new Vector2(lw, LINK_H);
      y += LINK_H;
    }
    if (this._pid_btn.visible) {
      this._pid_btn.reset_size();
      const pw = minf(this._pid_btn.get_minimum_size().x, DESIGN.x - 24.0);
      this._pid_btn.position = new Vector2((DESIGN.x - pw) * 0.5, y);
      this._pid_btn.size = new Vector2(pw, PID_H);
      y += PID_H - 8.0;
    }
    this._ver.position = new Vector2(0, y);
    y += VER_H + BOTTOM_PAD;
    this._design = new Vector2(DESIGN.x, y);
    this._body.size = this._design;
    this._card.size = this._design;
    this._layout();
  }

  _get_music() {
    return Sfx.music_on;
  }

  _get_sound() {
    return Sfx.sound_on;
  }

  _get_vibration() {
    return Sfx.vibration_on;
  }

  _get_indian() {
    return UiKit.gbool('indian_numbers', [], false);
  }

  _get_analytics() {
    return bool(this._acall('Analytics', 'is_allowed', false));
  }

  /** `on` = the new state: starts / stops GameAnalytics at once and saves it. */
  _set_analytics(on) {
    const an = UiKit.autoload('Analytics');
    if (an != null && an.has_method('set_consent')) {
      an.call('set_consent', on, 'settings');
    }
  }

  /** `on` = the new state (the toggle passes not current). */
  _set_indian(on) {
    UiKit.gcall('set_number_format', [on ? 'indian' : 'intl']);
  }

  _tutorial_running() {
    const d = Refs.director;
    return d != null && is_instance_valid(d) && d.has_method('is_active') && bool(d.call('is_active'));
  }

  _refresh() {
    for (const e of this._toggles) {
      const d = e;
      const on = bool(d['getter']());
      const b = d['btn'];
      b.set_caption(on ? 'ON' : 'OFF');
      b.set_affordable(on);
    }
    if (this._lang_btn != null) {
      this._lang_btn.set_caption(this._lang_name());
    }
    if (this._gfx_btn != null) {
      this._gfx_btn.set_caption(GfxQuality.caption(GfxQuality.mode()));
    }
    const removed = Game.remove_ads;
    this._remove_ads.visible = !removed;
    this._ads_done.visible = removed;
    this._ads_line.visible = !removed;
    this._skip.visible = this._tutorial_running();
    this._skip_armed = false;
    this._skip.set_caption('SKIP TUTORIAL');
    if (!removed) {
      const iap = UiKit.autoload('Iap');
      let price = '';
      if (iap != null && iap.has_method('price_label')) {
        price = str(iap.call('price_label', 'remove_ads'));
      }
      this._remove_ads.set_cost(price, false);
    }
    this._share_btn.visible = bool(dget(Game.visits_state(), 'can_share', false));
    this._share_note.visible = this._share_btn.visible;
    this._neighbours_btn.visible = Game.visits_enabled() && Game.is_tutorial_done() && !Game.visit_neighbours().is_empty();
    this._privacy_btn.visible = bool(this._acall('Ads', 'privacy_options_required', false));
    this._restore_btn.visible = bool(this._acall('Iap', 'restore_button_needed', false));
    this._restore_btn.set_caption(this._restoring ? 'RESTORING…' : 'RESTORE PURCHASES');
    this._restore_btn.set_affordable(!this._restoring);
    this._policy_link.visible = this._policy_url() !== '';
    const pid = str(this._acall('Analytics', 'player_id', ''));
    this._pid_btn.visible = pid !== '';
    if (pid !== '') {
      this._pid_btn.text = fmt(this.tr('Player ID: %s · tap to copy'), pid);
    }
    this._stack();
  }

  _on_toggle(entry) {
    const on = bool(entry['getter']());
    entry['setter'](!on);
    entry['btn'].juice();
    // Soft launch polish: SOUND back on is confirmed with the tap the press
    // itself could not play (it ran while the sound was still off).
    if (str(dget(entry, 'id', '')) === 'sound' && !on) {
      Sfx.play('tap', 0.0);
    }
    // (INDIAN NUMBERS: Game sends number_format {mode} itself. ANALYTICS:
    // nothing may be sent after OFF; Analytics sends analytics_consent on ON.)
    if (!['indian_numbers', 'analytics'].has(str(dget(entry, 'id', '')))) {
      Analytics.event('settings_toggle', { 'id': str(dget(entry, 'id', '')), 'on': !on });
    }
    this._refresh();
  }

  /** The current language in its own script ("English" / "हिंदी"). */
  _lang_name() {
    const loc = UiKit.autoload('Loc');
    if (loc != null && loc.has_method('native_name')) {
      return str(loc.call('native_name', str(loc.get('lang'))));
    }
    return 'English';
  }

  _on_language() {
    const loc = UiKit.autoload('Loc');
    if (loc == null || !loc.has_method('set_language')) {
      this._lang_btn.deny();
      return;
    }
    this._lang_btn.juice();
    // Loc sends language_changed {lang} (analytics_map: settings:language:<lang>).
    loc.call('set_language', str(loc.call('next_language')));
    this._refresh();
  }

  /** GRAPHICS: the next mode, saved and applied to the world at once. */
  _on_graphics() {
    this._gfx_btn.juice();
    GfxQuality.set_mode(GfxQuality.next_mode(GfxQuality.mode()));
    Analytics.event('settings_graphics', { 'mode': GfxQuality.mode(), 'low': GfxQuality.is_low() });
    const w = Refs.world;
    if (w != null && is_instance_valid(w) && w.has_method('apply_graphics')) {
      w.call('apply_graphics');
    }
    this._refresh();
  }

  _on_remove_ads() {
    if (this._busy || Game.remove_ads) {
      return;
    }
    const iap = UiKit.autoload('Iap');
    if (iap == null || !iap.has_method('buy')) {
      this._remove_ads.deny();
      return;
    }
    this._busy = true;
    this._remove_ads.juice();
    Funnel.once('iap_first_attempt', 'iap_attempt', { 'id': 'remove_ads', 'source': 'settings' });
    iap.call('buy', 'remove_ads', this.cb('_on_iap_done'));
  }

  _on_iap_done(ok) {
    this._busy = false;
    if (ok && !Game.remove_ads) {
      Game.set_remove_ads(true);
    }
    this._refresh();
  }

  _on_remove_ads_changed(_on) {
    if (this.visible) {
      this._refresh();
    }
  }

  /** Consent or store state changed (Ads.consent_updated, Iap.products_updated). */
  _on_sdk_changed() {
    if (this.visible) {
      this._refresh();
    }
  }

  /** <autoload>.<method>() when that autoload has it, else `fallback`. */
  _acall(autoload_name, method, fallback) {
    const n = UiKit.autoload(autoload_name);
    if (n != null && n.has_method(method)) {
      return n.call(method);  // lint-ok: callable-call (GObject.call by name)
    }
    return fallback;
  }

  _policy_url() {
    return str(this._acall('Ads', 'privacy_policy_url', ''));
  }

  /** PRIVACY OPTIONS: Google's UMP privacy options form (its own language). */
  _on_privacy() {
    if (this._privacy_busy) {
      return;
    }
    const ads = UiKit.autoload('Ads');
    if (ads == null || !ads.has_method('show_privacy_options')) {
      this._privacy_btn.deny();
      return;
    }
    this._privacy_busy = true;
    this._privacy_btn.juice();
    ads.call('show_privacy_options', this.cb('_on_privacy_done'));
  }

  _on_privacy_done(ok) {
    this._privacy_busy = false;
    if (!ok) {
      SdkNotice.toast(SdkNotice.privacy_failed_text());
    }
    this._refresh();
  }

  /** Step 3: the neighbours list (UiRoot closes Settings and opens it). */
  _on_neighbours() {
    this._neighbours_btn.juice();
    this.neighbours_pressed.emit();
  }

  /** Friend visits: makes the link (and the dhaba's code on first use) and
   *  hands it to the player.
   *  (web: VisitsPlatform.share opens the browser's share sheet where there
   *  is one and returns "shared": no toast, the sheet is the answer. If the
   *  browser then refuses the sheet, the invitation is copied and the same
   *  toast shows.) */
  _on_share() {
    this._share_btn.juice();
    const how = VisitsPlatform.share(Game.visit_share_link(), () => {
      SdkNotice.toast('Link copied. Send it to a friend!');
    });
    if (how === 'copied') {
      SdkNotice.toast('Link copied. Send it to a friend!');
    }
  }

  /** RESTORE PURCHASES (App Store): re-reads the store's owned purchases; a
   *  toast says what happened (restored / nothing to restore / store not
   *  reachable). */
  _on_restore() {
    if (this._restoring) {
      return;
    }
    const iap = UiKit.autoload('Iap');
    if (iap == null || !iap.has_method('restore_purchases')) {
      this._restore_btn.deny();
      return;
    }
    this._restoring = true;
    this._restore_btn.juice();
    this._refresh();
    if (iap.has_signal('restore_finished')) {
      iap.connect('restore_finished', this.cb('_on_restore_finished'), CONNECT_ONE_SHOT);
    }
    iap.call('restore_purchases');
  }

  _on_restore_finished(store_ok, _restored) {
    this._restoring = false;
    let owns = Game.vip || Game.remove_ads;
    const iap = UiKit.autoload('Iap');
    if (iap != null && iap.has_method('is_owned')) {
      owns = owns || bool(iap.call('is_owned', 'starter_pack'));
    }
    SdkNotice.toast(SdkNotice.restore_text(store_ok, owns));
    if (this.visible) {
      this._refresh();
    }
  }

  /** Player ID line: copies the id (a deletion request quotes it). */
  _on_player_id() {
    const pid = str(this._acall('Analytics', 'player_id', ''));
    if (pid === '') {
      return;
    }
    DisplayServer.clipboard_set(pid);
    Sfx.play('tap', 0.0);
    SdkNotice.toast(UiKit.t('Player ID copied.'));
  }

  _on_policy() {
    const url = this._policy_url();
    if (url === '') {
      return;
    }
    if (OS.shell_open(url) !== OK) {
      SdkNotice.toast(SdkNotice.link_failed_text());
    }
  }

  _on_skip() {
    if (!this._tutorial_running()) {
      return;
    }
    this._skip.juice();
    if (!this._skip_armed) {
      this._skip_armed = true;
      this._skip.set_caption('TAP AGAIN TO SKIP');
      this._skip_seq += 1;
      const seq = this._skip_seq;
      this.get_tree().create_timer(SKIP_CONFIRM_S).timeout.connect(bindv(this.cb('_on_skip_timeout'), seq));
      return;
    }
    this._skip_armed = false;
    this._skip_seq += 1;
    this.close_pressed.emit();
    const d = Refs.director;
    if (d != null && is_instance_valid(d) && d.has_method('skip')) {
      d.call('skip');
    }
    Analytics.event('tutorial_skip_settings', {});
  }

  _on_skip_timeout(seq) {
    if (seq === this._skip_seq && this._skip_armed) {
      this._skip_armed = false;
      this._skip.set_caption('SKIP TUTORIAL');
    }
  }

  _on_close() {
    this.close_button.juice();
    this.close_pressed.emit();
  }
}
