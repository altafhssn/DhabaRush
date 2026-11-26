// Port of scripts/v3/ui/menu_panel.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import {
  Node, Vector2, Color, HORIZONTAL_ALIGNMENT_LEFT, str, int, float, maxi, maxf, clampf, dget, dhas, dkeys, dclear,
  dempty, bindv,
} from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { UiFullPanel } from './ui_full_panel.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { UiButton } from './ui_button.js';
import { Fmt } from '../core/fmt.js';

// Owner decision 5 Nov: the MENU panel, every counter's dish upgrades in one
// place, reachable from anywhere (the HUD's MENU button; UiRoot loads this by
// path and opens it as panel "menu" with open_menu()). A full-screen panel
// like STAFF: a maroon header "MENU", then one row per counter
// (Game.station_ids()):
//  - built: the counter's icon, name and "Lv n", the next level's gain
//    ("+{money}/min next level", or "MAX" when maxed), the next dish with a
//    bar to its level ("Next dish at Lv 50: Mango Lassi"; "Every dish is on
//    the menu" once all are), a LEVEL UP button with its price
//    (Game.buy_level, like the counter sheet's), and MORE › (the counter's
//    own sheet: cooks, speed, every dish);
//  - not built: greyed, "Build it in BUILD".
// Actions: "menu_level_<id>" after a level is bought, "menu_open_<id>" for
// MORE › (UiRoot closes MENU and opens that counter's sheet). Gate ids: the
// same, and "panel_close". Refreshed every POLL s while open and on cash.

const ROWS_TOP = 200.0;
const ROW_H = 176.0;
const MENU_GAP = 16.0;
const BAR_SIZE = new Vector2(300, 18);
const MORE_SIZE = new Vector2(120, 48);
const ICONS = { 'chai': 'kettle', 'tandoor': 'tandoor', 'lassi': 'lassi', 'kadai': 'kadai' };

export class MenuPanel extends UiFullPanel {
  static ROWS_TOP = ROWS_TOP;
  static ROW_H = ROW_H;
  static MENU_GAP = MENU_GAP;
  static BAR_SIZE = BAR_SIZE;
  static MORE_SIZE = MORE_SIZE;
  static ICONS = ICONS;

  _rows = {};     // station id -> {card, name, lvl, gain, dish, bar, btn, more, locked}
  _sig = '';

  _configure() {
    this.title_text = 'MENU';
    this.header_color = UiKit.MAROON;
    this.header_dark = UiKit.MAROON_DARK;
    this.tile_color = UiKit.MARIGOLD_PALE;
    this.doodles = ['kulhad', 'steam', 'flower'];
  }

  _build_body() {
  }

  _connect_game() {
    UiKit.gconnect('station_changed', this.cb('_on_station_changed'));
  }

  _before_open() {
    this._rebuild();
  }

  _staged_controls() {
    const out = [];
    for (const id of MenuPanel._ids()) {
      if (dhas(this._rows, id)) {
        out.append(this._rows[id]['card']);
      }
    }
    return out;
  }

  _on_poll() {
    this.refresh();
  }

  _on_station_changed(_id = '') {
    if (this.visible) {
      this.refresh();
    }
  }

  static _ids() {
    const out = [];
    for (const v of Game.station_ids()) {
      out.append(str(v));
    }
    return out;
  }

  _rebuild() {
    for (const id of dkeys(this._rows)) {
      this._rows[id]['card'].queue_free();
    }
    dclear(this._rows);
    const ids = MenuPanel._ids();
    let y = ROWS_TOP;
    for (const id of ids) {
      this._rows[id] = this._make_row(id, y);
      y += ROW_H + MENU_GAP;
    }
    this._sig = ids.join(',');
    this.refresh();
  }

  _make_row(id, y) {
    const card = this._row_card(y, ROW_H);
    card.name = 'Menu_' + id;
    const ic = new UiIcon(str(dget(ICONS, id, 'bowl')), new Vector2(84, 84), Color.WHITE, UiKit.MARIGOLD_PALE);
    ic.pad = 0.1;
    ic.position = new Vector2(16, 20);
    card.add_child(ic);
    const name_l = UiKit.label_in(card, '', new Vector2(116, 10), new Vector2(330, 40), 26, UiKit.MAROON, HORIZONTAL_ALIGNMENT_LEFT);
    name_l.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    const lvl = UiKit.label_in(card, '', new Vector2(116, 48), new Vector2(330, 30), 20, UiKit.TEAL_DARK, HORIZONTAL_ALIGNMENT_LEFT);
    lvl.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    const gain = UiKit.label_in(card, '', new Vector2(116, 78), new Vector2(330, 28), 19, UiKit.GAIN, HORIZONTAL_ALIGNMENT_LEFT,
      0, UiKit.INK, 'body');
    gain.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    const dish = UiKit.label_in(card, '', new Vector2(20, 112), new Vector2(430, 28), 18, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_LEFT,
      0, UiKit.INK, 'body');
    dish.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    dish.clip_text = true;
    const bar = UiKit.level_bar(BAR_SIZE);
    bar.set_colors(new Color(0.98, 0.9, 0.8), UiKit.SAFFRON);
    card.add_child(bar);
    bar.position = new Vector2(20, 144);
    const btn = this._row_button(card, 'LEVEL UP', 20.0);
    btn.name = 'Level_' + id;
    btn.tapped.connect(bindv(this.cb('_on_level'), id));
    const more = new UiButton('MORE ›', UiKit.CREAM_BTN, MORE_SIZE);
    more.name = 'More_' + id;
    more.set_font_sizes(19);
    more.set_caption_color(UiKit.TEAL_DARK, new Color(0, 0, 0, 0), 0);
    card.add_child(more);
    more.position = new Vector2(690.0 - UiFullPanel.BTN_SIZE.x - 18.0 + (UiFullPanel.BTN_SIZE.x - MORE_SIZE.x) * 0.5, 108.0);
    more.tapped.connect(bindv(this.cb('_on_more'), id));
    const locked = UiKit.label_in(card, 'Build it in BUILD', new Vector2(460, 50), new Vector2(210, 60), 20, UiKit.INK_SOFT);
    locked.visible = false;
    return {
      'card': card, 'name': name_l, 'lvl': lvl, 'gain': gain, 'dish': dish, 'bar': bar, 'btn': btn, 'more': more,
      'locked': locked,
    };
  }

