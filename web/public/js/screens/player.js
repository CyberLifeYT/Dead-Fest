// Survivor screens: Home, Players, Black Market, Scratch Cards, Progression, Weekly Challenges, My Stats.
import { h, header, card, section, stat, pill, kv, empty, bar, btn, avatar, fmt, ago, countdownText, modal, confirmBox, barChart, lineChart, seg, toast } from "../ui.js";
import { S, act, cfg, now, settings, openSectors, standing, recoveryText, userById, go, rerender, perfOn, liteOn, refresh } from "../core.js";
import * as E from "/shared/economy.js";
import * as C from "/shared/catalog.js";


// ---------------------------------------------------------------- shared bits

function statusPills(u) {
  const d = u.pd;
  const out = [];
  if (d.shield) out.push(pill("🛡 Shield", "plasma"));
  if (d.luckyCoin) out.push(pill("🪙 Lucky", "amber"));
  if (d.insurance) out.push(pill("☂ Insured", "plasma"));
  if (d.insulationTier > 0) out.push(pill(`Insulation ${C.roman(d.insulationTier)}`, "amber"));
  if (d.prestigeCount > 0) out.push(pill(`Prestige ${d.prestigeCount}`, "prestige"));
  const s = standing(u);
  if (d.bankruptcyLevel > 0) out.push(pill(s.label, s.tone));
  return out;
}

// ---------------------------------------------------------------- the live feed (Sector net)

const FEED_FILTERS = [["all", "All"], ["deaths", "Deaths"], ["market", "Market"], ["progress", "Progress"], ["news", "News"], ["mine", "Mine"]];
const NEWS = ["ADMIN_BROADCAST", "WASTELAND_ALERT", "FIRMWARE_UPDATE", "ADMIN_TOGGLE", "IMAGES", "ADMIN"];
let feedFilter = (() => { try { return localStorage.getItem("df.feedFilter") || "all"; } catch { return "all"; } })();
let feedShown = 0;

/** What a line is about: its icon, colour and filter group. */
export function feedKind(e) {
  const m = e.message.toLowerCase();
  switch (e.category) {
    case "DEATH": return /^overload/.test(m) ? { ico: "⚡", tone: "amber", group: "deaths" } : { ico: "☠", tone: "ember", group: "deaths" };
    case "BLACK_MARKET":
      if (/curse/.test(m)) return { ico: "🩸", tone: "ember", group: "market" };
      if (/ration/.test(m)) return { ico: "🥫", tone: "amber", group: "market" };
      if (/scratch|won|jackpot/.test(m)) return { ico: "🎟", tone: "amber", group: "market" };
      if (/shield|block/.test(m)) return { ico: "🛡", tone: "plasma", group: "market" };
      return { ico: "🛒", tone: "amber", group: "market" };
    case "LEVEL_UP":
      if (/achievement/.test(m)) return { ico: "🏅", tone: "amber", group: "progress" };
      if (/challenge/.test(m)) return { ico: "🎯", tone: "toxic", group: "progress" };
      if (/prestige/.test(m)) return { ico: "💠", tone: "prestige", group: "progress" };
      return { ico: "⭐", tone: "prestige", group: "progress" };
    case "ADMIN_BROADCAST": case "WASTELAND_ALERT": return { ico: "📢", tone: "plasma", group: "news" };
    case "FIRMWARE_UPDATE": return { ico: "📲", tone: "plasma", group: "news" };
    case "IMAGES": return { ico: "🖼", tone: "toxic", group: "news" };
    default: return { ico: "•", tone: "mid", group: "news" };
  }
}

/** The message with survivors' names and coin amounts picked out (all as text nodes, never HTML). */
function feedText(message, names) {
  const out = [];
  const parts = names ? message.split(names) : [message];
  parts.forEach((part, i) => {
    if (i % 2 === 1) { out.push(h(`b.who${part === S.me.handle ? ".me" : ""}`, part)); return; }
    part.split(/(\d[\d,.]*\s+coins?|x\d+(?:\.\d+)?)/).forEach((t, j) => { if (t) out.push(j % 2 ? h("b.amt", t) : t); });
  });
  return out;
}

function dayLabel(ms) {
  const d = new Date(ms), today = new Date(now());
  const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(today) - start(d)) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString([], { weekday: diff < 7 ? "long" : undefined, day: "numeric", month: "short", year: d.getFullYear() !== today.getFullYear() ? "numeric" : undefined });
}

