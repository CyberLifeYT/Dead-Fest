// The client's core: settings, the API, the shared state, live updates and the router.
import { toast, modal, h, btn, fmt } from "./ui.js";
import * as E from "/shared/economy.js";
import * as C from "/shared/catalog.js";
import * as fb from "./fb.js";
export { fb };

// ================================================================ settings (per device)

export const DEFAULT_SETTINGS = {
  theme: "default", density: "comfortable", textSize: "normal", clock24: true,
  perf: undefined, dataSaver: undefined, reduceMotion: false,
  poll: "live", // live | 15 | 30 | 60 | 300 | manual
  notify: { cursed: true, shield_blocked: true, admin: true, comment: true, game_request: true, image_removed: true, chat: true, broadcast: true, levelUps: true, achievements: true },
  systemNotifications: false, vibrate: true, sound: false,
  screens: { homeFeed: true, onlineDots: true, chatImages: true, galleryAutoload: true, confirmPurchases: true, confirmDeath: true, othersTicker: true },
};

function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem("df.settings") || "{}"); } catch { /* private mode */ }
  const s = { ...DEFAULT_SETTINGS, ...saved, notify: { ...DEFAULT_SETTINGS.notify, ...(saved.notify || {}) }, screens: { ...DEFAULT_SETTINGS.screens, ...(saved.screens || {}) } };
  const c = navigator.connection || {};
  s.autoPerf = !!((navigator.deviceMemory && navigator.deviceMemory <= 2) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2));
  s.autoLite = !!(c.saveData || /2g/.test(c.effectiveType || ""));
  return s;
}

export const settings = loadSettings();
export const perfOn = () => (settings.perf === undefined ? settings.autoPerf : settings.perf);
export const liteOn = () => (settings.dataSaver === undefined ? settings.autoLite : settings.dataSaver);

export function saveSettings(patch) {
  Object.assign(settings, patch);
  const { autoPerf, autoLite, ...keep } = settings;
  try { localStorage.setItem("df.settings", JSON.stringify(keep)); } catch { /* private mode */ }
  applySettings();
  live.restart();
  rerender();
}

export function applySettings() {
  const d = document.documentElement;
  d.dataset.theme = settings.theme;
  d.dataset.density = settings.density;
  d.dataset.text = settings.textSize;
  d.classList.toggle("perf", perfOn());
  d.classList.toggle("lite", liteOn());
  d.classList.toggle("calm", !!settings.reduceMotion);
}

/** How often to look for changes: Performance Mode never holds a live connection open. */
export function pollMode() {
  if (settings.poll === "live" && perfOn()) return 30;
  if (settings.poll === "live" && liteOn()) return 60;
  return settings.poll;
}

// ================================================================ API

// ================================================================ actions (Firebase, like the app)

