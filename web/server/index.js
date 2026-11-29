#!/usr/bin/env node
/*
 * Starts the Dead-Fest web server: it serves the site to every survivor's browser. The game's data
 * and accounts are the Android app's own Firebase project, so there's no database here.
 *
 *   node server/index.js              (port 8787)
 *
 * Settings: web/data/config.json (written by the Termux installer), or DF_PORT / DF_HOST.
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { networkInterfaces } from "node:os";
import { createApp } from "./app.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

const DEFAULTS = {
  port: 8787,
  host: "0.0.0.0",
  // The game database lookup key the Android app ships with (desktop/js/config.js).
  theGamesDbKey: "c07a0f90c7365d5401fbcc6b0aba5edd9168a1c964874432d7e76565215b818",
};

export function loadConfig() {
  const file = join(process.env.DF_DATA || join(ROOT, "data"), "config.json");
  const cfg = { ...DEFAULTS, ...(existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}) };
  if (process.env.DF_PORT) cfg.port = Number(process.env.DF_PORT);
  if (process.env.DF_HOST) cfg.host = process.env.DF_HOST;
  return cfg;
}

export function start(cfg = loadConfig()) {
  const { server } = createApp({ config: cfg });
  server.listen(cfg.port, cfg.host, () => {
    console.log(`Dead-Fest is running on port ${cfg.port}.`);
    for (const list of Object.values(networkInterfaces())) {
      for (const a of list || []) if (a.family === "IPv4" && !a.internal) console.log(`  open  http://${a.address}:${cfg.port}`);
    }
  });
  const stop = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  return { server };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) start();
