// Emoji picker for the message box. Emoji are ordinary text: they travel inside the sealed
// message like any other character. The set sticks to Unicode 12 or older, one code point each
// (plus a variation selector), so every emoji draws on a phone a few years old instead of an empty box.
import { h } from "./dom.js";

const words = (s) => s.split(/\s+/).filter(Boolean);

export const CATS = [
  { id: "faces", tab: "😀", name: "Faces", items: words("😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 😉 😍 🥰 😘 😋 😜 🤪 😎 🤓 🤩 🥳 😏 😒 😔 😢 😭 😤 😡 🤯 😱 😴 🤔 🙄 😬 🤗 🤫 😶 🥺 😐 🤤 😷 🤒 🥵 🥶 😈 💀 🤡") },
  { id: "hands", tab: "👍", name: "Hands", items: words("👍 👎 👏 🙌 🙏 🤝 👌 ✌️ 🤞 🤟 🤘 👋 🤙 💪 👀 🤲 👊 ✊ ☝️ 👉 👈 👆 👇 🤷 🙋 💃 🕺 🙈 🙉 🙊 🧠 👑") },
  { id: "hearts", tab: "❤️", name: "Hearts", items: words("❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 ❣️ 💕 💖 💗 💯 💥 💫 ⭐ ✨ 🔥 ⚡ 🎉 🎊 ✅ ❌ ❓ ❗ 💬 💤 🆗 🆒 🔔 🚫") },
  { id: "nature", tab: "🐦", name: "Birds and animals", items: words("🐦 🦜 🦉 🦅 🕊️ 🐥 🐣 🦆 🐶 🐱 🐭 🦊 🐻 🐼 🐯 🦁 🐸 🐵 🐢 🦋 🐝 🐞 🐘 🐄 🌸 🌻 🌹 🌳 🌧️ ☔ 🌈 🌙") },
  { id: "food", tab: "🍕", name: "Food", items: words("🍕 🍔 🍟 🌮 🌯 🍜 🍛 🍚 🍿 🍩 🍪 🎂 🍫 🍦 ☕ 🍵 🥤 🍎 🍌 🥭 🍉 🍇 🍓 🥑 🌶️ 🥛 🍺 🍷 🥗 🍞 🧀 🍳") },
  { id: "things", tab: "🎮", name: "Things", items: words("📱 💻 📷 🎧 🎮 📚 ✏️ 💼 💡 🔑 🔒 🚗 🚲 ✈️ 🏏 ⚽ 🏆 🎁 🎈 🎵 🎶 ⏰ ☀️ 🌍 🏠 💰 📞 📍 🔋 🧳 🕯️ 🪔") },
];

export const RECENT_MAX = 16;

/** True for a message that is only one to three emoji, which the thread draws large. */
export const isEmojiOnly = (text) => /^(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*\s*){1,3}$/u.test(String(text).trim());

/**
 * The picker panel. getRecent/setRecent keep the "recent" row on this device.
 * Returns { el, open(bool), get isOpen }.
 */
export function createEmojiPicker({ onPick, getRecent, setRecent }) {
  let cat = "faces";
  const grid = h("div", { class: "emoji-grid", role: "group", "aria-label": "Emoji" });
  const tabs = h("div", { class: "emoji-tabs", role: "toolbar", "aria-label": "Emoji categories" });
  const el = h("div", { class: "emoji", hidden: true }, grid, tabs);
  // Keep the caret in the message box while tapping around the panel.
  el.addEventListener("mousedown", (e) => e.preventDefault());

  const cats = () => { const r = getRecent(); return r.length ? [{ id: "recent", tab: "🕘", name: "Recent", items: r }, ...CATS] : CATS; };

  function paintTabs() {
    const list = cats();
    if (!list.some((c) => c.id === cat)) cat = list[0].id;
    tabs.replaceChildren(...list.map((c) => h("button", { type: "button", class: "emoji-tab", "aria-label": c.name, "aria-pressed": String(c.id === cat), onclick: () => { cat = c.id; paintTabs(); paintGrid(); grid.scrollTop = 0; } }, c.tab)));
  }
  function paintGrid() {
    const c = cats().find((x) => x.id === cat) || CATS[0];
    grid.replaceChildren(...c.items.map((e) => h("button", { type: "button", class: "emoji-btn", onclick: () => pick(e) }, e)));
  }
  function pick(e) {
    const had = getRecent().length;
    setRecent([e, ...getRecent().filter((x) => x !== e)].slice(0, RECENT_MAX));
    if (!had) paintTabs();   // the Recent tab appears after the first pick
    onPick(e);
  }

  return {
    el,
    open(on) { if (on) { paintTabs(); paintGrid(); } el.hidden = !on; },
    get isOpen() { return !el.hidden; },
  };
}