/** Every action a screen can take, by name. Each runs the app's own Firestore writes. */
const ACTIONS = {
  "/api/death": (b) => fb.recordDeath(uid(), b.game),
  "/api/daily": () => fb.claimDaily(uid()),
  "/api/shop/buy": (b) => fb.buyItem(uid(), b.item, b.target || null, b.sector || null),
  "/api/shop/title": (b) => fb.buyTitle(uid(), b.title),
  "/api/scratch": () => fb.scratch(uid()),
  "/api/prestige": () => fb.prestige(uid()),
  "/api/challenges/claim": (b) => fb.claimChallenge(uid(), b.id),
  "/api/profile": (b) => fb.updateProfile(uid(), b),
  "/api/equip": (b) => fb.equip(uid(), b.field, b.value),
  "/api/handle": (b) => fb.changeHandle(uid(), b.name),
  "/api/chat": (b) => fb.sendChat(uid(), b.text, b.image),
  "/api/chat/delete": (b) => fb.deleteChat(b.id),
  "/api/images": (b) => fb.postImage(uid(), b.caption, b.image),
  "/api/images/delete": (b) => fb.deleteImage(uid(), b.id),
  "/api/images/react": (b) => fb.react(uid(), b.id, b.emoji, b.current ?? null),
  "/api/images/comment": (b) => fb.comment(uid(), b.id, b.text),
  "/api/images/comment/delete": (b) => fb.deleteComment(b.id, b.commentId),
  "/api/alerts/read": async () => { await fb.markAlertsRead(uid(), (S.alerts || []).filter((a) => !a.read).map((a) => a.id)); return {}; },
  "/api/alerts/clear": async () => { await fb.clearAlerts(uid(), (S.alerts || []).map((a) => a.id)); return {}; },
  "/api/requests": (b) => fb.submitGameRequest(uid(), b.name, b.coverUrl),
  "/api/admin/coins/adjust": (b) => fb.adjustCoins(b.uid, b.delta),
  "/api/admin/coins/set": (b) => fb.setCoins(b.uid, b.coins),
  "/api/admin/deaths/inject": (b) => fb.recordDeath(b.uid, b.game, { byAdmin: true }),
  "/api/admin/deaths/remove": (b) => fb.removeDeath(b.uid, b.game),
  "/api/admin/penalties/clear": (b) => fb.clearPenalties(b.uid),
  "/api/admin/admin": (b) => fb.setAdmin(b.uid, !!b.admin),
  "/api/admin/global": (b) => fb.updateGlobal(b.patch || {}),
  "/api/admin/sectors/rename": (b) => fb.renameSector(b.from, b.to),
  "/api/admin/flash/start": (b) => fb.startFlashSale(b.pct, b.minutes),
  "/api/admin/flash/end": () => fb.endFlashSale(),
  "/api/admin/overload/set": (b) => fb.setOverload(b.sector, b.multiplier, b.minutes),
  "/api/admin/overload/clear": () => fb.clearOverload(),
  "/api/admin/app-update": (b) => fb.publishAppUpdate(b),
  "/api/admin/broadcast": (b) => fb.broadcast(b.message),
  "/api/admin/scratch/save": (b) => fb.saveScratchPrize(b.prize || {}),
  "/api/admin/scratch/delete": (b) => fb.deleteScratchPrize(b.id),
  "/api/admin/scratch/seed": () => fb.seedScratchPrizes(),
  "/api/admin/requests/status": (b) => fb.setRequestStatus(b.id, !!b.approved),
  "/api/admin/requests/remove": (b) => fb.removeRequest(b.id),
  "/api/admin/archives/create": (b) => fb.createArchive(b),
  "/api/admin/archives/restore": (b) => fb.restoreArchive(b.id),
  "/api/admin/evidence/moderate": (b) => fb.moderateEvidence(b.id, b.action || {}),
  "/api/admin/evidence/delete": (b) => fb.deleteEvidence(b.id),
  "/api/admin/password-reset": async (b) => { await fb.resetPassword(b.email); return {}; },
  "/api/admin/accounts/create": (b) => fb.adminCreateAccount(b),
  "/api/admin/user/patch": (b) => fb.adminPatchUser(b.uid, b.patch),
  "/api/admin/message": (b) => fb.adminMessage(b.uid, b.title, b.body),
  "/api/admin/accounts/ban": (b) => fb.banAccount(b.uid, b.reason),
  "/api/admin/accounts/unban": (b) => fb.unbanAccount(b.uid),
  "/api/admin/accounts/delete": (b) => fb.deleteAccount(b.uid, b),
};
const uid = () => (S.me ? S.me.uid : fb.currentUid());

function friendly(e) {
  const c = String((e && e.code) || "");
  if (/permission-denied/.test(c)) return "The server refused that (permission denied). If you're an admin, check the Firestore rules are published.";
  if (/unavailable|network/.test(c)) return "You're offline. Try again when you're back online.";
  return (e && e.message) || "Something went wrong.";
}

/**
 * Runs an action and shows what happened: toasts, level-ups, achievements, finished challenges.
 * Returns the result, or null when it failed (the error is shown).
 */
export async function act(path, body = {}, { success, quiet = false } = {}) {
  const run = ACTIONS[path];
  if (!run) throw new Error(`Unknown action ${path}`);
  if (path.startsWith("/api/admin/") && !(S.me && S.me.admin)) { toast("Admins only.", { tone: "ember" }); return null; }
  try {
    const out = (await run(body)) || {};
    const result = "result" in out ? out.result : out;
    if (success) toast(typeof success === "function" ? success(result, out) : success, { tone: "toxic" });
    showNotices(out.notices);
    if (pollMode() !== "live") await refresh(["users", "global"]);
    return result ?? {};
  } catch (e) {
    if (!quiet) toast(friendly(e), { tone: "ember", title: "Couldn't do that" });
    return null;
  }
}

