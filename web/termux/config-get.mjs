// Prints one value from web/data/config.json (used by the deadfest command).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const file = fileURLToPath(new URL("../data/config.json", import.meta.url));
try { const v = JSON.parse(readFileSync(file, "utf8"))[process.argv[2]]; if (v !== undefined) console.log(v); } catch { /* no config yet */ }
