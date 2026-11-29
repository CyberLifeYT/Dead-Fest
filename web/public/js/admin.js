// The admin console: every power of the app's console (except the removed Wheel of Fate).
// Loaded only when an admin opens it, so survivors' phones never download it.
import { h, header, card, section, stat, pill, kv, empty, bar, btn, avatar, fmt, ago, when, modal, confirmBox, promptBox, toast, field, input, switchRow, seg, barChart } from "./ui.js";
import { S, act, fb, settings, now, go, rerender, refresh, userById, standing, recoveryText } from "./core.js";
import * as E from "/shared/economy.js";
import * as C from "/shared/catalog.js";
import { deathsScreen, openEvidence, statusLabel } from "./screens/community.js";
import { feedKind } from "./screens/player.js";

const MODULES = [
  ["live", "Live", "toxic"], ["players", "Players", "plasma"], ["sessions", "Sessions", "toxic"], ["shop", "Shop", "amber"], ["scratch", "Scratch", "ember"], ["sectors", "Sectors", "amber"],
  ["event", "Event", "prestige"], ["overload", "Overload", "amber"], ["requests", "Requests", "prestige"], ["deaths", "Deaths", "ember"], ["bans", "Bans", "ember"],
  ["global", "Global", "plasma"], ["backup", "Backup", "toxic"], ["broadcast", "Broadcast", "ember"],
];
const g = () => S.global;
const patch = (p, success) => act("/api/admin/global", { patch: p }, { success });

export async function render(args) {
  // The console's own styles, fetched the first time an admin opens it.
  if (!document.getElementById("admin-css")) document.head.append(h("link#admin-css", { rel: "stylesheet", href: "/css/admin.css" }));
  if (!S.me.admin) return card(empty("🔒", "Admins only", "Ask an admin for access."));
  const mod = args[0] || "live";
  const tabs = h("div.tabs", MODULES.map(([k, l, tone]) => h(`button${mod === k ? ".on" : ""}`, { type: "button", vars: { "--c": `var(--${tone})` }, onclick: () => go(`admin/${k}`) }, l)));
  const body = await (VIEWS[mod] || VIEWS.live)(args.slice(1));
  return h("div", header("Admin console", null), tabs, body);
}

// ================================================================ LIVE

let recent = null, recentAt = 0;
async function liveView() {
  if (!recent || Date.now() - recentAt > 30000) { recent = await fb.eventsSince(now() - 3600000).catch(() => []); recentAt = Date.now(); }
  const users = S.users;
  const online = users.filter((u) => u.online);
  const deathsHour = recent.filter((e) => e.category === "DEATH" && !/^OVERLOAD/.test(e.message)).length;
  const tiers = { BASE: 0, MID: 0, HIGH: 0, ELITE: 0 };
  for (const u of users) tiers[E.taxTierFor(u.pd.coins).id]++;
  const bankrupt = users.filter((u) => u.pd.bankruptcyLevel > 0).sort((a, b) => b.pd.bankruptcyLevel - a.pd.bankruptcyLevel);
  const rich = users.slice().sort((a, b) => b.pd.coins - a.pd.coins).slice(0, 5);
  const line = (u, value, tone) => h("div.item.tap", { onclick: () => go(`admin/players/${u.uid}`), role: "button", tabindex: "0" }, avatar(u, "sm", u.online), h("div.grow", h("b", u.handle)), h(`span.${tone}`, value));
  const gl = g();
  return h("div",
    h("div.grid.g4", card(stat(fmt(online.length), "Online now", "toxic")), card(stat(fmt(deathsHour), "Deaths · last hour", "ember")), card(stat(fmt(gl.grandTotal), "Global eliminations", "ember")),
      card(stat(fmt(users.reduce((a, u) => a + u.pd.coins, 0)), "Coins in play", "amber"))),
    gl.overloadLive ? h("div.banner", { vars: { "--c": "var(--amber)" }, style: { marginTop: "var(--gap)" } }, `⚡ Overload live: ${gl.overloadedSector} x${gl.multiplier}${gl.overloadEndsAt ? ` · ends ${when(gl.overloadEndsAt, settings)}` : ""}`) : null,
    gl.lockdownActive ? h("div.banner", { vars: { "--c": "var(--ember)" }, style: { marginTop: "var(--gap)" } }, "🔒 Lockdown is ON") : null,
    h("div.grid.g2", { style: { marginTop: "var(--gap)" } },
      card(h("h3", "Wealth by tax tier"), barChart([tiers.BASE, tiers.MID, tiers.HIGH, tiers.ELITE], { tone: "amber", labels: ["BASE ≤500", "MID", "HIGH", "ELITE >5k"] }),
        h("div.row.between.small.muted", Object.entries(tiers).map(([k, v]) => h("span", `${k} ${v}`)))),
      card(h("h3", "Bankrupt survivors"), bankrupt.length ? h("div.list", bankrupt.map((u) => line(u, u.pd.bankruptcyLevel >= 2 ? (u.pd.pendingSpins > 0 ? "L2 · penalties left" : "L2") : "L1", "ember"))) : h("p.muted", "Everyone is solvent.")),
      card(h("h3", "Richest"), h("div.list", rich.map((u) => line(u, fmt(u.pd.coins), "amber")))),
      card(h("h3", "Online"), online.length ? h("div.list", online.map((u) => line(u, `LV ${u.pd.level}`, "prestige"))) : h("p.muted", "Nobody online right now."))),
    section("Last hour"), card(recent.length ? h("div.list.feed", recent.slice(0, 40).map((e) => h("div.item", h("div.grow", e.message), h("span.when", ago(e.timestamp, now()))))) : h("p.muted", "Quiet hour.")));
}

// ================================================================ PLAYERS

let pq = "";
/** Makes an account for somebody: they get an email to choose a password, or the admin sets a starting one. */
function addSurvivorDialog() {
  modal((close) => {
    let how = "email";
    const name = input({ type: "text", maxlength: 40, placeholder: "Their display name" });
    const email = input({ type: "email", inputmode: "email", autocomplete: "off", placeholder: "their@email.com" });
    const pass = input({ type: "text", autocomplete: "off", minlength: 6, placeholder: "At least 6 characters" });
    const passField = field("Starting password", pass, "Tell them this password. They can change it in Settings.");
    passField.hidden = true;
    const err = h("div.auth-err", { role: "alert", hidden: true });
    const submit = h("button.btn.primary", { type: "submit" }, "Create account");
    const pick = h("div");
    const paintPick = () => pick.replaceChildren(seg([["email", "Email them a link"], ["password", "Set a password"]], how, (v) => { how = v; passField.hidden = v !== "password"; paintPick(); }));
    paintPick();
    return h("form", { novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      err.hidden = true;
      submit.disabled = true;
      submit.textContent = "Creating...";
      try {
        const out = await fb.adminCreateAccount({ name: name.value, email: email.value, password: how === "password" ? pass.value : "" });
        close();
        toast(out.emailed ? `They'll get an email at ${email.value.trim()} to choose a password.` : "Account ready. Give them the email and starting password.",
          { title: `${name.value.trim()} joined Dead-Fest`, tone: "toxic", ms: 6000 });
        await refresh(["users"]);
        rerender();
      } catch (e2) {
        err.hidden = false;
        err.textContent = e2.message;
        submit.disabled = false;
        submit.textContent = "Create account";
      }
    } },
    h("h3", "Add a survivor"),
    h("p.muted.small", "Makes a Dead-Fest account for someone (it works in the Android app too). You stay signed in as yourself."),
    field("Display name", name), field("Email", email),
    h("div.field", h("span", "Their password"), pick), passField,
    err,
    h("div.actions", btn("Cancel", close, "ghost"), submit));
  });
}