export function feedPanel(events, pageSize = 12) {
  if (!feedShown) feedShown = pageSize;
  const hideOthers = !settings.screens.othersTicker;
  const names = (() => {
    const list = [...new Set(S.users.map((u) => u.handle).filter(Boolean))].sort((a, b) => b.length - a.length);
    return list.length ? new RegExp(`(${list.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`) : null;
  })();
  const visible = (events || []).filter((e) => !hideOthers || e.userUid === S.me.uid || NEWS.includes(e.category));
  const counts = { all: visible.length };
  const tagged = visible.map((e) => {
    const k = feedKind(e);
    const mine = e.userUid === S.me.uid || (S.me.handle && e.message.includes(S.me.handle));
    counts[k.group] = (counts[k.group] || 0) + 1;
    if (mine) counts.mine = (counts.mine || 0) + 1;
    return { e, k, mine };
  });
  const picked = tagged.filter((x) => feedFilter === "all" || (feedFilter === "mine" ? x.mine : x.k.group === feedFilter));

  // Back-to-back repeats of the same line become one row with a count.
  const groups = [];
  for (const x of picked) {
    const last = groups[groups.length - 1];
    if (last && last.e.message === x.e.message && Math.abs(last.oldest - x.e.timestamp) < 6 * 3600000) { last.n++; last.oldest = x.e.timestamp; } else groups.push({ ...x, n: 1, oldest: x.e.timestamp });
  }
  const shown = groups.slice(0, feedShown);

  const rows = [];
  let day = "";
  for (const g of shown) {
    const label = dayLabel(g.e.timestamp);
    if (label !== day) { day = label; rows.push(h("div.feed-day", h("span", label))); }
    rows.push(h(`div.feed-row${g.mine ? ".mine" : ""}`, { vars: { "--c": `var(--${g.k.tone})` } },
      h("span.feed-ico", { "aria-hidden": "true" }, g.k.ico),
      h("div.feed-msg", feedText(g.e.message, names), g.n > 1 ? h("span.feed-x", { title: `${g.n} times in a row` }, `×${g.n}`) : null),
      h("time.feed-when", { datetime: new Date(g.e.timestamp).toISOString(), title: new Date(g.e.timestamp).toLocaleString() }, ago(g.e.timestamp, now()))));
  }

  const chips = h("div.feed-chips", { role: "group", "aria-label": "Filter the feed" }, FEED_FILTERS.map(([k, label]) =>
    h(`button${feedFilter === k ? ".on" : ""}`, { type: "button", "aria-pressed": String(feedFilter === k), disabled: k !== "all" && !counts[k],
      onclick: () => { feedFilter = k; feedShown = pageSize; try { localStorage.setItem("df.feedFilter", k); } catch { /* private mode */ } rerender({ soft: true }); } },
    label, counts[k] ? h("span.n", String(Math.min(99, counts[k]))) : null)));

  const body = !events || !events.length ? empty("📡", "Awaiting wasteland transmission...", "Deaths, purchases and broadcasts appear here.")
    : !shown.length ? empty("🔎", "Nothing here yet", feedFilter === "mine" ? "Your deaths, buys and level-ups will show up here." : "Nothing of this kind in the recent feed.")
      : h("div.feed2", rows);
  const more = groups.length > shown.length ? h("button.btn.ghost.block.feed-more", { type: "button", onclick: () => { feedShown += 20; rerender({ soft: true }); } }, `Show ${Math.min(20, groups.length - shown.length)} more`) : null;

  return card({ class: "feed-card" },
    h("div.feed-head", h("h3", h("span.live-dot"), " Sector net")),
    chips, body, more);
}

function sectorPicker(title, sectors, onPick, extra = null) {
  modal((close) => h("div", h("h3", title), extra,
    sectors.length ? h("div.list", sectors.map((s) => h("div.item.tap", { onclick: () => { close(); onPick(s); }, role: "button", tabindex: "0" },
      h("div.grow", h("b", s)), h("span.muted.small", `${fmt((S.me.pd.games[s] || {}).deaths || 0)} deaths`))))
      : empty("🗺", "No open sectors", "An admin needs to add or unlock a sector."),
    h("div.actions", btn("Cancel", close, "ghost"))));
}

function deathReport(r) {
  const t = r.outcome.tax;
  const lines = [kv(`Base tax (${t.tier})`, fmt(t.baseTax), "amber")];
  if (t.insulationSaved > 0) lines.push(kv(`Wealth Insulation ${C.roman(t.insulationTier)} (−${t.insulationReductionPct}%)`, `−${fmt(t.insulationSaved)}`, "toxic"));
  if (t.insuranceUsed) lines.push(kv(`Insurance (−${t.insurancePct}%)`, `−${fmt(t.insuranceSaved)}`, "toxic"));
  lines.push(kv("Casualty tax paid", fmt(t.finalTax), "ember"), kv("Balance", `${fmt(r.outcome.coinsBefore)} → ${fmt(r.outcome.coinsAfter)}`, "amber"));
  if (r.xp) lines.push(kv("XP", `+${fmt(r.xp.gained)}`, "prestige"));
  const lv = r.outcome.levelAfter;
  modal((close) => h("div", h("div.kicker.ember", "Death recorded"), h("h3", r.game),
    r.overloadMultiplier > 1 ? h("div.banner", { vars: { "--c": "var(--amber)" } }, `⚡ OVERLOAD x${r.overloadMultiplier}: every survivor gets ${fmt(r.reward)} coins`) : null,
    h("div", lines),
    lv > r.outcome.levelBefore ? h("div.banner", { vars: { "--c": "var(--ember)" }, style: { marginTop: "12px" } },
      lv === 2 ? "BANKRUPTCY LEVEL 2. Survive a full day with coins in hand to recover." : "BANKRUPT. Survival payouts are halved until your balance is above 0.") : null,
    h("p.muted.small", `${fmt(r.survivorsPaid)} survivor${r.survivorsPaid === 1 ? "" : "s"} collected the Mutual Survival Reward.`),
    h("div.actions", btn("Understood", close, "primary"))));
}

async function recordDeath() {
  const g = S.global;
  if (g.lockdownActive) return toast("Dead-Fest is in lockdown. Death recording is locked.", { tone: "ember" });
  sectorPicker("Where did you fall, survivor?", openSectors(), async (sector) => {
    if (settings.screens.confirmDeath) {
      const t = E.computeTax(S.me.pd.coins, S.me.pd.insulationTier, C.insulationReduction(S.me.pd.insulationTier, cfg()), S.me.pd.insurance, cfg().insurancePct);
      if (!(await confirmBox(`Record a death in ${sector}?`, `Casualty tax: ${fmt(t.finalTax)} coins.`, { ok: "Record death" }))) return;
    }
    const r = await act("/api/death", { game: sector });
    if (r) deathReport(r);
  });
}

// ================================================================ HOME

