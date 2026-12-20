'use strict';
/* BÖVI Hub: Spiele (Vereinslogos, Gegner, Spiel) und Archiv (Tabelle mit Sortieren, Filtern, Mehrfachauswahl).
   Zum Spiel gehören automatisch nur: Spiel-XML und die Arten Vorbereitung, Standards, Analyse.
   Einzelspieler und Sonstiges stehen nur im Archiv (von Hand „Spiel zuordnen“ geht trotzdem).
   Wird vor hub.js geladen: hier stehen nur Funktionen. */

const GAME_ARTS = ['Vorbereitung', 'Standards', 'Analyse'];
const ARTS = ['Vorbereitung', 'Standards', 'Analyse', 'Einzelspieler', 'Sonstiges'];
const ART_COL = { Vorbereitung: '#2f7de1', Standards: '#e8641e', Analyse: '#22b35e', Einzelspieler: '#a35cf0', Sonstiges: '#8a8f98', Spiel: '#5a6472' };
// Nachbereitung heißt jetzt Analyse; ohne Art (oder Sonstiges) wird am Namen geschaut
function artNorm(a, name) {
  let x = String(a || '').trim();
  if (/^nachbereit/i.test(x)) x = 'Analyse'; else if (/^training/i.test(x)) x = 'Sonstiges';
  if (!x || x === 'Sonstiges') { const n = String(name || '').toLowerCase(); if (/vorbereit/.test(n)) return 'Vorbereitung'; if (/nachbereit|analyse/.test(n)) return 'Analyse'; if (/standard/.test(n)) return 'Standards'; if (/einzelspieler/.test(n)) return 'Einzelspieler'; }
  return ARTS.includes(x) ? x : x ? 'Sonstiges' : '';
}
// Spiel-Kennung: Datum + Gegner. 20261212 RWE-MSV und 20261212 MSV-RWE sind dasselbe Spiel.
const gid = (key) => { const g = gameParse(key); return g && g.opp ? g.id : String(key || ''); };
const gNice = (key) => { const g = gameParse(key); return g && g.home ? g.key : String(key || ''); };
function keyOfName(name) { const g = gameParse(name); return g && g.home ? { spiel: g.key } : null; }
// zu welchem Spiel gehört ein Archiv-Eintrag / ein Video (vor „von Hand“)
// Spiel aus dem Namen neu bestimmen (die Erkennung wird besser, alte Einträge sollen mitwandern); gespeichertes Spiel nur als Rückfall
const reKey = (name, saved) => { const g = gameParse(name); return g && g.home && g.away && (!saved || !normDate(saved) || normDate(saved) === g.ymd) ? g.key : saved || ''; };
const arcAuto = (x) => (x.typ === 'spiel-xml' || x.typ === 'spiel-video' || GAME_ARTS.includes(artNorm(x.art, x.name)) ? reKey(x.name, x.spiel) : '');
const pkAuto = (p) => { if (p.art && !GAME_ARTS.includes(artNorm(p.art, p.name))) return ''; return reKey(p.name, p.spiel) || (keyOfName(p.name) || {}).spiel || ''; };
const arcGame = (x) => gKey('a:' + x.id, arcAuto(x));
const pkGame = (p) => gKey('p:' + p.id, pkAuto(p));

function gameList() {
  const G = new Map();
  const get = (key, saison, prio) => {
    if (!key) return null; const id = gid(key), nice = gNice(key);
    let g = G.get(id);
    if (!g) { const p = gameParse(key) || {}; G.set(id, (g = { id, spiel: nice, prio, ymd: p.ymd || '', home: p.home || '', away: p.away || '', opp: p.opp || '', saison: saison || ymdSeason(p.ymd), xml: [], arc: [], pk: [], files: [], vids: [], merged: [], ergebnis: '', gegner: '', datum: '' })); }
    else if (prio < g.prio) { const p = gameParse(key) || {}; g.spiel = nice; g.prio = prio; if (p.home) { g.home = p.home; g.away = p.away; } } // Name aus der XML gewinnt
    if (saison && !g.saison) g.saison = saison;
    return g;
  };
  for (const x of ((ST.arc && ST.arc.items) || []).filter((y) => !arcHidden(y))) {
    const g = get(arcGame(x), x.saison, x.typ === 'spiel-xml' ? 0 : 1); if (!g) continue;
    (x.typ === 'spiel-xml' ? g.xml : x.typ === 'spiel-video' ? g.vids : g.arc).push(x);
    if (x.ergebnis && !g.ergebnis) g.ergebnis = x.ergebnis;
  }
  for (const p of visPk()) { const g = get(pkGame(p), p.saison, 2); if (g) g.pk.push(p); }
  for (const f of visFiles()) { const g = get(gKey('d:' + f.id, f.game), f.saison, 3); if (g) g.files.push(f); }
  for (const g of G.values()) g.datum = ymdDe(g.ymd);
  for (const [from] of Object.entries(ST.ord.merge || {})) { const g = G.get(gid(gResolve(from))); if (g && gid(from) !== g.id) g.merged.push(from); }
  return [...G.values()];
}
const findGame = (k, L = gameList()) => L.find((g) => g.id === k || g.spiel === k) || L.find((g) => g.id === gid(k));

