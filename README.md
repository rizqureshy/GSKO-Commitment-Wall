# Global Field Kick Off — commitment wall

People sign in with their Equinix email, make one commitment with a photo, and appear on a wall that runs itself
on the big screen. One small app, hosted on Replit.

## How it works

| Page | Who | What |
|---|---|---|
| `/` or `/join` | Everyone signed in | Name, vertical, commitment, photo. One entry per person; it can be changed. |
| `/wall` | Everyone signed in (or organisers only, see below) | The wall. New entries arrive within about twenty seconds. |
| `/review` | Organisers | Hide, show, correct or remove entries; open and close entries; delete everything. |
| `/signin` | Anyone | Type a work email, receive a code, enter it. No password. |

**Who gets in.** A person must prove an email address with a code, and the part after the `@` must be exactly
`equinix.com`, `ap.equinix.com` or `eu.equinix.com`. Anything else is refused by the server, whatever the page shows.
Email addresses are stored so there is one entry per person and organisers can see who wrote what; they are never
sent to the wall.

**Photos** are cropped and shrunk in the browser and stored in the same database row as the words. The wall shows them
in black and white; the stored photo is untouched.

## Settings

In `public/src/config.js`: the list of **verticals** (Financial Services, High-Tech, Public Sector, Telco & Media), the
character limits and the consent line on the entry page.

In Replit Secrets:

| Name | Meaning |
|---|---|
| `ORGANISERS` | Comma-separated emails that may open `/review`. |
| `ALLOWED_EMAILS` | Optional: individual addresses allowed in from outside the three domains. |
| `ALLOWED_DOMAINS` | Optional: replaces the three domains. |
| `WALL_ACCESS` | Optional: `organisers` keeps the wall to organisers; the default is everyone signed in. |

## On the day

1. Share the site address (a QR code works well). People sign in and make their entry.
2. On the display machine, sign in once, open `/wall`, press **Full screen**, and press **Sound off** (or the M key) if you want the music. It is off until you ask for it.
3. Keep `/review` open on a laptop and hide anything that should not be on screen.
4. Afterwards: **Close entries**, then **Delete everything** on the review page.

The big screen needs the internet and this site to be up; there is no offline copy. The wall shows up to 3,000
people; entries beyond that are saved but not shown.

Useful wall addresses: `/wall?display=1` hides the development controls for good, `/wall?sample=1` shows fictional
people instead of real entries, `/wall?dawn=0` skips the opening.

## Running it yourself

```
npm install
DATABASE_URL=postgres://… AUTH_MODE=dev ORGANISERS=you@equinix.com npm start
```

`AUTH_MODE=dev` replaces the emailed code with a plain email field so the app can be tested without Clerk. It is
ignored in a published Replit app and must never be used for real entries. On the review page, **Testing → Add sample
people** fills the wall with fictional people; delete everything before real entries start.

## Code

| Path | What |
|---|---|
| `server/index.js` | Pages and wiring |
| `server/auth.js` | How people sign in (Clerk on Replit; a development mode for testing) |
| `server/access.js` | Who is allowed in, and who is an organiser |
| `server/routes.js`, `server/db.js` | The API and the table |
| `public/signin.html`, `join.html`, `review.html`, `wall.html` | The four pages |
| `public/src/` | The wall (scene, layout, sequencer, sound), and the scripts for the other pages |
| `replit.md` | Instructions for Replit's Agent: what it may and may not change |

## Not verified yet

- Sign-in by emailed code has been built for Replit's Clerk Auth but can only be tested inside Replit.
- Whether codes reach Equinix inboxes promptly: send one to a colleague on each of the three domains before relying on it.
- Frame rate with 1,500 people on the real display hardware.
