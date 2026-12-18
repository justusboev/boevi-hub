'use strict';
/* BÖVI Hub: eigene Dateien hoch- und runterladen (alle Arten, auch große Videos), Spiele zusammenfassen, Vorschau.
   Die Dateien liegen in der Rückmeldung unter _dateien/<id>/000000.bin … (in Stücken, weil Cloudflare pro Anfrage
   höchstens 100 MB annimmt). Der Vermittler setzt sie beim Laden wieder zusammen.
   Inhaltsverzeichnis: _dateien/_liste.json. Zuordnung zu Spielen und Ordnern: _ordnung.json (assign, merge, fd).
   Wird vor hub.js geladen: hier stehen nur Funktionen, nichts läuft beim Laden. */

const F_CHUNK = 48 * 1048576;   // Stückgröße beim Hochladen
const F_MAXPARTS = 45;          // so viele Stücke liefert der Vermittler höchstens in einer Antwort
const F_MAXSIZE = 95 * 1048576 * F_MAXPARTS; // gut 4 GB
const fChunk = (size) => { const dbg = +LS.get('hub-chunkmb', 0); const min = dbg ? dbg * 1048576 : F_CHUNK; return Math.max(min, Math.ceil(size / F_MAXPARTS / 1048576) * 1048576); };
const fParts = (f) => Math.max(1, Math.ceil(f.size / f.chunk));
const fExt = (n) => (String(n).match(/\.([a-z0-9]{1,5})$/i) || [, ''])[1].toLowerCase();
const fKind = (n) => { const e = fExt(n); return ['mp4', 'm4v', 'mov', 'webm'].includes(e) ? 'video' : ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'svg'].includes(e) ? 'bild' : e === 'pdf' ? 'pdf' : ['xml', 'txt', 'csv', 'json', 'md'].includes(e) ? 'text' : ['mp3', 'm4a', 'wav'].includes(e) ? 'audio' : ''; };

// ---------------------------------------------------------------- Liste der Dateien
const FL = () => ST.files || (ST.files = LS.get('hub-files', { v: 1, items: [] }));
async function loadFiles() {
  if (!CFG.f || !navigator.onLine) return FL();
  try { const j = await getJson('_dateien/_liste.json', CFG.f); ST.files = j && j.items ? j : { v: 1, items: [] }; LS.set('hub-files', ST.files); } catch (e) { if (e.login) throw e; }
  return FL();
}
async function saveFiles(op, quiet) {
  await loadFiles(); op(FL()); ST.files.v = 1; ST.files.t = new Date().toISOString(); LS.set('hub-files', ST.files);
  const r = await fetch(api('put', { t: CFG.f, p: '_dateien/_liste.json' }), { method: 'PUT', headers: { 'X-Pw': CFG.pw || '', 'Content-Type': 'application/json' }, body: JSON.stringify(ST.files) }).catch(() => null);
  if (!r || !r.ok) toast('Dateiliste konnte nicht gespeichert werden');
  if (!quiet) renderView();
}
const fById = (id) => FL().items.find((f) => f.id === id);
const fFolder = (f) => (ST.ord.fd && ST.ord.fd[f.id] !== undefined ? ST.ord.fd[f.id] : f.folder || '');
const fHidden = (f) => !!f.trash || (f.where === 'pk' && inTrashFolder(fFolder(f)));
const visFiles = () => FL().items.filter((f) => !fHidden(f) && !f.unfertig);
const catUrl = (f, dl) => api('cat', { t: CFG.f, p: `_dateien/${f.id}`, s: f.size, c: f.chunk, n: f.name, x: CFG.pw || '', ...(dl ? { dl: 1 } : {}) });

