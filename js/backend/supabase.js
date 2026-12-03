// LIVE backend: Supabase Auth (email code / magic link), Postgres with RLS, Realtime.
// The server only ever receives public keys, passphrase-wrapped private keys and ciphertext.
import { CONFIG } from "../../config.js";
import { RoostError } from "../errors.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLS = "id,sender,recipient,iv,ct,kind,created_at";

const row = (r) => ({ id: Number(r.id), sender: r.sender, recipient: r.recipient, iv: r.iv, ct: r.ct, kind: r.kind || "msg", createdAt: r.created_at });
const profile = (p) => (p ? { id: p.id, username: p.username, publicJwk: p.public_key, wrapped: p.wrapped_key } : null);

function fail(error, fallback = "network") {
  const msg = String(error?.message || "").toLowerCase();
  for (const code of ["awaiting_reply", "blocked", "knock_limit", "buzz_locked", "buzz_slow"]) if (msg.includes(code)) throw new RoostError(code);
  if (error?.code === "23505") throw new RoostError(msg.includes("username") ? "username_taken" : "profile_exists");
  if (error?.status === 429 || msg.includes("rate limit") || msg.includes("too many") || msg.includes("only request this after")) {
    throw new RoostError("rate_limited");
  }
  throw new RoostError(fallback, error?.message);
}

export async function createSupabaseBackend() {
  const { createClient } = await import("../../vendor/supabase.js");
  const sb = createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "bd.auth" },
    realtime: { params: { eventsPerSecond: 10 } },
  });

  const uid = async () => {
    const { data } = await sb.auth.getSession();
    if (!data.session) throw new RoostError("network", "not signed in");
    return data.session.user.id;
  };
  const checked = ({ data, error }, fallback) => { if (error) fail(error, fallback); return data; };
  const pair = (a, b) => {
    if (!UUID.test(a) || !UUID.test(b)) throw new RoostError("network", "bad id");
    return `and(sender.eq.${a},recipient.eq.${b}),and(sender.eq.${b},recipient.eq.${a})`;
  };

  return {
    mode: "supabase",

    auth: {
      async getSession() {
        const { data } = await sb.auth.getSession();
        const u = data.session?.user;
        return u ? { userId: u.id, email: u.email } : null;
      },
      async sendCode(email, { captchaToken } = {}) {
        const { error } = await sb.auth.signInWithOtp({
          email,
          options: { shouldCreateUser: true, emailRedirectTo: location.origin + location.pathname, captchaToken },
        });
        if (error) fail(error);
        return {};
      },
      async verifyCode(email, token) {
        const { data, error } = await sb.auth.verifyOtp({ email, token: String(token).trim(), type: "email" });
        if (error) {
          if (error.status === 429) fail(error);
          throw new RoostError("bad_code", error.message);
        }
        return { userId: data.user.id, email: data.user.email };
      },
      async signOut() { await sb.auth.signOut(); },
    },

    profiles: {
      async getMine() {
        const id = await uid();
        return profile(checked(await sb.from("profiles").select("*").eq("id", id).maybeSingle()));
      },
      async create({ username, publicJwk, wrapped }) {
        const id = await uid();
        return profile(checked(await sb.from("profiles")
          .insert({ id, username, public_key: publicJwk, wrapped_key: wrapped }).select("*").single()));
      },
      async setUsername(username) {
        checked(await sb.from("profiles").update({ username }).eq("id", await uid()));
      },
      async setKeys({ publicJwk, wrapped }) {
        checked(await sb.from("profiles").update({ public_key: publicJwk, wrapped_key: wrapped }).eq("id", await uid()));
      },
      async find(username) {
        const [r] = checked(await sb.rpc("find_user", { p_username: username })) || [];
        return r ? { id: r.id, username: r.username, publicJwk: r.public_key } : null;
      },
      async byIds(ids) {
        if (!ids.length) return [];
        const rows = checked(await sb.rpc("get_peers", { p_ids: ids })) || [];
        return rows.map((r) => ({ id: r.id, username: r.username, publicJwk: r.public_key }));
      },
      async eraseMe() { checked(await sb.rpc("erase_me")); await sb.auth.signOut(); },
    },

    contacts: {
      async list() { return (checked(await sb.from("contacts").select("peer")) || []).map((r) => r.peer); },
      async add(peer) {
        const owner = await uid();
        const { error } = await sb.from("contacts").upsert({ owner, peer }, { onConflict: "owner,peer", ignoreDuplicates: true });
        if (error) fail(error);
      },
      async remove(peer) { checked(await sb.from("contacts").delete().eq("owner", await uid()).eq("peer", peer)); },
    },

    blocks: {
      async list() { return (checked(await sb.from("blocks").select("blocked")) || []).map((r) => r.blocked); },
      async add(peer) {
        const blocker = await uid();
        const { error } = await sb.from("blocks").upsert({ blocker, blocked: peer }, { onConflict: "blocker,blocked", ignoreDuplicates: true });
        if (error) fail(error);
      },
      async remove(peer) { checked(await sb.from("blocks").delete().eq("blocker", await uid()).eq("blocked", peer)); },
    },

    conversations: {
      async list() {
        const id = await uid();
        return (checked(await sb.from("conversations").select("*")) || []).map((c) => ({
          peer: c.user_lo === id ? c.user_hi : c.user_lo,
          firstSender: c.first_sender,
          opened: !!c.opened_at,
          lastActivity: c.last_activity,
        }));
      },
    },

    messages: {
      async heads() {
        return (checked(await sb.rpc("conversation_heads")) || []).map((h) => ({
          peer: h.peer, lastId: Number(h.last_id), lastSender: h.last_sender, lastAt: h.last_at,
        }));
      },
      async thread(peer, { sinceMs = 0, limit = 300 } = {}) {
        const id = await uid();
        let q = sb.from("messages").select(COLS).or(pair(id, peer));
        if (sinceMs) q = q.gte("created_at", new Date(Date.now() - sinceMs).toISOString());
        const rows = checked(await q.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(limit)) || [];
        return rows.reverse().map(row);
      },
      async since(iso) {
        const rows = checked(await sb.from("messages").select(COLS).gt("created_at", iso).order("created_at").limit(200)) || [];
        return rows.map(row);
      },
      async send({ recipient, iv, ct, kind = "msg" }) {
        const sender = await uid();
        return row(checked(await sb.from("messages").insert({ sender, recipient, iv, ct, kind }).select(COLS).single()));
      },
      async clearThread(peer) {
        const id = await uid();
        checked(await sb.from("messages").delete().or(pair(id, peer)));
      },
      subscribe(onRow) {
        let channel; let cancelled = false;
        uid().then((id) => {
          if (cancelled) return;
          channel = sb.channel(`inbox-${id}`)
            .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `recipient=eq.${id}` }, (p) => onRow(row(p.new)))
            .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `sender=eq.${id}` }, (p) => onRow(row(p.new)))
            .subscribe();
        }).catch(() => {});
        return () => { cancelled = true; if (channel) sb.removeChannel(channel); };
      },
    },
  };
}
