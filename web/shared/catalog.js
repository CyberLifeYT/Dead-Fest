/*
 * Dead-Fest catalogues: Black Market items, titles, scratch prizes, level rewards, achievements,
 * weekly challenges and the Xbox Death Detector games. Ported from the Android app
 * (data/model/ShopItem.kt, domain/Community.kt, domain/Challenges.kt, domain/DeathGames.kt);
 * the Wheel of Fate replacements are listed in docs/WEB.md.
 */
import { applySale, totalDeaths } from "./economy.js";

// ------------------------------------------------------------------ black market

export const SHOP_ITEMS = Object.freeze([
  { id: "shield", name: "SHIELD", description: "Blocks the next curse aimed at you", price: 50, category: "COMBAT", logName: "a Shield", accent: "plasma" },
  { id: "curse", name: "CURSE", description: "Adds 1 death to a target", price: 100, category: "COMBAT", logName: "a Curse", curseDeaths: 1, accent: "prestige" },
  { id: "double_curse", name: "DOUBLE CURSE", description: "Adds 2 deaths to a target", price: 200, category: "COMBAT", logName: "a Double Curse", curseDeaths: 2, accent: "ember" },
  { id: "revive", name: "REVIVE", description: "Removes 1 death from you", price: 150, category: "COMBAT", logName: "a Revive", accent: "toxic" },
  { id: "lucky_coin", name: "LUCKY COIN", description: "Doubles your next scratch card coin win", price: 80, category: "ECONOMY", logName: "a Lucky Coin", accent: "amber" },
  { id: "insurance", name: "INSURANCE POLICY", description: "Absorbs part of your next casualty tax. One use.", price: 150, category: "ECONOMY", logName: "an Insurance Policy", accent: "plasma" },
  { id: "ration_upgrade", name: "RATION UPGRADE", description: "Permanently raises your daily rations", price: 750, category: "ECONOMY", logName: "the Ration Upgrade", oneTime: true, accent: "amber" },
  { id: "insulation_1", name: "INSULATED LEDGER", description: "Wealth Insulation Tier I", price: 1500, category: "INSULATION", logName: "Insulated Ledger", oneTime: true, tier: 1, requiresTier: 0, defaultReductionPct: 10, accent: "amber" },
  { id: "insulation_2", name: "OFFSHORE TERMINAL", description: "Wealth Insulation Tier II", price: 5000, category: "INSULATION", logName: "Offshore Terminal", oneTime: true, tier: 2, requiresTier: 1, defaultReductionPct: 25, accent: "amber" },
  { id: "insulation_3", name: "BLACK VAULT PROTOCOL", description: "Wealth Insulation Tier III", price: 15000, category: "INSULATION", logName: "Black Vault Protocol", oneTime: true, tier: 3, requiresTier: 2, defaultReductionPct: 50, accent: "amber" },
  { id: "insulation_4", name: "GHOST ECONOMY", description: "Wealth Insulation Tier IV", price: 50000, category: "INSULATION", logName: "Ghost Economy", oneTime: true, tier: 4, requiresTier: 3, defaultReductionPct: 100, accent: "amber" },
].map((i) => Object.freeze({ curseDeaths: 0, oneTime: false, tier: 0, requiresTier: 0, defaultReductionPct: 0, ...i })));

export const shopItem = (id) => SHOP_ITEMS.find((i) => i.id === id) || null;
export const isCurse = (item) => item.curseDeaths > 0;
export const isInsulation = (item) => item.tier > 0;

/** Price before any flash sale: the admin override, or the catalogue default. */
export function basePrice(item, cfg) {
  const o = cfg.shop[item.id];
  return o && typeof o.price === "number" ? Math.max(0, o.price) : item.price;
}

/** What a survivor pays right now, flash sale included. Every purchase prices through here. */
export function priceOf(item, cfg, now = Date.now()) {
  return applySale(cfg.flashSale, basePrice(item, cfg), now);
}

export function itemEnabled(item, cfg) {
  const o = cfg.shop[item.id];
  return (o && typeof o.enabled === "boolean" ? o.enabled : true) && (!isInsulation(item) || cfg.insulationEnabled);
}

