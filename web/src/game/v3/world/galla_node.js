// Port of scripts/v3/world/galla_node.gd @ 4d42830 + friend visits step 3 (uncommitted, 29 Nov 2026) (Godot 4.7.2). Keep in step.
import { Node3D, Vector3, Color, fmt, clampf, maxf, minf, is_instance_valid } from '../../../gd/index.js';
import { Game, Fx, Sfx } from '../../autoload.js';
import { Models } from '../../world/models.js';
import { Layout3 } from './layout3.js';
import { Staff } from './staff.js';
import { StationNode } from './station_node.js';

/**
 * One galla (billing counter, spec 3.5): wooden desk + cash box, its cashier
 * (Munna / Bablu), its own line and its own radial timer. On the chai cart
 * (9 Nov) galla 1 is the cart's cash table: no desk, no cashier, no tap
 * (Layout3.is_cart_galla).
 *
 * Bill: Game.galla_service_time(index) (5.0 s / 1.02^(lvl-1)), frozen while
 * Game.sim_paused. On completion, in the same frame: the timer shrinks out,
 * Game.add_sale(basket, pos) credits the cash (VIP applied), Fx.cash_burst +
 * Fx.sale_number spawn at the payer's chest, the sale chime plays and the
 * traveller walks out. The next bill starts Game.galla_restart_delay()
 * (0.15 s) after a sale when someone is next in line, while they step up -
 * service never waits for the queue shuffle (critic: 12.0/min, sales 4.9-5.5 s
 * apart).
 *
 * Appears instantly when hired (no build animation; it is behind the panel).
 * Children use WORLD coordinates (Layout3); keep this node at the origin.
 */

const P = Object.freeze({ IDLE: 0, WAIT_ARRIVAL: 1, DELAY: 2, RUN: 3 });

const DEFAULT_NEXT_DELAY = 0.15;
const NEAR_START = 1.25;
// Friend visits step 3 (see help_ready; declared there in the .gd).
const HELP_MIN_LEFT = 0.4;

export class GallaNode extends Node3D {
  // signal service_started(galla: GallaNode, t: Traveller)
  // signal sold(galla: GallaNode, t: Traveller, amount: float)
  // signal client_arrived(galla: GallaNode, t: Traveller)

  static P = P;

  static DEFAULT_NEXT_DELAY = DEFAULT_NEXT_DELAY;
  static NEAR_START = NEAR_START;

  index = 0;
  desk_pos = Vector3.ZERO;
  pay_spot = Vector3.ZERO;
  queue_poly = [];
  /** Travellers waiting in line (index 0 = next). Read by UI and Game stats. */
  queue = [];
  /** The traveller at (or stepping up to) the pay spot. */
  client = null;
  cashier = null;
  desk = null;
  tap_area = null;
  sales = 0;

  _phase = P.IDLE;
  _delay = 0.0;
  _elapsed = 0.0;
  _duration = 5.0;
  _timer = null;    // from Fx, made once and reused
  _anchor = null;
  _paused = false;
  _look = Vector3.ZERO;

  constructor() {
    super();
    this.add_signals('service_started', 'sold', 'client_arrived');
  }

  setup(i) {
    this.index = i;
    this.name = fmt('Galla%d', i + 1);
    this.desk_pos = Layout3.galla_desk(i);
    this.pay_spot = Layout3.galla_pay(i);
    this.queue_poly = Layout3.galla_queue(i);
    this._look = this.desk_pos.sub(this.pay_spot);
    this._look.y = 0.0;
    // On the chai cart the cash table is the Sim's waiter-stand model and
    // nobody stands at the till (Layout3.is_cart_galla): an empty desk node,
    // a hidden cashier and no tap.
    const cart = Layout3.is_cart_galla(i);
    if (cart) {
      this.desk = new Node3D();
      this.desk.name = 'CartTill';
    } else {
      this.desk = Models.make(Layout3.galla_model(), new Vector3(1.2, 0.8, 0.6), new Color(0.55, 0.36, 0.2));
    }
    this.desk.position = this.desk_pos;
    this.desk.set_indexed('rotation:y', Layout3.GALLA_YAW);
    this.add_child(this.desk);
    this.cashier = new Staff();
    this.cashier.name = 'Cashier';
    this.add_child(this.cashier);
    this.cashier.position = Layout3.galla_cashier(i);
    const ids = [];
    const staff_name = Game.galla_staff_name(i);
    if (staff_name !== '' && !staff_name.begins_with('Galla')) {
      ids.append(staff_name.to_lower());
    }
    ids.append_array(Layout3.galla_staff_models(i));
    this.cashier.setup(ids, Layout3.GALLA_YAW, staff_name);
    this.cashier.visible = !cart;
    this._anchor = new Node3D();
    this._anchor.name = 'TimerAnchor';
    this.add_child(this._anchor);
    this._anchor.position = Layout3.galla_timer_anchor(i);
    this.tap_area = StationNode.make_tap_area(Layout3.galla_tap_size(i), 'galla');
    this.tap_area.set_meta('galla_index', i);
    this.tap_area.monitorable = false;
    this.tap_area.position = Layout3.galla_tap_center(i);
    this.tap_area.input_ray_pickable = !cart;
    this.add_child(this.tap_area);
  }

  // ================================================================ queries
  /** "PEOPLE WAITING IN LINE n" (not counting the one paying). */
  queue_length() {
    return this.queue.size();
  }

