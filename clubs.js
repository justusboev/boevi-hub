'use strict';
/* Vereine, Kürzel und Datum: dieselbe Datei steckt in BÖVI (renderer/clubs.js) und in der Hub-App (hub-web/clubs.js).
   2026-12-12, 20261212, 2026 12 12, 2026_12_12 und 12.12.2026 sind derselbe Tag.
   Kürzel wie RWE oder ausgeschriebene Namen wie Rot-Weiss_Essen werden demselben Verein zugeordnet. */

// [Kürzel, Name, weitere Schreibweisen, Logo-Datei]
const CLUBS = [
  ['MSV', 'MSV Duisburg', ['MSVD', 'DUISBURG', 'MSV DUISBURG'], 'msv'],
  ['AAC', 'Alemannia Aachen', ['ALE', 'AACHEN', 'ALEMANNIA', 'ALEMANNIA AACHEN', 'TSV ALEMANNIA AACHEN', 'TSV ALEMANNIA', 'TSV AACHEN'], 'aachen'],
  ['F95', 'Fortuna Düsseldorf', ['FDU', 'DUS', 'FORTUNA DÜSSELDORF', 'DÜSSELDORF'], 'f95'],
  ['SCF', 'Fortuna Köln', ['FKO', 'FORTUNA KÖLN', 'SC FORTUNA KÖLN'], 'fkoeln'],
  ['FCH', 'Hansa Rostock', ['HRO', 'HANSA', 'HANSA ROSTOCK', 'FC HANSA ROSTOCK', 'ROSTOCK'], 'hansa'],
  ['HAV', 'Havelse', ['TSV', 'HAVELSE', 'TSV HAVELSE'], 'havelse'],
  ['TSG', 'Hoffenheim II', ['HOF', 'HOFFENHEIM', 'HOFFENHEIM II', 'TSG HOFFENHEIM II', 'TSG 1899 HOFFENHEIM II', 'TSG 1899 HOFFENHEIM'], 'hoffenheim'],
  ['FCI', 'Ingolstadt', ['ING', 'INGOLSTADT', 'FC INGOLSTADT', 'FC INGOLSTADT 04'], 'ingolstadt'],
  ['SSV', 'Jahn Regensburg', ['JAH', 'REG', 'JAHN', 'JAHN REGENSBURG', 'SSV JAHN REGENSBURG', 'SSV JAHN', 'REGENSBURG'], 'jahn'],
  ['SVM', 'Meppen', ['MEP', 'MEPPEN', 'SV MEPPEN'], 'meppen'],
  ['SCP', 'Preußen Münster', ['PRM', 'MUE', 'PREUSSEN', 'PREUSSEN MÜNSTER', 'SC PREUSSEN MÜNSTER', 'MÜNSTER'], 'preussen'],
  ['RWE', 'Rot-Weiss Essen', ['ROT WEISS ESSEN', 'ROT WEISS', 'ESSEN'], 'rwe'],
  ['FCS', 'Saarbrücken', ['SAA', 'SAARBRÜCKEN', '1 FC SAARBRÜCKEN', 'FC SAARBRÜCKEN'], 'saarbruecken'],
  ['SGS', 'Sonnenhof Großaspach', ['SGG', 'GROSSASPACH', 'SONNENHOF', 'SONNENHOF GROSSASPACH', 'SG SONNENHOF GROSSASPACH'], 'grossaspach'],
  ['VFB', 'Stuttgart II', ['STU', 'VFB II', 'VFB STUTTGART II', 'STUTTGART II', 'STUTTGART', 'VFB STUTTGART'], 'stuttgart'],
  ['SCV', 'Verl', ['VER', 'VERL', 'SC VERL'], 'verl'],
  ['VIK', 'Viktoria Köln', ['VIKTORIA', 'VIKTORIA KÖLN', 'FC VIKTORIA KÖLN'], 'viktoria'],
  ['SVW', 'Waldhof Mannheim', ['WAL', 'WALDHOF', 'WALDHOF MANNHEIM', 'SV WALDHOF MANNHEIM', 'SV WALDHOF', 'MANNHEIM'], 'waldhof'],
  ['SVWW', 'Wehen Wiesbaden', ['WEH', 'WEHEN', 'WEHEN WIESBADEN', 'SV WEHEN WIESBADEN', 'WIESBADEN'], 'wehen'],
  ['FWK', 'Würzburger Kickers', ['WUE', 'WÜR', 'WÜRZBURG', 'WÜRZBURGER KICKERS', 'FC WÜRZBURGER KICKERS', 'KICKERS'], 'wuerzburg'],
  ['SVE', 'SV Elversberg', ['ELV', 'ELVERSBERG', 'SV ELVERSBERG', 'SV 07 ELVERSBERG'], 'elversberg'],
];
const HOME_CLUB = 'MSV';
// Großbuchstaben, Umlaute ausgeschrieben, alles andere als Leerzeichen
const clubNz = (s) => String(s || '').toUpperCase().replace(/Ä/g, 'AE').replace(/Ö/g, 'OE').replace(/Ü/g, 'UE').replace(/ß/g, 'SS').replace(/[^A-Z0-9]+/g, ' ').trim();
const CLUB_BY = new Map();
function clubIndex() { CLUB_BY.clear(); for (const [k, n, al, logo, url] of CLUBS) { const c = { k, name: n, logo, url }; for (const a of [k, n, ...(al || [])]) if (clubNz(a)) CLUB_BY.set(clubNz(a), c); } }
clubIndex();
// eigene Vereine (im Hub angelegt, _vereine.json): neue dazu, bestehende ergänzen (Kürzel, Logo)
function clubsAdd(list) {
  for (const x of list || []) {
    if (!x || !x.k) continue;
    const i = CLUBS.findIndex((c) => clubNz(c[0]) === clubNz(x.k));
    const al = [...new Set([...(i >= 0 ? CLUBS[i][2] : []), ...(x.alias || [])])];
    const row = [String(x.k).toUpperCase(), x.name || (i >= 0 ? CLUBS[i][1] : x.k), al, i >= 0 ? CLUBS[i][3] : '', x.logo || (i >= 0 ? CLUBS[i][4] : '')];
    if (i >= 0) CLUBS[i] = row; else CLUBS.push(row);
  }
  clubIndex();
}
// Vereine im Text finden, längste Schreibweise gewinnt: „TSV Alemannia Aachen“ ist Aachen, nur „TSV“ allein ist Havelse.
// Liefert die Vereine in der Reihenfolge, in der sie vorkommen.
function clubsIn(text) {
  const tok = clubNz(text).split(' ').filter(Boolean), out = [];
  for (let i = 0; i < tok.length;) {
    let hit = null;
    for (let n = Math.min(5, tok.length - i); n >= 1 && !hit; n--) { const c = CLUB_BY.get(tok.slice(i, i + n).join(' ')); if (c) hit = { c, n }; }
    if (hit) { if (!out.some((x) => x.k === hit.c.k)) out.push(hit.c); i += hit.n; } else i++;
  }
  return out;
}
// Kürzel oder Name -> Verein (oder null)
const clubOf = (s) => CLUB_BY.get(clubNz(s)) || null;
const clubName = (k) => { const c = clubOf(k); return c ? c.name : String(k || ''); };

