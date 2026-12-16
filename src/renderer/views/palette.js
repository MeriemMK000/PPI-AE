// Palette de commandes (Ctrl K) : navigation, listes, codes du tarif, bibliothèque.
import { html, nothing } from '../ui/lit.js';
import { icon } from '../ui/icons.js';
import { S, update, go } from '../state.js';
import { code, cut } from '../ui/format.js';
import { nom } from '../ui/tarif.js';
import { index } from '../ppi/listes.js';

export function openPalette(q = '') { S.ui.palette = { q, k: 0 }; update(); requestAnimationFrame(() => document.getElementById('pal-q')?.focus()); }
const close = () => { S.ui.palette = null; update(); };

const CMDS = [
  ['Importer un fichier Excel', 'upload', () => go('import'), 'import nouvelle liste fichier excel'],
  ['Accueil', 'dashboard', () => go('accueil'), 'tableau de bord accueil'],
  ['Listes PPI', 'lists', () => go('listes'), 'listes ppi programmes'],
  ['Annuaire tarifaire', 'book', () => go('annuaire'), 'annuaire tarif recherche codes'],
  ['Bibliothèque de capitalisation', 'library', () => go('bibliotheque'), 'bibliotheque apprentissage memoire'],
  ['Simulateur de droits', 'calculator', () => go('simulateur'), 'simulateur droits taxes calcul'],
  ['Paramètres', 'settings', () => go('parametres'), 'parametres reglages'],
  ['Taux de change', 'coins', () => go('parametres', { sec: 'valeurs' }), 'taux change devises'],
  ['Licence et renouvellement', 'key', () => go('parametres', { sec: 'licence' }), 'licence renouvellement cle'],
  ['Sauvegarde', 'save', () => go('parametres', { sec: 'sauvegarde' }), 'sauvegarde restauration backup'],
  ['Aide et raccourcis', 'help', () => go('aide'), 'aide raccourcis guide faq'],
];

function results(q) {
  const E = S.E, n = E.nz(q), out = [];
  const cmds = CMDS.filter(c => !n || E.nz(c[0] + ' ' + c[3]).includes(n)).slice(0, n ? 4 : 8);
  if (cmds.length) out.push(['Actions', cmds.map(c => ({ ic: c[1], t: c[0], run: c[2] }))]);
  if (!n) return out;
  const L = index().filter(x => E.nz(x.nom + ' ' + (x.fichier || '')).includes(n)).slice(0, 4);
  if (L.length) out.push(['Listes', L.map(x => ({ ic: 'sheet', t: x.nom, s: x.fichier, run: () => go('liste', { id: x.id }) }))]);
  if (n.length >= 2) {
    const R = (E.find(q).l || []).slice(0, 7);
    if (R.length) out.push(['Tarif', R.map(r => ({ ic: 'book', t: html`${code(r[0])} <span class="muted">${cut(nom(r), 80)}</span>`, s: cut(E.D.h[r[10]][1], 90), run: () => go('annuaire', { code: r[0] }) }))]);
    const B = Object.entries(S.docs.bibliotheque || {}).filter(([k, e]) => e.c && k.includes(n)).slice(0, 4);
    if (B.length) out.push(['Bibliothèque', B.map(([, e]) => ({ ic: 'library', t: cut(e.d, 80), s: e.c, run: () => go('bibliotheque', { q }) }))]);
    out.push(['', [{ ic: 'search', t: `Rechercher « ${cut(q, 40)} » dans l’annuaire`, run: () => go('annuaire', { q }) }]]);
  }
  return out;
}

export function paletteView() {
  const p = S.ui.palette;
  if (!p) return nothing;
  const groups = results(p.q), flat = groups.flatMap(g => g[1]);
  p.k = Math.min(p.k, Math.max(0, flat.length - 1));
  const runK = k => { const r = flat[k]; if (r) { close(); r.run(); } };
  let n = -1;
  return html`<div class="scrim" @click=${close}></div>
  <div class="palette" role="dialog" aria-label="Palette de commandes">
    <div class="pi">${icon('search', 's20')}<input id="pal-q" placeholder="Code, marchandise, liste ou action…" .value=${p.q} autocomplete="off"
      @input=${e => { p.q = e.target.value; p.k = 0; update(); }}
      @keydown=${e => {
        if (e.key === 'ArrowDown') { e.preventDefault(); p.k = Math.min(flat.length - 1, p.k + 1); update(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); p.k = Math.max(0, p.k - 1); update(); }
        else if (e.key === 'Enter') { e.preventDefault(); runK(p.k); }
        else if (e.key === 'Escape') { e.preventDefault(); close(); }
      }}><span class="kbd">Échap</span></div>
    <div class="pl">${groups.map(([t, items]) => html`${t ? html`<div class="ps">${t}</div>` : nothing}${items.map(it => { n++; const k = n; return html`
      <button class="pr" aria-selected=${k === p.k} @mouseenter=${() => { if (p.k !== k) { p.k = k; update(); } }} @click=${() => runK(k)}>
        <span class="ic">${icon(it.ic, 's16')}</span><span class="t"><b>${it.t}</b>${it.s ? html`<small>${it.s}</small>` : nothing}</span></button>`; })}`)}
      ${!flat.length ? html`<div class="empty" style="padding:28px"><p>Aucun résultat.</p></div>` : nothing}</div>
    <div class="pf"><span><span class="kbd">↑</span> <span class="kbd">↓</span> naviguer</span><span><span class="kbd">Entrée</span> ouvrir</span></div>
  </div>`;
}
