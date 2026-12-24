// Entry point: boot the runtime, preload the assets, start Main3.
import { EngineHost } from './gd/engine.js';
import { create_autoloads, Game } from './game/autoload.js';
import { VisitsPlatform } from './game/v3/core/visits_platform.js';
import { Main3 } from './game/v3/main3.js';
import { hook_tab_title } from './tab_title.js';
import './game/registry.js';

const $ = (id) => document.getElementById(id);

function fail(err) {
  console.error(err);
  $('error-text').textContent = String((err && err.message) || err);
  $('error').hidden = false;
  $('loading').hidden = true;
}

try {
  const host = new EngineHost({
    gl_canvas: $('gl'),
    ui_canvas: $('ui'),
    frame: $('frame'),
    on_quit: () => { $('quit').hidden = false; },
  });
  globalThis.__dhaba = host;   // debugging handle (console: __dhaba.tree, __dhaba.root)
  const res = await host.boot((f) => {
    $('bar').style.width = `${(f * 100).toFixed(1)}%`;
    $('pct').textContent = `${Math.round(f * 100)}%`;
  });
  if (res.failed.length) console.warn('[boot] files that failed to load:', res.failed);
  host.start(() => {
    const m = new Main3();
    m.name = 'Main3';
    return m;
  }, () => create_autoloads(host.root));
  hook_tab_title(Game);
  // Friend visits (docs/visits): a friend's link that opened this page carries
  // the dhaba code in the address (?d=<code> or #d=<code>). The module keeps
  // it until the UI can show the card (UiRoot._poll_visit_card); a bad or
  // missing code is nothing, and so is the whole call while the feature is off.
  const visit_link = VisitsPlatform.page_link();
  if (visit_link !== '' && Game) Game.visit_set_pending_link(visit_link);
  // Keep the splash up until the game has drawn its first frames (Godot does the same).
  requestAnimationFrame(() => requestAnimationFrame(() => { $('loading').hidden = true; }));
} catch (err) {
  fail(err);
}
