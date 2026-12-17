// Port of scripts/v3/ui/event_panel.gd @ d9433ed+ (17 Dec 2026, Godot 4.7.2). Keep in step.
// Year one, Stage 1 (17 Dec): a month's festival (Game.event_state() id not
// "baraat") gets its own header (its title, e.g. "BAISAKHI MELA"), the info
// card "All month long" with its info text, "Lasts all month" for the end
// line and no Shaadi gate row. The info card is rebuilt when the event
// changes.
import {
  Control, Node, HBoxContainer, Vector2, Color, HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_CENTER,
  HORIZONTAL_ALIGNMENT_RIGHT, VERTICAL_ALIGNMENT_CENTER, str, int, float, bool, fmt, idiv, maxi, mini, clampf,
  dget, is_dict, print, bindv, is_instance_valid,
} from '../../../gd/index.js';
import { Game } from '../../autoload.js';
import { UiFullPanel } from './ui_full_panel.js';
import { UiKit } from './ui_kit.js';
import { UiIcon } from './ui_icon.js';
import { Fmt } from '../core/fmt.js';

// Core and feel (W2-ROOT, build plan C6.4): the weekend baraat panel, a
// full-screen panel like STAFF (UiRoot loads it by path, no class_name, and
// opens it as panel "event" with open_event()). Maroon header "BARAAT
// SPECIAL", red X, then:
//  1. The info card: "This weekend only" / "A wedding party is on the road!
//     Serve the guests from the baraat bus.", the guests served and a bar to
//     the next goal, "Ends in {h}h {m}m".
//  2. One row per goal of Game.event_state().steps: "Serve {n} guests", the
//     reward (bill icon + Fmt.money, never ₹), then CLAIM (goal reached, not
//     claimed), DONE (claimed) or the progress "n/goal". The gate step's row
//     adds "SHAADI GATE: a wedding gate for your dhaba, forever" and an OWNED
//     pill once Game.shaadi_gate_owned() (owned the moment the goal is met,
//     no claim needed).
// CLAIM calls Game.claim_event_step(i) (cash through add_reward, C5.4), plays
// the reward burst from the button and emits action("event_claim_<i>").
// Gate ids: "event_claim_<i>", "panel_close". Refreshed every POLL s while
// open and on Game.event_changed. Debug print on open: "[ui] event panel:
// served <n>, steps <goals>, ends in <s> s".

const ROW_H = 132.0;
const BAR_SIZE = new Vector2(420, 24);
const OWNED_SIZE = new Vector2(120, 34);

export class EventPanel extends UiFullPanel {
  static ROW_H = ROW_H;
  static BAR_SIZE = BAR_SIZE;
  static OWNED_SIZE = OWNED_SIZE;

  /** Set by UiRoot (the reward burst). */
  hud = null;

  _info = null;
  _served = null;
  _ends = null;
  _bar = null;
  _rows = [];        // [{card, btn, done_pill, prog, owned, reward, goal}]
  _sig = '';
  // Year one: the event the info card was built for.
  _info_id = '';

  _configure() {
    this.title_text = 'BARAAT SPECIAL';
    this.header_color = UiKit.MAROON;
    this.header_dark = UiKit.MAROON_DARK;
    this.tile_color = UiKit.MARIGOLD_PALE;
    this.doodles = ['flower', 'star', 'kulhad'];
  }

  _build_body() {
    this._build_info('baraat', 'This weekend only', 'A wedding party is on the road! Serve the guests from the baraat bus.');
  }

  /** The info card for event `id` (year one: rebuilt for a festival). */
  _build_info(id, title, text) {
    if (this._info != null && is_instance_valid(this._info)) {
      this._info.queue_free();
    }
    this._info_id = id;
    this._info = this._make_info('baraat', title, text, 3);
    const people = new UiIcon('people', new Vector2(54, 54), Color.WHITE, UiKit.MAROON);
    people.bg_shape = 'rounded';
    people.pad = 0.18;
    people.position = new Vector2(26, 196);
    this._info.add_child(people);
    this._served = UiKit.label_in(this._info, '0', new Vector2(92, 190), new Vector2(180, 42), 30, UiKit.MAROON, HORIZONTAL_ALIGNMENT_LEFT);
    this._served.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    this._bar = UiKit.level_bar(BAR_SIZE);
    this._bar.set_colors(new Color(0.98, 0.86, 0.76), UiKit.MARIGOLD.darkened(0.1));
    this._info.add_child(this._bar);
    this._bar.position = new Vector2(250, 205);
    this._ends = UiKit.label_in(this._info, '', new Vector2(20, 262), new Vector2(650, 40), 21, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_CENTER,
      0, UiKit.INK, 'body');
    this._ends.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
  }

