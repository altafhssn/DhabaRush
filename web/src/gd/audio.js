// Audio on WebAudio with Godot 4.7 names: AudioServer (buses, dB, mute, solo,
// sends, effects), AudioStreamPlayer, AudioStream / AudioStreamWAV /
// AudioStreamOggVorbis / AudioStreamMP3 (decoded once into AudioBuffers),
// AudioEffect* (filters -> BiquadFilterNode, limiters -> DynamicsCompressorNode).
// Owned by the platform layer.
//
// Graph: voice (AudioBufferSourceNode -> GainNode = player volume_db)
//   -> bus input -> [effect slot: wet / dry pair per effect] ... -> bus fader
//   (volume_db, mute) -> send bus input ... -> Master fader -> destination.
// Effects run before the bus volume, as in Godot's mixer.
//
// Browser unlock: the AudioContext starts suspended until a user gesture
// (pointer / touch / key). While it is locked, a one-shot play() does not
// queue up: the player reports `playing` for the sound's length and then emits
// `finished` silently; looping beds (music, ambience) wait and start on unlock.
import { GObject, Resource, push_error, push_warning, call_deferred } from './object.js';
import { Node, SceneTree } from './node.js';
import { ClassDB, Engine, Performance } from './platform.js';

const G = globalThis;
const warned = new Set();
const warn_once = (k, msg) => { if (!warned.has(k)) { warned.add(k); push_warning(msg); } };
const RAMP = 0.005;        // s, time constant for gain changes (Godot ramps over one mix chunk)

/** @GlobalScope linear_to_db / db_to_linear (Godot's constants). */
export function linear_to_db(x) { return Math.log(x) * 8.6858896380650365530225783783321; }
export function db_to_linear(db) { return Math.exp(db * 0.11512925464970228420089957273422); }

// ------------------------------------------------------------------ context + unlock
let _ctx = null;
let _ctx_failed = false;
let _unlock_installed = false;
/** The shared AudioContext (created on first use; null without WebAudio). */
export function audio_context() {
  if (_ctx || _ctx_failed) return _ctx;
  const AC = G.AudioContext || G.webkitAudioContext;
  if (!AC) { _ctx_failed = true; return null; }
  try { _ctx = new AC({ latencyHint: 'interactive' }); } catch {
    try { _ctx = new AC(); } catch { _ctx_failed = true; return null; }
  }
  _ctx.onstatechange = () => AudioServer._on_state();
  install_unlock();
  AudioServer._build_graph();
  return _ctx;
}
/** True once the browser lets the context play. */
export function audio_unlocked() { return !!_ctx && _ctx.state === 'running'; }
function install_unlock() {
  if (_unlock_installed || typeof G.addEventListener !== 'function') return;
  _unlock_installed = true;
  const kick = () => {
    const ctx = _ctx;
    if (!ctx || ctx.state === 'running' || ctx.state === 'closed') return;
    try { const p = ctx.resume(); if (p && p.then) p.then(() => AudioServer._on_state(), () => {}); } catch { /* ignore */ }
    try {   // iOS: a silent buffer started inside the gesture opens the output
      const b = ctx.createBuffer(1, 1, 22050);
      const s = ctx.createBufferSource();
      s.buffer = b; s.connect(ctx.destination); s.start(0);
    } catch { /* ignore */ }
  };
  const opt = { capture: true, passive: true };
  for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'keydown', 'click']) G.addEventListener(ev, kick, opt);
  if (G.document && G.document.addEventListener) {
    G.document.addEventListener('visibilitychange', () => { if (!G.document.hidden) kick(); });
  }
}
const now_s = () => ((G.performance && G.performance.now) ? G.performance.now() : Date.now()) / 1000;
const set_gain = (param, v, immediate = false) => {
  if (!_ctx) return;
  try {
    if (immediate) { param.cancelScheduledValues(_ctx.currentTime); param.setValueAtTime(v, _ctx.currentTime); }
    else param.setTargetAtTime(v, _ctx.currentTime, RAMP);
  } catch { param.value = v; }
};

// ------------------------------------------------------------------ effects
export class AudioEffect extends Resource {
  constructor() { super(); this._insts = new Set(); }
  /** {input, output, update(), dispose()} for one bus slot, or null (pass-through). */
  _instance(_ctx) { return null; }
  _changed() { for (const i of this._insts) { try { i.update(); } catch { /* ignore */ } } }
}

const FILTER_MODE = { lowpass: 'lowpass', highpass: 'highpass', bandpass: 'bandpass', notch: 'notch',
  lowshelf: 'lowshelf', highshelf: 'highshelf', peaking: 'peaking' };
