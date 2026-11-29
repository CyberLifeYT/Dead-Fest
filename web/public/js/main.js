// Boot: sign-in, the shell (bottom bar on phones, sidebar on wide screens) and the screens.
import { h, SKULL, field, input, btn, toast, pill } from "./ui.js";
import { S, fb, refresh, live, registerScreens, setShell, renderRoute, route, applySettings, rerender, chatUnread, settings } from "./core.js";
import * as player from "./screens/player.js";
import * as community from "./screens/community.js";
import * as more from "./screens/more.js";

registerScreens({ ...player.screens, ...community.screens, ...more.screens,
  admin: { needs: ["feed", "requests", "archives"], render: async (args) => (await import("./admin.js")).render(args), after: (args) => import("./admin.js").then((m) => m.after && m.after(args)) },
});

const root = document.getElementById("root");
const NAV = [
  ["home", "🏚", "Home"], ["players", "👥", "Players"], ["shop", "🛒", "Shop"], ["scratch", "🎟", "Scratch"], ["more", "☰", "More"],
];
const SIDE_EXTRA = [["chat", "💬", "Chat"], ["images", "🖼", "Gallery"], ["alerts", "🔔", "Alerts"], ["challenges", "🎯", "Challenges"], ["progression", "⭐", "Progression"],
  ["stats", "📈", "My stats"], ["team", "🏆", "Team progress"], ["archives", "📜", "Archives"], ["deaths", "📸", "Death images"], ["requests", "🎮", "Request a game"],
  ["intel", "📖", "Field manual"], ["settings", "⚙", "Settings"]];

let view, nav, side, connBadge;

function brand() {
  return h("div.brand", SKULL(), h("div", h("b", "DEAD", h("em", "-FEST")), h("small", "SURVIVAL TERMINAL")));
}

function buildShell() {
  view = h("main#view", { tabindex: "-1" });
  nav = h("nav.bottom-nav", { "aria-label": "Main" });
  side = h("nav.side", { "aria-label": "Main" });
  connBadge = h("div.conn");
  root.replaceChildren(h("div#shell", side, view, nav, connBadge));
}

function paintNav() {
  const cur = route().name;
  const dot = (name) => (name === "more" && (S.unread > 0 || chatUnread()) ? h("span.dot", S.unread > 0 ? String(Math.min(99, S.unread)) : "•")
    : name === "alerts" && S.unread > 0 ? h("span.dot", String(Math.min(99, S.unread)))
      : name === "chat" && chatUnread() ? h("span.dot", "•") : null);
  const link = (name, ico, label) => h(`a${cur === name || (name === "more" && !NAV.some((n) => n[0] === cur)) ? ".on" : ""}`, { href: `#/${name}`, "aria-current": cur === name ? "page" : null },
    h("span.ico", { "aria-hidden": "true" }, ico), h("span", label), dot(name));
  nav.replaceChildren(...NAV.map((n) => link(...n)));
  const sideLink = (name, ico, label) => h(`a${cur === name ? ".on" : ""}`, { href: `#/${name}` }, h("span.ico", { "aria-hidden": "true" }, ico), h("span", label), dot(name));
  side.replaceChildren(brand(), ...NAV.slice(0, 4).map((n) => sideLink(...n)), h("div.sep"), ...SIDE_EXTRA.map((n) => sideLink(...n)),
    S.me && S.me.admin ? frag2(h("div.sep"), sideLink("admin", "🛠", "Admin")) : null,
    h("div.foot", S.me ? `${S.me.handle}` : "", h("br"), h("span.mono", S.global ? S.global.currentSeasonName : "")));
  const off = !S.online || (!S.connected && settings.poll !== "manual");
  connBadge.replaceChildren(off ? pill(S.online ? "RECONNECTING" : "OFFLINE", "ember") : "");
  document.title = S.unread > 0 ? `(${S.unread}) Dead-Fest` : "Dead-Fest";
}
const frag2 = (...k) => { const f = document.createDocumentFragment(); f.append(...k); return f; };

setShell(async (navOnly) => {
  if (!S.me) return;
  paintNav();
  if (!navOnly) await renderRoute(view);
});

window.addEventListener("hashchange", () => { if (S.me) { paintNav(); renderRoute(view); } });

