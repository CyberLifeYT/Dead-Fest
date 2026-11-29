/*
 * The parts of the guard (IP and device bans, the "seen" log) that don't care where they run: the
 * phone server (server/guard.js) and Netlify (netlify/) both use them. No Node-only imports, so
 * Netlify's Edge Functions (Deno) can load this file too.
 */

export const PROJECT = "dead-fest-b4fc2";
export const COOKIE = "df_dev";
export const SEEN_PER_USER = 12;
export const SEEN_USERS = 500;
export const ACTIVE_MS = 180000;
const LOOPBACK = /^(127\.|::1$|localhost$)/;

export const emptyBans = () => ({ ips: {}, devices: {} });

/** The device id from the `df_dev` cookie, or null. */
export function deviceFromCookie(cookieHeader = "") {
  const m = /(?:^|;\s*)df_dev=([A-Za-z0-9_-]{16,64})/.exec(cookieHeader || "");
  return m ? m[1] : null;
}

/** A new random device id (Web Crypto, so it works in Node and in Deno). */
export function newDeviceId() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const deviceCookie = (id) => `${COOKIE}=${id}; Path=/; Max-Age=63072000; SameSite=Lax; HttpOnly; Secure`;
export const deviceCookieInsecure = (id) => `${COOKIE}=${id}; Path=/; Max-Age=63072000; SameSite=Lax; HttpOnly`;

/** Why this visitor is blocked ("address" or "device"), or null. */
export function blockedReason(bans, ip, device) {
  if (!bans) return null;
  if (ip && bans.ips && bans.ips[ip]) return "address";
  if (device && bans.devices && bans.devices[device]) return "device";
  return null;
}

export function blockedPage(why) {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Blocked</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0a0f;color:#f4f2ee;font:16px system-ui,sans-serif;text-align:center;padding:24px">
<div><div style="font-size:42px">⛔</div><h1 style="font-size:20px;letter-spacing:.04em">Access blocked</h1><p style="color:#a3a2b0;max-width:360px">This ${why} has been blocked from Dead-Fest by an admin.</p></div></body>`;
}

function b64urlJson(part) {
  const s = part.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "===".slice((s.length + 3) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

/**
 * Who a Firebase ID token belongs to, proven by Firebase itself: their own profile is read from
 * Firestore with the token, which Firestore only accepts when it's genuine and unexpired.
 */
export async function verifyIdToken(token, { fetchImpl = fetch, firestoreBase = "https://firestore.googleapis.com/v1" } = {}) {
  if (!token) return null;
  let payload;
  try { payload = b64urlJson(String(token).split(".")[1] || ""); } catch { return null; }
  const uid = payload.user_id || payload.sub;
  if (!uid || !/^[A-Za-z0-9_-]{1,128}$/.test(uid) || (payload.exp && payload.exp * 1000 < Date.now())) return null;
  let r;
  try {
    r = await fetchImpl(`${firestoreBase}/projects/${PROJECT}/databases/(default)/documents/users/${uid}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
  } catch { return null; }
  if (!r.ok) return null;
  const f = (await r.json()).fields || {};
  const str = (x) => (x && x.stringValue) || "";
  return { uid, admin: !!(f.admin && f.admin.booleanValue), name: str(f.username).trim() || str(f.displayName).trim() || `SURVIVOR-${uid.slice(0, 4).toUpperCase()}`, email: str(f.email), exp: payload.exp || 0 };
}
export const bearer = (header) => { const m = /^Bearer\s+(\S+)$/.exec(header || ""); return m ? m[1] : null; };

/** Adds one visit to a survivor's "seen" entry (newest first, the last 12 address+browser pairs). */
export function recordVisit(entry, user, { ip, device, ua }, info = {}, now = Date.now()) {
  const e = entry || { name: user.name, email: user.email, visits: [] };
  e.name = user.name; e.email = user.email; e.last = now;
  const agent = String(ua || "").slice(0, 300);
  const clean = cleanInfo(info);
  let visit = e.visits.find((v) => v.ip === ip && v.device === device);
  if (!visit) { visit = { ip, device, first: now, hits: 0 }; e.visits.unshift(visit); }
  Object.assign(visit, { ua: agent, at: now, hits: (visit.hits || 0) + 1, kind: describeAgent(agent), ...clean });
  if (clean.route) { e.route = clean.route; e.routeAt = now; }
  e.visits.sort((a, b) => b.at - a.at).splice(SEEN_PER_USER);
  return e;
}

export class GuardError extends Error { constructor(status, message) { super(message); this.status = status; } }

/** Adds a ban to `bans` after checking it (never the server itself, never the admin's own address or browser). */
export function applyBan(bans, kind, value, note, by, you) {
  const v = String(value || "").trim();
  const list = kind === "ip" ? bans.ips : kind === "device" ? bans.devices : null;
  if (!list) throw new GuardError(400, "Pick an IP address or a device.");
  if (!v || v.length > 80 || !/^[A-Za-z0-9_.:%-]+$/.test(v)) throw new GuardError(400, "That doesn't look like an IP address or device id.");
  if (kind === "ip" && LOOPBACK.test(v)) throw new GuardError(400, "That's the server itself. It can't be banned.");
  if ((kind === "ip" && v === you.ip) || (kind === "device" && v === you.device)) throw new GuardError(400, `That's your own ${kind === "ip" ? "address" : "device"}. Banning it would lock you out.`);
  list[v] = { note: String(note || "").slice(0, 200), at: Date.now(), by: by.name };
  return bans;
}
export function removeBan(bans, kind, value) {
  const list = kind === "ip" ? bans.ips : kind === "device" ? bans.devices : null;
  if (list) delete list[String(value || "")];
  return bans;
}