// ---------------------------------------------------------------- Spiele: Zuordnen und Zusammenfassen (in _ordnung.json)
// assign['p:<paket>' | 'a:<archiv>' | 'd:<datei>'] = Spiel (oder '' = keinem Spiel); merge[<Spiel>] = <Spiel, in das es gehört>
function gResolve(k) { let n = 0; const M = ST.ord.merge || {}; while (k && M[k] && M[k] !== k && n++ < 20) k = M[k]; return k || ''; }
function gKey(ref, own) { const A = ST.ord.assign || {}; return gResolve(A[ref] !== undefined ? A[ref] : own || ''); }
const gAssign = (refs, key) => saveOrd((o) => { o.assign = o.assign || {}; for (const r of refs) o.assign[r] = key; });
function gMerge(keys, target) {
  saveOrd((o) => { o.merge = o.merge || {}; for (const k of keys) if (k && k !== target) o.merge[k] = target; delete o.merge[target]; });
  toast(`${keys.filter((k) => k !== target).length} zusammengefasst in „${target}“`);
}
// Spiel aus Datei- oder Ordnernamen: 20231105_MS_MSV-RWE…, 2023-11-05 MSV-RWE, „20231105 MSV - RWE“
function gDetect(name) {
  const k = keyOfName(name); if (k) return k.spiel;
  const m = /(\d{4})[-._]?(\d{2})[-._]?(\d{2})[ _.-]+(?:[A-Za-z0-9]{1,6}[ _]){0,3}?([A-Za-zÄÖÜäöüß0-9]{2,14})\s*[-–]\s*([A-Za-zÄÖÜäöüß0-9]{2,14})/.exec(String(name));
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) return `${m[1]}${m[2]}${m[3]} ${m[4]}-${m[5]}`;
  return '';
}
function gDay(name) { const m = /(?:^|[^0-9])(20\d{2})[-._]?(\d{2})[-._]?(\d{2})(?![0-9])/.exec(String(name)); return m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 ? m[1] + m[2] + m[3] : ''; }
function gMatch(key, games) {
  if (!key) return '';
  const low = key.toLowerCase(); const ex = games.find((g) => g.toLowerCase() === low); if (ex) return ex;
  const day = games.filter((g) => g.slice(0, 8) === key.slice(0, 8));
  return day.length === 1 ? day[0] : key; // gleicher Tag, nur ein Spiel: das ist es
}
const seasonFromPath = (path) => { const m = /(?:saison\s*)?(20\d{2})\s*[-_/]\s*(\d{2}|20\d{2})/i.exec(path || ''); return m ? `${m[1]}-${String(m[2]).slice(-2)}` : ''; };
const gSeason = (key) => { const y = +String(key).slice(0, 4), mo = +String(key).slice(4, 6); return y > 1990 && mo >= 1 && mo <= 12 ? seasonOf(y, mo) : ''; };

// Spiel auswählen (mit Suche), „Neues Spiel“ oder „Keinem Spiel“
function pickGame(title, cb, opt = {}) {
  const D = $('#gpDlg'); $('#gpTitle').textContent = title; $('#gpQ').value = '';
  const all = gameList().map((g) => g.spiel).sort((a, b) => b.localeCompare(a, 'de', { numeric: true }));
  const list = () => {
    const q = $('#gpQ').value.trim().toLowerCase();
    $('#gpList').innerHTML = all.filter((k) => !q || k.toLowerCase().includes(q)).slice(0, 300).map((k) => `<button data-k="${esc(k)}">${esc(k)}</button>`).join('') || '<p class="hint">Kein Spiel gefunden. Leg ein neues an.</p>';
    $('#gpList').querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { D.hidden = true; cb(b.dataset.k); }));
  };
  $('#gpQ').oninput = list; list();
  $('#gpNone').hidden = !opt.none;
  $('#gpNone').onclick = () => { D.hidden = true; cb(''); };
  $('#gpNew').onclick = () => { const n = String(prompt('Name des Spiels, am besten mit Datum vorne (z.B. 20240310 MSV-RWE)', opt.suggest || '') || '').replace(/\s+/g, ' ').trim().slice(0, 80); if (!n) return; D.hidden = true; cb(n); };
  $('#gpCan').onclick = () => (D.hidden = true);
  D.hidden = false; setTimeout(() => $('#gpQ').focus(), 50);
}