// ---------------------------------------------------------------- Spiele: Logos der Gegner -> Gegner -> Spiel
const logoImg = (k, cls = 'lg') => { const c = clubOf(k); if (c && c.url) return `<img class="${cls}" src="${esc(c.url)}" alt="" loading="lazy">`; return c && c.logo ? `<img class="${cls}" src="logos/${c.logo}.png" alt="" loading="lazy">` : `<span class="${cls} lgx">${esc(String(k || '?').slice(0, 4))}</span>`; };
function gamesFiltered() {
  const F = ST.af, q = ST.q.trim().toLowerCase();
  return gameList().filter((g) => (!F.s || g.saison === F.s) && (!q || [g.spiel, clubName(g.opp), g.ergebnis, ...g.merged].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => String(b.ymd || b.spiel).localeCompare(String(a.ymd || a.spiel)));
}
function renderGames() {
  const el = $('#pkgList'); el.classList.remove('tbl');
  if (ST.game) return renderGame(ST.game);
  const L = gamesFiltered();
  if (!L.length && !ST.arc) { el.innerHTML = '<div class="empty">Lade …</div>'; return; }
  if (ST.opp != null) return renderOpp(ST.opp, L);
  if (ST.gmode === 'list') { gamesOverview(L, el); wireGmode(); return; }
  const by = new Map(); for (const g of L) { const k = g.opp || ''; if (!by.has(k)) by.set(k, []); by.get(k).push(g); }
  const opps = [...by.keys()].sort((a, b) => (a ? 0 : 1) - (b ? 0 : 1) || clubName(a).localeCompare(clubName(b), 'de'));
  el.innerHTML = gBar() + (opps.length ? `<div class="logos">${opps.map((k) => { const n = by.get(k).length; return `<div class="clubw"><button class="club" data-o="${esc(k)}">${k ? logoImg(k) : '<span class="lg lgx">?</span>'}<b>${esc(k ? clubName(k) : 'Unbekannt')}</b><span class="meta">${n} Spiel${n === 1 ? '' : 'e'}</span></button>${k && !clubOf(k) && CFG.f ? `<button class="newclub" data-nc="${esc(k)}">＋ Verein anlegen</button>` : ''}</div>`; }).join('')}</div>` : '<div class="empty">Noch keine Spiele. Sie entstehen aus XML, Videos und Archiv (Vorbereitung, Standards, Analyse).</div>');
  wireGmode();
  el.querySelectorAll('.club').forEach((b) => (b.onclick = () => { ST.opp = b.dataset.o; renderView(); el.scrollTop = 0; }));
  el.querySelectorAll('[data-nc]').forEach((b) => (b.onclick = () => editClub('', b.dataset.nc)));
}
const gBar = () => `<div class="gbar"><div class="seg2"><button data-gm="logos" class="${ST.gmode === 'logos' ? 'on' : ''}">Mannschaften</button><button data-gm="list" class="${ST.gmode === 'list' ? 'on' : ''}">Liste</button></div><span class="grow"></span>${CFG.f ? upButtons() : ''}${ST.gmode === 'list' ? `<button id="gSel" class="${ST.gsel ? 'on' : ''}">${ST.gsel ? 'Fertig' : 'Auswählen'}</button>` : ''}</div>`;
function wireGmode() {
  const el = $('#pkgList');
  el.querySelectorAll('[data-gm]').forEach((b) => (b.onclick = () => { ST.gmode = b.dataset.gm; LS.set('hub-gmode', ST.gmode); ST.gsel = false; ST.sel = new Set(); renderView(); }));
  wireUpButtons(el);
}
const gameCard = (g) => {
  const ha = g.home === HOME_CLUB ? 'Heim' : g.away === HOME_CLUB ? 'Auswärts' : '';
  return `<button class="game gcard" data-g="${esc(g.id)}"><span class="gl">${logoImg(g.home, 'lgs')}<span class="vs">–</span>${logoImg(g.away, 'lgs')}</span><span class="gi"><b>${esc(g.datum || ymdDe(g.ymd))} · ${esc(clubName(g.home) || g.spiel)} – ${esc(clubName(g.away))}</b>
    <span class="meta">${ha ? ha + ' · ' : ''}${g.ergebnis ? esc(g.ergebnis) + ' · ' : ''}${g.xml.length} XML · ${g.pk.length} Video${g.pk.length === 1 ? '' : 's'} · ${g.arc.length} im Archiv${g.files.length ? ` · ${g.files.length} Datei${g.files.length === 1 ? '' : 'en'}` : ''}${g.saison ? ' · Saison ' + esc(g.saison) : ''}</span></span></button>`;
};
function renderOpp(k, L) {
  const el = $('#pkgList'), G = L.filter((g) => (g.opp || '') === k);
  el.innerHTML = `<div class="ohero"><button class="back2" id="oBack">‹ Alle Mannschaften</button><div class="oh">${k ? logoImg(k, 'lgb') : '<span class="lgb lgx">?</span>'}<div><h2>${esc(k ? clubName(k) : 'Unbekannt')}</h2><div class="meta">${G.length} Spiel${G.length === 1 ? '' : 'e'}${ST.af.s ? ' in der Saison ' + esc(ST.af.s) : ''}</div></div></div></div>`
    + (G.length ? G.map(gameCard).join('') : '<div class="empty">Keine Spiele</div>');
  $('#oBack').onclick = () => { ST.opp = null; renderView(); };
  el.querySelectorAll('.gcard').forEach((b) => (b.onclick = () => { ST.game = b.dataset.g; renderView(); el.scrollTop = 0; }));
}
function renderGame(key) {
  const el = $('#pkgList'), g = findGame(key);
  if (!g) { ST.game = null; return renderGames(); }
  ST.game = g.id;
  const sec = (t, inner) => `<div class="gsec"><div class="ghead">${t}</div>${inner}</div>`;
  const pk = g.pk.length ? g.pk.sort((a, b) => String(artNorm(a.art, a.name)).localeCompare(String(artNorm(b.art, b.name))) || String(b.updated).localeCompare(String(a.updated))).map((p) => `<button class="pk" data-p="${esc(p.id)}"><span class="th" style="${p.thumb ? `background-image:url('${esc(p.thumb)}')` : ''}"></span><span class="inf"><b>${esc(pkName(p))}</b><span class="meta">${artNorm(p.art, p.name) ? artPill(artNorm(p.art, p.name)) + ' ' : ''}${p.clips || 0} Clips · ${fmt(p.dur)}</span></span><span class="gdl" data-gdl="${esc(p.id)}" title="Herunterladen">⬇</span><span class="gdl" data-gmv="${esc(p.id)}" title="Anderem Spiel zuordnen">⇄</span></button>`).join('') : '<div class="dim gnone">Keine Videos</div>';
  const fl = g.files.sort((a, b) => String(b.at).localeCompare(String(a.at))).map((f) => fileRow(f)).join('') || '<div class="dim gnone">Keine eigenen Dateien. Mit „＋ Dateien“ oder per Ziehen (Mac) hinzufügen.</div>';
  const ha = g.home === HOME_CLUB ? 'Heim' : g.away === HOME_CLUB ? 'Auswärts' : '';
  el.innerHTML = `<div class="ghero"><button class="back2" id="gBack">‹ ${ST.opp != null ? esc(clubName(ST.opp) || 'Zurück') : 'Alle Spiele'}</button>
    <div class="oh"><span class="gl">${logoImg(g.home, 'lgm')}<span class="vs">–</span>${logoImg(g.away, 'lgm')}</span><div><h2>${esc(clubName(g.home) || g.spiel)}${g.away ? ' – ' + esc(clubName(g.away)) : ''}</h2>
    <div class="meta">${[g.datum, ha, g.ergebnis, g.saison ? 'Saison ' + g.saison : ''].filter(Boolean).map(esc).join(' · ')}</div></div></div>
    ${g.merged.length ? `<div class="merged">Zusammengefasst aus: ${g.merged.map((m) => `<span>${esc(m)} <button data-unm="${esc(m)}" title="Wieder trennen">trennen</button></span>`).join('')}</div>` : ''}
    <div class="gact"><button id="gDl">⬇ Alles herunterladen</button><button id="gLink">Link kopieren</button><button id="gMrg">Mit anderem Spiel zusammenfassen …</button>${CFG.f ? '<button id="gUp">＋ Dateien</button>' : ''}</div></div>`
    + scenesPanel(g) + sec('Videos', `<div class="ggrid">${pk}</div>`) + sec('Dateien', `<div class="ggrid">${fl}</div>`)
    + sec('XML', g.xml.length ? arcTable(g.xml.map(rowOfArc), { mini: true }) : '<div class="dim gnone">Keine XML</div>')
    + (g.vids.length ? sec('Spielvideo', arcTable(g.vids.map(rowOfArc), { mini: true })) : '')
    + sec('Archiv', g.arc.length ? arcTable(g.arc.map(rowOfArc), { mini: true }) : '<div class="dim gnone">Nichts im Archiv</div>');
  $('#gBack').onclick = () => { ST.game = null; renderView(); };
  $('#gDl').onclick = () => dlGame(g); $('#gLink').onclick = () => shareLink('g', g.spiel);
  $('#gMrg').onclick = () => pickGame(`Welches Spiel gehört mit zu „${g.spiel}“? (wird hier hineingenommen)`, (k) => { if (k && gid(k) !== g.id) gMerge([k], g.spiel); });
  const gu = $('#gUp'); if (gu) gu.onclick = () => fileIn({ where: 'game', game: g.spiel, label: `zum Spiel „${g.spiel}“` });
  el.querySelectorAll('[data-unm]').forEach((b) => (b.onclick = () => saveOrd((o) => { delete o.merge[b.dataset.unm]; })));
  el.querySelectorAll('[data-gdl]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); dlPkg(b.dataset.gdl); }));
  el.querySelectorAll('[data-gmv]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const id = b.dataset.gmv; pickGame(`„${pkName(pkgById(id))}“ gehört zu`, (k) => gAssign(['p:' + id], k), { none: true }); }));
  el.querySelectorAll('.pk').forEach((b) => (b.onclick = () => openPkg(b.dataset.p)));
  wireFiles(el); wireArcTable(el, () => renderGame(key)); wireScenes(g);
}

// ---------------------------------------------------------------- Archiv: Tabelle
// Zeilen: Einträge aus BÖVI (Organiser, XML) und im Hub hochgeladene Dateien, die nicht in Videos liegen
const typOfName = (n) => { const k = fKind(n), e = fExt(n); return k === 'video' ? 'Video' : k === 'pdf' ? 'PDF' : k === 'bild' ? 'Bild' : e === 'xml' ? 'XML' : e === 'zip' ? 'ZIP' : 'Datei'; };
const TYPS = ['Organiser', 'XML', 'PDF', 'Video', 'Bild', 'ZIP', 'Datei'];
function rowOfArc(x) {
  const g = arcGame(x), p = gameParse(g || x.spiel || x.name) || {}, art = x.typ === 'spiel-xml' || x.typ === 'spiel-video' ? 'Spiel' : artNorm(x.art, x.name) || 'Sonstiges';
  return { k: 'a', id: x.id, name: x.name, typ: x.typ === 'spiel-xml' ? 'XML' : x.typ === 'spiel-video' ? 'Video' : 'Organiser', art, spieler: x.spieler || '', game: g, opp: p.opp || x.gegner || '', ymd: normDate(x.datum) || p.ymd || normDate(x.name), saison: x.saison || ymdSeason(p.ymd), size: x.bytes || 0, at: x.hochgeladen || '', by: x.von || '', share: x.teilenMit || '', x };
}
function rowOfFile(f) {
  const g = gKey('d:' + f.id, f.game), p = gameParse(g || f.name) || {};
  return { k: 'd', id: f.id, name: f.name, typ: typOfName(f.name), art: '', spieler: '', game: g, opp: p.opp || '', ymd: normDate(f.name) || p.ymd || normDate(f.at), saison: f.saison || ymdSeason(p.ymd), size: f.size, at: f.at, by: f.by || '', f };
}
function arcRows() {
  const A = ((ST.arc && ST.arc.items) || []).filter((x) => !arcHidden(x)).map(rowOfArc);
  const D = visFiles().filter((f) => (f.where === 'arc' && !f.arc) || (f.where === 'game' && !gKey('d:' + f.id, f.game))).map(rowOfFile);
  return [...A, ...D];
}
function arcRowsFiltered() {
  const F = ST.af, q = ST.q.trim().toLowerCase();
  return arcRows().filter((r) => (!F.s || r.saison === F.s) && (!F.g || r.opp === F.g) && (!F.a || r.art === F.a) && (!F.y || r.typ === F.y) && (!F.p || r.spieler === F.p) && (!F.t || r.share === F.t)
    && (!q || [r.name, r.art, r.spieler, r.game, clubName(r.opp), r.typ, r.x && r.x.worum, r.f && r.f.note].join(' ').toLowerCase().includes(q)));
}
// für den Reiter XML
function arcFiltered() { const F = ST.af, q = ST.q.trim().toLowerCase(); return arcItems().filter((x) => (!F.s || x.saison === F.s) && (!q || [x.name, x.gegner, x.spiel, x.ergebnis].join(' ').toLowerCase().includes(q))); }
const artPill = (a) => (a ? `<span class="apill" style="--ac:${ART_COL[a] || '#8a8f98'}">${esc(a)}</span>` : '');
const COLS = [['name', 'Name'], ['art', 'Art'], ['typ', 'Typ'], ['opp', 'Gegner'], ['ymd', 'Datum'], ['size', 'Größe'], ['at', 'Hochgeladen']];
function renderArcBar() {
  const bar = $('#arcBar');
  if (ST.view === 'game') { if (ST.game) { bar.innerHTML = ''; return; } const ss = [...new Set(gameList().map((g) => g.saison).filter(Boolean))].sort().reverse(); bar.innerHTML = `<select data-af="s"><option value="">Alle Saisons</option>${ss.map((v) => `<option ${ST.af.s === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`; wireAf(bar); return; }
  if (ST.view === 'xml') { const L = arcItems(); const ss = [...new Set(L.map((x) => x.saison).filter(Boolean))].sort().reverse(); bar.innerHTML = `<select data-af="s"><option value="">Alle Saisons</option>${ss.map((v) => `<option ${ST.af.s === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select><button class="upx" id="xUp">＋ XML hochladen</button>`; wireAf(bar); $('#xUp').onclick = () => $('#xmlIn').click(); return; }
  const R = arcRows(), F = ST.af;
  const sel = (k, label, vals, show = (v) => v) => `<select data-af="${k}"><option value="">${label}</option>${vals.map((v) => `<option value="${esc(v)}" ${F[k] === v ? 'selected' : ''}>${esc(show(v))}</option>`).join('')}</select>`;
  const uniq = (f) => [...new Set(R.map(f).filter(Boolean))];
  const chips = (k, all, vals, col) => `<div class="achips">${[['', all], ...vals.map((v) => [v, v])].map(([v, l]) => `<button data-ch="${k}" data-v="${esc(v)}" class="${F[k] === v ? 'on' : ''}" ${col && v ? `style="--ac:${col[v] || '#8a8f98'}"` : ''}>${esc(l)}</button>`).join('')}</div>`;
  bar.innerHTML = `<div class="arow">${sel('s', 'Alle Saisons', uniq((r) => r.saison).sort().reverse())}${sel('g', 'Alle Gegner', uniq((r) => r.opp).sort((a, b) => clubName(a).localeCompare(clubName(b), 'de')), clubName)}${uniq((r) => r.spieler).length ? sel('p', 'Alle Spieler', uniq((r) => r.spieler).sort()) : ''}${sel('t', 'Teilen mit: alle', uniq((r) => r.share), (v) => ARC_SHARE[v] || v)}
    <select data-af="grp"><option value="">Nicht gruppieren</option>${[['saison', 'Nach Saison'], ['opp', 'Nach Gegner'], ['art', 'Nach Art'], ['typ', 'Nach Typ'], ['spieler', 'Nach Spieler']].map(([v, l]) => `<option value="${v}" ${F.grp === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <span class="grow"></span>${CFG.f ? upButtons() : ''}</div>
    ${chips('y', 'Alle Typen', TYPS.filter((t) => R.some((r) => r.typ === t)))}${chips('a', 'Alle Arten', ARTS.filter((a) => R.some((r) => r.art === a)), ART_COL)}`;
  wireAf(bar); wireUpButtons(bar);
  bar.querySelectorAll('[data-ch]').forEach((b) => (b.onclick = () => { ST.af[b.dataset.ch] = b.dataset.v; LS.set('hub-af', ST.af); renderView(); }));
}
const wireAf = (bar) => bar.querySelectorAll('select[data-af]').forEach((s) => (s.onchange = () => { ST.af[s.dataset.af] = s.value; LS.set('hub-af', ST.af); if (ST.view === 'game') ST.opp = ST.opp; renderView(); }));
function sortRows(L) {
  const { k, d } = ST.as2;
  const v = (r) => (k === 'opp' ? clubName(r.opp) : r[k] == null ? '' : r[k]);
  return L.sort((a, b) => { const x = v(a), y = v(b); const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'de', { numeric: true }); return d * c || String(b.at).localeCompare(String(a.at)); });
}
function renderArc() {
  const el = $('#pkgList'); el.classList.add('tbl');
  const L = sortRows(arcRowsFiltered());
  if (!L.length) { el.innerHTML = `<div class="empty">${!ST.arc ? 'Lade …' : arcRows().length ? 'Nichts gefunden. Filter oben zurücksetzen?' : 'Noch nichts im Archiv. Hochgeladen wird über den Upload-Manager in BÖVI oder hier mit „⬆ Hochladen“.'}</div>`; arcSelBar(); return; }
  el.innerHTML = arcTable(L, { sel: true, grp: ST.af.grp }) + `<div class="acount dim">${L.length} Einträge</div>`;
  wireArcTable(el, renderArc);
}
const grpLabel = (k, r) => (k === 'saison' ? (r.saison ? 'Saison ' + r.saison : 'Ohne Saison') : k === 'opp' ? (r.opp ? clubName(r.opp) : 'Ohne Gegner') : k === 'art' ? r.art || 'Ohne Art' : k === 'typ' ? r.typ : r.spieler || 'Ohne Spieler');
function arcTable(L, o = {}) {
  const S = ST.asel || (ST.asel = new Set()), { k: sk, d: sd } = ST.as2;
  if (o.grp) { const key = (r) => grpLabel(o.grp, r); L = L.slice().sort((a, b) => key(a).localeCompare(key(b), 'de', { numeric: true }) * (o.grp === 'saison' ? -1 : 1)); }
  const head = o.mini ? '' : `<div class="ath">${o.sel ? `<label class="ck2"><input type="checkbox" id="aAll" ${L.length && L.every((r) => S.has(r.k + ':' + r.id)) ? 'checked' : ''}></label>` : '<span></span>'}${COLS.map(([c, l]) => `<button data-sort="${c}" class="c-${c}${sk === c ? ' on' : ''}">${l}${sk === c ? (sd > 0 ? ' ▲' : ' ▼') : ''}</button>`).join('')}<span></span></div>`;
  let last = null;
  const rows = L.map((r) => {
    let h = '';
    if (o.grp) { const g = grpLabel(o.grp, r); if (g !== last) { last = g; h = `<div class="agrp">${esc(g)}</div>`; } }
    const key = r.k + ':' + r.id, open = ST.open['r:' + key];
    return h + `<div class="ar${open ? ' open' : ''}${S.has(key) ? ' sel' : ''}" data-r="${esc(key)}">
      ${o.sel ? `<label class="ck2"><input type="checkbox" data-rs="${esc(key)}" ${S.has(key) ? 'checked' : ''}></label>` : '<span></span>'}
      <span class="c-name"><b>${esc(r.name)}</b>${r.spieler ? `<small>👤 ${esc(r.spieler)}</small>` : ''}${r.f && r.f.note ? `<small class="fnote">${esc(r.f.note)}</small>` : ''}</span>
      <span class="c-art">${artPill(r.art)}</span><span class="c-typ"><span class="tag ext">${esc(r.typ)}</span></span>
      <span class="c-opp">${r.opp ? logoImg(r.opp, 'lgt') + '<span>' + esc(clubName(r.opp)) + '</span>' : '<span class="dim">–</span>'}</span>
      <span class="c-ymd">${esc(ymdDe(r.ymd))}</span><span class="c-size">${mb(r.size || 0)}</span><span class="c-at">${esc(fmtDate(r.at))}${r.by ? `<small>${esc(r.by)}</small>` : ''}</span>
      <button class="more2" data-rm="${esc(key)}" title="Mehr">⋯</button></div>${open ? arcDetail(r) : ''}`;
  }).join('');
  return `<div class="atbl${o.mini ? ' mini' : ''}">${head}${rows}</div>`;
}
function arcDetail(r) {
  if (r.k === 'd') { const f = r.f; return `<div class="ad"><p class="dim">${r.game ? 'Spiel: ' + esc(r.game) + ' · ' : ''}Hochgeladen ${esc(fmtDate(f.at))}${f.by ? ' von ' + esc(f.by) : ''}${f.herkunft ? ' · aus ' + esc(f.herkunft) : ''}</p>${f.note ? `<p class="fnote">${esc(f.note)}</p>` : ''}
    <div class="files"><div class="afl">${fKind(f.name) ? `<button class="pv" data-pvd2="${esc(f.id)}">Ansehen</button>` : ''}<a href="${esc(catUrl(f, true))}" rel="noopener"><span>${esc(f.name)}</span><small>${mb(f.size)} ⬇</small></a></div></div></div>`; }
  const x = r.x, files = (x.files || []).filter((f) => !/steckbrief\.json$/.test(f.name));
  return `<div class="ad">${x.worum ? `<p class="wo">${esc(x.worum)}</p>` : ''}<p class="dim">${r.game ? 'Spiel: ' + esc(r.game) + ' · ' : 'Keinem Spiel zugeordnet · '}${x.teilenMit ? 'Teilen mit: ' + esc(ARC_SHARE[x.teilenMit] || x.teilenMit) + ' · ' : ''}Hochgeladen ${esc(fmtDate(x.hochgeladen))}${x.von ? ' von ' + esc(x.von) : ''}${x.ergebnis ? ' · ' + esc(x.ergebnis) : ''}</p>
    <div class="files">${arcFiles(x).length > 1 ? `<button class="dlall" data-dla="${esc(x.id)}">⬇ Alles laden (${arcFiles(x).length})</button>` : ''}
      ${files.map((f) => `<div class="afl">${fKind(f.name) ? `<button class="pv" data-pv="${esc(arcUrl(x, f.name))}" data-pvn="${esc(f.name.split('/').pop())}" data-pvd="${esc(fileUrl(`${x.dir}/${f.name}`, true))}">Ansehen</button>` : ''}<a href="${esc(fileUrl(`${x.dir}/${f.name}`, true))}" rel="noopener"><span>${esc(f.name)}</span><small>${mb(f.size)} ⬇</small></a></div>`).join('')}
      ${visFiles().filter((f) => f.arc === x.id).map((f) => fileRow(f)).join('')}
      ${(x.pakete || []).filter((k) => pkgVis(k.id)).map((k) => `<button class="pkl" data-open="${esc(k.id)}"><span>▶ ${esc(pkName(pkgVis(k.id)))}</span><small>${k.kind === 'video' ? 'Gesamtvideo' : 'ansehen'}</small></button>`).join('')}</div></div>`;
}
const rowByKey = (key) => { const [k, id] = [key.slice(0, 1), key.slice(2)]; if (k === 'a') { const x = ((ST.arc && ST.arc.items) || []).find((y) => y.id === id); return x ? rowOfArc(x) : null; } const f = fById(id); return f ? rowOfFile(f) : null; };
function arcMenu(anchor, x) {
  const g = arcGame(x);
  menuBelow(anchor, [{ label: 'Herunterladen …', fn: () => dlDialog(`„${x.name}“ herunterladen`, arcFiles(x)) }, { label: 'Datei hinzufügen …', fn: () => fileIn({ where: 'arc', arc: x.id, game: g, label: `zu „${x.name}“` }) },
    { label: g ? 'Anderem Spiel zuordnen …' : 'Spiel zuordnen …', fn: () => pickGame(`„${x.name}“ gehört zu`, (k) => gAssign(['a:' + x.id], k), { none: true }) },
    ...(g ? [{ label: 'Zum Spiel', fn: () => { ST.game = g; ST.opp = null; setView('game'); } }] : []), { sep: true },
    { label: 'In den Papierkorb', fn: () => { if (askTrash(`„${x.name}“`)) toTrash([{ type: 'arc', ref: x.id, name: x.name }]); } }]);
}
function wireArcTable(el, rerender) {
  el.querySelectorAll('[data-sort]').forEach((b) => (b.onclick = () => { const k = b.dataset.sort; ST.as2 = { k, d: ST.as2.k === k ? -ST.as2.d : k === 'name' || k === 'art' || k === 'typ' || k === 'opp' ? 1 : -1 }; LS.set('hub-as2', ST.as2); rerender(); }));
  el.querySelectorAll('.ar').forEach((row) => (row.onclick = (e) => { if (e.target.closest('input,button,a,label')) return; const k = 'r:' + row.dataset.r; ST.open[k] = !ST.open[k]; rerender(); }));
  el.querySelectorAll('[data-rs]').forEach((c) => (c.onchange = () => { const S = ST.asel; if (c.checked) S.add(c.dataset.rs); else S.delete(c.dataset.rs); rerender(); }));
  const all = el.querySelector('#aAll'); if (all) all.onchange = () => { const L = arcRowsFiltered(); ST.asel = new Set(all.checked ? L.map((r) => r.k + ':' + r.id) : []); rerender(); };
  el.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const r = rowByKey(b.dataset.rm); if (!r) return; if (r.k === 'a') arcMenu(b, r.x); else fileMenu(b, r.f); }));
  el.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => openPkg(b.dataset.open)));
  el.querySelectorAll('[data-pv]').forEach((b) => (b.onclick = () => openPreview({ name: b.dataset.pvn, url: b.dataset.pv, dl: () => { location.href = b.dataset.pvd; } })));
  el.querySelectorAll('[data-pvd2]').forEach((b) => (b.onclick = () => { const f = fById(b.dataset.pvd2); if (f) previewFile(f); }));
  el.querySelectorAll('[data-dla]').forEach((b) => (b.onclick = () => { const x = ((ST.arc && ST.arc.items) || []).find((y) => y.id === b.dataset.dla); if (x) dlAll(arcFiles(x)); }));
  wireFiles(el);
  arcSelBar();
}
// Mehrfachauswahl im Archiv: unten eine Leiste
function arcSelBar() {
  let b = $('#aSelBar'); if (!b) { b = document.createElement('div'); b.id = 'aSelBar'; b.className = 'selbar'; document.body.appendChild(b); }
  const S = ST.asel || (ST.asel = new Set());
  const valid = [...S].map(rowByKey).filter(Boolean);
  const on = ST.view === 'arc' && !$('#sList').hidden && valid.length > 0; b.hidden = !on; if (!on) return;
  b.innerHTML = `<b>${valid.length} ausgewählt</b><span class="grow"></span><button id="abDl">⬇ Herunterladen</button><button id="abGame">Spiel zuordnen …</button><button id="abTrash" class="danger">In den Papierkorb</button><button id="abNone">Auswahl aufheben</button>`;
  $('#abNone').onclick = () => { ST.asel = new Set(); renderView(); };
  $('#abDl').onclick = () => { const files = []; for (const r of valid) { if (r.k === 'a') files.push(...arcFiles(r.x)); else files.push({ name: r.f.name, url: catUrl(r.f), dl: catUrl(r.f, true), size: r.f.size }); } dlDialog(`${valid.length} Einträge herunterladen`, files); };
  $('#abGame').onclick = () => pickGame(`${valid.length} Einträge gehören zu`, (k) => { gAssign(valid.map((r) => (r.k === 'a' ? 'a:' : 'd:') + r.id), k); ST.asel = new Set(); }, { none: true });
  $('#abTrash').onclick = () => {
    if (!askTrash(`${valid.length} Einträge`)) return;
    const A = valid.filter((r) => r.k === 'a'), D = valid.filter((r) => r.k === 'd');
    if (A.length) toTrash(A.map((r) => ({ type: 'arc', ref: r.id, name: r.name }))); if (D.length) fTrash(D.map((r) => r.id));
    ST.asel = new Set();
  };
}
