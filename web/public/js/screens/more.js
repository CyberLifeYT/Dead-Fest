// More: the hub, Team Progress, Archives, the Field Manual, Settings and Edit Profile.
import { h, header, card, section, stat, pill, kv, empty, bar, btn, avatar, fmt, date, modal, confirmBox, toast, field, input, seg, switchRow } from "../ui.js";
import { S, act, fb, settings, saveSettings, now, go, rerender, refresh, live, pollMode, chatUnread } from "../core.js";
import * as E from "/shared/economy.js";
import * as C from "/shared/catalog.js";

// ================================================================ MORE

function moreScreen() {
  const tile = (path, ico, title, sub, badge = null, tone = "ember") => card({ class: "tap", onclick: () => go(path), role: "link", tabindex: "0" },
    h("div.row", h("div", { style: { fontSize: "26px", width: "40px", textAlign: "center" } }, ico), h("div.grow", h("h3", { style: { margin: 0 } }, title), h("div.small.muted", sub)), badge ? pill(badge, tone) : null));
  const g = S.global;
  return h("div", header("More", null, h("a.btn.small.ghost", { href: "#/settings" }, "⚙ Settings")),
    S.me.admin ? h("div", { style: { marginBottom: "var(--gap)" } }, tile("admin", "🛠", "Admin console", "Players, economy, sectors, seasons, deaths, broadcasts", "ADMIN", "plasma")) : null,
    section("Community"),
    h("div.grid.g2", tile("chat", "💬", "Group chat", "Chat, arrange matches and get help", chatUnread() ? "NEW" : null), tile("challenges", "🎯", "Weekly challenges", "Four goals, coins and XP", null),
      tile("alerts", "🔔", "Alerts", "Curses, shields, comments, admin changes", S.unread ? String(S.unread) : null), tile("images", "🖼", "Images", "The shared gallery"),
      tile("requests", "🎮", "Request a game", "The community queue")),
    section("You"),
    h("div.grid.g2", tile("stats", "📈", "My stats", "Coins over time, deaths, achievements"), tile("edit-profile", "🧟", "Edit profile", "Avatar, bio, badge colour"),
      tile("progression", "⭐", "Progression", "Levels, rewards and prestige"), tile("scratch", "🎟", "Scratch cards", `${fmt(g.economy.scratchCost)} coins a card`)),
    section("Dead-Fest"),
    h("div.grid.g2", tile("team", "🏆", "Team progress", "This season and every past one"), tile("archives", "📜", "Archives", "Sealed seasons"),
      tile("deaths", "📸", "Death images", "Xbox Death Detector evidence"), tile("intel", "📖", "Field manual", "How the economy works")));
}

// ================================================================ TEAM PROGRESS + ARCHIVES

function seasonSummary(players, sectors) {
  const totalCoins = players.reduce((a, p) => a + p.coins, 0);
  const totalDeaths = players.reduce((a, p) => a + p.deaths, 0);
  const richest = players.slice().sort((a, b) => b.coins - a.coins)[0];
  const deadliest = players.slice().sort((a, b) => b.deaths - a.deaths)[0];
  const bySector = {};
  for (const p of players) for (const [s, n] of Object.entries(p.games || {})) bySector[s] = (bySector[s] || 0) + n;
  const sectorRows = Object.entries(bySector).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const max = sectorRows.length ? sectorRows[0][1] : 1;
  return { totalCoins, totalDeaths, richest, deadliest, sectorRows, max, sectors };
}

function standingsList(players, detailed) {
  return h("div.list", players.slice().sort((a, b) => b.coins - a.coins).map((p, i) => h("div.item",
    h(`span.rank${i < 3 ? ".top" : ""}`, `#${i + 1}`), avatar({ pd: { avatar: p.avatar, color: p.color, avatarFrame: p.avatarFrame } }, "sm"),
    h("div.grow", h("b", p.name), h("div.small.muted", detailed ? `LV ${p.level || "?"}${p.prestigeCount ? ` · P${p.prestigeCount}` : ""} · ${p.title || "Survivor"}` : "Level & title not recorded")),
    h("div", { style: { textAlign: "right" } }, h("div.num.amber", fmt(p.coins)), h("div.small.ember", `${fmt(p.deaths)} deaths`)))));
}

