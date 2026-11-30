// Admin gate: verifies the Cloudflare Access token on every admin request.
// In local dev it can be bypassed with ADMIN_LOCAL_BYPASS=1 in .dev.vars (see below).

let certs = { keys: null, fetched: 0 };

function b64urlToBytes(s) {
  return Uint8Array.from(Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64"));
}

async function getKeys(team) {
  if (certs.keys && Date.now() - certs.fetched < 3600_000) return certs.keys;
  const res = await fetch(`https://${team}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Access certs HTTP ${res.status}`);
  certs = { keys: (await res.json()).keys, fetched: Date.now() };
  return certs.keys;
}

export async function isAdmin(request, env) {
  const team = env.ACCESS_TEAM_DOMAIN;
  const aud = env.ACCESS_AUD;
  // Local dev only: ADMIN_LOCAL_BYPASS lives in .dev.vars (never uploaded), and it is
  // ignored whenever Access is configured, which it always is in production.
  if (env.ADMIN_LOCAL_BYPASS === "1" && !team && !aud) return true;
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!team || !aud || !token) return false;

  try {
    const [h, p, s] = token.split(".");
    const header = JSON.parse(Buffer.from(b64urlToBytes(h)).toString());
    const payload = JSON.parse(Buffer.from(b64urlToBytes(p)).toString());
    const jwk = (await getKeys(team)).find((k) => k.kid === header.kid);
    if (!jwk || header.alg !== "RS256") return false;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(s), new TextEncoder().encode(`${h}.${p}`));
    if (!valid) return false;
    const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    const now = Date.now() / 1000;
    return auds.includes(aud) && payload.exp > now && payload.iss === `https://${team}`;
  } catch {
    return false;
  }
}
