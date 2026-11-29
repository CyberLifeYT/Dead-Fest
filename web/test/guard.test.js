// The phone server's IP and device bans, and the "seen from" log.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app.js";
import { createGuard } from "../server/guard.js";

const token = (uid) => `x.${Buffer.from(JSON.stringify({ user_id: uid, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.sig`;
// Stands in for Firestore: only these tokens are valid, and only "boss" is an admin.
const fakeFirestore = async (url, { headers }) => {
  const uid = url.split("/users/")[1];
  const ok = headers.Authorization === `Bearer ${token(uid)}` && (uid === "boss" || uid === "sam");
  return { ok, json: async () => ({ fields: { admin: { booleanValue: uid === "boss" }, displayName: { stringValue: uid === "boss" ? "Boss" : "Sam" }, email: { stringValue: `${uid}@x.test` } } }) };
};

async function withServer(fn) {
  const dir = mkdtempSync(join(tmpdir(), "df-guard-"));
  const guard = createGuard({ dataDir: dir, fetchImpl: fakeFirestore });
  const { server } = createApp({ config: {}, dataDir: dir, guard });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path, { as, ip, cookie, body } = {}) => fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: { ...(as ? { Authorization: `Bearer ${token(as)}` } : {}), ...(ip ? { "CF-Connecting-IP": ip } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  try { await fn({ call, dir, guard }); } finally { guard.flush(); server.closeAllConnections(); await new Promise((r) => server.close(r)); rmSync(dir, { recursive: true, force: true }); }
}

test("new browsers get a device cookie; sign-ins are logged by address and device", async () => withServer(async ({ call, dir, guard }) => {
  const first = await call("/", { ip: "203.0.113.5" });
  const cookie = first.headers.get("set-cookie").split(";")[0];
  assert.match(cookie, /^df_dev=[A-Za-z0-9_-]{16,}$/);
  assert.equal((await call("/api/seen", { body: {} })).status, 401);
  assert.equal((await call("/api/seen", { as: "sam", ip: "203.0.113.5", cookie, body: {} })).status, 200);
  const snap = await (await call("/api/admin/guard", { as: "boss", ip: "198.51.100.1" })).json();
  assert.equal(snap.seen.sam.visits[0].ip, "203.0.113.5");
  assert.equal(`df_dev=${snap.seen.sam.visits[0].device}`, cookie);
  assert.equal((await call("/api/admin/guard", { as: "sam" })).status, 403);
  guard.flush();
  assert.equal(JSON.parse(readFileSync(join(dir, "guard.json"), "utf8")).seen.sam.name, "Sam");
}));

test("a blocked IP or device can't load the site; admins can't block themselves or the phone", async () => withServer(async ({ call }) => {
  const cookie = (await call("/", { ip: "203.0.113.9" })).headers.get("set-cookie").split(";")[0];
  const boss = { as: "boss", ip: "198.51.100.1" };
  assert.equal((await call("/api/admin/guard/ban", { ...boss, body: { kind: "ip", value: "203.0.113.5", note: "spam" } })).status, 200);
  assert.equal((await call("/", { ip: "203.0.113.5" })).status, 403);
  assert.equal((await call("/healthz", { ip: "203.0.113.5" })).status, 200);
  assert.equal((await call("/", { ip: "203.0.113.6" })).status, 200);
  await call("/api/admin/guard/ban", { ...boss, body: { kind: "device", value: cookie.split("=")[1] } });
  assert.equal((await call("/", { ip: "203.0.113.77", cookie })).status, 403);
  assert.equal((await call("/api/admin/guard/ban", { ...boss, body: { kind: "ip", value: "198.51.100.1" } })).status, 400);
  assert.equal((await call("/api/admin/guard/ban", { ...boss, body: { kind: "ip", value: "127.0.0.1" } })).status, 400);
  assert.equal((await call("/api/admin/guard/ban", { as: "sam", body: { kind: "ip", value: "1.2.3.4" } })).status, 403);
  await call("/api/admin/guard/unban", { ...boss, body: { kind: "ip", value: "203.0.113.5" } });
  assert.equal((await call("/", { ip: "203.0.113.5" })).status, 200);
}));

test("devices are described from the browser's user agent, and browser-sent details are checked", async () => {
  const { describeAgent, cleanInfo } = await import("../server/guard.js");
  assert.deepEqual(describeAgent("Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36"), { type: "Phone", os: "Android 14", browser: "Chrome 130" });
  assert.deepEqual(describeAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"), { type: "Phone", os: "iOS 17.5", browser: "Safari 17" });
  assert.deepEqual(describeAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0"), { type: "PC", os: "Windows 10/11", browser: "Edge 131" });
  assert.deepEqual(describeAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64; Xbox; Xbox Series X) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/48.0.2564.82 Safari/537.36 Edge/20.02"), { type: "Console", os: "Xbox", browser: "Edge 20" });
  assert.equal(describeAgent("Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36").type, "Tablet");
  assert.deepEqual(cleanInfo({ route: "admin/players", screen: "390x844@3", tz: "Europe/London", lang: "en-GB", net: "4g", mem: 8, cores: 8, installed: true, touch: true, extra: "x" }),
    { route: "admin/players", screen: "390x844@3", tz: "Europe/London", lang: "en-GB", net: "4g", mem: 8, cores: 8, installed: true, touch: true });
  assert.deepEqual(cleanInfo({ route: "<script>", screen: "big", tz: "a b<c>", mem: -1, cores: 1e9, installed: "yes" }), {});
});

test("a visit records the device and page it came from", async () => withServer(async ({ call }) => {
  await call("/api/seen", { as: "sam", ip: "203.0.113.8", body: { route: "shop", screen: "390x844@3", tz: "Europe/London" } });
  const snap = await (await call("/api/admin/guard", { as: "boss", ip: "198.51.100.1" })).json();
  const v = snap.seen.sam.visits[0];
  assert.equal(snap.seen.sam.route, "shop");
  assert.equal(v.screen, "390x844@3");
  assert.equal(v.kind.type, "PC");
  assert.equal(v.hits, 1);
}));