function sectorBars(sum) {
  return sum.sectorRows.length ? h("div", sum.sectorRows.map(([s, n]) => h("div", { style: { marginBottom: "8px" } }, h("div.row.between.small", h("span", s), h("span.ember", fmt(n))), bar(n / sum.max, "ember"))))
    : h("p.muted", "No eliminations recorded");
}

function teamScreen() {
  const players = S.users.map((u) => ({ name: u.handle, coins: u.pd.coins, deaths: E.totalDeaths(u.pd), games: Object.fromEntries(Object.entries(u.pd.games).map(([k, v]) => [k, v.deaths])),
    level: u.pd.level, prestigeCount: u.pd.prestigeCount, title: u.pd.title, avatar: u.pd.avatar, color: u.pd.color, avatarFrame: u.pd.avatarFrame }));
  const sum = seasonSummary(players);
  const avgLevel = players.length ? players.reduce((a, p) => a + p.level, 0) / players.length : 0;
  const bankrupt = S.users.filter((u) => u.pd.bankruptcyLevel > 0).length;
  const insulated = S.users.filter((u) => u.pd.insulationTier > 0).length;
  const prestiges = S.users.reduce((a, u) => a + u.pd.prestigeCount, 0);
  const archives = S.archives || [];
  return h("div", header("Team progress", "This season, and every one before it"),
    card({ class: "hot" }, h("div.row.between", h("div", h("div.kicker.toxic", "Live now"), h("h3", S.global.currentSeasonName)), pill(`${players.length} SURVIVORS`)),
      h("div.grid.g4", { style: { marginTop: "10px" } }, stat(fmt(sum.totalCoins), "Coins in play", "amber"), stat(fmt(sum.totalDeaths), "Total deaths", "ember"), stat(avgLevel.toFixed(1), "Avg level", "prestige"),
        stat(fmt(Math.max(0, ...players.map((p) => p.level))), "Top level", "prestige"), stat(fmt(bankrupt), "Bankrupt", "ember"), stat(fmt(insulated), "Insulated", "amber"), stat(fmt(prestiges), "Prestiges", "prestige"), stat(fmt(S.global.grandTotal), "All-time eliminations", "ember")),
      h("div.grid.g2", { style: { marginTop: "12px" } }, sum.richest ? kv("Richest", `${sum.richest.name} · ${fmt(sum.richest.coins)}`, "amber") : null, sum.deadliest && sum.deadliest.deaths ? kv("Deadliest", `${sum.deadliest.name} · ${fmt(sum.deadliest.deaths)}`, "ember") : null)),
    h("div.grid.g2", { style: { marginTop: "var(--gap)" } }, card(h("h3", "Current standings"), players.length ? standingsList(players, true) : empty("🏆", "No standings yet")),
      card(h("h3", "Eliminations by sector"), sectorBars(sum))),
    section("Past Dead-Fests"), archiveList(archives));
}

function archiveList(archives) {
  return archives.length ? h("div.grid.g2", archives.map((a) => {
    const snaps = a.playerSnapshots || [];
    const champ = snaps.slice().sort((x, y) => (y.coins || 0) - (x.coins || 0))[0];
    return card({ class: "tap", onclick: () => archiveDetail(a), role: "button", tabindex: "0" }, h("div.row.between", h("h3", { style: { margin: 0 } }, a.name), pill(a.schemaVersion >= 2 ? "DETAILED" : "LEGACY", a.schemaVersion >= 2 ? "toxic" : "low")),
      h("div.small.muted", `Sealed ${date(a.timestamp)} · ${fmt(snaps.reduce((s, p) => s + (p.totalDeaths || 0), 0))} deaths · ${snaps.length} survivors`),
      champ ? h("div.small", "Champion: ", h("b.amber", champ.displayName || "Unknown survivor")) : null);
  })) : card(empty("📜", "No Dead-Fest archived", "Every past season will be listed here once it has been sealed."));
}