/** The Overview tab: coins, deaths, progression, access and the danger zone. */
function playerOverview(u, banned) {
  const uid = u.uid;
  const d = u.pd;
  const gl = g();
  const exact = input({ type: "number", min: 0, value: d.coins, inputmode: "numeric" });
  const sectors = gl.games || [];
  const games = Object.entries(d.games).sort((a, b) => b[1].deaths - a[1].deaths);
  const rec = recoveryText(u);
  return h("div.grid.g2",
      card(h("h3", "Coin balance"), kv("Current balance", fmt(d.coins), "amber"),
        h("div.row.wrap", { style: { margin: "10px 0" } }, [-100, -10, 10, 100].map((n) => btn(n > 0 ? `+${n}` : String(n), () => act("/api/admin/coins/adjust", { uid, delta: n }), "small"))),
        h("form.row", { onsubmit: (e) => { e.preventDefault(); act("/api/admin/coins/set", { uid, coins: Number(exact.value) }, { success: `Coins set to ${fmt(exact.value)}` }); } }, exact, h("button.btn.primary", { type: "submit" }, "Set"))),
      card(h("h3", "Death record"), h("p.sub", "Injecting a death runs the full pipeline: tax, bankruptcy, XP and everyone's reward. Removing one just takes it off (no refund)."),
        games.length ? h("div", games.map(([s, st]) => kv(s, fmt(st.deaths), "ember"))) : h("p.muted", "No deaths recorded for this survivor."),
        h("div.row.wrap", { style: { marginTop: "10px" } },
          btn("☠ Inject death", () => pickSector("Inject a death in which sector?", sectors, (s) => act("/api/admin/deaths/inject", { uid, game: s }, { success: (r) => `Death injected into ${r.game}: ${fmt(r.outcome.tax.finalTax)} tax.` })), "primary small"),
          btn("Remove death", () => pickSector("Remove a death from which sector?", games.filter(([, s]) => s.deaths > 0).map(([k]) => k), (s) => act("/api/admin/deaths/remove", { uid, game: s }, { success: `Death removed from ${s}` })), "small"))),
      card(h("h3", "Progression & bankruptcy"), kv("Level", String(d.level), "prestige"), kv("XP", fmt(d.xp)), d.prestigeCount ? kv("Prestige", String(d.prestigeCount), "prestige") : null,
        kv("Insulation", d.insulationTier ? `Tier ${C.roman(d.insulationTier)}` : "None", "amber"), kv("Ration upgrade", d.dailyUpgradeOwned ? "Owned" : "None"), kv("Survival streak", `${d.survivalStreak || 0} days`, "toxic"),
        kv("Standing", d.bankruptcyLevel ? `Bankruptcy level ${d.bankruptcyLevel}` : "Solvent", d.bankruptcyLevel ? "ember" : "toxic"),
        rec ? h("p.small.ember", rec) : null,
        h("div.row.wrap", { style: { gap: "6px", margin: "10px 0" } }, pill(d.shield ? "Shield armed" : "No shield", d.shield ? "plasma" : "low"), pill(d.luckyCoin ? "Lucky Coin armed" : "No Lucky Coin", d.luckyCoin ? "amber" : "low"),
          pill(d.insurance ? "Insurance armed" : "No insurance", d.insurance ? "toxic" : "low")),
        d.pendingSpins > 0 ? kv("Penalties left over from the Android app", String(d.pendingSpins), "ember") : null,
        d.bankruptcyLevel || d.pendingSpins ? btn("Clear penalties", async () => { if (await confirmBox("Clear penalties?", "Clears their leftover penalties from the Android app and sets bankruptcy from their balance: solvent with coins, Level 1 at 0 coins.", { ok: "Clear" })) act("/api/admin/penalties/clear", { uid }, { success: "Penalties cleared" }); }, "small") : null),
      card(h("h3", "Access"), switchRow("Admin rights", uid === S.me.uid ? "You can't revoke your own admin rights." : "Grants full access to this console.", u.admin, (v) => act("/api/admin/admin", { uid, admin: v }, { success: v ? "Admin granted" : "Admin removed" })),
        h("p.sub", "Same account as the Android app: one email and password for both."),
        u.email ? btn("Email them a password reset", async () => { if (await confirmBox(`Email ${u.handle} a password reset link?`, `It goes to ${u.email}.`, { ok: "Send" })) act("/api/admin/password-reset", { email: u.email }, { success: "Reset link sent" }); }, "small") : null),
      uid === S.me.uid ? null : card({ class: "danger-zone" }, h("h3.ember", "Danger zone"),
        h("p.sub", "A ban signs them out of the website and the Android app until you lift it. Deleting erases their survivor for good."),
        h("div.row.wrap", { style: { gap: "8px" } },
          banned ? btn("Lift the ban", async () => { if (await confirmBox(`Unban ${u.handle}?`, "They can sign in again right away.", { ok: "Unban" })) { await acctAct("/api/admin/accounts/unban", { uid }, { success: "Unbanned" }); rerender(); } }, "small")
            : btn("⛔ Ban account", () => banAccountDialog(u), "small danger"),
          btn("🗑 Delete account", () => deleteAccountDialog(u), "small danger"),
          btn("Devices & IPs", () => go(`admin/players/${uid}/devices`), "small ghost"))));
}

function pickSector(title, sectors, onPick) {
  modal((close) => h("div", h("h3", title), sectors.length ? h("div.list", sectors.map((s) => h("div.item.tap", { role: "button", tabindex: "0", onclick: () => { close(); onPick(s); } }, h("b", s))))
    : h("p.muted", "No sectors to choose from."), h("div.actions", btn("Cancel", close, "ghost"))));
}

// ================================================================ SHOP + ECONOMY

function numberSetting(label, value, onSave, { min = 0, max = 1e9, step = 1 } = {}) {
  const i = input({ type: "number", min, max, step, value, inputmode: "decimal", style: { maxWidth: "140px" } });
  return h("form.row.between", { style: { padding: "6px 0" }, onsubmit: (e) => { e.preventDefault(); onSave(Number(i.value)); } }, h("span", label), h("div.row", i, h("button.btn.small", { type: "submit" }, "Save")));
}

function shopView() {
  const gl = g(), ec = gl.economy;
  const flashPct = input({ type: "number", min: 1, max: E.FLASH_MAX_PCT, value: 25, style: { maxWidth: "90px" } });
  const flashMin = input({ type: "number", min: 0, value: 60, style: { maxWidth: "90px" } });
  return h("div",
    card(h("h3", "Flash sale"), ec.flashSale && gl.flashSaleLive ? h("div.banner", { vars: { "--c": "var(--toxic)" } }, `Live: ${ec.flashSale.pct}% off${ec.flashSale.endsAt ? ` until ${when(ec.flashSale.endsAt, settings)}` : " until you end it"}`) : h("p.muted", "No sale running."),
      h("form.row.wrap", { onsubmit: (e) => { e.preventDefault(); act("/api/admin/flash/start", { pct: Number(flashPct.value), minutes: Number(flashMin.value) }, { success: `Flash sale live: ${flashPct.value}% off` }); } },
        h("span", "Discount %"), flashPct, h("span", "Minutes (0 = until ended)"), flashMin, h("button.btn.primary.small", { type: "submit" }, "Start sale")),
      gl.flashSaleLive ? btn("End flash sale", () => act("/api/admin/flash/end", {}, { success: "Flash sale ended" }), "small danger") : null),
    section("Economy"),
    card(numberSetting("Daily rations", ec.dailyBase, (v) => patch({ dailyBase: v }, "Saved")), numberSetting("Upgraded rations", ec.dailyUpgraded, (v) => patch({ dailyUpgraded: v }, "Saved")),
      numberSetting("Mutual Survival Reward (0 = off)", ec.survivalReward, (v) => patch({ survivalReward: v }, "Saved")), numberSetting("Insurance absorbs %", ec.insurancePct, (v) => patch({ insurancePct: v }, "Saved"), { max: 100 }),
      switchRow("Wealth Insulation", "Sell the insulation tiers", ec.insulationEnabled, (v) => patch({ insulationEnabled: v }))),
    section("XP"),
    card(numberSetting("Per death", ec.xp.death, (v) => patch({ xpConfig: { death: v } }, "Saved")), numberSetting("Per survived day", ec.xp.survivalDay, (v) => patch({ xpConfig: { survivalDay: v } }, "Saved")),
      numberSetting("Per purchase", ec.xp.purchase, (v) => patch({ xpConfig: { purchase: v } }, "Saved")), numberSetting("Per scratch card", ec.xp.scratch, (v) => patch({ xpConfig: { scratch: v } }, "Saved")),
      numberSetting("Curve base", ec.xp.curveBase, (v) => patch({ xpConfig: { curveBase: v } }, "Saved"), { step: 0.1, min: 0.1 }), numberSetting("Curve exponent", ec.xp.curveExponent, (v) => patch({ xpConfig: { curveExponent: v } }, "Saved"), { step: 0.05, min: 0.05 }),
      numberSetting("Max level", ec.xp.maxLevel, (v) => patch({ xpConfig: { maxLevel: v } }, "Saved"), { min: 2, max: 1000 }),
      h("p.small.low", `Level 1→2 needs ${fmt(E.xpForLevel(1, ec.xp))} XP; ${ec.xp.maxLevel - 1}→${ec.xp.maxLevel} needs ${fmt(E.xpForLevel(ec.xp.maxLevel - 1, ec.xp))}.`)),
    section("Black Market items"),
    h("div.grid.g2", C.SHOP_ITEMS.map((item) => {
      const o = ec.shop[item.id] || {};
      const enabled = o.enabled !== false && o.enabled !== null ? true : o.enabled === false ? false : true;
      return card(h("div.row.between", h("h3", item.name), h("span.price", fmt(C.basePrice(item, ec)))),
        switchRow("For sale", null, enabled, (v) => patch({ shopConfig: { [item.id]: { enabled: v } } })),
        numberSetting("Price", C.basePrice(item, ec), (v) => patch({ shopConfig: { [item.id]: { price: v } } }, "Price saved")),
        C.isInsulation(item) ? numberSetting("Tax reduction %", C.reductionOf(item, ec), (v) => patch({ shopConfig: { [item.id]: { reductionPct: v } } }, "Saved"), { max: 100 }) : null);
    })));
}

// ================================================================ SCRATCH

function scratchView() {
  const ec = g().economy;
  const pool = S.prizes;
  const odds = E.chances(pool.filter((p) => p.enabled).map((p) => p.weight));
  let oi = 0;
  return h("div", card(switchRow("Scratch card system", "Global on/off switch", ec.scratchEnabled, (v) => patch({ scratchEnabled: v })), numberSetting("Card price", ec.scratchCost, (v) => patch({ scratchCost: v }, "Saved"))),
    section("Prize pool", btn("+ Add prize", () => prizeDialog({ label: "", weight: 1, value: "50", type: "coins", color: "#4CE07F", enabled: true }), "small primary"), pool.length ? null : btn("Load default pool", () => act("/api/admin/scratch/seed", {}, { success: "Default prize pool loaded" }).then(() => refresh(["scratch"]).then(() => rerender())), "small")),
    card(pool.length ? h("div.list", pool.map((p) => h("div.item.tap", { role: "button", tabindex: "0", onclick: () => prizeDialog(p) }, h("span.swatch", { vars: { "--c": p.color } }),
      h("div.grow", h("b", { class: p.enabled ? "" : "low" }, p.label), h("div.small.muted", `${p.type === "coins" ? `${fmt(C.prizeCoins(p))} coins` : p.type} · weight ${p.weight}`)),
      p.enabled ? h("span.mono", `${odds[oi++].toFixed(1)}%`) : pill("OFF", "low")))) : empty("🎟", "No prizes", "Add one or load the default pool.")));
}

