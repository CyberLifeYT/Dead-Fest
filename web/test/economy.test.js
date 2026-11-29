// Ported from the Android suite: app/src/test/java/com/deadfest/EconomyTest.kt, CommunityTest.kt and
// ChallengesTest.kt. Same inputs, same expected numbers. Tests that covered the Wheel of Fate's
// penalty spins are replaced by the Recovery rule that replaces them (docs/WEB.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../shared/economy.js";
import * as C from "../shared/catalog.js";
import { readFileSync } from "node:fs";
import { normPd } from "../public/js/fb.js";

const seeded = (seed) => { let s = seed >>> 0; return (n) => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return (s / 2 ** 32) * n; }; };

// ------------------------------------------------------------ tax tiers
test("tier boundaries", () => {
  assert.equal(E.taxTierFor(500).id, "BASE");
  assert.equal(E.taxTierFor(501).id, "MID");
  assert.equal(E.taxTierFor(1000).id, "MID");
  assert.equal(E.taxTierFor(1001).id, "HIGH");
  assert.equal(E.taxTierFor(5000).id, "HIGH");
  assert.equal(E.taxTierFor(5001).id, "ELITE");
});

test("elite, no upgrades", () => {
  const t = E.computeTax(10000, 0, 0, false, 50);
  assert.equal(t.baseTax, 3000);
  assert.equal(t.finalTax, 3000);
  assert.equal(t.insuranceUsed, false);
});

test("spec example: Tier III plus insurance is 750", () => {
  const t = E.computeTax(10000, 3, 50, true, 50);
  assert.equal(t.baseTax, 3000);
  assert.equal(t.afterInsulation, 1500);
  assert.equal(t.insulationSaved, 1500);
  assert.equal(t.insuranceSaved, 750);
  assert.equal(t.finalTax, 750);
  assert.equal(t.insuranceUsed, true);
});

test("Tier II elite is 22.5%", () => {
  assert.equal(E.computeTax(10000, 2, 25, false, 50).finalTax, 2250);
  assert.equal(E.effectiveRateLabel(10000, 25), "22.5% of balance");
});

test("Tier IV: zero tax and insurance not consumed", () => {
  const t = E.computeTax(10000, 4, 100, true, 50);
  assert.equal(t.finalTax, 0);
  assert.equal(t.insuranceUsed, false, "nothing to absorb, so insurance stays armed");
});

test("base tier flat 25, never below zero", () => {
  assert.equal(E.computeTax(400, 0, 0, false, 50).finalTax, 25);
  assert.equal(E.computeTax(10, 0, 0, false, 50).finalTax, 10);
  const broke = E.computeTax(0, 0, 0, true, 50);
  assert.equal(broke.finalTax, 0);
  assert.equal(broke.insuranceUsed, true, "consumed even when it saves nothing");
});

test("insulation applies to the flat tier too", () => {
  assert.equal(E.computeTax(300, 1, 10, false, 50).finalTax, 23); // 25 * 0.9 = 22.5 -> 23
  assert.equal(E.effectiveRateLabel(300, 10), "flat 23 coins");
});

// ------------------------------------------------------------ bankruptcy (the app's rules; the web never adds a spin)
const death = (coins, level, pendingSpins = 0) => E.resolveDeath({ coins, bankruptcyLevel: level, pendingSpins, insulationTier: 0, insulationReductionPct: 0, insuranceActive: false, insurancePct: 50 });

test("a death to zero enters Level 1, and the web adds no penalty spin", () => {
  const o = death(20, 0);
  assert.equal(o.coinsAfter, 0);
  assert.equal(o.levelAfter, E.BANKRUPTCY.LEVEL_1);
  assert.equal(o.pendingAfter, 0);
});

test("a death while in Level 1 escalates to Level 2; spins left over from the app are carried through", () => {
  const o = death(0, 1, 4);
  assert.equal(o.levelAfter, E.BANKRUPTCY.LEVEL_2);
  assert.equal(o.pendingAfter, 4);
});

test("a solvent death stays solvent", () => {
  const o = death(2000, 0);
  assert.equal(o.coinsAfter, 1600); // HIGH tier 20%
  assert.equal(o.levelAfter, E.BANKRUPTCY.NONE);
});

test("Level 1 exits as soon as the balance is positive", () => {
  assert.equal(E.afterBalanceChange(1, 5, 2), E.BANKRUPTCY.NONE);
});

