// Community screens: group chat, the image gallery (reactions + comments), alerts, game requests and
// the Xbox death evidence gallery.
import { h, header, card, section, pill, empty, btn, avatar, ago, when, modal, confirmBox, viewImage, compressImage, toast, field, input, seg } from "../ui.js";
import { S, act, fb, settings, now, userById, liteOn, rerender, markChatSeen, refresh } from "../core.js";
import * as M from "/shared/moderation.js";
import * as C from "/shared/catalog.js";
import { dossier } from "./player.js";

// ================================================================ CHAT

let chatDraft = "";
let chatImage = null;
function chatScreen() {
  const msgs = S.chat || [];
  markChatSeen();
  const showImages = settings.screens.chatImages && !liteOn();
  const list = h("div.chat", msgs.length ? msgs.map((m) => {
    const mine = m.senderUid === S.me.uid;
    const u = userById(m.senderUid);
    return h(`div.msg${mine ? ".mine" : ""}`,
      h("button", { type: "button", style: { background: "none", border: 0, padding: 0, cursor: "pointer" }, onclick: () => u && dossier(u.uid), "aria-label": m.senderName }, avatar(u || { pd: { avatar: m.senderAvatar, color: m.senderColor } }, "sm")),
      h("div.bubble", { vars: { "--c": m.senderColor || "var(--mid)" } },
        mine ? null : h("div.who", m.senderName),
        m.text ? h("div", { style: { whiteSpace: "pre-wrap" } }, m.text) : null,
        m.thumbUrl ? (showImages ? h("img", { src: m.thumbUrl, alt: `Photo from ${m.senderName}, open full size`, role: "button", tabindex: "0", loading: "lazy", width: m.imageWidth || null, onclick: () => viewImage(() => fb.imageData(m.imageId)) })
          : btn("📷 Show photo", () => viewImage(() => fb.imageData(m.imageId)), "small ghost")) : null,
        h("div.row.between", h("span.t", when(m.createdAt, settings)),
          mine || S.me.admin ? h("button", { type: "button", style: { background: "none", border: 0, color: "var(--low)", cursor: "pointer", fontSize: "11px" },
            onclick: async () => { if (await confirmBox("Delete this message?", "It's removed for everyone.", { ok: "Delete", tone: "danger" })) act("/api/chat/delete", { id: m.id }, { success: "Message deleted" }); } }, "delete") : null)));
  }) : empty("💬", "No messages yet", "Chat, arrange matches and get help from the rest of the group."));
  const text = h("textarea.input", { rows: 1, maxlength: C.MAX_CHAT, placeholder: "Message the group...", value: chatDraft, style: { minHeight: "44px" },
    oninput: (e) => { chatDraft = e.target.value; },
    onkeydown: (e) => { if (e.key === "Enter" && !e.shiftKey && !matchMedia("(pointer: coarse)").matches) { e.preventDefault(); send(); } } });
  const file = h("input", { type: "file", accept: "image/*", hidden: true, onchange: async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { chatImage = await compressImage(f); rerender(); } catch (err) { toast(err.message, { tone: "ember" }); }
  } });
  const sendBtn = h("button.btn.primary", { type: "button", onclick: () => send(), "aria-label": "Send" }, "➤");
  async function send() {
    const t = chatDraft.trim();
    if (!t && !chatImage) return;
    sendBtn.disabled = true;
    const body = { text: t };
    if (chatImage) body.image = { full: chatImage.full, thumb: chatImage.thumb, width: chatImage.width, height: chatImage.height };
    const r = await act("/api/chat", body);
    sendBtn.disabled = false;
    if (r) { chatDraft = ""; chatImage = null; text.value = ""; await refresh(["chat"]); rerender(); }
  }
  return h("div", header("Survivor relay", "The group chat"),
    card({ class: "chat-card" }, list),
    chatImage ? h("div.row", { style: { marginTop: "8px" } }, h("img", { src: chatImage.preview, alt: "", style: { height: "64px", borderRadius: "8px" } }), btn("Remove photo", () => { chatImage = null; rerender(); }, "small ghost")) : null,
    h("div.composer", h("button.btn", { type: "button", onclick: () => file.click(), "aria-label": "Add a photo" }, "📷"), file, text, sendBtn));
}

