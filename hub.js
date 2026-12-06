'use strict';
/* BÖVI Hub (iPad/iPhone): Pakete aus dem OneDrive des Vereins ansehen, Fahnen und Notizen setzen.
   Anmeldung mit dem Microsoft-365-Vereinskonto (PKCE, ohne Server). Fahnen gehen in den Ordner "rueckmeldung" zurück an BÖVI. */

const $ = (s) => document.querySelector(s);
const LS = { get: (k, d = null) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }, del: (k) => { try { localStorage.removeItem(k); } catch {} } };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (s) => { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
const fmtDate = (iso) => { try { const d = new Date(iso); return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' }) + ', ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
function toast(t, ms = 2600) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), ms); }
function show(id) { for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id; }

// ---------------------------------------------------------------- Einstellungen aus dem Link (#c=…&t=…&d=…&r=…)
let CFG = LS.get('hub-cfg', {});
{ const h = new URLSearchParams(location.hash.slice(1)); if (h.get('c') && h.get('d') && h.get('r')) { CFG = { c: h.get('c'), t: h.get('t') || 'organizations', d: h.get('d'), r: h.get('r'), lb: h.get('lb') || '', gb: h.get('gb') || '' }; LS.set('hub-cfg', CFG); history.replaceState(null, '', location.pathname + location.search); } }
const LOGIN = () => CFG.lb || 'https://login.microsoftonline.com';
const GRAPH = () => CFG.gb || 'https://graph.microsoft.com/v1.0';
const REDIR = location.origin + location.pathname;
const SCOPES = 'offline_access openid profile User.Read Files.ReadWrite.All';
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rnd = (n) => b64u(crypto.getRandomValues(new Uint8Array(n)));

