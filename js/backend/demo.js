// DEMO backend. A tiny fake "server" kept in localStorage so Roost works with zero setup.
// Open two tabs and sign in as two different emails to chat with yourself.
//
// It enforces the same rules as supabase/schema.sql (reply gate, blocks, knock limit,
// 180-day retention) and, like the real server, only ever holds public keys and ciphertext.
// NOT secure: the sign-in code is shown on screen. Demo only.
import { RoostError } from "../errors.js";

const DB_KEY = "bd.demo.db";
const SESSION_KEY = "bd.demo.session";
const RETENTION_MS = 180 * 24 * 3600 * 1000;
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("bd.demo") : null;

const blank = () => ({ users: {}, profiles: {}, contacts: [], blocks: [], conversations: {}, messages: [], seq: 0, codes: {} });

function load() {
  let db;
  try { db = JSON.parse(localStorage.getItem(DB_KEY)) || blank(); } catch { db = blank(); }
  const cutoff = Date.now() - RETENTION_MS;
  db.messages = db.messages.filter((m) => Date.parse(m.createdAt) > cutoff);
  for (const [k, c] of Object.entries(db.conversations)) if (Date.parse(c.lastActivity) < cutoff) delete db.conversations[k];
  return db;
}
const save = (db) => localStorage.setItem(DB_KEY, JSON.stringify(db));
const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const now = () => new Date().toISOString();

const session = () => {
  try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)); } catch { return null; }
};
const me = () => {
  const s = session();
  if (!s) throw new RoostError("network", "not signed in");
  return s.userId;
};

