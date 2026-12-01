/* Who is this person?  The only file on the server that knows how people sign in.

   Everything else asks one question, currentUser(req), and gets back
       { id, email, verified }   or   null when nobody is signed in.
   Which addresses are allowed in, and who is an organiser, is decided in access.js, not here.

   Clerk proves the address once, at sign-in.  Its own session token lasts only a minute unless Clerk's script is
   running on the page, and only the sign-in page runs it.  So the first time Clerk vouches for someone, this app
   gives them its own signed cookie, good for a week, and from then on recognises them by that.  Without it, a
   person who took more than a minute over the form would be refused when they pressed the button.

   Three modes, chosen from the environment:
     clerk  CLERK_SECRET_KEY is set (Replit's Clerk Auth).  People sign in with a code sent to their email.
     dev    AUTH_MODE=dev, and only outside a published Replit app.  Type any address, no code.  For local testing.
     none   Neither.  Nobody can sign in and every protected request is refused.  The safe default. */

import crypto from 'node:crypto';
import https from 'node:https';
import { publishableKeyFromHost } from '@clerk/shared/keys';

// Replit supplies this only when publishing; development uses Clerk directly.
const PROXY_URL = process.env.CLERK_PROXY_URL || '';
const PROXY_PATH = '/api/__clerk';

function proxyHost(req){
  const forwarded = req.headers['x-forwarded-host'];
  return String((Array.isArray(forwarded) ? forwarded[0] : forwarded) || req.headers.host || '').split(',')[0].trim();
}

