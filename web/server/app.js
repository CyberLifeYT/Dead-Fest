/*
 * The web server on the phone. The game's data lives in the Android app's Firebase project, so this
 * only serves the site itself (and looks games up for the request queue). No framework: node:http.
 */
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, normalize, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createGuard } from "./guard.js";
import { searchGames } from "./guard-core.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PUBLIC = join(ROOT, "public");
const SHARED = join(ROOT, "shared");
const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
  ".png": "image/png", ".woff2": "font/woff2", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8",
};
const FIREBASE = "https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://*.googleapis.com";
const SECURITY_HEADERS = {
  "Content-Security-Policy": `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self'; connect-src 'self' ${FIREBASE} http://127.0.0.1:8080 http://127.0.0.1:9099; frame-src https://www.youtube-nocookie.com https://dead-fest-b4fc2.firebaseapp.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

export function createApp({ config = {}, dataDir = process.env.DF_DATA || join(ROOT, "data"), guard = createGuard({ dataDir }) } = {}) {
  const handler = async (req, res) => {
    const url = new URL(req.url, "http://local");
    try {
      if (!guard.check(req, res)) return;
      if (url.pathname === "/api/seen" && req.method === "POST") {
        const user = await guard.whoIs(req);
        if (!user) throw new HttpError(401, "Sign in first.");
        guard.seen(user, req, await readJson(req).catch(() => ({})));
        return sendJson(res, 200, { ok: true });
      }
      if (url.pathname.startsWith("/api/admin/guard")) {
        const user = await guard.whoIs(req, { fresh: true });
        if (!user || !user.admin) throw new HttpError(403, "Admins only.");
        if (req.method === "GET" && url.pathname === "/api/admin/guard") return sendJson(res, 200, guard.snapshot(req));
        if (req.method === "POST" && url.pathname === "/api/admin/guard/ban") {
          const b = await readJson(req);
          try { guard.ban(b.kind, b.value, b.note, user, req); } catch (e) { throw new HttpError(e.status || 400, e.message); }
          return sendJson(res, 200, guard.snapshot(req));
        }
        if (req.method === "POST" && url.pathname === "/api/admin/guard/unban") {
          const b = await readJson(req);
          guard.unban(b.kind, b.value);
          return sendJson(res, 200, guard.snapshot(req));
        }
        throw new HttpError(404, "Not found");
      }
      if (url.pathname === "/api/games/search" && req.method === "GET") {
        return sendJson(res, 200, await searchGames(url.searchParams.get("q") || "", config.theGamesDbKey));
      }
      if (url.pathname === "/healthz") return sendJson(res, 200, { ok: true });
      if (url.pathname.startsWith("/api/")) throw new HttpError(404, "Not found");
      await serveStatic(req, res, url.pathname);
    } catch (e) {
      if (res.headersSent) { try { res.end(); } catch { /* gone */ } return; }
      if (!(e instanceof HttpError)) console.error("[deadfest]", req.method, url.pathname, e);
      sendJson(res, e instanceof HttpError ? e.status : 500, { ok: false, error: e instanceof HttpError ? e.message : "Something went wrong on the server." });
    }
  };
  const server = createServer(handler);
  server.keepAliveTimeout = 65000;
  return { server, handler, guard };
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) { size += c.length; if (size > 8192) throw new HttpError(413, "Too big."); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch { throw new HttpError(400, "Bad request."); }
}

function sendJson(res, status, body) {
  const buf = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { ...SECURITY_HEADERS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Content-Length": buf.length });
  res.end(buf);
}

const staticCache = new Map();
async function serveStatic(req, res, pathname) {
  if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "Method not allowed");
  let base = PUBLIC, rel = pathname;
  if (pathname.startsWith("/shared/")) { base = SHARED; rel = pathname.slice("/shared".length); }
  if (rel === "/" || !extname(rel)) rel = "/index.html"; // single-page app routes
  const file = normalize(join(base, decodeURIComponent(rel)));
  if (!file.startsWith(base + sep) && file !== base) throw new HttpError(404, "Not found");
  let entry = staticCache.get(file);
  try {
    const st = await stat(file);
    if (!entry || entry.mtime !== st.mtimeMs) {
      const data = await readFile(file);
      entry = { data, mtime: st.mtimeMs, etag: `"${createHash("sha1").update(data).digest("base64url").slice(0, 22)}"` };
      staticCache.set(file, entry);
    }
  } catch { throw new HttpError(404, "Not found"); }
  const ext = extname(file);
  const headers = {
    ...SECURITY_HEADERS, "Content-Type": MIME[ext] || "application/octet-stream", ETag: entry.etag,
    "Cache-Control": ext === ".woff2" || ext === ".png" ? "public, max-age=2592000" : "no-cache",
  };
  if (rel === "/sw.js") headers["Service-Worker-Allowed"] = "/";
  if (req.headers["if-none-match"] === entry.etag) { res.writeHead(304, headers); res.end(); return; }
  headers["Content-Length"] = entry.data.length;
  res.writeHead(200, headers);
  res.end(req.method === "HEAD" ? undefined : entry.data);
}