// ================================================================ GALLERY

function galleryScreen() {
  const imgs = S.images || [];
  const file = h("input", { type: "file", accept: "image/*", hidden: true, onchange: async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    let img;
    try { img = await compressImage(f); } catch (err) { return toast(err.message, { tone: "ember" }); }
    const cap = input({ maxlength: C.MAX_CAPTION, placeholder: "Say something (optional)" });
    modal((close) => h("form", { onsubmit: async (ev) => {
      ev.preventDefault();
      const r = await act("/api/images", { caption: cap.value, image: { full: img.full, thumb: img.thumb, width: img.width, height: img.height } }, { success: "Image shared with every survivor." });
      if (r) { close(); await refresh(["images"]); rerender(); }
    } }, h("h3", "Share an image"), h("img", { src: img.preview, alt: "", style: { borderRadius: "12px", margin: "0 auto 12px", maxHeight: "260px" } }), field("Caption", cap),
      h("div.actions", btn("Cancel", close, "ghost"), h("button.btn.primary", { type: "submit" }, "Share"))));
  } });
  const auto = settings.screens.galleryAutoload && !liteOn();
  return h("div", header("Images", "Pictures shared by the group", btn("📷 Share an image", () => file.click(), "primary"), file),
    imgs.length ? h("div.gallery", imgs.map((im) => h("button.tile", { type: "button", onclick: () => openImage(im.id), "aria-label": im.caption || `Image by ${im.uploaderName}` },
      auto ? h("img", { src: im.thumbUrl, alt: im.caption || `Picture from ${im.uploaderName}`, loading: "lazy" }) : h("div", { style: { display: "grid", placeItems: "center", height: "100%", fontSize: "28px" } }, "🖼"),
      h("div.cap", h("div.ellipsis", im.caption || im.uploaderName), h("div.small.low", im.uploaderName)))))
      : empty("🖼", "No images yet", "Share the first one."));
}

async function openImage(id) {
  const find = () => (S.images || []).find((x) => x.id === id);
  let im = find();
  if (!im) return;
  let comments = [];
  let reacts = {};
  im.reactions = {};
  im.myReaction = null;
  const tally = () => { im.reactions = {}; for (const e of Object.values(reacts)) im.reactions[e] = (im.reactions[e] || 0) + 1; im.myReaction = reacts[S.me.uid] || null; };
  const draft = input({ maxlength: C.MAX_COMMENT, placeholder: "Add a comment" });
  const reactRow = h("div.react");
  const commentList = h("div.list");
  const paint = () => {
    im = find() || im;
    reactRow.replaceChildren(...C.REACTIONS.map((e) => h(`button${im.myReaction === e ? ".on" : ""}`, { type: "button", onclick: async () => {
      await act("/api/images/react", { id, emoji: e, current: im.myReaction }, { quiet: true });
      reacts = await fb.reactions(id); tally(); paint();
    } }, e, im.reactions[e] ? ` ${im.reactions[e]}` : "")));
    commentList.replaceChildren(...(comments.length ? comments.map((c) => h("div.item", avatar(userById(c.uid) || { pd: { avatar: c.avatar } }, "sm"),
      h("div.grow", h("b.small", c.name), h("div", c.text), h("div.small.low", ago(c.createdAt, now()))),
      c.uid === S.me.uid || im.uploaderUid === S.me.uid || S.me.admin ? btn("✕", async () => { await act("/api/images/comment/delete", { id, commentId: c.id }, { quiet: true }); await loadComments(); }, "small ghost") : null))
      : [h("p.muted.small", "No comments yet.")]));
  };
  const loadComments = async () => { [comments, reacts] = await Promise.all([fb.comments(id), fb.reactions(id)]); tally(); paint(); };
  modal((close) => h("div",
    fullImage(id, im.caption),
    h("div.row.between", { style: { margin: "10px 0" } }, h("div", h("b", im.uploaderName), h("div.small.muted", when(im.createdAt, settings))),
      im.uploaderUid === S.me.uid || S.me.admin ? btn("Delete", async () => {
        if (await confirmBox("Delete this image?", "It's removed for everyone, with its comments.", { ok: "Delete", tone: "danger" })) { const r = await act("/api/images/delete", { id }, { success: "Image deleted" }); if (r) { close(); await refresh(["images"]); rerender(); } }
      }, "small danger") : null),
    im.caption ? h("p", im.caption) : null, reactRow, section("Comments"), commentList,
    h("form.row", { style: { marginTop: "10px" }, onsubmit: async (e) => { e.preventDefault(); if (!draft.value.trim()) return; const r = await act("/api/images/comment", { id, text: draft.value }); if (r) { draft.value = ""; await loadComments(); await refresh(["images"]); } } },
      draft, h("button.btn.primary", { type: "submit" }, "Post")),
    h("div.actions", btn("Close", close, "ghost"))), { wide: true, onClose: () => rerender({ soft: true }) });
  paint();
  loadComments();
}

