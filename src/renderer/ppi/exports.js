// Exports d'une liste : fichier d'origine complété, liste enrichie, synthèse par sous-position, rapport PDF.
import * as XLSX from 'xlsx';
import { patchXlsx } from './excel-patch.js';
import { allLines, synthese, droitsListe, controles, digitsOf, posOf } from './analyse.js';
import { rateLabel, otherTaxes, formalities } from './duties.js';

export const fmtSous = (c, format) => format === 'points' ? c : digitsOf(c);
const SN = { V: 'Validée', C: 'Classée', K: 'À confirmer', P: 'À préciser', N: 'Sans code' };
const BY = { vous: 'Validé par vous', fichier: 'Fichier d’origine', appris: 'Appris', dico: 'Moteur', proche: 'Moteur', analyse: 'Assistant IA', reponse: 'Vos réponses' };
const safe = s => String(s || 'liste').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
export const fileBase = doc => safe(doc.nom);

// ---- 1. le fichier d'origine, où seules les colonnes position et sous-position sont renseignées
export async function exportOriginal(M, bytes, reg, { inclureK = reg.export.inclureK } = {}) {
  const doc = M.doc, map = doc.map, fmt = reg.export.format, ok = new Set(['V', 'C', ...(inclureK ? ['K'] : [])]);
  let cPos = map.pos >= 0 ? doc.c0 + map.pos : -1, cSous = map.sous >= 0 ? doc.c0 + map.sous : -1;
  const cells = [], widths = [], next = doc.c0 + doc.width;
  let added = 0;
  if (cPos < 0 && reg.export.colonnesSiAbsentes) cPos = next + added++;
  if (cSous < 0) cSous = next + added++;
  if (doc.hr) {
    if (map.pos < 0 && cPos >= 0) { cells.push({ r: doc.hr, c: cPos, v: 'Position tarifaire', t: 's', head: true }); widths.push({ c: cPos, w: 12 }); }
    if (map.sous < 0) { cells.push({ r: doc.hr, c: cSous, v: 'Sous-position tarifaire', t: 's', head: true }); widths.push({ c: cSous, w: 16 }); }
  }
  let lignes = 0, laissees = 0;
  for (const L of allLines(M)) {
    if (!L.code || !ok.has(L.s)) { laissees++; continue; }
    if (L.by === 'fichier') continue; // code déjà présent dans le fichier : cellule laissée telle quelle
    const r = doc.rn[L.i];
    if (cPos >= 0) cells.push({ r, c: cPos, v: posOf(L.code), t: map.pos >= 0 ? 'auto' : reg.export.posNum ? 'n' : 's' });
    cells.push({ r, c: cSous, v: fmtSous(L.code, fmt), t: map.sous >= 0 ? 'auto' : 's' });
    lignes++;
  }
  const out = await patchXlsx(bytes, { sheetName: doc.sheet, cells, widths, headerRow: doc.hr || 0 });
  return { bytes: out.bytes, lignes, laissees, colonnesAjoutees: added };
}

// classeur neuf à partir d'un tableau de tableaux
function book(sheets) {
  const wb = XLSX.utils.book_new();
  for (const { name, aoa, widths, filter = true } of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    if (widths) ws['!cols'] = widths.map(w => ({ wch: w }));
    if (filter && aoa.length > 1) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 1, c: aoa[0].length - 1 } }) };
    XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
  }
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true }));
}

// ---- 2. toutes les colonnes d'origine + le classement et les taxes
export function exportEnriched(M, reg) {
  const doc = M.doc, ab = M.E.D.ab, fmt = reg.export.format;
  const extra = ['Position tarifaire', 'Sous-position tarifaire', 'Libellé du tarif', 'U.Q.N', 'D.D', 'T.V.A', 'Autres taxes', 'Formalités', 'Statut', 'Origine du code'];
  const aoa = [[...doc.head, ...extra]];
  const L = new Map(allLines(M).map(x => [x.i, x]));
  doc.rows.forEach((row, i) => {
    const x = L.get(i);
    const r = x?.r;
    aoa.push([...row, ...(x ? [
      x.code ? posOf(x.code) : '', x.code ? fmtSous(x.code, fmt) : '', r ? M.E.full(r).slice(-1)[0] : '', r?.[3] || '',
      r ? rateLabel(r[5]) : '', r ? rateLabel(r[6]) : '', r ? otherTaxes(r, ab).map(t => t.k + (t.p ? ` ${t.p} %` : '')).join(', ') : '',
      r ? formalities(r, ab).map(f => f.k).join(', ') : '', SN[x.s], BY[x.by] || '',
    ] : extra.map(() => ''))]);
  });
  return book([{ name: 'Liste classée', aoa, widths: [...doc.head.map((h, j) => j === doc.map.desc ? 48 : Math.min(28, Math.max(10, String(h).length + 2))), 10, 16, 48, 8, 8, 8, 18, 18, 13, 18] }]);
}

