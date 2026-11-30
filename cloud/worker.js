/* Global Field Kick Off — the collecting side, as one Cloudflare Worker.
   It serves the three pages (wall, entry, review) as static files and answers /api/*.
   One table holds everything about an entry, photo included, so a photo can never come apart from its person.

   Public:   GET  /api/status                 are entries open
             POST /api/submit                 add an entry, or change your own
   Wall:     GET  /api/wall?k=&since=&after=  entries for the wall (needs the wall key when one is set)
             GET  /api/photo/<id>?k=          one full-size photo
   Review:   everything under /api/admin/, with "Authorization: Bearer <passcode>"

   Secrets:  ADMIN_PASSCODE (required for review), WALL_KEY (optional; makes the wall link unguessable). */

const NAME_MAX = 60, TEXT_MAX = 240, VERTICAL_MAX = 60;
const THUMB_MAX = 40_000, PHOTO_MAX = 400_000, BODY_MAX = 600_000;   // base64 characters
const ENTRY_CAP = 6000;                                              // a ceiling, so an open form cannot fill the database
const VISIBLE = 0, HIDDEN = 1, DELETED = 2;

const json = (body, status = 200) => new Response(JSON.stringify(body), { status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const fail = (status, error) => json({ error }, status);

let ready = null;
function init(db){
  if (!ready) ready = db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS entries (
      id TEXT PRIMARY KEY, token TEXT NOT NULL, name TEXT NOT NULL, commitment TEXT NOT NULL, vertical TEXT NOT NULL,
      thumb TEXT, photo TEXT, state INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, updated INTEGER NOT NULL)`),
    db.prepare('CREATE INDEX IF NOT EXISTS entries_updated ON entries (updated, id)'),
    db.prepare('CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT)')
  ]).catch(e => { ready = null; throw e; });
  return ready;
}

function randomId(n){
  const a = crypto.getRandomValues(new Uint8Array(n)); let s = '';
  for (const b of a) s += 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32];
  return s;
}
/* Plain text only: no control characters, single spaces, trimmed, cut to length by whole characters. */
function clean(v, max){
  const s = String(v == null ? '' : v).replace(/[\u0000-\u001F\u007F​-‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, max).join('');
}
/* A JPEG, base64 encoded, within the size allowed. Anything else is refused. */
function jpeg(v, max){
  if (v == null || v === '') return null;
  const s = String(v).replace(/^data:image\/jpeg;base64,/, '');
  if (s.length > max || s.length < 200 || !s.startsWith('/9j/') || !/^[A-Za-z0-9+/]+=*$/.test(s)) return undefined;
  return s;
}
async function same(a, b){
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(String(a))), crypto.subtle.digest('SHA-256', enc.encode(String(b)))]);
  const u = new Uint8Array(x), v = new Uint8Array(y); let d = 0;
  for (let i = 0; i < u.length; i++) d |= u[i] ^ v[i];
  return d === 0;
}
async function readJson(request){
  if (Number(request.headers.get('content-length') || 0) > BODY_MAX) return null;
  const text = await request.text();
  if (text.length > BODY_MAX) return null;
  try { const o = JSON.parse(text); return o && typeof o === 'object' ? o : null; } catch (e){ return null; }
}
const isOpen = async db => { const r = await db.prepare("SELECT v FROM settings WHERE k = 'open'").first(); return !r || r.v !== '0'; };

/* ---------- public ---------- */
async function status(env){ return json({ open: await isOpen(env.DB) }); }

async function submit(request, env){
  const b = await readJson(request);
  if (!b) return fail(400, 'That could not be read. Please try again.');
  if (b.website) return json({ id: randomId(12), token: randomId(24) });       // a filled trap field: a script, not a person
  const name = clean(b.name, NAME_MAX), commitment = clean(b.commitment, TEXT_MAX), vertical = clean(b.vertical, VERTICAL_MAX);
  if (!name) return fail(400, 'Please add your name.');
  if (!commitment) return fail(400, 'Please write your commitment.');
  if (!vertical) return fail(400, 'Please choose your vertical.');
  const thumb = jpeg(b.thumb, THUMB_MAX), photo = jpeg(b.photo, PHOTO_MAX);
  if (thumb === undefined || photo === undefined || !thumb !== !photo) return fail(400, 'That photo could not be used. Please take it again.');
  const db = env.DB, now = Date.now();
  if (!(await isOpen(db))) return fail(403, 'Entries are closed.');

  if (b.id && b.token){                                                      // changing your own entry
    const row = await db.prepare('SELECT token, state FROM entries WHERE id = ?').bind(String(b.id)).first();
    if (row && row.state !== DELETED && await same(row.token, b.token)){
      if (b.keepPhoto) await db.prepare('UPDATE entries SET name = ?, commitment = ?, vertical = ?, updated = ? WHERE id = ?').bind(name, commitment, vertical, now, String(b.id)).run();
      else await db.prepare('UPDATE entries SET name = ?, commitment = ?, vertical = ?, thumb = ?, photo = ?, updated = ? WHERE id = ?')
        .bind(name, commitment, vertical, thumb, photo, now, String(b.id)).run();
      return json({ id: String(b.id), token: String(b.token), changed: true });
    }
  }
  const top = await db.prepare('SELECT MAX(rowid) AS n FROM entries').first();
  if (top && top.n >= ENTRY_CAP) return fail(403, 'The wall is full.');
  const id = randomId(12), token = randomId(24);
  await db.prepare('INSERT INTO entries (id, token, name, commitment, vertical, thumb, photo, state, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)')
    .bind(id, token, name, commitment, vertical, thumb, photo, now, now).run();
  return json({ id, token });
}

/* ---------- wall ---------- */
async function wallAllowed(url, env){ return !env.WALL_KEY || await same(env.WALL_KEY, url.searchParams.get('k') || ''); }

/* Everything that changed after (since, after), oldest change first. The first load asks from zero and gets only
   what is visible; later calls also hear about entries that were hidden or removed. The comparison walks the
   (updated, id) index, so a wall that checks every twenty seconds reads only the rows that changed. */
async function wall(url, env){
  if (!(await wallAllowed(url, env))) return fail(403, 'This wall link is not valid.');
  const since = Math.max(0, Number(url.searchParams.get('since')) || 0), after = url.searchParams.get('after') || '';
  const limit = Math.max(1, Math.min(60, Number(url.searchParams.get('limit')) || 60));
  const { results } = await env.DB.prepare(`SELECT id, name, commitment, vertical, thumb, photo IS NOT NULL AS has_photo, state, created, updated
      FROM entries WHERE (updated, id) > (?1, ?2) AND (state = 0 OR ?1 > 0) ORDER BY updated, id LIMIT ?3`).bind(since, after, limit + 1).all();
  const more = results.length > limit; const rows = results.slice(0, limit);
  return json({ now: Date.now(), more, entries: rows.map(r => r.state === VISIBLE
    ? { id: r.id, name: r.name, commitment: r.commitment, vertical: r.vertical, thumb: r.thumb, photo: !!r.has_photo, created: r.created, updated: r.updated }
    : { id: r.id, gone: true, updated: r.updated }) });
}

async function photo(url, env, id){
  if (!(await wallAllowed(url, env))) return fail(403, 'This wall link is not valid.');
  const row = await env.DB.prepare('SELECT photo FROM entries WHERE id = ? AND state = 0').bind(id).first();
  if (!row || !row.photo) return fail(404, 'No photo.');
  const bin = atob(row.photo), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=600', 'x-content-type-options': 'nosniff' } });
}

/* ---------- review ---------- */
async function admin(request, url, env, path){
  if (!env.ADMIN_PASSCODE) return fail(503, 'No review passcode has been set for this site yet.');
  const given = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!given || !(await same(env.ADMIN_PASSCODE, given))) return fail(401, 'Wrong passcode.');
  const db = env.DB, now = Date.now();

  if (path === 'list' && request.method === 'GET'){
    const after = Math.max(0, Number(url.searchParams.get('after')) || 0);
    const { results } = await db.prepare(`SELECT rowid AS n, id, name, commitment, vertical, thumb, state, created, updated FROM entries
      WHERE rowid > ? AND state != 2 ORDER BY rowid LIMIT 61`).bind(after).all();
    return json({ open: await isOpen(db), wallKey: env.WALL_KEY || '', more: results.length > 60, entries: results.slice(0, 60) });
  }
  /* The bake: visible entries only, with both sizes of photo. */
  if (path === 'export' && request.method === 'GET'){
    const after = Math.max(0, Number(url.searchParams.get('after')) || 0);
    const { results } = await db.prepare(`SELECT rowid AS n, id, name, commitment, vertical, thumb, photo, created FROM entries
      WHERE rowid > ? AND state = 0 ORDER BY rowid LIMIT 13`).bind(after).all();
    return json({ more: results.length > 12, entries: results.slice(0, 12) });
  }
  if (request.method !== 'POST') return fail(405, 'Not allowed.');
  const b = await readJson(request);
  if (!b) return fail(400, 'That could not be read.');

  if (path === 'state'){                                    // show, hide or remove one entry
    const state = Number(b.state), id = String(b.id || '');
    if (![VISIBLE, HIDDEN, DELETED].includes(state)) return fail(400, 'Unknown state.');
    if (state === DELETED) await db.prepare("UPDATE entries SET state = 2, name = '', commitment = '', thumb = NULL, photo = NULL, updated = ? WHERE id = ?").bind(now, id).run();
    else await db.prepare('UPDATE entries SET state = ?, updated = ? WHERE id = ? AND state != 2').bind(state, now, id).run();
    return json({ ok: true });
  }
  if (path === 'edit'){                                     // fix a typo
    const name = clean(b.name, NAME_MAX), commitment = clean(b.commitment, TEXT_MAX), vertical = clean(b.vertical, VERTICAL_MAX);
    if (!name || !commitment || !vertical) return fail(400, 'Name, commitment and vertical are all needed.');
    await db.prepare('UPDATE entries SET name = ?, commitment = ?, vertical = ?, updated = ? WHERE id = ? AND state != 2').bind(name, commitment, vertical, now, String(b.id || '')).run();
    return json({ ok: true, name, commitment, vertical });
  }
  if (path === 'open'){                                     // open or close entries
    await db.prepare("INSERT INTO settings (k, v) VALUES ('open', ?1) ON CONFLICT (k) DO UPDATE SET v = ?1").bind(b.open ? '1' : '0').run();
    return json({ open: !!b.open });
  }
  if (path === 'wipe'){                                     // the clean-up after the bake
    if (b.confirm !== 'DELETE') return fail(400, 'Type DELETE to confirm.');
    await db.prepare('DELETE FROM entries').run();
    return json({ ok: true });
  }
  return fail(404, 'Not found.');
}

export default {
  async fetch(request, env){
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (!env.DB) return fail(503, 'The database is not connected.');
    try {
      await init(env.DB);
      const path = url.pathname.slice(5);
      if (path === 'status' && request.method === 'GET') return await status(env);
      if (path === 'submit' && request.method === 'POST') return await submit(request, env);
      if (path === 'wall' && request.method === 'GET') return await wall(url, env);
      const m = /^photo\/([a-z0-9]{6,32})$/.exec(path);
      if (m && request.method === 'GET') return await photo(url, env, m[1]);
      if (path.startsWith('admin/')) return await admin(request, url, env, path.slice(6));
      return fail(404, 'Not found.');
    } catch (e){
      console.error(e && e.stack || e);
      return fail(500, 'Something went wrong. Please try again.');
    }
  }
};