function prizeDialog(p) {
  const label = input({ value: p.label, maxlength: 40 });
  const weight = input({ type: "number", step: "0.05", min: 0, value: p.weight });
  const value = input({ type: "number", min: 0, value: C.prizeCoins(p) });
  const color = input({ type: "color", value: p.color || "#4CE07F", style: { padding: "2px", height: "44px" } });
  let type = p.type, enabled = p.enabled !== false;
  const typeSeg = h("div");
  const paintType = () => typeSeg.replaceChildren(seg([["coins", "Coins"], ["shield", "Shield"], ["lucky_coin", "Lucky Coin"], ["none", "Dud"]], type, (v) => { type = v; paintType(); value.disabled = v !== "coins"; }));
  paintType();
  value.disabled = type !== "coins";
  modal((close) => h("form", { onsubmit: async (e) => {
    e.preventDefault();
    const r = await act("/api/admin/scratch/save", { prize: { id: p.id, label: label.value, weight: Number(weight.value), value: value.value, type, color: color.value.toUpperCase(), enabled } }, { success: "Prize saved" });
    if (r) { close(); await refresh(["scratch"]); rerender(); }
  } }, h("h3", p.id ? "Edit prize" : "New prize"), field("Name", label), h("div.field", h("span", "Type"), typeSeg), field("Coins", value), field("Weight", weight, "Higher wins more often. Decimals welcome."), field("Colour", color),
    switchRow("Enabled", null, enabled, (v) => { enabled = v; }),
    h("div.actions", p.id ? btn("Delete", async () => { if (await confirmBox("Delete this prize?", p.label, { ok: "Delete", tone: "danger" })) { await act("/api/admin/scratch/delete", { id: p.id }, { success: "Prize removed" }); close(); await refresh(["scratch"]); rerender(); } }, "danger") : null,
      btn("Cancel", close, "ghost"), h("button.btn.primary", { type: "submit" }, "Save"))));
}

// ================================================================ SECTORS

function sectorsView() {
  const gl = g();
  const games = gl.games || [];
  const name = input({ placeholder: "New sector designation", maxlength: 80 });
  const move = (i, dir) => { const list = games.slice(); const j = i + dir; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; patch({ games: list }); };
  return h("div", h("form.row", { style: { marginBottom: "var(--gap)" }, onsubmit: (e) => {
      e.preventDefault();
      const n = name.value.trim();
      if (!n) return;
      if (games.some((x) => x.toLowerCase() === n.toLowerCase())) return toast("That sector already exists.", { tone: "ember" });
      patch({ games: [...games, n] }, `${n} added`);
    } }, name, h("button.btn.primary", { type: "submit" }, "Add sector")),
    card(games.length ? h("div.list", games.map((s, i) => {
      const locked = (gl.lockedGames || []).includes(s);
      return h("div.item", h("div.grow", h("b", { class: locked ? "low" : "" }, s), " ", pill(locked ? "LOCKED" : "ACTIVE", locked ? "low" : "toxic")),
        btn("↑", () => move(i, -1), "small ghost"), btn("↓", () => move(i, 1), "small ghost"),
        btn(locked ? "Unlock" : "Lock", () => patch({ lockedGames: locked ? gl.lockedGames.filter((x) => x !== s) : [...(gl.lockedGames || []), s] }, locked ? `${s} unlocked` : `${s} locked`), "small"),
        btn("Rename", async () => { const n = await promptBox(`Rename ${s}`, { label: "New name", value: s }); if (n && n.trim() && n.trim() !== s) act("/api/admin/sectors/rename", { from: s, to: n }, { success: "Sector renamed (every survivor's deaths moved with it)" }); }, "small"),
        btn("Remove", async () => { if (await confirmBox(`Remove ${s}?`, "Survivors keep the deaths they have there; it just stops being a sector.", { ok: "Remove", tone: "danger" })) patch({ games: games.filter((x) => x !== s) }, `${s} removed`); }, "small danger"));
    })) : empty("🗺", "No sectors yet", "Add the first sector above. Survivors record deaths against these.")));
}

// ================================================================ EVENT (seasons, next Dead-Fest, featured video)

