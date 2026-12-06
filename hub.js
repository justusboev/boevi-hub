'use strict';
/* BÖVI Hub (iPad/iPhone): Pakete aus der MSV Cloud wie im Organiser ansehen, Fahnen und Notizen setzen.
   Daten über den Vermittler (Cloudflare), Videos direkt von der MSV Cloud. Rückmeldungen gehen an BÖVI zurück. */

const $ = (s) => document.querySelector(s);
const LS = { get: (k, d = null) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }, del: (k) => { try { localStorage.removeItem(k); } catch {} } };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (s) => { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
const fmtC = (t) => { t = Math.max(0, t || 0); const m = Math.floor(t / 60), s = Math.floor(t % 60), c = Math.floor((t % 1) * 100); return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(c).padStart(2, '0')}`; };
const fmtDate = (iso) => { try { const d = new Date(iso); return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' }) + ' ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
function toast(t, ms = 2400) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), ms); }
function show(id) { for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id; document.body.classList.remove('full'); }

// ---------------------------------------------------------------- Hell / Dunkel
function setTheme(t) { LS.set('hub-theme', t); document.documentElement.classList.toggle('light', t === 'hell'); document.querySelector('meta[name=theme-color]').content = t === 'hell' ? '#ffffff' : '#1e1e1e'; }
const toggleTheme = () => { setTheme(document.documentElement.classList.contains('light') ? 'dunkel' : 'hell'); toast(document.documentElement.classList.contains('light') ? 'Helle Ansicht' : 'Dunkle Ansicht', 1200); };

// ---------------------------------------------------------------- Verbindung (Link: #w=Vermittler&r=Paket-Link&f=Rückmelde-Link)
let CFG = LS.get('hub-cfg2', {});
if (!CFG.w && location.protocol === 'https:' && /workers\.dev$|pages\.dev$/.test(location.hostname)) CFG.w = location.origin;
// Verbindung aus dem Link lesen (#… oder ?…) und in der Adresse lassen: iPhone/iPad legen die App mit genau dieser Adresse
// auf den Home-Bildschirm, und die Home-Bildschirm-App hat einen eigenen Speicher.
{ const h = new URLSearchParams(location.hash.slice(1)), q = new URLSearchParams(location.search), src = h.get('w') && h.get('r') ? h : q;
  if (src.get('w') && src.get('r')) { CFG = { ...CFG, w: src.get('w').replace(/\/+$/, ''), r: src.get('r'), f: src.get('f') || '' }; LS.set('hub-cfg2', CFG); }
  if (CFG.w && CFG.r) { const want = `?${new URLSearchParams({ w: CFG.w, r: CFG.r, f: CFG.f || '' })}`; if (location.search !== want || location.hash) history.replaceState(null, '', location.pathname + want); } }
const api = (path, q) => `${CFG.w}/api/${path}?${new URLSearchParams(q)}`;
async function getJson(p, tok = CFG.r) {
  let r;
  try { r = await fetch(api('json', { t: tok, p }), { headers: { 'X-Pw': CFG.pw || '' }, cache: 'no-store' }); }
  catch { throw new Error('Keine Verbindung zum Hub'); }
  if (r.status === 401) throw Object.assign(new Error('Passwort falsch'), { login: true });
  if (!r.ok) return null;
  return r.json();
}
const fileUrl = (p) => api('file', { t: CFG.r, p, x: CFG.pw || '' });

// ---------------------------------------------------------------- Zustand
const ST = { me: LS.get('hub-me'), idx: LS.get('hub-idx'), pkg: null, man: null, cur: null, fb: {}, fbDirty: false, seen: LS.get('hub-seen', {}), q: '', filt: 'all',
  mode: LS.get('hub-mode', 'through'), rate: LS.get('hub-rate', 1) };
const net = () => { const el = $('#net'); if (el) el.textContent = navigator.onLine ? '' : 'offline'; };
addEventListener('online', () => { net(); fbFlush(); }); addEventListener('offline', net);

// ---------------------------------------------------------------- Paketliste (neueste oben: Namen beginnen mit dem Datum)
async function loadList(quiet) {
  show('sList'); net(); renderList();
  if (!navigator.onLine) return;
  try { const idx = await getJson('index.json'); ST.idx = idx || { pakete: [] }; LS.set('hub-idx', ST.idx); renderList(); }
  catch (e) { if (e.login) return needLogin(e.message); if (!quiet) toast(e.message); }
}
async function renderList() {
  const el = $('#pkgList');
  let L = ((ST.idx && ST.idx.pakete) || []).slice().sort((a, b) => String(b.name).localeCompare(String(a.name), 'de', { numeric: true }));
  const offl = await offlineSet();
  const q = ST.q.trim().toLowerCase();
  if (q) L = L.filter((p) => String(p.name).toLowerCase().includes(q));
  if (ST.filt === 'new') L = L.filter((p) => ST.seen[p.id] !== p.updated);
  if (ST.filt === 'offl') L = L.filter((p) => offl.has(p.id));
  if (ST.filt === 'flag') L = L.filter((p) => Object.keys(LS.get('hub-fb:' + p.id, {})).length);
  if (!L.length) { el.innerHTML = `<div class="empty">${!ST.idx ? 'Lade …' : q || ST.filt !== 'all' ? 'Nichts gefunden.' : 'Noch keine Pakete im Hub.'}</div>`; return; }
  el.innerHTML = L.map((p) => {
    const nf = Object.keys(LS.get('hub-fb:' + p.id, {})).length;
    return `<button class="pk" data-p="${esc(p.id)}"><span class="th" style="${p.thumb ? `background-image:url('${esc(p.thumb)}')` : ''}">${ST.seen[p.id] !== p.updated ? '<span class="tag new">NEU</span>' : ''}</span>
      <span class="inf"><b>${esc(p.name)}</b><span class="meta">${p.clips || 0} Clips · ${fmt(p.dur)} · ${esc(fmtDate(p.updated))}</span>
      <span class="tags">${offl.has(p.id) ? '<span class="tag offl">auf dem Gerät</span>' : ''}${nf ? `<span class="tag fl">⚑ ${nf}</span>` : ''}</span></span></button>`;
  }).join('');
  el.querySelectorAll('.pk').forEach((b) => (b.onclick = () => openPkg(b.dataset.p)));
}

// ---------------------------------------------------------------- Offline (Cache)
const MEDIA = 'boevi-hub-media';
const mKey = (pkg, f) => new URL(`media/${pkg}/${f}`, location.href).href;
async function offlineSet() { const s = new Set(); try { const c = await caches.open(MEDIA); for (const r of await c.keys()) { const m = /\/media\/([^/]+)\//.exec(r.url); if (m) s.add(m[1]); } } catch {} return s; }
async function cachedBlob(pkg, f) { try { const c = await caches.open(MEDIA); const r = await c.match(mKey(pkg, f)); return r ? r.blob() : null; } catch { return null; } }

// ---------------------------------------------------------------- Paket öffnen
async function openPkg(id) {
  ST.pkg = id; ST.man = LS.get('hub-pkg:' + id); ST.fb = LS.get('hub-fb:' + id, {}); ST.cur = null;
  show('sPkg'); $('#pName').textContent = ST.man ? ST.man.name : '…'; $('#sync').textContent = '';
  renderTl();
  if (navigator.onLine) {
    try {
      const man = await getJson(`pakete/${id}/paket.json`);
      if (man) { ST.man = man; LS.set('hub-pkg:' + id, man); }
      if (ST.me && CFG.f && !LS.get('hub-fbdirty:' + id)) { const fb = await getJson(`${id}/${fbName()}`, CFG.f).catch(() => null); if (fb && fb.flags) { ST.fb = { ...fb.flags, ...ST.fb }; LS.set('hub-fb:' + id, ST.fb); } }
    } catch (e) { if (e.login) return needLogin(e.message); toast(e.message); }
  }
  if (!ST.man) { $('#tl').innerHTML = '<div class="empty">Paket nicht gefunden. Es wurde vielleicht gelöscht.</div>'; return; }
  // "gesehen" an den Analysten melden
  if (ST.seen[id] !== ST.man.updated) { ST.seen[id] = ST.man.updated; LS.set('hub-seen', ST.seen); }
  LS.set('hub-seenat:' + id, new Date().toISOString()); LS.set('hub-fbdirty:' + id, true); setTimeout(fbFlush, 400);
  $('#pName').textContent = ST.man.name;
  renderTl(); updOfflineBtn(); updModeBtns();
  const all = clipsAll(); if (all[0]) selectClip(all[0].c.id, false);
}
const clipsAll = () => (ST.man ? ST.man.rows.flatMap((row, ri) => row.clips.map((c) => ({ row, ri, c }))) : []);
const clipLabel = (c) => { const n = String(c.name || '').trim(); return n && n !== String(c.nr) ? (/^\d+\s*\|/.test(n) ? n : `${c.nr} | ${n}`) : String(c.nr); };

// ---------------------------------------------------------------- Organiser-Zeilen
function renderTl() {
  const el = $('#tl'); if (!ST.man) { el.innerHTML = '<div class="empty">Lade …</div>'; return; }
  const total = clipsAll().reduce((x, y) => x + (y.c.dur || 0), 0) || 1;
  const pxs = Math.max(14, Math.min(60, (innerWidth * 1.6) / Math.max(30, total / Math.max(1, ST.man.rows.length)))); // Pixel pro Sekunde
  el.innerHTML = ST.man.rows.map((row, ri) => {
    const isCur = row.clips.some((c) => c.id === ST.cur);
    return `<div class="orow${isCur ? ' cur' : ''}" style="--gc:${esc(row.color || '#9aa4b2')}"><div class="rn">${ri + 1}</div><div class="rname">${esc(row.name)}</div><div class="clips">${row.clips.map((c) => {
      const fb = ST.fb[c.id] || {}, w = Math.max(44, Math.round((c.dur || 3) * pxs));
      return `<div class="clip${c.slide ? ' slide' : ''}${c.id === ST.cur ? ' cur' : ''}" data-c="${esc(c.id)}" style="width:${w}px">${c.id === ST.cur ? '▶' : ''}${fb.f ? '<b class="fl">⚑</b>' : ''}${fb.n ? '<b class="nt">●</b>' : ''}<span>${esc(clipLabel(c))}</span></div>`;
    }).join('')}</div></div>`;
  }).join('');
  el.querySelectorAll('.clip').forEach((d) => (d.onclick = () => selectClip(d.dataset.c, true)));
  const cur = el.querySelector('.clip.cur'); if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// ---------------------------------------------------------------- Abspielen
const V = () => $('#vid');
let blobUrl = null;
function curInfo() { const all = clipsAll(), i = all.findIndex((x) => x.c.id === ST.cur); return { all, i, x: all[i] }; }
async function selectClip(cid, play) {
  ST.cur = cid; const { x } = curInfo(); if (!x) return;
  renderTl(); updCap();
  const v = V(), msg = $('#vmsg'); msg.hidden = true;
  if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = null; }
  let src = null;
  const b = await cachedBlob(ST.pkg, x.c.file); if (b) src = blobUrl = URL.createObjectURL(b);
  if (!src) {
    if (!navigator.onLine) { v.removeAttribute('src'); v.load(); msg.textContent = 'Offline: dieses Paket ist nicht aufs Gerät geladen.'; msg.hidden = false; return; }
    src = x.c.url || fileUrl(`pakete/${ST.pkg}/${x.c.file}`);
  }
  if (ST.cur !== cid) return;
  v.src = src; v.load(); v.playbackRate = ST.rate;
  if (play) v.play().catch(() => {});
}
function step(d, play = true) { const { all, i } = curInfo(); const n = all[i + d]; if (n) selectClip(n.c.id, play); }
function updCap() {
  const { x } = curInfo(); if (!x) return;
  $('#lower').textContent = `#${x.c.nr} ${x.row.name}`;
  const fb = ST.fb[x.c.id] || {};
  $('#btnFlag').classList.toggle('on', !!fb.f); $('#btnNote').classList.toggle('on', !!fb.n);
}
function tick() {
  const v = V(), d = v.duration || 0, t = v.currentTime || 0, p = d ? Math.min(1, t / d) : 0;
  $('#progI').style.width = p * 100 + '%'; $('#progK').style.left = p * 100 + '%';
  $('#time').textContent = `${fmtC(t)} / ${fmtC(d)}`;
  const pl = v.paused; if ($('#cPlay').dataset.p !== String(pl)) { $('#cPlay').dataset.p = String(pl); $('#cPlay').innerHTML = pl ? '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M7 4h4v16H7zM14 4h4v16h-4z"/></svg>'; }
}
const MODES = [['through', 'Durchlaufen', '→'], ['pause', 'Nach Clip pausieren', '⏸'], ['loop', 'Clip wiederholen', '↻']];
function updModeBtns() { const m = MODES.find((x) => x[0] === ST.mode) || MODES[0]; $('#cMode').textContent = m[2]; $('#cMode').title = m[1]; $('#cRate').textContent = (ST.rate === 0.5 ? '½' : ST.rate) + '×'; }
function menu(anchor, items) {
  const el = $('#menu'), r = anchor.getBoundingClientRect();
  el.innerHTML = items.map((it, i) => `<button data-i="${i}" class="${it.on ? 'on' : ''}">${esc(it.label)}</button>`).join('');
  el.hidden = false; el.style.left = Math.max(8, Math.min(innerWidth - 220, r.right - 210)) + 'px'; el.style.top = 'auto'; el.style.bottom = (innerHeight - r.top + 6) + 'px';
  el.querySelectorAll('button').forEach((b) => (b.onclick = () => { el.hidden = true; items[+b.dataset.i].fn(); }));
  setTimeout(() => addEventListener('pointerdown', function off(e) { if (!el.contains(e.target)) { el.hidden = true; removeEventListener('pointerdown', off, true); } }, true), 0);
}
function wirePlayer() {
  const v = V();
  ['timeupdate', 'play', 'pause', 'loadedmetadata', 'seeked'].forEach((e) => v.addEventListener(e, tick));
  v.addEventListener('loadedmetadata', () => { v.playbackRate = ST.rate; });
  v.addEventListener('ended', () => { if (ST.mode === 'loop') { v.currentTime = 0; v.play().catch(() => {}); } else if (ST.mode === 'through') step(1); });
  v.addEventListener('error', () => {
    const { x } = curInfo(); if (!x || blobUrl || !navigator.onLine) return;
    const alt = fileUrl(`pakete/${ST.pkg}/${x.c.file}`); if (v.src !== alt) { v.src = alt; v.load(); v.play().catch(() => {}); }
  });
  $('#cPlay').onclick = () => (v.paused ? v.play().catch(() => {}) : v.pause());
  $('#cPrev').onclick = () => (v.currentTime > 1.5 ? (v.currentTime = 0) : step(-1));
  $('#cNext').onclick = () => step(1);
  $('#cBack').onclick = () => (v.currentTime = Math.max(0, v.currentTime - 5));
  $('#cFwd').onclick = () => (v.currentTime = Math.min(v.duration || 0, v.currentTime + 5));
  $('#stage').onclick = (e) => { if (e.target === v) v.paused ? v.play().catch(() => {}) : v.pause(); };
  // orange Leiste ziehen (nur innerhalb des Clips)
  const pr = $('#prog');
  const seek = (e) => { const r = pr.getBoundingClientRect(); if (v.duration) { v.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * v.duration; tick(); } };
  pr.addEventListener('pointerdown', (e) => { const was = !v.paused; v.pause(); pr.setPointerCapture(e.pointerId); seek(e); const mv = (ev) => seek(ev); const up = () => { pr.removeEventListener('pointermove', mv); pr.removeEventListener('pointerup', up); pr.removeEventListener('pointercancel', up); if (was) v.play().catch(() => {}); }; pr.addEventListener('pointermove', mv); pr.addEventListener('pointerup', up); pr.addEventListener('pointercancel', up); });
  $('#cMode').onclick = (e) => menu(e.currentTarget, MODES.map(([k, l]) => ({ label: l, on: ST.mode === k, fn: () => { ST.mode = k; LS.set('hub-mode', k); updModeBtns(); toast(l, 1200); } })));
  $('#cRate').onclick = (e) => menu(e.currentTarget, [0.5, 1, 2].map((r) => ({ label: `${r === 0.5 ? '½' : r}× Tempo`, on: ST.rate === r, fn: () => { ST.rate = r; LS.set('hub-rate', r); v.playbackRate = r; updModeBtns(); } })));
  $('#cFull').onclick = () => { document.body.classList.toggle('full'); };
  addEventListener('resize', () => { if (!$('#sPkg').hidden) renderTl(); });
}

