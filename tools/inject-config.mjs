// Used by the Pages workflow: writes your Supabase URL and public anon key into config.js
// of the built site, so the repository itself never has to contain them.
//   node tools/inject-config.mjs _site/config.js
// Reads SUPABASE_URL and SUPABASE_ANON_KEY from the environment. Does nothing if either is empty.
import { readFileSync, writeFileSync } from "node:fs";

const file = process.argv[2];
const url = (process.env.SUPABASE_URL || "").trim();
const key = (process.env.SUPABASE_ANON_KEY || "").trim();

if (!file) { console.error("usage: node tools/inject-config.mjs <config.js>"); process.exit(2); }
if (!url || !key) { console.log("SUPABASE_URL / SUPABASE_ANON_KEY not set: leaving demo mode on."); process.exit(0); }
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) { console.error("SUPABASE_URL should look like https://abcdxyz.supabase.co"); process.exit(1); }
if (!/^[A-Za-z0-9._-]{20,}$/.test(key)) { console.error("SUPABASE_ANON_KEY looks wrong. Use the anon / publishable key, never the service_role key."); process.exit(1); }
if (key.startsWith("eyJ")) {
  try {
    const role = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString()).role;
    if (role !== "anon") { console.error(`That key has role "${role}". Only the anon key may go in a website.`); process.exit(1); }
  } catch { /* not a JWT we can read; let it through */ }
}

let src = readFileSync(file, "utf8");
const before = src;
src = src.replace(/supabaseUrl:\s*"[^"]*"/, `supabaseUrl: ${JSON.stringify(url)}`)
         .replace(/supabaseAnonKey:\s*"[^"]*"/, `supabaseAnonKey: ${JSON.stringify(key)}`);
if (src === before) { console.error("Could not find supabaseUrl / supabaseAnonKey in config.js"); process.exit(1); }
writeFileSync(file, src);
console.log(`Connected the site to ${url}`);
