# Launch guide

How to get Roost in front of people, and what to expect. Written for the maintainer, not for users.

## Be realistic about money first

Most open-source projects earn very little from donations, and a messenger is hard because the people who most want privacy are the least likely to leave a paper trail. What moves the number, in rough order:

1. **A real user base.** Donations follow people who use the thing every week.
2. **A visible, specific ask.** "Hosting costs $25 a month once we pass the free plan" works better than "support my work".
3. **Zero friction.** The Sponsor button, the in-app **Support Roost** screen, and a UPI ID for India.
4. **Honesty about costs.** Post what the server costs and what came in. People give to projects that look cared for.

Supabase's Free plan has a 500 MB database, 50,000 monthly active users and 5 GB of egress ([pricing](https://supabase.com/pricing)). Photos fill 500 MB faster than text ever will. Plan for the move to the $25 Pro plan if the site takes off, and say so in your ask.

## Before you post anything

Do these in order. Do not launch with the first three undone.

- [ ] Custom SMTP is set up in Supabase. The built-in sender only emails your own team, so strangers could not sign in.
- [ ] CAPTCHA is on for sign-in codes (Supabase, Authentication, Attack Protection). Otherwise your site can be used to spam inboxes.
- [ ] You have signed up with two real email addresses on the live site and sent a message, a voice note and a buzz between two phones.
- [ ] `docs/social-preview.png` is uploaded: repo Settings, General, Social preview.
- [ ] Repository description and topics are set (below).
- [ ] `.github/FUNDING.yml` has your handle(s), and `donate` in `config.js` is filled so Settings shows **Support Roost**.
- [ ] A `v1.0.0` release exists (Releases, Draft a new release).
- [ ] Discussions are on, so people have somewhere to ask before they file issues.

**Description:** Private chat that looks like a CRM. End-to-end encrypted, vanishes in minutes, free on GitHub Pages + Supabase.

**Topics:** `end-to-end-encryption` `privacy` `messenger` `chat` `pwa` `supabase` `web-crypto` `retro` `vanilla-js` `no-build` `github-pages`

## How to describe it

Lead with what it is, not who it is for. "A private chat disguised as a CRM" is accurate and gets read. Avoid framing it as a tool for secrets between lovers or for hiding things from a partner. It is not what Roost is for, it invites a fight in the comments, and moderators on Hacker News and Reddit remove posts like that.

Say the limits yourself before anyone else does: unaudited, no forward secrecy, the server sees who talks to whom. People trust a project that lists its own weaknesses.

## Where to post, with drafts

Post in one place at a time and answer every comment for the first day. Read each community's self-promotion rules first.

### Hacker News (Show HN)

**Title:** Show HN: Roost, an end-to-end encrypted chat disguised as a CRM login

**Text:**

> I built Roost, a small messenger that looks like a sales-dashboard login. Press Esc twice and the chat turns back into the dashboard.
>
> It is a static site (no framework, no build step) plus a free Supabase project. Messages, voice notes and photos are encrypted in the browser with ECDH P-256 and AES-256-GCM. Row-level security in Postgres enforces a reply rule: a stranger can send one message, and the chat opens only after you reply. Photos come from the live camera only. Alerts show a made-up news headline instead of a name or text.
>
> Limits, up front: it has not been audited, there is no forward secrecy, the server can see who talks to whom, and the wrapped private key lives on the server so a weak passphrase can be guessed offline. The threat model is in docs/SECURITY.md.
>
> I would most like review of js/crypto.js and supabase/schema.sql.
>
> https://github.com/drsourrabhbairwa/roost

### Reddit

Use the subreddit's own flair for projects. Suitable: r/opensource, r/privacy (check rules), r/webdev (Showoff Saturday), r/SideProject, r/developersIndia (Showcase flair), r/supabase.

**Title:** I built an open-source encrypted chat that looks like a CRM login (no build step, runs free)

**Body:** Use the Hacker News text, add the screenshot from `docs/img/chat-desktop.png`, and end with one question, such as "What would you want from a chat like this?". A question gets replies; a link alone does not.

### Product Hunt

Tagline (60 characters): `A private chat that looks like a CRM login`

First comment: three sentences on why you built it, the limits, and a link to the repository. Launch on a Tuesday or Wednesday.

### X, LinkedIn, Instagram, YouTube Shorts

A 20 to 30 second screen recording sells it faster than any text: open the CRM page, sign in, send a message, press Esc twice and the dashboard appears, send a buzz and show the phone vibrate. Caption: "A private chat that looks like a sales dashboard. Open source."

### Write-ups that keep bringing people in

- "End-to-end encryption in the browser with Web Crypto, no libraries" (dev.to, Hashnode).
- "Enforcing a reply rule in Postgres, not in the app" (Supabase community).

Link the repository at the end of each.

## After launch

- Reply to every issue within a day for the first two weeks.
- Label a few issues `good first issue` (translations, CAPTCHA, Web Push).
- Post a short update when something ships. A repository with recent commits gets starred; a quiet one does not.
- Publish your monthly hosting cost and what donations covered.
