<div align="center">

# Roost

**A private chat that looks like a CRM.**
End-to-end encrypted, vanishes from the screen in minutes, and runs free on GitHub Pages and Supabase.

[![Tests](https://github.com/drsourrabhbairwa/roost/actions/workflows/test.yml/badge.svg)](https://github.com/drsourrabhbairwa/roost/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-5b4fe0.svg)](LICENSE)
![No build step](https://img.shields.io/badge/build%20step-none-3fbf8f.svg)
![Dependencies at runtime](https://img.shields.io/badge/runtime%20dependencies-0-3fbf8f.svg)

<img src="docs/img/chat-desktop.png" alt="Roost: retro handheld chat with a news-style alert and a buzz" width="760">

</div>

Open the site and you see a sales dashboard login. Sign in with an email code and you get a small retro handheld: green LCD, chunky keys, a mic that turns into send. Press **Esc twice** and the chat becomes the dashboard again.

<p align="center">
  <img src="docs/img/crm-signin.png" alt="The Brightdesk CRM sign-in page that Roost shows to everyone" width="380">
  <img src="docs/img/cover.png" alt="The cover screen: a believable CRM dashboard" width="380">
</p>

## Who it is for

People who want a conversation to stay between the two of them. Planning a surprise. Talking to a source. Sharing a device with family. Living somewhere that other people read your phone. Roost does not ask for a phone number, does not show your name, and does not keep your messages on screen.

It is **not** a replacement for Signal. It has not been audited and it is missing forward secrecy. Read [`docs/SECURITY.md`](docs/SECURITY.md) before you trust it with something serious.

## What it does

- **Hidden in plain sight.** A believable CRM sign-in and cover screen. The tab title never changes. Esc twice, or triple-tap the cover logo, swaps between cover and chat.
- **Email code sign-in, bird names.** No password to leak. Everyone gets a random handle like `saffron-hoopoe-472`. That is the only name anyone sees.
- **End-to-end encrypted.** Messages, voice notes and photos are sealed in your browser (ECDH P-256 + AES-256-GCM). The server stores ciphertext.
- **Both sides must speak.** A stranger can send exactly one message. The chat opens only after you reply. The database enforces it, not just the app.
- **Emoji.** A picker in the message box (faces, hands, hearts, birds, food, things, plus your recent ones). Emoji are plain text inside the sealed message, and a message that is only one to three emoji is drawn large. The recent list stays on your device.
- **Buzz.** Call your friend to the chat with a vibration: a tap, a knock, a heartbeat, or a 20-second long buzz. They can tap anywhere to stop it. It works only in a chat you have both replied in, with a 30-second cooldown, so it cannot be used to pester a stranger. Phones that cannot vibrate from a web page (iPhone) get a screen shake and an alert instead.
- **Invite a friend.** One tap shares the site link and your ID.
- **Past messages hide.** Only the last 5 minutes show (you can change it). Older ones can be peeked at for 30 seconds with your passphrase.
- **6 months, then gone.** Messages older than 180 days are hidden at once and deleted daily.
- **Camera only.** Photos come from the live camera. There is no gallery or file picker anywhere.
- **Alerts look like news.** A new message shows up as a headline with no name and no text. The topic tells you who it is.
- **Free to run.** Static files plus a free Supabase project. No framework, no build step, no third-party requests at runtime.

<p align="center">
  <img src="docs/img/buzz-menu.png" alt="Buzz menu: Tap, Knock, Heartbeat and a 20 second Long buzz" width="300">
  <img src="docs/img/list-mobile.png" alt="Roost on a phone" width="220">
</p>

## Try it now (demo mode)

Demo mode needs no account. Everything stays in your browser: two tabs are two people, and the sign-in code is shown on screen.

```bash
git clone <your-fork> roost && cd roost
python3 -m http.server 8000      # or: npx serve
```

Open <http://localhost:8000> in two tabs, sign in as two different emails, copy one bird handle into the other tab's "Find a handle" box, and chat.

Demo mode is **not secure** (the code is on screen, and the "server" is localStorage). Use it to look around only.

## Go live (about 15 minutes)

You need a free [Supabase](https://supabase.com) project and a GitHub account.

1. **Create the project.** New project, any region near your users. Save the database password somewhere safe.
2. **Run the schema.** SQL Editor, paste all of [`supabase/schema.sql`](supabase/schema.sql), Run. It is safe to run again. It creates the tables, row-level security, the reply gate, the 180-day purge job and the Realtime publication.
3. **Email codes.** Authentication, Email Templates. Edit **both** "Confirm signup" (new people) and "Magic Link" (returning people) so the body contains the code:
   ```html
   <p>Your Brightdesk sign-in code is <strong>{{ .Token }}</strong></p>
   ```
   Then Authentication, Providers, Email: keep the email provider on and set **Email OTP Expiration to 600** seconds (the app tells people the code lasts 10 minutes).
4. **Real email delivery.** Supabase's built-in sender is for testing: it only delivers to your own team's addresses and has a very low hourly limit. For anyone else, set up a custom SMTP server (Authentication, SMTP Settings). Resend, Brevo and Amazon SES work. A new custom SMTP setup starts at 30 emails per hour; raise it under Authentication, Rate Limits.
5. **Keys.** Project Settings, API. Copy the project URL and the **anon** key. For GitHub Pages, add them as repository **Variables** named `SUPABASE_URL` and `SUPABASE_ANON_KEY` (Settings, Secrets and variables, Actions, Variables); the deploy workflow writes them into the published site, so the repository never contains them. For any other host, paste them into [`config.js`](config.js). The anon key is public by design. Never use the `service_role` key anywhere in a website.
6. **Cron.** The schema turns on `pg_cron` for the daily purge. If your plan does not allow it, enable it under Database, Extensions and run the schema again. Until then old messages stay hidden by row-level security but are not physically deleted. The schema also adds `messages` to the `supabase_realtime` publication.
7. **Deploy.** Push to GitHub, then Settings, Pages, Source: **GitHub Actions**. The included workflow publishes the site on every push to `main`. Cloudflare Pages and Netlify work too: publish the repo root, no build command, and edit `config.js`.

The same two variables let the `keepalive` workflow stop the free project pausing after a week of silence.

**Free plan limits to know about** ([Supabase pricing](https://supabase.com/pricing)): 500 MB database, 50,000 monthly active users, 5 GB egress, and a pause after one week of inactivity. Photos are the heaviest thing in a chat, so a busy site will outgrow 500 MB. The Pro plan starts at $25 a month.

### Make it look like nothing

- Name the repository and the site something dull (`crm-notes`, `brightdesk-demo`). The repository name is part of the public URL.
- Edit `cover.brand` and `cover.product` in `config.js`, and `name` in `manifest.webmanifest`, so the browser tab, the home-screen icon and the sign-in page agree.
- On a phone, use "Add to Home Screen". It installs with the CRM name and icon.
- Settings, "Cover the screen when I leave this tab" hides the chat the moment you switch apps.

## How it works

```
index.html ── main.js ──┬─ signin.js   email code, passphrase, bird handle
                        ├─ chat.js     list, thread, voice, camera, news alerts, vanish view
                        └─ cover.js    the fake CRM dashboard
js/crypto.js     identity keys, key wrapping, per-chat keys, seal / open
js/backend/      supabase.js (live) and demo.js (in-browser), same interface
supabase/schema.sql   tables, RLS, reply gate, purge job
```

- Each person has an ECDH P-256 key pair made in the browser. The private key is wrapped with your passphrase (PBKDF2-SHA256, 600,000 rounds, AES-GCM) and the wrapped copy is stored on the server so you can sign in on a new device. The unwrapped key lives on your device as a non-extractable key.
- Each chat has its own AES-256-GCM key derived from the two public keys with HKDF. The sender and recipient are bound into every message, so a message cannot be replayed in the other direction.
- Every chat has a **safety code** (four bird names plus hex). Read it to each other on a call. If the words match, no one is in the middle. If a contact's key ever changes, the chat locks until you compare codes again.
- The server can see your email, your handle, who talks to whom, when, and how big each message is. It cannot see what is said.

Read [`docs/SECURITY.md`](docs/SECURITY.md) for what Roost does and does not protect against. Please read it before you trust Roost with anything that matters.

## Known limits

- **Buzz needs the app open.** It vibrates the phone while Roost is open or in a background tab, on Android. There is no push to a closed app yet.
- **No closed-app push.** Alerts appear while Roost is open or in a background tab. Alerts with the app fully closed need Web Push and a small server function, which this version does not include.
- **No forward secrecy.** Keys are long-lived. Someone who gets your passphrase and a copy of the ciphertext can read old messages.
- **Hiding is not deleting.** The 5-minute view is on your screen only. The server keeps ciphertext for up to 6 months unless you use "Clear chat". The other person can always screenshot.
- **A weak passphrase is the weak point.** The wrapped key sits on the server, so a short passphrase can be guessed offline. The sign-up form requires 12 or more characters; use a few random words.
- **Public sign-up needs abuse controls.** Supabase supports CAPTCHA for sign-in codes (Authentication, Attack Protection), and it is the main defence against people using your site to spam email addresses. This version does not ship the CAPTCHA widget.
- **Static hosting means trusting the host.** Whoever controls the site can change the JavaScript. Host it yourself and pin your own deployment.

## Support Roost

Roost is free and has no ads. If it is useful to you, the **Sponsor** button at the top of this page (and Settings, **Support Roost**, on a site that has it switched on) helps pay for hosting and the time to keep it safe. Nothing is required.

## Help wanted

Good first contributions, from small to large:

- Hindi and other Indian-language UI strings.
- A CAPTCHA widget on the sign-in step (Supabase supports it server-side).
- Web Push so alerts and buzzes reach a closed app (a small Supabase Edge Function plus the service worker).
- A ratchet for forward secrecy.
- An independent review of `js/crypto.js` and `supabase/schema.sql`.

See [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Develop

```bash
npm install
npm test        # crypto tests + the SQL schema, run against a real Postgres (PGlite)
npm run e2e     # headless Chrome: two people, reply gate, voice, camera, alerts, vanish, cover
```

The end-to-end test needs Chrome. Set `CHROME_PATH` if it is not at `/usr/bin/google-chrome`, and `SHOTS=./shots` to save screenshots.

## License

MIT. Fonts are SIL OFL 1.1. See [LICENSE](LICENSE).
