// Netlify Edge Function: device cookie + IP/device bans in front of the pages. Logic: server/netlify-edge.js.
import { getStore } from "@netlify/blobs";
import { makeEdgeHandler } from "../../server/netlify-edge.js";

export default makeEdgeHandler({ loadBans: () => getStore("deadfest-guard").get("bans", { type: "json" }) });

export const config = {
  path: "/*",
  excludedPath: ["/api/*", "/healthz", "/vendor/*", "/fonts/*", "/*.png", "/*.svg", "/*.woff2", "/*.webmanifest"],
};
