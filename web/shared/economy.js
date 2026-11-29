/*
 * Dead-Fest game rules. A line-for-line port of the Android app's domain/Economy.kt and
 * domain/Community.kt, minus the Wheel of Fate (see docs/WEB.md). Pure functions with no I/O:
 * the server runs them inside its transactions and the browser uses them for read-outs, so both
 * always agree.
 *
 * Kotlin's roundToLong() rounds halves up (floor(x + 0.5)), which is what Math.round does.
 */

export const STARTING_COINS = 250;

export const DEFAULT_XP = Object.freeze({
  death: 10,
  survivalDay: 25,
  purchase: 5,
  scratch: 3,
  /** xpForLevel(n) = round(base * n ^ exponent) */
  curveBase: 100,
  curveExponent: 1.5,
  maxLevel: 50,
});

export const DEFAULT_ECONOMY = Object.freeze({
  dailyBase: 50,
  dailyUpgraded: 100,
  /** Mutual Survival Reward: coins every other survivor gets when someone dies. 0 = off. */
  survivalReward: 10,
  insurancePct: 50,
  insulationEnabled: true,
  scratchEnabled: true,
  scratchCost: 25,
  shop: {},
  xp: DEFAULT_XP,
  flashSale: { active: false, pct: 0, endsAt: 0 },
});

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, def) => (typeof v === "number" && Number.isFinite(v) ? v : def);

/** The economy settings from the global settings document, with Android's defaults and limits. */
export function economyFrom(g = {}) {
  const x = g.xpConfig || {};
  const dx = DEFAULT_XP;
  const shop = {};
  for (const [id, o] of Object.entries(g.shopConfig || {})) {
    if (!o || typeof o !== "object") continue;
    shop[id] = {
      enabled: typeof o.enabled === "boolean" ? o.enabled : null,
      price: typeof o.price === "number" ? Math.trunc(o.price) : null,
      reductionPct: typeof o.reductionPct === "number" ? Math.trunc(o.reductionPct) : null,
    };
  }
  const pos = (v, d) => (typeof v === "number" && v > 0 ? v : d);
  return {
    dailyBase: Math.trunc(num(g.dailyBase, DEFAULT_ECONOMY.dailyBase)),
    dailyUpgraded: Math.trunc(num(g.dailyUpgraded, DEFAULT_ECONOMY.dailyUpgraded)),
    survivalReward: Math.trunc(num(g.survivalReward, DEFAULT_ECONOMY.survivalReward)),
    insurancePct: typeof g.insurancePct === "number" ? clamp(Math.trunc(g.insurancePct), 0, 100) : DEFAULT_ECONOMY.insurancePct,
    insulationEnabled: typeof g.insulationEnabled === "boolean" ? g.insulationEnabled : true,
    scratchEnabled: typeof g.scratchEnabled === "boolean" ? g.scratchEnabled : true,
    scratchCost: Math.trunc(num(g.scratchCost, DEFAULT_ECONOMY.scratchCost)),
    shop,
    xp: {
      death: Math.trunc(num(x.death, dx.death)),
      survivalDay: Math.trunc(num(x.survivalDay, dx.survivalDay)),
      purchase: Math.trunc(num(x.purchase, dx.purchase)),
      scratch: Math.trunc(num(x.scratch, dx.scratch)),
      curveBase: pos(x.curveBase, dx.curveBase),
      curveExponent: pos(x.curveExponent, dx.curveExponent),
      maxLevel: typeof x.maxLevel === "number" && x.maxLevel >= 2 ? Math.trunc(x.maxLevel) : dx.maxLevel,
    },
    flashSale: {
      active: g.flashSaleActive === true,
      pct: typeof g.flashSalePct === "number" ? clamp(Math.trunc(g.flashSalePct), 0, FLASH_MAX_PCT) : 0,
      endsAt: Math.trunc(num(g.flashSaleEndsAt, 0)),
    },
  };
}

// ------------------------------------------------------------------ weighted RNG