export function reductionOf(item, cfg) {
  const o = cfg.shop[item.id];
  return o && typeof o.reductionPct === "number" ? Math.min(100, Math.max(0, o.reductionPct)) : item.defaultReductionPct;
}

export const INSULATION_TIERS = SHOP_ITEMS.filter(isInsulation);

/** Tax reduction for the insulation tier a survivor owns (0 if none). */
export function insulationReduction(tier, cfg) {
  const item = INSULATION_TIERS.find((i) => i.tier === tier);
  return item ? reductionOf(item, cfg) : 0;
}

export const roman = (t) => ({ 1: "I", 2: "II", 3: "III", 4: "IV" })[t] || "-";

export const TITLES = Object.freeze([
  { title: "SURVIVOR", price: 0, description: "Default badge of survival" },
  { title: "UNDEAD LEGEND", price: 250, description: "Feared across all dead zones" },
  { title: "WARLORD", price: 500, description: "Master of wasteland combat" },
  { title: "SHADOW ASSASSIN", price: 750, description: "Strikes unseen from the dark" },
  { title: "APOCALYPSE EMPEROR", price: 1500, description: "Ruler of the fallen world" },
]);

// ------------------------------------------------------------------ scratch cards

export const PRIZE_TYPES = ["coins", "shield", "lucky_coin", "none"];

export const DEFAULT_SCRATCH_POOL = Object.freeze([
  { label: "Dud", weight: 4.0, value: "0", type: "none", color: "#546E7A" },
  { label: "Pocket Change", weight: 3.0, value: "15", type: "coins", color: "#7CB342" },
  { label: "Break Even", weight: 2.0, value: "25", type: "coins", color: "#039BE5" },
  { label: "Supply Cache", weight: 1.35, value: "60", type: "coins", color: "#00897B" },
  { label: "Free Shield", weight: 0.5, value: "", type: "shield", color: "#4DD0E1" },
  { label: "Lucky Coin", weight: 0.5, value: "", type: "lucky_coin", color: "#FDD835" },
  { label: "JACKPOT", weight: 0.25, value: "300", type: "coins", color: "#FB8C00" },
].map((p) => Object.freeze({ ...p, enabled: true })));

export function prizeCoins(prize) {
  const n = parseInt(String(prize.value ?? "").trim(), 10);
  return Number.isFinite(n) && String(n) === String(prize.value).trim() ? Math.max(0, n) : 0;
}

// ------------------------------------------------------------------ level rewards

export const DEFAULT_LEVEL_REWARDS = Object.freeze([
  { level: 2, rewardId: "color_toxic", type: "color", label: "Toxic Green badge", value: "#4CE07F" },
  { level: 3, rewardId: "frame_rust", type: "frame", label: "Rust frame", value: "rust" },
  { level: 5, rewardId: "title_scavenger", type: "title", label: "Title: SCAVENGER", value: "SCAVENGER" },
  { level: 7, rewardId: "color_cyan", type: "color", label: "Neon Cyan badge", value: "#4DD0E1" },
  { level: 10, rewardId: "frame_neon", type: "frame", label: "Neon frame", value: "neon" },
  { level: 12, rewardId: "title_ranger", type: "title", label: "Title: WASTELAND RANGER", value: "WASTELAND RANGER" },
  { level: 15, rewardId: "color_orange", type: "color", label: "Blood Orange badge", value: "#FF7043" },
  { level: 20, rewardId: "frame_toxic", type: "frame", label: "Toxic frame", value: "toxic" },
  { level: 25, rewardId: "title_defier", type: "title", label: "Title: DEATH DEFIER", value: "DEATH DEFIER" },
  { level: 30, rewardId: "color_violet", type: "color", label: "Royal Violet badge", value: "#B388FF" },
  { level: 35, rewardId: "frame_gold", type: "frame", label: "Gold frame", value: "gold" },
  { level: 40, rewardId: "title_unkillable", type: "title", label: "Title: UNKILLABLE", value: "UNKILLABLE" },
  { level: 45, rewardId: "color_gold", type: "color", label: "Molten Gold badge", value: "#FFD54F" },
  { level: 50, rewardId: "frame_inferno", type: "frame", label: "Inferno frame", value: "inferno" },
]);