// ---------------------------------------------------------------- Dateien anzeigen
function fileRow(f, o = {}) {
  const g = gKey('d:' + f.id, f.game), sel = ST.sel && ST.sel.has('d:' + f.id);
  return `<div class="frow${sel ? ' sel' : ''}" data-fid="${esc(f.id)}"><button class="fo">${o.sel ? '<span class="ck"></span>' : ''}<span class="tag ext">${esc((fExt(f.name) || '?').toUpperCase())}</span>
    <span class="inf"><b>${esc(f.name)}</b><span class="meta">${mb(f.size)} · ${esc(fmtDate(f.at))}${f.by ? ' · ' + esc(f.by) : ''}${o.game && g ? ' · ' + esc(g) : ''}${o.folder && f.where === 'pk' && fFolder(f) ? ' · ▸ ' + esc(fFolder(f)) : ''}</span>${f.note ? `<span class="fnote">${esc(f.note)}</span>` : ''}</span></button><button class="more" data-fm2="${esc(f.id)}">…</button></div>`;
}
function wireFiles(el, o = {}) {
  el.querySelectorAll('.frow .fo').forEach((b) => (b.onclick = () => { const id = b.parentElement.dataset.fid; if (o.sel && o.sel()) return o.toggle('d:' + id); const f = fById(id); if (f) previewFile(f); }));
  el.querySelectorAll('[data-fm2]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); fileMenu(b, fById(b.dataset.fm2)); }));
}
function fileMenu(anchor, f) {
  if (!f) return;
  const g = gKey('d:' + f.id, f.game);
  menuBelow(anchor, [
    ...(fKind(f.name) ? [{ label: 'Ansehen', fn: () => previewFile(f) }] : []),
    { label: 'Herunterladen', fn: () => fDownload(f) },
    { label: f.note ? 'Notiz ändern …' : 'Notiz …', fn: () => { const n = prompt('Notiz zu dieser Datei', f.note || ''); if (n === null) return; saveFiles((L) => { const x = L.items.find((y) => y.id === f.id); if (x) x.note = n.trim().slice(0, 500); }); } },
    { label: 'Umbenennen', fn: () => { const n = String(prompt('Neuer Name', f.name) || '').replace(/[\/\\]/g, '-').trim().slice(0, 160); if (!n || n === f.name) return; saveFiles((L) => { const x = L.items.find((y) => y.id === f.id); if (x) x.name = n; }); } },
    ...(f.where === 'pk' ? [{ label: 'Verschieben nach …', fn: () => pickFolder(`„${f.name}“ verschieben nach`, (d) => saveOrd((o) => { o.fd = o.fd || {}; o.fd[f.id] = d; if (d) o.order[d] = new Date().toISOString(); })) }] : []),
    { label: g ? 'Anderem Spiel zuordnen …' : 'Spiel zuordnen …', fn: () => pickGame(`„${f.name}“ gehört zu`, (k) => gAssign(['d:' + f.id], k), { none: true, suggest: gDetect(f.name) }) },
    ...(g && !(ST.view === 'game' && ST.game === g) ? [{ label: 'Zum Spiel', fn: () => { ST.game = g; setView('game'); } }] : []),
    { sep: true },
    { label: 'In den Papierkorb', fn: () => { if (askTrash(`„${f.name}“`)) fTrash([f.id]); } },
  ]);
}
function fDownload(f) {
  const a = document.createElement('a'); a.href = catUrl(f, true); a.rel = 'noopener'; document.body.appendChild(a); a.click(); setTimeout(() => a.remove(), 2000);
  toast(`Lädt „${f.name}“ (${mb(f.size)})`);
}
// Papierkorb für Dateien: steht in _liste.json (nicht in _ordnung.json, dort räumt BÖVI am Mac auf und kennt diese Dateien nicht).
// Endgültig gelöscht wird vom Vermittler, aber nur, wenn eine Datei dort lange genug liegt.
function fTrash(ids, via) {
  if (!ids.length) return;
  const at = new Date().toISOString(), by = meBy().name;
  saveFiles((L) => { for (const x of L.items) if (ids.includes(x.id) && !x.trash) x.trash = { at, by, ...(via ? { via } : {}) }; });
  if (!via) toast(`${ids.length === 1 ? 'Datei liegt' : ids.length + ' Dateien liegen'} im Papierkorb (Zahnrad). Nach ${TRASH_DAYS} Tagen endgültig weg.`, 3600);
}
// Ordner in den Papierkorb: Dateien darin gehen mit
function fTrashFolders(refs) {
  if (!refs.length) return;
  const under = (f) => refs.some((r) => f === r || f.startsWith(r + '/'));
  const ids = FL().items.filter((f) => !f.trash && f.where === 'pk' && under(fFolder(f))).map((f) => f.id);
  for (const r of refs) { const one = ids.filter((id) => { const f = fById(id); return f && (fFolder(f) === r || fFolder(f).startsWith(r + '/')); }); if (one.length) fTrash(one, r); }
}
async function fPurge(force) {
  if (!CFG.f || !navigator.onLine) return;
  if (!force && Date.now() - (fPurge.last || 0) < 600000) return; fPurge.last = Date.now();
  const due = FL().items.filter((f) => f.trash && (f.trash.now || Date.now() - new Date(f.trash.at).getTime() > TRASH_DAYS * 86400000));
  const gone = [];
  for (const f of due) {
    try { const r = await fetch(api('del', { t: CFG.f, p: `_dateien/${f.id}` }), { method: 'DELETE', headers: { 'X-Pw': CFG.pw || '' } }); if (r.ok || r.status === 404) gone.push(f.id); } catch {}
  }
  if (gone.length) await saveFiles((L) => { L.items = L.items.filter((x) => !gone.includes(x.id)); }, true);
}

// ---------------------------------------------------------------- Vorschau
function previewFile(f) { openPreview({ name: f.name, url: catUrl(f), dl: () => fDownload(f), size: f.size, note: f.note }); }
async function openPreview(o) {
  const D = $('#pvDlg'), B = $('#pvBody'), k = fKind(o.name);
  $('#pvTitle').textContent = o.name; $('#pvNote').textContent = o.note || ''; $('#pvNote').hidden = !o.note;
  $('#pvDl').onclick = o.dl; $('#pvOpen').href = o.url; $('#pvOpen').hidden = !(k === 'pdf' || k === 'bild');
  const close = () => { D.hidden = true; B.innerHTML = ''; };
  $('#pvClose').onclick = close; D.onclick = (e) => { if (e.target === D) close(); };
  B.innerHTML = k === 'video' ? `<video controls playsinline preload="metadata" src="${esc(o.url)}"></video>`
    : k === 'audio' ? `<audio controls src="${esc(o.url)}"></audio>`
    : k === 'bild' ? `<img src="${esc(o.url)}" alt="">`
    : k === 'pdf' ? `<iframe src="${esc(o.url)}" title="PDF"></iframe>`
    : k === 'text' ? '<pre class="dim">Lade …</pre>'
    : '<p class="hint">Für diese Dateiart gibt es keine Vorschau. Herunterladen geht aber.</p>';
  D.hidden = false;
  if (k === 'text') {
    try { const r = await fetch(o.url, { headers: { Range: 'bytes=0-400000' } }); const t = await r.text(); B.innerHTML = `<pre>${esc(t)}${(o.size || 0) > 400000 ? '\n\n… (gekürzt, ganze Datei herunterladen)' : ''}</pre>`; }
    catch { B.innerHTML = '<p class="hint">Konnte nicht geladen werden.</p>'; }
  }
}

// ---------------------------------------------------------------- Hochladen: vorbereiten (Spiel erkennen, doppelte überspringen)
const JUNK = /^(\.|~\$|Thumbs\.db$|desktop\.ini$|Icon\r?$)/i;
async function fId(file) {
  const s = `${file.name}|${file.size}|${file.lastModified || 0}`;
  try { const h = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s)); return 'f' + [...new Uint8Array(h)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join(''); }
  catch { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return 'f' + h.toString(16) + s.length.toString(16) + (file.size % 1e9).toString(36); }
}
// Ordner aus dem Finder ziehen: alle Dateien darin (auch in Unterordnern)
async function dropFiles(dt) {
  const out = [], items = [...(dt.items || [])].map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null));
  const walk = async (en, pre) => {
    if (!en) return;
    if (en.isFile) { const f = await new Promise((ok, no) => en.file(ok, no)).catch(() => null); if (f) out.push({ file: f, path: pre + f.name }); return; }
    if (en.isDirectory) { const rd = en.createReader(); let batch; do { batch = await new Promise((ok) => rd.readEntries(ok, () => ok([]))); for (const e of batch) await walk(e, pre + en.name + '/'); } while (batch.length); }
  };
  if (items.some(Boolean)) for (const en of items) await walk(en, '');
  else for (const f of dt.files || []) out.push({ file: f, path: f.name });
  return out;
}
function upCtx() {
  if (ST.view === 'pk') return { where: 'pk', folder: ST.dir || '', label: ST.dir ? `in den Ordner „${ST.dir}“` : 'zu den Videos (oberste Ebene)' };
  if (ST.view === 'game' && ST.game) return { where: 'game', game: ST.game, label: `zum Spiel „${ST.game}“` };
  if (ST.view === 'game') return { where: 'game', label: 'zu den Spielen (wird am Namen erkannt)' };
  return { where: 'arc', label: 'ins Archiv' };
}
async function prepareUpload(list, ctx = upCtx()) {
  if (!CFG.f) return toast('Hochladen geht erst, wenn der Analyst den Hub eingerichtet hat');
  list = list.filter((x) => x.file && x.file.size > 0 && !JUNK.test(x.file.name));
  if (!list.length) return toast('Keine Dateien gefunden');
  toast('Prüfe Dateien …', 4000);
  await loadFiles();
  const games = gameList().map((g) => g.spiel), have = new Map(FL().items.map((f) => [f.id, f]));
  const R = [];
  for (const x of list) {
    const id = await fId(x.file);
    let g = ctx.game || '';
    if (!g) {
      const segs = [x.file.name, ...x.path.split('/').slice(0, -1).reverse()];
      for (const s of segs) { g = gDetect(s); if (g) break; }
      g = gMatch(g, games);
      if (!g) for (const s of segs) { const d = gDay(s); if (!d) continue; const day = games.filter((k) => k.slice(0, 8) === d); if (day.length === 1) { g = day[0]; break; } }
    }
    const dup = have.get(id) || FL().items.find((f) => !f.trash && f.name === x.file.name && f.size === x.file.size);
    R.push({ ...x, id, game: g, saison: seasonFromPath(x.path) || gSeason(g), dup: dup && !dup.unfertig ? dup : null, on: !(dup && !dup.unfertig) && x.file.size <= F_MAXSIZE, big: x.file.size > F_MAXSIZE });
  }
  showUpDlg(R, ctx);
}
async function quota() { try { const r = await fetch(api('quota', { t: CFG.f }), { headers: { 'X-Pw': CFG.pw || '' } }); if (r.ok) return r.json(); } catch {} return null; }
function showUpDlg(R, ctx) {
  const D = $('#upDlg'); D.hidden = false; $('#upNote').value = '';
  $('#upTitle').textContent = `${R.length} Datei${R.length === 1 ? '' : 'en'} hochladen ${ctx.label}`;
  let free = null; quota().then((q) => { free = q && q.free != null && q.free >= 0 ? q.free : null; draw(); });
  const draw = () => {
    const on = R.filter((x) => x.on), sum = on.reduce((s, x) => s + x.file.size, 0);
    $('#upSum').innerHTML = `${on.length} ausgewählt · ${mb(sum)}${free != null ? ` · frei in der Cloud: ${mb(free)}` : ''}${free != null && sum > free - 1073741824 ? ' <b class="warn">Achtung: wird knapp!</b>' : ''}`;
    $('#upList').innerHTML = R.map((x, i) => `<div class="upr${x.on ? '' : ' off'}"><label><input type="checkbox" data-i="${i}" ${x.on ? 'checked' : ''} ${x.big ? 'disabled' : ''}><span><b>${esc(x.file.name)}</b><small>${x.path.includes('/') ? esc(x.path.slice(0, x.path.lastIndexOf('/'))) + ' · ' : ''}${mb(x.file.size)}${x.dup ? ' · <i>schon im Hub</i>' : ''}${x.big ? ' · <i>zu groß (max. 4 GB)</i>' : ''}</small></span></label>
      <button class="ug${x.game ? '' : ' none'}" data-g="${i}">${x.game ? esc(x.game) : 'kein Spiel'}</button></div>`).join('');
    $('#upList').querySelectorAll('[data-i]').forEach((c) => (c.onchange = () => { R[+c.dataset.i].on = c.checked; draw(); }));
    $('#upList').querySelectorAll('[data-g]').forEach((b) => (b.onclick = () => { const x = R[+b.dataset.g]; pickGame(`„${x.file.name}“ gehört zu`, (k) => { x.game = k; x.saison = seasonFromPath(x.path) || gSeason(k); draw(); }, { none: true, suggest: x.game }); }));
    $('#upGo').disabled = !on.length;
  };
  draw();
  $('#upAllG').onclick = () => pickGame('Spiel für alle ohne Spiel', (k) => { for (const x of R) if (!x.game) { x.game = k; x.saison = x.saison || gSeason(k); } draw(); }, {});
  $('#upCan').onclick = () => (D.hidden = true);
  $('#upGo').onclick = () => {
    const note = $('#upNote').value.trim().slice(0, 500);
    D.hidden = true;
    for (const x of R.filter((y) => y.on)) UQ.items.push({ file: x.file, id: x.id, meta: { where: ctx.where, folder: ctx.where === 'pk' ? ctx.folder : '', arc: ctx.arc || '', game: x.game || '', saison: x.saison || '', note, path: x.path }, state: 'wait', sent: 0 });
    upPump();
  };
}

