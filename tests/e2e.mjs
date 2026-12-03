// End-to-end test in demo mode: two people, two tabs, real browser (headless Chrome with fake mic + camera).
// Run: npm run e2e      (needs Chrome; set CHROME_PATH if it isn't on the usual path)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHOTS = process.env.SHOTS || "";
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".json": "application/json", ".txt": "text/plain" };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  let p = path.join(ROOT, decodeURIComponent(url.pathname));
  if (!p.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, "index.html");
  fs.readFile(p, (err, buf) => {
    if (err) { res.writeHead(404).end("not found"); return; }
    res.writeHead(200, { "content-type": MIME[path.extname(p)] || "application/octet-stream" }).end(buf);
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}/index.html`;

let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  -> ${detail}` : ""}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); } };

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["camera", "microphone"] });
await ctx.addInitScript(() => {
  // test hook: remember the bytes of every canvas-encoded photo so we can inspect them
  window.__shots = [];
  const orig = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (cb, type, q) { return orig.call(this, (blob) => { if (blob) blob.arrayBuffer().then((buf) => window.__shots.push(new Uint8Array(buf))); cb(blob); }, type, q); };
});
const problems = [];
process.on("uncaughtException", async (e) => {
  console.error(`\nFAIL  test crashed: ${e.message.split("\n")[0]}`);
  if (problems.length) console.error("browser problems:\n  " + problems.join("\n  "));
  for (const [who, pg] of Object.entries({ A, B })) { try { console.error(`${who} list: ${(await pg.locator(".convos").innerText({ timeout: 1500 })).replace(/\n/g, " | ")}`); } catch { /* ignore */ } }
  process.exit(1);
});
const watch = (page, who) => {
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") problems.push(`${who} console.${m.type()}: ${m.text()}`); });
  page.on("pageerror", (e) => problems.push(`${who} pageerror: ${e.message}`));
};

const PASS = "correct horse battery staple";
async function signUp(page, email, tag) {
  await page.goto(BASE);
  await page.fill("input[name=email]", email);
  await page.click(".btn-primary");
  await page.waitForSelector(".demo-chip");
  await shot(page, `${tag}-signin-code`);
  const code = (await page.textContent(".demo-chip")).match(/\d{6}/)[0];
  await page.fill("input[name=code]", code);
  await page.click(".btn-primary");
  await page.waitForSelector("input[name=new-pass]");
  await page.fill("input[name=new-pass]", PASS);
  await page.fill("input[name=confirm-pass]", PASS);
  await shot(page, `${tag}-signin-create`);
  await page.click(".btn-primary");
  await page.waitForSelector(".roost .me-handle");
  return (await page.textContent(".me-handle")).trim();
}

const A = await ctx.newPage(); watch(A, "A");
const B = await ctx.newPage(); watch(B, "B");

// ---------- sign-up + handles ----------
const handleA = await signUp(A, "asha@example.com", "a");
const handleB = await signUp(B, "ben@example.com", "b");
const birdy = /^[a-z]+-[a-z]+-\d{3}$/;
check("each person gets a random bird handle", birdy.test(handleA) && birdy.test(handleB) && handleA !== handleB, `${handleA} / ${handleB}`);
check("tab title never changes", (await A.title()) === "Brightdesk CRM" && (await B.title()) === "Brightdesk CRM");
await shot(A, "01-chat-empty");

// ---------- reply gate ----------
await A.fill(".finder input.field", handleB);
await A.press(".finder input.field", "Enter");
await A.waitForSelector(".pane.thread .peer-name");
check("first contact shows the knock banner", /first message goes out as a knock/i.test(await A.textContent(".banner")));
check("back button is hidden on desktop", !(await A.isVisible("button[aria-label='Back to chats']")));
await shot(A, "a-knock");
await B.bringToFront();
await A.bringToFront();
const MSG1 = "meet at the old library at 7 — zebra-quokka-9931";
await A.fill("textarea.msg-in", MSG1);
await sleep(400);
await A.click(".key.act");
await A.waitForSelector(".msg.mine .txt");
check("first message is delivered", (await A.textContent(".msg.mine .txt")).includes("zebra-quokka-9931"));
await sleep(300);
check("composer locks until the other person replies", await A.isDisabled("textarea.msg-in"));
check("waiting banner shown", /waiting for/i.test(await A.textContent(".banner")));
await shot(A, "a-waiting");