test("Level 2 needs no leftover penalties and a positive balance (EconomyTest.level2_needsSpinsClearedAndPositiveBalance)", () => {
  assert.equal(E.afterBalanceChange(2, 100, 1), 2);
  assert.equal(E.afterBalanceChange(2, 0, 0), 2);
  assert.equal(E.afterBalanceChange(2, 100, 0), 0);
});

test("payout halved while bankrupt", () => {
  assert.equal(E.payoutFor(0, 10), 10);
  assert.equal(E.payoutFor(1, 10), 5);
  assert.equal(E.payoutFor(2, 10), 5);
  assert.equal(E.payoutFor(1, 15), 7); // integer division, like Kotlin's Long
});

// ------------------------------------------------------------ XP
test("default curve", () => {
  assert.equal(E.xpForLevel(1), 100);
  assert.equal(E.xpForLevel(2), 283); // 100 * 2^1.5 = 282.8
  assert.equal(E.xpForLevel(49), 34300);
});

test("multiple level-ups in one gain", () => {
  const r = E.addXp(90, 1, 300);
  assert.equal(r.level, 3);
  assert.equal(r.xp, 7);
  assert.deepEqual(r.levelsGained, [2, 3]);
});

test("caps at max level", () => {
  const cfg = { ...E.DEFAULT_XP, maxLevel: 3 };
  const r = E.addXp(0, 3, 10000, cfg);
  assert.equal(r.level, 3);
  assert.deepEqual(r.levelsGained, []);
  assert.equal(E.canPrestige(3, cfg), true);
  assert.equal(E.levelProgress(r.xp, r.level, cfg), 1);
});

// ------------------------------------------------------------ weighted RNG
test("zero weight never wins", () => {
  const rnd = seeded(42);
  for (let i = 0; i < 5000; i++) assert.notEqual(E.weightedPick([1, 0, 2], rnd), 1);
});

test("decimal weights are respected", () => {
  const rnd = seeded(7);
  const weights = [0.25, 1.35, 2.4]; // 6.25%, 33.75%, 60%
  const hits = [0, 0, 0];
  for (let i = 0; i < 200000; i++) hits[E.weightedPick(weights, rnd)]++;
  assert.ok(Math.abs(hits[0] / 200000 - 0.0625) < 0.005);
  assert.ok(Math.abs(hits[1] / 200000 - 0.3375) < 0.005);
  assert.ok(Math.abs(hits[2] / 200000 - 0.6) < 0.005);
  assert.ok(Math.abs(E.chances(weights)[0] - 6.25) < 1e-9);
});

test("the default scratch pool odds match the app", () => {
  const ch = E.chances(C.DEFAULT_SCRATCH_POOL.map((p) => p.weight));
  const total = 4 + 3 + 2 + 1.35 + 0.5 + 0.5 + 0.25;
  assert.ok(Math.abs(ch[6] - (0.25 / total) * 100) < 1e-9);
  assert.equal(C.prizeCoins(C.DEFAULT_SCRATCH_POOL[6]), 300);
  assert.equal(C.prizeCoins({ value: "" }), 0);
});

// ------------------------------------------------------------ daily
test("one claim per calendar day", () => {
  const now = Date.now();
  const midnight = E.startOfDay(now);
  assert.equal(E.canClaimDaily(0, now), true);
  assert.equal(E.canClaimDaily(midnight - 1, now), true);
  assert.equal(E.canClaimDaily(midnight + 1, now), false);
  assert.ok(E.nextReset(now) > now);
});

// ------------------------------------------------------------ sector overload (CommunityTest)
test("overload only applies to the overloaded sector while live", () => {
  assert.equal(E.overloadMultiplier("Dying Light", "Dying Light", true, 3), 3);
  assert.equal(E.overloadMultiplier("dying light ", "Dying Light", true, 3), 3);
  assert.equal(E.overloadMultiplier("World War Z", "Dying Light", true, 3), 1);
  assert.equal(E.overloadMultiplier("Dying Light", "Dying Light", false, 3), 1);
  assert.equal(E.overloadMultiplier("Dying Light", "", true, 3), 1);
});

test("overload is capped and ignores nonsense", () => {
  assert.equal(E.overloadMultiplier("A", "A", true, 30), E.OVERLOAD_MAX);
  assert.equal(E.overloadMultiplier("A", "A", true, 0.5), 1);
  assert.equal(E.overloadMultiplier("A", "A", true, NaN), 1);
});