  _connect_game() {
    UiKit.gconnect('event_changed', this.cb('_on_event_changed'));
  }

  _before_open() {
    const st0 = Game.event_state();
    const eid = str(dget(st0, 'id', 'baraat'));
    if (eid !== this._info_id) {
      if (eid === 'baraat') {
        this._build_info(eid, 'This weekend only', 'A wedding party is on the road! Serve the guests from the baraat bus.');
        this._title.set_text(this.tr('BARAAT SPECIAL'));
      } else {
        this._build_info(eid, 'All month long', str(dget(st0, 'info', '')));
        this._title.set_text(this.tr(str(dget(st0, 'title', ''))));
      }
    }
    this._rebuild();
    const st = Game.event_state();
    const goals = [];
    for (const s of EventPanel._steps(st)) {
      goals.append(str(int(dget(s, 'goal', 0))));
    }
    print(fmt('[ui] event panel: served %d, steps %s, ends in %d s', int(dget(st, 'served', 0)), goals.join(','),
      int(float(dget(st, 'ends_in_s', 0.0)))));
  }

  _staged_controls() {
    const out = [this._info];
    for (const r of this._rows) {
      out.append(r['card']);
    }
    return out;
  }

  _on_poll() {
    this.refresh();
  }

  _on_event_changed() {
    if (this.visible) {
      this.refresh();
    }
  }

  static _steps(st) {
    const v = dget(st, 'steps', []);
    return Array.isArray(v) ? v : [];
  }

  /** The gate step's index (economy event.baraat.gate_step, 1). */
  static gate_step() {
    const ev = dget(Game.eco, 'event', {});
    if (is_dict(ev)) {
      const b = dget(ev, 'baraat', {});
      if (is_dict(b)) {
        return int(dget(b, 'gate_step', 1));
      }
    }
    return 1;
  }

  _rebuild() {
    for (const r of this._rows) {
      r['card'].queue_free();
    }
    this._rows.clear();
    const steps = EventPanel._steps(Game.event_state());
    let y = UiFullPanel.ROWS_Y;
    const gi = str(dget(Game.event_state(), 'id', 'baraat')) === 'baraat' ? EventPanel.gate_step() : -1;
    for (let i = 0; i < steps.size(); i++) {
      const s = steps[i];
      const h = ROW_H + (i === gi ? 34.0 : 0.0);
      this._rows.append(this._make_row(i, int(dget(s, 'goal', 0)), i === gi, y, h));
      y += h + UiFullPanel.ROW_GAP;
    }
    this._sig = str(steps.size());
    this.refresh();
  }

  _make_row(i, goal, gate_row, y, h) {
    const card = this._row_card(y, h);
    card.name = fmt('Step%d', i);
    const ic = new UiIcon(gate_row ? 'rosette' : 'people', new Vector2(80, 80), Color.WHITE, UiKit.MARIGOLD_PALE);
    ic.pad = 0.1;
    ic.position = new Vector2(16, 24);
    card.add_child(ic);
    const title = this.tr('Serve {n} guests').replaceAll('{n}', str(goal));
    const tl = UiKit.label_in(card, title, new Vector2(112, 10), new Vector2(350, 40), 24, UiKit.MAROON, HORIZONTAL_ALIGNMENT_LEFT);
    tl.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    const rw = new HBoxContainer();
    rw.mouse_filter = Control.MOUSE_FILTER_IGNORE;
    rw.add_theme_constant_override('separation', 8);
    card.add_child(rw);
    UiKit.place(rw, new Vector2(112, 54), new Vector2(340, 36));
    const note = new UiIcon('note', new Vector2(36, 24));
    note.size_flags_vertical = Control.SIZE_SHRINK_CENTER;
    rw.add_child(note);
    const reward = UiKit.label('', 24, UiKit.GAIN);
    reward.vertical_alignment = VERTICAL_ALIGNMENT_CENTER;
    reward.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    rw.add_child(reward);
    let owned = null;
    if (gate_row) {
      const gl = UiKit.label_in(card, 'SHAADI GATE: a wedding gate for your dhaba, forever', new Vector2(112, 94),
        new Vector2(440, 34), 17, UiKit.MAROON_DARK, HORIZONTAL_ALIGNMENT_LEFT, 0, UiKit.INK, 'body');
      gl.clip_text = true;
      owned = UiKit.pill(UiKit.MAROON, OWNED_SIZE);
      owned.name = 'Owned';
      card.add_child(owned);
      owned.position = new Vector2(690.0 - OWNED_SIZE.x - 22.0, h - OWNED_SIZE.y - 14.0);
      UiKit.label_in(owned, 'OWNED', new Vector2(0, -4), new Vector2(OWNED_SIZE.x, OWNED_SIZE.y + 8.0), 17, Color.WHITE);
      owned.visible = false;
    }
    const btn = this._row_button(card, 'CLAIM', 18.0);
    btn.name = fmt('Claim%d', i);
    btn.tapped.connect(bindv(this.cb('_on_claim'), i));
    const done_pill = UiKit.pill(UiKit.GAIN, new Vector2(150, 50));
    done_pill.name = 'Done';
    card.add_child(done_pill);
    done_pill.position = new Vector2(690.0 - 150.0 - 42.0, 28.0);
    UiKit.label_in(done_pill, 'DONE', new Vector2(0, -4), new Vector2(150, 58), 22, Color.WHITE);
    const prog = UiKit.label_in(card, '', new Vector2(470, 30), new Vector2(200, 50), 26, UiKit.INK_SOFT, HORIZONTAL_ALIGNMENT_RIGHT);
    prog.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED;
    return { 'card': card, 'btn': btn, 'done_pill': done_pill, 'prog': prog, 'owned': owned, 'reward': reward, 'goal': goal };
  }