// ---------------------------------------------------------------- Anmeldung
let TOK = LS.get('hub-tok');
async function startLogin() {
  const v = rnd(48), st = rnd(16), ch = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
  LS.set('hub-pkce', { v, st });
  const q = new URLSearchParams({ client_id: CFG.c, response_type: 'code', redirect_uri: REDIR, response_mode: 'query', scope: SCOPES, code_challenge: ch, code_challenge_method: 'S256', state: st, prompt: 'select_account' });
  location.assign(`${LOGIN()}/${encodeURIComponent(CFG.t)}/oauth2/v2.0/authorize?${q}`);
}
async function tokenReq(p) {
  const r = await fetch(`${LOGIN()}/${encodeURIComponent(CFG.t)}/oauth2/v2.0/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: CFG.c, scope: SCOPES, ...p }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(j.error_description ? j.error_description.split('\n')[0].split(' Trace ID')[0] : `Anmeldung fehlgeschlagen (${r.status})`);
  TOK = { at: j.access_token, rt: j.refresh_token || (TOK && TOK.rt), exp: Date.now() + (j.expires_in || 3600) * 1000 }; LS.set('hub-tok', TOK); return TOK.at;
}
async function finishLogin() {
  const q = new URLSearchParams(location.search); if (!q.get('code') && !q.get('error')) return false;
  history.replaceState(null, '', location.pathname);
  const pk = LS.get('hub-pkce'); LS.del('hub-pkce');
  if (q.get('error')) throw new Error(q.get('error_description') || 'Anmeldung abgebrochen');
  if (!pk || pk.st !== q.get('state')) throw new Error('Anmeldung ungültig, bitte nochmal');
  await tokenReq({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: REDIR, code_verifier: pk.v });
  return true;
}
async function token() {
  if (!TOK) throw Object.assign(new Error('Nicht angemeldet'), { login: true });
  if (TOK.exp - 90000 > Date.now()) return TOK.at;
  if (!TOK.rt) throw Object.assign(new Error('Anmeldung abgelaufen'), { login: true });
  try { return await tokenReq({ grant_type: 'refresh_token', refresh_token: TOK.rt }); }
  catch (e) { if (!navigator.onLine) throw e; TOK = null; LS.del('hub-tok'); throw Object.assign(new Error('Bitte neu anmelden'), { login: true }); }
}
async function g(method, path, body, headers = {}) {
  for (let a = 0; ; a++) {
    const at = await token();
    const r = await fetch(path.startsWith('http') ? path : GRAPH() + path, { method, headers: { Authorization: `Bearer ${at}`, ...headers }, body });
    if (r.status === 401 && a === 0) { TOK.exp = 0; continue; }
    if ((r.status === 429 || r.status >= 500) && a < 3) { await new Promise((ok) => setTimeout(ok, (+r.headers.get('retry-after') || 2 ** a) * 1000)); continue; }
    if (r.status === 404) return null;
    if (!r.ok) { const j = await r.json().catch(() => null); throw new Error((j && j.error && j.error.message) || `OneDrive-Fehler ${r.status}`); }
    return r.status === 204 ? null : r.json();
  }
}
const encP = (p) => p.split('/').map(encodeURIComponent).join('/');
const item = (p) => `/drives/${encodeURIComponent(CFG.d)}/items/${encodeURIComponent(CFG.r)}:/${encP(p)}:`;
async function getJson(p) {
  const it = await g('GET', item(p)); if (!it) return null;
  const url = it['@microsoft.graph.downloadUrl'];
  const r = url ? await fetch(url) : null;
  if (r && r.ok) return r.json();
  // Ersatzweg ohne direkte Download-Adresse
  const at = await token(); const r2 = await fetch(GRAPH() + item(p) + '/content', { headers: { Authorization: `Bearer ${at}` } });
  return r2.ok ? r2.json() : null;
}

// ---------------------------------------------------------------- Zustand
const ST = { me: LS.get('hub-me'), idx: LS.get('hub-idx'), pkg: null, man: null, files: {}, filesAt: 0, cur: null, open: new Set(), tab: 'clips', fb: {}, fbDirty: false, seen: LS.get('hub-seen', {}) };
const net = () => { const el = $('#net'); if (el) { el.textContent = navigator.onLine ? '' : 'offline'; el.classList.toggle('off', !navigator.onLine); } };
addEventListener('online', () => { net(); fbFlush(); }); addEventListener('offline', net);

// ---------------------------------------------------------------- Paketliste
async function loadList(quiet) {
  show('sList'); net();
  $('#who').textContent = ST.me ? `Angemeldet: ${ST.me.name}` : '';
  renderList();
  if (!navigator.onLine) return;
  try {
    if (!ST.me) { const me = await g('GET', '/me?$select=displayName,mail,userPrincipalName'); ST.me = { name: me.displayName || '', mail: (me.mail || me.userPrincipalName || '').toLowerCase() }; LS.set('hub-me', ST.me); $('#who').textContent = `Angemeldet: ${ST.me.name}`; }
    const idx = await getJson('index.json');
    ST.idx = idx || { pakete: [] }; LS.set('hub-idx', ST.idx); renderList();
  } catch (e) { if (e.login) return needLogin(); if (!quiet) toast(e.message); }
}
async function renderList() {
  const L = (ST.idx && ST.idx.pakete) || [], el = $('#pkgList');
  if (!L.length) { el.innerHTML = `<div class="empty">${ST.idx ? 'Noch keine Pakete im Hub.' : 'Lade …'}</div>`; return; }
  const offl = await offlineSet();
  el.innerHTML = L.map((p) => `<button class="pk" data-p="${esc(p.id)}"><b>${esc(p.name)}</b><span class="meta">${p.clips || 0} Clips · ${fmt(p.dur)} · ${esc(fmtDate(p.updated))}${p.by ? ` · ${esc(p.by)}` : ''}</span><span class="tags">${ST.seen[p.id] !== p.updated ? '<span class="tag new">NEU</span>' : ''}${offl.has(p.id) ? '<span class="tag offl">auf dem iPad</span>' : ''}</span></button>`).join('');
  el.querySelectorAll('.pk').forEach((b) => (b.onclick = () => openPkg(b.dataset.p)));
}

// ---------------------------------------------------------------- Offline (Cache)
const MEDIA = 'boevi-hub-media';
const mKey = (pkg, f) => new URL(`media/${pkg}/${f}`, location.href).href;
async function offlineSet() { const s = new Set(); try { const c = await caches.open(MEDIA); for (const r of await c.keys()) { const m = /\/media\/([^/]+)\//.exec(r.url); if (m) s.add(m[1]); } } catch {} return s; }
async function cachedBlob(pkg, f) { try { const c = await caches.open(MEDIA); const r = await c.match(mKey(pkg, f)); return r ? r.blob() : null; } catch { return null; } }

// ---------------------------------------------------------------- Paket öffnen
async function refreshFiles() {
  const out = {}; let url = item(`pakete/${ST.pkg}`) + '/children?$top=999';
  while (url) { const j = await g('GET', url); if (!j) break; for (const f of j.value || []) out[f.name] = { id: f.id, url: f['@microsoft.graph.downloadUrl'], size: f.size }; url = j['@odata.nextLink'] || null; }
  ST.files = out; ST.filesAt = Date.now();
}
async function openPkg(id) {
  ST.pkg = id; ST.man = LS.get('hub-pkg:' + id); ST.fb = LS.get('hub-fb:' + id, {}); ST.cur = null; ST.files = {}; ST.filesAt = 0;
  show('sPkg'); $('#pName').textContent = ST.man ? ST.man.name : '…'; $('#sync').textContent = '';
  renderRows();
  if (navigator.onLine) {
    try {
      await refreshFiles();
      const f = ST.files['paket.json']; let man = null;
      if (f && f.url) { const r = await fetch(f.url); if (r.ok) man = await r.json(); }
      if (!man) man = await getJson(`pakete/${id}/paket.json`);
      if (man) { ST.man = man; LS.set('hub-pkg:' + id, man); }
      // eigene Rückmeldung vom Server holen (falls auf anderem Gerät gesetzt)
      if (ST.me && !ST.fbDirty) { const fb = await getJson(`rueckmeldung/${id}/${fbName()}`); if (fb && fb.flags) { ST.fb = { ...fb.flags, ...ST.fb }; LS.set('hub-fb:' + id, ST.fb); } }
    } catch (e) { if (e.login) return needLogin(); toast(e.message); }
  }
  if (!ST.man) { $('#rows').innerHTML = '<div class="empty">Paket nicht gefunden. Es wurde vielleicht gelöscht.</div>'; return; }
  ST.seen[id] = ST.man.updated; LS.set('hub-seen', ST.seen);
  $('#pName').textContent = ST.man.name;
  const all = clipsAll(); if (all[0]) { ST.open.add(all[0].row.id); }
  renderRows(); updOfflineBtn();
  if (all[0]) selectClip(all[0].c.id, false);
}
const clipsAll = () => (ST.man ? ST.man.rows.flatMap((row) => row.clips.map((c) => ({ row, c }))) : []);
function renderRows() {
  const el = $('#rows'); if (!ST.man) { el.innerHTML = '<div class="empty">Lade …</div>'; return; }
  let h = '';
  ST.man.rows.forEach((row, ri) => {
    let clips = row.clips.map((c) => ({ c, nr: c.nr }));
    const rowNr = ri + 1;
    if (ST.tab === 'flags') clips = clips.filter(({ c }) => ST.fb[c.id] && (ST.fb[c.id].f || ST.fb[c.id].n));
    if (ST.tab === 'flags' && !clips.length) return;
    const open = ST.open.has(row.id) || ST.tab === 'flags';
    h += `<div class="rw" data-r="${esc(row.id)}" style="--rc:${esc(row.color || '#6b7cff')}"><span class="nr">${rowNr}</span><span class="tw">${open ? '⌄' : '›'}</span><span class="cnt">${row.clips.length}</span><span>${esc(row.name)}</span></div>`;
    if (open) for (const { c, nr } of clips) { const fb = ST.fb[c.id] || {}; h += `<div class="cl${ST.cur === c.id ? ' cur' : ''}" data-c="${esc(c.id)}" style="--rc:${esc(row.color || '#6b7cff')}"><span class="nr">${nr}</span><span class="nm">[${nr}] ${esc(row.name)}</span>${fb.n ? '<span class="nt" title="' + esc(fb.n) + '">✎</span>' : ''}${fb.f ? '<span class="fl">⚑</span>' : ''}<span class="d">${fmt(c.dur)}</span></div>`; }
  });
  el.innerHTML = h || `<div class="empty">${ST.tab === 'flags' ? 'Noch keine Fahnen gesetzt.' : 'Leeres Paket.'}</div>`;
  el.querySelectorAll('.rw').forEach((r) => (r.onclick = () => { const id = r.dataset.r; ST.open.has(id) ? ST.open.delete(id) : ST.open.add(id); renderRows(); }));
  el.querySelectorAll('.cl').forEach((r) => (r.onclick = () => selectClip(r.dataset.c, true)));
}

// ---------------------------------------------------------------- Abspielen
const V = () => $('#vid');
let blobUrl = null;
function curInfo() { const all = clipsAll(), i = all.findIndex((x) => x.c.id === ST.cur); return { all, i, x: all[i] }; }
async function selectClip(cid, play) {
  ST.cur = cid; const { x } = curInfo(); if (!x) return;
  ST.open.add(x.row.id); renderRows(); updCap();
  const v = V(), msg = $('#vmsg'); msg.hidden = true;
  if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = null; }
  let src = null;
  const b = await cachedBlob(ST.pkg, x.c.file); if (b) src = blobUrl = URL.createObjectURL(b);
  if (!src) {
    if (!navigator.onLine) { v.removeAttribute('src'); v.load(); msg.textContent = 'Offline: dieses Paket ist nicht aufs iPad geladen.'; msg.hidden = false; return; }
    try { if (!ST.files[x.c.file] || Date.now() - ST.filesAt > 40 * 60 * 1000) await refreshFiles(); } catch (e) { if (e.login) return needLogin(); }
    const f = ST.files[x.c.file]; if (!f || !f.url) { msg.textContent = 'Video nicht gefunden. Vielleicht wird das Paket gerade aktualisiert.'; msg.hidden = false; return; }
    src = f.url;
  }
  if (ST.cur !== cid) return;
  v.src = src; v.load();
  if (play) v.play().catch(() => {});
  const el = document.querySelector(`.cl[data-c="${CSS.escape(cid)}"]`); if (el) el.scrollIntoView({ block: 'nearest' });
}
function step(d) { const { all, i } = curInfo(); const n = all[i + d]; if (n) selectClip(n.c.id, true); }
function updCap() {
  const { x } = curInfo(); if (!x) return;
  $('#capTxt').textContent = `${x.row.name} · Clip ${x.c.nr}`;
  const fb = ST.fb[x.c.id] || {};
  $('#btnFlag').classList.toggle('on', !!fb.f); $('#btnNote').classList.toggle('on', !!fb.n);
}
function tick() {
  const v = V(), d = v.duration || 0, t = v.currentTime || 0;
  $('#progI').style.width = d ? (t / d * 100) + '%' : '0';
  $('#time').textContent = `${fmt(t)} / ${fmt(d)}`;
  $('#cPlay').textContent = v.paused ? '▶' : '❚❚';
}
function wirePlayer() {
  const v = V();
  ['timeupdate', 'play', 'pause', 'loadedmetadata', 'seeked'].forEach((e) => v.addEventListener(e, tick));
  v.addEventListener('ended', () => step(1));
  v.addEventListener('error', async () => {
    if (!ST.cur || blobUrl || !navigator.onLine) return;
    if (Date.now() - ST.filesAt > 30000) { try { await refreshFiles(); selectClip(ST.cur, true); } catch {} }
  });
  $('#cPlay').onclick = () => (v.paused ? v.play().catch(() => {}) : v.pause());
  $('#cPrev').onclick = () => (v.currentTime > 1.5 ? (v.currentTime = 0) : step(-1));
  $('#cNext').onclick = () => step(1);
  $('#cBack').onclick = () => (v.currentTime = Math.max(0, v.currentTime - 5));
  $('#cFwd').onclick = () => (v.currentTime = Math.min(v.duration || 0, v.currentTime + 5));
  const seek = (e) => { const r = $('#prog').getBoundingClientRect(), x = (e.touches ? e.touches[0].clientX : e.clientX) - r.left; if (v.duration) v.currentTime = Math.max(0, Math.min(1, x / r.width)) * v.duration; };
  $('#prog').addEventListener('pointerdown', (e) => { seek(e); const mv = (ev) => seek(ev); const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); });
}

// ---------------------------------------------------------------- Fahnen und Notizen (gehen zurück an BÖVI)
const fbName = () => (ST.me && ST.me.mail ? ST.me.mail.replace(/[^a-z0-9._-]+/gi, '_') : 'co') + '.json';
function setFb(cid, ch) {
  const o = { ...(ST.fb[cid] || {}), ...ch, t: new Date().toISOString() };
  if (!o.f && !o.n) delete ST.fb[cid]; else ST.fb[cid] = o;
  LS.set('hub-fb:' + ST.pkg, ST.fb); ST.fbDirty = true; LS.set('hub-fbdirty:' + ST.pkg, true);
  renderRows(); updCap(); clearTimeout(setFb.t); setFb.t = setTimeout(fbFlush, 1200);
}
async function fbFlush() {
  const pk = ST.pkg; if (!pk || !LS.get('hub-fbdirty:' + pk)) return;
  if (!navigator.onLine) { $('#sync').textContent = 'wird gesendet, sobald Netz da ist'; return; }
  $('#sync').textContent = 'sendet …'; $('#sync').classList.remove('ok');
  try {
    const body = JSON.stringify({ v: 1, pkg: pk, by: ST.me || {}, at: new Date().toISOString(), flags: LS.get('hub-fb:' + pk, {}) });
    await g('PUT', item(`rueckmeldung/${pk}/${fbName()}`) + '/content', body, { 'Content-Type': 'application/json' });
    LS.del('hub-fbdirty:' + pk); if (pk === ST.pkg) ST.fbDirty = false;
    $('#sync').textContent = '✓ an den Analysten gesendet'; $('#sync').classList.add('ok');
  } catch (e) { if (e.login) return needLogin(); $('#sync').textContent = 'Senden fehlgeschlagen, neuer Versuch gleich'; setTimeout(fbFlush, 15000); }
}

// ---------------------------------------------------------------- Aufs iPad laden
async function updOfflineBtn() { const s = await offlineSet(); $('#btnOffline').textContent = s.has(ST.pkg) ? 'Vom iPad löschen' : 'Aufs iPad laden'; }
async function offlineToggle() {
  const s = await offlineSet(), c = await caches.open(MEDIA), pk = ST.pkg;
  if (s.has(pk)) { for (const r of await c.keys()) if (r.url.includes(`/media/${pk}/`)) await c.delete(r); toast('Vom iPad gelöscht'); return updOfflineBtn(); }
  if (!navigator.onLine) return toast('Dafür braucht es Netz');
  const L = clipsAll(); let i = 0;
  try {
    await refreshFiles();
    for (const { c: cl } of L) {
      i++; $('#btnOffline').textContent = `Lade ${i}/${L.length} …`;
      if (await c.match(mKey(pk, cl.file))) continue;
      const f = ST.files[cl.file]; if (!f || !f.url) continue;
      const r = await fetch(f.url); if (!r.ok) throw new Error('Download fehlgeschlagen');
      await c.put(mKey(pk, cl.file), new Response(await r.blob(), { headers: { 'Content-Type': 'video/mp4' } }));
    }
    toast('Paket ist jetzt auf dem iPad'); if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  } catch (e) { toast('Laden: ' + e.message); }
  updOfflineBtn(); renderList();
}

// ---------------------------------------------------------------- Start
function needLogin(err) {
  show('sLogin');
  const ok = CFG.c && CFG.d && CFG.r;
  $('#btnLogin').hidden = !ok;
  $('#loginTxt').textContent = ok ? 'Mit deinem Vereinskonto (Microsoft 365) anmelden.' : 'Bitte den Link aus BÖVI einmal hier öffnen (vom Analysten).';
  const e = $('#loginErr'); e.hidden = !err; if (err) e.textContent = err;
}
async function boot() {
  wirePlayer();
  $('#btnLogin').onclick = () => startLogin();
  $('#btnLogout').onclick = () => { TOK = null; ST.me = null; LS.del('hub-tok'); LS.del('hub-me'); needLogin(); };
  $('#btnReload').onclick = () => loadList();
  $('#btnBack').onclick = () => { V().pause(); fbFlush(); loadList(true); };
  $('#btnFlag').onclick = () => { if (ST.cur) setFb(ST.cur, { f: !(ST.fb[ST.cur] && ST.fb[ST.cur].f) }); };
  $('#btnNote').onclick = () => { if (!ST.cur) return; $('#noteTxt').value = (ST.fb[ST.cur] && ST.fb[ST.cur].n) || ''; $('#noteDlg').hidden = false; setTimeout(() => $('#noteTxt').focus(), 50); };
  $('#noteCan').onclick = () => ($('#noteDlg').hidden = true);
  $('#noteOk').onclick = () => { $('#noteDlg').hidden = true; setFb(ST.cur, { n: $('#noteTxt').value.trim() }); };
  $('#btnOffline').onclick = () => offlineToggle();
  document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => { ST.tab = b.dataset.tab; document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b)); renderRows(); }));
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  setTimeout(() => $('#splash').classList.add('out'), 700);
  try { if (await finishLogin()) ST.me = null; } catch (e) { return needLogin(e.message); }
  if (!CFG.c || !TOK) return needLogin();
  loadList();
  // offene Rückmeldungen nachsenden
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('hub-fbdirty:')) { const pk = k.slice(12); const keep = ST.pkg; ST.pkg = pk; await fbFlush(); ST.pkg = keep; } }
}
boot();
