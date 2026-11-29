// The Netlify version: the API function and the edge gate (with an in-memory Netlify Blobs store),
// and the build (every page and module the site loads is in dist/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { handleApi } from "../server/netlify-api.js";
import { makeEdgeHandler } from "../server/netlify-edge.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

function memoryStore() {
  const m = new Map();
  return {
    m,
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async setJSON(k, v) { m.set(k, structuredClone(v)); },
    async delete(k) { m.delete(k); },
    async list({ prefix = "" } = {}) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
  };
}
const token = (uid) => `x.${Buffer.from(JSON.stringify({ user_id: uid, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.sig`;
const fakeFirestore = async (url, { headers } = {}) => {
  if (!url.includes("/users/")) return { ok: false };
  const uid = url.split("/users/")[1];
  const ok = headers.Authorization === `Bearer ${token(uid)}` && (uid === "boss" || uid === "sam");
  return { ok, json: async () => ({ fields: { admin: { booleanValue: uid === "boss" }, displayName: { stringValue: uid === "boss" ? "Boss" : "Sam" } } }) };
};
const call = (store, path, { as, ip = "203.0.113.5", device, body, method } = {}) => handleApi(new Request(`https://deadfest.netlify.app${path}`, {
  method: method || (body ? "POST" : "GET"),
  headers: { ...(as ? { Authorization: `Bearer ${token(as)}` } : {}), ...(device ? { Cookie: `df_dev=${device}` } : {}), "User-Agent": "Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile Safari/537.36" },
  body: body ? JSON.stringify(body) : undefined,
}), { ip, store, fetchImpl: fakeFirestore });

test("Netlify API: health, sign-in check, seen log, admin-only guard list", async () => {
  const store = memoryStore();
  assert.equal((await call(store, "/healthz")).status, 200);
  assert.equal((await call(store, "/api/seen", { body: {} })).status, 401);
  assert.equal((await call(store, "/api/seen", { as: "sam", device: "sam-phone-device-0001", body: { route: "shop", tz: "Europe/London" } })).status, 200);
  const v = store.m.get("seen/sam").visits[0];
  assert.equal(v.ip, "203.0.113.5");
  assert.equal(v.kind.type, "Phone");
  assert.equal(v.route, "shop");
  assert.equal((await call(store, "/api/admin/guard", { as: "sam" })).status, 403);
  const snap = await (await call(store, "/api/admin/guard", { as: "boss", ip: "198.51.100.1", device: "boss-pc-device-00001" })).json();
  assert.equal(snap.seen.sam.route, "shop");
  assert.deepEqual(snap.you, { ip: "198.51.100.1", device: "boss-pc-device-00001" });
  assert.equal((await call(store, "/api/nothing")).status, 404);
});

test("Netlify API: bans are stored, enforced on the API, and an admin can't ban themselves", async () => {
  const store = memoryStore();
  const boss = { as: "boss", ip: "198.51.100.1", device: "boss-pc-device-00001" };
  assert.equal((await call(store, "/api/admin/guard/ban", { ...boss, body: { kind: "ip", value: "203.0.113.5", note: "spam" } })).status, 200);
  assert.equal(store.m.get("bans").ips["203.0.113.5"].by, "Boss");
  assert.equal((await call(store, "/api/seen", { as: "sam", ip: "203.0.113.5", body: {} })).status, 403);
  assert.equal((await call(store, "/healthz", { ip: "203.0.113.5" })).status, 200);
  assert.equal((await call(store, "/api/admin/guard/ban", { ...boss, body: { kind: "ip", value: "198.51.100.1" } })).status, 400);
  assert.equal((await call(store, "/api/admin/guard/ban", { ...boss, body: { kind: "device", value: "boss-pc-device-00001" } })).status, 400);
  assert.equal((await call(store, "/api/admin/guard/ban", { ...boss, body: { kind: "ip", value: "bad value!" } })).status, 400);
  await call(store, "/api/admin/guard/unban", { ...boss, body: { kind: "ip", value: "203.0.113.5" } });
  assert.equal((await call(store, "/api/seen", { as: "sam", ip: "203.0.113.5", body: {} })).status, 200);
});

test("Netlify edge: new browsers get a device cookie, banned ones get the blocked page", async () => {
  let bans = { ips: { "203.0.113.9": { by: "Boss" } }, devices: { "blocked-device-00001": { by: "Boss" } } };
  let t = 0;
  const edge = makeEdgeHandler({ loadBans: async () => bans, ttl: 30000, now: () => t });
  const ctx = (ip) => ({ ip, next: async () => new Response("<html>site</html>", { headers: { "Content-Type": "text/html" } }) });
  const req = (cookie) => new Request("https://deadfest.netlify.app/", { headers: cookie ? { Cookie: cookie } : {} });

  const fresh = await edge(req(), ctx("198.51.100.4"));
  assert.equal(fresh.status, 200);
  assert.match(fresh.headers.get("set-cookie"), /^df_dev=[A-Za-z0-9_-]{16,}; Path=\/; .*HttpOnly; Secure/);
  const known = await edge(req("df_dev=ok-device-0000000001"), ctx("198.51.100.4"));
  assert.equal(known.headers.get("set-cookie"), null);
  assert.equal((await edge(req(), ctx("203.0.113.9"))).status, 403);
  assert.equal((await edge(req("df_dev=blocked-device-00001"), ctx("198.51.100.4"))).status, 403);
  // The list is cached for 30 s, then re-read; if storage fails the last list is kept.
  bans = { ips: {}, devices: {} };
  assert.equal((await edge(req(), ctx("203.0.113.9"))).status, 403);
  t = 31000;
  assert.equal((await edge(req(), ctx("203.0.113.9"))).status, 200);
  const broken = makeEdgeHandler({ loadBans: async () => { throw new Error("down"); } });
  assert.equal((await broken(req(), ctx("203.0.113.9"))).status, 200);
});

test("the Netlify build has every page, script and module the site loads", () => {
  execFileSync(process.execPath, [join(ROOT, "tools/build-netlify.mjs")], { stdio: "ignore" });
  const dist = join(ROOT, "dist");
  const files = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else files.push(p); } };
  walk(dist);
  const missing = [];
  for (const f of files.filter((p) => /\.(js|html)$/.test(p) && !p.includes(`${join("dist", "vendor")}`))) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/(?:import\s[^"']*?from\s*|import\(\s*|src=|href=)["'](\.{1,2}\/[^"']+|\/[^"'/][^"']*)["']/g)) {
      const ref = m[1].split(/[?#]/)[0];
      if (!/\.(js|css|svg|png|webmanifest)$/.test(ref)) continue;
      const target = ref.startsWith("/") ? join(dist, ref) : resolve(dirname(f), ref);
      if (!existsSync(target)) missing.push(`${f.slice(dist.length)} -> ${m[1]}`);
    }
  }
  for (const f of ["/css/admin.css", "/sw.js", "/manifest.webmanifest"]) if (!existsSync(join(dist, f))) missing.push(f);
  assert.deepEqual(missing, []);
});