function archiveDetail(a) {
  const snaps = a.playerSnapshots || [];
  const detailed = (a.schemaVersion || 1) >= 2 && snaps.some((s) => (s.level || 0) > 0);
  const players = snaps.map((s) => ({ name: s.displayName || "Unknown survivor", coins: s.coins || 0, deaths: s.totalDeaths || 0, games: s.gameDeaths || {}, level: s.level, prestigeCount: s.prestigeCount,
    title: s.title, avatar: s.avatar, color: s.color, avatarFrame: s.avatarFrame }));
  const sum = seasonSummary(players);
  modal((close) => h("div", h("div.kicker.low", "Archived season"), h("h3", a.name), h("div.small.muted", `${a.startedAt ? date(a.startedAt) + " – " : ""}${date(a.timestamp)}`),
    a.notes ? h("p", a.notes) : null,
    !detailed ? h("div.banner", { vars: { "--c": "var(--low)" } }, "Archived before v2.0.7: levels, XP and titles weren't captured for this season.") : null,
    h("div.grid.g3", { style: { margin: "12px 0" } }, stat(fmt(players.length), "Survivors"), stat(fmt(sum.totalDeaths), "Season deaths", "ember"), stat(fmt(a.grandTotalAtEnd || 0), "Eliminations", "ember")),
    sum.richest ? kv("Champion", `${sum.richest.name} · ${fmt(sum.richest.coins)} coins at close`, "amber") : null,
    (a.sectorRoster || []).length ? h("div.row.wrap", { style: { gap: "6px", margin: "10px 0" } }, a.sectorRoster.map((s) => pill(s))) : null,
    section("Eliminations by sector"), sectorBars(sum), section("Final standings"), players.length ? standingsList(players, detailed) : h("p.muted", "This season was sealed before any survivor data was captured."),
    h("div.actions", btn("Close", close, "ghost"))), { wide: true });
}

function archivesScreen() {
  const archives = S.archives || [];
  return h("div", header("Archives hub", "Final standings from past seasons"),
    archives[0] ? frag(section("Latest archive"), archiveList([archives[0]])) : null,
    section("Earlier seasons"), archiveList(archives.slice(1)));
}
const frag = (...k) => { const f = document.createDocumentFragment(); f.append(...k.filter(Boolean)); return f; };

// ================================================================ FIELD MANUAL

function intelScreen() {
  const ec = S.global.economy;
  const block = (title, ...lines) => card(h("h3", title), ...lines.map((l) => (typeof l === "string" ? h("p.muted", l) : l)));
  return h("div", header("Field manual", "How coins, deaths and bankruptcy work"),
    h("div.grid.g2",
      block("Casualty tax", "Every recorded death costs coins. Your balance never goes below 0.",
        kv("Up to 500 coins", "a flat 25", "amber"), kv("Over 500", "15%", "amber"), kv("Over 1,000", "20%", "amber"), kv("Over 5,000", "30%", "amber")),
      block("Wealth Insulation (Black Market)", "Cuts the tax rate permanently. Insurance then absorbs part of whatever tax is left, once.",
        ...C.INSULATION_TIERS.map((i) => kv(`Tier ${C.roman(i.tier)} · ${i.name}`, `−${C.reductionOf(i, ec)}%`, "toxic")), kv("Insurance Policy", `absorbs ${ec.insurancePct}%`, "plasma")),
      block("Bankruptcy", "Hit 0 coins and you're in Level 1: Mutual Survival Reward payouts are halved. Level 1 ends as soon as you have coins again.",
        "Die again while bankrupt and it's Level 2. It ends once your balance is above 0 (penalties left over from the Android app have to be cleared by an admin first)."),
      block("Mutual Survival Reward", `When anyone dies, everyone else collects ${fmt(ec.survivalReward)} coins (half while bankrupt). In an overloaded sector, everyone collects more.`),
      block("Daily rations", `Claim ${fmt(ec.dailyBase)} free coins once per day on the Home screen. A Ration Upgrade raises them to ${fmt(ec.dailyUpgraded)} for good.`,
        "Claiming without dying since your last claim counts as surviving a full day: bonus XP and your streak grows."),
      block("XP & levels", `Deaths, purchases, scratch cards and surviving a full day all earn XP. Levels unlock badge colours, frames and titles. Hit level ${ec.xp.maxLevel} to prestige.`),
      block("Scratch cards", `${fmt(ec.scratchCost)} coins a card. The prize is settled the moment you pay. A Lucky Coin doubles your next coin win.`),
      block("Sector Overload", "An admin can overload one sector: deaths there pay every survivor more and earn more XP, up to x10.")),
    section("This terminal"),
    h("div.grid.g2",
      block("Same game as the app", "The website and the Android app share one Dead-Fest: the same accounts, coins, deaths and seasons, live. The site itself is served from one Android phone."),
      block("What admins can see", "When you use the website, the server that hosts it notes your IP address, a browser ID, what device and browser you're on, and which page you're on. Admins see this to stop cheating and abuse. Only your last 12 address and browser combinations are kept."),
      block("Performance Mode", "Turns off animations, live tickers, blur and the live connection. Built for cheap phones and weak signals. Settings → Performance.")));
}