// "Skip to content" jumps past the navigation without touching the hash (it holds the route).
document.getElementById("skip").addEventListener("click", (e) => { e.preventDefault(); const v = document.getElementById("view"); if (v) { v.focus(); v.scrollIntoView(); } });

// Keyboard: anything acting as a button or link (role="button" / role="link" on a div, card or picture)
// responds to Enter, and buttons to Space too, like the real thing.
document.addEventListener("keydown", (e) => {
  const t = e.target;
  if (!t || !t.getAttribute || /^(BUTTON|A|INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
  const role = t.getAttribute("role");
  if ((role === "button" && (e.key === "Enter" || e.key === " ")) || (role === "link" && e.key === "Enter")) { e.preventDefault(); t.click(); }
});

// ================================================================ sign in (the app's Firebase accounts)

const LS = {
  get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } },
  set: (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* private mode */ } },
};
const LAST_EMAIL = "df.lastEmail", LINK_EMAIL = "df.linkEmail";
const linkUrl = () => `${location.origin}/${new URLSearchParams(location.search).has("emulator") ? "?emulator" : ""}`;
let typedEmail = LS.get(LAST_EMAIL);
let sentTimer = null;

const TITLES = {
  login: ["Welcome back", "Sign in with your Dead-Fest app account."],
  link: ["Sign in by email", "No password needed. We'll email you a one-time sign-in link."],
  signup: ["New survivor", "Make an account. It works in the Android app too."],
  reset: ["Reset your password", "We'll email you a link to choose a new one."],
};

function shell(...body) {
  clearInterval(sentTimer);
  root.replaceChildren(h("div.login", h("div.box",
    h("div.mark", SKULL()), h("h1", "DEAD", h("em", "-FEST")), h("div.tag", "SURVIVAL TERMINAL"),
    h("div.card.auth", ...body),
    h("p.auth-help", "Can't get in? An admin can make an account for you, or email you a reset link, from the admin console."))));
}

const authLink = (text, onPick) => h("a", { href: "#", onclick: (e) => { e.preventDefault(); onPick(); } }, text);

function passwordInput(autocomplete) {
  const inp = input({ type: "password", autocomplete, minlength: 6 });
  const eye = h("button.eye", { type: "button", "aria-label": "Show password" }, "Show");
  eye.onclick = () => {
    const show = inp.type === "password";
    inp.type = show ? "text" : "password";
    eye.textContent = show ? "Hide" : "Show";
    eye.setAttribute("aria-label", show ? "Hide password" : "Show password");
    inp.focus();
  };
  return { inp, wrap: h("div.pw", inp, eye) };
}

function errorBox() {
  const box = h("div.auth-err", { role: "alert", hidden: true });
  box.show = (e) => {
    box.hidden = false;
    const locked = /too-many-requests/.test((e && e.code) || "");
    box.replaceChildren(...[h("div", e.message || String(e)), locked ? h("div.row.wrap", { style: { gap: "8px", marginTop: "10px" } },
      btn("Email me a sign-in link", () => loginScreen("link"), "small toxic"), btn("Reset my password", () => loginScreen("reset"), "small")) : null].filter(Boolean));
  };
  return box;
}

