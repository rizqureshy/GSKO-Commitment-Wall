/* Who may do what.  Signing in proves an email address (auth.js); this file decides what that address is allowed.

     member     a verified address on one of the allowed domains, or listed by name.  May make one entry.
     organiser  an address in ORGANISERS.  May also review, correct, hide, remove and delete.

   Set in the environment (Replit Secrets):
     ORGANISERS       comma-separated addresses.  With none set, nobody can open the review page.
     ALLOWED_DOMAINS  comma-separated; defaults to the three Equinix domains below.
     ALLOWED_EMAILS   comma-separated individual addresses allowed in from outside those domains.
     WALL_ACCESS      "everyone" (default: any member may open the wall) or "organisers". */

import { currentUser } from './auth.js';

const list = v => String(v || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
export const DOMAINS = list(process.env.ALLOWED_DOMAINS || 'equinix.com,ap.equinix.com,eu.equinix.com');
const EXTRA = new Set(list(process.env.ALLOWED_EMAILS));
const ORGANISERS = new Set(list(process.env.ORGANISERS));
export const WALL_FOR_ORGANISERS = String(process.env.WALL_ACCESS || 'everyone').toLowerCase() === 'organisers';

export const isOrganiser = email => ORGANISERS.has(email);
/* The part after the last @ must be exactly one of the domains: "equinix.com.example.net" and "notequinix.com" are not. */
export function isAllowed(email){
  const at = email.lastIndexOf('@'); if (at < 1) return false;
  return DOMAINS.includes(email.slice(at + 1)) || EXTRA.has(email) || ORGANISERS.has(email);
}

/* Resolve the signed-in person once per request. */
export async function who(req){
  if (req._who !== undefined) return req._who;
  const u = await currentUser(req);
  req._who = !u ? null : { id: u.id, email: u.email, verified: u.verified, allowed: u.verified && isAllowed(u.email), organiser: u.verified && isOrganiser(u.email) };
  return req._who;
}

const refuse = (res, status, error, extra) => res.status(status).json(Object.assign({ error }, extra));
export const DENIED = 'This wall is for Equinix email addresses.';

/* Wrap a handler so it runs only for a member (or only for an organiser). */
export function member(handler){
  return async (req, res, next) => {
    try {
      const me = await who(req);
      if (!me) return refuse(res, 401, 'Please sign in.', { signin: true });
      if (!me.allowed) return refuse(res, 403, DENIED, { denied: true, email: me.email });
      req.me = me; await handler(req, res);
    } catch (e){ next(e); }
  };
}
export function organiser(handler){
  return member(async (req, res) => { if (!req.me.organiser) return refuse(res, 403, 'This page is for the organisers.', { organisers: true }); await handler(req, res); });
}
export function wallViewer(handler){
  return member(async (req, res) => { if (WALL_FOR_ORGANISERS && !req.me.organiser) return refuse(res, 403, 'The wall is on the big screen.', { organisers: true }); await handler(req, res); });
}

/* Changes must come from this site's own pages: the same origin, and a header a plain form cannot send. */
export function ownPagesOnly(req, res, next){
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (!req.path.startsWith('/api/') ) return next();
  const origin = req.headers.origin;
  if (origin){ let host = ''; try { host = new URL(origin).host; } catch (e){}
    const mine = [req.headers.host, String(req.headers['x-forwarded-host'] || '').split(',')[0].trim()].filter(Boolean);
    if (!mine.includes(host)) return refuse(res, 403, 'Not allowed from here.'); }
  if (req.headers['x-gfko'] !== '1') return refuse(res, 403, 'Not allowed from here.');
  next();
}