// B gets a news-style alert, nothing that identifies the sender or the text
await B.bringToFront();
await B.waitForSelector(".news-flash", { timeout: 8000 });
const flash = await B.textContent(".news-flash");
check("incoming message shows as a news headline", flash.length > 12, flash);
check("alert hides sender and message text", !flash.includes(handleA) && !flash.includes("zebra") && !flash.toLowerCase().includes("message"), flash);
await shot(B, "02-news-alert");
await B.waitForSelector(".convo.unread");
check("B sees the request in the list", /wants to chat/i.test(await B.textContent(".convo.unread .convo-sub")));
await B.click(".convo");
await B.waitForSelector(".msg.theirs .txt");
check("B can read it (decrypts)", (await B.textContent(".msg.theirs .txt")).includes("zebra-quokka-9931"));
check("request banner offers Block", /wants to chat/i.test(await B.textContent(".banner")));
await shot(B, "b-request");

// the "server" must only hold ciphertext
const stored = await B.evaluate(() => localStorage.getItem("bd.demo.db") || "");
check("server store contains no plaintext", stored.length > 0 && !stored.includes("zebra-quokka-9931") && !stored.includes("old library"));
check("server store never saw the passphrase", !stored.includes("battery staple"));

await B.fill("textarea.msg-in", "on my way");
await B.press("textarea.msg-in", "Enter");
await B.waitForSelector(".msg.mine .txt");
await A.bringToFront();
await A.waitForFunction(() => { const t = document.querySelector("textarea.msg-in"); return t && !t.disabled; }, null, { polling: 250, timeout: 8000 });
check("chat unlocks for both once a reply arrives", true);
await A.waitForSelector(".msg.theirs .txt");
await A.fill("textarea.msg-in", "bring the blue notebook");
await A.press("textarea.msg-in", "Enter");
await B.bringToFront();
await B.waitForFunction(() => [...document.querySelectorAll(".msg.theirs .txt")].some((e) => e.textContent.includes("blue notebook")), null, { polling: 250, timeout: 8000 });
check("free chat after the first reply", true);

// ---------- voice note ----------
await A.bringToFront();
await A.click(".key.act");
await A.waitForSelector(".deck[data-mode=rec]");
await sleep(1600);
await shot(A, "03-recording");
const recTime = await A.textContent(".rec-time");
check("recording timer runs", recTime !== "0:00", recTime);
await A.click(".key.act");
await A.waitForSelector(".msg.mine.k-voice", { timeout: 8000 });
check("voice note sends and shows a player", (await A.locator(".msg.mine.k-voice .wave i").count()) >= 12);
await B.bringToFront();
await B.waitForSelector(".msg.theirs.k-voice", { timeout: 8000 });
check("voice note arrives on the other side", true);

// ---------- photo: live camera only ----------
await A.bringToFront();
const fileInputs = await A.locator("input[type=file]").count() + await B.locator("input[type=file]").count();
check("no file picker anywhere in the page", fileInputs === 0);
await A.click("button[aria-label='Take a photo']");
await A.waitForSelector(".cam");
await A.waitForFunction(() => { const v = document.querySelector(".cam-video"); return v && v.videoWidth > 0; }, null, { polling: 250, timeout: 10000 });
await shot(A, "04-camera");
await A.click("button[aria-label='Take photo']");
await A.waitForSelector(".cam[data-mode=review]");
await shot(A, "05-camera-review");
check("camera note says live only", /live camera only/i.test(await A.textContent(".cam-note")));
await A.click(".cam-bar.review .key.coral");
await A.waitForSelector(".msg.mine.k-photo .shot", { timeout: 8000 });
check("photo from live camera is sent", true);
const exif = await A.evaluate(() => { const b = window.__shots?.[0]; if (!b) return { jpeg: false, has: true }; let has = false; for (let i = 0; i < b.length - 6; i++) if (b[i] === 0xff && b[i + 1] === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78) has = true; return { jpeg: b[0] === 0xff && b[1] === 0xd8, has }; });
check("photo is a re-encoded JPEG without EXIF", exif.jpeg && !exif.has);
await B.bringToFront();
await B.waitForSelector(".msg.theirs.k-photo .shot-wrap.veiled", { timeout: 8000 });
check("incoming photo is veiled until tapped", true);
await shot(B, "06-photo-veiled");
await B.click(".msg.theirs.k-photo .shot-wrap");
await B.waitForFunction(() => !document.querySelector(".msg.theirs.k-photo .shot-wrap").classList.contains("veiled"), null, { polling: 250 });
check("tap reveals the photo", true);

