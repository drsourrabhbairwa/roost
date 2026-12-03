// The sign-in flow. It looks like an ordinary CRM login on purpose.
//   email -> code -> (new account) workspace passphrase + ID  |  (new device) passphrase
import { CONFIG } from "../../config.js";
import { h, $, wait } from "./dom.js";
import { makeHandle } from "../birds.js";
import { generateIdentity, importPrivate, wrapPrivateKey, unwrapPrivateKey } from "../crypto.js";
import { keystore } from "../keystore.js";

const MIN_PASS = 12;

export const brandMark = (size = 28) =>
  `<svg class="brand-mark" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#2f55d4"/><path d="M8 20a8 8 0 0 1 16 0" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/><path d="M6.5 24.5h19" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/><circle cx="16" cy="9.5" r="2" fill="#bcd0ff"/></svg>`;

function strength(p) {
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  if (p.length < MIN_PASS) return { level: 0, text: `At least ${MIN_PASS} characters` };
  if (p.length >= 20 || (p.length >= 14 && classes >= 3)) return { level: 3, text: "Strong" };
  if (classes >= 2) return { level: 2, text: "Good" };
  return { level: 1, text: "Add words or numbers to strengthen it" };
}

const maskEmail = (e) => e.replace(/^(.).*(@.*)$/, (_, a, d) => `${a}${"•".repeat(5)}${d}`);

