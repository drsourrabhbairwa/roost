// Validates supabase/schema.sql against a real Postgres (PGlite, WASM) with Supabase-style
// roles and auth.uid() stubbed. Skipped automatically if @electric-sql/pglite is not installed.
//   npm i -D @electric-sql/pglite && npm test
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let PGlite;
try { ({ PGlite } = await import("@electric-sql/pglite")); } catch { /* skip below */ }

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const sql = readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");

async function boot() {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon;
    grant execute on function auth.uid() to authenticated, anon;
    grant usage on schema public to authenticated, anon;
    create publication supabase_realtime;
    insert into auth.users values ('${A}'), ('${B}'), ('${C}');
  `);
  await db.exec(sql);
  return db;
}

// run one statement as a signed-in user
async function as(db, uid, query, params = []) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return await db.query(query, params); }
  finally { await db.exec("reset role"); }
}
const send = (db, from, to, text = "ct") =>
  as(db, from, "insert into public.messages (sender, recipient, iv, ct) values ($1,$2,'iv',$3)", [from, to, text]);

const T = PGlite ? test : test.skip;

T("schema is re-runnable", async () => {
  const db = await boot();
  await db.exec(sql);
});

const buzz = (db, from, to) =>
  as(db, from, "insert into public.messages (sender, recipient, iv, ct, kind) values ($1,$2,'iv','ct','buzz')", [from, to]);

T("buzz is refused until the chat is open, and never opens it", async () => {
  const db = await boot();
  await assert.rejects(buzz(db, A, B), /buzz_locked/);          // no chat yet
  await send(db, A, B, "knock");
  await assert.rejects(buzz(db, B, A), /buzz_locked/);          // B has not replied
  await assert.rejects(buzz(db, A, B), /buzz_locked/);
  const c = await as(db, A, "select count(*)::int n, count(opened_at)::int o from public.conversations");
  assert.deepEqual(c.rows[0], { n: 1, o: 0 });                   // a buzz did not open the chat
  await assert.rejects(send(db, A, B, "again"), /awaiting_reply/);
});

T("buzz works in an open chat, is rate limited, and respects blocks", async () => {
  const db = await boot();
  await send(db, A, B, "knock"); await send(db, B, A, "hi");
  await buzz(db, A, B);
  await assert.rejects(buzz(db, A, B), /buzz_slow/);             // 30 s cooldown
  await buzz(db, B, A);                                          // the other direction is separate
  await send(db, A, B, "plain messages are not limited by buzz");
  await db.exec("update public.messages set created_at = now() - interval '5 minutes' where kind = 'buzz'");
  await buzz(db, A, B);                                          // cooldown over
  await as(db, B, "insert into public.blocks (blocker, blocked) values ($1,$2)", [B, A]);
  await db.exec("update public.messages set created_at = now() - interval '5 minutes' where kind = 'buzz'");
  await assert.rejects(buzz(db, A, B), /blocked/);
});

T("buzz is capped at 20 an hour per person and payloads stay small", async () => {
  const db = await boot();
  await send(db, A, B, "knock"); await send(db, B, A, "hi");
  for (let i = 0; i < 20; i++) {
    await buzz(db, A, B);
    await db.exec("update public.messages set created_at = now() - interval '2 minutes' where kind = 'buzz' and created_at > now() - interval '1 minute'");
  }
  await assert.rejects(buzz(db, A, B), /buzz_slow/);
  const big = "x".repeat(4001);
  await assert.rejects(as(db, B, "insert into public.messages (sender, recipient, iv, ct, kind) values ($1,$2,'iv',$3,'buzz')", [B, A, big]), /buzz_slow/);
});

T("kind can only be msg or buzz", async () => {
  const db = await boot();
  await assert.rejects(as(db, A, "insert into public.messages (sender, recipient, iv, ct, kind) values ($1,$2,'iv','ct','zap')", [A, B]), /check/i);
});

T("first contact: one message, then locked until the other person replies", async () => {
  const db = await boot();
  await send(db, A, B, "knock");
  await assert.rejects(send(db, A, B, "again"), /awaiting_reply/);
  await send(db, B, A, "hi");                 // reply unlocks
  await send(db, A, B, "now it works");
  await send(db, B, A, "yes");
  const r = await as(db, A, "select opened_at from public.conversations");
  assert.ok(r.rows[0].opened_at);
});

T("blocking stops delivery, even in an open chat", async () => {
  const db = await boot();
  await send(db, A, B); await send(db, B, A);
  await as(db, B, "insert into public.blocks (blocker, blocked) values ($1,$2)", [B, A]);
  await assert.rejects(send(db, A, B), /blocked/);
  await send(db, B, A); // blocker can still speak
});

T("knock limit: 20 new conversations per day", async () => {
  const db = await boot();
  const ids = Array.from({ length: 21 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
  await db.exec(`insert into auth.users values ${ids.map((i) => `('${i}')`).join(",")}`);
  for (let i = 0; i < 20; i++) await send(db, A, ids[i]);
  await assert.rejects(send(db, A, ids[20]), /knock_limit/);
});

T("users cannot read other people's messages, profiles or conversations", async () => {
  const db = await boot();
  await send(db, A, B, "secret");
  assert.equal((await as(db, C, "select * from public.messages")).rows.length, 0);
  assert.equal((await as(db, C, "select * from public.conversations")).rows.length, 0);
  assert.equal((await as(db, B, "select * from public.messages")).rows.length, 1);
  await assert.rejects(as(db, C, "insert into public.messages (sender, recipient, iv, ct) values ($1,$2,'i','c')", [A, B]));
});

T("profiles: own row only; find_user is exact-match and hides everyone else", async () => {
  const db = await boot();
  const key = JSON.stringify({ kty: "EC", crv: "P-256", x: "x", y: "y" });
  for (const [id, name] of [[A, "amber-heron-111"], [B, "jade-wren-222"]]) {
    await as(db, id, "insert into public.profiles (id, username, public_key, wrapped_key) values ($1,$2,$3,$3)", [id, name, key]);
  }
  assert.equal((await as(db, A, "select * from public.profiles")).rows.length, 1);
  assert.equal((await as(db, A, "select * from public.find_user('jade-wren-222')")).rows.length, 1);
  assert.equal((await as(db, A, "select * from public.find_user('jade')")).rows.length, 0);
  assert.equal((await as(db, A, "select * from public.find_user('amber-heron-111')")).rows.length, 0, "cannot find yourself");
  await assert.rejects(as(db, A, "insert into public.profiles (id, username, public_key, wrapped_key) values ($1,'Bad Name',$2,$2)", [A, key]));
  // peers become visible only after a relationship exists
  assert.equal((await as(db, A, "select * from public.get_peers($1)", [[B]])).rows.length, 0);
  await send(db, A, B);
  assert.equal((await as(db, A, "select * from public.get_peers($1)", [[B]])).rows.length, 1);
  assert.equal((await as(db, B, "select * from public.get_peers($1)", [[A]])).rows.length, 1);
});

T("retention: 181-day-old messages are invisible at once and purge deletes them", async () => {
  const db = await boot();
  await send(db, A, B, "fresh-1");
  await send(db, B, A, "fresh-2");            // chat is open, so the backdated insert below passes the gate
  await db.exec(`insert into public.messages (sender, recipient, iv, ct, created_at)
                 values ('${A}','${B}','iv','old', now() - interval '181 days')`);
  const seen = await as(db, A, "select ct from public.messages order by id");
  assert.deepEqual(seen.rows.map((r) => r.ct), ["fresh-1", "fresh-2"]);
  await db.exec("select public.purge_expired()");
  assert.equal((await db.query("select count(*)::int n from public.messages")).rows[0].n, 2);
});

T("conversation_heads returns one row per peer without ciphertext", async () => {
  const db = await boot();
  await send(db, A, B); await send(db, B, A); await send(db, A, C);
  const r = await as(db, A, "select * from public.conversation_heads()");
  assert.equal(r.rows.length, 2);
  assert.ok(!("ct" in r.rows[0]));
});

T("erase_me removes the account and everything attached", async () => {
  const db = await boot();
  await send(db, A, B); await send(db, B, A);
  await as(db, A, "select public.erase_me()");
  assert.equal((await db.query("select count(*)::int n from public.messages")).rows[0].n, 0);
  assert.equal((await db.query("select count(*)::int n from public.conversations")).rows[0].n, 0);
});
