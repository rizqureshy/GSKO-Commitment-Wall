/* Global Field Kick Off — the entry page.
   Name, vertical, commitment and a photo. The photo is cropped and shrunk here, in the browser, before anything is
   sent: one portrait for the stage and one small print for the stream. Re-encoding it also drops the camera's
   hidden details (location, device). What is sent is what is stored; nothing needs cleaning up afterwards.
   The page is only reached signed in; the server knows who is sending, so there is one entry per person. */
(function () {
  'use strict';
  const CFG = (window.AC && AC.CONFIG) || {};
  const $ = s => document.querySelector(s);
  const API = '/api/';
  const PHOTO = { w: 560, h: 700, q: 0.82 }, THUMB = { w: 128, h: 160, q: 0.8 }, ASPECT = 0.8;
  const toSignIn = () => { location.href = '/signin?next=' + encodeURIComponent('/join'); };
  const draft = { save(v){ try { sessionStorage.setItem('gfko-draft', JSON.stringify(v)); } catch (e){} }, clear(){ try { sessionStorage.removeItem('gfko-draft'); } catch (e){} },
    take(){ try { const v = JSON.parse(sessionStorage.getItem('gfko-draft') || 'null'); return v && typeof v === 'object' ? v : null; } catch (e){ return null; } } };
  const sections = ['#s-form', '#s-done', '#s-closed', '#s-offline'];
  const show = id => sections.forEach(s => { $(s).hidden = s !== id; });
  const el = { form: $('#form'), name: $('#name'), vertical: $('#vertical'), text: $('#commitment'), count: $('#count'), error: $('#error'), go: $('#go'),
    frame: $('#frame'), preview: $('#preview'), zoom: $('#zoom'), adjust: $('#adjust'), remove: $('#b-remove'), camera: $('#f-camera'), library: $('#f-library') };

  /* ---------- the form ---------- */
  const NAME_MAX = CFG.nameMax || 40, TEXT_MAX = CFG.commitmentMax || 180;
  el.name.maxLength = NAME_MAX; el.text.maxLength = TEXT_MAX;
  (CFG.verticals || []).forEach(v => { const o = document.createElement('option'); o.value = v; o.textContent = v; el.vertical.appendChild(o); });
  $('#consent').textContent = CFG.consent || '';
  const counter = () => { const left = TEXT_MAX - el.text.value.length; el.count.textContent = left; el.count.classList.toggle('over', left < 0); };
  el.text.addEventListener('input', counter); counter();
  const problem = (msg, field) => { el.error.textContent = msg; el.error.hidden = !msg; if (field) field.focus(); };
  el.form.addEventListener('input', () => { if (!el.error.hidden) problem(''); });

  /* ---------- the photo ---------- */
  let shot = null;          // { img, iw, ih, cx, cy, z } a new photo being framed
  let kept = null;          // data URL of the photo already on the wall, when changing an entry
  const pctx = el.preview.getContext('2d');
  function sourceRect(){ const sw = Math.min(shot.iw, shot.ih*ASPECT)/shot.z, sh = sw/ASPECT;
    shot.cx = Math.max(sw/2, Math.min(shot.iw - sw/2, shot.cx)); shot.cy = Math.max(sh/2, Math.min(shot.ih - sh/2, shot.cy));
    return { x: shot.cx - sw/2, y: shot.cy - sh/2, w: sw, h: sh }; }
  function paint(){
    pctx.clearRect(0, 0, el.preview.width, el.preview.height);
    el.frame.classList.toggle('has', !!(shot || kept)); el.adjust.hidden = !shot; el.remove.hidden = !(shot || kept);
    pctx.filter = 'grayscale(1) contrast(1.05)';
    if (shot){ const r = sourceRect(); pctx.imageSmoothingQuality = 'high'; pctx.drawImage(shot.img, r.x, r.y, r.w, r.h, 0, 0, el.preview.width, el.preview.height); }
    else if (kept){ const im = new Image(); im.onload = () => { if (!shot && kept) pctx.drawImage(im, 0, 0, el.preview.width, el.preview.height); }; im.src = kept; }
  }
  /* Draw part of an image at an exact size, stepping down by halves so a large camera photo stays clean. */
  function scaled(src, sx, sy, sw, sh, w, h){
    const mk = (cw, ch) => { const c = document.createElement('canvas'); c.width = cw; c.height = ch; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; return [c, g]; };
    while (sw > w*2){ const nw = Math.max(w, Math.round(sw/2)), nh = Math.max(h, Math.round(sh/2)); const [c, g] = mk(nw, nh); g.drawImage(src, sx, sy, sw, sh, 0, 0, nw, nh); src = c; sx = 0; sy = 0; sw = nw; sh = nh; }
    const [out, g] = mk(w, h); g.drawImage(src, sx, sy, sw, sh, 0, 0, w, h); return out;
  }
  const b64 = (canvas, q) => canvas.toDataURL('image/jpeg', q).replace(/^data:image\/jpeg;base64,/, '');

  async function take(file){
    if (!file) return;
    problem('');
    let img = null;
    try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e){ img = null; }
    if (!img){ img = await new Promise(res => { const im = new Image(); const url = URL.createObjectURL(file); im.onload = () => { URL.revokeObjectURL(url); res(im); }; im.onerror = () => { URL.revokeObjectURL(url); res(null); }; im.src = url; }); }
    const iw = img && (img.width || img.naturalWidth), ih = img && (img.height || img.naturalHeight);
    if (!img || !iw || !ih) return problem('That photo could not be opened. Please try another.');
    shot = { img, iw, ih, cx: iw/2, cy: ih*0.46, z: 1 }; kept = null; el.zoom.value = 1; paint();
  }
  el.camera.addEventListener('change', () => { take(el.camera.files[0]); el.camera.value = ''; });
  el.library.addEventListener('change', () => { take(el.library.files[0]); el.library.value = ''; });
  $('#b-choose').addEventListener('click', () => el.library.click());
  el.remove.addEventListener('click', () => { shot = null; kept = null; paint(); });
  el.zoom.addEventListener('input', () => { if (shot){ shot.z = Number(el.zoom.value) || 1; paint(); } });
  el.frame.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' '){ e.preventDefault(); openCamera(); } });
  /* A tap opens the camera; a drag moves the photo inside the frame. */
  let drag = null;
  el.frame.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, moved: false }; if (shot) el.frame.setPointerCapture(e.pointerId); });
  el.frame.addEventListener('pointermove', e => { if (!drag || !shot) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return; drag.moved = true; const r = sourceRect(), k = r.w/el.frame.clientWidth; shot.cx -= dx*k; shot.cy -= dy*k; drag.x = e.clientX; drag.y = e.clientY; paint(); });
  el.frame.addEventListener('pointerup', () => { const d = drag; drag = null; if (d && !d.moved) openCamera(); });
  el.frame.addEventListener('pointercancel', () => { drag = null; });

  /* ---------- the camera ----------
     Tapping the frame opens a live view from the phone's or laptop's own camera, in the page, with a button to take
     the photo. If the camera cannot be opened here (blocked, missing, or a browser that will not allow it), the sheet
     says so and offers the device's camera app or a photo from the library instead. */
  const cam = { box: $('#cam'), video: $('#cam-video'), msg: $('#cam-msg'), shoot: $('#cam-shoot'), flip: $('#cam-flip'), alt: $('#cam-alt') };
  let stream = null, facing = 'user', camTurn = 0;
  const stopStream = () => { if (stream){ stream.getTracks().forEach(t => t.stop()); stream = null; } cam.video.srcObject = null; };
  function camFail(text){ stopStream(); cam.msg.textContent = text; cam.msg.hidden = false; cam.shoot.disabled = true; cam.flip.hidden = true; cam.alt.hidden = false; }
  async function startStream(){
    const my = ++camTurn; stopStream(); cam.msg.hidden = true; cam.alt.hidden = true; cam.shoot.disabled = true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return camFail('This browser cannot open the camera here. Use one of the options below.');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 960 } } });
      if (my !== camTurn || cam.box.hidden){ s.getTracks().forEach(t => t.stop()); return; }
      stream = s; cam.video.srcObject = s;
      const track = s.getVideoTracks()[0], set = (track && track.getSettings && track.getSettings()) || {};
      cam.video.classList.toggle('mirror', set.facingMode !== 'environment');          // a front camera shows you as a mirror does
      await cam.video.play().catch(() => {});
      cam.shoot.disabled = false; cam.shoot.focus();
      try { const all = await navigator.mediaDevices.enumerateDevices(); cam.flip.hidden = all.filter(d => d.kind === 'videoinput').length < 2; } catch (e){}
    } catch (e){
      if (my !== camTurn) return;
      const n = e && e.name;
      camFail(n === 'NotAllowedError' || n === 'SecurityError' ? 'The camera is blocked for this page. Allow it in your browser and try again, or use one of the options below.'
        : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'No camera was found on this device. Use one of the options below.' : 'The camera could not be opened here. Use one of the options below.');
    }
  }
  function openCamera(){ problem(''); cam.box.hidden = false; document.body.style.overflow = 'hidden'; startStream(); }
  function closeCamera(){ camTurn++; stopStream(); cam.box.hidden = true; document.body.style.overflow = ''; }
  cam.shoot.addEventListener('click', () => {
    const v = cam.video, w = v.videoWidth, h = v.videoHeight; if (!w || !h) return;
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    if (v.classList.contains('mirror')){ g.translate(w, 0); g.scale(-1, 1); }           // keep the photo as the person saw it
    g.drawImage(v, 0, 0, w, h);
    shot = { img: c, iw: w, ih: h, cx: w/2, cy: h/2, z: 1 }; kept = null; el.zoom.value = 1; closeCamera(); paint(); el.frame.focus();
  });
  cam.flip.addEventListener('click', () => { facing = facing === 'user' ? 'environment' : 'user'; startStream(); });
  $('#cam-cancel').addEventListener('click', () => { closeCamera(); el.frame.focus(); });
  $('#cam-app').addEventListener('click', () => { closeCamera(); el.camera.click(); });
  $('#cam-file').addEventListener('click', () => { closeCamera(); el.library.click(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !cam.box.hidden){ closeCamera(); el.frame.focus(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && !cam.box.hidden) closeCamera(); });
  addEventListener('pagehide', stopStream);

  /* ---------- sending ---------- */
  let mine = null;          // my entry, as the server has it
  el.form.addEventListener('submit', async e => {
    e.preventDefault();
    const name = el.name.value.replace(/\s+/g, ' ').trim(), vertical = el.vertical.value, commitment = el.text.value.replace(/\s+/g, ' ').trim();
    if (!name) return problem('Please add your name.', el.name);
    if (!vertical) return problem('Please choose your vertical.', el.vertical);
    if (!commitment) return problem('Please write your commitment.', el.text);
    if (commitment.length > TEXT_MAX) return problem('Please shorten your commitment a little.', el.text);
    const body = { name, vertical, commitment };
    let thumbUrl = '';
    if (shot){ try { const r = sourceRect(); const big = scaled(shot.img, r.x, r.y, r.w, r.h, PHOTO.w, PHOTO.h), small = scaled(big, 0, 0, PHOTO.w, PHOTO.h, THUMB.w, THUMB.h);
        body.photo = b64(big, PHOTO.q); body.thumb = b64(small, THUMB.q); thumbUrl = 'data:image/jpeg;base64,' + body.thumb; }
      catch (err){ return problem('That photo could not be prepared. Please take it again.'); } }
    else if (kept){ body.keepPhoto = true; thumbUrl = kept; }
    problem(''); el.go.disabled = true; el.go.textContent = 'Adding you…';
    try {
      const r = await fetch(API + 'entry', { method: 'POST', headers: { 'content-type': 'application/json', 'x-gfko': '1' }, body: JSON.stringify(body) });
      const out = await r.json().catch(() => ({}));
      if (r.status === 401 || out.denied){ draft.save({ name, vertical, commitment }); return toSignIn(); }   // keep the words while they sign in again
      if (!r.ok) throw new Error(out.error || 'That did not go through. Please try again.');
      draft.clear();
      mine = { id: out.id, name, vertical, commitment, thumb: thumbUrl }; done(true, true);
    } catch (err){ problem(err instanceof TypeError ? 'No connection. Please check your signal and try again.' : err.message); }
    finally { el.go.disabled = false; el.go.textContent = mine ? 'Save my changes' : 'Add me to the wall'; }
  });

  function initials(name){ const p = String(name || '').trim().split(/\s+/).filter(Boolean); return p.length ? ((Array.from(p[0])[0] || '') + (p.length > 1 ? Array.from(p[p.length - 1])[0] : '')).toUpperCase() : ''; }
  function done(canChange, fresh){
    $('#d-text').textContent = mine.commitment; $('#d-name').textContent = mine.name; $('#d-vert').textContent = mine.vertical;
    const im = $('#d-photo'), ini = $('#d-ini');
    if (mine.thumb){ im.classList.toggle('fresh', !!fresh); im.src = mine.thumb; im.alt = 'Your photo'; im.hidden = false; ini.hidden = true; } else { im.hidden = true; ini.hidden = false; ini.textContent = initials(mine.name); }
    $('#b-change').hidden = !canChange; show('#s-done'); scrollTo(0, 0);
  }
  $('#b-change').addEventListener('click', () => {
    el.name.value = mine.name; el.vertical.value = mine.vertical; el.text.value = mine.commitment; counter();
    shot = null; kept = mine.thumb || null; paint(); el.go.textContent = 'Save my changes'; problem(''); show('#s-form'); scrollTo(0, 0);
  });

  /* ---------- start ---------- */
  async function start(){
    let me = null, status = 0;
    try { const r = await fetch(API + 'me', { cache: 'no-store' }); status = r.status; me = await r.json(); } catch (e){ return show('#s-offline'); }
    if (status === 401 || status === 403) return toSignIn();
    if (status !== 200 || !me) return show('#s-offline');
    $('#who').textContent = me.email; $('#account').hidden = false;
    $('#a-wall').hidden = !me.wall; $('#a-review').hidden = !me.organiser;
    if (me.entry){ mine = { id: me.entry.id, name: me.entry.name, vertical: me.entry.vertical, commitment: me.entry.commitment, thumb: me.entry.thumb ? 'data:image/jpeg;base64,' + me.entry.thumb : '' }; return done(me.open); }
    if (!me.open) return show('#s-closed');
    const kept0 = draft.take();
    if (kept0){ el.name.value = kept0.name || ''; el.vertical.value = kept0.vertical || ''; el.text.value = kept0.commitment || ''; counter(); problem('You were signed out before this was saved. Your words are still here: add your photo again and press the button.'); }
    if (!el.name.value && me.suggestedName) el.name.value = me.suggestedName;
    paint(); show('#s-form');
  }
  $('#b-retry').addEventListener('click', start);
  start();
})();
