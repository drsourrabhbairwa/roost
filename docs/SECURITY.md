# Security notes

Roost is a hobby-grade, open-source messenger. It uses standard browser cryptography, but it has **not been audited**. Treat it like a locked diary, not like a bunker. This page says what it does, and where it stops.

## What the server sees and stores

| Stored on the server | Visible to whoever runs the database |
| --- | --- |
| Your email address | Yes |
| Your bird handle | Yes |
| Your public key | Yes |
| Your private key, **wrapped with your passphrase** | Yes, but unreadable without the passphrase |
| Who messaged whom, when, how large the message was, and whether it was a buzz or an ordinary message | Yes |
| Message, voice note and photo contents | **No.** Ciphertext only |

The server never receives your passphrase or your unwrapped private key.

## Cryptography

- **Identity:** ECDH P-256 key pair per account, created in the browser (Web Crypto).
- **Key at rest on the server:** the private key is wrapped with AES-256-GCM using a key from PBKDF2-SHA256 (600,000 iterations, random salt) over your passphrase. This lets you sign in on a new device with email code plus passphrase.
- **Key on your device:** stored in IndexedDB as a non-extractable `CryptoKey`.
- **Per-chat key:** ECDH shared secret, then HKDF-SHA256, then an AES-256-GCM key. The same key is derived on both sides.
- **Each message:** a fresh 96-bit random nonce, and the sender and recipient ids as authenticated data, so a ciphertext cannot be re-labelled or reflected back at its sender.
- **Safety code:** SHA-256 over the two public keys (sorted), shown as four bird names and hex. Keys are pinned on first sight (trust on first use). If a contact's key changes, the chat locks until you compare codes.

## What Roost protects against

- A curious database admin, a leaked database backup, or a network observer reading your messages, photos or voice notes.
- Buzz abuse. A buzz is refused unless the chat is already open for both people, at most one every 30 seconds and 20 an hour per person, and the database enforces it. Your phone also ignores a second buzz from the same person within 10 seconds, only vibrates for one of four fixed patterns (so a modified client cannot make it buzz for longer than 20 seconds), and any touch stops a long one. You can switch vibration off in Settings. Only the pattern name is sent, encrypted; the server sees that it was a buzz, not which one.
- Strangers flooding you. The database refuses a second message from someone you have not replied to, and refuses all messages from someone you blocked. One account can open at most 20 new chats per day.
- Someone glancing at your screen. Old messages leave the screen after 5 minutes (you choose), a cover screen replaces the chat on Esc twice, and the tab title and icon look like a CRM.
- Directory scraping. Handles are found by exact match only. There is no search or list of users, and you only ever receive the profiles of people you have a relationship with.
- Gallery leaks. There is no file picker. Photos come from the live camera, are re-encoded from a canvas (no location or camera metadata survives), and are downscaled to 1024 px.
- Old data piling up. Messages older than 180 days are hidden by row-level security immediately and physically deleted by a daily job.

## What Roost does not protect against

- **A compromised device.** Malware, a screen recorder, a stolen unlocked phone, a keylogger. The cover screen is camouflage, not a lock.
- **The other person.** They can screenshot, photograph their screen, or share what you sent. "Vanish" only changes what is displayed.
- **Someone who gets your passphrase.** They can unwrap your key and read everything you can read. There is no passphrase reset: forgetting it means starting new keys, and old messages stay unreadable.
- **Weak passphrases.** The wrapped key lives on the server, so an attacker with database access can try guesses offline. 600,000 PBKDF2 rounds slow this down but do not stop a short passphrase. Use four or more random words.
- **Forward secrecy.** Keys do not rotate. If a key is ever exposed, every stored message for that conversation can be decrypted. Use "Clear chat" if you need something gone sooner.
- **Metadata.** The operator can see who talks to whom, when, and how much. Your email address is tied to your handle in the database.
- **A malicious or hacked host.** A web app is delivered fresh on every visit. Whoever controls the site can ship different JavaScript. Host your own copy, keep the repository private to editors you trust, and review changes.
- **Server-side abuse of the reply rule by the operator.** Row-level security and the trigger are enforced by Postgres. Anyone with the service role key bypasses them.
- **Buzz and notifications reaching a closed app.** Vibration needs Roost open or in a background tab, on a browser that supports it (Android Chrome and Firefox; iPhones cannot vibrate from a web page).
- **Closed-app notifications.** Alerts are generated on your device, so they only fire while Roost is open or in a background tab. This is a limit of the design, not a privacy feature: real push would route through a push service.
- **Anonymity.** Roost hides content and, partly, appearances. It does not hide your IP address from the host, or your email address from the operator.

## Browser hardening that ships

- A strict Content Security Policy: scripts only from the same origin, no inline scripts, no `eval`, connections only to your own Supabase project, `object-src 'none'`, `form-action 'none'`.
- No third-party requests at runtime. Fonts and the Supabase client are bundled.
- `noindex`, `no-referrer`, and a `robots.txt` that disallows everything. GitHub Pages cannot set HTTP headers, so `frame-ancestors` (clickjacking protection) is not available there. Use Cloudflare Pages or Netlify with a `_headers` file if you need it.
- Every piece of text from another person is inserted with `textContent`. Nothing from the network is ever parsed as HTML.
- Incoming photos are veiled until tapped.

## Database rules (supabase/schema.sql)

- Row-level security is on for every table. A user can only read their own profile, contacts and blocks, and only messages and conversations they are a party to.
- `messages_gate` (a `before insert` trigger) enforces the reply rule, blocks and the daily new-chat limit. It cannot be skipped from the client.
- `find_user` is an exact-match lookup. `get_peers` returns only people you already have a relationship with. `conversation_heads` returns timestamps and ids, never ciphertext.
- `erase_me` deletes the auth user; everything else cascades.

## Using Roost responsibly

Roost is for private conversation between people who both want to talk. The reply rule, blocking and the new-chat limit exist so that nobody can be pushed into a chat they did not ask for. Do not use it to harass, stalk or deceive anyone.

## Reporting a problem

Open a GitHub issue for ordinary bugs. For anything that could expose people's messages, please report it privately through the repository's "Report a vulnerability" button (Security tab) rather than a public issue.
