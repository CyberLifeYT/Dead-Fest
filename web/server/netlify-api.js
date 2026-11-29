/*
 * The site's small API when it's hosted on Netlify (netlify/functions/api.mjs wires it up): the
 * game lookup, the "seen" log and the admin's IP/device bans. It's the phone server's API
 * (server/app.js) with Netlify Blobs for storage instead of data/guard.json:
 *
 *   bans          { ips: {...}, devices: {...} }
 *   seen/<uid>    one survivor's last 12 address+browser pairs
 *
 * `store` is a Netlify Blobs store (get / setJSON / delete / list); tests pass an in-memory one.
 */
import { SEEN_USERS, deviceFromCookie, blockedReason, verifyIdToken, bearer, recordVisit, applyBan, removeBan, emptyBans, searchGames, DEFAULT_GAMESDB_KEY } from "./guard-core.js";

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

async function readJson(req) {
  const text = await req.text();
  if (text.length > 8192) throw Object.assign(new Error("Too big."), { status: 413 });
  try { return JSON.parse(text || "{}"); } catch { throw Object.assign(new Error("Bad request."), { status: 400 }); }
}

export async function handleApi(req, { ip, store, fetchImpl = fetch, gamesKey = DEFAULT_GAMESDB_KEY, firestoreBase } = {}) {
  const url = new URL(req.url);
  const path = url.pathname;
  try {
    if (path === "/healthz") return json(200, { ok: true });
    const device = deviceFromCookie(req.headers.get("cookie"));
    const bans = (await store.get("bans", { type: "json" })) || emptyBans();
    if (blockedReason(bans, ip, device)) return json(403, { ok: false, error: "Blocked by an admin." });
    const you = { ip, device };
    const who = () => verifyIdToken(bearer(req.headers.get("authorization")), { fetchImpl, ...(firestoreBase ? { firestoreBase } : {}) });

    if (path === "/api/games/search" && req.method === "GET") return json(200, await searchGames(url.searchParams.get("q") || "", gamesKey, fetchImpl));

    if (path === "/api/seen" && req.method === "POST") {
      const user = await who();
      if (!user) return json(401, { ok: false, error: "Sign in first." });
      const info = await readJson(req).catch(() => ({}));
      const key = `seen/${user.uid}`;
      const entry = recordVisit(await store.get(key, { type: "json" }), user, { ip, device, ua: req.headers.get("user-agent") }, info);
      await store.setJSON(key, entry);
      return json(200, { ok: true });
    }

    if (path.startsWith("/api/admin/guard")) {
      const user = await who();
      if (!user || !user.admin) return json(403, { ok: false, error: "Admins only." });
      if (req.method === "POST" && (path === "/api/admin/guard/ban" || path === "/api/admin/guard/unban")) {
        const b = await readJson(req);
        if (path.endsWith("/ban")) applyBan(bans, b.kind, b.value, b.note, user, you); else removeBan(bans, b.kind, b.value);
        await store.setJSON("bans", bans);
      } else if (!(req.method === "GET" && path === "/api/admin/guard")) return json(404, { ok: false, error: "Not found" });
      return json(200, { ...bans, seen: await allSeen(store), you });
    }
    return json(404, { ok: false, error: "Not found" });
  } catch (e) {
    if (e && e.status) return json(e.status, { ok: false, error: e.message });
    console.error("[deadfest]", req.method, path, e);
    return json(500, { ok: false, error: "Something went wrong on the server." });
  }
}

/** Everyone in the "seen" log (the most recently active SEEN_USERS; older entries are dropped). */
async function allSeen(store) {
  const { blobs } = await store.list({ prefix: "seen/" });
  const entries = await Promise.all(blobs.map(async (b) => [b.key.slice(5), await store.get(b.key, { type: "json" })]));
  const live = entries.filter(([, e]) => e && Array.isArray(e.visits)).sort((a, b) => (b[1].last || 0) - (a[1].last || 0));
  for (const [uid] of live.slice(SEEN_USERS)) await store.delete(`seen/${uid}`).catch(() => {});
  return Object.fromEntries(live.slice(0, SEEN_USERS));
}
