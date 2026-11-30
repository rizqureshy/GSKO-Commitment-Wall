/* The API.  Every route here needs a signed-in member; the review routes need an organiser.

   Members:     GET  /api/me                 who am I, and my entry if I have one
                POST /api/entry              make my entry, or change it (one per person)
   Wall:        GET  /api/wall?since=&after= entries for the wall, and what changed since
                GET  /api/photo/:id          one full-size photo
   Organisers:  /api/admin/list, state, edit, open, wipe, seed */

import crypto from 'node:crypto';
import { q, isOpen, VISIBLE, HIDDEN, REMOVED } from './db.js';
import { member, organiser, wallViewer, WALL_FOR_ORGANISERS } from './access.js';

const NAME_MAX = 60, TEXT_MAX = 240, VERTICAL_MAX = 60;
const THUMB_MAX = 30_000, PHOTO_MAX = 300_000;          // bytes
const ENTRY_CAP = 6000;

const fail = (res, status, error) => res.status(status).json({ error });
const newId = () => { const a = crypto.randomBytes(12); let s = ''; for (const b of a) s += 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]; return s; };
/* Plain text only: no control or direction-changing characters, single spaces, cut by whole characters. */
function clean(v, max){
  const s = String(v == null ? '' : v).replace(/[\u0000-\u001F\u007F​-‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, max).join('');
}
/* A JPEG sent as base64, within the size allowed: returns bytes, null for none, undefined for anything else. */
function jpeg(v, max){
  if (v == null || v === '') return null;
  const s = String(v).replace(/^data:image\/jpeg;base64,/, '');
  if (s.length > max*1.4 || !/^[A-Za-z0-9+/]+=*$/.test(s)) return undefined;
  const bytes = Buffer.from(s, 'base64');
  if (bytes.length < 150 || bytes.length > max || bytes[0] !== 0xFF || bytes[1] !== 0xD8 || bytes[2] !== 0xFF) return undefined;
  return bytes;
}
const b64 = buf => buf ? Buffer.from(buf).toString('base64') : null;
/* "maya.chen@…" becomes "Maya Chen", as a starting point the person can change. */
function nameFrom(email){
  const local = email.split('@')[0].replace(/\+.*$/, ''); const parts = local.split(/[._-]+/).filter(p => /^[a-z]+$/i.test(p));
  return parts.length >= 2 ? parts.slice(0, 3).map(p => p[0].toUpperCase() + p.slice(1).toLowerCase()).join(' ') : '';
}

export function routes(app){

  /* ---------- members ---------- */
  app.get('/api/me', member(async (req, res) => {
    const r = await q('SELECT id, name, commitment, vertical, thumb, state FROM entries WHERE member_id = $1', [req.me.id]);
    const e = r.rows[0] && r.rows[0].state !== REMOVED ? r.rows[0] : null;
    res.json({ email: req.me.email, organiser: req.me.organiser, open: await isOpen(), wall: !WALL_FOR_ORGANISERS || req.me.organiser, suggestedName: nameFrom(req.me.email),
      entry: e ? { id: e.id, name: e.name, commitment: e.commitment, vertical: e.vertical, thumb: b64(e.thumb) } : null });
  }));

  app.post('/api/entry', member(async (req, res) => {
    const b = req.body || {};
    const name = clean(b.name, NAME_MAX), commitment = clean(b.commitment, TEXT_MAX), vertical = clean(b.vertical, VERTICAL_MAX);
    if (!name) return fail(res, 400, 'Please add your name.');
    if (!commitment) return fail(res, 400, 'Please write your commitment.');
    if (!vertical) return fail(res, 400, 'Please choose your vertical.');
    const thumb = jpeg(b.thumb, THUMB_MAX), photo = jpeg(b.photo, PHOTO_MAX);
    if (thumb === undefined || photo === undefined || !thumb !== !photo) return fail(res, 400, 'That photo could not be used. Please take it again.');
    if (!(await isOpen())) return fail(res, 403, 'Entries are closed.');
    const now = Date.now();
    const mine = (await q('SELECT id, state FROM entries WHERE member_id = $1', [req.me.id])).rows[0];
    if (mine){
      // An entry an organiser removed comes back hidden, for them to look at again; a hidden one stays hidden.
      const state = mine.state === REMOVED ? HIDDEN : mine.state;
      if (b.keepPhoto && mine.state !== REMOVED) await q('UPDATE entries SET name = $1, commitment = $2, vertical = $3, email = $4, state = $5, updated = $6 WHERE id = $7', [name, commitment, vertical, req.me.email, state, now, mine.id]);
      else await q('UPDATE entries SET name = $1, commitment = $2, vertical = $3, email = $4, thumb = $5, photo = $6, state = $7, updated = $8 WHERE id = $9', [name, commitment, vertical, req.me.email, thumb, photo, state, now, mine.id]);
      return res.json({ id: mine.id, changed: true });
    }
    const top = (await q('SELECT COALESCE(MAX(seq), 0) AS n FROM entries')).rows[0];
    if (top.n >= ENTRY_CAP) return fail(res, 403, 'The wall is full.');
    const id = newId();
    await q('INSERT INTO entries (id, member_id, email, name, commitment, vertical, thumb, photo, state, created, updated) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9, $9)',
      [id, req.me.id, req.me.email, name, commitment, vertical, thumb, photo, now]);
    res.json({ id });
  }));

  /* ---------- wall ---------- */
  /* Everything that changed after (since, after), oldest change first.  The first load asks from zero and gets only
     what is visible; later calls also hear about entries that were hidden or removed.  The comparison walks the
     (updated, id) index, so a wall that checks every twenty seconds reads only the rows that changed. */
  app.get('/api/wall', wallViewer(async (req, res) => {
    const since = Math.max(0, Number(req.query.since) || 0), after = String(req.query.after || '');
    const limit = Math.max(1, Math.min(60, Number(req.query.limit) || 60));
    const r = await q(`SELECT id, name, commitment, vertical, thumb, photo IS NOT NULL AS has_photo, state, created, updated
      FROM entries WHERE (updated, id) > ($1, $2) AND (state = 0 OR $1 > 0) ORDER BY updated, id LIMIT $3`, [since, after, limit + 1]);
    const rows = r.rows.slice(0, limit);
    res.json({ now: Date.now(), more: r.rows.length > limit, entries: rows.map(e => e.state === VISIBLE
      ? { id: e.id, name: e.name, commitment: e.commitment, vertical: e.vertical, thumb: b64(e.thumb), photo: !!e.has_photo, created: e.created, updated: e.updated }
      : { id: e.id, gone: true, updated: e.updated }) });
  }));

  app.get('/api/photo/:id', wallViewer(async (req, res) => {
    if (!/^[a-z0-9]{6,32}$/.test(req.params.id)) return fail(res, 404, 'No photo.');
    const r = await q('SELECT photo FROM entries WHERE id = $1 AND state = 0', [req.params.id]);
    if (!r.rows.length || !r.rows[0].photo) return fail(res, 404, 'No photo.');
    res.set({ 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=600' }).send(r.rows[0].photo);
  }));

  /* ---------- organisers ---------- */
  app.get('/api/admin/list', organiser(async (req, res) => {
    const after = Math.max(0, Number(req.query.after) || 0);
    const r = await q('SELECT seq AS n, id, email, name, commitment, vertical, thumb, state, created, updated, member_id IS NULL AS sample FROM entries WHERE seq > $1 AND state != 2 ORDER BY seq LIMIT 61', [after]);
    res.json({ open: await isOpen(), more: r.rows.length > 60, entries: r.rows.slice(0, 60).map(e => Object.assign(e, { thumb: b64(e.thumb) })) });
  }));

  app.post('/api/admin/state', organiser(async (req, res) => {          // show, hide or remove one entry
    const state = Number(req.body && req.body.state), id = String((req.body && req.body.id) || ''), now = Date.now();
    if (![VISIBLE, HIDDEN, REMOVED].includes(state)) return fail(res, 400, 'Unknown state.');
    if (state === REMOVED) await q("UPDATE entries SET state = 2, name = '', commitment = '', thumb = NULL, photo = NULL, updated = $1 WHERE id = $2", [now, id]);
    else await q('UPDATE entries SET state = $1, updated = $2 WHERE id = $3 AND state != 2', [state, now, id]);
    res.json({ ok: true });
  }));

  app.post('/api/admin/edit', organiser(async (req, res) => {           // fix a typo
    const b = req.body || {}; const name = clean(b.name, NAME_MAX), commitment = clean(b.commitment, TEXT_MAX), vertical = clean(b.vertical, VERTICAL_MAX);
    if (!name || !commitment || !vertical) return fail(res, 400, 'Name, commitment and vertical are all needed.');
    await q('UPDATE entries SET name = $1, commitment = $2, vertical = $3, updated = $4 WHERE id = $5 AND state != 2', [name, commitment, vertical, Date.now(), String(b.id || '')]);
    res.json({ ok: true, name, commitment, vertical });
  }));

  app.post('/api/admin/open', organiser(async (req, res) => {           // open or close entries
    const open = !!(req.body && req.body.open);
    await q("INSERT INTO settings (k, v) VALUES ('open', $1) ON CONFLICT (k) DO UPDATE SET v = $1", [open ? '1' : '0']);
    res.json({ open });
  }));

  app.post('/api/admin/wipe', organiser(async (req, res) => {           // after the event
    if (!req.body || req.body.confirm !== 'DELETE') return fail(res, 400, 'Type DELETE to confirm.');
    await q('TRUNCATE entries RESTART IDENTITY');
    res.json({ ok: true });
  }));

  /* Sample people, for seeing a full wall before the real entries arrive.  They belong to nobody. */
  app.post('/api/admin/seed', organiser(async (req, res) => {
    const b = req.body || {}; const name = clean(b.name, NAME_MAX), commitment = clean(b.commitment, TEXT_MAX), vertical = clean(b.vertical, VERTICAL_MAX);
    const thumb = jpeg(b.thumb, THUMB_MAX), photo = jpeg(b.photo, PHOTO_MAX);
    if (!name || !commitment || !vertical || thumb === undefined || photo === undefined || !thumb !== !photo) return fail(res, 400, 'That sample could not be used.');
    const now = Date.now();
    await q('INSERT INTO entries (id, member_id, email, name, commitment, vertical, thumb, photo, state, created, updated) VALUES ($1, NULL, NULL, $2, $3, $4, $5, $6, 0, $7, $7)', [newId(), name, commitment, vertical, thumb, photo, now]);
    res.json({ ok: true });
  }));
}