function showNotices(n) {
  if (!n) return;
  for (const c of n.challenges || []) notify("challenge", `Challenge complete: ${c.title}. Claim your reward in Weekly Challenges.`, { title: "Challenge", tone: "toxic" });
  for (const a of n.achievements || []) if (settings.notify.achievements) notify("achievement", a.description, { title: `Achievement: ${a.title}`, tone: "amber" });
  const lv = (n.levelUps || []).at(-1);
  if (lv && settings.notify.levelUps) {
    modal((close) => h("div", { style: { textAlign: "center" } },
      h("div.kicker.ember", "Level up"), h("div.num", { style: { fontSize: "56px" } }, `LV ${lv.level}`),
      lv.rewards.length ? h("div", h("p.muted", "Unlocked:"), lv.rewards.map((r) => h("div.pill.prestige", { style: { margin: "3px" } }, r.label))) : h("p.muted", "Keep surviving."),
      h("div.actions", { style: { justifyContent: "center" } }, btn("Nice", close, "primary"))));
  }
}

// ================================================================ notifications

/** An in-app toast, plus a system notification when the tab is in the background (where the browser allows it). */
export function notify(kind, text, { title = "", tone = "plasma" } = {}) {
  toast(text, { title, tone });
  if (settings.vibrate && navigator.vibrate && !perfOn() && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(40);
  if (settings.systemNotifications && document.hidden && "Notification" in window && Notification.permission === "granted") {
    try { new Notification(title || "Dead-Fest", { body: text, icon: "/icon.png", tag: kind }); } catch { /* not allowed here */ }
  }
}

// ================================================================ state

export const S = {
  me: null, users: [], global: null, prizes: [], scratch: null, rewards: null, unread: 0,
  feed: null, chat: null, images: null, alerts: null, archives: null, requests: null, latestChat: null,
  online: navigator.onLine, connected: true,
};
export const now = () => Date.now();
export const userById = (id) => S.users.find((u) => u.uid === id) || (S.me && S.me.uid === id ? S.me : null);
export const cfg = () => (S.global ? S.global.economy : E.economyFrom({}));

/**
 * What each piece of state reads. Live mode keeps a Firestore listener on each one the open screen
 * needs; Performance Mode and data saver read them on a timer instead, and only for that screen.
 */
const SOURCES = {
  users: () => fb.firestore().collection("users").orderBy("playerData.coins", "desc"),
  global: () => fb.firestore().collection("gameState").doc("global"),
  feed: () => fb.firestore().collection("eventLog").orderBy("timestamp", "desc").limit(liteOn() ? 25 : 50),
  chat: () => fb.firestore().collection("messages").orderBy("timestamp", "desc").limit(liteOn() ? 30 : 100),
  latestChat: () => fb.firestore().collection("messages").orderBy("timestamp", "desc").limit(1),
  images: () => fb.firestore().collection("images").orderBy("createdAt", "desc").limit(liteOn() ? 40 : 120),
  alerts: () => fb.firestore().collection("users").doc(uid()).collection("alerts").orderBy("createdAt", "desc").limit(50),
  archives: () => fb.firestore().collection("archives").orderBy("timestamp", "desc"),
  scratch: () => fb.firestore().collection("scratchPrizes"),
  rewards: () => fb.firestore().collection("levelRewards"),
  requests: () => fb.firestore().collection("gameRequests").orderBy("createdAt", "desc"),
};
/** Always kept fresh, whatever the screen: survivors, settings, your alerts and the newest chat line. */
const ALWAYS = ["users", "global", "alerts", "latestChat"];

function apply(name, snap) {
  switch (name) {
    case "users": {
      S.users = snap.docs.map(fb.mapUser).filter(Boolean);
      const mine = S.users.find((u) => u.uid === uid());
      if (mine) { S.me = mine; ownProfileChanged(mine); }
      break;
    }
    case "global": S.global = fb.mapGlobal(snap); break;
    case "feed": S.feed = snap.docs.map(fb.mapEvent); feedPing(); break;
    case "chat": S.chat = snap.docs.map(fb.mapMessage).reverse(); break;
    case "latestChat": S.latestChat = snap.docs.length ? fb.mapMessage(snap.docs[0]) : null; chatPing(); break;
    case "images": S.images = snap.docs.map(fb.mapImage); break;
    case "alerts": {
      const before = S.alerts;
      S.alerts = snap.docs.map(fb.mapAlert);
      S.unread = S.alerts.filter((a) => !a.read).length;
      alertPing(before);
      break;
    }
    case "archives": S.archives = snap.docs.map(fb.mapArchive); break;
    case "scratch": S.prizes = S.scratch = snap.docs.map(fb.mapPrize).sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase())); break;
    case "rewards": { const list = snap.docs.map(fb.mapReward).filter(Boolean).sort((a, b) => a.level - b.level); S.rewards = list.length ? list : C.DEFAULT_LEVEL_REWARDS.map((r) => ({ ...r })); break; }
    case "requests": S.requests = snap.docs.map(fb.mapRequest); break;
  }
}