function eventView() {
  const gl = g();
  const season = input({ value: gl.currentSeasonName || "", maxlength: 80 });
  const ename = input({ value: gl.nextEventName || "", maxlength: 80, placeholder: "Dead-Fest Season 2" });
  const toLocal = (ms) => { if (!ms) return ""; const d = new Date(ms); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  const starts = input({ type: "datetime-local", value: toLocal(gl.nextEventStartsAt) });
  const notes = h("textarea.input", { maxlength: 1000, value: gl.nextEventNotes || "" });
  let enabled = !!gl.nextEventEnabled;
  let picked = (gl.nextEventGames || []).slice();
  const chips = h("div.row.wrap", { style: { gap: "6px" } });
  const paint = () => chips.replaceChildren(...(gl.games || []).map((s) => {
    const i = picked.indexOf(s);
    return h(`button.btn.small${i >= 0 ? ".toxic" : ""}`, { type: "button", onclick: () => { picked = i >= 0 ? picked.filter((x) => x !== s) : [...picked, s]; paint(); } }, i >= 0 ? `${i + 1}. ${s}` : s);
  }));
  paint();
  const video = input({ value: gl.featuredVideoUrl || "", placeholder: "https://youtu.be/..." });
  return h("div.grid.g2",
    card(h("h3", "Current season"), h("form", { onsubmit: (e) => { e.preventDefault(); patch({ currentSeasonName: season.value }, "Season name saved"); } }, field("Season name", season), h("button.btn.primary.small", { type: "submit" }, "Save"))),
    card(h("h3", "Next Dead-Fest"), switchRow("Show the Next Dead-Fest panel", null, enabled, (v) => { enabled = v; }), field("Name", ename), field("Starts", starts, "Leave empty for 'date to be announced'."),
      h("div.field", h("span", "Games, in play order (tap to pick)"), chips), field("Notes", notes),
      btn("Save event", () => patch({ nextEventEnabled: enabled, nextEventName: ename.value, nextEventStartsAt: starts.value ? new Date(starts.value).getTime() : 0, nextEventGames: picked, nextEventNotes: notes.value }, "Event saved"), "primary")),
    card(h("h3", "Featured video"), switchRow("Show on Home", null, !!gl.showFeaturedVideo, (v) => patch({ showFeaturedVideo: v })),
      h("form", { onsubmit: (e) => { e.preventDefault(); patch({ featuredVideoUrl: video.value }, "Video saved"); } }, field("YouTube link", video), h("button.btn.small", { type: "submit" }, "Save link"))));
}

// ================================================================ OVERLOAD

function overloadView() {
  const gl = g();
  let sector = gl.overloadedSector || (gl.games || [])[0] || "";
  const mult = input({ type: "number", min: 1.1, max: E.OVERLOAD_MAX, step: 0.1, value: gl.multiplier > 1 ? gl.multiplier : 2 });
  const mins = input({ type: "number", min: 0, value: 60 });
  const pick = h("select.input", { onchange: (e) => { sector = e.target.value; } }, (gl.games || []).map((s) => h("option", { value: s, selected: s === sector }, s)));
  return h("div.grid.g2",
    card(h("h3", "Status"), gl.overloadLive ? frag(h("div.num.amber", { style: { fontSize: "24px" } }, `${gl.overloadedSector} x${gl.multiplier}`), h("p.muted", gl.overloadEndsAt ? `Ends ${when(gl.overloadEndsAt, settings)}` : "No time limit"),
      btn("End overload", () => act("/api/admin/overload/clear", {}, { success: "Overload ended" }), "danger")) : h("p.muted", "No sector is overloaded."),
      h("p.small.low", `Deaths in the overloaded sector pay every survivor x the multiplier (capped at x${E.OVERLOAD_MAX}) and earn x the death XP.`)),
    card(h("h3", "Start an overload"), (gl.games || []).length ? h("form", { onsubmit: (e) => { e.preventDefault(); act("/api/admin/overload/set", { sector, multiplier: Number(mult.value), minutes: Number(mins.value) }, { success: `Overload live in ${sector}` }); } },
      h("label.field", h("span", "Sector"), pick), field("Multiplier", mult), field("Minutes (0 = no limit)", mins), h("button.btn.primary", { type: "submit" }, "⚡ Overload")) : h("p.muted", "Add a sector first.")));
}
const frag = (...k) => { const f = document.createDocumentFragment(); f.append(...k.filter(Boolean)); return f; };

// ================================================================ GAME REQUESTS

function requestsView() {
  const reqs = S.requests || [];
  return card(reqs.length ? h("div.list", reqs.map((r) => h("div.item",
    h("div.grow", h("b", r.name), h("div.small.muted", `${r.requestedByName} · ${ago(r.createdAt, now())}${r.decidedByName ? ` · by ${r.decidedByName}` : ""}`)),
    pill(r.status === "approved" ? "APPROVED" : "PENDING", r.status === "approved" ? "toxic" : "amber"),
    r.status === "approved" ? btn("Back to pending", () => act("/api/admin/requests/status", { id: r.id, approved: false }).then(() => refresh(["requests"]).then(() => rerender())), "small")
      : btn("Approve", () => act("/api/admin/requests/status", { id: r.id, approved: true }, { success: `${r.name} approved` }).then(() => refresh(["requests"]).then(() => rerender())), "small toxic"),
    r.status === "approved" && !(g().games || []).some((x) => x.toLowerCase() === r.name.toLowerCase()) ? btn("Make sector", () => patch({ games: [...(g().games || []), r.name] }, `${r.name} added as a sector`), "small") : null,
    btn("Remove", async () => { if (await confirmBox(`Remove "${r.name}"?`, "It leaves the queue for good.", { ok: "Remove", tone: "danger" })) act("/api/admin/requests/remove", { id: r.id }).then(() => refresh(["requests"]).then(() => rerender())); }, "small danger"))))
    : empty("🎮", "The queue is empty", "Survivors' requests appear here."));
}

// ================================================================ DEATHS (Xbox death evidence moderation)

async function deathsView() {
  return deathsScreen([], { admin: true, onOpen: (id) => openEvidence(id, { adminTools }) });
}

function adminTools(ev, close) {
  const players = S.users.slice().sort((a, b) => a.handle.localeCompare(b.handle));
  const sectors = g().games || [];
  const done = async (action, success) => {
    const r = await act("/api/admin/evidence/moderate", { id: ev.id, action }, { quiet: false });
    if (!r) return;
    if (r.kind === "applied") toast(success(r), { tone: "toxic" }); else toast(r.text || r.problem, { tone: "amber" });
    close();
    const { loadEvidence } = await import("./screens/community.js");
    await loadEvidence(true);
    rerender();
  };
  const reason = async (title) => promptBox(title, { label: "Reason (shown to the survivor)", ok: "Save" });
  const playerSel = h("select.input", players.map((u) => h("option", { value: u.uid, selected: u.uid === (ev.subjectUid || (ev.eventType === "self" ? ev.uid : "")) }, u.handle)));
  const sectorSel = h("select.input", (sectors.includes(C.defaultSector(ev.gameId, sectors)) ? sectors : [C.defaultSector(ev.gameId, sectors), ...sectors]).map((s) => h("option", { value: s, selected: s === C.defaultSector(ev.gameId, sectors) }, s)));
  const actions = [];
  if (ev.status === "pending") actions.push(h("div.grid.g2", h("label.field", h("span", "Whose death"), playerSel), h("label.field", h("span", "Count it in"), sectorSel)),
    btn("✓ Count it", () => done({ type: "verify", subjectUid: playerSel.value, sector: sectorSel.value }, (r) => `Counted for ${(userById(r.subjectUid) || {}).handle || "them"} in ${r.sector}`), "toxic"));
  if (ev.status !== "rejected" && ev.status !== "removed") actions.push(btn("Not verified", async () => { const why = await reason("Not verified"); if (why) done({ type: "reject", reason: why }, (r) => (r.deathsDelta < 0 ? "Not verified: taken off the count" : "Marked not verified")); }, "danger"));
  if (ev.status !== "removed") actions.push(btn("Remove", async () => { const why = await reason("Remove (hidden from survivors)"); if (why) done({ type: "remove", reason: why }, () => "Removed"); }, ""));
  if (ev.status === "rejected" || ev.status === "removed") actions.push(btn("Restore", () => done({ type: "restore" }, (r) => (r.deathsDelta > 0 ? `Restored and counted again in ${r.sector}` : "Restored to pending")), "toxic"));
  actions.push(btn("Correct", () => correctDialog(ev, done), ""));
  if (!ev.counted) actions.push(btn("Delete permanently", async () => {
    if (await confirmBox("Delete permanently?", "The record and its screenshot are deleted. The history stays on file. This can't be undone.", { ok: "Delete", tone: "danger" })) {
      const r = await act("/api/admin/evidence/delete", { id: ev.id }, { success: "Deleted" });
      if (r) { close(); const { loadEvidence } = await import("./screens/community.js"); await loadEvidence(true); rerender(); }
    }
  }, "danger"));
  return h("div", section("Moderation", pill(statusLabel[ev.status])), h("p.small.muted", "Counting changes only that player's deaths in the sector. Coins are never touched."), h("div.row.wrap", actions));
}

function correctDialog(ev, done) {
  const game = h("select.input", C.DEATH_GAMES.map((x) => h("option", { value: x.id, selected: x.id === ev.gameId }, x.sector)));
  const type = h("select.input", ["self", "teammate", "other", "unknown"].map((t) => h("option", { value: t, selected: t === ev.eventType }, t)));
  const label = input({ value: ev.playerLabel || "", maxlength: 40 });
  const who = h("select.input", h("option", { value: "" }, "Not assigned"), S.users.map((u) => h("option", { value: u.uid, selected: u.uid === ev.subjectUid }, u.handle)));
  const sector = input({ value: ev.countedSector || "", maxlength: 80, disabled: !ev.counted });
  modal((close) => h("form", { onsubmit: (e) => { e.preventDefault(); close(); done({ type: "correct", gameId: game.value, eventType: type.value, playerLabel: label.value, subjectUid: who.value, ...(ev.counted ? { sector: sector.value } : {}) }, () => "Corrected"); } },
    h("h3", "Correct the record"), h("label.field", h("span", "Game"), game), h("label.field", h("span", "Death type"), type), field("Name on screen", label), h("label.field", h("span", "Whose death"), who),
    field("Counted sector", sector, ev.counted ? "Moving a counted death moves it between players or sectors." : "Only for counted deaths."),
    h("div.actions", btn("Cancel", close, "ghost"), h("button.btn.primary", { type: "submit" }, "Save"))));
}

// ================================================================ GLOBAL

function globalView() {
  const gl = g();
  const ver = input({ value: gl.latestVersionName || "", maxlength: 40, placeholder: "2.1.4" });
  const code = input({ type: "number", min: 1, value: gl.latestVersionCode || "", placeholder: "19" });
  const notes = h("textarea.input", { maxlength: 1000, value: gl.updateNotes || "" });
  const url = input({ value: gl.updateUrl || "", placeholder: "https://github.com/.../app-release.apk" });
  let force = !!gl.forceUpdate;
  const leftovers = S.users.filter((u) => u.pd.pendingSpins > 0);
  return h("div.grid.g2",
    card(h("h3", "Core protocols"),
      switchRow("Black Market", "Survivors can buy items and titles", gl.marketEnabled !== false, (v) => patch({ marketEnabled: v })),
      switchRow("Revives", "Survivors can buy a Revive", gl.reviveEnabled !== false, (v) => patch({ reviveEnabled: v })),
      switchRow("LOCKDOWN", "Freezes death recording, the Black Market and Scratch Cards for everyone", !!gl.lockdownActive, async (v) => {
        if (v && !(await confirmBox("Start a lockdown?", "Survivors can't record deaths, buy or scratch until you lift it.", { ok: "Lock down", tone: "danger" }))) return rerender();
        patch({ lockdownActive: v }, v ? "Lockdown active" : "Lockdown lifted");
      })),
    card(h("h3", "Android app penalties"), h("p.sub", "The web version has no penalties to clear by playing. The Android app still adds one on every death unless this is off. Off keeps both apps playing by the same rules."),
      switchRow("Android app adds death penalties", null, gl.forceSpinProtocol !== false, (v) => patch({ forceSpinProtocol: v }, v ? "The Android app adds penalties again" : "The Android app no longer adds penalties")),
      kv("Survivors with leftover penalties", String(leftovers.length), leftovers.length ? "ember" : "toxic"),
      leftovers.length ? btn("Clear them for everyone", async () => {
        if (!(await confirmBox("Clear every leftover penalty?", `${leftovers.length} survivor(s). Bankruptcy is then set from each balance.`, { ok: "Clear all" }))) return;
        for (const u of leftovers) await act("/api/admin/penalties/clear", { uid: u.uid }, { quiet: true });
        toast("Leftover penalties cleared.", { tone: "toxic" });
      }, "small") : null),
    card(h("h3", "Android app update"), h("p.sub", "Tells phones running the Android app that a new version is out (the app's firmware panel)."),
      field("Version name", ver), field("Version number", code), field("Download link (APK)", url), field("Notes", notes),
      switchRow("Force the update", "Phones must update before they can play", force, (v) => { force = v; }),
      btn("Publish update", () => act("/api/admin/app-update", { versionName: ver.value, versionCode: Number(code.value), url: url.value, notes: notes.value, force }, { success: "Update published" }), "primary")));
}

// ================================================================ BACKUP (seasons)

function backupView() {
  const archives = S.archives || [];
  const name = input({ placeholder: "Dead-Fest Season 1", value: g().currentSeasonName || "", maxlength: 80 });
  const notes = h("textarea.input", { maxlength: 1000, placeholder: "What happened this season (optional)" });
  return h("div.grid.g2",
    card(h("h3", "Seal the season"), h("p.sub", "Freezes every survivor's card into the archives, then resets coins to 250, deaths to 0 and bankruptcy. Levels, XP, prestige and permanent upgrades carry over."),
      field("Season name", name), field("Notes", notes),
      btn("Archive and reset", async () => {
        if (!(await confirmBox("Archive and reset the season?", `"${name.value}" is sealed, and every survivor's coins and deaths reset, in the Android app too. Restoring the archive brings its coins and deaths back.`, { ok: "Archive", tone: "danger" }))) return;
        const r = await act("/api/admin/archives/create", { name: name.value, notes: notes.value }, { success: "Season archived and reset" });
        if (r) { await refresh(["archives"]); rerender(); }
      }, "danger")),
    card(h("h3", "Archived seasons"), archives.length ? h("div.list", archives.map((a) => h("div.item", h("div.grow", h("b", a.name), h("div.small.muted", `${(a.playerSnapshots || []).length} survivors · ${new Date(a.timestamp).toLocaleDateString()}`)),
      btn("Restore", async () => { if (await confirmBox(`Restore "${a.name}"?`, "Puts that season's coins and per-sector deaths back on every survivor in it.", { ok: "Restore", tone: "danger" })) act("/api/admin/archives/restore", { id: a.id }, { success: "Archive restored" }); }, "small")))) : h("p.muted", "No archives yet.")));
}

// ================================================================ BROADCAST

function broadcastView() {
  const msg = h("textarea.input", { maxlength: 500, placeholder: "Transmit to every survivor..." });
  return card(h("h3", "Wasteland broadcast"), h("p.sub", "Goes to the top of everyone's feed and pops up as a notification."), msg,
    h("div", { style: { marginTop: "10px" } }, btn("📡 Transmit", async () => { const r = await act("/api/admin/broadcast", { message: msg.value }, { success: "Broadcast transmitted to the wasteland" }); if (r) msg.value = ""; }, "primary")));
}

const VIEWS = { live: liveView, players: playersView, sessions: sessionsView, shop: shopView, scratch: scratchView, sectors: sectorsView, event: eventView, overload: overloadView,
  requests: requestsView, deaths: deathsView, bans: bansView, global: globalView, backup: backupView, broadcast: broadcastView };

// ================================================================ BANS (accounts in Firebase; IPs and devices on the phone server)

/** The phone server's ban list, asked for with the admin's Firebase sign-in. */
async function guardApi(path = "", body = null) {
  if (body) forget("net");
  const token = await fb.idToken();
  const r = await fetch(`/api/admin/guard${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || (r.status === 403 ? "The phone server couldn't confirm you're an admin." : "The phone server didn't answer."));
  return out;
}
const shortDevice = (d) => (d ? `${d.slice(0, 6)}…${d.slice(-4)}` : "—");
const browserOf = (ua = "") => {
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  const br = /Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return os ? `${br} on ${os}` : br;
};

async function banNet(kind, value, note) {
  try {
    await guardApi("/ban", { kind, value, note });
    toast(kind === "ip" ? `${value} is blocked from the site.` : "That device is blocked from the site.", { tone: "toxic" });
    rerender();
  } catch (e) { toast(e.message, { tone: "ember", title: "Couldn't ban that" }); }
}
async function unbanNet(kind, value) {
  try { await guardApi("/unban", { kind, value }); toast("Unblocked.", { tone: "toxic" }); rerender(); } catch (e) { toast(e.message, { tone: "ember" }); }
}

/** Ban an account: the rules then refuse them everywhere (web, Android app, desktop). */
async function banAccountDialog(u) {
  const reason = await promptBox(`Ban ${u.handle}?`, { label: "Reason (they'll see it)", hint: "They're signed out of the website and the Android app and can't sign back in until you unban them.", ok: "Ban account" });
  if (reason === null) return;
  await acctAct("/api/admin/accounts/ban", { uid: u.uid, reason }, { success: `${u.handle} is banned.` });
  rerender();
}

/** Delete: removes their profile and handle, optionally banning them and their addresses/devices. */
async function deleteAccountDialog(u) {
  let net = { seen: {} };
  try { net = await netData(); } catch { /* the phone server's list is optional here */ }
  const visits = ((net.seen || {})[u.uid] || {}).visits || [];
  modal((close) => {
    const confirmName = input({ type: "text", autocomplete: "off", placeholder: u.handle });
    const reason = input({ type: "text", maxlength: 300, placeholder: "Optional. They'll see it if they try to sign in." });
    const ban = h("input", { type: "checkbox", checked: true });
    const ipBoxes = [...new Set(visits.map((v) => v.ip))].filter((ip) => ip && ip !== (net.you || {}).ip && !(net.ips || {})[ip]).map((ip) => ({ kind: "ip", value: ip, box: h("input", { type: "checkbox" }) }));
    const devBoxes = [...new Set(visits.map((v) => v.device))].filter((d) => d && d !== (net.you || {}).device && !(net.devices || {})[d]).map((d) => ({ kind: "device", value: d, box: h("input", { type: "checkbox" }) }));
    const err = h("div.auth-err", { role: "alert", hidden: true });
    const go2 = h("button.btn.danger", { type: "submit" }, "Delete account");
    return h("form", { onsubmit: async (e) => {
      e.preventDefault();
      if (confirmName.value.trim() !== u.handle) { err.hidden = false; err.textContent = `Type ${u.handle} to confirm.`; return; }
      go2.disabled = true; go2.textContent = "Deleting...";
      const out = await acctAct("/api/admin/accounts/delete", { uid: u.uid, ban: ban.checked, reason: reason.value }, {});
      if (!out) { go2.disabled = false; go2.textContent = "Delete account"; return; }
      for (const x of [...ipBoxes, ...devBoxes]) if (x.box.checked) { try { await guardApi("/ban", { kind: x.kind, value: x.value, note: `${u.handle}'s` }); } catch (e2) { toast(e2.message, { tone: "ember" }); } }
      close();
      toast(ban.checked ? "Deleted and banned. Their login can also be removed in the Firebase console." : "Deleted. If they sign in again they start over as a new survivor.", { title: `${u.handle} removed`, tone: "toxic", ms: 7000 });
      await refresh(["users"]);
      go("admin/players");
    } },
    h("h3", `Delete ${u.handle}?`),
    h("p.muted.small", "This erases their coins, deaths, level and handle for good. It can't be undone."),
    h("label.check", ban, h("span", h("b", "Also ban this account"), h("br"), h("span.small.muted", "So the same login can't come back (website and Android app)."))),
    field("Reason", reason),
    ipBoxes.length || devBoxes.length ? h("div.field", h("span", "Also block from the website"),
      ...ipBoxes.map((x) => h("label.check", x.box, h("span", "IP ", h("b.mono", x.value)))),
      ...devBoxes.map((x) => { const v = visits.find((y) => y.device === x.value); return h("label.check", x.box, h("span", "Device ", h("b.mono", shortDevice(x.value)), h("span.small.muted", ` · ${browserOf(v && v.ua)}`))); }))
      : h("p.small.muted", "No IP addresses or devices recorded for them on this phone server yet."),
    field(`Type ${u.handle} to confirm`, confirmName),
    err,
    h("div.actions", btn("Cancel", close, "ghost"), go2));
  });
}

