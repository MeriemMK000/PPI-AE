// Point d'entrée de l'interface : démarrage, coque (barre de titre, navigation), routage, verrouillage automatique.
import { html, render, nothing } from './ui/lit.js';
import { icon } from './ui/icons.js';
import { call } from './api.js';
import { S, update, setRenderer, go, loadDocs, flushAll, R } from './state.js';
import { createEngine } from './engine/core.js';
import { toastsView, modalView, drawerView, menuView, tipView, menu, fail, warn } from './ui/overlay.js';
import { authView, setOnReady } from './views/auth.js';
import { paletteView, openPalette } from './views/palette.js';
import { dashboardView } from './views/dashboard.js';
import { listsView, importView, listCount } from './views/lists.js';
import { workspaceView } from './views/workspace.js';
import { annuaireView } from './views/annuaire.js';
import { libraryView } from './views/library.js';
import { simulatorView } from './views/simulator.js';
import { settingsView } from './views/settings.js';
import { helpView } from './views/help.js';
import { n0, initials } from './ui/format.js';
import { cube, initFx, placeDock } from './ui/scene.js';

const ROUTES = {
  accueil: dashboardView, listes: listsView, import: importView, liste: workspaceView, annuaire: annuaireView,
  bibliotheque: libraryView, simulateur: simulatorView, parametres: settingsView, aide: helpView,
};
const NAV = [
  ['accueil', 'dashboard', 'Accueil', 'Accueil'], ['listes', 'lists', 'Listes', 'Listes PPI'], ['annuaire', 'book', 'Annuaire', 'Annuaire tarifaire'],
  ['bibliotheque', 'library', 'Bibliothèque', 'Bibliothèque'], ['simulateur', 'calculator', 'Simulateur', 'Simulateur de droits'],
];

// ---- démarrage : licence, puis tarif et documents
async function start() {
  try {
    S.info = await call('app:info');
    S.status = await call('licence:status');
  } catch (e) { S.status = { state: 'erreur', problem: String(e.message || e) }; }
  update();
  if (S.status.state === 'pret') await enter();
}
async function enter() {
  if (S.E) { S.boot = null; update(); return; }
  try {
    S.boot = { step: 'Ouverture du tarif chiffré…' }; update();
    const T = JSON.parse(await call('tarif:get'));
    S.boot = { step: 'Préparation de l’index de recherche…' }; update();
    await new Promise(r => setTimeout(r, 30));
    S.E = createEngine({ D: T.D, SEC: T.SEC, DICO: T.DICO, SYN: T.SYN });
    S.T = { edition: T.edition, date: T.date, notes: T.notes || {} };
    S.boot = { step: 'Chargement de vos listes…' }; update();
    await loadDocs();
    S.E.setMemory(S.docs.bibliotheque);
    S.boot = null;
    idle.reset();
  } catch (e) {
    S.boot = { step: 'Ouverture impossible', error: String(e.message || e) };
  }
  update();
}
setOnReady(enter);
export async function reloadTariff() { S.E = null; await enter(); }

// ---- verrouillage automatique après inactivité
const idle = {
  t: Date.now(),
  reset() { this.t = Date.now(); },
  async check() {
    const m = +R()?.securite?.verrou || 0;
    if (!m || S.status?.state !== 'pret' || S.boot) return;
    if (Date.now() - this.t > m * 60000) await lock();
  },
};
['mousemove', 'keydown', 'mousedown', 'wheel'].forEach(ev => addEventListener(ev, () => idle.reset(), { passive: true, capture: true }));
setInterval(() => idle.check(), 20000);
export async function lock() {
  await flushAll();
  for (const o of Object.values(S.open)) await o.save?.();
  await call('licence:logout');
  S.status = await call('licence:status');
  S.ui.modal = null; S.ui.drawer = null; S.ui.palette = null;
  update();
}
setInterval(async () => {
  if (S.status?.state !== 'pret') return;
  try {
    const st = await call('licence:status');
    if (st.state !== S.status.state) { S.status = st; update(); }
    else S.status = st;
  } catch { /* hors session */ }
}, 5 * 60000);