/** One fresh read of each named source (polling, and first loads). */
export async function refresh(names) {
  const list = [...new Set(names.map((x) => (x === "me" ? "users" : x)))].filter((x) => SOURCES[x]);
  await Promise.all(list.map(async (name) => {
    try { apply(name, await SOURCES[name]().get()); S.connected = true; }
    catch (e) { if (/unavailable/.test(String(e.code))) S.connected = false; else console.warn(name, e); }
  }));
}

let lastProfileKey = "";
function ownProfileChanged(me) {
  const key = `${me.pd.coins}:${me.pd.bankruptcyLevel}:${me.pd.level}:${E.totalDeaths(me.pd)}:${me.pd.survivalStreak}:${me.pd.insulationTier}:${me.pd.prestigeCount}`;
  if (key === lastProfileKey) return;
  lastProfileKey = key;
  fb.onOwnProfile(me).then((fresh) => {
    for (const a of fresh || []) if (settings.notify.achievements) notify("achievement", a.description, { title: `Achievement: ${a.title}`, tone: "amber" });
  });
}

let lastChatSeen = Number(localStorage.getItem("df.chatSeen") || 0);
export function markChatSeen() {
  const last = (S.chat || []).at(-1) || S.latestChat;
  if (last) { lastChatSeen = Math.max(lastChatSeen, last.createdAt); try { localStorage.setItem("df.chatSeen", String(lastChatSeen)); } catch { /* fine */ } }
}
export const chatUnread = () => !!(S.latestChat && S.latestChat.senderUid !== uid() && lastChatSeen > 0 && S.latestChat.createdAt > lastChatSeen);
let chatNotified = 0;
function chatPing() {
  const m = S.latestChat;
  if (!m) return;
  if (!lastChatSeen) { lastChatSeen = m.createdAt; return; }
  if (route().name === "chat") { markChatSeen(); return; }
  if (m.senderUid !== uid() && m.createdAt > lastChatSeen && m.createdAt > chatNotified && settings.notify.chat) {
    chatNotified = m.createdAt;
    notify("chat", m.text || "sent a photo", { title: m.senderName });
  }
}
let lastFeedTs = 0;
function feedPing() {
  for (const e of (S.feed || []).slice().reverse()) {
    if (lastFeedTs && e.timestamp > lastFeedTs && ["ADMIN_BROADCAST", "WASTELAND_ALERT", "FIRMWARE_UPDATE"].includes(e.category) && settings.notify.broadcast) {
      notify("broadcast", e.message, { title: "Broadcast", tone: "amber" });
    }
  }
  lastFeedTs = Math.max(lastFeedTs, 0, ...(S.feed || []).map((e) => e.timestamp));
}
function alertPing(before) {
  if (before == null) return; // first load: don't replay the inbox
  const seen = new Set(before.map((a) => a.id));
  for (const a of S.alerts.filter((x) => !x.read && !seen.has(x.id)).slice(0, 3).reverse()) {
    if (settings.notify[a.type] !== false) notify(a.type, a.body, { title: a.title, tone: a.type === "cursed" ? "ember" : "plasma" });
    if (a.type === "shield_blocked") fb.grantAchievements(uid(), new Set(["SHIELD_BLOCKED"])).catch(() => {});
  }
}

// ================================================================ live updates: listeners, polling or manual

