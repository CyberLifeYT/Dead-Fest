/*
 * The web version's data layer: the SAME Firebase project, accounts and data as the Android app.
 *
 * Every write is the Android app's own write (data/repository/FirebaseRepository.kt, orchestrated
 * like ui/viewmodel/MainViewModel.kt): the same transactions, the same fields, the same feed lines,
 * alerts and achievements, so the security rules accept it and Android and web players share one
 * live game. The differences are deliberate and listed in docs/WEB.md: there's no Wheel of Fate, so
 * a web death never adds a penalty spin, and a Lucky Coin doubles a scratch card coin win.
 *
 * Works in the browser (the vendored compat SDK on window.firebase) and in Node for the emulator
 * tests (init() is handed the compat SDK).
 */
import * as E from "../../shared/economy.js";
import * as C from "../../shared/catalog.js";
import * as M from "../../shared/moderation.js";

export const FIREBASE_CONFIG = {
  // The Android app's project and public client key (as desktop/js/config.js).
  apiKey: "AIzaSyAlaJ6CKPTvf3V0fGrkMp2XgSU4CbDUP-M",
  authDomain: "dead-fest-b4fc2.firebaseapp.com",
  projectId: "dead-fest-b4fc2",
  storageBucket: "dead-fest-b4fc2.firebasestorage.app",
  messagingSenderId: "883158666114",
  appId: "1:883158666114:android:74fc24f6045c9cbfcb9d9b",
};

const STARTING_COINS = 250;
const DEFAULT_GAME = "Dead Island 2";
const PRESENCE_STALE_MS = 150000;

let fb, app, auth, db, FV, FP, TS, BlobT, emu = null;
let clock = () => Date.now();

/** Starts Firebase. `sdk` is window.firebase in the browser, the compat package in tests. */
export function init(sdk = globalThis.firebase, { emulator = null, name } = {}) {
  fb = sdk;
  emu = emulator;
  app = name ? fb.initializeApp(FIREBASE_CONFIG, name) : fb.apps.length ? fb.app() : fb.initializeApp(FIREBASE_CONFIG);
  auth = app.auth();
  db = app.firestore();
  if (emulator) {
    db.useEmulator(emulator.host, emulator.firestorePort);
    auth.useEmulator(`http://${emulator.host}:${emulator.authPort}`);
  } else {
    try { db.settings({ ignoreUndefinedProperties: true, merge: true }); } catch { /* already set */ }
  }
  FV = fb.firestore.FieldValue;
  FP = fb.firestore.FieldPath;
  TS = fb.firestore.Timestamp;
  BlobT = fb.firestore.Blob;
  return { app, auth, db };
}
export const setClock = (fn) => { clock = fn; };
export const firestore = () => db;
export const currentUid = () => (auth && auth.currentUser ? auth.currentUser.uid : null);

const users = () => db.collection("users");
const userRef = (uid) => users().doc(uid);
const globalRef = () => db.collection("gameState").doc("global");

export class FbError extends Error { constructor(code, message) { super(message); this.code = code; } }
const fail = (code, message) => { throw new FbError(code, message); };
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString("en-GB");
const trimMult = (m) => (m % 1 === 0 ? String(Math.trunc(m)) : m.toFixed(1));

// ================================================================ mapping