function homeScreen() {
  const me = S.me, d = me.pd, g = S.global, ec = cfg();
  const t = now();
  const canClaim = E.canClaimDaily(d.lastDailyClaim, t);
  const daily = d.dailyUpgradeOwned ? ec.dailyUpgraded : ec.dailyBase;
  const total = E.totalDeaths(d);
  const online = S.users.filter((u) => u.online).length;
  const xpNeed = E.xpForLevel(d.level, ec.xp);
  const sectors = g.games || [];

  const banners = [];
  if (g.lockdownActive) banners.push(h("div.banner", { vars: { "--c": "var(--ember)" } }, "🔒 DEAD-FEST IS IN LOCKDOWN. Core protocol actions are restricted by an administrator."));
  if (g.overloadLive) banners.push(h("div.banner", { vars: { "--c": "var(--amber)" } }, `⚡ SECTOR OVERLOAD: ${g.overloadedSector}. Deaths here pay every survivor x${g.multiplier} and earn x${g.multiplier} XP.`,
    g.overloadEndsAt > 0 ? h("span.small", " · ", h("span.mono", { dataset: { until: g.overloadEndsAt } }, countdownText(g.overloadEndsAt - t)), " left") : null));
  if (g.flashSaleLive) banners.push(h("a.banner", { href: "#/shop", vars: { "--c": "var(--toxic)" }, style: { textDecoration: "none", color: "inherit" } }, `🏷 FLASH SALE: everything in the Black Market is ${ec.flashSale.pct}% off.`));
  const rec = recoveryText(me);

  const profile = card({ class: "hot" },
    h("div.row", avatar(me, "lg"), h("div.grow",
      h("div", { style: { font: "700 22px var(--display)", letterSpacing: ".05em" } }, me.handle),
      h("div.muted.small", d.title || "Survivor", " · ", h("span.prestige", `LV ${d.level}`)),
      h("div.row.wrap", { style: { marginTop: "6px", gap: "6px" } }, statusPills(me)))),
    h("div", { style: { marginTop: "14px" } }, h("div.row.between.small", h("span.muted", `${fmt(d.xp)} / ${fmt(xpNeed)} XP`), h("span.muted", d.level >= ec.xp.maxLevel ? "MAX LEVEL" : `Next: LV ${d.level + 1}`)),
      bar(E.levelProgress(d.xp, d.level, ec.xp))),
    h("div.stat-strip", { style: { marginTop: "16px" } },
      stat(fmt(d.coins), "Coins", "amber"), stat(fmt(total), "Your deaths", "ember"), taxStat(E.effectiveRateLabel(d.coins, C.insulationReduction(d.insulationTier, ec))), stat(fmt(d.survivalStreak || 0), "Day streak", "toxic")),
    rec ? h("p.small.ember", { style: { marginBottom: 0 } }, rec) : null);

  const rations = card({ class: canClaim ? "amberish" : "" },
    h("div.row.between", h("div", h("h3", "Daily rations"), h("div.muted.small", d.dailyUpgradeOwned ? "Upgraded rations, once a day" : "Free coins once a day")),
      canClaim ? btn(`Claim ${fmt(daily)}`, async () => { const r = await act("/api/daily"); if (r) toast(`+${fmt(r.amount)} coins${r.survivalBonusXp ? ` · survived a full day: +${r.survivalBonusXp} XP` : ""}`, { tone: "amber", title: "Rations claimed" }); }, "amber")
        : h("div", { style: { textAlign: "right" } }, h("div.low.small", "Next drop in"), h("div.num.mono", { dataset: { until: E.nextReset(t) } }, countdownText(E.nextReset(t) - t)))));

  const deathCost = E.computeTax(d.coins, d.insulationTier, C.insulationReduction(d.insulationTier, ec), d.insurance, ec.insurancePct).finalTax;
  const blocked = g.lockdownActive ? "An admin has locked death recording" : !openSectors().length ? "No sector is open right now" : "";
  const recordBtn = h("button.record", { type: "button", onclick: recordDeath, disabled: !!blocked },
    h("span.rec-skull", { "aria-hidden": "true" }, "☠"),
    h("span.rec-text", h("span.rec-title", "Record a death"),
      h("span.rec-cost", blocked || (deathCost > 0 ? `Costs you ${fmt(deathCost)} coins right now${d.insurance ? " (insured)" : ""}` : "Costs you nothing right now"))));

  const nextEvent = g.nextEventEnabled && (g.nextEventName || g.nextEventStartsAt || (g.nextEventGames || []).length) ? card(
    h("div.kicker.prestige", "Next Dead-Fest"), h("h3", g.nextEventName || "Next Dead-Fest"),
    g.nextEventStartsAt > 0 ? (g.nextEventStartsAt > t ? h("div.num", { style: { fontSize: "22px" }, dataset: { until: g.nextEventStartsAt } }, countdownText(g.nextEventStartsAt - t)) : pill("LIVE NOW", "toxic")) : h("div.muted.small", "Date to be announced"),
    (g.nextEventGames || []).length ? h("div.row.wrap", { style: { marginTop: "8px", gap: "6px" } }, g.nextEventGames.map((x, i) => pill(`${i + 1}. ${x}`))) : null,
    g.nextEventNotes ? h("p.muted.small", g.nextEventNotes) : null) : null;

  const video = g.showFeaturedVideo && g.featuredVideoUrl ? featuredVideo(g.featuredVideoUrl) : null;

  const world = card(h("div.stat-strip.s3",
    stat(fmt(g.grandTotal), "Global eliminations", "ember"), stat(h("span", settings.screens.onlineDots ? h("span.live-dot") : null, " ", fmt(online)), "Online", "toxic"), stat(fmt(S.users.length), "Survivors")));

  const sectorCard = card(h("h3", "Active sectors"),
    sectors.length ? h("div.list", sectors.map((s) => {
      const locked = (g.lockedGames || []).includes(s);
      const over = g.overloadLive && g.overloadedSector.toLowerCase() === s.toLowerCase();
      return h("div.item", h("div.grow", h("b", { class: locked ? "low" : "" }, s)), over ? pill("OVERLOAD", "amber") : null, locked ? pill("LOCKED", "low") : pill("LIVE", "toxic"),
        h("span.num.ember", { style: { minWidth: "34px", textAlign: "right" } }, fmt((d.games[s] || {}).deaths || 0)));
    })) : empty("🗺", "No sectors configured yet."));

  return h("div",
    header(`Command center`, g.currentSeasonName, h("a.btn.small.ghost", { href: "#/alerts" }, "🔔 Alerts", S.unread ? pill(String(S.unread), "ember") : null)),
    banners,
    h("div.grid.g2.home", h("div.stack", profile, recordBtn, rations, nextEvent), h("div.stack", world, video, sectorCard,
      settings.screens.homeFeed ? feedPanel(S.feed, liteOn() ? 8 : 12) : null)));
}
/** "20% of balance" / "flat 25 coins" as a big number with the rest small, so it fits a stat tile. */
function taxStat(label) {
  const m = /^(?:(flat)\s+)?([\d.,]+%?)\s*(.*)$/.exec(label) || [];
  return h("div.stat", h("div.v", m[2] || label, m[2] ? h("small", ` ${m[3]}${m[1] ? " flat" : ""}`.trimEnd()) : null), h("div.l", "Tax on death"));
}
const frag = (...k) => { const f = document.createDocumentFragment(); f.append(...k.filter(Boolean)); return f; };

