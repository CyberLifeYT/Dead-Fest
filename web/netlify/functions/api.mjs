// Netlify Function: the site's API (/api/* and /healthz). The logic is in server/netlify-api.js.
import { getStore } from "@netlify/blobs";
import { handleApi } from "../../server/netlify-api.js";

export default (req, context) => handleApi(req, {
  ip: context.ip,
  store: getStore({ name: "deadfest-guard", consistency: "strong" }),
  gamesKey: process.env.THEGAMESDB_KEY || undefined,
});

export const config = { path: ["/api/*", "/healthz"] };
