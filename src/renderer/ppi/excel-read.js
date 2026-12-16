// Lecture des fichiers importés : .xlsx, .xlsm, .xls, .csv.
// Détecte la ligne d'en-tête et le rôle de chaque colonne (désignation, quantité, unité, valeur, position…).
import * as XLSX from 'xlsx';

const nz = s => String(s ?? '').toLowerCase().replace(/œ/g, 'oe').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9%]+/g, ' ').trim();
const filled = r => r.filter(c => String(c ?? '').trim()).length;

export function readBook(bytes, name) {
  const ext = (String(name).match(/\.(\w+)$/)?.[1] || '').toLowerCase();
  let wb;
  if (ext === 'csv' || ext === 'txt') {
    let s = new TextDecoder('utf-8').decode(bytes);
    if (s.includes('�')) s = new TextDecoder('windows-1252').decode(bytes);
    wb = XLSX.read(s, { type: 'string', raw: true });
  } else {
    wb = XLSX.read(bytes, { type: 'array', cellDates: false, cellHTML: false, cellStyles: false });
  }
  return { wb, ext, sheets: wb.SheetNames.filter(n => wb.Sheets[n]?.['!ref']) };
}

// Colonnes utiles : au moins deux cellules remplies (écarte les en-têtes « Colonne123 » étendus jusqu'à XFD)
function usefulRange(ws) {
  const rg = XLSX.utils.decode_range(ws['!ref']), cnt = new Map();
  for (const k of Object.keys(ws)) {
    if (k[0] === '!') continue;
    const c = ws[k];
    if (c?.v == null || String(c.v).trim() === '') continue;
    if (c.f && (c.v === 0 || c.v === '')) continue; // totaux et formules vides étendus sur toute la largeur
    const a = XLSX.utils.decode_cell(k);
    cnt.set(a.c, (cnt.get(a.c) || 0) + 1);
  }
  const rows = rg.e.r - rg.s.r + 1;
  let maxC = rg.s.c;
  for (const [c, n] of cnt) if ((n >= 2 || rows <= 2) && c > maxC) maxC = c;
  return { s: { r: rg.s.r, c: rg.s.c }, e: { r: rg.e.r, c: Math.min(maxC, rg.e.c) } };
}

const KH = /design|libell|descri|article|produit|marchandise|intitul|denomin|item/;
export function readSheet(wb, sheet) {
  const ws = wb.Sheets[sheet];
  if (!ws?.['!ref']) return null;
  const range = usefulRange(ws);
  const raw = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true, range });
  const N0 = [], aoa = [];
  raw.forEach((r, i) => { if (filled(r)) { aoa.push(r); N0.push(range.s.r + i + 1); } });
  if (!aoa.length) return { head: [], rows: [], rn: [], hr: 0, c0: range.s.c, width: 0 };
  const w = Math.max(...aoa.map(r => r.length));
  const h = aoa.slice(0, 15).findIndex(r => r.some(c => KH.test(nz(c)) && nz(c).length < 45) && (w < 2 || filled(r) > 1));
  const head = Array.from({ length: w }, (_, j) => String((h >= 0 ? aoa[h][j] : '') ?? '').trim() || 'Colonne ' + XLSX.utils.encode_col(range.s.c + j));
  const rows = aoa.slice(h + 1).map(r => Array.from({ length: w }, (_, j) => r[j] ?? ''));
  return { head, rows, rn: N0.slice(h + 1), hr: h >= 0 ? N0[h] : 0, c0: range.s.c, width: w };
}

// ---- rôles des colonnes
export const ROLES = [
  ['desc', 'Désignation (marchandise)'], ['ext', 'Précision technique'], ['qte', 'Quantité'], ['unite', 'Unité'],
  ['pu', 'Prix unitaire'], ['valeur', 'Valeur totale'], ['devise', 'Devise'], ['origine', 'Pays d’origine'],
  ['fournisseur', 'Fournisseur'], ['pos', 'Position tarifaire (4 chiffres)'], ['sous', 'Sous-position (10 chiffres)'],
];
const textLen = (rows, j) => rows.slice(0, 120).reduce((a, r) => { const s = String(r[j] ?? ''); return a + (/[a-zà-ÿ]{3}/i.test(s) ? s.length : 0); }, 0);
const numShare = (rows, j) => {
  const v = rows.slice(0, 120).map(r => r[j]).filter(x => String(x ?? '').trim() !== '');
  return v.length ? v.filter(x => typeof x === 'number' || /^[\d\s.,]+$/.test(String(x))).length / v.length : 0;
};
const codeShare = (rows, j, len) => {
  const v = rows.slice(0, 200).map(r => String(r[j] ?? '').replace(/\D/g, '')).filter(Boolean);
  return v.length ? v.filter(x => len === 4 ? x.length === 4 || x.length === 3 : x.length >= 9 && x.length <= 10).length / v.length : 0;
};