/**
 * The weighted picker (Scratch Cards). `rand(n)` returns a uniform float in [0, n); the server
 * passes a crypto-backed one. Decimal weights welcome; zero or negative weights never win.
 */
export function weightedPick(weights, rand = (n) => Math.random() * n) {
  if (!weights.length) throw new Error("Nothing to pick from");
  const safe = weights.map((w) => (Number.isFinite(w) ? Math.max(0, w) : 0));
  const total = safe.reduce((a, b) => a + b, 0);
  if (total <= 0) return Math.min(safe.length - 1, Math.floor(rand(safe.length)));
  let roll = rand(total);
  for (let i = 0; i < safe.length; i++) {
    if (roll < safe[i]) return i;
    roll -= safe[i];
  }
  return safe.length - 1;
}

/** Chance of each entry in percent (for odds readouts). */
export function chances(weights) {
  const safe = weights.map((w) => Math.max(0, w));
  const total = safe.reduce((a, b) => a + b, 0);
  return total <= 0 ? safe.map(() => 0) : safe.map((w) => (w / total) * 100);
}

// ------------------------------------------------------------------ casualty tax

export const TAX_TIERS = Object.freeze({
  ELITE: { id: "ELITE", label: "ELITE", rate: 0.3, flat: null, over: 5000 },
  HIGH: { id: "HIGH", label: "HIGH", rate: 0.2, flat: null, over: 1000 },
  MID: { id: "MID", label: "MID", rate: 0.15, flat: null, over: 500 },
  BASE: { id: "BASE", label: "BASE", rate: null, flat: 25, over: null },
});

export function taxTierFor(coins) {
  if (coins > 5000) return TAX_TIERS.ELITE;
  if (coins > 1000) return TAX_TIERS.HIGH;
  if (coins > 500) return TAX_TIERS.MID;
  return TAX_TIERS.BASE;
}

/**
 * Order matters: tier tax -> Wealth Insulation (multiplicative) -> Insurance absorbs a % of what's
 * left -> clamp so the balance never goes negative. Insurance is consumed whenever a tax would
 * trigger, even if the balance is already 0 and it saves nothing.
 */
export function computeTax(balance, insulationTier, insulationReductionPct, insuranceActive, insurancePct) {
  const coins = Math.max(0, balance);
  const tier = taxTierFor(coins);
  const baseTax = tier.rate != null ? Math.round(coins * tier.rate) : tier.flat;
  const reduction = insulationTier > 0 ? clamp(insulationReductionPct, 0, 100) : 0;
  const afterInsulation = Math.round(baseTax * (1 - reduction / 100));
  const insuranceUsed = !!insuranceActive && afterInsulation > 0;
  const pct = clamp(insurancePct, 0, 100);
  const insuranceSaved = insuranceUsed ? Math.round((afterInsulation * pct) / 100) : 0;
  const due = Math.max(0, afterInsulation - insuranceSaved);
  return {
    tier: tier.id,
    baseTax,
    insulationTier,
    insulationReductionPct: reduction,
    insulationSaved: baseTax - afterInsulation,
    afterInsulation,
    insuranceUsed,
    insurancePct: insuranceUsed ? pct : 0,
    insuranceSaved,
    finalTax: Math.min(due, coins),
  };
}

export function formatPct(p) {
  return p % 1 === 0 ? String(Math.trunc(p)) : p.toFixed(1);
}

/** Effective rate for the readout: percent of balance, or a flat coin amount for BASE. */
export function effectiveRateLabel(balance, insulationReductionPct) {
  const tier = taxTierFor(balance);
  const factor = 1 - clamp(insulationReductionPct, 0, 100) / 100;
  if (tier.rate != null) return `${formatPct(tier.rate * 100 * factor)}% of balance`;
  return `flat ${Math.round(tier.flat * factor)} coins`;
}

// ------------------------------------------------------------------ bankruptcy

export const BANKRUPTCY = Object.freeze({ NONE: 0, LEVEL_1: 1, LEVEL_2: 2 });