// ---- coque : dock sombre en haut, pastille qui glisse sous l'onglet actif
function licChip() {
  const l = S.status.licence, d = l?.joursRestants ?? 0;
  return html`<button class="lic-chip ${d <= 30 ? 'warn' : ''}" @click=${() => go('parametres', { sec: 'licence' })} title=${`${l.societe} · licence valable jusqu’au ${l.echeance.split('-').reverse().join('/')}`}>
    ${icon(d <= 30 ? 'alert' : 'shield', 's14')}<span>${d <= 30 ? `J-${n0(d)}` : `Licence ${l.echeance.slice(0, 4)}`}</span></button>`;
}
function userMenu(e) {
  const l = S.status.licence;
  menu(e, [
    { label: l.societe, sub: l.email, icon: 'building', run: () => go('parametres', { sec: 'entreprise' }) },
    '-',
    { label: 'Paramètres', icon: 'settings', run: () => go('parametres') },
    { label: 'Aide et raccourcis', icon: 'help', kbd: 'F1', run: () => go('aide') },
    { label: 'Verrouiller', icon: 'lock', kbd: 'Ctrl L', run: lock },
    '-',
    { label: S.info?.web ? 'Se déconnecter' : 'Quitter', icon: 'power', run: async () => { await flushAll(); for (const o of Object.values(S.open)) await o.save?.(); if (S.info?.web) lock(); else call('app:quit'); } },
  ]);
}
function dock() {
  const l = S.status.licence, r = S.route.name, lib = Object.values(S.docs.bibliotheque || {}).filter(x => x.c).length;
  const cur = n => n === r || (n === 'listes' && (r === 'liste' || r === 'import'));
  const count = n => n === 'listes' && listCount() ? html`<span class="count">${n0(listCount())}</span>` : n === 'bibliotheque' && lib ? html`<span class="count">${n0(lib)}</span>` : nothing;
  return html`<header class="dock">
    <div class="brand">${cube()}<span>${S.info?.nom || 'PPI Studio'}<small>${S.T?.edition || 'Tarif douanier'}</small></span></div>
    <nav class="dock-nav" aria-label="Navigation principale"><span class="dock-ind"></span>
      ${NAV.map(([n, ic, t, full]) => html`<button class="nav" title=${full} aria-current=${cur(n) ? 'page' : 'false'} @click=${() => go(n)} data-nav=${n}>${icon(ic, 's16')}<span class="lb">${t}</span>${count(n)}</button>`)}
    </nav>
    <span class="sp"></span>
    <button class="omni" @click=${() => openPalette()} data-test="omni">${icon('search', 's16')}<span>Code, marchandise, liste…</span><span class="kbd">Ctrl K</span></button>
    ${licChip()}
    <button class="nav iconnav" title="Paramètres" aria-current=${r === 'parametres' ? 'page' : 'false'} @click=${() => go('parametres')} data-nav="parametres">${icon('settings', 's16')}</button>
    <button class="nav iconnav" title="Aide" aria-current=${r === 'aide' ? 'page' : 'false'} @click=${() => go('aide')} data-nav="aide">${icon('help', 's16')}</button>
    <button class="avatar" title=${`${l.societe} · ${l.email}`} @click=${userMenu} data-test="avatar">${initials(l.societe)}</button>
  </header>`;
}
function splash() {
  const b = S.boot || { step: 'Démarrage…' };
  return html`<div class="splash"><div class="col" style="align-items:center;gap:18px;text-align:center">
    ${cube('lg')}
    ${b.error ? html`<h2>Ouverture impossible</h2><p style="max-width:460px">${b.error}</p><div class="row"><button class="btn" @click=${() => call('app:quit')}>Quitter</button><button class="btn ok" @click=${() => { S.boot = null; enter(); }}>Réessayer</button></div>`
      : html`<div class="bar"><i></i></div><p>${b.step}</p>`}
  </div></div>`;
}
function view() {
  const st = S.status?.state;
  let body;
  if (!S.status) body = splash();
  else if (st !== 'pret') body = authView();
  else if (S.boot || !S.E) body = splash();
  else {
    const V = ROUTES[S.route.name] || dashboardView;
    const full = S.route.name === 'liste';
    body = html`<div id="app">${dock()}<main class="main ${full ? 'full' : ''}" id="main">${V()}</main></div>`;
  }
  return html`${body}${paletteView()}${drawerView()}${modalView()}${menuView()}${tipView()}${toastsView()}`;
}
setRenderer(() => { render(view(), document.body); placeDock(); });
initFx();

// ---- raccourcis globaux
addEventListener('keydown', e => {
  if (S.status?.state !== 'pret' || !S.E) return;
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (mod && k === 'k') { e.preventDefault(); openPalette(); }
  else if (mod && k === 'l') { e.preventDefault(); lock(); }
  else if (e.key === 'F1') { e.preventDefault(); go('aide'); }
  else if (mod && k === 'o' && !S.ui.modal) { e.preventDefault(); go('import'); }
});
addEventListener('beforeunload', () => { flushAll(); });
addEventListener('error', e => console.error(e.error || e.message));
addEventListener('unhandledrejection', e => { console.error(e.reason); if (S.status?.state === 'pret') fail(e.reason); });
// accès pour les tests de bout en bout, absent des versions distribuées
if (!__RELEASE__) window.__ppi = { S, go, warn };

start();
