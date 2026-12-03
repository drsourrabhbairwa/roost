// The Roost messenger: conversation list + thread. Retro handheld look.
// Decrypted content lives only in memory and is dropped when it vanishes or you leave the chat.
import { CONFIG } from "../../config.js";
import { h, key, icon, toast, openDialog, fmtClock, fmtAgo } from "./dom.js";
import { birdSprite, birdWords, makeHandle, normalizeHandle, isHandle } from "../birds.js";
import { conversationKey, seal, open as openBox, pack, unpack, fingerprint, toHexGroups, unwrapPrivateKey } from "../crypto.js";
import { pins } from "../keystore.js";
import { Recorder, playVoice, stopVoice } from "../voice.js";
import { openCamera } from "./camera.js";
import { createEmojiPicker, isEmojiOnly } from "./emoji.js";
import { newsFor, TOPICS, defaultTopic } from "../news.js";
import { BUZZ, BUZZ_IDS, isBuzz, buzzMs, vibrate, stopVibrate, canVibrate } from "../buzz.js";

const OK_AUDIO = new Set(["audio/webm", "audio/mp4", "audio/ogg"]);
const VANISH_CHOICES = [[60_000, "1 minute"], [300_000, "5 minutes"], [900_000, "15 minutes"], [3_600_000, "1 hour"], [0, "Never"]];
const PEEK_MS = 30_000;
const vanishLabel = (ms) => (VANISH_CHOICES.find(([v]) => v === ms) || [0, `${Math.round(ms / 60000)} min`])[1].replace("minutes", "min").replace("minute", "min");
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const avatar = (name, size = 40) => h("span", { class: "avatar", html: birdSprite(name, size) });