/**
 * Balance-driven transitions after any coin change, exactly as the Android app does them (the two
 * apps share the same accounts):
 *  NONE -> LEVEL_1 when the balance hits 0;
 *  LEVEL_1 -> NONE as soon as the balance is above 0;
 *  LEVEL_2 -> NONE once the balance is above 0 and no penalty spins are left over.
 * The web version never adds penalty spins (it has no Wheel); spins left over from the Android
 * app can be cleared by an admin. LEVEL_1 -> LEVEL_2 is death-driven: see resolveDeath.
 */
export function afterBalanceChange(level, coins, pendingSpins = 0) {
  if (level <= BANKRUPTCY.NONE && coins <= 0) return BANKRUPTCY.LEVEL_1;
  if (level === BANKRUPTCY.LEVEL_1 && coins > 0) return BANKRUPTCY.NONE;
  if (level >= BANKRUPTCY.LEVEL_2 && coins > 0 && pendingSpins <= 0) return BANKRUPTCY.NONE;
  return clamp(level, BANKRUPTCY.NONE, BANKRUPTCY.LEVEL_2);
}

/** Mutual Survival Reward income is halved for anyone in bankruptcy (integer division). */
export function payoutFor(level, reward) {
  return level >= BANKRUPTCY.LEVEL_1 ? Math.trunc(reward / 2) : reward;
}

/**
 * Casualty tax + bankruptcy escalation from the live values read inside the same transaction.
 * The Android app's DeathRules.resolve with its penalty-spin switch off: a web death never adds a
 * spin, and pendingSpins (left over from the app) is carried through unchanged.
 */
export function resolveDeath({ coins, bankruptcyLevel, pendingSpins = 0, insulationTier, insulationReductionPct, insuranceActive, insurancePct }) {
  const wasBankrupt = bankruptcyLevel >= BANKRUPTCY.LEVEL_1;
  let level = clamp(bankruptcyLevel, BANKRUPTCY.NONE, BANKRUPTCY.LEVEL_2);
  if (wasBankrupt) level = BANKRUPTCY.LEVEL_2; // any further death while bankrupt
  const pending = Math.max(0, pendingSpins);
  const tax = computeTax(coins, insulationTier, insulationReductionPct, insuranceActive, insurancePct);
  const after = Math.max(0, coins - tax.finalTax);
  level = afterBalanceChange(level, after, pending);
  return { tax, coinsBefore: coins, coinsAfter: after, levelBefore: bankruptcyLevel, levelAfter: level, pendingAfter: pending };
}

// ------------------------------------------------------------------ XP & levels

export function xpForLevel(n, cfg = DEFAULT_XP) {
  return Math.max(1, Math.round(cfg.curveBase * Math.pow(Math.max(1, n), cfg.curveExponent)));
}

export function addXp(xp, level, amount, cfg = DEFAULT_XP) {
  const gainedAmount = Math.max(0, amount);
  let curXp = Math.max(0, xp) + gainedAmount;
  const maxLevel = Math.max(1, cfg.maxLevel);
  let curLevel = clamp(level, 1, maxLevel);
  const levelsGained = [];
  while (curLevel < cfg.maxLevel) {
    const need = xpForLevel(curLevel, cfg);
    if (curXp < need) break;
    curXp -= need;
    curLevel++;
    levelsGained.push(curLevel);
  }
  return { gained: gainedAmount, xp: curXp, level: curLevel, levelsGained };
}

/** 0..1 progress towards the next level (1 at max level). */
export function levelProgress(xp, level, cfg = DEFAULT_XP) {
  if (level >= cfg.maxLevel) return 1;
  return clamp(xp / xpForLevel(level, cfg), 0, 1);
}

export function canPrestige(level, cfg = DEFAULT_XP) {
  return level >= cfg.maxLevel;
}

// ------------------------------------------------------------------ daily rations (server's local time)

