// The runtime barrel: game code imports everything engine-side from here.
//   import { Node3D, Vector3, Color, fmt, dget } from '../../gd/index.js';
//
// Names defined by two modules with different values are resolved explicitly
// below (an explicit export wins over `export *`):
//   - HORIZONTAL_/VERTICAL_ALIGNMENT_*: one set, from text.js.
//   - NOTIFICATION_TRANSFORM_CHANGED / LOCAL_TRANSFORM_CHANGED / VISIBILITY_CHANGED
//     differ between CanvasItem (2000 / 35 / 31) and Node3D (2000 / 44 / 43), as in
//     Godot, so they are NOT exported bare: use CanvasItem.NOTIFICATION_... or
//     Node3D.NOTIFICATION_... (an import of the bare name fails at load time).
export * from './math.js';
export * from './color.js';
export * from './object.js';
export * from './tween.js';
export * from './node.js';
export * from './builtins.js';
export * from './texture.js';
export * from './viewport.js';
export * from './text.js';
export * from './canvas.js';
export * from './input.js';
export * from './transform.js';
export * from './node3d.js';
export * from './render3d.js';
export * from './mesh.js';
export * from './material.js';
export * from './label3d.js';
export * from './picking.js';
export * from './curve3d.js';
export * from './texture_types.js';
export * from './subviewport.js';
export * from './gltf_models.js';
export * from './platform.js';
export * from './resources.js';
export * from './audio.js';

export {
  HORIZONTAL_ALIGNMENT_LEFT, HORIZONTAL_ALIGNMENT_CENTER, HORIZONTAL_ALIGNMENT_RIGHT, HORIZONTAL_ALIGNMENT_FILL,
  VERTICAL_ALIGNMENT_TOP, VERTICAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_BOTTOM, VERTICAL_ALIGNMENT_FILL,
} from './text.js';
// GDScript's JSON class (JS has its own global JSON).
export { JSON_ as GDJSON } from './builtins.js';