const n = (v, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const ms = (v) => (v && typeof v.toMillis === "function" ? v.toMillis() : typeof v === "number" ? v : 0);

/** playerData with the app's defaults, as the PlayerData data class reads it. */
export function normPd(raw = {}) {
  const d = raw || {};
  const games = {};
  for (const [k, g] of Object.entries(d.games || {})) games[k] = { deaths: Math.max(0, Math.trunc(n(g && g.deaths))), kd: n(g && g.kd), kills: n(g && g.kills), losses: n(g && g.losses) };
  const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  const map = (v) => (v && typeof v === "object" ? { ...v } : {});
  return {
    coins: Math.trunc(n(d.coins)), luckyCoin: d.luckyCoin === true, avatar: d.avatar ?? "💀", color: d.color ?? "#536DFE", bio: d.bio ?? "",
    bankruptcyLevel: Math.trunc(n(d.bankruptcyLevel)), games, achievements: list(d.achievements), lastLogin: n(d.lastLogin),
    ownedThemes: list(d.ownedThemes), ownedTitles: list(d.ownedTitles), pendingSpins: Math.trunc(n(d.pendingSpins)), saveMessages: d.saveMessages !== false,
    selectedTheme: d.selectedTheme ?? "default", shield: d.shield === true, title: d.title ?? "Survivor", isOnline: d.isOnline === true,
    dailyUpgradeOwned: d.dailyUpgradeOwned === true, lastDailyClaim: n(d.lastDailyClaim), lastDeathAt: n(d.lastDeathAt), insurance: d.insurance === true,
    insulationTier: Math.trunc(n(d.insulationTier)), xp: Math.trunc(n(d.xp)), level: Math.max(1, Math.trunc(n(d.level, 1))), prestigeCount: Math.trunc(n(d.prestigeCount)),
    avatarFrame: d.avatarFrame ?? "none", survivalStreak: Math.trunc(n(d.survivalStreak)), everBankrupt: d.everBankrupt === true,
    coinHistory: map(d.coinHistory), deathsByDay: map(d.deathsByDay), weekKey: d.weekKey ?? "", weeklyStats: map(d.weeklyStats), weeklyClaimed: list(d.weeklyClaimed),
    lastSeen: ms(d.lastSeen),
  };
}

export function mapUser(doc) {
  if (!doc.exists) return null;
  const d = doc.data();
  const pd = normPd(d.playerData);
  const u = { uid: doc.id, email: d.email || "", displayName: d.displayName || "", username: d.username || "", admin: d.admin === true, pd, lastSeen: pd.lastSeen };
  u.handle = E.handleOf(u);
  u.online = pd.isOnline && pd.lastSeen > 0 && clock() - pd.lastSeen < PRESENCE_STALE_MS;
  return u;
}

export function mapGlobal(doc) {
  const g = doc && doc.exists ? doc.data() : {};
  const out = {
    marketEnabled: g.marketEnabled !== false, reviveEnabled: g.reviveEnabled !== false, multiplier: n(g.multiplier, 1),
    sectorOverload: g.sectorOverload === true, lockdownActive: g.lockdownActive === true, grandTotal: Math.trunc(n(g.grandTotal)),
    games: Array.isArray(g.games) ? g.games.filter((x) => typeof x === "string") : [], lockedGames: Array.isArray(g.lockedGames) ? g.lockedGames.filter((x) => typeof x === "string") : [],
    overloadedSector: g.overloadedSector || "", overloadEndsAt: n(g.overloadEndsAt),
    currentSeasonName: (g.currentSeasonName || "").trim() || "Dead-Fest Season 1",
    nextEventEnabled: g.nextEventEnabled === true, nextEventName: g.nextEventName || "", nextEventStartsAt: n(g.nextEventStartsAt),
    nextEventGames: Array.isArray(g.nextEventGames) ? g.nextEventGames : [], nextEventNotes: g.nextEventNotes || "",
    featuredVideoUrl: g.featuredVideoUrl || "", showFeaturedVideo: g.showFeaturedVideo === true,
    latestVersionName: g.latestVersionName || "", latestVersionCode: n(g.latestVersionCode, 1), updateUrl: g.updateUrl || "", updateNotes: g.updateNotes || "", forceUpdate: g.forceUpdate === true,
    forceSpinProtocol: g.forceSpinProtocol !== false,
    raw: g,
  };
  out.economy = E.economyFrom(g);
  out.overloadLive = E.overloadActive(out, clock());
  out.flashSaleLive = E.flashSaleLive(out.economy.flashSale, clock());
  return out;
}

const thumbUrl = (blob) => (blob && typeof blob.toBase64 === "function" ? `data:image/jpeg;base64,${blob.toBase64()}` : null);

export const mapEvent = (d) => { const e = d.data(); return { id: d.id, category: e.category || "", message: e.message || "", userUid: e.userUid || null, targetUid: e.targetUid || null, timestamp: ms(e.timestamp) }; };
export const mapMessage = (d) => {
  const m = d.data({ serverTimestamps: "estimate" });
  return { id: d.id, senderUid: m.senderUid || "", senderName: m.senderName || "Survivor", senderAvatar: m.senderAvatar || "", senderColor: m.senderColor || "",
    text: m.text || "", createdAt: ms(m.timestamp), imageId: (m.imageId || "").trim() || null, thumbUrl: thumbUrl(m.thumb), imageWidth: n(m.imageWidth), imageHeight: n(m.imageHeight) };
};
export const mapImage = (d) => {
  const i = d.data();
  return { id: d.id, uploaderUid: i.uploaderUid || "", uploaderName: i.uploaderName || "Survivor", caption: i.caption || "", createdAt: n(i.createdAt),
    width: n(i.width), height: n(i.height), sizeBytes: n(i.sizeBytes), thumbUrl: thumbUrl(i.thumb) };
};
export const mapAlert = (d) => { const a = d.data(); return { id: d.id, type: a.type || "", title: a.title || "", body: a.body || "", fromUid: a.fromUid || "", fromName: a.fromName || "", createdAt: n(a.createdAt), read: a.read === true }; };
export const mapPrize = (d) => { const p = d.data(); return { id: d.id, label: p.label || "", weight: n(p.weight, 1), value: p.value == null ? "" : String(p.value), type: p.type || "coins", color: p.color || "#4CE07F", enabled: p.enabled !== false }; };
export const mapReward = (d) => { const r = d.data(); return typeof r.level === "number" ? { id: d.id, level: Math.trunc(r.level), rewardId: r.rewardId || d.id, type: r.type || "color", label: r.label || "", value: r.value || "" } : null; };
export const mapRequest = (d) => { const r = d.data(); return { id: d.id, name: r.name || "", coverUrl: r.coverUrl || "", requestedBy: r.requestedBy || "", requestedByName: r.requestedByName || "", status: r.status || "pending", createdAt: n(r.createdAt), decidedByName: r.decidedByName || "" }; };
export const mapArchive = (d) => { const a = d.data(); return { ...a, id: a.id || d.id, timestamp: n(a.timestamp), playerSnapshots: Array.isArray(a.playerSnapshots) ? a.playerSnapshots : [] }; };
export function mapEvidence(d) {
  if (!d.exists) return null;
  const e = d.data();
  return { id: d.id, gameId: e.gameId || "", uid: e.uid || "", submitterName: e.submitterName || "", playerLabel: e.playerLabel || "", eventType: e.eventType || "unknown",
    detectedAt: n(e.detectedAt), confidence: n(e.confidence), status: e.status || "pending", localRelativePath: e.localRelativePath || "", hasImage: e.hasImage === true,
    thumbUrl: thumbUrl(e.thumb), width: n(e.width), height: n(e.height), sizeBytes: n(e.sizeBytes), createdAt: n(e.createdAt), updatedAt: n(e.updatedAt),
    counted: e.counted === true, countedSector: e.countedSector || "", subjectUid: e.subjectUid || "", reviewedBy: e.reviewedBy || "", reviewerName: e.reviewerName || "",
    reviewedAt: n(e.reviewedAt), rejectionReason: e.rejectionReason || "" };
}

// ================================================================ auth

export async function login(email, password) {
  const clean = String(email ?? "").trim();
  if (!clean || !password) fail("INVALID", "Enter your email and password.");
  try { await auth.signInWithEmailAndPassword(clean, password); } catch (e) { fail(e.code, authError(e)); }
  await refuseIfBanned();
  await ensureProfile(auth.currentUser.uid);
}

export async function signup(email, password, name) {
  const cleanEmail = String(email ?? "").trim(), cleanName = String(name ?? "").trim();
  if (!cleanName) fail("INVALID", "Pick a display name.");
  if (!cleanEmail) fail("INVALID", "Enter your email.");
  if (String(password ?? "").length < 6) fail("INVALID", "Password needs at least 6 characters.");
  let cred;
  try { cred = await auth.createUserWithEmailAndPassword(cleanEmail, password); } catch (e) { fail(e.code, authError(e)); }
  // New survivors start with the same stake as a season reset, so they don't begin bankrupt.
  await userRef(cred.user.uid).set({ uid: cred.user.uid, displayName: cleanName, email: cleanEmail, admin: false, username: "", playerData: newPlayerData() });
}

function newPlayerData() {
  const d = normPd({ coins: STARTING_COINS });
  delete d.lastSeen;
  return d;
}

/** The app repairs a profile that a broken sign-up never created; the rules need it to exist. */
export async function ensureProfile(uid) {
  const ref = userRef(uid);
  if ((await ref.get()).exists) return;
  await ref.set({ uid, displayName: "", email: auth.currentUser.email || "", admin: false, username: "", playerData: { coins: STARTING_COINS, level: 1, xp: 0, games: {} } });
}

export async function logout() {
  const uid = currentUid();
  if (uid) { try { await Promise.race([userRef(uid).update({ "playerData.isOnline": false }), new Promise((r) => setTimeout(r, 1500))]); } catch { /* offline */ } }
  await auth.signOut();
}

export function onAuth(cb) { return auth.onAuthStateChanged(cb); }

export async function changePassword(current, next) {
  if (String(next ?? "").length < 6) fail("INVALID", "Password needs at least 6 characters.");
  const user = auth.currentUser;
  try {
    await user.reauthenticateWithCredential(fb.auth.EmailAuthProvider.credential(user.email, current));
    await user.updatePassword(next);
  } catch (e) { fail(e.code, authError(e)); }
}

export async function resetPassword(email) {
  const clean = String(email ?? "").trim();
  if (!clean) fail("INVALID", "Enter your email first.");
  try { await auth.sendPasswordResetEmail(clean); } catch (e) { fail(e.code, authError(e)); }
}

/**
 * Passwordless sign-in: Firebase emails a one-time sign-in link (it works once and expires).
 * Needs "Email link" switched on in the Firebase console, and this site's address on the
 * Authorized domains list, both under Authentication.
 */
export async function sendSignInLink(email, url) {
  const clean = String(email ?? "").trim();
  if (!clean) fail("INVALID", "Enter your email first.");
  try { await auth.sendSignInLinkToEmail(clean, { url, handleCodeInApp: true }); } catch (e) { fail(e.code, authError(e)); }
}
export const isSignInLink = (href) => !!auth && auth.isSignInWithEmailLink(href);
export async function finishSignInLink(email, href) {
  const clean = String(email ?? "").trim();
  if (!clean) fail("INVALID", "Enter the email the link was sent to.");
  try { await auth.signInWithEmailLink(clean, href); } catch (e) { fail(e.code, authError(e)); }
  await refuseIfBanned();
  await ensureProfile(auth.currentUser.uid);
}

/**
 * Admin: makes a survivor account for somebody else. A second, throwaway Firebase instance signs
 * up as the new person (so the admin stays signed in, and the profile is written by its owner, as
 * the rules require). With no password given, they get an email to choose their own.
 */
export async function adminCreateAccount({ email, name, password = "" }) {
  const cleanEmail = String(email ?? "").trim(), cleanName = String(name ?? "").trim();
  if (!cleanName) fail("INVALID", "Give them a display name.");
  if (!cleanEmail) fail("INVALID", "Enter their email.");
  if (password && password.length < 6) fail("INVALID", "A starting password needs at least 6 characters.");
  const me = mapUser(await userRef(currentUid()).get());
  if (!me || !me.admin) fail("FORBIDDEN", "Only admins can make accounts.");
  const tmp = fb.initializeApp(FIREBASE_CONFIG, `create-${clock()}-${Math.random().toString(36).slice(2, 8)}`);
  try {
    const a2 = tmp.auth(), d2 = tmp.firestore();
    if (emu) { d2.useEmulator(emu.host, emu.firestorePort); a2.useEmulator(`http://${emu.host}:${emu.authPort}`); }
    try { await a2.setPersistence(fb.auth.Auth.Persistence.NONE); } catch { /* Node */ }
    const pass = password || `${crypto.randomUUID()}Aa1!`;
    let cred;
    try { cred = await a2.createUserWithEmailAndPassword(cleanEmail, pass); } catch (e) { fail(e.code, authError(e)); }
    const uid = cred.user.uid;
    await d2.collection("users").doc(uid).set({ uid, displayName: cleanName, email: cleanEmail, admin: false, username: "", playerData: newPlayerData() });
    if (!password) { try { await a2.sendPasswordResetEmail(cleanEmail); } catch (e) { fail(e.code, `The account was made, but the email didn't send: ${authError(e)}`); } }
    await a2.signOut();
    await logEvent("ADMIN", `${me.handle} brought ${cleanName} into Dead-Fest.`, currentUid(), uid);
    return { uid, emailed: !password };
  } finally { await tmp.delete().catch(() => {}); }
}

// ================================================================ bans and account removal

const bansRef = () => db.collection("bans");
const BANNED_MSG = (b) => `This account has been banned from Dead-Fest${b.reason ? `: ${b.reason.replace(/[.!?]*$/, "")}.` : "."} Talk to an admin if you think it's a mistake.`;

/** My own ban, if there is one (null when none, or when the rules don't have bans yet). */
export async function myBan(uid = currentUid()) {
  if (!uid) return null;
  try { const d = await bansRef().doc(uid).get(); return d.exists ? d.data() : null; } catch { return null; }
}
/** Signs a banned account straight back out, with the reason. */
async function refuseIfBanned() {
  const b = await myBan();
  if (!b) return;
  await auth.signOut();
  fail("BANNED", BANNED_MSG(b));
}
export const bannedMessage = BANNED_MSG;

export async function listBans() {
  return (await bansRef().get()).docs.map((d) => ({ uid: d.id, ...d.data() })).sort((a, b) => (b.at || 0) - (a.at || 0));
}

export async function banAccount(uid, reason = "") {
  const me = currentUid();
  if (uid === me) fail("INVALID", "You can't ban yourself.");
  const u = mapUser(await userRef(uid).get());
  const by = mapUser(await userRef(me).get());
  await bansRef().doc(uid).set({ uid, name: u ? u.handle : "", email: u ? u.email : "", reason: String(reason || "").trim().slice(0, 300), byUid: me, byName: by ? by.handle : "", at: clock() });
  if (u) await userRef(uid).update({ "playerData.isOnline": false }).catch(() => {});
}
export async function unbanAccount(uid) { await bansRef().doc(uid).delete(); }

/**
 * Removes a survivor from Dead-Fest: their profile (coins, deaths, progress) and their handle.
 * Their sign-in itself lives in Firebase Authentication, which only the Firebase console can delete;
 * without a ban, signing in again starts them over as a brand-new survivor.
 */
export async function deleteAccount(uid, { ban = true, reason = "" } = {}) {
  if (uid === currentUid()) fail("INVALID", "You can't delete your own account from here.");
  if (ban) await banAccount(uid, reason || "Account removed by an admin.");
  const u = mapUser(await userRef(uid).get());
  if (u && u.username) await db.collection("usernames").doc(u.username.trim().toLowerCase()).delete().catch(() => {});
  await userRef(uid).delete();
  return { name: u ? u.handle : "Survivor", banned: ban };
}

/** A fresh ID token, for the phone server's ban list. */
export const idToken = () => (auth.currentUser ? auth.currentUser.getIdToken() : Promise.resolve(null));

function authError(e) {
  const c = String(e && e.code);
  if (/user-not-found/.test(c)) return "No survivor found with that email.";
  if (/wrong-password|invalid-credential|invalid-login/.test(c)) return "That email and password don't match.";
  if (/email-already-in-use/.test(c)) return "That email already has an account. Sign in instead.";
  if (/weak-password/.test(c)) return "Password is too weak. Use at least 6 characters.";
  if (/invalid-email/.test(c)) return "That email address isn't valid.";
  if (/too-many-requests/.test(c)) return "Firebase paused password sign-in for this account after several wrong tries. You don't have to wait: get a sign-in link by email, or reset your password.";
  if (/user-disabled/.test(c)) return "This account has been switched off. Ask an admin.";
  if (/operation-not-allowed/.test(c)) return "Email-link sign-in isn't switched on yet. In the Firebase console: Authentication, Sign-in method, Email/Password, turn on Email link.";
  if (/unauthorized-continue-uri|unauthorized-domain/.test(c)) return "This site's address isn't on Firebase's list yet. In the Firebase console: Authentication, Settings, Authorized domains, add it.";
  if (/expired-action-code|invalid-action-code/.test(c)) return "That link has expired or was already used. Send yourself a new one.";
  if (/missing-email/.test(c)) return "Enter your email first.";
  if (/network/.test(c)) return "No connection. Check your internet and try again.";
  return (e && e.message) || "Something went wrong.";
}

// ================================================================ presence

export function heartbeat(uid, online = true) {
  return userRef(uid).update({ "playerData.lastSeen": FV.serverTimestamp(), "playerData.isOnline": online }).catch(() => {});
}

// ================================================================ the turn: one action's side effects

/**
 * Collects what an action unlocked for the person who did it (level-ups, achievements, finished
 * challenges), the way MainViewModel reports them.
 */
class Turn {
  constructor() { this.me = currentUid(); this.notices = { levelUps: [], achievements: [], challenges: [] }; this.events = new Set(); }
  async myName() { const u = mapUser(await userRef(this.me).get()); return u ? u.handle : "Survivor"; }
  async xp(r, rewards = null) {
    if (!r || !r.levelsGained.length) return;
    const list = rewards || (await levelRewards());
    this.notices.levelUps.push({ level: r.level, rewards: list.filter((w) => r.levelsGained.includes(w.level)) });
    await logEvent("LEVEL_UP", `${await this.myName()} reached Level ${r.level}!`, this.me);
  }
  async week(metric, amount = 1) {
    const total = await bumpWeekly(this.me, metric, amount);
    for (const c of C.challengesForWeek(C.weekKey(clock()))) if (c.metric === metric && total >= c.target && total - amount < c.target) this.notices.challenges.push({ id: c.id, title: c.title });
  }
  async finish() {
    this.notices.achievements = await grantAchievements(this.me, this.events);
    return this.notices;
  }
}

export async function logEvent(category, message, userUid = null, targetUid = null) {
  await db.collection("eventLog").add({ id: String(clock()), category, message: String(message), targetUid: targetUid || "", timestamp: TS.now(), userUid: userUid || null });
}

export async function sendAlert(toUid, type, title, body) {
  const me = currentUid();
  if (!toUid || toUid === me) return;
  const name = mapUser(await userRef(me).get());
  try {
    await userRef(toUid).collection("alerts").add({ type, title: String(title).slice(0, 120), body: String(body).slice(0, 400), fromUid: me,
      fromName: (name ? name.handle : "").slice(0, 40), createdAt: clock(), read: false });
  } catch { /* best effort, like the app */ }
}

/** Unlocks whatever `events` (plus the profile itself) now qualify for. Returns what was new. */
export async function grantAchievements(uid, events = new Set()) {
  const u = mapUser(await userRef(uid).get());
  if (!u) return [];
  const fresh = C.newlyEarned(u.pd, events);
  if (!fresh.length) return [];
  await userRef(uid).update({ "playerData.achievements": FV.arrayUnion(...fresh.map((a) => a.id)) });
  for (const a of fresh) await logEvent("LEVEL_UP", `${u.handle} earned the "${a.title}" achievement!`, uid);
  return fresh.map((a) => ({ id: a.id, title: a.title, description: a.description }));
}

/** Adds to a weekly metric, rolling the week over first. Returns the new total (app's bumpWeekly). */
export async function bumpWeekly(uid, metric, amount, week = C.weekKey(clock())) {
  const ref = userRef(uid);
  return db.runTransaction(async (tx) => {
    const u = mapUser(await tx.get(ref));
    if (!u) return 0;
    if (u.pd.weekKey !== week) {
      tx.update(ref, { "playerData.weekKey": week, "playerData.weeklyStats": { [metric]: amount }, "playerData.weeklyClaimed": [] });
      return amount;
    }
    const total = (n(u.pd.weeklyStats[metric])) + amount;
    tx.update(ref, new FP("playerData", "weeklyStats", metric), total);
    return total;
  });
}

/** Coins + the bankruptcy transition that follows from the new balance (app's balanceUpdates). */
function balanceUpdates(pd, coins) {
  const safe = Math.max(0, Math.trunc(coins));
  return { "playerData.coins": safe, "playerData.bankruptcyLevel": E.afterBalanceChange(pd.bankruptcyLevel, safe, pd.pendingSpins) };
}

/** Adds (or removes) deaths in a sector inside a transaction; returns the change actually applied. */
function addDeathsInTx(tx, ref, u, game, amount) {
  const current = (u.pd.games[game] || {}).deaths || 0;
  const updated = Math.max(0, current + amount);
  const applied = updated - current;
  if (applied === 0) return 0;
  tx.update(ref, new FP("playerData", "games", game, "deaths"), updated);
  return applied;
}

/** The global counter, bumped once after a commit (rules allow +2/-1 per write). */
async function bumpGrandTotal(delta) {
  let left = Math.trunc(delta);
  while (left !== 0) {
    const step = left > 0 ? Math.min(2, left) : -1;
    try { await globalRef().update({ grandTotal: FV.increment(step) }); } catch { return; }
    left -= step;
  }
}

async function readGlobal() { return mapGlobal(await globalRef().get()); }
export async function levelRewards() {
  const snap = await db.collection("levelRewards").get();
  const list = snap.docs.map(mapReward).filter(Boolean).sort((a, b) => a.level - b.level);
  return list.length ? list : C.DEFAULT_LEVEL_REWARDS.map((r) => ({ ...r }));
}

// ================================================================ deaths

/**
 * Records a death the way the app does (recordDeath + payMutualReward + the view model's feed lines),
 * with the penalty-spin switch off: the web version has no Wheel, so it never adds a spin.
 */
export async function recordDeath(uid, game, { byAdmin = false } = {}) {
  const t = new Turn();
  const g = await readGlobal();
  const sector = String(game || "").trim();
  if (!sector || !g.games.includes(sector)) fail("BAD_SECTOR", "That sector doesn't exist.");
  if (!byAdmin) {
    if (g.lockdownActive) fail("LOCKDOWN", "Death recording is locked: Dead-Fest is in lockdown.");
    if (g.lockedGames.includes(sector)) fail("LOCKED", `${sector} is locked.`);
  }
  const cfg = g.economy;
  const now = clock();
  const mult = E.overloadMultiplier(sector, g.overloadedSector, E.overloadActive(g, now), g.multiplier);
  const ref = userRef(uid);
  const result = await db.runTransaction(async (tx) => {
    const u = mapUser(await tx.get(ref));
    if (!u) fail("NOT_FOUND", "Survivor record not found.");
    const d = u.pd;
    const outcome = E.resolveDeath({ coins: d.coins, bankruptcyLevel: d.bankruptcyLevel, pendingSpins: d.pendingSpins, insulationTier: d.insulationTier,
      insulationReductionPct: C.insulationReduction(d.insulationTier, cfg), insuranceActive: d.insurance, insurancePct: cfg.insurancePct });
    const xp = E.addXp(d.xp, d.level, E.boost(cfg.xp.death, mult), cfg.xp);
    tx.update(ref, new FP("playerData", "games", sector, "deaths"), ((d.games[sector] || {}).deaths || 0) + 1);
    const day = E.dayKey(now);
    tx.update(ref, new FP("playerData", "deathsByDay", day), n(d.deathsByDay[day]) + 1);
    for (const old of E.keysToPrune([...Object.keys(d.deathsByDay), day])) tx.update(ref, new FP("playerData", "deathsByDay", old), FV.delete());
    const updates = {
      "playerData.coins": outcome.coinsAfter, "playerData.bankruptcyLevel": outcome.levelAfter, "playerData.pendingSpins": outcome.pendingAfter,
      "playerData.lastDeathAt": now, "playerData.xp": xp.xp, "playerData.level": xp.level, "playerData.survivalStreak": 0,
    };
    if (outcome.tax.insuranceUsed) updates["playerData.insurance"] = false;
    if (outcome.levelAfter >= 1) updates["playerData.everBankrupt"] = true;
    tx.update(ref, updates);
    return { game: sector, outcome, xp, overloadMultiplier: mult, name: u.handle };
  });
  await bumpGrandTotal(1);
  const { outcome: o, name } = result;
  const tax = o.tax;
  const note = o.levelAfter === 2 && o.levelBefore < 2 ? ` ${name} is in BANKRUPTCY LEVEL 2!` : o.levelAfter === 1 && o.levelBefore === 0 ? ` ${name} went BANKRUPT.` : "";
  await logEvent("DEATH", `${name} died in ${sector}. Casualty tax: ${fmt(tax.finalTax)} coins.${note}`, uid);
  if (tax.insuranceUsed) await logEvent("BLACK_MARKET", `${name}'s Insurance absorbed the casualty tax`, uid);
  if (mult > 1) await logEvent("DEATH", `OVERLOAD x${trimMult(mult)}: ${name}'s fall in ${sector} pays every survivor extra.`, uid);
  if (uid === t.me) {
    await t.xp(result.xp);
    if (tax.insuranceUsed) t.events.add("INSURANCE_CLAIMED");
  } else {
    await sendAlert(uid, "admin", "A death was recorded for you", `An admin injected a death in ${sector} (casualty tax ${fmt(tax.finalTax)} coins).`);
    await grantAchievements(uid).catch(() => {});
  }
  let paid = -1;
  try { paid = await payMutualReward(uid, cfg, mult); } catch { /* best effort, never undoes the death */ }
  result.reward = E.boost(cfg.survivalReward, mult);
  result.survivorsPaid = paid;
  return { result, notices: await t.finish() };
}

/** Every OTHER survivor collects the reward (halved while bankrupt). Returns how many were paid. */
export async function payMutualReward(deadUid, cfg, mult = 1) {
  if (cfg.survivalReward <= 0) return 0;
  const reward = E.boost(cfg.survivalReward, mult);
  const refs = (await users().get()).docs.map((d) => d.ref).filter((r) => r.id !== deadUid);
  if (!refs.length) return 0;
  return db.runTransaction(async (tx) => {
    const snaps = [];
    for (const r of refs) snaps.push(await tx.get(r));
    let paid = 0;
    for (const s of snaps) {
      const u = mapUser(s);
      if (!u) continue;
      const amount = E.payoutFor(u.pd.bankruptcyLevel, reward);
      if (amount <= 0) continue;
      tx.update(s.ref, balanceUpdates(u.pd, u.pd.coins + amount));
      paid++;
    }
    return paid;
  });
}

// ================================================================ daily rations

export async function claimDaily(uid) {
  const t = new Turn();
  const cfg = (await readGlobal()).economy;
  const now = clock();
  const ref = userRef(uid);
  const r = await db.runTransaction(async (tx) => {
    const u = mapUser(await tx.get(ref));
    if (!u) fail("NOT_FOUND", "Survivor record not found.");
    const d = u.pd;
    if (!E.canClaimDaily(d.lastDailyClaim, now)) return { claimed: false };
    const amount = d.dailyUpgradeOwned ? cfg.dailyUpgraded : cfg.dailyBase;
    const survived = d.lastDailyClaim > 0 && d.lastDeathAt < d.lastDailyClaim;
    const bonusXp = survived ? cfg.xp.survivalDay : 0;
    const xp = bonusXp > 0 ? E.addXp(d.xp, d.level, bonusXp, cfg.xp) : null;
    const coins = d.coins + amount;
    const updates = { ...balanceUpdates(d, coins), "playerData.lastDailyClaim": now, "playerData.survivalStreak": survived ? d.survivalStreak + 1 : 0 };
    if (xp) { updates["playerData.xp"] = xp.xp; updates["playerData.level"] = xp.level; }
    tx.update(ref, updates);
    return { claimed: true, amount, newBalance: coins, upgraded: d.dailyUpgradeOwned, survivalBonusXp: bonusXp, xp, streak: survived ? d.survivalStreak + 1 : 0 };
  });
  if (!r.claimed) fail("ALREADY_CLAIMED", "Today's rations are already claimed.");
  await t.xp(r.xp);
  await t.week("rations");
  if (r.survivalBonusXp > 0) await t.week("survivedDays");
  return { result: r, notices: await t.finish() };
}

// ================================================================ black market

export async function buyItem(uid, itemId, targetUid = null, sector = null) {
  const t = new Turn();
  const item = C.shopItem(itemId) || fail("UNKNOWN_ITEM", "That item doesn't exist.");
  const g = await readGlobal();
  if (g.lockdownActive) fail("LOCKDOWN", "The Black Market is frozen: Dead-Fest is in lockdown.");
  if (!g.marketEnabled) fail("MARKET_OFF", "The Black Market is closed by an admin.");
  if (item.id === "revive" && !g.reviveEnabled) fail("DISABLED", "Revives are disabled by an admin.");
  const cfg = g.economy;
  if (C.isCurse(item) && (!targetUid || targetUid === uid)) fail("TARGET_MISSING", "Choose another survivor to curse.");
  if (sector && !g.games.includes(sector)) fail("BAD_SECTOR", "That sector doesn't exist.");
  const price = C.priceOf(item, cfg, clock());
  const buyerRef = userRef(uid);
  const targetRef = targetUid ? userRef(targetUid) : null;
  const res = await db.runTransaction(async (tx) => {
    const buyer = mapUser(await tx.get(buyerRef));
    const target = C.isCurse(item) ? mapUser(await tx.get(targetRef)) : null;
    if (!buyer || (C.isCurse(item) && !target)) return { outcome: "TARGET_MISSING" };
    const d = buyer.pd;
    if (!C.itemEnabled(item, cfg)) return { outcome: "DISABLED" };
    if ((item.id === "shield" && d.shield) || (item.id === "lucky_coin" && d.luckyCoin) || (item.id === "insurance" && d.insurance) || (item.id === "ration_upgrade" && d.dailyUpgradeOwned)) return { outcome: "ALREADY_ACTIVE" };
    if (C.isInsulation(item)) {
      if (d.insulationTier >= item.tier) return { outcome: "ALREADY_ACTIVE" };
      if (d.insulationTier !== item.requiresTier) return { outcome: "TIER_LOCKED" };
    }
    let worst = null;
    if (item.id === "revive") {
      worst = Object.entries(d.games).filter(([, s]) => s.deaths > 0).sort((a, b) => b[1].deaths - a[1].deaths)[0];
      if (!worst) return { outcome: "NO_DEATHS" };
    }
    if (d.coins < price) return { outcome: "INSUFFICIENT_FUNDS" };
    const xp = E.addXp(d.xp, d.level, cfg.xp.purchase, cfg.xp);
    const charge = (extra = {}) => tx.update(buyerRef, { ...balanceUpdates(d, d.coins - price), "playerData.xp": xp.xp, "playerData.level": xp.level, ...extra });
    switch (item.id) {
      case "shield": charge({ "playerData.shield": true }); return { outcome: "APPLIED", xp, buyer };
      case "lucky_coin": charge({ "playerData.luckyCoin": true }); return { outcome: "APPLIED", xp, buyer };
      case "insurance": charge({ "playerData.insurance": true }); return { outcome: "APPLIED", xp, buyer };
      case "ration_upgrade": charge({ "playerData.dailyUpgradeOwned": true }); return { outcome: "APPLIED", xp, buyer };
      case "revive": { charge(); const applied = addDeathsInTx(tx, buyerRef, buyer, worst[0], -1); return { outcome: "APPLIED", sector: worst[0], deathDelta: applied, xp, buyer }; }
      case "curse":
      case "double_curse": {
        const game = sector || Object.keys(target.pd.games)[0] || DEFAULT_GAME;
        charge();
        if (target.pd.shield) { tx.update(targetRef, "playerData.shield", false); return { outcome: "BLOCKED_BY_SHIELD", sector: game, xp, buyer, target }; }
        const applied = addDeathsInTx(tx, targetRef, target, game, item.curseDeaths);
        return { outcome: "APPLIED", sector: game, deathDelta: applied, xp, buyer, target };
      }
      default: charge({ "playerData.insulationTier": item.tier }); return { outcome: "APPLIED", xp, buyer };
    }
  });
  const msgs = {
    INSUFFICIENT_FUNDS: `Not enough coins for ${item.name}.`, ALREADY_ACTIVE: item.oneTime ? `You already own ${item.name}.` : `You already have an active ${item.name.toLowerCase()}.`,
    NO_DEATHS: "No deaths to revive. You're clean!", TARGET_MISSING: "That survivor couldn't be found.", DISABLED: `${item.name} is disabled by an admin.`, TIER_LOCKED: "Buy the previous insulation tier first.",
  };
  if (msgs[res.outcome]) fail(res.outcome, msgs[res.outcome]);
  if (res.deathDelta) await bumpGrandTotal(res.deathDelta);
  const name = res.buyer.handle;
  const where = res.sector ? ` in ${res.sector}` : "";
  const tname = res.target ? res.target.handle : "a survivor";
  let toast, log;
  if (res.outcome === "BLOCKED_BY_SHIELD") {
    toast = `${tname}'s Shield blocked your curse. The Shield is gone now.`;
    log = `${tname}'s Shield blocked a curse from ${name}!`;
    await sendAlert(res.target.uid, "shield_blocked", "Your Shield blocked a curse", `${name} tried to curse you. Your Shield took the hit and is now gone.`);
  } else if (C.isCurse(item)) {
    toast = `Curse landed on ${tname}${where}.`; log = `${name} cursed ${tname} with ${item.logName}${where}!`;
  } else if (item.id === "revive") { toast = `Revived: 1 death removed${where}.`; log = `${name} used a Revive and cheated death${where}.`; }
  else if (item.id === "shield") { toast = "Shield is up. The next curse on you will be blocked."; log = `${name} raised a Shield.`; }
  else if (item.id === "lucky_coin") { toast = "Lucky Coin armed. Your next scratch card coin win is doubled."; log = `${name} bought a Lucky Coin.`; }
  else if (item.id === "insurance") { toast = `Insurance armed: ${cfg.insurancePct}% of your next casualty tax is covered.`; log = `${name} took out an Insurance Policy.`; }
  else if (item.id === "ration_upgrade") { toast = `Ration Upgrade active: ${fmt(cfg.dailyUpgraded)} coins every day.`; log = `${name} upgraded their daily rations.`; }
  else { toast = `WEALTH INSULATION UPGRADED: Tier ${C.roman(item.tier)} active`; log = `${name} upgraded their Wealth Insulation to Tier ${C.roman(item.tier)}`; }
  await logEvent("BLACK_MARKET", log, uid, res.target ? res.target.uid : null);
  await t.xp(res.xp);
  await t.week("purchases");
  if (C.isCurse(item) && res.outcome === "APPLIED") {
    await t.week("curses");
    const label = item.name.charAt(0) + item.name.slice(1).toLowerCase();
    await sendAlert(res.target.uid, "cursed", `You were cursed by ${name}`, `${label}: +${item.curseDeaths} death(s)${where}.`);
    t.events.add("CURSE_LANDED");
  }
  if (res.outcome === "BLOCKED_BY_SHIELD") await grantAchievements(res.target.uid, new Set(["SHIELD_BLOCKED"])).catch(() => {});
  return { result: { outcome: res.outcome, item: item.id, price, sector: res.sector || null, deathDelta: res.deathDelta || 0, xp: res.xp, toast }, notices: await t.finish() };
}

export async function buyTitle(uid, title) {
  const t = new Turn();
  const offer = C.TITLES.find((o) => o.title === title) || fail("UNKNOWN_TITLE", "That title isn't for sale.");
  const g = await readGlobal();
  if (g.lockdownActive) fail("LOCKDOWN", "The Black Market is frozen: Dead-Fest is in lockdown.");
  if (!g.marketEnabled) fail("MARKET_OFF", "The Black Market is closed by an admin.");
  const cfg = g.economy;
  const cost = E.applySale(cfg.flashSale, offer.price, clock());
  const ref = userRef(uid);
  const r = await db.runTransaction(async (tx) => {
    const u = mapUser(await tx.get(ref));
    if (!u) return { outcome: "TARGET_MISSING" };
    if (u.pd.ownedTitles.includes(title)) return { outcome: "ALREADY_ACTIVE" };
    if (u.pd.coins < cost) return { outcome: "INSUFFICIENT_FUNDS" };
    const xp = E.addXp(u.pd.xp, u.pd.level, cfg.xp.purchase, cfg.xp);
    tx.update(ref, { ...balanceUpdates(u.pd, u.pd.coins - cost), "playerData.ownedTitles": FV.arrayUnion(title), "playerData.title": title, "playerData.xp": xp.xp, "playerData.level": xp.level });
    return { outcome: "APPLIED", xp };
  });
  if (r.outcome === "ALREADY_ACTIVE") fail(r.outcome, `You already own ${title}.`);
  if (r.outcome === "INSUFFICIENT_FUNDS") fail(r.outcome, `Not enough coins for ${title}.`);
  if (r.outcome !== "APPLIED") fail(r.outcome, "Purchase failed.");
  await t.xp(r.xp);
  await t.week("purchases");
  return { result: { title, cost, xp: r.xp, toast: `Title unlocked and equipped: ${title}` }, notices: await t.finish() };
}

// ================================================================ scratch cards

/** Picks with the shared weighted RNG, then charges and settles in one transaction (app's scratch). */
export async function scratch(uid, rand = (x) => Math.random() * x) {
  const t = new Turn();
  const g = await readGlobal();
  const cfg = g.economy;
  if (g.lockdownActive) fail("LOCKDOWN", "Scratch Cards are frozen by an administrator.");
  if (!cfg.scratchEnabled) fail("SCRATCH_OFF", "An admin has switched Scratch Cards off for now.");
  const pool = (await db.collection("scratchPrizes").get()).docs.map(mapPrize).filter((p) => p.enabled);
  if (!pool.length) fail("NO_PRIZES", "An admin needs to stock the prize pool first.");
  const prize = pool[E.weightedPick(pool.map((p) => p.weight), rand)];
  const ref = userRef(uid);
  const r = await db.runTransaction(async (tx) => {
    const u = mapUser(await tx.get(ref));
    if (!u) fail("NOT_FOUND", "Survivor record not found.");
    const d = u.pd;
    const cost = Math.max(0, cfg.scratchCost);
    if (d.coins < cost) fail("INSUFFICIENT_FUNDS", `Not enough coins for a scratch card (${fmt(cost)} needed).`);
    let won = 0, converted = false, lucky = false;
    const extra = {};
    if (prize.type === "coins") {
      won = C.prizeCoins(prize);
      // The web version has no Wheel, so the Lucky Coin doubles a scratch coin win instead.
      if (won > 0 && d.luckyCoin) { won *= 2; lucky = true; extra["playerData.luckyCoin"] = false; }
    } else if (prize.type === "shield") {
      if (d.shield) { won = C.priceOf(C.shopItem("shield"), cfg, clock()); converted = true; } else extra["playerData.shield"] = true;
    } else if (prize.type === "lucky_coin") {
      if (d.luckyCoin) { won = C.priceOf(C.shopItem("lucky_coin"), cfg, clock()); converted = true; } else extra["playerData.luckyCoin"] = true;
    }
    const xp = E.addXp(d.xp, d.level, cfg.xp.scratch, cfg.xp);
    tx.update(ref, { ...balanceUpdates(d, d.coins - cost + won), ...extra, "playerData.xp": xp.xp, "playerData.level": xp.level });
    const isItem = prize.type === "shield" || prize.type === "lucky_coin";
    return { prize, outcome: isItem ? "ITEM" : won >= cost && won > 0 ? "WIN" : "LOSS", coinsWon: won, convertedItem: converted, luckyUsed: lucky, cost, xp, name: u.handle };
  });
  await logEvent("BLACK_MARKET", r.convertedItem ? `${r.name} scratched a ${prize.label} they already had and cashed it in for ${fmt(r.coinsWon)} coins.`
    : r.outcome === "ITEM" ? `${r.name} scratched a card and found a ${prize.label}!`
      : r.coinsWon > 0 ? `${r.name} scratched a card and won ${fmt(r.coinsWon)} coins${r.luckyUsed ? " (LUCKY x2)" : ""}!` : `${r.name} scratched a dud.`, uid);
  await t.xp(r.xp);
  if (r.coinsWon >= C.JACKPOT_COINS && !r.convertedItem) t.events.add("JACKPOT");
  if (r.luckyUsed) t.events.add("LUCKY_STRIKE");
  await t.week("scratches");
  delete r.name;
  return { result: r, notices: await t.finish() };
}

// ================================================================ progression

export async function prestige(uid) {
  const t = new Turn();
  const cfg = (await readGlobal()).economy.xp;
  const ref = userRef(uid);
  const count = await db.runTransaction(async (tx) => {
    const u = mapUser(await tx.get(ref));
    if (!u || !E.canPrestige(u.pd.level, cfg)) return null;
    const c = u.pd.prestigeCount + 1;
    tx.update(ref, { "playerData.level": 1, "playerData.xp": 0, "playerData.prestigeCount": c });
    return c;
  });
  if (count == null) fail("NOT_MAX", `Reach level ${cfg.maxLevel} to prestige.`);
  await logEvent("LEVEL_UP", `${await t.myName()} entered PRESTIGE ${count}!`, uid);
  return { result: { prestigeCount: count }, notices: await t.finish() };
}

export async function claimChallenge(uid, id) {
  const t = new Turn();
  const c = C.challenge(id) || fail("UNKNOWN", "That challenge doesn't exist.");
  const cfg = (await readGlobal()).economy;
  const week = C.weekKey(clock());
  const ref = userRef(uid);
  const xp = await db.runTransaction(async (tx) => {
    const u = mapUser(await tx.get(ref));
    if (!u || u.pd.weekKey !== week || u.pd.weeklyClaimed.includes(id) || n(u.pd.weeklyStats[c.metric]) < c.target) return null;
    const r = E.addXp(u.pd.xp, u.pd.level, c.xp, cfg.xp);
    tx.update(ref, { ...balanceUpdates(u.pd, u.pd.coins + c.coins), "playerData.weeklyClaimed": FV.arrayUnion(id), "playerData.xp": r.xp, "playerData.level": r.level });
    return r;
  });
  if (!xp) fail("NOT_READY", "That challenge isn't ready to claim.");
  await logEvent("LEVEL_UP", `${await t.myName()} completed the weekly challenge "${c.title}"!`, uid);
  await t.xp(xp);
  return { result: { coins: c.coins, xp }, notices: await t.finish() };
}

// ================================================================ profile & cosmetics

export async function updateProfile(uid, { avatar, bio, color }) {
  if (!/^#[0-9A-Fa-f]{6}$/.test(String(color || ""))) fail("BAD_COLOUR", "Pick a badge colour.");
  await userRef(uid).update({ "playerData.avatar": String(avatar ?? "").trim() || "☠", "playerData.bio": String(bio ?? "").trim().slice(0, C.MAX_BIO), "playerData.color": color });
  return { result: {}, notices: { levelUps: [], achievements: [], challenges: [] } };
}

export async function equip(uid, field, value) {
  const v = String(value ?? "");
  if (field === "title") await userRef(uid).update({ "playerData.title": v });
  else if (field === "color" || field === "avatarFrame") await userRef(uid).update({ [`playerData.${field}`]: v });
  else fail("BAD_FIELD", "Unknown cosmetic.");
  return { result: { field, value: v }, notices: { levelUps: [], achievements: [], challenges: [] } };
}

/** Handle change through the `usernames` registry, in one transaction (app's changeUsername). */
export async function changeHandle(uid, desired) {
  const name = String(desired ?? "").trim();
  const err = E.handleError(name);
  if (err) fail("INVALID", err);
  const key = name.toLowerCase();
  const out = await db.runTransaction(async (tx) => {
    const u = mapUser(await tx.get(userRef(uid)));
    const currentKey = u && u.username ? u.username.trim().toLowerCase() : null;
    if (currentKey === key) return "SAME";
    if ((await tx.get(db.collection("usernames").doc(key))).exists) return "TAKEN";
    if (currentKey) tx.delete(db.collection("usernames").doc(currentKey));
    tx.set(db.collection("usernames").doc(key), { uid, display: name });
    tx.update(userRef(uid), "username", name);
    return "OK";
  });
  if (out === "SAME") fail("SAME", "That's already your handle.");
  if (out === "TAKEN") fail("TAKEN", `"${name}" is already taken by another survivor.`);
  return { result: { username: name }, notices: { levelUps: [], achievements: [], challenges: [] } };
}

// ================================================================ chat, gallery, alerts, requests

const blobFrom = (b64) => BlobT.fromBase64String(b64);

export async function sendChat(uid, text, image) {
  const t = new Turn();
  const clean = String(text ?? "").trim().slice(0, C.MAX_CHAT);
  if (!clean && !image) fail("EMPTY", "Write a message first.");
  const me = mapUser(await userRef(uid).get());
  const msgRef = db.collection("messages").doc();
  const batch = db.batch();
  const data = { id: msgRef.id, senderUid: uid, senderName: me.handle, senderAvatar: me.pd.avatar || "", senderColor: me.pd.color || "", text: clean, timestamp: TS.now() };
  if (image) {
    const imageId = db.collection("imageBlobs").doc().id;
    batch.set(db.collection("imageBlobs").doc(imageId), { data: blobFrom(image.full), uploaderUid: uid });
    Object.assign(data, { imageId, thumb: blobFrom(image.thumb), imageWidth: image.width, imageHeight: image.height });
  }
  batch.set(msgRef, data);
  await batch.commit();
  t.events.add("CHAT_MESSAGE");
  await t.week("chats");
  return { result: { id: msgRef.id }, notices: await t.finish() };
}

export async function deleteChat(id) {
  const snap = await db.collection("messages").doc(id).get();
  const m = snap.exists ? mapMessage(snap) : null;
  const batch = db.batch().delete(db.collection("messages").doc(id));
  if (m && m.imageId) batch.delete(db.collection("imageBlobs").doc(m.imageId));
  await batch.commit();
  return { result: {}, notices: null };
}

export async function postImage(uid, caption, image) {
  const t = new Turn();
  const me = mapUser(await userRef(uid).get());
  const clean = String(caption ?? "").trim().slice(0, C.MAX_CAPTION);
  const id = db.collection("images").doc().id;
  const full = blobFrom(image.full);
  await db.batch()
    .set(db.collection("imageBlobs").doc(id), { data: full, uploaderUid: uid })
    .set(db.collection("images").doc(id), { uploaderUid: uid, uploaderName: me.handle, caption: clean, createdAt: clock(), width: image.width, height: image.height,
      sizeBytes: full.toUint8Array().length, thumb: blobFrom(image.thumb) })
    .commit();
  await logEvent("IMAGES", clean ? `${me.handle} shared an image: "${clean}"` : `${me.handle} shared an image.`, uid);
  t.events.add("IMAGE_SHARED");
  await t.week("images");
  return { result: { id }, notices: await t.finish() };
}

export async function deleteImage(uid, id) {
  const imgRef = db.collection("images").doc(id);
  const snap = await imgRef.get();
  if (!snap.exists) fail("NOT_FOUND", "That image is gone.");
  const img = mapImage(snap);
  try {
    const subs = [...(await imgRef.collection("reactions").get()).docs, ...(await imgRef.collection("comments").get()).docs];
    for (let i = 0; i < subs.length; i += 400) { const b = db.batch(); subs.slice(i, i + 400).forEach((d) => b.delete(d.ref)); await b.commit(); }
  } catch { /* the app carries on too */ }
  await db.batch().delete(imgRef).delete(db.collection("imageBlobs").doc(id)).commit();
  if (img.uploaderUid !== uid) {
    const what = img.caption ? `your image "${img.caption}"` : "one of your images";
    await sendAlert(img.uploaderUid, "image_removed", "Your image was removed", `An admin removed ${what} from the gallery.`);
  }
  return { result: {}, notices: null };
}

/** Full image bytes as a data URL (fetched only when someone opens it). */
export async function imageData(id) {
  const snap = await db.collection("imageBlobs").doc(id).get();
  const b = snap.exists ? snap.get("data") : null;
  return b ? `data:image/jpeg;base64,${b.toBase64()}` : null;
}

export async function reactions(imageId) {
  const snap = await db.collection("images").doc(imageId).collection("reactions").get();
  return Object.fromEntries(snap.docs.filter((d) => d.get("emoji")).map((d) => [d.id, d.get("emoji")]));
}

export async function react(uid, imageId, emoji, current) {
  const t = new Turn();
  const ref = db.collection("images").doc(imageId).collection("reactions").doc(uid);
  const next = current === emoji ? null : emoji;
  if (next == null) await ref.delete();
  else { if (!C.REACTIONS.includes(next)) fail("BAD_REACTION", "Pick one of the reactions."); await ref.set({ emoji: next, createdAt: clock() }); }
  if (current == null && next != null) await t.week("reactions");
  return { result: {}, notices: await t.finish() };
}

export async function comments(imageId) {
  const snap = await db.collection("images").doc(imageId).collection("comments").orderBy("createdAt").limitToLast(100).get();
  return snap.docs.map((d) => { const c = d.data(); return { id: d.id, uid: c.uid || "", name: c.name || "Survivor", avatar: c.avatar || "", text: c.text || "", createdAt: n(c.createdAt) }; });
}

export async function comment(uid, imageId, text) {
  const t = new Turn();
  const clean = String(text ?? "").trim().slice(0, C.MAX_COMMENT);
  if (!clean) fail("EMPTY", "Write a comment first.");
  const me = mapUser(await userRef(uid).get());
  const img = await db.collection("images").doc(imageId).get();
  await db.collection("images").doc(imageId).collection("comments").add({ uid, name: me.handle, avatar: me.pd.avatar || "", text: clean, createdAt: clock() });
  if (img.exists) await sendAlert(img.get("uploaderUid"), "comment", `${me.handle} commented on your image`, clean);
  await t.week("comments");
  return { result: {}, notices: await t.finish() };
}

export async function deleteComment(imageId, commentId) {
  await db.collection("images").doc(imageId).collection("comments").doc(commentId).delete();
  return { result: {}, notices: null };
}

export async function markAlertsRead(uid, ids) {
  if (!ids.length) return;
  const b = db.batch();
  ids.forEach((id) => b.update(userRef(uid).collection("alerts").doc(id), "read", true));
  await b.commit();
}

export async function clearAlerts(uid, ids) {
  for (let i = 0; i < ids.length; i += 400) { const b = db.batch(); ids.slice(i, i + 400).forEach((id) => b.delete(userRef(uid).collection("alerts").doc(id))); await b.commit(); }
}

export async function submitGameRequest(uid, name, coverUrl) {
  const cleaned = String(name ?? "").trim();
  if (cleaned.length < 2) fail("INVALID", "Give the game a name first.");
  if (cleaned.length > 80) fail("INVALID", "That name is too long.");
  const queued = (await db.collection("gameRequests").get()).docs.map(mapRequest);
  const clash = queued.find((r) => r.name.trim().toLowerCase() === cleaned.toLowerCase());
  if (clash) fail("DUPLICATE", clash.status === "approved" ? `"${clash.name}" is already an approved game.` : `"${clash.name}" is already waiting in the queue.`);
  const me = mapUser(await userRef(uid).get());
  await db.collection("gameRequests").add({ name: cleaned, coverUrl: String(coverUrl ?? "").trim(), requestedBy: uid, requestedByName: me.handle, status: "pending", createdAt: clock(), decidedByName: "" });
  return { result: { name: cleaned }, notices: null };
}

// ================================================================ admin

const noNotices = (result = {}) => ({ result, notices: null });

async function setCoinsTx(uid, transform) {
  const ref = userRef(uid);
  return db.runTransaction(async (tx) => {
    const u = mapUser(await tx.get(ref));
    if (!u) fail("NOT_FOUND", "That survivor couldn't be found.");
    const coins = Math.max(0, Math.trunc(transform(u.pd.coins)));
    tx.update(ref, balanceUpdates(u.pd, coins));
    return coins;
  });
}

export async function adjustCoins(uid, delta) {
  const d = Math.trunc(Number(delta));
  if (!Number.isFinite(d) || d === 0) fail("INVALID", "Enter an amount.");
  const coins = await setCoinsTx(uid, (c) => c + d);
  await sendAlert(uid, "admin", "An admin adjusted your coins", `${d >= 0 ? "+" + fmt(d) : "-" + fmt(-d)} coins.`);
  await grantAchievements(uid).catch(() => {});
  return noNotices({ coins });
}

export async function setCoins(uid, value) {
  const c = Math.trunc(Number(value));
  if (!Number.isFinite(c) || c < 0) fail("INVALID", "Enter a balance of 0 or more.");
  await setCoinsTx(uid, () => c);
  await sendAlert(uid, "admin", "An admin set your coins", `Your balance is now ${fmt(c)} coins.`);
  await grantAchievements(uid).catch(() => {});
  return noNotices({ coins: c });
}

export async function removeDeath(uid, game) {
  const ref = userRef(uid);
  const applied = await db.runTransaction(async (tx) => {
    const u = mapUser(await tx.get(ref));
    if (!u) fail("NOT_FOUND", "That survivor couldn't be found.");
    return addDeathsInTx(tx, ref, u, game, -1);
  });
  if (!applied) fail("NO_DEATHS", "This survivor has no deaths in that sector.");
  await bumpGrandTotal(applied);
  await sendAlert(uid, "admin", "A death was removed", `An admin removed one of your deaths in ${game}.`);
  return noNotices({ applied });
}

/** The app's "Clear penalties": leftover penalty spins and bankruptcy, from the live balance. */
export async function clearPenalties(uid) {
  const ref = userRef(uid);
  await db.runTransaction(async (tx) => {
    const u = mapUser(await tx.get(ref));
    if (!u) fail("NOT_FOUND", "That survivor couldn't be found.");
    tx.update(ref, { "playerData.pendingSpins": 0, "playerData.bankruptcyLevel": u.pd.coins > 0 ? 0 : 1 });
  });
  await sendAlert(uid, "admin", "Penalties cleared", "An admin cleared your bankruptcy penalties.");
  return noNotices();
}

export async function setAdmin(uid, on) {
  if (uid === currentUid() && !on) fail("SELF", "You can't revoke your own admin rights.");
  await userRef(uid).update({ admin: !!on });
  return noNotices({ admin: !!on });
}

/** Admin settings, field by field, with the app admin panel's limits. */
export async function updateGlobal(patch) {
  const out = {};
  const bool = (k) => { if (typeof patch[k] !== "boolean") fail("INVALID", `${k} must be on or off.`); out[k] = patch[k]; };
  const int = (k, lo, hi) => { const v = Number(patch[k]); if (!Number.isInteger(v) || v < lo || v > hi) fail("INVALID", `${k} must be a whole number from ${lo} to ${hi}.`); out[k] = v; };
  const str = (k, max) => { if (typeof patch[k] !== "string") fail("INVALID", `${k} must be text.`); out[k] = patch[k].trim().slice(0, max); };
  const list = (k) => { if (!Array.isArray(patch[k])) fail("INVALID", `${k} must be a list.`); out[k] = patch[k].map((s) => String(s).trim()).filter(Boolean); };
  const g = (await globalRef().get()).data() || {};
  for (const k of Object.keys(patch)) {
    switch (k) {
      case "marketEnabled": case "reviveEnabled": case "lockdownActive": case "sectorOverload": case "nextEventEnabled": case "insulationEnabled":
      case "scratchEnabled": case "showFeaturedVideo": case "flashSaleActive": case "forceSpinProtocol": case "forceUpdate": bool(k); break;
      case "multiplier": { const v = Number(patch[k]); if (!Number.isFinite(v) || v < 1 || v > E.OVERLOAD_MAX) fail("INVALID", `The multiplier must be between 1 and ${E.OVERLOAD_MAX}.`); out[k] = v; break; }
      case "overloadEndsAt": case "nextEventStartsAt": case "flashSaleEndsAt": int(k, 0, 8.64e15); break;
      case "dailyBase": case "dailyUpgraded": case "survivalReward": case "scratchCost": case "latestVersionCode": int(k, 0, 1e9); break;
      case "insurancePct": int(k, 0, 100); break;
      case "flashSalePct": int(k, 0, E.FLASH_MAX_PCT); break;
      case "overloadedSector": case "currentSeasonName": case "nextEventName": case "latestVersionName": str(k, 80); break;
      case "nextEventNotes": case "updateNotes": str(k, 1000); break;
      case "featuredVideoUrl": case "updateUrl": str(k, 500); if (out[k] && !/^https?:\/\/\S+$/.test(out[k])) fail("INVALID", "That link isn't valid."); break;
      case "games": case "lockedGames": case "nextEventGames": list(k); break;
      case "shopConfig": {
        const merged = { ...(g.shopConfig || {}) };
        for (const [id, o] of Object.entries(patch.shopConfig || {})) {
          if (!C.shopItem(id)) fail("INVALID", "Unknown shop item.");
          const cur = { ...(merged[id] || {}) };
          if ("enabled" in o) cur.enabled = !!o.enabled;
          if ("price" in o) { const p = Number(o.price); if (!Number.isInteger(p) || p < 0) fail("INVALID", "Price must be 0 or more."); cur.price = p; }
          if ("reductionPct" in o) { const p = Number(o.reductionPct); if (!Number.isInteger(p) || p < 0 || p > 100) fail("INVALID", "Reduction must be 0-100%."); cur.reductionPct = p; }
          merged[id] = cur;
        }
        out.shopConfig = merged;
        break;
      }
      case "xpConfig": {
        const merged = { ...(g.xpConfig || {}) };
        for (const [key, v] of Object.entries(patch.xpConfig || {})) {
          const x = Number(v);
          if (["death", "survivalDay", "purchase", "scratch"].includes(key)) { if (!Number.isInteger(x) || x < 0) fail("INVALID", "XP must be 0 or more."); }
          else if (key === "curveBase" || key === "curveExponent") { if (!(x > 0)) fail("INVALID", "The curve values must be above 0."); }
          else if (key === "maxLevel") { if (!Number.isInteger(x) || x < 2) fail("INVALID", "Max level must be 2 or more."); }
          else fail("INVALID", "Unknown XP setting.");
          merged[key] = x;
        }
        out.xpConfig = merged;
        break;
      }
      default: fail("INVALID", `${k} can't be changed here.`);
    }
  }
  if (out.games) out.lockedGames = (out.lockedGames || g.lockedGames || []).filter((s) => out.games.includes(s));
  await globalRef().set(out, { merge: true });
  return noNotices();
}

/** Renames a sector in the roster and moves every survivor's deaths with it. */
export async function renameSector(from, to) {
  const name = String(to ?? "").trim().slice(0, 80);
  const g = mapGlobal(await globalRef().get());
  if (!name) fail("INVALID", "Give the sector a name.");
  if (g.games.some((s) => s !== from && s.toLowerCase() === name.toLowerCase())) fail("DUPLICATE", `A sector called ${name} already exists.`);
  await globalRef().set({ games: g.games.map((s) => (s === from ? name : s)), lockedGames: g.lockedGames.map((s) => (s === from ? name : s)),
    nextEventGames: g.nextEventGames.map((s) => (s === from ? name : s)), ...(g.overloadedSector === from ? { overloadedSector: name } : {}) }, { merge: true });
  for (const d of (await users().get()).docs) {
    const u = mapUser(d);
    const old = u.pd.games[from];
    if (!old || from === name) continue;
    await db.runTransaction(async (tx) => {
      const fresh = mapUser(await tx.get(d.ref));
      const src = (fresh.pd.games[from] || {}).deaths || 0;
      const dst = (fresh.pd.games[name] || {}).deaths || 0;
      tx.update(d.ref, new FP("playerData", "games", name, "deaths"), src + dst);
      tx.update(d.ref, new FP("playerData", "games", from), FV.delete());
    });
  }
  return noNotices({ name });
}

export async function startFlashSale(pct, minutes) {
  const clean = Math.min(E.FLASH_MAX_PCT, Math.max(1, Math.trunc(Number(pct) || 0)));
  const mins = Math.max(0, Math.trunc(Number(minutes) || 0));
  await globalRef().set({ flashSaleActive: true, flashSalePct: clean, flashSaleEndsAt: mins > 0 ? clock() + mins * 60000 : 0 }, { merge: true });
  await logEvent("BLACK_MARKET", `FLASH SALE: everything in the Black Market is ${clean}% off${mins > 0 ? ` for ${mins} minutes` : ""}!`, currentUid());
  return noNotices({ pct: clean });
}
export async function endFlashSale() { await globalRef().set({ flashSaleActive: false, flashSaleEndsAt: 0 }, { merge: true }); return noNotices(); }

export async function setOverload(sector, multiplier, minutes) {
  const g = mapGlobal(await globalRef().get());
  if (!g.games.includes(sector)) fail("BAD_SECTOR", "Choose a sector.");
  const m = Number(multiplier);
  if (!Number.isFinite(m) || m <= 1 || m > E.OVERLOAD_MAX) fail("INVALID", `The multiplier must be above 1 and at most ${E.OVERLOAD_MAX}.`);
  const mins = Math.max(0, Math.trunc(Number(minutes) || 0));
  await globalRef().set({ sectorOverload: true, overloadedSector: sector, multiplier: m, overloadEndsAt: mins > 0 ? clock() + mins * 60000 : 0 }, { merge: true });
  return noNotices();
}
export async function clearOverload() { await globalRef().set({ sectorOverload: false, overloadedSector: "", overloadEndsAt: 0 }, { merge: true }); return noNotices(); }

/** The Android app's firmware panel: tells phones a new APK is out. */
export async function publishAppUpdate({ versionName, versionCode, url, notes, force }) {
  const code = Math.trunc(Number(versionCode));
  if (!String(versionName || "").trim() || !(code > 0)) fail("INVALID", "Give the version name and number.");
  if (!/^https:\/\/\S+$/.test(String(url || ""))) fail("INVALID", "The download link must start with https://");
  await globalRef().set({ latestVersionName: String(versionName).trim(), latestVersionCode: code, updateUrl: String(url).trim(), updateNotes: String(notes || "").trim(), forceUpdate: !!force }, { merge: true });
  await logEvent("FIRMWARE_UPDATE", `Firmware v${String(versionName).trim()} is now available.`, currentUid());
  return noNotices();
}

export async function broadcast(message) {
  const text = String(message ?? "").trim();
  if (!text) fail("EMPTY", "Write the broadcast first.");
  await logEvent("ADMIN_BROADCAST", text, currentUid());
  return noNotices();
}

export async function saveScratchPrize(p) {
  const label = String(p.label ?? "").trim();
  if (!label) fail("INVALID", "Give the prize a name.");
  const weight = Number(p.weight);
  if (!Number.isFinite(weight) || weight < 0) fail("INVALID", "The weight must be 0 or more.");
  if (!C.PRIZE_TYPES.includes(p.type)) fail("INVALID", "Unknown prize type.");
  const data = { label, weight, value: p.type === "coins" ? String(Math.max(0, Math.trunc(Number(p.value) || 0))) : p.type === "none" ? "0" : "", type: p.type,
    color: /^#[0-9A-Fa-f]{6}$/.test(p.color || "") ? p.color : "#4CE07F", enabled: p.enabled !== false };
  if (p.id) await db.collection("scratchPrizes").doc(p.id).set(data); else await db.collection("scratchPrizes").add(data);
  return noNotices();
}
export async function deleteScratchPrize(id) { await db.collection("scratchPrizes").doc(id).delete(); return noNotices(); }
export async function seedScratchPrizes() {
  const b = db.batch();
  for (const p of C.DEFAULT_SCRATCH_POOL) b.set(db.collection("scratchPrizes").doc(), { label: p.label, weight: p.weight, value: p.value, type: p.type, color: p.color, enabled: true });
  await b.commit();
  return noNotices();
}

export async function setRequestStatus(id, approved) {
  const me = mapUser(await userRef(currentUid()).get());
  await db.collection("gameRequests").doc(id).update({ status: approved ? "approved" : "pending", decidedByName: me ? me.handle : "Admin" });
  if (approved) {
    const r = mapRequest(await db.collection("gameRequests").doc(id).get());
    await sendAlert(r.requestedBy, "game_request", "Game request approved", `"${r.name}" was approved as a candidate sector.`);
  }
  return noNotices();
}
export async function removeRequest(id) { await db.collection("gameRequests").doc(id).delete(); return noNotices(); }

/** Seals the season (app's createArchive): snapshot everyone, then reset coins, deaths and penalties. */
export async function createArchive({ name, notes = "", startedAt = 0, roster = [] }) {
  const title = String(name ?? "").trim();
  if (!title) fail("INVALID", "Name the season first.");
  const all = (await users().get()).docs.map(mapUser).filter(Boolean);
  const g = mapGlobal(await globalRef().get());
  const now = clock();
  const snapshots = all.map((u) => ({
    uid: u.uid, displayName: u.handle, coins: u.pd.coins, totalDeaths: E.totalDeaths(u.pd), gameDeaths: Object.fromEntries(Object.entries(u.pd.games).map(([k, v]) => [k, v.deaths])),
    level: u.pd.level, xp: u.pd.xp, prestigeCount: u.pd.prestigeCount, title: u.pd.title, insulationTier: u.pd.insulationTier, bankruptcyLevel: u.pd.bankruptcyLevel,
    pendingSpins: u.pd.pendingSpins, avatar: u.pd.avatar, avatarFrame: u.pd.avatarFrame, color: u.pd.color,
  }));
  const id = String(now);
  await db.collection("archives").doc(id).set({ id, name: title, timestamp: now, playerSnapshots: snapshots, schemaVersion: 2, startedAt: Math.trunc(Number(startedAt) || 0),
    sectorRoster: roster.length ? roster : g.games, grandTotalAtEnd: g.grandTotal, notes: String(notes ?? "").trim() });
  for (let i = 0; i < all.length; i += 200) {
    const b = db.batch();
    for (const u of all.slice(i, i + 200)) {
      const ref = userRef(u.uid);
      b.update(ref, { "playerData.coins": STARTING_COINS, "playerData.pendingSpins": 0, "playerData.bankruptcyLevel": 0 });
      for (const k of Object.keys(u.pd.games)) b.update(ref, new FP("playerData", "games", k, "deaths"), 0);
    }
    await b.commit();
  }
  return noNotices({ id });
}

export async function restoreArchive(id) {
  const snap = await db.collection("archives").doc(id).get();
  if (!snap.exists) fail("NOT_FOUND", "That archive doesn't exist.");
  const a = mapArchive(snap);
  const b = db.batch();
  for (const s of a.playerSnapshots) {
    if (!s.uid) continue;
    const ref = userRef(s.uid);
    b.update(ref, { "playerData.coins": s.coins || 0, displayName: s.displayName || "" });
    for (const [game, deaths] of Object.entries(s.gameDeaths || {})) b.update(ref, new FP("playerData", "games", game, "deaths"), deaths);
  }
  await b.commit();
  return noNotices();
}

// ================================================================ death evidence (Xbox Death Detector)

/** One page of evidence, newest first. Falls back to filtering here when an index is missing. */
export async function evidencePage({ gameId = "", status = "", statuses = null, subjectUid = "" } = {}, after = null, limit = 24) {
  const col = db.collection("deathEvidence");
  const match = (e) => (!gameId || e.gameId === gameId) && (!status || e.status === status) && (status || !statuses || statuses.includes(e.status)) && (!subjectUid || e.subjectUid === subjectUid);
  try {
    let q = col;
    if (gameId) q = q.where("gameId", "==", gameId);
    if (status) q = q.where("status", "==", status); else if (statuses) q = q.where("status", "in", statuses);
    if (subjectUid) q = q.where("subjectUid", "==", subjectUid);
    q = q.orderBy("detectedAt", "desc");
    if (after) q = q.startAfter(after);
    const snap = await q.limit(limit).get();
    return { items: snap.docs.map(mapEvidence), cursor: snap.docs.at(-1) || after, endReached: snap.size < limit };
  } catch (e) {
    if (!/failed-precondition|index/i.test(String(e.code || e.message))) throw e;
  }
  const items = [];
  let cursor = after, end = false;
  for (let batches = 0; items.length < limit && batches < 40; batches++) {
    let q = col.orderBy("detectedAt", "desc");
    if (cursor) q = q.startAfter(cursor);
    const snap = await q.limit(60).get();
    for (const d of snap.docs) { cursor = d; const ev = mapEvidence(d); if (ev && match(ev)) items.push(ev); if (items.length >= limit) break; }
    if (snap.size < 60) { end = cursor === snap.docs.at(-1); break; }
  }
  return { items, cursor, endReached: end };
}

export async function evidence(id) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(id)) return null;
  return mapEvidence(await db.collection("deathEvidence").doc(id).get());
}
export async function evidenceImage(id) {
  const snap = await db.collection("deathEvidenceBlobs").doc(id).get();
  const b = snap.exists ? snap.get("data") : null;
  return b ? `data:image/jpeg;base64,${b.toBase64()}` : null;
}
export async function evidenceAudit(id) {
  try {
    const snap = await db.collection("deathEvidence").doc(id).collection("audit").orderBy("at", "desc").limit(50).get();
    return snap.docs.map((d) => { const a = d.data(); return { id: d.id, action: a.action || "", actor: a.actor || "", actorName: a.actorName || "", at: n(a.at), note: a.note || "" }; });
  } catch { return []; }
}

/**
 * An admin decision in one transaction (app's moderateEvidence): re-read the record, plan against
 * it, write the record, the death counts and the audit entry together. Coins are never written.
 */
export async function moderateEvidence(id, action) {
  const me = mapUser(await userRef(currentUid()).get());
  const ref = db.collection("deathEvidence").doc(id);
  const out = await db.runTransaction(async (tx) => {
    const ev = mapEvidence(await tx.get(ref));
    if (!ev) return { kind: "refused", problem: "NOT_FOUND" };
    const p = M.plan(ev, action, me.uid, me.handle, clock());
    if (!p.plan) return p;
    const plan = p.plan;
    const players = new Map();
    for (const uid of [...new Set(plan.counts.map((c) => c.uid))]) {
      const s = await tx.get(userRef(uid));
      if (!s.exists) return { kind: "refused", problem: "PLAYER_MISSING" };
      players.set(uid, mapUser(s));
    }
    for (const c of M.newDeathCounts(plan.counts, (uid, sector) => (players.get(uid).pd.games[sector] || {}).deaths || 0)) {
      tx.update(userRef(c.uid), new FP("playerData", "games", c.sector, "deaths"), c.value);
    }
    tx.update(ref, plan.fields);
    tx.set(ref.collection("audit").doc(String(plan.at)), { action: plan.auditAction, actor: me.uid, actorName: me.handle.slice(0, M.MAX_LABEL), at: plan.at, note: String(plan.note).slice(0, 300), changes: plan.changes });
    const net = plan.counts.reduce((a, c) => a + c.delta, 0);
    const last = plan.counts.at(-1);
    return { kind: "applied", action: plan.auditAction, deathsDelta: net, subjectUid: last ? last.uid : ev.subjectUid, sector: last ? last.sector : ev.countedSector, gameId: ev.gameId };
  });
  if (out.kind === "applied") {
    await bumpGrandTotal(out.deathsDelta);
    if (out.deathsDelta !== 0 && out.subjectUid && out.subjectUid !== me.uid) {
      await sendAlert(out.subjectUid, "admin", out.deathsDelta > 0 ? "A detected death was counted" : "A detected death was taken off", `${C.deathGameName(out.gameId)} · ${out.sector}`);
    }
  } else out.text = M.PROBLEM_TEXT[out.problem] || out.problem;
  return noNotices(out);
}

/** Permanent deletion of an uncounted record; the audit history stays, with a final entry. */
export async function deleteEvidence(id) {
  const ev = await evidence(id);
  if (ev && ev.counted) fail("COUNTED", "Take it off the count (Not verified) before deleting it.");
  const me = mapUser(await userRef(currentUid()).get());
  const at = clock();
  await db.batch().delete(db.collection("deathEvidence").doc(id)).delete(db.collection("deathEvidenceBlobs").doc(id))
    .set(db.collection("deathEvidence").doc(id).collection("audit").doc(String(at)), { action: "deleted", actor: me.uid, actorName: me.handle.slice(0, M.MAX_LABEL), at, note: "", changes: {} })
    .commit();
  return noNotices();
}

// ================================================================ admin dashboard reads

export async function eventsSince(sinceMs) {
  const snap = await db.collection("eventLog").where("timestamp", ">=", TS.fromMillis(sinceMs)).orderBy("timestamp", "desc").get();
  return snap.docs.map(mapEvent);
}

/** One survivor's recent feed lines (newest first), for the admin's player page. */
export async function userEvents(uid, max = 60) {
  const snap = await db.collection("eventLog").where("userUid", "==", uid).limit(400).get();
  return snap.docs.map(mapEvent).sort((a, b) => b.timestamp - a.timestamp).slice(0, max);
}

/** Admin: sends a survivor a personal message (it lands in their Alerts, on the web and in the app). */
export async function adminMessage(uid, title, body) {
  const t = String(title ?? "").trim(), b = String(body ?? "").trim();
  if (!t) fail("INVALID", "Give the message a title.");
  if (!b) fail("INVALID", "Write the message.");
  if (t.length > 120 || b.length > 400) fail("INVALID", "Keep the title under 120 characters and the message under 400.");
  if (uid === currentUid()) fail("INVALID", "That's you.");
  const to = mapUser(await userRef(uid).get());
  if (!to) fail("NOT_FOUND", "That survivor no longer exists.");
  const me = mapUser(await userRef(currentUid()).get());
  await userRef(uid).collection("alerts").add({ type: "admin", title: t, body: b, fromUid: currentUid(), fromName: (me ? me.handle : "").slice(0, 40), createdAt: clock(), read: false });
  return {};
}

const EDITABLE = {
  displayName: (v) => { const s = String(v ?? "").trim(); if (!s || s.length > 40) fail("INVALID", "A display name needs 1 to 40 characters."); return ["displayName", s]; },
  level: (v) => { const n = Math.trunc(Number(v)); if (!Number.isFinite(n) || n < 1 || n > 1000) fail("INVALID", "Level must be 1 or more."); return ["playerData.level", n]; },
  xp: (v) => { const n = Math.trunc(Number(v)); if (!Number.isFinite(n) || n < 0) fail("INVALID", "XP must be 0 or more."); return ["playerData.xp", n]; },
  shield: (v) => ["playerData.shield", v === true],
  luckyCoin: (v) => ["playerData.luckyCoin", v === true],
  insurance: (v) => ["playerData.insurance", v === true],
  dailyUpgradeOwned: (v) => ["playerData.dailyUpgradeOwned", v === true],
  insulationTier: (v) => { const n = Math.trunc(Number(v)); if (!Number.isFinite(n) || n < 0 || n > 4) fail("INVALID", "Insulation tier is 0 to 4."); return ["playerData.insulationTier", n]; },
  title: (v) => { const s = String(v ?? "").trim(); if (!s || s.length > 40) fail("INVALID", "A title needs 1 to 40 characters."); return ["playerData.title", s]; },
  bio: (v) => { const s = String(v ?? ""); if (s.length > 200) fail("INVALID", "Bio is up to 200 characters."); return ["playerData.bio", s]; },
  survivalStreak: (v) => { const n = Math.trunc(Number(v)); if (!Number.isFinite(n) || n < 0) fail("INVALID", "Streak must be 0 or more."); return ["playerData.survivalStreak", n]; },
};
/** Admin: changes a survivor's profile fields (only the ones listed above, each checked). */
export async function adminPatchUser(uid, patch = {}) {
  const update = {};
  for (const [k, v] of Object.entries(patch)) {
    if (!EDITABLE[k]) fail("INVALID", `${k} can't be edited here.`);
    const [field, value] = EDITABLE[k](v);
    update[field] = value;
  }
  if (!Object.keys(update).length) return {};
  await userRef(uid).update(update);
  return {};
}

// ================================================================ keeping the own profile tidy

/**
 * What the app does whenever your own profile changes: remember bankruptcy, sample today's balance
 * for Personal Stats (keeping 60 days), and unlock profile-driven achievements.
 */
let lastSample = "";
export async function onOwnProfile(u) {
  const d = u.pd;
  if (d.bankruptcyLevel >= 1 && !d.everBankrupt) await userRef(u.uid).update({ "playerData.everBankrupt": true }).catch(() => {});
  const today = E.dayKey(clock());
  const key = `${today}:${d.coins}`;
  if (d.coinHistory[today] !== d.coins && lastSample !== key) {
    lastSample = key;
    const b = db.batch();
    const ref = userRef(u.uid);
    b.update(ref, new FP("playerData", "coinHistory", today), d.coins);
    for (const old of E.keysToPrune([...Object.keys(d.coinHistory), today])) b.update(ref, new FP("playerData", "coinHistory", old), FV.delete());
    await b.commit().catch(() => {});
  }
  return grantAchievements(u.uid).catch(() => []);
}