  refresh() {
    if (!this.visible && this.modulate.a <= 0.0 && dempty(this._rows)) {
      return;
    }
    if (MenuPanel._ids().join(',') !== this._sig) {
      this._rebuild();
      return;
    }
    for (const id of dkeys(this._rows)) {
      this._refresh_row(id, this._rows[id]);
    }
  }

  _refresh_buttons() {
    this.refresh();
  }

  _refresh_row(id, r) {
    const built = Game.is_built(id);
    r['name'].text = Game.station_name(id);
    const card = r['card'];
    card.modulate = built ? Color.WHITE : new Color(1, 1, 1, 0.55);
    const btn = r['btn'];
    const more = r['more'];
    const bar = r['bar'];
    r['locked'].visible = !built;
    btn.visible = built && !Game.level_maxed(id);
    more.visible = built;
    bar.visible = built;
    if (!built) {
      r['lvl'].text = '';
      r['gain'].text = '';
      r['dish'].text = '';
      return;
    }
    const lv = Game.station_level(id);
    r['lvl'].text = this.tr('Lv {n}').replaceAll('{n}', str(lv));
    const gain = r['gain'];
    if (Game.level_maxed(id)) {
      gain.text = this.tr('MAX LEVEL');
      gain.add_theme_color_override('font_color', UiKit.MAROON);
    } else {
      gain.text = this.tr('+{money}/min next level').replaceAll('{money}', Fmt.money(Game.level_up_gain(id)));
      gain.add_theme_color_override('font_color', UiKit.GAIN);
    }
    const nd = MenuPanel.next_dish(id);
    const dish = r['dish'];
    if (dempty(nd)) {
      dish.text = this.tr('Every dish is on the menu');
      bar.set_values(1, 1, 1.0);
      bar.set_labels('', '');
    } else {
      const at = int(nd['level']);
      dish.text = this.tr('Next dish at Lv {n}: {dish}').replaceAll('{n}', str(at)).replaceAll('{dish}', str(nd['title']));
      const from = int(nd['from']);
      const span = maxf(1.0, float(at - from));
      bar.set_values(lv, at, clampf(float(lv - from) / span, 0.0, 1.0));
      bar.set_labels('', '');
    }
    if (btn.visible) {
      const c = Game.level_cost(id);
      btn.set_cost(Fmt.price(c));
      btn.set_affordable(Game.can_afford(c));
    }
  }

  /** The counter's next locked dish: {dish, title, level, from (the level of the
   *  dish before it)}; {} when every dish is unlocked. */
  static next_dish(id) {
    let from = 1;
    for (const v of Game.dish_ids(id)) {
      const d = str(v);
      const at = Game.dish_unlock_level(id, d);
      if (Game.dish_unlocked(id, d)) {
        from = maxi(from, at);
        continue;
      }
      return { 'dish': d, 'title': Game.dish_title(id, d), 'level': at, 'from': from };
    }
    return {};
  }

  /** Anchors (tests / a future coach hand): a counter's LEVEL UP or MORE ›. */
  level_button(id) {
    return dhas(this._rows, id) ? this._rows[id]['btn'] : null;
  }

  _on_level(id) {
    const gid = 'menu_level_' + id;
    if (!this._allowed(gid)) {
      return;
    }
    const r = dget(this._rows, id, {});
    const btn = dget(r, 'btn', null);
    if (Game.buy_level(id)) {
      this.refresh();
      if (btn != null) {
        btn.juice();
      }
      this._flicker(dget(r, 'lvl', null));
      this.action.emit(gid);
    } else if (btn != null) {
      btn.deny();
    }
  }

  _on_more(id) {
    const gid = 'menu_open_' + id;
    if (!this._allowed(gid)) {
      return;
    }
    const more = dget(dget(this._rows, id, {}), 'more', null);
    if (more != null) {
      more.juice();
    }
    this.action.emit(gid);
  }
}
export default MenuPanel;