// ================================================================ ALERTS

function alertsScreen() {
  const list = S.alerts || [];
  const ICON = { cursed: "🪄", shield_blocked: "🛡", image_removed: "🖼", admin: "🛠", game_request: "🎮", comment: "💬" };
  if (list.some((a) => !a.read)) setTimeout(() => act("/api/alerts/read", {}, { quiet: true }).then(() => refresh(["alerts", "me"]).then(() => rerender({ soft: true }))), 1200);
  return h("div", header("Alerts", null, list.length ? btn("Clear all", async () => { if (await confirmBox("Clear every alert?", "They're deleted from your inbox.", { ok: "Clear", tone: "danger" })) { await act("/api/alerts/clear", {}, { success: "Alerts cleared" }); await refresh(["alerts"]); rerender(); } }, "small ghost") : null),
    card(list.length ? h("div.list", list.map((a) => h("div.item", h("span", { style: { fontSize: "22px" } }, ICON[a.type] || "🔔"),
      h("div.grow", h("b", { class: a.read ? "" : "ember" }, a.title), a.body ? h("div.small", a.body) : null, h("div.small.low", `${a.fromName ? a.fromName + " · " : ""}${ago(a.createdAt, now())}`)),
      a.read ? null : pill("NEW", "ember")))) : empty("🔔", "No alerts", "Curses, shields, comments and admin changes to your account land here.")));
}

// ================================================================ GAME REQUESTS

let reqSearch = { q: "", results: [], offline: false, loading: false };
function requestsScreen() {
  const reqs = S.requests || [];
  const pending = reqs.filter((r) => r.status !== "approved"), approved = reqs.filter((r) => r.status === "approved");
  const row = (r) => h("div.item", r.coverUrl && !liteOn() ? h("img", { src: r.coverUrl, alt: "", loading: "lazy", referrerpolicy: "no-referrer", style: { width: "44px", height: "60px", objectFit: "cover", borderRadius: "6px" } }) : h("span", { style: { fontSize: "26px" } }, "🎮"),
    h("div.grow", h("b", r.name), h("div.small.muted", `Asked by ${r.requestedByName || "a survivor"} · ${ago(r.createdAt, now())}${r.decidedByName ? ` · approved by ${r.decidedByName}` : ""}`)),
    pill(r.status === "approved" ? "APPROVED" : "PENDING", r.status === "approved" ? "toxic" : "amber"));
  return h("div", header("Request a game", "Suggest a game for a new sector", btn("+ Request a game", requestDialog, "primary")),
    h("p.muted", "Ask for a game to become a sector. Admins approve the ones that make the cut."),
    section("Waiting", h("span.mono.small", String(pending.length))), card(pending.length ? h("div.list", pending.map(row)) : empty("🎮", "Nothing waiting", "Be the first to ask.")),
    section("Approved candidates", h("span.mono.small", String(approved.length))), card(approved.length ? h("div.list", approved.map(row)) : empty("✅", "None approved yet")));
}