export const live = {
  subs: new Map(), timer: null, heartbeat: null,
  /** Starts after sign-in, and again whenever the screen or the settings change. */
  start() {
    if (!uid()) return;
    const mode = pollMode();
    const wanted = new Set([...ALWAYS, ...currentNeeds()]);
    if (mode === "live") {
      clearInterval(this.timer); this.timer = null;
      for (const [name, off] of this.subs) if (!wanted.has(name)) { off(); this.subs.delete(name); }
      for (const name of wanted) {
        if (this.subs.has(name) || !SOURCES[name]) continue;
        this.subs.set(name, SOURCES[name]().onSnapshot((snap) => { S.connected = true; apply(name, snap); rerender({ soft: true }); },
          (e) => {
            console.warn(name, e); S.connected = false; rerender({ soft: true });
            // Banned mid-session: the rules start refusing everything. Reloading shows them why.
            if (/permission-denied/.test(String(e && e.code))) fb.myBan().then((b) => { if (b) location.reload(); });
          }));
      }
    } else {
      for (const off of this.subs.values()) off();
      this.subs.clear();
      clearInterval(this.timer);
      this.timer = mode === "manual" ? null : setInterval(() => this.poll(), Number(mode) * 1000);
    }
    if (!this.heartbeat) {
      const beat = () => { if (!document.hidden && uid()) fb.heartbeat(uid(), true); };
      beat();
      this.heartbeat = setInterval(beat, 60000);
    }
  },
  async poll() {
    if (document.hidden) return;
    await refresh([...ALWAYS, ...currentNeeds()]);
    rerender({ soft: true });
  },
  stop() {
    for (const off of this.subs.values()) off();
    this.subs.clear();
    clearInterval(this.timer);
    clearInterval(this.heartbeat);
    this.heartbeat = null;
  },
  restart() { this.stop(); this.start(); },
};
document.addEventListener("visibilitychange", () => {
  if (!uid()) return;
  fb.heartbeat(uid(), !document.hidden);
  if (!document.hidden && pollMode() !== "live" && pollMode() !== "manual") live.poll();
});
window.addEventListener("online", () => { S.online = true; rerender({ soft: true }); });
window.addEventListener("offline", () => { S.online = false; rerender({ soft: true }); });

// ================================================================ router

const screens = {};
export function registerScreens(map) { Object.assign(screens, map); }

export function route() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  return { name: parts[0] || "home", args: parts.slice(1) };
}
export const go = (path) => { location.hash = `#/${path}`; };
function currentNeeds() { const s = screens[route().name]; return (s && s.needs) || []; }

let renderShell = () => {};
export function setShell(fn) { renderShell = fn; }
let pending = false;
let lastRoute = "";

/**
 * Redraws the open screen. A soft redraw (data changed) waits while someone is typing, so a live
 * update never wipes a half-written message.
 */
export function rerender({ soft = false } = {}) {
  if (soft) {
    const a = document.activeElement;
    if (a && (/TEXTAREA|SELECT/.test(a.tagName) || (a.tagName === "INPUT" && !/^(checkbox|radio|button|submit|range|color|file)$/.test(a.type))) && a.closest("#view")) {
      if (!pending) { pending = true; a.addEventListener("blur", () => { pending = false; rerender({ soft: true }); }, { once: true }); }
      return;
    }
    if (document.querySelector(".scrim")) { renderShell(true); return; }
  }
  renderShell(false);
}

export async function renderRoute(view) {
  const r = route();
  const s = screens[r.name] || screens.home;
  const key = location.hash;
  const fresh = key !== lastRoute;
  lastRoute = key;
  if (fresh) live.start();
  if (fresh && s.needs && s.needs.some((n) => S[n] == null)) {
    view.replaceChildren(h("div.stack", h("div.skel", { style: { height: "48px" } }), h("div.skel", { style: { height: "160px" } }), h("div.skel", { style: { height: "160px" } })));
    await refresh(s.needs.filter((n) => S[n] == null));
    if (location.hash !== key) return;
  }
  const y = fresh ? 0 : window.scrollY;
  try {
    view.replaceChildren(await s.render(r.args));
  } catch (e) {
    console.error(e);
    view.replaceChildren(h("div.card", h("h3", "This screen hit a problem"), h("p.muted", String(e.message || e)), btn("Reload", () => location.reload(), "primary")));
  }
  if (fresh) window.scrollTo(0, 0); else window.scrollTo(0, y);
  if (s.after) s.after(r.args);
}


// ================================================================ shared rules for the screens

export function myGames() { return (S.global && S.global.games) || []; }
export function openSectors() { const g = S.global || {}; return (g.games || []).filter((s) => !(g.lockedGames || []).includes(s)); }
export const isOnline = (u) => !!u.online;
export function standing(u) {
  const b = u.pd.bankruptcyLevel;
  if (b >= 2) return { label: "BANKRUPTCY L2", tone: "ember" };
  if (b >= 1) return { label: "BANKRUPT", tone: "ember" };
  return { label: "SOLVENT", tone: "toxic" };
}
export function recoveryText(u) {
  if (u.pd.bankruptcyLevel < 2) return "";
  return u.pd.pendingSpins > 0
    ? "Bankruptcy Level 2: penalties left over from the Android app are holding it. An admin can clear them."
    : "Bankruptcy Level 2: it ends as soon as your balance is above 0.";
}
export const fmtCoins = (n) => `${fmt(n)}`;
