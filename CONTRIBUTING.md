# Contributing

Thanks for helping. Roost is small on purpose: plain JavaScript modules, no build step, no runtime dependencies.

## Run it

```bash
npm install
python3 -m http.server 8000        # demo mode, open http://localhost:8000
npm test                           # crypto tests and the SQL schema on a real Postgres (PGlite)
npm run e2e                        # headless Chrome, two people end to end
```

## Ground rules

- **No new runtime dependencies** and no third-party requests from the page. The Content Security Policy blocks them.
- **Text from other people goes in with `textContent`.** Never `innerHTML` for anything that came over the network.
- **Rules that protect people live in the database** (`supabase/schema.sql`), not only in the app. If you add a rule, add a test in `tests/schema.test.mjs`.
- **Anything that changes what the server can see** must be written down in `docs/SECURITY.md`.
- Keep the disguise intact: the tab title, icons and cover must not reveal that this is a messenger.

## Good first issues

Translations (Hindi first), a CAPTCHA widget on sign-in, Web Push for a closed app, and review of `js/crypto.js`.

## Reporting a vulnerability

Please use the **Report a vulnerability** button on the Security tab instead of a public issue, especially for anything that could expose messages.