// ---------------------------------------------------------------- Warteschlange (Pause, Weiter, nach Abbruch geht's beim nächsten Mal weiter)
const UQ = { items: [], paused: false, running: false, min: false };
function upPut(url, blob, onProg) {
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest(); x.open('PUT', url); x.setRequestHeader('X-Pw', CFG.pw || ''); x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.upload.onprogress = (e) => onProg && onProg(e.loaded);
    x.onload = () => { if (x.status >= 200 && x.status < 300) return ok(); let m = ''; try { m = JSON.parse(x.responseText).error || ''; } catch {} no(Object.assign(new Error(x.status === 413 ? 'Die Cloud nimmt so große Stücke nicht an' : x.status === 401 ? 'Passwort falsch' : `Fehler ${x.status}${m ? ': ' + m : ''}`), { status: x.status })); };
    x.onerror = () => no(new Error('Keine Verbindung')); x.send(blob);
  });
}
async function upOne(it) {
  const f = it.file, chunk = fChunk(f.size), n = Math.max(1, Math.ceil(f.size / chunk));
  const H = { 'X-Pw': CFG.pw || '' };
  let r = await fetch(api('mkdir', { t: CFG.f, p: `_dateien/${it.id}` }), { method: 'PUT', headers: H });
  if (!r.ok) throw new Error(r.status === 401 ? 'Passwort falsch' : 'Ordner nicht anlegbar (' + r.status + ')');
  const have = {}; try { const L = await (await fetch(api('list', { t: CFG.f, p: `_dateien/${it.id}` }), { headers: H })).json(); for (const x of L.items || []) have[x.name] = x.size; } catch {}
  let done = 0;
  for (let i = 0; i < n; i++) {
    while (UQ.paused) await new Promise((ok) => setTimeout(ok, 400));
    const a = i * chunk, b = Math.min(f.size, a + chunk), name = String(i).padStart(6, '0') + '.bin';
    if (have[name] === b - a) { done += b - a; it.sent = done; upDraw(); continue; } // schon da (Upload wurde unterbrochen)
    for (let tr = 1; ; tr++) {
      try { await upPut(api('up', { t: CFG.f, p: `_dateien/${it.id}/${name}` }), f.slice(a, b), (l) => { it.sent = done + l; upDraw(); }); break; }
      catch (e) { if (tr >= 4 || e.status === 413 || e.status === 401 || e.status === 400) throw e; it.note = `Netz weg, neuer Versuch ${tr} …`; upDraw(); await new Promise((ok) => setTimeout(ok, 3000 * tr)); it.note = ''; }
    }
    done += b - a; it.sent = done; upDraw();
  }
  const m = it.meta, at = new Date().toISOString();
  const rec = { id: it.id, name: f.name, size: f.size, type: f.type || '', chunk, parts: n, at, by: meBy().name, where: m.where, ...(m.folder ? { folder: m.folder } : {}), ...(m.arc ? { arc: m.arc } : {}), ...(m.game ? { game: m.game } : {}), ...(m.saison ? { saison: m.saison } : {}), ...(m.note ? { note: m.note } : {}), ...(m.path && m.path !== f.name ? { herkunft: m.path } : {}) };
  r = await fetch(api('put', { t: CFG.f, p: `_dateien/${it.id}/datei.json` }), { method: 'PUT', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ v: 1, ...rec }) });
  if (!r.ok) throw new Error('Steckbrief nicht gespeichert');
  await saveFiles((L) => { L.items = L.items.filter((x) => x.id !== it.id); L.items.push(rec); }, true);
}
async function upPump() {
  upDraw(); if (UQ.running) return; UQ.running = true;
  try {
    for (;;) {
      const it = UQ.items.find((x) => x.state === 'wait'); if (!it) break;
      it.state = 'up'; upDraw();
      try { await upOne(it); it.state = 'done'; it.sent = it.file.size; }
      catch (e) { it.state = 'err'; it.err = e.message; }
      upDraw();
    }
  } finally { UQ.running = false; UQ.paused = false; upDraw(); renderView(); }
  const n = UQ.items.filter((x) => x.state === 'done').length, bad = UQ.items.filter((x) => x.state === 'err').length;
  toast(bad ? `${n} hochgeladen, ${bad} mit Fehler` : `${n} Datei${n === 1 ? '' : 'en'} hochgeladen`, 4000);
}
function upDraw() {
  const P = $('#upQ'), L = UQ.items; if (!P) return;
  P.hidden = !L.length; if (!L.length) return;
  const tot = L.reduce((s, x) => s + x.file.size, 0), sent = L.reduce((s, x) => s + (x.state === 'done' ? x.file.size : x.sent || 0), 0);
  const nd = L.filter((x) => x.state === 'done').length, busy = UQ.running;
  P.classList.toggle('min', UQ.min);
  const H = $('#uqHead');
  if (!H.firstChild) { // Knöpfe nur einmal anlegen, sonst sind sie beim Klicken schon wieder weg
    H.innerHTML = '<b id="uqTxt"></b><span class="grow"></span><button id="uqPause"></button><button id="uqClear">Schließen</button><button id="uqRetry">Fehler nochmal</button><button id="uqMin"></button>';
    $('#uqPause').onclick = () => { UQ.paused = !UQ.paused; upDraw(); };
    $('#uqClear').onclick = () => { UQ.items = UQ.items.filter((x) => x.state === 'wait' || x.state === 'up'); upDraw(); };
    $('#uqRetry').onclick = () => { for (const x of UQ.items) if (x.state === 'err') { x.state = 'wait'; x.err = ''; } upPump(); };
    $('#uqMin').onclick = () => { UQ.min = !UQ.min; upDraw(); };
  }
  $('#uqTxt').textContent = `${busy ? (UQ.paused ? 'Pausiert' : 'Lädt hoch') : 'Fertig'} · ${nd}/${L.length} · ${tot ? Math.floor((sent / tot) * 100) : 0} %`;
  $('#uqPause').hidden = !busy; $('#uqPause').textContent = UQ.paused ? 'Weiter' : 'Pause';
  $('#uqClear').hidden = busy; $('#uqRetry').hidden = busy || !L.some((x) => x.state === 'err'); $('#uqMin').textContent = UQ.min ? '▴' : '▾';
  $('#uqBar').style.width = (tot ? (sent / tot) * 100 : 0) + '%';
  if (!UQ.min) $('#uqList').innerHTML = L.map((x) => `<div class="uqi ${x.state}"><span>${esc(x.file.name)}</span><small>${x.state === 'done' ? '✓' : x.state === 'err' ? esc(x.err || 'Fehler') : x.state === 'up' ? (x.note ? esc(x.note) : Math.floor(((x.sent || 0) / x.file.size) * 100) + ' %') : 'wartet'} · ${mb(x.file.size)}</small><i style="width:${x.state === 'done' ? 100 : ((x.sent || 0) / x.file.size) * 100}%"></i></div>`).join('');
}
addEventListener('beforeunload', (e) => { if (UQ.running) { e.preventDefault(); e.returnValue = 'Es wird noch hochgeladen'; } });

