// État de l'interface, documents enregistrés dans le coffre chiffré et rendu groupé.
import { call } from './api.js';

export const S = {
  boot: { step: 'Démarrage…' },
  status: null,          // licence:status
  info: null,            // app:info
  E: null,               // moteur de classement
  T: null,               // tarif : { edition, date, notes }
  route: { name: 'accueil' },
  hist: [],
  docs: {},              // documents enregistrés
  open: {},              // listes ouvertes : id -> { doc, model, ui }
  ui: { palette: null, modal: null, drawer: null, menu: null, toasts: [], tip: null },
};

let queued = false, renderFn = null;
export const setRenderer = fn => { renderFn = fn; };
export function update() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; try { renderFn?.(); } catch (e) { console.error(e); } });
}
export const now = () => Date.now();

// ---- documents : lus une fois, écrits avec un léger délai (regroupe les écritures rapprochées)
export const DEFAULTS = {
  reglages: () => ({
    entreprise: { nom: '', nif: '', rc: '', adresse: '', activite: '', contact: '' },
    export: { format: 'chiffres', posNum: true, inclureK: false, colonnesSiAbsentes: true },
    valeurs: { devise: 'EUR', fret: 0, assurance: 0, taux: { EUR: 0, USD: 0, CNY: 0, GBP: 0, CHF: 0, TRY: 0, AED: 0, JPY: 0 }, tauxDate: '' },
    calendrier: { echeance: '', libelle: '' },
    securite: { verrou: 15 },
    ia: { cle: '', modele: 'claude-opus-5-5', actif: false },
    vue: { groupe: true, densite: 'normale' },
  }),
  bibliotheque: () => ({}),
  listes: () => [],
  favoris: () => ({}),
  journal: () => [],
  notesPerso: () => ({}),
};
const timers = new Map();
export async function loadDocs() {
  await Promise.all(Object.keys(DEFAULTS).map(async n => {
    const v = await call('store:get', { name: n, fallback: null });
    S.docs[n] = v == null ? DEFAULTS[n]() : n === 'reglages' ? merge(DEFAULTS.reglages(), v) : v;
  }));
}
function merge(a, b) {
  for (const k of Object.keys(b || {})) a[k] = a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) && typeof b[k] === 'object' ? merge(a[k], b[k]) : b[k];
  return a;
}
export function saveDoc(name, delay = 350) {
  clearTimeout(timers.get(name));
  timers.set(name, setTimeout(() => flushDoc(name), delay));
}
export async function flushDoc(name) {
  clearTimeout(timers.get(name));
  timers.delete(name);
  try { await call('store:set', { name, value: S.docs[name] }); }
  catch (e) { console.error('Enregistrement impossible', name, e); }
}
export async function flushAll() { await Promise.all([...timers.keys()].map(flushDoc)); }

export function journal(type, text, extra = {}) {
  const J = S.docs.journal || (S.docs.journal = []);
  J.unshift({ t: now(), type, text, ...extra });
  if (J.length > 400) J.length = 400;
  saveDoc('journal', 1500);
}

// ---- navigation
export function go(name, params = {}) {
  const r = { name, ...params };
  if (JSON.stringify(r) === JSON.stringify(S.route)) return;
  S.hist.push(S.route);
  if (S.hist.length > 50) S.hist.shift();
  S.route = r;
  S.ui.menu = null;
  update();
  requestAnimationFrame(() => document.querySelector('.main')?.scrollTo(0, 0));
}
export function back() { const r = S.hist.pop(); if (r) { S.route = r; update(); } }

// ---- réglages pratiques
export const R = () => S.docs.reglages;
export const lib = {
  get ME() { return S.docs.bibliotheque; },
  changed() { S.E?.memoryChanged(); saveDoc('bibliotheque', 600); },
};