export class AudioEffectFilter extends AudioEffect {
  static FILTER_6DB = 0; static FILTER_12DB = 1; static FILTER_18DB = 2; static FILTER_24DB = 3;
  constructor() {
    super();
    this._cutoff = 2000; this._resonance = 0.5; this._gain = 1; this._db = 0;
  }
  get cutoff_hz() { return this._cutoff; }
  set cutoff_hz(v) { this._cutoff = +v; this._changed(); }
  get resonance() { return this._resonance; }
  set resonance(v) { this._resonance = +v; this._changed(); }
  get gain() { return this._gain; }
  set gain(v) { this._gain = +v; this._changed(); }
  get db() { return this._db; }
  set db(v) { this._db = v | 0; this._changed(); }
  set_cutoff(v) { this.cutoff_hz = v; } get_cutoff() { return this._cutoff; }
  set_resonance(v) { this.resonance = v; } get_resonance() { return this._resonance; }
  set_gain(v) { this.gain = v; } get_gain() { return this._gain; }
  set_db(v) { this.db = v; } get_db() { return this._db; }
  _mode() { return 'lowpass'; }
  /** Godot's AudioFilterSW: one RBJ biquad per stage (FILTER_6DB = 1 stage ...),
   *  Q = resonance (x2 band-pass); WebAudio's low/high-pass Q is in dB. */
  _instance(ctx) {
    const stages = Math.max(1, Math.min(4, this._db + 1));
    const nodes = [];
    for (let i = 0; i < stages; i++) {
      const f = ctx.createBiquadFilter();
      if (i) nodes[i - 1].connect(f);
      nodes.push(f);
    }
    const inst = {
      input: nodes[0], output: nodes[nodes.length - 1],
      update: () => {
        const mode = this._mode();
        const sr = ctx.sampleRate;
        let fc = this._cutoff > sr / 2 ? sr / 2 - 100 : this._cutoff;
        if (fc < 1) fc = 1;
        let q = this._resonance <= 0 ? 0.0001 : this._resonance;
        if (mode === 'bandpass') q *= 2;
        else if (mode === 'peaking') q *= 3;
        if (stages > 1 && q > 1) q = Math.pow(q, 1 / stages);
        let g = Math.max(this._gain, 0.001);
        if (stages > 1) g = Math.pow(g, 1 / (stages + 1));
        for (const n of nodes) {
          n.type = FILTER_MODE[mode] || 'lowpass';
          set_gain(n.frequency, fc);
          n.Q.value = (mode === 'lowpass' || mode === 'highpass') ? 20 * Math.log10(q) : q;
          n.gain.value = 20 * Math.log10(g);
        }
      },
      dispose: () => { for (const n of nodes) { try { n.disconnect(); } catch { /* ignore */ } } },
    };
    inst.update();
    return inst;
  }
}
export class AudioEffectLowPassFilter extends AudioEffectFilter { _mode() { return 'lowpass'; } }
export class AudioEffectHighPassFilter extends AudioEffectFilter { _mode() { return 'highpass'; } }
export class AudioEffectBandPassFilter extends AudioEffectFilter { _mode() { return 'bandpass'; } }
export class AudioEffectNotchFilter extends AudioEffectFilter { _mode() { return 'notch'; } }
export class AudioEffectLowShelfFilter extends AudioEffectFilter { _mode() { return 'lowshelf'; } }
export class AudioEffectHighShelfFilter extends AudioEffectFilter { _mode() { return 'highshelf'; } }
export class AudioEffectBandLimitFilter extends AudioEffectFilter { _mode() { return 'bandpass'; } }

/** Limiter: pre-gain -> DynamicsCompressor (knee 0, ratio 20, threshold =
 *  ceiling; a gain cancels WebAudio's automatic make-up gain) -> a saturating
 *  WaveShaper that holds the ceiling on the transients the compressor lets
 *  through (Godot's HardLimiter is a look-ahead brick wall; WebAudio has none). */
const SHAPER_RANGE = 4;   // the shaper sees input / 4, so overs up to +12 dB stay smooth
function ceiling_curve(ceiling) {
  const n = 4096, curve = new Float32Array(n);
  const knee = ceiling * 0.94;   // transparent up to about 0.5 dB under the ceiling
  for (let i = 0; i < n; i++) {
    const v = ((i / (n - 1)) * 2 - 1) * SHAPER_RANGE;
    const a = Math.abs(v);
    const y = a <= knee ? a : knee + (ceiling - knee) * Math.tanh((a - knee) / (ceiling - knee));
    curve[i] = Math.sign(v) * y / SHAPER_RANGE;
  }
  return curve;
}
function limiter_instance(ctx, fx, params) {
  const pre = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  const post = ctx.createGain();
  const into = ctx.createGain();
  const shaper = ctx.createWaveShaper();
  const out = ctx.createGain();
  into.gain.value = 1 / SHAPER_RANGE;
  out.gain.value = SHAPER_RANGE;
  shaper.oversample = '2x';
  pre.connect(comp); comp.connect(post); post.connect(into); into.connect(shaper); shaper.connect(out);
  let curve_for = null;
  const inst = {
    input: pre, output: out,
    update: () => {
      const { pre_db, threshold_db, release, ceiling_db } = params();
      const t = Math.max(-100, Math.min(0, threshold_db));
      set_gain(pre.gain, db_to_linear(pre_db));
      comp.threshold.value = t;
      comp.knee.value = 0;
      comp.ratio.value = 20;
      comp.attack.value = 0;
      comp.release.value = Math.max(0, release);
      // spec: makeup = (1 / full_range_gain)^0.6, full range gain = curve(0 dB)
      const full_db = t + (0 - t) / 20;
      set_gain(post.gain, Math.pow(db_to_linear(full_db), 0.6));
      const c = Math.min(1, db_to_linear(ceiling_db));
      if (c !== curve_for) { shaper.curve = ceiling_curve(c); curve_for = c; }
    },
    dispose: () => { for (const n of [pre, comp, post, into, shaper, out]) { try { n.disconnect(); } catch { /* ignore */ } } },
  };
  inst.update();
  return inst;
}
export class AudioEffectHardLimiter extends AudioEffect {
  constructor() { super(); this._ceiling = -0.3; this._pre = 0; this._release = 0.1; }
  get ceiling_db() { return this._ceiling; }
  set ceiling_db(v) { this._ceiling = +v; this._changed(); }
  get pre_gain_db() { return this._pre; }
  set pre_gain_db(v) { this._pre = +v; this._changed(); }
  get release() { return this._release; }
  set release(v) { this._release = +v; this._changed(); }
  _instance(ctx) {
    return limiter_instance(ctx, this, () => ({ pre_db: this._pre, threshold_db: this._ceiling, release: this._release, ceiling_db: this._ceiling }));
  }
}
export class AudioEffectLimiter extends AudioEffect {
  constructor() { super(); this._ceiling = -0.1; this._threshold = 0; this.soft_clip_db = 2; this.soft_clip_ratio = 10; }
  get ceiling_db() { return this._ceiling; }
  set ceiling_db(v) { this._ceiling = +v; this._changed(); }
  get threshold_db() { return this._threshold; }
  set threshold_db(v) { this._threshold = +v; this._changed(); }
  _instance(ctx) {
    return limiter_instance(ctx, this, () => ({ pre_db: 0, threshold_db: Math.min(this._threshold, this._ceiling), release: 0.1, ceiling_db: this._ceiling }));
  }
}
export class AudioEffectAmplify extends AudioEffect {
  constructor() { super(); this._vol = 0; }
  get volume_db() { return this._vol; }
  set volume_db(v) { this._vol = +v; this._changed(); }
  get volume_linear() { return db_to_linear(this._vol); }
  set volume_linear(v) { this.volume_db = linear_to_db(v); }
  _instance(ctx) {
    const g = ctx.createGain();
    const inst = { input: g, output: g, update: () => set_gain(g.gain, db_to_linear(this._vol)), dispose: () => { try { g.disconnect(); } catch { /* ignore */ } } };
    inst.update();
    return inst;
  }
}
export class AudioEffectCompressor extends AudioEffect {
  constructor() { super(); this.threshold = 0; this.ratio = 4; this.gain = 0; this.attack_us = 20; this.release_ms = 250; this.mix = 1; this.sidechain = ''; }
  _instance(ctx) {
    const c = ctx.createDynamicsCompressor();
    const g = ctx.createGain();
    c.connect(g);
    const inst = {
      input: c, output: g,
      update: () => {
        c.threshold.value = Math.max(-100, Math.min(0, this.threshold));
        c.ratio.value = Math.max(1, Math.min(20, this.ratio));
        c.attack.value = this.attack_us / 1e6;
        c.release.value = this.release_ms / 1000;
        set_gain(g.gain, db_to_linear(this.gain));
      },
      dispose: () => { try { c.disconnect(); g.disconnect(); } catch { /* ignore */ } },
    };
    inst.update();
    return inst;
  }
}