// Keep Clerk's proxy ahead of the body parsers, within this sign-in module.
function clerkProxy(req, res, next){
  if (!PROXY_URL) return next();
  const headers = { ...req.headers, host: 'frontend-api.clerk.dev',
    'clerk-proxy-url': `https://${proxyHost(req)}${PROXY_PATH}`,
    'clerk-secret-key': process.env.CLERK_SECRET_KEY };
  for (const name of ['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'te', 'trailer', 'proxy-authorization', 'proxy-authenticate']) delete headers[name];
  const upstream = https.request({
    hostname: 'frontend-api.clerk.dev', method: req.method,
    path: req.originalUrl.slice(PROXY_PATH.length) || '/', headers,
  }, response => {
    // Buffer the untouched bytes: the publishing edge requires Content-Length.
    const chunks = [];
    response.on('data', chunk => chunks.push(chunk));
    response.on('end', () => {
      if (res.destroyed) return;
      const body = Buffer.concat(chunks), outgoing = { ...response.headers };
      for (const name of ['connection', 'keep-alive', 'transfer-encoding']) delete outgoing[name];
      const status = response.statusCode || 502;
      if (status < 200 || status === 204) delete outgoing['content-length'];
      else if (req.method !== 'HEAD' && status !== 304) outgoing['content-length'] = String(body.length);
      res.writeHead(status, outgoing);
      res.end(body);
    });
    response.on('error', () => { if (!res.headersSent) res.writeHead(502, { 'content-length': '0' }); res.end(); });
  });
  upstream.setTimeout(30000, () => upstream.destroy());
  upstream.on('error', () => { if (!res.headersSent) res.writeHead(502, { 'content-length': '0' }); res.end(); });
  req.on('aborted', () => upstream.destroy());
  req.pipe(upstream);
}

const PUBLISHED = !!process.env.REPLIT_DEPLOYMENT;
export const MODE = process.env.CLERK_SECRET_KEY ? 'clerk' : (process.env.AUTH_MODE === 'dev' && !PUBLISHED ? 'dev' : 'none');

let clerk = null;
const seen = new Map();                       // Clerk user id -> { user, at }: saves a call to Clerk on every request
const SEEN_FOR = 10*60*1000, SEEN_MAX = 5000;

const DEV_COOKIE = 'gfko_dev';
const devSecret = process.env.DEV_AUTH_SECRET || crypto.randomBytes(24).toString('hex');
const sign = v => crypto.createHmac('sha256', devSecret).update(v).digest('base64url');
function cookie(req, name){
  for (const part of String(req.headers.cookie || '').split(';')){ const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim()); }
  return '';
}

/* ---------- this app's own session: who Clerk said you are, signed, for a week ---------- */
const SESSION_COOKIE = 'gfko_session', SESSION_DAYS = 7;
const sessionKey = crypto.createHmac('sha256', process.env.SESSION_SECRET || process.env.CLERK_SECRET_KEY || devSecret).update('gfko-session-v1').digest();
const mac = body => crypto.createHmac('sha256', sessionKey).update(body).digest('base64url');
function seal(user){
  const body = Buffer.from(JSON.stringify({ id: user.id, email: user.email, verified: !!user.verified, exp: Date.now() + SESSION_DAYS*86400000 }), 'utf8').toString('base64url');
  return body + '.' + mac(body);
}
function unseal(value){
  const [body, given] = String(value || '').split('.');
  if (!body || !given) return null;
  const want = Buffer.from(mac(body)), got = Buffer.from(given);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); return p && p.id && p.email && p.exp > Date.now() ? { id: p.id, email: p.email, verified: !!p.verified } : null; } catch (e){ return null; }
}
function remember(req, user){
  const res = req.res; if (!res || res.headersSent) return;
  const secure = PUBLISHED || req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  res.append('Set-Cookie', `${SESSION_COOKIE}=${seal(user)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS*86400}${secure ? '; Secure' : ''}`);
}
/* Signing out: forget this app's session.  The sign-in page signs out of Clerk as well. */
export function forget(res){ res.append('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`); }

/* Mount whatever the sign-in system needs.  Called before the body parsers, which Clerk's proxy requires. */
export async function install(app){
  if (MODE === 'clerk'){
    clerk = await import('@clerk/express');
    app.use(PROXY_PATH, clerkProxy);
    app.use(clerk.clerkMiddleware(req => ({
      publishableKey: publishableKeyFromHost(proxyHost(req), process.env.CLERK_PUBLISHABLE_KEY),
      proxyUrl: PROXY_URL || undefined,
    })));
  }
  if (MODE === 'dev'){
    console.warn('[auth] DEVELOPMENT SIGN-IN IS ON: anyone can sign in as any address. Never use this for real entries.');
  }
}

export async function currentUser(req){
  if (MODE === 'clerk'){
    const kept = unseal(cookie(req, SESSION_COOKIE));          // already vouched for: no need to ask Clerk again
    if (kept) return kept;
    const { userId } = clerk.getAuth(req) || {};
    if (!userId) return null;
    const hit = seen.get(userId);
    if (hit && Date.now() - hit.at < SEEN_FOR){ remember(req, hit.user); return hit.user; }
    const u = await clerk.clerkClient.users.getUser(userId);
    const primary = (u.emailAddresses || []).find(e => e.id === u.primaryEmailAddressId) || (u.emailAddresses || [])[0];
    if (!primary) return null;
    const user = { id: userId, email: String(primary.emailAddress).trim().toLowerCase(), verified: !!(primary.verification && primary.verification.status === 'verified') };
    if (seen.size >= SEEN_MAX) seen.clear();
    seen.set(userId, { user, at: Date.now() });
    remember(req, user);
    return user;
  }
  if (MODE === 'dev'){
    const [value, mac] = cookie(req, DEV_COOKIE).split('.');
    if (!value || !mac || mac !== sign(value)) return null;
    const email = Buffer.from(value, 'base64url').toString('utf8');
    return { id: 'dev:' + email, email, verified: true };
  }
  return null;
}

/* What the sign-in page needs to know.  Nothing secret. */
export function clientConfig(){
  return { provider: MODE, publishableKey: MODE === 'clerk' ? (process.env.CLERK_PUBLISHABLE_KEY || '') : '', proxied: MODE === 'clerk' && !!PROXY_URL };
}

/* Development sign-in routes.  They do not exist in any other mode. */
export function devRoutes(app){
  if (MODE !== 'dev') return;
  app.post('/api/dev/signin', (req, res) => {
    const email = String((req.body && req.body.email) || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter an email address.' });
    const value = Buffer.from(email, 'utf8').toString('base64url');
    res.setHeader('Set-Cookie', `${DEV_COOKIE}=${value}.${sign(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`);
    res.json({ ok: true });
  });
  app.post('/api/dev/signout', (req, res) => { res.setHeader('Set-Cookie', `${DEV_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`); res.json({ ok: true }); });
}