async function bansView() {
  let accounts = [], net = null, netErr = "", acctErr = "";
  await Promise.all([
    bansData().then((x) => { accounts = x; }).catch((e) => { acctErr = /permission/.test(String(e.code)) ? "Account bans need the updated firestore.rules published to Firebase." : e.message; }),
    netData().then((x) => { net = x; }).catch((e) => { netErr = e.message; }),
  ]);
  const ipIn = input({ type: "text", placeholder: "e.g. 203.0.113.7", autocomplete: "off", inputmode: "decimal" });
  const ipNote = input({ type: "text", placeholder: "Note (optional)", maxlength: 200 });
  const seenList = net ? Object.entries(net.seen || {}).sort((a, b) => (b[1].last || 0) - (a[1].last || 0)) : [];
  const userFor = (uid) => userById(uid);
  return h("div",
    h("div.banner", { vars: { "--c": "var(--plasma)" } }, "Account bans work everywhere: the website, the Android app and the desktop app. IP and device bans stop this website loading for them, but not the Android app, and a new network or cleared cookies gets around them."),
    h("div.grid.g2",
      card(h("h3", "Banned accounts"),
        acctErr ? h("p.small.ember", acctErr)
          : accounts.length ? h("div.list", accounts.map((b) => h("div.item", h("div.grow", h("b", b.name || b.uid), h("div.small.muted", [b.email, b.reason ? `“${b.reason}”` : "", b.byName ? `by ${b.byName}` : "", b.at ? ago(b.at, now()) : ""].filter(Boolean).join(" · "))),
            btn("Unban", async () => { if (await confirmBox(`Unban ${b.name || "this account"}?`, "They can sign in again right away.", { ok: "Unban" })) { await acctAct("/api/admin/accounts/unban", { uid: b.uid }, { success: "Unbanned" }); rerender(); } }, "small"))))
            : h("p.muted", "Nobody is banned. Ban someone from their page under Players.")),
      card(h("h3", "Blocked IPs and devices"),
        netErr ? h("p.small.ember", netErr)
          : h("div",
            Object.keys(net.ips).length + Object.keys(net.devices).length ? h("div.list",
              ...Object.entries(net.ips).map(([ip, b]) => h("div.item", h("div.grow", h("b.mono", ip), h("div.small.muted", [b.note, b.by && `by ${b.by}`, ago(b.at, now())].filter(Boolean).join(" · "))), btn("Unblock", () => unbanNet("ip", ip), "small"))),
              ...Object.entries(net.devices).map(([d, b]) => h("div.item", h("div.grow", h("b", "Device "), h("span.mono", shortDevice(d)), h("div.small.muted", [b.note, b.by && `by ${b.by}`, ago(b.at, now())].filter(Boolean).join(" · "))), btn("Unblock", () => unbanNet("device", d), "small"))))
              : h("p.muted", "Nothing blocked."),
            h("form", { style: { marginTop: "12px" }, onsubmit: (e) => { e.preventDefault(); if (ipIn.value.trim()) banNet("ip", ipIn.value.trim(), ipNote.value); } },
              field("Block an IP address", ipIn), ipNote, h("div.actions", h("button.btn.danger", { type: "submit" }, "Block IP"))),
            h("p.small.muted", `You: ${net.you.ip} · device ${shortDevice(net.you.device)} (you can't block these).`)))),
    section("Seen on this site"),
    card(netErr ? h("p.small.muted", `Unavailable: ${netErr}`)
      : seenList.length ? h("div.list", seenList.map(([uid, s]) => {
        const u = userFor(uid);
        return h("div.item", { style: { alignItems: "flex-start" } },
          h("div.grow",
            h("div", h("b", u ? u.handle : s.name), u ? null : pill("DELETED", "ember"), h("span.small.muted", ` · ${s.email || ""}`)),
            h("div.list", { style: { marginTop: "6px" } }, s.visits.map((v) => h("div.row.wrap.small", { style: { gap: "8px", padding: "4px 0" } },
              h("span.mono", v.ip), net.ips[v.ip] ? pill("BLOCKED", "ember") : null,
              h("span.muted", `${browserOf(v.ua)} · device ${shortDevice(v.device)}`), net.devices[v.device] ? pill("BLOCKED", "ember") : null,
              h("span.low", ago(v.at, now())),
              v.ip !== net.you.ip && !net.ips[v.ip] ? btn("Block IP", () => banNet("ip", v.ip, `${s.name}'s`), "small danger") : null,
              v.device !== net.you.device && !net.devices[v.device] ? btn("Block device", () => banNet("device", v.device, `${s.name}'s`), "small danger") : null)))),
          u ? btn("Open", () => go(`admin/players/${uid}`), "small") : null);
      })) : h("p.muted", "Nobody has signed in through this phone server yet. Each survivor appears here after their next sign-in.")));
}

