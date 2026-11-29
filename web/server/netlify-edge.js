/*
 * The door in front of every page when the site is on Netlify (netlify/edge-functions/guard.mjs
 * wires it up): new browsers get a device id cookie, and banned addresses and devices get the
 * "Access blocked" page instead of the site. The ban list is re-read at most every 30 seconds.
 * If storage can't be reached the site stays open (a ban never locks out everybody by accident).
 */
import { deviceFromCookie, newDeviceId, deviceCookie, blockedReason, blockedPage } from "./guard-core.js";

export function makeEdgeHandler({ loadBans, ttl = 30000, now = () => Date.now() }) {
  let cache = { at: -Infinity, bans: null };
  return async (request, context) => {
    if (now() - cache.at > ttl) {
      let bans = cache.bans;
      try { bans = await loadBans(); } catch { /* keep the last list */ }
      cache = { at: now(), bans };
    }
    const device = deviceFromCookie(request.headers.get("cookie"));
    const why = blockedReason(cache.bans, context.ip, device);
    if (why) return new Response(blockedPage(why), { status: 403, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
    const res = await context.next();
    if (!device) res.headers.append("Set-Cookie", deviceCookie(newDeviceId()));
    return res;
  };
}