function featuredVideo(url) {
  const m = String(url).match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/);
  if (!m || liteOn() || perfOn()) return card(h("h3", "Featured"), h("a", { href: url, target: "_blank", rel: "noopener" }, "Watch the featured video"));
  return card({ style: { padding: "0", overflow: "hidden" } }, h("iframe", { src: `https://www.youtube-nocookie.com/embed/${m[1]}`, title: "Featured video", loading: "lazy",
    allow: "encrypted-media; picture-in-picture", allowfullscreen: true, style: { width: "100%", aspectRatio: "16/9", border: "0", display: "block" } }));
}

// ================================================================ PLAYERS

let playerQuery = "";
function playersScreen() {
  const list = S.users.slice().sort((a, b) => b.pd.coins - a.pd.coins);
  const search = h("input.input", { type: "search", placeholder: "Search survivors...", value: playerQuery, oninput: (e) => { playerQuery = e.target.value; rows.replaceChildren(...renderRows()); } });
  const renderRows = () => {
    const ql = playerQuery.trim().toLowerCase();
    const items = ql ? list.filter((u) => u.handle.toLowerCase().includes(ql) || (u.displayName || "").toLowerCase().includes(ql)) : list;
    if (!items.length) return [empty("🔎", "No matches", `No survivor matches "${playerQuery}".`)];
    return items.map((u) => {
      const rank = list.indexOf(u) + 1;
      return h("div.item.tap", { role: "button", tabindex: "0", onclick: () => dossier(u.uid) },
        h(`span.rank${rank <= 3 ? `.top.r${rank}` : ""}`, rank <= 3 ? ["🥇", "🥈", "🥉"][rank - 1] : `#${rank}`), avatar(u, "", settings.screens.onlineDots && u.online),
        h("div.grow", h("div.ellipsis", h("b", u.handle), u.uid === S.me.uid ? pill("YOU", "ember") : null, u.admin ? pill("ADMIN", "plasma") : null),
          h("div.small.muted.ellipsis", `LV ${u.pd.level} · ${u.pd.title || "Survivor"} · ${fmt(E.totalDeaths(u.pd))} deaths`)),
        h("div", { style: { textAlign: "right" } }, h("div.num.amber", fmt(u.pd.coins)), u.pd.bankruptcyLevel ? pill(standing(u).label, "ember") : null));
    });
  };
  const rows = h("div.list", renderRows());
  return h("div", header("Survivor network", `${list.length} survivors, richest first`, pill(`${S.users.filter((u) => u.online).length} ONLINE`, "toxic")),
    h("div", { style: { marginBottom: "var(--gap)" } }, search), card(rows));
}

export function dossier(uid) {
  const u = userById(uid);
  if (!u) return;
  const d = u.pd;
  const st = standing(u);
  const games = Object.entries(d.games || {}).filter(([, s]) => s.deaths > 0).sort((a, b) => b[1].deaths - a[1].deaths);
  const rec = recoveryText(u);
  modal((close) => h("div",
    h("div.kicker.low", "Survivor dossier"),
    h("div.row", avatar(u, "lg", u.online), h("div.grow", h("h3", u.handle), h("div.muted.small", `${d.title || "Survivor"} · LV ${d.level}`),
      h("div.small", u.online ? h("span.toxic", "ONLINE") : h("span.low", `OFFLINE · ${ago(u.lastSeen, now())}`)))),
    d.bio ? h("p", { style: { whiteSpace: "pre-wrap" } }, d.bio) : null,
    h("div.row.wrap", { style: { gap: "6px", margin: "10px 0" } }, statusPills(u)),
    h("div.grid.g3", { style: { margin: "12px 0" } }, stat(fmt(d.coins), "Bank coins", "amber"), stat(fmt(E.totalDeaths(d)), "Total deaths", "ember"), stat(st.label, "Standing", st.tone)),
    rec ? h("p.small.ember", rec) : null,
    section("Survival stats"),
    games.length ? h("div", games.map(([g, s]) => kv(g, fmt(s.deaths), "ember"))) : h("p.muted", "No deaths recorded."),
    (d.achievements || []).length ? frag(section("Achievements"), h("div.row.wrap", { style: { gap: "6px" } }, d.achievements.map((id) => pill((C.achievement(id) || { title: id }).title, "amber")))) : null,
    h("div.actions", btn("Close", close, "ghost"))));
}

// ================================================================ BLACK MARKET

const ITEM_ICONS = { shield: "🛡", curse: "🪄", double_curse: "🔥", revive: "💉", lucky_coin: "🪙", insurance: "☂", ration_upgrade: "📦", insulation_1: "🏦", insulation_2: "🏦", insulation_3: "🏦", insulation_4: "👻" };
let shopTab = "ALL";