const str = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max) : "");
const num = (v, max) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v * 10) / 10 : undefined);

/** What a browser told us about itself, kept only when it looks sane. */
export function cleanInfo(i) {
  if (!i || typeof i !== "object") return {};
  const out = {};
  const route = str(i.route, 60);
  if (/^[a-z0-9/_-]*$/i.test(route) && route) out.route = route;
  const screen = str(i.screen, 20);
  if (/^\d{2,5}x\d{2,5}(@[\d.]+)?$/.test(screen)) out.screen = screen;
  for (const k of ["tz", "lang", "net"]) { const v = str(i[k], 40); if (v && /^[\w/+.:-]+$/.test(v)) out[k] = v; }
  const mem = num(i.mem, 1024); if (mem !== undefined) out.mem = mem;
  const cores = num(i.cores, 512); if (cores !== undefined) out.cores = cores;
  if (typeof i.installed === "boolean") out.installed = i.installed;
  if (typeof i.touch === "boolean") out.touch = i.touch;
  return out;
}

/** "Phone · Android 14 · Chrome 130", worked out from the browser's user agent. */
export function describeAgent(ua = "") {
  const type = /Xbox|PlayStation|Nintendo/i.test(ua) ? "Console" : /SmartTV|SMART-TV|Tizen|Web0S|BRAVIA|AFT[A-Z]/i.test(ua) ? "TV"
    : /iPad|Tablet|Android(?!.*Mobile)/i.test(ua) ? "Tablet" : /Mobi|iPhone|iPod|Android/i.test(ua) ? "Phone" : ua ? "PC" : "Unknown";
  let os = "";
  let m;
  if (/Xbox/i.test(ua)) os = "Xbox";
  else if ((m = /Android (\d+(?:\.\d+)?)/.exec(ua))) os = `Android ${m[1]}`;
  else if ((m = /(?:iPhone|CPU) OS (\d+)[_.](\d+)/.exec(ua))) os = `${/iPad/.test(ua) ? "iPadOS" : "iOS"} ${m[1]}.${m[2]}`;
  else if (/Windows NT 10/.test(ua)) os = "Windows 10/11";
  else if ((m = /Windows NT (\d+\.\d+)/.exec(ua))) os = `Windows NT ${m[1]}`;
  else if (/CrOS/.test(ua)) os = "ChromeOS";
  else if ((m = /Mac OS X (\d+)[_.](\d+)/.exec(ua))) os = `macOS ${m[1]}.${m[2]}`;
  else if (/Linux/.test(ua)) os = "Linux";
  const browsers = [[/Edg(?:e|A|iOS)?\/(\d+)/, "Edge"], [/OPR\/(\d+)/, "Opera"], [/SamsungBrowser\/(\d+)/, "Samsung Internet"], [/(?:Firefox|FxiOS)\/(\d+)/, "Firefox"],
    [/CriOS\/(\d+)/, "Chrome"], [/Chrome\/(\d+)/, "Chrome"], [/Version\/(\d+).*Safari/, "Safari"]];
  let browser = "";
  for (const [re, name] of browsers) if ((m = re.exec(ua))) { browser = `${name} ${m[1]}`; break; }
  return { type, os, browser };
}

/** The request-a-game lookup (TheGamesDB, like the app). Offline means "type it in yourself". */
export async function searchGames(query, key, fetchImpl = fetch) {
  const q = String(query).trim();
  if (q.length < 2 || !key) return { results: [], offline: !key };
  const base = "https://api.thegamesdb.net/v1.0";
  try {
    const r = await fetchImpl(`${base}/Games/ByGameName?apikey=${encodeURIComponent(key)}&name=${encodeURIComponent(q)}&fields=game_title,release_date,platform`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return { results: [], offline: true };
    const games = ((await r.json()).data || {}).games || [];
    const list = games.filter((g) => g && g.id && g.game_title).slice(0, 12)
      .map((g) => ({ id: String(g.id), title: g.game_title, releaseDate: g.release_date || null, coverUrl: null }));
    if (list.length) {
      try {
        const ir = await fetchImpl(`${base}/Games/Images?apikey=${encodeURIComponent(key)}&games_id=${list.map((g) => g.id).join(",")}`, { signal: AbortSignal.timeout(8000) });
        if (ir.ok) {
          const root = await ir.json();
          const baseUrl = ((root.include && root.include.boxart && root.include.boxart.base_url) || (root.image && root.image.base_url) || {}).original || "";
          const data = (root.include && root.include.boxart && root.include.boxart.data) || root.data || {};
          for (const g of list) {
            const arts = data[g.id] || [];
            const front = (Array.isArray(arts) ? arts : arts.boxart || []).find((x) => x.side === "front");
            if (front && front.filename) g.coverUrl = front.filename.startsWith("http") ? front.filename : baseUrl + front.filename;
            else if (front && front.url) g.coverUrl = front.url.startsWith("http") ? front.url : baseUrl + front.url;
          }
        }
      } catch { /* covers are optional */ }
    }
    return { results: list, offline: false };
  } catch {
    return { results: [], offline: true };
  }
}

/** The lookup key the Android app ships with (desktop/js/config.js); THEGAMESDB_KEY overrides it. */
export const DEFAULT_GAMESDB_KEY = "c07a0f90c7365d5401fbcc6b0aba5edd9168a1c964874432d7e76565215b818";