/** Resolves with { session, profile, identity } once the user is fully signed in. */
export function mountSignIn(root, { backend, session = null, notice = "" }) {
  return new Promise((resolve) => {
    document.body.dataset.view = "signin";
    root.replaceChildren();

    const card = h("div", { class: "auth-card" });
    const hero = h("section", { class: "auth-hero", "aria-hidden": "true" });
    hero.innerHTML = `
      <div class="hero-top"><span class="brand-lockup">${brandMark(30)}<span>${CONFIG.cover.brand}</span></span></div>
      <div class="hero-copy"><h2>Every deal in one clear view.</h2><p>Pipeline, contacts and follow-ups for teams that sell.</p></div>
      <div class="hero-card">
        <div class="hc-head"><b>Pipeline</b><span>This quarter</span></div>
        <div class="hc-cols">
          <div><i>Qualified</i><u style="--w:78%"></u><u style="--w:54%"></u><u style="--w:66%"></u></div>
          <div><i>Proposal</i><u style="--w:62%"></u><u style="--w:80%"></u></div>
          <div><i>Negotiation</i><u style="--w:48%"></u><u class="hot" style="--w:72%"></u></div>
          <div><i>Won</i><u class="won" style="--w:90%"></u><u class="won" style="--w:58%"></u></div>
        </div>
        <div class="hc-foot"><span>Forecast</span><b>$1.24M</b><em>+12.4% vs last quarter</em></div>
      </div>`;
    root.append(h("main", { class: "auth" }, hero, h("section", { class: "auth-panel" }, card, h("p", { class: "auth-legal" }, `© ${new Date().getFullYear()} ${CONFIG.cover.brand}`))));

    const brandRow = () => h("div", { class: "card-brand", html: `${brandMark(30)}<span>${CONFIG.cover.brand}</span>` });
    const errBox = h("p", { class: "form-error", role: "alert" });
    const showError = (m) => { errBox.textContent = m || ""; };
    const busy = (btn, on, text) => { btn.disabled = on; btn.dataset.label ??= btn.textContent; btn.textContent = on ? text : btn.dataset.label; };

    const field = (label, input, hint) => h("label", { class: "field-row" }, h("span", { class: "field-label" }, label), input, hint ? h("span", { class: "field-hint" }, hint) : null);
    const primary = (text, onClick, type = "submit") => h("button", { type, class: "btn-primary", onclick: onClick }, text);
    const linkBtn = (text, onClick) => h("button", { type: "button", class: "btn-link", onclick: onClick }, text);
    const setStep = (...nodes) => { card.replaceChildren(brandRow(), ...nodes.filter(Boolean), errBox); showError(""); };

    // ---------- step 1: email ----------
    function stepEmail(prefill = "") {
      const input = h("input", { class: "input", type: "email", name: "email", autocomplete: "email", inputmode: "email", placeholder: "you@company.com", value: prefill, required: true, autofocus: true });
      const btn = primary("Continue", null);
      const form = h("form", { class: "auth-form", novalidate: true, onsubmit: async (e) => {
        e.preventDefault();
        const email = input.value.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return showError("Enter a valid work email address.");
        busy(btn, true, "Sending code…"); showError("");
        try {
          const r = await backend.auth.sendCode(email);
          stepCode(email, r.demoCode);
        } catch (err) {
          showError(err.code === "rate_limited" ? "Too many attempts. Wait a minute and try again." : "We couldn't send the code. Check your connection and try again.");
          busy(btn, false);
        }
      } }, field("Work email", input), btn);
      setStep(h("h1", {}, `Sign in to ${CONFIG.cover.brand}`), h("p", { class: "lede" }, "Use your work email. We'll send a one-time code, so there's no password to remember."), notice ? h("p", { class: "form-note" }, notice) : null, form);
      input.focus();
    }

    // ---------- step 2: code ----------
    function stepCode(email, demoCode) {
      const input = h("input", { class: "input code", type: "text", name: "code", inputmode: "numeric", autocomplete: "one-time-code", pattern: "[0-9]*", maxlength: "10", placeholder: "000000", "aria-label": "6-digit code", required: true });
      const btn = primary("Verify", null);
      const resend = linkBtn("Resend code", async () => {
        resend.disabled = true;
        try { const r = await backend.auth.sendCode(email); if (r.demoCode) demo.textContent = `Demo mode: your code is ${r.demoCode}`; showError(""); }
        catch { showError("Please wait a minute before requesting another code."); }
        let s = 30; const iv = setInterval(() => { resend.textContent = s > 0 ? `Resend in ${s--}s` : "Resend code"; if (s < 0) { clearInterval(iv); resend.disabled = false; } }, 1000);
      });
      const demo = h("p", { class: "demo-chip" }, demoCode ? `Demo mode: your code is ${demoCode}` : null);
      const form = h("form", { class: "auth-form", novalidate: true, onsubmit: async (e) => {
        e.preventDefault();
        const code = input.value.replace(/\s/g, "");
        if (code.length < 6) return showError("Enter the code from your email.");
        busy(btn, true, "Checking…"); showError("");
        try {
          const s = await backend.auth.verifyCode(email, code);
          await afterAuth(s);
        } catch (err) {
          showError(err.code === "rate_limited" ? "Too many attempts. Wait a minute and try again." : "That code isn't right, or it has expired.");
          busy(btn, false);
        }
      } }, field("Verification code", input), btn);
      setStep(h("h1", {}, "Check your email"), h("p", { class: "lede" }, `We sent a code to ${maskEmail(email)}. It expires in 10 minutes.`), demo.textContent ? demo : null, form, h("div", { class: "form-links" }, linkBtn("Use a different email", () => stepEmail(email)), resend));
      input.focus();
    }

    // ---------- after the email is verified ----------
    async function afterAuth(s) {
      session = s;
      let profile = null;
      try { profile = await backend.profiles.getMine(); } catch { /* fall through to new account */ }
      profile ? stepUnlock(profile) : stepCreate();
    }

    // ---------- step 3a: new account ----------
    function stepCreate() {
      let handle = makeHandle();
      const handleEl = h("output", { class: "handle-out", "aria-live": "polite" }, handle);
      const shuffle = h("button", { type: "button", class: "btn-ghost", onclick: () => { handle = makeHandle(); handleEl.textContent = handle; } }, "Shuffle");
      const p1 = h("input", { class: "input", type: "password", name: "new-pass", autocomplete: "new-password", placeholder: `At least ${MIN_PASS} characters`, required: true });
      const p2 = h("input", { class: "input", type: "password", name: "confirm-pass", autocomplete: "new-password", placeholder: "Repeat passphrase", required: true });
      const meter = h("div", { class: "meter", "aria-hidden": "true" }, h("i"), h("i"), h("i"));
      const meterText = h("span", { class: "field-hint" }, `At least ${MIN_PASS} characters`);
      p1.addEventListener("input", () => { const s = strength(p1.value); meter.dataset.level = s.level; meterText.textContent = s.text; });
      const btn = primary("Create workspace", null);
      const form = h("form", { class: "auth-form", novalidate: true, onsubmit: async (e) => {
        e.preventDefault();
        if (p1.value.length < MIN_PASS) return showError(`Use at least ${MIN_PASS} characters.`);
        if (p1.value !== p2.value) return showError("The two passphrases don't match.");
        busy(btn, true, "Securing your workspace…"); showError("");
        try { finish(await enroll(handle, p1.value)); }
        catch (err) { console.error(err); showError("Something went wrong while creating your workspace. Try again."); busy(btn, false); }
      } },
        h("div", { class: "field-row" }, h("span", { class: "field-label" }, "Your workspace ID"), h("div", { class: "handle-row" }, handleEl, shuffle), h("span", { class: "field-hint" }, "This is the only name other people see. Share it with whoever you want to reach you.")),
        field("Workspace passphrase", p1, null), meter, meterText, field("Confirm passphrase", p2),
        btn);
      const details = h("details", { class: "fine-print" }, h("summary", {}, "How your data is handled"),
        h("ul", {},
          h("li", {}, "Everything you send is encrypted on your device. We can't read it."),
          h("li", {}, "Your passphrase can't be reset. If you lose it, old messages can't be recovered."),
          h("li", {}, "Messages are deleted from our servers after 6 months."),
          h("li", {}, "We can see your email and which workspace IDs talk to each other, but not what is said.")));
      setStep(h("h1", {}, "Create your passphrase"), h("p", { class: "lede" }, "It locks your data on this device before anything is saved. We can't reset it, so keep it somewhere safe."), form, details);
      p1.focus();
    }

    // ---------- step 3b: existing account on a new device ----------
    function stepUnlock(profile) {
      const p = h("input", { class: "input", type: "password", name: "pass", autocomplete: "current-password", placeholder: "Workspace passphrase", required: true });
      const btn = primary("Unlock", null);
      const form = h("form", { class: "auth-form", novalidate: true, onsubmit: async (e) => {
        e.preventDefault();
        if (!p.value) return showError("Enter your workspace passphrase.");
        busy(btn, true, "Unlocking…"); showError("");
        try { finish(await restore(profile, p.value)); }
        catch (err) { showError(err.message === "bad-passphrase" ? "That passphrase doesn't unlock this workspace." : "Couldn't unlock the workspace. Try again."); busy(btn, false); }
      } }, field("Workspace passphrase", p), btn);
      const forgot = linkBtn("I forgot my passphrase", () => stepReset(profile));
      setStep(h("h1", {}, "Welcome back"), h("p", { class: "lede" }, "Enter your workspace passphrase to unlock this device."), form, h("div", { class: "form-links" }, forgot, linkBtn("Use a different email", () => { backend.auth.signOut(); stepEmail(); })));
      p.focus();
    }

    // ---------- forgot passphrase: start fresh keys ----------
    function stepReset(profile) {
      const p1 = h("input", { class: "input", type: "password", autocomplete: "new-password", placeholder: `At least ${MIN_PASS} characters`, required: true });
      const p2 = h("input", { class: "input", type: "password", autocomplete: "new-password", placeholder: "Repeat passphrase", required: true });
      const btn = primary("Reset and continue", null);
      const form = h("form", { class: "auth-form", novalidate: true, onsubmit: async (e) => {
        e.preventDefault();
        if (p1.value.length < MIN_PASS) return showError(`Use at least ${MIN_PASS} characters.`);
        if (p1.value !== p2.value) return showError("The two passphrases don't match.");
        busy(btn, true, "Resetting…");
        try { finish(await resetKeys(profile, p1.value)); } catch { showError("Couldn't reset. Try again."); busy(btn, false); }
      } }, field("New passphrase", p1), field("Confirm passphrase", p2), btn);
      setStep(h("h1", {}, "Start with a new passphrase"), h("p", { class: "lede" }, "A passphrase can't be recovered, so this creates new keys. Earlier messages will stay unreadable, and your contacts will see a safety-code change."), form, h("div", { class: "form-links" }, linkBtn("Back", () => stepUnlock(profile))));
      p1.focus();
    }

    // ---------- key work ----------
    async function enroll(handle, pass) {
      const { publicJwk, privateJwk } = await generateIdentity();
      const wrapped = await wrapPrivateKey(privateJwk, pass);
      let name = handle, profile = null;
      for (let i = 0; i < 8 && !profile; i++) {
        try { profile = await backend.profiles.create({ username: name, publicJwk, wrapped }); }
        catch (e) { if (e.code === "username_taken") name = makeHandle(); else if (e.code === "profile_exists") throw e; else throw e; }
      }
      if (!profile) throw new Error("no-handle");
      return persist(profile, publicJwk, await importPrivate(privateJwk));
    }

    async function restore(profile, pass) {
      const jwk = await unwrapPrivateKey(profile.wrapped, pass);
      if (jwk.x !== profile.publicJwk.x || jwk.y !== profile.publicJwk.y) throw new Error("bad-passphrase");
      return persist(profile, profile.publicJwk, await importPrivate(jwk));
    }

    async function resetKeys(profile, pass) {
      const { publicJwk, privateJwk } = await generateIdentity();
      const wrapped = await wrapPrivateKey(privateJwk, pass);
      await backend.profiles.setKeys({ publicJwk, wrapped });
      return persist({ ...profile, publicJwk, wrapped }, publicJwk, await importPrivate(privateJwk));
    }

    async function persist(profile, publicJwk, privateKey) {
      await keystore.save(session.userId, { privateKey, publicJwk });
      return { session, profile, identity: { privateKey, publicJwk } };
    }

    function finish(result) { resolve(result); }

    // ---------- entry point ----------
    if (session) afterAuth(session); else stepEmail();
  });
}
