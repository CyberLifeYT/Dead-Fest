// Builds the static site for Netlify into dist/: the site (public/) plus the shared game rules
// (shared/, served at /shared/ as the phone server does). No bundling: the site is plain ES modules.
import { rmSync, cpSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const dist = root + "dist";
rmSync(dist, { recursive: true, force: true });
cpSync(root + "public", dist, { recursive: true });
cpSync(root + "shared", dist + "/shared", { recursive: true });
for (const f of ["index.html", "sw.js", "js/main.js", "shared/economy.js", "vendor/firebase-app-compat.js"]) {
  if (!existsSync(`${dist}/${f}`)) { console.error(`Build is missing ${f}`); process.exit(1); }
}
console.log("Built dist/ for Netlify.");
