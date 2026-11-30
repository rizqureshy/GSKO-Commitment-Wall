/* Global Field Kick Off — the review page.
   Lists every entry and lets an organiser hide, show, correct or remove one, open and close entries, and delete
   everything after the event. The server answers these requests only for signed-in organisers. */
(function () {
  'use strict';
  const CFG = (window.AC && AC.CONFIG) || {};
  const $ = s => document.querySelector(s);
  const API = '/api/';
  const VISIBLE = 0, HIDDEN = 1, DELETED = 2;
  let entries = [];           // newest last, as the server sends them
  let lastN = 0, open = true, filter = 'all', busy = false;

  async function call(path, body){
    const r = await fetch(API + path, { method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: body ? { 'content-type': 'application/json', 'x-gfko': '1' } : {}, body: body ? JSON.stringify(body) : undefined });
    const out = await r.json().catch(() => ({}));
    if (r.status === 401 || out.denied){ location.href = '/signin?next=' + encodeURIComponent('/review'); await new Promise(() => {}); }
    if (!r.ok){ const e = new Error(out.error || 'That did not work (' + r.status + ').'); e.status = r.status; e.organisers = !!out.organisers; throw e; }
    return out;
  }

  /* ---------- start ---------- */
  const app = $('#app');
  (async function enter(){
    try { await load(); app.hidden = false; render(); }
    catch (e){ $('#closed').hidden = false; $('#closed-why').textContent = e.organisers ? 'This page is for the organisers. Your address is not on the organiser list.' : e.message; }
  })();

  /* ---------- loading ---------- */
  async function load(){
    for (;;){ const out = await call('admin/list?after=' + lastN); open = out.open;
      out.entries.forEach(e => { entries.push(e); lastN = Math.max(lastN, e.n); });
      if (!out.more) break; }
  }
  async function refresh(){ if (busy) return; try { await load(); render(); } catch (e){ note(e.message); } }
  $('#b-refresh').addEventListener('click', refresh);
  setInterval(() => { if (!app.hidden && !document.hidden && !editing) refresh(); }, 30000);

  /* ---------- the list ---------- */
  const rows = $('#rows'); let editing = null;
  const initials = name => { const p = String(name || '').trim().split(/\s+/).filter(Boolean); return p.length ? ((Array.from(p[0])[0] || '') + (p.length > 1 ? Array.from(p[p.length - 1])[0] : '')).toUpperCase() : ''; };
  const when = ms => new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  function note(msg){ $('#progress').textContent = msg; }
  function el(tag, cls, text){ const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function button(label, fn, cls){ const b = el('button', cls, label); b.type = 'button'; b.addEventListener('click', fn); return b; }

  function row(e){
    const li = el('li', e.state === HIDDEN ? 'hidden' : '');
    let pic; if (e.thumb){ pic = el('img', 'pic'); pic.src = 'data:image/jpeg;base64,' + e.thumb; pic.alt = ''; pic.loading = 'lazy'; } else pic = el('div', 'pic', initials(e.name));
    const who = el('div', 'who'); who.append(el('b', '', e.name), el('em', '', e.vertical), el('small', '', e.sample ? 'Sample person' : (e.email || '')), el('small', '', when(e.created)));
    if (e.state === HIDDEN) who.append(el('span', 'flag', 'Hidden'));
    li.append(pic, who);
    if (editing === e.id){
      const box = el('div', 'edit'); const name = el('input'); name.type = 'text'; name.value = e.name; name.setAttribute('aria-label', 'Name');
      const vert = el('select'); vert.setAttribute('aria-label', 'Vertical'); const list = (CFG.verticals || []).slice(); if (!list.includes(e.vertical)) list.push(e.vertical);
      list.forEach(v => { const o = el('option', '', v); o.value = v; vert.append(o); }); vert.value = e.vertical;
      const text = el('textarea'); text.value = e.commitment; text.setAttribute('aria-label', 'Commitment');
      const acts = el('div', 'acts');
      acts.append(button('Save', async () => { try { const out = await call('admin/edit', { id: e.id, name: name.value, vertical: vert.value, commitment: text.value }); Object.assign(e, { name: out.name, vertical: out.vertical, commitment: out.commitment }); editing = null; render(); } catch (err){ alert(err.message); } }, 'primary'),
        button('Cancel', () => { editing = null; render(); }));
      box.append(name, vert, text, acts); li.append(box);
    } else {
      li.append(el('div', 'text', e.commitment));
      const acts = el('div', 'acts');
      acts.append(button(e.state === HIDDEN ? 'Show' : 'Hide', () => setState(e, e.state === HIDDEN ? VISIBLE : HIDDEN)),
        button('Edit', () => { editing = e.id; render(); }),
        button('Remove', () => { if (confirm('Remove ' + e.name + ' for good? Their photo and words are deleted.')) setState(e, DELETED); }, 'danger'));
      li.append(acts);
    }
    return li;
  }
  async function setState(e, state){
    try { await call('admin/state', { id: e.id, state }); if (state === DELETED) entries = entries.filter(x => x !== e); else e.state = state; render(); }
    catch (err){ alert(err.message); }
  }
  function render(){
    const q = $('#q').value.trim().toLowerCase();
    const shown = entries.filter(e => (filter === 'all' || (filter === 'hidden') === (e.state === HIDDEN)) && (!q || (e.name + ' ' + e.vertical + ' ' + e.commitment + ' ' + (e.email || '')).toLowerCase().includes(q)));
    rows.replaceChildren(...shown.slice().reverse().map(row));
    $('#empty').hidden = shown.length > 0;
    const vis = entries.filter(e => e.state === VISIBLE);
    $('#n-visible').textContent = vis.length.toLocaleString('en-US'); $('#n-hidden').textContent = (entries.length - vis.length).toLocaleString('en-US');
    $('#n-photo').textContent = vis.filter(e => e.thumb).length.toLocaleString('en-US');
    $('#n-open').textContent = open ? 'Open' : 'Closed'; $('#state').classList.toggle('closed', !open); $('#b-open').textContent = open ? 'Close entries' : 'Open entries';
  }
  let qTimer = 0; $('#q').addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(render, 150); });
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => { filter = b.dataset.f; document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); render(); }));
  $('#b-open').addEventListener('click', async () => { try { open = (await call('admin/open', { open: !open })).open; render(); } catch (e){ alert(e.message); } });

  /* ---------- clean up ---------- */
  $('#b-wipe').addEventListener('click', async () => {
    const typed = prompt('This deletes every entry and photo stored on this site. It cannot be undone.\n\nType DELETE to go ahead.');
    if (typed !== 'DELETE') return;
    try { await call('admin/wipe', { confirm: 'DELETE' }); entries = []; lastN = 0; render(); note('Everything stored here has been deleted.'); } catch (e){ alert(e.message); }
  });

  /* ---------- testing: fictional people with the sample portraits ---------- */
  $('#b-seed').addEventListener('click', async () => {
    if (busy) return; const n = Math.max(1, Math.min(1500, parseInt($('#seed-n').value, 10) || 0)); const btn = $('#b-seed');
    busy = true; btn.disabled = true;
    try {
      const pool = await Promise.all(Array.from({ length: 12 }, (_, i) => new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = 'assets/portraits/portrait-' + String(i).padStart(2, '0') + '.jpg'; })));
      const people = AC.data.createLocalAdapter({ count: n, seed: Math.floor(Math.random()*1e6) }).list(); const verts = CFG.verticals && CFG.verticals.length ? CFG.verticals : ['General'];
      const shot = (im, w, h, flip, dx) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
        const sw = Math.min(im.naturalWidth, im.naturalHeight*0.8)*0.94, sh = sw/0.8, sx = (im.naturalWidth - sw)/2 + dx*im.naturalWidth*0.03, sy = (im.naturalHeight - sh)*0.3;
        if (flip){ g.translate(w, 0); g.scale(-1, 1); } g.drawImage(im, sx, sy, sw, sh, 0, 0, w, h); return c.toDataURL('image/jpeg', 0.82).replace(/^data:image\/jpeg;base64,/, ''); };
      let sent = 0, failed = 0, next = 0;
      const worker = async () => { while (next < people.length){ const p = people[next++]; const body = { name: p.displayName, commitment: p.commitment, vertical: verts[Math.floor(Math.random()*verts.length)] };
          const im = p.portrait ? pool[p.portrait.pool % pool.length] : null;
          if (im){ const flip = Math.random() > 0.5, dx = Math.random()*2 - 1; body.photo = shot(im, 560, 700, flip, dx); body.thumb = shot(im, 128, 160, flip, dx); }
          try { await call('admin/seed', body); sent++; } catch (e){ failed++; }
          note('Adding sample people… ' + (sent + failed) + ' of ' + people.length); } };
      await Promise.all([worker(), worker(), worker(), worker()]);
      note('Added ' + sent + ' sample people' + (failed ? ', ' + failed + ' failed' : '') + '.'); busy = false; await refresh();
    } catch (e){ note('Adding sample people stopped: ' + e.message); }
    finally { busy = false; btn.disabled = false; }
  });
})();