function loginScreen(mode = "login", { error = null } = {}) {
  const email = input({ type: "email", autocomplete: "username", inputmode: "email", value: typedEmail, placeholder: "you@example.com",
    oninput: (e) => { typedEmail = e.target.value.trim(); } });
  const pw = passwordInput(mode === "signup" ? "new-password" : "current-password");
  const name = input({ type: "text", autocomplete: "nickname", maxlength: 40, placeholder: "What the wasteland calls you" });
  const err = errorBox();
  const label = { login: "Enter the wasteland", link: "Email me a sign-in link", signup: "Create survivor", reset: "Email me a reset link" }[mode];
  const submit = h("button.btn.primary.block.big", { type: "submit" }, label);

  const form = h("form", { novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      err.hidden = true;
      const address = email.value.trim();
      if (mode === "signup" && !name.value.trim()) { err.show({ message: "Pick a display name." }); name.focus(); return; }
      if (!address) { err.show({ message: "Enter your email." }); email.focus(); return; }
      if ((mode === "login" || mode === "signup") && !pw.inp.value) { err.show({ message: "Enter your password." }); pw.inp.focus(); return; }
      submit.disabled = true;
      submit.textContent = "One moment...";
      try {
        LS.set(LAST_EMAIL, address);
        if (mode === "signup") await fb.signup(address, pw.inp.value, name.value);
        else if (mode === "login") await fb.login(address, pw.inp.value);
        else if (mode === "reset") { await fb.resetPassword(address); sentScreen("reset", address); return; }
        else { await fb.sendSignInLink(address, linkUrl()); LS.set(LINK_EMAIL, address); sentScreen("link", address); return; }
      } catch (e2) {
        if (e2.code === "BANNED") { loginScreen("login", { error: e2 }); return; }
        err.show(e2);
      }
      submit.disabled = false;
      submit.textContent = label;
    },
  },
  mode === "signup" ? field("Display name", name) : null,
  field("Email", email),
  mode === "login" || mode === "signup" ? h("label.field",
    h("span.row.between", h("span", "Password"), mode === "login" ? h("a.forgot", { href: "#", onclick: (e) => { e.preventDefault(); loginScreen("reset"); } }, "Forgot password?") : null),
    pw.wrap, mode === "signup" ? h("div.hint", "At least 6 characters.") : null) : null,
  err, submit);

  const tab = (m, text) => h(`button${mode === m ? ".on" : ""}`, { type: "button", role: "tab", "aria-selected": String(mode === m), onclick: () => loginScreen(m) }, text);
  const tabs = mode === "login" || mode === "link" ? h("div.seg.auth-tabs", { role: "tablist" }, tab("login", "Password"), tab("link", "Email link")) : null;

  const foot = mode === "signup" ? h("p.auth-foot", "Already a survivor? ", authLink("Sign in", () => loginScreen("login")))
    : mode === "reset" ? h("p.auth-foot", authLink("Back to sign in", () => loginScreen("login")), h("span.dotsep", "·"), authLink("Use an email link instead", () => loginScreen("link")))
      : h("p.auth-foot", "New here? ", authLink("Create a survivor", () => loginScreen("signup")));

  const [title, sub] = TITLES[mode];
  shell(tabs, h("h2.auth-title", title), h("p.auth-sub", sub), form, foot);
  if (error) err.show(error);
  (mode === "signup" ? name : !email.value ? email : mode === "login" ? pw.inp : submit).focus();
}

/** "Check your inbox", with a resend that waits a minute between sends. */
function sentScreen(kind, address) {
  const resend = h("button.btn.block", { type: "button" });
  shell(h("div.auth-icon", { "aria-hidden": "true" }, "✉"), h("h2.auth-title", "Check your inbox"),
    h("p.auth-sub", kind === "reset" ? "We sent a link to choose a new password to " : "We sent a one-time sign-in link to ", h("b", address), "."),
    h("ol.auth-steps", kind === "reset"
      ? [h("li", "Open the email from Dead-Fest (check spam too)."), h("li", "Tap the link and choose a new password."), h("li", "Come back here and sign in with it.")]
      : [h("li", "Open the email from Dead-Fest (check spam too)."), h("li", "Tap the link. On this device it signs you straight in."), h("li", "The link works once and expires, so ask for a new one any time.")]),
    resend,
    h("p.auth-foot", authLink("Use a different email", () => loginScreen(kind === "reset" ? "reset" : "link")), h("span.dotsep", "·"), authLink("Back to sign in", () => loginScreen("login"))));
  let left = 60;
  const paint = () => { resend.disabled = left > 0; resend.textContent = left > 0 ? `Send again in ${left}s` : "Send it again"; };
  const count = () => { left = 60; paint(); clearInterval(sentTimer); sentTimer = setInterval(() => { left--; paint(); if (left <= 0) clearInterval(sentTimer); }, 1000); };
  count();
  resend.onclick = async () => {
    resend.disabled = true;
    try {
      if (kind === "reset") await fb.resetPassword(address); else await fb.sendSignInLink(address, linkUrl());
      toast("Sent again.", { tone: "toxic" });
      count();
    } catch (e) { toast(e.message, { tone: "ember", ms: 7000 }); paint(); }
  };
}