// ---------------------------------------------------------------- Fahnen, Notizen, "gesehen" (gehen zurück an BÖVI)
const fbName = () => (ST.me && ST.me.name ? ST.me.name.toLowerCase().replace(/[^a-z0-9äöüß._-]+/gi, '_') : 'co') + '.json';
function setFb(cid, ch) {
  const o = { ...(ST.fb[cid] || {}), ...ch, t: new Date().toISOString() };
  if (!o.f && !o.n) delete ST.fb[cid]; else ST.fb[cid] = o;
  LS.set('hub-fb:' + ST.pkg, ST.fb); ST.fbDirty = true; LS.set('hub-fbdirty:' + ST.pkg, true);
  renderTl(); updCap(); clearTimeout(setFb.t); setFb.t = setTimeout(fbFlush, 1200);
}
async function fbFlush(pk = ST.pkg) {
  if (!pk || !LS.get('hub-fbdirty:' + pk)) return;
  const sy = $('#sync'), mine = pk === ST.pkg;
  if (!navigator.onLine) { if (mine) sy.textContent = 'wird gesendet, sobald Netz da ist'; return; }
  try {
    if (!CFG.f) throw new Error('kein Rückmelde-Link');
    const body = JSON.stringify({ v: 1, pkg: pk, by: ST.me || {}, at: new Date().toISOString(), seen: LS.get('hub-seenat:' + pk), flags: LS.get('hub-fb:' + pk, {}) });
    const r = await fetch(api('put', { t: CFG.f, p: `${pk}/${fbName()}` }), { method: 'PUT', headers: { 'X-Pw': CFG.pw || '', 'Content-Type': 'application/json' }, body });
    if (r.status === 401) throw Object.assign(new Error('Passwort falsch'), { login: true });
    if (!r.ok) throw new Error('Fehler ' + r.status);
    LS.del('hub-fbdirty:' + pk); if (mine) { ST.fbDirty = false; if (Object.keys(ST.fb).length) { sy.textContent = '✓ beim Analysten'; sy.classList.add('ok'); } }
  } catch (e) { if (e.login) return needLogin(e.message); if (mine) sy.textContent = 'Senden später …'; setTimeout(() => fbFlush(pk), 15000); }
}

