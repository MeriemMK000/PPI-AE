// Documents imprimables : estimation des droits, statistiques d'un fichier, tableau des fichiers.
// Chaque document est autonome (styles intégrés, aucun script) : il sert à l'impression directe et au PDF.
import { droitsListe, statsListe, controles, digitsOf } from './analyse.js';
import { rateLabel } from './duties.js';

const E = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nf = (v, d = 0) => v == null || Number.isNaN(+v) ? '' : new Intl.NumberFormat('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d }).format(v).replace(/[\u202f\u00a0]/g, ' ');
const dt = t => t && !Number.isNaN(new Date(t).getTime()) ? new Date(t).toLocaleDateString('fr-FR') : '—';
const today = () => new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' });
const SN = { V: 'Validée', C: 'Classée', K: 'À confirmer', P: 'À préciser', N: 'Sans code' };
const SC = { V: '#15925a', C: '#2f6fb5', K: '#d99a0b', P: '#e2703a', N: '#d4434a' };

const CSS = `
.pr{font:10px/1.45 'Segoe UI',Manrope,Arial,sans-serif;color:#1e2e3a}
.pr *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.pr h1{font-size:18px;margin:0 0 2px;letter-spacing:-.01em}
.pr h2{font-size:11.5px;margin:14px 0 6px;color:#08524c;text-transform:uppercase;letter-spacing:.04em}
.pr .top{display:flex;justify-content:space-between;gap:24px;border-bottom:2px solid #0f7c74;padding-bottom:8px}
.pr .mu{color:#4f6170}.pr .fa{color:#8494a1}
.pr .k{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:10px}
.pr .k.k5{grid-template-columns:repeat(5,1fr)}
.pr .k div{border:1px solid #d3dbe2;border-radius:6px;padding:6px 9px;color:#4f6170}
.pr .k b{display:block;font-size:15px;margin-top:2px;color:#1e2e3a}
.pr .k .tt{background:#eaf6f4;border-color:#a6d9d0}.pr .k .tt b{color:#08524c}
.pr .hyp{display:flex;flex-wrap:wrap;gap:6px 22px;margin-top:10px;padding:6px 9px;background:#f3f6f8;border-radius:6px}
.pr table{width:100%;border-collapse:collapse}
.pr thead{display:table-header-group}.pr tr{page-break-inside:avoid}
.pr th{text-align:left;background:#eef2f5;font-size:8.5px;text-transform:uppercase;letter-spacing:.03em;color:#4f6170;padding:5px}
.pr td{padding:4px 5px;border-bottom:1px solid #e2e8ed;vertical-align:top}
.pr .r{text-align:right;white-space:nowrap}.pr .c{font-family:Consolas,'IBM Plex Mono',monospace;white-space:nowrap}
.pr tfoot td{font-weight:700;border-top:2px solid #1e2e3a;border-bottom:0;background:#f3f6f8}
.pr .bar{display:flex;height:8px;border-radius:8px;overflow:hidden;gap:2px;margin-top:10px}
.pr .lg{display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:6px;color:#4f6170}
.pr .lg i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:5px}
.pr .two{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.pr .note{margin-top:12px;padding:7px 9px;border:1px solid #f8e2a8;background:#fff6e0;border-radius:6px;color:#7c5600}
.pr .sign{display:flex;gap:40px;margin-top:26px;color:#4f6170}.pr .sign div{flex:1;border-top:1px solid #b9c4cd;padding-top:5px}
`;

function head(titre, sous, produit, ent) {
  return `<div class="top"><div><div class="fa">${E(sous)}</div><h1>${E(titre)}</h1>
    <div class="mu">${E(ent?.nom || '')}${ent?.nif ? ` · NIF ${E(ent.nif)}` : ''}${ent?.rc ? ` · RC ${E(ent.rc)}` : ''}</div></div>
    <div class="mu" style="text-align:right">Édité le ${today()}<br>${E(produit?.nom || '')}${produit?.tarifEdition ? ` · ${E(produit.tarifEdition)}` : ''}</div></div>`;
}
const page = (size, body) => ({ css: `@page{size:A4 ${size};margin:10mm 10mm 12mm}` + CSS, body: `<div class="pr">${body}</div>` });
export const fullHTML = (title, d) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${E(title)}</title><style>${d.css}</style></head><body style="margin:0">${d.body}</body></html>`;

// ---- estimation des droits et taxes : par article ou par sous-position
export function estimationDoc(M, reg, produit, mode = 'article') {
  const v = reg.valeurs, D = droitsListe(M, v), doc = M.doc, daps = D.daps > 0;
  const taux = Object.entries(v.taux || {}).filter(([c, t]) => t > 0 && D.detail.some(x => x.cur === c));
  const hyp = [`Fret : ${nf(v.fret, 2)} %`, `Assurance : ${nf(v.assurance, 2)} %`, ...taux.map(([c, t]) => `1 ${c} = ${nf(t, 2)} DA`)];
  const cols = daps ? 11 : 10;
  let table;
  if (mode === 'code') {
    const P = [...D.parCode.values()].sort((a, b) => a.code.localeCompare(b.code));
    table = `<table><thead><tr><th>Sous-position</th><th>Libellé du tarif</th><th class="r">Articles</th><th class="r">Valeur (DA)</th><th class="r">Valeur en douane (DA)</th><th class="r">D.D</th><th class="r">Montant DD</th><th class="r">TVA</th><th class="r">Montant TVA</th>${daps ? '<th class="r">DAPS</th>' : ''}<th class="r">Total (DA)</th></tr></thead><tbody>
    ${P.map(p => `<tr><td class="c">${digitsOf(p.code)}</td><td>${E(M.E.full(p.r).slice(-1)[0])}</td><td class="r">${p.n}</td><td class="r">${nf(p.valeur)}</td><td class="r">${nf(p.base)}</td><td class="r">${E(rateLabel(p.r[5]))}</td><td class="r">${nf(p.dd)}</td><td class="r">${E(rateLabel(p.r[6]))}</td><td class="r">${nf(p.tva)}</td>${daps ? `<td class="r">${p.daps ? nf(p.daps) : ''}</td>` : ''}<td class="r"><b>${nf(p.total)}</b></td></tr>`).join('')}
    </tbody><tfoot><tr><td colspan="3">Total</td><td class="r">${nf(D.valeur)}</td><td class="r">${nf(D.base)}</td><td></td><td class="r">${nf(D.dd)}</td><td></td><td class="r">${nf(D.tva)}</td>${daps ? `<td class="r">${nf(D.daps)}</td>` : ''}<td class="r">${nf(D.total)}</td></tr></tfoot></table>`;
  } else {
    table = `<table><thead><tr><th>Ligne</th><th>Désignation</th><th>Sous-position</th><th class="r">Valeur (DA)</th><th class="r">Valeur en douane (DA)</th><th class="r">D.D</th><th class="r">Montant DD</th><th class="r">TVA</th><th class="r">Montant TVA</th>${daps ? '<th class="r">DAPS</th>' : ''}<th class="r">Total (DA)</th></tr></thead><tbody>
    ${D.detail.map(x => `<tr><td class="fa">${x.rn}</td><td>${E(x.desc)}</td><td class="c">${digitsOf(x.code)}</td><td class="r">${nf(x.dzd)}</td><td class="r">${nf(x.d.base)}</td><td class="r">${E(rateLabel(x.r[5]))}</td><td class="r">${nf(x.d.dd)}</td><td class="r">${E(rateLabel(x.r[6]))}</td><td class="r">${nf(x.d.tva)}</td>${daps ? `<td class="r">${x.d.daps ? nf(x.d.daps) : ''}</td>` : ''}<td class="r"><b>${nf(x.d.total)}</b></td></tr>`).join('')}
    </tbody><tfoot><tr><td colspan="3">Total : ${D.lignes} article${D.lignes > 1 ? 's' : ''}</td><td class="r">${nf(D.valeur)}</td><td class="r">${nf(D.base)}</td><td></td><td class="r">${nf(D.dd)}</td><td></td><td class="r">${nf(D.tva)}</td>${daps ? `<td class="r">${nf(D.daps)}</td>` : ''}<td class="r">${nf(D.total)}</td></tr></tfoot></table>`;
  }
  const exclus = [D.sansValeur ? `${D.sansValeur} ligne(s) sans valeur` : '', D.sansCode ? `${D.sansCode} ligne(s) sans code` : '', D.sansTaux.size ? `devise(s) sans taux de change : ${[...D.sansTaux].join(', ')}` : ''].filter(Boolean);
  return page('landscape', `${head('Estimation des droits et taxes', `Liste « ${doc.nom} »${doc.periode ? ` · ${doc.periode}` : ''}`, produit, reg.entreprise)}
    <div class="k k5"><div>Valeur des articles<b>${nf(D.valeur)} DA</b></div><div>Valeur en douane (CAF)<b>${nf(D.base)} DA</b></div><div>Droits de douane (DD)<b>${nf(D.dd)} DA</b></div>
    <div>TVA${daps ? ' + DAPS' : ''}<b>${nf(D.tva + D.daps)} DA</b></div><div class="tt">Total à payer<b>${nf(D.total)} DA</b></div></div>
    <div class="hyp"><b>Hypothèses</b>${hyp.map(h => `<span>${E(h)}</span>`).join('')}<span class="fa">Valeur en douane = valeur × (1 + fret + assurance). TVA calculée sur la valeur en douane + DD${daps ? ' + DAPS' : ''}.</span></div>
    <h2>${mode === 'code' ? 'Détail par sous-position' : 'Détail par article'} (montants en dinars)</h2>
    ${D.lignes ? table : '<p class="mu">Aucun article chiffré : il faut une valeur et, pour les devises, un taux de change.</p>'}
    ${exclus.length ? `<p class="fa" style="margin-top:6px">Non comptés : ${E(exclus.join(' ; '))}.</p>` : ''}
    ${D.autres.size ? `<p class="fa">Taxes spécifiques non chiffrées à prévoir : ${E([...D.autres.keys()].join(', '))}.</p>` : ''}
    <div class="note">Estimation indicative établie à partir des taux du tarif douanier. Les montants définitifs sont fixés lors du dédouanement.</div>
    <div class="sign"><div>Établi par</div><div>Visa de la direction</div></div>`);
}

// ---- statistiques d'un fichier importé
export function statsDoc(M, reg, produit) {
  const doc = M.doc, St = statsListe(M, reg.valeurs.taux), Co = controles(M), D = droitsListe(M, reg.valeurs);
  const pct = n => St.total ? Math.round(n / St.total * 100) : 0;
  return page('portrait', `${head('Statistiques du fichier', `Liste « ${doc.nom} »${doc.periode ? ` · ${doc.periode}` : ''}`, produit, reg.entreprise)}
    <p class="mu" style="margin-top:6px">Fichier : ${E(doc.fichier || 'saisie directe')}${doc.sheet ? ` · feuille ${E(doc.sheet)}` : ''} · importé le ${dt(doc.cree)} · modifié le ${dt(doc.modifie)}</p>
    <div class="k k5"><div>Lignes<b>${nf(St.total)}</b></div><div class="tt">Prêtes au dépôt<b>${St.pct} %</b></div><div>À vérifier<b>${nf(St.verifier)}</b></div><div>Sans code<b>${nf(St.sansCode)}</b></div><div>Sous-positions<b>${nf(St.sous)}</b></div></div>
    <div class="bar">${Object.entries(St.C).filter(([, n]) => n).map(([s, n]) => `<i style="flex:${n};background:${SC[s]}"></i>`).join('')}</div>
    <div class="lg">${Object.entries(St.C).map(([s, n]) => `<span><i style="background:${SC[s]}"></i>${SN[s]} <b>${nf(n)}</b> (${pct(n)} %)</span>`).join('')}</div>
    <div class="two"><div><h2>Comment les codes ont été trouvés</h2><table><tbody>${St.origines.map(x => `<tr><td>${E(x.t)}</td><td class="r">${nf(x.n)}</td><td class="r fa">${pct(x.n)} %</td></tr>`).join('')}</tbody></table></div>
      <div><h2>Valeurs (en dinars)</h2><table><tbody>${St.avecValeur ? `<tr><td>Valeur totale</td><td class="r">${nf(St.valeurDA)} DA${St.sansTaux.size ? ` <span class="fa">(hors ${E([...St.sansTaux].join(', '))}, taux non saisi)</span>` : ''}</td></tr>` : '<tr><td class="fa">Aucune valeur dans le fichier</td><td></td></tr>'}
        <tr><td>Positions (4 chiffres)</td><td class="r">${nf(St.positions)}</td></tr><tr><td>Droits et taxes estimés</td><td class="r">${D.lignes ? nf(D.total) + ' DA' : '—'}</td></tr></tbody></table></div></div>
    <h2>Chapitres les plus présents</h2><table><thead><tr><th>Chapitre</th><th>Libellé</th><th class="r">Lignes</th><th class="r">Part</th></tr></thead><tbody>
    ${St.chapitres.slice(0, 12).map(([c, n]) => `<tr><td class="c">${c}</td><td>${E(M.E.D.ch[+c] || '')}</td><td class="r">${nf(n)}</td><td class="r">${pct(n)} %</td></tr>`).join('')}</tbody></table>
    ${Co.issues.length ? `<h2>Points à vérifier</h2><table><tbody>${Co.issues.map(x => `<tr><td style="width:34%"><b>${E(x.titre)}</b></td><td class="mu">${E(x.texte)}</td></tr>`).join('')}</tbody></table>` : ''}`);
}

// ---- tableau de tous les fichiers en traitement
export function fichiersDoc(L, reg, produit) {
  const T = { lignes: 0, V: 0, C: 0, K: 0, P: 0, N: 0 };
  for (const x of L) { T.lignes += x.lignes || 0; for (const s of 'VCKPN') T[s] += x.counts?.[s] || 0; }
  const pct = x => { const t = x.lignes || 0; return t ? Math.round(((x.counts?.V || 0) + (x.counts?.C || 0)) / t * 100) : 0; };
  return page('landscape', `${head('Statistiques par fichier', 'Fichiers importés et en traitement', produit, reg.entreprise)}
    <div class="k k5"><div>Fichiers<b>${nf(L.length)}</b></div><div>Lignes<b>${nf(T.lignes)}</b></div><div class="tt">Prêtes<b>${nf(T.V + T.C)}</b></div><div>À vérifier<b>${nf(T.K + T.P)}</b></div><div>Sans code<b>${nf(T.N)}</b></div></div>
    <h2>Détail par fichier</h2><table><thead><tr><th>Liste</th><th>Fichier</th><th>Période</th><th>Importé le</th><th class="r">Lignes</th><th class="r">Prêtes</th><th class="r">À vérifier</th><th class="r">Sans code</th><th class="r">Sous-positions</th><th class="r">Avancement</th><th>Modifié le</th></tr></thead><tbody>
    ${L.map(x => `<tr><td><b>${E(x.nom)}</b></td><td class="mu">${E(x.fichier || 'Saisie directe')}</td><td>${E(x.periode || '')}</td><td>${dt(x.cree)}</td><td class="r">${nf(x.lignes)}</td>
      <td class="r">${nf((x.counts?.V || 0) + (x.counts?.C || 0))}</td><td class="r">${nf((x.counts?.K || 0) + (x.counts?.P || 0))}</td><td class="r">${nf(x.counts?.N || 0)}</td><td class="r">${x.sous != null ? nf(x.sous) : ''}</td><td class="r"><b>${pct(x)} %</b></td><td>${dt(x.modifie)}</td></tr>`).join('')}
    </tbody><tfoot><tr><td colspan="4">Total</td><td class="r">${nf(T.lignes)}</td><td class="r">${nf(T.V + T.C)}</td><td class="r">${nf(T.K + T.P)}</td><td class="r">${nf(T.N)}</td><td></td><td class="r">${T.lignes ? Math.round((T.V + T.C) / T.lignes * 100) : 0} %</td><td></td></tr></tfoot></table>`);
}

// ---- simulation : une valeur, une à trois sous-positions comparées
export function simulationDoc({ res, valeur, devise, taux, v, E: T, produit, ent }) {
  const line = (t, f, b) => `<tr><td${b ? ' style="font-weight:700"' : ' class="mu"'}>${t}</td>${res.map(x => `<td class="r"${b ? ' style="font-weight:700;font-size:12px"' : ''}>${f(x)}</td>`).join('')}</tr>`;
  const da = n => n == null ? '—' : `${nf(n)} DA`;
  return page('portrait', `${head('Simulation des droits et taxes', 'Estimation pour une marchandise', produit, ent)}
    <div class="hyp"><b>Données</b><span>Valeur : ${res[0]?.d ? `${nf(res[0].d.base / (1 + (+v.fret || 0) / 100 + (+v.assurance || 0) / 100))} DA` : '—'}</span>${devise !== 'DZD' ? `<span>(${nf(valeur, 2)} ${E(devise)}, 1 ${E(devise)} = ${taux ? nf(taux, 2) + ' DA' : 'taux non saisi'})</span>` : ''}<span>Fret : ${nf(v.fret, 2)} %</span><span>Assurance : ${nf(v.assurance, 2)} %</span></div>
    <h2>Résultat (montants en dinars)</h2>
    <table><thead><tr><th></th>${res.map(x => `<th class="r c">${digitsOf(x.r[0])}</th>`).join('')}</tr></thead><tbody>
    ${line('Libellé du tarif', x => `<span style="white-space:normal">${E(T.full(x.r).slice(-1)[0])}</span>`)}
    ${line('Taux D.D / TVA', x => `${E(rateLabel(x.r[5]))} / ${E(rateLabel(x.r[6]))}`)}
    ${line('Valeur en douane (CAF)', x => da(x.d?.base))}
    ${line('Droit de douane (DD)', x => da(x.d?.dd))}
    ${line('DAPS', x => x.d?.daps ? da(x.d.daps) : '—')}
    ${line('TVA', x => da(x.d?.tva))}
    ${line('Total des droits et taxes', x => da(x.d?.total), true)}
    ${line('Coût rendu (valeur + taxes)', x => x.d ? da(x.d.base + x.d.total) : '—')}
    </tbody></table>
    <div class="note">Estimation indicative établie à partir des taux du tarif douanier. Les taxes spécifiques (TIC, D.P.E…) ne sont pas chiffrées.</div>
    <div class="sign"><div>Établi par</div><div>Visa de la direction</div></div>`);
}