// ================================================================ SETTINGS

function settingsScreen() {
  const me = S.me;
  const tri = (v) => (v === undefined ? "auto" : v ? "on" : "off");
  const fromTri = (v) => (v === "auto" ? undefined : v === "on");
  const handle = input({ value: me.username || "", maxlength: 20, autocomplete: "off" });
  const notifRow = (key, title, desc) => switchRow(title, desc, settings.notify[key] !== false, (v) => saveSettings({ notify: { ...settings.notify, [key]: v } }));
  const screenRow = (key, title, desc) => switchRow(title, desc, settings.screens[key] !== false, (v) => saveSettings({ screens: { ...settings.screens, [key]: v } }));
  const sysAvailable = "Notification" in window && window.isSecureContext;
  const mode = pollMode();
  return h("div", header("Settings", null),
    h("div.grid.g2",
      card(h("h3", "Identity"), h("div.row", avatar(me, "lg"), h("div", h("b", me.handle), h("div.small.muted", me.email || ""), h("div.small.low.mono", `ID ${me.uid.slice(0, 10)}`))),
        h("form", { style: { marginTop: "12px" }, onsubmit: async (e) => { e.preventDefault(); await act("/api/handle", { name: handle.value }, { success: (r) => `Handle updated to ${r.username}` }); } },
          field("Handle", handle, "3-20 characters. Letters, numbers and underscores."), h("button.btn.small.primary", { type: "submit" }, "Save handle")),
        h("div.row.wrap", { style: { marginTop: "12px" } }, h("a.btn.small", { href: "#/edit-profile" }, "Edit profile"), btn("Change password", changePassword, "small"))),
      card(h("h3", "Appearance"),
        h("div.field", h("span", "Theme"), seg(C.THEMES.map((t) => [t.id, t.name]), settings.theme, (v) => saveSettings({ theme: v }))),
        h("div.field", h("span", "Density"), seg([["comfortable", "Comfortable"], ["compact", "Compact"]], settings.density, (v) => saveSettings({ density: v }))),
        h("div.field", h("span", "Text size"), seg([["small", "Small"], ["normal", "Normal"], ["large", "Large"]], settings.textSize, (v) => saveSettings({ textSize: v }))),
        switchRow("24-hour clock", null, settings.clock24, (v) => saveSettings({ clock24: v })),
        switchRow("Reduce motion", "Shortens every animation to nothing", settings.reduceMotion, (v) => saveSettings({ reduceMotion: v })),
        h("p.small.low", "Semantic colours stay put in every theme: amber is always currency, green always success.")),
      card(h("h3", "Performance"),
        h("div.field", h("span", "Performance Mode"), seg([["auto", `Auto (${settings.autoPerf ? "on" : "off"} here)`], ["on", "On"], ["off", "Off"]], tri(settings.perf), (v) => saveSettings({ perf: fromTri(v) }))),
        h("p.small.muted", "Turns off animations, transitions, blur, glows and the ambient light; countdowns update once a minute; no live connection (it checks every 30 s instead). Switches on by itself for low-memory phones."),
        h("div.field", h("span", "Data saver"), seg([["auto", `Auto (${settings.autoLite ? "on" : "off"} here)`], ["on", "On"], ["off", "Off"]], tri(settings.dataSaver), (v) => saveSettings({ dataSaver: fromTri(v) }))),
        h("p.small.muted", "Thumbnails only (full pictures on tap), no cover art or videos, a shorter chat and feed, and checks every 60 s. Switches on by itself when your browser reports a slow or metered connection."),
        h("div.field", h("span", "Check for updates"), seg([["live", "Live"], ["15", "15 s"], ["30", "30 s"], ["60", "1 min"], ["300", "5 min"], ["manual", "Manual"]], settings.poll, (v) => saveSettings({ poll: v }))),
        h("p.small.low", `Right now: ${mode === "live" ? "live connection" : mode === "manual" ? "only when you tap Refresh" : `every ${mode} seconds`}.`),
        btn("↻ Refresh now", async () => { await live.poll(); await refresh(["me", "users", "global", "feed"]); rerender(); toast("Up to date.", { tone: "toxic" }); }, "small")),
      card(h("h3", "Notifications"),
        notifRow("cursed", "Curses", "When someone curses you"), notifRow("shield_blocked", "Shield", "When your Shield blocks a curse"), notifRow("admin", "Admin changes", "Coins, deaths and rights changed by an admin"),
        notifRow("comment", "Comments", "When someone comments on your image"), notifRow("game_request", "Game requests", "When your request is approved"), notifRow("image_removed", "Image removed", "When an admin removes your image"),
        notifRow("chat", "Chat messages", "New group chat messages"), notifRow("broadcast", "Broadcasts", "Admin broadcasts and update notices"),
        notifRow("levelUps", "Level-ups", "The level-up celebration"), notifRow("achievements", "Achievements", "When you earn a badge"),
        switchRow("Vibrate", "A short buzz with each notification (off in Performance Mode)", settings.vibrate, (v) => saveSettings({ vibrate: v })),
        sysAvailable ? switchRow("System notifications", "Show them in your phone's notification shade while Dead-Fest is in the background", settings.systemNotifications, async (v) => {
          if (v && Notification.permission !== "granted") { const p = await Notification.requestPermission(); if (p !== "granted") { toast("Notifications are blocked for this site in your browser settings.", { tone: "ember" }); return rerender(); } }
          saveSettings({ systemNotifications: v });
        }) : h("p.small.low", "System notifications need a secure (https) address. Over the home Wi-Fi or Tailscale you get in-app notifications instead.")),
      card(h("h3", "Screens"),
        screenRow("homeFeed", "Live feed on Home", null), screenRow("othersTicker", "Other survivors in the feed", "Off shows only your own events and broadcasts"),
        screenRow("onlineDots", "Online dots", null), screenRow("chatImages", "Photos in chat", "Off shows a button instead (data saver also does this)"),
        screenRow("galleryAutoload", "Load gallery thumbnails", "Off shows placeholders until you open one"), screenRow("confirmPurchases", "Confirm purchases", null),
        screenRow("confirmDeath", "Confirm before recording a death", "Shows the tax first")),
      card(h("h3", "About Dead-Fest"), kv("Season", S.global.currentSeasonName), kv("Connection", S.connected ? "CONNECTED" : "RECONNECTING", S.connected ? "toxic" : "ember"),
        kv("Server time", new Date(now()).toLocaleString()), kv("This device", `${navigator.deviceMemory ? navigator.deviceMemory + " GB · " : ""}${navigator.hardwareConcurrency || "?"} cores`),
        h("div.row.wrap", { style: { marginTop: "14px" } }, btn("Terminate session (log out)", async () => {
          if (!(await confirmBox("Terminate session?", "You'll need your email and password to sign back in.", { ok: "Log out", tone: "danger" }))) return;
          live.stop(); await fb.logout().catch(() => {}); location.hash = "#/home";
        }, "danger")))));
}

