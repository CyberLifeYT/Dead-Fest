/*
 * Admin moderation of Xbox death evidence: verify ("count it"), reject ("not verified"), remove,
 * restore and correct. A port of the Android app's domain/DeathModeration.kt (and of the detector's
 * moderation.py). plan() is pure; the server runs it inside one transaction that re-reads the record,
 * so repeating an action is a no-op. Only playerData.games[sector].deaths ever changes on a player,
 * never coins.
 */
import { DEATH_GAMES } from "./catalog.js";

export const PENDING = "pending", VERIFIED = "verified", REJECTED = "rejected", REMOVED = "removed";
export const STATUSES = [PENDING, VERIFIED, REJECTED, REMOVED];
/** What survivors see: everything except soft-deleted records. */
export const VISIBLE = [PENDING, VERIFIED, REJECTED];
export const EVENT_TYPES = ["self", "teammate", "other", "unknown"];
export const MAX_REASON = 200, MAX_LABEL = 40, MAX_SECTOR = 80;

export const PROBLEM_TEXT = {
  ALREADY_VERIFIED: "Already counted.",
  ALREADY_REJECTED: "Already marked not verified.",
  ALREADY_REMOVED: "Already removed.",
  NOT_REMOVED_OR_REJECTED: "Only rejected or removed records can be restored.",
  NOT_PENDING: "Only pending records can be counted. Restore it first.",
  NEED_PLAYER: "Choose whose death this is.",
  NEED_SECTOR: "Choose the sector to count it in.",
  NEED_REASON: "Give a reason.",
  TOO_LONG: "That's too long.",
  BAD_GAME: "Unknown game.",
  BAD_TYPE: "Unknown death type.",
  NOTHING_TO_CHANGE: "Nothing to change.",
  CANNOT_UNLINK_COUNTED: "A counted death must stay linked to a player.",
  NOT_FOUND: "That record doesn't exist.",
  PLAYER_MISSING: "That player no longer exists.",
};

const GAME_IDS = new Set(DEATH_GAMES.map((g) => g.id));
const s = (v) => (v == null ? "" : String(v));

/** Returns { plan } or { kind: "no_change" | "refused", problem }. */
export function plan(ev, action, adminUid, adminName, now) {
  const at = Math.max(now, (ev.updatedAt || 0) + 1);
  const review = { reviewedBy: adminUid, reviewerName: s(adminName).slice(0, MAX_LABEL), reviewedAt: at, updatedAt: at };
  const no = (problem) => ({ kind: "no_change", problem });
  const refuse = (problem) => ({ kind: "refused", problem });
  const changes = (status, subject = ev.subjectUid, sector = ev.countedSector) => {
    const out = { status: [ev.status, status] };
    if (subject !== ev.subjectUid) out.subjectUid = [ev.subjectUid, subject];
    if (sector !== ev.countedSector) out.countedSector = [ev.countedSector, sector];
    return out;
  };
  const make = (fields, counts, auditAction, note, ch) => ({ plan: { fields, counts, auditAction, note, changes: ch, at } });

  switch (action.type) {
    case "verify": {
      if (ev.status === VERIFIED) return no("ALREADY_VERIFIED");
      if (ev.status !== PENDING) return refuse("NOT_PENDING");
      const subject = s(action.subjectUid != null ? action.subjectUid : ev.subjectUid).trim();
      const sector = s(action.sector).trim();
      if (!subject) return refuse("NEED_PLAYER");
      if (!sector) return refuse("NEED_SECTOR");
      if (sector.length > MAX_SECTOR) return refuse("TOO_LONG");
      return make({ ...review, status: VERIFIED, counted: true, countedSector: sector, subjectUid: subject, rejectionReason: "" },
        [{ uid: subject, sector, delta: +1 }], "verified", sector, changes(VERIFIED, subject, sector));
    }
    case "reject":
    case "remove": {
      const target = action.type === "reject" ? REJECTED : REMOVED;
      if (ev.status === target) return no(target === REJECTED ? "ALREADY_REJECTED" : "ALREADY_REMOVED");
      if (target === REJECTED && ev.status === REMOVED) return refuse("ALREADY_REMOVED");
      const why = s(action.reason).trim();
      if (!why) return refuse("NEED_REASON");
      if (why.length > MAX_REASON) return refuse("TOO_LONG");
      const counts = ev.counted ? [{ uid: ev.subjectUid, sector: ev.countedSector, delta: -1 }] : [];
      return make({ ...review, status: target, counted: false, rejectionReason: why }, counts,
        target === REJECTED ? "rejected" : "removed", why, changes(target));
    }
    case "restore": {
      if (ev.status !== REJECTED && ev.status !== REMOVED) return no("NOT_REMOVED_OR_REJECTED");
      const recount = !!s(ev.countedSector).trim() && !!s(ev.subjectUid).trim();
      const status = recount ? VERIFIED : PENDING;
      const counts = recount ? [{ uid: ev.subjectUid, sector: ev.countedSector, delta: +1 }] : [];
      return make({ ...review, status, counted: recount, rejectionReason: "" }, counts, "restored", status, changes(status));
    }
    case "correct": {
      const game = action.gameId != null ? s(action.gameId).trim() : ev.gameId;
      const etype = action.eventType != null ? s(action.eventType).trim() : ev.eventType;
      const label = action.playerLabel != null ? s(action.playerLabel).trim() : ev.playerLabel;
      let subject = action.subjectUid != null ? s(action.subjectUid).trim() : ev.subjectUid;
      const sector = ev.counted ? (action.sector != null ? s(action.sector).trim() : ev.countedSector) : ev.countedSector;
      if (!GAME_IDS.has(game)) return refuse("BAD_GAME");
      if (!EVENT_TYPES.includes(etype)) return refuse("BAD_TYPE");
      if (label.length > MAX_LABEL || sector.length > MAX_SECTOR) return refuse("TOO_LONG");
      if (etype === "self" && !subject && action.subjectUid == null) subject = ev.uid;
      if (ev.counted && !subject) return refuse("CANNOT_UNLINK_COUNTED");
      if (ev.counted && !sector) return refuse("NEED_SECTOR");
      const old = { gameId: ev.gameId, eventType: ev.eventType, playerLabel: ev.playerLabel, subjectUid: ev.subjectUid, countedSector: ev.countedSector };
      const next = { gameId: game, eventType: etype, playerLabel: label, subjectUid: subject, countedSector: sector };
      const changed = {};
      for (const k of Object.keys(next)) if (next[k] !== old[k]) changed[k] = next[k];
      if (!Object.keys(changed).length) return no("NOTHING_TO_CHANGE");
      const moves = ev.counted && (subject !== ev.subjectUid || sector !== ev.countedSector);
      const counts = moves ? [{ uid: ev.subjectUid, sector: ev.countedSector, delta: -1 }, { uid: subject, sector, delta: +1 }] : [];
      const ch = {};
      for (const k of Object.keys(changed)) ch[k] = [old[k], changed[k]];
      return make({ ...review, ...changed }, counts, "corrected", Object.keys(changed).join(", "), ch);
    }
    default:
      throw new TypeError(`Unknown action ${action.type}`);
  }
}

/** Each (player, sector) moved by its changes, never below zero. current(uid, sector) -> number. */
export function newDeathCounts(counts, current) {
  const out = new Map();
  for (const { uid, sector, delta } of counts) {
    const key = `${uid}\u0000${sector}`;
    const base = out.has(key) ? out.get(key).value : current(uid, sector);
    out.set(key, { uid, sector, value: Math.max(0, base + delta) });
  }
  return [...out.values()];
}