// ------------------------------------------------------------------ AudioServer
class Bus {
  constructor(name) {
    this.name = name;
    this.volume_db = 0;
    this.mute = false;
    this.solo = false;
    this.bypass = false;
    this.send = '';             // '' = Master (Godot's default for a new bus)
    this.effects = [];          // {fx, enabled, inst, wet, dry, out}
    this._in = null;            // GainNode: players and sending buses connect here
    this._fader = null;         // GainNode: volume / mute
    this._dest = null;
  }
}

class _AudioServer extends GObject {
  constructor() {
    super();
    this.add_signals('bus_layout_changed', 'bus_renamed');
    Object.assign(this, { SPEAKER_MODE_STEREO: 0, SPEAKER_SURROUND_31: 1, SPEAKER_SURROUND_51: 2, SPEAKER_SURROUND_71: 3,
      PLAYBACK_TYPE_DEFAULT: 0, PLAYBACK_TYPE_STREAM: 1, PLAYBACK_TYPE_SAMPLE: 2, PLAYBACK_TYPE_MAX: 3 });
    const master = new Bus('Master');
    master.send = '';
    this._buses = [master];
    this._players = new Set();      // players that own voices (bus reconnects, unlock)
    this._speed = 1;
    this.output_device = 'Default';
    this.input_device = 'Default';
  }
  get playback_speed_scale() { return this._speed; }
  set playback_speed_scale(v) {
    this._speed = Math.max(0.01, +v);
    for (const p of this._players) p._apply_rate();
  }
  get bus_count() { return this._buses.length; }
  set bus_count(n) {
    n = Math.max(1, n | 0);
    while (this._buses.length < n) this._add_bus_raw(-1);
    while (this._buses.length > n) this._remove_bus_raw(this._buses.length - 1);
    this._layout_changed();
  }
  set_bus_count(n) { this.bus_count = n; }
  get_bus_count() { return this.bus_count; }
  _check(i, what) {
    if (!(i >= 0 && i < this._buses.length)) { push_error(`AudioServer.${what}: bus index ${i} out of range (${this._buses.length}).`); return false; }
    return true;
  }
  _unique_name(base) {
    let name = base, n = 1;
    while (this._buses.some(b => b.name === name)) { n++; name = `${base} ${n}`; }
    return name;
  }
  _add_bus_raw(at) {
    const b = new Bus(this._unique_name('New Bus'));
    if (at < 0 || at >= this._buses.length) this._buses.push(b); else this._buses.splice(Math.max(1, at), 0, b);
    if (_ctx) this._make_bus_nodes(b);
    return b;
  }
  _remove_bus_raw(i) {
    const b = this._buses[i];
    this._buses.splice(i, 1);
    this._dispose_bus(b);
  }
  add_bus(at_position = -1) { this._add_bus_raw(at_position); this._layout_changed(); }
  remove_bus(i) {
    if (i === 0) { push_error("AudioServer.remove_bus: can't remove the Master bus."); return; }
    if (!this._check(i, 'remove_bus')) return;
    this._remove_bus_raw(i);
    this._layout_changed();
  }
  move_bus(i, to) {
    if (i < 1 || i >= this._buses.length || (to !== -1 && (to < 1 || to > this._buses.length))) { push_error('AudioServer.move_bus: invalid bus index.'); return; }
    if (i === to) return;
    const [b] = this._buses.splice(i, 1);
    if (to === -1) this._buses.push(b); else this._buses.splice(to < i ? to : to - 1, 0, b);
    this._layout_changed();
  }
  get_bus_index(name) { return this._buses.findIndex(b => b.name === String(name)); }
  get_bus_name(i) { return this._check(i, 'get_bus_name') ? this._buses[i].name : ''; }
  set_bus_name(i, name) {
    if (!this._check(i, 'set_bus_name')) return;
    name = String(name);
    const b = this._buses[i];
    if (i === 0 && name !== 'Master') return;   // bus 0 is always Master
    if (b.name === name) return;
    const old = b.name;
    b.name = this._buses.some(o => o !== b && o.name === name) ? this._unique_name(name) : name;
    this._relink_all();
    this.bus_renamed.emit(i, old, b.name);
  }
  get_bus_channels() { return 1; }
  set_bus_volume_db(i, db) {
    if (!this._check(i, 'set_bus_volume_db')) return;
    this._buses[i].volume_db = +db;
    this._apply_fader(this._buses[i]);
  }
  get_bus_volume_db(i) { return this._check(i, 'get_bus_volume_db') ? this._buses[i].volume_db : 0; }
  set_bus_volume_linear(i, v) { this.set_bus_volume_db(i, linear_to_db(v)); }
  get_bus_volume_linear(i) { return db_to_linear(this.get_bus_volume_db(i)); }
  set_bus_send(i, send) {
    if (!this._check(i, 'set_bus_send')) return;
    this._buses[i].send = String(send);
    this._link_bus(i);
  }
  get_bus_send(i) { return this._check(i, 'get_bus_send') ? this._buses[i].send : ''; }
  set_bus_mute(i, on) {
    if (!this._check(i, 'set_bus_mute')) return;
    this._buses[i].mute = !!on;
    this._apply_fader(this._buses[i]);
  }
  is_bus_mute(i) { return this._check(i, 'is_bus_mute') ? this._buses[i].mute : false; }
  set_bus_solo(i, on) {
    if (!this._check(i, 'set_bus_solo')) return;
    this._buses[i].solo = !!on;
    for (const b of this._buses) this._apply_fader(b);
  }
  is_bus_solo(i) { return this._check(i, 'is_bus_solo') ? this._buses[i].solo : false; }
  set_bus_bypass_effects(i, on) {
    if (!this._check(i, 'set_bus_bypass_effects')) return;
    this._buses[i].bypass = !!on;
    this._rebuild_chain(this._buses[i]);
  }
  is_bus_bypassing_effects(i) { return this._check(i, 'is_bus_bypassing_effects') ? this._buses[i].bypass : false; }
  add_bus_effect(i, fx, at_position = -1) {
    if (!this._check(i, 'add_bus_effect')) return;
    if (!(fx instanceof AudioEffect)) { push_error('AudioServer.add_bus_effect: not an AudioEffect.'); return; }
    const b = this._buses[i];
    const slot = { fx, enabled: true, inst: null, wet: null, dry: null, out: null };
    if (at_position < 0 || at_position >= b.effects.length) b.effects.push(slot); else b.effects.splice(at_position, 0, slot);
    this._rebuild_chain(b);
  }
  remove_bus_effect(i, e) {
    if (!this._check(i, 'remove_bus_effect')) return;
    const b = this._buses[i];
    if (!(e >= 0 && e < b.effects.length)) { push_error(`AudioServer.remove_bus_effect: effect ${e} out of range.`); return; }
    b.effects.splice(e, 1);
    this._rebuild_chain(b);
  }
  get_bus_effect_count(i) { return this._check(i, 'get_bus_effect_count') ? this._buses[i].effects.length : 0; }
  get_bus_effect(i, e) {
    if (!this._check(i, 'get_bus_effect')) return null;
    const s = this._buses[i].effects[e];
    if (!s) { push_error(`AudioServer.get_bus_effect: effect ${e} out of range.`); return null; }
    return s.fx;
  }
  get_bus_effect_instance() { return null; }
  swap_bus_effects(i, a, b) {
    if (!this._check(i, 'swap_bus_effects')) return;
    const fx = this._buses[i].effects;
    [fx[a], fx[b]] = [fx[b], fx[a]];
    this._rebuild_chain(this._buses[i]);
  }
  set_bus_effect_enabled(i, e, on) {
    if (!this._check(i, 'set_bus_effect_enabled')) return;
    const s = this._buses[i].effects[e];
    if (!s) { push_error(`AudioServer.set_bus_effect_enabled: effect ${e} out of range.`); return; }
    s.enabled = !!on;
    this._apply_slot(s);
  }
  is_bus_effect_enabled(i, e) {
    if (!this._check(i, 'is_bus_effect_enabled')) return false;
    const s = this._buses[i].effects[e];
    return s ? s.enabled : false;
  }
  get_bus_peak_volume_left_db() { return -200; }
  get_bus_peak_volume_right_db() { return -200; }
  is_bus_channel_active() { return false; }
  get_mix_rate() { return _ctx ? _ctx.sampleRate : 44100; }
  get_input_mix_rate() { return this.get_mix_rate(); }
  get_output_latency() { return _ctx ? (_ctx.outputLatency || _ctx.baseLatency || 0) : 0; }
  get_time_to_next_mix() { return 0; }
  get_time_since_last_mix() { return 0; }
  get_speaker_mode() { return 0; }
  get_output_device_list() { return ['Default']; }
  get_input_device_list() { return []; }
  lock() {}
  unlock() {}
  set_enable_tagging_used_audio_streams() {}
  is_stream_registered_as_sample() { return false; }
  register_stream_as_sample() {}
  generate_bus_layout() { return null; }
  set_bus_layout() { warn_once('layout', 'AudioServer.set_bus_layout is not supported on the web.'); }