  /** Waiting + paying. */
  line_count() {
    return this.queue.size() + (this.client != null ? 1 : 0);
  }

  /** Shortest-line choice key. */
  line_load() {
    return this.line_count();
  }

  is_busy() {
    return this.client != null;
  }

  /** 0..1 progress of the current bill (0 when idle). */
  progress() {
    if (this._phase !== P.RUN) {
      return 0.0;
    }
    return clampf(this._elapsed / this._duration, 0.0, 1.0);
  }

  focus_point() {
    return Layout3.galla_focus(this.index);
  }

  slot_position(i) {
    return Layout3.queue_slot(this.queue_poly, i);
  }

  slot_look(i) {
    const here = this.slot_position(i);
    const ahead = i === 0 ? this.pay_spot : this.slot_position(i - 1);
    return ahead.sub(here);
  }

  // ================================================================ line
  enqueue(t) {
    if (this.queue.has(t) || this.client === t) {
      return;
    }
    this.queue.append(t);
    this._refresh();
  }

  /** Tutorial transfer: put `t` straight into this galla (pay spot if free, else
   *  the end of the line), standing, no walk. The first bill starts 0.15 s later. */
  inject(t) {
    if (this.client == null) {
      this.client = t;
      t.place_at(this.pay_spot, this._look);
      t.set_paying_state();
      this._phase = P.DELAY;
      this._delay = this._next_delay();
    } else {
      this.queue.append(t);
      const i = this.queue.size() - 1;
      t.place_at(this.slot_position(i), this.slot_look(i));
      t.set_line_state();
    }
  }

  remove(t) {
    const i = this.queue.gfind(t);
    if (i >= 0) {
      this.queue.remove_at(i);
      this._refresh();
    }
  }

  _refresh() {
    if (this.client == null && !this.queue.is_empty()) {
      const t = this.queue.pop_front();
      this._assign(t);
    }
    for (let i = 0; i < this.queue.size(); i++) {
      const q = this.queue[i];
      q.queue_to(this.slot_position(i), this.slot_look(i));
    }
  }

  _assign(t) {
    this.client = t;
    const to = this.pay_spot.sub(t.position);
    to.y = 0.0;
    if (to.length() <= NEAR_START) { // lint-ok: str-length (Vector3.length())
      this._phase = P.DELAY;
      this._delay = this._next_delay();
    } else {
      this._phase = P.WAIT_ARRIVAL;
    }
    t.goto_service(this.pay_spot, this._look);
  }

  _next_delay() {
    return Game.galla_restart_delay();
  }

  /** The traveller reached the pay spot. */
  client_at_spot(t) {
    if (t !== this.client) {
      return;
    }
    this.client_arrived.emit(this, t);
    if (this._phase === P.WAIT_ARRIVAL) {
      this._start();
    }
  }

  // ================================================================ service
  _start() {
    this._phase = P.RUN;
    this._elapsed = 0.0;
    this._duration = maxf(0.05, Game.galla_service_time(this.index));
    if (this._timer == null || !is_instance_valid(this._timer)) {
      this._timer = Fx.make_radial_timer(this._anchor);
    }
    if (this._timer != null) {
      this._timer.auto_finish = false;
      this._timer.start(0.0);
      this._timer.set_progress(0.0);
      this._timer.pause(Game.sim_paused);
    }
    if (this.cashier != null) {
      this.cashier.serve(true);
    }
    this.service_started.emit(this, this.client);
  }

  _process(delta) {
    const p = Game.sim_paused;
    if (p !== this._paused) {
      this._paused = p;
      if (this._timer != null && is_instance_valid(this._timer)) {
        this._timer.pause(p);
      }
    }
    if (p) {
      return;
    }
    if (this._phase === P.DELAY) {
      this._delay -= delta;
      if (this._delay <= 0.0) {
        this._start();
      }
    } else if (this._phase === P.RUN) {
      this._elapsed += delta;
      if (this._timer != null && is_instance_valid(this._timer)) {
        this._timer.set_progress(minf(this._elapsed / this._duration, 1.0));
      }
      if (this._elapsed >= this._duration) {
        this._complete();
      }
    }
  }

  /** Friend visits step 3 (docs/visits): a visiting friend's helping tap.
   *  help_ready(): a payment is being taken and has more than HELP_MIN_LEFT s
   *  to go. help_now(): it finishes on the next frame (the normal _complete()). */
  static HELP_MIN_LEFT = HELP_MIN_LEFT;

  help_ready() {
    return this._phase === P.RUN && this.client != null && is_instance_valid(this.client)
      && this._duration - this._elapsed > HELP_MIN_LEFT;
  }

  help_now() {
    if (!this.help_ready()) {
      return false;
    }
    this._elapsed = this._duration;
    return true;
  }

  _complete() {
    const t = this.client;
    this.client = null;
    this._phase = P.IDLE;
    if (this._timer != null && is_instance_valid(this._timer)) {
      this._timer.finish();
    }
    if (this.cashier != null) {
      this.cashier.serve(false);
    }
    if (t == null || !is_instance_valid(t)) {
      this._refresh();
      return;
    }
    const pos = t.chest_position();
    const final_amount = Game.add_sale(t.basket_total, pos);
    Fx.cash_burst(pos, final_amount);
    Fx.sale_number(pos, final_amount);
    Sfx.play('sale_chime');
    this.sales += 1;
    t.on_paid(this, final_amount);
    this.sold.emit(this, t, final_amount);
    this._refresh();
  }
}