export function mountChat(root, ctx) {
  const { backend, session, profile, identity, swReg } = ctx;
  const me = session.userId;

  // ---------- settings (per user, this device only) ----------
  const setKey = `bd.set.${me}`;
  const seenKey = `bd.seen.${me}`;
  const read = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || "{}") }; } catch { return d; } };
  const set = read(setKey, { vanishMs: CONFIG.defaultVanishSeconds * 1000, peekPass: true, autoCover: false, alerts: false, buzz: true, topics: {} });
  const seen = read(seenKey, {});
  const saveSet = () => localStorage.setItem(setKey, JSON.stringify(set));
  const saveSeen = () => localStorage.setItem(seenKey, JSON.stringify(seen));

  // ---------- state ----------
  const S = {
    peers: new Map(), keys: new Map(), convs: new Map(), heads: new Map(),
    blocked: new Set(), contacts: new Set(), processed: new Set(),
    open: null, msgs: [], peekUntil: 0, accepted: new Set(), hidden: false,
    lastPoll: null, lastBuzz: {}, buzzUntil: 0, username: profile.username,
  };

  // ---------- skeleton ----------
  const handleOut = h("span", { class: "me-handle" }, S.username);
  const finderIn = h("input", { class: "field", type: "text", placeholder: "Find a handle", "aria-label": "Find a handle", autocapitalize: "off", autocomplete: "off", spellcheck: "false", enterkeyhint: "go" });
  const listEl = h("ul", { class: "convos", role: "list" });
  const listLcd = h("div", { class: "lcd" },
    h("form", { class: "finder", onsubmit: (e) => { e.preventDefault(); findAndOpen(); } }, finderIn, key({ ic: "plus", kind: "mint", round: true, small: true, title: "Start chat", type: "submit" })),
    listEl);

  const listPane = h("aside", { class: "pane list", "aria-label": "Chats" },
    h("header", { class: "bar" },
      h("div", { class: "me" }, avatar(S.username, 34), h("div", { class: "me-text" }, h("span", { class: "me-label" }, "You are"), handleOut)),
      h("div", { class: "bar-keys" },
        key({ ic: "shield", kind: "cream", round: true, small: true, title: "Cover screen (Esc twice)", onClick: () => ctx.onCover() }),
        key({ ic: "sliders", kind: "cream", round: true, small: true, title: "Settings", onClick: openSettings }))),
    listLcd);

  const peerName = h("span", { class: "peer-name" });
  const peerAvatar = h("span", { class: "peer-av" });
  const banner = h("div", { class: "banner", hidden: true });
  const chip = h("button", { type: "button", class: "vanish-chip", onclick: onChip });
  const stream = h("div", { class: "stream", role: "log", "aria-live": "polite", "aria-label": "Messages" });
  const emptyNote = h("p", { class: "empty-note" });
  const screen = h("div", { class: "lcd screen" }, chip, stream, emptyNote);

  const input = h("textarea", { class: "field msg-in", rows: "1", placeholder: "Type a message", maxlength: "4000", enterkeyhint: "send", "aria-label": "Message" });
  const buzzK = key({ ic: "buzz", kind: "sun", round: true, small: true, cls: "buzz-key", title: "Send a buzz", onClick: openBuzz });
  const camK = key({ ic: "camera", kind: "cream", round: true, title: "Take a photo", onClick: takePhoto });
  const emojiK = key({ ic: "smile", kind: "cream", round: true, small: true, cls: "emoji-key", title: "Emoji", onClick: () => setEmoji(!emoji.isOpen) });
  emojiK.setAttribute("aria-expanded", "false");
  const emoji = createEmojiPicker({ onPick: insertEmoji, getRecent: () => set.recentEmoji || [], setRecent: (r) => { set.recentEmoji = r; saveSet(); } });
  const act = key({ ic: "mic", kind: "sun", round: true, cls: "act", title: "Record voice note", onClick: onAct });
  const recBars = h("div", { class: "rec-bars", "aria-hidden": "true" }, Array.from({ length: 22 }, () => h("i")));
  const recTime = h("span", { class: "rec-time" }, "0:00");
  const recCancel = key({ ic: "x", kind: "cream", round: true, title: "Cancel recording", onClick: () => stopRec(false) });
  const recBar = h("div", { class: "rec" }, recCancel, h("span", { class: "rec-dot" }), recTime, recBars);
  const deck = h("footer", { class: "deck" }, h("div", { class: "typing" }, camK, emojiK, input), recBar, act);
  deck.dataset.mode = "text";

  const threadPane = h("main", { class: "pane thread", "aria-label": "Conversation" },
    h("header", { class: "bar" },
      key({ ic: "back", kind: "cream", round: true, small: true, cls: "back", title: "Back to chats", onClick: backToList }),
      h("div", { class: "peer" }, peerAvatar, h("div", { class: "peer-text" }, peerName, h("span", { class: "sealed", html: `${icon("lock", 12)}<span>sealed</span>` }))),
      h("div", { class: "bar-keys" }, buzzK, key({ ic: "sliders", kind: "cream", round: true, small: true, title: "Chat options", onClick: openOptions }))),
    banner, screen, emoji.el, deck);

  const idle = h("div", { class: "idle" }, h("div", { class: "idle-art", html: birdSprite("roost-idle", 96) }), h("p", { class: "idle-t" }, "Pick a chat, or find a handle."), h("p", { class: "idle-s" }, "Messages are sealed on your device and fade from the screen after a few minutes."));

  const device = h("div", { class: "device poweron" }, listPane, threadPane, idle);
  const roostEl = h("div", { class: "roost" }, device);
  roostEl.dataset.view = "list";
  root.replaceChildren(roostEl);
  document.body.dataset.view = "chat";
  setTimeout(() => device.classList.remove("poweron"), 900);

  // ---------- peers & keys ----------
  async function addPeer(p) {
    const fpBytes = await fingerprint(identity.publicJwk, p.publicJwk);
    const fpHex = toHexGroups(fpBytes);
    const pinned = pins.get(me, p.id);
    if (!pinned) pins.set(me, p.id, fpHex);
    S.peers.set(p.id, { ...p, fpBytes, fpHex, changed: !!pinned && pinned !== fpHex });
    S.keys.delete(p.id);
  }

  async function refreshPeer(id) {
    const [p] = await backend.profiles.byIds([id]);
    if (!p) return;
    const old = S.peers.get(id);
    if (!old || old.publicJwk.x !== p.publicJwk.x || old.publicJwk.y !== p.publicJwk.y || old.username !== p.username) await addPeer(p);
  }

  async function keyFor(id) {
    if (!S.keys.has(id)) S.keys.set(id, await conversationKey(identity.privateKey, S.peers.get(id).publicJwk, me, id));
    return S.keys.get(id);
  }

  async function refreshMeta() {
    const [heads, convs, contacts, blocks] = await Promise.all([backend.messages.heads(), backend.conversations.list(), backend.contacts.list(), backend.blocks.list()]);
    S.heads = new Map(heads.map((x) => [x.peer, x]));
    if (!S.lastPoll) S.lastPoll = heads.length ? new Date(Math.max(...heads.map((x) => Date.parse(x.lastAt)))).toISOString() : new Date(Date.now() - 60_000).toISOString();
    S.convs = new Map(convs.map((c) => [c.peer, c]));
    S.contacts = new Set(contacts);
    S.blocked = new Set(blocks);
    const need = [...new Set([...S.heads.keys(), ...S.convs.keys(), ...S.contacts])].filter((id) => !S.peers.has(id));
    if (need.length) for (const p of await backend.profiles.byIds(need)) await addPeer(p);
    renderList();
  }

  // ---------- list ----------
  function renderList() {
    const ids = [...new Set([...S.heads.keys(), ...S.convs.keys(), ...S.contacts])].filter((id) => S.peers.has(id) && !S.blocked.has(id));
    const lastAt = (id) => Date.parse(S.heads.get(id)?.lastAt || S.convs.get(id)?.lastActivity || 0);
    ids.sort((a, b) => lastAt(b) - lastAt(a));
    listEl.replaceChildren();
    if (!ids.length) {
      listEl.append(h("li", { class: "list-empty" }, h("p", { class: "idle-t" }, "No chats yet."), h("p", { class: "idle-s" }, "Share your ID with the person you want to reach, or type theirs above.")),
        h("li", { class: "me-card" }, h("span", {}, "Your ID"), h("b", {}, S.username), key({ label: "Copy", kind: "cream", small: true, onClick: copyHandle }), key({ label: "Invite", kind: "sun", small: true, onClick: inviteFriend })));
      return;
    }
    for (const id of ids) {
      const p = S.peers.get(id), head = S.heads.get(id), conv = S.convs.get(id);
      const unread = !!head && head.lastSender !== me && head.lastId > (seen[id] || 0);
      const request = conv && !conv.opened && conv.firstSender !== me;
      let sub = "No messages yet";
      if (request) sub = "Wants to chat";
      else if (conv && !conv.opened) sub = "Waiting for a reply";
      else if (unread) sub = "New message";
      else if (head) sub = `Sealed · ${fmtAgo(Date.parse(head.lastAt))}`;
      listEl.append(h("li", {}, h("button", { type: "button", class: `convo ${unread || request ? "unread" : ""} ${S.open === id ? "on" : ""}`, onclick: () => openThread(id) },
        avatar(p.username, 40), h("span", { class: "convo-text" }, h("span", { class: "convo-name" }, p.username), h("span", { class: "convo-sub" }, sub)), unread || request ? h("span", { class: "dot", "aria-label": "unread" }) : null)));
    }
  }

  async function inviteFriend() {
    const text = `Open ${location.origin}${location.pathname} and look me up. My ID: ${S.username}`;
    try { if (navigator.share) { await navigator.share({ text }); return; } } catch (e) { if (e?.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(text); toast("Invite copied. Send it to your friend."); } catch { toast(text); }
  }

  // Donation links come from config.js. Only well-formed ones are shown.
  function supportItems() {
    const d = CONFIG.donate || {}, out = [];
    if (/^[\w.-]{2,}@[a-z][\w.-]{1,}$/i.test(d.upi || "")) out.push({ label: "UPI", text: d.upi, href: `upi://pay?pa=${encodeURIComponent(d.upi)}&pn=Roost&cu=INR`, copy: d.upi });
    for (const [label, url] of [["Ko-fi", d.kofi], ["Buy Me a Coffee", d.buyMeACoffee], ["GitHub Sponsors", d.sponsors]]) {
      if (typeof url === "string" && /^https:\/\/[^\s]+$/.test(url)) out.push({ label, text: url.replace(/^https:\/\//, ""), href: url });
    }
    return out;
  }

  function openSupport() {
    const items = supportItems();
    openDialog({
      title: "Support Roost",
      body: h("div", { class: "opts support" },
        h("p", { class: "opt-note" }, CONFIG.donate?.note || "Roost is free and has no ads."),
        ...items.map((it) => h("div", { class: "opt-row" },
          h("span", {}, h("b", {}, it.label), h("br"), h("small", { class: "dim" }, it.text)),
          h("span", { class: "opt-keys" },
            it.copy ? key({ label: "Copy", kind: "cream", small: true, onClick: async () => { try { await navigator.clipboard.writeText(it.copy); toast("UPI ID copied."); } catch { toast(it.copy); } } }) : null,
            h("a", { class: "key sun small", href: it.href, target: "_blank", rel: "noopener noreferrer" }, h("span", { class: "key-label" }, it.copy ? "Pay" : "Open"))))),
        h("p", { class: "opt-note" }, "Thank you. Nothing is required, and nothing changes if you don't.")),
    });
  }

  async function copyHandle() {
    try { await navigator.clipboard.writeText(S.username); toast("ID copied."); } catch { toast(S.username); }
  }

  async function findAndOpen() {
    const handle = normalizeHandle(finderIn.value);
    if (!handle) return;
    if (!isHandle(handle)) return toast("IDs look like saffron-hoopoe-472.", { kind: "error" });
    if (handle === S.username) return toast("That's your own ID.", { kind: "error" });
    try {
      const found = await backend.profiles.find(handle);
      if (!found) return toast("No one has that ID.", { kind: "error" });
      await backend.contacts.add(found.id);
      S.contacts.add(found.id);
      await addPeer(found);
      finderIn.value = "";
      await refreshMeta();
      openThread(found.id);
    } catch { toast("Couldn't look that up. Try again.", { kind: "error" }); }
  }

  // ---------- thread ----------
  async function openThread(id) {
    if (S.open && S.open !== id) leaveThread();
    S.open = id;
    roostEl.dataset.view = "thread";
    roostEl.classList.add("has-thread");
    try { await refreshPeer(id); } catch { /* use cached */ }
    const p = S.peers.get(id);
    peerName.textContent = p.username;
    peerAvatar.replaceChildren(avatar(p.username, 38));
    stream.replaceChildren(); S.msgs = [];
    updateChip(); updateBanner(); renderEmpty();
    try {
      const rows = await backend.messages.thread(id, set.vanishMs ? { sinceMs: set.vanishMs } : { limit: 100 });
      for (const r of rows) { S.processed.add(r.id); const m = await decode(r); if (m) addMsg(m, { animate: false }); }
    } catch { toast("Couldn't load this chat.", { kind: "error" }); }
    markSeen(); renderList();
    if (matchMedia("(pointer:fine)").matches) input.focus();
  }

  function leaveThread() {
    stopVoice(); setEmoji(false);
    for (const m of S.msgs) freeMsg(m);
    S.msgs = []; S.peekUntil = 0;
    stream.replaceChildren();
    S.open = null;
    roostEl.classList.remove("has-thread");
  }

  function backToList() { leaveThread(); roostEl.dataset.view = "list"; renderList(); }

  function markSeen() {
    const head = S.heads.get(S.open);
    const top = Math.max(head?.lastId || 0, ...S.msgs.map((m) => m.id || 0));
    if (top > (seen[S.open] || 0)) { seen[S.open] = top; saveSeen(); }
  }

  // ---------- decoding ----------
  async function decode(row) {
    const peerId = row.sender === me ? row.recipient : row.sender;
    const base = { id: row.id, mine: row.sender === me, at: Date.parse(row.createdAt), peerId };
    if (!S.peers.get(peerId)) return null;
    try {
      const k = await keyFor(peerId);
      const { meta, body } = unpack(await openBox(k, { iv: row.iv, ct: row.ct }, row.sender, row.recipient));
      if (meta.t === "text" && typeof meta.b === "string") return { ...base, kind: "text", text: meta.b.slice(0, 4000) };
      if (meta.t === "voice" && OK_AUDIO.has(meta.mime)) return { ...base, kind: "voice", dur: Math.min(+meta.dur || 1, 120), url: URL.createObjectURL(new Blob([body], { type: meta.mime })) };
      if (meta.t === "buzz" && isBuzz(meta.p)) return { ...base, kind: "buzz", p: meta.p };
      if (meta.t === "photo" && meta.mime === "image/jpeg") return { ...base, kind: "photo", w: +meta.w || 0, h: +meta.h || 0, url: URL.createObjectURL(new Blob([body], { type: "image/jpeg" })) };
    } catch { /* fall through */ }
    return { ...base, kind: "bad" };
  }

  // ---------- rendering messages ----------
  function addMsg(m, { animate = true } = {}) {
    if (set.vanishMs && !m.expiresAt) m.expiresAt = m.at + set.vanishMs;
    if (m.expiresAt && m.expiresAt <= Date.now()) { freeMsg(m); return; }
    m.el = buildEl(m, animate);
    S.msgs.push(m);
    S.msgs.sort((a, b) => a.at - b.at || a.id - b.id);
    const next = S.msgs[S.msgs.indexOf(m) + 1];
    next?.el ? stream.insertBefore(m.el, next.el) : stream.append(m.el);
    emptyNote.hidden = true;
    if (animate) stream.scrollTo({ top: stream.scrollHeight, behavior: "smooth" }); else stream.scrollTop = stream.scrollHeight;
  }

  function buildEl(m, animate) {
    const bubble = h("div", { class: "bubble" });
    if (m.kind === "text") bubble.append(h("p", { class: isEmojiOnly(m.text) ? "txt big" : "txt" }, m.text));
    else if (m.kind === "bad") bubble.append(h("p", { class: "txt dim" }, "Couldn't open this message."));
    else if (m.kind === "voice") bubble.append(voiceUI(m));
    else if (m.kind === "photo") bubble.append(photoUI(m));
    else if (m.kind === "buzz") bubble.append(h("div", { class: "buzz-msg" }, h("span", { class: "buzz-ic", html: icon("buzz", 20) }), h("span", {}, `${m.mine ? "You buzzed" : "Buzz"} · ${BUZZ[m.p].label}`)));
    const time = m.peek || Date.now() - m.at > 12 * 3600_000 ? new Date(m.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : fmtClock(m.at);
    const el = h("div", { class: `msg ${m.mine ? "mine" : "theirs"} k-${m.kind} ${m.peek ? "peeked" : ""} ${animate ? "pop" : ""}`.trim() }, bubble, h("span", { class: "time" }, time));
    if (m.expiresAt) {
      const fuse = h("i", { class: "fuse" });
      fuse.style.animationDuration = `${Math.max(1, m.expiresAt - Date.now())}ms`;
      el.append(fuse);
    }
    return el;
  }

  function voiceUI(m) {
    const play = key({ ic: "play", kind: m.mine ? "cream" : "sun", round: true, small: true, title: "Play voice note", onClick: toggle });
    const wave = h("span", { class: "wave", "aria-hidden": "true" }, Array.from({ length: 24 }, (_, i) => { const b = h("i"); b.style.setProperty("--h", `${28 + ((m.id * 37 + i * 53) % 62)}%`); return b; }));
    const dur = h("span", { class: "dur" }, mmss(m.dur));
    function setIcon(name) { play.querySelector(".key-ic").innerHTML = icon(name, 18); }
    function toggle() {
      if (m.player && !m.player.paused) { m.player.pause(); setIcon("play"); return; }
      if (m.player && m.player.paused) { m.player.resume(); setIcon("pause"); return; }
      setIcon("pause");
      m.player = playVoice(m.url, {
        onProgress: (p, t) => { wave.style.setProperty("--p", `${p * 100}%`); dur.textContent = mmss(t); },
        onEnd: () => { setIcon("play"); wave.style.setProperty("--p", "0%"); dur.textContent = mmss(m.dur); m.player = null; },
      });
    }
    return h("div", { class: "voice" }, play, wave, dur);
  }

  function photoUI(m) {
    const img = h("img", { class: "shot", src: m.url, alt: "Photo", draggable: "false", width: m.w || null, height: m.h || null });
    const wrap = h("button", { type: "button", class: `shot-wrap ${m.mine ? "" : "veiled"}`, "aria-label": m.mine ? "Your photo" : "Tap to view photo", onclick: () => wrap.classList.toggle("veiled") }, img, h("span", { class: "veil-note" }, "Tap to view"));
    wrap.addEventListener("contextmenu", (e) => e.preventDefault());
    return wrap;
  }

  function freeMsg(m) {
    m.player?.stop?.();
    if (m.url) { URL.revokeObjectURL(m.url); m.url = null; }
    m.text = null;
  }

  function renderEmpty() {
    emptyNote.hidden = S.msgs.length > 0;
    emptyNote.textContent = set.vanishMs ? `Quiet in here. Messages fade after ${vanishLabel(set.vanishMs)}.` : "No messages yet.";
  }

  // ---------- vanish + peek ----------
  const tickId = setInterval(tick, 1000);
  const agoId = setInterval(() => { if (!S.hidden) renderList(); }, 30_000);

  function tick() {
    const now = Date.now();
    for (const m of [...S.msgs]) if (m.expiresAt && m.expiresAt <= now) retire(m);
    if (S.peekUntil && now >= S.peekUntil) S.peekUntil = 0;
    updateChip();
  }

  function retire(m) {
    S.msgs = S.msgs.filter((x) => x !== m);
    m.el?.classList.add("vanishing");
    setTimeout(() => { m.el?.remove(); freeMsg(m); if (!S.msgs.length) renderEmpty(); }, 650);
  }

  function updateChip() {
    if (!set.vanishMs) { chip.hidden = true; return; }
    chip.hidden = false;
    const left = Math.ceil((S.peekUntil - Date.now()) / 1000);
    chip.classList.toggle("peeking", left > 0);
    chip.textContent = left > 0 ? `Peeking · hides in ${left}s` : `Older than ${vanishLabel(set.vanishMs)} is hidden · Peek`;
  }

  async function onChip() {
    if (S.peekUntil) { for (const m of S.msgs.filter((x) => x.peek)) { m.expiresAt = Date.now(); } S.peekUntil = 0; tick(); return; }
    if (set.peekPass && !(await askPassphrase("Enter your passphrase to peek at hidden messages."))) return;
    try {
      const rows = await backend.messages.thread(S.open, { limit: 150 });
      const have = new Set(S.msgs.map((m) => m.id));
      S.peekUntil = Date.now() + PEEK_MS;
      for (const r of rows) {
        if (have.has(r.id)) continue;
        const m = await decode(r);
        if (m) { m.peek = true; m.expiresAt = S.peekUntil; addMsg(m, { animate: false }); }
      }
      if (!S.msgs.some((m) => m.peek)) toast("Nothing older to show.");
      updateChip();
    } catch { toast("Couldn't load older messages.", { kind: "error" }); }
  }

  function askPassphrase(text) {
    return new Promise((resolve) => {
      let done = false;
      const pass = h("input", { class: "field", type: "password", autocomplete: "current-password", placeholder: "Passphrase", "aria-label": "Passphrase" });
      const msg = h("p", { class: "win-err", role: "alert" });
      const body = h("form", { class: "win-form", onsubmit: (e) => { e.preventDefault(); go(); } }, h("p", {}, text), pass, msg);
      async function go() {
        try { await unwrapPrivateKey(profile.wrapped, pass.value); done = true; dlg.close(); resolve(true); }
        catch { msg.textContent = "That's not the right passphrase."; pass.select(); }
      }
      const dlg = openDialog({ title: "Passphrase", body, actions: [{ label: "Unlock", kind: "coral", onClick: async () => { await go(); return false; } }], onClose: () => { if (!done) resolve(false); } });
      pass.focus();
    });
  }

  // ---------- banner + gate ----------
  function gate() {
    const id = S.open; if (!id) return { locked: true, why: "" };
    const p = S.peers.get(id), conv = S.convs.get(id);
    if (p.changed && !S.accepted.has(id)) return { locked: true, why: "changed" };
    if (S.blocked.has(id)) return { locked: true, why: "blocked" };
    if (conv && !conv.opened && conv.firstSender === me) return { locked: true, why: "waiting" };
    if (conv && !conv.opened) return { locked: false, why: "request" };
    if (!conv) return { locked: false, why: "knock" };
    return { locked: false, why: "" };
  }

  function updateBanner() {
    const id = S.open; if (!id) return;
    const p = S.peers.get(id), g = gate();
    banner.replaceChildren(); banner.hidden = !g.why; banner.dataset.kind = g.why;
    const line = (t) => banner.append(h("p", {}, t));
    if (g.why === "changed") { line(`${p.username}'s safety code changed. Compare it before you continue.`); banner.append(key({ label: "Compare", kind: "cream", small: true, onClick: openSafety }), key({ label: "I trust it", kind: "mint", small: true, onClick: () => { pins.set(me, id, p.fpHex); p.changed = false; S.accepted.add(id); updateBanner(); } })); }
    else if (g.why === "blocked") { line("You blocked this person."); banner.append(key({ label: "Unblock", kind: "cream", small: true, onClick: async () => { await backend.blocks.remove(id); S.blocked.delete(id); updateBanner(); renderList(); } })); }
    else if (g.why === "waiting") line(`Waiting for ${p.username} to reply. You can send more once they do.`);
    else if (g.why === "request") { line(`${p.username} wants to chat. Reply to open the chat for both of you.`); banner.append(key({ label: "Block", kind: "cream", small: true, onClick: () => blockPeer(id) })); }
    else if (g.why === "knock") line(`Your first message goes out as a knock. ${p.username} has to reply before you can send more.`);
    const locked = g.locked;
    deck.classList.toggle("locked", locked);
    input.disabled = locked; camK.disabled = locked; emojiK.disabled = locked; act.disabled = locked;
    if (locked) setEmoji(false);
    const noBuzz = locked || !!g.why;   // buzz only works once both of you have replied
    buzzK.disabled = noBuzz;
    buzzK.title = noBuzz ? "Buzz works once you've both replied" : "Send a buzz";
    input.placeholder = locked ? "Chat is locked" : "Type a message";
  }

  // ---------- composer ----------
  let actMode = "mic";
  function paintAct(mode) {
    act.className = `key ${mode === "send" ? "coral" : "sun"} round act`;
    act.querySelector(".key-ic").innerHTML = icon(mode === "send" ? "send" : "mic", 22);
    act.setAttribute("aria-label", mode === "send" ? "Send message" : "Record voice note");
  }
  function setActMode(mode) {
    if (mode === actMode) return;
    actMode = mode;
    act.classList.remove("flip"); void act.offsetWidth; act.classList.add("flip");
    setTimeout(() => { if (!rec) paintAct(actMode); act.classList.add("flip"); }, 140);
    setTimeout(() => act.classList.remove("flip"), 320);
  }
  input.addEventListener("input", () => {
    input.style.height = "auto"; input.style.height = `${Math.min(input.scrollHeight, 110)}px`;
    setActMode(input.value.trim() ? "send" : "mic");
  });
  // Emoji panel: slides in above the message box. On a phone the keyboard steps aside while it is open.
  function setEmoji(on) {
    const open = !!on && !gate().locked && !rec;
    emoji.open(open);
    emojiK.classList.toggle("on", open);
    emojiK.setAttribute("aria-expanded", String(open));
    if (open) {
      if (matchMedia("(pointer:coarse)").matches) input.blur();
      requestAnimationFrame(() => { stream.scrollTop = stream.scrollHeight; });
    }
  }
  function insertEmoji(em) {
    const a = input.selectionStart ?? input.value.length, b = input.selectionEnd ?? a;
    if (input.value.length - (b - a) + em.length > input.maxLength) return;
    input.setRangeText(em, a, b, "end");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  input.addEventListener("focus", () => { if (matchMedia("(pointer:coarse)").matches) setEmoji(false); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && matchMedia("(pointer:fine)").matches) { e.preventDefault(); if (input.value.trim()) sendText(); }
  });

  function onAct() {
    if (rec) return stopRec(true);
    if (actMode === "send") sendText(); else startRec();
  }

  async function sendBytes(bytes, local, kind = "msg") {
    const id = S.open;
    const k = await keyFor(id);
    const sealed = await seal(k, bytes, me, id);
    let row;
    try { row = await backend.messages.send({ recipient: id, ...sealed, kind }); }
    catch (e) { explainSendError(e); throw e; }
    S.processed.add(row.id);
    const m = { ...local, id: row.id, mine: true, at: Date.parse(row.createdAt), peerId: id };
    if (S.open === id) addMsg(m, { animate: true });
    S.heads.set(id, { peer: id, lastId: row.id, lastSender: me, lastAt: row.createdAt });
    seen[id] = row.id; saveSeen();
    S.convs = new Map((await backend.conversations.list()).map((c) => [c.peer, c]));
    updateBanner(); renderList();
  }

  function explainSendError(e) {
    const p = S.peers.get(S.open);
    const text = { awaiting_reply: `Waiting for ${p?.username} to reply first.`, blocked: "This message couldn't be delivered.", knock_limit: "You've reached today's limit for starting new chats. Try again tomorrow.", buzz_locked: "Buzz works once you've both replied.", buzz_slow: "Easy. You can buzz again in a few seconds." }[e.code] || "Couldn't send. Check your connection.";
    toast(text, { kind: "error" });
    S.convs = new Map(); backend.conversations.list().then((c) => { S.convs = new Map(c.map((x) => [x.peer, x])); updateBanner(); });
  }

  async function sendText() {
    const text = input.value.trim();
    if (!text || gate().locked) return;
    input.value = ""; input.style.height = "auto"; setActMode("mic");
    act.classList.add("sending");
    try { await sendBytes(pack({ t: "text", b: text }), { kind: "text", text }); }
    catch { input.value = text; setActMode("send"); }
    finally { setTimeout(() => act.classList.remove("sending"), 500); }
  }

  // ---------- voice ----------
  let rec = null;
  async function startRec() {
    if (gate().locked || rec) return;
    rec = new Recorder();
    try {
      await rec.start({
        maxMs: CONFIG.maxVoiceSeconds * 1000,
        onLevel: (lv) => { const bars = recBars.children; for (let i = 0; i < bars.length - 1; i++) bars[i].style.setProperty("--l", bars[i + 1].style.getPropertyValue("--l") || "0.1"); bars[bars.length - 1].style.setProperty("--l", Math.max(0.08, lv).toFixed(2)); },
        onTick: (ms) => { recTime.textContent = mmss(ms / 1000); },
        onLimit: () => stopRec(true),
      });
    } catch (e) { rec = null; return toast(e?.name === "NotAllowedError" ? "Microphone access is blocked. Allow it in your browser settings." : "No microphone available.", { kind: "error" }); }
    setEmoji(false);
    deck.dataset.mode = "rec";
    paintAct("send"); act.setAttribute("aria-label", "Send voice note");
  }

  async function stopRec(sendIt) {
    if (!rec) return;
    const r = rec; rec = null;
    deck.dataset.mode = "text";
    actMode = input.value.trim() ? "send" : "mic"; paintAct(actMode);
    for (const b of recBars.children) b.style.removeProperty("--l");
    if (!sendIt) { r.cancel(); return; }
    const { blob, mime, dur } = await r.stop();
    if (blob.size < 400) return toast("That was too short.");
    const body = new Uint8Array(await blob.arrayBuffer());
    try { await sendBytes(pack({ t: "voice", mime, dur }, body), { kind: "voice", dur, url: URL.createObjectURL(blob) }); } catch { /* toast shown */ }
  }

  // ---------- photo (live camera only) ----------
  async function takePhoto() {
    if (gate().locked) return;
    const shot = await openCamera(roostEl);
    if (!shot) return;
    const body = new Uint8Array(await shot.blob.arrayBuffer());
    try { await sendBytes(pack({ t: "photo", mime: "image/jpeg", w: shot.w, h: shot.h }, body), { kind: "photo", w: shot.w, h: shot.h, url: URL.createObjectURL(shot.blob) }); } catch { /* toast shown */ }
  }

  // ---------- buzz ----------
  function openBuzz() {
    const id = S.open, g = gate();
    if (!id || g.locked || g.why) return toast("Buzz works once you've both replied.");
    if (Date.now() < S.buzzUntil) return toast("Easy. You can buzz again in a few seconds.");
    const p = S.peers.get(id);
    const rows = BUZZ_IDS.map((b) => h("div", { class: "buzz-row" },
      key({ label: BUZZ[b].label, ic: "buzz", kind: b === "long" ? "coral" : "sun", onClick: () => { dlg.close(); sendBuzz(b); } }),
      h("span", { class: "buzz-h" }, BUZZ[b].hint)));
    const dlg = openDialog({
      title: `Buzz ${p.username}`,
      body: h("div", { class: "buzz-list" }, ...rows,
        h("p", { class: "opt-note" }, "Their phone vibrates if Roost is open on it (Android). iPhones can't vibrate from a web page, so they see a shake and an alert. You can send one every 30 seconds.")),
    });
  }

  async function sendBuzz(b) {
    if (!isBuzz(b) || gate().locked || gate().why) return;
    S.buzzUntil = Date.now() + 30_000;
    try { await sendBytes(pack({ t: "buzz", p: b }), { kind: "buzz", p: b }, "buzz"); }
    catch (e) { S.buzzUntil = 0; /* toast shown */ }
  }

  let stopBuzz = null;
  function receiveBuzz(m) {
    if (set.buzz === false) return;
    const t = Date.now();
    if (t - (S.lastBuzz[m.peerId] || 0) < 10_000) return;        // ignore a flood
    S.lastBuzz[m.peerId] = t;
    if (!S.hidden) { roostEl.classList.remove("shake"); void roostEl.offsetWidth; roostEl.classList.add("shake"); setTimeout(() => roostEl.classList.remove("shake"), 700); }
    stopBuzz?.();
    if (!vibrate(m.p) || buzzMs(m.p) < 5000) return;
    // A long buzz can be stopped by touching the screen anywhere.
    const bar = S.hidden ? null : h("div", { class: "buzz-stop", role: "status" }, "Buzzing · tap anywhere to stop");
    if (bar) document.body.append(bar);
    const done = () => { clearTimeout(timer); document.removeEventListener("pointerdown", stop, true); document.removeEventListener("keydown", stop, true); bar?.remove(); stopBuzz = null; };
    const stop = () => { stopVibrate(); done(); };
    const timer = setTimeout(done, buzzMs(m.p) + 300);
    document.addEventListener("pointerdown", stop, true);
    document.addEventListener("keydown", stop, true);
    stopBuzz = stop;
  }

  // ---------- incoming, polling, alerts ----------
  async function onRow(row) {
    if (S.processed.has(row.id)) return;
    S.processed.add(row.id);
    if (!S.lastPoll || Date.parse(row.createdAt) > Date.parse(S.lastPoll)) S.lastPoll = row.createdAt;
    const peerId = row.sender === me ? row.recipient : row.sender;
    const mine = row.sender === me;
    if (!S.peers.has(peerId)) await refreshMeta();
    else {
      S.heads.set(peerId, { peer: peerId, lastId: row.id, lastSender: row.sender, lastAt: row.createdAt });
      S.convs = new Map((await backend.conversations.list()).map((c) => [c.peer, c]));
    }
    const viewing = !S.hidden && S.open === peerId && !document.hidden;
    const bz = !mine && row.kind === "buzz" && !S.blocked.has(peerId) ? await decode(row) : null;
    if (bz?.kind === "buzz" && Date.now() - Date.parse(row.createdAt) < 30_000) receiveBuzz(bz);
    if (S.open === peerId && !S.hidden) {
      const m = await decode(row);
      if (m) addMsg(m, { animate: true });
      if (viewing) markSeen();
      updateBanner();
    }
    if (!mine && !viewing && !S.blocked.has(peerId)) notify(peerId, bz?.kind === "buzz" ? bz : null);
    renderList();
  }

  function notify(peerId, bz) {
    const n = newsFor(peerId, set.topics[peerId]);
    if (bz) n.vibrate = buzzMs(bz.p) > 3000 ? [300, 150, 300] : BUZZ[bz.p].ms;
    if (S.hidden || document.hidden) osNotify(n);
    if (!document.hidden) flash(n, peerId);
  }

  function flash(n, peerId) {
    document.querySelectorAll(".news-flash").forEach((e) => e.remove());
    const el = h("button", { type: "button", class: "news-flash", onclick: () => { el.remove(); if (S.hidden) ctx.onReveal(); openThread(peerId); } },
      h("span", { class: "nf-tag" }, n.label), h("span", { class: "nf-text" }, n.headline));
    document.body.append(el);
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 300); }, 6000);
  }

  async function osNotify(n) {
    if (!set.alerts || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const opts = { body: n.body, icon: "assets/icons/news.png", badge: "assets/icons/news.png", tag: "daybook", renotify: true };
    if (n.vibrate) opts.vibrate = n.vibrate;
    try { if (swReg?.showNotification) await swReg.showNotification(n.title, opts); else new Notification(n.title, opts); } catch { /* ignore */ }
  }

  async function poll() {
    if (!S.lastPoll) return;
    try { for (const r of await backend.messages.since(S.lastPoll)) await onRow(r); } catch { /* offline */ }
  }
  const unsub = backend.messages.subscribe((r) => onRow(r));
  const pollId = setInterval(poll, 8000);

  // ---------- dialogs ----------
  function openSafety() {
    const p = S.peers.get(S.open); if (!p) return;
    const words = birdWords(p.fpBytes);
    openDialog({
      title: "Safety code",
      body: h("div", { class: "safety" },
        h("p", { class: "safety-words" }, words.join(" · ")),
        h("p", { class: "safety-hex" }, p.fpHex),
        h("p", {}, `Ask ${p.username} to read their safety code to you in person or on a call. If the words match, no one is sitting in the middle of your chat.`)),
      actions: [{ label: "They match", kind: "mint", onClick: () => { pins.set(me, p.id, p.fpHex); p.changed = false; S.accepted.add(p.id); updateBanner(); } }, { label: "Close", kind: "cream" }],
    });
  }

  async function blockPeer(id) {
    await backend.blocks.add(id); S.blocked.add(id);
    try { await backend.messages.clearThread(id); } catch { /* best effort */ }
    toast("Blocked."); backToList(); await refreshMeta();
  }

  function openOptions() {
    const id = S.open; if (!id) return;
    const p = S.peers.get(id);
    const topicSel = h("select", { class: "field sel", "aria-label": "Alert topic", onchange: () => { set.topics[id] = topicSel.value; saveSet(); toast(`Alerts from ${p.username} will look like ${TOPICS.find((t) => t.id === topicSel.value).label} news.`); } },
      TOPICS.map((t) => h("option", { value: t.id, selected: (set.topics[id] || defaultTopic(id)) === t.id }, t.label)));
    const sample = h("p", { class: "sample" });
    const showSample = () => { const n = newsFor(id, topicSel.value); sample.textContent = n.headline; };
    topicSel.addEventListener("change", showSample); showSample();
    const dlg = openDialog({
      title: p.username,
      body: h("div", { class: "opts" },
        h("div", { class: "opt-row" }, h("span", {}, "Alerts look like"), topicSel), sample,
        h("p", { class: "opt-note" }, "A new message shows only a headline on this topic, never a name or text. The topic tells you who it is."),
        h("div", { class: "opt-keys" },
          key({ label: "Safety code", ic: "shield", kind: "cream", small: true, onClick: () => { dlg.close(); openSafety(); } }),
          key({ label: "Clear chat", kind: "cream", small: true, onClick: async () => { dlg.close(); try { await backend.messages.clearThread(id); } catch { /* ignore */ } for (const m of [...S.msgs]) retire(m); toast("Chat cleared for both of you."); await refreshMeta(); } }),
          key({ label: "Block", kind: "coral", small: true, onClick: () => { dlg.close(); blockPeer(id); } }))),
    });
  }

  function openSettings() {
    const vanish = h("select", { class: "field sel", "aria-label": "Hide messages after", onchange: () => { set.vanishMs = +vanish.value; saveSet(); for (const m of S.msgs) if (!m.peek) { m.expiresAt = set.vanishMs ? m.at + set.vanishMs : 0; if (m.el) { const f = m.el.querySelector(".fuse"); f?.remove(); if (m.expiresAt) { const nf = h("i", { class: "fuse" }); nf.style.animationDuration = `${Math.max(1, m.expiresAt - Date.now())}ms`; m.el.append(nf); } } } tick(); renderEmpty(); updateChip(); } },
      VANISH_CHOICES.map(([v, l]) => h("option", { value: v, selected: v === set.vanishMs }, l)));
    const toggle = (label, prop, after) => { const c = h("input", { type: "checkbox", checked: !!set[prop], onchange: async () => { set[prop] = c.checked; saveSet(); await after?.(c); } }); return h("label", { class: "opt-row check" }, h("span", {}, label), c, h("span", { class: "switch" })); };
    const alerts = toggle("News-style alerts", "alerts", async (c) => {
      if (!c.checked) return;
      if (typeof Notification === "undefined") { c.checked = set.alerts = false; saveSet(); return toast("This browser can't show notifications.", { kind: "error" }); }
      const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
      if (perm !== "granted") { c.checked = set.alerts = false; saveSet(); toast("Notifications are blocked for this site.", { kind: "error" }); }
      else osNotify(newsFor("preview", "weather"));
    });
    const blockedList = h("ul", { class: "blocked" });
    const fill = () => { blockedList.replaceChildren(...[...S.blocked].filter((id) => S.peers.has(id)).map((id) => h("li", {}, h("span", {}, S.peers.get(id).username), key({ label: "Unblock", kind: "cream", small: true, onClick: async () => { await backend.blocks.remove(id); S.blocked.delete(id); fill(); renderList(); } })))); if (!blockedList.children.length) blockedList.append(h("li", { class: "dim" }, "No one blocked")); };
    fill();
    const dlg = openDialog({
      title: "Settings",
      cls: "wide",
      body: h("div", { class: "opts" },
        h("div", { class: "opt-row" }, h("span", {}, "Your ID"), h("b", {}, S.username)),
        h("div", { class: "opt-keys" },
          key({ label: "Copy ID", kind: "cream", small: true, onClick: copyHandle }),
          key({ label: "Invite a friend", ic: "send", kind: "sun", small: true, onClick: inviteFriend }),
          key({ label: "New ID", ic: "shuffle", kind: "cream", small: true, onClick: async () => { for (let i = 0; i < 6; i++) { const n = makeHandle(); try { await backend.profiles.setUsername(n); S.username = n; handleOut.textContent = n; profile.username = n; dlg.close(); toast(`Your new ID is ${n}. Tell your contacts.`); return; } catch (e) { if (e.code !== "username_taken") return toast("Couldn't change your ID.", { kind: "error" }); } } } })),
        h("div", { class: "opt-row" }, h("span", {}, "Hide messages older than"), vanish),
        toggle("Passphrase needed to peek", "peekPass"),
        toggle("Cover the screen when I leave this tab", "autoCover"),
        alerts,
        toggle(canVibrate() ? "Vibrate when a friend buzzes" : "Shake the screen when a friend buzzes", "buzz"),
        h("p", { class: "opt-note" }, "Alerts work while Roost is open or in the background. Messages are deleted from the server after 6 months."),
        h("div", { class: "opt-head" }, "Blocked"), blockedList,
        h("div", { class: "opt-keys" },
          supportItems().length ? key({ label: "Support Roost", kind: "sun", small: true, onClick: () => { dlg.close(); openSupport(); } }) : null,
          key({ label: "Sign out", kind: "cream", small: true, onClick: () => { dlg.close(); ctx.onSignOut({ forget: false }); } }),
          key({ label: "Sign out & forget this device", kind: "cream", small: true, onClick: () => { dlg.close(); ctx.onSignOut({ forget: true }); } }),
          key({ label: "Erase my account", kind: "coral", small: true, onClick: () => { dlg.close(); confirmErase(); } }))),
    });
  }

  function confirmErase() {
    openDialog({
      title: "Erase account", body: h("p", {}, "This permanently deletes your account, your messages and your keys from the server. It can't be undone."),
      actions: [{ label: "Cancel", kind: "cream" }, { label: "Erase everything", kind: "coral", onClick: async () => { try { await backend.profiles.eraseMe(); ctx.onSignOut({ forget: true, erased: true }); } catch { toast("Couldn't erase the account. Try again.", { kind: "error" }); return false; } } }],
    });
  }

  // ---------- lifecycle ----------
  const onVis = () => { if (document.hidden && set.autoCover && !S.hidden) ctx.onCover(); };
  document.addEventListener("visibilitychange", onVis);

  refreshMeta().then(() => { updateChip(); });
  renderList(); renderEmpty(); updateChip();

  return {
    hide() { S.hidden = true; leaveThread(); roostEl.dataset.view = "list"; document.querySelectorAll(".news-flash").forEach((e) => e.remove()); },
    show() { S.hidden = false; document.body.dataset.view = "chat"; refreshMeta(); },
    openPeerForTest: openThread,
    destroy() { stopBuzz?.(); unsub(); clearInterval(pollId); clearInterval(tickId); clearInterval(agoId); document.removeEventListener("visibilitychange", onVis); leaveThread(); root.replaceChildren(); },
  };
}
