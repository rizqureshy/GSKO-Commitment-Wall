/* Global Field Kick Off — the review page.
   Lists every entry, lets the organiser hide, show, correct or remove one, opens and closes entries, and bakes
   the approved wall into wall-data.zip. Everything here needs the review passcode; the page holds no data itself. */
(function () {
  'use strict';
  const CFG = (window.AC && AC.CONFIG) || {};
  const $ = s => document.querySelector(s);
  const API = 'api/';
  const VISIBLE = 0, HIDDEN = 1, DELETED = 2;
  const session = { get(){ try { return sessionStorage.getItem('gfko-review') || ''; } catch (e){ return ''; } }, set(v){ try { sessionStorage.setItem('gfko-review', v); } catch (e){} } };
  let pass = session.get();
  let entries = [];           // newest last, as the server sends them
  let lastN = 0, open = true, wallKey = '', filter = 'all', busy = false;

  async function call(path, body){
    const r = await fetch(API + path, { method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: Object.assign({ authorization: 'Bearer ' + pass }, body ? { 'content-type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    const out = await r.json().catch(() => ({}));
    if (!r.ok){ const e = new Error(out.error || 'That did not work (' + r.status + ').'); e.status = r.status; throw e; }
    return out;
  }

  /* ---------- gate ---------- */
  const gate = $('#gate'), app = $('#app');
  async function enter(){
    $('#gate-msg').textContent = '';
    try { entries = []; lastN = 0; await load(); gate.hidden = true; app.hidden = false; session.set(pass); render(); }
    catch (e){ gate.hidden = false; app.hidden = true; $('#gate-msg').textContent = e.status === 401 ? 'That passcode is not right.' : e instanceof TypeError ? 'This page is not connected to the collecting site.' : e.message; $('#pass').focus(); }
  }
  gate.addEventListener('submit', e => { e.preventDefault(); pass = $('#pass').value; enter(); });
  if (pass) enter(); else gate.hidden = false;

  /* ---------- loading ---------- */
  async function load(){
    for (;;){ const out = await call('admin/list?after=' + lastN); open = out.open; wallKey = out.wallKey || '';
      out.entries.forEach(e => { entries.push(e); lastN = Math.max(lastN, e.n); });
      if (!out.more) break; }
    $('#a-wall').href = './' + (wallKey ? '?k=' + encodeURIComponent(wallKey) : '');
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
    const who = el('div', 'who'); who.append(el('b', '', e.name), el('em', '', e.vertical), el('small', '', when(e.created)));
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
    const shown = entries.filter(e => (filter === 'all' || (filter === 'hidden') === (e.state === HIDDEN)) && (!q || (e.name + ' ' + e.vertical + ' ' + e.commitment).toLowerCase().includes(q)));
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

  /* ---------- the bake: a plain zip, built here, of what is on the wall ---------- */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++){ let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes){ let c = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(files){                                       // files: [{ name, bytes }], stored without compression (JPEGs do not shrink)
    const enc = new TextEncoder(), parts = [], central = []; let offset = 0;
    const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    files.forEach(f => { const name = enc.encode(f.name), crc = crc32(f.bytes), size = f.bytes.length;
      const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, time, true); h.setUint16(12, date, true);
      h.setUint32(14, crc, true); h.setUint32(18, size, true); h.setUint32(22, size, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, time, true); c.setUint16(14, date, true);
      c.setUint32(16, crc, true); c.setUint32(20, size, true); c.setUint32(24, size, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
      parts.push(h.buffer, name, f.bytes); central.push(c.buffer, name); offset += 30 + name.length + size; });
    const csize = central.reduce((n, p) => n + (p.byteLength || p.length), 0);
    const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [e.buffer]), { type: 'application/zip' });
  }
  const bytesOf = b64 => { const bin = atob(b64), out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };

  $('#b-bake').addEventListener('click', async () => {
    if (busy) return; busy = true; const btn = $('#b-bake'); btn.disabled = true;
    try {
      const files = [], list = []; let after = 0;
      for (;;){ const out = await call('admin/export?after=' + after);
        out.entries.forEach(e => { after = Math.max(after, e.n); if (!/^[a-z0-9]{6,32}$/.test(e.id)) return;
          list.push({ id: e.id, name: e.name, commitment: e.commitment, vertical: e.vertical, photo: !!(e.photo && e.thumb), created: e.created });
          if (e.photo && e.thumb){ files.push({ name: 'wall-data/thumbs/' + e.id + '.jpg', bytes: bytesOf(e.thumb) }, { name: 'wall-data/photos/' + e.id + '.jpg', bytes: bytesOf(e.photo) }); } });
        note('Collecting… ' + list.length + ' entries'); if (!out.more) break; }
      if (!list.length){ note('There is nothing on the wall to bake yet.'); return; }
      const data = { event: CFG.event || '', bakedAt: new Date().toISOString(), count: list.length, verticals: CFG.verticals || [], entries: list };
      files.unshift({ name: 'wall-data/data.json', bytes: new TextEncoder().encode(JSON.stringify(data, null, 1)) });
      const blob = zip(files); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'wall-data.zip'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      note('Baked ' + list.length + ' entries (' + (blob.size/1048576).toFixed(1) + ' MB). Unzip wall-data.zip into the annual-connect folder.');
    } catch (e){ note('The bake stopped: ' + e.message); }
    finally { busy = false; btn.disabled = false; }
  });

  /* ---------- clean up ---------- */
  $('#b-wipe').addEventListener('click', async () => {
    const typed = prompt('This deletes every entry and photo stored on this site. It cannot be undone.\n\nType DELETE to go ahead.');
    if (typed !== 'DELETE') return;
    try { await call('admin/wipe', { confirm: 'DELETE' }); entries = []; lastN = 0; render(); note('Everything stored here has been deleted.'); } catch (e){ alert(e.message); }
  });

  /* ---------- testing: fictional people with the sample portraits ---------- */
  $('#b-seed').addEventListener('click', async () => {
    if (busy) return; const n = Math.max(1, Math.min(1500, parseInt($('#seed-n').value, 10) || 0)); const btn = $('#b-seed');
    if (!open) return note('Entries are closed. Open them to add sample people.');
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
          try { const r = await fetch(API + 'submit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); if (r.ok) sent++; else failed++; } catch (e){ failed++; }
          note('Adding sample people… ' + (sent + failed) + ' of ' + people.length); } };
      await Promise.all([worker(), worker(), worker(), worker()]);
      note('Added ' + sent + ' sample people' + (failed ? ', ' + failed + ' failed' : '') + '.'); busy = false; await refresh();
    } catch (e){ note('Adding sample people stopped: ' + e.message); }
    finally { busy = false; btn.disabled = false; }
  });
})();
