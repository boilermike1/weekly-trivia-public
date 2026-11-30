// Weekly Trivia Worker. Static pages are served from public/; this handles the public API
// (/api/trivia/*), the admin page and API behind Cloudflare Access (/admin/*, /api/admin/*),
// and the Monday cron that publishes the approved round.
import { isAdmin } from "./access.js";
import * as trivia from "./trivia.js";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

// A salted hash of the IP: enough to cap entries per network without storing the address.
async function visitorId(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${env.VISITOR_SALT}|${ip}`));
  return Buffer.from(digest).toString("hex").slice(0, 32);
}

async function verifyTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SECRET || !token) return false;
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  return (await res.json()).success === true;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    let m;

    // Public API
    if (path.startsWith("/api/trivia/")) {
      const deps = {
        visitor: await visitorId(request, env),
        verifyTurnstile: (token) => verifyTurnstile(env, token, request.headers.get("CF-Connecting-IP")),
      };
      try {
        if (path === "/api/trivia/current" && method === "GET") return await trivia.publicCurrent(env, deps, url.searchParams.get("play"));
        if (path === "/api/trivia/start" && method === "POST") return await trivia.publicStart(request, env, deps);
        if (path === "/api/trivia/submit" && method === "POST") return await trivia.publicSubmit(request, env, deps);
        if (path === "/api/trivia/standings" && method === "GET") return await trivia.publicStandings(env, url);
        if (path === "/api/trivia/archive" && method === "GET") return await trivia.publicArchive(env);
        m = path.match(/^\/api\/trivia\/archive\/(\d{4}-\d{2}-\d{2})(\/practice)?$/);
        if (m && !m[2] && method === "GET") return await trivia.publicArchiveWeek(env, m[1]);
        if (m && m[2] && method === "POST") return await trivia.publicPractice(request, env, deps, m[1]);
      } catch (e) {
        console.error("trivia failed", path, e?.stack || e);
        return json({ error: "Something went wrong on our end. Please try again in a minute." }, 500);
      }
    }

    // Admin page and API (Cloudflare Access)
    if (path === "/admin" || path.startsWith("/admin/") || path.startsWith("/api/admin/")) {
      if (!(await isAdmin(request, env))) return new Response("Forbidden", { status: 403 });
      if (path === "/api/admin/trivia/rounds" && method === "GET") return await trivia.adminList(env);
      if (path === "/api/admin/trivia/publish" && method === "POST") return await trivia.adminPublishNow(env);
      m = path.match(/^\/api\/admin\/trivia\/rounds\/([0-9a-f-]{36})(?:\/(play|regrade|override|swap|status|questions\/(\d{1,2})))?$/);
      if (m) {
        const [, id, action, n] = m;
        try {
          if (!action && method === "GET") return await trivia.adminRound(env, id);
          if (method === "POST") {
            if (action === "play") return await trivia.adminSubmitPlay(request, env, id);
            if (action === "regrade") return await trivia.adminRegrade(env, id);
            if (action === "override") return await trivia.adminOverride(request, env, id);
            if (action === "swap") return await trivia.adminSwap(request, env, id);
            if (action === "status") return await trivia.adminSetStatus(request, env, id);
            if (n) return await trivia.adminEditQuestion(request, env, id, Number(n));
          }
        } catch (e) {
          console.error("trivia admin failed", path, e?.stack || e);
          return json({ error: "Something went wrong. Check the Worker logs." }, 500);
        }
      }
      if (!path.startsWith("/api/")) {
        const res = await env.ASSETS.fetch(request);
        const out = new Response(res.body, res);
        out.headers.set("Cache-Control", "private, no-store");
        out.headers.set("X-Robots-Tag", "noindex");
        return out;
      }
    }

    if (path.startsWith("/api/")) return json({ error: "Not found" }, 404);
    return env.ASSETS.fetch(request);
  },

  // Monday just after midnight in TIMEZONE: publish the approved round (see wrangler.jsonc triggers).
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(trivia.publishDue(env).catch((e) => console.error("trivia publish failed", e?.stack || e)));
  },
};
