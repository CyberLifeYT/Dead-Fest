// The web version's Firebase writes, end to end, against the Firestore + Auth emulators running the
// REAL firestore.rules from this repo. Every action a survivor or an admin can take on the web is
// run here, and the numbers are read back. If the rules refused a write, the action would throw.
//
//   npm run test:emulator     (starts the emulators, runs this, stops them)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import * as fb from "../public/js/fb.js";
import * as C from "../shared/catalog.js";

const require = createRequire(fileURLToPath(new URL("../../tools/rules-tests/package.json", import.meta.url)));
const firebase = require("firebase/compat/app").default || require("firebase/compat/app");
require("firebase/compat/auth");
require("firebase/compat/firestore");

const HOST = "127.0.0.1";
const PROJECT = "dead-fest-b4fc2";
const DOCS = `http://${HOST}:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const OWNER = { Authorization: "Bearer owner", "Content-Type": "application/json" };

/** Admin-only setup the rules forbid clients from doing (as an admin would in the console). */
async function owner(method, path, body) {
  const r = await fetch(`${DOCS}/${path}`, { method, headers: OWNER, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`);
  return r.json();
}
const val = (v) => (typeof v === "boolean" ? { booleanValue: v } : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === "string" ? { stringValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } });
/** Sets fields by path ("playerData.level") without touching the rest of the document. */
function patchDoc(path, fields) {
  const nested = {};
  for (const [k, v] of Object.entries(fields)) {
    const parts = k.split(".");
    let cur = nested;
    parts.slice(0, -1).forEach((p) => { cur = cur[p] = cur[p] || {}; });
    cur[parts.at(-1)] = v;
  }
  const mask = Object.keys(fields).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k.split(".").map((p) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(p) ? p : `\`${p}\``)).join("."))}`).join("&");
  return owner("PATCH", `${path}?${mask}`, { fields: Object.fromEntries(Object.entries(nested).map(([k, v]) => [k, val(v)])) });
}

let ADMIN, SAM;
const as = async (email) => { await firebase.auth(fb.firestore().app).signOut().catch(() => {}); await fb.login(email, "secret-pw"); return fb.currentUid(); };
const me = async (uid) => fb.mapUser(await fb.firestore().collection("users").doc(uid).get());
const global = async () => fb.mapGlobal(await fb.firestore().collection("gameState").doc("global").get());

before(async () => {
  await fetch(`http://${HOST}:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
  await fetch(`http://${HOST}:9099/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });
  fb.init(firebase, { emulator: { host: HOST, firestorePort: 8080, authPort: 9099 } });
  await fb.signup("boss@example.test", "secret-pw", "Boss");
  ADMIN = fb.currentUid();
  await fb.signup("sam@example.test", "secret-pw", "Sam");
  SAM = fb.currentUid();
  await patchDoc(`users/${ADMIN}`, { admin: true });
  await patchDoc("gameState/global", { games: ["Dying Light", "Dead Island 2"], grandTotal: 0, survivalReward: 10, scratchCost: 25, forceSpinProtocol: true });
});
after(async () => { await firebase.auth(fb.firestore().app).signOut().catch(() => {}); await Promise.all(firebase.apps.map((a) => a.delete())); });

test("sign-up creates the app's own profile, accepted by the rules", async () => {
  const s = await me(SAM);
  assert.equal(s.pd.coins, 250);
  assert.equal(s.admin, false);
  assert.equal(s.displayName, "Sam");
});

test("survivor: rations, then a death with tax, the reward to everyone else, and no penalty spin", async () => {
  await as("sam@example.test");
  const d = await fb.claimDaily(SAM);
  assert.equal(d.result.newBalance, 300);
  await assert.rejects(fb.claimDaily(SAM), /already claimed/);
  const bossBefore = (await me(ADMIN)).pd.coins;
  const r = await fb.recordDeath(SAM, "Dying Light");
  assert.equal(r.result.outcome.tax.finalTax, 25);
  assert.equal(r.result.survivorsPaid, 1);
  const s = await me(SAM);
  assert.equal(s.pd.coins, 275);
  assert.equal(s.pd.games["Dying Light"].deaths, 1);
  assert.equal(s.pd.pendingSpins, 0, "the web never adds a penalty spin, even with the app's switch on");
  assert.ok(s.pd.achievements.includes("first_blood"));
  assert.equal((await me(ADMIN)).pd.coins, bossBefore + 10);
  assert.equal((await global()).grandTotal, 1);
  const feed = (await fb.firestore().collection("eventLog").get()).docs.map(fb.mapEvent);
  assert.ok(feed.some((e) => e.message === "Sam died in Dying Light. Casualty tax: 25 coins."));
});

test("survivor: Black Market, a curse on another survivor, scratch cards", async () => {
  await as("sam@example.test");
  await fb.buyItem(SAM, "shield");
  const c = await fb.buyItem(SAM, "curse", ADMIN, "Dead Island 2");
  assert.equal(c.result.outcome, "APPLIED");
  assert.equal((await me(ADMIN)).pd.games["Dead Island 2"].deaths, 1);
  assert.equal((await global()).grandTotal, 2);
  await patchDoc("scratchPrizes/jackpot", { label: "JACKPOT", weight: 1, value: "300", type: "coins", color: "#FB8C00", enabled: true });
  await fb.buyItem(SAM, "lucky_coin");
  const before = (await me(SAM)).pd.coins;
  const s = await fb.scratch(SAM);
  assert.equal(s.result.coinsWon, 600, "Lucky Coin doubles the scratch win");
  const after = await me(SAM);
  assert.equal(after.pd.coins, before - 25 + 600);
  assert.equal(after.pd.luckyCoin, false);
  assert.ok(after.pd.achievements.includes("jackpot") && after.pd.achievements.includes("lucky_strike"));
  await fb.buyTitle(SAM, "WARLORD");
  assert.equal((await me(SAM)).pd.title, "WARLORD");
});

test("survivor: chat, gallery, reactions, comments, alerts, requests, handle", async () => {
  await as("sam@example.test");
  const tiny = Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64");
  await fb.sendChat(SAM, "anyone on?", { full: tiny, thumb: tiny, width: 2, height: 2 });
  const img = await fb.postImage(SAM, "the horde", { full: tiny, thumb: tiny, width: 2, height: 2 });
  await fb.react(SAM, img.result.id, "🔥", null);
  assert.deepEqual(await fb.reactions(img.result.id), { [SAM]: "🔥" });
  await as("boss@example.test");
  await fb.comment(ADMIN, img.result.id, "nice");
  assert.equal((await fb.comments(img.result.id)).length, 1);
  await as("sam@example.test");
  const alerts = (await fb.firestore().collection("users").doc(SAM).collection("alerts").get()).docs.map(fb.mapAlert);
  assert.ok(alerts.some((a) => a.type === "comment"));
  await fb.markAlertsRead(SAM, alerts.map((a) => a.id));
  assert.ok(await fb.imageData(img.result.id));
  await fb.submitGameRequest(SAM, "Back 4 Blood", "");
  await assert.rejects(fb.submitGameRequest(SAM, "back 4 blood", ""), /already waiting/);
  await fb.changeHandle(SAM, "Sam_99");
  assert.equal((await me(SAM)).username, "Sam_99");
  await fb.deleteImage(SAM, img.result.id);
});

test("survivor: the weekly challenge line-up matches the app, and a claim pays once", async () => {
  await as("sam@example.test");
  const week = C.weekKey(Date.now());
  const c = C.challengesForWeek(week)[0];
  await patchDoc(`users/${SAM}`, { "playerData.weekKey": week, [`playerData.weeklyStats.${c.metric}`]: c.target });
  const before = (await me(SAM)).pd.coins;
  await fb.claimChallenge(SAM, c.id);
  assert.equal((await me(SAM)).pd.coins, before + c.coins);
  await assert.rejects(fb.claimChallenge(SAM, c.id), /isn't ready/);
});

test("survivors can't use admin powers: the rules refuse the settings and the admin flag", async () => {
  await as("sam@example.test");
  await assert.rejects(fb.updateGlobal({ lockdownActive: true }));
  await assert.rejects(fb.setAdmin(SAM, true));
  // Known gap in the current rules, shared with the Android app: any signed-in player may write
  // another player's coins (that's how the Mutual Survival Reward pays everyone). See docs/WEB.md.
});

test("admin: coins, inject and remove deaths, leftover penalties, settings, sectors", async () => {
  await as("boss@example.test");
  await fb.setCoins(SAM, 20);
  await patchDoc(`users/${SAM}`, { "playerData.pendingSpins": 3 });
  await fb.recordDeath(SAM, "Dying Light", { byAdmin: true });
  let s = await me(SAM);
  assert.equal(s.pd.coins, 0);
  assert.equal(s.pd.bankruptcyLevel, 1);
  assert.equal(s.pd.pendingSpins, 3, "left as it was");
  await fb.adjustCoins(SAM, 100);
  assert.equal((await me(SAM)).pd.bankruptcyLevel, 0);
  await fb.removeDeath(SAM, "Dying Light");
  await fb.clearPenalties(SAM);
  s = await me(SAM);
  assert.equal(s.pd.pendingSpins, 0);
  await fb.updateGlobal({ forceSpinProtocol: false, shopConfig: { curse: { price: 120 } }, xpConfig: { death: 12 } });
  const g = await global();
  assert.equal(g.forceSpinProtocol, false);
  assert.equal(g.economy.shop.curse.price, 120);
  await fb.renameSector("Dying Light", "Dying Light 1");
  assert.ok((await me(SAM)).pd.games["Dying Light 1"]);
  await fb.startFlashSale(50, 10);
  assert.equal((await global()).flashSaleLive, true);
  await fb.endFlashSale();
  await fb.setOverload("Dead Island 2", 3, 0);
  await fb.clearOverload();
  await fb.broadcast("Season finale tonight");
  await fb.publishAppUpdate({ versionName: "2.1.4", versionCode: 19, url: "https://example.test/app.apk", notes: "Fixes", force: false });
  await fb.setAdmin(SAM, true);
  await fb.setAdmin(SAM, false);
});

test("admin: scratch prizes, requests, prestige-eligible levels, seasons", async () => {
  await as("boss@example.test");
  await fb.seedScratchPrizes();
  await fb.saveScratchPrize({ label: "Test", weight: 1, value: "5", type: "coins", color: "#FFFFFF", enabled: true });
  const req = (await fb.firestore().collection("gameRequests").get()).docs[0];
  await fb.setRequestStatus(req.id, true);
  await fb.removeRequest(req.id);
  const s = await me(SAM);
  await fb.createArchive({ name: "Season 1", notes: "first" });
  const reset = await me(SAM);
  assert.equal(reset.pd.coins, 250);
  assert.ok(Object.values(reset.pd.games).every((x) => x.deaths === 0));
  const arc = (await fb.firestore().collection("archives").get()).docs.map(fb.mapArchive)[0];
  await fb.restoreArchive(arc.id);
  assert.equal((await me(SAM)).pd.coins, s.pd.coins);
});

test("admin: death evidence counts and un-counts exactly one death, never coins", async () => {
  await as("boss@example.test");
  const id = "abcdefghijklmnop1234";
  const now = Date.now();
  await patchDoc(`deathEvidence/${id}`, { gameId: "dying_light", uid: SAM, submitterName: "Sam", playerLabel: "", eventType: "self", detectedAt: now, confidence: 0.9,
    status: "pending", localRelativePath: "x.png", hasImage: false, width: 0, height: 0, sizeBytes: 0, createdAt: now, updatedAt: now, counted: false,
    countedSector: "", subjectUid: SAM, reviewedBy: "", reviewerName: "", reviewedAt: 0, rejectionReason: "" });
  const coins = (await me(SAM)).pd.coins;
  const deaths = () => me(SAM).then((u) => (u.pd.games["Dead Island 2"] || { deaths: 0 }).deaths);
  const start = await deaths();
  const v = await fb.moderateEvidence(id, { type: "verify", subjectUid: SAM, sector: "Dead Island 2" });
  assert.equal(v.result.kind, "applied");
  assert.equal(await deaths(), start + 1);
  assert.equal((await fb.moderateEvidence(id, { type: "verify", subjectUid: SAM, sector: "Dead Island 2" })).result.kind, "no_change");
  await fb.moderateEvidence(id, { type: "reject", reason: "menu" });
  assert.equal(await deaths(), start);
  await fb.moderateEvidence(id, { type: "restore" });
  assert.equal(await deaths(), start + 1);
  assert.equal((await me(SAM)).pd.coins, coins, "coins never move");
  await fb.moderateEvidence(id, { type: "reject", reason: "dupe" });
  await fb.deleteEvidence(id);
  assert.equal(await fb.evidence(id), null);
  const page = await fb.evidencePage({}, null, 10);
  assert.ok(Array.isArray(page.items));
});

test("prestige at the level cap", async () => {
  await as("sam@example.test");
  await assert.rejects(fb.prestige(SAM), /Reach level/);
  await patchDoc(`users/${SAM}`, { "playerData.level": 50 });
  const p = await fb.prestige(SAM);
  assert.equal(p.result.prestigeCount, 1);
  assert.equal((await me(SAM)).pd.level, 1);
});

test("admin: makes an account for someone and stays signed in as themselves", async () => {
  await as("boss@example.test");
  const out = await fb.adminCreateAccount({ name: "Riley", email: "riley@example.test", password: "start-pw" });
  assert.equal(fb.currentUid(), ADMIN);
  const r = await me(out.uid);
  assert.equal(r.displayName, "Riley");
  assert.equal(r.admin, false);
  assert.equal(r.pd.coins, 250);
  const mailed = await fb.adminCreateAccount({ name: "Jo", email: "jo@example.test" });
  assert.equal(mailed.emailed, true);
  const codes = await (await fetch(`http://${HOST}:9099/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
  assert.ok(codes.oobCodes.some((c) => c.email === "jo@example.test" && c.requestType === "PASSWORD_RESET"));
  await as("sam@example.test");
  await assert.rejects(fb.adminCreateAccount({ name: "X", email: "x@example.test", password: "secret-pw" }), /Only admins/);
});