function requestDialog() {
  reqSearch = { q: "", results: [], offline: false, loading: false };
  const q = input({ placeholder: "Search for a game", autocomplete: "off" });
  const manual = input({ placeholder: "Or type the name yourself", maxlength: 80 });
  const out = h("div.list");
  let timer;
  const paint = () => out.replaceChildren(...(reqSearch.loading ? [h("p.muted", "Searching...")] : reqSearch.offline ? [h("p.muted.small", "The game database isn't reachable. Type the name below instead.")]
    : reqSearch.results.map((g) => h("div.item.tap", { role: "button", tabindex: "0", onclick: () => submit(g.title, g.coverUrl || "") },
      g.coverUrl && !liteOn() ? h("img", { src: g.coverUrl, alt: "", referrerpolicy: "no-referrer", style: { width: "36px", height: "48px", objectFit: "cover", borderRadius: "4px" } }) : h("span", "🎮"),
      h("div.grow", h("b", g.title), g.releaseDate ? h("div.small.muted", g.releaseDate.slice(0, 4)) : null)))));
  let closeFn;
  const submit = async (name, cover) => { const r = await act("/api/requests", { name, coverUrl: cover }, { success: `Request sent: ${name}` }); if (r) { closeFn(); await refresh(["requests"]); rerender(); } };
  q.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const v = q.value.trim();
      if (v.length < 2) { reqSearch.results = []; paint(); return; }
      reqSearch.loading = true; paint();
      const r = await fetch(`/api/games/search?q=${encodeURIComponent(v)}`).then((x) => x.json()).catch(() => ({ results: [], offline: true }));
      reqSearch = { q: v, results: r.results || [], offline: !!r.offline, loading: false };
      paint();
    }, 450);
  });
  closeFn = modal((close) => h("div", h("h3", "Request a game"), field("Search", q), out,
    h("form", { onsubmit: (e) => { e.preventDefault(); if (manual.value.trim()) submit(manual.value.trim(), ""); } }, field("Game name", manual), h("div.actions", btn("Cancel", close, "ghost"), h("button.btn.primary", { type: "submit" }, "Send request")))));
}

// ================================================================ DEATH IMAGES (Xbox Death Detector evidence)

const evState = { items: null, cursor: null, end: false, filter: { game: "", status: "" }, loading: false };
async function loadEvidence(reset) {
  if (evState.loading) return;
  evState.loading = true;
  if (reset) { evState.items = []; evState.cursor = null; evState.end = false; }
  try {
    const filter = { gameId: evState.filter.game, status: evState.filter.status, statuses: evState.admin || evState.filter.status ? null : M.VISIBLE };
    const r = await fb.evidencePage(filter, evState.cursor, liteOn() ? 12 : 24);
    evState.items = [...(evState.items || []), ...r.items];
    evState.cursor = r.cursor; evState.end = r.endReached;
  } catch (e) { toast(e.message, { tone: "ember" }); }
  evState.loading = false;
}

export const statusTone = { pending: "amber", verified: "toxic", rejected: "ember", removed: "low" };
export const statusLabel = { pending: "PENDING", verified: "COUNTED", rejected: "NOT VERIFIED", removed: "REMOVED" };

async function deathsScreen(args, { admin = false, onOpen = null } = {}) {
  if (evState.items == null || evState.admin !== admin) { evState.admin = admin; await loadEvidence(true); }
  const filters = h("div.row.wrap", { style: { marginBottom: "var(--gap)" } },
    h("select.input", { style: { width: "auto" }, onchange: async (e) => { evState.filter.game = e.target.value; await loadEvidence(true); rerender(); } },
      h("option", { value: "" }, "All games"), C.DEATH_GAMES.map((g) => h("option", { value: g.id, selected: evState.filter.game === g.id }, g.sector))),
    seg([["", "All"], ["pending", "Pending"], ["verified", "Counted"], ["rejected", "Not verified"], ...(admin ? [["removed", "Removed"]] : [])], evState.filter.status,
      async (v) => { evState.filter.status = v; await loadEvidence(true); rerender(); }));
  const items = evState.items || [];
  const grid = items.length ? h("div.gallery", items.map((ev) => h("button.tile", { type: "button", onclick: () => (onOpen || openEvidence)(ev.id) },
    ev.thumbUrl && !liteOn() ? h("img", { src: ev.thumbUrl, alt: "", loading: "lazy" }) : h("div", { style: { display: "grid", placeItems: "center", height: "100%", fontSize: "28px" } }, "📸"),
    h("div.cap", h("div.ellipsis", C.deathGameName(ev.gameId)), h("div.row.between", h("span.small.low", ago(ev.detectedAt, now())), pill(statusLabel[ev.status], statusTone[ev.status]))))))
    : empty("📸", "No death images", "Deaths captured by the Xbox Death Detector appear here for admins to verify.");
  return h("div", admin ? null : header("Death images", "Screenshots caught by the Xbox Death Detector"),
    admin ? null : h("p.muted", "Screenshots of detected deaths. An admin counts each one, or marks it not verified. Coins never change."),
    filters, grid,
    !evState.end && items.length ? h("div", { style: { textAlign: "center", marginTop: "var(--gap)" } }, btn("Load more", async () => { await loadEvidence(false); rerender(); })) : null);
}

