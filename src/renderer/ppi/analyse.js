// Lecture d'une liste classée : lignes, synthèse par sous-position, contrôles avant dépôt du PPI.
import { duties, toDZD, formalities, dapsOf } from './duties.js';

export const digitsOf = c => String(c || '').replace(/\D/g, '');
export const posOf = c => digitsOf(c).slice(0, 4);

const UQN = [[/^(kg|kgs|kilo|kilos|kilogrammes?)$/, 'kg'], [/^(t|tonnes?|tns?)$/, 't'], [/^(u|un|unit|units|unites?|pcs?|pieces?|ea|nbre|nb|ens|ensembles?|sets?|jeux?|paires?|pr|ft|forfait)$/, 'U'],
  [/^(m2|m²|metres? carres?)$/, 'm2'], [/^(m3|m³|metres? cubes?)$/, 'm3'], [/^(l|lt|litres?|liters?)$/, 'l'], [/^(m|ml|metres?|meters?|mtr)$/, 'm']];
export function unitKind(u) {
  const s = String(u || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[.]/g, '').trim();
  if (!s) return '';
  for (const [re, k] of UQN) if (re.test(s)) return k;
  return '?';
}
const uqnKind = q => /^kg$/i.test(q) ? 'kg' : /^(\d*U|U \(.*\)|1000 U)$/i.test(q) ? 'U' : /^m2$/i.test(q) ? 'm2' : /^m3$/i.test(q) ? 'm3' : /^l$/i.test(q) ? 'l' : /^m$/i.test(q) ? 'm' : '';

export function lineData(M, i) {
  const o = M.sol(i), s = M.stt(o), c = o.c || '', r = c ? M.E.at(c) : null;
  return { i, rn: M.doc.rn?.[i] || i + 1, desc: M.desc(i), ext: M.ex2(i), code: c, r, s, by: o.g.by, qty: M.qty(i), unit: M.unit(i), value: M.value(i), cur: M.cur(i), origin: M.origin(i), supplier: M.supplier(i) };
}
export const allLines = M => M.idx().map(i => lineData(M, i));

// regroupement par sous-position : c'est ainsi que le programme est saisi et contrôlé
export function synthese(M, opts = {}) {
  const G = new Map(), ab = M.E.D.ab;
  for (const L of allLines(M)) {
    if (!L.code) continue;
    let g = G.get(L.code);
    if (!g) G.set(L.code, g = { code: L.code, r: L.r, n: 0, desig: new Set(), qty: 0, qtyOk: true, units: new Set(), val: {}, dzd: 0, dzdOk: true, manque: new Set(), st: { V: 0, C: 0, K: 0 }, droits: 0 });
    g.n++; g.desig.add(L.desc); g.st[L.s] = (g.st[L.s] || 0) + 1;
    if (L.qty != null) g.qty += L.qty; else g.qtyOk = false;
    if (L.unit) g.units.add(L.unit);
    if (L.value != null) {
      g.val[L.cur] = (g.val[L.cur] || 0) + L.value;
      const z = toDZD(L.value, L.cur, opts.taux);
      if (z == null) { g.dzdOk = false; g.manque.add(L.cur); } else { g.dzd += z; g.droits += duties(L.r, z, opts, ab)?.total || 0; }
    } else g.dzdOk = false;
  }
  return [...G.values()].sort((a, b) => a.code.localeCompare(b.code));
}