/** Prestige survivors keep everything they unlocked, plus the prestige frame. */
export function rewardUnlocked(reward, level, prestigeCount) {
  return prestigeCount > 0 || level >= reward.level;
}

export const FRAMES = ["none", "rust", "neon", "toxic", "gold", "inferno", "prestige"];

export const AVATARS = ["💀", "☠️", "🧟", "🧟‍♀️", "🧛", "👻", "👹", "👺", "👽", "🤖", "🎃", "🦴",
  "🕷️", "🦇", "🐺", "🐍", "🦂", "🐀", "🔥", "☢️", "☣️", "💣", "🪓", "🗡️",
  "🔫", "🏹", "🛡️", "⚡", "🌑", "🩸", "🧠", "👁️", "😈", "🤡", "😎", "🤠"];

/** Badge colours available to everyone; level rewards add more on top. */
export const BASE_COLOURS = ["#536DFE", "#FF4B4B", "#FFB300", "#43A047", "#00ACC1", "#8E24AA", "#EC407A", "#78909C"];

export const MAX_BIO = 160;
export const MAX_CAPTION = 140;
export const MAX_CHAT = 500;
export const MAX_COMMENT = 300;
export const REACTIONS = ["🔥", "💀", "😂", "😮", "❤️", "👍"];

// ------------------------------------------------------------------ achievements

export const JACKPOT_COINS = 250;
export const STREAK_DAYS = 7;
export const CENTURION_DEATHS = 100;
export const HIGH_ROLLER_COINS = 10000;

export const ACHIEVEMENTS = Object.freeze([
  { id: "first_blood", title: "First Blood", description: "Record your first death" },
  { id: "centurion", title: "Centurion", description: `Reach ${CENTURION_DEATHS} deaths` },
  { id: "survivor_7", title: "Survived 7 Days", description: `Claim rations ${STREAK_DAYS} times in a row without dying` },
  { id: "bankrupt_back", title: "Bankrupt and Back", description: "Climb out of bankruptcy" },
  { id: "jackpot", title: "Jackpot", description: `Win ${JACKPOT_COINS}+ coins from one scratch card`, event: "JACKPOT" },
  { id: "high_roller", title: "High Roller", description: "Hold 10,000 coins at once" },
  { id: "level_10", title: "Seasoned", description: "Reach level 10" },
  { id: "level_25", title: "Veteran", description: "Reach level 25" },
  { id: "prestige", title: "Legend", description: "Prestige for the first time" },
  { id: "ghost_economy", title: "Ghost Economy", description: "Own Wealth Insulation Tier IV" },
  { id: "hex_master", title: "Hex Master", description: "Land a curse on another survivor", event: "CURSE_LANDED" },
  { id: "deflector", title: "Deflector", description: "Have your Shield block a curse", event: "SHIELD_BLOCKED" },
  { id: "covered", title: "Covered", description: "Have Insurance absorb a casualty tax", event: "INSURANCE_CLAIMED" },
  { id: "lucky_strike", title: "Lucky Strike", description: "Win a scratch card with a Lucky Coin armed", event: "LUCKY_STRIKE" },
  { id: "photographer", title: "Photographer", description: "Share an image", event: "IMAGE_SHARED" },
  { id: "comms_online", title: "Comms Online", description: "Send your first chat message", event: "CHAT_MESSAGE" },
]);

export const achievement = (id) => ACHIEVEMENTS.find((a) => a.id === id) || null;

