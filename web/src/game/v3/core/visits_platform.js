// Port of scripts/v3/core/visits_platform.gd @ df58165 + friend visits step 1 (uncommitted, 29 Nov 2026) (Godot 4.7.2). Keep in step.
//
// Friend visits: what differs per platform (docs/visits/build-plan-step1.md,
// part F). Step 1 so far: share() copies the invitation to the clipboard on
// every platform. The Android share sheet and reading the link that opened
// the game are part F and wait for test builds on a phone.
//
// web (build plan part G): share() uses the browser's own share sheet
// (navigator.share) where it exists and returns "shared"; else it copies the
// invitation as the .gd does and returns "copied". If the browser refuses
// the share sheet (anything but the player closing it), the invitation is
// copied instead and `on_copied` is called, so the caller can say so.
// page_link() is the web's "link that opened the game": the dhaba code in
// the page address, ?d=<code> or #d=<code>. web/src/main.js hands it to
// Game.visit_set_pending_link() at start-up.
// Every browser object is looked up when the function runs and guarded, so
// the JavaScriptCore tests (no navigator, no location) load and call this.
import { RefCounted, DisplayServer, fmt } from '../../../gd/index.js';

const MESSAGE = 'Come and see my dhaba in Dhaba Rush! %s';
// web: the page-address key that holds a dhaba code.
const PAGE_KEY = 'd';

export class VisitsPlatform extends RefCounted {
  static MESSAGE = MESSAGE;
  static PAGE_KEY = PAGE_KEY;

  /** Hands the invitation to the player. Returns how: "shared" (web: the
   *  browser's share sheet was asked), "copied" (clipboard) or "" when there
   *  is no link. */
  static share(link, on_copied = null) {
    if (link === '') {
      return '';
    }
    const text = fmt(MESSAGE, link);
    const nav = globalThis.navigator;
    if (nav && typeof nav.share === 'function') {
      try {
        const p = nav.share({ text: text });
        if (p && typeof p.catch === 'function') {
          p.catch((e) => {
            // AbortError = the player closed the sheet: nothing to do.
            if (e && e.name === 'AbortError') {
              return;
            }
            DisplayServer.clipboard_set(text);
            if (typeof on_copied === 'function') {
              on_copied();
            }
          });
        }
        return 'shared';
      } catch (e) {
        // fall through to the clipboard
      }
    }
    DisplayServer.clipboard_set(text);
    return 'copied';
  }

  /** web: the dhaba code (or link) in the page address, "" when there is none.
   *  ?d=<code> wins over #d=<code>. Not checked here: visits.gd's _code_of
   *  does that when the link is set. */
  static page_link() {
    const loc = globalThis.location;
    if (!loc) {
      return '';
    }
    for (const part of [String(loc.search || ''), String(loc.hash || '')]) {
      for (const kv of part.replace(/^[?#]/, '').split('&')) {
        const i = kv.indexOf('=');
        if (i > 0 && kv.slice(0, i) === PAGE_KEY) {
          let v = kv.slice(i + 1);
          try { v = decodeURIComponent(v); } catch (e) { /* keep it as written */ }
          if (v !== '') {
            return v;
          }
        }
      }
    }
    return '';
  }
}

export default VisitsPlatform;
