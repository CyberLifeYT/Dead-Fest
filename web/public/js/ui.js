// DOM building blocks. Everything a survivor typed goes in as text nodes (never innerHTML).

export function h(tag, props, ...children) {
  const [head, ...classes] = tag.split(".");
  const [name, id] = head.split("#");
  const el = document.createElement(name || "div");
  if (id) el.id = id;
  if (classes.length) el.className = classes.join(" ");
  if (props && (typeof props !== "object" || props instanceof Node || Array.isArray(props))) { children.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = [el.className, v].filter(Boolean).join(" ");
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k === "vars") for (const [n, x] of Object.entries(v)) el.style.setProperty(n, x);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false || c === true) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export const frag = (...children) => { const f = document.createDocumentFragment(); append(f, children); return f; };

export const SKULL = () => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 32 32");
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = '<path d="M16 2.8C9.2 2.8 4.2 8 4.2 14.4c0 4.3 2.1 7.5 5.2 9.6v3.2c0 .9.7 1.6 1.6 1.6h2.4v-3.4h1.7v3.4h1.8v-3.4h1.8v3.4h1.7v-3.4h1.8v3.4H24c.9 0 1.6-.7 1.6-1.6V24c3.1-2.1 5.2-5.3 5.2-9.6 0-6.4-5-11.6-11.8-11.6h-3Z" fill="currentColor"/><circle cx="11.3" cy="14.3" r="2.7" fill="#0a0a0f"/><circle cx="20.7" cy="14.3" r="2.7" fill="#0a0a0f"/><path d="m16 18.2-2.1 3.4h4.2L16 18.2Z" fill="#0a0a0f"/><path d="M10.4 24.3h11.2" stroke="#0a0a0f" stroke-width="1.4" stroke-linecap="round"/>';
  return s;
};