// Datum in einem Text finden -> 'YYYYMMDD'
function normDate(s) {
  const t = String(s || '');
  let m = /(?:^|[^0-9])(20\d{2}|19\d{2})[-_. ]?(0[1-9]|1[0-2])[-_. ]?(0[1-9]|[12]\d|3[01])(?![0-9])/.exec(t);
  if (m) return m[1] + m[2] + m[3];
  m = /(?:^|[^0-9])(0?[1-9]|[12]\d|3[01])\.(0?[1-9]|1[0-2])\.(20\d{2}|19\d{2})(?![0-9])/.exec(t);
  if (m) return m[3] + m[2].padStart(2, '0') + m[1].padStart(2, '0');
  return '';
}
// 'YYYYMMDD' -> '12.12.2026'
const ymdDe = (ymd) => (ymd && ymd.length === 8 ? `${ymd.slice(6, 8)}.${ymd.slice(4, 6)}.${ymd.slice(0, 4)}` : '');
const ymdSeason = (ymd) => { const y = +String(ymd).slice(0, 4), mo = +String(ymd).slice(4, 6); if (!(y > 1990 && mo >= 1 && mo <= 12)) return ''; const s = mo >= 7 ? y : y - 1; return `${s}-${String((s + 1) % 100).padStart(2, '0')}`; };