function satisfiedBy(a, d) {
  const deaths = totalDeaths(d);
  switch (a.id) {
    case "first_blood": return deaths >= 1;
    case "centurion": return deaths >= CENTURION_DEATHS;
    case "survivor_7": return (d.survivalStreak || 0) >= STREAK_DAYS;
    case "bankrupt_back": return !!d.everBankrupt && (d.bankruptcyLevel || 0) === 0 && (d.coins || 0) > 0;
    case "high_roller": return (d.coins || 0) >= HIGH_ROLLER_COINS;
    case "level_10": return (d.level || 1) >= 10 || (d.prestigeCount || 0) > 0;
    case "level_25": return (d.level || 1) >= 25 || (d.prestigeCount || 0) > 0;
    case "prestige": return (d.prestigeCount || 0) >= 1;
    case "ghost_economy": return (d.insulationTier || 0) >= 4;
    default: return false;
  }
}

/** Badges `d` has earned but doesn't hold yet, given any one-off `events` that just happened. */
export function newlyEarned(d, events = new Set()) {
  const owned = new Set(d.achievements || []);
  return ACHIEVEMENTS.filter((a) => !owned.has(a.id) && ((a.event && events.has(a.event)) || (!a.event && satisfiedBy(a, d))));
}

// ------------------------------------------------------------------ weekly challenges

export const METRICS = Object.freeze({
  SCRATCHES: "scratches", PURCHASES: "purchases", CURSES: "curses", SURVIVED_DAYS: "survivedDays",
  RATIONS: "rations", CHATS: "chats", IMAGES: "images", COMMENTS: "comments", REACTIONS: "reactions",
});

export const CHALLENGES_PER_WEEK = 4;

/**
 * The Android app's pool, in its order (domain/Challenges.kt). The line-up must match the app's
 * exactly because both apps share the same accounts and weekly progress, so the pool keeps the
 * app's two Wheel challenges for the draw; the web version then leaves them out (it has no Wheel).
 */
const APP_POOL = Object.freeze([
  { id: "spin_10", title: "", metric: "spins", target: 10, coins: 120, xp: 60, appOnly: true },
  { id: "spin_25", title: "", metric: "spins", target: 25, coins: 300, xp: 150, appOnly: true },
  { id: "scratch_5", title: "Scratch 5 cards", metric: "scratches", target: 5, coins: 100, xp: 50 },
  { id: "buy_3", title: "Make 3 Black Market purchases", metric: "purchases", target: 3, coins: 100, xp: 50 },
  { id: "curse_2", title: "Land 2 curses", metric: "curses", target: 2, coins: 150, xp: 75 },
  { id: "survive_3", title: "Survive 3 days (claim rations without dying)", metric: "survivedDays", target: 3, coins: 250, xp: 120 },
  { id: "rations_5", title: "Claim your rations 5 days", metric: "rations", target: 5, coins: 150, xp: 60 },
  { id: "chat_15", title: "Send 15 chat messages", metric: "chats", target: 15, coins: 80, xp: 40 },
  { id: "image_2", title: "Share 2 images", metric: "images", target: 2, coins: 100, xp: 50 },
  { id: "comment_5", title: "Comment on 5 images", metric: "comments", target: 5, coins: 80, xp: 40 },
  { id: "react_10", title: "React to 10 images", metric: "reactions", target: 10, coins: 60, xp: 30 },
]);

/** Every challenge the web version can show and count. */
export const CHALLENGE_POOL = Object.freeze(APP_POOL.filter((c) => !c.appOnly));

export const challenge = (id) => CHALLENGE_POOL.find((c) => c.id === id) || null;

/** ISO-8601 week key, "2026-W43", in local time (like the app's phone clock). */
export function weekKey(ms) {
  const d = new Date(ms);
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (day.getDay() + 6) % 7; // Monday = 0
  day.setDate(day.getDate() - dow + 3); // Thursday of this week decides the week-year
  const weekYear = day.getFullYear();
  const jan4 = new Date(weekYear, 0, 4);
  const jan4dow = (jan4.getDay() + 6) % 7;
  const week1Thursday = new Date(weekYear, 0, 4 - jan4dow + 3);
  const week = 1 + Math.round((day - week1Thursday) / (7 * 86400000));
  return `${weekYear}-W${String(week).padStart(2, "0")}`;
}

/** Next Monday 00:00 after `ms` (local): when this week's challenges reset. */
export function weekEndsAt(ms) {
  const d = new Date(ms);
  const dow = (d.getDay() + 6) % 7;
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow);
  if (monday.getTime() <= ms) monday.setDate(monday.getDate() + 7);
  return monday.getTime();
}

