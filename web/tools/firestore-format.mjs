// Firestore REST value encoding <-> plain JavaScript, and the manifest both ends check against.

/** Decodes one typed Firestore REST value. Timestamps become epoch ms; bytes become Buffers. */
export function decodeValue(v) {
  if (v == null) return null;
  if ("nullValue" in v) return null;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("stringValue" in v) return v.stringValue;
  if ("timestampValue" in v) return Date.parse(v.timestampValue);
  if ("bytesValue" in v) return Buffer.from(v.bytesValue, "base64");
  if ("referenceValue" in v) return v.referenceValue;
  if ("geoPointValue" in v) return v.geoPointValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(decodeValue);
  if ("mapValue" in v) return decodeFields(v.mapValue.fields || {});
  return null;
}

export function decodeFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) out[k] = decodeValue(v);
  return out;
}

/** Encodes plain JS for the REST API (used to seed the emulator in the round-trip test). */
export function encodeValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "string") return { stringValue: v };
  if (Buffer.isBuffer(v)) return { bytesValue: v.toString("base64") };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encodeValue) } };
  if (typeof v === "object" && v.$timestamp != null) return { timestampValue: new Date(v.$timestamp).toISOString() };
  return { mapValue: { fields: encodeFields(v) } };
}

export function encodeFields(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) out[k] = encodeValue(v);
  return out;
}

/** Every collection the app uses. Sub-collections are listed per parent document. */
export const COLLECTIONS = [
  "users", "usernames", "gameState", "eventLog", "messages", "votes", "archives", "scratchPrizes",
  "levelRewards", "images", "imageBlobs", "gameRequests", "deathEvidence", "deathEvidenceBlobs",
];
export const SUBCOLLECTIONS = { images: ["reactions", "comments"], deathEvidence: ["audit"], users: ["alerts"] };

const sumDeaths = (pd) => Object.values((pd && pd.games) || {}).reduce((a, g) => a + (Number(g && g.deaths) || 0), 0);

/**
 * What must match after the move: document counts, and every survivor's coins, deaths per sector,
 * XP, level, prestige, titles and achievements. Built from the exported documents themselves.
 */
export function buildManifest(collections) {
  const count = (path) => (collections[path] || []).length;
  const sub = (parent, name) => Object.entries(collections).filter(([p]) => p.startsWith(`${parent}/`) && p.endsWith(`/${name}`)).reduce((a, [, d]) => a + d.length, 0);
  const users = (collections.users || []).map((d) => {
    const f = decodeFields(d.fields);
    const pd = f.playerData || {};
    const games = {};
    for (const [k, g] of Object.entries(pd.games || {})) games[k] = Math.max(0, Math.trunc(Number(g && g.deaths) || 0));
    return {
      uid: d.id, coins: Math.max(0, Math.trunc(Number(pd.coins) || 0)), deaths: games, totalDeaths: sumDeaths(pd),
      xp: Math.trunc(Number(pd.xp) || 0), level: Math.max(1, Math.trunc(Number(pd.level) || 1)), prestigeCount: Math.trunc(Number(pd.prestigeCount) || 0),
      title: pd.title ?? "Survivor", ownedTitles: [...(pd.ownedTitles || [])].sort(), achievements: [...(pd.achievements || [])].sort(),
      bankruptcyLevel: Math.trunc(Number(pd.bankruptcyLevel) || 0), insulationTier: Math.trunc(Number(pd.insulationTier) || 0),
      admin: !!f.admin, username: f.username || "",
    };
  }).sort((a, b) => (a.uid < b.uid ? -1 : 1));
  const global = (collections.gameState || []).find((d) => d.id === "global");
  const imageIds = new Set((collections.images || []).map((d) => d.id));
  const evidenceIds = new Set((collections.deathEvidence || []).map((d) => d.id));
  const chatImageIds = new Set((collections.messages || []).map((d) => decodeFields(d.fields).imageId).filter(Boolean));
  return {
    exportedAt: Date.now(),
    counts: {
      users: count("users"), eventLog: count("eventLog"), messages: count("messages"), votes: count("votes"),
      archives: count("archives"), scratchPrizes: count("scratchPrizes"), levelRewards: count("levelRewards"),
      images: count("images"), imageBlobs: count("imageBlobs"), gameRequests: count("gameRequests"),
      deathEvidence: count("deathEvidence"),
      deathEvidenceBlobs: (collections.deathEvidenceBlobs || []).filter((d) => evidenceIds.has(d.id)).length,
      reactions: sub("images", "reactions"), comments: sub("images", "comments"), audit: Object.entries(collections).filter(([p]) => /^deathEvidence\/[^/]+\/audit$/.test(p) && evidenceIds.has(p.split("/")[1])).reduce((a, [, d]) => a + d.length, 0),
      alerts: sub("users", "alerts"),
      galleryBlobs: (collections.imageBlobs || []).filter((d) => imageIds.has(d.id)).length,
      chatBlobs: (collections.imageBlobs || []).filter((d) => chatImageIds.has(d.id)).length,
    },
    totals: { coins: users.reduce((a, u) => a + u.coins, 0), deaths: users.reduce((a, u) => a + u.totalDeaths, 0) },
    grandTotal: global ? Math.trunc(Number(decodeFields(global.fields).grandTotal) || 0) : 0,
    users,
  };
}