function liveDescription(item, ec) {
  if (item.id === "insurance") return `Absorbs ${ec.insurancePct}% of your next casualty tax. One use.`;
  if (item.id === "ration_upgrade") return `Daily rations ${fmt(ec.dailyBase)} → ${fmt(ec.dailyUpgraded)} coins, permanently.`;
  if (C.isInsulation(item)) return `${item.description}: −${C.reductionOf(item, ec)}% casualty tax.`;
  return item.description;
}

function itemState(item, d, ec, g) {
  if (!C.itemEnabled(item, ec) || (item.id === "revive" && g.reviveEnabled === false)) return { label: "DISABLED", can: false };
  if (item.id === "shield" && d.shield) return { label: "ARMED", can: false };
  if (item.id === "lucky_coin" && d.luckyCoin) return { label: "ARMED", can: false };
  if (item.id === "insurance" && d.insurance) return { label: "ARMED", can: false };
  if (item.id === "ration_upgrade" && d.dailyUpgradeOwned) return { label: "OWNED", can: false };
  if (C.isInsulation(item)) {
    if (d.insulationTier >= item.tier) return { label: "OWNED", can: false };
    if (d.insulationTier !== item.requiresTier) return { label: `NEEDS TIER ${C.roman(item.requiresTier)}`, can: false };
  }
  if (item.id === "revive" && E.totalDeaths(d) === 0) return { label: "NO DEATHS", can: false };
  return { label: null, can: true };
}

async function buy(item) {
  const ec = cfg();
  const price = C.priceOf(item, ec, now());
  if (S.me.pd.coins < price) return toast(`Not enough coins for ${item.name}.`, { tone: "ember" });
  if (C.isCurse(item)) {
    const targets = S.users.filter((u) => u.uid !== S.me.uid);
    if (!targets.length) return toast("There's nobody else to curse yet.", { tone: "ember" });
    return modal((close) => h("div", h("h3", `${item.name}: pick a target`), h("p.muted.small", `${fmt(price)} coins · +${item.curseDeaths} death${item.curseDeaths > 1 ? "s" : ""}. A Shield blocks it.`),
      h("div.list", targets.map((t) => h("div.item.tap", { role: "button", tabindex: "0", onclick: () => { close(); sectorPicker(`Curse ${t.handle} in which sector?`, openSectors(), async (sector) => {
        const r = await act("/api/shop/buy", { item: item.id, target: t.uid, sector });
        if (r) toast(r.toast, { tone: r.outcome === "BLOCKED_BY_SHIELD" ? "plasma" : "prestige" });
      }); } }, avatar(t, "sm"), h("div.grow", h("b", t.handle), h("div.small.muted", t.pd.shield ? "🛡 Shield armed" : `${fmt(E.totalDeaths(t.pd))} deaths`))))),
      h("div.actions", btn("Cancel", close, "ghost"))));
  }
  if (settings.screens.confirmPurchases && !(await confirmBox(`Buy ${item.name}?`, `${liveDescription(item, ec)}\n\nCost: ${fmt(price)} coins.`, { ok: `Buy · ${fmt(price)}` }))) return;
  const r = await act("/api/shop/buy", { item: item.id });
  if (r) toast(r.toast, { tone: "toxic" });
}

function shopScreen() {
  const g = S.global, ec = cfg(), d = S.me.pd;
  const sale = g.flashSaleLive;
  const notice = g.lockdownActive ? card({ class: "notice" }, h("div.ico", "🔒"), h("div", h("h3", "System lockdown active"), h("p.muted", "The Black Market is frozen by an administrator.")))
    : g.marketEnabled === false ? card({ class: "notice" }, h("div.ico", "🚫"), h("div", h("h3", "Black Market closed"), h("p.muted", "An admin has closed the market for now."))) : null;
  const tabs = h("div.tabs", [["ALL", "All"], ["COMBAT", "Combat"], ["ECONOMY", "Economy"], ["INSULATION", "Insulation"], ["TITLES", "Titles"]].map(([k, l]) =>
    h(`button${shopTab === k ? ".on" : ""}`, { type: "button", onclick: () => { shopTab = k; rerender(); } }, l)));
  const price = (base) => h("div.price", sale && base > 0 ? h("s", fmt(base)) : null, fmt(E.applySale(ec.flashSale, base, now())));
  let body;
  if (shopTab === "TITLES") {
    body = h("div.grid.g3", C.TITLES.map((o) => {
      const owned = o.price === 0 || d.ownedTitles.includes(o.title);
      const equipped = (d.title || "").toUpperCase() === o.title;
      return card({ class: "item-card" }, h("div.top", h("div.ic", { vars: { "--c": "var(--prestige)" } }, "🏷"), h("div.grow", h("h3", o.title), h("div.sub", o.description))),
        h("div.row.between", owned ? pill(equipped ? "EQUIPPED" : "OWNED", "toxic") : price(o.price),
          owned ? (equipped ? null : btn("Equip", () => act("/api/equip", { field: "title", value: o.title }, { success: `Equipped ${o.title}` }), "small"))
            : btn("Buy", async () => { if (settings.screens.confirmPurchases && !(await confirmBox(`Buy the ${o.title} title?`, `${fmt(E.applySale(ec.flashSale, o.price, now()))} coins. It's equipped straight away.`, { ok: "Buy" }))) return; act("/api/shop/title", { title: o.title }, { success: (r) => r.toast }); }, "small amber")));
    }));
  } else {
    const items = C.SHOP_ITEMS.filter((i) => shopTab === "ALL" || i.category === shopTab);
    body = h("div.grid.g3", items.map((item) => {
      const st = itemState(item, d, ec, g);
      const blocked = !!notice;
      return card({ class: "item-card" },
        h("div.top", h("div.ic", { vars: { "--c": `var(--${item.accent})` } }, ITEM_ICONS[item.id]), h("div.grow", h("h3", item.name), h("div.sub", liveDescription(item, ec)))),
        h("div.row.between", price(C.basePrice(item, ec)), st.label ? pill(st.label, st.label === "DISABLED" ? "low" : "toxic")
          : h("button.btn.small.primary", { type: "button", disabled: blocked || d.coins < C.priceOf(item, ec, now()), onclick: () => buy(item) }, "Buy")));
    }));
  }
  const insulationInfo = shopTab === "INSULATION" ? card(h("h3", "Your casualty tax"), h("p.muted", `Right now a death costs ${E.effectiveRateLabel(d.coins, C.insulationReduction(d.insulationTier, ec))}.`),
    h("div.small.low", "Tiers: flat 25 up to 500 coins · 15% over 500 · 20% over 1,000 · 30% over 5,000. Insulation cuts it, then Insurance absorbs part of what's left.")) : null;
  const scratchCard = shopTab !== "COMBAT" && shopTab !== "TITLES" && ec.scratchEnabled ? card({ class: "tap amberish", onclick: () => go("scratch") },
    h("div.row", h("div.ic", { style: { fontSize: "26px" } }, "🎟"), h("div.grow", h("h3", "Scratch cards"), h("div.sub", `${fmt(ec.scratchCost)} coins a card. Coins, shields and lucky coins inside.`)), h("span.btn.small", "Open"))) : null;
  return h("div", header("Black market", "Spend coins on protection, upgrades and curses", h("div.num.amber", `${fmt(d.coins)} coins`)),
    sale ? h("div.banner", { vars: { "--c": "var(--toxic)" } }, `🏷 FLASH SALE: ${ec.flashSale.pct}% off everything`, ec.flashSale.endsAt > 0 ? h("span", " · ", h("span.mono", { dataset: { until: ec.flashSale.endsAt } }, countdownText(ec.flashSale.endsAt - now())), " left") : null) : null,
    notice, tabs, insulationInfo, body, scratchCard ? h("div", { style: { marginTop: "var(--gap)" } }, scratchCard) : null);
}