// ---------------------------------------------------------------- formatting
const nf = new Intl.NumberFormat("en-GB");
export const fmt = (n) => nf.format(Math.round(Number(n) || 0));
export const coins = (n) => `${fmt(n)}`;
export function ago(ms, now = Date.now()) {
  if (!ms) return "never";
  const m = Math.max(0, Math.floor((now - ms) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.floor(m / 60)}h ago`;
  return `${Math.floor(m / 1440)}d ago`;
}
export function when(ms, settings = {}) {
  if (!ms) return "";
  const d = new Date(ms);
  const today = new Date();
  const opts = { hour: "2-digit", minute: "2-digit", hour12: !settings.clock24 };
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString([], opts);
  return d.toLocaleDateString([], { day: "numeric", month: "short", ...(d.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}) }) + " " + d.toLocaleTimeString([], opts);
}
export const date = (ms) => (ms ? new Date(ms).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }) : "—");
export function countdownText(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), hh = Math.floor((s % 86400) / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  const p = (n) => String(n).padStart(2, "0");
  return d > 0 ? `${d}d ${p(hh)}h ${p(mm)}m` : `${p(hh)}:${p(mm)}:${p(ss)}`;
}

// ---------------------------------------------------------------- pieces
export const pill = (text, tone = "") => h(`span.pill${tone ? "." + tone : ""}`, text);
export const stat = (value, label, tone = "") => h("div.stat", h(`div.v${tone ? "." + tone : ""}`, value), h("div.l", label));
export const card = (props, ...kids) => h("div.card", props, ...kids);
export const section = (title, ...extra) => h("h2.sec", title, ...extra);
export const kv = (k, v, tone = "") => h("div.kv", h("span", k), h(`span${tone ? "." + tone : ""}`, v));
export const empty = (icon, title, text) => h("div.empty", h("div.ico", icon), h("div", h("b", title)), text ? h("div.small", text) : null);
export const bar = (fraction, tone = "") => h(`div.bar${tone ? "." + tone : ""}`, h("i", { style: { width: `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%` } }));
export const btn = (label, onClick, cls = "") => h(`button.btn${cls ? "." + cls.split(" ").join(".") : ""}`, { type: "button", onclick: onClick }, label);

export function header(title, sub, ...right) {
  return h("div.head", h("div", h("h1", title), sub ? h("p.head-sub", sub) : null), right.length ? h("div.row.wrap", ...right) : null);
}

export function avatar(u, size = "", online = false) {
  const pd = (u && u.pd) || {};
  return h(`div.av${size ? "." + size : ""}`, { vars: { "--c": pd.color || "#536DFE" }, dataset: pd.avatarFrame && pd.avatarFrame !== "none" ? { frame: pd.avatarFrame } : {}, "aria-hidden": "true" },
    pd.avatar || "💀", online ? h("span.on-dot") : null);
}

export function toggle(checked, onChange) {
  return h("input.toggle", { type: "checkbox", checked, onchange: (e) => onChange(e.target.checked) });
}
export function switchRow(title, desc, checked, onChange) {
  const t = toggle(checked, onChange);
  return h("label.switch", h("div", h("div.t", title), desc ? h("div.d", desc) : null), t);
}
export function seg(options, value, onPick) {
  return h("div.seg", { role: "radiogroup" }, options.map(([v, label]) =>
    h(`button${v === value ? ".on" : ""}`, { type: "button", role: "radio", "aria-checked": String(v === value), onclick: () => onPick(v) }, label)));
}
export function field(label, input, hint) { return h("label.field", h("span", label), input, hint ? h("div.hint", hint) : null); }
export const input = (props) => h("input.input", props);

// ---------------------------------------------------------------- toast + modal
export function toast(text, { title = "", tone = "plasma", ms = 3800 } = {}) {
  const box = document.getElementById("toasts");
  const t = h("div.toast", { vars: { "--c": `var(--${tone})` }, role: "status" }, title ? h("b", title) : null, text);
  box.append(t);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => t.remove(), ms);
}

export function modal(build, { wide = false, onClose } = {}) {
  const prev = document.activeElement;
  const close = () => { scrim.remove(); document.removeEventListener("keydown", esc); onClose && onClose(); prev && prev.focus && prev.focus(); };
  // Escape closes; Tab and Shift+Tab stay inside the dialog while it's open.
  const esc = (e) => {
    if (e.key === "Escape") { close(); return; }
    if (e.key !== "Tab") return;
    const items = [...body.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || !body.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !body.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  };
  const body = h(`div.modal${wide ? ".wide" : ""}`, { role: "dialog", "aria-modal": "true" });
  const scrim = h("div.scrim", { onclick: (e) => { if (e.target === scrim) close(); } }, body);
  body.append(build(close));
  const title = body.querySelector("h2, h3");
  if (title) { title.id = title.id || `dlg-${Math.random().toString(36).slice(2, 8)}`; body.setAttribute("aria-labelledby", title.id); }
  document.body.append(scrim);
  document.addEventListener("keydown", esc);
  const f = body.querySelector("input, textarea, select, button.primary, button");
  f && f.focus();
  return close;
}

export function confirmBox(title, text, { ok = "Confirm", tone = "primary" } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    modal((close) => h("div", h("h3", title), h("p.muted", text),
      h("div.actions", btn("Cancel", () => { finish(false); close(); }, "ghost"), btn(ok, () => { finish(true); close(); }, tone))), { onClose: () => finish(false) });
  });
}

export function promptBox(title, { label = "", value = "", type = "text", ok = "Save", hint = "" } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const inp = input({ type, value });
    modal((close) => h("form", { onsubmit: (e) => { e.preventDefault(); finish(inp.value); close(); } },
      h("h3", title), field(label, inp, hint), h("div.actions", btn("Cancel", () => { finish(null); close(); }, "ghost"), h("button.btn.primary", { type: "submit" }, ok))), { onClose: () => finish(null) });
  });
}

/** Opens a full-size image (fetched only now, so lists stay light). */
export function viewImage(src, caption = "", extra = null) {
  const img = h("img.viewer", { alt: caption || "Image" });
  const holder = h("div", typeof src === "function" ? h("div.skel", { style: { height: "240px" } }) : img);
  if (typeof src === "function") {
    Promise.resolve(src()).then((url) => { if (url) { img.src = url; holder.replaceChildren(img); } else holder.replaceChildren(h("p.muted", "That picture is no longer available.")); })
      .catch(() => holder.replaceChildren(h("p.muted", "Couldn't load the picture.")));
  } else img.src = src;
  modal((close) => h("div", holder, caption ? h("p", caption) : null, extra, h("div.actions", btn("Close", close, "ghost"))), { wide: true });
}

// ---------------------------------------------------------------- simple charts (no library)
export function barChart(values, { tone = "", labels = [] } = {}) {
  const max = Math.max(1, ...values);
  return h("div", h("div.bars", values.map((v, i) => h(`div${tone ? "." + tone : ""}`, { style: { height: `${Math.max(2, (v / max) * 100)}%` }, title: `${labels[i] || ""}: ${v}` }))),
    labels.length ? h("div.chart-x", h("span", labels[0]), h("span", labels[labels.length - 1])) : null);
}

export function lineChart(points) {
  const w = 600, hgt = 120;
  const vals = points.map((p) => p[1]);
  const max = Math.max(1, ...vals), min = Math.min(0, ...vals);
  const xy = vals.map((v, i) => [vals.length === 1 ? w / 2 : (i / (vals.length - 1)) * w, hgt - 6 - ((v - min) / (max - min || 1)) * (hgt - 12)]);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${w} ${hgt}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("class", "spark");
  const d = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  svg.innerHTML = `<path d="${d} L${w},${hgt} L0,${hgt} Z" fill="color-mix(in srgb, var(--amber) 14%, transparent)"/><path d="${d}" fill="none" stroke="var(--amber)" stroke-width="2.5" vector-effect="non-scaling-stroke"/>`;
  return svg;
}

/** Compresses a photo in the browser (like the app's ImageCompressor): full <= ~1.4 MB, thumb <= ~36 KB. */
export async function compressImage(file) {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error("That file isn't a picture this browser can read.");
  const draw = (maxSide, quality) => {
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * scale));
    c.height = Math.max(1, Math.round(bmp.height * scale));
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return { url: c.toDataURL("image/jpeg", quality), width: c.width, height: c.height };
  };
  const b64 = (u) => u.slice(u.indexOf(",") + 1);
  let full = draw(1600, 0.82);
  for (const [side, q] of [[1600, 0.7], [1280, 0.7], [1024, 0.65], [800, 0.6]]) { if (b64(full.url).length * 0.75 <= 1_400_000) break; full = draw(side, q); }
  let thumb = draw(360, 0.7);
  for (const [side, q] of [[300, 0.6], [240, 0.55], [180, 0.5]]) { if (b64(thumb.url).length * 0.75 <= 36_000) break; thumb = draw(side, q); }
  return { full: b64(full.url), thumb: b64(thumb.url), width: full.width, height: full.height, preview: thumb.url };
}