// Spiel aus einem Datei- oder Ordnernamen:
//   20261212_MS_RWE-MSV_Analyse, 2026-12-12 RWE - MSV, 2026-12-12_Rot-Weiss_Essen_MSV_Duisburg_FullLength
// -> { ymd, home, away, opp, key: '20261212 RWE-MSV', id: '20261212|RWE', team, rest }
function gameParse(name) {
  const s = String(name || ''); const ymd = normDate(s); if (!ymd) return null;
  // Text nach dem Datum
  const di = s.search(/(20\d{2}|19\d{2})[-_. ]?(0[1-9]|1[0-2])[-_. ]?(0[1-9]|[12]\d|3[01])|(\d{1,2})\.(\d{1,2})\.(20\d{2})/);
  const after = di >= 0 ? s.slice(di).replace(/^(\d{4}[-_. ]?\d{2}[-_. ]?\d{2}|\d{1,2}\.\d{1,2}\.\d{4})/, '') : s;
  let home = '', away = '', team = '', rest = '';
  // 1) Kürzel-Paar A-B (mindestens eins davon ein bekannter Verein)
  const re = /(^|[_\s.])((?:[A-Za-z0-9ÄÖÜäöüß]{1,6}[_\s]){0,3}?)([A-Za-z0-9ÄÖÜäöüß]{2,8})\s*([-–_])\s*([A-Za-z0-9ÄÖÜäöüß]{2,8})(?=$|[_\s.])/g;
  let m, first = null;
  for (let pos = 0; pos < after.length; pos++) {
    re.lastIndex = pos; m = re.exec(after); if (!m) break; pos = m.index;
    m = [m[0], m[1], m[2], m[3], m[5]].concat([]); m.index = re.lastIndex - m[0].length;
    const a = clubOf(m[3]), b = clubOf(m[4]), us = /_/.test(after.slice(m.index).match(/[-–_]/)[0]);
    if (us && !(a && b && a.k !== b.k)) continue; // MSV_FWK nur, wenn beide (verschiedene) Vereine bekannt sind
    if (a && b && a.k === b.k) continue;
    if (!first) first = m;
    if (a || b) { home = a ? a.k : m[3].toUpperCase(); away = b ? b.k : m[4].toUpperCase(); team = after.slice(0, m.index + m[1].length + m[2].length).replace(/^[_\s.-]+|[_\s.-]+$/g, '').replace(/[_]+/g, ' '); rest = after.slice(m.index + m[0].length).replace(/^[_\s.]+/, ''); break; }
  }
  // 2) ausgeschriebene Vereinsnamen in der Reihenfolge, in der sie vorkommen
  if (!home) {
    const t = ' ' + clubNz(after) + ' '; const hits = [];
    for (const [k, n, al] of CLUBS) for (const a of [n, ...al]) { const z = ' ' + clubNz(a) + ' '; if (z.trim().length < 4) continue; const i = t.indexOf(z); if (i >= 0) hits.push({ k, i, len: z.length }); }
    hits.sort((x, y) => x.i - y.i || y.len - x.len);
    const got = []; let end = -1;
    for (const h of hits) { if (h.i < end || got.includes(h.k)) continue; got.push(h.k); end = h.i + h.len - 1; if (got.length === 2) break; }
    if (got.length === 2) { home = got[0]; away = got[1]; }
  }
  // 3) unbekanntes Paar (z.B. Gegner aus alten Saisons)
  if (!home && first) { home = first[3].toUpperCase(); away = first[4].toUpperCase(); team = first[2].replace(/[_\s]+$/, '').replace(/_/g, ' '); rest = after.slice(first.index + first[0].length).replace(/^[_\s.]+/, ''); }
  // Gegenprobe: Steht ein Kürzel in Wahrheit in einem längeren Vereinsnamen (MSV-TSV_Alemannia_Aachen), gilt der lange Name
  const cs = clubsIn(after);
  if (cs.length >= 2 && !(cs.some((c) => c.k === home) && cs.some((c) => c.k === away))) {
    const known = [home, away].filter((k) => clubOf(k));
    if (known.length < 2 || cs.slice(0, 2).every((c) => c.k !== home || c.k !== away)) { home = cs[0].k; away = cs[1].k; }
  }
  // „Mannschaft“ vor dem Spiel (MS, U19 …) darf kein Vereinsname sein
  if (team && clubsIn(team).length) team = team.split(/\s+/).filter((w) => !clubOf(w) && !/^(duisburg|aachen|essen|havelse|rot|weiss|weiß)$/i.test(w)).join(' ');
  const opp = home === HOME_CLUB ? away : away === HOME_CLUB ? home : away || home;
  return { ymd, home, away, opp, key: home ? `${ymd} ${home}-${away}` : ymd, id: `${ymd}|${opp || ''}`, team, rest };
}
if (typeof module !== 'undefined') module.exports = { CLUBS, clubOf, clubName, normDate, ymdDe, ymdSeason, gameParse, clubNz, clubsIn };
