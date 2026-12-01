/* Global Field Kick Off — the commitment wall, as one small web server.

   Pages          /         the entry page when signed in, the sign-in page when not
                  /join     make or change your commitment
                  /wall     the wall (the big screen)
                  /review   organisers only
                  /signin   sign in with a code sent to your email
   Data           /api/*    see routes.js
   Everything a person sees or sends needs them to be signed in with an allowed address: see auth.js and access.js. */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import * as auth from './auth.js';
import { who, ownPagesOnly, isAllowed } from './access.js';
import { init } from './db.js';
import { routes } from './routes.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT) || 5000;

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

await auth.install(app);                       // first: Clerk's proxy must come before the body parsers
app.use(express.json({ limit: '700kb' }));
app.use((req, res, next) => { res.set({ 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'x-robots-tag': 'noindex, nofollow' }); next(); });
app.use(ownPagesOnly);

app.get('/healthz', (req, res) => res.type('text/plain').send('ok\n'));
app.get('/api/auth/config', (req, res) => res.set('cache-control', 'no-store').json(auth.clientConfig()));
auth.devRoutes(app);
app.post('/api/auth/signout', (req, res) => { auth.forget(res); res.set('cache-control', 'no-store').json({ ok: true }); });
/* Before a code is sent, the sign-in page asks whether an address may take part, so nobody else is emailed. */
const checks = new Map();
app.post('/api/auth/check', (req, res) => {
  const ip = req.ip || '', now = Date.now(); const c = checks.get(ip) || { n: 0, at: now };
  if (now - c.at > 60000){ c.n = 0; c.at = now; } c.n++; checks.set(ip, c); if (checks.size > 20000) checks.clear();
  if (c.n > 30) return res.status(429).json({ error: 'Too many tries. Please wait a minute.' });
  const email = String((req.body && req.body.email) || '').trim().toLowerCase();
  res.set('cache-control', 'no-store').json({ allowed: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && isAllowed(email) });
});

/* ---------- pages ---------- */
const send = (res, file) => res.set('cache-control', 'no-store').sendFile(path.join(PUBLIC, file));
const signedIn = async req => { try { const me = await who(req); return !!(me && me.allowed); } catch (e){ return false; } };
/* A page that needs a member: anyone else is taken to sign in and brought back afterwards. */
const page = (route, file) => app.get(route, async (req, res) => {
  if (await signedIn(req)) return send(res, file);
  res.redirect('/signin?next=' + encodeURIComponent(route));
});
app.get('/', async (req, res) => send(res, (await signedIn(req)) ? 'join.html' : 'signin.html'));   // always answers 200, for the host's health check
page('/join', 'join.html');
page('/wall', 'wall.html');
page('/review', 'review.html');
app.get('/signin', (req, res) => send(res, 'signin.html'));
app.get(/\.html$/, (req, res) => res.redirect(req.path.replace(/\.html$/, '').replace(/\/index$/, '/')));

/* Scripts, styles, fonts and music.  No personal data lives in these files. */
app.use(express.static(PUBLIC, { index: false, setHeaders(res, file){ res.set('cache-control', /[\\/](assets|vendor)[\\/]/.test(file) ? 'public, max-age=86400' : 'no-cache'); } }));

routes(app);

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((req, res) => res.status(404).type('text/plain').send('Not found.\n'));
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'That is too large. Please take the photo again.' });
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'That could not be read. Please try again.' });
  console.error(err && err.stack || err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

await init();
app.listen(PORT, '0.0.0.0', () => console.log(`Commitment wall listening on ${PORT} (sign-in: ${auth.MODE})`));