test("boost scales payout and XP", () => {
  assert.equal(E.boost(10, 3), 30);
  assert.equal(E.boost(10, 2.5), 25);
  assert.equal(E.boost(10, 1), 10);
  assert.equal(E.boost(0, 3), 0);
  assert.equal(E.payoutFor(1, E.boost(10, 3)), 15);
});

// ------------------------------------------------------------ flash sales
test("flash sale discounts while live", () => {
  const sale = { active: true, pct: 30, endsAt: 0 };
  assert.equal(E.applySale(sale, 100), 70);
  assert.equal(E.applySale(sale, 50), 35);
  assert.equal(E.applySale({ active: true, pct: 90, endsAt: 0 }, 1), 1);
  assert.equal(E.applySale(sale, 0), 0);
});

test("flash sale stops at its end time", () => {
  const sale = { active: true, pct: 50, endsAt: 1000 };
  assert.equal(E.applySale(sale, 100, 999), 50);
  assert.equal(E.applySale(sale, 100, 1000), 100);
  assert.equal(E.flashSaleLive(sale, 1001), false);
});

test("inactive or invalid sale changes nothing", () => {
  assert.equal(E.applySale({ active: false, pct: 50, endsAt: 0 }, 100), 100);
  assert.equal(E.applySale({ active: true, pct: 0, endsAt: 0 }, 100), 100);
  assert.equal(E.applySale({ active: true, pct: 95, endsAt: 0 }, 100), 100);
});

test("shop prices follow overrides and the sale", () => {
  const cfg = E.economyFrom({ shopConfig: { curse: { price: 120 } }, flashSaleActive: true, flashSalePct: 50 });
  assert.equal(C.priceOf(C.shopItem("curse"), cfg), 60);
  assert.equal(C.priceOf(C.shopItem("shield"), cfg), 25);
  assert.equal(C.insulationReduction(3, E.economyFrom({})), 50);
  assert.equal(C.insulationReduction(2, E.economyFrom({ shopConfig: { insulation_2: { reductionPct: 30 } } })), 30);
  assert.equal(C.itemEnabled(C.shopItem("insulation_1"), E.economyFrom({ insulationEnabled: false })), false);
});

// ------------------------------------------------------------ achievements
const pd = (over) => normPd(over);
const ids = (d, events = new Set()) => new Set(C.newlyEarned(d, events).map((a) => a.id));

test("a fresh survivor has nothing", () => assert.equal(ids(pd({ coins: 250 })).size, 0));

test("first blood and centurion", () => {
  const one = pd({ games: { A: { deaths: 1 } } });
  assert.ok(ids(one).has("first_blood"));
  assert.ok(!ids(one).has("centurion"));
  assert.ok(ids(pd({ games: { A: { deaths: 60 }, B: { deaths: 40 } } })).has("centurion"));
});

test("bankrupt and back needs a recovery", () => {
  assert.ok(!ids(pd({ everBankrupt: true, bankruptcyLevel: 1, coins: 0 })).has("bankrupt_back"));
  assert.ok(ids(pd({ everBankrupt: true, bankruptcyLevel: 0, coins: 40 })).has("bankrupt_back"));
  assert.ok(!ids(pd({ everBankrupt: false, bankruptcyLevel: 0, coins: 40 })).has("bankrupt_back"));
});

test("streak, level, prestige and insulation", () => {
  const got = ids(pd({ survivalStreak: 7, level: 25, prestigeCount: 1, insulationTier: 4, coins: 10000 }));
  for (const id of ["survivor_7", "level_10", "level_25", "prestige", "ghost_economy", "high_roller"]) assert.ok(got.has(id), id);
});

test("event badges only from their event", () => {
  assert.ok(!ids(pd({})).has("jackpot"));
  assert.deepEqual(ids(pd({}), new Set(["JACKPOT"])), new Set(["jackpot"]));
  assert.deepEqual(ids(pd({}), new Set(["SHIELD_BLOCKED", "CHAT_MESSAGE"])), new Set(["deflector", "comms_online"]));
});

test("owned badges are never granted twice", () => {
  assert.equal(ids(pd({ games: { A: { deaths: 1 } }, achievements: ["first_blood", "jackpot"] }), new Set(["JACKPOT"])).size, 0);
});

test("every badge id is unique", () => assert.equal(new Set(C.ACHIEVEMENTS.map((a) => a.id)).size, C.ACHIEVEMENTS.length));

