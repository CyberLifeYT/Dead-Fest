#!/usr/bin/env node
/*
 * Step 1 of the move: copies everything out of the live Firestore into web/data/export/.
 *
 *   node tools/export-firestore.mjs --email you@example.com
 *
 * Sign in with an ADMIN Dead-Fest account (the password is asked for and never stored). It reads
 * over Firestore's REST API with your own sign-in, so the security rules apply exactly as in the
 * app: it can read everything a signed-in survivor can, plus your own Alerts inbox.
 *
 * Options:
 *   --out <dir>             where to write (default web/data/export)
 *   --emulator <host:port>  read a Firestore emulator instead (used by the round-trip test)
 *   --project <id>          Firebase project (default dead-fest-b4fc2)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { COLLECTIONS, SUBCOLLECTIONS, buildManifest } from "./firestore-format.mjs";

const API_KEY = "AIzaSyAlaJ6CKPTvf3V0fGrkMp2XgSU4CbDUP-M"; // the app's public client key (desktop/js/config.js)

export function parseArgs(argv) {
  const out = { project: "dead-fest-b4fc2", out: join(fileURLToPath(new URL("..", import.meta.url)), "data", "export") };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k.startsWith("--")) out[k.slice(2)] = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true;
  }
  return out;
}

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(s); else rl.output.write("*"); };
    rl.question(question, (a) => { rl.close(); process.stdout.write("\n"); resolve(a); });
  });
}

async function signIn(email, password) {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const body = await r.json();
  if (!r.ok) throw new Error(`Sign-in failed: ${(body.error && body.error.message) || r.status}`);
  return { token: body.idToken, uid: body.localId };
}

/** Exports every collection. Returns { collections, manifest, skipped }. */
export async function exportAll({ base, token, uid, log = console.log }) {
  const headers = { Authorization: `Bearer ${token}` };
  const collections = {};
  const skipped = [];
  async function list(path) {
    const docs = [];
    let pageToken = "";
    do {
      const url = `${base}/${path}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
      const r = await fetch(url, { headers });
      if (r.status === 403 || r.status === 404) { skipped.push(`${path} (${r.status})`); return null; }
      if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
      const body = await r.json();
      for (const d of body.documents || []) docs.push({ id: d.name.split("/").pop(), fields: d.fields || {}, createTime: d.createTime, updateTime: d.updateTime });
      pageToken = body.nextPageToken || "";
    } while (pageToken);
    return docs;
  }
  for (const c of COLLECTIONS) {
    const docs = await list(c);
    if (docs === null) continue;
    collections[c] = docs;
    log(`  ${c.padEnd(20)} ${docs.length}`);
    for (const subName of SUBCOLLECTIONS[c] || []) {
      let n = 0;
      for (const d of docs) {
        // Alerts are readable by their owner only: export yours, skip the rest (see docs/WEB.md).
        if (c === "users" && subName === "alerts" && d.id !== uid) continue;
        const subDocs = await list(`${c}/${d.id}/${subName}`);
        if (subDocs && subDocs.length) { collections[`${c}/${d.id}/${subName}`] = subDocs; n += subDocs.length; }
      }
      log(`    ${subName.padEnd(18)} ${n}`);
    }
  }
  return { collections, manifest: buildManifest(collections), skipped };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let base, token, uid;
  if (args.emulator) {
    base = `http://${args.emulator}/v1/projects/${args.project}/databases/(default)/documents`;
    token = "owner";
    uid = args.uid || "";
  } else {
    const email = args.email || (await new Promise((r) => { const rl = createInterface({ input: process.stdin, output: process.stdout }); rl.question("Admin email: ", (a) => { rl.close(); r(a.trim()); }); }));
    const password = process.env.DF_EXPORT_PASSWORD || (await askHidden("Password: "));
    ({ token, uid } = await signIn(email, password));
    base = `https://firestore.googleapis.com/v1/projects/${args.project}/databases/(default)/documents`;
  }
  console.log("Exporting...");
  const { collections, manifest, skipped } = await exportAll({ base, token, uid });
  mkdirSync(args.out, { recursive: true });
  writeFileSync(join(args.out, "collections.json"), JSON.stringify(collections));
  writeFileSync(join(args.out, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`\nDone. ${manifest.counts.users} survivors, ${manifest.totals.coins.toLocaleString()} coins, ${manifest.totals.deaths.toLocaleString()} deaths.`);
  if (skipped.length) console.log(`Not readable with this account (expected for others' alerts): ${skipped.length} path(s).`);
  console.log(`Written to ${args.out}\nNext: node tools/import.mjs`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error(e.message || e); process.exit(1); });
}