export async function openEvidence(id, { adminTools = null } = {}) {
  const ev = await fb.evidence(id).catch(() => null);
  if (!ev) return toast("That record doesn't exist any more.", { tone: "ember" });
  const r = { evidence: ev, audit: await fb.evidenceAudit(id) };
  const subject = ev.subjectUid ? userById(ev.subjectUid) : null;
  modal((close) => h("div",
    h("h3", C.deathGameName(ev.gameId)),
    ev.hasImage ? fullImage(`ev:${ev.id}`, "Death screenshot") : h("p.muted", "The screenshot is missing."),
    h("div.row.wrap", { style: { margin: "10px 0", gap: "6px" } }, pill(statusLabel[ev.status], statusTone[ev.status]), pill(ev.eventType.toUpperCase()), ev.counted ? pill(`Counted in ${ev.countedSector}`, "toxic") : null),
    h("div", [["Detected", when(ev.detectedAt, settings)], ["Submitted by", ev.submitterName], ["Player on screen", ev.playerLabel || "—"], ["Whose death", subject ? subject.handle : ev.subjectUid ? ev.subjectUid.slice(0, 8) : "Not assigned"],
      ["Confidence", `${Math.round(ev.confidence * 100)}%`], ["Reviewed by", ev.reviewerName || "—"], ...(ev.rejectionReason ? [["Reason", ev.rejectionReason]] : []), ["Record", ev.id]].map(([k, v]) => h("div.kv", h("span", k), h("span", v)))),
    adminTools ? adminTools(ev, close) : null,
    r.audit.length ? frag(section("History"), h("div.list", r.audit.map((a) => h("div.item", h("div.grow", h("b.small", a.action.toUpperCase()), " ", h("span.small.muted", `${a.actorName || ""} · ${when(a.at, settings)}`), a.note ? h("div.small", a.note) : null))))) : null,
    h("div.actions", btn("Close", close, "ghost"))), { wide: true });
}
const frag = (...k) => { const f = document.createDocumentFragment(); f.append(...k.filter(Boolean)); return f; };
/** A full-size picture, fetched from Firestore only now (lists carry the small thumbnail). */
function fullImage(id, alt) {
  const holder = h("div", h("div.skel", { style: { height: "240px" } }));
  const load = id.startsWith("ev:") ? fb.evidenceImage(id.slice(3)) : fb.imageData(id);
  load.then((url) => holder.replaceChildren(url ? h("img.viewer", { src: url, alt }) : h("p.muted", "That picture is no longer available."))).catch(() => holder.replaceChildren(h("p.muted", "Couldn't load the picture.")));
  return holder;
}
export { deathsScreen, loadEvidence, evState };

export const screens = {
  chat: { needs: ["chat"], render: chatScreen, after: () => { const v = document.querySelector(".chat"); if (v && v.lastElementChild) v.lastElementChild.scrollIntoView({ block: "end" }); } },
  images: { needs: ["images"], render: galleryScreen },
  alerts: { needs: ["alerts"], render: alertsScreen },
  requests: { needs: ["requests"], render: requestsScreen },
  deaths: { render: (args) => deathsScreen(args) },
};