// ---------- screenshots of the finished thread ----------
await A.bringToFront();
await sleep(500);
await shot(A, "07-thread-desktop");
await A.click("button[aria-label='Chat options']");
await A.waitForSelector("dialog.win[open]");
await sleep(350);
await shot(A, "08a-chat-options");
await A.click("dialog.win .key-label:text('Safety code')");
await A.waitForSelector(".safety-words");
await sleep(350);
await shot(A, "08b-safety-code");
const wordsA = await A.textContent(".safety-words");
check("safety code shows bird words", wordsA.split("·").length >= 3, wordsA);
await A.keyboard.press("Escape");
await sleep(200);
await A.click("button[aria-label='Settings']");
await A.waitForSelector("dialog.win[open]");
await sleep(350);
await shot(A, "08-settings");
await A.keyboard.press("Escape");
await A.setViewportSize({ width: 390, height: 844 });
await sleep(300);
await shot(A, "09-thread-mobile");
await A.click("button[aria-label='Settings']".replace("Settings", "Chat options"));
await A.waitForSelector("dialog.win[open]");
await sleep(350);
await shot(A, "09a-options-mobile");
await A.keyboard.press("Escape");
await A.click("button[aria-label='Take a photo']");
await A.waitForFunction(() => { const v = document.querySelector(".cam-video"); return v && v.videoWidth > 0; }, null, { polling: 250, timeout: 10000 });
await sleep(300);
await shot(A, "09b-camera-mobile");
await A.keyboard.press("Escape");
await A.waitForSelector(".cam", { state: "detached" });
await A.click("button[aria-label='Back to chats']");
await sleep(250);
await shot(A, "10-list-mobile");
await A.setViewportSize({ width: 1440, height: 900 });

// ---------- cover screen + vanish view ----------
const uid = await A.evaluate(() => { for (const k of Object.keys(sessionStorage)) { try { const v = JSON.parse(sessionStorage.getItem(k)); if (v?.userId) return v.userId; } catch { /* ignore */ } } return null; });
await A.evaluate((id) => localStorage.setItem(`bd.set.${id}`, JSON.stringify({ vanishMs: 3000 })), uid);
await sleep(3500); // let the 3-second vanish window pass for everything sent so far
await A.reload();
await A.waitForSelector(".cv", { timeout: 10000 });
check("reopening starts on the CRM cover", await A.isVisible(".cv") && !(await A.isVisible(".roost")));
check("cover has no chat text in the DOM", !(await A.content()).includes("zebra-quokka"));
await shot(A, "11-cover");
await A.setViewportSize({ width: 390, height: 844 });
await sleep(300);
await shot(A, "11b-cover-mobile");
await A.setViewportSize({ width: 1440, height: 900 });
await sleep(200);
await A.keyboard.press("Escape"); await A.keyboard.press("Escape");
await A.waitForSelector(".roost .convo", { timeout: 8000 });
check("Esc twice reveals the chat", await A.isVisible(".roost"));
await A.click(".convo");
await A.waitForSelector(".vanish-chip");
await sleep(400);
check("old messages are hidden from view", (await A.locator(".stream .msg").count()) === 0);
await shot(A, "12-vanish-hidden");
await A.click(".vanish-chip");
await A.waitForSelector("dialog.win[open] input[type=password]");
await A.fill("dialog.win input[type=password]", "wrong passphrase");
await A.press("dialog.win input[type=password]", "Enter");
await sleep(600);
check("peek refuses a wrong passphrase", (await A.locator(".stream .msg").count()) === 0 && await A.locator("dialog.win[open]").count() === 1);
await A.fill("dialog.win input[type=password]", PASS);
await A.press("dialog.win input[type=password]", "Enter");
await A.waitForSelector(".msg.peeked", { timeout: 8000 });
check("correct passphrase peeks at hidden messages", (await A.locator(".msg.peeked").count()) >= 3);
await shot(A, "13-peeking");

await B.bringToFront();
await B.fill("textarea.msg-in", "this one should fade");
await B.press("textarea.msg-in", "Enter");
await A.bringToFront();
await A.waitForFunction(() => [...document.querySelectorAll(".msg.theirs.k-text:not(.peeked) .txt")].some((e) => e.textContent.includes("should fade")), null, { polling: 250, timeout: 8000 });
check("new message appears live", true);
await A.waitForFunction(() => ![...document.querySelectorAll(".msg.theirs.k-text .txt")].some((e) => e.textContent.includes("should fade")), null, { polling: 250, timeout: 9000 });
check("new message fades away after the vanish window", true);

// ---------- hygiene ----------
const csp = problems.filter((p) => /content security policy|refused to/i.test(p));
check("no CSP violations", csp.length === 0, csp.join(" | "));
check("no console errors or page errors", problems.length === 0, problems.join(" | "));

await browser.close(); server.close();
console.log(failed ? `\n${failed} check(s) failed` : "\nall e2e checks passed");
process.exit(failed ? 1 : 0);