/** Arrived from a sign-in link: finish it, asking for the email when it was opened on another device. */
async function finishLink() {
  const href = location.href;
  const keep = new URLSearchParams(location.search).has("emulator") ? "?emulator" : "";
  const clear = () => history.replaceState(null, "", location.pathname + keep + location.hash);
  const attempt = async (address) => {
    await fb.finishSignInLink(address, href);
    LS.set(LINK_EMAIL, "");
    LS.set(LAST_EMAIL, address);
    clear();
  };
  const saved = LS.get(LINK_EMAIL);
  if (saved) {
    shell(h("h2.auth-title", "Signing you in..."), h("p.auth-sub", "One moment."));
    try { await attempt(saved); return; } catch (e) { clear(); loginScreen("link", { error: e }); return; }
  }
  const email = input({ type: "email", autocomplete: "username", inputmode: "email", value: typedEmail });
  const err = errorBox();
  const submit = h("button.btn.primary.block.big", { type: "submit" }, "Finish signing in");
  shell(h("h2.auth-title", "Confirm your email"), h("p.auth-sub", "This link was opened in a different browser from the one that asked for it. Type the email it was sent to."),
    h("form", { novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      err.hidden = true;
      submit.disabled = true;
      try { await attempt(email.value.trim()); } catch (e2) { err.show(e2); submit.disabled = false; }
    } }, field("Email", email), err, submit),
    h("p.auth-foot", authLink("Cancel", () => { clear(); loginScreen("login"); })));
  email.focus();
}

/** Signed in: load the survivors and settings once, then go live. */
let authNotice = null;

async function enter() {
  const ban = await fb.myBan();
  if (ban) { authNotice = { code: "BANNED", message: fb.bannedMessage(ban) }; await fb.logout(); return; }
  await refresh(["users", "global", "alerts"]);
  if (!S.me) {
    root.replaceChildren(h("div.login", h("div.box.card", h("h3", "Setting up your survivor..."), h("p.muted", "One moment."))));
    await new Promise((r) => setTimeout(r, 1500));
    await refresh(["users"]);
  }
  buildShell();
  live.start();
  rerender();
  pingSeen(true);
}

/**
 * Tells the phone server this survivor is here: what they're using and which page they're on, for
 * the admin's Sessions view and IP/device bans. Sent on sign-in, on page changes (at most every
 * 20 s) and every 2 minutes while the tab is open.
 */
let lastPing = 0, pingTimer = null;
function pingSeen(force = false) {
  if (!S.me || (!force && Date.now() - lastPing < 20000)) return;
  lastPing = Date.now();
  const c = navigator.connection || {};
  const info = {
    route: location.hash.replace(/^#\/?/, "").replace(/[^a-z0-9/_-]/gi, "").slice(0, 60) || "home",
    screen: `${screen.width}x${screen.height}@${Math.round((devicePixelRatio || 1) * 10) / 10}`,
    tz: (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; } })(),
    lang: navigator.language || "", net: c.effectiveType || "", mem: navigator.deviceMemory, cores: navigator.hardwareConcurrency,
    installed: matchMedia("(display-mode: standalone)").matches || navigator.standalone === true, touch: (navigator.maxTouchPoints || 0) > 0,
  };
  fb.idToken().then((t) => t && fetch("/api/seen", { method: "POST", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, body: JSON.stringify(info), keepalive: true })).catch(() => {});
  clearInterval(pingTimer);
  pingTimer = setInterval(() => { if (!document.hidden) pingSeen(true); }, 120000);
}
window.addEventListener("hashchange", () => pingSeen());
document.addEventListener("visibilitychange", () => { if (!document.hidden) pingSeen(); });

applySettings();
// Developers: http://localhost:8787/?emulator runs against the local Firebase emulators instead.
const useEmulator = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has("emulator");
fb.init(window.firebase, useEmulator ? { emulator: { host: "127.0.0.1", firestorePort: 8080, authPort: 9099 } } : {});
fb.onAuth((user) => {
  if (user) enter().catch((e) => {
    console.error(e);
    root.replaceChildren(h("div.login", h("div.box.card", h("h3", "Can't reach Dead-Fest"), h("p.muted", String(e.message || e)), btn("Try again", () => location.reload(), "primary"))));
  });
  else { live.stop(); S.me = null; if (fb.isSignInLink(location.href)) finishLink(); else { loginScreen("login", { error: authNotice }); authNotice = null; } }
});
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
