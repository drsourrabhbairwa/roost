// The Pages workflow uses tools/inject-config.mjs to put the Supabase URL and anon key into the site.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = new URL("../tools/inject-config.mjs", import.meta.url).pathname;
const config = new URL("../config.js", import.meta.url).pathname;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (role) => `${b64({ alg: "HS256" })}.${b64({ role })}.signature1234567890`;

function run(env) {
  const dir = mkdtempSync(join(tmpdir(), "roost-"));
  const file = join(dir, "config.js");
  copyFileSync(config, file);
  const r = spawnSync(process.execPath, [script, file], { env: { PATH: process.env.PATH, ...env }, encoding: "utf8" });
  return { ...r, out: readFileSync(file, "utf8") };
}

test("writes the URL and anon key into config.js", () => {
  const r = run({ SUPABASE_URL: "https://abcdxyz.supabase.co", SUPABASE_ANON_KEY: jwt("anon") });
  assert.equal(r.status, 0);
  assert.match(r.out, /supabaseUrl: "https:\/\/abcdxyz\.supabase\.co"/);
  assert.ok(r.out.includes(jwt("anon")));
});

test("refuses a service_role key and a wrong URL", () => {
  assert.equal(run({ SUPABASE_URL: "https://abcdxyz.supabase.co", SUPABASE_ANON_KEY: jwt("service_role") }).status, 1);
  assert.equal(run({ SUPABASE_URL: "http://evil.example.com", SUPABASE_ANON_KEY: jwt("anon") }).status, 1);
});

test("leaves demo mode alone when nothing is set", () => {
  const r = run({});
  assert.equal(r.status, 0);
  assert.match(r.out, /supabaseUrl: ""/);
});
