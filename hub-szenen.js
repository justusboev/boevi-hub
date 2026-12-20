'use strict';
/* BÖVI Hub: Szenen direkt aus dem Spielvideo (XML + ein Video pro Spiel), Spieler-Bereich, Markierungen, „gesehen“.
   XML-Zeiten sind Videozeiten (BÖVI-Timelines). Eine Szene läuft von XML-Start − 1 s bis XML-Ende + 1 s.
   Wird vor hub.js geladen: hier stehen nur Funktionen. */

const PAD = 1; // Sekunden vor und nach jeder Szene
// Namen vergleichbar machen: Umlaute wie im Deutschen, alle anderen Akzente weg (Coşkun = Coskun, Bulić = Bulic, Aljaž = Aljaz)
const plNz = (x) => clubNz(String(x || '').replace(/[äÄ]/g, 'ae').replace(/[öÖ]/g, 'oe').replace(/[üÜ]/g, 'ue').replace(/ß/g, 'ss')
  .replace(/[łŁ]/g, 'l').replace(/[đĐ]/g, 'd').replace(/[øØ]/g, 'o').replace(/[ıİ]/g, 'i').replace(/[æÆ]/g, 'ae')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
// ---------------------------------------------------------------- Spieler (Fotos in spieler/, eigene in _spieler.json)
const PLAYERS0 = ['Besuschkow', 'Bitter', 'Blume', 'Bookjans', 'Borkowski', 'Braune', 'Bulic', 'Casar', 'Christensen', 'Coskun', 'Ens', 'Fleckstein', 'Gorczycki', 'Haddou', 'Jennissen', 'Jessen', 'Kother', 'Krüger', 'Lobinger', 'Noß', 'Remmert', 'Rinke', 'Safi', 'Schlicke', 'Stahl', 'Sussek', 'Symalla', 'Viet'];
const plSlug = (n) => String(n).replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function players() {
  if (ST._pl && ST._plv === ST.plx) return ST._pl;
  const base = PLAYERS0.map((n) => ({ k: plSlug(n), n, foto: `spieler/${plSlug(n)}.jpg`, alias: [] }));
  for (const x of (ST.plx && ST.plx.players) || []) {
    const i = base.findIndex((p) => p.k === x.k);
    const p = { ...(i >= 0 ? base[i] : { foto: '', alias: [] }), ...x, foto: x.foto || (i >= 0 ? base[i].foto : ''), alias: x.alias || [] };
    if (i >= 0) base[i] = p; else base.push(p);
  }
  for (const p of base) { p.nz = plNz(p.n); p.al = (p.alias || []).map(clubNz).filter(Boolean); }
  ST._pl = base.sort((a, b) => a.n.localeCompare(b.n, 'de')); ST._plv = ST.plx; ST._plm = new Map();
  return ST._pl;
}
// voller Name aus der XML (Lex-Tyger Lobinger, Can Beklan Coşkun) oder nur der Nachname -> unser Spieler
function plOf(name) {
  const z = plNz(name); if (!z) return null; players();
  if (ST._plm.has(z)) return ST._plm.get(z);
  const L = ST._pl.filter((p) => !p.hidden), toks = z.split(' ');
  let p = L.find((x) => x.nz === z || x.al.includes(z)) || L.find((x) => toks[toks.length - 1] === x.nz) || (toks.length > 1 ? L.find((x) => toks.includes(x.nz) || x.al.some((a) => toks.includes(a))) : null) || null;
  ST._plm.set(z, p); return p;
}
async function loadExtra() {
  if (!CFG.f || !navigator.onLine) { clubsAdd(LS.get('hub-vereine', [])); ST.plx = LS.get('hub-spieler', null); return; }
  try { const v = await getJson('_vereine.json', CFG.f); if (v && v.clubs) { LS.set('hub-vereine', v.clubs); clubsAdd(v.clubs); } else clubsAdd(LS.get('hub-vereine', [])); } catch {}
  try { const p = await getJson('_spieler.json', CFG.f); ST.plx = p && p.players ? p : LS.get('hub-spieler', null); if (p) LS.set('hub-spieler', p); } catch {}
}
const fotoImg = (p, cls = 'pf') => (p && p.foto ? `<img class="${cls}" src="${esc(p.foto)}" alt="" loading="lazy">` : `<span class="${cls} pfx">${esc(((p && p.n) || '?').slice(0, 2).toUpperCase())}</span>`);

// ---------------------------------------------------------------- XML lesen (einmal, dann im Speicher des Geräts)
const XC = new Map();
const XML_DROP = new Set(['X-Position', 'Y-Position', 'Distance', 'Height', 'FromOpenPlay', 'Opposition team', 'DecisionTimestamp', 'Direction', 'PlayAngle', 'PostMarking', 'Placing', 'TeamLeft', 'TeamRight', 'DribblingSide', 'Side', 'ThrowIn Side', 'CornerKick Side', 'CornerKick Rotation']);
function xmlParse(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const tx = (el, n) => { const c = el.getElementsByTagName(n)[0]; return c ? c.textContent : ''; };
  const rows = [...doc.getElementsByTagName('row')].map((r) => { const h = (n) => Math.round((+tx(r, n) || 0) / 257).toString(16).padStart(2, '0'); return [tx(r, 'code'), `#${h('R')}${h('G')}${h('B')}`]; });
  const inst = [];
  for (const i of doc.getElementsByTagName('instance')) {
    const labels = [];
    for (const l of i.getElementsByTagName('label')) { const g = tx(l, 'group'), t = tx(l, 'text'); if (!XML_DROP.has(g)) labels.push([g, t]); }
    inst.push([tx(i, 'ID'), +tx(i, 'start') || 0, +tx(i, 'end') || 0, tx(i, 'code'), labels, tx(i, 'free_text')]);
  }
  return { v: 2, rows, inst };
}
async function xmlData(x) {
  const f = (x.files || []).find((y) => /\.xml$/i.test(y.name)); if (!f) return null;
  const key = `${x.id}|${x.hochgeladen || ''}|${f.size || ''}`;
  if (XC.has(key)) return XC.get(key);
  const req = new Request(new URL(`xmlc/${encodeURIComponent(key)}`, location.href).href);
  let d = null;
  try { const c = await caches.open('boevi-hub-xml'); const r = await c.match(req); if (r) d = await r.json(); } catch {}
  if (!d) {
    const r = await fetch(arcUrl(x, f.name)); if (!r.ok) throw new Error('XML nicht ladbar: ' + x.name);
    d = xmlParse(await r.text());
    try { const c = await caches.open('boevi-hub-xml'); await c.put(req, new Response(JSON.stringify(d), { headers: { 'Content-Type': 'application/json' } })); } catch {}
  }
  d.teams = teamSets(d); XC.set(key, d); return d;
}
const isUs = (t) => { const c = clubOf(t); return !!c && c.k === HOME_CLUB; };
const LBL = (inst, g) => { for (const [a, b] of inst[4]) if (a === g) return b; return ''; };
// wer gehört zu uns, wer zum Gegner (DFL-Daten: Team-Label an jeder Aktion)
function teamSets(d) {
  const cnt = new Map(), oppTeams = new Set();
  const pairs = [['Player', 'Team'], ['Winner', 'WinnerTeam'], ['Loser', 'LoserTeam'], ['Fouler', 'TeamFouler'], ['Fouled', 'TeamFouled']];
  for (const i of d.inst) {
    const tm = LBL(i, 'Team'); if (tm && !isUs(tm)) oppTeams.add(plNz(tm));
    for (const [pn, tn] of pairs) { const p = LBL(i, pn), t = LBL(i, tn); if (!p || !t) continue; const z = plNz(p), c = cnt.get(z) || [0, 0]; c[isUs(t) ? 0 : 1]++; cnt.set(z, c); }
  }
  const ours = new Set(), opp = new Set();
  for (const [z, [u, o]] of cnt) (u >= o ? ours : opp).add(z);
  return { ours, opp, oppTeams: [...oppTeams] };
}
// Gegenspieler oder Teamzeile des Gegners („FC Würzburger Kickers Tackle defending“)
const isOpp = (d, name) => { const z = plNz(name); if (d.teams.opp.has(z) && !d.teams.ours.has(z)) return true; return d.teams.oppTeams.some((t) => z.startsWith(t + ' ')); };
const EV_DE = { Pass: 'Pass', 'Tackling game': 'Zweikampf', 'Throw-in': 'Einwurf', Foul: 'Foul', 'Free kick': 'Freistoß', 'Corner kick': 'Ecke', ShotAtGoal: 'Torschuss', 'Goal kick': 'Abstoß', Cross: 'Flanke', BallClaiming: 'Ballgewinn', KickOff: 'Anstoß', Caution: 'Karte', Substitution: 'Wechsel', Offside: 'Abseits', BallDeflection: 'Abgefälscht', Goal: 'Tor', Interception: 'Abgefangen' };
const evDe = (e) => EV_DE[e] || e || 'Szene';
// Ergebnis einer Aktion aus Sicht eines Spielers: true erfolgreich, false nicht, null unbekannt
function okOf(i, P) {
  const ev = LBL(i, 'Evaluation'); if (/^successful/.test(ev)) return true; if (/unsuccessful/.test(ev)) return false;
  const w = LBL(i, 'Winner'), l = LBL(i, 'Loser'); if (w && plOf(w) === P) return true; if (l && plOf(l) === P) return false;
  return null;
}

// ---------------------------------------------------------------- Spiele mit Video und XML
const gameVid = (g) => (g.vids || [])[0] || null;
const gameDone = (g) => !!gameVid(g) && g.xml.length > 0;
const gslug = (id) => 'sg-' + String(id).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
function vidUrl(v) { const f = (v.files || []).find((y) => /\.(mp4|m4v|mov)$/i.test(y.name)); return f ? arcUrl(v, f.name) : null; }
// Szenen eines Spielers in einem Spiel: eigene Aktionen und Bälle, die er bekommt. Dicht aufeinanderfolgende werden eine Szene.
function plScenes(g, P, flt = {}) {
  const v = gameVid(g); if (!v) return [];
  const off = +v.videoOffset || 0, raw = [];
  for (const x of g.xml) {
    const d = XC.get(`${x.id}|${x.hochgeladen || ''}|${((x.files || []).find((y) => /\.xml$/i.test(y.name)) || {}).size || ''}`); if (!d) continue;
    for (const i of d.inst) {
      if (i[3] === 'Sync') continue;
      let own = false, rec = false;
      const cp = plOf(i[3]); if (cp === P && !isOpp(d, i[3])) own = true;
      for (const [gr, t] of i[4]) {
        if (!t || (gr && !['Player', 'Winner', 'Loser', 'Fouler', 'Fouled', 'Recipient', 'Spieler'].includes(gr))) continue;
        if (plOf(t) !== P || isOpp(d, t)) continue;
        if (gr === 'Recipient') rec = true; else own = true;
      }
      if (!own && !rec) continue;
      const type = own ? evDe(LBL(i, 'Event') || (d.teams.ours.size ? '' : i[3])) : 'Ball bekommen', ok = own ? okOf(i, P) : null;
      if (flt.type && flt.type !== type) continue;
      if (flt.ok === 'ja' && ok !== true) continue; if (flt.ok === 'nein' && ok !== false) continue;
      raw.push({ s: i[1] - off, e: Math.max(i[2], i[1] + 0.5) - off, id: `${x.id}#${i[0]}`, type, ok });
    }
  }
  raw.sort((a, b) => a.s - b.s);
  const out = [];
  for (const r of raw) {
    const last = out[out.length - 1];
    if (last && r.s - PAD <= last.e + PAD) { last.e = Math.max(last.e, r.e); last.types.add(r.type); if (r.ok != null) last.oks.push(r.ok); last.ids.push(r.id); }
    else out.push({ s: r.s, e: r.e, id: r.id, ids: [r.id], types: new Set([r.type]), oks: r.ok != null ? [r.ok] : [] });
  }
  return out;
}
const plTypes = (g, P) => { const s = new Set(); for (const sc of plScenes(g, P)) for (const t of sc.types) s.add(t); return s; };

// ---------------------------------------------------------------- virtuelles Video (Szenen aus einem großen Video)
function openVirt(id, man, ctx = {}) {
  ST.virt = ctx; ST.pkg = id; ST.man = man; ST.fb = LS.get('hub-fb:' + id, {}); ST.re = {}; ST.cur = null; ST.only = '';
  ST.mb = LS.get('hub-mb:' + id, {}); ST.open = LS.get('hub-open:' + id, {});
  show('sPkg'); $('#pName').textContent = man.name; $('#sync').textContent = '';
  $('#btnOffline').hidden = true; $('#btnDlClip').hidden = true;
  renderTl(); updModeBtns();
  const all = clipsAll(); if (all[0]) selectClip(all[0].c.id, false);
  if (navigator.onLine && CFG.f && !LS.get('hub-fbdirty:' + id)) getJson(`${id}/${fbName()}`, CFG.f).then((fb) => { if (fb && fb.flags && ST.pkg === id) { ST.fb = { ...fb.flags, ...ST.fb }; LS.set('hub-fb:' + id, ST.fb); renderTl(); updCap(); } }).catch(() => {});
  if (ctx.player) seenMark(ctx.player, ctx.game);
}
// Szenen eines Spiels (alle Zeilen der gewählten Timelines; Zeilen von Gegenspielern bleiben weg)
function gameMan(g, sel = {}) {
  const v = gameVid(g), off = +v.videoOffset || 0, rows = [];
  const xs = g.xml.filter((x) => !sel.tl || (x.timeline || x.name) === sel.tl);
  for (const x of xs) {
    const d = XC.get(`${x.id}|${x.hochgeladen || ''}|${((x.files || []).find((y) => /\.xml$/i.test(y.name)) || {}).size || ''}`); if (!d) continue;
    const col = new Map(d.rows); const by = new Map();
    for (const i of d.inst) {
      if (i[3] === 'Sync' || isOpp(d, i[3])) continue;
      if (sel.rowsOff && sel.rowsOff.has(i[3])) continue;
      if (sel.player) { const P = sel.player; const hit = plOf(i[3]) === P || i[4].some(([gr, t]) => t && (!gr || ['Player', 'Winner', 'Loser', 'Fouler', 'Fouled', 'Recipient', 'Spieler'].includes(gr)) && plOf(t) === P); if (!hit) continue; }
      if (!by.has(i[3])) by.set(i[3], []); by.get(i[3]).push(i);
    }
    for (const [code, L] of by) {
      L.sort((a, b) => a[1] - b[1]);
      rows.push({ id: `${x.id}|${code}`, name: xs.length > 1 ? `${code} · ${x.timeline || ''}` : code, color: col.get(code) || '#9aa4b2', clips: L.map((i, n) => {
        const pl = LBL(i, 'Player'), ev = LBL(i, 'Event'), ok = LBL(i, 'Evaluation');
        const nm = [ev ? evDe(ev) : '', pl && plOf(code) !== plOf(pl) ? pl.split(' ').pop() : '', /^successful/.test(ok) ? '✓' : /unsuccessful/.test(ok) ? '✗' : '', i[5] || ''].filter(Boolean).join(' · ');
        const ps = [...new Set([plOf(code), ...i[4].map(([, t]) => plOf(t))].filter(Boolean).map((p) => p.k))];
        return { id: `${x.id}#${i[0]}`, nr: n + 1, name: nm, dur: Math.max(0.5, i[2] - i[1]) + 2 * PAD, seg: [Math.max(0, i[1] - off - PAD), i[2] - off + PAD], pl: ps };
      }) });
    }
  }
  return { name: `${g.datum} · ${clubName(g.home)} – ${clubName(g.away)}`, video: vidUrl(v), rows };
}
async function loadGameXml(g) { for (const x of g.xml) await xmlData(x); }
// Panel „Szenen“ im Spiel
function scenesPanel(g) {
  const v = gameVid(g);
  if (!v && !g.xml.length) return '';
  if (!gameDone(g)) return `<div class="scp dim">${v ? 'Für die Szenen fehlt noch eine XML.' : 'Für die Szenen fehlt noch das Spielvideo (im BÖVI-Upload-Manager beim Spiel „Spielvideo mit hochladen“ ankreuzen).'}</div>`;
  const tls = [...new Set(g.xml.map((x) => x.timeline || x.name))];
  return `<div class="scp"><div class="scr"><b>Szenen aus dem Spielvideo</b><span class="grow"></span>
    ${tls.length > 1 ? `<select id="scTl"><option value="">Alle Timelines</option>${tls.map((t) => `<option ${ST.gsc.tl === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>` : ''}
    <select id="scPl"><option value="">Alle Spieler</option>${players().filter((p) => !p.hidden).map((p) => `<option value="${esc(p.k)}" ${ST.gsc.pl === p.k ? 'selected' : ''}>${esc(p.n)}</option>`).join('')}</select>
    <button class="big" id="scGo">▶ Szenen ansehen</button></div><p class="dim small">Zeilen und Szenen wie in BÖVI. Jede Szene mit 1 Sekunde Vor- und Nachlauf, danach geht es zur nächsten.</p></div>`;
}
function wireScenes(g) {
  const t = $('#scTl'), p = $('#scPl'), go = $('#scGo'); if (!go) return;
  if (t) t.onchange = () => { ST.gsc.tl = t.value; };
  p.onchange = () => { ST.gsc.pl = p.value; };
  go.onclick = async () => {
    go.disabled = true; go.textContent = 'Lade XML …';
    try { await loadGameXml(g); } catch (e) { toast(e.message); go.disabled = false; go.textContent = '▶ Szenen ansehen'; return; }
    const P = ST.gsc.pl ? players().find((x) => x.k === ST.gsc.pl) : null;
    const man = gameMan(g, { tl: ST.gsc.tl, player: P });
    if (!man.rows.length) { toast('Keine Szenen'); go.disabled = false; go.textContent = '▶ Szenen ansehen'; return; }
    openVirt(gslug(g.id), man, { game: g.id, gname: man.name, vid: gameVid(g).id });
  };
}

// ---------------------------------------------------------------- Spieler-Bereich
function renderPlayers() {
  const el = $('#pkgList'); el.classList.remove('tbl');
  if (ST.plSel) { const P = players().find((p) => p.k === ST.plSel); if (P) return renderPlayer(P); ST.plSel = null; }
  const q = ST.q.trim().toLowerCase();
  const L = players().filter((p) => !p.hidden && (!q || p.n.toLowerCase().includes(q)));
  el.innerHTML = `<div class="players">${L.map((p) => `<button class="ptile" data-pk="${esc(p.k)}">${fotoImg(p)}<b>${esc(p.n)}</b></button>`).join('')}</div>`;
  el.querySelectorAll('.ptile').forEach((b) => (b.onclick = () => { ST.plSel = b.dataset.pk; ST.plf = { type: '', ok: '' }; renderView(); el.scrollTop = 0; }));
}
async function renderPlayer(P) {
  const el = $('#pkgList');
  const G = gameList().filter(gameDone).sort((a, b) => String(b.ymd).localeCompare(String(a.ymd)));
  const head = `<div class="phero"><button class="back2" id="plBack">‹ Alle Spieler</button><div class="oh">${fotoImg(P, 'pfb')}<div><h2>${esc(P.n)}</h2><div class="meta" id="plMeta">Lade …</div></div></div></div>`;
  el.innerHTML = head + '<div class="empty" id="plLoad">Lade Spiele …</div>';
  $('#plBack').onclick = () => { ST.plSel = null; renderView(); };
  let n = 0;
  for (const g of G) { n++; const l = $('#plLoad'); if (l) l.textContent = `Lade Spiele … ${n}/${G.length}`; try { await loadGameXml(g); } catch {} if (ST.plSel !== P.k || ST.view !== 'pl') return; }
  const [marks, seen] = await Promise.all([marksAll(), seenAll()]);
  if (ST.plSel !== P.k || ST.view !== 'pl') return;
  const types = new Set(); for (const g of G) for (const t of plTypes(g, P)) types.add(t);
  const rows = G.map((g) => ({ g, sc: plScenes(g, P, ST.plf) })).filter((r) => r.sc.length);
  const total = rows.reduce((x, r) => x + r.sc.length, 0);
  const myMarks = marks.filter((m) => (m.players || []).includes(P.k));
  const chip = (k, v, l) => `<button data-pf="${k}" data-v="${esc(v)}" class="${ST.plf[k] === v ? 'on' : ''}">${esc(l)}</button>`;
  el.innerHTML = head.replace('Lade …', `${total} Szene${total === 1 ? '' : 'n'} in ${rows.length} Spiel${rows.length === 1 ? '' : 'en'}`)
    + `<div class="pflt"><div class="achips">${chip('type', '', 'Alle Aktionen')}${[...types].sort().map((t) => chip('type', t, t)).join('')}</div>
       <div class="achips">${chip('ok', '', 'Alle')}${chip('ok', 'ja', '✓ erfolgreich')}${chip('ok', 'nein', '✗ nicht erfolgreich')}</div></div>`
    + (myMarks.length ? `<div class="gsec"><div class="ghead">⚑ Vom Trainer markiert</div><button class="big mk" id="mkAll">▶ Alle ${myMarks.length} markierten Szenen</button>${myMarks.map((m, i) => `<button class="mrow" data-mi="${i}"><b>${esc(m.gname || '')}</b>${m.n ? `<span class="fnote">${esc(m.n)}</span>` : ''}<small>von ${esc(m.by || '?')} · ${esc(fmtDate(m.t))}</small></button>`).join('')}</div>` : '')
    + `<div class="gsec"><div class="ghead">Spiele</div>${rows.length ? rows.map(({ g, sc }) => {
      const sn = seen.filter((s) => s.key === `${P.k}|${g.id}`).sort((a, b) => String(b.t).localeCompare(String(a.t)));
      return `<button class="game gcard" data-g="${esc(g.id)}"><span class="gl">${logoImg(g.home, 'lgs')}<span class="vs">–</span>${logoImg(g.away, 'lgs')}</span><span class="gi"><b>${esc(g.datum)} · ${esc(clubName(g.home))} – ${esc(clubName(g.away))}</b>
        <span class="meta">${sc.length} Szene${sc.length === 1 ? '' : 'n'}${sn.length ? ` · <span class="seen">✓ angeschaut: ${sn.slice(0, 3).map((s) => `${esc(s.by)} ${esc(fmtDate(s.t))}`).join(', ')}</span>` : ''}</span></span></button>`;
    }).join('') : '<div class="dim gnone">Keine Szenen (mit diesem Filter). Gezeigt werden nur Spiele, zu denen Video und XML im Hub sind.</div>'}</div>`;
  $('#plBack').onclick = () => { ST.plSel = null; renderView(); };
  el.querySelectorAll('[data-pf]').forEach((b) => (b.onclick = () => { ST.plf[b.dataset.pf] = b.dataset.v; renderPlayer(P); }));
  el.querySelectorAll('.gcard').forEach((b) => (b.onclick = () => { const g = rows.find((r) => r.g.id === b.dataset.g); if (g) playPlayer(P, g.g, g.sc); }));
  const mk = $('#mkAll'); if (mk) mk.onclick = () => playMarks(P, myMarks);
  el.querySelectorAll('[data-mi]').forEach((b) => (b.onclick = () => playMarks(P, [myMarks[+b.dataset.mi]])));
}
function playPlayer(P, g, sc) {
  const v = gameVid(g);
  const clips = sc.map((s, i) => ({ id: s.id, nr: i + 1, name: [...s.types].join(', ') + (s.oks.length ? ' ' + (s.oks.every(Boolean) ? '✓' : s.oks.some(Boolean) ? '✓✗' : '✗') : ''), dur: s.e - s.s + 2 * PAD, seg: [Math.max(0, s.s - PAD), s.e + PAD], pl: [P.k] }));
  const name = `${P.n} · ${g.datum} · ${clubName(g.home)} – ${clubName(g.away)}`;
  openVirt(gslug(g.id), { name, video: vidUrl(v), rows: [{ id: 'p', name: P.n, color: '#2f7de1', clips }] }, { player: P.k, game: g.id, gname: `${g.datum} · ${clubName(g.home)} – ${clubName(g.away)}`, vid: v.id });
}
function playMarks(P, L) {
  const arc = (id) => ((ST.arc && ST.arc.items) || []).find((x) => x.id === id);
  const clips = L.map((m, i) => { const v = arc(m.vid); return v ? { id: m.cid, nr: i + 1, name: [m.gname, m.n].filter(Boolean).join(' · '), dur: m.e - m.s, seg: [m.s, m.e], video: vidUrl(v), pl: m.players, g: m.game } : null; }).filter(Boolean);
  if (!clips.length) return toast('Die markierten Szenen sind nicht mehr da');
  openVirt('mk-' + P.k, { name: `${P.n} · vom Trainer markiert`, video: clips[0].video, rows: [{ id: 'mk', name: 'Markiert', color: '#ff3b30', clips }] }, { player: P.k, marks: true });
}

// ---------------------------------------------------------------- Markierungen (Fahne/Notiz auf einer Szene) und „gesehen“
// Pro Gerät eine Datei: _markiert/g-<gerät>.json und _gesehen/g-<gerät>.json (die App darf nur in der Rückmeldung schreiben)
function markUpdate(cid) {
  if (!ST.virt || ST.virt.marks) return;
  const x = clipsAll().find((y) => y.c.id === cid); if (!x || !x.c.seg) return;
  const fb = ST.fb[cid] || {}, M = LS.get('hub-marks', {}), key = `${ST.virt.game}|${cid}`;
  if (fb.f || fb.n) M[key] = { game: ST.virt.game, gname: ST.virt.gname || '', vid: ST.virt.vid, cid, s: x.c.seg[0], e: x.c.seg[1], f: !!fb.f, n: fb.n || '', players: x.c.pl || [], t: new Date().toISOString() };
  else delete M[key];
  LS.set('hub-marks', M); clearTimeout(markUpdate.t); markUpdate.t = setTimeout(() => putDev('_markiert', { v: 1, by: meBy().name, dev: DEV, items: LS.get('hub-marks', {}) }), 1200);
}
function seenMark(pk, game) {
  const S = LS.get('hub-gesehen', {}); S[`${pk}|${game}`] = new Date().toISOString(); LS.set('hub-gesehen', S);
  putDev('_gesehen', { v: 1, by: meBy().name, dev: DEV, items: S });
}
async function putDev(dir, body) { if (!CFG.f) return; try { await fetch(api('put', { t: CFG.f, p: `${dir}/g-${DEV}.json` }), { method: 'PUT', headers: { 'X-Pw': CFG.pw || '', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch {} }
async function devFiles(dir) {
  if (!CFG.f || !navigator.onLine) return [];
  try { const r = await fetch(api('list', { t: CFG.f, p: dir }), { headers: { 'X-Pw': CFG.pw || '' } }); const L = (await r.json()).items || []; return (await Promise.all(L.filter((f) => !f.dir && /\.json$/.test(f.name)).map((f) => getJson(`${dir}/${f.name}`, CFG.f).catch(() => null)))).filter(Boolean); } catch { return []; }
}
async function marksAll() { const out = []; for (const d of await devFiles('_markiert')) for (const m of Object.values(d.items || {})) out.push({ ...m, by: d.by }); return out.sort((a, b) => String(b.t).localeCompare(String(a.t))); }
async function seenAll() { const out = []; for (const d of await devFiles('_gesehen')) for (const [key, t] of Object.entries(d.items || {})) out.push({ key, t, by: d.by }); return out; }

// ---------------------------------------------------------------- Zahnrad: Mannschaften und Spieler bearbeiten
function extraHtml() {
  const cl = CLUBS.filter((c) => c[0] !== HOME_CLUB).slice().sort((a, b) => a[1].localeCompare(b[1], 'de'));
  return `<h3>Mannschaften</h3><div class="card"><div class="exl">${cl.map((c) => `<button class="exi" data-ec="${esc(c[0])}">${logoImg(c[0], 'lgt')}<b>${esc(c[1])}</b><small>${esc([c[0], ...c[2]].slice(0, 4).join(', '))}</small></button>`).join('')}</div><button class="wide" id="exNewC">＋ Verein</button></div>
    <h3>Spieler</h3><div class="card"><div class="exl">${players().map((p) => `<button class="exi${p.hidden ? ' off' : ''}" data-ep="${esc(p.k)}">${fotoImg(p, 'pft')}<b>${esc(p.n)}</b><small>${esc((p.alias || []).join(', '))}${p.hidden ? ' · ausgeblendet' : ''}</small></button>`).join('')}</div><button class="wide" id="exNewP">＋ Spieler</button></div>`;
}
function wireExtra() {
  const c = $('#setBody'); if (!c) return;
  c.querySelectorAll('[data-ec]').forEach((b) => (b.onclick = () => editClub(b.dataset.ec)));
  c.querySelectorAll('[data-ep]').forEach((b) => (b.onclick = () => editPlayer(b.dataset.ep)));
  const nc = $('#exNewC'); if (nc) nc.onclick = () => editClub('');
  const np = $('#exNewP'); if (np) np.onclick = () => editPlayer('');
}
// Bild verkleinern (Logo 160×160 PNG, Foto 128×160 JPEG)
function shrinkImg(file, w, h, type) {
  return new Promise((ok, no) => { const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); const s = type === 'image/jpeg' ? Math.max(w / img.width, h / img.height) : Math.min(w / img.width, h / img.height); const dw = img.width * s, dh = img.height * s; if (type === 'image/jpeg') { x.fillStyle = '#1d3557'; x.fillRect(0, 0, w, h); } x.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh); ok(c.toDataURL(type, 0.86)); URL.revokeObjectURL(img.src); }; img.onerror = () => no(new Error('Bild nicht lesbar')); img.src = URL.createObjectURL(file); });
}
function edDialog(title, f, onSave) {
  const D = $('#edDlg'); $('#edTitle').textContent = title;
  $('#edName').value = f.name || ''; $('#edKz').value = f.kz || ''; $('#edKzL').textContent = f.kzLabel; $('#edImgP').innerHTML = f.img ? `<img src="${esc(f.img)}" alt="">` : '<span class="dim">kein Bild</span>';
  $('#edHide').hidden = !f.canHide; $('#edHideC').checked = !!f.hidden;
  let img = null; $('#edFile').value = '';
  $('#edFile').onchange = async (e) => { const file = e.target.files[0]; if (!file) return; try { img = await shrinkImg(file, f.w, f.h, f.type); $('#edImgP').innerHTML = `<img src="${img}" alt="">`; } catch (er) { toast(er.message); } };
  $('#edCan').onclick = () => (D.hidden = true);
  $('#edOk').onclick = async () => { const name = $('#edName').value.trim(); if (!name) return toast('Bitte einen Namen eintragen'); D.hidden = true; await onSave({ name, kz: $('#edKz').value.split(/[,;]/).map((x) => x.trim()).filter(Boolean), img, hidden: $('#edHideC').checked }); };
  D.hidden = false; setTimeout(() => $('#edName').focus(), 50);
}
async function saveExtra(file, body, lsKey) {
  try { const r = await fetch(api('put', { t: CFG.f, p: file }), { method: 'PUT', headers: { 'X-Pw': CFG.pw || '', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(); LS.set(lsKey, lsKey === 'hub-vereine' ? body.clubs : body); toast('Gespeichert', 1200); }
  catch { toast('Konnte nicht gespeichert werden (offline?)'); }
}
function editClub(k, preset) {
  const c = k ? clubOf(k) : null, row = c ? CLUBS.find((x) => x[0] === c.k) : null;
  edDialog(c ? `Verein „${c.name}“` : 'Neuer Verein', { name: row ? row[1] : '', kz: row ? [row[0], ...row[2]].join(', ') : preset || '', kzLabel: 'Kürzel und Schreibweisen (das erste ist das Kürzel), mit Komma getrennt', img: c ? (c.url || (c.logo ? `logos/${c.logo}.png` : '')) : '', w: 160, h: 160, type: 'image/png' }, async (v) => {
    if (!v.kz.length) return toast('Bitte mindestens ein Kürzel eintragen');
    const list = (await getJson('_vereine.json', CFG.f).catch(() => null) || { clubs: [] }).clubs || [];
    const key = (row ? row[0] : v.kz[0]).toUpperCase(), old = list.find((x) => plNz(x.k) === plNz(key));
    const item = { k: key, name: v.name, alias: v.kz.filter((x) => plNz(x) !== plNz(key)), logo: v.img || (old && old.logo) || '' };
    const next = [...list.filter((x) => x !== old), item];
    clubsAdd([item]); await saveExtra('_vereine.json', { v: 1, clubs: next }, 'hub-vereine'); renderSettings();
  });
}
function editPlayer(k) {
  const p = k ? players().find((x) => x.k === k) : null;
  edDialog(p ? `Spieler „${p.n}“` : 'Neuer Spieler', { name: p ? p.n : '', kz: p ? (p.alias || []).join(', ') : '', kzLabel: 'Weitere Schreibweisen, wie in der XML (z.B. voller Name), mit Komma getrennt. Der Nachname reicht meistens.', img: p ? p.foto : '', w: 128, h: 160, type: 'image/jpeg', canHide: !!p, hidden: p && p.hidden }, async (v) => {
    const cur = (await getJson('_spieler.json', CFG.f).catch(() => null)) || { v: 1, players: [] };
    const key = p ? p.k : plSlug(v.name), old = (cur.players || []).find((x) => x.k === key) || {};
    const item = { ...old, k: key, n: v.name, alias: v.kz, ...(v.img ? { foto: v.img } : {}), hidden: !!v.hidden };
    cur.players = [...(cur.players || []).filter((x) => x.k !== key), item];
    ST.plx = cur; await saveExtra('_spieler.json', cur, 'hub-spieler'); renderSettings();
  });
}
