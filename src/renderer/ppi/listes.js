// Listes PPI : création à partir d'un fichier, ouverture, enregistrement, index.
import { call } from '../api.js';
import { S, saveDoc, update, journal, lib } from '../state.js';
import { ListModel } from '../engine/lines.js';
import { uid } from '../ui/format.js';
import { droitsListe } from './analyse.js';
import { toDZD } from './duties.js';

export const index = () => S.docs.listes || [];
export const entry = id => index().find(x => x.id === id);

function summarize(o) {
  const M = o.M, C = M.counts(), doc = o.doc;
  const valeurs = {}, codes = new Set();
  for (const i of M.idx()) { const v = M.value(i); if (v != null) { const c = M.cur(i) || 'DZD'; valeurs[c] = (valeurs[c] || 0) + v; } const c = M.code(i); if (c) codes.add(c); }
  return { counts: C, lignes: M.idx().length, valeurs, sous: codes.size };
}
function writeIndex(o) {
  const L = index(), d = o.doc, s = summarize(o);
  const e = { id: d.id, nom: d.nom, fichier: d.fichier, ext: d.ext, periode: d.periode || '', cree: d.cree, modifie: d.modifie, original: !!d.original, exporte: d.exporte || null, ...s };
  const k = L.findIndex(x => x.id === d.id);
  if (k >= 0) { const { valeur, devise, ...old } = L[k]; L[k] = { ...old, ...e }; } else L.unshift(e);
  saveDoc('listes', 200);
}

export async function createList({ nom, fichier, ext, sheet, head, rows, rn, hr, c0, width, map, periode, devise, bytes }) {
  const id = uid(), t = Date.now();
  const doc = { v: 1, id, nom, fichier, ext, sheet, head, rows, rn, hr, c0, width, map, res: {}, periode: periode || '', devise: devise || 'EUR', cree: t, modifie: t, original: false, notes: '' };
  if (bytes && /^xls[xm]$/.test(ext)) { await call('fichier:put', { id, bytes }); doc.original = true; }
  const o = attach(doc);
  const fc = o.M.applyFileCodes();
  doc.fileUnknown = fc.inconnus;
  await saveList(o, true);
  journal('import', `Liste « ${nom} » importée : ${o.M.idx().length} lignes`, { id });
  return { o, fc };
}

function attach(doc) {
  const M = new ListModel(S.E, lib, doc);
  const o = S.open[doc.id] = { id: doc.id, doc, M, ui: { tab: 'classement', filtre: 'tout', q: '', groupe: S.docs.reglages?.vue?.groupe ?? true, sel: -1, chk: new Set(), sort: 'ordre' }, undo: [], timer: 0 };
  o.save = () => saveList(o);
  o.later = () => { clearTimeout(o.timer); o.timer = setTimeout(() => saveList(o), 700); };
  return o;
}

export async function openList(id) {
  if (S.open[id]) return S.open[id];
  const doc = await call('liste:get', { id });
  if (!doc) throw new Error('Liste introuvable.');
  const o = attach(doc);
  if (!entry(id)?.valeurs) writeIndex(o); // index d'une version antérieure : totaux recalculés
  return o;
}

export async function saveList(o, force) {
  clearTimeout(o.timer);
  if (!force && !o.M.dirty) return;
  o.M.dirty = false;
  o.doc.modifie = Date.now();
  const { res, ...rest } = o.doc;
  await call('liste:put', { id: o.id, doc: { ...rest, res: o.M.slimRes() } });
  writeIndex(o);
}

export async function deleteList(id) {
  await call('liste:delete', { id });
  delete S.open[id];
  S.docs.listes = index().filter(x => x.id !== id);
  saveDoc('listes', 0);
  update();
}

export async function renameList(id, nom) {
  const o = await openList(id);
  o.doc.nom = nom;
  o.M.dirty = true;
  await saveList(o);
  update();
}

export async function duplicateList(id) {
  const o = await openList(id);
  await saveList(o);
  const copy = JSON.parse(JSON.stringify({ ...o.doc, res: o.M.slimRes() }));
  copy.id = uid(); copy.nom = o.doc.nom + ' (copie)'; copy.cree = copy.modifie = Date.now(); copy.exporte = null;
  if (o.doc.original) { const b = await call('fichier:get', { id }); if (b) await call('fichier:put', { id: copy.id, bytes: b }); }
  const n = attach(copy);
  await saveList(n, true);
  return n;
}

// valeur d'une liste en dinars, avec les taux du moment ; null si un taux manque
export function valeurDA(x, taux = {}) {
  const V = x.valeurs || (x.valeur ? { [x.devise || 'DZD']: x.valeur } : {});
  let t = 0, manque = [];
  for (const [c, v] of Object.entries(V)) { const z = toDZD(v, c, taux); if (z == null) manque.push(c); else t += z; }
  return { da: Object.keys(V).length ? t : null, manque };
}
// valeur totale estimée en dinars pour le tableau de bord
export function listDuties(o) { return droitsListe(o.M, S.docs.reglages.valeurs); }

// annulation : un instantané avant chaque action de l'utilisateur
export function act(o, label, fn) {
  const snap = o.M.snapshot();
  const r = fn();
  o.undo.push({ snap, label });
  if (o.undo.length > 30) o.undo.shift();
  o.later();
  update();
  return r;
}
export function undo(o) {
  const u = o.undo.pop();
  if (!u) return null;
  o.M.restore(u.snap);
  o.later();
  update();
  return u.label;
}