/** Java's String.hashCode. */
function javaHash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}

/** Kotlin's kotlin.random.Random(seed): XorWow, bit for bit, so the draw matches the app. */
class KotlinRandom {
  constructor(seed) {
    const s1 = seed | 0, s2 = seed >> 31;
    this.x = s1; this.y = s2; this.z = 0; this.w = 0; this.v = ~s1; this.addend = ((s1 << 10) ^ (s2 >>> 4)) | 0;
    for (let i = 0; i < 64; i++) this.nextInt();
  }
  nextInt() {
    let t = this.x;
    t ^= t >>> 2;
    this.x = this.y; this.y = this.z; this.z = this.w;
    const v0 = this.v;
    this.w = v0;
    t = (t ^ (t << 1)) ^ v0 ^ (v0 << 4);
    this.v = t | 0;
    this.addend = (this.addend + 362437) | 0;
    return (t + this.addend) | 0;
  }
  nextBits(bitCount) { return (this.nextInt() >>> (32 - bitCount)) & (-bitCount >> 31); }
  nextIntUntil(n) {
    if ((n & -n) === n) return this.nextBits(31 - Math.clz32(n));
    let bits, v;
    do { bits = this.nextInt() >>> 1; v = bits % n; } while (((bits - v + (n - 1)) | 0) < 0);
    return v;
  }
}

/** The app's line-up for the week (Challenges.forWeek): same four for everyone, never two on one metric. */
export function appChallengesForWeek(key) {
  const rnd = new KotlinRandom(javaHash(key));
  const pool = [...APP_POOL];
  for (let i = pool.length - 1; i >= 1; i--) { const j = rnd.nextIntUntil(i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const picked = [];
  for (const c of pool) {
    if (!picked.some((p) => p.metric === c.metric)) picked.push(c);
    if (picked.length === CHALLENGES_PER_WEEK) break;
  }
  return picked;
}

/** This week's challenges on the web: the app's line-up without its Wheel challenge. */
export function challengesForWeek(key) {
  return appChallengesForWeek(key).filter((c) => !c.appOnly);
}

export function challengeProgress(c, stats) {
  return Math.min(c.target, (stats || {})[c.metric] || 0);
}

export function claimableChallenges(key, storedWeek, stats, claimed) {
  if (storedWeek !== key) return [];
  return challengesForWeek(key).filter((c) => !(claimed || []).includes(c.id) && ((stats || {})[c.metric] || 0) >= c.target);
}

// ------------------------------------------------------------------ Xbox Death Detector games

export const DEATH_GAMES = Object.freeze([
  { id: "dying_light", sector: "Dying Light" },
  { id: "dying_light_2", sector: "Dying Light 2" },
  { id: "dying_light_the_beast", sector: "Dying Light: The Beast" },
  { id: "world_war_z", sector: "World War Z" },
  { id: "dead_island", sector: "Dead Island" },
  { id: "dead_island_riptide", sector: "Dead Island Riptide" },
  { id: "dead_island_2", sector: "Dead Island 2" },
  { id: "state_of_decay_2", sector: "State of Decay 2" },
]);

export const deathGameName = (id) => (DEATH_GAMES.find((g) => g.id === id) || {}).sector || id;
export const isDeathGame = (id) => DEATH_GAMES.some((g) => g.id === id);
const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** The configured sector whose name matches the game (ignoring case and punctuation), else the game's own name. */
export function defaultSector(gameId, sectors) {
  const name = deathGameName(gameId);
  return sectors.find((s) => norm(s) === norm(name)) || name;
}

// ------------------------------------------------------------------ themes

export const THEMES = Object.freeze([
  { id: "default", name: "Default" },
  { id: "halloween", name: "Halloween" },
  { id: "christmas", name: "Christmas" },
  { id: "toxic", name: "Toxic Storm" },
  { id: "blood", name: "Blood Moon" },
]);

export const DEFAULT_GAME = "Dead Island 2";