// ------------------------------------------------------------ stats history
test("history keeps the newest days", () => {
  const keys = new Set([...Array.from({ length: 65 }, (_, i) => `2026-08-${String((i % 31) + 1).padStart(2, "0")}`), "2026-09-01", "2026-10-24"]);
  const prune = E.keysToPrune([...keys], 60);
  assert.equal(prune.length, Math.max(0, keys.size - 60));
  assert.ok(!prune.includes("2026-10-24"));
  assert.ok(prune.every((k) => k < "2026-10-24"));
});

test("series is chronological", () => {
  const m = { "2026-10-02": 5, "2026-09-30": 1, "2026-10-01": 3 };
  assert.deepEqual(E.series(m).map(([k]) => k), ["2026-09-30", "2026-10-01", "2026-10-02"]);
  assert.deepEqual(E.series(m, 2).map(([k]) => k), ["2026-10-01", "2026-10-02"]);
  assert.match(E.dayKey(Date.now()), /^\d{4}-\d{2}-\d{2}$/);
});

// ------------------------------------------------------------ weekly challenges (ChallengesTest)
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();

test("week key follows ISO weeks", () => {
  assert.equal(C.weekKey(at(2026, 10, 24)), "2026-W43");
  assert.equal(C.weekKey(at(2026, 10, 25)), "2026-W43");
  assert.equal(C.weekKey(at(2026, 10, 26)), "2026-W44");
  assert.equal(C.weekKey(at(2027, 1, 1)), "2026-W53");
  assert.equal(C.weekKey(at(2026, 1, 1)), "2026-W01");
  assert.equal(C.weekKey(at(2024, 12, 30)), "2025-W01");
});

test("the week ends next Monday at midnight", () => {
  const end = C.weekEndsAt(at(2026, 10, 24));
  const d = new Date(end);
  assert.equal(d.getDay(), 1);
  assert.equal(d.getHours(), 0);
  assert.equal(d.getDate(), 26);
  assert.ok(C.weekEndsAt(end) > end);
});

test("the weekly line-up is exactly the Android app's (dumped from Challenges.forWeek)", () => {
  const lines = readFileSync(new URL("./fixtures-app-weeks.txt", import.meta.url), "utf8").trim().split("\n").map((l) => l.trim());
  assert.equal(lines.length, 159);
  for (const line of lines) {
    const [week, ids] = line.trim().split("=");
    assert.equal(C.appChallengesForWeek(week).map((c) => c.id).join(","), ids, week);
  }
});

test("the web shows the app's line-up without the Wheel challenge, never two on one metric", () => {
  for (let w = 1; w <= 52; w++) {
    const key = `2026-W${String(w).padStart(2, "0")}`;
    const web = C.challengesForWeek(key);
    const app = C.appChallengesForWeek(key);
    assert.deepEqual(web.map((c) => c.id), app.filter((c) => !c.appOnly).map((c) => c.id));
    assert.equal(new Set(web.map((c) => c.metric)).size, web.length);
    assert.ok(!web.some((c) => c.metric === "spins"));
  }
});

test("progress and claimable", () => {
  const week = "2026-W43";
  const c = C.challengesForWeek(week)[0];
  const done = { [c.metric]: c.target + 5 };
  assert.equal(C.challengeProgress(c, done), c.target);
  assert.ok(C.claimableChallenges(week, week, done, []).some((x) => x.id === c.id));
  assert.ok(!C.claimableChallenges(week, week, done, [c.id]).some((x) => x.id === c.id));
  assert.equal(C.claimableChallenges(week, "2026-W42", done, []).length, 0);
});

test("pool ids are unique and the web pool has no Wheel challenge", () => {
  assert.equal(new Set(C.CHALLENGE_POOL.map((c) => c.id)).size, C.CHALLENGE_POOL.length);
  assert.ok(!C.CHALLENGE_POOL.some((c) => /spin|wheel/i.test(c.id + c.title + c.metric)));
});

// ------------------------------------------------------------ handles (UsernameRulesTest)
test("handle rules", () => {
  assert.equal(E.handleError("xX_Slayer_Xx"), null);
  assert.match(E.handleError(""), /Enter a handle/);
  assert.match(E.handleError("ab"), /at least 3/);
  assert.match(E.handleError("a".repeat(21)), /at most 20/);
  assert.match(E.handleError("1abc"), /start with a letter/);
  assert.match(E.handleError("bad name"), /underscores only/);
  assert.match(E.handleError("Admin"), /reserved/);
  assert.equal(E.handleOf({ uid: "abcd1234", username: "", displayName: "" }), "SURVIVOR-ABCD");
});