  // ---------------------------------------------------------------- graph
  _layout_changed() {
    this._relink_all();
    this.bus_layout_changed.emit();
  }
  _build_graph() {
    for (const b of this._buses) this._make_bus_nodes(b);
    this._relink_all();
  }
  _make_bus_nodes(b) {
    if (!_ctx || b._in) return;
    b._in = _ctx.createGain();
    b._fader = _ctx.createGain();
    this._rebuild_chain(b);
    this._apply_fader(b, true);
  }
  _dispose_bus(b) {
    for (const s of b.effects) this._drop_slot(s);
    for (const n of [b._in, b._fader]) { if (n) { try { n.disconnect(); } catch { /* ignore */ } } }
    b._in = b._fader = b._dest = null;
  }
  _drop_slot(s) {
    if (s.inst) { s.fx._insts.delete(s.inst); s.inst.dispose(); }
    for (const n of [s.wet, s.dry, s.out]) { if (n) { try { n.disconnect(); } catch { /* ignore */ } } }
    s.inst = s.wet = s.dry = s.out = null;
  }
  /** in -> slot (wet: effect, dry: through) -> ... -> fader. */
  _rebuild_chain(b) {
    if (!_ctx || !b._in) return;
    try { b._in.disconnect(); } catch { /* ignore */ }
    for (const s of b.effects) this._drop_slot(s);
    let prev = b._in;
    if (!b.bypass) {
      for (const s of b.effects) {
        let inst = null;
        try { inst = s.fx._instance(_ctx); } catch (e) { push_error(`AudioServer: effect ${s.fx.get_class()} failed (${e}).`); }
        if (!inst) { warn_once('fx_' + s.fx.get_class(), `AudioServer: ${s.fx.get_class()} is a pass-through on the web.`); continue; }
        s.inst = inst;
        s.fx._insts.add(inst);
        s.wet = _ctx.createGain(); s.dry = _ctx.createGain(); s.out = _ctx.createGain();
        prev.connect(inst.input); inst.output.connect(s.wet); s.wet.connect(s.out);
        prev.connect(s.dry); s.dry.connect(s.out);
        this._apply_slot(s, true);
        prev = s.out;
      }
    }
    prev.connect(b._fader);
  }
  _apply_slot(s, immediate = false) {
    if (!s.wet) return;
    set_gain(s.wet.gain, s.enabled ? 1 : 0, immediate);
    set_gain(s.dry.gain, s.enabled ? 0 : 1, immediate);
  }
  _apply_fader(b, immediate = false) {
    if (!b._fader) return;
    const any_solo = this._buses.some(x => x.solo);
    const silent = b.mute || (any_solo && !b.solo && b !== this._buses[0]);
    set_gain(b._fader.gain, silent ? 0 : db_to_linear(b.volume_db), immediate);
  }
  /** Where bus i sends: an earlier bus by name, else Master; Master -> output. */
  _target_index(i) {
    if (i === 0) return -1;
    const t = this.get_bus_index(this._buses[i].send);
    return t >= 0 && t < i ? t : 0;
  }
  _link_bus(i) {
    const b = this._buses[i];
    if (!_ctx || !b._fader) return;
    const t = this._target_index(i);
    const dest = t < 0 ? _ctx.destination : this._buses[t]._in;
    if (dest === b._dest) return;
    try { b._fader.disconnect(); } catch { /* ignore */ }
    b._fader.connect(dest);
    b._dest = dest;
  }
  _relink_all() {
    for (let i = 0; i < this._buses.length; i++) this._link_bus(i);
    for (const p of this._players) p._relink();
  }
  /** Input node of a bus by name (unknown names play on Master, as in Godot). */
  _bus_input(name) {
    if (!_ctx) return null;
    const i = this.get_bus_index(name);
    const b = this._buses[i >= 0 ? i : 0];
    if (!b._in) { this._make_bus_nodes(b); this._link_bus(i >= 0 ? i : 0); }
    return b._in;
  }
  _on_state() {
    if (!audio_unlocked()) return;
    for (const p of [...this._players]) p._start_pending();
  }
}
export const AudioServer = new _AudioServer();
Performance._audio_latency = () => AudioServer.get_output_latency();

