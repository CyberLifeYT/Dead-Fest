/*
 * The phone server's door: IP and device bans, and a short "seen from" log so an admin can tell
 * which address and device each survivor used. The rules themselves are in guard-core.js, shared
 * with the Netlify version (netlify/); this file adds the phone's storage (data/guard.json).
 *
 * What this can and can't do: the game's data goes straight from each browser to Firebase, so a
 * ban here stops the website from loading for that address or device. It does NOT reach the
 * Android app, and somebody can change their IP (mobile data, a VPN) or clear their cookies to get
 * a new device. The account ban (Firestore rules, `bans/{uid}`) is the one that holds everywhere.
 */
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { SEEN_USERS, deviceFromCookie, newDeviceId, deviceCookieInsecure, blockedReason, blockedPage, verifyIdToken, bearer, recordVisit, applyBan, removeBan } from "./guard-core.js";

export { cleanInfo, describeAgent } from "./guard-core.js";

const LOOPBACK = /^(127\.|::1$|localhost$)/;

export function createGuard({ dataDir, firestoreEmulator = process.env.FIRESTORE_EMULATOR_HOST || "", fetchImpl = fetch } = {}) {
  const file = join(dataDir, "guard.json");
  let state = { ips: {}, devices: {}, seen: {} };
  try { if (existsSync(file)) state = { ...state, ...JSON.parse(readFileSync(file, "utf8")) }; } catch (e) { console.error("[deadfest] guard.json unreadable, starting empty:", e.message); }
  let saveTimer = null;
  const save = (now = false) => {
    const write = () => {
      saveTimer = null;
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(file + ".tmp", JSON.stringify(state, null, 1));
      renameSync(file + ".tmp", file);
    };
    if (now) { clearTimeout(saveTimer); write(); } else if (!saveTimer) saveTimer = setTimeout(write, 2000);
  };

  const firestoreBase = firestoreEmulator ? `http://${firestoreEmulator}/v1` : "https://firestore.googleapis.com/v1";
  const tokens = new Map();

  /** The visitor's address. Proxy headers count only when the proxy runs on the phone itself (cloudflared). */
  function clientIp(req) {
    let ip = String(req.socket.remoteAddress || "").replace(/^::ffff:/, "");
    if (LOOPBACK.test(ip)) {
      const fwd = req.headers["cf-connecting-ip"] || String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
      if (fwd) ip = String(fwd).trim();
    }
    return ip;
  }

  /** Runs first on every request: gives new browsers a device id, and turns banned ones away. */
  function check(req, res) {
    let device = deviceFromCookie(req.headers.cookie);
    if (!device) {
      device = newDeviceId();
      res.setHeader("Set-Cookie", deviceCookieInsecure(device));
    }
    const ip = clientIp(req);
    req.df = { ip, device };
    const why = blockedReason(state, ip, device);
    if (!why || new URL(req.url, "http://x").pathname === "/healthz") return true;
    res.writeHead(403, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(blockedPage(why));
    return false;
  }

  /**
   * Who sent this request, proven by Firebase. `fresh` skips the short cache, so admin rights are
   * checked as they are right now.
   */
  async function whoIs(req, { fresh = false } = {}) {
    const token = bearer(req.headers.authorization);
    if (!token) return null;
    const key = createHash("sha256").update(token).digest("hex");
    const hit = tokens.get(key);
    if (!fresh && hit && hit.until > Date.now()) return hit.user;
    const user = await verifyIdToken(token, { fetchImpl, firestoreBase });
    if (!user) return null;
    if (tokens.size > 1000) tokens.clear();
    tokens.set(key, { user, until: Math.min(Date.now() + 5 * 60000, user.exp ? user.exp * 1000 : Infinity) });
    return user;
  }

  /** Notes a signed-in survivor's visit (see recordVisit). */
  function seen(user, req, info = {}) {
    state.seen[user.uid] = recordVisit(state.seen[user.uid], user, { ip: req.df.ip, device: req.df.device, ua: req.headers["user-agent"] }, info);
    const uids = Object.keys(state.seen);
    if (uids.length > SEEN_USERS) for (const u of uids.sort((a, b) => state.seen[a].last - state.seen[b].last).slice(0, uids.length - SEEN_USERS)) delete state.seen[u];
    save();
  }

  function ban(kind, value, note, by, req) { applyBan(state, kind, value, note, by, req.df); save(true); }
  function unban(kind, value) { removeBan(state, kind, value); save(true); }
  const snapshot = (req) => ({ ips: state.ips, devices: state.devices, seen: state.seen, you: { ip: req.df.ip, device: req.df.device } });

  return { check, whoIs, seen, ban, unban, snapshot, clientIp, flush: () => save(true) };
}
