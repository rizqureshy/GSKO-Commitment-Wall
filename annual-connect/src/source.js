/* Global Field Kick Off — where the wall gets its people.
   Three sources, tried in this order, all giving the wall the same shape of adapter:

     baked   wall-data/data.json beside the page. The final, approved wall: fixed, no network beyond this folder.
             This is what the Docker image serves.
     live    api/wall on the collecting site. The organiser's private wall while entries come in; it asks for
             changes every 20 seconds, so new people arrive and hidden ones leave.
     sample  fictional people from data.js. Used when neither of the above exists (a preview, GitHub Pages),
             or when the address has ?sample=1 or ?n=<count>.

   In the first two a person's "theme" is their vertical. */
window.AC = window.AC || {};
(function (AC) {
  'use strict';
  const CFG = AC.CONFIG || {};
  const slug = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'other';
  const POLL = 20000;

  function themesFrom(list){ const themes = [], seen = new Set(); list.forEach(v => { const id = slug(v); if (v && !seen.has(id)){ seen.add(id); themes.push({ id, label: v }); } }); return themes; }

  /* Shared by baked and live: a list, subscribers, and themes that grow if an unknown vertical turns up. */
  function makeAdapter(kind, verticals){
    const themes = themesFrom(verticals || []); let items = []; const subs = new Set(); const byId = new Map();
    const a = {
      kind, themes, real: true,
      list(){ return items.slice(); },
      subscribe(fn){ subs.add(fn); return () => subs.delete(fn); },
      emit(ev){ subs.forEach(fn => fn(ev)); },
      theme(vertical){ const id = slug(vertical); if (!themes.some(t => t.id === id)) themes.push({ id, label: String(vertical || 'Other') }); return id; },
      put(c){ const old = byId.get(c.id); byId.set(c.id, c); if (old) items = items.map(x => x.id === c.id ? c : x); else items = items.concat([c]); return !old; },
      drop(id){ if (!byId.has(id)) return false; byId.delete(id); items = items.filter(x => x.id !== id); return true; },
      has(id){ return byId.has(id); }, get(id){ return byId.get(id); }
    };
    return a;
  }

  /* ---------- baked ---------- */
  async function openBaked(){
    let data; try { const r = await fetch('wall-data/data.json', { cache: 'no-store' }); if (!r.ok) return null; data = await r.json(); } catch (e){ return null; }
    if (!data || !Array.isArray(data.entries)) return null;
    const a = makeAdapter('baked', (data.verticals && data.verticals.length ? data.verticals : CFG.verticals) || []);
    data.entries.forEach(e => { if (!e || !/^[a-z0-9]{6,32}$/.test(e.id)) return;
      a.put({ id: e.id, displayName: String(e.name || ''), commitment: String(e.commitment || ''), themeIds: [a.theme(e.vertical)],
        portrait: e.photo ? { thumb: 'wall-data/thumbs/' + e.id + '.jpg', full: 'wall-data/photos/' + e.id + '.jpg' } : null, submittedAt: e.created || 0, eligible: true }); });
    a.bakedAt = data.bakedAt || '';
    return a;
  }

  /* ---------- live ---------- */
  async function openLive(params){
    const k = params.get('k') || ''; const q = k ? 'k=' + encodeURIComponent(k) + '&' : '';
    const a = makeAdapter('live', CFG.verticals || []);
    const seen = new Map();                    // id -> updated
    let cursor = { since: 0, after: '' };
    const shape = e => ({ id: e.id, displayName: e.name, commitment: e.commitment, themeIds: [a.theme(e.vertical)],
      portrait: e.photo && e.thumb ? { thumb: 'data:image/jpeg;base64,' + e.thumb, full: 'api/photo/' + e.id + (k ? '?k=' + encodeURIComponent(k) : '') } : null, submittedAt: e.created || 0, eligible: true });
    /* Read every page of changes after the cursor. Returns the events, in order. */
    async function pull(first){
      const events = [];
      for (;;){
        const r = await fetch('api/wall?' + q + 'since=' + cursor.since + '&after=' + encodeURIComponent(cursor.after), { cache: 'no-store' });
        if (!r.ok){ const err = new Error('wall ' + r.status); err.status = r.status; throw err; }
        const out = await r.json(); if (!out || !Array.isArray(out.entries)) throw new Error('wall shape');
        out.entries.forEach(e => { cursor = { since: e.updated, after: e.id }; if (seen.get(e.id) === e.updated) return; seen.set(e.id, e.updated);
          if (e.gone){ if (a.drop(e.id)) events.push({ type: 'removed', id: e.id }); return; }
          const c = shape(e); const fresh = a.put(c); if (!first) c.isNew = fresh; events.push({ type: fresh ? 'added' : 'updated', contribution: c, id: c.id }); });
        if (!out.more) break;
      }
      return events;
    }
    try { await pull(true); } catch (e){ return e.status === 403 ? { denied: true } : null; }
    let timer = 0;
    const tick = async () => { try { if (!document.hidden){ /* step back a little so a change saved in the same instant is not missed */
          cursor = { since: Math.max(0, cursor.since - 2000), after: '' }; (await pull(false)).forEach(ev => a.emit(ev)); } } catch (e){} timer = setTimeout(tick, POLL); };
    timer = setTimeout(tick, POLL);
    a.stop = () => clearTimeout(timer);
    return a;
  }

  /* ---------- choose ---------- */
  async function open(params){
    params = params || new URLSearchParams(location.search);
    const count = Math.max(0, Math.min(1200, parseInt(params.get('n') || '300', 10) || 0));
    const sample = note => { const a = AC.data.createLocalAdapter({ count }); a.real = false; if (note) a.note = note; return a; };
    if (params.get('sample') === '1' || params.has('n') || location.protocol === 'file:') return sample();
    const baked = await openBaked(); if (baked) return baked;
    const live = await openLive(params);
    if (live && live.denied) return sample('This wall link is not valid, so sample people are shown.');
    return live || sample();
  }

  AC.source = { open, slug };
})(window.AC);
