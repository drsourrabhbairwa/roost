# Roost

A private messenger that looks like a boring CRM login page.

- **Hidden in plain sight.** The sign-in page and the cover screen are a believable CRM ("Brightdesk"). Press **Esc twice** (or triple-tap the logo on the cover) to swap between the cover and the chat. The tab title never changes.
- **Sign in with an email code.** No password to leak. Everyone gets a random **bird handle** (`saffron-hoopoe-472`) and that is the only name anyone else sees.
- **End-to-end encrypted.** Messages, voice notes and photos are sealed in your browser (ECDH P-256 + AES-256-GCM). The server stores ciphertext.
- **Both sides must speak.** A stranger can send exactly **one** message. The chat opens only after you reply. Enforced by the database, not just the app.
- **Past messages hide.** Only the last 5 minutes are shown (configurable). Older ones can be peeked at for 30 seconds with your passphrase.
- **6 months, then gone.** The server hides messages older than 180 days at once and deletes them daily.
- **Camera only.** Photos come from the live camera. There is no gallery or file picker anywhere in the app.
- **Alerts look like news.** A new message appears as a headline ("Markets: Small-cap index trims early gains") with no name and no text. The topic tells you who it is.
- **Retro handheld UI.** Indigo plastic, green LCD, chunky 3D keys, a mic key that flips into send, pixel-art birds.
- **Free to run.** Static files on GitHub Pages plus a free Supabase project. No build step, no framework, no third-party requests at runtime.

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
5. **Keys.** Project Settings, API. Copy the project URL and the **anon / publishable** key into [`config.js`](config.js). The anon key is public by design. Never put the `service_role` key anywhere in this repo.
6. **Cron.** The schema turns on `pg_cron` for the daily purge. If your plan does not allow it, enable it under Database, Extensions and run the schema again. Until then old messages stay hidden by row-level security but are not physically deleted. The schema also adds `messages` to the `supabase_realtime` publication.
7. **Deploy.** Push to GitHub, then Settings, Pages, Source: **GitHub Actions**. The included workflow publishes the site on every push to `main`. Cloudflare Pages and Netlify work too: publish the repo root, no build command.

Optional: add `SUPABASE_URL` and `SUPABASE_ANON_KEY` as repository secrets and the `keepalive` workflow will stop the free project pausing after a week of silence.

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

- **No closed-app push.** Alerts appear while Roost is open or in a background tab. Alerts with the app fully closed need Web Push and a small server function, which this version does not include.
- **No forward secrecy.** Keys are long-lived. Someone who gets your passphrase and a copy of the ciphertext can read old messages.
- **Hiding is not deleting.** The 5-minute view is on your screen only. The server keeps ciphertext for up to 6 months unless you use "Clear chat". The other person can always screenshot.
- **A weak passphrase is the weak point.** The wrapped key sits on the server, so a short passphrase can be guessed offline. The sign-up form requires 12 or more characters; use a few random words.
- **Public sign-up needs abuse controls.** Supabase supports CAPTCHA for sign-in codes (Authentication, Attack Protection), and it is the main defence against people using your site to spam email addresses. This version does not ship the CAPTCHA widget.
- **Static hosting means trusting the host.** Whoever controls the site can change the JavaScript. Host it yourself and pin your own deployment.

## Develop

```bash
npm install
npm test        # crypto tests + the SQL schema, run against a real Postgres (PGlite)
npm run e2e     # headless Chrome: two people, reply gate, voice, camera, alerts, vanish, cover
```

The end-to-end test needs Chrome. Set `CHROME_PATH` if it is not at `/usr/bin/google-chrome`, and `SHOTS=./shots` to save screenshots.

## License

MIT. Fonts are SIL OFL 1.1. See [LICENSE](LICENSE).