test("email sign-in link: signs an existing survivor in without a password", async () => {
  await firebase.auth(fb.firestore().app).signOut();
  await fb.sendSignInLink("sam@example.test", "http://localhost:8787/");
  const codes = await (await fetch(`http://${HOST}:9099/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
  const link = codes.oobCodes.filter((c) => c.email === "sam@example.test" && c.requestType === "EMAIL_SIGNIN").pop().oobLink;
  const href = link;
  assert.equal(fb.isSignInLink(href), true);
  await fb.finishSignInLink("sam@example.test", href);
  assert.equal(fb.currentUid(), SAM);
  await assert.rejects(fb.finishSignInLink("sam@example.test", href), /expired|already used/);
});

test("admin: a banned account is refused everywhere until unbanned, and can't ban themselves", async () => {
  await as("boss@example.test");
  await assert.rejects(fb.banAccount(ADMIN, "no"), /yourself/);
  await fb.banAccount(SAM, "Cheating");
  assert.equal((await fb.listBans()).some((b) => b.uid === SAM && b.reason === "Cheating"), true);
  await firebase.auth(fb.firestore().app).signOut();
  await assert.rejects(fb.login("sam@example.test", "secret-pw"), (e) => e.code === "BANNED" && /Cheating/.test(e.message));
  assert.equal(fb.currentUid(), null);
  // Even holding a session, the rules refuse a banned account.
  await firebase.auth(fb.firestore().app).signInWithEmailAndPassword("sam@example.test", "secret-pw");
  await assert.rejects(fb.firestore().collection("users").doc(SAM).get());
  await assert.rejects(fb.firestore().collection("users").doc(SAM).update({ "playerData.coins": 99999 }));
  await as("boss@example.test");
  await fb.unbanAccount(SAM);
  assert.equal(await as("sam@example.test"), SAM);
  await assert.rejects(fb.banAccount(ADMIN, "x"));
});

test("admin: deleting an account removes the profile and handle, and bans the login", async () => {
  await as("boss@example.test");
  const { uid } = await fb.adminCreateAccount({ name: "Temp", email: "temp@example.test", password: "temp-pw" });
  await firebase.auth(fb.firestore().app).signOut();
  await fb.login("temp@example.test", "temp-pw");
  await fb.changeHandle(uid, "TempGuy");
  await as("boss@example.test");
  await assert.rejects(fb.deleteAccount(ADMIN), /own account/);
  const out = await fb.deleteAccount(uid, { ban: true, reason: "Bye" });
  assert.equal(out.name, "TempGuy");
  assert.equal((await fb.firestore().collection("users").doc(uid).get()).exists, false);
  assert.equal((await fb.firestore().collection("usernames").doc("tempguy").get()).exists, false);
  await firebase.auth(fb.firestore().app).signOut();
  await assert.rejects(fb.login("temp@example.test", "temp-pw"), (e) => e.code === "BANNED");
});

test("admin: edits a profile within limits, messages a survivor, and reads their activity", async () => {
  await as("boss@example.test");
  await fb.adminPatchUser(SAM, { level: 9, shield: true, title: "Scavenger", insulationTier: 2 });
  const s = await me(SAM);
  assert.equal(s.pd.level, 9);
  assert.equal(s.pd.shield, true);
  assert.equal(s.pd.title, "Scavenger");
  assert.equal(s.pd.insulationTier, 2);
  await assert.rejects(fb.adminPatchUser(SAM, { admin: true }), /can't be edited/);
  await assert.rejects(fb.adminPatchUser(SAM, { level: 0 }), /Level/);
  await assert.rejects(fb.adminPatchUser(SAM, { insulationTier: 9 }), /Insulation/);
  await fb.adminMessage(SAM, "Heads up", "Nice run.");
  const events = await fb.userEvents(SAM);
  assert.ok(events.length > 0 && events.every((e) => e.userUid === SAM));
  assert.ok(events.every((e, i) => i === 0 || events[i - 1].timestamp >= e.timestamp));
  await as("sam@example.test");
  const alerts = await fb.firestore().collection("users").doc(SAM).collection("alerts").where("title", "==", "Heads up").get();
  assert.equal(alerts.size, 1);
  assert.equal(alerts.docs[0].data().type, "admin");
  // A survivor can't edit anybody else's profile this way.
  await assert.rejects(fb.adminPatchUser(ADMIN, { level: 99 }));
});
