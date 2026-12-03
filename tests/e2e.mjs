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
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["camera", "microphone", "clipboard-read", "clipboard-write"] });
await ctx.addInitScript(() => {
  // test hook: remember the bytes of every canvas-encoded photo so we can inspect them
  window.__shots = [];
  // test hook: headless Chrome has no motor, so record what the app asks the phone to do
  window.__vib = [];
  navigator.vibrate = (p) => { window.__vib.push(p); return true; };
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
await A.waitForSelector(".roost .me-card");
await sleep(1200);                      // let the power-on animation finish before the screenshot
await shot(A, "01-chat-empty");
await A.setViewportSize({ width: 390, height: 844 });
await sleep(300);
await shot(A, "01b-chat-empty-mobile");
await A.setViewportSize({ width: 1440, height: 900 });
await sleep(200);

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
check("buzz is locked until you have both replied", await A.isDisabled(".key.buzz-key"));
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

// ---------- emoji picker ----------
await B.bringToFront();
check("emoji button is in the composer", (await B.locator(".key.emoji-key").count()) === 1 && !(await B.isDisabled(".key.emoji-key")));
await B.click(".key.emoji-key");
await B.waitForSelector(".emoji:not([hidden]) .emoji-btn");
check("emoji panel opens with categories", (await B.locator(".emoji-tab").count()) >= 5 && (await B.locator(".emoji-btn").count()) >= 24);
await B.fill("textarea.msg-in", "thanks ");
await B.click(".emoji-btn >> nth=0");
const withEmoji = await B.inputValue("textarea.msg-in");
check("tapping an emoji drops it into the message", withEmoji.startsWith("thanks ") && [...withEmoji].length > 7, withEmoji);
await shot(B, "13-emoji-panel");
await B.click(".emoji-tab >> nth=2");
await B.fill("textarea.msg-in", "");
await B.click(".emoji-btn >> nth=0");
await B.click(".key.act");
await B.waitForFunction(() => document.querySelector(".msg.mine .txt.big"), null, { polling: 250, timeout: 8000 });
check("an emoji-only message is drawn large", true);
await A.bringToFront();
await A.waitForFunction(() => document.querySelector(".msg.theirs .txt.big"), null, { polling: 250, timeout: 8000 });
check("the other person receives the emoji intact", ((await A.textContent(".msg.theirs .txt.big")) || "").trim().length > 0);
await B.bringToFront();
await B.click(".key.emoji-key");
check("emoji panel closes again", (await B.locator(".emoji:not([hidden])").count()) === 0);
const recents = await B.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith("bd.set.")).map(([, v]) => JSON.parse(v).recentEmoji || []).flat().length);
check("recent emoji are remembered on this device", recents >= 2, String(recents));

// ---------- buzz (vibration nudge) ----------
await A.bringToFront();
check("buzz unlocks once the chat is open", !(await A.isDisabled(".key.buzz-key")));
await A.click(".key.buzz-key");
await A.waitForSelector("dialog.win[open] .buzz-row");
check("buzz menu offers four patterns incl. a 20 s long buzz", (await A.locator("dialog.win[open] .buzz-row").count()) === 4 && /20 seconds/i.test(await A.textContent("dialog.win[open]")));
await shot(A, "14-buzz-menu");
await A.click("dialog.win[open] .key:has-text('Long buzz')");
await A.waitForSelector(".msg.mine.k-buzz");
check("buzz shows in your own thread", /You buzzed · Long buzz/.test(await A.textContent(".msg.mine.k-buzz")));
await B.bringToFront();
await B.waitForFunction(() => window.__vib.length > 0, null, { polling: 250, timeout: 8000 });
const vib = await B.evaluate(() => window.__vib[0]);
check("friend's phone is asked to vibrate for about 20 s", Array.isArray(vib) && vib.reduce((a, b) => a + b, 0) >= 19000 && vib.reduce((a, b) => a + b, 0) <= 20500 && Math.max(...vib) <= 10000, JSON.stringify(vib));
await B.waitForSelector(".buzz-stop");
check("receiver sees a stop hint", /tap anywhere to stop/i.test(await B.textContent(".buzz-stop")));
check("receiver's thread shows the buzz", /Buzz · Long buzz/.test(await B.textContent(".msg.theirs.k-buzz")));
await shot(B, "15-buzz-received");
await B.mouse.click(700, 450);
await B.waitForFunction(() => window.__vib.at(-1) === 0, null, { polling: 100, timeout: 3000 });
check("tapping anywhere stops the vibration", (await B.locator(".buzz-stop").count()) === 0);
await A.bringToFront();
await A.click(".key.buzz-key");
await sleep(400);
check("a second buzz right away is refused (30 s cooldown)", (await A.locator(".msg.mine.k-buzz").count()) === 1 && (await A.locator("dialog.win[open]").count()) === 0);
const stored2 = await A.evaluate(() => localStorage.getItem("bd.demo.db") || "");
check("server cannot see which buzz pattern was sent", !stored2.includes('"p":"long"') && !stored2.includes("Long buzz"));

// ---------- invite a friend + optional donation screen ----------
await A.bringToFront();
await A.click("button[aria-label='Settings']");
await A.waitForSelector("dialog.win[open]");
check("no donation screen until donate links are configured", !(await A.textContent("dialog.win[open]")).includes("Support Roost"));
await A.click("dialog.win[open] .key:has-text('Invite a friend')");
await sleep(400);
const invite = await A.evaluate(() => navigator.clipboard.readText());
check("invite text has the site link and your ID, nothing else private", invite.includes(handleA) && /^Open https?:\/\//.test(invite) && !invite.includes("example.com"), invite);
await A.keyboard.press("Escape");
await sleep(300);
const C = await ctx.newPage(); watch(C, "C");
await C.route("**/config.js", async (route) => {
  const body = (await (await route.fetch()).text()).replace('upi: ""', 'upi: "sourabh@okbank"').replace('kofi: ""', 'kofi: "https://ko-fi.com/roosttest"').replace('sponsors: ""', 'sponsors: "javascript:alert(1)"');
  await route.fulfill({ contentType: "text/javascript", body });
});
await signUp(C, "cara@example.com", "c");
await C.click("button[aria-label='Settings']");
await C.click("dialog.win[open] .key:has-text('Support Roost')");
await C.waitForSelector("dialog.win[open] .support");
const supportText = await C.textContent("dialog.win[open] .support");
const hrefs = await C.$$eval("dialog.win[open] .support a", (as) => as.map((a) => a.getAttribute("href")));
check("donation screen shows UPI and Ko-fi when configured", supportText.includes("sourabh@okbank") && supportText.includes("ko-fi.com/roosttest"));
check("donation links are https or upi only, and open safely", hrefs.length === 2 && hrefs.every((u) => u.startsWith("https://") || u.startsWith("upi://")) && !hrefs.some((u) => u.startsWith("javascript")), hrefs.join(" "));
await shot(C, "16-support");
await C.close();
await A.bringToFront();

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
