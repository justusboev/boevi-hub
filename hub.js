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
function show(id) { for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id; document.body.classList.remove('full'); const sb = document.getElementById('selBar'); if (sb && id !== 'sList') sb.hidden = true; const gb = document.getElementById('gSelBar'); if (gb && id !== 'sList') gb.hidden = true; }

// ---------------------------------------------------------------- Hell / Dunkel
function setTheme(t) { LS.set('hub-theme', t); document.documentElement.classList.toggle('light', t === 'hell'); document.querySelector('meta[name=theme-color]').content = t === 'hell' ? '#ffffff' : '#1e1e1e'; }
const toggleTheme = () => { setTheme(document.documentElement.classList.contains('light') ? 'dunkel' : 'hell'); toast(document.documentElement.classList.contains('light') ? 'Helle Ansicht' : 'Dunkle Ansicht', 1200); };

// ---------------------------------------------------------------- Verbindung (Link: #w=Vermittler&r=Paket-Link&f=Rückmelde-Link)
let CFG = LS.get('hub-cfg2', {});
if (!CFG.w && location.protocol === 'https:' && /workers\.dev$|pages\.dev$/.test(location.hostname)) CFG.w = location.origin;
// Verbindung aus dem Link lesen (#… oder ?…) und in der Adresse lassen: iPhone/iPad legen die App mit genau dieser Adresse
// auf den Home-Bildschirm, und die Home-Bildschirm-App hat einen eigenen Speicher.
var DEEP = /^#(v|g)=/.test(location.hash) ? location.hash : ''; // geteilter Link auf ein Video oder Spiel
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
const fileUrl = (p, dl, n) => api('file', { t: CFG.r, p, x: CFG.pw || '', ...(dl ? { dl: 1, n: n || p.split('/').pop() } : {}) });
// Videos kommen direkt aus der MSV Cloud: Paket-Link (base) oder bei älteren Paketen ein Link pro Clip
const clipSrc = (man, c) => c.url || (man && man.base ? man.base + encodeURIComponent(c.file) : null);

// ---------------------------------------------------------------- Zustand
const APP_VER = '2.1.1';
// Jedes Gerät hat eine feste Kennung: Fahnen gehören zum Gerät, der Name darf sich jederzeit ändern
const DEV = LS.get('hub-dev') || (() => { const d = (Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4)).replace(/[^a-z0-9]/g, ''); LS.set('hub-dev', d); return d; })();
const kzOf = (name) => { const w = String(name || 'Co').trim().split(/\s+/).filter(Boolean); return (w.length > 1 ? w[0][0] + w[w.length - 1][0] : (w[0] || 'CO').slice(0, 2)).toUpperCase(); };
const ST = { fold: LS.get('hub-fold', '*'), re: {}, me: LS.get('hub-me'), idx: LS.get('hub-idx'), pkg: null, man: null, cur: null, fb: {}, fbDirty: false, seen: LS.get('hub-seen', {}), q: '', filt: 'all',
  mode: LS.get('hub-mode', 'through'), rate: LS.get('hub-rate', 1), title: LS.get('hub-title', true), only: '', mb: {}, open: {} };