// ---------------------------------------------------------------- Aufs Gerät laden
async function updOfflineBtn() { const s = await offlineSet(); $('#btnOffline').innerHTML = s.has(ST.pkg) ? '✓<span>Auf dem Gerät</span>' : '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg><span>Laden</span>'; }
async function offlineToggle() {
  const s = await offlineSet(), c = await caches.open(MEDIA), pk = ST.pkg;
  if (s.has(pk)) { if (!confirm('Paket vom Gerät löschen? (Bleibt im Hub)')) return; for (const r of await c.keys()) if (r.url.includes(`/media/${pk}/`)) await c.delete(r); toast('Vom Gerät gelöscht'); return updOfflineBtn(); }
  if (!navigator.onLine) return toast('Dafür braucht es Netz');
  const L = clipsAll(); let i = 0;
  try {
    for (const { c: cl } of L) {
      i++; $('#btnOffline').innerHTML = `<span>${i}/${L.length}</span>`;
      if (await c.match(mKey(pk, cl.file))) continue;
      const r = await fetch(fileUrl(`pakete/${pk}/${cl.file}`)); if (!r.ok) throw new Error('Download fehlgeschlagen');
      await c.put(mKey(pk, cl.file), new Response(await r.blob(), { headers: { 'Content-Type': 'video/mp4' } }));
    }
    toast('Paket ist jetzt auf dem Gerät'); if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  } catch (e) { toast('Laden: ' + e.message); }
  updOfflineBtn();
}