  refresh() {
    const st = Game.event_state();
    const steps = EventPanel._steps(st);
    if (str(steps.size()) !== this._sig) {
      this._rebuild();
      return;
    }
    const served = int(dget(st, 'served', 0));
    this._served.text = Fmt.count(served);
    let next_goal = 0;
    for (const s of steps) {
      const g = int(dget(s, 'goal', 0));
      if (served < g) {
        next_goal = g;
        break;
      }
    }
    if (next_goal > 0) {
      this._bar.set_values(served, next_goal, clampf(float(served) / float(next_goal), 0.0, 1.0));
      this._bar.set_labels(Fmt.count(served), Fmt.count(next_goal));
    } else {
      this._bar.set_values(served, served, 1.0);
      this._bar.set_labels(Fmt.count(served), '');
    }
    const secs = maxi(0, int(float(dget(st, 'ends_in_s', 0.0))));
    const hh = idiv(secs, 3600);
    const mm = idiv(secs % 3600, 60);
    this._ends.text = this.tr('Ends in {h}h {m}m').replaceAll('{h}', str(hh)).replaceAll('{m}', str(mm));
    if (float(dget(st, 'ends_in_s', 0.0)) < 0.0) {
      this._ends.text = this.tr('Lasts all month');
    }
    const owned_gate = bool(dget(st, 'gate_owned', false));
    for (let i = 0; i < mini(steps.size(), this._rows.size()); i++) {
      const s = steps[i];
      const r = this._rows[i];
      const done = bool(dget(s, 'done', false));
      const claimed = bool(dget(s, 'claimed', false));
      r['reward'].text = Fmt.money(float(dget(s, 'reward', 0.0)));
      const btn = r['btn'];
      btn.visible = done && !claimed;
      r['done_pill'].visible = claimed;
      const prog = r['prog'];
      prog.visible = !done;
      prog.text = fmt('%s/%s', Fmt.count(mini(served, int(r['goal']))), Fmt.count(int(r['goal'])));
      const ow = dget(r, 'owned', null);
      if (ow instanceof Control) {
        ow.visible = owned_gate;
      }
    }
  }

  /** Anchor: step i's CLAIM button (null unless it shows). */
  claim_button(i) {
    if (i < 0 || i >= this._rows.size()) {
      return null;
    }
    const b = this._rows[i]['btn'];
    return b.visible ? b : null;
  }

  _on_claim(i) {
    const id = fmt('event_claim_%d', i);
    if (!this._allowed(id)) {
      return;
    }
    const b = this.claim_button(i);
    if (b == null) {
      return;
    }
    const at = b.get_global_rect().get_center();
    const got = Game.claim_event_step(i);
    if (got <= 0.0) {
      b.deny();
      return;
    }
    b.juice();
    if (this.hud != null) {
      this.hud.play_reward_burst(at, got);
    }
    this.refresh();
    this.action.emit(id);
  }
}
export default EventPanel;