// ================================================================ SCRATCH CARDS

let lastScratch = null;
function scratchScreen() {
  const g = S.global, ec = cfg(), d = S.me.pd;
  const pool = S.prizes.filter((p) => p.enabled);
  const notice = g.lockdownActive ? ["🔒", "System lockdown active", "Scratch Cards are frozen by an administrator."]
    : !ec.scratchEnabled ? ["🎟", "Scratch Cards offline", "An admin has switched Scratch Cards off for now."]
      : !pool.length ? ["📦", "No prizes stocked", "An admin needs to stock the prize pool first."] : null;
  const odds = E.chances(pool.map((p) => p.weight));
  const cardEl = h("div.scratch", { vars: { "--prize": lastScratch ? lastScratch.prize.color : "var(--amber)" } },
    lastScratch ? h("div", h("div.kicker.low", lastScratch.outcome), h("div.prize", lastScratch.prize.label),
      h("div.muted", lastScratch.convertedItem ? `Already had it: cashed in for ${fmt(lastScratch.coinsWon)} coins`
        : lastScratch.coinsWon > 0 ? `+${fmt(lastScratch.coinsWon)} coins${lastScratch.luckyUsed ? " (LUCKY x2)" : ""}` : lastScratch.outcome === "ITEM" ? "Added to your kit" : "Nothing this time"))
      : h("div", h("div.prize", "🎟"), h("div.muted", `Buy a card for ${fmt(ec.scratchCost)} coins`)));
  if (lastScratch && !lastScratch.revealed && !perfOn()) coverCard(cardEl, () => { lastScratch.revealed = true; });
  const buyBtn = h("button.btn.amber.big.block", { type: "button", disabled: !!notice || d.coins < ec.scratchCost, onclick: async () => {
    buyBtn.disabled = true;
    const r = await act("/api/scratch", {});
    if (r) lastScratch = { ...r, revealed: perfOn() };
    rerender();
  } }, d.coins < ec.scratchCost ? `Need ${fmt(ec.scratchCost)} coins` : `Scratch a card · ${fmt(ec.scratchCost)}`);
  return h("div", header("Scratch cards", null, h("div.num.amber", `${fmt(d.coins)} coins`)),
    notice ? card({ class: "notice" }, h("div.ico", notice[0]), h("div", h("h3", notice[1]), h("p.muted", notice[2]))) : null,
    h("div.grid.g2", h("div.stack", cardEl, buyBtn, d.luckyCoin ? h("div.banner", { vars: { "--c": "var(--amber)" } }, "🪙 Lucky Coin armed: your next coin win is doubled.") : null,
      h("p.small.low", "The prize is settled the moment you pay, so leaving the screen can't change it.")),
    card(h("h3", "Prize odds"), pool.length ? h("div.list.odds", pool.map((p, i) => h("div.item", h("span.swatch", { vars: { "--c": p.color } }), h("div.grow", p.label),
      h("span.muted", p.type === "coins" ? `${fmt(C.prizeCoins(p))} coins` : p.type === "none" ? "—" : p.type === "shield" ? "Shield" : "Lucky Coin"), h("span.mono", `${odds[i].toFixed(1)}%`)))) : h("p.muted", "No prizes yet."))));
}