// ================================================================ shared: caches, devices, presence

/**
 * Admin screens re-render whenever any survivor's profile changes (every heartbeat), so anything
 * they fetch is cached for a few seconds instead of being fetched again each time.
 */
const memo = new Map();
function cached(key, ms, fn) {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.p;
  const p = Promise.resolve().then(fn);
  memo.set(key, { at: Date.now(), p });
  p.catch(() => memo.delete(key));
  return p;
}
const forget = (...prefixes) => { for (const k of [...memo.keys()]) if (!prefixes.length || prefixes.some((p) => k.startsWith(p))) memo.delete(k); };
const netData = () => cached("net", 8000, () => guardApi());
const bansData = () => cached("bans", 20000, () => fb.listBans());
/** Account ban/unban/delete, then forget the cached ban lists. */
const acctAct = async (path, body, opts) => { try { return await act(path, body, opts); } finally { forget("bans", "ban:"); } };

const ACTIVE_MS = 180000;
const DEVICE_ICON = { Phone: "📱", Tablet: "📟", PC: "💻", Console: "🎮", TV: "📺" };
const kindOf = (v) => (v && v.kind) || { type: "Unknown", os: "", browser: browserOf(v && v.ua) };
const deviceLine = (v) => { const k = kindOf(v); return [k.type, k.os, k.browser].filter(Boolean).join(" · "); };
const deviceIcon = (v) => DEVICE_ICON[kindOf(v).type] || "❔";
const PAGE_NAMES = { home: "Home", players: "Players", shop: "Black Market", scratch: "Scratch cards", chat: "Chat", images: "Gallery", alerts: "Alerts",
  challenges: "Challenges", progression: "Progression", stats: "My stats", team: "Team progress", archives: "Archives", deaths: "Death images",
  requests: "Game requests", intel: "Field manual", settings: "Settings", more: "More" };
function pageName(r = "") {
  const [a, b] = String(r).split("/");
  if (a === "admin") return `Admin console${b ? ` › ${(MODULES.find((m) => m[0] === b) || [0, b])[1]}` : ""}`;
  return PAGE_NAMES[a] || a || "Home";
}
/** Where a survivor is right now, from the phone server's log and their Firebase presence. */
function presence(u, s) {
  if (s && now() - (s.last || 0) < ACTIVE_MS) return { tone: "toxic", live: true, label: `On the website · ${pageName(s.route)}` };
  if (u && u.online) return { tone: "plasma", live: true, label: "Online · Android app or a background tab" };
  const last = Math.max((u && u.lastSeen) || 0, (s && s.last) || 0);
  return { tone: "low", live: false, label: last ? `Last seen ${ago(last, now())}` : "Never seen" };
}
const presenceLine = (p) => h("div.presence", { vars: { "--c": `var(--${p.tone})` } }, h(`span.pdot${p.live ? ".live" : ""}`), p.label);

// ================================================================ PLAYERS (list)

let pFilter = "all", pSort = "active";
async function playersView(args) {
  if (args[0]) return playerDetail(args[0], args[1] || "");
  const [net, bans] = await Promise.all([netData().catch(() => null), bansData().catch(() => [])]);
  const seen = (net && net.seen) || {};
  const banned = new Set(bans.map((b) => b.uid));
  const lastActive = (u) => Math.max(u.lastSeen || 0, (seen[u.uid] || {}).last || 0);
  const onSite = (u) => !!seen[u.uid] && now() - seen[u.uid].last < ACTIVE_MS;
  const FILTERS = [["all", "All", () => true], ["online", "Online", (u) => u.online || onSite(u)], ["web", "On the website", onSite],
    ["admins", "Admins", (u) => u.admin], ["bankrupt", "Bankrupt", (u) => u.pd.bankruptcyLevel > 0], ["banned", "Banned", (u) => banned.has(u.uid)]];
  const SORTS = { active: (a, b) => lastActive(b) - lastActive(a), name: (a, b) => a.handle.localeCompare(b.handle), coins: (a, b) => b.pd.coins - a.pd.coins,
    level: (a, b) => b.pd.level - a.pd.level || b.pd.xp - a.pd.xp, deaths: (a, b) => E.totalDeaths(b.pd) - E.totalDeaths(a.pd) };
  const rows = h("div.list.players-admin");
  const paint = () => {
    const q = pq.trim().toLowerCase();
    const test = (FILTERS.find((f) => f[0] === pFilter) || FILTERS[0])[2];
    const list = S.users.filter((u) => test(u) && (!q || u.handle.toLowerCase().includes(q) || (u.email || "").toLowerCase().includes(q) || (u.displayName || "").toLowerCase().includes(q)
      || (seen[u.uid] || { visits: [] }).visits.some((v) => v.ip.includes(q)))).sort(SORTS[pSort] || SORTS.active);
    rows.replaceChildren(...(list.length ? list.map((u) => {
      const s = seen[u.uid];
      const v = s && s.visits[0];
      return h("div.item.tap", { onclick: () => go(`admin/players/${u.uid}`), role: "button", tabindex: "0" },
        avatar(u, "", u.online || onSite(u)),
        h("div.grow",
          h("div.ellipsis", h("b", u.handle), u.admin ? pill("ADMIN", "plasma") : null, banned.has(u.uid) ? pill("BANNED", "ember") : null, u.pd.bankruptcyLevel ? pill(standing(u).label, "ember") : null),
          h("div.small.muted.ellipsis", u.email || "no email"),
          presenceLine(presence(u, s)),
          v ? h("div.small.low.ellipsis", `${deviceIcon(v)} ${deviceLine(v)} · `, h("span.mono", v.ip)) : null),
        h("div.pa-right", h("div.num.amber", fmt(u.pd.coins)), h("div.small.prestige", `LV ${u.pd.level}`), h("div.small.ember", `${fmt(E.totalDeaths(u.pd))} ☠`)));
    }) : [empty("🔎", "No survivors match", "Try another filter or search.")]));
  };
  paint();
  const count = (f) => S.users.filter(f[2]).length;
  const chips = h("div.feed-chips", { role: "group", "aria-label": "Filter players" }, FILTERS.map((f) => h(`button${pFilter === f[0] ? ".on" : ""}`, { type: "button", "aria-pressed": String(pFilter === f[0]), onclick: () => { pFilter = f[0]; rerender(); } }, f[1], h("span.n", String(count(f))))));
  const sort = h("select.input.sort", { "aria-label": "Sort players", onchange: (e) => { pSort = e.target.value; paint(); } },
    [["active", "Recently active"], ["name", "Name"], ["coins", "Most coins"], ["level", "Highest level"], ["deaths", "Most deaths"]].map(([k, l]) => h("option", { value: k, selected: pSort === k }, l)));
  return h("div",
    h("div.toolbar",
      h("input.input.grow", { type: "search", placeholder: "Search name, email or IP", value: pq, oninput: (e) => { pq = e.target.value; paint(); } }),
      sort, btn("⬇ Export CSV", () => exportPlayers(seen, banned), "ghost"), btn("＋ Add a survivor", () => addSurvivorDialog(), "primary")),
    chips,
    net ? null : h("p.small.low", "The phone server's device log isn't reachable, so devices and IPs are hidden."),
    card(rows));
}

