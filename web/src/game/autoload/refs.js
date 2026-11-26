// Port of scripts/autoload/refs.gd @ 4d42830 (Godot 4.7.2). Keep in step.
//
// Cross-module references for v0.3, set by scripts/v3/main3.gd before gameplay
// starts. Modules must tolerate nulls during setup (use signals / call_deferred).
// Also keeps `clock`: game seconds since boot (scaled by Engine.time_scale,
// frame-stepped under --fixed-fps), for guards and stats that must follow game
// time rather than wall-clock time.
import { Node } from '../../gd/index.js';

export class RefsAutoload extends Node {
  world = null;
  camera = null;        // CameraRig
  world_input = null;   // WorldInput
  sim = null;           // Sim
  ui = null;            // UiRoot
  hud = null;           // Hud
  dialogue = null;      // DialogueBox
  director = null;      // Director

  clock = 0.0;

  _ready() {
    this.process_mode = Node.PROCESS_MODE_ALWAYS;
    this.process_priority = -1000;
  }

  _process(delta) {
    this.clock += delta;
  }
}

export default RefsAutoload;