// totaux de droits estimés pour toute la liste, en dinars quand les taux de change sont connus ;
// detail : une entrée par article chiffré, parCode : cumul par sous-position
export function droitsListe(M, opts = {}) {
  const ab = M.E.D.ab, out = { base: 0, dd: 0, daps: 0, tva: 0, total: 0, valeur: 0, lignes: 0, sansValeur: 0, sansCode: 0, sansTaux: new Set(), autres: new Map(), parCode: new Map(), detail: [] };
  for (const L of allLines(M)) {
    if (!L.r) { out.sansCode++; continue; }
    if (L.value == null) { out.sansValeur++; continue; }
    const z = toDZD(L.value, L.cur, opts.taux);
    if (z == null) { out.sansTaux.add(L.cur); continue; }
    const d = duties(L.r, z, opts, ab);
    out.valeur += z; out.base += d.base; out.dd += d.dd; out.daps += d.daps; out.tva += d.tva; out.total += d.total; out.lignes++;
    for (const a of d.autres) out.autres.set(a.k, a.t);
    out.detail.push({ ...L, dzd: z, d });
    const p = out.parCode.get(L.code) || { code: L.code, r: L.r, n: 0, valeur: 0, base: 0, total: 0, dd: 0, daps: 0, tva: 0 };
    p.n++; p.valeur += z; p.base += d.base; p.total += d.total; p.dd += d.dd; p.daps += d.daps; p.tva += d.tva;
    out.parCode.set(L.code, p);
  }
  return out;
}

// statistiques d'un fichier : statuts, origine des codes, chapitres, valeurs
export const ORIGINES = [['fichier', 'Repris de votre fichier'], ['appris', 'Appris de vos choix'], ['dico', 'Trouvé automatiquement'], ['proche', 'Famille la plus proche'],
  ['reponse', 'Déduit de vos réponses'], ['vous', 'Validé par vous'], ['analyse', 'Assistant IA'], ['question', 'En attente de votre réponse'], ['aucun', 'Sans code']];
export function statsListe(M, taux = {}) {
  const L = allLines(M), C = { V: 0, C: 0, K: 0, P: 0, N: 0 }, by = {}, ch = new Map(), val = {}, codes = new Set(), pos = new Set(), sansTaux = new Set();
  let valeurDA = 0, avecValeur = 0;
  for (const x of L) {
    C[x.s]++;
    const k = x.code ? (x.by in BYN ? x.by : 'dico') : x.s === 'P' ? 'question' : 'aucun';
    by[k] = (by[k] || 0) + 1;
    if (x.code) { codes.add(x.code); pos.add(posOf(x.code)); const c = x.code.slice(0, 2); ch.set(c, (ch.get(c) || 0) + 1); }
    if (x.value != null) {
      avecValeur++; val[x.cur || 'DZD'] = (val[x.cur || 'DZD'] || 0) + x.value;
      const z = toDZD(x.value, x.cur, taux);
      if (z == null) sansTaux.add(x.cur); else valeurDA += z;
    }
  }
  const total = L.length, ready = C.V + C.C;
  return { total, C, ready, pct: total ? Math.round(ready / total * 100) : 0, verifier: C.K + C.P, sansCode: C.N, sous: codes.size, positions: pos.size,
    origines: ORIGINES.map(([k, t]) => ({ k, t, n: by[k] || 0 })).filter(x => x.n), chapitres: [...ch].sort((a, b) => b[1] - a[1]), valeurs: val, valeurDA, avecValeur, sansTaux };
}
const BYN = Object.fromEntries(ORIGINES);