/** A scratchable foil over the result (pointer drag). Skipped entirely in Performance Mode. */
function coverCard(el, onDone) {
  const c = h("canvas", { "aria-label": "Scratch to reveal", role: "img" });
  el.append(c);
  requestAnimationFrame(() => {
    const r = el.getBoundingClientRect();
    c.width = r.width; c.height = r.height;
    const x = c.getContext("2d");
    const grad = x.createLinearGradient(0, 0, c.width, c.height);
    grad.addColorStop(0, "#8a8a99"); grad.addColorStop(0.5, "#c9c9d6"); grad.addColorStop(1, "#7a7a88");
    x.fillStyle = grad; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = "#2a2a35"; x.font = "700 20px Chakra Petch, sans-serif"; x.textAlign = "center"; x.fillText("SCRATCH TO REVEAL", c.width / 2, c.height / 2);
    x.globalCompositeOperation = "destination-out";
    let down = false, scratched = 0;
    const scratch = (e) => {
      if (!down) return;
      const b = c.getBoundingClientRect();
      x.beginPath(); x.arc(e.clientX - b.left, e.clientY - b.top, 22, 0, Math.PI * 2); x.fill();
      if (++scratched > 40) { c.remove(); onDone(); }
    };
    c.addEventListener("pointerdown", (e) => { down = true; c.setPointerCapture(e.pointerId); scratch(e); });
    c.addEventListener("pointermove", scratch);
    c.addEventListener("pointerup", () => { down = false; });
    c.addEventListener("dblclick", () => { c.remove(); onDone(); });
    c.addEventListener("keydown", (e) => { if (e.key === "Enter") { c.remove(); onDone(); } });
    c.tabIndex = 0;
  });
}

// ================================================================ PROGRESSION

function progressionScreen() {
  const d = S.me.pd, ec = cfg(), xpc = ec.xp;
  const rewards = S.rewards.length ? S.rewards : C.DEFAULT_LEVEL_REWARDS;
  const max = d.level >= xpc.maxLevel;
  const equipped = (r) => (r.type === "color" ? (d.color || "").toUpperCase() === r.value.toUpperCase() : r.type === "frame" ? d.avatarFrame === r.value : (d.title || "") === r.value);
  const field = { color: "color", frame: "avatarFrame", title: "title" };
  return h("div", header("Progression", "Levels, rewards and prestige"),
    h("div.grid.g2",
      card({ class: "hot" }, h("div.row", avatar(S.me, "lg"), h("div.grow", h("div.num", { style: { fontSize: "30px" } }, `LV ${d.level}`), h("div.muted", `Level ${d.level} of ${xpc.maxLevel}`), d.prestigeCount ? pill(`Prestige ${d.prestigeCount}`, "prestige") : null)),
        h("div", { style: { marginTop: "12px" } }, bar(E.levelProgress(d.xp, d.level, xpc))),
        h("div.grid.g3", { style: { marginTop: "12px" } }, stat(fmt(d.xp), "XP"), stat(max ? "MAX" : fmt(E.xpForLevel(d.level, xpc) - d.xp), "To next level", "prestige"), stat(fmt(d.prestigeCount), "Prestiges", "prestige")),
        h("div", { style: { marginTop: "14px" } }, max ? frag(h("p.muted.small", "You've hit the cap. Reset to level 1 for a permanent badge. You keep every reward you've unlocked and gain the Prestige frame."),
          btn(`Enter prestige ${d.prestigeCount + 1}`, async () => { if (await confirmBox(`Enter prestige ${d.prestigeCount + 1}?`, "Your level and XP reset to 1 / 0. You keep every reward you've unlocked, gain a permanent prestige badge and the Prestige frame.", { ok: "Prestige" })) act("/api/prestige", {}, { success: (r) => `PRESTIGE ${r.prestigeCount} UNLOCKED. Back to level 1, legend.` }); }, "primary block"))
          : h("p.muted.small", `Reach level ${xpc.maxLevel} to prestige. Prestiges so far: ${d.prestigeCount}`))),
      card(h("h3", "How to earn XP"), kv("Recording a death", `+${xpc.death} XP`, "prestige"), kv("Surviving a full day (claim rations)", `+${xpc.survivalDay} XP`, "prestige"),
        kv("Black Market purchase", `+${xpc.purchase} XP`, "prestige"), kv("Scratch card", `+${xpc.scratch} XP`, "prestige"), kv("Weekly challenges", "bonus XP", "prestige"),
        h("p.small.low", "Sector Overload multiplies death XP."))),
    section("Reward track"),
    card(h("div.list", rewards.map((r) => {
      const open = C.rewardUnlocked(r, d.level, d.prestigeCount);
      const on = equipped(r);
      return h("div.item", h("div", { style: { width: "54px" } }, h("div.num", { class: open ? "prestige" : "low" }, `LV ${r.level}`)),
        r.type === "color" ? h("span.swatch", { vars: { "--c": r.value }, style: { width: "22px", height: "22px" } }) : h("span", r.type === "frame" ? "🖼" : "🏷"),
        h("div.grow", h("b", { class: open ? "" : "low" }, r.label), h("div.small.muted", r.type === "color" ? "Badge colour" : r.type === "frame" ? "Avatar frame" : "Title")),
        !open ? pill("LOCKED", "low") : on ? pill("EQUIPPED", "toxic") : btn("Equip", () => act("/api/equip", { field: field[r.type], value: r.value }, { success: "Equipped" }), "small"));
    }),
    d.prestigeCount > 0 ? h("div.item", h("div", { style: { width: "54px" } }, h("div.num.prestige", "P")), h("span", "🖼"), h("div.grow", h("b", "Prestige frame"), h("div.small.muted", "Avatar frame")),
      d.avatarFrame === "prestige" ? pill("EQUIPPED", "toxic") : btn("Equip", () => act("/api/equip", { field: "avatarFrame", value: "prestige" }, { success: "Avatar frame equipped" }), "small")) : null,
    d.avatarFrame && d.avatarFrame !== "none" ? h("div.item", h("div.grow", h("span.muted", "Remove avatar frame")), btn("Remove", () => act("/api/equip", { field: "avatarFrame", value: "none" }), "small ghost")) : null)));
}

// ================================================================ WEEKLY CHALLENGES

