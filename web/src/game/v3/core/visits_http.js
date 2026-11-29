// Port of scripts/v3/core/visits_http.gd @ df58165 + friend visits step 1 (uncommitted, 29 Nov 2026) (Godot 4.7.2). Keep in step.
//
// Friend visits: the real transport of scripts/v3/core/visits.gd. JSON in
// and out, a short timeout. callback(status, data): status 0 = no answer
// (offline, timeout, refused), data {} unless the body was a JSON object.
// Never awaited: the game loop does not wait for the network.
//
// web: Godot's HTTPRequest node per call becomes one fetch() per call, with
// the same contract:
//  - TIMEOUT_S through an AbortController (and a timer that answers 0 where
//    the browser has no AbortController);
//  - max_redirects = 0 -> redirect: 'error' (a redirect is no answer);
//  - body_size_limit -> an answer longer than MAX_BODY characters is no
//    answer;
//  - at most MAX_LIVE calls at once (Godot counts its HTTPRequest children;
//    here a counter);
//  - a 200 whose body is not a JSON object (a captive portal's page) is no
//    answer; any other status with such a body keeps its status and {}.
// fetch is only looked up when request() is called, so loading this file
// needs no network API (the JavaScriptCore tests have none of their own).
// The callback is called exactly once, never inside request() for a call
// that reached fetch.
import { Node, JSON_, is_dict } from '../../../gd/index.js';

const TIMEOUT_S = 5.0;
const MAX_BODY = 4096;
const MAX_LIVE = 4;

export class VisitsHttp extends Node {
  static TIMEOUT_S = TIMEOUT_S;
  static MAX_BODY = MAX_BODY;
  static MAX_LIVE = MAX_LIVE;

  _live = 0;

  request(server, method, path, body, cb) {
    const G = globalThis;
    if (server === '' || this._live >= MAX_LIVE || typeof G.fetch !== 'function') {
      cb(0, {});
      return;
    }
    let done = false;
    let timer = null;
    const answer = (status, data) => {
      if (done) {
        return;
      }
      done = true;
      this._live -= 1;
      if (timer !== null && typeof G.clearTimeout === 'function') {
        G.clearTimeout(timer);   // (a timer left running finds `done` set and does nothing)
      }
      try {
        cb(status, data);
      } catch (e) {
        // (the game's own error, not the network's: say so, answer once)
        console.error(e);
      }
    };
    const ctl = typeof G.AbortController === 'function' ? new G.AbortController() : null;
    const opt = { method: method === 'GET' ? 'GET' : 'POST', redirect: 'error', cache: 'no-store', credentials: 'omit' };
    if (ctl !== null) {
      opt.signal = ctl.signal;
    }
    if (method !== 'GET') {
      opt.headers = { 'Content-Type': 'application/json' };
      opt.body = JSON_.stringify(body);
    }
    this._live += 1;
    timer = G.setTimeout(() => {
      timer = null;
      if (done) {
        return;
      }
      if (ctl !== null) {
        try { ctl.abort(); } catch (e) { /* no answer either way */ }
      }
      answer(0, {});
    }, VisitsHttp.TIMEOUT_S * 1000.0);   // (the static, so a test can shorten the wait)
    let p;
    try {
      p = G.fetch(server + path, opt);
    } catch (e) {
      // (as HTTPRequest.request() returning an error: answered at once)
      answer(0, {});
      return;
    }
    p.then((res) => res.text().then((text) => {
      const code = res.status | 0;
      if (text.length > MAX_BODY) {
        answer(0, {});
        return;
      }
      let parsed = null;
      try { parsed = JSON.parse(text); } catch (e) { parsed = null; }
      if (is_dict(parsed)) {
        answer(code, parsed);
      } else if (code === 200) {
        // A 200 that is not JSON (a captive portal's page): no answer.
        answer(0, {});
      } else {
        answer(code, {});
      }
    })).catch(() => {
      answer(0, {});
    });
  }
}

export default VisitsHttp;