export function guessRoles(head, rows) {
  const H = head.map(nz), map = { desc: -1, ext: [], qte: -1, unite: -1, pu: -1, valeur: -1, devise: -1, origine: -1, fournisseur: -1, pos: -1, sous: -1 };
  const used = new Set(), take = (k, j) => { if (j >= 0 && !used.has(j)) { map[k] = j; used.add(j); } };
  const find = (re, not) => H.findIndex((h, j) => !used.has(j) && re.test(h) && !(not && not.test(h)));
  // codes tarifaires
  take('sous', find(/sous ?position|sous ?pos|\bsp\b|code (sh|tarif|douan)|hs ?code|\bngp\b|nomenclature douan|position douaniere 10|code tarifaire/));
  take('pos', find(/^position( tarifaire| douaniere)?$|^pos(ition)? (sh|tarif)|^sh ?4|^chapitre sh/, /sous/));
  if (map.sous < 0) { const j = H.findIndex((_, k) => !used.has(k) && codeShare(rows, k, 10) > .6); take('sous', j); }
  // désignation : en-tête explicite, sinon la colonne au texte le plus long
  const L = H.map((_, j) => textLen(rows, j));
  const cands = H.map((h, j) => [j, /^(designation|libelle|description|denomination|intitule|article|produit|marchandise|item)\b/.test(h) && L[j] > 0 ? (h === 'designation' || h === 'description' ? 3 : /\d$/.test(h) ? 1 : 2) : 0]).filter(x => x[1]);
  cands.sort((a, b) => b[1] - a[1] || L[b[0]] - L[a[0]]);
  take('desc', cands.length ? cands[0][0] : L.indexOf(Math.max(...L)));
  for (const [j] of cands.slice(1)) used.add(j); // doublons de désignation écartés
  // quantités : la quantité demandée prime sur le besoin, le stock ou l'ajout
  const q = H.map((h, j) => [j, /\b(qte|quantite|qty|quantity|nbre|nombre)\b/.test(h) ? (/demand|commande|a importer|ppi|import/.test(h) ? 3 : /stock|besoin|rajout|ajout|livre|recu|reste/.test(h) ? 1 : 2) : 0]).filter(x => x[1] && !used.has(x[0]));
  q.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  if (q.length) take('qte', q[0][0]);
  take('unite', find(/^(unite|unit|u m|um|uqn|u q n|unite de mesure|conditionnement)$|^unite\b/));
  take('pu', find(/prix unit|\bp u\b|^pu\b|unit price|prix u\b|cout unit/));
  take('valeur', find(/valeur|montant|total|amount|value|prix total/, /unit|%/));
  if (map.pu < 0) take('pu', find(/^prix\b|^price\b|^tarif\b/, /total|%/));
  take('devise', find(/devise|monnaie|monnai|currency|\bcurr\b|\bdev\b/));
  // prix sans en-tête explicite : colonne numérique à décimales voisine de la devise
  if (map.pu < 0 && map.valeur < 0 && map.devise >= 0) {
    for (const j of [map.devise - 1, map.devise + 1]) {
      if (j < 0 || used.has(j) || numShare(rows, j) < .8) continue;
      if (rows.slice(0, 120).some(r => typeof r[j] === 'number' && !Number.isInteger(r[j]))) { take('pu', j); break; }
    }
  }
  take('origine', find(/origine|pays|country|provenance|made in/));
  take('fournisseur', find(/fournisseur|\bfrs\b|supplier|vendor|fabricant|marque/));
  // précisions techniques utiles au classement
  H.forEach((h, j) => {
    if (used.has(j) || !L[j]) return;
    if (/type|famille|categorie|caracteristique|specification|spec|detail|matiere|composition|usage|utilisation|technique|puissance|tension|capacite|dimension|modele|nature/.test(h) && !/reference|^ref/.test(h)) { map.ext.push(j); used.add(j); }
  });
  return map;
}

export const defaultName = file => String(file || 'Liste').replace(/\.\w+$/, '').replace(/[_]+/g, ' ').trim().slice(0, 60);
export { numShare };
