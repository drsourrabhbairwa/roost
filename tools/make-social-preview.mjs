// Renders tools/social-preview.html to docs/social-preview.png (1280x640, GitHub's recommended size).
//   npm run social      (needs Chrome; set CHROME_PATH if it is not at /usr/bin/google-chrome)
// Then upload it at: repo Settings -> General -> Social preview.
import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";

const html = fileURLToPath(new URL("./social-preview.html", import.meta.url));
const out = fileURLToPath(new URL("../docs/social-preview.png", import.meta.url));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 640 } });
await page.goto("file://" + html);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: out });
await browser.close();
console.log("wrote", out);