async function changePassword() {
  const cur = input({ type: "password", autocomplete: "current-password" });
  const next = input({ type: "password", autocomplete: "new-password", minlength: 6 });
  modal((close) => h("form", { onsubmit: async (e) => { e.preventDefault(); try { await fb.changePassword(cur.value, next.value); toast("Password changed. It is the same for the Android app.", { tone: "toxic" }); close(); } catch (err) { toast(err.message, { tone: "ember" }); } } },
    h("h3", "Change password"), field("Current password", cur), field("New password", next, "At least 6 characters."), h("div.actions", btn("Cancel", close, "ghost"), h("button.btn.primary", { type: "submit" }, "Save"))));
}

// ================================================================ EDIT PROFILE

let profileDraft = null;
function profileScreen() {
  const d = S.me.pd;
  if (!profileDraft) profileDraft = { avatar: d.avatar || "💀", bio: d.bio || "", color: d.color || "#536DFE" };
  const rewards = S.rewards.length ? S.rewards : C.DEFAULT_LEVEL_REWARDS;
  const colours = [...new Set([...C.BASE_COLOURS, ...rewards.filter((r) => r.type === "color" && C.rewardUnlocked(r, d.level, d.prestigeCount)).map((r) => r.value.toUpperCase())])];
  const preview = () => avatar({ pd: { ...d, ...profileDraft } }, "lg");
  const prev = h("div", preview());
  const repaint = () => prev.replaceChildren(preview());
  const bio = h("textarea.input", { maxlength: C.MAX_BIO, value: profileDraft.bio, oninput: (e) => { profileDraft.bio = e.target.value; } });
  const avatarGrid = h("div.row.wrap", { style: { gap: "6px" } }, C.AVATARS.map((a) => h("button.btn.small", { type: "button", style: { fontSize: "20px", minWidth: "44px", borderColor: profileDraft.avatar === a ? "var(--ember)" : "" },
    onclick: (e) => { profileDraft.avatar = a; avatarGrid.querySelectorAll("button").forEach((b) => { b.style.borderColor = ""; }); e.currentTarget.style.borderColor = "var(--ember)"; repaint(); }, "aria-label": `Avatar ${a}` }, a)));
  const colourRow = h("div.row.wrap", { style: { gap: "8px" } }, colours.map((c) => h("button", { type: "button", "aria-label": `Colour ${c}`, style: { width: "36px", height: "36px", borderRadius: "50%", background: c, cursor: "pointer", border: profileDraft.color.toUpperCase() === c ? "3px solid #fff" : "2px solid var(--line)" },
    onclick: (e) => { profileDraft.color = c; colourRow.querySelectorAll("button").forEach((b) => { b.style.border = "2px solid var(--line)"; }); e.currentTarget.style.border = "3px solid #fff"; repaint(); } })));
  return h("div", header("Edit profile", null, h("a.back", { href: "#/more" }, "← More")),
    h("div.grid.g2", card(h("div.row", prev, h("div", h("b", S.me.handle), h("div.small.muted", d.title || "Survivor"))), section("Avatar"), avatarGrid),
      card(section("Badge colour"), colourRow, h("p.small.low", "Levelling up unlocks more colours."), section("Bio"), bio, h("div.hint", `Up to ${C.MAX_BIO} characters.`),
        h("div.row", btn("Save profile", async () => { const r = await act("/api/profile", profileDraft, { success: "Profile saved" }); if (r) { profileDraft = null; go("more"); } }, "primary"),
          btn("Cancel", () => { profileDraft = null; go("more"); }, "ghost")))));
}

export const screens = {
  more: { render: moreScreen },
  team: { needs: ["archives"], render: teamScreen },
  archives: { needs: ["archives"], render: archivesScreen },
  intel: { render: intelScreen },
  settings: { render: settingsScreen },
  "edit-profile": { render: profileScreen },
};
