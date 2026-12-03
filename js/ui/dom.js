// Tiny DOM toolkit. All dynamic text goes through textContent, never innerHTML.

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v; // trusted, static strings only
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const P = {
  send: '<path d="M3.5 11.2 20.5 3.5l-6.7 17-2.6-7.1-7.7-2.2Z"/><path d="m11.2 13.4 9.3-9.9"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>',
  camera: '<path d="M4 8h3l1.6-2.2h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13.4" r="3.6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  sliders: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.2"/><circle cx="8" cy="17" r="2.2"/>',
  shield: '<path d="M12 3.2 19.5 6v5.6c0 4.4-3 7.6-7.5 9.2-4.5-1.6-7.5-4.8-7.5-9.2V6L12 3.2Z"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  back: '<path d="m14.5 5-7 7 7 7"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="currentColor"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  flip: '<path d="M4.5 10a8 8 0 0 1 13.6-3.5L20 8.5M19.5 14a8 8 0 0 1-13.6 3.5L4 15.5"/><path d="M20 4v4.5h-4.5M4 20v-4.5h4.5"/>',
  play: '<path d="M8 5.5v13l10.5-6.5L8 5.5Z" fill="currentColor"/>',
  pause: '<rect x="7" y="5.5" width="3.4" height="13" rx="1" fill="currentColor"/><rect x="13.6" y="5.5" width="3.4" height="13" rx="1" fill="currentColor"/>',
  buzz: '<rect x="8.5" y="3.5" width="7" height="17" rx="2"/><path d="M4.8 8.5v7M19.2 8.5v7M2 10.5v3M22 10.5v3"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  shuffle: '<path d="M3.5 7h3.2c3.8 0 4.6 10 8.6 10H20M3.5 17h3.2c1.6 0 2.6-1.6 3.4-3.2M20 7h-4.7c-1.5 0-2.5 1.3-3.2 2.6"/><path d="m18 4.5 2.5 2.5L18 9.5M18 14.5l2.5 2.5-2.5 2.5"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8.4 14.3c.9 1.4 2.2 2.1 3.6 2.1s2.7-.7 3.6-2.1"/><path d="M9 9.7h.01M15 9.7h.01" stroke-width="2.6"/>',
  bird: '<path d="M4 15c0-5 3.5-9 8.5-9 1.2 0 2.2.3 3 .8L20 6l-1.2 3.2c.8 1.2 1.2 2.6 1.2 4.1C20 17.7 16.7 20 12.5 20 7.8 20 4 18 4 15Z"/><circle cx="15.2" cy="9.8" r=".9" fill="currentColor"/>',
};

export function icon(name, size = 22) {
  return `<svg class="ico" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ""}</svg>`;
}

/** A 3D keycap button. kind: cream | coral | sun | mint | ink */
export function key({ label, ic, kind = "cream", round = false, small = false, title, onClick, cls = "", type = "button" }) {
  const b = h("button", {
    type,
    class: `key ${kind} ${round ? "round" : ""} ${small ? "small" : ""} ${cls}`.trim(),
    "aria-label": title || label || ic,
    title: title || null,
    onclick: onClick,
  });
  b.innerHTML = `${ic ? `<span class="key-ic">${icon(ic, small ? 18 : 22)}</span>` : ""}${label ? `<span class="key-label"></span>` : ""}`;
  if (label) b.querySelector(".key-label").textContent = label;
  return b;
}

export function toast(text, { ms = 3400, kind = "info" } = {}) {
  let host = document.getElementById("toasts");
  if (!host) { host = h("div", { id: "toasts", role: "status", "aria-live": "polite" }); document.body.append(host); }
  const t = h("div", { class: `toast ${kind}` }, text);
  host.append(t);
  setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 300); }, ms);
}

/** Modal dialog with retro window chrome. Returns { el, close }. */
export function openDialog({ title, body, actions = [], cls = "", onClose }) {
  const dlg = h("dialog", { class: `win ${cls}` });
  const closeBtn = key({ ic: "x", kind: "cream", round: true, small: true, title: "Close", onClick: () => dlg.close() });
  dlg.append(...[
    h("div", { class: "win-bar" }, h("span", { class: "win-title" }, title), closeBtn),
    h("div", { class: "win-body" }, body),
    actions.length ? h("div", { class: "win-actions" }, actions.map((a) => key({ label: a.label, kind: a.kind || "cream", onClick: async (e) => { if ((await a.onClick?.(e, dlg)) !== false && a.close !== false) dlg.close(); } }))) : null,
  ].filter(Boolean));
  dlg.addEventListener("close", () => { dlg.remove(); onClose?.(); });
  document.body.append(dlg);
  dlg.showModal();
  return { el: dlg, close: () => dlg.close() };
}

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function fmtClock(ms) {
  const d = new Date(ms);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function fmtAgo(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const hr = Math.round(m / 60);
  if (hr < 24) return `${hr} hr ago`;
  return `${Math.round(hr / 24)} d ago`;
}
