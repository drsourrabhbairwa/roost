// Boot + routing: sign-in -> chat <-> cover.
import { CONFIG } from "../config.js";
import { createBackend } from "./backend/index.js";
import { keystore } from "./keystore.js";
import { mountSignIn } from "./ui/signin.js";
import { mountChat } from "./ui/chat.js";
import { mountCover } from "./ui/cover.js";
import { h, toast } from "./ui/dom.js";

const app = document.getElementById("app");
const coverRoot = document.getElementById("cover");
let backend, chat = null, swReg = null, user = null, covered = false, coverView = null;

async function registerWorker() {
  if (!("serviceWorker" in navigator)) return;
  try { swReg = await navigator.serviceWorker.register("sw.js"); } catch { /* alerts fall back to in-app only */ }
}

async function start() {
  try { backend = await createBackend(); }
  catch (e) { console.error(e); app.replaceChildren(h("p", { class: "boot-err" }, "This workspace can't be reached right now.")); return; }
  registerWorker();
  if (backend.mode === "demo") document.body.dataset.demo = "1";

  const session = await backend.auth.getSession();
  if (session) {
    let profile = null;
    try { profile = await backend.profiles.getMine(); } catch { /* offline: fall through to sign-in */ }
    const rec = profile ? await keystore.load(session.userId).catch(() => null) : null;
    if (profile && rec && rec.publicJwk.x === profile.publicJwk.x && rec.publicJwk.y === profile.publicJwk.y) {
      const prefs = JSON.parse(localStorage.getItem(`bd.set.${session.userId}`) || "{}");
      return enterChat({ session, profile, identity: rec }, { startCovered: prefs.startCover !== false });
    }
  }
  signIn(session);
}

async function signIn(session = null, notice = "") {
  const result = await mountSignIn(app, { backend, session, notice });
  enterChat(result, { startCovered: false });
}

function enterChat(result, { startCovered }) {
  user = result;
  chat = mountChat(app, { backend, ...result, swReg, onCover: cover, onReveal: reveal, onSignOut: signOut });
  if (startCovered) cover();
}

function cover() {
  if (covered || !chat) return;
  covered = true;
  chat.hide();
  app.hidden = true; coverRoot.hidden = false;
  coverView = mountCover(coverRoot, { onReveal: reveal });
}

function reveal() {
  if (!covered) return;
  covered = false;
  coverView?.destroy(); coverView = null;
  coverRoot.hidden = true; app.hidden = false;
  chat.show();
}

async function signOut({ forget = false, erased = false } = {}) {
  const id = user?.session.userId;
  chat?.destroy(); chat = null;
  try { await backend.auth.signOut(); } catch { /* already gone */ }
  if (forget && id) { try { await keystore.remove(id); } catch { /* ignore */ } }
  covered = false; coverRoot.hidden = true; app.hidden = false;
  signIn(null, erased ? "Your account was erased." : forget ? "This device was cleared. Sign in again to continue." : "");
}

// Boss key: press Esc twice quickly to swap between chat and cover.
let lastEsc = 0;
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !chat) return;
  if (document.querySelector(".cam, dialog[open]")) return;
  const now = Date.now();
  if (now - lastEsc < 600) { lastEsc = 0; covered ? reveal() : cover(); } else lastEsc = now;
});

start();