export function startOfDay(ms) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function nextReset(now) {
  const d = new Date(startOfDay(now));
  d.setDate(d.getDate() + 1);
  return d.getTime();
}

/** One claim per calendar day: the last claim must be before today's midnight. */
export function canClaimDaily(lastClaim, now) {
  return lastClaim <= 0 || lastClaim < startOfDay(now);
}

export function countdown(ms) {
  const left = Math.max(0, Math.floor(ms / 1000));
  const p = (n) => String(n).padStart(2, "0");
  return `${p(Math.floor(left / 3600))}:${p(Math.floor((left % 3600) / 60))}:${p(left % 60)}`;
}

// ------------------------------------------------------------------ sector overload

export const OVERLOAD_MAX = 10;

/** Overload is live: switched on and, if it has a time limit, not yet expired. */
export function overloadActive(g, now = Date.now()) {
  return !!g.sectorOverload && !!(g.overloadedSector || "").trim() && (!(g.overloadEndsAt > 0) || now < g.overloadEndsAt);
}

export function overloadMultiplier(game, overloadedSector, live, multiplier) {
  if (live && (overloadedSector || "").trim() && game.trim().toLowerCase() === overloadedSector.trim().toLowerCase() &&
      Number.isFinite(multiplier) && multiplier > 1) {
    return Math.min(multiplier, OVERLOAD_MAX);
  }
  return 1;
}

export function boost(amount, multiplier) {
  return multiplier <= 1 || amount <= 0 ? amount : Math.round(amount * multiplier);
}

// ------------------------------------------------------------------ flash sales

export const FLASH_MAX_PCT = 90;

export function flashSaleLive(sale, now = Date.now()) {
  return !!sale.active && sale.pct >= 1 && sale.pct <= FLASH_MAX_PCT && (!(sale.endsAt > 0) || now < sale.endsAt);
}

/** price after the discount (never below 1 for a paid item), or unchanged when no sale runs. */
export function applySale(sale, price, now = Date.now()) {
  if (!flashSaleLive(sale, now) || price <= 0) return price;
  return Math.max(1, Math.round((price * (100 - sale.pct)) / 100));
}

// ------------------------------------------------------------------ personal stats history

export const KEEP_DAYS = 60;

export function dayKey(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Oldest keys to delete so at most `keep` remain (ISO date keys sort by day). */
export function keysToPrune(keys, keep = KEEP_DAYS) {
  const sorted = [...new Set(keys)].sort();
  return sorted.slice(0, Math.max(0, sorted.length - keep));
}

export function series(map, lastDays = null) {
  const sorted = Object.entries(map || {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return lastDays == null ? sorted : sorted.slice(-lastDays);
}

// ------------------------------------------------------------------ handles

export const HANDLE_MIN = 3;
export const HANDLE_MAX = 20;
const HANDLE_RE = /^[A-Za-z][A-Za-z0-9_]{2,19}$/;
const RESERVED = new Set(["admin", "administrator", "deadfest", "dead_fest", "moderator", "mod",
  "support", "official", "root", "system", "null", "undefined"]);

export function handleError(raw) {
  const name = String(raw ?? "").trim();
  if (!name) return "Enter a handle first.";
  if (name.length < HANDLE_MIN) return `Handles need at least ${HANDLE_MIN} characters.`;
  if (name.length > HANDLE_MAX) return `Handles can be at most ${HANDLE_MAX} characters.`;
  if (!HANDLE_RE.test(name)) return "Letters, numbers and underscores only — and it must start with a letter.";
  if (RESERVED.has(name.toLowerCase())) return "That handle is reserved.";
  return null;
}

/** The name every screen shows: handle, then display name, then a stable placeholder. */
export function handleOf(u) {
  return (u.username || "").trim() || (u.displayName || "").trim() || `SURVIVOR-${String(u.uid || "").slice(0, 4).toUpperCase()}`;
}

export function totalDeaths(pd) {
  return Object.values(pd.games || {}).reduce((a, g) => a + (g.deaths || 0), 0);
}