// ---- 3. synthèse par sous-position, telle qu'elle se saisit sur la plateforme
export function exportSynthese(M, reg) {
  const S = synthese(M, reg.valeurs), fmt = reg.export.format, ab = M.E.D.ab;
  const aoa = [['Position', 'Sous-position', 'Libellé du tarif', 'U.Q.N', 'Quantité totale', 'Unités de la liste', 'Lignes', 'Valeur (DA)', 'D.D', 'T.V.A', 'Autres taxes', 'Formalités', 'Exemples de désignations']];
  for (const g of S) aoa.push([
    posOf(g.code), fmtSous(g.code, fmt), M.E.full(g.r).slice(-1)[0], g.r[3], g.qtyOk ? g.qty : g.qty || '', [...g.units].join(', '), g.n,
    g.manque.size ? `taux ${[...g.manque].join(', ')} à saisir` : Object.keys(g.val).length ? Math.round(g.dzd) : '', rateLabel(g.r[5]), rateLabel(g.r[6]),
    otherTaxes(g.r, ab).map(t => t.k + (t.p ? ` ${t.p} %` : '')).join(', '), formalities(g.r, ab).map(f => f.k).join(', '), [...g.desig].slice(0, 4).join(' | '),
  ]);
  return book([{ name: 'Synthèse PPI', aoa, widths: [9, 15, 50, 7, 14, 14, 7, 16, 7, 7, 16, 16, 60] }]);
}

// ---- estimation des droits : par article, par sous-position, hypothèses
export function exportDroits(M, reg) {
  const v = reg.valeurs, D = droitsListe(M, v), daps = D.daps > 0, fmt = reg.export.format, r0 = x => Math.round(x || 0);
  const A = [['Ligne', 'Désignation', 'Sous-position', 'Valeur (DA)', 'Valeur en douane (DA)', 'D.D', 'Montant DD (DA)', 'TVA', 'Montant TVA (DA)', ...(daps ? ['DAPS (DA)'] : []), 'Total (DA)']];
  for (const x of D.detail) A.push([x.rn, x.desc, fmtSous(x.code, fmt), r0(x.dzd), r0(x.d.base), rateLabel(x.r[5]), r0(x.d.dd), rateLabel(x.r[6]), r0(x.d.tva), ...(daps ? [r0(x.d.daps)] : []), r0(x.d.total)]);
  A.push(['', 'TOTAL', '', r0(D.valeur), r0(D.base), '', r0(D.dd), '', r0(D.tva), ...(daps ? [r0(D.daps)] : []), r0(D.total)]);
  const B = [['Sous-position', 'Libellé du tarif', 'Articles', 'Valeur (DA)', 'Valeur en douane (DA)', 'D.D', 'Montant DD (DA)', 'TVA', 'Montant TVA (DA)', ...(daps ? ['DAPS (DA)'] : []), 'Total (DA)']];
  for (const p of [...D.parCode.values()].sort((a, b) => a.code.localeCompare(b.code))) B.push([fmtSous(p.code, fmt), M.E.full(p.r).slice(-1)[0], p.n, r0(p.valeur), r0(p.base), rateLabel(p.r[5]), r0(p.dd), rateLabel(p.r[6]), r0(p.tva), ...(daps ? [r0(p.daps)] : []), r0(p.total)]);
  B.push(['TOTAL', '', D.lignes, r0(D.valeur), r0(D.base), '', r0(D.dd), '', r0(D.tva), ...(daps ? [r0(D.daps)] : []), r0(D.total)]);
  const H = [['Estimation des droits et taxes', M.doc.nom], ['Édité le', new Date().toLocaleDateString('fr-FR')], [], ['Fret (%)', +v.fret || 0], ['Assurance (%)', +v.assurance || 0],
    ...Object.entries(v.taux || {}).filter(([c, t]) => t > 0 && D.detail.some(x => x.cur === c)).map(([c, t]) => [`1 ${c} en dinars`, t]), [],
    ['Valeur des articles (DA)', r0(D.valeur)], ['Valeur en douane (DA)', r0(D.base)], ['Droits de douane (DA)', r0(D.dd)], ...(daps ? [['DAPS (DA)', r0(D.daps)]] : []), ['TVA (DA)', r0(D.tva)], ['Total à payer (DA)', r0(D.total)], [],
    ['Articles chiffrés', D.lignes], ['Lignes sans valeur', D.sansValeur], ['Lignes sans code', D.sansCode], ...(D.sansTaux.size ? [['Devises sans taux', [...D.sansTaux].join(', ')]] : []), [],
    ['Estimation indicative établie à partir des taux du tarif douanier.']];
  return book([
    { name: 'Par article', aoa: A, widths: [7, 48, 14, 14, 16, 7, 14, 7, 14, ...(daps ? [12] : []), 14], filter: false },
    { name: 'Par sous-position', aoa: B, widths: [14, 50, 9, 14, 16, 7, 14, 7, 14, ...(daps ? [12] : []), 14], filter: false },
    { name: 'Hypothèses et totaux', aoa: H, widths: [30, 22], filter: false },
  ]);
}