/** Everyone as a spreadsheet (opened safely: cells can't run as formulas). */
function exportPlayers(seen, banned) {
  const cell = (v) => { let s = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ["Handle", "Display name", "Email", "UID", "Admin", "Banned", "Coins", "Level", "XP", "Deaths", "Bankruptcy", "Online", "Last seen", "Last IP", "Last device"];
  const rows = S.users.map((u) => {
    const v = ((seen[u.uid] || {}).visits || [])[0];
    const last = Math.max(u.lastSeen || 0, (seen[u.uid] || {}).last || 0);
    return [u.handle, u.displayName, u.email, u.uid, u.admin ? "yes" : "", banned.has(u.uid) ? "yes" : "", u.pd.coins, u.pd.level, u.pd.xp, E.totalDeaths(u.pd), u.pd.bankruptcyLevel,
      u.online ? "yes" : "", last ? new Date(last).toISOString() : "", v ? v.ip : "", v ? deviceLine(v) : ""];
  });
  const csv = "﻿" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const a = h("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })), download: `dead-fest-players-${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(`${S.users.length} survivors exported.`, { tone: "toxic" });
}

// ================================================================ PLAYERS (one survivor)

const PTABS = [["", "Overview"], ["devices", "Devices & IPs"], ["activity", "Activity"], ["edit", "Edit profile"]];

async function playerDetail(uid, tab) {
  const u = userById(uid);
  if (!u) return h("div", h("a.back", { href: "#/admin/players" }, "← All players"), card(empty("👤", "Survivor not found", "They may have been deleted.")));
  const [banned, net] = await Promise.all([uid === S.me.uid ? null : cached(`ban:${uid}`, 20000, () => fb.myBan(uid)), netData().catch((e) => ({ error: e.message }))]);
  const s = net && net.seen ? net.seen[uid] : null;
  const v = s && s.visits[0];
  const d = u.pd;
  const head = card({ class: "hot player-head" },
    h("div.row.wrap", { style: { gap: "14px", alignItems: "flex-start" } },
      avatar(u, "lg", u.online),
      h("div.grow", { style: { minWidth: "200px" } },
        h("h2.ph-name", u.handle, u.admin ? pill("ADMIN", "plasma") : null, banned ? pill("BANNED", "ember") : null),
        h("div.small.muted", [u.displayName && u.displayName !== u.handle ? u.displayName : "", u.email || "no email"].filter(Boolean).join(" · ")),
        presenceLine(presence(u, s)),
        v ? h("div.small.low", `${deviceIcon(v)} ${deviceLine(v)} · `, h("span.mono", v.ip)) : h("div.small.low", "No website visits recorded")),
      h("div.row.wrap", { style: { gap: "8px" } },
        uid === S.me.uid ? null : btn("✉ Message", () => messageDialog(u), "small"),
        h("button.btn.small.ghost", { type: "button", onclick: () => { navigator.clipboard && navigator.clipboard.writeText(uid).then(() => toast("UID copied.", { tone: "toxic" })); }, title: uid }, "Copy UID"))),
    h("div.stat-strip", { style: { marginTop: "16px" } }, stat(fmt(d.coins), "Coins", "amber"), stat(`LV ${d.level}`, "Level", "prestige"), stat(fmt(E.totalDeaths(d)), "Deaths", "ember"),
      stat(String((s && s.visits.length) || 0), "Devices seen", "plasma")));
  const tabs = h("div.subtabs", PTABS.map(([k, l]) => h(`a${tab === k ? ".on" : ""}`, { href: `#/admin/players/${uid}${k ? `/${k}` : ""}` }, l)));
  const body = tab === "devices" ? devicesTab(u, s, net) : tab === "activity" ? await activityTab(u) : tab === "edit" ? editTab(u) : playerOverview(u, banned);
  return h("div", h("a.back", { href: "#/admin/players" }, "← All players"), h("div", { style: { marginTop: "10px" } }, head), tabs, banned && tab === "" ? h("div.banner", { vars: { "--c": "var(--ember)" } },
    `⛔ Banned${banned.byName ? ` by ${banned.byName}` : ""}${banned.at ? ` ${ago(banned.at, now())}` : ""}${banned.reason ? `: “${banned.reason}”` : "."}`) : null, body);
}

function devicesTab(u, s, net) {
  if (!net || net.error) return card(empty("📡", "The phone server didn't answer", (net && net.error) || "Devices and IPs come from the phone that serves the site."));
  if (!s || !s.visits.length) return card(empty("🕵", "No website visits yet", "They appear after this survivor next signs in on the website. Android app visits never show here: the app talks to Firebase directly."));
  const you = net.you || {};
  // Other accounts seen on the same address or the same browser: often the same person.
  const twins = [];
  for (const [ouid, o] of Object.entries(net.seen)) {
    if (ouid === u.uid) continue;
    const ip = o.visits.find((x) => s.visits.some((y) => y.ip === x.ip));
    const dev = o.visits.find((x) => s.visits.some((y) => y.device === x.device));
    if (ip || dev) twins.push({ uid: ouid, name: (userById(ouid) || {}).handle || o.name, how: dev ? "the same browser" : `the same IP (${ip.ip})`, strong: !!dev });
  }
  const row = (k, val) => (val == null || val === "" ? null : h("div.kv", h("span", k), h("span", val)));
  return h("div.stack",
    s.route ? card(h("div.row.between.wrap", h("div", h("div.kicker.low", "Last page"), h("b", pageName(s.route))), h("span.small.low", ago(s.routeAt || s.last, now())))) : null,
    twins.length ? card({ class: "amberish" }, h("h3", "Possible other accounts"), h("p.sub", "Accounts seen from the same browser are very likely the same person. The same IP can just mean the same home Wi-Fi."),
      h("div.list", twins.map((t) => h("div.item.tap", { onclick: () => go(`admin/players/${t.uid}`), role: "button", tabindex: "0" }, h("div.grow", h("b", t.name), h("div.small.muted", `Seen on ${t.how}`)), pill(t.strong ? "SAME BROWSER" : "SAME IP", t.strong ? "ember" : "amber"))))) : null,
    h("div.grid.g2", s.visits.map((v) => {
      const k = kindOf(v);
      const ipBlocked = !!net.ips[v.ip], devBlocked = !!net.devices[v.device];
      return card({ class: "device-card" },
        h("div.row", h("span.dev-ico", deviceIcon(v)), h("div.grow", h("b", [k.type, k.os].filter(Boolean).join(" · ")), h("div.small.muted", k.browser || "Unknown browser")),
          now() - v.at < ACTIVE_MS ? pill("ACTIVE", "toxic") : h("span.small.low", ago(v.at, now()))),
        h("div", { style: { marginTop: "10px" } },
          h("div.kv", h("span", "IP address"), h("span", h("span.mono", v.ip), ipBlocked ? pill("BLOCKED", "ember") : null)),
          h("div.kv", h("span", "Device ID"), h("span", h("span.mono", shortDevice(v.device)), devBlocked ? pill("BLOCKED", "ember") : null)),
          row("Screen", v.screen ? v.screen.replace("@", " @ ") + "x" : ""), row("Touch screen", v.touch == null ? "" : v.touch ? "Yes" : "No"),
          row("Installed as an app", v.installed == null ? "" : v.installed ? "Yes" : "No, in the browser"),
          row("Language", v.lang), row("Time zone", v.tz), row("Connection", v.net ? v.net.toUpperCase() : ""),
          row("Memory / CPU", v.mem || v.cores ? [v.mem ? `${v.mem} GB` : "", v.cores ? `${v.cores} cores` : ""].filter(Boolean).join(" · ") : ""),
          row("Last page", v.route ? pageName(v.route) : ""), row("First seen", v.first ? when(v.first, settings) : ""), row("Last seen", when(v.at, settings)), row("Check-ins", v.hits ? fmt(v.hits) : "")),
        h("details.ua", h("summary", "User agent"), h("code", v.ua || "—")),
        h("div.row.wrap", { style: { gap: "8px", marginTop: "10px" } },
          v.ip === you.ip ? h("span.small.low", "Your own address") : ipBlocked ? btn("Unblock IP", () => unbanNet("ip", v.ip), "small") : btn("Block IP", () => banNet("ip", v.ip, `${u.handle}'s`), "small danger"),
          v.device === you.device ? h("span.small.low", "Your own browser") : devBlocked ? btn("Unblock device", () => unbanNet("device", v.device), "small") : btn("Block device", () => banNet("device", v.device, `${u.handle}'s`), "small danger")));
    })),
    h("p.small.low", "From the phone server: the last 12 address and browser combinations this survivor used on the website. IPs and devices can change (mobile data, VPNs, cleared cookies)."));
}

async function activityTab(u) {
  let events = [];
  try { events = await cached(`ev:${u.uid}`, 60000, () => fb.userEvents(u.uid)); } catch (e) { return card(empty("📜", "Couldn't load their activity", e.message)); }
  const d = u.pd;
  const sectors = Object.entries(d.games).filter(([, st]) => st.deaths > 0).sort((a, b) => b[1].deaths - a[1].deaths);
  const maxDeaths = Math.max(1, ...sectors.map(([, st]) => st.deaths));
  const counts = {};
  for (const e of events) { const k = feedKind(e).group; counts[k] = (counts[k] || 0) + 1; }
  return h("div.grid.g2.activity",
    card(h("h3", "Recent activity"), h("p.sub", `Their last ${events.length} feed lines.`),
      events.length ? h("div.feed2", events.map((e) => { const k = feedKind(e); return h("div.feed-row", { vars: { "--c": `var(--${k.tone})` } }, h("span.feed-ico", k.ico), h("div.feed-msg", e.message), h("time.feed-when", { title: new Date(e.timestamp).toLocaleString() }, ago(e.timestamp, now()))); }))
        : empty("📭", "Nothing yet", "Their deaths, buys and level-ups will show here.")),
    h("div.stack",
      card(h("h3", "At a glance"), h("div.stat-strip.s3", stat(fmt(counts.deaths || 0), "Deaths logged", "ember"), stat(fmt(counts.market || 0), "Market moves", "amber"), stat(fmt(counts.progress || 0), "Milestones", "prestige")),
        h("div", { style: { marginTop: "12px" } }, kv("Achievements", `${(d.achievements || []).length} / ${C.ACHIEVEMENTS ? C.ACHIEVEMENTS.length : "?"}`, "amber"), kv("Survival streak", `${d.survivalStreak || 0} days`, "toxic"),
          kv("Last rations", d.lastDailyClaim ? ago(d.lastDailyClaim, now()) : "Never"), kv("Last death", d.lastDeathAt ? ago(d.lastDeathAt, now()) : "Never"), kv("Ever bankrupt", d.everBankrupt ? "Yes" : "No"))),
      card(h("h3", "Deaths by sector"), sectors.length ? h("div.sector-bars", sectors.map(([name, st]) => h("div.sbar", h("div.row.between.small", h("span.ellipsis", name), h("b.ember", fmt(st.deaths))), bar(st.deaths / maxDeaths, "ember"))))
        : h("p.muted", "No deaths yet."))));
}

/** Unsaved edits, kept across the live refreshes until saved or undone. */
let editDraft = null;
function editTab(u) {
  const d = u.pd;
  if (!editDraft || editDraft.uid !== u.uid) editDraft = { uid: u.uid, values: {}, flags: {} };
  const dv = editDraft;
  const f = {
    displayName: input({ type: "text", maxlength: 40, value: u.displayName || "" }), title: input({ type: "text", maxlength: 40, value: d.title || "" }),
    level: input({ type: "number", min: 1, value: d.level, inputmode: "numeric" }), xp: input({ type: "number", min: 0, value: d.xp, inputmode: "numeric" }),
    survivalStreak: input({ type: "number", min: 0, value: d.survivalStreak || 0, inputmode: "numeric" }),
    insulationTier: h("select.input", [0, 1, 2, 3, 4].map((n) => h("option", { value: n, selected: d.insulationTier === n }, n ? `Tier ${C.roman(n)}` : "None"))),
    bio: h("textarea.input", { rows: 3, maxlength: 200 }, d.bio || ""),
  };
  for (const [k, el] of Object.entries(f)) {
    if (k in dv.values) el.value = dv.values[k];
    el.addEventListener(el.tagName === "SELECT" ? "change" : "input", () => { dv.values[k] = el.value; });
  }
  const flags = { shield: d.shield, luckyCoin: d.luckyCoin, insurance: d.insurance, dailyUpgradeOwned: d.dailyUpgradeOwned, ...dv.flags };
  const flagRow = (k, title, desc) => switchRow(title, desc, flags[k], (val) => { flags[k] = val; dv.flags[k] = val; });
  const save = h("button.btn.primary", { type: "submit" }, "Save changes");
  return h("form", { onsubmit: async (e) => {
    e.preventDefault();
    const patch = {};
    const was = { displayName: u.displayName || "", title: d.title || "", level: d.level, xp: d.xp, survivalStreak: d.survivalStreak || 0, insulationTier: d.insulationTier, bio: d.bio || "" };
    for (const [k, el] of Object.entries(f)) { const val = ["level", "xp", "survivalStreak", "insulationTier"].includes(k) ? Number(el.value) : el.value; if (val !== was[k]) patch[k] = val; }
    for (const [k, val] of Object.entries(flags)) if (val !== d[k]) patch[k] = val;
    if (!Object.keys(patch).length) { editDraft = null; toast("Nothing changed.", { tone: "plasma" }); return; }
    save.disabled = true;
    const ok = await act("/api/admin/user/patch", { uid: u.uid, patch }, { success: `${u.handle} updated (${Object.keys(patch).length} change${Object.keys(patch).length === 1 ? "" : "s"}).` });
    save.disabled = false;
    if (ok) { editDraft = null; forget(`ev:${u.uid}`); rerender(); }
  } },
  h("div.grid.g2",
    card(h("h3", "Profile"), field("Display name", f.displayName, "Shown when they haven't picked a handle."), field("Title", f.title), field("Bio", f.bio)),
    card(h("h3", "Progress"), h("div.grid.g2", field("Level", f.level), field("XP", f.xp)), h("div.grid.g2", field("Survival streak (days)", f.survivalStreak), field("Wealth insulation", f.insulationTier)),
      h("p.small.low", "Coins and deaths are on the Overview tab, where changes go through the game's own rules.")),
    card(h("h3", "Items"), flagRow("shield", "Shield", "Blocks the next curse aimed at them."), flagRow("luckyCoin", "Lucky Coin", "Doubles their next scratch card coin win."),
      flagRow("insurance", "Insurance", "Halves their next casualty tax."), flagRow("dailyUpgradeOwned", "Ration upgrade", "Bigger daily rations, for good."))),
  h("div.actions", { style: { marginTop: "var(--gap)" } }, h("button.btn.ghost", { type: "button", onclick: () => { editDraft = null; rerender(); } }, "Undo changes"), save));
}

function messageDialog(u) {
  modal((close) => {
    const title = input({ type: "text", maxlength: 120, placeholder: "e.g. Heads up" });
    const body = h("textarea.input", { rows: 4, maxlength: 400, placeholder: "Your message" });
    const left = h("span.small.low", "400 left");
    body.addEventListener("input", () => { left.textContent = `${400 - body.value.length} left`; });
    return h("form", { onsubmit: async (e) => {
      e.preventDefault();
      if (await act("/api/admin/message", { uid: u.uid, title: title.value, body: body.value }, { success: `Message sent to ${u.handle}.` })) close();
    } },
    h("h3", `Message ${u.handle}`), h("p.small.muted", "It lands in their Alerts, on the website and in the Android app."),
    field("Title", title), field("Message", body), h("div.row.between", left, h("div.actions", btn("Cancel", close, "ghost"), h("button.btn.primary", { type: "submit" }, "Send"))));
  });
}

// ================================================================ SESSIONS (who's on, and on what)

async function sessionsView() {
  let net;
  try { net = await netData(); } catch (e) { return card(empty("📡", "The phone server didn't answer", e.message)); }
  const t = now();
  const entries = Object.entries(net.seen).map(([uid, s]) => ({ uid, s, u: userById(uid), v: s.visits[0] })).sort((a, b) => b.s.last - a.s.last);
  const active = entries.filter((x) => t - x.s.last < ACTIVE_MS);
  const today = entries.filter((x) => t - x.s.last < 86400000);
  const types = {};
  for (const x of today) { const k = kindOf(x.v).type; types[k] = (types[k] || 0) + 1; }
  const ips = new Set(entries.flatMap((x) => x.s.visits.map((v) => v.ip)));
  const appOnly = S.users.filter((u) => u.online && !(net.seen[u.uid] && t - net.seen[u.uid].last < ACTIVE_MS));
  const row = (x) => {
    const live = t - x.s.last < ACTIVE_MS;
    const name = x.u ? x.u.handle : x.s.name;
    return h("div.item.tap.session", { onclick: () => x.u && go(`admin/players/${x.uid}/devices`), role: "button", tabindex: "0" },
      h("span.dev-ico", deviceIcon(x.v)),
      h("div.grow",
        h("div.ellipsis", h("b", name), x.u ? null : pill("DELETED", "ember"), net.ips[x.v.ip] || net.devices[x.v.device] ? pill("BLOCKED", "ember") : null),
        h("div.small.muted.ellipsis", deviceLine(x.v)),
        h("div.small.low.ellipsis", h("span.mono", x.v.ip), x.v.tz ? ` · ${x.v.tz}` : "", x.v.installed ? " · installed app" : "")),
      h("div.session-right", live ? presenceLine({ tone: "toxic", live: true, label: pageName(x.s.route) }) : h("span.small.low", ago(x.s.last, t)), h("div.small.low", `${x.s.visits.length} device${x.s.visits.length === 1 ? "" : "s"}`)));
  };
  return h("div",
    h("div.stat-strip.s5", stat(fmt(active.length), "On the website now", "toxic"), stat(fmt(appOnly.length), "Online elsewhere", "plasma"), stat(fmt(today.length), "Seen today", "amber"),
      stat(`${types.Phone || 0} / ${types.PC || 0}`, "Phones / PCs today"), stat(fmt(ips.size), "Unique IPs", "prestige")),
    active.length ? frag(section("Right now", h("span.live-dot")), card(h("div.list", active.map(row)))) : null,
    appOnly.length ? frag(section("Online, but not on the website"), card(h("p.sub", "Their Firebase presence says online, but this phone server hasn't heard from them in 3 minutes: most likely the Android app (or a website tab left in the background)."),
      h("div.list", appOnly.map((u) => h("div.item.tap", { onclick: () => go(`admin/players/${u.uid}`), role: "button", tabindex: "0" }, avatar(u, "sm", true), h("div.grow", h("b", u.handle)), h("span.small.low", `heartbeat ${ago(u.lastSeen, t)}`)))))) : null,
    section("Everyone seen"), card(entries.length ? h("div.list", entries.map(row)) : empty("🕵", "Nobody yet", "Survivors appear after they sign in on the website.")),
    h("p.small.low", "Updates every 15 seconds while this page is open. Android app players only show as online: the app talks to Firebase directly, so its IP and device never reach the phone server."));
}

/** Keeps the Sessions and Devices pages fresh while they're open. */
let freshTimer = null;
export function after(args) {
  clearTimeout(freshTimer);
  const live = args[0] === "sessions" || (args[0] === "players" && (!args[1] || args[2] === "devices"));
  if (!live) return;
  const here = location.hash;
  freshTimer = setTimeout(() => { if (location.hash === here && !document.hidden) { forget("net"); rerender({ soft: true }); } else if (location.hash === here) after(args); }, 15000);
}