// Ziehen und Ablegen (Mac): Dateien oder ganze Ordner aus dem Finder ins Fenster ziehen
function wireDrop() {
  let depth = 0; const Z = $('#dropZ');
  const can = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files') && !$('#sList').hidden && CFG.f;
  addEventListener('dragenter', (e) => { if (!can(e)) return; depth++; $('#dropTxt').textContent = ST.view === 'xml' ? 'XML hier ablegen' : `Hier ablegen: ${upCtx().label}`; Z.hidden = false; });
  addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; Z.hidden = true; } });
  addEventListener('dragover', (e) => { if (can(e)) e.preventDefault(); });
  addEventListener('drop', async (e) => {
    if (!can(e)) return; e.preventDefault(); depth = 0; Z.hidden = true;
    const L = await dropFiles(e.dataTransfer);
    if (ST.view === 'xml') return xmlUpload(L.map((x) => x.file));
    prepareUpload(L);
  });
  $('#fileIn').onchange = (e) => { const L = [...e.target.files].map((f) => ({ file: f, path: f.name })); e.target.value = ''; if (L.length) prepareUpload(L, fileIn.ctx || upCtx()); fileIn.ctx = null; };
  $('#dirIn').onchange = (e) => { const L = [...e.target.files].map((f) => ({ file: f, path: f.webkitRelativePath || f.name })); e.target.value = ''; if (L.length) prepareUpload(L); };
}
const fileIn = (ctx) => { fileIn.ctx = ctx || null; $('#fileIn').click(); };
const isTouch = () => navigator.maxTouchPoints > 1 && 'ontouchstart' in window; // iPad/iPhone: ganze Ordner gehen dort nicht
const upButtons = () => `<button class="upx" data-up="files" title="Dateien hochladen (am Mac auch einfach ins Fenster ziehen)">⬆ Hochladen</button>${isTouch() ? '' : '<button class="upx ghostup" data-up="dir" title="Ganzen Ordner hochladen">⬆ Ordner hochladen</button>'}`;
const wireUpButtons = (el) => el.querySelectorAll('[data-up]').forEach((b) => (b.onclick = () => (b.dataset.up === 'dir' ? $('#dirIn').click() : fileIn())));

