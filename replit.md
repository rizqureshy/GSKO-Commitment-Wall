# Global Field Kick Off — commitment wall

A finished, hand-built app. It is plain HTML and JavaScript served by a small Express server with PostgreSQL.
**Do not rebuild, restructure or restyle it.** Make only the changes asked for, in the files named below.

## What it does

People at a company event sign in with their work email, write one commitment with a photo, and appear on a
wall shown on a big screen. Organisers review entries.

| Address | What it is |
|---|---|
| `/` | The entry page when signed in, the sign-in page when not. Always answers 200. |
| `/join` | Make or change your commitment (one per person) |
| `/wall` | The wall: a three.js scene, shown full screen at the event |
| `/review` | Organisers only: hide, correct, remove, open and close entries, delete everything |
| `/signin` | Sign in with a code sent by email |
| `/healthz` | Health check |

## Running it

- `npm start` runs `node server/index.js`. It listens on `PORT` (default 5000) on `0.0.0.0`.
- It needs a PostgreSQL database in `DATABASE_URL`. The tables are created on start.
- There is no build step and no bundler. Do not add one.

## Sign-in: the only part that needs setting up

Use **Replit-managed Clerk Auth**. Requirements, all of them:

- **Email verification code only.** No passwords, no Google, GitHub, Apple or X sign-in. A person types their email,
  receives a code, enters it. New people are signed up by the same step. This already works through the page's own
  form whatever Clerk's password and social settings are; those settings should still be switched off.
- For testing in development, Clerk accepts any address containing `+clerk_test` with the code `424242` and sends no email.
- The server decides who is allowed; Clerk only proves the email address.
- Clerk's own session token lasts about a minute unless Clerk's script is running on the page, and only the sign-in
  page runs it. So once Clerk has vouched for someone, `server/auth.js` gives them this app's own signed cookie, good
  for a week, and recognises them by that. Do not remove it: without it, anyone who takes more than a minute to fill
  in the form is refused when they press the button, and the wall signs itself out every minute.

Only two files may know about Clerk:

- `server/auth.js` — written for `@clerk/express` and already adapted to Replit's Clerk setup (the `/api/__clerk` proxy
  on a published app). It switches to Clerk when `CLERK_SECRET_KEY` is set. Change it only if sign-in is broken. Keep the exported functions and what they return exactly as they are:
  `install(app)`, `currentUser(req)` → `{ id, email, verified }` or `null`, `clientConfig()`, `devRoutes(app)`.
- `public/signin.html` — loads Clerk's browser script and runs sign-in through **the page's own two-step form**: an email
  field, then a six-digit code. It does not mount Clerk's sign-in component and must not: that component shows a
  password field and social buttons, which this app must never show. Clerk's UI bundle is loaded for one reason only:
  so Clerk can show its own short protection check when it holds a sign-in (`protect_check`). Clerk on Replit requires every account to have
  a password, so the page gives a new account a random one that nobody sees; do not remove that. Keep the page's
  look, its wording, and the way it calls `/api/me` and then goes to the `next` page.

Do not add React, Clerk React components, or new sign-in or sign-up pages. `auth.install(app)` must stay the first
middleware in `server/index.js`, before `express.json()`.

## Do not change

- `server/access.js` — the rule for who is allowed in (exact email domains) and who is an organiser.
- `server/routes.js` and `server/db.js` — the API and the table.
- Everything in `public/src/`, `public/vendor/`, `public/assets/`, and `public/wall.html`, `public/join.html`,
  `public/review.html`. The wall's look and motion were tuned by hand.
- Do not convert anything to TypeScript, React, Vite, Tailwind or an ORM.
- Never set `AUTH_MODE=dev` in a published app. It lets anyone sign in as anyone and exists for local testing only.

## Secrets (set in Replit Secrets, never in code)

| Name | Meaning |
|---|---|
| `ORGANISERS` | Comma-separated email addresses that may open `/review`. Required for review to work. |
| `ALLOWED_DOMAINS` | Optional. Defaults to `equinix.com,ap.equinix.com,eu.equinix.com`. |
| `ALLOWED_EMAILS` | Optional. Individual addresses allowed in from outside those domains. |
| `WALL_ACCESS` | Optional. `everyone` (default) or `organisers`. |

## Publishing

Run command `npm start`. Use the production database. A Reserved VM is preferred during the event so the wall never
waits for a cold start; Autoscale is fine for testing.