// contrôles : erreur (bloquant), alerte (à vérifier), info (à préparer)
export function controles(M) {
  const L = allLines(M), out = [], ab = M.E.D.ab, map = M.doc.map;
  const by = s => L.filter(x => x.s === s);
  const add = (niveau, titre, texte, lignes = [], action) => out.push({ niveau, titre, texte, lignes: lignes.map(x => x.i ?? x), action });
  const N = by('N'), P = by('P'), K = by('K');
  if (N.length) add('erreur', `${N.length} ligne${N.length > 1 ? 's' : ''} sans code`, 'Aucune sous-position n’a pu être proposée. Décrivez mieux la marchandise ou saisissez le code.', N, 'N');
  if (P.length) add('erreur', `${P.length} ligne${P.length > 1 ? 's' : ''} à préciser`, 'Une question reste ouverte (puissance, matière, usage…) : répondez-y pour obtenir la sous-position exacte.', P, 'P');
  if (K.length) add('alerte', `${K.length} ligne${K.length > 1 ? 's' : ''} à confirmer`, 'Un code est proposé mais mérite votre confirmation avant le dépôt.', K, 'K');
  if (M.doc.fileUnknown?.length) add('erreur', `${M.doc.fileUnknown.length} code${M.doc.fileUnknown.length > 1 ? 's' : ''} du fichier inexistant${M.doc.fileUnknown.length > 1 ? 's' : ''} dans le tarif`, 'Le code indiqué dans votre fichier n’existe pas dans l’édition du tarif utilisée : un nouveau code a été proposé.', M.doc.fileUnknown.filter(i => M.ide(i)));
  // une même désignation, plusieurs codes
  const D = new Map();
  for (const x of L) if (x.code) { const k = M.nd(x.i); (D.get(k) || D.set(k, new Map()).get(k)).set(x.code, [...(D.get(k).get(x.code) || []), x]); }
  const inc = [...D.values()].filter(m => m.size > 1);
  if (inc.length) add('alerte', `${inc.length} désignation${inc.length > 1 ? 's' : ''} classée${inc.length > 1 ? 's' : ''} sous plusieurs codes`, 'Une même désignation porte des codes différents : vérifiez que les caractéristiques justifient l’écart.', inc.flatMap(m => [...m.values()].flat()));
  if (map.qte >= 0) {
    const q = L.filter(x => x.qty == null || x.qty <= 0);
    if (q.length) add('alerte', `${q.length} ligne${q.length > 1 ? 's' : ''} sans quantité`, 'Le programme prévisionnel exige une quantité pour chaque article.', q);
  } else add('alerte', 'Aucune colonne de quantité', 'Indiquez la colonne des quantités dans « Colonnes du fichier » : le PPI exige une quantité par article.');
  if (map.valeur < 0 && map.pu < 0) add('info', 'Aucune colonne de valeur', 'Sans valeur, les droits et la valeur totale du programme ne peuvent pas être estimés.');
  else {
    const v = L.filter(x => x.value == null);
    if (v.length) add('info', `${v.length} ligne${v.length > 1 ? 's' : ''} sans valeur`, 'La valeur est utile pour estimer les droits et la valeur du programme.', v);
  }
  // unité de la liste différente de l'unité de quantité normalisée du tarif
  const U = L.filter(x => x.r && x.unit && unitKind(x.unit) !== '?' && uqnKind(x.r[3]) && unitKind(x.unit) !== uqnKind(x.r[3]));
  if (U.length) add('info', `${U.length} ligne${U.length > 1 ? 's' : ''} dont l’unité diffère de l’U.Q.N`, 'Le tarif attend la quantité dans une autre unité (par exemple en kg plutôt qu’en pièces) : prévoyez la conversion lors de la saisie.', U);
  const daps = L.filter(x => x.r && dapsOf(x.r, ab));
  if (daps.length) add('alerte', `${daps.length} ligne${daps.length > 1 ? 's' : ''} soumise${daps.length > 1 ? 's' : ''} au DAPS`, 'Droit additionnel provisoire de sauvegarde de 30 % à 200 % : surcoût important, vérifiez l’opportunité de l’importation.', daps);
  const F = new Map();
  for (const x of L) if (x.r) for (const f of formalities(x.r, ab)) (F.get(f.k) || F.set(f.k, { ...f, l: [] }).get(f.k)).l.push(x);
  for (const f of [...F.values()].sort((a, b) => b.l.length - a.l.length)) add('info', `Formalité ${f.k} : ${f.l.length} ligne${f.l.length > 1 ? 's' : ''}`, f.t || 'Document à prévoir pour le dédouanement.', f.l);
  const vague = L.filter(x => x.desc.split(/\s+/).filter(w => w.length > 2).length < 2 && x.s !== 'V');
  if (vague.length) add('info', `${vague.length} désignation${vague.length > 1 ? 's' : ''} très courte${vague.length > 1 ? 's' : ''}`, 'Une désignation précise (matière, usage, caractéristiques) facilite le contrôle du programme.', vague);
  const ready = L.filter(x => x.s === 'V' || x.s === 'C').length;
  return { issues: out, score: L.length ? Math.round(ready / L.length * 100) : 0, total: L.length, ready };
}
