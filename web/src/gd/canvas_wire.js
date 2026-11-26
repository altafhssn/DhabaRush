// Browser-only wiring between the 2D layer and the three.js-based layers
// (kept out of canvas.js so the JavaScriptCore tests never load three):
//   * SubViewport.render_2d  -> render_subviewport_2d (ui_icon / ui_pattern bakes)
//   * canvas_item shaders    -> material.js's draw_canvas_shader (pill shine, premul blit)
//   * Label3D.default_font   -> the theme font, whenever set_default_font runs
// canvas_render.js imports this module dynamically on load in a browser, so
// nothing has to import it by hand (importing it twice is harmless).
import { SubViewport } from './subviewport.js';
import { Label3D } from './label3d.js';
import { draw_canvas_shader } from './material.js';
import { render_subviewport_2d, canvas_hooks } from './canvas_render.js';
import { DefaultTheme, default_font_listeners } from './canvas_style.js';

if (!SubViewport.render_2d) SubViewport.render_2d = render_subviewport_2d;
canvas_hooks.draw_shader = draw_canvas_shader;
const set_l3d = (f) => { if (f) Label3D.default_font = f; };
default_font_listeners.add(set_l3d);
set_l3d(DefaultTheme.font);

export const canvas_wired = true;
