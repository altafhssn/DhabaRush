// Minimal browser globals so three.js (and GLTFLoader.parse) run in JavaScriptCore.
// No WebGL, no canvas: tests only touch maths, scene-graph and loader code.
globalThis.self = globalThis;
globalThis.window = globalThis;
globalThis.__warn = [];
const _p = (typeof print === 'function') ? print : () => {};
globalThis.console = {
  log: (...a) => _p(a.join(' ')), info: (...a) => _p(a.join(' ')),
  warn: (...a) => { __warn.push(a.join(' ')); }, error: (...a) => { __warn.push('ERR ' + a.map(String).join(' ')); _p('ERR ' + a.map(x => (x && x.stack) || String(x)).join(' ')); },
  assert: () => {},
};
globalThis.TextDecoder = class {
  decode(u8) {
    const a = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8.buffer || u8);
    let s = '';
    for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode.apply(null, a.subarray(i, i + 8192));
    try { return decodeURIComponent(escape(s)); } catch (e) { return s; }
  }
};
globalThis.Blob = class { constructor(parts, opt) { this.parts = parts; this.type = opt && opt.type; } };
let __blobs = 0;
globalThis.URL = class {
  constructor(u) { if (!/^[a-z]+:/.test(u)) throw new TypeError('bad url'); this.href = u; this.protocol = u.slice(0, u.indexOf(':') + 1); }
  static createObjectURL() { return 'blob:embedded/' + (__blobs++); }
  static revokeObjectURL() {}
};
globalThis.fetch = () => Promise.resolve({ ok: true, status: 200, blob: () => Promise.resolve(new Blob([])) });
globalThis.createImageBitmap = () => Promise.resolve({ width: 128, height: 192, close() {} });
globalThis.AbortController = class { constructor() { this.signal = { aborted: false }; } abort() {} };
globalThis.AbortSignal = {};