const CHALLENGE_ICONS = { chats: "💬", comments: "💭", curses: "🩸", images: "🖼", purchases: "🛒", rations: "🥫", reactions: "❤", scratches: "🎟", spins: "🎡" };
function challengesScreen() {
  const d = S.me.pd;
  const week = C.weekKey(now());
  const stats = d.weekKey === week ? d.weeklyStats : {};
  const claimed = d.weekKey === week ? d.weeklyClaimed : [];
  const list = C.challengesForWeek(week);
  const ends = C.weekEndsAt(now());
  return h("div", header("Weekly challenges", `Week ${String(week).split("-W")[1] || week}`, h("div.muted", "Resets in ", h("span.mono", { dataset: { until: ends } }, countdownText(ends - now())))),
    h("p.muted", "Everyone gets the same four challenges each week. Progress resets on Monday at midnight."),
    h("div.grid.g2", list.map((c) => {
      const p = C.challengeProgress(c, stats);
      const done = claimed.includes(c.id);
      const ready = !done && p >= c.target;
      const pct = Math.min(100, Math.round((p / c.target) * 100));
      return card({ class: `challenge${ready ? " toxicish" : ""}${done ? " done" : ""}` },
        h("div.row", { style: { alignItems: "flex-start", gap: "12px" } }, h("span.ch-ico", { "aria-hidden": "true" }, CHALLENGE_ICONS[c.metric] || "🎯"),
          h("div.grow", h("h3", c.title), h("div.small", h("span.amber", `${fmt(c.coins)} coins`), h("span.low", " · "), h("span.prestige", `${fmt(c.xp)} XP`))),
          h("div.ch-pct", { class: ready || done ? "toxic" : "" }, `${pct}%`)),
        h("div", { style: { margin: "12px 0 6px" } }, bar(p / c.target, ready || done ? "toxic" : "")),
        h("div.small.muted", { style: { marginBottom: "12px" } }, `${fmt(Math.min(p, c.target))} of ${fmt(c.target)}`),
        done ? pill("CLAIMED", "toxic") : h("button.btn.small.toxic", { type: "button", disabled: !ready, onclick: () => act("/api/challenges/claim", { id: c.id }, { success: `+${fmt(c.coins)} coins and +${fmt(c.xp)} XP` }) }, ready ? "Claim reward" : "In progress"));
    })));
}

// ================================================================ MY STATS

let statsRange = 30;
function statsScreen() {
  const d = S.me.pd;
  const coinSeries = E.series(d.coinHistory, statsRange);
  const days = [];
  for (let i = 13; i >= 0; i--) { const t = now() - i * 86400000; days.push(E.dayKey(t)); }
  const perDay = days.map((k) => d.deathsByDay[k] || 0);
  const bySector = Object.entries(d.games).filter(([, s]) => s.deaths > 0).sort((a, b) => b[1].deaths - a[1].deaths);
  const owned = new Set(d.achievements);
  const vals = coinSeries.map((p) => p[1]);
  return h("div", header("My stats", null),
    h("div.grid.g4", stat(fmt(d.coins), "Coins", "amber"), stat(fmt(E.totalDeaths(d)), "Deaths", "ember"), stat(`LV ${d.level}`, "Level", "prestige"), stat(`${d.survivalStreak || 0} days`, "Streak", "toxic")),
    section("Coins over time", seg([[14, "14d"], [30, "30d"], [60, "60d"]], statsRange, (v) => { statsRange = v; rerender(); })),
    card(coinSeries.length > 1 ? frag(lineChart(coinSeries), h("div.chart-x", h("span", coinSeries[0][0]), h("span", coinSeries.at(-1)[0])),
      h("p.small.muted", `Low ${fmt(Math.min(...vals))} · High ${fmt(Math.max(...vals))}`)) : h("p.muted", "Your coin history starts today. Check back tomorrow for a trend.")),
    h("div.grid.g2", { style: { marginTop: "var(--gap)" } },
      card(h("h3", "Deaths per day (last 14 days)"), perDay.some(Boolean) ? barChart(perDay, { labels: days.map((k) => k.slice(5)) }) : h("p.muted", "No deaths recorded yet. Impressive.")),
      card(h("h3", "Deaths by sector"), bySector.length ? h("div", bySector.map(([g, s]) => h("div", { style: { marginBottom: "8px" } }, h("div.row.between.small", h("span", g), h("span.ember", fmt(s.deaths))),
        bar(s.deaths / bySector[0][1].deaths, "ember")))) : h("p.muted", "No deaths recorded yet. Impressive."))),
    section("Achievements", h("span.mono.small.muted", `${owned.size} / ${C.ACHIEVEMENTS.length}`)),
    h("div.grid.g3", C.ACHIEVEMENTS.map((a) => card({ class: owned.has(a.id) ? "amberish" : "", style: owned.has(a.id) ? {} : { opacity: ".55" } },
      h("div.row", h("span", { style: { fontSize: "24px" } }, owned.has(a.id) ? "🏅" : "🔒"), h("div.grow", h("b", a.title), h("div.small.muted", a.description)))))));
}

// ---------------------------------------------------------------- live countdowns (one shared ticker)
let ticker = null;
export function startTicker() {
  clearInterval(ticker);
  const tick = () => {
    for (const el of document.querySelectorAll("[data-until]")) {
      const left = Number(el.dataset.until) - now();
      el.textContent = countdownText(left);
      if (left <= 0 && el.dataset.until !== "0") { el.dataset.until = "0"; refresh(["me", "global"]).then(() => rerender({ soft: true })); }
    }
  };
  // Performance Mode: one update a minute instead of every second.
  ticker = setInterval(tick, perfOn() ? 60000 : 1000);
}

export const screens = {
  home: { needs: ["feed"], render: homeScreen, after: startTicker },
  players: { render: playersScreen },
  shop: { render: shopScreen, after: startTicker },
  scratch: { needs: ["scratch"], render: scratchScreen },
  progression: { needs: ["rewards"], render: progressionScreen },
  challenges: { render: challengesScreen, after: startTicker },
  stats: { render: statsScreen },
};
