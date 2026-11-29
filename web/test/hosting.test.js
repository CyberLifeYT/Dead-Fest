// Phone hosting: the server, Performance Mode's guarantees,
// and the page weight a cheap phone on a weak signal has to download.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (p) => readFileSync(join(ROOT, p), "utf8");

test("Performance Mode switches off every animation, transition, blur and the ambient light", () => {
  const css = read("public/css/app.css");
  assert.match(css, /html\.perf #ambient \{ display: none; \}/);
  assert.match(css, /html\.perf \*, html\.perf \*::before, html\.perf \*::after \{ animation: none !important; transition: none !important; backdrop-filter: none !important; \}/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  const core = read("public/js/core.js");
  // No live listeners in Performance Mode: it reads every 30 s (60 s with data saver).
  assert.match(core, /if \(settings\.poll === "live" && perfOn\(\)\) return 30;/);
  assert.match(core, /if \(settings\.poll === "live" && liteOn\(\)\) return 60;/);
  // Countdowns tick once a minute instead of every second.
  assert.match(read("public/js/screens/player.js"), /setInterval\(tick, perfOn\(\) \? 60000 : 1000\)/);
  // It turns itself on for low-memory or low-core phones, before the first paint.
  const boot = read("public/js/boot.js");
  assert.match(boot, /deviceMemory <= 2/);
  assert.match(boot, /saveData/);
});

test("the site is light enough for a cheap phone on a weak signal", () => {
  const sum = (dir, ext) => readdirSync(join(ROOT, dir)).filter((f) => ext.some((e) => f.endsWith(e))).reduce((a, f) => a + statSync(join(ROOT, dir, f)).size, 0);
  const firstLoad = sum("public/js", [".js"]) - statSync(join(ROOT, "public/js/admin.js")).size + sum("public/js/screens", [".js"]) + sum("public/css", [".css"]) - statSync(join(ROOT, "public/css/admin.css")).size
    + sum("shared", [".js"]) + statSync(join(ROOT, "public/index.html")).size;
  // The site's own code (before fonts and the Firebase SDK, which browsers cache), uncompressed.
  assert.ok(firstLoad < 290_000, `first load is ${firstLoad} bytes`);
});

test("the Termux scripts use Unix line endings", () => {
  for (const f of ["termux/install.sh", "termux/deadfest.sh", "termux/boot-start-deadfest"]) assert.ok(!read(f).includes("\r"), f);
});

test("the server serves the site and keeps the API surface to the game lookup", async () => {
  const { createApp } = await import("../server/app.js");
  const { server } = createApp({ config: {} });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-security-policy"), /script-src 'self'/);
  assert.match(await page.text(), /firebase-firestore-compat\.js/);
  assert.equal((await fetch(`${base}/shared/economy.js`)).status, 200);
  assert.equal((await fetch(`${base}/vendor/firebase-app-compat.js`)).status, 200);
  assert.equal((await fetch(`${base}/server/app.js`)).status, 404, "the server's own files are never served");
  assert.equal((await fetch(`${base}/api/death`, { method: "POST" })).status, 404);
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});