// „Vielleicht“: nur auf diesem Gerät, geht nicht an den Analysten
const isF = (cid) => !!(ST.fb[cid] && ST.fb[cid].f), isM = (cid) => !!ST.mb[cid];
// Filter beim Abspielen: '' alle, 'f' nur Fahnen, 'fm' Fahnen und Vielleicht, 'm' nur Vielleicht
const ONLY = [['', 'Alle Szenen'], ['f', 'Nur Fahnen'], ['fm', 'Fahnen und Vielleicht'], ['m', 'Nur Vielleicht']];
const hit = (cid) => (ST.only === 'f' ? isF(cid) : ST.only === 'm' ? isM(cid) : ST.only === 'fm' ? isF(cid) || isM(cid) : true);
const layout = () => LS.get('hub-layout', 'unten');
const meBy = () => ({ name: (ST.me && ST.me.name) || 'Co-Trainer', kz: (ST.me && ST.me.kz) || kzOf(ST.me && ST.me.name), dev: DEV });
const devTyp = () => /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : 'Browser';
// Beim Analysten in der Trainer-Liste melden (wer, welches Gerät, wann zuletzt)
async function devPing(force) {
  if (!CFG.f || !CFG.pw || !ST.me || !navigator.onLine) return;
  const now = Date.now(); if (!force && now - (devPing.last || 0) < 120000) return; devPing.last = now;
  const first = LS.get('hub-first') || new Date().toISOString(); LS.set('hub-first', first);
  const body = { v: 1, ...meBy(), typ: devTyp(), ver: APP_VER, first, last: new Date().toISOString(), lastPkg: LS.get('hub-lastpkg', ''), lastPkgName: LS.get('hub-lastpkgname', '') };
  try { await fetch(api('put', { t: CFG.f, p: `_geraete/g-${DEV}.json` }), { method: 'PUT', headers: { 'X-Pw': CFG.pw || '', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch {}
}
function applyRows() { document.documentElement.classList.toggle('bigrows', LS.get('hub-rows', 'normal') === 'gross'); }
applyRows();
const net = () => { const el = $('#net'); if (el) el.textContent = navigator.onLine ? '' : 'offline'; };
addEventListener('online', () => { net(); fbFlush(); }); addEventListener('offline', net);

// ---------------------------------------------------------------- Paketliste (neueste oben: Namen beginnen mit dem Datum)
async function loadList(quiet) {
  show('sList'); net(); renderList();
  if (!navigator.onLine) return;
  try { const idx = await getJson('index.json'); ST.idx = idx || { pakete: [] }; LS.set('hub-idx', ST.idx); await loadOrd(); await loadFiles(); renderList(); fPurge(); autoLoad(); if (!ST.arc || !quiet) loadArc(true); handleHash(); }
  catch (e) { if (e.login) return needLogin(e.message); if (!quiet) toast(e.message); }
}
// Pakete in Ordnern (auch Ordner in Ordnern). Verschieben/Umbenennen in der App wird in _ordnung.json im Rückmelde-Ordner gespeichert
// (dort darf die App schreiben); BÖVI am Mac liest dieselbe Datei. Zuletzt benutzte Ordner stehen oben.
ST.ord = { pk: {}, order: {}, extra: [], names: {}, colors: {}, trash: [], fd: {}, assign: {}, merge: {}, ...LS.get('hub-ord', {}) }; ST.selMode = false; ST.sel = new Set(); ST.dir = LS.get('hub-dir', ''); ST.psort = LS.get('hub-psort', 'neu');
const folOf = (p) => (ST.ord.pk && ST.ord.pk[p.id] !== undefined ? ST.ord.pk[p.id] : p.folder || '');
const pkName = (p) => (p && ST.ord.names && ST.ord.names[p.id]) || (p && p.name) || '';
// Papierkorb: was drin ist, ist überall ausgeblendet. Endgültig gelöscht wird nach 5 Tagen von BÖVI am Mac.
const TRASH_DAYS = 5;
const trashOf = (type) => (ST.ord.trash || []).filter((t) => t.type === type);
const inTrashFolder = (f) => !!f && trashOf('folder').some((t) => f === t.ref || f.startsWith(t.ref + '/'));
const pkHidden = (p) => trashOf('pk').some((t) => t.ref === p.id) || inTrashFolder(folOf(p));
const arcHidden = (x) => trashOf('arc').some((t) => t.ref === x.id);
const visPk = () => ((ST.idx && ST.idx.pakete) || []).filter((p) => !pkHidden(p));
function toTrash(entries) {
  if (!entries.length) return;
  const by = meBy().name, at = new Date().toISOString();
  saveOrd((o) => { o.trash = [...(o.trash || []).filter((t) => !entries.some((e) => e.type === t.type && e.ref === t.ref)), ...entries.map((e) => ({ ...e, by, at }))]; });
  fTrashFolders(entries.filter((e) => e.type === 'folder').map((e) => e.ref));
  toast(`${entries.length === 1 ? `„${entries[0].name}“ liegt` : `${entries.length} Sachen liegen`} im Papierkorb (Zahnrad). Nach ${TRASH_DAYS} Tagen endgültig weg.`, 3600);
}
const askTrash = (what) => confirm(`${what} in den Papierkorb legen?\n\nDu kannst es ${TRASH_DAYS} Tage lang im Zahnrad-Menü wiederherstellen. Danach ist es endgültig gelöscht.`);
// Ordnerfarben: eigene Farbe oder Vorschlag nach Name
const FCOLS = ['#2f7de1', '#22d36b', '#e8641e', '#c77dff', '#e0c341', '#ff5d8f', '#00c2c7', '#9a9a9a'];
const folderCol = (f) => { const c = ST.ord.colors && ST.ord.colors[f]; if (c === 'none') return ''; if (c) return c; const n = f.split('/').pop().toLowerCase(); return /vorbereit/.test(n) ? '#2f7de1' : /nachbereit/.test(n) ? '#22d36b' : /standard/.test(n) ? '#e8641e' : /einzel/.test(n) ? '#c77dff' : /training/.test(n) ? '#e0c341' : ''; };
async function loadOrd() { if (!CFG.f || !navigator.onLine) return; try { const o = await getJson('_ordnung.json', CFG.f); ST.ord = { pk: {}, order: {}, extra: [], names: {}, colors: {}, trash: [], fd: {}, assign: {}, merge: {}, ...(o || {}) }; LS.set('hub-ord', ST.ord); } catch {} }
async function saveOrd(op) {
  await loadOrd(); op(ST.ord); ST.ord.t = new Date().toISOString(); LS.set('hub-ord', ST.ord);
  try { const r = await fetch(api('put', { t: CFG.f, p: '_ordnung.json' }), { method: 'PUT', headers: { 'X-Pw': CFG.pw || '', 'Content-Type': 'application/json' }, body: JSON.stringify(ST.ord) }); if (!r.ok) throw new Error(); }
  catch { toast('Konnte nicht gespeichert werden (offline?)'); }
  renderList(); if (!$('#sSet').hidden) renderSettings();
}
function allFolders(L) {
  const last = {};
  const touch = (f, t) => { if (!f) return; const parts = f.split('/'); for (let i = 1; i <= parts.length; i++) { const k = parts.slice(0, i).join('/'); if (last[k] == null || String(t || '') > last[k]) last[k] = String(t || ''); } };
  for (const p of L) touch(folOf(p), p.updated);
  for (const f of visFiles()) if (f.where === 'pk') touch(fFolder(f), f.at);
  for (const [f, t] of Object.entries(ST.ord.order || {})) touch(f, t);
  for (const f of ST.ord.extra || []) touch(f, '');
  for (const k of Object.keys(last)) if (inTrashFolder(k)) delete last[k];
  return last;
}
const pkSort = (a, b) => (ST.psort === 'name' ? String(a.name).localeCompare(String(b.name), 'de', { numeric: true }) : ST.psort === 'datum' ? String(b.name).localeCompare(String(a.name), 'de', { numeric: true }) : String(b.updated || '').localeCompare(String(a.updated || '')));
async function renderList() {
  applyLay(); updBadges(); gSelBar();
  if (ST.view && ST.view !== 'pk') { const sb = $('#selBar'); if (sb) sb.hidden = true; renderArcBar(); return ST.view === 'xml' ? renderXml() : ST.view === 'game' ? renderGames() : renderArc(); }
  const el = $('#pkgList');
  let L = visPk();
  const offl = await offlineSet();
  const nowIso = new Date().toISOString();
  L = L.filter((p) => !p.from || p.from <= nowIso); // „sichtbar ab“ vom Analysten
  const last = allFolders(L);
  if (ST.dir && last[ST.dir] == null) ST.dir = '';
  const q = ST.q.trim().toLowerCase(), flat = !!q || ST.filt !== 'all';
  // Leiste: Pfad, neuer Ordner, Sortierung
  const fc = $('#folders'); fc.hidden = false;
  const crumbs = ST.dir ? ST.dir.split('/') : [];
  fc.innerHTML = `<button data-d="" class="${ST.dir ? '' : 'on'}">Alle</button>${crumbs.map((c, i) => `<span class="sep">›</span><button data-d="${esc(crumbs.slice(0, i + 1).join('/'))}" class="${i === crumbs.length - 1 ? 'on' : ''}">${esc(c)}</button>`).join('')}
    <span class="grow"></span>${CFG.f ? upButtons() : ''}<button id="selMode" class="${ST.selMode ? 'on' : ''}">${ST.selMode ? 'Fertig' : 'Auswählen'}</button><button id="newDir" title="Neuer Ordner hier">＋ Ordner</button><select id="pSort"><option value="neu">Zuletzt hinzugefügt</option><option value="datum">Datum (Name)</option><option value="name">Name A–Z</option></select>`;
  fc.querySelector('#pSort').value = ST.psort;
  fc.querySelector('#pSort').onchange = (e) => { ST.psort = e.target.value; LS.set('hub-psort', ST.psort); renderList(); };
  fc.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => { ST.dir = b.dataset.d; LS.set('hub-dir', ST.dir); renderList(); }));
  fc.querySelector('#newDir').onclick = () => newFolder(ST.dir);
  fc.querySelector('#selMode').onclick = () => { ST.selMode = !ST.selMode; ST.sel = new Set(); renderList(); };
  wireUpButtons(fc);
  if (q) L = L.filter((p) => pkName(p).toLowerCase().includes(q) || folOf(p).toLowerCase().includes(q));
  if (ST.filt === 'new') L = L.filter((p) => ST.seen[p.id] !== p.updated);
  if (ST.filt === 'offl') L = L.filter((p) => offl.has(p.id));
  if (ST.filt === 'flag') L = L.filter((p) => Object.keys(LS.get('hub-fb:' + p.id, {})).length);
  let FS = visFiles().filter((f) => f.where === 'pk');
  if (q) FS = FS.filter((f) => f.name.toLowerCase().includes(q) || String(f.note || '').toLowerCase().includes(q) || fFolder(f).toLowerCase().includes(q));
  if (ST.filt !== 'all') FS = [];
  let dirs = [];
  if (!flat) {
    const pre = ST.dir ? ST.dir + '/' : '';
    dirs = Object.keys(last).filter((f) => f.startsWith(pre) && f !== ST.dir && !f.slice(pre.length).includes('/')).sort((x, y) => (last[y] || '').localeCompare(last[x] || '') || x.localeCompare(y, 'de'));
    L = L.filter((p) => folOf(p) === ST.dir);
    FS = FS.filter((f) => fFolder(f) === ST.dir);
  }
  FS.sort((a, b) => (ST.psort === 'name' || ST.psort === 'datum' ? a.name.localeCompare(b.name, 'de', { numeric: true }) : String(b.at).localeCompare(String(a.at))));
  L.sort(pkSort);
  if (!L.length && !dirs.length && !FS.length) { el.innerHTML = `<div class="empty">${!ST.idx ? 'Lade …' : q || ST.filt !== 'all' ? 'Nichts gefunden.' : ST.dir ? 'Dieser Ordner ist leer.' : 'Noch keine Videos im Hub.'}</div>`; return; }
  const cnt = (f) => visPk().filter((p) => folOf(p) === f || folOf(p).startsWith(f + '/')).length;
  const fcnt = (f) => visFiles().filter((x) => x.where === 'pk' && (fFolder(x) === f || fFolder(x).startsWith(f + '/'))).length;
  const selK = (k) => (ST.sel.has(k) ? ' sel' : '');
  el.innerHTML = dirs.map((f) => { const c = folderCol(f); return `<div class="fd${selK('f:' + f)}" data-f="${esc(f)}" style="${c ? `--fc:${c}` : ''}"><button class="fdo">${ST.selMode ? '<span class="ck"></span>' : ''}<span class="fic">${c ? '■' : '▸'}</span><b>${esc(f.split('/').pop())}</b><span class="meta">${cnt(f)} Video${cnt(f) === 1 ? '' : 's'}${fcnt(f) ? ` · ${fcnt(f)} Datei${fcnt(f) === 1 ? '' : 'en'}` : ''}</span></button><button class="more" data-fm="${esc(f)}">…</button></div>`; }).join('') +
    L.map((p) => {
      const nf = Object.keys(LS.get('hub-fb:' + p.id, {})).length;
      return `<div class="pkw${selK('p:' + p.id)}"><button class="pk" data-p="${esc(p.id)}">${ST.selMode ? '<span class="ck"></span>' : ''}<span class="th" style="${p.thumb ? `background-image:url('${esc(p.thumb)}')` : ''}">${ST.seen[p.id] !== p.updated ? '<span class="tag new">NEU</span>' : ''}</span>
      <span class="inf"><b>${esc(pkName(p))}</b><span class="meta">${p.clips || 0} Clips · ${fmt(p.dur)} · ${esc(fmtDate(p.updated))}${flat && folOf(p) ? ' · ▸ ' + esc(folOf(p)) : ''}</span>
      <span class="tags">${offl.has(p.id) ? '<span class="tag offl">auf dem Gerät</span>' : ''}${nf ? `<span class="tag fl">⚑ ${nf}</span>` : ''}</span></span></button><button class="more" data-pm="${esc(p.id)}">…</button></div>`;
    }).join('') + FS.map((f) => fileRow(f, { sel: ST.selMode, folder: flat, game: true })).join('');
  const tog = (k) => { if (ST.sel.has(k)) ST.sel.delete(k); else ST.sel.add(k); renderList(); };
  wireFiles(el, { sel: () => ST.selMode, toggle: tog });
  el.querySelectorAll('.pk').forEach((b) => (b.onclick = () => (ST.selMode ? tog('p:' + b.dataset.p) : openPkg(b.dataset.p))));
  el.querySelectorAll('.fdo').forEach((b) => (b.onclick = () => { if (ST.selMode) return tog('f:' + b.parentElement.dataset.f); ST.dir = b.parentElement.dataset.f; LS.set('hub-dir', ST.dir); renderList(); }));
  el.querySelectorAll('[data-fm]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const f = b.dataset.fm, nm = f.split('/').pop(); menuBelow(b, [{ label: 'Umbenennen', fn: () => renameFolder(f) }, { label: 'Farbe …', fn: () => pickColor(f) }, { label: 'Verschieben nach …', fn: () => pickFolder(`„${nm}“ verschieben nach`, (d) => moveFolder(f, d), f) }, { label: 'Neuer Ordner darin', fn: () => newFolder(f) }, { sep: true }, { label: 'In den Papierkorb', fn: () => { if (askTrash(`Ordner „${nm}“ mit ${cnt(f)} Video(s)`)) toTrash([{ type: 'folder', ref: f, name: nm }]); } }]); }));
  el.querySelectorAll('[data-pm]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const id = b.dataset.pm, pk = pkgById(id), nm = pkName(pk); menuBelow(b, [{ label: 'Herunterladen …', fn: () => dlPkg(id) }, { label: 'Link kopieren', fn: () => shareLink('v', id) }, { label: 'Umbenennen', fn: () => renamePkg(id) }, { label: 'Spiel zuordnen …', fn: () => pickGame(`„${nm}“ gehört zu`, (k) => gAssign(['p:' + id], k), { none: true }) }, { label: 'Verschieben nach …', fn: () => pickFolder(`„${nm}“ verschieben nach`, (d) => saveOrd((o) => { o.pk[id] = d; if (d) o.order[d] = new Date().toISOString(); })) }, { sep: true }, { label: 'In den Papierkorb', fn: () => { if (askTrash(`„${nm}“`)) toTrash([{ type: 'pk', ref: id, name: nm }]); } }]); }));
  selBar();
}
// Mehrfachauswahl: unten eine Leiste mit Verschieben und Papierkorb
function selBar() {
  let b = $('#selBar'); if (!b) { b = document.createElement('div'); b.id = 'selBar'; document.body.appendChild(b); }
  const on = ST.selMode && !$('#sList').hidden && (ST.view === 'pk');
  b.hidden = !on; if (!on) return;
  const n = ST.sel.size;
  b.innerHTML = `<b>${n} ausgewählt</b><span class="grow"></span><button id="sbMove" ${n ? '' : 'disabled'}>Verschieben nach …</button><button id="sbGame" ${n && ![...ST.sel].some((k) => k.startsWith('f:')) ? '' : 'disabled'}>Spiel zuordnen …</button><button id="sbTrash" class="danger" ${n ? '' : 'disabled'}>In den Papierkorb</button><button id="sbDone">Fertig</button>`;
  $('#sbDone').onclick = () => { ST.selMode = false; ST.sel = new Set(); renderList(); };
  $('#sbMove').onclick = () => pickFolder(`${n} Sache(n) verschieben nach`, (d) => {
    const sel = [...ST.sel], fs = sel.filter((k) => k.startsWith('f:')).map((k) => k.slice(2));
    if (fs.some((f) => d === f || d.startsWith(f + '/'))) return toast('Ein Ordner kann nicht in sich selbst');
    saveOrd((o) => { o.fd = o.fd || {}; for (const k of sel) { if (k.startsWith('p:')) o.pk[k.slice(2)] = d; if (k.startsWith('d:')) o.fd[k.slice(2)] = d; } for (const f of fs) { const to = (d ? d + '/' : '') + f.split('/').pop(); if (to !== f) remapFolder(o, f, to); } if (d) o.order[d] = new Date().toISOString(); });
    ST.sel = new Set();
  });
  $('#sbGame').onclick = () => pickGame(`${n} Sache(n) gehören zu`, (k) => { gAssign([...ST.sel].filter((x) => !x.startsWith('f:')), k); ST.sel = new Set(); ST.selMode = false; }, { none: true });
  $('#sbTrash').onclick = () => {
    if (!askTrash(`${n} Sache(n)`)) return;
    const ds = [...ST.sel].filter((k) => k.startsWith('d:')).map((k) => k.slice(2)); if (ds.length) fTrash(ds);
    const rest = [...ST.sel].filter((k) => !k.startsWith('d:'));
    if (rest.length) toTrash(rest.map((k) => (k.startsWith('f:') ? { type: 'folder', ref: k.slice(2), name: k.slice(2).split('/').pop() } : { type: 'pk', ref: k.slice(2), name: pkName(pkgById(k.slice(2))) })));
    ST.sel = new Set(); ST.selMode = false;
  };
}
function renamePkg(id) {
  const p = pkgById(id); const n = String(prompt('Neuer Name', pkName(p)) || '').trim().slice(0, 120); if (!n || n === pkName(p)) return;
  saveOrd((o) => { o.names = o.names || {}; if (p && n === p.name) delete o.names[id]; else o.names[id] = n; });
}
function pickColor(f) {
  $('#pickTitle').textContent = `Farbe für „${f.split('/').pop()}“`;
  $('#pickList').innerHTML = `<div class="cols">${FCOLS.map((c) => `<button data-c="${c}" style="background:${c}"></button>`).join('')}<button data-c="" class="nocol">ohne</button></div>`;
  const D = $('#pickDlg'); D.hidden = false; $('#pickNew').hidden = true;
  const close = () => { D.hidden = true; $('#pickNew').hidden = false; };
  $('#pickList').querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => { close(); saveOrd((o) => { o.colors = o.colors || {}; if (b.dataset.c) o.colors[f] = b.dataset.c; else o.colors[f] = 'none'; }); }));
  $('#pickCan').onclick = close;
}
// Menü unter dem Knopf (in Listen oben ist sonst kein Platz)
function menuBelow(anchor, items) {
  menu(anchor, items);
  const el = $('#menu'), r = anchor.getBoundingClientRect();
  if (r.top < innerHeight / 2) { el.style.bottom = 'auto'; el.style.top = (r.bottom + 6) + 'px'; }
}
const cleanName = (s) => String(s || '').replace(/\//g, '-').trim().slice(0, 60);
function newFolder(parent) {
  const n = cleanName(prompt('Name des neuen Ordners')); if (!n) return;
  const f = parent ? `${parent}/${n}` : n;
  saveOrd((o) => { o.extra = [...new Set([...(o.extra || []), f])]; o.order[f] = new Date().toISOString(); });
}
function remapFolder(o, from, to) {
  const re = (f) => (f === from ? to : f && f.startsWith(from + '/') ? to + f.slice(from.length) : f);
  for (const p of (ST.idx && ST.idx.pakete) || []) { const cur = o.pk[p.id] !== undefined ? o.pk[p.id] : p.folder || ''; const nf = re(cur); if (nf !== cur) o.pk[p.id] = nf; }
  o.fd = o.fd || {}; for (const f of FL().items) if (f.where === 'pk') { const cur = o.fd[f.id] !== undefined ? o.fd[f.id] : f.folder || ''; const nf = re(cur); if (nf !== cur) o.fd[f.id] = nf; }
  o.trash = (o.trash || []).map((t) => (t.type === 'folder' ? { ...t, ref: re(t.ref) } : t));
  o.extra = [...new Set((o.extra || []).map(re).concat([to]))];
  const ord = {}; for (const [k, v] of Object.entries(o.order || {})) ord[re(k)] = v; ord[to] = new Date().toISOString(); o.order = ord;
  const cols = {}; for (const [k, v] of Object.entries(o.colors || {})) cols[re(k)] = v; o.colors = cols;
}
function renameFolder(f) {
  const n = cleanName(prompt('Neuer Name', f.split('/').pop())); if (!n || n === f.split('/').pop()) return;
  const to = f.includes('/') ? f.slice(0, f.lastIndexOf('/') + 1) + n : n;
  if (ST.dir === f || ST.dir.startsWith(f + '/')) { ST.dir = to + ST.dir.slice(f.length); LS.set('hub-dir', ST.dir); }
  saveOrd((o) => remapFolder(o, f, to));
}
function moveFolder(f, dest) {
  if (dest === f || dest.startsWith(f + '/')) return toast('Ein Ordner kann nicht in sich selbst');
  const to = (dest ? dest + '/' : '') + f.split('/').pop();
  if (to === f) return;
  saveOrd((o) => remapFolder(o, f, to));
}
function pickFolder(title, cb, self) {
  const last = allFolders((ST.idx && ST.idx.pakete) || []);
  const list = ['', ...Object.keys(last).filter((f) => !self || (f !== self && !f.startsWith(self + '/'))).sort((x, y) => x.localeCompare(y, 'de'))];
  $('#pickNew').hidden = false;
  $('#pickTitle').textContent = title;
  $('#pickList').innerHTML = list.map((f) => { const c = f && folderCol(f); return `<button data-f="${esc(f)}" style="padding-left:${12 + (f ? f.split('/').length - 1 : 0) * 18}px">${f ? `<span style="color:${c || 'var(--cur)'}">${c ? '■' : '▸'}</span> ` + esc(f.split('/').pop()) : 'Oberste Ebene (kein Ordner)'}</button>`; }).join('');
  const D = $('#pickDlg'); D.hidden = false;
  const close = () => { D.hidden = true; };
  $('#pickList').querySelectorAll('button').forEach((b) => (b.onclick = () => { close(); cb(b.dataset.f); }));
  $('#pickCan').onclick = close;
  $('#pickNew').onclick = () => { const n = cleanName(prompt('Name des neuen Ordners (oberste Ebene)')); if (!n) return; close(); cb(n); };
}

// ---------------------------------------------------------------- Liste oder Kacheln (pro Reiter, Standard: Liste mit ganzem Namen)
ST.lay = { pk: 'list', game: 'list', arc: 'list', xml: 'list', ...LS.get('hub-lay', {}) };
function applyLay() {
  const l = ST.lay[ST.view || 'pk'] || 'list';
  $('#pkgList').classList.toggle('aslist', l === 'list');
  const b = $('#layBtn'); if (b) b.innerHTML = l === 'list' ? '▦ Kacheln' : '☰ Liste';
}
// ---------------------------------------------------------------- Herunterladen (alles: Clips, ZIP, PDF, XML)
const dlName = (s) => String(s || 'Datei').replace(/[\/\\:*?"<>|]+/g, '-').trim();
function dlDialog(title, files) {
  $('#dlTitle').textContent = title;
  $('#dlList').innerHTML = files.length ? files.map((f, i) => `<a href="${esc(f.dl || f.url)}" target="_blank" rel="noopener" download="${esc(f.name)}" data-i="${i}"><span>${esc(f.name)}</span><small>${f.size ? mb(f.size) : ''} ⬇</small></a>`).join('') : '<p class="hint">Keine Dateien.</p>';
  $('#dlAll').hidden = files.length < 2;
  $('#dlAll').onclick = () => dlAll(files);
  $('#dlClose').onclick = () => ($('#dlDlg').hidden = true);
  $('#dlDlg').hidden = false;
}
// alle nacheinander: jede Datei laden und als Download speichern (so blockiert Safari nichts)
async function dlAll(files) {
  let i = 0;
  for (const f of files) {
    i++; toast(`Lade ${i} von ${files.length}: ${f.name}`, 600000);
    try {
      if (f.dl && (!f.size || f.size > 150 * 1048576)) { const a = document.createElement('a'); a.href = f.dl; document.body.appendChild(a); a.click(); setTimeout(() => a.remove(), 4000); await new Promise((ok) => setTimeout(ok, 1500)); continue; }
      const r = await fetch(f.url); if (!r.ok) throw new Error('Fehler ' + r.status);
      const b = await r.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = f.name;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 8000);
      await new Promise((ok) => setTimeout(ok, 700));
    } catch (e) { toast(`${f.name}: ${e.message}`); return; }
  }
  toast(`${files.length} Dateien geladen`);
}
async function pkgFiles(id) {
  let man = LS.get('hub-pkg:' + id);
  try { if (navigator.onLine) man = (await getJson(`pakete/${id}/paket.json`)) || man; } catch {}
  const out = [];
  if (man) for (const row of man.rows || []) for (const c of row.clips || []) if (c.file) out.push({ name: dlName(`${String(c.nr || out.length + 1).padStart(2, '0')} ${c.name || row.name}`) + (c.file.match(/\.[a-z0-9]+$/i) || ['.mp4'])[0], url: fileUrl(`pakete/${id}/${c.file}`), dl: fileUrl(`pakete/${id}/${c.file}`, true, dlName(`${String(c.nr || out.length + 1).padStart(2, '0')} ${c.name || row.name}`) + '.mp4') });
  // dazu, was im Archiv zu diesem Video liegt (Organiser als ZIP, PDF)
  for (const x of ((ST.arc && ST.arc.items) || []).filter((y) => !arcHidden(y) && (y.pakete || []).some((k) => k.id === id))) out.push(...arcFiles(x));
  return out;
}
const arcFiles = (x) => [...(x.files || []).filter((f) => !/steckbrief\.json$/.test(f.name)).map((f) => ({ name: f.name.split('/').pop(), url: arcUrl(x, f.name), dl: fileUrl(`${x.dir}/${f.name}`, true), size: f.size })),
  ...visFiles().filter((f) => f.arc === x.id).map((f) => ({ name: f.name, url: catUrl(f), dl: catUrl(f, true), size: f.size }))];
async function dlPkg(id) { toast('Lade Liste …', 3000); const f = await pkgFiles(id); dlDialog(`„${pkName(pkgById(id))}“ herunterladen`, f); }
async function dlGame(g) {
  toast('Lade Liste …', 3000);
  const files = [];
  for (const x of [...g.xml, ...g.arc]) files.push(...arcFiles(x));
  for (const f of g.files) if (!files.some((y) => y.name === f.name && y.size === f.size)) files.push({ name: f.name, url: catUrl(f), dl: catUrl(f, true), size: f.size });
  for (const p of g.pk) for (const f of await pkgFiles(p.id)) if (!files.some((y) => y.url === f.url)) files.push({ ...f, name: dlName(pkName(p)) + ' - ' + f.name });
  dlDialog(`Alles zu „${g.spiel}“`, files);
}
// ---------------------------------------------------------------- Link teilen: öffnet direkt ein Video oder ein Spiel
function shareLink(kind, val) {
  const url = `${location.origin}${location.pathname}#${kind}=${encodeURIComponent(val)}`;
  const done = () => toast('Link kopiert. Wer ihn öffnet, braucht das Hub-Passwort.');
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, () => prompt('Link kopieren:', url));
  else prompt('Link kopieren:', url);
}
function handleHash() {
  const m = /^#(v|g)=(.+)$/.exec(location.hash || DEEP || ''); DEEP = ''; if (!m) return;
  const val = decodeURIComponent(m[2]);
  history.replaceState(null, '', location.pathname + location.search);
  if (m[1] === 'v') { if (pkgById(val)) openPkg(val); else toast('Video nicht gefunden'); }
  else { ST.game = val; setView('game'); }
}
window.addEventListener('hashchange', () => { if (ST.idx) handleHash(); });
// ---------------------------------------------------------------- Zähler an den Reitern: was ist neu seit dem letzten Besuch
function updBadges() {
  const n = { pk: visPk().filter((p) => ST.seen[p.id] !== p.updated).length };
  const A = ((ST.arc && ST.arc.items) || []).filter((x) => !arcHidden(x));
  const since = (k) => { let v = LS.get('hub-tseen-' + k, ''); if (!v) { v = new Date().toISOString(); LS.set('hub-tseen-' + k, v); } return v; };
  n.arc = A.filter((x) => x.typ !== 'spiel-xml' && String(x.hochgeladen || '') > since('arc')).length;
  n.xml = A.filter((x) => x.typ === 'spiel-xml' && String(x.hochgeladen || '') > since('xml')).length;
  n.game = ST.arc ? gameList().filter((g) => [...g.xml, ...g.arc].some((x) => String(x.hochgeladen || '') > since('game')) || g.pk.some((p) => String(p.updated || '') > since('game')) || g.files.some((f) => String(f.at || '') > since('game'))).length : 0;
  n.arc += visFiles().filter((f) => f.where === 'arc' && String(f.at || '') > since('arc')).length;
  document.querySelectorAll('#views button[data-v]').forEach((b) => { const k = n[b.dataset.v] || 0; const i = b.querySelector('i'); if (i) { i.textContent = k ? String(k) : ''; i.hidden = !k; } });
}
function markTabSeen(v) { if (v === 'pk') return; if (!LS.get('hub-tseen-' + v, '')) LS.set('hub-tseen-' + v, new Date().toISOString()); clearTimeout(markTabSeen.t); markTabSeen.t = setTimeout(() => { LS.set('hub-tseen-' + v, new Date().toISOString()); updBadges(); }, 4000); }

// ---------------------------------------------------------------- Archiv und XML (aus dem Upload-Manager, Inhaltsverzeichnis archiv.json)
// Archiv: alles nach Saison und Spiel, mit Steckbrief und Dateien zum Laden. XML: alle Spiel-XML, Häkchen, „Markierte“ oder „Alle“ als ZIP.
ST.view = LS.get('hub-view', 'pk'); ST.arc = LS.get('hub-arc', null); ST.af = LS.get('hub-af', { s: '', g: '', a: '', t: '' }); ST.xsel = new Set();
const ARC_SHARE = { staff: 'Staff', alle: 'Alle' };
const mb = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.max(0.1, b / 1048576).toFixed(b > 104857600 ? 0 : 1) + ' MB');
async function loadArc(quiet) {
  if (!navigator.onLine) return renderView();
  try { const a = await getJson('archiv.json'); ST.arc = a || { items: [] }; LS.set('hub-arc', ST.arc); await loadFiles(); } catch (e) { if (e.login) return needLogin(e.message); if (!quiet) toast(e.message); }
  renderView();
}
function setView(v) {
  if (ST.view !== v) { ST.sel = new Set(); ST.selMode = false; ST.gsel = false; }
  ST.view = v; LS.set('hub-view', v); markTabSeen(v);
  document.querySelectorAll('#views button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  $('#chips').hidden = v !== 'pk'; $('#arcBar').hidden = v === 'pk'; if (v !== 'pk') $('#folders').hidden = true;
  $('#q').placeholder = v === 'pk' ? 'Suchen …' : v === 'xml' || v === 'game' ? 'Spiel suchen …' : 'Im Archiv suchen …';
  if (v === 'game' && !ST.idx) loadList(true);
  if (v === 'pk') return renderList();
  if (!ST.arc) loadArc(); else { renderView(); loadArc(true); }
}
function arcItems() {
  let L = ((ST.arc && ST.arc.items) || []).filter((x) => !arcHidden(x));
  if (ST.view === 'xml') L = L.filter((x) => x.typ === 'spiel-xml'); else L = L.filter((x) => x.typ !== 'spiel-xml' || true);
  return L;
}
function renderView() { applyLay(); updBadges(); gSelBar(); if (ST.view === 'pk') return renderList(); renderArcBar(); if (ST.view === 'xml') renderXml(); else if (ST.view === 'game') renderGames(); else renderArc(); }
function renderArcBar() {
  const L = arcItems(), F = ST.af;
  const opt = (k, label, vals) => `<select data-af="${k}"><option value="">${label}</option>${[...new Set(vals.filter(Boolean))].sort((a, b) => String(b).localeCompare(String(a), 'de', { numeric: true })).map((v) => `<option ${F[k] === v ? 'selected' : ''} value="${esc(v)}">${esc(k === 't' ? ARC_SHARE[v] || v : v)}</option>`).join('')}</select>`;
  if (ST.view === 'game' && ST.game) { $('#arcBar').innerHTML = ''; return; }
  $('#arcBar').innerHTML = opt('s', 'Alle Saisons', ST.view === 'game' ? gameList().map((g) => g.saison) : L.map((x) => x.saison)) + (ST.view === 'game' ? '' : opt('g', 'Alle Gegner', L.map((x) => x.gegner))) + (ST.view === 'arc' ? opt('a', 'Alle Arten', L.map((x) => x.art)) + opt('t', 'Teilen mit: alle', L.map((x) => x.teilenMit)) : '')
    + (ST.view === 'arc' ? `<select id="aSort">${ARC_SORT.map(([k, l]) => `<option value="${k}" ${ST.asort === k ? 'selected' : ''}>${l}</option>`).join('')}</select>` : '')
    + (ST.view === 'xml' ? '<button class="upx" id="xUp">＋ XML hochladen</button>' : '') + (ST.view === 'arc' && CFG.f ? upButtons() : '');
  $('#arcBar').querySelectorAll('select[data-af]').forEach((s) => (s.onchange = () => { ST.af[s.dataset.af] = s.value; LS.set('hub-af', ST.af); renderView(); }));
  const so = $('#aSort'); if (so) so.onchange = () => { ST.asort = so.value; LS.set('hub-asort', ST.asort); renderView(); };
  const up = $('#xUp'); if (up) up.onclick = () => $('#xmlIn').click();
  wireUpButtons($('#arcBar'));
}
function arcFiltered() {
  const F = ST.af, q = ST.q.trim().toLowerCase();
  return arcItems().filter((x) => (!F.s || x.saison === F.s) && (!F.g || x.gegner === F.g) && (ST.view !== 'arc' || ((!F.a || x.art === F.a) && (!F.t || x.teilenMit === F.t)))
    && (!q || [x.name, x.gegner, x.spiel, x.art, x.worum, x.ergebnis].join(' ').toLowerCase().includes(q)));
}
const arcUrl = (x, f) => fileUrl(`${x.dir}/${f}`);
// Sortieren wie im Finder: Standard „zuletzt hinzugefügt“, sonst nach Spiel, Art, Gegner (mit Überschriften), Name, Datum, Größe
const ARC_SORT = [['neu', 'Zuletzt hinzugefügt'], ['spiel', 'Nach Spiel'], ['art', 'Nach Art'], ['gegner', 'Nach Gegner'], ['datum', 'Nach Datum'], ['name', 'Name A–Z'], ['groesse', 'Größe']];
ST.asort = LS.get('hub-asort', 'neu');
const ymdOf = (x) => { const d = /(\d{2})\.(\d{2})\.(\d{4})/.exec(x.datum || ''); return d ? d[3] + d[2] + d[1] : ''; };
function arcCard(x) {
  const open = ST.open['a:' + x.id];
  return `<div class="arc${open ? ' open' : ''}" data-a="${esc(x.id)}"><button class="more amore" data-am="${esc(x.id)}">…</button><button class="ah"><span class="tag art">${esc(x.typ === 'spiel-xml' ? 'XML' : x.art || 'Organiser')}</span><b>${esc(x.name)}</b>
      <span class="meta">${esc(x.datum || '')}${x.teilenMit ? ' · ' + esc(ARC_SHARE[x.teilenMit] || x.teilenMit) : ''} · ${mb(x.bytes || 0)}</span></button>
      ${open ? `<div class="ab">${x.worum ? `<p class="wo">${esc(x.worum)}</p>` : ''}<p class="dim">${x.spiel ? esc(x.spiel) + ' · ' : ''}Hochgeladen ${esc(fmtDate(x.hochgeladen))}${x.von ? ' von ' + esc(x.von) : ''}</p>
        <div class="files">${arcFiles(x).length > 1 ? `<button class="dlall" data-dla="${esc(x.id)}">⬇ Alles laden (${arcFiles(x).length})</button>` : ''}${(x.files || []).filter((f) => !/steckbrief\.json$/.test(f.name)).map((f) => `<div class="afl">${fKind(f.name) ? `<button class="pv" data-pv="${esc(arcUrl(x, f.name))}" data-pvn="${esc(f.name.split('/').pop())}" data-pvd="${esc(fileUrl(`${x.dir}/${f.name}`, true))}">Ansehen</button>` : ''}<a href="${esc(fileUrl(`${x.dir}/${f.name}`, true))}" rel="noopener"><span>${esc(f.name)}</span><small>${mb(f.size)} ⬇</small></a></div>`).join('')}
        ${visFiles().filter((f) => f.arc === x.id).map((f) => fileRow(f)).join('')}
        ${(x.pakete || []).filter((k) => pkgVis(k.id)).map((k) => `<button class="pkl" data-open="${esc(k.id)}"><span>▶ ${esc(pkName(pkgVis(k.id)))}</span><small>${k.kind === 'video' ? 'Gesamtvideo' : 'ansehen'}</small></button>`).join('')}</div></div>` : ''}</div>`;
}
const pkgById = (id) => ((ST.idx && ST.idx.pakete) || []).find((p) => p.id === id);
const pkgVis = (id) => { const p = pkgById(id); return p && !pkHidden(p) ? p : null; };
function wireArc(el, rerender) {
  el.querySelectorAll('.arc .ah').forEach((b) => (b.onclick = () => { const id = b.parentElement.dataset.a; ST.open['a:' + id] = !ST.open['a:' + id]; rerender(); }));
  el.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => openPkg(b.dataset.open)));
  el.querySelectorAll('[data-pv]').forEach((b) => (b.onclick = () => openPreview({ name: b.dataset.pvn, url: b.dataset.pv, dl: () => { location.href = b.dataset.pvd; } })));
  wireFiles(el);
  el.querySelectorAll('[data-dla]').forEach((b) => (b.onclick = () => { const x = ((ST.arc && ST.arc.items) || []).find((y) => y.id === b.dataset.dla); if (x) dlAll(arcFiles(x)); }));
  el.querySelectorAll('[data-am]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const x = ((ST.arc && ST.arc.items) || []).find((y) => y.id === b.dataset.am); if (!x) return; menuBelow(b, [{ label: 'Herunterladen …', fn: () => dlDialog(`„${x.name}“ herunterladen`, arcFiles(x)) }, { label: 'Datei hinzufügen …', fn: () => fileIn({ where: 'arc', arc: x.id, game: gKey('a:' + x.id, x.spiel), label: `zu „${x.name}“` }) }, { label: 'Spiel zuordnen …', fn: () => pickGame(`„${x.name}“ gehört zu`, (k) => gAssign(['a:' + x.id], k), { none: true }) }, ...(gKey('a:' + x.id, x.spiel) ? [{ label: 'Zum Spiel', fn: () => { ST.game = gKey('a:' + x.id, x.spiel); setView('game'); } }] : []), { sep: true }, { label: 'In den Papierkorb', fn: () => { if (askTrash(`„${x.name}“`)) toTrash([{ type: 'arc', ref: x.id, name: x.name }]); } }]); }));
}
function renderArc() {
  const el = $('#pkgList'), S = ST.asort;
  const key = { neu: (x) => x.hochgeladen || '', spiel: (x) => (x.saison || '') + '|' + (x.spiel || ''), art: (x) => x.art || '', gegner: (x) => x.gegner || '', datum: ymdOf, name: (x) => x.name || '', groesse: (x) => x.bytes || 0 }[S] || ((x) => x.hochgeladen || '');
  const desc = ['neu', 'spiel', 'datum', 'groesse'].includes(S);
  const L = arcFiltered().sort((a, b) => { const ka = key(a), kb = key(b); const c = typeof ka === 'number' ? ka - kb : String(ka).localeCompare(String(kb), 'de', { numeric: true }); return (desc ? -c : c) || String(b.hochgeladen || '').localeCompare(String(a.hochgeladen || '')); });
  const F = ST.af, q = ST.q.trim().toLowerCase();
  const own = visFiles().filter((f) => f.where === 'arc' && !f.arc && (!F.s || f.saison === F.s) && (!q || [f.name, f.note, gKey('d:' + f.id, f.game)].join(' ').toLowerCase().includes(q))).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const ownH = own.length ? `<div class="fhead">Eigene Dateien</div>${own.map((f) => fileRow(f, { game: true })).join('')}${L.length ? '<div class="fhead">Aus BÖVI</div>' : ''}` : '';
  if (!L.length && !own.length) { el.innerHTML = `<div class="empty">${!ST.arc ? 'Lade …' : 'Noch nichts im Archiv. Hochgeladen wird über den Upload-Manager in BÖVI oder hier mit „＋ Dateien“.'}</div>`; return; }
  const head = { spiel: (x) => `${x.spiel || 'Ohne Spiel'}${x.ergebnis ? ` <span>${esc(x.ergebnis)}</span>` : ''}`, art: (x) => esc(x.art || 'Ohne Art'), gegner: (x) => esc(x.gegner || 'Ohne Gegner') }[S];
  let lastS = null, lastH = null;
  el.innerHTML = ownH + L.map((x) => {
    let h = '';
    if (S === 'spiel' && x.saison !== lastS) { lastS = x.saison; lastH = null; h += `<div class="fhead">Saison ${esc(x.saison || '–')}</div>`; }
    if (head) { const t = head(x); if (t !== lastH) { lastH = t; h += `<div class="ghead">${t}</div>`; } }
    return h + arcCard(x);
  }).join('');
  wireArc(el, renderArc);
}
function renderXml() {
  const el = $('#pkgList'), L = arcFiltered().sort((a, b) => String(b.spiel).localeCompare(String(a.spiel), 'de', { numeric: true }));
  for (const id of [...ST.xsel]) if (!L.some((x) => x.id === id)) ST.xsel.delete(id);
  if (!L.length) { const pend = xmlPending(); el.innerHTML = (pend.length ? `<div class="xpend"><b>Wartet auf Einsortieren</b>${pend.map((x) => `<div>${esc(x.name)}</div>`).join('')}</div>` : '') + `<div class="empty">${!ST.arc ? 'Lade …' : 'Noch keine Spiel-XML im Archiv. Mit „＋ XML hochladen“ kannst du eigene oder alte dazunehmen.'}</div>`; return; }
  const pend = xmlPending();
  el.innerHTML = (pend.length ? `<div class="xpend"><b>Wartet auf Einsortieren</b><span class="dim"> · BÖVI am Mac sortiert sie ins richtige Spiel ein</span>${pend.map((x) => `<div>${esc(x.name)}</div>`).join('')}</div>` : '') + `<div class="xbar"><label><input type="checkbox" id="xAll" ${ST.xsel.size === L.length ? 'checked' : ''}> Alle markieren</label><span class="grow"></span>
      <button class="danger" id="xDel" ${ST.xsel.size ? '' : 'disabled'}>In den Papierkorb</button><button class="big" id="xSel" ${ST.xsel.size ? '' : 'disabled'}>Markierte laden${ST.xsel.size ? ` (${ST.xsel.size})` : ''}</button><button class="big" id="xAllDl">Alle laden (${L.length})</button></div>` +
    L.map((x) => `<label class="xr"><input type="checkbox" data-x="${esc(x.id)}" ${ST.xsel.has(x.id) ? 'checked' : ''}><b>${esc(x.name)}</b><span class="meta">${esc(x.datum || '')}${x.ergebnis ? ' · ' + esc(x.ergebnis) : ''}</span></label>`).join('');
  el.querySelectorAll('[data-x]').forEach((c) => (c.onchange = () => { if (c.checked) ST.xsel.add(c.dataset.x); else ST.xsel.delete(c.dataset.x); renderXml(); }));
  $('#xAll').onchange = (e) => { ST.xsel = new Set(e.target.checked ? L.map((x) => x.id) : []); renderXml(); };
  $('#xSel').onclick = () => xmlDownload(L.filter((x) => ST.xsel.has(x.id)));
  $('#xAllDl').onclick = () => xmlDownload(L);
  $('#xDel').onclick = () => { const sel = L.filter((x) => ST.xsel.has(x.id)); if (!sel.length || !askTrash(`${sel.length} XML`)) return; toTrash(sel.map((x) => ({ type: 'arc', ref: x.id, name: x.name }))); ST.xsel = new Set(); };
}
async function xmlDownload(list) {
  if (!list.length) return;
  toast(`Lade ${list.length} XML …`, 60000);
  const out = [];
  try {
    for (const x of list) {
      const f = (x.files || []).find((y) => /\.xml$/i.test(y.name)); if (!f) continue;
      const r = await fetch(arcUrl(x, f.name)); if (!r.ok) throw new Error('XML nicht ladbar: ' + x.name);
      out.push({ name: f.name.split('/').pop(), data: new Uint8Array(await r.arrayBuffer()) });
    }
  } catch (e) { return toast(e.message); }
  const blob = out.length === 1 ? new Blob([out[0].data], { type: 'application/xml' }) : zipStore(out);
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = out.length === 1 ? out[0].name : `BOEVI-XML-${new Date().toISOString().slice(0, 10)}.zip`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  toast(out.length === 1 ? 'XML geladen' : `${out.length} XML als ZIP geladen`);
}
// XML hochladen: die App darf nur in den Rückmelde-Ordner schreiben, also in den „Eingang“. BÖVI am Mac sortiert sie ein.
function xmlPending() {
  const have = new Set(((ST.arc && ST.arc.items) || []).flatMap((x) => [x.name, ...(x.files || []).map((f) => f.name.replace(/\.xml$/i, ''))]));
  const P = LS.get('hub-xml-pend', []).filter((x) => !have.has(x.name.replace(/\.xml$/i, '')) && Date.now() - x.t < 30 * 86400000);
  LS.set('hub-xml-pend', P); return P;
}
async function xmlUpload(files) {
  if (!CFG.f) return toast('Hochladen geht erst, wenn der Analyst den Hub eingerichtet hat');
  let n = 0;
  for (const f of files) {
    if (!/\.xml$/i.test(f.name)) { toast('Nur XML-Dateien: ' + f.name); continue; }
    if (f.size > 20 * 1048576) { toast('Zu groß: ' + f.name); continue; }
    const xml = await f.text();
    if (!/<ALL_INSTANCES>|<instance>/i.test(xml)) { toast('Keine Sportscode-XML: ' + f.name); continue; }
    const body = JSON.stringify({ v: 1, name: f.name, xml, by: meBy().name, dev: DEV, at: new Date().toISOString() });
    try {
      const r = await fetch(api('put', { t: CFG.f, p: `_eingang/x-${Date.now().toString(36)}-${DEV}-${n}.json` }), { method: 'PUT', headers: { 'X-Pw': CFG.pw || '', 'Content-Type': 'application/json' }, body });
      if (!r.ok) throw new Error('Fehler ' + r.status);
      LS.set('hub-xml-pend', [...LS.get('hub-xml-pend', []), { name: f.name, t: Date.now() }]); n++;
    } catch (e) { toast(`${f.name}: ${e.message}`); }
  }
  if (n) toast(`${n} XML hochgeladen. BÖVI am Mac sortiert sie ein.`, 4000);
  renderView();
}

// ---------------------------------------------------------------- Spiel: alles zu einem Spiel an einem Ort (XML, Pakete, Archiv)
function keyOfName(name) {
  const n = String(name || '');
  const m = /(\d{4})-?(\d{2})-?(\d{2})_((?:[A-Za-z0-9]{1,6}_){0,3})([A-Za-z0-9ÄÖÜäöü]{2,8})-([A-Za-z0-9ÄÖÜäöü]{2,8})/.exec(n);
  if (m) return { spiel: `${m[1]}${m[2]}${m[3]} ${m[5]}-${m[6]}`, y: +m[1], mo: +m[2], d: m[3] };
  const o = /(\d{4})-(\d{2})-(\d{2})_(.+?)(?:_FullLength.*|_Komplett.*|_KOMPLETT.*)?$/.exec(n);
  if (o && +o[2] >= 1 && +o[2] <= 12) return { spiel: `${o[1]}${o[2]}${o[3]} ${o[4].replace(/_+/g, ' ').trim()}`, y: +o[1], mo: +o[2], d: o[3] };
  return null;
}
const seasonOf = (y, mo) => { if (!y) return ''; const s = mo >= 7 ? y : y - 1; return `${s}-${String((s + 1) % 100).padStart(2, '0')}`; };
function gameList() {
  const G = new Map();
  // Zuordnung und Zusammenfassen aus _ordnung.json (assign, merge) gelten vor dem, was im Namen steht
  const get = (spiel, saison) => { if (!spiel) return null; let g = G.get(spiel); if (!g) { G.set(spiel, (g = { spiel, saison: saison || gSeason(spiel), xml: [], arc: [], pk: [], files: [], merged: [], ergebnis: '', gegner: '', datum: '' })); } if (saison && !g.saison) g.saison = saison; return g; };
  for (const x of ((ST.arc && ST.arc.items) || []).filter((y) => !arcHidden(y))) {
    const g = get(gKey('a:' + x.id, x.spiel), x.saison); if (!g) continue;
    (x.typ === 'spiel-xml' ? g.xml : g.arc).push(x);
    if (x.ergebnis && !g.ergebnis) g.ergebnis = x.ergebnis; if (x.gegner && !g.gegner) g.gegner = x.gegner; if (x.datum && !g.datum) g.datum = x.datum;
  }
  for (const p of visPk()) {
    const k = p.spiel ? { spiel: p.spiel } : keyOfName(p.name);
    const g = get(gKey('p:' + p.id, k ? k.spiel : ''), p.saison); if (g) g.pk.push(p);
  }
  for (const f of visFiles()) { const g = get(gKey('d:' + f.id, f.game), f.saison); if (g) g.files.push(f); }
  for (const [from, to] of Object.entries(ST.ord.merge || {})) { const g = G.get(gResolve(to)); if (g && from !== g.spiel) g.merged.push(from); }
  return [...G.values()];
}
function renderGames() {
  const el = $('#pkgList');
  if (ST.game) return renderGame(ST.game);
  const F = ST.af, q = ST.q.trim().toLowerCase();
  const L = gameList().filter((g) => (!F.s || g.saison === F.s) && (!q || [g.spiel, g.gegner, g.ergebnis, ...g.merged].join(' ').toLowerCase().includes(q))).sort((a, b) => (b.saison || '').localeCompare(a.saison || '') || b.spiel.localeCompare(a.spiel, 'de', { numeric: true }));
  if (!L.length && !visFiles().some((f) => f.where === 'game') && !ST.arc) { el.innerHTML = '<div class="empty">Lade …</div>'; return; }
  gamesOverview(L, el);
  if (!L.length) el.insertAdjacentHTML('beforeend', '<div class="empty">Noch keine Spiele. Sie entstehen aus dem Archiv, den Videos und hochgeladenen Dateien.</div>');
}
function renderGame(key) {
  const el = $('#pkgList'), g = gameList().find((x) => x.spiel === key);
  if (!g) { ST.game = null; return renderGames(); }
  const sec = (t, inner) => `<div class="gsec"><div class="ghead">${t}</div>${inner}</div>`;
  const xml = g.xml.length ? g.xml.sort((a, b) => String(b.hochgeladen).localeCompare(String(a.hochgeladen))).map(arcCard).join('') : '<div class="dim gnone">Keine XML</div>';
  const pk = g.pk.length ? g.pk.sort((a, b) => String(a.art || '').localeCompare(String(b.art || '')) || String(b.updated).localeCompare(String(a.updated))).map((p) => `<button class="pk" data-p="${esc(p.id)}"><span class="th" style="${p.thumb ? `background-image:url('${esc(p.thumb)}')` : ''}"></span><span class="inf"><b>${esc(pkName(p))}</b><span class="meta">${p.art ? esc(p.art) + ' · ' : ''}${p.clips || 0} Clips · ${fmt(p.dur)}</span></span><span class="gdl" data-gdl="${esc(p.id)}" title="Herunterladen">⬇</span><span class="gdl" data-gmv="${esc(p.id)}" title="Anderem Spiel zuordnen">⇄</span></button>`).join('') : '<div class="dim gnone">Keine Videos</div>';
  const arc = g.arc.length ? g.arc.sort((a, b) => String(a.art).localeCompare(String(b.art))).map(arcCard).join('') : '<div class="dim gnone">Nichts im Archiv</div>';
  const fl = g.files.sort((a, b) => String(b.at).localeCompare(String(a.at))).map((f) => fileRow(f)).join('') || '<div class="dim gnone">Keine eigenen Dateien. Mit „＋ Dateien“ oder per Ziehen (Mac) hinzufügen.</div>';
  el.innerHTML = `<div class="ghero"><button class="back2" id="gBack">‹ Alle Spiele</button><h2>${esc(g.spiel)}</h2><div class="meta">${[g.datum, g.ergebnis, g.saison ? 'Saison ' + g.saison : ''].filter(Boolean).map(esc).join(' · ')}</div>
    ${g.merged.length ? `<div class="merged">Zusammengefasst aus: ${g.merged.map((m) => `<span>${esc(m)} <button data-unm="${esc(m)}" title="Wieder trennen">trennen</button></span>`).join('')}</div>` : ''}
    <div class="gact"><button id="gDl">⬇ Alles herunterladen</button><button id="gLink">Link kopieren</button><button id="gMrg">Mit anderem Spiel zusammenfassen …</button>${CFG.f ? '<button id="gUp">＋ Dateien</button>' : ''}</div></div>`
    + sec('Videos', `<div class="ggrid">${pk}</div>`) + sec('Dateien', `<div class="ggrid">${fl}</div>`) + sec('XML', `<div class="ggrid">${xml}</div>`) + sec('Archiv', `<div class="ggrid">${arc}</div>`);
  $('#gMrg').onclick = () => pickGame(`Welches Spiel gehört mit zu „${g.spiel}“? (wird hier hineingenommen)`, (k) => { if (k && k !== g.spiel) gMerge([k], g.spiel); });
  const gu = $('#gUp'); if (gu) gu.onclick = () => fileIn({ where: 'game', game: g.spiel, label: `zum Spiel „${g.spiel}“` });
  el.querySelectorAll('[data-unm]').forEach((b) => (b.onclick = () => saveOrd((o) => { delete o.merge[b.dataset.unm]; })));
  $('#gBack').onclick = () => { ST.game = null; renderView(); };
  $('#gDl').onclick = () => dlGame(g); $('#gLink').onclick = () => shareLink('g', g.spiel);
  el.querySelectorAll('[data-gdl]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); dlPkg(b.dataset.gdl); }));
  el.querySelectorAll('[data-gmv]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const id = b.dataset.gmv; pickGame(`„${pkName(pkgById(id))}“ gehört zu`, (k) => gAssign(['p:' + id], k), { none: true }); }));
  el.querySelectorAll('.pk').forEach((b) => (b.onclick = () => openPkg(b.dataset.p)));
  wireArc(el, () => renderGame(key));
}

// ZIP ohne Kompression (XML sind klein), Dateinamen in UTF-8
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (d) => { let c = 0xffffffff; for (let i = 0; i < d.length; i++) c = CRC_T[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zipStore(files) {
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  const now = new Date(), dd = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(), dt = (now.getHours() << 11) | (now.getMinutes() << 5);
  const used = new Set();
  for (const f of files) {
    let nm = f.name, k = 2; while (used.has(nm)) nm = f.name.replace(/(\.[^.]+)?$/, ` (${k++})$1`); used.add(nm);
    const n = enc.encode(nm), crc = crc32(f.data), sz = f.data.length;
    const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, dt, true); h.setUint16(12, dd, true); h.setUint32(14, crc, true); h.setUint32(18, sz, true); h.setUint32(22, sz, true); h.setUint16(26, n.length, true);
    parts.push(new Uint8Array(h.buffer), n, f.data);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(12, dt, true); c.setUint16(14, dd, true); c.setUint32(16, crc, true); c.setUint32(20, sz, true); c.setUint32(24, sz, true); c.setUint16(28, n.length, true); c.setUint32(42, off, true);
    cen.push(new Uint8Array(c.buffer), n);
    off += 30 + n.length + sz;
  }
  const cs = cen.reduce((x, p) => x + p.length, 0);
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...cen, new Uint8Array(e.buffer)], { type: 'application/zip' });
}

// ---------------------------------------------------------------- Offline (Cache)
const MEDIA = 'boevi-hub-media';
const mKey = (pkg, f) => new URL(`media/${pkg}/${f}`, location.href).href;
async function offlineSet() { const s = new Set(); try { const c = await caches.open(MEDIA); for (const r of await c.keys()) { const m = /\/media\/([^/]+)\//.exec(r.url); if (m) s.add(m[1]); } } catch {} return s; }
async function cachedBlob(pkg, f) { try { const c = await caches.open(MEDIA); const r = await c.match(mKey(pkg, f)); return r ? r.blob() : null; } catch { return null; } }

// ---------------------------------------------------------------- Paket öffnen
async function openPkg(id) {
  ST.pkg = id; ST.man = LS.get('hub-pkg:' + id); ST.fb = LS.get('hub-fb:' + id, {}); ST.re = LS.get('hub-re:' + id, {}); ST.cur = null; ST.only = '';
  ST.mb = LS.get('hub-mb:' + id, {}); ST.open = LS.get('hub-open:' + id, {});
  show('sPkg'); $('#pName').textContent = ST.man ? ST.man.name : '…'; $('#sync').textContent = '';
  renderTl();
  if (navigator.onLine) {
    try {
      const man = await getJson(`pakete/${id}/paket.json`);
      if (man) { ST.man = man; LS.set('hub-pkg:' + id, man); }
      if (ST.me && CFG.f && !LS.get('hub-fbdirty:' + id)) {
        let fb = await getJson(`${id}/${fbName()}`, CFG.f).catch(() => null);
        if (!fb && !LS.get('hub-legdone:' + id)) { // früher hieß die Datei wie der Name: einmal übernehmen
          const old = legacyName(); fb = await getJson(`${id}/${old}`, CFG.f).catch(() => null);
          if (fb && fb.flags && !fb.gone) LS.set('hub-legacy:' + id, old); else fb = null;
          LS.set('hub-legdone:' + id, true);
        }
        if (fb && fb.flags) { ST.fb = { ...fb.flags, ...ST.fb }; LS.set('hub-fb:' + id, ST.fb); if (LS.get('hub-legacy:' + id)) LS.set('hub-fbdirty:' + id, true); }
      }
      await checkDel(id);
    } catch (e) { if (e.login) return needLogin(e.message); toast(e.message); }
  }
  if (!ST.man) { $('#tl').innerHTML = '<div class="empty">Video nicht gefunden. Es wurde vielleicht gelöscht.</div>'; return; }
  // "gesehen" an den Analysten melden
  if (ST.seen[id] !== ST.man.updated) { ST.seen[id] = ST.man.updated; LS.set('hub-seen', ST.seen); }
  LS.set('hub-lastpkg', id); LS.set('hub-lastpkgname', ST.man.name); devPing(true);
  LS.set('hub-seenat:' + id, new Date().toISOString()); LS.set('hub-fbdirty:' + id, true); setTimeout(fbFlush, 400);
  $('#pName').textContent = pkName(pkgById(ST.pkg)) || ST.man.name;
  renderTl(); updOfflineBtn(); updModeBtns();
  const all = clipsAll(); if (all[0]) selectClip(all[0].c.id, false);
}
// jede Szene: durchgehende Nummer im ganzen Paket (g) und Nummer in ihrer Reihe (nr)
const clipsAll = () => { if (!ST.man) return []; let g = 0; return ST.man.rows.flatMap((row, ri) => row.clips.map((c) => ({ row, ri, c, g: c.g || ++g }))); };
const gOf = (cid) => { const x = clipsAll().find((y) => y.c.id === cid); return x ? x.g : ''; };
const clipLabel = (c) => { const n = noteOf(c); return `[${c.nr}]${n ? ' ' + n : ''}`; };
const marks = (cid) => `${isF(cid) ? '<b class="fl">⚑</b>' : ''}${isM(cid) ? '<b class="mb">⚐</b>' : ''}${ST.fb[cid] && ST.fb[cid].n ? '<b class="nt">●</b>' : ''}${unread(cid) ? '<b class="re">↩</b>' : ''}`;

// ---------------------------------------------------------------- Organiser-Zeilen
function renderTl() {
  const L = layout() === 'links';
  $('#sPkg').classList.toggle('lay-l', L); $('#side').hidden = !L; $('#tl').hidden = L;
  if (L) return renderSide();
  const el = $('#tl'); if (!ST.man) { el.innerHTML = '<div class="empty">Lade …</div>'; return; }
  let g = 0;
  const total = clipsAll().reduce((x, y) => x + (y.c.dur || 0), 0) || 1;
  const pxs = Math.max(14, Math.min(60, (innerWidth * 1.6) / Math.max(30, total / Math.max(1, ST.man.rows.length)))); // Pixel pro Sekunde
  el.innerHTML = ST.man.rows.map((row, ri) => {
    const isCur = row.clips.some((c) => c.id === ST.cur);
    return `<div class="orow${isCur ? ' cur' : ''}" style="--gc:${esc(row.color || '#9aa4b2')}"><div class="rn">${ri + 1}</div><div class="rname">${esc(row.name)}</div><div class="clips">${row.clips.map((c) => {
      const w = Math.max(54, Math.round((c.dur || 3) * pxs)), gn = c.g || ++g;
      const off = !hit(c.id);
      return `<div class="clip${c.slide ? ' slide' : ''}${c.id === ST.cur ? ' cur' : ''}${off ? ' off' : ''}" data-c="${esc(c.id)}" style="width:${w}px"><em class="gn">${gn}</em>${c.id === ST.cur ? '▶' : ''}${marks(c.id)}<span>${esc(clipLabel(c))}</span></div>`;
    }).join('')}</div></div>`;
  }).join('');
  const cur = el.querySelector('.clip.cur'); if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
// Szenenliste links (wie im Sportscode Hub): Reihen zum Auf- und Zuklappen, darunter die Szenen
function renderSide() {
  const el = $('#side'); if (!ST.man) { el.innerHTML = '<div class="empty">Lade …</div>'; return; }
  const all = clipsAll();
  el.innerHTML = ST.man.rows.map((row, ri) => {
    const mine = all.filter((x) => x.ri === ri), isCur = mine.some((x) => x.c.id === ST.cur);
    const open = ST.open[row.id] != null ? ST.open[row.id] : isCur;
    const nf = mine.filter((x) => isF(x.c.id)).length, nm = mine.filter((x) => isM(x.c.id)).length;
    return `<div class="sg${isCur ? ' cur' : ''}" style="--gc:${esc(row.color || '#9aa4b2')}"><button class="sh" data-row="${esc(row.id)}"><i class="tw">${open ? '▾' : '▸'}</i><i class="sw"></i><b>${esc(row.name)}</b><small>${mine.length}${nf ? ` · <em class="fl">⚑${nf}</em>` : ''}${nm ? ` · <em class="mb">⚐${nm}</em>` : ''}</small></button>${open ? mine.map((x) => {
      const n = noteOf(x.c), off = !hit(x.c.id);
      return `<div class="si${x.c.id === ST.cur ? ' cur' : ''}${off ? ' off' : ''}${x.c.slide ? ' slide' : ''}" data-c="${esc(x.c.id)}"><em class="gn">${x.g}</em><span class="st">${x.c.id === ST.cur ? '▶ ' : ''}[${esc(x.c.nr)}] ${esc(n || row.name)}</span>${marks(x.c.id)}</div>`;
    }).join('') : ''}</div>`;
  }).join('');
  const cur = el.querySelector('.si.cur'); if (cur) cur.scrollIntoView({ block: 'nearest' });
}

// ---------------------------------------------------------------- Abspielen
const V = () => $('#vid');
let blobUrl = null;
function curInfo() { const all = clipsAll(), i = all.findIndex((x) => x.c.id === ST.cur); return { all, i, x: all[i] }; }
async function selectClip(cid, play) {
  ST.cur = cid; const { x } = curInfo(); if (!x) return;
  zoomReset();
  renderTl(); updCap();
  const v = V(), msg = $('#vmsg'); msg.hidden = true;
  if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = null; }
  let src = null;
  const b = await cachedBlob(ST.pkg, x.c.file); if (b) src = blobUrl = URL.createObjectURL(b);
  if (!src) {
    if (!navigator.onLine) { v.removeAttribute('src'); v.load(); msg.textContent = 'Offline: dieses Video ist nicht aufs Gerät geladen.'; msg.hidden = false; return; }
    src = clipSrc(ST.man, x.c);
    if (!src) { v.removeAttribute('src'); v.load(); msg.textContent = 'Dieses Video bitte in BÖVI einmal neu hochladen.'; msg.hidden = false; return; }
  }
  if (ST.cur !== cid) return;
  v.src = src; v.load(); v.playbackRate = ST.rate;
  if (play) v.play().catch(() => {});
}
function step(d, play = true) {
  const { all, i } = curInfo(); let j = i + d;
  if (ST.only) while (all[j] && !hit(all[j].c.id)) j += d;
  const n = all[j]; if (n) selectClip(n.c.id, play); else if (ST.only && d > 0 && play) toast('Letzte markierte Szene', 1400);
}
const noteOf = (c) => { const n = String(c.name || '').trim().replace(/^\d+\s*(\|\s*)?/, ''); return n && n !== String(c.nr) ? n : ''; };
function showClipInfo(cid) {
  const x = clipsAll().find((y) => y.c.id === cid); if (!x) return;
  const fb = ST.fb[cid] || {}, n = noteOf(x.c);
  $('#infoBody').innerHTML = `<b>Szene ${x.g} · [${esc(x.c.nr)}] ${esc(x.row.name)}</b>${n ? `<p>${esc(n)}</p>` : '<p class="dim">Keine Notiz vom Analysten</p>'}${isM(cid) ? '<p class="mbl">⚐ Vielleicht (nur für dich)</p>' : ''}${fb.f || fb.n ? `<div class="mine">${fb.f ? '<span class="fl">⚑ Deine Fahne</span>' : ''}${fb.n ? `<p>${esc(fb.n)}</p>` : ''}</div>` : ''}${thread(cid).map((r) => `<div class="msg${r.me ? ' me' : ''}"><span>${esc(r.n)}</span><small>${r.me ? 'Du' : esc(r.by || 'Analyst')} · ${esc(fmtDate(r.t))}</small></div>`).join('')}`;
  if (unread(cid)) { markRead(cid); renderTl(); }
  $('#infoPlay').onclick = () => { $('#infoDlg').hidden = true; selectClip(cid, true); };
  $('#infoDlg').hidden = false;
}
function renderThread(cid) {
  const L = thread(cid), el = $('#thr');
  el.innerHTML = L.map((r) => `<div class="msg${r.me ? ' me' : ''}"><span>${esc(r.n)}</span><small>${r.me ? 'Du' : esc(r.by || 'Analyst')} · ${esc(fmtDate(r.t))}</small></div>`).join('');
  el.hidden = !L.length; $('#repRow').hidden = !L.length; if (L.length) el.scrollTop = el.scrollHeight;
}
function openNote(cid) {
  $('#noteTxt').value = (ST.fb[cid] && ST.fb[cid].n) || ''; $('#repTxt').value = '';
  renderThread(cid); markRead(cid); renderTl();
  $('#noteDlg').hidden = false; setTimeout(() => (thread(cid).length ? $('#repTxt') : $('#noteTxt')).focus(), 50);
}
function sendReply() {
  const n = $('#repTxt').value.trim(); if (!n || !ST.cur) return;
  const f = ST.fb[ST.cur] || {}; setFb(ST.cur, { r: [...(f.r || []), { n, t: new Date().toISOString() }] });
  $('#repTxt').value = ''; renderThread(ST.cur);
}
function setOnly(k) {
  const was = ST.only; ST.only = k;
  const L = clipsAll().filter((y) => hit(y.c.id));
  if (k && !L.length) { ST.only = was; return toast(k === 'm' ? 'Noch keine Szene mit Vielleicht' : 'Noch keine markierte Szene'); }
  updModeBtns(); renderTl();
  if (k && !hit(ST.cur)) selectClip(L[0].c.id, true);
  toast(k ? `${ONLY.find((o) => o[0] === k)[1]}: ${L.length} Szene(n)` : 'Alle Szenen', 1300);
}
function setMaybe(cid) {
  if (ST.mb[cid]) delete ST.mb[cid]; else ST.mb[cid] = true;
  LS.set('hub-mb:' + ST.pkg, ST.mb); renderTl(); updCap();
  if (ST.only && !clipsAll().some((y) => hit(y.c.id))) { ST.only = ''; updModeBtns(); renderTl(); }
}
function updCap() {
  const { x } = curInfo(); if (!x) return;
  const n = noteOf(x.c);
  $('#lower').innerHTML = `<b>${x.g} · ${esc(x.row.name)} [${esc(x.c.nr)}]</b>${n ? `<span>${esc(n)}</span>` : ''}`;
  $('#lower').hidden = !ST.title; $('#cTitle').classList.toggle('on', ST.title);
  const fb = ST.fb[x.c.id] || {};
  $('#btnFlag').classList.toggle('on', !!fb.f); $('#btnNote').classList.toggle('on', !!fb.n); $('#btnMaybe').classList.toggle('on', isM(x.c.id));
}
// orange Leiste: läuft mit jedem Bild des Bildschirms mit (Safari meldet die Zeit sonst nur 4-mal pro Sekunde)
let rafOn = false, lastTxt = 0;
function bar() {
  const v = V(), d = v.duration || 0, t = v.currentTime || 0, p = d ? Math.min(1, t / d) : 0, w = $('#prog').clientWidth;
  $('#progI').style.transform = `scaleX(${p})`; $('#progK').style.transform = `translateX(${(p * w).toFixed(1)}px)`;
  const now = performance.now(); if (now - lastTxt > 90 || v.paused) { lastTxt = now; $('#time').textContent = `${fmtC(t)} / ${fmtC(d)}`; }
}
function loop() { bar(); if (!V().paused && !V().ended) requestAnimationFrame(loop); else rafOn = false; }
function tick() {
  const v = V();
  bar(); if (!v.paused && !rafOn) { rafOn = true; requestAnimationFrame(loop); }
  const pl = v.paused; if ($('#cPlay').dataset.p !== String(pl)) { $('#cPlay').dataset.p = String(pl); $('#cPlay').innerHTML = pl ? '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M7 4h4v16H7zM14 4h4v16h-4z"/></svg>'; }
}
const MODES = [['through', 'Durchlaufen', '→'], ['pause', 'Nach Clip pausieren', '⏸'], ['loop', 'Clip wiederholen', '↻']];
function updModeBtns() { const m = MODES.find((x) => x[0] === ST.mode) || MODES[0]; const pre = { f: '⚑', fm: '⚑⚐', m: '⚐' }[ST.only] || ''; $('#cMode').textContent = pre + m[2]; $('#cMode').classList.toggle('onl', !!ST.only); $('#cMode').title = m[1] + (ST.only ? ', ' + ONLY.find((o) => o[0] === ST.only)[1] : ''); $('#cRate').textContent = (ST.rate === 0.5 ? '½' : ST.rate) + '×'; }
function menu(anchor, items) {
  const el = $('#menu'), r = anchor.getBoundingClientRect();
  el.innerHTML = items.map((it, i) => (it.sep ? '<hr>' : `<button data-i="${i}" class="${it.on ? 'on' : ''}">${esc(it.label)}</button>`)).join('');
  el.hidden = false; el.style.left = Math.max(8, Math.min(innerWidth - 220, r.right - 210)) + 'px'; el.style.top = 'auto'; el.style.bottom = (innerHeight - r.top + 6) + 'px';
  el.querySelectorAll('button').forEach((b) => (b.onclick = () => { el.hidden = true; items[+b.dataset.i].fn(); }));
  setTimeout(() => addEventListener('pointerdown', function off(e) { if (!el.contains(e.target)) { el.hidden = true; removeEventListener('pointerdown', off, true); } }, true), 0);
}
function wirePlayer() {
  const v = V();
  ['timeupdate', 'play', 'pause', 'loadedmetadata', 'seeked'].forEach((e) => v.addEventListener(e, tick));
  v.addEventListener('loadedmetadata', () => { v.playbackRate = ST.rate; });
  v.addEventListener('ended', () => { if (ST.mode === 'loop') { v.currentTime = 0; v.play().catch(() => {}); } else if (ST.mode === 'through' || ST.only) step(1); });
  v.addEventListener('error', () => {
    const { x } = curInfo(); if (!x || blobUrl || !navigator.onLine) return;
    const msg = $('#vmsg'); msg.textContent = 'Video lädt nicht. Internet prüfen und Szene nochmal antippen.'; msg.hidden = false;
  });
  // Zeilen: kurz tippen = abspielen, lange drücken = ganzen Text zeigen (bleibt auch beim Neuzeichnen aktiv)
  for (const tl of [$('#tl'), $('#side')]) { let tm = null, long = false, x0 = 0, y0 = 0;
    const cl = (e) => e.target.closest && e.target.closest('[data-c]');
    tl.addEventListener('pointerdown', (e) => { const d = cl(e); if (!d) return; long = false; x0 = e.clientX; y0 = e.clientY; const cid = d.dataset.c; clearTimeout(tm); tm = setTimeout(() => { long = true; showClipInfo(cid); }, 520); });
    tl.addEventListener('pointermove', (e) => { if (Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) > 10) clearTimeout(tm); });
    ['pointerup', 'pointercancel'].forEach((ev) => tl.addEventListener(ev, () => clearTimeout(tm)));
    tl.addEventListener('scroll', () => clearTimeout(tm), { passive: true });
    tl.addEventListener('contextmenu', (e) => { const d = cl(e); if (!d) return; e.preventDefault(); clearTimeout(tm); if (!long) { long = true; showClipInfo(d.dataset.c); } });
    tl.addEventListener('click', (e) => {
      const h = e.target.closest && e.target.closest('[data-row]');
      if (h) { const id = h.dataset.row, isCur = ST.man.rows.find((r) => r.id === id).clips.some((c) => c.id === ST.cur); ST.open[id] = !(ST.open[id] != null ? ST.open[id] : isCur); LS.set('hub-open:' + ST.pkg, ST.open); return renderTl(); }
      const d = cl(e); if (!d) return; if (long) { long = false; return; } selectClip(d.dataset.c, true); }); }
  $('#cPlay').onclick = () => (v.paused ? v.play().catch(() => {}) : v.pause());
  $('#cPrev').onclick = () => (v.currentTime > 1.5 ? (v.currentTime = 0) : step(-1));
  $('#cNext').onclick = () => step(1);
  $('#cBack').onclick = () => (v.currentTime = Math.max(0, v.currentTime - 5));
  $('#cFwd').onclick = () => (v.currentTime = Math.min(v.duration || 0, v.currentTime + 5));
  $('#stage').onclick = (e) => { if (e.target === v && !ZM.moved) v.paused ? v.play().catch(() => {}) : v.pause(); ZM.moved = false; };
  wireZoom();
  // orange Leiste ziehen (nur innerhalb des Clips)
  const pr = $('#prog');
  const seek = (e) => { const r = pr.getBoundingClientRect(); if (v.duration) { v.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * v.duration; bar(); } };
  pr.addEventListener('pointerdown', (e) => { const was = !v.paused; v.pause(); pr.setPointerCapture(e.pointerId); seek(e); const mv = (ev) => seek(ev); const up = () => { pr.removeEventListener('pointermove', mv); pr.removeEventListener('pointerup', up); pr.removeEventListener('pointercancel', up); if (was) v.play().catch(() => {}); }; pr.addEventListener('pointermove', mv); pr.addEventListener('pointerup', up); pr.addEventListener('pointercancel', up); });
  $('#cMode').onclick = (e) => menu(e.currentTarget, [...MODES.map(([k, l]) => ({ label: l, on: ST.mode === k, fn: () => { ST.mode = k; LS.set('hub-mode', k); updModeBtns(); toast(l, 1200); } })),
    { sep: true }, ...ONLY.map(([k, l]) => ({ label: (ST.only === k ? '✓ ' : '') + l, on: ST.only === k, fn: () => setOnly(k) }))]);
  $('#cTitle').onclick = () => { ST.title = !ST.title; LS.set('hub-title', ST.title); updCap(); toast(ST.title ? 'Unterschrift an' : 'Unterschrift aus', 1000); };
  $('#fullX').onclick = () => document.body.classList.remove('full');
  $('#cRate').onclick = (e) => menu(e.currentTarget, [0.5, 1, 2].map((r) => ({ label: `${r === 0.5 ? '½' : r}× Tempo`, on: ST.rate === r, fn: () => { ST.rate = r; LS.set('hub-rate', r); v.playbackRate = r; updModeBtns(); } })));
  $('#cFull').onclick = () => { document.body.classList.toggle('full'); };
  addEventListener('resize', () => { if (!$('#sPkg').hidden) { renderTl(); zoomApply(); bar(); } });
}

// ---------------------------------------------------------------- Zoomen im Video (zwei Finger, Trackpad), springt bei der nächsten Szene zurück
const ZM = { s: 1, x: 0, y: 0, moved: false };
function zoomApply() {
  const st = $('#stage'), v = V(), w = st.clientWidth, h = st.clientHeight;
  ZM.s = Math.max(1, Math.min(5, ZM.s));
  const mx = (w * (ZM.s - 1)) / 2, my = (h * (ZM.s - 1)) / 2;
  ZM.x = Math.max(-mx, Math.min(mx, ZM.x)); ZM.y = Math.max(-my, Math.min(my, ZM.y));
  if (ZM.s < 1.02) { ZM.s = 1; ZM.x = ZM.y = 0; }
  v.style.transform = ZM.s === 1 ? '' : `translate(${ZM.x}px, ${ZM.y}px) scale(${ZM.s})`;
  const b = $('#zoomB'); b.hidden = ZM.s === 1; b.textContent = ZM.s.toFixed(1).replace('.', ',') + '× ✕';
}
function zoomReset() { ZM.s = 1; ZM.x = ZM.y = 0; zoomApply(); }
// Zoom um einen Punkt (px relativ zur Bühnenmitte)
function zoomAt(ns, cx, cy) { const k = Math.max(1, Math.min(5, ns)) / ZM.s; ZM.x = cx - (cx - ZM.x) * k; ZM.y = cy - (cy - ZM.y) * k; ZM.s *= k; zoomApply(); }
function wireZoom() {
  const st = $('#stage'), P = new Map(); let pinch = null, pan = null, lastTap = 0;
  const rel = (e) => { const r = st.getBoundingClientRect(); return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]; };
  st.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    P.set(e.pointerId, rel(e)); try { st.setPointerCapture(e.pointerId); } catch {}
    if (P.size === 2) { const [a, b] = [...P.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, s: ZM.s, cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, x: ZM.x, y: ZM.y }; pan = null; ZM.moved = true; }
    else if (P.size === 1) { pan = { p: rel(e), x: ZM.x, y: ZM.y }; }
  });
  st.addEventListener('pointermove', (e) => {
    if (!P.has(e.pointerId)) return; P.set(e.pointerId, rel(e));
    if (pinch && P.size >= 2) {
      const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
      const ns = Math.max(1, Math.min(5, (pinch.s * d) / pinch.d)), k = ns / pinch.s;
      ZM.s = ns; ZM.x = cx - (pinch.cx - pinch.x) * k; ZM.y = cy - (pinch.cy - pinch.y) * k; zoomApply();
    } else if (pan && ZM.s > 1) {
      const p = rel(e), dx = p[0] - pan.p[0], dy = p[1] - pan.p[1];
      if (Math.abs(dx) + Math.abs(dy) > 6) ZM.moved = true;
      ZM.x = pan.x + dx; ZM.y = pan.y + dy; zoomApply();
    }
  });
  const up = (e) => {
    P.delete(e.pointerId);
    if (P.size < 2) pinch = null;
    if (P.size === 1) { const [p] = [...P.values()]; pan = { p, x: ZM.x, y: ZM.y }; } else if (!P.size) pan = null;
    // Doppeltipp: zurück auf normal
    if (e.type === 'pointerup' && !P.size && !ZM.moved) { const t = Date.now(); if (t - lastTap < 300 && ZM.s > 1) { zoomReset(); ZM.moved = true; setTimeout(() => (ZM.moved = false), 350); } lastTap = t; }
  };
  st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up);
  // Trackpad am Mac: zwei Finger zusammen/auseinander (kommt als Mausrad mit Strg), zwei Finger schieben = verschieben
  st.addEventListener('wheel', (e) => {
    if (e.ctrlKey) { e.preventDefault(); const [cx, cy] = rel(e); zoomAt(ZM.s * Math.exp(-e.deltaY * 0.01), cx, cy); }
    else if (ZM.s > 1) { e.preventDefault(); ZM.x -= e.deltaX; ZM.y -= e.deltaY; zoomApply(); }
  }, { passive: false });
  // Safari: eigene Zwei-Finger-Geste nicht als Seiten-Zoom
  ['gesturestart', 'gesturechange'].forEach((g) => st.addEventListener(g, (e) => e.preventDefault()));
  $('#zoomB').onclick = (e) => { e.stopPropagation(); zoomReset(); };
}

// ---------------------------------------------------------------- Fahnen, Notizen, "gesehen" (gehen zurück an BÖVI)
const legacyName = () => (ST.me && ST.me.name ? ST.me.name.toLowerCase().replace(/[^a-z0-9äöüß._-]+/gi, '_') : 'co') + '.json';
const fbName = () => `g-${DEV}.json`;
// Vom Analysten gelöschte Fahnen/Notizen auch hier entfernen
// Antworten des Analysten
const thread = (cid) => { const mine = ((ST.re || {})[cid] || []).filter((r) => r.to === DEV || r.to === '*').map((r) => ({ ...r, me: false })); const f = ST.fb[cid] || {}; return [...mine, ...(f.r || []).map((r) => ({ ...r, me: true }))].sort((a, b) => String(a.t).localeCompare(String(b.t))); };
const unread = (cid) => { const L = ((ST.re || {})[cid] || []).filter((r) => r.to === DEV || r.to === '*'); if (!L.length) return false; const last = L[L.length - 1].t; return String(last) > String(LS.get(`hub-read:${ST.pkg}:${cid}`, '')); };
const markRead = (cid) => { LS.set(`hub-read:${ST.pkg}:${cid}`, new Date().toISOString()); };
async function loadRe(pk) {
  if (!CFG.f || !navigator.onLine) return;
  const j = await getJson(`${pk}/_antworten.json`, CFG.f).catch(() => null); const re = (j && j.re) || {};
  const ch = JSON.stringify(re) !== JSON.stringify(LS.get('hub-re:' + pk, {})); LS.set('hub-re:' + pk, re);
  if (pk === ST.pkg && ch) { const had = Object.keys(ST.re || {}).length; ST.re = re; renderTl(); updCap(); if (had || Object.keys(re).length) { const n = clipsAll().filter((y) => unread(y.c.id)).length; if (n) toast(`Neue Antwort vom Analysten (${n} Szene${n > 1 ? 'n' : ''})`); } }
}
async function checkDel(pk) {
  loadRe(pk);
  if (!CFG.f || !navigator.onLine) return;
  const j = await getJson(`${pk}/_entfernt.json`, CFG.f).catch(() => null); const D = j && j.del && j.del[DEV]; if (!D) return;
  const fb = pk === ST.pkg ? ST.fb : LS.get('hub-fb:' + pk, {}); let ch = 0;
  for (const [cid, t] of Object.entries(D)) if (fb[cid] && String(fb[cid].t || '') <= String(t)) { delete fb[cid]; ch++; }
  if (!ch) return;
  LS.set('hub-fb:' + pk, fb); LS.set('hub-fbdirty:' + pk, true);
  if (pk === ST.pkg) { ST.fb = fb; if (ST.only && !clipsAll().some((y) => hit(y.c.id))) { ST.only = ''; updModeBtns(); } renderTl(); updCap(); }
  fbFlush(pk);
}
function setFb(cid, ch) {
  const o = { ...(ST.fb[cid] || {}), ...ch, t: new Date().toISOString() };
  if (!o.f && !o.n && !(o.r && o.r.length)) delete ST.fb[cid]; else ST.fb[cid] = o;
  LS.set('hub-fb:' + ST.pkg, ST.fb); ST.fbDirty = true; LS.set('hub-fbdirty:' + ST.pkg, true);
  renderTl(); updCap(); clearTimeout(setFb.t); setFb.t = setTimeout(fbFlush, 1200);
}
async function fbFlush(pk = ST.pkg) {
  if (!pk || !LS.get('hub-fbdirty:' + pk)) return;
  const sy = $('#sync'), mine = pk === ST.pkg;
  if (!navigator.onLine) { if (mine) sy.textContent = 'wird gesendet, sobald Netz da ist'; return; }
  try {
    if (!CFG.f) throw new Error('kein Rückmelde-Link');
    const body = JSON.stringify({ v: 2, pkg: pk, by: meBy(), at: new Date().toISOString(), seen: LS.get('hub-seenat:' + pk), flags: LS.get('hub-fb:' + pk, {}) });
    const r = await fetch(api('put', { t: CFG.f, p: `${pk}/${fbName()}` }), { method: 'PUT', headers: { 'X-Pw': CFG.pw || '', 'Content-Type': 'application/json' }, body });
    if (r.status === 401) throw Object.assign(new Error('Passwort falsch'), { login: true });
    if (!r.ok) throw new Error('Fehler ' + r.status);
    const leg = LS.get('hub-legacy:' + pk);
    if (leg && leg !== fbName()) { const r2 = await fetch(api('put', { t: CFG.f, p: `${pk}/${leg}` }), { method: 'PUT', headers: { 'X-Pw': CFG.pw || '', 'Content-Type': 'application/json' }, body: JSON.stringify({ v: 2, gone: true, flags: {} }) }).catch(() => null); if (r2 && r2.ok) LS.del('hub-legacy:' + pk); }
    LS.del('hub-fbdirty:' + pk); if (mine) { ST.fbDirty = false; if (Object.keys(ST.fb).length) { sy.textContent = '✓ beim Analysten'; sy.classList.add('ok'); } }
  } catch (e) { if (e.login) return needLogin(e.message); if (mine) sy.textContent = 'Senden später …'; setTimeout(() => fbFlush(pk), 15000); }
}

// ---------------------------------------------------------------- Aufs Gerät laden
async function updOfflineBtn() { if (DL.pk === ST.pkg) return; const s = await offlineSet(); $('#btnOffline').innerHTML = s.has(ST.pkg) ? '✓<span>Auf dem Gerät</span>' : '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg><span>Laden</span>'; }
const DL = { pk: null };
async function downloadPkg(pk, prog) {
  const man = pk === ST.pkg && ST.man ? ST.man : (await getJson(`pakete/${pk}/paket.json`)) || LS.get('hub-pkg:' + pk);
  if (!man) throw new Error('Paket nicht gefunden'); LS.set('hub-pkg:' + pk, man);
  const L = man.rows.flatMap((r) => r.clips), c = await caches.open(MEDIA), keep = new Set(L.map((x) => mKey(pk, x.file)));
  DL.pk = pk; let i = 0;
  try {
    for (const cl of L) {
      i++; if (prog) prog(i, L.length);
      if (await c.match(mKey(pk, cl.file))) continue;
      // direkt aus der MSV Cloud; nur falls der Browser das nicht erlaubt (CORS), über den Vermittler
      let r = null; const direct = clipSrc(man, cl);
      if (direct) r = await fetch(direct).catch(() => null);
      if (!r || !r.ok) r = await fetch(fileUrl(`pakete/${pk}/${cl.file}`));
      if (!r.ok) throw new Error('Download fehlgeschlagen');
      await c.put(mKey(pk, cl.file), new Response(await r.blob(), { headers: { 'Content-Type': 'video/mp4' } }));
    }
    for (const r of await c.keys()) if (r.url.includes(`/media/${pk}/`) && !keep.has(r.url)) await c.delete(r); // alte Fassungen weg
    LS.set('hub-offv:' + pk, man.updated || true);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  } finally { DL.pk = null; }
}
async function removePkg(pk) { const c = await caches.open(MEDIA); for (const r of await c.keys()) if (r.url.includes(`/media/${pk}/`)) await c.delete(r); LS.del('hub-offv:' + pk); }
async function offlineToggle() {
  const s = await offlineSet(), pk = ST.pkg; if (DL.pk) return toast('Es wird gerade schon geladen');
  if (s.has(pk)) { if (!confirm('Video vom Gerät löschen? (Bleibt im Hub)')) return; await removePkg(pk); toast('Vom Gerät gelöscht'); return updOfflineBtn(); }
  if (!navigator.onLine) return toast('Dafür braucht es Netz');
  try { await downloadPkg(pk, (i, n) => { if (ST.pkg === pk) $('#btnOffline').innerHTML = `<span>${i}/${n}</span>`; }); toast('Video ist jetzt auf dem Gerät'); }
  catch (e) { toast('Laden: ' + e.message); }
  updOfflineBtn();
}
// Einstellung: neue Pakete automatisch aufs Gerät laden
async function autoLoad() {
  if (!LS.get('hub-auto', false) || !navigator.onLine || DL.pk || autoLoad.run) return;
  autoLoad.run = true;
  try {
    for (const p of (ST.idx && ST.idx.pakete) || []) {
      if (LS.get('hub-offv:' + p.id) === p.updated || !navigator.onLine) continue;
      try { await downloadPkg(p.id, (i, n) => { const el = $('#net'); if (el) el.textContent = `lädt ${p.name.slice(0, 18)} ${i}/${n}`; }); } catch {}
    }
  } finally { autoLoad.run = false; net(); renderList(); }
}

// ---------------------------------------------------------------- Einstellungen
let setFrom = 'sList';
async function openSettings() {
  setFrom = !$('#sPkg').hidden ? 'sPkg' : 'sList'; if (setFrom === 'sPkg') V().pause();
  show('sSet'); renderSettings();
}
function seg(id, opts, cur) { return `<div class="seg" data-s="${id}">${opts.map(([v, l]) => `<button data-v="${esc(v)}" class="${String(cur) === String(v) ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>`; }
function trashHtml() {
  const T = [...(ST.ord.trash || []), ...FL().items.filter((f) => f.trash && !f.trash.via).map((f) => ({ type: 'file', ref: f.id, name: f.name, ...f.trash }))].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  if (!T.length) return '<p class="hint">Leer. Gelöschtes bleibt hier 5 Tage, dann ist es endgültig weg.</p>';
  const lab = { pk: 'Video', folder: 'Ordner', arc: 'Archiv', file: 'Datei' };
  return T.map((t) => {
    const left = Math.max(0, TRASH_DAYS - Math.floor((Date.now() - new Date(t.at).getTime()) / 86400000));
    return `<div class="tr" data-t="${esc(t.type + '|' + t.ref)}"><div class="trn"><span class="tag art">${lab[t.type] || ''}</span><b>${esc(t.name || t.ref)}</b>
      <span class="meta">gelöscht ${esc(fmtDate(t.at))}${t.by ? ' von ' + esc(t.by) : ''} · ${t.now ? (t.type === 'file' ? 'wird gerade gelöscht' : 'wird beim nächsten Start von BÖVI endgültig gelöscht') : `noch ${left} Tag${left === 1 ? '' : 'e'}`}</span></div>
      <button data-tr="back">Wiederherstellen</button>${t.now ? '' : '<button data-tr="now" class="danger">Endgültig löschen</button>'}</div>`;
  }).join('') + '<p class="hint">Videos, Ordner und Archiv löscht BÖVI am Mac endgültig (ist der Mac aus, beim nächsten Start). Hochgeladene Dateien löscht der Hub selbst.</p>';
}
function wireTrash() {
  const c = $('#trashCard'); if (!c) return;
  c.querySelectorAll('[data-tr]').forEach((b) => (b.onclick = () => {
    const [type, ref] = b.closest('[data-t]').dataset.t.split(/\|(.*)/s);
    if (type === 'file') {
      if (b.dataset.tr === 'back') saveFiles((L) => { const x = L.items.find((y) => y.id === ref); if (x) delete x.trash; }).then(renderSettings);
      else if (confirm('Endgültig löschen? Das lässt sich nicht rückgängig machen.')) saveFiles((L) => { const x = L.items.find((y) => y.id === ref); if (x && x.trash) x.trash.now = true; }).then(() => fPurge(true)).then(renderSettings);
      return;
    }
    // Ordner: Dateien, die mit dem Ordner in den Papierkorb kamen, gehen mit
    const via = type === 'folder' ? FL().items.filter((f) => f.trash && f.trash.via === ref) : [];
    if (b.dataset.tr === 'back') { saveOrd((o) => { o.trash = (o.trash || []).filter((t) => !(t.type === type && t.ref === ref)); }); if (via.length) saveFiles((L) => { for (const x of L.items) if (x.trash && x.trash.via === ref) delete x.trash; }, true); }
    else if (confirm('Endgültig löschen? Das lässt sich nicht rückgängig machen.')) { saveOrd((o) => { for (const t of o.trash || []) if (t.type === type && t.ref === ref) t.now = true; }); if (via.length) saveFiles((L) => { for (const x of L.items) if (x.trash && x.trash.via === ref) x.trash.now = true; }, true).then(() => fPurge(true)); }
  }));
}
async function renderSettings() {
  const me = ST.me || {}, light = document.documentElement.classList.contains('light');
  let use = '';
  try { const e = await navigator.storage.estimate(); use = (e.usage / 1048576 > 1024 ? (e.usage / 1073741824).toFixed(1) + ' GB' : Math.round(e.usage / 1048576) + ' MB'); } catch {}
  const offl = await offlineSet();
  await loadOrd(); await loadFiles().catch(() => {});
  $('#setBody').innerHTML = `
    <h3>Papierkorb</h3>
    <div class="card" id="trashCard">${trashHtml()}</div>
    <h3>Speicher in der Cloud</h3>
    <div class="card"><div class="li"><span>Frei</span><b id="sQuota">…</b></div><div class="li"><span>Hochgeladene Dateien</span><b>${visFiles().length} · ${mb(visFiles().reduce((x, f) => x + f.size, 0))}</b></div></div>
    <h3>Ich</h3>
    <div class="card"><label>Name<input id="sName" value="${esc(me.name || '')}" placeholder="z.B. Marvin" autocomplete="name"></label>
      <label>Kürzel<input id="sKz" value="${esc(me.kz || '')}" placeholder="${esc(kzOf(me.name))}" maxlength="3" autocapitalize="characters"></label>
      <p class="hint">Dein Name und Kürzel stehen beim Analysten an deinen Fahnen und Notizen.</p></div>
    <h3>Ansicht</h3>
    <div class="card"><div class="li"><span>Darstellung</span>${seg('theme', [['dunkel', 'Dunkel'], ['hell', 'Hell']], light ? 'hell' : 'dunkel')}</div>
      <div class="li"><span>Szenenliste</span>${seg('layout', [['unten', 'Unten'], ['links', 'Links']], layout())}</div>
      <div class="li"><span>Zeilen</span>${seg('rows', [['normal', 'Normal'], ['gross', 'Groß']], LS.get('hub-rows', 'normal'))}</div>
      <div class="li"><span>Unterschrift im Video</span>${seg('title', [['1', 'An'], ['0', 'Aus']], ST.title ? '1' : '0')}</div></div>
    <h3>Wiedergabe</h3>
    <div class="card"><div class="li"><span>Modus</span>${seg('mode', MODES.map(([k, l]) => [k, l.replace('Nach Clip pausieren', 'Pausieren').replace('Clip wiederholen', 'Wiederholen')]), ST.mode)}</div>
      <div class="li"><span>Tempo</span>${seg('rate', [[0.5, '½×'], [1, '1×'], [2, '2×']], ST.rate)}</div></div>
    <h3>Auf dem Gerät</h3>
    <div class="card"><div class="li"><span>Neue Videos automatisch laden</span>${seg('auto', [['1', 'An'], ['0', 'Aus']], LS.get('hub-auto', false) ? '1' : '0')}</div>
      <div class="li"><span>Belegt</span><b>${offl.size} Video(s)${use ? ' · ' + use : ''}</b></div>
      <button class="wide danger" id="sClear"${offl.size ? '' : ' disabled'}>Alle Videos vom Gerät löschen</button></div>
    <h3>App</h3>
    <div class="card"><div class="li"><span>Version</span><b>${APP_VER}</b></div>
      <button class="wide" id="sUpd">Neueste Version holen</button>
      <button class="wide danger" id="sOut">Abmelden</button></div>`;
  const saveMe = () => {
    const name = $('#sName').value.trim(), kz = $('#sKz').value.trim().toUpperCase().slice(0, 3);
    if (!name) return; const old = JSON.stringify(ST.me || {});
    ST.me = { name, ...(kz ? { kz } : {}) }; if (JSON.stringify(ST.me) === old) return;
    LS.set('hub-me', ST.me); $('#sKz').placeholder = kzOf(name);
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && (k.startsWith('hub-fb:') || k.startsWith('hub-seenat:'))) LS.set('hub-fbdirty:' + k.split(':')[1], true); }
    clearTimeout(saveMe.t); saveMe.t = setTimeout(() => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('hub-fbdirty:')) fbFlush(k.slice(12)); } }, 800);
    devPing(true); toast('Gespeichert', 900);
  };
  $('#sName').onchange = saveMe; $('#sKz').onchange = saveMe;
  if (CFG.f) quota().then((q) => { const e = $('#sQuota'); if (e) e.textContent = q && q.free != null ? (q.free < 0 ? 'unbegrenzt' : mb(q.free)) : 'unbekannt'; }); else $('#sQuota').textContent = 'unbekannt';
  wireTrash();
  document.querySelectorAll('#setBody .seg').forEach((sg) => sg.querySelectorAll('button').forEach((b) => (b.onclick = () => {
    const v = b.dataset.v, k = sg.dataset.s;
    sg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    if (k === 'theme') setTheme(v);
    if (k === 'rows') { LS.set('hub-rows', v); applyRows(); }
    if (k === 'layout') LS.set('hub-layout', v);
    if (k === 'title') { ST.title = v === '1'; LS.set('hub-title', ST.title); }
    if (k === 'mode') { ST.mode = v; LS.set('hub-mode', v); updModeBtns(); }
    if (k === 'rate') { ST.rate = +v; LS.set('hub-rate', ST.rate); V().playbackRate = ST.rate; updModeBtns(); }
    if (k === 'auto') { LS.set('hub-auto', v === '1'); if (v === '1') autoLoad(); }
  })));
  $('#sClear').onclick = async () => { if (!confirm('Alle Videos vom Gerät löschen? Im Hub bleiben sie.')) return; const c = await caches.open(MEDIA); for (const r of await c.keys()) await c.delete(r); for (const k of Object.keys(localStorage)) if (k.startsWith('hub-offv:')) localStorage.removeItem(k); toast('Gerät ist leer'); renderSettings(); };
  $('#sUpd').onclick = async () => {
    toast('Hole neueste Version …');
    try { for (const r of (await navigator.serviceWorker.getRegistrations())) await r.unregister(); for (const k of await caches.keys()) if (k !== MEDIA) await caches.delete(k); } catch {}
    setTimeout(() => location.reload(), 300);
  };
  $('#sOut').onclick = () => { if (!confirm('Abmelden?')) return; CFG.pw = ''; LS.set('hub-cfg2', CFG); needLogin(); };
}
function closeSettings() {
  const n = $('#sName'); if (n && n.value.trim() && (!ST.me || n.value.trim() !== ST.me.name)) n.onchange();
  if (setFrom === 'sPkg' && ST.man) { show('sPkg'); renderTl(); updCap(); updModeBtns(); } else loadList(true);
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
    ST.me = { ...(ST.me && ST.me.name === name ? ST.me : {}), name }; LS.set('hub-me', ST.me); LS.set('hub-cfg2', CFG);
    ST.idx = idx || { pakete: [] }; LS.set('hub-idx', ST.idx);
    $('#inPw').value = ''; loadList(true); devPing(true);
  } catch (e) { CFG.pw = ''; needLogin(e.message); }
  finally { $('#btnLogin').disabled = false; }
}
async function boot() {
  wirePlayer();
  $('#btnLogin').onclick = () => doLogin();
  $('#inPw').addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });
  $('#btnSet').onclick = openSettings; $('#btnSet2').onclick = openSettings; $('#btnSetBack').onclick = closeSettings;
  $('#infoClose').onclick = () => ($('#infoDlg').hidden = true);
  $('#infoDlg').onclick = (e) => { if (e.target.id === 'infoDlg') $('#infoDlg').hidden = true; };
  // gelöschte Fahnen vom Analysten regelmäßig abholen, solange ein Paket offen ist
  setInterval(() => { if (ST.pkg && !$('#sPkg').hidden && navigator.onLine) checkDel(ST.pkg); }, 30000);
  $('#btnReload').onclick = () => (ST.view === 'pk' ? loadList() : loadArc());
  $('#btnTheme').onclick = toggleTheme;
  $('#btnBack').onclick = () => { V().pause(); fbFlush(); loadList(true); };
  $('#btnFlag').onclick = () => { if (ST.cur) setFb(ST.cur, { f: !(ST.fb[ST.cur] && ST.fb[ST.cur].f) }); };
  $('#btnNote').onclick = () => { if (ST.cur) openNote(ST.cur); };
  $('#btnMaybe').onclick = () => { if (ST.cur) setMaybe(ST.cur); };
  $('#repSend').onclick = sendReply; $('#repTxt').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendReply(); } });
  $('#noteCan').onclick = () => ($('#noteDlg').hidden = true);
  $('#noteOk').onclick = () => { $('#noteDlg').hidden = true; setFb(ST.cur, { n: $('#noteTxt').value.trim() }); };
  $('#btnOffline').onclick = () => offlineToggle();
  $('#q').oninput = (e) => { ST.q = e.target.value; renderView(); };
  document.querySelectorAll('#views button[data-v]').forEach((b) => (b.onclick = () => { if (b.dataset.v === 'game') ST.game = null; setView(b.dataset.v); }));
  $('#layBtn').onclick = () => { const v = ST.view || 'pk'; ST.lay[v] = (ST.lay[v] || 'list') === 'list' ? 'grid' : 'list'; LS.set('hub-lay', ST.lay); renderView(); };
  $('#btnDlClip').onclick = () => { const { x } = curInfo(); if (!x || !x.c.file) return toast('Erst einen Clip wählen'); const name = dlName(`${x.c.nr || ''} ${x.c.name || ''}`) + (x.c.file.match(/\.[a-z0-9]+$/i) || ['.mp4'])[0]; dlDialog('Clip herunterladen', [{ name, url: fileUrl(`pakete/${ST.pkg}/${x.c.file}`) }]); };
  wireDrop();
  $('#xmlIn').onchange = (e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) xmlUpload(fs); };
  document.querySelectorAll('#chips button').forEach((b) => (b.onclick = () => { ST.filt = b.dataset.f; document.querySelectorAll('#chips button').forEach((x) => x.classList.toggle('on', x === b)); renderList(); }));
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  setTimeout(() => $('#splash').classList.add('out'), 700);
  if (!CFG.w || !CFG.r || !CFG.pw || !ST.me) return needLogin();
  loadList(); devPing(true); setView(ST.view || 'pk');
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { devPing(); if (ST.pkg && !$('#sPkg').hidden) checkDel(ST.pkg); } });
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('hub-fbdirty:')) fbFlush(k.slice(12)); }
}
boot();