// ---------------------------------------------------------------- Spiele-Übersicht: Saisons auf- und zuklappen, Auswählen, Zusammenfassen
const nowSeason = () => { const d = new Date(); return seasonOf(d.getFullYear(), d.getMonth() + 1); };
function gamesOverview(L, el) {
  if (!ST.sopen) ST.sopen = LS.get('hub-sopen', {});
  const F = ST.af, q = ST.q.trim().toLowerCase(), all = !!q || !!F.s;
  const un = visFiles().filter((f) => f.where === 'game' && !gKey('d:' + f.id, f.game) && (!q || f.name.toLowerCase().includes(q)));
  const S = ST.sel, sel = ST.gsel;
  const tog = (k) => { if (S.has(k)) S.delete(k); else S.add(k); renderView(); };
  let html = `<div class="gbar"><span class="dim">${L.length} Spiel${L.length === 1 ? '' : 'e'}</span><span class="grow"></span>${upButtons()}<button id="gSel" class="${sel ? 'on' : ''}">${sel ? 'Fertig' : 'Auswählen'}</button></div>`;
  if (un.length) html += `<div class="shead open nz"><b>Nicht zugeordnet</b><span class="dim">${un.length} Datei${un.length === 1 ? '' : 'en'} · per „…“ oder Auswählen einem Spiel zuordnen</span></div>${un.map((f) => fileRow(f, { sel })).join('')}`;
  const groups = []; for (const g of L) { const s = g.saison || '–'; let G = groups.find((x) => x.s === s); if (!G) groups.push((G = { s, L: [] })); G.L.push(g); }
  for (const G of groups) {
    const open = all || (ST.sopen[G.s] !== undefined ? ST.sopen[G.s] : G.s === nowSeason() || groups.length === 1);
    html += `<button class="shead${open ? ' open' : ''}" data-s="${esc(G.s)}"><b>Saison ${esc(G.s)}</b><span class="dim">${G.L.length} Spiel${G.L.length === 1 ? '' : 'e'}</span><span class="grow"></span><span class="chev">${open ? '▾' : '▸'}</span></button>`;
    if (open) html += G.L.map((g) => `<button class="game${S.has('g:' + g.spiel) ? ' sel' : ''}" data-g="${esc(g.spiel)}">${sel ? '<span class="ck"></span>' : ''}<b>${esc(g.spiel)}</b><span class="meta">${g.ergebnis ? esc(g.ergebnis) + ' · ' : ''}${g.xml.length} XML · ${g.pk.length} Video${g.pk.length === 1 ? '' : 's'} · ${g.arc.length} im Archiv${g.files.length ? ` · ${g.files.length} Datei${g.files.length === 1 ? '' : 'en'}` : ''}${g.merged.length ? ' · zusammengefasst' : ''}</span></button>`).join('');
  }
  el.innerHTML = html;
  wireUpButtons(el);
  $('#gSel').onclick = () => { ST.gsel = !ST.gsel; ST.sel = new Set(); renderView(); };
  el.querySelectorAll('.shead[data-s]').forEach((b) => (b.onclick = () => { const s = b.dataset.s; const cur = b.classList.contains('open'); ST.sopen[s] = !cur; LS.set('hub-sopen', ST.sopen); renderView(); }));
  el.querySelectorAll('.game').forEach((b) => (b.onclick = () => { if (sel) return tog('g:' + b.dataset.g); ST.game = b.dataset.g; renderView(); $('#pkgList').scrollTop = 0; }));
  wireFiles(el, { sel: () => sel, toggle: tog });
  gSelBar();
}
function gSelBar() {
  let b = $('#gSelBar'); if (!b) { b = document.createElement('div'); b.id = 'gSelBar'; b.className = 'selbar'; document.body.appendChild(b); }
  const on = ST.gsel && !$('#sList').hidden && ST.view === 'game' && !ST.game; b.hidden = !on; if (!on) return;
  const S = [...ST.sel], gs = S.filter((k) => k.startsWith('g:')).map((k) => k.slice(2)), ds = S.filter((k) => k.startsWith('d:')).map((k) => k.slice(2));
  b.innerHTML = `<b>${S.length} ausgewählt</b><span class="grow"></span><button id="gbMerge" ${S.length ? '' : 'disabled'}>${gs.length > 1 || (gs.length && ds.length) ? 'Zusammenfassen …' : 'Spiel zuordnen …'}</button><button id="gbTrash" class="danger" ${ds.length && !gs.length ? '' : 'disabled'}>Dateien in den Papierkorb</button><button id="gbDone">Fertig</button>`;
  $('#gbDone').onclick = () => { ST.gsel = false; ST.sel = new Set(); renderView(); };
  $('#gbTrash').onclick = () => { if (askTrash(`${ds.length} Datei(en)`)) { fTrash(ds); ST.sel = new Set(); } };
  $('#gbMerge').onclick = () => pickGame(gs.length ? 'Zusammenfassen: In welches Spiel?' : 'Zu welchem Spiel gehören die Dateien?', async (k) => {
    if (gs.length) await saveOrd((o) => { o.merge = o.merge || {}; for (const g of gs) if (g !== k) o.merge[g] = k; delete o.merge[k]; o.assign = o.assign || {}; for (const d of ds) o.assign['d:' + d] = k; });
    else await gAssign(ds.map((d) => 'd:' + d), k);
    toast(gs.length ? `Zusammengefasst in „${k}“` : `${ds.length} Datei(en) zugeordnet`); ST.sel = new Set(); ST.gsel = false; renderView();
  }, { suggest: gs[0] || '' });
}