// ---------------------------------------------------------------- Start
function needLogin(err) {
  show('sLogin');
  const ok = !!(CFG.w && CFG.r);
  $('#loginForm').hidden = !ok;
  $('#loginTxt').textContent = ok ? 'Dein Name und das Passwort vom Analysten.' : 'Bitte den Link vom Analysten einmal hier öffnen.';
  if (ST.me) $('#inName').value = ST.me.name;
  const e = $('#loginErr'); e.hidden = !err; if (err) e.textContent = err;
}
async function doLogin() {
  const name = $('#inName').value.trim(), pw = $('#inPw').value;
  if (!name || !pw) return needLogin('Bitte Name und Passwort eingeben');
  CFG.pw = pw; $('#btnLogin').disabled = true;
  try {
    const idx = await getJson('index.json');
    ST.me = { name }; LS.set('hub-me', ST.me); LS.set('hub-cfg2', CFG);
    ST.idx = idx || { pakete: [] }; LS.set('hub-idx', ST.idx);
    $('#inPw').value = ''; loadList(true);
  } catch (e) { CFG.pw = ''; needLogin(e.message); }
  finally { $('#btnLogin').disabled = false; }
}
async function boot() {
  wirePlayer();
  $('#btnLogin').onclick = () => doLogin();
  $('#inPw').addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });
  $('#btnLogout').onclick = () => { if (!confirm('Abmelden?')) return; CFG.pw = ''; LS.set('hub-cfg2', CFG); needLogin(); };
  $('#btnReload').onclick = () => loadList();
  $('#btnTheme').onclick = toggleTheme; $('#btnTheme2').onclick = toggleTheme;
  $('#btnBack').onclick = () => { V().pause(); fbFlush(); loadList(true); };
  $('#btnFlag').onclick = () => { if (ST.cur) setFb(ST.cur, { f: !(ST.fb[ST.cur] && ST.fb[ST.cur].f) }); };
  $('#btnNote').onclick = () => { if (!ST.cur) return; $('#noteTxt').value = (ST.fb[ST.cur] && ST.fb[ST.cur].n) || ''; $('#noteDlg').hidden = false; setTimeout(() => $('#noteTxt').focus(), 50); };
  $('#noteCan').onclick = () => ($('#noteDlg').hidden = true);
  $('#noteOk').onclick = () => { $('#noteDlg').hidden = true; setFb(ST.cur, { n: $('#noteTxt').value.trim() }); };
  $('#btnOffline').onclick = () => offlineToggle();
  $('#q').oninput = (e) => { ST.q = e.target.value; renderList(); };
  document.querySelectorAll('#chips button').forEach((b) => (b.onclick = () => { ST.filt = b.dataset.f; document.querySelectorAll('#chips button').forEach((x) => x.classList.toggle('on', x === b)); renderList(); }));
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  setTimeout(() => $('#splash').classList.add('out'), 700);
  if (!CFG.w || !CFG.r || !CFG.pw || !ST.me) return needLogin();
  loadList();
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('hub-fbdirty:')) fbFlush(k.slice(12)); }
}
boot();