// ---- 4. rapport imprimable (PDF), autonome : pas de script, styles intégrés
const E = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nf = (v, d = 0) => v == null ? '' : new Intl.NumberFormat('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d }).format(v).replace(/ /g, ' ');
export function reportHTML(M, reg, produit) {
  const doc = M.doc, C = M.counts(), Sy = synthese(M, reg.valeurs), Dr = droitsListe(M, reg.valeurs), Co = controles(M), ab = M.E.D.ab;
  const ent = reg.entreprise, total = Object.values(C).reduce((a, b) => a + b, 0), today = new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' });
  const sc = { V: '#0f9d4a', C: '#257de0', K: '#e19a00', P: '#ec7a45', N: '#dc3c3d' };
  const F = new Map();
  for (const g of Sy) for (const f of formalities(g.r, ab)) (F.get(f.k) || F.set(f.k, { t: f.t, c: [] }).get(f.k)).c.push(g.code);
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${E(doc.nom)}</title><style>
  *{box-sizing:border-box}body{font:10.5px/1.45 'Segoe UI',Inter,Arial,sans-serif;color:#0c1322;margin:0}
  h1{font-size:20px;margin:0 0 2px;letter-spacing:-.02em}h2{font-size:13px;margin:22px 0 8px;padding-bottom:5px;border-bottom:2px solid #2a5bd7}
  .top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1px solid #e6e8ec;padding-bottom:12px}
  .mu{color:#4a5568}.fa{color:#8a94a6}.k{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:14px}
  .k div{border:1px solid #e6e8ec;border-radius:8px;padding:8px 10px}.k b{display:block;font-size:17px;margin-top:2px}
  table{width:100%;border-collapse:collapse;margin-top:4px}th{text-align:left;background:#f5f6f8;font-size:9.5px;text-transform:uppercase;letter-spacing:.03em;color:#4a5568}
  th,td{padding:5px 6px;border-bottom:1px solid #e6e8ec;vertical-align:top}tr{page-break-inside:avoid}.r{text-align:right}.c{font-family:Consolas,monospace;white-space:nowrap}
  .bar{display:flex;height:8px;border-radius:9px;overflow:hidden;margin-top:10px;gap:2px}.lg{display:flex;gap:14px;margin-top:6px;color:#4a5568}
  .lg i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px}.st{font-weight:600}
  .note{margin-top:18px;padding:10px 12px;background:#fff7e6;border:1px solid #ffe7b3;border-radius:8px;color:#8a5a00}
  .iss{padding:6px 0;border-bottom:1px dashed #e6e8ec}.iss b{margin-right:6px}
  </style></head><body>
  <div class="top"><div><div class="fa">Programme prévisionnel d’importation</div><h1>${E(doc.nom)}</h1>
  <div class="mu">${E(ent.nom || '')}${ent.nif ? ` · NIF ${E(ent.nif)}` : ''}${ent.rc ? ` · RC ${E(ent.rc)}` : ''}</div>
  ${doc.periode ? `<div class="mu">Période : ${E(doc.periode)}</div>` : ''}</div>
  <div class="mu" style="text-align:right">Édité le ${today}<br>${E(produit?.nom || '')} · ${E(produit?.tarifEdition || '')}<br>Fichier : ${E(doc.fichier || '')}</div></div>
  <div class="k"><div>Lignes<b>${nf(total)}</b></div><div>Sous-positions<b>${nf(Sy.length)}</b></div><div>Prêtes au dépôt<b>${Co.score} %</b></div>
  <div>Droits et taxes estimés<b>${Dr.lignes ? nf(Dr.total) + ' DA' : '—'}</b></div></div>
  <div class="bar">${Object.entries(C).filter(([, n]) => n).map(([s, n]) => `<i style="flex:${n};background:${sc[s]}"></i>`).join('')}</div>
  <div class="lg">${Object.entries(C).map(([s, n]) => `<span><i style="background:${sc[s]}"></i>${SN[s]} <b>${nf(n)}</b></span>`).join('')}</div>
  <h2>Synthèse par sous-position</h2><table><thead><tr><th>Sous-position</th><th>Libellé du tarif</th><th class="r">Lignes</th><th class="r">Quantité</th><th>U.Q.N</th><th class="r">D.D</th><th class="r">TVA</th><th>Formalités</th></tr></thead><tbody>
  ${Sy.map(g => `<tr><td class="c">${digitsOf(g.code)}</td><td>${E(M.E.full(g.r).slice(-2).join(' › '))}</td><td class="r">${g.n}</td><td class="r">${g.qty ? nf(g.qty, 2) : ''}</td><td>${E(g.r[3])}</td><td class="r">${E(rateLabel(g.r[5]))}</td><td class="r">${E(rateLabel(g.r[6]))}</td><td>${E(formalities(g.r, ab).map(f => f.k).join(', '))}</td></tr>`).join('')}
  </tbody></table>
  ${Dr.lignes ? `<h2>Droits et taxes estimés (en dinars)</h2><table><tbody>
  <tr><td>Valeur en douane estimée (CAF${reg.valeurs.fret ? `, fret ${nf(reg.valeurs.fret, 1)} %` : ''}${reg.valeurs.assurance ? `, assurance ${nf(reg.valeurs.assurance, 1)} %` : ''})</td><td class="r">${nf(Dr.base)} DA</td></tr>
  <tr><td>Droits de douane</td><td class="r">${nf(Dr.dd)} DA</td></tr>${Dr.daps ? `<tr><td>DAPS</td><td class="r">${nf(Dr.daps)} DA</td></tr>` : ''}
  <tr><td>TVA</td><td class="r">${nf(Dr.tva)} DA</td></tr><tr><td><b>Total estimé</b></td><td class="r"><b>${nf(Dr.total)} DA</b></td></tr></tbody></table>
  ${Dr.sansValeur || Dr.sansTaux.size ? `<p class="fa">Non comptées : ${Dr.sansValeur ? `${Dr.sansValeur} ligne(s) sans valeur` : ''}${Dr.sansTaux.size ? ` ; devises sans taux de change : ${E([...Dr.sansTaux].join(', '))}` : ''}.</p>` : ''}` : ''}
  ${F.size ? `<h2>Formalités à prévoir</h2><table><tbody>${[...F].map(([k, f]) => `<tr><td class="c"><b>${E(k)}</b></td><td>${E(f.t)}</td><td class="r">${f.c.length} sous-position(s)</td></tr>`).join('')}</tbody></table>` : ''}
  ${Co.issues.filter(x => x.niveau !== 'info').length ? `<h2>Points à vérifier</h2>${Co.issues.filter(x => x.niveau !== 'info').map(x => `<div class="iss"><b>${E(x.titre)}</b><span class="mu">${E(x.texte)}</span></div>`).join('')}` : ''}
  <h2>Détail des lignes</h2><table><thead><tr><th>Ligne</th><th>Désignation</th><th class="r">Qté</th><th>Unité</th><th>Sous-position</th><th class="r">D.D</th><th>Statut</th></tr></thead><tbody>
  ${allLines(M).map(x => `<tr><td class="fa">${x.rn}</td><td>${E(x.desc)}${x.ext ? `<div class="fa">${E(x.ext)}</div>` : ''}</td><td class="r">${x.qty != null ? nf(x.qty, 2) : ''}</td><td>${E(x.unit)}</td><td class="c">${digitsOf(x.code)}</td><td class="r">${x.r ? E(rateLabel(x.r[5])) : ''}</td><td class="st" style="color:${sc[x.s]}">${SN[x.s]}</td></tr>`).join('')}
  </tbody></table>
  <div class="note">Les codes proposés et les montants de droits sont indicatifs. Ils doivent être confirmés par votre transitaire ou par les services des douanes avant toute déclaration.</div>
  </body></html>`;
}