// ------------------------------------------------------------------ streams
/** Reads a RIFF/WAVE header: {format, channels, rate, bits, data_offset, data_bytes, frames, loop}. */
export function parse_wav(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.length < 12) return null;
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const tag = (o) => String.fromCharCode(u8[o], u8[o + 1], u8[o + 2], u8[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let o = 12;
  const info = { format: 1, channels: 1, rate: 44100, bits: 16, data_offset: -1, data_bytes: 0, frames: 0, loop: null };
  while (o + 8 <= u8.length) {
    const id = tag(o);
    const size = dv.getUint32(o + 4, true);
    const body = o + 8;
    if (id === 'fmt ') {
      info.format = dv.getUint16(body, true);
      info.channels = dv.getUint16(body + 2, true);
      info.rate = dv.getUint32(body + 4, true);
      info.bits = dv.getUint16(body + 14, true);
      if (info.format === 0xFFFE && size >= 26) info.format = dv.getUint16(body + 24, true);
    } else if (id === 'data') {
      info.data_offset = body;
      info.data_bytes = Math.min(size, u8.length - body);
    } else if (id === 'smpl' && size >= 36) {
      const loops = dv.getUint32(body + 28, true);
      if (loops > 0 && size >= 60) {
        const type = dv.getUint32(body + 36 + 4, true);
        info.loop = { mode: type === 1 ? 2 : type === 2 ? 3 : 1, begin: dv.getUint32(body + 36 + 8, true), end: dv.getUint32(body + 36 + 12, true) };
      }
    }
    o = body + size + (size & 1);
  }
  if (info.data_offset < 0) return null;
  const bps = Math.max(1, info.bits >> 3) * info.channels;
  info.frames = Math.floor(info.data_bytes / bps);
  return info;
}
/** Ogg Vorbis: {rate, channels, frames} from the id header and the last granule position. */
export function parse_ogg(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const is_page = (o) => u8[o] === 0x4f && u8[o + 1] === 0x67 && u8[o + 2] === 0x67 && u8[o + 3] === 0x53;
  if (u8.length < 58 || !is_page(0)) return null;
  // first page: header (27 + segments) then the identification packet
  const segs = u8[26];
  const p = 27 + segs;
  if (u8[p] !== 1 || String.fromCharCode(...u8.subarray(p + 1, p + 7)) !== 'vorbis') return null;
  const channels = u8[p + 11];
  const rate = dv.getUint32(p + 12, true);
  let frames = 0;
  for (let o = u8.length - 27; o >= 0; o--) {
    if (!is_page(o)) continue;
    const lo = dv.getUint32(o + 6, true), hi = dv.getInt32(o + 10, true);
    if (hi === -1 && lo === 0xFFFFFFFF) continue;
    frames = hi * 4294967296 + lo;
    if (frames > 0) break;
  }
  return { rate, channels, frames };
}
function decode_wav_pcm(ctx, info, u8) {
  const { channels, frames, bits, format } = info;
  if (!(format === 1 || format === 3) || frames <= 0) return null;
  let buf;
  try { buf = ctx.createBuffer(channels, frames, info.rate); } catch { return null; }
  const dv = new DataView(u8.buffer, u8.byteOffset + info.data_offset, info.data_bytes);
  const step = (bits >> 3) * channels;
  for (let c = 0; c < channels; c++) {
    const out = buf.getChannelData(c);
    let o = c * (bits >> 3);
    for (let i = 0; i < frames; i++, o += step) {
      let v;
      if (format === 3) v = bits === 64 ? dv.getFloat64(o, true) : dv.getFloat32(o, true);
      else if (bits === 16) v = dv.getInt16(o, true) / 32768;
      else if (bits === 8) v = (dv.getUint8(o) - 128) / 128;
      else if (bits === 24) { let x = dv.getUint8(o) | (dv.getUint8(o + 1) << 8) | (dv.getInt8(o + 2) << 16); v = x / 8388608; }
      else if (bits === 32) v = dv.getInt32(o, true) / 2147483648;
      else return null;
      out[i] = v;
    }
  }
  return buf;
}
function decode_compressed(ctx, ab) {
  return new Promise((resolve) => {
    let done = false;
    const ok = (b) => { if (!done) { done = true; resolve(b); } };
    const fail = () => { if (!done) { done = true; resolve(null); } };
    try {
      const p = ctx.decodeAudioData(ab, ok, fail);
      if (p && p.then) p.then(ok, fail);
    } catch { fail(); }
  });
}

export class AudioStream extends Resource {
  constructor() {
    super();
    this._buffer = null;          // AudioBuffer once decoded
    this._bytes = null;           // Uint8Array of the file the browser decodes
    this._decoding = null;        // Promise<AudioBuffer|null>
    this._length = 0;             // seconds (header / manifest), before decoding
    this._skip = 0;               // s of encoder delay at the buffer start (MP3 twins)
    this._decode_failed = false;
    this._waiters = new Set();    // players with voices waiting for the buffer
  }
  get_length() { return this._length || (this._buffer ? this._buffer.duration : 0); }
  is_monophonic() { return false; }
  get_bpm() { return 0; }
  get_beat_count() { return 0; }
  has_loop() { return this._loop_info().loop; }
  can_be_sampled() { return false; }
  instantiate_playback() { return null; }
  get_parameter_list() { return []; }
  /** {loop, start, end} in seconds of the decoded buffer (end 0 = buffer end). */
  _loop_info() { return { loop: false, start: 0, end: 0 }; }
  /** resources.js: the fetched file (any format the browser decodes) + metadata. */
  _set_data(bytes, meta = {}) {
    this._bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    this._buffer = null;
    this._decoding = null;
    this._decode_failed = false;
    if (meta.length > 0) this._length = +meta.length;
    return this;
  }
  /** Decodes once (WAV PCM by hand, everything else with decodeAudioData). */
  _decode() {
    if (this._buffer) return Promise.resolve(this._buffer);
    if (this._decoding) return this._decoding;
    if (this._decode_failed) return Promise.resolve(null);
    const ctx = audio_context();
    if (!ctx || !this._bytes) return Promise.resolve(null);
    const u8 = this._bytes;
    const wav = parse_wav(u8);
    if (wav) {
      const b = decode_wav_pcm(ctx, wav, u8);
      if (b) { this._decoded(b); return Promise.resolve(b); }
    }
    const ab = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
    this._decoding = decode_compressed(ctx, ab).then((b) => {
      this._decoding = null;
      if (b) this._decoded(b); else this._decode_failed = true;
      return b;
    });
    return this._decoding;
  }
  _decoded(b) {
    this._buffer = b;
    if (!this._length) this._length = b.duration;
    this._bytes_after_decode();
    const w = [...this._waiters];
    this._waiters.clear();
    for (const p of w) p._start_pending();
  }
  _bytes_after_decode() { this._bytes = null; }
}

export class AudioStreamWAV extends AudioStream {
  static FORMAT_8_BITS = 0; static FORMAT_16_BITS = 1; static FORMAT_IMA_ADPCM = 2; static FORMAT_QOA = 3;
  static LOOP_DISABLED = 0; static LOOP_FORWARD = 1; static LOOP_PINGPONG = 2; static LOOP_BACKWARD = 3;
  constructor() {
    super();
    this.format = 1;
    this.loop_mode = 0;
    this.loop_begin = 0;
    this.loop_end = 0;
    this.mix_rate = 44100;
    this.stereo = false;
    this.tags = {};
    this._frames = 0;
  }
  /** Godot: data frames / mix_rate. */
  get_length() {
    if (this._frames > 0) return this._frames / this.mix_rate;
    return super.get_length();
  }
  get data() { return this._pcm ? Array.from(this._pcm) : []; }
  set data(v) { warn_once('wav_data', 'AudioStreamWAV.data cannot be set on the web.'); }
  /** meta: {length, mix_rate, stereo, import: {"edit/loop_mode", "edit/loop_begin", "edit/loop_end"}}. */
  _set_data(bytes, meta = {}) {
    super._set_data(bytes, meta);
    const w = parse_wav(this._bytes);
    if (w) {
      this.mix_rate = w.rate;
      this.stereo = w.channels > 1;
      this.format = w.bits === 8 ? 0 : 1;
      this._frames = w.frames;
      if (w.loop) { this.loop_mode = w.loop.mode; this.loop_begin = w.loop.begin; this.loop_end = w.loop.end; }
    } else {
      if (meta.mix_rate) this.mix_rate = +meta.mix_rate;
      if (meta.stereo !== undefined) this.stereo = !!meta.stereo;
      if (meta.length > 0) this._frames = Math.round(+meta.length * this.mix_rate);
    }
    const imp = meta.import || {};
    const lm = imp['edit/loop_mode'];
    // import loop_mode: 0 detect (from the file), 1 disabled, 2 forward, 3 ping-pong, 4 backward
    if (lm !== undefined && lm !== 0) {
      this.loop_mode = Math.max(0, (lm | 0) - 1);
      this.loop_begin = imp['edit/loop_begin'] | 0;
      const le = imp['edit/loop_end'] | 0;
      this.loop_end = le < 0 ? this._frames : le;
    }
    return this;
  }
  _loop_info() {
    if (this.loop_mode === 0) return { loop: false, start: 0, end: 0 };
    if (this.loop_mode !== 1) warn_once('pingpong', 'AudioStreamWAV: ping-pong / backward loops play forward on the web.');
    const r = this.mix_rate || 44100;
    return { loop: true, start: this.loop_begin / r, end: this.loop_end > this.loop_begin ? this.loop_end / r : 0 };
  }
  save_to_wav() { return 2; }
  static load_from_buffer(bytes, _options = {}) { const s = new AudioStreamWAV(); s._set_data(bytes); s._decode(); return s; }
  static load_from_file(path, options = {}) {
    const b = AudioStream._read_file ? AudioStream._read_file(path) : null;
    return b ? AudioStreamWAV.load_from_buffer(b, options) : null;
  }
}

class _LoopedStream extends AudioStream {
  constructor() { super(); this.loop = false; this.loop_offset = 0; this.bpm = 0; this.beat_count = 0; this.bar_beats = 4; }
  get_bpm() { return this.bpm; }
  get_beat_count() { return this.beat_count; }
  get_bar_beats() { return this.bar_beats; }
  /** meta: {length, import: {loop, loop_offset, bpm, beat_count, bar_beats}, loop_end (s, encoder padding)}. */
  _set_data(bytes, meta = {}) {
    super._set_data(bytes, meta);
    const imp = meta.import || {};
    if (imp.loop !== undefined) this.loop = !!imp.loop;
    if (imp.loop_offset !== undefined) this.loop_offset = +imp.loop_offset;
    if (imp.bpm !== undefined) this.bpm = +imp.bpm;
    if (imp.beat_count !== undefined) this.beat_count = imp.beat_count | 0;
    if (imp.bar_beats !== undefined) this.bar_beats = imp.bar_beats | 0;
    this._loop_end = meta.loop_end > 0 ? +meta.loop_end : 0;
    return this;
  }
  _loop_info() { return { loop: this.loop, start: this.loop_offset, end: this._loop_end || 0 }; }
}
export class AudioStreamOggVorbis extends _LoopedStream {
  _set_data(bytes, meta = {}) {
    super._set_data(bytes, meta);
    const o = parse_ogg(this._bytes);
    if (o && o.rate > 0 && o.frames > 0 && !(meta.length > 0)) this._length = o.frames / o.rate;
    return this;
  }
  static load_from_buffer(bytes) { const s = new AudioStreamOggVorbis(); s._set_data(bytes); s._decode(); return s; }
  static load_from_file(path) {
    const b = AudioStream._read_file ? AudioStream._read_file(path) : null;
    return b ? AudioStreamOggVorbis.load_from_buffer(b) : null;
  }
}
export class AudioStreamMP3 extends _LoopedStream {
  get data() { return []; }
  static load_from_buffer(bytes) { const s = new AudioStreamMP3(); s._set_data(bytes); s._decode(); return s; }
  static load_from_file(path) {
    const b = AudioStream._read_file ? AudioStream._read_file(path) : null;
    return b ? AudioStreamMP3.load_from_buffer(b) : null;
  }
}
AudioStream._read_file = null;   // resources.js: (path) => Uint8Array | null

// ------------------------------------------------------------------ AudioStreamPlayer
let _vid = 0;
export class AudioStreamPlayer extends Node {
  static MIX_TARGET_STEREO = 0; static MIX_TARGET_SURROUND = 1; static MIX_TARGET_CENTER = 2;
  constructor() {
    super();
    this.add_signals('finished');
    this._stream = null;
    this._volume_db = 0;
    this._pitch = 1;
    this._bus = 'Master';
    this.autoplay = false;
    this.max_polyphony = 1;
    this.mix_target = 0;
    this.playback_type = 0;
    this._paused = false;
    this._voices = [];
  }
  get stream() { return this._stream; }
  set stream(s) {
    if (s === this._stream) return;
    this._stop_all();
    this._stream = s || null;
  }
  set_stream(s) { this.stream = s; }
  get_stream() { return this._stream; }
  get volume_db() { return this._volume_db; }
  set volume_db(v) {
    this._volume_db = +v;
    const g = db_to_linear(this._volume_db);
    for (const vc of this._voices) if (vc.gain) set_gain(vc.gain.gain, g);
  }
  get volume_linear() { return db_to_linear(this._volume_db); }
  set volume_linear(v) { this.volume_db = linear_to_db(v); }
  set_volume_db(v) { this.volume_db = v; }
  get_volume_db() { return this._volume_db; }
  get pitch_scale() { return this._pitch; }
  set pitch_scale(v) {
    v = +v;
    if (!(v > 0)) { push_error('AudioStreamPlayer.pitch_scale must be greater than 0.'); return; }
    for (const vc of this._voices) this._rebase(vc);
    this._pitch = v;
    this._apply_rate();
  }
  set_pitch_scale(v) { this.pitch_scale = v; }
  get_pitch_scale() { return this._pitch; }
  get bus() { return this._bus; }
  set bus(name) {
    this._bus = String(name);
    this._relink();
  }
  set_bus(n) { this.bus = n; }
  /** The bus actually used (Master when the name does not exist). */
  get_bus() { return AudioServer.get_bus_index(this._bus) >= 0 ? this._bus : 'Master'; }
  get playing() { return this._voices.some(v => v.state !== 'paused'); }
  set playing(on) { if (on) this.play(); else this.stop(); }
  is_playing() { return this.playing; }
  get stream_paused() { return this._paused; }
  set stream_paused(p) {
    p = !!p;
    if (p === this._paused) return;
    this._paused = p;
    if (p) for (const v of this._voices) this._pause_voice(v);
    else for (const v of this._voices) if (v.state === 'paused') this._launch(v);
  }
  set_stream_paused(p) { this.stream_paused = p; }
  get_stream_paused() { return this._paused; }
  set_autoplay(b) { this.autoplay = !!b; }
  is_autoplay_enabled() { return this.autoplay; }
  set_max_polyphony(n) { this.max_polyphony = Math.max(1, n | 0); }
  get_max_polyphony() { return this.max_polyphony; }
  has_stream_playback() { return this._voices.length > 0; }
  get_stream_playback() { return null; }

  _on_enter_tree() {
    super._on_enter_tree();
    if (this.autoplay) this.play();
  }
  _on_exit_tree() {
    super._on_exit_tree();
    this._stop_all();
  }
  free() {
    this._stop_all();
    AudioServer._players.delete(this);
    super.free();
  }

  /** Starts the stream at from_position seconds (stops the oldest voice past max_polyphony). */
  play(from_position = 0.0) {
    if (!this._stream) return;
    if (!this.is_inside_tree()) {
      push_error('AudioStreamPlayer.play: playback can only happen when a node is inside the scene tree.');
      return;
    }
    this._paused = false;
    while (this._voices.length >= Math.max(1, this.max_polyphony)) this._end_voice(this._voices[0], false);
    const v = { id: ++_vid, stream: this._stream, offset: Math.max(0, +from_position || 0), rate: this._pitch,
      state: 'new', src: null, gain: null, t0: 0, wall0: now_s(), timer: null };
    this._voices.push(v);
    AudioServer._players.add(this);
    this._launch(v);
  }
  stop() { this._stop_all(); }
  seek(to_position) {
    for (const v of this._voices) {
      this._kill_nodes(v);
      v.offset = Math.max(0, +to_position || 0);
      if (v.state !== 'paused') this._launch(v);
    }
  }
  get_playback_position() {
    const v = this._voices[0];
    return v ? this._pos(v) : 0;
  }

  // ---------------------------------------------------------------- voices
  /** Loop points and length in stream time; skip = where stream time 0 sits in the buffer. */
  _loop(v) {
    const s = v.stream;
    const li = s._loop_info();
    const skip = s._skip || 0;
    const bdur = s._buffer ? s._buffer.duration - skip : 0;
    const len = s.get_length();
    const dur = len > 0 ? (bdur > 0 ? Math.min(len, bdur) : len) : bdur;
    const start = Math.min(Math.max(li.start, 0), dur);
    return { loop: li.loop, start, end: li.end > start ? Math.min(li.end, dur) : dur, dur, skip };
  }
  /** Current position in seconds of the stream. */
  _pos(v) {
    let p;
    if (v.state === 'live' && _ctx) p = v.offset + (_ctx.currentTime - v.t0) * v.rate * AudioServer._speed;
    else if (v.state === 'virtual') p = v.offset + (now_s() - v.wall0) * v.rate * AudioServer._speed;
    else p = v.offset;
    const L = this._loop(v);
    if (L.loop && L.end > L.start && p >= L.end) p = L.start + ((p - L.start) % (L.end - L.start));
    return Math.min(p, L.dur || p);
  }
  _rebase(v) {
    if (v.state !== 'live' && v.state !== 'virtual') return;
    v.offset = this._pos(v);
    v.t0 = _ctx ? _ctx.currentTime : 0;
    v.wall0 = now_s();
  }
  /** Starts (or restarts) a voice: live when the context runs and the buffer is
   *  ready; otherwise pending (loops, or a buffer still decoding) or virtual. */
  _launch(v) {
    this._kill_nodes(v);
    const s = v.stream;
    const ctx = audio_context();
    const L = this._loop(v);
    const can_play = !!ctx && audio_unlocked();
    if (can_play && s._buffer) return this._live(v, ctx, L);
    if (!s._buffer) {
      // not fetched or not decoded yet (lazy audio): the stream calls back when it is
      s._waiters.add(this);
      if (s._bytes && !s._decode_failed) s._decode();
    }
    if (L.loop) { v.state = 'pending'; return; }
    if (can_play && s._bytes && !s._decode_failed) {
      // decoding: a one-shot that cannot start within 0.3 s plays silently instead
      v.state = 'pending';
      v.timer = setTimeout(() => { if (v.state === 'pending') this._virtual(v, this._loop(v)); }, 300);
      return;
    }
    this._virtual(v, L);
  }
  _live(v, ctx, L) {
    const src = ctx.createBufferSource();
    const buf = v.stream._buffer;
    src.buffer = buf;
    if (L.loop) {
      src.loop = true;
      src.loopStart = L.skip + L.start;
      const le = L.skip + L.end;
      src.loopEnd = le < buf.duration - 1e-6 ? le : 0;
    }
    src.playbackRate.value = v.rate * AudioServer._speed;
    const gain = ctx.createGain();
    gain.gain.value = db_to_linear(this._volume_db);
    src.connect(gain);
    const dest = AudioServer._bus_input(this._bus);
    if (dest) gain.connect(dest);
    v.src = src; v.gain = gain; v.dest = dest;
    v.state = 'live';
    v.t0 = ctx.currentTime;
    v.wall0 = now_s();
    const off = Math.min(v.offset, Math.max(0, L.dur - 1e-4));
    src.onended = () => { if (v.src === src) this._end_voice(v, true); };
    try {
      if (!L.loop && L.skip > 0) src.start(0, L.skip + off, L.dur - off);
      else src.start(0, L.skip + off);
    } catch (e) { push_error(`AudioStreamPlayer: start failed (${e}).`); this._end_voice(v, true); }
  }
  /** Silent stand-in: `playing` for the remaining length, then `finished`. */
  _virtual(v, L) {
    v.state = 'virtual';
    v.wall0 = now_s();
    const left = Math.max(0, (L.dur - v.offset) / (v.rate * AudioServer._speed));
    if (v.timer) clearTimeout(v.timer);
    v.timer = setTimeout(() => { if (v.state === 'virtual') this._end_voice(v, true); }, left * 1000);
  }
  _pause_voice(v) {
    if (v.state === 'paused') return;
    v.offset = this._pos(v);
    this._kill_nodes(v);
    v.state = 'paused';
  }
  _kill_nodes(v) {
    if (v.timer) { clearTimeout(v.timer); v.timer = null; }
    const src = v.src, gain = v.gain;
    v.src = null; v.gain = null;
    if (src) {
      src.onended = null;
      try {
        // short fade (Godot fades a stopped playback over one mix chunk)
        const t = _ctx.currentTime;
        gain.gain.setTargetAtTime(0, t, 0.003);
        src.stop(t + 0.02);
      } catch { try { src.stop(); } catch { /* ignore */ } }
      setTimeout(() => { try { src.disconnect(); gain.disconnect(); } catch { /* ignore */ } }, 60);
    }
  }
  _end_voice(v, natural) {
    const i = this._voices.indexOf(v);
    if (i < 0) return;
    this._voices.splice(i, 1);
    this._kill_nodes(v);
    v.state = 'done';
    if (natural && this._voices.length === 0) {
      if (SceneTree.instance) call_deferred(this.cb('_emit_finished'));
      else this._emit_finished();
    }
  }
  _emit_finished() { this.finished.emit(); }
  _stop_all() {
    for (const v of this._voices.slice()) this._end_voice(v, false);
  }
  /** Context unlocked or buffer decoded: start waiting voices. */
  _start_pending() {
    for (const v of this._voices) if (v.state === 'pending' && !this._paused) this._launch(v);
  }
  _apply_rate() {
    for (const v of this._voices) {
      v.rate = this._pitch;
      if (v.src) v.src.playbackRate.value = v.rate * AudioServer._speed;
    }
  }
  _relink() {
    if (!_ctx) return;
    const dest = AudioServer._bus_input(this._bus);
    for (const v of this._voices) {
      if (!v.gain || v.dest === dest) continue;
      try { v.gain.disconnect(); } catch { /* ignore */ }
      if (dest) v.gain.connect(dest);
      v.dest = dest;
    }
  }
}

// ------------------------------------------------------------------ registration
for (const c of [AudioStreamPlayer, AudioStream, AudioStreamWAV, AudioStreamOggVorbis, AudioStreamMP3, AudioEffect,
  AudioEffectFilter, AudioEffectLowPassFilter, AudioEffectHighPassFilter, AudioEffectBandPassFilter,
  AudioEffectNotchFilter, AudioEffectLowShelfFilter, AudioEffectHighShelfFilter, AudioEffectBandLimitFilter,
  AudioEffectHardLimiter, AudioEffectLimiter, AudioEffectAmplify, AudioEffectCompressor]) ClassDB.register_class(c);
Engine.register_singleton('AudioServer', AudioServer);