export function createDemoBackend() {
  return {
    mode: "demo",

    auth: {
      async getSession() { return session(); },
      async sendCode(email) {
        const db = load();
        const code = String(100000 + Math.floor(Math.random() * 900000));
        db.codes[email.toLowerCase()] = { code, exp: Date.now() + 10 * 60_000 };
        save(db);
        return { demoCode: code };
      },
      async verifyCode(email, code) {
        const db = load();
        const key = email.toLowerCase();
        const c = db.codes[key];
        if (!c || c.exp < Date.now() || c.code !== String(code).trim()) throw new RoostError("bad_code");
        delete db.codes[key];
        let user = Object.values(db.users).find((u) => u.email === key);
        if (!user) { user = { id: crypto.randomUUID(), email: key }; db.users[user.id] = user; }
        save(db);
        const s = { userId: user.id, email: key };
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
        return s;
      },
      async signOut() { sessionStorage.removeItem(SESSION_KEY); },
    },

    profiles: {
      async getMine() {
        const p = load().profiles[me()];
        return p ? { ...p } : null;
      },
      async create({ username, publicJwk, wrapped }) {
        const db = load(); const id = me();
        if (db.profiles[id]) throw new RoostError("profile_exists");
        if (Object.values(db.profiles).some((p) => p.username === username)) throw new RoostError("username_taken");
        db.profiles[id] = { id, username, publicJwk, wrapped };
        save(db);
        return { ...db.profiles[id] };
      },
      async setUsername(username) {
        const db = load(); const id = me();
        if (Object.values(db.profiles).some((p) => p.username === username && p.id !== id)) throw new RoostError("username_taken");
        db.profiles[id].username = username; save(db);
      },
      async setKeys({ publicJwk, wrapped }) {
        const db = load(); db.profiles[me()].publicJwk = publicJwk; db.profiles[me()].wrapped = wrapped; save(db);
      },
      async find(username) {
        const p = Object.values(load().profiles).find((x) => x.username === username && x.id !== me());
        return p ? { id: p.id, username: p.username, publicJwk: p.publicJwk } : null;
      },
      async byIds(ids) {
        const db = load(); const id = me();
        return ids
          .map((x) => db.profiles[x])
          .filter((p) => p && (db.contacts.some((c) => c.owner === id && c.peer === p.id) || db.conversations[pairKey(id, p.id)]))
          .map((p) => ({ id: p.id, username: p.username, publicJwk: p.publicJwk }));
      },
      async eraseMe() {
        const db = load(); const id = me();
        delete db.profiles[id]; delete db.users[id];
        db.contacts = db.contacts.filter((c) => c.owner !== id && c.peer !== id);
        db.blocks = db.blocks.filter((b) => b.blocker !== id && b.blocked !== id);
        db.messages = db.messages.filter((m) => m.sender !== id && m.recipient !== id);
        for (const k of Object.keys(db.conversations)) if (k.split("|").includes(id)) delete db.conversations[k];
        save(db);
      },
    },

    contacts: {
      async list() { const id = me(); return load().contacts.filter((c) => c.owner === id).map((c) => c.peer); },
      async add(peer) {
        const db = load(); const id = me();
        if (!db.contacts.some((c) => c.owner === id && c.peer === peer)) db.contacts.push({ owner: id, peer }); save(db);
      },
      async remove(peer) { const db = load(); const id = me(); db.contacts = db.contacts.filter((c) => !(c.owner === id && c.peer === peer)); save(db); },
    },

    blocks: {
      async list() { const id = me(); return load().blocks.filter((b) => b.blocker === id).map((b) => b.blocked); },
      async add(peer) {
        const db = load(); const id = me();
        if (!db.blocks.some((b) => b.blocker === id && b.blocked === peer)) db.blocks.push({ blocker: id, blocked: peer }); save(db);
      },
      async remove(peer) { const db = load(); const id = me(); db.blocks = db.blocks.filter((b) => !(b.blocker === id && b.blocked === peer)); save(db); },
    },

    conversations: {
      async list() {
        const id = me();
        return Object.values(load().conversations)
          .filter((c) => c.lo === id || c.hi === id)
          .map((c) => ({
            peer: c.lo === id ? c.hi : c.lo,
            firstSender: c.firstSender,
            opened: !!c.openedAt,
            lastActivity: c.lastActivity,
          }));
      },
    },

    messages: {
      async heads() {
        const id = me(); const heads = new Map();
        for (const m of load().messages) {
          if (m.sender !== id && m.recipient !== id) continue;
          const peer = m.sender === id ? m.recipient : m.sender;
          const h = heads.get(peer);
          if (!h || m.id > h.lastId) heads.set(peer, { peer, lastId: m.id, lastSender: m.sender, lastAt: m.createdAt });
        }
        return [...heads.values()];
      },
      async thread(peer, { sinceMs = 0, limit = 300 } = {}) {
        const id = me();
        const after = sinceMs ? Date.now() - sinceMs : 0;
        return load().messages
          .filter((m) => ((m.sender === id && m.recipient === peer) || (m.sender === peer && m.recipient === id)) && Date.parse(m.createdAt) >= after)
          .slice(-limit);
      },
      async since(iso) {
        const id = me(); const t = Date.parse(iso);
        return load().messages.filter((m) => (m.sender === id || m.recipient === id) && Date.parse(m.createdAt) > t);
      },
      async send({ recipient, iv, ct, kind = "msg" }) {
        const db = load(); const id = me();
        if (db.blocks.some((b) => b.blocker === recipient && b.blocked === id)) throw new RoostError("blocked");
        const k = pairKey(id, recipient);
        let c = db.conversations[k];
        if (kind === "buzz") {
          // Same rules as the database: open chats only, 30 s apart, 20 an hour.
          if (!c || !c.openedAt) throw new RoostError("buzz_locked");
          const mine = db.messages.filter((m) => m.kind === "buzz" && m.sender === id && m.recipient === recipient);
          if (ct.length > 4000 || mine.some((m) => Date.now() - Date.parse(m.createdAt) < 30_000) || mine.filter((m) => Date.now() - Date.parse(m.createdAt) < 3_600_000).length >= 20) throw new RoostError("buzz_slow");
          c.lastActivity = now();
        } else if (!c) {
          const today = Object.values(db.conversations).filter((x) => x.firstSender === id && Date.now() - Date.parse(x.createdAt) < 86_400_000).length;
          if (today >= 20) throw new RoostError("knock_limit");
          const [lo, hi] = id < recipient ? [id, recipient] : [recipient, id];
          c = db.conversations[k] = { lo, hi, firstSender: id, openedAt: null, createdAt: now(), lastActivity: now() };
        } else if (!c.openedAt) {
          if (c.firstSender === id) throw new RoostError("awaiting_reply");
          c.openedAt = now(); c.lastActivity = now();
        } else c.lastActivity = now();
        const row = { id: ++db.seq, sender: id, recipient, iv, ct, kind: kind === "buzz" ? "buzz" : "msg", createdAt: now() };
        db.messages.push(row);
        save(db);
        channel?.postMessage({ type: "row", row });
        return row;
      },
      async clearThread(peer) {
        const db = load(); const id = me();
        db.messages = db.messages.filter((m) => !((m.sender === id && m.recipient === peer) || (m.sender === peer && m.recipient === id)));
        save(db);
      },
      subscribe(onRow) {
        if (!channel) return () => {};
        const id = me();
        // localStorage can reach another tab a moment after the broadcast does, so wait until the row is readable.
        const fn = async (e) => {
          const r = e.data?.row;
          if (e.data?.type !== "row" || !r || (r.recipient !== id && r.sender !== id)) return;
          for (let i = 0; i < 40 && !load().messages.some((m) => m.id === r.id); i++) await new Promise((ok) => setTimeout(ok, 50));
          onRow(r);
        };
        channel.addEventListener("message", fn);
        return () => channel.removeEventListener("message", fn);
      },
    },
  };
}
