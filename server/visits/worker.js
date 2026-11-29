// Friend visits server (Cloudflare Worker + D1). docs/visits/design.md.
//
// NOT YET DEPLOYED OR RUN: written 29 Nov 2026 before the studio had a
// hosting account. Before going live it must pass
//     python3 tools/visits/api_check.py https://<the live address>
// which is the same check tools/visits/local_server.py passes.
//
// Four calls (JSON in, JSON out):
//   POST /v1/dhaba        {code, secret, summary}  -> {ok}
//   GET  /v1/dhaba/<code>                          -> {summary}
//   POST /v1/visit        {code, visitor, taps?}   -> {counted}
//   POST /v1/visits       {code, secret}           -> {total, taps}
// (taps = helping taps made in that visit, 0 to 5; a missing one counts as 0.)
// Anything else under /d/ is the link page (link_page.html).
//
// Stored: per dhaba code, a hash of its secret, the summary (numbers and
// built-in ids only), a visit total and the last day it was opened; per
// visit, dhaba code + visitor code + day, deleted after two days. No names,
// accounts, device ids or addresses are stored. The address is used only by
// the rate limiter binding (RATE), which keeps its own short-lived counters.

const MAX_BODY = 2048;
const MAX_SUMMARY = 1536;
const CODE_RE = /^[a-z2-7]{16}$/;
const SECRET_RE = /^[0-9a-f]{32}$/;
const KEEP_DHABA_DAYS = 90;
const MAX_TAPS = 5;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS },
  });
}

function today() {
  return Math.floor(Date.now() / 86400000);
}

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function readBody(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  try {
    const obj = JSON.parse(text || "{}");
    return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : null;
  } catch (_e) {
    return null;
  }
}

async function getDhaba(db, code) {
  const row = await db.prepare("SELECT secret_hash, summary, total, taps, seen_day FROM dhabas WHERE code = ?1")
    .bind(code).first();
  if (!row) return null;
  if (row.seen_day < today() - KEEP_DHABA_DAYS) return null;
  return row;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (url.pathname.startsWith("/v1/")) {
      if (env.RATE) {
        const addr = request.headers.get("CF-Connecting-IP") || "unknown";
        const { success } = await env.RATE.limit({ key: addr });
        if (!success) return json(429, { error: "slow down" });
      }
      const db = env.DB;

      if (request.method === "GET") {
        const m = url.pathname.match(/^\/v1\/dhaba\/([a-z2-7]{16})$/);
        if (!m) return json(404, { error: "not found" });
        const d = await getDhaba(db, m[1]);
        if (!d) return json(404, { error: "closed" });
        return json(200, { summary: JSON.parse(d.summary) });
      }
      if (request.method !== "POST") return json(404, { error: "not found" });

      const b = await readBody(request);
      if (!b) return json(400, { error: "bad body" });
      const code = b.code;
      if (typeof code !== "string" || !CODE_RE.test(code)) return json(400, { error: "bad code" });

      if (url.pathname === "/v1/dhaba") {
        const { secret, summary } = b;
        if (typeof secret !== "string" || !SECRET_RE.test(secret)) return json(400, { error: "bad secret" });
        const text = summary && typeof summary === "object" && !Array.isArray(summary) ? JSON.stringify(summary) : "";
        if (!text || !Number.isInteger(summary.v) || text.length > MAX_SUMMARY) {
          return json(400, { error: "bad summary" });
        }
        const hash = await sha256(secret);
        const d = await getDhaba(db, code);
        if (d && d.secret_hash !== hash) return json(403, { error: "not yours" });
        // A row past its 90 days is replaced whole (new owner, total back to 0).
        await db.prepare(
          "INSERT INTO dhabas (code, secret_hash, summary, total, taps, seen_day) VALUES (?1, ?2, ?3, 0, 0, ?4) " +
          "ON CONFLICT(code) DO UPDATE SET summary = ?3, seen_day = ?4, " +
          "total = CASE WHEN dhabas.secret_hash = ?2 THEN dhabas.total ELSE 0 END, " +
          "taps = CASE WHEN dhabas.secret_hash = ?2 THEN dhabas.taps ELSE 0 END, secret_hash = ?2",
        ).bind(code, hash, text, today()).run();
        return json(200, { ok: true });
      }

      if (url.pathname === "/v1/visit") {
        const visitor = b.visitor;
        if (typeof visitor !== "string" || !CODE_RE.test(visitor)) return json(400, { error: "bad visitor" });
        const rawTaps = b.taps === undefined ? 0 : b.taps;
        if (typeof rawTaps !== "number" || !Number.isFinite(rawTaps)) return json(400, { error: "bad taps" });
        const taps = Math.max(0, Math.min(MAX_TAPS, Math.trunc(rawTaps)));
        const d = await getDhaba(db, code);
        if (!d) return json(404, { error: "closed" });
        // The primary key (code, visitor, day) makes the second visit of a
        // day a no-op; the total moves only when a row was really added.
        const ins = await db.prepare("INSERT OR IGNORE INTO visits (code, visitor, day) VALUES (?1, ?2, ?3)")
          .bind(code, visitor, today()).run();
        const counted = ins.meta.changes > 0;
        if (counted) {
          await db.prepare("UPDATE dhabas SET total = total + 1, taps = taps + ?2 WHERE code = ?1").bind(code, taps).run();
        }
        return json(200, { counted });
      }

      if (url.pathname === "/v1/visits") {
        const d = await getDhaba(db, code);
        if (!d) return json(404, { error: "closed" });
        if (typeof b.secret !== "string" || d.secret_hash !== (await sha256(b.secret))) {
          return json(403, { error: "not yours" });
        }
        await db.prepare("UPDATE dhabas SET seen_day = ?2 WHERE code = ?1").bind(code, today()).run();
        return json(200, { total: d.total, taps: d.taps });
      }
      return json(404, { error: "not found" });
    }

    // Everything else is a static file (link page, the two app-link files).
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response("Not found", { status: 404 });
  },

  // Daily clean-up (wrangler.toml [triggers] crons).
  async scheduled(_event, env) {
    const day = today();
    await env.DB.prepare("DELETE FROM visits WHERE day < ?1").bind(day - 1).run();
    await env.DB.prepare("DELETE FROM dhabas WHERE seen_day < ?1").bind(day - KEEP_DHABA_DAYS).run();
  },
};
